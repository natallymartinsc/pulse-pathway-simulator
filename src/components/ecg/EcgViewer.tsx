import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Maximize2, Minus, Plus, Grid3x3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LEADS } from "@shared/ecg/signal";
import type { EcgSignal } from "@shared/ecg/types";
import { cn } from "@/lib/utils";

/**
 * Canvas viewer for digital ECG time series. Uses real scale: 1 mm = `pxPerMm` px,
 * speed in mm/s, gain in mm/mV. Accepts any sampleRate and any subset of leads.
 */
const LAYOUT = [["I", "aVR", "V1", "V4"], ["II", "aVL", "V2", "V5"], ["III", "aVF", "V3", "V6"]];

function css(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function EcgViewer({ signal }: { signal: EcgSignal }) {
  const [mode, setMode] = useState<"grid" | "single">("grid");
  const [lead, setLead] = useState<string>("II");
  const [speed, setSpeed] = useState(25);
  const [gain, setGain] = useState(10);
  const [offset, setOffset] = useState(0); // seconds, for single-lead navigation
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(900);

  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el); setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const available = LEADS.filter((l) => signal.leads[l]);
  const pxPerMm = mode === "grid" ? width / (speed * 10) : width / (speed * 5); // grid shows 10s, single 5s window
  const rowMm = mode === "grid" ? Math.max(25, gain * 3) : Math.max(40, gain * 5);
  const rows = mode === "grid" ? 4 : 1;
  const height = Math.round(rows * rowMm * pxPerMm);
  const windowSec = mode === "grid" ? signal.durationSec : 5;
  const maxOffset = Math.max(0, signal.durationSec - windowSec);

  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = width * dpr; c.height = height * dpr;
    c.style.width = `${width}px`; c.style.height = `${height}px`;
    const ctx = c.getContext("2d")!; ctx.scale(dpr, dpr);
    const paper = css("--ecg-paper"), grid = css("--ecg-grid"), trace = css("--ecg-trace"), warn = css("--p1");
    ctx.fillStyle = paper; ctx.fillRect(0, 0, width, height);
    // grid: 1mm minor, 5mm major
    for (let mm = 0; mm * pxPerMm <= Math.max(width, height); mm++) {
      const major = mm % 5 === 0;
      if (pxPerMm < 2.2 && !major) continue;
      ctx.strokeStyle = grid; ctx.globalAlpha = major ? 0.55 : 0.2; ctx.lineWidth = major ? 0.8 : 0.5;
      const p = mm * pxPerMm;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, height); ctx.moveTo(0, p); ctx.lineTo(width, p); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const sx = speed * pxPerMm; // px per second
    const sy = gain * pxPerMm; // px per mV

    const drawTrace = (name: string, t0: number, t1: number, x0: number, yBase: number) => {
      const data = signal.leads[name]; if (!data) return;
      for (const a of signal.artifacts.filter((a) => a.lead === name && a.endSec > t0 && a.startSec < t1)) {
        ctx.fillStyle = warn; ctx.globalAlpha = 0.15;
        const ax = x0 + (Math.max(a.startSec, t0) - t0) * sx;
        ctx.fillRect(ax, yBase - rowMm * pxPerMm * 0.45, (Math.min(a.endSec, t1) - Math.max(a.startSec, t0)) * sx, rowMm * pxPerMm * 0.9);
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = trace; ctx.lineWidth = 1.2; ctx.beginPath();
      const i0 = Math.floor(t0 * signal.sampleRate), i1 = Math.min(data.length, Math.floor(t1 * signal.sampleRate));
      const step = Math.max(1, Math.floor(signal.sampleRate / (sx * 2)));
      for (let i = i0; i < i1; i += step) {
        const x = x0 + (i / signal.sampleRate - t0) * sx, y = yBase - data[i] * sy;
        i === i0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.fillStyle = trace; ctx.font = "600 11px IBM Plex Mono, monospace";
      ctx.fillText(name, x0 + 4, yBase - rowMm * pxPerMm * 0.32);
    };
    const calib = (x: number, yBase: number) => {
      ctx.strokeStyle = trace; ctx.lineWidth = 1.4; ctx.beginPath();
      const w = 0.2 * sx;
      ctx.moveTo(x, yBase); ctx.lineTo(x + w * 0.25, yBase); ctx.lineTo(x + w * 0.25, yBase - sy); ctx.lineTo(x + w * 0.75, yBase - sy); ctx.lineTo(x + w * 0.75, yBase); ctx.lineTo(x + w, yBase); ctx.stroke();
    };

    const rowH = rowMm * pxPerMm;
    if (mode === "grid") {
      const colSec = signal.durationSec / 4;
      LAYOUT.forEach((row, r) => row.forEach((name, col) => {
        const y = rowH * r + rowH * 0.6;
        drawTrace(name, col * colSec, (col + 1) * colSec, col * colSec * sx, y);
        if (col > 0) { ctx.strokeStyle = trace; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.moveTo(col * colSec * sx, y - 8); ctx.lineTo(col * colSec * sx, y + 8); ctx.stroke(); ctx.globalAlpha = 1; }
      }));
      calib(2, rowH * 3 + rowH * 0.6);
      drawTrace("II", 0, signal.durationSec, 0, rowH * 3 + rowH * 0.6);
    } else {
      drawTrace(lead, offset, offset + windowSec, 0, rowH * 0.6);
      calib(2, rowH * 0.6);
    }
  }, [signal, width, height, mode, lead, speed, gain, offset, pxPerMm, rowMm, windowSec]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <div className="flex rounded-md border p-0.5">
          <button onClick={() => setMode("grid")} className={cn("flex items-center gap-1 rounded px-2 py-1", mode === "grid" && "bg-secondary font-medium")}><Grid3x3 className="h-3.5 w-3.5" />12 derivações</button>
          <button onClick={() => setMode("single")} className={cn("flex items-center gap-1 rounded px-2 py-1", mode === "single" && "bg-secondary font-medium")}><Maximize2 className="h-3.5 w-3.5" />Detalhada</button>
        </div>
        <Ctl label="Velocidade" value={`${speed} mm/s`} onMinus={() => setSpeed((v) => Math.max(12.5, v / 2))} onPlus={() => setSpeed((v) => Math.min(100, v * 2))} />
        <Ctl label="Ganho" value={`${gain} mm/mV`} onMinus={() => setGain((v) => Math.max(2.5, v / 2))} onPlus={() => setGain((v) => Math.min(40, v * 2))} />
        <span className="ml-auto font-mono text-muted-foreground">fs {signal.sampleRate} Hz · {signal.durationSec.toFixed(1)} s · {available.length} deriv.</span>
      </div>
      {mode === "single" && (
        <div className="flex flex-wrap items-center gap-1">
          {available.map((l) => (
            <button key={l} onClick={() => setLead(l)} className={cn("rounded border px-2 py-0.5 font-mono text-xs", lead === l ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>{l}</button>
          ))}
          <input type="range" min={0} max={maxOffset} step={0.1} value={offset} onChange={(e) => setOffset(+e.target.value)} className="ml-3 w-48 accent-primary" aria-label="Navegar no sinal" />
          <span className="font-mono text-xs text-muted-foreground">{offset.toFixed(1)}–{(offset + windowSec).toFixed(1)} s</span>
        </div>
      )}
      <div ref={wrap} className="w-full overflow-hidden rounded-md border">
        <canvas ref={canvas} onDoubleClick={() => setMode(mode === "grid" ? "single" : "grid")} />
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span className="rounded bg-demo px-1.5 py-0.5 font-semibold text-demo-foreground">SINAL SINTÉTICO — DEMONSTRAÇÃO</span>
        {signal.artifacts.length > 0 ? (
          <span className="flex items-center gap-1 text-p1"><AlertTriangle className="h-3.5 w-3.5" />Artefato detectado em {signal.artifacts.map((a) => `${a.lead} (${a.startSec.toFixed(1)}–${a.endSec.toFixed(1)} s)`).join(", ")}</span>
        ) : <span>Sem artefatos sinalizados</span>}
        <span className="ml-auto">Duplo clique alterna visualização</span>
      </div>
    </div>
  );
}

function Ctl({ label, value, onMinus, onPlus }: { label: string; value: string; onMinus: () => void; onPlus: () => void }) {
  return (
    <div className="flex items-center gap-1 rounded-md border px-1">
      <span className="px-1 text-muted-foreground">{label}</span>
      <Button variant="ghost" size="icon" className="h-6 w-6" onClick={onMinus}><Minus className="h-3 w-3" /></Button>
      <span className="min-w-16 text-center font-mono">{value}</span>
      <Button variant="ghost" size="icon" className="h-6 w-6" onClick={onPlus}><Plus className="h-3 w-3" /></Button>
    </div>
  );
}

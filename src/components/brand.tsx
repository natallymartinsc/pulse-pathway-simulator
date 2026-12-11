import appIcon from "@/assets/app-icon.png";
import loadingHeart from "@/assets/loading-heart.webp";
import { cn } from "@/lib/utils";

/** Ícone da aplicação (mesmo desenho do favicon). */
export function AppIcon({ className }: { className?: string }) {
  return <img src={appIcon} alt="" aria-hidden className={cn("h-8 w-8 shrink-0 rounded-md", className)} />;
}

/**
 * Indicador de carregamento: o coração da marca batendo.
 * Para usar a animação original em GIF, troque src/assets/loading-heart.webp
 * por um .gif e ajuste o import acima.
 */
export function HeartLoader({ label = "Carregando…", size = 48, className }: { label?: string; size?: number; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cn("flex flex-col items-center justify-center gap-3 text-sm text-muted-foreground", className)}>
      <img src={loadingHeart} alt="" aria-hidden width={size} height={size} className="animate-heartbeat object-contain dark:brightness-[2.2]" style={{ width: size, height: size }} />
      <span>{label}</span>
    </div>
  );
}

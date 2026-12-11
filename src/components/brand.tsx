import heartLogo from "@/assets/heart-logo.png";
import loadingHeart from "@/assets/loading-heart.gif";
import { cn } from "@/lib/utils";

/**
 * Logo da marca (coração com traçado de ECG), usado na tela de login e na barra lateral.
 * A imagem é 16:9 com o desenho no centro: o recorte quadrado (object-cover)
 * descarta as laterais vazias.
 * Use alt="" quando o nome "CardioTriagem" já estiver escrito ao lado.
 * (O ícone da aba do navegador é outro arquivo: src/assets/app-icon.png, em __root.tsx.)
 */
export function HeartLogo({ size = 112, alt = "CardioTriagem", className }: { size?: number; alt?: string; className?: string }) {
  return (
    <img
      src={heartLogo}
      alt={alt}
      width={size}
      height={size}
      className={cn("shrink-0 object-cover", className)}
      style={{ width: size, height: size }}
    />
  );
}

/**
 * Indicador de carregamento: a animação do coração (GIF), sem efeito de pulso.
 *
 * O GIF tem fundo quase branco (não transparente). O contrast-125 leva esse quase-branco
 * a branco puro; depois, para o fundo sumir em qualquer tema:
 * - tema claro: mix-blend-multiply (branco × fundo = fundo);
 * - tema escuro: inverte as cores (fundo vira quase preto, traço vira claro) e usa
 *   mix-blend-screen (preto + fundo = fundo).
 */
export function HeartLoader({ label = "Carregando…", size = 48, className }: { label?: string; size?: number; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cn("flex flex-col items-center justify-center gap-3 text-sm text-muted-foreground", className)}>
      <img
        src={loadingHeart}
        alt=""
        aria-hidden
        width={size}
        height={size}
        className="object-cover contrast-125 mix-blend-multiply dark:mix-blend-screen dark:invert dark:hue-rotate-180"
        style={{ width: size, height: size }}
      />
      <span>{label}</span>
    </div>
  );
}

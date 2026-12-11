// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Build estático para o GitHub Pages (ativado pelo workflow .github/workflows/deploy.yml).
// Fora do GitHub Actions o build continua igual ao padrão do Lovable.
const isGithubPages = process.env["GITHUB_PAGES"] === "true";
const pagesBase = process.env["PAGES_BASE_PATH"] ?? "/pulse-pathway-simulator/";

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
    ...(isGithubPages ? { spa: { enabled: true, prerender: { outputPath: "/index.html" } } } : {}),
  },
  ...(isGithubPages ? { nitro: false as const, vite: { base: pagesBase } } : {}),
});

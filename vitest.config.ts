import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["{src,backend,shared}/**/*.{test,spec}.{ts,tsx}"],
    // Os testes do backend sobem um Postgres em memória (PGlite) e usam Argon2 com
    // parâmetros reais de produção: são mais lentos que testes de unidade comuns.
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
  resolve: {
    alias: {
      "@backend": path.resolve(__dirname, "./backend"),
      "@shared": path.resolve(__dirname, "./shared"),
      "@": path.resolve(__dirname, "./src"),
    },
  },
});

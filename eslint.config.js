import js from "@eslint/js";
import eslintPluginPrettier from "eslint-plugin-prettier/recommended";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

const serverOnlyRule = {
  name: "server-only",
  message:
    "TanStack Start does not use the Next.js `server-only` package. Rename the module to `*.server.ts` or mark it with `@tanstack/react-start/server-only`.",
};

/**
 * Fronteiras entre as camadas (ver README, "Estrutura de pastas"):
 *   src/     frontend  -> pode usar shared/; NÃO importa o backend
 *   backend/ API       -> pode usar shared/; NÃO importa o frontend
 *   shared/  domínio   -> não importa nenhum dos dois
 * Exceção única: src/routes/api/$.ts, a ponte que entrega /api/* ao backend.
 */
const restrictImports = (patterns) => ["error", { paths: [serverOnlyRule], patterns }];
const noFrontend = { group: ["@/*", "**/src/*"], message: "Esta camada não pode importar o frontend (src/)." };
const noBackend = { group: ["@backend/*", "**/backend/*"], message: "Esta camada não pode importar o backend. O frontend fala com a API só por HTTP (/api/*)." };

export default tseslint.config(
  { ignores: ["dist", ".output", ".vinxi"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "no-restricted-imports": restrictImports([]),
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/routes/api/$.ts"],
    rules: { "no-restricted-imports": restrictImports([noBackend]) },
  },
  {
    files: ["backend/**/*.ts", "scripts/**/*.ts"],
    languageOptions: { globals: globals.node },
    rules: { "no-restricted-imports": restrictImports([noFrontend]) },
  },
  {
    files: ["shared/**/*.ts"],
    rules: { "no-restricted-imports": restrictImports([noFrontend, noBackend]) },
  },
  eslintPluginPrettier,
);

/**
 * Popula o banco LOCAL com dados fictícios.  Uso:  npm run db:seed
 *
 * Senha dos usuários de demonstração: variável SEED_PASSWORD do seu .env.
 * Sem ela, gera uma senha aleatória e grava em .data/seed-credentials.txt
 * (fora do git). A senha nunca é impressa no terminal.
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadEnv } from "../src/server/config/env";
import { createDb } from "../src/server/db/client";
import { seedDemo } from "../src/server/db/seed";

const env = loadEnv();
let password = process.env["SEED_PASSWORD"] ?? "";
let generated = false;
if (password.length < 12) {
  password = randomBytes(12).toString("base64url");
  generated = true;
}

const db = await createDb(env.PGLITE_DATA_DIR);
const { a, b } = await seedDemo(db, password);

const credentialsFile = path.resolve(".data", "seed-credentials.txt");
const emails = [...Object.keys(a.users), ...Object.keys(b.users)];
if (generated) {
  mkdirSync(path.dirname(credentialsFile), { recursive: true });
  writeFileSync(credentialsFile, `Senha de todos os usuários de demonstração: ${password}\n\n${emails.join("\n")}\n`, { mode: 0o600 });
}

console.log(`Seed concluído: 2 organizações, ${emails.length} usuários, ${a.exams.length + b.exams.length} exames.`);
console.log(generated ? `Senha gerada e salva em ${credentialsFile}` : "Senha: a definida em SEED_PASSWORD no seu .env");
console.log(`Usuários: ${emails.join(", ")}`);
process.exit(0);

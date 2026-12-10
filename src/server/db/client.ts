import { mkdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "./schema";

export type Db = PgliteDatabase<typeof schema>;

/**
 * Cria a conexão e aplica as migrations pendentes.
 *
 * dataDir vazio => banco em memória (usado nos testes: cada suíte começa limpa,
 * sem tocar nos seus dados locais).
 *
 * Para a AWS: troque PGlite por `drizzle-orm/node-postgres` + DATABASE_URL.
 * Repositórios e services não mudam, porque dependem do tipo Db, não do driver.
 */
export async function createDb(dataDir?: string): Promise<Db> {
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir || undefined);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: path.resolve(process.cwd(), "drizzle") });
  return db;
}

import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { z, ZodTypeAny } from "zod";
import { BadRequest } from "../lib/errors";
import type { AppEnv } from "../types";

/**
 * validateRequest: valida body, query e parâmetros de rota com Zod ANTES do handler.
 *
 * Proteções que vêm daqui:
 * - Mass Assignment: os schemas usam .strict(). Um body com campos extras como
 *   { "name": "x", "role": "ADMIN" } é REJEITADO (400), em vez de ser ignorado ou,
 *   pior, repassado ao banco. Só campos explicitamente permitidos passam.
 * - Prototype Pollution: chaves como "__proto__" ou "constructor" não estão em
 *   nenhum schema strict, então são recusadas; e o handler recebe um objeto NOVO
 *   construído pelo Zod, nunca o objeto bruto do cliente.
 * - Tipos e tamanhos: limites de tamanho (.max) também reduzem abuso de memória.
 */
type Schemas = { json?: ZodTypeAny; query?: ZodTypeAny; params?: ZodTypeAny };

export const validateRequest = (schemas: Schemas) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const out: Record<string, unknown> = {};

    if (schemas.json) {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        throw BadRequest("Corpo da requisição deve ser JSON válido.");
      }
      out["json"] = parse(schemas.json, body);
    }
    if (schemas.query) out["query"] = parse(schemas.query, c.req.query());
    if (schemas.params) out["params"] = parse(schemas.params, c.req.param());

    c.set("validated", out);
    await next();
  });

function parse(schema: ZodTypeAny, value: unknown) {
  const result = schema.safeParse(value);
  if (!result.success) {
    // Devolvemos ONDE está o erro, sem ecoar os valores enviados.
    const issues = result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    throw BadRequest("Dados inválidos.", issues);
  }
  return result.data;
}

/** Lê os dados já validados com o tipo inferido do schema. */
export function valid<S extends ZodTypeAny>(c: Context<AppEnv>, part: "json" | "query" | "params", _schema: S): z.infer<S> {
  return c.get("validated")[part] as z.infer<S>;
}

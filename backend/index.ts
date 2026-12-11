import path from "node:path";
import { createApp, MAX_BODY_BYTES, type App } from "./app";
import { loadEnv } from "./config/env";
import { createDb } from "./db/client";
import { FileOutboxMailer } from "./lib/mailer";

/**
 * Instância única da API no processo do servidor (dev/preview/produção Node).
 * Guardada em globalThis porque o hot reload do Vite reexecuta os módulos e
 * abriria uma segunda conexão com o mesmo diretório do PGlite.
 */
const KEY = Symbol.for("cardiotriagem.api");
type Holder = { [KEY]?: Promise<App> };

export function getApp(): Promise<App> {
  const g = globalThis as Holder;
  g[KEY] ??= (async () => {
    const env = loadEnv();
    const db = await createDb(path.resolve(env.PGLITE_DATA_DIR));
    return createApp({ db, env, mailer: new FileOutboxMailer(path.resolve(env.MAIL_OUTBOX_DIR)) });
  })().catch((error) => {
    delete g[KEY]; // permite tentar de novo após corrigir o .env
    throw error;
  });
  return g[KEY];
}

const tooLarge = () =>
  new Response(JSON.stringify({ error: { code: "PAYLOAD_TOO_LARGE", message: "Corpo da requisição muito grande." } }), {
    status: 413,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

/**
 * Converte a requisição do servidor de desenvolvimento em um Request padrão,
 * lendo o corpo em streaming e abortando assim que passar do limite (não
 * carrega 1 GB na memória para só depois recusar).
 */
export async function handleApiRequest(request: Request): Promise<Response> {
  let body: ArrayBuffer | undefined;
  if (request.body && request.method !== "GET" && request.method !== "HEAD") {
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return tooLarge();
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return tooLarge();
      }
      chunks.push(value);
    }
    const buf = Buffer.concat(chunks);
    body = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  }
  const standard = new Request(request.url, { method: request.method, headers: request.headers, body });
  return (await getApp()).fetch(standard);
}

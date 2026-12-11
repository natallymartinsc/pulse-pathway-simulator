import { existsSync } from "node:fs";
import { z } from "zod";

/**
 * Configuração centralizada e VALIDADA na inicialização.
 *
 * Por quê: um segredo ausente ou fraco precisa derrubar a aplicação no boot
 * ("fail fast"), e não gerar tokens inseguros silenciosamente em produção.
 * Tudo que muda entre ambientes (local, testes, AWS) vem de variáveis de
 * ambiente — nada de segredo no código.
 */

// Node 22 lê o .env sem dependência extra. Em testes as variáveis vêm do próprio teste.
if (process.env["NODE_ENV"] !== "test" && existsSync(".env")) {
  process.loadEnvFile(".env");
}

const duration = z.coerce.number().int().positive();

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // Origem pública do frontend. Usada na verificação de Origin (CSRF) e nos links de e-mail.
  APP_ORIGIN: z.string().url().default("http://localhost:8090"),

  // HS256 exige segredo com entropia >= 256 bits. Gere com:
  //   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET precisa de pelo menos 32 caracteres"),
  JWT_ISSUER: z.string().default("cardiotriagem-api"),
  JWT_AUDIENCE: z.string().default("cardiotriagem-web"),
  ACCESS_TOKEN_TTL_SECONDS: duration.default(600), // 10 min: curto de propósito
  REFRESH_TOKEN_TTL_SECONDS: duration.default(60 * 60 * 24 * 7), // 7 dias (deslizante)
  SESSION_ABSOLUTE_TTL_SECONDS: duration.default(60 * 60 * 24 * 30), // teto: 30 dias
  PASSWORD_RESET_TTL_SECONDS: duration.default(60 * 30),

  // Em http://localhost os navegadores aceitam cookies Secure. Só desligue se souber o motivo.
  COOKIE_SECURE: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),

  // Só confie em X-Forwarded-For atrás de um proxy reverso SEU (ALB, Nginx...).
  TRUST_PROXY: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),

  // Banco: PGlite (Postgres embarcado) localmente. Vazio = banco em memória.
  PGLITE_DATA_DIR: z.string().default(".data/pglite"),

  LOGIN_MAX_ATTEMPTS: duration.default(5),
  LOGIN_LOCK_SECONDS: duration.default(15 * 60),
  MAIL_OUTBOX_DIR: z.string().default(".data/outbox"),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    // Mostra QUAL variável está errada, nunca o valor dela (pode ser um segredo).
    const problems = parsed.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Configuração inválida:\n${problems}\nVeja o arquivo .env.example.`);
  }
  return parsed.data;
}

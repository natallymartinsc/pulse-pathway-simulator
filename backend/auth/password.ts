import { Algorithm, hash, verify } from "@node-rs/argon2";

/**
 * Hash de senha com Argon2id (recomendação da OWASP para novas aplicações).
 *
 * Argon2id é LENTO e usa MEMÓRIA de propósito: cada tentativa de força bruta
 * custa caro em CPU e RAM, o que torna inviável o uso de GPUs/ASICs.
 * Parâmetros: m=19 MiB, t=2, p=1 (mínimo recomendado pela OWASP).
 * O salt é gerado e embutido no próprio hash ($argon2id$v=19$m=...$salt$hash).
 */
const OPTIONS = { algorithm: Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (plain: string): Promise<string> => hash(plain, OPTIONS);

export async function verifyPassword(hashed: string, plain: string): Promise<boolean> {
  try {
    return await verify(hashed, plain);
  } catch {
    return false; // hash corrompido/formato inválido nunca autentica
  }
}

/**
 * Hash "isca" para usuários inexistentes. Sem ele, o login responderia mais
 * rápido quando o e-mail não existe (pula o Argon2), e um atacante descobriria
 * quais e-mails têm conta só medindo o tempo de resposta (enumeração).
 */
let dummyHash: Promise<string> | undefined;
export async function burnPasswordCheck(plain: string): Promise<void> {
  dummyHash ??= hashPassword("dummy-password-for-timing-equalization");
  await verifyPassword(await dummyHash, plain);
}

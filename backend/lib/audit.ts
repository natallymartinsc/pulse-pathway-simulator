import type { Db } from "../db/client";
import { auditLogs } from "../db/schema";
import { logger } from "./logger";

export interface AuditEntry {
  organizationId?: string | null;
  actorId?: string | null;
  actorName: string;
  action: string;
  targetType?: string;
  targetId?: string;
  detail?: string;
  ip?: string | null;
}

/**
 * Registra um evento na trilha de auditoria (quem fez o quê, em quê, quando).
 * Também registra tentativas NEGADAS: um pico de 403/404 de um mesmo usuário é
 * o sinal típico de alguém testando IDs na URL.
 *
 * Falhar ao auditar não deve derrubar a operação principal, mas precisa aparecer no log.
 */
export async function audit(db: Db, entry: AuditEntry): Promise<void> {
  try {
    await db.insert(auditLogs).values({ ...entry, ip: entry.ip ?? null });
  } catch (error) {
    logger.error("audit_write_failed", { action: entry.action, error });
  }
}

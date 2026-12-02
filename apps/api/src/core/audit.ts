/**
 * Bitácora de auditoría (solo inserción). Se escribe dentro de la misma
 * transacción que el cambio: si el cambio se revierte, la entrada también.
 */
import type { Prisma, Tx } from "./db.js";

// #region Tipos
export interface AuditEntry {
  companyId: string;
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
}

const SECRET_KEYS = /pass|pin|secret|token|p12|cert/i;
// #endregion

// #region Escritura
/** Quita cualquier campo con nombre de secreto antes de guardar. */
function scrub(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(
    JSON.stringify(value, (k, v) => (k && SECRET_KEYS.test(k) ? "[oculto]" : v)),
  ) as Prisma.InputJsonValue;
}

export async function audit(tx: Tx, e: AuditEntry): Promise<void> {
  await tx.auditLog.create({
    data: {
      companyId: e.companyId,
      userId: e.userId ?? null,
      action: e.action,
      entity: e.entity,
      entityId: e.entityId ?? null,
      before: scrub(e.before),
      after: scrub(e.after),
      ip: e.ip ?? null,
    },
  });
}
// #endregion

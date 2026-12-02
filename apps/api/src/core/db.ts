/**
 * Acceso a datos. Toda consulta de negocio pasa por withTenant(), que fija la
 * empresa en la sesión de Postgres para que Row-Level Security la aísle.
 */
import { Prisma, PrismaClient } from "@prisma/client";

// #region Cliente
export const prisma = new PrismaClient({ log: ["warn", "error"] });
export type Tx = Prisma.TransactionClient;
export { Prisma };
// #endregion

// #region Aislamiento por empresa
export interface TenantOptions {
  timeout?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
}

/**
 * Ejecuta fn en una transacción con app.company_id fijado (solo para esa
 * transacción). Si fn lanza error, todo se revierte.
 */
export function withTenant<T>(companyId: string, fn: (tx: Tx) => Promise<T>, opts: TenantOptions = {}): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.company_id', ${companyId}, true)`;
      return fn(tx);
    },
    { timeout: opts.timeout ?? 15_000, isolationLevel: opts.isolationLevel },
  );
}
// #endregion

// #region Utilidades
export const isUniqueViolation = (e: unknown): boolean =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
// #endregion

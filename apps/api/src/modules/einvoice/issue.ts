/**
 * Emisión de un comprobante dentro de la transacción de la venta/devolución:
 * reserva el consecutivo (sin repetir ni saltar) y crea el registro PENDIENTE.
 */
import type { DocType } from "@prisma/client";
import { REFERENCE_DOC_TYPE } from "@pos/shared";
import type { Tx } from "../../core/db.js";
import { clave, consecutivo, SITUACION } from "./clave.js";

// #region Consecutivo con bloqueo de fila
/**
 * INSERT … ON CONFLICT DO UPDATE toma un bloqueo de fila: dos cajas no pueden
 * obtener el mismo número, y si la transacción se revierte el número no se pierde.
 */
async function nextNumber(tx: Tx, companyId: string, terminalId: string, type: DocType): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ last: number }>>`
    INSERT INTO "EinvoiceSequence" (id, "companyId", "terminalId", type, last)
    VALUES (gen_random_uuid()::text, ${companyId}, ${terminalId}, ${type}::"DocType", 1)
    ON CONFLICT ("terminalId", type) DO UPDATE SET last = "EinvoiceSequence".last + 1
    RETURNING last`;
  return rows[0]!.last;
}
// #endregion

// #region Emisión
export interface IssueOptions {
  companyId: string;
  companyIdNumber: string;
  terminal: { id: string; number: number; branch: { number: number } };
  type: DocType;
  date: Date;
  offline: boolean;
  saleId?: string;
  returnId?: string;
  refClave?: string;
  refCode?: string;
  refDocType?: string;
}

export async function issueEinvoice(tx: Tx, o: IssueOptions) {
  const number = await nextNumber(tx, o.companyId, o.terminal.id, o.type);
  const cons = consecutivo(o.terminal.branch.number, o.terminal.number, o.type, number);
  return tx.einvoice.create({
    data: {
      companyId: o.companyId,
      saleId: o.saleId,
      returnId: o.returnId,
      type: o.type,
      consecutivo: cons,
      clave: clave({
        date: o.date,
        idNumber: o.companyIdNumber,
        consecutivo: cons,
        situacion: o.offline ? SITUACION.SIN_INTERNET : SITUACION.NORMAL,
      }),
      refClave: o.refClave,
      refCode: o.refCode,
      refDocType: o.refDocType,
    },
  });
}

/**
 * Sustituye un comprobante RECHAZADO (código 16, tipo de referencia 10).
 * El rechazado no tiene validez: no se anula con nota de crédito, se reemplaza
 * por uno nuevo con consecutivo propio que lo referencia.
 */
export async function replaceRejected(tx: Tx, rejectedId: string) {
  const rejected = await tx.einvoice.findUnique({
    where: { id: rejectedId },
    include: { sale: { include: { cashSession: { include: { terminal: { include: { branch: true } } } } } } },
  });
  if (!rejected?.sale || rejected.status !== "REJECTED") return null;
  const company = await tx.company.findUniqueOrThrow({ where: { id: rejected.companyId } });

  const saleId = rejected.sale.id;
  const terminal = rejected.sale.cashSession.terminal;
  await tx.einvoice.update({ where: { id: rejected.id }, data: { saleId: null, originSaleId: saleId } });
  return issueEinvoice(tx, {
    companyId: rejected.companyId,
    companyIdNumber: company.idNumber,
    terminal,
    type: rejected.type,
    date: new Date(),
    offline: false,
    saleId,
    refClave: rejected.clave,
    refCode: "16",
    refDocType: REFERENCE_DOC_TYPE.RECHAZADO,
  });
}
// #endregion

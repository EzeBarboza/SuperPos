/**
 * Venta y devolución. Todo lo que mueve dinero e inventario ocurre en UNA
 * transacción: venta, líneas, pagos, stock, consecutivo y comprobante.
 * Hacienda se procesa después, en segundo plano.
 */
import type { Product } from "@prisma/client";
import type { z } from "zod";
import {
  checkPayments,
  computeLine,
  computeTotals,
  dec,
  discountPct,
  LineError,
  REFERENCE_DOC_TYPE,
  ReturnInput,
  SaleInput,
  type Decimal,
} from "@pos/shared";
import { audit } from "../../core/audit.js";
import { isUniqueViolation, prisma, withTenant, type Tx } from "../../core/db.js";
import { conflict, forbidden, notFound, unprocessable } from "../../core/errors.js";
import type { Actor } from "../../core/session.js";
import { verifySupervisor } from "../auth/auth.service.js";
import { issueEinvoice } from "../einvoice/issue.js";

// #region Constantes y consultas
/** Ventas sin internet: se acepta un precio que haya estado vigente en estos días. */
const OFFLINE_PRICE_WINDOW_DAYS = 7;

export const saleInclude = {
  lines: true,
  payments: true,
  customer: { select: { id: true, name: true, idNumber: true, email: true } },
  einvoice: { select: { id: true, type: true, clave: true, consecutivo: true, status: true } },
} as const;

type SaleIn = z.output<typeof SaleInput>;
type ReturnIn = z.output<typeof ReturnInput>;
// #endregion

// #region Caja de la venta
async function loadOpenSession(tx: Tx, actor: Actor, cashSessionId: string, soldAt: Date, offline: boolean) {
  const session = await tx.cashSession.findUnique({
    where: { id: cashSessionId },
    include: { terminal: { include: { branch: true } } },
  });
  if (!session) throw unprocessable("caja_no_existe");
  if (!actor.terminalId || session.terminalId !== actor.terminalId) throw forbidden("caja_de_otro_equipo");
  // Una venta hecha sin internet puede llegar después del cierre, si se hizo antes de cerrar.
  if (session.closedAt && !(offline && soldAt <= session.closedAt)) throw conflict("caja_cerrada");
  return session;
}
// #endregion

// #region Precio aplicable
/**
 * En línea manda el precio del servidor; si la caja mostró otro, se avisa para
 * que el cajero vea el precio real. Sin internet se respeta lo cobrado si ese
 * precio estuvo vigente recientemente (catálogo local desactualizado).
 */
async function priceFor(tx: Tx, product: Product, shown: string | undefined, offline: boolean, soldAt: Date): Promise<Decimal> {
  const current = dec(product.price.toString());
  if (!shown || current.equals(shown)) return current;
  if (!offline) throw conflict("precio_cambio", { productId: product.id, price: current.toString() });

  const since = new Date(soldAt.getTime() - OFFLINE_PRICE_WINDOW_DAYS * 86_400_000);
  const seen = await tx.priceHistory.findFirst({
    where: { productId: product.id, createdAt: { gte: since }, OR: [{ oldPrice: shown }, { newPrice: shown }] },
  });
  if (!seen) throw conflict("precio_no_vigente", { productId: product.id, price: current.toString() });
  return dec(shown);
}
// #endregion

// #region Venta
export async function createSale(actor: Actor, input: SaleIn) {
  const { companyId, userId } = actor;

  // Idempotencia: la caja puede reenviar la misma venta (reconexión, doble clic).
  const existing = await withTenant(companyId, (tx) => tx.sale.findUnique({ where: { id: input.id }, include: saleInclude }));
  if (existing) return { sale: existing, created: false };

  const supervisorId = input.supervisor ? await verifySupervisor(companyId, input.supervisor) : undefined;

  try {
    const sale = await withTenant(companyId, async (tx) => {
      const session = await loadOpenSession(tx, actor, input.cashSessionId, input.soldAt, input.offline);
      const company = await tx.company.findUniqueOrThrow({ where: { id: companyId } });
      if (input.customerId && !(await tx.customer.findUnique({ where: { id: input.customerId } }))) {
        throw unprocessable("cliente_no_existe");
      }

      // Precios, IVA y CAByS salen de la BD, nunca del cliente.
      const products = await tx.product.findMany({ where: { id: { in: input.lines.map((l) => l.productId) } } });
      const byId = new Map(products.map((p) => [p.id, p]));

      let needsSupervisor = false;
      const lines = [];
      for (const l of input.lines) {
        const p = byId.get(l.productId);
        if (!p) throw unprocessable("producto_no_existe", { productId: l.productId });
        const unitPrice = await priceFor(tx, p, l.unitPrice, input.offline, input.soldAt);
        const lineInput = { unitPrice, quantity: l.quantity, taxRate: p.taxRate.toString(), discount: l.discount };
        let amounts;
        try {
          amounts = computeLine(lineInput);
        } catch (e) {
          if (e instanceof LineError) throw unprocessable(e.code, { productId: p.id });
          throw e;
        }
        if (discountPct(lineInput).gt(company.maxDiscountPct.toString())) needsSupervisor = true;
        lines.push({ product: p, input: l, amounts });
      }
      if (needsSupervisor && !supervisorId) throw forbidden("requiere_supervisor");

      const totals = computeTotals(lines.map((l) => l.amounts));
      const pay = checkPayments(totals.total, input.payments);
      if (!pay.valid) throw unprocessable("pago_invalido", { missing: pay.missing.toString(), total: totals.total.toString() });

      const created = await tx.sale.create({
        data: {
          id: input.id,
          companyId,
          cashSessionId: session.id,
          customerId: input.customerId,
          userId,
          subtotal: totals.subtotal.toString(),
          discountTotal: totals.discount.toString(),
          taxTotal: totals.tax.toString(),
          total: totals.total.toString(),
          changeDue: pay.change.toString(),
          offline: input.offline,
          supervisorId,
          soldAt: input.soldAt,
          lines: {
            create: lines.map(({ product: p, input: l, amounts: a }) => ({
              companyId,
              productId: p.id,
              description: p.name,
              cabys: p.cabys,
              unit: p.unit,
              quantity: l.quantity,
              unitPrice: a.unitPriceNet.toString(),
              unitCost: p.cost,
              taxRate: p.taxRate,
              discount: a.discount.toString(),
              discountCode: a.discount.isZero() ? null : l.discountCode,
              discountNature: l.discountNature,
              subtotal: a.subtotal.toString(),
              tax: a.tax.toString(),
              total: a.total.toString(),
            })),
          },
          payments: { create: input.payments.map((p) => ({ ...p, companyId })) },
        },
      });

      for (const { product: p, input: l } of lines) {
        await tx.product.update({ where: { id: p.id }, data: { stock: { decrement: l.quantity } } });
        await tx.stockMovement.create({
          data: { companyId, productId: p.id, type: "SALE", quantity: dec(l.quantity).neg().toString(), reference: created.id, userId },
        });
      }

      await issueEinvoice(tx, {
        companyId,
        companyIdNumber: company.idNumber,
        terminal: session.terminal,
        type: input.customerId ? "FE" : "TE",
        date: input.soldAt,
        offline: input.offline,
        saleId: created.id,
      });

      if (supervisorId) {
        await audit(tx, { companyId, userId, action: "discount_approved", entity: "sale", entityId: created.id, after: { supervisorId }, ip: actor.ip });
      }
      return tx.sale.findUniqueOrThrow({ where: { id: created.id }, include: saleInclude });
    });
    return { sale, created: true };
  } catch (e) {
    // Dos envíos simultáneos de la misma venta: el segundo devuelve la existente.
    if (isUniqueViolation(e)) {
      const sale = await withTenant(companyId, (tx) => tx.sale.findUnique({ where: { id: input.id }, include: saleInclude }));
      if (sale) return { sale, created: false };
    }
    throw e;
  }
}
// #endregion

// #region Devolución (nota de crédito)
export async function createReturn(actor: Actor, saleId: string, input: ReturnIn) {
  const { companyId, userId } = actor;
  return withTenant(companyId, async (tx) => {
    const sale = await tx.sale.findUnique({
      where: { id: saleId },
      include: { lines: { include: { returnLines: true } }, einvoice: true },
    });
    if (!sale) throw notFound();
    // Un comprobante rechazado no tiene validez: se corrige y se emite uno nuevo, no se anula con NC.
    if (!sale.einvoice || sale.einvoice.status !== "ACCEPTED") {
      throw conflict(sale.einvoice?.status === "REJECTED" ? "comprobante_rechazado" : "comprobante_no_aceptado");
    }
    const session = await loadOpenSession(tx, actor, input.cashSessionId, new Date(), false);
    const company = await tx.company.findUniqueOrThrow({ where: { id: companyId } });

    const lines = input.lines.map((r) => {
      const line = sale.lines.find((l) => l.id === r.saleLineId);
      if (!line) throw unprocessable("linea_no_existe", { saleLineId: r.saleLineId });
      const returned = line.returnLines.reduce((acc, x) => acc.plus(x.quantity.toString()), dec(0));
      if (returned.plus(r.quantity).gt(line.quantity.toString())) {
        throw unprocessable("cantidad_excede_vendida", { saleLineId: line.id, available: dec(line.quantity.toString()).minus(returned).toString() });
      }
      const share = dec(r.quantity).div(line.quantity.toString());
      const part = (v: { toString(): string }) => dec(v.toString()).mul(share).toDecimalPlaces(5);
      return { line, quantity: r.quantity, subtotal: part(line.subtotal), tax: part(line.tax), total: part(line.total) };
    });
    const total = lines.reduce((acc, l) => acc.plus(l.total), dec(0));

    const saleReturn = await tx.saleReturn.create({
      data: {
        companyId,
        saleId,
        cashSessionId: session.id,
        reason: input.reason,
        refCode: input.refCode,
        total: total.toString(),
        userId,
        lines: {
          create: lines.map((l) => ({
            companyId,
            saleLineId: l.line.id,
            quantity: l.quantity,
            subtotal: l.subtotal.toString(),
            tax: l.tax.toString(),
            total: l.total.toString(),
          })),
        },
      },
    });

    for (const l of lines) {
      await tx.product.update({ where: { id: l.line.productId }, data: { stock: { increment: l.quantity } } });
      await tx.stockMovement.create({
        data: { companyId, productId: l.line.productId, type: "RETURN", quantity: l.quantity, reference: saleReturn.id, reason: input.reason, userId },
      });
    }
    await tx.cashMovement.create({
      data: { companyId, cashSessionId: session.id, type: "OUT", amount: total.toString(), reason: `Devolución venta ${saleId.slice(0, 8)}`, userId },
    });

    const einvoice = await issueEinvoice(tx, {
      companyId,
      companyIdNumber: company.idNumber,
      terminal: session.terminal,
      type: "NC",
      date: new Date(),
      offline: false,
      returnId: saleReturn.id,
      refClave: sale.einvoice.clave,
      refCode: input.refCode,
      refDocType: REFERENCE_DOC_TYPE[sale.einvoice.type],
    });
    await audit(tx, { companyId, userId, action: "return", entity: "sale", entityId: saleId, after: { returnId: saleReturn.id, total: total.toString() }, ip: actor.ip });
    return { saleReturn, einvoice };
  });
}
// #endregion

// #region Consultas
/** Detalle para reimprimir y devolver: incluye lo ya devuelto por línea. */
export async function getSale(companyId: string, id: string) {
  const sale = await withTenant(companyId, (tx) =>
    tx.sale.findUnique({
      where: { id },
      include: { ...saleInclude, lines: { include: { returnLines: { select: { quantity: true } } } }, returns: true },
    }),
  );
  if (!sale) throw notFound();
  const cashier = await prisma.user.findUnique({ where: { id: sale.userId }, select: { name: true } });
  const lines = sale.lines.map(({ returnLines, ...l }) => ({
    ...l,
    returnedQty: returnLines.reduce((acc, r) => acc.plus(r.quantity.toString()), dec(0)).toString(),
  }));
  return { ...sale, lines, cashierName: cashier?.name ?? null };
}

// #endregion

/**
 * Convierte lo guardado en la BD (venta o devolución) al modelo de dominio
 * EinvoiceDocument que entiende el adaptador de Hacienda.
 */
import type { PaymentMethod } from "@prisma/client";
import { dec } from "@pos/shared";
import type { Tx } from "../../core/db.js";
import type { DocumentLine, EinvoiceDocument, Party } from "./adapter.js";

// #region Catálogos v4.4
/** Medio de pago (confirmar contra Anexos y Estructuras 4.4 vigentes). */
const PAYMENT_CODE: Record<PaymentMethod, string> = {
  CASH: "01",
  CARD: "02",
  TRANSFER: "04",
  SINPE_MOVIL: "06",
  OTHER: "99",
};
// #endregion

// #region Carga
const fullInclude = {
  sale: { include: { lines: true, payments: true, customer: true } },
  saleReturn: {
    include: {
      lines: { include: { saleLine: true } },
      sale: { include: { customer: true, einvoice: true } },
    },
  },
} as const;

export async function loadEinvoice(tx: Tx, id: string) {
  return tx.einvoice.findUniqueOrThrow({ where: { id }, include: fullInclude });
}
type Loaded = Awaited<ReturnType<typeof loadEinvoice>>;
// #endregion

// #region Mapeo
export async function toDocument(tx: Tx, e: Loaded, systemProvider?: string): Promise<EinvoiceDocument> {
  const company = await tx.company.findUniqueOrThrow({ where: { id: e.companyId } });
  const issuer: Party = {
    idType: company.idType,
    idNumber: company.idNumber,
    name: company.legalName,
    tradeName: company.tradeName,
    activityCode: company.activityCode,
    email: company.email,
    phone: company.phone,
    location:
      company.province && company.canton && company.district && company.address
        ? { province: company.province, canton: company.canton, district: company.district, address: company.address }
        : null,
  };
  const s = (v: { toString(): string }) => v.toString();

  if (e.sale) {
    const sale = e.sale;
    return {
      type: e.type,
      clave: e.clave,
      consecutivo: e.consecutivo,
      issuedAt: sale.soldAt,
      issuer,
      receiver: sale.customer ?? undefined,
      lines: sale.lines.map<DocumentLine>((l, i) => ({
        number: i + 1,
        cabys: l.cabys,
        description: l.description,
        unit: l.unit,
        quantity: s(l.quantity),
        unitPrice: s(l.unitPrice),
        discount: s(l.discount),
        discountCode: l.discountCode,
        discountNature: l.discountNature,
        subtotal: s(l.subtotal),
        taxRate: s(l.taxRate),
        tax: s(l.tax),
        total: s(l.total),
      })),
      payments: sale.payments.map((p) => ({ code: PAYMENT_CODE[p.method], amount: s(p.amount) })),
      totals: { subtotal: s(sale.subtotal), discount: s(sale.discountTotal), tax: s(sale.taxTotal), total: s(sale.total) },
      // Sustituto de un comprobante rechazado (código 16).
      reference: e.refClave
        ? { clave: e.refClave, code: e.refCode!, docType: e.refDocType!, reason: "Sustituye comprobante rechazado", issuedAt: sale.soldAt }
        : undefined,
      systemProvider,
    };
  }

  if (e.saleReturn) {
    const r = e.saleReturn;
    const lines = r.lines.map<DocumentLine>((l, i) => {
      const share = dec(l.quantity.toString()).div(l.saleLine.quantity.toString());
      return {
        number: i + 1,
        cabys: l.saleLine.cabys,
        description: l.saleLine.description,
        unit: l.saleLine.unit,
        quantity: s(l.quantity),
        unitPrice: s(l.saleLine.unitPrice),
        discount: dec(l.saleLine.discount.toString()).mul(share).toDecimalPlaces(5).toString(),
        discountCode: l.saleLine.discountCode,
        discountNature: l.saleLine.discountNature,
        subtotal: s(l.subtotal),
        taxRate: s(l.saleLine.taxRate),
        tax: s(l.tax),
        total: s(l.total),
      };
    });
    const sum = (k: "subtotal" | "tax" | "total" | "discount") => lines.reduce((acc, l) => acc.plus(l[k]), dec(0)).toString();
    return {
      type: e.type,
      clave: e.clave,
      consecutivo: e.consecutivo,
      issuedAt: r.createdAt,
      issuer,
      receiver: r.sale.customer ?? undefined,
      lines,
      payments: [{ code: PAYMENT_CODE.CASH, amount: s(r.total) }],
      totals: { subtotal: sum("subtotal"), discount: sum("discount"), tax: sum("tax"), total: sum("total") },
      reference: { clave: e.refClave!, code: e.refCode!, docType: e.refDocType!, reason: r.reason, issuedAt: r.sale.soldAt },
      systemProvider,
    };
  }

  throw new Error(`Comprobante ${e.id} sin venta ni devolución`);
}
// #endregion

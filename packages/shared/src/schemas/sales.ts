import { z } from "zod";
import { DISCOUNT_CODE_LIST, normalizeId, RETURN_REFERENCE_CODES } from "../hacienda.js";
import { SupervisorApproval } from "./auth.js";
import { Money, PositiveMoney, Quantity, Reason, Uuid } from "./common.js";

// #region Medios de pago
/** Códigos de medio de pago del XML v4.4 entre paréntesis. */
export const PAYMENT_METHODS = ["CASH", "CARD", "SINPE_MOVIL", "TRANSFER", "OTHER"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  CASH: "Efectivo",
  CARD: "Tarjeta",
  SINPE_MOVIL: "SINPE Móvil",
  TRANSFER: "Transferencia",
  OTHER: "Otro",
};

export const PaymentInput = z
  .object({
    method: z.enum(PAYMENT_METHODS),
    amount: PositiveMoney,
    reference: z.string().trim().max(60).optional(),
  })
  .refine((p) => p.method !== "SINPE_MOVIL" || !!p.reference, {
    message: "Indique el comprobante de SINPE Móvil",
    path: ["reference"],
  });
// #endregion

// #region Venta
export const SaleLineInput = z
  .object({
    productId: Uuid,
    quantity: Quantity,
    /**
     * Precio con IVA que mostró la caja. En línea: si no coincide con el del
     * servidor se avisa (409). Sin internet: se acepta si estuvo vigente hace poco.
     */
    unitPrice: PositiveMoney.optional(),
    discount: Money.default("0"),
    /** Código de descuento v4.4 (obligatorio si hay descuento). */
    discountCode: z.enum(DISCOUNT_CODE_LIST).optional(),
    /** Descripción del motivo; obligatoria con el código 99 "Otro". */
    discountNature: z.string().trim().min(3).max(80).optional(),
  })
  .refine((l) => Number(l.discount) === 0 || !!l.discountCode, {
    message: "Indique el tipo de descuento",
    path: ["discountCode"],
  })
  .refine((l) => l.discountCode !== "99" || !!l.discountNature, {
    message: "Describa el motivo del descuento",
    path: ["discountNature"],
  });

export const SaleInput = z.object({
  /** UUID generado en la caja: reenviar la misma venta no la duplica. */
  id: Uuid,
  cashSessionId: Uuid,
  /** Con cliente identificado = factura electrónica; sin cliente = tiquete. */
  customerId: Uuid.optional(),
  soldAt: z.coerce.date(),
  offline: z.boolean().default(false),
  lines: z.array(SaleLineInput).min(1).max(500),
  payments: z.array(PaymentInput).min(1).max(10),
  supervisor: SupervisorApproval.optional(),
});
export type SaleInput = z.input<typeof SaleInput>;
// #endregion

// #region Devoluciones (nota de crédito)
export const ReturnInput = z.object({
  cashSessionId: Uuid,
  reason: Reason,
  /**
   * Código de referencia de la NC (anexos vigentes desde el 1/11/2026):
   * 01 anula · 02 corrige monto (periodo actual) · 13/14 lo mismo por error
   * material de un periodo anterior.
   */
  refCode: z.enum(RETURN_REFERENCE_CODES),
  lines: z
    .array(z.object({ saleLineId: Uuid, quantity: Quantity }))
    .min(1)
    .max(500),
});
export type ReturnInput = z.input<typeof ReturnInput>;
// #endregion

// #region Clientes
export const CustomerInput = z.object({
  idType: z.enum(["01", "02", "03", "04"]),
  idNumber: z.string().transform(normalizeId),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(200).optional(),
  activityCode: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});
// #endregion

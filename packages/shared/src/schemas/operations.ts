/** Caja (apertura, movimientos, arqueo), inventario y configuración. */
import { z } from "zod";
import { ActivityCode, Money, Percent, Quantity, Reason, SignedQuantity, Uuid } from "./common.js";

// #region Caja
export const OpenCashInput = z.object({ openingCash: Money });

export const CashMovementInput = z.object({
  type: z.enum(["IN", "OUT"]),
  amount: Money.refine((v) => Number(v) > 0, "Debe ser mayor que cero"),
  reason: Reason,
});

export const CloseCashInput = z.object({
  countedCash: Money,
  notes: z.string().trim().max(500).optional(),
});

/** Denominaciones de colones para el conteo guiado del arqueo. */
export const CRC_DENOMINATIONS = [20000, 10000, 5000, 2000, 1000, 500, 100, 50, 25, 10, 5] as const;
// #endregion

// #region Inventario
export const PurchaseInput = z.object({
  supplierId: Uuid.optional(),
  reference: z.string().trim().max(60).optional(),
  lines: z
    .array(z.object({ productId: Uuid, quantity: Quantity, unitCost: Money }))
    .min(1)
    .max(500),
});

export const AdjustmentInput = z.object({
  productId: Uuid,
  /** Positivo = entra, negativo = sale (merma, robo, vencido...). */
  quantity: SignedQuantity,
  reason: Reason,
});
// #endregion

// #region Empresa
export const CompanySettingsInput = z.object({
  tradeName: z.string().trim().max(120).optional(),
  email: z.string().trim().toLowerCase().email().max(200).optional(),
  phone: z
    .string()
    .transform((v) => v.replace(/\D/g, ""))
    .refine((v) => v === "" || /^\d{8}$/.test(v), "Teléfono de 8 dígitos")
    .optional(),
  // Ubicación del emisor: obligatoria en cada comprobante (Hacienda).
  province: z.enum(["1", "2", "3", "4", "5", "6", "7"]).optional(),
  canton: z.string().regex(/^\d{2}$/, "Cantón de 2 dígitos (ej. 01)").optional(),
  district: z.string().regex(/^\d{2}$/, "Distrito de 2 dígitos (ej. 01)").optional(),
  /** "Otras señas" en el XML. */
  address: z.string().trim().min(5).max(250).optional(),
  activityCode: ActivityCode.optional(),
  maxDiscountPct: Percent.optional(),
  targetMarginPct: Percent.optional(),
});

export const HaciendaCredentialsInput = z.object({
  username: z.string().trim().min(5).max(200),
  password: z.string().min(4).max(200),
  certPin: z.string().regex(/^\d{4}$/, "El PIN de la llave tiene 4 dígitos"),
  /** Archivo .p12 en base64 (se valida tamaño en el servidor). */
  certP12Base64: z.string().min(100).max(80_000),
});

export const BranchInput = z.object({
  number: z.coerce.number().int().min(1).max(999),
  name: z.string().trim().min(2).max(60),
  address: z.string().trim().max(250).optional(),
});

export const TerminalInput = z.object({
  branchId: Uuid,
  number: z.coerce.number().int().min(1).max(99999),
  name: z.string().trim().min(2).max(60),
});
// #endregion

/**
 * Piezas de validación reutilizables. Los montos viajan como texto decimal
 * (nunca float) y el servidor los convierte a Decimal.
 */
import { z } from "zod";
import { normalizeId } from "../hacienda.js";

// #region Montos y cantidades
const decimalString = (intDigits: number, decimals: number, signed = false) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim().replace(",", "."))
    .refine(
      (v) => new RegExp(`^${signed ? "-?" : ""}\\d{1,${intDigits}}(\\.\\d{1,${decimals}})?$`).test(v),
      "Número inválido",
    );

/** Monto en colones, hasta 5 decimales (precisión del XML v4.4). */
export const Money = decimalString(13, 5);
export const PositiveMoney = Money.refine((v) => Number(v) > 0, "Debe ser mayor que cero");
/** Cantidad hasta 3 decimales (venta a granel en kg). */
export const Quantity = decimalString(9, 3).refine((v) => Number(v) > 0, "Debe ser mayor que cero");
export const SignedQuantity = decimalString(9, 3, true).refine((v) => Number(v) !== 0, "No puede ser cero");
export const Percent = decimalString(3, 2).refine((v) => Number(v) <= 100, "Máximo 100%");
// #endregion

// #region Identificadores
export const Uuid = z.string().uuid();
export const Pin = z.string().regex(/^\d{4,6}$/, "PIN de 4 a 6 dígitos");
export const Reason = z.string().trim().min(3, "Indique el motivo").max(200);

/** Tipos de identificación de Hacienda. */
export const ID_TYPES = {
  "01": { label: "Cédula física", pattern: /^\d{9}$/ },
  // Desde 2026 las jurídicas nuevas pueden ser alfanuméricas (ej. 3101A00001).
  "02": { label: "Cédula jurídica", pattern: /^\d[0-9A-Z]{9}$/ },
  "03": { label: "DIMEX", pattern: /^\d{11,12}$/ },
  "04": { label: "NITE", pattern: /^\d{10}$/ },
} as const;
export type IdType = keyof typeof ID_TYPES;

export const Identification = z
  .object({
    idType: z.enum(["01", "02", "03", "04"]),
    idNumber: z.string().transform(normalizeId),
  })
  .refine((v) => ID_TYPES[v.idType].pattern.test(v.idNumber), {
    message: "Número de identificación inválido para el tipo",
    path: ["idNumber"],
  });

export const ActivityCode = z.string().regex(/^\d{6}$/, "Código de actividad de 6 dígitos");
// #endregion

// #region Consultas
export const DateRange = z.object({
  from: z.coerce.date(),
  to: z.coerce.date(),
});
// #endregion

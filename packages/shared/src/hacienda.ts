/**
 * Catálogos de Hacienda (Anexos y Estructuras v4.4, actualización obligatoria
 * desde el 1 de noviembre de 2026). Fuentes: KPMG NewsFlash 8/5/2026, PwC Tax &
 * Legal 2026, boletines de proveedores. VERIFICAR contra el documento oficial
 * "ActualizacionAnexosyEstructurasVersion4.4CEv2.pdf" antes de producción.
 */

// #region Códigos de referencia (Nota 9)
export const REFERENCE_CODES = {
  "01": "Anula documento de referencia",
  "02": "Corrige monto",
  "12": "Nota de crédito financiera por exoneración posterior a la facturación",
  "13": "Anula documento de referencia por error material",
  "14": "Corrige monto por error material",
  "15": "Sustituye comprobante electrónico por error material",
  "16": "Sustituye comprobante electrónico rechazado",
  "17": "Pago a comprobante electrónico (solo Recibo Electrónico de Pago)",
} as const;
export type ReferenceCode = keyof typeof REFERENCE_CODES;

/**
 * Códigos válidos en una nota de crédito por devolución.
 * 01/02 llevan el efecto al periodo de la nota; 13/14 al periodo del comprobante
 * original (corrección de un error de un mes anterior).
 */
export const RETURN_REFERENCE_CODES = ["01", "02", "13", "14"] as const satisfies readonly ReferenceCode[];
// #endregion

// #region Tipo de documento de referencia (Nota 10)
/** Tipo del comprobante que se referencia, según el tipo de documento propio. */
export const REFERENCE_DOC_TYPE = {
  FE: "01",
  ND: "02",
  NC: "03",
  TE: "04",
  /** Comprobante rechazado por Hacienda (se usa con el código 16). */
  RECHAZADO: "10",
  FEE: "19", // Factura electrónica de exportación (nuevo)
  REP: "20", // Recibo electrónico de pago (nuevo)
} as const;
// #endregion

// #region Descuentos (CodigoDescuento)
/**
 * v4.4 exige un código por descuento; 99 requiere describirlo. Numeración del
 * catálogo del XSD (01–09, 99); descripciones según la DGT citadas por prensa
 * especializada. VERIFICAR contra los Anexos oficiales.
 */
export const DISCOUNT_CODES = {
  "01": "Regalía",
  "02": "Regalía con IVA cobrado al cliente",
  "03": "Bonificación",
  "04": "Descuento por volumen",
  "05": "Descuento por temporada",
  "06": "Descuento promocional",
  "07": "Descuento comercial",
  "08": "Descuento por frecuencia (cliente frecuente)",
  "09": "Descuento sostenido",
  "99": "Otro (describa el motivo)",
} as const;
export type DiscountCode = keyof typeof DISCOUNT_CODES;
export const DISCOUNT_CODE_LIST = Object.keys(DISCOUNT_CODES) as [DiscountCode, ...DiscountCode[]];
// #endregion

// #region Unidades de medida
/**
 * Unidades del catálogo oficial útiles en abarrotes. Hacienda distingue
 * mayúsculas ("Kg", no "kg"): una unidad fuera del catálogo provoca rechazo.
 */
export const UNIT_LABELS = {
  Unid: "Unidad",
  Kg: "Kilogramo",
  L: "Litro",
  mL: "Mililitro",
  Gal: "Galón",
  Oz: "Onza",
  Sp: "Servicio profesional",
  Otros: "Otros",
} as const;
export type UnitCode = keyof typeof UNIT_LABELS;
export const UNIT_CODES = Object.keys(UNIT_LABELS) as [UnitCode, ...UnitCode[]];

/** Convierte unidades de versiones anteriores del sistema al catálogo oficial. */
export function toHaciendaUnit(unit: string): UnitCode {
  if (unit in UNIT_LABELS) return unit as UnitCode;
  if (unit.toLowerCase() === "kg") return "Kg";
  return "Unid";
}
// #endregion

// #region Tarifas de IVA (CodigoTarifaIVA)
/**
 * Código de tarifa del XML según el porcentaje. El 0% se reporta como
 * "10 Tarifa exenta"; si el producto es "0% sin derecho a crédito" (11) o
 * tiene otro tratamiento, confirmarlo con el contador.
 */
export const IVA_RATE_CODE: Record<string, string> = {
  "13": "08",
  "8": "07",
  "4": "04",
  "2": "03",
  "1": "02",
  "0.5": "09",
  "0": "10",
};
// #endregion

// #region Ubicación del emisor
export const PROVINCES = {
  "1": "San José",
  "2": "Alajuela",
  "3": "Cartago",
  "4": "Heredia",
  "5": "Guanacaste",
  "6": "Puntarenas",
  "7": "Limón",
} as const;
// #endregion

// #region Identificación
/**
 * Normaliza una identificación: sin guiones ni espacios, en mayúsculas.
 * Las cédulas jurídicas nuevas pueden traer letras (ej. 3-101-A00001), así que
 * nunca se deben eliminar los caracteres no numéricos.
 */
export const normalizeId = (v: string): string => v.replace(/[\s-]/g, "").toUpperCase();
// #endregion

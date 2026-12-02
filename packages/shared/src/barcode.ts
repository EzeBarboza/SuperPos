/**
 * Códigos de barras: detección de tipo, dígito verificador y códigos de balanza.
 */
import { dec, type Decimal } from "./money.js";

// #region Tipos
export const BARCODE_TYPES = ["EAN13", "EAN8", "UPCA", "CODE128", "INTERNAL"] as const;
export type BarcodeType = (typeof BARCODE_TYPES)[number];

export const BARCODE_PATTERN = /^[0-9A-Za-z-]{3,32}$/;
// #endregion

// #region Dígito verificador (GS1)
/** Valida el dígito verificador de EAN-8, UPC-A y EAN-13. */
export function hasValidGs1Checksum(code: string): boolean {
  if (!/^\d{8}$|^\d{12,13}$/.test(code)) return false;
  const digits = code.split("").map(Number);
  const check = digits.pop()!;
  const total = digits
    .reverse()
    .reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (total % 10)) % 10 === check;
}

export function detectBarcodeType(code: string): BarcodeType {
  if (/^2\d{12}$/.test(code)) return "INTERNAL";
  if (/^\d{13}$/.test(code) && hasValidGs1Checksum(code)) return "EAN13";
  if (/^\d{12}$/.test(code) && hasValidGs1Checksum(code)) return "UPCA";
  if (/^\d{8}$/.test(code) && hasValidGs1Checksum(code)) return "EAN8";
  return "CODE128";
}
// #endregion

// #region Códigos de balanza (prefijo 2)
/**
 * Etiqueta de balanza EAN-13: 2 F PPPPP VVVVV C
 *   F = indicador, P = PLU del producto, V = valor, C = verificador.
 * "price": V son colones; "weight": V son gramos.
 * El formato exacto depende de la balanza: se configura por empresa.
 */
export type ScaleMode = "price" | "weight";

export interface ScaleBarcode {
  plu: string;
  mode: ScaleMode;
  /** Colones (price) o kilogramos (weight). */
  value: Decimal;
}

export function parseScaleBarcode(code: string, mode: ScaleMode = "price"): ScaleBarcode | null {
  if (!/^2\d{12}$/.test(code) || !hasValidGs1Checksum(code)) return null;
  const plu = code.slice(2, 7);
  const raw = dec(code.slice(7, 12));
  return { plu, mode, value: mode === "weight" ? raw.div(1000) : raw };
}
// #endregion

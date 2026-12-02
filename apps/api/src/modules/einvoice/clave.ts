/**
 * Clave numérica (50 dígitos) y consecutivo (20 dígitos) de Hacienda.
 */
import { randomInt } from "node:crypto";
import { normalizeId } from "@pos/shared";

// #region Catálogos
/** Código de tipo de comprobante dentro del consecutivo. */
export const DOC_CODE = { FE: "01", ND: "02", NC: "03", TE: "04" } as const;
export type DocType = keyof typeof DOC_CODE;

/** Situación del comprobante dentro de la clave. */
export const SITUACION = { NORMAL: "1", CONTINGENCIA: "2", SIN_INTERNET: "3" } as const;
export type Situacion = (typeof SITUACION)[keyof typeof SITUACION];
// #endregion

// #region Consecutivo
/** sucursal(3) + terminal(5) + tipo(2) + número(10) */
export function consecutivo(branch: number, terminal: number, type: DocType, number: number): string {
  if (!Number.isInteger(number) || number < 1 || number > 9_999_999_999) throw new RangeError("número fuera de rango");
  if (branch < 1 || branch > 999 || terminal < 1 || terminal > 99_999) throw new RangeError("sucursal o terminal fuera de rango");
  return String(branch).padStart(3, "0") + String(terminal).padStart(5, "0") + DOC_CODE[type] + String(number).padStart(10, "0");
}
// #endregion

// #region Clave
/**
 * país(3)=506 + día(2) + mes(2) + año(2) + identificación(12) + consecutivo(20)
 * + situación(1) + código de seguridad(8). Fecha en hora de Costa Rica (UTC-6, sin horario de verano).
 */
export function clave(opts: {
  date: Date;
  idNumber: string;
  consecutivo: string;
  situacion?: Situacion;
  securityCode?: string;
}): string {
  const cr = new Date(opts.date.getTime() - 6 * 3600_000);
  const dd = String(cr.getUTCDate()).padStart(2, "0");
  const mm = String(cr.getUTCMonth() + 1).padStart(2, "0");
  const yy = String(cr.getUTCFullYear() % 100).padStart(2, "0");
  // Las cédulas jurídicas nuevas pueden traer letras: solo se quitan guiones y espacios.
  const id = normalizeId(opts.idNumber).padStart(12, "0");
  if (!/^[0-9A-Z]{12}$/.test(id)) throw new Error("identificación inválida");
  if (!/^\d{20}$/.test(opts.consecutivo)) throw new Error("consecutivo inválido");
  const security = opts.securityCode ?? String(randomInt(0, 100_000_000)).padStart(8, "0");
  if (!/^\d{8}$/.test(security)) throw new Error("código de seguridad inválido");

  const result = `506${dd}${mm}${yy}${id}${opts.consecutivo}${opts.situacion ?? SITUACION.NORMAL}${security}`;
  if (!/^[0-9A-Z]{50}$/.test(result)) throw new Error("clave inválida");
  return result;
}
// #endregion

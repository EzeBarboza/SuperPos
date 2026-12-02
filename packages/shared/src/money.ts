/**
 * Dinero sin punto flotante. Todo monto se maneja como Decimal y se redondea
 * a 5 decimales (precisión del XML v4.4 de Hacienda).
 */
import { Decimal as DecimalBase } from "decimal.js";

// #region Configuración
/** Constructor aislado: no altera la configuración global de decimal.js. */
export const Decimal = DecimalBase.clone({ precision: 40, rounding: DecimalBase.ROUND_HALF_UP });
export type Decimal = InstanceType<typeof Decimal>;
export type DecimalValue = string | number | Decimal;

export const MONEY_DECIMALS = 5;
export const QTY_DECIMALS = 3;
// #endregion

// #region Construcción y redondeo
export const dec = (v: DecimalValue): Decimal => new Decimal(v);

export const roundMoney = (v: Decimal): Decimal => v.toDecimalPlaces(MONEY_DECIMALS);

/** Redondea hacia arriba al múltiplo más cercano (p. ej. ₡5 para precios de góndola). */
export function roundUpTo(v: DecimalValue, step: number): Decimal {
  const d = dec(v);
  if (step <= 0) return d;
  return d.div(step).ceil().mul(step);
}

export const sum = (values: Decimal[]): Decimal => values.reduce((a, b) => a.plus(b), dec(0));
// #endregion

// #region Formato
const crc = new Intl.NumberFormat("es-CR", {
  style: "currency",
  currency: "CRC",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** ₡1 234,5 — solo para mostrar; nunca para calcular. */
export const formatCRC = (v: DecimalValue): string => crc.format(dec(v).toNumber());
// #endregion

/**
 * Cálculo de IVA y totales. La caja (offline) y el servidor usan exactamente
 * estas funciones, así el total que ve el cliente es el que se factura.
 */
import { dec, roundMoney, roundUpTo, sum, type Decimal, type DecimalValue } from "./money.js";

// #region Tarifas
/**
 * Tarifas de IVA de Costa Rica (Ley 9635). Confirmar con el contador los casos
 * de canasta básica y tarifas reducidas antes de producción.
 */
export const TAX_RATES = [
  { rate: 13, label: "13% general" },
  { rate: 8, label: "8% transitorio" },
  { rate: 4, label: "4% reducida" },
  { rate: 2, label: "2% reducida" },
  { rate: 1, label: "1% canasta básica" },
  { rate: 0.5, label: "0,5% reducida" },
  { rate: 0, label: "Exento" },
] as const;

export type TaxRate = (typeof TAX_RATES)[number]["rate"];
export const isTaxRate = (r: number): r is TaxRate => TAX_RATES.some((t) => t.rate === r);
// #endregion

// #region Líneas de venta
export interface LineInput {
  /** Precio unitario con IVA incluido (precio de góndola). */
  unitPrice: DecimalValue;
  quantity: DecimalValue;
  taxRate: DecimalValue;
  /** Descuento total de la línea, con IVA incluido. */
  discount?: DecimalValue;
}

export interface LineAmounts {
  /** Precio unitario sin IVA (lo que va al XML). */
  unitPriceNet: Decimal;
  discount: Decimal;
  /** Base imponible de la línea. */
  subtotal: Decimal;
  tax: Decimal;
  /** Total con IVA. subtotal + tax === total, siempre. */
  total: Decimal;
}

export class LineError extends RangeError {
  constructor(public readonly code: "cantidad_invalida" | "descuento_invalido") {
    super(code);
  }
}

export function computeLine(l: LineInput): LineAmounts {
  const qty = dec(l.quantity);
  const price = dec(l.unitPrice);
  const discount = dec(l.discount ?? 0);
  if (qty.lte(0)) throw new LineError("cantidad_invalida");

  const gross = price.mul(qty);
  if (discount.lt(0) || discount.gt(gross)) throw new LineError("descuento_invalido");

  const factor = dec(1).plus(dec(l.taxRate).div(100));
  const total = roundMoney(gross.minus(discount));
  const subtotal = roundMoney(total.div(factor));
  return {
    unitPriceNet: roundMoney(price.div(factor)),
    discount: roundMoney(discount),
    subtotal,
    tax: total.minus(subtotal),
    total,
  };
}

/** Porcentaje que representa el descuento sobre el bruto de la línea. */
export function discountPct(l: LineInput): Decimal {
  const gross = dec(l.unitPrice).mul(l.quantity);
  return gross.isZero() ? dec(0) : dec(l.discount ?? 0).div(gross).mul(100);
}
// #endregion

// #region Totales
export interface SaleTotals {
  subtotal: Decimal;
  tax: Decimal;
  discount: Decimal;
  total: Decimal;
}

export function computeTotals(lines: LineAmounts[]): SaleTotals {
  return {
    subtotal: sum(lines.map((l) => l.subtotal)),
    tax: sum(lines.map((l) => l.tax)),
    discount: sum(lines.map((l) => l.discount)),
    total: sum(lines.map((l) => l.total)),
  };
}

export interface PaymentLike {
  method: string;
  amount: DecimalValue;
}

export interface PaymentCheck {
  paid: Decimal;
  missing: Decimal;
  change: Decimal;
  /** El vuelto solo puede salir del efectivo: tarjeta o SINPE no dan vuelto. */
  valid: boolean;
}

export function checkPayments(total: Decimal, payments: PaymentLike[]): PaymentCheck {
  const paid = sum(payments.map((p) => dec(p.amount)));
  const cash = sum(payments.filter((p) => p.method === "CASH").map((p) => dec(p.amount)));
  const missing = max0(total.minus(paid));
  const change = max0(paid.minus(total));
  return { paid, missing, change, valid: missing.isZero() && change.lte(cash) };
}

const max0 = (v: Decimal): Decimal => (v.isNegative() ? dec(0) : v);
// #endregion

// #region Margen y precio sugerido
/** Margen sobre el precio de venta sin IVA: (neto - costo) / neto × 100. */
export function marginPct(cost: DecimalValue, priceWithTax: DecimalValue, taxRate: DecimalValue): Decimal {
  const net = dec(priceWithTax).div(dec(1).plus(dec(taxRate).div(100)));
  return net.isZero() ? dec(0) : net.minus(cost).div(net).mul(100);
}

/** Precio con IVA que logra el margen deseado, redondeado hacia arriba a ₡5. */
export function suggestedPrice(cost: DecimalValue, targetMarginPct: DecimalValue, taxRate: DecimalValue, step = 5): Decimal {
  const m = dec(targetMarginPct).div(100);
  if (m.gte(1)) throw new RangeError("margen_invalido");
  const net = dec(cost).div(dec(1).minus(m));
  return roundUpTo(net.mul(dec(1).plus(dec(taxRate).div(100))), step);
}
// #endregion

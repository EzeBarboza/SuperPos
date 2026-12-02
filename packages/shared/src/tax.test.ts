import { describe, expect, it } from "vitest";
import { checkPayments, computeLine, computeTotals, discountPct, LineError, marginPct, suggestedPrice } from "./tax.js";
import { dec } from "./money.js";

// #region Líneas
describe("computeLine", () => {
  it("separa base e IVA de un precio con IVA incluido", () => {
    const l = computeLine({ unitPrice: "1130", quantity: "2", taxRate: 13 });
    expect(l.total.toString()).toBe("2260");
    expect(l.subtotal.toString()).toBe("2000");
    expect(l.tax.toString()).toBe("260");
    expect(l.unitPriceNet.toString()).toBe("1000");
  });

  it("subtotal + IVA siempre suma el total, aun con decimales periódicos", () => {
    const l = computeLine({ unitPrice: "999", quantity: "1.375", taxRate: 13, discount: "7" });
    expect(l.subtotal.plus(l.tax).toString()).toBe(l.total.toString());
  });

  it("producto exento no lleva IVA", () => {
    const l = computeLine({ unitPrice: "500", quantity: "3", taxRate: 0 });
    expect(l.tax.isZero()).toBe(true);
  });

  it("rechaza descuentos mayores al bruto y cantidades no positivas", () => {
    expect(() => computeLine({ unitPrice: "100", quantity: "1", taxRate: 13, discount: "101" })).toThrow(LineError);
    expect(() => computeLine({ unitPrice: "100", quantity: "0", taxRate: 13 })).toThrow(LineError);
  });

  it("calcula el porcentaje de descuento", () => {
    expect(discountPct({ unitPrice: "1000", quantity: "2", taxRate: 13, discount: "200" }).toString()).toBe("10");
  });
});
// #endregion

// #region Totales y pagos
describe("computeTotals / checkPayments", () => {
  const lines = [
    computeLine({ unitPrice: "1130", quantity: "1", taxRate: 13 }),
    computeLine({ unitPrice: "520", quantity: "1", taxRate: 4 }),
  ];
  const totals = computeTotals(lines);

  it("suma las líneas", () => {
    expect(totals.total.toString()).toBe("1650");
    expect(totals.subtotal.plus(totals.tax).toString()).toBe("1650");
  });

  it("calcula vuelto solo desde efectivo", () => {
    const ok = checkPayments(totals.total, [{ method: "CASH", amount: "2000" }]);
    expect(ok.valid).toBe(true);
    expect(ok.change.toString()).toBe("350");

    const card = checkPayments(totals.total, [{ method: "CARD", amount: "2000" }]);
    expect(card.valid).toBe(false);
  });

  it("detecta pago insuficiente", () => {
    const r = checkPayments(totals.total, [{ method: "SINPE_MOVIL", amount: "1000" }]);
    expect(r.valid).toBe(false);
    expect(r.missing.toString()).toBe("650");
  });
});
// #endregion

// #region Margen
describe("margen", () => {
  it("calcula margen sobre el neto", () => {
    expect(marginPct("800", "1130", 13).toString()).toBe("20");
  });

  it("sugiere precio redondeado a ₡5", () => {
    // costo 800, margen 20% → neto 1000 → 1130 con IVA
    expect(suggestedPrice("800", "20", 13).toString()).toBe("1130");
    expect(suggestedPrice("801", "20", 13).equals(dec("1135"))).toBe(true);
  });
});
// #endregion

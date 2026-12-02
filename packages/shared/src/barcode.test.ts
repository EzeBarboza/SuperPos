import { describe, expect, it } from "vitest";
import { detectBarcodeType, hasValidGs1Checksum, parseScaleBarcode } from "./barcode.js";
import { can } from "./roles.js";

// #region Códigos de barras
describe("códigos de barras", () => {
  it("valida dígito verificador EAN-13 y UPC-A", () => {
    expect(hasValidGs1Checksum("4006381333931")).toBe(true);
    expect(hasValidGs1Checksum("4006381333932")).toBe(false);
    expect(hasValidGs1Checksum("036000291452")).toBe(true);
  });

  it("detecta el tipo", () => {
    expect(detectBarcodeType("4006381333931")).toBe("EAN13");
    expect(detectBarcodeType("036000291452")).toBe("UPCA");
    expect(detectBarcodeType("ABC-123")).toBe("CODE128");
  });

  it("lee etiquetas de balanza por precio y por peso", () => {
    // 2 0 01234 01500 C → PLU 01234, ₡1500 / 1,5 kg
    const base = "200123401500";
    const check = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].find((d) => hasValidGs1Checksum(base + d))!;
    const code = base + check;

    expect(detectBarcodeType(code)).toBe("INTERNAL");
    const price = parseScaleBarcode(code, "price")!;
    expect(price.plu).toBe("01234");
    expect(price.value.toString()).toBe("1500");
    expect(parseScaleBarcode(code, "weight")!.value.toString()).toBe("1.5");
    expect(parseScaleBarcode("4006381333931")).toBeNull();
  });
});
// #endregion

// #region Permisos
describe("permisos", () => {
  it("el cajero vende pero no cambia precios ni ve reportes", () => {
    expect(can("CASHIER", "sales.create")).toBe(true);
    expect(can("CASHIER", "prices.write")).toBe(false);
    expect(can("CASHIER", "reports.read")).toBe(false);
  });

  it("solo el dueño carga la llave de Hacienda", () => {
    expect(can("OWNER", "hacienda.credentials")).toBe(true);
    expect(can("ADMIN", "hacienda.credentials")).toBe(false);
    expect(can(undefined, "products.read")).toBe(false);
  });
});
// #endregion

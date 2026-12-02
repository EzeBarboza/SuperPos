import { describe, expect, it } from "vitest";
import { clave, consecutivo, SITUACION } from "./clave.js";

// #region Consecutivo
describe("consecutivo", () => {
  it("arma 20 dígitos: sucursal, terminal, tipo y número", () => {
    expect(consecutivo(1, 1, "TE", 42)).toBe("00100001040000000042");
    expect(consecutivo(12, 345, "NC", 1)).toBe("01200345030000000001");
  });

  it("rechaza valores fuera de rango", () => {
    expect(() => consecutivo(1, 1, "FE", 0)).toThrow(RangeError);
    expect(() => consecutivo(1000, 1, "FE", 1)).toThrow(RangeError);
  });
});
// #endregion

// #region Clave
describe("clave", () => {
  it("arma 50 dígitos con la fecha en hora de Costa Rica", () => {
    const c = clave({
      date: new Date("2026-10-07T03:00:00Z"), // 6 oct 21:00 en CR
      idNumber: "3-101-123456",
      consecutivo: consecutivo(1, 1, "FE", 1),
      securityCode: "12345678",
    });
    expect(c).toHaveLength(50);
    expect(c.slice(0, 9)).toBe("506061026");
    expect(c.slice(9, 21)).toBe("003101123456");
    expect(c.slice(-9)).toBe("112345678");
  });

  it("acepta cédulas jurídicas alfanuméricas (formato nuevo 2026)", () => {
    const c = clave({ date: new Date(), idNumber: "3-101-a00001", consecutivo: consecutivo(1, 1, "TE", 1), securityCode: "00000001" });
    expect(c).toHaveLength(50);
    expect(c.slice(9, 21)).toBe("003101A00001");
  });

  it("marca la situación sin internet", () => {
    const c = clave({ date: new Date(), idNumber: "3101123456", consecutivo: consecutivo(1, 1, "TE", 9), situacion: SITUACION.SIN_INTERNET });
    expect(c.charAt(41)).toBe("3");
  });
});
// #endregion

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decrypt, encrypt, safeEqual, sha256 } from "./crypto.js";

const key = randomBytes(32).toString("base64");

// #region Cifrado
describe("encrypt/decrypt", () => {
  it("recupera el valor original", () => {
    const blob = encrypt("1234", key, "company:a:certPin");
    expect(blob.startsWith("v1:")).toBe(true);
    expect(decrypt(blob, key, "company:a:certPin").toString()).toBe("1234");
  });

  it("falla si se copia a otra empresa o campo (AAD)", () => {
    const blob = encrypt("1234", key, "company:a:certPin");
    expect(() => decrypt(blob, key, "company:b:certPin")).toThrow();
    expect(() => decrypt(blob, key, "company:a:haciendaPass")).toThrow();
  });

  it("falla con otra llave maestra o datos alterados", () => {
    const blob = encrypt("secreto", key, "x");
    expect(() => decrypt(blob, randomBytes(32).toString("base64"), "x")).toThrow();
    const tampered = blob.slice(0, -4) + (blob.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect(() => decrypt(tampered, key, "x")).toThrow();
  });
});
// #endregion

// #region Tokens
describe("tokens", () => {
  it("compara en tiempo constante", () => {
    expect(safeEqual(sha256("a"), sha256("a"))).toBe(true);
    expect(safeEqual(sha256("a"), sha256("b"))).toBe(false);
    expect(safeEqual("corto", "más largo")).toBe(false);
  });
});
// #endregion

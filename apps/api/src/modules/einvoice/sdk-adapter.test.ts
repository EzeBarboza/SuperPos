/**
 * Valida el XML generado contra el XSD v4.4 oficial (incluido en el SDK) y la
 * firma XAdES-EPES con un certificado de prueba. No contacta a Hacienda.
 */
import forge from "node-forge";
import { signXml, validateDocumentXml } from "@dojocoding/hacienda-sdk";
import { describe, expect, it } from "vitest";
import type { EinvoiceDocument } from "./adapter.js";
import { clave, consecutivo } from "./clave.js";
import { allocatePayments, buildDocumentXml, crDateTime } from "./sdk-adapter.js";

// #region Datos de prueba
const issuedAt = new Date("2026-11-04T18:30:00Z");

function doc(type: EinvoiceDocument["type"], over: Partial<EinvoiceDocument> = {}): EinvoiceDocument {
  const cons = consecutivo(1, 1, type, 7);
  return {
    type,
    clave: clave({ date: issuedAt, idNumber: "3101123456", consecutivo: cons, securityCode: "12345678" }),
    consecutivo: cons,
    issuedAt,
    systemProvider: "3101123456",
    issuer: {
      idType: "02",
      idNumber: "3101123456",
      name: "MiniSúper de Prueba S.A.",
      tradeName: "MiniSúper Demo",
      activityCode: "472101",
      email: "facturas@example.com",
      phone: "22223333",
      location: { province: "1", canton: "01", district: "01", address: "Frente al parque central" },
    },
    lines: [
      // Arroz 1 kg, IVA 1 %, 2 unidades a ₡1 050 con IVA → neto 1 039,60396
      { number: 1, cabys: "2311000000100", description: "Arroz 1 kg", unit: "Unid", quantity: "2", unitPrice: "1039.60396", discount: "0", subtotal: "2079.20792", taxRate: "1", tax: "20.79208", total: "2100" },
      // Refresco, IVA 13 %, con descuento promocional de ₡113 (con IVA)
      { number: 2, cabys: "2441000000200", description: "Refresco cola 2,5 L", unit: "Unid", quantity: "1", unitPrice: "1681.41593", discount: "113", discountCode: "06", subtotal: "1581.41593", taxRate: "13", tax: "205.58407", total: "1787" },
    ],
    payments: [{ code: "01", amount: "5000" }],
    totals: { subtotal: "3660.62385", discount: "113", tax: "226.37615", total: "3887" },
    ...over,
  };
}

const customer = { idType: "01", idNumber: "112340567", name: "Cliente de Prueba", email: "cliente@example.com" };

/** Certificado RSA autofirmado empaquetado como .p12 (solo para pruebas). */
function testP12(pin: string): Buffer {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 86_400_000);
  const attrs = [{ name: "commonName", value: "PRUEBA" }, { name: "countryName", value: "CR" }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], pin, { algorithm: "3des" });
  return Buffer.from(forge.asn1.toDer(asn1).getBytes(), "binary");
}
// #endregion

// #region XML contra el esquema oficial
describe("XML v4.4", () => {
  it.each([
    ["tiquete", doc("TE")],
    ["factura", doc("FE", { receiver: customer })],
    [
      "nota de crédito de un tiquete (código 01)",
      doc("NC", { reference: { clave: doc("TE").clave, code: "01", docType: "04", reason: "Devolución", issuedAt } }),
    ],
    [
      "sustituto de un rechazado (código 16, tipo 10)",
      doc("TE", { reference: { clave: doc("TE").clave, code: "16", docType: "10", reason: "Sustituye comprobante rechazado", issuedAt } }),
    ],
  ])("%s cumple el XSD", async (_name, d) => {
    const xml = buildDocumentXml(d);
    const result = await validateDocumentXml(xml);
    expect(result.issues).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("lleva la ubicación, el proveedor de sistemas y el código de descuento", () => {
    const xml = buildDocumentXml(doc("TE"));
    expect(xml).toContain("<ProveedorSistemas>3101123456</ProveedorSistemas>");
    expect(xml).toContain("<OtrasSenas>Frente al parque central</OtrasSenas>");
    expect(xml).toContain("<CodigoDescuento>06</CodigoDescuento>");
    expect(xml).toContain("<CodigoTarifaIVA>08</CodigoTarifaIVA>");
  });

  it("rechaza sin dirección de la empresa ni proveedor de sistemas", () => {
    const d = doc("TE");
    expect(() => buildDocumentXml({ ...d, issuer: { ...d.issuer, location: null } })).toThrow(/provincia/);
    expect(() => buildDocumentXml({ ...d, systemProvider: undefined })).toThrow(/SYSTEM_PROVIDER_ID/);
  });
});
// #endregion

// #region Firma
describe("firma XAdES-EPES", () => {
  it("firma y la estructura de la firma es válida", async () => {
    const signed = await signXml(buildDocumentXml(doc("TE")), testP12("1234"), "1234");
    const result = await validateDocumentXml(signed, { requireSignature: true });
    expect(result.issues).toEqual([]);
    expect(signed).toContain("ds:Signature");
  }, 30_000);
});
// #endregion

// #region Medios de pago y fechas
describe("utilidades", () => {
  it("el vuelto no se reporta: solo lo aplicado a la venta", () => {
    expect(allocatePayments(3887, [{ code: "01", amount: "5000" }])).toEqual([{ tipoMedioPago: "01", totalMedioPago: 3887 }]);
    expect(allocatePayments(3887, [{ code: "01", amount: "2000" }, { code: "06", amount: "1887" }])).toEqual([
      { tipoMedioPago: "06", totalMedioPago: 1887 },
      { tipoMedioPago: "01", totalMedioPago: 2000 },
    ]);
  });

  it("fecha en hora de Costa Rica", () => {
    expect(crDateTime(issuedAt)).toBe("2026-11-04T12:30:00-06:00");
  });
});
// #endregion

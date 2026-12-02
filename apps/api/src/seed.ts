/**
 * Datos de prueba: empresa, sucursal 001, caja 00001, usuarios y productos.
 * Las contraseñas y PIN se generan al azar y se muestran una sola vez.
 */
import { randomBytes, randomInt } from "node:crypto";
import { detectBarcodeType } from "@pos/shared";
import { prisma, withTenant } from "./core/db.js";
import { redis } from "./core/redis.js";
import { hashSecret } from "./modules/auth/auth.service.js";

// #region Credenciales temporales
const ownerPassword = `${randomBytes(9).toString("base64url")}9a`;
const cashierPin = String(randomInt(0, 1_000_000)).padStart(6, "0");
const ownerPin = String(randomInt(0, 1_000_000)).padStart(6, "0");
// #endregion

// #region Empresa y usuarios
if (await prisma.company.findUnique({ where: { idNumber: "3101000000" } })) {
  console.info("Los datos de prueba ya existen.");
  process.exit(0);
}

const company = await prisma.company.create({
  data: {
    idType: "02",
    idNumber: "3101000000",
    legalName: "MiniSúper de Prueba S.A.",
    tradeName: "MiniSúper Demo",
    activityCode: "472101",
    email: "demo@example.com",
    province: "1",
    canton: "01",
    district: "01",
    address: "Dirección de prueba, frente al parque central",
  },
});

await prisma.user.createMany({
  data: [
    { companyId: company.id, name: "Dueño Demo", email: "dueno@example.com", role: "OWNER", passwordHash: await hashSecret(ownerPassword), pinHash: await hashSecret(ownerPin) },
    { companyId: company.id, name: "Cajera Demo", email: "caja1@example.com", role: "CASHIER", pinHash: await hashSecret(cashierPin) },
  ],
});
// #endregion

// #region Estructura y catálogo
const DEMO_PRODUCTS = [
  { name: "Arroz 1 kg", barcode: "7441000000017", cabys: "2311000000100", taxRate: 1, cost: "850", price: "1050" },
  { name: "Frijoles negros 800 g", barcode: "7441000000024", cabys: "2111000000100", taxRate: 1, cost: "1100", price: "1350" },
  { name: "Refresco cola 2,5 L", barcode: "7441000000031", cabys: "2441000000200", taxRate: 13, cost: "1300", price: "1900" },
  { name: "Jabón de baño", barcode: "7441000000048", cabys: "3532100000100", taxRate: 13, cost: "450", price: "700" },
];

await withTenant(company.id, async (tx) => {
  const branch = await tx.branch.create({ data: { companyId: company.id, number: 1, name: "Principal" } });
  await tx.terminal.create({ data: { companyId: company.id, branchId: branch.id, number: 1, name: "Caja 1" } });
  const category = await tx.category.create({ data: { companyId: company.id, name: "Abarrotes" } });
  for (const p of DEMO_PRODUCTS) {
    await tx.product.create({
      data: {
        companyId: company.id,
        name: p.name,
        cabys: p.cabys,
        taxRate: p.taxRate,
        cost: p.cost,
        price: p.price,
        stock: 50,
        minStock: 10,
        categoryId: category.id,
        barcodes: { create: { companyId: company.id, code: p.barcode, type: detectBarcodeType(p.barcode) } },
      },
    });
  }
});
// #endregion

// #region Salida
console.info(`
Datos de prueba creados (los CAByS son de ejemplo: verifíquelos).

  Dueño:   dueno@example.com
           contraseña temporal: ${ownerPassword}
           PIN de supervisor:   ${ownerPin}
  Cajera:  "Cajera Demo", PIN ${cashierPin}

Al entrar como dueño se le pedirá configurar MFA (Google Authenticator, Authy...).
Luego, en Configuración → Cajas, registre este equipo como "Caja 1".
`);
await prisma.$disconnect();
redis.disconnect();
// #endregion

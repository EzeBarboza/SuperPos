/**
 * Reglas del catálogo: alta por escaneo, códigos alternos, cambio de precio
 * con historial inmutable y cambio masivo (con vista previa).
 */
import {
  BulkPriceInput,
  dec,
  detectBarcodeType,
  parseScaleBarcode,
  PriceChangeInput,
  ProductCreateInput,
  ProductUpdateInput,
  roundUpTo,
  type DecimalValue,
  type ScaleMode,
} from "@pos/shared";
import type { z } from "zod";
import { audit } from "../../core/audit.js";
import type { Tx } from "../../core/db.js";
import { notFound, unprocessable } from "../../core/errors.js";
import type { Actor } from "../../core/session.js";

// #region Utilidades de precio
/** El costo se guarda sin IVA; el precio de góndola, con IVA. Se comparan netos. */
export function isBelowCost(priceWithTax: DecimalValue, cost: DecimalValue, taxRate: DecimalValue): boolean {
  const net = dec(priceWithTax).div(dec(1).plus(dec(taxRate).div(100)));
  return net.lt(cost);
}

const productInclude = { barcodes: { select: { code: true, type: true } } } as const;
// #endregion

// #region Búsqueda por código
export interface CodeLookup {
  product: Awaited<ReturnType<typeof findProductByBarcode>>;
  /** Presente si el código era una etiqueta de balanza. */
  scale?: { mode: ScaleMode; value: string };
}

function findProductByBarcode(tx: Tx, companyId: string, code: string) {
  return tx.productBarcode
    .findUnique({ where: { companyId_code: { companyId, code } }, include: { product: { include: productInclude } } })
    .then((hit) => (hit?.product.active ? hit.product : null));
}

export async function lookupCode(tx: Tx, companyId: string, code: string, scaleMode: ScaleMode = "price"): Promise<CodeLookup | null> {
  const product = await findProductByBarcode(tx, companyId, code);
  if (product) return { product };

  const scale = parseScaleBarcode(code, scaleMode);
  if (!scale) return null;
  const byPlu = await tx.product.findFirst({ where: { companyId, plu: scale.plu, active: true }, include: productInclude });
  return byPlu ? { product: byPlu, scale: { mode: scale.mode, value: scale.value.toString() } } : null;
}
// #endregion

// #region Alta y edición
export async function createProduct(tx: Tx, actor: Actor, input: z.output<typeof ProductCreateInput>) {
  if (isBelowCost(input.price, input.cost, input.taxRate) && !input.confirmBelowCost) {
    throw unprocessable("precio_bajo_costo");
  }
  const { barcode, confirmBelowCost: _confirm, ...data } = input;
  const product = await tx.product.create({
    data: {
      ...data,
      companyId: actor.companyId,
      barcodes: { create: { companyId: actor.companyId, code: barcode, type: detectBarcodeType(barcode) } },
    },
    include: productInclude,
  });
  await tx.priceHistory.create({
    data: { companyId: actor.companyId, productId: product.id, oldPrice: 0, newPrice: input.price, cost: input.cost, userId: actor.userId, reason: "Alta de producto" },
  });
  await audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "create", entity: "product", entityId: product.id, after: input, ip: actor.ip });
  return product;
}

export async function updateProduct(tx: Tx, actor: Actor, id: string, input: z.output<typeof ProductUpdateInput>) {
  const before = await tx.product.findUnique({ where: { id } });
  if (!before) throw notFound();
  const product = await tx.product.update({ where: { id }, data: input, include: productInclude });
  await audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "update", entity: "product", entityId: id, before, after: input, ip: actor.ip });
  return product;
}
// #endregion

// #region Cambio de precio
export async function changePrice(tx: Tx, actor: Actor, id: string, input: z.output<typeof PriceChangeInput>) {
  // Bloqueo de fila: dos cambios simultáneos no pierden historial.
  await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${id} FOR UPDATE`;
  const product = await tx.product.findUnique({ where: { id } });
  if (!product) throw notFound();
  if (isBelowCost(input.price, product.cost, product.taxRate) && !input.confirmBelowCost) {
    throw unprocessable("precio_bajo_costo", { cost: product.cost.toString() });
  }

  const updated = await tx.product.update({ where: { id }, data: { price: input.price }, include: productInclude });
  await tx.priceHistory.create({
    data: { companyId: actor.companyId, productId: id, oldPrice: product.price, newPrice: input.price, cost: product.cost, userId: actor.userId, reason: input.reason },
  });
  await audit(tx, {
    companyId: actor.companyId,
    userId: actor.userId,
    action: "change_price",
    entity: "product",
    entityId: id,
    before: { price: product.price },
    after: { price: input.price, reason: input.reason },
    ip: actor.ip,
  });
  return updated;
}
// #endregion

// #region Cambio masivo
export interface BulkPreviewRow {
  id: string;
  name: string;
  oldPrice: string;
  newPrice: string;
  belowCost: boolean;
}

export async function bulkChangePrice(tx: Tx, actor: Actor, input: z.output<typeof BulkPriceInput>) {
  const products = await tx.product.findMany({
    where: {
      active: true,
      ...(input.categoryId ? { categoryId: input.categoryId } : {}),
      ...(input.supplierId ? { supplierId: input.supplierId } : {}),
    },
    orderBy: { name: "asc" },
    take: 2000,
  });

  const rows: BulkPreviewRow[] = products.map((p) => {
    const raw = input.mode === "percent" ? dec(p.price.toString()).mul(dec(1).plus(dec(input.value).div(100))) : dec(p.price.toString()).plus(input.value);
    const newPrice = raw.lte(0) ? dec(0) : roundUpTo(raw, input.roundTo);
    return {
      id: p.id,
      name: p.name,
      oldPrice: p.price.toString(),
      newPrice: newPrice.toString(),
      belowCost: newPrice.lte(0) || isBelowCost(newPrice, p.cost.toString(), p.taxRate.toString()),
    };
  });
  if (input.dryRun) return { applied: 0, rows };

  // Los que quedarían bajo el costo no se aplican: se revisan uno por uno.
  const toApply = rows.filter((r) => !r.belowCost && r.newPrice !== r.oldPrice);
  for (const r of toApply) {
    const p = products.find((x) => x.id === r.id)!;
    await tx.product.update({ where: { id: r.id }, data: { price: r.newPrice } });
    await tx.priceHistory.create({
      data: { companyId: actor.companyId, productId: r.id, oldPrice: r.oldPrice, newPrice: r.newPrice, cost: p.cost, userId: actor.userId, reason: input.reason },
    });
  }
  await audit(tx, {
    companyId: actor.companyId,
    userId: actor.userId,
    action: "bulk_price",
    entity: "product",
    after: { ...input, applied: toApply.length },
    ip: actor.ip,
  });
  return { applied: toApply.length, rows };
}
// #endregion

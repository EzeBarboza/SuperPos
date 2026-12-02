/**
 * Rutas del catálogo: productos, códigos, precios, categorías, proveedores,
 * CAByS y sincronización para la caja sin internet.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  AddBarcodeInput,
  Barcode,
  BulkPriceInput,
  CategoryInput,
  detectBarcodeType,
  PriceChangeInput,
  ProductCreateInput,
  ProductQuery,
  ProductUpdateInput,
  SupplierInput,
} from "@pos/shared";
import { audit } from "../../core/audit.js";
import { isUniqueViolation, withTenant } from "../../core/db.js";
import { AppError, conflict, notFound } from "../../core/errors.js";
import { IdParams } from "../../core/http.js";
import { actorOf } from "../../core/session.js";
import { requirePermission } from "../auth/guards.js";
import { searchCabys } from "./cabys.js";
import { bulkChangePrice, changePrice, createProduct, lookupCode, updateProduct } from "./products.service.js";

// #region Validación
const CodeParams = z.object({ code: Barcode });
const BarcodeParams = IdParams.extend({ code: Barcode });
const SyncQuery = z.object({ since: z.coerce.date().optional() });
const SYNC_PAGE = 1000;

const duplicateAsConflict = (e: unknown): never => {
  if (isUniqueViolation(e)) throw conflict("codigo_duplicado");
  throw e;
};
// #endregion

export async function catalogRoutes(app: FastifyInstance) {
  const read = { preHandler: requirePermission("products.read") };
  const write = { preHandler: requirePermission("products.write") };

  // #region Escaneo
  /** 404 = el código no existe: la app abre el alta con el código ya cargado. */
  app.get("/api/products/by-code/:code", read, async (req) => {
    const { code } = CodeParams.parse(req.params);
    const { companyId } = actorOf(req);
    const hit = await withTenant(companyId, (tx) => lookupCode(tx, companyId, code));
    if (!hit) throw new AppError(404, "no_existe", { code });
    return hit;
  });
  // #endregion

  // #region Consulta
  app.get("/api/products", read, async (req) => {
    const q = ProductQuery.parse(req.query);
    const { companyId } = actorOf(req);
    return withTenant(companyId, (tx) =>
      tx.product.findMany({
        where: {
          active: true,
          ...(q.categoryId ? { categoryId: q.categoryId } : {}),
          ...(q.q ? { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { barcodes: { some: { code: q.q } } }] } : {}),
        },
        include: { barcodes: { select: { code: true } }, category: { select: { name: true } } },
        orderBy: { name: "asc" },
        take: q.take,
      }),
    );
  });

  app.get("/api/products/:id", read, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { companyId } = actorOf(req);
    const product = await withTenant(companyId, (tx) =>
      tx.product.findUnique({
        where: { id },
        include: {
          barcodes: { select: { code: true, type: true } },
          category: { select: { id: true, name: true } },
          supplier: { select: { id: true, name: true } },
          priceHistory: { orderBy: { createdAt: "desc" }, take: 10 },
        },
      }),
    );
    if (!product) throw notFound();
    return product;
  });

  /** Catálogo incremental para IndexedDB (incluye inactivos para borrarlos en la caja). */
  app.get("/api/catalog/sync", read, async (req) => {
    const { since } = SyncQuery.parse(req.query);
    const { companyId } = actorOf(req);
    const items = await withTenant(companyId, (tx) =>
      tx.product.findMany({
        where: since ? { updatedAt: { gt: since } } : { active: true },
        select: {
          id: true, name: true, price: true, taxRate: true, cabys: true, unit: true, plu: true,
          stock: true, active: true, updatedAt: true, barcodes: { select: { code: true } },
        },
        orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
        take: SYNC_PAGE,
      }),
    );
    return { items, until: items.at(-1)?.updatedAt ?? since ?? null, more: items.length === SYNC_PAGE };
  });
  // #endregion

  // #region Alta, edición y códigos
  app.post("/api/products", write, async (req, reply) => {
    const input = ProductCreateInput.parse(req.body);
    const actor = actorOf(req);
    const product = await withTenant(actor.companyId, (tx) => createProduct(tx, actor, input)).catch(duplicateAsConflict);
    return reply.code(201).send(product);
  });

  app.patch("/api/products/:id", write, async (req) => {
    const { id } = IdParams.parse(req.params);
    const input = ProductUpdateInput.parse(req.body);
    const actor = actorOf(req);
    return withTenant(actor.companyId, (tx) => updateProduct(tx, actor, id, input)).catch(duplicateAsConflict);
  });

  app.post("/api/products/:id/barcodes", write, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { barcode } = AddBarcodeInput.parse(req.body);
    const actor = actorOf(req);
    await withTenant(actor.companyId, async (tx) => {
      if (!(await tx.product.findUnique({ where: { id } }))) throw notFound();
      await tx.productBarcode.create({ data: { companyId: actor.companyId, productId: id, code: barcode, type: detectBarcodeType(barcode) } });
      await tx.product.update({ where: { id }, data: { updatedAt: new Date() } }); // la caja lo vuelve a sincronizar
      await audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "add_barcode", entity: "product", entityId: id, after: { barcode }, ip: actor.ip });
    }).catch(duplicateAsConflict);
    return reply.code(201).send({ ok: true });
  });

  app.delete("/api/products/:id/barcodes/:code", write, async (req) => {
    const { id, code } = BarcodeParams.parse(req.params);
    const actor = actorOf(req);
    await withTenant(actor.companyId, async (tx) => {
      const remaining = await tx.productBarcode.count({ where: { productId: id } });
      if (remaining <= 1) throw conflict("ultimo_codigo");
      const { count } = await tx.productBarcode.deleteMany({ where: { productId: id, code } });
      if (!count) throw notFound();
      await tx.product.update({ where: { id }, data: { updatedAt: new Date() } });
      await audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "remove_barcode", entity: "product", entityId: id, before: { barcode: code }, ip: actor.ip });
    });
    return { ok: true };
  });
  // #endregion

  // #region Precios
  app.patch("/api/products/:id/price", { preHandler: requirePermission("prices.write") }, async (req) => {
    const { id } = IdParams.parse(req.params);
    const input = PriceChangeInput.parse(req.body);
    const actor = actorOf(req);
    return withTenant(actor.companyId, (tx) => changePrice(tx, actor, id, input));
  });

  app.post("/api/products/bulk-price", { preHandler: requirePermission("prices.write") }, async (req) => {
    const input = BulkPriceInput.parse(req.body);
    const actor = actorOf(req);
    return withTenant(actor.companyId, (tx) => bulkChangePrice(tx, actor, input), { timeout: 60_000 });
  });
  // #endregion

  // #region Categorías y proveedores
  app.get("/api/categories", read, async (req) => {
    const { companyId } = actorOf(req);
    return withTenant(companyId, (tx) => tx.category.findMany({ orderBy: { name: "asc" } }));
  });

  app.post("/api/categories", write, async (req, reply) => {
    const input = CategoryInput.parse(req.body);
    const { companyId } = actorOf(req);
    const category = await withTenant(companyId, (tx) => tx.category.create({ data: { ...input, companyId } })).catch(duplicateAsConflict);
    return reply.code(201).send(category);
  });

  app.get("/api/suppliers", read, async (req) => {
    const { companyId } = actorOf(req);
    return withTenant(companyId, (tx) => tx.supplier.findMany({ orderBy: { name: "asc" } }));
  });

  app.post("/api/suppliers", write, async (req, reply) => {
    const input = SupplierInput.parse(req.body);
    const { companyId } = actorOf(req);
    const supplier = await withTenant(companyId, (tx) => tx.supplier.create({ data: { ...input, companyId } }));
    return reply.code(201).send(supplier);
  });
  // #endregion

  // #region CAByS
  app.get("/api/cabys", { ...write, config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req) => {
    const { q } = z.object({ q: z.string().trim().min(3).max(60) }).parse(req.query);
    try {
      return await searchCabys(q);
    } catch (e) {
      req.log.warn({ err: e }, "CAByS no disponible");
      throw new AppError(503, "cabys_no_disponible");
    }
  });
  // #endregion
}

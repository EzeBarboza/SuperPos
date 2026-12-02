/**
 * Inventario: entradas por compra, ajustes con motivo y alertas de stock bajo.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AdjustmentInput, dec, PurchaseInput } from "@pos/shared";
import { audit } from "../../core/audit.js";
import { prisma, withTenant } from "../../core/db.js";
import { unprocessable } from "../../core/errors.js";
import { actorOf } from "../../core/session.js";
import { requirePermission } from "../auth/guards.js";
import { isBelowCost } from "../catalog/products.service.js";

// #region Validación
const MovementsQuery = z.object({ productId: z.string().uuid(), take: z.coerce.number().int().min(1).max(200).default(50) });
// #endregion

export async function inventoryRoutes(app: FastifyInstance) {
  const write = { preHandler: requirePermission("inventory.write") };

  // #region Entradas por compra
  /**
   * Suma stock y actualiza el último costo. Devuelve los productos cuyo precio
   * quedó por debajo del nuevo costo, para revisarlos de inmediato.
   */
  app.post("/api/inventory/purchases", write, async (req, reply) => {
    const input = PurchaseInput.parse(req.body);
    const actor = actorOf(req);
    const result = await withTenant(actor.companyId, async (tx) => {
      const ids = input.lines.map((l) => l.productId);
      const products = await tx.product.findMany({ where: { id: { in: ids } } });
      if (products.length !== new Set(ids).size) throw unprocessable("producto_no_existe");

      const belowCost: Array<{ id: string; name: string; price: string; cost: string }> = [];
      for (const l of input.lines) {
        const p = products.find((x) => x.id === l.productId)!;
        await tx.product.update({ where: { id: p.id }, data: { stock: { increment: l.quantity }, cost: l.unitCost } });
        await tx.stockMovement.create({
          data: { companyId: actor.companyId, productId: p.id, type: "PURCHASE", quantity: l.quantity, unitCost: l.unitCost, reference: input.reference, userId: actor.userId },
        });
        if (isBelowCost(p.price.toString(), l.unitCost, p.taxRate.toString())) {
          belowCost.push({ id: p.id, name: p.name, price: p.price.toString(), cost: l.unitCost });
        }
      }
      await audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "purchase", entity: "inventory", after: input, ip: actor.ip });
      return { lines: input.lines.length, belowCost };
    });
    return reply.code(201).send(result);
  });
  // #endregion

  // #region Ajustes
  app.post("/api/inventory/adjustments", write, async (req, reply) => {
    const input = AdjustmentInput.parse(req.body);
    const actor = actorOf(req);
    const product = await withTenant(actor.companyId, async (tx) => {
      const before = await tx.product.findUnique({ where: { id: input.productId } });
      if (!before) throw unprocessable("producto_no_existe");
      const p = await tx.product.update({ where: { id: input.productId }, data: { stock: { increment: input.quantity } } });
      await tx.stockMovement.create({
        data: { companyId: actor.companyId, productId: p.id, type: "ADJUSTMENT", quantity: input.quantity, reason: input.reason, userId: actor.userId },
      });
      await audit(tx, {
        companyId: actor.companyId,
        userId: actor.userId,
        action: "adjust",
        entity: "product",
        entityId: p.id,
        before: { stock: before.stock },
        after: { stock: p.stock, quantity: input.quantity, reason: input.reason },
        ip: actor.ip,
      });
      return p;
    });
    return reply.code(201).send(product);
  });
  // #endregion

  // #region Consultas
  app.get("/api/inventory/low-stock", { preHandler: requirePermission("products.read") }, async (req) => {
    const { companyId } = actorOf(req);
    const items = await withTenant(companyId, (tx) =>
      tx.product.findMany({
        where: { active: true, stock: { lte: prisma.product.fields.minStock } },
        select: { id: true, name: true, stock: true, minStock: true, unit: true, supplier: { select: { name: true } } },
        orderBy: { name: "asc" },
        take: 500,
      }),
    );
    return items.map((p) => ({ ...p, missing: dec(p.minStock.toString()).minus(p.stock.toString()).toString() }));
  });

  app.get("/api/inventory/movements", { preHandler: requirePermission("products.read") }, async (req) => {
    const q = MovementsQuery.parse(req.query);
    const { companyId } = actorOf(req);
    return withTenant(companyId, (tx) =>
      tx.stockMovement.findMany({ where: { productId: q.productId }, orderBy: { createdAt: "desc" }, take: q.take }),
    );
  });
  // #endregion
}

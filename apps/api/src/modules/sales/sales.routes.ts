/**
 * Rutas de venta y devolución.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ReturnInput, SaleInput } from "@pos/shared";
import { withTenant } from "../../core/db.js";
import { IdParams, pageArgs, Pagination } from "../../core/http.js";
import { actorOf } from "../../core/session.js";
import { requirePermission } from "../auth/guards.js";
import { enqueueSafely } from "../einvoice/queue.js";
import { createReturn, createSale, getSale, saleInclude } from "./sales.service.js";

// #region Validación
const ListQuery = Pagination.extend({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
// #endregion

export async function saleRoutes(app: FastifyInstance) {
  // #region Venta
  app.post("/api/sales", { preHandler: requirePermission("sales.create") }, async (req, reply) => {
    const input = SaleInput.parse(req.body);
    const actor = actorOf(req);
    const { sale, created } = await createSale(actor, input);
    // Fuera de la transacción: la venta ya quedó; Hacienda va en segundo plano.
    if (created && sale.einvoice) await enqueueSafely({ einvoiceId: sale.einvoice.id, companyId: actor.companyId }, req.log);
    return reply.code(created ? 201 : 200).send(sale);
  });

  app.post("/api/sales/:id/returns", { preHandler: requirePermission("sales.return") }, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const input = ReturnInput.parse(req.body);
    const actor = actorOf(req);
    const result = await createReturn(actor, id, input);
    await enqueueSafely({ einvoiceId: result.einvoice.id, companyId: actor.companyId }, req.log);
    return reply.code(201).send(result);
  });
  // #endregion

  // #region Consultas
  /** Últimas ventas de esta caja (reimpresión de tiquete). */
  app.get("/api/sales/recent", { preHandler: requirePermission("sales.create") }, async (req) => {
    const actor = actorOf(req);
    if (!actor.terminalId) return [];
    return withTenant(actor.companyId, (tx) =>
      tx.sale.findMany({
        where: { cashSession: { terminalId: actor.terminalId } },
        include: { einvoice: saleInclude.einvoice },
        orderBy: { soldAt: "desc" },
        take: 20,
      }),
    );
  });

  app.get("/api/sales", { preHandler: requirePermission("reports.read") }, async (req) => {
    const q = ListQuery.parse(req.query);
    const { companyId } = actorOf(req);
    return withTenant(companyId, async (tx) => {
      const where = { soldAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lt: q.to } : {}) } };
      const [items, total] = await Promise.all([
        tx.sale.findMany({ where, include: { einvoice: saleInclude.einvoice, customer: saleInclude.customer }, orderBy: { soldAt: "desc" }, ...pageArgs(q) }),
        tx.sale.count({ where }),
      ]);
      return { items, total };
    });
  });

  app.get("/api/sales/:id", { preHandler: requirePermission("sales.create") }, async (req) => {
    const { id } = IdParams.parse(req.params);
    return getSale(actorOf(req).companyId, id);
  });
  // #endregion
}

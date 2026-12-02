/**
 * Monitor de comprobantes: estado ante Hacienda, reintento manual y
 * sustitución de rechazados.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../core/audit.js";
import { withTenant } from "../../core/db.js";
import { conflict, notFound } from "../../core/errors.js";
import { IdParams, pageArgs, Pagination } from "../../core/http.js";
import { actorOf } from "../../core/session.js";
import { requirePermission } from "../auth/guards.js";
import { replaceRejected } from "./issue.js";
import { enqueueEinvoice } from "./queue.js";

// #region Validación
const ListQuery = Pagination.extend({
  status: z.enum(["PENDING", "SENT", "ACCEPTED", "REJECTED", "ERROR"]).optional(),
});
// #endregion

export async function einvoiceRoutes(app: FastifyInstance) {
  const manage = { preHandler: requirePermission("einvoices.manage") };

  // #region Consulta
  app.get("/api/einvoices", manage, async (req) => {
    const q = ListQuery.parse(req.query);
    const { companyId } = actorOf(req);
    return withTenant(companyId, async (tx) => {
      const where = q.status ? { status: q.status } : {};
      const [items, total, counts] = await Promise.all([
        tx.einvoice.findMany({
          where,
          select: { id: true, type: true, clave: true, consecutivo: true, status: true, attempts: true, errorDetail: true, createdAt: true, saleId: true, returnId: true },
          orderBy: { createdAt: "desc" },
          ...pageArgs(q),
        }),
        tx.einvoice.count({ where }),
        tx.einvoice.groupBy({ by: ["status"], _count: { _all: true } }),
      ]);
      return { items, total, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) };
    });
  });
  // #endregion

  // #region Reintento
  /** Solo para ERROR. Un RECHAZADO no se reintenta: se corrige y se emite uno nuevo. */
  app.post("/api/einvoices/:id/retry", manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    const actor = actorOf(req);
    await withTenant(actor.companyId, async (tx) => {
      const e = await tx.einvoice.findUnique({ where: { id } });
      if (!e) throw notFound();
      if (e.status !== "ERROR") throw conflict("solo_error_se_reintenta");
      await audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "retry", entity: "einvoice", entityId: id, ip: actor.ip });
    });
    await enqueueEinvoice({ einvoiceId: id, companyId: actor.companyId });
    return { ok: true };
  });

  /**
   * Emite el sustituto de un comprobante RECHAZADO (código 16). Antes se deben
   * corregir los datos que causaron el rechazo (producto, cliente, empresa).
   */
  app.post("/api/einvoices/:id/replace", manage, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const actor = actorOf(req);
    const replacement = await withTenant(actor.companyId, async (tx) => {
      const e = await tx.einvoice.findUnique({ where: { id } });
      if (!e) throw notFound();
      if (e.status !== "REJECTED") throw conflict("solo_rechazado_se_sustituye");
      const created = await replaceRejected(tx, id);
      if (!created) throw conflict("rechazado_sin_venta");
      await audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "replace_rejected", entity: "einvoice", entityId: id, after: { replacementId: created.id }, ip: actor.ip });
      return created;
    });
    await enqueueEinvoice({ einvoiceId: replacement.id, companyId: actor.companyId });
    return reply.code(201).send(replacement);
  });
  // #endregion
}

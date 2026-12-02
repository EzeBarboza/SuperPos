/**
 * Clientes: opcionales en tiquete, obligatorios (con cédula) en factura.
 * Datos personales bajo la Ley 8968: solo lo necesario para facturar.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { CustomerInput, ID_TYPES } from "@pos/shared";
import { audit } from "../../core/audit.js";
import { withTenant } from "../../core/db.js";
import { unprocessable } from "../../core/errors.js";
import { actorOf } from "../../core/session.js";
import { requirePermission } from "../auth/guards.js";

// #region Validación
const Search = z.object({ q: z.string().trim().min(2).max(60) });
// #endregion

export async function customerRoutes(app: FastifyInstance) {
  // #region Búsqueda
  app.get("/api/customers", { preHandler: requirePermission("sales.create") }, async (req) => {
    const { q } = Search.parse(req.query);
    const { companyId } = actorOf(req);
    const digits = q.replace(/\D/g, "");
    return withTenant(companyId, (tx) =>
      tx.customer.findMany({
        where: {
          OR: [{ name: { contains: q, mode: "insensitive" } }, ...(digits.length >= 4 ? [{ idNumber: { startsWith: digits } }] : [])],
        },
        orderBy: { name: "asc" },
        take: 15,
      }),
    );
  });
  // #endregion

  // #region Alta o actualización por cédula
  app.post("/api/customers", { preHandler: requirePermission("customers.write") }, async (req, reply) => {
    const input = CustomerInput.parse(req.body);
    if (!ID_TYPES[input.idType].pattern.test(input.idNumber)) throw unprocessable("identificacion_invalida");
    const actor = actorOf(req);
    const customer = await withTenant(actor.companyId, async (tx) => {
      const c = await tx.customer.upsert({
        where: { companyId_idNumber: { companyId: actor.companyId, idNumber: input.idNumber } },
        create: { ...input, companyId: actor.companyId },
        update: input,
      });
      await audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "upsert", entity: "customer", entityId: c.id, ip: actor.ip });
      return c;
    });
    return reply.code(201).send(customer);
  });
  // #endregion
}

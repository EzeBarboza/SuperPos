/**
 * Caja: apertura, entradas/salidas de efectivo y cierre con arqueo.
 * Efectivo esperado = apertura + cobros en efectivo − vueltos + entradas − salidas.
 */
import type { FastifyInstance } from "fastify";
import { CashMovementInput, CloseCashInput, dec, OpenCashInput } from "@pos/shared";
import { audit } from "../../core/audit.js";
import { withTenant, type Tx } from "../../core/db.js";
import { conflict, forbidden, notFound } from "../../core/errors.js";
import { IdParams } from "../../core/http.js";
import { actorOf, type Actor } from "../../core/session.js";
import { requirePermission } from "../auth/guards.js";

// #region Resumen de caja
const toStr = (v: { toString(): string } | null | undefined) => (v ?? 0).toString();

export async function cashSummary(tx: Tx, sessionId: string) {
  const session = await tx.cashSession.findUnique({ where: { id: sessionId } });
  if (!session) throw notFound();

  const [byMethod, sales, moves] = await Promise.all([
    tx.payment.groupBy({ by: ["method"], where: { sale: { cashSessionId: sessionId } }, _sum: { amount: true } }),
    tx.sale.aggregate({ where: { cashSessionId: sessionId }, _sum: { changeDue: true, total: true }, _count: { _all: true } }),
    tx.cashMovement.groupBy({ by: ["type"], where: { cashSessionId: sessionId }, _sum: { amount: true } }),
  ]);

  const methodTotal = (m: string) => dec(toStr(byMethod.find((b) => b.method === m)?._sum.amount));
  const moveTotal = (t: "IN" | "OUT") => dec(toStr(moves.find((m) => m.type === t)?._sum.amount));
  const expected = dec(session.openingCash.toString())
    .plus(methodTotal("CASH"))
    .minus(toStr(sales._sum.changeDue))
    .plus(moveTotal("IN"))
    .minus(moveTotal("OUT"));

  return {
    session,
    salesCount: sales._count._all,
    salesTotal: toStr(sales._sum.total),
    byMethod: Object.fromEntries(byMethod.map((b) => [b.method, toStr(b._sum.amount)])),
    cashIn: moveTotal("IN").toString(),
    cashOut: moveTotal("OUT").toString(),
    expectedCash: expected.toString(),
  };
}

function requireTerminal(actor: Actor): string {
  if (!actor.terminalId) throw forbidden("equipo_no_registrado");
  return actor.terminalId;
}

async function openSessionOf(tx: Tx, actor: Actor, id: string) {
  const session = await tx.cashSession.findUnique({ where: { id } });
  if (!session || session.terminalId !== actor.terminalId) throw notFound();
  if (session.closedAt) throw conflict("caja_cerrada");
  return session;
}
// #endregion

export async function cashRoutes(app: FastifyInstance) {
  const operate = { preHandler: requirePermission("cash.operate") };

  // #region Consulta
  app.get("/api/cash/current", operate, async (req) => {
    const actor = actorOf(req);
    const terminalId = requireTerminal(actor);
    return withTenant(actor.companyId, async (tx) => {
      const open = await tx.cashSession.findFirst({ where: { terminalId, closedAt: null } });
      return open ? cashSummary(tx, open.id) : null;
    });
  });

  app.get("/api/cash/:id/summary", operate, async (req) => {
    const { id } = IdParams.parse(req.params);
    const actor = actorOf(req);
    return withTenant(actor.companyId, (tx) => cashSummary(tx, id));
  });
  // #endregion

  // #region Apertura, movimientos y cierre
  app.post("/api/cash/open", operate, async (req, reply) => {
    const { openingCash } = OpenCashInput.parse(req.body);
    const actor = actorOf(req);
    const terminalId = requireTerminal(actor);
    const session = await withTenant(actor.companyId, async (tx) => {
      // Bloquea la terminal: dos aperturas simultáneas no crean dos cajas.
      await tx.$queryRaw`SELECT id FROM "Terminal" WHERE id = ${terminalId} FOR UPDATE`;
      if (await tx.cashSession.findFirst({ where: { terminalId, closedAt: null } })) throw conflict("caja_ya_abierta");
      const s = await tx.cashSession.create({ data: { companyId: actor.companyId, terminalId, userId: actor.userId, openingCash } });
      await audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "open", entity: "cash_session", entityId: s.id, after: { openingCash }, ip: actor.ip });
      return s;
    });
    return reply.code(201).send(session);
  });

  app.post("/api/cash/:id/movements", operate, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const input = CashMovementInput.parse(req.body);
    const actor = actorOf(req);
    const movement = await withTenant(actor.companyId, async (tx) => {
      await openSessionOf(tx, actor, id);
      const m = await tx.cashMovement.create({ data: { ...input, companyId: actor.companyId, cashSessionId: id, userId: actor.userId } });
      await audit(tx, { companyId: actor.companyId, userId: actor.userId, action: `cash_${input.type.toLowerCase()}`, entity: "cash_session", entityId: id, after: input, ip: actor.ip });
      return m;
    });
    return reply.code(201).send(movement);
  });

  app.post("/api/cash/:id/close", operate, async (req) => {
    const { id } = IdParams.parse(req.params);
    const input = CloseCashInput.parse(req.body);
    const actor = actorOf(req);
    return withTenant(actor.companyId, async (tx) => {
      await openSessionOf(tx, actor, id);
      const summary = await cashSummary(tx, id);
      const difference = dec(input.countedCash).minus(summary.expectedCash);
      const closed = await tx.cashSession.update({
        where: { id },
        data: {
          expectedCash: summary.expectedCash,
          countedCash: input.countedCash,
          difference: difference.toString(),
          notes: input.notes,
          closedAt: new Date(),
          closedBy: actor.userId,
        },
      });
      await audit(tx, {
        companyId: actor.companyId,
        userId: actor.userId,
        action: "close",
        entity: "cash_session",
        entityId: id,
        after: { expected: summary.expectedCash, counted: input.countedCash, difference: difference.toString() },
        ip: actor.ip,
      });
      return { ...summary, session: closed };
    });
  });
  // #endregion
}

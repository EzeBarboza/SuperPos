/**
 * Reportes básicos del MVP: ventas por día, medio de pago, cajero,
 * productos más vendidos y utilidad.
 */
import type { FastifyInstance } from "fastify";
import { DateRange } from "@pos/shared";
import { prisma, withTenant } from "../../core/db.js";
import { badRequest } from "../../core/errors.js";
import { actorOf } from "../../core/session.js";
import { requirePermission } from "../auth/guards.js";

// #region Límites
const MAX_RANGE_DAYS = 366;
const s = (v: { toString(): string } | null | undefined) => (v ?? 0).toString();
// #endregion

export async function reportRoutes(app: FastifyInstance) {
  // #region Resumen
  app.get("/api/reports/summary", { preHandler: requirePermission("reports.read") }, async (req) => {
    const { from, to } = DateRange.parse(req.query);
    if (to <= from || to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000) throw badRequest("rango_invalido");
    const { companyId } = actorOf(req);
    const range = { soldAt: { gte: from, lt: to } };

    const data = await withTenant(companyId, async (tx) => {
      const [totals, byMethod, byCashier, top, daily, profit, byTaxRate] = await Promise.all([
        tx.sale.aggregate({ where: range, _sum: { total: true, taxTotal: true, discountTotal: true }, _count: { _all: true } }),
        tx.payment.groupBy({ by: ["method"], where: { sale: range }, _sum: { amount: true } }),
        tx.sale.groupBy({ by: ["userId"], where: range, _sum: { total: true }, _count: { _all: true } }),
        tx.saleLine.groupBy({
          by: ["productId", "description"],
          where: { sale: range },
          _sum: { quantity: true, total: true },
          orderBy: { _sum: { total: "desc" } },
          take: 10,
        }),
        tx.$queryRaw<Array<{ day: string; count: number; total: string }>>`
          SELECT to_char(("soldAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Costa_Rica', 'YYYY-MM-DD') AS day,
                 COUNT(*)::int AS count, SUM(total)::text AS total
          FROM "Sale"
          WHERE "soldAt" >= ${from} AND "soldAt" < ${to}
          GROUP BY 1 ORDER BY 1`,
        tx.$queryRaw<Array<{ profit: string | null }>>`
          SELECT SUM(l.subtotal - l."unitCost" * l.quantity)::text AS profit
          FROM "SaleLine" l JOIN "Sale" v ON v.id = l."saleId"
          WHERE v."soldAt" >= ${from} AND v."soldAt" < ${to}`,
        // Base e IVA por tarifa: insumo para la declaración mensual D-104.
        tx.saleLine.groupBy({
          by: ["taxRate"],
          where: { sale: range },
          _sum: { subtotal: true, tax: true, total: true },
          orderBy: { taxRate: "desc" },
        }),
      ]);
      return { totals, byMethod, byCashier, top, daily, byTaxRate, profit: profit[0]?.profit ?? "0" };
    });

    const cashiers = await prisma.user.findMany({
      where: { companyId, id: { in: data.byCashier.map((c) => c.userId) } },
      select: { id: true, name: true },
    });

    return {
      salesCount: data.totals._count._all,
      total: s(data.totals._sum.total),
      tax: s(data.totals._sum.taxTotal),
      discount: s(data.totals._sum.discountTotal),
      grossProfit: data.profit,
      byMethod: data.byMethod.map((m) => ({ method: m.method, amount: s(m._sum.amount) })),
      byCashier: data.byCashier.map((c) => ({
        userId: c.userId,
        name: cashiers.find((u) => u.id === c.userId)?.name ?? "—",
        count: c._count._all,
        total: s(c._sum.total),
      })),
      topProducts: data.top.map((t) => ({ productId: t.productId, name: t.description, quantity: s(t._sum.quantity), total: s(t._sum.total) })),
      daily: data.daily,
      byTaxRate: data.byTaxRate.map((t) => ({ rate: s(t.taxRate), base: s(t._sum.subtotal), tax: s(t._sum.tax), total: s(t._sum.total) })),
    };
  });
  // #endregion
}

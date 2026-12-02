/**
 * Empresa, sucursales, terminales y credenciales de Hacienda.
 */
import type { FastifyInstance } from "fastify";
import { BranchInput, CompanySettingsInput, HaciendaCredentialsInput, TerminalInput } from "@pos/shared";
import { audit } from "../../core/audit.js";
import { isUniqueViolation, prisma, withTenant } from "../../core/db.js";
import { conflict, notFound, unprocessable } from "../../core/errors.js";
import { IdParams } from "../../core/http.js";
import { sealSecret } from "../../core/secrets.js";
import { actorOf } from "../../core/session.js";
import { issueDeviceToken } from "../auth/device.js";
import { requireAuth, requirePermission, requireRecentMfa } from "../auth/guards.js";

// #region Constantes
const MAX_P12_BYTES = 50_000;
const PUBLIC_FIELDS = {
  id: true,
  idType: true,
  idNumber: true,
  legalName: true,
  tradeName: true,
  activityCode: true,
  email: true,
  phone: true,
  province: true,
  canton: true,
  district: true,
  address: true,
  maxDiscountPct: true,
  targetMarginPct: true,
  haciendaSetAt: true,
} as const;
// #endregion

export async function companyRoutes(app: FastifyInstance) {
  // #region Empresa
  app.get("/api/company", { preHandler: requireAuth }, async (req) => {
    const { companyId } = actorOf(req);
    const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: PUBLIC_FIELDS });
    // Los secretos nunca salen de la API: solo se informa si están configurados.
    return { ...company, haciendaConfigured: !!company.haciendaSetAt };
  });

  app.patch("/api/company", { preHandler: requirePermission("settings.write") }, async (req) => {
    const input = CompanySettingsInput.parse(req.body);
    const actor = actorOf(req);
    const before = await prisma.company.findUniqueOrThrow({ where: { id: actor.companyId }, select: PUBLIC_FIELDS });
    const after = await prisma.company.update({ where: { id: actor.companyId }, data: input, select: PUBLIC_FIELDS });
    await withTenant(actor.companyId, (tx) =>
      audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "update", entity: "company", entityId: actor.companyId, before, after, ip: actor.ip }),
    );
    return after;
  });

  /** Llave criptográfica y credenciales de API: solo el dueño, con MFA reciente. */
  app.put(
    "/api/company/hacienda",
    { preHandler: [requirePermission("hacienda.credentials"), requireRecentMfa(10)], config: { rateLimit: { max: 5, timeWindow: "1 minute" } } },
    async (req) => {
      const input = HaciendaCredentialsInput.parse(req.body);
      const actor = actorOf(req);
      const p12 = Buffer.from(input.certP12Base64, "base64");
      // Un PKCS#12 es una estructura ASN.1 DER: empieza con SEQUENCE (0x30).
      if (p12.length === 0 || p12.length > MAX_P12_BYTES || p12[0] !== 0x30) throw unprocessable("p12_invalido");

      const id = actor.companyId;
      await prisma.company.update({
        where: { id },
        data: {
          haciendaUserEnc: sealSecret(id, "haciendaUser", input.username),
          haciendaPassEnc: sealSecret(id, "haciendaPass", input.password),
          certP12Enc: sealSecret(id, "certP12", p12),
          certPinEnc: sealSecret(id, "certPin", input.certPin),
          haciendaSetAt: new Date(),
        },
      });
      await withTenant(id, (tx) =>
        audit(tx, { companyId: id, userId: actor.userId, action: "set_hacienda_credentials", entity: "company", entityId: id, ip: actor.ip }),
      );
      return { ok: true };
    },
  );
  // #endregion

  // #region Sucursales y terminales
  app.get("/api/branches", { preHandler: requirePermission("settings.write") }, async (req) => {
    const { companyId } = actorOf(req);
    const branches = await withTenant(companyId, (tx) =>
      tx.branch.findMany({
        orderBy: { number: "asc" },
        include: { terminals: { orderBy: { number: "asc" }, select: { id: true, name: true, number: true, deviceRegisteredAt: true } } },
      }),
    );
    return branches;
  });

  app.post("/api/branches", { preHandler: requirePermission("settings.write") }, async (req, reply) => {
    const input = BranchInput.parse(req.body);
    const actor = actorOf(req);
    try {
      const branch = await withTenant(actor.companyId, async (tx) => {
        const b = await tx.branch.create({ data: { ...input, companyId: actor.companyId } });
        await audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "create", entity: "branch", entityId: b.id, after: b, ip: actor.ip });
        return b;
      });
      return reply.code(201).send(branch);
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict("numero_duplicado");
      throw e;
    }
  });

  app.post("/api/terminals", { preHandler: requirePermission("settings.write") }, async (req, reply) => {
    const input = TerminalInput.parse(req.body);
    const actor = actorOf(req);
    try {
      const terminal = await withTenant(actor.companyId, async (tx) => {
        const branch = await tx.branch.findUnique({ where: { id: input.branchId } });
        if (!branch) throw notFound("sucursal_no_existe");
        const t = await tx.terminal.create({ data: { ...input, companyId: actor.companyId } });
        await audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "create", entity: "terminal", entityId: t.id, after: t, ip: actor.ip });
        return t;
      });
      return reply.code(201).send({ id: terminal.id, name: terminal.name, number: terminal.number });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict("numero_duplicado");
      throw e;
    }
  });

  /** Convierte ESTE navegador en la caja indicada (reemplaza el equipo anterior). */
  app.post("/api/terminals/:id/register-device", { preHandler: requirePermission("settings.write") }, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const actor = actorOf(req);
    await withTenant(actor.companyId, async (tx) => {
      const terminal = await tx.terminal.findUnique({ where: { id } });
      if (!terminal) throw notFound();
      const deviceTokenHash = issueDeviceToken(reply, id, actor.companyId);
      await tx.terminal.update({ where: { id }, data: { deviceTokenHash, deviceRegisteredAt: new Date() } });
      await audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "register_device", entity: "terminal", entityId: id, ip: actor.ip });
    });
    req.session.terminalId = id;
    return { ok: true };
  });

  app.delete("/api/terminals/:id/device", { preHandler: requirePermission("settings.write") }, async (req) => {
    const { id } = IdParams.parse(req.params);
    const actor = actorOf(req);
    await withTenant(actor.companyId, async (tx) => {
      const { count } = await tx.terminal.updateMany({ where: { id }, data: { deviceTokenHash: null, deviceRegisteredAt: null } });
      if (!count) throw notFound();
      await audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "revoke_device", entity: "terminal", entityId: id, ip: actor.ip });
    });
    return { ok: true };
  });
  // #endregion
}

/**
 * Administración de usuarios. Solo el dueño asigna roles de dueño/administrador.
 */
import type { FastifyInstance } from "fastify";
import { SetPinInput, UserCreateInput, UserUpdateInput, type Role } from "@pos/shared";
import { audit } from "../../core/audit.js";
import { isUniqueViolation, prisma, withTenant } from "../../core/db.js";
import { conflict, forbidden, notFound } from "../../core/errors.js";
import { IdParams } from "../../core/http.js";
import { actorOf, type Actor } from "../../core/session.js";
import { hashSecret } from "../auth/auth.service.js";
import { requirePermission, requireRecentMfa } from "../auth/guards.js";

// #region Reglas
const PUBLIC_FIELDS = { id: true, name: true, email: true, role: true, active: true, lastLoginAt: true, lockedUntil: true, pinHash: true } as const;
const MANAGER_ROLES: readonly Role[] = ["OWNER", "ADMIN"];

/** Un administrador no puede crear ni tocar dueños/administradores. */
function assertCanManage(actor: Actor, targetRole: Role) {
  if (MANAGER_ROLES.includes(targetRole) && actor.role !== "OWNER") throw forbidden("solo_dueno");
}

const present = <T extends { pinHash: string | null }>({ pinHash, ...u }: T) => ({ ...u, hasPin: !!pinHash });

async function loadTarget(actor: Actor, id: string) {
  const user = await prisma.user.findFirst({ where: { id, companyId: actor.companyId } });
  if (!user) throw notFound();
  assertCanManage(actor, user.role);
  return user;
}

const guards = [requirePermission("users.manage"), requireRecentMfa(60)];
// #endregion

export async function userRoutes(app: FastifyInstance) {
  // #region Consulta
  app.get("/api/users", { preHandler: requirePermission("users.manage") }, async (req) => {
    const { companyId } = actorOf(req);
    const users = await prisma.user.findMany({ where: { companyId }, select: PUBLIC_FIELDS, orderBy: { name: "asc" } });
    return users.map(present);
  });
  // #endregion

  // #region Altas y cambios
  app.post("/api/users", { preHandler: guards }, async (req, reply) => {
    const input = UserCreateInput.parse(req.body);
    const actor = actorOf(req);
    assertCanManage(actor, input.role);
    try {
      const user = await prisma.user.create({
        data: {
          companyId: actor.companyId,
          name: input.name,
          email: input.email,
          role: input.role,
          passwordHash: input.password ? await hashSecret(input.password) : null,
          pinHash: input.pin ? await hashSecret(input.pin) : null,
        },
        select: PUBLIC_FIELDS,
      });
      await withTenant(actor.companyId, (tx) =>
        audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "create", entity: "user", entityId: user.id, after: { name: user.name, role: user.role }, ip: actor.ip }),
      );
      return reply.code(201).send(present(user));
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict("correo_duplicado");
      throw e;
    }
  });

  app.patch("/api/users/:id", { preHandler: guards }, async (req) => {
    const { id } = IdParams.parse(req.params);
    const input = UserUpdateInput.parse(req.body);
    const actor = actorOf(req);
    if (id === actor.userId && (input.role || input.active === false)) throw forbidden("no_sobre_si_mismo");
    const before = await loadTarget(actor, id);
    if (input.role) assertCanManage(actor, input.role);

    const user = await prisma.user.update({ where: { id }, data: input, select: PUBLIC_FIELDS });
    await withTenant(actor.companyId, (tx) =>
      audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "update", entity: "user", entityId: id, before: { role: before.role, active: before.active }, after: input, ip: actor.ip }),
    );
    return present(user);
  });

  app.put("/api/users/:id/pin", { preHandler: guards }, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { pin } = SetPinInput.parse(req.body);
    const actor = actorOf(req);
    await loadTarget(actor, id);
    await prisma.user.update({ where: { id }, data: { pinHash: await hashSecret(pin), failedLogins: 0, lockedUntil: null } });
    await withTenant(actor.companyId, (tx) =>
      audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "set_pin", entity: "user", entityId: id, ip: actor.ip }),
    );
    return { ok: true };
  });

  app.post("/api/users/:id/unlock", { preHandler: guards }, async (req) => {
    const { id } = IdParams.parse(req.params);
    const actor = actorOf(req);
    await loadTarget(actor, id);
    await prisma.user.update({ where: { id }, data: { failedLogins: 0, lockedUntil: null } });
    await withTenant(actor.companyId, (tx) =>
      audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "unlock", entity: "user", entityId: id, ip: actor.ip }),
    );
    return { ok: true };
  });
  // #endregion
}

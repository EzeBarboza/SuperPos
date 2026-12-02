/**
 * Rutas de autenticación:
 *   contraseña (+ MFA para dueño/admin) · PIN de cajero en equipo registrado.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { User } from "@prisma/client";
import { ChangePasswordInput, LoginInput, MFA_ROLES, MfaCodeInput, PinLoginInput } from "@pos/shared";
import { audit } from "../../core/audit.js";
import { prisma, withTenant } from "../../core/db.js";
import { forbidden, locked, unauthorized } from "../../core/errors.js";
import { openSecret, sealSecret } from "../../core/secrets.js";
import { actorOf } from "../../core/session.js";
import { requireAuth } from "./guards.js";
import { readDevice } from "./device.js";
import {
  createMfaSetup,
  hashSecret,
  registerFailure,
  registerSuccess,
  verifyCredential,
  verifyTotp,
} from "./auth.service.js";

// #region Sesión
const strict = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });

async function startSession(req: FastifyRequest, user: User, opts: { mfa: boolean; terminalId?: string }) {
  await req.session.regenerate(); // evita fijación de sesión
  req.session.userId = user.id;
  req.session.companyId = user.companyId;
  req.session.role = user.role;
  req.session.terminalId = opts.terminalId;
  req.session.mfaAt = opts.mfa ? Date.now() : undefined;
  req.session.lastSeenAt = Date.now();

  await registerSuccess(user.id);
  await withTenant(user.companyId, (tx) =>
    audit(tx, { companyId: user.companyId, userId: user.id, action: opts.mfa ? "login_mfa" : "login", entity: "user", entityId: user.id, ip: req.ip }),
  );
  return { name: user.name, role: user.role };
}

/** Si el equipo es una caja registrada de la misma empresa, la sesión opera en ella. */
async function deviceTerminalFor(req: FastifyRequest, companyId: string) {
  const device = await readDevice(req);
  return device?.companyId === companyId ? device.terminal.id : undefined;
}
// #endregion

export async function authRoutes(app: FastifyInstance) {
  // #region Equipo (caja registrada)
  /** La pantalla de ingreso pregunta si este equipo es una caja y quiénes pueden entrar con PIN. */
  app.get("/api/auth/device", async (req) => {
    const device = await readDevice(req);
    if (!device) return { terminal: null, cashiers: [] };
    const cashiers = await prisma.user.findMany({
      where: { companyId: device.companyId, active: true, pinHash: { not: null }, role: { in: ["OWNER", "ADMIN", "CASHIER"] } },
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    });
    // El rol permite a la caja ofrecer solo supervisores al autorizar descuentos.
    return { terminal: device.terminal, cashiers };
  });
  // #endregion

  // #region Contraseña + MFA
  app.post("/api/auth/login", strict(10), async (req) => {
    const { email, password } = LoginInput.parse(req.body);
    const user = await verifyCredential(await prisma.user.findUnique({ where: { email } }), "passwordHash", password);

    if (!MFA_ROLES.includes(user.role)) {
      return { step: "done", user: await startSession(req, user, { mfa: false, terminalId: await deviceTerminalFor(req, user.companyId) }) };
    }

    // Dueño y administrador: segundo paso obligatorio.
    await req.session.regenerate();
    req.session.pendingMfaUserId = user.id;
    if (user.mfaSecretEnc) return { step: "mfa" };

    const setup = await createMfaSetup(user.email);
    req.session.pendingMfaSetup = sealSecret(user.id, "mfaSetup", setup.secret);
    return { step: "mfa_setup", qrDataUrl: setup.qrDataUrl, secret: setup.secret };
  });

  app.post("/api/auth/mfa", strict(10), async (req) => {
    const { code } = MfaCodeInput.parse(req.body);
    const userId = req.session.pendingMfaUserId;
    if (!userId) throw unauthorized("sin_paso_previo");

    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.active) throw unauthorized("credenciales_invalidas");
    if (user.lockedUntil && user.lockedUntil > new Date()) throw locked();
    const setupSealed = req.session.pendingMfaSetup;
    const secret = setupSealed
      ? openSecret(user.id, "mfaSetup", setupSealed).toString()
      : openSecret(user.id, "mfaSecret", user.mfaSecretEnc!).toString();

    if (!(await verifyTotp(user.id, code, secret))) {
      await registerFailure(user);
      throw unauthorized("codigo_invalido");
    }
    if (setupSealed) {
      await prisma.user.update({ where: { id: user.id }, data: { mfaSecretEnc: sealSecret(user.id, "mfaSecret", secret) } });
    }
    return { step: "done", user: await startSession(req, user, { mfa: true, terminalId: await deviceTerminalFor(req, user.companyId) }) };
  });

  /** Reconfirma MFA para acciones sensibles sin cerrar la sesión. */
  app.post("/api/auth/mfa/confirm", { ...strict(10), preHandler: requireAuth }, async (req) => {
    const { code } = MfaCodeInput.parse(req.body);
    const actor = actorOf(req);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
    if (!user.mfaSecretEnc) throw forbidden("mfa_no_configurado");
    if (!(await verifyTotp(user.id, code, openSecret(user.id, "mfaSecret", user.mfaSecretEnc).toString()))) {
      throw unauthorized("codigo_invalido");
    }
    req.session.mfaAt = Date.now();
    return { ok: true };
  });
  // #endregion

  // #region PIN de cajero
  app.post("/api/auth/pin-login", strict(20), async (req) => {
    const { userId, pin } = PinLoginInput.parse(req.body);
    const device = await readDevice(req);
    if (!device) throw forbidden("equipo_no_registrado");

    const candidate = await prisma.user.findFirst({ where: { id: userId, companyId: device.companyId } });
    const user = await verifyCredential(candidate, "pinHash", pin);
    return { step: "done", user: await startSession(req, user, { mfa: false, terminalId: device.terminal.id }) };
  });
  // #endregion

  // #region Cuenta
  app.get("/api/auth/me", { preHandler: requireAuth }, async (req) => {
    const actor = actorOf(req);
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: { id: true, name: true, email: true, role: true, mfaSecretEnc: true, company: { select: { id: true, legalName: true, tradeName: true } } },
    });
    const terminal = actor.terminalId
      ? await withTenant(actor.companyId, (tx) =>
          tx.terminal.findUnique({
            where: { id: actor.terminalId! },
            select: { id: true, name: true, number: true, branch: { select: { name: true, number: true } } },
          }),
        )
      : null;
    const { mfaSecretEnc, company, ...rest } = user;
    return {
      user: { ...rest, mfaEnabled: !!mfaSecretEnc },
      company: { id: company.id, name: company.tradeName ?? company.legalName },
      terminal,
    };
  });

  app.post("/api/auth/change-password", { ...strict(5), preHandler: requireAuth }, async (req) => {
    const { current, next } = ChangePasswordInput.parse(req.body);
    const actor = actorOf(req);
    await verifyCredential(await prisma.user.findUnique({ where: { id: actor.userId } }), "passwordHash", current);
    await prisma.user.update({ where: { id: actor.userId }, data: { passwordHash: await hashSecret(next) } });
    await withTenant(actor.companyId, (tx) =>
      audit(tx, { companyId: actor.companyId, userId: actor.userId, action: "change_password", entity: "user", entityId: actor.userId, ip: actor.ip }),
    );
    return { ok: true };
  });

  app.post("/api/auth/logout", async (req) => {
    await req.session.destroy();
    return { ok: true };
  });
  // #endregion
}

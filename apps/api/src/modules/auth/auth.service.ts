/**
 * Credenciales: contraseña y PIN con Argon2id, bloqueo tras intentos fallidos,
 * MFA (TOTP) y aprobación de supervisor.
 */
import argon2 from "argon2";
import { authenticator } from "otplib";
import QRCode from "qrcode";
import type { User } from "@prisma/client";
import { can, type SupervisorApproval } from "@pos/shared";
import { prisma } from "../../core/db.js";
import { forbidden, locked, unauthorized } from "../../core/errors.js";
import { redis } from "../../core/redis.js";

// #region Hash (Argon2id, parámetros mínimos recomendados por OWASP)
const ARGON_OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export const hashSecret = (secret: string): Promise<string> => argon2.hash(secret, ARGON_OPTIONS);

/** Hash de relleno: verificar contra él iguala el tiempo de respuesta cuando el usuario no existe. */
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashSecret("relleno-para-igualar-tiempos"));
// #endregion

// #region Verificación con bloqueo
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

type CredentialField = "passwordHash" | "pinHash";

/**
 * Verifica contraseña o PIN. Respuesta genérica para no revelar si el usuario
 * existe; bloqueo temporal tras MAX_FAILS intentos.
 */
export async function verifyCredential(user: User | null, field: CredentialField, secret: string): Promise<User> {
  const hash = user?.[field];
  if (!user || !user.active || !hash) {
    await argon2.verify(await getDummyHash(), secret).catch(() => false);
    throw unauthorized("credenciales_invalidas");
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) throw locked();

  if (!(await argon2.verify(hash, secret))) {
    await registerFailure(user);
    throw unauthorized("credenciales_invalidas");
  }
  return user;
}

export async function registerFailure(user: User): Promise<void> {
  const reachedLimit = user.failedLogins + 1 >= MAX_FAILS;
  await prisma.user.update({
    where: { id: user.id },
    data: reachedLimit
      ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) }
      : { failedLogins: { increment: 1 } },
  });
}

export async function registerSuccess(userId: string): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
}
// #endregion

// #region MFA (TOTP)
authenticator.options = { window: 1 }; // tolera ±30 s de desfase del reloj

export async function createMfaSetup(email: string) {
  const secret = authenticator.generateSecret();
  const otpauthUrl = authenticator.keyuri(email, "MiniSúper POS", secret);
  return { secret, otpauthUrl, qrDataUrl: await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 220 }) };
}

/** Verifica el código y evita que el mismo código se reutilice (replay). */
export async function verifyTotp(userId: string, code: string, secret: string): Promise<boolean> {
  if (!authenticator.verify({ token: code, secret })) return false;
  const fresh = await redis.set(`totp:${userId}:${code}`, "1", "EX", 90, "NX");
  return fresh === "OK";
}
// #endregion

// #region Supervisor
/** Valida el PIN de un supervisor de la misma empresa. Devuelve su id. */
export async function verifySupervisor(companyId: string, approval: SupervisorApproval): Promise<string> {
  const user = await prisma.user.findFirst({ where: { id: approval.supervisorId, companyId } });
  const verified = await verifyCredential(user, "pinHash", approval.pin);
  if (!can(verified.role, "supervisor.approve")) throw forbidden("no_es_supervisor");
  await registerSuccess(verified.id);
  return verified.id;
}
// #endregion

/**
 * Registro de equipos como caja. El cajero solo puede entrar con PIN desde un
 * equipo que un administrador registró (cookie firmada + hash en BD).
 */
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { isProd } from "../../config/env.js";
import { randomToken, safeEqual, sha256 } from "../../core/crypto.js";
import { withTenant } from "../../core/db.js";

// #region Cookie
export const DEVICE_COOKIE = "pos_term";
const ONE_YEAR = 365 * 24 * 3600;
const Uuid = z.string().uuid();

export interface DeviceTerminal {
  companyId: string;
  terminal: { id: string; name: string; number: number; branch: { id: string; name: string; number: number } };
}
// #endregion

// #region Lectura
export async function readDevice(req: FastifyRequest): Promise<DeviceTerminal | null> {
  const raw = req.cookies[DEVICE_COOKIE];
  if (!raw) return null;
  const unsigned = req.unsignCookie(raw);
  if (!unsigned.valid || !unsigned.value) return null;

  const [terminalId, companyId, token] = unsigned.value.split(".");
  if (!Uuid.safeParse(terminalId).success || !Uuid.safeParse(companyId).success || !token) return null;

  const terminal = await withTenant(companyId!, (tx) =>
    tx.terminal.findUnique({
      where: { id: terminalId! },
      select: { id: true, name: true, number: true, deviceTokenHash: true, branch: { select: { id: true, name: true, number: true } } },
    }),
  );
  if (!terminal?.deviceTokenHash || !safeEqual(terminal.deviceTokenHash, sha256(token))) return null;

  const { deviceTokenHash: _hash, ...safe } = terminal;
  return { companyId: companyId!, terminal: safe };
}
// #endregion

// #region Emisión
/** Genera un token nuevo (invalida el equipo anterior) y deja la cookie en este navegador. */
export function issueDeviceToken(reply: FastifyReply, terminalId: string, companyId: string): string {
  const token = randomToken();
  reply.setCookie(DEVICE_COOKIE, `${terminalId}.${companyId}.${token}`, {
    signed: true,
    httpOnly: true,
    secure: isProd,
    sameSite: "strict",
    path: "/api",
    maxAge: ONE_YEAR,
  });
  return sha256(token);
}
// #endregion

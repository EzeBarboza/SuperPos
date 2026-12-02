/**
 * Guardas de ruta. Los permisos se deciden aquí, en el backend; el frontend
 * solo oculta botones con la misma matriz (@pos/shared/roles).
 */
import type { FastifyRequest } from "fastify";
import { can, type Permission } from "@pos/shared";
import { forbidden } from "../../core/errors.js";
import { actorOf } from "../../core/session.js";

// #region Permisos
export const requirePermission = (permission: Permission) => async (req: FastifyRequest) => {
  const actor = actorOf(req);
  if (!can(actor.role, permission)) throw forbidden();
};

export const requireAuth = async (req: FastifyRequest) => {
  actorOf(req);
};
// #endregion

// #region MFA reciente
/** Acciones críticas (llave de Hacienda, usuarios) exigen MFA de hace pocos minutos. */
export const requireRecentMfa =
  (minutes = 10) =>
  async (req: FastifyRequest) => {
    const { mfaAt } = actorOf(req);
    if (!mfaAt || Date.now() - mfaAt > minutes * 60_000) throw forbidden("mfa_requerido");
  };
// #endregion

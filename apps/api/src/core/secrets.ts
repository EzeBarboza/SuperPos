/**
 * Puente entre el cifrado y la configuración: el resto del código nunca toca
 * MASTER_KEY directamente ni arma el AAD a mano.
 */
import { env } from "../config/env.js";
import { decrypt, encrypt } from "./crypto.js";

// #region Campos protegidos
export type SecretField = "haciendaUser" | "haciendaPass" | "certP12" | "certPin" | "mfaSecret" | "mfaSetup";

const aad = (ownerId: string, field: SecretField) => `${ownerId}:${field}`;

export const sealSecret = (ownerId: string, field: SecretField, plain: Buffer | string): string =>
  encrypt(plain, env.MASTER_KEY, aad(ownerId, field));

export const openSecret = (ownerId: string, field: SecretField, sealed: string): Buffer =>
  decrypt(sealed, env.MASTER_KEY, aad(ownerId, field));
// #endregion

/**
 * Cifrado de secretos (llave .p12, PIN, contraseña de API, semilla TOTP).
 * AES-256-GCM con datos asociados (AAD): un valor cifrado para la empresa A
 * no se puede copiar a la empresa B ni a otro campo, porque falla la verificación.
 *
 * Formato: "v1:" + base64(iv[12] | tag[16] | ciphertext)
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

// #region Cifrado autenticado
const VERSION = "v1";

export function encrypt(plain: Buffer | string, masterKeyB64: string, aad: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(masterKeyB64, "base64"), iv);
  cipher.setAAD(Buffer.from(aad));
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64")}`;
}

export function decrypt(payload: string, masterKeyB64: string, aad: string): Buffer {
  const [version, body] = payload.split(":");
  if (version !== VERSION || !body) throw new Error("formato de secreto desconocido");
  const blob = Buffer.from(body, "base64");
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(masterKeyB64, "base64"), blob.subarray(0, 12));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(blob.subarray(12, 28));
  return Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]);
}
// #endregion

// #region Tokens
/** Token aleatorio para cookies de dispositivo (se guarda solo su hash). */
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString("base64url");

export const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
// #endregion

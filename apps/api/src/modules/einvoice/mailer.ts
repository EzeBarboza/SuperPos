/**
 * Envío al cliente del XML firmado + respuesta de Hacienda.
 * TODO Sprint 3: adjuntar la representación gráfica (PDF).
 */
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../../config/env.js";

// #region Transporte
let transporter: Transporter | null | undefined;

function getTransporter(): Transporter | null {
  if (transporter === undefined) transporter = env.SMTP_URL ? nodemailer.createTransport(env.SMTP_URL) : null;
  return transporter;
}
// #endregion

// #region Envío
export interface InvoiceMail {
  to: string;
  companyName: string;
  clave: string;
  signedXml: string;
  responseXml?: string | null;
}

/** Devuelve false si no hay SMTP configurado (desarrollo). */
export async function sendInvoiceMail(m: InvoiceMail): Promise<boolean> {
  const t = getTransporter();
  if (!t) return false;
  await t.sendMail({
    from: env.MAIL_FROM,
    to: m.to,
    subject: `Comprobante electrónico ${m.clave} — ${m.companyName}`,
    text: `Adjuntamos su comprobante electrónico ${m.clave} y la respuesta de Hacienda.\n\n${m.companyName}`,
    attachments: [
      { filename: `${m.clave}.xml`, content: m.signedXml, contentType: "application/xml" },
      ...(m.responseXml ? [{ filename: `${m.clave}-respuesta.xml`, content: m.responseXml, contentType: "application/xml" }] : []),
    ],
  });
  return true;
}
// #endregion

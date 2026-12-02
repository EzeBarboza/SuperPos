/**
 * Procesa un comprobante: firma (una sola vez), envía, consulta el estado y
 * notifica al cliente. Cada paso se guarda en su propia transacción corta, así
 * un reintento continúa donde quedó y nunca se mantiene una transacción abierta
 * mientras se espera a Hacienda.
 */
import { UnrecoverableError } from "bullmq";
import type { Prisma } from "@prisma/client";
import { prisma, withTenant } from "../../core/db.js";
import { openSecret } from "../../core/secrets.js";
import type { HaciendaAdapter, HaciendaCredentials } from "./adapter.js";
import { sendInvoiceMail } from "./mailer.js";
import { loadEinvoice, toDocument } from "./mapper.js";
import type { EinvoiceJob } from "./queue.js";

// #region Credenciales
/** Los secretos se descifran solo aquí, en memoria del worker, y nunca se registran. */
async function credentialsFor(companyId: string): Promise<HaciendaCredentials> {
  const c = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  if (!c.haciendaUserEnc || !c.haciendaPassEnc || !c.certP12Enc || !c.certPinEnc) {
    throw new UnrecoverableError("La empresa no tiene credenciales de Hacienda configuradas");
  }
  return {
    username: openSecret(companyId, "haciendaUser", c.haciendaUserEnc).toString(),
    password: openSecret(companyId, "haciendaPass", c.haciendaPassEnc).toString(),
    p12: openSecret(companyId, "certP12", c.certP12Enc),
    pin: openSecret(companyId, "certPin", c.certPinEnc).toString(),
  };
}

const FAKE_CREDENTIALS: HaciendaCredentials = { username: "", password: "", p12: Buffer.alloc(0), pin: "" };
// #endregion

// #region Procesamiento
export function createProcessor(hacienda: HaciendaAdapter, opts: { fake: boolean; systemProvider?: string }) {
  return async ({ einvoiceId, companyId }: EinvoiceJob) => {
    const save = (data: Prisma.EinvoiceUpdateInput) =>
      withTenant(companyId, (tx) => tx.einvoice.update({ where: { id: einvoiceId }, data }));

    const { e, doc } = await withTenant(companyId, async (tx) => {
      const loaded = await loadEinvoice(tx, einvoiceId);
      return { e: loaded, doc: await toDocument(tx, loaded, opts.systemProvider) };
    });
    if (e.status === "ACCEPTED" || e.status === "REJECTED") return e.status;

    const creds = opts.fake ? FAKE_CREDENTIALS : await credentialsFor(companyId);
    await save({ attempts: { increment: 1 } });

    // 1. Firmar una sola vez: los reintentos reutilizan el mismo XML.
    let signed = e.signedXml;
    if (!signed) {
      signed = await hacienda.buildAndSign(doc, creds);
      await save({ signedXml: signed });
    }

    // 2. Enviar si aún no se envió.
    if (e.status === "PENDING" || e.status === "ERROR") {
      const sent = await hacienda.send(doc, signed, creds);
      if (!sent.accepted202) throw new Error(`envío no aceptado: ${sent.detail ?? "sin detalle"}`);
      await save({ status: "SENT" });
    }

    // 3. Consultar estado. "procesando" lanza error para reintentar con espera.
    const st = await hacienda.status(e.clave, creds);
    if (st.status === "procesando") throw new Error("Hacienda aún procesando");
    const status = st.status === "aceptado" ? "ACCEPTED" : st.status === "rechazado" ? "REJECTED" : "ERROR";
    await save({ status, responseXml: st.responseXml, errorDetail: st.detail?.slice(0, 2000) ?? null });

    // 4. Notificar al cliente (solo aceptados y con correo).
    const to = e.sale?.customer?.email ?? e.saleReturn?.sale.customer?.email;
    if (status === "ACCEPTED" && to && !e.emailedAt) {
      const mailed = await sendInvoiceMail({
        to,
        companyName: doc.issuer.tradeName ?? doc.issuer.name,
        clave: e.clave,
        signedXml: signed,
        responseXml: st.responseXml,
      });
      if (mailed) await save({ emailedAt: new Date() });
    }
    return status;
  };
}
// #endregion

// #region Fallo definitivo
export async function markFailed(job: EinvoiceJob, message: string): Promise<void> {
  await withTenant(job.companyId, (tx) =>
    tx.einvoice.update({ where: { id: job.einvoiceId }, data: { status: "ERROR", errorDetail: message.slice(0, 2000) } }),
  );
}
// #endregion

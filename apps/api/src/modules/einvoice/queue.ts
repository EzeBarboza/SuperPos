/**
 * Cola de envío a Hacienda (BullMQ). La venta nunca espera a Hacienda:
 * se encola y el worker reintenta con espera creciente.
 */
import { Queue } from "bullmq";
import { createRedis } from "../../core/redis.js";

// #region Cola
export const EINVOICE_QUEUE = "einvoice";

export interface EinvoiceJob {
  einvoiceId: string;
  companyId: string;
}

let queue: Queue<EinvoiceJob> | undefined;

function getQueue(): Queue<EinvoiceJob> {
  queue ??= new Queue<EinvoiceJob>(EINVOICE_QUEUE, {
    connection: createRedis(),
    defaultJobOptions: {
      attempts: 12,
      backoff: { type: "exponential", delay: 30_000 }, // 30 s, 1 min, 2 min… hasta ~17 h
      removeOnComplete: 1000,
      removeOnFail: 5000,
    },
  });
  return queue;
}
// #endregion

// #region Encolar
/**
 * Idempotente: usa el id del comprobante como jobId. Si ya existe un trabajo
 * fallido o terminado (p. ej. reintento manual), lo reactiva.
 */
export async function enqueueEinvoice(job: EinvoiceJob): Promise<void> {
  const q = getQueue();
  const existing = await q.getJob(job.einvoiceId);
  if (existing) {
    const state = await existing.getState();
    if (state === "failed") return existing.retry();
    if (state !== "completed") return; // ya está en cola o en proceso
    await existing.remove();
  }
  await q.add("send", job, { jobId: job.einvoiceId });
}

/** Encola sin romper la respuesta: si Redis falla, el barrido del worker lo recupera. */
export async function enqueueSafely(job: EinvoiceJob, log: { warn: (o: object, m: string) => void }): Promise<void> {
  try {
    await enqueueEinvoice(job);
  } catch (err) {
    log.warn({ err, einvoiceId: job.einvoiceId }, "no se pudo encolar; el barrido lo reintentará");
  }
}
// #endregion

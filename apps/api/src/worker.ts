/**
 * Worker de facturación: procesa la cola de Hacienda y barre comprobantes
 * atascados (p. ej. si Redis estuvo caído cuando se hizo la venta).
 */
import { UnrecoverableError, Worker } from "bullmq";
import { env } from "./config/env.js";
import { prisma } from "./core/db.js";
import { createRedis, redis } from "./core/redis.js";
import { createHaciendaAdapter } from "./modules/einvoice/adapters.js";
import { PermanentError } from "./modules/einvoice/adapter.js";
import { createProcessor, markFailed } from "./modules/einvoice/processor.js";
import { EINVOICE_QUEUE, enqueueEinvoice, type EinvoiceJob } from "./modules/einvoice/queue.js";

// #region Worker
const process_ = createProcessor(createHaciendaAdapter(env.HACIENDA_ENV), {
  fake: env.HACIENDA_ENV === "fake",
  systemProvider: env.SYSTEM_PROVIDER_ID,
});

// Un error permanente (datos incompletos, XML inválido) no se arregla reintentando.
const run = (data: EinvoiceJob) =>
  process_(data).catch((e: unknown) => {
    throw e instanceof PermanentError ? new UnrecoverableError(e.message) : e;
  });

const worker = new Worker<EinvoiceJob>(EINVOICE_QUEUE, (job) => run(job.data), {
  connection: createRedis(),
  concurrency: 4,
});

worker.on("failed", async (job, err) => {
  if (!job) return;
  const final = err instanceof UnrecoverableError || job.attemptsMade >= (job.opts.attempts ?? 1);
  if (final) await markFailed(job.data, err.message).catch((e) => console.error("markFailed", e));
});
// #endregion

// #region Barrido de comprobantes atascados
const SWEEP_EVERY_MS = 5 * 60_000;

async function sweep() {
  const stuck = await prisma.$queryRaw<Array<{ id: string; company_id: string }>>`
    SELECT * FROM app_stuck_einvoices(interval '10 minutes')`;
  for (const e of stuck) await enqueueEinvoice({ einvoiceId: e.id, companyId: e.company_id });
  if (stuck.length) console.info(`Barrido: ${stuck.length} comprobantes reencolados`);
}

const timer = setInterval(() => void sweep().catch((e) => console.error("sweep", e)), SWEEP_EVERY_MS);
void sweep().catch((e) => console.error("sweep", e));
console.info(`Worker de facturación activo (Hacienda: ${env.HACIENDA_ENV})`);
// #endregion

// #region Apagado ordenado
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    clearInterval(timer);
    await worker.close();
    await prisma.$disconnect();
    redis.disconnect();
    process.exit(0);
  });
}
// #endregion

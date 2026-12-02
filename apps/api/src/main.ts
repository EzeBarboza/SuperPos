/** Punto de entrada de la API. */
import { buildApp } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./core/db.js";
import { redis } from "./core/redis.js";

// #region Arranque
const app = await buildApp();
await app.listen({ host: "0.0.0.0", port: env.PORT });
// #endregion

// #region Apagado ordenado
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    app.log.info(`${signal}: cerrando`);
    await app.close();
    await prisma.$disconnect();
    redis.disconnect();
    process.exit(0);
  });
}
// #endregion

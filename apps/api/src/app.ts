/**
 * Ensambla la API: seguridad, manejo de errores y módulos.
 * Agregar un módulo nuevo = una línea en la región "Módulos".
 */
import Fastify, { type FastifyError } from "fastify";
import { ZodError } from "zod";
import { isProd } from "./config/env.js";
import { Prisma } from "./core/db.js";
import { AppError } from "./core/errors.js";
import { registerSecurity } from "./core/security.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import { cashRoutes } from "./modules/cash/cash.routes.js";
import { catalogRoutes } from "./modules/catalog/catalog.routes.js";
import { companyRoutes } from "./modules/company/company.routes.js";
import { customerRoutes } from "./modules/customers/customers.routes.js";
import { einvoiceRoutes } from "./modules/einvoice/einvoice.routes.js";
import { inventoryRoutes } from "./modules/inventory/inventory.routes.js";
import { reportRoutes } from "./modules/reports/reports.routes.js";
import { saleRoutes } from "./modules/sales/sales.routes.js";
import { userRoutes } from "./modules/users/users.routes.js";

export async function buildApp() {
  // #region Servidor
  const app = Fastify({
    logger: {
      level: isProd ? "info" : "debug",
      redact: {
        paths: ["req.headers.cookie", "req.headers.authorization", "*.password", "*.pin", "*.certPin", "*.certP12Base64", "*.code"],
        censor: "[oculto]",
      },
    },
    trustProxy: "loopback,uniquelocal", // solo Caddy, dentro de la red de Docker
    bodyLimit: 200_000,
  });
  // #endregion

  // #region Seguridad
  await registerSecurity(app);
  // #endregion

  // #region Errores
  // El cliente recibe un código estable; los detalles internos solo van al log.
  app.setErrorHandler((err: FastifyError | AppError | ZodError, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: "validacion",
        issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    if (err instanceof AppError) return reply.code(err.statusCode).send({ error: err.code, ...err.details });
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") {
      return reply.code(404).send({ error: "no_existe" });
    }
    const status = "statusCode" in err && typeof err.statusCode === "number" ? err.statusCode : 500;
    if (status >= 500) {
      req.log.error(err);
      return reply.code(500).send({ error: "error_interno" });
    }
    return reply.code(status).send({ error: status === 429 ? "demasiados_intentos" : "solicitud_invalida" });
  });
  // #endregion

  // #region Módulos
  app.get("/api/health", async () => ({ ok: true }));
  await app.register(authRoutes);
  await app.register(companyRoutes);
  await app.register(userRoutes);
  await app.register(customerRoutes);
  await app.register(catalogRoutes);
  await app.register(saleRoutes);
  await app.register(cashRoutes);
  await app.register(inventoryRoutes);
  await app.register(reportRoutes);
  await app.register(einvoiceRoutes);
  // #endregion

  return app;
}

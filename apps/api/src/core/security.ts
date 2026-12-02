/**
 * Capa de seguridad HTTP: cabeceras, rate limiting, cookies, sesión, CSRF
 * y expiración por inactividad. Se registra una sola vez en app.ts.
 */
import type { FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import session from "@fastify/session";
import { env, isProd } from "../config/env.js";
import { forbidden, unauthorized } from "./errors.js";
import { redis } from "./redis.js";
import { RedisSessionStore } from "./session.js";

// #region Constantes
const SESSION_MAX_HOURS = 12; // un turno largo
const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
export const CSRF_HEADER = "x-requested-with";
export const CSRF_VALUE = "pos";
// #endregion

// #region Registro
export async function registerSecurity(app: FastifyInstance): Promise<void> {
  // Cabeceras (CSP, HSTS, X-Frame-Options, etc.). Caddy añade las del frontend.
  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: "same-origin" },
  });

  // Rate limiting global, compartido entre instancias vía Redis.
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute", redis, nameSpace: "rl:" });

  await app.register(cookie, { secret: env.SESSION_SECRET });
  await app.register(session, {
    secret: env.SESSION_SECRET,
    cookieName: "pos_sid",
    store: new RedisSessionStore(redis, SESSION_MAX_HOURS * 3600),
    saveUninitialized: false,
    rolling: false, // duración máxima absoluta; la inactividad se controla aparte
    cookie: {
      httpOnly: true,
      secure: isProd,
      sameSite: "strict",
      path: "/",
      maxAge: SESSION_MAX_HOURS * 3600_000,
    },
  });

  app.addHook("onRequest", async (req) => {
    // #region CSRF
    // SameSite=Strict + Origin permitido + encabezado propio que un formulario
    // de otro sitio no puede enviar.
    if (UNSAFE_METHODS.has(req.method)) {
      const origin = req.headers.origin;
      if (origin && !env.ALLOWED_ORIGINS.includes(origin)) throw forbidden("origen_no_permitido");
      if (req.headers[CSRF_HEADER] !== CSRF_VALUE) throw forbidden("csrf");
    }
    // #endregion

    // #region Inactividad
    const s = req.session;
    if (s.userId) {
      const now = Date.now();
      if (s.lastSeenAt && now - s.lastSeenAt > env.SESSION_IDLE_MINUTES * 60_000) {
        await s.destroy();
        throw unauthorized("sesion_expirada");
      }
      // Se actualiza como máximo una vez por minuto para no escribir en cada petición.
      if (!s.lastSeenAt || now - s.lastSeenAt > 60_000) s.lastSeenAt = now;
    }
    // #endregion
  });
}
// #endregion

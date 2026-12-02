/**
 * Sesiones de servidor guardadas en Redis (cookie HttpOnly, sin tokens en el
 * navegador) y el "actor" que cada ruta usa para saber quién opera.
 */
import type { FastifyRequest, Session } from "fastify";
import type { Redis } from "ioredis";
import type { Role } from "@pos/shared";
import { unauthorized } from "./errors.js";

// #region Tipos de la sesión
declare module "fastify" {
  interface Session {
    userId?: string;
    companyId?: string;
    role?: Role;
    /** Terminal (caja) desde la que se opera, si el equipo está registrado. */
    terminalId?: string;
    /** Momento en que se verificó MFA (para acciones sensibles). */
    mfaAt?: number;
    lastSeenAt?: number;
    /** Paso intermedio del login con MFA. */
    pendingMfaUserId?: string;
    pendingMfaSetup?: string;
  }
}
// #endregion

// #region Store en Redis
type Callback = (err?: unknown) => void;
type GetCallback = (err: unknown, session?: Session | null) => void;

export class RedisSessionStore {
  constructor(
    private readonly redis: Redis,
    private readonly ttlSeconds: number,
    private readonly prefix = "sess:",
  ) {}

  set(id: string, session: Session, cb: Callback): void {
    this.redis.set(this.prefix + id, JSON.stringify(session), "EX", this.ttlSeconds).then(() => cb(), cb);
  }

  get(id: string, cb: GetCallback): void {
    this.redis.get(this.prefix + id).then(
      (raw) => cb(null, raw ? (JSON.parse(raw) as Session) : null),
      (err) => cb(err),
    );
  }

  /**
   * Reemplaza la sesión solo si existe y su "generación" no cambió. Evita que
   * una petición en curso resucite una sesión ya cerrada o regenerada.
   * Lua en Redis: leer, comparar y escribir ocurre de forma atómica.
   */
  compareAndSet(id: string, expectedGeneration: string, session: Session, cb: Callback): void {
    this.redis
      .eval(COMPARE_AND_SET, 1, this.prefix + id, expectedGeneration, JSON.stringify(session), id, String(this.ttlSeconds))
      .then((ok) => {
        if (ok === 1) return cb();
        cb(Object.assign(new Error("La sesión no existe o cambió"), { code: "ENOENT" }));
      }, cb);
  }

  destroy(id: string, cb: Callback): void {
    this.redis.del(this.prefix + id).then(() => cb(), cb);
  }
}

// KEYS[1]=clave · ARGV: 1=generación esperada, 2=sesión nueva (JSON), 3=id, 4=TTL
const COMPARE_AND_SET = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local ok, current = pcall(cjson.decode, raw)
if not ok then return 0 end
local generation = ARGV[3]
local meta = current['__fastifySessionMetadata']
if type(meta) == 'table' and meta['generation'] ~= nil then generation = tostring(meta['generation']) end
if generation ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', tonumber(ARGV[4]))
return 1`;
// #endregion

// #region Actor
export interface Actor {
  userId: string;
  companyId: string;
  role: Role;
  terminalId?: string;
  mfaAt?: number;
  ip: string;
}

/** Usuario autenticado de la petición. Lanza 401 si no hay sesión completa. */
export function actorOf(req: FastifyRequest): Actor {
  const s = req.session;
  if (!s.userId || !s.companyId || !s.role) throw unauthorized();
  return { userId: s.userId, companyId: s.companyId, role: s.role, terminalId: s.terminalId, mfaAt: s.mfaAt, ip: req.ip };
}
// #endregion

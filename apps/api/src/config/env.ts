/**
 * Configuración validada al arrancar. Si falta un secreto, el proceso no inicia:
 * nunca se corre con valores por defecto inseguros.
 */
import { z } from "zod";

// #region Esquema
const Env = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().int().default(3000),
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),
    MASTER_KEY: z
      .string()
      .refine((v) => Buffer.from(v, "base64").length === 32, "MASTER_KEY debe ser 32 bytes en base64"),
    SESSION_SECRET: z.string().min(32, "SESSION_SECRET debe tener al menos 32 caracteres"),
    ALLOWED_ORIGINS: z
      .string()
      .default("http://localhost:5173")
      .transform((v) => v.split(",").map((o) => o.trim()).filter(Boolean)),
    HACIENDA_ENV: z.enum(["fake", "sandbox", "production"]).default("fake"),
    /** Cédula del "Proveedor de Sistemas" inscrito ante Hacienda (v4.4). */
    SYSTEM_PROVIDER_ID: z.string().regex(/^\d{9,12}$/).optional(),
    SMTP_URL: z.string().optional(),
    MAIL_FROM: z.string().optional(),
    SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(240).default(30),
  })
  .refine((e) => !(e.NODE_ENV === "production" && e.HACIENDA_ENV === "fake"), {
    message: "HACIENDA_ENV=fake no está permitido en producción",
    path: ["HACIENDA_ENV"],
  });

export type Env = z.infer<typeof Env>;
// #endregion

// #region Carga
function load(): Env {
  const parsed = Env.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    console.error(`Configuración inválida:\n${issues}`);
    process.exit(1);
  }
  return parsed.data;
}

export const env = load();
export const isProd = env.NODE_ENV === "production";
// #endregion

/**
 * Aplica migraciones con el usuario DUEÑO del esquema y luego los permisos y
 * políticas RLS (prisma/sql/security.sql). La app corre con otro usuario.
 *
 *   node scripts/migrate.mjs        → prisma migrate deploy (producción)
 *   node scripts/migrate.mjs --dev  → prisma migrate dev (crea migraciones)
 */
import { execFileSync } from "node:child_process";

// #region Configuración
const url = process.env.MIGRATION_DATABASE_URL;
if (!url) {
  console.error("Falta MIGRATION_DATABASE_URL (usuario dueño del esquema).");
  process.exit(1);
}
const env = { ...process.env, DATABASE_URL: url };
const run = (...args) => execFileSync("npx", ["prisma", ...args], { stdio: "inherit", env, shell: process.platform === "win32" });
// #endregion

// #region Ejecución
run("migrate", process.argv.includes("--dev") ? "dev" : "deploy");
run("db", "execute", "--file", "prisma/sql/security.sql", "--schema", "prisma/schema.prisma");
console.info("Migraciones y políticas de seguridad aplicadas.");
// #endregion

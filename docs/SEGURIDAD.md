# Seguridad

Lo más valioso que custodia el sistema es la llave criptográfica de Hacienda y las
credenciales de API: quien las tenga puede facturar a nombre del negocio.

## Controles implementados

| Área | Control | Dónde |
| --- | --- | --- |
| Secretos de Hacienda | AES-256-GCM con **AAD por empresa y campo** (un valor cifrado no se puede copiar a otra empresa ni a otro campo) | `core/crypto.ts`, `core/secrets.ts` |
| | Solo el worker los descifra, en memoria; la API nunca los devuelve | `einvoice/processor.ts`, `company.routes.ts` |
| | Cargar la llave exige rol dueño + MFA de los últimos 10 min + auditoría | `PUT /api/company/hacienda` |
| Contraseñas | Argon2id (parámetros OWASP), mínimo 12 caracteres | `auth.service.ts` |
| | Tiempo de respuesta igual exista o no el usuario (hash de relleno) | `verifyCredential` |
| | Bloqueo 15 min tras 5 intentos (contraseña, PIN y MFA) | `registerFailure` |
| MFA | TOTP obligatorio para dueño y administrador; protección contra reutilización del código | `/api/auth/mfa`, `verifyTotp` |
| | Acciones críticas piden reconfirmar MFA | `requireRecentMfa`, `MfaProvider` |
| Cajeros | PIN solo desde un equipo registrado (cookie firmada + hash SHA-256 en BD, revocable) | `auth/device.ts` |
| Sesiones | Cookie `HttpOnly`, `Secure`, `SameSite=Strict`; almacenadas en Redis; regeneradas al ingresar | `core/security.ts` |
| | Expiración por inactividad (30 min) y máxima (12 h) | `SESSION_IDLE_MINUTES` |
| CSRF | SameSite=Strict + lista de orígenes + encabezado propio obligatorio | `core/security.ts` |
| Autorización | Matriz de permisos única, aplicada en el backend | `shared/roles.ts`, `auth/guards.ts` |
| | Descuento sobre el límite requiere PIN de supervisor | `sales.service.ts` |
| Aislamiento | Row-Level Security de Postgres por `companyId` en todas las tablas de negocio | `prisma/sql/security.sql`, `withTenant` |
| | La app usa un usuario de BD distinto al dueño del esquema | `infra/db/init` |
| Integridad | Venta + stock + consecutivo en una transacción; consecutivo con bloqueo de fila | `einvoice/issue.ts` |
| | Precio, IVA, CAByS y costo congelados en la línea de venta | `SaleLine` |
| | `PriceHistory`, `StockMovement` y `AuditLog` sin UPDATE/DELETE para la app | `security.sql` |
| | Ventas offline idempotentes por UUID | `createSale` |
| Entrada | Zod en cada entrada; montos como texto decimal, nunca float; consultas parametrizadas | `@pos/shared/schemas` |
| | Límite de cuerpo 200 KB; .p12 máx. 50 KB y validación de estructura | `app.ts` |
| Cabeceras | CSP estricta, HSTS, X-Frame-Options, nosniff, Permissions-Policy | `Caddyfile`, helmet |
| | Rate limiting global (Redis) y estricto en ingreso | `core/security.ts` |
| Errores | El cliente recibe códigos estables; detalles solo en logs; logs con secretos ocultos | `app.ts` |
| Infraestructura | Postgres y Redis en red interna sin salida a internet | `docker-compose.yml` |
| | Contenedores sin root, sistema de archivos de solo lectura, sin capabilities | `docker-compose.yml` |
| | Dependabot, `npm audit` y Trivy (vulnerabilidades, secretos, configuración) en CI | `.github/` |

## Pendientes operativos

- Cloudflare delante (WAF, anti-DDoS) o túnel de Cloudflare en instalaciones locales.
- Gestor de secretos (Infisical, Doppler) en lugar de `.env` en producción.
- Respaldos diarios cifrados fuera del servidor y prueba de restauración mensual.
- Rotación de `MASTER_KEY`: el prefijo de versión (`v1:`) ya permite convivir con una llave nueva.
- Ley 8968: aviso de privacidad para clientes y procedimiento de borrado a solicitud.
- Confirmar con el contador el plazo de conservación de comprobantes y XML.

# MiniSúper POS

Punto de venta web (PWA) para minisúper y supermercado pequeño en Costa Rica:
alta de productos escaneando el código de barras, cambio de precios rápido y
auditado, caja que vende sin internet y facturación electrónica v4.4 con Hacienda.

Proyecto unificado a partir del repositorio base `minisuper-pos` y del
*Documento de arranque* (revisión de Alegra, Loyverse, Toast, Rapid Grocery,
IT Retail, LOGIC ERP y Odoo). Qué se tomó de cada uno: [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md#lo-mejor-de-cada-referencia).

## Lenguaje y stack

**TypeScript de punta a punta**, en un monorepo con npm workspaces:

| Paquete | Qué es |
| --- | --- |
| `packages/shared` | Dominio común: dinero (Decimal), IVA, códigos de barras, roles y validación Zod. Lo usan la caja y la API, así el total que ve el cliente es el que se factura. |
| `apps/api` | Node 22 + Fastify + Prisma (PostgreSQL 16) + BullMQ (Redis). API REST y worker de facturación. |
| `apps/web` | React 18 + Vite, PWA instalable. IndexedDB (Dexie) para vender sin conexión. Lector USB o cámara (ZXing). |

Por qué TypeScript y no otro lenguaje: ver [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md#por-qué-typescript).

## Arranque rápido (Docker)

```bash
cp .env.example .env
# Complete MASTER_KEY, SESSION_SECRET y las dos claves de BD (ver tabla abajo).
# Agregue https://<su DOMAIN> a ALLOWED_ORIGINS.

docker compose up -d --build                          # caddy, api, worker, db, redis
docker compose --profile tools run --rm migrate       # migraciones + permisos + RLS
docker compose exec api node dist/seed.js             # empresa y usuarios de prueba
```

Abra `https://localhost` (o su `DOMAIN`). El seed imprime la contraseña temporal del
dueño y los PIN. Al entrar como dueño se configura MFA; luego, en
**Configuración → Cajas**, presione **Usar este equipo** para convertir el navegador en la Caja 1.

## Desarrollo local

Requiere Node 22 y Docker (solo para Postgres y Redis).

```bash
npm install                                           # también compila packages/shared
cp .env.example .env                                  # complete los secretos
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db redis
npm run db:migrate                                    # usa MIGRATION_DATABASE_URL
npm run db:seed

npm run dev:api        # API en :3000
npm run dev:worker     # worker de facturación (HACIENDA_ENV=fake simula aceptación)
npm run dev:web        # PWA en :5173 (proxy /api → :3000)
```

Calidad: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.

## Secretos y configuración

| Variable | Uso |
| --- | --- |
| `MASTER_KEY` | 32 bytes en base64 (`openssl rand -base64 32`). Cifra .p12, PIN, contraseña de API y semillas MFA. **Nunca** en el repositorio ni en la BD. |
| `SESSION_SECRET` | Firma de cookies (`openssl rand -base64 48`). |
| `DB_OWNER_PASSWORD` | Dueño del esquema: solo migraciones. |
| `DB_APP_PASSWORD` | Usuario `pos_app` con el que corre la app: sujeto a RLS, sin UPDATE/DELETE en auditoría. |
| `ALLOWED_ORIGINS` | Orígenes aceptados en escrituras (CSRF). |
| `HACIENDA_ENV` | `fake` (desarrollo), `sandbox` o `production`. `fake` está prohibido en producción. |
| `SYSTEM_PROVIDER_ID` | Cédula del "Proveedor de Sistemas" inscrito ante Hacienda. |
| `SMTP_URL`, `MAIL_FROM` | Envío del XML y la respuesta de Hacienda al cliente. |

## Estructura

```
packages/shared/src/        dominio común (money, tax, barcode, roles, schemas/)
apps/api/
  prisma/schema.prisma      modelo de datos (montos Decimal 18,5)
  prisma/sql/security.sql   permisos y Row-Level Security
  src/config/               variables de entorno validadas
  src/core/                 BD + tenant, cifrado, sesión, seguridad HTTP, auditoría
  src/modules/<módulo>/     auth · company · users · customers · catalog · sales
                            cash · inventory · reports · einvoice
  src/app.ts                ensambla la API (un módulo = una línea)
  src/worker.ts             cola de Hacienda + barrido de atascados
apps/web/src/
  app/                      sesión, MFA, menú por rol, rutas
  features/<pantalla>/      auth · pos · products · inventory · cash · reports · settings
  offline/                  IndexedDB: catálogo local y ventas pendientes
  scanner/                  lector USB (HID) y cámara
  ui/                       tokens de diseño y componentes accesibles
docs/                       arquitectura, seguridad y convenciones
```

## Requisitos del mercado

Matriz de funciones validada contra sistemas similares y los cambios de Hacienda de
noviembre 2026, con prioridades y fuentes: [docs/REQUISITOS.md](docs/REQUISITOS.md).

## Estado

Listo: Sprint 0 completo y la base de los Sprints 1, 2 y 4 (productos, caja,
arqueo, inventario, offline, reportes básicos). Pendiente principal:
la implementación real de `SdkHaciendaAdapter` (Sprint 3) y el PDF del comprobante.
Ver [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md#pendientes).

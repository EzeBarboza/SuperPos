# Arquitectura

## Por qué TypeScript

| Criterio | TypeScript (elegido) | C# / .NET | Python | Java / Kotlin |
| --- | --- | --- | --- | --- |
| PWA offline (obligatoria) | Nativo | Front igual en TS: dos lenguajes | Front en TS: dos lenguajes | Front en TS: dos lenguajes |
| Lógica compartida caja ↔ servidor (IVA, totales, validación) | Un solo paquete (`@pos/shared`) | Duplicada | Duplicada | Duplicada |
| SDK de Hacienda v4.4 | Existe (`@dojocoding/hacienda-sdk`) | No | No | No |
| Tipado estricto | Sí (`strict`, `noUncheckedIndexedAccess`) | Sí | Parcial | Sí |
| Costo de licencias | Cero | Cero | Cero | Cero |

La caja tiene que funcionar sin internet dentro del navegador, así que el frontend
es TypeScript sí o sí. Usar el mismo lenguaje en el backend permite que **el cálculo
de IVA y totales sea literalmente la misma función** en la caja y en el servidor,
y que las validaciones (Zod) sean un solo esquema. Con otro lenguaje en el
backend, esa lógica se escribiría dos veces y tarde o temprano divergiría.

## Lo mejor de cada referencia

| Referencia | Qué se tomó | Dónde está |
| --- | --- | --- |
| Repositorio base `minisuper-pos` | Monorepo, Fastify + Prisma, clave/consecutivo, adaptador de Hacienda, cifrado AES-GCM | Todo el proyecto, corregido y ampliado |
| Alegra POS | Factura v4.4 integrada, POS offline, **edición masiva de precios** | `einvoice/`, `offline/`, `BulkPriceDialog.tsx` |
| Loyverse | Gratis en lo básico, offline con sincronización, **cámara en Android e iOS** (ellos solo iOS) | `offline/`, `scanner/CameraScanner.tsx` |
| Toast | **Escaneo de alta velocidad**, balanza | `useKeyboardScanner.ts`, `parseScaleBarcode` |
| Rapid Grocery | Modo offline, preparado para multisucursal | `Branch`/`Terminal`, consecutivo por terminal |
| IT Retail | Acceso móvil (PWA responsive) | `layout.css` (menú inferior en celular) |
| LOGIC ERP | Códigos de balanza / PLU para granel | `Product.plu`, `barcode.ts` |
| Odoo / ERPNext | Arquitectura por módulos independientes | `apps/api/src/modules/*`, `apps/web/src/features/*` |

Además se agregó lo que ninguno resuelve bien para un minisúper en CR: precios
congelados en cada línea de venta, aprobación de supervisor por PIN, conteo de
arqueo por denominación de colones, y validación del precio cobrado sin conexión
contra el historial.

## Módulos

Cada módulo de la API vive en `apps/api/src/modules/<nombre>/` con sus rutas y,
cuando la lógica crece, un `*.service.ts`. Se registra con una línea en `app.ts`.
Cada pantalla vive en `apps/web/src/features/<nombre>/`. Un módulo no importa
archivos internos de otro módulo salvo su servicio público.

```
caja (PWA) ──► API ──► Postgres (RLS por empresa)
   │            │
IndexedDB       └──► Redis/BullMQ ──► worker ──► Hacienda / correo
```

## Convención de regiones

Todo archivo se divide en regiones plegables (VS Code las reconoce sin extensiones):

```ts
// #region Validación
...
// #endregion
```

- En CSS: `/* #region Nombre */ … /* #endregion */`. En JSX: `{/* #region Nombre */}`.
- Una región agrupa una sola responsabilidad (Tipos, Validación, Consultas, Rutas…).
- Si una región crece demasiado, es señal de que debe ser su propio archivo.
- Comentarios en español, explicando el **porqué** (la regla de negocio o el riesgo), no el qué.

## Flujos clave

1. **Alta por escaneo**: el lector escribe el código + Enter → `GET /products/by-code/:code`.
   404 abre el alta con el código cargado; CAByS se busca por descripción en la API de Hacienda.
2. **Cambio de precio**: bloqueo de fila, historial inmutable, confirmación explícita si queda bajo el costo.
3. **Venta**: venta, líneas (precio, IVA, CAByS y costo congelados), pagos, stock, consecutivo
   (INSERT … ON CONFLICT con bloqueo de fila) y comprobante en **una** transacción. Luego se encola.
4. **Comprobante**: el worker firma una sola vez, envía, consulta y notifica; cada paso
   se guarda por separado para que un reintento continúe donde quedó. Un barrido cada 5 min
   recupera comprobantes que no se encolaron (p. ej. Redis caído).
5. **Sin internet**: la venta se guarda en IndexedDB con su UUID; al volver la conexión se sube.
   El servidor es idempotente por UUID y acepta el precio cobrado si estuvo vigente en los últimos 7 días.

## Pendientes

- [ ] `SdkHaciendaAdapter` real sobre `@dojocoding/hacienda-sdk` (auditar, mapear, validar en sandbox).
- [ ] Confirmar códigos de medio de pago, naturaleza de descuento y códigos de referencia contra
      los Anexos y Estructuras 4.4 vigentes al 1 de noviembre de 2026.
- [ ] PDF del comprobante (pdfmake) adjunto al correo.
- [ ] Pruebas de integración con Postgres real (Testcontainers) y E2E con Playwright.
- [ ] Importación de catálogo por CSV (v2), lotes y vencimientos (v2), recepción por XML del proveedor (v2).
- [ ] Respaldos cifrados automáticos (B2/R2) y prueba mensual de restauración.

# Requisitos validados con el mercado (noviembre 2026)

Investigación de lo que piden los clientes y ofrecen los sistemas parecidos, contrastada
con este proyecto. Estado: ✅ hecho · 🟡 parcial · ⬜ pendiente.
Prioridad: **A** = necesario para vender · **B** = v2 · **C** = v3.

## Hallazgos principales

1. **Hacienda cambió las reglas el 1/11/2026** (Anexos y Estructuras v4.4 actualizados):
   códigos de referencia nuevos 13–17, tipos de documento de referencia 19 y 20, sustitución
   de comprobantes rechazados y cédulas jurídicas alfanuméricas. Ya son obligatorios.
2. **Lo que todos los POS de CR anuncian**: factura 4.4 nativa, inventario en tiempo real,
   SINPE Móvil, cierre de caja automático, funcionar sin internet, soporte local por WhatsApp.
   Precios de referencia: ₡15 000–30 000 al mes (USD 15–30).
3. **Quejas más repetidas**: el modo sin conexión falla o es limitado, cargar el inventario es
   tedioso, los sistemas quedaron desactualizados con el cambio a 4.4, actualizaciones que rompen
   la caja, costos que crecen con cada caja o usuario, soporte que no es local.
4. **Específico de pulperías**: el fiado (crédito a clientes con bloqueo por mora) aparece como
   función diferenciadora; casi ningún POS de CR lo publica.
5. **Obligación del comprador**: aceptar o rechazar cada factura de proveedor (mensaje receptor)
   en 8 días hábiles; sin eso no se puede usar el IVA de compras como crédito fiscal.

## Matriz de funciones

### Cumplimiento con Hacienda
| Función | Estado | Prioridad |
| --- | --- | --- |
| Tiquete, factura y nota de crédito v4.4 con clave y consecutivo | ✅ XML validado contra el XSD oficial y firmado (XAdES-EPES) · 🟡 falta probar el envío en sandbox con credenciales | A |
| CAByS por línea y búsqueda por descripción | ✅ | A |
| Medio de pago por comprobante, incluido SINPE Móvil con referencia | ✅ | A |
| Código de descuento v4.4 (01–09; 99 con descripción) | ✅ | A |
| Unidades del catálogo oficial (Kg, L, mL, Unid…) | ✅ | A |
| Ubicación del emisor (provincia, cantón, distrito, señas) | ✅ Configuración → Empresa | A |
| Códigos de referencia nov. 2026 (01, 02, 12–17) | ✅ catálogo en `shared/hacienda.ts` | A |
| NC por devolución: 01/02 (periodo actual) y 13/14 (error de un periodo anterior) | ✅ | A |
| Sustituir comprobante rechazado (código 16, tipo de referencia 10) | ✅ botón "Sustituir" en Reportes | A |
| Cédula jurídica alfanumérica (ej. 3-101-A00001) en clientes, proveedores y clave | ✅ | A |
| XML firmado y respuesta guardados | ✅ en BD · respaldos ⬜ | A |
| IVA por tarifa (apoyo para la D-104) | ✅ Reportes | A |
| Inscripción como "Proveedor de Sistemas" | 🟡 campo listo; trámite pendiente | A |
| **Mensaje receptor** (aceptar/rechazar facturas de proveedores) | ⬜ | A |
| Recibo electrónico de pago (REP, código 17 / tipo 20) para ventas a crédito | ⬜ junto con fiado | B |
| Exoneraciones (código 12 y datos de exoneración del cliente) | ⬜ | B |

### Caja
| Función | Estado | Prioridad |
| --- | --- | --- |
| Lector USB/Bluetooth y cámara (Android e iOS) | ✅ | A |
| Cantidad × código (`3*código`), búsqueda por nombre | ✅ | A |
| **Ventas en espera** (F6 apartar, F7 retomar) | ✅ nuevo | A |
| Pago dividido, vuelto, billetes rápidos | ✅ | A |
| Descuento con motivo y PIN de supervisor sobre el límite | ✅ | A |
| Vender sin internet y sincronizar | ✅ (principal queja contra la competencia) | A |
| Apertura, entradas/salidas, arqueo por denominación | ✅ | A |
| Tiquete térmico 80 mm y cajón monedero | ✅ | A |
| Devoluciones con nota de crédito (código 01/02 o 13/14 automático) | ✅ Caja → F10 | A |
| Reimpresión de tiquete (marcado como copia) | ✅ Caja → F10 | A |
| Etiquetas de balanza (prefijo 2) | 🟡 lectura lista; falta configurar el formato por empresa | B |
| Consulta rápida de precio | ⬜ | C |
| Datáfono integrado | ⬜ (ningún POS de CR revisado lo integra) | C |

### Productos y precios
| Función | Estado | Prioridad |
| --- | --- | --- |
| Alta por escaneo, códigos alternos, historial de precios | ✅ | A |
| Margen y precio sugerido, alerta bajo costo | ✅ | A |
| Cambio masivo con vista previa | ✅ | A |
| **Importar catálogo desde Excel/CSV** | ⬜ (queja: "cargar inventario es tedioso") | A |
| Varias listas de precios / precio por mayoreo | ⬜ | B |
| Promociones (2×1, combos, por horario) | ⬜ | B |
| Impresión de etiquetas de góndola y códigos de barras | ⬜ | B |
| Lotes y fechas de vencimiento | ⬜ | B |

### Inventario, compras y clientes
| Función | Estado | Prioridad |
| --- | --- | --- |
| Entradas por compra, ajustes con motivo, stock bajo con cantidad a pedir | ✅ | A |
| **Fiado: cuentas por cobrar, límite y bloqueo por mora** | ⬜ | A |
| **Recibir compras leyendo el XML del proveedor** (va con el mensaje receptor) | ⬜ | A |
| Órdenes de compra a proveedores | ⬜ | B |
| Conteo físico guiado | ⬜ | B |
| Programa de lealtad / puntos | ⬜ | C |

### Reportes y operación
| Función | Estado | Prioridad |
| --- | --- | --- |
| Ventas por día, cajero y producto; utilidad | ✅ | A |
| Monitor de comprobantes (reintentar, sustituir) | ✅ | A |
| Usuarios, roles, MFA, bitácora de auditoría | ✅ | A |
| **Respaldos automáticos** | ⬜ | A |
| **Actualizaciones automáticas** (parte del instalador .exe) | ⬜ | A |
| Exportar reportes a Excel | ⬜ | B |
| Reportes consolidados de varias sucursales | ⬜ | B |

**Fuera de alcance por ahora**: recargas telefónicas y pago de servicios (no se encontró
evidencia de que los POS de CR las integren; requieren convenios con proveedores),
autopago y restaurantes.

## Orden recomendado (antes de vender)

1. Probar el envío en el sandbox de Hacienda con credenciales de TRIBU-CR (el código ya está listo).
2. ~~Pantallas de devolución y reimpresión~~ ✅
3. Importación de catálogo desde Excel/CSV.
4. Fiado con límite y bloqueo por mora.
5. Mensaje receptor y recepción de compras por XML.
6. Respaldos automáticos.
7. Instalador `.exe` con actualizaciones automáticas.

## Fuentes

- KPMG Costa Rica, [NewsFlash 8 de mayo 2026](https://kpmg.com/cr/es/insights/2026/05/newsflash-may-8.html)
- PwC, [Actualización de los Anexos y Estructuras v4.4](https://www.pwc.com/ia/es/publicaciones/Noticias-Tax-Legal/Tax-and-legal-2026/Actualizacion-de-los-Anexos-y-Estructuras-version-4-4.pdf)
- Factúrele, [Códigos de notas de crédito nov. 2026](https://www.facturele.com/2026/10/22/codigos-de-notas-de-credito-cr/)
- Facturaencr, [Anexo v4.4: cambios del 1 de noviembre 2026](https://facturaencr.com/blog/actualizacion-anexo-v44-noviembre-2026)
- Fáctico, [Actualización de Anexos 4.4](https://www.factico.net/noticias/actualizacion-anexos-44-noviembre-2026)
- Siempre al Día, [Comprobantes recibidos en TRIBU-CR](https://siemprealdia.co/costa-rica/impuestos/comprobantes-electronicos-recibidos-en-tribu-cr/)
- Alegra, [POS para abarrotes en Costa Rica](https://www.alegra.com/costarica/pos/abarrotes/)
- FLK Development, [Mejores sistemas POS de Costa Rica 2026](https://flkdevelopment.com/mejores-sistemas-pos-costa-rica/)
- Programas Contabilidad, [Software de facturación en Costa Rica 2026](https://programascontabilidad.com/comparativas-de-software/mejor-software-de-facturacion-costa-rica/)
- Facturas Fácil CR, [POS y facturación v4.4](https://facturasfacilcr.com/)
- LOGIC ERP, [Top 10 features of grocery POS 2026](https://www.logicerp.com/blog/top-10-features-of-the-best-grocery-pos-software-in-2026-point-of-sale-guide/)
- POS Nation, [Best grocery POS systems](https://www.posnation.com/blog/best-grocery-pos-system-pricing-reviews)
- Quantic, [Best grocery store POS](https://getquantic.com/best-grocery-store-pos/)
- Capterra, reseñas de [Shopify POS](https://www.capterra.com/p/205337/Shopify-POS/reviews/), [POS Nation](https://www.capterra.com/p/59952/POS-System/reviews/) y [Cloud Retailer](https://www.capterra.com/p/10021141/Cloud-Retailer/reviews/)

> Las fuentes de proveedores tienen interés comercial. Los códigos de Hacienda deben
> confirmarse contra el documento oficial publicado en TRIBU-CR antes de producción.

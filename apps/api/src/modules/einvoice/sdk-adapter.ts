/**
 * Adaptador real hacia Hacienda sobre @dojocoding/hacienda-sdk (MIT, auditado:
 * solo contacta los servidores de Hacienda, sin scripts de instalación).
 *
 *   EinvoiceDocument → XML v4.4 → validación XSD → firma XAdES-EPES →
 *   validación de la firma → POST /recepcion → GET /recepcion/{clave}
 *
 * Versión fijada en package.json: actualizarla solo tras revisar su CHANGELOG
 * y repetir las pruebas en el ambiente sandbox.
 */
import {
  ApiError,
  buildFacturaXml,
  buildNotaCreditoXml,
  buildNotaDebitoXml,
  buildTiqueteXml,
  calculateInvoiceSummary,
  calculateLineItemTotals,
  Environment,
  extractRejectionReason,
  getEnvironmentConfig,
  getStatus,
  HttpClient,
  loadCredentials,
  signXml,
  submitDocument,
  TokenManager,
  validateDocumentXml,
  type CalculatedLineItem,
  type EnvironmentConfig,
} from "@dojocoding/hacienda-sdk";
import { dec, IVA_RATE_CODE, toHaciendaUnit } from "@pos/shared";
import {
  PermanentError,
  type EinvoiceDocument,
  type HaciendaAdapter,
  type HaciendaCredentials,
  type Party,
  type SendResult,
  type StatusResult,
} from "./adapter.js";

// #region Tipos auxiliares
// Los tipos de entrada de los constructores de XML no se exportan por nombre.
type TiqueteInput = Parameters<typeof buildTiqueteXml>[0];
type FacturaInput = Parameters<typeof buildFacturaXml>[0];
type NotaCreditoInput = Parameters<typeof buildNotaCreditoXml>[0];
type Emisor = TiqueteInput["emisor"];
type Receptor = FacturaInput["receptor"];
type MedioPago = NonNullable<TiqueteInput["resumenFactura"]["medioPago"]>[number];
type Linea = TiqueteInput["detalleServicio"][number];
type Referencia = NonNullable<NotaCreditoInput["informacionReferencia"]>[number];
type IdTipo = Emisor["identificacion"]["tipo"];

const num = (v: string) => Number(v);
const round5 = (v: number) => Math.round(v * 100_000) / 100_000;
// #endregion

// #region Fechas
/** Hacienda trabaja en hora de Costa Rica: 2026-11-04T15:30:00-06:00. */
export function crDateTime(d: Date): string {
  const local = new Date(d.getTime() - 6 * 3600_000).toISOString().slice(0, 19);
  return `${local}-06:00`;
}
// #endregion

// #region Partes
function toEmisor(p: Party): Emisor {
  if (!p.location) {
    throw new PermanentError("Faltan provincia, cantón, distrito y otras señas de la empresa (Configuración → Empresa)");
  }
  if (!p.activityCode) throw new PermanentError("Falta el código de actividad económica de la empresa");
  return {
    nombre: p.name,
    identificacion: { tipo: p.idType as IdTipo, numero: p.idNumber },
    ...(p.tradeName ? { nombreComercial: p.tradeName } : {}),
    ubicacion: {
      provincia: p.location.province,
      canton: p.location.canton,
      distrito: p.location.district,
      otrasSenas: p.location.address,
    },
    ...(p.phone ? { telefono: { codigoPais: "506", numTelefono: p.phone } } : {}),
    correoElectronico: p.email ?? "",
  };
}

function toReceptor(p: Party | undefined): Receptor | undefined {
  if (!p) return undefined;
  return {
    nombre: p.name,
    identificacion: { tipo: p.idType as IdTipo, numero: p.idNumber },
    ...(p.email ? { correoElectronico: p.email } : {}),
  };
}
// #endregion

// #region Líneas y totales
function toLines(doc: EinvoiceDocument): CalculatedLineItem[] {
  return doc.lines.map((l) => {
    const rate = dec(l.taxRate).toString();
    const rateCode = IVA_RATE_CODE[rate];
    if (!rateCode) throw new PermanentError(`Tarifa de IVA sin código de Hacienda: ${rate}%`);
    const unit = toHaciendaUnit(l.unit);

    // El descuento se guarda con IVA; en el XML va sobre el precio sin IVA.
    const discountNet = round5(num(l.discount) / (1 + num(rate) / 100));
    const code = (l.discountCode ?? "99") as NonNullable<Parameters<typeof calculateLineItemTotals>[0]["descuento"]>[number]["codigoDescuento"];
    const descuento =
      discountNet > 0
        ? [
            {
              montoDescuento: discountNet,
              codigoDescuento: code,
              ...(code === "99" ? { codigoDescuentoOtros: (l.discountNature ?? "Descuento").slice(0, 100) } : {}),
              ...(l.discountNature ? { naturalezaDescuento: l.discountNature.slice(0, 80) } : {}),
            },
          ]
        : undefined;

    return calculateLineItemTotals({
      numeroLinea: l.number,
      codigoCabys: l.cabys,
      cantidad: num(l.quantity),
      unidadMedida: unit,
      detalle: l.description.slice(0, 200),
      precioUnitario: num(l.unitPrice),
      ...(descuento ? { descuento } : {}),
      impuesto: [{ codigo: "01", codigoTarifaIVA: rateCode, tarifa: num(rate) }],
      esServicio: unit === "Sp",
    });
  });
}

/**
 * Reparte el total entre los medios de pago. El efectivo recibido incluye el
 * vuelto; en el comprobante solo va lo aplicado a la venta.
 */
export function allocatePayments(total: number, payments: EinvoiceDocument["payments"]): MedioPago[] {
  const result: MedioPago[] = [];
  let remaining = round5(total);
  const ordered = [...payments.filter((p) => p.code !== "01"), ...payments.filter((p) => p.code === "01")];
  for (const p of ordered) {
    if (remaining <= 0) break;
    const amount = round5(Math.min(num(p.amount), remaining));
    if (amount <= 0) continue;
    result.push({ tipoMedioPago: p.code as MedioPago["tipoMedioPago"], totalMedioPago: amount });
    remaining = round5(remaining - amount);
  }
  // Diferencias de redondeo de 5 decimales: se ajustan en el último medio.
  if (remaining !== 0 && result.length) {
    const last = result[result.length - 1]!;
    last.totalMedioPago = round5(last.totalMedioPago + remaining);
  }
  return result.length ? result : [{ tipoMedioPago: "01", totalMedioPago: round5(total) }];
}
// #endregion

// #region Construcción del XML
export function buildDocumentXml(doc: EinvoiceDocument): string {
  if (!doc.systemProvider) {
    throw new PermanentError("Falta SYSTEM_PROVIDER_ID: cédula del Proveedor de Sistemas inscrito ante Hacienda");
  }
  const items = toLines(doc);
  const summary = calculateInvoiceSummary(items);
  // toHaciendaUnit() garantiza que la unidad pertenece al catálogo oficial.
  const detalleServicio = items.map((i) => ({ ...i, unidadMedida: i.unidadMedida as Linea["unidadMedida"] }));
  const receptor = toReceptor(doc.receiver);
  const informacionReferencia: Referencia[] | undefined = doc.reference
    ? [
        {
          tipoDoc: doc.reference.docType as Referencia["tipoDoc"],
          numero: doc.reference.clave,
          fechaEmision: crDateTime(doc.reference.issuedAt),
          codigo: doc.reference.code as Referencia["codigo"],
          razon: doc.reference.reason.slice(0, 180),
        },
      ]
    : undefined;

  const base = {
    clave: doc.clave,
    proveedorSistemas: doc.systemProvider,
    codigoActividadEmisor: doc.issuer.activityCode!,
    ...(doc.receiver?.activityCode ? { codigoActividadReceptor: doc.receiver.activityCode } : {}),
    numeroConsecutivo: doc.consecutivo,
    fechaEmision: crDateTime(doc.issuedAt),
    emisor: toEmisor(doc.issuer),
    condicionVenta: "01" as TiqueteInput["condicionVenta"], // contado
    detalleServicio,
    resumenFactura: { ...summary, medioPago: allocatePayments(summary.totalComprobante, doc.payments) },
    ...(informacionReferencia ? { informacionReferencia } : {}),
  };

  switch (doc.type) {
    case "TE":
      return buildTiqueteXml({ ...base, ...(receptor ? { receptor } : {}) });
    case "FE":
      if (!receptor) throw new PermanentError("La factura electrónica requiere un cliente identificado");
      return buildFacturaXml({ ...base, receptor });
    case "NC":
    case "ND": {
      if (!informacionReferencia) throw new PermanentError("La nota requiere el comprobante de referencia");
      // Devolución de un tiquete: el cliente no está identificado.
      const notaReceptor = receptor ?? { nombre: "Consumidor final" };
      const input = { ...base, receptor: notaReceptor, informacionReferencia };
      return doc.type === "NC" ? buildNotaCreditoXml(input) : buildNotaDebitoXml(input);
    }
  }
}

async function assertValid(xml: string, requireSignature: boolean): Promise<void> {
  const result = await validateDocumentXml(xml, { requireSignature });
  if (!result.valid) throw new PermanentError(`XML no cumple el esquema v4.4: ${result.issues.slice(0, 5).join("; ")}`);
}
// #endregion

// #region Adaptador
interface Session {
  tokenManager: TokenManager;
  http: HttpClient;
}

export class SdkHaciendaAdapter implements HaciendaAdapter {
  private readonly envConfig: EnvironmentConfig;
  /** Sesión OAuth por usuario de API (el TokenManager renueva el token solo). */
  private readonly sessions = new Map<string, Promise<Session>>();

  constructor(environment: "sandbox" | "production") {
    this.envConfig = getEnvironmentConfig(environment === "production" ? Environment.Production : Environment.Sandbox);
  }

  async buildAndSign(doc: EinvoiceDocument, creds: HaciendaCredentials): Promise<string> {
    const xml = buildDocumentXml(doc);
    await assertValid(xml, false);
    const signed = await signXml(xml, creds.p12, creds.pin);
    await assertValid(signed, true);
    return signed;
  }

  async send(doc: EinvoiceDocument, signedXml: string, creds: HaciendaCredentials): Promise<SendResult> {
    const { http } = await this.session(creds);
    try {
      await submitDocument(http, {
        clave: doc.clave,
        fecha: crDateTime(doc.issuedAt),
        emisor: { tipoIdentificacion: doc.issuer.idType as IdTipo, numeroIdentificacion: doc.issuer.idNumber },
        ...(doc.receiver
          ? { receptor: { tipoIdentificacion: doc.receiver.idType as IdTipo, numeroIdentificacion: doc.receiver.idNumber } }
          : {}),
        comprobanteXml: Buffer.from(signedXml, "utf8").toString("base64"),
      });
      return { accepted202: true };
    } catch (e) {
      if (e instanceof ApiError) {
        // 409: Hacienda ya tiene esa clave (envío anterior sin respuesta) → consultar estado.
        if (e.statusCode === 409) return { accepted202: true, detail: "clave ya recibida" };
        if (e.statusCode === 401 || e.statusCode === 403) this.sessions.delete(creds.username);
        if (e.statusCode === 400) throw new PermanentError(`Hacienda rechazó la solicitud: ${describe(e.responseBody)}`);
      }
      throw e;
    }
  }

  async status(clave: string, creds: HaciendaCredentials): Promise<StatusResult> {
    const { http } = await this.session(creds);
    const st = await getStatus(http, clave);
    if (st.clave !== clave) throw new Error("La respuesta de Hacienda no corresponde a la clave consultada");
    switch (st.status) {
      case "aceptado":
        return { status: "aceptado", responseXml: st.responseXml };
      case "rechazado":
        return {
          status: "rechazado",
          responseXml: st.responseXml,
          detail: (st.responseXml && extractRejectionReason(st.responseXml)) || "Rechazado por Hacienda",
        };
      case "error":
        return { status: "error", responseXml: st.responseXml, detail: "Hacienda reportó un error al procesar" };
      default:
        return { status: "procesando" };
    }
  }

  private session(creds: HaciendaCredentials): Promise<Session> {
    let s = this.sessions.get(creds.username);
    if (!s) {
      s = (async () => {
        const tokenManager = new TokenManager({ envConfig: this.envConfig, requestTimeoutMs: 20_000 });
        await tokenManager.authenticate(loadCredentials({ username: creds.username, password: creds.password }));
        return { tokenManager, http: new HttpClient({ envConfig: this.envConfig, tokenManager, requestTimeoutMs: 30_000 }) };
      })();
      s.catch(() => this.sessions.delete(creds.username));
      this.sessions.set(creds.username, s);
    }
    return s;
  }
}

const describe = (body: unknown) => (typeof body === "string" ? body : JSON.stringify(body ?? "")).slice(0, 500);
// #endregion

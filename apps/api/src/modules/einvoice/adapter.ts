/**
 * Interfaz propia hacia Hacienda. Ventas, devoluciones y el worker solo
 * dependen de esto: se puede cambiar de SDK o de proveedor sin tocarlos.
 */
import type { DocType } from "./clave.js";

// #region Credenciales y resultados
export interface HaciendaCredentials {
  username: string;
  password: string;
  p12: Buffer;
  pin: string;
}

export interface SendResult {
  accepted202: boolean;
  detail?: string;
}

export type HaciendaStatus = "procesando" | "aceptado" | "rechazado" | "error";

export interface StatusResult {
  status: HaciendaStatus;
  /** Respuesta firmada (XAdES-XL). Se guarda tal cual. */
  responseXml?: string;
  detail?: string;
}
// #endregion

// #region Comprobante (modelo de dominio, independiente del SDK)
export interface Party {
  idType: string;
  idNumber: string;
  name: string;
  tradeName?: string | null;
  activityCode?: string | null;
  email?: string | null;
  phone?: string | null;
  /** Obligatoria para el emisor. */
  location?: { province: string; canton: string; district: string; address: string } | null;
}

export interface DocumentLine {
  number: number;
  cabys: string;
  description: string;
  unit: string;
  quantity: string;
  /** Precio unitario sin IVA. */
  unitPrice: string;
  /** Descuento de la línea CON IVA (como se guarda en la venta). */
  discount: string;
  discountCode?: string | null;
  discountNature?: string | null;
  subtotal: string;
  taxRate: string;
  tax: string;
  total: string;
}

export interface EinvoiceDocument {
  type: DocType;
  clave: string;
  consecutivo: string;
  issuedAt: Date;
  issuer: Party;
  receiver?: Party;
  lines: DocumentLine[];
  /** Medio de pago con código del XML v4.4 ("01" efectivo, "06" SINPE Móvil...). */
  payments: Array<{ code: string; amount: string }>;
  totals: { subtotal: string; discount: string; tax: string; total: string };
  /** Notas de crédito/débito y sustitutos de rechazados (InformacionReferencia). */
  reference?: { clave: string; code: string; docType: string; reason: string; issuedAt: Date };
  /** Identificación del "Proveedor de Sistemas" inscrito ante Hacienda. */
  systemProvider?: string;
}
// #endregion

// #region Errores
/**
 * Error que no se arregla reintentando (datos de la empresa incompletos, XML
 * que no cumple el esquema, solicitud rechazada con 400). El worker lo marca
 * como ERROR de inmediato en lugar de reintentar 12 veces.
 */
export class PermanentError extends Error {}
// #endregion

// #region Contrato
export interface HaciendaAdapter {
  /** Arma el XML v4.4 y lo firma con XAdES-EPES. */
  buildAndSign(doc: EinvoiceDocument, creds: HaciendaCredentials): Promise<string>;
  /** POST /recepcion con el XML firmado en base64. */
  send(doc: EinvoiceDocument, signedXml: string, creds: HaciendaCredentials): Promise<SendResult>;
  /** GET /recepcion/{clave}. */
  status(clave: string, creds: HaciendaCredentials): Promise<StatusResult>;
}
// #endregion

/**
 * Formas de las respuestas de la API que usa la interfaz.
 * Los montos llegan como texto decimal (nunca float).
 */
import type { PaymentMethod, Role } from "@pos/shared";

// #region Sesión
export interface Me {
  user: { id: string; name: string; email: string; role: Role; mfaEnabled: boolean };
  company: { id: string; name: string };
  terminal: { id: string; name: string; number: number; branch: { name: string; number: number } } | null;
}

export interface DeviceInfo {
  terminal: { id: string; name: string; number: number; branch: { name: string } } | null;
  cashiers: Array<{ id: string; name: string; role: Role }>;
}

export type LoginStep = { step: "done" } | { step: "mfa" } | { step: "mfa_setup"; qrDataUrl: string; secret: string };
// #endregion

// #region Catálogo
export interface Product {
  id: string;
  name: string;
  cabys: string;
  taxRate: string;
  unit: string;
  plu: string | null;
  cost: string;
  price: string;
  stock: string;
  minStock: string;
  active: boolean;
  categoryId: string | null;
  supplierId: string | null;
  barcodes: Array<{ code: string; type?: string }>;
  priceHistory?: Array<{ id: string; oldPrice: string; newPrice: string; reason: string | null; createdAt: string }>;
}

export interface CodeLookup {
  product: Product;
  scale?: { mode: "price" | "weight"; value: string };
}

export interface Named {
  id: string;
  name: string;
}
// #endregion

// #region Ventas y caja
export interface EinvoiceRef {
  id: string;
  type: "TE" | "FE" | "NC" | "ND";
  clave: string;
  consecutivo: string;
  status: "PENDING" | "SENT" | "ACCEPTED" | "REJECTED" | "ERROR";
}

export interface Sale {
  id: string;
  total: string;
  subtotal: string;
  taxTotal: string;
  discountTotal: string;
  changeDue: string;
  soldAt: string;
  offline: boolean;
  einvoice: EinvoiceRef | null;
  customer: { id: string; name: string; idNumber: string } | null;
  lines?: Array<{ id: string; description: string; quantity: string; total: string; discount: string }>;
  payments?: Array<{ method: PaymentMethod; amount: string }>;
}

export interface CashSummary {
  session: { id: string; openingCash: string; openedAt: string; closedAt: string | null; difference: string | null };
  salesCount: number;
  salesTotal: string;
  byMethod: Partial<Record<PaymentMethod, string>>;
  cashIn: string;
  cashOut: string;
  expectedCash: string;
}

export interface Customer {
  id: string;
  idType: string;
  idNumber: string;
  name: string;
  email: string | null;
}
// #endregion

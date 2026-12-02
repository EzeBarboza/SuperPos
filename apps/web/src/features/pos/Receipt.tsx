/**
 * Tiquete para impresora térmica de 80 mm. El cajón monedero se abre desde el
 * controlador de la impresora al imprimir (configuración ESC/POS del equipo).
 */
import { formatCRC, PAYMENT_LABEL, type Decimal } from "@pos/shared";
import { formatDateTime } from "../../lib/hooks";
import { discountLabel, type CartLine } from "./useCart";
import type { PaymentEntry } from "./PaymentDialog";
import "./receipt.css";

// #region Tipos
export interface ReceiptData {
  companyName: string;
  terminalName: string;
  cashierName: string;
  soldAt: string;
  lines: Array<CartLine & { total: string }>;
  totals: { subtotal: Decimal; tax: Decimal; discount: Decimal; total: Decimal };
  payments: PaymentEntry[];
  change: Decimal;
  customer: { name: string; idNumber: string } | null;
  /** null = venta sin conexión: el comprobante se enviará al reconectar. */
  einvoice: { type: string; consecutivo: string; clave: string } | null;
  /** Reimpresión: se marca como copia. */
  copy?: boolean;
}
// #endregion

// #region Componente
export function Receipt({ data }: { data: ReceiptData }) {
  return (
    <div className="receipt" aria-label="Tiquete">
      {data.copy ? <p className="center strong">*** COPIA ***</p> : null}
      <p className="center strong">{data.companyName}</p>
      <p className="center">{data.terminalName} · {formatDateTime(data.soldAt)}</p>
      <p className="center">Atendió: {data.cashierName}</p>
      {data.customer ? <p>Cliente: {data.customer.name} ({data.customer.idNumber})</p> : null}
      <hr />
      {data.lines.map((l) => (
        <div key={l.key}>
          <p>{l.product.name}</p>
          <p className="split">
            <span>{l.quantity} × {formatCRC(l.product.price)}</span>
            <span>{formatCRC(l.total)}</span>
          </p>
          {Number(l.discount) > 0 ? <p className="split"><span>  Desc. ({discountLabel(l)})</span><span>-{formatCRC(l.discount)}</span></p> : null}
        </div>
      ))}
      <hr />
      <p className="split"><span>Subtotal</span><span>{formatCRC(data.totals.subtotal)}</span></p>
      <p className="split"><span>IVA</span><span>{formatCRC(data.totals.tax)}</span></p>
      {data.totals.discount.gt(0) ? <p className="split"><span>Descuentos</span><span>{formatCRC(data.totals.discount)}</span></p> : null}
      <p className="split strong big"><span>TOTAL</span><span>{formatCRC(data.totals.total)}</span></p>
      {data.payments.map((p, i) => (
        <p key={i} className="split"><span>{PAYMENT_LABEL[p.method]}</span><span>{formatCRC(p.amount)}</span></p>
      ))}
      {data.change.gt(0) ? <p className="split strong"><span>Vuelto</span><span>{formatCRC(data.change)}</span></p> : null}
      <hr />
      {data.einvoice ? (
        <>
          <p>{data.einvoice.type === "FE" ? "Factura electrónica" : "Tiquete electrónico"} {data.einvoice.consecutivo}</p>
          <p className="mono small">Clave: {data.einvoice.clave}</p>
        </>
      ) : (
        <p className="strong">Venta sin conexión: el comprobante electrónico se enviará a Hacienda al restablecer la conexión.</p>
      )}
      <p className="center">¡Gracias por su compra!</p>
    </div>
  );
}
// #endregion

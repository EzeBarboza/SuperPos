/**
 * Ventas recientes de esta caja: reimpresión del tiquete y devolución con
 * nota de crédito electrónica.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { dec, formatCRC, type DiscountCode, type PaymentMethod } from "@pos/shared";
import { useSession } from "../../app/session";
import { api, post } from "../../lib/api";
import { messageFor } from "../../lib/errors";
import { formatDateTime } from "../../lib/hooks";
import type { Sale } from "../../lib/types";
import { Alert, Button, Dialog, Empty, Field, Spinner } from "../../ui/components";
import { useToast } from "../../ui/toast";
import type { ReceiptData } from "./Receipt";

// #region Tipos
interface SaleDetail extends Omit<Sale, "lines" | "payments"> {
  cashierName: string | null;
  changeDue: string;
  lines: Array<{
    id: string;
    description: string;
    quantity: string;
    returnedQty: string;
    unitPrice: string;
    taxRate: string;
    discount: string;
    discountCode: DiscountCode | null;
    discountNature: string | null;
    total: string;
    unit: string;
    cabys: string;
    productId: string;
  }>;
  payments: Array<{ method: PaymentMethod; amount: string }>;
}

const STATUS: Record<string, { label: string; cls: string }> = {
  PENDING: { label: "Pendiente", cls: "badge-info" },
  SENT: { label: "Enviado", cls: "badge-info" },
  ACCEPTED: { label: "Aceptado", cls: "badge-ok" },
  REJECTED: { label: "Rechazado", cls: "badge-error" },
  ERROR: { label: "Error", cls: "badge-error" },
};
// #endregion

// #region Reimpresión
/** Reconstruye el tiquete desde lo guardado (precios congelados de la venta). */
function toReceipt(s: SaleDetail, companyName: string, terminalName: string): ReceiptData {
  return {
    companyName,
    terminalName,
    cashierName: s.cashierName ?? "",
    soldAt: s.soldAt,
    copy: true,
    lines: s.lines.map((l) => {
      const priceWithTax = dec(l.total).plus(l.discount).div(l.quantity).toDecimalPlaces(2).toString();
      return {
        key: l.id,
        product: { id: l.productId, name: l.description, nameLower: "", price: priceWithTax, taxRate: l.taxRate, cabys: l.cabys, unit: l.unit, plu: null, stock: "0", barcodes: [] },
        quantity: dec(l.quantity).toString(),
        discount: l.discount,
        discountCode: l.discountCode ?? undefined,
        discountNature: l.discountNature ?? undefined,
        total: l.total,
      };
    }),
    totals: { subtotal: dec(s.subtotal), tax: dec(s.taxTotal), discount: dec(s.discountTotal), total: dec(s.total) },
    payments: s.payments.map((p) => ({ method: p.method, amount: p.amount })),
    change: dec(s.changeDue),
    customer: s.customer ? { name: s.customer.name, idNumber: s.customer.idNumber } : null,
    einvoice: s.einvoice,
  };
}
// #endregion

// #region Componente
export function SalesHistory({ open, sessionId, onClose, onReprint }: {
  open: boolean;
  sessionId: string;
  onClose: () => void;
  onReprint: (r: ReceiptData) => void;
}) {
  const { company, terminal, can } = useSession();
  const [selected, setSelected] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);

  const recent = useQuery({ queryKey: ["sales", "recent"], queryFn: () => api<Sale[]>("/sales/recent"), enabled: open });
  const detail = useQuery({
    queryKey: ["sale", selected],
    queryFn: () => api<SaleDetail>(`/sales/${selected}`),
    enabled: open && !!selected,
  });

  const close = () => {
    setSelected(null);
    setReturning(false);
    onClose();
  };

  const title = returning ? "Devolución" : selected ? "Detalle de la venta" : "Ventas recientes de esta caja";

  return (
    <Dialog open={open} title={title} onClose={close} wide>
      {!selected ? (
        recent.isPending ? <Spinner /> : recent.isError ? <Alert kind="error">{messageFor(recent.error)}</Alert> : !recent.data.length ? (
          <Empty title="Sin ventas todavía" />
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Hora</th><th>Comprobante</th><th>Estado</th><th className="num">Total</th><th /></tr></thead>
              <tbody>
                {recent.data.map((s) => (
                  <tr key={s.id}>
                    <td>{formatDateTime(s.soldAt)}</td>
                    <td className="mono">{s.einvoice ? `${s.einvoice.type} ${s.einvoice.consecutivo.slice(-6)}` : "Sin conexión"}</td>
                    <td>{s.einvoice ? <span className={`badge ${STATUS[s.einvoice.status]?.cls ?? ""}`}>{STATUS[s.einvoice.status]?.label}</span> : null}</td>
                    <td className="num">{formatCRC(s.total)}</td>
                    <td><Button size="sm" onClick={() => setSelected(s.id)}>Ver</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : detail.isPending ? (
        <Spinner />
      ) : detail.isError ? (
        <Alert kind="error">{messageFor(detail.error)}</Alert>
      ) : returning ? (
        <ReturnForm sale={detail.data} sessionId={sessionId} onDone={close} onCancel={() => setReturning(false)} />
      ) : (
        <div className="stack">
          <p className="muted">
            {formatDateTime(detail.data.soldAt)} · {detail.data.cashierName}
            {detail.data.customer ? ` · ${detail.data.customer.name}` : ""}
          </p>
          <table>
            <tbody>
              {detail.data.lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.description}{Number(l.returnedQty) > 0 ? <div className="muted">Devuelto: {Number(l.returnedQty)}</div> : null}</td>
                  <td className="num">{Number(l.quantity)}</td>
                  <td className="num">{formatCRC(l.total)}</td>
                </tr>
              ))}
              <tr><td><strong>Total</strong></td><td /><td className="num"><strong>{formatCRC(detail.data.total)}</strong></td></tr>
            </tbody>
          </table>
          <div className="row">
            <Button onClick={() => setSelected(null)}>Volver</Button>
            <Button variant="primary" onClick={() => onReprint(toReceipt(detail.data, company.name, terminal?.name ?? ""))}>Reimprimir tiquete</Button>
            {can("sales.return") ? (
              <Button variant="danger" onClick={() => setReturning(true)}>Hacer devolución</Button>
            ) : (
              <span className="muted">Las devoluciones las autoriza un administrador.</span>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
// #endregion

// #region Devolución
function ReturnForm({ sale, sessionId, onDone, onCancel }: { sale: SaleDetail; sessionId: string; onDone: () => void; onCancel: () => void }) {
  const qc = useQueryClient();
  const notify = useToast();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [previousPeriod, setPreviousPeriod] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const available = (l: SaleDetail["lines"][number]) => dec(l.quantity).minus(l.returnedQty);
  const chosen = sale.lines.filter((l) => Number(qty[l.id] || 0) > 0);
  const invalid = chosen.some((l) => dec(qty[l.id]!).gt(available(l)));
  const refund = chosen.reduce((acc, l) => acc.plus(dec(l.total).mul(qty[l.id]!).div(l.quantity)), dec(0));
  // Devolución total = anula (01/13); parcial = corrige monto (02/14).
  const isTotal = sale.lines.every((l) => dec(qty[l.id] || 0).equals(l.quantity)) && sale.lines.every((l) => dec(l.returnedQty).isZero());
  const refCode = previousPeriod ? (isTotal ? "13" : "14") : isTotal ? "01" : "02";

  if (sale.einvoice?.status !== "ACCEPTED") {
    return (
      <div className="stack">
        <Alert kind="warning">
          {sale.einvoice?.status === "REJECTED"
            ? "El comprobante fue rechazado por Hacienda: no se anula con nota de crédito. Sustitúyalo desde Reportes → Comprobantes."
            : "Solo se puede devolver una venta cuyo comprobante ya fue aceptado por Hacienda. Intente de nuevo en unos minutos."}
        </Alert>
        <Button onClick={onCancel}>Volver</Button>
      </div>
    );
  }

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await post<{ einvoice: { consecutivo: string } }>(`/sales/${sale.id}/returns`, {
        cashSessionId: sessionId,
        reason,
        refCode,
        lines: chosen.map((l) => ({ saleLineId: l.id, quantity: qty[l.id] })),
      });
      notify(`Devolución registrada. Entregue ${formatCRC(refund)} en efectivo. Nota de crédito ${r.einvoice.consecutivo.slice(-6)}.`, "success");
      await Promise.all([qc.invalidateQueries({ queryKey: ["cash"] }), qc.invalidateQueries({ queryKey: ["sales"] }), qc.invalidateQueries({ queryKey: ["sale"] })]);
      onDone();
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <p className="muted">Indique cuántas unidades devuelve de cada producto. El dinero sale de la caja en efectivo y el inventario se repone.</p>
      <table>
        <thead><tr><th>Producto</th><th className="num">Disponible</th><th className="num">Devolver</th></tr></thead>
        <tbody>
          {sale.lines.map((l) => (
            <tr key={l.id}>
              <td>{l.description}</td>
              <td className="num">{available(l).toString()}</td>
              <td className="num">
                <input
                  aria-label={`Cantidad a devolver de ${l.description}`}
                  inputMode="decimal"
                  style={{ width: 90 }}
                  disabled={available(l).lte(0)}
                  value={qty[l.id] ?? ""}
                  onChange={(e) => setQty({ ...qty, [l.id]: e.target.value.replace(",", ".").replace(/[^\d.]/g, "") })}
                />
                <Button size="sm" variant="ghost" disabled={available(l).lte(0)} onClick={() => setQty({ ...qty, [l.id]: available(l).toString() })}>Todo</Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Field label="Motivo" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="ej.: producto en mal estado" />
      <label className="row">
        <input type="checkbox" style={{ width: 22, minHeight: 22 }} checked={previousPeriod} onChange={(e) => setPreviousPeriod(e.target.checked)} />
        Corrige un error de un mes anterior (códigos 13/14 de Hacienda)
      </label>
      {invalid ? <Alert kind="error">Una cantidad supera lo disponible para devolver.</Alert> : null}
      {error ? <Alert kind="error">{error}</Alert> : null}
      <div className="row-between">
        <strong>A devolver: {formatCRC(refund)}</strong>
        <div className="row">
          <Button onClick={onCancel}>Volver</Button>
          <Button variant="danger" busy={busy} disabled={!chosen.length || invalid || reason.trim().length < 3} onClick={submit}>
            Confirmar devolución
          </Button>
        </div>
      </div>
    </div>
  );
}
// #endregion

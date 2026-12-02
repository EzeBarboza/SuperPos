/**
 * Detalle de producto: cambio de precio con margen en vivo (y confirmación si
 * queda bajo el costo), códigos alternos e historial de precios.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatCRC, marginPct } from "@pos/shared";
import { useSession } from "../../app/session";
import { api, ApiError, del, patch, post } from "../../lib/api";
import { messageFor } from "../../lib/errors";
import { formatDateTime } from "../../lib/hooks";
import type { Product } from "../../lib/types";
import { Alert, Button, Dialog, Field, MoneyField, Spinner } from "../../ui/components";
import { useToast } from "../../ui/toast";

// #region Componente
export function ProductDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useSession();
  const qc = useQueryClient();
  const notify = useToast();
  const product = useQuery({ queryKey: ["product", id], queryFn: () => api<Product>(`/products/${id}`) });

  const [price, setPrice] = useState("");
  const [reason, setReason] = useState("");
  const [confirmLow, setConfirmLow] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [busy, setBusy] = useState(false);

  if (product.isPending) return <Spinner />;
  if (product.isError) return <Alert kind="error">{messageFor(product.error)}</Alert>;
  const p = product.data;
  const margin = Number(price) > 0 ? marginPct(p.cost, price, p.taxRate) : marginPct(p.cost, p.price, p.taxRate);

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["product", id] }), qc.invalidateQueries({ queryKey: ["products"] })]);

  const savePrice = async (confirmBelowCost = false) => {
    setBusy(true);
    try {
      await patch(`/products/${id}/price`, { price, reason: reason || undefined, confirmBelowCost });
      setPrice("");
      setReason("");
      setConfirmLow(false);
      await refresh();
      notify("Precio actualizado", "success");
    } catch (e) {
      if (e instanceof ApiError && e.code === "precio_bajo_costo") setConfirmLow(true);
      else notify(messageFor(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const addCode = async () => {
    try {
      await post(`/products/${id}/barcodes`, { barcode: newCode });
      setNewCode("");
      await refresh();
    } catch (e) {
      notify(messageFor(e), "error");
    }
  };

  const removeCode = async (code: string) => {
    try {
      await del(`/products/${id}/barcodes/${encodeURIComponent(code)}`);
      await refresh();
    } catch (e) {
      notify(messageFor(e), "error");
    }
  };

  return (
    <div className="grid-2" style={{ alignItems: "start" }}>
      {/* #region Precio */}
      <section className="card stack">
        <div className="row-between">
          <h2>{p.name}</h2>
          <Button size="sm" variant="ghost" onClick={onClose}>Cerrar</Button>
        </div>
        <dl className="grid-2" style={{ margin: 0 }}>
          <div><dt className="muted">Precio actual</dt><dd style={{ margin: 0, fontSize: "1.6rem", fontWeight: 800 }}>{formatCRC(p.price)}</dd></div>
          <div><dt className="muted">Costo (sin IVA)</dt><dd style={{ margin: 0 }}>{formatCRC(p.cost)}</dd></div>
          <div><dt className="muted">IVA</dt><dd style={{ margin: 0 }}>{Number(p.taxRate)}%</dd></div>
          <div><dt className="muted">Stock</dt><dd style={{ margin: 0 }}>{Number(p.stock)} {p.unit}</dd></div>
          <div><dt className="muted">CAByS</dt><dd className="mono" style={{ margin: 0 }}>{p.cabys}</dd></div>
        </dl>

        {can("prices.write") ? (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); void savePrice(); }}>
            <MoneyField
              label="Nuevo precio (IVA incluido)"
              className="big"
              autoFocus
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              hint={`Margen ${Number(price) > 0 ? "nuevo" : "actual"}: ${margin.toDecimalPlaces(1).toString()}%`}
            />
            <Field label="Motivo (opcional)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
            {margin.lt(0) ? <Alert kind="warning">Con ese precio se vende por debajo del costo.</Alert> : null}
            <Button type="submit" variant="primary" size="lg" busy={busy} disabled={!(Number(price) > 0)}>Guardar precio</Button>
          </form>
        ) : (
          <p className="muted">Su usuario no puede cambiar precios.</p>
        )}
      </section>
      {/* #endregion */}

      {/* #region Códigos e historial */}
      <section className="card stack">
        <h3>Códigos de barras</h3>
        <ul className="stack" style={{ padding: 0, listStyle: "none" }}>
          {p.barcodes.map((b) => (
            <li key={b.code} className="row-between">
              <span className="mono">{b.code}</span>
              <span className="row">
                <span className="badge">{b.type}</span>
                {can("products.write") && p.barcodes.length > 1 ? (
                  <Button size="sm" variant="ghost" aria-label={`Quitar ${b.code}`} onClick={() => removeCode(b.code)}>✕</Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
        {can("products.write") ? (
          <div className="row">
            <input className="grow" aria-label="Código alterno" placeholder="Agregar código alterno" value={newCode} onChange={(e) => setNewCode(e.target.value.trim())} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void addCode())} />
            <Button onClick={addCode} disabled={newCode.length < 3}>Agregar</Button>
          </div>
        ) : null}

        <h3>Historial de precios</h3>
        {p.priceHistory?.length ? (
          <table>
            <tbody>
              {p.priceHistory.map((h) => (
                <tr key={h.id}>
                  <td className="muted">{formatDateTime(h.createdAt)}</td>
                  <td className="num">{formatCRC(h.oldPrice)} → <strong>{formatCRC(h.newPrice)}</strong></td>
                  <td className="muted">{h.reason ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">Sin cambios registrados.</p>
        )}
      </section>
      {/* #endregion */}

      <Dialog
        open={confirmLow}
        title="Precio por debajo del costo"
        onClose={() => setConfirmLow(false)}
        footer={
          <>
            <Button onClick={() => setConfirmLow(false)}>Revisar</Button>
            <Button variant="danger" busy={busy} onClick={() => savePrice(true)}>Confirmar de todos modos</Button>
          </>
        }
      >
        <p>Con {formatCRC(price || 0)} el producto se vende por debajo del costo ({formatCRC(p.cost)} sin IVA). Quedará registrado en el historial.</p>
      </Dialog>
    </div>
  );
}
// #endregion

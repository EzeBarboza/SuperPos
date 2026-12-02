/**
 * Arqueo: resumen del turno, entradas/salidas de efectivo y cierre con conteo
 * guiado por denominación (billetes y monedas de colones).
 */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CRC_DENOMINATIONS, dec, formatCRC, PAYMENT_LABEL, type PaymentMethod } from "@pos/shared";
import { api, post } from "../../lib/api";
import { messageFor } from "../../lib/errors";
import { formatDateTime } from "../../lib/hooks";
import type { CashSummary } from "../../lib/types";
import { retryPending, usePendingSales } from "../../offline/outbox";
import { Alert, Button, Empty, Field, Money, MoneyField, Select, Spinner } from "../../ui/components";
import { useToast } from "../../ui/toast";

// #region Página
export default function CashPage() {
  const current = useQuery({ queryKey: ["cash", "current"], queryFn: () => api<CashSummary | null>("/cash/current") });
  const [closed, setClosed] = useState<CashSummary | null>(null);

  if (current.isPending) return <Spinner />;
  if (current.isError) return <div className="page"><Alert kind="error">{messageFor(current.error)}</Alert></div>;
  if (closed) return <ClosedResult summary={closed} onDone={() => setClosed(null)} />;
  if (!current.data) return <Empty title="No hay caja abierta">Abra la caja desde la pantalla Caja.</Empty>;

  const s = current.data;
  return (
    <div className="page">
      <div className="page-header">
        <h1>Arqueo de caja</h1>
        <span className="muted">Abierta {formatDateTime(s.session.openedAt)}</span>
      </div>
      <div className="kpis">
        <div className="kpi"><span className="muted">Ventas</span><strong>{s.salesCount}</strong></div>
        <div className="kpi"><span className="muted">Total vendido</span><strong>{formatCRC(s.salesTotal)}</strong></div>
        <div className="kpi"><span className="muted">Efectivo esperado</span><strong>{formatCRC(s.expectedCash)}</strong></div>
      </div>
      <div className="grid-2" style={{ alignItems: "start" }}>
        <section className="card stack">
          <h2>Por medio de pago</h2>
          <table>
            <tbody>
              <tr><td>Fondo inicial</td><td className="num"><Money value={s.session.openingCash} /></td></tr>
              {(Object.entries(s.byMethod) as Array<[PaymentMethod, string]>).map(([m, v]) => (
                <tr key={m}><td>{PAYMENT_LABEL[m]}</td><td className="num"><Money value={v} /></td></tr>
              ))}
              <tr><td>Entradas de efectivo</td><td className="num"><Money value={s.cashIn} /></td></tr>
              <tr><td>Salidas de efectivo</td><td className="num">−<Money value={s.cashOut} /></td></tr>
            </tbody>
          </table>
          <CashMovement sessionId={s.session.id} />
        </section>
        <CloseCash summary={s} onClosed={setClosed} />
      </div>
    </div>
  );
}
// #endregion

// #region Entradas y salidas
function CashMovement({ sessionId }: { sessionId: string }) {
  const qc = useQueryClient();
  const notify = useToast();
  const [type, setType] = useState<"IN" | "OUT">("OUT");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");

  const save = async () => {
    try {
      await post(`/cash/${sessionId}/movements`, { type, amount, reason });
      setAmount("");
      setReason("");
      notify("Movimiento registrado", "success");
      await qc.invalidateQueries({ queryKey: ["cash"] });
    } catch (e) {
      notify(messageFor(e), "error");
    }
  };

  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h3>Entrada o salida de efectivo</h3>
      <div className="grid-2">
        <Select label="Tipo" value={type} onChange={(e) => setType(e.target.value as "IN" | "OUT")}>
          <option value="OUT">Salida (pago a proveedor, retiro…)</option>
          <option value="IN">Entrada (cambio, depósito…)</option>
        </Select>
        <MoneyField label="Monto" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <Field label="Motivo" value={reason} onChange={(e) => setReason(e.target.value)} />
      <Button type="submit" disabled={!amount || reason.length < 3}>Registrar</Button>
    </form>
  );
}
// #endregion

// #region Cierre
function CloseCash({ summary, onClosed }: { summary: CashSummary; onClosed: (s: CashSummary) => void }) {
  const qc = useQueryClient();
  const pending = usePendingSales();
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const counted = useMemo(
    () => CRC_DENOMINATIONS.reduce((acc, d) => acc.plus(dec(d).mul(Number(counts[d] || 0))), dec(0)),
    [counts],
  );
  const difference = counted.minus(summary.expectedCash);

  const close = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await post<CashSummary>(`/cash/${summary.session.id}/close`, { countedCash: counted.toString(), notes: notes || undefined });
      await qc.invalidateQueries({ queryKey: ["cash"] });
      onClosed(r);
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card stack">
      <h2>Cerrar caja</h2>
      {pending.length ? (
        <Alert kind="warning">
          Hay {pending.length} venta(s) sin enviar. Conéctese para enviarlas antes de cerrar.
          {pending.filter((p) => p.error).map((p) => (
            <div key={p.id} className="row-between" style={{ marginTop: 6 }}>
              <span>{formatCRC(p.total)} — {p.error}</span>
              <Button size="sm" onClick={() => retryPending(p.id)}>Reintentar</Button>
            </div>
          ))}
        </Alert>
      ) : null}
      <p className="muted">Cuente billetes y monedas:</p>
      <div className="grid-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
        {CRC_DENOMINATIONS.map((d) => (
          <Field
            key={d}
            label={formatCRC(d)}
            inputMode="numeric"
            placeholder="0"
            value={counts[d] ?? ""}
            onChange={(e) => setCounts({ ...counts, [d]: e.target.value.replace(/\D/g, "") })}
          />
        ))}
      </div>
      <div className="kpis">
        <div className="kpi"><span className="muted">Contado</span><strong>{formatCRC(counted)}</strong></div>
        <div className="kpi">
          <span className="muted">Diferencia</span>
          <strong style={{ color: difference.isZero() ? "var(--primary)" : "var(--danger)" }}>{formatCRC(difference)}</strong>
        </div>
      </div>
      <Field label="Observaciones" value={notes} onChange={(e) => setNotes(e.target.value)} />
      {error ? <Alert kind="error">{error}</Alert> : null}
      <Button variant="primary" size="lg" busy={busy} disabled={pending.length > 0} onClick={close}>Cerrar caja</Button>
    </section>
  );
}

function ClosedResult({ summary, onDone }: { summary: CashSummary; onDone: () => void }) {
  const diff = dec(summary.session.difference ?? 0);
  return (
    <div className="page" style={{ maxWidth: 520 }}>
      <div className="card stack">
        <h1>Caja cerrada</h1>
        <p>Esperado: <strong>{formatCRC(summary.expectedCash)}</strong></p>
        <Alert kind={diff.isZero() ? "success" : "warning"}>
          {diff.isZero() ? "El arqueo cuadra." : diff.gt(0) ? `Sobrante de ${formatCRC(diff)}` : `Faltante de ${formatCRC(diff.abs())}`}
        </Alert>
        <Button onClick={() => window.print()}>Imprimir resumen</Button>
        <Button variant="primary" onClick={onDone}>Listo</Button>
      </div>
    </div>
  );
}
// #endregion

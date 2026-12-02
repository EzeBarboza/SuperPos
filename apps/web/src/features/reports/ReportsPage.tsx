/**
 * Reportes básicos y monitor de comprobantes electrónicos.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatCRC, PAYMENT_LABEL, type PaymentMethod } from "@pos/shared";
import { api, post } from "../../lib/api";
import { messageFor } from "../../lib/errors";
import { dayStart, formatDateTime } from "../../lib/hooks";
import { Alert, Button, Empty, Spinner, Tabs } from "../../ui/components";
import { useToast } from "../../ui/toast";

// #region Tipos
interface Summary {
  salesCount: number;
  total: string;
  tax: string;
  discount: string;
  grossProfit: string;
  byMethod: Array<{ method: PaymentMethod; amount: string }>;
  byCashier: Array<{ userId: string; name: string; count: number; total: string }>;
  topProducts: Array<{ productId: string; name: string; quantity: string; total: string }>;
  daily: Array<{ day: string; count: number; total: string }>;
  byTaxRate: Array<{ rate: string; base: string; tax: string; total: string }>;
}

const RANGES = {
  today: { label: "Hoy", from: () => dayStart(0), to: () => dayStart(1) },
  yesterday: { label: "Ayer", from: () => dayStart(-1), to: () => dayStart(0) },
  week: { label: "7 días", from: () => dayStart(-6), to: () => dayStart(1) },
  month: { label: "30 días", from: () => dayStart(-29), to: () => dayStart(1) },
} as const;
type RangeKey = keyof typeof RANGES;
// #endregion

// #region Página
export default function ReportsPage() {
  const [tab, setTab] = useState<"sales" | "einvoices">("sales");
  return (
    <div className="page">
      <h1>Reportes</h1>
      <Tabs value={tab} onChange={setTab} items={[{ id: "sales", label: "Ventas" }, { id: "einvoices", label: "Comprobantes electrónicos" }]} />
      {tab === "sales" ? <SalesReport /> : <EinvoiceMonitor />}
    </div>
  );
}
// #endregion

// #region Ventas
function SalesReport() {
  const [range, setRange] = useState<RangeKey>("today");
  const r = RANGES[range];
  const report = useQuery({
    queryKey: ["report", range],
    queryFn: () => api<Summary>(`/reports/summary?from=${r.from().toISOString()}&to=${r.to().toISOString()}`),
  });

  return (
    <div className="stack-lg">
      <div className="row" role="group" aria-label="Periodo">
        {(Object.keys(RANGES) as RangeKey[]).map((k) => (
          <Button key={k} variant={k === range ? "primary" : "default"} aria-pressed={k === range} onClick={() => setRange(k)}>
            {RANGES[k].label}
          </Button>
        ))}
      </div>
      {report.isPending ? <Spinner /> : report.isError ? <Alert kind="error">{messageFor(report.error)}</Alert> : (
        <>
          <div className="kpis">
            <div className="kpi"><span className="muted">Ventas</span><strong>{report.data.salesCount}</strong></div>
            <div className="kpi"><span className="muted">Total</span><strong>{formatCRC(report.data.total)}</strong></div>
            <div className="kpi"><span className="muted">Utilidad bruta</span><strong>{formatCRC(report.data.grossProfit)}</strong></div>
            <div className="kpi"><span className="muted">IVA</span><strong>{formatCRC(report.data.tax)}</strong></div>
            <div className="kpi"><span className="muted">Descuentos</span><strong>{formatCRC(report.data.discount)}</strong></div>
          </div>
          <div className="grid-2" style={{ alignItems: "start" }}>
            <section className="card stack">
              <h2>Más vendidos</h2>
              {report.data.topProducts.length ? (
                <table>
                  <thead><tr><th>Producto</th><th className="num">Cant.</th><th className="num">Total</th></tr></thead>
                  <tbody>
                    {report.data.topProducts.map((p) => (
                      <tr key={p.productId}><td>{p.name}</td><td className="num">{Number(p.quantity)}</td><td className="num">{formatCRC(p.total)}</td></tr>
                    ))}
                  </tbody>
                </table>
              ) : <Empty title="Sin ventas en el periodo" />}
            </section>
            <section className="card stack">
              <h2>Por medio de pago</h2>
              <table>
                <tbody>
                  {report.data.byMethod.map((m) => (
                    <tr key={m.method}><td>{PAYMENT_LABEL[m.method]}</td><td className="num">{formatCRC(m.amount)}</td></tr>
                  ))}
                </tbody>
              </table>
              <h2>Por cajero</h2>
              <table>
                <tbody>
                  {report.data.byCashier.map((c) => (
                    <tr key={c.userId}><td>{c.name}</td><td className="num">{c.count} ventas</td><td className="num">{formatCRC(c.total)}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
          {report.data.byTaxRate.length ? (
            <section className="card stack">
              <h2>IVA por tarifa</h2>
              <p className="muted">Ventas del periodo según tarifa. Úselo como apoyo para la declaración D-104; su contador debe revisarlo.</p>
              <table>
                <thead><tr><th>Tarifa</th><th className="num">Base imponible</th><th className="num">IVA</th><th className="num">Total</th></tr></thead>
                <tbody>
                  {report.data.byTaxRate.map((t) => (
                    <tr key={t.rate}>
                      <td>{Number(t.rate) === 0 ? "Exento" : `${Number(t.rate)}%`}</td>
                      <td className="num">{formatCRC(t.base)}</td>
                      <td className="num">{formatCRC(t.tax)}</td>
                      <td className="num">{formatCRC(t.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}
          {report.data.daily.length > 1 ? (
            <section className="card stack">
              <h2>Por día</h2>
              <table>
                <thead><tr><th>Día</th><th className="num">Ventas</th><th className="num">Total</th></tr></thead>
                <tbody>
                  {report.data.daily.map((d) => (
                    <tr key={d.day}><td>{d.day}</td><td className="num">{d.count}</td><td className="num">{formatCRC(d.total)}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
// #endregion

// #region Comprobantes
const STATUS: Record<string, { label: string; cls: string }> = {
  PENDING: { label: "Pendiente", cls: "badge-info" },
  SENT: { label: "Enviado", cls: "badge-info" },
  ACCEPTED: { label: "Aceptado", cls: "badge-ok" },
  REJECTED: { label: "Rechazado", cls: "badge-error" },
  ERROR: { label: "Error", cls: "badge-error" },
};

function EinvoiceMonitor() {
  const qc = useQueryClient();
  const notify = useToast();
  const [status, setStatus] = useState<string>("");
  const list = useQuery({
    queryKey: ["einvoices", status],
    queryFn: () =>
      api<{ items: Array<{ id: string; type: string; consecutivo: string; status: string; attempts: number; errorDetail: string | null; createdAt: string }>; counts: Record<string, number> }>(
        `/einvoices${status ? `?status=${status}` : ""}`,
      ),
    refetchInterval: 30_000,
  });

  const act = async (id: string, action: "retry" | "replace", ok: string) => {
    try {
      await post(`/einvoices/${id}/${action}`);
      notify(ok, "success");
      await qc.invalidateQueries({ queryKey: ["einvoices"] });
    } catch (e) {
      notify(messageFor(e), "error");
    }
  };

  if (list.isPending) return <Spinner />;
  if (list.isError) return <Alert kind="error">{messageFor(list.error)}</Alert>;
  return (
    <div className="stack-lg">
      <div className="row">
        <Button variant={!status ? "primary" : "default"} onClick={() => setStatus("")}>Todos</Button>
        {Object.entries(STATUS).map(([k, v]) => (
          <Button key={k} variant={status === k ? "primary" : "default"} onClick={() => setStatus(k)}>
            {v.label} ({list.data.counts[k] ?? 0})
          </Button>
        ))}
      </div>
      {list.data.counts.REJECTED ? (
        <Alert kind="warning">
          Un comprobante rechazado no tiene validez. Lea el detalle, corrija la causa (producto, cliente o datos de la empresa) y
          presione “Sustituir”: se emite uno nuevo que lo referencia con el código 16.
        </Alert>
      ) : null}
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Fecha</th><th>Tipo</th><th>Consecutivo</th><th>Estado</th><th>Detalle</th><th /></tr></thead>
          <tbody>
            {list.data.items.map((e) => (
              <tr key={e.id}>
                <td>{formatDateTime(e.createdAt)}</td>
                <td>{e.type}</td>
                <td className="mono">{e.consecutivo}</td>
                <td><span className={`badge ${STATUS[e.status]?.cls ?? ""}`}>{STATUS[e.status]?.label ?? e.status}</span></td>
                <td className="muted">{e.errorDetail ?? (e.attempts ? `${e.attempts} intento(s)` : "")}</td>
                <td>
                  {e.status === "ERROR" ? <Button size="sm" onClick={() => act(e.id, "retry", "Reintento en cola")}>Reintentar</Button> : null}
                  {e.status === "REJECTED" ? (
                    <Button size="sm" onClick={() => act(e.id, "replace", "Comprobante sustituto emitido (código 16)")}>Sustituir</Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
// #endregion

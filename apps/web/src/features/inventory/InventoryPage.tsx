/**
 * Inventario: entrada por compra (escaneando), ajustes con motivo y stock bajo.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatCRC } from "@pos/shared";
import { api, post } from "../../lib/api";
import { messageFor } from "../../lib/errors";
import type { CodeLookup, Named, Product } from "../../lib/types";
import { useKeyboardScanner } from "../../scanner/useKeyboardScanner";
import { Alert, Button, Empty, Field, Select, Spinner, Tabs } from "../../ui/components";
import { useToast } from "../../ui/toast";

// #region Página
type Tab = "purchase" | "adjust" | "low";

export default function InventoryPage() {
  const [tab, setTab] = useState<Tab>("purchase");
  return (
    <div className="page">
      <h1>Inventario</h1>
      <Tabs value={tab} onChange={setTab} items={[{ id: "purchase", label: "Entrada por compra" }, { id: "adjust", label: "Ajuste" }, { id: "low", label: "Stock bajo" }]} />
      {tab === "purchase" ? <Purchase /> : tab === "adjust" ? <Adjust /> : <LowStock />}
    </div>
  );
}

async function lookup(code: string): Promise<Product | null> {
  try {
    return (await api<CodeLookup>(`/products/by-code/${encodeURIComponent(code)}`)).product;
  } catch {
    return null;
  }
}
// #endregion

// #region Entrada por compra
interface PurchaseLine {
  product: Product;
  quantity: string;
  unitCost: string;
}

function Purchase() {
  const notify = useToast();
  const qc = useQueryClient();
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: () => api<Named[]>("/suppliers") });
  const [lines, setLines] = useState<PurchaseLine[]>([]);
  const [code, setCode] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [reference, setReference] = useState("");
  const [warnings, setWarnings] = useState<Array<{ name: string; price: string; cost: string }>>([]);
  const [busy, setBusy] = useState(false);

  const add = async (c: string) => {
    const p = await lookup(c.trim());
    if (!p) return notify(`El código ${c} no existe. Créelo en Productos.`, "error");
    setCode("");
    setLines((ls) => {
      const found = ls.find((l) => l.product.id === p.id);
      return found ? ls.map((l) => (l === found ? { ...l, quantity: String(Number(l.quantity) + 1) } : l)) : [...ls, { product: p, quantity: "1", unitCost: p.cost }];
    });
  };
  useKeyboardScanner((c) => void add(c));

  const update = (i: number, patch: Partial<PurchaseLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const save = async () => {
    setBusy(true);
    try {
      const r = await post<{ belowCost: Array<{ name: string; price: string; cost: string }> }>("/inventory/purchases", {
        supplierId: supplierId || undefined,
        reference: reference || undefined,
        lines: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity, unitCost: l.unitCost })),
      });
      notify("Entrada registrada", "success");
      setWarnings(r.belowCost);
      setLines([]);
      setReference("");
      await qc.invalidateQueries({ queryKey: ["products"] });
    } catch (e) {
      notify(messageFor(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card stack-lg">
      <div className="grid-2">
        <Select label="Proveedor" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
          <option value="">Sin proveedor</option>
          {suppliers.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Field label="N.º de factura del proveedor" value={reference} onChange={(e) => setReference(e.target.value)} />
      </div>
      <Field label="Escanee o digite el código" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && code && (e.preventDefault(), void add(code))} />
      {warnings.length ? (
        <Alert kind="warning">
          Con el nuevo costo, estos productos quedaron con precio bajo el costo: {warnings.map((w) => w.name).join(", ")}. Revise sus precios en Productos.
        </Alert>
      ) : null}
      {lines.length ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Producto</th><th className="num">Cantidad</th><th className="num">Costo unitario (sin IVA)</th><th /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.product.id}>
                  <td>{l.product.name}<div className="muted">Costo anterior {formatCRC(l.product.cost)}</div></td>
                  <td className="num"><input aria-label="Cantidad" inputMode="decimal" style={{ width: 100 }} value={l.quantity} onChange={(e) => update(i, { quantity: e.target.value })} /></td>
                  <td className="num"><input aria-label="Costo" inputMode="decimal" style={{ width: 140 }} value={l.unitCost} onChange={(e) => update(i, { unitCost: e.target.value })} /></td>
                  <td><Button size="sm" variant="ghost" aria-label="Quitar" onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="Sin productos">Escanee los productos que llegaron.</Empty>
      )}
      <Button variant="primary" size="lg" disabled={!lines.length} busy={busy} onClick={save}>Registrar entrada</Button>
    </div>
  );
}
// #endregion

// #region Ajuste
function Adjust() {
  const notify = useToast();
  const [product, setProduct] = useState<Product | null>(null);
  const [code, setCode] = useState("");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");

  const find = async (c: string) => {
    const p = await lookup(c.trim());
    if (!p) return notify(`El código ${c} no existe`, "error");
    setProduct(p);
    setCode("");
  };
  useKeyboardScanner((c) => void find(c));

  const save = async () => {
    try {
      const p = await post<Product>("/inventory/adjustments", { productId: product!.id, quantity, reason });
      notify(`Stock de ${p.name}: ${Number(p.stock)}`, "success");
      setProduct(null);
      setQuantity("");
      setReason("");
    } catch (e) {
      notify(messageFor(e), "error");
    }
  };

  return (
    <div className="card stack" style={{ maxWidth: 560 }}>
      <Field label="Producto (escanee o digite el código)" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && code && (e.preventDefault(), void find(code))} />
      {product ? (
        <>
          <p><strong>{product.name}</strong> · stock actual {Number(product.stock)} {product.unit}</p>
          <Field label="Cantidad (+ entra, − sale)" inputMode="decimal" placeholder="ej.: -2" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          <Select label="Motivo" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">Seleccione…</option>
            {["Producto vencido", "Producto dañado", "Merma", "Conteo físico", "Consumo interno", "Robo o pérdida"].map((r) => <option key={r}>{r}</option>)}
          </Select>
          <Button variant="primary" disabled={!quantity || !reason} onClick={save}>Guardar ajuste</Button>
        </>
      ) : null}
    </div>
  );
}
// #endregion

// #region Stock bajo
function LowStock() {
  const low = useQuery({
    queryKey: ["low-stock"],
    queryFn: () => api<Array<{ id: string; name: string; stock: string; minStock: string; unit: string; missing: string; supplier: { name: string } | null }>>("/inventory/low-stock"),
  });
  if (low.isPending) return <Spinner />;
  if (low.isError) return <Alert kind="error">{messageFor(low.error)}</Alert>;
  if (!low.data.length) return <Empty title="Todo en orden">Ningún producto está bajo su stock mínimo.</Empty>;
  return (
    <div className="card table-wrap">
      <table>
        <thead><tr><th>Producto</th><th>Proveedor</th><th className="num">Stock</th><th className="num">Mínimo</th><th className="num">Pedir</th></tr></thead>
        <tbody>
          {low.data.map((p) => (
            <tr key={p.id}>
              <td>{p.name}</td>
              <td>{p.supplier?.name ?? "—"}</td>
              <td className="num"><span className="badge badge-warn">{Number(p.stock)}</span></td>
              <td className="num">{Number(p.minStock)}</td>
              <td className="num"><strong>{Math.max(0, Number(p.missing))} {p.unit}</strong></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
// #endregion

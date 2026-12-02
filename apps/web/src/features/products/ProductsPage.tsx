/**
 * Productos: escanear un código abre el producto (cambio de precio, códigos)
 * o, si no existe, el alta con el código ya cargado.
 */
import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatCRC } from "@pos/shared";
import { useSession } from "../../app/session";
import { api, ApiError } from "../../lib/api";
import { messageFor } from "../../lib/errors";
import type { CodeLookup, Product } from "../../lib/types";
import { CameraScanner } from "../../scanner/CameraScanner";
import { useKeyboardScanner } from "../../scanner/useKeyboardScanner";
import { Alert, Button, Empty, Spinner } from "../../ui/components";
import { BulkPriceDialog } from "./BulkPriceDialog";
import { ProductDetail } from "./ProductDetail";
import { NewProductForm } from "./ProductForm";

// #region Página
type View = { kind: "list" } | { kind: "detail"; id: string } | { kind: "new"; code: string };

export default function ProductsPage() {
  const { can } = useSession();
  const [view, setView] = useState<View>({ kind: "list" });
  const [text, setText] = useState("");
  const [camera, setCamera] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [error, setError] = useState("");

  const lookup = useCallback(
    async (code: string) => {
      setCamera(false);
      setError("");
      try {
        const hit = await api<CodeLookup>(`/products/by-code/${encodeURIComponent(code.trim())}`);
        setView({ kind: "detail", id: hit.product.id });
        setText("");
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) {
          if (can("products.write")) setView({ kind: "new", code: code.trim() });
          else setError(`El código ${code} no existe.`);
          setText("");
        } else {
          setError(messageFor(e));
        }
      }
    },
    [can],
  );

  useKeyboardScanner(lookup, view.kind === "list" && !camera);

  return (
    <div className="page">
      {/* #region Encabezado */}
      <div className="page-header">
        <h1>Productos</h1>
        {can("prices.write") ? <Button onClick={() => setBulk(true)}>Cambio masivo de precios</Button> : null}
      </div>
      <div className="card row">
        <input
          className="grow"
          aria-label="Código de barras o nombre"
          placeholder="Escanee un código o escriba un nombre y presione Enter"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !text.trim()) return;
            e.preventDefault();
            if (/^[0-9A-Za-z-]{4,32}$/.test(text.trim())) void lookup(text);
            else setView({ kind: "list" });
          }}
        />
        <Button onClick={() => setCamera(true)}>📷 Cámara</Button>
        {view.kind !== "list" ? <Button variant="ghost" onClick={() => setView({ kind: "list" })}>Ver lista</Button> : null}
      </div>
      {error ? <Alert kind="error">{error}</Alert> : null}
      {/* #endregion */}

      {/* #region Contenido */}
      {view.kind === "detail" ? <ProductDetail id={view.id} onClose={() => setView({ kind: "list" })} /> : null}
      {view.kind === "new" ? (
        <NewProductForm code={view.code} onCreated={(p) => setView({ kind: "detail", id: p.id })} onCancel={() => setView({ kind: "list" })} />
      ) : null}
      {view.kind === "list" ? <ProductList query={/^[0-9A-Za-z-]{4,32}$/.test(text.trim()) ? "" : text} onOpen={(id) => setView({ kind: "detail", id })} /> : null}
      {/* #endregion */}

      <CameraScanner open={camera} onScan={lookup} onClose={() => setCamera(false)} />
      <BulkPriceDialog open={bulk} onClose={() => setBulk(false)} />
    </div>
  );
}
// #endregion

// #region Lista
function ProductList({ query, onOpen }: { query: string; onOpen: (id: string) => void }) {
  const q = query.trim();
  const list = useQuery({
    queryKey: ["products", q],
    queryFn: () => api<Array<Product & { category: { name: string } | null }>>(`/products?take=100${q ? `&q=${encodeURIComponent(q)}` : ""}`),
  });
  if (list.isPending) return <Spinner />;
  if (list.isError) return <Alert kind="error">{messageFor(list.error)}</Alert>;
  if (!list.data.length) return <Empty title="Sin productos">Escanee un código para crear el primero.</Empty>;
  return (
    <div className="card table-wrap">
      <table>
        <thead>
          <tr><th>Producto</th><th>Categoría</th><th className="num">Precio</th><th className="num">Stock</th></tr>
        </thead>
        <tbody>
          {list.data.map((p) => (
            <tr key={p.id} onClick={() => onOpen(p.id)} style={{ cursor: "pointer" }}>
              <td>
                <button className="btn btn-sm btn-ghost" onClick={() => onOpen(p.id)}>{p.name}</button>
                <div className="muted mono">{p.barcodes.map((b) => b.code).join(", ")}</div>
              </td>
              <td>{p.category?.name ?? "—"}</td>
              <td className="num">{formatCRC(p.price)}</td>
              <td className="num">
                <span className={Number(p.stock) <= Number(p.minStock) ? "badge badge-warn" : ""}>{Number(p.stock)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
// #endregion

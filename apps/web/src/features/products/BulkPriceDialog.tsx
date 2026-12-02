/**
 * Cambio masivo de precios por categoría o proveedor, con vista previa antes
 * de aplicar. Los que quedarían bajo el costo no se aplican.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatCRC, type BulkPriceInput } from "@pos/shared";
import { api, post } from "../../lib/api";
import { messageFor } from "../../lib/errors";
import type { Named } from "../../lib/types";
import { Alert, Button, Dialog, Field, Select } from "../../ui/components";
import { useToast } from "../../ui/toast";

// #region Tipos
interface PreviewRow {
  id: string;
  name: string;
  oldPrice: string;
  newPrice: string;
  belowCost: boolean;
}
// #endregion

// #region Componente
export function BulkPriceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const notify = useToast();
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => api<Named[]>("/categories"), enabled: open });
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: () => api<Named[]>("/suppliers"), enabled: open });

  const [form, setForm] = useState({ scope: "category", targetId: "", mode: "percent", value: "", roundTo: "5", reason: "" });
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => { setForm({ ...form, [k]: e.target.value }); setRows(null); };

  const run = async (dryRun: boolean) => {
    setBusy(true);
    setError("");
    const body: BulkPriceInput = {
      ...(form.scope === "category" ? { categoryId: form.targetId } : { supplierId: form.targetId }),
      mode: form.mode as "percent" | "amount",
      value: form.value,
      roundTo: Number(form.roundTo),
      reason: form.reason,
      dryRun,
    };
    try {
      const r = await post<{ applied: number; rows: PreviewRow[] }>("/products/bulk-price", body);
      if (dryRun) setRows(r.rows);
      else {
        notify(`${r.applied} precios actualizados`, "success");
        await qc.invalidateQueries({ queryKey: ["products"] });
        setRows(null);
        onClose();
      }
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  };

  const options = form.scope === "category" ? categories.data : suppliers.data;
  const ready = form.targetId && form.value && form.reason.length >= 3;
  const skipped = rows?.filter((r) => r.belowCost).length ?? 0;

  return (
    <Dialog
      open={open}
      title="Cambio masivo de precios"
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onClose}>Cerrar</Button>
          <Button disabled={!ready} busy={busy && !rows} onClick={() => run(true)}>Vista previa</Button>
          <Button variant="primary" disabled={!rows?.length} busy={busy && !!rows} onClick={() => run(false)}>Aplicar cambios</Button>
        </>
      }
    >
      <div className="grid-2">
        <Select label="Aplicar a" value={form.scope} onChange={set("scope")}>
          <option value="category">Una categoría</option>
          <option value="supplier">Un proveedor</option>
        </Select>
        <Select label={form.scope === "category" ? "Categoría" : "Proveedor"} value={form.targetId} onChange={set("targetId")}>
          <option value="">Seleccione…</option>
          {options?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </Select>
        <Select label="Tipo de cambio" value={form.mode} onChange={set("mode")}>
          <option value="percent">Porcentaje (%)</option>
          <option value="amount">Monto fijo (₡)</option>
        </Select>
        <Field label={form.mode === "percent" ? "Porcentaje (use − para bajar)" : "Monto (use − para bajar)"} inputMode="decimal" value={form.value} onChange={set("value")} />
        <Select label="Redondear hacia arriba a" value={form.roundTo} onChange={set("roundTo")}>
          {["1", "5", "10", "25", "50", "100"].map((r) => <option key={r} value={r}>₡{r}</option>)}
        </Select>
        <Field label="Motivo" value={form.reason} onChange={set("reason")} placeholder="ej.: aumento del proveedor" />
      </div>
      {error ? <Alert kind="error">{error}</Alert> : null}
      {rows ? (
        <>
          <p>{rows.length} productos · {skipped ? <strong>{skipped} quedarían bajo el costo y no se cambiarán</strong> : "todos con margen positivo"}</p>
          <div className="table-wrap" style={{ maxHeight: 320 }}>
            <table>
              <thead><tr><th>Producto</th><th className="num">Actual</th><th className="num">Nuevo</th><th /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td className="num">{formatCRC(r.oldPrice)}</td>
                    <td className="num"><strong>{formatCRC(r.newPrice)}</strong></td>
                    <td>{r.belowCost ? <span className="badge badge-error">bajo costo</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </Dialog>
  );
}
// #endregion

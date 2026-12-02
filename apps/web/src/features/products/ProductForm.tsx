/**
 * Alta de producto: el código llega ya cargado desde el escaneo. Ayuda con el
 * CAByS (búsqueda en Hacienda) y con el precio (margen sugerido según costo).
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { dec, formatCRC, marginPct, suggestedPrice, TAX_RATES, UNIT_CODES, UNIT_LABELS } from "@pos/shared";
import { api, ApiError, post } from "../../lib/api";
import { fieldErrors, messageFor } from "../../lib/errors";
import type { Named, Product } from "../../lib/types";
import { Alert, Button, Field, MoneyField, Select } from "../../ui/components";
import { useToast } from "../../ui/toast";

// #region Búsqueda CAByS
interface CabysItem {
  code: string;
  description: string;
  taxRate: number | null;
}

function CabysPicker({ value, onPick, error }: { value: string; onPick: (code: string, taxRate: number | null) => void; error?: string }) {
  const [q, setQ] = useState("");
  const search = useQuery({
    queryKey: ["cabys", q],
    queryFn: () => api<CabysItem[]>(`/cabys?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length >= 3,
    staleTime: Infinity,
  });
  return (
    <div className="stack">
      <Field label="CAByS (13 dígitos)" name="cabys" inputMode="numeric" required pattern="\d{13}" value={value} onChange={(e) => onPick(e.target.value.replace(/\D/g, "").slice(0, 13), null)} error={error} />
      <Field label="Buscar CAByS por descripción" placeholder="ej.: arroz, jabón, refresco" value={q} onChange={(e) => setQ(e.target.value)} hint="Consulta el catálogo oficial de Hacienda." />
      {search.isError ? <Alert kind="warning">{messageFor(search.error)}</Alert> : null}
      {search.data?.length ? (
        <ul className="stack" style={{ maxHeight: 220, overflow: "auto", padding: 0, listStyle: "none" }}>
          {search.data.map((c) => (
            <li key={c.code}>
              <Button block size="sm" onClick={() => { onPick(c.code, c.taxRate); setQ(""); }}>
                <span className="mono">{c.code}</span>
                <span className="grow" style={{ textAlign: "left" }}>{c.description}</span>
                {c.taxRate !== null ? <span className="badge">{c.taxRate}%</span> : null}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
// #endregion

// #region Formulario
export function NewProductForm({ code, onCreated, onCancel }: { code: string; onCreated: (p: Product) => void; onCancel: () => void }) {
  const qc = useQueryClient();
  const notify = useToast();
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => api<Named[]>("/categories") });
  const company = useQuery({ queryKey: ["company"], queryFn: () => api<{ targetMarginPct: string }>("/company") });

  const [cabys, setCabys] = useState("");
  const [taxRate, setTaxRate] = useState("13");
  const [cost, setCost] = useState("");
  const [price, setPrice] = useState("");
  const [confirmBelowCost, setConfirmBelowCost] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const target = company.data?.targetMarginPct ?? "25";
  const validCost = Number(cost) > 0;
  const suggestion = validCost ? suggestedPrice(cost, target, taxRate) : null;
  const margin = validCost && Number(price) > 0 ? marginPct(cost, price, taxRate) : null;
  const belowCost = margin !== null && margin.lt(0);

  const submit = async (form: FormData) => {
    setBusy(true);
    setError("");
    setErrors({});
    try {
      const body = { ...Object.fromEntries([...form.entries()].filter(([, v]) => v !== "")), barcode: code, confirmBelowCost };
      const p = await post<Product>("/products", body);
      await qc.invalidateQueries({ queryKey: ["products"] });
      notify("Producto creado", "success");
      onCreated(p);
    } catch (e) {
      setErrors(fieldErrors(e));
      setError(e instanceof ApiError && e.code === "precio_bajo_costo" ? "El precio queda bajo el costo: marque la confirmación si es intencional." : messageFor(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card stack-lg" onSubmit={(e) => { e.preventDefault(); void submit(new FormData(e.currentTarget)); }}>
      <div className="row-between">
        <h2>Nuevo producto</h2>
        <span className="badge badge-info mono">{code}</span>
      </div>
      <div className="grid-2">
        <Field label="Nombre" name="name" required maxLength={120} autoFocus error={errors.name} />
        <Select label="Categoría" name="categoryId" defaultValue="">
          <option value="">Sin categoría</option>
          {categories.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select label="IVA" name="taxRate" value={taxRate} onChange={(e) => setTaxRate(e.target.value)}>
          {TAX_RATES.map((t) => <option key={t.rate} value={t.rate}>{t.label}</option>)}
        </Select>
        <Select label="Unidad" name="unit" defaultValue="Unid">
          {UNIT_CODES.map((u) => <option key={u} value={u}>{UNIT_LABELS[u]}</option>)}
        </Select>
      </div>

      <CabysPicker value={cabys} error={errors.cabys} onPick={(c, rate) => { setCabys(c); if (rate !== null) setTaxRate(String(rate)); }} />

      <div className="grid-2">
        <MoneyField label="Costo (sin IVA)" name="cost" required value={cost} onChange={(e) => setCost(e.target.value)} error={errors.cost} />
        <MoneyField
          label="Precio de venta (IVA incluido)"
          name="price"
          required
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          error={errors.price}
          hint={margin ? `Margen: ${margin.toDecimalPlaces(1).toString()}%` : undefined}
        />
        <MoneyField label="Stock mínimo (alerta)" name="minStock" defaultValue="0" />
        <Field label="PLU de balanza (opcional)" name="plu" inputMode="numeric" maxLength={5} pattern="\d{5}" hint="Para productos a granel con etiqueta de balanza." />
      </div>

      {suggestion ? (
        <div className="row">
          <span className="muted">Precio sugerido con {target}% de margen:</span>
          <Button size="sm" onClick={() => setPrice(suggestion.toString())}>Usar {formatCRC(suggestion)}</Button>
        </div>
      ) : null}
      {belowCost ? (
        <Alert kind="warning">
          El precio queda <strong>por debajo del costo</strong> ({formatCRC(dec(cost))} sin IVA).
          <label className="row" style={{ marginTop: 8 }}>
            <input type="checkbox" style={{ width: 22, minHeight: 22 }} checked={confirmBelowCost} onChange={(e) => setConfirmBelowCost(e.target.checked)} />
            Confirmo que es intencional
          </label>
        </Alert>
      ) : null}
      {error ? <Alert kind="error">{error}</Alert> : null}

      <div className="row">
        <Button onClick={onCancel}>Cancelar</Button>
        <Button type="submit" variant="primary" size="lg" busy={busy}>Crear producto</Button>
      </div>
    </form>
  );
}
// #endregion

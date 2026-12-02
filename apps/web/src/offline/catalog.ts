/**
 * Catálogo local: sincronización incremental y búsqueda por código o nombre.
 */
import { parseScaleBarcode } from "@pos/shared";
import { api, ApiError } from "../lib/api";
import type { CodeLookup, Product } from "../lib/types";
import { db, getMeta, setMeta, type LocalProduct } from "./db";

// #region Sincronización
interface SyncItem {
  id: string;
  name: string;
  price: string;
  taxRate: string;
  cabys: string;
  unit: string;
  plu: string | null;
  stock: string;
  active: boolean;
  updatedAt: string;
  barcodes: Array<{ code: string }>;
}

const toLocal = (p: Omit<SyncItem, "active" | "updatedAt">): LocalProduct => ({
  id: p.id,
  name: p.name,
  nameLower: p.name.toLowerCase(),
  price: p.price,
  taxRate: p.taxRate,
  cabys: p.cabys,
  unit: p.unit,
  plu: p.plu,
  stock: p.stock,
  barcodes: p.barcodes.map((b) => b.code),
});

/** Descarga solo lo que cambió desde la última vez. Devuelve cuántos productos se actualizaron. */
export async function syncCatalog(): Promise<number> {
  let since = await getMeta("catalogSince");
  let changed = 0;
  for (;;) {
    const page = await api<{ items: SyncItem[]; until: string | null; more: boolean }>(
      `/catalog/sync${since ? `?since=${encodeURIComponent(since)}` : ""}`,
    );
    await db.transaction("rw", db.products, async () => {
      await db.products.bulkPut(page.items.filter((p) => p.active).map(toLocal));
      await db.products.bulkDelete(page.items.filter((p) => !p.active).map((p) => p.id));
    });
    changed += page.items.length;
    if (page.until) since = page.until;
    if (!page.more) break;
  }
  if (since) await setMeta("catalogSince", since);
  return changed;
}
// #endregion

// #region Búsqueda
export interface FoundProduct {
  product: LocalProduct;
  /** Cantidad sugerida (balanza por peso o por precio embebido). */
  quantity?: string;
}

/** Primero local (rápido y offline); si no está y hay red, consulta la API. */
export async function findByCode(code: string): Promise<FoundProduct | null> {
  const local = await db.products.where("barcodes").equals(code).first();
  if (local) return { product: local };

  const scale = parseScaleBarcode(code);
  if (scale) {
    const byPlu = await db.products.where("plu").equals(scale.plu).first();
    if (byPlu) {
      const qty = scale.value.div(byPlu.price).toDecimalPlaces(3);
      return { product: byPlu, quantity: qty.toString() };
    }
  }

  try {
    const hit = await api<CodeLookup>(`/products/by-code/${encodeURIComponent(code)}`);
    const product = toLocal(hit.product);
    await db.products.put(product);
    if (hit.scale) {
      const qty = hit.scale.mode === "weight" ? hit.scale.value : scaleQty(hit.scale.value, hit.product);
      return { product, quantity: qty };
    }
    return { product };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    if (e instanceof ApiError) throw e;
    return null; // sin red: no está en el catálogo local
  }
}

const scaleQty = (amount: string, p: Product) => (Number(amount) / Number(p.price)).toFixed(3);

export function searchByName(text: string, limit = 12): Promise<LocalProduct[]> {
  const q = text.trim().toLowerCase();
  if (q.length < 2) return Promise.resolve([]);
  return db.products.filter((p) => p.nameLower.includes(q)).limit(limit).toArray();
}

/** Actualiza el precio local cuando el servidor avisa que cambió. */
export const updateLocalPrice = (id: string, price: string) => db.products.update(id, { price });
// #endregion

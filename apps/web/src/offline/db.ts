/**
 * Almacenamiento local de la caja (IndexedDB con Dexie): catálogo y ventas
 * pendientes de subir. Así la caja vende aunque se caiga internet.
 */
import Dexie, { type Table } from "dexie";
import type { SaleInput } from "@pos/shared";

// #region Tablas
export interface LocalProduct {
  id: string;
  name: string;
  nameLower: string;
  price: string;
  taxRate: string;
  cabys: string;
  unit: string;
  plu: string | null;
  stock: string;
  barcodes: string[];
}

export interface PendingSale {
  id: string;
  payload: SaleInput;
  total: string;
  createdAt: number;
  /** Último error no transitorio (requiere revisión de un supervisor). */
  error?: string;
}

export interface MetaRow {
  key: string;
  value: string;
}

class PosDb extends Dexie {
  products!: Table<LocalProduct, string>;
  pendingSales!: Table<PendingSale, string>;
  meta!: Table<MetaRow, string>;

  constructor() {
    super("minisuper-pos");
    this.version(1).stores({
      products: "id, *barcodes, plu, nameLower",
      pendingSales: "id, createdAt",
      meta: "key",
    });
  }
}

export const db = new PosDb();
// #endregion

// #region Meta
export const getMeta = async (key: string) => (await db.meta.get(key))?.value;
export const setMeta = (key: string, value: string) => db.meta.put({ key, value });
// #endregion

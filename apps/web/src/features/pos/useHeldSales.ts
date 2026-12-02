/**
 * Ventas en espera: el cliente olvidó algo, se aparta su venta, se atiende al
 * siguiente y luego se retoma. Se guardan en este equipo (localStorage).
 */
import { useState } from "react";
import type { CartState } from "./useCart";

// #region Almacenamiento
const KEY = "pos.held";
const MAX_HELD = 10;

export interface HeldSale {
  heldAt: number;
  label: string;
  state: CartState;
}

function read(): HeldSale[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as HeldSale[];
  } catch {
    return [];
  }
}

function write(items: HeldSale[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* almacenamiento no disponible: la lista sigue en memoria */
  }
}
// #endregion

// #region Hook
export function useHeldSales() {
  const [held, setHeld] = useState<HeldSale[]>(read);

  const save = (items: HeldSale[]) => {
    setHeld(items);
    write(items);
  };

  return {
    held,
    full: held.length >= MAX_HELD,
    hold: (state: CartState, label: string) => save([...held, { heldAt: Date.now(), label, state }]),
    /** Saca la venta de la lista y la devuelve para restaurarla. */
    take: (heldAt: number) => {
      const item = held.find((h) => h.heldAt === heldAt);
      save(held.filter((h) => h.heldAt !== heldAt));
      return item?.state ?? null;
    },
  };
}
// #endregion

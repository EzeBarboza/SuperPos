/**
 * Estado del carrito. Los totales se calculan con las mismas funciones que usa
 * el servidor (@pos/shared), así el cliente ve exactamente lo que se factura.
 * Se guarda en sessionStorage: recargar la página no borra la venta en curso.
 */
import { useEffect, useMemo, useReducer } from "react";
import { computeLine, computeTotals, dec, DISCOUNT_CODES, type DiscountCode, type LineAmounts } from "@pos/shared";
import type { LocalProduct } from "../../offline/db";

// #region Tipos
export interface CartLine {
  key: string;
  product: LocalProduct;
  quantity: string;
  discount: string;
  discountCode?: DiscountCode;
  discountNature?: string;
}

export interface CartState {
  /** Id de la venta: se genera una vez y se reutiliza en reintentos (idempotencia). */
  saleId: string;
  customer: { id: string; name: string; idNumber: string } | null;
  lines: CartLine[];
}

type Action =
  | { type: "add"; product: LocalProduct; quantity: string }
  | { type: "qty"; key: string; quantity: string }
  | { type: "discount"; key: string; discount: string; code?: DiscountCode; nature?: string }
  | { type: "remove"; key: string }
  | { type: "price"; productId: string; price: string }
  | { type: "customer"; customer: CartState["customer"] }
  | { type: "clear" }
  | { type: "restore"; state: CartState };
/** Texto del descuento para pantalla y tiquete. */
export const discountLabel = (l: Pick<CartLine, "discountCode" | "discountNature">) =>
  l.discountNature ?? (l.discountCode ? DISCOUNT_CODES[l.discountCode] : "Descuento");
// #endregion

// #region Reductor
const STORAGE_KEY = "pos.cart";
const fresh = (): CartState => ({ saleId: crypto.randomUUID(), customer: null, lines: [] });

function load(): CartState {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as CartState) : fresh();
  } catch {
    return fresh();
  }
}

function reducer(state: CartState, a: Action): CartState {
  switch (a.type) {
    case "add": {
      // Mismo producto sin descuento y por unidades: se suma a la línea existente.
      const same = state.lines.find((l) => l.product.id === a.product.id && dec(l.discount).isZero() && a.product.unit === "Unid");
      if (same && Number.isInteger(Number(a.quantity))) {
        return { ...state, lines: state.lines.map((l) => (l === same ? { ...l, quantity: dec(l.quantity).plus(a.quantity).toString() } : l)) };
      }
      return { ...state, lines: [...state.lines, { key: crypto.randomUUID(), product: a.product, quantity: a.quantity, discount: "0" }] };
    }
    case "qty":
      return { ...state, lines: state.lines.map((l) => (l.key === a.key ? { ...l, quantity: a.quantity } : l)) };
    case "discount":
      return { ...state, lines: state.lines.map((l) => (l.key === a.key ? { ...l, discount: a.discount, discountCode: a.code, discountNature: a.nature } : l)) };
    case "remove":
      return { ...state, lines: state.lines.filter((l) => l.key !== a.key) };
    case "price":
      return { ...state, lines: state.lines.map((l) => (l.product.id === a.productId ? { ...l, product: { ...l.product, price: a.price } } : l)) };
    case "customer":
      return { ...state, customer: a.customer };
    case "clear":
      return fresh();
    case "restore":
      return a.state;
  }
}
// #endregion

// #region Hook
export function useCart() {
  const [state, dispatch] = useReducer(reducer, undefined, load);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* almacenamiento no disponible: el carrito sigue en memoria */
    }
  }, [state]);

  const computed = useMemo(() => {
    const amounts = new Map<string, LineAmounts | null>();
    for (const l of state.lines) {
      try {
        amounts.set(l.key, computeLine({ unitPrice: l.product.price, quantity: l.quantity, taxRate: l.product.taxRate, discount: l.discount }));
      } catch {
        amounts.set(l.key, null); // cantidad o descuento inválido: se marca en pantalla
      }
    }
    const valid = [...amounts.values()].filter((a): a is LineAmounts => a !== null);
    return { amounts, totals: computeTotals(valid), allValid: valid.length === state.lines.length };
  }, [state.lines]);

  return {
    ...state,
    ...computed,
    add: (product: LocalProduct, quantity = "1") => dispatch({ type: "add", product, quantity }),
    setQty: (key: string, quantity: string) => dispatch({ type: "qty", key, quantity }),
    setDiscount: (key: string, discount: string, code?: DiscountCode, nature?: string) => dispatch({ type: "discount", key, discount, code, nature }),
    remove: (key: string) => dispatch({ type: "remove", key }),
    setPrice: (productId: string, price: string) => dispatch({ type: "price", productId, price }),
    setCustomer: (customer: CartState["customer"]) => dispatch({ type: "customer", customer }),
    clear: () => dispatch({ type: "clear" }),
    /** Foto del carrito para ponerlo en espera. */
    snapshot: (): CartState => state,
    restore: (s: CartState) => dispatch({ type: "restore", state: s }),
  };
}

export type Cart = ReturnType<typeof useCart>;
// #endregion

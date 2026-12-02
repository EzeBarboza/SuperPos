/**
 * Caja rápida: escanear → cobrar → imprimir.
 * Pensada para teclado + lector (F2 buscar, F4 cobrar, F8 vaciar) y también
 * para pantalla táctil. Si se cae internet, sigue vendiendo.
 */
import { useCallback, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { checkPayments, dec, formatCRC, type SaleInput, type SupervisorApproval } from "@pos/shared";
import { useSession } from "../../app/session";
import { api, ApiError, isTransient, NetworkError, post } from "../../lib/api";
import { messageFor } from "../../lib/errors";
import { useHotkeys } from "../../lib/hooks";
import type { CashSummary, Sale } from "../../lib/types";
import { findByCode, searchByName, updateLocalPrice } from "../../offline/catalog";
import { getMeta, setMeta, type LocalProduct } from "../../offline/db";
import { queueSale } from "../../offline/outbox";
import { CameraScanner } from "../../scanner/CameraScanner";
import { useKeyboardScanner } from "../../scanner/useKeyboardScanner";
import { Alert, Button, Dialog, Empty, Money, MoneyField, Spinner } from "../../ui/components";
import { useToast } from "../../ui/toast";
import { CustomerDialog, DiscountDialog, SupervisorDialog } from "./dialogs";
import { PaymentDialog, type PaymentEntry } from "./PaymentDialog";
import { Receipt, type ReceiptData } from "./Receipt";
import { discountLabel, useCart, type Cart } from "./useCart";
import { useHeldSales } from "./useHeldSales";
import { SalesHistory } from "./SalesHistory";
import "./pos.css";

// #region Caja abierta (con respaldo offline)
function useCashSession() {
  return useQuery({
    queryKey: ["cash", "current"],
    queryFn: async () => {
      try {
        const s = await api<CashSummary | null>("/cash/current");
        await setMeta("cashSession", JSON.stringify(s));
        return s;
      } catch (e) {
        if (!(e instanceof NetworkError)) throw e;
        const cached = await getMeta("cashSession");
        return cached ? (JSON.parse(cached) as CashSummary | null) : null;
      }
    },
  });
}

function OpenCash() {
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const qc = useQueryClient();
  const open = async () => {
    try {
      await post("/cash/open", { openingCash: amount || "0" });
      await qc.invalidateQueries({ queryKey: ["cash"] });
    } catch (e) {
      setError(messageFor(e));
    }
  };
  return (
    <div className="page" style={{ maxWidth: 480 }}>
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); void open(); }}>
        <h1>Abrir caja</h1>
        <p className="muted">Cuente el efectivo inicial (fondo de caja) antes de empezar.</p>
        <MoneyField label="Efectivo inicial" className="big" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} />
        {error ? <Alert kind="error">{error}</Alert> : null}
        <Button type="submit" variant="primary" size="lg">Abrir caja</Button>
      </form>
    </div>
  );
}
// #endregion

// #region Página
export default function PosPage() {
  const { terminal } = useSession();
  const cash = useCashSession();

  if (!terminal) {
    return (
      <Empty title="Este equipo no es una caja">
        Un administrador debe registrarlo en Configuración → Cajas → “Usar este equipo”.
      </Empty>
    );
  }
  if (cash.isPending) return <Spinner />;
  if (cash.isError) return <div className="page"><Alert kind="error">{messageFor(cash.error)}</Alert></div>;
  if (!cash.data) return <OpenCash />;
  return <Register sessionId={cash.data.session.id} />;
}
// #endregion

// #region Registradora
function Register({ sessionId }: { sessionId: string }) {
  const { user, company, terminal } = useSession();
  const cart = useCart();
  const notify = useToast();
  const scanInput = useRef<HTMLInputElement>(null);

  const [text, setText] = useState("");
  const [results, setResults] = useState<LocalProduct[]>([]);
  const [dialog, setDialog] = useState<null | "pay" | "customer" | "supervisor" | "camera" | "clear" | "held" | "history">(null);
  const [discountKey, setDiscountKey] = useState<string | null>(null);
  const [pendingPayments, setPendingPayments] = useState<PaymentEntry[] | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [busy, setBusy] = useState(false);

  const focusScan = () => requestAnimationFrame(() => scanInput.current?.focus());

  // #region Ventas en espera
  const held = useHeldSales();
  const holdCurrent = () => {
    if (!cart.lines.length || held.full) return;
    const first = cart.lines[0]!.product.name;
    held.hold(cart.snapshot(), cart.customer?.name ?? `${first}${cart.lines.length > 1 ? ` y ${cart.lines.length - 1} más` : ""}`);
    cart.clear();
    notify("Venta puesta en espera", "info");
    focusScan();
  };
  const resume = (heldAt: number) => {
    // Si hay una venta en curso, pasa a espera para no perderla.
    if (cart.lines.length) held.hold(cart.snapshot(), cart.lines[0]!.product.name);
    const state = held.take(heldAt);
    if (state) cart.restore(state);
    setDialog(null);
    focusScan();
  };
  // #endregion

  // #region Agregar productos
  const addCode = useCallback(
    async (raw: string) => {
      // "3*7441…" = cantidad × código (como en las cajas tradicionales).
      const m = /^(\d+(?:[.,]\d{1,3})?)\*(.+)$/.exec(raw.trim());
      const qty = m ? m[1]!.replace(",", ".") : undefined;
      const code = (m ? m[2]! : raw).trim();
      try {
        const found = await findByCode(code);
        if (found) {
          cart.add(found.product, qty ?? found.quantity ?? "1");
          setResults([]);
          setText("");
          return true;
        }
      } catch (e) {
        notify(messageFor(e), "error");
        return true;
      }
      return false;
    },
    [cart, notify],
  );

  const submitText = async () => {
    const value = text.trim();
    if (!value) return;
    if (await addCode(value)) return;
    const byName = await searchByName(value);
    if (byName.length === 1) {
      cart.add(byName[0]!);
      setText("");
      setResults([]);
    } else if (byName.length > 1) {
      setResults(byName);
    } else {
      notify(`No se encontró "${value}"`, "error");
    }
  };

  useKeyboardScanner((code) => void addCode(code).then((ok) => ok || notify(`Código ${code} no existe`, "error")), !dialog && !receipt);
  // #endregion

  // #region Venta
  const finishSale = (payments: PaymentEntry[], sale: Sale | null) => {
    const check = checkPayments(cart.totals.total, payments);
    setReceipt({
      companyName: company.name,
      terminalName: terminal?.name ?? "",
      cashierName: user.name,
      soldAt: sale?.soldAt ?? new Date().toISOString(),
      lines: cart.lines.map((l) => ({ ...l, total: cart.amounts.get(l.key)?.total.toString() ?? "0" })),
      totals: cart.totals,
      payments,
      change: check.change,
      customer: cart.customer,
      einvoice: sale?.einvoice ?? null,
    });
    cart.clear();
    setDialog(null);
  };

  const submit = async (payments: PaymentEntry[], supervisor?: SupervisorApproval) => {
    const payload: SaleInput = {
      id: cart.saleId,
      cashSessionId: sessionId,
      customerId: cart.customer?.id,
      soldAt: new Date(),
      offline: !navigator.onLine,
      lines: cart.lines.map((l) => ({
        productId: l.product.id,
        quantity: l.quantity,
        unitPrice: l.product.price,
        discount: l.discount,
        discountCode: dec(l.discount).isZero() ? undefined : (l.discountCode ?? "99"),
        discountNature: dec(l.discount).isZero() ? undefined : (l.discountNature ?? (l.discountCode ? undefined : "Descuento")),
      })),
      payments,
      supervisor,
    };

    setBusy(true);
    try {
      if (!navigator.onLine) throw new NetworkError();
      const sale = await post<Sale>("/sales", payload);
      finishSale(payments, sale);
    } catch (e) {
      if (isTransient(e)) {
        await queueSale(payload, cart.totals.total.toString());
        notify("Sin conexión: la venta se guardó y se enviará automáticamente.", "info");
        finishSale(payments, null);
      } else if (e instanceof ApiError && e.code === "requiere_supervisor") {
        setPendingPayments(payments);
        setDialog("supervisor");
      } else if (e instanceof ApiError && e.code === "precio_cambio") {
        const { productId, price } = e.body as { productId: string; price: string };
        await updateLocalPrice(productId, price);
        cart.setPrice(productId, price);
        setDialog(null);
        notify(`${messageFor(e)} Nuevo precio: ${formatCRC(price)}`, "error");
      } else {
        notify(messageFor(e), "error");
      }
    } finally {
      setBusy(false);
    }
  };
  // #endregion

  // #region Atajos
  const canPay = cart.lines.length > 0 && cart.allValid;
  useHotkeys({
    F2: () => focusScan(),
    F4: () => canPay && setDialog("pay"),
    F8: () => cart.lines.length && setDialog("clear"),
    F6: () => holdCurrent(),
    F7: () => held.held.length && setDialog("held"),
    F9: () => setDialog("customer"),
    F10: () => setDialog("history"),
  }, !receipt);
  // #endregion

  const discountLine = cart.lines.find((l) => l.key === discountKey);

  return (
    <div className="pos">
      {/* #region Carrito */}
      <section className="pos-cart" aria-label="Productos de la venta">
        <div className="pos-scan">
          <input
            ref={scanInput}
            data-scan="1"
            autoFocus
            aria-label="Código de barras o nombre del producto"
            placeholder="Escanee o escriba código / nombre   (F2)"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void submitText())}
          />
          <Button onClick={() => setDialog("camera")} aria-label="Escanear con cámara">📷</Button>
        </div>

        {results.length ? (
          <ul className="pos-results" aria-label="Resultados de búsqueda">
            {results.map((p) => (
              <li key={p.id}>
                <Button block onClick={() => { cart.add(p); setResults([]); setText(""); focusScan(); }}>
                  <span className="grow" style={{ textAlign: "left" }}>{p.name}</span>
                  <Money value={p.price} />
                </Button>
              </li>
            ))}
          </ul>
        ) : null}

        {cart.lines.length === 0 ? (
          <Empty title="Venta vacía">Escanee un producto para empezar.</Empty>
        ) : (
          <CartTable cart={cart} onDiscount={setDiscountKey} />
        )}
      </section>
      {/* #endregion */}

      {/* #region Resumen y cobro */}
      <aside className="pos-side" aria-label="Total de la venta">
        <div className="pos-total">
          <span>Total</span>
          <Money value={cart.totals.total} />
        </div>
        <dl className="pos-breakdown">
          <div><dt>Subtotal</dt><dd><Money value={cart.totals.subtotal} /></dd></div>
          <div><dt>IVA</dt><dd><Money value={cart.totals.tax} /></dd></div>
          {cart.totals.discount.gt(0) ? <div><dt>Descuentos</dt><dd><Money value={cart.totals.discount} /></dd></div> : null}
          <div><dt>Artículos</dt><dd className="num">{cart.lines.length}</dd></div>
        </dl>

        <div className="pos-customer">
          {cart.customer ? (
            <>
              <span><strong>Factura a:</strong> {cart.customer.name}</span>
              <Button size="sm" variant="ghost" onClick={() => cart.setCustomer(null)}>Quitar</Button>
            </>
          ) : (
            <Button variant="ghost" block onClick={() => setDialog("customer")}>
              Factura con cédula <kbd>F9</kbd>
            </Button>
          )}
        </div>

        <Button variant="primary" size="lg" block disabled={!canPay} onClick={() => setDialog("pay")}>
          Cobrar <kbd>F4</kbd>
        </Button>
        <div className="row" style={{ flexWrap: "nowrap" }}>
          <Button variant="ghost" className="grow" disabled={!cart.lines.length || held.full} onClick={holdCurrent}>
            En espera <kbd>F6</kbd>
          </Button>
          <Button variant="ghost" className="grow" disabled={!held.held.length} onClick={() => setDialog("held")}>
            Retomar ({held.held.length}) <kbd>F7</kbd>
          </Button>
        </div>
        <Button variant="ghost" block disabled={!cart.lines.length} onClick={() => setDialog("clear")}>
          Cancelar venta <kbd>F8</kbd>
        </Button>
        <Button variant="ghost" block onClick={() => setDialog("history")}>
          Ventas recientes / devoluciones <kbd>F10</kbd>
        </Button>
      </aside>
      {/* #endregion */}

      {/* #region Diálogos */}
      <SalesHistory
        open={dialog === "history"}
        sessionId={sessionId}
        onClose={() => { setDialog(null); focusScan(); }}
        onReprint={(r) => { setDialog(null); setReceipt(r); }}
      />
      <Dialog open={dialog === "held"} title="Ventas en espera" onClose={() => { setDialog(null); focusScan(); }}>
        <ul className="stack" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {held.held.map((h) => (
            <li key={h.heldAt}>
              <Button block onClick={() => resume(h.heldAt)}>
                <span className="grow" style={{ textAlign: "left" }}>{h.label}</span>
                <span className="muted">{new Date(h.heldAt).toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit" })}</span>
              </Button>
            </li>
          ))}
        </ul>
      </Dialog>
      <PaymentDialog open={dialog === "pay"} total={cart.totals.total} busy={busy} onClose={() => { setDialog(null); focusScan(); }} onConfirm={(p) => void submit(p)} />
      <CustomerDialog
        open={dialog === "customer"}
        onClose={() => { setDialog(null); focusScan(); }}
        onPick={(c) => { cart.setCustomer({ id: c.id, name: c.name, idNumber: c.idNumber }); setDialog(null); focusScan(); }}
      />
      <SupervisorDialog
        open={dialog === "supervisor"}
        onClose={() => setDialog("pay")}
        onApprove={(approval) => pendingPayments && void submit(pendingPayments, approval)}
      />
      <CameraScanner
        open={dialog === "camera"}
        onClose={() => setDialog(null)}
        onScan={(code) => { setDialog(null); void addCode(code).then((ok) => ok || notify(`Código ${code} no existe`, "error")); }}
      />
      <DiscountDialog
        open={!!discountLine}
        max={discountLine ? dec(discountLine.product.price).mul(discountLine.quantity).toString() : "0"}
        onClose={() => setDiscountKey(null)}
        onApply={(amount, code, nature) => { if (discountKey) cart.setDiscount(discountKey, amount || "0", code, nature); setDiscountKey(null); }}
      />
      <Dialog
        open={dialog === "clear"}
        title="¿Cancelar la venta?"
        onClose={() => setDialog(null)}
        footer={
          <>
            <Button onClick={() => setDialog(null)}>No</Button>
            <Button variant="danger" onClick={() => { cart.clear(); setDialog(null); focusScan(); }}>Sí, vaciar</Button>
          </>
        }
      >
        <p>Se quitarán todos los productos de la venta actual.</p>
      </Dialog>
      <Dialog
        open={!!receipt}
        title="Venta registrada"
        onClose={() => { setReceipt(null); focusScan(); }}
        footer={
          <>
            <Button onClick={() => window.print()}>Imprimir</Button>
            <Button variant="primary" size="lg" autoFocus onClick={() => { setReceipt(null); focusScan(); }}>
              Nueva venta <kbd>Enter</kbd>
            </Button>
          </>
        }
      >
        {receipt ? (
          <>
            {receipt.change.gt(0) ? <div className="pos-change">Vuelto: <Money value={receipt.change} /></div> : null}
            <Receipt data={receipt} />
          </>
        ) : null}
      </Dialog>
      {/* #endregion */}
    </div>
  );
}
// #endregion

// #region Tabla del carrito
function CartTable({ cart, onDiscount }: { cart: Cart; onDiscount: (key: string) => void }) {
  const step = (key: string, current: string, delta: number) => {
    const next = dec(current).plus(delta);
    if (next.gt(0)) cart.setQty(key, next.toString());
  };
  return (
    <div className="table-wrap">
      <table className="pos-table">
        <thead>
          <tr>
            <th>Producto</th>
            <th className="num">Cantidad</th>
            <th className="num">Precio</th>
            <th className="num">Total</th>
            <th><span className="sr-only">Acciones</span></th>
          </tr>
        </thead>
        <tbody>
          {cart.lines.map((l) => {
            const a = cart.amounts.get(l.key);
            return (
              <tr key={l.key} aria-invalid={!a || undefined}>
                <td>
                  <strong>{l.product.name}</strong>
                  {Number(l.discount) > 0 ? <div className="muted">Descuento −{formatCRC(l.discount)} · {discountLabel(l)}</div> : null}
                  {!a ? <div className="error">Cantidad o descuento inválido</div> : null}
                </td>
                <td className="num">
                  <div className="qty">
                    <Button size="sm" aria-label="Menos" onClick={() => step(l.key, l.quantity, -1)}>−</Button>
                    <input
                      aria-label={`Cantidad de ${l.product.name}`}
                      inputMode="decimal"
                      value={l.quantity}
                      onChange={(e) => cart.setQty(l.key, e.target.value.replace(",", ".").replace(/[^\d.]/g, ""))}
                    />
                    <Button size="sm" aria-label="Más" onClick={() => step(l.key, l.quantity, 1)}>+</Button>
                  </div>
                </td>
                <td className="num"><Money value={l.product.price} /></td>
                <td className="num"><strong>{a ? formatCRC(a.total) : "—"}</strong></td>
                <td>
                  <div className="row" style={{ justifyContent: "flex-end", flexWrap: "nowrap" }}>
                    <Button size="sm" variant="ghost" onClick={() => onDiscount(l.key)} aria-label={`Descuento a ${l.product.name}`}>%</Button>
                    <Button size="sm" variant="ghost" onClick={() => cart.remove(l.key)} aria-label={`Quitar ${l.product.name}`}>✕</Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
// #endregion

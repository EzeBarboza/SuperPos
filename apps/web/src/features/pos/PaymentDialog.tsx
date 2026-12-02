/**
 * Cobro: uno o varios medios de pago (efectivo, tarjeta, SINPE Móvil…),
 * billetes rápidos y vuelto calculado.
 */
import { useEffect, useState } from "react";
import { checkPayments, dec, formatCRC, PAYMENT_LABEL, PAYMENT_METHODS, type Decimal, type PaymentMethod } from "@pos/shared";
import { Button, Dialog, Field, Money } from "../../ui/components";

// #region Tipos
export interface PaymentEntry {
  method: PaymentMethod;
  amount: string;
  reference?: string;
}

const BILLS = [1000, 2000, 5000, 10000, 20000];
const NEEDS_REFERENCE: PaymentMethod[] = ["SINPE_MOVIL", "TRANSFER"];
// #endregion

// #region Componente
export function PaymentDialog({ open, total, onClose, onConfirm, busy }: {
  open: boolean;
  total: Decimal;
  onClose: () => void;
  onConfirm: (payments: PaymentEntry[]) => void;
  busy: boolean;
}) {
  const [payments, setPayments] = useState<PaymentEntry[]>([]);
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");

  useEffect(() => {
    if (open) {
      setPayments([]);
      setMethod("CASH");
      setAmount(total.toString());
      setReference("");
    }
  }, [open, total]);

  const current: PaymentEntry | null = Number(amount) > 0 ? { method, amount, reference: reference || undefined } : null;
  const all = current ? [...payments, current] : payments;
  const check = checkPayments(total, all);
  const remaining = checkPayments(total, payments).missing;
  const referenceMissing = all.some((p) => NEEDS_REFERENCE.includes(p.method) && !p.reference);
  const canConfirm = check.valid && !referenceMissing && !busy;

  const pickMethod = (m: PaymentMethod) => {
    setMethod(m);
    setAmount(remaining.toString());
  };

  const split = () => {
    if (!current) return;
    setPayments([...payments, current]);
    setAmount(checkPayments(total, [...payments, current]).missing.toString());
    setReference("");
  };

  const quickBills = BILLS.filter((b) => dec(b).gte(remaining)).slice(0, 4);

  return (
    <Dialog
      open={open}
      title={`Cobrar ${formatCRC(total)}`}
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onClose}>Volver</Button>
          <Button onClick={split} disabled={!current || check.missing.isZero()}>Dividir pago</Button>
          <Button variant="primary" size="lg" busy={busy} disabled={!canConfirm} onClick={() => onConfirm(all)}>
            Confirmar venta <kbd>Enter</kbd>
          </Button>
        </>
      }
    >
      <div className="pay-methods" role="radiogroup" aria-label="Medio de pago">
        {PAYMENT_METHODS.map((m) => (
          <Button key={m} role="radio" aria-checked={method === m} variant={method === m ? "primary" : "default"} onClick={() => pickMethod(m)}>
            {PAYMENT_LABEL[m]}
          </Button>
        ))}
      </div>

      <div className="grid-2">
        <Field
          label={`Monto en ${PAYMENT_LABEL[method].toLowerCase()}`}
          className="big"
          inputMode="decimal"
          autoFocus
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, "").replace(",", "."))}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => e.key === "Enter" && canConfirm && onConfirm(all)}
        />
        {method !== "CASH" ? (
          <Field
            label={method === "SINPE_MOVIL" ? "N.º de comprobante SINPE" : "Referencia"}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            hint={NEEDS_REFERENCE.includes(method) ? "Obligatorio" : "Opcional (últimos 4 dígitos, autorización…)"}
          />
        ) : (
          <div className="field">
            <span>Billetes rápidos</span>
            <div className="row">
              <Button size="sm" onClick={() => setAmount(remaining.toString())}>Exacto</Button>
              {quickBills.map((b) => (
                <Button key={b} size="sm" onClick={() => setAmount(String(b))}>{formatCRC(b)}</Button>
              ))}
            </div>
          </div>
        )}
      </div>

      {payments.length ? (
        <ul className="stack" aria-label="Pagos agregados">
          {payments.map((p, i) => (
            <li key={i} className="row-between">
              <span>{PAYMENT_LABEL[p.method]} {p.reference ? <span className="muted">· {p.reference}</span> : null}</span>
              <span className="row">
                <Money value={p.amount} />
                <Button size="sm" variant="ghost" aria-label="Quitar pago" onClick={() => setPayments(payments.filter((_, j) => j !== i))}>✕</Button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="pay-summary">
        {check.missing.gt(0) ? (
          <div><span>Falta</span><Money value={check.missing} className="pay-missing" /></div>
        ) : (
          <div><span>Vuelto</span><Money value={check.change} className="pay-change" /></div>
        )}
      </div>
      {!check.valid && check.missing.isZero() ? <p className="muted">El vuelto solo puede darse del efectivo.</p> : null}
    </Dialog>
  );
}
// #endregion

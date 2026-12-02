/**
 * Diálogos auxiliares de la caja: descuento por línea, cliente para factura
 * y autorización de supervisor.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { DISCOUNT_CODE_LIST, DISCOUNT_CODES, ID_TYPES, MFA_ROLES, type DiscountCode, type SupervisorApproval } from "@pos/shared";
import { api, post } from "../../lib/api";
import { messageFor } from "../../lib/errors";
import type { Customer, DeviceInfo } from "../../lib/types";
import { Alert, Button, Dialog, Field, MoneyField, Select } from "../../ui/components";

// #region Descuento
export function DiscountDialog({ open, max, onClose, onApply }: {
  open: boolean;
  max: string;
  onClose: () => void;
  onApply: (amount: string, code?: DiscountCode, nature?: string) => void;
}) {
  const [amount, setAmount] = useState("");
  const [code, setCode] = useState<DiscountCode>("06");
  const [nature, setNature] = useState("");
  const invalid = Number(amount) < 0 || Number(amount) > Number(max);
  const needsNature = code === "99" && nature.trim().length < 3;
  return (
    <Dialog
      open={open}
      title="Descuento de la línea"
      onClose={onClose}
      footer={
        <>
          <Button onClick={() => onApply("0")}>Quitar descuento</Button>
          <Button variant="primary" disabled={!amount || invalid || needsNature} onClick={() => onApply(amount, code, nature.trim() || undefined)}>
            Aplicar
          </Button>
        </>
      }
    >
      <MoneyField label="Monto del descuento (IVA incluido)" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} error={invalid ? "No puede superar el valor de la línea" : undefined} />
      <Select label="Tipo de descuento" value={code} onChange={(e) => setCode(e.target.value as DiscountCode)} hint="Hacienda exige el tipo en cada descuento.">
        {DISCOUNT_CODE_LIST.map((c) => <option key={c} value={c}>{DISCOUNT_CODES[c]}</option>)}
      </Select>
      <Field
        label={code === "99" ? "Describa el motivo" : "Detalle (opcional)"}
        value={nature}
        maxLength={80}
        onChange={(e) => setNature(e.target.value)}
        error={needsNature && nature ? "Mínimo 3 caracteres" : undefined}
      />
      <p className="muted">Si supera el límite de la empresa, se pedirá el PIN de un supervisor.</p>
    </Dialog>
  );
}
// #endregion

// #region Cliente (factura electrónica)
export function CustomerDialog({ open, onClose, onPick }: {
  open: boolean;
  onClose: () => void;
  onPick: (c: Customer) => void;
}) {
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const search = useQuery({
    queryKey: ["customers", q],
    queryFn: () => api<Customer[]>(`/customers?q=${encodeURIComponent(q)}`),
    enabled: open && q.trim().length >= 2,
  });

  const create = async (form: FormData) => {
    setError("");
    try {
      const c = await post<Customer>("/customers", Object.fromEntries([...form.entries()].filter(([, v]) => v !== "")));
      onPick(c);
    } catch (e) {
      setError(messageFor(e));
    }
  };

  return (
    <Dialog open={open} title="Cliente para factura electrónica" onClose={onClose}>
      {creating ? (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void create(new FormData(e.currentTarget)); }}>
          <Select label="Tipo de identificación" name="idType" defaultValue="01">
            {Object.entries(ID_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
          <Field label="Número" name="idNumber" required autoFocus autoCapitalize="characters" hint="Sin guiones. Las cédulas jurídicas nuevas pueden llevar letras." />
          <Field label="Nombre o razón social" name="name" required />
          <Field label="Correo (para enviar la factura)" name="email" type="email" />
          {error ? <Alert kind="error">{error}</Alert> : null}
          <div className="row">
            <Button onClick={() => setCreating(false)}>Volver</Button>
            <Button type="submit" variant="primary">Guardar y usar</Button>
          </div>
        </form>
      ) : (
        <>
          <Field label="Buscar por nombre o cédula" autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
          {search.isError ? <Alert kind="error">{messageFor(search.error)}</Alert> : null}
          <ul className="stack">
            {search.data?.map((c) => (
              <li key={c.id}>
                <Button block onClick={() => onPick(c)}>
                  <span className="grow" style={{ textAlign: "left" }}>{c.name}</span>
                  <span className="muted mono">{c.idNumber}</span>
                </Button>
              </li>
            ))}
          </ul>
          <Button variant="ghost" onClick={() => setCreating(true)}>+ Cliente nuevo</Button>
        </>
      )}
    </Dialog>
  );
}
// #endregion

// #region Supervisor
export function SupervisorDialog({ open, onClose, onApprove }: {
  open: boolean;
  onClose: () => void;
  onApprove: (approval: SupervisorApproval) => void;
}) {
  const device = useQuery({ queryKey: ["device"], queryFn: () => api<DeviceInfo>("/auth/device"), enabled: open });
  const supervisors = device.data?.cashiers.filter((c) => MFA_ROLES.includes(c.role)) ?? [];
  const [supervisorId, setSupervisorId] = useState("");
  const [pin, setPin] = useState("");

  return (
    <Dialog
      open={open}
      title="Autorización de supervisor"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" disabled={!supervisorId || pin.length < 4} onClick={() => { onApprove({ supervisorId, pin }); setPin(""); }}>
            Autorizar
          </Button>
        </>
      }
    >
      {supervisors.length === 0 ? <Alert kind="warning">No hay supervisores con PIN configurado en esta caja.</Alert> : null}
      <Select label="Supervisor" value={supervisorId} onChange={(e) => setSupervisorId(e.target.value)}>
        <option value="">Seleccione…</option>
        {supervisors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </Select>
      <Field label="PIN del supervisor" type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
    </Dialog>
  );
}
// #endregion

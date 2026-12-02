/**
 * Configuración: empresa, cajas (registrar este equipo), usuarios y la llave
 * de Hacienda. Las acciones sensibles piden confirmar MFA.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PROVINCES, ROLE_LABEL, ROLES, type Role } from "@pos/shared";
import { useSession, useWithMfa } from "../../app/session";
import { api, patch, post, put } from "../../lib/api";
import { fieldErrors, messageFor } from "../../lib/errors";
import { formatDateTime } from "../../lib/hooks";
import { Alert, Button, Dialog, Field, Select, Spinner, Tabs } from "../../ui/components";
import { useToast } from "../../ui/toast";

// #region Página
type Tab = "company" | "terminals" | "users" | "hacienda";

export default function SettingsPage() {
  const { can } = useSession();
  const [tab, setTab] = useState<Tab>("company");
  const items: Array<{ id: Tab; label: string }> = [
    { id: "company", label: "Empresa" },
    { id: "terminals", label: "Cajas" },
    { id: "users", label: "Usuarios" },
    ...(can("hacienda.credentials") ? [{ id: "hacienda" as const, label: "Hacienda" }] : []),
  ];
  return (
    <div className="page">
      <h1>Configuración</h1>
      <Tabs value={tab} onChange={setTab} items={items} />
      {tab === "company" ? <CompanyForm /> : tab === "terminals" ? <Terminals /> : tab === "users" ? <Users /> : <Hacienda />}
    </div>
  );
}

/** Ejecuta una acción mostrando éxito o error de forma uniforme. */
function useAction() {
  const notify = useToast();
  const withMfa = useWithMfa();
  return async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await withMfa(fn);
      notify(ok, "success");
      return true;
    } catch (e) {
      notify(messageFor(e), "error");
      return false;
    }
  };
}
// #endregion

// #region Empresa
interface Company {
  legalName: string;
  idNumber: string;
  tradeName: string | null;
  email: string;
  phone: string | null;
  province: string | null;
  canton: string | null;
  district: string | null;
  address: string | null;
  activityCode: string;
  maxDiscountPct: string;
  targetMarginPct: string;
}

function CompanyForm() {
  const company = useQuery({ queryKey: ["company"], queryFn: () => api<Company>("/company") });
  const qc = useQueryClient();
  const run = useAction();
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (company.isPending) return <Spinner />;
  if (company.isError) return <Alert kind="error">{messageFor(company.error)}</Alert>;
  const c = company.data;

  const save = async (form: FormData) => {
    setErrors({});
    const body = Object.fromEntries([...form.entries()].filter(([, v]) => v !== ""));
    const ok = await run(() => patch("/company", body).catch((e) => { setErrors(fieldErrors(e)); throw e; }), "Datos guardados");
    if (ok) await qc.invalidateQueries({ queryKey: ["company"] });
  };

  return (
    <form className="card stack-lg" onSubmit={(e) => { e.preventDefault(); void save(new FormData(e.currentTarget)); }}>
      <p className="muted">{c.legalName} · cédula {c.idNumber}</p>
      <div className="grid-2">
        <Field label="Nombre comercial" name="tradeName" defaultValue={c.tradeName ?? ""} error={errors.tradeName} />
        <Field label="Correo" name="email" type="email" defaultValue={c.email} error={errors.email} />
        <Field label="Teléfono" name="phone" defaultValue={c.phone ?? ""} />
        <Field label="Código de actividad económica" name="activityCode" inputMode="numeric" defaultValue={c.activityCode} error={errors.activityCode} />
        <Field label="Descuento máximo sin supervisor (%)" name="maxDiscountPct" inputMode="decimal" defaultValue={c.maxDiscountPct} />
        <Field label="Margen objetivo para sugerir precios (%)" name="targetMarginPct" inputMode="decimal" defaultValue={c.targetMarginPct} />
      </div>
      <h3>Ubicación (obligatoria en cada comprobante electrónico)</h3>
      {!c.province || !c.canton || !c.district || !c.address ? (
        <Alert kind="warning">Complete la ubicación: sin ella Hacienda no acepta los comprobantes.</Alert>
      ) : null}
      <div className="grid-2">
        <Select label="Provincia" name="province" defaultValue={c.province ?? ""}>
          <option value="">Seleccione…</option>
          {Object.entries(PROVINCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Field label="Cantón (código de 2 dígitos)" name="canton" inputMode="numeric" maxLength={2} placeholder="01" defaultValue={c.canton ?? ""} error={errors.canton} />
        <Field label="Distrito (código de 2 dígitos)" name="district" inputMode="numeric" maxLength={2} placeholder="01" defaultValue={c.district ?? ""} error={errors.district} />
      </div>
      <Field label="Otras señas" name="address" defaultValue={c.address ?? ""} error={errors.address} hint="Ej.: 100 m norte de la iglesia, local esquinero." />
      <Button type="submit" variant="primary">Guardar</Button>
    </form>
  );
}
// #endregion

// #region Cajas
interface Branch {
  id: string;
  number: number;
  name: string;
  terminals: Array<{ id: string; number: number; name: string; deviceRegisteredAt: string | null }>;
}

function Terminals() {
  const { terminal: current } = useSession();
  const branches = useQuery({ queryKey: ["branches"], queryFn: () => api<Branch[]>("/branches") });
  const qc = useQueryClient();
  const run = useAction();
  const [newTerminal, setNewTerminal] = useState<string | null>(null);

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["branches"] }), qc.invalidateQueries({ queryKey: ["me"] })]);
  const register = async (id: string) => (await run(() => post(`/terminals/${id}/register-device`), "Este equipo ahora es la caja")) && refresh();

  if (branches.isPending) return <Spinner />;
  if (branches.isError) return <Alert kind="error">{messageFor(branches.error)}</Alert>;

  return (
    <div className="stack-lg">
      <Alert kind="info">
        Para vender, cada computadora o tableta debe registrarse como una caja. Abra esta pantalla <strong>en el equipo de la caja</strong> y presione “Usar este equipo”.
      </Alert>
      {branches.data.map((b) => (
        <section key={b.id} className="card stack">
          <div className="row-between">
            <h2>Sucursal {String(b.number).padStart(3, "0")} · {b.name}</h2>
            <Button size="sm" onClick={() => setNewTerminal(b.id)}>+ Caja</Button>
          </div>
          <table>
            <tbody>
              {b.terminals.map((t) => (
                <tr key={t.id}>
                  <td><strong>{t.name}</strong> <span className="muted mono">#{String(t.number).padStart(5, "0")}</span></td>
                  <td>
                    {current?.id === t.id ? <span className="badge badge-ok">Este equipo</span> : t.deviceRegisteredAt ? <span className="badge">Registrada {formatDateTime(t.deviceRegisteredAt)}</span> : <span className="badge badge-warn">Sin equipo</span>}
                  </td>
                  <td className="row" style={{ justifyContent: "flex-end" }}>
                    {current?.id !== t.id ? <Button size="sm" variant="primary" onClick={() => register(t.id)}>Usar este equipo</Button> : null}
                    {t.deviceRegisteredAt ? (
                      <Button size="sm" variant="ghost" onClick={async () => (await run(() => api(`/terminals/${t.id}/device`, { method: "DELETE" }), "Equipo desvinculado")) && refresh()}>
                        Desvincular
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <Dialog open={!!newTerminal} title="Nueva caja" onClose={() => setNewTerminal(null)}>
        <form className="stack" onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          if (await run(() => post("/terminals", { branchId: newTerminal, number: f.get("number"), name: f.get("name") }), "Caja creada")) {
            setNewTerminal(null);
            await refresh();
          }
        }}>
          <Field label="Número (forma parte del consecutivo)" name="number" inputMode="numeric" required />
          <Field label="Nombre" name="name" required placeholder="Caja 2" />
          <Button type="submit" variant="primary">Crear</Button>
        </form>
      </Dialog>
    </div>
  );
}
// #endregion

// #region Usuarios
interface UserRow {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  hasPin: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
}

function Users() {
  const { user: me } = useSession();
  const users = useQuery({ queryKey: ["users"], queryFn: () => api<UserRow[]>("/users") });
  const qc = useQueryClient();
  const run = useAction();
  const [creating, setCreating] = useState(false);
  const [pinFor, setPinFor] = useState<UserRow | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["users"] });
  const assignable = ROLES.filter((r) => me.role === "OWNER" || (r !== "OWNER" && r !== "ADMIN"));

  if (users.isPending) return <Spinner />;
  if (users.isError) return <Alert kind="error">{messageFor(users.error)}</Alert>;

  return (
    <div className="stack-lg">
      <div className="row-between">
        <p className="muted">Los cajeros entran con PIN en una caja registrada. Dueños y administradores usan contraseña + código de verificación.</p>
        <Button variant="primary" onClick={() => setCreating(true)}>+ Usuario</Button>
      </div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Nombre</th><th>Rol</th><th>Último ingreso</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {users.data.map((u) => {
              const locked = u.lockedUntil && new Date(u.lockedUntil) > new Date();
              return (
                <tr key={u.id}>
                  <td><strong>{u.name}</strong><div className="muted">{u.email}</div></td>
                  <td>{ROLE_LABEL[u.role]}</td>
                  <td>{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "—"}</td>
                  <td>
                    {!u.active ? <span className="badge">Inactivo</span> : locked ? <span className="badge badge-error">Bloqueado</span> : <span className="badge badge-ok">Activo</span>}
                    {u.hasPin ? <span className="badge" style={{ marginLeft: 4 }}>PIN</span> : null}
                  </td>
                  <td className="row" style={{ justifyContent: "flex-end" }}>
                    <Button size="sm" onClick={() => setPinFor(u)}>{u.hasPin ? "Cambiar PIN" : "Asignar PIN"}</Button>
                    {locked ? <Button size="sm" onClick={async () => (await run(() => post(`/users/${u.id}/unlock`), "Usuario desbloqueado")) && refresh()}>Desbloquear</Button> : null}
                    {u.id !== me.id ? (
                      <Button size="sm" variant="ghost" onClick={async () => (await run(() => patch(`/users/${u.id}`, { active: !u.active }), u.active ? "Usuario desactivado" : "Usuario activado")) && refresh()}>
                        {u.active ? "Desactivar" : "Activar"}
                      </Button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Dialog open={creating} title="Nuevo usuario" onClose={() => setCreating(false)}>
        <form className="stack" onSubmit={async (e) => {
          e.preventDefault();
          const body = Object.fromEntries([...new FormData(e.currentTarget).entries()].filter(([, v]) => v !== ""));
          if (await run(() => post("/users", body), "Usuario creado")) {
            setCreating(false);
            await refresh();
          }
        }}>
          <Field label="Nombre" name="name" required />
          <Field label="Correo" name="email" type="email" required />
          <Select label="Rol" name="role" defaultValue="CASHIER">
            {assignable.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </Select>
          <Field label="Contraseña (no necesaria para cajeros)" name="password" type="password" autoComplete="new-password" minLength={12} hint="Mínimo 12 caracteres, con letras y números." />
          <Field label="PIN de caja (4 a 6 dígitos)" name="pin" inputMode="numeric" type="password" autoComplete="off" pattern="\d{4,6}" />
          <Button type="submit" variant="primary">Crear</Button>
        </form>
      </Dialog>

      <Dialog open={!!pinFor} title={`PIN de ${pinFor?.name ?? ""}`} onClose={() => setPinFor(null)}>
        <form className="stack" onSubmit={async (e) => {
          e.preventDefault();
          const pin = new FormData(e.currentTarget).get("pin");
          if (await run(() => put(`/users/${pinFor!.id}/pin`, { pin }), "PIN actualizado")) {
            setPinFor(null);
            await refresh();
          }
        }}>
          <Field label="Nuevo PIN (4 a 6 dígitos)" name="pin" inputMode="numeric" type="password" autoComplete="off" pattern="\d{4,6}" required autoFocus />
          <Button type="submit" variant="primary">Guardar</Button>
        </form>
      </Dialog>
    </div>
  );
}
// #endregion

// #region Hacienda
function Hacienda() {
  const company = useQuery({ queryKey: ["company"], queryFn: () => api<{ haciendaConfigured: boolean; haciendaSetAt: string | null }>("/company") });
  const qc = useQueryClient();
  const run = useAction();
  const [file, setFile] = useState<File | null>(null);

  const save = async (form: FormData) => {
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    bytes.forEach((b) => (binary += String.fromCharCode(b)));
    const body = { username: form.get("username"), password: form.get("password"), certPin: form.get("certPin"), certP12Base64: btoa(binary) };
    if (await run(() => put("/company/hacienda", body), "Credenciales guardadas y cifradas")) {
      setFile(null);
      await qc.invalidateQueries({ queryKey: ["company"] });
    }
  };

  return (
    <form className="card stack-lg" style={{ maxWidth: 640 }} onSubmit={(e) => { e.preventDefault(); void save(new FormData(e.currentTarget)); }}>
      {company.data?.haciendaConfigured ? (
        <Alert kind="success">Credenciales configuradas el {formatDateTime(company.data.haciendaSetAt!)}. Puede reemplazarlas abajo.</Alert>
      ) : (
        <Alert kind="warning">Aún no hay credenciales: los comprobantes no se pueden enviar a Hacienda.</Alert>
      )}
      <p className="muted">
        Obtenga en TRIBU-CR el usuario y la contraseña de la API y la llave criptográfica (.p12) con su PIN. Se cifran con AES-256-GCM
        y nunca se vuelven a mostrar. Quien tenga estos datos puede facturar a su nombre: no los comparta.
      </p>
      <Field label="Usuario de la API" name="username" required autoComplete="off" />
      <Field label="Contraseña de la API" name="password" type="password" required autoComplete="off" />
      <Field label="Llave criptográfica (.p12)" type="file" accept=".p12,application/x-pkcs12" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <Field label="PIN de la llave (4 dígitos)" name="certPin" type="password" inputMode="numeric" pattern="\d{4}" required autoComplete="off" />
      <Button type="submit" variant="primary" disabled={!file}>Guardar credenciales</Button>
    </form>
  );
}
// #endregion

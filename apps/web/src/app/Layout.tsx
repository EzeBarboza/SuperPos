/**
 * Marco de la aplicación: menú lateral (filtrado por rol), barra superior con
 * estado de conexión y ventas pendientes de subir.
 */
import { useEffect, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { ROLE_LABEL, type Permission } from "@pos/shared";
import { useOnline } from "../lib/hooks";
import { syncCatalog } from "../offline/catalog";
import { flushOutbox, usePendingSales } from "../offline/outbox";
import { Button } from "../ui/components";
import { useToast } from "../ui/toast";
import { useLogout, useSession } from "./session";
import "./layout.css";

// #region Menú
export const NAV: Array<{ to: string; label: string; icon: string; permission: Permission }> = [
  { to: "/caja", label: "Caja", icon: "🛒", permission: "sales.create" },
  { to: "/productos", label: "Productos", icon: "🏷️", permission: "products.read" },
  { to: "/inventario", label: "Inventario", icon: "📦", permission: "inventory.write" },
  { to: "/arqueo", label: "Arqueo", icon: "💵", permission: "cash.operate" },
  { to: "/reportes", label: "Reportes", icon: "📊", permission: "reports.read" },
  { to: "/configuracion", label: "Configuración", icon: "⚙️", permission: "settings.write" },
];
// #endregion

// #region Sincronización en segundo plano
const SYNC_EVERY_MS = 60_000;

function useBackgroundSync(online: boolean) {
  const notify = useToast();
  useEffect(() => {
    if (!online) return;
    const run = async () => {
      const sent = await flushOutbox().catch(() => 0);
      if (sent) notify(`${sent} venta(s) sin conexión se enviaron al servidor`, "success");
      await syncCatalog().catch(() => undefined);
    };
    void run();
    const t = setInterval(run, SYNC_EVERY_MS);
    return () => clearInterval(t);
  }, [online, notify]);
}
// #endregion

// #region Componente
export function Layout({ children }: { children: ReactNode }) {
  const { user, company, terminal, can } = useSession();
  const online = useOnline();
  const pending = usePendingSales();
  const logout = useLogout();
  useBackgroundSync(online);

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Menú principal">
        <div className="brand">
          <img src="/icon.svg" alt="" width={32} height={32} />
          <span>{company.name}</span>
        </div>
        {NAV.filter((n) => can(n.permission)).map((n) => (
          <NavLink key={n.to} to={n.to} className="nav-item">
            <span aria-hidden>{n.icon}</span>
            {n.label}
          </NavLink>
        ))}
      </nav>

      <div className="main">
        <header className="topbar">
          <div className="row">
            {terminal ? <span className="badge">{terminal.name}</span> : null}
            <span className={`badge ${online ? "badge-ok" : "badge-error"}`} role="status">
              {online ? "● En línea" : "● Sin conexión"}
            </span>
            {pending.length ? (
              <span className="badge badge-warn" title="Se enviarán al volver la conexión">
                {pending.length} venta(s) por enviar
              </span>
            ) : null}
          </div>
          <div className="row">
            <span className="muted">
              {user.name} · {ROLE_LABEL[user.role]}
            </span>
            <Button size="sm" variant="ghost" onClick={logout}>
              Salir
            </Button>
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}
// #endregion

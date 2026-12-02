/**
 * Raíz: proveedores, decisión ingreso/aplicación y rutas protegidas por permiso.
 */
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import type { Permission } from "@pos/shared";
import { setUnauthorizedHandler } from "../lib/api";
import { LoginPage } from "../features/auth/LoginPage";
import { Empty, Spinner } from "../ui/components";
import { ToastProvider } from "../ui/toast";
import { Layout, NAV } from "./Layout";
import { MfaProvider, useMe, useSession } from "./session";

// #region Pantallas (carga diferida: la caja abre rápido)
const PosPage = lazy(() => import("../features/pos/PosPage"));
const ProductsPage = lazy(() => import("../features/products/ProductsPage"));
const InventoryPage = lazy(() => import("../features/inventory/InventoryPage"));
const CashPage = lazy(() => import("../features/cash/CashPage"));
const ReportsPage = lazy(() => import("../features/reports/ReportsPage"));
const SettingsPage = lazy(() => import("../features/settings/SettingsPage"));
// #endregion

// #region Protección por permiso
function Guard({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { can } = useSession();
  return can(permission) ? <>{children}</> : <Empty title="Sin acceso">Su usuario no tiene permiso para esta pantalla.</Empty>;
}

function Home() {
  const { can } = useSession();
  const first = NAV.find((n) => can(n.permission));
  return <Navigate to={first?.to ?? "/productos"} replace />;
}
// #endregion

// #region Aplicación autenticada
function AuthedApp() {
  return (
    <BrowserRouter>
      <Layout>
        <Suspense fallback={<Spinner />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/caja" element={<Guard permission="sales.create"><PosPage /></Guard>} />
            <Route path="/productos" element={<Guard permission="products.read"><ProductsPage /></Guard>} />
            <Route path="/inventario" element={<Guard permission="inventory.write"><InventoryPage /></Guard>} />
            <Route path="/arqueo" element={<Guard permission="cash.operate"><CashPage /></Guard>} />
            <Route path="/reportes" element={<Guard permission="reports.read"><ReportsPage /></Guard>} />
            <Route path="/configuracion" element={<Guard permission="settings.write"><SettingsPage /></Guard>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </Layout>
    </BrowserRouter>
  );
}

function Gate() {
  const me = useMe();
  const qc = useQueryClient();
  useEffect(() => setUnauthorizedHandler(() => void qc.invalidateQueries({ queryKey: ["me"] })), [qc]);

  if (me.isPending) return <Spinner />;
  if (!me.data) return <LoginPage />;
  return <AuthedApp />;
}
// #endregion

// #region Raíz
const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MfaProvider>
          <Gate />
        </MfaProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
// #endregion

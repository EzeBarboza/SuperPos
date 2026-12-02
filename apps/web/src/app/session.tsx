/**
 * Sesión actual y confirmación MFA para acciones sensibles.
 */
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { can, type Permission } from "@pos/shared";
import { api, ApiError, post } from "../lib/api";
import { messageFor } from "../lib/errors";
import type { Me } from "../lib/types";
import { Alert, Button, Dialog, Field } from "../ui/components";

// #region Sesión
export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => api<Me>("/auth/me"),
    retry: (count, e) => !(e instanceof ApiError && e.status === 401) && count < 2,
    staleTime: 5 * 60_000,
  });
}

/** Sesión garantizada (solo dentro de la app autenticada). */
export function useSession() {
  const { data } = useMe();
  if (!data) throw new Error("useSession fuera de la sesión");
  const allowed = (p: Permission) => can(data.user.role, p);
  return { ...data, can: allowed };
}

export function useLogout() {
  const qc = useQueryClient();
  return async () => {
    await post("/auth/logout").catch(() => undefined);
    qc.clear();
    qc.setQueryData(["me"], null);
    await qc.invalidateQueries({ queryKey: ["me"] });
  };
}
// #endregion

// #region Confirmación MFA
type WithMfa = <T>(action: () => Promise<T>) => Promise<T>;
const MfaContext = createContext<WithMfa>((a) => a());

/**
 * Envuelve una acción: si la API responde "mfa_requerido", pide el código,
 * lo confirma y reintenta la acción una vez.
 */
export function MfaProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ resolve: (ok: boolean) => void } | null>(null);

  const ask = () =>
    new Promise<boolean>((resolve) => {
      pending.current = { resolve };
      setCode("");
      setError("");
      setOpen(true);
    });

  const finish = (ok: boolean) => {
    setOpen(false);
    pending.current?.resolve(ok);
    pending.current = null;
  };

  const withMfa = useCallback<WithMfa>(async (action) => {
    try {
      return await action();
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== "mfa_requerido") throw e;
      if (!(await ask())) throw e;
      return action();
    }
  }, []);

  const confirm = async () => {
    setBusy(true);
    try {
      await post("/auth/mfa/confirm", { code });
      finish(true);
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <MfaContext.Provider value={withMfa}>
      {children}
      <Dialog
        open={open}
        title="Confirmar identidad"
        onClose={() => finish(false)}
        footer={
          <>
            <Button onClick={() => finish(false)}>Cancelar</Button>
            <Button variant="primary" busy={busy} disabled={code.length !== 6} onClick={confirm}>
              Confirmar
            </Button>
          </>
        }
      >
        <p>Esta acción es sensible. Digite el código de 6 dígitos de su app de autenticación.</p>
        <Field
          label="Código"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          onKeyDown={(e) => e.key === "Enter" && code.length === 6 && confirm()}
        />
        {error ? <Alert kind="error">{error}</Alert> : null}
      </Dialog>
    </MfaContext.Provider>
  );
}

export const useWithMfa = () => useContext(MfaContext);
// #endregion

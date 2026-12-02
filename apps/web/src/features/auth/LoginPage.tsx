/**
 * Ingreso. En una caja registrada: elegir nombre + PIN táctil (rápido).
 * En cualquier equipo: correo y contraseña, con MFA para dueño/administrador.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, post } from "../../lib/api";
import { messageFor } from "../../lib/errors";
import type { DeviceInfo, LoginStep } from "../../lib/types";
import { Alert, Button, Field } from "../../ui/components";

// #region Página
export function LoginPage() {
  const device = useQuery({ queryKey: ["device"], queryFn: () => api<DeviceInfo>("/auth/device"), retry: 1 });
  const [mode, setMode] = useState<"pin" | "password">("pin");
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ["me"] });

  const hasPin = !!device.data?.terminal && device.data.cashiers.length > 0;
  return (
    <div className="auth">
      <div className="card">
        <div className="row">
          <img src="/icon.svg" alt="" width={40} height={40} />
          <div>
            <h1>MiniSúper POS</h1>
            {device.data?.terminal ? <p className="muted">{device.data.terminal.name} · {device.data.terminal.branch.name}</p> : null}
          </div>
        </div>
        {hasPin && mode === "pin" ? (
          <PinLogin device={device.data!} onDone={done} onPassword={() => setMode("password")} />
        ) : (
          <PasswordLogin onDone={done} onPin={hasPin ? () => setMode("pin") : undefined} />
        )}
      </div>
    </div>
  );
}
// #endregion

// #region PIN
function PinLogin({ device, onDone, onPassword }: { device: DeviceInfo; onDone: () => void; onPassword: () => void }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const selected = device.cashiers.find((c) => c.id === userId);

  const submit = async (value: string) => {
    setBusy(true);
    setError("");
    try {
      await post("/auth/pin-login", { userId, pin: value });
      onDone();
    } catch (e) {
      setError(messageFor(e));
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  const press = (d: string) => {
    if (busy) return;
    const next = (pin + d).slice(0, 6);
    setPin(next);
    if (next.length === 6) void submit(next);
  };

  if (!selected) {
    return (
      <div className="stack">
        <h2>¿Quién está en caja?</h2>
        <div className="pin-users">
          {device.cashiers.map((c) => (
            <Button key={c.id} size="lg" onClick={() => setUserId(c.id)}>
              {c.name}
            </Button>
          ))}
        </div>
        <Button variant="ghost" onClick={onPassword}>
          Entrar con correo y contraseña
        </Button>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="row-between">
        <h2>{selected.name}</h2>
        <Button size="sm" variant="ghost" onClick={() => { setUserId(null); setPin(""); }}>
          Cambiar
        </Button>
      </div>
      <div className="pin-dots" aria-label={`${pin.length} dígitos ingresados`}>
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className={i < pin.length ? "on" : ""} />
        ))}
      </div>
      <input
        className="sr-only"
        aria-label="PIN"
        inputMode="numeric"
        autoFocus
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
        onKeyDown={(e) => e.key === "Enter" && pin.length >= 4 && submit(pin)}
      />
      {error ? <Alert kind="error">{error}</Alert> : null}
      <div className="pin-pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <Button key={d} onClick={() => press(d)}>{d}</Button>
        ))}
        <Button onClick={() => setPin(pin.slice(0, -1))} aria-label="Borrar">⌫</Button>
        <Button onClick={() => press("0")}>0</Button>
        <Button variant="primary" busy={busy} disabled={pin.length < 4} onClick={() => submit(pin)} aria-label="Entrar">✓</Button>
      </div>
    </div>
  );
}
// #endregion

// #region Contraseña + MFA
function PasswordLogin({ onDone, onPin }: { onDone: () => void; onPin?: () => void }) {
  const [step, setStep] = useState<LoginStep | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  };

  const login = (form: FormData) =>
    run(async () => {
      const r = await post<LoginStep>("/auth/login", { email: form.get("email"), password: form.get("password") });
      if (r.step === "done") onDone();
      else setStep(r);
    });

  const verify = () =>
    run(async () => {
      await post("/auth/mfa", { code });
      onDone();
    });

  if (step && step.step !== "done") {
    return (
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void verify(); }}>
        {step.step === "mfa_setup" ? (
          <>
            <h2>Active la verificación en dos pasos</h2>
            <ol style={{ margin: 0, paddingLeft: 20 }}>
              <li>Instale en su celular Google Authenticator, Microsoft Authenticator o Authy.</li>
              <li>En la app, toque “+” y escanee este código.</li>
              <li>Digite abajo el número de 6 dígitos que aparece en la app.</li>
            </ol>
            <img src={step.qrDataUrl} alt="Código QR para la app de autenticación" width={220} height={220} style={{ justifySelf: "center", background: "#fff", padding: 8, borderRadius: 8 }} />
            <details>
              <summary>¿No puede escanear? Digite la clave</summary>
              <code className="mono">{step.secret}</code>
            </details>
          </>
        ) : (
          <h2>Verificación en dos pasos</h2>
        )}
        <Field
          label="Código de 6 dígitos de la app del celular"
          hint="Cambia cada 30 segundos. No es su contraseña ni un PIN de caja."
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        />
        {error ? <Alert kind="error">{error}</Alert> : null}
        <Button type="submit" variant="primary" size="lg" busy={busy} disabled={code.length !== 6}>
          Verificar
        </Button>
      </form>
    );
  }

  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void login(new FormData(e.currentTarget)); }}>
      <Field label="Correo" name="email" type="email" autoComplete="username" required autoFocus />
      <Field label="Contraseña" name="password" type="password" autoComplete="current-password" required minLength={8} />
      {error ? <Alert kind="error">{error}</Alert> : null}
      <Button type="submit" variant="primary" size="lg" busy={busy}>
        Entrar
      </Button>
      {onPin ? (
        <Button variant="ghost" onClick={onPin}>
          Entrar con PIN de caja
        </Button>
      ) : null}
    </form>
  );
}
// #endregion

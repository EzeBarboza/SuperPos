/**
 * Lector de código de barras USB/Bluetooth en modo teclado (HID): escribe los
 * caracteres muy rápido y termina con Enter. Se distingue de una persona por
 * el tiempo entre teclas, así funciona aunque el foco no esté en un campo.
 */
import { useEffect, useRef } from "react";

// #region Configuración
const MAX_GAP_MS = 50; // un humano tarda más de 50 ms entre teclas
const MIN_LENGTH = 4;
// #endregion

// #region Hook
export function useKeyboardScanner(onScan: (code: string) => void, enabled = true) {
  const buffer = useRef("");
  const last = useRef(0);
  const cb = useRef(onScan);
  cb.current = onScan;

  useEffect(() => {
    if (!enabled) return;
    const handler = (e: KeyboardEvent) => {
      // Si el foco está en un campo, ese campo maneja su propio Enter (evita doble registro).
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if (document.querySelector("dialog[open]")) return;

      const now = performance.now();
      if (now - last.current > MAX_GAP_MS) buffer.current = "";
      last.current = now;

      if (e.key === "Enter") {
        if (buffer.current.length >= MIN_LENGTH) {
          e.preventDefault();
          cb.current(buffer.current);
        }
        buffer.current = "";
      } else if (e.key.length === 1) {
        buffer.current += e.key;
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [enabled]);
}
// #endregion

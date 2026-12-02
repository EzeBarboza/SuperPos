/** Hooks de utilidad general. */
import { useEffect, useRef, useState } from "react";

// #region Conexión
export function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}
// #endregion

// #region Atajos de teclado
/**
 * Atajos globales (F2, F4…). Las teclas de función funcionan aunque el foco
 * esté en un campo; las demás solo fuera de campos de texto.
 */
export function useHotkeys(map: Record<string, (e: KeyboardEvent) => void>, enabled = true) {
  const ref = useRef(map);
  ref.current = map;

  useEffect(() => {
    if (!enabled) return;
    const handler = (e: KeyboardEvent) => {
      const fn = ref.current[e.key];
      if (!fn) return;
      const inField = (e.target as HTMLElement).closest("input, textarea, select");
      if (inField && !/^F\d+$/.test(e.key)) return;
      if (document.querySelector("dialog[open]") && e.key !== "Escape") return;
      e.preventDefault();
      fn(e);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [enabled]);
}
// #endregion

// #region Fechas
const dateTime = new Intl.DateTimeFormat("es-CR", { dateStyle: "short", timeStyle: "short" });
export const formatDateTime = (v: string | Date) => dateTime.format(new Date(v));

/** Inicio del día local en ISO, para filtros de reportes. */
export function dayStart(offsetDays = 0): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return d;
}
// #endregion

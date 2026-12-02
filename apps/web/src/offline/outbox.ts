/**
 * Bandeja de salida: ventas hechas sin conexión. Se suben solas al volver
 * internet. El servidor es idempotente por id, así que reintentar es seguro.
 */
import { useLiveQuery } from "dexie-react-hooks";
import type { SaleInput } from "@pos/shared";
import { isTransient, post } from "../lib/api";
import { messageFor } from "../lib/errors";
import { db } from "./db";

// #region Encolar
export async function queueSale(payload: SaleInput, total: string): Promise<void> {
  await db.pendingSales.put({ id: payload.id, payload: { ...payload, offline: true }, total, createdAt: Date.now() });
}
// #endregion

// #region Sincronizar
let running: Promise<number> | null = null;

/** Sube las pendientes en orden. Devuelve cuántas se subieron. */
export function flushOutbox(): Promise<number> {
  running ??= (async () => {
    let sent = 0;
    const pending = await db.pendingSales.orderBy("createdAt").toArray();
    for (const s of pending) {
      if (s.error) continue; // necesita revisión manual
      try {
        await post("/sales", s.payload);
        await db.pendingSales.delete(s.id);
        sent++;
      } catch (e) {
        if (isTransient(e)) break; // sin red: se reintenta luego
        await db.pendingSales.update(s.id, { error: messageFor(e) });
      }
    }
    return sent;
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Reintenta una venta marcada con error (después de corregir la causa). */
export async function retryPending(id: string): Promise<void> {
  await db.pendingSales.update(id, { error: undefined });
  await flushOutbox();
}
// #endregion

// #region Estado reactivo
export const usePendingSales = () => useLiveQuery(() => db.pendingSales.orderBy("createdAt").toArray(), []) ?? [];
// #endregion

/**
 * Implementaciones de HaciendaAdapter.
 *   FakeHaciendaAdapter → desarrollo: simula aceptación, permite probar todo el flujo.
 *   SdkHaciendaAdapter  → sandbox/producción (sdk-adapter.ts).
 */
import type { EinvoiceDocument, HaciendaAdapter, SendResult, StatusResult } from "./adapter.js";
import { SdkHaciendaAdapter } from "./sdk-adapter.js";

// #region Simulado (solo desarrollo)
export class FakeHaciendaAdapter implements HaciendaAdapter {
  async buildAndSign(doc: EinvoiceDocument): Promise<string> {
    const body = JSON.stringify({ ...doc, firma: "SIMULADA" }).replace(/</g, "&lt;");
    return `<?xml version="1.0" encoding="utf-8"?>\n<ComprobanteSimulado clave="${doc.clave}">${body}</ComprobanteSimulado>`;
  }

  async send(): Promise<SendResult> {
    return { accepted202: true };
  }

  async status(clave: string): Promise<StatusResult> {
    return {
      status: "aceptado",
      responseXml: `<MensajeHaciendaSimulado clave="${clave}"><Mensaje>1</Mensaje></MensajeHaciendaSimulado>`,
    };
  }
}
// #endregion

// #region Fábrica
export function createHaciendaAdapter(env: "fake" | "sandbox" | "production"): HaciendaAdapter {
  return env === "fake" ? new FakeHaciendaAdapter() : new SdkHaciendaAdapter(env);
}
// #endregion

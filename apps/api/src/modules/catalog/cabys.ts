/**
 * Búsqueda del catálogo CAByS por nombre en la API pública de Hacienda,
 * con caché en Redis. Verificar la URL y el formato en el ambiente de pruebas.
 */
import { redis } from "../../core/redis.js";

// #region Configuración
const CABYS_URL = "https://api.hacienda.go.cr/fe/cabys";
const CACHE_SECONDS = 24 * 3600;

export interface CabysItem {
  code: string;
  description: string;
  taxRate: number | null;
}
// #endregion

// #region Consulta
export async function searchCabys(query: string): Promise<CabysItem[]> {
  const key = `cabys:${query.toLowerCase()}`;
  const cached = await redis.get(key);
  if (cached) return JSON.parse(cached) as CabysItem[];

  const url = `${CABYS_URL}?q=${encodeURIComponent(query)}&top=20`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`CAByS respondió ${res.status}`);

  const body = (await res.json()) as { cabys?: Array<{ codigo?: unknown; descripcion?: unknown; impuesto?: unknown }> };
  const items: CabysItem[] = (body.cabys ?? [])
    .filter((c) => typeof c.codigo === "string" && /^\d{13}$/.test(c.codigo))
    .map((c) => ({
      code: c.codigo as string,
      description: String(c.descripcion ?? "").slice(0, 300),
      taxRate: typeof c.impuesto === "number" ? c.impuesto : null,
    }));

  await redis.set(key, JSON.stringify(items), "EX", CACHE_SECONDS);
  return items;
}
// #endregion

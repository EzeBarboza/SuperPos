/** Piezas comunes para declarar rutas. */
import { z } from "zod";

// #region Parámetros
export const IdParams = z.object({ id: z.string().uuid() });

export const Pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const pageArgs = (p: z.infer<typeof Pagination>) => ({ skip: (p.page - 1) * p.pageSize, take: p.pageSize });
// #endregion

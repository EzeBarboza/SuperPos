import { z } from "zod";
import { BARCODE_PATTERN } from "../barcode.js";
import { normalizeId, UNIT_CODES } from "../hacienda.js";
import { isTaxRate } from "../tax.js";
import { Money, Percent, PositiveMoney, Reason, Uuid } from "./common.js";

// #region Piezas
export const Barcode = z.string().trim().regex(BARCODE_PATTERN, "Código de barras inválido");
export const Cabys = z.string().regex(/^\d{13}$/, "El CAByS tiene 13 dígitos");
export const TaxRateInput = z.coerce.number().refine(isTaxRate, "Tarifa de IVA no válida");

/** Unidades de medida del catálogo oficial de Hacienda (ver hacienda.ts). */
export const Unit = z.enum(UNIT_CODES);
export const Plu = z.string().regex(/^\d{5}$/, "PLU de 5 dígitos");
// #endregion

// #region Productos
export const ProductCreateInput = z.object({
  barcode: Barcode,
  name: z.string().trim().min(2).max(120),
  cabys: Cabys,
  taxRate: TaxRateInput,
  unit: Unit.default("Unid"),
  cost: Money,
  price: PositiveMoney,
  minStock: Money.default("0"),
  categoryId: Uuid.optional(),
  supplierId: Uuid.optional(),
  plu: Plu.optional(),
  /** El admin confirma conscientemente un precio bajo el costo. */
  confirmBelowCost: z.boolean().default(false),
});
export type ProductCreateInput = z.input<typeof ProductCreateInput>;

/** El precio NO se cambia aquí: va por PriceChangeInput, que deja historial. */
export const ProductUpdateInput = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  cabys: Cabys.optional(),
  taxRate: TaxRateInput.optional(),
  unit: Unit.optional(),
  cost: Money.optional(),
  minStock: Money.optional(),
  categoryId: Uuid.nullable().optional(),
  supplierId: Uuid.nullable().optional(),
  plu: Plu.nullable().optional(),
  active: z.boolean().optional(),
});

export const AddBarcodeInput = z.object({ barcode: Barcode });

export const ProductQuery = z.object({
  q: z.string().trim().max(60).optional(),
  updatedSince: z.coerce.date().optional(),
  categoryId: Uuid.optional(),
  take: z.coerce.number().int().min(1).max(200).default(50),
});
// #endregion

// #region Precios
export const PriceChangeInput = z.object({
  price: PositiveMoney,
  reason: z.string().trim().max(200).optional(),
  confirmBelowCost: z.boolean().default(false),
});
export type PriceChangeInput = z.input<typeof PriceChangeInput>;

/** Cambio masivo por categoría o proveedor (lo mejor de Alegra). */
export const BulkPriceInput = z
  .object({
    categoryId: Uuid.optional(),
    supplierId: Uuid.optional(),
    mode: z.enum(["percent", "amount"]),
    value: z
      .union([z.string(), z.number()])
      .transform((v) => String(v).trim())
      .refine((v) => /^-?\d{1,9}(\.\d{1,5})?$/.test(v), "Número inválido"),
    roundTo: z.coerce.number().int().refine((v) => [1, 5, 10, 25, 50, 100].includes(v)).default(5),
    reason: Reason,
    dryRun: z.boolean().default(true),
  })
  .refine((v) => v.categoryId || v.supplierId, { message: "Elija categoría o proveedor", path: ["categoryId"] });
export type BulkPriceInput = z.input<typeof BulkPriceInput>;

export const MarginTarget = Percent;
// #endregion

// #region Categorías y proveedores
export const CategoryInput = z.object({ name: z.string().trim().min(2).max(60) });

export const SupplierInput = z.object({
  name: z.string().trim().min(2).max(120),
  idNumber: z
    .string()
    .transform(normalizeId)
    .refine((v) => v === "" || /^\d[0-9A-Z]{8,11}$/.test(v), "Cédula inválida")
    .optional(),
  phone: z.string().trim().max(20).optional(),
});
// #endregion

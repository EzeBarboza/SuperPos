// #region Dominio
export * from "./money.js";
export * from "./tax.js";
export * from "./barcode.js";
export * from "./roles.js";
export * from "./hacienda.js";
// #endregion

// #region Validación (Zod, compartida entre caja y API)
export * from "./schemas/common.js";
export * from "./schemas/auth.js";
export * from "./schemas/catalog.js";
export * from "./schemas/sales.js";
export * from "./schemas/operations.js";
// #endregion

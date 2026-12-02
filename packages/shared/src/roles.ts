/**
 * Roles y permisos: una sola matriz para backend (que es quien decide) y
 * frontend (que solo la usa para no mostrar lo que no se puede hacer).
 */

// #region Roles
export const ROLES = ["OWNER", "ADMIN", "CASHIER", "STOCK"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: "Dueño",
  ADMIN: "Administrador",
  CASHIER: "Cajero",
  STOCK: "Bodeguero",
};

/** Roles que deben usar MFA (TOTP) para entrar con contraseña. */
export const MFA_ROLES: readonly Role[] = ["OWNER", "ADMIN"];
// #endregion

// #region Permisos
const ALL = ROLES;
const MANAGERS = ["OWNER", "ADMIN"] as const;

export const PERMISSIONS = {
  "products.read": ALL,
  "products.write": ["OWNER", "ADMIN", "STOCK"],
  "prices.write": MANAGERS,
  "sales.create": ["OWNER", "ADMIN", "CASHIER"],
  "sales.return": MANAGERS,
  "cash.operate": ["OWNER", "ADMIN", "CASHIER"],
  "inventory.write": ["OWNER", "ADMIN", "STOCK"],
  "customers.write": ["OWNER", "ADMIN", "CASHIER"],
  "reports.read": MANAGERS,
  "einvoices.manage": MANAGERS,
  "settings.write": MANAGERS,
  "users.manage": MANAGERS,
  "supervisor.approve": MANAGERS,
  "hacienda.credentials": ["OWNER"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role | undefined | null, permission: Permission): boolean {
  return !!role && (PERMISSIONS[permission] as readonly Role[]).includes(role);
}
// #endregion

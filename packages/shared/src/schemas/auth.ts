import { z } from "zod";
import { ROLES } from "../roles.js";
import { Pin, Uuid } from "./common.js";

// #region Ingreso
export const LoginInput = z.object({
  email: z.string().trim().toLowerCase().email("Correo inválido").max(200),
  password: z.string().min(8).max(200),
});

export const MfaCodeInput = z.object({
  code: z.string().regex(/^\d{6}$/, "Código de 6 dígitos"),
});

/** Ingreso rápido de cajero: solo en una terminal registrada. */
export const PinLoginInput = z.object({
  userId: Uuid,
  pin: Pin,
});

/** Aprobación de supervisor (descuento sobre el límite, devoluciones, etc.). */
export const SupervisorApproval = z.object({
  supervisorId: Uuid,
  pin: Pin,
});
export type SupervisorApproval = z.infer<typeof SupervisorApproval>;
// #endregion

// #region Usuarios
const StrongPassword = z
  .string()
  .min(12, "Mínimo 12 caracteres")
  .max(200)
  .refine((v) => /[a-z]/i.test(v) && /\d/.test(v), "Use letras y números");

export const ChangePasswordInput = z.object({
  current: z.string().min(8).max(200),
  next: StrongPassword,
});

export const UserCreateInput = z
  .object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().toLowerCase().email().max(200),
    role: z.enum(ROLES),
    password: StrongPassword.optional(),
    pin: Pin.optional(),
  })
  .refine((u) => u.password || u.pin, { message: "Asigne contraseña o PIN", path: ["password"] })
  .refine((u) => u.role === "CASHIER" || u.password, {
    message: "Este rol necesita contraseña",
    path: ["password"],
  });

export const UserUpdateInput = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  role: z.enum(ROLES).optional(),
  active: z.boolean().optional(),
});

export const SetPinInput = z.object({ pin: Pin });
// #endregion

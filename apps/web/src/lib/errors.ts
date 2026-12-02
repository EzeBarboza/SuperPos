/**
 * Traduce los códigos de error de la API a mensajes claros para el usuario,
 * diciendo qué pasó y qué hacer.
 */
import { ApiError, NetworkError } from "./api";

// #region Mensajes
const MESSAGES: Record<string, string> = {
  credenciales_invalidas: "Datos de ingreso incorrectos.",
  bloqueado: "Usuario bloqueado por varios intentos fallidos. Espere 15 minutos o pida al administrador que lo desbloquee.",
  codigo_invalido: "El código no es válido. Revise la hora del teléfono y use el código actual.",
  sesion_expirada: "La sesión se cerró por inactividad. Vuelva a entrar.",
  no_autenticado: "Debe iniciar sesión.",
  sin_permiso: "Su usuario no tiene permiso para esta acción.",
  mfa_requerido: "Confirme su código de verificación para continuar.",
  equipo_no_registrado: "Este equipo no está registrado como caja.",
  caja_de_otro_equipo: "Esa caja pertenece a otro equipo.",
  caja_cerrada: "La caja está cerrada. Ábrala para seguir vendiendo.",
  caja_ya_abierta: "Ya hay una caja abierta en este equipo.",
  caja_no_existe: "No se encontró la caja. Recargue la página.",
  pago_invalido: "El pago no cubre el total o el vuelto supera el efectivo recibido.",
  requiere_supervisor: "El descuento supera el límite: se necesita el PIN de un supervisor.",
  no_es_supervisor: "Ese usuario no puede autorizar.",
  precio_cambio: "El precio de un producto cambió. Se actualizó el carrito: revise el total.",
  precio_no_vigente: "Un precio de esta venta ya no es válido. Revísela en Caja.",
  precio_bajo_costo: "El precio queda por debajo del costo.",
  descuento_invalido: "El descuento no puede ser mayor que el valor de la línea.",
  cantidad_invalida: "La cantidad debe ser mayor que cero.",
  producto_no_existe: "Un producto ya no existe en el catálogo.",
  cliente_no_existe: "El cliente no existe.",
  codigo_duplicado: "Ese código de barras ya pertenece a otro producto.",
  ultimo_codigo: "Un producto debe tener al menos un código.",
  correo_duplicado: "Ya existe un usuario con ese correo.",
  numero_duplicado: "Ese número ya está en uso.",
  comprobante_no_aceptado: "Solo se puede devolver una venta con comprobante aceptado por Hacienda.",
  comprobante_rechazado: "El comprobante fue rechazado: corrija y emita uno nuevo (no se anula con nota de crédito).",
  cantidad_excede_vendida: "La cantidad a devolver supera lo vendido.",
  linea_no_existe: "Un producto de la devolución no pertenece a esa venta.",
  solo_error_se_reintenta: "Solo se reintentan comprobantes con error.",
  solo_rechazado_se_sustituye: "Solo se sustituyen comprobantes rechazados por Hacienda.",
  rechazado_sin_venta: "Ese comprobante ya fue sustituido.",
  identificacion_invalida: "El número de identificación no corresponde al tipo elegido.",
  solo_dueno: "Solo el dueño puede gestionar administradores.",
  no_sobre_si_mismo: "No puede cambiar su propio rol ni desactivarse.",
  p12_invalido: "El archivo no parece una llave criptográfica .p12 válida.",
  cabys_no_disponible: "La búsqueda de CAByS de Hacienda no responde. Intente de nuevo o digite el código.",
  rango_invalido: "Rango de fechas inválido (máximo un año).",
  demasiados_intentos: "Demasiados intentos. Espere un minuto.",
  validacion: "Revise los datos marcados.",
  csrf: "La solicitud fue bloqueada por seguridad. Recargue la página.",
  error_interno: "Ocurrió un error en el servidor. Intente de nuevo.",
};
// #endregion

// #region API pública
export function messageFor(e: unknown): string {
  if (e instanceof NetworkError) return "Sin conexión con el servidor.";
  if (e instanceof ApiError) {
    if (e.code === "validacion" && Array.isArray(e.body.issues)) {
      const first = (e.body.issues as Array<{ message: string }>)[0];
      if (first) return first.message;
    }
    return MESSAGES[e.code] ?? "No se pudo completar la acción.";
  }
  return "Ocurrió un error inesperado.";
}

/** Errores de validación por campo, para marcarlos en el formulario. */
export function fieldErrors(e: unknown): Record<string, string> {
  if (!(e instanceof ApiError) || e.code !== "validacion" || !Array.isArray(e.body.issues)) return {};
  return Object.fromEntries((e.body.issues as Array<{ path: string; message: string }>).map((i) => [i.path, i.message]));
}
// #endregion

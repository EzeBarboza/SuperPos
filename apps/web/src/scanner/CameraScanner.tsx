/**
 * Escaneo con la cámara del celular o tableta (Android e iOS): EAN-13, UPC-A,
 * EAN-8 y Code128. Prefiere la cámara trasera.
 */
import { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";
import { Alert, Button, Dialog } from "../ui/components";

// #region Lector
const hints = new Map<DecodeHintType, unknown>([
  [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.UPC_A, BarcodeFormat.EAN_8, BarcodeFormat.CODE_128]],
]);
// #endregion

// #region Componente
export function CameraScanner({ open, onScan, onClose }: { open: boolean; onScan: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let controls: IScannerControls | undefined;
    let cancelled = false;
    setError("");
    const reader = new BrowserMultiFormatReader(hints);
    // Espera a que el <dialog> monte el <video>.
    const start = requestAnimationFrame(() => {
      if (!video.current) return;
      reader
        .decodeFromConstraints({ video: { facingMode: { ideal: "environment" } } }, video.current, (result, _err, ctl) => {
          if (result && !cancelled) {
            ctl.stop();
            navigator.vibrate?.(80);
            onScan(result.getText());
          }
        })
        .then((c) => {
          controls = c;
          if (cancelled) c.stop();
        })
        .catch(() => setError("No se pudo usar la cámara. Revise el permiso del navegador."));
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(start);
      controls?.stop();
    };
  }, [open, onScan]);

  return (
    <Dialog open={open} title="Escanear con la cámara" onClose={onClose} footer={<Button onClick={onClose}>Cerrar</Button>}>
      {error ? <Alert kind="error">{error}</Alert> : <p className="muted">Apunte al código de barras.</p>}
      <video ref={video} muted playsInline style={{ width: "100%", borderRadius: 10, background: "#000", aspectRatio: "4 / 3" }} />
    </Dialog>
  );
}
// #endregion

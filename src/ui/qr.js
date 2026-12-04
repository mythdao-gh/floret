// QR emission + scanning, wired to the nestable scheme-handler registry.
import { create } from "qrcode";
import jsQR from "jsqr";

/** Emit a payload as a QR matrix (array of rows of booleans) — renderable
 *  anywhere (DOM canvas, vDOM, ASCII). */
export function emitQrMatrix(payload) {
  const qr = create(payload, { errorCorrectionLevel: "M" });
  const { size, data } = qr.modules;              // flat bit array, row-major
  return Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => !!data[y * size + x]));
}

/** Render a QR matrix as an ASCII art string (dev/test/terminal UI). */
export function emitQrAscii(payload) {
  const m = emitQrMatrix(payload);
  return m.map((row) => row.map((b) => (b ? "██" : "  ")).join("")).join("\n");
}

/** Scan a payload out of RGBA image data {data, width, height}. */
export function scanQr(imageData) {
  const res = jsQR(imageData.data, imageData.width, imageData.height);
  return res ? res.data : null;
}

/** Scan then route through the scheme registry (SPEC-ui nestable handlers). */
export async function scanAndRoute(ui, imageData) {
  const payload = scanQr(imageData);
  if (payload == null) return { handled: false, error: "no QR code found" };
  return ui.routeQr(payload);
}

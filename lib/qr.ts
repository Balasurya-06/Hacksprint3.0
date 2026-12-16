/* QR reading that works on every phone. BarcodeDetector is fast but missing on
   iPhones, Firefox and many Android browsers, so jsQR covers the rest. */

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

export type QrReader = (src: CanvasImageSource, width: number, height: number, maxSide?: number) => Promise<string | null>;

export async function createQrReader(): Promise<QrReader> {
  const { default: jsQR } = await import("jsqr");
  let native: Detector | null = null;
  try {
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (Ctor) native = new Ctor({ formats: ["qr_code"] });
  } catch {
    /* listed but not supported on this device */
  }
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  return async (src, width, height, maxSide = 720) => {
    if (!ctx || !width || !height) return null;
    const scale = Math.min(1, maxSide / Math.max(width, height));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    if (native) {
      try {
        const found = await native.detect(canvas);
        if (found[0]?.rawValue) return found[0].rawValue;
      } catch {
        native = null; // present but broken: rely on jsQR from here on
      }
    }
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(data, canvas.width, canvas.height)?.data || null;
  };
}

/** Reads a QR from a photo, at a few sizes because phone photos are huge. */
export async function readQrFromPhoto(file: File): Promise<string | null> {
  const read = await createQrReader();
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    for (const side of [1000, 600, 1600]) {
      const value = await read(img, img.naturalWidth, img.naturalHeight, side);
      if (value) return value;
    }
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

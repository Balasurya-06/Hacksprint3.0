"use client";

import { useMemo } from "react";
import qrcode from "qrcode-generator";

const QUIET = 4; // blank border scanners need, in modules

/* QR code of the official payment link. Always built from the link in Settings, so the two can't differ. */
export default function PaymentQr({ url }: { url: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    const count = qr.getModuleCount();
    let d = "";
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (qr.isDark(row, col)) d += `M${col + QUIET} ${row + QUIET}h1v1h-1z`;
      }
    }
    return { size: count + QUIET * 2, path: d };
  }, [url]);

  return (
    <svg className="ops-payqr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code that opens the college payment page" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#0b0b0d" />
    </svg>
  );
}

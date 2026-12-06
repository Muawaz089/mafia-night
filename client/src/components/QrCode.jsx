import React, { useMemo } from "react";
import { generateQrMatrix } from "../lib/qr.js";

export function QrCode({ value, size = 180, className = "" }) {
  const matrix = useMemo(() => {
    try {
      return generateQrMatrix(value);
    } catch {
      return null;
    }
  }, [value]);

  if (!matrix) return null;
  const n = matrix.length;
  const margin = 3;
  const total = n + margin * 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`QR code for ${value}`}
      className={`rounded-xl bg-white p-1 ${className}`}
    >
      <rect width={total} height={total} fill="#ffffff" />
      {matrix.map((row, r) =>
        row.map((dark, c) =>
          dark ? (
            <rect key={`${r}-${c}`} x={c + margin} y={r + margin} width={1} height={1} fill="#0f172a" />
          ) : null
        )
      )}
    </svg>
  );
}

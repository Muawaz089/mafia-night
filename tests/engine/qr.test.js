import { describe, expect, it } from "vitest";
import { generateQrMatrix } from "../../client/src/lib/qr.js";

describe("QR code generator", () => {
  it("generates a valid Version 2/3 QR matrix with finder and timing patterns", () => {
    const m = generateQrMatrix("http://192.168.1.42:3000/?code=ABCD");
    const n = m.length;
    expect([21, 25, 29, 33, 37, 41]).toContain(n);
    expect(m.every((row) => row.length === n)).toBe(true);

    // Top-left, top-right, bottom-left finder centers (3x3 solid dark inside 7x7 ring)
    for (const [fr, fc] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
      expect(m[fr][fc]).toBe(true);
      expect(m[fr + 3][fc + 3]).toBe(true);
      expect(m[fr + 1][fc + 1]).toBe(false);
    }

    // Dark module fixed at (n - 8, 8)
    expect(m[n - 8][8]).toBe(true);

    // Timing pattern alternates on row 6
    expect(m[6][8]).toBe(true);
    expect(m[6][9]).toBe(false);
    expect(m[6][10]).toBe(true);
  });

  it("supports longer HTTPS URLs up to 106 bytes", () => {
    const m = generateQrMatrix("https://mafia-night-class.onrender.com/?code=WXYZ");
    expect(m.length).toBeGreaterThanOrEqual(29);
  });
});

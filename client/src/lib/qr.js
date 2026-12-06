/**
 * Minimal ISO/IEC 18004 QR Code generator (Byte mode, ECC Level M, Versions 1-6).
 * Supports URLs up to 106 UTF-8 bytes with zero external dependencies.
 */

const VERSIONS = [
  null,
  { size: 21, total: 26, data: 16, blocks: 1, eccPerBlock: 10, align: [] },
  { size: 25, total: 44, data: 28, blocks: 1, eccPerBlock: 16, align: [6, 18] },
  { size: 29, total: 70, data: 44, blocks: 1, eccPerBlock: 26, align: [6, 22] },
  { size: 33, total: 100, data: 64, blocks: 2, eccPerBlock: 18, align: [6, 26] },
  { size: 37, total: 134, data: 86, blocks: 2, eccPerBlock: 24, align: [6, 30] },
  { size: 41, total: 172, data: 108, blocks: 4, eccPerBlock: 16, align: [6, 34] },
];

// GF(256) tables with primitive polynomial 0x11d
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, eccLen) {
  const gen = rsGeneratorPoly(eccLen);
  const res = new Uint8Array(data.length + eccLen);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return Array.from(res.slice(data.length));
}

function encodeBytes(text) {
  if (typeof TextEncoder !== "undefined") {
    return Array.from(new TextEncoder().encode(text));
  }
  return Array.from(Buffer.from(text, "utf8"));
}

function pickVersion(byteLen) {
  for (let v = 1; v < VERSIONS.length; v++) {
    if (byteLen + 2 <= VERSIONS[v].data) return v;
  }
  throw new Error(`QR payload too long (${byteLen} bytes; max 106).`);
}

function buildCodewords(bytes, spec) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  const maxBits = spec.data * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i + b];
    dataBytes.push(v);
  }
  const pads = [0xec, 0x11];
  let pIdx = 0;
  while (dataBytes.length < spec.data) {
    dataBytes.push(pads[pIdx % 2]);
    pIdx++;
  }

  // Split into blocks (all V1-V6 ECC-M blocks are equal size)
  const blockDataLen = spec.data / spec.blocks;
  const dataBlocks = [];
  const eccBlocks = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = dataBytes.slice(b * blockDataLen, (b + 1) * blockDataLen);
    dataBlocks.push(slice);
    eccBlocks.push(rsRemainder(slice, spec.eccPerBlock));
  }

  const out = [];
  for (let i = 0; i < blockDataLen; i++) {
    for (const blk of dataBlocks) out.push(blk[i]);
  }
  for (let i = 0; i < spec.eccPerBlock; i++) {
    for (const blk of eccBlocks) out.push(blk[i]);
  }
  return out;
}

function createMatrix(size) {
  return Array.from({ length: size }, () => new Int8Array(size).fill(-1)); // -1 unset, 0 light, 1 dark
}

function placeFinder(grid, reserved, row, col) {
  const n = grid.length;
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= n || c < 0 || c >= n) continue;
      const onSep = dr === -1 || dr === 7 || dc === -1 || dc === 7;
      const dark =
        !onSep &&
        (dr === 0 ||
          dr === 6 ||
          dc === 0 ||
          dc === 6 ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
      grid[r][c] = dark ? 1 : 0;
      reserved[r][c] = 1;
    }
  }
}

function placeAlignment(grid, reserved, cr, cc) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
      grid[cr + dr][cc + dc] = dark ? 1 : 0;
      reserved[cr + dr][cc + dc] = 1;
    }
  }
}

function reserveFormatAndTiming(grid, reserved, align) {
  const n = grid.length;
  placeFinder(grid, reserved, 0, 0);
  placeFinder(grid, reserved, 0, n - 7);
  placeFinder(grid, reserved, n - 7, 0);

  for (let i = 8; i < n - 8; i++) {
    const bit = i % 2 === 0 ? 1 : 0;
    if (!reserved[6][i]) {
      grid[6][i] = bit;
      reserved[6][i] = 1;
    }
    if (!reserved[i][6]) {
      grid[i][6] = bit;
      reserved[i][6] = 1;
    }
  }

  for (const r of align) {
    for (const c of align) {
      if (reserved[r][c]) continue;
      placeAlignment(grid, reserved, r, c);
    }
  }

  // Reserve format info cells & dark module
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = 1;
      reserved[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) reserved[8][n - 1 - i] = 1;
  for (let i = 0; i < 7; i++) reserved[n - 1 - i][8] = 1;
  grid[n - 8][8] = 1;
  reserved[n - 8][8] = 1;
}

function formatBits(mask) {
  // ECC Level M = 00
  const data = (0b00 << 3) | mask;
  let d = data << 10;
  const gen = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((d >> i) & 1) d ^= gen << (i - 10);
  }
  return ((data << 10) | d) ^ 0b101010000010010;
}

function writeFormat(grid, mask) {
  const n = grid.length;
  const bits = formatBits(mask);
  const bitAt = (i) => (bits >> i) & 1;
  // Top-left horizontal + vertical (LSB at (8,0) / (n-1,8)? Wait: MSB 14 at (8,0) and (n-1,8))
  const tlH = [0, 1, 2, 3, 4, 5, 7, 8];
  for (let idx = 0; idx < tlH.length; idx++) {
    grid[8][tlH[idx]] = bitAt(14 - idx);
  }
  const tlV = [7, 5, 4, 3, 2, 1, 0];
  for (let idx = 0; idx < tlV.length; idx++) {
    grid[tlV[idx]][8] = bitAt(6 - idx);
  }
  for (let i = 0; i < 7; i++) {
    grid[n - 1 - i][8] = bitAt(14 - i);
  }
  for (let i = 0; i < 8; i++) {
    grid[8][n - 8 + i] = bitAt(7 - i);
  }
}

function maskCondition(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function placeData(grid, reserved, codewords, mask) {
  const n = grid.length;
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  const nextBit = () => {
    if (bitIdx >= totalBits) return 0;
    const byte = codewords[bitIdx >> 3];
    const bit = (byte >> (7 - (bitIdx & 7))) & 1;
    bitIdx++;
    return bit;
  };

  let up = true;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < n; step++) {
      const r = up ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (reserved[r][c]) continue;
        const bit = nextBit();
        grid[r][c] = maskCondition(mask, r, c) ? bit ^ 1 : bit;
      }
    }
    up = !up;
  }
}

function penaltyScore(grid) {
  const n = grid.length;
  let score = 0;

  // Rule 1: 5+ consecutive same color in row/col
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (grid[r][c] === grid[r][c - 1]) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (grid[r][c] === grid[r - 1][c]) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 3: finder-like 1:1:3:1:1 patterns
  const p1 = "10111010000";
  const p2 = "00001011101";
  for (let r = 0; r < n; r++) {
    let rowStr = "";
    let colStr = "";
    for (let c = 0; c < n; c++) {
      rowStr += grid[r][c];
      colStr += grid[c][r];
    }
    for (let i = 0; i <= n - 11; i++) {
      const rs = rowStr.slice(i, i + 11);
      const cs = colStr.slice(i, i + 11);
      if (rs === p1 || rs === p2) score += 40;
      if (cs === p1 || cs === p2) score += 40;
    }
  }

  // Rule 4: dark ratio
  let dark = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (grid[r][c] === 1) dark++;
  }
  const pct = (dark * 100) / (n * n);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  score += k * 10;
  return score;
}

/** Generate a QR code 2D boolean matrix (true = dark module). */
export function generateQrMatrix(text) {
  const bytes = encodeBytes(String(text));
  const version = pickVersion(bytes.length);
  const spec = VERSIONS[version];
  const codewords = buildCodewords(bytes, spec);

  let bestGrid = null;
  let bestScore = Infinity;

  for (let mask = 0; mask < 8; mask++) {
    const grid = createMatrix(spec.size);
    const reserved = createMatrix(spec.size).map((row) => row.fill(0));
    reserveFormatAndTiming(grid, reserved, spec.align);
    placeData(grid, reserved, codewords, mask);
    writeFormat(grid, mask);
    const score = penaltyScore(grid);
    if (score < bestScore) {
      bestScore = score;
      bestGrid = grid;
    }
  }

  return bestGrid.map((row) => Array.from(row, (v) => v === 1));
}

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';

// Fastest bulk IBAN (ISO 13616 mod-97) validator.
//
// Single pass over the raw input Buffer: no string allocation, no regex,
// no per-character modulo. Bytes are classified through one precomputed
// table (digit -> 0..9, letter either case -> 10..35, space -> -2,
// anything else -> -1, which also covers every non-ASCII byte).
//
// The mod-97 value is accumulated in small-integer chunks: digits fold
// in two at a time (acc = acc * 100 + pair), letters as acc * 100 + v
// (two decimal digits), and acc is reduced mod 97 only before it would
// leave int32 range, i.e. every few characters instead of every
// character, while never promoting to float64 arithmetic.
// Rotation is handled logically: characters from position 4
// onward fold into acc during the scan, and the first four characters
// (two letters + two check digits, six decimal digits) fold in at the
// end as acc * 10^6 + first4.
//
// As soon as a line is known invalid (bad leading letters, bad check
// digits, illegal character, length over 34) the rest of the line is
// skipped with Buffer.indexOf, a native memchr, instead of a byte loop.

// VAL[b]: -2 space, -1 illegal, 0..9 digit value, 10..35 letter value.
const VAL = new Int16Array(256).fill(-1);
VAL[32] = -2;
for (let d = 0; d < 10; d++) VAL[48 + d] = d;
for (let c = 0; c < 26; c++) {
  VAL[65 + c] = 10 + c;
  VAL[97 + c] = 10 + c;
}
// Uppercase form of a letter byte.
const UP = new Uint8Array(256);
for (let c = 0; c < 26; c++) {
  UP[65 + c] = 65 + c;
  UP[97 + c] = 65 + c;
}

function solve(buf) {
  const n = buf.length;
  let cap = n > 1048576 ? 1048576 : (n > 65536 ? n : 65536); // grows if needed
  let out = Buffer.allocUnsafe(cap);
  let o = 0;
  let i = 0;

  while (i < n) {
    if (o + 11 > cap) {
      const bigger = Buffer.allocUnsafe(cap * 2);
      out.copy(bigger, 0, 0, o);
      out = bigger;
      cap *= 2;
    }

    // First non-space byte: must be an ASCII letter.
    let b = buf[i];
    while (b === 32) {
      i++;
      if (i >= n) break;
      b = buf[i];
    }
    if (i >= n) {
      // Unterminated final line of spaces only.
      out[o++] = 88; out[o++] = 88;
      out[o++] = 32; out[o++] = 73; out[o++] = 78; out[o++] = 86;
      out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68;
      out[o++] = 10;
      break;
    }
    if (b === 10) {
      i++;
      out[o++] = 88; out[o++] = 88; // XX
      out[o++] = 32; out[o++] = 73; out[o++] = 78; out[o++] = 86;
      out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68;
      out[o++] = 10;
      continue;
    }
    const v0 = VAL[b];
    if (v0 < 10) {
      // Not a letter (digit, punctuation, non-ASCII): XX INVALID.
      const nl = buf.indexOf(10, i);
      i = nl < 0 ? n : nl + 1;
      out[o++] = 88; out[o++] = 88;
      out[o++] = 32; out[o++] = 73; out[o++] = 78; out[o++] = 86;
      out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68;
      out[o++] = 10;
      continue;
    }
    const c0 = UP[b];
    i++;

    // Second non-space byte: must be an ASCII letter.
    let v1 = -1;
    let c1 = 88;
    while (i < n) {
      b = buf[i];
      if (b === 32) { i++; continue; }
      if (b === 10) break;
      v1 = VAL[b];
      if (v1 >= 10) c1 = UP[b];
      i++;
      break;
    }
    if (v1 < 10) {
      const nl = buf.indexOf(10, i);
      i = nl < 0 ? n : nl + 1;
      out[o++] = 88; out[o++] = 88;
      out[o++] = 32; out[o++] = 73; out[o++] = 78; out[o++] = 86;
      out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68;
      out[o++] = 10;
      continue;
    }

    out[o++] = c0;
    out[o++] = c1;

    // Positions 2 and 3: check digits.
    let check = -1; // d2 * 10 + d3 once both seen
    let d2 = -1;
    let bad = false;
    while (i < n) {
      b = buf[i];
      if (b === 32) { i++; continue; }
      if (b === 10) { bad = true; break; } // LF left for the skip below
      const v = VAL[b];
      i++;
      if (v < 0 || v > 9) { bad = true; break; }
      if (d2 < 0) { d2 = v; continue; }
      check = d2 * 10 + v;
      break;
    }
    if (check < 0) bad = true;

    let valid = false;
    if (!bad) {
      // Positions 4..: fold into acc; count non-space characters.
      let acc = 0;
      let count = 4;
      let ok = true;
      while (i < n) {
        b = buf[i];
        if (b >= 48 && b <= 57) {
          // Digit fast path, two at a time. acc is reduced mod 97
          // before it can leave int32 range (acc * 100 + 99 < 2^31),
          // so all arithmetic stays in fast small-integer form and
          // the modulo runs only every few characters.
          const b2 = buf[i + 1];
          if (acc > 20000000) acc %= 97;
          if (b2 >= 48 && b2 <= 57) {
            acc = acc * 100 + (b - 48) * 10 + (b2 - 48);
            i += 2;
            count += 2;
          } else {
            acc = acc * 10 + (b - 48);
            i++;
            count++;
          }
          if (count > 34) { ok = false; break; }
          continue;
        }
        if (b === 10) { i++; break; }
        if (b === 32) { i++; continue; }
        const v = VAL[b];
        if (v < 10) { ok = false; break; } // illegal byte (incl. non-ASCII)
        i++;
        count++;
        if (count > 34) { ok = false; break; }
        if (acc > 20000000) acc %= 97;
        acc = acc * 100 + v;
      }
      if (ok && count >= 15) {
        // Fold the rotated first four characters (6 decimal digits).
        const first4 = v0 * 10000 + v1 * 100 + check;
        valid = ((acc % 97) * 1000000 + first4) % 97 === 1;
      } else if (!ok) {
        const nl = buf.indexOf(10, i);
        i = nl < 0 ? n : nl + 1;
      }
    } else {
      const nl = buf.indexOf(10, i);
      i = nl < 0 ? n : nl + 1;
    }

    if (valid) {
      out[o++] = 32; out[o++] = 86; out[o++] = 65; out[o++] = 76;
      out[o++] = 73; out[o++] = 68; out[o++] = 10;
    } else {
      out[o++] = 32; out[o++] = 73; out[o++] = 78; out[o++] = 86;
      out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68;
      out[o++] = 10;
    }
  }

  return out.subarray(0, o);
}

const inputDir = process.env.INPUT_DIR || '/input';
const outputDir = process.env.OUTPUT_DIR || '/output';
mkdirSync(outputDir, { recursive: true });
for (const name of readdirSync(inputDir)) {
  if (!name.endsWith('.in')) continue;
  const result = solve(readFileSync(inputDir + '/' + name));
  writeFileSync(outputDir + '/' + name.slice(0, -3) + '.out', result);
}

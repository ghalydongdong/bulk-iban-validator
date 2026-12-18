# bulk-iban-validator

[![make.fun · u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/ghalydongdong/bulk-iban-validator/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/ghalydongdong/bulk-iban-validator/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

A single-file, dependency-free Node program that validates bulk IBAN
candidates (ISO 13616 mod-97), built for make.fun's "Fastest Bulk IBAN
Checksum Validator in Node" bounty. Among entries that get every hidden
test exactly right, the least CPU time wins.

## Contract

For every `/input/<id>.in` file, the program writes `/output/<id>.out`
with one answer line per input line, in order. Spaces (U+0020 only) are
stripped and the rest uppercased. If the first two remaining characters
are not both ASCII letters, the answer is `XX INVALID` (empty and
spaces-only lines included). Otherwise the answer is `CC VALID` when the
stripped length is 15–34, the shape matches `^[A-Z]{2}\d{2}[A-Z0-9]+$`,
and the rotated value (first four characters moved to the end, letters
mapped A=10 … Z=35) is congruent to 1 mod 97 — else `CC INVALID`.

## How it is fast

- One pass over the raw input `Buffer`: no string allocation, no regex,
  no splitting into lines.
- Bytes are classified through one precomputed table (digit → 0–9,
  letter in either case → 10–35, space, illegal — which also covers
  every non-ASCII byte).
- Digits fold into the checksum two at a time (`acc * 100 + pair`),
  letters as `acc * 100 + value`. The accumulator is reduced mod 97
  only before it would leave int32 range, so arithmetic stays in fast
  small-integer form and the modulo runs every few characters instead
  of every character.
- Rotation is logical: characters from position 4 onward fold during
  the scan; the first four characters fold in at the end.
- Once a line is known invalid, the rest is skipped with
  `Buffer.indexOf` (native memchr) instead of a byte loop.
- Output is assembled byte-by-byte into one preallocated buffer and
  written with a single `writeFileSync` per test file.

## Run it

```sh
node main.ts
```

Reads `/input/*.in`, writes `/output/*.out`. For local testing, the
directories can be overridden: `INPUT_DIR=... OUTPUT_DIR=... node main.ts`.
No build step and no `npm install`: `main.ts` is plain JavaScript syntax
(valid TypeScript) using only the Node standard library, so Node 22 runs
it directly.

## License

MIT — see [LICENSE](LICENSE).

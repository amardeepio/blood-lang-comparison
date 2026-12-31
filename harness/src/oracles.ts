import type { BenchmarkId, TierId } from "@bench/core";

/**
 * Small, independent TypeScript oracles for the four newer kernels. They are
 * deliberately written differently from the native implementations so that
 * "every language agrees" is not the only correctness argument.
 */

const MASK64 = (1n << 64n) - 1n;
const FNV_OFFSET = 14695981039346656037n;
const FNV_PRIME = 1099511628211n;

function fnv(h: bigint, value: bigint): bigint {
  return ((h ^ (value & MASK64)) * FNV_PRIME) & MASK64;
}

function hex(value: bigint): string {
  return `0x${(value & MASK64).toString(16).padStart(16, "0")}`;
}

// ---------------------------------------------------------------- binary trees
export const TREE_DEPTH = 16;
export const TREE_NODE_COUNT = (1n << BigInt(TREE_DEPTH + 1)) - 1n;

function treeRoot(seed: bigint): bigint {
  let value = seed;
  for (let depth = 0; depth < TREE_DEPTH; depth++) {
    value = (value + value + 1n) & MASK64;
  }
  return value;
}

export function oracleBinaryTrees(size: number): string {
  let total = 0n;
  for (let i = 0; i < size; i++) {
    let h = fnv(FNV_OFFSET, treeRoot(BigInt(i + 1)));
    h = fnv(h, TREE_NODE_COUNT);
    total = (total + h) & MASK64;
  }
  return hex(total);
}

// -------------------------------------------------------------------- n-queens
function countFrom(row: number, n: number, cols: number, d1: number, d2: number, mask: number): number {
  if (row === n) return 1;
  let avail = mask & ~(cols | d1 | d2);
  let total = 0;
  while (avail !== 0) {
    const bit = avail & -avail;
    avail -= bit;
    total += countFrom(row + 1, n, cols | bit, ((d1 | bit) << 1) & mask, (d2 | bit) >> 1, mask);
  }
  return total;
}

export function oracleNQueens(n: number): string {
  if (n === 1) return hex(1n);
  if (n < 1 || n > 20) throw new Error("n-queens oracle supports 1..20");
  const mask = (1 << n) - 1;
  let total = 0;
  for (let c1 = 0; c1 < n; c1++) {
    const b1 = 1 << c1;
    const x1 = (b1 << 1) & mask;
    const y1 = b1 >> 1;
    let avail = mask & ~(b1 | x1 | y1);
    while (avail !== 0) {
      const b2 = avail & -avail;
      avail -= b2;
      const cols = b1 | b2;
      const d1 = ((x1 | b2) << 1) & mask;
      const d2 = (y1 | b2) >> 1;
      total += countFrom(2, n, cols, d1, d2, mask);
    }
  }
  return hex(BigInt(total));
}

// ----------------------------------------------------------------- stream triad
export const TRIAD_PASSES = 48;
export const TRIAD_SCALAR = 1.25;

export function oracleStreamTriad(n: number, passes = TRIAD_PASSES): string {
  const a = new Float64Array(n);
  const b = new Float64Array(n);
  const c = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    a[i] = (i % 1000) * 0.125;
    b[i] = ((i * 7) % 1000) * 0.25;
    c[i] = ((i * 13) % 1000) * 0.5;
  }
  for (let cycle = 0; cycle < passes / 3; cycle++) {
    for (let i = 0; i < n; i++) a[i] = b[i] + TRIAD_SCALAR * c[i];
    for (let i = 0; i < n; i++) b[i] = c[i] + TRIAD_SCALAR * a[i];
    for (let i = 0; i < n; i++) c[i] = a[i] + TRIAD_SCALAR * b[i];
  }
  const va = new BigUint64Array(a.buffer);
  const vb = new BigUint64Array(b.buffer);
  const vc = new BigUint64Array(c.buffer);
  let h = FNV_OFFSET;
  for (const v of va) h = fnv(h, v);
  for (const v of vb) h = fnv(h, v);
  for (const v of vc) h = fnv(h, v);
  return hex(h);
}

// ------------------------------------------------------------------ record parse
const RECORD_LEN = 11;
const VALUE_MOD = 10_000_000_000n;

function mix64(x: bigint): bigint {
  let z = (x + 0x9e3779b97f4a7c15n) & MASK64;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return (z ^ (z >> 31n)) & MASK64;
}

export function oracleRecordParse(size: number): string {
  const buf = new Uint8Array(size * RECORD_LEN);
  for (let i = 0; i < size; i++) {
    let value = mix64(BigInt(i) ^ 0x13198a2e03707344n) % VALUE_MOD;
    const base = i * RECORD_LEN;
    for (let j = 9; j >= 0; j--) {
      buf[base + j] = 48 + Number(value % 10n);
      value /= 10n;
    }
    buf[base + 10] = 10;
  }
  let total = 0n;
  for (let i = 0; i < size; i++) {
    const base = i * RECORD_LEN;
    let value = 0n;
    for (let j = 0; j < 10; j++) value = value * 10n + BigInt(buf[base + j] - 48);
    total = (total + value) & MASK64;
  }
  return hex(total);
}

export function oracleChecksum(benchmark: BenchmarkId, size: number, tier: TierId = "native"): string | undefined {
  switch (benchmark) {
    case "binary-trees":
      return oracleBinaryTrees(size);
    case "n-queens":
      return oracleNQueens(size);
    case "stream-triad":
      return oracleStreamTriad(size, tier === "scaled" ? 12 : 48);
    case "record-parse":
      return oracleRecordParse(size);
    default:
      return undefined;
  }
}

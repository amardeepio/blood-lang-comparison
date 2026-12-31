import type { CellResult, RunRecord, Summary } from "./types.ts";

export const BOOTSTRAP_ITERATIONS = 2000;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function median(values: number[]): number {
  if (values.length === 0) throw new Error("median of empty array");
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function quantile(values: number[], q: number): number {
  if (values.length === 0) throw new Error("quantile of empty array");
  const s = [...values].sort((a, b) => a - b);
  if (s.length === 1) return s[0];
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const frac = pos - lo;
  return s[lo] + (s[hi] - s[lo]) * frac;
}

/**
 * Deterministic bootstrap interval for the median. The same seed is used for
 * every cell so rebuilding the dashboard never changes an interval.
 */
export function bootstrapMedianCi(
  values: number[],
  iterations = BOOTSTRAP_ITERATIONS,
  seed = 0x9e3779b9,
): [number, number] {
  if (values.length < 2) return [values[0] ?? 0, values[0] ?? 0];
  const rng = mulberry32(seed);
  const medians: number[] = new Array(iterations);
  for (let it = 0; it < iterations; it++) {
    const draw: number[] = new Array(values.length);
    for (let i = 0; i < values.length; i++) {
      draw[i] = values[Math.floor(rng() * values.length)];
    }
    medians[it] = median(draw);
  }
  return [quantile(medians, 0.025), quantile(medians, 0.975)];
}

export function summarize(values: number[]): Summary {
  if (values.length === 0) throw new Error("cannot summarize empty samples");
  const [ciLowNs, ciHighNs] = bootstrapMedianCi(values);
  return {
    n: values.length,
    medianNs: median(values),
    meanNs: values.reduce((a, b) => a + b, 0) / values.length,
    minNs: Math.min(...values),
    maxNs: Math.max(...values),
    p25Ns: quantile(values, 0.25),
    p75Ns: quantile(values, 0.75),
    ciLowNs,
    ciHighNs,
  };
}

/**
 * Paired bootstrap interval for median(treatment) / median(reference).
 * Samples are paired by round, which is why the CLI interleaves languages
 * within each round.
 */
export function bootstrapRatioCi(
  reference: number[],
  treatment: number[],
  iterations = BOOTSTRAP_ITERATIONS,
  seed = 0x51ed270b,
): [number, number] {
  const n = Math.min(reference.length, treatment.length);
  if (n < 2) {
    const r = median(treatment.slice(0, n)) / median(reference.slice(0, n));
    return [r, r];
  }
  const rng = mulberry32(seed);
  const ratios: number[] = new Array(iterations);
  const a: number[] = new Array(n);
  const b: number[] = new Array(n);
  for (let it = 0; it < iterations; it++) {
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rng() * n);
      a[i] = reference[idx];
      b[i] = treatment[idx];
    }
    ratios[it] = median(b) / median(a);
  }
  return [quantile(ratios, 0.025), quantile(ratios, 0.975)];
}

/**
 * Recomputes summaries, speedups and parity from raw samples. This is called
 * by the CLI report step, so the dashboard never invents a number itself.
 */
export function analyzeRun(run: RunRecord): RunRecord {
  const cells = run.cells.map((cell) => ({ ...cell, samplesNs: [...cell.samplesNs] }));

  for (const cell of cells) {
    if (cell.status === "ok" && cell.samplesNs.length > 0) {
      cell.summary = summarize(cell.samplesNs);
    }
  }

  const buckets = new Map<string, CellResult[]>();
  for (const cell of cells) {
    const key = `${cell.benchmark}:${cell.threads}`;
    const bucket = buckets.get(key) ?? [];
    bucket.push(cell);
    buckets.set(key, bucket);
  }

  for (const bucket of buckets.values()) {
    const ref = bucket.find((c) => c.language === "c" && c.status === "ok");
    for (const cell of bucket) {
      if (cell.status !== "ok" || !cell.summary) continue;
      if (!ref?.summary) {
        delete cell.speedupVsC;
        delete cell.speedupCiVsC;
        continue;
      }
      cell.speedupVsC = ref.summary.medianNs / cell.summary.medianNs;
      cell.speedupCiVsC =
        cell.language === "c"
          ? [1, 1]
          : bootstrapRatioCi(ref.samplesNs, cell.samplesNs);
    }
  }

  for (const benchmark of new Set(cells.map((c) => c.benchmark))) {
    const ok = cells.filter((c) => c.benchmark === benchmark && c.status === "ok");
    if (ok.length === 0) continue;
    const checksums = new Set(ok.map((c) => c.checksum).filter(Boolean));
    const parity = checksums.size === 1 ? "pass" : "fail";
    for (const cell of ok) cell.parity = parity;
  }

  return { ...run, cells };
}

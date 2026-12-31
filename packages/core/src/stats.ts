import type { CellResult, LanguageId, RunRecord, Summary } from "./types.ts";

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
    const key = `${cell.tier ?? "native"}:${cell.benchmark}:${cell.threads}`;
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
      // speedupVsC = C / language, so the paired bootstrap must resample
      // (treatment = C, reference = language) to stay in the same direction.
      cell.speedupCiVsC =
        cell.language === "c"
          ? [1, 1]
          : bootstrapRatioCi(cell.samplesNs, ref.samplesNs);
    }
  }

  const groups = new Set(cells.map((c) => `${c.tier ?? "native"}:${c.benchmark}`));
  for (const group of groups) {
    const ok = cells.filter((c) => `${c.tier ?? "native"}:${c.benchmark}` === group && c.status === "ok");
    if (ok.length === 0) continue;
    const checksums = new Set(ok.map((c) => c.checksum).filter(Boolean));
    const parity = checksums.size === 1 ? "pass" : "fail";
    for (const cell of ok) cell.parity = parity;
  }

  return { ...run, cells };
}

export interface AverageSpeed {
  /** Geometric mean of per-kernel speedups (baseline median ÷ language median). The baseline is always 1. */
  value: number;
  /** Kernels included in this average (both the baseline and the language succeeded). */
  count: number;
  /** Benchmarks present in this receipt for the tier. */
  total: number;
}

function okMedian(
  run: RunRecord,
  benchmark: string,
  language: LanguageId,
  threads: number,
  tier?: string,
): number | undefined {
  const cell = run.cells.find(
    (c) =>
      c.benchmark === benchmark &&
      c.language === language &&
      c.threads === threads &&
      (tier === undefined || c.tier === tier) &&
      c.status === "ok" &&
      c.summary !== undefined,
  );
  return cell?.summary?.medianNs;
}

/**
 * Overall speed score used by the dashboard, README chart and insights.
 * Each kernel contributes baseline_median / language_median; the average is
 * geometric so ratios are weighted equally on a multiplicative scale. Higher
 * is better and the chosen baseline is the 1.00× baseline. Missing or failed
 * cells are excluded per language.
 */
export function averageSpeedVs(
  run: RunRecord,
  language: LanguageId,
  baseline: LanguageId,
  threads: number,
  tier?: string,
): AverageSpeed | undefined {
  const present = [
    ...new Set(run.cells.filter((cell) => tier === undefined || cell.tier === tier).map((cell) => cell.benchmark)),
  ];
  const ratios: number[] = [];
  for (const benchmark of present) {
    const baselineMedian = okMedian(run, benchmark, baseline, threads, tier);
    if (baselineMedian === undefined) continue;
    if (language === baseline) {
      ratios.push(1);
      continue;
    }
    const langMedian = okMedian(run, benchmark, language, threads, tier);
    if (langMedian === undefined) continue;
    ratios.push(baselineMedian / langMedian);
  }
  if (ratios.length === 0) return undefined;
  const value =
    language === baseline
      ? 1
      : Math.exp(ratios.reduce((sum, ratio) => sum + Math.log(ratio), 0) / ratios.length);
  return { value, count: ratios.length, total: present.length };
}

/** Convenience wrapper: overall speed score with C as the 1.00× baseline. */
export function averageSpeedVsC(
  run: RunRecord,
  language: LanguageId,
  threads: number,
  tier?: string,
): AverageSpeed | undefined {
  return averageSpeedVs(run, language, "c", threads, tier);
}

export interface SymmetricRatioScale {
  step: number;
  bound: number;
  ticks: number[];
}

/**
 * A readable diverging scale for values clustered around a 1.00× baseline.
 * Picks a symmetric nice range around 1.00 with ~30% headroom and about four
 * to eight ticks. Presentation only; values are never transformed.
 */
export function symmetricRatioScale(maxDeviation: number): SymmetricRatioScale {
  const target = Math.max(0.02, maxDeviation * 1.3);
  const steps = [0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1];
  const step = steps.find((candidate) => candidate >= target / 3) ?? 1;
  let n = Math.max(1, Math.ceil(target / step));
  // Keep the lower bound non-negative: the axis may reach 0× but never below.
  if (n * step > 1) n = Math.max(1, Math.floor(1 / step));
  const bound = n * step;
  const ticks: number[] = [];
  for (let k = -n; k <= n; k++) ticks.push(Math.round((1 + k * step) * 1e6) / 1e6);
  return { step, bound, ticks };
}

import type {
  AAControl,
  BenchmarkId,
  CellResult,
  LanguageId,
  RunRecord,
  Summary,
} from "@bench/core";
import {
  averageSpeedVs,
  BENCHMARK_INFO,
  BENCHMARK_ORDER,
  formatBenchmarkSize,
  LANGUAGE_INFO,
  LANGUAGE_ORDER,
} from "@bench/core";
import raw from "../data/results.json";

export const run = raw as unknown as RunRecord;
/** The dashboard renders one tier at a time; prefer the scaled tier when present. */
export const activeTier = run.tiers?.includes("scaled")
  ? "scaled"
  : (run.tiers?.[0] ?? ([...new Set(run.cells.map((c) => c.tier).filter(Boolean))][0] as string | undefined));
export function inActiveTier(cell: { tier?: string }): boolean {
  return activeTier === undefined || cell.tier === undefined || cell.tier === activeTier;
}
export const benchmarks = BENCHMARK_ORDER;
export const languages = LANGUAGE_ORDER;
export const modes = ["single", "multi"] as const;
export type Mode = (typeof modes)[number];
export const metrics = ["relative", "time", "throughput"] as const;
export type Metric = (typeof metrics)[number];

export const singleThreads = 1;
export const multiThreads = run.maxThreads;
/** Baseline language for the overall-average score and chart. */
export const averageBaseline: LanguageId = "rust";

export function threadsForMode(mode: Mode): number {
  return mode === "single" ? singleThreads : multiThreads;
}

export function modeLabel(mode: Mode): string {
  return mode === "single" ? "Single core" : "Multi core";
}

export function cellFor(
  benchmark: BenchmarkId,
  language: LanguageId,
  threads: number,
): CellResult | undefined {
  return run.cells.find(
    (cell) =>
      inActiveTier(cell) &&
      cell.benchmark === benchmark &&
      cell.language === language &&
      cell.threads === threads,
  );
}

export function okSummary(cell: CellResult | undefined): Summary | undefined {
  return cell && cell.status === "ok" ? cell.summary : undefined;
}

export function fastestFor(benchmark: BenchmarkId, threads: number): { language: LanguageId; ns: number } | undefined {
  let best: { language: LanguageId; ns: number } | undefined;
  for (const language of languages) {
    const summary = okSummary(cellFor(benchmark, language, threads));
    if (summary && (!best || summary.medianNs < best.ns)) {
      best = { language, ns: summary.medianNs };
    }
  }
  return best;
}

export function modeFastest(benchmark: BenchmarkId, mode: Mode): { language: LanguageId; ns: number } | undefined {
  return fastestFor(benchmark, threadsForMode(mode));
}

export function formatMs(ns: number): string {
  if (!Number.isFinite(ns)) return "—";
  if (ns >= 1_000_000_000) return `${(ns / 1_000_000_000).toFixed(2)} s`;
  if (ns >= 1_000_000) return `${(ns / 1_000_000).toFixed(1)} ms`;
  if (ns >= 1_000) return `${(ns / 1_000).toFixed(1)} µs`;
  return `${ns.toFixed(0)} ns`;
}

export function formatMsRange(lowNs: number, highNs: number): string {
  return `${formatMs(lowNs)} – ${formatMs(highNs)}`;
}

export function formatRatio(ratio: number): string {
  if (!Number.isFinite(ratio)) return "—";
  if (ratio >= 100) return `${ratio.toFixed(0)}×`;
  if (ratio >= 10) return `${ratio.toFixed(1)}×`;
  return `${ratio.toFixed(2)}×`;
}

export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined) return "—";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KiB`;
  return `${bytes} B`;
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value >= 100) return value.toFixed(0);
  if (value >= 10) return value.toFixed(1);
  if (value >= 1) return value.toFixed(2);
  return value.toFixed(3);
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })} · ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" })} UTC`;
}

export function formatDuration(ms: number): string {
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

export interface Throughput {
  value: number;
  unit: string;
  shortUnit: string;
}

/** Benchmark work completed per second, derived from median nanoseconds. */
export function throughputFor(benchmark: BenchmarkId, ns: number, size: number): Throughput {
  switch (benchmark) {
    case "matmul":
      return { value: (2 * size ** 3) / ns, unit: "GFLOP/s", shortUnit: "GFLOP/s" };
    case "mandelbrot":
      return { value: (size * size * 1000) / ns, unit: "Mpx/s", shortUnit: "Mpx/s" };
    case "prime-factor":
      return { value: (size * 1_000_000) / ns, unit: "k numbers/s", shortUnit: "k num/s" };
    case "nbody":
      return { value: (size * 1_000_000_000) / ns, unit: "systems/s", shortUnit: "sys/s" };
    case "merge-sort":
      return { value: (size * 1000) / ns, unit: "Mkeys/s", shortUnit: "Mkeys/s" };
    case "binary-trees":
      return { value: (size * 1_000_000_000) / ns, unit: "trees/s", shortUnit: "trees/s" };
    case "n-queens":
      return { value: 1_000_000_000 / ns, unit: "boards/s", shortUnit: "boards/s" };
    case "stream-triad":
      return { value: (size * 48) / ns, unit: "G updates/s", shortUnit: "G upd/s" };
    case "record-parse":
      return { value: (size * 1000) / ns, unit: "Mrecords/s", shortUnit: "Mrec/s" };
  }
}

export function niceCeil(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const fraction = value / 10 ** exponent;
  const nice = fraction <= 1 ? 1 : fraction <= 1.5 ? 1.5 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 3 ? 3 : fraction <= 4 ? 4 : fraction <= 5 ? 5 : fraction <= 6 ? 6 : fraction <= 8 ? 8 : 10;
  return nice * 10 ** exponent;
}

export function relativeDomain(maxRatio: number): number {
  const steps = [2, 3, 5, 10, 20, 30, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 50000, 100000];
  for (const step of steps) {
    if (step >= maxRatio) return step;
  }
  return 10 ** Math.ceil(Math.log10(maxRatio));
}

export function relativeTicks(domain: number): number[] {
  return [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 50000, 100000].filter(
    (tick) => tick <= domain,
  );
}

export interface ScalingPoint {
  threads: number;
  ns: number;
  speedup: number;
  efficiency: number;
}

export function scalingSeries(benchmark: BenchmarkId, language: LanguageId): ScalingPoint[] {
  const sorted = [...run.threads].sort((a, b) => a - b);
  const base = okSummary(cellFor(benchmark, language, sorted[0]));
  if (!base) return [];
  const points: ScalingPoint[] = [];
  for (const threads of sorted) {
    const summary = okSummary(cellFor(benchmark, language, threads));
    if (!summary) continue;
    const speedup = base.medianNs / summary.medianNs;
    points.push({ threads, ns: summary.medianNs, speedup, efficiency: speedup / threads });
  }
  return points;
}

export function multiSpeedup(benchmark: BenchmarkId, language: LanguageId): number | undefined {
  const single = okSummary(cellFor(benchmark, language, singleThreads));
  const multi = okSummary(cellFor(benchmark, language, multiThreads));
  if (!single || !multi || singleThreads === multiThreads) return undefined;
  return single.medianNs / multi.medianNs;
}

export function geomeanVsBaseline(language: LanguageId, threads: number): { value: number; count: number; total: number } | undefined {
  return averageSpeedVs(run, language, averageBaseline, threads, activeTier);
}

export function winsAt(threads: number): Record<LanguageId, number> {
  const wins = Object.fromEntries(languages.map((l) => [l, 0])) as Record<LanguageId, number>;
  for (const benchmark of benchmarks) {
    const fastest = fastestFor(benchmark, threads);
    if (fastest) wins[fastest.language] += 1;
  }
  return wins;
}

export function paritySummary(): { pass: number; fail: number; failedCells: number; totalOk: number } {
  let pass = 0;
  let fail = 0;
  for (const benchmark of benchmarks) {
    const cells = run.cells.filter((c) => inActiveTier(c) && c.benchmark === benchmark && c.status === "ok");
    if (cells.length === 0) continue;
    if (cells.every((c) => c.parity === "pass")) pass += 1;
    else fail += 1;
  }
  return {
    pass,
    fail,
    failedCells: run.cells.filter((c) => inActiveTier(c) && c.status === "failed").length,
    totalOk: run.cells.filter((c) => inActiveTier(c) && c.status === "ok").length,
  };
}

export function cellVerdict(cell: CellResult): "baseline" | "faster" | "slower" | "noise" | "failed" {
  if (cell.status !== "ok") return "failed";
  if (cell.language === "c") return "baseline";
  const ci = cell.speedupCiVsC;
  if (!ci) return "noise";
  if (ci[0] > 1) return "faster";
  if (ci[1] < 1) return "slower";
  return "noise";
}

export function verdictLabel(verdict: ReturnType<typeof cellVerdict>): string {
  switch (verdict) {
    case "baseline":
      return "baseline";
    case "faster":
      return "faster than C";
    case "slower":
      return "slower than C";
    case "noise":
      return "within noise";
    case "failed":
      return "failed";
  }
}

export function insights(): string[] {
  const out: string[] = [];
  const multiRows = languages
    .filter((l) => l !== averageBaseline)
    .map((l) => ({ language: l, geo: geomeanVsBaseline(l, multiThreads) }))
    .filter((x) => x.geo !== undefined) as { language: LanguageId; geo: { value: number; count: number } }[];
  if (multiRows.length > 0) {
    const leader = [...multiRows].sort((a, b) => b.geo.value - a.geo.value)[0];
    const rest = multiRows
      .filter((x) => x.language !== leader.language)
      .map((x) => `${LANGUAGE_INFO[x.language].name} ${formatRatio(x.geo.value)}`)
      .join(", ");
    out.push(
      `${LANGUAGE_INFO[leader.language].name} leads the ${multiThreads}-worker geometric mean at ${formatRatio(leader.geo.value)} ${LANGUAGE_INFO[averageBaseline].name}${rest ? ` (${rest})` : ""}.`,
    );
  }

  let bestGain: { benchmark: BenchmarkId; language: LanguageId; speedup: number } | undefined;
  for (const benchmark of benchmarks) {
    for (const language of languages) {
      const speedup = multiSpeedup(benchmark, language);
      if (speedup !== undefined && (!bestGain || speedup > bestGain.speedup)) {
        bestGain = { benchmark, language, speedup };
      }
    }
  }
  if (bestGain) {
    out.push(
      `The largest single-to-multi speedup is ${formatRatio(bestGain.speedup)} for ${LANGUAGE_INFO[bestGain.language].name} on ${BENCHMARK_INFO[bestGain.benchmark].name.toLowerCase()}.`,
    );
  }

  const parity = paritySummary();
  if (parity.fail === 0 && parity.failedCells === 0) {
    out.push(
      `All ${parity.totalOk} measured cells passed the checksum gate: one bit-identical result per benchmark across languages and thread counts.`,
    );
  } else if (parity.fail === 0) {
    out.push(
      `${parity.totalOk} cells passed the checksum gate; ${parity.failedCells} cell(s) failed and are excluded from the comparison.`,
    );
  }
  return out;
}

export function geoLeader(mode: Mode): { language: LanguageId; value: number } | undefined {
  const threads = threadsForMode(mode);
  const rows = languages
    .map((language) => ({ language, geo: geomeanVsBaseline(language, threads) }))
    .filter((r) => r.geo !== undefined) as { language: LanguageId; geo: { value: number; count: number } }[];
  if (rows.length === 0) return undefined;
  rows.sort((a, b) => b.geo.value - a.geo.value);
  return { language: rows[0].language, value: rows[0].geo.value };
}

export function aaNoise(aa: AAControl): { deviationPct: number; halfWidthPct: number } {
  return {
    deviationPct: Math.abs(aa.ratioBOverA - 1) * 100,
    halfWidthPct: ((aa.ratioCi[1] - aa.ratioCi[0]) / 2) * 100,
  };
}

export { BENCHMARK_INFO, LANGUAGE_INFO, LANGUAGE_ORDER, formatBenchmarkSize };

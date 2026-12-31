export type LanguageId = "c" | "cpp" | "rust" | "blood" | "go" | "python" | "typescript";
export type TierId = "native" | "scaled";

export type BenchmarkId =
  | "matmul"
  | "mandelbrot"
  | "prime-factor"
  | "nbody"
  | "merge-sort"
  | "binary-trees"
  | "n-queens"
  | "stream-triad"
  | "record-parse";

export const LANGUAGES: LanguageId[] = ["c", "cpp", "rust", "blood", "go", "python", "typescript"];
export const BENCHMARK_IDS: BenchmarkId[] = [
  "matmul",
  "mandelbrot",
  "prime-factor",
  "nbody",
  "merge-sort",
  "binary-trees",
  "n-queens",
  "stream-triad",
  "record-parse",
];

export interface LanguageInfo {
  id: LanguageId;
  name: string;
  short: string;
  color: string;
  blurb: string;
}

export interface BenchmarkInfo {
  id: BenchmarkId;
  name: string;
  index: string;
  category: "compute" | "floating point" | "integer" | "memory" | "allocation" | "control flow" | "parsing";
  tagline: string;
  description: string;
  /** Short plain-English label for what this kernel stresses. */
  measures: string;
  /** Friendly explanation of what a result on this kernel tells you. */
  plain: string;
  workload: string;
  sizeParam: string;
  algorithm: string;
  parallelStrategy: string;
  correctness: string;
  unit: string;
}

export interface Summary {
  n: number;
  medianNs: number;
  meanNs: number;
  minNs: number;
  maxNs: number;
  p25Ns: number;
  p75Ns: number;
  ciLowNs: number;
  ciHighNs: number;
}

export interface BuildInfo {
  benchmark: BenchmarkId;
  language: LanguageId;
  status: "ok" | "failed";
  command: string[];
  compileMs?: number;
  binaryBytes?: number;
  error?: string;
}

export interface CellResult {
  tier?: TierId;
  benchmark: BenchmarkId;
  language: LanguageId;
  threads: number;
  size: number;
  status: "ok" | "failed";
  error?: string;
  checksum?: string;
  samplesNs: number[];
  summary?: Summary;
  rssBytes?: number;
  /** C median divided by this language's median for the same benchmark and thread count. */
  speedupVsC?: number;
  /** 95% bootstrap interval for speedupVsC. Values <= 1 mean no clear win over C. */
  speedupCiVsC?: [number, number];
  parity: "pass" | "fail" | "unverified";
}

export interface AAControl {
  tier?: TierId;
  benchmark: BenchmarkId;
  threads: number;
  aSamplesNs: number[];
  bSamplesNs: number[];
  ratioBOverA: number;
  ratioCi: [number, number];
}

export interface HostInfo {
  cpu: string;
  arch: string;
  logicalCores: number;
  performanceCores?: number;
  efficiencyCores?: number;
  memoryBytes?: number;
  os: string;
  kernel: string;
  machine: string;
}

export interface ToolchainInfo {
  version: string;
  note?: string;
}

export interface RunRecord {
  schemaVersion: 1;
  runId: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  quick: boolean;
  bunVersion: string;
  tiers?: TierId[];
  samplesRequested: number;
  warmup: number;
  threads: number[];
  maxThreads: number;
  host: HostInfo;
  toolchains: Record<LanguageId, ToolchainInfo>;
  commandPolicy: Record<LanguageId, string>;
  builds: BuildInfo[];
  cells: CellResult[];
  aaControls: AAControl[];
  notes: string[];
  loadBefore?: number[];
  loadAfter?: number[];
}

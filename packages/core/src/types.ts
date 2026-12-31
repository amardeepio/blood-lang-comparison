export type LanguageId = "c" | "cpp" | "rust" | "blood";

export type BenchmarkId =
  | "matmul"
  | "mandelbrot"
  | "prime-factor"
  | "nbody"
  | "merge-sort";

export const LANGUAGES: LanguageId[] = ["c", "cpp", "rust", "blood"];
export const BENCHMARK_IDS: BenchmarkId[] = [
  "matmul",
  "mandelbrot",
  "prime-factor",
  "nbody",
  "merge-sort",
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
  tagline: string;
  description: string;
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
  samplesRequested: number;
  warmup: number;
  threads: number[];
  maxThreads: number;
  host: HostInfo;
  toolchains: Record<LanguageId, ToolchainInfo>;
  commandPolicy: {
    c: string;
    cpp: string;
    rust: string;
    blood: string;
  };
  builds: BuildInfo[];
  cells: CellResult[];
  aaControls: AAControl[];
  notes: string[];
  loadBefore?: number[];
  loadAfter?: number[];
}

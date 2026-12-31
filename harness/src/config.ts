import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { BenchmarkId, LanguageId, TierId } from "@bench/core";
import { BENCHMARK_ORDER, LANGUAGES, NATIVE_LANGUAGES, SCALED_LANGUAGES } from "@bench/core";

export const ROOT = resolve(import.meta.dir, "../..");
export const BUILD_DIR = join(ROOT, "build", "bin");
export const RESULTS_DIR = join(ROOT, "results");
export const RAW_DIR = join(RESULTS_DIR, "raw");
export const DASHBOARD_DATA = join(ROOT, "apps", "dashboard", "src", "data", "results.json");
export const DASHBOARD_PUBLIC_RUNS = join(ROOT, "apps", "dashboard", "public", "runs");

export const BLOOD_ENTRY: Record<BenchmarkId, string> = {
  matmul: "bench_matmul.main",
  mandelbrot: "bench_mandelbrot.main",
  "prime-factor": "bench_prime_factor.main",
  nbody: "bench_nbody.main",
  "merge-sort": "bench_merge_sort.main",
  "binary-trees": "bench_binary_trees.main",
  "n-queens": "bench_n_queens.main",
  "stream-triad": "bench_stream_triad.main",
  "record-parse": "bench_record_parse.main",
};

/** Native-tier full-size workloads (C, C++, Rust, Blood, Go). */
export const NATIVE_SIZES: Record<BenchmarkId, number> = {
  matmul: 1024,
  mandelbrot: 768,
  "prime-factor": 16384,
  nbody: 32,
  "merge-sort": 4_194_304,
  "binary-trees": 160,
  "n-queens": 15,
  "stream-triad": 24_000_000,
  "record-parse": 24_000_000,
};

/** Scaled seven-language workloads, calibrated for CPython single-thread time. */
export const SCALED_SIZES: Record<BenchmarkId, number> = {
  matmul: 192,
  mandelbrot: 192,
  "prime-factor": 256,
  nbody: 4,
  "merge-sort": 65_536,
  "binary-trees": 4,
  "n-queens": 13,
  "stream-triad": 500_000,
  "record-parse": 250_000,
};

export const NATIVE_CHECK_SIZES: Record<BenchmarkId, number> = {
  matmul: 64,
  mandelbrot: 48,
  "prime-factor": 48,
  nbody: 1,
  "merge-sort": 1024,
  "binary-trees": 2,
  "n-queens": 8,
  "stream-triad": 100_003,
  "record-parse": 10_000,
};

export const SCALED_CHECK_SIZES: Record<BenchmarkId, number> = {
  matmul: 64,
  mandelbrot: 48,
  "prime-factor": 48,
  nbody: 1,
  "merge-sort": 1024,
  "binary-trees": 2,
  "n-queens": 8,
  "stream-triad": 30_001,
  "record-parse": 10_000,
};

export const QUICK_SIZES: Record<BenchmarkId, number> = {
  matmul: 128,
  mandelbrot: 128,
  "prime-factor": 128,
  nbody: 2,
  "merge-sort": 32_768,
  "binary-trees": 2,
  "n-queens": 10,
  "stream-triad": 100_000,
  "record-parse": 50_000,
};

export const TIER_LANGUAGES: Record<TierId, LanguageId[]> = {
  native: NATIVE_LANGUAGES,
  scaled: SCALED_LANGUAGES,
};

export const TIER_SIZES: Record<TierId, Record<BenchmarkId, number>> = {
  native: NATIVE_SIZES,
  scaled: SCALED_SIZES,
};

export const TIER_CHECK_SIZES: Record<TierId, Record<BenchmarkId, number>> = {
  native: NATIVE_CHECK_SIZES,
  scaled: SCALED_CHECK_SIZES,
};

export const DEFAULT_SAMPLES = 15;
export const QUICK_SAMPLES = 3;
export const WARMUP = 1;
export const DEFAULT_MAX_LOAD = 1.5;
export const SUBPROCESS_TIMEOUT_MS = 900_000;
export const BOOTSTRAP_ITERATIONS = 2000;

export function threadsForCores(cores: number): number[] {
  const base = [1, 2, 4, 8, cores].filter((n) => n <= cores && n >= 1);
  return [...new Set(base)].sort((a, b) => a - b);
}

export function bloodPath(): string {
  return join(homedir(), ".blood", "bin");
}

export function languageEnv(language: LanguageId, threads?: number, tier?: TierId): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") env[key] = value;
  }
  env.PATH = `${bloodPath()}:/opt/homebrew/bin:${env.PATH ?? "/usr/bin:/bin"}`;
  env.BLOOD_CPU = "native";
  env.LANG = "C";
  env.LC_ALL = "C";
  env.PYTHONDONTWRITEBYTECODE = "1";
  env.CGO_ENABLED = "0";
  if (language === "blood" && threads !== undefined) env.BLOOD_THREADS = String(threads);
  return env;
}

export function cCommand(bench: BenchmarkId, output: string): string[] {
  return ["clang", "-O3", "-std=c17", "-mcpu=native", "-ffp-contract=off", "-pthread", "-Wall", "-Wextra", "-o", output, join(ROOT, "benchmarks", bench, "c", "main.c")];
}
export function cppCommand(bench: BenchmarkId, output: string): string[] {
  return ["clang++", "-O3", "-std=c++20", "-mcpu=native", "-ffp-contract=off", "-pthread", "-Wall", "-Wextra", "-o", output, join(ROOT, "benchmarks", bench, "cpp", "main.cpp")];
}
export function rustCommand(bench: BenchmarkId, output: string): string[] {
  return ["rustc", "--edition", "2021", "-C", "opt-level=3", "-C", "target-cpu=native", "-C", "codegen-units=1", "-o", output, join(ROOT, "benchmarks", bench, "rust", "main.rs")];
}
export function goCommand(bench: BenchmarkId, output: string): string[] {
  return ["go", "build", "-trimpath", "-o", output, join(ROOT, "benchmarks", bench, "go", "main.go")];
}
export function sourcePath(bench: BenchmarkId, language: LanguageId): string {
  switch (language) {
    case "python":
      return join(ROOT, "benchmarks", bench, "python", "main.py");
    case "typescript":
      return join(ROOT, "benchmarks", bench, "typescript", "main.ts");
    default:
      throw new Error(`no interpreted source for ${language}`);
  }
}
export function bloodCommand(bench: BenchmarkId, output: string): string[] {
  return [join(bloodPath(), "blood"), "build", "--release", "--opt", "3", "--lto", "thin", BLOOD_ENTRY[bench], "-o", output];
}
export function bloodCwd(bench: BenchmarkId): string {
  return join(ROOT, "benchmarks", bench, "blood");
}
export function binaryPath(bench: BenchmarkId, language: LanguageId): string {
  return join(BUILD_DIR, `${bench}-${language}`);
}
export function buildCommand(bench: BenchmarkId, language: LanguageId): string[] {
  const out = binaryPath(bench, language);
  switch (language) {
    case "c": return cCommand(bench, out);
    case "cpp": return cppCommand(bench, out);
    case "rust": return rustCommand(bench, out);
    case "blood": return bloodCommand(bench, out);
    case "go": return goCommand(bench, out);
    case "python": return ["python3", "-B", "-c", "import ast,sys; ast.parse(open(sys.argv[1]).read())", sourcePath(bench, "python")];
    case "typescript": return ["bun", "-e", "0"];
  }
}

export const COMMAND_POLICY = {
  c: "clang -O3 -std=c17 -mcpu=native -ffp-contract=off -pthread -Wall -Wextra",
  cpp: "clang++ -O3 -std=c++20 -mcpu=native -ffp-contract=off -pthread -Wall -Wextra",
  rust: "rustc --edition 2021 -C opt-level=3 -C target-cpu=native -C codegen-units=1",
  blood: "BLOOD_CPU=native blood build --release --opt 3 --lto thin <entry> -o <bin>; runtime BLOOD_THREADS=<threads>",
  go: "CGO_ENABLED=0 go build -trimpath -o <bin> main.go",
  python: "python3 -B main.py (CPython 3.12, stdlib only; multiprocessing fork pool for >1 worker)",
  typescript: "bun build main.ts --target=bun -> build/bin/<bench>-typescript.js; executed by Bun 1.5 (JavaScriptCore JIT)",
} as const;

export function parseBenchmarks(value?: string): BenchmarkId[] {
  if (!value) return [...BENCHMARK_ORDER];
  const ids = value.split(",").map((s) => s.trim()).filter(Boolean) as BenchmarkId[];
  for (const id of ids) if (!BENCHMARK_ORDER.includes(id)) throw new Error(`Unknown benchmark: ${id}`);
  return ids;
}
export function parseLanguages(value?: string): LanguageId[] {
  if (!value) return [...LANGUAGES];
  const ids = value.split(",").map((s) => s.trim()).filter(Boolean) as LanguageId[];
  for (const id of ids) if (!LANGUAGES.includes(id)) throw new Error(`Unknown language: ${id}`);
  return ids;
}
export function parseTiers(value?: string): TierId[] {
  if (!value || value === "all" || value === "both") return ["native", "scaled"];
  const ids = value.split(",").map((s) => s.trim()).filter(Boolean) as TierId[];
  for (const id of ids) if (id !== "native" && id !== "scaled") throw new Error(`Unknown tier: ${id}`);
  return [...new Set(ids)];
}
export function parseThreads(value: string | undefined, cores: number): number[] {
  if (!value) return threadsForCores(cores);
  const nums = value.split(",").map((s) => Number.parseInt(s.trim(), 10)).filter((n) => Number.isFinite(n) && n >= 1);
  if (nums.length === 0) throw new Error("--threads needs at least one positive integer");
  return [...new Set(nums)].sort((a, b) => a - b);
}

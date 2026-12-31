import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { BenchmarkId, LanguageId } from "@bench/core";
import { BENCHMARK_ORDER, LANGUAGES } from "@bench/core";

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
};

export const RUN_SIZES: Record<BenchmarkId, number> = {
  matmul: 1024,
  mandelbrot: 768,
  "prime-factor": 16384,
  nbody: 32,
  "merge-sort": 4_194_304,
};

export const QUICK_SIZES: Record<BenchmarkId, number> = {
  matmul: 384,
  mandelbrot: 320,
  "prime-factor": 1024,
  nbody: 4,
  "merge-sort": 262_144,
};

export const CHECK_SIZES: Record<BenchmarkId, number> = {
  matmul: 64,
  mandelbrot: 48,
  "prime-factor": 48,
  nbody: 1,
  "merge-sort": 1024,
};

export const N_BODY_STEPS = 1_000_000;
export const DEFAULT_SAMPLES = 15;
export const QUICK_SAMPLES = 3;
export const WARMUP = 1;
export const DEFAULT_MAX_LOAD = 1.5;
export const SUBPROCESS_TIMEOUT_MS = 240_000;
export const BOOTSTRAP_ITERATIONS = 2000;

export function threadsForCores(cores: number): number[] {
  const base = [1, 2, 4, 8, cores].filter((n) => n <= cores && n >= 1);
  return [...new Set(base)].sort((a, b) => a - b);
}

export function bloodPath(): string {
  return join(homedir(), ".blood", "bin");
}

export function languageEnv(language: LanguageId, threads?: number): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") env[key] = value;
  }
  env.PATH = `${bloodPath()}:${env.PATH ?? "/usr/bin:/bin"}`;
  env.BLOOD_CPU = "native";
  env.LANG = "C";
  env.LC_ALL = "C";
  if (language === "blood" && threads !== undefined) env.BLOOD_THREADS = String(threads);
  return env;
}

export function cCommand(bench: BenchmarkId, output: string): string[] {
  return [
    "clang",
    "-O3",
    "-std=c17",
    "-mcpu=native",
    "-ffp-contract=off",
    "-pthread",
    "-Wall",
    "-Wextra",
    "-o",
    output,
    join(ROOT, "benchmarks", bench, "c", "main.c"),
  ];
}

export function cppCommand(bench: BenchmarkId, output: string): string[] {
  return [
    "clang++",
    "-O3",
    "-std=c++20",
    "-mcpu=native",
    "-ffp-contract=off",
    "-pthread",
    "-Wall",
    "-Wextra",
    "-o",
    output,
    join(ROOT, "benchmarks", bench, "cpp", "main.cpp"),
  ];
}

export function rustCommand(bench: BenchmarkId, output: string): string[] {
  return [
    "rustc",
    "--edition",
    "2021",
    "-C",
    "opt-level=3",
    "-C",
    "target-cpu=native",
    "-C",
    "codegen-units=1",
    "-o",
    output,
    join(ROOT, "benchmarks", bench, "rust", "main.rs"),
  ];
}

export function bloodCommand(bench: BenchmarkId, output: string): string[] {
  return [
    join(bloodPath(), "blood"),
    "build",
    "--release",
    "--opt",
    "3",
    "--lto",
    "thin",
    BLOOD_ENTRY[bench],
    "-o",
    output,
  ];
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
    case "c":
      return cCommand(bench, out);
    case "cpp":
      return cppCommand(bench, out);
    case "rust":
      return rustCommand(bench, out);
    case "blood":
      return bloodCommand(bench, out);
  }
}

export const COMMAND_POLICY = {
  c: "clang -O3 -std=c17 -mcpu=native -ffp-contract=off -pthread -Wall -Wextra",
  cpp: "clang++ -O3 -std=c++20 -mcpu=native -ffp-contract=off -pthread -Wall -Wextra",
  rust: "rustc --edition 2021 -C opt-level=3 -C target-cpu=native -C codegen-units=1",
  blood:
    "BLOOD_CPU=native blood build --release --opt 3 --lto thin <entry> -o <bin>; runtime BLOOD_THREADS=<threads>",
} as const;

export function parseBenchmarks(value?: string): BenchmarkId[] {
  if (!value) return [...BENCHMARK_ORDER];
  const ids = value.split(",").map((s) => s.trim()).filter(Boolean) as BenchmarkId[];
  for (const id of ids) {
    if (!BENCHMARK_ORDER.includes(id)) throw new Error(`Unknown benchmark: ${id}`);
  }
  return ids;
}

export function parseLanguages(value?: string): LanguageId[] {
  if (!value) return [...LANGUAGES];
  const ids = value.split(",").map((s) => s.trim()).filter(Boolean) as LanguageId[];
  for (const id of ids) {
    if (!LANGUAGES.includes(id)) throw new Error(`Unknown language: ${id}`);
  }
  return ids;
}

export function parseThreads(value: string | undefined, cores: number): number[] {
  if (!value) return threadsForCores(cores);
  const nums = value
    .split(",")
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n >= 1);
  if (nums.length === 0) throw new Error("--threads needs at least one positive integer");
  return [...new Set(nums)].sort((a, b) => a - b);
}

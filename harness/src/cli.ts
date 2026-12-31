#!/usr/bin/env bun
import { availableParallelism } from "node:os";
import type { BenchmarkId, LanguageId, RunRecord } from "@bench/core";
import { BENCHMARK_INFO, formatBenchmarkSize } from "@bench/core";
import { buildAll } from "./build.ts";
import { generateReadmeCharts } from "./charts.ts";
import {
  DEFAULT_MAX_LOAD,
  DEFAULT_SAMPLES,
  parseBenchmarks,
  parseLanguages,
  parseThreads,
  QUICK_SAMPLES,
  QUICK_SIZES,
  RUN_SIZES,
  threadsForCores,
} from "./config.ts";
import { reportLatest } from "./report.ts";
import { defaultThreads, executeRun, runCheck, waitForQuiet } from "./run.ts";
import { currentLoad } from "./system.ts";

const USAGE = `Usage: bun run bench -- <command> [options]

Commands:
  run       Build, verify, measure and publish a benchmark run (default)
  build     Compile all benchmark binaries only
  check     Fast cross-language correctness check on small inputs
  report    Rebuild results/latest.json + dashboard data from the latest raw receipt
  charts    Regenerate the README SVG charts (.github/assets/charts/) from the latest receipt
  list      Show benchmarks, sizes, host cores and toolchain policy

Run options:
  --quick                 Small inputs, fewer samples, 1 + all cores; for smoke tests only
  --bench <a,b>           Benchmarks: matmul, mandelbrot, prime-factor, nbody, merge-sort
  --langs <a,b>           Languages: c, cpp, rust, blood
  --threads <1,2,4,8,10>  Thread counts to measure (default: 1,2,4,8,<all cores>)
  --samples <n>           Timed samples per benchmark × thread count × language (default ${DEFAULT_SAMPLES})
  --allow-busy            Do not wait for/abort on a high load average
  --max-load <n>          Load-average limit used before a full run (default ${DEFAULT_MAX_LOAD})
  --no-wait               Skip the quiet-machine wait; still records load
  -h, --help              This help
`;

interface Parsed {
  command: string;
  flags: Map<string, string | true>;
}

function parseArgs(argv: string[]): Parsed {
  const [maybeCommand, ...rest] = argv;
  const command = maybeCommand && !maybeCommand.startsWith("-") ? maybeCommand : "run";
  const args = maybeCommand && !maybeCommand.startsWith("-") ? rest : argv;
  const flags = new Map<string, string | true>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) throw new Error(`Unexpected argument: ${arg}`);
    const key = arg.slice(2);
    const next = args[i + 1];
    if (!next || next.startsWith("--")) flags.set(key, true);
    else {
      flags.set(key, next);
      i++;
    }
  }
  return { command, flags };
}

function stringFlag(flags: Map<string, string | true>, name: string): string | undefined {
  const value = flags.get(name);
  if (value === undefined) return undefined;
  if (value === true) throw new Error(`--${name} needs a value`);
  return value;
}

function boolFlag(flags: Map<string, string | true>, name: string): boolean {
  return flags.has(name);
}

function fmtMs(ns: number): string {
  if (ns >= 1_000_000_000) return `${(ns / 1_000_000_000).toFixed(2)}s`;
  if (ns >= 1_000_000) return `${(ns / 1_000_000).toFixed(1)}ms`;
  return `${(ns / 1_000).toFixed(1)}µs`;
}

function printRunSummary(run: RunRecord): void {
  console.log(`\nRun ${run.runId} finished in ${(run.durationMs / 1000).toFixed(1)}s`);
  console.log(`Host: ${run.host.cpu}, ${run.host.logicalCores} logical cores, ${run.host.os}`);
  if (run.loadBefore?.length) {
    console.log(`Load before: ${run.loadBefore.map((v) => v.toFixed(2)).join(" / ")}`);
  }
  for (const note of run.notes) console.log(`Note: ${note}`);
  for (const bench of [...new Set(run.cells.map((c) => c.benchmark))]) {
    console.log(`\n${BENCHMARK_INFO[bench].name} (${formatBenchmarkSize(bench, run.cells.find((c) => c.benchmark === bench)?.size ?? 0)})`);
    for (const threads of run.threads) {
      const parts: string[] = [];
      for (const lang of ["c", "cpp", "rust", "blood"] as const) {
        const cell = run.cells.find((c) => c.benchmark === bench && c.threads === threads && c.language === lang);
        if (!cell) continue;
        if (cell.status === "ok" && cell.summary) {
          const ratio = cell.speedupVsC && lang !== "c" ? ` (${cell.speedupVsC.toFixed(2)}× C)` : "";
          parts.push(`${lang}=${fmtMs(cell.summary.medianNs)}${ratio}`);
        } else {
          parts.push(`${lang}=FAILED`);
        }
      }
      console.log(`  t=${String(threads).padStart(2)}: ${parts.join("  ")}`);
    }
  }
  if (run.aaControls.length > 0) {
    console.log("\nA/A controls (C repeated, B/A median ratio; 1.00 = no detectable drift):");
    for (const aa of run.aaControls) {
      console.log(
        `  ${aa.benchmark.padEnd(13)} ratio=${aa.ratioBOverA.toFixed(3)} CI=[${aa.ratioCi[0].toFixed(3)}, ${aa.ratioCi[1].toFixed(3)}]`,
      );
    }
  }
  console.log("\nRaw receipt: results/raw/" + run.runId + ".json");
  console.log("Dashboard data written to apps/dashboard/src/data/results.json\n");
}

async function commandRun(flags: Map<string, string | true>): Promise<number> {
  const cores = availableParallelism();
  const quick = boolFlag(flags, "quick");
  const benchmarks = parseBenchmarks(stringFlag(flags, "bench"));
  const languages = parseLanguages(stringFlag(flags, "langs"));
  const threadsValue = stringFlag(flags, "threads");
  const threads = threadsValue
    ? parseThreads(threadsValue, cores)
    : quick
      ? [...new Set([1, cores])].sort((a, b) => a - b)
      : defaultThreads(cores);
  const samplesValue = stringFlag(flags, "samples");
  const samples = samplesValue ? Number.parseInt(samplesValue, 10) : quick ? QUICK_SAMPLES : DEFAULT_SAMPLES;
  if (!Number.isFinite(samples) || samples < 1) throw new Error("--samples must be a positive integer");
  const maxLoadValue = stringFlag(flags, "max-load");
  const maxLoad = maxLoadValue ? Number.parseFloat(maxLoadValue) : DEFAULT_MAX_LOAD;
  const allowBusy = boolFlag(flags, "allow-busy");
  const sizes = quick ? QUICK_SIZES : RUN_SIZES;

  if (threads.length === 0 || threads.some((t) => t < 1)) throw new Error("No valid thread counts");
  if (quick && samples > 10) throw new Error("Quick mode is limited to 10 samples; use a full run for more");

  console.log(`Toolchains: Bun ${Bun.version}`);
  console.log(`Building ${benchmarks.length} benchmark(s) × ${languages.length} language(s)...`);
  const buildStart = performance.now();
  const builds = await buildAll({ benchmarks, languages });
  console.log(`Builds finished in ${((performance.now() - buildStart) / 1000).toFixed(1)}s`);
  const failedBuilds = builds.filter((b) => b.status !== "ok");
  if (failedBuilds.length === builds.length) {
    console.error("Every build failed; nothing to run.");
    return 1;
  }
  if (failedBuilds.length > 0) {
    console.error(`${failedBuilds.length} build(s) failed; their cells will be recorded as failed.`);
  }

  if (!quick && !allowBusy && !boolFlag(flags, "no-wait")) {
    const load = await waitForQuiet(maxLoad, 120_000);
    if (load.length > 0 && load[0] > maxLoad) {
      console.error(
        `Machine is still busy (load1=${load[0].toFixed(2)} > ${maxLoad.toFixed(2)}). ` +
          "Wait for background work to finish, or rerun with --no-wait / --allow-busy (the load will be recorded).",
      );
      return 2;
    }
  }

  try {
    const run = await executeRun(
      { benchmarks, languages, threads, samples, quick, allowBusy, maxLoad, sizes },
      builds,
    );
    printRunSummary(run);
    return 0;
  } catch (error) {
    console.error(`Run failed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

async function commandBuild(flags: Map<string, string | true>): Promise<number> {
  const benchmarks = parseBenchmarks(stringFlag(flags, "bench"));
  const languages = parseLanguages(stringFlag(flags, "langs"));
  console.log(`Building ${benchmarks.length} benchmark(s) × ${languages.length} language(s)...`);
  const builds = await buildAll({ benchmarks, languages });
  const failed = builds.filter((b) => b.status !== "ok");
  if (failed.length > 0) {
    console.error(`${failed.length} build(s) failed.`);
    return 1;
  }
  console.log(`All ${builds.length} builds succeeded.`);
  return 0;
}

async function commandCheck(flags: Map<string, string | true>): Promise<number> {
  const cores = availableParallelism();
  const benchmarks = parseBenchmarks(stringFlag(flags, "bench"));
  const languages = parseLanguages(stringFlag(flags, "langs"));
  const maxThreadsValue = stringFlag(flags, "threads");
  const maxThreads = maxThreadsValue
    ? Math.max(...parseThreads(maxThreadsValue, cores))
    : cores;
  const ok = await runCheck({ benchmarks, languages, maxThreads });
  return ok ? 0 : 1;
}

async function commandReport(): Promise<number> {
  try {
    const run = await reportLatest();
    console.log(`Reports rebuilt from raw receipt ${run.runId}.`);
    console.log("Wrote results/latest.json and apps/dashboard/src/data/results.json");
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function commandCharts(): Promise<number> {
  try {
    const { scoreboard, scaling, readmeUpdated, run } = await generateReadmeCharts();
    console.log(
      `README charts regenerated from ${run.quick ? "quick" : "full"} receipt ${run.runId} (${run.maxThreads} workers, ${run.samplesRequested} samples).`,
    );
    console.log(`  ${scoreboard}`);
    console.log(`  ${scaling}`);
    if (readmeUpdated) console.log("  README.md Results section updated");
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function commandList(): Promise<number> {
  const cores = availableParallelism();
  console.log(`Bun ${Bun.version} · ${cores} logical cores\n`);
  console.log("Benchmarks (full-run sizes):");
  for (const [id, size] of Object.entries(RUN_SIZES)) {
    const info = BENCHMARK_INFO[id as BenchmarkId];
    console.log(`  ${id.padEnd(13)} ${String(size).padStart(9)}  ${info.name} — ${info.tagline}`);
  }
  console.log(`\nThread sweep: ${threadsForCores(cores).join(", ")}`);
  console.log(`Samples: ${DEFAULT_SAMPLES} after ${1} warm-up invocation (each invocation has warmup=1, sample=1)`);
  console.log(`Quick sizes: ${Object.entries(QUICK_SIZES).map(([k, v]) => `${k}=${v}`).join(", ")}`);
  console.log(`Current load: ${currentLoad().map((v) => v.toFixed(2)).join(" / ")}`);
  return 0;
}

async function main(): Promise<number> {
  const parsed = parseArgs(process.argv.slice(2));
  if (boolFlag(parsed.flags, "help") || parsed.command === "help") {
    console.log(USAGE);
    return 0;
  }
  switch (parsed.command) {
    case "run":
      return commandRun(parsed.flags);
    case "build":
      return commandBuild(parsed.flags);
    case "check":
      return commandCheck(parsed.flags);
    case "report":
      return commandReport();
    case "charts":
      return commandCharts();
    case "list":
      return commandList();
    default:
      console.error(`Unknown command: ${parsed.command}\n\n${USAGE}`);
      return 1;
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exitCode = 1;
  });

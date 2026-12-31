import { availableParallelism } from "node:os";
import type { AAControl, BenchmarkId, BuildInfo, CellResult, LanguageId, RunRecord, TierId } from "@bench/core";
import { bootstrapRatioCi, median, mulberry32 } from "@bench/core";
import {
  binaryPath, COMMAND_POLICY, QUICK_SIZES, languageEnv,
  TIER_CHECK_SIZES, TIER_LANGUAGES, TIER_SIZES, WARMUP,
} from "./config.ts";
import { buildAll } from "./build.ts";
import { oracleChecksum } from "./oracles.ts";
import { execCapture, parseBinaryOutput, tail } from "./proc.ts";
import { publishRun } from "./report.ts";
import { collectHost, collectToolchains, currentLoad } from "./system.ts";

export interface RunOptions {
  benchmarks: BenchmarkId[];
  languages: LanguageId[];
  threads: number[];
  samples: number;
  tiers: TierId[];
  quick: boolean;
  allowBusy: boolean;
  maxLoad: number;
}

export function defaultThreads(cores = availableParallelism()): number[] { return [...new Set([1, 2, 4, 8, cores].filter((n) => n <= cores && n >= 1))].sort((a, b) => a - b); }

function seedFor(...parts: (string | number)[]): number {
  let h = 2166136261 >>> 0;
  for (const part of parts) {
    for (const ch of String(part)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  }
  return h >>> 0;
}

function shuffled<T>(items: T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function waitForQuiet(maxLoad: number, timeoutMs = 120_000): Promise<number[]> {
  return (async () => {
    const started = performance.now();
    let load = currentLoad();
    while (load.length > 0 && load[0] > maxLoad) {
      if (performance.now() - started > timeoutMs) break;
      console.log(`waiting for a quieter machine: load1=${load[0].toFixed(2)} (limit ${maxLoad.toFixed(2)})`);
      await Bun.sleep(5_000);
      load = currentLoad();
    }
    return load;
  })();
}

export interface Invocation {
  tier: TierId;
  benchmark: BenchmarkId;
  language: LanguageId;
  threads: number;
  size: number;
  warmup: number;
  samples: number;
}

function tierVariant(tier: TierId): string {
  return tier === "scaled" ? "1" : "0";
}

async function invoke(inv: Invocation): Promise<{ checksum: string; samplesNs: number[] }> {
  const binary = binaryPath(inv.benchmark, inv.language);
  const argv = [binary, String(inv.threads), String(inv.size), String(inv.warmup), String(inv.samples), tierVariant(inv.tier)];
  const result = await execCapture(argv, { env: languageEnv(inv.language, inv.threads, inv.tier), timeoutMs: 900_000 });
  if (result.exitCode !== 0) {
    throw new Error(`exit ${result.exitCode}${result.timedOut ? " (timeout)" : ""}: ${tail(result.stderr || result.stdout)}`);
  }
  const parsed = parseBinaryOutput(result.stdout);
  if (parsed.threads !== inv.threads) throw new Error(`binary reported threads=${parsed.threads}, expected ${inv.threads}`);
  if (parsed.size !== inv.size) throw new Error(`binary reported size=${parsed.size}, expected ${inv.size}`);
  if (parsed.samplesNs.length !== inv.samples) throw new Error(`binary returned ${parsed.samplesNs.length} samples, expected ${inv.samples}`);
  return { checksum: parsed.checksum, samplesNs: parsed.samplesNs };
}

async function measureRss(inv: Invocation): Promise<number | undefined> {
  const binary = binaryPath(inv.benchmark, inv.language);
  const program = [binary, String(inv.threads), String(inv.size), "0", "1", tierVariant(inv.tier)];
  const isMac = process.platform === "darwin";
  const argv = isMac ? ["/usr/bin/time", "-l", ...program] : ["/usr/bin/time", "-v", ...program];
  const result = await execCapture(argv, { env: languageEnv(inv.language, inv.threads, inv.tier), timeoutMs: 900_000 });
  if (result.exitCode !== 0) return undefined;
  if (isMac) {
    const match = result.stderr.match(/(\d+)\s+maximum resident set size/);
    return match ? Number.parseInt(match[1], 10) : undefined;
  }
  const match = result.stderr.match(/Maximum resident set size \(kbytes\):\s*(\d+)/);
  return match ? Number.parseInt(match[1], 10) * 1024 : undefined;
}

function sizesFor(tier: TierId, quick: boolean): Record<BenchmarkId, number> {
  return quick ? QUICK_SIZES : TIER_SIZES[tier];
}

export async function executeRun(options: RunOptions, allBuilds: BuildInfo[]): Promise<RunRecord> {
  const host = await collectHost();
  const toolchains = await collectToolchains();
  const startedAt = new Date().toISOString();
  const startedPerf = performance.now();
  const runId = startedAt.replace(/[:.]/g, "-");
  const maxThreads = Math.max(...options.threads);
  const notes: string[] = [];
  const tiers = options.tiers;
  if (options.quick) notes.push("Quick mode: smaller inputs and fewer samples. Do not compare these numbers with a full run.");
  if (maxThreads !== host.logicalCores) notes.push(`Headline multi-core count is ${maxThreads} threads; this host reports ${host.logicalCores} logical cores.`);

  const neededLangs = new Set<LanguageId>();
  for (const tier of tiers) for (const lang of options.languages) if (TIER_LANGUAGES[tier].includes(lang)) neededLangs.add(lang);
  const builds = allBuilds.filter((b) => options.benchmarks.includes(b.benchmark) && neededLangs.has(b.language));
  const buildByKey = new Map(builds.map((b) => [`${b.benchmark}:${b.language}`, b]));

  const cells: CellResult[] = [];
  for (const tier of tiers) {
    const sizes = sizesFor(tier, options.quick);
    for (const bench of options.benchmarks) {
      for (const threads of options.threads) {
        for (const language of options.languages) {
          if (!TIER_LANGUAGES[tier].includes(language)) continue;
          const build = buildByKey.get(`${bench}:${language}`);
          const base: CellResult = { tier, benchmark: bench, language, threads, size: sizes[bench], status: "ok", samplesNs: [], parity: "unverified" };
          if (!build || build.status !== "ok") { base.status = "failed"; base.error = build?.error ?? "build was not attempted"; }
          cells.push(base);
        }
      }
    }
  }

  const loadBefore = currentLoad();
  console.log(`\nRun ${runId}: tiers ${tiers.join("+")}, ${options.benchmarks.length} benchmarks × ${options.threads.length} thread counts, ${options.samples} samples, warmup ${WARMUP}`);
  for (let round = 0; round < options.samples; round++) {
    for (const tier of tiers) {
      for (const bench of options.benchmarks) {
        for (const threads of options.threads) {
          const bucket = cells.filter((c) => c.tier === tier && c.benchmark === bench && c.threads === threads && c.status === "ok");
          const rng = mulberry32(seedFor("round", tier, round, bench, threads));
          for (const cell of shuffled(bucket, rng)) {
            try {
              const out = await invoke({ tier, benchmark: bench, language: cell.language, threads, size: cell.size, warmup: WARMUP, samples: 1 });
              if (cell.checksum && cell.checksum !== out.checksum) throw new Error(`checksum changed between rounds (${cell.checksum} -> ${out.checksum})`);
              cell.checksum = out.checksum;
              cell.samplesNs.push(out.samplesNs[0]);
            } catch (error) {
              cell.status = "failed"; cell.error = errorText(error); cell.samplesNs = []; delete cell.checksum;
            }
          }
        }
        if (!options.quick || round === options.samples - 1) console.log(`  ${tier}/${bench}: round ${round + 1}/${options.samples}`);
      }
    }
  }

  const aaControls: AAControl[] = [];
  const aaRounds = Math.max(10, options.samples);
  for (const tier of tiers) {
    for (const bench of options.benchmarks) {
      const cell = cells.find((c) => c.tier === tier && c.benchmark === bench && c.threads === maxThreads && c.language === "c");
      if (!cell || cell.status !== "ok") continue;
      const aSamples: number[] = []; const bSamples: number[] = [];
      let failed = false; let controlChecksum: string | undefined;
      for (let round = 0; round < aaRounds && !failed; round++) {
        const order: ("A" | "B")[] = round % 2 === 0 ? ["A", "B"] : ["B", "A"];
        for (const label of order) {
          try {
            const out = await invoke({ tier, benchmark: bench, language: "c", threads: maxThreads, size: cell.size, warmup: WARMUP, samples: 1 });
            if (controlChecksum && controlChecksum !== out.checksum) failed = true;
            controlChecksum = out.checksum;
            (label === "A" ? aSamples : bSamples).push(out.samplesNs[0]);
          } catch (error) { failed = true; notes.push(`A/A control failed for ${tier}/${bench}: ${errorText(error)}`); }
        }
      }
      if (!failed && aSamples.length >= 2 && bSamples.length >= 2) {
        aaControls.push({ tier, benchmark: bench, threads: maxThreads, aSamplesNs: aSamples, bSamplesNs: bSamples, ratioBOverA: median(bSamples) / median(aSamples), ratioCi: bootstrapRatioCi(aSamples, bSamples) });
      }
    }
  }
  if (aaControls.length > 0) console.log(`  A/A controls: ${aaControls.length}`);

  for (const cell of cells) {
    if (cell.status !== "ok" || (cell.threads !== 1 && cell.threads !== maxThreads)) continue;
    const rss = await measureRss({ tier: cell.tier!, benchmark: cell.benchmark, language: cell.language, threads: cell.threads, size: cell.size, warmup: 0, samples: 1 });
    if (rss !== undefined) cell.rssBytes = rss;
  }

  const loadAfter = currentLoad();
  if (loadBefore.length > 0 && loadBefore[0] > options.maxLoad) notes.push(`Machine load at capture start was ${loadBefore[0].toFixed(2)} (configured limit ${options.maxLoad.toFixed(2)}).`);
  const failedCells = cells.filter((c) => c.status === "failed");
  if (failedCells.length > 0) notes.push(`${failedCells.length} cell(s) failed; see cells with status "failed".`);

  const run: RunRecord = {
    schemaVersion: 1, runId, startedAt, finishedAt: new Date().toISOString(), durationMs: performance.now() - startedPerf,
    quick: options.quick, bunVersion: Bun.version, tiers, samplesRequested: options.samples, warmup: WARMUP,
    threads: options.threads, maxThreads, host, toolchains, commandPolicy: { ...COMMAND_POLICY }, builds, cells, aaControls, notes, loadBefore, loadAfter,
  };
  return publishRun(run, { writeRaw: true });
}

export interface CheckOptions {
  benchmarks: BenchmarkId[];
  languages: LanguageId[];
  tiers: TierId[];
  maxThreads: number;
}

export async function runCheck(options: CheckOptions): Promise<boolean> {
  const neededLangs = new Set<LanguageId>();
  for (const tier of options.tiers) for (const lang of options.languages) if (TIER_LANGUAGES[tier].includes(lang)) neededLangs.add(lang);
  const builds = await buildAll({ benchmarks: options.benchmarks, languages: [...neededLangs], quiet: true });
  const buildByKey = new Map(builds.map((b) => [`${b.benchmark}:${b.language}`, b]));
  let allOk = true;
  console.log("\nCorrectness check: small tier inputs, all eligible languages, 1 and max workers\n");
  for (const tier of options.tiers) {
    for (const bench of options.benchmarks) {
      const checksums = new Map<string, string[]>();
      const failures: string[] = [];
      const size = TIER_CHECK_SIZES[tier][bench];
      for (const language of options.languages) {
        if (!TIER_LANGUAGES[tier].includes(language)) continue;
        const build = buildByKey.get(`${bench}:${language}`);
        if (!build || build.status !== "ok") { failures.push(`${language}: build failed — ${build?.error ?? "not attempted"}`); continue; }
        for (const threads of [...new Set([1, options.maxThreads])]) {
          try {
            const out = await invoke({ tier, benchmark: bench, language, threads, size, warmup: 0, samples: 1 });
            const label = `${language}/t${threads}`;
            checksums.set(out.checksum, [...(checksums.get(out.checksum) ?? []), label]);
          } catch (error) { failures.push(`${language}/t${threads}: ${errorText(error)}`); }
        }
      }
      const distinct = [...checksums.keys()];
      const expected = oracleChecksum(bench, size, tier);
      const oracleOk = expected === undefined || (distinct.length === 1 && distinct[0] === expected);
      if (failures.length > 0 || distinct.length !== 1 || !oracleOk) {
        allOk = false;
        console.log(`  FAIL ${tier}/${bench}`);
        for (const failure of failures) console.log(`       ${failure}`);
        for (const [checksum, labels] of checksums) console.log(`       ${checksum}: ${labels.join(", ")}`);
        if (!oracleOk) console.log(`       oracle expected ${expected}, got ${distinct.join(", ") || "nothing"}`);
      } else {
        console.log(`  PASS ${(tier + "/" + bench).padEnd(22)} ${distinct[0]}  (${checksums.get(distinct[0])!.length} cells agree${expected ? " · oracle ok" : ""})`);
      }
    }
  }
  console.log(allOk ? "\nAll checks passed.\n" : "\nChecks failed.\n");
  return allOk;
}

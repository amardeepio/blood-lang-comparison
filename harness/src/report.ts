import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { RunRecord } from "@bench/core";
import { analyzeRun } from "@bench/core";
import {
  DASHBOARD_DATA,
  DASHBOARD_PUBLIC_RUNS,
  RAW_DIR,
  RESULTS_DIR,
} from "./config.ts";

export async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export function parityErrors(run: RunRecord): string[] {
  const errors: string[] = [];
  for (const benchmark of new Set(run.cells.map((c) => `${c.tier ?? "native"}:${c.benchmark}`))) {
    const ok = run.cells.filter((c) => `${c.tier ?? "native"}:${c.benchmark}` === benchmark && c.status === "ok");
    if (ok.length === 0) continue;
    const checksums = new Map<string, string[]>();
    for (const cell of ok) {
      const key = cell.checksum ?? "missing";
      const label = `${cell.language}/t${cell.threads}`;
      checksums.set(key, [...(checksums.get(key) ?? []), label]);
    }
    if (checksums.size !== 1) {
      const detail = [...checksums.entries()]
        .map(([checksum, labels]) => `${checksum}: ${labels.join(", ")}`)
        .join(" | ");
      errors.push(`${benchmark}: checksum mismatch across cells — ${detail}`);
    }
  }
  return errors;
}

export interface PublishOptions {
  writeRaw?: boolean;
}

/**
 * The only path by which dashboard data is written. It takes a CLI-produced
 * RunRecord, recomputes summaries and parity, refuses mismatched checksums,
 * and writes the normalized result for Astro to bake in.
 */
export async function publishRun(run: RunRecord, options: PublishOptions = {}): Promise<RunRecord> {
  const analyzed = analyzeRun(run);
  const errors = parityErrors(analyzed);
  if (errors.length > 0) {
    throw new Error(`Parity gate failed:\n${errors.join("\n")}`);
  }
  await mkdir(RAW_DIR, { recursive: true });
  await mkdir(DASHBOARD_PUBLIC_RUNS, { recursive: true });
  if (options.writeRaw !== false) {
    await writeJson(`${RAW_DIR}/${analyzed.runId}.json`, analyzed);
  }
  await writeJson(`${RESULTS_DIR}/latest.json`, analyzed);
  await writeJson(DASHBOARD_DATA, analyzed);
  await writeJson(`${DASHBOARD_PUBLIC_RUNS}/${analyzed.runId}.json`, analyzed);
  return analyzed;
}

export async function reportLatest(): Promise<RunRecord> {
  const latestPath = `${RESULTS_DIR}/latest.json`;
  let latest: RunRecord;
  try {
    latest = JSON.parse(await readFile(latestPath, "utf8")) as RunRecord;
  } catch {
    throw new Error("No results/latest.json found. Run `bun run bench` first.");
  }
  const rawPath = `${RAW_DIR}/${latest.runId}.json`;
  const record = JSON.parse(await readFile(rawPath, "utf8")) as RunRecord;
  return publishRun(record, { writeRaw: false });
}

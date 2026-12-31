import { describe, expect, test } from "bun:test";
import type { CellResult, LanguageId, RunRecord } from "@bench/core";
import { averageSpeedVs, averageSpeedVsC } from "@bench/core";

function cell(
  benchmark: CellResult["benchmark"],
  language: LanguageId,
  threads: number,
  medianNs: number | null,
): CellResult {
  const ok = medianNs !== null;
  return {
    benchmark,
    language,
    threads,
    size: 1,
    status: ok ? "ok" : "failed",
    samplesNs: ok ? [medianNs] : [],
    ...(ok
      ? {
          summary: {
            n: 1,
            medianNs,
            meanNs: medianNs,
            minNs: medianNs,
            maxNs: medianNs,
            p25Ns: medianNs,
            p75Ns: medianNs,
            ciLowNs: medianNs,
            ciHighNs: medianNs,
          },
          checksum: "0x0000000000000001",
        }
      : { error: "boom" }),
    parity: ok ? "pass" : "unverified",
  };
}

function fixture(cells: CellResult[]): RunRecord {
  return {
    schemaVersion: 1,
    runId: "fixture",
    startedAt: new Date(0).toISOString(),
    finishedAt: new Date(0).toISOString(),
    durationMs: 1,
    quick: false,
    bunVersion: "1.5.0",
    samplesRequested: 1,
    warmup: 1,
    threads: [1],
    maxThreads: 1,
    host: { cpu: "test", arch: "arm64", logicalCores: 1, os: "test", kernel: "test", machine: "arm64" },
    toolchains: {
      c: { version: "c" },
      cpp: { version: "cpp" },
      rust: { version: "rust" },
      blood: { version: "blood" },
      go: { version: "go" },
      python: { version: "python" },
      typescript: { version: "typescript" },
    },
    commandPolicy: { c: "", cpp: "", rust: "", blood: "", go: "", python: "", typescript: "" },
    builds: [],
    cells,
    aaControls: [],
    notes: [],
  };
}

describe("overall average speed vs C", () => {
  test("geometric mean is higher-is-faster and C is always 1.00", () => {
    const run = fixture([
      cell("matmul", "c", 1, 100),
      cell("matmul", "rust", 1, 50),
      cell("nbody", "c", 1, 100),
      cell("nbody", "rust", 1, 200),
    ]);
    const c = averageSpeedVsC(run, "c", 1)!;
    const rust = averageSpeedVsC(run, "rust", 1)!;
    expect(c).toEqual({ value: 1, count: 2, total: 2 });
    // 2x faster on matmul, 2x slower on nbody => geometric mean exactly 1.
    expect(rust.value).toBeCloseTo(1, 12);
    expect(rust.count).toBe(2);
    expect(rust.total).toBe(2);
  });

  test("failed cells are excluded and the included count is reported", () => {
    const run = fixture([
      cell("matmul", "c", 1, 100),
      cell("matmul", "rust", 1, 50),
      cell("nbody", "c", 1, 100),
      cell("nbody", "rust", 1, null),
      cell("n-queens", "c", 1, 100),
      cell("n-queens", "rust", 1, 25),
    ]);
    const rust = averageSpeedVsC(run, "rust", 1)!;
    expect(rust.count).toBe(2);
    expect(rust.total).toBe(3);
    // Ratios 2 and 4 => geometric mean 2.828...
    expect(rust.value).toBeCloseTo(Math.sqrt(8), 12);
  });

  test("benchmarks where C failed are excluded for every language", () => {
    const run = fixture([
      cell("matmul", "c", 1, 100),
      cell("matmul", "cpp", 1, 80),
      cell("matmul", "rust", 1, 50),
      cell("nbody", "c", 1, null),
      cell("nbody", "cpp", 1, 10),
      cell("nbody", "rust", 1, 20),
    ]);
    const rust = averageSpeedVsC(run, "rust", 1)!;
    expect(rust.value).toBeCloseTo(2, 12);
    expect(rust.count).toBe(1);
    expect(rust.total).toBe(2);
    expect(averageSpeedVsC(run, "blood", 1)).toBeUndefined();
  });

  test("returns undefined when there is no successful C baseline", () => {
    const run = fixture([cell("matmul", "c", 1, null), cell("matmul", "rust", 1, 10)]);
    expect(averageSpeedVsC(run, "c", 1)).toBeUndefined();
    expect(averageSpeedVsC(run, "rust", 1)).toBeUndefined();
  });
});

describe("overall average speed vs arbitrary baseline", () => {
  test("geometric mean uses Rust as the 1.00× baseline", () => {
    const run = fixture([
      cell("matmul", "rust", 1, 100),
      cell("matmul", "c", 1, 50),
      cell("matmul", "cpp", 1, 200),
      cell("nbody", "rust", 1, 100),
      cell("nbody", "c", 1, 100),
      cell("nbody", "cpp", 1, 50),
    ]);
    expect(averageSpeedVs(run, "rust", "rust", 1)).toEqual({ value: 1, count: 2, total: 2 });
    // C is 2x faster on matmul and 1x on nbody => sqrt(2).
    expect(averageSpeedVs(run, "c", "rust", 1)!.value).toBeCloseTo(Math.SQRT2, 12);
    // C++ is 0.5x on matmul and 2x on nbody => 1.
    expect(averageSpeedVs(run, "cpp", "rust", 1)!.value).toBeCloseTo(1, 12);
  });

  test("kernels without a successful Rust baseline are excluded", () => {
    const run = fixture([
      cell("matmul", "rust", 1, 100),
      cell("matmul", "c", 1, 50),
      cell("nbody", "rust", 1, null),
      cell("nbody", "c", 1, 10),
    ]);
    const c = averageSpeedVs(run, "c", "rust", 1)!;
    expect(c.value).toBeCloseTo(2, 12);
    expect(c.count).toBe(1);
    expect(c.total).toBe(2);
  });

  test("a language with no successful cells returns undefined against Rust", () => {
    const run = fixture([
      cell("matmul", "rust", 1, 100),
      cell("matmul", "c", 1, 50),
      cell("matmul", "blood", 1, null),
    ]);
    expect(averageSpeedVs(run, "blood", "rust", 1)).toBeUndefined();
  });
});

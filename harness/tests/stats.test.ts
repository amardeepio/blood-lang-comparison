import { describe, expect, test } from "bun:test";
import type { RunRecord } from "@bench/core";
import { analyzeRun, bootstrapRatioCi, median, summarize } from "@bench/core";
import { normalizeChecksum, parseBinaryOutput } from "../src/proc.ts";
import { parityErrors } from "../src/report.ts";

describe("statistics", () => {
  test("median handles odd and even sample counts", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  test("summarize returns ordered interval and quartiles", () => {
    const s = summarize([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect(s.n).toBe(10);
    expect(s.medianNs).toBe(14.5);
    expect(s.ciLowNs).toBeLessThanOrEqual(s.medianNs);
    expect(s.ciHighNs).toBeGreaterThanOrEqual(s.medianNs);
    expect(s.p25Ns).toBeLessThanOrEqual(s.medianNs);
    expect(s.p75Ns).toBeGreaterThanOrEqual(s.medianNs);
  });

  test("paired ratio is deterministic and brackets the point estimate", () => {
    const a = [100, 101, 99, 100, 102, 98, 100, 101];
    const b = [50, 51, 49, 50, 52, 48, 50, 51];
    const ci1 = bootstrapRatioCi(a, b);
    const ci2 = bootstrapRatioCi(a, b);
    expect(ci1).toEqual(ci2);
    expect(ci1[0]).toBeLessThanOrEqual(0.5);
    expect(ci1[1]).toBeGreaterThanOrEqual(0.5);
  });
});

describe("binary output parsing", () => {
  test("normalizes hex and decimal checksums to the same u64 hex", () => {
    expect(normalizeChecksum("0x5d468d3916641cb1")).toBe("0x5d468d3916641cb1");
    expect(normalizeChecksum("6721214770225355953")).toBe("0x5d468d3916641cb1");
    expect(normalizeChecksum("0x0")).toBe("0x0000000000000000");
  });

  test("rejects checksums outside u64", () => {
    expect(() => normalizeChecksum("18446744073709551616")).toThrow(/u64/);
    expect(() => normalizeChecksum("nope")).toThrow(/Unparseable/);
  });

  test("parses the last JSON line and validates sample shape", () => {
    const parsed = parseBinaryOutput(
      'noise\n{"checksum":"42","samples_ns":[1000],"threads":1,"size":64}\n',
    );
    expect(parsed.checksum).toBe("0x000000000000002a");
    expect(parsed.samplesNs).toEqual([1000]);
    expect(() => parseBinaryOutput('{"checksum":"1","samples_ns":[],"threads":1,"size":2}')).toThrow();
    expect(() => parseBinaryOutput("not json")).toThrow();
  });
});

describe("run analysis", () => {
  test("computes speedups vs C and enforces one checksum per benchmark", () => {
    const base = {
      schemaVersion: 1 as const,
      runId: "test",
      startedAt: new Date(0).toISOString(),
      finishedAt: new Date(1).toISOString(),
      durationMs: 1,
      quick: false,
      bunVersion: "1.5.0",
      samplesRequested: 2,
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
      cells: [],
      aaControls: [],
      notes: [],
    } satisfies RunRecord;

    const cell = (language: "c" | "rust", samplesNs: number[], checksum = "0x1") => ({
      benchmark: "matmul" as const,
      language,
      threads: 1,
      size: 8,
      status: "ok" as const,
      checksum,
      samplesNs,
      parity: "unverified" as const,
    });

    const run: RunRecord = {
      ...base,
      cells: [cell("c", [100, 102]), cell("rust", [50, 51])],
    };
    const analyzed = analyzeRun(run);
    const c = analyzed.cells.find((x) => x.language === "c")!;
    const rust = analyzed.cells.find((x) => x.language === "rust")!;
    expect(c.speedupVsC).toBe(1);
    expect(rust.speedupVsC).toBeGreaterThan(1.9);
    expect(rust.speedupCiVsC).toBeDefined();
    expect(rust.speedupCiVsC![0]).toBeLessThanOrEqual(rust.speedupVsC!);
    expect(rust.speedupCiVsC![1]).toBeGreaterThanOrEqual(rust.speedupVsC!);
    expect(rust.speedupCiVsC![0]).toBeGreaterThan(1);
    expect(c.parity).toBe("pass");
    expect(parityErrors(analyzed)).toEqual([]);

    const bad = analyzeRun({
      ...base,
      cells: [cell("c", [100, 102], "0x1"), cell("rust", [50, 51], "0x2")],
    });
    expect(parityErrors(bad).length).toBe(1);
    expect(bad.cells[0].parity).toBe("fail");
  });

  test("slower language has speedup and CI below 1 and an inverted bug would be caught", () => {
    const base = {
      schemaVersion: 1 as const, runId: "test", startedAt: new Date(0).toISOString(), finishedAt: new Date(1).toISOString(),
      durationMs: 1, quick: false, bunVersion: "1.5.0", samplesRequested: 2, warmup: 1, threads: [1], maxThreads: 1,
      host: { cpu: "test", arch: "arm64", logicalCores: 1, os: "test", kernel: "test", machine: "arm64" },
      toolchains: { c: { version: "c" }, cpp: { version: "cpp" }, rust: { version: "rust" }, blood: { version: "blood" }, go: { version: "go" }, python: { version: "python" }, typescript: { version: "typescript" } },
      commandPolicy: { c: "", cpp: "", rust: "", blood: "", go: "", python: "", typescript: "" }, builds: [], cells: [], aaControls: [], notes: [],
    } satisfies RunRecord;
    const mk = (language: "c" | "go", samplesNs: number[]) => ({
      benchmark: "matmul" as const, language, threads: 1, size: 8, status: "ok" as const, checksum: "0x1", samplesNs, parity: "unverified" as const,
    });
    const run = analyzeRun({ ...base, cells: [mk("c", [100, 102, 101, 99]), mk("go", [150, 153, 151, 149])] });
    const go = run.cells.find((x) => x.language === "go")!;
    expect(go.speedupVsC!).toBeLessThan(1);
    expect(go.speedupCiVsC![1]).toBeLessThan(1);
    expect(go.speedupCiVsC![0]).toBeLessThanOrEqual(go.speedupVsC!);
    expect(go.speedupCiVsC![1]).toBeGreaterThanOrEqual(go.speedupVsC!);
  });
});

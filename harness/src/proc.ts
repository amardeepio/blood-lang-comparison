import { SUBPROCESS_TIMEOUT_MS } from "./config.ts";

export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  elapsedMs: number;
  timedOut: boolean;
}

export async function execCapture(
  argv: string[],
  opts: { cwd?: string; env?: Record<string, string>; timeoutMs?: number } = {},
): Promise<ExecResult> {
  const timeoutMs = opts.timeoutMs ?? SUBPROCESS_TIMEOUT_MS;
  const t0 = performance.now();
  let timedOut = false;
  try {
    const proc = Bun.spawn(argv, {
      cwd: opts.cwd,
      env: opts.env,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: timeoutMs,
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout as ReadableStream<Uint8Array>).text(),
      new Response(proc.stderr as ReadableStream<Uint8Array>).text(),
      proc.exited,
    ]);
    if (exitCode === 143 || exitCode === 137) timedOut = true;
    return { exitCode, stdout, stderr, elapsedMs: performance.now() - t0, timedOut };
  } catch (error) {
    return {
      exitCode: 127,
      stdout: "",
      stderr: error instanceof Error ? error.message : String(error),
      elapsedMs: performance.now() - t0,
      timedOut,
    };
  }
}

export function normalizeChecksum(raw: string): string {
  const text = raw.trim();
  let value: bigint;
  if (/^0x[0-9a-f]+$/i.test(text)) value = BigInt(text);
  else if (/^\d+$/.test(text)) value = BigInt(text);
  else throw new Error(`Unparseable checksum: ${JSON.stringify(raw)}`);
  if (value < 0n || value > 0xffffffffffffffffn) {
    throw new Error(`Checksum outside u64 range: ${raw}`);
  }
  return `0x${value.toString(16).padStart(16, "0")}`;
}

export interface BinaryOutput {
  checksum: string;
  samplesNs: number[];
  threads: number;
  size: number;
}

export function parseBinaryOutput(stdout: string): BinaryOutput {
  const lines = stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const jsonLine = [...lines].reverse().find((line) => line.startsWith("{"));
  if (!jsonLine) throw new Error(`No JSON line on stdout: ${JSON.stringify(stdout.slice(0, 240))}`);
  let raw: unknown;
  try {
    raw = JSON.parse(jsonLine);
  } catch (error) {
    throw new Error(`Invalid JSON from binary: ${(error as Error).message}`);
  }
  if (typeof raw !== "object" || raw === null) throw new Error("Binary output is not an object");
  const obj = raw as Record<string, unknown>;
  if (typeof obj.checksum !== "string") throw new Error("Binary output lacks checksum");
  if (!Array.isArray(obj.samples_ns) || obj.samples_ns.length === 0) {
    throw new Error("Binary output lacks samples_ns");
  }
  const samplesNs = obj.samples_ns.map((value) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
      throw new Error(`Invalid sample in binary output: ${String(value)}`);
    }
    return Math.round(value);
  });
  if (typeof obj.threads !== "number" || typeof obj.size !== "number") {
    throw new Error("Binary output lacks threads or size");
  }
  return {
    checksum: normalizeChecksum(obj.checksum),
    samplesNs,
    threads: obj.threads,
    size: obj.size,
  };
}

export function tail(text: string, max = 1200): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `…${trimmed.slice(trimmed.length - max)}`;
}

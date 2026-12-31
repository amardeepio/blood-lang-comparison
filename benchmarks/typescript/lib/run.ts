import { Worker } from "node:worker_threads";
import { FNV_OFFSET, keyAtIndex, mix64At, MASK64, fnv, handleTask, fnvFloats } from "./kernels.ts";

let NAME = "";
const argv = process.argv.slice(2); // bun, script, then harness args
const [threads, size, warmup, samples, variant] = [Number(argv[0]), Number(argv[1]), Number(argv[2]), Number(argv[3]), Number(argv[4] ?? 0)];

function worker(bench: string, payload: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL("./worker.ts", import.meta.url), { workerData: { bench, payload } });
    w.once("message", (m) => { if (m.ok) resolve(m.value); else reject(new Error(m.error)); w.terminate(); });
    w.once("error", reject);
  });
}
async function parallel(bench: string, payloads: any[]): Promise<any[]> {
  if (payloads.length <= 1) return [handleTask(bench, payloads[0])];
  return Promise.all(payloads.map((p) => worker(bench, p)));
}
function workerCount(total: number): number { return Math.max(1, Math.min(threads, total)); }
function ranges(total: number, workers: number): [number, number][] {
  return Array.from({ length: workers }, (_, w) => [Math.floor((w * total) / workers), Math.floor(((w + 1) * total) / workers)]);
}
function sumBig(values: any[]): bigint { let t = 0n; for (const v of values) t = (t + BigInt(v)) & MASK64; return t; }
function emit(c: bigint | number, times: number[]): void {
  console.log(JSON.stringify({ checksum: typeof c === "bigint" ? c.toString() : String(c), samples_ns: times, threads, size }));
}

async function setup() {
  switch (NAME) {
    case "matmul": {
      const n = size; const a = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => ((i * 7 + j * 13 + 3) % 11) + 1));
      const b = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => ((i * 5 + j * 3 + 1) % 7) + 1));
      const run = async () => sumBig(await parallel(NAME, ranges(n, workerCount(n)).map(([s, e]) => ({ a, b, n, row0: s, rows: e - s }))));
      return run;
    }
    case "mandelbrot": {
      const n = size; const run = async () => sumBig(await parallel(NAME, ranges(n, workerCount(n)).map(([s, e]) => ({ n, row0: s, rows: e - s })))); return run;
    }
    case "prime-factor": {
      const run = async () => sumBig(await parallel(NAME, ranges(size, workerCount(size)).map(([s, e]) => ({ start: s, end: e })))); return run;
    }
    case "nbody": {
      const steps = variant === 1 ? 50000 : 1000000; const run = async () => sumBig(await parallel(NAME, ranges(size, workerCount(size)).map(([s, e]) => ({ start: s, end: e, steps })))); return run;
    }
    case "merge-sort": {
      const keys = Array.from({ length: size }, (_, i) => keyAtIndex(i));
      const merge = (x: bigint[], y: bigint[]): bigint[] => { const out: bigint[] = []; let i = 0, j = 0; while (i < x.length && j < y.length) out.push(x[i] <= y[j] ? x[i++] : y[j++]); while (i < x.length) out.push(x[i++]); while (j < y.length) out.push(y[j++]); return out; };
      const run = async () => {
        let runs: bigint[][] = await parallel(NAME, ranges(size, workerCount(size)).map(([s, e]) => ({ keys, start: s, end: e })));
        while (runs.length > 1) { const next: bigint[][] = []; for (let i = 0; i < runs.length; i += 2) next.push(i + 1 === runs.length ? runs[i] : merge(runs[i], runs[i + 1])); runs = next; }
        return runs[0];
      };
      const finish = (sorted: bigint[]) => { let h = FNV_OFFSET; for (const v of sorted) h = fnv(h, v); return h; };
      return { run: async () => (await run()), timingChecksum: finish } as any;
    }
    case "binary-trees": {
      const run = async () => sumBig(await parallel(NAME, ranges(size, workerCount(size)).map(([s, e]) => ({ start: s, end: e })))); return run;
    }
    case "n-queens": {
      const n = size; const mask = (1 << n) - 1; const tasks: number[] = [];
      for (let c1 = 0; c1 < n; c1++) { const b1 = 1 << c1, x1 = (b1 << 1) & mask, y1 = b1 >> 1; let avail = mask & ~(b1 | x1 | y1); while (avail) { const b2 = avail & -avail; avail -= b2; const cols = b1 | b2, d1 = ((x1 | b2) << 1) & mask, d2 = (y1 | b2) >> 1; tasks.push([cols, d1, d2] as any); } }
      const run = async () => sumBig(await parallel(NAME, ranges(tasks.length, workerCount(tasks.length)).map(([s, e]) => ({ tasks, start: s, end: e, n, mask })))); return run;
    }
    case "stream-triad": {
      const n = size; const A = new Float64Array(new SharedArrayBuffer(n * 8)), B = new Float64Array(new SharedArrayBuffer(n * 8)), C = new Float64Array(new SharedArrayBuffer(n * 8));
      const init = () => { for (let i = 0; i < n; i++) { A[i] = (i % 1000) * 0.125; B[i] = ((i * 7) % 1000) * 0.25; C[i] = ((i * 13) % 1000) * 0.5; } };
      const cycles = variant === 1 ? 4 : 16; const run = async () => { await parallel(NAME, ranges(n, workerCount(n)).map(([s, e]) => ({ a: A, b: B, c: C, start: s, end: e, cycles }))); };
      const checksum = () => { let h = FNV_OFFSET; h = fnvFloats(h, A); h = fnvFloats(h, B); h = fnvFloats(h, C); return h; };
      return { run, init, checksum } as any;
    }
    case "record-parse": {
      const buf = new Uint8Array(size * 11);
      for (let i = 0; i < size; i++) { let x = Number(mix64At(BigInt(i) ^ 0x13198a2e03707344n) % 10000000000n); const base = i * 11; for (let j = 9; j >= 0; j--) { buf[base + j] = 48 + (x % 10); x = Math.floor(x / 10); } buf[base + 10] = 10; }
      const run = async () => { const parts = await parallel(NAME, ranges(size, workerCount(size)).map(([s, e]) => ({ buf, start: s, end: e }))); let t = 0n; for (const v of parts) t += BigInt(v); return t & MASK64; }; return run;
    }
  }
  throw new Error(`unknown ${NAME}`);
}

async function main() {
  const runner: any = await setup();
  const times: number[] = [];
  let checksum: bigint | number = 0n;
  if (runner && typeof runner === "object" && !(runner instanceof Function)) {
    for (let i = 0; i < warmup; i++) { if (runner.init) runner.init(); await runner.run(); }
    for (let i = 0; i < samples; i++) { if (runner.init) runner.init(); const t0 = performance.now(); const res = await runner.run(); times.push(Math.round((performance.now() - t0) * 1e6)); if (runner.checksum) checksum = runner.checksum(); else checksum = runner.timingChecksum(res); }
  } else {
    for (let i = 0; i < warmup; i++) await runner();
    for (let i = 0; i < samples; i++) { const t0 = performance.now(); checksum = await runner(); times.push(Math.round((performance.now() - t0) * 1e6)); }
  }
  emit(checksum, times);
}
export function runNamed(name: string) { NAME = name; main().catch((e) => { console.error(e); process.exit(1); }); }

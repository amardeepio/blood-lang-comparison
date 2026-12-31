export const FNV_OFFSET = 14695981039346656037n;
export const FNV_PRIME = 1099511628211n;
export const MASK64 = (1n << 64n) - 1n;
export function fnv(h: bigint, v: bigint | number): bigint {
  return ((h ^ BigInt.asUintN(64, BigInt(v))) * FNV_PRIME) & MASK64;
}
function mix64(z: bigint): bigint {
  z = (z + 0x9e3779b97f4a7c15n) & MASK64;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return (z ^ (z >> 31n)) & MASK64;
}
function keyAt(index: number): bigint {
  let z = (0x123456789abcdef0n + BigInt(index) * 0x9e3779b97f4a7c15n) & MASK64;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return (z ^ (z >> 31n)) & MASK64;
}
function fnvF64(h: bigint, v: number): bigint { const dv = new DataView(new ArrayBuffer(8)); dv.setFloat64(0, v); return fnv(h, dv.getBigUint64(0)); }
const dv = new DataView(new ArrayBuffer(8));
export function fnvFloats(h: bigint, arr: Float64Array): bigint { for (let i = 0; i < arr.length; i++) { dv.setFloat64(0, arr[i]); h = fnv(h, dv.getBigUint64(0)); } return h; }

export function handleTask(bench: string, p: any): any {
  switch (bench) {
    case "matmul": {
      const { a, b, n, row0, rows } = p; let total = 0n;
      for (let i = 0; i < rows; i++) {
        const c = new Array<number>(n).fill(0); const arow = a[row0 + i];
        for (let kk = 0; kk < n; kk += 64) { const ke = Math.min(kk + 64, n);
          for (let jj = 0; jj < n; jj += 64) { const je = Math.min(jj + 64, n);
            for (let k = kk; k < ke; k++) { const av = arow[k]; const brow = b[k]; for (let j = jj; j < je; j++) c[j] += av * brow[j]; } } }
        let h = FNV_OFFSET; for (let j = 0; j < n; j++) h = fnv(h, c[j]); total = (total + h) & MASK64;
      }
      return total;
    }
    case "mandelbrot": {
      const { n, row0, rows } = p; const scale = 3.0 / (n > 1 ? n - 1 : 1); let total = 0n;
      for (let r = 0; r < rows; r++) { const ci = (row0 + r) * scale - 1.5; let h = FNV_OFFSET;
        for (let x = 0; x < n; x++) { const cr = x * scale - 2.0; let zr = 0, zi = 0, it = 0;
          while (it < 2000) { const zr2 = zr * zr, zi2 = zi * zi; if (zr2 + zi2 > 4.0) break; const nzr = zr2 - zi2 + cr; zi = 2.0 * zr * zi + ci; zr = nzr; it++; }
          h = fnv(h, it); }
        total = (total + h) & MASK64; }
      return total;
    }
    case "prime-factor": {
      const { start, end } = p; let total = 0n;
      for (let i = start; i < end; i++) {
        let n = Number((100000000000n + mix64(BigInt(i) ^ 0x243f6a8885a308d3n) % 899999999999n) | 1n); let h = FNV_OFFSET;
        while (n % 2 === 0) { h = fnv(h, 2); n /= 2; }
        while (n % 3 === 0) { h = fnv(h, 3); n /= 3; }
        let d = 5, step = 2; while (d * d <= n) { while (n % d === 0) { h = fnv(h, d); n /= d; } d += step; step = 6 - step; }
        if (n > 1) h = fnv(h, n); total = (total + h) & MASK64;
      }
      return total;
    }
    case "nbody": {
      const { start, end, steps } = p; const B = 5, DT = 0.01, PI = 3.141592653589793, SM = 4.0 * PI * PI, DAYS = 365.24;
      const X = [0.0, 4.84143144246472090e+00, 8.34336671824457987e+00, 1.28943695621391310e+01, 1.53796971148509165e+01];
      const Y = [0.0, -1.16032004402742839e+00, 4.12479856412430479e+00, -1.51111514016986312e+01, -2.59193146099879641e+01];
      const Z = [0.0, -1.03622044471123109e-01, -4.03523417114321381e-01, -2.23307578892655734e-01, 1.79258772950371181e-01];
      const VX = [0.0, 1.66007664274403694e-03 * DAYS, -2.76742510726862411e-03 * DAYS, 2.96460137564761618e-03 * DAYS, 2.68067772490389322e-03 * DAYS];
      const VY = [0.0, 7.69901118419740425e-03 * DAYS, 4.99852801234917238e-03 * DAYS, 2.37847173959480950e-03 * DAYS, 1.62824170038242295e-03 * DAYS];
      const VZ = [0.0, -6.90460016972063023e-05 * DAYS, 2.30417297573763929e-05 * DAYS, -2.96589568540237556e-05 * DAYS, -9.51592254519715870e-05 * DAYS];
      const M = [SM, 9.54791938424326609e-04 * SM, 2.85885980666130812e-04 * SM, 4.36624404335156298e-05 * SM, 5.15138902046611451e-05 * SM];
      let px = 0, py = 0, pz = 0; for (let i = 0; i < B; i++) { px += VX[i] * M[i]; py += VY[i] * M[i]; pz += VZ[i] * M[i]; }
      VX[0] = -px / SM; VY[0] = -py / SM; VZ[0] = -pz / SM;
      let total = 0n;
      for (let s = start; s < end; s++) {
        const x = X.slice(), y = Y.slice(), z = Z.slice(), vx = VX.slice(), vy = VY.slice(), vz = VZ.slice();
        for (let st = 0; st < steps; st++) {
          for (let i = 0; i < B; i++) { const xi = x[i], yi = y[i], zi = z[i], mi = M[i];
            for (let j = i + 1; j < B; j++) { const dx = xi - x[j], dy = yi - y[j], dz = zi - z[j]; const ds = dx * dx + dy * dy + dz * dz; const mag = DT / (ds * Math.sqrt(ds)); const mjm = M[j] * mag, mim = mi * mag;
              vx[i] -= dx * mjm; vy[i] -= dy * mjm; vz[i] -= dz * mjm; vx[j] += dx * mim; vy[j] += dy * mim; vz[j] += dz * mim; } }
          for (let i = 0; i < B; i++) { x[i] += DT * vx[i]; y[i] += DT * vy[i]; z[i] += DT * vz[i]; }
        }
        let h = FNV_OFFSET; for (const arr of [x, y, z, vx, vy, vz]) for (const v of arr) h = fnvF64(h, v); total = (total + h) & MASK64;
      }
      return total;
    }
    case "merge-sort": {
      const { keys, start, end } = p; const arr = keys.slice(start, end);
      const ms = (a: bigint[]): bigint[] => { if (a.length <= 16) return a.sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)); const m = a.length >> 1; const l = ms(a.slice(0, m)), r = ms(a.slice(m)); const out: bigint[] = []; let i = 0, j = 0; while (i < l.length && j < r.length) out.push(l[i] <= r[j] ? l[i++] : r[j++]); while (i < l.length) out.push(l[i++]); while (j < r.length) out.push(r[j++]); return out; };
      return ms(arr);
    }
    case "binary-trees": {
      const { start, end } = p; const build = (d: number, seed: number): any => d === 0 ? { v: seed, l: null, r: null } : (() => { const l = build(d - 1, seed), r = build(d - 1, seed); return { v: l.v + r.v + 1, l, r }; })();
      let total = 0n; for (let i = start; i < end; i++) { const root = build(16, i + 1); let h = fnv(FNV_OFFSET, root.v); h = fnv(h, 131071); total = (total + h) & MASK64; } return total;
    }
    case "n-queens": {
      const { tasks, start, end, n, mask } = p;
      const countFrom = (row: number, cols: number, d1: number, d2: number): number => { if (row === n) return 1; let avail = mask & ~(cols | d1 | d2); let t = 0; while (avail) { const bit = avail & -avail; avail -= bit; t += countFrom(row + 1, cols | bit, ((d1 | bit) << 1) & mask, (d2 | bit) >> 1); } return t; };
      let total = 0n; for (let idx = start; idx < end; idx++) { const [cols, d1, d2] = tasks[idx]; total = (total + BigInt(countFrom(2, cols, d1, d2))) & MASK64; } return total;
    }
    case "stream-triad": {
      const { a, b, c, start, end, cycles } = p; const S = 1.25;
      for (let cy = 0; cy < cycles; cy++) {
        for (let i = start; i < end; i++) a[i] = b[i] + S * c[i];
        for (let i = start; i < end; i++) b[i] = c[i] + S * a[i];
        for (let i = start; i < end; i++) c[i] = a[i] + S * b[i];
      }
      return 0;
    }
    case "record-parse": {
      const { buf, start, end } = p; let total = 0;
      for (let i = start; i < end; i++) { const base = i * 11; let v = 0; for (let j = 0; j < 10; j++) v = v * 10 + (buf[base + j] - 48); total += v; }
      return total;
    }
  }
  throw new Error(`unknown benchmark ${bench}`);
}

export function keyAtIndex(i: number): bigint { return keyAt(i); }
export function mix64At(z: bigint): bigint { return mix64(z); }

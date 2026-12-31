import sys, json, time
MASK = (1 << 64) - 1
FNV_OFFSET = 14695981039346656037
FNV_PRIME = 1099511628211
def fnv(h, v): return ((h ^ (v & MASK)) * FNV_PRIME) & MASK
def args(): return (int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]) if len(sys.argv) > 5 else 0)
def emit(c, times, threads, size): print(json.dumps({"checksum": str(c), "samples_ns": times, "threads": threads, "size": size}, separators=(",", ":")))

import struct, math
DT = 0.01; PI = 3.141592653589793; SOLAR_MASS = 4.0 * PI * PI; DAYS = 365.24; B = 5
X0 = [0.0, 4.84143144246472090e+00, 8.34336671824457987e+00, 1.28943695621391310e+01, 1.53796971148509165e+01]
Y0 = [0.0, -1.16032004402742839e+00, 4.12479856412430479e+00, -1.51111514016986312e+01, -2.59193146099879641e+01]
Z0 = [0.0, -1.03622044471123109e-01, -4.03523417114321381e-01, -2.23307578892655734e-01, 1.79258772950371181e-01]
VX0 = [0.0, 1.66007664274403694e-03 * DAYS, -2.76742510726862411e-03 * DAYS, 2.96460137564761618e-03 * DAYS, 2.68067772490389322e-03 * DAYS]
VY0 = [0.0, 7.69901118419740425e-03 * DAYS, 4.99852801234917238e-03 * DAYS, 2.37847173959480950e-03 * DAYS, 1.62824170038242295e-03 * DAYS]
VZ0 = [0.0, -6.90460016972063023e-05 * DAYS, 2.30417297573763929e-05 * DAYS, -2.96589568540237556e-05 * DAYS, -9.51592254519715870e-05 * DAYS]
MASS = [SOLAR_MASS, 9.54791938424326609e-04 * SOLAR_MASS, 2.85885980666130812e-04 * SOLAR_MASS, 4.36624404335156298e-05 * SOLAR_MASS, 5.15138902046611451e-05 * SOLAR_MASS]
_px = sum(VX0[i] * MASS[i] for i in range(B)); _py = sum(VY0[i] * MASS[i] for i in range(B)); _pz = sum(VZ0[i] * MASS[i] for i in range(B))
VX0[0] = -_px / SOLAR_MASS; VY0[0] = -_py / SOLAR_MASS; VZ0[0] = -_pz / SOLAR_MASS
def system_hash(steps):
    x = list(X0); y = list(Y0); z = list(Z0); vx = list(VX0); vy = list(VY0); vz = list(VZ0)
    for _ in range(steps):
        for i in range(B):
            xi, yi, zi, mi = x[i], y[i], z[i], MASS[i]
            for j in range(i + 1, B):
                dx = xi - x[j]; dy = yi - y[j]; dz = zi - z[j]; dsq = dx * dx + dy * dy + dz * dz
                mag = DT / (dsq * math.sqrt(dsq)); mjm = MASS[j] * mag; mim = mi * mag
                vx[i] -= dx * mjm; vy[i] -= dy * mjm; vz[i] -= dz * mjm
                vx[j] += dx * mim; vy[j] += dy * mim; vz[j] += dz * mim
        for i in range(B): x[i] += DT * vx[i]; y[i] += DT * vy[i]; z[i] += DT * vz[i]
    h = FNV_OFFSET
    for arr in (x, y, z, vx, vy, vz):
        for v in arr: h = fnv(h, struct.unpack("<Q", struct.pack("<d", v))[0])
    return h
STEPS = 1000000
def partial(rng):
    start, end, steps = rng
    return sum(system_hash(steps) for _ in range(start, end)) & MASK
def run(size, threads, variant):
    global STEPS
    STEPS = 50000 if variant else 1000000
    if threads <= 1: return partial((0, size, STEPS))
    from multiprocessing import get_context
    workers = min(threads, size)
    ranges = [((w * size) // workers, ((w + 1) * size) // workers, STEPS) for w in range(workers)]
    with get_context("fork").Pool(workers) as pool: return sum(pool.map(partial, ranges)) & MASK
def main():
    threads, size, warmup, samples, variant = args()
    for _ in range(warmup): run(size, threads, variant)
    times = []
    for _ in range(samples):
        t0 = time.perf_counter_ns(); c = run(size, threads, variant); times.append(time.perf_counter_ns() - t0)
    emit(c, times, threads, size)
if __name__ == "__main__": main()

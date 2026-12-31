import sys, json, time
MASK = (1 << 64) - 1
FNV_OFFSET = 14695981039346656037
FNV_PRIME = 1099511628211
def fnv(h, v): return ((h ^ (v & MASK)) * FNV_PRIME) & MASK
def args(): return (int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]) if len(sys.argv) > 5 else 0)
def emit(c, times, threads, size): print(json.dumps({"checksum": str(c), "samples_ns": times, "threads": threads, "size": size}, separators=(",", ":")))

N = 0; MAX_ITER = 2000
def row_hash(y):
    scale = 3.0 / (N - 1 if N > 1 else 1); ci = y * scale - 1.5; h = FNV_OFFSET
    for x in range(N):
        cr = x * scale - 2.0; zr = 0.0; zi = 0.0; it = 0
        while it < MAX_ITER:
            zr2 = zr * zr; zi2 = zi * zi
            if zr2 + zi2 > 4.0: break
            nzr = zr2 - zi2 + cr; zi = 2.0 * zr * zi + ci; zr = nzr; it += 1
        h = fnv(h, it)
    return h
def partial(rng):
    start, end = rng
    return sum(row_hash(y) for y in range(start, end)) & MASK
def run(n, threads):
    global N
    N = n
    if threads <= 1: return partial((0, n))
    from multiprocessing import get_context
    workers = min(threads, n)
    ranges = [((w * n) // workers, ((w + 1) * n) // workers) for w in range(workers)]
    with get_context("fork").Pool(workers) as pool: return sum(pool.map(partial, ranges)) & MASK
def main():
    threads, n, warmup, samples, _ = args()
    for _ in range(warmup): run(n, threads)
    times = []
    for _ in range(samples):
        t0 = time.perf_counter_ns(); c = run(n, threads); times.append(time.perf_counter_ns() - t0)
    emit(c, times, threads, n)
if __name__ == "__main__": main()

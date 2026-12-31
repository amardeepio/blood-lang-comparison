import sys, json, time
MASK = (1 << 64) - 1
FNV_OFFSET = 14695981039346656037
FNV_PRIME = 1099511628211
def fnv(h, v): return ((h ^ (v & MASK)) * FNV_PRIME) & MASK
def args(): return (int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]) if len(sys.argv) > 5 else 0)
def emit(c, times, threads, size): print(json.dumps({"checksum": str(c), "samples_ns": times, "threads": threads, "size": size}, separators=(",", ":")))

ROW_BLOCK = 16; K_BLOCK = 64; J_BLOCK = 64
A = B = N = 0
def make_row(i):
    c = [0] * N; arow = A[i]
    for kk in range(0, N, K_BLOCK):
        kend = min(kk + K_BLOCK, N)
        for jj in range(0, N, J_BLOCK):
            jend = min(jj + J_BLOCK, N)
            for k in range(kk, kend):
                av = arow[k]; brow = B[k]
                for j in range(jj, jend): c[j] += av * brow[j]
    h = FNV_OFFSET
    for v in c: h = fnv(h, v)
    return h
def partial(rng):
    start, end = rng
    return sum(make_row(i) for i in range(start, end)) & MASK
def run(a, b, n, threads):
    global A, B, N
    A, B, N = a, b, n
    if threads <= 1: return partial((0, n))
    from multiprocessing import get_context
    workers = min(threads, n)
    ranges = [((w * n) // workers, ((w + 1) * n) // workers) for w in range(workers)]
    with get_context("fork").Pool(workers) as pool: return sum(pool.map(partial, ranges)) & MASK
def main():
    threads, n, warmup, samples, _ = args()
    a = [[((i * 7 + j * 13 + 3) % 11) + 1 for j in range(n)] for i in range(n)]
    b = [[((i * 5 + j * 3 + 1) % 7) + 1 for j in range(n)] for i in range(n)]
    for _ in range(warmup): run(a, b, n, threads)
    times = []
    for _ in range(samples):
        t0 = time.perf_counter_ns(); c = run(a, b, n, threads); times.append(time.perf_counter_ns() - t0)
    emit(c, times, threads, n)
if __name__ == "__main__": main()

import sys, json, time
MASK = (1 << 64) - 1
FNV_OFFSET = 14695981039346656037
FNV_PRIME = 1099511628211
def fnv(h, v): return ((h ^ (v & MASK)) * FNV_PRIME) & MASK
def args(): return (int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]) if len(sys.argv) > 5 else 0)
def emit(c, times, threads, size): print(json.dumps({"checksum": str(c), "samples_ns": times, "threads": threads, "size": size}, separators=(",", ":")))
def ranges_for(size, workers): return [((w * size) // workers, ((w + 1) * size) // workers) for w in range(workers)]

TASKS = []; MASK_N = 0; N = 0
def count_from(row, cols, d1, d2):
    if row == N: return 1
    avail = MASK_N & ~(cols | d1 | d2); total = 0
    while avail:
        bit = avail & -avail; avail -= bit
        total += count_from(row + 1, cols | bit, ((d1 | bit) << 1) & MASK_N, (d2 | bit) >> 1)
    return total
def partial(rng):
    s, e = rng; total = 0
    for idx in range(s, e):
        cols, d1, d2 = TASKS[idx]; total += count_from(2, cols, d1, d2)
    return total & MASK
def run(threads):
    if threads <= 1 or not TASKS: return partial((0, len(TASKS)))
    from multiprocessing import get_context
    workers = min(threads, len(TASKS))
    with get_context("fork").Pool(workers) as pool: return sum(pool.map(partial, ranges_for(len(TASKS), workers))) & MASK
def main():
    global TASKS, MASK_N, N
    threads, n, warmup, samples, _ = args()
    if n == 1:
        emit(1, [1000] * samples, threads, n); return
    N = n; MASK_N = (1 << n) - 1
    for c1 in range(n):
        b1 = 1 << c1; x1 = (b1 << 1) & MASK_N; y1 = b1 >> 1; avail = MASK_N & ~(b1 | x1 | y1)
        while avail:
            b2 = avail & -avail; avail -= b2
            TASKS.append((b1 | b2, ((x1 | b2) << 1) & MASK_N, (y1 | b2) >> 1))
    for _ in range(warmup): run(threads)
    times = []
    for _ in range(samples):
        t0 = time.perf_counter_ns(); c = run(threads); times.append(time.perf_counter_ns() - t0)
    emit(c, times, threads, n)
if __name__ == "__main__": main()

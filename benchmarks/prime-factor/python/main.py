import sys, json, time
MASK = (1 << 64) - 1
FNV_OFFSET = 14695981039346656037
FNV_PRIME = 1099511628211
def fnv(h, v): return ((h ^ (v & MASK)) * FNV_PRIME) & MASK
def args(): return (int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]) if len(sys.argv) > 5 else 0)
def emit(c, times, threads, size): print(json.dumps({"checksum": str(c), "samples_ns": times, "threads": threads, "size": size}, separators=(",", ":")))

NUM_BASE = 100000000000; NUM_SPAN = 899999999999
def mix64(z):
    z = (z + 0x9e3779b97f4a7c15) & MASK
    z = ((z ^ (z >> 30)) * 0xbf58476d1ce4e5b9) & MASK
    z = ((z ^ (z >> 27)) * 0x94d049bb133111eb) & MASK
    return (z ^ (z >> 31)) & MASK
def number_at(i): return (NUM_BASE + (mix64(i ^ 0x243f6a8885a308d3) % NUM_SPAN)) | 1
def factor_hash(n):
    h = FNV_OFFSET
    while (n & 1) == 0: h = fnv(h, 2); n >>= 1
    while n % 3 == 0: h = fnv(h, 3); n //= 3
    d = 5; step = 2
    while d * d <= n:
        while n % d == 0: h = fnv(h, d); n //= d
        d += step; step = 6 - step
    if n > 1: h = fnv(h, n)
    return h
def partial(rng):
    start, end = rng
    return sum(factor_hash(number_at(i)) for i in range(start, end)) & MASK
def run(size, threads):
    if threads <= 1: return partial((0, size))
    from multiprocessing import get_context
    workers = min(threads, size)
    ranges = [((w * size) // workers, ((w + 1) * size) // workers) for w in range(workers)]
    with get_context("fork").Pool(workers) as pool: return sum(pool.map(partial, ranges)) & MASK
def main():
    threads, size, warmup, samples, _ = args()
    for _ in range(warmup): run(size, threads)
    times = []
    for _ in range(samples):
        t0 = time.perf_counter_ns(); c = run(size, threads); times.append(time.perf_counter_ns() - t0)
    emit(c, times, threads, size)
if __name__ == "__main__": main()

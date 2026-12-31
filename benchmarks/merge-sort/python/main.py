import sys, json, time
MASK = (1 << 64) - 1
FNV_OFFSET = 14695981039346656037
FNV_PRIME = 1099511628211
def fnv(h, v): return ((h ^ (v & MASK)) * FNV_PRIME) & MASK
def args(): return (int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]) if len(sys.argv) > 5 else 0)
def emit(c, times, threads, size): print(json.dumps({"checksum": str(c), "samples_ns": times, "threads": threads, "size": size}, separators=(",", ":")))
def ranges_for(size, workers): return [((w * size) // workers, ((w + 1) * size) // workers) for w in range(workers)]

KEY_SEED = 0x123456789abcdef0
def mix64(z):
    z = ((z ^ (z >> 30)) * 0xbf58476d1ce4e5b9) & MASK
    z = ((z ^ (z >> 27)) * 0x94d049bb133111eb) & MASK
    return (z ^ (z >> 31)) & MASK
def key_at(i): return mix64((KEY_SEED + i * 0x9e3779b97f4a7c15) & MASK)
def merge(a, b):
    out = []; i = j = 0
    while i < len(a) and j < len(b):
        if a[i] <= b[j]: out.append(a[i]); i += 1
        else: out.append(b[j]); j += 1
    out.extend(a[i:]); out.extend(b[j:]); return out
def ms(a):
    if len(a) <= 1: return a
    m = len(a) // 2
    return merge(ms(a[:m]), ms(a[m:]))
KEYS = []
def worker(rng):
    s, e = rng; return ms(KEYS[s:e])
def run(keys, threads):
    global KEYS
    KEYS = keys
    if threads <= 1: return ms(keys)
    from multiprocessing import get_context
    workers = min(threads, len(keys))
    with get_context("fork").Pool(workers) as pool: runs = pool.map(worker, ranges_for(len(keys), workers))
    while len(runs) > 1:
        nxt = []
        for i in range(0, len(runs), 2): nxt.append(runs[i] if i + 1 == len(runs) else merge(runs[i], runs[i + 1]))
        runs = nxt
    return runs[0]
def main():
    threads, n, warmup, samples, _ = args()
    keys = [key_at(i) for i in range(n)]
    for _ in range(warmup): run(keys, threads)
    times = []
    for _ in range(samples):
        t0 = time.perf_counter_ns(); sorted_keys = run(keys, threads); times.append(time.perf_counter_ns() - t0)
    h = FNV_OFFSET
    for v in sorted_keys: h = fnv(h, v)
    emit(h, times, threads, n)
if __name__ == "__main__": main()

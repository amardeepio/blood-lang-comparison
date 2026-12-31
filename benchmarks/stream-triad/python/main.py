import sys, json, time
MASK = (1 << 64) - 1
FNV_OFFSET = 14695981039346656037
FNV_PRIME = 1099511628211
def fnv(h, v): return ((h ^ (v & MASK)) * FNV_PRIME) & MASK
def args(): return (int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]) if len(sys.argv) > 5 else 0)
def emit(c, times, threads, size): print(json.dumps({"checksum": str(c), "samples_ns": times, "threads": threads, "size": size}, separators=(",", ":")))
def ranges_for(size, workers): return [((w * size) // workers, ((w + 1) * size) // workers) for w in range(workers)]

import struct
SCALAR = 1.25
SA = SB = SC = None
def init_arrays(a, b, c, n):
    for i in range(n):
        a[i] = (i % 1000) * 0.125; b[i] = ((i * 7) % 1000) * 0.25; c[i] = ((i * 13) % 1000) * 0.5
def worker(args_):
    start, end, cycles = args_
    a, b, c = SA, SB, SC
    for _ in range(cycles):
        for i in range(start, end): a[i] = b[i] + SCALAR * c[i]
        for i in range(start, end): b[i] = c[i] + SCALAR * a[i]
        for i in range(start, end): c[i] = a[i] + SCALAR * b[i]
def run(a, b, c, n, threads, cycles):
    if threads <= 1:
        for _ in range(cycles):
            for i in range(n): a[i] = b[i] + SCALAR * c[i]
            for i in range(n): b[i] = c[i] + SCALAR * a[i]
            for i in range(n): c[i] = a[i] + SCALAR * b[i]
        return
    global SA, SB, SC
    SA, SB, SC = a, b, c
    from multiprocessing import get_context
    workers = min(threads, n)
    tasks = [(s, e, cycles) for s, e in ranges_for(n, workers)]
    with get_context("fork").Pool(workers) as pool: pool.map(worker, tasks)
def hash_array(h, arr, n):
    vals = struct.unpack("<%dQ" % n, memoryview(arr).cast("B"))
    for v in vals: h = fnv(h, v)
    return h
def main():
    threads, n, warmup, samples, variant = args()
    from multiprocessing import RawArray
    a = RawArray("d", n); b = RawArray("d", n); c = RawArray("d", n)
    cycles = 4 if variant else 16
    for _ in range(warmup):
        init_arrays(a, b, c, n); run(a, b, c, n, threads, cycles)
    times = []
    for _ in range(samples):
        init_arrays(a, b, c, n)
        t0 = time.perf_counter_ns(); run(a, b, c, n, threads, cycles); times.append(time.perf_counter_ns() - t0)
    h = FNV_OFFSET; h = hash_array(h, a, n); h = hash_array(h, b, n); h = hash_array(h, c, n)
    emit(h, times, threads, n)
if __name__ == "__main__": main()

import sys, json, time
MASK = (1 << 64) - 1
FNV_OFFSET = 14695981039346656037
FNV_PRIME = 1099511628211
def fnv(h, v): return ((h ^ (v & MASK)) * FNV_PRIME) & MASK
def args(): return (int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]) if len(sys.argv) > 5 else 0)
def emit(c, times, threads, size): print(json.dumps({"checksum": str(c), "samples_ns": times, "threads": threads, "size": size}, separators=(",", ":")))
def ranges_for(size, workers): return [((w * size) // workers, ((w + 1) * size) // workers) for w in range(workers)]

RECORD_LEN = 11; VALUE_MOD = 10000000000
BUF = bytearray()
def mix64(z):
    z = (z + 0x9e3779b97f4a7c15) & MASK
    z = ((z ^ (z >> 30)) * 0xbf58476d1ce4e5b9) & MASK
    z = ((z ^ (z >> 27)) * 0x94d049bb133111eb) & MASK
    return (z ^ (z >> 31)) & MASK
def init_records(buf, size):
    for i in range(size):
        x = mix64(i ^ 0x13198a2e03707344) % VALUE_MOD; base = i * RECORD_LEN
        for j in range(9, -1, -1): buf[base + j] = 48 + x % 10; x //= 10
        buf[base + 10] = 10
def parse_region(buf, start, end):
    total = 0
    for i in range(start, end):
        base = i * RECORD_LEN; v = 0
        for j in range(10): v = v * 10 + (buf[base + j] - 48)
        total += v
    return total
def worker(rng):
    s, e = rng; return parse_region(BUF, s, e) & MASK
def run(buf, size, threads):
    global BUF
    BUF = buf
    if threads <= 1: return parse_region(buf, 0, size) & MASK
    from multiprocessing import get_context
    workers = min(threads, size)
    with get_context("fork").Pool(workers) as pool: return sum(pool.map(worker, ranges_for(size, workers))) & MASK
def main():
    threads, size, warmup, samples, _ = args()
    buf = bytearray(size * RECORD_LEN); init_records(buf, size)
    for _ in range(warmup): run(buf, size, threads)
    times = []
    for _ in range(samples):
        t0 = time.perf_counter_ns(); c = run(buf, size, threads); times.append(time.perf_counter_ns() - t0)
    emit(c, times, threads, size)
if __name__ == "__main__": main()

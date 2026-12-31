import sys, json, time
MASK = (1 << 64) - 1
FNV_OFFSET = 14695981039346656037
FNV_PRIME = 1099511628211
def fnv(h, v): return ((h ^ (v & MASK)) * FNV_PRIME) & MASK
def args(): return (int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]) if len(sys.argv) > 5 else 0)
def emit(c, times, threads, size): print(json.dumps({"checksum": str(c), "samples_ns": times, "threads": threads, "size": size}, separators=(",", ":")))
def ranges_for(size, workers): return [((w * size) // workers, ((w + 1) * size) // workers) for w in range(workers)]

DEPTH = 16; NODE_COUNT = 131071
class Node:
    __slots__ = ("value", "left", "right")
    def __init__(self, value, left=None, right=None): self.value = value; self.left = left; self.right = right
def build(depth, seed):
    if depth == 0: return Node(seed)
    l = build(depth - 1, seed); r = build(depth - 1, seed)
    return Node((l.value + r.value + 1) & MASK, l, r)
def tree_hash(i):
    root = build(DEPTH, i + 1); h = fnv(FNV_OFFSET, root.value); h = fnv(h, NODE_COUNT); return h
def partial(rng):
    s, e = rng
    return sum(tree_hash(i) for i in range(s, e)) & MASK
def run(size, threads):
    if threads <= 1: return partial((0, size))
    from multiprocessing import get_context
    workers = min(threads, size)
    with get_context("fork").Pool(workers) as pool: return sum(pool.map(partial, ranges_for(size, workers))) & MASK
def main():
    threads, size, warmup, samples, _ = args()
    for _ in range(warmup): run(size, threads)
    times = []
    for _ in range(samples):
        t0 = time.perf_counter_ns(); c = run(size, threads); times.append(time.perf_counter_ns() - t0)
    emit(c, times, threads, size)
if __name__ == "__main__": main()

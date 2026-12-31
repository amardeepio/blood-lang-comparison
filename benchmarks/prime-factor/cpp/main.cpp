#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <vector>

using u64 = std::uint64_t;
constexpr u64 FNV_OFFSET = 14695981039346656037ULL, FNV_PRIME = 1099511628211ULL;
constexpr u64 NUM_BASE = 100000000000ULL, NUM_SPAN = 899999999999ULL;

static u64 now_ns() {
    return static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
        std::chrono::steady_clock::now().time_since_epoch()).count());
}
static inline u64 mix64(u64 z) {
    z += 0x9e3779b97f4a7c15ULL;
    z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
    z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
    return z ^ (z >> 31);
}
static inline u64 number_at(u64 i) { return (NUM_BASE + (mix64(i ^ 0x243f6a8885a308d3ULL) % NUM_SPAN)) | 1ULL; }
static inline u64 hash_factor(u64 h, u64 f) { h ^= f; h *= FNV_PRIME; return h; }

static u64 factor_hash(u64 n) {
    u64 h = FNV_OFFSET;
    while ((n & 1ULL) == 0) { h = hash_factor(h, 2); n >>= 1; }
    while (n % 3ULL == 0) { h = hash_factor(h, 3); n /= 3ULL; }
    u64 d = 5, step = 2;
    while (d * d <= n) {
        while (n % d == 0) { h = hash_factor(h, d); n /= d; }
        d += step; step = 6 - step;
    }
    if (n > 1) h = hash_factor(h, n);
    return h;
}

static void run_once(std::vector<u64> &hashes, u64 size, u64 threads) {
    const u64 workers = std::min(threads, size);
    if (workers <= 1) {
        for (u64 i = 0; i < size; ++i) hashes[i] = factor_hash(number_at(i));
        return;
    }
    std::vector<std::thread> pool;
    pool.reserve(workers);
    for (u64 w = 0; w < workers; ++w) {
        const u64 start = (w * size) / workers, end = ((w + 1) * size) / workers;
        pool.emplace_back([&, start, end] {
            for (u64 i = start; i < end; ++i) hashes[i] = factor_hash(number_at(i));
        });
    }
    for (auto &t : pool) t.join();
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? std::strtoull(argv[1], nullptr, 10) : 1;
    u64 size = argc > 2 ? std::strtoull(argv[2], nullptr, 10) : 2048;
    u64 warmup = argc > 3 ? std::strtoull(argv[3], nullptr, 10) : 1;
    u64 samples = argc > 4 ? std::strtoull(argv[4], nullptr, 10) : 1;
    if (threads < 1) threads = 1;
    if (size < 1) { std::fprintf(stderr, "size must be >= 1\n"); return 2; }
    std::vector<u64> hashes(size);
    for (u64 s = 0; s < warmup; ++s) run_once(hashes, size, threads);
    std::vector<u64> times(samples);
    for (u64 s = 0; s < samples; ++s) {
        const u64 t0 = now_ns();
        run_once(hashes, size, threads);
        const u64 t1 = now_ns();
        times[s] = t1 - t0;
    }
    u64 sum = 0;
    for (u64 v : hashes) sum += v;
    std::printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", static_cast<unsigned long long>(sum));
    for (u64 s = 0; s < samples; ++s) std::printf("%s%llu", s ? "," : "", static_cast<unsigned long long>(times[s]));
    std::printf("],\"threads\":%llu,\"size\":%llu}\n", static_cast<unsigned long long>(threads), static_cast<unsigned long long>(size));
    return 0;
}

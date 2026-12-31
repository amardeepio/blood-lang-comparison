#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <vector>

using u64 = std::uint64_t;
constexpr u64 FNV_OFFSET = 14695981039346656037ULL, FNV_PRIME = 1099511628211ULL;
constexpr u64 MAX_ITER = 2000;

static u64 now_ns() {
    return static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
        std::chrono::steady_clock::now().time_since_epoch()).count());
}

static void mandel_rows(std::uint32_t *out, u64 n, u64 row0, u64 rows) {
    const double scale = 3.0 / static_cast<double>(n > 1 ? n - 1 : 1);
    for (u64 local = 0; local < rows; ++local) {
        const u64 y = row0 + local;
        const double ci = static_cast<double>(y) * scale - 1.5;
        std::uint32_t *orow = out + y * n;
        for (u64 x = 0; x < n; ++x) {
            const double cr = static_cast<double>(x) * scale - 2.0;
            double zr = 0.0, zi = 0.0;
            u64 iter = 0;
            while (iter < MAX_ITER) {
                const double zr2 = zr * zr, zi2 = zi * zi;
                if (zr2 + zi2 > 4.0) break;
                const double nzr = zr2 - zi2 + cr;
                const double nzi = 2.0 * zr * zi + ci;
                zr = nzr; zi = nzi;
                ++iter;
            }
            orow[x] = static_cast<std::uint32_t>(iter);
        }
    }
}

static void run_once(std::vector<std::uint32_t> &out, u64 n, u64 threads) {
    const u64 workers = std::min(threads, n);
    if (workers <= 1) { mandel_rows(out.data(), n, 0, n); return; }
    std::vector<std::thread> pool;
    pool.reserve(workers);
    for (u64 w = 0; w < workers; ++w) {
        const u64 row0 = (w * n) / workers;
        const u64 rows = ((w + 1) * n) / workers - row0;
        pool.emplace_back([&, row0, rows] { mandel_rows(out.data(), n, row0, rows); });
    }
    for (auto &t : pool) t.join();
}

static u64 checksum(const std::vector<std::uint32_t> &out, u64 n) {
    u64 total = 0;
    for (u64 y = 0; y < n; ++y) {
        u64 h = FNV_OFFSET;
        for (u64 x = 0; x < n; ++x) { h ^= out[y * n + x]; h *= FNV_PRIME; }
        total += h;
    }
    return total;
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? std::strtoull(argv[1], nullptr, 10) : 1;
    u64 n = argc > 2 ? std::strtoull(argv[2], nullptr, 10) : 768;
    u64 warmup = argc > 3 ? std::strtoull(argv[3], nullptr, 10) : 1;
    u64 samples = argc > 4 ? std::strtoull(argv[4], nullptr, 10) : 1;
    if (threads < 1) threads = 1;
    if (n < 1) { std::fprintf(stderr, "n must be >= 1\n"); return 2; }
    std::vector<std::uint32_t> out(static_cast<size_t>(n) * n);
    for (u64 s = 0; s < warmup; ++s) run_once(out, n, threads);
    std::vector<u64> times(samples);
    for (u64 s = 0; s < samples; ++s) {
        const u64 t0 = now_ns();
        run_once(out, n, threads);
        const u64 t1 = now_ns();
        times[s] = t1 - t0;
    }
    const u64 sum = checksum(out, n);
    std::printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", static_cast<unsigned long long>(sum));
    for (u64 s = 0; s < samples; ++s) std::printf("%s%llu", s ? "," : "", static_cast<unsigned long long>(times[s]));
    std::printf("],\"threads\":%llu,\"size\":%llu}\n", static_cast<unsigned long long>(threads), static_cast<unsigned long long>(n));
    return 0;
}

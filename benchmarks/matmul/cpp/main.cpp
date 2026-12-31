#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <thread>
#include <vector>

using u64 = std::uint64_t;

constexpr u64 ROW_BLOCK = 16, K_BLOCK = 64, J_BLOCK = 64;
constexpr u64 FNV_OFFSET = 14695981039346656037ULL, FNV_PRIME = 1099511628211ULL;

static u64 now_ns() {
    return static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
        std::chrono::steady_clock::now().time_since_epoch()).count());
}

static void matmul_rows(const u64 *a, const u64 *b, u64 *c, u64 n, u64 row0, u64 rows) {
    for (u64 local = 0; local < rows; local += ROW_BLOCK) {
        const u64 iEnd = std::min(local + ROW_BLOCK, rows);
        for (u64 i = local; i < iEnd; ++i) std::memset(c + i * n, 0, static_cast<size_t>(n) * sizeof(u64));
        for (u64 kk = 0; kk < n; kk += K_BLOCK) {
            const u64 kEnd = std::min(kk + K_BLOCK, n);
            for (u64 jj = 0; jj < n; jj += J_BLOCK) {
                const u64 jEnd = std::min(jj + J_BLOCK, n);
                for (u64 i = local; i < iEnd; ++i) {
                    u64 *crow = c + i * n;
                    const u64 *arow = a + (row0 + i) * n;
                    for (u64 k = kk; k < kEnd; ++k) {
                        const u64 av = arow[k];
                        const u64 *brow = b + k * n;
                        for (u64 j = jj; j < jEnd; ++j) crow[j] += av * brow[j];
                    }
                }
            }
        }
    }
}

static void run_once(const std::vector<u64> &a, const std::vector<u64> &b, std::vector<u64> &c, u64 n, u64 threads) {
    const u64 workers = std::min(threads, n);
    if (workers <= 1) { matmul_rows(a.data(), b.data(), c.data(), n, 0, n); return; }
    std::vector<std::thread> pool;
    pool.reserve(workers);
    for (u64 w = 0; w < workers; ++w) {
        const u64 row0 = (w * n) / workers;
        const u64 rows = ((w + 1) * n) / workers - row0;
        pool.emplace_back([&, row0, rows] { matmul_rows(a.data(), b.data(), c.data() + row0 * n, n, row0, rows); });
    }
    for (auto &t : pool) t.join();
}

static u64 checksum(const std::vector<u64> &c, u64 n) {
    u64 total = 0;
    for (u64 i = 0; i < n; ++i) {
        u64 h = FNV_OFFSET;
        for (u64 j = 0; j < n; ++j) { h ^= c[i * n + j]; h *= FNV_PRIME; }
        total += h;
    }
    return total;
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? std::strtoull(argv[1], nullptr, 10) : 1;
    u64 n = argc > 2 ? std::strtoull(argv[2], nullptr, 10) : 1024;
    u64 warmup = argc > 3 ? std::strtoull(argv[3], nullptr, 10) : 1;
    u64 samples = argc > 4 ? std::strtoull(argv[4], nullptr, 10) : 1;
    if (threads < 1) threads = 1;
    if (n < 1) { std::fprintf(stderr, "n must be >= 1\n"); return 2; }
    const size_t cells = static_cast<size_t>(n) * n;
    std::vector<u64> a(cells), b(cells), c(cells);
    for (u64 i = 0; i < n; ++i) for (u64 j = 0; j < n; ++j) {
        a[i * n + j] = ((i * 7 + j * 13 + 3) % 11) + 1;
        b[i * n + j] = ((i * 5 + j * 3 + 1) % 7) + 1;
    }
    for (u64 s = 0; s < warmup; ++s) run_once(a, b, c, n, threads);
    std::vector<u64> times(samples);
    for (u64 s = 0; s < samples; ++s) {
        const u64 t0 = now_ns();
        run_once(a, b, c, n, threads);
        const u64 t1 = now_ns();
        times[s] = t1 - t0;
    }
    const u64 sum = checksum(c, n);
    std::printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", static_cast<unsigned long long>(sum));
    for (u64 s = 0; s < samples; ++s) std::printf("%s%llu", s ? "," : "", static_cast<unsigned long long>(times[s]));
    std::printf("],\"threads\":%llu,\"size\":%llu}\n", static_cast<unsigned long long>(threads), static_cast<unsigned long long>(n));
    return 0;
}

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <thread>
#include <vector>

using u64 = std::uint64_t;
using u32 = std::uint32_t;
constexpr u32 PASSES = 48;
constexpr double SCALAR = 1.25;
constexpr u64 FNV_OFFSET = 14695981039346656037ULL, FNV_PRIME = 1099511628211ULL;

static u64 now_ns() {
    return static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
        std::chrono::steady_clock::now().time_since_epoch()).count());
}

static void init_arrays(std::vector<double> &a, std::vector<double> &b, std::vector<double> &c, u64 n) {
    for (u64 i = 0; i < n; ++i) {
        a[i] = static_cast<double>(i % 1000ULL) * 0.125;
        b[i] = static_cast<double>((i * 7ULL) % 1000ULL) * 0.25;
        c[i] = static_cast<double>((i * 13ULL) % 1000ULL) * 0.5;
    }
}

static void triad_range(double *dst, const double *s1, const double *s2, u64 start, u64 end) {
    for (u64 i = start; i < end; ++i) dst[i] = s1[i] + SCALAR * s2[i];
}

static void run_pass(double *dst, const double *s1, const double *s2, u64 n, u64 threads) {
    if (threads <= 1) { triad_range(dst, s1, s2, 0, n); return; }
    const u64 workers = std::min(threads, n);
    std::vector<std::thread> pool;
    pool.reserve(workers);
    for (u64 w = 0; w < workers; ++w) {
        const u64 start = (w * n) / workers, end = ((w + 1) * n) / workers;
        pool.emplace_back([=] { triad_range(dst, s1, s2, start, end); });
    }
    for (auto &t : pool) t.join();
}

static void run_kernel(std::vector<double> &a, std::vector<double> &b, std::vector<double> &c, u64 threads, u32 cycles) {
    for (u32 cycle = 0; cycle < cycles; ++cycle) {
        run_pass(a.data(), b.data(), c.data(), a.size(), threads);
        run_pass(b.data(), c.data(), a.data(), a.size(), threads);
        run_pass(c.data(), a.data(), b.data(), a.size(), threads);
    }
}

static inline u64 hash_double(u64 h, double v) {
    u64 bits;
    std::memcpy(&bits, &v, sizeof(bits));
    h ^= bits; h *= FNV_PRIME; return h;
}

static u64 checksum(const std::vector<double> &a, const std::vector<double> &b, const std::vector<double> &c) {
    u64 h = FNV_OFFSET;
    for (double v : a) h = hash_double(h, v);
    for (double v : b) h = hash_double(h, v);
    for (double v : c) h = hash_double(h, v);
    return h;
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? std::strtoull(argv[1], nullptr, 10) : 1;
    u64 n = argc > 2 ? std::strtoull(argv[2], nullptr, 10) : 24000000ULL;
    u64 warmup = argc > 3 ? std::strtoull(argv[3], nullptr, 10) : 1;
    u64 samples = argc > 4 ? std::strtoull(argv[4], nullptr, 10) : 1;
    u64 variant = argc > 5 ? std::strtoull(argv[5], nullptr, 10) : 0;
    u32 cycles = variant == 1 ? 4u : PASSES / 3;
    if (threads < 1) threads = 1;
    if (n < 1) { std::fprintf(stderr, "size must be >= 1\n"); return 2; }
    std::vector<double> a(n), b(n), c(n);
    std::vector<u64> times(samples);
    u64 sum = 0;
    for (u64 s = 0; s < warmup; ++s) {
        init_arrays(a, b, c, n);
        run_kernel(a, b, c, threads, cycles);
        sum = checksum(a, b, c);
    }
    for (u64 s = 0; s < samples; ++s) {
        init_arrays(a, b, c, n);
        const u64 t0 = now_ns();
        run_kernel(a, b, c, threads, cycles);
        const u64 t1 = now_ns();
        times[s] = t1 - t0;
        sum = checksum(a, b, c);
    }
    std::printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", static_cast<unsigned long long>(sum));
    for (u64 s = 0; s < samples; ++s) std::printf("%s%llu", s ? "," : "", static_cast<unsigned long long>(times[s]));
    std::printf("],\"threads\":%llu,\"size\":%llu}\n", static_cast<unsigned long long>(threads), static_cast<unsigned long long>(n));
    return 0;
}

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <vector>

using u64 = std::uint64_t;
using u32 = std::uint32_t;

static u64 now_ns() {
    return static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
        std::chrono::steady_clock::now().time_since_epoch()).count());
}

static u64 count_from(u32 row, u32 n, u64 cols, u64 d1, u64 d2, u64 mask) {
    if (row == n) return 1ULL;
    u64 avail = mask & ~(cols | d1 | d2);
    u64 total = 0;
    while (avail != 0) {
        const u64 bit = avail & (0ULL - avail);
        avail -= bit;
        total += count_from(row + 1, n, cols | bit, ((d1 | bit) << 1) & mask, (d2 | bit) >> 1, mask);
    }
    return total;
}

static u64 solve_code(u64 code, u32 n, u64 mask) {
    const u64 cols = code & 0x1fffffULL;
    const u64 d1 = (code >> 21) & 0x1fffffULL;
    const u64 d2 = (code >> 42) & 0x1fffffULL;
    return count_from(2, n, cols, d1, d2, mask);
}

static std::vector<u64> make_tasks(u32 n, u64 mask) {
    std::vector<u64> tasks;
    tasks.reserve(static_cast<size_t>(n) * n);
    for (u32 c1 = 0; c1 < n; ++c1) {
        const u64 b1 = 1ULL << c1;
        const u64 x1 = (b1 << 1) & mask, y1 = b1 >> 1;
        u64 avail = mask & ~(b1 | x1 | y1);
        while (avail != 0) {
            const u64 b2 = avail & (0ULL - avail);
            avail -= b2;
            const u64 cols = b1 | b2;
            const u64 d1 = ((x1 | b2) << 1) & mask;
            const u64 d2 = (y1 | b2) >> 1;
            tasks.push_back(cols | (d1 << 21) | (d2 << 42));
        }
    }
    return tasks;
}

static u64 run_once(const std::vector<u64> &tasks, u32 n, u64 mask, u64 threads) {
    if (threads <= 1) {
        u64 total = 0;
        for (u64 code : tasks) total += solve_code(code, n, mask);
        return total;
    }
    const u64 workers = std::min<u64>(threads, tasks.size());
    std::atomic<u64> next{0};
    std::vector<u64> partial(workers, 0);
    std::vector<std::thread> pool;
    pool.reserve(workers);
    for (u64 w = 0; w < workers; ++w) {
        pool.emplace_back([&, w] {
            u64 total = 0;
            for (;;) {
                const u64 idx = next.fetch_add(1, std::memory_order_relaxed);
                if (idx >= tasks.size()) break;
                total += solve_code(tasks[idx], n, mask);
            }
            partial[w] = total;
        });
    }
    for (auto &t : pool) t.join();
    u64 total = 0;
    for (u64 v : partial) total += v;
    return total;
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? std::strtoull(argv[1], nullptr, 10) : 1;
    u32 n = argc > 2 ? static_cast<u32>(std::strtoul(argv[2], nullptr, 10)) : 15;
    u64 warmup = argc > 3 ? std::strtoull(argv[3], nullptr, 10) : 1;
    u64 samples = argc > 4 ? std::strtoull(argv[4], nullptr, 10) : 1;
    if (threads < 1) threads = 1;
    if (n < 1 || n > 20) { std::fprintf(stderr, "n must be in 1..20\n"); return 2; }
    const u64 mask = (1ULL << n) - 1ULL;
    const std::vector<u64> tasks = n < 2 ? std::vector<u64>{} : make_tasks(n, mask);
    std::vector<u64> times(samples);
    u64 total = 0;
    for (u64 s = 0; s < warmup; ++s) total = n == 1 ? 1 : run_once(tasks, n, mask, threads);
    for (u64 s = 0; s < samples; ++s) {
        const u64 t0 = now_ns();
        total = n == 1 ? 1 : run_once(tasks, n, mask, threads);
        const u64 t1 = now_ns();
        times[s] = t1 - t0;
    }
    std::printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", static_cast<unsigned long long>(total));
    for (u64 s = 0; s < samples; ++s) std::printf("%s%llu", s ? "," : "", static_cast<unsigned long long>(times[s]));
    std::printf("],\"threads\":%llu,\"size\":%u}\n", static_cast<unsigned long long>(threads), n);
    return 0;
}

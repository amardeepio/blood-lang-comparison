#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <utility>
#include <vector>

using u64 = std::uint64_t;
constexpr u64 FNV_OFFSET = 14695981039346656037ULL, FNV_PRIME = 1099511628211ULL;
constexpr u64 KEY_SEED = 0x123456789abcdef0ULL;

static u64 now_ns() {
    return static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
        std::chrono::steady_clock::now().time_since_epoch()).count());
}
static inline u64 mix64(u64 z) {
    z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
    z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
    return z ^ (z >> 31);
}
static inline u64 key_at(u64 i) { return mix64(KEY_SEED + i * 0x9e3779b97f4a7c15ULL); }

static void merge_runs(const u64 *a, u64 na, const u64 *b, u64 nb, u64 *out) {
    u64 i = 0, j = 0, k = 0;
    while (i < na && j < nb) out[k++] = (a[i] <= b[j]) ? a[i++] : b[j++];
    while (i < na) out[k++] = a[i++];
    while (j < nb) out[k++] = b[j++];
}

static std::vector<u64> sort_chunk(const std::vector<u64> &input, u64 start, u64 end) {
    const u64 len = end - start;
    std::vector<u64> a(len), b(len);
    std::copy(input.begin() + static_cast<std::ptrdiff_t>(start), input.begin() + static_cast<std::ptrdiff_t>(end), a.begin());
    u64 *src = a.data(), *dst = b.data();
    for (u64 width = 1; width < len; width *= 2) {
        for (u64 left = 0; left < len; left += 2 * width) {
            const u64 mid = std::min(left + width, len), right = std::min(left + 2 * width, len);
            merge_runs(src + left, mid - left, src + mid, right - mid, dst + left);
        }
        std::swap(src, dst);
    }
    if (src == a.data()) return a;
    return b;
}

static std::vector<u64> parallel_sort(const std::vector<u64> &input, u64 threads) {
    const u64 n = input.size();
    const u64 workers = std::min(threads, n);
    if (workers <= 1) return sort_chunk(input, 0, n);
    std::vector<std::vector<u64>> runs(workers);
    std::vector<std::thread> pool;
    pool.reserve(workers);
    for (u64 w = 0; w < workers; ++w) {
        const u64 start = (w * n) / workers, end = ((w + 1) * n) / workers;
        pool.emplace_back([&, w, start, end] { runs[w] = sort_chunk(input, start, end); });
    }
    for (auto &t : pool) t.join();
    while (runs.size() > 1) {
        std::vector<std::vector<u64>> next;
        next.reserve((runs.size() + 1) / 2);
        for (size_t r = 0; r < runs.size(); r += 2) {
            if (r + 1 == runs.size()) { next.push_back(std::move(runs[r])); continue; }
            std::vector<u64> merged(runs[r].size() + runs[r + 1].size());
            merge_runs(runs[r].data(), runs[r].size(), runs[r + 1].data(), runs[r + 1].size(), merged.data());
            next.push_back(std::move(merged));
        }
        runs = std::move(next);
    }
    return std::move(runs[0]);
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? std::strtoull(argv[1], nullptr, 10) : 1;
    u64 n = argc > 2 ? std::strtoull(argv[2], nullptr, 10) : (1ULL << 22);
    u64 warmup = argc > 3 ? std::strtoull(argv[3], nullptr, 10) : 1;
    u64 samples = argc > 4 ? std::strtoull(argv[4], nullptr, 10) : 1;
    if (threads < 1) threads = 1;
    if (n < 1) { std::fprintf(stderr, "n must be >= 1\n"); return 2; }
    std::vector<u64> keys(n);
    for (u64 i = 0; i < n; ++i) keys[i] = key_at(i);
    for (u64 s = 0; s < warmup; ++s) { auto r = parallel_sort(keys, threads); (void)r; }
    std::vector<u64> times(samples);
    std::vector<u64> sorted;
    for (u64 s = 0; s < samples; ++s) {
        const u64 t0 = now_ns();
        sorted = parallel_sort(keys, threads);
        const u64 t1 = now_ns();
        times[s] = t1 - t0;
    }
    u64 h = FNV_OFFSET;
    for (u64 i = 0; i < n; ++i) {
        if (i > 0 && sorted[i - 1] > sorted[i]) { std::fprintf(stderr, "sort order check failed\n"); return 3; }
        h ^= sorted[i]; h *= FNV_PRIME;
    }
    std::printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", static_cast<unsigned long long>(h));
    for (u64 s = 0; s < samples; ++s) std::printf("%s%llu", s ? "," : "", static_cast<unsigned long long>(times[s]));
    std::printf("],\"threads\":%llu,\"size\":%llu}\n", static_cast<unsigned long long>(threads), static_cast<unsigned long long>(size_t(n)));
    return 0;
}

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <vector>

using u64 = std::uint64_t;
constexpr u64 RECORD_LEN = 11, DIGITS = 10, VALUE_MOD = 10000000000ULL;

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

static void init_records(std::vector<unsigned char> &buf, u64 size) {
    for (u64 i = 0; i < size; ++i) {
        u64 x = mix64(i ^ 0x13198a2e03707344ULL) % VALUE_MOD;
        unsigned char *rec = buf.data() + i * RECORD_LEN;
        for (u64 j = DIGITS; j > 0; --j) {
            rec[j - 1] = static_cast<unsigned char>('0' + (x % 10ULL));
            x /= 10ULL;
        }
        rec[DIGITS] = '\n';
    }
}

static u64 parse_region(const unsigned char *buf, u64 start, u64 end) {
    u64 total = 0;
    for (u64 i = start; i < end; ++i) {
        const unsigned char *rec = buf + i * RECORD_LEN;
        u64 value = 0;
        for (u64 j = 0; j < DIGITS; ++j) value = value * 10ULL + static_cast<u64>(rec[j] - '0');
        total += value;
    }
    return total;
}

static u64 run_once(const std::vector<unsigned char> &buf, u64 size, u64 threads) {
    if (threads <= 1) return parse_region(buf.data(), 0, size);
    const u64 workers = std::min(threads, size);
    std::vector<u64> partial(workers, 0);
    std::vector<std::thread> pool;
    pool.reserve(workers);
    for (u64 w = 0; w < workers; ++w) {
        const u64 start = (w * size) / workers, end = ((w + 1) * size) / workers;
        pool.emplace_back([&, w, start, end] { partial[w] = parse_region(buf.data(), start, end); });
    }
    for (auto &t : pool) t.join();
    u64 total = 0;
    for (u64 v : partial) total += v;
    return total;
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? std::strtoull(argv[1], nullptr, 10) : 1;
    u64 size = argc > 2 ? std::strtoull(argv[2], nullptr, 10) : 12000000ULL;
    u64 warmup = argc > 3 ? std::strtoull(argv[3], nullptr, 10) : 1;
    u64 samples = argc > 4 ? std::strtoull(argv[4], nullptr, 10) : 1;
    if (threads < 1) threads = 1;
    if (size < 1) { std::fprintf(stderr, "size must be >= 1\n"); return 2; }
    std::vector<unsigned char> buf(static_cast<size_t>(size * RECORD_LEN));
    init_records(buf, size);
    for (u64 s = 0; s < warmup; ++s) run_once(buf, size, threads);
    std::vector<u64> times(samples);
    u64 sum = 0;
    for (u64 s = 0; s < samples; ++s) {
        const u64 t0 = now_ns();
        sum = run_once(buf, size, threads);
        const u64 t1 = now_ns();
        times[s] = t1 - t0;
    }
    std::printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", static_cast<unsigned long long>(sum));
    for (u64 s = 0; s < samples; ++s) std::printf("%s%llu", s ? "," : "", static_cast<unsigned long long>(times[s]));
    std::printf("],\"threads\":%llu,\"size\":%llu}\n", static_cast<unsigned long long>(threads), static_cast<unsigned long long>(size));
    return 0;
}

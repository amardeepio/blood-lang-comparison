#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <thread>
#include <vector>

using u64 = std::uint64_t;
constexpr u64 FNV_OFFSET = 14695981039346656037ULL, FNV_PRIME = 1099511628211ULL;
constexpr int BODIES = 5;
constexpr u64 STEPS = 1000000ULL;
constexpr double DT = 0.01;
constexpr double PI = 3.141592653589793;
constexpr double SOLAR_MASS = 4.0 * PI * PI;
constexpr double DAYS_PER_YEAR = 365.24;

struct System {
    double x[BODIES], y[BODIES], z[BODIES], vx[BODIES], vy[BODIES], vz[BODIES], mass[BODIES];
};

static u64 now_ns() {
    return static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
        std::chrono::steady_clock::now().time_since_epoch()).count());
}

static System initial_system() {
    System s = {
        {0.0, 4.84143144246472090e+00, 8.34336671824457987e+00, 1.28943695621391310e+01, 1.53796971148509165e+01},
        {0.0, -1.16032004402742839e+00, 4.12479856412430479e+00, -1.51111514016986312e+01, -2.59193146099879641e+01},
        {0.0, -1.03622044471123109e-01, -4.03523417114321381e-01, -2.23307578892655734e-01, 1.79258772950371181e-01},
        {0.0, 1.66007664274403694e-03 * DAYS_PER_YEAR, -2.76742510726862411e-03 * DAYS_PER_YEAR, 2.96460137564761618e-03 * DAYS_PER_YEAR, 2.68067772490389322e-03 * DAYS_PER_YEAR},
        {0.0, 7.69901118419740425e-03 * DAYS_PER_YEAR, 4.99852801234917238e-03 * DAYS_PER_YEAR, 2.37847173959480950e-03 * DAYS_PER_YEAR, 1.62824170038242295e-03 * DAYS_PER_YEAR},
        {0.0, -6.90460016972063023e-05 * DAYS_PER_YEAR, 2.30417297573763929e-05 * DAYS_PER_YEAR, -2.96589568540237556e-05 * DAYS_PER_YEAR, -9.51592254519715870e-05 * DAYS_PER_YEAR},
        {SOLAR_MASS, 9.54791938424326609e-04 * SOLAR_MASS, 2.85885980666130812e-04 * SOLAR_MASS, 4.36624404335156298e-05 * SOLAR_MASS, 5.15138902046611451e-05 * SOLAR_MASS}
    };
    double px = 0.0, py = 0.0, pz = 0.0;
    for (int i = 0; i < BODIES; ++i) {
        px += s.vx[i] * s.mass[i]; py += s.vy[i] * s.mass[i]; pz += s.vz[i] * s.mass[i];
    }
    s.vx[0] = -px / SOLAR_MASS; s.vy[0] = -py / SOLAR_MASS; s.vz[0] = -pz / SOLAR_MASS;
    return s;
}

static void advance(System &s, u64 steps) {
    for (u64 step = 0; step < steps; ++step) {
        for (int i = 0; i < BODIES; ++i) {
            const double xi = s.x[i], yi = s.y[i], zi = s.z[i], mi = s.mass[i];
            for (int j = i + 1; j < BODIES; ++j) {
                const double dx = xi - s.x[j], dy = yi - s.y[j], dz = zi - s.z[j];
                const double dsquared = dx * dx + dy * dy + dz * dz;
                const double distance = std::sqrt(dsquared);
                const double mag = DT / (dsquared * distance);
                const double mjm = s.mass[j] * mag, mim = mi * mag;
                s.vx[i] -= dx * mjm; s.vy[i] -= dy * mjm; s.vz[i] -= dz * mjm;
                s.vx[j] += dx * mim; s.vy[j] += dy * mim; s.vz[j] += dz * mim;
            }
        }
        for (int i = 0; i < BODIES; ++i) {
            s.x[i] += DT * s.vx[i]; s.y[i] += DT * s.vy[i]; s.z[i] += DT * s.vz[i];
        }
    }
}

static void run_once(std::vector<System> &systems, const System &init, u64 size, u64 threads, u64 steps) {
    const u64 workers = std::min(threads, size);
    if (workers <= 1) {
        for (u64 i = 0; i < size; ++i) { systems[i] = init; advance(systems[i], steps); }
        return;
    }
    std::vector<std::thread> pool;
    pool.reserve(workers);
    for (u64 w = 0; w < workers; ++w) {
        const u64 start = (w * size) / workers, end = ((w + 1) * size) / workers;
        pool.emplace_back([&, start, end, steps] {
            for (u64 i = start; i < end; ++i) { systems[i] = init; advance(systems[i], steps); }
        });
    }
    for (auto &t : pool) t.join();
}

static inline u64 hash_double(u64 h, double v) {
    u64 bits;
    std::memcpy(&bits, &v, sizeof(bits));
    h ^= bits; h *= FNV_PRIME; return h;
}

static u64 checksum(const std::vector<System> &systems) {
    u64 total = 0;
    for (const System &s : systems) {
        u64 h = FNV_OFFSET;
        for (int i = 0; i < BODIES; ++i) h = hash_double(h, s.x[i]);
        for (int i = 0; i < BODIES; ++i) h = hash_double(h, s.y[i]);
        for (int i = 0; i < BODIES; ++i) h = hash_double(h, s.z[i]);
        for (int i = 0; i < BODIES; ++i) h = hash_double(h, s.vx[i]);
        for (int i = 0; i < BODIES; ++i) h = hash_double(h, s.vy[i]);
        for (int i = 0; i < BODIES; ++i) h = hash_double(h, s.vz[i]);
        total += h;
    }
    return total;
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? std::strtoull(argv[1], nullptr, 10) : 1;
    u64 size = argc > 2 ? std::strtoull(argv[2], nullptr, 10) : 32;
    u64 warmup = argc > 3 ? std::strtoull(argv[3], nullptr, 10) : 1;
    u64 samples = argc > 4 ? std::strtoull(argv[4], nullptr, 10) : 1;
    u64 variant = argc > 5 ? std::strtoull(argv[5], nullptr, 10) : 0;
    u64 steps = variant == 1 ? 50000ULL : STEPS;
    if (threads < 1) threads = 1;
    if (size < 1) { std::fprintf(stderr, "size must be >= 1\n"); return 2; }
    const System init = initial_system();
    std::vector<System> systems(size);
    for (u64 s = 0; s < warmup; ++s) run_once(systems, init, size, threads, steps);
    std::vector<u64> times(samples);
    for (u64 s = 0; s < samples; ++s) {
        const u64 t0 = now_ns();
        run_once(systems, init, size, threads, steps);
        const u64 t1 = now_ns();
        times[s] = t1 - t0;
    }
    const u64 sum = checksum(systems);
    std::printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", static_cast<unsigned long long>(sum));
    for (u64 s = 0; s < samples; ++s) std::printf("%s%llu", s ? "," : "", static_cast<unsigned long long>(times[s]));
    std::printf("],\"threads\":%llu,\"size\":%llu}\n", static_cast<unsigned long long>(threads), static_cast<unsigned long long>(size));
    return 0;
}

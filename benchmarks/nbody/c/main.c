#include <math.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

typedef uint64_t u64;

#define FNV_OFFSET 14695981039346656037ULL
#define FNV_PRIME 1099511628211ULL
#define BODIES 5u
#define STEPS 1000000ULL
#define DT 0.01
#define PI 3.141592653589793
#define SOLAR_MASS (4.0 * PI * PI)
#define DAYS_PER_YEAR 365.24

typedef struct {
    double x[BODIES], y[BODIES], z[BODIES];
    double vx[BODIES], vy[BODIES], vz[BODIES];
    double mass[BODIES];
} System;

static u64 now_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC_RAW, &ts);
    return (u64)ts.tv_sec * 1000000000ULL + (u64)ts.tv_nsec;
}

static System initial_system(void) {
    System s = {
        .x = {0.0, 4.84143144246472090e+00, 8.34336671824457987e+00, 1.28943695621391310e+01, 1.53796971148509165e+01},
        .y = {0.0, -1.16032004402742839e+00, 4.12479856412430479e+00, -1.51111514016986312e+01, -2.59193146099879641e+01},
        .z = {0.0, -1.03622044471123109e-01, -4.03523417114321381e-01, -2.23307578892655734e-01, 1.79258772950371181e-01},
        .vx = {0.0, 1.66007664274403694e-03 * DAYS_PER_YEAR, -2.76742510726862411e-03 * DAYS_PER_YEAR, 2.96460137564761618e-03 * DAYS_PER_YEAR, 2.68067772490389322e-03 * DAYS_PER_YEAR},
        .vy = {0.0, 7.69901118419740425e-03 * DAYS_PER_YEAR, 4.99852801234917238e-03 * DAYS_PER_YEAR, 2.37847173959480950e-03 * DAYS_PER_YEAR, 1.62824170038242295e-03 * DAYS_PER_YEAR},
        .vz = {0.0, -6.90460016972063023e-05 * DAYS_PER_YEAR, 2.30417297573763929e-05 * DAYS_PER_YEAR, -2.96589568540237556e-05 * DAYS_PER_YEAR, -9.51592254519715870e-05 * DAYS_PER_YEAR},
        .mass = {SOLAR_MASS, 9.54791938424326609e-04 * SOLAR_MASS, 2.85885980666130812e-04 * SOLAR_MASS, 4.36624404335156298e-05 * SOLAR_MASS, 5.15138902046611451e-05 * SOLAR_MASS},
    };
    double px = 0.0, py = 0.0, pz = 0.0;
    for (unsigned i = 0; i < BODIES; i++) {
        px += s.vx[i] * s.mass[i];
        py += s.vy[i] * s.mass[i];
        pz += s.vz[i] * s.mass[i];
    }
    s.vx[0] = -px / SOLAR_MASS;
    s.vy[0] = -py / SOLAR_MASS;
    s.vz[0] = -pz / SOLAR_MASS;
    return s;
}

static void advance(System *s, u64 steps) {
    double *x = s->x, *y = s->y, *z = s->z;
    double *vx = s->vx, *vy = s->vy, *vz = s->vz;
    double *mass = s->mass;
    for (u64 step = 0; step < steps; step++) {
        for (unsigned i = 0; i < BODIES; i++) {
            double xi = x[i], yi = y[i], zi = z[i];
            double mi = mass[i];
            for (unsigned j = i + 1; j < BODIES; j++) {
                double dx = xi - x[j];
                double dy = yi - y[j];
                double dz = zi - z[j];
                double dsquared = dx * dx + dy * dy + dz * dz;
                double distance = sqrt(dsquared);
                double mag = DT / (dsquared * distance);
                double mjm = mass[j] * mag;
                double mim = mi * mag;
                vx[i] -= dx * mjm;
                vy[i] -= dy * mjm;
                vz[i] -= dz * mjm;
                vx[j] += dx * mim;
                vy[j] += dy * mim;
                vz[j] += dz * mim;
            }
        }
        for (unsigned i = 0; i < BODIES; i++) {
            x[i] += DT * vx[i];
            y[i] += DT * vy[i];
            z[i] += DT * vz[i];
        }
    }
}

typedef struct {
    System *systems;
    u64 start;
    u64 end;
    System init;
    u64 steps;
} Worker;

static void *worker_main(void *arg) {
    Worker *w = (Worker *)arg;
    u64 steps = w->init.x[0] == -0.0 ? STEPS : STEPS;
    (void)steps;
    for (u64 i = w->start; i < w->end; i++) {
        w->systems[i] = w->init;
        advance(&w->systems[i], w->steps);
    }
    return NULL;
}

static void run_once(System *systems, const System *init, u64 size, u64 threads, u64 steps) {
    if (threads <= 1) {
        for (u64 i = 0; i < size; i++) {
            systems[i] = *init;
            advance(&systems[i], steps);
        }
        return;
    }
    u64 workers = threads < size ? threads : size;
    pthread_t *tids = (pthread_t *)malloc((size_t)workers * sizeof(pthread_t));
    Worker *ws = (Worker *)malloc((size_t)workers * sizeof(Worker));
    if (!tids || !ws) { fprintf(stderr, "allocation failed\n"); exit(2); }
    for (u64 w = 0; w < workers; w++) {
        ws[w].systems = systems;
        ws[w].init = *init;
        ws[w].steps = steps;
        ws[w].start = (w * size) / workers;
        ws[w].end = ((w + 1) * size) / workers;
        int rc = pthread_create(&tids[w], NULL, worker_main, &ws[w]);
        if (rc != 0) { fprintf(stderr, "pthread_create failed: %d\n", rc); exit(2); }
    }
    for (u64 w = 0; w < workers; w++) pthread_join(tids[w], NULL);
    free(tids);
    free(ws);
}

static inline u64 hash_double(u64 h, double v) {
    u64 bits;
    memcpy(&bits, &v, sizeof(bits));
    h ^= bits;
    h *= FNV_PRIME;
    return h;
}

static u64 checksum(const System *systems, u64 size) {
    u64 total = 0;
    for (u64 k = 0; k < size; k++) {
        const System *s = &systems[k];
        u64 h = FNV_OFFSET;
        for (unsigned i = 0; i < BODIES; i++) h = hash_double(h, s->x[i]);
        for (unsigned i = 0; i < BODIES; i++) h = hash_double(h, s->y[i]);
        for (unsigned i = 0; i < BODIES; i++) h = hash_double(h, s->z[i]);
        for (unsigned i = 0; i < BODIES; i++) h = hash_double(h, s->vx[i]);
        for (unsigned i = 0; i < BODIES; i++) h = hash_double(h, s->vy[i]);
        for (unsigned i = 0; i < BODIES; i++) h = hash_double(h, s->vz[i]);
        total += h;
    }
    return total;
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? strtoull(argv[1], NULL, 10) : 1;
    u64 size = argc > 2 ? strtoull(argv[2], NULL, 10) : 32;
    u64 warmup = argc > 3 ? strtoull(argv[3], NULL, 10) : 1;
    u64 samples = argc > 4 ? strtoull(argv[4], NULL, 10) : 1;
    u64 variant = argc > 5 ? strtoull(argv[5], NULL, 10) : 0;
    u64 steps = variant == 1 ? 50000ULL : STEPS;
    if (threads < 1) threads = 1;
    if (size < 1) { fprintf(stderr, "size must be >= 1\n"); return 2; }
    System init = initial_system();
    System *systems = (System *)malloc((size_t)size * sizeof(System));
    u64 *times = (u64 *)malloc((size_t)samples * sizeof(u64));
    if (!systems || !times) { fprintf(stderr, "allocation failed\n"); return 2; }
    for (u64 s = 0; s < warmup; s++) run_once(systems, &init, size, threads, steps);
    for (u64 s = 0; s < samples; s++) {
        u64 t0 = now_ns();
        run_once(systems, &init, size, threads, steps);
        u64 t1 = now_ns();
        times[s] = t1 - t0;
    }
    u64 sum = checksum(systems, size);
    printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", (unsigned long long)sum);
    for (u64 s = 0; s < samples; s++) printf("%s%llu", s ? "," : "", (unsigned long long)times[s]);
    printf("],\"threads\":%llu,\"size\":%llu}\n", (unsigned long long)threads, (unsigned long long)size);
    free(systems); free(times);
    return 0;
}

#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

typedef uint64_t u64;

#define FNV_OFFSET 14695981039346656037ULL
#define FNV_PRIME 1099511628211ULL
#define MAX_ITER 2000u

static u64 now_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC_RAW, &ts);
    return (u64)ts.tv_sec * 1000000000ULL + (u64)ts.tv_nsec;
}

static inline u64 min_u64(u64 a, u64 b) { return a < b ? a : b; }

static void mandel_rows(uint32_t *out, u64 n, u64 row0, u64 rows) {
    const double y_scale = 3.0 / (double)(n > 1 ? n - 1 : 1);
    const double x_scale = 3.0 / (double)(n > 1 ? n - 1 : 1);
    for (u64 local = 0; local < rows; local++) {
        u64 y = row0 + local;
        double ci = (double)y * y_scale - 1.5;
        uint32_t *orow = out + y * n;
        for (u64 x = 0; x < n; x++) {
            double cr = (double)x * x_scale - 2.0;
            double zr = 0.0, zi = 0.0;
            u64 iter = 0;
            while (iter < MAX_ITER) {
                double zr2 = zr * zr;
                double zi2 = zi * zi;
                if (zr2 + zi2 > 4.0) break;
                double next_zr = zr2 - zi2 + cr;
                double next_zi = 2.0 * zr * zi + ci;
                zr = next_zr;
                zi = next_zi;
                iter++;
            }
            orow[x] = (uint32_t)iter;
        }
    }
}

typedef struct {
    uint32_t *out;
    u64 n;
    u64 row0;
    u64 rows;
} Worker;

static void *worker_main(void *arg) {
    Worker *w = (Worker *)arg;
    if (w->rows > 0) mandel_rows(w->out, w->n, w->row0, w->rows);
    return NULL;
}

static void run_once(uint32_t *out, u64 n, u64 threads) {
    u64 workers = min_u64(threads, n);
    if (workers <= 1) {
        mandel_rows(out, n, 0, n);
        return;
    }
    pthread_t *tids = (pthread_t *)malloc((size_t)workers * sizeof(pthread_t));
    Worker *ws = (Worker *)malloc((size_t)workers * sizeof(Worker));
    if (!tids || !ws) { fprintf(stderr, "allocation failed\n"); exit(2); }
    for (u64 w = 0; w < workers; w++) {
        ws[w].out = out;
        ws[w].n = n;
        ws[w].row0 = (w * n) / workers;
        ws[w].rows = ((w + 1) * n) / workers - ws[w].row0;
        int rc = pthread_create(&tids[w], NULL, worker_main, &ws[w]);
        if (rc != 0) { fprintf(stderr, "pthread_create failed: %d\n", rc); exit(2); }
    }
    for (u64 w = 0; w < workers; w++) pthread_join(tids[w], NULL);
    free(tids);
    free(ws);
}

static u64 checksum(const uint32_t *out, u64 n) {
    u64 total = 0;
    for (u64 y = 0; y < n; y++) {
        u64 h = FNV_OFFSET;
        const uint32_t *row = out + y * n;
        for (u64 x = 0; x < n; x++) {
            h ^= (u64)row[x];
            h *= FNV_PRIME;
        }
        total += h;
    }
    return total;
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? strtoull(argv[1], NULL, 10) : 1;
    u64 n = argc > 2 ? strtoull(argv[2], NULL, 10) : 1600;
    u64 warmup = argc > 3 ? strtoull(argv[3], NULL, 10) : 1;
    u64 samples = argc > 4 ? strtoull(argv[4], NULL, 10) : 1;
    if (threads < 1) threads = 1;
    if (n < 1) { fprintf(stderr, "n must be >= 1\n"); return 2; }
    uint32_t *out = (uint32_t *)malloc((size_t)n * (size_t)n * sizeof(uint32_t));
    u64 *times = (u64 *)malloc((size_t)samples * sizeof(u64));
    if (!out || !times) { fprintf(stderr, "allocation failed\n"); return 2; }
    for (u64 s = 0; s < warmup; s++) run_once(out, n, threads);
    for (u64 s = 0; s < samples; s++) {
        u64 t0 = now_ns();
        run_once(out, n, threads);
        u64 t1 = now_ns();
        times[s] = t1 - t0;
    }
    u64 sum = checksum(out, n);
    printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", (unsigned long long)sum);
    for (u64 s = 0; s < samples; s++) printf("%s%llu", s ? "," : "", (unsigned long long)times[s]);
    printf("],\"threads\":%llu,\"size\":%llu}\n", (unsigned long long)threads, (unsigned long long)n);
    free(out); free(times);
    return 0;
}

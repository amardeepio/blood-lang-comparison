#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

typedef uint64_t u64;
typedef uint32_t u32;

#define PASSES 48u
#define SCALAR 1.25
#define FNV_OFFSET 14695981039346656037ULL
#define FNV_PRIME 1099511628211ULL

static u64 now_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC_RAW, &ts);
    return (u64)ts.tv_sec * 1000000000ULL + (u64)ts.tv_nsec;
}

static void *xmalloc(size_t n) {
    void *p = malloc(n);
    if (!p) { fprintf(stderr, "allocation failed\n"); exit(2); }
    return p;
}

static void init_arrays(double *a, double *b, double *c, u64 n) {
    for (u64 i = 0; i < n; i++) {
        a[i] = (double)(i % 1000ULL) * 0.125;
        b[i] = (double)((i * 7ULL) % 1000ULL) * 0.25;
        c[i] = (double)((i * 13ULL) % 1000ULL) * 0.5;
    }
}

typedef struct {
    double *dst;
    const double *s1;
    const double *s2;
    u64 start;
    u64 end;
} Worker;

static void triad_range(double *dst, const double *s1, const double *s2, u64 start, u64 end) {
    for (u64 i = start; i < end; i++) dst[i] = s1[i] + SCALAR * s2[i];
}

static void *worker_main(void *arg) {
    Worker *w = (Worker *)arg;
    triad_range(w->dst, w->s1, w->s2, w->start, w->end);
    return NULL;
}

static void run_pass(double *dst, const double *s1, const double *s2, u64 n, u64 threads) {
    if (threads <= 1) { triad_range(dst, s1, s2, 0, n); return; }
    u64 workers = threads < n ? threads : n;
    pthread_t *tids = (pthread_t *)xmalloc((size_t)workers * sizeof(pthread_t));
    Worker *ws = (Worker *)xmalloc((size_t)workers * sizeof(Worker));
    for (u64 w = 0; w < workers; w++) {
        ws[w].dst = dst; ws[w].s1 = s1; ws[w].s2 = s2;
        ws[w].start = (w * n) / workers;
        ws[w].end = ((w + 1) * n) / workers;
        int rc = pthread_create(&tids[w], NULL, worker_main, &ws[w]);
        if (rc != 0) { fprintf(stderr, "pthread_create failed: %d\n", rc); exit(2); }
    }
    for (u64 w = 0; w < workers; w++) pthread_join(tids[w], NULL);
    free(tids); free(ws);
}

static void run_kernel(double *a, double *b, double *c, u64 n, u64 threads, u64 cycles) {
    for (u64 pass = 0; pass < cycles; pass++) {
        run_pass(a, b, c, n, threads);
        run_pass(b, c, a, n, threads);
        run_pass(c, a, b, n, threads);
    }
}

static u64 hash_double(u64 h, double v) {
    u64 bits;
    memcpy(&bits, &v, sizeof(bits));
    h ^= bits;
    h *= FNV_PRIME;
    return h;
}

static u64 checksum(const double *a, const double *b, const double *c, u64 n) {
    u64 h = FNV_OFFSET;
    for (u64 i = 0; i < n; i++) h = hash_double(h, a[i]);
    for (u64 i = 0; i < n; i++) h = hash_double(h, b[i]);
    for (u64 i = 0; i < n; i++) h = hash_double(h, c[i]);
    return h;
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? strtoull(argv[1], NULL, 10) : 1;
    u64 n = argc > 2 ? strtoull(argv[2], NULL, 10) : 24000000ULL;
    u64 warmup = argc > 3 ? strtoull(argv[3], NULL, 10) : 1;
    u64 samples = argc > 4 ? strtoull(argv[4], NULL, 10) : 1;
    u64 variant = argc > 5 ? strtoull(argv[5], NULL, 10) : 0;
    u64 cycles = variant == 1 ? 4ULL : PASSES / 3;
    if (threads < 1) threads = 1;
    if (n < 1) { fprintf(stderr, "size must be >= 1\n"); return 2; }
    double *a = (double *)xmalloc((size_t)n * sizeof(double));
    double *b = (double *)xmalloc((size_t)n * sizeof(double));
    double *c = (double *)xmalloc((size_t)n * sizeof(double));
    u64 *times = (u64 *)xmalloc((size_t)samples * sizeof(u64));
    u64 sum = 0;
    for (u64 s = 0; s < warmup; s++) {
        init_arrays(a, b, c, n);
        run_kernel(a, b, c, n, threads, cycles);
        sum = checksum(a, b, c, n);
    }
    for (u64 s = 0; s < samples; s++) {
        init_arrays(a, b, c, n);
        u64 t0 = now_ns();
        run_kernel(a, b, c, n, threads, cycles);
        u64 t1 = now_ns();
        times[s] = t1 - t0;
        sum = checksum(a, b, c, n);
    }
    printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", (unsigned long long)sum);
    for (u64 s = 0; s < samples; s++) printf("%s%llu", s ? "," : "", (unsigned long long)times[s]);
    printf("],\"threads\":%llu,\"size\":%llu}\n", (unsigned long long)threads, (unsigned long long)n);
    free(a); free(b); free(c); free(times);
    return 0;
}

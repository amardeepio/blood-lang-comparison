#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

typedef uint64_t u64;

#define FNV_OFFSET 14695981039346656037ULL
#define FNV_PRIME 1099511628211ULL
#define NUM_BASE 100000000000ULL
#define NUM_SPAN 899999999999ULL

static u64 now_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC_RAW, &ts);
    return (u64)ts.tv_sec * 1000000000ULL + (u64)ts.tv_nsec;
}

static inline u64 mix64(u64 z) {
    z += 0x9e3779b97f4a7c15ULL;
    z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
    z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
    return z ^ (z >> 31);
}

static inline u64 number_at(u64 index) {
    u64 r = mix64(index ^ 0x243f6a8885a308d3ULL);
    return (NUM_BASE + (r % NUM_SPAN)) | 1ULL;
}

static inline u64 hash_factor(u64 h, u64 factor) {
    h ^= factor;
    h *= FNV_PRIME;
    return h;
}

static u64 factor_hash(u64 n) {
    u64 h = FNV_OFFSET;
    while ((n & 1ULL) == 0) {
        h = hash_factor(h, 2);
        n >>= 1;
    }
    while (n % 3ULL == 0) {
        h = hash_factor(h, 3);
        n /= 3ULL;
    }
    u64 d = 5;
    u64 step = 2;
    while (d * d <= n) {
        while (n % d == 0) {
            h = hash_factor(h, d);
            n /= d;
        }
        d += step;
        step = 6 - step;
    }
    if (n > 1) h = hash_factor(h, n);
    return h;
}

typedef struct {
    u64 *hashes;
    u64 start;
    u64 end;
} Worker;

static void *worker_main(void *arg) {
    Worker *w = (Worker *)arg;
    for (u64 i = w->start; i < w->end; i++) {
        w->hashes[i] = factor_hash(number_at(i));
    }
    return NULL;
}

static void run_once(u64 *hashes, u64 size, u64 threads) {
    if (threads <= 1) {
        for (u64 i = 0; i < size; i++) hashes[i] = factor_hash(number_at(i));
        return;
    }
    u64 workers = threads < size ? threads : size;
    pthread_t *tids = (pthread_t *)malloc((size_t)workers * sizeof(pthread_t));
    Worker *ws = (Worker *)malloc((size_t)workers * sizeof(Worker));
    if (!tids || !ws) { fprintf(stderr, "allocation failed\n"); exit(2); }
    for (u64 w = 0; w < workers; w++) {
        ws[w].hashes = hashes;
        ws[w].start = (w * size) / workers;
        ws[w].end = ((w + 1) * size) / workers;
        int rc = pthread_create(&tids[w], NULL, worker_main, &ws[w]);
        if (rc != 0) { fprintf(stderr, "pthread_create failed: %d\n", rc); exit(2); }
    }
    for (u64 w = 0; w < workers; w++) pthread_join(tids[w], NULL);
    free(tids);
    free(ws);
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? strtoull(argv[1], NULL, 10) : 1;
    u64 size = argc > 2 ? strtoull(argv[2], NULL, 10) : 512;
    u64 warmup = argc > 3 ? strtoull(argv[3], NULL, 10) : 1;
    u64 samples = argc > 4 ? strtoull(argv[4], NULL, 10) : 1;
    if (threads < 1) threads = 1;
    if (size < 1) { fprintf(stderr, "size must be >= 1\n"); return 2; }
    u64 *hashes = (u64 *)malloc((size_t)size * sizeof(u64));
    u64 *times = (u64 *)malloc((size_t)samples * sizeof(u64));
    if (!hashes || !times) { fprintf(stderr, "allocation failed\n"); return 2; }
    for (u64 s = 0; s < warmup; s++) run_once(hashes, size, threads);
    for (u64 s = 0; s < samples; s++) {
        u64 t0 = now_ns();
        run_once(hashes, size, threads);
        u64 t1 = now_ns();
        times[s] = t1 - t0;
    }
    u64 sum = 0;
    for (u64 i = 0; i < size; i++) sum += hashes[i];
    printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", (unsigned long long)sum);
    for (u64 s = 0; s < samples; s++) printf("%s%llu", s ? "," : "", (unsigned long long)times[s]);
    printf("],\"threads\":%llu,\"size\":%llu}\n", (unsigned long long)threads, (unsigned long long)size);
    free(hashes); free(times);
    return 0;
}

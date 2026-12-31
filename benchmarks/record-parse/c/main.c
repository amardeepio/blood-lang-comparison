#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

typedef uint64_t u64;

#define RECORD_LEN 11u
#define DIGITS 10u
#define VALUE_MOD 10000000000ULL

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

static inline u64 mix64(u64 z) {
    z += 0x9e3779b97f4a7c15ULL;
    z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
    z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
    return z ^ (z >> 31);
}

static void init_records(unsigned char *buf, u64 size) {
    for (u64 i = 0; i < size; i++) {
        u64 x = mix64(i ^ 0x13198a2e03707344ULL) % VALUE_MOD;
        unsigned char *rec = buf + i * RECORD_LEN;
        for (unsigned j = DIGITS; j > 0; j--) {
            rec[j - 1] = (unsigned char)('0' + (x % 10ULL));
            x /= 10ULL;
        }
        rec[DIGITS] = '\n';
    }
}

static u64 parse_region(const unsigned char *buf, u64 start, u64 end) {
    u64 total = 0;
    for (u64 i = start; i < end; i++) {
        const unsigned char *rec = buf + i * RECORD_LEN;
        u64 value = 0;
        for (unsigned j = 0; j < DIGITS; j++) value = value * 10ULL + (u64)(rec[j] - '0');
        total += value;
    }
    return total;
}

typedef struct {
    const unsigned char *buf;
    u64 start;
    u64 end;
    u64 total;
} Worker;

static void *worker_main(void *arg) {
    Worker *w = (Worker *)arg;
    w->total = parse_region(w->buf, w->start, w->end);
    return NULL;
}

static u64 run_once(const unsigned char *buf, u64 size, u64 threads) {
    if (threads <= 1) return parse_region(buf, 0, size);
    u64 workers = threads < size ? threads : size;
    pthread_t *tids = (pthread_t *)xmalloc((size_t)workers * sizeof(pthread_t));
    Worker *ws = (Worker *)xmalloc((size_t)workers * sizeof(Worker));
    for (u64 w = 0; w < workers; w++) {
        ws[w].buf = buf;
        ws[w].start = (w * size) / workers;
        ws[w].end = ((w + 1) * size) / workers;
        int rc = pthread_create(&tids[w], NULL, worker_main, &ws[w]);
        if (rc != 0) { fprintf(stderr, "pthread_create failed: %d\n", rc); exit(2); }
    }
    u64 total = 0;
    for (u64 w = 0; w < workers; w++) { pthread_join(tids[w], NULL); total += ws[w].total; }
    free(tids); free(ws);
    return total;
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? strtoull(argv[1], NULL, 10) : 1;
    u64 size = argc > 2 ? strtoull(argv[2], NULL, 10) : 12000000ULL;
    u64 warmup = argc > 3 ? strtoull(argv[3], NULL, 10) : 1;
    u64 samples = argc > 4 ? strtoull(argv[4], NULL, 10) : 1;
    if (threads < 1) threads = 1;
    if (size < 1) { fprintf(stderr, "size must be >= 1\n"); return 2; }
    unsigned char *buf = (unsigned char *)xmalloc((size_t)size * RECORD_LEN);
    u64 *times = (u64 *)xmalloc((size_t)samples * sizeof(u64));
    init_records(buf, size);
    for (u64 s = 0; s < warmup; s++) run_once(buf, size, threads);
    u64 sum = 0;
    for (u64 s = 0; s < samples; s++) {
        u64 t0 = now_ns();
        sum = run_once(buf, size, threads);
        u64 t1 = now_ns();
        times[s] = t1 - t0;
    }
    printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", (unsigned long long)sum);
    for (u64 s = 0; s < samples; s++) printf("%s%llu", s ? "," : "", (unsigned long long)times[s]);
    printf("],\"threads\":%llu,\"size\":%llu}\n", (unsigned long long)threads, (unsigned long long)size);
    free(buf); free(times);
    return 0;
}

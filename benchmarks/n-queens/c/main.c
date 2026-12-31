#include <pthread.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

typedef uint64_t u64;
typedef uint32_t u32;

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

static u64 count_from(u32 row, u32 n, u64 cols, u64 d1, u64 d2, u64 mask) {
    if (row == n) return 1ULL;
    u64 avail = mask & ~(cols | d1 | d2);
    u64 total = 0;
    while (avail != 0) {
        u64 bit = avail & (0ULL - avail);
        avail -= bit;
        total += count_from(row + 1, n, cols | bit, ((d1 | bit) << 1) & mask, (d2 | bit) >> 1, mask);
    }
    return total;
}

static u64 solve_code(u64 code, u32 n, u64 mask) {
    u64 cols = code & 0x1fffffULL;
    u64 d1 = (code >> 21) & 0x1fffffULL;
    u64 d2 = (code >> 42) & 0x1fffffULL;
    return count_from(2, n, cols, d1, d2, mask);
}

static u64 make_tasks(u64 *tasks, u32 n, u64 mask) {
    u64 count = 0;
    for (u32 c1 = 0; c1 < n; c1++) {
        u64 b1 = 1ULL << c1;
        u64 x1 = (b1 << 1) & mask;
        u64 y1 = b1 >> 1;
        u64 avail = mask & ~(b1 | x1 | y1);
        while (avail != 0) {
            u64 b2 = avail & (0ULL - avail);
            avail -= b2;
            u64 cols = b1 | b2;
            u64 d1 = ((x1 | b2) << 1) & mask;
            u64 d2 = (y1 | b2) >> 1;
            tasks[count++] = cols | (d1 << 21) | (d2 << 42);
        }
    }
    return count;
}

typedef struct {
    const u64 *tasks;
    u64 count;
    u32 n;
    u64 mask;
    _Atomic u64 next;
} Shared;

typedef struct {
    Shared *shared;
    u64 total;
} Worker;

static void *worker_main(void *arg) {
    Worker *w = (Worker *)arg;
    Shared *s = w->shared;
    u64 total = 0;
    for (;;) {
        u64 idx = atomic_fetch_add_explicit(&s->next, 1ULL, memory_order_relaxed);
        if (idx >= s->count) break;
        total += solve_code(s->tasks[idx], s->n, s->mask);
    }
    w->total = total;
    return NULL;
}

static u64 run_once(const u64 *tasks, u64 task_count, u32 n, u64 mask, u64 threads) {
    if (threads <= 1) {
        u64 total = 0;
        for (u64 i = 0; i < task_count; i++) total += solve_code(tasks[i], n, mask);
        return total;
    }
    u64 workers = threads < task_count ? threads : task_count;
    Shared shared;
    shared.tasks = tasks;
    shared.count = task_count;
    shared.n = n;
    shared.mask = mask;
    atomic_init(&shared.next, 0);
    pthread_t *tids = (pthread_t *)xmalloc((size_t)workers * sizeof(pthread_t));
    Worker *ws = (Worker *)xmalloc((size_t)workers * sizeof(Worker));
    for (u64 w = 0; w < workers; w++) {
        ws[w].shared = &shared;
        ws[w].total = 0;
        int rc = pthread_create(&tids[w], NULL, worker_main, &ws[w]);
        if (rc != 0) { fprintf(stderr, "pthread_create failed: %d\n", rc); exit(2); }
    }
    u64 total = 0;
    for (u64 w = 0; w < workers; w++) { pthread_join(tids[w], NULL); total += ws[w].total; }
    free(tids);
    free(ws);
    return total;
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? strtoull(argv[1], NULL, 10) : 1;
    u32 n = argc > 2 ? (u32)strtoul(argv[2], NULL, 10) : 15;
    u64 warmup = argc > 3 ? strtoull(argv[3], NULL, 10) : 1;
    u64 samples = argc > 4 ? strtoull(argv[4], NULL, 10) : 1;
    if (threads < 1) threads = 1;
    if (n < 1 || n > 20) { fprintf(stderr, "n must be in 1..20\n"); return 2; }
    u64 mask = (1ULL << n) - 1ULL;
    u64 *tasks = (u64 *)xmalloc((size_t)n * (size_t)n * sizeof(u64));
    u64 task_count = n < 2 ? 0 : make_tasks(tasks, n, mask);
    u64 *times = (u64 *)xmalloc((size_t)samples * sizeof(u64));
    u64 total = 0;
    for (u64 s = 0; s < warmup; s++) {
        if (n == 1) total = 1;
        else total = run_once(tasks, task_count, n, mask, threads);
    }
    for (u64 s = 0; s < samples; s++) {
        u64 t0 = now_ns();
        if (n == 1) total = 1;
        else total = run_once(tasks, task_count, n, mask, threads);
        u64 t1 = now_ns();
        times[s] = t1 - t0;
    }
    printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", (unsigned long long)total);
    for (u64 s = 0; s < samples; s++) printf("%s%llu", s ? "," : "", (unsigned long long)times[s]);
    printf("],\"threads\":%llu,\"size\":%u}\n", (unsigned long long)threads, n);
    free(tasks); free(times);
    return 0;
}

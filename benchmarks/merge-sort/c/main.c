#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

typedef uint64_t u64;

#define FNV_OFFSET 14695981039346656037ULL
#define FNV_PRIME 1099511628211ULL
#define KEY_SEED 0x123456789abcdef0ULL

static u64 now_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC_RAW, &ts);
    return (u64)ts.tv_sec * 1000000000ULL + (u64)ts.tv_nsec;
}

static inline u64 mix64(u64 z) {
    z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
    z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
    return z ^ (z >> 31);
}

static inline u64 key_at(u64 index) {
    return mix64(KEY_SEED + index * 0x9e3779b97f4a7c15ULL);
}

static inline u64 min_u64(u64 a, u64 b) { return a < b ? a : b; }

static void merge_runs(const u64 *a, u64 na, const u64 *b, u64 nb, u64 *out) {
    u64 i = 0, j = 0, k = 0;
    while (i < na && j < nb) {
        if (a[i] <= b[j]) out[k++] = a[i++];
        else out[k++] = b[j++];
    }
    while (i < na) out[k++] = a[i++];
    while (j < nb) out[k++] = b[j++];
}

typedef struct {
    u64 *sorted;
    u64 *spare;
} ChunkResult;

/* Bottom-up stable merge sort of one contiguous chunk. Both buffers are allocated here. */
static ChunkResult sort_chunk(const u64 *input, u64 start, u64 end) {
    u64 len = end - start;
    u64 *a = (u64 *)malloc((size_t)len * sizeof(u64));
    u64 *b = (u64 *)malloc((size_t)len * sizeof(u64));
    if (!a || !b) { fprintf(stderr, "allocation failed\n"); exit(2); }
    for (u64 i = 0; i < len; i++) a[i] = input[start + i];
    u64 *src = a, *dst = b;
    for (u64 width = 1; width < len; width *= 2) {
        for (u64 left = 0; left < len; left += 2 * width) {
            u64 mid = min_u64(left + width, len);
            u64 right = min_u64(left + 2 * width, len);
            merge_runs(src + left, mid - left, src + mid, right - mid, dst + left);
        }
        u64 *tmp = src; src = dst; dst = tmp;
    }
    ChunkResult r = { src, src == a ? b : a };
    return r;
}

typedef struct {
    const u64 *input;
    u64 start;
    u64 end;
    ChunkResult result;
} Worker;

static void *worker_main(void *arg) {
    Worker *w = (Worker *)arg;
    w->result = sort_chunk(w->input, w->start, w->end);
    return NULL;
}

typedef struct {
    u64 *ptr;
    u64 len;
} Run;

/* Returns the sorted buffer; its length is n. */
static u64 *parallel_sort(const u64 *input, u64 n, u64 threads) {
    u64 workers = threads < n ? threads : n;
    if (workers <= 1) return sort_chunk(input, 0, n).sorted;

    pthread_t *tids = (pthread_t *)malloc((size_t)workers * sizeof(pthread_t));
    Worker *ws = (Worker *)malloc((size_t)workers * sizeof(Worker));
    if (!tids || !ws) { fprintf(stderr, "allocation failed\n"); exit(2); }
    for (u64 w = 0; w < workers; w++) {
        ws[w].input = input;
        ws[w].start = (w * n) / workers;
        ws[w].end = ((w + 1) * n) / workers;
        int rc = pthread_create(&tids[w], NULL, worker_main, &ws[w]);
        if (rc != 0) { fprintf(stderr, "pthread_create failed: %d\n", rc); exit(2); }
    }
    for (u64 w = 0; w < workers; w++) pthread_join(tids[w], NULL);

    Run *runs = (Run *)malloc((size_t)workers * sizeof(Run));
    if (!runs) { fprintf(stderr, "allocation failed\n"); exit(2); }
    for (u64 w = 0; w < workers; w++) {
        runs[w].ptr = ws[w].result.sorted;
        runs[w].len = ws[w].end - ws[w].start;
    }
    u64 count = workers;
    while (count > 1) {
        u64 out_count = (count + 1) / 2;
        for (u64 r = 0; r < out_count; r++) {
            u64 ia = 2 * r, ib = 2 * r + 1;
            if (ib >= count) { runs[r] = runs[ia]; continue; }
            u64 len = runs[ia].len + runs[ib].len;
            u64 *merged = (u64 *)malloc((size_t)len * sizeof(u64));
            if (!merged) { fprintf(stderr, "allocation failed\n"); exit(2); }
            merge_runs(runs[ia].ptr, runs[ia].len, runs[ib].ptr, runs[ib].len, merged);
            free(runs[ia].ptr);
            free(runs[ib].ptr);
            runs[r].ptr = merged;
            runs[r].len = len;
        }
        count = out_count;
    }
    u64 *result = runs[0].ptr;
    free(runs);
    free(ws);
    free(tids);
    return result;
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? strtoull(argv[1], NULL, 10) : 1;
    u64 n = argc > 2 ? strtoull(argv[2], NULL, 10) : (1ULL << 22);
    u64 warmup = argc > 3 ? strtoull(argv[3], NULL, 10) : 1;
    u64 samples = argc > 4 ? strtoull(argv[4], NULL, 10) : 1;
    if (threads < 1) threads = 1;
    if (n < 1) { fprintf(stderr, "n must be >= 1\n"); return 2; }
    u64 *keys = (u64 *)malloc((size_t)n * sizeof(u64));
    u64 *times = (u64 *)malloc((size_t)samples * sizeof(u64));
    if (!keys || !times) { fprintf(stderr, "allocation failed\n"); return 2; }
    for (u64 i = 0; i < n; i++) keys[i] = key_at(i);
    for (u64 s = 0; s < warmup; s++) { u64 *r = parallel_sort(keys, n, threads); free(r); }
    u64 *sorted = NULL;
    for (u64 s = 0; s < samples; s++) {
        u64 t0 = now_ns();
        sorted = parallel_sort(keys, n, threads);
        u64 t1 = now_ns();
        times[s] = t1 - t0;
        if (s + 1 < samples) free(sorted);
    }
    u64 h = FNV_OFFSET;
    int ordered = 1;
    for (u64 i = 0; i < n; i++) {
        if (i > 0 && sorted[i - 1] > sorted[i]) ordered = 0;
        h ^= sorted[i];
        h *= FNV_PRIME;
    }
    if (!ordered) { fprintf(stderr, "sort order check failed\n"); return 3; }
    printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", (unsigned long long)h);
    for (u64 s = 0; s < samples; s++) printf("%s%llu", s ? "," : "", (unsigned long long)times[s]);
    printf("],\"threads\":%llu,\"size\":%llu}\n", (unsigned long long)threads, (unsigned long long)n);
    free(sorted); free(keys); free(times);
    return 0;
}

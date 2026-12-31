#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

typedef uint64_t u64;

#define ROW_BLOCK 16u
#define K_BLOCK 64u
#define J_BLOCK 64u
#define FNV_OFFSET 14695981039346656037ULL
#define FNV_PRIME 1099511628211ULL

static u64 now_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC_RAW, &ts);
    return (u64)ts.tv_sec * 1000000000ULL + (u64)ts.tv_nsec;
}

static inline u64 min_u64(u64 a, u64 b) { return a < b ? a : b; }

/* Computes `rows` output rows starting at `row0`, writing into c[0..rows*n). */
static void matmul_rows(const u64 *a, const u64 *b, u64 *c, u64 n, u64 row0, u64 rows) {
    for (u64 local = 0; local < rows; local += ROW_BLOCK) {
        u64 i_end = min_u64(local + ROW_BLOCK, rows);
        for (u64 i = local; i < i_end; i++) {
            u64 *crow = c + i * n;
            memset(crow, 0, (size_t)n * sizeof(u64));
        }
        for (u64 kk = 0; kk < n; kk += K_BLOCK) {
            u64 k_end = min_u64(kk + K_BLOCK, n);
            for (u64 jj = 0; jj < n; jj += J_BLOCK) {
                u64 j_end = min_u64(jj + J_BLOCK, n);
                for (u64 i = local; i < i_end; i++) {
                    u64 *crow = c + i * n;
                    const u64 *arow = a + (row0 + i) * n;
                    for (u64 k = kk; k < k_end; k++) {
                        u64 av = arow[k];
                        const u64 *brow = b + k * n;
                        for (u64 j = jj; j < j_end; j++) {
                            crow[j] += av * brow[j];
                        }
                    }
                }
            }
        }
    }
}

typedef struct {
    const u64 *a;
    const u64 *b;
    u64 *c;
    u64 n;
    u64 row0;
    u64 rows;
} Worker;

static void *worker_main(void *arg) {
    Worker *w = (Worker *)arg;
    if (w->rows > 0) matmul_rows(w->a, w->b, w->c + w->row0 * w->n, w->n, w->row0, w->rows);
    return NULL;
}

static void run_once(const u64 *a, const u64 *b, u64 *c, u64 n, u64 threads) {
    u64 workers = min_u64(threads, n);
    if (workers <= 1) {
        matmul_rows(a, b, c, n, 0, n);
        return;
    }
    pthread_t *tids = (pthread_t *)malloc((size_t)workers * sizeof(pthread_t));
    Worker *ws = (Worker *)malloc((size_t)workers * sizeof(Worker));
    if (!tids || !ws) {
        fprintf(stderr, "allocation failed\n");
        exit(2);
    }
    for (u64 w = 0; w < workers; w++) {
        ws[w].a = a;
        ws[w].b = b;
        ws[w].c = c;
        ws[w].n = n;
        ws[w].row0 = (w * n) / workers;
        ws[w].rows = ((w + 1) * n) / workers - ws[w].row0;
        int rc = pthread_create(&tids[w], NULL, worker_main, &ws[w]);
        if (rc != 0) {
            fprintf(stderr, "pthread_create failed: %d\n", rc);
            exit(2);
        }
    }
    for (u64 w = 0; w < workers; w++) pthread_join(tids[w], NULL);
    free(tids);
    free(ws);
}

static u64 checksum(const u64 *c, u64 n) {
    u64 total = 0;
    for (u64 i = 0; i < n; i++) {
        u64 h = FNV_OFFSET;
        const u64 *row = c + i * n;
        for (u64 j = 0; j < n; j++) {
            h ^= row[j];
            h *= FNV_PRIME;
        }
        total += h;
    }
    return total;
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? strtoull(argv[1], NULL, 10) : 1;
    u64 n = argc > 2 ? strtoull(argv[2], NULL, 10) : 768;
    u64 warmup = argc > 3 ? strtoull(argv[3], NULL, 10) : 1;
    u64 samples = argc > 4 ? strtoull(argv[4], NULL, 10) : 1;
    if (threads < 1) threads = 1;
    if (n < 1) { fprintf(stderr, "n must be >= 1\n"); return 2; }
    u64 cells = n * n;
    u64 *a = (u64 *)malloc((size_t)cells * sizeof(u64));
    u64 *b = (u64 *)malloc((size_t)cells * sizeof(u64));
    u64 *c = (u64 *)calloc((size_t)cells, sizeof(u64));
    u64 *times = (u64 *)malloc((size_t)samples * sizeof(u64));
    if (!a || !b || !c || !times) { fprintf(stderr, "allocation failed\n"); return 2; }
    for (u64 i = 0; i < n; i++) {
        for (u64 j = 0; j < n; j++) {
            a[i * n + j] = ((i * 7 + j * 13 + 3) % 11) + 1;
            b[i * n + j] = ((i * 5 + j * 3 + 1) % 7) + 1;
        }
    }
    for (u64 s = 0; s < warmup; s++) run_once(a, b, c, n, threads);
    for (u64 s = 0; s < samples; s++) {
        u64 t0 = now_ns();
        run_once(a, b, c, n, threads);
        u64 t1 = now_ns();
        times[s] = t1 - t0;
    }
    u64 sum = checksum(c, n);
    printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", (unsigned long long)sum);
    for (u64 s = 0; s < samples; s++) printf("%s%llu", s ? "," : "", (unsigned long long)times[s]);
    printf("],\"threads\":%llu,\"size\":%llu}\n", (unsigned long long)threads, (unsigned long long)n);
    free(a); free(b); free(c); free(times);
    return 0;
}

#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

typedef uint64_t u64;

#define DEPTH 16u
#define NODE_COUNT ((1ULL << (DEPTH + 1u)) - 1ULL)
#define FNV_OFFSET 14695981039346656037ULL
#define FNV_PRIME 1099511628211ULL

static u64 now_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC_RAW, &ts);
    return (u64)ts.tv_sec * 1000000000ULL + (u64)ts.tv_nsec;
}

typedef struct Node {
    u64 value;
    struct Node *left;
    struct Node *right;
} Node;

static void *xmalloc(size_t n) {
    void *p = malloc(n);
    if (!p) { fprintf(stderr, "allocation failed\n"); exit(2); }
    return p;
}

static Node *build_tree(unsigned depth, u64 seed) {
    Node *node = (Node *)xmalloc(sizeof(Node));
    node->left = NULL;
    node->right = NULL;
    if (depth == 0) {
        node->value = seed;
        return node;
    }
    Node *left = build_tree(depth - 1, seed);
    Node *right = build_tree(depth - 1, seed);
    node->left = left;
    node->right = right;
    node->value = left->value + right->value + 1ULL;
    return node;
}

static void free_tree(Node *node) {
    if (node->left) free_tree(node->left);
    if (node->right) free_tree(node->right);
    free(node);
}

static u64 tree_hash(u64 index, u64 *node_count) {
    Node *root = build_tree(DEPTH, index + 1ULL);
    u64 h = FNV_OFFSET ^ root->value;
    h *= FNV_PRIME;
    h ^= NODE_COUNT;
    h *= FNV_PRIME;
    *node_count += NODE_COUNT;
    free_tree(root);
    return h;
}

typedef struct {
    u64 *hashes;
    u64 start;
    u64 end;
} Worker;

static void *worker_main(void *arg) {
    Worker *w = (Worker *)arg;
    u64 nodes = 0;
    for (u64 i = w->start; i < w->end; i++) w->hashes[i] = tree_hash(i, &nodes);
    return NULL;
}

static void run_once(u64 *hashes, u64 size, u64 threads) {
    if (threads <= 1) {
        u64 nodes = 0;
        for (u64 i = 0; i < size; i++) hashes[i] = tree_hash(i, &nodes);
        return;
    }
    u64 workers = threads < size ? threads : size;
    pthread_t *tids = (pthread_t *)xmalloc((size_t)workers * sizeof(pthread_t));
    Worker *ws = (Worker *)xmalloc((size_t)workers * sizeof(Worker));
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
    u64 size = argc > 2 ? strtoull(argv[2], NULL, 10) : 64;
    u64 warmup = argc > 3 ? strtoull(argv[3], NULL, 10) : 1;
    u64 samples = argc > 4 ? strtoull(argv[4], NULL, 10) : 1;
    if (threads < 1) threads = 1;
    if (size < 1) { fprintf(stderr, "size must be >= 1\n"); return 2; }
    u64 *hashes = (u64 *)xmalloc((size_t)size * sizeof(u64));
    u64 *times = (u64 *)xmalloc((size_t)samples * sizeof(u64));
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

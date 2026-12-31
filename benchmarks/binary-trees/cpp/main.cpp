#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <vector>

using u64 = std::uint64_t;
constexpr unsigned DEPTH = 16;
constexpr u64 NODE_COUNT = (1ULL << (DEPTH + 1)) - 1ULL;
constexpr u64 FNV_OFFSET = 14695981039346656037ULL, FNV_PRIME = 1099511628211ULL;

struct Node {
    u64 value;
    Node *left;
    Node *right;
};

static u64 now_ns() {
    return static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
        std::chrono::steady_clock::now().time_since_epoch()).count());
}

static Node *alloc_node() {
    Node *n = new Node;
    if (!n) { std::fprintf(stderr, "allocation failed\n"); std::exit(2); }
    return n;
}

static Node *build_tree(unsigned depth, u64 seed) {
    Node *n = alloc_node();
    n->left = nullptr;
    n->right = nullptr;
    if (depth == 0) { n->value = seed; return n; }
    Node *left = build_tree(depth - 1, seed);
    Node *right = build_tree(depth - 1, seed);
    n->left = left;
    n->right = right;
    n->value = left->value + right->value + 1ULL;
    return n;
}

static void free_tree(Node *n) {
    if (n->left) free_tree(n->left);
    if (n->right) free_tree(n->right);
    delete n;
}

static u64 tree_hash(u64 index) {
    Node *root = build_tree(DEPTH, index + 1ULL);
    u64 h = FNV_OFFSET;
    h ^= root->value; h *= FNV_PRIME;
    h ^= NODE_COUNT; h *= FNV_PRIME;
    free_tree(root);
    return h;
}

static void run_once(std::vector<u64> &hashes, u64 size, u64 threads) {
    if (threads <= 1) {
        for (u64 i = 0; i < size; ++i) hashes[i] = tree_hash(i);
        return;
    }
    const u64 workers = std::min(threads, size);
    std::vector<std::thread> pool;
    pool.reserve(workers);
    for (u64 w = 0; w < workers; ++w) {
        const u64 start = (w * size) / workers, end = ((w + 1) * size) / workers;
        pool.emplace_back([&hashes, start, end] {
            for (u64 i = start; i < end; ++i) hashes[i] = tree_hash(i);
        });
    }
    for (auto &t : pool) t.join();
}

int main(int argc, char **argv) {
    u64 threads = argc > 1 ? std::strtoull(argv[1], nullptr, 10) : 1;
    u64 size = argc > 2 ? std::strtoull(argv[2], nullptr, 10) : 64;
    u64 warmup = argc > 3 ? std::strtoull(argv[3], nullptr, 10) : 1;
    u64 samples = argc > 4 ? std::strtoull(argv[4], nullptr, 10) : 1;
    if (threads < 1) threads = 1;
    if (size < 1) { std::fprintf(stderr, "size must be >= 1\n"); return 2; }
    std::vector<u64> hashes(size);
    for (u64 s = 0; s < warmup; ++s) run_once(hashes, size, threads);
    std::vector<u64> times(samples);
    for (u64 s = 0; s < samples; ++s) {
        const u64 t0 = now_ns();
        run_once(hashes, size, threads);
        const u64 t1 = now_ns();
        times[s] = t1 - t0;
    }
    u64 sum = 0;
    for (u64 v : hashes) sum += v;
    std::printf("{\"checksum\":\"0x%016llx\",\"samples_ns\":[", static_cast<unsigned long long>(sum));
    for (u64 s = 0; s < samples; ++s) std::printf("%s%llu", s ? "," : "", static_cast<unsigned long long>(times[s]));
    std::printf("],\"threads\":%llu,\"size\":%llu}\n", static_cast<unsigned long long>(threads), static_cast<unsigned long long>(size));
    return 0;
}

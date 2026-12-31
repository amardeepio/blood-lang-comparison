<p align="center">
  <img src=".github/assets/banner.svg" alt="bench/lab — Nine kernels. Seven languages. Same silicon." width="100%" />
</p>

# blood-lang-comparison

**An independent, checksum-gated benchmark of [Blood](https://blood-lang.org) against C, C++, and Rust.** Nine kernels, seven languages, one Apple M4. A Bun 1.5 CLI builds and measures every cell; an Astro dashboard renders the latest CLI receipt read-only.

<p align="center">
  <a href="https://blood-lang.org"><img src=".github/assets/blood-badge.svg" alt="Blood 0.0.28" height="22" /></a>
  <a href="https://en.cppreference.com/w/c"><img src="https://img.shields.io/badge/C-C17-1a56c4?style=flat-square&amp;logo=c&amp;logoColor=white" alt="C17" height="22" /></a>
  <a href="https://isocpp.org"><img src="https://img.shields.io/badge/C%2B%2B-C%2B%2B20-5b2fbf?style=flat-square&amp;logo=cplusplus&amp;logoColor=white" alt="C++20" height="22" /></a>
  <a href="https://www.rust-lang.org"><img src="https://img.shields.io/badge/Rust-stable-b84312?style=flat-square&amp;logo=rust&amp;logoColor=white" alt="Rust" height="22" /></a>
  <a href="https://go.dev"><img src="https://img.shields.io/badge/Go-1.27-00857c?style=flat-square&amp;logo=go&amp;logoColor=white" alt="Go 1.27" height="22" /></a>
  <a href="https://www.python.org"><img src="https://img.shields.io/badge/Python-3.12-8a6a00?style=flat-square&amp;logo=python&amp;logoColor=white" alt="Python 3.12" height="22" /></a>
  <a href="https://www.typescriptlang.org"><img src="https://img.shields.io/badge/TypeScript-Bun%201.5-2f7fc1?style=flat-square&amp;logo=typescript&amp;logoColor=white" alt="TypeScript on Bun 1.5" height="22" /></a>
  <a href="https://bun.com"><img src="https://img.shields.io/badge/Bun-1.5.0-0e1923?style=flat-square&amp;logo=bun&amp;logoColor=white" alt="Bun 1.5.0" height="22" /></a>
  <a href="https://astro.build"><img src="https://img.shields.io/badge/Astro-7.5-5b2fbf?style=flat-square&amp;logo=astro&amp;logoColor=white" alt="Astro 7.5" height="22" /></a>
  <a href="https://www.apple.com/mac/"><img src="https://img.shields.io/badge/Apple%20M4-macOS%2026.6-0e1923?style=flat-square&amp;logo=apple&amp;logoColor=white" alt="Apple M4, macOS" height="22" /></a>
</p>

## What is inside

- **Nine kernels, seven languages:** C, C++, Rust, Blood, Go, Python (CPython), and TypeScript on Bun — matrix multiply, Mandelbrot, prime factorization, N-body, merge sort, binary trees, N-Queens, STREAM Triad, and record parse.
- **New performance axes:** allocation and pointer chasing, backtracking and load balance, raw memory bandwidth, and byte-level parsing — each checked against an independent TypeScript oracle.
- **Two tiers:** native full-size (C, C++, Rust, Blood, Go) and scaled seven-language (all seven, Python-calibrated). Native runs with `bun run bench -- --tier native`; default `bun run bench` captures both. No BLAS, external libraries, hand-written SIMD, assembly, or `unsafe` in Rust/Blood/Go.
- **Single-core and multi-core:** 1, 2, 4, 8, and 10 workers. Go uses goroutines, TypeScript uses `worker_threads`, and Python uses forked worker processes because of the GIL.
- **Correctness first:** every language and worker count must produce the same 64-bit checksum per benchmark, or the result is rejected.
- **Honest statistics:** interleaved sampling, median + 95% bootstrap CI, paired “vs C” intervals, A/A noise controls, peak RSS, and a visible `within noise` verdict.
- **Read-only dashboard:** Astro + TypeScript, hand-built SVG/CSS charts, served by `Bun.serve` with `GET`/`HEAD` only. The browser never runs benchmarks or writes results.
- **Readable summary:** geometric-mean speed versus Rust, higher is better, shown for single- and multi-core with Rust at the 1.00× baseline.

## Results at a glance

<!-- charts:start -->
> **Current receipt: scaled seven-language capture.** 15 samples per cell, worker counts 1, 2, 4, 8, 10, captured 31 Dec 2026 · 07:30 UTC on Apple M4. Native full-size workloads: `bun run bench -- --tier native`.

<p align="center">
  <img src=".github/assets/charts/average.svg" alt="Overall average speed vs Rust: geometric mean of per-kernel speedups, higher is better" width="100%" />
</p>
<p align="center"><sub>Overall average vs Rust · geometric mean of per-kernel median speedups · higher is better · dashed baseline is Rust at 1.00×; the diverging axis is zoomed symmetrically around it.</sub></p>

<p align="center">
  <img src=".github/assets/charts/scoreboard.svg" alt="Multi-core scoreboard: median wall time relative to the fastest language per kernel" width="100%" />
</p>
<p align="center"><sub>Multi-core scoreboard · relative median wall time on a log scale · lower is better · whiskers are 95% bootstrap intervals.</sub></p>

<p align="center">
  <img src=".github/assets/charts/scaling.svg" alt="Single-core to multi-core speedup by kernel and language" width="100%" />
</p>
<p align="center"><sub>Scaling · one-worker median time divided by multi-worker median time · higher is better.</sub></p>
<!-- charts:end -->

## Benchmarks

| Kernel | Workload | Parallel split |
| --- | --- | --- |
| **Matrix multiply** | Cache-blocked 64-bit integer GEMM, N = 1024 | Disjoint output row blocks |
| **Mandelbrot** | 768 × 768 escape-time render, 2,000 iterations | Independent row blocks |
| **Prime factorization** | Trial division on 16,384 hard integers near 10¹² | Independent numbers |
| **N-body ensemble** | 32 independent five-body systems × 1,000,000 symplectic steps | Independent systems |
| **Parallel merge sort** | 4,194,304 deterministic 64-bit keys, stable merge | Per-thread chunk sort, then sequential merge fan-in |
| **Binary trees** | 160 perfect trees, depth 16, one heap allocation per node; build, fold, free | Independent trees; per-tree hashes into a preallocated array |
| **N-Queens** | Count all solutions for N = 15 with bitmask backtracking; no symmetry shortcuts | Dynamic queue of valid first-two-row prefixes |
| **STREAM Triad** | Three f64 arrays of 24,000,000 elements, 48 passes, rotating a/b/c roles | Chunked parallel pass with an implicit join between passes |
| **Record parse** | 24,000,000 ten-digit ASCII records (11 bytes each), parsed and summed | Record-aligned chunks, wrapping partial sums |

## What these benchmarks mean

These are not trivia questions — each kernel is a small stress test aimed at a different part of the machine. A fast result on one says more about that kind of work than about programming languages in general.

| Kernel | What it stresses | What it tells you |
| --- | --- | --- |
| **Matrix multiply** | Arithmetic throughput and cache reuse | How quickly a language pushes numbers through tight, regular loops — the kernel behind graphics, simulation, and much of machine learning. |
| **Mandelbrot** | Branch-heavy floating point | A per-pixel escape-time calculation mixing floating-point math with unpredictable branches: a stand-in for image, physics, and rendering workloads. |
| **Prime factorization** | Integer division and loop overhead | Breaking hard numbers into prime factors rewards cheap integer arithmetic and lean loop control — the basics of number-crunching code. |
| **N-body ensemble** | Floating-point simulation | Simulates small solar systems step by step, combining floating-point math with memory access like a classic scientific-computing code. |
| **Parallel merge sort** | Memory movement and sorting | Sorts millions of 64-bit keys; the parallel version shows how well work is split and what it costs to merge the pieces back together. |
| **Binary trees** | Allocator and pointer chasing | Builds, walks, and frees millions of small heap objects — how fast memory is allocated and followed, a common source of real-world slowdowns. |
| **N-Queens** | Backtracking and load balance | Counts every solution to the puzzle, stressing recursive search, branching control flow, and how evenly parallel workers share irregular work. |
| **STREAM Triad** | Memory bandwidth | Streams arithmetic over three large arrays to show how fast data can move through memory, and where adding more cores stops helping. |
| **Record parse** | Byte-level parsing | Reads millions of fixed-size numeric records and sums them — everyday work like parsing CSV files, logs, and network protocols. |

The charts make four different comparisons: the **overall average vs Rust** is the geometric mean of each kernel's speed relative to Rust (higher is faster than Rust); the **scoreboard** compares every language with the fastest one on each kernel; the **scaling** panels show how each language speeds up as workers are added; and the table gives exact medians with uncertainty intervals. No single kernel tells the whole story, which is why the overall average counts every kernel once on a multiplicative scale.

## Conclusion

On this Apple M4, compiled languages stay tightly bunched when the work runs on a single core: C leads the single-worker average at **1.04× Rust**, with C++ at **1.02×** and Rust at the **1.00×** baseline. Blood, Go, TypeScript, and Python trail further back, showing how much per-operation overhead matters before parallelism enters the picture.

With 10 workers the order shifts: **Blood leads at 1.13× Rust**, followed by C (**1.07×**) and C++ (**1.06×**). Once work spreads across cores, scheduling, synchronization, and memory traffic matter as much as raw instruction speed. Go (**0.61×**), TypeScript (**0.07×**), and Python (**0.02×**) sit further back on the multi-core average, where runtime overhead and scaling weigh heavily.

The practical takeaway is straightforward: the compiled pack is close on raw compute, while runtime overhead and how well a workload scales decide the rest. Every result was checksum-gated before it counted, but this is still a snapshot of one machine with pinned toolchains — not a universal language ranking. Use the averages as a starting point, then follow the kernels that resemble your own workload.

## Quick start

Requires **Bun 1.5.0**, Apple Clang, `rustc`, and **Blood 0.0.28** on `PATH` (installed under `~/.blood/bin`; macOS 15+ arm64).

```sh
git clone https://github.com/amardeepio/blood-lang-comparison.git
cd blood-lang-comparison

bun install
bun run bench:check        # cross-language checksum check + independent oracles
bun run bench              # full capture (roughly 15–20 minutes on this M4)
bun run bench:charts       # regenerate the README charts from the latest receipt
bun run dashboard:build    # bake the validated receipt into the site
bun run dashboard:serve    # http://127.0.0.1:4321
```

<details>
<summary>Installing Blood 0.0.28</summary>

```sh
curl -fsSL https://blood-lang.org/install.sh | sh -s -- --version 0.0.28
export PATH="$HOME/.blood/bin:$PATH"
```

</details>

## Commands

| Command | Purpose |
| --- | --- |
| `bun run bench:check` | Small cross-language checksum check at 1 and max workers |
| `bun run bench` | Full build, correctness gate, capture, and dashboard data |
| `bun run bench:quick` | Fast smoke capture with smaller inputs (never comparable to a full run) |
| `bun run bench -- --bench matmul --langs rust,blood --threads 1,10` | Focused run or re-measurement |
| `bun run bench:report` | Rebuild normalized results and dashboard data from the latest raw receipt |
| `bun run bench:charts` | Regenerate `.github/assets/charts/*.svg` and the Results block in this README |
| `bun run dashboard:dev` | Astro development server under Bun |
| `bun run dashboard:build` | Static production build |
| `bun run dashboard:serve` | Read-only `Bun.serve` server for `apps/dashboard/dist` |
| `bun run test:harness` / `bun run typecheck` | Harness unit tests and TypeScript checks |

## How a result is trusted

Each benchmark binary follows the same contract — `binary <threads> <size> <warmup> <samples>` — and prints one JSON object containing its checksum and nanosecond timings. The timed region includes the kernel, worker creation, and algorithm allocations, but excludes input generation, process startup, and checksum computation.

For every benchmark and worker count, the CLI shuffles the four languages deterministically and runs them interleaved within each round. A full cell uses 15 measured invocations with one warm-up invocation each. Medians get deterministic 95% bootstrap intervals (2,000 resamples); “vs C” intervals are bootstrapped over paired rounds. A verdict of `faster` or `slower` is only issued when the interval excludes 1.00×; otherwise the cell is `within noise`.

Before a run is published, the CLI recomputes all statistics from raw samples and refuses to write dashboard data if successful cells disagree on a checksum. Failed cells stay in the receipt and are shown as failed in the UI. C is not treated as an oracle: `bench:check` verifies small inputs independently — with TypeScript oracles for binary trees, N-Queens, STREAM Triad, and record parse — and the full-size checksum gate compares every language and worker count.

## Project layout

```text
benchmarks/<kernel>/{c,cpp,rust,blood}/   native implementations
harness/                                  Bun CLI: build, check, run, report
packages/core/                            shared types, catalog, statistics
apps/dashboard/                           Astro UI + Bun.serve static server
results/                                  raw and normalized CLI receipts
```

## Scope and caveats

- **Single-host snapshot.** Numbers describe this 10-core Apple M4 (4 performance + 6 efficiency cores), macOS 26.6.2, and the pinned toolchains — not a universal language ranking.
- **One C compiler.** C and C++ both use Apple Clang 17 here; this is not a C-versus-GCC comparison.
- **Heterogeneous cores.** macOS schedules threads across performance and efficiency cores; there is no affinity pinning.
- **Blood is pre-alpha.** The benchmark pins Blood 0.0.28; the language and standard library can change between releases. See [blood-lang.org](https://blood-lang.org) and the [official changelog](https://blood-lang.org/changelog.html).
- **Kernel-specific limits.** Binary trees measure the system allocator (node-per-allocation, no arena); STREAM Triad is bandwidth-bound and deliberately shows where extra cores stop helping; record parse uses fixed 10-digit, newline-terminated records, not a general-purpose parser.

More detail — algorithms, flags, A/A controls, and limitations — lives on the dashboard’s **Method** page and in each raw receipt under `results/raw/`.

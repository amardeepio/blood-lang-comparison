<p align="center">
  <img src=".github/assets/banner.svg" alt="bench/lab — Five kernels. Four compilers. Same silicon." width="100%" />
</p>

# blood-lang-comparison

**An independent, checksum-gated benchmark of [Blood](https://blood-lang.org) against C, C++, and Rust.** Five kernels, four compilers, one Apple M4. A Bun 1.5 CLI builds and measures every cell; an Astro dashboard renders the latest CLI receipt read-only.

<p align="center">
  <a href="https://blood-lang.org"><img src=".github/assets/blood-badge.svg" alt="Blood 0.0.28" height="22" /></a>
  <a href="https://en.cppreference.com/w/c"><img src="https://img.shields.io/badge/C-C17-1a56c4?style=flat-square&amp;logo=c&amp;logoColor=white" alt="C17" height="22" /></a>
  <a href="https://isocpp.org"><img src="https://img.shields.io/badge/C%2B%2B-C%2B%2B20-5b2fbf?style=flat-square&amp;logo=cplusplus&amp;logoColor=white" alt="C++20" height="22" /></a>
  <a href="https://www.rust-lang.org"><img src="https://img.shields.io/badge/Rust-stable-b84312?style=flat-square&amp;logo=rust&amp;logoColor=white" alt="Rust" height="22" /></a>
  <a href="https://bun.com"><img src="https://img.shields.io/badge/Bun-1.5.0-0e1923?style=flat-square&amp;logo=bun&amp;logoColor=white" alt="Bun 1.5.0" height="22" /></a>
  <a href="https://astro.build"><img src="https://img.shields.io/badge/Astro-7.5-5b2fbf?style=flat-square&amp;logo=astro&amp;logoColor=white" alt="Astro 7.5" height="22" /></a>
  <a href="https://www.typescriptlang.org"><img src="https://img.shields.io/badge/TypeScript-5-3178c6?style=flat-square&amp;logo=typescript&amp;logoColor=white" alt="TypeScript" height="22" /></a>
  <a href="https://www.apple.com/mac/"><img src="https://img.shields.io/badge/Apple%20M4-macOS%2026.6-0e1923?style=flat-square&amp;logo=apple&amp;logoColor=white" alt="Apple M4, macOS" height="22" /></a>
</p>

## What is inside

- **Five kernels:** matrix multiply, Mandelbrot, prime factorization, N-body ensemble, and parallel merge sort.
- **Four implementations each:** C17 (pthreads), C++20 (`std::thread`), Rust (scoped `std::thread`), and Blood 0.0.28 (`std.tasks` PoolTasks). No BLAS, external libraries, hand-written SIMD, assembly, or `unsafe` in Rust/Blood.
- **Single-core and multi-core:** 1, 2, 4, 8, and 10 workers — 100 cells in a full capture.
- **Correctness first:** every language and worker count must produce the same 64-bit checksum per benchmark, or the result is rejected.
- **Honest statistics:** interleaved sampling, median + 95% bootstrap CI, paired “vs C” intervals, A/A noise controls, peak RSS, and a visible `within noise` verdict.
- **Read-only dashboard:** Astro + TypeScript, hand-built SVG/CSS charts, served by `Bun.serve` with `GET`/`HEAD` only. The browser never runs benchmarks or writes results.

## Results at a glance

<!-- charts:start -->
> **Current receipt: quick capture.** 3 samples per cell, worker counts 1, 10, smaller inputs. These charts exercise the pipeline and are not headline results. Run `bun run bench && bun run bench:charts` to replace them with a full capture.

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

## Quick start

Requires **Bun 1.5.0**, Apple Clang, `rustc`, and **Blood 0.0.28** on `PATH` (installed under `~/.blood/bin`; macOS 15+ arm64).

```sh
git clone https://github.com/amardeepio/blood-lang-comparison.git
cd blood-lang-comparison

bun install
bun run bench:check        # fast cross-language checksum check
bun run bench              # full capture (roughly 10 minutes on this M4)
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

Before a run is published, the CLI recomputes all statistics from raw samples and refuses to write dashboard data if successful cells disagree on a checksum. Failed cells stay in the receipt and are shown as failed in the UI. C is not treated as an oracle: `bench:check` verifies small inputs independently, and the full-size checksum gate compares every language and worker count.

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

More detail — algorithms, flags, A/A controls, and limitations — lives on the dashboard’s **Method** page and in each raw receipt under `results/raw/`.

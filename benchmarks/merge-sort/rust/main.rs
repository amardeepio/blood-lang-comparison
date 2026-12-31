use std::env;
use std::time::Instant;

const FNV_OFFSET: u64 = 14695981039346656037;
const FNV_PRIME: u64 = 1099511628211;
const KEY_SEED: u64 = 0x123456789abcdef0;

fn mix64(mut z: u64) -> u64 {
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
    z ^ (z >> 31)
}

fn key_at(index: u64) -> u64 {
    mix64(KEY_SEED.wrapping_add(index.wrapping_mul(0x9e3779b97f4a7c15)))
}

fn merge_runs(a: &[u64], b: &[u64], out: &mut [u64]) {
    let (mut i, mut j, mut k) = (0usize, 0usize, 0usize);
    while i < a.len() && j < b.len() {
        if a[i] <= b[j] {
            out[k] = a[i];
            i += 1;
        } else {
            out[k] = b[j];
            j += 1;
        }
        k += 1;
    }
    while i < a.len() {
        out[k] = a[i];
        i += 1;
        k += 1;
    }
    while j < b.len() {
        out[k] = b[j];
        j += 1;
        k += 1;
    }
}

fn sort_chunk(input: &[u64], start: usize, end: usize) -> Vec<u64> {
    let len = end - start;
    let mut a = vec![0u64; len];
    let b = vec![0u64; len];
    a.copy_from_slice(&input[start..end]);
    let (mut src, mut dst) = (a, b);
    let mut width = 1usize;
    while width < len {
        let mut left = 0usize;
        while left < len {
            let mid = (left + width).min(len);
            let right = (left + 2 * width).min(len);
            let (src_head, src_tail) = src.split_at(mid);
            let a_part = &src_head[left..mid];
            let b_part = &src_tail[..right - mid];
            merge_runs(a_part, b_part, &mut dst[left..right]);
            left += 2 * width;
        }
        std::mem::swap(&mut src, &mut dst);
        width *= 2;
    }
    src
}

fn parallel_sort(input: &[u64], threads: usize) -> Vec<u64> {
    let n = input.len();
    let workers = threads.min(n);
    if workers <= 1 {
        return sort_chunk(input, 0, n);
    }
    let mut runs: Vec<Vec<u64>> = std::thread::scope(|scope| {
        let mut handles = Vec::with_capacity(workers);
        for w in 0..workers {
            let start = (w * n) / workers;
            let end = ((w + 1) * n) / workers;
            handles.push(scope.spawn(move || sort_chunk(input, start, end)));
        }
        handles.into_iter().map(|h| h.join().unwrap()).collect()
    });
    while runs.len() > 1 {
        let mut next: Vec<Vec<u64>> = Vec::with_capacity(runs.len().div_ceil(2));
        let mut r = 0usize;
        while r < runs.len() {
            if r + 1 == runs.len() {
                next.push(std::mem::take(&mut runs[r]));
                r += 1;
                continue;
            }
            let mut merged = vec![0u64; runs[r].len() + runs[r + 1].len()];
            merge_runs(&runs[r], &runs[r + 1], &mut merged);
            next.push(merged);
            r += 2;
        }
        runs = next;
    }
    runs.pop().unwrap()
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let threads: usize = args.first().and_then(|s| s.parse().ok()).unwrap_or(1).max(1);
    let n: usize = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(1 << 22);
    let warmup: usize = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let samples: usize = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(1);
    assert!(n >= 1);
    let keys: Vec<u64> = (0..n as u64).map(key_at).collect();
    for _ in 0..warmup {
        let _ = parallel_sort(&keys, threads);
    }
    let mut times = Vec::with_capacity(samples);
    let mut sorted = Vec::new();
    for _ in 0..samples {
        let t0 = Instant::now();
        sorted = parallel_sort(&keys, threads);
        times.push(t0.elapsed().as_nanos() as u64);
    }
    assert!(sorted.windows(2).all(|w| w[0] <= w[1]), "sort order check failed");
    let mut h = FNV_OFFSET;
    for v in &sorted {
        h ^= *v;
        h = h.wrapping_mul(FNV_PRIME);
    }
    let times_json = times.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
    println!(
        "{{\"checksum\":\"0x{h:016x}\",\"samples_ns\":[{times_json}],\"threads\":{threads},\"size\":{n}}}"
    );
}

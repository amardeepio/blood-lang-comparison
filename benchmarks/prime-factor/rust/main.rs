use std::env;
use std::time::Instant;

const FNV_OFFSET: u64 = 14695981039346656037;
const FNV_PRIME: u64 = 1099511628211;
const NUM_BASE: u64 = 100_000_000_000;
const NUM_SPAN: u64 = 899_999_999_999;

fn mix64(mut z: u64) -> u64 {
    z = z.wrapping_add(0x9e3779b97f4a7c15);
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
    z ^ (z >> 31)
}

fn number_at(index: u64) -> u64 {
    (NUM_BASE + (mix64(index ^ 0x243f6a8885a308d3) % NUM_SPAN)) | 1
}

#[inline]
fn hash_factor(h: u64, factor: u64) -> u64 {
    (h ^ factor).wrapping_mul(FNV_PRIME)
}

fn factor_hash(mut n: u64) -> u64 {
    let mut h = FNV_OFFSET;
    while n & 1 == 0 {
        h = hash_factor(h, 2);
        n >>= 1;
    }
    while n % 3 == 0 {
        h = hash_factor(h, 3);
        n /= 3;
    }
    let mut d = 5u64;
    let mut step = 2u64;
    while d * d <= n {
        while n % d == 0 {
            h = hash_factor(h, d);
            n /= d;
        }
        d += step;
        step = 6 - step;
    }
    if n > 1 {
        h = hash_factor(h, n);
    }
    h
}

fn run_once(hashes: &mut [u64], size: usize, threads: usize) {
    let workers = threads.min(size);
    if workers <= 1 {
        for (i, slot) in hashes.iter_mut().enumerate() {
            *slot = factor_hash(number_at(i as u64));
        }
        return;
    }
    let per = size.div_ceil(workers);
    std::thread::scope(|scope| {
        for (chunk_idx, chunk) in hashes.chunks_mut(per).enumerate() {
            let start = chunk_idx * per;
            scope.spawn(move || {
                for (j, slot) in chunk.iter_mut().enumerate() {
                    *slot = factor_hash(number_at((start + j) as u64));
                }
            });
        }
    });
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let threads: usize = args.first().and_then(|s| s.parse().ok()).unwrap_or(1).max(1);
    let size: usize = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(2048);
    let warmup: usize = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let samples: usize = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(1);
    assert!(size >= 1);
    let mut hashes = vec![0u64; size];
    for _ in 0..warmup {
        run_once(&mut hashes, size, threads);
    }
    let mut times = Vec::with_capacity(samples);
    for _ in 0..samples {
        let t0 = Instant::now();
        run_once(&mut hashes, size, threads);
        times.push(t0.elapsed().as_nanos() as u64);
    }
    let sum = hashes
        .iter()
        .fold(0u64, |acc, v| acc.wrapping_add(*v));
    let times_json = times.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
    println!(
        "{{\"checksum\":\"0x{sum:016x}\",\"samples_ns\":[{times_json}],\"threads\":{threads},\"size\":{size}}}"
    );
}

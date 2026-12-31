use std::env;
use std::time::Instant;

const PASSES: u32 = 48;
const SCALAR: f64 = 1.25;
const FNV_OFFSET: u64 = 14695981039346656037;
const FNV_PRIME: u64 = 1099511628211;

fn init_arrays(a: &mut [f64], b: &mut [f64], c: &mut [f64]) {
    for i in 0..a.len() {
        a[i] = (i % 1000) as f64 * 0.125;
        b[i] = ((i * 7) % 1000) as f64 * 0.25;
        c[i] = ((i * 13) % 1000) as f64 * 0.5;
    }
}

fn triad_range(dst: &mut [f64], s1: &[f64], s2: &[f64]) {
    for i in 0..dst.len() {
        dst[i] = s1[i] + SCALAR * s2[i];
    }
}

fn run_pass(dst: &mut [f64], s1: &[f64], s2: &[f64], threads: usize) {
    let n = dst.len();
    if threads <= 1 {
        triad_range(dst, s1, s2);
        return;
    }
    let workers = threads.min(n);
    let per = n.div_ceil(workers);
    std::thread::scope(|scope| {
        for (chunk_idx, chunk) in dst.chunks_mut(per).enumerate() {
            let start = chunk_idx * per;
            let len = chunk.len();
            scope.spawn(move || {
                for k in 0..len {
                    chunk[k] = s1[start + k] + SCALAR * s2[start + k];
                }
            });
        }
    });
}

fn run_kernel(a: &mut [f64], b: &mut [f64], c: &mut [f64], threads: usize, cycles: u32) {
    for _ in 0..cycles {
        run_pass(a, b, c, threads);
        run_pass(b, c, a, threads);
        run_pass(c, a, b, threads);
    }
}

#[inline]
fn hash_double(mut h: u64, v: f64) -> u64 {
    h ^= v.to_bits();
    h.wrapping_mul(FNV_PRIME)
}

fn checksum(a: &[f64], b: &[f64], c: &[f64]) -> u64 {
    let mut h = FNV_OFFSET;
    for v in a { h = hash_double(h, *v); }
    for v in b { h = hash_double(h, *v); }
    for v in c { h = hash_double(h, *v); }
    h
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let threads: usize = args.first().and_then(|s| s.parse().ok()).unwrap_or(1).max(1);
    let n: usize = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(24_000_000);
    let warmup: usize = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let samples: usize = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(1);
    let variant: usize = args.get(4).and_then(|s| s.parse().ok()).unwrap_or(0);
    let cycles = if variant == 1 { 4 } else { PASSES / 3 };
    assert!(n >= 1);
    let mut a = vec![0.0f64; n];
    let mut b = vec![0.0f64; n];
    let mut c = vec![0.0f64; n];
    let mut sum = 0u64;
    for _ in 0..warmup {
        init_arrays(&mut a, &mut b, &mut c);
        run_kernel(&mut a, &mut b, &mut c, threads, cycles);
        sum = checksum(&a, &b, &c);
    }
    let mut times = Vec::with_capacity(samples);
    for _ in 0..samples {
        init_arrays(&mut a, &mut b, &mut c);
        let t0 = Instant::now();
        run_kernel(&mut a, &mut b, &mut c, threads, cycles);
        times.push(t0.elapsed().as_nanos() as u64);
        sum = checksum(&a, &b, &c);
    }
    let times_json = times.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
    println!(
        "{{\"checksum\":\"0x{sum:016x}\",\"samples_ns\":[{times_json}],\"threads\":{threads},\"size\":{n}}}"
    );
}

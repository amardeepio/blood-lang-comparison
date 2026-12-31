use std::env;
use std::time::Instant;

const FNV_OFFSET: u64 = 14695981039346656037;
const FNV_PRIME: u64 = 1099511628211;
const MAX_ITER: usize = 2000;

fn mandel_rows(out: &mut [u32], n: usize, row0: usize, rows: usize) {
    let scale = 3.0 / if n > 1 { (n - 1) as f64 } else { 1.0 };
    for local in 0..rows {
        let y = row0 + local;
        let ci = y as f64 * scale - 1.5;
        let orow = &mut out[local * n..(local + 1) * n];
        for x in 0..n {
            let cr = x as f64 * scale - 2.0;
            let mut zr = 0.0f64;
            let mut zi = 0.0f64;
            let mut iter = 0usize;
            while iter < MAX_ITER {
                let zr2 = zr * zr;
                let zi2 = zi * zi;
                if zr2 + zi2 > 4.0 {
                    break;
                }
                let next_zr = zr2 - zi2 + cr;
                let next_zi = 2.0 * zr * zi + ci;
                zr = next_zr;
                zi = next_zi;
                iter += 1;
            }
            orow[x] = iter as u32;
        }
    }
}

fn run_once(out: &mut [u32], n: usize, threads: usize) {
    let workers = threads.min(n);
    if workers <= 1 {
        mandel_rows(out, n, 0, n);
        return;
    }
    let rows_per = n.div_ceil(workers);
    let mut chunks: Vec<(usize, &mut [u32])> = out
        .chunks_mut(rows_per * n)
        .enumerate()
        .map(|(idx, chunk)| (idx * rows_per, chunk))
        .collect();
    std::thread::scope(|scope| {
        for (row0, chunk) in chunks.drain(..) {
            let rows = chunk.len() / n;
            scope.spawn(move || mandel_rows(chunk, n, row0, rows));
        }
    });
}

fn checksum(out: &[u32], n: usize) -> u64 {
    let mut total = 0u64;
    for y in 0..n {
        let mut h = FNV_OFFSET;
        for x in 0..n {
            h ^= out[y * n + x] as u64;
            h = h.wrapping_mul(FNV_PRIME);
        }
        total = total.wrapping_add(h);
    }
    total
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let threads: usize = args.first().and_then(|s| s.parse().ok()).unwrap_or(1).max(1);
    let n: usize = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(768);
    let warmup: usize = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let samples: usize = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(1);
    assert!(n >= 1);
    let mut out = vec![0u32; n * n];
    for _ in 0..warmup {
        run_once(&mut out, n, threads);
    }
    let mut times = Vec::with_capacity(samples);
    for _ in 0..samples {
        let t0 = Instant::now();
        run_once(&mut out, n, threads);
        times.push(t0.elapsed().as_nanos() as u64);
    }
    let sum = checksum(&out, n);
    let times_json = times.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
    println!(
        "{{\"checksum\":\"0x{sum:016x}\",\"samples_ns\":[{times_json}],\"threads\":{threads},\"size\":{n}}}"
    );
}

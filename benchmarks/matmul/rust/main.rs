use std::env;
use std::time::Instant;

const ROW_BLOCK: usize = 16;
const K_BLOCK: usize = 64;
const J_BLOCK: usize = 64;
const FNV_OFFSET: u64 = 14695981039346656037;
const FNV_PRIME: u64 = 1099511628211;

fn matmul_rows(a: &[u64], b: &[u64], c: &mut [u64], n: usize, row0: usize, rows: usize) {
    let mut local = 0usize;
    while local < rows {
        let i_end = (local + ROW_BLOCK).min(rows);
        for i in local..i_end {
            c[i * n..(i + 1) * n].fill(0);
        }
        let mut kk = 0usize;
        while kk < n {
            let k_end = (kk + K_BLOCK).min(n);
            let mut jj = 0usize;
            while jj < n {
                let j_end = (jj + J_BLOCK).min(n);
                for i in local..i_end {
                    let c_row = &mut c[i * n..(i + 1) * n];
                    let a_row = &a[(row0 + i) * n..(row0 + i + 1) * n];
                    for k in kk..k_end {
                        let av = a_row[k];
                        let b_row = &b[k * n..(k + 1) * n];
                        for j in jj..j_end {
                            c_row[j] += av * b_row[j];
                        }
                    }
                }
                jj += J_BLOCK;
            }
            kk += K_BLOCK;
        }
        local += ROW_BLOCK;
    }
}

fn run_once(a: &[u64], b: &[u64], c: &mut [u64], n: usize, threads: usize) {
    let workers = threads.min(n);
    if workers <= 1 {
        matmul_rows(a, b, c, n, 0, n);
        return;
    }
    let rows_per = n.div_ceil(workers);
    let mut chunks: Vec<(usize, &mut [u64])> = c
        .chunks_mut(rows_per * n)
        .enumerate()
        .map(|(idx, chunk)| (idx * rows_per, chunk))
        .collect();
    std::thread::scope(|scope| {
        for (row0, chunk) in chunks.drain(..) {
            let rows = chunk.len() / n;
            scope.spawn(move || matmul_rows(a, b, chunk, n, row0, rows));
        }
    });
}

fn checksum(c: &[u64], n: usize) -> u64 {
    let mut total = 0u64;
    for i in 0..n {
        let mut h = FNV_OFFSET;
        for j in 0..n {
            h ^= c[i * n + j];
            h = h.wrapping_mul(FNV_PRIME);
        }
        total = total.wrapping_add(h);
    }
    total
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let threads: usize = args.first().and_then(|s| s.parse().ok()).unwrap_or(1).max(1);
    let n: usize = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(1024);
    let warmup: usize = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let samples: usize = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(1);
    assert!(n >= 1);
    let cells = n * n;
    let mut a = vec![0u64; cells];
    let mut b = vec![0u64; cells];
    let mut c = vec![0u64; cells];
    for i in 0..n {
        for j in 0..n {
            a[i * n + j] = ((i * 7 + j * 13 + 3) % 11) as u64 + 1;
            b[i * n + j] = ((i * 5 + j * 3 + 1) % 7) as u64 + 1;
        }
    }
    for _ in 0..warmup {
        run_once(&a, &b, &mut c, n, threads);
    }
    let mut times = Vec::with_capacity(samples);
    for _ in 0..samples {
        let t0 = Instant::now();
        run_once(&a, &b, &mut c, n, threads);
        times.push(t0.elapsed().as_nanos() as u64);
    }
    let sum = checksum(&c, n);
    let times_json = times.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
    println!(
        "{{\"checksum\":\"0x{sum:016x}\",\"samples_ns\":[{times_json}],\"threads\":{threads},\"size\":{n}}}"
    );
}

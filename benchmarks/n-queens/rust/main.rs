use std::env;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;

fn count_from(row: u32, n: u32, cols: u64, d1: u64, d2: u64, mask: u64) -> u64 {
    if row == n {
        return 1;
    }
    let mut avail = mask & !(cols | d1 | d2);
    let mut total = 0u64;
    while avail != 0 {
        let bit = avail & avail.wrapping_neg();
        avail -= bit;
        total += count_from(
            row + 1,
            n,
            cols | bit,
            ((d1 | bit) << 1) & mask,
            (d2 | bit) >> 1,
            mask,
        );
    }
    total
}

fn solve_code(code: u64, n: u32, mask: u64) -> u64 {
    let cols = code & 0x1fffff;
    let d1 = (code >> 21) & 0x1fffff;
    let d2 = (code >> 42) & 0x1fffff;
    count_from(2, n, cols, d1, d2, mask)
}

fn make_tasks(n: u32, mask: u64) -> Vec<u64> {
    let mut tasks = Vec::with_capacity((n as usize) * (n as usize));
    for c1 in 0..n {
        let b1 = 1u64 << c1;
        let x1 = (b1 << 1) & mask;
        let y1 = b1 >> 1;
        let mut avail = mask & !(b1 | x1 | y1);
        while avail != 0 {
            let b2 = avail & avail.wrapping_neg();
            avail -= b2;
            let cols = b1 | b2;
            let d1 = ((x1 | b2) << 1) & mask;
            let d2 = (y1 | b2) >> 1;
            tasks.push(cols | (d1 << 21) | (d2 << 42));
        }
    }
    tasks
}

fn run_once(tasks: &[u64], n: u32, mask: u64, threads: usize) -> u64 {
    if threads <= 1 {
        return tasks.iter().fold(0u64, |acc, code| acc.wrapping_add(solve_code(*code, n, mask)));
    }
    let workers = threads.min(tasks.len());
    let next = AtomicU64::new(0);
    let partials: Vec<u64> = std::thread::scope(|scope| {
        let handles: Vec<_> = (0..workers)
            .map(|_| {
                scope.spawn(|| {
                    let mut total = 0u64;
                    loop {
                        let idx = next.fetch_add(1, Ordering::Relaxed);
                        if idx >= tasks.len() as u64 {
                            break;
                        }
                        total = total.wrapping_add(solve_code(tasks[idx as usize], n, mask));
                    }
                    total
                })
            })
            .collect();
        handles.into_iter().map(|h| h.join().unwrap()).collect()
    });
    partials.into_iter().fold(0u64, |acc, v| acc.wrapping_add(v))
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let threads: usize = args.first().and_then(|s| s.parse().ok()).unwrap_or(1).max(1);
    let n: u32 = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(15);
    let warmup: usize = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let samples: usize = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(1);
    assert!((1..=20).contains(&n));
    let mask = (1u64 << n) - 1;
    let tasks = if n < 2 { Vec::new() } else { make_tasks(n, mask) };
    let mut total = 0u64;
    for _ in 0..warmup {
        total = if n == 1 { 1 } else { run_once(&tasks, n, mask, threads) };
    }
    let mut times = Vec::with_capacity(samples);
    for _ in 0..samples {
        let t0 = Instant::now();
        total = if n == 1 { 1 } else { run_once(&tasks, n, mask, threads) };
        times.push(t0.elapsed().as_nanos() as u64);
    }
    let times_json = times.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
    println!(
        "{{\"checksum\":\"0x{total:016x}\",\"samples_ns\":[{times_json}],\"threads\":{threads},\"size\":{n}}}"
    );
}

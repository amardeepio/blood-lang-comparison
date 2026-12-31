use std::env;
use std::time::Instant;

const RECORD_LEN: usize = 11;
const DIGITS: usize = 10;
const VALUE_MOD: u64 = 10_000_000_000;

fn mix64(mut z: u64) -> u64 {
    z = z.wrapping_add(0x9e3779b97f4a7c15);
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
    z ^ (z >> 31)
}

fn init_records(buf: &mut [u8], size: usize) {
    for i in 0..size {
        let mut x = mix64((i as u64) ^ 0x13198a2e03707344) % VALUE_MOD;
        let base = i * RECORD_LEN;
        for j in (0..DIGITS).rev() {
            buf[base + j] = b'0' + (x % 10) as u8;
            x /= 10;
        }
        buf[base + DIGITS] = b'\n';
    }
}

fn parse_region(buf: &[u8], start: usize, end: usize) -> u64 {
    let mut total = 0u64;
    for i in start..end {
        let base = i * RECORD_LEN;
        let mut value = 0u64;
        for j in 0..DIGITS {
            value = value * 10 + (buf[base + j] - b'0') as u64;
        }
        total += value;
    }
    total
}

fn run_once(buf: &[u8], size: usize, threads: usize) -> u64 {
    if threads <= 1 {
        return parse_region(buf, 0, size);
    }
    let workers = threads.min(size);
    let partials: Vec<u64> = std::thread::scope(|scope| {
        let handles: Vec<_> = (0..workers)
            .map(|w| {
                let start = (w * size) / workers;
                let end = ((w + 1) * size) / workers;
                scope.spawn(move || parse_region(buf, start, end))
            })
            .collect();
        handles.into_iter().map(|h| h.join().unwrap()).collect()
    });
    partials.into_iter().fold(0u64, |acc, v| acc.wrapping_add(v))
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let threads: usize = args.first().and_then(|s| s.parse().ok()).unwrap_or(1).max(1);
    let size: usize = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(12_000_000);
    let warmup: usize = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let samples: usize = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(1);
    assert!(size >= 1);
    let mut buf = vec![0u8; size * RECORD_LEN];
    init_records(&mut buf, size);
    for _ in 0..warmup {
        let _ = run_once(&buf, size, threads);
    }
    let mut times = Vec::with_capacity(samples);
    let mut sum = 0u64;
    for _ in 0..samples {
        let t0 = Instant::now();
        sum = run_once(&buf, size, threads);
        times.push(t0.elapsed().as_nanos() as u64);
    }
    let times_json = times.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
    println!(
        "{{\"checksum\":\"0x{sum:016x}\",\"samples_ns\":[{times_json}],\"threads\":{threads},\"size\":{size}}}"
    );
}

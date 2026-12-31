use std::env;
use std::time::Instant;

const DEPTH: u32 = 16;
const FNV_OFFSET: u64 = 14695981039346656037;
const FNV_PRIME: u64 = 1099511628211;

#[allow(dead_code)]
struct Node {
    value: u64,
    left: Option<Box<Node>>,
    right: Option<Box<Node>>,
}

fn build_tree(depth: u32, seed: u64) -> Box<Node> {
    if depth == 0 {
        return Box::new(Node { value: seed, left: None, right: None });
    }
    let left = build_tree(depth - 1, seed);
    let right = build_tree(depth - 1, seed);
    let value = left.value.wrapping_add(right.value).wrapping_add(1);
    Box::new(Node { value, left: Some(left), right: Some(right) })
}

const NODE_COUNT: u64 = (1u64 << (DEPTH + 1)) - 1;

fn tree_hash(index: u64) -> u64 {
    let root = build_tree(DEPTH, index + 1);
    let mut h = FNV_OFFSET;
    h ^= root.value;
    h = h.wrapping_mul(FNV_PRIME);
    h ^= NODE_COUNT;
    h = h.wrapping_mul(FNV_PRIME);
    drop(root);
    h
}

fn run_once(hashes: &mut [u64], threads: usize) {
    let size = hashes.len();
    if threads <= 1 {
        for (i, slot) in hashes.iter_mut().enumerate() {
            *slot = tree_hash(i as u64);
        }
        return;
    }
    let workers = threads.min(size);
    let per = size.div_ceil(workers);
    std::thread::scope(|scope| {
        for (chunk_idx, chunk) in hashes.chunks_mut(per).enumerate() {
            let start = chunk_idx * per;
            scope.spawn(move || {
                for (j, slot) in chunk.iter_mut().enumerate() {
                    *slot = tree_hash((start + j) as u64);
                }
            });
        }
    });
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let threads: usize = args.first().and_then(|s| s.parse().ok()).unwrap_or(1).max(1);
    let size: usize = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(64);
    let warmup: usize = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let samples: usize = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(1);
    assert!(size >= 1);
    let mut hashes = vec![0u64; size];
    for _ in 0..warmup {
        run_once(&mut hashes, threads);
    }
    let mut times = Vec::with_capacity(samples);
    for _ in 0..samples {
        let t0 = Instant::now();
        run_once(&mut hashes, threads);
        times.push(t0.elapsed().as_nanos() as u64);
    }
    let sum = hashes.iter().fold(0u64, |acc, v| acc.wrapping_add(*v));
    let times_json = times.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
    println!(
        "{{\"checksum\":\"0x{sum:016x}\",\"samples_ns\":[{times_json}],\"threads\":{threads},\"size\":{size}}}"
    );
}

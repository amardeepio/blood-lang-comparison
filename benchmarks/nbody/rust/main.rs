use std::env;
use std::time::Instant;

const FNV_OFFSET: u64 = 14695981039346656037;
const FNV_PRIME: u64 = 1099511628211;
const BODIES: usize = 5;
const STEPS: u64 = 1_000_000;
const DT: f64 = 0.01;
const PI: f64 = 3.141592653589793;
const SOLAR_MASS: f64 = 4.0 * PI * PI;
const DAYS_PER_YEAR: f64 = 365.24;

#[derive(Clone, Copy)]
struct System {
    x: [f64; BODIES],
    y: [f64; BODIES],
    z: [f64; BODIES],
    vx: [f64; BODIES],
    vy: [f64; BODIES],
    vz: [f64; BODIES],
    mass: [f64; BODIES],
}

fn initial_system() -> System {
    let mut s = System {
        x: [0.0, 4.84143144246472090e+00, 8.34336671824457987e+00, 1.28943695621391310e+01, 1.53796971148509165e+01],
        y: [0.0, -1.16032004402742839e+00, 4.12479856412430479e+00, -1.51111514016986312e+01, -2.59193146099879641e+01],
        z: [0.0, -1.03622044471123109e-01, -4.03523417114321381e-01, -2.23307578892655734e-01, 1.79258772950371181e-01],
        vx: [0.0, 1.66007664274403694e-03 * DAYS_PER_YEAR, -2.76742510726862411e-03 * DAYS_PER_YEAR, 2.96460137564761618e-03 * DAYS_PER_YEAR, 2.68067772490389322e-03 * DAYS_PER_YEAR],
        vy: [0.0, 7.69901118419740425e-03 * DAYS_PER_YEAR, 4.99852801234917238e-03 * DAYS_PER_YEAR, 2.37847173959480950e-03 * DAYS_PER_YEAR, 1.62824170038242295e-03 * DAYS_PER_YEAR],
        vz: [0.0, -6.90460016972063023e-05 * DAYS_PER_YEAR, 2.30417297573763929e-05 * DAYS_PER_YEAR, -2.96589568540237556e-05 * DAYS_PER_YEAR, -9.51592254519715870e-05 * DAYS_PER_YEAR],
        mass: [SOLAR_MASS, 9.54791938424326609e-04 * SOLAR_MASS, 2.85885980666130812e-04 * SOLAR_MASS, 4.36624404335156298e-05 * SOLAR_MASS, 5.15138902046611451e-05 * SOLAR_MASS],
    };
    let mut px = 0.0;
    let mut py = 0.0;
    let mut pz = 0.0;
    for i in 0..BODIES {
        px += s.vx[i] * s.mass[i];
        py += s.vy[i] * s.mass[i];
        pz += s.vz[i] * s.mass[i];
    }
    s.vx[0] = -px / SOLAR_MASS;
    s.vy[0] = -py / SOLAR_MASS;
    s.vz[0] = -pz / SOLAR_MASS;
    s
}

fn advance(s: &mut System, steps: u64) {
    for _ in 0..steps {
        for i in 0..BODIES {
            let xi = s.x[i];
            let yi = s.y[i];
            let zi = s.z[i];
            let mi = s.mass[i];
            for j in (i + 1)..BODIES {
                let dx = xi - s.x[j];
                let dy = yi - s.y[j];
                let dz = zi - s.z[j];
                let dsquared = dx * dx + dy * dy + dz * dz;
                let distance = dsquared.sqrt();
                let mag = DT / (dsquared * distance);
                let mjm = s.mass[j] * mag;
                let mim = mi * mag;
                s.vx[i] -= dx * mjm;
                s.vy[i] -= dy * mjm;
                s.vz[i] -= dz * mjm;
                s.vx[j] += dx * mim;
                s.vy[j] += dy * mim;
                s.vz[j] += dz * mim;
            }
        }
        for i in 0..BODIES {
            s.x[i] += DT * s.vx[i];
            s.y[i] += DT * s.vy[i];
            s.z[i] += DT * s.vz[i];
        }
    }
}

fn run_once(systems: &mut [System], init: &System, threads: usize, steps: u64) {
    let size = systems.len();
    let workers = threads.min(size);
    if workers <= 1 {
        for s in systems.iter_mut() {
            *s = *init;
            advance(s, steps);
        }
        return;
    }
    let per = size.div_ceil(workers);
    std::thread::scope(|scope| {
        for chunk in systems.chunks_mut(per) {
            scope.spawn(move || {
                for s in chunk.iter_mut() {
                    *s = *init;
                    advance(s, steps);
                }
            });
        }
    });
}

#[inline]
fn hash_double(mut h: u64, v: f64) -> u64 {
    h ^= v.to_bits();
    h.wrapping_mul(FNV_PRIME)
}

fn checksum(systems: &[System]) -> u64 {
    let mut total = 0u64;
    for s in systems {
        let mut h = FNV_OFFSET;
        for v in s.x { h = hash_double(h, v); }
        for v in s.y { h = hash_double(h, v); }
        for v in s.z { h = hash_double(h, v); }
        for v in s.vx { h = hash_double(h, v); }
        for v in s.vy { h = hash_double(h, v); }
        for v in s.vz { h = hash_double(h, v); }
        total = total.wrapping_add(h);
    }
    total
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let threads: usize = args.first().and_then(|s| s.parse().ok()).unwrap_or(1).max(1);
    let size: usize = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(32);
    let warmup: usize = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let samples: usize = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(1);
    let variant: usize = args.get(4).and_then(|s| s.parse().ok()).unwrap_or(0);
    let steps = if variant == 1 { 50_000 } else { STEPS };
    assert!(size >= 1);
    let init = initial_system();
    let mut systems = vec![init; size];
    for _ in 0..warmup {
        run_once(&mut systems, &init, threads, steps);
    }
    let mut times = Vec::with_capacity(samples);
    for _ in 0..samples {
        let t0 = Instant::now();
        run_once(&mut systems, &init, threads, steps);
        times.push(t0.elapsed().as_nanos() as u64);
    }
    let sum = checksum(&systems);
    let times_json = times.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
    println!(
        "{{\"checksum\":\"0x{sum:016x}\",\"samples_ns\":[{times_json}],\"threads\":{threads},\"size\":{size}}}"
    );
}

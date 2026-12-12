//! The native build's half of the land parity test: re-prices the towns
//! test/rs-land.mjs --dump wrote, compares each lot with TypeScript's price
//! bit for bit, and times the native land prices (RUST_PORT_PLAN.md: the
//! engine is built twice from one source, and every parity check runs on both).
//!
//!   node test/rs-land.mjs --dump /tmp/towns && cargo run --release --bin land-check -- /tmp/towns
use std::{fs, path::Path, process::exit, time::Instant};

fn f64s(p: &Path) -> Vec<f64> {
    fs::read(p).unwrap_or_else(|e| { eprintln!("{}: {e}", p.display()); exit(2) })
        .chunks_exact(8).map(|c| f64::from_le_bytes(c.try_into().unwrap())).collect()
}

fn main() {
    let dir = std::env::args().nth(1).unwrap_or_else(|| { eprintln!("usage: land-check <dir>"); exit(2) });
    let mut towns: Vec<_> = fs::read_dir(&dir).expect("dump dir").filter_map(|e| {
        let p = e.ok()?.path();
        let n = p.file_name()?.to_str()?.strip_suffix(".market.json")?.to_string();
        Some(n)
    }).collect();
    towns.sort();
    let (mut lots, mut secs) = (0usize, 0.0f64);
    for t in &towns {
        let base = Path::new(&dir);
        let market = fs::read_to_string(base.join(format!("{t}.market.json"))).unwrap();
        let recs = f64s(&base.join(format!("{t}.recs.f64")));
        let sent = fs::read(base.join(format!("{t}.sent.u8"))).unwrap();
        let ts = f64s(&base.join(format!("{t}.ts.f64")));
        let n = ts.len();
        let t0 = Instant::now();
        let got = engine_rs::land::land_prices(&market, &recs);
        let dt = t0.elapsed().as_secs_f64();
        let mut checked = 0;
        for i in 0..n {
            if sent[i] == 0 { continue; }
            if got[n + i] != 1.0 { eprintln!("FAIL  town {t}: lot {i} was not priced natively"); exit(1); }
            let (a, b) = (ts[i], got[i]);
            if a.to_bits() != b.to_bits() && !(a.is_nan() && b.is_nan()) {
                eprintln!("FAIL  town {t}: lot {i}\n      TypeScript {a} ({:016x})\n      native     {b} ({:016x})", a.to_bits(), b.to_bits());
                exit(1);
            }
            checked += 1;
        }
        println!("ok    town {t}: {checked:>6} lots identical  native {:.0} ms", dt * 1e3);
        lots += checked; secs += dt;
    }
    if lots == 0 { eprintln!("FAIL  no lot compared"); exit(1); }
    println!("the native build's land prices are TypeScript's on {lots} lots in {} towns, bit for bit ({:.1} us a lot)", towns.len(), secs * 1e6 / lots as f64);
}

//! The native build's half of test/rs-state.mjs: each saved state text read
//! into Rust's value tree and written back must be the same to the byte.
//!
//!   node test/rs-state.mjs --dump /tmp/states && cargo run --release --bin json-check -- /tmp/states
use std::{fs, process::exit, time::Instant};

fn main() {
    let dir = std::env::args().nth(1).unwrap_or_else(|| { eprintln!("usage: json-check <dir>"); exit(2) });
    let mut files: Vec<_> = fs::read_dir(&dir).expect("dump dir").filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x == "json")).collect();
    files.sort();
    for f in &files {
        let text = fs::read_to_string(f).expect("utf-8 text");
        let t0 = Instant::now();
        let v = engine_rs::jsvalue::parse(&text).unwrap_or_else(|e| { eprintln!("FAIL  {}: parse error at {}: {}", f.display(), e.0, e.1); exit(1) });
        let t1 = Instant::now();
        let back = engine_rs::jsvalue::stringify(&v);
        let t2 = Instant::now();
        if back != text {
            let i = text.bytes().zip(back.bytes()).take_while(|(a, b)| a == b).count();
            eprintln!("FAIL  {}: differs at byte {i} of {}", f.display(), text.len());
            exit(1);
        }
        println!("ok    {}: {:.1} MB identical (parse {:.0} ms, write {:.0} ms)", f.display(), text.len() as f64 / 1e6, (t1 - t0).as_secs_f64() * 1e3, (t2 - t1).as_secs_f64() * 1e3);
    }
    if files.is_empty() { eprintln!("FAIL  no state compared"); exit(1); }
    println!("the native build reads and writes {} states byte for byte", files.len());
}

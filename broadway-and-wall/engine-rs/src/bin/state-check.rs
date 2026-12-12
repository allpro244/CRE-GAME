//! THE GAME STATE, TYPED, NATIVELY (RUST_PORT_PLAN.md phase 2).
//!
//! Reads each state JSON in a directory (test/rs-state.mjs --typed --dump
//! writes them) into the typed state (src/state/types.rs, generated from
//! types.ts) and back, and reports every value that did not come back.
//!   cargo run --release --bin state-check -- <dir>
use std::time::Instant;

fn main() {
    let dir = std::env::args().nth(1).expect("state-check <dir>");
    let mut files: Vec<_> = std::fs::read_dir(&dir).expect("dir").filter_map(|e| e.ok()).map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "json")).collect();
    files.sort();
    let mut bad = 0;
    for f in &files {
        let text = std::fs::read_to_string(f).expect("read");
        let t = Instant::now();
        match engine_rs::state::check(&text) {
            Ok((0, _)) => println!("ok    {}: {} MB typed and back, every value ({} ms)", f.display(), text.len() / 1_000_000, t.elapsed().as_millis()),
            Ok((n, d)) => {
                bad += 1;
                println!("FAIL  {}: {n} value(s) did not come back, {} kind(s)", f.display(), d.len());
                for (k, c, ex) in d.iter().take(60) { println!("      {c:>6}  {k}\n              e.g. {ex}"); }
            }
            Err(e) => { bad += 1; println!("FAIL  {}: {e}", f.display()); }
        }
    }
    if bad > 0 { std::process::exit(1); }
    println!("the typed state holds every value of {} state(s)", files.len());
}

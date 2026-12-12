//! ONE PORTED STEP OF THE MONTH, TIMED NATIVELY (RUST_PORT_PLAN.md phase 3).
//!
//! Runs a step of `src/month` on fresh copies of one state, read once, and
//! prints its time a run, with the copy's own time taken out. The state and
//! the parcel table are JSON files (RS_DUMP=<dir> in test/rs-step.mjs writes
//! both). For a profile, run it under `valgrind --tool=callgrind`.
//!   cargo run --profile typed --features typed-state --bin step-bench -- <step> <state.json> <parcels.json> [runs]
use std::time::Instant;

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let (step, state, parcels) = (&a[1], &a[2], &a[3]);
    let n: u32 = a.get(4).map_or(10, |x| x.parse().expect("runs"));
    engine_rs::state::load_parcels(&std::fs::read_to_string(parcels).expect("parcels")).expect("parcel table");
    let text = std::fs::read_to_string(state).expect("state");
    let t = Instant::now();
    engine_rs::month::step_n("__clone", &text, n).expect("copy");
    let copy = t.elapsed().as_secs_f64();
    let t = Instant::now();
    engine_rs::month::step_n(step, &text, n).expect("step");
    let all = t.elapsed().as_secs_f64();
    println!("{step}: {:.3} ms a run natively ({n} runs; the copy of the state, {:.3} ms, taken out)", 1e3 * (all - copy) / n as f64, 1e3 * copy / n as f64);
}

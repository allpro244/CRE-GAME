//! A study tool (FINDINGS_TOWN_MARKET.md): a town with nobody playing, its market read every month, one row a year.
//!   node tools/month-bench.mjs <dir> --size town --dev village --seed 1 --run 1001     (then: month-bench new <dir>)
//!   BW_LANES=1 cargo run --release --features typed-state --bin town-market -- <dir> <years> <rows.jsonl> [census every n years] [read each nth deed]
use engine_rs::month::tradecensus::{on_held, Tally};
use std::io::Write;
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let rd = |p: String| std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{p}: {e}"));
    let num = |i: usize, d: usize| a.get(i).map_or(d, |x| x.parse().unwrap());
    let (dir, years, every, nth) = (&a[0], num(1, 60), num(3, 5), num(4, 1));
    for r in [engine_rs::parcels_load(&rd(format!("{dir}/parcels.json"))), engine_rs::adjacency_load(&rd(format!("{dir}/adjacency.json"))), engine_rs::state_hold(&rd(format!("{dir}/m000.json")))] { assert!(!r.starts_with("error"), "{r}"); }
    let mut out = std::fs::File::create(&a[2]).unwrap();
    let mut t = Tally::default();
    on_held(|s, _| t.month(s));
    for m in 1..=years * 12 {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "month {m}: {r}");
        assert!(!r.contains("\"over\":true"), "the game is over at month {m}: the world has stopped");
        on_held(|s, _| t.month(s));
        if m % 12 == 0 {
            let y = m / 12;
            let row = on_held(|s, p| t.year(s, p, if every > 0 && y % every == 0 { nth } else { 0 }));
            writeln!(out, "{row}").unwrap();
        }
    }
    let end = engine_rs::state_held();
    println!("{dir} {years}y fnv {:016x}", end.bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3)));
}

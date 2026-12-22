// econrun <townDir> <seed> <months> <outPrefix> [startState.json.gz] : plays a town with nobody in it and writes a
// monthly JSONL of the economy, plus a full gz state every STATE_EVERY months.
use engine_rs::state::types::*;
use serde_json::{json, Value, Map};
use std::io::{Read, Write};
fn rd(p: &str) -> String {
    if p.ends_with(".gz") { let mut s = String::new(); flate2::read::GzDecoder::new(std::fs::File::open(p).expect(p)).read_to_string(&mut s).unwrap(); s }
    else { std::fs::read_to_string(p).expect(p) }
}
fn ok(r: String, w: &str) -> String { if r.starts_with("error") { panic!("{w}: {}", &r[..r.len().min(500)]); } r }
fn v<T: serde::Serialize>(x: &T) -> Value { serde_json::to_value(x).unwrap() }
fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a[1] == "rates" { return rates(&a[2], &a[3..]); }
    let (dir, seed, months, out) = (&a[1], a[2].parse::<f64>().unwrap(), a[3].parse::<usize>().unwrap(), &a[4]);
    let every: usize = std::env::var("STATE_EVERY").ok().and_then(|x| x.parse().ok()).unwrap_or(60);
    ok(engine_rs::parcels_load(&rd(&format!("{dir}/parcels.json.gz"))), "parcels");
    ok(engine_rs::adjacency_load(&rd(&format!("{dir}/adjacency.json.gz"))), "adjacency");
    if let Some(st) = a.get(5) {
        let e = engine_rs::state_hold(&rd(st)); assert!(e.is_empty(), "{e}");
    } else {
        let args = rd(&format!("{dir}/newgame.json")).replace("\"SEED\"", &format!("{}", seed as i64));
        let made = ok(engine_rs::creation_json("newGame", &args, "null"), "newGame");
        let st: String = serde_json::from_str(made.split('\u{1}').nth(1).unwrap()).unwrap();
        let got = ok(engine_rs::creation_json("firstListings", "[]", &st), "firstListings");
        let e = engine_rs::state_hold(got.split('\u{1}').next().unwrap()); assert!(e.is_empty(), "{e}");
    }
    let mut f = std::io::BufWriter::new(std::fs::File::create(format!("{out}.jsonl")).unwrap());
    let t0 = std::time::Instant::now();
    sample(&mut f, 0.0);
    for i in 0..months {
        let t = std::time::Instant::now();
        let r = ok(engine_rs::month_run_held(r#"{"prologue":true}"#, 0), "month");
        let rv: Value = serde_json::from_str(&r).unwrap(); assert!(rv["at"].is_null(), "stops at {}", rv["at"]);
        let _ = engine_rs::month::with_held(|s| { if s.gameOver.val().is_some() { eprintln!("resurrected at {}", v(&s.month)); s.gameOver = engine_rs::state::Nullable::Null; s.cash.0 = s.cash.0.max(6e6); } Ok(()) });
        sample(&mut f, t.elapsed().as_secs_f64());
        if every > 0 && (i + 1) % every == 0 { dump(out, i + 1); f.flush().unwrap(); }
        if (i + 1) % 60 == 0 { eprintln!("{out} m{} {:.2}s/mo", i + 1, t0.elapsed().as_secs_f64() / (i + 1) as f64); }
    }
    f.flush().unwrap();
    eprintln!("{out} done {:.1}s", t0.elapsed().as_secs_f64());
}
fn dump(out: &str, m: usize) {
    let t = ok(engine_rs::state_held(), "held");
    let mut z = flate2::write::GzEncoder::new(std::fs::File::create(format!("{out}-m{m:04}.json.gz")).unwrap(), flate2::Compression::fast());
    z.write_all(t.as_bytes()).unwrap(); z.finish().unwrap();
}
/// econrun rates <townDir> <state>...: what Cordage quotes a clean borrower on each state, by its own price
fn rates(dir: &str, states: &[String]) {
    use engine_rs::month::{pricing, privatecredit, quote as q};
    ok(engine_rs::parcels_load(&rd(&format!("{dir}/parcels.json.gz"))), "parcels");
    ok(engine_rs::adjacency_load(&rd(&format!("{dir}/adjacency.json.gz"))), "adjacency");
    println!("state,index,short,bridge,mezz,private_low,bank_fixed,fund_open");
    for st in states {
        let e = engine_rs::state_hold(&rd(st)); assert!(e.is_empty(), "{e}");
        engine_rs::month::with_held(|s| {
            s.econ.deskPx = None; // the month's published prices: read them again off the books
            let (cordage, mezz, savings) = (q::product_by_id("cordage").unwrap(), q::product_by_id("mezz").unwrap(), q::product_by_id("savings").unwrap());
            let short = pricing::short_index_of(&s.econ);
            let (mut br, mut mz, mut bk) = (0.0, 0.0, 0.0);
            for k in ["office", "retail", "multifamily", "industrial"] {
                br += pricing::bank_rate_pct(short, q::product_spread(s, &cordage, None, Some(k)), 0.0, 0.0, 0.0) / 4.0;
                bk += pricing::bank_rate_pct(s.econ.indexRate.0, q::product_spread(s, &savings, None, Some(k)), 0.0, 0.0, 0.0) / 4.0;
                let attach = 0.6;
                let top = q::stated_ltv(s, &mezz, Some(k), Some("standard"), attach, q::LossAt::default(), 1.0, false);
                mz += pricing::bank_rate_pct(s.econ.indexRate.0, pricing::live_spread(&pricing::desk_px_of(s, mezz.lender), q::loss_class_of(&mezz), q::loan_el(s, &mezz, top.max(attach + 0.05), Some(k), attach)), 0.0, 0.0, 0.0) / 4.0;
            }
            println!("{st},{:.2},{short:.2},{br:.2},{mz:.2},{:.2},{bk:.2},{}", s.econ.indexRate.0, privatecredit::private_base(s), q::window_open(s, &cordage));
            Ok(())
        }).unwrap();
    }
}
include!("sample.rs");

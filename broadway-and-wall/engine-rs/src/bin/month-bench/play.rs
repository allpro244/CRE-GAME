//! THE MONTH, TIMED AND FINGERPRINTED NATIVELY (CPU_SCALING_PLAN.md; it stands in for the deleted tools/native-bench).
//!
//! Plays months as the desktop app plays them (parcels_load, adjacency_load, state_hold, month_run_held, stopAt,
//! state_held) on a town tools/month-bench.mjs wrote, prints each month's time and the slowest steps, and writes a
//! fingerprint of the whole state's text after every month, so two builds can be compared byte for byte.
//!   cargo run --release --features typed-state --bin month-bench -- new  <town dir>
//!   cargo run --release --features typed-state --bin month-bench -- play <town dir> <state.json> <months> [--fp <file>]
//!       [--save <dir> --at 12,60,120] [--steps] [--span] [--dump <dir>]
//! `--steps` with BW_LANES=1 also says what of each step one core plays alone, and what the step would take on 2, 4 and 8
//! lanes, on a PC of any size: every item of every batch is timed and dealt out as lanes.rs deals them.
//!   cargo run --release --features typed-state --bin month-bench -- ahead <town dir> <state.json> <months> [--fp <file>]
//! `ahead`: each month on the app's second engine thread, the state lent to it and passed back (month/mod.rs PASSED).
use std::collections::BTreeMap;
use std::time::Instant;

pub(super) fn fnv(text: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in text.bytes() { h ^= b as u64; h = h.wrapping_mul(0x100000001b3); }
    format!("{h:016x}")
}
pub(super) fn read(p: &str) -> String { std::fs::read_to_string(p).unwrap_or_else(|e| panic!("{p}: {e}")) }
pub(super) fn ok(r: String, what: &str) -> String { assert!(!r.starts_with("error"), "{what}: {}", &r[..r.len().min(300)]); r }
fn after(s: &str) -> &str { &s[s.find('\u{1}').expect("a returned value") + 1..] }
/// The clock the engine is handed to time its steps by: ms since the first look.
pub(super) fn clock() -> f64 { static FROM: std::sync::OnceLock<Instant> = std::sync::OnceLock::new(); FROM.get_or_init(Instant::now).elapsed().as_secs_f64() * 1e3 }
pub(super) fn ms(t: Instant) -> f64 { t.elapsed().as_secs_f64() * 1e3 }

pub fn town(dir: &str) {
    let t = Instant::now();
    ok(engine_rs::parcels_load(&read(&format!("{dir}/parcels.json"))), "parcels_load");
    ok(engine_rs::adjacency_load(&read(&format!("{dir}/adjacency.json"))), "adjacency_load");
    eprintln!("town loaded in {:.0} ms", ms(t));
}

/// A new game as the page deals it (state/nativeNewGame.ts, then townIdentity.ts openingState), into m000.json.
fn new_game(dir: &str) {
    town(dir);
    let deal: serde_json::Value = serde_json::from_str(&read(&format!("{dir}/deal.json"))).expect("deal.json");
    let t = Instant::now();
    let mut setup = deal["setup"].clone();
    let name = ok(engine_rs::creation_json("generateFirmName", &serde_json::json!([deal["seed"]]).to_string(), "null"), "generateFirmName");
    let name: serde_json::Value = serde_json::from_str(after(&name)).unwrap();
    setup["firmName"] = name["name"].clone();
    let args = serde_json::json!([deal["runSeed"], deal["money"], setup, deal["where"], true]);
    let made = ok(engine_rs::creation_json("newGame", &args.to_string(), "null"), "newGame");
    let made: String = serde_json::from_str(after(&made)).unwrap();
    // the opening's steps by the clock: each lasts till the next begins
    static STEPS: std::sync::Mutex<Vec<(String, f64)>> = std::sync::Mutex::new(Vec::new());
    let _ = engine_rs::creation::dealt::TOLD.set(|name| STEPS.lock().unwrap().push((name.into(), clock())));
    let town_ms = ms(t);
    let listed = ok(engine_rs::creation_json("firstListings", "[]", &made), "firstListings");
    let (steps, end) = (std::mem::take(&mut *STEPS.lock().unwrap()), clock());
    println!("firms, banks and books {town_ms:.0} ms, then the opening's long steps, ms:");
    for (i, (name, from)) in steps.iter().enumerate() {
        let took = steps.get(i + 1).map_or(end, |x| x.1) - from;
        if took >= 50.0 { println!("{took:8.0}  {name}"); }
    }
    // stamped in the text itself: read into a JSON value and written again, its maps would come out in another order, and
    // a map's order is the order a month sums it in
    let mut s = listed[..listed.find('\u{1}').unwrap()].to_string();
    for k in ["cityIsland", "citySize", "cityDev", "citySeed", "cityPlan", "cityLots", "cityParks", "cityStreets"] {
        // newGame was told the size and the lots; whole numbers are written with their .0
        let (field, told) = (format!("\"{k}\":{}", deal["stamp"][k]), format!("\"{k}\":"));
        if let Some(at) = s.find(&told) { assert!(s[at..].starts_with(&field), "the opening state has another {k}"); continue; }
        s.insert_str(1, &(field + ","));
    }
    assert!(!s.contains("\"autoLeaseNew\":"), "the opening state has autoLeaseNew");
    s.insert_str(1, "\"autoLeaseNew\":false,");
    // written as Rust writes a state it holds
    let held = engine_rs::state_hold(&s);
    assert!(!held.starts_with("error"), "state_hold: {held}");
    let out = ok(engine_rs::state_held(), "state_held");
    std::fs::write(format!("{dir}/m000.json"), &out).unwrap();
    println!("new game dealt in {:.0} ms, {:.1} MB, fnv {}", ms(t), out.len() as f64 / 1e6, fnv(&out));
}

fn play(a: &[String]) {
    let (dir, state, n) = (&a[0], &a[1], a[2].parse::<usize>().expect("months"));
    let opt = |k: &str| a.iter().position(|x| x == k).map(|i| a[i + 1].clone());
    let has = |k: &str| a.iter().any(|x| x == k);
    let at: Vec<usize> = opt("--at").map(|s| s.split(',').map(|x| x.parse().unwrap()).collect()).unwrap_or_default();
    town(dir);
    let t = Instant::now();
    let held = engine_rs::state_hold(&read(state));
    assert!(held.is_empty(), "state_hold: {held}");
    let hold_ms = ms(t);
    let rule = ok(engine_rs::iface_call("stopRuleData", "[null]", true), "stopRuleData");
    let rule = rule.split('\u{1}').nth(1).unwrap().to_string();
    let (mut fps, mut runs, mut outs, mut stops) = (String::new(), Vec::new(), Vec::new(), Vec::new());
    let mut steps: BTreeMap<&'static str, [f64; 5]> = BTreeMap::new();
    for i in 1..=n {
        if has("--steps") { engine_rs::month::runner::profile_start(clock); }
        let t = Instant::now();
        let r = ok(engine_rs::month_run_held(if has("--span") { "{}" } else { r#"{"prologue":true}"# }, 0), "month_run_held");
        runs.push(ms(t));
        assert!(r.starts_with("{\"at\":null"), "the runner stops: {r}");
        if has("--steps") { for (k, v) in engine_rs::month::runner::profile_take() { let e = steps.entry(k).or_default(); for j in 0..5 { e[j] += v[j]; } } }
        let t = Instant::now();
        ok(engine_rs::iface_call("stopAt", &format!("[{rule}]"), true), "stopAt");
        stops.push(ms(t));
        let t = Instant::now();
        let out = ok(engine_rs::state_held(), "state_held");
        outs.push(ms(t));
        let o: serde_json::Value = serde_json::from_str(&out).unwrap();
        let month = o["month"].as_f64().unwrap() as usize;
        let line = format!("month {month} cash {} chars {} fnv {}", o["cash"], out.len(), fnv(&out));
        println!("{line}   run {:.0} ms  stop {:.0} ms  out {:.0} ms", runs[i - 1], stops[i - 1], outs[i - 1]);
        fps += &line; fps.push('\n');
        if let (Some(d), true) = (opt("--save"), at.contains(&month)) { std::fs::write(format!("{d}/m{month:03}.json"), &out).unwrap(); }
        if let Some(d) = opt("--dump") { std::fs::write(format!("{d}/m{month:03}.json"), &out).unwrap(); }
        if !o["gameOver"].is_null() { println!("the game is over"); break; }
    }
    if let Some(f) = opt("--fp") { std::fs::write(f, fps).unwrap(); }
    let mean = |v: &[f64]| v.iter().sum::<f64>() / v.len().max(1) as f64;
    let min = |v: &[f64]| v.iter().cloned().fold(f64::MAX, f64::min);
    println!("mean month {:.0} ms (best {:.0}), stop {:.0} ms, state out {:.0} ms, state in {:.0} ms", mean(&runs), min(&runs), mean(&stops), mean(&outs), hold_ms);
    if has("--steps") {
        let mut v: Vec<_> = steps.into_iter().collect();
        v.sort_by(|a, b| b.1[4].total_cmp(&a.1[4]));
        v.insert(0, ("all steps", std::array::from_fn(|j| v.iter().map(|x| x.1[j]).sum())));
        println!("ms a month, with BW_LANES=1\n  1 lane   alone  2 lanes  4 lanes  8 lanes");
        for (k, t) in v.iter().take(40) { println!("{}  {k}", t.iter().map(|t| format!("{:>8.1}", t / runs.len() as f64)).collect::<Vec<_>>().join(" ")); }
        println!("the batches, ms a month: times, items, on 1 lane, on 8, the longest item of each");
        let mut b: Vec<_> = engine_rs::month::lanes::batch_places().into_iter().collect();
        b.sort_by(|a, b| b.1.3.total_cmp(&a.1.3));
        let m = runs.len() as f64;
        for ((file, line), (times, items, one, eight, long)) in b.iter().take(40) { println!("{:>8.1} {:>9.1} {:>8.1} {:>8.1} {:>8.1}  {}:{line}", *times as f64 / m, *items as f64 / m, one / m, eight / m, long / m, file.rsplit('/').next().unwrap()); }
    }
}

/// Each month as the app plays one ahead (state/nativeMonth.ts): the first thread lends its state, the second plays the
/// month and leaves the state it ends on, and the first takes it and holds just what the second's text says.
fn ahead(a: &[String]) {
    use engine_rs::month::{lend, let_go, passed_with_cuts, take_passed};
    use std::sync::mpsc::channel;
    let (dir, n) = (a[0].clone(), a[2].parse::<usize>().expect("months"));
    let (ask, asked) = channel::<String>();
    let (tell, told) = channel::<(String, [f64; 3])>();
    let second = { let dir = dir.clone(); std::thread::Builder::new().stack_size(8 << 20).spawn(move || {
        town(&dir);
        for key in asked {
            let t = Instant::now();
            take_passed(&key).unwrap();
            let took = ms(t);
            let t = Instant::now();
            ok(engine_rs::month_run_held(r#"{"prologue":true}"#, 0), "month_run_held");
            let ran = ms(t);
            let t = Instant::now();
            lend("back").unwrap();
            let_go();
            let text = passed_with_cuts("back").unwrap().split_once('\u{1}').expect("its cuts").1.to_string();
            tell.send((text, [took, ran, ms(t)])).unwrap();
        }
    }).unwrap() };
    town(&dir);
    let held = engine_rs::state_hold(&read(&a[1]));
    assert!(held.is_empty(), "state_hold: {held}");
    let mut fps = String::new();
    for i in 0..n {
        let key = format!("s{i}");
        let t = Instant::now();
        lend(&key).unwrap();
        let lent = ms(t);
        ask.send(key).unwrap();
        let (text, [took, ran, passed]) = told.recv().expect("the second thread");
        let t = Instant::now();
        take_passed("back").unwrap();
        let back = ms(t);
        assert!(take_passed("back").is_err(), "a state is taken once");
        assert!(engine_rs::state_held() == text, "the first thread holds another state than the text says");
        let o: serde_json::Value = serde_json::from_str(&text).unwrap();
        let line = format!("month {} cash {} chars {} fnv {}", o["month"].as_f64().unwrap(), o["cash"], text.len(), fnv(&text));
        println!("{line}   lend {lent:.0} ms  take {took:.0} ms  run {ran:.0} ms  pass {passed:.0} ms  take back {back:.0} ms");
        fps += &line; fps.push('\n');
    }
    drop(ask);
    second.join().unwrap();
    if let Some(i) = a.iter().position(|x| x == "--fp") { std::fs::write(&a[i + 1], fps).unwrap(); }
}

pub fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    match a.first().map(String::as_str) {
        Some("new") => new_game(&a[1]),
        Some("book") if a.len() == 4 => super::book::book(&a[1..]),
        Some("career") if a.len() >= 4 => super::career::run(&a[1..]),
        Some("play") => play(&a[1..]),
        Some("ahead") => ahead(&a[1..]),
        _ => { eprintln!("month-bench new DIR | play | ahead DIR STATE MONTHS [...] | career DIR START END [--save M,...] [--steps] | book DIR START OUT"); std::process::exit(2) }
    }
}

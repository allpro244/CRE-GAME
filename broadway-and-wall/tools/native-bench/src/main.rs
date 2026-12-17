//! The engine natively (the desktop app's engine-gd, without Godot): the town and the state in, the screens' reads,
//! a whole month on the held state with each entry of the runner timed, the state out, and k engines side by side.
//! CPU_USE_REPORT.md reads it.
use std::time::Instant;
fn ms(t: Instant) -> f64 { t.elapsed().as_secs_f64() * 1e3 }
fn main() {
    let d = std::env::args().nth(1).expect("dump dir");
    let rd = |f: &str| std::fs::read_to_string(format!("{d}/{f}")).unwrap();
    let (state, parcels, adj) = (rd("state.json"), rd("parcels.json"), rd("adjacency.json"));
    let sample: Vec<String> = serde_json::from_str(&std::env::args().nth(2).unwrap_or("[]".into())).unwrap();
    let t = Instant::now(); assert!(!engine_rs::parcels_load(&parcels).starts_with("error")); engine_rs::adjacency_load(&adj);
    println!("town load (parcels {:.1} MB + adjacency): {:.0} ms", parcels.len() as f64 / 1e6, ms(t));
    let t = Instant::now(); for _ in 0..3 { let r = engine_rs::state_hold(&state); assert!(r.is_empty(), "{r}"); }
    println!("state_hold ({:.1} MB): {:.0} ms", state.len() as f64 / 1e6, ms(t) / 3.0);
    let t = Instant::now(); for _ in 0..3 { engine_rs::state_held(); }
    println!("state_held (out): {:.0} ms", ms(t) / 3.0);
    for name in ["useSf", "uses", "demandNow", "districtLabel", "scoreParts"] {
        let t = Instant::now(); let mut m = 0;
        for _ in 0..20 { for b in &sample { let a = if name == "useSf" { format!("[\"{b}\",\"office\"]") } else { format!("[\"{b}\"]") }; engine_rs::iface_call(name, &a, true); m += 1; } }
        if m > 0 { println!("  read {name}: {:.2} us", ms(t) * 1e3 / m as f64); }
    }
    // the whole month, as the desktop app plays it (nativeMonth.ts: hold, month_run_held with the prologue, out)
    let runs: usize = std::env::var("RUNS").ok().and_then(|x| x.parse().ok()).unwrap_or(2);
    let mut prof: std::collections::BTreeMap<&str, f64> = Default::default();
    let mut walls = vec![];
    let mut out0 = String::new();
    for r in 0..runs {
        engine_rs::state_hold(&state);
        engine_rs::month::runner::profile_start();
        let t = Instant::now();
        let a = engine_rs::month_run_held("{\"prologue\":true}", 0);
        walls.push(ms(t));
        assert!(a.starts_with("{\"at\":null"), "{a}");
        for (n, m) in engine_rs::month::runner::profile_take() { *prof.entry(n).or_default() += m / runs as f64; }
        let out = engine_rs::state_held();
        if r == 0 { out0 = out; } else { assert!(out == out0, "the same month twice gave two states"); }
    }
    let total: f64 = prof.values().sum();
    println!("a whole month natively: {:?} ms (entries {total:.0} ms)", walls.iter().map(|x| x.round()).collect::<Vec<_>>());
    let mut v: Vec<_> = prof.into_iter().collect();
    v.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap());
    for (n, m) in v.iter().take(25) { println!("  {n:32} {m:8.1} ms {:5.1}%", 100.0 * m / total); }
    // k engines side by side, each its own town and state (the thread_locals), each a whole month: do they scale, and
    // is each thread's month byte for byte the one-thread month?
    let threads: Vec<usize> = std::env::var("THREADS").ok().map(|x| x.split(',').map(|y| y.parse().unwrap()).collect()).unwrap_or(vec![1, 2, 4]);
    for k in threads {
        let t = Instant::now();
        let hs: Vec<_> = (0..k).map(|_| { let (p, a, s) = (parcels.clone(), adj.clone(), state.clone()); std::thread::spawn(move || {
            engine_rs::parcels_load(&p); engine_rs::adjacency_load(&a); engine_rs::state_hold(&s);
            engine_rs::month_run_held("{\"prologue\":true}", 0); engine_rs::state_held() }) }).collect();
        let same = hs.into_iter().map(|h| h.join().unwrap() == out0).all(|x| x);
        println!("  {k} engine thread(s) side by side, each town + hold + month + out: {:.0} ms wall; every month identical to one thread's: {same}", ms(t));
    }
}

//! The switch's calls natively: hold, the screens' reads, the month's Rust stretches on the held state, the state out.
use std::time::Instant;
fn main() {
    let d = std::env::args().nth(1).expect("dump dir");
    let rd = |f: &str| std::fs::read_to_string(format!("{d}/{f}")).unwrap();
    let (state, parcels, adj) = (rd("state.json"), rd("parcels.json"), rd("adjacency.json"));
    let sample: Vec<String> = serde_json::from_str(&std::env::args().nth(2).expect("sample json")).unwrap();
    let t = Instant::now(); assert_eq!(engine_rs::parcels_load(&parcels).starts_with("error"), false); engine_rs::adjacency_load(&adj);
    let town = t.elapsed().as_secs_f64() * 1e3;
    let t = Instant::now(); for _ in 0..5 { let r = engine_rs::state_hold(&state); assert!(r.is_empty(), "{r}"); }
    let hold = t.elapsed().as_secs_f64() * 1e3 / 5.0;
    let calls: Vec<(&str, String)> = sample.iter().flat_map(|b| vec![
        ("useSf", format!("[\"{b}\",\"office\"]")), ("uses", format!("[\"{b}\"]")), ("demandNow", format!("[\"{b}\"]")),
        ("districtLabel", format!("[\"{b}\"]")), ("scoreParts", format!("[\"{b}\"]"))]).collect();
    let t = Instant::now(); let mut k = 0;
    for _ in 0..50 { for (n, a) in &calls { let r = engine_rs::iface_call(n, a, true); assert!(!r.starts_with("error"), "{n} {r}"); k += 1; } }
    let read = t.elapsed().as_secs_f64() * 1e6 / k as f64;
    for name in ["useSf", "uses", "demandNow", "districtLabel", "scoreParts"] {
        let t = Instant::now(); let mut m = 0;
        for _ in 0..20 { for (n, a) in calls.iter().filter(|c| c.0 == name) { engine_rs::iface_call(n, a, true); m += 1; } }
        println!("  {name}: {:.2} us", t.elapsed().as_secs_f64() * 1e6 / m as f64);
    }
    let t = Instant::now(); for _ in 0..5 { engine_rs::state_held(); } let out = t.elapsed().as_secs_f64() * 1e3 / 5.0;
    // the month's Rust stretches on the held state: from after monthSetup to firmsYield, and after it to the end
    let table: Vec<(String, String, String)> = serde_json::from_str(&engine_rs::month_table()).unwrap();
    let at = |n: &str| table.iter().position(|e| e.0 == n).unwrap() as u32;
    let mut month = 0.0; let mut stops = vec![];
    for from in [at("monthSetup") + 1, at("firmsYield") + 1] {
        engine_rs::state_hold(&state);
        let t = Instant::now(); let r = engine_rs::month_run_held("{}", from); month += t.elapsed().as_secs_f64() * 1e3;
        stops.push(r.chars().take(40).collect::<String>());
    }
    // each ported step on its own (a fresh copy each, the copy's time taken out)
    let mut per: Vec<(String, f64)> = vec![];
    let copy = { let t = Instant::now(); engine_rs::month::step_n("__clone", &state, 3).unwrap(); t.elapsed().as_secs_f64() / 3.0 };
    for e in table.iter().filter(|e| e.1 == "rs") {
        let t = Instant::now();
        if engine_rs::month::step_n(&e.0, &state, 3).is_ok() { per.push((e.0.clone(), (t.elapsed().as_secs_f64() / 3.0 - copy) * 1e3)); }
    }
    per.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap());
    let total: f64 = per.iter().map(|p| p.1).sum();
    println!("  steps one by one: {total:.0} ms in {} steps (a copy {:.0} ms); slowest: {}", per.len(), copy * 1e3,
        per.iter().take(10).map(|(n, m)| format!("{n} {m:.0}")).collect::<Vec<_>>().join(", "));
    // several engines side by side: each thread loads the town and a state of its own (the thread_locals) and runs the
    // firms' step on it; the wall time against one thread says whether they scale
    for k in [1usize, 2, 4] {
        let t = Instant::now();
        let hs: Vec<_> = (0..k).map(|_| { let (p, a, s) = (parcels.clone(), adj.clone(), state.clone()); std::thread::spawn(move || {
            engine_rs::parcels_load(&p); engine_rs::adjacency_load(&a); engine_rs::month::step_n("tickRivals", &s, 2).unwrap(); }) }).collect();
        for h in hs { h.join().unwrap(); }
        println!("  {k} thread(s), each its own town, state and 2 firms' turns: {:.0} ms wall", t.elapsed().as_secs_f64() * 1e3);
    }
    // does the runner run refreshDevelopmentFeasibility every month?
    println!("  runner table: {}", table.iter().filter(|e| e.0.contains("Feasibility") || e.0 == "tickRivals").map(|e| format!("{} {} {}", e.0, e.1, e.2)).collect::<Vec<_>>().join("; "));
    println!("native: town load {town:.0} ms, hold {hold:.0} ms, read {read:.2} us ({k} calls), state out {out:.0} ms, the month's Rust stretches {month:.0} ms ({stops:?})");
}

// Months of a held game, natively, timed, with each month's state hash: months parcels.json adjacency.json state.json [n] [out]
use std::time::Instant;
fn fnv(t: &str) -> String { let mut h: u64 = 0xcbf29ce484222325; for b in t.bytes() { h ^= b as u64; h = h.wrapping_mul(0x100000001b3); } format!("{h:016x}") }
/// The clock the engine is handed to time its steps by: ms since the first look.
fn clock() -> f64 { static FROM: std::sync::OnceLock<Instant> = std::sync::OnceLock::new(); FROM.get_or_init(Instant::now).elapsed().as_secs_f64() * 1e3 }
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let rd = |p: &str| std::fs::read_to_string(p).unwrap();
    let n: usize = a.get(4).map_or(6, |x| x.parse().unwrap());
    engine_rs::parcels_load(&rd(&a[1])); engine_rs::adjacency_load(&rd(&a[2]));
    let st = rd(&a[3]); let st = st.split('\u{1}').next().unwrap();
    let h = engine_rs::state_hold(st); assert!(h.is_empty(), "{h}");
    let (mut sum, mut out) = (0.0, String::new());
    let mut steps = std::collections::HashMap::new();
    for i in 0..n {
        engine_rs::month::runner::profile_start(clock);
        let t = Instant::now();
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        let ms = t.elapsed().as_secs_f64() * 1e3; sum += ms;
        assert!(!r.starts_with("error"), "{r}");
        for (k, v) in engine_rs::month::runner::profile_take() { *steps.entry(k).or_insert(0.0) += v[0]; }
        let t = Instant::now(); out = engine_rs::state_held();
        println!("month {i}: {ms:.0} ms, state_held {:.0} ms, {} bytes, {}", t.elapsed().as_secs_f64() * 1e3, out.len(), fnv(&out));
    }
    let mut v: Vec<_> = steps.into_iter().collect(); v.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap());
    for (k, ms) in v.iter().take(30) { println!("  {:7.1} ms/month {k}", ms / n as f64); }
    println!("average {:.0} ms", sum / n as f64);
    if let Some(p) = a.get(5) { std::fs::write(p, &out).unwrap(); }
}

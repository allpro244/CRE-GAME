//! HOW FAST NEW BUILDINGS LET, AGAINST WHAT THEIR BUILDERS PLANNED ON: every building of offices, shops or sheds finished with
//! nobody playing: the share signed for when it opens, and let 6, 12, 24 and 36 months on, beside the plan's own clock.
//!   let-clock <town dir> <years> <out.jsonl>
#[cfg(not(feature = "typed-state"))]
fn main() { eprintln!("let-clock needs --features typed-state"); }

#[cfg(feature = "typed-state")]
fn main() {
    use engine_rs::land::value::Letting;
    use engine_rs::month::{land, lots, with_held};
    use std::collections::HashMap;
    use std::io::Write;
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (dir, years, out) = (&a[0], a[1].parse::<usize>().expect("years"), &a[2]);
    let read = |p: String| std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{p}: {e}"));
    assert!(!engine_rs::parcels_load(&read(format!("{dir}/parcels.json"))).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&read(format!("{dir}/adjacency.json"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&read(format!("{dir}/m000.json"))), "");
    let mut file = std::fs::File::create(out).unwrap();
    // a job under way -> (use, feet, start, feet signed); a building opened -> (use, when)
    let mut jobs: HashMap<String, (String, f64, f64, f64, f64)> = HashMap::new();
    let mut open: Vec<(String, String, f64)> = Vec::new();
    for _ in 0..years * 12 {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
        with_held(|s| {
            s.gameOver = engine_rs::state::Nullable::Null;
            let s = &*s;
            let m = s.month.0;
            let now: HashMap<String, (String, f64, f64, f64, f64)> = s.cityJobs.iter().flatten().filter(|j| ["office", "retail", "industrial"].contains(&j.r#use.as_str()))
                .map(|j| (j.bbl.to_string(), (j.r#use.to_string(), j.sf.0, j.startM.0, j.deliverM.0, j.signed.iter().flatten().map(|x| x.sf.0).sum()))).collect();
            let mk = land::market_of(&s.econ).expect("a land market");
            lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                let let_now = |bbl: &str, u: &str| s.econ.streetRolls.as_ref().and_then(|r| r.get(bbl)).map_or(0.0, |r| r.t.iter().filter(|t| t.r#use.map_or("office", |x| x.as_str()) == u).map(|t| t.sf.0).sum::<f64>());
                for (b, j) in &jobs {
                    if now.contains_key(b) || j.3 > m { continue; }
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                    let sf = lots::use_rentable_sf(&rec, &j.0);
                    if sf <= 0.0 { continue; }
                    let u = ["office", "retail", "multifamily", "industrial"].iter().position(|x| *x == j.0).unwrap();
                    let vac = s.econ.cityVac.get(&j.0).map_or(0.0, |x| x.0);
                    let clock = Letting::of(&mk, u).lease_up_months(0.0, 0.0, vac);
                    writeln!(file, "{}", serde_json::json!({ "bbl": b, "use": j.0, "sf": sf, "built": j.3 - j.2, "at": 0, "signed": j.4 / sf, "let": let_now(b, &j.0) / sf, "vac": vac, "clock": clock })).unwrap();
                    open.push((b.clone(), j.0.clone(), m));
                }
                for (b, u, m0) in &open {
                    let at = m - m0;
                    if ![6.0, 12.0, 24.0, 36.0].contains(&at) { continue; }
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                    let sf = lots::use_rentable_sf(&rec, u);
                    if sf > 0.0 { writeln!(file, "{}", serde_json::json!({ "bbl": b, "use": u, "sf": sf, "at": at, "let": let_now(b, u) / sf })).unwrap(); }
                }
            });
            jobs = now;
            Ok(())
        }).unwrap();
    }
}

//! EVERY FIRM'S YEARS, WITH NOBODY PLAYING: what the firms' own records say of who does well, who raises money and who
//! ends, for looking at whether skill shows. Plays a town tools/month-bench.mjs wrote and writes one line of JSON for each
//! firm each January, and one for each firm that ends (`end`).
//!   firm-years <town dir> <years> <out.jsonl>
#[cfg(not(feature = "typed-state"))]
fn main() { eprintln!("firm-years needs --features typed-state"); }

#[cfg(feature = "typed-state")]
fn main() {
    use engine_rs::month::{investors, mind, room, with_held};
    use std::collections::HashSet;
    use std::io::Write;
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (dir, years, out) = (&a[0], a[1].parse::<usize>().expect("years"), &a[2]);
    let read = |p: String| std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{p}: {e}"));
    assert!(!engine_rs::parcels_load(&read(format!("{dir}/parcels.json"))).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&read(format!("{dir}/adjacency.json"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&read(format!("{dir}/m000.json"))), "");
    let mut file = std::fs::File::create(out).unwrap();
    let mut ended: HashSet<String> = HashSet::new();
    let v = |x: Option<engine_rs::state::JsNum>| x.map_or(0.0, |x| x.0);
    for month in 1..=years * 12 {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
        with_held(|s| {
            s.gameOver = engine_rs::state::Nullable::Null;
            let price = v(s.econ.priceLevel).max(1e-9) * s.econ.cpi.map_or(1.0, |x| x.0);
            for r in &s.rivals {
                let dead = r.failedM.is_some() || r.retiredM.is_some();
                if ended.contains(&r.id) || !(dead || month % 12 == 0) { continue; }
                if dead { ended.insert(r.id.clone()); }
                let Some(rec) = &r.record else { continue };
                let m = mind::mind_of(s, r);
                let row = serde_json::json!({
                    "y": s.month.0 / 12.0, "id": r.id, "kind": m.capital.as_str(), "born": r.bornM.0 / 12.0, "idx": rec.idx.0, "nav": rec.nav.0 / price, "price": price,
                    "aum": v(r.aum) / price, "debt": r.debt.0 / price, "cash": r.cash.0 / price, "n": r.bbls.len(), "funds": v(r.funds), "ownYr": v(r.ownYr), "uncalled": v(r.uncalled) / price,
                    "size": v(r.fundSize) / price, "band": room::rival_band(s, r), "builder": r.builderProf.is_some(), "road": r.fundRaise.is_some(), "stress": v(r.stressMs),
                    "ltv": m.ltvTarget.0, "lean": serde_json::to_value(&m.outlook).unwrap(), "edge": serde_json::to_value(&m.edge).unwrap(),
                    "end": rec.end.as_ref().map(|e| e.why.as_str()), "spun": r.spawnedFrom.is_some(),
                    // the deal investors: the firm's own network, what of it is not signed for, the partners in its live deals and
                    // the firm's own share of a deal; and what the town's shared pool holds and gave firms' deals this year
                    "net": investors::firm_network_cap(r) / price, "netLeft": investors::firm_ff_left(r) / price, "jvs": r.jvs.as_ref().map_or(0, |j| j.0.len()),
                    "partners": r.jvs.iter().flat_map(|j| &j.0).map(|(_, j)| v(j.committed)).sum::<f64>() / price, "share": room::sponsor_share_of(s, r),
                    "pool": s.investorPool.as_ref().map_or(0.0, |p| p.cap.0.iter().map(|(_, x)| x.0).sum::<f64>()) / price, "poolJv": s.investorPool.as_ref().map_or(0.0, |p| v(p.jv)) / price,
                });
                writeln!(file, "{row}").unwrap();
            }
            Ok(())
        }).unwrap();
    }
    println!("{dir} {years} years");
}

//! WHAT AN OWNER NOBODY LISTED SAYS WHEN THE PLAYER CALLS. Plays a town tools/month-bench.mjs wrote (`month-bench new` deals
//! it) with nobody playing, and at each month asked calls the owner of every building and lot appraised at no more than $57M:
//! what $20M in cash buys with 65% borrowed. Every call is made on a copy, with the game's own action. One line of JSON a call;
//! tools/owner-calls.mjs adds them up.
//!   owner-calls <town dir> <month,month,...> <out.jsonl>
#[cfg(not(feature = "typed-state"))]
fn main() { eprintln!("owner-calls needs --features typed-state"); }

#[cfg(feature = "typed-state")]
fn main() {
    use engine_rs::month::{flats, land, lots, tape, value, with_held};
    use engine_rs::state::types::*;
    use std::io::Write;
    const MOST: f64 = 20e6 / 0.35;
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (dir, months) = (&a[0], a[1].split(',').map(|x| x.parse::<usize>().expect("a month")).collect::<Vec<_>>());
    let read = |p: String| std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{p}: {e}"));
    assert!(!engine_rs::parcels_load(&read(format!("{dir}/parcels.json"))).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&read(format!("{dir}/adjacency.json"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&read(format!("{dir}/m000.json"))), "");
    let mut out = std::io::BufWriter::new(std::fs::File::create(&a[2]).unwrap());
    for month in 0..=*months.iter().max().unwrap() {
        if month > 0 {
            let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
            assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
            with_held(|s| { s.gameOver = engine_rs::state::Nullable::Null; Ok(()) }).unwrap();
        }
        if !months.contains(&month) { continue; }
        let was = with_held(|s| Ok(s.clone())).unwrap();
        let mk = land::market_of(&was.econ).expect("a land market");
        let lp = value::LandPx::new(&was.econ, Some(&mk));
        // (each call writes its own deed's talk and no other's: one copy takes them all)
        let mut t = was.clone();
        let calls: Vec<(String, ParcelRecord, f64)> = lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(&was, p);
            p.0.iter().filter_map(|(b, _)| {
                if was.merged.as_ref().is_some_and(|m| m.get(b).is_some_and(|x| !x.is_empty())) || was.listings.iter().any(|l| l.bbl == *b) { return None; }
                if was.civicLand.as_ref().is_some_and(|c| c.get(b).is_some()) || was.holdings.get(b).is_some() { return None; }
                let rec = lots::resolve_rec(p, &was, &mut snap, b)?;
                let v = tape::market_appraisal_as(&was, &lp, &rec, b, Some(flats::grade_of(&was, &rec)));
                (v > 0.0 && v <= MOST).then(|| (b.clone(), rec, v))
            }).collect()
        });
        for (b, rec, v) in calls {
            let firm = engine_rs::state::firm_of(&was.rivals, &b).is_some();
            let o = engine_rs::actions::offmarket::run("approachOwner", &mut t, &[serde_json::json!(b)]).unwrap();
            let x = t.approaches.get(&b).filter(|_| o.err.is_none());
            writeln!(out, "{}", serde_json::json!({ "m": month, "bbl": b, "firm": firm, "land": rec.class == AssetClass::Land || rec.bldgArea.0 <= 0.0, "v": v, "err": o.err,
                "refused": x.map(|x| x.refused), "no": x.and_then(|x| x.no.clone()), "ask": x.and_then(|x| x.ask).map(|x| x.0), "low": x.and_then(|x| x.reserve).map(|x| x.0), "say": x.and_then(|x| x.say.clone()) })).unwrap();
        }
    }
}

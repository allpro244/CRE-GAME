//! APPRAISALS THAT MOVE A LOT IN A MONTH ON A BUILDING NOBODY TOUCHED, and which part of the appraisal moved. Plays a town
//! tools/month-bench.mjs wrote (`month-bench new` deals it) with nobody playing, appraises every standing building every month
//! as its deed conveys it (what a sale, a loan and January all read), and writes one line of JSON a move of 30% or more, and one a
//! building sold: the price, and the month before it what it was appraised at and how much of what it lets in a usual year was let.
//!   appraisal-moves <town dir> <years> <out.jsonl> [least move, 0.3]
#[cfg(not(feature = "typed-state"))]
fn main() { eprintln!("appraisal-moves needs --features typed-state"); }

#[cfg(feature = "typed-state")]
fn main() {
    use engine_rs::month::{appraise, land, lots, mark, value, with_held};
    use engine_rs::state::types::*;
    use std::collections::HashMap;
    use std::io::Write;
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (dir, years) = (&a[0], a[1].parse::<usize>().expect("years"));
    let least = a.get(3).map_or(0.3, |x| x.parse::<f64>().expect("a share"));
    let read = |p: String| std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{p}: {e}"));
    assert!(!engine_rs::parcels_load(&read(format!("{dir}/parcels.json"))).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&read(format!("{dir}/adjacency.json"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&read(format!("{dir}/m000.json"))), "");
    let mut out = std::io::BufWriter::new(std::fs::File::create(&a[2]).unwrap());
    // what a building was last month: feet, lot, condition, and its appraisal in parts
    struct Was { sf: f64, lot: f64, cls: AssetClass, q: f64, let_sf: f64, full: f64, owner: Option<usize>, adj: f64, p: appraise::ValueParts, v: f64 }
    let mut seen: HashMap<String, Was> = HashMap::new();
    let (mut readings, mut moves) = (0u64, 0u64);
    let mut sale = Vec::new();
    for month in 1..=12 * years {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
        with_held(|s| {
            s.gameOver = engine_rs::state::Nullable::Null;
            let s = &*s;
            let mk = land::market_of(&s.econ).expect("a land market");
            let lp = value::LandPx::new(&s.econ, Some(&mk));
            let owner: HashMap<&str, usize> = s.rivals.iter().enumerate().filter(|(_, r)| r.failedM.is_none()).flat_map(|(i, r)| r.bbls.iter().map(move |b| (b.as_str(), i))).collect();
            lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                let mut now = HashMap::new();
                for (b, _) in &p.0 {
                    if s.merged.as_ref().is_some_and(|m| m.get(b).is_some_and(|x| !x.is_empty())) { continue; }
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, b).filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0) else { continue };
                    let h = appraise::conveyed_vessel(s, &rec, false, None);
                    let mut h = h;
                    h.assessed = Some(value::freehold_value(&lp, &rec, &s.econ, h.condition, None));
                    let parts = appraise::holding_value_parts(&lp, &rec, &s.econ, &h, Some(s.month.0));
                    let adj = mark::market_adj(s, &rec);
                    let let_sf = h.tenants.iter().map(|t| t.sf.0).sum::<f64>() + h.occ.unwrap_or(0.0) * lots::use_rentable_sf(&rec, "multifamily");
                    let full = value::stabilised_occupancy(&rec, &s.econ) * lots::rentable_sf(&rec);
                    let w = Was { full, sf: rec.bldgArea.0, lot: rec.lotArea.0, cls: rec.class, q: h.cond_idx.unwrap_or(0.0), let_sf, owner: owner.get(b.as_str()).copied(), adj, v: parts.value * adj, p: parts };
                    if let Some(o) = seen.get(b) {
                        // (built, cut up, cleared or done up since: something was done to it)
                        if o.sf == w.sf && o.lot == w.lot && o.cls == w.cls && w.q <= o.q + 0.01 && o.v > 0.0 && month > 2 {
                            readings += 1;
                            let r = w.v / o.v;
                            if (r - 1.0).abs() >= least {
                                moves += 1;
                                let side = |w: &Was| serde_json::json!({ "v": w.v, "adj": w.adj, "raw": w.p.value, "noi": w.p.noi, "stab": w.p.stab, "cap": w.p.cap, "y": w.p.yAll, "blended": w.p.blended, "marked": w.p.marked,
                                    "firstUp": w.p.firstUp, "works": w.p.works, "catchUp": w.p.catchUp, "floor": w.p.floor, "runOff": w.p.runOff, "ground": w.p.groundPv, "vacCost": w.p.vacCost, "gapC": w.p.gapC, "gapF": w.p.gapF, "Dc": w.p.Dc, "Df": w.p.Df, "signed": w.p.signed, "abate": w.p.abate, "tAb": w.p.tAbPv, "let": w.let_sf, "full": w.full, "q": w.q, "owner": w.owner });
                                writeln!(out, "{}", serde_json::json!({ "m": s.month.0, "bbl": b, "cls": rec.class.as_str(), "sf": w.sf, "lot": w.lot, "built": rec.yearBuilt.0, "r": r, "was": side(o), "now": side(&w) })).unwrap();
                            }
                        }
                    }
                    now.insert(b.clone(), w);
                }
                for c in s.comps.iter().flatten().filter(|c| c.m.0 == s.month.0) {
                    let Some(o) = seen.get(&c.bbl) else { continue };
                    sale.push(serde_json::json!({ "sale": c.price.0, "m": s.month.0, "bbl": c.bbl, "cls": o.cls.as_str(), "sf": o.sf, "ap": o.v, "let": o.let_sf / o.full.max(1.0), "forced": c.distress == Some(true) || c.forced == Some(true) }));
                }
                seen = now;
            });
            Ok(())
        }).unwrap();
    }
    for x in &sale { writeln!(out, "{x}").unwrap(); }
    writeln!(out, "{}", serde_json::json!({ "readings": readings, "moves": moves })).unwrap();
}

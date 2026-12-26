//! EVERY APPRAISAL IN A TOWN AGAINST THE MOST ANY FIRM WOULD PAY THAT DAY, once a year, and every sale against the appraisal
//! that month, with nobody playing. Plays a town tools/month-bench.mjs wrote (`month-bench new` deals it) and writes one line
//! of JSON a deed a year, and one a sale; tools/appraisal-gap.mjs adds them up.
//!   appraisal-gap <town dir> <years> <out.jsonl> [months between readings, 12]
#[cfg(not(feature = "typed-state"))]
fn main() { eprintln!("appraisal-gap needs --features typed-state"); }

#[cfg(feature = "typed-state")]
fn main() {
    use engine_rs::month::{appraise, bidround, dealview, firmplans, flats, land, lots, room, value, with_held};
    use engine_rs::state::types::*;
    use std::collections::HashMap;
    use std::io::Write;
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (dir, years) = (&a[0], a[1].parse::<usize>().expect("years"));
    let read = |p: String| std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{p}: {e}"));
    assert!(!engine_rs::parcels_load(&read(format!("{dir}/parcels.json"))).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&read(format!("{dir}/adjacency.json"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&read(format!("{dir}/m000.json"))), "");
    // (months between readings: 12, or as asked)
    let every = a.get(3).map_or(12, |x| x.parse::<usize>().expect("months"));
    let mut out = std::io::BufWriter::new(std::fs::File::create(&a[2]).unwrap());
    for month in 1..=12 * years {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
        with_held(|s| {
            s.gameOver = engine_rs::state::Nullable::Null;
            let s = &*s;
            let price = s.econ.priceLevel.map_or(1.0, |x| x.0).max(1e-9) * s.econ.cpi.map_or(1.0, |x| x.0);
            let mk = land::market_of(&s.econ).expect("a land market");
            let lp = value::LandPx::new(&s.econ, Some(&mk));
            lots::with_parcels(|p| {
                let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
                let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
                for c in s.comps.iter().flatten().filter(|c| c.m.0 == s.month.0) {
                    let Some(rec) = recs(&c.bbl) else { continue };
                    let ap = if rec.class == AssetClass::Land { lp.value(&rec) } else { appraise::conveyed_value(s, &lp, &rec, false, None) };
                    writeln!(out, "{}", serde_json::json!({ "t": "sale", "m": s.month.0, "bbl": c.bbl, "cls": c.cls, "now": rec.class.as_str(), "px": c.price.0, "ap": ap, "sf": rec.bldgArea.0, "lot": rec.lotArea.0,
                        "earns": if rec.class == AssetClass::Land { 0.0 } else { value::income_value_as_is(&lp, &rec, &s.econ, flats::grade_of(s, &rec), None) }, "floor": if rec.class == AssetClass::Land { ap } else { value::land_appraisal_floor(&lp, &rec, &s.econ, 0.0, 0.0) },
                        "forced": c.distress == Some(true) || c.forced == Some(true), "cpi": price })).unwrap();
                }
                if month % every != 0 { return; }
                let owner: HashMap<&str, usize> = s.rivals.iter().enumerate().filter(|(_, r)| r.failedM.is_none()).flat_map(|(i, r)| r.bbls.iter().map(move |b| (b.as_str(), i))).collect();
                let _books = room::room_memo_scope();
                for (b, _) in &p.0 {
                    if s.merged.as_ref().is_some_and(|m| m.get(b).is_some_and(|x| !x.is_empty())) { continue; }
                    if s.cityJobs.iter().flatten().any(|j| j.bbl == *b) || s.civicLand.as_ref().is_some_and(|c| c.get(b).is_some()) { continue; }
                    let Some(rec) = recs(b) else { continue };
                    if !(rec.lotArea.0 >= 1000.0) { continue; }
                    let stands = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
                    let grade = flats::grade_of(s, &rec);
                    let ap = if stands { appraise::conveyed_value(s, &lp, &rec, false, None) } else { lp.value(&rec) };
                    let lot = firmplans::lot_of(s, &rec, &mk);
                    let li = bidround::RoundListing { bbl: b.clone(), ask: ap, floor: Some(0.0), ..Default::default() };
                    let (bids, view) = if stands { let x = bidround::bid_round(s, &lp, &recs, &rec, &li, lot.as_ref(), None); (x.0, x.2) } else { (bidround::land_bid_round(s, &lp, &recs, &rec, &li, lot.as_ref(), None).0, None) };
                    let (mut best, mut who) = (0.0, "none");
                    for x in &bids { let y = x.max.min(x.afford); if y > best { best = y; who = x.kind; } }
                    // the most any living firm's plans come to, whatever money it has: any plan, and the one that clears and builds
                    let (mut any, mut any_who, mut wreck, mut builders) = (0.0, "none", 0.0, 0);
                    let mut spare = 0.0f64;
                    // the most a firm that would clear it could pay for the site with its partners in at the closing, as they
                    // are where it signs an owner up (landclose.rs), and what holds the keenest one's money
                    let (mut joint, mut held) = (0.0f64, [0.0; 4]);
                    for (i, r) in s.rivals.iter().enumerate() {
                        if r.failedM.is_some() || r.homeBy.is_some() || r.sellByM.is_some() || owner.get(b.as_str()) == Some(&i) || (stands && view.is_none()) { continue; }
                        for q in firmplans::plan_values(s, r, &rec, view.as_ref(), &firmplans::PlanOpts::default(), false, lot.as_ref()) {
                            if q.value > any { any = q.value; any_who = q.plan; }
                            if q.plan == "redevelop" { builders += 1;
                                let (e, b1, st, g) = (room::equity_room(s, &lp, &recs, r, Some(b)), room::build_equity_of(s, r, q.inputs.build.unwrap_or(0.0)), room::sites_equity(s, &lp, &recs, r, Some(b)), room::sponsor_share_of(s, r));
                                joint = joint.max(q.value.min((e - b1 - st).max(0.0) / g));
                                if q.value > wreck { held = [e / price, b1 / price, st / price, g]; }
                                if q.value > wreck { wreck = q.value; spare = room::equity_room(s, &lp, &recs, r, Some(b)) - room::build_keep(s, &lp, &recs, r, q.inputs.build.unwrap_or(0.0), b); } }
                        }
                    }
                    // the best bid for the same site with the building gone, less what clearing it costs, and by which plan
                    let (mut bare_best, mut bare_who, mut bankers) = (0.0f64, "none".to_string(), 0);
                    if stands && ap > value::income_value_as_is(&lp, &rec, &s.econ, grade, None) * 1.001 { if let Some(v) = &view {
                        let bare = appraise::bare_lot(&rec);
                        let lot = firmplans::lot_of(s, &bare, &mk);
                        let cost = value::wreck_cost(rec.bldgArea.0, s.econ.costIdx.0) + if v.occ > 0.1 { v.clearing } else { 0.0 };
                        for x in bidround::land_bid_round(s, &lp, &recs, &bare, &bidround::RoundListing { ask: lp.site(&rec), ..li.clone() }, lot.as_ref(), None).0 {
                            let y = x.max.min(x.afford) - cost;
                            let plan = firmplans::firm_limit(s, &lp, &recs, &s.rivals[x.r], &bare, None, &firmplans::PlanOpts::default(), lot.as_ref()).map_or("none", |l| l.plan.plan);
                            if plan == "land_bank" { bankers += 1; }
                            if y > bare_best { bare_best = y; bare_who = plan.to_string(); }
                        }
                    } }
                    let (site, builder) = if stands { (lp.site(&rec), lp.builder(&appraise::bare_lot(&rec))) } else { (0.0, lp.builder(&rec)) };
                    let earns = if stands { value::income_value_as_is(&lp, &rec, &s.econ, grade, None) } else { 0.0 };
                    let floor = if stands { view.as_ref().map_or(0.0, |v| value::land_appraisal_floor(&lp, &rec, &s.econ, 0.0, v.clearing)) } else { ap };
                    let sc = land::residual_scheme(&appraise::bare_lot(&rec), &s.econ, &mk).ok().flatten();
                    let (gsf, use_, fl) = sc.as_ref().map_or((0.0, "none", 0.0), |x| (x.usable * rec.lotArea.0, land::class_of(x.use_), x.built.floors));
                    writeln!(out, "{}", serde_json::json!({ "t": "deed", "y": (month + 11) / 12, "m": s.month.0, "bbl": b, "cls": if stands { rec.class.as_str() } else { "land" }, "sf": rec.bldgArea.0, "lot": rec.lotArea.0,
                        "age": 2000.0 + month as f64 / 12.0 - rec.yearBuilt.0, "occ": view.as_ref().map_or(0.0, |v| v.occ), "clearing": view.as_ref().map_or(0.0, |v| v.clearing), "grade": grade,
                        "ap": ap, "earns": earns, "floor": floor, "land": lp.value(&rec), "site": site, "builder": builder, "best": best, "who": who, "bids": bids.len(),
                        "any": any, "anyWho": any_who, "wreck": wreck, "builders": builders, "spare": spare, "joint": joint, "bare": bare_best, "bareWho": bare_who, "bankers": bankers, "held": held, "gsf": gsf, "use": use_, "floors": fl,
                        "loan": view.as_ref().map_or(0.0, |v| dealview::DealView::whole_debt_cap(v).min(v.debt_a * ap)), "firm": owner.contains_key(b.as_str()), "gl": view.as_ref().is_some_and(|v| v.ground.pv > 0.0), "cpi": price })).unwrap();
                }
            });
            Ok(())
        }).unwrap();
    }
}

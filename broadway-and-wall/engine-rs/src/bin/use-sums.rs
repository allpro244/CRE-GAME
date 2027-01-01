//! WHAT A BUILDER WOULD MAKE ON EACH USE, PART BY PART: on a town's best empty office sites, each use at its best height, once
//! every `every` years, nobody playing. One line of JSON a site, year and use; tools/use-sums.mjs makes the table.
//!   use-sums <town dir> <years> <out.jsonl> [sites 5] [every 2]
#[cfg(not(feature = "typed-state"))]
fn main() { eprintln!("use-sums needs --features typed-state"); }

#[cfg(feature = "typed-state")]
fn main() {
    use engine_rs::month::{devplan, lots, value, with_held};
    use engine_rs::state::types::*;
    use engine_rs::state::JsNum;
    use std::collections::{BTreeMap, HashSet};
    use std::io::Write;
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (dir, years, out) = (&a[0], a[1].parse::<usize>().expect("years"), &a[2]);
    let sites = a.get(3).map_or(5, |x| x.parse::<usize>().unwrap());
    let every = a.get(4).map_or(2, |x| x.parse::<usize>().unwrap());
    let read = |p: String| std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{p}: {e}"));
    assert!(!engine_rs::parcels_load(&read(format!("{dir}/parcels.json"))).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&read(format!("{dir}/adjacency.json"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&read(format!("{dir}/m000.json"))), "");
    let mut file = std::fs::File::create(out).unwrap();
    let v = |x: Option<JsNum>| x.map_or(0.0, |x| x.0);
    let mut starts: BTreeMap<String, f64> = BTreeMap::new();
    for y in 0..=years {
        if y > 0 {
            starts.clear();
            for _ in 0..12 {
                let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
                assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
                with_held(|s| {
                    s.gameOver = engine_rs::state::Nullable::Null;
                    for j in s.cityJobs.iter().flatten().filter(|j| j.startM.0 == s.month.0) { *starts.entry(j.r#use.to_string()).or_default() += j.sf.0; }
                    Ok(())
                }).unwrap();
            }
        }
        with_held(|s| {
            let s = &*s;
            let price = v(s.econ.priceLevel).max(1e-9) * s.econ.cpi.map_or(1.0, |x| x.0);
            let mk = engine_rs::month::land::market_of(&s.econ).expect("a land market");
            let mut town = serde_json::Map::new();
            for k in ["office", "multifamily", "retail", "industrial"] {
                town.insert(k.into(), serde_json::json!({ "vac": s.econ.cityVac.get(k).map(|x| x.0), "cap": s.econ.capRate.get(k).map(|x| x.0), "stock": s.econ.stock.get(k).map(|x| x.0),
                    "rent": s.econ.effRentIdx.as_ref().and_then(|r| r.get(k)).map(|x| x.0 / price), "face": s.econ.rentIdx.get(k).map(|x| x.0 / price), "started": starts.get(k) }));
            }
            writeln!(file, "{}", serde_json::json!({ "year": y, "town": town, "price": price, "cost": s.econ.costIdx.0 })).unwrap();
            if y % every != 0 { return Ok(()); }
            let busy: HashSet<&str> = s.cityJobs.iter().flatten().map(|j| j.bbl.as_str()).chain(s.cityPlans.iter().flatten().map(|p| p.bbl.as_str())).collect();
            lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                let mut best: Vec<(f64, String)> = Vec::new();
                for (b, _) in &p.0 {
                    if busy.contains(b.as_str()) || s.merged.as_ref().is_some_and(|m| m.get(b).is_some_and(|x| !x.is_empty())) || s.civicLand.as_ref().is_some_and(|c| c.get(b).is_some()) { continue; }
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                    if rec.class != AssetClass::Land || !(rec.lotArea.0 >= 5000.0) { continue; }
                    best.push((rec.demandScore.0, b.clone()));
                }
                best.sort_by(|x, y| y.0.total_cmp(&x.0).then(x.1.cmp(&y.1)));
                let empty = best.len();
                // the best addresses under old buildings: bought at what the building is worth, emptied and cleared
                let mut old: Vec<(f64, String, f64)> = Vec::new();
                let lp = value::LandPx::new(&s.econ, Some(&mk));
                for (b, _) in &p.0 {
                    if busy.contains(b.as_str()) || s.merged.as_ref().is_some_and(|m| m.get(b).is_some_and(|x| !x.is_empty())) { continue; }
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                    if rec.class == AssetClass::Land || !(rec.lotArea.0 >= 5000.0) || !(rec.bldgArea.0 > 0.0) { continue; }
                    old.push((rec.demandScore.0, b.clone(), rec.bldgArea.0 / rec.lotArea.0));
                }
                old.sort_by(|x, y| y.0.total_cmp(&x.0).then(x.1.cmp(&y.1)));
                old.truncate(old.len() / 5);   // the best fifth of addresses
                old.sort_by(|x, y| x.2.total_cmp(&y.2).then(x.1.cmp(&y.1)));   // of those the least built on
                let all: Vec<(f64, String, Option<f64>)> = best.into_iter().take(sites).map(|(d, b)| (d, b, None)).chain(old.into_iter().take(sites).map(|(d, b, _)| {
                    let rec = lots::resolve_rec(p, s, &mut snap, &b).unwrap();
                    let v = value::asset_value(&lp, &rec, &s.econ, engine_rs::month::flats::grade_of(s, &rec), None);
                    (d, b, Some(v))
                })).collect();
                for (dem, b, buy) in all {
                    for k in ["office", "multifamily", "retail", "industrial"] {
                        let mut top: Option<devplan::Plan> = None;
                        for fl in [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 9.0, 12.0, 15.0, 18.0, 22.0, 26.0, 32.0, 40.0] {
                            if (k == "retail" || k == "industrial") && fl > 2.0 { break; }
                            let ask = devplan::Ask { by: None, use_: k.into(), floors: fl, coverage: 0.6, cost_mult: None, bts: None, land_basis: buy, lead_m: 0.0, ltc_wanted: None, product: None, spec: 0.5, grades: None, mix: None, shell: false,
                                player: Some(devplan::PlayerAsk { ground_retail: Some(false), ..Default::default() }) };
                            if let Some(x) = devplan::plan_development(s, p, &b, &ask) { if top.as_ref().is_none_or(|t| x.hurdle_ratio > t.hurdle_ratio) { top = Some(x); } }
                        }
                        let Some(x) = top else { continue };
                        let (sf, r, l) = (x.sf, x.rentable, x.noi_lines);
                        // the rent's parts: the class's going rent, the address, what the address's and the quality's own leases say, the floor plate, newness
                        let (u, bt) = (engine_rs::month::appr::BUILT_CLASSES.iter().position(|c| *c == k).unwrap(), x.built.as_ref().unwrap());
                        let on = engine_rs::land::lot::LotReads::new(&mk, bt.loc(), [0.0; 4], bt.build_spec);
                        let own = engine_rs::land::market::Rents::of(&mk);
                        let (idx, loc, plate) = (own.eff.as_ref().and_then(|e| e[u]).unwrap_or(0.0), on.loc_rent(u), engine_rs::land::value::plate_rent_mult(bt, u));
                        let (leg, street) = (on.leg_rent(bt, &own, u), on.use_rent(bt, &own, u));
                        let d = 1.0 / price;
                        writeln!(file, "{}", serde_json::json!({ "year": y, "bbl": b, "demand": dem, "cleared": buy.is_some(), "empty": empty, "use": k, "floors": x.floors, "sf": sf, "net": r / sf,
                            "rent": l[1] / r * d, "vac": l[2] / l[1], "recovered": l[3] / r * d, "opex": (l[5] + l[6]) / r * d, "noi": x.stab_noi / r * d,
                            "hard": x.hard_cost / sf * d, "soft": (x.soft_cost + x.contingency + x.demo) / sf * d, "leaseUp": x.lease_up / sf * d, "carried": x.lease_up_covered / sf * d,
                            "forgone": x.lease_up_forgone / sf * d, "interest": (x.interest_reserve + x.points_cost) / sf * d, "land": (x.land_basis + x.land_carry) / sf * d,
                            "months": x.months, "letM": x.lease_up_tau_m, "ltc": x.ltc, "sizedBy": x.ltc_sized_by, "rate": x.rate_pct, "cap": x.market_cap, "tax": x.tax_load_pct, "exit": x.exit_yield,
                            "idx": idx * d, "loc": loc, "plate": plate, "swing": leg / (idx * loc * plate), "fresh": street / leg, "belief": l[1] / r / street,
                            "yoc": x.yield_on_cost, "need": x.required_yield, "ratio": x.hurdle_ratio })).unwrap();
                    }
                }
            });
            Ok(())
        }).unwrap();
    }
}

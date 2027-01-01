//! EVERY FIRM'S YEARS, WITH NOBODY PLAYING: what the firms' own records say of who does well, who raises money and who
//! ends, for looking at whether skill shows. Plays a town tools/month-bench.mjs wrote and writes one line of JSON for each
//! firm each January, and one for each firm that ends (`end`).
//! Beside it, <out.jsonl>.variety holds HOW ALIKE THE FIRMS THINK (FIRM_CHARACTER_PLAN.md's yardstick, once
//! tools/firm-variety.mjs): at years 3, 10 and 20, up to 120 buildings, each priced by every firm whose mandate admits it,
//! one line a firm and building. tools/firm-figures.mjs reads both.
//! And <out.jsonl>.moves holds WHAT THE FIRMS DID, as their pages tell it: one line for each entry of the firms' log, with the
//! deed's class and district and how many deeds the firm held there. tools/firm-lives.mjs reads it.
//! And <out.jsonl>.sales holds EVERY BUILDING SOLD, its floor area and price and who sold it to whom, and <out.jsonl>.town
//! what the town has each January: its buildings, the small ones, and who holds them. tools/firm-sizes.mjs reads both.
//! And <out.jsonl>.jobs holds EVERY PROJECT STARTED: whose, its use, finish, cost and loan. tools/firm-traits.mjs reads it.
//!   firm-years <town dir> <years> <out.jsonl>
#[cfg(not(feature = "typed-state"))]
fn main() { eprintln!("firm-years needs --features typed-state"); }

#[cfg(feature = "typed-state")]
fn main() {
    use engine_rs::month::{firmbills, investors, mind, room, with_held};
    use std::collections::HashSet;
    use std::io::Write;
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (dir, years, out) = (&a[0], a[1].parse::<usize>().expect("years"), &a[2]);
    let read = |p: String| std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{p}: {e}"));
    assert!(!engine_rs::parcels_load(&read(format!("{dir}/parcels.json"))).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&read(format!("{dir}/adjacency.json"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&read(format!("{dir}/m000.json"))), "");
    let mut file = std::fs::File::create(out).unwrap();
    let mut alike = std::fs::File::create(format!("{out}.variety")).unwrap();
    let mut moves = std::fs::File::create(format!("{out}.moves")).unwrap();
    let mut sales = std::fs::File::create(format!("{out}.sales")).unwrap();
    let mut town = std::fs::File::create(format!("{out}.town")).unwrap();
    let mut jobs = std::fs::File::create(format!("{out}.jobs")).unwrap();
    // each firm's deeds as the month before left them: who sold what this month
    let mut held: std::collections::HashMap<String, String> = Default::default();
    with_held(|s| { held = s.rivals.iter().flat_map(|r| r.bbls.iter().map(|b| (b.clone(), r.id.clone()))).collect(); Ok(()) }).unwrap();
    let mut ended: HashSet<String> = HashSet::new();
    let v = |x: Option<engine_rs::state::JsNum>| x.map_or(0.0, |x| x.0);
    for month in 1..=years * 12 {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
        with_held(|s| {
            s.gameOver = engine_rs::state::Nullable::Null;
            let price = v(s.econ.priceLevel).max(1e-9) * s.econ.cpi.map_or(1.0, |x| x.0);
            engine_rs::month::lots::with_parcels(|p| {
                for l in s.firmLog.iter().flatten().rev().take_while(|l| l.m.0 >= s.month.0) {
                    let rec = l.bbl.as_ref().and_then(|b| engine_rs::month::lots::resolve_rec_only(p, s, b));
                    let near = rec.as_ref().map_or(0, |x| s.rivals.iter().find(|r| r.id == l.firmId).map_or(0, |r| r.bbls.iter().filter(|b| p.get(b).is_some_and(|y| y.district == x.district)).count()));
                    writeln!(moves, "{}", serde_json::json!({ "m": l.m, "id": l.firmId, "k": l.kind, "t": l.text, "b": l.bbl, "px": l.px.map(|x| x.0 / price), "cls": rec.as_ref().map(|x| x.class.as_str()), "d": rec.as_ref().map(|x| x.district.clone()), "near": near })).unwrap();
                }
            });
            let now: std::collections::HashMap<String, String> = s.rivals.iter().flat_map(|r| r.bbls.iter().map(|b| (b.clone(), r.id.clone()))).collect();
            for c in s.comps.iter().flatten().rev().take_while(|c| c.m.0 >= s.month.0).filter(|c| c.cls != "land") {
                let who = |m: &std::collections::HashMap<String, String>| m.get(&c.bbl).cloned().unwrap_or("private".into());
                writeln!(sales, "{}", serde_json::json!({ "m": c.m, "cls": c.cls, "sf": c.sf, "px": c.price.0 / price, "from": who(&held), "to": who(&now), "off": c.offMarket, "forced": c.distress == Some(true) || c.forced == Some(true) })).unwrap();
            }
            held = now;
            for j in s.cityJobs.iter().flatten().filter(|j| j.startM.0 >= s.month.0) {
                let Some(r) = j.firmId.as_deref().and_then(|id| s.rivals.iter().find(|r| r.id == id)) else { continue };
                writeln!(jobs, "{}", serde_json::json!({ "m": s.month, "id": r.id, "born": r.bornM, "kind": mind::source_of(r), "use": j.r#use, "spec": j.spec, "cost": v(j.cost) / price, "loan": v(j.commitment) / price })).unwrap();
            }
            // every firm's buildings by floor area, once a year
            let mut feet: std::collections::HashMap<String, Vec<f64>> = Default::default();
            if month % 12 == 0 {
                engine_rs::month::lots::with_parcels(|p| {
                    let mut n = std::collections::BTreeMap::<&str, f64>::new();
                    let mut snap = engine_rs::month::lots::TownSnap::new(s, p);
                    for (b, _) in &p.0 {
                        if s.merged.as_ref().is_some_and(|m| m.get(b).is_some_and(|x| !x.is_empty())) { continue; }
                        let Some(rec) = engine_rs::month::lots::resolve_rec(p, s, &mut snap, b) else { continue };
                        if rec.class == engine_rs::state::types::AssetClass::Land || !(rec.bldgArea.0 > 0.0) { continue; }
                        let sf = rec.bldgArea.0;
                        let small = sf < 20_000.0;
                        *n.entry("all").or_default() += 1.0;
                        *n.entry("sf").or_default() += sf;
                        if small { *n.entry("small").or_default() += 1.0; }
                        if sf >= 100_000.0 { *n.entry("big").or_default() += 1.0; }
                        match held.get(b) {
                            Some(id) => feet.entry(id.clone()).or_default().push(sf),
                            None => { *n.entry("private").or_default() += 1.0; if small { *n.entry("privateSmall").or_default() += 1.0; } if sf >= 100_000.0 { *n.entry("privateBig").or_default() += 1.0; } }
                        }
                    }
                    n.insert("y", s.month.0 / 12.0);
                    n.insert("firms", s.rivals.iter().filter(|r| r.failedM.is_none() && r.retiredM.is_none()).count() as f64);
                    n.insert("forSale", s.listings.len() as f64);
                    writeln!(town, "{}", serde_json::to_string(&n).unwrap()).unwrap();
                });
            }
            for r in &s.rivals {
                for d in r.realised.iter().flatten().filter(|d| d.m.0 >= s.month.0) {
                    writeln!(moves, "{}", serde_json::json!({ "m": d.m, "id": r.id, "k": "deal", "eq": d.eq.0 / price, "mult": d.mult, "lp": d.lp, "forced": d.forced, "irr": d.irr, "pitch": d.pitch, "led": d.deedCf })).unwrap();
                }
                let dead = r.failedM.is_some() || r.retiredM.is_some();
                if ended.contains(&r.id) || !(dead || month % 12 == 0) { continue; }
                if dead { ended.insert(r.id.clone()); }
                let Some(rec) = &r.record else { continue };
                let m = mind::mind_of(s, r);
                let mut sizes = feet.remove(&r.id).unwrap_or_default();
                sizes.sort_by(f64::total_cmp);
                let mut row = serde_json::json!({
                    "y": s.month.0 / 12.0, "id": r.id, "kind": m.capital.as_str(), "born": r.bornM.0 / 12.0, "idx": rec.idx.0, "nav": rec.nav.0 / price, "price": price,
                    "aum": v(r.aum) / price, "debt": r.debt.0 / price, "cash": r.cash.0 / price, "n": r.bbls.len(), "funds": v(r.funds), "ownYr": v(r.ownYr), "uncalled": v(r.uncalled) / price,
                    "size": v(r.fundSize) / price, "band": room::rival_band(s, r), "builder": r.builderProf.is_some(), "road": r.fundRaise.is_some(), "stress": v(r.stressMs),
                    "ltv": m.ltvTarget.0, "lean": serde_json::to_value(&m.outlook).unwrap(), "edge": serde_json::to_value(&m.edge).unwrap(),
                    "end": rec.end.as_ref().map(|e| e.why.as_str()), "spun": r.spawnedFrom.is_some(),
                    // the deal investors: the firm's own network, what of it is not signed for, the partners in its live deals and
                    // the firm's own share of a deal; and what the town's shared pool holds and gave firms' deals this year
                    "net": investors::firm_network_cap(r) / price, "netLeft": investors::firm_ff_left(r) / price, "jvs": r.jvs.as_ref().map_or(0, |j| j.0.len()),
                    "partners": r.jvs.iter().flat_map(|j| &j.0).map(|(_, j)| v(j.committed)).sum::<f64>() / price, "share": room::sponsor_share_of(s, r),
                    // what the year costs and earns it: its buildings' income, its office and development managers, its loans' interest,
                    // the lots it holds, and its schemes approved and under way with their whole cost
                    "noi": v(r.markNoi) / price, "land": v(r.markLand) / price, "ga": 12.0 * firmbills::office_cost_monthly(s, r, v(r.aum)) / price,
                    "team": 12.0 * firmbills::dev_team_cost_monthly(s, firmbills::managers(s, r)) / price, "int": 12.0 * firmbills::monthly_service(s, r).0 / price,
                    "plans": s.cityPlans.iter().flatten().filter(|p| p.firmId.as_deref() == Some(r.id.as_str())).count(),
                    "jobs": s.cityJobs.iter().flatten().filter(|j| j.firmId.as_deref() == Some(r.id.as_str()) && j.orphaned != Some(true)).count(),
                    "jobCost": s.cityJobs.iter().flatten().filter(|j| j.firmId.as_deref() == Some(r.id.as_str()) && j.orphaned != Some(true)).map(|j| v(j.cost)).sum::<f64>() / price,
                    "pool": s.investorPool.as_ref().map_or(0.0, |p| p.cap.0.iter().map(|(_, x)| x.0).sum::<f64>()) / price, "poolJv": s.investorPool.as_ref().map_or(0.0, |p| v(p.jv)) / price,
                });
                // its standing buildings, the middle one's floor area, and how many are under 20,000 and over 100,000 square feet
                row["nb"] = sizes.len().into();
                row["sf"] = sizes.iter().sum::<f64>().into();
                row["sfMid"] = sizes.get(sizes.len() / 2).copied().unwrap_or(0.0).into();
                row["small"] = sizes.iter().filter(|x| **x < 20_000.0).count().into();
                row["big"] = sizes.iter().filter(|x| **x >= 100_000.0).count().into();
                writeln!(file, "{row}").unwrap();
            }
            if [36, 120, 240].contains(&month) { variety(s, month, &mut alike); }
            Ok(())
        }).unwrap();
    }
    println!("{dir} {years} years");
}

/// Each firm's own number, as a share of the appraisal, and its plan for a sample of the town's buildings.
#[cfg(feature = "typed-state")]
fn variety(s: &engine_rs::state::types::GameState, month: usize, out: &mut std::fs::File) {
    use engine_rs::month::{dealview, firmplans, lots, maturities::Town, mind, tape};
    use engine_rs::state::types::AssetClass;
    use std::io::Write;
    lots::with_parcels(|p| Town::new(s, p).read(s, |lp, recs, lot_for| {
        let all: Vec<_> = p.0.iter().filter_map(|(b, _)| recs(b)).filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0 && s.holdings.get(&r.bbl).is_none()).collect();
        for rec in all.iter().step_by((all.len() / 120).max(1)) {
            let mark = tape::market_appraisal_as(s, lp, rec, &rec.bbl, None);
            let Some(view) = dealview::deal_view(s, lp, rec, &rec.bbl, mark, None, None, false, false, false, false) else { continue };
            let (lot, o) = (lot_for(rec), firmplans::PlanOpts::default());
            for r in s.rivals.iter().filter(|r| r.failedM.is_none() && r.retiredM.is_none() && !r.stressMs.is_some_and(|x| x.0 > 0.0) && !r.bbls.contains(&rec.bbl)) {
                if !firmplans::box_admits(s, r, rec, Some(&view), &o) { continue; }
                let Some(l) = firmplans::firm_limit(s, lp, recs, r, rec, Some(&view), &o, lot.as_ref()) else { continue };
                writeln!(out, "{}", serde_json::json!({ "m": month, "b": rec.bbl, "id": r.id, "kind": mind::mind_of(s, r).capital.as_str(), "x": l.max / mark, "plan": l.plan.plan })).unwrap();
            }
        }
    }));
}

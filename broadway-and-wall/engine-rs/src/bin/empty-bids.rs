//! WHAT FIRMS WOULD PAY FOR THE SAME BUILDING LET, PART LET AND EMPTY, against its appraisal so. Plays a town
//! tools/month-bench.mjs wrote (`month-bench new` deals it) with nobody playing and, every few years, asks every firm for a
//! spread of buildings of one use at each share let. One line of JSON a building and share; tools/empty-bids.mjs adds them up.
//!   empty-bids <town dir> <years> <out.jsonl> [months between readings, 36] [buildings a class, 24]
#[cfg(not(feature = "typed-state"))]
fn main() { eprintln!("empty-bids needs --features typed-state"); }

#[cfg(feature = "typed-state")]
fn main() {
    use engine_rs::month::{appraise, dealview, firmplans, holding, land, lots, mind, room, value, with_held};
    use engine_rs::state::types::*;
    use std::io::Write;
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (dir, years) = (&a[0], a[1].parse::<usize>().expect("years"));
    let every = a.get(3).map_or(36, |x| x.parse::<usize>().expect("months"));
    let want = a.get(4).map_or(24, |x| x.parse::<usize>().expect("buildings"));
    let read = |p: String| std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{p}: {e}"));
    assert!(!engine_rs::parcels_load(&read(format!("{dir}/parcels.json"))).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&read(format!("{dir}/adjacency.json"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&read(format!("{dir}/m000.json"))), "");
    let mut out = std::io::BufWriter::new(std::fs::File::create(&a[2]).unwrap());
    for month in 1..=12 * years {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
        with_held(|s| {
            s.gameOver = engine_rs::state::Nullable::Null;
            if month % every != 0 { return Ok(()); }
            let s = &*s;
            let e = &s.econ;
            let mk = land::market_of(e).expect("a land market");
            let lp = value::LandPx::new(e, Some(&mk));
            lots::with_parcels(|p| {
                let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
                let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
                let _books = room::room_memo_scope();
                for k in ["office", "retail", "industrial", "multifamily"] {
                    let all: Vec<ParcelRecord> = p.0.iter().filter_map(|(b, _)| recs(b)).filter(|r| r.class.as_str() == k && r.bldgArea.0 > 0.0 && lots::uses_ref(r).len() == 1 && s.listings.iter().all(|l| l.bbl != r.bbl)).collect();
                    for rec in all.iter().step_by((all.len() / want).max(1)) {
                        let sf = lots::rentable_sf(rec);
                        let full = value::stabilised_occupancy(rec, e);
                        let mk_lot = firmplans::lot_of(s, rec, &mk);
                        for share in [1.0, 0.9, 0.8, 0.76, 0.74, 0.5, 0.25, 0.0] {
                            let occ = full * share;
                            let h0 = appraise::conveyed_vessel(s, rec, false, None);
                            // its leases at the market's rent, half way through
                            let rent = holding::managed_rent_psf_yr(rec, e, &h0, k);
                            let term = engine_rs::month::tables::get(engine_rs::month::tables::LEASE_TERM_M, k).unwrap();
                            let roll: Vec<Tenant> = if k == "multifamily" || occ <= 0.0 { Vec::new() } else { vec![serde_json::from_value(serde_json::json!({
                                "name": "", "sector": "finance", "credit": 0.0, "sf": sf * occ, "rentPsf": rent, "net": false, "startM": s.month.0 - term / 2.0, "endM": s.month.0 + term / 2.0 })).unwrap()] };
                            let mut h = h0.clone();
                            h.tenants = &roll;
                            if k == "multifamily" { h.occ = Some(occ); }
                            h.assessed = Some(value::freehold_value(&lp, rec, e, h.condition, None));
                            let ap = appraise::holding_value_parts(&lp, rec, e, &h, Some(s.month.0));
                            let own = holding::Disclosure { roll: Some(&roll), occ: h.occ, cond: Some(h.condition), cond_idx: h.cond_idx, res_rent_psf: h.res_rent_psf };
                            let Some(v) = dealview::deal_view_own(s, &lp, rec, &rec.bbl, ap.value.max(1.0), Some(h.condition), h.cond_idx, false, false, Some(own), false, true) else { continue };
                            if (v.occ - occ).abs() > 0.02 { continue; }
                            // each firm's own number: for the income alone, and by any plan; core money and the rest apart
                            let (mut inc, mut any, mut rest) = (Vec::new(), Vec::new(), Vec::new());
                            for r in s.rivals.iter().filter(|r| r.failedM.is_none()) {
                                let core = matches!(mind::mind_of(s, r).capital, CapitalSource::PensionSma | CapitalSource::CoreOpenEnd | CapitalSource::ReitNontraded | CapitalSource::CrossBorder);
                                for (income, to) in [(true, &mut inc), (false, &mut any)] {
                                    let o = firmplans::PlanOpts { income, ..Default::default() };
                                    let x = firmplans::plan_values(s, r, rec, Some(&v), &o, income, mk_lot.as_ref()).iter().fold(0.0f64, |a, q| a.max(q.value));
                                    if x > 0.0 { to.push(x); if income && !core { rest.push(x); } }
                                }
                            }
                            for x in [&mut inc, &mut any, &mut rest] { x.sort_by(|a, b| b.total_cmp(a)); x.truncate(3); }
                            writeln!(out, "{}", serde_json::json!({ "m": s.month.0, "bbl": rec.bbl, "k": k, "sf": sf, "share": share, "ap": ap.value, "stab": ap.stab, "y": ap.yAll, "firstUp": ap.firstUp, "marked": ap.marked, "works": ap.works + ap.catchUp,
                                "vacCost": ap.vacCost, "vacN": ap.vacN, "floor": ap.floor, "letY": v.to_let_y, "fill": v.fill, "cut": e.unletCut.as_ref().and_then(|m| m.get(k)).map_or(0.0, |x| x.0), "inc": inc, "any": any, "rest": rest })).unwrap();
                        }
                    }
                }
            });
            Ok(())
        }).unwrap();
    }
}

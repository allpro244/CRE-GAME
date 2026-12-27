//! A tenant of the player's that needs more room may take what the building has empty, as a tenant in any other building may
//! (month/leasingmonth.rs tick_leasing, "a tenant that has grown"). The town's `firm_month` asks only whether the room is there.
#![cfg(feature = "typed-state")]

use engine_rs::month::{holding, leasedesk, leasereads, leasingmonth, lots, with_held};
use engine_rs::state::types::*;
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn a_growing_tenant_may_fill_the_building() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m012.state.json.gz"))), "");
    for _ in 0..3 { let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(!run.starts_with("error"), "{}", &run[..run.len().min(300)]); }
    with_held(|s| lots::with_parcels(|p| {
        let was = s.clone();
        let m = was.month.0;
        let rec_of = |s: &GameState, b: &str| { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, b) };
        // offices away from the town's best addresses, let to one tenant with a quarter of the floor empty beside it
        let picked: Vec<(String, ParcelRecord)> = was.econ.streetRolls.as_ref().unwrap().0.iter().filter(|(b, r)| !r.t.is_empty() && !was.holdings.get(b).is_some())
            .filter_map(|(b, _)| Some((b.to_string(), rec_of(&was, b)?)))
            .filter(|(_, r)| lots::use_rentable_sf(r, "office") >= 8_000.0 && leasedesk::supportable_occ(&was.econ, r, Some("office")) < 0.95)
            .take(12).collect();
        assert!(picked.len() >= 5, "too few to judge: {}", picked.len());
        let mut wrote = 0;
        for (b, rec) in &picked {
            *s = was.clone();
            s.cash = JsNum(1e9);
            let mut t = s.econ.streetRolls.as_mut().unwrap().remove(b).unwrap().t.swap_remove(0);
            for r in s.rivals.iter_mut() { r.bbls.retain(|x| x != b); }
            s.listings.retain(|l| l.bbl != *b);
            t.sf = JsNum((lots::use_rentable_sf(rec, "office") * 0.75).round());
            (t.startM, t.endM, t.staffSign, t.staff, t.askedM) = (JsNum(m - 30.0), JsNum(m + 60.0), Some(JsNum(1.0)), Some(JsNum(1.5)), None);
            let grade = holding::initial_condition(rec);
            let idx = holding::cond_idx_for_grade(s, rec, Some(grade));
            let h: Holding = serde_json::from_value(serde_json::json!({ "bbl": b, "boughtM": m, "costBasis": 1e6, "loan": null, "condition": grade,
                "condIdx": idx, "tenants": [], "service": 0, "svcIdx": 0.55, "stance": 0, "plan": 1, "cfHistory": [] })).unwrap();
            s.holdings.set(b, h);
            s.holdings.get_mut(b).unwrap().tenants = vec![t];
            let free = leasereads::use_vacant_sf(rec, s.holdings.get(b).unwrap(), "office", Some(m));
            let mut sn = lots::TownSnap::new(s, p);
            leasingmonth::tick_leasing(s, p, &mut sn);
            let l = s.lois.iter().find(|l| l.bbl == *b && l.kind == LOIKind::Expansion);
            println!("{}: {free:.0} sf empty beside it, asks for {:?}", rec.address, l.map(|l| l.sf.0));
            if l.is_some_and(|l| l.sf.0 <= free && l.sf.0 >= 0.9 * free) { wrote += 1; }
        }
        assert!(wrote * 10 >= picked.len() * 7, "{wrote} of {} growing tenants asked for all the empty floor beside them", picked.len());
        Ok(())
    })).unwrap();
}

#[cfg(not(test))]
fn main() { a_growing_tenant_may_fill_the_building(); }

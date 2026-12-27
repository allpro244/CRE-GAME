//! An owner that chooses to sell a building asks no less than an open sale would bring: the second best of what the town's
//! firms would pay and can (bidround.rs building_opinion), as an owner of a lot does.
#![cfg(feature = "typed-state")]

use engine_rs::month::{appraise, bidround, firmplans, land, listings, lots, value, with_held};
use engine_rs::state::types::{AssetClass, GameState};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// 14% under it, to the thousand.
fn low(v: f64) -> f64 { (0.86 * v / 1000.0).round() * 1000.0 }
/// (the building's appraisal, the second best of what the town's firms would pay for it and can, their loans read at that low ask
/// as its broker reads them)
fn worth(s: &GameState, bbl: &str, at: Option<f64>) -> Option<(f64, f64)> {
    let mk = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    lots::with_parcels(|p| {
        let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
        let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
        let rec = recs(bbl).filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0)?;
        let v = appraise::conveyed_value(s, &lp, &rec, false, None);
        let lot = mk.as_ref().and_then(|mk| firmplans::lot_of(s, &rec, mk));
        let li = bidround::RoundListing { bbl: bbl.into(), ask: at.unwrap_or(low(v)), floor: Some(0.0), ..Default::default() };
        let mut pays: Vec<f64> = bidround::bid_round(s, &lp, &recs, &rec, &li, lot.as_ref(), None).0.iter().map(|b| b.max.min(b.afford)).collect();
        pays.sort_by(|a, b| b.total_cmp(a));
        Some((v, pays.get(1).copied().unwrap_or(0.0)))
    })
}

/// Owners that ask 14% under the appraisal where two firms would pay nearly all of it or more: each hears so from its broker,
/// the month it lists, and asks it.
#[cfg_attr(test, test)]
fn an_owner_that_chooses_to_sell_hears_what_buyers_would_pay() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    with_held(|s| {
        let all: Vec<String> = lots::with_parcels(|p| p.keys().map(String::from).collect());
        let mut read = 0;
        for b in all {
            if read == 8 { break; }
            if s.listings.iter().any(|l| l.bbl == b) || s.holdings.get(&b).is_some() || s.cityJobs.iter().flatten().any(|j| j.bbl == b) { continue; }
            let Some((v, _)) = worth(s, &b, None).filter(|(v, next)| *next > 0.95 * v) else { continue };
            let mut t = s.clone();
            t.listings.push(serde_json::from_value(serde_json::json!({ "bbl": b, "ask": low(v), "listedM": t.month.0, "expiresM": t.month.0 + 6.0 })).unwrap());
            lots::with_parcels(|p| listings::refresh_listings(&mut t, p));
            let Some(ask) = t.listings.iter().find(|l| l.bbl == b).map(|l| l.ask.0) else { continue };
            // (what they would pay for the leases it shows them once it is listed)
            let next = worth(&t, &b, Some(low(v))).unwrap().1;
            assert!(ask >= next - 1000.0, "{b} asks ${ask:.0}, and two firms would pay ${next:.0} or more");
            read += 1;
        }
        assert!(read >= 5, "only {read} buildings read");
        Ok(())
    }).unwrap();
}

#[cfg(not(test))]
fn main() {}

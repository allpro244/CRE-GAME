//! An owner that chooses to sell a building asks no less than an open sale would bring: the second best of what the town's
//! firms would pay and can (bidround.rs building_opinion), as an owner of a lot does.
#![cfg(feature = "typed-state")]

use engine_rs::month::{bidround, firmplans, land, lots, value, with_held};
use engine_rs::state::types::{AssetClass, GameState, ListingReason};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// Buildings put up for sale by choice this month: (the lot, its ask, the second best of what buyers would pay and can).
fn new_asks(s: &GameState) -> Vec<(String, f64, f64)> {
    let mk = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    lots::with_parcels(|p| {
        let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
        let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
        s.listings.iter().filter(|l| l.listedM == s.month && l.distress != Some(true) && l.receiverFor.is_none() && l.reason != Some(ListingReason::Maturity)).filter_map(|l| {
            let rec = recs(&l.bbl).filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0)?;
            let lot = mk.as_ref().and_then(|mk| firmplans::lot_of(s, &rec, mk));
            let li = bidround::RoundListing { bbl: l.bbl.clone(), ask: l.ask.0, floor: Some(0.0), ..Default::default() };
            let mut pays: Vec<f64> = bidround::bid_round(s, &lp, &recs, &rec, &li, lot.as_ref(), None).0.iter().map(|b| b.max.min(b.afford)).collect();
            pays.sort_by(|a, b| b.total_cmp(a));
            Some((l.bbl.clone(), l.ask.0, pays.get(1).copied().unwrap_or(0.0)))
        }).collect()
    })
}

#[cfg_attr(test, test)]
fn an_owner_that_chooses_to_sell_hears_what_buyers_would_pay() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    let (mut read, mut under) = (0, Vec::new());
    for _ in 0..36 {
        assert!(engine_rs::month_run_held(r#"{"prologue":true}"#, 0).starts_with("{\"at\":null"));
        with_held(|s| {
            for (b, ask, next) in new_asks(s) {
                read += 1;
                // (it was priced during the month: what a firm has to spend moves a little before the month is out)
                if ask < 0.9 * next { under.push(format!("{b} asks ${ask:.0}, two firms would pay ${next:.0} or more")); }
            }
            Ok(())
        }).unwrap();
    }
    assert!(read >= 10, "only {read} buildings came up for sale");
    assert!(under.is_empty(), "{} of {read}:\n{}", under.len(), under.join("\n"));
}

#[cfg(not(test))]
fn main() {}

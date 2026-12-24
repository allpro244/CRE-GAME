//! A building bought through a 1031 exchange is worth what was paid for it until January appraises it. The exchange
//! carries the old building's cost over for tax alone (month/credit.rs cost_paid): the firm's worth, the line of credit
//! and a lender's cost limit do not fall with it.
#![cfg(feature = "typed-state")]

use engine_rs::actions::purchase;
use engine_rs::month::lots::{self, TownSnap};
use engine_rs::month::streetmonth::DeskViews;
use engine_rs::month::{balloon, credit, networth, sale, with_held};
use engine_rs::state::types::{AssetClass, GameState};
use engine_rs::state::JsNum;
use serde_json::json;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn hold(state: &[u8]) {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
}
fn worth(s: &mut GameState) -> f64 {
    lots::with_parcels(|p| { let (mut dv, mut snap) = (DeskViews::new(p), TownSnap::new(s, p)); networth::net_worth(s, &mut dv, p, &mut snap) })
}

#[cfg_attr(test, test)]
fn a_swapped_building_is_worth_what_was_paid() {
    hold(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    with_held(|s| {
        s.cash = JsNum(5e8);
        let (bbl, ask) = lots::with_parcels(|p| {
            let mut snap = TownSnap::new(s, p);
            let li = s.listings.iter().find(|l| l.halfBuilt.is_none() && lots::resolve_rec(p, s, &mut snap, &l.bbl).is_some_and(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0));
            let li = li.expect("a building for sale");
            (li.bbl.clone(), li.ask.0)
        });
        // a building sold this month at a gain of four fifths of what the next one costs
        let gain = (ask * 0.8).round();
        sale::open_exchange(s, (gain * 0.2).round(), gain, ask, "the old building", &[]);
        let before = worth(s);
        let r = purchase::run("executePurchase", s, &[json!(bbl), json!(ask), json!("cash"), json!(false), json!(1)]).unwrap();
        assert!(r.err.is_none(), "{:?}", r.err);
        let h = s.holdings.get(&bbl).unwrap().clone();
        assert!(h.costBasis.0 < ask * 0.3, "the gain rolled into its cost for tax: {} of {ask}", h.costBasis.0);
        lots::with_parcels(|p| {
            let (mut dv, mut snap) = (DeskViews::new(p), TownSnap::new(s, p));
            let v = credit::owned_holding_value(s, &mut dv, p, &mut snap, &h);
            assert!(v >= ask && v < ask * 1.05, "booked at {v}, bought for {ask}");
            let rec = lots::resolve_rec(p, s, &mut snap, &bbl).unwrap();
            let cap = balloon::debt_collateral(s, &mut dv, p, &mut snap, &h, &rec).cost_cap.unwrap();
            assert!(cap >= ask, "a lender counts {cap} of the {ask} paid");
        });
        let after = worth(s);
        assert!((after - before).abs() < ask * 0.05, "the firm's worth went from {before} to {after} on a {ask} purchase");
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    a_swapped_building_is_worth_what_was_paid();
}

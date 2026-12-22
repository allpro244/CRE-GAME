//! A building the player sells keeps its tenants from the day it closes, not from next month's sync of the street
//! (month/street.rs leave_tenants): its buyer and its lenders price the building that was sold. A lessee's building on
//! land the player sells keeps its own tenants.
#![cfg(feature = "typed-state")]

use engine_rs::actions::sell;
use engine_rs::month::{lots, rent, street, tables, with_held};
use engine_rs::state::{types::{GameState, LandlordAsk, ParcelRecord}, JsMap, JsNum};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

/// A saved month of the fixture town, held as the game holds it.
fn hold(state: &[u8]) {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
}
const M12: &[u8] = include_bytes!("../regress/conserve-550991-m012.state.json.gz");
const M239: &[u8] = include_bytes!("../regress/conserve-550991-m239.state.json.gz");

fn rec_of(s: &GameState, bbl: &str) -> ParcelRecord {
    lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, bbl) }).unwrap()
}

#[cfg_attr(test, test)]
fn a_sold_building_keeps_its_tenants_that_day() {
    hold(M239);
    with_held(|s| {
        // flats over two shops, 90% let
        let bbl = "1002850009";
        let m = s.month.0;
        let h = s.holdings.get_mut(bbl).unwrap();
        assert!(h.tenants.len() == 2 && h.occ.is_some_and(|o| o.0 > 0.8), "the fixture changed: pick another building");
        // one shop signed since the month's sync, so last month's copy of the roll is out of date
        h.tenants[1].name = "Signed Yesterday".into();
        h.occ = Some(JsNum(0.40));
        h.sale = Some(serde_json::from_value(serde_json::json!({ "ask": 1_500_000, "listedM": m - 3.0,
            "offer": { "price": 1_500_000, "expiresM": m + 3.0, "pkg": true } })).unwrap());
        let names: Vec<String> = h.tenants.iter().map(|t| t.name.clone()).collect();
        let shop_ask = |a: &Option<JsMap<LandlordAsk>>| a.as_ref().and_then(|a| a.get("retail")).map(|a| a.a.0);
        let asked = shop_ask(&h.ask);
        // (sold in a package: its buyer is already cleared to close)
        sell::run("acceptSaleOffer", s, &[serde_json::json!(bbl)]).unwrap();
        assert!(s.holdings.get(bbl).is_none(), "the sale did not close");
        let roll = s.econ.streetRolls.as_ref().unwrap().get(bbl);
        let now: Vec<String> = roll.map_or(Vec::new(), |r| r.t.iter().map(|t| t.name.clone()).collect());
        assert_eq!(now, names, "the day it sold, the shops went");
        assert!(asked.is_some() && roll.and_then(|r| shop_ask(&r.ask)) == asked, "the shops were on offer at {asked:?} and the street does not ask it");
        let rec = rec_of(s, bbl);
        let let_ = s.econ.flatRolls.as_ref().unwrap().get(bbl).map_or(0.0, |r| r.occ.0) / lots::use_rentable_sf(&rec, "multifamily");
        assert!((let_ - 0.40).abs() < 0.001, "the flats sold 40% let went to {:.0}%", let_ * 100.0);
        Ok(())
    })
    .unwrap();
}

/// The building sold to firm `ri` on a signed contract, with its tenants or emptied of them: the balance of the loan the
/// firm closed on, and the shops on the street's roll that day. None where that firm cannot close.
fn sold_to(ri: usize, emptied: bool) -> Option<(f64, usize)> {
    let bbl = "1002850009";
    hold(M239);
    with_held(|s| {
        let m = s.month;
        let (id, name) = (s.rivals[ri].id.clone(), s.rivals[ri].name.clone());
        let h = s.holdings.get_mut(bbl).unwrap();
        if emptied { h.tenants.clear(); h.occ = Some(JsNum(0.0)); }
        h.sale = Some(serde_json::from_value(serde_json::json!({ "ask": 700_000, "listedM": m.0 - 3.0,
            "offer": { "price": 700_000, "expiresM": m.0, "firmId": id, "from": name, "contract": true } })).unwrap());
        sell::run("acceptSaleOffer", s, &[serde_json::json!(bbl)]).unwrap();
        if s.holdings.get(bbl).is_some() { return Ok(None); }
        assert!(s.rivals[ri].bbls.iter().any(|b| b == bbl), "{name} closed and does not hold the deed");
        let loan = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).map_or(0.0, |l| l.balance.0);
        Ok(Some((loan, s.econ.streetRolls.as_ref().unwrap().get(bbl).map_or(0, |r| r.t.len()))))
    })
    .unwrap()
}

#[cfg_attr(test, test)]
fn a_buyers_lender_reads_the_tenants_in_the_building_sold() {
    hold(M239);
    let mut firms: Vec<(usize, f64)> = with_held(|s| Ok(s.rivals.iter().enumerate().filter(|(_, r)| r.failedM.is_none()).map(|(i, r)| (i, r.cash.0)).collect())).unwrap();
    firms.sort_by(|a, b| b.1.total_cmp(&a.1));
    // the richest firm that borrows on the building as it stands, and can close on it empty too
    let sale = firms.iter().take(12).find_map(|&(ri, _)| sold_to(ri, false).filter(|x| x.0 > 0.0).and_then(|full| sold_to(ri, true).map(|empty| (full, empty))));
    let ((full, shops), (empty, none)) = sale.expect("no firm in this town finances the building: the test checks nothing");
    assert!(empty < full, "the lender wrote ${full:.0} on the building let and ${empty:.0} on the same building empty");
    assert!(shops == 2 && none == 0, "it sold with two shops and with none, and the street has {shops} and {none}");
}

/// The player's lot sold with a lessee's three-floor office on it, finished in month `built`; then the next month's sync.
/// The share of the building let as the town reads it: with the land still held, the day it sells, and after the sync.
fn leased_land_sold(built: impl Fn(f64) -> f64) -> [f64; 3] {
    hold(M12);
    with_held(|s| {
        let bbl = "1000600004";
        let m = s.month.0;
        let b = built(m);
        assert!(s.holdings.get(bbl).is_some_and(|h| h.loan.val().is_none()) && rec_of(s, bbl).bldgArea.0 == 0.0, "the fixture changed: pick another lot");
        s.built.set(bbl, serde_json::from_value(serde_json::json!({ "class": "office", "mix": { "office": 1 }, "bldgArea": 9_000, "floors": 3,
            "yearBuilt": tables::START_YEAR + (b / 12.0).floor() })).unwrap());
        s.groundLeases = Some(serde_json::from_value(serde_json::json!({ bbl: { "bbl": bbl, "startM": b - 12.0, "endM": b + 708.0, "rentYr": 6_000,
            "stepPct": 10, "stepEveryM": 120, "lastStepM": b - 12.0, "tenant": "Hollis Leaseholds", "use": "office", "sf": 9_000, "floors": 3, "builtM": b } })).unwrap());
        let h = s.holdings.get_mut(bbl).unwrap();
        h.groundLeased = Some(true);
        h.sale = Some(serde_json::from_value(serde_json::json!({ "ask": 90_000, "listedM": m - 3.0, "offer": { "price": 90_000, "expiresM": m + 3.0, "pkg": true } })).unwrap());
        let let_ = |s: &GameState| rent::use_occupancy(&rec_of(s, bbl), &s.econ, "office", false);
        let before = let_(s);
        sell::run("acceptSaleOffer", s, &[serde_json::json!(bbl)]).unwrap();
        assert!(s.holdings.get(bbl).is_none() && s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()), "the land did not sell under its lease");
        let sold = let_(s);
        s.month = JsNum(m + 1.0);
        lots::with_parcels(|p| { let all: Vec<String> = p.keys().map(String::from).collect(); street::sync_street_rolls(s, p, &all) });
        Ok([before, sold, let_(s)])
    })
    .unwrap()
}

#[cfg_attr(test, test)]
fn land_sold_under_a_lessees_building_does_not_empty_it() {
    // the lessee has run it for ten years: its tenants are not the player's to take, or the street's to forget
    let [before, sold, next] = leased_land_sold(|m| m - 120.0);
    assert!(before > 0.5, "a ten year old office here reads {before} let: the test checks nothing");
    assert_eq!(sold, before, "the day the land sold");
    assert_eq!(next, before, "the month after the land sold");
    // finished this very month, it opens empty as any new building does
    let [_, _, new] = leased_land_sold(|m| m);
    assert_eq!(new, 0.0, "a building the lessee has only just finished opened with tenants");
}

#[cfg(not(test))]
fn main() {
    a_sold_building_keeps_its_tenants_that_day();
    a_buyers_lender_reads_the_tenants_in_the_building_sold();
    land_sold_under_a_lessees_building_does_not_empty_it();
}

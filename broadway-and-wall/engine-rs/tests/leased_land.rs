//! A BUILDING ON LEASED LAND (FINDINGS_MANY_PLAYERS.md): who buys the land from under one (LANDSALE), and what it is worth
//! and earns after (LEASEHOLD).
#![cfg(feature = "typed-state")]
use engine_rs::actions;
use engine_rs::month::{credit, holding, lots, streetmonth, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn call(name: &str, args: Value) -> (Option<String>, Value) {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let mut parts = out.split('\u{1}');
    let head: Value = serde_json::from_str(parts.next().unwrap()).unwrap();
    (head["err"].as_str().map(String::from), parts.next().and_then(|x| serde_json::from_str(x).ok()).unwrap_or(Value::Null))
}
/// Every building on the market in a saved town, bought for cash at its ask: each with what it cost.
fn town(state: &str) -> Vec<(String, f64)> {
    engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz")));
    engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz")));
    let path = format!("{}/regress/conserve-550991-{state}.state.json.gz", env!("CARGO_MANIFEST_DIR"));
    assert_eq!(engine_rs::state_hold(&inflate(&std::fs::read(path).unwrap())), "");
    let on: Vec<(String, f64)> = look(|s| { s.cash = JsNum(2e9); s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect() });
    on.into_iter().filter(|(b, px)| call("executePurchase", json!([b, px, "cash", true, 1])).0.is_none())
        .map(|(b, _)| { let c = look(|s| s.holdings.get(&b).unwrap().costBasis.0); (b, c) }).collect()
}
/// What a building of yours is appraised at today, and its NOI under contract.
fn worth(b: &str) -> (f64, f64) {
    look(|s| lots::with_parcels(|p| {
        let h = s.holdings.get(b).unwrap().clone();
        let mut snap = lots::TownSnap::new(s, p);
        let rec = lots::resolve_rec(p, s, &mut snap, b).unwrap();
        let mut dv = streetmonth::DeskViews::new(p);
        (credit::live_holding_value(s, &mut dv, &rec, &h), holding::contract_noi_yr(&rec, &s.econ, &holding::HoldView::of(&h), s.month.0))
    }))
}

#[cfg_attr(test, test)]
fn the_land_never_sells_for_more_than_the_whole_property_or_for_a_rent_it_cannot_pay() {
    let (mut asked, mut sold, mut refused) = (0, 0, 0);
    for state in ["m012", "m060", "m120", "m239"] {
        for (b, cost) in town(state) {
            let (_, q) = call("leaseholdQuote", json!([b]));
            if !(q["price"].as_f64().unwrap_or(0.0) > 0.0) { continue; }
            asked += 1;
            let noi = worth(&b).1;
            if call("sellLandLeaseBack", json!([b])).0.is_some() { refused += 1; continue; }
            sold += 1;
            let g = look(|s| s.holdings.get(&b).unwrap().groundRentOut.clone().unwrap());
            assert!(g.price.0 <= cost + 1.0, "{b}: land sold for {} from under a building bought for {cost}", g.price.0);
            assert!(g.rentYr.0 <= noi + 1.0, "{b}: ground rent of {} on an NOI of {noi}", g.rentYr.0);
        }
    }
    println!("{asked} buildings: the land of {sold} sold, {refused} refused");
    assert!(sold >= 20 && refused >= 1);
}

#[cfg_attr(test, test)]
fn a_leasehold_that_earns_is_worth_something_and_is_read_after_its_ground_rent() {
    let mut seen = 0;
    for (b, _) in town("m120") {
        let noi = worth(&b).1;
        if !(noi > 50_000.0) || look(|s| s.holdings.get(&b).unwrap().tenants.is_empty()) || call("sellLandLeaseBack", json!([b])).0.is_some() { continue; }
        // the ground rent has gone up until it takes nine tenths of what the building earns
        look(|s| s.holdings.get_mut(&b).unwrap().groundRentOut.as_mut().unwrap().rentYr = JsNum((noi * 0.9).round()));
        let (v, left) = worth(&b);
        // (the building as a buyer would own it, which the Sell page and Deals price)
        let (_, as_if) = call("asIfOwned", json!([b, 100_000, { "roll": [] }]));
        assert_eq!(as_if["groundRentOut"]["rentYr"].as_f64(), Some((noi * 0.9).round()));
        if left > 0.0 && v > 0.0 { seen += 1; }
        assert!(v >= 0.0 && v < 1e9);
        if seen == 5 { break; }
    }
    println!("{seen} earning leaseholds with a value");
    assert!(seen >= 5);
}

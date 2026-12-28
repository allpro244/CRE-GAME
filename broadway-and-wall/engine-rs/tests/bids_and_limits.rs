//! A BUYER DOES NOT BID AGAINST ITSELF, and a fund does not sign for a building its own limits keep it from closing on.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::with_held;
use engine_rs::state::types::{GameState, PlayerFund};
use engine_rs::state::{JsMap, JsNum, Nullable};
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Result<(), String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(()) }
}
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    look(|s| s.cash = JsNum(3e8));
}
fn live_fund(month: f64, size: f64) -> PlayerFund {
    serde_json::from_value(json!({ "terms": 1, "raisedM": month - 6.0, "size": size, "gpCommit": size * 0.03, "ffCommit": size * 0.97, "called": 0, "uncalled": size, "cash": 0,
        "distributed": 0, "lpDistributed": 0, "capReturned": 0, "gpCapReturned": 0, "promotePaid": 0, "prefAccrued": 0, "investEndM": month + 40.0, "lifeEndM": month + 100.0, "pref": 0.08, "promote": 0.20 })).unwrap()
}

#[test]
fn a_buyer_raises_its_offer_only_over_another() {
    town();
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    let mut mine = Vec::new();
    for (b, ask) in list {
        if mine.len() >= 12 || act("executePurchase", json!([b, ask, "cash", false, 1])).is_err() { continue; }
        // a price well under the building's, that an owner names to draw offers
        if act("listForSale", json!([b, (ask * 0.5).round(), "quiet"])).is_ok() { mine.push(b); }
    }
    assert!(mine.len() >= 8, "only {}", mine.len());
    let offer = |b: &str| look(|s| s.holdings.get(b).and_then(|h| h.sale.as_ref()).and_then(|x| x.offer.clone()));
    let (mut stood, mut was) = (0, mine.iter().map(|_| None).collect::<Vec<Option<_>>>());
    for _ in 0..8 {
        let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(!run.starts_with("error"), "{run}");
        for (b, was) in mine.iter().zip(was.iter_mut()) {
            let now = offer(b);
            if let (Some(a), Some(n)) = (was.as_ref(), now.as_ref()) {
                let (a, n): (&engine_rs::state::types::HoldingSaleOffer, &engine_rs::state::types::HoldingSaleOffer) = (a, n);
                if a.firmId == n.firmId {
                    stood += 1;
                    assert!(n.price.0 <= a.price.0 || n.cover.as_ref().is_some_and(|c| n.price.0 <= c.price.0 + 1000.0), "{b}: {} raised {} to {} with {:?} next", n.from.as_deref().unwrap_or(""), a.price.0, n.price.0, n.cover.as_ref().map(|c| c.price.0));
                }
            }
            *was = now;
        }
    }
    assert!(stood >= 5, "only {stood} offers stood a month");
}

#[test]
fn a_fund_signs_only_for_what_it_may_close() {
    town();
    let start = look(|s| s.clone());
    let (mut told, mut signed) = (0, 0);
    for (b, ask) in look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect::<Vec<_>>()) {
        // a fund whose limit for one deal, a quarter of its size, is under the least this one asks of it; then one with room
        for (size, may) in [(ask * 0.2, false), (ask * 6.0, true)] {
            look(|s| {
                *s = start.clone();
                s.fund = Some(Nullable::Val(live_fund(s.month.0, size)));
                s.fundPicks = Some(JsMap::new());
                s.fundPicks.as_mut().unwrap().set(&b, JsNum(1.0));
            });
            let said = act("negotiate", json!([b, ask, false]));
            let agreed = look(|s| s.talks.as_ref().and_then(|t| t.get(&b)).is_some_and(|t| t.agreed == Some(true)));
            if may { signed += agreed as u32; continue; }
            assert!(!agreed, "{b}: signed for over the fund's limit");
            if said.as_ref().is_err_and(|e| e.contains("limit for")) { told += 1; }
        }
    }
    assert!(told >= 5 && signed >= 3, "{told} told, {signed} signed");
}

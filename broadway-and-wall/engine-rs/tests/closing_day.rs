//! A SALE CLOSES WHEN ITS BUYER IS READY (owner, 2026-12-31: "you should not be able to force a seller to close now, right now you
//! can and you get the money ... you might get an offer at $800k with a 1 month close, and a $1M offer with a 3 month close"). Every
//! bid and offer says how many months its buyer needs; you sign, nothing moves, and the money comes that month.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::with_held;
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
fn month() {
    let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null());
}
fn act(name: &str, args: Value) -> Result<(), String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(()) }
}
/// The saved town in its tenth year, and everything that was for sale in it bought.
fn town() -> Vec<String> {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e8));
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    list.into_iter().filter(|(b, px)| act("executePurchase", json!([b, px, "cash", true, 1])).is_ok()).map(|x| x.0).collect()
}

#[cfg_attr(test, test)]
fn a_sale_closes_on_its_buyers_month_and_not_before() {
    let mine = town();
    for (i, b) in mine.iter().enumerate() {
        let ask = look(|s| s.holdings.get(b).unwrap().costBasis.0.round());
        let _ = act("listForSale", json!([b, ask, if i % 2 == 0 { "quiet" } else { "marketed" }]));
    }
    // how long each buyer needs, by how many came: one figure for all of them would be no choice
    let mut takes = [0; 4];
    let mut signed = 0;
    // each contract is followed to its end: it closes on the month it names, or it is off and the building is still yours
    let (mut closed, mut off, mut open) = (0, 0, Vec::<(String, f64, f64)>::new());
    for i in 0..8 {
        month();
        look(|s| for (b, due, px) in &open {
            match s.exits.iter().rev().find(|e| &e.bbl == b && e.soldM.0 == s.month.0) {
                Some(e) => { assert_eq!((e.soldM.0, e.price.0), (*due, *px), "{b} did not close as signed"); closed += 1; }
                None if s.month.0 >= *due => {
                    assert!(s.holdings.get(b).is_some(), "{b} is gone with no sale");
                    println!("{b} off: {:?}", s.holdings.get(b).and_then(|h| h.sale.as_ref()?.offer.as_ref()).map(|o| (&o.heldWhy, s.rivals.iter().find(|r| Some(&r.id) == o.firmId.as_ref()).map(|r| (s.month.0, r.cash.0, r.team.as_ref().map(|t| t.N.0), r.builderProf.is_some(), r.deals.iter().flatten().filter(|d| s.month.0 - d.m.0 < 12.0).count())))));
                    off += 1;
                }
                None => {}
            }
        });
        // the last months only see the signed ones out
        if i >= 4 { open = look(|s| contracts(s, &mine)); continue; }
        for b in &mine {
            let Some(sale) = look(|s| s.holdings.get(b).and_then(|h| h.sale.clone())) else { continue };
            let bids: Vec<_> = sale.bids.iter().flatten().filter(|x| x.dropped != Some(true)).cloned().collect();
            for k in bids.iter().map(|x| x.closeM).chain(sale.offer.iter().filter(|o| o.contract != Some(true)).map(|o| o.closeM)) {
                let k = k.expect("a bid that does not say when it closes").0;
                assert!((1.0..=3.0).contains(&k), "{b} closes in {k} months");
                takes[k as usize] += 1;
            }
            if sale.offer.as_ref().is_some_and(|o| o.contract == Some(true)) { continue; }
            let said = if let Some(x) = bids.first() { act("acceptBid", json!([b, 0, x.name])).map(|_| x.closeM) }
                else if let Some(o) = &sale.offer { act("acceptSaleOffer", json!([b])).map(|_| o.closeM) } else { continue };
            let (Ok(k), Some(o)) = (said, look(|s| s.holdings.get(b).unwrap().sale.as_ref().unwrap().offer.clone())) else { continue };
            let m = look(|s| s.month.0);
            assert_eq!((o.contract, o.expiresM.0), (Some(true), m + k.unwrap().0), "{b}: signed for the month its buyer named");
            // nobody can be made to pay sooner
            let cash = look(|s| s.cash.0);
            let why = act("acceptSaleOffer", json!([b])).unwrap_err();
            assert!(why.contains("cannot close sooner"), "{why}");
            assert!(look(|s| s.holdings.get(b).is_some() && s.cash.0 == cash), "money moved at the signing");
            signed += 1;
        }
        open = look(|s| contracts(s, &mine));
    }
    println!("closes in 1, 2, 3 months: {:?}; {} signed", &takes[1..], signed);
    assert!(takes[1] > 0 && takes[2] > 0, "every buyer needs as long as the next");
    assert!(signed >= 20);
    println!("{closed} closed on their month, {off} did not");
    assert!(closed >= 20 && closed > 3 * off, "{closed} closed on their month, {off} did not");
}
/// The signed sales, the month each closes and its price.
fn contracts(s: &GameState, mine: &[String]) -> Vec<(String, f64, f64)> {
    mine.iter().filter_map(|b| { let o = s.holdings.get(b)?.sale.as_ref()?.offer.as_ref().filter(|o| o.contract == Some(true) && o.held != Some(true))?; Some((b.clone(), o.expiresM.0, o.price.0)) }).collect()
}

#[cfg_attr(test, test)]
fn a_package_closes_on_its_month_too() {
    let mine = town();
    let bbls: Vec<String> = mine.into_iter().take(3).collect();
    look(|s| for r in s.rivals.iter_mut() { r.cash = JsNum(r.cash.0 + 1e9); });
    act("listPortfolio", json!([bbls, 1_000_000.0])).unwrap();
    let mut bid = None;
    for _ in 0..12 {
        month();
        bid = look(|s| s.portfolioSale.as_ref().and_then(|x| x.bids.first().cloned()));
        if bid.is_some() { break; }
    }
    let bid = bid.expect("nobody bid for it");
    let k = bid.closeM.expect("a bid that does not say when it closes").0;
    assert!(k == 2.0 || k == 3.0, "{k}");
    let (m, cash) = look(|s| (s.month.0, s.cash.0));
    act("acceptPortfolioBid", json!([bid.name])).unwrap();
    assert!(look(|s| s.cash.0 == cash && bbls.iter().all(|b| s.holdings.get(b).is_some())), "it closed at the signing");
    for (what, args) in [("acceptPortfolioBid", json!([bid.name])), ("delistPortfolio", json!([])), ("repricePortfolio", json!([2e6])), ("counterPortfolio", json!([2e6, bid.name])), ("listForSale", json!([bbls[0], 1e6, "quiet"]))] {
        let why = act(what, args).unwrap_err();
        assert!(why.to_lowercase().contains("under contract") || why.contains("cannot close sooner"), "{what}: {why}");
    }
    while look(|s| s.month.0) < m + k {
        assert!(look(|s| bbls.iter().all(|b| s.holdings.get(b).is_some())), "it closed early");
        month();
    }
    assert!(look(|s| s.portfolioSale.is_none() && bbls.iter().all(|b| s.holdings.get(b).is_none())), "it did not close on its month");
}

#[cfg(not(test))]
fn main() { a_sale_closes_on_its_buyers_month_and_not_before(); a_package_closes_on_its_month_too(); }

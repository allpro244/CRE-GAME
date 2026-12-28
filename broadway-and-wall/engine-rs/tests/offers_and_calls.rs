//! WHAT AN OFFER AND A CALL ARE WORTH (FINDINGS_TWENTY_YEARS.md 5 and 11): an offer you can still see is one you can take, and
//! a broker's first look goes to one of its clients and not always to you.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{lots, sales, with_held};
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
fn town(state: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
    look(|s| s.cash = JsNum(2e8));
}
const YEAR_1: &[u8] = include_bytes!("../regress/conserve-550991-m012.state.json.gz");
const YEAR_10: &[u8] = include_bytes!("../regress/conserve-550991-m120.state.json.gz");
fn buy_all() -> Vec<String> {
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    list.into_iter().filter(|(b, px)| act("executePurchase", json!([b, px, "cash", true, 1])).is_ok()).map(|x| x.0).collect()
}

#[cfg_attr(test, test)]
fn an_offer_you_can_see_is_one_you_can_take() {
    town(YEAR_10);
    let mine = buy_all();
    for b in &mine { let ask = look(|s| s.holdings.get(b).unwrap().costBasis.0.round()); let _ = act("listForSale", json!([b, ask, "quiet"])); }
    let (mut stood, mut contracts) = (0, 0);
    for k in 0..6 {
        month();
        // the strongest buyer of all loses its money, with an offer of its out: it is gone by the end of the month
        if k == 2 { look(|s| for b in &mine {
            let Some(id) = s.holdings.get(b).and_then(|h| h.sale.as_ref()).and_then(|x| x.offer.as_ref()).and_then(|o| o.firmId.clone()) else { continue };
            for r in s.rivals.iter_mut().filter(|r| r.id == id) { r.cash = JsNum(0.0); r.stressMs = Some(JsNum(3.0)); }
            lots::with_parcels(|p| sales::withdraw_offers(s, p));
            // (the backup may have stepped up in its place)
            assert!(s.holdings.get(b).unwrap().sale.as_ref().unwrap().offer.as_ref().is_none_or(|o| o.firmId.as_ref() != Some(&id)), "an offer stands from a buyer that is behind on its own debts");
            assert!(s.news.iter().take(2).any(|n| n.text.starts_with("Offer withdrawn")), "{}", s.news[0].text);
            break;
        }); }
        let offers: Vec<(String, f64)> = look(|s| mine.iter().filter_map(|b| s.holdings.get(b)?.sale.as_ref()?.offer.as_ref().map(|o| (b.clone(), o.price.0))).collect());
        for (b, px) in offers {
            stood += 1;
            // taken on a copy: each is offered the same town
            let before = look(|s| s.clone());
            if let Err(e) = act("acceptSaleOffer", json!([b])) { panic!("{b} at {px}: {e}"); }
            look(|s| *s = before);
        }
        contracts += 1;
    }
    println!("{stood} offers taken over {contracts} months");
    assert!(stood >= 20);
}

/// The least cash at which a buyer's offer stands at the month's end is enough to close on. Its lender's fee was quoted again once the
/// building's tenants had left the seller's books, for up to four times as much.
#[cfg_attr(test, test)]
fn a_buyer_with_just_enough_can_close() {
    town(YEAR_10);
    let mine = buy_all();
    for b in &mine { let ask = look(|s| s.holdings.get(b).unwrap().costBasis.0.round()); let _ = act("listForSale", json!([b, ask, "quiet"])); }
    for _ in 0..3 { month(); }
    let offers: Vec<(String, f64, String)> = look(|s| mine.iter().filter_map(|b| { let o = s.holdings.get(b)?.sale.as_ref()?.offer.as_ref()?; Some((b.clone(), o.price.0, o.firmId.clone()?)) }).collect());
    let was = look(|s| { s.monthReserve = None; s.clone() });
    let (mut tight, mut failed) = (0, Vec::new());
    for (b, px, id) in offers {
        let mut stands = |cash: f64| look(|s| {
            *s = was.clone();
            s.rivals.iter_mut().find(|r| r.id == id).unwrap().cash = JsNum(cash);
            // (the town is left as the month's end leaves it, which is what you see: an offer withdrawn there frees its buyer's money)
            lots::with_parcels(|p| sales::withdraw_offers(s, p));
            s.holdings.get(&b).unwrap().sale.as_ref().and_then(|x| x.offer.as_ref()).is_some_and(|o| o.price.0 == px)
        });
        let (mut no, mut yes) = (-1e9, look(|_| was.rivals.iter().find(|r| r.id == id).unwrap().cash.0));
        if !stands(yes) || stands(no) { continue; }
        while yes - no > 1.0 { let mid = (yes + no) / 2.0; if stands(mid) { yes = mid } else { no = mid } }
        assert!(stands(yes));
        tight += 1;
        if let Err(e) = act("acceptSaleOffer", json!([b])) { failed.push(format!("{b} at {px}: {e}")); }
    }
    println!("{tight} buyers with just enough, {} could not close", failed.len());
    assert!(tight >= 10);
    assert!(failed.is_empty(), "{failed:?}");
}

#[cfg_attr(test, test)]
fn a_first_look_goes_to_one_of_a_brokers_clients() {
    let mut rung = 0;
    for state in [YEAR_1, YEAR_10] {
        town(state);
        look(|s| { let m = s.month; let shop = |n: &str| json!({ "name": n, "fees": 4, "lastFeeM": m, "ignores": 0 });
            s.brokersOff = None; s.brokerRel = Some(serde_json::from_value(json!({ "b0": shop("A"), "b1": shop("B"), "b2": shop("C") })).unwrap()); });
        for _ in 0..24 {
            month();
            rung += look(|s| { let m = s.month; s.news.iter().filter(|n| n.q == m && n.text.contains("called you first")).count() });
        }
    }
    println!("rung {rung} times in 48 months");
    // (88 before; in five fresh towns 544 became 120)
    assert!((5..=50).contains(&rung), "rung {rung} times in four years");
}

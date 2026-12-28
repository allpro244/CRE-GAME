//! AN OWNER AND A BUYER HELD TO WHAT THEY SAY: a final offer is taken or ends the talks, the full asking price is never
//! answered with a higher one, and an owner that names a day takes the call on that day.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{tapetalk, with_held};
use engine_rs::state::types::{GameState, NegotiationState};
use engine_rs::state::JsNum;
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
const YEARS: [&[u8]; 2] = [include_bytes!("../regress/conserve-550991-m060.state.json.gz"), include_bytes!("../regress/conserve-550991-m120.state.json.gz")];
/// Each saved town, money in hand.
fn towns(mut f: impl FnMut()) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    for y in YEARS { assert_eq!(engine_rs::state_hold(&inflate(y)), ""); look(|s| s.cash = JsNum(2e8)); f(); }
}
fn talks(b: &str) -> Option<bool> { look(|s| s.talks.as_ref().and_then(|t| t.get(b)).map(|t| t.agreed == Some(true))) }

#[test]
fn a_final_offer_is_taken_or_ends_the_talks() {
    let mut ended = 0;
    towns(|| {
        for (b, ask) in look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect::<Vec<_>>()) {
            if ask < 50_000.0 || act("negotiate", json!([b, (ask * 0.6).round(), false])).is_err() || talks(&b) != Some(false) { continue; }
            // the next month, with the seller's new price already named
            let Some(theirs) = look(|s| {
                s.month = JsNum(s.month.0 + 1.0);
                let m = s.month;
                let n = tapetalk::neg_mut(s, &tapetalk::player_neg_id(&b)).unwrap();
                let last = n.offers.last_mut().unwrap();
                last.m = m;
                (last.by.as_str() == "seller").then_some(last.price.0)
            }) else { look(|s| s.month = JsNum(s.month.0 - 1.0)); continue };
            assert_eq!(act("negotiate", json!([b, (theirs * 0.7).round(), true])), Ok(()));
            if talks(&b) != Some(true) {
                assert_eq!(talks(&b), None, "{b}: a final offer refused, and still talking");
                look(|s| { assert_eq!(tapetalk::neg(s, &tapetalk::player_neg_id(&b)).unwrap().state, NegotiationState::Walked); s.month = JsNum(s.month.0 + 1.0); });
                if look(|s| s.listings.iter().any(|l| l.bbl == b && l.expiresM.0 > s.month.0)) {
                    let again = act("negotiate", json!([b, (theirs * 0.75).round(), false]));
                    assert!(again.as_ref().is_err_and(|e| e.contains("final offer")), "{b}: {again:?}");
                    // what it asks of everybody it takes from you too, and that comes down with the listing
                    look(|s| { s.negs.as_mut().unwrap().retain(|_, n| n.bbl != b || n.buyer.get("k").is_some_and(|k| k == "player")); let l = s.listings.iter_mut().find(|l| l.bbl == b).unwrap(); let r = l.reserve.map_or(0.0, |r| r.0); l.ask = JsNum((theirs * 0.65).round()); l.reserve = Some(JsNum(r.min(l.ask.0))); });
                    let before = look(|s| s.clone());
                    assert_eq!(act("negotiate", json!([b, (theirs * 0.65).round(), false])), Ok(()));
                    assert_eq!(talks(&b), Some(true), "{b}: the asking price, after a final offer refused");
                    look(|s| *s = before);
                    // put up for sale anew, it is a new sale
                    look(|s| { let m = s.month; let l = s.listings.iter_mut().find(|l| l.bbl == b).unwrap(); (l.listedM, l.expiresM) = (m, JsNum(m.0 + 12.0)); });
                    assert_eq!(act("negotiate", json!([b, (theirs * 0.75).round(), false])), Ok(()));
                    ended += 1;
                }
                look(|s| s.month = JsNum(s.month.0 - 1.0));
            }
            look(|s| s.month = JsNum(s.month.0 - 1.0));
        }
    });
    assert!(ended >= 5, "only {ended}");
}

#[test]
fn the_full_asking_price_buys_a_cheap_lot() {
    let mut seen = 0;
    towns(|| for (k, b) in look(|s| s.listings.iter().map(|l| l.bbl.clone()).collect::<Vec<_>>()).into_iter().enumerate() {
        if talks(&b).is_some() { continue; }
        let ask = 539.0 + 517.0 * k as f64;
        // (nobody else at the table)
        look(|s| { s.negs = None; let l = s.listings.iter_mut().find(|l| l.bbl == b).unwrap(); (l.ask, l.reserve, l.read) = (JsNum(ask), Some(JsNum((ask * 0.95).round())), None); });
        if act("negotiate", json!([b, ask, false])).is_err() { continue; }
        assert_eq!(talks(&b), Some(true), "{b}: offered its ask of {ask}");
        seen += 1;
    });
    assert!(seen >= 10, "only {seen}");
}

#[test]
fn an_owner_takes_the_call_on_the_day_it_named() {
    let mut dated = 0;
    towns(|| {
        let now = look(|s| s.month.0);
        for b in look(|s| s.rivals.iter().filter(|r| r.failedM.is_none()).flat_map(|r| r.bbls.iter().cloned()).take(150).collect::<Vec<_>>()) {
            if act("approachOwner", json!([b])).is_err() { continue; }
            let Some(a) = look(|s| s.approaches.get(&b).cloned()) else { continue };
            let Some(day) = a.callM.filter(|_| a.refused) else { continue };
            assert!(a.coldUntilM.unwrap().0 <= day.0, "{b}: call me in {}, and no call before {}", day.0, a.coldUntilM.unwrap().0);
            look(|s| s.month = JsNum(a.coldUntilM.unwrap().0 - 1.0));
            assert!(act("approachOwner", json!([b])).is_err(), "{b}: called the month before");
            look(|s| s.month = day);
            assert_eq!(act("approachOwner", json!([b])), Ok(()), "{b}: called on the day it named");
            look(|s| s.month = JsNum(now));
            dated += 1;
        }
    });
    assert!(dated >= 5, "only {dated} named a day");
}

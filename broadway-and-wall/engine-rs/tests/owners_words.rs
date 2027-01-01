//! AN OWNER AND A BUYER HELD TO WHAT THEY SAY: a final offer is taken or ends the talks, the full asking price is never
//! answered with a higher one, and an owner that names a day takes the call on that day.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{lots, owners, portfolios, talks as t, tapetalk, with_held};
use engine_rs::state::types::{GameState, NegotiationState, StreetLoanStatus};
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

/// A listing in its last month is often signed for longer, later in the month its date runs out: the offer you called final, and its
/// seller refused, was forgotten in between, and the next month it took more offers.
#[test]
fn a_final_offer_is_remembered_when_the_listing_runs_on() {
    let mut held = 0;
    towns(|| {
        for (b, ask) in look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect::<Vec<_>>()) {
            if ask < 50_000.0 { continue; }
            look(|s| { let m = s.month.0; s.listings.iter_mut().find(|l| l.bbl == b).unwrap().expiresM = JsNum(m + 1.0); });
            if act("negotiate", json!([b, (ask * 0.6).round(), true])).is_err() || talks(&b).is_some() { continue; }
            look(|s| {
                s.month = JsNum(s.month.0 + 1.0);
                lots::with_parcels(|p| t::tick_talks(s, p));
                let m = s.month.0;
                s.listings.iter_mut().find(|l| l.bbl == b).unwrap().expiresM = JsNum(m + 1.0);
            });
            let again = act("negotiate", json!([b, (ask * 0.75).round(), false]));
            assert!(again.as_ref().is_err_and(|e| e.contains("final offer")), "{b}: {again:?}");
            look(|s| s.month = JsNum(s.month.0 - 1.0));
            held += 1;
        }
    });
    assert!(held >= 5, "only {held}");
}

/// "The loan is coming due", of a loan with years to run: it was behind on it, or on watch because the rents did not cover its payments.
#[test]
fn an_owner_says_what_is_wrong_with_its_loan() {
    let (mut behind, mut watched) = (0, 0);
    towns(|| for late in [true, false] {
        for b in look(|s| s.streetLoans.as_ref().unwrap().0.iter().map(|x| x.0.clone()).collect::<Vec<_>>()) {
            if look(|s| s.listings.iter().any(|l| l.bbl == b) || s.approaches.get(&b).is_some()) { continue; }
            look(|s| {
                let m = s.month.0;
                let x = s.streetLoans.as_mut().unwrap().get_mut(&b).unwrap();
                (x.status, x.maturityM) = (if late { StreetLoanStatus::Default } else { StreetLoanStatus::Watch }, JsNum(m + 40.0));
            });
            if act("approachOwner", json!([b])).is_err() { continue; }
            let Some(say) = look(|s| s.approaches.get(&b).and_then(|a| a.say.clone())) else { continue };
            assert!(!say.contains("coming due"), "{b}: forty months to run, and \"{say}\"");
            if say.contains("behind on the loan") { behind += 1; } else if say.contains("costs me more than it brings in") { watched += 1; }
        }
        look(|s| s.approaches = engine_rs::state::JsMap::new());
    });
    assert!(behind >= 5 && watched >= 5, "{behind} behind, {watched} losing money");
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

/// A NO SAYS WHAT WOULD BE A YES: an owner that turns an offer down for its price names, roughly, the one it would take, and
/// that price is one it does take. It said no and nothing more, and the player guessed again or left.
#[test]
fn an_owner_that_says_no_says_what_it_would_take() {
    let (mut near, mut far) = (0, 0);
    towns(|| {
        let start = look(|s| s.clone());
        let theirs: Vec<String> = look(|s| s.rivals.iter().filter(|r| r.failedM.is_none()).flat_map(|r| r.bbls.iter().take(3).cloned()).take(60).collect());
        for b in theirs {
            look(|s| *s = start.clone());
            if act("approachOwner", json!([b])).is_err() { continue; }
            let Some(least) = look(|s| s.approaches.get(&b).filter(|a| a.ask.is_none()).and_then(|a| a.reserve).map(|v| v.0)) else { continue };
            for of in [0.4, 0.85] {
                look(|s| { if let Some(a) = s.approaches.get_mut(&b) { (a.probes, a.lastBid) = (None, None); } });
                if act("submitBlindBid", json!([b, (least * of).round()])).is_err() { break; }
                let Some(a) = look(|s| s.approaches.get(&b).cloned()) else { break };
                // (an owner that has ended the talks names nothing)
                if a.reserve.is_none() || a.ask.is_some() { continue; }
                let say = a.wants.unwrap();
                let word = say.rsplit(' ').next().unwrap().trim_end_matches('.');
                let named: f64 = word.trim_start_matches('$').trim_end_matches(['K', 'M']).replace(',', "").parse::<f64>().unwrap_or_else(|_| panic!("{say}")) * if word.ends_with('M') { 1e6 } else if word.ends_with('K') { 1e3 } else { 1.0 };
                assert!(named >= least && named <= least * 1.2, "{say} with {least} the least it takes");
                if of < 0.5 { assert!(say.starts_with("Nowhere near"), "{say}"); far += 1; } else { assert!(say.starts_with("Not at that"), "{say}"); near += 1; }
            }
        }
    });
    assert!(near >= 5 && far >= 3, "{near} near, {far} far");
}

#[test]
fn an_owner_you_fell_out_with_takes_its_asking_price() {
    let (mut sold, mut lenders) = (0, 0);
    towns(|| {
        for (b, ask) in look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect::<Vec<_>>()) {
            let Some(id) = look(|s| lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p); owners::holder_of(s, p, &mut sn, &b).map(|h| h.id) })) else { continue };
            let before = look(|s| s.clone());
            look(|s| { let m = s.month.0; s.holderRel.get_or_insert_with(engine_rs::state::JsMap::new).set(&id, serde_json::from_value(json!({ "coldUntilM": m + 12.0 })).unwrap()); });
            // (a lender sells it: the owner the register still names is not the seller, and a quarrel with them is nothing to it)
            if look(|s| portfolios::sells_for(s, &b).is_some()) {
                let low = act("negotiate", json!([b, ask - 1.0, false]));
                assert!(!low.as_ref().is_err_and(|e| e.contains("only take the asking price")), "{b}: {low:?}");
                lenders += 1;
                look(|s| *s = before);
                continue;
            }
            for (act_as, args) in [("negotiate", json!([b, ask - 1.0, false])), ("buyListing", json!([b, "cash", 1, ask - 1.0]))] {
                let low = act(act_as, args);
                assert!(low.as_ref().is_err_and(|e| e.contains("only take the asking price")), "{b} {act_as}: {low:?}");
            }
            // (a firm that has offered as much is still ahead of you)
            if look(|s| lots::with_parcels(|_| tapetalk::standing_top(s, &b).0)) < ask && act("negotiate", json!([b, ask, false])).is_ok() {
                assert_eq!(talks(&b), Some(true), "{b}: its asking price, and no deal");
                sold += 1;
            }
            look(|s| *s = before);
        }
    });
    assert!(sold > 3 && lenders > 0, "{sold} deals to go on, {lenders} of them lenders'");
}

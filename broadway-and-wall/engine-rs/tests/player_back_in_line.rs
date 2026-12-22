//! When the firm a seller took cannot close, the seller goes back down the line, and your offer is in it (month/reviewtape.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{lots, reviewtape, room, tapetalk as tt, with_held};
use engine_rs::state::types::{GameState, ListingReason, Negotiation, ParcelRecord, Talks};
use engine_rs::state::{JsMap, JsNum};
use serde_json::{json, Value};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}

/// The firm over you on every deed: not there at all, with no money for any of them, or in trouble by the closing.
#[derive(Clone, Copy, PartialEq)]
enum Firm { None, Broke, Stressed }

fn offer(s: &GameState, li: &engine_rs::state::types::Listing, id: &str, buyer: Value, price: f64) -> Negotiation {
    let t = s.month.0;
    serde_json::from_value(json!({
        "id": id, "bbl": li.bbl, "via": "listing", "buyer": buyer, "seller": { "k": "holder", "id": "owner" }, "openedM": t, "t0": t, "T": li.expiresM.0 - 1.0,
        "clock": "listing", "A0": li.ask.0, "offers": [{ "m": t, "by": "buyer", "price": price }], "state": "open",
    })).unwrap()
}

/// Your side of the review: for each deed you bid on, the talk and the contract; your cash; and what you were told.
fn review(firm: Firm) -> (Vec<Value>, f64, Vec<String>) {
    let parcels: JsMap<ParcelRecord> = serde_json::from_str(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).unwrap();
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        s.month = JsNum(s.month.0 + 1.0);
        s.monthReserve = None;
        s.cash = JsNum(100_000_000.0);
        let deeds: Vec<_> = s.listings.iter().filter(|l| {
            l.expiresM.0 > s.month.0 + 3.0 && l.halfBuilt.is_none() && l.earlyUntilM.is_none() && l.reason != Some(ListingReason::Receiver)
                && lots::resolve_rec_only(&parcels, s, &l.bbl).is_some_and(|r| r.bldgArea.0 > 0.0)
        }).take(4).cloned().collect();
        assert_eq!(deeds.len(), 4, "too few listings to test");
        let over = s.rivals.iter().position(|r| {
            r.failedM.is_none() && r.builderProf.is_none() && r.stressMs.is_none() && room::deal_room(s, r, None, None) >= 1.0
                && !deeds.iter().any(|l| r.bbls.contains(&l.bbl))
        }).expect("a firm with a free place in its team");
        let id = s.rivals[over].id.clone();
        s.negs.as_mut().unwrap().retain(|_, n| tt::party_id(&n.buyer) != Some(&id));
        let r = &mut s.rivals[over];
        match firm {
            Firm::None => {}
            Firm::Broke => { r.cash = JsNum(0.0); r.uncalled = None; r.debt = JsNum(1e12); }
            Firm::Stressed => { r.cash = JsNum(1e12); r.stressMs = Some(JsNum(1.0)); }
        }
        for li in &deeds {
            let (yours, theirs) = ((li.ask.0 * 1.1).round(), (li.ask.0 * 1.3).round());
            let you = tt::player_neg_id(&li.bbl);
            let n = offer(s, li, &you, json!({ "k": "player" }), yours);
            s.negs.as_mut().unwrap().set(&you, n);
            let talk: Talks = serde_json::from_value(json!({ "bbl": li.bbl, "sellerKind": "local", "sellerName": "the owner", "yourPrice": yours, "theirPrice": li.ask.0,
                "round": 1, "maxRounds": 3, "openedM": s.month.0, "note": "" })).unwrap();
            s.talks.get_or_insert_with(JsMap::new).set(&li.bbl, talk);
            if firm != Firm::None {
                let nid = tt::firm_neg_id(&li.bbl, &id);
                let n = offer(s, li, &nid, tt::firm_party(&id), theirs);
                s.negs.as_mut().unwrap().set(&nid, n);
            }
        }
        let told = s.news.len();
        let bought = |s: &GameState| s.books.iter().map(|y| y.bought.0).sum::<f64>();
        let before = bought(s);
        reviewtape::review_tape(s, &parcels);
        assert_eq!(bought(s) - before, 100_000_000.0 - s.cash.0, "the money that left your account is not on your books");
        let word = |b: &str| parcels.get(b).unwrap().address.clone();
        let mut news: Vec<String> = s.news[..s.news.len() - told].iter().map(|n| n.text.clone()).filter(|t| deeds.iter().any(|l| t.contains(&word(&l.bbl)))).collect();
        // the firm falls out of one deed before another, so only the order may differ
        news.sort();
        let out = deeds.iter().map(|l| {
            if firm != Firm::None {
                let n = tt::neg(s, &tt::firm_neg_id(&l.bbl, &id)).expect("the firm's talk");
                let bid = n.offers.iter().rfind(|o| o.price.0 > (l.ask.0 * 1.1).round()).map(|o| o.m.0);
                assert_eq!(bid, Some(s.month.0), "{}: no firm's offer stood over yours", l.bbl);
            }
            assert!(!s.rivals.iter().any(|r| r.bbls.contains(&l.bbl) && Some(&r.id) != l.sellerId.as_ref()), "{} went to another firm", l.bbl);
            json!({ "talk": s.talks.as_ref().and_then(|t| t.get(&l.bbl)), "yours": tt::neg(s, &tt::player_neg_id(&l.bbl)) })
        }).collect();
        Ok((out, s.cash.0, news))
    }).unwrap()
}

#[cfg_attr(test, test)]
fn your_offer_is_signed_when_the_firm_over_it_cannot_close() {
    let (alone, cash, news) = review(Firm::None);
    let deposits: f64 = alone.iter().map(|x| x["talk"]["deposit"].as_f64().expect("your offer is taken when no firm is over it")).sum();
    assert!(deposits > 0.0 && cash == 100_000_000.0 - deposits, "{deposits} of deposits, {cash} left");
    assert!(alone.iter().all(|x| x["yours"]["state"] == "psa"));
    assert_eq!(news.len(), 8, "two lines of news a contract: {news:#?}");
    for (firm, why) in [(Firm::Broke, "has no money for the deal"), (Firm::Stressed, "is refused at the closing")] {
        let (after, left, told) = review(firm);
        for (a, b) in after.iter().zip(&alone) { assert_eq!(a, b, "the firm over you {why}, and your offer was not signed as it is without it"); }
        assert_eq!(left, cash, "the firm over you {why}: the deposits are not the same");
        assert_eq!(told, news, "the firm over you {why}: you were told something else");
    }
}

#[cfg(not(test))]
fn main() {
    your_offer_is_signed_when_the_firm_over_it_cannot_close();
}

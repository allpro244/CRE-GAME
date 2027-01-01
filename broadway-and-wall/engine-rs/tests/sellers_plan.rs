//! An owner that need not sell asks its broker first, opens over what it believes the market pays, and comes down month by
//! month (listings.rs list_reviews_at, rivalsmonth.rs sell_one, negotiation.rs ask_plan).
#![cfg(feature = "typed-state")]

use engine_rs::month::negotiation::{ask_plan, holding_out, seller_answer, SellerBook, StandingBid};
use engine_rs::month::tapetalk::sells_on_plan;
use engine_rs::month::with_held;
use engine_rs::state::{types::*, JsNum};
use std::collections::HashMap;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn hold() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
}
fn month() {
    let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    assert!(r.starts_with("{\"at\":null"), "{}", &r[..r.len().min(200)]);
}
fn willing(l: &Listing) -> bool { matches!(l.reason, Some(ListingReason::Voluntary | ListingReason::Review)) && l.roll.is_some() }

#[test]
fn the_plan_opens_over_the_read_and_ends_over_the_lowest_price() {
    let mut last = (0.0, 0.0);
    for f in [0.0, 0.5, 0.8, 0.9, 0.94, 0.97, 1.0, 1.1, 1.4] {
        let (a, b) = ask_plan(f * 1e6, 1e6);
        assert!(a > b && b > f * 1e6, "{f}: {a} {b}");
        assert!(a >= last.0 && b >= last.1, "a dearer lowest price never asks less: {f}");
        last = (a, b);
    }
    let (a, b) = ask_plan(0.94e6, 1e6);
    assert!((1.08e6..1.09e6).contains(&a) && (0.955e6..0.97e6).contains(&b), "{a} {b}");
}

#[test]
fn a_good_offer_is_not_refused_to_the_last_month() {
    // holding out is worth less each month, down to the lowest price
    let worth: Vec<f64> = (0..6).map(|left| holding_out(0.94e6, 1e6, left as f64)).collect();
    assert!(worth.windows(2).all(|w| w[1] > w[0]) && worth[0] == 0.94e6 && worth[5] < ask_plan(0.94e6, 1e6).0, "{worth:?}");
    let answer = |price: f64, t: f64| {
        let book = SellerBook { a0: 1.08e6, t0: 0.0, t_end: 5.0, f: 0.94e6, rho: ask_plan(0.94e6, 1e6).1, wait: Some(holding_out(0.94e6, 1e6, 5.0 - t)) };
        seller_answer(&book, t, &[StandingBid { id: "a".into(), price, ..Default::default() }]).0[0].kind
    };
    // an offer 3% under what it believes the building is worth: refused in the first month, taken in the fourth
    assert_eq!((answer(0.97e6, 0.0), answer(0.97e6, 3.0), answer(0.945e6, 3.0)), ("counter", "accept", "counter"));
}

/// A worse record of closing never gets a buyer an offer a better one is refused, nor the building over a better buyer's equal offer
/// (negotiation.rs bid_ev). It did within a deposit's width of the seller's lowest price.
#[test]
fn failing_to_close_never_helps_a_buyer() {
    let (f, mut taken, mut turned) = (0.94e6, 0, 0);
    for left in 0..6 {
        let book = SellerBook { a0: 1.08e6, t0: 0.0, t_end: 5.0, f, rho: ask_plan(f, 1e6).1, wait: Some(holding_out(f, 1e6, left as f64)) };
        for step in 0..=60 {
            let price = f * (0.99 + step as f64 * 0.002);
            let bid = |id: &str, p_fail: f64| StandingBid { id: id.into(), price, p_fail: Some(p_fail), ..Default::default() };
            let takes = |p_fail: f64| seller_answer(&book, 5.0 - left as f64, &[bid("a", p_fail)]).0.first().is_some_and(|m| m.kind == "accept");
            let by_record: Vec<bool> = [0.0, 0.1, 0.3, 0.6, 1.0].map(takes).to_vec();
            assert!(by_record.windows(2).all(|w| w[0] || !w[1]), "{left} months left, {price}: {by_record:?}");
            if by_record[0] { taken += 1; if !by_record[3] { turned += 1; } }
            // the same price from both: the one who closes gets it
            if let Some(m) = seller_answer(&book, 5.0 - left as f64, &[bid("a", 0.6), bid("b", 0.1)]).0.iter().find(|m| m.kind == "accept") {
                assert!(m.id == "b" || price == f, "{left} months left, {price}: taken from the one who fails");
            }
        }
    }
    assert!(taken > 50 && turned > 10, "nothing was tested: {taken} taken, {turned} turned on the record");
}

#[test]
fn a_willing_seller_opens_over_its_read_and_comes_down() {
    hold();
    let (mut asks, mut opened, mut cut): (HashMap<(String, u64), (f64, Option<JsNum>)>, usize, usize) = Default::default();
    for _ in 0..12 {
        month();
        with_held(|s| {
            s.gameOver = engine_rs::state::Nullable::Null;
            for l in s.listings.iter().filter(|l| willing(l)) {
                let key = (l.bbl.clone(), l.listedM.0.to_bits());
                if l.listedM.0 == s.month.0 {
                    opened += 1;
                    assert!(sells_on_plan(l, true) && l.ask.0 > l.read.unwrap().0, "{} asks {} on a read of {:?}", l.bbl, l.ask.0, l.read);
                }
                else if let Some((was, read)) = asks.get(&key) {
                    // (a private owner's lowest price is read again each month, and an ask never goes under it; and an owner reads its
                    // building again when a tenant comes or goes)
                    assert!(l.ask.0 <= *was || Some(l.ask) == l.reserve || l.read != *read, "{} went up from {was} to {}: {:?}", l.bbl, l.ask.0, (l.reserve, l.read, l.reason, l.listedM, l.expiresM, s.month));
                    if l.ask.0 < *was { cut += 1; }
                }
                asks.insert(key, (l.ask.0, l.read));
            }
            Ok(())
        }).unwrap();
    }
    assert!(opened >= 5 && cut >= 5, "{opened} opened, {cut} cuts");
}

#[test]
fn nobody_lists_what_nobody_would_buy() {
    hold();
    // no firm in town is buying: a broker with nobody to call takes no building on
    let (mut listed, mut quiet) = (Vec::new(), 0);
    for _ in 0..12 {
        if quiet == 2 { break; }
        with_held(|s| { let m = s.month; for r in s.rivals.iter_mut().filter(|r| r.failedM.is_none()) { r.failedM = Some(m); } Ok(()) }).unwrap();
        month();
        with_held(|s| {
            // (a fund that opened this very month is somebody to call)
            if s.rivals.iter().any(|r| r.failedM.is_none() && r.builderProf.is_none()) { return Ok(()); }
            quiet += 1;
            listed.extend(s.listings.iter().filter(|l| willing(l) && l.holder.is_some() && l.listedM.0 == s.month.0).map(|l| l.bbl.clone()));
            Ok(())
        }).unwrap();
    }
    assert!(quiet >= 2, "only {quiet} months with nobody to call");
    assert!(listed.is_empty(), "{listed:?}");
}

#[test]
fn a_listing_does_not_run_out_on_a_buyer() {
    hold();
    let mut held = 0;
    for _ in 0..12 {
        month();
        // each firm's building whose best firm offer still stands, on the last day of its listing, the offer over its lowest price
        let last: Vec<(String, f64)> = with_held(|s| {
            s.gameOver = engine_rs::state::Nullable::Null;
            let m = s.month.0;
            let mut out = Vec::new();
            for l in s.listings.iter_mut().filter(|l| willing(l) && l.sellerId.is_some() && l.clock.is_none() && l.read.is_some() && m > l.listedM.0 && m + 1.0 < l.expiresM.0) {
                let best = s.negs.iter().flat_map(|x| &x.0).filter(|(_, n)| n.bbl == l.bbl && n.state == NegotiationState::Open && n.via == NegotiationVia::Listing && n.buyer["k"] == "firm")
                    .filter_map(|(_, n)| n.offers.iter().rev().find(|o| o.by == NegOfferBy::Buyer)).fold(0.0, |a: f64, o| a.max(o.price.0));
                if !(best > 0.0) { continue; }
                l.reserve = Some(engine_rs::state::JsNum(best - 1000.0));
                l.expiresM = engine_rs::state::JsNum(m + 1.0);
                out.push((l.bbl.clone(), best - 1000.0));
            }
            Ok(out)
        }).unwrap();
        month();
        with_held(|s| {
            for (b, floor) in &last {
                // the offers over its lowest price as the listing's last day came
                let live = s.negs.iter().flat_map(|x| &x.0).filter(|(_, n)| n.bbl == *b && n.state == NegotiationState::Open && n.via == NegotiationVia::Listing && n.buyer["k"] == "firm")
                    .any(|(_, n)| n.offers.iter().rev().find(|o| o.by == NegOfferBy::Buyer).is_some_and(|o| o.price.0 >= *floor));
                if !live { continue; }
                held += 1;
                assert!(s.listings.iter().any(|l| l.bbl == *b), "{b} ran out with an offer on the table");
            }
            Ok(())
        }).unwrap();
    }
    assert!(held >= 3, "{held}");
}

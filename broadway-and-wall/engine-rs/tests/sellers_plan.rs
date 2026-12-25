//! An owner that need not sell asks its broker first, opens over what it believes the market pays, and comes down month by
//! month (listings.rs list_reviews_at, rivalsmonth.rs sell_one, negotiation.rs ask_plan).
#![cfg(feature = "typed-state")]

use engine_rs::month::negotiation::ask_plan;
use engine_rs::month::tapetalk::sells_on_plan;
use engine_rs::month::with_held;
use engine_rs::state::types::*;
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
fn a_willing_seller_opens_over_its_read_and_comes_down() {
    hold();
    let (mut asks, mut opened, mut cut): (HashMap<(String, u64), f64>, usize, usize) = Default::default();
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
                else if let Some(was) = asks.get(&key) {
                    // (a private owner's lowest price is read again each month, and an ask never goes under it)
                    assert!(l.ask.0 <= *was || Some(l.ask) == l.reserve, "{} went up from {was} to {}", l.bbl, l.ask.0);
                    if l.ask.0 < *was { cut += 1; }
                }
                asks.insert(key, l.ask.0);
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
    with_held(|s| { let m = s.month; for r in s.rivals.iter_mut() { r.failedM = Some(m); } Ok(()) }).unwrap();
    let mut listed = Vec::new();
    for _ in 0..2 {
        month();
        with_held(|s| { listed.extend(s.listings.iter().filter(|l| willing(l) && l.holder.is_some() && l.listedM.0 == s.month.0).map(|l| l.bbl.clone())); Ok(()) }).unwrap();
    }
    assert!(listed.is_empty(), "{listed:?}");
}

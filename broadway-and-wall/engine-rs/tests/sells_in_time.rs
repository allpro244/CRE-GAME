//! A private owner whose lender will not renew sells ahead of the balloon as a firm does (month/listings.rs
//! list_reviews_at): with months to go it asks what the building brings and at least what pays off the loan, and asks what
//! a buyer pays today only once a sale begun that month would close too late.
#![cfg(feature = "typed-state")]

use engine_rs::month::{appraise, land, lots, position, value, with_held};
use engine_rs::state::types::ListingReason;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[test]
fn an_owner_with_time_left_does_not_ask_less_than_it_owes() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let (mut early, mut late, mut under) = (0, 0, Vec::new());
    // (five saved towns, not three: an owner whose own lender will give it time no longer sells a year ahead, workout.rs counts_on_time)
    for save in [&include_bytes!("../regress/conserve-550991-m000.state.json.gz")[..], include_bytes!("../regress/conserve-550991-m012.state.json.gz"), include_bytes!("../regress/conserve-550991-m060.state.json.gz"), include_bytes!("../regress/conserve-550991-m120.state.json.gz"),
        include_bytes!("../regress/conserve-550991-m239.state.json.gz")] {
        assert_eq!(engine_rs::state_hold(&inflate(save)), "");
        // (seven years of each: which owners run out of time is few and far between, and one set of 15 town years had none. Fewer
        // have to sell at all since an owner puts money by, privatebuyers.rs, and pays a balloon's gap with it)
        for _ in 0..84 {
            assert!(engine_rs::month_run_held(r#"{"prologue":true}"#, 0).starts_with("{\"at\":null"));
            with_held(|s| {
                s.gameOver = engine_rs::state::Nullable::Null;
                let s = &*s;
                let mk = land::market_of(&s.econ);
                let lp = value::LandPx::new(&s.econ, mk.as_ref());
                lots::with_parcels(|p| for l in s.listings.iter().filter(|l| l.reason == Some(ListingReason::Maturity) && l.sellerId.is_none()) {
                    let Some(loan) = s.streetLoans.as_ref().and_then(|x| x.get(&l.bbl)) else { continue };
                    let Some(rec) = lots::resolve_rec_only(p, s, &l.bbl) else { continue };
                    let left = loan.maturityM.0 - s.month.0;
                    if left <= position::exec_sell_m() { late += (l.distress == Some(true)) as usize; continue; }
                    let worth = appraise::conveyed_value(s, &lp, &rec, false, None);
                    // (a building worth no more than its loan is its lender's loss to take, and is sold as one)
                    if l.listedM.0 != s.month.0 || worth < 1.25 * loan.balance.0 { continue; }
                    early += 1;
                    if l.ask.0 < loan.balance.0 || l.ask.0 < 0.7 * worth { under.push(format!("{}: asks {:.0} with {left} months to go, owes {:.0}, appraised at {worth:.0}", l.bbl, l.ask.0, loan.balance.0)); }
                });
                Ok(())
            }).unwrap();
        }
    }
    assert!(under.is_empty(), "{under:#?}");
    // (it is a test of something: owners did sell with time to spare, and some ran out of it)
    assert!(early >= 3 && late >= 1, "{early} sales began in time, {late} listings ran out of it");
}

#[test]
fn an_owner_a_month_behind_is_not_a_forced_seller_and_one_that_catches_up_stops_selling() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let (mut late, mut sold_for, mut wrong) = (0, 0, Vec::new());
    for save in [&include_bytes!("../regress/conserve-550991-m000.state.json.gz")[..], include_bytes!("../regress/conserve-550991-m120.state.json.gz")] {
        assert_eq!(engine_rs::state_hold(&inflate(save)), "");
        for month in 0..36 {
            assert!(engine_rs::month_run_held(r#"{"prologue":true}"#, 0).starts_with("{\"at\":null"));
            with_held(|s| {
                s.gameOver = engine_rs::state::Nullable::Null;
                let s = &*s;
                late += s.streetLoans.iter().flat_map(|l| &l.0).filter(|(_, x)| x.balloonM.is_none() && x.arrearsMs.0 >= 1.0 && x.arrearsMs.0 < 3.0).count();
                // the forced sales of owners behind on a loan: no other reason, nobody else selling
                for l in s.listings.iter().filter(|l| l.distress == Some(true) && l.reason.is_none() && l.sellerId.is_none() && l.receiverFor.is_none() && l.loanBasis.is_none() && l.halfBuilt.is_none()) {
                    let Some(x) = s.streetLoans.as_ref().and_then(|m| m.get(&l.bbl)) else { continue };
                    if x.balloonM.is_some() { continue; }
                    sold_for += 1;
                    let new = l.listedM.0 == s.month.0;
                    let talks = s.negs.iter().flat_map(|n| &n.0).any(|(_, n)| n.bbl == l.bbl);
                    // (the save's own listings were made by the rule before; an owner in talks hears its buyer out)
                    if new && x.arrearsMs.0 < 3.0 || month > 0 && !new && x.arrearsMs.0 == 0.0 && !talks { wrong.push(format!("{} month {}: listed in {}, {} months behind", l.bbl, s.month.0, l.listedM.0, x.arrearsMs.0)); }
                }
                Ok(())
            }).unwrap();
        }
    }
    assert!(wrong.is_empty(), "{} of {sold_for}: {:#?}", wrong.len(), &wrong[..wrong.len().min(12)]);
    assert!(late >= 10, "only {late} loans a month or two behind: untested");
}

#[test]
fn a_forced_seller_asks_what_buyers_pay_this_month_up_or_down() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let (mut up, mut down) = (0, 0);
    for save in [&include_bytes!("../regress/conserve-550991-m012.state.json.gz")[..], include_bytes!("../regress/conserve-550991-m120.state.json.gz")] {
        assert_eq!(engine_rs::state_hold(&inflate(save)), "");
        let mut asked: std::collections::HashMap<(String, u64), f64> = Default::default();
        for _ in 0..36 {
            assert!(engine_rs::month_run_held(r#"{"prologue":true}"#, 0).starts_with("{\"at\":null"));
            with_held(|s| {
                s.gameOver = engine_rs::state::Nullable::Null;
                for l in s.listings.iter().filter(|l| l.distress == Some(true) && l.sellerId.is_none() && l.halfBuilt.is_none()) {
                    if let Some(was) = asked.insert((l.bbl.clone(), l.listedM.0.to_bits()), l.ask.0) { if l.ask.0 > was { up += 1 } else if l.ask.0 < was { down += 1 } }
                }
                Ok(())
            }).unwrap();
        }
    }
    assert!(up >= 3 && down >= 3, "{up} asks went up and {down} down");
}

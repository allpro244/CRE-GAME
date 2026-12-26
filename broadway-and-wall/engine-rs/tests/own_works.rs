//! Any firm may do work that pays on a building it keeps (month/seller.rs `own_plan`), whatever its money may go and buy.
//! A pension fund, a core fund or money from abroad could not, and sold a tired building instead.
#![cfg(feature = "typed-state")]

use engine_rs::month::lots;
use engine_rs::month::ownsites::review_own_sites;
use engine_rs::month::with_held;
use engine_rs::state::types::PlanKind;
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn a_fund_mends_what_it_keeps() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        // the firms whose money buys no building to refit
        let funds: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none() && s.rivals[i].mind.as_ref().is_some_and(|m| !m.r#box.plans.contains(&PlanKind::Reposition))).collect();
        let (mut keep, mut close) = (0, 0);
        for i in funds {
            let review = |s: &mut engine_rs::state::types::GameState, closing: bool| {
                let was = s.clone();
                let r = &mut s.rivals[i];
                (r.lastReviewM, r.works, r.cash) = (None, None, JsNum(1e9));
                if closing { r.sellByM = Some(JsNum(s.month.0 + 12.0)); }
                lots::with_parcels(|p| review_own_sites(s, p, i));
                let n = s.rivals[i].works.as_ref().map_or(0, |w| w.0.len());
                *s = was;
                n
            };
            (keep, close) = (keep + review(s, false), close + review(s, true));
        }
        println!("{keep} jobs begun by funds on buildings they keep, {close} by the same funds closing");
        assert!(keep >= 1, "no fund mends a building of its own");
        assert_eq!(close, 0, "a fund that is closing does no work");
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() { a_fund_mends_what_it_keeps(); }

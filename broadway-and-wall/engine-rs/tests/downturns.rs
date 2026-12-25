//! What buyers make of a bad year (month/dealview.rs): they ask more for risk as company bonds do, and write next year's
//! rents down when jobs go.
#![cfg(feature = "typed-state")]

use engine_rs::month::{dealview, pricing, with_held};
use engine_rs::state::{types::GameState, JsNum};
use std::io::Read;

fn town() -> GameState {
    let inflate = |bytes: &[u8]| { let mut t = String::new(); flate2::read::GzDecoder::new(bytes).read_to_string(&mut t).unwrap(); t };
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| Ok(s.clone())).unwrap()
}

#[test]
fn the_price_of_risk_follows_bonds_and_comes_back() {
    let mut e = town().econ;
    let usual = e.nat.as_ref().unwrap().unemp.0;
    e.riskAsk = None;
    dealview::tick_risk_ask(&mut e);
    let (calm, bond) = (dealview::risk_ask(&e), pricing::corp_spread_new(&e));
    assert!((calm - 1.06 * (bond - pricing::CORP_SPREAD_USUAL)).abs() < 1e-9, "a town with none on record starts at what bonds ask: {calm}");
    e.nat.as_mut().unwrap().unemp = JsNum(usual + 0.04);
    let to = 1.06 * (pricing::corp_spread_new(&e) - pricing::CORP_SPREAD_USUAL);
    let base = dealview::equity_base(&e);
    for _ in 0..3 { dealview::tick_risk_ask(&mut e); }
    let after = dealview::risk_ask(&e);
    assert!(((after - calm) / (to - calm) - 0.41).abs() < 1e-9, "41% of the gap in a quarter: {calm} to {after} of {to}");
    assert!((dealview::equity_base(&e) - base - (after - calm)).abs() < 1e-9, "a buyer's return moves by as much");
    e.nat.as_mut().unwrap().unemp = JsNum(usual);
    for _ in 0..36 { dealview::tick_risk_ask(&mut e); }
    assert!((dealview::risk_ask(&e) - calm).abs() < 0.01, "back within three years: {}", dealview::risk_ask(&e));
}

#[test]
fn rents_are_written_down_when_jobs_go() {
    let mut e = town().econ;
    let was = dealview::jobs_outlook(&e);
    e.jobs = Some(JsNum(e.jobs.unwrap().0 * 0.97));
    let fall = dealview::jobs_outlook(&e) - was;
    // 3% of the town's jobs: 0.70 of it off next year's rent growth, less what ten years of it adds to the usual pace
    assert!((-0.0215..=-0.0185).contains(&fall), "{fall}");
    let k = "office";
    let g = e.growthExp.as_ref().unwrap().get(k).unwrap().0;
    assert_eq!(dealview::class_growth(&e, k), g + dealview::jobs_outlook(&e));
    e.history.clear();
    assert_eq!(dealview::jobs_outlook(&e), 0.0, "a town with no record has no outlook");
}

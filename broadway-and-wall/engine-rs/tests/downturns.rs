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
    let calm = e.nat.as_ref().unwrap().unemp;
    (e.riskAsk, e.bondsUsual) = (None, Some(JsNum(pricing::corp_spread_new(&e))));
    dealview::tick_risk_ask(&mut e);
    assert!(dealview::risk_ask(&e).abs() < 1e-9, "bonds where they usually are ask nothing more of a building");
    // four points more unemployment: the bond spread's own rise, and 1.06 times it on buildings
    e.nat.as_mut().unwrap().unemp = JsNum(calm.0 + 0.04);
    let (usual, base) = (e.bondsUsual, dealview::equity_base(&e));
    let to = 1.06 * (pricing::corp_spread_new(&e) - usual.unwrap().0);
    assert!(to > 0.9 && to < 1.1, "{to}");
    for _ in 0..3 { e.bondsUsual = usual; dealview::tick_risk_ask(&mut e); }
    let after = dealview::risk_ask(&e);
    assert!((after / to - 0.41).abs() < 1e-9, "41% of the gap in a quarter: {after} of {to}");
    assert!((dealview::equity_base(&e) - base - after).abs() < 1e-9, "a buyer's return moves by as much");
    e.nat.as_mut().unwrap().unemp = calm;
    for _ in 0..36 { dealview::tick_risk_ask(&mut e); }
    assert!(dealview::risk_ask(&e).abs() < 0.05, "back within three years: {}", dealview::risk_ask(&e));
}

#[test]
fn a_town_where_bonds_are_always_dear_gets_used_to_it() {
    let mut e = town().econ;
    e.nat.as_mut().unwrap().unemp = JsNum(0.12);
    let mut most: f64 = 0.0;
    for _ in 0..600 { dealview::tick_risk_ask(&mut e); most = most.max(dealview::risk_ask(&e)); }
    assert!(most > 0.8 && dealview::risk_ask(&e).abs() < 0.02 * most, "{most} at the worst, {} fifty years on", dealview::risk_ask(&e));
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

#[test]
fn a_borrower_feels_the_price_of_risk_as_much_as_one_who_pays_cash() {
    use engine_rs::month::{firmplans, mind};
    let mut s = town();
    let ask = |s: &GameState| -> Vec<(bool, f64)> { s.rivals.iter().filter(|r| r.failedM.is_none())
        .map(|r| (mind::mind_of(s, r).basis.as_str() == "levered_irr", firmplans::firm_asset_rate(s, r))).collect() };
    s.econ.riskAsk = Some(JsNum(0.0));
    let calm = ask(&s);
    s.econ.riskAsk = Some(JsNum(1.0));
    let dear = ask(&s);
    assert!(calm.iter().any(|x| x.0) && calm.iter().any(|x| !x.0), "both kinds in town");
    for (a, b) in calm.iter().zip(&dear) { assert!((b.1 - a.1 - 0.01).abs() < 1e-9, "a point on the building, whoever lends on it: {a:?} {b:?}"); }
}

#[test]
fn a_lender_lends_on_the_value_it_expects_to_last() {
    use engine_rs::month::quote as qt;
    let mut s = town();
    let kept = |s: &GameState| -> Vec<(f64, f64)> { qt::products().map(|p| (p.term_m, qt::value_kept(s, &p))).collect() };
    s.econ.jobs = Some(JsNum(s.econ.jobs.unwrap().0 * 1.10));
    assert!(kept(&s).iter().all(|k| k.1 == 1.0), "no lender lends on a rise");
    let most = |s: &GameState| qt::street_quote(s, &qt::product_by_id("cordage").unwrap(), 1e7, 9e5, Some("office"), None, None).0;
    let was = most(&s);
    s.econ.jobs = Some(JsNum(s.econ.jobs.unwrap().0 / 1.10 * 0.90));
    let mut k = kept(&s);
    k.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
    assert!(k.iter().all(|k| k.1 < 0.95 && k.1 > 0.80), "{k:?}");
    assert!(k.windows(2).all(|w| w[1].1 <= w[0].1), "the longer the loan, the more of the fall it lives through: {k:?}");
    assert!(most(&s) < 0.95 * was, "{} to {}", was, most(&s));
}

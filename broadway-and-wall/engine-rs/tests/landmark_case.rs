//! AN ATTORNEY AGAINST A HISTORIC LANDMARK (owner, 2026-12-31: "pay an attorney x amount of money on a slider that will get you a
//! probability of demolishing it"). The odds shown are the odds the city rules on; money helps a case and cannot make one;
//! a building emptied by its owner is no hardship; the same case is refused twice; a building let go is not named again.
#![cfg(feature = "typed-state")]
use engine_rs::actions;
use engine_rs::month::{lots, planning, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::{JsMap, JsNum};
use serde_json::{json, Value};
use std::io::Read;
fn inflate(data: &[u8]) -> String { let mut s = String::new(); flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap(); s }
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Result<Value, String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(head) }
}
fn read(b: &str) -> Value { serde_json::from_str(actions::act_held("landmarkHardship", &json!([b]).to_string()).unwrap().split('\u{1}').nth(1).unwrap()).unwrap() }
fn case(b: &str) -> planning::Case { look(|s| lots::with_parcels(|p| planning::landmark_case(s, p, b))).unwrap() }
fn load() {
    engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz")));
    engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz")));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e9));
}
/// Let buildings of yours, bought for cash in a saved town, each made a historic landmark.
fn town(n: usize) -> Vec<String> {
    load();
    let on: Vec<(String, f64)> = look(|s| lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p); s.listings.iter()
        .filter(|l| lots::resolve_rec(p, s, &mut sn, &l.bbl).is_some_and(|r| r.bldgArea.0 > 0.0))
        .map(|l| (l.bbl.clone(), l.ask.0)).collect() }));
    let mut mine = Vec::new();
    for (b, px) in on { if mine.len() < n && act("executePurchase", json!([b, px, "cash", true, 1])).is_ok() { mine.push(b); } }
    look(|s| for b in &mine { let m = s.month; s.landmarks.get_or_insert_with(JsMap::new).set(b, m); });
    mine
}
/// The tax roll at which it could earn `k` times what the law asks: its case is as strong or as weak as the test needs.
fn at(b: &str, k: f64) { for _ in 0..40 { let c = case(b); look(|s| { let h = s.holdings.get_mut(b).unwrap(); let was = h.assessed.map_or(h.costBasis.0, |v| v.0); h.assessed = Some(JsNum((was * c.earns / c.needed / k).max(1.0))); }); } }
fn named(b: &str) -> bool { look(|s| s.landmarks.as_ref().is_some_and(|l| l.get(b).is_some())) }
/// The city sits on the case it has.
fn rule(b: &str) { look(|s| { s.month = s.landmarkCalendar.as_ref().unwrap().get(b).unwrap().voteM; planning::tick_planning(s); }); }

#[test]
fn money_helps_a_case_and_cannot_make_one() {
    let b = &town(1)[0];
    at(b, 1.0);
    let c = case(b);
    assert!((c.odds(c.against) - 0.5).abs() < 0.02, "equal spending on a building at the line is a coin's toss: {c:?}");
    let r = read(b);
    let stops: Vec<(f64, f64)> = r["stops"].as_array().unwrap().iter().map(|x| (x["spend"].as_f64().unwrap(), x["odds"].as_f64().unwrap())).collect();
    assert!(stops.windows(2).all(|w| w[1].0 > w[0].0 && w[1].1 > w[0].1), "{stops:?}");
    assert!(stops.iter().all(|&(x, p)| p == c.odds(x)));
    at(b, 3.0);
    assert!(case(b).odds(case(b).against * 1000.0) < 0.01, "a building that earns three times what the law asks was bought down: {:?}", case(b));
}

#[test]
fn a_building_its_owner_emptied_is_no_hardship() {
    let mut seen = 0;
    for b in town(14) {
        let full = case(&b);
        look(|s| { let h = s.holdings.get_mut(&b).unwrap(); h.tenants.clear(); h.occ = h.occ.map(|_| JsNum(0.0)); });
        let empty = case(&b);
        let noi = look(|s| lots::with_parcels(|p| { let r = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &b).unwrap(); let h = s.holdings.get(&b).unwrap();
            engine_rs::month::holding::operating_statement(&r, &s.econ, &engine_rs::month::holding::HoldView::of(h), s.month.0).noi }));
        assert!(noi < 0.0 && empty.earns > noi, "{b} {noi} {empty:?}");
        if full.earns > full.needed * 1.5 { seen += 1; assert!(empty.odds(empty.against) < 0.5, "{b} emptied itself into a case: {full:?} {empty:?}"); }
    }
    assert!(seen > 0);
}

#[test]
fn the_odds_shown_are_the_odds_it_rules_on() {
    let b = &town(1)[0];
    at(b, 1.05);
    let spend = 5000.0 * (case(b).against * 1.5 / 5000.0).round();
    let (had, odds) = (look(|s| s.cash.0), case(b).odds(spend));
    act("contestLandmark", json!([b, spend])).unwrap();
    assert_eq!(had - look(|s| s.cash.0), spend, "the fee is what was named");
    assert!(act("contestLandmark", json!([b, spend])).is_err(), "one case at a time");
    let start = look(|s| s.clone());
    let n = 400;
    let mut won = 0.0;
    for seed in 0..n { look(|s| { *s = start.clone(); s.seed = JsNum(9000.0 + seed as f64); }); rule(b); if !named(b) { won += 1.0; } }
    let got = won / n as f64;
    assert!((got - odds).abs() < 3.0 * (odds * (1.0 - odds) / n as f64).sqrt(), "shown {odds}, won {got}");
}

#[test]
fn the_same_case_is_refused_twice_and_a_won_one_stays_won() {
    let b = &town(1)[0];
    at(b, 1.0);
    let spend = case(b).against;
    act("contestLandmark", json!([b, spend])).unwrap();
    let start = look(|s| s.clone());
    let (mut lost, mut won) = (0, 0);
    for seed in 0..40 {
        look(|s| { *s = start.clone(); s.seed = JsNum(77.0 + seed as f64); });
        rule(b);
        if named(b) {
            lost += 1;
            let c = case(b);
            assert!(c.refused > 0.0);
            // (six months on the figures have moved a little: put the building back where it was)
            at(b, 1.0);
            assert!(case(b).odds(spend * 0.9) < 0.02 && case(b).odds(spend * 5.0) > 0.0);
            act("contestLandmark", json!([b, spend * 0.5])).unwrap();
            rule(b);
            assert!(named(b), "a weaker case won where a stronger one was refused");
        } else {
            won += 1;
            look(|s| assert!(s.landmarkCases.as_ref().unwrap().get(b).unwrap().wonM.is_some() && s.holdings.get(b).unwrap().landmarked.is_none()));
        }
    }
    assert!(lost > 5 && won > 5, "{lost} {won}");
}

#[test]
fn a_building_the_city_let_go_is_not_named_again() {
    let mine = town(1);
    // every old building in town has won its case: the city has nothing left to vote on
    let old: Vec<String> = look(|s| lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p); p.0.iter().map(|x| x.0.to_string()).filter(|b| lots::resolve_rec(p, s, &mut sn, b).is_some_and(|r| r.bldgArea.0 > 0.0)).collect() }));
    let start = look(|s| s.clone());
    let calls = |won: bool| { look(|s| { *s = start.clone(); if won { let c = s.landmarkCases.get_or_insert_with(JsMap::new); for b in &old { c.set(b, serde_json::from_value(json!({ "wonM": 1 })).unwrap()); } } });
        (0..400).filter(|m| look(|s| { s.month = JsNum(60.0 + *m as f64); s.landmarkCalendar = None; planning::tick_planning(s); s.landmarkCalendar.as_ref().is_some_and(|c| !c.0.is_empty()) })).count() };
    assert!(calls(false) > 0 && calls(true) == 0);
    let _ = mine;
}

#[test]
fn a_fee_you_cannot_pay_changes_nothing() {
    let b = &town(1)[0];
    look(|s| { s.cash = JsNum(0.0); s.loc.balance = JsNum(9e8); });
    let was = look(|s| serde_json::to_string(s).unwrap());
    for x in [json!([b, 500_000]), json!([b, 0]), json!([b]), json!(["nowhere", 500_000])] { assert!(act("contestLandmark", x).is_err()); }
    assert_eq!(was, look(|s| serde_json::to_string(s).unwrap()));
}

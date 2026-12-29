//! A BUILDING CLEARED IN ONE PRESS (owner, 2026-12-29: "it blocks you from doing a lot of things"): its loan paid off, taken
//! out of the portfolio facility, its tenants bought out, then down or converted. It costs what the same steps cost by hand,
//! to the dollar, and a press that cannot go through changes nothing.
#![cfg(feature = "typed-state")]
use engine_rs::actions;
use engine_rs::month::{lots, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;
fn inflate(data: &[u8]) -> String { let mut s = String::new(); flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap(); s }
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Result<Value, String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(head) }
}
fn text() -> String { look(|s| serde_json::to_string(s).unwrap()) }
fn purse() -> f64 { look(|s| s.cash.0 - s.loc.balance.0) }
fn leased(b: &str) -> f64 { look(|s| lots::with_parcels(|p| { let r = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), b).unwrap(); let h = s.holdings.get(b).unwrap();
    (h.tenants.iter().map(|t| t.sf.0).sum::<f64>() + lots::use_rentable_sf(&r, "multifamily") * h.occ.map_or(0.0, |v| v.0)) / lots::rentable_sf(&r).max(1.0) })) }
/// Buildings of yours, bought for cash off the market in a saved town.
fn town(n: usize) -> Vec<String> {
    engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz")));
    engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz")));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e9));
    let on: Vec<(String, f64)> = look(|s| lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p); s.listings.iter()
        .filter(|l| l.ask.0 > 2e6 && lots::resolve_rec(p, s, &mut sn, &l.bbl).is_some_and(|r| r.bldgArea.0 > 0.0) && s.landmarks.as_ref().is_none_or(|m| m.get(&l.bbl).is_none()) && s.landmarkCalendar.as_ref().is_none_or(|m| m.get(&l.bbl).is_none()))
        .map(|l| (l.bbl.clone(), l.ask.0)).collect() }));
    let mut mine = Vec::new();
    for (b, px) in on { if mine.len() < n && act("executePurchase", json!([b, px, "cash", true, 1])).is_ok() { mine.push(b); } }
    mine
}
/// The biggest loan any bank writes on it today.
fn borrow(b: &str) -> bool { ["harbor", "savings", "pelican", "conduit", "agencyFixed", "cordage"].iter().any(|p| act("refinance", json!([b, p, 0.5])).is_ok()) }

/// The steps as you would press them one after the other, then the last one.
fn by_hand(b: &str, last: (&str, Value)) -> Result<Value, String> {
    if look(|s| s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|x| x == b))) {
        if look(|s| s.facility.as_ref().unwrap().bbls.len() <= 2) { let bal = look(|s| s.facility.as_ref().unwrap().balance.0); act("repayFacility", json!([bal, true]))?; }
        else { act("releaseFromFacility", json!([b]))?; }
    }
    if look(|s| s.holdings.get(b).unwrap().loan.val().is_some()) { act("payOffLoan", json!([b]))?; }
    if leased(b) > 0.2 { act("buyOutTenants", json!([b]))?; }
    act(last.0, last.1)
}
/// One press and the steps by hand: the same game after, and the page was told what it takes.
fn same(b: &str, press: &str, last: &str, more: &[Value]) -> bool {
    let args = Value::Array([vec![json!(b)], more.to_vec()].concat());
    let start = look(|s| s.clone());
    let told = act("closingCheck", json!([press, args.to_string()])).unwrap();
    let had = purse();
    let one = act(press, args.clone()).map(|_| ());
    let (after, left) = (text(), purse());
    look(|s| *s = start);
    let hand = by_hand(b, (last, args)).map(|_| ());
    assert_eq!(one, hand, "{b}: {press}");
    let told = &told["ret"];
    if one.is_ok() {
        assert!(after == text(), "{b}: {press} left another game than the steps by hand");
        assert!((told["spent"].as_f64().unwrap() - (had - left)).abs() < 1.0, "{b}: told {}, paid {}", told["spent"], had - left);
    } else { assert_eq!(told["err"].as_str(), one.as_ref().err().map(String::as_str)); }
    one.is_ok()
}

#[test]
fn one_press_costs_what_the_steps_cost() {
    let mine = town(12);
    let (mut down, mut let_, mut owed, mut converted) = (0, 0, 0, 0);
    for (i, b) in mine.iter().enumerate() {
        let start = look(|s| s.clone());
        if i % 3 != 2 && borrow(b) { owed += 1; }
        if leased(b) > 0.2 { let_ += 1; }
        let lent = look(|s| s.clone());
        if same(b, "clearAndDemolish", "demolish", &[]) { down += 1; }
        look(|s| *s = lent);
        if same(b, "clearAndConvert", "startAdaptiveReuse", &[json!("multifamily")]) { converted += 1; }
        look(|s| *s = start);
    }
    println!("{} buildings: {owed} with a loan, {let_} let, {down} down, {converted} converted", mine.len());
    assert!(down == mine.len() && let_ > 3 && owed > 3 && converted > 0);
}

#[test]
fn a_pledged_building_is_released_and_the_last_two_repay_the_facility() {
    let mine = town(14);
    let open = |n: usize| ["savings", "harbor", "pelican", "commercial", "insurance"].iter().any(|p| act("openFacility", json!([mine[..n], p, 0.5])).is_ok());
    for n in [3, 2] {
        let start = look(|s| s.clone());
        let took = (n..=mine.len()).find(|&k| open(k)).expect("no bank lends on them together");
        while look(|s| s.facility.as_ref().unwrap().bbls.len()) > n { let b = look(|s| s.facility.as_ref().unwrap().bbls.last().unwrap().clone()); act("releaseFromFacility", json!([b])).unwrap(); }
        assert!(same(&mine[0], "clearAndDemolish", "demolish", &[]), "{took} pledged, {n} left");
        assert_eq!(look(|s| s.facility.is_some()), n > 2);
        look(|s| *s = start);
    }
}

#[test]
fn a_press_that_cannot_go_through_changes_nothing() {
    let mine = town(12);
    let b = mine.iter().find(|b| leased(b) > 0.2 && borrow(b)).expect("a let building with a loan");
    // the loan can be paid off and the rest cannot
    look(|s| { let due = s.holdings.get(b).unwrap().loan.val().unwrap().balance.0; s.cash = JsNum(due * 1.03); s.loc.limit = JsNum(0.0); });
    let before = text();
    for (press, more) in [("clearAndDemolish", vec![]), ("clearAndConvert", vec![json!("multifamily")])] {
        let e = act(press, Value::Array([vec![json!(b)], more].concat())).unwrap_err();
        println!("{press}: {e}");
        assert!(before == text(), "{press}: refused, and the game moved");
    }
    // a landmark stays, whatever you pay
    look(|s| { s.cash = JsNum(2e9); let m = s.month.0; s.landmarks.get_or_insert_with(engine_rs::state::JsMap::new).set(b, JsNum(m)); });
    let e = act("clearAndDemolish", json!([b])).unwrap_err();
    assert!(e.contains("landmark"), "{e}");
}

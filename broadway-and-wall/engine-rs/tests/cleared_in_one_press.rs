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
    let told: Value = serde_json::from_str(engine_rs::iface_call("closingCheck", &json!([press, args.to_string()]).to_string(), true).split_once('\u{1}').unwrap().1).unwrap();
    let had = purse();
    let one = act(press, args.clone()).map(|_| ());
    let (after, left) = (text(), purse());
    look(|s| *s = start);
    let hand = by_hand(b, (last, args)).map(|_| ());
    assert_eq!(one, hand, "{b}: {press}");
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

fn read(name: &str, args: Value) -> Value { serde_json::from_str(engine_rs::iface_call(name, &args.to_string(), true).split_once('\u{1}').unwrap().1).unwrap() }

#[test]
fn a_new_building_starts_in_the_press_that_takes_the_old_one_down() {
    let mut up = 0;
    for b in town(12) {
        let start = look(|s| s.clone());
        borrow(&b);
        let args = json!([b, "office", 2, 0.6, "gmp"]);
        let lent = look(|s| s.clone());
        let told = read("closingCheck", json!(["clearAndBuild", args.to_string()]));
        let had = purse();
        let one = act("clearAndBuild", args.clone()).map(|_| ());
        let (after, left) = (text(), purse());
        look(|s| *s = lent);
        let hand = act("clearAndDemolish", json!([b])).and_then(|_| act("startDevelopment", args)).map(|_| ());
        assert_eq!(one, hand, "{b}");
        if one.is_ok() { up += 1; assert!(after == text(), "{b}: another game than by hand"); assert!((told["spent"].as_f64().unwrap() - had + left).abs() < 1.0); assert!(look(|s| s.developments.get(&b).is_some())); }
        look(|s| *s = start);
    }
    assert!(up > 3, "{up} started");
}

#[test]
fn two_lots_with_buildings_join_in_one_press() {
    town(0);
    let adj: Value = serde_json::from_str(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).unwrap();
    let mut joined = 0;
    for (a, ns) in adj.as_object().unwrap() {
        if joined == 4 { break; }
        let start = look(|s| s.clone());
        let built = |b: &str| look(|s| lots::with_parcels(|p| lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), b)).is_some_and(|r| r.bldgArea.0 > 0.0));
        let Some(n) = ns.as_array().unwrap().iter().filter_map(Value::as_str).find(|n| built(n)) else { continue };
        if !built(a) || act("executePurchase", json!([a, 3e6, "cash", true, 1])).is_err() || act("executePurchase", json!([n, 3e6, "cash", true, 1])).is_err() { look(|s| *s = start); continue; }
        borrow(a);
        let args = json!([[a, n], { "payoff": true, "clear": true }]);
        assert!(act("assembleLots", json!([[a, n], { "payoff": true }])).unwrap_err().contains("still has a building"));
        let own = look(|s| s.clone());
        let told = read("closingCheck", json!(["assembleLots", args.to_string()]));
        let had = purse();
        if act("assembleLots", args).is_err() { look(|s| *s = start); continue; }
        let (after, left) = (text(), purse());
        look(|s| *s = own);
        for b in [a.as_str(), n] { act("clearAndDemolish", json!([b])).unwrap(); }
        act("assembleLots", json!([[a, n], { "payoff": true }])).unwrap();
        assert!(after == text(), "{a} and {n}: another game than by hand");
        assert!((told["spent"].as_f64().unwrap() - had + left).abs() < 1.0, "{told}");
        joined += 1;
        look(|s| *s = start);
    }
    assert!(joined >= 2, "{joined} pairs joined");
}

#[test]
fn an_offer_on_the_land_repays_its_loan_and_takes_the_other_offers_place() {
    // a lot a ground tenant would sign for
    let b = town(14).into_iter().find(|b| act("clearAndDemolish", json!([b])).is_ok() && read("groundLeaseQuote", json!([b, 75, "fixed"]))["rentYr"].as_f64().is_some_and(|r| r > 0.0)).expect("no lot a ground tenant wants");
    act("proposeBuildToSuit", json!([b, "office", 2, 0.6, 15])).unwrap();
    // a land loan on it
    look(|s| { let m = s.month.0; s.holdings.get_mut(&b).unwrap().loan = serde_json::from_value(json!({ "product": "land", "principal": 500000, "balance": 500000, "ratePct": 8, "margin": 0, "spread": 2,
        "ioUntilM": m + 36.0, "amortYears": 0, "maturityM": m + 36.0, "monthlyPmt": 3333, "minDSCR": 0, "maxLTV": 0.65, "sweep": false, "cleanQs": 0, "originM": m, "origValue": 1000000 })).unwrap(); });
    let (was, had) = (text(), purse());
    assert!(act("offerGroundLease", json!([b, 10, "fixed"])).is_err() && was == text(), "a term nobody signs, and the loan was repaid for it");
    act("offerGroundLease", json!([b, 75, "fixed"])).unwrap();
    look(|s| { let h = s.holdings.get(&b).unwrap(); assert!(h.loan.val().is_none() && h.btsOffer.is_none() && h.groundOffer.is_some()); });
    assert!(had - purse() >= 500000.0);
    act("proposeBuildToSuit", json!([b, "office", 2, 0.6, 15])).unwrap();
    look(|s| { let h = s.holdings.get(&b).unwrap(); assert!(h.btsOffer.is_some() && h.groundOffer.is_none()); });
}

#[test]
fn land_sold_for_less_than_its_loan_takes_the_rest_from_you() {
    let mut paid = 0;
    for b in town(14) {
        let start = look(|s| s.clone());
        if borrow(&b) {
            let q = read("leaseholdQuote", json!([b]));
            let net = q["toOwner"].as_f64().unwrap();
            if net < 0.0 && q["ok"] == true {
                let had = purse();
                act("sellLandLeaseBack", json!([b])).unwrap();
                assert!((purse() - had - net).abs() < 2.0, "{b}: said {net}, moved {}", purse() - had);
                assert!(look(|s| s.holdings.get(&b).unwrap().loan.val().is_none()));
                paid += 1;
                // and with no money for it, nothing happens
                look(|s| { *s = start.clone(); });
                borrow(&b);
                look(|s| { s.cash = JsNum(0.0); s.loc.balance = JsNum(9e8); });
                let was = text();
                assert!(act("sellLandLeaseBack", json!([b])).is_err() && was == text());
            }
        }
        look(|s| *s = start);
    }
    assert!(paid > 0, "no land here sells for less than its loan");
}

#[test]
fn a_press_that_cannot_go_through_changes_nothing() {
    let mine = town(12);
    let b = mine.iter().find(|b| leased(b) > 0.2 && borrow(b)).expect("a let building with a loan");
    // the loan can be paid off and the rest cannot: the line is drawn far past anything it lends
    look(|s| { let due = s.holdings.get(b).unwrap().loan.val().unwrap().balance.0; s.cash = JsNum(due * 1.03); s.loc.balance = JsNum(9e8); });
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

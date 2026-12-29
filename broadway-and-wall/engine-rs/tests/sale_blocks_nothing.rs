//! A BUILDING THAT IS FOR SALE CAN STILL BE BUILT ON, JOINED, CLEARED AND BORROWED ON (owner, 2026-12-29). What changes the
//! property takes it off the market by itself, and only if it goes through; what changes the money leaves it for sale; and
//! a signed contract with a buyer stops them all.
#![cfg(feature = "typed-state")]
use engine_rs::actions;
use engine_rs::month::with_held;
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;
fn inflate(data: &[u8]) -> String { let mut s = String::new(); flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap(); s }
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Result<String, String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(head["msg"].as_str().unwrap_or("").to_string()) }
}
fn buy(bbl: &str, price: f64) { act("executePurchase", json!([bbl, price, "cash", true, 1])).unwrap_or_else(|e| panic!("{bbl}: {e}")); }
const OFFICE: &str = "1002590002";
const SHOP: &str = "1001910011";
const LOTS: [&str; 3] = ["1000010001", "1000010002", "1000030001"]; // the first two touch
/// The saved town in its tenth year, three lots and two leased buildings yours.
fn town() {
    engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz")));
    engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz")));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| s.cash = JsNum(1e8));
    for b in LOTS { buy(b, 50_000.0); }
    buy(OFFICE, 2_876_000.0);
    buy(SHOP, 5_326_000.0);
}
/// For sale with two bids on it; under contract to the first bidder where `signed`; an offer nobody asked for where `unasked`.
fn for_sale(bbl: &str, kind: &str) {
    look(|s| {
        let m = s.month.0;
        let who: Vec<(String, String)> = s.rivals.iter().filter(|r| r.failedM.is_none()).take(2).map(|r| (r.id.clone(), r.name.clone())).collect();
        let offer = json!({ "price": 9e5, "expiresM": m + 2.0, "from": who[0].1, "firmId": who[0].0 });
        let bid = |k: usize| json!({ "name": who[k].1, "firmId": who[k].0, "price": 9e5 - k as f64, "credibility": 0.9, "note": "", "atM": m, "expiresM": m + 2.0 });
        let v = match kind {
            "bids" => json!({ "ask": 1e6, "listedM": m, "mode": "marketed", "round": 0, "bids": [bid(0), bid(1)] }),
            "signed" => { let mut o = offer; o["contract"] = json!(true); json!({ "ask": 1e6, "listedM": m, "mode": "marketed", "offer": o }) }
            _ => json!({ "ask": 9e5, "listedM": m, "unsolicited": true, "offer": offer }),
        };
        s.holdings.get_mut(bbl).unwrap().sale = Some(serde_json::from_value(v).unwrap());
    });
}
fn emptied(bbl: &str) { look(|s| { let h = s.holdings.get_mut(bbl).unwrap(); h.tenants.clear(); h.occ = None; h.condition = serde_json::from_value(json!("worn")).unwrap(); }); }
fn sale(bbl: &str) -> Value { look(|s| serde_json::to_value(&s.holdings.get(bbl).unwrap().sale).unwrap()) }
/// What changes the property: the action, what it is asked with, and the buildings it takes off the market.
fn changes() -> Vec<(&'static str, Value, Vec<&'static str>)> {
    vec![
        ("startDevelopment", json!([LOTS[0], "multifamily", 3, 0.6, "gmp"]), vec![LOTS[0]]),
        ("assembleLots", json!([[LOTS[0], LOTS[1]], {}]), vec![LOTS[0], LOTS[1]]),
        ("offerGroundLease", json!([LOTS[0], 99, "fixed"]), vec![LOTS[0]]),
        ("proposeBuildToSuit", json!([LOTS[0], "office", 3, 0.6]), vec![LOTS[0]]),
        ("demolish", json!([OFFICE]), vec![OFFICE]),
        ("startRenovation", json!([OFFICE]), vec![OFFICE]),
        ("startAdaptiveReuse", json!([OFFICE, "multifamily"]), vec![OFFICE]),
        ("sellLandLeaseBack", json!([SHOP]), vec![SHOP]),
    ]
}

#[cfg_attr(test, test)]
fn what_changes_the_property_takes_it_off_the_market() {
    town();
    emptied(OFFICE);
    let was = look(|s| s.clone());
    let mut ran = 0;
    for (what, args, on) in changes() {
        look(|s| *s = was.clone());
        let plain = act(what, args.clone());
        for kind in ["bids", "unasked", "signed"] {
            look(|s| *s = was.clone());
            for b in &on { for_sale(b, kind); }
            let before: Vec<Value> = on.iter().map(|b| sale(b)).collect();
            let r = act(what, args.clone());
            if kind == "signed" {
                assert!(r.as_ref().is_err_and(|e| e.contains("Under contract to")), "{what} went ahead on a signed sale: {r:?}");
            } else { assert_eq!(r, plain, "{what}, {kind}: not as on a building that is not for sale"); }
            if r.is_ok() {
                ran += 1;
                for b in &on { assert!(sale(b).is_null(), "{what}, {kind}: {b} is still for sale"); }
                let m = look(|s| s.month);
                assert!(look(|s| s.news.iter().any(|n| n.q == m && (n.text.contains("2 bids are lost") || n.text.contains("Offer turned down")))), "{what}: nothing said so");
            } else { assert_eq!(before, on.iter().map(|b| sale(b)).collect::<Vec<_>>(), "{what}, {kind}: refused, and the listing changed"); }
        }
    }
    println!("{ran} went ahead");
    assert!(ran >= 14, "only {ran} of 16 went ahead");
}

#[cfg_attr(test, test)]
fn a_refused_action_leaves_the_listing_and_its_bids() {
    town();
    emptied(OFFICE);
    look(|s| { s.cash = JsNum(0.0); s.loc.balance = JsNum(1e9); });
    let was = look(|s| s.clone());
    let mut refused = 0;
    for (what, args, on) in changes() {
        look(|s| *s = was.clone());
        for b in &on { for_sale(b, "bids"); }
        let before: Vec<Value> = on.iter().map(|b| sale(b)).collect();
        if act(what, args).is_err() { refused += 1; assert_eq!(before, on.iter().map(|b| sale(b)).collect::<Vec<_>>(), "{what}"); }
    }
    assert!(refused >= 3, "{refused} refused with no money");
}

#[cfg_attr(test, test)]
fn what_changes_the_money_leaves_it_for_sale() {
    town();
    for b in [OFFICE, SHOP] { for_sale(b, "bids"); }
    let before = (sale(OFFICE), sale(SHOP));
    let offered = actions::call_held("pledgeable", "[]", true).unwrap();
    assert!(offered.contains(SHOP) && offered.contains(OFFICE), "a building for sale is not on the list to pledge");
    // (what a lender says no to is its own affair: the listing is not why)
    for pool in ["savings", "commercial", "insurance"] {
        let r = act("openFacility", json!([[SHOP, OFFICE], pool, 0.5]));
        assert!(!r.as_ref().is_err_and(|e| e.contains("sale") || e.contains("isting")), "{r:?}");
    }
    assert_eq!(before, (sale(OFFICE), sale(SHOP)));
    for_sale(SHOP, "signed");
    assert!(act("openFacility", json!([[SHOP, OFFICE], "savings", 0.5])).is_err_and(|e| e.contains("Under contract to")));
    assert!(!actions::call_held("pledgeable", "[]", true).unwrap().contains(&format!("\"bbl\":\"{SHOP}\"")));
}

#[cfg_attr(test, test)]
fn a_building_leaves_its_package() {
    town();
    let pack = |bbls: &[&str], unasked: bool| look(|s| {
        let m = s.month.0;
        let r = s.rivals.iter().find(|r| r.failedM.is_none()).unwrap();
        s.portfolioSale = Some(serde_json::from_value(json!({ "bbls": bbls, "ask": 900_000, "listedM": m, "sumOfParts": 1e9, "unsolicited": if unasked { json!(true) } else { Value::Null },
            "bids": [{ "name": r.name, "price": 800_000, "expiresM": m + 3.0, "firmId": r.id, "limit": 1.1 }] }).as_object().map(|o| Value::Object(o.iter().filter(|x| !x.1.is_null()).map(|(k, v)| (k.clone(), v.clone())).collect())).unwrap()).unwrap());
    });
    let was = look(|s| s.clone());
    let build = || act("startDevelopment", json!([LOTS[0], "multifamily", 3, 0.6, "gmp"])).unwrap();
    pack(&[LOTS[0], LOTS[1], LOTS[2]], false);
    build();
    look(|s| { let ps = s.portfolioSale.as_ref().expect("two lots are still a package"); assert!(ps.bbls == [LOTS[1], LOTS[2]] && ps.bids.is_empty() && ps.ask.0 < 900_000.0, "{:?}", ps.ask); });
    look(|s| *s = was.clone());
    pack(&[LOTS[0], LOTS[1]], false);
    build();
    look(|s| assert!(s.portfolioSale.is_none(), "a package of one"));
    look(|s| *s = was.clone());
    pack(&[LOTS[0], LOTS[1], LOTS[2]], true);
    build();
    look(|s| assert!(s.portfolioSale.is_none(), "a bid for a package that is not there any more"));
    look(|s| assert!(s.news.iter().any(|n| n.text.starts_with("You turned down ") && n.text.ends_with(" for 3 buildings.")), "and it says so"));
    // a package of your own: the bid nobody asked for gives way, a refusal leaves it, and a package you listed stands
    look(|s| *s = was.clone());
    pack(&[LOTS[0], LOTS[1], LOTS[2]], true);
    assert!(act("listPortfolio", json!([[LOTS[0]], 900_000])).is_err());
    look(|s| assert!(s.portfolioSale.as_ref().is_some_and(|ps| ps.unsolicited == Some(true)), "a refusal turned the bid down"));
    let own = act("listPortfolio", json!([[LOTS[0], LOTS[1]], 900_000]));
    look(|s| match &own { Ok(_) => assert!(s.portfolioSale.as_ref().is_some_and(|ps| ps.unsolicited.is_none() && ps.bbls.len() == 2)), Err(e) => assert!(!e.contains("open bid"), "{e}") });
    look(|s| *s = was.clone());
    pack(&[LOTS[0], LOTS[1]], false);
    assert!(act("listPortfolio", json!([[LOTS[1], LOTS[2]], 900_000])).unwrap_err().contains("One at a time"));
    // refused: the package stands as it was
    look(|s| { *s = was.clone(); s.cash = JsNum(0.0); });
    pack(&[LOTS[0], LOTS[1], LOTS[2]], false);
    look(|s| s.landmarks.get_or_insert_with(Default::default).set(LOTS[0], serde_json::from_value(json!(1)).unwrap()));
    assert!(act("startDevelopment", json!([LOTS[0], "multifamily", 3, 0.6, "gmp"])).is_err());
    look(|s| assert!(s.portfolioSale.as_ref().is_some_and(|ps| ps.bbls.len() == 3 && ps.bids.len() == 1)));
}

#[cfg(not(test))]
fn main() { what_changes_the_property_takes_it_off_the_market(); a_refused_action_leaves_the_listing_and_its_bids(); what_changes_the_money_leaves_it_for_sale(); a_building_leaves_its_package(); }

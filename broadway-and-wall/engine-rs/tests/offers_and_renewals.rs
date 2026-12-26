//! WHAT AN OFFER, A CALL AND A RENEWAL ARE WORTH (FINDINGS_TWENTY_YEARS.md 5, 6 and 11): an offer you can still see is one you
//! can take, a broker's first look goes to one of its clients and not always to you, and a landlord whose building is full
//! asks what others are signing for.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{lots, sales, tenantmkt as tm, with_held};
use engine_rs::state::types::{GameState, LandlordAsk};
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn month() {
    let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null());
}
fn act(name: &str, args: Value) -> Result<(), String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(()) }
}
fn town(state: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
    look(|s| s.cash = JsNum(2e8));
}
const YEAR_1: &[u8] = include_bytes!("../regress/conserve-550991-m012.state.json.gz");
const YEAR_10: &[u8] = include_bytes!("../regress/conserve-550991-m120.state.json.gz");
fn buy_all() -> Vec<String> {
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    list.into_iter().filter(|(b, px)| act("executePurchase", json!([b, px, "cash", true, 1])).is_ok()).map(|x| x.0).collect()
}

#[cfg_attr(test, test)]
fn an_offer_you_can_see_is_one_you_can_take() {
    town(YEAR_10);
    let mine = buy_all();
    for b in &mine { let ask = look(|s| s.holdings.get(b).unwrap().costBasis.0.round()); let _ = act("listForSale", json!([b, ask, "quiet"])); }
    let (mut stood, mut contracts) = (0, 0);
    for k in 0..6 {
        month();
        // the strongest buyer of all loses its money, with an offer of its out: it is gone by the end of the month
        if k == 2 { look(|s| for b in &mine {
            let Some(id) = s.holdings.get(b).and_then(|h| h.sale.as_ref()).and_then(|x| x.offer.as_ref()).and_then(|o| o.firmId.clone()) else { continue };
            for r in s.rivals.iter_mut().filter(|r| r.id == id) { r.cash = JsNum(0.0); r.stressMs = Some(JsNum(3.0)); }
            lots::with_parcels(|p| sales::withdraw_offers(s, p));
            assert!(s.holdings.get(b).unwrap().sale.as_ref().unwrap().offer.is_none(), "an offer stands from a buyer that is behind on its own debts");
            assert!(s.news[0].text.starts_with("Offer withdrawn"), "{}", s.news[0].text);
            break;
        }); }
        let offers: Vec<(String, f64)> = look(|s| mine.iter().filter_map(|b| s.holdings.get(b)?.sale.as_ref()?.offer.as_ref().map(|o| (b.clone(), o.price.0))).collect());
        for (b, px) in offers {
            stood += 1;
            // taken on a copy: each is offered the same town
            let before = look(|s| s.clone());
            if let Err(e) = act("acceptSaleOffer", json!([b])) { panic!("{b} at {px}: {e}"); }
            look(|s| *s = before);
        }
        contracts += 1;
    }
    println!("{stood} offers taken over {contracts} months");
    assert!(stood >= 20);
}

#[cfg_attr(test, test)]
fn a_first_look_goes_to_one_of_a_brokers_clients() {
    let mut rung = 0;
    for state in [YEAR_1, YEAR_10] {
        town(state);
        look(|s| { let m = s.month; let shop = |n: &str| json!({ "name": n, "fees": 4, "lastFeeM": m, "ignores": 0 });
            s.brokersOff = None; s.brokerRel = Some(serde_json::from_value(json!({ "b0": shop("A"), "b1": shop("B"), "b2": shop("C") })).unwrap()); });
        for _ in 0..24 {
            month();
            rung += look(|s| { let m = s.month; s.news.iter().filter(|n| n.q == m && n.text.contains("called you first")).count() });
        }
    }
    println!("rung {rung} times in 48 months");
    // (88 before; in five fresh towns 544 became 120)
    assert!((5..=50).contains(&rung), "rung {rung} times in four years");
}

#[cfg_attr(test, test)]
fn a_full_office_building_asks_what_others_sign_for() {
    town(YEAR_10);
    look(|s| {
        let e = &s.econ;
        let (mkt, m) = (30.0, s.month.0);
        let review = |k: f64| tm::Review { m: k, months_to_let: 24.0, dark_m: None, stressed: false, infl12: 0.025, hold_face: false, going: 1.0, cap: 1.5 };
        let comps = tm::comps_face(e, mkt, "office");
        for start in [1.5, 1.0, 0.7] {
            let mut l = LandlordAsk { a: JsNum(comps * start), c: JsNum(0.1), t: JsNum(12.0), m: JsNum(m) };
            for k in 1..=48 { tm::review_ask(&mut l, e, "office", mkt, &review(m + k as f64)); }
            assert!((l.a.0 / comps - 1.0).abs() < 0.06, "opened at {start} of what others sign for, it asks {:.2} of it four years on", l.a.0 / comps);
        }
    });
}

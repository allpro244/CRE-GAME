//! BUYING FROM AN OWNER: the price it asked is taken unless a firm has offered as much, and then the firm is named; the loans
//! quoted the day a price is agreed are still there a month later; and what an owner showed you stays known once it ends the talks.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{buy, lots, quote, tables, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::{JsMap, JsNum};
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Result<String, String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(head["msg"].as_str().unwrap_or("").to_string()) }
}
fn town(save: &[u8], cash: f64) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(save)), "");
    look(|s| s.cash = JsNum(cash));
}
const OPENING: &[u8] = include_bytes!("../regress/conserve-550991-m000.state.json.gz");
const YEARS: [&[u8]; 2] = [include_bytes!("../regress/conserve-550991-m060.state.json.gz"), include_bytes!("../regress/conserve-550991-m120.state.json.gz")];
fn agreed(b: &str) -> bool { look(|s| s.talks.as_ref().and_then(|t| t.get(b)).is_some_and(|t| t.agreed == Some(true))) }

#[test]
fn the_asking_price_is_taken_or_the_firm_over_it_is_named() {
    let (mut taken, mut named) = (0, 0);
    for y in YEARS {
        town(y, 2e8);
        for (b, ask) in look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect::<Vec<_>>()) {
            if agreed(&b) { continue; }
            let Ok(said) = act("negotiate", json!([b, ask, false])) else { continue };
            if agreed(&b) { taken += 1; look(|s| s.talks = None); continue; }
            assert!(said.contains(" has offered $"), "{b}: offered its ask of {ask}, and \"{said}\"");
            named += 1;
        }
        // an ask rounded down under its owner's lowest price
        for (b, ask) in look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect::<Vec<_>>()) {
            look(|s| { s.negs = None; s.talks = None; s.listings.iter_mut().find(|l| l.bbl == b).unwrap().reserve = Some(JsNum(ask * 1.01)); });
            if act("negotiate", json!([b, ask, false])).is_ok() { assert!(agreed(&b), "{b}: asked {ask}, with nobody else in"); taken += 1; }
        }
    }
    assert!(taken >= 20 && named >= 1, "{taken} taken, {named} named");
}

/// The best loan on a building at a price, as a share of it.
fn best(b: &str, px: f64) -> f64 {
    look(|s| lots::with_parcels(|p| quote::products().filter(|pr| !pr.mezz).map(|pr| buy::buy_quote(&mut s.clone(), p, b, px, pr.id, 1.0).principal).fold(0.0, f64::max))) / px
}
#[test]
fn a_loan_quoted_when_the_price_is_agreed_is_there_a_month_later() {
    town(OPENING, 3e6);
    let start = look(|s| s.clone());
    let mut seen = 0;
    for (b, ask) in look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect::<Vec<_>>()) {
        look(|s| *s = start.clone());
        if seen >= 8 || !(1.5e6..2e7).contains(&ask) || best(&b, ask) < 0.5 { continue; }
        if act("negotiate", json!([b, ask, false])).is_err() || !agreed(&b) { continue; }
        // a loan a national lender writes, for a town with no such lender for it has nobody to ask
        let was = look(|s| s.talks.as_ref().unwrap().get(&b).unwrap().loans.clone().unwrap().iter()
            .filter(|l| quote::product_by_id(&l.product).is_some_and(|p| tables::get(tables::LENDER_PARENT, p.lender).is_some())).fold(0.0, |a, l| f64::max(a, l.principal.0))) / ask;
        if was < 0.5 { continue; }
        let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(!run.starts_with("error"), "{run}");
        let now = best(&b, ask);
        // (rates and the appraisal still move in a month)
        assert!(now > was * 0.8, "{b}: {was:.2} of the price when it was agreed, {now:.2} a month later");
        seen += 1;
    }
    assert!(seen >= 3, "only {seen}");
}

#[test]
fn what_an_owner_showed_stays_known() {
    let mut seen = 0;
    for y in YEARS {
        town(y, 2e8);
        for b in lots::with_parcels(|p| p.keys().map(str::to_string).collect::<Vec<_>>()) {
            if seen >= 20 { break; }
            if act("approachOwner", json!([b])).is_err() { continue; }
            let Some((ask, roll)) = look(|s| s.approaches.get(&b).filter(|a| !a.refused && a.roll.is_some()).map(|a| (a.ask.or(a.reserve).map_or(0.0, |v| v.0), a.roll.clone()))) else { continue };
            // offers no owner answers
            for _ in 0..3 { let _ = act("submitBlindBid", json!([b, (ask * 0.2).round()])); }
            let _ = act("buyOffMarket", json!([b, "cash", 1, (ask * 0.2).round()]));
            let month = look(|s| s.month);
            let Some(a) = look(|s| s.approaches.get(&b).filter(|a| a.refused).cloned()) else { continue };
            assert_eq!((a.endM, a.lastBid), (Some(month), Some(JsNum((ask * 0.2).round()))), "{b}");
            let said = engine_rs::iface_call("disclosureFor", &json!([b]).to_string(), true);
            let page: Value = serde_json::from_str(said.split_once('\u{1}').unwrap().1).unwrap();
            assert_eq!(page["roll"], json!(roll), "{b}: its books, forgotten");
            assert!(look(|s| engine_rs::month::holding::disclosure_for(s, &b).is_none()), "{b}: the street reads the papers you were shown");
            seen += 1;
        }
        look(|s| s.approaches = JsMap::new());
    }
    assert!(seen >= 8, "only {seen}");
}

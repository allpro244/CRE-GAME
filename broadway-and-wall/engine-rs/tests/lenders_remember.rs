//! ONE LENDER, ONE ANSWER (the playtest of 24): the portfolio facility turns away the borrower its lenders turn away
//! one building at a time; a lender you cost money does not lend to you while that is on your record; a building given up
//! for its debt is taxed as the sale it is; a mezzanine loan stops at the price paid; and a refinanced loan is tested on the
//! appraisal it was lent on.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{heldviews, with_held};
use engine_rs::state::{types::GameState, JsNum};
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn ask(name: &str, a: Value) -> Value {
    let t = actions::call_held(name, &a.to_string(), true).unwrap();
    serde_json::from_str(t.split('\u{1}').nth(1).unwrap()).unwrap()
}
fn act(name: &str, a: Value) -> Result<(), String> {
    let t = actions::act_held(name, &a.to_string()).unwrap();
    let h: Value = serde_json::from_str(t.split('\u{1}').next().unwrap()).unwrap();
    h["err"].as_str().map_or(Ok(()), |e| Err(e.to_string()))
}
fn back(s: &GameState) { look(|x| *x = s.clone()); heldviews::new_hold(); actions::drop_copy(); }
fn f(v: &Value, k: &str) -> f64 { v[k].as_f64().unwrap_or(0.0) }
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
}

/// Up to `n` of the town's listed buildings bought at the asking price less `off`, on `desk`'s loan.
fn buy(n: usize, off: f64, desk: &str) -> Vec<String> {
    look(|s| { s.cash = JsNum(9e7); s.sponsor.events.clear(); s.facility = None; });
    heldviews::new_hold(); actions::drop_copy();
    let l: Vec<(String, f64)> = look(|s| s.listings.iter().filter(|l| l.roll.as_ref().is_some_and(|r| !r.is_empty())).map(|l| (l.bbl.clone(), l.ask.0)).collect());
    let mut got = Vec::new();
    for (b, px) in l {
        if got.len() == n { break; }
        if desk != "cash" && !(f(&ask("buyQuote", json!([b, px * (1.0 - off), desk, 1])), "principal") > 0.0) { continue; }
        if act("executePurchase", json!([b, (px * (1.0 - off)).round(), desk, true, 1])).is_ok() { got.push(b); }
    }
    assert!(!got.is_empty(), "nothing bought on {desk}");
    got
}
fn held(b: &str) -> f64 { ask("lenderValue", json!([b])).as_f64().unwrap() }
fn touch() { heldviews::new_hold(); actions::drop_copy(); }
fn mark(m: f64, lost: Option<Value>) -> Value {
    let mut v = json!({ "m": m, "kind": "forced", "address": "1 Test St", "amount": 0 });
    if let Some(l) = lost { v["lost"] = l; }
    v
}

#[cfg_attr(test, test)]
fn the_facility_reads_the_same_record() {
    town();
    let pool = buy(5, 0.0, "cash");
    let before: Vec<Value> = ask("facilityQuotes", json!([pool])).as_array().unwrap().iter().filter(|x| x["available"].as_bool() == Some(true)).map(|x| x["productId"].clone()).collect();
    assert!(!before.is_empty(), "no lender quotes the pool with a clean record");
    // three buildings given back
    look(|s| for _ in 0..3 { let e = mark(s.month.0, None); s.sponsor.events.push(serde_json::from_value(e).unwrap()); });
    touch();
    let q = ask("facilityQuotes", json!([pool]));
    for x in q.as_array().unwrap() {
        let id = x["productId"].as_str().unwrap();
        if id == "cordage" { continue; }
        assert!(x["available"].as_bool() != Some(true), "{id} declines one building and lends on five");
        // (one that lends on none of these kinds of building says that)
        assert!(!before.contains(&x["productId"]) || x["why"].as_str().unwrap().contains("credit record"), "{id}: {}", x["why"]);
        assert!(act("openFacility", json!([pool, id, 1])).is_err(), "{id} signed it");
    }
}

#[cfg_attr(test, test)]
fn a_lender_you_cost_money_does_not_lend_to_you() {
    town();
    let own = buy(1, 0.0, "cash");
    let quotes = |b: &str| -> Vec<(String, bool, String)> { ask("refiQuotes", json!([b]))["quotes"].as_array().unwrap().iter()
        .map(|x| (x["id"].as_str().unwrap().to_string(), x["available"].as_bool() == Some(true), x["why"].as_str().unwrap_or("").to_string())).collect() };
    assert!(quotes(&own[0]).iter().any(|x| x.0 == "cordage" && x.1), "Cordage does not quote a clean record");
    look(|s| { let e = mark(s.month.0, Some(json!({ "Cordage Debt Partners": 500_000 }))); s.sponsor.events.push(serde_json::from_value(e).unwrap()) });
    touch();
    let q = quotes(&own[0]);
    let c = q.iter().find(|x| x.0 == "cordage").unwrap();
    assert!(!c.1 && c.2.contains("lost"), "Cordage lost $500K and quotes again: {}", c.2);
    assert!(q.iter().any(|x| x.1), "and one mark closes everyone else's door");
    look(|s| s.month = JsNum(s.month.0 + 120.0));
    touch();
    assert!(quotes(&own[0]).iter().any(|x| x.0 == "cordage" && x.1), "off the record, it still remembers");
}

#[cfg_attr(test, test)]
fn giving_a_building_back_is_taxed_as_a_sale_for_its_debt() {
    town();
    let b = buy(1, 0.0, "harbor")[0].clone();
    look(|s| {
        s.cash = JsNum(1e6);
        let m = s.month;
        let h = s.holdings.get_mut(&b).unwrap();
        let l = h.loan.val_mut().unwrap();
        (l.balance, l.principal, l.recourse) = (JsNum(3e6), JsNum(3e6), Some(false));
        (h.costBasis, h.deprTaken) = (JsNum(2e6), Some(JsNum(5e5)));
        h.tenants.clear();
        (h.yrApprV, h.yrApprY) = (Some(JsNum(2.5e6)), Some(JsNum((m.0 / 12.0).floor())));
        let who = "First Harbor Bank";
        s.workouts.get_or_insert_with(engine_rs::state::JsMap::new).set(&b, serde_json::from_value(json!({ "bbl": b, "lender": who, "startM": m, "stage": "notice", "cause": "arrears",
            "cure": 50_000, "decideM": m.0 + 6.0, "asks": 0, "missedMs": 3 })).unwrap());
    });
    touch();
    // $3M cleared on a building that cost $1.5M after depreciation: $500K at 25%, $1M at 20%
    let (cash, paid) = look(|s| (s.cash.0, s.taxesPaid.0));
    act("deedInLieu", json!([b])).unwrap();
    let (c1, p1) = look(|s| (s.cash.0, s.taxesPaid.0));
    assert_eq!(p1 - paid, 325_000.0);
    assert_eq!(cash - c1, 325_000.0);
    assert_eq!(look(|s| s.sponsor.events.last().unwrap().lost.as_ref().unwrap().get("First Harbor Bank").unwrap().0), 500_000.0 + look(|s| 2.5e6 - engine_rs::month::sale::auction_net(2.5e6, s)));
}

#[cfg_attr(test, test)]
fn a_mezzanine_loan_stops_at_the_price_paid() {
    town();
    // bought a fifth under the asking price
    let mut n = 0;
    for b in buy(12, 0.2, "harbor") {
        let q = ask("mezzQuote", json!([b]));
        if q["available"].as_bool() != Some(true) { continue; }
        n += 1;
        let (cost, senior) = look(|s| { let h = s.holdings.get(&b).unwrap(); (h.costBasis.0, h.loan.val().unwrap().balance.0) });
        let debt = senior + f(&q, "principal");
        assert!(debt <= 0.95 * cost, "{b}: {debt} of debt on a building that cost {cost}");
        act("placeMezz", json!([b])).unwrap();
        // the page's figure after signing (Debt.tsx): both loans over the first lender's appraisal
        let shown = debt / held(&b);
        assert!((shown - f(&q, "ltvCombined")).abs() < 0.001, "{b}: promised {}, then {shown}", f(&q, "ltvCombined"));
    }
    assert!(n > 0, "no mezzanine quote on any of them");
}

#[cfg_attr(test, test)]
fn a_refinanced_loan_is_tested_on_its_own_appraisal() {
    town();
    let b = buy(1, 0.0, "harbor")[0].clone();
    // the old lender's yearly appraisal came this month, at half of what the new one finds
    look(|s| { s.month = JsNum(s.month.0 + 12.0); let m = s.month; let h = s.holdings.get_mut(&b).unwrap(); (h.apprV, h.apprM) = (Some(JsNum((h.costBasis.0 / 2.0).round())), Some(m)); });
    touch();
    act("refinance", json!([b, "cordage", 1])).unwrap();
    let lent_on = look(|s| s.holdings.get(&b).unwrap().loan.val().unwrap().origValue.unwrap().0);
    assert_eq!(held(&b), lent_on);
}

/// Two years of firms short of cash that may ask you for a loan at 11 to 13%: (the requests, those whose own bank line covered it).
fn requests(ready: impl Fn(&mut GameState)) -> (usize, Vec<String>) {
    use engine_rs::month::{lots, mark, maturities::Town, privatecredit, streetmonth::DeskViews, workout};
    town();
    let (mut n, mut could) = (0, Vec::new());
    look(|s| lots::with_parcels(|p| {
        s.cash = JsNum(9e7);
        for r in s.rivals.iter_mut() { (r.cash, r.stressMs) = (JsNum(1_000.0), Some(JsNum(4.0))); }
        ready(s);
        for _ in 0..24 {
            s.month = JsNum(s.month.0 + 1.0);
            (s.privateAsks, s.privateQuoteCool) = (None, None);
            let mut snap = lots::TownSnap::new(s, p);
            privatecredit::tick_private_credit(s, &mut DeskViews::new(p), p, &mut snap);
            for a in s.privateAsks.clone().unwrap_or_default() {
                n += 1;
                let r = s.rivals.iter().find(|r| r.id == a.rivalId).unwrap();
                let line = Town::new(s, p).read(s, |lp, recs, _| { let m = mark::mark_rival(s, lp, recs, r); workout::line_room(s, r, m.aum, m.noi, m.land_v) });
                if line >= a.face.0 { could.push(format!("{} asks {} with {} undrawn", a.rivalName, a.face.0, line)); }
            }
        }
    }));
    (n, could)
}
#[cfg_attr(test, test)]
fn a_firm_with_a_bank_line_does_not_ask_you() {
    // no building of theirs carries a loan, so each could be lent on; the firms owe `debt` elsewhere
    let owing = |debt: f64| requests(|s| { s.cityLoans = Some(engine_rs::state::JsMap::new()); for r in s.rivals.iter_mut() { r.debt = JsNum(debt); } });
    assert!(owing(1e9).0 > 0, "a firm whose bank will lend it no more asks nobody");
    let (n, could) = owing(0.0);
    assert!(could.is_empty(), "{} of {n}: {}", could.len(), could[..could.len().min(3)].join("; "));
}

#[cfg(not(test))]
fn main() {
    a_firm_with_a_bank_line_does_not_ask_you();
    the_facility_reads_the_same_record();
    a_lender_you_cost_money_does_not_lend_to_you();
    giving_a_building_back_is_taxed_as_a_sale_for_its_debt();
    a_mezzanine_loan_stops_at_the_price_paid();
    a_refinanced_loan_is_tested_on_its_own_appraisal();
}

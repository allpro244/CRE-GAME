//! MONEY SAID IN TIME, AND A FIRM BOUGHT WHOLE (FINDINGS_LATE_GAME.md): a fund about to close says what you owe it, the
//! facility's first test can be read before it takes the cash, and a loan refused on one building does not stop a purchase
//! of the firm, whose terms are what the closing really takes.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::attention::{self, Item};
use engine_rs::month::{lots, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// The saved town in its tenth year, with money to buy in it.
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| s.cash = JsNum(1e8));
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Result<String, String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(head["msg"].as_str().unwrap_or("").to_string()) }
}
fn month() {
    let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null());
}
fn buy(bbl: &str, price: f64) { act("executePurchase", json!([bbl, price, "cash", true, 1])).unwrap_or_else(|e| panic!("{bbl}: {e}")); }

/// A read, as a panel asks it.
fn ask(name: &str, args: Value) -> Value {
    let out = engine_rs::iface_call(name, &args.to_string(), true);
    assert!(!out.starts_with("error"), "{name}: {out}");
    serde_json::from_str(out.split_once('\u{1}').unwrap().1).unwrap()
}

// ---------------------------------------------------------------- the fund

#[cfg_attr(test, test)]
fn a_fund_about_to_close_says_what_you_owe_it() {
    town();
    let row = |months_out: f64, cash: f64| -> Option<Item> { look(|s| {
        s.fund = None;
        s.fundRaise = Some(serde_json::from_value(json!({ "m": s.month.0 + months_out - 14.0, "target": 184.5e6 })).unwrap());
        s.cash = JsNum(cash);
        attention::attention_items(s, None).into_iter().find(|a| a.key.starts_with("fund-close:"))
    }) };
    assert!(row(14.0, 4.1e6).is_none(), "said the month the raise began");
    let short = row(12.0, 4.1e6).expect("no word a year before");
    println!("{}", short.label);
    assert!(short.label.contains("$5.54M of your own cash") && short.label.contains("$1.44M short"), "{}", short.label);
    assert_ne!(short.soft, Some(true));
    assert_eq!(short.last_m, Some(look(|s| s.month.0) + 11.0));
    let ready = row(12.0, 9e6).unwrap();
    assert!(ready.soft == Some(true) && ready.label.contains("you have it"), "{}", ready.label);
    let near = row(3.0, 4.1e6).unwrap();
    assert!(near.critical == Some(true) && near.key != short.key);

    // short of the money it stops the clock the month it is first said, and only then
    row(13.0, 4.1e6);
    let rule = look(|s| attention::stop_rule(s, None, None));
    row(12.0, 4.1e6);
    assert!(look(|s| attention::stop_at(&rule, s, None)).is_some_and(|a| a.key == short.key));
    let rule = look(|s| attention::stop_rule(s, None, None));
    assert!(look(|s| attention::stop_at(&rule, s, None)).is_none_or(|a| a.key != short.key));
}

#[cfg_attr(test, test)]
fn the_share_said_is_the_share_taken() {
    for cash in [5.3e6, 60e6] {
        town();
        look(|s| {
            s.fund = None;
            s.fundRaise = Some(serde_json::from_value(json!({ "m": s.month.0 - 13.0, "target": 184.5e6 })).unwrap());
            s.cash = JsNum(cash);
            // a firm investors know, and a town with money to place
            s.reputation.as_mut().unwrap().band = serde_json::from_value(json!("Institutional")).unwrap();
            let yr = (s.month.0 / 12.0).floor();
            let ids = ["local", "family", "endowment", "pension"];
            s.investorPool = Some(serde_json::from_value(json!({ "yr": yr, "cap": ids.iter().map(|i| (i.to_string(), json!(1e9))).collect::<serde_json::Map<_, _>>(), "used": {}, "rivals": 0, "attract": 1 })).unwrap());
        });
        let due = look(|s| attention::attention_items(s, None).into_iter().find(|a| a.key.starts_with("fund-close:")).unwrap());
        look(engine_rs::month::fundraise::tick_fund_raise);
        look(|s| s.month.0 += 1.0);
        look(engine_rs::month::fundraise::tick_fund_raise);
        let (left, raised, said) = look(|s| (s.cash.0, s.fund.as_ref().and_then(|f| f.val()).map(|f| f.gpCommit.0), s.news[0].text.clone()));
        println!("{}: {:?}, cash {cash} to {left}: {said}", due.label, raised);
        if cash < 184.5e6 * 0.03 { assert!(raised.is_none() && due.key.ends_with(":near") && said.contains("did not close"), "{said}"); }
        else { assert_eq!((raised, left), (Some(184.5e6 * 0.03), cash - 184.5e6 * 0.03)); }
    }
}

/// A town where nothing sells or starts for a year loses the raise and its legal fee. That is said three months before.
#[cfg_attr(test, test)]
fn a_raise_about_to_be_shelved_is_said_first() {
    town();
    let quiet = |s: &mut GameState| attention::attention_items(s, None).into_iter().find(|a| a.key.ends_with(":quiet:near"));
    let start = look(|s| {
        let m = s.month.0;
        s.fund = None;
        s.fundRaise = Some(serde_json::from_value(json!({ "m": m, "target": 184.5e6 })).unwrap());
        s.cash = JsNum(60e6);
        for (_, t) in s.lastTradeM.as_mut().unwrap().0.iter_mut() { t.0 = t.0.min(m); }
        s.lastTradeM.as_mut().unwrap().0[0].1 = JsNum(m);
        s.cityJobs = None;
        m
    });
    let mut said = None;
    for k in 1..=13 {
        look(|s| s.month.0 = start + k as f64);
        look(engine_rs::month::fundraise::tick_fund_raise);
        let (card, on) = look(|s| (quiet(s), s.fundRaise.is_some()));
        if !on {
            let m = said.expect("the raise was shelved with no word before");
            assert_eq!((m, k), (9, 12), "said in month {m}, shelved in month {k}");
            assert!(look(|s| s.news[0].text.contains("shelved")) && card.is_none());
            return;
        }
        if let (Some(c), None) = (&card, said) { println!("{}", c.label); assert_eq!(c.critical, Some(true)); said = Some(k); }
        if k == 10 {
            // one sale, and it is no longer said
            let mut other = look(|s| s.clone());
            other.lastTradeM.as_mut().unwrap().0[0].1 = other.month;
            assert!(quiet(&mut other).is_none());
        }
    }
    panic!("a year with no sale and the raise is still on the road");
}

// ---------------------------------------------------------------- the facility

#[cfg_attr(test, test)]
fn the_facility_reads_what_its_test_will_take() {
    town();
    let pool = look(|s| s.holdings.0.iter().map(|(b, _)| b.clone()).collect::<Vec<_>>());
    let start = look(|s| {
        let m = s.month.0;
        for (_, h) in s.holdings.0.iter_mut() { h.loan = engine_rs::state::Nullable::Null; h.mezz = None; }
        s.facility = Some(serde_json::from_value(json!({ "bbls": pool, "balance": 1e6, "drawn": 1e6, "ratePct": 7, "lender": "Harbor Trust", "productId": "x",
            "originM": m - 11.0, "maturityM": m + 60.0, "ioUntilM": m + 60.0, "amortYears": 30, "monthlyPmt": 5834, "minDSCR": 1.25, "maxLTV": 0.7, "recourse": false })).unwrap());
        s.clone()
    });
    let m = ask("facilityMetrics", json!([]));
    println!("{m}");
    let value = m["value"].as_f64().unwrap();
    assert!(value > 1e6, "nothing pledged");
    // two buildings' worth of loan too many
    look(|s| { *s = start; let f = s.facility.as_mut().unwrap(); f.balance = JsNum((0.8 * value).round()); f.minDSCR = JsNum(0.0); });
    let need = ask("facilityCureNeed", json!([])).as_f64().unwrap();
    assert!((need - (0.8 - 0.7) * value).abs() < 2.0, "needs {need:.0} on a pool worth {value:.0}");
    let took = look(|s| lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = engine_rs::month::streetmonth::DeskViews::new(p);
        s.month.0 += 1.0;
        let was = s.facility.as_ref().unwrap().balance.0;
        engine_rs::month::facility::tick_facility(s, &mut dv, p, &mut snap);
        was - s.facility.as_ref().unwrap().balance.0
    }));
    assert!((took - need).abs() < 0.02 * need, "said {need:.0}, took {took:.0}");
}

// ---------------------------------------------------------------- a firm bought whole

#[cfg_attr(test, test)]
fn a_firm_closes_where_one_loan_is_refused_and_its_terms_are_true() {
    town();
    let ids: Vec<String> = look(|s| s.rivals.iter().filter(|r| r.failedM.is_none() && !r.bbls.is_empty()).map(|r| r.id.clone()).collect());
    let quotes: Vec<(String, f64)> = ids.iter().filter_map(|id| { let q = ask("takePrivateQuote", json!([id])); (q["available"] == true).then(|| (id.clone(), q["ask"].as_f64().unwrap())) }).collect();
    assert!(quotes.len() > 5, "{} firms for sale", quotes.len());
    let start = look(|s| s.clone());
    let (mut mixed, mut lent, mut tried) = (0, 0, 0);
    for (id, price) in quotes.iter().take(16) {
        tried += 1;
        let terms = |cash: f64| { look(|s| { *s = start.clone(); s.cash = JsNum(cash); }); ask("takePrivateTerms", json!([id, price, "debt"])) };
        let rich = terms(1e9);
        assert!(rich["short"] == 0.0 && rich["blocked"].is_null(), "{id}: a buyer with $1B cannot close: {}", rich["blocked"]);
        let legs = rich["legs"].as_array().unwrap();
        let cash_legs = legs.iter().filter(|l| l["principal"] == 0.0).count();
        if cash_legs > 0 && cash_legs < legs.len() { mixed += 1; }
        if rich["loans"].as_f64().unwrap() > 0.0 { lent += 1; }
        // what a buyer without the money is told it takes: with that in the bank the closing goes through
        let poor = terms(10_000.0);
        let (need, purse, short) = (poor["need"].as_f64().unwrap(), poor["purse"].as_f64().unwrap(), poor["short"].as_f64().unwrap());
        if short == 0.0 { continue; }
        assert_eq!(poor["legs"].as_array().unwrap().len(), legs.len(), "{id}: the terms leave buildings out");
        assert!((need - purse - short).abs() < 2.0, "{id}: needs {need:.0}, has {purse:.0}, short {short:.0}");
        let sum: f64 = poor["legs"].as_array().unwrap().iter().map(|l| l["equity"].as_f64().unwrap() + l["transferTax"].as_f64().unwrap()).sum();
        // (and the equity its jobs under way still ask for: tests/a_firm_that_is_building.rs)
        let sum = sum - poor["deposits"].as_f64().unwrap() + poor["prepay"].as_f64().unwrap() + poor["toBuild"].as_f64().unwrap();
        assert!((need - sum).abs() < 100.0, "{id}: the terms say {need:.0}, the buildings add up to {sum:.0}");
        let after = terms(need + 1_000.0);
        assert_eq!(after["short"], 0.0, "{id}: told {need:.0}, had it, and is short {}", after["short"]);
    }
    println!("{tried} firms: {lent} with new loans, {mixed} with some buildings in cash");
    assert!(lent > 0);
}

#[cfg(not(test))]
fn main() {
    a_fund_about_to_close_says_what_you_owe_it();
    the_share_said_is_the_share_taken();
    the_facility_reads_what_its_test_will_take();
    a_firm_closes_where_one_loan_is_refused_and_its_terms_are_true();
}

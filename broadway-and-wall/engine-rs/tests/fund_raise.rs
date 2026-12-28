//! A FUND RAISE AND ITS RECORD (docs/many-players, W12): a raise that fails says why, your part of it may come off the
//! line of credit, nobody backs a fund while a loan of yours is in default, friends' money is free again as it is
//! repaid, and only a fund that could not pay its bills marks you with lenders.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::attention;
use engine_rs::month::{fund, fundraise, with_held};
use engine_rs::state::types::{GameState, PlayerFund};
use engine_rs::state::{JsNum, Nullable};
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Result<(), String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(()) }
}
fn ask(name: &str, args: Value) -> Value {
    let out = engine_rs::iface_call(name, &args.to_string(), true);
    assert!(!out.starts_with("error"), "{name}: {out}");
    serde_json::from_str(out.split_once('\u{1}').unwrap().1).unwrap()
}
/// The saved town in its tenth year: a firm investors know nothing of, whose friends have $20M.
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| {
        s.fund = None;
        s.fundHistory = None;
        s.fundRaise = None;
        s.workouts = None;
        s.ffNetwork = Some(serde_json::from_value(json!({ "cap": 20e6 })).unwrap());
        band(s, "Unknown");
    });
}
fn band(s: &mut GameState, b: &str) { s.reputation.as_mut().unwrap().band = serde_json::from_value(json!(b)).unwrap(); }
fn on_road(s: &mut GameState, target: f64) { s.fundRaise = Some(serde_json::from_value(json!({ "m": s.month.0 - 14.0, "target": target, "legal": 1e5 })).unwrap()); }
/// A file on the first building with a loan, or a made-up one: what the Debt page calls in default.
fn in_default(s: &mut GameState) {
    s.workouts = Some(serde_json::from_value(json!({ "1": { "bbl": "1", "lender": "Harbor", "startM": s.month.0, "stage": "notice", "cause": "arrears", "cure": 1, "decideM": s.month.0 + 3.0, "asks": 0, "missedMs": 0 } })).unwrap());
}
fn closed() -> bool { look(|s| s.fund.as_ref().and_then(|f| f.val()).is_some()) }
fn lost() -> Option<String> { look(|s| s.raiseLost.as_ref().map(|r| r.why.clone())) }

#[cfg_attr(test, test)]
fn your_part_may_come_off_the_line_of_credit() {
    town();
    act("raiseFund", json!([5e6])).unwrap();
    let line = ask("spendable", json!([]))["line"].as_f64().unwrap();
    assert!(line > 150e3, "the town's firm has no line to draw: {line}");
    let owed = look(|s| { s.fundRaise.as_mut().unwrap().m.0 -= 14.0; s.cash = JsNum(100e3); s.loc.balance.0 });
    look(fundraise::tick_fund_raise);
    assert!(closed(), "{:?}", lost());
    look(|s| { assert_eq!((s.cash.0, s.loc.balance.0 - owed), (0.0, 50e3)); assert!(s.raiseLost.is_none()); });
}

#[cfg_attr(test, test)]
fn a_raise_that_fails_keeps_why() {
    // short of the money, line and all
    town();
    look(|s| { on_road(s, 5e6); s.cash = JsNum(1e3); s.loc.balance = JsNum(1e12); });
    look(fundraise::tick_fund_raise);
    assert!(!closed() && lost().unwrap().contains("$150K of your own and had $1,000 of cash"), "{:?}", lost());
    look(|s| { let r = s.raiseLost.as_ref().unwrap(); assert_eq!((r.m, r.target.0, r.legal.unwrap().0), (s.month, 5e6, 1e5)); });
    // a record nobody backs: said while it runs, and at the end
    town();
    look(|s| { on_road(s, 5e6); s.fundRaise.as_mut().unwrap().m.0 += 6.0; s.cash = JsNum(1e6); band(s, "Toxic"); });
    let said = look(|s| attention::attention_items(s, None)).into_iter().find(|a| a.key.starts_with("fund-barred:")).expect("no word that nobody would commit");
    assert!(said.label.contains("Toxic"), "{}", said.label);
    // waiting for the current fund to end: no date gone by, and no stop
    look(|s| { s.fundRaise.as_mut().unwrap().m.0 -= 12.0; s.fund = Some(Nullable::Val(live_fund(4.85e6, 0.0))); });
    let held = look(|s| attention::attention_items(s, None)).into_iter().find(|a| a.key.starts_with("fund-barred:")).unwrap();
    assert!(held.critical != Some(true) && held.label.contains("when your current fund is wound up"), "{}", held.label);
    look(|s| s.fund = None);
    look(fundraise::tick_fund_raise);
    assert!(!closed() && lost().unwrap().contains("reputation (Toxic)"), "{:?}", lost());
}

#[cfg_attr(test, test)]
fn nobody_backs_a_fund_while_a_loan_is_in_default() {
    town();
    look(|s| s.cash = JsNum(1e6));
    assert_eq!(ask("fundRaiseQuote", json!([5e6]))["ok"], json!(true));
    look(in_default);
    let q = ask("fundRaiseQuote", json!([5e6]));
    assert!(q["ok"] == json!(false) && q["most"] == json!(0.0) && q["reason"].as_str().unwrap().contains("in default"), "{q}");
    look(|s| on_road(s, 5e6));
    look(fundraise::tick_fund_raise);
    assert!(!closed() && lost().unwrap().contains("in default"), "{:?}", lost());
    // the portfolio facility 90 days behind is a loan in default too
    look(|s| { s.workouts = None; s.facility = Some(serde_json::from_value(json!({ "lender": "Harbor", "productId": "x", "bbls": [], "balance": 1e6, "drawn": 1e6, "ratePct": 6, "monthlyPmt": 1, "originM": 0, "maturityM": 999,
        "ioUntilM": 0, "amortYears": 30, "minDSCR": 1.2, "maxLTV": 0.7, "recourse": false, "arrearsMs": 3 })).unwrap()); });
    assert_eq!(ask("fundRaiseQuote", json!([5e6]))["ok"], json!(false));
    look(|s| s.facility = None);
    // settled: they are back
    look(|s| { s.workouts = None; on_road(s, 5e6); });
    look(fundraise::tick_fund_raise);
    assert!(closed());
}

fn live_fund(called: f64, paid: f64) -> PlayerFund {
    serde_json::from_value(json!({ "terms": 1, "raisedM": 100, "size": 5e6, "gpCommit": 150e3, "ffCommit": 4.85e6, "called": 150e3 + called, "uncalled": 4.85e6 - called, "cash": 0,
        "distributed": paid, "lpDistributed": paid, "capReturned": paid, "gpCapReturned": 0, "promotePaid": 0, "prefAccrued": 0, "investEndM": 160, "lifeEndM": 220, "pref": 0.08, "promote": 0.20 })).unwrap()
}

#[cfg_attr(test, test)]
fn friends_money_is_free_again_as_it_is_repaid() {
    town();
    let free = |called: f64, paid: f64| look(|s| { s.syndications = None; s.fund = Some(Nullable::Val(live_fund(called, paid))); fundraise::ff_available(s) });
    assert_eq!(free(0.0, 0.0), 15.15e6);
    assert_eq!(free(4.85e6, 0.0), 15.15e6);
    assert_eq!(free(4.85e6, 2e6), 17.15e6);
    assert_eq!(free(4.85e6, 4.85e6), 20e6);
    // paid back more than was called: the rest of the promise can still be called
    assert_eq!(free(1e6, 2e6), 16.15e6);
}

#[cfg_attr(test, test)]
fn only_a_fund_that_defaulted_marks_you_with_lenders() {
    for bad in [false, true] {
        town();
        let marks = |s: &GameState| s.sponsor.events.len();
        let was = look(|s| { for (_, h) in s.holdings.0.iter_mut() { h.fundOwned = None; h.fundShare = None; } marks(s) });
        look(|s| {
            let mut f = live_fund(4.85e6, 0.0);
            f.cash = JsNum(4e6);
            f.lifeEndM = s.month;
            if bad { f.defaultM = Some(s.month); }
            s.fund = Some(Nullable::Val(f));
        });
        look(fund::tick_fund);
        look(|s| {
            let f = s.fund.as_ref().and_then(|f| f.val()).unwrap();
            assert_eq!((f.settled, f.failed), (Some(true), Some(true)));
            assert_eq!(marks(s) - was, bad as usize, "a fund at under 1.00x with every bill paid marked a forced sale");
        });
    }
}

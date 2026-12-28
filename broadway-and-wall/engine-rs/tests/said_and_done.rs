//! WHAT PASSED BETWEEN YOU AND A FIRM IS KEPT, WHAT YOUR LOANS DID TOO, AND THE FIRMS TO WATCH HAVE THE ONES IN TROUBLE
//! (FINDINGS_MANY_PLAYERS.md, NO-MEMORY, HISTORY and WATCHLIST-a).
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::with_held;
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Result<Value, String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let mut parts = out.split('\u{1}');
    let head: Value = serde_json::from_str(parts.next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(parts.next().map_or(Value::Null, |x| serde_json::from_str(x).unwrap_or(Value::Null))) }
}
fn town(state: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
    look(|s| s.cash = JsNum(2e8));
}
const YEAR_10: &[u8] = include_bytes!("../regress/conserve-550991-m120.state.json.gz");

#[cfg_attr(test, test)]
fn a_firm_remembers_what_you_said() {
    town(YEAR_10);
    let deeds: Vec<(String, String)> = look(|s| { s.firmTalks = None; s.rivals.iter().filter(|r| r.failedM.is_none()).flat_map(|r| r.bbls.iter().take(3).map(|b| (r.id.clone(), b.clone()))).collect() });
    let (mut rung, mut countered) = (0, 0);
    for (firm, b) in &deeds {
        if act("approachOwner", json!([b])).is_err() { continue; }
        rung += 1;
        let (last, a) = look(|s| (s.firmTalks.as_ref().unwrap().last().unwrap().clone(), s.approaches.get(b).unwrap().clone()));
        assert_eq!((&last.firmId, last.bbl.as_ref()), (firm, Some(b)));
        assert_eq!(last.theirs, a.ask, "the price it named is the price on record");
        assert_eq!(last.k, if a.refused { "no" } else if a.ask.is_some() { "ask" } else { "open" });
        if let Some(ask) = a.ask {
            let px = (ask.0 * 0.88).round();
            act("counterOffMarket", json!([b, px])).unwrap();
            countered += 1;
            let (x, a) = look(|s| (s.firmTalks.as_ref().unwrap().last().unwrap().clone(), s.approaches.get(b).unwrap().clone()));
            match x.k.as_str() {
                "counter" => assert_eq!(x.theirs, a.ask),
                "shut" => assert!(a.refused && x.untilM == a.coldUntilM && x.untilM.is_some()),
                k => assert_eq!(k, "deal"),
            }
        }
    }
    println!("{rung} firms rung, {countered} countered");
    assert!(rung > 5 && countered > 0);
}

#[cfg_attr(test, test)]
fn a_board_that_refuses_you_says_until_when() {
    town(YEAR_10);
    let ids: Vec<String> = look(|s| s.rivals.iter().filter(|r| r.failedM.is_none() && !r.bbls.is_empty()).map(|r| r.id.clone()).collect());
    let id = ids.into_iter().find(|id| act("offerTakePrivate", json!([id, 1000, "cash"])).is_ok()).expect("a firm that answers");
    let (x, cool) = look(|s| (s.firmTalks.as_ref().unwrap().last().unwrap().clone(), *s.takePrivate.as_ref().unwrap().cool.as_ref().unwrap().get(&id).unwrap()));
    assert_eq!((x.k.as_str(), x.bbl, x.untilM), ("shut", None, Some(cool)));
}

/// The firms in trouble on the list are in trouble by the engine's own figures, and every town with one shows it.
#[cfg_attr(test, test)]
fn the_firms_to_watch_have_the_ones_in_trouble() {
    town(YEAR_10);
    let list = || act("headliners", json!([6])).unwrap();
    // two firms that cannot pay: one long behind, one that has spent its cash and has nothing left to draw
    let (late, _) = look(|s| {
        for r in s.rivals.iter_mut() { r.stressMs = None; }
        let mut it = s.rivals.iter_mut().filter(|r| r.failedM.is_none() && r.debt.0 > 0.0);
        let a = it.next().unwrap(); a.stressMs = Some(JsNum(4.0));
        let id = a.id.clone();
        let b = it.next().unwrap(); b.cash = JsNum(-5e7); b.uncalled = None;
        (id, b.id.clone())
    });
    let v = list();
    let rows: Vec<(String, String, String)> = v.as_array().unwrap().iter().filter(|h| h["role"] == "trouble").map(|h| (h["r"]["id"].as_str().unwrap().into(), h["why"].as_str().unwrap().into(), h["arc"].as_str().unwrap().into())).collect();
    println!("{rows:?}");
    assert_eq!(rows[0].0, late);
    assert_eq!(rows[0].1, "Behind on its loans, 4 mo");
    assert!(rows.len() >= 2 && rows.len() <= 3);
    assert!(rows[1..].iter().all(|r| r.1.ends_with("short of its next 12 months of bills")));
    assert!(v.as_array().unwrap().len() <= 6);
    assert!(rows.iter().all(|r| r.2 != "steady"), "a firm that cannot pay is not steady");
    assert!(act("headliners", json!([5, false])).unwrap().as_array().unwrap().iter().all(|h| h["role"] != "trouble"));
}

/// Every dollar a test took from you is on the record, by building and month, and a test you leave uncured is there too.
#[cfg_attr(test, test)]
fn your_loans_troubles_are_on_the_record() {
    for uncured in [false, true] {
        town(YEAR_10);
        look(|s| { s.loanLog = None; s.noAutoCure = Some(uncured); });
        let month = || { let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap(); assert!(run["at"].is_null()); };
        for m in 0..24 {
            if m < 3 {
                let list: Vec<(String, f64)> = look(|s| { s.cash = JsNum(4e8); s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect() });
                for (b, px) in list { let _ = act("executePurchase", json!([b, px, "harborFloat", true, 1])); }
                // nobody leases them, so income falls and the loans begin to fail their tests
                look(|s| for h in s.holdings.0.iter_mut() { h.1.leasingHold = Some(true); });
            }
            month();
        }
        let (paid, swept) = look(|s| {
            let log = s.loanLog.clone().unwrap_or_default();
            let mut paid = 0;
            for (b, h) in s.holdings.0.iter() {
                let Some(l) = h.loan.val() else { continue };
                let on_log: f64 = log.iter().filter(|x| &x.bbl == b && x.k == "paid" && x.m.0 >= l.originM.0).map(|x| x.amt.unwrap().0).sum();
                assert!((on_log - l.curedPaid.map_or(0.0, |v| v.0)).abs() < 1.0, "{b}: {on_log} on the record");
                if on_log > 0.0 { paid += 1; }
                if l.sweep { assert!(log.iter().any(|x| &x.bbl == b && x.k == "swept"), "{b} holds its cash and the record is silent"); }
            }
            let mut years: Vec<(String, String, f64)> = log.iter().map(|x| (x.bbl.clone(), x.k.clone(), (x.m.0 / 12.0).floor())).collect();
            let n = years.len(); years.sort_by(|a, b| a.partial_cmp(b).unwrap()); years.dedup();
            assert_eq!(years.len(), n, "one line a year for each building and kind");
            (paid, log.iter().filter(|x| x.k == "swept").count())
        });
        println!("uncured {uncured}: {paid} loans paid down, {swept} tests failed and left");
        if uncured { assert!(paid == 0 && swept > 0); } else { assert!(paid > 0); }
    }
}

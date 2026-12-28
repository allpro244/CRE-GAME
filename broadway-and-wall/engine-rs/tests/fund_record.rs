//! WHAT YOUR RECORD SAYS OF WHAT YOU STILL HOLD (docs/many-players, W12): a site under construction stands at the money
//! in it, the running fund counts at its mark, a fund's building has its own multiple, and a sale says the next step up.
#![cfg(feature = "typed-state")]

use engine_rs::month::{fund, lots, reputation, with_held};
use engine_rs::state::types::{GameState, PlayerFund};
use engine_rs::state::{JsMap, JsNum, Nullable};
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn ask(name: &str, args: Value) -> Value {
    let out = engine_rs::iface_call(name, &args.to_string(), true);
    assert!(!out.starts_with("error"), "{name}: {out}");
    serde_json::from_str(out.split_once('\u{1}').unwrap().1).unwrap()
}
fn town(state: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
}
const YEAR1: &[u8] = include_bytes!("../regress/conserve-550991-m012.state.json.gz");
const YEAR10: &[u8] = include_bytes!("../regress/conserve-550991-m120.state.json.gz");
fn quarter() { look(|s| lots::with_parcels(|p| reputation::quarter_reputation(s, p))); }

/// The site with a job on it, bought 30 months ago for $1M, with $2M of your own and $1M of the lender's spent since.
#[cfg_attr(test, test)]
fn a_site_under_construction_stands_at_the_money_in_it() {
    town(YEAR1);
    let bbl = look(|s| {
        let bbl = s.developments.0.iter().map(|(b, _)| b.clone()).find(|b| s.holdings.get(b).is_some()).expect("no job in the saved town");
        let m = s.month.0;
        let d = s.developments.get_mut(&bbl).unwrap();
        (d.equitySpent, d.drawn, d.reserveUsed, d.loanBalance) = (JsNum(2e6), JsNum(1e6), JsNum(0.0), JsNum(1e6));
        let h = s.holdings.get_mut(&bbl).unwrap();
        (h.boughtM, h.costBasis, h.loan, h.fundOwned, h.fundShare) = (JsNum(m - 30.0), JsNum(1e6), Nullable::Null, None, None);
        (h.yrApprY, h.yrApprV) = (Some(JsNum((m / 12.0).floor())), Some(JsNum(1e6)));
        let led = serde_json::from_value(json!({ "cf": [m - 30.0, -1e6, m - 6.0, -2e6], "from": m - 30.0 })).unwrap();
        s.deedCf.get_or_insert_with(JsMap::new).set(&bbl, led);
        bbl
    });
    let r = ask("returnsToDate", json!([])).as_array().unwrap().iter().find(|r| r["bbl"] == json!(bbl)).unwrap().clone();
    assert_eq!((r["multiple"].as_f64().unwrap(), r["irr"].is_null()), (1.0, true), "{r}");
    quarter();
    let mark = look(|s| s.reputation.as_ref().unwrap().held.as_ref().unwrap().iter().find(|x| x.bbl == bbl).unwrap().mult.0);
    assert_eq!(mark, 1.0, "the score reads another figure than the Portfolio page");
}

fn run_fund(s: &mut GameState, years: f64, cash: f64) {
    let m = s.month.0;
    for (_, h) in s.holdings.0.iter_mut() { h.fundOwned = None; h.fundShare = None; }
    let f: PlayerFund = serde_json::from_value(json!({ "terms": 1, "raisedM": m - years * 12.0, "size": 5e6, "gpCommit": 150e3, "ffCommit": 4.85e6, "called": 5e6, "uncalled": 0, "cash": cash,
        "distributed": 0, "lpDistributed": 0, "promotePaid": 0, "prefAccrued": 0, "investEndM": m + 60.0, "lifeEndM": m + 120.0, "pref": 0.08, "promote": 0.20 })).unwrap();
    s.fund = Some(Nullable::Val(f));
}

#[cfg_attr(test, test)]
fn the_running_fund_counts_at_its_mark() {
    let line = |years: f64, cash: f64| -> (f64, Option<Value>) {
        town(YEAR10);
        look(|s| run_fund(s, years, cash));
        quarter();
        let r = ask("reputationNow", json!([]));
        (r["score"].as_f64().unwrap(), r["evidence"].as_array().unwrap().iter().find(|e| e["kind"] == json!("fund")).cloned())
    };
    let (none, young) = line(1.0, 1e6);
    assert!(young.is_none(), "a fund in its first two years is scored: {young:?}");
    let (bad, x) = line(3.0, 2.5e6);
    assert!(x.unwrap()["now"].as_f64().unwrap() < 0.0 && bad < none, "worth half what went in: {bad} against {none}");
    let (good, y) = line(3.0, 10e6);
    assert!(y.unwrap()["now"].as_f64().unwrap() > 0.0 && good >= none, "worth twice what went in: {good} against {none}");
    assert!(line(3.0, 4.8e6).1.is_none(), "a little under what went in says nothing yet, as with a building you hold");
    // wound up: the fund's own line takes its place, and it is not counted twice
    town(YEAR10);
    look(|s| run_fund(s, 3.0, 2.5e6));
    quarter();
    look(|s| { let m = s.month; s.fund.as_mut().and_then(|f| f.val_mut()).unwrap().lifeEndM = m; });
    look(fund::tick_fund);
    quarter();
    let ev = ask("reputationNow", json!([]))["evidence"].as_array().unwrap().clone();
    let moved = look(|s| s.reputation.as_ref().unwrap().moved.clone().unwrap());
    assert!(moved.iter().any(|x| x.label == "Your running fund" && x.by.0 > 0.0), "its old mark is not taken off what moved: {moved:?}");
    assert!(ev.iter().all(|e| e["kind"] != json!("fund")));
    assert_eq!(ev.iter().filter(|e| e["label"].as_str().unwrap().starts_with("Your fund, 0.50x")).count(), 1);
}

#[cfg_attr(test, test)]
fn a_sale_says_the_next_multiple_that_counts_for_more() {
    town(YEAR10);
    let bbl = look(|s| s.holdings.0[0].0.clone());
    let at = |mult: f64| ask("recordAfterSale", json!([bbl, 1e6, mult * 1e6]));
    let next = |mult: f64| at(mult)["next"].clone();
    let after = |v: &Value| v["after"].as_f64().unwrap();
    assert_eq!(next(0.95)["mult"], json!(1.0));
    assert_eq!(after(&next(0.95)), after(&at(1.0)), "the step's points are the sale's at it");
    assert!(after(&at(0.95)) < after(&next(0.95)));
    assert_eq!(next(1.1)["mult"], json!(1.6));
    assert!(next(2.6).is_null());
}

#[cfg_attr(test, test)]
fn a_funds_building_has_a_multiple_too() {
    town(YEAR10);
    let bbl = look(|s| {
        run_fund(s, 1.0, 1e6);
        let bbl = s.holdings.0[0].0.clone();
        let h = s.holdings.get_mut(&bbl).unwrap();
        h.fundOwned = Some(true);
        let from = h.boughtM.0;
        s.deedCf.get_or_insert_with(JsMap::new).set(&bbl, serde_json::from_value(json!({ "cf": [from, -1e6], "from": from })).unwrap());
        bbl
    });
    let has = |name: &str| ask(name, json!([])).as_array().unwrap().iter().any(|r| r["bbl"] == json!(bbl));
    assert!(has("fundReturnsToDate") && !has("returnsToDate"));
}

/// MONEY THAT WAS NEVER INVESTED SHOWS NO SKILL: a fund that bought nothing and handed back a little over what went in gave 5 points
/// of record, more than one that doubled its investors' money.
#[cfg_attr(test, test)]
fn an_empty_fund_is_no_record() {
    let wound = |bought: f64, cash: f64| -> Option<f64> {
        town(YEAR10);
        look(|s| {
            s.fundHistory = None;
            run_fund(s, 3.0, cash);
            let m = s.month;
            let f = s.fund.as_mut().and_then(|f| f.val_mut()).unwrap();
            f.lifeEndM = m;
            f.flows = Some(serde_json::from_value(json!({ "call": 5e6, "purchase": -bought })).unwrap());
        });
        look(fund::tick_fund);
        quarter();
        assert_eq!(look(|s| s.fundHistory.as_ref().unwrap().last().unwrap().invested.map(|x| x.0)), Some(bought));
        ask("reputationNow", json!([]))["evidence"].as_array().unwrap().iter().find(|e| e["label"].as_str().unwrap().starts_with("Your fund, ")).map(|e| e["now"].as_f64().unwrap())
    };
    assert_eq!(wound(0.0, 5.05e6), None, "money handed back is a record");
    let (whole, part) = (wound(5e6, 9.65e6).unwrap(), wound(5e5, 9.65e6).unwrap());
    assert!(whole > part && part > 0.0, "a fund's gain counts at what it invested: {whole} and {part}");
    assert!(wound(0.0, 2.5e6).unwrap() < 0.0, "money lost is lost, whatever was bought");
}

/// $1M of promote paid early and a loss since: wound up, the manager owes the investors what they are short, and both the
/// score and the fund's record of payouts count it once.
#[cfg_attr(test, test)]
fn promote_owed_back_counts_as_the_investors() {
    town(YEAR10);
    look(|s| {
        run_fund(s, 3.0, 3.5e6);
        let f = s.fund.as_mut().and_then(|f| f.val_mut()).unwrap();
        f.promotePaid = JsNum(1e6);
        f.lifeEndM = s.month;
    });
    quarter();
    let mark = look(|s| s.reputation.as_ref().unwrap().fund.as_ref().unwrap().mult.0);
    look(fund::tick_fund);
    look(|s| {
        let h = s.fundHistory.as_ref().unwrap().last().unwrap();
        let paid = h.lpDistributed.unwrap().0;
        assert!(h.gaveBack.unwrap().0 == 1e6 && (paid / (h.called.0 - h.gpCommit.0) - mark).abs() < 0.001, "marked {mark}, paid {paid}");
        let f = s.fund.as_ref().and_then(|f| f.val()).unwrap();
        let theirs: f64 = f.moves.as_ref().unwrap().iter().map(|x| x.you.map_or(0.0, |v| v.0) - x.amt.0).sum();
        assert_eq!(theirs, paid);
    });
}

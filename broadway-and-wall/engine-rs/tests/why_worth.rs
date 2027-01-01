//! Why net worth moved (month/nwwhy.rs): every row adds up to the dollar, nothing is left unnamed, and keeping the record
//! moves nothing else in the game.
//!
//!   CARGO_PROFILE_TYPED_PANIC=unwind cargo test --profile typed --features typed-state --test why_worth
#![cfg(feature = "typed-state")]

use engine_rs::month::{lots, monthclose, nwwhy};
use engine_rs::state::types::{GameState, NwRow};
use serde_json::{json, Value};
use std::io::Read;

fn gz(name: &str) -> String {
    let f = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut text = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(&f).unwrap()).read_to_string(&mut text).unwrap();
    text
}
fn hold(state: &str) {
    assert!(!engine_rs::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz")).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&gz("town0.adjacency.json.gz")).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&gz(state)), "");
}
fn month() {
    let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    assert!(r.starts_with(r#"{"at":null"#), "{r}");
}
fn with_held<R>(f: impl FnOnce(&mut GameState) -> R) -> R {
    let mut out = None;
    engine_rs::month::with_held(|s| { out = Some(f(s)); Ok(()) }).unwrap();
    out.unwrap()
}
fn record() { with_held(|s| lots::with_parcels(|p| nwwhy::start(s, p))); }
fn worth(s: &mut GameState) -> f64 { lots::with_parcels(|p| monthclose::portfolio_mark(s, p).0) }
fn total(r: &NwRow) -> f64 { r.firm.iter().map(|x| x.0).sum::<f64>() + r.deeds.0.iter().flat_map(|(_, v)| v.iter().take(7)).map(|x| x.0).sum::<f64>() }
fn act(name: &str, args: Value) -> String { engine_rs::iface_call(name, &args.to_string(), false) }

#[test]
fn a_month_is_the_month_it_was() {
    hold("conserve-550991-m060.state.json.gz");
    month();
    let plain = engine_rs::state_held();
    assert!(!plain.contains("\"nwM"), "a save that never asked for a record has one");
    hold("conserve-550991-m060.state.json.gz");
    record();
    month();
    with_held(|s| { s.nwMark = None; s.nwMonths = None; s.nwYears = None; });
    assert!(engine_rs::state_held() == plain, "keeping the record moved the game");
}

#[test]
fn every_row_adds_up() {
    hold("conserve-550991-m060.state.json.gz");
    record();
    let (mut sold, mut bought, mut told) = (Vec::new(), 0, 0);
    for i in 0..14 {
        month();
        // deals between two closes, as a player makes them: a building bought, and one sold to a buyer
        if i % 3 == 0 {
            let pick = with_held(|s| { s.cash.0 += 0.0; lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                s.listings.iter().find(|l| l.halfBuilt.is_none() && l.ask.0 < s.cash.0 * 0.5 && lots::resolve_rec(p, s, &mut snap, &l.bbl).is_some_and(|r| r.bldgArea.0 > 0.0)).map(|l| (l.bbl.clone(), l.ask.0))
            }) });
            if let Some((bbl, ask)) = pick { act("executePurchase", json!([bbl, ask, "cash", false, 1])); if with_held(|s| s.holdings.get(&bbl).is_some()) { bought += 1; } }
        }
        with_held(|s| {
            let r = s.nwMonths.as_ref().unwrap().last().unwrap().clone();
            assert_eq!(total(&r), r.nw1.0 - r.nw0.0, "month {} does not add up", r.to.0);
            assert_eq!(r.nw1.0, s.nwHistory.last().unwrap().0, "the row ends on the month's own net worth");
            if s.fund.as_ref().and_then(|f| f.val()).is_none() { assert_eq!(r.firm[10].0, 0.0, "month {}: {} with no name", r.to.0, r.firm[10].0); }
            // January's own account of a change of value is that change
            for (b, v) in r.deeds.0.iter().filter(|(_, v)| v.len() > 7) { assert!((v[2].0 - v[7..].iter().map(|x| x.0).sum::<f64>()).abs() < 0.5, "{b}: {v:?}"); told += 1; }
            for e in &s.exits { if e.soldM.0 == s.month.0 { sold.push(e.bbl.clone()); } }
        });
    }
    with_held(|s| {
        assert!(bought > 0 && told > 0, "{bought} bought, {told} appraisals told");
        let years = s.nwYears.clone().unwrap();
        for y in &years { assert_eq!(total(y), y.nw1.0 - y.nw0.0, "the year to {}", y.to.0); }
        let now = worth(s);
        let all = lots::with_parcels(|p| nwwhy::read(s, p, 0.0, s.month.0));
        assert_eq!(all["nw1"].as_f64().unwrap(), now.round());
        assert_eq!(all["by"].as_array().unwrap().iter().map(|x| x.as_f64().unwrap()).sum::<f64>(), all["nw1"].as_f64().unwrap() - all["nw0"].as_f64().unwrap());
        assert_eq!(all["from"].as_f64().unwrap(), years[0].from.0);
        let (a, b) = (s.month.0 - 5.0, s.month.0 - 2.0);
        let part = lots::with_parcels(|p| nwwhy::read(s, p, a, b));
        assert_eq!(part["nw0"].as_f64().unwrap(), s.nwHistory[s.nwHistory.len() - 6].0);
        assert_eq!(part["nw1"].as_f64().unwrap(), s.nwHistory[s.nwHistory.len() - 3].0);
    });
}

fn live(s: &mut GameState) -> Vec<f64> {
    let r = lots::with_parcels(|p| nwwhy::read(s, p, s.month.0, s.month.0 + 1.0));
    let by: Vec<f64> = r["by"].as_array().unwrap().iter().map(|x| x.as_f64().unwrap()).collect();
    assert_eq!(by.iter().sum::<f64>(), r["nw1"].as_f64().unwrap() - r["nw0"].as_f64().unwrap(), "does not add up: {by:?}");
    by
}
const VALUES: usize = 2;
const LOANS: usize = 3;
const DEALS: usize = 5;
const PARTNERS: usize = 6;
const OVERHEAD: usize = 8;
const DEPOSITS: usize = 11;

/// BOOKS-a: half a building the fund paid for was a gain on "Sales against appraisal" and the same loss to the partners;
/// the closing costs are all there is to it. And selling it is the other way round.
#[test]
fn a_joint_purchase_is_no_gain() {
    hold("conserve-550991-m060.state.json.gz");
    let (bbl, ask) = with_held(|s| {
        let m = s.month.0;
        s.fundRaise = None;
        s.fund = Some(serde_json::from_value(json!({ "raisedM": m, "size": 60e6, "called": 0, "cash": 50e6, "uncalled": 10e6, "gpCommit": 0, "ffCommit": 0,
            "distributed": 0, "promotePaid": 0, "prefAccrued": 0, "investEndM": m + 40.0, "lifeEndM": m + 90.0, "pref": 0.08, "promote": 0.20 })).unwrap());
        s.fundSplit = Some(engine_rs::state::JsNum(0.5));
        s.cash.0 += 20e6;
        lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            s.listings.iter().find(|l| l.halfBuilt.is_none() && l.ask.0 < 9e6 && lots::resolve_rec(p, s, &mut snap, &l.bbl).is_some_and(|r| r.bldgArea.0 > 0.0)).map(|l| (l.bbl.clone(), l.ask.0)).expect("a building for sale")
        })
    });
    record();
    let said = act("executePurchase", json!([bbl, ask, "cash", false, 1]));
    with_held(|s| {
        assert_eq!(s.holdings.get(&bbl).unwrap_or_else(|| panic!("{said}")).fundShare.map(|x| x.0), Some(0.5));
        let by = live(s);
        assert!(by[DEALS].abs() < 0.05 * ask && by[PARTNERS].abs() < 0.05 * ask, "bought for {ask}: {by:?}");
    });
    // a paydown on its loan, most of it the fund's money, is no gain: the loan falls by what the two of you paid
    with_held(|s| {
        let m = s.month.0;
        s.holdings.get_mut(&bbl).unwrap().loan = serde_json::from_value(json!({ "product": "savings", "principal": 1e6, "balance": 1e6, "ratePct": 6, "amortYears": 30, "monthlyPmt": 5000, "maturityM": m + 100.0,
            "spread": 2, "originM": m - 60.0, "ioUntilM": 0, "minDSCR": 0, "maxLTV": 9, "sweep": false, "cleanQs": 0 })).unwrap();
    });
    record();
    let paid = act("paydownLoan", json!([bbl, 4e5]));
    with_held(|s| {
        assert!(s.holdings.get(&bbl).unwrap().loan.val().unwrap().balance.0 < 6.1e5, "{}", &paid[..paid.len().min(300)]);
        let by = live(s);
        assert!(by[LOANS] <= 0.0 && by[LOANS] > -2e4 && by[PARTNERS].abs() < 2e4, "$400K paid down: {by:?}");
        s.holdings.get_mut(&bbl).unwrap().loan = engine_rs::state::Nullable::Null;
    });
    // and sold at half of what was paid, from a mark that has it: the building's loss is half its price, and half of that the fund's
    record();
    let firms: Vec<(String, String)> = with_held(|s| s.rivals.iter().filter(|r| r.failedM.is_none()).map(|r| (r.id.clone(), r.name.clone())).collect());
    let mut said = String::new();
    // (whichever firm would have it at that)
    for (id, name) in firms {
        with_held(|s| s.holdings.get_mut(&bbl).unwrap().sale = Some(serde_json::from_value(json!({ "ask": ask, "listedM": 0, "offer": { "price": (ask / 2.0).round(), "expiresM": 999, "from": name, "firmId": id, "contract": true, "held": true } })).unwrap()));
        said = act("acceptSaleOffer", json!([bbl]));
        if with_held(|s| s.holdings.get(&bbl).is_none()) { break; }
    }
    with_held(|s| {
        assert!(s.holdings.get(&bbl).is_none(), "{said}");
        let by = live(s);
        assert!((by[DEALS] + 0.5 * ask).abs() < 0.08 * ask && (by[PARTNERS] - 0.25 * ask).abs() < 0.05 * ask, "{ask} sold for half: {by:?}");
    });
}

/// BOOKS-e: a lost deposit was in the G&A.
#[test]
fn a_lost_deposit_has_its_line() {
    hold("conserve-550991-m060.state.json.gz");
    record();
    with_held(|s| {
        let bbl = s.listings[0].bbl.clone();
        s.cash.0 -= 145_000.0;
        engine_rs::month::fund::log_books(s, "bought", 145_000.0);
        s.talks.get_or_insert_with(engine_rs::state::JsMap::new).set(&bbl, serde_json::from_value(json!({ "bbl": bbl, "sellerKind": "local", "sellerName": "x", "yourPrice": 3e6, "theirPrice": 3e6, "round": 1,
            "maxRounds": 3, "openedM": s.month.0, "note": "", "agreed": true, "agreedPrice": 3e6, "closeByM": s.month.0 + 2.0, "deposit": 145_000 })).unwrap());
    });
    let bbl = with_held(|s| s.listings[0].bbl.clone());
    act("walkAway", json!([bbl]));
    with_held(|s| { let by = live(s); assert_eq!((by[DEPOSITS], by[OVERHEAD]), (-145_000.0, 0.0), "{by:?}"); });
}

/// BOOKS-d: a building sold under its appraisal kept the appraisal until the closing, and January could raise it again.
#[test]
fn a_signed_price_is_what_it_is_worth() {
    hold("conserve-550991-m060.state.json.gz");
    record();
    let sign = |s: &mut GameState, bbl: &str, price: f64| {
        s.holdings.get_mut(bbl).unwrap().sale = Some(serde_json::from_value(json!({ "ask": price, "listedM": s.month.0, "offer": { "price": price, "expiresM": s.month.0 + 14.0, "from": "x", "firmId": "nobody", "contract": true } })).unwrap());
    };
    let (bbl, price) = with_held(|s| {
        let nw = worth(s);
        let (bbl, v) = s.holdings.0.iter().find(|(_, h)| h.fundOwned.is_none() && h.jv.is_none() && h.yrApprV.is_some_and(|v| v.0 > 1e5)).map(|(b, h)| (b.to_string(), h.yrApprV.unwrap().0)).unwrap();
        // (low enough that no January puts the appraisal under it)
        let price = (v * 0.5).round();
        sign(s, &bbl, price);
        assert!((nw - worth(s) - (v - price)).abs() < 1.0, "the mark did not move to the price");
        let by = live(s);
        assert!((by[DEALS] + v - price).abs() < 1.5 && by[VALUES] == 0.0, "{by:?}");
        // the buyer goes: what the signing took comes back on the same line
        s.holdings.get_mut(&bbl).unwrap().sale = None;
        assert_eq!((live(s)[DEALS], worth(s)), (0.0, nw));
        // a lender still reads the appraisal
        sign(s, &bbl, price);
        lots::with_parcels(|p| {
            let h = s.holdings.get(&bbl).unwrap().clone();
            let mut dv = engine_rs::month::streetmonth::DeskViews::new(p);
            assert_eq!(engine_rs::month::credit::owned_holding_value(s, &mut dv, p, &mut lots::TownSnap::new(s, p), &h), v);
        });
        (bbl, price)
    });
    let mut januaries = 0;
    for _ in 0..13 {
        month();
        with_held(|s| {
            let h = s.holdings.get(&bbl).expect("still yours").clone();
            assert!(h.sale.as_ref().and_then(|x| x.offer.as_ref()).is_some_and(|o| o.contract == Some(true)), "month {}: the contract is gone", s.month.0);
            let carried = lots::with_parcels(|p| {
                let mut dv = engine_rs::month::streetmonth::DeskViews::new(p);
                engine_rs::month::credit::carried_value(s, &mut dv, p, &mut lots::TownSnap::new(s, p), &h).0
            });
            assert_eq!(carried, price, "month {}", s.month.0);
            if s.month.0 % 12.0 == 0.0 {
                januaries += 1;
                let row = s.nwMonths.as_ref().unwrap().last().unwrap().clone();
                let v = row.deeds.get(&bbl).cloned().unwrap_or_default();
                // January's appraisal and what the contract takes off it leave the building where it was, and its causes add up
                assert!((v[VALUES].0 + v[DEALS].0).abs() < 1.5, "{v:?}");
                if v.len() > 7 { assert!((v[VALUES].0 - v[7..].iter().map(|x| x.0).sum::<f64>()).abs() < 1.5, "{v:?}"); }
            }
        });
    }
    assert_eq!(januaries, 1);
}

/// BOOKS-c: the two years the town's flats live before the game opens were booked in the first month of the record.
#[test]
fn the_first_day_has_nothing_to_explain() {
    hold("conserve-550991-m060.state.json.gz");
    let h = with_held(|s| s.holdings.0.iter().next().map(|(_, h)| h.clone()).expect("a building"));
    hold("conserve-550991-m000.state.json.gz");
    with_held(|s| {
        let blocks: Vec<String> = s.econ.flatRolls.as_ref().unwrap().keys().take(40).map(|b| b.to_string()).collect();
        for b in blocks { s.holdings.set(&b, engine_rs::state::types::Holding { bbl: b.clone(), ..h.clone() }); }
    });
    record();
    with_held(|s| lots::with_parcels(|p| engine_rs::creation::first::grow_opening_households(s, p)));
    with_held(|s| assert!(s.nwMark.as_ref().unwrap().flow.0.is_empty(), "booked before the first day: {:?}", s.nwMark.as_ref().unwrap().flow.0));
}

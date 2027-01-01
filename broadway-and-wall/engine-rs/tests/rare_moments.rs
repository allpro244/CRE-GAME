//! THE MONTHS NOBODY HAD PLAYED (FINDINGS_NEW_BREAKAGES.md, part three): a building taken by a lender or by creditors is
//! said the month it goes and warned of the month before, a credit line that pays the bills is said, and a fund with
//! nothing left to own is closed.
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
/// The saved town in its tenth year, money in hand and every building for sale bought for cash.
fn town() -> Vec<String> {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e8));
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    list.into_iter().filter(|(b, px)| act("executePurchase", json!([b, px, "cash", true, 1])).is_ok()).map(|x| x.0).collect()
}
fn rows() -> Vec<Item> { look(|s| { let mut c = s.clone(); lots::with_parcels(|p| attention::attention_items(&mut c, Some(p))) }) }
fn row(head: &str) -> Option<Item> { rows().into_iter().find(|a| a.key.starts_with(head)) }

/// One building of yours on a loan it cannot pay, already filed on, with the auction this July; nothing else, no cash.
fn on_the_steps() -> String {
    let mine = town();
    look(|s| {
        let loan = s.holdings.0.iter().find_map(|(_, h)| h.loan.val().cloned()).expect("a loan to copy");
        let bbl = mine[0].clone();
        let (m, cost) = (s.month.0, s.holdings.get(&bbl).unwrap().costBasis.0);
        let others: Vec<String> = s.holdings.keys().filter(|b| **b != *bbl).map(|b| b.to_string()).collect();
        for b in others { s.holdings.remove(&b); s.developments.remove(&b); }
        s.workouts = Some(serde_json::from_value(json!({ bbl.clone(): { "bbl": bbl, "lender": "First Harbor Bank", "startM": m - 10.0, "stage": "foreclosure", "cause": "arrears",
            "cure": 9e6, "decideM": m + 6.0, "asks": 0, "missedMs": 0, "saleM": m + 6.0 } })).unwrap());
        let h = s.holdings.get_mut(&bbl).unwrap();
        h.tenants.clear();
        let mut l = loan;
        l.balance = JsNum(cost * 3.0); l.principal = l.balance; l.monthlyPmt = JsNum(cost * 0.01); l.maturityM = JsNum(m + 60.0);
        l.recourse = Some(true); l.arrearsMs = Some(JsNum(9.0)); l.pastDue = Some(JsNum(9e6)); l.holder = Some("First Harbor Bank".into()); l.holderFirmId = None;
        h.loan = engine_rs::state::Nullable::Val(l);
        h.mezz = None;
        s.fund = None; s.facility = None; s.loc.balance = JsNum(0.0);
        s.cash = JsNum(-1e5); s.insolventMs = JsNum(-60.0); s.underwaterMs = Some(JsNum(-60.0));
        bbl
    })
}

#[cfg_attr(test, test)]
fn an_auction_is_warned_of_and_said() {
    let bbl = on_the_steps();
    assert!(row("arrears:").is_none(), "\"N payments missed, forecloses after 3\" beside a lender that has filed");
    let (mut warned, mut was) = (false, 0.0);
    for _ in 0..9 {
        if look(|s| s.holdings.get(&bbl).is_none()) { break; }
        warned |= row("workout:").is_some_and(|x| x.key.ends_with(":last") && x.critical == Some(true));
        was = look(|s| s.cash.0);
        month();
    }
    assert!(look(|s| s.holdings.get(&bbl).is_none()), "no auction in nine months");
    assert!(warned, "nothing said the month before the auction");
    let taken = row("taken:").expect("the building went without a word");
    assert_eq!(taken.critical, Some(true), "it does not stop the clock");
    assert!(taken.label.starts_with("First Harbor Bank foreclosed on") && taken.label.contains("at a cost of"), "{}", taken.label);
    let (left, cash) = look(|s| (s.exits.last().unwrap().takenCash.unwrap().0, s.cash.0));
    assert!(left < -1e3 && (cash - was - left).abs() < 3e4, "{left} charged, and cash went from {was} to {cash}");
    month();
    assert!(row("taken:").is_none(), "said for one month only");
}

#[cfg_attr(test, test)]
fn what_creditors_take_is_said() {
    let mine = town();
    look(|s| { s.fund = None; s.cash = JsNum(-1e4); s.insolventMs = JsNum(4.0); s.workouts = None;
        s.facility = None; s.loc.balance = JsNum(0.0);
        for (_, h) in s.holdings.0.iter_mut() { h.loan = engine_rs::state::Nullable::Null; h.mezz = None; h.tenants.clear(); h.sale = None; }
        let keep = &mine[..2];
        let others: Vec<String> = s.holdings.keys().filter(|b| !keep.contains(&b.to_string())).map(|b| b.to_string()).collect();
        for b in others { s.holdings.remove(&b); s.developments.remove(&b); } });
    let first = row("cash").expect("cash below zero is not said");
    look(|s| { s.insolventMs = JsNum(5.0); s.cash = JsNum(-9e7); });
    let last = row("cash").unwrap();
    assert_ne!(first.key, last.key, "it is said once, and not again the month before");
    month();
    let taken = row("taken:").expect("creditors took a building without a word");
    assert!(taken.label.starts_with("Your creditors took") && taken.label.contains("left to you"), "{}", taken.label);
    look(|s| { for b in mine.iter() { s.holdings.remove(b); } s.exits.clear(); s.insolventMs = JsNum(4.0); s.cash = JsNum(-1.0); });
    assert!(row("cash").unwrap().label.contains("The game ends in 2 months"), "{}", row("cash").unwrap().label);
}

/// The firm's cash flow made `month` dollars a month, by the payment on a loan of its first building.
fn clears(s: &mut GameState, month: f64) {
    let b = s.holdings.keys().next().unwrap().to_string();
    let m = s.month.0;
    s.holdings.get_mut(&b).unwrap().loan = serde_json::from_value(json!({ "product": "savings", "principal": 1, "balance": 1, "ratePct": 6, "amortYears": 30, "monthlyPmt": 0, "maturityM": m + 90.0,
        "spread": 2, "originM": m - 5.0, "ioUntilM": 0, "minDSCR": 0, "maxLTV": 9, "sweep": false, "cleanQs": 0 })).unwrap();
    let now = lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p); attention::firm_cash_flow(s, p, &mut sn) });
    s.holdings.get_mut(&b).unwrap().loan.val_mut().unwrap().monthlyPmt = JsNum(now - month);
}

#[cfg_attr(test, test)]
fn a_line_that_pays_the_bills_is_said() {
    town();
    look(|s| {
        s.fund = None;
        s.cash = JsNum(0.0);
        s.loc.balance = JsNum(2e5);
        let m = s.month.0;
        s.booksMonthly = Some((0..12).map(|k| serde_json::from_value(json!({ "m": m - 11.0 + k as f64, "noi": 10_000, "debtSvc": 35_000, "leasing": 0, "capex": 0, "dev": 0, "taxes": 5_000,
            "bought": 0, "sold": 0, "ga": 1_000, "interest": 0 })).unwrap()).collect());
        clears(s, 10_000.0 - 35_000.0 - 1_000.0);
    });
    let on = row("cash-line").expect("the line pays the bills and nothing says so");
    assert!(on.label.contains("$31K/mo"), "{}", on.label);
    // a quiet month's $167 against a line of millions is no "610 years" (FINDINGS_NEWCOMER.md)
    look(|s| clears(s, 5_000.0 - 167.0));
    let small = row("cash-line").unwrap().label;
    assert!(small.ends_with("left on it, drawn at $167/mo"), "{small}");
    look(|s| clears(s, 10_000.0 - 35_000.0 - 1_000.0));
    // (the line's room is worked out on the buildings: with it nearly full the row stops the clock)
    let left = look(|s| { let mut c = s.clone(); lots::with_parcels(|p| { let mut dv = engine_rs::month::streetmonth::DeskViews::new(p); let mut sn = lots::TownSnap::new(&c, p); engine_rs::month::credit::loc_available(&mut c, &mut dv, p, &mut sn) }) });
    assert_eq!(on.critical, if left <= 31_000.0 * 13.0 { Some(true) } else { None }, "{left} left");
    look(|s| s.loc.balance = JsNum(2e5 + left - 5e4));
    assert!(row("cash-line:last").is_some_and(|x| x.critical == Some(true)), "a month and a half of it left, and it does not stop the clock");
    look(|s| { s.loc.balance = JsNum(2e5); s.cash = JsNum(5e5); });
    assert!(row("cash-line").is_none(), "with cash in hand it is not");
}

#[cfg_attr(test, test)]
fn a_fund_with_nothing_left_is_closed() {
    town();
    let put = |deposit: bool| look(|s| {
        let m = s.month.0;
        s.fundRaise = None;
        s.fund = Some(serde_json::from_value(json!({ "raisedM": m - 62.0, "size": 10_300_000, "called": 2_806_750, "cash": 40_000, "uncalled": 7_493_250, "gpCommit": 309_000, "ffCommit": 0,
            "distributed": 0, "promotePaid": 0, "prefAccrued": 0, "investEndM": m - 2.0, "lifeEndM": m + 58.0, "pref": 0.08, "promote": 0.20, "mgmtFee": 0.0125 })).unwrap());
        if let Some(t) = s.talks.as_mut() { for (_, t) in t.0.iter_mut() { t.fundDeposit = None; if deposit { t.fundDeposit = Some(JsNum(1.0)); } } }
    });
    put(false);
    month();
    look(|s| {
        let f = s.fund.as_ref().and_then(|f| f.val()).unwrap();
        assert_eq!(f.settled, Some(true), "past its time to buy, with no building, it stayed open");
        assert!(f.called.0 < 2_830_000.0 && f.cash.0 == 0.0, "called {}, cash {}", f.called.0, f.cash.0);
        assert_eq!(s.fundHistory.as_ref().unwrap().last().unwrap().closedM.0, s.month.0);
    });
    // a fund short of its bills is said again in the last month it can be saved
    put(false);
    let short = |ago: f64| { look(|s| { let m = s.month.0; if let Some(engine_rs::state::Nullable::Val(f)) = s.fund.as_mut() { f.cash = JsNum(-5e4); f.uncalled = JsNum(0.0); f.shortM = Some(JsNum(m - ago)); } }); row("fund-short:").unwrap().key };
    assert!(!short(0.0).ends_with(":last"));
    assert!(short(2.0).ends_with(":last"), "said once, three months before its investors take it");
}

/// A job of yours, a third built, whose lender has just failed: another takes it over next month.
fn a_job_unpaid(lender: &str) -> String {
    let mine = town();
    look(|s| {
        let lot = mine[0].clone();
        let m = s.month.0;
        for b in mine.iter().skip(1) { s.holdings.remove(b); }
        s.fund = None;
        s.holdings.get_mut(&lot).unwrap().tenants.clear();
        s.developments.0.clear();
        s.developments.set(&lot, serde_json::from_value(json!({ "bbl": lot, "use": "multifamily", "mix": { "multifamily": 1 }, "sf": 61300, "floors": 8, "coverage": 0.7, "costTotal": 7_600_000, "hardCost": 6_100_000,
            "contract": "gmp", "contingency": 424_000, "contingencyUsed": 0, "landBasis": 760_000, "lender": lender, "commitment": 5_785_000, "drawn": 0, "loanBalance": 0, "interestReserve": 533_000,
            "reserveUsed": 0, "leaseUpReserve": 87_000, "equityBudget": 2_329_000, "equitySpent": 1_281_000, "equityPrefunded": 1_281_000, "piped": true, "ratePct": 7.82, "startM": m - 4.0, "deliverM": m + 17.0,
            "baseMonths": 21, "signed": [], "events": 0, "setbackLog": [], "repudiatedM": m, "replaceM": m + 1.0 })).unwrap());
        s.cash = JsNum(2e7);
        lot
    })
}

#[cfg_attr(test, test)]
fn a_failed_construction_lender_is_said_and_the_next_asks_least_of_you() {
    let lot = a_job_unpaid("Cordage Debt Partners");
    // (just begun, so that no lender's loan finishes it on the equity he planned)
    look(|s| { let m = s.month.0; let d = s.developments.get_mut(&lot).unwrap(); (d.startM, d.deliverM) = (JsNum(m), JsNum(m + 21.0)); });
    assert!(row("job-short").is_none(), "with $20M in hand it is not short");
    look(|s| s.cash = JsNum(1e5));
    assert!(row("job-short").is_some_and(|x| x.critical == Some(true) && x.label.contains("more of your cash to finish")), "a job it cannot finish, and no word");
    look(|s| s.cash = JsNum(2e7));
    let row0 = row("job-lender:").expect("the lender stopped paying and nothing says so");
    assert!(row0.critical == Some(true) && row0.label.contains("stopped paying"), "{}", row0.label);
    // (as they lend the day it is taken over: by the end of the month they have made other loans, and lend more or less)
    let quotes = look(|s| {
        s.month.0 += 1.0;
        let d = s.developments.get(&lot).unwrap();
        let quotes = engine_rs::month::devdesk::construction_quotes(s, &engine_rs::month::devdesk::asker(s, Some(engine_rs::month::devdesk::YOU)), &d.mix, d.costTotal.0);
        engine_rs::month::devmonth::tick_developments(s);
        quotes
    });
    look(|s| {
        let d = s.developments.get(&lot).unwrap();
        assert!(d.repudiatedM.is_none(), "no lender took it over");
        let took = d.lender.clone().unwrap();
        // what each open desk's loan would have left for the owner to pay, past the equity he planned
        let more = |ltc: f64, rate: f64| { let g = ltc * d.costTotal.0; let left = d.costTotal.0 - (g - engine_rs::month::devdesk::reserve_for(g, rate, d.deliverM.0 - s.month.0)) - 2_329_000.0; left.max(0.0) };
        let open: Vec<(String, f64)> = quotes.iter().filter(|q| q.open && q.lender != "Cordage Debt Partners").map(|q| (q.lender.to_string(), more(q.ltc_max, q.rate_pct))).collect();
        println!("{took} of {open:?}");
        let best = open.iter().map(|x| x.1).fold(f64::INFINITY, f64::min);
        let his = open.iter().find(|x| x.0 == took).unwrap().1;
        // (no bank runs out of room for you: it sells the part it cannot keep, so they differ by what each lends of the cost)
        assert!(open.len() >= 2 && open.iter().any(|x| x.1 > best + 3e5), "every desk lends alike: nothing is tested, {open:?}");
        assert!(his <= best + 1e5, "{took} leaves the owner {his} to pay where another left {best}");
    });
    assert!(row("job-loan:").is_some_and(|x| x.label.contains("took over the construction loan")), "nobody says who lends now");
}

/// A firm that closes with a job half up: its receiver sells the lot, frame and all, and goes on until somebody buys. It was listed
/// for six months with no receiver named, so nobody renewed it and it stood a month off the market (seed 1111, month 51).
#[cfg_attr(test, test)]
fn a_closed_firms_stalled_job_is_its_receivers_to_sell() {
    town();
    let jobs: Vec<(String, String, String)> = look(|s| s.cityJobs.iter().flatten().filter(|j| j.orphaned != Some(true)).filter_map(|j| {
        let r = s.rivals.iter().find(|r| Some(&r.id) == j.firmId.as_ref() && r.failedM.is_none() && r.bbls.iter().any(|b| *b == j.bbl))?;
        Some((j.bbl.clone(), r.id.clone(), r.name.clone()))
    }).collect());
    assert!(!jobs.is_empty(), "no firm is building in the saved town");
    let s0 = look(|s| s.clone());
    let (mut seen, mut bare) = (0, Vec::new());
    for (lot, id, name) in jobs.iter().take(6) {
        look(|s| {
            *s = s0.clone();
            s.listings.retain(|l| l.bbl != *lot);
            let m = s.month;
            s.cityJobs.as_mut().unwrap().iter_mut().filter(|j| j.firmId.as_ref() == Some(id)).for_each(|j| j.orphaned = Some(true));
            let r = s.rivals.iter_mut().find(|r| r.id == *id).unwrap();
            (r.failedM, r.bbls, r.cash) = (Some(m), vec![lot.clone()].into(), JsNum(0.0));
        });
        engine_rs::month::heldviews::new_hold(); actions::drop_copy();
        month();
        look(|s| if let Some(l) = s.listings.iter().find(|l| l.bbl == *lot) {
            seen += 1;
            if l.receiverFor.as_ref() != Some(name) || l.halfBuilt.is_none() { bare.push(format!("{lot}: receiver {:?}, frame {}", l.receiverFor, l.halfBuilt.is_some())); }
        });
    }
    assert!(seen > 0, "none of {} came to the market", jobs.len());
    assert!(bare.is_empty(), "for sale with nobody to renew it: {}", bare.join("; "));
}

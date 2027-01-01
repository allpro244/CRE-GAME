//! OPEN ITEMS SAY WHAT IS TRUE (docs/many-players/FINDINGS_DETAIL.md RIVAL-NEWS-b, FORECLOSE-DATE, LOTS-COMPANY, CASHBAR-a,
//! CASHBAR-d): who offers you a building, the date a lender can act, what a company owns and costs today, and a credit line
//! that one cheque does not empty.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::attention::{self, Item};
use engine_rs::month::{credit, econ::month_label, lots, streetmonth::DeskViews, takeprivate, with_held};
use engine_rs::state::types::{AssetClass, GameState};
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
/// The saved town in its tenth year, money in hand and every building for sale bought for cash.
fn town() -> Vec<String> {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e8));
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    list.into_iter().filter(|(b, px)| {
        let out = actions::act_held("executePurchase", &json!([b, px, "cash", true, 1]).to_string()).unwrap();
        let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
        head["err"].as_str().is_none()
    }).map(|x| x.0).collect()
}
/// The rows of the held state as `edit` leaves it.
fn rows(edit: impl FnOnce(&mut GameState)) -> Vec<Item> {
    look(|s| {
        let mut c = s.clone();
        edit(&mut c);
        credit::loc_memo_clear();
        let out = lots::with_parcels(|p| attention::attention_items(&mut c, Some(p)));
        credit::loc_memo_clear();
        out
    })
}
fn row(head: &str, edit: impl FnOnce(&mut GameState)) -> Option<Item> { rows(edit).into_iter().find(|a| a.key.starts_with(head)) }

#[cfg_attr(test, test)]
fn a_firm_in_trouble_is_named_with_its_price() {
    town();
    let it = row("firm-offer:", |s| {
        let m = s.month.0;
        let b = s.rivals.iter().find_map(|r| r.bbls.first().cloned()).unwrap();
        s.listings = serde_json::from_value(json!([{ "bbl": b, "ask": 1.25e6, "listedM": m, "expiresM": m + 8.0, "earlyUntilM": m + 2.0, "quietFrom": "Ingersoll Investors" }])).unwrap();
        s.buyBox = None;
        s.cash = JsNum(5e6);
    }).expect("the offer has no row");
    assert!(it.label.starts_with("Ingersoll Investors needs cash and offers you ") && it.label.contains("$1.25M"), "{}", it.label);
}

#[cfg_attr(test, test)]
fn a_matured_loan_says_when_its_lender_can_act() {
    let b = town()[0].clone();
    let file_of = |cause: &'static str, pmt: f64, cure: f64| { let b = b.clone(); row("workout:", move |s| {
        let m = s.month.0;
        s.cash = JsNum(5e6);
        s.loc.balance = JsNum(0.0);
        s.holdings.get_mut(&b).unwrap().loan = serde_json::from_value(json!({ "product": "savings", "principal": 2.4e6, "balance": 2.4e6, "ratePct": 6, "amortYears": 30, "monthlyPmt": pmt, "maturityM": m - 3.0,
            "spread": 2, "originM": m - 60.0, "ioUntilM": 0, "minDSCR": 0, "maxLTV": 9, "sweep": false, "cleanQs": 0 })).unwrap();
        s.workouts = Some(serde_json::from_value(json!({ (b.as_str()): { "bbl": b, "lender": "Cordage Debt Partners", "stage": "notice", "cause": cause, "startM": m - 3.0, "decideM": m + 1.0, "cure": cure, "asks": 0, "missedMs": 0 } })).unwrap());
    }).unwrap() };
    let file = |cause, pmt| file_of(cause, pmt, 2.4e6);
    let by = look(|s| month_label(s.month.0 + 8.0));
    let it = file("balloon", 15e3);
    assert!(it.label.contains(&format!("by {by}")) && it.label.contains("Sooner if a payment is missed") && it.key.ends_with(":met") && it.critical == Some(true), "{} {}", it.key, it.label);
    let it = file("covenant", 15e3);
    assert!(it.label.contains("if a payment is missed") && !it.label.contains("within"), "{}", it.label);
    // its tests pass again: it wanted "$0 paid down" and stopped the clock for it
    let it = file_of("covenant", 15e3, 0.0);
    assert!(it.label.contains("closes the file after 2 good quarters") && !it.label.contains('$') && it.critical.is_none() && it.soft == Some(true), "{}", it.label);
    let it = file("balloon", 1e12);
    let now = look(|s| month_label(s.month.0));
    assert!(it.label.contains(&format!("by {now}, or it can foreclose")), "{}", it.label);
}

/// ONE DATE FOR A DEFAULT: an auction called off by an extension stood in Open items as the month the loan was due, while the
/// Debt page had the extension's end; and a lender who filed again two years later said so in the news alone.
#[cfg_attr(test, test)]
fn a_default_has_one_date() {
    let b = town()[0].clone();
    let m = look(|s| s.month.0);
    let file = |x: Value| { let b = b.clone(); move |s: &mut GameState| {
        s.cash = JsNum(-5e6);
        s.loc.balance = JsNum(1e9);
        s.holdings.get_mut(&b).unwrap().loan = serde_json::from_value(json!({ "product": "savings", "principal": 2.4e6, "balance": 2.4e6, "ratePct": 6, "amortYears": 30, "monthlyPmt": 15e3, "maturityM": m - 10.0,
            "spread": 2, "originM": m - 60.0, "ioUntilM": 0, "minDSCR": 0, "maxLTV": 9, "sweep": false, "cleanQs": 0 })).unwrap();
        let mut w = json!({ "bbl": b, "lender": "Cordage Debt Partners", "stage": "notice", "cause": "balloon", "startM": m - 10.0, "decideM": m + 5.0, "cure": 2.4e6, "asks": 0, "missedMs": 0 });
        for (k, v) in x.as_object().unwrap() { w[k] = v.clone(); }
        s.workouts = Some(serde_json::from_value(json!({ (b.as_str()): w })).unwrap());
    } };
    // an extension runs to its own date, whatever auction was on file before it
    let it = row("workout:", file(json!({ "stage": "forbearance", "decideM": m + 11.0, "saleM": m }))).unwrap();
    assert!(it.label.contains(&month_label(m + 11.0)) && !it.label.contains(&month_label(m)), "{}", it.label);
    // a year past its date the lender files whatever month its notice named
    let it = row("workout:", file(json!({}))).unwrap();
    assert!(it.label.contains(&format!("by {}", month_label(m + 1.0))), "{}", it.label);
    let it = row("workout:", file(json!({ "stage": "foreclosure", "decideM": m + 20.0, "saleM": m + 20.0, "wasSaleM": m - 4.0 }))).unwrap();
    assert!(it.label.contains(&format!("Auction {}, moved from {}", month_label(m + 20.0), month_label(m - 4.0))), "{}", it.label);
    let it = row("workout:", file(json!({ "stage": "foreclosure", "decideM": m + 20.0, "saleM": m + 20.0, "wasSaleM": m + 20.0 }))).unwrap();
    assert!(!it.label.contains("moved"), "{}", it.label);
    // missed payments, and the money for the next one: the lender waits, and no date is named
    let arrears = file(json!({ "cause": "arrears", "cure": 4e4 }));
    let it = row("workout:", move |s| { arrears(s); (s.cash, s.loc.balance) = (JsNum(5e6), JsNum(0.0)); }).unwrap();
    assert!(it.label.contains("$40K of missed payments") && it.label.contains("if a payment is missed"), "{}", it.label);
    // and the page's read is the same date
    look(|s| file(json!({}))(s));
    let head: Value = serde_json::from_str(actions::act_held("workoutHead", &json!([b]).to_string()).unwrap().split('\u{1}').nth(1).unwrap()).unwrap();
    assert_eq!((head["m"].as_f64(), head["pays"].as_bool()), (Some(m + 2.0), Some(false)));
}

#[cfg_attr(test, test)]
fn a_company_is_offered_for_what_it_owns_at_todays_price() {
    town();
    // a firm that owns lots, buildings too where there is one
    let (id, lots_n, blds, ask) = look(|s| lots::with_parcels(|p| {
        let mut sn = lots::TownSnap::new(s, p);
        let mut firms: Vec<(String, usize, usize)> = s.rivals.iter().filter(|r| r.failedM.is_none()).map(|r| {
            let l = r.bbls.iter().filter(|b| lots::resolve_rec(p, s, &mut sn, b).is_some_and(|x| x.class == AssetClass::Land) && takeprivate::job_on(s, &r.id, b).is_none()).count();
            (r.id.clone(), l, r.bbls.len() - l)
        }).filter(|x| x.1 > 0).collect();
        firms.sort_by_key(|x| std::cmp::Reverse(x.2.min(1) * 100 + x.1));
        let f = firms[0].clone();
        let q = takeprivate::quote_now(s, p, &f.0).unwrap();
        (f.0, f.1, f.2, q.ask)
    }));
    let who = id.clone();
    let it = row("take-private:", move |s| {
        let m = s.month.0;
        let mut tp = serde_json::to_value(&s.takePrivate).unwrap();
        if tp.is_null() { tp = json!({}); }
        tp["offer"] = json!({ "firmId": who, "name": "Prosper Ridge Group", "m": m - 3.0, "expiresM": m + 1.0, "ask": 1.0, "why": "" });
        s.takePrivate = serde_json::from_value(tp).unwrap();
    }).unwrap();
    println!("{} ({lots_n} lots, {blds} buildings)", it.label);
    assert!(it.label.contains(&format!("{lots_n} vacant lot")) && (blds == 0 || it.label.contains(&format!("{blds} building"))), "{}", it.label);
    assert!(it.label.contains(&engine_rs::month::demand::money(ask)), "{} is not today's {ask}", it.label);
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
fn one_cheque_is_no_drain_on_the_credit_line() {
    town();
    let books = |dev: f64, every: f64, rent: f64, line: f64| rows(move |s| {
        let m = s.month.0;
        let mut b = s.booksMonthly.as_ref().unwrap().last().unwrap().clone();
        (b.noi, b.interest, b.debtSvc, b.leasing, b.capex, b.dev, b.taxes, b.ga) = (JsNum(rent), JsNum(0.0), JsNum(0.0), JsNum(0.0), JsNum(0.0), JsNum(0.0), JsNum(0.0), JsNum(20_000.0));
        s.booksMonthly = Some((0..12).map(|i| { let mut x = b.clone(); x.m = JsNum(m - 11.0 + i as f64); if i == 11 { x.dev = JsNum(dev); x.capex = JsNum(dev); x.taxes = JsNum(dev); } if every > 0.0 { x.capex = JsNum(every); } x }).collect());
        s.cash = JsNum(2_000.0);
        s.loc.balance = JsNum(line);
        s.loc.parked = Some(JsNum(line));
        clears(s, rent - 20_000.0);
    });
    let with = |dev: f64, rent: f64, line: f64| books(dev, 0.0, rent, line);
    let has = |v: &[Item], h: &str| v.iter().any(|a| a.key.starts_with(h));
    let free = look(|s| { let mut c = s.clone(); c.loc.balance = JsNum(35_000.0); credit::loc_memo_clear(); let x = lots::with_parcels(|p| credit::loc_available(&mut c, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p))); credit::loc_memo_clear(); x });
    println!("{free} free on the line");
    assert!(free > 100_000.0, "the town has no credit line to test");
    assert!(!has(&with(300_000.0, 45_000.0, 35_000.0), "cash-line"), "one payment on works is projected as a monthly drain");
    assert!(has(&with(0.0, 5_000.0, 35_000.0), "cash-line"), "bills the rent does not cover are not said");
    assert!(has(&books(0.0, 60_000.0, 45_000.0, 35_000.0), "cash-line"), "works every month are a drain, and it is not said");
    // a game's second month: the points on the loans it opened with and a job on the works are no bills of every month, and
    // the rent that clears them is the top bar's (Town 61102: "drawn at $187K/mo" beside $1.08M a year)
    let opening = |clear: f64| rows(move |s| {
        let m = s.month.0;
        let mut b = s.booksMonthly.as_ref().unwrap().last().unwrap().clone();
        (b.noi, b.interest, b.debtSvc, b.leasing, b.capex, b.dev, b.taxes, b.ga) = (JsNum(0.0), JsNum(0.0), JsNum(200_000.0), JsNum(90_000.0), JsNum(300_000.0), JsNum(0.0), JsNum(0.0), JsNum(5_000.0));
        b.m = JsNum(m - 1.0);
        let mut c = b.clone();
        (c.m, c.noi, c.debtSvc) = (JsNum(m), JsNum(180_000.0), JsNum(90_000.0));
        s.booksMonthly = Some(vec![b, c]);
        s.cash = JsNum(2_000.0);
        s.loc.balance = JsNum(35_000.0);
        clears(s, clear);
    });
    assert!(!has(&opening(90_000.0), "cash-line"), "what was paid once at the start is read as every month's bill");
    assert!(has(&opening(-10_000.0), "cash-line"), "a firm that loses money from its first month is not told");
    // $35K still drawn, all of it parked, and the rest of the line free: that is not short of cash
    assert!(!has(&with(0.0, 45_000.0, 35_000.0), "cash-runway"), "paying the line down sets off a low cash warning");
}

#[cfg(not(test))]
fn main() { a_firm_in_trouble_is_named_with_its_price(); a_matured_loan_says_when_its_lender_can_act(); a_company_is_offered_for_what_it_owns_at_todays_price(); one_cheque_is_no_drain_on_the_credit_line(); }

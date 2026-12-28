//! THE BOOKS AND THE OPEN ITEMS, AGAINST WHAT A TESTER READ (Dec 2026): a lost deposit out of the G&A, a rate cap that is a
//! cost of the loan, plans a fund can no longer build, and a price that stands while you decide.
//!
//!   CARGO_PROFILE_TYPED_PANIC=unwind cargo test --profile typed --locked --features typed-state --test clock_and_books
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::attention;
use engine_rs::month::{credit, listings, lots, nwwhy, with_held};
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
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| { s.cash = JsNum(2e8); s.fund = None; s.talks = None; });
}
fn act(name: &str, args: Value) -> Value { serde_json::from_str(actions::act_held(name, &args.to_string()).unwrap().split('\u{1}').next().unwrap()).unwrap() }
fn plans() -> Option<String> {
    look(|s| { let mut c = s.clone(); credit::loc_memo_clear(); let v = lots::with_parcels(|p| attention::attention_items(&mut c, Some(p))); credit::loc_memo_clear(); v.into_iter().find(|a| a.key.starts_with("plans:")).map(|a| a.label) })
}
/// Net worth's causes since the last close: (loans, purchases and sales, lost deposits).
fn causes() -> (f64, f64, f64) {
    look(|s| {
        let m = s.month.0;
        let v = lots::with_parcels(|p| nwwhy::read(s, p, m - 1.0, m));
        let at = |k: &str| v["by"][nwwhy::CAUSES.iter().position(|c| *c == k).unwrap()].as_f64().unwrap();
        (at("loans"), at("deals"), at("deposits"))
    })
}
/// A mark struck today, so that what follows is all there is to say.
fn mark_today() { look(|s| lots::with_parcels(|p| nwwhy::start(s, p))); }

#[cfg_attr(test, test)]
fn a_lost_deposit_is_beside_the_ga() {
    town();
    let b = look(|s| s.listings[0].bbl.clone());
    look(|s| {
        let m = s.month.0;
        s.talks = Some(serde_json::from_value(json!({ (b.as_str()): { "bbl": b, "sellerKind": "local", "sellerName": "A seller", "round": 1, "maxRounds": 3, "note": "", "openedM": m, "theirPrice": 5e6, "yourPrice": 5e6, "agreed": true, "agreedPrice": 5e6,
            "deposit": 239_000, "closeByM": m + 2.0 } })).unwrap());
    });
    let ga = look(|s| s.books.last().unwrap().ga.0);
    act("walkAway", json!([b]));
    look(|s| {
        let (y, m) = (s.books.last().unwrap(), s.booksMonthly.as_ref().unwrap().last().unwrap());
        assert_eq!((y.ga.0 - ga, y.deposits.unwrap().0, m.deposits.unwrap().0), (239_000.0, 239_000.0, 239_000.0), "the ledger's G&A has it, and says how much of it it is");
        let yr = (s.month.0 / 12.0).floor();
        assert_eq!(s.pnl.as_ref().unwrap().iter().find(|e| e.yr.0 == yr).unwrap().deposits.unwrap().0, 239_000.0);
    });
}

#[cfg_attr(test, test)]
fn a_rate_cap_is_a_cost_of_the_loan() {
    town();
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    let loans: Vec<&'static str> = engine_rs::month::quote::products().filter(|p| p.floating && !p.mezz).map(|p| p.id).collect();
    let found = list.iter().flat_map(|(b, px)| loans.iter().map(move |l| (b, *px, *l))).find_map(|(b, px, l)| {
        let q = look(|s| lots::with_parcels(|p| engine_rs::month::buy::buy_quote(&mut s.clone(), p, b, px, l, 1.0)));
        (q.principal > 0.0 && q.cap_premium > 0.0).then_some((b.clone(), px, l, q))
    });
    let (b, px, l, q) = found.expect("no floating loan on offer in the town");
    mark_today();
    let out = act("executePurchase", json!([b, px, l, true, 1]));
    assert!(out["err"].is_null(), "{out}");
    let (loan, deals, _) = causes();
    println!("{l}: points {}, cap {}; loans {loan}, deals {deals}", q.points_fee, q.cap_premium);
    assert!((loan + q.points_fee + q.cap_premium).abs() <= 2.0, "the loan's costs are {} and the line says {loan}", q.points_fee + q.cap_premium);
}

#[cfg_attr(test, test)]
fn a_fund_past_its_buying_years_is_not_told_to_build() {
    town();
    let lot = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).find(|(b, _)| lots::with_parcels(|p| lots::resolve_rec_only(p, s, b)).is_some_and(|r| r.class.as_str() == "land"))).expect("no lot for sale");
    let out = act("executePurchase", json!([lot.0, lot.1, "cash", true, 1]));
    assert!(out["err"].is_null(), "{out}");
    let end = |left: f64| look(|s| {
        let m = s.month.0;
        s.fund = Some(serde_json::from_value(json!({ "raisedM": m - 40.0, "size": 10_300_000, "called": 2_806_750, "cash": 4_000_000, "uncalled": 3_493_250, "gpCommit": 309_000, "ffCommit": 0,
            "distributed": 0, "promotePaid": 0, "prefAccrued": 0, "investEndM": m + left, "lifeEndM": m + 58.0, "pref": 0.08, "promote": 0.20 })).unwrap());
        let h = s.holdings.get_mut(&lot.0).unwrap();
        (h.fundOwned, h.plansM) = (Some(true), Some(JsNum(m - 1.0)));
    });
    end(6.0);
    let by = look(|s| engine_rs::month::econ::month_label(s.month.0 + 6.0));
    let said = plans().expect("approved plans the fund can still build are not said");
    assert!(said.contains(&format!("until {by}")), "{said}");
    // a tenant signed for the lot waits longer than the fund may: the fund's date is the one to act by
    let label = look(|s| {
        let m = s.month.0;
        let mut c = s.clone();
        c.btsProspects = Some(serde_json::from_value(json!({ (lot.0.as_str()): { "name": "Heron Exhaust Systems", "sector": "logistics", "credit": 1, "use": "industrial", "sf": 6100, "rentPsf": 20, "termM": 120, "tiPsf": 0,
            "recovery": "nnn", "signedM": m, "startByM": m + 20.0 } })).unwrap());
        lots::with_parcels(|p| attention::attention_items(&mut c, Some(p))).into_iter().find(|a| a.key.starts_with("bts:")).expect("the tenant is not said").label
    });
    assert!(label.contains(&format!("Break ground by {by}")), "{label}");
    end(-1.0);
    assert_eq!(plans(), None, "it is told to break ground and the lot's page refuses");
    // your own lot has no such date
    look(|s| s.holdings.get_mut(&lot.0).unwrap().fundOwned = None);
    assert!(plans().unwrap().ends_with("You can break ground"));
    // and plans filed too late for the fund say so as they are filed
    end(6.0);
    look(|s| s.holdings.get_mut(&lot.0).unwrap().plansM = None);
    let msg = act("filePlans", json!([lot.0]))["msg"].as_str().unwrap().to_string();
    assert!(msg.contains(&by) && msg.contains("too late"), "{msg}");
}

#[cfg_attr(test, test)]
fn free_months_are_paid_from_the_line() {
    town();
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    let b = list.into_iter().find(|(b, px)| act("executePurchase", json!([b, px, "cash", true, 1]))["err"].is_null() && look(|s| s.holdings.get(b).is_some_and(|h| h.tenants.len() > 1))).expect("no building with tenants").0;
    let flow = |free: bool| look(|s| {
        let mut c = s.clone();
        let m = c.month.0;
        for t in c.holdings.get_mut(&b).unwrap().tenants.iter_mut() { t.freeUntilM = free.then_some(JsNum(m + 6.0)); }
        lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(&c, p); attention::firm_cash_flow(&mut c, p, &mut sn) })
    });
    assert!(flow(true) < flow(false) - 100.0, "{} with the rent let off, {} without", flow(true), flow(false));
}

#[cfg_attr(test, test)]
fn a_price_offered_to_you_alone_stands() {
    town();
    // everything for sale, offered last month by a firm short of cash to you alone, after its tenants have changed
    let was = look(|s| {
        let m = s.month.0;
        // (a firm rings with a building: one whose building has come down is asked at what its lot would be, on the next month's look)
        let built: Vec<String> = lots::with_parcels(|p| s.listings.iter().map(|l| l.bbl.clone()).filter(|b| lots::resolve_rec_only(p, s, b).is_some_and(|r| r.bldgArea.0 > 0.0)).collect());
        s.listings.retain(|l| built.contains(&l.bbl));
        for l in s.listings.iter_mut() {
            (l.quietFrom, l.earlyUntilM, l.listedM, l.expiresM, l.distress) = (Some("A firm".into()), Some(JsNum(m + 1.0)), JsNum(m - 1.0), JsNum(m + 6.0), Some(true));
            if let Some(r) = l.roll.as_mut() { r.pop(); }
        }
        s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect::<Vec<_>>()
    });
    let run = |s: &GameState| { let mut c = s.clone(); lots::with_parcels(|p| listings::reprice_tape(&mut c, p)); c };
    let now = look(|s| run(s).listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect::<Vec<_>>());
    let moved: Vec<_> = now.iter().filter(|(b, a)| was.iter().any(|(x, w)| x == b && w != a)).collect();
    assert!(!now.is_empty() && moved.is_empty(), "{} of {} prices moved while you decide: {moved:?}", moved.len(), now.len());
    // once the offer is over the owner prices it as any other
    let after = look(|s| { let mut c = s.clone(); for l in c.listings.iter_mut() { l.earlyUntilM = Some(c.month); } run(&c).listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect::<Vec<_>>() });
    assert!(after.iter().any(|(b, a)| was.iter().any(|(x, w)| x == b && w != a)), "no price here ever moves: the test sees nothing");
}

#[cfg(not(test))]
fn main() { free_months_are_paid_from_the_line(); a_lost_deposit_is_beside_the_ga(); a_rate_cap_is_a_cost_of_the_loan(); a_fund_past_its_buying_years_is_not_told_to_build(); a_price_offered_to_you_alone_stands(); }

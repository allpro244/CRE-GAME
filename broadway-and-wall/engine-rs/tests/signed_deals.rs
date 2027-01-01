//! A DEAL HELD TO ITS WORD (FINDINGS_TWENTY_YEARS.md, the engine's faults): a signed sale is not offered to anybody else, a
//! fund a few cents short has not defaulted, a repaid credit line is over nothing, the only tenant of a building is not
//! let go without asking, a seller talking to you asks for your best before it sells for less, and money that comes back
//! from a building job is not part of what the building cost.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{autolease, claimjob, loc, lots, sales, with_held};
use engine_rs::state::types::{GameState, LOI};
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
/// The saved town in its tenth year, money in hand.
fn town(state: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
    look(|s| s.cash = JsNum(2e8));
}
const YEAR_1: &[u8] = include_bytes!("../regress/conserve-550991-m012.state.json.gz");
const YEAR_5: &[u8] = include_bytes!("../regress/conserve-550991-m060.state.json.gz");
const YEAR_10: &[u8] = include_bytes!("../regress/conserve-550991-m120.state.json.gz");
/// Every building for sale, bought for cash.
fn buy_all() -> Vec<String> {
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    list.into_iter().filter(|(b, px)| act("executePurchase", json!([b, px, "cash", true, 1])).is_ok()).map(|x| x.0).collect()
}
fn news_with(what: &str) -> bool { look(|s| { let m = s.month; s.news.iter().any(|n| n.q == m && n.text.contains(what)) }) }

#[cfg_attr(test, test)]
fn a_signed_sale_is_not_offered_to_anybody_else() {
    town(YEAR_10);
    let mine = buy_all();
    let built: Vec<String> = look(|s| mine.iter().filter(|b| s.holdings.get(b).is_some_and(|h| !h.tenants.is_empty())).cloned().collect());
    // under contract for two months more, and the day offers were due comes round: before it, on it and after it
    for ahead in [2.0, 0.0, -1.0] {
        look(|s| {
            let m = s.month.0;
            let (id, name) = s.rivals.iter().filter(|r| r.failedM.is_none()).max_by(|a, b| a.cash.0.total_cmp(&b.cash.0)).map(|r| (r.id.clone(), r.name.clone())).unwrap();
            for b in &built {
                let ask = s.holdings.get(b).unwrap().costBasis.0;
                s.holdings.get_mut(b).unwrap().sale = Some(serde_json::from_value(json!({ "ask": ask * 0.7, "listedM": m - 2.0, "mode": "marketed", "callM": m + ahead, "round": 0,
                    "offer": { "price": ask * 0.75, "expiresM": m + 2.0, "from": name, "firmId": id, "contract": true } })).unwrap());
            }
            lots::with_parcels(|p| sales::tick_sales(s, p));
            for b in &built {
                let x = s.holdings.get(b).unwrap().sale.as_ref().expect("still for sale");
                assert!(x.offer.as_ref().is_some_and(|o| o.contract == Some(true)), "the signed sale of {b} is gone, offers due in {ahead} months");
                assert!(x.bids.as_ref().is_none_or(|b| b.is_empty()), "bids were taken on {b}, which is under contract");
            }
            // the buyer falls through: the call that was due is made
            for b in &built { s.holdings.get_mut(b).unwrap().sale.as_mut().unwrap().offer = None; }
            lots::with_parcels(|p| sales::tick_sales(s, p));
            assert!(built.iter().any(|b| s.holdings.get(b).unwrap().sale.as_ref().is_some_and(|x| x.bids.as_ref().is_some_and(|b| !b.is_empty()))), "nobody was asked once the sale fell through");
        });
    }
}

/// A fund with nothing left to own, its time up next month and `cash` in its account.
fn a_fund_at_its_end(cash: f64) {
    look(|s| {
        let m = s.month.0;
        s.fundRaise = None;
        s.fundHistory = None;
        s.sponsor.events.clear();
        s.fund = Some(serde_json::from_value(json!({ "raisedM": m - 100.0, "size": 10_300_000, "called": 2_806_750, "cash": cash, "uncalled": 0, "gpCommit": 309_000, "ffCommit": 0,
            "distributed": 2_900_000, "promotePaid": 0, "prefAccrued": 0, "investEndM": m - 40.0, "lifeEndM": m + 1.0, "pref": 0.08, "promote": 0.20 })).unwrap());
        for (_, h) in s.holdings.0.iter_mut() { h.fundOwned = None; h.fundShare = None; }
    });
}
#[cfg_attr(test, test)]
fn a_fund_a_few_cents_short_has_not_defaulted() {
    town(YEAR_10);
    for cash in [-0.3, 0.3, 0.0, -0.9] {
        a_fund_at_its_end(cash);
        month();
        look(|s| {
            let f = s.fund.as_ref().and_then(|f| f.val()).unwrap();
            assert_eq!((f.settled, f.cash.0), (Some(true), 0.0), "{cash}");
            assert_eq!((f.defaultM, f.failed), (None, None), "a fund {cash} from nothing was put down as a default");
            assert!(!s.sponsor.events.iter().any(|e| e.address.starts_with("fund")), "{cash}: {:?}", s.sponsor.events);
        });
        assert!(!news_with("bills it could not pay"));
    }
    // one that owes real money has
    a_fund_at_its_end(-5_000.0);
    month();
    look(|s| assert!(s.fund.as_ref().and_then(|f| f.val()).unwrap().defaultM.is_some()));
    assert!(news_with("bills it could not pay"));
}

#[cfg_attr(test, test)]
fn a_repaid_credit_line_is_over_nothing() {
    town(YEAR_10);
    let bbl = buy_all().into_iter().find(|b| look(|s| !s.holdings.get(b).unwrap().tenants.is_empty())).unwrap();
    look(|s| {
        s.workouts = None;
        s.loc.balance = JsNum(0.0);
        let rate = |s: &mut GameState, bbl: &str| lots::with_parcels(|p| {
            let rec = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl).unwrap() };
            autolease::auto_accept_today(s, &rec, bbl).unwrap().rate_pct
        });
        s.locOverMs = None;
        let well = rate(s, &bbl);
        s.locOverMs = Some(JsNum(9.0));
        assert_eq!(rate(s, &bbl), well, "auto-lease takes less, as for a firm in trouble, with nothing owed on the line");
        assert_eq!(loc::over_months(s), 0.0);
        s.loc.balance = JsNum(1e6);
        assert_eq!(rate(s, &bbl), well + 4.0);   // default interest, playerloans.rs
        s.loc.balance = JsNum(0.0);
    });
    month();
    look(|s| assert_eq!(s.locOverMs.map_or(0.0, |v| v.0), 0.0, "the count of months over the limit runs on after the line is repaid"));
}

#[cfg_attr(test, test)]
fn the_only_tenant_of_a_building_is_yours_to_let_go() {
    town(YEAR_10);
    let mine = buy_all();
    look(|s| lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        s.lois.clear();
        let mut small = 0;
        for bbl in &mine {
            let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { continue };
            let uses = engine_rs::month::leasedesk::leasable_uses(&rec);
            if uses.len() != 1 || uses[0] == "multifamily" { continue; }
            let all = lots::use_rentable_sf(&rec, &uses[0]);
            if !(all > 1_000.0 && all < 10_000.0) { continue; }
            small += 1;
            let m = s.month.0;
            let h = s.holdings.get_mut(bbl).unwrap();
            h.autoLease = Some(true);
            let letter = |id: f64, kind: &str, sf: f64| -> LOI { serde_json::from_value(json!({ "id": id, "bbl": bbl, "name": format!("Tenant {id}"), "kind": kind, "use": uses[0], "sf": sf, "rentPsf": 1.0, "termM": 60,
                "tiPsf": 0, "freeM": 0, "sector": "finance", "credit": 1, "net": true, "expiresM": m + 3.0 })).unwrap() };
            // the one tenant of the whole building offers a poor renewal, and a stranger offers as little for all of it
            s.lois = vec![letter(1.0, "renewal", all), letter(2.0, "new", all), letter(3.0, "renewal", all * 0.4)];
            autolease::auto_lease_desk(s, p, &mut snap);
            let left: Vec<f64> = s.lois.iter().map(|l| l.id.0).collect();
            assert_eq!(left, vec![1.0], "{}: {all} sq ft", rec.address);
            assert_eq!(s.lois[0].referred, Some(true));
        }
        assert!(small > 0, "no small building to try it on");
    }));
}

#[cfg_attr(test, test)]
fn a_seller_asks_for_your_best_before_it_sells_for_less() {
    let (mut calls, mut sold, mut won) = (0, 0, 0);
    for state in [YEAR_1, YEAR_5, YEAR_10] {
        town(state);
        let mut said: Vec<(String, f64, Option<f64>)> = Vec::new();
        for _ in 0..8 {
            let list: Vec<(String, f64)> = look(|s| s.listings.iter().filter(|l| l.halfBuilt.is_none()).map(|l| (l.bbl.clone(), l.ask.0)).collect());
            look(|s| s.cash = JsNum(2e8));
            // a low first offer on everything newly for sale; the best one, just over the last, where a seller asks for it
            for (b, ask) in list {
                let called = look(|s| engine_rs::month::tapetalk::neg(s, &engine_rs::month::tapetalk::player_neg_id(&b)).map(|n| n.calledM == Some(s.month)));
                match called { None => { let _ = act("negotiate", json!([b, (ask * 0.55).round(), false])); }, Some(true) => { let _ = act("negotiate", json!([b, (ask * 0.98).round(), false])); }, _ => {} }
            }
            said.clear();
            look(|s| for (_, n) in s.negs.iter().flat_map(|n| &n.0) {
                if n.buyer["k"] != "player" || n.state.as_str() != "open" { continue; }
                let last = n.offers.iter().rev().find(|o| o.by.as_str() == "seller");
                if let Some(o) = last { if s.month.0 + 1.0 < n.T.0 { said.push((n.bbl.clone(), o.price.0, n.calledM.map(|m| m.0))); } }
            });
            month();
            look(|s| {
                let t = s.month.0;
                for b in s.beaten.iter().flatten().filter(|b| b.m.0 == t) {
                    let Some((_, asked, called)) = said.iter().find(|x| x.0 == b.bbl) else { continue };
                    sold += 1;
                    assert!(b.theirs.0 >= *asked || called.is_some(), "{} asked you for {asked} and sold for {} without a word", b.bbl, b.theirs.0);
                }
                for (_, n) in s.negs.iter().flat_map(|n| &n.0) {
                    if n.calledM == Some(s.month) { calls += 1; assert!(s.news.iter().any(|x| x.q == s.month && x.text.starts_with("Best offers"))); }
                    if n.calledM.is_some_and(|m| m.0 == t - 1.0) && n.state.as_str() == "psa" { won += 1; }
                }
            });
        }
    }
    println!("{calls} calls for your best, {sold} sold to another, {won} won on a best offer");
    assert!(calls > 0 && sold > 0 && won > 0);
}

#[cfg_attr(test, test)]
fn contingency_that_comes_back_is_not_part_of_what_it_cost() {
    town(YEAR_10);
    let mine = buy_all();
    let lot = mine[0].clone();
    let (basis, taxed) = look(|s| {
        let m = s.month.0;
        for b in mine.iter().skip(1) { s.holdings.remove(b); }
        s.fund = None;
        let h = s.holdings.get_mut(&lot).unwrap();
        h.tenants.clear();
        h.assessed = Some(JsNum(500_000.0));
        s.developments.0.clear();
        s.developments.set(&lot, serde_json::from_value(json!({ "bbl": lot, "use": "multifamily", "mix": { "multifamily": 1 }, "sf": 61300, "floors": 8, "coverage": 0.7, "costTotal": 7_600_000, "hardCost": 6_100_000,
            "contract": "gmp", "contingency": 424_000, "contingencyUsed": 100_000, "landBasis": 760_000, "lender": "First Harbor Bank", "commitment": 0, "drawn": 0, "loanBalance": 0, "interestReserve": 0,
            "reserveUsed": 0, "leaseUpReserve": 0, "equityBudget": 7_600_000, "equitySpent": 7_600_000, "equityPrefunded": 7_600_000, "piped": true, "ratePct": 7.82, "startM": m - 21.0, "deliverM": m + 1.0,
            "baseMonths": 21, "signed": [], "events": 0, "setbackLog": [], "gc": -1.0, "gcBid": 0.05 })).unwrap());
        (s.holdings.get(&lot).unwrap().costBasis.0, 500_000.0)
    });
    month();
    look(|s| {
        assert!(s.developments.get(&lot).is_none(), "it did not open");
        let h = s.holdings.get(&lot).unwrap();
        assert!(s.news.iter().any(|n| n.text.contains("with $324K of contingency returned")), "{:?}", s.news.iter().find(|n| n.text.contains("is complete")).map(|n| n.text.clone()));
        assert_eq!(h.costBasis.0 - basis, 7_600_000.0 - 324_000.0, "what came back is still in its cost");
        assert_eq!(h.assessed.unwrap().0 - taxed, 7_600_000.0 - 324_000.0);
    });
}

#[cfg_attr(test, test)]
fn a_firm_whose_name_ends_in_s_takes_an_apostrophe() {
    town(YEAR_10);
    let _ = buy_all();
    look(|s| lots::with_parcels(|p| {
        // every design-build firm of the town, under such a name, takes a tenant whose lease is up as its building opens
        for r in s.rivals.iter_mut() { r.name = "Ostrander Builders".into(); }
        let m = s.month.0;
        for (_, h) in s.holdings.0.iter_mut() { for t in h.tenants.iter_mut() { t.endM = JsNum(m + 24.0); } }
        let deeds: Vec<String> = s.holdings.keys().map(|b| b.to_string()).collect();
        for i in 0..s.rivals.len() { for b in &deeds { for u in ["office", "retail", "industrial"] {
            let rec = p.get(b).unwrap().clone();
            claimjob::poach_for_build_to_suit(s, p, i, &rec, u, 1e6, m + 24.0);
        } } }
        let said: Vec<&String> = s.holdings.0.iter().flat_map(|(_, h)| h.tenants.iter().filter_map(|t| t.leavingFor.as_ref())).collect();
        assert!(!said.is_empty(), "nobody was taken");
        for x in said { assert!(x.starts_with("signed at Ostrander Builders' new building"), "{x}"); }
    }));
}

// (the owner's report: every building on auto-lease, no size limit, and the renewals still came to the desk, each building having one tenant)
#[cfg_attr(test, test)]
fn auto_lease_renews_the_only_tenant_of_a_building() {
    town(YEAR_10);
    let mine = buy_all();
    look(|s| lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let (mut signed, mut limited) = (0, 0);
        for bbl in &mine {
            let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { continue };
            let Some(i) = s.holdings.get(bbl).unwrap().tenants.iter().position(|t| t.sf.0 > autolease::commercial_sf(&rec) / 2.0) else { continue };
            let t = s.holdings.get(bbl).unwrap().tenants[i].clone();
            let (m, was) = (s.month.0, s.clone());
            // it offers to stay at half as much again as it pays the market
            let u = t.r#use.map_or(rec.class.as_str().to_string(), |u| u.as_str().to_string());
            let market = engine_rs::month::rent::use_rent_psf_yr(&rec, &s.econ, "good", &u, None);
            s.holdings.get_mut(bbl).unwrap().autoLease = Some(true);
            s.lois = vec![serde_json::from_value(json!({ "id": 1, "bbl": bbl, "name": t.name, "kind": "renewal", "use": u, "sf": t.sf, "rentPsf": 1.5 * market, "termM": 60,
                "tiPsf": 0, "freeM": 0, "sector": "finance", "credit": 1, "net": true, "tenantIdx": i, "expiresM": m + 3.0 })).unwrap()];
            let letter = s.clone();
            autolease::auto_lease_desk(s, p, &mut snap);
            assert!(s.lois.is_empty(), "{}: {} sq ft came to you", rec.address, t.sf.0);
            signed += s.autoLeaseLog.iter().flatten().filter(|e| e.v.as_str() == "signed").count();
            // your size limit still sends it to you
            *s = letter;
            s.autoCaps = Some(serde_json::from_value(json!({ "maxSf": t.sf })).unwrap());
            autolease::auto_lease_desk(s, p, &mut snap);
            assert_eq!(s.lois.first().and_then(|l| l.referred), Some(true), "{}: over the limit", rec.address);
            limited += 1;
            *s = was;
        }
        assert!(limited > 0 && signed == limited, "{signed} of {limited} signed");
    }));
}

//! WHO HAS A BUILDING THAT LEFT YOU WITHOUT A SALE: the lender you handed it to, your old fund's trust, whoever took the
//! stopped job. Each holds it and has it for sale from that month until a firm or you buy it. No private owner ever gets it,
//! nobody writes a new loan on it, and every dollar of its sale goes to who is owed it.
#![cfg(feature = "typed-state")]

use engine_rs::jsnum::{max, min, round};
use engine_rs::month::{deadfirm, insolvency, ledgerbook, lots, playerworkout, rivaldebt, streetloans, streetmonth::DeskViews, tables as T, transfer, winddown, with_held};
use engine_rs::state::types::*;
use engine_rs::state::{JsMap, JsNum, Nullable};
use serde_json::json;
use std::io::Read;

type P = JsMap<ParcelRecord>;
/// A building of yours with a bank's loan on it (the tenth year), and a site with your job on it (the first).
const DEED: &str = "1002870008";
const SITE: &str = "1000600004";
const BANK: &str = "First Harbor Bank";
const MEZZ: &str = "Cordage Debt Partners";
const TRUST: &str = "Your fund's liquidating trust";
/// What a lender's sale of a building it took back costs (month/portfolios.rs).
const COSTS: f64 = 0.03;
/// What taking a building worth `v` for the loans on it costs its lender, which is owed that too (month/maturities.rs `shortfall`).
fn taking(s: &GameState, v: f64, owed: f64) -> f64 { let px = round(min(v, owed)); px - engine_rs::month::sale::auction_net(px, s) }

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town(state: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
}
const YEAR1: &[u8] = include_bytes!("../regress/conserve-550991-m012.state.json.gz");
const YEAR10: &[u8] = include_bytes!("../regress/conserve-550991-m120.state.json.gz");
fn at<T>(f: impl FnOnce(&mut GameState, &P) -> T) -> T { with_held(|s| Ok(lots::with_parcels(|p| f(s, p)))).unwrap() }
fn act(name: &str, args: serde_json::Value) -> Result<(), String> {
    let out = engine_rs::actions::act_held(name, &args.to_string()).unwrap();
    let head: serde_json::Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    head["err"].as_str().map_or(Ok(()), |e| Err(e.to_string()))
}

// ---------------------------------------------------------------- your books, as test/conserve.mjs reads them
/// Everything booked to date, in less out; your cash and your fund's less the line and the tenants' deposits.
fn booked(s: &GameState) -> f64 {
    let v = |x: Option<JsNum>| x.map_or(0.0, |v| v.0);
    s.books.iter().map(|y| y.noi.0 + y.sold.0 + y.interest.0 + v(y.borrowed) + v(y.lpCalled) + v(y.fees)
        - y.debtSvc.0 - y.leasing.0 - y.capex.0 - y.dev.0 - y.taxes.0 - y.bought.0 - y.ga.0 - v(y.lpDistributed)).sum()
}
fn purse(s: &GameState) -> f64 {
    let fund = s.fund.as_ref().and_then(|f| f.val()).map_or(0.0, |f| f.cash.0);
    let deposits: f64 = s.holdings.0.iter().flat_map(|(_, h)| h.tenants.iter()).map(|t| t.deposit.map_or(0.0, |v| v.0)).sum();
    s.cash.0 + fund - s.loc.balance.0 - deposits
}
/// What moved your cash in `f` is in the books, to the cent.
fn kept_books<T>(what: &str, f: impl FnOnce() -> T) -> T {
    let (p0, b0) = at(|s, _| (purse(s), booked(s)));
    let out = f();
    let (p1, b1) = at(|s, _| (purse(s), booked(s)));
    assert!(((p1 - p0) - (b1 - b0)).abs() < 0.005, "{what}: cash moved {} and the books say {}", p1 - p0, b1 - b0);
    out
}
/// What a lender has lost or got back since, in dollars of the loan (a bank's own capital bears part of each: rivaldebt.rs).
fn capital(s: &GameState, name: &str) -> f64 {
    let l = s.lenders.as_ref().unwrap().iter().find(|l| l.name == name).unwrap_or_else(|| panic!("no lender {name}"));
    l.capital.0 / if l.kind == LenderKind::Bank { T::BANK_CRE_SHARE } else { 1.0 }
}
/// Close enough for a bank's capital, which is kept in whole dollars of its own part.
const WITHIN: f64 = 12.0;
/// What a lender has lent in town, as its books list it.
fn lent(s: &GameState, p: &P, name: &str) -> f64 {
    ledgerbook::classed_loan_book(s, p, &mut lots::TownSnap::new(s, p)).iter().filter(|x| x.0 == name).map(|x| x.2).sum()
}

// ---------------------------------------------------------------- who has it
fn for_sale(s: &GameState, b: &str) -> Option<Listing> { s.listings.iter().find(|l| l.bbl == b).cloned() }
fn buyer(s: &GameState, b: &str) -> Option<String> { s.rivals.iter().find(|r| r.failedM.is_none() && r.bbls.iter().any(|x| x == b)).map(|r| r.name.clone()) }
/// It is for sale in this holder's name, or a firm has bought it, and no private owner comes into it. True while for sale.
fn stays(s: &GameState, b: &str, holder: &str, when: &str) -> bool {
    let owner = s.streetDeedHolder.as_ref().and_then(|d| d.get(b));
    assert!(owner.is_none(), "{when}: {b} belongs to the private owner {owner:?}");
    let loan = s.streetLoans.as_ref().and_then(|l| l.get(b)).map(|x| (x.lender.clone(), x.balance.0, x.holder.clone()));
    assert!(loan.is_none(), "{when}: a new loan on {b}: {loan:?}");
    if buyer(s, b).is_some() { return false; }
    let li = for_sale(s, b).unwrap_or_else(|| panic!("{when}: nobody owns {b} and nobody is selling it"));
    assert_eq!(li.receiverFor.as_deref(), Some(holder), "{when}: {b} is for sale in another name");
    assert!(li.ask.0 > 0.0 && li.reason == Some(ListingReason::Receiver) && li.distress == Some(true), "{when}: {li:?}");
    true
}
/// The game plays on, a month at a time, until somebody buys each of them: the months it took.
fn play_until_sold(deeds: &[(&str, &str)], months: usize) -> Vec<Option<usize>> {
    at(|s, _| for (b, holder) in deeds { assert!(stays(s, b, holder, "before the first month")); });
    let mut sold = vec![None; deeds.len()];
    for n in 1..=months {
        kept_books(&format!("month {n}"), || {
            let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
            assert!(!run.starts_with("error"), "{run}");
        });
        at(|s, _| for (k, (b, holder)) in deeds.iter().enumerate() {
            if sold[k].is_none() && !stays(s, b, holder, &format!("{n} months on")) {
                sold[k] = Some(n);
                // (the deed's record names who sold it. A stalled job's buyer signs for the job too, and leaves no sale there)
                if let Some(c) = s.comps.iter().flatten().rev().find(|c| c.bbl == *b && c.m == s.month) { assert_eq!(c.seller, *holder, "{b}: sold by somebody else on the record"); }
            }
        });
        if sold.iter().all(|x| x.is_some()) { break; }
    }
    sold
}
/// The register read again, as it is each quarter.
fn quarter() { at(|s, p| { s.month = JsNum((s.month.0 / 3.0).floor() * 3.0 + 3.0); streetloans::tick_street_loans(s, p); }); }

// ---------------------------------------------------------------- 1. handed back to its lender
/// The building, with `owed` on its first loan and `second` on a mezzanine one, and a default on file.
fn in_default(owed: f64, second: f64, junior: bool) {
    town(YEAR10);
    at(|s, _| {
        let m = s.month.0;
        let h = s.holdings.get_mut(DEED).unwrap();
        let l = h.loan.val_mut().unwrap();
        (l.balance, l.principal, l.recourse) = (JsNum(owed), JsNum(owed), Some(false));
        let mut z = l.clone();
        (z.product, z.balance, z.principal, z.holder) = ("mezz".into(), JsNum(second), JsNum(second), Some(MEZZ.into()));
        h.mezz = (second > 0.0).then_some(Nullable::Val(z));
        s.workouts.get_or_insert_with(JsMap::new).set(DEED, serde_json::from_value(json!({ "bbl": DEED, "lender": if junior { MEZZ } else { BANK }, "startM": m - 1.0,
            "stage": "notice", "cause": "arrears", "cure": 0, "decideM": m + 5.0, "asks": 0, "missedMs": 3, "junior": junior })).unwrap());
    });
}
fn hand_back() -> f64 {
    kept_books("handing it back", || at(|s, p| {
        let (mut dv, mut snap) = (DeskViews::new(p), lots::TownSnap::new(s, p));
        let h = s.holdings.get(DEED).unwrap().clone();
        let v = engine_rs::month::credit::owned_holding_value(s, &mut dv, p, &mut snap, &h);
        playerworkout::deed_in_lieu(s, p, &mut snap, DEED).unwrap();
        assert!(s.holdings.get(DEED).is_none());
        assert!(s.news.iter().any(|n| n.q == s.month && n.text.contains("deed in lieu")), "{}", s.news[0].text);
        v
    }))
}

#[cfg_attr(test, test)]
fn a_building_handed_back_is_its_lenders_to_sell() {
    in_default(555_958.0, 0.0, false);
    hand_back();
    at(|s, _| assert!(stays(s, DEED, BANK, "the month you hand it back")));
    quarter();
    at(|s, _| assert!(stays(s, DEED, BANK, "at the next quarter")));
    let months = play_until_sold(&[(DEED, BANK)], 36);
    println!("sold after {months:?} months");
}

/// Its sale pays the lender up to what it is owed and the rest to you, as a firm's hand back pays the firm. Every dollar of
/// the price is with one of the two or with the brokers.
#[cfg_attr(test, test)]
fn its_sale_pays_the_lender_then_you() {
    for (owed, second, junior) in [(555_958.0, 0.0, false), (1_500_000.0, 0.0, false), (700_000.0, 600_000.0, false), (700_000.0, 600_000.0, true)] {
        for part in [0.6, 1.0, 1.9] {
            in_default(owed, second, junior);
            let was = at(|s, _| (capital(s, BANK), capital(s, MEZZ)));
            let v = hand_back();
            let took = if junior { MEZZ } else { BANK };
            let case = format!("{owed} and {second} owed, {took} took it at {v:.0}, sold for {part} of that");
            // (the same loss as the page and the news said: what the building is worth less than the loans and the cost of taking it)
            let lost = at(|s, _| (was.0 - capital(s, BANK), was.1 - capital(s, MEZZ)));
            let cost = at(|s, _| taking(s, v, owed + second));
            let short = max(0.0, owed + second + cost - v);
            assert!((lost.0 + lost.1 - short).abs() < WITHIN, "{case}: they lost {lost:?}, not {short}");
            let price = round(part * v);
            let (cash, taxes, gain) = kept_books("its sale", || at(|s, p| {
                let (cash, taxes, c) = (s.cash.0, s.taxesPaid.0, capital(s, BANK) + capital(s, MEZZ));
                assert_eq!(transfer::owner_sells(s, p, DEED, price), "x:receiver", "{case}: somebody else was paid");
                assert!(for_sale(s, DEED).is_none());
                (s.cash.0 - cash, s.taxesPaid.0 - taxes, capital(s, BANK) + capital(s, MEZZ) - c)
            }));
            let net = price * (1.0 - COSTS);
            let yours = max(0.0, net - owed - second - cost);
            assert!((cash + taxes - yours).abs() < 3.0, "{case}: you got {cash} and {taxes} of tax, not {yours}");
            // the lenders end up short of their loans by what the sale did not bring, and no more
            let end = lost.0 + lost.1 - gain;
            assert!((end - max(0.0, owed + second + cost - net)).abs() < 2.0 * WITHIN, "{case}: in the end they lost {end}");
            // the first loan is paid first: the second lender bears what is missing until its loan is gone
            if !junior {
                let (a, z) = at(|s, _| (was.0 - capital(s, BANK), was.1 - capital(s, MEZZ)));
                let (a1, z1) = (max(0.0, owed + cost - net), second - min(second, max(0.0, net - owed - cost)));
                assert!((a - a1).abs() < 2.0 * WITHIN && (z - z1).abs() < 2.0 * WITHIN, "{case}: the first lender lost {a:.0} and the second {z:.0}, not {a1:.0} and {z1:.0}");
            }
            at(|s, _| {
                let e = s.exits.last().unwrap();
                assert_eq!(e.resold.is_some(), yours > 0.0, "{case}: {e:?}");
                if yours > 0.0 { assert!(s.news[0].text.starts_with(&e.address), "{}", s.news[0].text); }
            });
        }
    }
}

/// A building handed back with a second loan on it: the second lender's loan is on its books until the sale pays it, in your name.
#[cfg_attr(test, test)]
fn a_second_loan_waits_for_the_sale() {
    in_default(300_000.0, 200_000.0, false);
    let was = at(|s, p| lent(s, p, MEZZ));
    hand_back();
    at(|s, p| {
        assert_eq!(lent(s, p, MEZZ), was, "it is off the lender's books and nobody paid it");
        let rows = engine_rs::actions::loanbook::city_loan_book(s, p, &mut lots::TownSnap::new(s, p));
        let mine: Vec<&serde_json::Value> = rows.as_array().unwrap().iter().filter(|r| r["bbl"] == DEED).collect();
        assert_eq!(mine.len(), 1, "{mine:?}");
        assert!(mine[0]["holder"] == MEZZ && mine[0]["balance"] == 200_000.0 && mine[0]["name"] == BANK, "{:?}", mine[0]);
        transfer::owner_sells(s, p, DEED, 400_000.0);
        assert_eq!(was - lent(s, p, MEZZ), 200_000.0, "paid, and still on the lender's books");
        let log = s.lenders.as_ref().unwrap().iter().find(|l| l.name == MEZZ).unwrap().lossLog.clone().unwrap();
        assert!(log.iter().any(|x| x.bbl.as_deref() == Some(DEED) && x.borrower == "You"), "its loss is not on your loan: {log:?}");
    });
}

/// An older save's building with investors in it: what its sale brings over the debt is theirs by what they put in, as its tax is.
#[cfg_attr(test, test)]
fn its_sale_pays_your_part_of_a_deal_with_investors() {
    let got = |lp: f64| {
        in_default(555_958.0, 0.0, false);
        at(|s, _| {
            let m = s.month.0;
            (s.facility, s.fund) = (None, None);
            s.holdings.get_mut(DEED).unwrap().jv = None;
            if lp > 0.0 { s.syndications = Some(serde_json::from_value(json!({ DEED: { "bbl": DEED, "investor": "the investors", "formedM": m - 74.0, "lpShare": lp, "lpCommit": 100e3, "lpCalled": 100e3, "lpDist": 0,
                "gpIn": 100e3, "gpDist": 0, "hurdles": [0.08, 0.14], "promotes": [0.2, 0.3], "lpBal": [100e3, 100e3], "gpBal": 100e3, "lpCap": 100e3, "gpCap": 100e3, "pending": 0, "tagged": 0,
                "settled": 0, "lpFlows": [m - 74.0, -100e3] } })).unwrap()); }
        });
        hand_back();
        kept_books("its sale", || at(|s, p| {
            let (cash, taxes) = (s.cash.0, s.taxesPaid.0);
            transfer::owner_sells(s, p, DEED, 2_000_000.0);
            s.cash.0 - cash + s.taxesPaid.0 - taxes
        }))
    };
    let (all, half) = (got(0.0), got(0.5));
    let over = round(2_000_000.0 * (1.0 - COSTS) - 555_958.0) - at(|s, _| taking(s, 1e9, 555_958.0));
    assert!((all - over).abs() < 2.0, "{all} of {over}");
    assert!((half - 0.5 * over).abs() < 2.0, "{half} of {over}, with investors who put in half");
}

/// A building your fund owned, or you and your fund did: what is over the debt goes to each by its share, and after the fund has
/// ended its share is its investors' (out of town).
#[cfg_attr(test, test)]
fn its_sale_pays_you_and_your_fund() {
    for (share, ended) in [(1.0, false), (1.0, true), (0.4, false), (0.4, true)] {
        in_default(555_958.0, 0.0, false);
        at(|s, _| {
            let m = s.month.0;
            s.fund = Some(Nullable::Val(serde_json::from_value(json!({ "raisedM": m - 24.0, "size": 5e6, "uncalled": 0, "cash": 1e6, "called": 5e6, "distributed": 0, "promotePaid": 0, "prefAccrued": 0,
                "investEndM": m + 36.0, "lifeEndM": m + 96.0, "pref": 0.08, "promote": 0.2, "gpCommit": 150e3, "ffCommit": 4.85e6, "deedTagged": 0, "deedSettled": 0 })).unwrap()));
            let h = s.holdings.get_mut(DEED).unwrap();
            (h.jv, h.fundOwned, h.fundShare) = (None, (share == 1.0).then_some(true), (share < 1.0).then_some(JsNum(share)));
        });
        hand_back();
        let case = format!("the fund had {share} of it, ended {ended}");
        if ended { at(|s, _| { let f = s.fund.as_mut().unwrap().val_mut().unwrap(); (f.settled, f.cash) = (Some(true), JsNum(0.0)); }); }
        let fund = |s: &GameState| s.fund.as_ref().unwrap().val().unwrap().clone();
        kept_books("its sale", || at(|s, p| {
            let (cash, taxes, f) = (s.cash.0, s.taxesPaid.0, fund(s));
            transfer::owner_sells(s, p, DEED, 2_000_000.0);
            let over = round(2_000_000.0 * (1.0 - COSTS) - 555_958.0) - taking(s, 1e9, 555_958.0);
            let (its, yours) = (fund(s).cash.0 - f.cash.0, s.cash.0 - cash + s.taxesPaid.0 - taxes);
            assert!((its - if ended { 0.0 } else { share * over }).abs() < 1.0 && (yours - (1.0 - share) * over).abs() < 1.0, "{case}: {its} to the fund and {yours} to you, of {over}");
            // (test/state-checks.mjs: what is booked to a fund's buildings is what the fund was paid)
            let gap = |f: &PlayerFund| f.deedTagged.map_or(0.0, |v| v.0) - f.deedSettled.map_or(0.0, |v| v.0);
            assert!((gap(&fund(s)) - gap(&f)).abs() < 1.0, "{case}: booked {:?}, settled {:?}", fund(s).deedTagged, fund(s).deedSettled);
            assert_eq!(s.exits.last().unwrap().resold.is_some(), share < 1.0, "{case}");
            if ended && share == 1.0 { assert!(s.cash.0 == cash && !s.news[0].text.contains("resold"), "{case}: {}", s.news[0].text); }
            println!("{case}: {}", s.news[0].text);
        }));
    }
}

/// A firm that bought your loan gets the building for it, and keeps it: nobody else comes to have it, and nothing is for sale.
#[cfg_attr(test, test)]
fn a_firm_with_your_loan_gets_the_building() {
    in_default(555_958.0, 0.0, false);
    let firm = at(|s, _| {
        let id = s.rivals.iter().find(|r| r.failedM.is_none()).unwrap().id.clone();
        s.holdings.get_mut(DEED).unwrap().loan.val_mut().unwrap().holderFirmId = Some(id.clone());
        s.firmHeldLoans = Some(vec![GameStateFirmHeldLoansItem { bbl: DEED.into(), firmId: id.clone(), paid: JsNum(500_000.0), bal: JsNum(555_958.0), m: s.month, payoff: None }]);
        id
    });
    hand_back();
    at(|s, _| {
        let r = s.rivals.iter().find(|r| r.id == firm).unwrap();
        let cash = r.cash.0;
        assert!(r.bbls.iter().any(|b| b == DEED) && for_sale(s, DEED).is_none());
        engine_rs::month::fund::tick_firm_held_loans(s);
        // (it pays what taking the building costs, and is not paid the loan too)
        let paid = cash - s.rivals.iter().find(|r| r.id == firm).unwrap().cash.0;
        assert!(s.firmHeldLoans.as_ref().unwrap().is_empty() && paid == taking(s, 1e9, 555_958.0), "it is out {paid}");
    });
}

/// Land you leased to a builder that is still building goes back to your lender with the lease on it: the builder's job is not
/// a reason to take the land off the market, which left it with nobody and then with a made-up owner.
#[cfg_attr(test, test)]
fn leased_land_is_its_lenders_to_sell_while_the_tenant_builds() {
    in_default(555_958.0, 0.0, false);
    let lot = at(|s, p| {
        let lot = s.listings.iter().find(|l| l.sellerId.is_none() && l.receiverFor.is_none() && l.halfBuilt.is_none() && p.get(&l.bbl).is_some_and(|x| x.class == AssetClass::Land && x.lotArea.0 > 2_500.0)
            && !s.cityJobs.iter().flatten().any(|j| j.bbl == l.bbl)).unwrap().bbl.clone();
        let m = s.month.0;
        let mut h = s.holdings.get(DEED).unwrap().clone();
        (h.bbl, h.tenants, h.groundLeased) = (lot.clone(), vec![], Some(true));
        let l = h.loan.val_mut().unwrap();
        (l.balance, l.principal) = (JsNum(200_000.0), JsNum(200_000.0));
        s.holdings.set(&lot, h);
        s.listings.retain(|l| l.bbl != lot);
        s.streetDeedHolder.as_mut().unwrap().remove(&lot);
        s.streetLoans.as_mut().unwrap().remove(&lot);
        s.groundLeases.get_or_insert_with(JsMap::new).set(&lot, serde_json::from_value(json!({ "bbl": lot, "startM": m - 3.0, "endM": m + 897.0, "rentYr": 30e3, "stepPct": 0.1, "stepEveryM": 120, "lastStepM": m - 3.0,
            "tenant": "a builder", "use": "retail", "sf": 4000, "floors": 1 })).unwrap());
        s.cityJobs.get_or_insert_with(Vec::new).push(serde_json::from_value(json!({ "bbl": lot, "use": "retail", "sf": 4000, "floors": 1, "startM": m, "deliverM": m + 14.0, "groundLease": true, "mix": { "retail": 1 } })).unwrap());
        let w = s.workouts.as_mut().unwrap();
        let mut x = w.get(DEED).unwrap().clone();
        x.bbl = lot.clone();
        w.set(&lot, x);
        lot
    });
    kept_books("handing it back", || act("deedInLieu", json!([lot])).unwrap());
    at(|s, _| assert!(s.holdings.get(&lot).is_none() && s.cityGroundLeases.as_ref().unwrap().get(&lot).is_some()));
    let months = play_until_sold(&[(&lot, BANK)], 24);
    println!("sold after {months:?} months");
}

/// The city builds its parks and stations on land nobody has a claim on: a lot a lender or a trust is selling, by itself or in a
/// package, is as taken as a firm's. It took them and paid nobody.
#[cfg_attr(test, test)]
fn the_city_leaves_a_lenders_lot_alone() {
    town(YEAR10);
    at(|s, p| {
        let free = |s: &GameState, b: &str| !engine_rs::month::demand::deed_taken(s, b);
        let lot = p.0.iter().find(|(b, x)| x.class == AssetClass::Land && free(s, b)).unwrap().0.clone();
        let li: Listing = serde_json::from_value(json!({ "bbl": lot, "ask": 300e3, "listedM": s.month.0, "expiresM": s.month.0 + 9.0, "distress": true, "reason": "receiver" })).unwrap();
        s.listings.retain(|l| l.bbl != lot);
        s.listings.push(li);
        assert!(free(s, &lot), "a lot a private owner is selling");
        s.listings.last_mut().unwrap().receiverFor = Some(BANK.into());
        assert!(!free(s, &lot), "a lender's lot");
        s.listings.pop();
        s.portfolios.get_or_insert_with(Vec::new).push(serde_json::from_value(json!({ "id": "pf-t", "bbls": [lot], "ask": 1e6, "gross": 1e6, "listedM": s.month.0, "expiresM": s.month.0 + 9.0, "cuts": 0,
            "sellerLender": BANK, "reo": true, "reason": "" })).unwrap());
        assert!(!free(s, &lot), "a lot in a lender's package");
    });
}

#[cfg_attr(test, test)]
fn you_can_buy_it_back() {
    in_default(1_500_000.0, 0.0, false);
    let v = hand_back();
    let (ask, c) = at(|s, _| { (s.cash, s.fund) = (JsNum(9e6), None); (for_sale(s, DEED).expect("it is for sale").ask.0, capital(s, BANK)) });
    kept_books("buying it", || act("executePurchase", json!([DEED, ask, "cash", false, 1])).unwrap());
    at(|s, _| {
        assert!(s.holdings.get(DEED).is_some() && for_sale(s, DEED).is_none());
        assert_eq!(s.comps.as_ref().unwrap().iter().rev().find(|c| c.bbl == DEED).unwrap().seller, BANK);
        let (got, over) = (capital(s, BANK) - c, ask * (1.0 - COSTS) - v);
        assert!(over != 0.0 && (got - over).abs() < WITHIN, "sold for {over} over the lender's book, and it got back {got}");
    });
}

/// While its lender sells it, the register's private owner is not on the page, does not answer for it and is not the one you deal with.
#[cfg_attr(test, test)]
fn the_seller_is_named_and_no_made_up_owner() {
    use engine_rs::month::owners;
    let read = |name: &str, args: serde_json::Value| -> serde_json::Value { serde_json::from_str(engine_rs::iface_call(name, &args.to_string(), true).split_once('\u{1}').unwrap().1).unwrap() };
    in_default(1_500_000.0, 0.0, false);
    hand_back();
    // (the owner the register gives every deed no firm has, and an old quarrel of yours with them)
    let (them, ask) = at(|s, p| {
        (s.cash, s.fund) = (JsNum(9e6), None);
        let h = owners::holder_of(s, p, &mut lots::TownSnap::new(s, p), DEED).unwrap();
        s.holderRel.get_or_insert_with(JsMap::new).set(&h.id, serde_json::from_value(json!({ "coldUntilM": s.month.0 + 24.0, "offences": 1 })).unwrap());
        (h, for_sale(s, DEED).unwrap().ask.0)
    });
    let (named, view, card) = (read("holderOf", json!([DEED])), read("ownerAt", json!([DEED])), read("situationCard", json!([DEED])));
    assert!(named["name"] == BANK && view["name"] == BANK && card["name"] == BANK, "{} {} {}", named["name"], view["name"], card["name"]);
    assert!(named["kind"] == "lender" && view["kind"] == "lender" && view["book"] == json!([DEED]) && card["yearsHeld"] == 0.0 && card["estate"].is_null(), "{view} {card}");
    let all = read("allOwners", json!([]));
    assert!(all.as_array().unwrap().iter().all(|o| !o["book"].as_array().unwrap().iter().any(|b| b == DEED)), "it is in an owner's book");
    assert!(read("coldOnDeed", json!([DEED])).is_null(), "{} will not sell it to you", them.name);
    act("negotiate", json!([DEED, round(ask * 0.93)])).unwrap();
    kept_books("buying it", || act("executePurchase", json!([DEED, ask, "cash", false, 1])).unwrap());
    at(|s, _| assert!(s.holderRel.as_ref().unwrap().0.iter().all(|(id, r)| (*id != them.id || r.deals.is_none()) && !id.starts_with("x:")), "you dealt with {}", them.name));
}

/// Nor can you call that owner about a building its lender is selling in a package.
#[cfg_attr(test, test)]
fn nobody_else_answers_for_a_lenders_package() {
    town(YEAR10);
    let lot = at(|s, p| {
        let free: Vec<String> = p.0.iter().filter(|(b, x)| x.class != AssetClass::Land && x.bldgArea.0 > 0.0 && s.holdings.get(b).is_none() && engine_rs::month::owners::holder_of(s, p, &mut lots::TownSnap::new(s, p), b).is_some()
            && !s.listings.iter().any(|l| l.bbl == *b) && s.approaches.get(b).is_none()).take(2).map(|x| x.0.clone()).collect();
        s.portfolios.get_or_insert_with(Vec::new).push(serde_json::from_value(json!({ "id": "pf-t", "bbls": free, "ask": 1e6, "gross": 1e6, "listedM": s.month.0, "expiresM": s.month.0 + 9.0, "cuts": 0,
            "sellerLender": BANK, "reo": true, "reason": "" })).unwrap());
        free[0].clone()
    });
    let e = act("approachOwner", json!([lot])).expect_err("somebody else sells it");
    assert!(e.contains(BANK), "{e}");
}

// ---------------------------------------------------------------- 2. your fund's buildings, when its time is up
/// Three buildings of a fund whose time is up: one that owes half of what it is worth, one that owes more than it is
/// worth on two loans, one that owes nothing.
fn fund_over() -> Vec<String> {
    town(YEAR10);
    at(|s, p| {
        let m = s.month.0;
        let mut own = vec![DEED.to_string()];
        let h0 = s.holdings.get(DEED).unwrap().clone();
        for _ in 0..2 {
            let (i, b) = s.rivals.iter().enumerate().filter(|(_, r)| r.failedM.is_none()).find_map(|(i, r)| r.bbls.iter()
                .find(|b| p.get(b).is_some_and(|x| x.bldgArea.0 > 5_000.0 && x.class.as_str() == "multifamily") && !s.cityJobs.iter().flatten().any(|j| j.bbl == **b)).map(|b| (i, b.clone()))).unwrap();
            s.rivals[i].bbls.retain(|x| *x != b);
            rivaldebt::drop_deed(s, i, &b);
            s.listings.retain(|l| l.bbl != b);
            let mut h = h0.clone();
            (h.bbl, h.yrApprV, h.yrApprY) = (b.clone(), Some(JsNum(1_200_000.0)), Some(JsNum((m / 12.0).floor())));
            s.holdings.set(&b, h);
            own.push(b);
        }
        let deep = s.holdings.get_mut(&own[1]).unwrap();
        let mut z = deep.loan.val().unwrap().clone();
        deep.loan.val_mut().unwrap().balance = JsNum(5_000_000.0);
        (z.product, z.balance, z.holder) = ("mezz".into(), JsNum(900_000.0), Some(MEZZ.into()));
        deep.mezz = Some(Nullable::Val(z));
        s.holdings.get_mut(&own[2]).unwrap().loan = Nullable::Null;
        for (_, h) in s.holdings.0.iter_mut() { (h.fundOwned, h.fundShare, h.jv) = (Some(true), None, None); }
        (s.syndications, s.workouts, s.facility) = (None, None, None);
        s.fund = Some(Nullable::Val(serde_json::from_value(json!({ "lend": true, "raisedM": m - 120.0, "size": 5e6, "uncalled": 0, "cash": 0, "called": 5e6, "distributed": 0, "lpDistributed": 0,
            "promotePaid": 0, "prefAccrued": 0, "investEndM": m - 60.0, "lifeEndM": m - 24.0, "extendedTo": m, "pref": 0.08, "promote": 0.2, "gpCommit": 150e3, "ffCommit": 4.85e6 })).unwrap()));
        own
    })
}
fn wind_down() {
    kept_books("the fund's end", || at(|s, p| {
        winddown::wind_down_fund(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p));
        assert!(s.news.iter().any(|n| n.q == s.month && n.text.contains("liquidating trust, mortgages included")), "{}", s.news[0].text);
    }));
}

#[cfg_attr(test, test)]
fn your_funds_trust_holds_its_buildings_and_owes_their_loans() {
    let own = fund_over();
    let was = at(|s, p| (lent(s, p, BANK), lent(s, p, MEZZ), capital(s, BANK), capital(s, MEZZ)));
    wind_down();
    let now = |when: &str| at(|s, p| {
        for b in &own { assert!(s.holdings.get(b).is_none() && stays(s, b, TRUST, when)); }
        // (what comes off the two lenders' books without the trust's buildings: each quarter they lend to others too)
        let (all, listed) = ((lent(s, p, BANK), lent(s, p, MEZZ)), s.listings.clone());
        s.listings.retain(|l| !own.contains(&l.bbl));
        let owed = (round(all.0 - lent(s, p, BANK)), round(all.1 - lent(s, p, MEZZ)));
        s.listings = listed;
        assert_eq!(owed, (5_555_958.0, 900_000.0), "{when}: the loans on its buildings are not on their lenders' books");
        all
    });
    assert_eq!(now("the month the fund ends"), (was.0, was.1), "the lenders' books changed when nothing was paid");
    at(|s, _| assert_eq!((capital(s, BANK), capital(s, MEZZ)), (was.2, was.3), "a lender lost money before anything was sold"));
    quarter();
    now("at the next quarter");
}

/// A portfolio loan is yours and its cash goes to you, so your fund's buildings cannot back one: you had the money, and at the
/// fund's end its trust had the buildings free of the loan.
#[cfg_attr(test, test)]
fn your_funds_buildings_cannot_back_your_loan() {
    let own = fund_over();
    at(|s, _| for b in &own { s.holdings.get_mut(b).unwrap().loan = Nullable::Null; s.holdings.get_mut(b).unwrap().mezz = None; });
    let cash = at(|s, _| s.cash.0);
    let bar = |b: &str| at(|s, p| {
        let rec = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), b).unwrap();
        engine_rs::actions::quotes::pledge_bar(s, &rec, s.holdings.get(b).unwrap())
    });
    for b in &own { assert_eq!(bar(b).as_deref(), Some("The fund owns this building, so it cannot back your portfolio loan."), "{b}"); }
    for product in ["savings", "harbor", "pelican", "commercial", "insurance"] { assert!(act("openFacility", json!([own, product, 0.5])).is_err(), "{product} lent on them"); }
    at(|s, _| assert!(s.facility.is_none() && s.cash.0 == cash));
    at(|s, _| for b in &own { s.holdings.get_mut(b).unwrap().fundOwned = None; });
    for b in &own { assert_eq!(bar(b), None, "{b} is yours"); }
}

/// The price pays the loans, first the first. What is over goes to the investors, out of town, and none of it to you.
#[cfg_attr(test, test)]
fn the_trusts_sale_pays_its_loans() {
    let own = fund_over();
    wind_down();
    let owed = [(555_958.0, 0.0), (5_000_000.0, 900_000.0), (0.0, 0.0)];
    for (b, (first, second)) in own.iter().zip(owed) {
        for price in [400_000.0, 1_200_000.0, 5_400_000.0, 7_000_000.0] {
            kept_books("the trust's sale", || at(|s, p| {
                let keep = s.clone();
                let was = (lent(s, p, BANK), lent(s, p, MEZZ), capital(s, BANK), capital(s, MEZZ), s.cash.0);
                assert_eq!(transfer::owner_sells(s, p, b, price), "x:receiver", "somebody else was paid");
                let case = format!("{first} and {second} owed, sold for {price}");
                assert_eq!((was.0 - lent(s, p, BANK), was.1 - lent(s, p, MEZZ)), (first, second), "{case}: the loans are not off the books");
                let net = round(price * (1.0 - COSTS));
                let (a, z) = (min(net, first), min(max(0.0, net - first), second));
                assert!((was.2 - capital(s, BANK) - (first - a)).abs() < WITHIN, "{case}: the bank lost {}", was.2 - capital(s, BANK));
                assert!((was.3 - capital(s, MEZZ) - (second - z)).abs() < WITHIN, "{case}: the second lender lost {}", was.3 - capital(s, MEZZ));
                assert_eq!(s.cash.0, was.4, "{case}: you were paid again");
                *s = keep;
            }));
        }
    }
}

/// A firm that had bought the loan is owed it until the sale, and paid then.
#[cfg_attr(test, test)]
fn a_firm_with_the_loan_is_paid_by_the_sale() {
    let own = fund_over();
    let firm = at(|s, _| {
        let id = s.rivals.iter().find(|r| r.failedM.is_none()).unwrap().id.clone();
        s.holdings.get_mut(&own[0]).unwrap().loan.val_mut().unwrap().holderFirmId = Some(id.clone());
        s.firmHeldLoans = Some(vec![GameStateFirmHeldLoansItem { bbl: own[0].clone(), firmId: id.clone(), paid: JsNum(500_000.0), bal: JsNum(555_958.0), m: s.month, payoff: None }]);
        id
    });
    wind_down();
    at(|s, p| {
        let cash = |s: &GameState| s.rivals.iter().find(|r| r.id == firm).unwrap().cash.0;
        let was = cash(s);
        engine_rs::month::fund::tick_firm_held_loans(s);
        assert!(s.firmHeldLoans.as_ref().unwrap().len() == 1 && cash(s) == was, "the loan is gone or paid before the building sold");
        transfer::owner_sells(s, p, &own[0], 1_200_000.0);
        assert_eq!(cash(s) - was, 555_958.0);
        engine_rs::month::fund::tick_firm_held_loans(s);
        assert!(s.firmHeldLoans.as_ref().unwrap().is_empty() && cash(s) == was + 555_958.0, "paid twice, or still owed");
    });
}

#[cfg_attr(test, test)]
fn the_trust_sells_to_a_firm_or_to_you() {
    let own = fund_over();
    wind_down();
    at(|s, _| (s.cash, s.loc.balance) = (JsNum(2e7), JsNum(0.0)));
    let ask = at(|s, _| for_sale(s, &own[2]).expect("it is for sale").ask.0);
    kept_books("buying from the trust", || act("executePurchase", json!([own[2], ask, "cash", false, 1])).unwrap());
    at(|s, _| assert!(s.holdings.get(&own[2]).is_some() && for_sale(s, &own[2]).is_none()));
    let left: Vec<(&str, &str)> = own[..2].iter().map(|b| (b.as_str(), TRUST)).collect();
    let months = play_until_sold(&left, 36);
    println!("sold after {months:?} months");
    assert!(months[0].is_some(), "no firm bought a building worth twice its loan in three years");
}

// ---------------------------------------------------------------- 3. a job sold as it stands
/// Your fund's job, with `owed` drawn on its construction loan, and the job stopped: who lent on it.
fn stop_the_job(owed: f64) -> String { stop_with(owed, None) }
/// (`spent`: of the fund's own money, where it is more than the recorded game's)
fn stop_with(owed: f64, spent: Option<f64>) -> String {
    town(YEAR1);
    let bank = at(|s, _| {
        let m = s.month.0;
        s.holdings.get_mut(SITE).unwrap().fundOwned = Some(true);
        let d = s.developments.get_mut(SITE).unwrap();
        (d.drawn, d.loanBalance) = (JsNum(owed), JsNum(owed));
        if let Some(x) = spent { d.equitySpent = JsNum(x); }
        s.fund = Some(Nullable::Val(serde_json::from_value(json!({ "raisedM": m - 6.0, "size": 5e6, "gpCommit": 150e3, "ffCommit": 4.85e6, "called": 5e6, "uncalled": 0, "cash": 3e6, "distributed": 0,
            "promotePaid": 0, "prefAccrued": 0, "investEndM": m + 60.0, "lifeEndM": m + 120.0, "pref": 0.08, "promote": 0.2 })).unwrap()));
        s.developments.get(SITE).unwrap().lender.clone().unwrap()
    });
    kept_books("stopping it", || act("stopFundJob", json!([SITE])).unwrap());
    bank
}

#[cfg_attr(test, test)]
fn whoever_took_the_job_has_it_for_sale() {
    for owed in [26_005.0, 900_000.0] {
        let bank = stop_the_job(owed);
        let holder = if owed > 100_000.0 { bank.as_str() } else { "the receiver" };
        at(|s, _| {
            assert!(stays(s, SITE, holder, "the month the job stops"));
            assert!(for_sale(s, SITE).unwrap().halfBuilt.is_some(), "its listing does not say what stands there");
            assert!(s.cityJobs.iter().flatten().any(|j| j.bbl == SITE && j.orphaned == Some(true) && j.listedM == Some(s.month)));
        });
        quarter();
        at(|s, _| assert!(stays(s, SITE, holder, "at the next quarter")));
    }
}

/// Stopping a job pays you for the work in it, and a builder pays far less for a stalled site. Stopped and bought back at that, the
/// job paid you for stopping it, as often as you liked. You can have it back for what it was taken at, and no less.
#[cfg_attr(test, test)]
fn a_stopped_job_is_not_sold_back_for_less() {
    for owed in [26_005.0, 900_000.0] {
        stop_with(owed, Some(2_000_000.0));
        let (took, ask) = at(|s, _| {
            (s.cash, s.loc.balance) = (JsNum(2e7), JsNum(0.0));
            s.fund.as_mut().unwrap().val_mut().unwrap().cash = JsNum(0.0);
            (s.exits.last().unwrap().price.0, for_sale(s, SITE).unwrap().ask.0)
        });
        assert!(ask < took, "{owed} owed: for sale at {ask}, taken at {took}");
        for (name, args) in [("executePurchase", json!([SITE, ask, "cash", false, 1])), ("buyListing", json!([SITE, "cash", 1])), ("buyListing", json!([SITE, "cash", 1, round(ask * 0.7)])), ("negotiate", json!([SITE, ask])), ("negotiate", json!([SITE, took - 1.0]))] {
            let e = act(name, args).expect_err(&format!("{owed} owed: {name} sold it back for less than {took}"));
            assert!(e.contains("will not sell it back to you for less"), "{name}: {e}");
        }
        at(|s, _| assert!(s.talks.as_ref().is_none_or(|t| t.get(SITE).is_none()), "a contract that cannot close"));
        kept_books("buying it back", || act("executePurchase", json!([SITE, took, "cash", false, 1])).unwrap());
        at(|s, _| assert!(s.holdings.get(SITE).is_some() && for_sale(s, SITE).is_none()));
    }
}

/// The price a builder pays is the lender's: what it is over or under what the lender took the job at is the lender's too.
#[cfg_attr(test, test)]
fn its_sale_pays_who_took_it() {
    for price in [40_000.0, 150_000.0, 2_000_000.0] {
        let owed = 900_000.0;
        let c0 = { town(YEAR1); at(|s, _| capital(s, &s.developments.get(SITE).unwrap().lender.clone().unwrap())) };
        let bank = stop_the_job(owed);
        kept_books("its sale", || at(|s, p| {
            let cash = s.cash.0;
            assert_eq!(transfer::owner_sells(s, p, SITE, price), "x:receiver", "somebody else was paid");
            let net = price * (1.0 - COSTS);
            assert!((capital(s, &bank) - c0 - (net - owed)).abs() < 2.0 * WITHIN, "sold for {price}: the lender is {} up on a loan of {owed}", capital(s, &bank) - c0);
            assert_eq!(s.cash.0, cash, "you were paid again");
        }));
    }
}

/// A builder takes the site on (month/orphans.rs rescue_one) and the lender is paid for it, with no private owner between.
#[cfg_attr(test, test)]
fn a_builder_buys_it_from_who_took_it() {
    for owed in [26_005.0, 900_000.0] {
        let bank = stop_the_job(owed);
        let holder = if owed > 100_000.0 { bank.as_str() } else { "the receiver" };
        let months = play_until_sold(&[(SITE, holder)], 48);
        assert!(months[0].is_some(), "nobody bought it in four years");
        at(|s, _| println!("{owed} owed: {} bought it after {months:?} months", buyer(s, SITE).unwrap()));
    }
}

// ---------------------------------------------------------------- 4. a deal with investors, in an older save
#[cfg_attr(test, test)]
fn a_deals_investors_keep_the_building_they_took() {
    town(YEAR10);
    at(|s, p| {
        let m = s.month.0;
        (s.facility, s.fund, s.workouts) = (None, None, None);
        (s.cash, s.loc.balance, s.insolventMs, s.underwaterMs) = (JsNum(-20_000.0), JsNum(1e9), JsNum(5.0), Some(JsNum(5.0)));
        s.syndications = Some(serde_json::from_value(json!({ DEED: { "bbl": DEED, "investor": "the investors", "formedM": m - 74.0, "lpShare": 0.5, "lpCommit": 100e3, "lpCalled": 100e3, "lpDist": 0,
            "gpIn": 100e3, "gpDist": 0, "hurdles": [0.08, 0.14], "promotes": [0.2, 0.3], "lpBal": [100e3, 100e3], "gpBal": 100e3, "lpCap": 100e3, "gpCap": 100e3, "pending": 0, "tagged": 0,
            "settled": 0, "lpFlows": [m - 74.0, -100e3] } })).unwrap());
        insolvency::insolvency_month(s, p);
        assert!(s.holdings.get(DEED).is_none() && s.news.iter().any(|n| n.text.contains("Investors removed you as manager")), "{}", s.news[0].text);
        assert!(stays(s, DEED, "the deal's investors", "the month they take it"));
        let li = for_sale(s, DEED).unwrap();
        assert!(li.reoBook.is_none() && li.reoSurplus.is_none_or(|x| x.claim.0 == 0.0 && x.juniors.is_none()), "its loans are paid: all of its price is theirs");
    });
    quarter();
    at(|s, p| {
        assert!(stays(s, DEED, "the deal's investors", "at the next quarter"));
        let (cash, c) = (s.cash.0, capital(s, BANK));
        assert_eq!(transfer::owner_sells(s, p, DEED, 1_000_000.0), "x:receiver");
        assert_eq!((s.cash.0, capital(s, BANK)), (cash, c));
    });
}

// ---------------------------------------------------------------- 5. what the news says of a closed firm
#[cfg_attr(test, test)]
fn no_partners_of_a_closed_firm_bid_at_auctions() {
    town(YEAR10);
    at(|s, p| {
        let closed: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM == Some(s.month) && s.rivals[i].bbls.is_empty()).collect();
        assert!(!closed.is_empty());
        s.month = JsNum(s.month.0 + 1.0);
        s.news.clear();
        for i in closed {
            let town = engine_rs::month::maturities::Town::new(s, p);
            deadfirm::dead_firm_month(s, &town, i, &mut engine_rs::month::firmend::StreetMemo::new());
        }
        assert!(!s.news.iter().any(|n| n.text.contains("bidding at foreclosure auctions")), "{}", s.news[0].text);
    });
}

#[cfg(not(test))]
fn main() {
    a_building_handed_back_is_its_lenders_to_sell();
    its_sale_pays_the_lender_then_you();
    a_second_loan_waits_for_the_sale();
    its_sale_pays_your_part_of_a_deal_with_investors();
    its_sale_pays_you_and_your_fund();
    a_firm_with_your_loan_gets_the_building();
    leased_land_is_its_lenders_to_sell_while_the_tenant_builds();
    the_city_leaves_a_lenders_lot_alone();
    you_can_buy_it_back();
    the_seller_is_named_and_no_made_up_owner();
    nobody_else_answers_for_a_lenders_package();
    your_funds_trust_holds_its_buildings_and_owes_their_loans();
    your_funds_buildings_cannot_back_your_loan();
    the_trusts_sale_pays_its_loans();
    a_firm_with_the_loan_is_paid_by_the_sale();
    the_trust_sells_to_a_firm_or_to_you();
    whoever_took_the_job_has_it_for_sale();
    a_stopped_job_is_not_sold_back_for_less();
    its_sale_pays_who_took_it();
    a_builder_buys_it_from_who_took_it();
    a_deals_investors_keep_the_building_they_took();
    no_partners_of_a_closed_firm_bid_at_auctions();
}

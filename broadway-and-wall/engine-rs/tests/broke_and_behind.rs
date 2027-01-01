//! A firm out of money, or behind on a loan: what is paid for it and what is not, who may act, and what a forced sale leaves it.
#![cfg(feature = "typed-state")]

use engine_rs::month::{facility, insolvency, lots, playerloans, playerworkout, portfolios, streetmonth::DeskViews, with_held};
use engine_rs::state::types::{GameState, ParcelRecord};
use engine_rs::state::{JsMap, JsNum, Nullable};
use serde_json::{json, Value};
use std::io::Read;

const DEED: &str = "1002870008";
const BANK: &str = "First Harbor Bank";
const MEZZ: &str = "Cordage Debt Partners";

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town(f: impl FnOnce(&mut GameState, &JsMap<ParcelRecord>)) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| lots::with_parcels(|p| {
        (s.facility, s.fund, s.syndications, s.workouts) = (None, None, None, None);
        f(s, p);
        Ok(())
    })).unwrap();
}
fn broke(s: &mut GameState) { (s.cash, s.loc.balance) = (JsNum(-5e6), JsNum(1e9)); }
fn flush(s: &mut GameState) { (s.cash, s.loc.balance) = (JsNum(5e6), JsNum(0.0)); }
fn file(s: &GameState) -> Option<Value> { s.workouts.as_ref().and_then(|w| w.get(DEED)).map(|w| serde_json::to_value(w).unwrap()) }
/// Appraised at `v` this year.
fn worth(s: &mut GameState, bbl: &str, v: f64) {
    let y = (s.month.0 / 12.0).floor();
    let h = s.holdings.get_mut(bbl).unwrap();
    (h.yrApprV, h.yrApprY) = (Some(JsNum(v)), Some(JsNum(y)));
}
/// What it would be worth on today's market.
fn today(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> f64 {
    let rec = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl).unwrap();
    let h = s.holdings.get(bbl).unwrap().clone();
    engine_rs::month::credit::live_holding_value(s, &mut DeskViews::new(p), &rec, &h)
}

/// The firm's last $316K went by itself on the missed payments of a loan $648K over its building, though the setting says it
/// pays nothing there. What the building is worth more than is still made up.
#[cfg_attr(test, test)]
fn no_last_cash_goes_on_a_hopeless_loan() {
    for (times, paid) in [(0.6, false), (3.0, true)] {
        town(|s, p| {
            let l = s.holdings.get_mut(DEED).unwrap().loan.val_mut().unwrap();
            (l.minDSCR, l.maxLTV, l.recourse) = (JsNum(0.0), JsNum(9.0), Some(false));
            l.maturityM = JsNum(s.month.0 + 60.0);
            let due = l.monthlyPmt.0 * 4.0;
            l.pastDue = Some(JsNum(due));
            l.balance.0 += due;
            l.arrearsMs = Some(JsNum(4.0));
            let owed = l.balance.0;
            worth(s, DEED, owed * times);
            let m = s.month.0;
            s.workouts = Some(serde_json::from_value(json!({ DEED: { "bbl": DEED, "lender": BANK, "startM": m - 1.0, "stage": "notice", "cause": "arrears",
                "cure": due, "decideM": m + 5.0, "asks": 0, "missedMs": 0 } })).unwrap());
            flush(s);
            playerworkout::tick_workouts(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p));
            assert_eq!((s.cash.0 < 5e6, file(s).is_none()), (paid, paid), "worth {times} of its debt: {} left", s.cash.0);
        });
    }
}

/// Four payments were missed on the mortgage and its lender said nothing: the mezzanine lender's file was in the way.
#[cfg_attr(test, test)]
fn the_first_lender_gives_its_own_notice() {
    for (stage, whose) in [("notice", BANK), ("foreclosure", MEZZ)] {
        town(|s, p| {
            let m = s.month.0;
            let h = s.holdings.get_mut(DEED).unwrap();
            let l = h.loan.val_mut().unwrap();
            (l.minDSCR, l.maxLTV, l.maturityM, l.arrearsMs) = (JsNum(0.0), JsNum(9.0), JsNum(m + 60.0), Some(JsNum(2.0)));
            let mut z = l.clone();
            (z.holder, z.arrearsMs) = (Some(MEZZ.into()), Some(JsNum(3.0)));
            h.mezz = Some(Nullable::Val(z));
            s.workouts = Some(serde_json::from_value(json!({ DEED: { "bbl": DEED, "lender": MEZZ, "junior": true, "startM": m - 1.0, "stage": stage, "cause": "arrears",
                "cure": 1000, "decideM": m + 5.0, "saleM": m + 5.0, "asks": 0, "missedMs": 0, "accrued": 5_000 } })).unwrap());
            let mezz = |s: &GameState| s.holdings.get(DEED).unwrap().mezz.as_ref().unwrap().val().unwrap().balance.0;
            let was = mezz(s);
            broke(s);
            s.month.0 += 1.0;
            let mut snap = lots::TownSnap::new(s, p);
            let rec = lots::resolve_rec(p, s, &mut snap, DEED);
            playerloans::tick_loan(s, &mut DeskViews::new(p), p, &mut snap, rec.as_ref(), DEED, 0.0, &mut 0.0);
            let f = file(s).unwrap();
            assert_eq!(f["lender"], json!(whose), "with the mezzanine lender's at {stage}");
            if stage == "notice" { assert!(mezz(s) >= was + 5_000.0, "the interest its default ran up is gone"); }
            if stage == "notice" { assert!(s.news.iter().any(|n| n.text.contains(BANK) && n.text.contains("opened a default file"))); }
        });
    }
}

/// Nor on the mezzanine loan's missed payments, while the mortgage is in default on a building worth less than both.
#[cfg_attr(test, test)]
fn nor_on_the_loan_behind_it() {
    for (times, paid) in [(0.6, false), (3.0, true)] {
        town(|s, p| {
            let m = s.month.0;
            let h = s.holdings.get_mut(DEED).unwrap();
            let l = h.loan.val_mut().unwrap();
            l.maturityM = JsNum(m + 60.0);
            let mut z = l.clone();
            (z.holder, z.arrearsMs, z.pastDue) = (Some(MEZZ.into()), Some(JsNum(2.0)), Some(JsNum(50_000.0)));
            let owed = l.balance.0 + z.balance.0;
            h.mezz = Some(Nullable::Val(z));
            worth(s, DEED, owed * times);
            s.workouts = Some(serde_json::from_value(json!({ DEED: { "bbl": DEED, "lender": BANK, "startM": m - 1.0, "stage": "notice", "cause": "arrears",
                "cure": 1000, "decideM": m + 5.0, "asks": 0, "missedMs": 0 } })).unwrap());
            flush(s);
            let mut snap = lots::TownSnap::new(s, p);
            let rec = lots::resolve_rec(p, s, &mut snap, DEED).unwrap();
            playerloans::service_mezz(s, &mut DeskViews::new(p), p, &mut snap, &rec, DEED, 0.0, &mut 0.0);
            let left = s.holdings.get(DEED).unwrap().mezz.as_ref().unwrap().val().unwrap().pastDue.map_or(0.0, |v| v.0);
            assert_eq!(left == 0.0, paid, "worth {times} of its debt: {left} still owed");
        });
    }
}

/// One free and clear building is all it has, worth four times what anyone in town would pay for it today.
fn one_deed(s: &mut GameState, p: &JsMap<ParcelRecord>) -> f64 {
    s.developments = JsMap::new();
    s.holdings.0.retain(|(b, _)| b == DEED);
    let h = s.holdings.get_mut(DEED).unwrap();
    (h.loan, h.mezz, h.jv, h.fundOwned, h.fundShare) = (Nullable::Null, None, None, None, None);
    let v = today(s, p, DEED) * 4.0;
    worth(s, DEED, v);
    v
}

/// A $60,000 bid took a building worth four times as much for good, where no bid at all would have left the rest to its owner.
#[cfg_attr(test, test)]
fn a_low_bid_leaves_you_no_worse_than_none() {
    town(|s, p| {
        let v = one_deed(s, p);
        (s.cash, s.loc.balance, s.insolventMs, s.underwaterMs) = (JsNum(-20_000.0), JsNum(1e9), JsNum(5.0), Some(JsNum(5.0)));
        insolvency::insolvency_month(s, p);
        assert!(s.holdings.get(DEED).is_none() && s.cash.0 >= 0.0, "they are paid");
        let e = serde_json::to_value(s.exits.last().unwrap()).unwrap();
        let li = s.listings.iter().find(|l| l.bbl == DEED).cloned().unwrap_or_else(|| panic!("sold at {} of {v:.0}, and nothing more to come", e["price"]));
        assert!(li.reoSurplus.is_some() && li.reserve.unwrap().0 > v / 2.0, "they hold it for a price");
        assert!(s.news.iter().any(|n| n.text.contains("turned down the best bid")), "{}", s.news[0].text);
        // and what it resells for is on the record of its sale, taxed, and among the building's deals in the net worth report
        s.nwMark = Some(serde_json::from_value(json!({ "m": s.month, "nw": 0, "deeds": {}, "firm": [], "flow": {} })).unwrap());
        let cash = s.cash.0;
        portfolios::settle_reo_surplus(s, DEED, li.reoSurplus.as_ref(), v);
        let r = serde_json::to_value(s.exits.last().unwrap()).unwrap()["resold"].clone();
        assert_eq!(r["cash"].as_f64().unwrap() - r["tax"].as_f64().unwrap(), s.cash.0 - cash);
        assert!(s.news[0].text.contains(e["address"].as_str().unwrap()), "{}", s.news[0].text);
        { let f = s.nwMark.as_ref().unwrap(); assert!(f.flow.get(DEED).is_some_and(|x| x[6].0 >= r["cash"].as_f64().unwrap()), "booked to no building"); }
    });
}

/// The same at a receiver's sale of the facility's buildings: the bidder paid what was left of the debt.
#[cfg_attr(test, test)]
fn nor_does_one_at_a_receivers_sale() {
    town(|s, p| {
        let v = one_deed(s, p);
        let m = s.month.0;
        s.facility = Some(serde_json::from_value(json!({ "bbls": [DEED], "balance": 50_000, "drawn": 50_000, "ratePct": 7, "lender": BANK, "productId": "x", "originM": m - 60.0, "maturityM": m - 4.0,
            "ioUntilM": m - 60.0, "amortYears": 25, "monthlyPmt": 400, "minDSCR": 1.2, "maxLTV": 0.7, "recourse": false, "accelM": m - 30.0, "accelWhy": "maturity" })).unwrap());   // (filed long enough ago for its sale to have come)
        s.cash = JsNum(1.0);
        facility::tick_facility(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p));
        assert!(s.facility.is_none() && s.holdings.get(DEED).is_none());
        let price = s.exits.last().unwrap().price.0;
        let li = s.listings.iter().find(|l| l.bbl == DEED).cloned().unwrap_or_else(|| panic!("sold at {price} of {v:.0}, and nothing more to come"));
        assert_eq!(li.reoSurplus.unwrap().owner, "player");
    });
}

/// A failed loan test took cash or nothing: with $1,000 of cash and a credit line that covers it, the lender swept the building.
/// Turned off, the switch keeps the line out of it too.
#[cfg_attr(test, test)]
fn a_failed_test_is_paid_from_the_line_when_the_cash_is_short() {
    for off in [false, true] {
        town(|s, p| {
            s.month = JsNum((s.month.0 / 3.0).floor() * 3.0 + 2.0);   // a quarter's last month: tests are read
            let loan = s.holdings.get(DEED).unwrap().loan.clone();
            one_deed(s, p);
            s.holdings.get_mut(DEED).unwrap().loan = loan;
            flush(s);
            s.cash = JsNum(1_000.0);
            s.noAutoCure = Some(off);
            let rec = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), DEED).unwrap();
            let v = today(s, p, DEED);
            worth(s, DEED, v);
            let m = s.month.0;
            {
                let l = s.holdings.get_mut(DEED).unwrap().loan.val_mut().unwrap();
                (l.originM, l.maturityM, l.maxLTV, l.sweep, l.testM, l.curedPaid) = (JsNum(m - 36.0), JsNum(m + 60.0), JsNum(9.0), false, None, None);
                (l.balance, l.breachMs, l.dscrFail) = (JsNum(v * 0.3), None, None);
                engine_rs::month::signing::recast_payment(l, m);
            }
            let h = s.holdings.get(DEED).unwrap().clone();
            let at = playerloans::dscr(s, &rec, &h).unwrap();
            assert!(at > 0.0, "the building earns nothing");
            s.holdings.get_mut(DEED).unwrap().loan.val_mut().unwrap().minDSCR = JsNum(at * 1.03);
            playerloans::tick_loan(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p), Some(&rec), DEED, 0.0, &mut 0.0);
            let l = s.holdings.get(DEED).unwrap().loan.val().unwrap();
            let (paid, drawn) = (l.curedPaid.map_or(0.0, |v| v.0), s.loc.balance.0);
            if off { assert!(paid == 0.0 && drawn == 0.0 && l.sweep, "{paid} paid, {drawn} drawn"); }
            else {
                assert!(paid > 1_000.0 && !l.sweep && (paid - 1_000.0 - drawn).abs() <= 1.0, "{paid} paid, {drawn} of it drawn");
                assert!(s.news.iter().any(|n| n.text.starts_with("Covenant cure") && n.text.contains("credit line")), "{}", s.news[0].text);
            }
        });
    }
}

/// The only offer that saved a building lapsed after two months, and no other came for a year. It stands on its terms while
/// the loan is due, and goes when the loan does.
#[cfg_attr(test, test)]
fn a_rescue_offer_stands_while_it_is_needed() {
    use engine_rs::month::privatecredit::{decline_private_borrow_quote, tick_private_borrow};
    town(|s, p| {
        let loan = s.holdings.get(DEED).unwrap().loan.clone();
        one_deed(s, p);
        s.holdings.get_mut(DEED).unwrap().loan = loan;
        flush(s);
        let v = today(s, p, DEED);
        worth(s, DEED, v);
        let m = s.month.0;
        {
            let h = s.holdings.get_mut(DEED).unwrap();
            h.lastPrivateBridgeM = None;
            let l = h.loan.val_mut().unwrap();
            (l.originM, l.maturityM, l.balance) = (JsNum(m - 36.0), JsNum(m + 4.0), JsNum((v * 0.9).round()));
        }
        (s.privateBorrowQuotes, s.privateQuoteCool) = (None, None);
        for r in s.rivals.iter_mut().filter(|r| r.failedM.is_none()).take(6) {
            r.capital = serde_json::from_value(json!("opportunity_fund")).unwrap();
            (r.mind, r.stressMs, r.cash) = (None, None, JsNum(2e8));
        }
        // (what they ask of a loan: 4 points over the index. This town's own firms ask more than any borrower pays, and lend nothing)
        for i in 0..s.rivals.len() {
            if s.rivals[i].cash.0 != 2e8 { continue; }
            let mut mind = engine_rs::month::mind::mind_of(s, &s.rivals[i]).clone();
            mind.premiumPp = JsNum(4.0);
            s.rivals[i].mind = Some(mind);
        }
        let mut tick = |s: &mut GameState| tick_private_borrow(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p));
        tick(s);
        let first = s.privateBorrowQuotes.as_ref().unwrap().first().cloned().expect("nobody offered");
        for _ in 0..8 {
            s.month.0 += 1.0;
            tick(s);
            let q = s.privateBorrowQuotes.as_ref().unwrap();
            assert_eq!(q.len(), 1);
            assert_eq!((&q[0].id, q[0].principal, q[0].ratePct, q[0].points, q[0].termM), (&first.id, first.principal, first.ratePct, first.points, first.termM));
            assert!(q[0].expiresM.0 > s.month.0, "it can be signed");
        }
        // declined, the building is not offered another for a year
        decline_private_borrow_quote(s, &first.id).unwrap();
        s.month.0 += 1.0;
        tick(s);
        assert!(s.privateBorrowQuotes.as_ref().unwrap().is_empty());
        // and one whose loan is repaid goes at once
        s.privateQuoteCool = None;
        tick(s);
        assert_eq!(s.privateBorrowQuotes.as_ref().unwrap().len(), 1);
        s.holdings.get_mut(DEED).unwrap().loan = Nullable::Null;
        tick(s);
        assert!(s.privateBorrowQuotes.as_ref().unwrap().is_empty());
    });
}

#[cfg(not(test))]
fn main() {
    no_last_cash_goes_on_a_hopeless_loan();
    nor_on_the_loan_behind_it();
    the_first_lender_gives_its_own_notice();
    a_low_bid_leaves_you_no_worse_than_none();
    nor_does_one_at_a_receivers_sale();
    a_failed_test_is_paid_from_the_line_when_the_cash_is_short();
    a_rescue_offer_stands_while_it_is_needed();
}

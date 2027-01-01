//! THE PORTFOLIO LOAN IS A LOAN LIKE ANY OTHER (month/facility.rs, month/poolquote.rs): sized as a loan on one building is,
//! dearer to the lender that lends more of the value, tested only as its lender tests, charged for being repaid early, a
//! missed payment stays owed, the building that carries the pool cannot leave it for the price of an empty one, and a
//! default takes six months of notice and a court's time, not a quarter.
#![cfg(feature = "typed-state")]

use engine_rs::month::{balloon, facility as fy, lots, playerquote as pq, poolquote, quote, refi, streetmonth::DeskViews, with_held};
use engine_rs::state::types::{Facility, GameState, ParcelRecord};
use engine_rs::state::{JsMap, JsNum, Nullable};
use serde_json::json;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// The saved town in its tenth year, the player owning its building and the first `n` listed ones, all without a loan.
fn town(n: usize, f: impl FnOnce(&mut GameState, &JsMap<ParcelRecord>, Vec<String>)) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| { (s.facility, s.fund, s.syndications, s.workouts) = (None, None, None, None); s.cash = JsNum(3e8); s.sponsor.events.clear(); Ok(()) }).unwrap();
    engine_rs::month::heldviews::new_hold(); engine_rs::actions::drop_copy();
    let l: Vec<(String, f64)> = with_held(|s| Ok(s.listings.iter().filter(|l| l.roll.as_ref().is_some_and(|r| !r.is_empty())).map(|l| (l.bbl.clone(), l.ask.0)).collect())).unwrap();
    let mut got = 0;
    for (b, px) in l {
        if got == n { break; }
        let t = engine_rs::actions::act_held("executePurchase", &json!([b, px, "cash", true, 1]).to_string()).unwrap();
        let h: serde_json::Value = serde_json::from_str(t.split('\u{1}').next().unwrap()).unwrap();
        if h["err"].is_null() { got += 1; }
    }
    assert_eq!(got, n, "bought {got} of {n}");
    with_held(|s| lots::with_parcels(|p| {
        for (_, h) in s.holdings.0.iter_mut() { h.loan = Nullable::Null; h.mezz = None; }
        s.month.0 += 24.0;   // past the months a lender lends on the price paid
        let mine = s.holdings.0.iter().map(|(b, _)| b.clone()).collect();
        f(s, p, mine);
        Ok(())
    })).unwrap();
}
fn quotes(s: &mut GameState, p: &JsMap<ParcelRecord>, pool: &[String]) -> Vec<poolquote::FQuote> { poolquote::facility_quotes(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p), pool) }
fn metrics(s: &mut GameState, p: &JsMap<ParcelRecord>) -> (f64, f64, Option<f64>, Option<f64>) { fy::facility_metrics(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p)) }
fn sign(s: &mut GameState, p: &JsMap<ParcelRecord>, pool: &[String], product: &str) {
    let q = quotes(s, p, pool).into_iter().find(|q| q.product_id == product).unwrap();
    assert!(q.available, "{product}: {:?}", q.why);
    fy::forget_appraisals(s, pool);
    s.facility = Some(fy::sign(s, &q, q.base, pool.to_vec(), false));
}
fn month(s: &mut GameState, p: &JsMap<ParcelRecord>) -> f64 {
    s.month.0 += 1.0;
    fy::tick_facility(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p))
}
fn f(s: &GameState) -> &Facility { s.facility.as_ref().unwrap() }
fn broke(s: &mut GameState) { (s.cash, s.loc.balance) = (JsNum(0.0), JsNum(1e9)); }
fn flush(s: &mut GameState, cash: f64) { (s.cash, s.loc.balance) = (JsNum(cash), JsNum(0.0)); }

/// One building read as a pool is offered what it is offered alone, by every lender that writes both.
#[cfg_attr(test, test)]
fn a_pool_of_one_is_a_building() {
    town(4, |s, p, mine| {
        let mut read = 0;
        for b in &mine {
            let one = quotes(s, p, std::slice::from_ref(b));
            let (rec, h) = (lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), b).unwrap(), s.holdings.get(b).unwrap().clone());
            let c = balloon::debt_collateral(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p), &h, &rec);
            let worth = engine_rs::month::networth::net_worth(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p));
            for q in &one {
                let pr = quote::product_by_id(q.product_id).unwrap();
                let kinds = [pq::Kind { klass: Some(&c.quote_class), condition: Some(h.condition.as_str()), w: 1.0 }];
                let lend = c.cost_cap.map_or(c.value, |k| k.min(c.value));
                let alone = pq::quote_on(s, &pr, lend, c.noi, &pq::Backing { kinds: &kinds, spread: 1.0, parts: false }, None, Some(worth), Some(c.value), Some((pr.lender, 0.0, 0.0)));
                assert!(q.base <= alone.principal && (q.base == 0.0 || q.rate_pct == alone.rate_pct), "{b} {}: {} at {} against {} at {}", q.product_id, q.base, q.rate_pct, alone.principal, alone.rate_pct);
                if q.base > 0.0 { read += 1; }
            }
        }
        assert!(read > 5, "only {read} offers read");
    });
}

/// A pool carries less risk than the same buildings one by one, and never more income or value than they have.
#[cfg_attr(test, test)]
fn pooling_adds_no_value() {
    town(4, |s, p, mine| {
        let all = quotes(s, p, &mine);
        let (mut value, mut noi) = (0.0, 0.0);
        for b in &mine { let q = &quotes(s, p, std::slice::from_ref(b))[0]; value += q.quality.value; noi += q.noi; }
        assert!((all[0].quality.value - value).abs() < 1.0 && (all[0].noi - noi).abs() < 1.0);
        for q in all.iter().filter(|q| q.available) {
            assert!(q.base <= q.max_ltv * value + 1.0, "{} writes {} on {value}", q.product_id, q.base);
            assert!(q.min_dscr <= q.need + 1e-9, "{}: keeps {} on a loan sized to {}", q.product_id, q.min_dscr, q.need);
        }
        assert!(all.iter().filter(|q| q.available).count() > 2);
    });
}

/// The lender tests what it says it tests: a life insurer's or a bond loan is not called for a fall in value; a bank's is.
#[cfg_attr(test, test)]
fn only_a_lender_that_tests_value_calls_for_it() {
    town(4, |s, p, mine| {
        let open: Vec<(&str, bool)> = quotes(s, p, &mine).iter().filter(|q| q.available).map(|q| (q.product_id, q.ltv_tested)).collect();
        let (bank, other) = (open.iter().find(|q| q.1), open.iter().find(|q| !q.1));
        let start = s.clone();
        for (id, tested) in [bank, other].into_iter().flatten() {
            *s = start.clone();
            sign(s, p, &mine, id);
            assert_eq!(fy::ltv_tested(f(s)), *tested);
            s.month.0 += 13.0;
            // a loan at the top of its value, all coverage waived: only the value test is left
            let value = metrics(s, p).0;
            let max = f(s).maxLTV.0;
            { let x = s.facility.as_mut().unwrap(); (x.balance, x.minDSCR) = (JsNum((value * (max + 0.05)).round()), JsNum(0.0)); }
            let was = f(s).balance.0;
            let (v, n, d, l) = metrics(s, p);
            let need = fy::cure_of(s, v, n, d, l);
            assert_eq!(need > 0.0, *tested, "{id}: asks {need}");
            month(s, p);
            assert_eq!(was - f(s).balance.0 > 0.04 * value, *tested, "{id}: {was} then {}", f(s).balance.0);
        }
        assert!(bank.is_some() && other.is_some(), "{open:?}");
    });
}

/// A payment not made is owed, on top of the balance, until it is paid. Then a default file, six months of notice, a filing and a sale.
#[cfg_attr(test, test)]
fn a_missed_payment_stays_owed() {
    town(3, |s, p, mine| {
        sign(s, p, &mine, "harbor");
        s.month.0 += 13.0;
        s.facility.as_mut().unwrap().minDSCR = JsNum(0.0);
        let (bal, m0) = (f(s).balance.0, s.month.0);
        broke(s);
        assert_eq!(month(s, p), 0.0);
        let (late, pmt) = (f(s).pastDue.unwrap().0, f(s).monthlyPmt.0);
        // (the payment that was due, a little under the next one: a building's loan too is paid down over what is owed with it)
        assert!((late / pmt - 1.0).abs() < 0.02 && f(s).balance.0 > bal, "owes {late} of {pmt}, balance {} from {bal}", f(s).balance.0);
        // the money is there again: it is all paid, with the month's own payment
        let start = s.clone();
        flush(s, 5e7);
        let out = month(s, p);
        assert!((out - 2.0 * pmt).abs() < 0.02 * pmt, "paid {out}, two of {pmt}");
        assert!(f(s).pastDue.is_none_or(|v| v.0 == 0.0) && f(s).arrearsMs.unwrap().0 == 0.0 && f(s).balance.0 < bal);
        // it never comes: a default file on the third month, the filing six months on, the sale a July after fourteen more
        *s = start;
        while f(s).defaultM.is_none() { month(s, p); }
        assert_eq!(f(s).defaultM.unwrap().0 - m0, engine_rs::month::tables::DEFAULT_DPD_M);
        while f(s).accelM.is_none() { month(s, p); }
        assert_eq!(f(s).accelM.unwrap().0 - f(s).defaultM.unwrap().0, fy::NOTICE_M);
        let sale = fy::sale_month(f(s)).unwrap();
        assert!(sale - s.month.0 >= 14.0 && sale - s.month.0 < 26.0, "sale {} months after the filing", sale - s.month.0);
        while s.month.0 + 1.0 < sale { month(s, p); assert!(s.facility.is_some() && mine.iter().all(|b| s.holdings.get(b).is_some())); }
        month(s, p);
        assert!(s.facility.is_none() && mine.iter().any(|b| s.holdings.get(b).is_none()), "nothing was sold");
    });
}

/// The building that earns the most leaves only for a paydown that keeps the income behind each dollar left where it was.
#[cfg_attr(test, test)]
fn the_best_building_cannot_leave_for_the_price_of_the_worst() {
    town(4, |s, p, mine| {
        sign(s, p, &mine, "harbor");
        let (_, noi, _, _) = metrics(s, p);
        let bal = f(s).balance.0;
        let start = s.clone();
        for b in &mine {
            *s = start.clone();
            let r = refi::release_cost(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p), b);
            assert!(r.principal > 0.0 && r.principal <= bal);
            refi::let_go(s, b, r.principal);
            let left = metrics(s, p).1;
            assert!(s.facility.is_none() || left / f(s).balance.0 >= noi / bal * 0.9999, "{b}: {} on {} left of {} on {bal}", left, f(s).balance.0, noi);
        }
    });
}

/// Early money costs what the loan says it does, on a paydown and a release, and nothing on what was missed.
#[cfg_attr(test, test)]
fn repaying_early_costs_what_the_loan_says() {
    town(3, |s, p, mine| {
        let id = quotes(s, p, &mine).iter().filter(|q| q.available).find(|q| q.prepay != "open").map(|q| q.product_id).expect("no loan with a charge");
        sign(s, p, &mine, id);
        let (m, bal) = (s.month.0, f(s).balance.0);
        let all = fy::pool_penalty(f(s), bal, m, &s.econ);
        assert!(all > 0.0, "{id} charges nothing in its first month");
        assert!(refi::release_cost(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p), &mine[0]).penalty > 0.0);
        s.facility.as_mut().unwrap().pastDue = Some(JsNum(50_000.0));
        assert_eq!(fy::pool_penalty(f(s), 50_000.0, m, &s.econ), 0.0);
        assert_eq!(fy::pool_penalty(f(s), bal, f(s).prepayUntilM.unwrap().0, &s.econ), 0.0, "open once its term is up");
    });
}

#[cfg(not(test))]
fn main() {
    a_pool_of_one_is_a_building();
    pooling_adds_no_value();
    only_a_lender_that_tests_value_calls_for_it();
    a_missed_payment_stays_owed();
    the_best_building_cannot_leave_for_the_price_of_the_worst();
    repaying_early_costs_what_the_loan_says();
}

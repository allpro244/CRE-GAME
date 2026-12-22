//! A private owner takes home what its buildings leave it, as a syndicator's investors do: a quarter of what the year's income
//! has over once its bills are met. The income tax run up since January and the money it has signed for stay in the account
//! (month/payout.rs, month/room.rs), and a firm that pays its owners is not read as one falling behind (month/rivalbook.rs).
//! It used to keep every dollar for ever.
#![cfg(feature = "typed-state")]

use engine_rs::month::{firmbills, lots, maturities::Town, payout, rivalsmonth, room, tables as T, with_held};
use engine_rs::state::{types::*, JsNum};
use std::io::Read;

const OWNERS: [CapitalSource; 5] = [CapitalSource::PrivateOperator, CapitalSource::FamilyOffice, CapitalSource::CrossBorder, CapitalSource::OwnerUser, CapitalSource::DeveloperOwner];

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn hold(state: &[u8]) {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
}
/// December 2019, a quarter's last month and the last payout before January's tax.
fn december() { hold(include_bytes!("../regress/conserve-550991-m239.state.json.gz")); }

fn n(v: Option<JsNum>) -> f64 { v.map_or(0.0, |v| v.0) }
/// The firm's year at the cash it has: what its income leaves after its bills, the tax run up since January, and what it has signed for.
fn year(s: &GameState, i: usize) -> (f64, f64, f64) {
    lots::with_parcels(|p| Town::new(s, p).read(s, |lp, recs, _| {
        let b = firmbills::bills_of(s, lp, recs, &s.rivals[i]);
        (b.noi12 - b.uses12, b.taxable.max(0.0) * T::INCOME_TAX_RATE * (s.month.0 % 12.0 + 1.0) / 12.0, room::contracted_equity(s, recs, &s.rivals[i], None))
    }))
}
fn pay(s: &mut GameState, i: usize) -> f64 {
    let (was, aum) = (n(s.rivals[i].distributed), n(s.rivals[i].aum));
    lots::with_parcels(|p| { let town = Town::new(s, p); payout::rival_payout_month(s, &town, i, aum) });
    n(s.rivals[i].distributed) - was
}
/// The private owners a payout is open to: on time with their loans, not building, no more borrowed than they mean to, and
/// with income left over once the year's bills are met.
fn payers(s: &GameState) -> Vec<usize> {
    (0..s.rivals.len()).filter(|&i| {
        let r = &s.rivals[i];
        let Some(m) = r.mind.as_ref() else { return false };
        r.failedM.is_none() && r.retiredM.is_none() && OWNERS.contains(&m.capital) && n(r.stressMs) == 0.0 && !payout::swept_now(r) && !r.bbls.is_empty()
            && !s.cityJobs.iter().flatten().any(|j| j.firmId.as_deref() == Some(r.id.as_str()))
            && r.debt.0 <= m.ltvTarget.0 * n(r.aum) && year(s, i).0 > 0.0
    }).collect()
}

#[cfg_attr(test, test)]
fn owners_are_paid_and_january_is_still_met() {
    december();
    let mut paid: Vec<(String, f64)> = Vec::new();
    with_held(|s| {
        assert_eq!(s.month.0 % 12.0, 11.0, "the fixture is not a December");
        for i in payers(s) {
            // money for the tax and the lots it has signed for, and half a quarter's payout on top
            let (left, tax, signed) = year(s, i);
            s.rivals[i].cash = JsNum((tax + signed + left / 8.0).round());
            let (left, tax, signed) = year(s, i);
            let (cash, out) = (s.rivals[i].cash.0, pay(s, i));
            let r = &s.rivals[i];
            assert!(out > 0.0, "{} ({}) has {left:.0} a year left after its bills and paid its owners nothing", r.name, r.mind.as_ref().unwrap().capital.as_str());
            assert!(out <= left / 4.0 + 1.0, "{}: paid {out:.0} in a quarter out of {left:.0} a year", r.name);
            assert!(cash - out >= tax + signed - 1.0, "{}: paid {out:.0} of {cash:.0} and left {:.0} for {tax:.0} of tax and {signed:.0} signed for", r.name, cash - out);
            paid.push((r.id.clone(), n(r.lineBal)));
        }
        Ok(())
    })
    .unwrap();
    assert!(paid.len() >= 5, "{} private owners with income left after their bills: too few to test anything", paid.len());
    // January: the year's tax and the month's loan payments, out of what the payout left
    let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    assert!(!run.starts_with("error"), "{}", &run[..run.len().min(300)]);
    with_held(|s| {
        assert_eq!(s.month.0 % 12.0, 0.0);
        let mut behind = Vec::new();
        for (id, line) in &paid {
            let r = s.rivals.iter().find(|r| r.id == *id).unwrap();
            let late = firmbills::rows_of(s, id).iter().filter(|x| n(x.arrearsMs) > 0.0).count();
            let drew = n(r.lineBal) - line;
            if n(r.stressMs) > 0.0 || late > 0 || drew > 0.0 { behind.push(format!("{} ({late} loans late, {drew:.0} drawn on its line, {:.0} in the account)", r.name, r.cash.0)); }
        }
        assert!(behind.is_empty(), "{} of {} owners paid in December are behind or borrowing in January: {}", behind.len(), paid.len(), behind.join("; "));
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn one_rule_for_every_owner_paid_out_of_income() {
    december();
    with_held(|s| {
        let i = payers(s)[0];
        let start = s.clone();
        let mut outs = Vec::new();
        for k in OWNERS.into_iter().chain([CapitalSource::Syndicator]) {
            *s = start.clone();
            s.rivals[i].mind.as_mut().unwrap().capital = k;
            s.rivals[i].cash = JsNum(1.0e9);
            let left = year(s, i).0;
            let out = pay(s, i);
            assert_eq!(out, (left / 4.0).round(), "{}: a year leaves {left:.0} after interest, principal, the office and the tax", k.as_str());
            outs.push(out);
        }
        // a merchant builder keeps its money for its next job
        *s = start.clone();
        s.rivals[i].mind.as_mut().unwrap().capital = CapitalSource::MerchantBuilder;
        s.rivals[i].cash = JsNum(1.0e9);
        assert_eq!(pay(s, i), 0.0);
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn the_price_of_a_signed_lot_is_spoken_for() {
    december();
    with_held(|s| {
        let i = payers(s).into_iter().find(|&i| year(s, i).2 == 0.0).expect("an owner with nothing signed");
        let id = s.rivals[i].id.clone();
        let lot = "a lot under contract";
        let plan = serde_json::json!({ "bbl": lot, "use": "office", "floors": 4, "plate": 5000, "spec": 0.5, "ltc": 0.6, "decidedM": s.month, "breakM": s.month.0 + 6.0, "firmId": id,
            "contract": { "price": 4.0e6, "deposit": 4.0e5, "holder": "h", "limit": 5.0e6 } });
        s.cityPlans.get_or_insert_with(Vec::new).push(serde_json::from_value(plan).unwrap());
        let held = |s: &GameState, except: Option<&str>| lots::with_parcels(|p| Town::new(s, p).read(s, |_, recs, _| room::contracted_equity(s, recs, &s.rivals[i], except)));
        assert_eq!((held(s, None), held(s, Some(lot))), (3.6e6, 0.0), "the price less the deposit, but not against the lot's own deal");
        // a payout leaves it in the account
        let (left, tax, signed) = year(s, i);
        s.rivals[i].cash = JsNum((tax + signed + left / 8.0).round());
        let (_, tax, _) = year(s, i);
        let out = pay(s, i);
        assert!(out > 0.0 && s.rivals[i].cash.0 >= 3.6e6 + tax - 1.0, "paid {out:.0} and left {:.0}", s.rivals[i].cash.0);
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn a_firm_that_pays_its_owners_is_not_behind_the_street() {
    hold(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    with_held(|s| {
        let yr = s.month.0 / 12.0;
        assert_eq!(yr.fract(), 0.0, "the fixture is not a January");
        let i = s.rivals.iter().position(|r| r.failedM.is_none() && r.eqHist.as_ref().is_some_and(|h| h.len() >= 2) && r.record.as_ref().is_some_and(|x| x.yr.len() >= 6)).unwrap();
        // its buildings made 10 on 100 and its owners were paid 20: the year is a gain of 10, on 90 left in the firm
        let r = &mut s.rivals[i];
        let h = r.eqHist.as_mut().unwrap();
        let k = h.len();
        (h[k - 2].1, h[k - 1].1) = (JsNum(1.0e8), JsNum(0.9e8));
        let y = &mut r.record.as_mut().unwrap().yr;
        let k = y.len();
        (y[k - 4], y[k - 1]) = (JsNum(1.0), JsNum(1.1));
        let id = r.id.clone();
        rivalsmonth::year_on_record(s);
        let line = s.firmLog.iter().flatten().rev().find(|x| x.firmId == id && x.kind == FirmMove::Year).unwrap();
        assert!(line.text.contains(": +10% on its equity"), "{}", line.text);
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    owners_are_paid_and_january_is_still_met();
    one_rule_for_every_owner_paid_out_of_income();
    the_price_of_a_signed_lot_is_spoken_for();
    a_firm_that_pays_its_owners_is_not_behind_the_street();
}

//! What a borrower has done with a lender (month/lenderfile.rs): every kind of loan counts, a portfolio loan too, a bank takes
//! more off its rate for more of your borrowing, and a save from before the records were kept opens with what it can show.
#![cfg(feature = "typed-state")]

use engine_rs::month::{ledgerbook, lenderfile, lots, playerquote, quote, rivaldebt, with_held};
use engine_rs::state::types::{Facility, GameState, LossClass};
use engine_rs::state::JsNum;
use serde_json::json;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// The saved town in its tenth year: one building, with a First Harbor loan on it.
fn town(f: impl FnOnce(&mut GameState)) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| { f(s); Ok(()) }).unwrap();
}
const DEED: &str = "1002870008";
const BANK: &str = "First Harbor Bank";
const BONDS: &str = "Meridian Street Capital";

fn facility(s: &mut GameState, lender: &str, product: &str, balance: f64) {
    let m = s.month.0;
    s.facility = Some(serde_json::from_value::<Facility>(json!({ "bbls": [DEED], "balance": balance, "drawn": balance, "ratePct": 6.0, "lender": lender, "productId": product,
        "originM": m, "maturityM": m + 120.0, "ioUntilM": m, "amortYears": 30, "monthlyPmt": balance / 160.0, "minDSCR": 1.0, "maxLTV": 0.9, "recourse": false })).unwrap());
}
fn months(s: &mut GameState, n: usize) {
    for _ in 0..n {
        s.month.0 += 1.0;
        lots::with_parcels(|p| ledgerbook::tick_ledger(s, p, &mut lots::TownSnap::new(s, p)));
        lenderfile::roll_yours(s);
    }
}

/// The owner's case: one loan across the buildings, years of it, and the lender remembered none of them.
#[cfg_attr(test, test)]
fn a_portfolio_loan_is_history_with_its_lender() {
    town(|s| {
        s.holdings.get_mut(DEED).unwrap().loan = engine_rs::state::Nullable::Null;
        s.lenderFiles = None;
        lenderfile::note_borrowed(s, BONDS, 20e6);
        facility(s, BONDS, "conduit", 20e6);
        months(s, 60);
        let f = lenderfile::yours(s).get(BONDS).cloned().expect("no file with the lender of the only loan");
        assert_eq!((f.loans.0, f.lent.0, f.paidM.0, f.lateM.0), (1.0, 20e6, 60.0, 0.0));
        assert!(f.owed5.0 > 17e6 && f.owed5.0 < 18e6, "five years at $20M averages {}", f.owed5.0);
        assert!(lenderfile::your_share(s, BONDS) > 0.99);
        assert_eq!(lenderfile::your_off(s, BONDS), 0.0, "a lender that sells its loans gives nothing for it");
        assert_eq!(lenderfile::your_months(s).0, 60.0);
        // a loan past its date and unpaid is late, as a missed payment is
        s.facility.as_mut().unwrap().noticedM = Some(s.month);
        months(s, 1);
        assert_eq!(lenderfile::yours(s).get(BONDS).unwrap().lateM.0, 1.0);
        s.facility.as_mut().unwrap().noticedM = None;
        s.facility.as_mut().unwrap().arrearsMs = Some(JsNum(1.0));
        months(s, 1);
        assert_eq!(lenderfile::yours(s).get(BONDS).unwrap().lateM.0, 2.0);
    });
}

/// Two lenders for thirty months is thirty months of payments, not sixty, and what is older than ten years is off the record.
#[cfg_attr(test, test)]
fn a_month_is_one_month_whoever_you_owe() {
    town(|s| {
        (s.lenderFiles, s.payLog) = (None, None);
        facility(s, BONDS, "conduit", 20e6);
        s.facility.as_mut().unwrap().arrearsMs = Some(JsNum(1.0));
        months(s, 2);
        s.facility.as_mut().unwrap().arrearsMs = None;
        months(s, 28);
        assert_eq!(lenderfile::your_months(s), (28.0, 2.0));
        months(s, 100);
        assert_eq!(lenderfile::your_months(s), (120.0, 0.0));
        // nothing owed is nothing paid
        s.facility = None;
        s.holdings.get_mut(DEED).unwrap().loan = engine_rs::state::Nullable::Null;
        s.loc.balance = JsNum(0.0);
        months(s, 20);
        assert_eq!(lenderfile::your_months(s), (100.0, 0.0));
    });
}

/// Money owed to a firm in town is part of what you owe: a bank with a tenth of your borrowing is not your only lender.
#[cfg_attr(test, test)]
fn a_private_loan_is_borrowing_too() {
    town(|s| {
        s.lenderFiles = None;
        let l = s.holdings.get(DEED).unwrap().loan.val().unwrap().balance.0;
        facility(s, "Quayle & Co.", "conduit", l * 9.0);
        months(s, 200);
        let share = lenderfile::your_share(s, BANK);
        assert!(share > 0.05 && share < 0.2, "{share} of it at the bank");
    });
}

/// A bank that lost money on a firm gives it nothing for the business that ended so.
#[cfg_attr(test, test)]
fn a_loss_ends_a_firms_discount() {
    town(|s| {
        months(s, 24);
        let (id, bank) = s.rivals.iter().filter(|r| r.failedM.is_none()).find_map(|r| {
            let me = lenderfile::Regular::firm(s, &r.id);
            r.owed5.as_ref()?.0.iter().find(|(l, _)| me.off(l) > 0.0).map(|(l, _)| (r.id.clone(), l.clone()))
        }).expect("no firm with a bank's discount");
        let who = rivaldebt::Who { borrower: "it".into(), id: Some(id.clone()), bbl: None, cls: LossClass::Income, how: None, why: None };
        rivaldebt::charge_lender_loss(s, &bank, 1e5, Some(who));
        assert_eq!(lenderfile::Regular::firm(s, &id).off(&bank), 0.0);
        s.month.0 += 120.0;
        assert!(lenderfile::Regular::firm(s, &id).off(&bank) > 0.0, "ten years on it is off its record");
    });
}

/// A bank's rate for you falls with the part of your borrowing it has had, and a loan in trouble there takes that away.
#[cfg_attr(test, test)]
fn a_bank_takes_more_off_for_more_of_your_borrowing() {
    town(|s| {
        s.lenderFiles = None;
        s.creditRec = None;
        months(s, 1);
        let all = lenderfile::your_off(s, BANK);
        assert!(all > 0.02 && all < 0.24, "{all} points off with everything you owe there");
        facility(s, BONDS, "conduit", 50e6);
        months(s, 36);
        let part = lenderfile::your_off(s, BANK);
        assert!(part < all / 2.0, "{part} points off with a small part of it there, {all} with all");
        let p = quote::product_by_id("harbor").unwrap();
        assert!((playerquote::rate_off(s, &p) - part).abs() < 1e-9, "the quote takes off what the page says");
        s.facility = None;
        s.holdings.get_mut(DEED).unwrap().loan.val_mut().unwrap().arrearsMs = Some(JsNum(1.0));
        assert_eq!(lenderfile::your_off(s, BANK), 0.0, "behind on its loan");
    });
}

/// A save from before the records: the loans you have, since they were made, said to be at least that.
#[cfg_attr(test, test)]
fn an_older_save_opens_with_the_loans_it_has() {
    town(|s| {
        s.lenderFiles = None;
        let l = s.holdings.get(DEED).unwrap().loan.val().unwrap().clone();
        let f = lenderfile::yours(s).get(BANK).cloned().unwrap();
        assert_eq!((f.since.0, f.loans.0, f.older), (l.originM.0, 1.0, Some(true)));
        assert!(f.owed5.0 > 0.0 && f.owed5.0 < l.balance.0);
        assert!(lenderfile::yours(s).get(BONDS).is_none());
    });
}

/// Firms are held to the same: what each owed each lender, averaged, and the banks' share of it off their rate.
#[cfg_attr(test, test)]
fn a_firm_keeps_the_same_history() {
    town(|s| {
        months(s, 24);
        let (mut banked, mut with) = (0, 0);
        for r in s.rivals.iter().filter(|r| r.failedM.is_none()) {
            let Some(o) = &r.owed5 else { continue };
            with += 1;
            assert!(o.0.iter().all(|(_, v)| v.0 > 0.0), "{} averages {:?}", r.name, o.0.iter().map(|x| x.1 .0).collect::<Vec<_>>());
            let me = lenderfile::Regular::firm(s, &r.id);
            let shares: f64 = o.0.iter().map(|(l, _)| me.share(l)).sum();
            assert!((shares - 1.0).abs() < 1e-6, "{}: shares sum to {shares}", r.name);
            if o.0.iter().any(|(l, _)| me.off(l) > 0.0) { banked += 1; }
        }
        assert!(with > 3 && banked > 0, "{with} firms with a history, {banked} with a bank's discount");
    });
}

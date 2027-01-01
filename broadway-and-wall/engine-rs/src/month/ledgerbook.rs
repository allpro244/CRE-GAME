//! The street's loan ledger squared each month (ledger.ts `tickLedger`): rows whose deed changed
//! hands or whose borrower died come off; paper held by a note buyer says so (`heldBy`); a firm's
//! debt re-summed from its rows, its line and its jobs (a drift booked to the line or paid down);
//! and each desk's book in this town by collateral class (`classBook`).
//!
//! THE CLASSED LOAN BOOK. loanbook.ts `cityLoanBook(s, parcels)` with the collateral's class read
//! off each deed (resolveRec), summed by holder and class as `deskTotals(...).byClass`. It mirrors
//! lenders.rs `city_loan_book` (another session's file, which reads the book without parcels and so
//! without classes) loan for loan, in the same order: only the holder, the class and the balance are
//! kept here.
use crate::jsnum::round;
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::lots::{self, TownSnap};
use super::firmreview::FxSet;
use super::pricing::line_lender;
use super::tables as T;
use super::{rivalbook, rivaldebt};

fn truthy(x: &Option<String>) -> bool { x.as_deref().is_some_and(|s| !s.is_empty()) }
fn or(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }

/// loanbook.ts cityLoanBook(s, parcels), each loan as (holder, class, balance)
pub fn classed_loan_book(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> Vec<(String, Option<String>, f64)> {
    loans_on(s, p, snap).into_iter().map(|(h, k, b)| (h.to_string(), k.map(String::from), b)).collect()
}
/// classed_loan_book, the names lent.
fn loans_on<'a>(s: &'a GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> Vec<(&'a str, Option<&'a str>, f64)> {
    let mut out: Vec<(&str, Option<&str>, f64)> = Vec::with_capacity(s.cityLoans.as_ref().map_or(0, |l| l.len()) + s.streetLoans.as_ref().map_or(0, |l| l.len()) + 64);
    let mut klass_of = |bbl: &str| lots::resolve_rec(p, s, snap, bbl).map(|r| r.class.as_str());
    for (_, h) in s.holdings.0.iter() {
        if let Some(ln) = h.loan.val().filter(|l| l.balance.0 > 0.0) {
            let holder = ln.holder.as_deref().or_else(|| T::get(T::PRODUCT_LENDER, &ln.product));
            if let Some(holder) = holder.filter(|x| !x.is_empty()) { out.push((holder, klass_of(&h.bbl), ln.balance.0 * or(ln.share, 1.0))); }
        }
        if let Some(mz) = h.mezz.as_ref().and_then(|m| m.val()).filter(|m| m.balance.0 > 0.0) {
            out.push((mz.holder.as_deref().unwrap_or("Cordage Debt Partners"), klass_of(&h.bbl), mz.balance.0));
        }
    }
    if let Some(f) = s.facility.as_ref().filter(|f| f.balance.0 > 0.0) { out.push((&f.lender, None, f.balance.0)); }
    for (_, d) in s.developments.0.iter() {
        if !(d.loanBalance.0 > 0.0) { continue; }
        out.push((d.lender.as_deref().unwrap_or(T::CONSTRUCTION_LENDER), Some("construction"), d.loanBalance.0 * or(d.share, 1.0)));
    }
    if let Some(line) = line_lender(s).map(|l| l.name.as_str()).filter(|n| !n.is_empty()) {
        if s.loc.balance.0 > 0.0 { out.push((line, None, s.loc.balance.0)); }
    }
    if let Some(cl) = &s.cityLoans {
        for (_, x) in cl.0.iter() {
            if !(x.balance.0 > 0.0) || truthy(&x.heldBy) { continue; }
            out.push((&x.lender, Some(&x.klass), x.balance.0 * or(x.share, 1.0)));
        }
    }
    if let Some(sl) = &s.streetLoans {
        for (_, x) in sl.0.iter() {
            if !(x.balance.0 > 0.0) { continue; }
            out.push((&x.lender, Some(&x.klass), x.balance.0 * or(x.share, 1.0)));
        }
    }
    for (bbl, _, lender, _, balance) in super::portfolios::owed_till_sold(s) { out.push((lender, klass_of(bbl), balance)); }
    for r in &s.rivals {
        if r.failedM.is_some() || !(or(r.lineBal, 0.0) > 0.0) || !truthy(&r.lineBank) { continue; }
        out.push((r.lineBank.as_deref().unwrap(), None, r.lineBal.unwrap().0));
    }
    for j in s.cityJobs.as_deref().unwrap_or(&[]) {
        if !truthy(&j.firmId) {
            if let Some(m) = j.merchant.as_ref().filter(|m| truthy(&m.lender) && m.loan.0 > 0.0) {
                out.push((m.lender.as_deref().unwrap(), Some("construction"), m.loan.0));
                continue;
            }
        }
        if !truthy(&j.firmId) || !(or(j.debt, 0.0) > 0.0) { continue; }
        out.push((j.lender.as_deref().unwrap_or(T::CONSTRUCTION_LENDER), Some("construction"), or(j.debt, 0.0) * or(j.share, 1.0)));
    }
    out
}
/// loanbook.ts deskTotals(book).byClass: by holder, then class, in first-seen order
fn by_class<'a>(book: &[(&'a str, Option<&'a str>, f64)]) -> Vec<(&'a str, Vec<(&'a str, f64)>)> {
    let mut by: Vec<(&str, Vec<(&str, f64)>)> = Vec::new();
    for &(holder, klass, bal) in book {
        let i = match by.iter().position(|(k, _)| *k == holder) { Some(i) => i, None => { by.push((holder, Vec::new())); by.len() - 1 } };
        let Some(k) = klass.filter(|k| !k.is_empty()) else { continue };
        let t = &mut by[i].1;
        match t.iter_mut().find(|(c, _)| *c == k) { Some(x) => x.1 += bal, None => t.push((k, bal)) }
    }
    by
}

/// ledger.ts paperHeldBy
fn paper_held_by(s: &GameState, bbl: &str) -> Option<String> {
    if s.notes.as_deref().unwrap_or(&[]).iter().any(|n| n.bbl == bbl) { return Some("player".into()); }
    s.rivalNotes.as_deref().unwrap_or(&[]).iter().find(|x| x.bbl == bbl).map(|x| x.firmId.clone())
}

/// A month of what every borrower has owed each lender (lenderfile.rs): a firm's mortgages, its jobs' loans and its line.
fn roll_histories(s: &mut GameState) {
    let mut owed: crate::fxhash::FxMap<String, Vec<(String, f64)>> = Default::default();
    let mut add = |who: &str, lender: &str, v: f64| {
        if !(v > 0.0) || lender.is_empty() { return; }
        let of = match owed.get_mut(who) { Some(of) => of, None => owed.entry(who.to_string()).or_default() };
        match of.iter_mut().find(|x| x.0 == lender) { Some(x) => x.1 += v, None => of.push((lender.to_string(), v)) }
    };
    for (_, x) in s.cityLoans.iter().flat_map(|l| &l.0) { add(&x.obligorId, x.heldBy.as_deref().filter(|h| !h.is_empty()).unwrap_or(&x.lender), x.balance.0 * or(x.share, 1.0)); }
    for j in s.cityJobs.iter().flatten() { if let Some(f) = j.firmId.as_deref().filter(|f| !f.is_empty()) { add(f, j.lender.as_deref().unwrap_or(T::CONSTRUCTION_LENDER), or(j.debt, 0.0) * or(j.share, 1.0)); } }
    for r in &s.rivals { if let Some(b) = r.lineBank.as_deref() { add(&r.id, b, or(r.lineBal, 0.0)); } }
    for r in s.rivals.iter_mut().filter(|r| r.failedM.is_none()) {
        let of: Vec<(&str, f64)> = owed.get(&r.id).map_or(Vec::new(), |o| o.iter().map(|(l, v)| (l.as_str(), *v)).collect());
        super::lenderfile::roll_firm(r, &of);
    }
}

/// ledger.ts tickLedger
pub fn tick_ledger(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    if s.cityLoans.is_none() { s.cityLoans = Some(JsMap::new()); }
    // Last live owner wins, just as in the previous roster walk. Lookup only.
    let mut owner: crate::fxhash::FxMap<&str, &str> = Default::default();
    for r in &s.rivals {
        if r.failedM.is_some() { continue; }
        for b in &r.bbls { owner.insert(b, &r.id); }
    }
    // (off the state while each row is squared: nothing here reads it but by the row in hand)
    let mut loans = s.cityLoans.take().unwrap();
    let gone: Vec<String> = loans.0.iter().filter(|(bbl, x)| owner.get(bbl.as_str()).copied() != Some(x.obligorId.as_str())).map(|(b, _)| b.clone()).collect();
    for bbl in &gone { loans.remove(bbl); }
    // (a firm that bought a loan holds that one, and not the next owner's of the same building. One whose buyer has let it go
    // is held by investors out of town: it does not come back to the bank that sold it, which has had its money)
    if let Some(ns) = s.rivalNotes.as_mut() { ns.retain(|n| loans.get(&n.bbl).is_some_and(|x| x.heldBy.is_some())); }
    for (bbl, x) in loans.0.iter_mut() {
        if x.heldBy.is_none() { continue; }
        x.heldBy = paper_held_by(s, bbl);
        if x.heldBy.is_none() { x.share = Some(JsNum(0.0)); }
    }
    s.cityLoans = Some(loans);
    // Sum in loan-book order, look up in roster order. A paydown can
    // change or remove mortgage rows, so discard the index on that path.
    let mut principal = None;
    for i in 0..s.rivals.len() {
        if s.rivals[i].failedM.is_some() { continue; }
        let id = &s.rivals[i].id;
        let before = s.rivals[i].debt.0;
        let totals = principal.get_or_insert_with(|| {
            let mut by: crate::fxhash::FxMap<String, f64> = Default::default();
            for (_, loan) in &s.cityLoans.as_ref().unwrap().0 {
                if let Some(total) = by.get_mut(&loan.obligorId) { *total += loan.balance.0; }
                else { by.insert(loan.obligorId.clone(), 0.0 + loan.balance.0); }
            }
            by
        });
        let term = totals.get(id).copied().unwrap_or(0.0);
        let jobs = rivalbook::job_debt_of(s, id);
        let line = or(s.rivals[i].lineBal, 0.0);
        let drift = round(before - (term + line + jobs));
        if drift.abs() > 1.0 {
            if drift > 0.0 { rivaldebt::add_to_line(s, i, drift); } else { rivaldebt::pay_down(s, i, -drift); principal = None; }
            rivaldebt::sync_debt(s, i);
        } else {
            s.rivals[i].debt = JsNum(round(term + line + jobs));
        }
    }
    roll_histories(s);
    let book = loans_on(s, p, snap);
    let by = by_class(&book);
    let books: Vec<JsMap<JsNum>> = s.lenders.iter().flatten().map(|l| {
        let mut cb: JsMap<JsNum> = JsMap::new();
        if let Some((_, classes)) = by.iter().find(|(k, _)| *k == l.name) {
            for (k, v) in classes { if *v > 0.0 { cb.set(k, JsNum(round(*v))); } }
        }
        cb
    }).collect();
    for (l, cb) in s.lenders.iter_mut().flatten().zip(books) { l.classBook = Some(cb); }
}

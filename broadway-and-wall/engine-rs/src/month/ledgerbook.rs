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
use super::pricing::line_lender;
use super::tables as T;
use super::{rivalbook, rivaldebt};

fn truthy(x: &Option<String>) -> bool { x.as_deref().is_some_and(|s| !s.is_empty()) }
fn or(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }

/// loanbook.ts cityLoanBook(s, parcels), each loan as (holder, class, balance)
pub fn classed_loan_book(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> Vec<(String, Option<String>, f64)> {
    let mut out: Vec<(String, Option<String>, f64)> = Vec::new();
    let klass_of = |snap: &mut TownSnap, bbl: &str| -> Option<String> {
        lots::resolve_rec(p, s, snap, bbl).map(|r| if r.class == AssetClass::Land { "land".to_string() } else { r.class.as_str().to_string() })
    };
    for (_, h) in s.holdings.0.iter() {
        if let Some(ln) = h.loan.val().filter(|l| l.balance.0 > 0.0) {
            let holder = ln.holder.clone().or_else(|| T::get(T::PRODUCT_LENDER, &ln.product).map(|x| x.to_string()));
            if let Some(holder) = holder.filter(|x| !x.is_empty()) { out.push((holder, klass_of(snap, &h.bbl), ln.balance.0)); }
        }
        if let Some(mz) = h.mezz.as_ref().and_then(|m| m.val()).filter(|m| m.balance.0 > 0.0) {
            out.push((mz.holder.clone().unwrap_or_else(|| "Cordage Debt Partners".into()), klass_of(snap, &h.bbl), mz.balance.0));
        }
    }
    if let Some(f) = s.facility.as_ref().filter(|f| f.balance.0 > 0.0) { out.push((f.lender.clone(), None, f.balance.0)); }
    for (_, d) in s.developments.0.iter() {
        if !(d.loanBalance.0 > 0.0) { continue; }
        out.push((d.lender.clone().unwrap_or_else(|| T::CONSTRUCTION_LENDER.into()), Some("construction".into()), d.loanBalance.0));
    }
    if let Some(line) = line_lender(s).map(|l| l.name.clone()).filter(|n| !n.is_empty()) {
        if s.loc.balance.0 > 0.0 { out.push((line, None, s.loc.balance.0)); }
    }
    if let Some(cl) = &s.cityLoans {
        for (_, x) in cl.0.iter() {
            if !(x.balance.0 > 0.0) || truthy(&x.heldBy) { continue; }
            out.push((x.lender.clone(), Some(x.klass.clone()), x.balance.0 * or(x.share, 1.0)));
        }
    }
    if let Some(sl) = &s.streetLoans {
        for (_, x) in sl.0.iter() {
            if !(x.balance.0 > 0.0) { continue; }
            out.push((x.lender.clone(), Some(x.klass.clone()), x.balance.0 * or(x.share, 1.0)));
        }
    }
    for r in &s.rivals {
        if r.failedM.is_some() || !(or(r.lineBal, 0.0) > 0.0) || !truthy(&r.lineBank) { continue; }
        out.push((r.lineBank.clone().unwrap(), None, r.lineBal.unwrap().0));
    }
    for j in s.cityJobs.as_deref().unwrap_or(&[]) {
        if !truthy(&j.firmId) {
            if let Some(m) = j.merchant.as_ref().filter(|m| truthy(&m.lender) && m.loan.0 > 0.0) {
                out.push((m.lender.clone().unwrap(), Some("construction".into()), m.loan.0));
                continue;
            }
        }
        if !truthy(&j.firmId) || !(or(j.debt, 0.0) > 0.0) { continue; }
        out.push((j.lender.clone().unwrap_or_else(|| T::CONSTRUCTION_LENDER.into()), Some("construction".into()), or(j.debt, 0.0)));
    }
    out
}
/// loanbook.ts deskTotals(book).byClass: by holder, then class, in first-seen order
pub fn by_class(book: &[(String, Option<String>, f64)]) -> Vec<(String, Vec<(String, f64)>)> {
    let mut by: Vec<(String, Vec<(String, f64)>)> = Vec::new();
    for (holder, klass, bal) in book {
        let i = match by.iter().position(|(k, _)| k == holder) { Some(i) => i, None => { by.push((holder.clone(), Vec::new())); by.len() - 1 } };
        let Some(k) = klass.as_ref().filter(|k| !k.is_empty()) else { continue };
        let t = &mut by[i].1;
        match t.iter_mut().find(|(c, _)| c == k) { Some(x) => x.1 += bal, None => t.push((k.clone(), *bal)) }
    }
    by
}

/// ledger.ts paperHeldBy
fn paper_held_by(s: &GameState, bbl: &str) -> Option<String> {
    if s.notes.as_deref().unwrap_or(&[]).iter().any(|n| n.bbl == bbl) { return Some("player".into()); }
    s.rivalNotes.as_deref().unwrap_or(&[]).iter().find(|x| x.bbl == bbl).map(|x| x.firmId.clone())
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
    let keys: Vec<String> = s.cityLoans.as_ref().unwrap().keys().map(|k| k.to_string()).collect();
    for bbl in &keys {
        let ob = s.cityLoans.as_ref().unwrap().get(bbl).unwrap().obligorId.as_str();
        if owner.get(bbl.as_str()).copied() != Some(ob) { s.cityLoans.as_mut().unwrap().remove(bbl); continue; }
        let held = paper_held_by(s, bbl);
        s.cityLoans.as_mut().unwrap().get_mut(bbl).unwrap().heldBy = held;
    }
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
    let book = classed_loan_book(s, p, snap);
    let by = by_class(&book);
    if let Some(ls) = s.lenders.as_mut() {
        for l in ls.iter_mut() {
            let mut cb: JsMap<JsNum> = JsMap::new();
            if let Some((_, classes)) = by.iter().find(|(k, _)| *k == l.name) {
                for (k, v) in classes { if *v > 0.0 { cb.set(k, JsNum(round(*v))); } }
            }
            l.classBook = Some(cb);
        }
    }
}

//! A FAILED FIRM'S MONTH (RUST_PORT_PLAN.md phase 3, item 6): rivals.ts
//! `deadFirmMonth` (pulled out of tickRivals as it was) — firmRecord.ts
//! `deadRecordMonth`, the epilogue, rivals.ts `settleEstate` (lenders.ts
//! `creditLenderRecovery`), and the receiver's releases: each desk's share of
//! the book over its REO window, the dearest to carry first.

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::firmend::{self, StreetMemo};
use super::maturities::Town;
use super::tables as T;
use super::{appraise, firmops, holderbooks, holding, mark, rivalbook, rivaldebt, value, workout};

const RECORD_WINDOW_M: f64 = 60.0;

/// lenders.ts creditLenderRecovery: a recovery on a loss of class `cls` already charged, back into the desk's capital
/// at the share the loss left it; what it took. The month's statement carries it as a loss in reverse (`lossM`, under
/// zero when the loss was an earlier month's), so it pays back the tax the loss saved.
pub fn credit_lender_recovery(s: &mut GameState, lender: &str, amt: f64, cls: LossClass) -> f64 {
    let Some(l) = s.lenders.as_mut().and_then(|ls| ls.iter_mut().find(|l| l.name == lender)) else { return 0.0 };
    if !(amt > 0.0) { return 0.0; }
    l.capital = JsNum(round(l.capital.0 + if l.kind == LenderKind::Bank { amt * T::BANK_CRE_SHARE } else { amt }));
    let lm = l.lossM.get_or_insert_with(JsMap::new);
    let was = lm.get(cls.as_str()).map_or(0.0, |v| v.0);
    lm.set(cls.as_str(), JsNum(was - amt));
    round(amt)
}

/// rivals.ts settleEstate: the estate pays its line, then the creditors who took losses, then (whole) its partners.
pub fn settle_estate(s: &mut GameState, i: usize, memo: &mut StreetMemo) {
    if !(s.rivals[i].cash.0 > 0.0) { return; }
    if s.rivals[i].lineBal.map_or(0.0, |v| v.0) > 0.0 {
        let r = &mut s.rivals[i];
        let from_line = min(r.cash.0, r.lineBal.unwrap().0);
        r.lineBal = Some(JsNum(r.lineBal.unwrap().0 - from_line));
        r.cash = JsNum(r.cash.0 - from_line);
        rivaldebt::sync_debt(s, i);
    }
    let owed: Vec<(String, f64)> = s.rivals[i].estate.as_ref().map_or(Vec::new(), |e| e.0.iter().filter(|(_, v)| v.0 > 0.0).map(|(k, v)| (k.clone(), v.0)).collect());
    let total = owed.iter().fold(0.0, |a, x| a + x.1);
    if total > 0.0 && s.rivals[i].cash.0 > 0.0 {
        let pay = min(s.rivals[i].cash.0, total);
        for (name, v) in &owed {
            let amt = round(pay * v / total);
            if !(amt > 0.0) { continue; }
            credit_lender_recovery(s, name, amt, LossClass::Income);
            let r = &mut s.rivals[i];
            r.estate.as_mut().unwrap().set(name, JsNum(v - amt));
            r.cash = JsNum(r.cash.0 - amt);
        }
    }
    let r = &s.rivals[i];
    let whole = !r.estate.as_ref().is_some_and(|e| e.0.iter().any(|(_, v)| v.0 > 0.5));
    let building = s.cityJobs.as_deref().unwrap_or(&[]).iter().any(|j| j.firmId.as_deref() == Some(r.id.as_str()) && j.orphaned != Some(true));
    if r.cash.0 > 0.0 && whole && r.bbls.is_empty() && !building && !(r.debt.0 > 0.0) {
        let mut r = s.rivals[i].clone();
        firmend::return_capital(s, &mut r, memo);
        s.rivals[i] = r;
    }
}

/// rivals.ts deadFirmMonth.
pub fn dead_firm_month(s: &mut GameState, town: &Town, i: usize, memo: &mut StreetMemo) {
    // firmRecord.ts deadRecordMonth: the record's safety-net close, and its old flows dropped
    {
        let mut r = s.rivals[i].clone();
        if let Some(rec) = r.record.as_ref() {
            if rec.end.is_none() { let v = rivalbook::nav_of(&r); firmend::close_record(s, &mut r, v, RecordEnd::Net); }
            let rec = r.record.as_mut().unwrap();
            if s.month.0 > rec.end.as_ref().unwrap().m.0 + RECORD_WINDOW_M && !rec.cf.is_empty() { rec.cf = Vec::new(); rec.ik = None; }
        }
        s.rivals[i] = r;
    }
    let r = &mut s.rivals[i];
    if r.epilogueM.is_none() && r.bbls.is_empty() { r.epilogueM = Some(s.month); }
    if r.epilogueM.map(|v| v.0) == Some(s.month.0) {
        let text = format!("Former partners of {} (wound up {}) are bidding at foreclosure auctions, small and all cash.",
            r.name, crate::fmt::number_to_string(T::START_YEAR + (r.failedM.unwrap().0 / 12.0).floor()));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
    }
    // the commissions its last leases were billed are not carried: it has no books left to enter them in
    let id = s.rivals[i].id.clone();
    super::streetmonth::take_rival_opex(s, &id);
    settle_estate(s, i, memo);
    if s.rivals[i].bbls.is_empty() { return; }
    let month = s.month.0;
    let order: Vec<String> = town.read(s, |lp, recs, _| {
        let r = &s.rivals[i];
        let mut book = 0.0;
        for b in &r.bbls { if let Some(rr) = recs(b) { book += value::asset_value(lp, &rr, &s.econ, holding::initial_condition(&rr), None); } }
        let _ = book;
        let on_tape: std::collections::HashSet<&str> = s.listings.iter().map(|l| l.bbl.as_str()).collect();
        let in_pkg = |b: &str| s.portfolios.as_deref().unwrap_or(&[]).iter().any(|pf| pf.bbls.iter().any(|x| x == b));
        let mut by_desk: Vec<(String, f64, Vec<(String, f64)>)> = Vec::new();
        for b in &r.bbls {
            let desk = workout::desk_for(s, r, b);
            let k = match by_desk.iter().position(|d| d.0 == desk) { Some(k) => k, None => { by_desk.push((desk, 0.0, Vec::new())); by_desk.len() - 1 } };
            by_desk[k].1 += 1.0;
            if on_tape.contains(b.as_str()) || s.holdings.get(b).is_some() || in_pkg(b) { continue; }
            let Some(rr) = recs(b) else { continue };
            let mk = mark::mark_asset(s, lp, r, &rr, false);
            by_desk[k].2.push((b.clone(), if mk.v > 0.0 { mk.noi / mk.v } else { 0.0 }));
        }
        by_desk.sort_by(|a, b| a.0.cmp(&b.0));
        let mut order = Vec::new();
        for (desk, n, mut free) in by_desk {
            // (a, b) => a.y - b.y || (a.bbl < b.bbl ? -1 : 1): a NaN yield falls through to the deed, so V8's order
            firmops::js_sort_by(&mut free, |a, b| { let d = a.1 - b.1; if d != 0.0 && !d.is_nan() { d } else if a.0 < b.0 { -1.0 } else { 1.0 } });
            let k = (n / max(1.0, firmops::reo_term(s, &desk))).ceil() as usize;
            for x in free.into_iter().take(k) { order.push(x.0); }
        }
        order
    });
    for bbl in order {
        if s.portfolios.as_deref().unwrap_or(&[]).iter().any(|pf| pf.bbls.iter().any(|x| *x == bbl)) { continue; }
        if s.holdings.get(&bbl).is_some() || s.listings.iter().any(|l| l.bbl == bbl) { continue; }
        let Some(rec) = town.rec(s, &bbl) else { continue };
        let (v, desk, basis, reserve, ask) = town.read(s, |lp, recs, _| {
            let r = &s.rivals[i];
            let mut book = 0.0;
            for b in &r.bbls { if let Some(rr) = recs(b) { book += value::asset_value(lp, &rr, &s.econ, holding::initial_condition(&rr), None); } }
            let v = appraise::conveyed_value(s, lp, &rec, true, None);
            let desk = workout::desk_for(s, r, &bbl);
            let basis = if book > 0.0 { round(r.debt.0 * (value::asset_value(lp, &rec, &s.econ, holding::initial_condition(&rec), None) / book)) } else { r.debt.0 };
            let ask = super::streetloans::reo_ask(v);
            (v, desk.clone(), basis, holderbooks::reo_reserve(s, lp, &rec, &bbl, &desk, basis, v, ask), ask)
        });
        let li = serde_json::json!({ "bbl": bbl, "ask": 0, "listedM": month, "expiresM": month + firmops::reo_term(s, &desk), "distress": true,
            "sellerId": s.rivals[i].id, "receiverFor": s.rivals[i].name, "reason": "receiver" });
        let mut li: Listing = serde_json::from_value(li).expect("a receiver's listing");
        // set as numbers: a NaN is JSON's null, which the listing keeps as TypeScript does
        li.ask = JsNum(ask); li.loanBasis = Some(JsNum(min(v, max(0.0, basis)))); li.mark = Some(JsNum(round(v))); li.reserve = Some(JsNum(reserve));
        s.listings.push(li);
    }
    let _ = JsMap::<JsNum>::new;
}

//! A DEED LEAVING THE PLAYER'S BOOK (RUST_PORT_PLAN.md phase 3): the helpers every exit shares, the
//! player's sale, a receiver's sale and a fund's wind-down alike. The deed's ledger closed into its exit record
//! (types.ts closeDeedLedger, poolDeedLedger), the brokers' payables settled at the table (leasing.ts
//! settleDeedPayablesAtExit, types.ts accrueToDeed), the condition the deed leaves on the street (value.ts
//! leaveDeedCond) and the tenants' deposits on it (leasing.ts depositsOn; signing.rs move_deposit moves them).
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::lots::TownSnap;
use super::streetmonth::DeskViews;

/// types.ts closeDeedLedger: the deed's ledger, once trusted, read into its exit record.
pub(crate) fn close_deed_ledger(s: &mut GameState, e: &mut Exit) {
    let Some(l) = s.deedCf.as_mut().and_then(|m| m.remove(&e.bbl)) else { return };
    let trusted = l.pooled.is_none() && l.stamp.is_none() && l.from.is_some_and(|f| f.0 <= e.boughtM.0);
    if !trusted { return; }
    let Some(r) = super::firmops::ledger_result(&l, e.boughtM.0) else { return };
    e.equityIn = Some(r.r#in);
    e.equityOut = Some(r.out);
    e.irr = Some(r.irr);
    if let Some(p) = l.plan.as_ref() { if p.irr.0.is_finite() { e.planIrr = Some(p.irr); } }
}

/// types.ts poolDeedLedger: the deed's ledger no longer the deed's alone.
pub(crate) fn pool_deed_ledger(s: &mut GameState, bbl: &str) {
    let led = s.deedCf.get_or_insert_with(JsMap::new);
    if led.get(bbl).is_none() { led.set(bbl, DeedLedger { cf: Vec::new(), from: None, pooled: None, plan: None, stamp: None, ni: None, nn: None, ox: None, uw: None }); }
    led.get_mut(bbl).unwrap().pooled = Some(JsNum(1.0));
}

/// leasing.ts settleDeedPayablesAtExit: the brokers paid at the closing, out of the proceeds, or accrued to the deed.
pub(crate) fn settle_deed_payables_at_exit(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) {
    if !s.leasingPayables.iter().flatten().any(|x| x.bbl == bbl && x.accrued != Some(true)) { return; }
    let all = s.leasingPayables.clone().unwrap();
    let mut keep: Vec<GameStateLeasingPayablesItem> = Vec::new();
    for x in all {
        if x.bbl != bbl || x.accrued == Some(true) { keep.push(x); continue; }
        if super::credit::fundable_now(s, dv, p, snap, true) >= x.amount.0 {
            super::credit::fund_and_book(s, dv, p, snap, x.amount.0, "leasing", true, Some(bbl));
            super::signing::partner_funds(s, bbl, x.amount.0);
            continue;
        }
        if x.amount.0 > 0.0 { super::fund::tag_deed(s, "leasing", x.amount.0, bbl); }
        keep.push(GameStateLeasingPayablesItem { accrued: Some(true), ..x });
    }
    s.leasingPayables = if keep.is_empty() { None } else { Some(keep) };
}

/// value.ts leaveDeedCond: what the deed leaves on the street, read off the holding just before it goes: the tenants in
/// the building and the condition it is in.
pub(crate) fn leave_deed_cond(s: &mut GameState, bbl: &str) {
    super::street::leave_tenants(s, bbl);
    let Some(q) = s.holdings.get(bbl).and_then(|h| h.condIdx).map(|v| v.0) else { return };
    if !q.is_finite() { return; }
    let m = s.month;
    s.deedCond.get_or_insert_with(JsMap::new).set(bbl, GameStateDeedCondEntry { q: JsNum(q), m });
}

/// leasing.ts depositsOn.
pub(crate) fn deposits_on(h: &Holding) -> f64 { h.tenants.iter().fold(0.0, |a, t| a + t.deposit.map_or(0.0, |v| v.0)) }

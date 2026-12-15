//! A FIRM'S BOOK WRITTEN (RUST_PORT_PLAN.md phase 3, item 6): the small
//! writers the firms' month shares — a deed's ledger tagged, the diary, a
//! realised row, a deed forgotten, its history, a listing on its seller's
//! clock, a desk's REO term.
//!
//! - rivalLedger.ts `tagLedger` / `tagRivalDeed` (every key, DEED_SIGN),
//!   `takeRivalLedger`, `closeRivalLedger`; types.ts `ledgerResult`,
//!   `ledgerTrusted`;
//! - firmLog.ts `logFirm` (with its deed and price);
//! - rivals.ts `noteRealised`, `noteLost`, `forgetDeed`, `firmNetworkCap`,
//!   `orphanCityJob`, `setExtended`, `clearExtended`, `reoTerm`;
//!   investors.ts `networkAfterDeal`;
//! - history.ts `recordPropertyEvent`; supply.ts `stallSupplyProject`;
//! - firmDeals.ts `sellerDeadline` / `onSellerClock`; lenders.ts
//!   `lenderPressure`.

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum, Nullable};
use super::tables as T;
use super::{lenders, mind, rivaldebt, supply};

const LISTING_TERM_M: f64 = 6.0;
const FUND_EXTENSION_M: f64 = 24.0;
const PROPERTY_HISTORY_CAP: usize = 24;
const FF_LOSS_LEAVE: f64 = 0.7;

/// types.ts DEED_SIGN.
fn deed_sign(key: &str) -> f64 {
    match key { "noi" | "sold" | "borrowed" | "lpCalled" => 1.0, "debtSvc" | "leasing" | "capex" | "dev" | "bought" | "lpDistributed" => -1.0, _ => 0.0 }
}
fn quarterly(key: &str) -> bool { matches!(key, "noi" | "debtSvc" | "capex" | "leasing") }
fn quarter_end(m: f64) -> f64 { m - (((m % 3.0) + 3.0) % 3.0) + 2.0 }

/// rivalLedger.ts tagLedger: one signed owner-side flow onto a ledger (cents).
pub fn tag_ledger(l: &mut DeedLedger, month: f64, key: &str, amt: f64) {
    let sign = deed_sign(key);
    if sign == 0.0 || amt == 0.0 || amt.is_nan() || !amt.is_finite() { return; }
    if key == "bought" && amt > 0.0 && l.from.is_none() && !l.stamp.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { l.from = Some(JsNum(month)); }
    if key == "noi" { l.ni = Some(JsNum(l.ni.map_or(0.0, |v| v.0) + amt)); l.nn = Some(JsNum(l.nn.map_or(0.0, |v| v.0) + 1.0)); }
    else if key == "capex" || key == "leasing" { l.ox = Some(JsNum(l.ox.map_or(0.0, |v| v.0) + amt)); }
    let m = if quarterly(key) { quarter_end(month) } else { month };
    let n = l.cf.len();
    if n >= 2 && l.cf[n - 2].0 == m { l.cf[n - 1] = JsNum(round((l.cf[n - 1].0 + sign * amt) * 100.0) / 100.0); }
    else { l.cf.push(JsNum(m)); l.cf.push(JsNum(round(sign * amt * 100.0) / 100.0)); }
}
/// rivalLedger.ts tagRivalDeed: a firm's cheque on one of its deeds.
pub fn tag_rival_deed(month: f64, r: &mut Rival, key: &str, amt: f64, bbl: Option<&str>) {
    let Some(bbl) = bbl else { return };
    if bbl.is_empty() || amt == 0.0 || !amt.is_finite() { return; }
    let map = r.deedCf.get_or_insert_with(JsMap::new);
    if map.get(bbl).is_none() { map.set(bbl, DeedLedger { cf: Vec::new(), from: None, pooled: None, plan: None, stamp: None, ni: None, nn: None, ox: None, uw: None }); }
    tag_ledger(map.get_mut(bbl).unwrap(), month, key, amt);
}
/// rivalLedger.ts takeRivalLedger.
pub fn take_rival_ledger(r: &mut Rival, bbl: &str) -> Option<DeedLedger> { r.deedCf.as_mut().and_then(|m| m.remove(bbl)) }
/// types.ts ledgerResult (with ledgerTrusted).
pub fn ledger_result(l: &DeedLedger, bought_m: f64) -> Option<DeedResult> {
    let (mut inn, mut out) = (0.0, 0.0);
    let mut i = 1;
    while i < l.cf.len() { if l.cf[i].0 < 0.0 { inn -= l.cf[i].0; } else { out += l.cf[i].0; } i += 2; }
    if inn <= 0.0 { return None; }
    let cf: Vec<f64> = l.cf.iter().map(|x| x.0).collect();
    let trusted = l.pooled.is_none() && l.stamp.is_none() && l.from.is_some_and(|f| f.0 <= bought_m);
    Some(DeedResult { r#in: JsNum(round(inn)), out: JsNum(round(out)), irr: match super::firmend::deed_irr(&cf) { Some(v) => Nullable::Val(JsNum(v)), None => Nullable::Null },
        trusted: if trusted { Some(JsNum(1.0)) } else { None } })
}
/// rivalLedger.ts closeRivalLedger.
pub fn close_rival_ledger(l: Option<DeedLedger>, bought_m: Option<f64>) -> Option<DeedResult> { ledger_result(&l?, bought_m.unwrap_or(f64::NEG_INFINITY)) }

/// firmLog.ts logFirm, with the deed and the price.
pub fn log_firm(s: &mut GameState, id: &str, kind: FirmMove, text: String, bbl: Option<&str>, px: Option<f64>) {
    let log = s.firmLog.get_or_insert_with(Vec::new);
    log.push(FirmLogEntry { m: s.month, firmId: id.to_string(), kind, text, bbl: bbl.filter(|b| !b.is_empty()).map(str::to_string),
        px: px.filter(|p| *p != 0.0 && !p.is_nan()).map(|p| JsNum(round(p))) });
    if log.len() > 600 { let n = log.len() - 600; log.drain(0..n); }
}

/// rivals.ts firmNetworkCap.
fn firm_network_cap(r: &Rival) -> f64 {
    if let Some(n) = &r.ffNet { return n.cap.0; }
    round(max(0.0, match r.eqHist.as_ref().filter(|h| !h.is_empty()) { Some(h) => h[0].1 .0, None => r.aum.map_or(0.0, |v| v.0) - r.debt.0 + r.cash.0 }))
}
/// investors.ts networkAfterDeal.
fn network_after_deal(cap: f64, ff_share: f64, lp_in: f64, lp_out: f64) -> f64 {
    if lp_out >= lp_in { return cap + round(ff_share * (lp_out - lp_in)); }
    max(0.0, cap - round(FF_LOSS_LEAVE * ff_share * lp_in))
}
/// rivals.ts noteRealised: a deal's end on the firm's record (the deed's own ledger on the row it made).
pub fn note_realised(month: f64, r: &mut Rival, jv: Option<&RivalJvsEntry>, price: f64, lp_out: f64, lost: bool, deed: Option<DeedResult>) {
    let n0 = r.realised.as_ref().map_or(0, |v| v.len());
    let row = match jv {
        Some(jv) if jv.lp.0 > 0.0 => {
            let mult = if lost { 0.0 } else { max(0.0, lp_out) / jv.lp.0 };
            if let (Some(src), Some(c)) = (&jv.src, jv.committed) {
                if let Some(ff) = src.get("ff").map(|v| v.0).filter(|v| *v != 0.0 && !v.is_nan()) {
                    if c.0 != 0.0 && !c.0.is_nan() {
                        r.ffNet = Some(RivalFfNet { cap: JsNum(network_after_deal(firm_network_cap(r), ff / c.0, jv.lp.0, if lost { 0.0 } else { max(0.0, lp_out) })) });
                    }
                }
            }
            let yrs = max(1.0, month - jv.mw.unwrap_or(jv.m).0) / 12.0;
            let irr = if mult > 0.0 { crate::fmath::pow(mult, 1.0 / yrs) - 1.0 } else { -1.0 };
            Some(RivalRealisedItem { m: JsNum(month), eq: JsNum(round(jv.lp.0 + jv.gp.0)), mult: Some(JsNum(round(mult * 100.0) / 100.0)), lp: Some(true),
                forced: None, irr: Some(JsNum(round(irr * 1000.0) / 1000.0)), pitch: jv.pitch.map(|p| JsNum(round(p.0 * 1000.0) / 1000.0)), deedCf: None })
        }
        _ => {
            let eq = round(max(0.0, price) * (1.0 - max(0.0, min(0.95, r.targetLtv.0))));
            if !(eq > 0.0) { None } else {
                let mut x = RivalRealisedItem { m: JsNum(month), eq: JsNum(eq), mult: None, lp: None, forced: None, irr: None, pitch: None, deedCf: None };
                if lost { x.mult = Some(JsNum(0.0)); } else if r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { x.forced = Some(true); }
                Some(x)
            }
        }
    };
    let rows = r.realised.get_or_insert_with(Vec::new);
    if let Some(mut x) = row { if deed.is_some() { x.deedCf = deed; } rows.push(x); }
    let _ = n0;
    while !rows.is_empty() && month - rows[0].m.0 > 360.0 { rows.remove(0); }
}
/// rivals.ts noteLost: a deed lost to its lender, on the firm's record at 0x (before its papers are forgotten).
pub fn note_lost(s: &GameState, r: &mut Rival, bbl: &str) {
    let debt = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.obligorId == r.id).map_or(0.0, |x| x.balance.0);
    let value = debt / max(0.05, min(0.95, r.targetLtv.0));
    let held = r.heldSince.as_ref().and_then(|h| h.get(bbl)).map(|v| v.0);
    let deed = close_rival_ledger(take_rival_ledger(r, bbl), held);
    let jv = r.jvs.as_ref().and_then(|j| j.get(bbl)).cloned();
    note_realised(s.month.0, r, jv.as_ref(), value, 0.0, true, deed);
}
/// rivals.ts forgetDeed: the deed's papers off the firm (its repositioned condition kept on the street's record).
pub fn forget_deed(s: Option<&mut GameState>, r: &mut Rival, bbl: &str) {
    if let (Some(s), Some(own)) = (s, r.cond.as_ref().and_then(|c| c.get(bbl))) {
        let q = max(0.20, own.q.0 + r.condIdx.map_or(own.c0.0, |v| v.0) - own.c0.0);
        let m = s.month;
        s.deedCond.get_or_insert_with(JsMap::new).set(bbl, GameStateDeedCondEntry { q: JsNum(q), m });
    }
    macro_rules! del { ($($f:ident),*) => { $( if let Some(x) = r.$f.as_mut() { x.remove(bbl); } )* } }
    del!(jvs, heldSince, extendedTo, deliveredM, deedFundM, deedCf, lastReviewM, siteScheme, cond, works);
}
/// rivals.ts setExtended / clearExtended.
pub fn set_extended(r: &mut Rival, bbl: &str, m: f64) { r.extendedTo.get_or_insert_with(JsMap::new).set(bbl, JsNum(m)); }
pub fn clear_extended(r: &mut Rival, bbl: &str) {
    if let Some(x) = r.extendedTo.as_mut() { x.remove(bbl); }
    if let Some(x) = r.balloonSale.as_mut() { x.remove(bbl); }
}

/// history.ts recordPropertyEvent (no `m`: this month).
pub fn record_property_event(s: &mut GameState, bbl: &str, mut ev: PropertyEvent) {
    if bbl.is_empty() { return; }
    ev.m = s.month;
    let log = s.propertyLog.get_or_insert_with(JsMap::new);
    if log.get(bbl).is_none() { log.set(bbl, Vec::new()); }
    let rows = log.get_mut(bbl).unwrap();
    let same = |x: &PropertyEvent| x.m.0 == ev.m.0 && x.kind == ev.kind && x.party == ev.party && x.otherParty == ev.otherParty
        && x.amount.map(|v| v.0) == ev.amount.map(|v| v.0) && x.outcome == ev.outcome;
    let dup = rows.iter().any(same);
    let at = if dup { None } else { rows.push(ev); Some(rows.len() - 1) };
    while rows.len() > PROPERTY_HISTORY_CAP {
        let i = rows.iter().enumerate().position(|(j, x)| x.kind == PropertyEventKind::TenantOut && Some(j) != at);
        rows.remove(i.unwrap_or(0));
    }
}
/// supply.ts stallSupplyProject.
pub fn stall_supply_project(s: &mut GameState, bbl: &str) {
    supply::ensure_queue(&mut s.econ);
    for p in s.econ.deliveryQueue.as_mut().unwrap().iter_mut() { if p.bbl.as_deref() == Some(bbl) { p.status = SupplyProjectStatus::from_js("stalled").unwrap(); } }
    supply::sync_supply_views(&mut s.econ, true);
}
/// rivals.ts orphanCityJob: the sponsor walked away from the frame; the deal investors' equity is lost.
pub fn orphan_city_job(s: &mut GameState, ji: usize) {
    let (bbl, firm) = { let j = &mut s.cityJobs.as_mut().unwrap()[ji]; j.orphaned = Some(true); (j.bbl.clone(), j.firmId.clone()) };
    if let Some(fid) = firm.filter(|f| !f.is_empty()) {
        if let Some(i) = s.rivals.iter().position(|x| x.id == fid) {
            let month = s.month.0;
            let r = &mut s.rivals[i];
            if let Some(jv) = r.jvs.as_ref().and_then(|j| j.get(&bbl)).cloned() { note_realised(month, r, Some(&jv), 0.0, 0.0, true, None); }
            if let Some(j) = r.jvs.as_mut() { j.remove(&bbl); }
        }
    }
    if !bbl.is_empty() { stall_supply_project(s, &bbl); }
}

/// firmDeals.ts sellerDeadline + onSellerClock: a creator's listing clamped to its seller's last month.
pub fn on_seller_clock(s: &GameState, li: &mut Listing) {
    if li.receiverFor.is_some() { return; }
    let Some(sid) = li.sellerId.as_deref() else { return };
    let Some(r) = s.rivals.iter().find(|x| x.id == sid) else { return };
    if r.failedM.is_some() { return; }
    let m = mind::mind_of(s, r);
    if m.horizon.get("kind").and_then(|k| k.as_str()) != Some("closed_end") { return; }
    let end_m = m.horizon.get("endM").and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
    let d = if s.month.0 <= end_m { end_m } else { end_m + FUND_EXTENSION_M };
    if !(d >= s.month.0) { return; }
    if d + 1.0 < li.expiresM.0 {
        li.expiresM = JsNum(max(s.month.0 + 1.0, d + 1.0));
        li.clock = Some(ListingClock::Fund);
    }
}

/// lenders.ts lenderPressure.
pub fn lender_pressure(l: Option<&Lender>) -> f64 {
    let Some(l) = l else { return 0.0 };
    if l.failedM.is_some() { return 1.0; }
    let t = rivaldebt::target_capital(&l.name);
    max(0.0, min(1.0, (t * 1.15 - lenders::capital_ratio(l)) / (t * 0.85)))
}
/// rivals.ts reoTerm: two listing terms from a healthy desk, one from a pressed one.
pub fn reo_term(s: &GameState, lender: &str) -> f64 {
    round(LISTING_TERM_M * (2.0 - lender_pressure(s.lenders.as_ref().and_then(|ls| ls.iter().find(|l| l.name == lender)))))
}

pub const LISTING_TERM: f64 = LISTING_TERM_M;
#[allow(dead_code)]
fn _t() -> f64 { T::BUY_CLOSING }

/// `Array.prototype.sort(cmp)` as V8 runs it, where `cmp` returns a JavaScript number. Under 64 elements V8's
/// TimSort is one run counted from the start (reversed if strictly descending) and a binary insertion sort of
/// the rest, so a comparator that is not consistent (a NaN difference falling through to a tie-break) orders as
/// it does in JavaScript. From 64 up this is a stable sort, which matches V8 only for a consistent comparator.
/// A NaN from the comparator counts as 0, a tie (V8 SortCompareUserFn: `if (NumberIsNaN(v)) return 0`).
pub fn js_sort_by<T>(xs: &mut [T], cmp_raw: impl Fn(&T, &T) -> f64) {
    let cmp = |a: &T, b: &T| { let v = cmp_raw(a, b); if v.is_nan() { 0.0 } else { v } };
    let n = xs.len();
    if n < 2 { return; }
    if n >= 64 {
        xs.sort_by(|a, b| { let o = cmp(a, b); if o < 0.0 { std::cmp::Ordering::Less } else if o > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
        return;
    }
    // CountAndMakeRun
    let mut run = 2;
    let desc = cmp(&xs[1], &xs[0]) < 0.0;
    while run < n {
        let o = cmp(&xs[run], &xs[run - 1]);
        if desc { if o >= 0.0 { break; } } else if o < 0.0 { break; }
        run += 1;
    }
    if desc { xs[..run].reverse(); }
    // BinaryInsertionSort(low = 0, start = run, high = n)
    for start in run..n {
        let (mut left, mut right) = (0, start);
        while left < right {
            let mid = left + ((right - left) >> 1);
            if cmp(&xs[start], &xs[mid]) < 0.0 { right = mid; } else { left = mid + 1; }
        }
        xs[left..=start].rotate_right(1);
    }
}

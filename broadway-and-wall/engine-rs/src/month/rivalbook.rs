//! The firm's month on its own books: its loans amortised (rivalDebt.ts
//! amortizeRows: each row's principal off, paid rows struck, the debt summed
//! with the line and its jobs' loans), its extensions pruned (rivals.ts
//! pruneExtensions) and its performance record closed for the month
//! (firmRecord.ts closeRecordMonth: the time-weighted index on its NAV, the
//! year's row in January, the cash-flow window trimmed).
use crate::jsnum::{max, round};
use crate::state::types::{FirmRecord, GameState, Rival};
use crate::state::JsNum;
use super::firmbills;
use super::tables as T;

/// jobDebtOf: the construction loans on its jobs.
pub fn job_debt_of(s: &GameState, id: &str) -> f64 {
    let mut t = 0.0;
    for j in s.cityJobs.as_deref().unwrap_or(&[]) { if j.firmId.as_deref() == Some(id) { t += j.debt.map_or(0.0, |v| v.0); } }
    t
}
/// amortizeRows
pub fn amortize_rows(s: &mut GameState, i: usize) {
    let id = s.rivals[i].id.clone();
    let month = s.month.0;
    let mut term = 0.0;
    if let Some(l) = s.cityLoans.as_mut() {
        let keys: Vec<String> = l.0.iter().filter(|(_, x)| x.obligorId == id).map(|(k, _)| k.clone()).collect();
        for k in keys {
            let Some(x) = l.get_mut(&k) else { continue };
            let p = firmbills::row_principal(x, month, x.ratePct.0);
            x.balance = JsNum(max(0.0, round(x.balance.0 - p)));
            if x.balance.0 <= 0.0 { let b = x.bbl.clone(); l.0.retain(|(kk, _)| *kk != b); } else { term += x.balance.0; }
        }
    }
    let jd = job_debt_of(s, &id);
    let r = &mut s.rivals[i];
    r.debt = JsNum(round(term + r.lineBal.map_or(0.0, |v| v.0) + jd));
}
/// pruneExtensions
pub fn prune_extensions(r: &mut Rival) {
    let Some(ext) = r.extendedTo.as_mut() else { return };
    if r.debt.0 <= 0.0 { r.extendedTo = None; return; }
    ext.0.retain(|(b, _)| r.bbls.contains(b));
    if ext.0.is_empty() { r.extendedTo = None; }
}
fn raw_eq(r: &Rival) -> f64 { r.aum.map_or(0.0, |v| v.0) - r.debt.0 + r.cash.0 }
/// navOf
pub fn nav_of(r: &Rival) -> f64 { max(0.0, round(raw_eq(r))) }
const RECORD_YR_ROWS: usize = T::RECORD_YR_ROWS as usize;
/// openRecord(s, r, nav, backfill)
fn open_record(s: &GameState, r: &mut Rival, nav: f64, backfill: bool) {
    if r.record.is_some() { return; }
    let mut rec = FirmRecord { openM: s.month, nav: JsNum(max(0.0, round(nav))), fIn: JsNum(0.0), fOut: JsNum(0.0), idx: JsNum(1.0), cf: Vec::new(), ik: None,
        yr: Vec::new(), end: None, approx: None, cm: None, np: None, cn: None, yn: None, fund: None };
    if backfill {
        if let Some(h) = r.eqHist.as_ref().filter(|h| !h.is_empty()) {
            let from = h.len().saturating_sub(RECORD_YR_ROWS);
            for (y, eq) in &h[from..] {
                let v = max(0.0, eq.0);
                rec.yr.extend([JsNum(round(y.0 * 12.0)), JsNum(v), JsNum(if rec.nav.0 > 0.0 { v / rec.nav.0 } else { 0.0 })]);
                rec.yn.get_or_insert_with(Vec::new).push(JsNum(0.0));
            }
            rec.approx = Some(true);
        }
    }
    r.record = Some(rec);
}
fn trim(a: &mut Vec<JsNum>, m0: f64) {
    let mut k = 0;
    while k < a.len() && a[k].0 < m0 { k += 2; }
    if k > 0 { a.drain(0..k.min(a.len())); }
}
/// closeRecordMonth
pub fn close_record_month(s: &GameState, r: &mut Rival) {
    let nav0 = nav_of(r);
    if r.record.is_none() { open_record(s, r, nav0, true); }
    let nav = nav_of(r);
    let rec = r.record.as_mut().unwrap();
    if rec.end.is_some() { return; }
    let f = rec.fIn.0 - rec.fOut.0;
    let d = rec.nav.0 + 0.5 * f;
    let rr = if d > 0.0 { (nav - rec.nav.0 - f) / d } else { 0.0 };
    rec.idx = JsNum(max(0.0, rec.idx.0 * (1.0 + rr)));
    rec.nav = JsNum(nav);
    rec.fIn = JsNum(0.0); rec.fOut = JsNum(0.0);
    rec.cm = Some(s.month);
    let cn = rec.np.map_or(rec.cf.len() as f64 / 2.0, |v| v.0);
    rec.cn = Some(JsNum(cn));
    let m = s.month.0;
    if m > 0.0 && m % 12.0 == 0.0 {
        let third = rec.yr.len() as f64 / 3.0;
        let yn = rec.yn.get_or_insert_with(Vec::new);
        while (yn.len() as f64) < third { yn.insert(0, JsNum(-1.0)); }
        rec.yr.extend([s.month, JsNum(nav), rec.idx]);
        yn.push(JsNum(cn));
        if rec.yr.len() > 3 * RECORD_YR_ROWS { let n = rec.yr.len() - 3 * RECORD_YR_ROWS; rec.yr.drain(0..n); }
        if yn.len() > RECORD_YR_ROWS { let n = yn.len() - RECORD_YR_ROWS; yn.drain(0..n); }
    }
    let m0 = m - T::RECORD_CF_M;
    if !rec.cf.is_empty() && rec.cf[0].0 < m0 { trim(&mut rec.cf, m0); if let Some(ik) = rec.ik.as_mut() { trim(ik, m0); } }
}

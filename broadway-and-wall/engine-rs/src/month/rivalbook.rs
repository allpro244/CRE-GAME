//! The firm's month on its own books: its loans amortised (rivalDebt.ts
//! amortizeRows: each row's principal off, paid rows struck, the debt summed
//! with the line and its jobs' loans), its extensions pruned (rivals.ts
//! pruneExtensions) and its performance record closed for the month
//! (firmRecord.ts closeRecordMonth: the time-weighted index on its NAV, the
//! year's row in January, the cash-flow window trimmed).
use crate::jsnum::{max, round};
use crate::state::types::{CityLoan, DeedLedger, FirmRecord, GameState, LookBack, ParcelRecord, Rival};
use crate::state::{JsMap, JsNum};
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
    let id = &s.rivals[i].id;
    let at: Vec<usize> = s.cityLoans.iter().flat_map(|l| l.0.iter().enumerate()).filter(|(_, (_, x))| x.obligorId == *id).map(|(k, _)| k).collect();
    amortize_at(s, i, &at);
}
/// amortizeRows on the firm's rows, by their places on the book.
fn amortize_at(s: &mut GameState, i: usize, at: &[usize]) {
    let id = s.rivals[i].id.clone();
    let month = s.month.0;
    let mut term = 0.0;
    if let Some(l) = s.cityLoans.as_mut() {
        let mut paid: Vec<String> = Vec::new();
        for &k in at {
            let (key, x) = &mut l.0[k];
            debug_assert!(*key == x.bbl && x.obligorId == id, "a row is kept under its deed, and stays where it was found");
            let p = firmbills::row_principal(x, month, x.ratePct.0);
            x.balance = JsNum(max(0.0, round(x.balance.0 - p)));
            if x.balance.0 <= 0.0 { paid.push(x.bbl.clone()); } else { term += x.balance.0; }
        }
        for b in paid { l.remove(&b); }
    }
    let jd = job_debt_of(s, &id);
    let r = &mut s.rivals[i];
    r.debt = JsNum(round(term + r.lineBal.map_or(0.0, |v| v.0) + jd));
}
/// pruneExtensions
pub fn prune_extensions(r: &mut Rival) {
    let Some(ext) = r.extendedTo.as_mut() else { return };
    if r.debt.0 <= 0.0 { r.extendedTo = None; return; }
    ext.retain(|b, _| r.bbls.iter().any(|x| x == b));
    if ext.0.is_empty() { r.extendedTo = None; }
}
pub fn raw_eq(r: &Rival) -> f64 { r.aum.map_or(0.0, |v| v.0) - r.debt.0 + r.cash.0 }
/// navOf
pub fn nav_of(r: &Rival) -> f64 { max(0.0, round(raw_eq(r))) }
const RECORD_YR_ROWS: usize = T::RECORD_YR_ROWS as usize;
/// openRecord(s, r, nav, backfill)
pub fn open_record(s: &GameState, r: &mut Rival, nav: f64, backfill: bool) { open_record_at(s.month, r, nav, backfill) }
fn open_record_at(now: JsNum, r: &mut Rival, nav: f64, backfill: bool) {
    if r.record.is_some() { return; }
    let mut rec = FirmRecord { openM: now, nav: JsNum(max(0.0, round(nav))), fIn: JsNum(0.0), fOut: JsNum(0.0), idx: JsNum(1.0), cf: Vec::new(), ik: None,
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
pub fn close_record_month(s: &GameState, r: &mut Rival) { close_month(s.month, r) }
fn close_month(now: JsNum, r: &mut Rival) {
    let nav0 = nav_of(r);
    if r.record.is_none() { open_record_at(now, r, nav0, true); }
    let nav = nav_of(r);
    let rec = r.record.as_mut().unwrap();
    if rec.end.is_some() { return; }
    let f = rec.fIn.0 - rec.fOut.0;
    let d = rec.nav.0 + 0.5 * f;
    let rr = if d > 0.0 { (nav - rec.nav.0 - f) / d } else { 0.0 };
    rec.idx = JsNum(max(0.0, rec.idx.0 * (1.0 + rr)));
    rec.nav = JsNum(nav);
    rec.fIn = JsNum(0.0); rec.fOut = JsNum(0.0);
    rec.cm = Some(now);
    let cn = rec.np.map_or(rec.cf.len() as f64 / 2.0, |v| v.0);
    rec.cn = Some(JsNum(cn));
    let m = now.0;
    if m > 0.0 && m % 12.0 == 0.0 {
        let third = rec.yr.len() as f64 / 3.0;
        let yn = rec.yn.get_or_insert_with(Vec::new);
        while (yn.len() as f64) < third { yn.insert(0, JsNum(-1.0)); }
        rec.yr.extend([now, JsNum(nav), rec.idx]);
        yn.push(JsNum(cn));
        if rec.yr.len() > 3 * RECORD_YR_ROWS { let n = rec.yr.len() - 3 * RECORD_YR_ROWS; rec.yr.drain(0..n); }
        if yn.len() > RECORD_YR_ROWS { let n = yn.len() - RECORD_YR_ROWS; yn.drain(0..n); }
    }
    let m0 = m - T::RECORD_CF_M;
    if !rec.cf.is_empty() && rec.cf[0].0 < m0 { trim(&mut rec.cf, m0); if let Some(ik) = rec.ik.as_mut() { trim(ik, m0); } }
}

/// rivalDebt.ts repriceRows: each floating row's coupon reset on the short index, its cap honoured until it expires.
/// The firm's rows, every one, by their places on the book.
pub fn reprice_rows(s: &mut GameState, id: &str) -> Vec<usize> {
    let idx = super::pricing::short_index_of(&s.econ);
    let month = s.month.0;
    let Some(l) = s.cityLoans.as_mut() else { return Vec::new() };
    let at = l.places_of(id, |x| &x.obligorId);
    for &k in &at {
        let x = &mut l.0[k].1;
        let Some(p) = super::quote::product_by_id(x.product.as_deref().unwrap_or("harbor")) else { continue };
        if !p.floating { continue; }
        if x.spread.is_none() { x.spread = Some(JsNum(crate::jsnum::fixed(x.ratePct.0 - idx, 2))); }
        if x.cap.as_ref().is_some_and(|c| month >= c.expiresM.0) { x.cap = None; }
        let eff = match &x.cap { Some(c) => crate::jsnum::min(idx, c.strike.0), None => idx };
        x.ratePct = JsNum(crate::jsnum::fixed(eff + x.spread.unwrap().0, 2));
    }
    at
}

/// rivalLedger.ts quarterEnd: the last month of the quarter that holds m.
fn quarter_end(m: f64) -> f64 { m - (((m % 3.0) + 3.0) % 3.0) + 2.0 }
/// rivalLedger.ts tagLedger for the operating lines (noi +1; debtSvc, capex, leasing -1), dated by quarter.
fn tag_op(l: &mut DeedLedger, month: f64, key: &str, amt: f64) {
    if amt == 0.0 || !amt.is_finite() { return; }
    let sign = if key == "noi" { 1.0 } else { -1.0 };
    if key == "noi" { l.ni = Some(JsNum(l.ni.map_or(0.0, |v| v.0) + amt)); l.nn = Some(JsNum(l.nn.map_or(0.0, |v| v.0) + 1.0)); }
    else if key == "capex" || key == "leasing" { l.ox = Some(JsNum(l.ox.map_or(0.0, |v| v.0) + amt)); }
    let m = quarter_end(month);
    let n = l.cf.len();
    if n >= 2 && l.cf[n - 2].0 == m { l.cf[n - 1] = JsNum(round((l.cf[n - 1].0 + sign * amt) * 100.0) / 100.0); }
    else { l.cf.push(JsNum(m)); l.cf.push(JsNum(round(sign * amt * 100.0) / 100.0)); }
}
/// dealReview.ts reviewDeed: the look-back once the ledger has collected a year.
fn review_deed(r: &mut Rival, l: &mut DeedLedger, month: f64) {
    let Some(uw) = l.uw else { return };
    if l.nn.map_or(0.0, |v| v.0) < T::REVIEW_M { return; }
    l.uw = None;
    let got = l.ni.map_or(0.0, |v| v.0);
    if !(got > 0.0) || !(uw.1 .0 > 0.0) { return; }
    let ki = uw.2 .0;
    if !(ki >= 0.0 && ki < 4.0 && ki.fract() == 0.0) { return; }
    let k = super::appr::BUILT_CLASSES[ki as usize];
    let e = crate::fmath::log(got / uw.1 .0);
    if !e.is_finite() { return; }
    let lb = r.lb.get_or_insert_with(|| LookBack { e: crate::state::JsMap::new() });
    if lb.e.get(k).is_none() { lb.e.set(k, (JsNum(0.0), JsNum(0.0), JsNum(0.0), JsNum(month))); }
    let t = lb.e.get_mut(k).unwrap();
    let d = crate::fmath::pow(1.0 - T::BELIEF_ALPHA, max(0.0, month - t.3 .0) / 3.0);
    t.0 = JsNum(d * t.0 .0 + e);
    t.1 = JsNum(d * t.1 .0 + e * e);
    t.2 = JsNum(d * t.2 .0 + 1.0);
    t.3 = JsNum(month);
}
/// rivalLedger.ts tagRivalMonth. `by` is markRival's byBbl as (bbl, v, noi, cash), `svc` monthlyService's byRow, `loans`
/// the city's loan book.
fn tag_rival_month(now: JsNum, loans: Option<&JsMap<CityLoan>>, r: &mut Rival, by: &[(String, f64, f64, f64)], svc: &[(String, f64)], capex: f64, leasing: f64) {
    let mut map = r.deedCf.take().unwrap_or_else(crate::state::JsMap::new);
    // (each deed's mark, the last of its name, and its service, the first: looked up, for the firms that hold many)
    let held: crate::fxhash::FxMap<&str, ()> = r.bbls.iter().map(|b| (b.as_str(), ())).collect();
    map.retain(|b, _| held.contains_key(b));
    let marks: crate::fxhash::FxMap<&str, &(String, f64, f64, f64)> = by.iter().map(|x| (x.0.as_str(), x)).collect();
    let mut served: crate::fxhash::FxMap<&str, f64> = Default::default();
    for (b, x) in svc { served.entry(b.as_str()).or_insert(*x); }
    let mk_of = |b: &str| marks.get(b).copied();
    let mut book = 0.0;
    for b in &r.bbls { book += max(0.0, mk_of(b).map_or(0.0, |x| x.1)); }
    let month = now.0;
    for b in r.bbls.clone() {
        let Some(&(_, v, noi, cash)) = mk_of(&b) else { continue };
        if map.get(&b).is_none() {
            let debt = loans.and_then(|l| l.get(&b)).filter(|x| x.obligorId == r.id).map_or(0.0, |x| x.balance.0);
            let mut l = DeedLedger { cf: Vec::new(), from: None, pooled: None, plan: None, stamp: Some(JsNum(1.0)), ni: None, nn: None, ox: None, uw: None };
            let eq0 = round(max(0.0, v - debt));
            if eq0 > 0.0 { l.cf.push(now); l.cf.push(JsNum(-eq0)); }
            map.set(&b, l);
        }
        let l = map.get_mut(&b).unwrap();
        let _ = noi;
        tag_op(l, month, "noi", cash / 12.0);
        if l.uw.is_some() { review_deed(r, l, month); }
        if let Some(&x) = served.get(b.as_str()) { if x != 0.0 && !x.is_nan() { tag_op(l, month, "debtSvc", x); } }
        if book > 0.0 && v > 0.0 {
            let w = v / book;
            if capex > 0.0 { tag_op(l, month, "capex", capex * w); }
            if leasing > 0.0 { tag_op(l, month, "leasing", leasing * w); }
        }
    }
    r.deedCf = Some(map);
}

/// tickRivals' money block for one living firm: its book marked (aum, the record's
/// month, markNoi/markLand), its rows repriced and served, rent in and deposit
/// interest, each deed's month on its ledger, the rows amortised, with the book-level
/// capital and leasing spend noted for the firm this month (GameState.rivalOpex)
/// allocated by mark.
pub fn rival_money(s: &mut GameState, parcels: &crate::state::JsMap<ParcelRecord>, i: usize) -> super::firmend::Month {
    let town = super::maturities::Town::new(s, parcels);
    rival_money_in(s, &town, i)
}
/// rival_money on a town already made of the state as it stands.
pub(super) fn rival_money_in(s: &mut GameState, town: &super::maturities::Town, i: usize) -> super::firmend::Month {
    let mk = town.read(s, |lp, recs, _| super::mark::mark_rival(s, lp, recs, &s.rivals[i]));
    let r = &mut s.rivals[i];
    r.aum = Some(JsNum(round(mk.aum)));
    close_month(s.month, r);
    r.markNoi = Some(JsNum(mk.noi));
    r.markLand = Some(JsNum(mk.land_v));
    r.run = (!mk.run.is_empty()).then_some(mk.run);
    let id = r.id.clone();
    let rows = reprice_rows(s, &id);
    let (interest, amort, by_row) = {
        let book = s.cityLoans.as_ref().map_or(&[][..], |l| &l.0);
        firmbills::monthly_service_on(s, &s.rivals[i], &rows.iter().map(|&k| &book[k].1).collect::<Vec<_>>())
    };
    let cash0 = s.rivals[i].cash.0;
    let on_deposit = if cash0 > 0.0 { firmbills::cash_interest_monthly(s, cash0) } else { 0.0 };
    let moved = round(mk.cash / 12.0 - interest - amort + on_deposit);
    s.rivals[i].cash = JsNum(cash0 + moved);
    // its share of the book's capital plan and leasing spend noted this month (rivalLedger.ts takeRivalOpex)
    let [capex, leasing] = super::streetmonth::take_rival_opex(s, &id);
    tag_rival_month(s.month, s.cityLoans.as_ref(), &mut s.rivals[i], &mk.by, &by_row, capex, leasing);
    amortize_at(s, i, &rows);
    super::firmend::Month { aum: mk.aum, noi: mk.noi, interest, on_deposit, by_row, by: mk.by }
}

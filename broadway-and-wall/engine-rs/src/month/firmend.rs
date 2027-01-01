//! The firm's office and its tax, and the end of a firm that closes its office
//! (rivals.ts tickRivals after the money block): the overhead and the dev
//! team's payroll, an empty office that cannot pay its rent wound up
//! (returnCapital: its record closed, its principals out to raise on it,
//! its cash and commitments back to its partners), and January's race-chart
//! point, high-water mark and income tax. With the helpers they read:
//! types.ts deedIrr, fundSize.ts recordReturn / streetReturn, firmRecord.ts
//! closeRecord, firmLog.ts logFirm / milestone, rivals.ts spinOnEnd / pushLeaver.
use std::collections::HashMap;
use crate::fmath::{exp, exp_col, log1p, pow};
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::tables as T;
use super::{firmbills, rivalbook};

/// types.ts deedIrr: the annualised monthly IRR of a flat [m, v] stream, or None.
pub fn deed_irr(cf: &[f64]) -> Option<f64> {
    if cf.len() < 4 { return None; }
    let (mut pos, mut neg) = (false, false);
    let mut i = 1;
    while i < cf.len() { if cf[i] > 0.0 { pos = true; } if cf[i] < 0.0 { neg = true; } i += 2; }
    if !pos || !neg { return None; }
    let mut npv = Npv::of(cf);
    let irr = match npv.crossing() {
        Some(at) => at.and_then(|(lo, hi)| npv.halve(lo, hi, true)),
        None => npv.crossing_walked().and_then(|(lo, hi)| npv.halve(lo, hi, false)),
    };
    debug_assert_eq!(irr.map(f64::to_bits), npv.crossing_walked().and_then(|(lo, hi)| npv.halve(lo, hi, false)).map(f64::to_bits), "{cf:?}");
    irr
}
/// The monthly returns a stream's value is read at, from a loss of 99% to 100%, the closest together near nought, with the log
/// of 1 + each.
fn rates() -> &'static [(f64, f64)] {
    static RATES: std::sync::OnceLock<Vec<(f64, f64)>> = std::sync::OnceLock::new();
    RATES.get_or_init(|| {
        let mut grid: Vec<f64> = (-60..=60).map(|k| { let x = k as f64 / 60.0; if x < 0.0 { -0.99 * x * x } else { 1.0 * x * x } }).collect();
        grid.sort_by(|a, b| a.partial_cmp(b).unwrap());
        grid.into_iter().map(|r| (r, log1p(r))).collect()
    })
}
/// The place of nought in `rates`.
const NO_RETURN: usize = 60;
/// A stream's value at one return: what comes in, what goes out, and the two together, added up in the stream's order.
#[derive(Clone, Copy)]
struct Worth { inn: f64, out: f64, net: f64 }
/// A stream of money and what it is worth at a monthly return: at its first day, or at a loss on its last. The sign is the
/// same, which is all that is read of it, and no month's factor passes 1. (All on the first day, a loss of 99% a month over
/// 153 months was past what a number can hold, so a building held 13 years or more had no return on its record.)
/// `late`: the latest day in it. A month's rent is dated at its quarter's end, so a building sold inside a quarter has some
/// dated after its sale.
struct Npv<'a> { cf: &'a [f64], first: f64, last: f64, late: f64, worth: Vec<f64> }
/// Further apart than any rounding of the sums of a stream (some hundreds of months, each within a few bits).
const APART: f64 = 1.0 + 1e-9;
impl<'a> Npv<'a> {
    fn of(cf: &'a [f64]) -> Self { Npv { cf, first: cf[0], last: cf[cf.len() - 2], late: cf.chunks(2).fold(f64::NEG_INFINITY, |t, x| t.max(x[0])), worth: vec![0.0; cf.len().div_ceil(2)] } }
    /// The day a stream's value at `r` is told on.
    fn day(&self, r: f64) -> f64 { if r < 0.0 { self.last } else { self.first } }
    /// Each month's factor, told on the day `on`, left in `worth`.
    fn factors(&mut self, on: f64, lg: f64) {
        for (w, x) in self.worth.iter_mut().zip(self.cf.chunks(2)) { *w = -(x[0] - on) * lg; }
        exp_col(&mut self.worth);
    }
    fn at(&mut self, r: f64) -> f64 { self.whole(r, log1p(r)).net }
    fn whole(&mut self, r: f64, lg: f64) -> Worth {
        self.factors(self.day(r), lg);
        self.cf.chunks(2).zip(&self.worth).fold(Worth { inn: 0.0, out: 0.0, net: 0.0 }, |t, (x, w)| {
            let v = x[1] * w;
            Worth { inn: t.inn + if v > 0.0 { v } else { 0.0 }, out: t.out - if v < 0.0 { v } else { 0.0 }, net: t.net + v }
        })
    }
    /// The two neighbours among `rates` between which the value crosses nought, where it does so once: every rate looked at.
    fn crossing_walked(&mut self) -> Option<(f64, f64)> {
        let grid = rates();
        let mut bracket = None;
        let mut crossings = 0;
        let (mut prev_r, mut prev_f) = (grid[0].0, self.whole(grid[0].0, grid[0].1).net);
        if !prev_f.is_finite() { return None; }
        for &(r, lg) in &grid[1..] {
            let f = self.whole(r, lg).net;
            if !f.is_finite() { return None; }
            if f == 0.0 || (f > 0.0) != (prev_f > 0.0) { crossings += 1; bracket = Some((prev_r, r)); }
            prev_r = r; prev_f = f;
        }
        bracket.filter(|_| crossings == 1)
    }
    /// crossing_walked, looking only at the rates that settle it (None: not to be told this way). What comes in is worth less
    /// the higher the return (at a loss, told on the latest day, more), and so is what goes out. So where the least that comes
    /// in between two rates is more than the most that goes out, or the other way round, no rate between them crosses.
    fn crossing(&mut self) -> Option<Option<(f64, f64)>> {
        if !self.cf.chunks(2).all(|x| x.len() == 2 && x[1].is_finite() && x[1].abs() < 1e100 && x[0] >= self.first) || !(self.late - self.last <= 12.0) { return None; }
        let grid = rates();
        // (what comes in and what goes out moved on from the last day to the latest: `net`, whose sign is read, stays as it is)
        let on = self.late - self.last;
        let mut seen = |k: usize| {
            let (r, lg) = grid[k];
            let (x, by) = (self.whole(r, lg), if r < 0.0 && on > 0.0 { exp(on * lg) } else { 1.0 });
            (k, Worth { inn: x.inn * by, out: x.out * by, ..x })
        };
        let (a, b, c) = (seen(0), seen(NO_RETURN), seen(grid.len() - 1));
        // (the stretches still to be told, the lowest on top)
        let mut left = vec![(b, c), (a, b)];
        let mut found = None;
        while let Some(((i, x), (j, y))) = left.pop() {
            let clear = |least: f64, most: f64| least > 1e-200 && least > most * APART;
            if clear(x.inn.min(y.inn), x.out.max(y.out)) || clear(x.out.min(y.out), x.inn.max(y.inn)) { continue; }
            if j - i > 1 {
                let mid = seen((i + j) / 2);
                left.push((mid, (j, y))); left.push(((i, x), mid));
                continue;
            }
            if y.net == 0.0 || (y.net > 0.0) != (x.net > 0.0) {
                if found.is_some() { return Some(None); }
                found = Some((grid[i].0, grid[j].0));
            }
        }
        Some(found)
    }
    /// The return between `lo`, where the stream is worth something, and `hi`, found by halving, a year's.
    /// `told`: the halvings whose side is known (`sides`) are not worked out.
    fn halve(&mut self, mut lo: f64, mut hi: f64, told: bool) -> Option<f64> {
        let mut flo = self.at(lo);
        if flo < 0.0 { return None; }
        let (under, over) = if told && flo > 0.0 { self.sides(lo, hi).unwrap_or((f64::NEG_INFINITY, f64::INFINITY)) } else { (f64::NEG_INFINITY, f64::INFINITY) };
        let mut i = 0;
        while i < 200 && hi - lo > 1e-12 {
            let mid = (lo + hi) / 2.0;
            if mid <= under { lo = mid; }
            else if mid >= over { hi = mid; }
            else {
                let f = self.at(mid);
                if f == 0.0 { lo = mid; hi = mid; break; }
                if (f > 0.0) == (flo > 0.0) { lo = mid; flo = f; } else { hi = mid; }
            }
            i += 1;
        }
        let ann = pow(1.0 + (lo + hi) / 2.0, 12.0) - 1.0;
        if ann.is_finite() { Some(ann) } else { None }
    }
    /// Two returns between `lo` and `hi`, close together: at all up to the first the stream is worth something, at all from the
    /// second on less than nothing (None: not to be told). Its value only falls between the two where the months that come in
    /// weigh more in the slope than those that go out, at the ends that favour them least.
    fn sides(&mut self, lo: f64, hi: f64) -> Option<(f64, f64)> {
        let on = if lo < 0.0 { self.late } else { self.first };
        let (months, span) = (self.worth.len() as f64, max(1.0, self.late - self.first));
        // the value, the size of what is added up in it, and its slope times 1 + r, in and out apart
        let mut look = |r: f64| {
            self.factors(on, log1p(r));
            let (mut net, mut all, mut inn, mut out) = (0.0, 0.0, 0.0, 0.0);
            for (x, w) in self.cf.chunks(2).zip(&self.worth) {
                let (v, k) = (x[1] * w, on - x[0]);
                all += v.abs(); net += v;
                if v > 0.0 { inn += k * v; } else { out -= k * v; }
            }
            (net, all, inn, out)
        };
        let (a, b) = (look(lo), look(hi));
        // told on the latest day k is nought or more and both sides of the slope, inn - out, rise with the return; told on the
        // first k is nought or less and both come nearer nought
        let falls = if lo < 0.0 { b.2 * APART < a.3 } else { b.2 < a.3 * APART };
        if !falls || !(a.0 > 0.0) || !(b.0 < 0.0) { return None; }
        let (mut u, mut o, mut r, mut wide) = (f64::NEG_INFINITY, f64::INFINITY, lo + (hi - lo) * a.0 / (a.0 - b.0), 4.0);
        for _ in 0..16 {
            let x = look(r);
            // (twice the most that this many months, and the powers of so long a span, round off. What comes in shrinks against
            // what goes out all the way from `lo` to `hi` where `falls` holds, so past `sure` here is past it further on too)
            let (sure, slope) = ((months + 3.0 * span * log1p(r).abs() + 50.0) * 2.5e-16 * x.1, (x.3 - x.2) / (1.0 + r));
            if x.0 > sure { u = max(u, r); } else if x.0 < -sure { o = min(o, r); } else { wide *= 4.0; }
            if !(slope > 0.0) { break; }
            let (root, step) = (r + x.0 / slope, wide * sure / slope);
            if o - u <= max(1e-12, 2.5 * step) { break; }
            // as near the root as this look can tell: to the side of it that is still the more open
            let near = (root - r) * (root - r) * span < step;
            r = if !near { root } else if root - u > o - root { root - step } else { root + step };
            if !(r > max(lo, u) && r < min(hi, o)) { r = (max(lo, u) + min(hi, o)) / 2.0; }
        }
        Some((u, o))
    }
}

/// fundSize.ts recordReturn: the firm's return to its partners from the first January row at or after `a`.
pub fn record_return(r: &Rival, a: f64) -> Option<f64> {
    let rec = r.record.as_ref()?;
    let b_m = match &rec.end { Some(e) => e.m.0, None => rec.cm?.0 };
    let yr = &rec.yr;
    let mut k: Option<usize> = None;
    let mut i = 0;
    while i < yr.len() { if yr[i].0 >= a { k = Some(i); break; } i += 3; }
    let k = k?;
    let a_m = yr[k].0;
    if b_m - a_m < T::RETURN_MIN_M { return None; }
    let (nav_a, idx_a) = (yr[k + 1].0, yr[k + 2].0);
    let nav_b = match &rec.end { Some(e) => max(0.0, e.v.0), None => rec.nav.0 };
    let half = rec.cf.len() as f64 / 2.0;
    let cn_a = rec.yn.as_ref().and_then(|y| y.get(k / 3)).map_or(-1.0, |v| v.0);
    let counted = rec.np.is_some() && rec.cn.is_some() && cn_a >= 0.0;
    let first = if counted { rec.np.unwrap().0 - half } else { 0.0 };
    let from = if counted { max(0.0, cn_a - first) } else { 0.0 };
    let to = if counted { min(half, rec.cn.unwrap().0 - first) } else { half };
    let mut flows = vec![a_m, -nav_a];
    let (mut pos, mut neg) = (false, nav_a > 0.0);
    let mut j = from;
    while j < to {
        let ju = j as usize;
        let (m, v) = (rec.cf[2 * ju].0, rec.cf[2 * ju + 1].0);
        j += 1.0;
        if !counted && (m <= a_m || m > b_m) { continue; }
        if v > 0.0 { pos = true; } else if v < 0.0 { neg = true; }
        flows.push(m); flows.push(v);
    }
    flows.push(b_m); flows.push(nav_b);
    if nav_b > 0.0 { pos = true; }
    if neg && !pos { return Some(-1.0); }
    if let Some(irr) = deed_irr(&flows) { return Some(irr); }
    if idx_a > 0.0 { return Some(pow(rec.idx.0 / idx_a, 12.0 / (b_m - a_m)) - 1.0); }
    None
}

/// fundSize.ts streetReturn, with its memo (a WeakMap on the state in TypeScript:
/// it lives as long as the state object, so a caller passes one for that life).
pub type StreetMemo = HashMap<String, Option<f64>>;
pub fn street_return(s: &GameState, a: f64, memo: &mut StreetMemo) -> Option<f64> {
    let rs = &s.rivals;
    let mut cm_max = -1.0;
    for x in rs {
        let c = x.record.as_ref().and_then(|r| r.end.as_ref().map(|e| e.m.0).or(r.cm.map(|v| v.0)));
        if let Some(c) = c { if c > cm_max { cm_max = c; } }
    }
    let nts = crate::fmt::number_to_string;
    let key = format!("{}|{}|{}|{}", nts(s.month.0), nts(a), nts(cm_max), rs.len());
    if let Some(v) = memo.get(&key) { return *v; }
    // each firm's return is a search on its own record alone
    let mut xs: Vec<f64> = super::lanes::each(rs.len(), 2, |i| record_return(&rs[i], a)).into_iter().flatten().filter(|v| v.is_finite()).collect();
    super::appr::js_sort_numbers(&mut xs);
    let v = if xs.is_empty() { None } else { Some(xs[xs.len() / 2]) };
    memo.insert(key, v);
    v
}

/// firmRecord.ts closeRecord: the record's last close, at `v`.
pub fn close_record(s: &GameState, r: &mut Rival, v: f64, why: RecordEnd) {
    if r.record.is_none() { let nav = rivalbook::nav_of(r); rivalbook::open_record(s, r, nav, false); }
    let rec = r.record.as_mut().unwrap();
    if rec.end.is_some() { return; }
    let f = rec.fIn.0 - rec.fOut.0;
    let d = rec.nav.0 + 0.5 * f;
    let rr = if d > 0.0 { (v - rec.nav.0 - f) / d } else { 0.0 };
    rec.idx = JsNum(if why == RecordEnd::Failed { 0.0 } else { max(0.0, rec.idx.0 * (1.0 + rr)) });
    rec.nav = JsNum(max(0.0, round(v)));
    rec.fIn = JsNum(0.0); rec.fOut = JsNum(0.0);
    rec.cm = Some(s.month);
    rec.cn = Some(JsNum(rec.np.map_or(rec.cf.len() as f64 / 2.0, |v| v.0)));
    rec.end = Some(FirmRecordEnd { m: s.month, v: JsNum(round(v)), why });
}

/// firmLog.ts logFirm (no deed, no price): the street's move log, capped.
pub fn log_firm(s: &mut GameState, r: &Rival, kind: FirmMove, text: String) {
    let log = s.firmLog.get_or_insert_with(Vec::new);
    log.push(FirmLogEntry { m: s.month, firmId: r.id.clone(), kind, text, bbl: None, px: None });
    if log.len() > 600 { let n = log.len() - 600; log.drain(0..n); }
}
/// firmLog.ts milestone: a line in the firm's career, 40 kept (the first always).
pub fn milestone(s: &GameState, r: &mut Rival, text: String) { milestone_in(s.month, r, text) }
fn milestone_in(month: JsNum, r: &mut Rival, text: String) {
    let c = r.career.get_or_insert_with(Vec::new);
    c.push(RivalCareerItem { m: month, text });
    if c.len() > 40 { c.remove(1); }
}
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}

/// rivals.ts tenureStartOf.
pub(super) fn tenure_start_of(r: &Rival, p: &Person) -> f64 {
    p.joinedM.map(|v| v.0).or(r.mind.as_ref().map(|m| m.foundedM.0)).unwrap_or(r.bornM.0)
}
/// rivals.ts pushLeaver: a principal out to raise a fund of their own.
pub(super) fn push_leaver(s: &mut GameState, r: &Rival, p: &Person, why: FounderBidWhy) {
    let m = super::mind::mind_of(s, r);
    let share = 1.0 / max(1.0, m.people.len() as f64);
    let lender_rel = r.lenderRel.as_ref().map(|l| JsMap::of(l.0.iter().map(|(k, v)| (k.clone(), JsNum(fixed(20.0 + (v.0 - 20.0) * share, 2)))).collect()));
    let credit_rec = r.creditRec.as_ref().map(|c| CreditRecord { loans: JsNum(c.loans.0 * share), defaults: JsNum(c.defaults.0 * share) });
    s.founderBids.get_or_insert_with(Vec::new).push(FounderBid {
        readyM: s.month, stem: Some(p.name.clone()), name: None, role: FounderBidRole::Pm, fromFirmId: r.id.clone(), fromFirmName: r.name.clone(),
        openMs: None, person: Some(FounderBidPerson { name: p.name.clone(), born: p.born }), why: Some(why), share: Some(JsNum(share)),
        carry: Some(FounderBidCarry {
            outlook: Some(FounderBidCarryOutlook { optimism: m.outlook.optimism, extrapolation: m.outlook.extrapolation }),
            fc: r.fc.clone(), lenderRel: lender_rel, creditRec: credit_rec,
        }),
    });
    let text = if why == FounderBidWhy::Blocked {
        format!("{} is leaving {} to raise a fund in their own name. The current fund has no open partner seat while it invests.", p.name, r.name)
    } else { format!("{}, out of {}, is raising a fund on their track record there.", p.name, r.name) };
    news(s, NewsItemKind::Info, text);
    let lt = if why == FounderBidWhy::Blocked { format!("{} left to found a firm of their own", p.name) } else { format!("{} went out to raise on the record", p.name) };
    log_firm(s, r, FirmMove::Event, lt);
}
/// rivals.ts spinOnEnd: at the parent's end, each principal with a record that matched the street's goes out to raise.
pub fn spin_on_end(s: &mut GameState, r: &mut Rival, memo: &mut StreetMemo) {
    let Some(m) = r.mind.clone() else { return };
    if r.endSpunM.is_some() { return; }
    r.endSpunM = Some(s.month);
    let yr = T::START_YEAR + (s.month.0 / 12.0).floor();
    for p in &m.people {
        if yr - p.born.0 >= T::RETIRE_AGE { continue; }
        let a = tenure_start_of(r, p);
        if s.month.0 - a < 24.0 { continue; }
        let (Some(own), Some(street)) = (record_return(r, a), street_return_with(s, r, a, memo)) else { continue };
        if own < street { continue; }
        push_leaver(s, r, p, FounderBidWhy::ParentEnd);
    }
}
/// streetReturn read while `r` is out of `s.rivals` for its own month: the street with `r` in its place.
fn street_return_with(s: &mut GameState, r: &Rival, a: f64, memo: &mut StreetMemo) -> Option<f64> {
    let i = s.rivals.iter().position(|x| x.id == r.id);
    let saved = i.map(|i| std::mem::replace(&mut s.rivals[i], r.clone()));
    let v = street_return(s, a, memo);
    if let (Some(i), Some(x)) = (i, saved) { s.rivals[i] = x; }
    v
}
/// rivals.ts returnCapital: a closing partnership's cash and commitments go back to its partners.
pub fn return_capital(s: &mut GameState, r: &mut Rival, memo: &mut StreetMemo) {
    close_record(s, r, max(0.0, r.cash.0), RecordEnd::WoundUp);
    spin_on_end(s, r, memo);
    if r.cash.0 > 0.0 {
        r.distributed = Some(JsNum(r.distributed.map_or(0.0, |v| v.0) + r.cash.0));
        r.cash = JsNum(0.0);
    }
    if r.uncalled.map_or(0.0, |v| v.0) > 0.0 { r.uncalled = Some(JsNum(0.0)); }
}

/// What the money block leaves for the office and the tax.
pub struct Month {
    pub aum: f64, pub noi: f64, pub interest: f64, pub on_deposit: f64,
    /// the month's service by row (monthlyService's byRow), and each deed's mark as (bbl, v, noi, cash) (markRival's byBbl)
    pub by_row: Vec<(String, f64)>, pub by: Vec<(String, f64, f64, f64)>,
}

fn pay_office(r: &mut Rival, ga_mo: f64) {
    r.cash = JsNum(r.cash.0 - ga_mo);
}

/// The months a firm pays its estimated income tax, a quarter of the year's each: April, June, September and December
/// (January is 0). The 15th of the 4th, 6th, 9th and 12th months: 26 USC 6655(c),
/// https://www.irs.gov/pub/irs-prior/i1120w--2022.pdf
const TAX_INSTALLMENT_M: [f64; 4] = [3.0, 5.0, 8.0, 11.0];
/// What a firm owes on its income at an estimated payment's date: the tax on the year's income so far, less what it has
/// paid of it, so a losing quarter takes off the ones before it (the annualized income method, 26 USC 6655(e)). `last`
/// closes the year; what was paid over the year's tax goes against the next one's.
fn tax_installment(r: &mut Rival, quarter: f64, last: bool) -> f64 {
    let (income, paid) = r.taxYr.map_or((0.0, 0.0), |(a, b)| (a.0, b.0));
    let income = income + quarter;
    let owed = round(max(0.0, income) * T::INCOME_TAX_RATE);
    let due = max(0.0, owed - paid);
    let paid = paid + due;
    r.taxYr = Some(if last { (JsNum(0.0), JsNum(paid - owed)) } else { (JsNum(income), JsNum(paid)) });
    due
}
/// tickRivals after the money block: the office (an empty one that cannot pay
/// closes), in January the race chart and the high-water mark, and the tax in its months.
/// False when the firm wound up (the loop's `continue`).
pub fn office_and_tax(s: &mut GameState, i: usize, mo: &Month, memo: &mut StreetMemo) -> bool {
    let r = &s.rivals[i];
    let ga_mo = firmbills::office_cost_monthly(s, r, mo.aum);
    let building = s.cityJobs.as_deref().unwrap_or(&[]).iter().any(|j| j.firmId.as_deref() == Some(r.id.as_str()) && j.orphaned != Some(true));
    let stress = r.stressMs.map_or(0.0, |v| v.0);
    let closes = r.bbls.is_empty() && r.debt.0 <= 0.0 && !(stress != 0.0 && !stress.is_nan()) && !(r.uncalled.map_or(0.0, |v| v.0) > 0.0) && r.cash.0 < ga_mo && !building;
    let m = s.month.0;
    let january = m > 0.0 && m % 12.0 == 0.0;
    let tax_month = m > 0.0 && TAX_INSTALLMENT_M.contains(&(m % 12.0));
    if !closes && !january && !tax_month { pay_office(&mut s.rivals[i], ga_mo); return true; }
    if closes {
        let c = r.clone();
        let mut r = std::mem::replace(&mut s.rivals[i], c);
        return_capital(s, &mut r, memo);
        r.failedM = Some(s.month);
        r.endReason = Some(RivalEndReason::WoundUp);
        milestone(s, &mut r, "Closed its office: no buildings, no projects under way, and not enough cash to cover overhead".into());
        news(s, NewsItemKind::Event, format!("{} has wound up. No buildings and no projects under way; the partners closed the office.", r.name));
        s.rivals[i] = r;
        return false;
    }
    let (month, rate) = (s.month, s.econ.indexRate);
    let mut peak = None;
    let r = &mut s.rivals[i];
    pay_office(r, ga_mo);
    if january {
        r.eqHist.get_or_insert_with(Vec::new).push((JsNum(m / 12.0), JsNum(round(mo.aum - r.debt.0 + r.cash.0))));
        let eq_now = mo.aum - r.debt.0 + r.cash.0;
        // (a firm behind on its loans has no best year to mark)
        if eq_now > 0.0 && !r.stressMs.is_some_and(|v| v.0 > 0.0) && eq_now > r.peakEq.map_or(0.0, |v| v.0) * 1.25 {
            if r.peakEq.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) {
                let n = r.bbls.len();
                peak = Some(format!("A new high: worth {}, {} building{}", super::demand::money(eq_now), n, if n == 1 { "" } else { "s" }));
            }
            r.peakEq = Some(JsNum(eq_now));
        }
        let h = r.eqHist.as_mut().unwrap();
        if h.len() > 150 { h.remove(0); }
        r.rateYr = Some(rate);
    }
    if tax_month {
        let quarter = firmbills::rival_taxable(r, mo.aum, mo.noi, mo.interest, mo.on_deposit, ga_mo) / 4.0;
        let tax = tax_installment(r, quarter, m % 12.0 == 11.0);
        if tax > 0.0 {
            r.cash = JsNum(r.cash.0 - tax);
            r.taxPaid = Some(JsNum(r.taxPaid.map_or(0.0, |v| v.0) + tax));
        }
    }
    if let Some(text) = peak { milestone_in(month, r, text); }
    true
}

#[cfg(test)]
mod irr_tests {
    use super::*;
    /// The return found by looking only where it is not settled is the one every look gives, on streams of every shape: a
    /// building bought and sold, calls and payouts mixed, one that lost everything, one held for decades, one sold before its last rent is dated, none at all.
    #[test]
    fn the_return_is_the_one_every_look_gives() {
        let mut seed = 11u64;
        let mut u = || { seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17; (seed >> 11) as f64 / (1u64 << 53) as f64 };
        let (mut told, mut some) = (0, 0);
        for i in 0..6_000 {
            let n = 2 + (u() * if i % 7 == 0 { 400.0 } else { 90.0 }) as usize;
            let (gap, cost) = (1.0 + (u() * 6.0).floor(), 1e6 * (1.0 + 50.0 * u()));
            let (rent, wild, end) = (cost * (u() - 0.3) * 0.02, u() * u(), cost * u() * 3.0 * if i % 11 == 0 { 1e-6 } else { 1.0 });
            let mut m = (u() * 200.0).floor();
            let mut cf = vec![m, -round(cost)];
            for _ in 2..n { m += gap; cf.extend([m, round(rent * gap + cost * wild * (u() - 0.5) * 0.4)]); }
            // (a sale inside a quarter comes before the day its rent is dated)
            cf.extend([max(cf[0], m + [1.0, -1.0, -2.0][i % 3]), round(end)]);
            if i % 13 == 0 { cf[1] = -cf[1]; }
            let mut npv = Npv::of(&cf);
            let want = npv.crossing_walked();
            if let Some(got) = npv.crossing() { told += 1; assert_eq!(got, want, "{cf:?}"); }
            let Some((lo, hi)) = want else { assert_eq!(deed_irr(&cf), None); continue };
            some += 1;
            let every = npv.halve(lo, hi, false);
            assert_eq!(npv.halve(lo, hi, true).map(f64::to_bits), every.map(f64::to_bits), "{cf:?}");
            assert_eq!(deed_irr(&cf).map(f64::to_bits), every.map(f64::to_bits));
        }
        assert!(told > 5_900 && some > 3_000, "{told} {some}");
    }
}

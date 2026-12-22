//! The desks' price law: pricing.ts (`liveSpread`, `costFloor`,
//! `economicCost`, `bankRatePct`), lenders.ts `deskPricing` / `deskPxOf`
//! (a desk's funding, expected loss and capital charge by loss class),
//! sponsor.ts `sponsorStanding`, market.ts `shortIndexOf`, and credit.ts
//! `lineLender` / `locRate` (the revolver's coupon).
use crate::jsnum::{fixed, max, min};
use crate::state::types::{DeskPx, Econ, GameState, Lender};
use crate::state::{JsMap, JsNum};
use super::nation::short_index_for;
use super::tables as T;

pub const CLASSES: [&str; 4] = ["income", "construction", "land", "junior"];
fn nz(x: f64) -> f64 { if x.is_nan() { 0.0 } else { x } }
fn or(x: Option<JsNum>, d: f64) -> f64 { match x { Some(v) if !v.0.is_nan() => v.0, _ => d } }
fn at(m: &JsMap<JsNum>, k: &str) -> Option<f64> { m.get(k).map(|v| v.0).filter(|v| !v.is_nan()) }

/// liveSpread: what a desk charges over its benchmark for a loss class, never under its costs.
pub fn live_spread(px: &DeskPx, cls: &str, el: Option<f64>) -> f64 {
    Spread::of(px, cls).live(el)
}

// Numeric inputs for one product. The price maps themselves carry mutable
// lookup indices and stay on the simulation thread.
pub(super) struct Spread { fund: f64, loss: f64, opex: f64, cap: f64 }
impl Spread {
    pub(super) fn of(px: &DeskPx, cls: &str) -> Self {
        Self { fund: px.fund.0, loss: at(&px.el, cls).unwrap_or(0.0), opex: px.opex.0, cap: at(&px.cap, cls).unwrap_or(0.0) }
    }
    pub(super) fn live(&self, el: Option<f64>) -> f64 {
        let floor = self.fund + el.unwrap_or(self.loss) + self.opex;
        max(floor, floor + self.cap)
    }
}
/// costFloor: funding, expected loss and running cost.
pub fn cost_floor(px: &DeskPx, cls: &str, el: Option<f64>) -> f64 { px.fund.0 + el.or_else(|| at(&px.el, cls)).unwrap_or(0.0) + px.opex.0 }
/// economicCost: the floor and the capital charge.
pub fn economic_cost(px: &DeskPx, cls: &str, el: Option<f64>) -> f64 { cost_floor(px, cls, el) + at(&px.cap, cls).unwrap_or(0.0) }
/// bankRatePct: a coupon off a benchmark, to the basis point.
pub fn bank_rate_pct(bench: f64, spread: f64, standing_add: f64, rel: f64, deal_add: f64) -> f64 {
    fixed(max(0.05, bench + spread + standing_add - rel + deal_add), 2)
}

/// shortIndexOf: the short rate (SOFR / prime paper), off the policy rate when the nation runs.
pub fn short_index_of(e: &Econ) -> f64 {
    // a stored null is read as JavaScript returns it: 0 in the arithmetic that follows
    if let Some(v) = e.shortIndex { return nz(v.0); }
    if let Some(n) = &e.nat { return short_index_for(n.policy.0, or(Some(e.creditIdx), 1.0)); }
    max(0.05, e.indexRate.0 - 1.40)
}

pub struct Standing { pub mark: f64, pub spread_add: f64, pub advance_cut: f64, pub institutional: bool }
/// sponsorStanding: the marks on the player's record, decaying over ten years.
pub fn sponsor_standing(s: &GameState) -> Standing {
    let mut mark = 0.0;
    for e in &s.sponsor.events {
        let age = s.month.0 - e.m.0;
        if age < 0.0 || age >= T::SPONSOR_MEMORY_M { continue; }
        let w = 1.0 - age / T::SPONSOR_MEMORY_M;
        mark += w * match e.kind.as_str() { "deficiency" => 1.3, "seized" => 1.15, "dpo" => 0.5, _ => 0.75 };
    }
    Standing { mark, spread_add: min(2.6, 0.45 * mark), advance_cut: min(0.28, 0.075 * mark), institutional: mark < 1.6 }
}

/// lineLender: the bank the line is written at (pinned while drawn), else the firm's bank, else the first live bank.
pub fn line_lender(s: &GameState) -> Option<&Lender> {
    let ls = s.lenders.as_deref().unwrap_or(&[]);
    let banks = || ls.iter().filter(|l| l.kind.as_str() == "bank");
    if let Some(name) = s.loc.lender.as_deref().filter(|n| !n.is_empty()) {
        if let Some(p) = banks().find(|l| l.name == name) { return Some(p); }
    }
    let live: Vec<&Lender> = banks().filter(|l| l.failedM.is_none()).collect();
    live.iter().copied().find(|l| s.bankId.as_deref() == Some(l.id.as_str())).or(live.first().copied())
}

/// What deskPricing reads of a lender.
struct Desk<'a> { name: &'a str, kind: &'a str, book: f64, capital: f64, dep: Option<(Option<f64>, f64)>, panic: f64, bal_ew: Option<&'a JsMap<JsNum>>, loss_ew: Option<&'a JsMap<JsNum>> }
impl<'a> Desk<'a> {
    fn of(l: &'a Lender) -> Desk<'a> {
        Desk {
            name: &l.name, kind: l.kind.as_str(), book: l.book.0, capital: l.capital.0,
            dep: l.dep.as_ref().map(|d| (d.rate.map(|r| nz(r.0)), or(d.wholesale, 0.0))),
            panic: or(l.panicBps, 0.0), bal_ew: l.balEw.as_ref(), loss_ew: l.lossEw.as_ref(),
        }
    }
    /// initLenders: a desk as it opens (no deposits priced, no losses seen).
    fn opening(name: &'a str) -> Desk<'a> {
        Desk { name, kind: T::get(T::LENDER_KIND, name).unwrap_or("bank"), book: 0.0, capital: 0.0, dep: None, panic: 0.0, bal_ew: None, loss_ew: None }
    }
}
fn prior_el(c: &str) -> f64 { T::get(T::PRIOR_EL, c).unwrap() }
fn expected_loss(l: &Desk, c: &str) -> f64 {
    let b = l.bal_ew.and_then(|m| at(m, c)).unwrap_or(0.0);
    let own = if b > 1.0 { 100.0 * l.loss_ew.and_then(|m| at(m, c)).unwrap_or(0.0) / b } else { prior_el(c) };
    let mut tot = 0.0;
    for k in CLASSES { tot += l.bal_ew.and_then(|m| at(m, k)).unwrap_or(0.0); }
    let w = (2.0 / 3.0) * (b / max(1.0, b + 0.1 * tot));
    (1.0 - w) * prior_el(c) + w * own
}
/// The desk's own money in a dollar lent on a class. A bank's follows its regulator's weight for the class (RISK_WEIGHT). A
/// debt fund has no regulator: the same share of its own money stands behind every loan (LENDER_CAPITAL_RATIO), the share
/// it holds, raises and pays out on (lenders.rs).
fn capital_per_dollar(l: &Desk, capital_ratio: f64, c: &str) -> f64 {
    let weight = T::get(T::RISK_WEIGHT, c).unwrap();
    if l.name == "Keystone Agency Finance" { return 0.04 * weight; }
    match l.kind { "bank" => capital_ratio * weight, "fund" => capital_ratio, "life" | "conduit" => 0.05 * weight, _ => 0.0 }
}
/// What a desk's own money costs on top of borrowed money, in points of a dollar lent: `share` of the dollar is its owners',
/// who want HURDLE before tax, and would otherwise be borrowed at `money` percent.
pub fn capital_charge(kind: &str, share: f64, money: f64) -> f64 {
    let tax = T::get(T::LENDER_TAX_RATE, kind).unwrap_or(0.0);
    share * max(0.0, T::get(T::HURDLE, kind).unwrap_or(11.0) / (1.0 - tax) - money)
}
/// What a debt fund pays over the short rate for the money it borrows (CLO notes and repo), in points. Only that: its
/// investors' return is on its own share (capital_charge). [K: 1.1, under a closing on record: TRTX 2021-FL4 paid 1.60
/// over on an 83% advance, TPG RE Finance Trust 8-K, 31 March 2021]
pub const FUND_DEBT_SPREAD: f64 = 1.1;
/// corpSpreadNew (market.ts): a new corporate bond's spread, in points.
fn corp_spread_new(e: &Econ) -> f64 {
    let u = e.nat.as_ref().map_or(T::SPREAD_U_MEAN, |n| if n.unemp.0.is_nan() { T::SPREAD_U_MEAN } else { n.unemp.0 });
    100.0 * (0.015 + e.natSw.as_ref().map_or(0.0, |w| nz(w.sp.0)) + T::SPREAD_U * (u - T::SPREAD_U_MEAN))
}
fn desk_pricing_of(s: &GameState, l: &Desk) -> DeskPx {
    let e = &s.econ;
    let (cap_ratio, wholesale) = match (T::get(T::LENDER_CAPITAL_RATIO, l.name), T::get(T::LENDER_WHOLESALE, l.name)) { (Some(c), Some(w)) => (c, w), _ => (0.1, 0.5) };
    let short = short_index_of(e);
    let (fund, d_fund);
    match l.dep {
        Some((Some(rate), w_dep)) if l.kind == "bank" && l.book > 0.0 => {
            let f = max(0.0, l.book - max(0.0, l.capital));
            let wsh = max(wholesale, if f > 0.0 { min(1.0, w_dep / f) } else { wholesale });
            let ws = short + T::WHOLESALE_SPREAD + 1.5 * max(0.0, 1.0 - e.nat.as_ref().and_then(|n| n.creditNat).map_or(1.0, |c| if c.0.is_nan() { 1.0 } else { c.0 }));
            let marg = (1.0 - wsh) * rate + wsh * ws + l.panic;
            let usual = short + T::WHOLESALE_SPREAD;
            let ftp = max(ws + l.panic, marg);
            fund = ftp - short;
            d_fund = ftp - usual;
        }
        _ => {
            let h = &e.history;
            let then = if h.len() >= 13 && !h[h.len() - 13].indexRate.0.is_nan() { h[h.len() - 13].indexRate.0 } else { e.indexRate.0 };
            let hot = max(0.0, e.indexRate.0 - then - 0.6) * wholesale;
            let rf = match l.kind { "life" => corp_spread_new(e), "fund" => FUND_DEBT_SPREAD, "conduit" => 0.3, _ => T::WHOLESALE_SPREAD };
            let credit = match e.nat.as_ref().and_then(|n| n.creditNat) { Some(c) if !c.0.is_nan() => c.0, _ => or(Some(e.creditIdx), 1.0) };
            let shut = l.kind == "conduit" && credit < 0.6;
            fund = rf + if l.kind == "conduit" && !shut { 0.0 } else { hot } + l.panic;
            d_fund = fund - rf;
        }
    }
    let (mut el, mut d_el, mut cap) = (JsMap::new(), JsMap::new(), JsMap::new());
    let money = if l.kind == "bank" || l.kind == "fund" { short } else { e.indexRate.0 } + fund;
    for c in CLASSES {
        let x = fixed(expected_loss(l, c), 3);
        el.set(c, JsNum(x));
        d_el.set(c, JsNum(fixed(x - prior_el(c), 3)));
        cap.set(c, JsNum(fixed(capital_charge(l.kind, capital_per_dollar(l, cap_ratio, c), money), 3)));
    }
    DeskPx { fund: JsNum(fixed(fund, 3)), fundLong: None, fundShort: None, dFund: JsNum(fixed(d_fund, 3)), el, dEl: d_el, cap, opex: JsNum(T::get(T::LENDING_OPEX_PCT, l.kind).unwrap_or(0.0)) }
}
/// deskPricing: a desk's price, read off its books today.
pub fn desk_pricing(s: &GameState, l: &Lender) -> DeskPx { desk_pricing_of(s, &Desk::of(l)) }
/// deskPxOf: the price a desk published this month, else its books' price (a desk the town lacks, as it would open).
/// The published price is lent, not copied (a copy a call was a fifth of a deal view's time).
pub fn desk_px_of<'a>(s: &'a GameState, name: &str) -> std::borrow::Cow<'a, DeskPx> {
    use std::borrow::Cow;
    if let Some(p) = s.econ.deskPx.as_ref().and_then(|d| d.get(name)) { return Cow::Borrowed(p); }
    if let Some(l) = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == name) { return Cow::Owned(desk_pricing(s, l)); }
    let n = if T::LENDER_NAMES.contains(&name) { name } else { T::LENDER_NAMES[0] };
    Cow::Owned(desk_pricing_of(s, &Desk::opening(n)))
}

/// locRate: the line's coupon, the junior spread over the short index and never under the loan index's.
pub fn loc_rate(s: &GameState) -> f64 {
    let bank = line_lender(s);
    let px = bank.and_then(|b| s.econ.deskPx.as_ref().and_then(|d| d.get(&b.name))).cloned()
        .unwrap_or_else(|| desk_px_of(s, bank.map_or(T::HARBOR_LENDER, |b| b.name.as_str())).into_owned());
    let add = sponsor_standing(s).spread_add;
    let spr = live_spread(&px, "junior", None);
    max(bank_rate_pct(short_index_of(&s.econ), spr, add, 0.0, 0.0), bank_rate_pct(s.econ.indexRate.0, spr, add, 0.0, 0.0))
}

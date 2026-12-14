//! The desks' quotes to the player (debt.ts `quote` for a borrower with standing, a file
//! and a book at each desk): the sheet with the file's advance (`relAdvance`, `statedLtv`),
//! the record's price (`relDiscount`), the sponsor's standing, a desk full of the player's
//! paper or of one class (`concentrationRoom`), the hold size (`holdMaxOf`, cityscale.ts
//! `sizeAreaScale`), the guarantor (`guarantorCap`), and what may be written at all
//! (`productOpen`, `conditionOk`, value.ts `buildTier`).
use crate::fmath::pow;
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use super::pricing::{bank_rate_pct, short_index_of, sponsor_standing};
use super::quote::{self as qt, LossAt, Product};
use super::rivaldebt;
use super::tables as T;

/// cityscale.ts sizeAreaScale
pub fn size_area_scale(s: &GameState) -> f64 {
    if let Some(v) = T::get(T::SIZE_AREA_SCALE, s.citySize.as_deref().unwrap_or("city")) { return v; }
    let k = match s.cityLots { Some(l) if l.0 > 0.0 => (l.0 / T::STANDARD_LOTS).sqrt(), _ => 1.0 };
    max(0.35, min(24.0, k * k))
}
/// debt.ts holdMaxOf
pub fn hold_max_of(s: &GameState, p: &Product) -> Option<f64> {
    if p.max_loan == 0.0 { return None; }
    Some(round(p.max_loan * size_area_scale(s) * s.econ.cpi.map_or(1.0, |v| v.0)))
}
/// debt.ts lenderRelOf
pub fn lender_rel_of(s: &GameState, lender: &str) -> f64 { s.lenderRel.get(lender).map_or(20.0, |v| v.0) }
/// debt.ts relAdvance: a file earns up to four points of advance at its own desk
pub fn rel_advance(s: &GameState, p: &Product) -> f64 {
    if p.window || p.id == "cordage" || p.id == "mezz" { return 0.0; }
    let t = max(0.0, min(1.0, (lender_rel_of(s, p.lender) - 20.0) / 80.0));
    fixed(0.04 * pow(t, 1.35), 4)
}
/// debt.ts statedLtv for the player (the file's advance; the whole search)
pub fn stated_ltv(s: &GameState, p: &Product, klass: Option<&str>, condition: Option<&str>, at: LossAt, over: f64) -> f64 {
    let worn = if qt::on_income(p) && matches!(condition, Some("worn") | Some("obsolete")) { -T::REPAIRS_HOLDBACK } else { 0.0 };
    let rel = rel_advance(s, p);
    let model = qt::desk_advance(s, p, klass, 0.0, at, None);
    let own = model * max(1.0, over);
    fixed(max(0.20, min(p.max_ltv - 0.03, own + worn + rel)), 4)
}
/// debt.ts concentrationRoom: (the class test's cut, the single-name room)
pub fn concentration_room(s: &GameState, p: &Product, klass: Option<&str>) -> (f64, f64) {
    let Some(l) = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == p.lender) else { return (1.0, f64::INFINITY) };
    if l.book.0 <= 0.0 { return (1.0, f64::INFINITY); }
    let cap_room = max(0.0, rivaldebt::name_limit(l) - l.yours.0);
    let mut mult = 1.0;
    if let (Some(k), Some(cb), LenderKind::Bank) = (klass, l.classBook.as_ref(), l.kind) {
        if k != "land" {
            let tot = cb.0.iter().fold(0.0, |a, (_, v)| a + v.0);
            let stock_tot = s.econ.stock.0.iter().fold(0.0, |a, (_, v)| a + v.0);
            let town_share = if stock_tot > 0.0 { s.econ.stock.get(k).map_or(0.0, |v| v.0) / stock_tot } else { 0.0 };
            let kind_cap = 0.45;
            let class_cap = min(0.95, max(kind_cap, town_share * 1.25));
            let share = if tot > 0.0 { cb.get(k).map_or(0.0, |v| v.0) / tot } else { 0.0 };
            if tot > 40_000_000.0 && class_cap < 1.0 && share > class_cap {
                let over = (share - class_cap) / max(0.05, 1.0 - class_cap);
                mult = max(0.35, 1.0 - 0.8 * over);
            }
        }
    }
    (mult, cap_room)
}
/// debt.ts guarantorCap (`nw` the guarantor's net worth)
pub fn guarantor_cap(nw: Option<f64>, p: &Product) -> f64 {
    match nw { Some(nw) if recourse(p) => max(0.0, round(nw * 1.0)), _ => f64::INFINITY }
}
fn terms(p: &Product) -> &'static (&'static str, bool, &'static str, f64, f64) { T::PRODUCT_TERMS.iter().find(|r| r.0 == p.id).unwrap() }
pub fn recourse(p: &Product) -> bool { terms(p).1 }
/// debt.ts productOpen: a sponsor shut out of institutional money gets only hard money, mezz and land paper
pub fn product_open(s: &GameState, p: &Product) -> bool {
    sponsor_standing(s).institutional || p.id == "cordage" || p.id == "mezz" || !qt::on_income(p)
}
/// value.ts buildTier(spec).key
pub fn build_tier(spec: f64) -> &'static str {
    let mut best = T::BUILD_TIERS[1];
    for t in T::BUILD_TIERS { if (t.1 - spec).abs() < (best.1 - spec).abs() { best = *t; } }
    best.0
}
/// debt.ts conditionOk: the life companies write only well-kept, institutional-grade buildings
pub fn condition_ok(p: &Product, condition: Option<&str>, spec: Option<f64>) -> bool {
    if p.min_condition.is_empty() { return true; }
    if spec.is_some_and(|sp| build_tier(sp) == "value") { return false; }
    let Some(c) = condition else { return true };
    if p.min_condition == "good" { return c == "good"; }
    c == "good" || c == "standard"
}

/// debt.ts quote for the player: (principal, coupon). `guarantor` is the sponsor's net worth.
#[allow(clippy::too_many_arguments)]
pub fn quote(s: &GameState, p: &Product, price: f64, noi_yr: f64, klass: Option<&str>, stab: Option<f64>, condition: Option<&str>, guarantor: Option<f64>, appraisal: Option<f64>) -> (f64, f64) {
    let worth = max(price, appraisal.unwrap_or(0.0));
    let over = if price > 0.0 { worth / price } else { 1.0 };
    let st = sponsor_standing(s);
    let rel = rivaldebt::rel_discount_at(s, p, s.creditRec.as_ref());
    let (cmult, cap_room) = concentration_room(s, p, klass);
    let quality_add = if p.min_condition == "standard" && condition == Some("standard") { 0.25 } else { 0.0 };
    let rec = recourse(p);
    let strong_name_at = |ltv: f64| if guarantor.is_some_and(|nw| rec && nw >= 3.0 * ltv * price) { 0.10 } else { 0.0 };
    let bench = if p.floating { short_index_of(&s.econ) } else { s.econ.indexRate.0 };
    let own_yield = if qt::on_income(p) && worth > 0.0 && noi_yr > 0.0 { LossAt { yield_pct: Some(100.0 * noi_yr / worth), rate_pct: None } } else { LossAt::default() };
    let sheet = stated_ltv(s, p, klass, condition, own_yield, over);
    let price_at = |ltv: f64| bank_rate_pct(bench, qt::product_spread(s, p, Some(ltv), klass), st.spread_add, rel, quality_add - strong_name_at(ltv));
    let rate_pct = price_at(sheet);
    let by_ltv = min(cap_room, sheet * 1.0 * (1.0 - st.advance_cut) * cmult * price);
    if !qt::window_open(s, p) { return (0.0, rate_pct); }
    if !p.classes.is_empty() && !klass.is_some_and(|k| p.classes.split(',').any(|c| c == k)) { return (0.0, rate_pct); }
    let stab = if p.bridge { stab } else { None };
    let gcap = guarantor_cap(guarantor, p);
    let with_guarantor = |q: (f64, f64)| if q.0 > gcap { (round(gcap), q.1) } else { q };
    if let Some(hm) = hold_max_of(s, p) {
        if by_ltv > hm { return with_guarantor(qt::size_rest(s, p, min(by_ltv, hm), worth, noi_yr, rate_pct, stab, klass, condition)); }
    }
    if p.min_loan != 0.0 && by_ltv < qt::loan_min(s, p) { return (0.0, rate_pct); }
    if !qt::on_income(p) { return with_guarantor((max(0.0, round(by_ltv)), rate_pct)); }
    let mut sized = qt::size_rest(s, p, by_ltv, worth, noi_yr, rate_pct, stab, klass, condition);
    let mut pass = 0;
    while pass < 2 && price > 0.0 {
        pass += 1;
        let at = sized.0 / price;
        if !(at > 0.0) || at >= sheet - 0.005 { break; }
        let r = price_at(at);
        if (r - sized.1).abs() < 0.005 { break; }
        let next = qt::size_rest(s, p, by_ltv, worth, noi_yr, r, stab, klass, condition);
        let at_next = next.0 / price;
        let r_final = if at_next > at + 0.0005 { price_at(min(sheet, at_next)) } else { r };
        sized = if r_final > r + 0.0005 { qt::size_rest(s, p, min(by_ltv, next.0), worth, noi_yr, r_final, stab, klass, condition) } else { next };
    }
    with_guarantor(sized)
}

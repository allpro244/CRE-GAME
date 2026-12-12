//! market.ts: the space market and the city's economy (phase 3, item 1).
use crate::fmath::pow;
use crate::fmt::to_fixed;
use crate::jsnum::{max, min};
use crate::state::types::{Econ, GameState};
use crate::state::{JsMap, JsNum};
use super::appr::{js_num, BUILT_CLASSES};

/// market.ts `clamp`: Math.max(a, Math.min(b, v)).
pub fn clamp(v: f64, a: f64, b: f64) -> f64 { max(a, min(b, v)) }
/// A number's JavaScript truthiness.
pub fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }

/// natUnempRise12 (market.ts): how far national unemployment has risen over the last year.
pub fn nat_unemp_rise12(e: &Econ) -> f64 {
    if let Some(u) = e.nat.as_ref().and_then(|n| n.uHist.as_ref()) {
        if u.len() >= 2 { return u[u.len() - 1].0 - u[0].0; }
    }
    let h = &e.history;
    let then = if h.len() >= 12 { h[h.len() - 12].natUnemp } else { None };
    match (then, &e.nat) { (Some(t), Some(n)) => n.unemp.0 - t.0, _ => 0.0 }
}

/// payrollGrowth12 (market.ts): the town's payrolls over the last year.
pub fn payroll_growth12(e: &Econ) -> f64 {
    let h = &e.history;
    let then = if h.len() >= 12 { h[h.len() - 12].jobs } else { None };
    if let (Some(t), Some(j)) = (then, e.jobs) {
        if truthy(t.0) && truthy(j.0) { return j.0 / t.0 - 1.0; }
    }
    if let Some(c) = &e.cycHist {
        if c.len() >= 2 && c[0].0 > 0.0 { return pow(c[c.len() - 1].0 / c[0].0, 12.0 / (c.len() as f64 - 1.0)) - 1.0; }
    }
    0.01 - nat_unemp_rise12(e)
}

/// market.ts CREDIT_SHUT: the window with nobody lending.
pub const CREDIT_SHUT: f64 = 0.4;

/// stepCredit (market.ts): the credit window before there are banks.
pub fn step_credit(s: &mut GameState) {
    if s.lenders.as_ref().is_some_and(|l| !l.is_empty()) { return; }
    let e = &mut s.econ;
    let g12 = payroll_growth12(e);
    let curve = match &e.nat { Some(n) => 0.04 * ((e.indexRate.0 - n.policy.0) - 1.2), None => 0.0 };
    let panic = 0.7 * e.panic.as_ref().map_or(0.0, |p| p.force.0);
    let target = max(CREDIT_SHUT, 1.0 + 6.0 * g12 - 14.0 * max(0.0, nat_unemp_rise12(e)) + curve - panic);
    let speed = if target < e.creditIdx.0 { 0.16 } else { 0.055 };
    e.creditIdx = JsNum(e.creditIdx.0 + speed * (target - e.creditIdx.0));
}

const PKG_EASE: f64 = 0.025;

fn four_zeros() -> JsMap<JsNum> { let mut m = JsMap::new(); for k in BUILT_CLASSES { m.set(k, JsNum(0.0)); } m }

/// tickCapitulation (market.ts): how long a class's concessions have stayed at their deepest.
pub fn tick_capitulation(e: &mut Econ, k: &str) {
    let face = e.rentIdx.get(k).map_or(0.0, |v| v.0);
    let eff = e.effRentIdx.as_ref().and_then(|m| m.get(k)).map_or(face, |v| v.0);
    let pkg = if face > 0.0 { max(0.0, 1.0 - eff / face) } else { 0.0 };
    let m = e.pkgDeepM.get_or_insert_with(four_zeros);
    let deep = e.pkgDeepest.get_or_insert_with(four_zeros);
    let d0 = deep.get(k).map_or(0.0, |v| v.0);
    if pkg > 0.0 && pkg >= d0 - PKG_EASE {
        deep.set(k, JsNum(js_num(&to_fixed(max(d0, pkg), 5))));
        let m0 = m.get(k).map_or(0.0, |v| v.0);
        m.set(k, JsNum(m0 + 1.0));
    } else {
        deep.set(k, JsNum(js_num(&to_fixed(pkg, 5))));
        m.set(k, JsNum(0.0));
    }
}

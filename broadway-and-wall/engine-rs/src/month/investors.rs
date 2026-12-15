//! investors.ts: the year's pool of investor money (`investorPool`), what is left of a source (`poolLeft`), and a
//! firm's raise drawing it down (`drawRivalRaise`, local money from the town's savers: households.rs).

use crate::jsnum::{max, min, round};
use crate::state::types::{Econ, GameState, GameStateInvestorPool};
use crate::state::{JsMap, JsNum};
use super::{brokercalls, households, market};

/// investors.ts EQUITY_PER_HEAD.
const EQUITY_PER_HEAD: f64 = 1500.0;
/// investors.ts INVESTOR_TYPES: each source and its share of the year's money.
const INVESTOR_TYPES: [(&str, f64); 4] = [("local", 0.30), ("family", 0.25), ("endowment", 0.20), ("pension", 0.25)];
/// investors.ts RE_ALLOC.
pub const RE_ALLOC: f64 = 0.108;
/// investors.ts RE_PREMIUM_NORM.
const RE_PREMIUM_NORM: f64 = 0.03;

/// investors.ts cityAttractiveness.
pub fn city_attractiveness(e: &Econ) -> f64 {
    let growth = market::payroll_growth12(e);
    let nat = e.history.last().and_then(|h| h.natUnemp).map(|v| v.0);
    let gap = match (nat, e.unemployment) { (Some(n), Some(u)) => n - u.0, _ => 0.0 };
    max(0.4, min(1.6, 1.0 + 3.0 * growth + 4.0 * gap))
}

/// investors.ts rePremium.
pub fn re_premium(e: &Econ) -> f64 {
    let caps: Vec<f64> = e.capRate.0.iter().map(|(_, v)| v.0).filter(|x| x.is_finite() && *x > 0.0).collect();
    if caps.is_empty() { return RE_PREMIUM_NORM; }
    let cap = caps.iter().fold(0.0, |a, x| a + x) / caps.len() as f64 / 100.0;
    cap + e.inflExp.map_or(0.02, |v| v.0) - e.indexRate.0 / 100.0
}

/// investors.ts reAllocation.
pub fn re_allocation(e: &Econ) -> f64 { RE_ALLOC * max(0.0, min(2.0, re_premium(e) / RE_PREMIUM_NORM)) }

/// investors.ts investorPool: the year's pool, opened (or reopened at the turn of the year) on first touch.
pub fn investor_pool(s: &mut GameState) -> &mut GameStateInvestorPool {
    let yr = (s.month.0 / 12.0).floor();
    if s.investorPool.as_ref().is_none_or(|p| p.yr.0 != yr) {
        let e = &s.econ;
        let tilt = re_allocation(e) / RE_ALLOC;
        let attract = city_attractiveness(e);
        let total = max(0.0, e.population.map_or(0.0, |v| v.0) * EQUITY_PER_HEAD * brokercalls::dollar_level(e) * attract) * tilt;
        let mut cap = JsMap::new();
        for (id, share) in INVESTOR_TYPES { cap.set(id, JsNum(round(total * share))); }
        if let Some((dollars, _)) = households::investable_surplus(s) {
            cap.set("local", JsNum(round(dollars * re_allocation(&s.econ))));
        }
        s.investorPool = Some(GameStateInvestorPool { yr: JsNum(yr), cap, used: JsMap::new(), rivals: JsNum(0.0), attract: JsNum(attract), jv: None, held: None, stock: None });
    }
    s.investorPool.as_mut().unwrap()
}

/// investors.ts poolLeft: what is left this year of one source's money.
pub fn pool_left(s: &mut GameState, id: &str) -> f64 {
    let p = investor_pool(s);
    max(0.0, p.cap.get(id).map_or(0.0, |v| v.0) - p.used.get(id).map_or(0.0, |v| v.0))
}

/// investors.ts drawRivalRaise: a raise in the city draws the pool down, source by source in order. Returns the
/// dollars by source and the local households (weighted) that put money in.
pub fn draw_rival_raise(s: &mut GameState, equity: f64, ids: &[&str]) -> (Vec<(String, f64)>, f64) {
    investor_pool(s);
    let mut rest = max(0.0, equity);
    let (mut out, mut savers) = (Vec::new(), 0.0);
    for id in ids {
        let p = s.investorPool.as_mut().unwrap();
        let used = p.used.get(id).map_or(0.0, |v| v.0);
        let take = min(rest, max(0.0, p.cap.get(id).map_or(0.0, |v| v.0) - used));
        p.used.set(id, JsNum(used + take));
        out.push((id.to_string(), take));
        if *id == "local" && take > 0.0 { savers = commit_local(s, take); }
        rest -= take;
    }
    let p = s.investorPool.as_mut().unwrap();
    p.rivals = JsNum(p.rivals.0 + max(0.0, equity));
    (out, savers)
}

/// investors.ts commitLocal: local money committed to a fund leaves the savers' accounts.
pub fn commit_local(s: &mut GameState, amount: f64) -> f64 {
    if !(amount > 0.0) || s.households.is_none() { return 0.0; }
    let alloc = re_allocation(&s.econ);
    households::commit_savings(s, amount, alloc).1
}

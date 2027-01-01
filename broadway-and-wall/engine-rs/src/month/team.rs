//! A firm's mind kept current and its deal team sized (firmMind.ts
//! ensureMinds, refreshHorizon; rivals.ts ensureTeams, teamOf): the
//! equity it has to place a year, the size of a deal it does, what it sells,
//! and from those the closes it plans, the professionals, the deal slots, the
//! looks and the asset managers that takes. Sized at founding and each January.
use crate::jsnum::{max, min};
use crate::state::types::{GameState, Rival};
use serde_json::Value;
use super::{bidder, mind};
use super::tables as T;

fn num(v: &Value, k: &str) -> f64 { v.get(k).and_then(|x| x.as_f64()).unwrap_or(f64::NAN) }
fn kind(v: &Value) -> &str { v.get("kind").and_then(|x| x.as_str()).unwrap_or("") }
fn capital_of(r: &Rival) -> String {
    match &r.mind { Some(m) => serde_json::to_value(m.capital).unwrap().as_str().unwrap().to_string(), None => mind::source_of(r) }
}

/// ensureMinds: a mind for every firm; a closed-end fund's horizon kept on its vintage.
pub fn ensure_minds(s: &mut GameState) {
    for i in 0..s.rivals.len() {
        if s.rivals[i].mind.is_none() { let m = mind::found_mind(s, &s.rivals[i]); s.rivals[i].mind = Some(m); continue; }
        let o = s.rivals[i].mind.as_ref().unwrap().horizon.clone();
        if kind(&o) != "closed_end" { continue; }
        let cap = capital_of(&s.rivals[i]);
        let h = mind::horizon_of(s, &s.rivals[i], &cap);
        // JavaScript's !==: a NaN month differs from everything
        let ne = |k: &str| { let (a, b) = (num(&h, k), num(&o, k)); !(a == b) };
        if kind(&h) != kind(&o) || (kind(&h) == "closed_end" && (ne("vintageM") || ne("investEndM") || ne("endM"))) {
            s.rivals[i].mind.as_mut().unwrap().horizon = h;
        }
    }
}

fn median(a: &mut [f64]) -> f64 {
    super::appr::js_sort_numbers(a);
    if a.is_empty() { 0.0 } else { (a[(a.len() - 1) >> 1] + a[a.len() >> 1]) / 2.0 }
}
/// deedEndM: the month this deed's fund reaches the end of its term.
pub fn deed_end_m(s: &GameState, r: &Rival, bbl: &str) -> Option<f64> {
    let life = T::get(T::CAPITAL_LIFE, &capital_of(r)).unwrap();
    if life.is_empty() { return None; }
    let v = r.deedFundM.as_ref().and_then(|d| d.get(bbl)).map_or_else(|| bidder::fund_vintage_m(s, r), |x| x.0);
    Some(v + crate::jsnum::round(12.0 * life[1]))
}
/// The market's sales in the last two years, as recorded.
fn recent(s: &GameState) -> impl Iterator<Item = &crate::state::types::Comp2> { let since = s.month.0 - 24.0; s.comps.as_deref().unwrap_or(&[]).iter().filter(move |c| c.m.0 >= since && c.price.0 > 0.0) }
fn in_box(s: &GameState, m: &crate::state::types::FirmMind) -> Vec<f64> {
    let land_ok = m.r#box.land != crate::state::types::BoxLand::Never;
    let classes = match &m.r#box.classes { crate::state::Nullable::Val(v) => Some(v.iter().map(|c| c.as_str()).collect::<Vec<_>>()), _ => None };
    let own: Vec<f64> = recent(s).filter(|c| if c.cls == "land" { land_ok } else { classes.as_ref().is_none_or(|cl| cl.contains(&c.cls.as_str())) }).map(|c| c.price.0).collect();
    if own.is_empty() { recent(s).map(|c| c.price.0).collect() } else { own }
}
/// THE PURCHASE A FIRM PLANS ON. It was the firm's own median purchase of the last two years, so one that had bought small
/// buildings planned on more of them, hired for the many it would take to place its money, and bought them: the largest firms
/// planned on the smallest deals. A firm plans on what is sold in its market that its money could buy (`most`): half of those
/// dollars are in sales this size or larger. More money reaches larger sales, and takes no more people to place.
fn deal_price(s: &GameState, m: &crate::state::types::FirmMind, most: f64) -> f64 { half_the_dollars(in_box(s, m), most) }
/// Of the sizes no larger than `most` (the smallest, where all are), the one half of their dollars are in this size or larger.
pub(super) fn half_the_dollars(mut pool: Vec<f64>, most: f64) -> f64 {
    super::appr::js_sort_numbers(&mut pool);
    let n = pool.iter().filter(|p| **p <= most).count().max(1).min(pool.len());
    pool.truncate(n);
    let half = pool.iter().sum::<f64>() / 2.0;
    let mut upto = 0.0;
    pool.into_iter().find(|p| { upto += p; upto >= half }).unwrap_or(0.0)
}
/// The purchase the firms a town opens with are staffed for (what a town opens at is on hold).
fn opening_deal(s: &GameState, r: &Rival, m: &crate::state::types::FirmMind, aum: f64, n: f64) -> f64 {
    let own = median(&mut recent(s).filter(|c| c.buyer == r.name).map(|c| c.price.0).collect::<Vec<_>>());
    if own > 0.0 { return own; }
    if n > 0.0 && aum > 0.0 { return aum / n; }
    median(&mut in_box(s, m))
}
/// teamOf: the team the firm's plan takes.
pub struct Team { pub hold_y: f64, pub equity_yr: f64, pub deal: f64, pub deal_equity: f64, pub sells_yr: f64, pub planned: f64, pub acq: f64, pub n: f64, pub slots: f64, pub l: f64, pub am: f64 }
pub fn team_of(s: &GameState, r: &Rival) -> Team {
    let m = mind::mind_of(s, r);
    let hold_y = mind::keeps_yr(&m);
    let aum = r.aum.map_or(0.0, |v| v.0);
    let n = r.bbls.len() as f64;
    let h = &m.horizon;
    let closed = kind(h) == "closed_end";
    let invest_end = bidder::period_end_m(s, r);
    let callable = match r.uncalled { Some(u) if u.0 > 0.0 && bidder::period_open(s, r) => u.0, _ => 0.0 };
    let fund_size = r.fundSize.map_or(f64::NAN, |v| v.0);
    let equity_yr = if !closed { max(0.0, aum - r.debt.0) / hold_y + callable }
        else if let (Some(end), true) = (invest_end, fund_size != 0.0 && !fund_size.is_nan()) { max(0.0, fund_size - r.fundDeployed.map_or(0.0, |v| v.0)) / max(1.0, (end - s.month.0) / 12.0) }
        else { 0.0 };
    let keep = 1.0 - m.ltvTarget.0;
    // (nor larger than its agreement lets one deal be: a fund held to a tenth of itself a deal makes more of them)
    let most = min(max(equity_yr, r.cash.0 + callable) / keep, super::fundlimits::firm_deal_price(s, r, keep));
    let deal = if super::room::played(s) { min(deal_price(s, &m, most), most) } else { opening_deal(s, r, &m, aum, n) };
    let deal_equity = if deal > 0.0 { deal * keep } else { equity_yr / T::CLOSES_PER_PRO };
    let mut sells_yr = n / hold_y;
    if closed {
        sells_yr = 0.0;
        let end_m = num(h, "endM");
        for b in &r.bbls { sells_yr += 1.0 / max(1.0, (deed_end_m(s, r, b).unwrap_or(end_m) - s.month.0) / 12.0); }
    }
    let planned = (if deal_equity > 0.0 { equity_yr / deal_equity } else { 0.0 }) + sells_yr;
    let acq = max(1.0, (planned / T::CLOSES_PER_PRO).ceil());
    let nn = acq * T::CLOSES_PER_PRO;
    Team { hold_y, equity_yr, deal, deal_equity, sells_yr, planned, acq, n: nn,
        slots: (nn * T::DEAL_WORK_M / 12.0).ceil(), l: (nn * T::LOOKS_PER_CLOSE / 12.0).ceil(), am: (n / T::ASSETS_PER_AM).ceil() }
}
/// ensureTeams: a team for every living firm that is not a builder's office, resized each January.
pub fn ensure_teams(s: &mut GameState) {
    let jan = s.month.0 % 12.0 == 0.0;
    for i in 0..s.rivals.len() {
        let r = &s.rivals[i];
        if r.failedM.is_some() || r.builderProf.is_some() { continue; }
        if r.team.as_ref().is_some_and(|t| !(jan && t.sizedM.0 != s.month.0)) { continue; }
        let t = team_of(s, r);
        s.rivals[i].team = Some(super::position::staff_from(s, &t));
    }
}

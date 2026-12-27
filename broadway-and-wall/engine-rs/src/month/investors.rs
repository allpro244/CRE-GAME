//! THE TOWN'S EQUITY AND A FIRM'S DEAL INVESTORS (RUST_PORT_PLAN.md phase 3,
//! item 6): investors.ts `cityAttractiveness`, `rePremium`, `reAllocation`,
//! `investorPool`, `poolLeft`, `openSources`, `commitDealPartners`,
//! `pitchAppeal`; reputation.ts `rivalScaleMult`; rivals.ts `dealPartners`,
//! `formJv`, `firmNetworkCap`, `firmFfLeft`.
//!
//! The savers (households.ts `investableSurplus` / `commitSavings`, through
//! investors.ts SAVERS) are another session's (households.rs). A year's pool
//! struck on a town with a register, and a local commitment to a deal, stop
//! with a named panic until they are exposed.

use crate::fmath::pow;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::{market, room};

const EQUITY_PER_HEAD: f64 = 1500.0;
pub const RE_ALLOC: f64 = 0.108;
const RE_PREMIUM_NORM: f64 = 0.03;
/// INVESTOR_TYPES: (id, share, band)
pub const INVESTOR_TYPES: [(&str, f64, &str); 4] = [("local", 0.30, "Emerging"), ("family", 0.25, "Proven"), ("endowment", 0.20, "Institutional"), ("pension", 0.25, "Blue-chip")];
const BANDS: [&str; 7] = ["Toxic", "Questioned", "Unknown", "Emerging", "Proven", "Institutional", "Blue-chip"];
pub fn band_idx(b: &str) -> i32 { BANDS.iter().position(|x| *x == b).map_or(-1, |i| i as i32) }

fn dollar_level(e: &Econ) -> f64 { e.priceLevel.map_or(1.0, |v| v.0) * e.cpi.map_or(1.0, |v| v.0) }
/// investors.ts cityAttractiveness: payroll growth and the labour market against the nation's, 0.4..1.6.
pub fn city_attractiveness(e: &Econ) -> f64 {
    let growth = market::payroll_growth12(e);
    let nat = e.history.last().and_then(|x| x.natUnemp.map(|v| v.0));
    let gap = match (nat, e.unemployment) { (Some(n), Some(u)) => n - u.0, _ => 0.0 };
    max(0.4, min(1.6, 1.0 + 3.0 * growth + 4.0 * gap))
}
pub fn re_premium(e: &Econ) -> f64 {
    let caps: Vec<f64> = e.capRate.0.iter().map(|(_, v)| v.0).filter(|x| x.is_finite() && *x > 0.0).collect();
    if caps.is_empty() { return RE_PREMIUM_NORM; }
    let cap = caps.iter().fold(0.0, |a, x| a + x) / caps.len() as f64 / 100.0;
    cap + e.inflExp.map_or(0.02, |v| v.0) - e.indexRate.0 / 100.0
}
pub fn re_allocation(e: &Econ) -> f64 { RE_ALLOC * max(0.0, min(2.0, re_premium(e) / RE_PREMIUM_NORM)) }

/// investors.ts investorPool: the year's equity by kind of investor, struck once a year.
pub fn investor_pool(s: &mut GameState) -> &mut GameStateInvestorPool {
    let yr = (s.month.0 / 12.0).floor();
    if s.investorPool.as_ref().is_none_or(|p| p.yr.0 != yr) {
        let tilt = re_allocation(&s.econ) / RE_ALLOC;
        let total = max(0.0, s.econ.population.map_or(0.0, |v| v.0) * EQUITY_PER_HEAD * dollar_level(&s.econ) * city_attractiveness(&s.econ)) * tilt;
        let mut cap = JsMap::new();
        for (id, share, _) in INVESTOR_TYPES { cap.set(id, JsNum(round(total * share))); }
        // the town's savers over their goals, at this year's allocation (households.ts investableSurplus)
        if let Some((dollars, _)) = super::households::investable_surplus(s) { cap.set("local", JsNum(round(dollars * re_allocation(&s.econ)))); }
        s.investorPool = Some(GameStateInvestorPool { yr: JsNum(yr), cap, used: JsMap::new(), rivals: JsNum(0.0), attract: JsNum(city_attractiveness(&s.econ)), jv: None, held: None, stock: None });
    }
    s.investorPool.as_mut().unwrap()
}
/// investors.ts commitLocal: local money committed to a fund leaves the savers' accounts; returns the households
/// (weighted) that put money in.
pub fn commit_local(s: &mut GameState, amount: f64) -> f64 {
    if !(amount > 0.0) || s.households.is_none() { return 0.0; }
    let alloc = re_allocation(&s.econ);
    super::households::commit_savings(s, amount, alloc).1
}
/// investors.ts drawRivalRaise: a rival's raise drawn from the year's pool, source by source in order; local money
/// leaves the savers' accounts. Returns the dollars by source and the savers (weighted) that put money in.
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
/// investors.ts poolLeft (reads the pool as it stands; investorPool strikes it first in TypeScript).
pub fn pool_left(p: &GameStateInvestorPool, id: &str) -> f64 { max(0.0, p.cap.get(id).map_or(0.0, |v| v.0) - p.used.get(id).map_or(0.0, |v| v.0)) }

/// reputation.ts scaleAt
pub(crate) fn scale_at(size_rank: Option<f64>, of: f64) -> f64 {
    let Some(rank) = size_rank.filter(|x| *x != 0.0 && !x.is_nan()) else { return 1.0 };
    if !(of > 1.0) { return 1.0; }
    let pct = (of - rank) / (of - 1.0);
    1.0 + pow(max(0.0, (pct - 0.5) / 0.5), 2.0)
}
/// reputation.ts rivalScaleMult
pub fn rival_scale_mult(s: &GameState, r: &Rival) -> f64 {
    let rep = s.reputation.as_ref();
    scale_at(rep.and_then(|x| x.streetSize.as_ref()).and_then(|m| m.get(&r.id)).map(|v| v.0), rep.map_or(0.0, |x| x.of.0))
}
/// investors.ts openSources: the investors a sponsor in this band can call, and what each has left.
pub fn open_sources(s: &mut GameState, band: &str, ff_left: f64, reach: f64) -> Vec<(&'static str, f64)> {
    let mut out = Vec::new();
    if band_idx(band) >= band_idx("Questioned") { out.push(("ff", max(0.0, ff_left))); }
    // the pool is struck (investorPool) only when a type of investor is open to this band, as poolLeft reads it
    for (id, _, b) in INVESTOR_TYPES { if band_idx(band) >= band_idx(b) { let left = pool_left(investor_pool(s), id); out.push((id, left * reach)); } }
    out
}
/// investors.ts pitchAppeal: how a pitched return reads against the pref, by the sponsor's band, 0..1.25.
pub fn pitch_appeal(pitch: f64, pref: f64, band: &str) -> f64 {
    let read = pitch * if band_idx(band) < band_idx("Proven") { 0.8 } else { 1.0 };
    if !(pref > 0.0) { return 1.0; }
    max(0.0, min(1.25, read / pref))
}
/// investors.ts commitDealPartners: the deal's investors signed source by source; the town's pool drawn.
pub fn commit_deal_partners(s: &mut GameState, sources: &[(&'static str, f64)], amount: f64) -> Vec<(&'static str, f64)> {
    let mut out: Vec<(&'static str, f64)> = Vec::new();
    let mut rest = max(0.0, round(amount));
    for (id, left) in sources {
        if rest <= 0.0 { break; }
        let take = min(rest, left.floor());
        if take > 0.0 { out.push((id, take)); rest -= take; }
    }
    let mut town = 0.0;
    for (id, _, _) in INVESTOR_TYPES {
        let v = out.iter().find(|x| x.0 == id).map_or(0.0, |x| x.1);
        if !(v > 0.0) { continue; }
        let p = investor_pool(s);
        let here = min(v, pool_left(p, id));
        let used = p.used.get(id).map_or(0.0, |x| x.0);
        p.used.set(id, JsNum(used + here));
        town += here;
        if id == "local" { commit_local(s, here); }
    }
    let p = investor_pool(s);
    p.rivals = JsNum(p.rivals.0 + town);
    p.jv = Some(JsNum(p.jv.map_or(0.0, |v| v.0) + town));
    out
}

/// rivals.ts firmNetworkCap
pub fn firm_network_cap(r: &Rival) -> f64 {
    if let Some(n) = &r.ffNet { return n.cap.0; }
    round(max(0.0, match r.eqHist.as_ref().filter(|h| !h.is_empty()) { Some(h) => h[0].1 .0, None => r.aum.map_or(0.0, |v| v.0) - r.debt.0 + r.cash.0 }))
}
/// rivals.ts firmFfLeft: what the firm's own network has not already signed for in its live deals.
pub fn firm_ff_left(r: &Rival) -> f64 {
    let mut used = 0.0;
    for (_, jv) in r.jvs.as_ref().map_or(&[][..], |j| &j.0[..]) { used += jv.src.as_ref().and_then(|x| x.get("ff")).map_or(0.0, |v| v.0); }
    max(0.0, firm_network_cap(r) - used - in_funds(r))
}
/// What the network has in the firm's funds and has not had back: its part of what the firm has paid its investors since.
fn in_funds(r: &Rival) -> f64 {
    r.ffNet.as_ref().and_then(|n| n.fund).map_or(0.0, |(amt, part, then)| max(0.0, amt.0 - part.0 * max(0.0, r.distributed.map_or(0.0, |v| v.0) - then.0)))
}
/// THE PEOPLE WHO KNOW THE FOUNDERS PUT MONEY IN A FIRM'S NEXT FUND, as yours do in your first (fundraise.rs player_sources):
/// they ask for no record, only that it is not a bad one. A competitor could ask only the investors its record opened, and a
/// new firm's opens none, so every syndicator founded in play bought one building and never raised again.
pub fn firm_fund_network(s: &GameState, r: &Rival) -> f64 {
    // (a pension account or a pooled fund has clients and institutions behind it, not a circle of its own)
    if !room::played(s) || !room::raises_by_deal(r) || band_idx(room::rival_band(s, r)) < band_idx("Questioned") { return 0.0; }
    firm_ff_left(r).floor()
}
/// `ff` of a raise of `equity` signed by the firm's network.
pub fn commit_network(r: &mut Rival, ff: f64, equity: f64) {
    if !(ff > 0.0) { return; }
    let (cap, was) = (firm_network_cap(r), in_funds(r));
    r.ffNet = Some(RivalFfNet { cap: JsNum(cap), fund: Some((JsNum(round(was + ff)), JsNum(round(1e4 * ff / max(1.0, equity)) / 1e4), JsNum(r.distributed.map_or(0.0, |v| v.0)))) });
}

/// propmarket.ts JvDeal: the sponsor's share, its own share before partners, the partners' equity, the pitch, the sources, short.
#[derive(Clone, Debug)]
pub struct JvDeal { pub g: f64, pub g0: f64, pub lp: f64, pub pitch: f64, pub sources: Vec<(&'static str, f64)>, pub short: bool }
/// rivals.ts dealPartners: the partners a firm can sign on a deal of `equity`, at its pitch.
pub fn deal_partners(s: &mut GameState, i: usize, equity: f64, pitch: f64) -> JvDeal {
    let g0 = room::sponsor_share_of(s, &s.rivals[i]);
    let none = JvDeal { g: 1.0, g0, lp: 0.0, pitch, sources: Vec::new(), short: false };
    if g0 >= 1.0 || !(equity > 0.0) { return none; }
    let band = room::rival_band(s, &s.rivals[i]);
    if !(pitch_appeal(pitch, super::tables::FUND_PREF, band) > 0.0) { return none; }
    let (ff, reach) = (firm_ff_left(&s.rivals[i]), rival_scale_mult(s, &s.rivals[i]));
    let sources = open_sources(s, band, ff, reach);
    let mut room_ = 0.0;
    for x in &sources { room_ += x.1.floor(); }
    let want = round(equity * (1.0 - g0));
    let lp = max(0.0, min(want, room_));
    if !(lp > 0.0) { return JvDeal { short: true, ..none }; }
    JvDeal { g: if lp == want { g0 } else { 1.0 - lp / equity }, g0, lp, pitch, sources, short: lp < want }
}
/// rivals.ts formJv: the deal's partnership signed on the deed (or its commitment added to an open one).
pub fn form_jv(s: &mut GameState, i: usize, bbl: &str, in_kind: f64, deal: &JvDeal) {
    let open = s.rivals[i].jvs.as_ref().and_then(|j| j.get(bbl)).cloned();
    if !(deal.lp > 0.0) || open.as_ref().is_some_and(|o| o.committed.is_none()) { return; }
    if s.rivals[i].ffNet.is_none() { let c = firm_network_cap(&s.rivals[i]); s.rivals[i].ffNet = Some(RivalFfNet { cap: JsNum(c), fund: None }); }
    let src = commit_deal_partners(s, &deal.sources, deal.lp);
    let month = s.month;
    let r = &mut s.rivals[i];
    let jvs = r.jvs.get_or_insert_with(JsMap::new);
    if let Some(o) = jvs.get_mut(bbl) {
        o.committed = Some(JsNum(o.committed.map_or(0.0, |v| v.0) + deal.lp));
        for (k, v) in src {
            if v == 0.0 { continue; }
            let m = o.src.get_or_insert_with(JsMap::new);
            let was = m.get(k).map_or(0.0, |x| x.0);
            m.set(k, JsNum(was + v));
        }
        return;
    }
    let mut sm = JsMap::new();
    for (k, v) in src { sm.set(k, JsNum(v)); }
    jvs.set(bbl, RivalJvsEntry { lp: JsNum(0.0), gp: JsNum(max(0.0, round(in_kind))), m: month, mw: None, pitch: Some(JsNum(deal.pitch)), g: Some(JsNum(deal.g)), committed: Some(JsNum(deal.lp)), src: Some(sm), paid: None, letting: None });
}

// What a trade writes on the market's tapes (propmarket.ts): a building's
// sale is a print on its class's cap tape (printTrade, impliedCap, pushPrint),
// seen by the appraisers' index as it arrives (capSee, apprSee, gridAdd,
// closeYear); a lot's sale is a print on the land index's tape
// (printLandTrade, impliedLandLevel, pushLandPrint). Every sale in the month
// writes here: a firm's purchase (comps.ts recordComp), the street's sales,
// the surveys. The reads of the tapes are capread.rs and propmarket.rs.

use crate::fmath::log;
use crate::fmt::to_fixed;
use crate::jsnum::{fixed, max};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::market::clamp;
use super::tables as T;
use super::value::LandPx;
use super::why::{why, Ev};
use super::{capread, dealview, holding, propmarket, rent, value};

fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
fn built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 }
/// value.ts demandLinear (100 x demandIdx; read back over 100, which is not always demandIdx to the last bit)
fn demand_linear(d: f64) -> f64 { 100.0 * rent::demand_idx(d) }
fn yr_of(m: f64) -> f64 { (m / 12.0).floor() }
fn nums(a: &[JsNum]) -> Vec<f64> { a.iter().map(|v| v.0).collect() }

// ---------------------------------------------------------------- the appraisers' index

/// propmarket.ts apprSee: one print seen by the index (a Huber-limited Kalman step on its level).
pub fn appr_see(ix: &mut ApprIndex, y: f64, w: f64, s2: f64) {
    if !y.is_finite() || !(w > 0.0) { return; }
    if !s2.is_finite() { return; }
    let big_s = ix.P.0 + s2 / w;
    let lim = T::HUBER_K * big_s.sqrt();
    let v = clamp(y - ix.x.0, -lim, lim);
    let g = ix.P.0 / big_s;
    ix.x = JsNum(ix.x.0 + g * v);
    ix.P = JsNum(ix.P.0 * (1.0 - g));
}

/// propmarket.ts closeYear: the open year's sums folded into the within-year sums.
fn close_year(ix: &mut ApprIndex) {
    let Some(c) = ix.cur.take() else { return };
    if !(c.W.0 > 0.0) { return; }
    let n = c.sz.len();
    let (sz, szz, szy) = (nums(&c.sz), nums(&c.szz), nums(&c.szy));
    for i in 0..n {
        for j in 0..n { let k = i * n + j; ix.Szz[k] = JsNum(ix.Szz[k].0 + (szz[k] - sz[i] * sz[j] / c.W.0)); }
        ix.Szy[i] = JsNum(ix.Szy[i].0 + (szy[i] - sz[i] * c.sy.0 / c.W.0));
    }
    ix.Syy = JsNum(ix.Syy.0 + (c.syy.0 - c.sy.0 * c.sy.0 / c.W.0));
    ix.W = JsNum(ix.W.0 + c.W.0);
    ix.nYr = JsNum(ix.nYr.0 + 1.0);
    ix.yrs.push(ApprIndexYrsItem { yr: c.yr, W: c.W, sz: c.sz.clone(), sy: c.sy });
    if ix.yrs.len() as f64 > T::YRS_KEPT { ix.yrs.remove(0); }
}

/// propmarket.ts gridAdd: a print's columns added to its year's sums (a new year closes the last).
pub fn grid_add(ix: &mut ApprIndex, yr: f64, z: &[f64], y: f64, w: f64) {
    if !(w > 0.0) || !y.is_finite() || z.iter().any(|v| !v.is_finite()) { return; }
    if ix.cur.as_ref().is_some_and(|c| c.yr.0 != yr) { close_year(ix); }
    let n = z.len();
    let c = ix.cur.get_or_insert_with(|| ApprIndexCur {
        yr: JsNum(yr), W: JsNum(0.0), sz: vec![JsNum(0.0); n], sy: JsNum(0.0), szz: vec![JsNum(0.0); n * n], szy: vec![JsNum(0.0); n], syy: JsNum(0.0),
    });
    c.W = JsNum(c.W.0 + w); c.sy = JsNum(c.sy.0 + w * y); c.syy = JsNum(c.syy.0 + w * y * y);
    for i in 0..n {
        c.sz[i] = JsNum(c.sz[i].0 + w * z[i]); c.szy[i] = JsNum(c.szy[i].0 + w * z[i] * y);
        for j in 0..n { c.szz[i * n + j] = JsNum(c.szz[i * n + j].0 + w * z[i] * z[j]); }
    }
}

// ---------------------------------------------------------------- the cap tape

/// propmarket.ts capSee: a print reaches the appraisers, net of its location risk, restated through the grid.
fn cap_see(s: &mut GameState, p: &CapPrint) {
    // the tape is read where it stands (it is thousands of prints), and the index's own numbers are read before the first write to it
    let ix = capread::cap_index(&mut s.econ, s.capTape.as_deref().unwrap_or(&[]), p.k.as_str());
    let z = capread::z_cap(p);
    let y = log(capread::net_cap(p));
    let beta = capread::grid_beta(ix);
    let s2 = capread::grid_s2(ix, &beta);
    appr_see(ix, y - capread::dot(&beta, &z), p.w.0, s2);
    grid_add(ix, yr_of(p.m.0), &z, y, p.w.0);
}

/// propmarket.ts pushPrint: a print on the cap tape, seen, and the tape kept to its window.
pub fn push_print(s: &mut GameState, p: CapPrint) {
    s.capTape.get_or_insert_with(Vec::new).push(p.clone());
    cap_see(s, &p);
    let cut = s.month.0 - T::TAPE_MONTHS;
    let t = s.capTape.as_mut().unwrap();
    let mut i = 0;
    while i < t.len() && (t[i].m.0 < cut || (t.len() - i) as f64 > T::TAPE_MAX) { i += 1; }
    if i > 0 { t.drain(0..i); }
}

/// propmarket.ts deedIdx: a building's condition index as the street reads it.
pub fn deed_idx(s: &GameState, rec: &ParcelRecord, cond: &str) -> f64 {
    if owner_of(s, &rec.bbl).is_some() { rent::initial_cond_idx(rec, s.month.0, Some(cond)) } else { holding::cond_idx_for_grade(s, rec, Some(cond)) }
}

/// propmarket.ts features: location, condition and spec, each 0..1.
pub fn features(s: &GameState, rec: &ParcelRecord, cond: &str, cond_idx: Option<f64>) -> (JsNum, JsNum, JsNum) {
    (
        JsNum(clamp(demand_linear(rec.demandScore.0) / 100.0, 0.0, 1.0)),
        JsNum(clamp(cond_idx.unwrap_or_else(|| deed_idx(s, rec, cond)), 0.0, 1.0)),
        JsNum(clamp(rec.buildSpec.map_or(0.5, |v| v.0), 0.0, 1.0)),
    )
}

/// value.ts rawMarketAppraisal on a deed that is not the player's (what the comps and the building's income say).
pub fn raw_market_appraisal(s: &GameState, lp: &LandPx, rec: &ParcelRecord, bbl: &str, grade: &'static str) -> f64 {
    raw_market_appraisal_as(s, lp, rec, bbl, Some(grade))
}
/// rawMarketAppraisal with the grade the caller has, if any (none: the offering's, else the street's first read).
pub fn raw_market_appraisal_as(s: &GameState, lp: &LandPx, rec: &ParcelRecord, bbl: &str, grade: Option<&'static str>) -> f64 {
    if s.holdings.get(bbl).is_some() { panic!("not ported: value.ts ownedValueParts (a raw appraisal of the player's deed)"); }
    let d = if built(rec) { holding::disclosure_for(s, bbl) } else { None };
    let cond = d.as_ref().and_then(|d| d.cond).or(grade).unwrap_or_else(|| holding::initial_condition(rec));
    let idx = d.as_ref().and_then(|d| d.cond_idx).unwrap_or_else(|| holding::cond_idx_for_grade(s, rec, d.as_ref().and_then(|d| d.cond).or(grade)));
    match &d {
        None => value::asset_value(lp, rec, &s.econ, cond, Some(idx)),
        Some(d) => {
            let mut v = holding::as_if_owned(s, bbl, 0.0, d, rec);
            v.cost_basis = 0.0;
            v.assessed = Some(value::freehold_value(lp, rec, &s.econ, cond, Some(idx)));
            super::appraise::holding_value(lp, rec, &s.econ, &v, Some(s.month.0))
        }
    }
}

/// value.ts marketAppraisal on a deed that is not the player's: the raw appraisal checked against what buyers pay.
pub fn market_appraisal_as(s: &GameState, lp: &LandPx, rec: &ParcelRecord, bbl: &str, grade: Option<&'static str>) -> f64 {
    raw_market_appraisal_as(s, lp, rec, bbl, grade) * super::mark::market_adj(s, rec)
}

/// propmarket.ts impliedCap: the going-in cap a price implies on the appraisers' own read of the building.
/// `own_mv`: the player's own mark where the deed is theirs (rawMarketAppraisal's ownedValueParts).
#[allow(clippy::too_many_arguments)]
pub fn implied_cap(s: &GameState, lp: &LandPx, rec: &ParcelRecord, bbl: &str, price: f64, cond: &'static str, cond_idx: Option<f64>, own_mv: Option<f64>) -> Option<f64> {
    if !(price > 0.0) || !built(rec) { return None; }
    cap_reader(s, lp, rec, bbl, cond, cond_idx, own_mv)?.at(price)
}
/// The appraisers' read of a building, on which a price implies a cap: the same whatever the price.
#[derive(Clone, Copy)]
pub(super) struct CapReader { cap: f64, tau: f64, mv: f64, ground: f64 }
impl CapReader {
    pub(super) fn at(&self, price: f64) -> Option<f64> {
        if !(price > 0.0) { return None; }
        let c = ((self.cap + self.tau) * self.mv / (price + self.ground) - self.tau) * 100.0;
        if c > 0.5 && c < 40.0 { Some(fixed(c, 3)) } else { None }
    }
}
/// implied_cap's read of the building (None: its price says nothing of a cap).
pub(super) fn cap_reader(s: &GameState, lp: &LandPx, rec: &ParcelRecord, bbl: &str, cond: &'static str, cond_idx: Option<f64>, own_mv: Option<f64>) -> Option<CapReader> {
    if !built(rec) { return None; }
    let e = &s.econ;
    let idx = cond_idx.or_else(|| s.holdings.get(bbl).and_then(|h| h.condIdx).map(|v| v.0)).unwrap_or_else(|| deed_idx(s, rec, cond));
    let income = value::income_value_as_is(lp, rec, e, cond, Some(idx));
    if !(income > lp.value(rec) * 1.02) { return None; }
    let mv = own_mv.unwrap_or_else(|| raw_market_appraisal(s, lp, rec, bbl, cond));
    if !(mv > 0.0) { return None; }
    let tau = value::tax_rate(e) * value::tax_borne_share(rec);
    let cap = value::cap_rate_for(rec, e, cond, Some(idx)) / 100.0;
    // (on leased land, the cap the price implies on the whole property)
    let ground = super::appraise::ground_on(s, rec).pv;
    Some(CapReader { cap, tau, mv: mv + ground, ground })
}

/// value.ts noteApprCheck: what a buyer paid against the appraisal, kept a year by class.
pub fn note_appr_check(s: &mut GameState, rec: &ParcelRecord, paid: f64, raw: f64) {
    if !built(rec) || !(paid > 0.0) || !(raw > 0.0) { return; }
    let month = s.month.0;
    let all = s.apprCheck.get_or_insert_with(JsMap::new);
    let k = rec.class.as_str();
    if all.get(k).is_none() { all.set(k, Vec::new()); }
    let list = all.get_mut(k).unwrap();
    list.push(GameStateApprCheckEntryItem { m: JsNum(month), r: JsNum(fixed(paid / raw, 4)) });
    while !list.is_empty() && list[0].m.0 <= month - 12.0 { list.remove(0); }
}

/// plans.ts INCOME_PLANS: the plans a price is a cap print for.
pub fn income_plan(plan: &str) -> bool { matches!(plan, "hold" | "lease_up_hold" | "lease_up_sell") }

/// propmarket.ts printTrade: a building's sale on its class's cap tape (an income plan's, where the buyer says).
#[allow(clippy::too_many_arguments)]
pub fn print_trade(s: &mut GameState, lp: &LandPx, rec: &ParcelRecord, price: f64, buyer: &str, seller: &str, cond: &'static str,
    distress: bool, off_market: bool, plan: Option<&str>, own_mv: Option<f64>) {
    let Some(r) = print_trade_read(s, lp, rec, price, cond, distress, off_market, plan, own_mv) else { return };
    print_trade_write(s, &r, rec, price, buyer, seller, cond, distress, off_market);
}
/// What print_trade reads before it writes anything (the only reads of the land price `lp`): the implied cap, and
/// the appraisal checked against the price.
#[derive(Clone, Copy)]
pub struct TradeRead { c: f64, raw: Option<f64>, li_why: Option<f64>, forced: bool, cond_idx: Option<f64> }
/// print_trade's reads, on the state as it stands (None: no print). A caller with a land price on the state's own
/// econ reads here and lets the price go before print_trade_write writes (comps.rs record_comp_own).
pub fn print_trade_read(s: &GameState, lp: &LandPx, rec: &ParcelRecord, price: f64, cond: &'static str,
    distress: bool, off_market: bool, plan: Option<&str>, own_mv: Option<f64>) -> Option<TradeRead> {
    if !built(rec) { return None; }
    if plan.is_some_and(|p| !income_plan(p)) { return None; }
    let li = s.listings.iter().find(|l| l.bbl == rec.bbl);
    let li_why = li.and_then(|l| l.whyId).map(|v| v.0);
    let forced = li.and_then(|l| l.reason).is_some_and(|r| r.as_str() != "voluntary");
    let cond_idx = li.and_then(|l| l.condIdx).or_else(|| s.holdings.get(&rec.bbl).and_then(|h| h.condIdx)).map(|v| v.0);
    if !(price > 0.0) { return None; }
    let at = cap_reader(s, lp, rec, &rec.bbl, cond, cond_idx, own_mv)?;
    let c = at.at(price)?;
    // the appraisal the cap was read on
    let raw = if !distress && !off_market && !forced { Some(at.mv) } else { None };
    Some(TradeRead { c, raw, li_why, forced, cond_idx })
}
/// print_trade's writes, from its reads.
pub fn print_trade_write(s: &mut GameState, r: &TradeRead, rec: &ParcelRecord, price: f64, buyer: &str, seller: &str, cond: &'static str,
    distress: bool, off_market: bool) {
    let TradeRead { c, raw, li_why, forced, cond_idx } = *r;
    if let Some(raw) = raw { note_appr_check(s, rec, price, raw); }
    let k = rec.class.as_str();
    let mut n = JsMap::new();
    n.set("price", JsNum(crate::jsnum::round(price)));
    n.set("cap", JsNum(c));
    let tail = if distress { " · distress sale" } else if off_market { " · off market" } else { "" };
    let ev = Ev { a: Some(WhyEventA::Rival), name: Some(buyer.to_string()), bbl: Some(rec.bbl.clone()), n: Some(n),
        ..Ev::new("market.trade", format!("{buyer} paid {} for {} · cap {}%{tail} · from {seller}", super::demand::money(price), rec.address, to_fixed(c, 2))) };
    let id = why(s, ev, &[li_why]);
    let (prem, _) = dealview::loc_risk_premium(&s.econ, rec, k);
    let x = features(s, rec, cond, cond_idx);
    push_print(s, CapPrint {
        m: s.month, k: serde_json::from_value(serde_json::json!(k)).unwrap(), bbl: rec.bbl.clone(), kind: CapPrintKind::T, c: JsNum(c), ca: None, x,
        w: JsNum(if distress || off_market { 0.5 } else { 1.0 }), rd: None, nb: None, why: Some(JsNum(id)),
        f: if forced { Some(JsNum(1.0)) } else { None },
        lp: if prem != 0.0 { Some(JsNum(fixed(prem, 3))) } else { None },
    });
}

// ---------------------------------------------------------------- the land tape

/// value.ts landRead(rec, econ): (income, texture) a foot of lot; None where the kernel will not price the lot.
pub fn land_read_parts(e: &Econ, rec: &ParcelRecord) -> Option<(f64, f64)> {
    let m = super::land::market_kept(e)?;
    let r = super::land::rec_of(rec, e)?;
    let cx = crate::land::Ctx::new(&m);
    let (_, _, income, texture) = crate::land::land_read_full(&r, &cx);
    Some((income, texture))
}
fn land_parts(e: &Econ, rec: &ParcelRecord) -> (f64, f64) {
    land_read_parts(e, rec).unwrap_or_else(|| panic!("not ported: value.ts landRead on a market or lot the land kernel refuses"))
}

/// propmarket.ts landX: a lot's location and size against the standard lot.
pub fn land_x(rec: &ParcelRecord) -> (JsNum, JsNum) {
    (JsNum(fixed(clamp(demand_linear(rec.demandScore.0) / 100.0, 0.0, 1.0), 4)), JsNum(fixed(log(max(1.0, rec.lotArea.0) / T::LAND_REF_LOT), 4)))
}

/// propmarket.ts impliedLandLevel: the land index a price implies against the lot's texture.
pub fn implied_land_level(s: &GameState, rec: &ParcelRecord, price: f64) -> Option<f64> {
    if !(price > 0.0) || !(rec.lotArea.0 > 0.0) { return None; }
    let mark = land_parts(&s.econ, rec).1 * rec.lotArea.0;
    if !(mark > 0.0) { return None; }
    let l = s.econ.landIdx.0 * price / mark;
    if l.is_finite() && l > 0.0 { Some(l) } else { None }
}

/// propmarket.ts pushLandPrint: a print on the land tape, seen by the land index, the tape kept to its window.
pub fn push_land_print(s: &mut GameState, p: GameStateLandTapeItem) {
    s.landTape.get_or_insert_with(Vec::new).push(p.clone());
    propmarket::land_index(s);
    let z = propmarket::z_land(&p);
    let y = log(p.L.0);
    let ix = s.econ.landIx.as_ref().unwrap();
    let beta = propmarket::grid_beta(ix);
    let s2 = propmarket::land_s2(s, ix, &beta);
    let ix = propmarket::land_index(s);
    appr_see(ix, y - propmarket::dot(&beta, &z), p.w.0, s2);
    grid_add(ix, yr_of(p.m.0), &z, y, p.w.0);
    let cut = s.month.0 - T::TAPE_MONTHS;
    let t = s.landTape.as_mut().unwrap();
    let mut i = 0;
    while i < t.len() && (t[i].m.0 < cut || (t.len() - i) as f64 > T::TAPE_MAX) { i += 1; }
    if i > 0 { t.drain(0..i); }
}

/// propmarket.ts printLandTrade: a lot's sale on the land tape, at its evidence weight.
pub fn print_land_trade(s: &mut GameState, rec: &ParcelRecord, price: f64, w: f64) {
    if !(w > 0.0) { return; }
    if let Some(l) = implied_land_level(s, rec, price) {
        push_land_print(s, GameStateLandTapeItem { m: s.month, L: JsNum(l), w: JsNum(w), kind: CapPrintKind::T, x: Some(land_x(rec)), d: None, r: None });
    }
}

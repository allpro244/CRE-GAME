//! The appraisers' months: January's appraisals of the player's deeds and the
//! assessment roll (value.ts annualAppraisals), and the quarterly land comps
//! desk (comps.ts tickLandComps, landForcedRead, landEvidenceWeight/Adj).

use crate::fmath;
use crate::fmt::to_precision;
use crate::jsnum::{max, min, round};
use crate::state::types::{Econ, EconLandCompsEntry, EconLandForced, GameState, Holding, HoldingApprBase, HoldingYrWhy, ParcelRecord};
use crate::state::{JsMap, JsNum};
use super::appr::js_num;
use super::{credit, holding, land, lots, mark, streetmonth, value};

const LAND_HALF_LIFE_M: f64 = 12.0;
const LAND_MAX_AGE_M: f64 = 60.0;
const LAND_CREDIBILITY: f64 = 3.0;

/// A building whose appraisal can be told in parts: standing, yours to let, and not being built.
fn told(s: &GameState, rec: &ParcelRecord, h: &Holding) -> bool {
    h.groundLeased != Some(true) && s.developments.get(&h.bbl).is_none() && rec.class != crate::state::types::AssetClass::Land && rec.bldgArea.0 > 0.0
}
fn base_of(h: &Holding, m: JsNum, v: f64) -> HoldingApprBase {
    HoldingApprBase { m, v: JsNum(v), condition: h.condition, condIdx: h.condIdx, parts: h.parts.clone(), occ: h.occ, resRentPsf: h.resRentPsf, tenants: h.tenants.clone() }
}
/// WHERE A CHANGE IN VALUE CAME FROM, by pricing the building again on today's market as it was when last appraised: its
/// leases as they stood, each with the time it had left then, and its condition then. What that differs by is the market's.
/// With today's leases put in, the rest of the way is the leases'; with today's condition, the condition's. `to` is the
/// value today, `from` what the building is carried at. None with nothing to compare against.
fn why_moved(s: &mut GameState, dv: &mut streetmonth::DeskViews, rec: &ParcelRecord, h: &Holding, from: f64, to: f64) -> Option<HoldingYrWhy> {
    let b = h.apprBase.as_ref()?;
    let gone = s.month.0 - b.m.0;
    let mut as_was = h.clone();
    as_was.condition = b.condition; as_was.condIdx = b.condIdx; as_was.parts = b.parts.clone();
    let let_now = round(credit::live_holding_value(s, dv, rec, &as_was));
    as_was.occ = b.occ; as_was.resRentPsf = b.resRentPsf; as_was.tenants = b.tenants.clone();
    for t in as_was.tenants.iter_mut() {
        t.endM = JsNum(t.endM.0 + gone);
        for x in [&mut t.freeUntilM, &mut t.nonRenewM] { if let Some(v) = x { v.0 += gone; } }
    }
    let then = round(credit::live_holding_value(s, dv, rec, &as_was));
    Some(HoldingYrWhy { from: JsNum(from), market: JsNum(then - b.v.0), income: JsNum(let_now - then), condition: JsNum(to - let_now), paid: JsNum(b.v.0 - from) })
}
/// AN OLDER SAVE'S BUILDING WHOSE LAND WAS SOLD THIS YEAR kept January's value of the two together until the next January
/// (before #1982). A sale strikes the mark again the day it closes now, and says when (yrApprM): one that does not say is
/// appraised as it stands, once, on its leased land.
pub fn mend_land_sold(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let y = (s.month.0 / 12.0).floor();
    let stale: Vec<String> = s.holdings.0.iter().filter(|(_, h)| h.yrApprY.is_some_and(|v| v.0 == y)
        && h.groundRentOut.as_ref().is_some_and(|g| g.startM.0 >= max(y * 12.0, h.boughtM.0) && h.yrApprM.is_none_or(|m| m.0 < g.startM.0))).map(|(b, _)| b.to_string()).collect();
    if stale.is_empty() { return; }
    let mut dv = streetmonth::DeskViews::new(p);
    for b in &stale { super::groundlease::restrike_appraisal(s, &mut dv, p, b); }
}
/// The first month a building is yours, or after its appraisal is struck again out of season, it is taken down as it is.
pub fn stamp_bases(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    mend_land_sold(s, p);
    let want: Vec<String> = s.holdings.0.iter().filter(|(_, h)| h.apprBase.as_ref().is_none_or(|b| h.yrApprM.is_some_and(|m| m.0 > b.m.0))).map(|(b, _)| b.to_string()).collect();
    if want.is_empty() { return; }
    let mut snap = lots::TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);
    let m = s.month;
    for b in &want {
        let h = s.holdings.get(b).unwrap().clone();
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &h.bbl) else { continue };
        if !told(s, &rec, &h) { continue; }
        let v = round(credit::live_holding_value(s, &mut dv, &rec, &h));
        s.holdings.get_mut(b).unwrap().apprBase = Some(base_of(&h, m, v));
    }
}
/// nextAppraisals(s, parcels): January's appraisal of each of your buildings as it would be struck today, beside what it is
/// carried at, and where the change comes from. An estimate: the market, the leases and the building all still move.
pub(crate) fn next_appraisals(s: &mut GameState, p: &JsMap<ParcelRecord>) -> serde_json::Value {
    let mut snap = lots::TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);
    let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    let mut out: Vec<serde_json::Value> = Vec::new();
    for h in &hs {
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &h.bbl) else { continue };
        if !told(s, &rec, h) { continue; }
        let (from, to) = (round(credit::owned_holding_value_from_rec(s, &mut dv, &rec, h)), round(credit::live_holding_value(s, &mut dv, &rec, h)));
        if from == to { continue; }
        out.push(serde_json::json!({ "bbl": h.bbl, "from": from, "to": to, "why": why_moved(s, &mut dv, &rec, h, from, to) }));
    }
    serde_json::Value::Array(out)
}

fn prec(x: f64, p: u32) -> f64 { js_num(&to_precision(x, p)) }

/// value.ts annualAppraisals: each deed's value for the year, and the town's
/// assessment roll over every building with a street roll.
pub fn annual_appraisals(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    credit::loc_memo_clear();
    let y = (s.month.0 / 12.0).floor();
    let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
    let mut dv = streetmonth::DeskViews::new(p);
    let bbls: Vec<String> = s.holdings.keys().map(|b| b.to_string()).collect();
    for b in &bbls {
        let h = s.holdings.get(b).unwrap().clone();
        if h.yrApprY.is_none() && credit::cost_paid(&h) > 0.0 && h.boughtM.0 >= y * 12.0 { continue; }
        let Some(rec) = lots::resolve_rec(p, s, &mut snap.borrow_mut(), &h.bbl) else { continue };
        let v = round(credit::live_holding_value(s, &mut dv, &rec, &h));
        let month = s.month;
        let (why, base) = if told(s, &rec, &h) {
            let from = round(h.yrApprV.map_or_else(|| credit::cost_paid(&h), |x| x.0));
            (why_moved(s, &mut dv, &rec, &h, from, v), Some(base_of(&h, month, v)))
        } else { (None, None) };
        let hm = s.holdings.get_mut(b).unwrap();
        hm.yrWhy = why;
        hm.apprBase = base;
        hm.yrApprV = Some(JsNum(v));
        hm.yrApprY = Some(JsNum(y));
        hm.yrApprM = None;
    }
    let mut roll: JsMap<JsNum> = JsMap::new();
    {
        let st: &GameState = s;
        let m = land::market_kept(&st.econ);
        let lp = value::LandPx::new(&st.econ, m.as_deref());
        let recs = |b: &str| lots::resolve_rec(p, st, &mut snap.borrow_mut(), b);
        let keys: Vec<&str> = st.econ.streetRolls.as_ref().map_or(vec![], |r| r.keys().collect());
        // each building on one state: shared out, and put on the roll in the street rolls' order
        let values = super::lanes::read(st, &lp, &recs, keys.len(), 16, |lp, recs, i| {
            let rec = recs(keys[i])?;
            if rec.class.as_str() == "land" || !(rec.bldgArea.0 > 0.0) { return None; }
            Some(round(mark::assessed_value(st, lp, &rec, holding::initial_condition(&rec))))
        });
        for (bbl, v) in keys.iter().zip(values) { if let Some(v) = v { roll.set(bbl, JsNum(v)); } }
    }
    s.econ.assessRoll = Some(roll);
}

fn med(a: &[f64]) -> f64 {
    let mut x = a.to_vec();
    x.sort_by(|p, q| p.partial_cmp(q).unwrap_or(std::cmp::Ordering::Equal));
    let n = x.len();
    if n % 2 == 1 { x[(n - 1) / 2] } else { (x[n / 2 - 1] + x[n / 2]) / 2.0 }
}

/// comps.ts landForcedRead: how far forced land sales print under free ones.
fn land_forced_read(s: &GameState) -> Option<EconLandForced> {
    let (mut free, mut forced) = (Vec::new(), Vec::new());
    for c in s.comps.iter().flatten() {
        let age = s.month.0 - c.m.0;
        if c.sf.0 != 0.0 || c.distress == Some(true) || c.offMarket == Some(true) || age < 0.0 || age > LAND_MAX_AGE_M { continue; }
        let mk = c.mark.map_or(0.0, |v| v.0);
        if !(c.price.0 > 0.0) || !(mk > 0.0) || !(c.psf.0 > 0.0) { continue; }
        let v = fmath::log(c.psf.0 / mk);
        if c.forced == Some(true) { forced.push(v) } else { free.push(v) }
    }
    if (free.len() as f64) < LAND_CREDIBILITY || (forced.len() as f64) < LAND_CREDIBILITY { return None; }
    let scale = |a: &[f64]| { let m = med(a); let d: Vec<f64> = a.iter().map(|v| (v - m).abs()).collect(); 1.4826 * med(&d) };
    let (sf, sm) = (scale(&forced), scale(&free));
    let adj = fmath::exp(med(&free) - med(&forced));
    let w = if sf > 0.0 { min(1.0, (sm * sm) / (sf * sf)) } else { 1.0 };
    if !adj.is_finite() || !w.is_finite() { return None; }
    Some(EconLandForced { adj: JsNum(prec(adj, 4)), w: JsNum(prec(w, 4)), nF: JsNum(forced.len() as f64), nM: JsNum(free.len() as f64) })
}

fn weighted_median(xs: &[(f64, f64)]) -> f64 {
    let mut s = xs.to_vec();
    s.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    let half = s.iter().fold(0.0, |a, x| a + x.1) / 2.0;
    let mut acc = 0.0;
    for x in &s { acc += x.1; if acc >= half { return x.0; } }
    s.last().map_or(f64::NAN, |x| x.0)
}

/// HOW FAST A LOT'S PRICE FOLLOWS THE EVIDENCE: half of a change in a year, the same memory the town's comps have
/// (LAND_HALF_LIFE_M). What a builder can pay for a lot is what little is left after the cost of building, so it moves several
/// times over with each month's rents, yields and queue for crews. Land does not trade like that. Owners hold to what they were
/// told last (Genesove & Mayer, QJE 2001: an owner's ask leans on the old price), and appraisers move a value only part of the
/// way to the newest evidence, which leaves an index of appraisals about as smooth as this (Geltner 1993; Quan & Quigley 1991).
/// Kept in real dollars with the lot's own size: a lot cut up is priced afresh. A site joined of several starts from what its
// lots were priced at (lots.rs resolve_only_on) and moves to what the evidence says of it as one site, but never under what
// the lots are worth apart: whoever owns them all can still build on them, or sell them, one at a time.
pub fn tick_land_kept(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let cpi = s.econ.cpi.map_or(1.0, |v| v.0);
    let toward = 1.0 - fmath::pow(0.5, 1.0 / LAND_HALF_LIFE_M);
    let st: &GameState = s;
    let snap = lots::TownSnap::new(st, p);
    let Some(m) = land::market_kept(&st.econ) else { return };
    let lp = value::LandPx::new(&st.econ, Some(&m));
    let joined = lots::joined_lots(st);
    let read = super::lanes::read(st, &lp, &|b: &str| lots::resolve_rec_shared(p, st, &snap, b).map(|r| (*r).clone()), p.len(), 16, |lp, rec, i| {
        let mut r = rec(&p.0[i].0)?;
        if !(r.lotArea.0 > 0.0) { return None; }
        let was = r.landKept.take().filter(|k| k.1 == r.lotArea && k.0.0 > 0.0);
        let (px, builder) = lp.psf_and_builder(&r);
        let mut now = px / cpi;
        // the site under a building, at what a builder would pay, moves by the same rule: an appraisal rests on it
        let site = (r.bldgArea.0 > 0.0).then(|| {
            let was = r.siteKept.filter(|k| k.1 == r.lotArea);
            (JsNum(prec(was.map_or(builder / cpi, |k| k.0.0 + (builder / cpi - k.0.0) * toward), 6)), r.lotArea)
        });
        if let Some(kids) = joined.get(p.0[i].0.as_str()) {
            let mut apart = 0.0;
            for b in std::iter::once(p.0[i].0.as_str()).chain(kids.iter().copied()) {
                let mut lot = lots::resolve_rec_on(p, st, None, &mut snap.clone(), b)?;
                lot.landKept = None;
                apart += lp.value(&lot) / cpi;
            }
            now = crate::jsnum::max(now, apart / r.lotArea.0);
        }
        if !now.is_finite() { return Some((was.map(|k| (k.0, r.lotArea)), site)); }
        let psf = was.map_or(now, |k| k.0.0 + (now - k.0.0) * toward);
        Some(((psf > 0.0).then(|| (JsNum(prec(psf, 6)), r.lotArea)), site))
    });
    let (mut kept, mut sites) = (Vec::new(), Vec::new());
    for (i, x) in read.into_iter().enumerate() {
        let Some((lot, site)) = x else { continue };
        if let Some(k) = lot { kept.push((p.0[i].0.clone(), k)); }
        if let Some(k) = site { sites.push((p.0[i].0.clone(), k)); }
    }
    let kept: JsMap<(JsNum, JsNum)> = JsMap::of(kept);
    s.siteKept = Some(JsMap::of(sites));
    land_price_index(s, &kept);
    s.landKept = Some(kept);
}

/// Whether the land index follows the town's land prices. In a town dealt before the map generator's own number for a lot
/// stopped counting it goes on as the level of that number, which its prices still hold some of.
pub fn index_is_prices(e: &Econ) -> bool { e.landSeedM.is_none() && e.landSeedW.is_some_and(|w| w.0 == 0.0) }

/// THE TOWN'S LAND PRICE INDEX: what each lot's own price did in the month, averaged, lot against the same lot (the
/// repeat-sales idea: Bailey, Muth & Nourse 1963), in the month's dollars. The index was the street's bids over the map
/// generator's number for each lot, and nothing is priced on that number any more: two dozen bids moved it 2.6 times in seven
/// months while the lots themselves rose by a half.
fn land_price_index(s: &mut GameState, now: &JsMap<(JsNum, JsNum)>) {
    if !index_is_prices(&s.econ) { return; }
    let Some(was) = s.landKept.as_ref() else { return };
    let (mut sum, mut n) = (0.0, 0.0);
    for (bbl, k) in &now.0 {
        let Some(w) = was.get(bbl).filter(|w| w.1 == k.1 && w.0.0 > 0.0) else { continue };
        sum += fmath::log(k.0.0 / w.0.0); n += 1.0;
    }
    if !(n > 0.0) { return; }
    // (prices are kept in real dollars; the history's last line is this month's, the one before it last month's)
    let h = &s.econ.history;
    let cpi = |i: usize| h.len().checked_sub(i).and_then(|i| h[i].cpi).map(|v| v.0).filter(|v| *v > 0.0);
    let inflation = match (cpi(1), cpi(2)) { (Some(a), Some(b)) => a / b, _ => 1.0 };
    s.econ.landIdx = JsNum(s.econ.landIdx.0 * fmath::exp(sum / n) * inflation);
}

/// comps.ts tickLandComps: each quarter, each district's land comps read as
/// price over the income approach's land value, a weighted median.
pub fn tick_land_comps(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if s.month.0 % 3.0 != 0.0 { return; }
    // the map generator's own number for a lot weighs nothing in a town dealt without it (creation/econ.rs), and fades out of
    // an older save over five years, as it always did there
    if s.econ.landSeedM.is_some() || s.econ.landSeedW.is_none() {
        let seed_m = *s.econ.landSeedM.get_or_insert(s.month);
        let seed_age = s.month.0 - seed_m.0;
        s.econ.landSeedW = Some(JsNum(if seed_age > LAND_MAX_AGE_M { 0.0 } else { prec(LAND_CREDIBILITY * fmath::pow(0.5, seed_age / LAND_HALF_LIFE_M), 6) }));
    }
    s.econ.landForced = land_forced_read(s);
    let st: &GameState = s;
    let mut snap = lots::TownSnap::new(st, p);
    let (lf_w, lf_adj) = st.econ.landForced.as_ref().map_or((None, None), |f| (Some(f.w.0), Some(f.adj.0)));
    let mut by: Vec<(String, Vec<(f64, f64)>)> = Vec::new();
    // what the street bid for the town's empty lots before the first month stands beside the sales, and ages as they do
    for b in st.landTape.iter().flatten() {
        let (Some(d), Some(r)) = (&b.d, b.r) else { continue };
        let w = b.w.0 * fmath::pow(0.5, (st.month.0 - b.m.0) / LAND_HALF_LIFE_M);
        match by.iter_mut().find(|g| g.0 == *d) { Some(g) => g.1.push((r.0, w)), None => by.push((d.clone(), vec![(r.0, w)])) }
    }
    for c in st.comps.iter().flatten() {
        let age = st.month.0 - c.m.0;
        if c.sf.0 != 0.0 || age < 0.0 || age > LAND_MAX_AGE_M || !(c.price.0 > 0.0) { continue; }
        let kind = if c.distress == Some(true) { 0.0 }
            else if c.forced == Some(true) { lf_w.unwrap_or(0.0) }
            else if c.offMarket != Some(true) { 1.0 }
            else {
                let mk = c.mark.map_or(0.0, |v| v.0);
                let ratio = if mk > 0.0 { c.psf.0 / mk } else { 1.0 };
                if ratio >= 1.0 { 0.75 } else { 0.35 }
            };
        if !(kind > 0.0) { continue; }
        let Some(rec) = lots::resolve_rec(p, st, &mut snap, &c.bbl) else { continue };
        if !(rec.lotArea.0 > 0.0) { continue; }
        let inc = match c.inc { Some(v) if v.0 > 0.0 => v.0, _ => continue };
        let adj = if c.forced == Some(true) && c.distress != Some(true) { lf_adj.unwrap_or(1.0) } else { 1.0 };
        let r = c.price.0 * adj / (inc * rec.lotArea.0);
        if !(r > 0.0) || !r.is_finite() { continue; }
        let w = kind * fmath::pow(0.5, age / LAND_HALF_LIFE_M);
        let d = rec.district.clone();
        match by.iter_mut().find(|g| g.0 == d) { Some(g) => g.1.push((r, w)), None => by.push((d, vec![(r, w)])) }
    }
    let mut out: JsMap<EconLandCompsEntry> = JsMap::new();
    for (d, g) in &by {
        let w = g.iter().fold(0.0, |a, x| a + x.1);
        if !(w > 0.0) { continue; }
        out.set(d, EconLandCompsEntry { r: JsNum(prec(weighted_median(g), 6)), w: JsNum(prec(w, 4)), n: JsNum(g.len() as f64) });
    }
    s.econ.landComps = Some(out);
}

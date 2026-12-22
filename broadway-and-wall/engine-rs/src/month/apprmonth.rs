//! The appraisers' months: January's appraisals of the player's deeds and the
//! assessment roll (value.ts annualAppraisals), and the quarterly land comps
//! desk (comps.ts tickLandComps, landForcedRead, landEvidenceWeight/Adj).

use crate::fmath;
use crate::fmt::to_precision;
use crate::jsnum::{min, round};
use crate::state::types::{EconLandCompsEntry, EconLandForced, Comp2, EconLandLevel, EconLandSale, GameState, ParcelRecord};
use crate::state::{JsMap, JsNum};
use super::appr::js_num;
use super::{credit, holding, land, lots, mark, streetmonth, value};

const LAND_HALF_LIFE_M: f64 = 12.0;
const LAND_MAX_AGE_M: f64 = 60.0;
const LAND_CREDIBILITY: f64 = 3.0;
/// How many sales it takes to know the level as well as a year's memory of builders' sums does: one sale's own scatter over the
/// level's drift, squared. Open sales scatter 0.39 (logs) round the level after the adjustments (285 sales, SITE_EDGE); US land
/// itself drifts about 0.16 a year (up 130% in 4.5 years and down 40% in 2: Fed 2010-16). (0.39/0.16) squared is 6.
const SALES_TO_KNOW: f64 = 6.0;

fn prec(x: f64, p: u32) -> f64 { js_num(&to_precision(x, p)) }

/// value.ts annualAppraisals: each deed's value for the year, and the town's
/// assessment roll over every building with a street roll.
pub fn annual_appraisals(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    credit::loc_memo_clear();
    let y = (s.month.0 / 12.0).floor();
    let mut snap = lots::TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);
    let bbls: Vec<String> = s.holdings.keys().map(|b| b.to_string()).collect();
    for b in &bbls {
        let h = s.holdings.get(b).unwrap().clone();
        if h.yrApprY.is_none() && h.costBasis.0 > 0.0 && h.boughtM.0 >= y * 12.0 { continue; }
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &h.bbl) else { continue };
        let v = round(credit::live_holding_value(s, &mut dv, &rec, &h));
        let hm = s.holdings.get_mut(b).unwrap();
        hm.yrApprV = Some(JsNum(v));
        hm.yrApprY = Some(JsNum(y));
    }
    let mut roll: JsMap<JsNum> = JsMap::new();
    {
        let st: &GameState = s;
        let m = land::market_of(&st.econ);
        let lp = value::LandPx::new(&st.econ, m.as_ref());
        let keys: Vec<String> = st.econ.streetRolls.as_ref().map_or(vec![], |r| r.keys().map(|k| k.to_string()).collect());
        for bbl in &keys {
            let Some(rec) = lots::resolve_rec(p, st, &mut snap, bbl) else { continue };
            if rec.class.as_str() == "land" || !(rec.bldgArea.0 > 0.0) { continue; }
            roll.set(bbl, JsNum(round(mark::assessed_value(st, &lp, &rec, holding::initial_condition(&rec)))));
        }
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

/// How long a sale takes to be known to everyone who prices land: the deed is recorded, then confirmed and passed on. Half a
/// year, my judgement; a price that heard every deal the day it closed jumped by a quarter in a month of five closings.
const SALE_KNOWN_M: f64 = 6.0;
/// How many lots the town's builders' sums are taken over, spread evenly through the parcel table.
const LAND_LEVEL_LOTS: usize = 96;
/// What a foot of the ordinary lot is worth to the town's builders (and holders) this month: their sums over a spread of lots,
/// over what those lots come to in ordinary feet.
fn builders_level(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap) -> f64 {
    let step = crate::jsnum::max(1.0, (p.len() / LAND_LEVEL_LOTS) as f64) as usize;
    let (mut worth, mut feet) = (0.0, 0.0);
    let Some(m) = land::market_kept(&s.econ) else { return 0.0 };
    let cx = crate::land::Ctx::new(&m);
    for (bbl, _) in p.0.iter().skip(step / 2).step_by(step) {
        let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { continue };
        let Some(kr) = land::rec_of(&rec, &s.econ) else { continue };
        if !(kr.lot_area > 0.0) { continue; }
        worth += crate::land::land_read_whole(&kr, &cx).income * kr.lot_area;
        feet += crate::land::value::lot_place(&kr, &m) * kr.lot_area;
    }
    if feet > 0.0 { worth / feet } else { 0.0 }
}

/// WHAT LAND SELLS FOR, READ OFF THE SALES (the owner, 2026-12-22: "a formula of sales comparisons with a factor of it's demand /
/// size"). Each lot sold in five years says what a foot of the ordinary lot fetched that day, in today's dollars (`EconLandSale.lv`,
/// struck at the sale and never moved after). A sale is known in full after half a year and counts for half as much each year it ages. Only open sales count: a price
/// taken under a deadline or by a court is not what a willing buyer and seller agree. The town's level is their average, reconciled with a year's memory of what
/// builders could pay; a district's is its own sales', reconciled with the town's.
pub fn tick_land_comps(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    s.econ.landForced = land_forced_read(s);
    let st: &GameState = s;
    let mut snap = lots::TownSnap::new(st, p);
    let now = builders_level(st, p, &mut snap);
    let cpi = st.econ.cpi.map_or(1.0, |v| v.0);
    let real = now / cpi;
    // what builders could pay, as buyers remember it: a year's half-life, in real dollars (at the opening, today's)
    let kept = match st.econ.landLevel.as_ref() {
        Some(l) if st.month.0 > 0.0 => if st.month.0 > l.m.0 { l.kept.0 + (real - l.kept.0) * (1.0 - fmath::pow(0.5, (st.month.0 - l.m.0) / LAND_HALF_LIFE_M)) } else { l.kept.0 },
        _ => real,
    };
    if !(kept > 0.0) { return; }
    // the land's own list of sales; one that has none yet (the opening, an older save) is made from the comps on file
    let sales: Vec<EconLandSale> = match st.econ.landLevel.as_ref() {
        Some(l) => l.sales.iter().filter(|x| st.month.0 - x.m.0 <= LAND_MAX_AGE_M).cloned().collect(),
        None => st.comps.iter().flatten().filter_map(|c| lots::resolve_rec(p, st, &mut snap, &c.bbl).and_then(|r| land_sale(st, &r, c))).collect(),
    };
    let mut town: Vec<(f64, f64)> = Vec::new();
    let mut by: Vec<(&str, Vec<(f64, f64)>)> = Vec::new();
    for c in &sales {
        let age = st.month.0 - c.m.0;
        if age < 0.0 || !(c.lv.0 > 0.0) { continue; }
        let x = (c.lv.0, c.w.0 * min(1.0, (age + 1.0) / SALE_KNOWN_M) * fmath::pow(0.5, age / LAND_HALF_LIFE_M));
        town.push(x);
        match by.iter_mut().find(|g| g.0 == c.d) { Some(g) => g.1.push(x), None => by.push((&c.d, vec![x])) }
    }
    // the average of the sales (in ratios, so one new sale moves it by its own share), leaning on `on` by SALES_TO_KNOW
    // sales' worth and never past `most`: (the level, the share of it that is sales)
    let lean = |g: &[(f64, f64)], on: f64, most: f64| -> (f64, f64) {
        let w = g.iter().fold(0.0, |a, x| a + x.1);
        if !(w > 0.0) { return (on, 0.0); }
        let share = min(most, w / (w + SALES_TO_KNOW));
        let sold = g.iter().fold(0.0, |a, x| a + x.1 * fmath::log(x.0)) / w;
        (fmath::exp(share * sold + (1.0 - share) * fmath::log(on)), share)
    };
    // half and half at most, as an appraiser reconciles what lots sold for with what could be paid to build on them: only the lots
    // that beat their price sell, so sales alone climb away from what the rest are worth
    let (level, share) = lean(&town, kept, 0.5);
    let mut out: JsMap<EconLandCompsEntry> = JsMap::new();
    let entry = |lv: f64, w: f64, n: usize| EconLandCompsEntry { r: JsNum(prec(lv * cpi, 6)), w: JsNum(prec(w, 4)), n: JsNum(n as f64) };
    out.set("", entry(level, share, town.len()));
    for (d, g) in &by { let (lv, w) = lean(g, level, 0.5); out.set(d, entry(lv, w + (1.0 - w) * share, g.len())); }
    s.econ.landComps = Some(out);
    s.econ.landLevel = Some(EconLandLevel { m: s.month, now: JsNum(prec(now, 6)), kept: JsNum(prec(kept, 6)), sales });
}

/// How much of a site's edge as a building site is in its price: half. Measured on 285 open sales in three towns over five years
/// each (2026-12-22): a lot worth 1% more to a builder than its size and street say sold for 0.26% to 0.65% more.
const SITE_EDGE: f64 = 0.5;
/// A comp as the land's list keeps it: nothing for a building, or for a sale somebody was forced into. One that was never listed
/// counts half, since nobody else could bid.
fn land_sale(s: &GameState, rec: &ParcelRecord, c: &Comp2) -> Option<EconLandSale> {
    if c.sf.0 != 0.0 || c.distress == Some(true) || c.forced == Some(true) || !(c.price.0 > 0.0) { return None; }
    let lv = sale_level(s, rec, c.psf.0)?;
    Some(EconLandSale { m: c.m, d: rec.district.clone(), lv, w: JsNum(if c.offMarket == Some(true) { 0.5 } else { 1.0 }) })
}
/// A lot's sale, noted on the land's list the day it closes.
pub fn note_land_sale(s: &mut GameState, rec: &ParcelRecord, c: &Comp2) {
    if s.econ.landLevel.is_none() { return; }
    let Some(x) = land_sale(s, rec, c) else { return };
    s.econ.landLevel.as_mut().unwrap().sales.push(x);
}

/// What a sale says a foot of the ordinary lot fetches, in real dollars: its price a foot, adjusted for the lot's own size and
/// street, and for being a better or a poorer building site than those say (the lots that sell are the ones builders want).
pub fn sale_level(s: &GameState, rec: &ParcelRecord, psf: f64) -> Option<JsNum> {
    let (kr, m) = land::rec_of(rec, &s.econ).zip(land::market_kept(&s.econ))?;
    let place = crate::land::value::lot_place(&kr, &m);
    let ordinary = s.econ.landLevel.as_ref().map_or(0.0, |l| l.now.0);
    let sum = crate::land::land_read_whole(&kr, &crate::land::Ctx::new(&m)).income;
    let edge = if ordinary > 0.0 && place > 0.0 { crate::jsnum::max(0.25, min(4.0, sum / (place * ordinary))) } else { 1.0 };
    let v = psf / (place * fmath::pow(edge, SITE_EDGE)) / s.econ.cpi.map_or(1.0, |v| v.0);
    (v > 0.0 && v.is_finite()).then(|| JsNum(prec(v, 6)))
}

//! The year's stamps on the stock: its vintage by class (sim.ts
//! stampStockVintage) and the street's buildings by quality band, with each
//! band's rent premium (bands.ts stampBands).
use crate::jsnum::{fixed, max, min};
use crate::state::types::{AssetClass, EconBandStampEntry, EconTierCtx, GameState, ParcelRecord};
use crate::state::{JsMap, JsNum};
use super::appr::BUILT_CLASSES;
use super::rent;
use super::tables as T;

const N_BANDS: usize = 10;
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }

/// streetCondIdxAt (value.ts): the deed's recorded condition aged since, or the unrecorded read.
pub fn street_cond_idx_at(s: &GameState, rec: &ParcelRecord) -> f64 {
    let m = s.month.0;
    if let Some(d) = s.deedCond.as_ref().and_then(|c| c.get(&rec.bbl)) {
        return max(0.2, min(rent::cond_ceiling(rec, m), d.q.0 + rent::initial_cond_idx(rec, m, None) - rent::initial_cond_idx(rec, d.m.0, None)));
    }
    rent::unrecorded_cond_idx(rec, m)
}

/// stampStockVintage: the floor-area-weighted year built of each class's stock.
pub fn stamp_stock_vintage(s: &mut GameState, parcels: &JsMap<ParcelRecord>) {
    let mut sum: JsMap<JsNum> = JsMap::new();
    let mut w: JsMap<JsNum> = JsMap::new();
    for (bbl, p) in &parcels.0 {
        let (cls, area, yb) = match s.built.get(bbl) {
            Some(b) => (b.class.as_str(), b.bldgArea.0, b.yearBuilt.0),
            None => (p.class.as_str(), p.bldgArea.0, p.yearBuilt.0),
        };
        if cls == "land" || !truthy(area) || !truthy(yb) { continue; }
        let s0 = sum.get(cls).map_or(0.0, |v| v.0);
        sum.set(cls, JsNum(s0 + yb * area));
        let w0 = w.get(cls).map_or(0.0, |v| v.0);
        w.set(cls, JsNum(w0 + area));
    }
    let mut out = JsMap::new();
    for (c, wv) in &w.0 {
        let d = if truthy(wv.0) { wv.0 } else { 1.0 };
        out.set(c, JsNum(fixed(sum.get(c).map_or(0.0, |v| v.0) / d, 1)));
    }
    s.stockVintage = Some(out);
}

/// stampBands: the street's stock by quality band, and each band's premium against its class's mean.
/// A delivered building (s.built) is read as its built record, which carries no demand score: its
/// location multiple is NaN in the TypeScript and it is left out, as there.
pub fn stamp_bands(s: &mut GameState, parcels: &JsMap<ParcelRecord>) {
    s.econ.tierCtx = Some(EconTierCtx { month: s.month, vintage: s.stockVintage.clone().unwrap_or_else(JsMap::new) });
    let mut sf = [[0.0f64; N_BANDS]; 4];
    let mut pw = [[0.0f64; N_BANDS]; 4];
    for (bbl, r) in &parcels.0 {
        if s.holdings.get(bbl).is_some() || s.built.get(bbl).is_some() { continue; }
        if r.class == AssetClass::Land || !truthy(r.bldgArea.0) { continue; }
        let k = r.class.as_str();
        let Some(ki) = BUILT_CLASSES.iter().position(|c| *c == k) else { continue };
        let idx = street_cond_idx_at(s, r);
        let e = &s.econ;
        let sc = rent::overall_score(r, e, Some(k), Some(idx));
        let b = min((N_BANDS - 1) as f64, (sc / 10.0).floor()) as usize;
        let prem = rent::location_rent_mult(r, e, Some(k)) * rent::plate_rent_mult(r, k) * rent::cond_mult_at(idx) * rent::spec_rent_mult(r.buildSpec, k);
        if !prem.is_finite() || !(r.bldgArea.0 > 0.0) { continue; }
        sf[ki][b] += r.bldgArea.0; pw[ki][b] += r.bldgArea.0 * prem;
    }
    let mut out = JsMap::new();
    for (ki, k) in BUILT_CLASSES.iter().enumerate() {
        let tot = sf[ki].iter().fold(0.0, |a, v| a + v);
        let mean = if tot > 0.0 { pw[ki].iter().fold(0.0, |a, v| a + v) / tot } else { 1.0 };
        let share: Vec<JsNum> = if tot > 0.0 { sf[ki].iter().map(|v| JsNum(v / tot)).collect() } else { T::DEFAULT_SHARE.iter().map(|v| JsNum(*v)).collect() };
        let prem: Vec<JsNum> = (0..N_BANDS).map(|b| {
            let p = if sf[ki][b] > 0.0 { (pw[ki][b] / sf[ki][b]) / mean } else { f64::NAN };
            JsNum(if p.is_finite() { p } else { 0.6 + 0.8 * (b as f64 * 10.0 + 5.0) / 100.0 })
        }).collect();
        out.set(k, EconBandStampEntry { share, prem, mean: Some(JsNum(mean)) });
    }
    s.econ.bandStamp = Some(out);
}

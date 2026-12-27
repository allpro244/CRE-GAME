//! forecastRecord.ts `tickForecasts` and `tickLetEdges`: each
//! quarter a firm's rent forecasts are scored against what happened, and
//! its leasing record against its peers' (credibility.ts).
use crate::fmath;
use crate::jsnum::round;
use crate::state::types::{ForecastRecord, GameState, LetRecord, ParcelRecord, Rival};
use crate::state::{JsMap, JsNum};
use super::appr::BUILT_CLASSES;
use super::beliefs::{belief_of, credibility_from_sums, CredSums};
use super::lots;
use super::mind::{found_mind, mind_of, own_tilt};
use super::tables as T;

const STRIDE: usize = 5;
fn alive(r: &Rival) -> bool { r.failedM.is_none() && r.retiredM.is_none() }
fn nz(x: f64) -> f64 { if x.is_nan() { 0.0 } else { x } }

fn levels(s: &GameState) -> Vec<f64> {
    let cpi = s.econ.cpi.map_or(1.0, |c| if c.0.is_nan() { 1.0 } else { c.0 });
    BUILT_CLASSES.iter().map(|k| match s.econ.rentIdx.get(k) { Some(x) if x.0 > 0.0 && cpi > 0.0 => x.0 / cpi, _ => f64::NAN }).collect()
}

/// score: each forecast a year old is scored, the firm's own and the street's, and dropped.
fn score(month: f64, fc: &mut ForecastRecord, lvl: &[f64]) {
    let p = &mut fc.p;
    let at = |p: &Vec<JsNum>, i: usize| p.get(i).map_or(f64::NAN, |x| x.0);
    let mut w = 0;
    let mut i = 0;
    while i < p.len() {
        if at(p, i) > month - T::FORECAST_H_M {
            if w != i { for j in 0..STRIDE { let v = at(p, i + j); if w + j < p.len() { p[w + j] = JsNum(v); } } }
            w += STRIDE;
            i += STRIDE;
            continue;
        }
        let ki = at(p, i + 1);
        let now = if ki >= 0.0 && ki < 4.0 && ki.fract() == 0.0 { lvl[ki as usize] } else { f64::NAN };
        let then = at(p, i + 4);
        if !(now > 0.0 && then > 0.0) { i += STRIDE; continue; }
        let y = now / then - 1.0;
        let eo = at(p, i + 2) - y;
        let es = at(p, i + 3) - y;
        let k = BUILT_CLASSES[ki as usize];
        if fc.e.get(k).is_none() { fc.e.set(k, (JsNum(0.0), JsNum(0.0), JsNum(0.0))); }
        let t = fc.e.get_mut(k).unwrap();
        t.0 = JsNum((1.0 - T::BELIEF_ALPHA) * t.0 .0 + eo * eo);
        t.1 = JsNum((1.0 - T::BELIEF_ALPHA) * t.1 .0 + es * es);
        t.2 = JsNum((1.0 - T::BELIEF_ALPHA) * t.2 .0 + 1.0);
        i += STRIDE;
    }
    p.truncate(w);
}

/// tickForecasts: once a quarter, score every living firm's forecasts and write
/// down a new one for each class it holds.
pub fn tick_forecasts(s: &mut GameState, parcels: &JsMap<ParcelRecord>) {
    if s.month.0 % 3.0 != 0.0 { return; }
    let lvl = levels(s);
    let cls: Vec<f64> = BUILT_CLASSES.iter().map(|k| super::dealview::class_growth(&s.econ, k)).collect();
    let month = s.month.0;
    for ri in 0..s.rivals.len() {
        if !alive(&s.rivals[ri]) { continue; }
        if let Some(fc) = s.rivals[ri].fc.as_mut() { score(month, fc, &lvl); }
        let r = &s.rivals[ri];
        let mut held = [false; 4];
        let mut n = 0;
        for bbl in &r.bbls {
            if let Some(rec) = lots::resolve_rec_only(parcels, s, bbl) {
                if let Some(ki) = BUILT_CLASSES.iter().position(|k| *k == rec.class.as_str()) { if !held[ki] { held[ki] = true; n += 1; } }
            }
            if n == BUILT_CLASSES.len() { break; }
        }
        if n == 0 { continue; }
        let m = mind_of(s, r);
        let mut push: Vec<f64> = Vec::new();
        for ki in 0..BUILT_CLASSES.len() {
            if !held[ki] || !(lvl[ki] > 0.0) { continue; }
            let (g, dev) = belief_of(s, Some(&r.id), BUILT_CLASSES[ki]);
            let d = own_tilt(&m, g, dev, cls[ki]);
            push.extend([month, ki as f64, cls[ki] + 2.0 * d, cls[ki], lvl[ki]]);
        }
        let fc = s.rivals[ri].fc.get_or_insert_with(|| ForecastRecord { p: Vec::new(), e: JsMap::new() });
        fc.p.extend(push.into_iter().map(JsNum));
    }
}

const ALPHA_KEEP: fn() -> f64 = || 1.0 - T::BELIEF_ALPHA;

fn decay_to(rec: &mut LetRecord, m: f64) {
    // a null month reads as 0, as JavaScript's arithmetic reads it
    let rm = nz(rec.m.0);
    if m <= rm { return; }
    let f = fmath::pow(ALPHA_KEEP(), (m - rm) / 3.0);
    for t in [&mut rec.time, &mut rec.rents, &mut rec.flats].into_iter().flatten() { for x in [&mut t.0, &mut t.1, &mut t.2, &mut t.3] { x.0 *= f; } }
    rec.m = JsNum(m);
}

/// What a letting is measured on.
#[derive(Clone, Copy, PartialEq)]
pub enum Let { Time, Rent, Flats }
/// HOW A FIRM LEARNS FROM ITS MISSES. Each letting is set against what the firm goes by when it prices space to let, the
/// market's: `x` is the months it took or the rent it signed over the market's (for flats, how fast they fill). It counts by
/// the rent it was for, `money` a year, so a kiosk that stood dark says less than a floor of offices. What it learns bears on
/// space it has yet to let (tick_let_edges, FirmMind.edge), never on a lease already signed.
pub fn note_let(s: &mut GameState, ri: usize, what: Let, x: f64, money: f64) {
    if !x.is_finite() || x < 0.0 || !(money > 0.0) || !money.is_finite() { return; }
    let m = s.month.0;
    let rec = s.rivals[ri].letRec.get_or_insert_with(|| LetRecord { m: JsNum(m), time: None, rents: None, flats: None });
    decay_to(rec, m);
    let none = (JsNum(0.0), JsNum(0.0), JsNum(0.0), JsNum(0.0));
    let t = match what { Let::Time => &mut rec.time, Let::Rent => &mut rec.rents, Let::Flats => &mut rec.flats }.get_or_insert(none);
    t.0 .0 += 1.0; t.1 .0 += money; t.2 .0 += money * x; t.3 .0 += money * x * x;
}

fn sums_of(r: &Rival, what: Let) -> CredSums {
    let t = r.letRec.as_ref().and_then(|l| match what { Let::Time => l.time, Let::Rent => l.rents, Let::Flats => l.flats });
    match t { Some(t) => CredSums { n: t.0 .0, w: t.1 .0, sx: t.2 .0, sxx: t.3 .0 }, None => CredSums { n: 0.0, w: 0.0, sx: 0.0, sxx: 0.0 } }
}
/// edges: each firm's credibility-weighted edge over its peers on one measure, and the rent it was read on.
fn edges(rs: &[&Rival], what: Let) -> Vec<Option<(f64, f64)>> {
    let sums: Vec<CredSums> = rs.iter().map(|r| sums_of(r, what)).collect();
    let (mut w, mut sx) = (0.0, 0.0);
    for g in &sums { w += g.w; sx += g.sx; }
    let all = if w > 0.0 { sx / w } else { f64::NAN };
    if !(all > 0.0) { return vec![None; rs.len()]; }
    let c = credibility_from_sums(&sums);
    sums.iter().enumerate().map(|(i, g)| if g.w > 0.0 { Some(((all + c.z[i] * (g.sx / g.w - all)) / all, g.w)) } else { None }).collect()
}
fn r3(x: f64) -> f64 { round(x * 1000.0) / 1000.0 }

/// tickLetEdges: once a quarter, each firm's leasing edge (months to let, rent got) over its peers.
pub fn tick_let_edges(s: &mut GameState) {
    if s.month.0 % 3.0 != 0.0 { return; }
    let month = s.month.0;
    for r in s.rivals.iter_mut().filter(|r| alive(r)) { if let Some(l) = r.letRec.as_mut() { decay_to(l, month); } }
    let idx: Vec<usize> = (0..s.rivals.len()).filter(|&i| alive(&s.rivals[i])).collect();
    let (ms, rent, fl) = {
        let rs: Vec<&Rival> = idx.iter().map(|&i| &s.rivals[i]).collect();
        (edges(&rs, Let::Time), edges(&rs, Let::Rent), edges(&rs, Let::Flats))
    };
    for (j, &i) in idx.iter().enumerate() {
        let (a, b, c) = (ms[j], fl[j], rent[j]);
        if a.is_none() && b.is_none() && c.is_none() && s.rivals[i].mind.is_none() { continue; }
        if s.rivals[i].mind.is_none() { let m = found_mind(s, &s.rivals[i]); s.rivals[i].mind = Some(m); }
        let mut parts: Vec<(f64, f64)> = Vec::new();
        if let Some(a) = a { parts.push(a); }
        if let Some(b) = b { if b.0 > 0.0 { parts.push((1.0 / b.0, b.1)); } }
        let wn = parts.iter().fold(0.0, |t, p| t + p.1);
        let mind = s.rivals[i].mind.as_mut().unwrap();
        mind.edge.leaseMonths = JsNum(if wn > 0.0 { r3(parts.iter().fold(0.0, |t, p| t + p.0 * p.1) / wn) } else { 1.0 });
        mind.edge.leaseRent = JsNum(match c { Some(c) => r3(c.0), None => 1.0 });
    }
}

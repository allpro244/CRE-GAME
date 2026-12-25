//! propmarket.ts: the appraisers' land index and its monthly read-out
//! (tickLandRead, with landIndex, gridBeta, gridS2, gridQ, landS2, wMedian,
//! zLand, logVar, dot).
use crate::fmath::{exp, log};
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{fixed, max, round};
use crate::state::types::{ApprIndex, CapPrintKind, EconLandReadOut, GameState, GameStateLandTapeItem, WhyEventA};
use crate::state::{JsMap, JsNum};
use super::market::clamp;
use super::tables::{LAND_Q0, MIN_EVIDENCE, Q_PRIOR_YRS, RIDGE, TAPE_MONTHS};
use super::why::{why, why_nation, Ev};

/// `a[i]` on a number array: undefined (NaN in arithmetic) past its end.
fn at(a: &[f64], i: usize) -> f64 { a.get(i).copied().unwrap_or(f64::NAN) }
fn nums(a: &[JsNum]) -> Vec<f64> { a.iter().map(|v| v.0).collect() }

/// dot (propmarket.ts): `a.reduce((t, v, i) => t + v * b[i], 0)`.
pub fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut t = 0.0;
    for (i, v) in a.iter().enumerate() { t += v * at(b, i); }
    t
}

/// wMedian (propmarket.ts): the weighted q-quantile of the finite values with positive weight.
pub fn w_median(xs: &[(f64, f64)], q: f64) -> f64 {
    let mut a: Vec<(f64, f64)> = xs.iter().copied().filter(|(v, w)| v.is_finite() && *w > 0.0).collect();
    if a.is_empty() { return f64::NAN; }
    // `(p, r) => p.v - r.v` on finite values: a stable sort by the sign of the difference
    a.sort_by(|p, r| { let d = p.0 - r.0; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
    let mut tot = 0.0;
    for x in &a { tot += x.1; }
    let mut acc = 0.0;
    for x in &a { acc += x.1; if acc >= q * tot { return x.0; } }
    a[a.len() - 1].0
}

/// zLand (propmarket.ts): a land print's columns.
pub fn z_land(p: &GameStateLandTapeItem) -> [f64; 4] {
    let x = p.x.map_or([0.5, 0.0], |(a, b)| [a.0, b.0]);
    [x[0] - 0.5, x[1], if matches!(p.kind, CapPrintKind::B) { 1.0 } else { 0.0 }, if matches!(p.kind, CapPrintKind::T) { 1.0 } else { 0.0 }]
}

/// logVar (propmarket.ts): the sample variance of the logs of the positive values.
fn log_var(xs: &[f64]) -> (f64, f64) {
    let ls: Vec<f64> = xs.iter().copied().filter(|x| *x > 0.0).map(log).collect();
    let n = ls.len() as f64;
    if n < 2.0 { return (0.0, 0.0); }
    let mut sum = 0.0;
    for x in &ls { sum += x; }
    let mean = sum / n;
    let mut v = 0.0;
    for x in &ls { v += (x - mean) * (x - mean); }
    (v / (n - 1.0), n - 1.0)
}

/// landIndex (propmarket.ts): the land index, started afresh on a grid kept before the survey was the reference.
pub fn land_index(s: &mut GameState) -> &mut ApprIndex {
    let fresh = match &s.econ.landIx { None => true, Some(ix) => ix.r#ref.as_deref() != Some("s") };
    if fresh {
        let ls: Vec<f64> = s.landTape.as_ref().map_or(Vec::new(), |t| t.iter().map(|p| p.L.0).collect());
        let (v, n) = log_var(&ls);
        let nz = 4;
        s.econ.landIx = Some(ApprIndex {
            nYr: JsNum(0.0), W: JsNum(0.0), Szz: vec![JsNum(0.0); nz * nz], Szy: vec![JsNum(0.0); nz], Syy: JsNum(0.0), cur: None, yrs: Vec::new(),
            x: JsNum(log(max(1e-9, s.econ.landIdx.0))), P: JsNum(LAND_Q0 * LAND_Q0), s0: JsNum(v), n0: JsNum(n), r#ref: Some("s".into()),
        });
    }
    s.econ.landIx.as_mut().unwrap()
}

/// within (propmarket.ts): the within-year sums, the open year included.
struct Within { a: Vec<f64>, b: Vec<f64>, syy: f64, w: f64, n_yr: f64 }
fn within(ix: &ApprIndex) -> Within {
    let n = ix.Szy.len();
    let mut a = nums(&ix.Szz);
    let mut b = nums(&ix.Szy);
    let (mut syy, mut w, mut n_yr) = (ix.Syy.0, ix.W.0, ix.nYr.0);
    if let Some(c) = &ix.cur {
        if c.W.0 > 0.0 {
            let (sz, szz, szy) = (nums(&c.sz), nums(&c.szz), nums(&c.szy));
            for i in 0..n {
                for j in 0..n {
                    let k = i * n + j;
                    let v = at(&a, k) + (at(&szz, k) - at(&sz, i) * at(&sz, j) / c.W.0);
                    if k < a.len() { a[k] = v; } else { a.resize(k, f64::NAN); a.push(v); }
                }
                b[i] += at(&szy, i) - at(&sz, i) * c.sy.0 / c.W.0;
            }
            syy += c.syy.0 - c.sy.0 * c.sy.0 / c.W.0;
            w += c.W.0;
            n_yr += 1.0;
        }
    }
    Within { a, b, syy, w, n_yr }
}

/// gridBeta (propmarket.ts): the ridge solution of the within-year normal equations.
pub fn grid_beta(ix: &ApprIndex) -> Vec<f64> {
    let n = ix.Szy.len();
    let Within { a, b, .. } = within(ix);
    let mut m: Vec<Vec<f64>> = (0..n).map(|i| {
        // `[...A.slice(i * n, i * n + n), b[i]]`: a short slice makes a short row
        let lo = (i * n).min(a.len());
        let hi = (i * n + n).min(a.len());
        let mut r = a[lo..hi].to_vec();
        r.push(b[i]);
        r
    }).collect();
    let get = |r: &Vec<f64>, j: usize| at(r, j);
    for i in 0..n { let v = get(&m[i], i) + RIDGE; set(&mut m[i], i, v); }
    for c in 0..n {
        let mut p = c;
        for r in c + 1..n { if get(&m[r], c).abs() > get(&m[p], c).abs() { p = r; } }
        m.swap(c, p);
        if get(&m[c], c).abs() < 1e-12 { return vec![0.0; n]; }
        for r in 0..n {
            if r == c { continue; }
            let f = get(&m[r], c) / get(&m[c], c);
            for j in c..=n { let v = get(&m[r], j) - f * get(&m[c], j); set(&mut m[r], j, v); }
        }
    }
    m.iter().enumerate().map(|(i, row)| fixed(clamp(get(row, n) / get(row, i), -2.0, 2.0), 4)).collect()
}

/// `row[j] = v` on a JavaScript array (one past the end appends; further is not reached here).
fn set(r: &mut Vec<f64>, j: usize, v: f64) { if j < r.len() { r[j] = v; } else { r.resize(j, f64::NAN); r.push(v); } }

/// gridS2 (propmarket.ts): a print's scatter about the grid, per unit weight.
fn grid_s2(ix: &ApprIndex, beta: &[f64]) -> f64 {
    let Within { a, b, syy, w, n_yr } = within(ix);
    let n = beta.len();
    let mut quad = 0.0;
    for i in 0..n { for j in 0..n { quad += beta[i] * at(&a, i * n + j) * beta[j]; } }
    let ss = max(0.0, syy - 2.0 * dot(beta, &b) + quad);
    let dof = max(0.0, w - n_yr - n as f64);
    let s2 = (ix.s0.0 * ix.n0.0 + (if dof > 0.0 { ss } else { 0.0 })) / (ix.n0.0 + dof);
    if s2.is_finite() && s2 > 0.0 { s2 } else { f64::NAN }
}

/// gridQ (propmarket.ts): how far the market moves in a year, off the record of year means.
fn grid_q(ix: &ApprIndex, beta: &[f64], s2: f64, q0: f64) -> f64 {
    let (mut acc, mut n) = (0.0, 0.0);
    let ys = &ix.yrs;
    for i in 1..ys.len() {
        let (a, c) = (&ys[i - 1], &ys[i]);
        if c.yr.0 != a.yr.0 + 1.0 || !(a.W.0 >= MIN_EVIDENCE) || !(c.W.0 >= MIN_EVIDENCE) { continue; }
        let ya = (a.sy.0 - dot(beta, &nums(&a.sz))) / a.W.0;
        let yc = (c.sy.0 - dot(beta, &nums(&c.sz))) / c.W.0;
        acc += (yc - ya) * (yc - ya) - (if s2.is_finite() { s2 / a.W.0 + s2 / c.W.0 } else { 0.0 });
        n += 1.0;
    }
    (Q_PRIOR_YRS * q0 * q0 + max(0.0, acc)) / (Q_PRIOR_YRS + n)
}

/// landS2 (propmarket.ts): a land print's scatter, read off the tape's own window when it has the evidence.
pub(super) fn land_s2(s: &GameState, ix: &ApprIndex, beta: &[f64]) -> f64 {
    let pooled = grid_s2(ix, beta);
    let month = s.month.0;
    let tape: Vec<&GameStateLandTapeItem> = s.landTape.as_ref().map_or(Vec::new(), |t| t.iter().filter(|p| p.m.0 > month - TAPE_MONTHS).collect());
    let mut tw = 0.0;
    for p in &tape { tw += p.w.0; }
    if tw < MIN_EVIDENCE { return pooled; }
    let r: Vec<(f64, f64)> = tape.iter().map(|p| (log(p.L.0) - dot(beta, &z_land(p)), p.w.0)).collect();
    let mid = w_median(&r, 0.5);
    let dev: Vec<(f64, f64)> = r.iter().map(|q| ((q.0 - mid).abs(), q.1)).collect();
    let mad = w_median(&dev, 0.5);
    let w_typ = w_median(&tape.iter().map(|p| (p.w.0, 1.0)).collect::<Vec<_>>(), 0.5);
    let k = 1.4826 * mad;
    let s2 = k * k * w_typ;
    if s2.is_finite() && s2 > 0.0 { s2 } else { pooled }
}

/// tickLandRead (propmarket.ts): the texture level, read off the land tape, monthly.
pub fn tick_land_read(s: &mut GameState) {
    let month = s.month.0;
    let tape: Vec<GameStateLandTapeItem> = s.landTape.as_ref().map_or(Vec::new(), |t| t.iter().filter(|p| p.m.0 >= month - TAPE_MONTHS && p.m.0 < month + 1.0).cloned().collect());
    let evidence = |xs: &[&GameStateLandTapeItem]| { let mut a = 0.0; for p in xs { a += p.w.0; } a >= MIN_EVIDENCE };
    let mut win = 0.0;
    let mut sel: Vec<&GameStateLandTapeItem> = Vec::new();
    for w in [12.0, 24.0, 36.0] {
        let in_w: Vec<&GameStateLandTapeItem> = tape.iter().filter(|p| p.m.0 > month - w).collect();
        let sales: Vec<&GameStateLandTapeItem> = in_w.iter().copied().filter(|p| matches!(p.kind, CapPrintKind::T)).collect();
        if evidence(&sales) { sel = sales; win = w; break; }
        if evidence(&in_w) { sel = in_w; win = w; break; }
    }
    land_index(s);
    let (beta, x) = {
        let ix = s.econ.landIx.as_ref().unwrap();
        let beta = grid_beta(ix);
        let q = grid_q(ix, &beta, land_s2(s, ix, &beta), LAND_Q0);
        let ix = s.econ.landIx.as_mut().unwrap();
        ix.P = JsNum(ix.P.0 + q / 12.0);
        (beta, ix.x.0)
    };
    let prev = s.econ.landReadOut.clone();
    let e = &mut s.econ;
    // (in a new town the index is the land prices' own, struck where they are kept: apprmonth::land_price_index)
    let prices = super::apprmonth::index_is_prices(e);
    if win == 0.0 {
        if x.is_finite() && !prices { e.landIdx = JsNum(exp(x)); }
        e.landReadOut = Some(EconLandReadOut { n: JsNum(0.0), win: JsNum(0.0), ageM: JsNum(prev.as_ref().map_or(0.0, |p| p.ageM.0) + 1.0), why: prev.and_then(|p| p.why), raw: None });
        return;
    }
    let raw = w_median(&sel.iter().map(|p| (p.L.0 * exp(-dot(&beta, &z_land(p))), p.w.0)).collect::<Vec<_>>(), 0.5);
    let med = exp(x);
    if !(med > 0.0) || !med.is_finite() { return; }
    let h = &e.history;
    let line = |i: Option<usize>| i.and_then(|i| h.get(i)).map_or(e.landIdx.0, |x| x.landIdx.0);
    let (level, before) = if prices { (e.landIdx.0, line(h.len().checked_sub(2))) } else { (med, e.landIdx.0) };
    let moved = log(level / max(1e-9, before)).abs() >= 0.02 || month % 12.0 == 0.0;
    let open = max(1e-9, line(Some(0)));
    e.landIdx = JsNum(level);
    let count = |k: CapPrintKind| sel.iter().filter(|p| std::mem::discriminant(&p.kind) == std::mem::discriminant(&k)).count() as f64;
    let (trades, bids, surveyed) = (count(CapPrintKind::T), count(CapPrintKind::B), count(CapPrintKind::S));
    let mut wsum = 0.0;
    for p in &sel { wsum += p.w.0; }
    let n = fixed(wsum, 1);
    let age_m = round(w_median(&sel.iter().map(|p| (month - p.m.0, 1.0)).collect::<Vec<_>>(), 0.5));
    let mut out = EconLandReadOut { n: JsNum(n), win: JsNum(win), ageM: JsNum(age_m), why: prev.and_then(|p| p.why), raw: if raw.is_finite() { Some(JsNum(fixed(raw, 4))) } else { None } };
    if moved {
        let plural = |k: f64| if k == 1.0 { "" } else { "s" };
        let mut t = format!("Land: {} lot sale{} in {} months", number_to_string(trades), plural(trades), number_to_string(win));
        if bids != 0.0 { t += &format!(", {} unclosed bid{} at half weight", number_to_string(bids), plural(bids)); }
        if surveyed != 0.0 { t += &format!(", {} broker estimate{} of what land funds and builders would pay", number_to_string(surveyed), plural(surveyed)); }
        t += &format!("; appraisers now value land at {}x its opening level", to_fixed(level / open, 2));
        if raw.is_finite() && !prices { t += &format!(" (the median of these alone {}x)", to_fixed(raw / open, 2)); }
        let mut nm = JsMap::new();
        nm.set("level", JsNum(fixed(level, 4)));
        nm.set("n", JsNum(n));
        nm.set("win", JsNum(win));
        nm.set("trades", JsNum(trades));
        nm.set("bids", JsNum(bids));
        nm.set("surveyed", JsNum(surveyed));
        let mut ev = Ev::new("market.land", t);
        ev.a = Some(WhyEventA::Trade);
        ev.aid = Some("land".into());
        ev.n = Some(nm);
        // `why(s, {...}, [whyNation(s)])`: the nation's entry is made first
        let nat = why_nation(s);
        out.why = Some(JsNum(why(s, ev, &[Some(nat)])));
    }
    s.econ.landReadOut = Some(out);
}

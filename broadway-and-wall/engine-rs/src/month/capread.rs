//! propmarket.ts tickCapRead: what buyers have seen of each submarket
//! (tickLocBeliefs, with value.ts locRiskTable) and each class's cap rate read
//! off the tape (tickCapReadInner: the appraisers' hedonic grid and index).
use crate::fmath::{exp, log, pow};
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{max, round};
use crate::state::types::{ApprIndex, CapPrint, CapPrintKind, CapRead, Econ, EconClassSeenEntry, EconLocRiskEntry, EconLocSeenEntry, GameState, WhyEventA};
use crate::state::{JsMap, JsNum, Nullable};
use super::appr::{js_num, BUILT_CLASSES as K};
use super::market::{clamp, truthy};
use super::tables::{self, CAP_CLASS_WORD, CAP_Q0, CAP_REF_X, HUBER_K, HUBER_PSI2, LOC_MEMORY_M, LOC_YEAR_M, MIN_EVIDENCE, Q_PRIOR_YRS, RIDGE, RISK_PRICE, TAPE_MONTHS};
use super::why::{why, why_nation, Ev};

/// `xs[i]` read as a number: undefined (past the end) is NaN in arithmetic.
fn at(xs: &[JsNum], i: usize) -> f64 { xs.get(i).map_or(f64::NAN, |v| v.0) }
/// `xs[i] = v`: past the end, the holes between read back as null (as NaN does).
fn set_at(xs: &mut Vec<JsNum>, i: usize, v: f64) {
    while xs.len() <= i { xs.push(JsNum(f64::NAN)); }
    xs[i] = JsNum(v);
}
/// `x ** 2`
fn sq(x: f64) -> f64 { pow(x, 2.0) }
/// `+x.toFixed(d)`
fn fixed(x: f64, d: u32) -> f64 { js_num(&to_fixed(x, d)) }

// ---------------------------------------------------------------- value.ts: the price of a submarket's risk

/// locFill (value.ts): how full an exponential memory started from nothing is after `n` entries.
pub fn loc_fill(n: f64) -> f64 { 1.0 - pow(1.0 - 1.0 / LOC_MEMORY_M, max(1.0, n)) }

/// locBandCounts (value.ts): each band's count of annual changes, for a record kept before `nb`.
pub fn loc_band_counts(seen: &EconLocSeenEntry) -> Vec<JsNum> {
    seen.v.iter().map(|v| JsNum(if v.0 > 0.0 { seen.na.0 } else { 0.0 })).collect()
}

/// locMonths (value.ts): the effective sample size of an exponential memory after `n` entries.
pub fn loc_months(n: f64) -> f64 {
    if !(n > 0.0) { return 0.0; }
    let a = 1.0 / LOC_MEMORY_M;
    let q = 1.0 - a;
    sq(1.0 - pow(q, n)) * (1.0 - q * q) / (a * a * (1.0 - pow(q, 2.0 * n)))
}

/// credShrink (value.ts): Buhlmann-Straub credibility toward the class's mean.
fn cred_shrink(x: &[f64], s2: &[f64], w: &[f64], on: &dyn Fn(usize) -> bool) -> Vec<f64> {
    let g = |v: &[f64], j: usize| v.get(j).copied().unwrap_or(f64::NAN);
    let (mut ww, mut mx) = (0.0, 0.0);
    for j in 0..x.len() { if on(j) { ww += g(w, j); mx += g(w, j) * x[j]; } }
    if !(ww > 0.0) { return x.to_vec(); }
    mx /= ww;
    let (mut disp, mut noise) = (0.0, 0.0);
    for j in 0..x.len() { if on(j) { disp += g(w, j) * sq(x[j] - mx); noise += g(w, j) * g(s2, j); } }
    let vhm = (disp - noise) / ww;
    x.iter().enumerate().map(|(j, &v)| {
        if !on(j) { return v; }
        let s = g(s2, j);
        let z = if vhm > 0.0 && s.is_finite() { vhm / (vhm + s) } else { 0.0 };
        z * v + (1.0 - z) * mx
    }).collect()
}

/// trigamma (value.ts): psi'(x), x > 0.
fn trigamma(mut x: f64) -> f64 {
    if !(x > 0.0) { return f64::INFINITY; }
    let mut acc = 0.0;
    while x < 6.0 { acc += 1.0 / (x * x); x += 1.0; }
    let i = 1.0 / x;
    let i2 = i * i;
    acc + i + i2 / 2.0 + i * i2 * (1.0 / 6.0 - i2 * (1.0 / 30.0 - i2 * (1.0 / 42.0 - i2 / 30.0)))
}

/// locRiskTable (value.ts): this month's price of each band's risk, and its growth against the class.
pub fn loc_risk_table(e: &Econ, k: &str) -> Option<EconLocRiskEntry> {
    let seen = e.locSeen.as_ref()?.get(k)?;
    let bk = e.bands.as_ref()?.get(k)?;
    if !(seen.na.0 > 0.0) { return None; }
    let nb: Vec<JsNum> = seen.nb.clone().unwrap_or_else(|| loc_band_counts(seen));
    let stock = &bk.stock;
    let has = |j: usize| at(stock, j) > 0.0 && at(&nb, j) > 0.0;
    let v0: Vec<f64> = seen.v.iter().enumerate().map(|(j, v)| max(0.0, v.0 / loc_fill(at(&nb, j)))).collect();
    let g0: Vec<f64> = seen.g.iter().enumerate().map(|(j, x)| x.0 / loc_fill(at(&nb, j))).collect();
    let mut w = 0.0;
    for b in 0..v0.len() { if at(stock, b) > 0.0 { w += at(stock, b); } }
    if !(w > 0.0) { return None; }
    let cred_of = |j: usize| (at(stock, j) / w) / (at(stock, j) / w + 0.1);
    let h = LOC_YEAR_M;
    let mo: Vec<f64> = nb.iter().map(|n| loc_months(n.0)).collect();
    let wc: Vec<f64> = stock.iter().enumerate().map(|(j, st)| st.0 * cred_of(j)).collect();
    let pos = |j: usize| has(j) && v0[j] > 0.0;
    let lv: Vec<f64> = v0.iter().map(|&v| log(max(v, 5e-324))).collect();
    let s2v: Vec<f64> = mo.iter().map(|&t| trigamma(t * 3.0 * h / (2.0 * h * h + 1.0) / 2.0)).collect();
    let lv1 = cred_shrink(&lv, &s2v, &wc, &pos);
    let (mut vw, mut vbar) = (0.0, 0.0);
    for j in 0..v0.len() { if has(j) { let c = wc.get(j).copied().unwrap_or(f64::NAN); vw += c; vbar += c * v0[j]; } }
    vbar = if vw > 0.0 { vbar / vw } else { 0.0 };
    let s2g: Vec<f64> = mo.iter().map(|&t| if t > 0.0 { vbar * h / t } else { f64::INFINITY }).collect();
    let gr = cred_shrink(&g0, &s2g, &wc, &has);
    let sig: Vec<f64> = lv1.iter().enumerate().map(|(j, &x)| if v0[j] > 0.0 { exp(x).sqrt() * 100.0 } else { 0.0 }).collect();
    let (mut ws, mut ms, mut mg) = (0.0, 0.0, 0.0);
    for j in 0..sig.len() {
        if !has(j) { continue; }
        let wz = at(stock, j) * cred_of(j);
        ws += wz; ms += wz * sig[j]; mg += wz * gr.get(j).copied().unwrap_or(f64::NAN);
    }
    if !(ws > 0.0) { return None; }
    ms /= ws; mg /= ws;
    let one = |xs: &[f64]| {
        let r: Vec<f64> = xs.iter().enumerate().filter(|(j, _)| has(*j)).map(|(_, &x)| x).collect();
        r.iter().all(|&x| x == r[0])
    };
    let flat_s = one(&sig);
    let flat_g = one(&gr);
    Some(EconLocRiskEntry {
        prem: sig.iter().enumerate().map(|(j, &s)| JsNum(if has(j) && !flat_s { cred_of(j) * RISK_PRICE * (s - ms) } else { 0.0 })).collect(),
        g: gr.iter().enumerate().map(|(j, &x)| JsNum(if has(j) && !flat_g { cred_of(j) * (x - mg) } else { 0.0 })).collect(),
    })
}

// ---------------------------------------------------------------- what buyers have seen of a submarket

/// tickLocBeliefs (propmarket.ts): each band's income against the class, a year's change, remembered.
pub fn tick_loc_beliefs(e: &mut Econ) {
    let Some(bands) = e.bands.as_ref() else { return };
    let seen = e.locSeen.get_or_insert_with(JsMap::new);
    let a = 1.0 / LOC_MEMORY_M;
    for k in K {
        let Some(bk) = bands.get(k) else { continue };
        let (mut inc_c, mut st_c) = (0.0, 0.0);
        for b in 0..bk.stock.len() {
            if bk.stock[b].0 > 0.0 { inc_c += at(&bk.rent, b) * at(&bk.occ, b); st_c += bk.stock[b].0; }
        }
        if !(st_c > 0.0) || !(inc_c > 0.0) { continue; }
        let per = inc_c / st_c;
        // the class's own swing (propmarket.ts tickLocBeliefs, value.ts contractRiskPrice)
        {
            let cs_map = e.classSeen.get_or_insert_with(JsMap::new);
            if cs_map.get(k).is_none() { cs_map.set(k, EconClassSeenEntry { r: Vec::new(), g: JsNum(0.0), v: JsNum(0.0), n: JsNum(0.0) }); }
            let cs = cs_map.get_mut(k).unwrap();
            cs.r.push(JsNum(per));
            if cs.r.len() as f64 > LOC_YEAR_M {
                let then = cs.r.remove(0).0;
                let d = crate::fmath::log(per / then);
                if d.is_finite() {
                    cs.n = JsNum(cs.n.0 + 1.0);
                    cs.g = JsNum(cs.g.0 + a * (d - cs.g.0));
                    let dev = d - cs.g.0 / loc_fill(cs.n.0);
                    cs.v = JsNum(cs.v.0 + a * (dev * dev - cs.v.0));
                }
            }
        }
        let rel: Vec<Nullable<JsNum>> = bk.stock.iter().enumerate().map(|(b, st)| {
            if st.0 >= 0.005 * st_c { Nullable::Val(JsNum(max(0.0, at(&bk.rent, b) * at(&bk.occ, b) / st.0) / per)) } else { Nullable::Null }
        }).collect();
        if seen.get(k).is_none() {
            seen.set(k, EconLocSeenEntry {
                r: Vec::new(), g: rel.iter().map(|_| JsNum(0.0)).collect(), v: rel.iter().map(|_| JsNum(0.0)).collect(),
                n: JsNum(0.0), na: JsNum(0.0), nb: Some(rel.iter().map(|_| JsNum(0.0)).collect()),
            });
        }
        let prev = seen.get_mut(k).unwrap();
        if prev.nb.is_none() { prev.nb = Some(loc_band_counts(prev)); }
        prev.n = JsNum(prev.n.0 + 1.0);
        prev.r.push(rel.clone());
        if prev.r.len() as f64 <= LOC_YEAR_M { continue; }
        let then = prev.r.remove(0);
        let d: Vec<Option<f64>> = rel.iter().enumerate().map(|(b, x1)| {
            let x1 = x1.val()?.0;
            let x0 = then.get(b)?.val()?.0;
            let mid = (x1 + x0) / 2.0;
            Some(if mid > 0.0 { (x1 - x0) / mid } else { 0.0 })
        }).collect();
        let mut nb = prev.nb.take().unwrap();
        let (mut v_pool, mut w_pool, mut v_x, mut w_x) = (0.0, 0.0, 0.0, 0.0);
        for b in 0..rel.len() {
            let st = at(&bk.stock, b);
            if !(st > 0.0) { continue; }
            let fb = loc_fill(at(&nb, b));
            if at(&prev.v, b) > 0.0 { v_pool += at(&prev.v, b) / fb * st; w_pool += st; }
            if let Some(db) = d[b] { v_x += sq(db - at(&prev.g, b) / fb) * st; w_x += st; }
        }
        v_pool = if w_pool > 0.0 { v_pool / w_pool } else if w_x > 0.0 { v_x / w_x } else { 0.0 };
        for b in 0..rel.len() {
            let Some(db) = d[b] else { continue };
            let fb = loc_fill(at(&nb, b));
            let nbb = at(&nb, b);
            let eb = db - (if nbb > 0.0 { at(&prev.g, b) / fb } else { 0.0 });
            let sc = max(at(&prev.v, b) / fb, v_pool).sqrt();
            let ec = if sc > 0.0 { clamp(eb, -HUBER_K * sc, HUBER_K * sc) } else { eb };
            let g = at(&prev.g, b);
            set_at(&mut prev.g, b, g + a * ((if nbb > 0.0 { g / fb } else { 0.0 }) + ec - g));
            let v = at(&prev.v, b);
            set_at(&mut prev.v, b, v + a * ((if sc > 0.0 { ec * ec / HUBER_PSI2 } else { ec * ec }) - v));
            set_at(&mut nb, b, nbb + 1.0);
        }
        prev.nb = Some(nb);
        prev.na = JsNum(prev.na.0 + 1.0);
    }
    let mut risk = JsMap::new();
    for k in K { if let Some(t) = loc_risk_table(e, k) { risk.set(k, t); } }
    e.locRisk = Some(risk);
}

// ---------------------------------------------------------------- the appraisers' grid

pub(super) fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut t = 0.0;
    for (i, v) in a.iter().enumerate() { t += v * b.get(i).copied().unwrap_or(f64::NAN); }
    t
}
fn nums(xs: &[JsNum]) -> Vec<f64> { xs.iter().map(|v| v.0).collect() }

/// within (propmarket.ts): the within-year sums, the open year included.
struct Within { a: Vec<f64>, b: Vec<f64>, syy: f64, w: f64, n_yr: f64 }
fn within(ix: &ApprIndex) -> Within {
    let n = ix.Szy.len();
    let mut a = nums(&ix.Szz);
    let mut b = nums(&ix.Szy);
    let (mut syy, mut w, mut n_yr) = (ix.Syy.0, ix.W.0, ix.nYr.0);
    if let Some(c) = ix.cur.as_ref().filter(|c| c.W.0 > 0.0) {
        let cw = c.W.0;
        for i in 0..n {
            for j in 0..n {
                let v = atf(&a, i * n + j) + (at(&c.szz, i * n + j) - at(&c.sz, i) * at(&c.sz, j) / cw);
                set_f(&mut a, i * n + j, v);
            }
            b[i] += at(&c.szy, i) - at(&c.sz, i) * c.sy.0 / cw;
        }
        syy += c.syy.0 - c.sy.0 * c.sy.0 / cw;
        w += cw;
        n_yr += 1.0;
    }
    Within { a, b, syy, w, n_yr }
}
fn atf(xs: &[f64], i: usize) -> f64 { xs.get(i).copied().unwrap_or(f64::NAN) }
fn set_f(xs: &mut Vec<f64>, i: usize, v: f64) { while xs.len() <= i { xs.push(f64::NAN); } xs[i] = v; }

/// gridBeta (propmarket.ts): the ridge solution of the within-year normal equations.
pub(super) fn grid_beta(ix: &ApprIndex) -> Vec<f64> {
    let n = ix.Szy.len();
    let wi = within(ix);
    let mut m: Vec<Vec<f64>> = (0..n).map(|i| {
        let mut row: Vec<f64> = (i * n..i * n + n).map(|j| atf(&wi.a, j)).collect();
        row.push(atf(&wi.b, i));
        row
    }).collect();
    for i in 0..n { m[i][i] += RIDGE; }
    for c in 0..n {
        let mut p = c;
        for r in c + 1..n { if m[r][c].abs() > m[p][c].abs() { p = r; } }
        m.swap(c, p);
        if m[c][c].abs() < 1e-12 { return vec![0.0; n]; }
        for r in 0..n {
            if r == c { continue; }
            let f = m[r][c] / m[c][c];
            for j in c..=n { let x = m[c][j]; m[r][j] -= f * x; }
        }
    }
    m.iter().enumerate().map(|(i, row)| fixed(clamp(row[n] / row[i], -2.0, 2.0), 4)).collect()
}

/// gridS2 (propmarket.ts): a print's scatter about the grid, the opening survey's dispersion as its prior.
pub(super) fn grid_s2(ix: &ApprIndex, beta: &[f64]) -> f64 {
    let wi = within(ix);
    let n = beta.len();
    let mut quad = 0.0;
    for i in 0..n { for j in 0..n { quad += beta[i] * atf(&wi.a, i * n + j) * beta[j]; } }
    let ss = max(0.0, wi.syy - 2.0 * dot(beta, &wi.b) + quad);
    let dof = max(0.0, wi.w - wi.n_yr - n as f64);
    let s2 = (ix.s0.0 * ix.n0.0 + (if dof > 0.0 { ss } else { 0.0 })) / (ix.n0.0 + dof);
    if s2.is_finite() && s2 > 0.0 { s2 } else { f64::NAN }
}

/// gridQ (propmarket.ts): how far the market moves in a year, off the appraisers' record of year means.
fn grid_q(ix: &ApprIndex, beta: &[f64], s2: f64, q0: f64) -> f64 {
    let (mut acc, mut n) = (0.0, 0.0);
    let ys = &ix.yrs;
    for i in 1..ys.len() {
        let (a, c) = (&ys[i - 1], &ys[i]);
        if c.yr.0 != a.yr.0 + 1.0 || !(a.W.0 >= MIN_EVIDENCE) || !(c.W.0 >= MIN_EVIDENCE) { continue; }
        let ya = (a.sy.0 - dot(beta, &nums(&a.sz))) / a.W.0;
        let yc = (c.sy.0 - dot(beta, &nums(&c.sz))) / c.W.0;
        acc += sq(yc - ya) - (if s2.is_finite() { s2 / a.W.0 + s2 / c.W.0 } else { 0.0 });
        n += 1.0;
    }
    (Q_PRIOR_YRS * q0 * q0 + max(0.0, acc)) / (Q_PRIOR_YRS + n)
}

/// zCap (propmarket.ts): a print's columns against the reference building and the survey.
pub(super) fn z_cap(p: &CapPrint) -> [f64; 7] {
    let t = p.kind == CapPrintKind::T;
    [
        p.x.0 .0 - CAP_REF_X[0], p.x.1 .0 - CAP_REF_X[1], p.x.2 .0 - CAP_REF_X[2],
        if p.kind == CapPrintKind::B { 1.0 } else { 0.0 }, if t && p.w.0 >= 1.0 { 1.0 } else { 0.0 }, if t && p.w.0 < 1.0 { 1.0 } else { 0.0 },
        if p.f.is_some_and(|f| truthy(f.0)) { 1.0 } else { 0.0 },
    ]
}

/// netCap (propmarket.ts): a print net of its own location risk (NaN: no evidence).
pub(super) fn net_cap(p: &CapPrint) -> f64 {
    let c = p.c.0 - p.lp.map_or(0.0, |v| v.0);
    if c > 0.5 { c } else { f64::NAN }
}

/// toRef (propmarket.ts): a print restated to the reference building through a grid.
fn to_ref(p: &CapPrint, beta: &[f64]) -> f64 { net_cap(p) * exp(-dot(beta, &z_cap(p))) }

/// wMedian (propmarket.ts): the weighted quantile of the finite values with positive weight.
fn w_median(xs: &[(f64, f64)], q: f64) -> f64 {
    let mut a: Vec<(f64, f64)> = xs.iter().copied().filter(|&(v, w)| v.is_finite() && w > 0.0).collect();
    a.sort_by(|p, r| { let d = p.0 - r.0; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
    if a.is_empty() { return f64::NAN; }
    let mut tot = 0.0;
    for x in &a { tot += x.1; }
    let mut acc = 0.0;
    for x in &a { acc += x.1; if acc >= q * tot { return x.0; } }
    a[a.len() - 1].0
}

/// capIndex (propmarket.ts): a class's index, started from the read it stands at.
pub(super) fn cap_index<'a>(e: &'a mut Econ, tape: &[CapPrint], k: &str) -> &'a mut ApprIndex {
    if e.capIdx.as_ref().and_then(|m| m.get(k)).is_none() {
        // logVar over the class's prints, net of their location risk
        let ls: Vec<f64> = tape.iter().filter(|p| p.k.as_str() == k).map(net_cap).filter(|&x| x > 0.0).map(log).collect();
        let n = ls.len();
        let (v, nn) = if n < 2 { (0.0, 0.0) } else {
            let mut sum = 0.0;
            for x in &ls { sum += x; }
            let mean = sum / n as f64;
            let mut ss = 0.0;
            for x in &ls { ss += sq(x - mean); }
            (ss / (n as f64 - 1.0), n as f64 - 1.0)
        };
        let x = log(e.capRate.get(k).map_or(f64::NAN, |v| v.0));
        let p = if nn != 0.0 { v / (nn + 1.0) } else { CAP_Q0 * CAP_Q0 };
        let ix = ApprIndex {
            nYr: JsNum(0.0), W: JsNum(0.0), Szz: vec![JsNum(0.0); 49], Szy: vec![JsNum(0.0); 7], Syy: JsNum(0.0), cur: None, yrs: Vec::new(),
            x: JsNum(x), P: JsNum(p), s0: JsNum(v), n0: JsNum(nn), r#ref: None,
        };
        e.capIdx.get_or_insert_with(JsMap::new).set(k, ix);
    }
    e.capIdx.as_mut().unwrap().get_mut(k).unwrap()
}

/// decay (propmarket.ts): rounds with no bid fade over about a year. (A null read back is `?? 0`.)
fn decay(x: Option<f64>) -> f64 {
    let x = x.filter(|v| !v.is_nan()).unwrap_or(0.0);
    round(x * 0.92 * 100.0) / 100.0
}

/// tickCapRead (propmarket.ts): what buyers have seen of each submarket, then each class's cap read off the tape.
pub fn tick_cap_read(s: &mut GameState) {
    tick_loc_beliefs(&mut s.econ);
    tick_cap_read_inner(s);
}

fn tick_cap_read_inner(s: &mut GameState) {
    let month = s.month.0;
    let tape: Vec<CapPrint> = s.capTape.clone().unwrap_or_default();
    if s.econ.capRead.is_none() { s.econ.capRead = Some(JsMap::new()); }
    if s.econ.capFit.is_none() { s.econ.capFit = Some(JsMap::new()); }
    for k in K {
        let all: Vec<&CapPrint> = tape.iter().filter(|p| p.k.as_str() == k && p.m.0 >= month - TAPE_MONTHS).collect();
        let (beta, idx, ix_p) = {
            let ix = cap_index(&mut s.econ, &tape, k);
            let beta = grid_beta(ix);
            let s2 = grid_s2(ix, &beta);
            ix.P = JsNum(ix.P.0 + grid_q(ix, &beta, s2, CAP_Q0) / 12.0);
            let idx = fixed(exp(ix.x.0), 3);
            (beta, idx, ix.P.0)
        };
        s.econ.capFit.as_mut().unwrap().set(k, (JsNum(beta[0]), JsNum(beta[1]), JsNum(beta[2])));
        let adj: Vec<JsNum> = beta.iter().map(|&b| JsNum(b)).collect();
        let mut win = 0.0;
        let mut sel: Vec<&CapPrint> = Vec::new();
        for w in [12.0, 24.0, 36.0] {
            sel = all.iter().copied().filter(|p| p.m.0 > month - w).collect();
            let mut tw = 0.0;
            for p in &sel { tw += p.w.0; }
            if tw >= MIN_EVIDENCE { win = w; break; }
        }
        if win == 0.0 && !sel.is_empty() { win = 36.0; }
        let prev = s.econ.capRead.as_ref().unwrap().get(k).cloned();
        if win == 0.0 {
            if idx.is_finite() && idx > 0.0 { s.econ.capRate.set(k, JsNum(idx)); }
            let cr = s.econ.capRate.get(k).map_or(f64::NAN, |v| v.0);
            let read = CapRead {
                n: JsNum(0.0), win: JsNum(0.0), med: JsNum(cr), p25: JsNum(cr), p75: JsNum(cr), raw: None, se: None, adj: Some(adj),
                // `prev.ageM + 1`: a null read back counts as 0
                ageM: JsNum(match &prev { Some(p) => (if p.ageM.0.is_nan() { 0.0 } else { p.ageM.0 }) + 1.0, None => 0.0 }),
                bidAsk: None, debt: None, dDebt: None,
                noBid: JsNum(decay(prev.as_ref().map(|p| p.noBid.0))), trades: JsNum(0.0), why: prev.as_ref().and_then(|p| p.why),
            };
            s.econ.capRead.as_mut().unwrap().set(k, read);
            continue;
        }
        let pts: Vec<(f64, f64)> = sel.iter().map(|p| (to_ref(p, &beta), p.w.0)).collect();
        let raw = w_median(&pts, 0.5);
        let med = idx;
        if !med.is_finite() || !(med > 0.0) { continue; }
        let trades: Vec<&CapPrint> = sel.iter().copied().filter(|p| p.kind == CapPrintKind::T).collect();
        let rd_now = w_median(&sel.iter().filter_map(|p| p.rd.map(|r| (r.0, 1.0))).collect::<Vec<_>>(), 0.5);
        let rd_then = w_median(&all.iter().filter(|p| p.rd.is_some() && p.m.0 <= month - win && p.m.0 > month - win - 12.0)
            .map(|p| (p.rd.unwrap().0, 1.0)).collect::<Vec<_>>(), 0.5);
        let ba: Vec<&CapPrint> = sel.iter().copied().filter(|p| p.ca.is_some()).collect();
        let mut nsum = 0.0;
        for p in &sel { nsum += p.w.0; }
        let ages: Vec<(f64, f64)> = sel.iter().map(|p| (month - p.m.0, 1.0)).collect();
        let mut read = CapRead {
            n: JsNum(fixed(nsum, 1)), win: JsNum(win),
            med: JsNum(fixed(med, 3)), p25: JsNum(fixed(w_median(&pts, 0.25), 3)), p75: JsNum(fixed(w_median(&pts, 0.75), 3)),
            raw: if raw.is_finite() { Some(JsNum(fixed(raw, 3))) } else { None },
            se: Some(JsNum(fixed(med * ix_p.sqrt(), 3))), adj: Some(adj),
            ageM: JsNum(round(w_median(&ages, 0.5))),
            bidAsk: if !ba.is_empty() {
                let v: Vec<(f64, f64)> = ba.iter().map(|p| ((if p.kind == CapPrintKind::B { 2.0 } else { 1.0 }) * (p.c.0 - p.ca.unwrap().0), 1.0)).collect();
                Some(JsNum(fixed(w_median(&v, 0.5), 2)))
            } else { None },
            debt: if rd_now.is_finite() { Some(JsNum(fixed(rd_now, 2))) } else { None },
            dDebt: if rd_now.is_finite() && rd_then.is_finite() { Some(JsNum(fixed(rd_now - rd_then, 2))) } else { None },
            noBid: JsNum(decay(prev.as_ref().map(|p| p.noBid.0))), trades: JsNum(trades.len() as f64), why: None,
        };
        let prev_why = prev.as_ref().and_then(|p| p.why).map(|v| v.0);
        let cap_k = s.econ.capRate.get(k).map_or(f64::NAN, |v| v.0);
        let moved = (med - cap_k).abs() >= 0.05 || !prev_why.is_some_and(truthy) || month % 12.0 == 0.0;
        s.econ.capRate.set(k, read.med);
        if moved {
            let trade_ids: Vec<Option<f64>> = trades.iter().rev().take(3).map(|p| p.why.map(|v| v.0)).collect();
            let rmed = read.med.0;
            let debt_bit = match (read.dDebt, read.debt) {
                (Some(dd), _) if dd.0.abs() >= 0.05 => format!(", buyers' debt cost {}{}pp", if dd.0 >= 0.0 { "+" } else { "" }, to_fixed(dd.0, 1)),
                (_, Some(d)) => format!(", buyers' debt {}%", to_fixed(d.0, 1)),
                _ => String::new(),
            };
            let word = tables::get(CAP_CLASS_WORD, k).unwrap();
            let winw = number_to_string(win);
            let evidence = if !trades.is_empty() {
                format!("{} {} trade{} in {} months", trades.len(), word, if trades.len() == 1 { "" } else { "s" }, winw)
            } else {
                let nb = sel.iter().filter(|p| p.kind == CapPrintKind::B).count();
                let ns = sel.iter().filter(|p| p.kind == CapPrintKind::S).count();
                let parts: Vec<String> = [
                    if nb > 0 { format!("{nb} round{} of bids with no sale", if nb == 1 { "" } else { "s" }) } else { String::new() },
                    if ns > 0 { format!("{ns} broker estimate{}", if ns == 1 { "" } else { "s" }) } else { String::new() },
                ].into_iter().filter(|x| !x.is_empty()).collect();
                format!("no {} trade in {} months; {}", word, winw, parts.join(", "))
            };
            let mut t = format!("{} cap {}%: {}, appraisers read {}%{}{}", word, to_fixed(rmed, 2), evidence, to_fixed(rmed, 1),
                match read.raw { Some(r) => format!(" (the deals alone {}%)", to_fixed(r.0, 1)), None => String::new() }, debt_bit);
            if let Some(b) = read.bidAsk { t.push_str(&format!(", bid-ask {}pp", to_fixed(b.0, 1))); }
            if win > 12.0 { t.push_str("; the market is thin and the evidence is old"); }
            let mut n = JsMap::new();
            n.set("cap", read.med); n.set("n", read.n); n.set("win", JsNum(win)); n.set("trades", JsNum(trades.len() as f64));
            if let Some(d) = read.debt { n.set("debt", d); }
            if let Some(b) = read.bidAsk { n.set("bidAsk", b); }
            let mut ev = Ev::new("market.cap", t);
            ev.a = Some(WhyEventA::Trade);
            ev.aid = Some(k.to_string());
            ev.n = Some(n);
            let mut causes = trade_ids;
            causes.push(Some(why_nation(s)));
            read.why = Some(JsNum(why(s, ev, &causes)));
        } else {
            read.why = prev.as_ref().and_then(|p| p.why);
        }
        s.econ.capRead.as_mut().unwrap().set(k, read);
    }
}

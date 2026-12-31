//! WHO OWNS THE OPENING TOWN (composition.ts; dev.ts openingBuilders): each built deed's shares by kind of owner,
//! the town's target, the firm seats a kind of money gets and the deeds dealt to the parties. Shares are arrays in
//! PARTIES order (FIRM_KINDS then HOLDER_KINDS), the order composition.ts writes them in.
use crate::fmath::log;
use crate::jsnum::{max, min, round};
use crate::month::appr::BUILT_CLASSES;
use crate::month::tables::{self as T, get};
use crate::state::types::Econ;

pub const NF: usize = 8;
pub const NP: usize = 12;
/// PARTIES: the firm kinds, then the holder kinds.
pub fn party_name(i: usize) -> &'static str { if i < NF { T::FIRM_KINDS[i] } else { T::HOLDER_KINDS[i - NF] } }
pub type Shares = [f64; NP];
const SYN: usize = 6;
const PO: usize = 7;
/// composition.ts FAMILY.
fn family(i: usize) -> &'static str { ["reit", "reit", "inst", "inst", "repe", "foreign", "private", "private"][i] }

fn tier_read(pop: f64, col: impl Fn(&[f64]) -> f64) -> f64 {
    let t = T::CBP_TIERS_ALL;
    let mean = |r: &[f64]| r[0] * 1e6 / r[1];
    if pop <= mean(t[0]) { return col(t[0]); }
    for i in 1..t.len() {
        if pop > mean(t[i]) { continue; }
        let u = log(pop / mean(t[i - 1])) / log(mean(t[i]) / mean(t[i - 1]));
        return col(t[i - 1]) + u * (col(t[i]) - col(t[i - 1]));
    }
    col(t[t.len() - 1])
}
/// composition.ts cbpRate.
fn cbp_rate(pop: f64) -> f64 { tier_read(pop, |t| t[2] + t[3]) }
/// composition.ts empShare: the CBP establishments' share of all lessors.
pub fn emp_share(pop: f64) -> f64 {
    let cbp = tier_read(pop, |t| t[2] + t[3] + t[4] + t[5]);
    cbp / (cbp + tier_read(pop, |t| t[6]))
}
/// composition.ts cbpFirms, under the street's most (playerquote.rs firm_most).
pub fn cbp_firms(pop: f64, builders0: f64, most: f64) -> f64 { min(round(cbp_rate(pop) * pop / 1e5), most - builders0) }
/// composition.ts cbecsBand (-1: none).
pub fn cbecs_band(sf: f64) -> i64 { T::CBECS_4B_ROWS.iter().position(|b| sf <= b[0]).map_or(-1, |i| i as i64) }
fn ksv_band(v12: f64) -> Option<usize> { T::KSV9_ROWS.iter().position(|b| v12 < b[0]) }

/// composition.ts shareOf: a deed's shares by kind of owner.
pub fn share_of(k: &str, sf: f64, v12: f64, emp: f64, repe: bool) -> Shares {
    let nan = [f64::NAN; NP];
    let Some(b) = usize::try_from(cbecs_band(sf)).ok().map(|i| T::CBECS_4B_ROWS[i]) else { return nan };
    let (reit, corp, indiv) = (b[1], b[2], b[3]);
    let rci = reit + corp + indiv;
    let np = T::COMP_NP;
    let (p_r, p_c, p_i) = ((1.0 - np) * reit / rci, (1.0 - np) * corp / rci, (1.0 - np) * indiv / rci);
    let co = get(T::CLASS_OCC, k).unwrap_or(f64::NAN);
    let occ_c = min(1.0, T::OCC_SOME_CORP * co);
    let occ_i = min(1.0, T::OCC_SOME_INDIV * co);
    let p_cl = p_c * (1.0 - occ_c);
    let Some(r) = ksv_band(v12).map(|i| T::KSV9_ROWS[i]) else { return nan };
    let (oodl, oodn, repe_v, inst_v, foreign) = (r[1], r[2], r[6], r[7], r[8]);
    let pe = if repe { repe_v } else { 0.0 };
    let t = oodl + oodn + pe + inst_v + foreign;
    let split = |x: &str| get(T::REIT_SPLIT, x).unwrap();
    let inst = p_r * split("private") + p_cl * inst_v / t;
    [
        p_r * split("listed"), p_r * split("nontraded"), inst * (1.0 - T::CORE_OF_INST), inst * T::CORE_OF_INST,
        p_cl * pe / t, p_cl * foreign / t, 0.0, p_cl * (oodn + oodl * emp) / t,
        np, p_c * occ_c + p_i * occ_i, p_i * (1.0 - occ_i), p_cl * oodl * (1.0 - emp) / t,
    ]
}

/// A deed of the town: its bbl, class, gross feet and value.
#[derive(Clone, Debug)]
pub struct Row { pub id: String, pub k: &'static str, pub sf: f64, pub v: f64, pub s: Shares }
pub struct Target { pub emp: f64, pub stock: f64, pub syn_cut: f64, pub value: Shares, pub deeds: Shares, pub rows: Vec<Row> }

/// composition.ts townTarget.
pub fn town_target(deeds: Vec<(String, &'static str, f64, f64)>, pop: f64, dollar_level: f64, repe: bool) -> Target {
    let emp = emp_share(pop);
    let mut rows: Vec<Row> = deeds.into_iter().map(|(id, k, sf, v)| {
        let v12 = v / dollar_level * T::CPI_2012_PER_2024;
        Row { s: share_of(k, sf, v12, emp, repe), id, k, sf, v }
    }).collect();
    let (mut stock, mut po) = (0.0, 0.0);
    for r in &rows { stock += r.v; po += r.v * r.s[PO]; }
    let syn_cut = if po > 0.0 { min(po, T::SYNDICATOR_SHARE * stock) / po } else { 0.0 };
    let (mut value, mut count) = ([0.0; NP], [0.0; NP]);
    for r in rows.iter_mut() {
        r.s[SYN] = r.s[PO] * syn_cut;
        r.s[PO] -= r.s[SYN];
        for p in 0..NP { value[p] += r.v * r.s[p]; count[p] += r.s[p]; }
    }
    Target { emp, stock, syn_cut, value, deeds: count, rows }
}

/// composition.ts apportion: `n` seats over the weights, largest remainders (ties to the larger weight, then key order).
pub fn apportion(n: f64, w: &[f64]) -> Vec<f64> {
    let tot = w.iter().fold(0.0, |a, x| a + x);
    let mut out = vec![0.0; w.len()];
    if !(tot > 0.0) || n <= 0.0 { return out; }
    let q = |i: usize| n * w[i] / tot;
    for i in 0..w.len() { out[i] = q(i).floor(); }
    let mut left = n - out.iter().fold(0.0, |a, x| a + x);
    let frac = |i: usize| q(i) - q(i).floor();
    let mut ix: Vec<usize> = (0..w.len()).collect();
    ix.sort_by(|&a, &b| js_cmp(frac(b) - frac(a), w[b] - w[a]));
    for i in ix {
        if left <= 0.0 { break; }
        out[i] += 1.0; left -= 1.0;
    }
    out
}
/// A JavaScript comparator `x || y` read as an ordering (NaN and 0 fall through, as `||` does).
fn js_cmp(x: f64, y: f64) -> std::cmp::Ordering {
    let d = if x != 0.0 && !x.is_nan() { x } else { y };
    if d > 0.0 { std::cmp::Ordering::Greater } else if d < 0.0 { std::cmp::Ordering::Less } else { std::cmp::Ordering::Equal }
}

/// composition.ts foldShares: a kind with no seat hands its share to a seated sibling, or to the holders.
fn fold_shares(s: &Shares, seats: &[f64]) -> Shares {
    let mut o = *s;
    for k in 0..NF {
        if seats[k] > 0.0 || !(o[k] > 0.0) { continue; }
        match (0..NF).find(|&j| j != k && family(j) == family(k) && seats[j] > 0.0) {
            Some(sib) => o[sib] += o[k],
            None => {
                let h = (NF..NP).fold(0.0, |a, j| a + o[j]);
                for j in NF..NP { o[j] += o[k] * o[j] / h; }
            }
        }
        o[k] = 0.0;
    }
    o
}
/// composition.ts runningQuota: each item to the key furthest behind its running quota.
fn running_quota(items: &[(f64, Vec<f64>)], nk: usize) -> Vec<usize> {
    let mut exp = vec![0.0; nk];
    let mut got = vec![0.0; nk];
    items.iter().map(|(v, s)| {
        let (mut best, mut gap) = (0usize, f64::NEG_INFINITY);
        for k in 0..nk {
            if !(s[k] > 0.0) { continue; }
            let g = exp[k] + v * s[k] - got[k];
            if g > gap { gap = g; best = k; }
        }
        got[best] += v;
        for k in 0..nk { exp[k] += v * s[k]; }
        best
    }).collect()
}
/// composition.ts dealDeeds: each deed's party (index into PARTIES), by bbl.
pub fn deal_deeds(rows: &[Row], seats: &[f64]) -> Vec<(String, usize)> {
    let kinds: Vec<usize> = (0..NF).filter(|&k| seats[k] > 0.0).collect();
    let by_value = |a: &Row, b: &Row| js_cmp(b.v - a.v, 0.0).then_with(|| a.id.cmp(&b.id));
    let mut cells: Vec<(String, Vec<&Row>)> = Vec::new();
    for r in rows {
        let key = format!("{}:{}", cecs(r.sf), r.k);
        match cells.iter_mut().find(|(k, _)| *k == key) { Some(c) => c.1.push(r), None => cells.push((key, vec![r])) }
    }
    let mut out: Vec<(String, usize)> = Vec::new();
    let mut firm_rows: Vec<(&Row, Shares, f64)> = Vec::new();
    for (_, cell) in cells.iter_mut() {
        cell.sort_by(|a, b| by_value(a, b));
        let items: Vec<(&Row, Shares, f64)> = cell.iter().map(|r| {
            let s = fold_shares(&r.s, seats);
            let firm = kinds.iter().fold(0.0, |a, &k| a + s[k]);
            (*r, s, firm)
        }).collect();
        // keys: "firm", then the holder kinds
        let q: Vec<(f64, Vec<f64>)> = items.iter().map(|(r, s, firm)| (r.v, std::iter::once(*firm).chain(s[NF..].iter().copied()).collect())).collect();
        let who = running_quota(&q, 1 + NP - NF);
        for (i, p) in who.into_iter().enumerate() {
            if p == 0 { firm_rows.push(items[i]); } else { out.push((items[i].0.id.clone(), NF + p - 1)); }
        }
    }
    firm_rows.sort_by(|a, b| by_value(a.0, b.0));
    let q: Vec<(f64, Vec<f64>)> = firm_rows.iter().map(|(r, s, firm)| (r.v, kinds.iter().map(|&k| s[k] / firm).collect())).collect();
    let kind = running_quota(&q, kinds.len());
    for (i, k) in kind.into_iter().enumerate() { out.push((firm_rows[i].0.id.clone(), kinds[k])); }
    out
}
/// The cell key's band as `${cbecsBand(sf)}` writes it.
fn cecs(sf: f64) -> String { cbecs_band(sf).to_string() }

/// dev.ts openingBuilders: the builders the town's pipeline keeps busy at the opening.
pub fn opening_builders(e: &Econ) -> f64 {
    let mut sf = 0.0;
    for k in BUILT_CLASSES {
        let bm = get(T::BUILD_MONTHS, k).unwrap();
        sf += max(0.0, e.stock.get(k).map_or(0.0, |v| v.0)) * get(T::COMPLETION_SHARE, k).unwrap() * ((bm[0] + bm[1]) / 2.0) / 12.0;
    }
    max(1.0, (sf / T::SF_UC_PER_ESTAB).ceil())
}

//! WHO A NEW FIRM IS (leasing.ts `pickSector`, `pickName`; plates.ts
//! `drawTenantSf`; streetRolls.ts `formFor`): its trade, its name, the floor
//! it wants. Draws on the "leasing" stream, in the TypeScript's order.
//!
//! THE MONTH'S NAMES IN USE (leasing.ts `NAMES_IN_USE`) are built at the
//! first name drawn in a state's month, from the rolls, the holdings and the
//! seekers as they stand then, and kept up only by the names drawn after.
//! `Names` holds that set; the caller keeps one for the month.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use crate::fmath::{exp, log};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use super::nation::draw;
use super::lanes;
use super::tables as T;

pub fn rng(s: &mut GameState) -> f64 { draw(s, "leasing") }
/// market.ts rrange on the leasing stream
pub fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * rng(s) }

// ---------------------------------------------------------------- the floor a firm wants

/// plates.ts erf (Math.sign: exactly 0 at 0)
fn erf(x: f64) -> f64 {
    let sg = if x > 0.0 { 1.0 } else if x < 0.0 { -1.0 } else { x };
    let ax = x.abs(); let t = 1.0 / (1.0 + 0.3275911 * ax);
    let y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-ax * ax);
    sg * y
}
fn phi(x: f64) -> f64 { 0.5 * (1.0 + erf(x / std::f64::consts::SQRT_2)) }
fn phi_inv(p: f64) -> f64 {
    if !(p > 0.0) { return -8.0; }
    if !(p < 1.0) { return 8.0; }
    let (mut lo, mut hi) = (-8.0f64, 8.0f64);
    for _ in 0..40 { let mid = (lo + hi) / 2.0; if phi(mid) < p { lo = mid; } else { hi = mid; } }
    (lo + hi) / 2.0
}
/// plates.ts sizeScale
pub fn size_scale(score: f64) -> f64 { exp(2.9 * (score - 55.0) / 100.0) }
/// plates.ts drawTenantSf, as the street's month calls it: a plate and a cap no
/// shed's whole-bay rule reaches (`cap > plateSf * 1.05`), which the caller asserts
pub fn draw_tenant_sf(s: &mut GameState, use_: &str, plate_sf: f64, cap: f64, scale: f64) -> f64 {
    if !(cap > 0.0) { return 0.0; }
    if !matches!(use_, "office" | "retail" | "industrial") { return round(min(cap, 900.0)); }
    assert!(!(use_ == "industrial" && cap <= plate_sf * 1.05), "not ported: plates.ts drawTenantSf's whole bay (remnantSf)");
    let d = T::get(T::SIZE_DIST, use_).unwrap();
    let (mu, sigma, floor) = (d[0], d[1], d[2]);
    let sc = max(0.2, scale);
    let pa = phi((log(floor / sc) - mu) / sigma);
    let z = phi_inv(pa + (1.0 - pa) * rng(s));
    let raw = exp(mu + sigma * z) * sc;
    let mut sf = min(cap, max(floor, raw));
    if sf > plate_sf && sf < plate_sf * 1.15 { sf = plate_sf; }
    max(1.0, round(min(cap, sf)))
}

// ---------------------------------------------------------------- a trade and a name

/// market.ts industryPull (the swans' trade wave is 0: SWANS_OFF)
pub fn industry_pull(e: &Econ, k: &str) -> f64 {
    assert!(T::SWANS_OFF, "industryPull: swanTradeWave is ported only with the swans off");
    let mom = e.industryMom.as_ref().and_then(|m| m.get(k)).map_or(0.0, |v| v.0);
    max(0.35, min(1.9, 1.0 + mom * 22.0))
}
fn ind_index(id: &str) -> usize { T::INDUSTRY_IDS.iter().position(|x| *x == id).expect("industry id") }
/// leasing.ts pickSector
pub fn pick_sector(s: &mut GameState, cls: &str) -> &'static str {
    let arr = T::get(T::SECTOR_CLASSES, cls).or_else(|| T::get(T::SECTOR_CLASSES, "office")).unwrap();
    let lq = s.econ.townLQ.as_ref();
    let lq_of = |k: &str| -> f64 {
        let Some(rows) = T::get(T::TRADE_TO_INDUSTRY, cls).and_then(|m| T::get(m, k)).filter(|r| !r.is_empty()) else { return 1.0 };
        let Some(lq) = lq else { return if cls == "industrial" { rows.iter().fold(0.0, |a, r| a + r.1) } else { 1.0 } };
        let (mut w, mut x) = (0.0, 0.0);
        for (id, wt) in rows.iter() { w += wt; x += wt * lq.get(ind_index(id)).map_or(1.0, |v| v.0); }
        if cls == "industrial" { return x; }
        if w > 0.0 { x / w } else { 1.0 }
    };
    let w: Vec<f64> = arr.iter().map(|k| industry_pull(&s.econ, k) * lq_of(k)).collect();
    let tot = w.iter().fold(0.0, |a, b| a + b);
    let mut roll = rng(s) * tot;
    for (i, k) in arr.iter().enumerate() { roll -= w[i]; if roll <= 0.0 { return k; } }
    arr[arr.len() - 1]
}

/// leasing.ts namesFor: every name a trade's patterns make, in a fixed scrambled order
pub fn names_for(sector: &str) -> Vec<String> {
    let pats = T::get(T::FIRM_NAME_PATTERNS, sector).or_else(|| T::get(T::FIRM_NAME_PATTERNS, "design")).unwrap();
    let mut out: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut add = |n: String| { if seen.insert(n.clone()) { out.push(n); } };
    for p in pats.iter() {
        if p.contains("{P}") { for pl in T::FIRM_PLACES { add(p.replacen("{P}", pl, 1)); } continue; }
        for sn in T::FIRM_SURNAMES {
            if !p.contains("{T}") { add(p.replacen("{S}", sn, 1)); continue; }
            for tn in T::FIRM_SURNAMES { if tn != sn { add(p.replacen("{S}", sn, 1).replacen("{T}", tn, 1)); } }
        }
    }
    let key = |n: &str| -> u32 {
        let mut h: u32 = 2166136261;
        for c in n.encode_utf16() { h ^= c as u32; h = h.wrapping_mul(16777619); }
        h ^= h >> 13;
        h.wrapping_mul(0x5bd1e995)
    };
    let mut keyed: Vec<(u32, String)> = out.into_iter().map(|n| (key(&n), n)).collect();
    keyed.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.encode_utf16().cmp(b.1.encode_utf16())));
    keyed.into_iter().map(|(_, n)| n).collect()
}

/// names_for, made once a thread: a trade's list is the tables' alone, and a month draws names in most trades.
fn names_of(sector: &str) -> Rc<Vec<String>> {
    thread_local! { static LISTS: std::cell::RefCell<HashMap<String, Rc<Vec<String>>>> = std::cell::RefCell::new(HashMap::new()); }
    LISTS.with(|l| l.borrow_mut().entry(sector.to_string()).or_insert_with(|| Rc::new(names_for(sector))).clone())
}

/// The month's names in use (leasing.ts namesInUse), built at the first draw; only asked and added to, never walked.
#[derive(Default)]
pub struct Names { used: Option<HashSet<String, crate::fxhash::FxBuild>> }
impl Names {
    fn used(&mut self, s: &GameState) -> &mut HashSet<String, crate::fxhash::FxBuild> {
        self.used.get_or_insert_with(|| {
            // most of them are the street's: copied a run of rolls at a time, shared out
            const RUN: usize = 128;
            let rolls = s.econ.streetRolls.as_ref().map_or(&[][..], |r| &r.0);
            let street = lanes::each(rolls.len().div_ceil(RUN), 1, |c| {
                rolls[c * RUN..].iter().take(RUN).flat_map(|(_, r)| &r.t).map(|t| t.name.clone()).collect::<Vec<String>>()
            });
            let mut set = HashSet::with_capacity_and_hasher(street.iter().map(Vec::len).sum(), Default::default());
            set.extend(street.into_iter().flatten());
            for (_, h) in s.holdings.0.iter() { for t in &h.tenants { set.insert(t.name.clone()); } }
            for k in s.econ.seekers.iter().flatten() { if let Some(t) = k.t.as_ref() { set.insert(t.name.clone()); } }
            set
        })
    }
    /// leasing.ts pickName
    pub fn pick_name(&mut self, s: &mut GameState, sector: &str) -> String {
        let arr = names_of(sector);
        self.used(s);
        let n = arr.len();
        let i0 = ((rng(s) * n as f64).floor() as usize) % n;
        let used = self.used.as_mut().unwrap();
        for k in 0..n {
            let name = &arr[(i0 + k) % n];
            if !used.contains(name) { used.insert(name.clone()); return name.clone(); }
        }
        arr[i0].clone()
    }
}

/// streetRolls.ts formFor: an industry with room on this floor, by its gap, and a trade that does that work
pub fn form_for(s: &mut GameState, k: &str, gap: &[f64]) -> (&'static str, Option<usize>) {
    let u1 = rng(s); let u2 = rng(s);
    let tot = gap.iter().fold(0.0, |a, b| a + b);
    if !(tot > 0.0) { return (pick_sector(s, k), None); }
    let mut x = u1 * tot; let mut ind = gap.len() - 1;
    for (i, g) in gap.iter().enumerate() { x -= g; if x < 0.0 { ind = i; break; } }
    let id = T::INDUSTRY_IDS[ind];
    let mut opts: Vec<(&'static str, f64)> = Vec::new();
    for (sec, list) in T::get(T::TRADE_TO_INDUSTRY, k).unwrap_or(&[]).iter() {
        let tw = list.iter().fold(0.0, |a, r| a + r.1);
        for (j, w) in list.iter() { if *j == id { opts.push((sec, w / max(1e-9, tw))); } }
    }
    if opts.is_empty() { return (pick_sector(s, k), Some(ind)); }
    let ot = opts.iter().fold(0.0, |a, o| a + o.1);
    let mut y = u2 * ot;
    for (sec, w) in &opts { y -= w; if y < 0.0 { return (sec, Some(ind)); } }
    (opts[opts.len() - 1].0, Some(ind))
}

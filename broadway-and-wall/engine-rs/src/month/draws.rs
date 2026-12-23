//! WHO A NEW FIRM IS: its trade, its name, the floor it wants (trades.rs has
//! the trades and the names). Draws on the "leasing" stream.
//!
//! THE MONTH'S NAMES IN USE are built at the first name given in a state's
//! month, from the rolls, the holdings and the seekers as they stand then,
//! and kept up only by the names given after. `Names` holds that set; the
//! caller keeps one for the month.

use std::collections::HashSet;
use crate::fmath::{exp, log};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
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
pub(super) fn phi(x: f64) -> f64 { 0.5 * (1.0 + erf(x / std::f64::consts::SQRT_2)) }
pub(super) fn phi_inv(p: f64) -> f64 {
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

/// The trade of a tenant that comes to one building, not from the street's own count (a letter before opening, a building
/// made to order): drawn from the trades this floor houses by the feet the town needs from each (trades.rs).
pub fn town_trade(s: &mut GameState, k: &str) -> usize {
    let need = super::trades::floor_need(&s.econ, k);
    let mut x = rng(s) * need.iter().fold(0.0, |a, n| a + n);
    for (i, n) in need.iter().enumerate() { x -= n; if x < 0.0 { return i; } }
    T::INDUSTRY_IDS.iter().position(|id| Some(*id) == T::get(T::FLOOR_DEFAULT, k)).unwrap_or(0)
}
/// The broad trade (Sector) of an industry.
pub fn sector_of(ind: usize) -> &'static str { super::trades::floor_line(ind).map_or("design", |r| r.2) }

/// The month's names in use, built at the first name given; only asked and added to, never walked.
#[derive(Default)]
pub struct Names { used: Option<HashSet<String, crate::fxhash::FxBuild>>, streets: Option<Vec<String>> }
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
    /// The next name of this trade (trades.rs trade_name), past any in use and any that is a real company's. The town
    /// counts the names it has given each trade, so a name is never given twice, even when its firm is long gone.
    pub fn pick_name(&mut self, s: &mut GameState, ind: usize) -> String {
        let trade = T::INDUSTRY_IDS[ind];
        self.used(s);
        let (used, streets) = (self.used.as_mut().unwrap(), &mut self.streets);
        let seed = s.seed.0;
        let given = s.econ.namesGiven.get_or_insert_with(JsMap::new);
        let mut n = given.get(trade).map_or(0.0, |v| v.0) as usize;
        let name = loop {
            let name = super::trades::trade_name(seed, trade, n, || streets.get_or_insert_with(street_words));
            n += 1;
            if !used.contains(&name) && !super::trades::REAL_NAMES.contains(&name.as_str()) { break name; }
        };
        given.set(trade, JsNum(n as f64));
        used.insert(name.clone());
        name
    }
}
/// The town's streets, off its lots' addresses and spelled out, for a name whose words have run out.
fn street_words() -> Vec<String> {
    const SHORT: [(&str, &str); 6] = [(" St", " Street"), (" Ave", " Avenue"), (" Sq", " Square"), (" Pl", " Place"), (" Ln", " Lane"), (" Rd", " Road")];
    let full = |x: &str| SHORT.iter().find_map(|(a, b)| x.strip_suffix(a).map(|head| format!("{head}{b}"))).unwrap_or_else(|| x.to_string());
    super::lots::with_parcels(|p| {
        let mut out: Vec<String> = p.0.iter().filter_map(|(_, r)| r.address.split_once(' ').map(|(_, st)| full(st))).collect();
        out.sort();
        out.dedup();
        out
    })
}

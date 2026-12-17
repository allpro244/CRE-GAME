//! products.ts: the site-planned product types (PRODUCT_TYPES, in its key
//! order, which is PRODUCT_KEYS) and the layout arithmetic the land residual
//! reads. Only the fields the land path reads are carried. The land parity
//! test (test/rs-land.mjs) fails if any of them drifts from the TypeScript.

use super::market::{INDUSTRIAL, RETAIL};
use crate::jsnum::{max, min, round};

pub struct Anchor { pub label: &'static str, pub bump_pct: f64, pub n: f64, pub share: f64, pub rent_ratio: f64, pub term_y: f64, pub ti_psf: f64, pub free_m: f64, pub credit: f64 }

pub struct Product {
    pub key: &'static str,
    pub use_: usize,
    pub sf: [f64; 2],
    pub site_ac: Option<[f64; 2]>,
    pub park_per_1000: f64,
    pub stall_sf: f64,
    pub doors_per_10k: f64,
    pub court_sf_per_door: f64,
    pub fixed_paved_sf: f64,
    pub open_share: f64,
    pub shell_psf: f64,
    pub power_psf: f64,
    pub pave_psf: f64,
    pub open_psf: f64,
    pub ti_psf: f64,
    pub lc_pct: f64,
    pub lease_term_y: f64,
    pub anchors: &'static [Anchor],
    pub shop_depth_ft: Option<f64>,
    pub trade_radius_m: Option<f64>,
    pub cap_spread: f64,
    pub build_m: [f64; 2],
}

const fn anchor(label: &'static str, bump_pct: f64, n: f64, share: f64, rent_ratio: f64, term_y: f64, ti_psf: f64, free_m: f64, credit: f64) -> Anchor {
    Anchor { label, bump_pct, n, share, rent_ratio, term_y, ti_psf, free_m, credit }
}

#[allow(clippy::too_many_arguments)]
const fn product(
    key: &'static str, use_: usize, sf: [f64; 2], site_ac: Option<[f64; 2]>, park_per_1000: f64, stall_sf: f64,
    doors_per_10k: f64, court_sf_per_door: f64, fixed_paved_sf: f64, open_share: f64, shell_psf: f64, power_psf: f64,
    pave_psf: f64, open_psf: f64, ti_psf: f64, lc_pct: f64, lease_term_y: f64, anchors: &'static [Anchor],
    shop_depth_ft: Option<f64>, trade_radius_m: Option<f64>, cap_spread: f64, build_m: [f64; 2],
) -> Product {
    Product { key, use_, sf, site_ac, park_per_1000, stall_sf, doors_per_10k, court_sf_per_door, fixed_paved_sf, open_share,
        shell_psf, power_psf, pave_psf, open_psf, ti_psf, lc_pct, lease_term_y, anchors, shop_depth_ft, trade_radius_m, cap_spread, build_m }
}

pub const GROCERY: usize = 5;

pub static PRODUCTS: [Product; 10] = [
    product("pad", RETAIL, [2000.0, 15000.0], Some([0.5, 2.0]), 6.0, 350.0, 0.0, 0.0, 2400.0, 0.25, 240.0, 0.0, 11.0, 3.0, 0.0, 0.04, 15.0,
        &[anchor("single tenant", 2.0, 1.0, 1.0, 1.0, 15.0, 40.0, 3.0, 2.0)], Some(60.0), None, -0.5, [6.0, 9.0]),
    product("strip", RETAIL, [10000.0, 30000.0], None, 4.5, 350.0, 0.0, 0.0, 0.0, 0.2, 165.0, 0.0, 10.0, 3.0, 45.0, 0.06, 5.0,
        &[], Some(60.0), None, 0.4, [9.0, 12.0]),
    product("neighborhood", RETAIL, [30000.0, 125000.0], None, 5.0, 350.0, 0.0, 0.0, 0.0, 0.2, 150.0, 0.0, 10.0, 3.0, 45.0, 0.06, 5.0,
        &[anchor("grocer", 1.0, 1.0, 0.45, 0.5, 20.0, 40.0, 6.0, 2.0)], Some(70.0), Some(4800.0), -0.1, [12.0, 15.0]),
    product("community", RETAIL, [125000.0, 400000.0], None, 4.5, 350.0, 0.0, 0.0, 0.0, 0.2, 140.0, 0.0, 10.0, 3.0, 40.0, 0.06, 5.0,
        &[anchor("junior anchor", 1.5, 3.0, 0.5, 0.6, 12.0, 30.0, 4.0, 1.0)], Some(75.0), Some(8000.0), 0.1, [14.0, 18.0]),
    product("power", RETAIL, [250000.0, 600000.0], None, 5.0, 350.0, 0.0, 0.0, 0.0, 0.2, 125.0, 0.0, 10.0, 3.0, 35.0, 0.06, 5.0,
        &[anchor("big box", 1.5, 4.0, 0.8, 0.55, 10.0, 25.0, 4.0, 2.0)], Some(80.0), Some(12000.0), 0.5, [14.0, 18.0]),
    product("grocery", RETAIL, [12000.0, 70000.0], None, 5.0, 350.0, 0.0, 0.0, 0.0, 0.2, 195.0, 0.0, 10.0, 3.0, 0.0, 0.04, 20.0,
        &[anchor("grocer", 1.0, 1.0, 1.0, 0.5, 20.0, 40.0, 6.0, 2.0)], None, None, -0.5, [9.0, 12.0]),
    product("flex", INDUSTRIAL, [10000.0, 60000.0], None, 2.5, 330.0, 2.0, 840.0, 0.0, 0.25, 105.0, 0.0, 9.0, 3.0, 22.0, 0.05, 4.0,
        &[], None, None, 0.4, [9.0, 12.0]),
    product("shallowbay", INDUSTRIAL, [20000.0, 150000.0], None, 1.5, 330.0, 1.5, 2200.0, 0.0, 0.25, 90.0, 0.0, 11.0, 3.0, 13.0, 0.05, 5.0,
        &[], None, None, -0.2, [8.0, 12.0]),
    product("bulk", INDUSTRIAL, [100000.0, 1000000.0], None, 0.5, 330.0, 1.0, 3100.0, 0.0, 0.28, 72.0, 0.0, 11.0, 3.0, 6.0, 0.04, 7.0,
        &[], None, None, -0.4, [9.0, 14.0]),
    product("manufacturing", INDUSTRIAL, [50000.0, 500000.0], None, 1.0, 330.0, 0.5, 3100.0, 0.0, 0.25, 90.0, 20.0, 11.0, 3.0, 0.0, 0.04, 15.0,
        &[anchor("manufacturer", 3.0, 1.0, 1.0, 1.0, 15.0, 35.0, 3.0, 1.0)], None, None, 0.7, [12.0, 18.0]),
];

pub fn index_of(key: &str) -> Option<usize> { PRODUCTS.iter().position(|p| p.key == key) }

/// The trade-draw radius slot a product reads (Rec::trade_draw).
pub fn radius_slot(r: f64) -> Option<usize> {
    if r == 4800.0 { Some(0) } else if r == 8000.0 { Some(1) } else if r == 12000.0 { Some(2) } else { None }
}

pub fn paved_per_sf(p: &Product) -> f64 {
    (p.park_per_1000 * p.stall_sf) / 1000.0 + (p.doors_per_10k * p.court_sf_per_door) / 10_000.0
}

pub fn fit_coverage(p: &Product, lot_sf: f64) -> f64 {
    if !(lot_sf > 0.0) { return 0.0; }
    max(0.0, (1.0 - p.open_share - p.fixed_paved_sf / lot_sf) / (1.0 + paved_per_sf(p)))
}

#[derive(Clone, Debug)]
pub struct Site { pub gsf: f64, pub coverage: f64, pub paved_sf: f64, pub open_sf: f64,
    /// ProductSite's other fields (the desk's site plan): parking and truck court, stalls and doors, land left over
    pub parking_sf: f64, pub court_sf: f64, pub stalls: f64, pub doors: f64, pub excess_sf: f64 }

pub fn layout(p: &Product, lot_sf: f64, coverage: Option<f64>) -> Option<Site> {
    if !(lot_sf > 0.0) { return None; }
    if let Some(ac) = p.site_ac {
        if lot_sf > ac[1] * 43_560.0 * 1.25 || lot_sf < ac[0] * 43_560.0 * 0.8 { return None; }
    }
    let fit = fit_coverage(p, lot_sf);
    let cov = max(0.0, min(fit, coverage.unwrap_or(fit)));
    let open_sf = round(lot_sf * p.open_share);
    let mut gsf = (min(lot_sf * cov, p.sf[1]) / 100.0).floor() * 100.0;
    let (mut paved_sf, mut parking_sf, mut court_sf, mut stalls, mut doors) = (0.0, 0.0, 0.0, 0.0, 0.0);
    for _ in 0..400 {
        stalls = ((gsf / 1000.0) * p.park_per_1000).ceil();
        doors = ((gsf / 10_000.0) * p.doors_per_10k).ceil();
        parking_sf = stalls * p.stall_sf + p.fixed_paved_sf;
        court_sf = doors * p.court_sf_per_door;
        paved_sf = parking_sf + court_sf;
        if gsf + paved_sf + open_sf <= lot_sf { break; }
        gsf -= 100.0;
    }
    if gsf < p.sf[0] || gsf + paved_sf + open_sf > lot_sf { return None; }
    let excess_sf = max(0.0, round(lot_sf - gsf - paved_sf - open_sf));
    Some(Site { gsf, coverage: gsf / lot_sf, paved_sf, open_sf, parking_sf, court_sf, stalls, doors, excess_sf })
}

pub fn build_months(p: &Product, gsf: f64) -> f64 {
    let t = max(0.0, min(1.0, (gsf - p.sf[0]) / max(1.0, p.sf[1] - p.sf[0])));
    round(p.build_m[0] + (p.build_m[1] - p.build_m[0]) * t)
}

pub fn hard_cost_base(p: &Product, s: &Site) -> f64 {
    s.gsf * (p.shell_psf + p.power_psf) + s.paved_sf * p.pave_psf + s.open_sf * p.open_psf
}

pub fn anchor_share(p: &Product) -> f64 {
    p.anchors.iter().fold(0.0, |a, x| a + x.share)
}

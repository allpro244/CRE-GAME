//! value.ts, market.ts and proforma.ts helpers the land residual reads:
//! rents, scores, vacancy, lease-up, opex, cap rates, the lender's quote.
//! Each function is the TypeScript one of the same name, line for line,
//! with its operations in the same order (floating point is not
//! associative, and the port must match bit for bit).

use super::lot::LotReads;
use super::market::*;
use super::products::PRODUCTS;
use crate::fmath::{exp, log, pow};
use crate::jsnum::{fixed, max, min, round};

// ---------------------------------------------------------------- constants

pub const START_YEAR: f64 = 2000.0;
pub const DEMAND_GAMMA: f64 = 1.05;
pub const CORE_STAIRS_SF: f64 = 360.0;
pub const CORE_LIFT_SF: f64 = 60.0;
pub const REF_PLATE_SF: f64 = 4300.0;
pub const ZONE_FT: f64 = 20.0;
pub const REF_SHOP_DEPTH_FT: f64 = 38.0;
/// PLATE_RENT_BETA (multifamily 0)
pub const PLATE_RENT_BETA: [f64; 4] = [0.07, 0.05, 0.0, 0.08];
pub const COVERAGE_LADDER: [f64; 6] = [0.6, 0.65, 0.7, 0.75, 0.8, 0.85];
/// WHAT HEIGHT COSTS, how much dearer a gross foot gets for each 1% more floors (LAND_VALUE_SOURCES.md 1 and 2).
/// Up to 9 floors 0.10, above it 0.26 for offices, shops and sheds (Ahlfeldt & Barr 2022, worldwide Emporis sample; like for like
/// 0.14 to 0.20, raw US 0.45), climbing from 60 floors to 1.64 at 100 (Ahlfeldt & McMillen 2018, 9 engineering estimates;
/// the climb between is a straight line).
pub const HEIGHT_COST_LOW: f64 = 0.10;
pub const HEIGHT_COST: f64 = 0.26;
pub const HEIGHT_COST_100: f64 = 1.64;
/// Flats, over the change from wood to concrete (construction_type_mult): the consultants who price one flat at each height.
/// Seattle 2024 (BAE) 1.38 from 7 to 30 floors, 1.37 here; Altus 2026 1.11 from 12 floors to 40-60, 1.15 here; Portland 2023
/// 1.19 from 6 to 30. (Finished buildings compared raw give 0.42, with better fitting out mixed in.) They stop at 60 floors:
/// above it the climb to HEIGHT_COST_100 is offices' too.
pub const HEIGHT_COST_FLATS: f64 = 0.10;
/// Rent rises 0.03% for each 1% more floors in a building with a lift (Danton & Himbert's Swiss rents, as Ahlfeldt & Barr
/// quote them; their New York and Chicago offices 0.022 to 0.029 a building).
pub const RENT_BY_FLOOR: f64 = 0.03;
pub const LIFT_FLOORS: f64 = 5.0;
pub const MAX_COVERAGE: [f64; 4] = [0.80, 0.85, 0.70, 0.85];
pub const RETAIL_FLOORS_MAX: f64 = 2.0;
pub const INDUSTRIAL_FLOORS_MAX: f64 = 2.0;
pub const HARD_COST_PSF: [f64; 4] = [254.0, 245.0, 300.0, 100.0];
/// A WIDER BUILDING COSTS LESS A FOOT: less wall for each foot of floor, and the same crane, site and team for more of it.
/// The share a foot's price falls for each 1% more area with the number of floors held: US contracts 1995 to 2004, the
/// average of ten yearly regressions (Loebach, BEA working paper WP2006-7, table 5: offices 0.938, stores 0.908,
/// apartments 0.964, warehouses 0.923 on contract value) [S]. RSMeans' own scale, all buildings together, runs further at
/// the ends: 1.10 at half the usual size, 0.94 at twice it, 0.90 from 3.5 times (2024 size modifiers). Read on the
/// floor plate and not the whole building: height_cost was measured on buildings that grow as they rise, so their total
/// area is already in it.
pub const SIZE_SAVING: [f64; 4] = [0.062, 0.092, 0.036, 0.077];
/// The floor plate HARD_COST_PSF is the price of. RSMeans' models: an 8 floor office of 80,000 sf and 6 floors of flats of
/// 60,000 are 10,000 a floor; its middle industrial building is 21,100 sf. The shop is a small street shop: 245 at 4,000 sf is
/// 209 at 22,000, RSMeans' middle store (210, 2024) [S].
pub const TYPICAL_PLATE_SF: [f64; 4] = [10_000.0, 4_000.0, 10_000.0, 20_000.0];
/// A WAREHOUSE'S SECOND FLOOR: a slab that carries stock, for each foot of the upper floor, and a freight elevator with its
/// stairs, once a building. With the wall the narrower floors add (SIZE_SAVING), the same area on two floors costs 1.34 times
/// one floor's price at 5,000 sf, 1.22 at 10,000 and 1.12 at 50,000, which is where the Iowa (2020), Indiana (2024) and Michigan (2025) assessors' cost manuals put it (0.9 to 1.5, my reading of their
/// tables) [D]; an elevator alone is $64,100 to $114,800 in Iowa's, about $81,000 to $145,000 in 2025. A ramped distribution
/// building runs about 1.8 (Colliers for Metro Vancouver, 2021), on sites near 10 acres that this game does not sell.
/// It was free, so 63% to 100% of new warehouses in the larger towns were built with two (CONSTRUCTION_COST_FINDINGS.md).
pub const STOCK_SLAB_PSF: f64 = 7.0;
pub const FREIGHT_LIFT: f64 = 139_000.0;
pub const SOFT_COST: f64 = 0.16;
pub const CONTINGENCY: f64 = 0.06;
pub const DEV_MARGIN: f64 = 0.17;
pub const PRODUCT_LOT_MIN_SF: f64 = 0.5 * 43_560.0 * 0.8;
pub const LAND_CREDIBILITY: f64 = 3.0;
pub const SPEC_RENT_SLOPE: [f64; 4] = [0.44, 0.30, 0.40, 0.27];
pub const SCORE_LOC_WEIGHT: [f64; 4] = [0.7, 0.8, 0.65, 0.55];
pub const N_BANDS: usize = 10;
/// CONDITION_RENT_MULT and COND_CENTRE, obsolete, worn, standard, good
pub const COND_PTS: [(f64, f64); 4] = [(0.17, 0.62), (0.43, 0.82), (0.65, 1.0), (0.865, 1.2)];
/// LOC_SPREAD: exp, max, min
pub const LOC_SPREAD: [(f64, f64, f64); 4] = [(1.28, 2.20, 0.40), (1.45, 3.10, 0.34), (1.10, 1.95, 0.80), (0.82, 1.55, 0.95)];
/// OPEX_MIX: labour, energy, repairs
pub const OPEX_MIX: [(f64, f64, f64); 4] = [(0.49, 0.25, 0.26), (0.45, 0.25, 0.30), (0.60, 0.22, 0.18), (0.20, 0.15, 0.65)];
/// month/tables.rs OPEX_CONTROLLABLE and OPEX_FIXED, with their sources
pub const OPEX_CONTROLLABLE: [f64; 4] = [9.30, 3.20, 6.21, 0.50];
pub const OPEX_FIXED: [f64; 4] = [0.89, 1.54, 2.01, 0.30];
/// OPS_SERVICE[1].opex, the market service level (types.ts)
pub const SERVICE_MARKET_OPEX: f64 = 1.00;
pub const OPEX_LOC_ELASTICITY: f64 = 0.5;
pub const RECOVERY_RATE: [f64; 4] = [0.08, 1.0, 0.0, 1.0];
pub const MGMT_FEE: f64 = 0.04;
pub const COMMERCIAL_EFFECTIVE: f64 = 0.01809;
pub const ASSESS_RATIO: f64 = 0.70;
pub const MILL_RATE: f64 = COMMERCIAL_EFFECTIVE / ASSESS_RATIO;
pub const TAX_RATE: f64 = MILL_RATE * ASSESS_RATIO;
pub const IDLE_LAND_INS: f64 = 0.001;
pub const PARK_SF_PER_SPACE: f64 = 43_560.0 / 85.0;
pub const PARK_RATE_MO: f64 = 166.26 * (313.7 / 229.6);
pub const PARK_COST_YR: f64 = (436.0 + 400.0) * (313.7 / 292.7);
pub const RENT_BASE_OFFICE: f64 = 28.67;
pub const CAP_BASE_OFFICE: f64 = 8.50;
pub const CITY_STOCK: [f64; 4] = [5e6, 2e6, 7e6, 1.5e6];
pub const OPENING_VAC: [f64; 4] = [0.115, 0.085, 0.045, 0.07];
pub const LEASE_TERM_YR: f64 = 8.0;
pub const TURNOVER_YR: [f64; 4] = [(1.0 / LEASE_TERM_YR) * 0.45, (1.0 / LEASE_TERM_YR) * 0.35, 0.47, (1.0 / LEASE_TERM_YR) * 0.25];
pub const MAKE_READY_M: [f64; 4] = [2.5, 1.5, 0.33, 1.0];
pub const SEARCH_AT_PARITY: [f64; 4] = [0.5698, 0.3962, 0.5470, 0.2790];
pub const LEASE_TERM_M: [f64; 4] = [96.0, 84.0, 12.0, 72.0];
pub const EXCLUSIVE_FEE: f64 = 0.06;
pub const BUILD_MONTHS: [[f64; 2]; 4] = [[12.0, 30.0], [18.0, 28.0], [15.0, 34.0], [12.0, 20.0]];
pub const GC_JOB_SF: f64 = 26_000.0;
pub const MIN_COVERAGE: f64 = 0.6;
pub const CONTRACT_PREMIUM_GMP: f64 = 0.04;
pub const EXTERIOR_CLOSURE_SHARE: f64 = 0.15;
pub const LENDER_MIN_UW_VACANCY: f64 = 0.05;
pub const TAKEOUT_LEASE_M: f64 = 24.0;
pub const DSCR_TAKEOUT: f64 = 1.25;
pub const LAND_ADVANCE: f64 = 0.5;
/// structure.ts
pub const MAX_SLENDERNESS: f64 = 24.0;
pub const FLOOR_HEIGHT_FT: f64 = 12.5;
pub const ABS_MAX_FLOORS_V: f64 = 163.0;
/// The construction lender's desk (proforma.ts constructionDesks, CONSTRUCTION_LENDER)
pub const DESK_SPREAD: f64 = 2.4;
pub const DESK_POINTS: f64 = 0.010;
pub const DESK_SCALE: f64 = 1.0;
pub const DESK_CAP: f64 = 0.70;
pub const DESK_OPEN_SPREAD: f64 = 2.1;

#[inline]
pub fn clamp(v: f64, a: f64, b: f64) -> f64 { max(a, min(b, v)) }
#[inline]
pub fn clamp01(x: f64) -> f64 { max(0.0, min(1.0, x)) }

// ---------------------------------------------------------------- the use mix

/// A UseMix: classes and shares, in the object's key order.
#[derive(Clone, Debug, PartialEq)]
pub struct Mix { pub k: [usize; 4], pub v: [f64; 4], pub n: usize }
impl Mix {
    pub fn one(k: usize) -> Mix { Mix { k: [k, 0, 0, 0], v: [1.0, 0.0, 0.0, 0.0], n: 1 } }
    pub fn empty() -> Mix { Mix { k: [0; 4], v: [0.0; 4], n: 0 } }
    #[inline(always)]
    pub fn get(&self, k: usize) -> Option<f64> { (0..self.n).find(|&i| self.k[i] == k).map(|i| self.v[i]) }
    pub fn set(&mut self, k: usize, v: f64) {
        if let Some(i) = (0..self.n).find(|&i| self.k[i] == k) { self.v[i] = v; } else { self.k[self.n] = k; self.v[self.n] = v; self.n += 1; }
    }
    #[inline(always)]
    pub fn iter(&self) -> impl Iterator<Item = (usize, f64)> + '_ { (0..self.n).map(move |i| (self.k[i], self.v[i])) }
}

/// overMix / blendBy (mix.ts, proforma.ts): the share-weighted mean.
#[inline(always)]
pub fn over_mix(mix: &Mix, mut f: impl FnMut(usize) -> f64) -> f64 {
    let (mut sum, mut w) = (0.0, 0.0);
    for (u, s) in mix.iter() { sum += f(u) * s; w += s; }
    if w > 0.0 { sum / w } else { 0.0 }
}

/// dominantOf (proforma.ts)
#[inline]
pub fn dominant_of(mix: &Mix) -> usize {
    let mut best: Option<usize> = None;
    let mut bv = f64::NEG_INFINITY;
    for (k, v) in mix.iter() { if best.is_none() || v > bv { best = Some(k); bv = v; } }
    best.unwrap_or(OFFICE)
}

/// uses (mix.ts): the mix's classes, largest share first, ties in key order.
pub fn uses(mix: &Mix) -> ([usize; 4], usize) {
    let mut out = [0usize; 4];
    if mix.n == 1 { out[0] = mix.k[0]; return (out, 1); }
    let mut len = 0;
    for (k, v) in mix.iter() {
        let mut j = len;
        out[len] = k; len += 1;
        while j > 0 && v - mix.get(out[j - 1]).unwrap_or(0.0) > 0.0 { out[j] = out[j - 1]; j -= 1; }
        out[j] = k;
    }
    (out, len)
}

// ---------------------------------------------------------------- the as-built record

/// `asBuiltRec` (proforma.ts) over a lot: what the scheme would stand as.
#[derive(Clone, Debug)]
pub struct Built {
    pub class: usize,
    pub mix: Mix,
    pub bldg_area: f64,
    pub floors: f64,
    pub build_spec: f64,
    pub product: Option<usize>,
    pub retail_draw: Option<f64>,
    pub demand: f64,
    pub year_built: f64,
    pub lot_front: f64,
    pub lot_depth: f64,
    /// the share of it that can be let (new_net_share; a standing shell's own)
    pub net: f64,
}

/// The two fields locationRentMult reads, from a lot or a building on it.
#[derive(Clone, Copy, Debug)]
pub struct Loc { pub demand: f64, pub retail_draw: Option<f64> }
impl Rec { pub fn loc(&self) -> Loc { Loc { demand: self.demand, retail_draw: self.retail_draw } } }
impl Built { pub fn loc(&self) -> Loc { Loc { demand: self.demand, retail_draw: self.retail_draw } } }

// ---------------------------------------------------------------- structure.ts

pub fn plate_narrow_ft(plate_sf: f64, front: f64, depth: f64) -> f64 {
    let aspect = if front > 0.0 && depth > 0.0 { max(front, depth) / min(front, depth) } else { 1.0 };
    (max(0.0, plate_sf) / aspect).sqrt()
}

/// THE EDGE OF WHAT HAS BEEN BUILT, not a rule: 24 times as tall as wide (111 West 57th Street) and 163 floors (Burj Khalifa).
/// What stops a building before that is its cost (height_cost, slender_steel_psf), its core (new_net_share), its months
/// (build_months) and the time its own space takes to let.
pub fn physical_max_floors(plate_sf: f64, front: f64, depth: f64) -> f64 {
    if plate_sf < 400.0 { return 1.0; }
    max(1.0, min(ABS_MAX_FLOORS_V, ((MAX_SLENDERNESS / FLOOR_HEIGHT_FT) * plate_narrow_ft(plate_sf, front, depth)).floor()))
}

// ---------------------------------------------------------------- value.ts

pub fn demand_idx(d: f64) -> f64 { pow_memo(max(0.0, d) / 100.0, 1.0 / DEMAND_GAMMA) }

fn vertical_core_sf(plate_sf: f64, floors: f64) -> f64 {
    if !floors.is_finite() { return CORE_STAIRS_SF + CORE_LIFT_SF; }
    let fl = round(floors);
    if fl <= 1.0 { return 0.0; }
    let lift = fl >= 5.0 || (fl >= 3.0 && plate_sf >= 3000.0);
    CORE_STAIRS_SF + if lift { CORE_LIFT_SF } else { 0.0 }
}

pub fn rentable_ratio(plate_sf: f64, floors: f64) -> f64 {
    let core_loss = 0.07 + vertical_core_sf(plate_sf, floors) / max(400.0, plate_sf);
    clamp(1.0 - core_loss, 0.72, 0.92)
}

/// The share of an office floor that lifts, risers and structure take with height, beyond the 7% and the stairs: Davis Langdon's
/// net to gross midpoints to 45 floors, supertall averages above (LAND_VALUE_SOURCES.md, real-world costs).
const TALL_SHARE: [(f64, f64); 10] = [(1.0, 0.0), (3.0, 0.0016), (7.0, 0.037), (15.0, 0.087), (25.0, 0.107), (35.0, 0.132), (45.0, 0.152), (60.0, 0.177), (80.0, 0.197), (100.0, 0.217)];
fn tall_share(fl: f64) -> f64 {
    let p = &TALL_SHARE;
    let last = p[p.len() - 1];
    if fl >= last.0 { return last.1 + (last.1 - p[p.len() - 2].1) / 20.0 * (fl - last.0); }
    let mut i = 1;
    while fl > p[i].0 { i += 1; }
    p[i - 1].1 + (p[i].1 - p[i - 1].1) * (max(fl, 1.0) - p[i - 1].0) / (p[i].0 - p[i - 1].0)
}
/// THE SHARE OF A NEW BUILDING THAT CAN BE LET. It falls with height, with no floor under it: `rentable_ratio` took the same
/// core at 5 floors and at 90. Standing buildings keep the share they were measured at (ParcelRecord.net absent). Flats with a lift
/// let 83% at 8 floors, falling 0.05% for each 1% more.
pub fn new_net_share(plate_sf: f64, floors: f64, flats: f64) -> f64 {
    let fl = round(floors);
    let r = rentable_ratio(plate_sf, fl);
    if !(fl >= LIFT_FLOORS) { return r; }
    if flats > 0.5 { return min(1.0 - 0.07 - (CORE_STAIRS_SF + CORE_LIFT_SF) / max(400.0, plate_sf), 0.83 * by_floor(fl, |t| &t.flats_net, |fl| pow(max(fl, 8.0) / 8.0, -0.05))); }
    let p = max(400.0, plate_sf);
    clamp(1.0 - 0.07 - CORE_STAIRS_SF / p - max(CORE_LIFT_SF / p, tall_share(fl)), 0.0, 0.92)
}
/// AN OFFICE'S RENT IS QUOTED ON ITS RENTABLE FEET: the floor its tenants work on and their share of the lobbies, corridors and
/// washrooms. `new_net_share` leaves all of those out (Davis Langdon measures British net area), so a 40 floor tower let 72% of
/// itself where 750 Third Avenue lets 780,000 to 818,000 feet of 761,384 (NYC Comptroller, Office-to-Residential Conversions in
/// NYC, July 2025). Landlords add 15 to 25% of the working floor in most of the US, 37% in New York (usable over 0.73, same note);
/// this is the least of them. The outside walls stay out (0.92). Flats are let by their own floor alone: 70 to 75% of gross, same note.
pub const OFFICE_LOAD: f64 = 0.15;
/// `new_net_share` with the common floor an office's tenants pay for. (Before the game opens, the old way: opening land prices are on hold.)
pub fn new_rentable_share(plate_sf: f64, floors: f64, mix: &Mix, played: bool) -> f64 {
    let net = new_net_share(plate_sf, floors, flats_share(mix));
    let t: f64 = mix.iter().map(|x| x.1).sum();
    let office = if played && t > 0.0 { mix.get(OFFICE).unwrap_or(0.0) / t } else { 0.0 };
    if office > 0.0 { max(net, min(0.92, net * (1.0 + OFFICE_LOAD * office))) } else { net }
}
pub fn flats_share(mix: &Mix) -> f64 { let t: f64 = mix.iter().map(|x| x.1).sum(); if t > 0.0 { mix.get(MULTIFAMILY).unwrap_or(0.0) / t } else { 0.0 } }

/// `rec.bldgArea || 0`, `rec.floors || 1`: 0 and NaN are falsy.
#[inline]
pub(super) fn or(x: f64, d: f64) -> f64 { if x == 0.0 || x.is_nan() { d } else { x } }

pub fn plate_of(b: &Built) -> f64 {
    if or(b.bldg_area, 0.0) == 0.0 || or(b.floors, 0.0) == 0.0 { return REF_PLATE_SF; }
    b.bldg_area / max(1.0, b.floors)
}

pub fn use_rentable_sf(b: &Built, u: usize) -> f64 {
    let use_sf = or(b.bldg_area, 0.0) * b.mix.get(u).unwrap_or(0.0);
    use_sf * b.net
}

fn zoned_per_sf(depth_ft: f64) -> f64 {
    let d = max(1.0, depth_ft);
    let zoned = min(d, ZONE_FT)
        + 0.5 * min(max(d - ZONE_FT, 0.0), ZONE_FT)
        + 0.25 * min(max(d - 2.0 * ZONE_FT, 0.0), ZONE_FT)
        + 0.125 * max(d - 3.0 * ZONE_FT, 0.0);
    zoned / d
}

fn shop_front_mult(b: &Built) -> Option<f64> {
    if or(b.lot_front, 0.0) == 0.0 || b.lot_front <= 0.0 { return None; }
    let depth = plate_of(b) / b.lot_front;
    let capped = if or(b.lot_depth, 0.0) != 0.0 && b.lot_depth > 0.0 { min(depth, b.lot_depth) } else { depth };
    Some(clamp(zoned_per_sf(capped) / zoned_per_sf(REF_SHOP_DEPTH_FT), 0.3, 1.6))
}

pub fn plate_rent_mult(b: &Built, u: usize) -> f64 {
    let prod = b.product.map(|i| &PRODUCTS[i]);
    let pd = prod.and_then(|p| p.shop_depth_ft);
    if u == RETAIL { if let Some(pd) = pd { if pd != 0.0 { return clamp(zoned_per_sf(pd) / zoned_per_sf(REF_SHOP_DEPTH_FT), 0.3, 1.6); } } }
    if u == INDUSTRIAL && prod.is_some() { return 1.0; }
    if u == RETAIL { if let Some(f) = shop_front_mult(b) { return f; } }
    let up = floor_rent_mult(u, max(1.0, or(b.floors, 1.0)));
    let beta = PLATE_RENT_BETA[u];
    if beta == 0.0 { return up; }
    let p = plate_of(b);
    if p <= 0.0 { return up; }
    up * clamp(1.0 + beta * (log(p / REF_PLATE_SF) / std::f64::consts::LN_2), 0.85, 1.10)
}

/// The floor area a lot may hold to its own size, where something stops it: a landmark keeps what stands. Nothing else does.
pub fn far_limit(r: &Rec) -> f64 { r.frozen_far.unwrap_or(f64::INFINITY) }

/// The opening price stamp's share of the lot's old zoning a building could fill, on the limits the stamp was drawn with
/// (it fades out over the first years of sales).
pub fn envelope_realisation(r: &Rec) -> f64 {
    let far = max(r.far_comm, r.far_res);
    if or(r.lot_area, 0.0) == 0.0 || far <= 0.0 { return 1.0; }
    let mut best = 0.0;
    for cov in COVERAGE_LADDER {
        let plate = r.lot_area * cov;
        let stood = if plate < 400.0 { 1.0 } else { max(1.0, min(90.0, min((12.0 / FLOOR_HEIGHT_FT) * plate_narrow_ft(plate, r.lot_front, r.lot_depth), 1.0 + (plate - 400.0) / 135.0).floor())) };
        let fl = min((far / cov).floor(), stood);
        best = max(best, cov * max(1.0, fl));
    }
    clamp(best / far, 0.30, 1.0)
}

/// WHAT A GROSS FOOT OF THIS USE COSTS TO BUILD, $ at the base index: its frame, its height, how wide its floors are and,
/// for a warehouse, its upper floor. `gsf` is the building's whole area. The steel of a slender tower is the building's and
/// not a use's (slender_steel_psf). Every price of a particular building reads it, but for a site-planned product with its own
/// shell and site prices (products::hard_cost_base): a lot's residual, the Build desk, a
/// competitor's scheme, and what a standing building would cost to replace. Class averages (the Markets page, opening rents,
/// the ground lease climate, what the town spends on building) are the typical building's, HARD_COST_PSF.
pub fn use_cost_psf(u: usize, floors: f64, plate_sf: f64, gsf: f64) -> f64 {
    use_cost_sized(u, floors, size_cost(u, plate_sf), gsf)
}
/// `use_cost_psf`, its floor's `size_cost` at hand.
#[inline]
pub(crate) fn use_cost_sized(u: usize, floors: f64, sized: f64, gsf: f64) -> f64 {
    let c = HARD_COST_PSF[u] * construction_type_mult(u, floors) * height_cost(u, floors) * sized;
    if u == INDUSTRIAL && floors > 1.0 && gsf > 0.0 { c + STOCK_SLAB_PSF * (1.0 - 1.0 / floors) + FREIGHT_LIFT / gsf } else { c }
}
pub fn size_cost(u: usize, plate_sf: f64) -> f64 { if plate_sf > 0.0 { pow_memo(plate_sf / TYPICAL_PLATE_SF[u], -SIZE_SAVING[u]) } else { 1.0 } }

/// What a gross foot costs at this height against 4 floors (flats: against their frame at 8). Every added floor costs more
/// than the last, so cost stops a building where the market does not (tests/height.rs).
pub fn height_cost(u: usize, floors: f64) -> f64 {
    let fl = max(1.0, or(floors, 1.0));
    if u == MULTIFAMILY { by_floor(fl, |t| &t.flats_cost, |fl| height_cost_of(true, fl)) } else { by_floor(fl, |t| &t.cost, |fl| height_cost_of(false, fl)) }
}
fn height_cost_of(flats: bool, fl: f64) -> f64 {
    let e = if flats { HEIGHT_COST_FLATS } else { HEIGHT_COST };
    let from = if flats { 8.0 } else { 9.0 };
    let mut l = if flats { 0.0 } else { HEIGHT_COST_LOW * log(clamp(fl, 4.0, 9.0) / 4.0) };
    if fl > from { l += e * log(min(fl, 60.0) / from); }
    if fl > 60.0 {
        // the elasticity itself climbs in a line from e at 60 floors to HEIGHT_COST_100 at 100
        let slope = (HEIGHT_COST_100 - e) / 40.0;
        let top = min(fl, 100.0);
        l += (e - 60.0 * slope) * log(top / 60.0) + slope * (top - 60.0);
    }
    if fl > 100.0 { l += HEIGHT_COST_100 * log(fl / 100.0); }
    exp(l)
}

/// The height curves at whole floors, each worked out once: a lot's price reads them at every height it tries.
struct ByFloor { cost: [f64; 200], flats_cost: [f64; 200], flats_net: [f64; 200], rent: [f64; 200] }
/// `f(floors)`, from its table where it is a whole number of floors in it.
fn by_floor(floors: f64, table: impl Fn(&ByFloor) -> &[f64; 200], f: impl Fn(f64) -> f64) -> f64 {
    static T: std::sync::OnceLock<ByFloor> = std::sync::OnceLock::new();
    let i = floors as usize;
    if i >= 200 || i as f64 != floors { return f(floors); }
    let at = |f: &dyn Fn(f64) -> f64| std::array::from_fn(|i| f(i as f64));
    table(T.get_or_init(|| ByFloor { cost: at(&|fl| height_cost_of(false, fl)), flats_cost: at(&|fl| height_cost_of(true, fl)), flats_net: at(&|fl| pow(max(fl, 8.0) / 8.0, -0.05)), rent: at(&|fl| pow(fl / LIFT_FLOORS, RENT_BY_FLOOR)) }))[i]
}

/// THE STEEL A SLENDER TOWER ADDS, $ a gross foot at the base index: a cantilever at 40 psf of wind held to height/500 needs
/// 0.0147 x (height/width) cubed pounds a foot; what an ordinary 7 to 1 frame carries is already in height_cost.
/// (Derived, and the $2.00 a pound in place is thinly sourced: LAND_VALUE_SOURCES.md.)
pub fn slender_steel_psf(plate_sf: f64, floors: f64, front: f64, depth: f64) -> f64 {
    let b = plate_narrow_ft(plate_sf, front, depth);
    if !(b > 0.0) { return 0.0; }
    let r = max(0.0, or(floors, 1.0)) * FLOOR_HEIGHT_FT / b;
    2.0 * 0.0147 * max(0.0, r * r * r - 343.0)
}

/// A building's average rent for its height, against a walk-up's.
pub fn floor_rent_mult(u: usize, floors: f64) -> f64 {
    if (u != OFFICE && u != MULTIFAMILY) || !(floors > LIFT_FLOORS) { return 1.0; }
    by_floor(floors, |t| &t.rent, |fl| pow(fl / LIFT_FLOORS, RENT_BY_FLOOR))
}

/// Months to build: the use's own range by height up to 8 floors, then 18 and 0.38 a floor (25 US towers of 33 to 110
/// floors; a Korean regression on 1,159 buildings and a Toronto consultant's rule agree within 5 months from 8 floors).
pub fn build_months(u: usize, floors: f64) -> f64 {
    if floors >= 8.0 && (u == OFFICE || u == MULTIFAMILY) { return 18.0 + 0.38 * floors; }
    let b = BUILD_MONTHS[u];
    b[0] + (b[1] - b[0]) * max(0.0, min(1.0, (floors - 1.0) / 20.0))
}

pub fn construction_type_mult(u: usize, floors: f64) -> f64 {
    if u != MULTIFAMILY { return 1.0; }
    let fl = max(1.0, or(floors, 1.0));
    if fl <= 3.0 { 0.68 } else if fl <= 7.0 { 0.83 } else { 1.0 }
}

pub fn option_beta(sigma: f64, r: f64, delta: f64, tau: f64) -> f64 {
    let a = 0.5 * sigma * sigma;
    let b = r - delta - a;
    let c = r + max(0.0, tau);
    let d = (b * b + 4.0 * a * c).sqrt();
    let den = b + d;
    if den > 1e-12 { (2.0 * c) / den } else { f64::INFINITY }
}

pub struct OptionValue { pub f: f64, pub v_star: f64, pub exercise: bool }

pub fn option_value(v: f64, k: f64, beta: f64) -> OptionValue {
    let finite = beta.is_finite() && beta < 1e6;
    if !(k > 0.0) { return OptionValue { f: max(0.0, v), v_star: 0.0, exercise: v > 0.0 }; }
    if !finite { return OptionValue { f: max(0.0, v - k), v_star: k, exercise: v >= k }; }
    let v_star = (beta / (beta - 1.0)) * k;
    if !(v > 0.0) { return OptionValue { f: 0.0, v_star, exercise: false }; }
    if v >= v_star { return OptionValue { f: v - k, v_star, exercise: true }; }
    OptionValue { f: pow_memo(v / v_star, beta) * (v_star - k), v_star, exercise: false }
}

/// No less than an option held below its trigger is worth, without the power: v over the trigger, multiplied out as often as
/// beta holds a whole number (infinity where `option_value` takes no power, or this says nothing).
pub fn option_most(v: f64, k: f64, beta: f64) -> f64 {
    if !(k > 0.0 && v > 0.0 && beta > 1.0 && beta < 1e6) { return f64::INFINITY; }
    let v_star = (beta / (beta - 1.0)) * k;
    if !(v < v_star) { return f64::INFINITY; }
    let x = v / v_star;
    let (mut most, mut e) = (x, 2.0);
    while e <= beta && e <= 8.0 { most *= x; e += 1.0; }
    most * (v_star - k) * (1.0 + 1e-9)
}

/// The most floors a use's envelope takes at its own coverage, and what each height covers of the lot.
pub fn floors_top(u: usize, far: f64) -> f64 {
    let top = max(1.0, round(far / MAX_COVERAGE[u]));
    if u == RETAIL { min(top.max(RETAIL_FLOORS_MAX), RETAIL_FLOORS_MAX) } else if u == INDUSTRIAL { INDUSTRIAL_FLOORS_MAX } else { top }
}
pub fn coverage_at(u: usize, far: f64, fl: f64) -> f64 { min(far, fl * MAX_COVERAGE[u]) / fl }

/// THE HEIGHT A BUILDER WOULD FIND BY TRYING EVERY FLOOR, in a dozen tries. The ladder it replaces (1, 2, 4, 8, 14 and the top)
/// missed the height that pays on most lots. Within one frame each added floor costs more than the last, so profit climbs to one
/// top and falls: a golden section finds it. What is built changes at 4 and 8 floors for flats (construction_type_mult) and at 5
/// and 8 for offices (a lift, then a tower's programme), so each stretch is searched for itself. So is each side of `bend`, the
/// height whose size the town's own builders are too small to bid on (tender_bend). `at` tells what a height earns (minus infinity where nothing can be built).
pub fn each_likely_height(u: usize, top: f64, bend: f64, at: &mut dyn FnMut(f64) -> f64) {
    let top = max(1.0, top.floor()) as i64;
    let bend = min(bend, 1e6) as i64;
    let frames: &[(i64, i64)] = if u == MULTIFAMILY { &[(1, 3), (4, 7), (8, i64::MAX)] } else { &[(1, 4), (5, 7), (8, i64::MAX)] };
    for &(a, b) in frames {
        if a > top { break; }
        let b = min(b as f64, top as f64) as i64;
        if bend > a && bend <= b { climb(a, bend - 1, at); climb(bend, b, at); } else { climb(a, b, at); }
    }
}
fn climb(lo: i64, hi: i64, at: &mut dyn FnMut(f64) -> f64) {
    let mut seen: [(i64, f64); 40] = [(0, 0.0); 40];
    let mut n = 0;
    let mut f = |x: i64| -> f64 {
        if let Some(s) = seen[..n].iter().find(|s| s.0 == x) { return s.1; }
        let v = at(x as f64);
        if n < seen.len() { seen[n] = (x, v); n += 1; }
        v
    };
    // up in widening steps until it has fallen twice (one fall can be a rounded month or a rounded foot), then in
    let (mut a, mut b, mut top, mut x, mut step, mut falls) = (lo, hi, f64::NEG_INFINITY, lo, 1, 0);
    let mut last = lo;
    loop {
        let v = f(x);
        if v > top || top == f64::NEG_INFINITY { a = if x == lo { lo } else { last }; top = v; falls = 0; b = hi; } else { falls += 1; if falls == 1 { b = x; } }
        if falls == 2 { b = x; break; }
        if x >= hi { break; }
        last = if falls == 0 { x } else { last };
        x = min((x + step) as f64, hi as f64) as i64;
        step *= 2;
    }
    if falls == 0 { b = hi; }
    while b - a > 3 {
        let d = (((b - a) as f64) * 0.381966).round().max(1.0) as i64;
        let (x, y) = (a + d, b - d);
        let (x, y) = if x < y { (x, y) } else { (x, x + 1) };
        // (level means the lot's own tallest building was passed: look lower)
        if f(x) >= f(y) && f(x) > f64::NEG_INFINITY { b = y; } else { a = x; }
    }
    for x in a..=b { f(x); }
}

pub fn queue_factor(m: &Market, u: usize, psf: f64) -> f64 {
    let q = match m.landQueue.as_ref().and_then(|d| d.get(u)) { Some(q) => q, None => return 1.0 };
    if !(psf > 0.0) || q.psf.is_empty() { return 1.0; }
    let n = q.psf.len();
    let ahead;
    if psf >= q.psf[0] { ahead = q.ahead[0]; } else {
        let mut i = 1;
        while i < n && psf < q.psf[i] { i += 1; }
        if i < n {
            let (hi, lo) = (q.psf[i - 1], q.psf[i]);
            let t = if hi > lo { (hi - psf) / (hi - lo) } else { 1.0 };
            ahead = q.ahead[i - 1] + (q.ahead[i] - q.ahead[i - 1]) * t;
        } else {
            let last = q.psf[n - 1];
            let t = if last > 0.0 { min(1.0, (last - psf) / last) } else { 1.0 };
            ahead = q.ahead[n - 1] + (q.total - q.ahead[n - 1]) * t;
        }
    }
    if !(ahead > 0.0) { return 1.0; }
    if !(q.absYr > 0.0) { return 0.0; }
    pow_memo(1.0 + max(0.01, q.r), -ahead / q.absYr)
}

pub fn spec_rent_mult(spec: f64, u: usize) -> f64 { 1.0 + SPEC_RENT_SLOPE[u] * (spec - 0.5) }

pub fn opening_cond_idx(spec: f64) -> f64 {
    let x = max(0.0, min(1.0, spec));
    if x >= 0.5 { 0.90 + 0.09 * x } else { 0.80 + 0.29 * x }
}

pub fn retail_demand_of(l: Loc) -> f64 {
    match l.retail_draw { Some(d) if d > l.demand => d, _ => l.demand }
}

pub fn loc_score_of(l: Loc, cls: usize) -> f64 {
    let dem = if cls == RETAIL { retail_demand_of(l) } else { l.demand };
    max(0.0, min(100.0, dem))
}

/// buildingScore (value.ts) with the condition given, as the land path always gives it.
pub(super) fn building_score(spec: f64, year_built: f64, class: usize, cond_idx: f64, month: f64, vintage: Option<&PerClass<f64>>) -> f64 {
    let structure = 40.0 * max(0.0, min(1.0, spec));
    let condition = 35.0 * max(0.0, min(1.0, (cond_idx - 0.20) / 0.77));
    let year = START_YEAR + (month / 12.0).floor();
    let age = year - or(year_built, year);
    let stock_age = year - vintage.and_then(|v| v.get(class).copied()).unwrap_or(year - 40.0);
    let competitiveness = 25.0 / (1.0 + exp((age - stock_age) / 10.0));
    round(structure + condition + competitiveness)
}

/// A small direct-mapped memo of a pure function of one or two numbers, keyed
/// by their bits: a hit returns exactly what the call would. A lot's schemes
/// ask the same kernels again and again (one lot, the same score, each use
/// and height); profiled, the land path spent 44% of its time in exp and pow
/// recomputing them.
struct Memo<V: Copy, const N: usize> { keys: [(u64, u64); N], vals: [Option<V>; N] }
impl<V: Copy, const N: usize> Memo<V, N> {
    const fn new() -> Self { Memo { keys: [(0, 0); N], vals: [None; N] } }
    #[inline]
    fn get(&mut self, a: f64, b: f64, f: impl FnOnce() -> V) -> V {
        let key = (a.to_bits(), b.to_bits());
        let h = key.0 ^ key.0.rotate_left(23) ^ key.1.rotate_left(41) ^ (key.0 >> 31);
        let i = (h ^ (h >> 17)) as usize % N;
        if let Some(v) = self.vals[i] { if self.keys[i] == key { return v; } }
        let v = f();
        self.keys[i] = key;
        self.vals[i] = Some(v);
        v
    }
}
thread_local! {
    static KERNELS: std::cell::RefCell<Memo<[f64; N_BANDS], 64>> = const { std::cell::RefCell::new(Memo::new()) };
    static POWS: std::cell::RefCell<Memo<f64, 256>> = const { std::cell::RefCell::new(Memo::new()) };
}
/// `pow_memo(x, y)`, remembered (see Memo).
fn pow_memo(x: f64, y: f64) -> f64 { POWS.with(|p| p.borrow_mut().get(x, y, || pow(x, y))) }

fn band_kernel(score: f64) -> [f64; N_BANDS] { KERNELS.with(|k| k.borrow_mut().get(score, 0.0, || band_kernel_of(score))) }
pub(crate) fn band_kernel_of(score: f64) -> [f64; N_BANDS] {
    let mut k = [0.0; N_BANDS];
    for (b, kb) in k.iter_mut().enumerate() {
        let d = (score - (b as f64 * 10.0 + 5.0)) / 7.0;
        *kb = -0.5 * d * d;
    }
    crate::fmath::exp_col(&mut k);
    k
}

pub fn score_vac_of(m: &Market, u: usize, score: f64) -> f64 {
    let fallback = at(&m.streetVac, u).or(at(&m.cityVac, u)).unwrap_or(OPENING_VAC[u]);
    let bk = match m.bands.as_ref().and_then(|d| d.get(u)) { Some(b) => b, None => return fallback };
    let (mut st, mut oc) = (0.0, 0.0);
    let k = band_kernel(score);
    for b in 0..N_BANDS { let w = k[b]; st += w * bk.stock[b]; oc += w * bk.occ[b]; }
    if st > 0.0 { max(0.0, min(0.9, 1.0 - oc / st)) } else { fallback }
}

pub(super) fn score_rent_mult(m: &Market, u: usize, score: f64) -> f64 {
    let bk = match m.bands.as_ref().and_then(|d| d.get(u)) { Some(b) => b, None => return 1.0 };
    let (mut a, mut w) = (0.0, 0.0);
    let k = band_kernel(score);
    let r = bk.read.as_ref().unwrap_or(&bk.rent);
    for b in 0..N_BANDS { let x = k[b] * if bk.stock[b] > 0.0 { 1.0 } else { 0.0 }; a += x * r[b]; w += x; }
    if w > 0.0 { a / w } else { 1.0 }
}

pub(super) fn loc_swing_of(m: &Market, u: usize, loc: f64) -> f64 {
    let lb = match m.locBands.as_ref().and_then(|d| d.get(u)) { Some(b) => b, None => return 1.0 };
    let (mut a, mut w) = (0.0, 0.0);
    let k = band_kernel(loc);
    let r = lb.read.as_ref().unwrap_or(&lb.rent);
    for b in 0..N_BANDS { let x = k[b] * if lb.w[b] > 0.0 { 1.0 } else { 0.0 }; a += x * r[b]; w += x; }
    if w > 0.0 { a / w } else { 1.0 }
}

/// HOW FAR RENTS CLIMB WITH THE PLACE, over the full step the formula charges for it: `by` is the share of the step that leases sign for, `at`
/// the log place the climb turns about, `place` the plate's and the address's multiples together (month/bands.rs `read_climb`).
pub fn climb_mult(by: f64, at: f64, place: f64) -> f64 { if by == 1.0 { 1.0 } else { exp((by - 1.0) * (log(max(1e-6, place)) - at)) } }

pub(super) fn cond_mult_at(idx: f64) -> f64 {
    let pts = COND_PTS;
    if idx <= pts[0].0 { return pts[0].1; }
    for i in 1..pts.len() {
        if idx <= pts[i].0 { let t = (idx - pts[i - 1].0) / (pts[i].0 - pts[i - 1].0); return pts[i - 1].1 + t * (pts[i].1 - pts[i - 1].1); }
    }
    pts[pts.len() - 1].1
}

pub fn location_rent_mult(l: Loc, m: &Market, cls: usize) -> f64 {
    let pivot = at(&m.locIdxMeanBy, cls).or(m.locIdxMean).unwrap_or(0.62);
    let dem = if cls == RETAIL { retail_demand_of(l) } else { l.demand };
    let (e, hi, lo) = LOC_SPREAD[cls];
    // a shop street earns what its walkers bring: no ceiling
    let hi = if cls == RETAIL { f64::INFINITY } else { hi };
    min(hi, max(lo, pow_memo(demand_idx(dem) / pivot, e)))
}

/// marketRentPsfYr (value.ts) of a new building on the lot, of its uses' legs (LotReads::legs).
#[inline]
pub(super) fn rent_of_legs(b: &Built, l: &LotReads, legs: &[super::lot::Leg; 4], rents: &Rents) -> f64 {
    over_mix(&b.mix, |u| legs[u].rent(rents, u) * spec_rent_mult(b.build_spec, u)) * l.cond_mult
}

fn opex_ctrl_idx(cls: usize, m: &Market) -> f64 {
    match &m.opexIdx {
        None => m.costIdx,
        Some(o) => { let (l, e, r) = OPEX_MIX[cls]; l * o.labour + e * o.energy + r * m.costIdx }
    }
}

fn opex_fixed_idx(m: &Market) -> f64 {
    match &m.opexIdx { Some(o) => m.costIdx * exp(o.ins), None => m.costIdx }
}

/// opexPsf(cls, econ, false) at the market service level
pub fn opex_psf(cls: usize, m: &Market) -> f64 {
    OPEX_CONTROLLABLE[cls] * 1.0 * SERVICE_MARKET_OPEX * opex_ctrl_idx(cls, m) + OPEX_FIXED[cls] * opex_fixed_idx(m)
}

/// locOpexMult, from locationRentMult
pub fn loc_opex_mult(loc_rent: f64) -> f64 { pow_memo(loc_rent, OPEX_LOC_ELASTICITY) }

pub fn tax_rate(m: &Market) -> f64 { TAX_RATE * m.taxMult.unwrap_or(1.0) }
pub fn idle_land_carry_rate(m: &Market) -> f64 { tax_rate(m) + IDLE_LAND_INS }

pub fn parking_stalls(area: f64, front: f64, depth: f64) -> f64 {
    // Single loaded module: one 18 ft bay plus a 24 ft aisle. No fractional stalls.
    if front < 24.0 || depth < 18.0 || max(front, depth) < 42.0 { return 0.0; }
    (max(0.0, area) / PARK_SF_PER_SPACE).floor()
}

pub fn interim_use_psf_yr(r: &Rec, m: &Market) -> f64 {
    if !(r.lot_area > 0.0) { return 0.0; }
    if !r.is_land && r.bldg_area > 0.0 { return 0.0; }
    let office = at(&m.effRentIdx, OFFICE).or(m.rentIdx.office).unwrap_or(0.0);
    if !(office > 0.0) { return 0.0; }
    let pivot = at(&m.locIdxMeanBy, OFFICE).or(m.locIdxMean).unwrap_or(0.62);
    let (e, hi, lo) = LOC_SPREAD[OFFICE];
    let cbd = min(hi, max(lo, pow_memo(m.locIdxDevP90.or(m.locIdxMean).unwrap_or(0.62) / max(0.01, pivot), e)));
    let rate_mo = PARK_RATE_MO * (office / RENT_BASE_OFFICE) * location_rent_mult(r.loc(), m, OFFICE) / cbd;
    let fill = r.parking_fill.map(clamp01).unwrap_or_else(|| 1.0 - clamp(at(&m.cityVac, OFFICE).unwrap_or(OPENING_VAC[OFFICE]), 0.0, 1.0));
    let net = rate_mo * 12.0 * fill - PARK_COST_YR * m.costIdx;
    if net > 0.0 { net * parking_stalls(r.lot_area, r.lot_front, r.lot_depth) / r.lot_area } else { 0.0 }
}

/// WHAT A LOT FETCHES FOR A HOUSE WHERE LAND IS CHEAPEST: the least any lot is worth, whatever a builder of offices or flats makes
/// of it. In the cheapest hundredth of US neighbourhoods a quarter acre under a house is valued at 8,200 dollars (16 million
/// appraisals, 53,114 census tracts, 2012 to 2019: Davis, Larson, Oliner & Shui, FHFA Working Paper 19-01, the cross-section
/// file), 5,860 in the dollars of 2000 (CPI-U 172.2 over 241.0). A lot half the size is worth more than half as much: its value
/// rises 0.26% for each 1% more land (the same file, the middle of 2,378 counties). Under 1,000 sf, smaller than the lots in
/// all but a thousandth of those neighbourhoods, a foot is worth no more.
const HOUSE_LOT: f64 = 8_200.0 * 172.2 / 241.0;
const HOUSE_LOT_SF: f64 = 43_560.0 / 4.0;
const HOUSE_LOT_SIZE: f64 = 0.26;
pub fn house_lot_psf(r: &Rec, m: &Market) -> f64 {
    let area = max(1_000.0, r.lot_area);
    HOUSE_LOT * m.cpi.unwrap_or(1.0) * pow_memo(area / HOUSE_LOT_SF, HOUSE_LOT_SIZE) / area
}

pub fn interim_value_psf(r: &Rec, m: &Market) -> f64 {
    let c = interim_use_psf_yr(r, m);
    if !(c > 0.0) { return 0.0; }
    let cap = max(0.5, m.capRate.office.unwrap_or(CAP_BASE_OFFICE)) / 100.0;
    c / (cap + idle_land_carry_rate(m))
}

/// The location premium on a use's yield, read across the bands around the address's score (month/dealview.rs loc_risk_premium).
pub(super) fn loc_risk_prem(m: &Market, l: Loc, k: usize) -> f64 {
    let t = match m.locRisk.as_ref().and_then(|d| d.get(k)) { Some(t) => t, None => return 0.0 };
    let Some(bk) = m.bands.as_ref().and_then(|d| d.get(k)) else { return 0.0 };
    let w = SCORE_LOC_WEIGHT[k];
    let score = w * loc_score_of(l, k) + (1.0 - w) * 50.0;
    if score.is_nan() { return 0.0; }
    let near = band_kernel(score);
    let (mut on, mut prem) = (0.0, 0.0);
    for b in 0..N_BANDS { if bk.stock[b] > 0.0 { on += near[b]; prem += near[b] * t.prem.get(b).copied().unwrap_or(0.0); } }
    if on > 0.0 { prem / on } else { 0.0 }
}

/// capRateFor's fit (value.ts): what a building's place, condition and spec do to its class's cap rate.
pub(super) fn cap_adj(bf: &[f64], demand: f64, q: f64, spec: f64) -> f64 {
    let loc = max(0.0, min(1.0, (100.0 * demand_idx(demand)) / 100.0));
    exp(bf[0] * (loc - 0.5) + bf[1] * (q - 0.6) + bf[2] * (spec - 0.5))
}

pub struct NoiTriple { pub uw: f64, pub bank: f64, pub spec: f64,
    /// the underwritten stack, line by line (value.ts noiLines): rentable, gpr, vacancy, recovered, egi, opex, mgmt, noi
    pub lines: [f64; 8] }

/// devNoiTriple (value.ts)
#[inline]
pub(super) fn dev_noi_triple(b: &Built, l: &LotReads, legs: &[super::lot::Leg; 4], uw: &Rents, own: &Rents, occ_of: impl Fn(usize) -> f64, lender_occ: impl Fn(usize) -> f64) -> NoiTriple {
    let (mut rent_u, mut rec_u, mut rent_b, mut rec_b, mut rent_s, mut rec_s, mut opex) = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
    let (mut gpr, mut rentable) = (0.0, 0.0);
    let (list, n) = uses(&b.mix);
    for &u in &list[..n] {
        let sf = use_rentable_sf(b, u);
        if sf <= 0.0 { continue; }
        let occ = occ_of(u);
        let occ_l = lender_occ(u);
        // opexPsf and locOpexMult read the underwriter's view, whose opex is the market's.
        let op = sf * l.opex(u) * l.loc_opex(u);
        // (LotReads::use_rent, of the same legs)
        let use_rent = |rents: &Rents| legs[u].rent(rents, u) * l.cond_mult * spec_rent_mult(b.build_spec, u);
        let full_u = sf * use_rent(uw);
        let full_b = sf * use_rent(own);
        rent_u += full_u * occ; rent_b += full_b * occ; rent_s += full_b * occ_l;
        gpr += full_u; rentable += sf; opex += op;
        rec_u += op * occ * RECOVERY_RATE[u]; rec_b += op * occ * RECOVERY_RATE[u]; rec_s += op * occ_l * RECOVERY_RATE[u];
    }
    let (egi_u, egi_b, egi_s) = (rent_u + rec_u, rent_b + rec_b, rent_s + rec_s);
    let mgmt = egi_u * MGMT_FEE;
    NoiTriple { uw: egi_u - opex - egi_u * MGMT_FEE, bank: egi_b - opex - egi_b * MGMT_FEE, spec: egi_s - opex - egi_s * MGMT_FEE,
        lines: [rentable, gpr, gpr - rent_u, rec_u, egi_u, opex, mgmt, egi_u - opex - mgmt] }
}

pub fn package_of(m: &Market, k: usize) -> f64 {
    let face = m.rentIdx.get(k).copied().unwrap_or(0.0);
    let eff = at(&m.effRentIdx, k).unwrap_or(face);
    if face > 0.0 { max(0.0, 1.0 - eff / face) } else { 0.0 }
}

// ---------------------------------------------------------------- market.ts

pub fn relet_months(k: usize) -> f64 {
    match k { OFFICE => 5.5, INDUSTRIAL => 2.5, MULTIFAMILY => 1.0, _ => 3.5 }
}

pub fn turnover_yr(m: &Market, k: usize) -> f64 {
    match at(&m.turnMeas, k) { Some(v) if v > 0.0 => v, _ => TURNOVER_YR[k] }
}

fn relet_lag(m: &Market, k: usize) -> f64 {
    let (stock, occupied) = match (&m.stock, &m.occupied) { (Some(s), Some(o)) => (s, o), _ => return 1.0 };
    let stk = max(1.0, stock.get(k).copied().unwrap_or(0.0));
    let occ = max(0.0, occupied.get(k).copied().unwrap_or(0.0));
    let movers = occ * (turnover_yr(m, k) / 12.0);
    let unhoused = max(0.0, at(&m.pool, k).unwrap_or(occ) - occ);
    let dark = max(0.0, at(&m.darkSf, k).unwrap_or(0.0));
    let housable = max(0.0, stock.get(k).copied().unwrap_or(0.0) - dark);
    let vacant = max(stk * 0.001, housable - occ);
    let theta = max(1e-9, (movers + unhoused) / vacant);
    let d0 = relet_months(k);
    let dm = min(d0, MAKE_READY_M[k]);
    let search = min(2.0 * (d0 - dm), SEARCH_AT_PARITY[k] * pow_memo(theta, -0.5));
    (dm + search) / d0
}

pub(super) fn between_tenants_sf(occupied: f64, k: usize, m: &Market) -> f64 {
    max(0.0, occupied) * (turnover_yr(m, k) / 12.0) * relet_months(k) * relet_lag(m, k)
}

/// What a use's vacancy is forecast from: what stands, what is on its way, and how fast demand grows.
#[derive(Clone, Copy)]
pub struct Supply { vac_now: f64, stands: bool, stk_now: f64, coming: f64, occ_now: f64, trend: f64 }
impl Supply {
    pub fn of(m: &Market, k: usize, own_filed: f64) -> Supply {
        let vac_now = at(&m.cityVac, k).unwrap_or(OPENING_VAC[k]);
        let stk = at(&m.stock, k).unwrap_or(0.0);
        let stk_now = max(1.0, stk);
        let filed = max(0.0, at(&m.filed, k).unwrap_or(0.0) - own_filed) * at(&m.planRho, k).unwrap_or(1.0);
        Supply { vac_now, stands: !(stk == 0.0 || stk.is_nan()), stk_now, coming: max(0.0, at(&m.pipeline, k).unwrap_or(0.0)) + filed, occ_now: stk_now * (1.0 - vac_now), trend: at(&m.classDrvTrend, k).unwrap_or(0.0) }
    }
    /// forwardVacancy (market.ts), with `extra_sf` more on its way, `months_ahead` from now.
    pub fn forward_vacancy(&self, extra_sf: f64, months_ahead: f64) -> f64 {
        if !self.stands { return self.vac_now; }
        let pipe = self.coming + max(0.0, extra_sf);
        let trend = self.trend * months_ahead * self.occ_now;
        clamp((self.stk_now + pipe - self.occ_now - trend) / (self.stk_now + pipe), 0.0, 1.0)
    }
}

pub(super) fn gross_lettings_mo(m: &Market, u: usize) -> f64 {
    let stk = at(&m.stock, u).unwrap_or(CITY_STOCK[u]);
    let occ = at(&m.occupied, u).unwrap_or_else(|| stk * (1.0 - at(&m.cityVac, u).unwrap_or(OPENING_VAC[u])));
    max(0.0, (occ * turnover_yr(m, u) + at(&m.absorb12, u).unwrap_or(0.0)) / 12.0)
}

/// What a use's new space is let against: the space there is and the feet let a month.
#[derive(Clone, Copy)]
pub struct Letting { space: f64, sublet: f64, a_month: f64, floor: f64 }
impl Letting {
    pub fn of(m: &Market, u: usize) -> Letting {
        let stk = max(1.0, at(&m.stock, u).unwrap_or(CITY_STOCK[u]));
        // SPACE NOBODY CAN RENT COMPETES WITH NOTHING. The room tenants hold and do not need ("sublet") was counted as space a new
        // building lets against, and no firm here can take any of it: offices planned on 32 months to let and were 81% let in 12
        // (FINDINGS_OFFICES.md). (The time before the game opens is lived the old way: opening land prices are on hold.)
        let sublet = if m.tierCtx.as_ref().is_some_and(|t| t.month >= 1.0) { 0.0 } else { max(0.0, at(&m.sublet, u).unwrap_or(0.0)) };
        Letting { space: stk + max(0.0, at(&m.pipeline, u).unwrap_or(0.0)), sublet, a_month: gross_lettings_mo(m, u), floor: relet_months(u) }
    }
    /// leaseUpMonthsOf (market.ts)
    pub fn lease_up_months(&self, own_sf: f64, pre_let: f64, vac: f64) -> f64 {
        let own = max(0.0, own_sf);
        let avail = max(0.0, vac * (self.space + own) + (self.sublet - own * clamp01(pre_let)));
        if !(self.a_month > 0.0) { return if avail > 0.0 { 240.0 } else { self.floor }; }
        max(self.floor, min(240.0, avail / self.a_month))
    }
}

// ---------------------------------------------------------------- the lender

/// bankRatePct(bench, spread) with no relationship terms
fn bank_rate_pct(bench: f64, spread: f64) -> f64 {
    fixed(max(0.05, bench + spread + 0.0 - 0.0 + 0.0), 2)
}

/// A loan on land, or on a building going up: both float over the short rate (month/devdesk.rs construction_spreads).
pub fn construction_rate_pct(m: &Market, land: bool) -> f64 {
    let short = m.shortIndex.or(m.indexRate).unwrap_or(5.4);
    if let Some(b) = m.builder.as_ref().filter(|_| !land) { return bank_rate_pct(short, b.spread); }
    let spread = match &m.desk {
        Some(px) => {
            let loss = if land { px.el.land } else { px.el.construction }.unwrap_or(0.0);
            let cap = if land { px.cap.land } else { px.cap.construction }.unwrap_or(0.0);
            let raw = px.fund + loss + px.opex + cap;
            let floor = px.fund + loss + px.opex;
            max(floor, raw)
        }
        None => DESK_SPREAD,
    };
    bank_rate_pct(short, spread)
}

#[derive(Clone, Copy)]
pub struct Quote { pub rate_pct: f64, /** once the building opens */ pub open_rate_pct: f64, pub ltc_max: f64, pub points: f64, pub open: bool }

pub fn let_on_leases(mix: &Mix) -> f64 { mix.get(OFFICE).unwrap_or(0.0) + mix.get(RETAIL).unwrap_or(0.0) + mix.get(INDUSTRIAL).unwrap_or(0.0) }
/// marketConstructionQuote (proforma.ts deskQuote at the construction lender), of a programme `spec` of which is let on leases
pub fn construction_quote(m: &Market, spec: f64, rate_pct: f64) -> Quote {
    let app = m.constructionAppetite.unwrap_or(1.0);
    let credit = m.creditIdx.unwrap_or(1.0);
    // constructionLtc
    let base_ltc = 0.70 * spec + 0.70 * (1.0 - spec);
    let appk = 0.5 + 0.5 * app;
    let base = max(0.0, min(0.80, base_ltc * 1.0 * appk * credit));
    let (open_spread, points, scale, cap) = m.builder.as_ref().map_or((DESK_OPEN_SPREAD, DESK_POINTS, DESK_SCALE, DESK_CAP), |b| (b.open_spread, b.points, b.scale, b.cap));
    let uncapped = min(cap, base * scale);
    let ltc_max = uncapped;
    let open = app >= 0.12 && ltc_max > 0.02;
    Quote { rate_pct, open_rate_pct: bank_rate_pct(m.indexRate.unwrap_or(5.4), open_spread), ltc_max: fixed(max(0.0, ltc_max), 3), points, open }
}

/// A year's cost of holding the land while it is built on.
pub(super) fn land_carry_rate(m: &Market) -> f64 {
    let idx = m.indexRate.unwrap_or(5.4) / 100.0;
    let land = construction_rate_pct(m, true) / 100.0;
    LAND_ADVANCE * land + (1.0 - LAND_ADVANCE) * idx + idle_land_carry_rate(m)
}
pub fn land_carry_factor(months: f64, m: &Market) -> f64 { land_carry_over(months, land_carry_rate(m)) }
/// (each whole number of months of the first twenty years has a place of its own: a lot's heights ask the same few. Which
/// are kept moves no answer: any other is worked out as asked)
pub fn land_carry_over(months: f64, rate: f64) -> f64 {
    thread_local! { static CARRY: [std::cell::Cell<(u64, f64)>; 20 * 12] = const { [const { std::cell::Cell::new((u64::MAX, 0.0)) }; 20 * 12] }; }
    let at = months as usize;
    let fresh = || pow(1.0 + rate, max(0.0, months) / 12.0) - 1.0;
    if at as f64 != months { return fresh(); }
    CARRY.with(|c| {
        let Some(place) = c.get(at) else { return fresh() };
        // (a rate of these bits is no number, and is never kept)
        let (was, v) = place.get();
        if was == rate.to_bits() && !rate.is_nan() { return v; }
        let v = fresh();
        place.set((rate.to_bits(), v));
        v
    })
}

/// expectedTenderRatio (contractors.ts). `apart`: the log of a size over the one before it, by its place on the board.
#[inline]
pub(super) fn expected_tender_ratio(m: &Market, gsf: f64, apart: impl Fn(usize, f64) -> f64) -> f64 {
    let t = match &m.tenderExp { Some(t) => t, None => return 1.0 };
    let cin = m.costInputIdx.unwrap_or(f64::NAN);
    if !(gsf > 0.0) || !(cin > 0.0) || !(m.costIdx > 0.0) { return 1.0; }
    let load = gsf / GC_JOB_SF;
    let (l, mk) = (&t.loads, &t.markup);
    let mm;
    if load <= l[0] { mm = mk[0]; } else if load >= l[l.len() - 1] { mm = mk[mk.len() - 1]; } else {
        let mut i = 1;
        while l[i] < load { i += 1; }
        let tt = log(load / l[i - 1]) / apart(i, l[i] / l[i - 1]);
        mm = mk[i - 1] + tt * (mk[i] - mk[i - 1]);
    }
    let r = (1.0 + mm) / (m.costIdx / cin);
    if r.is_finite() && r > 0.0 { r } else { 1.0 }
}

/// How finely the height search looks, not a rule of the game: past a bend of `d` a tower's added floors cost `d` less, and take that
/// back as they rise (HEIGHT_COST_FLATS, 0.10), so what lies there is worth about d x d / (2 x 0.10) of the building's cost:
/// half a percent at 0.03.
const BEND_MIN: f64 = 0.03;
/// THE JOB SIZE WHERE THE BID STOPS CLIMBING, gross feet. A job too large for the town's own builders to bond goes to one from out
/// of town, dearer, and from there up a larger job costs no more a foot to have built. So a tower can pay past that size where a
/// building just short of it does not. The struck size where the climb slows the most (in the log of the size, as
/// expected_tender_ratio reads between them); none where that is under BEND_MIN.
pub fn tender_bend(loads: &[f64], markup: &[f64]) -> Option<f64> {
    if markup.len() != loads.len() { return None; }
    let slope = |i: usize| (markup[i] - markup[i - 1]) / log(loads[i] / loads[i - 1]);
    let mut most = (BEND_MIN, None);
    for i in 1..loads.len().saturating_sub(1) {
        let slows = slope(i) - slope(i + 1);
        if slows > most.0 { most = (slows, Some(loads[i] * GC_JOB_SF)); }
    }
    most.1
}

/// underwritingEcon(econ, rentMult): the rents an underwriter believes.
pub fn underwriting_rents(m: &Market, rent_mult: f64) -> Rents {
    let mut r = Rents::of(m);
    for u in 0..4 {
        let exp_ = at(&m.rentExp, u);
        let idx = m.rentIdx.get(u).copied();
        let truthy = |x: Option<f64>| matches!(x, Some(v) if v != 0.0 && !v.is_nan());
        let belief = if truthy(exp_) && truthy(idx) { clamp(exp_.unwrap() / idx.unwrap(), 0.55, 1.75) } else { 1.0 };
        let k = belief * rent_mult;
        if let Some(v) = r.rent[u] { r.rent[u] = Some(v * k); }
        if let Some(e) = r.eff.as_mut() { if let Some(v) = e[u] { e[u] = Some(v * k); } }
    }
    r
}

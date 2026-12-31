//! WHAT EVERY SCHEME ON ONE LOT READS ALIKE. A lot's price tries some forty heights and products on the same lot and the
//! same market, and most of what a pro forma reads (the street's rent, the running costs, the lender's rate) is the same
//! for all of them. Each is worked out when the first scheme asks, by value.rs's own function, and kept for the rest: the
//! number is the function's, bit for bit.

use std::cell::Cell;
use super::market::{Market, Rents};
use super::value::*;
use crate::jsnum::{max, min};

/// What one use of one building on the lot rents by, against any rents: the reads `leg_rent` multiplies the index by.
#[derive(Clone, Copy, Default)]
pub struct Leg { plate: f64, loc_rent: f64, swing: f64, climb: f64 }
impl Leg {
    #[inline(always)]
    pub fn rent(&self, rents: &Rents, u: usize) -> f64 {
        let idx = rents.eff.as_ref().and_then(|e| e[u]).or(rents.rent[u]).unwrap_or(0.0);
        idx * self.plate * self.loc_rent * (self.swing * self.climb)
    }
}
/// A number kept with what it was worked out from, by its bits.
type Kept<K = ()> = Cell<Option<(K, f64)>>;
#[inline]
fn kept<K: Copy + PartialEq>(at: &Kept<K>, k: K, f: impl FnOnce() -> f64) -> f64 {
    if let Some((was, v)) = at.get() { if was == k { return v; } }
    let v = f();
    at.set(Some((k, v)));
    v
}
#[inline]
fn once<T: Copy>(at: &Cell<Option<T>>, f: impl FnOnce() -> T) -> T {
    if let Some(v) = at.get() { return v; }
    let v = f();
    at.set(Some(v));
    v
}

pub struct LotReads<'a> {
    pub m: &'a Market,
    pub loc: Loc,
    /// the owner's own feet already filed there, by use (Rec.filed_own)
    pub filed_own: [f64; 4],
    spec: f64,
    /// the opening condition index the rents are read at
    pub open_idx: f64,
    /// what that condition makes of a rent
    pub cond_mult: f64,
    // by use
    size: [Kept<u64>; 4],
    loc_rent: [Kept; 4], loc_opex: [Kept; 4], opex: [Kept; 4], turning: [Kept; 4], ground: [Kept; 4],
    supply: [Cell<Option<Supply>>; 4], letting: [Cell<Option<Letting>>; 4], plate: [Kept<(u64, u64, Option<usize>)>; 4],
    // by use, then by the building's class
    swing: [[Kept; 4]; 4], climb: [Kept<u64>; 4], vac: [[Kept; 4]; 4],
    // by the building's class
    building: [Kept; 4], cap_adj: [Kept; 4], cap_risk: [Kept; 4],
    /// by the place in the tender board's sizes: the log of that size over the one before
    sizes_apart: [Kept; 16],
    build_rate: Kept, land_rate: Kept, quote: Cell<Option<(u64, Quote)>>,
}
impl<'a> LotReads<'a> {
    /// `loc`: the lot's own, or a product's trade draw on it. `spec`: the building's.
    pub fn new(m: &'a Market, loc: Loc, filed_own: [f64; 4], spec: f64) -> LotReads<'a> {
        let open_idx = opening_cond_idx(spec);
        LotReads {
            m, loc, filed_own, spec, open_idx, cond_mult: cond_mult_at(open_idx), size: Default::default(), sizes_apart: Default::default(),
            loc_rent: Default::default(), loc_opex: Default::default(), opex: Default::default(), turning: Default::default(), ground: Default::default(),
            supply: Default::default(), letting: Default::default(), plate: Default::default(), swing: Default::default(), climb: Default::default(), vac: Default::default(),
            building: Default::default(), cap_adj: Default::default(), cap_risk: Default::default(), build_rate: Default::default(), land_rate: Default::default(), quote: Default::default(),
        }
    }
    pub fn loc_rent(&self, u: usize) -> f64 { kept(&self.loc_rent[u], (), || location_rent_mult(self.loc, self.m, u)) }
    pub fn loc_opex(&self, u: usize) -> f64 { kept(&self.loc_opex[u], (), || loc_opex_mult(self.loc_rent(u))) }
    pub fn opex(&self, u: usize) -> f64 { kept(&self.opex[u], (), || opex_psf(u, self.m)) }
    /// The vacancy a full market still has, between tenants.
    pub fn turning(&self, u: usize) -> f64 { kept(&self.turning[u], (), || { let f = between_tenants_sf(1.0, u, self.m); f / (1.0 + f) }) }
    pub fn supply(&self, u: usize) -> Supply { once(&self.supply[u], || Supply::of(self.m, u, self.filed_own[u])) }
    pub fn letting(&self, u: usize) -> Letting { once(&self.letting[u], || Letting::of(self.m, u)) }
    /// size_cost of a floor of this size: most heights tried on a lot have the same one
    #[inline]
    pub fn size_cost(&self, u: usize, plate_sf: f64) -> f64 { kept(&self.size[u], plate_sf.to_bits(), || size_cost(u, plate_sf)) }
    pub fn tender_ratio(&self, gsf: f64) -> f64 {
        expected_tender_ratio(self.m, gsf, |i, r| match self.sizes_apart.get(i) { Some(at) => kept(at, (), || crate::fmath::log(r)), None => crate::fmath::log(r) })
    }
    pub fn ground_floor(&self, u: usize) -> f64 { kept(&self.ground[u], (), || super::ground_floor_value_psf(self, u)) }
    pub fn land_rate(&self) -> f64 { kept(&self.land_rate, (), || land_carry_rate(self.m)) }
    /// marketConstructionQuote (proforma.ts), which reads of a programme only its share let to tenants on leases.
    pub fn quote(&self, mix: &Mix) -> Quote {
        let spec = let_on_leases(mix);
        if let Some((was, q)) = self.quote.get() { if was == spec.to_bits() { return q; } }
        let q = construction_quote(self.m, spec, kept(&self.build_rate, (), || construction_rate_pct(self.m, false)));
        self.quote.set(Some((spec.to_bits(), q)));
        q
    }

    /// overallScore (value.ts) of a new building on the lot.
    fn score(&self, b: &Built, u: usize) -> f64 {
        let w = SCORE_LOC_WEIGHT[u];
        let bs = match &self.m.tierCtx {
            Some(ctx) if or(b.bldg_area, 0.0) != 0.0 => kept(&self.building[b.class], (), || building_score(self.spec, b.year_built, b.class, self.open_idx, ctx.month, ctx.vintage.as_ref())),
            _ => 50.0,
        };
        max(1.0, min(100.0, w * loc_score_of(self.loc, u) + (1.0 - w) * bs))
    }
    // (a building of no feet has another score: none has a pro forma, and none is kept)
    pub fn score_vac(&self, b: &Built, u: usize) -> f64 {
        let vac = || score_vac_of(self.m, u, self.score(b, u));
        if b.bldg_area > 0.0 { kept(&self.vac[u][b.class], (), vac) } else { vac() }
    }
    /// marketLegRentOf (value.ts)
    pub fn leg_rent(&self, b: &Built, rents: &Rents, u: usize) -> f64 { self.leg(b, u).rent(rents, u) }
    #[inline]
    pub fn leg(&self, b: &Built, u: usize) -> Leg {
        let swing = || loc_swing_of(self.m, u, loc_score_of(self.loc, u)) * score_rent_mult(self.m, u, self.score(b, u));
        let swing = if b.bldg_area > 0.0 { kept(&self.swing[u][b.class], (), swing) } else { swing() };
        let plate = kept(&self.plate[u], (b.bldg_area.to_bits(), b.floors.to_bits(), b.product), || plate_rent_mult(b, u));
        let loc_rent = self.loc_rent(u);
        let climb = match self.m.rentClimb.as_ref().and_then(|c| c.get(u)) { Some(c) => kept(&self.climb[u], plate.to_bits(), || climb_mult(c.by, c.at, plate * loc_rent)), None => 1.0 };
        Leg { plate, loc_rent, swing, climb }
    }
    /// The legs of every use of `b`, by use.
    #[inline]
    pub fn legs(&self, b: &Built) -> [Leg; 4] {
        let mut out = [Leg::default(); 4];
        for (u, _) in b.mix.iter() { out[u] = self.leg(b, u); }
        out
    }
    /// useRentPsfYr (value.ts) of a new building on the lot.
    pub fn use_rent(&self, b: &Built, rents: &Rents, u: usize) -> f64 { self.leg_rent(b, rents, u) * self.cond_mult * spec_rent_mult(b.build_spec, u) }
    /// capRateFor (value.ts) of a new building on the lot.
    pub fn cap_rate(&self, b: &Built) -> f64 {
        let m = self.m;
        // blend(rec, econ.capRate) || 6
        let (mut sum, mut w) = (0.0, 0.0);
        for (k, share) in b.mix.iter() {
            if let Some(v) = m.capRate.get(k) { sum += v * share; w += share; }
        }
        let base = or(if w > 0.0 { sum / w } else { 0.0 }, 6.0);
        let cls = b.class;
        let risk = if b.bldg_area > 0.0 { kept(&self.cap_risk[cls], (), || loc_risk_prem(m, self.loc, cls)) } else { 0.0 };
        let bf = match m.capFit.as_ref().and_then(|d| d.get(cls)) { Some(f) => f, None => return clamp(base + risk, 2.0, 20.0) };
        clamp(base * kept(&self.cap_adj[cls], (), || cap_adj(bf, self.loc.demand, self.open_idx, self.spec)) + risk, 2.0, 20.0)
    }
}

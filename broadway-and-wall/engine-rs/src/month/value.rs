//! A BUILDING'S INCOME AND VALUE ON THE TYPED STATE (value.ts): `noiYr`,
//! `capRateFor`, `incomeValueAsIs`, `leaseUpMarkAt`, `landAppraisalFloor` and
//! `assetValue`, the street's value of a parcel. The land under it is the
//! phase-1 kernel's (land.rs); everything else reads the typed state as
//! rent.rs does.

use crate::fmath::{exp, log};
use super::pows::pow;
use crate::jsnum::{max, min, round};
use crate::state::types::{AssetClass, Econ, ParcelRecord};
use crate::land::{land_read, market::Market, Ctx};
use super::{land, lots, rent, econ as mkt};
use super::tables as T;

fn clamp(v: f64, a: f64, b: f64) -> f64 { max(a, min(b, v)) }
fn tab(t: &[(&str, f64)], k: &str) -> f64 { T::get(t, k).unwrap_or(f64::NAN) }
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn class_str(rec: &ParcelRecord) -> &'static str { rec.class.as_str() }
fn is_land(rec: &ParcelRecord) -> bool { rec.class == AssetClass::Land }

/// The land price the kernel strikes on one market: built once, read for many lots.
pub struct LandPx<'a> {
    e: &'a Econ,
    cx: Option<Ctx<'a>>,
    // A PURE-PERFORMANCE MEMO, as value.ts landPsfNow's: it changes no number. The kernel's price is a pure
    // function of the market (fixed for this LandPx's life: it borrows it) and the lot's numbers (`rec_buf`,
    // the whole of what the kernel reads of it), so a lot whose numbers are the same bit for bit is served
    // the price already struck. A step asks the same lot many times (every appraisal floor, every mark).
    memo: std::cell::RefCell<crate::fxhash::FxMap<[u64; land::PRICE_STRIDE], (f64, u8)>>,
}
impl<'a> LandPx<'a> {
    pub fn new(e: &'a Econ, m: Option<&'a crate::land::market::Market>) -> LandPx<'a> {
        LandPx { e, cx: m.map(Ctx::new), memo: Default::default() }
    }
    /// The land market it prices on.
    pub(super) fn market(&self) -> Option<&'a crate::land::market::Market> { self.cx.as_ref().map(|c| c.m) }
    /// landPsfNow; NaN where the market or the lot cannot be priced here.
    /// A lot whose price is kept (apprmonth.rs tick_land_kept) is worth that, whatever the evidence says today
    /// (land_read_whole `psf`), so nothing else is worked out: only its winner asks for the rest (`read`).
    pub fn psf(&self, rec: &ParcelRecord) -> f64 {
        let kept = self.cx.as_ref().and_then(|_| land::rec_buf(rec, self.e)).map(|b| b[land::KEPT_AT]).filter(|v| v.is_finite());
        debug_assert!(kept.is_none_or(|v| self.read(rec).is_some_and(|x| x.0.to_bits() == v.to_bits())));
        kept.unwrap_or_else(|| self.read(rec).map_or(f64::NAN, |x| x.0))
    }
    /// readLand's price and its winner (crate::land::land_read); None where the market or the lot cannot be priced here.
    pub(super) fn read(&self, rec: &ParcelRecord) -> Option<(f64, u8)> {
        let cx = self.cx.as_ref()?;
        let b = land::rec_buf(rec, self.e)?;
        // a market market_of made (gen > 0) keeps what each lot's residual came to (land/mod.rs Found), for every reader of it
        if cx.m.gen > 0 { return Some(land_read(&crate::land::market::Rec::read(&b), cx)); }
        let key = b.map(f64::to_bits);
        if let Some(&p) = self.memo.borrow().get(&key) { return Some(p); }
        let p = land_read(&crate::land::market::Rec::read(&b), cx);
        self.memo.borrow_mut().insert(key, p);
        Some(p)
    }
    /// landPsfNow, and what a builder could pay a foot, off one read.
    pub(super) fn psf_and_builder(&self, rec: &ParcelRecord) -> (f64, f64) {
        let Some((cx, b)) = self.cx.as_ref().and_then(|cx| Some((cx, land::rec_buf(rec, self.e)?))) else { return (f64::NAN, 0.0) };
        let r = crate::land::land_read_whole(&crate::land::market::Rec::read(&b), cx);
        (r.psf, max(0.0, r.builder))
    }
    /// The lot's income approach a foot (LandRead.income).
    pub(super) fn income(&self, rec: &ParcelRecord) -> Option<f64> {
        let (cx, b) = (self.cx.as_ref()?, land::rec_buf(rec, self.e)?);
        Some(crate::land::land_read_whole(&crate::land::market::Rec::read(&b), cx).income)
    }
    /// What a builder would pay for the site under a building, cleared: as it has been kept over the past year
    /// (apprmonth.rs tick_land_kept), or at today's rents and costs for a lot nothing is kept of yet.
    pub fn site(&self, rec: &ParcelRecord) -> f64 {
        match rec.siteKept.filter(|k| k.1 == rec.lotArea) {
            Some(k) => rec.lotArea.0 * k.0.0 * self.e.cpi.map_or(1.0, |v| v.0),
            None => self.builder(&super::appraise::bare_lot(rec)),
        }
    }
    /// What a builder could pay for the lot at today's rents and costs, after its profit (LandRead.builder); 0 where none could.
    pub fn builder(&self, rec: &ParcelRecord) -> f64 {
        let Some((cx, b)) = self.cx.as_ref().and_then(|cx| Some((cx, land::rec_buf(rec, self.e)?))) else { return 0.0 };
        rec.lotArea.0 * max(0.0, crate::land::land_read_whole(&crate::land::market::Rec::read(&b), cx).builder)
    }
    /// The economy and the market it prices on: a lane makes its own reader of them (month::lanes).
    pub(super) fn on(&self) -> (&'a Econ, Option<&'a crate::land::market::Market>) { (self.e, self.cx.as_ref().map(|c| c.m)) }
    /// landValue
    pub fn value(&self, rec: &ParcelRecord) -> f64 { rec.lotArea.0 * self.psf(rec) }
}

/// blendBy (mix.ts): a per-use number weighted by the building's mix.
pub fn blend_by(rec: &ParcelRecord, mut f: impl FnMut(&str) -> f64) -> f64 {
    let (mut sum, mut w) = (0.0, 0.0);
    lots::each_use(rec, |k, share| { sum += f(k) * share; w += share; });
    if w > 0.0 { sum / w } else { 0.0 }
}
/// blend (mix.ts): a table weighted by the mix, uses the table lacks left out.
pub fn blend(rec: &ParcelRecord, table: &crate::state::JsMap<crate::state::JsNum>) -> f64 {
    let (mut sum, mut w) = (0.0, 0.0);
    lots::each_use(rec, |k, share| if let Some(v) = table.get(k) { sum += v.0 * share; w += share; });
    if w > 0.0 { sum / w } else { 0.0 }
}

/// taxRate (value.ts)
pub fn tax_rate(e: &Econ) -> f64 { T::TAX_RATE * e.taxMult.map_or(1.0, |x| x.0) }
/// taxBorneShare
pub fn tax_borne_share(rec: &ParcelRecord) -> f64 {
    if is_land(rec) { return 1.0; }
    1.0 - blend_by(rec, |u| tab(T::RECOVERY_RATE, u) * if u == "multifamily" { 0.0 } else { 1.0 })
}
/// opexPsf(cls, econ, false) at the market's service level
pub fn opex_psf(cls: &str, e: &Econ) -> f64 {
    let ctrl = match &e.opexIdx {
        None => e.costIdx.0,
        Some(o) => tab(T::OPEX_MIX_LABOUR, cls) * o.labour.0 + tab(T::OPEX_MIX_ENERGY, cls) * o.energy.0 + tab(T::OPEX_MIX_REPAIRS, cls) * e.costIdx.0,
    };
    let fixed = match &e.opexIdx { Some(o) => e.costIdx.0 * exp(o.ins.0), None => e.costIdx.0 };
    tab(T::OPEX_CONTROLLABLE, cls) * 1.0 * T::SERVICE_MARKET_OPEX * ctrl + tab(T::OPEX_FIXED, cls) * fixed
}
/// locOpexMult
pub fn loc_opex_mult(rec: &ParcelRecord, e: &Econ, cls: &str) -> f64 {
    pow(rent::location_rent_mult(rec, e, Some(cls)), T::OPEX_LOC_ELASTICITY)
}

/// value.ts proFormaNOIYr: the seller's stabilised forecast, less the tax the price assesses (a lot's is its noiYr,
/// its statement, with no tax taken again).
pub fn pro_forma_noi_yr(rec: &ParcelRecord, e: &Econ, condition: &str, price: f64) -> f64 {
    if is_land(rec) || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return noi_yr(rec, e, condition, true, None); }
    noi_yr(rec, e, condition, true, None) - price * tax_rate(e) * tax_borne_share(rec)
}
/// noiYr for a building (a lot's statement is not ported: callers ask only of buildings).
pub fn noi_yr(rec: &ParcelRecord, e: &Econ, condition: &str, stabilised: bool, cond_idx: Option<f64>) -> f64 { noi_and_fee(rec, e, condition, stabilised, cond_idx).0 }
/// noi_yr, and the management fee in it.
pub fn noi_and_fee(rec: &ParcelRecord, e: &Econ, condition: &str, stabilised: bool, cond_idx: Option<f64>) -> (f64, f64) {
    // a lot (land, or no building): what it earns as a car park less its carry (value.ts noiYr -> lotStatementYr)
    if is_land(rec) || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return (lot_statement_noi(rec, e), 0.0); }
    Income::of(rec, e, stabilised).at(rec, e, condition, cond_idx)
}
/// WHAT A BUILDING EARNS, WHATEVER ITS CONDITION: all that `noi_and_fee` reads but the condition, read once. An appraisal and
/// a buyer price the same building as it stands and with each set of jobs on it done, and between those only the condition moves.
#[derive(Clone, Debug)]
pub(super) struct Income { uses: Vec<UseIncome>, opex: f64, recovered: f64, lot: Option<f64> }
/// One use of it: its feet, the share let, its rent before the condition (`placed`: the index, floor and place; `swing`: the
/// place's own bands), the quality's and the building's own read of the rent.
#[derive(Clone, Debug)]
struct UseIncome { u: std::borrow::Cow<'static, str>, sf: f64, occ: f64, placed: f64, swing: f64, climb: f64, spec: f64, own: f64 }
impl Income {
    pub(super) fn of(rec: &ParcelRecord, e: &Econ, stabilised: bool) -> Income {
        if is_land(rec) || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return Income { uses: Vec::new(), opex: 0.0, recovered: 0.0, lot: Some(lot_statement_noi(rec, e)) }; }
        let mut out = Income { uses: Vec::with_capacity(4), opex: 0.0, recovered: 0.0, lot: None };
        for u in lots::uses_ref(rec) {
            let sf = lots::use_rentable_sf(rec, u);
            if sf <= 0.0 { continue; }
            let occ = rent::use_occupancy(rec, e, u, stabilised);
            let op = sf * opex_psf(u, e) * loc_opex_mult(rec, e, u);
            out.opex += op;
            out.recovered += op * occ * tab(T::RECOVERY_RATE, u);
            out.uses.push(UseIncome {
                sf, occ, placed: rent::placed_rent(rec, e, u), swing: rent::loc_swing_of(e, u, rent::loc_score_of(rec, u)), climb: rent::climb_of(e, rec, u),
                spec: rent::spec_rent_mult(rec.buildSpec, u), own: rent::subject_rent_mult(e, rec, u, e.m.map(|v| v.0)),
                u: super::appr::BUILT_CLASSES.iter().find(|c| **c == u).map_or_else(|| u.to_string().into(), |c| (*c).into()),
            });
        }
        out
    }
    /// `noi_and_fee` in this condition: rent::appr_rent_psf_yr's own product for each use, in its order.
    pub(super) fn at(&self, rec: &ParcelRecord, e: &Econ, condition: &str, cond_idx: Option<f64>) -> (f64, f64) {
        if let Some(lot) = self.lot { return (lot, 0.0); }
        let (points, cm) = (rent::building_points(rec, e, cond_idx), rent::condition_mult(condition, cond_idx));
        let mut rent_ = 0.0;
        for x in &self.uses {
            let swing = x.swing * rent::score_rent_mult(e, &x.u, rent::score_of(rec, &x.u, points)) * x.climb;
            let psf = x.placed * swing * cm * x.spec * x.own;
            debug_assert_eq!(psf.to_bits(), rent::appr_rent_psf_yr(rec, e, condition, &x.u, cond_idx).to_bits());
            rent_ += x.sf * psf * x.occ;
        }
        let egi = rent_ + self.recovered;
        (egi - self.opex - egi * T::MGMT_FEE, egi * T::MGMT_FEE)
    }
}

/// value.ts noiLines (no `occOf`: each use's occupancy read, the appraiser's rent): the income stack, line by line.
#[derive(serde::Serialize)]
pub struct NoiLines { pub rentable: f64, pub gpr: f64, pub vacancy: f64, pub recovered: f64, pub egi: f64, pub opex: f64, pub mgmt: f64, pub noi: f64 }
/// value.ts noiLines(rec, econ, condition, stabilised, condIdx)
pub fn noi_lines(rec: &ParcelRecord, e: &Econ, condition: &str, stabilised: bool, cond_idx: Option<f64>) -> NoiLines {
    let (mut rent_, mut recovered, mut opex, mut gpr, mut rentable) = (0.0, 0.0, 0.0, 0.0, 0.0);
    for u in lots::uses_ref(rec) {
        let sf = lots::use_rentable_sf(rec, u);
        if sf <= 0.0 { continue; }
        let occ = rent::use_occupancy(rec, e, u, stabilised);
        let op = sf * opex_psf(u, e) * loc_opex_mult(rec, e, u);
        let full = sf * rent::appr_rent_psf_yr(rec, e, condition, u, cond_idx);
        rent_ += full * occ;
        gpr += full;
        rentable += sf;
        opex += op;
        recovered += op * occ * tab(T::RECOVERY_RATE, u);
    }
    let egi = rent_ + recovered;
    let mgmt = egi * T::MGMT_FEE;
    NoiLines { rentable, gpr, vacancy: gpr - rent_, recovered, egi, opex, mgmt, noi: egi - opex - mgmt }
}
/// noiLines(...).mgmt for a building: the manager's fee on the effective gross income (MGMT_FEE).
pub fn noi_mgmt(rec: &ParcelRecord, e: &Econ, condition: &str, stabilised: bool, cond_idx: Option<f64>) -> f64 {
    noi_lines(rec, e, condition, stabilised, cond_idx).mgmt
}

/// capRateFor
pub fn cap_rate_for(rec: &ParcelRecord, e: &Econ, condition: &str, cond_idx: Option<f64>) -> f64 {
    CapSite::of(rec, e).at_grade(condition, cond_idx)
}
/// What capRateFor reads of a building whatever condition it is in: its class's cap, what its place adds to it and to its
/// growth (dealview.rs loc_risk_premium), and the adjustment grid's shares for its address and its spec. Every plan of
/// every buyer asks one building's cap at one condition or another, so a deal's view keeps these (DealView::site).
#[derive(Clone, Copy, Debug)]
pub struct CapSite { base: f64, pub risk: f64, pub growth: f64, fit: Option<GridAt> }
/// The grid's shares: the address's, a point of condition's, the spec's.
#[derive(Clone, Copy, Debug)]
struct GridAt { loc: f64, q: f64, spec: f64, spec_in: f64 }
impl CapSite {
    pub fn of(rec: &ParcelRecord, e: &Econ) -> CapSite {
        let base = if is_land(rec) { 6.0 } else { let b = blend(rec, &e.capRate); if truthy(b) { b } else { 6.0 } };
        let cls = if is_land(rec) { "office" } else { class_str(rec) };
        // the location risk premium, one port of the rule
        let (risk, growth) = super::dealview::loc_risk_premium(e, rec, cls);
        let fit = e.capFit.as_ref().and_then(|m| m.get(cls)).map(|b| {
            let loc = max(0.0, min(1.0, 100.0 * rent::demand_idx(rec.demandScore.0) / 100.0));
            let spec = rec.buildSpec.map_or(0.5, |x| x.0);
            GridAt { loc: b.0 .0 * (loc - T::CAP_REF_X[0]), q: b.1 .0, spec: b.2 .0 * (spec - T::CAP_REF_X[2]), spec_in: b.2 .0 * (max(0.0, min(1.0, spec)) - T::CAP_REF_X[2]) }
        });
        CapSite { base, risk, growth, fit }
    }
    pub fn at_grade(&self, condition: &str, cond_idx: Option<f64>) -> f64 { self.at(match cond_idx { Some(c) => c, None => T::get(T::COND_CENTRE, condition).unwrap_or(0.65) }) }
    /// The appraiser's cap at condition `q`, in points.
    pub fn at(&self, q: f64) -> f64 { self.with_prints(q, None).0 }
    /// `at`, and what prints of `mean` (each net of its own place and grade) say of the building: a party's comps.
    pub fn with_prints(&self, q: f64, mean: Option<f64>) -> (f64, f64) {
        let clamped = |b: f64, g: f64| clamp(b * g + self.risk, 2.0, 20.0);
        let Some(b) = &self.fit else { return (clamp(self.base + self.risk, 2.0, 20.0), mean.map_or(0.0, |m| clamped(m, 1.0))) };
        let adj = b.loc + b.q * (q - T::CAP_REF_X[1]) + b.spec;
        let own = exp(adj);
        let Some(mean) = mean else { return (clamped(self.base, own), 0.0) };
        // (a party reads the grid no further than its ends)
        let within = b.loc + b.q * (max(0.0, min(1.0, q)) - T::CAP_REF_X[1]) + b.spec_in;
        (clamped(self.base, own), clamped(mean, if within.to_bits() == adj.to_bits() { own } else { exp(within) }))
    }
}

/// occupancy: the market's read on the building
pub fn occupancy(rec: &ParcelRecord, e: &Econ) -> f64 {
    if is_land(rec) { return 0.0; }
    blend_by(rec, |u| rent::use_occupancy(rec, e, u, false))
}
/// stabilisedOccupancy
pub fn stabilised_occupancy(rec: &ParcelRecord, e: &Econ) -> f64 {
    if is_land(rec) { return 0.0; }
    blend_by(rec, |u| rent::use_occupancy(rec, e, u, true))
}
/// marketRentPsfYr
pub fn market_rent_psf_yr(rec: &ParcelRecord, e: &Econ, condition: &str, cond_idx: Option<f64>) -> f64 {
    if is_land(rec) { return 0.0; }
    let cm = match cond_idx { Some(c) => rent::cond_mult_at(c), None => T::get(T::CONDITION_RENT_MULT, condition).unwrap_or(1.0) };
    blend_by(rec, |u| rent::market_leg_rent(rec, e, u, cond_idx) * rent::spec_rent_mult(rec.buildSpec, u)) * cm
}

fn lease_up_years(apt: bool) -> f64 { if apt { T::LEASE_UP_YEARS_APT } else { T::LEASE_UP_YEARS_COMM } }
/// leaseUpWeight
pub fn lease_up_weight(rec: &ParcelRecord, since_m: f64) -> f64 {
    if since_m < 0.0 { return 0.0; }
    let span_m = round(lease_up_years(class_str(rec) == "multifamily") * 12.0);
    clamp(2.0 - since_m / span_m, 0.0, 1.0)
}
/// Months since the building opened (999: no clock), as assetValue and incomeValueAsIs read it.
fn since_m(rec: &ParcelRecord, e: &Econ) -> f64 {
    match e.m { Some(m) if truthy(rec.yearBuilt.0) => round((T::START_YEAR + m.0 / 12.0 - rec.yearBuilt.0) * 12.0), _ => 999.0 }
}

/// wreckCost (proforma.ts)
pub fn wreck_cost(bldg_area: f64, cost_idx: f64) -> f64 {
    if bldg_area > 0.0 { round(max(60_000.0, bldg_area * 14.0 * cost_idx)) } else { 0.0 }
}
/// landAppraisalFloor(rec, econ, weight, clearing)
///
/// UNDER A STANDING BUILDING THE LAND IS WORTH WHAT A BUILDER COULD PAY FOR IT CLEARED (2026-12-25). Only somebody who
/// means to pull the building down pays for its site, and that is a builder: his price is the finished building less its
/// cost and his profit, the figure a broker gives the owner of an empty lot (bidround::lot_opinion). The lot's own price
/// is read off lots that sold and is slower to move: on downtown lots zoned for towers it stood at 3 to 6 times what any
/// builder could pay, so an empty 11,000 foot shed was appraised at $20M with no firm in town over $1M, and taxed on it.
pub fn land_appraisal_floor(lp: &LandPx, rec: &ParcelRecord, e: &Econ, w: f64, clearing: f64) -> f64 { land_floor_over(lp, rec, e, w, clearing, f64::NEG_INFINITY) }
/// WHAT A BUILDING IS WORTH WHOSE SITE, CLEARED, WOULD BE WORTH MORE: what it is worth standing, and as much of the step up to
/// the site as buyers pay (`Econ.siteShare`, read off the town's own sales by apprmonth.rs site_share). Only so many
/// buildings are pulled down in a year, so most old ones are bought by somebody who will keep them, at what they earn.
/// Appraised at the whole of its site, one shed was sold again and again at a fifth of its appraisal.
pub fn with_site(e: &Econ, standing: f64, site: f64) -> f64 {
    let own = max(0.0, standing);
    if !(site > own) { return max(standing, site); }
    match e.siteShare { Some(k) => max(own, own + k.0 * (site - own)), None => site }
}
/// What an owner reads a standing building at, where it reads it at `standing` as it is: that, or its site where a builder
/// would pay more, as the appraisal has it (land_floor_over). Read at the lot's own price it held out for money no builder
/// had. `clearing`: what emptying it costs.
pub fn read_with_site(lp: &LandPx, rec: &ParcelRecord, e: &Econ, clearing: f64, standing: f64) -> f64 {
    with_site(e, standing, land_floor_over(lp, rec, e, 0.0, clearing, standing))
}
/// The same floor for a building worth `worth` standing. Where the lot's own price, cleared, does not come to that, nor
/// does the builder's, which is never more: his is then not worked out (a fifth of a month's work, 2026-12-25), and what
/// comes back is at most `worth`.
pub fn land_floor_over(lp: &LandPx, rec: &ParcelRecord, e: &Econ, w: f64, clearing: f64, worth: f64) -> f64 {
    let w = clamp(w, 0.0, 1.0);
    let stands = !is_land(rec) && rec.bldgArea.0 > 0.0;
    let to_clear = if stands { wreck_cost(rec.bldgArea.0, e.costIdx.0) + clearing } else { 0.0 };
    let land = lp.value(rec);
    let floor = max(0.0, land - (1.0 - w) * to_clear);
    if !stands || !(floor > max(0.0, worth)) { return floor; }
    max(0.0, min(land, lp.site(rec)) - (1.0 - w) * to_clear)
}

/// leasing.ts EXCLUSIVE_FEE: a leasing exclusive's share of the aggregate face rent.
pub const EXCLUSIVE_FEE: f64 = 0.06;
/// proforma.ts letCommissionPsf: the commission on letting one foot at an effective rent of `eff_rent_psf` a year.
pub fn let_commission_psf(e: &Econ, u: &str, eff_rent_psf: f64) -> f64 {
    if u == "multifamily" { return 0.0; }
    eff_rent_psf * (tab(T::LEASE_TERM_M, u) / 12.0) * EXCLUSIVE_FEE / max(0.05, 1.0 - mkt::package_of(e, u))
}
/// value.ts letGapCommission: the commission to let `gap_sf` of this building's empty space, at the rent the gap is valued at.
pub fn let_gap_commission(rec: &ParcelRecord, e: &Econ, condition: &str, cond_idx: Option<f64>, gap_sf: f64) -> f64 {
    if !(gap_sf > 0.0) { return 0.0; }
    let cls = rec.class.as_str();
    let rent_ = market_rent_psf_yr(rec, e, condition, cond_idx) * rent::subject_rent_mult(e, rec, cls, e.m.map(|v| v.0));
    gap_sf * let_commission_psf(e, cls, rent_)
}

/// leaseUpMarkAt with no `filled` and no `forgoneIn` (the unowned record's)
pub fn lease_up_mark_at(rec: &ParcelRecord, e: &Econ, condition: &str, since: f64, let_share: f64, cap_no_roll: f64, cond_idx: Option<f64>) -> Option<f64> {
    lease_up_mark_at_full(rec, e, condition, since, let_share, cap_no_roll, None, cond_idx, None, None)
}
/// The building filling up, and never its site: what the site would fetch cleared is the appraisal's own floor (land_floor_over),
/// with the building gone and the builder's price. This mark stood at the lot's own price at least, with nothing taken off for
/// clearing it, so a new building was worth $1.7M full and $5.1M with one flat empty.
/// leaseUpMarkAt, whole: `filled` the building's mark with the gap let, `forgone_in` the income given up while it lets.
#[allow(clippy::too_many_arguments)]
pub fn lease_up_mark_at_full(rec: &ParcelRecord, e: &Econ, condition: &str, since: f64, let_share: f64, cap_no_roll: f64, filled: Option<f64>, cond_idx: Option<f64>, forgone_in: Option<f64>, fill_in: Option<f64>) -> Option<f64> {
    if !truthy(rec.bldgArea.0) || since < 0.0 || !(lease_up_weight(rec, since) > 0.0) { return None; }
    let apt = class_str(rec) == "multifamily";
    let stab_occ = stabilised_occupancy(rec, e);
    let gap = clamp(stab_occ - let_share, 0.0, 1.0);
    if !(gap > 0.0) || !(stab_occ > 0.0) { return None; }
    let gap_frac = gap / stab_occ;
    let span_y = lease_up_years(apt);
    let f = clamp(let_share / stab_occ, 0.0, 1.0);
    let along = if f <= 0.2 { 0.0 } else { span_y * pow((f - 0.2) / 0.8, 1.0 / 0.75) };
    let left = max(0.0, span_y - along);
    let tax_load = tax_rate(e) * tax_borne_share(rec);
    let stab = noi_yr(rec, e, condition, true, cond_idx) / (cap_no_roll + tax_load);
    if !(stab > 0.0) { return None; }
    let vacant_sf = gap * lots::rentable_sf(rec);
    // the commission to let it, and no second fit-out (value.ts letGapCommission)
    let fill = fill_in.unwrap_or_else(|| let_gap_commission(rec, e, condition, cond_idx, vacant_sf));
    let forgone = forgone_in.unwrap_or_else(|| stab * (cap_no_roll + tax_load) * gap_frac * left * 0.5);
    let mark = filled.unwrap_or(stab) - fill - forgone;
    // (The time before the game opens is still lived the old way: opening rents and land prices are on hold.)
    if !played(e) { let m = super::land::market_kept(e); return Some(max(LandPx::new(e, m.as_deref()).value(rec), mark)); }
    Some(mark)
}

/// The months the auto-lease desk gives an empty space of the player's at the ask it is letting at: the market's clock, which
/// counts as one letting seen in that time, the months dark and the lettings since (autolease.rs auto_wait_months).
pub fn own_wait(market: f64, dark: f64, seen: f64) -> f64 { (market + dark) / (1.0 + seen) }
/// The market's wait for empty space in this building. A tenant for a standing building's floor chooses among what stands empty.
/// A new building fills from nothing, over the years in which the space going up opens and the space tenants give back is let
/// on, so while it is new those count too, as they do in the Build desk's reserve (`Letting::lease_up_months`). They did
/// not: the desk had an empty new office let in 25 months and its appraisal in 14, so it opened worth 29% more than the desk had it.
fn market_wait(rec: &ParcelRecord, e: &Econ, use_: &str, cond_idx: Option<f64>) -> f64 {
    let vac = rent::score_vac_of(e, use_, rent::overall_score(rec, e, Some(use_), cond_idx));
    let stands = mkt::lease_up_months_of(e, use_, 0.0, 0.0, vac, false);
    let new = lease_up_weight(rec, since_m(rec, e));
    if new > 0.0 { stands + new * max(0.0, mkt::lease_up_months_of(e, use_, 0.0, 0.0, vac, true) - stands) } else { stands }
}
/// Whether the game has opened. (A town being dealt has no month yet.)
pub fn played(e: &Econ) -> bool { e.m.is_some_and(|m| m.0 >= 1.0) }
/// The months before a use's empty space can be let at all. Less than the smallest suite the use lets (street.rs
/// min_lettable_sf) is no space to lease until a neighbour's lease ends and the two are let together: the wait is to the first
/// of those leases to end. Such a strand was valued as let in the usual months, so a page that called 1,630 sf unleasable
/// added $154K for letting it. (Measured on 154 of them in 8 towns over 12 years: they lasted 19 months where this says 29, most
/// of the gap on long leases, whose tenants sometimes grow into the space first. No wait at all was the older reading.)
/// Flats are let one at a time and never wait. (Nor does space before the game opens, still lived the old way.)
pub(super) fn strand_wait_months(rec: &ParcelRecord, e: &Econ, use_: &str, tenants: &[crate::state::types::Tenant]) -> f64 {
    if use_ == "multifamily" || tenants.is_empty() || !played(e) { return 0.0; }
    let (mut on, mut first) = (0.0, f64::INFINITY);
    for t in tenants {
        if t.r#use.map_or(class_str(rec), |u| u.as_str()) == use_ { on += t.sf.0; first = min(first, t.endM.0); }
    }
    let empty = lots::use_rentable_sf(rec, use_) - on;
    // (no smallest suite is over COMMERCIAL_SUITE_MIN: most empty space stops here)
    if !first.is_finite() || !(empty > 0.0) || empty >= T::COMMERCIAL_SUITE_MIN || empty >= super::street::min_lettable_sf(rec, use_) { return 0.0; }
    max(0.0, first - e.m.map_or(first, |m| m.0))
}
/// The months empty space of one use of a building waits for a tenant: the town's own clock, however long it has stood dark. The
/// months dark were added on, on the guess that space no one had taken was space no one wanted, and leases say otherwise: over 4
/// towns' 15 years a shop dark for two years or more let in 9 months and one dark for under a month in 9, where the guess came to
/// 50 and 10 (LAND_VALUE_FINDINGS.md). (The time before the game opens is still lived the old way, on `since`, the month it went
/// empty, and `tenants`, its roll: opening land prices would move.)
pub fn own_to_let_months(rec: &ParcelRecord, e: &Econ, use_: &str, cond_idx: Option<f64>, tenants: &[crate::state::types::Tenant], since: Option<f64>) -> f64 {
    let market = market_wait(rec, e, use_, cond_idx);
    if played(e) { return market + strand_wait_months(rec, e, use_, tenants); }
    let (Some(at), Some(m)) = (since, e.m) else { return market };
    let dark = m.0 - at;
    if !(dark > 0.0) { return market; }
    let window = min(12.0, dark);
    let on = || tenants.iter().filter(|t| t.r#use.map_or(class_str(rec), |u| u.as_str()) == use_);
    let empty = max(1.0, lots::use_rentable_sf(rec, use_) - on().fold(0.0, |a, t| a + t.sf.0));
    let taken = on().filter(|t| m.0 - t.startM.0 < window).fold(0.0, |a, t| a + min(empty, t.sf.0));
    own_wait(market, dark, taken / empty * dark / window)
}
/// The years of rent `yrs` of waiting gives up, in today's money at yield `y`.
pub fn waited_years(yrs: f64, y: f64) -> f64 { if y > 1e-9 { (1.0 - pow(1.0 + y, -yrs)) / y } else { yrs } }

/// The leased share a property counts as let at: NCREIF's NFI-ODCE inclusion test. Core money buys no less (firmplans.rs building_gate).
pub const CORE_LEASED_MIN: f64 = 0.75;
/// What the buyers of a wholly empty building take off its let price over the rent and commission it costs to fill, by class:
/// what they ask for doing it. The street's own answer when asked for the same building both ways (surveys.rs).
fn empty_ask(e: &Econ, k: &str) -> f64 { e.unletCut.as_ref().and_then(|m| m.get(k)).map_or(0.0, |v| v.0) }
/// How much less than its let price, over the rent and commission it costs to fill, a building brings with `empty(use)` feet of
/// each use to let: what buyers ask for filling a wholly empty one, by the share of that work there is to do. The work is the
/// rent lost while the feet stand empty and the commission to let them, so feet that take longer to let count for more. An
/// appraiser takes off the cost of the lease-up and a profit on that cost. The whole of the ask came off any building under 75%
/// let: one tenant leaving a building of four took off as much as the building emptying.
/// (Before the game opens it is still taken so, off `let_share`: opening prices are on hold.)
pub fn unlet_cut(rec: &ParcelRecord, e: &Econ, condition: &str, cond_idx: Option<f64>, y: f64, let_share: f64, empty: impl Fn(&str) -> f64) -> f64 {
    let ask = empty_ask(e, class_str(rec));
    if !played(e) { return if let_share >= CORE_LEASED_MIN { 0.0 } else { ask }; }
    if ask == 0.0 { return 0.0; }
    let uses = lots::uses_ref(rec);
    let (mut left, mut all) = (0.0, 0.0);
    for &u in &uses {
        let whole = lots::use_rentable_sf(rec, u) * rent::use_occupancy(rec, e, u, true);
        if !(whole > 0.0) { continue; }
        let cost = if uses.len() == 1 { 1.0 } else {
            let r = rent::appr_rent_psf_yr(rec, e, condition, u, cond_idx);
            r * waited_years(own_to_let_months(rec, e, u, cond_idx, &[], None) / 12.0, y) + let_commission_psf(e, u, r)
        };
        left += cost * clamp(empty(u), 0.0, whole);
        all += cost * whole;
    }
    if all > 0.0 { ask * left / all } else { 0.0 }
}

/// noi_yr as the building stands and stabilised, for a building, in one pass over its `uses`: a use's rent and its
/// running cost are the same in both, only its occupancy differs. `rents`: the market rents (appr_rent_psf_yr) already
/// read on this record, by use.
fn noi_now_and_stabilised(rec: &ParcelRecord, e: &Econ, condition: &str, cond_idx: Option<f64>, uses: &[&str], rents: &[(&str, f64)]) -> (f64, f64) {
    let (mut now, mut nat, mut opex) = ((0.0, 0.0), (0.0, 0.0), 0.0);
    for &u in uses {
        let sf = lots::use_rentable_sf(rec, u);
        if sf <= 0.0 { continue; }
        let occ_nat = rent::use_occupancy(rec, e, u, true);
        let occ_now = rent::street_let_share(rec, e, u).unwrap_or_else(|| rent::use_occupancy(rec, e, u, false));
        let op = sf * opex_psf(u, e) * loc_opex_mult(rec, e, u);
        let full = sf * rents.iter().find(|(k, _)| *k == u).map_or_else(|| rent::appr_rent_psf_yr(rec, e, condition, u, cond_idx), |x| x.1);
        opex += op;
        let rate = tab(T::RECOVERY_RATE, u);
        for (sum, occ) in [(&mut now, occ_now), (&mut nat, occ_nat)] { sum.0 += full * occ; sum.1 += op * occ * rate; }
    }
    let net = |(rent_, recovered): (f64, f64)| { let egi = rent_ + recovered; egi - opex - egi * T::MGMT_FEE };
    let out = (net(now), net(nat));
    debug_assert!(out.0.to_bits() == noi_yr(rec, e, condition, false, cond_idx).to_bits() && out.1.to_bits() == noi_yr(rec, e, condition, true, cond_idx).to_bits());
    out
}
/// stabilisedIncome, from the building's income as it stands and stabilised
fn stabilised_income(rec: &ParcelRecord, e: &Econ, (noi_now, noi_nat): (f64, f64), cap_y: f64, cond_idx: Option<f64>) -> f64 {
    // (`!econ.cityVac` never holds: the typed market always has it)
    let gap = noi_nat - noi_now;
    if !(gap.abs() > 0.0) { return noi_now / cap_y; }
    let rc = log(1.0 + cap_y);
    let use_ = if is_land(rec) { "office" } else { class_str(rec) };
    if gap < 0.0 {
        let yrs = tab(T::LEASE_TERM_M, use_) / 24.0;
        return noi_nat / cap_y - gap * (1.0 - exp(-rc * yrs)) / rc;
    }
    noi_nat / cap_y - lease_up_loss_pv(rec, e, use_, gap, cap_y, cond_idx)
}
/// leaseUpLossPv
pub fn lease_up_loss_pv(rec: &ParcelRecord, e: &Econ, use_: &str, gap: f64, cap_y: f64, cond_idx: Option<f64>) -> f64 {
    if !(gap > 0.0) { return 0.0; }
    let roll = e.streetRolls.as_ref().and_then(|m| m.get(&rec.bbl));
    let years = |u: &str| {
        let since = roll.and_then(|r| r.vac.as_ref()?.get(u)).map(|v| v.0);
        waited_years(own_to_let_months(rec, e, u, cond_idx, roll.map_or(&[], |r| &r.t), since) / 12.0, cap_y)
    };
    if !played(e) { return gap * years(use_); }
    // (each use on its own clock, by the feet of it to let)
    let (mut sf, mut lost) = (0.0, 0.0);
    for u in lots::uses_ref(rec) {
        let now = rent::street_let_share(rec, e, u).unwrap_or_else(|| rent::use_occupancy(rec, e, u, false));
        let empty = lots::use_rentable_sf(rec, u) * max(0.0, rent::use_occupancy(rec, e, u, true) - now);
        if empty > 0.0 { sf += empty; lost += empty * years(u); }
    }
    gap * if sf > 0.0 { lost / sf } else { years(use_) }
}

/// incomeValueAsIs
pub fn income_value_as_is(rec: &ParcelRecord, e: &Econ, condition: &str, cond_idx: Option<f64>) -> f64 {
    if is_land(rec) || !truthy(rec.bldgArea.0) { return 0.0; }
    let cap = cap_rate_for(rec, e, condition, cond_idx) / 100.0;
    let cap_y = cap + tax_rate(e) * tax_borne_share(rec);
    let mut lease_adj = 0.0;
    let street = e.streetRolls.as_ref().and_then(|m| m.get(&rec.bbl));
    let uses = lots::uses_ref(rec);
    let mut mkt_rent: Vec<(&str, f64)> = Vec::new();
    match (street, e.m) {
        (Some(street), Some(em)) => {
            let em = em.0;
            // (a renewal signed ahead is read as started, as on a held deed: holding.rs `signed_roll`)
            let signed = super::holding::signed_roll(&street.t, em);
            for t in signed.as_deref().unwrap_or(&street.t) {
                let use_ = t.r#use.map_or("office", |u| u.as_str());
                let m = match mkt_rent.iter().find(|(k, _)| *k == use_) {
                    Some((_, v)) => *v,
                    None => { let v = rent::appr_rent_psf_yr(rec, e, condition, use_, cond_idx); mkt_rent.push((use_, v)); v }
                };
                let yrs = max(0.0, (t.endM.0 - em) / 12.0);
                if !(yrs > 0.0) || !(m > 0.0) { continue; }
                let annuity = (1.0 - pow(1.0 + cap_y, -yrs)) / cap_y;
                lease_adj += t.sf.0 * (t.rentPsf.0 - m) * annuity;
                if let Some(fu) = t.freeUntilM { if fu.0 > em { lease_adj -= t.rentPsf.0 * t.sf.0 * ((fu.0 - em) / 12.0); } }
            }
        }
        _ => if let Some(ipr) = &e.inPlaceReal {
            let cpi_now = max(0.35, e.cpi.map_or(1.0, |x| x.0));
            for &u in &uses {
                let sf = lots::use_rentable_sf(rec, u);
                let spot = match e.effRentIdx.as_ref().and_then(|m| m.get(u)) { Some(v) => v.0, None => e.rentIdx.get(u).map_or(f64::NAN, |v| v.0) };
                let roll = ipr.get(u).map_or(0.0, |v| v.0) * cpi_now;
                if !(sf > 0.0) || !(spot > 0.0) || !(roll > 0.0) { continue; }
                let mkt = rent::appr_rent_psf_yr(rec, e, condition, u, cond_idx);
                mkt_rent.push((u, mkt));
                let gap_psf = mkt * (roll / spot - 1.0);
                let yrs = tab(T::LEASE_TERM_M, u) / 24.0;
                let annuity = (1.0 - pow(1.0 + cap_y, -yrs)) / cap_y;
                lease_adj += sf * rent::use_occupancy(rec, e, u, false) * gap_psf * annuity;
            }
        },
    }
    let nois = noi_now_and_stabilised(rec, e, condition, cond_idx, &uses, &mkt_rent);
    let income = max(0.0, stabilised_income(rec, e, nois, cap_y, cond_idx) + lease_adj);
    let since = since_m(rec, e);
    // (lease_up_mark_at's own first test, so a building past its lease-up, nearly all of them, reads no occupancy for it)
    let w = lease_up_weight(rec, since);
    let full = if since < 0.0 || !(w > 0.0) { income } else {
        match lease_up_mark_at(rec, e, condition, since, occupancy(rec, e), cap, cond_idx) { None => income, Some(a) => income + w * max(0.0, a - income) }
    };
    // (a building earning what it would let has nothing to fill)
    if nois.0 < nois.1 {
        let empty = |u: &str| lots::use_rentable_sf(rec, u) * (rent::use_occupancy(rec, e, u, true) - rent::use_occupancy(rec, e, u, false));
        full * (1.0 - unlet_cut(rec, e, condition, cond_idx, cap_y, occupancy(rec, e), empty))
    } else { full }
}

/// assetValue: the street's value of a parcel. A building whose land was sold from under it is worth the whole less its
/// ground lease (Econ.landLeases).
pub fn asset_value(lp: &LandPx, rec: &ParcelRecord, e: &Econ, condition: &str, cond_idx: Option<f64>) -> f64 {
    let whole = freehold_value(lp, rec, e, condition, cond_idx);
    match e.landLeases.as_ref().and_then(|m| m.get(&rec.bbl)) {
        Some(g) => max(0.0, whole - super::appraise::ground_of_lease(e, lp, rec, g, e.m.map_or(0.0, |v| v.0)).pv),
        None => whole,
    }
}
/// The land and the building together, whoever owns the land: what the city assesses. The owner of a building on
/// leased land pays the tax on both, as a net ground lease has it.
pub fn freehold_value(lp: &LandPx, rec: &ParcelRecord, e: &Econ, condition: &str, cond_idx: Option<f64>) -> f64 {
    let land = lp.value(rec);
    if is_land(rec) || !truthy(rec.bldgArea.0) { return land; }
    let since = since_m(rec, e);
    let standing = income_value_as_is(rec, e, condition, cond_idx);
    with_site(e, standing, land_floor_over(lp, rec, e, lease_up_weight(rec, since), 0.0, standing))
}

// ---------------------------------------------------------------- what a signed lease is worth over the market's rent

/// value.ts contractRiskPrice: the price of the market risk a signed lease does not carry, a share of yield (0 with no record).
pub fn contract_risk_price(e: &Econ, k: &str) -> f64 {
    let Some(cs) = e.classSeen.as_ref().and_then(|m| m.get(k)) else { return 0.0 };
    if !(cs.n.0 > 0.0) || !(cs.v.0 > 0.0) { return 0.0; }
    T::RISK_PRICE * (cs.v.0 / super::capread::loc_fill(cs.n.0)).sqrt()
}
/// value.ts ordinaryRollRent: the building's rent roll if it were ordinary, $/yr of face rent (flats none).
pub fn ordinary_roll_rent(rec: &ParcelRecord, e: &Econ, condition: &str, cond_idx: Option<f64>) -> f64 {
    let mut r_ = 0.0;
    for u in lots::uses_ref(rec) {
        if u == "multifamily" { continue; }
        let sf = lots::use_rentable_sf(rec, u);
        if !(sf > 0.0) { continue; }
        r_ += sf * rent::use_occupancy(rec, e, u, true) * rent::appr_rent_psf_yr(rec, e, condition, u, cond_idx) / max(0.05, 1.0 - mkt::package_of(e, u));
    }
    r_
}
/// value.ts contractPremiumValue
pub fn contract_premium_value(e: &Econ, k: &str, leases: &[(f64, f64)], ord_rent: f64, r: f64) -> f64 {
    contract_premium_at(k, contract_risk_price(e, k), leases, ord_rent, r)
}
/// A dollar a year for `t` years at the rate `y`, `up` holding the powers of 1 + y.
#[inline]
fn annuity_at(y: f64, up: &crate::fmath::Powers, t: f64) -> f64 { if t > 0.0 { if y > 1e-9 { (1.0 - up.at(-t)) / y } else { t } } else { 0.0 } }
/// The twelve ages of an ordinary roll of leases of `term` years, at the one rate less at the other, summed. A firm asks it of
/// every building of a class it prices, at the same two rates: remembered by the three numbers' bits.
fn ordinary_roll(lo: f64, at_lo: &crate::fmath::Powers, r: f64, at_r: &crate::fmath::Powers, term: f64) -> f64 {
    const N: usize = 1024;
    type Place = ([u64; 3], f64);
    thread_local! { static KEPT: std::cell::RefCell<Vec<Place>> = const { std::cell::RefCell::new(Vec::new()) }; }
    let fresh = || { let mut avg = 0.0; for i in 0..12 { let t = ((i as f64 + 0.5) / 12.0) * term; avg += annuity_at(lo, at_lo, t) - annuity_at(r, at_r, t); } avg };
    if lo.is_nan() || r.is_nan() || term.is_nan() { return fresh(); }
    // inverted, so an empty place is NaNs'
    let key = [!lo.to_bits(), !r.to_bits(), !term.to_bits()];
    KEPT.with(|t| {
        let mut t = t.borrow_mut();
        if t.is_empty() { t.resize(N, ([0; 3], 0.0)); }
        let h = (key[0] ^ key[1].rotate_left(21) ^ key[2].rotate_left(43)).wrapping_mul(0x9e37_79b9_7f4a_7c15);
        let e = &mut t[(h >> 54) as usize];
        if e.0 != key { *e = (key, fresh()); }
        e.1
    })
}
/// value.ts contractPremiumAt: what the leases in place are worth over an ordinary roll at `r`, the market's risk priced at `p`.
pub fn contract_premium_at(k: &str, p: f64, leases: &[(f64, f64)], ord_rent: f64, r: f64) -> f64 {
    if !(p > 0.0) || k == "multifamily" { return 0.0; }
    let lo = max(0.005, r - p);
    // (every lease is read at the same two rates)
    let ann = annuity_at;
    let (at_lo, at_r) = (crate::fmath::Powers::of(1.0 + lo), crate::fmath::Powers::of(1.0 + r));
    let mut dv = 0.0;
    for &(w, yrs) in leases { dv += w * (ann(lo, &at_lo, yrs) - ann(r, &at_r, yrs)); }
    if ord_rent > 0.0 {
        let term = tab(T::LEASE_TERM_M, k) / 12.0;
        dv -= ord_rent * ordinary_roll(lo, &at_lo, r, &at_r, term) / 12.0;
    }
    dv
}

// ---------------------------------------------------------------- what the building would cost to build again (dev.ts)

/// dev.ts replacementCostPsf: the Build desk's own price for this building on a cleared site at a fixed price, in ordinary
/// quality: hard cost by use, height, width and slenderness (a site-planned product: its shell, paving and landscape), with
/// soft cost and contingency. Not in it: what the lot itself adds or saves (its ground and site conditions), the extra facade of a
/// shaped building, the contractors' bid of the season, the loan's costs and the land.
pub fn replacement_cost_psf(rec: &ParcelRecord, e: &Econ) -> f64 {
    let fl = max(1.0, if truthy(rec.floors.0) { rec.floors.0 } else { 1.0 });
    let (mut sum, mut w) = (0.0, 0.0);
    let plate = rec.bldgArea.0 / fl;
    let mut add = |u: &str, s: f64| { let i = super::appr::BUILT_CLASSES.iter().position(|c| *c == u); sum += i.map_or(f64::NAN, |i| crate::land::value::use_cost_psf(i, fl, plate, rec.bldgArea.0)) * s; w += s; };
    if rec.mix.as_ref().is_some_and(|x| !x.0.is_empty()) { lots::each_use(rec, add); } else { add(class_str(rec), 1.0); }
    use crate::land::products as pr;
    let site = rec.product.as_deref().and_then(|k| pr::PRODUCTS.iter().find(|x| x.key == k))
        .and_then(|p| pr::layout(p, rec.lotArea.0, Some(rec.bldgArea.0 / rec.lotArea.0)).map(|s| pr::hard_cost_base(p, &s) / s.gsf));
    let base = match site {
        Some(psf) => psf,
        None => (if w > 0.0 { sum / w } else { 0.0 }) + crate::land::value::slender_steel_psf(plate, fl, rec.lotFront.map_or(0.0, |v| v.0), rec.lotDepth.map_or(0.0, |v| v.0)),
    };
    let hard = base * e.costIdx.0 * (1.0 + crate::land::value::CONTRACT_PREMIUM_GMP);
    round(hard * (1.0 + T::SOFT_COST) * (1.0 + T::CONTINGENCY))
}
/// dev.ts replacementCost: the whole building, to build again from a cleared site (0 on dirt).
pub fn replacement_cost(rec: &ParcelRecord, e: &Econ) -> f64 {
    if !truthy(rec.bldgArea.0) || is_land(rec) { return 0.0; }
    round(replacement_cost_psf(rec, e) * rec.bldgArea.0)
}

/// Whether a market reads for a car park as this econ's own would: all interim_use_psf_yr takes of one (the office rent,
/// vacancy and location means, the costs), to the bit. The land price in hand is nearly always on it, and making the
/// econ's market again to read seven numbers was most of a lot's statement.
fn parks_as(e: &Econ, m: &Market) -> bool {
    let same = |a: Option<f64>, b: Option<f64>| a.map(f64::to_bits) == b.map(f64::to_bits);
    let office = |t: &crate::state::JsMap<crate::state::JsNum>| t.get("office").map(|v| v.0);
    same(e.effRentIdx.as_ref().and_then(office), m.effRentIdx.as_ref().and_then(|t| t.office)) && same(office(&e.rentIdx), m.rentIdx.office)
        && same(e.locIdxMeanBy.as_ref().and_then(office), m.locIdxMeanBy.as_ref().and_then(|t| t.office))
        && same(e.locIdxMean.map(|v| v.0), m.locIdxMean) && same(e.locIdxDevP90.map(|v| v.0), m.locIdxDevP90)
        && same(office(&e.cityVac), m.cityVac.as_ref().and_then(|t| t.office)) && same(Some(e.costIdx.0), Some(m.costIdx))
}
/// value.ts lotStatementYr(rec, econ, site): (park, carry, noi), what a lot earns as a car park (nothing on a site at
/// work), its carry (the tax and the idle insurance on its land value) and the one less the other. `lp` prices the
/// land on this month's market.
pub fn lot_statement_at(e: &Econ, lp: &LandPx, rec: &ParcelRecord, site: bool) -> (f64, f64, f64) {
    let park = if site { 0.0 } else if let Some(r) = land::rec_of(rec, e) {
        let read = |m: &Market| crate::land::value::interim_use_psf_yr(&r, m) * rec.lotArea.0;
        match lp.on().1.filter(|m| parks_as(e, m)) {
            Some(m) => { let v = read(m); debug_assert_eq!(v.to_bits(), land::market_of(e).as_ref().map_or(f64::NAN, read).to_bits()); v }
            None => land::market_of(e).as_ref().map_or(f64::NAN, read),
        }
    } else { f64::NAN };
    // THE CITY TAXES LAND ON JANUARY'S APPRAISAL, ALL YEAR, as it does buildings (apprmonth.rs's roll; assessment dates are
    // annual in every US state [S]). A lot changed since (joined, cut up, cleared) is appraised again as the next month opens,
    // before its tax is paid. It was taxed on each month's price.
    let now = lp.value(rec);
    let taxed = rec.landTaxed.map_or(now, |psf| psf.0 * rec.lotArea.0);
    let carry = taxed * tax_rate(e) + now * crate::land::value::IDLE_LAND_INS;
    (park, carry, park - carry)
}
/// value.ts lotStatementYr(rec, econ, site).noi
pub fn lot_statement_noi_at(e: &Econ, lp: &LandPx, rec: &ParcelRecord, site: bool) -> f64 { lot_statement_at(e, lp, rec, site).2 }
/// value.ts lotStatementYr(rec, econ).noi, on this month's market.
pub fn lot_statement_noi(rec: &ParcelRecord, e: &Econ) -> f64 {
    let m = land::market_kept(e);
    let lp = LandPx::new(e, m.as_deref());
    lot_statement_noi_at(e, &lp, rec, false)
}

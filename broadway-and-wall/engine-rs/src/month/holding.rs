//! A let building's own statement (value.ts): the operating statement off the
//! roll (operatingStatement's NOI, holdingNOIYr, contractNoiYr), the roll's
//! terms (rollTerms, rollDurations), what letting the gap adds
//! (leaseUpGapNoiYr), what emptying it costs (vacantPossessionCost), the free
//! rent still to run (remainingAbatement), and the disclosed roll shaped like
//! a holding (asIfOwned). One view, `HoldView`, reads a holding and a
//! disclosure alike.
use crate::state::JsNum;
use super::pows::pow;
use crate::jsnum::{max, min};
use crate::state::types::{AssetClass, Econ, GameState, Holding, ParcelRecord, Tenant};
use super::{lots, rent, stamps, value};
use super::tables as T;

fn tab(t: &[(&str, f64)], k: &str) -> f64 { t.iter().find(|r| crate::state::same(r.0, k)).map_or(f64::NAN, |r| r.1) }
pub(crate) fn cond_grade(idx: f64) -> &'static str {
    for &(g, lo) in T::COND_BANDS { if idx >= lo { return g; } }
    "obsolete"
}

/// What the statement reads of a holding.
#[derive(Clone)]
pub struct HoldView<'a> {
    pub tenants: &'a [Tenant],
    pub condition: &'static str,
    pub cond_idx: Option<f64>,
    pub occ: Option<f64>,
    pub res_rent_psf: Option<f64>,
    pub service: Option<f64>,
    pub stance: Option<f64>,
    pub stance_by: Option<&'a crate::state::JsMap<crate::state::JsNum>>,
    pub landmarked: bool,
    pub assessed: Option<f64>,
    pub cost_basis: f64,
    pub tax_abate: Option<(f64, f64)>,
    pub systems_done: bool,
    pub ground_rent_out: Option<f64>,
    pub renovating_until: Option<f64>,
    pub ground_leased: bool,
    /// the month it was delivered (a new building's lease-up clock)
    pub delivered_m: Option<f64>,
    /// a capital programme under way
    /// the parts being replaced (parts.rs `job_bits`)
    pub jobs: u8,
    /// the ground lease it pays, whole (leaseholdTerms)
    pub gro: Option<&'a crate::state::types::HoldingGroundRentOut>,
    /// the flats card's free weeks let off: (the month, the rent) — value.ts resFree (FLATS_SEARCH_PLAN.md step 6)
    pub res_free: Option<(f64, f64)>,
    /// its four parts (Holding.parts): roof, facade, mech, lobby
    pub parts: Option<[f64; 4]>,
    /// the month each use's empty space went empty (Holding.askVac, StreetRoll.vac)
    pub vac: Option<&'a crate::state::JsMap<crate::state::JsNum>>,
}

impl<'a> HoldView<'a> {
    pub fn of(h: &'a Holding) -> HoldView<'a> {
        HoldView {
            tenants: &h.tenants, condition: h.condition.as_str(), cond_idx: h.condIdx.map(|v| v.0), occ: h.occ.map(|v| v.0),
            res_rent_psf: h.resRentPsf.map(|v| v.0), service: h.service.map(|v| v.0), stance: h.stance.map(|v| v.0),
            stance_by: h.stanceBy.as_ref(), landmarked: h.landmarked == Some(true), assessed: h.assessed.map(|v| v.0),
            cost_basis: h.costBasis.0, tax_abate: h.taxAbate.as_ref().map(|a| (a.pct.0, a.untilM.0)),
            systems_done: h.programsDone.as_ref().is_some_and(|p| p.get("systems").is_some()),
            ground_rent_out: h.groundRentOut.as_ref().map(|g| g.rentYr.0), renovating_until: h.renovatingUntilM.map(|v| v.0),
            ground_leased: h.groundLeased == Some(true),
            delivered_m: h.deliveredM.map(|v| v.0), jobs: super::parts::job_bits(h), gro: h.groundRentOut.as_ref(),
            parts: h.parts.as_ref().map(|p| [p.roof.0, p.facade.0, p.mech.0, p.lobby.0]),
            vac: h.askVac.as_ref(),
            res_free: h.flats.as_ref().and_then(|f| f.frM.map(|m| (m.0, f.fr.map_or(0.0, |v| v.0)))),
        }
    }
}

/// A disclosure (a listing's or an open conversation's paper).
pub struct Disclosure<'a> { pub roll: Option<&'a [Tenant]>, pub occ: Option<f64>, pub cond: Option<&'static str>, pub cond_idx: Option<f64>, pub res_rent_psf: Option<f64> }

/// value.ts disclosureFor
pub fn disclosure_for<'a>(s: &'a GameState, bbl: &str) -> Option<Disclosure<'a>> { disclosure_on(s, s.listings.iter().find(|l| l.bbl == bbl), bbl) }
/// disclosureFor a deed whose listing (or that it has none) the caller has already looked up.
pub(super) fn disclosure_on<'a>(s: &'a GameState, li: Option<&'a crate::state::types::Listing>, bbl: &str) -> Option<Disclosure<'a>> {
    if let Some(li) = li {
        if li.roll.is_some() || li.occ.is_some() {
            return Some(Disclosure { roll: li.roll.as_deref(), occ: li.occ.map(|v| v.0), cond: li.cond.map(|c| c.as_str()), cond_idx: li.condIdx.map(|v| v.0), res_rent_psf: li.resRentPsf.map(|v| v.0) });
        }
    }
    let a = s.approaches.get(bbl)?;
    if !a.refused && (a.roll.is_some() || a.occ.is_some()) {
        return Some(Disclosure { roll: a.roll.as_deref(), occ: a.occ.map(|v| v.0), cond: a.cond.map(|c| c.as_str()), cond_idx: a.condIdx.map(|v| v.0), res_rent_psf: a.resRentPsf.map(|v| v.0) });
    }
    None
}

/// A building's condition, whoever holds it: a live firm's by its own record and care (mark::deed_cond_idx), else the
/// street's record.
pub fn deed_idx(s: &GameState, rec: &ParcelRecord) -> f64 {
    match crate::state::firm_of(&s.rivals, &rec.bbl).map(|i| &s.rivals[i]) {
        Some(r) if r.failedM.is_none() => super::mark::deed_cond_idx(s, r, rec),
        _ => stamps::street_cond_idx_at(s, rec),
    }
}
/// A building's condition where its grade is given: its own where that is its grade, else its age's at the grade.
pub fn cond_idx_for_grade(s: &GameState, rec: &ParcelRecord, grade: Option<&str>) -> f64 {
    let at = deed_idx(s, rec);
    match grade { None => at, Some(g) if g == cond_grade(at) => at, Some(g) => rent::initial_cond_idx(rec, s.month.0, Some(g)) }
}
/// value.ts initialCondition
pub fn initial_condition(rec: &ParcelRecord) -> &'static str {
    cond_grade(rent::unrecorded_cond_idx(rec, rec.siteAt.as_ref().map_or(0.0, |a| a.m.0)))
}

/// asIfOwned: the disclosed building, shaped like one the buyer already owns.
pub fn as_if_owned<'a>(s: &'a GameState, bbl: &str, price: f64, d: &Disclosure<'a>, rec: &ParcelRecord) -> HoldView<'a> {
    const NONE: &[Tenant] = &[];
    let gro = super::appraise::land_lease_of(s, bbl);
    // (assessed on the land and the building together, as value::freehold_value has it)
    let assessed = if gro.is_some() { price + super::appraise::ground_on(s, rec).pv } else { price };
    HoldView {
        tenants: d.roll.unwrap_or(NONE), condition: d.cond.unwrap_or_else(|| initial_condition(rec)),
        cond_idx: Some(d.cond_idx.unwrap_or_else(|| cond_idx_for_grade(s, rec, d.cond))), occ: d.occ, res_rent_psf: d.res_rent_psf,
        service: Some(s.opsPolicy.as_ref().map_or(0.0, |o| o.service.0)), stance: Some(s.opsPolicy.as_ref().and_then(|o| o.stance).map_or(0.0, |v| v.0)),
        stance_by: None, landmarked: s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()), assessed: Some(assessed), cost_basis: price,
        tax_abate: None, systems_done: false, ground_rent_out: gro.map(|g| g.rentYr.0), renovating_until: None, ground_leased: false,
        delivered_m: None, jobs: 0, gro, parts: None, res_free: None,
        vac: match s.holdings.get(bbl) { Some(h) => h.askVac.as_ref(), None => street_vac(&s.econ, bbl) },
    }
}
/// When a street building's empty space went empty, by use.
pub fn street_vac<'a>(e: &'a Econ, bbl: &str) -> Option<&'a crate::state::JsMap<crate::state::JsNum>> { e.streetRolls.as_ref()?.get(bbl)?.vac.as_ref() }

/// faceGrossUp: the asking rent over the effective, by use.
pub fn face_gross_up(e: &Econ, use_: &str) -> f64 {
    let eff = e.effRentIdx.as_ref().and_then(|m| m.get(use_)).map_or(0.0, |v| v.0);
    let ask = e.rentIdx.get(use_).map_or(0.0, |v| v.0);
    if !(eff > 0.0) || !(ask > 0.0) { return 1.0; }
    ask / eff
}
/// stanceOf: the owner's ask on one use, its own where set, else the building's (None: no use, the building's).
pub fn stance_of(h: &HoldView, use_: Option<&str>) -> f64 {
    use_.and_then(|u| h.stance_by.and_then(|m| m.get(u))).map(|v| v.0).or(h.stance).unwrap_or(0.0)
}
/// askPremium (the "" use is no use: no stanceBy key is empty)
pub fn ask_premium(h: &HoldView, use_: &str) -> f64 {
    (1.0 + T::ASK_STEP * stance_of(h, Some(use_))) * if h.landmarked { 1.07 } else { 1.0 }
}
/// askPctOfStance: a stance as whole points of ask against the market (`undefined` is 0)
pub fn ask_pct_of_stance(stance: Option<f64>) -> f64 { crate::jsnum::round(stance.unwrap_or(0.0) * T::ASK_STEP * 100.0) }
/// askStanceOfPct: whole points of ask as a stance, at least ASK_MIN_PCT (a non-finite one is 0)
pub fn ask_stance_of_pct(pct: f64) -> f64 {
    let p = if pct.is_finite() { max(T::ASK_MIN_PCT, crate::jsnum::round(pct)) } else { 0.0 };
    p / (T::ASK_STEP * 100.0)
}
/// managedRentPsfYr for one use
pub fn managed_rent_psf_yr(rec: &ParcelRecord, e: &Econ, h: &HoldView, use_: &str) -> f64 {
    rent::use_rent_psf_yr(rec, e, h.condition, use_, h.cond_idx) * face_gross_up(e, use_) * ask_premium(h, use_)
}
/// flatsMarkPsf
pub fn flats_mark_psf(rec: &ParcelRecord, e: &Econ, h: &HoldView) -> f64 { managed_rent_psf_yr(rec, e, h, "multifamily") / face_gross_up(e, "multifamily") }
/// flatsAskPsf: the mark, or the leasing office's price on it where the owner set `flatsPricing: "office"`
pub fn flats_ask_psf(rec: &ParcelRecord, e: &Econ, h: &Holding) -> f64 {
    let px = if h.flatsPricing == Some(crate::state::types::HoldingFlatsPricing::Office) { h.flats.as_ref().and_then(|f| f.px).map(|v| v.0) } else { None };
    flats_mark_psf(rec, e, &HoldView::of(h)) * match px { Some(p) if p.is_finite() => crate::fmath::exp(p), _ => 1.0 }
}
/// What the tenants in a street building's flats really pay, $/sf a year: their leases, as the town keeps them
/// (Econ.flatRolls), the reading an owner's own building has (households.rs, `resRentPsf`). None where the town keeps no
/// leases of the building, or nobody is home.
pub fn street_flats_psf(e: &Econ, bbl: &str) -> Option<f64> {
    let l = e.flatRolls.as_ref()?.get(bbl)?.l.as_ref()?;
    let (sf, rent) = l.iter().fold((0.0, 0.0), |a, x| (a.0 + x.sf.0, a.1 + x.sf.0 * x.rent.0));
    if sf > 0.0 { Some(crate::jsnum::fixed(rent / sf, 4)) } else { None }
}
/// flatsRollPsf
pub fn flats_roll_psf(rec: &ParcelRecord, e: &Econ, h: &HoldView) -> f64 { h.res_rent_psf.unwrap_or_else(|| flats_mark_psf(rec, e, h)) }

fn service_opex(service: Option<f64>) -> f64 {
    let i = service.unwrap_or(0.0) + 1.0;
    if i >= 0.0 && (i as usize) < T::OPS_SERVICE_OPEX.len() && i.fract() == 0.0 { T::OPS_SERVICE_OPEX[i as usize] } else { f64::NAN }
}
pub fn recoverable_service(service: Option<f64>) -> Option<f64> { Some(min(service.unwrap_or(0.0), 0.0)) }
/// managedOpexPsf
/// value.ts plantSave: the share of the new-plant saving a building still has (none unless you replaced the plant; fading as the mechanicals age).
pub fn plant_save(rec: &ParcelRecord, h: &HoldView) -> f64 {
    if !h.systems_done { return 0.0; }
    let q = h.parts.map(|p| p[2]).or(h.cond_idx).unwrap_or(0.6);
    // value.ts partSpec(rec, "mech"): the mechanicals' own grade where the building has grades
    let open = crate::land::value::opening_cond_idx(rec.grades.as_ref().map_or(rec.buildSpec.map_or(0.5, |v| v.0), |g| g.mech.0));
    if open > T::PART_END { max(0.0, min(1.0, (q - T::PART_END) / (open - T::PART_END))) } else { 0.0 }
}
/// managedOpexPsf (`save`: the share of PLANT_SAVING, plant_save)
pub fn managed_opex_psf(cls: &str, e: &Econ, save: f64, service: Option<f64>) -> f64 {
    let ctrl_idx = match &e.opexIdx {
        None => e.costIdx.0,
        Some(o) => tab(T::OPEX_MIX_LABOUR, cls) * o.labour.0 + tab(T::OPEX_MIX_ENERGY, cls) * o.energy.0 + tab(T::OPEX_MIX_REPAIRS, cls) * e.costIdx.0,
    };
    let fixed_idx = match &e.opexIdx { Some(o) => e.costIdx.0 * crate::fmath::exp(o.ins.0), None => e.costIdx.0 };
    tab(T::OPEX_CONTROLLABLE, cls) * (1.0 - T::PLANT_SAVING * save) * service_opex(service) * ctrl_idx + tab(T::OPEX_FIXED, cls) * fixed_idx
}

/// grossTaxYr: the roll value times the assessment ratio and the mill rate, less an abatement.
pub fn gross_tax_yr(rec: &ParcelRecord, h: &HoldView, e: &Econ) -> f64 {
    let roll = h.assessed.unwrap_or(h.cost_basis);
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return 0.0; }
    let bill = roll * T::ASSESS_RATIO * T::MILL_RATE * e.taxMult.map_or(1.0, |v| v.0);
    let ab = match h.tax_abate { Some((pct, until)) if e.m.map_or(0.0, |v| v.0) < until => pct, _ => 0.0 };
    if ab != 0.0 && !ab.is_nan() { bill * (1.0 - ab) } else { bill }
}

/// recoveryFor: what a lease bills back of the opex and the tax.
pub fn recovery_for(t: &Tenant, opex_now: f64, tax_now: f64) -> (f64, f64) {
    let kind = match t.recovery { Some(r) => r.as_str(), None => if t.net { "nnn" } else { "gross" } };
    if kind == "nnn" { return (t.sf.0 * opex_now, t.sf.0 * tax_now); }
    if kind == "gross" { return (0.0, 0.0); }
    let stop = t.baseStopPsf.map_or(opex_now + tax_now, |v| v.0);
    let overage = max(0.0, opex_now + tax_now - stop);
    let total = overage * t.sf.0;
    let share = if opex_now + tax_now > 0.0 { opex_now / (opex_now + tax_now) } else { 1.0 };
    (total * share, total * (1.0 - share))
}

/// operatingStatement's lines (value.ts, field for field). A leased fee's are all zero.
#[derive(Default, serde::Serialize)]
#[allow(non_snake_case)]
pub struct OpStatement {
    #[serde(rename = "baseRent")] pub base_rent: f64, #[serde(rename = "freeRent")] pub free_rent: f64,
    pub recoveredOpex: f64, pub recoveredTax: f64, pub egi: f64, pub opex: f64, pub mgmt: f64, pub reserve: f64, pub tax: f64,
    pub noi: f64, pub groundRent: f64, pub leasedSf: f64, pub vacantSf: f64, pub leakage: f64, pub opexPsf: f64, pub taxPsf: f64,
}
/// operatingStatement(...).noi for a building.
pub fn operating_noi(rec: &ParcelRecord, e: &Econ, h: &HoldView, month: f64) -> f64 { operating_statement(rec, e, h, month).noi }
/// value.ts operatingStatement: egi, baseRent (the flats' roll in it), freeRent (the flats' free weeks in it), noi
pub fn operating_statement(rec: &ParcelRecord, e: &Econ, h: &HoldView, month: f64) -> OpStatement {
    if h.ground_leased { return OpStatement::default(); }
    let ground_rent = h.ground_rent_out.unwrap_or(0.0);
    let cls = rec.class.as_str();
    let opex_at = |u: &str, svc: Option<f64>| managed_opex_psf(u, e, plant_save(rec, h), svc) * value::loc_opex_mult(rec, e, u);
    let res_sf = lots::use_rentable_sf(rec, "multifamily");
    let occ = if res_sf > 0.0 { h.occ.unwrap_or_else(|| value::occupancy(rec, e)) } else { 0.0 };
    // the rent its households' free weeks let them off this month, a year's rate as the rest (value.ts resFree)
    let res_free = match h.res_free { Some((m, fr)) if m == month => 12.0 * fr, _ => 0.0 };
    let res_egi = res_sf * occ * if res_sf > 0.0 { flats_roll_psf(rec, e, h) } else { 0.0 } - res_free;
    let mut opex_bill = 0.0;
    for u in lots::uses_ref(rec) { opex_bill += lots::use_rentable_sf(rec, u) * opex_at(u, h.service); }
    let tax_bill = gross_tax_yr(rec, h, e);
    let tax_now_psf = tax_bill / max(1.0, lots::rentable_sf(rec));
    let (mut base_rent, mut leased_sf, mut rec_opex, mut rec_tax, mut free) = (0.0, 0.0, 0.0, 0.0, res_free);
    for t in h.tenants {
        leased_sf += t.sf.0;
        let u = t.r#use.map_or(cls, |u| u.as_str());
        let (o, x) = recovery_for(t, opex_at(u, recoverable_service(h.service)), tax_now_psf);
        rec_opex += o; rec_tax += x;
        if let Some(f) = t.freeUntilM { if month < f.0 { free += t.rentPsf.0 * t.sf.0; continue; } }
        base_rent += t.rentPsf.0 * t.sf.0;
    }
    let egi = res_egi + base_rent + rec_opex + rec_tax;
    let mgmt = egi * T::MGMT_FEE;
    let reserve = res_egi * T::APT_RESERVE;
    let noi = egi - opex_bill - mgmt - reserve - tax_bill - ground_rent;
    let billed = opex_bill + tax_bill;
    let let_sf = lots::rentable_sf(rec);
    let res_let = res_sf * occ;
    OpStatement {
        base_rent: base_rent + res_egi, free_rent: free, recoveredOpex: rec_opex, recoveredTax: rec_tax, egi,
        opex: opex_bill, mgmt, reserve, tax: tax_bill, noi, groundRent: ground_rent,
        leasedSf: crate::jsnum::round(leased_sf + res_let), vacantSf: max(0.0, crate::jsnum::round(let_sf - leased_sf - res_let)),
        leakage: if billed > 0.0 { max(0.0, billed - rec_opex - rec_tax) / billed } else { 0.0 },
        opexPsf: opex_bill / max(1.0, let_sf), taxPsf: if res_sf >= let_sf - 1.0 { tax_bill / max(1.0, let_sf) } else { tax_now_psf },
    }
}

/// holdingNOIYr for a building (a lot's statement is not ported).
pub fn holding_noi_yr(rec: &ParcelRecord, e: &Econ, h: &HoldView, current_q: f64) -> f64 {
    if let Some(r) = h.renovating_until { if current_q < r { return -max(0.0, rec.bldgArea.0) * 1.2 - h.ground_rent_out.unwrap_or(0.0); } }
    if h.ground_leased { return 0.0; }
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return value::lot_statement_noi(rec, e); }
    operating_noi(rec, e, h, current_q)
}
/// THE ROLL AS SIGNED, for a price or a loan: each renewal signed ahead (`Tenant.renewal`) as if it had started today. None where
/// there is none, and the roll as it stands is the one to read.
pub fn signed_roll(tenants: &[Tenant], month: f64) -> Option<Vec<Tenant>> {
    if !tenants.iter().any(|t| t.renewal.is_some()) { return None; }
    Some(tenants.iter().map(|t| if t.renewal.is_some() { renewed(t, month) } else { t.clone() }).collect())
}
/// A tenant on the renewal it signed ahead, started in month `from`. A base-year lease has that year's costs for its base: none
/// written, which `recovery_for` reads as the costs of the day.
pub fn renewed(t: &Tenant, from: f64) -> Tenant {
    let mut t = t.clone();
    if let Some(r) = t.renewal.take() {
        (t.rentPsf, t.sf, t.bumpPct, t.rentM, t.baseStopPsf) = (r.rentPsf, r.sf, Some(r.bumpPct), Some(JsNum(from)), None);
        t.freeUntilM = (r.freeM.0 > 0.0).then_some(JsNum(from + r.freeM.0));
    }
    t
}
/// Whether space not ready until `ready_m` is what is held for the renewal of a tenant that takes more room (signing.rs `sign_loi`).
pub fn held_for(t: &Tenant, sf: f64, ready_m: f64) -> bool {
    t.renewal.as_ref().is_some_and(|r| r.sf.0 > t.sf.0 && ready_m == r.fromM.0 + 1.0 && (r.sf.0 - t.sf.0 - sf).abs() < 0.5)
}
/// What a tenant has still to pay to the end of its lease: today's rent until a renewal signed ahead starts, then the renewal's.
pub fn rent_left(t: &Tenant, month: f64) -> f64 {
    let left = max(0.0, t.endM.0 - month);
    let now = t.renewal.as_ref().map_or(left, |r| min(left, max(0.0, r.fromM.0 - month)));
    let then = t.renewal.as_ref().map_or(0.0, |r| (r.rentPsf.0 * r.sf.0 / 12.0) * (left - now));
    (t.rentPsf.0 * t.sf.0 / 12.0) * now + then
}
/// contractNoiYr: every lease at its contract rent; a gut still reads as one.
pub fn contract_noi_yr(rec: &ParcelRecord, e: &Econ, h: &HoldView, month: f64) -> f64 {
    if let Some(roll) = signed_roll(h.tenants, month) { return contract_noi_yr(rec, e, &HoldView { tenants: &roll, ..h.clone() }, month); }
    let in_gut = h.renovating_until.is_some_and(|r| month < r);
    holding_noi_yr(rec, e, h, if in_gut { month } else { f64::INFINITY })
}
/// physicalOcc
pub fn physical_occ(rec: &ParcelRecord, h: &HoldView) -> f64 {
    if !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return 0.0; }
    let mut comm = 0.0;
    for t in h.tenants { comm += t.sf.0; }
    let res = lots::use_rentable_sf(rec, "multifamily") * h.occ.unwrap_or(0.0);
    min(1.0, (comm + res) / max(1.0, lots::rentable_sf(rec)))
}
/// remainingAbatement
pub fn remaining_abatement(h: &HoldView, month: f64) -> f64 {
    let mut owed = 0.0;
    for t in h.tenants {
        let Some(f) = t.freeUntilM else { continue };
        if f.0 <= month { continue; }
        owed += t.rentPsf.0 * t.sf.0 * ((f.0 - month) / 12.0);
    }
    owed
}
/// vacantPossessionCost
pub fn vacant_possession_cost(rec: &ParcelRecord, e: &Econ, h: &HoldView, month: f64) -> f64 {
    let mut c = 0.0;
    for t in h.tenants {
        if t.defaulted == Some(true) { continue; }
        c += rent_left(t, month) * T::BUYOUT_PREMIUM;
    }
    let res_sf = lots::use_rentable_sf(rec, "multifamily") * h.occ.unwrap_or(0.0);
    if res_sf > 0.0 { c += res_sf * rent::use_rent_psf_yr(rec, e, h.condition, "multifamily", h.cond_idx) * T::BUYOUT_PREMIUM; }
    c
}
/// leaseUpGapNoiYr: what letting `gap_sf` adds to the statement.
/// The feet of each use a building has empty that it would let: (use, feet).
pub fn empty_by_use<'r>(rec: &'r ParcelRecord, e: &Econ, h: &HoldView) -> Vec<(&'r str, f64)> {
    lots::uses_ref(rec).into_iter().filter_map(|u| {
        let sf = lots::use_rentable_sf(rec, u);
        let on = if u == "multifamily" { sf * h.occ.unwrap_or(0.0) } else { h.tenants.iter().filter(|t| t.r#use.map_or(rec.class.as_str(), |x| x.as_str()) == u).fold(0.0, |a, t| a + t.sf.0) };
        let gap = sf * rent::use_occupancy(rec, e, u, true) - on;
        (gap > 0.0).then_some((u, gap))
    }).collect()
}
/// What letting `gap_sf` of one use adds a year: lease_up_gap_noi_yr on that use's own rent and terms.
pub fn use_gap_noi_yr(rec: &ParcelRecord, e: &Econ, h: &HoldView, u: &str, gap_sf: f64) -> f64 {
    let rent_ = rent::appr_rent_psf_yr(rec, e, h.condition, u, h.cond_idx);
    if u == "multifamily" { return gap_sf * rent_ * (1.0 - T::MGMT_FEE - T::APT_RESERVE); }
    let opex = managed_opex_psf(u, e, plant_save(rec, h), recoverable_service(h.service)) * value::loc_opex_mult(rec, e, u);
    let tax = gross_tax_yr(rec, h, e) / max(1.0, lots::rentable_sf(rec));
    gap_sf * (rent_ + tab(T::RECOVERY_RATE, u) * (opex + tax)) * (1.0 - T::MGMT_FEE)
}
pub fn lease_up_gap_noi_yr(rec: &ParcelRecord, e: &Econ, h: &HoldView, gap_sf: f64) -> f64 {
    if !(gap_sf > 0.0) { return 0.0; }
    let cls = rec.class.as_str();
    let rent_ = value::market_rent_psf_yr(rec, e, h.condition, h.cond_idx) * rent::subject_rent_mult(e, rec, cls, e.m.map(|v| v.0));
    if cls == "multifamily" { return gap_sf * rent_ * (1.0 - T::MGMT_FEE - T::APT_RESERVE); }
    let opex_recover = managed_opex_psf(cls, e, plant_save(rec, h), recoverable_service(h.service)) * value::loc_opex_mult(rec, e, cls);
    let tax_now = gross_tax_yr(rec, h, e) / max(1.0, lots::rentable_sf(rec));
    gap_sf * (rent_ + tab(T::RECOVERY_RATE, cls) * (opex_recover + tax_now)) * (1.0 - T::MGMT_FEE)
}

/// citygov.ts stabilisedCap
pub(super) fn stabilised_cap(e: &Econ, year_built: f64) -> Option<f64> {
    let rc = match &e.gov.as_ref()?.policy.rentCap { crate::state::Nullable::Val(r) => r, _ => return None };
    let yb = if year_built.is_nan() { 0.0 } else { year_built };
    if yb > rc.sinceYr.0 { return None; }
    Some(max(0.0, rc.share.0 * e.nat.as_ref().map_or(0.02, |n| if n.infl.0.is_nan() { 0.02 } else { n.infl.0 })))
}
/// citygov.ts flatRollMonth: a month of a flats roll — the leases due renew (held to the cap on a
/// stabilised block), the ones that left go, the flats won let at the ask; the roll's $/sf
pub fn flat_roll_month(e: &Econ, year_built: f64, in_place: f64, ask: f64, occ_sf: f64, left_sf: f64, won_sf: f64) -> f64 {
    let due = max(0.0, occ_sf) / 12.0;
    let gone = min(due, max(0.0, left_sf));
    let renew = match stabilised_cap(e, year_built) { None => ask, Some(cap) => min(ask, in_place * (1.0 + cap)) };
    let sf = max(0.0, occ_sf) - gone + max(0.0, won_sf);
    if !(sf > 0.0) { return ask; }
    ((max(0.0, occ_sf) - due) * in_place + (due - gone) * renew + max(0.0, won_sf) * ask) / sf
}
/// citygov.ts flatRollStep: one month's turn of a flats roll toward its market.
pub fn flat_roll_step(e: &Econ, year_built: f64, in_place: f64, mkt: f64) -> f64 {
    let Some(cap) = stabilised_cap(e, year_built) else { return in_place + (mkt - in_place) / 12.0 };
    let renew = min(mkt, in_place * (1.0 + cap));
    in_place + (T::RENEW_STAB * (renew - in_place) + (1.0 - T::RENEW_STAB) * (mkt - in_place)) / 12.0
}

/// How long the roll in place holds its gap (RollTerms).
#[derive(Clone, Debug)]
pub struct RollTerms { pub leases: Vec<(f64, f64)>, pub flat_gap: f64, pub flat_k: f64 }
/// rollTerms
pub fn roll_terms(rec: &ParcelRecord, e: &Econ, h: &HoldView, month: f64) -> RollTerms {
    let mut leases = Vec::new();
    for t in h.tenants { if t.defaulted == Some(true) { continue; } leases.push((t.rentPsf.0 * t.sf.0, max(0.0, (t.endM.0 - month) / 12.0))); }
    let res_sf = lots::use_rentable_sf(rec, "multifamily");
    if !(res_sf > 0.0) { return RollTerms { leases, flat_gap: 0.0, flat_k: 0.0 }; }
    let mk = flats_mark_psf(rec, e, h);
    let ip = flats_roll_psf(rec, e, h);
    let occ = h.occ.unwrap_or_else(|| value::occupancy(rec, e));
    let flat_gap = res_sf * occ * (ip - mk) * (1.0 - T::MGMT_FEE - T::APT_RESERVE);
    let yb = rec.yearBuilt.0;
    let km = if (mk - ip).abs() > 1e-9 { (flat_roll_step(e, yb, ip, mk) - ip) / (mk - ip) } else { flat_roll_step(e, yb, ip, ip + 1.0) - ip };
    RollTerms { leases, flat_gap, flat_k: 1.0 - pow(1.0 - km, 12.0) }
}
/// rollDurations: the years of each leg's gap a buyer pays for, discounted at `r`.
pub fn roll_durations(t: &RollTerms, r: f64) -> (f64, Option<f64>) {
    let (mut w, mut wd) = (0.0, 0.0);
    for &(lw, yrs) in &t.leases {
        w += lw;
        wd += lw * if yrs > 0.0 { if r > 1e-9 { (1.0 - pow(1.0 + r, -yrs)) / r } else { yrs } } else { 0.0 };
    }
    (super::dealview::gap_duration(r, t.flat_k), if w > 0.0 { Some(wd / w) } else { None })
}

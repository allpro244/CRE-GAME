//! A building's appraisal (value.ts holdingValue): the stabilised income at
//! the all-in yield, the roll in place's gap to it held for the years each
//! lease runs (termAndReversionParts), a new building's lease-up mark
//! (leaseUpMark), the free rent still owed, the deferred maintenance, the
//! land floor, a tax abatement's value and, on a leasehold, the ground rent's
//! (leaseholdGroundPv). And what a deed conveys (leasing.ts conveyedDeed): the
//! paper a buyer would close on, valued the same way.
use super::pows::pow;
use crate::jsnum::{imul, max, min, round, to_uint32};
use crate::state::types::{AssetClass, Econ, GameState, HoldingGroundRentOut, ParcelRecord, Tenant};
use crate::state::JsNum;
use super::holding::{self, HoldView};
use super::value::{self, LandPx};
use super::{dealview, econ as mkt, lots, rent};
use super::tables as T;

fn clamp(v: f64, a: f64, b: f64) -> f64 { max(a, min(b, v)) }
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn tab(t: &[(&str, f64)], k: &str) -> Option<f64> { t.iter().find(|r| crate::state::same(r.0, k)).map(|r| r.1) }
fn cond_grade(idx: f64) -> &'static str {
    for &(g, lo) in T::COND_BANDS { if idx >= lo { return g; } }
    "obsolete"
}
/// The lot under a building, bare (value.ts `{ ...rec, class: "land", bldgArea: 0, floors: 0, unitsRes: 0, mix: undefined }`).
pub fn bare_lot(rec: &ParcelRecord) -> ParcelRecord {
    let mut b = rec.clone();
    b.class = AssetClass::Land; b.bldgArea = JsNum(0.0); b.floors = JsNum(0.0); b.unitsRes = JsNum(0.0); b.mix = None;
    b
}

// ---------------------------------------------------------------- ground leases
/// groundYieldPct
pub fn ground_yield_pct(e: &Econ) -> f64 { max(3.2, e.indexRate.0 * 0.55 + 2.1) }
fn ground_rates(e: &Econ) -> (f64, f64) {
    let g = dealview::underwritten_growth_pct(e) / 100.0;
    (ground_yield_pct(e) / 100.0 + g, g)
}
fn annuity_yrs(p: f64, r: f64) -> f64 { if p > 0.0 { (1.0 - pow(1.0 + r, -p)) / r } else { 0.0 } }
fn stepped_rent_pv(mut rent_: f64, step: f64, every: f64, to_step: f64, h: f64, r: f64) -> (f64, f64) {
    let per = max(1.0 / 12.0, every);
    let (mut pv, mut t, mut next) = (0.0, 0.0, max(0.0, to_step));
    while next < h - 1e-6 {
        pv += rent_ * annuity_yrs(next - t, r) * pow(1.0 + r, -t);
        t = next; rent_ *= 1.0 + step; next += per;
    }
    pv += rent_ * annuity_yrs(h - t, r) * pow(1.0 + r, -t);
    if (next - h).abs() < 1e-6 { rent_ *= 1.0 + step; }
    (pv, rent_)
}
/// groundRentRate
pub fn ground_rent_rate(e: &Econ, step_frac: f64, step_every: f64, horizon: f64) -> f64 {
    let (r, g) = ground_rates(e);
    let n = max(1.0 / 12.0, horizon);
    (1.0 - pow((1.0 + g) / (1.0 + r), n)) / stepped_rent_pv(1.0, step_frac, step_every, step_every, n, r).0
}
/// GroundTerms; `cap` is capRentAt as (opening rent, cap %, years since the start): the FMV reset never above
/// the opening rent compounded at its cap (None: a leasehold's resets are at the market)
pub struct GroundTerms { pub rent_yr: f64, pub step_frac: f64, pub step_every: f64, pub yrs_to_step: f64, pub yrs_left: f64, pub reset_every: Option<f64>, pub yrs_to_reset: f64, pub improvement_sf: f64, pub cap: Option<(f64, f64, f64)> }
/// groundLeasePv: the coupon to the end (reset to the market where the lease says) and the reversion.
pub fn ground_lease_pv(t: &GroundTerms, land: f64, e: &Econ) -> f64 {
    let (r, g) = ground_rates(e);
    let tt = max(0.0, t.yrs_left);
    let every = t.reset_every.filter(|&x| x > 0.0);
    let (mut pv, mut at, mut rr, mut to_step) = (0.0, 0.0, t.rent_yr, t.yrs_to_step);
    let mut next_reset = if every.is_some() { max(0.0, t.yrs_to_reset) } else { f64::INFINITY };
    loop {
        let end = min(next_reset, tt);
        let (spv, at_end) = stepped_rent_pv(rr, t.step_frac, t.step_every, to_step, end - at, r);
        pv += spv * pow(1.0 + r, -at);
        let Some(ev) = every else { break };
        if end >= tt - 1e-6 { break; }
        at = end;
        let market = land * pow(1.0 + g, at) * ground_rent_rate(e, t.step_frac, t.step_every, min(ev, tt - at));
        rr = max(at_end, match t.cap { Some((open, c, ss)) => min(market, open * pow(1.0 + c / 100.0, ss + at)), None => market });
        to_step = t.step_every;
        next_reset = at + ev;
    }
    let bldg_frac = if t.improvement_sf > 0.0 && tt < 30.0 { ((30.0 - tt) / 30.0) * 0.35 } else { 0.0 };
    pv + land * pow(1.0 + g, tt) * (1.0 + bldg_frac) * pow(1.0 + r, -tt)
}
/// leaseholdTerms
pub fn leasehold_terms(g: &HoldingGroundRentOut, month: f64, improvement_sf: f64) -> GroundTerms {
    let reset_m = g.resetEveryM.map_or(T::GROUND_FMV_RESET_M, |v| v.0);
    GroundTerms {
        rent_yr: g.rentYr.0, step_frac: g.stepPct.0, step_every: 1.0,
        yrs_to_step: min(1.0, max(0.0, (g.lastStepM.0 + 12.0 - month) / 12.0)),
        yrs_left: max(0.0, (g.endM.0 - month) / 12.0),
        reset_every: Some(reset_m / 12.0),
        yrs_to_reset: max(0.0, (g.lastResetM.unwrap_or(g.startM).0 + reset_m - month) / 12.0),
        improvement_sf, cap: None,
    }
}
/// leaseholdGroundPv
pub fn leasehold_ground_pv(g: &HoldingGroundRentOut, e: &Econ, land: f64, month: f64, improvement_sf: f64) -> f64 {
    round(ground_lease_pv(&leasehold_terms(g, month, improvement_sf), land, e))
}

/// The ground lease a building's land is held on, whoever owns the building: on your deed, or on the street's record.
pub fn land_lease_of<'a>(s: &'a GameState, bbl: &str) -> Option<&'a HoldingGroundRentOut> {
    match s.holdings.get(bbl) { Some(h) => h.groundRentOut.as_ref(), None => s.econ.landLeases.as_ref()?.get(bbl) }
}
/// What a building's ground lease takes: the rent a year, and its worth to the owner of the land (the rent to come, and
/// the land back at the end). Nothing where the building stands on its own land.
#[derive(Clone, Copy, Debug, Default)]
pub struct Ground { pub rent: f64, pub pv: f64 }
/// A lease's `Ground`, valued as the owner's own appraisal values it (holding_value_parts).
pub fn ground_of_lease(e: &Econ, lp: &LandPx, rec: &ParcelRecord, g: &HoldingGroundRentOut, month: f64) -> Ground {
    Ground { rent: g.rentYr.0, pv: leasehold_ground_pv(g, e, lp.value(&bare_lot(rec)), month, rec.bldgArea.0) }
}
/// `ground_of_lease` of whatever lease the building is on.
pub fn ground_on(s: &GameState, rec: &ParcelRecord) -> Ground {
    let Some(g) = land_lease_of(s, &rec.bbl) else { return Ground::default() };
    let m = super::land::market_kept(&s.econ);
    ground_of_lease(&s.econ, &LandPx::new(&s.econ, m.as_deref()), rec, g, s.month.0)
}

// ---------------------------------------------------------------- the owner's tax
/// propertyTaxYr: the bill less what the leases recover of it.
pub fn property_tax_yr(rec: &ParcelRecord, h: &HoldView, e: &Econ) -> f64 {
    let bill = holding::gross_tax_yr(rec, h, e);
    if !truthy(bill) { return 0.0; }
    if rec.class == AssetClass::Multifamily { return bill; }
    let cls = rec.class.as_str();
    let tax_psf = bill / max(1.0, lots::rentable_sf(rec));
    let opex_now = holding::managed_opex_psf(cls, e, holding::plant_save(rec, h), holding::recoverable_service(h.service)) * value::loc_opex_mult(rec, e, cls);
    let mut recovered = 0.0;
    for t in h.tenants { recovered += holding::recovery_for(t, opex_now, tax_psf).1; }
    max(0.0, bill - recovered)
}
/// What a tax break is worth to the owner until it ends. The owner saves on the tax its leases do not pass on, so on empty space
/// that will be let on leases that pass it on, it saves only until the space is let.
/// (It was taken to save as much on that space to the end of the break, so a shop with one could be worth more empty than let.)
pub fn tax_break_pv(rec: &ParcelRecord, e: &Econ, h: &HoldView, month: f64) -> f64 {
    let Some((pct, until)) = h.tax_abate else { return 0.0; };
    if month >= until || !(pct > 0.0) { return 0.0; }
    let mut full = h.clone();
    full.tax_abate = None;
    let save = max(0.0, property_tax_yr(rec, &full, e) - property_tax_yr(rec, h, e));
    if !(save > 0.0) { return 0.0; }
    let y = max(0.01, value::cap_rate_for(rec, e, h.condition, h.cond_idx) / 100.0 + value::tax_rate(e) * value::tax_borne_share(rec));
    let (yrs, save_psf) = ((until - month) / 12.0, (holding::gross_tax_yr(rec, &full, e) - holding::gross_tax_yr(rec, h, e)) / max(1.0, lots::rentable_sf(rec)));
    let all = value::waited_years(yrs, y);
    let passed_on = holding::empty_by_use(rec, e, h).into_iter().fold(0.0, |a, (u, sf)| {
        let wait = value::own_to_let_months(rec, e, u, h.cond_idx, h.tenants, h.vac.and_then(|v| v.get(u)).map(|v| v.0)) / 12.0;
        a + sf * tab(T::RECOVERY_RATE, u).unwrap_or(0.0) * save_psf * (all - value::waited_years(min(wait, yrs), y))
    });
    max(0.0, save * all - passed_on)
}

// ---------------------------------------------------------------- the roll's term and reversion
/// heldOccupancy
pub fn held_occupancy(rec: &ParcelRecord, e: &Econ, h: &HoldView) -> f64 {
    if !truthy(rec.bldgArea.0) { return 0.0; }
    let res_sf = lots::use_rentable_sf(rec, "multifamily");
    let mut leased = if res_sf > 0.0 { res_sf * h.occ.unwrap_or_else(|| value::occupancy(rec, e)) } else { 0.0 };
    for t in h.tenants { leased += t.sf.0; }
    clamp(leased / max(1.0, lots::rentable_sf(rec)), 0.0, 1.0)
}
pub(super) fn to_let_months(rec: &ParcelRecord, e: &Econ, h: &HoldView) -> f64 {
    let k = rec.class.as_str();
    value::own_to_let_months(rec, e, k, h.cond_idx, h.tenants, h.vac.and_then(|v| v.get(k)).map(|v| v.0))
}
/// The empty space of a building of more than one use, each let at its own rent, on its own clock and for its own commission:
/// (what letting it adds a year, the years of it given up, the commission, and of those years the ones before a strand can be let). None where there is one use. All of it stood on
/// the main use's clock and terms, so shops that take 41 months to let were let in the 9 their block's flats take, and a new
/// building opened worth more than the Build desk, which weighs the uses, had it at (test/delivery-networth.mjs).
pub(super) fn empty_mixed(rec: &ParcelRecord, e: &Econ, h: &HoldView, y: f64) -> Option<(f64, f64, f64, f64)> {
    // (nor before the game opens, which is still lived the old way: opening land prices would move)
    if lots::uses_ref(rec).len() < 2 || !value::played(e) { return None; }
    let (mut noi, mut lost, mut fee, mut held) = (0.0, 0.0, 0.0, 0.0);
    for (u, sf) in holding::empty_by_use(rec, e, h) {
        let n = holding::use_gap_noi_yr(rec, e, h, u, sf);
        let m = value::own_to_let_months(rec, e, u, h.cond_idx, h.tenants, h.vac.and_then(|v| v.get(u)).map(|v| v.0));
        noi += n; lost += n * value::waited_years(m / 12.0, y);
        held += n * value::strand_wait_months(rec, e, u, h.tenants) / 12.0;
        fee += sf * value::let_commission_psf(e, u, super::rent::appr_rent_psf_yr(rec, e, h.condition, u, h.cond_idx));
    }
    Some((noi, if noi > 0.0 { lost / noi } else { 0.0 }, fee, if noi > 0.0 { held / noi } else { 0.0 }))
}
/// termAndReversionParts(...).value
#[allow(clippy::too_many_arguments)]
fn term_and_reversion(e: &Econ, rec: &ParcelRecord, h: &HoldView, month: Option<f64>, stabilised: f64, noi: f64, cap: f64, y_all: f64) -> f64 {
    term_and_reversion_parts(e, rec, h, month, stabilised, noi, cap, y_all, value::stabilised_occupancy(rec, e)).value
}
/// value.ts termAndReversionParts: the value and the in-place gap split (the flats', the leases', the empty space's) with the years each is paid for.
/// `stab_occ`: the building's stabilised occupancy. `vac_cost` is what the empty space gives up while it lets, and its commission; `signed` what the leases in place add over an ordinary roll.
pub struct TermParts { pub value: f64, pub gap_f: f64, pub gap_c: f64, pub vac_n: f64, pub df: f64, pub dc: f64, pub dm: f64, pub vac_cost: f64, pub signed: f64 }
#[allow(clippy::too_many_arguments)]
fn term_and_reversion_parts(e: &Econ, rec: &ParcelRecord, h: &HoldView, month: Option<f64>, stabilised: f64, noi: f64, cap: f64, y_all: f64, stab_occ: f64) -> TermParts {
    let r = y_all + dealview::underwritten_growth_pct(e) / 100.0;
    let gap_t = noi - cap * stabilised;
    let dm = dealview::gap_duration(r, T::GAP_CLOSE_YR);
    let Some(month) = month else { return TermParts { value: stabilised + gap_t * dm, gap_f: 0.0, gap_c: gap_t, vac_n: 0.0, df: 0.0, dc: dm, dm, vac_cost: 0.0, signed: 0.0 } };
    let terms = holding::roll_terms(rec, e, h, month);
    let (df, dl) = holding::roll_durations(&terms, r);
    let gap_f = terms.flat_gap;
    let vac_sf = max(0.0, stab_occ - holding::physical_occ(rec, h)) * lots::rentable_sf(rec);
    let mixed = if vac_sf > 0.0 { empty_mixed(rec, e, h, y_all) } else { None };
    let vac_n = if let Some(x) = mixed { min(x.0, max(0.0, gap_f - gap_t)) } else if vac_sf > 0.0 { min(holding::lease_up_gap_noi_yr(rec, e, h, vac_sf), max(0.0, gap_f - gap_t)) } else { 0.0 };
    let gap_c = gap_t - gap_f + vac_n;
    let dc = dl.unwrap_or(dm);
    let vac_y = if let Some(x) = mixed { x.1 } else if vac_n > 0.0 { value::waited_years(to_let_months(rec, e, h) / 12.0, y_all) } else { 0.0 };
    let vac_fee = if let Some(x) = mixed { x.2 } else if vac_n > 0.0 { value::let_gap_commission(rec, e, h.condition, h.cond_idx, vac_sf) } else { 0.0 };
    // ...and the leases in place against an ordinary roll (value.ts contractPremiumValue)
    let signed = value::contract_premium_value(e, rec.class.as_str(), &terms.leases, value::ordinary_roll_rent(rec, e, h.condition, h.cond_idx), r);
    let vac_cost = vac_n * vac_y + vac_fee;
    TermParts { value: stabilised + gap_f * df + gap_c * dc - vac_cost + signed, gap_f, gap_c, vac_n, df, dc, dm, vac_cost, signed }
}

/// leaseUpMark: a new building's as-is mark while it lets, and its weight.
#[allow(clippy::too_many_arguments)]
fn lease_up_mark(rec: &ParcelRecord, e: &Econ, h: &HoldView, month: f64, cap: f64, contract_noi: f64, stab_noi: f64) -> Option<(f64, f64)> {
    if !truthy(rec.bldgArea.0) { return None; }
    let delivered = h.delivered_m?;
    let since = month - delivered;
    let weight = value::lease_up_weight(rec, since);
    if !(weight > 0.0) { return None; }
    let let_share = held_occupancy(rec, e, h);
    let stab_occ = value::stabilised_occupancy(rec, e);
    let gap = clamp(stab_occ - let_share, 0.0, 1.0);
    if !(gap > 0.0) { return None; }
    let gap_sf = gap * lots::rentable_sf(rec);
    let flats = clamp(1.0 - lots::commercial_share(rec), 0.0, 1.0) > 0.5;
    let y0 = cap + value::tax_rate(e) * value::tax_borne_share(rec);
    let mixed = empty_mixed(rec, e, h, y0);
    let gap_noi = mixed.map_or_else(|| holding::lease_up_gap_noi_yr(rec, e, h, gap_sf), |x| x.0);
    let filled_noi = contract_noi + gap_noi;
    let y_filled = cap + value::tax_rate(e) * value::tax_borne_share(rec);
    let res_sf = lots::use_rentable_sf(rec, "multifamily");
    let cls = rec.class.as_str();
    let extra: Vec<Tenant>;
    let mut filled_h = h.clone();
    if mixed.is_some() {
        let mut v: Vec<Tenant> = h.tenants.to_vec();
        for (u, sf) in holding::empty_by_use(rec, e, h) {
            if u == "multifamily" { filled_h.occ = Some(min(1.0, h.occ.unwrap_or(0.0) + sf / res_sf)); continue; }
            let mut t = synthetic_lease(sf, holding::managed_rent_psf_yr(rec, e, h, u), month, month + tab(T::LEASE_TERM_M, u).unwrap_or(f64::NAN));
            t.r#use = serde_json::from_value(serde_json::json!(u)).ok();
            v.push(t);
        }
        extra = v;
        filled_h.tenants = &extra;
    } else if flats && res_sf > 0.0 {
        filled_h.occ = Some(min(1.0, h.occ.unwrap_or(0.0) + gap_sf / res_sf));
    } else {
        let mut v: Vec<Tenant> = h.tenants.to_vec();
        v.push(synthetic_lease(gap_sf, holding::managed_rent_psf_yr(rec, e, h, cls), month, month + tab(T::LEASE_TERM_M, cls).unwrap_or(f64::NAN)));
        extra = v;
        filled_h.tenants = &extra;
    }
    let filled = term_and_reversion(e, rec, &filled_h, Some(month), stab_noi / y_filled, filled_noi, cap, y_filled);
    let forgone = gap_noi * mixed.map_or_else(|| value::waited_years(to_let_months(rec, e, h) / 12.0, y_filled), |x| x.1);
    let mark = value::lease_up_mark_at_full(rec, e, h.condition, since, let_share, cap, Some(filled), h.cond_idx, Some(forgone), mixed.map(|x| x.2))?;
    Some((mark, weight))
}
/// The gap let at market for the filled read: a lease of `sf` at `rent`, nothing else on it.
fn synthetic_lease(sf: f64, rent_psf: f64, start: f64, end: f64) -> Tenant {
    serde_json::from_value(serde_json::json!({
        "name": "", "sector": "finance", "credit": 0.0, "sf": sf, "rentPsf": rent_psf, "net": false, "startM": start, "endM": end,
    })).expect("appraise: the filled lease")
}

/// holdingValue: the building's appraisal (holdingValueParts(...).value).
pub fn holding_value(lp: &LandPx, rec: &ParcelRecord, e: &Econ, h0: &HoldView, month: Option<f64>) -> f64 {
    value_parts(lp, rec, e, h0, month, false).value
}

/// value.ts HoldingValueParts: the appraisal and the steps it is made of (the value bridge's lines).
#[derive(Clone, Debug, serde::Serialize)]
#[allow(non_snake_case)]
pub struct ValueParts {
    pub value: f64, pub building: bool, pub noi: f64, pub capIdx: f64, pub cap: f64, pub locPrem: f64, pub yAll: f64, pub stab: f64,
    pub gapF: f64, pub gapC: f64, pub vacN: f64, pub Df: f64, pub Dc: f64, pub Dm: f64, pub vacCost: f64, pub signed: f64,
    pub blended: f64, pub firstUp: f64, pub marked: f64, pub abate: f64, pub floor: f64, pub tAbPv: f64, pub groundPv: f64, pub catchUp: f64, pub runOff: f64,
    /// the deferred maintenance on the day, whether or not the mark does it (`catchUp`: the part of it the mark takes off)
    pub repairs: f64,
    /// the rest of the bill for the parts the mark has replaced, already off `marked`
    pub works: f64,
    /// the parts the mark has replaced (dealview::Works)
    #[serde(skip)]
    pub done: u8,
    /// the building on its income alone, and its site cleared at the whole of its price
    #[serde(skip)]
    pub own: f64,
    #[serde(skip)]
    pub site: f64,
}
impl ValueParts {
    fn dirt(value: f64) -> ValueParts {
        ValueParts { value, building: false, noi: 0.0, capIdx: 0.0, cap: 0.0, locPrem: 0.0, yAll: 0.0, stab: 0.0, gapF: 0.0, gapC: 0.0, vacN: 0.0,
            Df: 0.0, Dc: 0.0, Dm: 0.0, vacCost: 0.0, signed: 0.0, blended: value, firstUp: value, marked: value, abate: 0.0, floor: value, tAbPv: 0.0, groundPv: 0.0, catchUp: 0.0, works: 0.0, runOff: 0.0, repairs: 0.0, done: 0, own: value, site: value }
    }
}
/// Alternative to an immediate cure: collect only the remaining rent roll.
/// No renewals, new lets, sale proceeds or residual land credit. Fixed bills
/// and normal maintenance continue through the last lease. Use the same
/// discount convention as term_and_reversion_parts, with explicit taxes. `ground`: the ground rent a year that comes first.
fn run_off(rec: &ParcelRecord, e: &Econ, h: &HoldView, month: f64, cap: f64, ground: f64) -> f64 {
    let rate = cap + dealview::underwritten_growth_pct(e) / 100.0;
    let pv = |months: f64| {
        let years = max(0.0, months) / 12.0;
        if rate > 1e-9 { (1.0 - pow(1.0 + rate, -years)) / rate } else { years }
    };
    if h.tenants.is_empty() && !h.occ.is_some_and(|v| v > 0.0) { return 0.0; }
    let bill = holding::operating_statement(rec, e, h, f64::INFINITY);
    let tax_psf = bill.tax / max(1.0, lots::rentable_sf(rec));
    let mut end = 0.0;
    let mut receipts = 0.0;
    for t in h.tenants {
        let left = t.endM.0 - month;
        if left <= 0.0 || t.defaulted == Some(true) || t.sf.0 <= 0.0 { continue; }
        let u = t.r#use.map_or(rec.class.as_str(), |u| u.as_str());
        let opex = holding::managed_opex_psf(u, e, holding::plant_save(rec, h), holding::recoverable_service(h.service))
            * value::loc_opex_mult(rec, e, u);
        let (op, tax) = holding::recovery_for(t, opex, tax_psf);
        let free = t.freeUntilM.map_or(0.0, |v| min(left, v.0 - month));
        receipts += ((pv(left) - pv(free)) * t.sf.0 * t.rentPsf.0 + pv(left) * (op + tax)) * (1.0 - T::MGMT_FEE);
        end = max(end, left);
    }
    // Apartments have an aggregate annual turnover roll, no individual expiries.
    let sf = lots::use_rentable_sf(rec, "multifamily") * h.occ.unwrap_or(0.0);
    if sf > 0.0 {
        let free = h.res_free.filter(|(m, _)| *m == month).map_or(0.0, |(_, v)| v);
        receipts += (pv(12.0) * sf * holding::flats_roll_psf(rec, e, h) - free) * (1.0 - T::MGMT_FEE - T::APT_RESERVE);
        end = max(end, 12.0);
    }
    let upkeep = super::leasedesk::cap_plan_bill_mo(value::replacement_cost(rec, e), super::leasedesk::cond_wear(rec, month), 1.0);
    max(0.0, receipts - pv(end) * (bill.opex + bill.tax + 12.0 * upkeep + ground))
}

/// value.ts holdingValueParts: the building's appraisal, step by step.
///
/// It is read as it stands, on the rent its condition gets and with no bill, and with the parts replaced that are worth
/// replacing, on the rent that earns less the bill, and marked at the better. Never the worn rent and the bill together:
/// that takes the same wear off twice (dealview::value_to). So a job adds no more to the value than its price, the day
/// it is ordered.
pub fn holding_value_parts(lp: &LandPx, rec: &ParcelRecord, e: &Econ, h0: &HoldView, month: Option<f64>) -> ValueParts { value_parts(lp, rec, e, h0, month, true) }
/// The same with no work done but what is already paid for: the building left as it stands.
pub fn value_left(lp: &LandPx, rec: &ParcelRecord, e: &Econ, h: &HoldView, month: Option<f64>) -> ValueParts { value_as(lp, rec, e, h, month, true, false) }
fn value_parts(lp: &LandPx, rec: &ParcelRecord, e: &Econ, h: &HoldView, month: Option<f64>, whole: bool) -> ValueParts { value_as(lp, rec, e, h, month, whole, true) }
/// `whole`: the land under it is told whether or not it sets the value; else only the value is the building's own.
fn value_as(lp: &LandPx, rec: &ParcelRecord, e: &Econ, h0: &HoldView, month: Option<f64>, whole: bool, works: bool) -> ValueParts {
    if h0.ground_leased { return ValueParts::dirt(lp.value(&bare_lot(rec))); }
    if rec.class == AssetClass::Land || !truthy(rec.bldgArea.0) { return ValueParts::dirt(lp.value(rec)); }
    // appraisalView: the owner's ask is read at the market
    let mut h = h0.clone();
    let signed = holding::signed_roll(h0.tenants, month.or(e.m.map(|m| m.0)).unwrap_or(0.0));
    if let Some(roll) = &signed { h.tenants = roll; }
    if h0.stance.is_some_and(truthy) || h0.stance_by.is_some() { h.stance = Some(0.0); h.stance_by = None; }
    // (everything else is read on the whole tax bill: a break ends, and what is left of it is added on its own)
    let t_ab_pv = month.map_or(0.0, |m| tax_break_pv(rec, e, &h, m));
    h.tax_abate = None;
    let on = shared(lp, rec, e, &h, month, whole, t_ab_pv);
    let q = h0.cond_idx.or_else(|| tab(T::COND_CENTRE, h0.condition)).unwrap_or(0.65);
    let at = e.m.map(|v| v.0).or(month).unwrap_or(0.0);
    // a replacement paid for and under way counts as done in all of them
    let paid = if on.working { None } else { h0.parts.filter(|_| h0.jobs != 0).map(|p| dealview::with_jobs(rec, p, h0.jobs, at)) };
    let q = paid.as_ref().map_or(q, super::parts::parts_mean);
    if paid.is_some() { (h.condition, h.cond_idx) = (cond_grade(q), Some(q)); }
    let income = value::Income::of(rec, e, true);
    let left = parts_as(lp, rec, e, &h, month, &on, 0.0, income.at(rec, e, h.condition, h.cond_idx).0);
    if on.working || !works { return left; }
    let repairs = dealview::remaining_capex(rec, h0.cond_idx.unwrap_or(q), e.costIdx.0, at, h0.parts, h0.jobs);
    let (sets, n) = dealview::works_worth(rec, e, &income, &on.cap, q, at, paid.or(h0.parts), h0.jobs, left.stab);
    let stab = left.stab;
    let mut best = dealview::best_of_works(left, &sets[..n], stab, |v| v.value, |_, w| {
        (h.condition, h.cond_idx) = (cond_grade(w.cond_idx), Some(w.cond_idx));
        let mut v = parts_as(lp, rec, e, &h, month, &on, w.cost, income.at(rec, e, h.condition, h.cond_idx).0);
        // the part of the bill that is maintenance put off, told apart where the job does all of it
        if w.due_done { v.catchUp = min(repairs, v.works); v.works -= v.catchUp; }
        v.marked -= v.works;
        v.done = w.parts;
        v
    });
    best.repairs = repairs;
    best
}
/// What every one of those reads shares: the income in place (the leases signed run to their ends), what is owed on it, and
/// the lot cleared.
struct Shared { contract_noi: f64, t_ab_pv: f64, abate: f64, new: f64, clearing: f64, whole: bool, unlet: f64, ground_pv: f64, cap_idx: f64, cap: value::CapSite, working: bool, stab_occ: f64 }
fn shared(lp: &LandPx, rec: &ParcelRecord, e: &Econ, h: &HoldView, month: Option<f64>, whole: bool, t_ab_pv: f64) -> Shared {
    let working = month.is_some_and(|m| h.renovating_until.is_some_and(|r| m < r));
    let w = match (h.delivered_m, month) { (Some(d), Some(m)) => value::lease_up_weight(rec, m - d), _ => 0.0 };
    let empty = holding::empty_by_use(rec, e, h);
    let cap = value::CapSite::of(rec, e);
    Shared {
        contract_noi: holding::holding_noi_yr(rec, e, h, if working { month.unwrap() } else { f64::INFINITY })
            + h.ground_rent_out.unwrap_or(0.0),
        t_ab_pv,
        abate: month.map_or(0.0, |m| holding::remaining_abatement(h, m)),
        new: w,
        clearing: month.map_or(0.0, |m| holding::vacant_possession_cost(rec, e, h, m)),
        whole,
        unlet: value::unlet_cut(rec, e, h.condition, h.cond_idx, cap.at_grade(h.condition, h.cond_idx) / 100.0 + value::tax_rate(e) * value::tax_borne_share(rec), holding::physical_occ(rec, h),
            |u| empty.iter().find(|x| x.0 == u).map_or(0.0, |x| x.1)),
        ground_pv: h.gro.map_or(0.0, |g| leasehold_ground_pv(g, e, lp.value(&bare_lot(rec)), month.unwrap_or(g.lastStepM.0), rec.bldgArea.0)),
        cap_idx: value::blend(rec, &e.capRate),
        cap,
        working,
        stab_occ: if month.is_some() { value::stabilised_occupancy(rec, e) } else { 0.0 },
    }
}
/// One of those reads: the building in the condition `h` says, with `bill` spent on it. `stab_noi`: its income let.
#[allow(clippy::too_many_arguments)]
fn parts_as(lp: &LandPx, rec: &ParcelRecord, e: &Econ, h: &HoldView, month: Option<f64>, on: &Shared, bill: f64, stab_noi: f64) -> ValueParts {
    let Shared { contract_noi, t_ab_pv, abate, new, clearing, whole, unlet, ground_pv, cap_idx, cap: caps, working, stab_occ } = *on;
    let cap = caps.at_grade(h.condition, h.cond_idx) / 100.0;
    let y_all = cap + value::tax_rate(e) * value::tax_borne_share(rec);
    let stabilised = stab_noi / y_all;
    let tr = term_and_reversion_parts(e, rec, h, month, stabilised, contract_noi, cap, y_all, stab_occ);
    let blended = tr.value;
    let as_is = month.and_then(|m| lease_up_mark(rec, e, h, m, cap, contract_noi, stab_noi));
    let first_up = match as_is { Some((mark, wt)) => blended + wt * max(0.0, mark - blended), None => blended };
    let marked = first_up * (1.0 - unlet);
    // Never add the rent roll to the capitalized value, or treat this
    // alternative as a source of extra collateral above the unencumbered mark.
    let net = marked - bill - abate;
    let site = value::land_floor_over(lp, rec, e, new, clearing, if whole { f64::NEG_INFINITY } else { net });
    let floor = if site > net { value::with_site(e, net, site) } else { site };
    let run_off_value = if !working && net > floor && contract_noi > 0.0 {
        month.map_or(0.0, |m| min(net, run_off(rec, e, h, m, cap, 0.0)))
    } else { 0.0 };
    let freehold = max(floor, max(run_off_value, net)) + t_ab_pv;
    // On leased land the tenants it has still pay: what is left of their leases, after the ground rent and the works, is the
    // least the building is worth, and that is never less than nothing.
    let signed_on = match (h.gro, month) {
        (Some(g), Some(m)) if !working && contract_noi > g.rentYr.0 => max(0.0, min(freehold, run_off(rec, e, h, m, cap, g.rentYr.0) - bill)),
        _ => 0.0,
    };
    ValueParts {
        value: if h.gro.is_some() { max(signed_on, freehold - ground_pv) } else { freehold },
        building: true, noi: contract_noi, capIdx: (if truthy(cap_idx) { cap_idx } else { 6.0 }) / 100.0, cap,
        locPrem: caps.risk / 100.0,
        yAll: y_all, stab: stabilised,
        gapF: tr.gap_f, gapC: tr.gap_c, vacN: tr.vac_n, Df: tr.df, Dc: tr.dc, Dm: tr.dm, vacCost: tr.vac_cost, signed: tr.signed,
        blended, firstUp: first_up, marked, abate, floor, tAbPv: t_ab_pv, groundPv: ground_pv, catchUp: 0.0, works: bill, repairs: 0.0, runOff: if h.gro.is_some() { signed_on } else { run_off_value }, done: 0, own: net, site,
    }
}

// ---------------------------------------------------------------- what a deed conveys
fn roll_hash(s: &GameState, key: &str) -> f64 {
    let mut h: u32 = 2166136261u32 ^ to_uint32(s.seed.0);
    for c in key.encode_utf16() { h ^= c as u32; h = imul(h as i32, 16777619) as u32; }
    h as f64
}
/// conveyedDeed(...).value: the paper the deed conveys (genRentRoll with no closing), appraised.
pub fn conveyed_value(s: &GameState, lp: &LandPx, rec: &ParcelRecord, distress: bool, grade: Option<&'static str>) -> f64 {
    conveyed_deed(s, lp, rec, distress, grade).0
}

/// leasing.ts conveyedDeed: the value and the vessel it was struck on (the roll, the grade, the index the deed carries).
pub fn conveyed_deed<'a>(s: &'a GameState, lp: &LandPx, rec: &ParcelRecord, distress: bool, grade: Option<&'static str>) -> (f64, HoldView<'a>) {
    let mut v = conveyed_vessel(s, rec, distress, grade);
    v.assessed = Some(value::freehold_value(lp, rec, &s.econ, v.condition, None));
    (holding_value(lp, rec, &s.econ, &v, Some(s.month.0)), v)
}
/// conveyedDeed's vessel with no value struck on it, for a reader of the paper alone (`assessed` is left out: the roll,
/// the occupancy and the flats' rent do not read it).
pub fn conveyed_vessel<'a>(s: &'a GameState, rec: &ParcelRecord, distress: bool, grade: Option<&'static str>) -> HoldView<'a> {
    let e = &s.econ;
    let at = holding::cond_idx_for_grade(s, rec, grade);
    let base = grade.unwrap_or_else(|| cond_grade(at));
    let idx = max(0.30, at - if distress { 0.10 } else { 0.0 });
    let cond = if distress { cond_grade(idx) } else { base };
    const NONE: &[Tenant] = &[];
    let mut v = HoldView {
        tenants: NONE, condition: cond, cond_idx: Some(idx), occ: None, res_rent_psf: None, service: None, stance: None, stance_by: None,
        landmarked: false, assessed: None, cost_basis: 0.0, tax_abate: None, systems_done: false,
        ground_rent_out: None, renovating_until: None, ground_leased: false, delivered_m: None, jobs: 0, gro: land_lease_of(s, &rec.bbl), parts: None, res_free: None, vac: holding::street_vac(e, &rec.bbl),
    };
    v.ground_rent_out = v.gro.map(|g| g.rentYr.0);
    if rec.class != AssetClass::Land && truthy(rec.bldgArea.0) {
        // buildRentRoll
        if lots::share_of(rec, "multifamily") > 0.0 {
            let flats = e.flatRolls.as_ref().is_some_and(|f| f.get(&rec.bbl).is_some());
            let occ_mkt = rent::use_occupancy(rec, e, "multifamily", false);
            v.occ = Some(if flats { occ_mkt } else {
                // the roll's private stream (genRentRoll): seeded on the parcel and the seed, one draw
                let hsh = roll_hash(s, &format!("{}{}", rec.bbl, if distress { "#d" } else { "" }));
                let st = if s.streams.is_some() { if hsh == 0.0 { 1.0 } else { hsh } } else { hsh };
                let u = crate::rng::mulberry32_step(st).1;
                let (a, b) = if distress { (-0.38, -0.16) } else { (-0.05, 0.04) };
                min(0.99, max(0.12, occ_mkt + (a + (b - a) * u)))
            });
            v.res_rent_psf = holding::street_flats_psf(e, &rec.bbl).or_else(|| Some(holding::flats_mark_psf(rec, e, &v)));
        }
        if rec.class != AssetClass::Land && lots::commercial_share(rec) > 0.02 {
            if let Some(st) = e.streetRolls.as_ref().and_then(|m| m.get(&rec.bbl)) { v.tenants = &st.t; }
        }
    }
    v
}

/// leasing.ts ownerDisclosure on a vessel already struck (conveyedDeed's): None for dirt.
pub fn owner_disclosure<'a>(rec: &ParcelRecord, v: &HoldView<'a>, cond_idx: Option<f64>) -> Option<holding::Disclosure<'a>> {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return None; }
    Some(holding::Disclosure { roll: Some(v.tenants), occ: v.occ, cond: Some(v.condition), cond_idx: cond_idx.or(v.cond_idx), res_rent_psf: v.res_rent_psf })
}

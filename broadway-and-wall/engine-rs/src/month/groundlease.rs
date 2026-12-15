//! The player's ground leases (actions.ts tickGroundLeases): an offered lot taken
//! by a lessee who builds on it, the lease running out (the building reverts, is
//! bought out or comes down), a lessee's default, the rent's reviews, and the
//! leases on lots the player no longer owns (the city's).

use crate::fmath;
use crate::fmt::{to_fixed, to_locale_string};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::appraise::{ground_lease_pv, ground_rent_rate, GroundTerms};
use super::credit::{self, cpi_ground_step, ground_lease_terms};
use super::lots::{self, TownSnap};
use super::streetmonth::DeskViews;
use super::tables as T;
use super::{devmonth, econ, signing, supply, value};

const START_YEAR: f64 = T::START_YEAR;

/// actions.ts GROUND_TENANTS: who takes a ground lease (name, use, how long they take to build).
const GROUND_TENANTS: [(&str, &str, &str); 8] = [
    ("a hotel operator", "multifamily", "mid"),
    ("a grocery chain", "retail", "fast"),
    ("a self-storage operator", "industrial", "fast"),
    ("a hospital system", "office", "slow"),
    ("a car dealership group", "retail", "fast"),
    ("a data-centre developer", "industrial", "mid"),
    ("a church", "office", "mid"),
    ("a university", "office", "slow"),
];

fn money(x: f64) -> String { super::demand::money(x) }
fn tab(t: &[(&str, f64)], k: &str) -> f64 { t.iter().find(|r| r.0 == k).map_or(f64::NAN, |r| r.1) }
fn is_tower_ground_use(u: &str) -> bool { u == "office" || u == "multifamily" }
fn far_max_for(rec: &ParcelRecord) -> f64 { max(max(rec.farMaxComm.0, rec.farMaxRes.0), 2.0) }
fn review_of(r: Option<HoldingGroundOfferReview>) -> &'static str { r.map_or("fixed", |r| r.as_str()) }

/// value.ts bareLandRec: the lot as dirt.
pub(crate) fn bare_land_rec(p: &JsMap<ParcelRecord>, s: &GameState, snap: &mut TownSnap, bbl: &str) -> Option<ParcelRecord> {
    p.get(bbl)?;
    let mut r = lots::resolve_rec(p, s, snap, bbl)?;
    r.class = AssetClass::Land;
    r.bldgArea = JsNum(0.0);
    r.floors = JsNum(0.0);
    r.unitsRes = JsNum(0.0);
    r.mix = None;
    Some(r)
}
pub(super) fn land_value(s: &GameState, rec: &ParcelRecord) -> f64 {
    let m = super::land::market_of(&s.econ);
    value::LandPx::new(&s.econ, m.as_ref()).value(rec)
}
/// `{ ...raw, ...standing }`: the parcel as the standing building says it is.
fn as_rec(raw: &ParcelRecord, standing: &BuiltOverride) -> ParcelRecord {
    let mut a = serde_json::to_value(raw).unwrap();
    let b = serde_json::to_value(standing).unwrap();
    if let (Some(ao), Some(bo)) = (a.as_object_mut(), b.as_object()) { for (k, v) in bo { ao.insert(k.clone(), v.clone()); } }
    serde_json::from_value(a).unwrap()
}

/// value.ts neutralGroundRent: the rent whose lease is worth the land.
fn neutral_ground_rent(land: f64, e: &Econ, terms_for: impl Fn(f64) -> GroundTerms, guess: f64) -> f64 {
    let pv = |r: f64| ground_lease_pv(&terms_for(r), land, e);
    if !(land > 0.0) || !(guess > 0.0) || pv(guess) >= land { return guess; }
    let (mut lo, mut hi) = (guess, guess * 2.0);
    let mut i = 0;
    while i < 40 && pv(hi) < land { lo = hi; hi *= 2.0; i += 1; }
    for _ in 0..60 { let mid = (lo + hi) / 2.0; if pv(mid) < land { lo = mid } else { hi = mid } }
    hi
}

struct Quote { land: f64, cap_pct: f64, rent_yr: f64, step_pct: f64, step_every_m: f64, take_mult: f64, fmv_cap_pct: f64 }
pub(crate) struct Quote { pub land: f64, pub cap_pct: f64, pub rent_yr: f64, pub step_pct: f64, pub step_every_m: f64, pub take_mult: f64, pub fmv_cap_pct: f64 }
/// actions.ts groundLeaseQuote (the numbers the month reads).
pub(crate) fn ground_lease_quote(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str, years: f64, review: &str) -> Option<Quote> {
    let raw = p.get(bbl)?;
    if raw.class != AssetClass::Land || raw.bldgArea.0 > 0.0 { return None; }
    if s.built.get(bbl).map_or(0.0, |b| b.bldgArea.0) > 0.0 { return None; }
    if years < T::GROUND_TERM_MIN { return None; }
    let bare = bare_land_rec(p, s, snap, bbl)?;
    if !(bare.lotArea.0 != 0.0 && !bare.lotArea.0.is_nan()) { return None; }
    let land = land_value(s, &bare);
    let mut take_mult = match review { "fmv" => 0.55, "cpi" => 0.85, _ => 1.0 };
    if years < T::GROUND_TOWER_TERM_MIN {
        take_mult *= 0.45 + 0.55 * ((years - T::GROUND_TERM_MIN) / (T::GROUND_TOWER_TERM_MIN - T::GROUND_TERM_MIN));
    }
    let step_pct = if review == "fixed" { if years >= T::GROUND_TOWER_TERM_MIN { 12.0 } else if years >= 60.0 { 14.0 } else { 16.0 } } else { 0.0 };
    let step_every_m = match review { "fixed" => 120.0, "cpi" => 12.0, _ => T::GROUND_FMV_RESET_M };
    let step_frac = match review { "fixed" => step_pct / 100.0, "cpi" => cpi_ground_step(&s.econ), _ => 0.0 };
    let mut cap_pct = 100.0 * ground_rent_rate(&s.econ, step_frac, step_every_m / 12.0, if review == "fmv" { min(step_every_m / 12.0, years) } else { years });
    let fmv_cap_pct = 3.5;
    if review == "fmv" && land > 0.0 {
        let month = s.month.0;
        let terms_for = |r: f64| {
            let gl = GroundLease { bbl: bbl.to_string(), startM: JsNum(month), endM: JsNum(month + years * 12.0), rentYr: JsNum(r), openRentYr: Some(JsNum(r)),
                stepPct: JsNum(0.0), stepEveryM: JsNum(step_every_m), lastStepM: JsNum(month), tenant: String::new(),
                review: Some(HoldingGroundOfferReview::Fmv), fmvCapPct: Some(JsNum(fmv_cap_pct)), r#use: None, sf: None, floors: None, builtM: None };
            ground_lease_terms(&gl, &s.econ, month, 0.0)
        };
        cap_pct = 100.0 * neutral_ground_rent(land, &s.econ, terms_for, land * cap_pct / 100.0) / land;
    }
    Some(Quote { land, cap_pct, rent_yr: round(land * (cap_pct / 100.0)), step_pct, step_every_m, take_mult, fmv_cap_pct })
}
/// actions.ts groundLeaseQuote as the offer screen reads it: the whole object, its cash flow and its two notes.
pub fn ground_lease_quote_json(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, years: f64, review: &str) -> Option<serde_json::Value> {
    let mut snap = TownSnap::new(s, p);
    let q = ground_lease_quote(s, p, &mut snap, bbl, years, review)?;
    let n = |x: f64| serde_json::to_value(x).unwrap_or(serde_json::Value::Null);
    let pad_only = years < T::GROUND_TOWER_TERM_MIN;
    let tower = crate::fmt::number_to_string(T::GROUND_TOWER_TERM_MIN);
    // groundLeaseExpenseBreakdown
    let r = max(0.0, round(q.rent_yr));
    Some(serde_json::json!({
        "land": n(q.land), "rentYr": n(q.rent_yr), "capPct": n(crate::jsnum::fixed(q.cap_pct, 2)), "years": n(years), "review": review,
        "stepPct": n(q.step_pct), "stepEveryM": n(q.step_every_m), "takeMult": n(q.take_mult), "fmvCapPct": n(q.fmv_cap_pct),
        "padOnly": pad_only,
        "cashFlow": { "grossRentYr": n(r), "propertyTaxYr": 0, "insuranceYr": 0, "operatingYr": 0, "tiAtSigning": 0, "brokerageAtSigning": 0, "legalAtSigning": 0, "netRentYr": n(r) },
        "reviewNote": match review {
            "fixed" => format!("+{}% every ten years (preferred by leasehold lenders)", crate::fmt::number_to_string(q.step_pct)),
            "cpi" => "Annual CPI (2% floor, 4% cap); tracks inflation, not land value".to_string(),
            _ => "FMV reset every 20 years, capped at 3.5%/yr compounded; shares land appreciation".to_string(),
        },
        "termNote": if pad_only { format!("Under {tower} years: pad sites only (shops, storage, dealerships). Towers need a longer term; improvements do not revert free.") }
            else { format!("{tower}+ years: towers allowed; improvements revert with the land.") },
    }))
}

/// dev.ts cityValueToReplacement and buildClimate.
fn build_climate(s: &GameState) -> f64 {
    let e = &s.econ;
    let (mut vsum, mut csum) = (0.0, 0.0);
    for k in super::appr::BUILT_CLASSES {
        let value_psf = super::citygov::class_value_psf(e, k, None) * supply::rentable_from_spec(45_000.0, 3.0) / 45_000.0;
        let cost_psf = tab(T::HARD_COST_PSF, k) * tab(T::CONSTRUCTION_TYPE_MULT_3, k) * e.costIdx.0 * (1.0 + T::SOFT_COST) * (1.0 + T::CONTINGENCY);
        let w = max(1.0, e.stock.get(k).map_or(1.0, |v| v.0));
        vsum += value_psf * w;
        csum += cost_psf * w;
    }
    let vtr = if csum > 0.0 { vsum / csum } else { 1.0 };
    max(0.10, min(2.5, fmath::pow(max(0.05, vtr), 1.2)))
}

/// actions.ts pickGroundTenant
fn pick_ground_tenant(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str, years: f64) -> (&'static str, &'static str, &'static str) {
    let far = bare_land_rec(p, s, snap, bbl).map_or(3.0, |b| far_max_for(&b));
    let demand = p.get(bbl).map_or(50.0, |r| r.demandScore.0);
    let pad_only = years < T::GROUND_TOWER_TERM_MIN;
    let mut total = 0.0;
    let weights: Vec<f64> = GROUND_TENANTS.iter().map(|&(name, u, _)| {
        let mut w = 1.0;
        if pad_only && is_tower_ground_use(u) { w = 0.0; }
        if u == "industrial" { w *= if far > 6.0 { 0.25 } else if far > 3.5 { 0.55 } else { 1.15 }; }
        if u == "retail" { w *= if far > 8.0 { 0.35 } else if demand < 35.0 { 0.55 } else { 1.1 }; }
        if u == "office" { w *= if far < 2.0 { 0.35 } else if far >= 4.0 { 1.15 } else { 0.9 }; }
        if u == "multifamily" { w *= if far < 2.5 { 0.4 } else if far >= 4.0 { 1.2 } else { 1.0 }; }
        if name.contains("hotel") { w *= if far < 3.0 || demand < 40.0 { 0.25 } else { 1.1 }; }
        if name.contains("church") { w *= if far > 5.0 || demand > 70.0 { 0.3 } else { 1.0 }; }
        if name.contains("university") || name.contains("hospital") { w *= if far < 2.5 { 0.4 } else { 1.0 }; }
        total += w;
        w
    }).collect();
    if total <= 0.0 { return *GROUND_TENANTS.iter().find(|t| t.1 == "retail" || t.1 == "industrial").unwrap(); }
    let mut r = super::nation::draw(s, "sales") * max(1e-9, total);
    for (i, t) in GROUND_TENANTS.iter().enumerate() { r -= weights[i]; if r <= 0.0 { return *t; } }
    GROUND_TENANTS[GROUND_TENANTS.len() - 1]
}

/// actions.ts groundLesseeBuildableSf: (sf, floors).
fn ground_lessee_buildable_sf(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str, u: &str) -> Option<(f64, f64)> {
    let bare = bare_land_rec(p, s, snap, bbl)?;
    if !(bare.lotArea.0 != 0.0 && !bare.lotArea.0.is_nan()) { return None; }
    let far = far_max_for(&bare);
    let cov = match u { "industrial" => 0.72, "retail" => 0.55, _ => 0.62 };
    let use_cap = match u { "retail" => crate::land::value::RETAIL_FLOORS_MAX, "industrial" => crate::land::value::INDUSTRIAL_FLOORS_MAX, _ => 18.0 };
    let floors = max(1.0, min(use_cap, (far / max(0.08, cov)).ceil()));
    let envelope = bare.lotArea.0 * far;
    let gsf = min(bare.lotArea.0 * cov * floors, envelope);
    if gsf < 2000.0 { return None; }
    Some((round(gsf / 100.0) * 100.0, floors))
}

/// actions.ts lesseeProgram: (sf, floors, months).
fn lessee_program(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str, u: &str, lead: &str, years: f64) -> Option<(f64, f64, f64)> {
    if years < T::GROUND_TOWER_TERM_MIN && is_tower_ground_use(u) { return None; }
    let (sf, floors) = ground_lessee_buildable_sf(s, p, snap, bbl, u)?;
    let bm = T::get(T::BUILD_MONTHS, u).unwrap();
    let stretch = match lead { "slow" => 1.2, "mid" => 1.05, _ => 1.0 };
    Some((sf, floors, round(((bm[0] + bm[1]) / 2.0) * stretch)))
}

/// actions.ts startLesseeJob
fn start_lessee_job(s: &mut GameState, bbl: &str, u: &str, sf: f64, floors: f64, months: f64) {
    let deliver_m = s.month.0 + months;
    let mut mix = JsMap::new();
    mix.set(u, JsNum(1.0));
    let job: GameStateCityJobsItem = serde_json::from_value(serde_json::json!({
        "bbl": bbl, "use": u, "sf": sf, "floors": floors, "startM": s.month.0, "deliverM": deliver_m, "groundLease": true, "mix": mix,
    })).unwrap();
    s.cityJobs.get_or_insert_with(Vec::new).push(job);
    let mut by = JsMap::new();
    by.set(u, JsNum(supply::rentable_from_spec(sf, floors)));
    supply::queue_supply_project(s, bbl, SupplySource::GroundLease, None, deliver_m, by);
}

/// actions.ts groundLeaseFreeReversion
fn free_reversion(gl: &GroundLease) -> bool { (gl.endM.0 - gl.startM.0) / 12.0 + 1e-6 >= T::GROUND_TOWER_TERM_MIN }

/// actions.ts transferGroundLeaseOffBook
pub(crate) fn transfer_off_book(s: &mut GameState, bbl: &str) {
    let Some(gl) = s.groundLeases.as_ref().and_then(|g| g.get(bbl)).cloned() else { return };
    s.cityGroundLeases.get_or_insert_with(JsMap::new).set(bbl, gl);
    drop_ground_lease(s, bbl);
    if let Some(h) = s.holdings.get_mut(bbl) { h.groundLeased = None; }
}
fn drop_ground_lease(s: &mut GameState, bbl: &str) {
    if let Some(g) = s.groundLeases.as_mut() { g.remove(bbl); if g.0.is_empty() { s.groundLeases = None; } }
}
fn drop_jobs(s: &mut GameState, bbl: &str) {
    let jobs = s.cityJobs.take().unwrap_or_default();
    s.cityJobs = Some(jobs.into_iter().filter(|j| !(j.bbl == bbl && j.groundLease == Some(true))).collect());
}

/// actions.ts revertLesseeImprovement
fn revert_lessee_improvement(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, standing: &BuiltOverride, gl: &GroundLease) {
    let rec = as_rec(p.get(bbl).unwrap(), standing);
    let ci = super::rent::initial_cond_idx(&rec, s.month.0, None);
    let h = s.holdings.get_mut(bbl).unwrap();
    h.condIdx = Some(JsNum(ci));
    h.condition = Condition::from_js(super::holding::cond_grade(ci)).unwrap();
    h.deliveredM = Some(gl.builtM.unwrap_or(JsNum(max(0.0, (standing.yearBuilt.0 - START_YEAR) * 12.0))));
    h.tenants = vec![];
    h.occ = Some(JsNum(0.0));
    if h.service.is_none() { h.service = Some(JsNum(0.0)); }
    if h.stance.is_none() { h.stance = Some(JsNum(0.0)); }
    if h.plan.is_none() { h.plan = Some(JsNum(1.0)); }
}

/// actions.ts groundLeaseImprovementBuyout
fn improvement_buyout(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, standing: &BuiltOverride) -> f64 {
    let Some(raw) = p.get(bbl) else { return 0.0 };
    if standing.bldgArea.0 <= 0.0 { return 0.0; }
    let rec = as_rec(raw, standing);
    let repl = value::replacement_cost(&rec, &s.econ);
    let age = max(0.0, START_YEAR + (s.month.0 / 12.0).floor() - standing.yearBuilt.0);
    let life = match standing.class.as_str() { "industrial" => 40.0, "retail" => 35.0, _ => 50.0 };
    let remaining = max(0.18, 1.0 - age / life);
    max(0.0, round(repl * remaining * 0.55))
}

/// actions.ts groundDefaultOdds
fn default_odds(s: &GameState, during_build: bool) -> f64 {
    let cycle = max(0.5, min(3.5, fmath::exp(35.0 * super::leasedesk::labour_slack(&s.econ))));
    let credit = max(0.75, min(2.0, 1.0 / max(0.5, s.econ.creditIdx.0)));
    let annual = if during_build { 0.018 } else { 0.006 };
    (annual * cycle * credit) / 12.0
}

/// value.ts restrikeAppraisal
pub(crate) fn restrike_appraisal(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, bbl: &str) {
    let Some(h) = s.holdings.get(bbl).cloned() else { return };
    let mut snap = TownSnap::new(s, p);
    let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { return };
    let v = round(credit::live_holding_value(s, dv, &rec, &h));
    let h = s.holdings.get_mut(bbl).unwrap();
    h.yrApprV = Some(JsNum(v));
    h.yrApprY = Some(JsNum((s.month.0 / 12.0).floor()));
}

fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    let q = s.month;
    s.news.insert(0, NewsItem { q, kind, text, bbl: None, why: None, lease: None });
}
/// types.ts raiseAlert (a ground lease's)
fn raise_alert(s: &mut GameState, bad: bool, stops: bool, bbl: Option<&str>, title: String, body: String, detail: String) {
    let id = s.nextAlertId.map_or(1.0, |v| v.0);
    s.nextAlertId = Some(JsNum(id + 1.0));
    let text = format!("{title} — {body}");
    let q = s.month;
    s.alerts.get_or_insert_with(Vec::new).push(Alert { id: JsNum(id), q, kind: AlertKind::Ground, tone: AlertTone::from_js(if bad { "bad" } else { "good" }).unwrap(),
        title, body, detail: Some(detail), bbl: bbl.map(|b| b.to_string()), why: None, stops: if stops { Some(true) } else { None } });
    news(s, if bad { NewsItemKind::Warn } else { NewsItemKind::Event }, text);
    let alerts = s.alerts.as_mut().unwrap();
    if alerts.len() > 8 { let k = alerts.len() - 8; alerts.drain(..k); }
}
fn event(s: &mut GameState, bbl: &str, party: &str, outcome: String) {
    let row = PropertyEvent { m: s.month, kind: PropertyEventKind::Default, r#use: None, sf: None, floors: None, party: Some(party.to_string()),
        otherParty: None, amount: None, outcome: Some(outcome) };
    signing::record_property_event(s, bbl, row);
}

/// actions.ts defaultGroundLease
#[allow(clippy::too_many_arguments)]
fn default_ground_lease(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) {
    let Some(gl) = s.groundLeases.as_ref().and_then(|g| g.get(bbl)).cloned() else { return };
    if !s.holdings.get(bbl).is_some() { return; }
    let standing = s.built.get(bbl).cloned();
    let address = p.get(bbl).map_or(bbl.to_string(), |r| r.address.clone());
    let during_build = gl.builtM.is_none() && s.cityJobs.iter().flatten().any(|j| j.bbl == bbl && j.groundLease == Some(true));
    let free_bones = free_reversion(&gl);
    drop_ground_lease(s, bbl);
    s.holdings.get_mut(bbl).unwrap().groundLeased = None;
    drop_jobs(s, bbl);
    devmonth::cancel_supply_project(s, bbl);
    let title = format!("{} defaulted at {address}", gl.tenant);
    match standing.filter(|b| b.bldgArea.0 > 0.0) {
        Some(st) => {
            let area = to_locale_string(round(st.bldgArea.0));
            let fl = crate::fmt::number_to_string(st.floors.0);
            if free_bones {
                revert_lessee_improvement(s, p, bbl, &st, &gl);
                event(s, bbl, &gl.tenant, format!("Ground lease terminated; {area} sf improvement reverted vacant"));
                raise_alert(s, true, true, None, title,
                    format!("Ground rent stopped and the lease terminated. The land and the {fl}-floor {} building revert to you.", st.class.as_str()),
                    format!("{area} sf reverted vacant ({} building).", crate::fmt::number_to_string(st.yearBuilt.0)));
            } else {
                let buyout = improvement_buyout(s, p, bbl, &st);
                if buyout > 0.0 && (s.cash.0 >= buyout || credit::fundable_now(s, dv, p, snap, true) >= buyout) {
                    credit::fund_and_book(s, dv, p, snap, buyout, "bought", true, Some(bbl));
                    revert_lessee_improvement(s, p, bbl, &st, &gl);
                    event(s, bbl, &gl.tenant, format!("Short ground lease terminated; paid {} leasehold buyout for vacant shell", to_locale_string(round(buyout))));
                    raise_alert(s, true, true, None, title,
                        format!("Short-term ground lease: paid a {} leasehold buyout for the {fl}-floor {}, now vacant.", money(buyout), st.class.as_str()),
                        format!("{area} sf at depreciated replacement cost."));
                } else {
                    s.built.remove(bbl);
                    event(s, bbl, &gl.tenant, if buyout > 0.0 {
                        format!("Short ground lease terminated; improvement cleared (buyout ${} unaffordable)", to_locale_string(round(buyout)))
                    } else { "Short ground lease terminated; improvement cleared".to_string() });
                    raise_alert(s, true, true, None, title,
                        if buyout > 0.0 { format!("Ground rent stopped. The {} leasehold buyout went unfunded; the building is removed and the land reverts vacant.", money(buyout)) }
                        else { "Ground rent stopped. Short-term lease: the building does not revert; the land reverts vacant.".to_string() },
                        "Land carry resumes. A longer term gets the building at expiry.".to_string());
                }
            }
        }
        None => {
            s.built.remove(bbl);
            event(s, bbl, &gl.tenant, if during_build { "Ground lease terminated mid-build; vacant land returned to fee-owner control" }
                else { "Ground lease terminated; vacant land returned to fee-owner control" }.to_string());
            raise_alert(s, true, true, None, title,
                if during_build { "Construction abandoned. Ground rent stopped and the lease terminated; the site reverts to you." }
                else { "Ground rent stopped and the lease terminated; the site reverts to you." }.to_string(),
                if during_build { "No completed building. Vacant land; carry resumes." } else { "No completed building. Vacant land." }.to_string());
        }
    }
    restrike_appraisal(s, dv, p, bbl);
}

/// actions.ts stepGroundRent: the review, if one is due. `city` names the map the lease is in.
fn step_ground_rent(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str, city: bool, announce: bool) {
    let month = s.month.0;
    let get = |s: &mut GameState| -> GroundLease {
        let m = if city { s.cityGroundLeases.as_ref() } else { s.groundLeases.as_ref() };
        m.unwrap().get(bbl).unwrap().clone()
    };
    let mut gl = get(s);
    if gl.openRentYr.is_none() { gl.openRentYr = Some(gl.rentYr); }
    let review = review_of(gl.review);
    if month - gl.lastStepM.0 >= gl.stepEveryM.0 {
        let prev = gl.rentYr.0;
        if review == "cpi" {
            gl.rentYr = JsNum(round(gl.rentYr.0 * (1.0 + cpi_ground_step(&s.econ))));
        } else if review == "fmv" {
            let land = bare_land_rec(p, s, snap, bbl).map_or(0.0, |b| land_value(s, &b));
            let uncapped = round(land * ground_rent_rate(&s.econ, 0.0, 1.0, min(gl.stepEveryM.0 / 12.0, (gl.endM.0 - month) / 12.0)));
            let yrs = (month - gl.startM.0) / 12.0;
            let cap = round(gl.openRentYr.unwrap_or(gl.rentYr).0 * fmath::pow(1.0 + gl.fmvCapPct.map_or(3.5, |v| v.0) / 100.0, yrs));
            gl.rentYr = JsNum(max(gl.rentYr.0, min(uncapped, cap)));
        } else {
            gl.rentYr = JsNum(round(gl.rentYr.0 * (1.0 + gl.stepPct.0 / 100.0)));
        }
        gl.lastStepM = s.month;
        if announce && gl.rentYr.0 != prev {
            let addr = p.get(bbl).map_or(bbl.to_string(), |r| r.address.clone());
            let word = match review { "cpi" => "CPI review", "fmv" => "FMV reappraisal", _ => "Rent review" };
            let up = if gl.rentYr.0 > prev { format!(" (+{}%)", to_fixed(((gl.rentYr.0 / prev) - 1.0) * 100.0, 1)) } else { String::new() };
            news(s, NewsItemKind::Info, format!("{word} · {addr} · ground rent now {}{up}.", money(gl.rentYr.0)));
        }
    }
    let m = if city { s.cityGroundLeases.as_mut() } else { s.groundLeases.as_mut() };
    m.unwrap().set(bbl, gl);
}

/// actions.ts defaultCityGroundLease
fn default_city_ground_lease(s: &mut GameState, bbl: &str, gl: &GroundLease) {
    if let Some(g) = s.cityGroundLeases.as_mut() { g.remove(bbl); if g.0.is_empty() { s.cityGroundLeases = None; } }
    drop_jobs(s, bbl);
    devmonth::cancel_supply_project(s, bbl);
    let up = s.built.get(bbl).is_some_and(|b| b.bldgArea.0 > 0.0);
    if !up { s.built.remove(bbl); }
    event(s, bbl, &gl.tenant, if up { "Off-book ground lease terminated; improvement remains as city fabric" }
        else { "Off-book ground lease terminated mid-build; site cleared" }.to_string());
}

/// actions.ts tickGroundLeases
pub fn tick_ground_leases(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    credit::loc_memo_clear();
    let mut snap = TownSnap::new(s, p);
    let mut dv = DeskViews::new(p);
    let bbls: Vec<String> = s.holdings.keys().map(|b| b.to_string()).collect();
    for key in &bbls {
        let Some(offer) = s.holdings.get(key).and_then(|h| h.groundOffer.clone()) else { continue };
        let hb = s.holdings.get(key).unwrap().bbl.clone();
        let dead = {
            let h = s.holdings.get(key).unwrap();
            match p.get(&hb) {
                None => true,
                Some(rec) => rec.class != AssetClass::Land || rec.bldgArea.0 > 0.0 || s.developments.get(&hb).is_some()
                    || s.merged.as_ref().is_some_and(|m| m.get(&hb).is_some()) || h.sale.is_some()
                    || s.groundLeases.as_ref().is_some_and(|g| g.get(&hb).is_some()) || h.loan.val().is_some()
                    || s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| *b == hb))
                    || s.built.get(&hb).map_or(0.0, |b| b.bldgArea.0) > 0.0,
            }
        };
        if dead { s.holdings.get_mut(key).unwrap().groundOffer = None; continue; }
        let rec = p.get(&hb).unwrap();
        let review = review_of(offer.review);
        let years = offer.years.0;
        let Some(q) = ground_lease_quote(s, p, &mut snap, &hb, years, review) else { s.holdings.get_mut(key).unwrap().groundOffer = None; continue };
        let climate = build_climate(s);
        let pr = min(0.14, (0.006 + 0.075 * (lots::live_demand(s, rec.demandScore.0, &rec.block) / 100.0) * climate) * q.take_mult);
        let mut acc = offer.takeAcc.map_or(0.0, |v| v.0) + pr;
        {
            let o = s.holdings.get_mut(key).unwrap().groundOffer.as_mut().unwrap();
            o.takeAcc = Some(JsNum(acc));
        }
        if acc < 1.0 { continue; }
        acc -= 1.0;
        s.holdings.get_mut(key).unwrap().groundOffer.as_mut().unwrap().takeAcc = Some(JsNum(acc));
        let (who, u, lead) = pick_ground_tenant(s, p, &mut snap, &hb, years);
        let Some((sf, floors, months)) = lessee_program(s, p, &mut snap, &hb, u, lead, years) else { continue };
        {
            let h = s.holdings.get_mut(key).unwrap();
            h.groundOffer = None;
            h.groundLeased = Some(true);
            h.broker = None; h.leasingHold = None; h.specSuites = None; h.makeReady = None; h.planCutM = None; h.program = None;
            h.tenants = vec![];
            h.occ = None;
        }
        s.lois.retain(|l| l.bbl != hb);
        if let Some(a) = s.asks.as_mut() { a.retain(|a| a.bbl != hb); }
        let gl = GroundLease { bbl: hb.clone(), startM: s.month, endM: JsNum(s.month.0 + years * 12.0), rentYr: JsNum(q.rent_yr), openRentYr: Some(JsNum(q.rent_yr)),
            stepPct: JsNum(q.step_pct), stepEveryM: JsNum(q.step_every_m), lastStepM: s.month, tenant: who.to_string(),
            review: HoldingGroundOfferReview::from_js(review), fmvCapPct: Some(JsNum(q.fmv_cap_pct)), r#use: TenantUse::from_js(u), sf: Some(JsNum(sf)), floors: Some(JsNum(floors)), builtM: None };
        let free = free_reversion(&gl);
        s.groundLeases.get_or_insert_with(JsMap::new).set(&hb, gl);
        start_lessee_job(s, &hb, u, sf, floors, months);
        let waited = max(1.0, s.month.0 - offer.sinceM.0);
        let rev_word = match review { "fixed" => format!("+{}% every ten", crate::fmt::number_to_string(q.step_pct)), "cpi" => "CPI each year (2–4%)".to_string(), _ => "FMV every twenty, capped".to_string() };
        let yrs = crate::fmt::number_to_string(years);
        let waited_s = if waited >= 24.0 { format!("{} years", crate::fmt::number_to_string(round(waited / 12.0))) }
            else { format!("{} month{}", crate::fmt::number_to_string(waited), if waited == 1.0 { "" } else { "s" }) };
        let body = format!("Ground lease (not a space lease): whole lot for {yrs} years; they build and run a {}-floor {u} ({} sf). Ground rent {}/yr ({rev_word}) through {}. Signed after {waited_s} on offer.",
            crate::fmt::number_to_string(floors), to_locale_string(round(sf)), money(q.rent_yr), econ::month_label(s.month.0 + years * 12.0));
        let detail = if free { format!("{yrs}-year term: at expiry the building reverts to you with the land.") }
            else { format!("{yrs}-year term: at expiry you buy out the building, or it is removed and the land reverts.") };
        raise_alert(s, false, false, Some(&hb), format!("{who} has ground-leased the land at {}", rec.address), body, detail);
    }

    let keys: Vec<String> = s.groundLeases.as_ref().map_or(vec![], |g| g.keys().map(|k| k.to_string()).collect());
    for bbl in &keys {
        let Some(gl) = s.groundLeases.as_ref().and_then(|g| g.get(bbl)).cloned() else { continue };
        if !s.holdings.get(bbl).is_some() { transfer_off_book(s, bbl); continue; }
        if s.month.0 >= gl.endM.0 {
            let addr = p.get(bbl).map_or(bbl.to_string(), |r| r.address.clone());
            drop_ground_lease(s, bbl);
            s.holdings.get_mut(bbl).unwrap().groundLeased = None;
            drop_jobs(s, bbl);
            devmonth::cancel_supply_project(s, bbl);
            match s.built.get(bbl).cloned().filter(|b| b.bldgArea.0 > 0.0) {
                Some(st) => {
                    let age = max(0.0, START_YEAR + (s.month.0 / 12.0).floor() - st.yearBuilt.0);
                    let fl = crate::fmt::number_to_string(st.floors.0);
                    let cls = st.class.as_str();
                    if free_reversion(&gl) {
                        revert_lessee_improvement(s, p, bbl, &st, &gl);
                        let aged = if age >= 1.0 { format!(", {}-year-old", crate::fmt::number_to_string(age)) } else { String::new() };
                        news(s, NewsItemKind::Event, format!("Ground lease expired · {addr}. {fl} floors of {cls} ({} sf{aged}) revert to you vacant.", to_locale_string(round(st.bldgArea.0))));
                    } else {
                        let buyout = improvement_buyout(s, p, bbl, &st);
                        if buyout > 0.0 && (s.cash.0 >= buyout || credit::fundable_now(s, &mut dv, p, &mut snap, true) >= buyout) {
                            credit::fund_and_book(s, &mut dv, p, &mut snap, buyout, "bought", true, Some(bbl));
                            revert_lessee_improvement(s, p, bbl, &st, &gl);
                            let aged = if age >= 1.0 { format!(" ({}-year-old)", crate::fmt::number_to_string(age)) } else { String::new() };
                            news(s, NewsItemKind::Event, format!("Ground lease expired · {addr}. Paid {} leasehold buyout; {fl} floors of {cls} revert vacant{aged}.", money(buyout)));
                        } else {
                            s.built.remove(bbl);
                            let tail = if buyout > 0.0 { format!("The {} leasehold buyout went unfunded; the building is removed and the land reverts vacant.", money(buyout)) }
                                else { "The building does not revert; the land reverts vacant.".to_string() };
                            news(s, NewsItemKind::Event, format!("Ground lease expired · {addr}. {tail}"));
                        }
                    }
                }
                None => {
                    s.built.remove(bbl);
                    news(s, NewsItemKind::Event, format!("Ground lease expired · {addr}. Land reverts; no building was completed."));
                }
            }
            restrike_appraisal(s, &mut dv, p, bbl);
            continue;
        }
        let during_build = gl.builtM.is_none();
        let can_default = during_build || gl.builtM.is_some_and(|b| s.month.0 - b.0 >= 12.0);
        if can_default && econ::news_chance(s, &format!("ground-default:{bbl}"), default_odds(s, during_build)) {
            default_ground_lease(s, &mut dv, p, &mut snap, bbl);
            continue;
        }
        step_ground_rent(s, p, &mut snap, bbl, false, true);
    }

    let keys: Vec<String> = s.cityGroundLeases.as_ref().map_or(vec![], |g| g.keys().map(|k| k.to_string()).collect());
    for bbl in &keys {
        let Some(gl) = s.cityGroundLeases.as_ref().and_then(|g| g.get(bbl)).cloned() else { continue };
        if s.holdings.get(bbl).is_some() {
            s.groundLeases.get_or_insert_with(JsMap::new).set(bbl, gl);
            s.holdings.get_mut(bbl).unwrap().groundLeased = Some(true);
            s.cityGroundLeases.as_mut().unwrap().remove(bbl);
            continue;
        }
        if s.month.0 >= gl.endM.0 {
            s.cityGroundLeases.as_mut().unwrap().remove(bbl);
            drop_jobs(s, bbl);
            devmonth::cancel_supply_project(s, bbl);
            continue;
        }
        let during_build = gl.builtM.is_none();
        let can_default = during_build || gl.builtM.is_some_and(|b| s.month.0 - b.0 >= 12.0);
        if can_default && econ::news_chance(s, &format!("city-ground-default:{bbl}"), default_odds(s, during_build)) {
            default_city_ground_lease(s, bbl, &gl);
            continue;
        }
        step_ground_rent(s, p, &mut snap, bbl, true, false);
    }
    if s.cityGroundLeases.as_ref().is_some_and(|g| g.0.is_empty()) { s.cityGroundLeases = None; }
}

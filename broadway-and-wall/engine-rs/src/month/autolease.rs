//! The building's own leasing team (leasing.ts autoLeaseDesk): on a deed set to auto-lease, each letter is
//! signed when it nets more than waiting for the next one at the owner's ask (autoAccept), countered once at the
//! ask when it does not, and signed or passed on the answer; one over the size limit, or a big tenant's
//! renewal it would turn down, goes to the owner; a tour goes to the letter that nets most. Then the tenants' relief and give-back asks are answered
//! (answerAsk). Pre-lease letters (development) are not ported.
use crate::fmath::pow;
use crate::fmt::{number_to_string, to_fixed, to_locale_string};
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::leasedesk::{self as ld, bump_of, bump_premium_psf, recovery_of};
use super::leasereads as lr;
use super::lots::{self, TownSnap};
use super::streetmonth::DeskViews;
use super::tables as T;
use super::{credit, econ::{lease_up_months_of, month_label}, land, pricing, rent, respond, signing, street, tenantmkt as tm, value};

const AUTO_WHO: &str = "Auto-lease";
/// leasing.ts DISTRESS_ADD_PCT: the default-interest meter
pub(super) const DISTRESS_ADD_PCT: f64 = super::playerloans::DEFAULT_RATE_OVER;
/// leasing.ts LANDLORD_TI_COST
const LANDLORD_TI_COST: f64 = 1.0;
/// leasing.ts TIGHT_AT_NO_PACKAGE / TIGHT_AT_FULL_PACKAGE
const TIGHT_AT_NO_PACKAGE: f64 = 0.35;
const TIGHT_AT_FULL_PACKAGE: f64 = -0.3;
/// plates.ts BLOCK_PREM_GUARD / BLOCK_DISC_GUARD
const BLOCK_PREM_GUARD: f64 = 0.12;
const BLOCK_DISC_GUARD: f64 = 0.15;

fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
fn use_of(rec: &ParcelRecord, l: &LOI) -> String {
    l.r#use.map(|u| u.as_str().to_string()).or_else(|| ld::leasable_uses(rec).into_iter().next()).unwrap_or_else(|| "office".into())
}

/// signedPackageDial
fn signed_package_dial(e: &Econ, k: &str) -> Option<f64> {
    if let Some(c) = e.concIdx.as_ref().and_then(|m| m.get(k)) { if c.0.is_finite() { return Some(c.0); } }
    if !(e.rentIdx.get(k).map_or(0.0, |v| v.0) > 0.0) { return None; }
    Some(min(1.0, tm::comps_package(e, k) / T::CONC_DEPTH))
}
/// vacancyTight
fn vacancy_tight(e: &Econ, use_: Option<&str>) -> f64 {
    match signed_package_dial(e, use_.unwrap_or("office")) {
        None => 0.0,
        Some(c) => TIGHT_AT_NO_PACKAGE + (TIGHT_AT_FULL_PACKAGE - TIGHT_AT_NO_PACKAGE) * max(0.0, min(1.0, c)),
    }
}
/// blockPremAdj
pub fn block_prem_adj(tight: f64, kind: &str) -> f64 {
    let adj = if kind == "floors" { 0.05 * (1.0 + tight) } else if kind == "remnant" { -0.08 + 0.04 * tight } else { 0.0 };
    max(-BLOCK_DISC_GUARD, min(BLOCK_PREM_GUARD, adj))
}
/// blockShapeMult (blocksOf writes the tenants' floors on the holding, as TS does)
fn block_shape_mult(s: &mut GameState, rec: &ParcelRecord, bbl: &str, l: &LOI) -> f64 {
    let use_ = l.r#use.map(|u| u.as_str().to_string()).or_else(|| ld::leasable_uses(rec).into_iter().next());
    let tight = vacancy_tight(&s.econ, use_.as_deref());
    let u = use_.clone().unwrap_or_default();
    let plate = lots::stack_for_use(rec, &u).map_or(0.0, |st| st.plate_sf);
    let kind = match l.blockId {
        Some(id) => {
            let h = s.holdings.get_mut(bbl).unwrap();
            // the blocks as the building stands now, not the `h.blocks` cache (leasing.ts: it went stale when a tenant left)
            let blocks = ld::blocks_of(rec, h);
            blocks.iter().find(|b| b.id.0 == id.0).map(|b| b.kind.as_str())
        }
        None => None,
    };
    let full = kind == Some("floors") || (plate > 0.0 && l.sf.0 + 0.5 >= plate);
    let odd = kind == Some("remnant") || (plate > 0.0 && ld::remnant_sf(l.sf.0, plate, &u));
    1.0 + block_prem_adj(tight, if full { "floors" } else if odd { "remnant" } else { "partial" })
}
/// loiMarket: the current ask on the letter's leg, by the block's shape
pub fn loi_market(s: &mut GameState, rec: &ParcelRecord, bbl: &str, l: &LOI) -> f64 {
    let u = l.r#use.map(|u| u.as_str().to_string()).or_else(|| ld::leasable_uses(rec).into_iter().next());
    let h = s.holdings.get(bbl).unwrap();
    let ask = match &u {
        // (a sitting tenant is asked what it has seen posted)
        Some(u) if l.kind == LOIKind::Renewal => ld::renewal_post(&s.econ, rec, h, u).0,
        Some(u) => lr::current_ask_psf_yr(rec, &s.econ, h, u),
        // no leg to read (a letter with no use on a building with nothing but flats): the building's blend
        None => respond::market_rent(rec, &s.econ, h, None) * super::flats::stale_discount(h.darkMs.map_or(f64::NAN, |v| v.0)),
    };
    ask * block_shape_mult(s, rec, bbl, l)
}
/// loiMandateScore: the letter's net effective as a share of the market
pub fn loi_mandate_score(l: &LOI, market: f64) -> f64 {
    let years = max(1.0, l.termM.0 / 12.0);
    let paid = tm::paid_share(l.termM.0, l.freeM.0);
    let ne = l.rentPsf.0 * paid - (LANDLORD_TI_COST * l.tiPsf.0) / years + bump_premium_psf(l.rentPsf.0, bump_of(l.bumpPct), l.termM.0);
    ne / max(1.0, market)
}

/// streetPackage: (tiMid, freeMid, faceMid)
pub fn street_package(s: &GameState, rec: &ParcelRecord, h: &Holding, l: &LOI) -> (f64, f64, f64) {
    let use_ = use_of(rec, l);
    let (lo, hi) = ld::ti_band_psf_yr(&s.econ, rec, h, &use_);
    let years = max(1.0, l.termM.0 / 12.0);
    let renewal = l.kind.as_str() == "renewal";
    let gen = if renewal {
        match h.tenants.iter().find(|x| x.name == l.name && x.r#use.map_or(use_.as_str(), |u| u.as_str()) == use_) {
            Some(t) => lr::renewal_refresh_share((s.month.0 - t.fitM.map_or(t.startM.0, |v| v.0)) / 12.0),
            None => 0.5,
        }
    } else { 1.0 + (ld::FIRST_GEN_TI_MULT - 1.0) * ld::shell_share(rec, h, &use_, s.month.0) };
    let (face, pkg) = if renewal { ld::renewal_post(&s.econ, rec, h, &use_) } else { ld::letter_post(&s.econ, rec, h, &use_) };
    let eff = face * (1.0 - pkg);
    let ti_mid = ((lo + hi) / 2.0) * years * gen;
    let free_share = if renewal { gen } else { 1.0 };
    let (mid_rent, _, mid_free) = ld::letter_terms(face, eff, ti_mid, l.termM.0, &use_, free_share);
    (ti_mid, mid_free, if face > 0.0 { mid_rent / face } else { 1.0 })
}
/// marketDealShare
pub fn market_deal_share(s: &mut GameState, rec: &ParcelRecord, bbl: &str, l: &LOI) -> f64 {
    let (ti_mid, free_mid, face_mid) = street_package(s, rec, s.holdings.get(bbl).unwrap(), l);
    let years = max(1.0, l.termM.0 / 12.0);
    let mut v = l.clone();
    v.rentPsf = JsNum(face_mid);
    v.tiPsf = JsNum(0.0);
    v.freeM = JsNum(free_mid);
    v.bumpPct = Some(JsNum(T::DEFAULT_BUMP_PCT));
    let r = loi_mandate_score(&v, 1.0) - (LANDLORD_TI_COST * ti_mid) / years / max(1.0, loi_market(s, rec, bbl, l));
    max(0.25, r)
}

/// autoWaitMonths
pub fn auto_wait_months(s: &GameState, rec: &ParcelRecord, h: &Holding, use_: &str) -> f64 {
    let e = &s.econ;
    let market = lease_up_months_of(e, use_, 0.0, 0.0, rent::score_vac_of(e, use_, rent::overall_score(rec, e, Some(use_), h.condIdx.map(|v| v.0))), false);
    let dark = max(0.0, h.darkMs.map_or(0.0, |v| v.0));
    if !(dark > 0.0) { return market; }
    let window = min(12.0, dark);
    let vac = max(max(lr::use_vacant_sf(rec, h, use_, Some(s.month.0)), street::min_lettable_sf(rec, use_)), 1.0);
    let feet = s.autoLeaseLog.as_deref().unwrap_or(&[]).iter().filter(|x| x.bbl == h.bbl && s.month.0 - x.m.0 < window)
        .fold(0.0, |n, x| n + min(vac, max(0.0, x.sf.map_or(0.0, |v| v.0))));
    let seen = (feet / vac) * (dark / window);
    value::own_wait(market, dark, seen)
}
fn auto_rate_pct(s: &GameState, bbl: &str) -> f64 {
    let distressed = s.cash.0 < 0.0 || super::loc::over_months(s) > 0.0 || s.workouts.as_ref().is_some_and(|w| w.get(bbl).is_some());
    pricing::loc_rate(s) + if distressed { DISTRESS_ADD_PCT } else { 0.0 }
}

pub struct AutoAccept { pub ask_psf: f64, pub ask_ne: f64, pub accept_ne: f64, pub accept_psf: f64, pub wait_m: f64, pub rate_pct: f64, pub carry_psf: f64 }
/// autoAccept: what the desk takes today on this letter
pub fn auto_accept(s: &mut GameState, rec: &ParcelRecord, bbl: &str, l: &LOI) -> AutoAccept {
    let use_ = use_of(rec, l);
    let market = loi_market(s, rec, bbl, l);
    let h = s.holdings.get(bbl).unwrap();
    let ask_psf = if l.kind == LOIKind::Renewal { ld::renewal_post(&s.econ, rec, h, &use_).0 } else { lr::current_ask_psf_yr(rec, &s.econ, h, &use_) };
    let ask_ne = market_deal_share(s, rec, bbl, l) * market;
    let h = s.holdings.get(bbl).unwrap();
    let wait_m = auto_wait_months(s, rec, h, &use_);
    let rate_pct = auto_rate_pct(s, bbl);
    let im = max(1e-6, rate_pct / 100.0 / 12.0);
    let annuity = |n: f64| (1.0 - pow(1.0 + im, -n)) / im;
    let e = &s.econ;
    let mk = land::market_of(e);
    let lp = value::LandPx::new(e, mk.as_ref());
    let cond = h.condition.as_str();
    let load = lr::expense_load_psf(&lp, rec, e, cond, &use_, None);
    let carry_psf = street::tenant_expense_psf_yr(street::lease_basis(&use_), load, l.termM.0, e);
    let accept_ne = ask_ne * pow(1.0 + im, -wait_m) - carry_psf * annuity(wait_m) / annuity(max(1.0, l.termM.0));
    AutoAccept { ask_psf, ask_ne, accept_ne, accept_psf: if ask_ne > 0.0 { max(0.0, ask_psf * accept_ne / ask_ne) } else { 0.0 }, wait_m, rate_pct, carry_psf }
}
/// WHAT A TENANT'S REQUEST FOR A LOWER RENT IS WORTH, YES AND NO, each a net effective $/sf a year over the lease it offers: the rent it
/// would pay for as long as its money lasts at that rent, by each of the two readings of its books (tenant.rs lasts_m, lasts_least_m), and
/// where the money goes first, its deposit; then the space let again. What a new tenant is worth is the least this desk would sign one for
/// at the market (auto_accept), after the months the space would stand empty, less the commission and the work a tenant that stays saves.
/// `wait_m`: those months; `cost`: what letting it again takes from the owner's cash, fit-out and all, $.
pub struct Relief { pub yes: f64, pub no: f64, pub market: f64, pub wait_m: f64, pub cost: f64 }
pub fn relief_read(s: &mut GameState, rec: &ParcelRecord, bbl: &str, t: &Tenant, ask_psf: f64, term_m: f64) -> Relief {
    let use_ = t.r#use.map_or_else(|| rec.class.as_str().to_string(), |u| u.as_str().to_string());
    // (at the market, whatever the owner has posted)
    let posted = s.holdings.get_mut(bbl).unwrap().ask.take();
    let mut l = auto_probe_loi(s, rec, s.holdings.get(bbl).unwrap(), &use_);
    (l.sf, l.termM, l.rentPsf, l.bumpPct, l.net, l.recovery) = (t.sf, JsNum(term_m), JsNum(ask_psf), t.bumpPct, t.net, t.recovery);
    let rule = auto_accept(s, rec, bbl, &l);
    let h = s.holdings.get(bbl).unwrap();
    let (market, ti) = (holding_market(s, rec, bbl, &use_), street_package(s, rec, h, &l).0);
    let (sf, years) = (max(1.0, t.sf.0), max(1.0, term_m / 12.0));
    let fee = rule.ask_psf * years * signing::exclusive_fee_rate(Some(h), None).unwrap_or(signing::TENANT_REP_FEE);
    // a base-year tenant that is granted starts on the costs of today: what it pays over its old ones goes too (answer_ask)
    let over = if recovery_of(t) == "base" { max(0.0, signing::stop_psf_now(rec, &s.econ, h, Some(&use_)) - t.baseStopPsf.map_or(f64::INFINITY, |v| v.0)) } else { 0.0 };
    // a tenant that goes under leaves the space as it stands; one whose lease runs out leaves it to be turned (leasingmonth.rs)
    let one = std::slice::from_ref(t);
    let (merge, turn) = (ld::recombination_cost(rec, t, s.econ.costIdx.0) / sf, super::leasingmonth::make_ready_cost(rec, one, s.econ.costIdx.0) / sf);
    let wait_m = rule.wait_m + lr::make_ready_months(&use_);
    let im = max(1e-6, rule.rate_pct / 100.0 / 12.0);
    let annuity = |n: f64| (1.0 - pow(1.0 + im, -n)) / im;
    let new = rule.ask_ne * pow(1.0 + im, -wait_m) - rule.carry_psf * annuity(wait_m) / annuity(max(1.0, term_m));
    let bill = super::tenant::rent_bill(t, s.month.0);
    let worth = |rent: f64, bill: f64, cap: f64| {
        let by = |lasts: f64| {
            let (stays, fails) = (min(cap, lasts), lasts < cap);
            let relet = max(0.0, new - (fee + if fails { merge } else { turn }) / years);
            (rent * stays + relet * (term_m - stays)) / max(1.0, term_m) + if fails { t.deposit.map_or(0.0, |d| d.0) / sf / years } else { 0.0 }
        };
        (by(super::tenant::lasts_least_m(&s.econ, t, bill)) + by(super::tenant::lasts_m(&s.econ, t, bill))) / 2.0
    };
    let out = Relief {
        yes: worth(loi_mandate_score(&l, 1.0), bill - (t.rentPsf.0 - ask_psf) * t.sf.0, term_m) - amend_legal(&s.econ, ask_psf * t.sf.0) / sf / years,
        no: worth(t.rentPsf.0 + over, bill, max(0.0, min(term_m, t.endM.0 - s.month.0))),
        market, wait_m, cost: round((ti + fee + merge) * t.sf.0),
    };
    s.holdings.get_mut(bbl).unwrap().ask = posted;
    out
}
/// autoProbeLoi: a standard letter for the space
fn auto_probe_loi(s: &GameState, rec: &ParcelRecord, h: &Holding, use_: &str) -> LOI {
    let ask = lr::current_ask_psf_yr(rec, &s.econ, h, use_);
    serde_json::from_value(serde_json::json!({
        "id": -1, "bbl": h.bbl, "name": "", "kind": "new", "use": use_, "sf": max(1.0, street::min_lettable_sf(rec, use_)),
        "rentPsf": ask, "termM": if use_ == "multifamily" { 12 } else { 60 }, "tiPsf": 0, "freeM": 0,
        "sector": "finance", "credit": 0, "net": false, "expiresM": 0,
    })).expect("a probe letter")
}
/// autoAcceptToday
pub fn auto_accept_today(s: &mut GameState, rec: &ParcelRecord, bbl: &str) -> Option<AutoAccept> {
    let u = ld::leasable_uses(rec).into_iter().next()?;
    let probe = auto_probe_loi(s, rec, s.holdings.get(bbl).unwrap(), &u);
    Some(auto_accept(s, rec, bbl, &probe))
}

#[derive(Clone, Copy, Default)]
pub struct AutoCaps { pub free: Option<f64>, pub ti: Option<f64>, pub mkt: bool, pub max_sf: Option<f64> }
fn cap_ok(v: Option<JsNum>) -> Option<f64> { v.map(|x| x.0).filter(|x| x.is_finite() && *x >= 0.0) }
/// autoCapsOf
pub fn auto_caps_of(s: &GameState, h: &Holding) -> AutoCaps {
    let hc = h.autoCaps.as_ref();
    let sc = s.autoCaps.as_ref();
    let pick = |a: Option<JsNum>, b: Option<JsNum>| cap_ok(a).or_else(|| cap_ok(b));
    AutoCaps {
        free: pick(hc.and_then(|c| c.free), sc.and_then(|c| c.free)),
        ti: pick(hc.and_then(|c| c.ti), sc.and_then(|c| c.ti)),
        mkt: hc.and_then(|c| c.mkt).or_else(|| sc.and_then(|c| c.mkt)).unwrap_or(false),
        max_sf: pick(hc.and_then(|c| c.maxSf), sc.and_then(|c| c.maxSf)),
    }
}
/// autoCapLimits: (freeM, tiPsf)
pub fn auto_cap_limits(c: &AutoCaps, l: &LOI) -> (f64, f64) {
    let years = max(1.0, l.termM.0) / 12.0;
    (c.free.map_or(f64::INFINITY, |f| (f * years + 1e-9).floor()), c.ti.map_or(f64::INFINITY, |t| ((l.rentPsf.0 / 12.0) * t * years * 100.0).floor() / 100.0))
}
/// autoOverCap
fn auto_over_cap(c: &AutoCaps, l: &LOI, mkt_face: Option<f64>) -> Option<String> {
    if c.mkt { if let Some(f) = mkt_face { if l.rentPsf.0 + 0.005 < f { return Some(format!("pays ${}/sf, under your market rent floor of ${}/sf", to_fixed(l.rentPsf.0, 2), to_fixed(f, 2))); } } }
    let (free, ti) = auto_cap_limits(c, l);
    if l.freeM.0 > free { return Some(format!("asks {} mo free, your cap is {} mo per lease year ({} mo on {} yr)", number_to_string(l.freeM.0), to_fixed(c.free.unwrap(), 1), number_to_string(free), number_to_string(round(l.termM.0 / 12.0)))); }
    if l.tiPsf.0 > ti + 0.005 { return Some(format!("asks ${}/sf TI, your cap is {} mo of rent per lease year (${}/sf here)", number_to_string(round(l.tiPsf.0)), to_fixed(c.ti.unwrap(), 1), to_fixed(ti, 2))); }
    None
}
/// autoCounterRent
pub(super) fn auto_counter_rent(l: &LOI, market: f64, ti: f64, free: f64, target: f64) -> f64 {
    rent_that_reads(l.rentPsf.0, target, |r| { let mut v = l.clone(); v.rentPsf = JsNum(r); v.tiPsf = JsNum(ti); v.freeM = JsNum(free); loi_mandate_score(&v, market) })
}
/// The least rent from `r0` up, to the cent, that `at` reads at `target`; not a number where no rent does.
fn rent_that_reads(r0: f64, target: f64, at: impl Fn(f64) -> f64) -> f64 {
    let s0 = at(r0);
    if s0 >= target { return r0; }
    let slope = at(r0 + 1.0) - s0;
    if !(slope > 1e-9) { return f64::NAN; }
    ((r0 + (target - s0) / slope) * 100.0).ceil() / 100.0
}
/// logAuto
fn log_auto(s: &mut GameState, e: AutoLeaseEntry) {
    let m = s.month.0;
    let mut keep: Vec<AutoLeaseEntry> = s.autoLeaseLog.take().unwrap_or_default().into_iter().filter(|x| m - x.m.0 < 12.0).collect();
    keep.push(e);
    let n = keep.len();
    if n > 600 { keep.drain(0..n - 600); }
    s.autoLeaseLog = Some(keep);
}
fn entry(s: &GameState, bbl: &str, v: AutoLeaseEntryV, sf: f64) -> AutoLeaseEntry { AutoLeaseEntry { m: s.month, bbl: bbl.into(), v, ne: None, deal: None, floor: None, sf: Some(JsNum(sf)) } }
fn remove_loi(s: &mut GameState, id: f64) { s.lois.retain(|o| o.id.0 != id); }
/// autoPass
fn auto_pass(s: &mut GameState, l: &LOI, rec: &ParcelRecord, why: &str) {
    let e = entry(s, &l.bbl, AutoLeaseEntryV::Passed, l.sf.0);
    log_auto(s, e);
    remove_loi(s, l.id.0);
    signing::no_renewal(s, l, "you declined the renewal");
    news(s, NewsItemKind::Info, format!("{AUTO_WHO} passed on {} at {}: {}.", l.name, rec.address, why));
}
/// The letter goes to the player, on the terms it stands at.
fn auto_refer(s: &mut GameState, mut l: LOI, rec: &ParcelRecord, why: &str) {
    l.referred = Some(true);
    let e = entry(s, &l.bbl, AutoLeaseEntryV::Referred, l.sf.0);
    log_auto(s, e);
    news(s, NewsItemKind::Warn, format!("{AUTO_WHO} referred {} at {} to you: {}.", l.name, rec.address, why));
    if let Some(o) = s.lois.iter_mut().find(|o| o.id.0 == l.id.0) { *o = l; }
}
/// autoWhy
fn auto_why(ne: f64, r: &AutoAccept) -> String {
    format!("nets ${}/sf after free rent and TI; auto-lease takes ${}/sf or better today (your ask nets ${}, about {} mo to the next LOI, {}% discount rate)",
        to_fixed(ne, 2), to_fixed(r.accept_ne, 2), to_fixed(r.ask_ne, 2), number_to_string(round(r.wait_m)), to_fixed(r.rate_pct, 1))
}
/// isMajorLease: a large lease in a building of any size, or the renewal of a tenant that has more than half of it. Whether
/// the building keeps most of its rent is the owner's to say: the only tenant of one was let go for having 9,953 sq ft.
pub fn is_major_lease(rec: &ParcelRecord, l: &LOI) -> bool {
    let commercial = commercial_sf(rec);
    l.sf.0 >= 10_000.0 && l.sf.0 >= 0.25 * commercial || l.kind == LOIKind::Renewal && l.sf.0 > commercial / 2.0
}
/// The same line for a tenant's request, which rewrites a lease that is there as a renewal does.
fn is_major_ask(rec: &ParcelRecord, a: &TenantAsk) -> bool {
    let commercial = commercial_sf(rec);
    a.sf.0 >= 10_000.0 && a.sf.0 >= 0.25 * commercial || a.sf.0 > commercial / 2.0
}
/// What a lawyer usually charges for a small change to a lease, $ of 2023, as the pay it moves with is: the average of 32 lawyers' bids to write a lease modification
/// (https://www.contractscounsel.com/m/lease-modification-agreement-pricing) [S].
const AMEND_LEGAL: f64 = 950.0;
/// WHAT CHANGING A LEASE COSTS IN LAWYERS, $, for `rent_yr` $ a year of the rent it touches: that at the town's pay, or 1% of the year's rent for a
/// big one [K]. ($8,000 was the least, more than a year of the cut itself for three small tenants in four.)
pub fn amend_legal(e: &Econ, rent_yr: f64) -> f64 { round(max(AMEND_LEGAL * e.wageIdx.map_or(1.0, |v| v.0), rent_yr * 0.01)) }
/// principalFee
fn principal_fee(h: Option<&Holding>, l: &LOI) -> f64 {
    signing::exclusive_fee_rate(h, Some(l)).unwrap_or(if matches!(l.kind.as_str(), "new" | "prelease") { signing::TENANT_REP_FEE } else { signing::RENEWAL_SELF_FEE })
}
/// autoSign: signed, or why not. (Every refusal was put down to money: a tenant whose space had just gone to another was told
/// off for the fit-out you could not pay.)
#[allow(clippy::too_many_arguments)]
fn auto_sign(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, rec: &ParcelRecord, l: &mut LOI, rule: &AutoAccept) -> Result<(), String> {
    let broke = || Err("cash and line of credit cannot cover TI and LC".to_string());
    if l.kind.as_str() == "prelease" {
        // NOTHING MOVES TODAY: the fit-out, commission and deposit move the month the building delivers (dev.ts deliver)
        let market = loi_market(s, rec, &l.bbl.clone(), l);
        let ne = loi_mandate_score(l, market);
        let deal = if rule.ask_ne > 0.0 { (ne * market) / rule.ask_ne } else { 1.0 };
        super::devlease::commit_prelease(s, l, rec)?;
        remove_loi(s, l.id.0);
        let mut e = entry(s, &l.bbl, AutoLeaseEntryV::Signed, l.sf.0);
        e.ne = Some(JsNum(ne));
        e.deal = Some(JsNum(deal));
        e.floor = if rule.ask_ne > 0.0 { Some(JsNum(rule.accept_ne / rule.ask_ne)) } else { None };
        log_auto(s, e);
        let text = format!("{AUTO_WHO} signed a pre-lease with {} at {}, delivery {}: {} sf at ${}/sf from delivery, net effective {}% of ask.",
            l.name, rec.address, month_label(l.deliverM.map_or(s.month.0, |v| v.0)), to_locale_string(round(l.sf.0)), to_fixed(l.rentPsf.0, 2), number_to_string(round(deal * 100.0)));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Deal, text, bbl: Some(l.bbl.clone()), why: None, lease: None });
        return Ok(());
    }
    let bbl = l.bbl.clone();
    // the log and the news carry the holding's own bbl (TS h.bbl)
    let hb = s.holdings.get(&bbl).map_or_else(|| bbl.clone(), |h| h.bbl.clone());
    let fee = principal_fee(s.holdings.get(&bbl), l);
    let cost = signing::loi_signing_cash(l);
    if signing::vehicle_signs(s, s.holdings.get(&bbl)) {
        if signing::vehicle_purse(s) < cost { return broke(); }
    } else {
        let own = signing::signing_need(s, l);
        if max(0.0, s.cash.0) + credit::loc_available(s, dv, p, snap) < own { return broke(); }
        let short = (own - s.cash.0).ceil();
        if short > 0.0 { credit::draw_line_in_place(s, dv, p, snap, short); }
    }
    let market = loi_market(s, rec, &bbl, l);
    let ne = loi_mandate_score(l, market);
    let deal = if rule.ask_ne > 0.0 { (ne * market) / rule.ask_ne } else { 1.0 };
    let before = s.holdings.get(&bbl).map_or(0, |h| h.tenants.len());
    signing::sign_loi(s, rec, &bbl, l, Some(fee))?;
    if l.kind.as_str() == "new" && s.holdings.get(&bbl).map_or(0, |h| h.tenants.len()) <= before { return Err("the space is gone".into()); }
    credit::cover_cash_shortfall(s, dv, p, snap);
    remove_loi(s, l.id.0);
    let mut e = entry(s, &hb, AutoLeaseEntryV::Signed, l.sf.0);
    e.ne = Some(JsNum(ne));
    e.deal = Some(JsNum(deal));
    e.floor = if rule.ask_ne > 0.0 { Some(JsNum(rule.accept_ne / rule.ask_ne)) } else { None };
    log_auto(s, e);
    let kind_s = l.kind.as_str();
    let text = format!("{AUTO_WHO} signed {} at {}: {} sf at ${}/sf", l.name, rec.address, to_locale_string(round(l.sf.0)), to_fixed(l.rentPsf.0, 2))
        + &if l.tiPsf.0 > 0.0 { format!(", ${}/sf TI", number_to_string(round(l.tiPsf.0))) } else { String::new() }
        + &if l.freeM.0 > 0.0 { format!(", {} mo free", number_to_string(l.freeM.0)) } else { String::new() }
        + if kind_s == "renewal" { " (renewal)" } else if kind_s == "expansion" { " (expansion)" } else { "" }
        + &format!(", net effective {}% of ask.", number_to_string(round(deal * 100.0)));
    s.news.insert(0, NewsItem {
        q: s.month, kind: NewsItemKind::Deal, text, bbl: Some(hb.clone()), why: None,
        lease: Some(NewsItemLease { name: l.name.clone(), address: rec.address.clone(), sf: JsNum(round(l.sf.0)), rentPsf: l.rentPsf, termM: l.termM, freeM: l.freeM, tiPsf: l.tiPsf, kind: Some(kind_s.to_string()) }),
    });
    Ok(())
}

/// `most_ti`: the most fit-out the owner lets its desk pay, $/sf
/// tenantCounterOutcome: the tenant's answer to the desk's counter (the letter takes the asked terms, or its
/// opener back on a walk, or its counter-back)
pub(super) fn tenant_counter_outcome(s: &GameState, rec: &ParcelRecord, h: &Holding, l: &mut LOI, rent_psf: f64, ti: f64, free: f64, bump: f64, most_ti: f64) -> &'static str {
    if l.openRentPsf.is_none() { l.openRentPsf = Some(l.rentPsf); }
    if l.openTiPsf.is_none() { l.openTiPsf = Some(l.tiPsf); }
    if l.openFreeM.is_none() { l.openFreeM = Some(l.freeM); }
    if l.openBumpPct.is_none() { l.openBumpPct = Some(JsNum(bump_of(l.bumpPct))); }
    if l.openTermM.is_none() { l.openTermM = Some(l.termM); }
    let (open_ti, open_free, open_bump, ot, opened_at) = (l.openTiPsf.unwrap().0, l.openFreeM.unwrap().0, l.openBumpPct.unwrap().0, l.openTermM.unwrap().0, l.openRentPsf.unwrap().0);
    let ask_term = l.termM.0;
    let use_s = l.r#use.map(|u| u.as_str().to_string());
    let market = respond::signs_at(rec, &s.econ, h, use_s.as_deref());
    let ne_ask = ld::net_effective_psf(l, rent_psf, ti, Some(free), Some(bump));
    let mut ov = l.clone();
    ov.termM = JsNum(ot);
    let ne_open = ld::net_effective_psf(&ov, opened_at, open_ti, Some(open_free), Some(open_bump));
    let ans = respond::tenant_answer(l, ne_open, ne_ask, false, -respond::term_indifference_shift(l, ask_term) * market);
    l.countered = Some(true);
    l.askedRentPsf = Some(JsNum(rent_psf));
    l.askedTiPsf = Some(JsNum(ti));
    l.askedFreeM = Some(JsNum(free));
    l.askedBumpPct = Some(JsNum(bump));
    l.askedTermM = Some(JsNum(ask_term));
    l.rentPsf = JsNum(rent_psf);
    l.tiPsf = JsNum(ti);
    l.freeM = JsNum(free);
    l.bumpPct = Some(JsNum(bump));
    l.termM = JsNum(ask_term);
    match ans {
        respond::Answer::Took => "took",
        respond::Answer::Walked => {
            l.rentPsf = JsNum(opened_at);
            l.tiPsf = JsNum(open_ti);
            l.freeM = JsNum(open_free);
            l.bumpPct = Some(JsNum(open_bump));
            l.termM = JsNum(ot);
            "walked"
        }
        respond::Answer::Countered(target) => {
            respond::counter_back_pub(l, target, rent_psf, ti, free, bump, ask_term, tm::landlord_rate(&s.econ, use_s.as_deref().unwrap_or_else(|| rec.class.as_str())), most_ti);
            "countered"
        }
    }
}

/// answerAsk: grant or decline a tenant's relief or give-back ask. Err leaves the state as TS's caller does: unchanged.
pub fn answer_ask(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, id: f64, grant: bool) -> Result<(), String> {
    let Some(a) = s.asks.as_ref().and_then(|v| v.iter().find(|x| x.id.0 == id)).cloned() else { return Err("That request has expired.".into()) };
    if s.holdings.get(&a.bbl).is_some_and(|h| h.groundLeased == Some(true)) { return Err("Ground leased. The tenant who leases your land answers this request.".into()); }
    let asks = s.asks.as_mut().unwrap();
    asks.retain(|x| x.id.0 != id);
    if asks.is_empty() { s.asks = None; }
    let rec = if s.holdings.get(&a.bbl).is_some() { lots::resolve_rec(p, s, snap, &a.bbl) } else { None };
    let ti = s.holdings.get(&a.bbl).and_then(|h| h.tenants.iter().position(|x| x.name == a.name && x.startM.0 == a.tenantStartM.0));
    let (Some(rec), Some(ti)) = (rec, ti) else { return Err("That tenant is no longer on the roll.".into()) };
    let bbl = a.bbl.clone();
    let month = s.month.0;
    if a.kind.map(|k| k.as_str()) == Some("giveback") {
        if !grant {
            let t = &mut s.holdings.get_mut(&bbl).unwrap().tenants[ti];
            t.strainedM = Some(JsNum(month));
            let text = format!("Space giveback declined · {} · {}. Lease on all {}k sf runs to {}.", t.name, rec.address, to_fixed(t.sf.0 / 1000.0, 1), month_label(t.endM.0));
            news(s, NewsItemKind::Info, text);
            return Ok(());
        }
        let t = &s.holdings.get(&bbl).unwrap().tenants[ti];
        let freed = min(a.giveSf.map_or(0.0, |v| v.0), t.sf.0 - 1.0);
        if freed <= 0.0 { return Err("No space to take back.".into()); }
        let legal = amend_legal(&s.econ, t.rentPsf.0 * freed);
        if credit::fundable_on(s, dv, p, snap, true, &bbl) < legal { return Err(format!("Legal fees to take the space back ${}K, available ${}K.", to_fixed(legal / 1000.0, 0), to_fixed(credit::fundable_on(s, dv, p, snap, true, &bbl) / 1000.0, 0))); }
        credit::fund_and_book(s, dv, p, snap, legal, "leasing", true, Some(&bbl));
        let t = &s.holdings.get(&bbl).unwrap().tenants[ti];
        let use_ = t.r#use.map(|u| u.as_str().to_string()).unwrap_or_else(|| rec.class.as_str().to_string());
        signing::note_tenant_sf_change(s, &use_, freed);
        let h = s.holdings.get_mut(&bbl).unwrap();
        let old_sf = h.tenants[ti].sf.0;
        h.tenants[ti].sf = JsNum(old_sf - freed);
        let t_use = h.tenants[ti].r#use;
        let block = ld::block_id_for_sf(&rec, h, &use_, freed);
        h.makeReady.get_or_insert_with(Vec::new).push(HoldingMakeReadyItem { sf: JsNum(freed), readyM: JsNum(month + lr::make_ready_months(&use_)), r#use: t_use, blockId: block.map(JsNum) });
        let t = &mut h.tenants[ti];
        let fit = min(1.05, ld::suite_fit(t) * old_sf / t.sf.0);
        signing::set_suite_fit(t, fit);
        t.strainedM = None;
        let dep = lr::deposit_for(t.rentPsf.0, t.sf.0, t.credit.0);
        let held = t.deposit.map_or(0.0, |v| v.0);
        if held > dep {
            t.deposit = Some(JsNum(dep));
            signing::move_deposit(s, &bbl, -(held - dep));
        }
        let t = &s.holdings.get(&bbl).unwrap().tenants[ti];
        let text = format!("Space returned at {}: {} gives back {}k sf, keeps {}k sf at ${}/sf. Returned space needs make-ready work before it can be leased.",
            rec.address, t.name, to_fixed(freed / 1000.0, 1), to_fixed(t.sf.0 / 1000.0, 1), to_fixed(t.rentPsf.0, 0));
        news(s, NewsItemKind::Deal, text);
        return Ok(());
    }
    if !grant {
        let t = &mut s.holdings.get_mut(&bbl).unwrap().tenants[ti];
        t.strainedM = Some(JsNum(month));
        let text = format!("Relief declined · {} · {}. Rent stays ${}/sf to {}.", t.name, rec.address, to_fixed(t.rentPsf.0, 2), month_label(t.endM.0));
        news(s, NewsItemKind::Info, text);
        return Ok(());
    }
    let legal = amend_legal(&s.econ, a.askPsf.0 * a.sf.0);
    if credit::fundable_on(s, dv, p, snap, true, &bbl) < legal { return Err(format!("Legal fees to amend the lease ${}K, available ${}K.", to_fixed(legal / 1000.0, 0), to_fixed(credit::fundable_on(s, dv, p, snap, true, &bbl) / 1000.0, 0))); }
    credit::fund_and_book(s, dv, p, snap, legal, "leasing", true, Some(&bbl));
    let h = s.holdings.get_mut(&bbl).unwrap();
    let old = h.tenants[ti].rentPsf.0;
    h.tenants[ti].rentPsf = a.askPsf;
    h.tenants[ti].endM = JsNum(h.tenants[ti].endM.0 + a.addM.0);
    h.tenants[ti].strainedM = None;
    if recovery_of(&h.tenants[ti]) == "base" {
        let u = h.tenants[ti].r#use.map(|u| u.as_str().to_string());
        let stop = signing::stop_psf_now(&rec, &s.econ, s.holdings.get(&bbl).unwrap(), u.as_deref());
        s.holdings.get_mut(&bbl).unwrap().tenants[ti].baseStopPsf = Some(JsNum(fixed(stop, 2)));
    }
    let t = &s.holdings.get(&bbl).unwrap().tenants[ti];
    let text = format!("Relief granted at {}: {} to ${}/sf from ${}, lease extended to {}.", rec.address, t.name, to_fixed(a.askPsf.0, 2), to_fixed(old, 2), month_label(t.endM.0));
    news(s, NewsItemKind::Deal, text);
    Ok(())
}

/// THE STANDING ORDER ON RENEWALS (standingorders.rs): in a building with no auto-lease, a tenant that offers to stay at the
/// player's share of the market or better is signed. One under it, over the size limit, major, already in talks or that the
/// cash and the line cannot pay for is the player's to answer, as it was. It declines nobody. Where the player says so, one
/// under it is countered once at the market's own net effective rent, as a counter at market from the letter is.
fn renew_desk<'p>(s: &mut GameState, dv: &mut DeskViews<'p>, p: &'p JsMap<ParcelRecord>, snap: &mut TownSnap) {
    let Some((at, max_sf, counter)) = super::standingorders::renewals(s) else { return };
    let ids: Vec<f64> = s.lois.iter().filter(|l| l.kind == LOIKind::Renewal && l.countered != Some(true) && l.stage != Some(LOIStage::Countered) && l.referred != Some(true) && l.sf.0 < max_sf).map(|l| l.id.0).collect();
    for id in ids {
        let Some(mut l) = s.lois.iter().find(|l| l.id.0 == id).cloned() else { continue };
        let bbl = l.bbl.clone();
        if !s.holdings.get(&bbl).is_some_and(|h| h.autoLease != Some(true) && h.groundLeased != Some(true)) { continue; }
        let Some(rec) = lots::resolve_rec(p, s, snap, &bbl) else { continue };
        if is_major_lease(&rec, &l) { continue; }
        // (the market the page holds the letter to, after free months and fit-out: letterRead, LoiNegotiate.tsx. Against the asking
        // rent, which is before both, a tenant shown at 4% over market missed an order to sign at 90%)
        let u = use_of(&rec, &l);
        let market = { let h = s.holdings.get(&bbl).unwrap(); max(1.0, rent::use_rent_psf_yr(&rec, &s.econ, h.condition.as_str(), &u, h.condIdx.map(|v| v.0))) };
        let share = |l: &LOI, rent: f64| ld::owner_effective_psf(l, rent, l.tiPsf.0, None, None) / market;
        if share(&l, l.rentPsf.0) + 1e-9 < at {
            if !counter { continue; }
            let rent = rent_that_reads(l.rentPsf.0, 1.0, |r| share(&l, r));
            if !rent.is_finite() { continue; }
            let (h, bump, ti, free) = (s.holdings.get(&bbl).unwrap().clone(), bump_of(l.bumpPct), l.tiPsf.0, l.freeM.0);
            if tenant_counter_outcome(s, &rec, &h, &mut l, rent, ti, free, bump, f64::INFINITY) == "walked" {
                remove_loi(s, id);
                signing::no_renewal(s, &l, "your counter was over what they would pay");
                super::standingorders::did(s, "walked", Some(&bbl), Some(&l.name), round(l.rentPsf.0 * l.sf.0));
                news(s, NewsItemKind::Info, format!("Standing order countered {} at {} at market, ${}/sf. They walked.", l.name, rec.address, to_fixed(rent, 2)));
                continue;
            }
            // their answer is on the letter, signed or not
            if let Some(o) = s.lois.iter_mut().find(|o| o.id.0 == id) { *o = l.clone(); }
            if share(&l, l.rentPsf.0) + 1e-9 < at { continue; }
        }
        let rule = auto_accept(s, &rec, &bbl, &l);
        // (the signing is the auto-lease team's own, so its line in that team's log comes off: the order keeps its own)
        let logged = s.autoLeaseLog.clone();
        if auto_sign(s, dv, p, snap, &rec, &mut l, &rule).is_err() { continue; }
        s.autoLeaseLog = logged;
        if let Some(n) = s.news.first_mut() { n.text = n.text.replacen(AUTO_WHO, "Standing order", 1); }
        super::standingorders::did(s, "renew", Some(&bbl), Some(&l.name), round(l.rentPsf.0 * l.sf.0));
    }
}
/// leasing.ts autoLeaseDesk
pub fn auto_lease_desk(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    // the month's views, as TS keeps them on the state for the whole desk
    let mut dv = DeskViews::new(p);
    auto_lease_desk_in(s, &mut dv, p, snap);
}
/// autoLeaseDesk with the views the caller already holds on this state (tickLeasing's)
pub fn auto_lease_desk_in<'p>(s: &mut GameState, dv: &mut DeskViews<'p>, p: &'p JsMap<ParcelRecord>, snap: &mut TownSnap) {
    let auto = |s: &GameState, b: &str| s.holdings.get(b).is_some_and(|h| h.autoLease == Some(true) && h.groundLeased != Some(true));
    let mut seen_tour: Vec<f64> = Vec::new();
    let ids: Vec<f64> = s.lois.iter().map(|l| l.id.0).collect();
    for id in ids {
        let Some(loi) = s.lois.iter().find(|l| l.id.0 == id).cloned() else { continue };
        let pre = loi.kind.as_str() == "prelease";
        if if pre { !super::devlease::prelease_on_auto(s, &loi.bbl) } else { !auto(s, &loi.bbl) } { continue; }
        let bbl = loi.bbl.clone();
        // A BUILDING STILL GOING UP IS PRICED AS THE BUILDING IT WILL BE (leasing.ts letterView): the view's
        // holding stands in under the lot while the letter is worked, and the real one goes back after.
        let view = if pre { super::devlease::letter_view(s, &loi) } else { None };
        if view.is_none() && s.holdings.get(&bbl).is_none() { continue; }
        let rec = match &view { Some((r, _)) => r.clone(), None => match lots::resolve_rec(p, s, snap, &bbl) { Some(r) => r, None => continue } };
        let real = view.map(|(_, vh)| { let old = s.holdings.get(&bbl).cloned(); s.holdings.set(&bbl, vh); old });
        'one: {
            let mut mine = loi.clone();
            if let Some(tour) = loi.tourId {
                if seen_tour.contains(&tour.0) { break 'one; }
                seen_tour.push(tour.0);
                let party: Vec<LOI> = s.lois.iter().filter(|l| l.tourId.map(|v| v.0) == Some(tour.0)).cloned().collect();
                if party.len() > 1 {
                    let mut scored: Vec<(f64, LOI)> = Vec::new();
                    for l in party { let m = loi_market(s, &rec, &bbl, &l); scored.push((loi_mandate_score(&l, m), l)); }
                    scored.sort_by(|a, b| { let d = b.0 - a.0; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
                    mine = scored[0].1.clone();
                    let lost: Vec<f64> = scored[1..].iter().map(|x| x.1.id.0).collect();
                    s.lois.retain(|l| !lost.contains(&l.id.0));
                }
            }
            if mine.referred == Some(true) { break 'one; }
            let caps = auto_caps_of(s, s.holdings.get(&bbl).unwrap());
            let over_size = caps.max_sf.is_some_and(|c| mine.sf.0 >= c);
            if over_size {
                let why = format!("{} sf is over your {} sf auto-lease limit", to_locale_string(round(mine.sf.0)), to_locale_string(caps.max_sf.unwrap()));
                auto_refer(s, mine, &rec, &why);
                break 'one;
            }
            // A BIG ONE IS WORKED LIKE ANY OTHER, BUT LETTING A BIG TENANT GO IS YOURS TO SAY. (Every big one came to the player, so a
            // book of single tenant buildings on auto-lease with no size limit sent each of its renewals back to the desk.)
            let to_lose = mine.kind == LOIKind::Renewal && is_major_lease(&rec, &mine);
            macro_rules! pass { ($why:expr) => {{ let why: &str = $why; if to_lose { auto_refer(s, mine.clone(), &rec, why); } else { auto_pass(s, &mine, &rec, why); } }} }
            let rule = auto_accept(s, &rec, &bbl, &mine);
            let mkt_face = if caps.mkt { let u = use_of(&rec, &mine); Some(holding_market(s, &rec, &bbl, &u)) } else { None };
            let ne_of = |s: &mut GameState, l: &LOI| { let m = loi_market(s, &rec, &bbl, l); loi_mandate_score(l, m) * max(1.0, m) };
            macro_rules! clears { ($l:expr) => {{ let l: &LOI = $l; auto_over_cap(&caps, l, mkt_face).is_none() && ne_of(s, l) + 0.005 >= rule.accept_ne }} }
            macro_rules! settle { ($prefix:expr) => {{
                let prefix: &str = $prefix;
                if let Some(over) = auto_over_cap(&caps, &mine, mkt_face) { pass!(&format!("{prefix}{over}")); }
                else if !clears!(&mine) { let ne = ne_of(s, &mine); pass!(&format!("{prefix}{}", auto_why(ne, &rule))); }
                else if let Err(why) = auto_sign(s, dv, p, snap, &rec, &mut mine, &rule) { pass!(why.trim_end_matches('.')); }
            }} }
            let countered_stage = mine.stage == Some(LOIStage::Countered);
            if clears!(&mine) || countered_stage { settle!(if countered_stage { "final offer " } else { "" }); break 'one; }
            if mine.countered == Some(true) { break 'one; }
            let market = loi_market(s, &rec, &bbl, &mine);
            let (lim_free, lim_ti) = auto_cap_limits(&caps, &mine);
            let ti = min(mine.tiPsf.0, lim_ti);
            let free = min(mine.freeM.0, lim_free);
            let ne_rent = auto_counter_rent(&mine, market, ti, free, rule.ask_ne / max(1.0, market));
            if !ne_rent.is_finite() {
                let why = match auto_over_cap(&caps, &mine, mkt_face) { Some(w) => w, None => { let ne = ne_of(s, &mine); auto_why(ne, &rule) } };
                pass!(&why);
                break 'one;
            }
            let rent_psf = match mkt_face { Some(f) => max(ne_rent, (f * 100.0).ceil() / 100.0), None => ne_rent };
            let bump = bump_of(mine.bumpPct);
            let outcome = { let h = s.holdings.get(&bbl).unwrap().clone(); tenant_counter_outcome(s, &rec, &h, &mut mine, rent_psf, ti, free, bump, lim_ti) };
            if outcome == "walked" {
                let hb = s.holdings.get(&bbl).unwrap().bbl.clone();
                let e = entry(s, &hb, AutoLeaseEntryV::Walked, mine.sf.0);
                log_auto(s, e);
                remove_loi(s, mine.id.0);
                signing::no_renewal(s, &mine, "your counter was over what they would pay");
                let text = format!("{AUTO_WHO} countered {} at {} at your ask, ${}/sf", mine.name, rec.address, to_fixed(rent_psf, 2))
                    + &if ti < mine.tiPsf.0 { format!(" with ${}/sf TI", number_to_string(round(ti))) } else { String::new() }
                    + &if free < mine.freeM.0 { format!(" and {} mo free", number_to_string(free)) } else { String::new() }
                    + ". They walked.";
                news(s, NewsItemKind::Info, text);
                break 'one;
            }
        settle!(if outcome == "took" { "" } else { "their counter " });
        }
        match real { Some(Some(h)) => s.holdings.set(&bbl, h), Some(None) => { s.holdings.remove(&bbl); } None => {} }
    }
    renew_desk(s, dv, p, snap);
    let asks: Vec<TenantAsk> = s.asks.clone().unwrap_or_default();
    for a in asks {
        if !auto(s, &a.bbl) { continue; }
        if s.holdings.get(&a.bbl).is_none() { continue; }
        let Some(rec) = lots::resolve_rec(p, s, snap, &a.bbl) else { continue };
        // (a lower rent is taken where it beats the full rent until the money is gone and then a new tenant: the rule it asked by)
        let grant = a.kind.map(|k| k.as_str()) == Some("giveback") || {
            let t = s.holdings.get(&a.bbl).unwrap().tenants.iter().find(|t| t.name == a.name && t.startM.0 == a.tenantStartM.0).cloned();
            t.is_some_and(|t| { let r = relief_read(s, &rec, &a.bbl, &t, a.askPsf.0, t.endM.0 - s.month.0 + a.addM.0); r.yes + 0.005 >= r.no })
        };
        // one over your size limit comes to you, and so does a big one the team would refuse, as a letter does; it waits in Open items
        let limit = auto_caps_of(s, s.holdings.get(&a.bbl).unwrap()).max_sf;
        if limit.is_some_and(|c| a.sf.0 >= c) || !grant && is_major_ask(&rec, &a) {
            // (counted once: the desk is worked again on any change to its limits)
            let told = s.autoLeaseLog.iter().flatten().any(|e| e.v == AutoLeaseEntryV::Referred && e.m == a.arrivedM && e.bbl == a.bbl && e.sf == Some(a.sf));
            if a.arrivedM == s.month && !told { let e = entry(s, &a.bbl, AutoLeaseEntryV::Referred, a.sf.0); log_auto(s, e); }
            continue;
        }
        // answerAsk works on a copy, and a refusal is dropped with it
        credit::loc_memo_clear();
        let mut next = s.clone();
        // TS answers on a clone, which carries no noted reserves (GameState.monthReserve: keyed by the firms' objects, which the clone replaces)
        next.monthReserve = None;
        let mut dv2 = DeskViews::new(p);
        if answer_ask(&mut next, &mut dv2, p, snap, a.id.0, grant).is_ok() {
            *s = next;
            let e = entry(s, &a.bbl, if grant { AutoLeaseEntryV::Granted } else { AutoLeaseEntryV::Refused }, a.sf.0);
            log_auto(s, e);
        }
        credit::loc_memo_clear();
    }
}
/// The building's rentable space that is let by lease: everything but its apartments.
pub fn commercial_sf(rec: &ParcelRecord) -> f64 { ld::leasable_uses(rec).iter().fold(0.0, |a, u| a + lots::use_rentable_sf(rec, u)) }
/// autoMarketFloor
pub fn auto_market_floor(s: &GameState, rec: &ParcelRecord, bbl: &str, l: &LOI) -> f64 { holding_market(s, rec, bbl, &use_of(rec, l)) }
/// managedRentPsfYr on the letter's leg
fn holding_market(s: &GameState, rec: &ParcelRecord, bbl: &str, use_: &str) -> f64 {
    super::holding::managed_rent_psf_yr(rec, &s.econ, &super::holding::HoldView::of(s.holdings.get(bbl).unwrap()), use_)
}

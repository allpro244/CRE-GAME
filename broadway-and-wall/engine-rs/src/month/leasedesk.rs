//! The player's leasing desk, its readers (RUST_PORT_PLAN.md phase 3, item 2): leasing.ts's letters and
//! their terms (letterPost, letterTerms, fitOutPsf, netEffectivePsf, stampReservation, tourOpen), a sitting
//! tenant's fit and its renewal (suiteFit, fitWantSf, renewalIntent), the building's plates (plates.ts
//! blocksOf, matchBlock, blockIdForSf, assignTenantFloors), the bricks' wear and the plan's bill (value.ts
//! condWear, capPlanBillMo), and the small reads the month takes (labourSlack, industryStress,
//! tenantSqueeze, supportableOcc, hashChance). Every one gives the TypeScript's numbers.
#![allow(non_snake_case)]

use crate::fmath::pow;
use crate::jsnum::{fixed, imul, max, min, round};
use crate::state::{JsMap, JsNum};
use crate::state::types::*;
use super::leasereads as lr;
use super::streetmonth::{self as sm, DeskViews};
use super::tables as T;
use super::tenantmkt::{self as tm, DealSide};
use super::{holding, lots, rent, street, value};

pub const FIRST_GEN_TI_MULT: f64 = 1.7;
pub const DEMISE_PSF: f64 = 9.0;
pub const TI_VALUE: f64 = 0.75;
pub const SVC_START: f64 = 0.55;
pub const SVC_SPEED: f64 = 0.022;
const REMNANT_OF_PLATE: f64 = 0.35;
const START_YEAR: f64 = 2000.0;

fn clamp(v: f64, a: f64, b: f64) -> f64 { max(a, min(b, v)) }
fn clamp01(v: f64) -> f64 { max(0.0, min(1.0, v)) }
fn ord(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }

/// leasing.ts hashChance: a seeded hash of a string, in [0, 1)
pub fn hash_chance(s: &str) -> f64 {
    let mut h: i32 = 2166136261u32 as i32;
    for c in s.encode_utf16() { h ^= c as i32; h = imul(h, 16777619); }
    h ^= ((h as u32) >> 16) as i32; h = imul(h, 2246822507u32 as i32);
    h ^= ((h as u32) >> 13) as i32; h = imul(h, 3266489909u32 as i32);
    h ^= ((h as u32) >> 16) as i32;
    (h as u32) as f64 / 4294967296.0
}

/// suiteFit: the staff a tenant has against the staff it signed for
pub fn suite_fit(t: &Tenant) -> f64 { ord(t.staff, 1.0) / max(0.05, ord(t.staffSign, 1.0)) }

/// leasableUses: the building's uses, flats excluded
pub fn leasable_uses(rec: &ParcelRecord) -> Vec<String> { lots::uses(rec).into_iter().filter(|u| u != "multifamily").collect() }

/// fitWantSf: the feet a requirement takes of `cap`, demised so nothing under a suite is left behind
pub fn fit_want_sf(rec: &ParcelRecord, want: f64, cap: f64, use_: Option<&str>) -> f64 {
    let du = lr::dominant_use(rec);
    let floor = street::min_lettable_sf(rec, use_.unwrap_or(&du));
    if cap < floor { return 0.0; }
    let take = min(cap.floor(), max(floor, round(want)));
    let left = cap - take;
    if left > 0.0 && left < floor { return cap.floor(); }
    if take >= floor { take } else { 0.0 }
}

/// unlettableRemainderSf: the feet left under the building's smallest suite, leg by leg
pub fn unlettable_remainder_sf(rec: &ParcelRecord, h: &Holding, use_: Option<&str>) -> f64 {
    let legs: Vec<String> = match use_ { Some(u) => vec![u.to_string()], None => leasable_uses(rec) };
    let mut n = 0.0;
    for u in legs.iter().filter(|u| u.as_str() != "multifamily") {
        let free = lr::use_vacant_sf(rec, h, u, None);
        if free > 0.0 && free < street::min_lettable_sf(rec, u) { n += free; }
    }
    if n >= 100.0 { round(n) } else { 0.0 }
}

/// shellShare: the share of the leg's vacant feet that are still shell
pub fn shell_share(rec: &ParcelRecord, h: &Holding, use_: &str, q: f64) -> f64 {
    let shell = h.shellSf.as_ref().and_then(|m| m.get(use_)).map_or(0.0, |v| v.0);
    if !(shell > 0.0) { return 0.0; }
    let vac = lr::use_vacant_sf(rec, h, use_, Some(q));
    if vac > 0.0 { clamp01(shell / vac) } else { 0.0 }
}

/// tiBandPsfYr: the market's allowance band for the use, $/sf a year of term
pub fn ti_band_psf_yr(e: &Econ, rec: &ParcelRecord, h: &Holding, use_: &str) -> (f64, f64) {
    let (lo, hi) = T::TI_ASK.iter().find(|x| x.0 == use_).or_else(|| T::TI_ASK.iter().find(|x| x.0 == "office")).map(|x| (x.1, x.2)).unwrap();
    let base = T::get(T::RENT_BASE, use_).or_else(|| T::get(T::RENT_BASE, "office")).unwrap();
    let rent = rent::use_rent_psf_yr(rec, e, h.condition.as_str(), use_, h.condIdx.map(|c| c.0)) * holding::face_gross_up(e, use_);
    let c = e.costIdx.0;
    if !(rent > 0.0) { return (lo * c, hi * c); }
    (min(lo * c, (lo / base) * rent), min(hi * c, (hi / base) * rent))
}

/// fitOutPsf: the fit-out a suite needs over the term
pub fn fit_out_psf(e: &Econ, rec: &ParcelRecord, h: &Holding, use_: &str, term_m: f64, shell: f64, quality_ti: f64) -> f64 {
    let (lo, hi) = ti_band_psf_yr(e, rec, h, use_);
    ((lo + hi) / 2.0) * (max(12.0, term_m) / 12.0) * quality_ti * (1.0 + (FIRST_GEN_TI_MULT - 1.0) * clamp01(shell))
}

/// market.ts labourSlack: unemployment over its natural rate
pub fn labour_slack(e: &Econ) -> f64 {
    let u_n = e.uStar.map_or(T::OPENING_UNEMP, |v| v.0);
    e.unemployment.map_or(u_n, |v| v.0) - u_n
}

/// market.ts industryStress (the swans' trade wave is off: swans.ts SWANS_OFF)
pub fn industry_stress(e: &Econ, k: &str) -> f64 {
    let mom = e.industryMom.as_ref().and_then(|m| m.get(k)).map_or(0.0, |v| v.0) + 0.0;
    clamp(-mom / 0.03, 0.0, 1.0)
}

/// tenantBooks.ts tenantSqueeze
pub fn tenant_squeeze(f: &TenantFin) -> f64 {
    max(0.0, 1.5 - f.cover.0) * 0.6 + max(0.0, 3.0 - f.liqM.0) * 0.35 + max(0.0, -f.margin.0) * 4.0
}

/// sizeGrade: the covenant its size earns, for a commercial use
pub fn size_grade(use_: &str, sf: f64) -> Option<f64> {
    if use_ == "office" || use_ == "retail" || use_ == "industrial" { Some(lr::credit_of_size(use_, sf)) } else { None }
}

/// letterPost: what a letter is written against, a renewal's too: the building's asking rent, and the package off it
pub fn letter_post(e: &Econ, rec: &ParcelRecord, h: &Holding, use_: &str) -> (f64, f64) {
    (lr::current_ask_psf_yr(rec, e, h, use_), lr::current_package(e, h, use_))
}

/// WHAT A SITTING TENANT IS ASKED: the building's asking rent, but one just raised counts only as far as it has stood. The tenant has
/// watched what the space beside it is offered at for as long as a firm looks before it signs (`search_months`), and does not take a
/// number put up this month for the rent here (`Holding.stanceSeen`). A cut it takes at once.
pub fn renewal_post(e: &Econ, rec: &ParcelRecord, h: &Holding, use_: &str) -> (f64, f64) {
    let (face, pkg) = letter_post(e, rec, h, use_);
    let Some(seen) = h.stanceSeen.as_ref().and_then(|m| m.get(use_)) else { return (face, pkg) };
    let now = holding::stance_of(&holding::HoldView::of(h), Some(use_));
    (face * (1.0 + T::ASK_STEP * min(seen.0, now)) / (1.0 + T::ASK_STEP * now), pkg)
}
/// The owner is about to post another ask: what its tenants have seen until now is kept (`renewal_post`), to the month's end at least,
/// so that asks put up and taken down again within a month leave nothing behind.
pub fn ask_changes(h: &mut Holding) {
    for u in ["office", "retail", "industrial"] {
        if h.stanceSeen.as_ref().is_some_and(|m| m.get(u).is_some()) { continue; }
        let was = holding::stance_of(&holding::HoldView::of(h), Some(u));
        h.stanceSeen.get_or_insert_with(JsMap::new).set(u, JsNum(was));
    }
}
/// `months` more of the ask as it stands: the tenants' idea of it moves up to it, and one no longer over it is dropped.
pub fn ask_stood(h: &mut Holding, months: f64) {
    let Some(was) = h.stanceSeen.take() else { return };
    let mut m = JsMap::new();
    for (u, seen) in was.0 {
        let now = holding::stance_of(&holding::HoldView::of(h), Some(&u));
        let seen = fixed(seen.0 + (now - seen.0) * months / tm::search_months(&u), 4);
        // (a tenth of a point of rent, and no less, is still to come)
        if now - seen > 0.01 { m.set(&u, JsNum(seen)); }
    }
    if !m.0.is_empty() { h.stanceSeen = Some(m); }
}

/// letterTerms: the one net-effective rule — (rentPsf, tiPsf, freeM)
pub fn letter_terms(post_face: f64, eff: f64, fit_psf: f64, term_m: f64, use_: &str, free_share: f64) -> (f64, f64, f64) {
    let yrs = max(1.0, term_m / 12.0);
    let ti = round(max(0.0, fit_psf));
    let (face, free_m) = tm::lease_shape(max(post_face, eff + ti / yrs), eff, ti / yrs, term_m, use_, free_share);
    (fixed(face, 2), ti, free_m)
}

/// avgRentWithBump
pub fn avg_rent_with_bump(start: f64, bump_pct: f64, term_m: f64) -> f64 {
    let years = max(1.0, term_m / 12.0);
    let r = bump_pct / 100.0;
    if r.abs() < 1e-9 { return start; }
    let full = (years + 1e-9).floor();
    let frac = years - full;
    let mut sum = 0.0;
    let mut i = 0.0;
    while i < full { sum += start * pow(1.0 + r, i); i += 1.0; }
    if frac > 0.001 { sum += start * pow(1.0 + r, full) * frac; }
    sum / years
}
pub fn bump_premium_psf(rent: f64, bump: f64, term_m: f64) -> f64 { avg_rent_with_bump(rent, bump, term_m) - avg_rent_with_bump(rent, T::DEFAULT_BUMP_PCT, term_m) }
/// bumpOf: the escalator on the paper, the market standard when none
pub fn bump_of(b: Option<JsNum>) -> f64 { match b { Some(v) if v.0.is_finite() => v.0, _ => T::DEFAULT_BUMP_PCT } }
/// value.ts recoveryOf
pub fn recovery_of(t: &Tenant) -> &'static str { t.recovery.map_or(if t.net { "nnn" } else { "gross" }, |r| r.as_str()) }

/// netEffectivePsf: a letter's rent net of free months, the allowance against the one it opened with, and its escalator
/// at what money costs this firm: a dollar of fit-out is a dollar it need not find today, worth its level payment over the lease, up to what it has a
/// use for; and a month free at the start is worth more than a month at the end. (An older letter has neither figure and keeps its old scale.)
pub fn net_effective_psf(loi: &LOI, rent: f64, ti: f64, free_m: Option<f64>, bump: Option<f64>) -> f64 {
    let term = loi.termM.0;
    let years = max(1.0, term / 12.0);
    let free = max(0.0, free_m.unwrap_or(loi.freeM.0));
    if let (Some(r), Some(cap)) = (loi.moneyPct, loi.buildPsf) {
        let r = max(0.0, r.0 / 100.0);
        let open_ti = loi.openTiPsf.map_or(loi.tiPsf.0, |v| v.0);
        let bump = bump.unwrap_or_else(|| bump_of(loi.bumpPct));
        let use_of = |x: f64| min(x, max(cap.0, open_ti));
        let v = pow(1.0 + max(1e-6, r), -1.0 / 12.0);
        let n = max(1.0, term);
        let paid = pow(v, free) * (1.0 - pow(v, n)) / (1.0 - pow(v, n + free));
        return rent * paid + (open_ti - use_of(ti)) * tm::level(r, years) + bump_premium_psf(rent, bump, term);
    }
    let paid = tm::paid_share(term, free);
    let open_ti = loi.openTiPsf.map_or(loi.tiPsf.0, |v| v.0);
    let bump = bump.unwrap_or_else(|| bump_of(loi.bumpPct));
    rent * paid + (TI_VALUE * (open_ti - ti)) / years + bump_premium_psf(rent, bump, term)
}

/// The same letter's rent as the owner keeps it: after free months AND the fit-out paid for it. The market it is
/// compared with (`effective`) is after both. `net_effective_psf` is the tenant's own scale and stays as it is.
pub fn owner_effective_psf(loi: &LOI, rent: f64, ti: f64, free_m: Option<f64>, bump: Option<f64>) -> f64 {
    let years = max(1.0, loi.termM.0 / 12.0);
    let bump = bump.unwrap_or_else(|| bump_of(loi.bumpPct));
    rent * tm::paid_share(loi.termM.0, max(0.0, free_m.unwrap_or(loi.freeM.0))) - ti / years + bump_premium_psf(rent, bump, loi.termM.0)
}

/// What money costs the firm that writes, and the most fit-out it has a use for: what a move into the space costs to build, up to the most the market
/// gives over the lease; a firm that stays builds no more than the refresh it asked for. Before `stamp_reservation`, which reads both.
pub fn stamp_money(loi: &mut LOI, e: &Econ, use_: &str, firm: Option<&Tenant>) {
    let most = T::TI_ASK.iter().find(|x| x.0 == use_).map_or(0.0, |x| x.2) * e.costIdx.0 * max(1.0, loi.termM.0 / 12.0);
    let build = max(loi.tiPsf.0, if loi.kind == LOIKind::Renewal { 0.0 } else { round(min(tm::move_bill_psf(e, use_), most)) });
    let r = firm.map_or_else(|| super::tenant::usual_rate(e, Some(loi.sector.as_str()), loi.credit.0), |t| super::tenant::money_rate(e, t, build * loi.sf.0));
    loi.moneyPct = Some(JsNum(fixed(100.0 * r, 2)));
    loi.buildPsf = Some(JsNum(build));
}

/// stampReservation: what the letter's firm holds back, and its clock
pub fn stamp_reservation(loi: &mut LOI, offer_eff: f64, res: Option<f64>, patience_m: Option<f64>, alt_bbl: Option<&str>) {
    let open = net_effective_psf(loi, loi.rentPsf.0, loi.tiPsf.0, Some(loi.freeM.0), Some(bump_of(loi.bumpPct)));
    loi.resNE = Some(JsNum(fixed(open + max(0.0, res.unwrap_or(offer_eff) - offer_eff), 4)));
    if let Some(p) = patience_m { loi.patienceM = Some(JsNum(round(p))); }
    if let Some(a) = alt_bbl { if !a.is_empty() { loi.altBbl = Some(a.to_string()); } }
}

/// A tour's option as the firm read it (streetRolls.ts, `opt` and `alt`).
pub struct TourOpt { pub joint: f64, pub post: f64, pub res: f64, pub u: Option<f64> }
/// tourOpen: (bid, res, tasteU, the read's post, joint, to four places) — a letter opened where the street would have signed it
pub fn tour_open(opt: &TourOpt, alt: Option<&DealSide>, post_eff: f64, hold: f64) -> (f64, f64, Option<f64>, f64, f64) {
    let now = if post_eff == opt.post { DealSide { post: opt.post, joint: opt.joint, res: opt.res } }
        else { DealSide { post: post_eff, res: opt.res * (post_eff / opt.post), joint: opt.post + opt.joint - post_eff } };
    let res = tm::firm_walk_away(&now, alt);
    let (rp, rj) = (fixed(now.post, 4), fixed(now.joint, 4));
    if now.joint + now.post - now.res < 0.0 { return (0.0, res, opt.u, rp, rj); }
    let settle = tm::deal_eff(&now, alt);
    let open = settle - max(0.0, settle - now.res) * hold;
    (min(1.0, open / post_eff), res, opt.u, rp, rj)
}
/// WHAT A FIRM STILL HOLDS BACK AFTER A LEASING BROKER HAS BARGAINED. The broker asks the settled rent, the firm has offered
/// its opener, and they meet in the middle, as a firm meets the player's own counter (`tenant_answer`) and as
/// hagglers on eBay tend to (Backus, Blake, Larsen & Tadelis, QJE 2020: offers at the midpoint of the last two) [S~].
pub fn brokered_hold(hold: f64) -> f64 { hold / 2.0 }

/// absorption.ts supportableOcc: how much of the address the market will absorb
pub fn supportable_occ(e: &Econ, rec: &ParcelRecord, use_: Option<&str>) -> f64 {
    let d = rent::demand_idx(rec.demandScore.0);
    let cls = use_.unwrap_or(rec.class.as_str());
    let pivot = e.locIdxMeanBy.as_ref().and_then(|m| m.get(cls)).map(|v| v.0).or(e.locIdxMean.map(|v| v.0)).unwrap_or(0.62);
    clamp(0.985 - 0.75 * max(0.0, pivot - d), 0.70, 0.985)
}

/// value.ts condWear: a month's wear on the bricks
pub fn cond_wear(rec: &ParcelRecord, q: f64) -> f64 {
    let age = START_YEAR + (q / 12.0).floor() - super::rent::eff_year(rec);
    T::get(T::COND_DECAY, rec.class.as_str()).unwrap_or(0.0024) * (1.0 + min(0.50, age / 220.0)) * super::dealview::spec_wear_mult(rec.buildSpec.map(|v| v.0))
}
/// value.ts capPlanBillMo
pub fn cap_plan_bill_mo(repl: f64, wear: f64, mult: f64) -> f64 { round((T::CAP_PLAN_RATE * mult * repl * (wear / T::COND_WEAR_REF)) / 12.0) }

/// rollBumpPct: what a prospect opens at
pub fn roll_bump_pct(e: &Econ, credit: f64) -> f64 {
    let soft = -min(0.35, 12.0 * max(0.0, labour_slack(e)));
    let base = if credit == 2.0 { 2.0 } else if credit == 1.0 { 2.5 } else { 2.875 };
    round(clamp(base + soft, 0.0, 5.0) * 4.0) / 4.0
}

// ------------------------------------------------------------------ plates.ts
pub(super) fn remnant_sf(sf: f64, plate: f64, use_: &str) -> bool {
    if !(sf > 0.0) || !(plate > 0.0) { return false; }
    sf < plate * REMNANT_OF_PLATE && sf < lots::market_norm_suite_sf(use_, plate)
}
/// plates.ts assignTenantFloors: each tenant on the floors it holds (written on the tenant)
pub fn assign_tenant_floors(rec: &ParcelRecord, tenants: &mut [Tenant]) {
    for stack in lots::stacks_of(rec) {
        let mut mine: Vec<usize> = (0..tenants.len()).filter(|&i| tenants[i].r#use.map_or(stack.use_.as_str(), |u| u.as_str()) == stack.use_).collect();
        mine.sort_by(|&a, &b| { let d = tenants[b].sf.0 - tenants[a].sf.0; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { a.cmp(&b) } });
        let n = stack.floors.max(0.0) as usize;
        let mut free = vec![stack.plate_sf; n];
        for ti in mine {
            let t = &mut tenants[ti];
            if let (Some(lo), Some(hi)) = (t.floorLo, t.floorHi) {
                let (lo, hi) = (lo.0, hi.0);
                let mut f = lo;
                while f <= hi {
                    let i = f - stack.floor_lo;
                    if !(i < 0.0 || i >= stack.floors) { let span = hi - lo + 1.0; let i = i as usize; free[i] = max(0.0, free[i] - t.sf.0 / span); }
                    f += 1.0;
                }
                continue;
            }
            let mut remaining = t.sf.0;
            let mut start: i64 = -1;
            let mut take: Vec<f64> = Vec::new();
            let mut i = 0;
            while i < n && remaining > 0.5 {
                if free[i] <= 0.5 {
                    if start >= 0 && remaining <= 0.5 { break; }
                    if start >= 0 && remaining > 0.5 { let l = take.len() - 1; take[l] += remaining; remaining = 0.0; break; }
                    i += 1;
                    continue;
                }
                if start < 0 { start = i as i64; }
                let bite = min(free[i], remaining);
                take.push(bite);
                remaining -= bite;
                i += 1;
            }
            if start < 0 { t.floorLo = Some(JsNum(stack.floor_lo)); t.floorHi = Some(JsNum(stack.floor_lo)); continue; }
            if remaining > 0.5 { let l = take.len() - 1; take[l] += remaining; }
            let from = start as usize;
            let to = from + take.len() - 1;
            t.floorLo = Some(JsNum(stack.floor_lo + from as f64));
            t.floorHi = Some(JsNum(stack.floor_lo + to as f64));
            for j in from..=to { free[j] = max(0.0, free[j] - take[j - from]); }
        }
    }
}
/// plates.ts blocksOf: the building's vacant space as blocks of floors (written on the holding)
pub fn blocks_of(rec: &ParcelRecord, h: &mut Holding) -> Vec<SpaceBlock> {
    assign_tenant_floors(rec, &mut h.tenants);
    let cu: Vec<String> = lots::uses(rec).into_iter().filter(|u| lots::is_commercial_use(u)).collect();
    let tenant_use = |t: &Tenant| -> String { t.r#use.map_or_else(|| cu.first().cloned().unwrap_or_else(|| "office".into()), |u| u.as_str().to_string()) };
    let mut blocks = Vec::new();
    let mut next_id = 1.0;
    for stack in lots::stacks_of(rec) {
        let tenant_sf = h.tenants.iter().filter(|t| tenant_use(t) == stack.use_).fold(0.0, |a, t| a + t.sf.0);
        let mut vacant = max(0.0, lots::use_rentable_sf(rec, &stack.use_) - tenant_sf);
        if vacant <= 0.5 { continue; }
        let mut hi = stack.floor_hi;
        let u: BuiltClass = serde_json::from_value(serde_json::Value::String(stack.use_.clone())).expect("use");
        while vacant > 0.5 && hi >= stack.floor_lo {
            let full = min(((vacant + 0.5) / stack.plate_sf).floor(), hi - stack.floor_lo + 1.0);
            if full >= 1.0 && vacant + 0.5 >= stack.plate_sf {
                let take = full * stack.plate_sf;
                blocks.push(SpaceBlock { id: JsNum(next_id), r#use: u, floorLo: JsNum(hi - full + 1.0), floorHi: JsNum(hi), sf: JsNum(take),
                    kind: SpaceBlockKind::Floors, cuts: JsNum(if hi - full + 1.0 > stack.floor_lo { 1.0 } else { 0.0 }) });
                next_id += 1.0;
                vacant -= take;
                hi -= full;
                continue;
            }
            blocks.push(SpaceBlock { id: JsNum(next_id), r#use: u, floorLo: JsNum(hi), floorHi: JsNum(hi), sf: JsNum(vacant),
                kind: if remnant_sf(vacant, stack.plate_sf, &stack.use_) { SpaceBlockKind::Remnant } else { SpaceBlockKind::Partial }, cuts: JsNum(1.0) });
            next_id += 1.0;
            vacant = 0.0;
        }
    }
    h.blocks = Some(blocks.clone());
    blocks
}
/// plates.ts matchBlock: (block, sf, demiseSf)
pub fn match_block(rec: &ParcelRecord, h: &mut Holding, use_: &str, want: f64) -> Option<(SpaceBlock, f64, f64)> {
    if !(want > 0.0) { return None; }
    let stack = lots::stack_for_use(rec, use_);
    let blocks: Vec<SpaceBlock> = blocks_of(rec, h).into_iter().filter(|b| b.r#use.as_str() == use_ && b.sf.0 + 0.5 >= want).collect();
    if blocks.is_empty() { return None; }
    let multi = stack.as_ref().is_some_and(|st| want > st.plate_sf * 1.05);
    let mut fit: Vec<SpaceBlock> = if multi { blocks.into_iter().filter(|b| b.kind == SpaceBlockKind::Floors).collect() } else { blocks };
    fit.sort_by(|a, b| { let d = a.sf.0 - b.sf.0; let d = if d != 0.0 { d } else { a.floorLo.0 - b.floorLo.0 }; d.partial_cmp(&0.0).unwrap_or(std::cmp::Ordering::Equal) });
    let block = fit.into_iter().next()?;
    let sf = min(round(want), round(block.sf.0));
    let leftover = max(0.0, round(block.sf.0) - sf);
    let demise = if leftover >= 1.0 { min(sf, leftover) } else { 0.0 };
    Some((block, sf, demise))
}
/// plates.ts blockIdForSf
pub fn block_id_for_sf(rec: &ParcelRecord, h: &mut Holding, use_: &str, sf: f64) -> Option<f64> {
    let blocks: Vec<SpaceBlock> = blocks_of(rec, h).into_iter().filter(|b| b.r#use.as_str() == use_).collect();
    if blocks.is_empty() { return None; }
    if let Some(b) = blocks.iter().find(|b| (b.sf.0 - sf).abs() < 1.0) { return Some(b.id.0); }
    let mut cover: Vec<&SpaceBlock> = blocks.iter().filter(|b| b.sf.0 + 0.5 >= sf).collect();
    cover.sort_by(|a, b| (a.sf.0 - b.sf.0).partial_cmp(&0.0).unwrap_or(std::cmp::Ordering::Equal));
    Some(cover.first().copied().unwrap_or(&blocks[0]).id.0)
}
/// recombinationCost: putting a part-floor tenant's suite back into the plate
pub fn recombination_cost(rec: &ParcelRecord, t: &Tenant, cost_idx: f64) -> f64 {
    let du = lr::dominant_use(rec);
    let use_ = t.r#use.map_or(du.as_str(), |u| u.as_str());
    let Some(stack) = lots::stack_for_use(rec, use_) else { return 0.0 };
    let span = max(1.0, t.floorHi.map_or(stack.floor_lo, |v| v.0) - t.floorLo.map_or(stack.floor_lo, |v| v.0) + 1.0);
    let per = t.sf.0 / span;
    if per + 0.5 >= stack.plate_sf { return 0.0; }
    round(DEMISE_PSF * min(per, stack.plate_sf - per) * span * cost_idx)
}

// ------------------------------------------------------------------ the renewal
/// What the service a sitting tenant gets is worth to it over what a market manager gives, $/sf a year: what it costs to
/// give, which is what the firm would pay to have the same done itself. The building's service is read between
/// OPS_SERVICE's levels, by the standard each settles at and the bill each runs. What the firm is billed for it comes off:
/// the market's, or on a net lease the building's own up to the market's (`recoverable_service`).
pub fn service_worth_psf(rec: &ParcelRecord, e: &Econ, h: &Holding, use_: &str) -> f64 {
    let bill = |level: f64| holding::managed_opex_psf(use_, e, 0.0, Some(level)) * value::loc_opex_mult(rec, e, use_);
    let [lean, market, best] = super::leasingmonth::SVC_AIM;
    let svc = ord(h.svcIdx, SVC_START);
    let part = if svc < market { -clamp01((market - svc) / (market - lean)) } else { clamp01((svc - market) / (best - market)) };
    let given = bill(0.0) + (bill(if part < 0.0 { -1.0 } else { 1.0 }) - bill(0.0)) * part.abs();
    let billed = if street::lease_basis(use_) == "nnn" { bill(holding::recoverable_service(h.service.map(|v| v.0)).unwrap_or(0.0)) } else { bill(0.0) };
    given - billed
}

/// A sitting tenant's renewal as it stands: the feet its staff need, the feet it would sign for here and the feet it would look for elsewhere, whether the building
/// has no room for it, and the terms it is offered against. The letter and the read both weigh this.
pub struct RenewalCase { pub use_: String, pub need: f64, pub sf: f64, pub wants: f64, pub outgrown: bool, pub face: f64, pub post: f64, pub score: f64, pub mkt: f64, pub term_m: f64 }
pub fn renewal_case(e: &mut Econ, rec: &ParcelRecord, h: &Holding, t: &Tenant, q: f64) -> RenewalCase {
    let use_ = t.r#use.map_or_else(|| leasable_uses(rec).into_iter().next().unwrap_or_else(|| "office".into()), |u| u.as_str().to_string());
    let need = street::need_of(e, t);
    let wants = street::moving_need(e, t);
    let ready = lr::use_vacant_sf(rec, h, &use_, Some(q));
    let sf = if need > t.sf.0 {
        // into the room that is ready, and a strip left too small to let goes with it (the street's `premises`)
        let take = min(ready, need - t.sf.0);
        (t.sf.0 + if ready - take < street::min_lettable_sf(rec, &use_) { ready } else { take }).floor()
    } else if need >= t.sf.0 * 0.78 { t.sf.0 } else {
        let fw = fit_want_sf(rec, need, t.sf.0, Some(&use_));
        max(street::min_lettable_sf(rec, &use_), if fw != 0.0 && !fw.is_nan() { fw } else { t.sf.0 })
    };
    let (face, pkg) = renewal_post(e, rec, h, &use_);
    let cond_idx = h.condIdx.map(|c| c.0);
    RenewalCase {
        need, sf, wants, face, post: face * (1.0 - pkg),
        // the street's own test (streetmonth.rs firm_month)
        outgrown: street::outgrown(t, ready),
        score: rent::overall_score(rec, e, Some(&use_), cond_idx),
        mkt: rent::use_rent_psf_yr(rec, e, h.condition.as_str(), &use_, cond_idx),
        term_m: lr::firm_term_m(e, t),
        use_,
    }
}

/// The odds the tenant renews as things stand today, and why; the feet it needs where the building has no room for them
pub struct RenewalRead { pub p: f64, pub why: Vec<String>, pub outgrown: Option<f64> }
/// leasing.ts renewalIntent: the comparison the tenant will make (`streetmonth::renewal_for_player`), read in expectation
pub fn renewal_intent(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, h: &Holding, ti: usize) -> RenewalRead {
    let t = h.tenants[ti].clone();
    // it has answered: its notice, or its letter on the desk
    let said = |p: f64, why: &str| RenewalRead { p, why: vec![why.to_string()], outgrown: None };
    if let Some(why) = t.nonRenewWhy.as_deref().filter(|_| t.nonRenewM.is_some()).or(t.leavingFor.as_deref()).filter(|x| !x.is_empty()) { return said(0.0, why); }
    if s.lois.iter().any(|l| l.bbl == h.bbl && l.kind == LOIKind::Renewal && l.name == t.name && l.tenantIdx.map(|i| i.0) == Some(ti as f64)) { return said(1.0, "renewal LOI received"); }
    let case = renewal_case(&mut s.econ, rec, h, &t, s.month.0);
    let o = sm::stay_odds(s, dv, &t, rec, &case);
    let why = match o.goes {
        None => "no better option found".to_string(),
        // nobody has made them an offer yet
        Some(sm::Goes::Better(at)) => format!("better deal available at {at}"),
        Some(g) => g.line(),
    };
    // (it may be closing the office with this lease, and does not say so until its notice)
    RenewalRead { p: o.p * (1.0 - sm::closing_odds(&s.econ, &t)), why: vec![why], outgrown: if case.outgrown { Some(case.need) } else { None } }
}

//! THE CITY'S APPRAISALS, ONE A YEAR (owner, 2026-12-01: "all appraisals should recalculate in December-January, no
//! other time"; 2026-12-28: "Apprasials for the city are supposed to happen once a year, for example looking at vacant
//! land it changes every month"). Each January every property in the town is appraised, lots included, and the figure is
//! kept until the next (`GameState.cityAppr`). In between one is struck again only where the property is no longer the
//! one appraised (`key`): a building finished, torn down, converted or rebuilt, a job abandoned half built, lots joined or split, the land sold from
//! under it, its zoning changed. Rents, rates, leases, sales nearby and time passing wait for January.
//!
//! Only what is SHOWN as a property's appraisal reads these (`read`, the one way to it). What people do reads the day's
//! market as before (planning.rs market_appraisal): asks, bids, brokers' estimates, a lender's own appraisal on a new
//! loan. So nothing here moves a dollar. January's are struck with your own deeds' land, just before the month's land
//! prices are kept (month/mod.rs tickLandComps), whose reading of each lot they share. What changed is struck twice a month
//! (runner.rs keepAppraisals): before it opens, so a change you made is appraised on that day's market, and when it is done.
use crate::jsnum::round;
use crate::state::types::{AssetClass, CityAppraisal, GameState, ParcelRecord};
use crate::state::{JsMap, JsNum};
use super::{appr, flats, land, lanes, lots, planning, value};

/// What the property is, as a number: anything here different and last January's figure is of another property.
/// Whole months and prices are left out, so time and the market never change it.
fn key(s: &GameState, raw: &ParcelRecord, lot_area: f64, frame: bool) -> f64 {
    let bbl = raw.bbl.as_str();
    let mut h: u32 = 2166136261;
    let mut put = |x: f64| for b in x.to_bits().to_le_bytes() { h ^= b as u32; h = h.wrapping_mul(16777619); };
    let (class, area, floors, year, mix) = match s.built.get(bbl) {
        Some(b) => (b.class.as_str(), b.bldgArea.0, b.floors.0, b.yearBuilt.0, b.mix.as_ref()),
        None => (raw.class.as_str(), raw.bldgArea.0, raw.floors.0, raw.yearBuilt.0, raw.mix.as_ref()),
    };
    put(class.bytes().fold(0.0, |a, b| a * 256.0 + b as f64));
    for x in [area, floors, year, lot_area, raw.farMaxComm.0, raw.farMaxRes.0] { put(x); }
    // (a lot's old mix is nobody's: only a building has one)
    for (u, share) in mix.filter(|_| area > 0.0).iter().flat_map(|m| m.0.iter()) { put(u.bytes().fold(0.0, |a, b| a * 256.0 + b as f64)); put(share.0); }
    put(s.renewedOf.as_ref().and_then(|m| m.get(bbl)).map_or(0.0, |y| y.0));
    // a landmark can be built no larger than it stands: that is its zoning
    put(if s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) { 1.0 } else { 0.0 });
    // the land under it sold, the player's own or the street's
    let sold = match s.holdings.get(bbl) { Some(h) => h.groundRentOut.is_some(), None => s.econ.landLeases.as_ref().is_some_and(|l| l.get(bbl).is_some()) };
    put(if sold { 1.0 } else { 0.0 });
    // a frame left standing by a builder who failed is worth finishing (orphans.rs with_frame): not the bare lot it was
    put(if frame { 1.0 } else { 0.0 });
    h as f64
}

/// The property appraised today. `books`: at the year's own figure where it is the player's and has one.
fn strike(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, key: f64, books: bool) -> CityAppraisal {
    let bbl = rec.bbl.as_str();
    let land = rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0);
    // the player's own deed is on its books at January's figure already (apprmonth.rs annual_appraisals): that one, so a
    // building sold in June is appraised at what it was in May
    let own = s.holdings.get(bbl).filter(|h| books && !at_cost(h) && h.yrApprY.is_some_and(|y| y.0 == (s.month.0 / 12.0).floor()) && h.yrApprM.is_none() && h.groundLeased != Some(true)).and_then(|h| h.yrApprV);
    // (the pages put the appraiser's margin on a deed that is not yours: taken off here, the books' figure is what they show)
    let off = if own.is_some() { margin(bbl) } else { 1.0 };
    let v = own.map_or_else(|| round(planning::street_appraisal(s, lp, rec, bbl, if land { None } else { Some(flats::grade_of(s, rec)) })), |v| round(v.0 / off));
    let psf = if rec.lotArea.0 > 0.0 { lp.psf(rec) / off } else { 0.0 };
    // what the lot is priced on, for the price of land by class (Markets)
    let scheme = if land && rec.lotArea.0 > 0.0 { lp.market().and_then(|m| land::residual_scheme(rec, &s.econ, m).ok().flatten()) } else { None };
    CityAppraisal {
        v: JsNum(if v.is_finite() { v } else { 0.0 }), land: JsNum(if psf.is_finite() { appr::js_num(&crate::fmt::to_precision(psf, 6)) } else { 0.0 }), m: s.month, k: JsNum(key),
        r#use: scheme.as_ref().map(|x| land::class_of(x.use_).to_string()), usable: scheme.as_ref().map(|x| JsNum(appr::js_num(&crate::fmt::to_precision(x.usable, 4)))),
    }
}

/// The appraiser's fixed margin on a property (screens.rs appraise): what the middle of its range is of the figure kept.
fn margin(bbl: &str) -> f64 { super::screens::appraise(bbl, 1.0).1 }
/// A foot of the property's land as the pages show it: with the margin its value is shown with, and as the books have it
/// once a deed of yours has been through a January.
pub fn land_shown(s: &GameState, kept: &CityAppraisal, bbl: &str) -> f64 {
    kept.land.0 * if s.holdings.get(bbl).is_none_or(at_cost) { margin(bbl) } else { 1.0 }
}

/// Keep what is appraised: `all` of it each January (and in a save from before these were kept), else only what is no
/// longer the property appraised.
pub fn keep(s: &mut GameState, p: &JsMap<ParcelRecord>, all: bool) {
    // (a December's save from before these were kept: the month that opens appraises it all)
    if !all && s.cityAppr.is_none() && s.month.0 % 12.0 == 11.0 { return; }
    let struck: Vec<(String, CityAppraisal)> = {
        let st: &GameState = s;
        let was = st.cityAppr.as_ref().filter(|_| !all);
        let frames: crate::fxhash::FxMap<&str, ()> = st.cityJobs.iter().flatten().filter(|j| j.orphaned == Some(true)).map(|j| (j.bbl.as_str(), ())).collect();
        let joined = lots::joined_lots(st);
        let want: Vec<(usize, f64)> = p.0.iter().enumerate().filter_map(|(i, (bbl, raw))| {
            let k = key(st, raw, area(st, p, raw, joined.get(bbl.as_str()).map(|v| &v[..])), frames.contains_key(bbl.as_str()));
            (!was.and_then(|w| w.get(bbl)).is_some_and(|a| a.k.0 == k)).then_some((i, k))
        }).collect();
        if want.is_empty() { return; }
        let snap = lots::TownSnap::new(st, p);
        let m = land::market_kept(&st.econ);
        let lp = value::LandPx::new(&st.econ, m.as_deref());
        lanes::read(st, &lp, &|b: &str| lots::resolve_rec_shared(p, st, &snap, b).map(|r| (*r).clone()), want.len(), 16, |lp, rec, i| {
            let (at, k) = want[i];
            Some((p.0[at].0.clone(), strike(st, lp, &rec(&p.0[at].0)?, k, was.is_none())))
        }).into_iter().flatten().collect()
    };
    match s.cityAppr.as_mut().filter(|_| struck.len() < p.len()) {
        Some(all) => for (bbl, a) in struck { all.set(&bbl, a); },
        None => s.cityAppr = Some(JsMap::of(struck)),
    }
}
/// The ground a lot is appraised with: its own and that of the lots joined to it (lots.rs resolve_only_on), nothing once
/// it is itself joined to another.
fn area(s: &GameState, p: &JsMap<ParcelRecord>, raw: &ParcelRecord, joined: Option<&[&str]>) -> f64 {
    if s.merged.as_ref().and_then(|m| m.get(&raw.bbl)).is_some_and(|to| !to.is_empty()) { return 0.0; }
    joined.into_iter().flatten().filter_map(|b| p.get(b)).fold(raw.lotArea.0, |a, r| a + r.lotArea.0)
}

/// A property's appraisal, as every page shows it (`v` before the margin the page puts on a deed that is not yours, shared.tsx appraisal).
pub struct Shown { pub v: f64, pub land: f64, pub m: f64, /** the month its land was appraised */ pub land_m: f64, /** at what you paid: your own deed until its first January */ pub cost: bool, pub scheme: Option<(String, f64)> }

/// THE ONE WAY TO A PROPERTY'S APPRAISAL: the figure kept, or for one that changed since the month opened, today's (which is
/// what the month will keep as it opens). Your own deed is what your books carry it at (credit.rs owned_holding_value).
pub fn read(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord) -> Shown {
    let bbl = rec.bbl.as_str();
    let kept = of(s, p, rec);
    let land = land_shown(s, &kept, bbl);
    let scheme = kept.r#use.clone().zip(kept.usable.map(|u| u.0));
    let Some(h) = s.holdings.get(bbl).cloned() else { return Shown { v: kept.v.0, land, m: kept.m.0, land_m: kept.m.0, cost: false, scheme } };
    let v = super::credit::owned_holding_value_from_rec(s, &mut super::streetmonth::DeskViews::new(p), rec, &h);
    let cost = at_cost(&h);
    let m = if cost { h.boughtM.0 } else { h.yrApprM.map_or_else(|| h.yrApprY.map_or(s.month.0, |y| y.0 * 12.0), |m| m.0) };
    Shown { v, land, m, land_m: kept.m.0, cost, scheme }
}
/// A deed on the books at what was paid for it, which no January has appraised: until then, a partner coming in or going
/// keeps the price as the year's value (credit.rs hold_mark).
fn at_cost(h: &crate::state::types::Holding) -> bool {
    super::credit::cost_paid(h) > 0.0 && h.yrApprY.is_none_or(|y| h.yrApprM.is_none() && y.0 * 12.0 <= h.boughtM.0)
}
/// The town's own figure for the property, whoever holds it.
pub fn of(s: &GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord) -> CityAppraisal {
    let k = p.get(&rec.bbl).map_or(f64::NAN, |raw| key(s, raw, rec.lotArea.0, super::orphans::stalled_on(s, &rec.bbl).is_some()));
    let was = s.cityAppr.as_ref().and_then(|m| m.get(&rec.bbl));
    if let Some(a) = was.filter(|a| a.k.0 == k) { return a.clone(); }
    let m = land::market_kept(&s.econ);
    strike(s, &value::LandPx::new(&s.econ, m.as_deref()), rec, k, s.cityAppr.is_none())
}

//! PLANNING (zoning.ts `tickPlanning`, RUST_PORT_PLAN.md phase 3 item 5).
//!
//! The landmarks commission: votes due this month (a designated building's
//! hardship application, a firm contesting on the hardship test it reads the
//! same way, the designation), then the commission's schedule (one building
//! calendared on a hashed phase, the oldest and most cared-about first).
//! There is no zoning: nothing limits a building's size but its cost, so no
//! board sits on one (`close_hearings` ends what an older save still had filed).
use crate::fmt::number_to_string as ns;
use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::lots::{self, TownSnap};
use super::tables as T;
use super::value::LandPx;

const LANDMARK_RATE: f64 = 0.006;
const HEARING_M: f64 = 6.0;
const HARDSHIP_RETURN: f64 = 0.06;

fn news(s: &mut GameState, kind: &str, text: String) {
    let q = s.month;
    s.news.insert(0, NewsItem { q, kind: NewsItemKind::from_js(kind).unwrap(), text, bbl: None, why: None, lease: None });
}
fn money(x: f64) -> String { super::demand::money(x) }

/// zoning.ts hearingCounsel.
pub fn hearing_counsel(s: &GameState, land: f64) -> f64 { max(120_000.0, land * 0.035) * s.econ.costIdx.0 }

/// zoning.ts landmarkHardship: (noi, needed, hardship, counsel).
fn hardship(s: &GameState, lp: &LandPx, rec: &ParcelRecord, bbl: &str) -> (f64, f64, bool, f64) {
    let (noi, _, needed, hard, counsel) = hardship_read(s, lp, rec, bbl);
    (noi, needed, hard, counsel)
}
/// landmarkHardship whole: (noi, assessed, needed, hardship, counsel).
fn hardship_read(s: &GameState, lp: &LandPx, rec: &ParcelRecord, bbl: &str) -> (f64, f64, f64, bool, f64) {
    let h = s.holdings.get(bbl);
    let noi = match h {
        Some(h) => super::holding::holding_noi_yr(rec, &s.econ, &super::holding::HoldView::of(h), s.month.0),
        None => super::value::noi_yr(rec, &s.econ, super::holding::initial_condition(rec), false, None),
    };
    let assessed = match h {
        Some(h) => h.assessed.map_or(h.costBasis.0, |v| v.0),
        None => super::mark::assessed_value(s, lp, rec, super::holding::initial_condition(rec)),
    } * T::ASSESS_RATIO;
    let needed = assessed * HARDSHIP_RETURN;
    (noi, assessed, needed, noi < needed, round(hearing_counsel(s, lp.value(rec))))
}
fn is_built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan() }
fn demand_linear(d: f64) -> f64 { 100.0 * super::rent::demand_idx(d) }

/// AN OLDER SAVE'S ZONING HEARINGS END, the first month it is played. There is no limit left to ask out of, and the rule went
/// away, not the case: the fee comes back.
fn close_hearings(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if s.varianceApps.is_none() && s.varianceApp.is_none() { return; }
    let apps: Vec<VarianceApplication> = s.varianceApps.take().into_iter().flat_map(|a| a.0.into_iter().map(|(_, a)| a)).chain(s.varianceApp.take()).collect();
    for a in apps {
        s.cash = JsNum(s.cash.0 + a.cost.0);
        super::fund::log_books_deed(s, "dev", -a.cost.0, &a.bbl, false);
        let at = p.get(&a.bbl).map_or(a.bbl.clone(), |r| r.address.clone());
        news(s, "info", format!("The city dropped its limit on floor area, so your hearing for {at} is off and your {} fee has been refunded.", money(a.cost.0)));
    }
}

/// zoning.ts tickPlanning (bbls: the parcel table's keys).
pub fn tick_planning(s: &mut GameState) {
    lots::with_parcels(|p| { close_hearings(s, p); tick_landmarks(s, p); });
}

fn tick_landmarks(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let month = s.month.0;
    let m = super::land::market_of(&s.econ);
    let entries: Vec<(String, GameStateLandmarkCalendarEntry)> = s.landmarkCalendar.as_ref().map_or(vec![], |c| c.0.iter().map(|(k, v)| (k.clone(), v.clone())).collect());
    for (bbl, cal) in entries {
        if month < cal.voteM.0 { continue; }
        s.landmarkCalendar.as_mut().unwrap().remove(&bbl);
        let (rec, hq) = {
            let st: &GameState = s;
            let mut snap = TownSnap::new(st, p);
            let lp = LandPx::new(&st.econ, m.as_ref());
            let rec = lots::resolve_rec(p, st, &mut snap, &bbl);
            match rec {
                Some(r) if is_built(&r) && !st.merged.as_ref().is_some_and(|x| x.get(&bbl).is_some()) => { let hq = hardship(st, &lp, &r, &bbl); (r, hq) }
                _ => continue,
            }
        };
        let (noi, needed, hard, counsel) = hq;
        let mine = s.holdings.get(&bbl).is_some();
        if cal.designated == Some(true) {
            if hard {
                if let Some(lm) = s.landmarks.as_mut() { lm.remove(&bbl); }
                if let Some(h) = s.holdings.get_mut(&bbl) { h.landmarked = None; }
            }
            let text = if hard {
                format!("Hardship relief granted at {}: NOI is {} a year, under the {} needed for a reasonable return on its assessment. The designation is lifted. It may be altered or demolished.", rec.address, money(noi), money(needed))
            } else {
                format!("Hardship relief refused at {}: NOI is {} a year, over the {} needed for a reasonable return. It stays a landmark.", rec.address, money(noi), money(needed))
            };
            news(s, if hard { "event" } else { "warn" }, text);
            continue;
        }
        let mut contest = cal.contest.is_some();
        if !contest && !mine && hard {
            if let Some(i) = crate::state::firm_of(&s.rivals, &bbl) {
                if s.rivals[i].cash.0 >= counsel { s.rivals[i].cash.0 -= counsel; contest = true; }
            }
        }
        if contest && hard {
            news(s, if mine { "event" } else { "info" }, format!("The commission has declined to landmark {}{}: the owner showed hardship, with NOI of {} a year, under the {} needed for a reasonable return on its assessment. It may be altered or demolished.",
                rec.address, if mine { " (yours)" } else { "" }, money(noi), money(needed)));
            continue;
        }
        s.landmarks.get_or_insert_with(JsMap::new).set(&bbl, JsNum(month));
        if mine { s.holdings.get_mut(&bbl).unwrap().landmarked = Some(true); }
        news(s, if mine { "warn" } else { "info" }, format!("{} has been landmarked{}. {}No demolition or enlargement allowed. Leases slightly above market from now on.", rec.address, if mine { " (one of yours)" } else { "" },
            if contest { format!("The owner's hardship case failed: NOI is {} a year, over the {} needed for a reasonable return. ", money(noi), money(needed)) } else { String::new() }));
    }
    let x = month * LANDMARK_RATE + super::demand::hash01(&format!("{}:landmark", ns(s.seed.0)));
    if (x + LANDMARK_RATE).floor() == x.floor() { return; }
    let st: &GameState = s;
    let mut snap = TownSnap::new(st, p);
    let mut cands: Vec<(String, f64, f64)> = Vec::new();
    for (b, _) in p.0.iter() {
        if st.landmarks.as_ref().is_some_and(|l| l.get(b).is_some()) || st.landmarkCalendar.as_ref().is_some_and(|c| c.get(b).is_some()) || st.developments.get(b).is_some() { continue; }
        let Some(rec) = lots::resolve_rec(p, st, &mut snap, b) else { continue };
        if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 && rec.yearBuilt.0 > 0.0 && rec.yearBuilt.0 < 1940.0 && demand_linear(rec.demandScore.0) > 45.0 {
            cands.push((b.clone(), rec.yearBuilt.0, demand_linear(rec.demandScore.0)));
        }
    }
    if cands.is_empty() { return; }
    // `a.yearBuilt - b.yearBuilt || dl(b) - dl(a) || a.localeCompare(b)` (the table's keys are digits: byte order is the locale's)
    cands.sort_by(|a, b| {
        let d1 = a.1 - b.1;
        let d = if d1 != 0.0 && !d1.is_nan() { d1 } else { let d2 = b.2 - a.2; if d2 != 0.0 && !d2.is_nan() { d2 } else { return a.0.cmp(&b.0) } };
        if d < 0.0 { std::cmp::Ordering::Less } else { std::cmp::Ordering::Greater }
    });
    let bbl = cands[0].0.clone();
    let rec = lots::resolve_rec(p, st, &mut snap, &bbl).unwrap();
    let lp = LandPx::new(&st.econ, m.as_ref());
    let mine = st.holdings.get(&bbl).is_some();
    let hq = hardship(st, &lp, &rec, &bbl);
    s.landmarkCalendar.get_or_insert_with(JsMap::new).set(&bbl, GameStateLandmarkCalendarEntry { calM: JsNum(month), voteM: JsNum(month + HEARING_M), contest: None, designated: None });
    let tail = if mine { format!("You may contest it on hardship (legal cost {}). You win if NOI is under {} a year at the vote. Today it is {}.", money(hq.3), money(hq.1), money(hq.0)) } else { String::new() };
    news(s, if mine { "warn" } else { "info" }, format!("The landmarks commission will vote on designating {}{} in {}. No demolition until then. {tail}", rec.address, if mine { " (one of yours)" } else { "" },
        super::econ::month_label(month + HEARING_M)));
}


/// value.ts rawMarketAppraisal on a deed that is not the player's, times the appraisers' market check
/// (marketAppraisal); the player's deed is its year's appraisal (ownedHoldingValueFromRec). `grade` None is
/// TS's undefined: the disclosed condition, else the deed's opening grade, its index the street's.
pub(crate) fn market_appraisal(s: &mut GameState, p: &JsMap<ParcelRecord>, lp_rec: &ParcelRecord, bbl: &str, grade: Option<&'static str>) -> f64 {
    if let Some(h) = s.holdings.get(bbl).cloned() {
        let mut dv = super::streetmonth::DeskViews::new(p);
        return super::credit::owned_holding_value_from_rec(s, &mut dv, lp_rec, &h);
    }
    let m = super::land::market_kept(&s.econ);
    street_appraisal(s, &LandPx::new(&s.econ, m.as_deref()), lp_rec, bbl, grade)
}
/// market_appraisal of a deed that is not the player's, on a land price already made of the state's econ.
pub(crate) fn street_appraisal(st: &GameState, lp: &LandPx, rec: &ParcelRecord, bbl: &str, grade: Option<&'static str>) -> f64 {
    let d = if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 { super::holding::disclosure_for(st, bbl) } else { None };
    let cond = d.as_ref().and_then(|d| d.cond).or(grade).unwrap_or_else(|| super::holding::initial_condition(rec));
    let idx = d.as_ref().and_then(|d| d.cond_idx).unwrap_or_else(|| super::holding::cond_idx_for_grade(st, rec, d.as_ref().and_then(|d| d.cond).or(grade)));
    let raw = match &d {
        None => super::orphans::with_frame(st, lp, rec, super::value::asset_value(lp, rec, &st.econ, cond, Some(idx))),
        Some(d) => {
            let mut v = super::holding::as_if_owned(st, bbl, 0.0, d, rec);
            v.cost_basis = 0.0;
            v.assessed = Some(super::value::freehold_value(lp, rec, &st.econ, cond, Some(idx)));
            super::appraise::holding_value(lp, rec, &st.econ, &v, Some(st.month.0))
        }
    };
    raw * super::mark::market_adj(st, rec)
}

/// zoning.ts landmarkHardship for the player's contest: (noi, needed, hardship, counsel), or None where there is no
/// building to designate.
pub(crate) fn landmark_hardship(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Option<(f64, f64, bool, f64)> {
    let mut snap = TownSnap::new(s, p);
    let rec = lots::resolve_rec(p, s, &mut snap, bbl)?;
    if rec.class == AssetClass::Land || rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { return None; }
    let m = super::land::market_of(&s.econ);
    let lp = LandPx::new(&s.econ, m.as_ref());
    Some(hardship(s, &lp, &rec, bbl))
}
/// zoning.ts landmarkHardship whole: (noi, assessed, needed, hardship, counsel).
pub(crate) fn landmark_hardship_read(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Option<(f64, f64, f64, bool, f64)> {
    let mut snap = TownSnap::new(s, p);
    let rec = lots::resolve_rec(p, s, &mut snap, bbl)?;
    if rec.class == AssetClass::Land || rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { return None; }
    let m = super::land::market_of(&s.econ);
    let lp = LandPx::new(&s.econ, m.as_ref());
    Some(hardship_read(s, &lp, &rec, bbl))
}
/// zoning.ts HEARING_M, for the contest of a designated building (its hearing calendared on the day).
pub(crate) const LANDMARK_HEARING_M: f64 = HEARING_M;

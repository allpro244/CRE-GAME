//! PLANNING (zoning.ts `tickPlanning`, RUST_PORT_PLAN.md phase 3 item 5).
//!
//! The landmarks commission: votes due this month (a designated building's
//! hardship application, a firm contesting on the hardship test it reads the
//! same way, the designation), then the commission's schedule (one building
//! calendared on a hashed phase, the oldest and most cared-about first).
//! `tickZoning` is empty (no rezoning on the island). First, the board of
//! standards and appeals (`decideVariance`): each hearing due, decided on its
//! findings on the record as heard (need, character, prior relief, minimum
//! relief: `quoteCore`, `useCore`, `findingsOf`), no draw.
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
    // a building of the street's: its income and its assessment both at the condition on record, as the roll is struck
    let q = super::mark::recorded_cond_idx(s, rec);
    let noi = match h {
        Some(h) => super::holding::holding_noi_yr(rec, &s.econ, &super::holding::HoldView::of(h), s.month.0),
        None => super::value::noi_yr(rec, &s.econ, super::holding::cond_grade(q), false, Some(q)),
    };
    let assessed = match h {
        Some(h) => h.assessed.map_or(h.costBasis.0, |v| v.0),
        None => super::mark::value_at_cond(s, lp, rec, q),
    } * T::ASSESS_RATIO;
    let needed = assessed * HARDSHIP_RETURN;
    (noi, assessed, needed, noi < needed, round(hearing_counsel(s, lp.value(rec))))
}
fn is_built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan() }
fn demand_linear(d: f64) -> f64 { 100.0 * super::rent::demand_idx(d) }

/// zoning.ts tickPlanning (bbls: the parcel table's keys).
pub fn tick_planning(s: &mut GameState) {
    lots::with_parcels(|p| { decide_variance(s, p); tick_landmarks(s, p); });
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
                format!("Hardship relief granted at {}: it earns {} a year, under the {} a reasonable return on its assessment needs. The designation is lifted; it may be altered or taken down.", rec.address, money(noi), money(needed))
            } else {
                format!("Hardship relief refused at {}: it earns {} a year, over the {} a reasonable return needs. It stays a landmark.", rec.address, money(noi), money(needed))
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
            news(s, if mine { "event" } else { "info" }, format!("The commission has declined to landmark {}{}: on the owner's hardship case it earns {} a year, under the {} a reasonable return on its assessment needs. It may be altered or taken down.",
                rec.address, if mine { " — yours" } else { "" }, money(noi), money(needed)));
            continue;
        }
        s.landmarks.get_or_insert_with(JsMap::new).set(&bbl, JsNum(month));
        if mine { s.holdings.get_mut(&bbl).unwrap().landmarked = Some(true); }
        news(s, if mine { "warn" } else { "info" }, format!("{} has been landmarked{}. {}No demolition or enlargement allowed. Leases slightly above market from now on.", rec.address, if mine { " — one of yours" } else { "" },
            if contest { format!("The owner's hardship case failed: it earns {} a year, over the {} a reasonable return needs. ", money(noi), money(needed)) } else { String::new() }));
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
    let tail = if mine { format!("You may contest it on hardship (counsel {}): it wins if the building earns under {} a year when the commission sits — today it earns {}.", money(hq.3), money(hq.1), money(hq.0)) } else { String::new() };
    news(s, if mine { "warn" } else { "info" }, format!("The landmarks commission has calendared {}{}. It votes {}; nothing comes down until then. {tail}", rec.address, if mine { " — one of yours" } else { "" },
        super::econ::month_label(month + HEARING_M)));
}

fn fx(x: f64, d: u32) -> String { crate::fmt::to_fixed(x, d) }

/// value.ts rawMarketAppraisal on a deed that is not the player's, times the appraisers' market check
/// (marketAppraisal); the player's deed is its year's appraisal (ownedHoldingValueFromRec). `grade` None is
/// TS's undefined: the disclosed condition, else the deed's opening grade, its index the street's.
pub(crate) fn market_appraisal(s: &mut GameState, p: &JsMap<ParcelRecord>, lp_rec: &ParcelRecord, bbl: &str, grade: Option<&'static str>) -> f64 {
    if let Some(h) = s.holdings.get(bbl).cloned() {
        let mut dv = super::streetmonth::DeskViews::new(p);
        return super::credit::owned_holding_value_from_rec(s, &mut dv, lp_rec, &h);
    }
    let m = super::land::market_of(&s.econ);
    street_appraisal(s, &LandPx::new(&s.econ, m.as_ref()), lp_rec, bbl, grade)
}
/// market_appraisal of a deed that is not the player's, on a land price already made of the state's econ.
pub(crate) fn street_appraisal(st: &GameState, lp: &LandPx, rec: &ParcelRecord, bbl: &str, grade: Option<&'static str>) -> f64 {
    let d = if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 { super::holding::disclosure_for(st, bbl) } else { None };
    let cond = d.as_ref().and_then(|d| d.cond).or(grade).unwrap_or_else(|| super::holding::initial_condition(rec));
    let idx = d.as_ref().and_then(|d| d.cond_idx).unwrap_or_else(|| super::holding::cond_idx_for_grade(st, rec, d.as_ref().and_then(|d| d.cond).or(grade)));
    let raw = match &d {
        None => super::value::asset_value(lp, rec, &st.econ, cond, Some(idx)),
        Some(d) => {
            let mut v = super::holding::as_if_owned(st, bbl, 0.0, d, rec);
            v.cost_basis = 0.0;
            v.assessed = Some(super::value::asset_value(lp, rec, &st.econ, cond, Some(idx)));
            super::appraise::holding_value(lp, rec, &st.econ, &v, Some(st.month.0))
        }
    };
    raw * super::mark::market_adj(st, rec)
}

pub(crate) struct Quote { pub rec: ParcelRecord, pub cost: f64, pub months: f64, pub grant: f64, pub env: f64, pub target: f64, pub current: f64, pub min: f64, pub max: f64 }
/// quoteCore.
pub(crate) fn quote_core(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, target_far: Option<f64>) -> Option<Quote> {
    let mut snap = TownSnap::new(s, p);
    let rec = lots::resolve_rec(p, s, &mut snap, bbl)?;
    if rec.lotArea.0 == 0.0 || rec.lotArea.0.is_nan() { return None; }
    if s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) { return None; }
    let env = max(rec.farMaxComm.0, rec.farMaxRes.0);
    let current = max(env, 2.0);
    let (lo, hi) = (current * 1.10, current * 3.0);
    if hi <= current + 0.05 { return None; }
    let t = match target_far { Some(t) if t.is_finite() => t, _ => current * 1.34 };
    let target = max(lo, crate::jsnum::min(hi, t));
    // the price: counsel on the land, scaled by the ask and by relief already won
    let m = super::land::market_of(&s.econ);
    let land = LandPx::new(&s.econ, m.as_ref()).value(&rec);
    let scale = ((target / current - 1.0) / 0.34).sqrt();
    let already = s.variance.as_ref().and_then(|v| v.get(bbl)).map_or(0.0, |v| v.0);
    let prior = if already > 0.0 { 1.35 + 0.12 * already } else { 1.0 };
    let cost = round(hearing_counsel(s, land) * scale * prior);
    let months = round(9.0 + 6.0 * scale + if already > 0.0 { 3.0 } else { 0.0 });
    Some(Quote { cost, months, grant: crate::jsnum::fixed(target - env, 2), env, target: crate::jsnum::fixed(target, 2), current, min: lo, max: hi, rec })
}
fn envelope_realisation(r: &ParcelRecord, e: &Econ) -> f64 {
    match super::land::rec_of(r, e) { Some(x) => crate::land::value::envelope_realisation(&x), None => panic!("planning: envelopeRealisation on a lot the land kernel will not take") }
}
/// landRead(...).builder and the scheme's usable FAR: the residual's best scheme at today's rents.
fn builder_read(rec: &ParcelRecord, e: &Econ) -> (f64, Option<f64>) {
    let m = super::land::market_of(e).unwrap_or_else(|| panic!("planning: the land market cannot be read here"));
    match super::land::residual_scheme(rec, e, &m) {
        Ok(Some(x)) => (x.psf, Some(x.usable)),
        Ok(None) => (0.0, None),
        Err(()) => panic!("planning: a residual on a lot the land kernel will not take"),
    }
}
/// useCore: the residual now and at the envelope asked for, the standing building per foot of lot, at the rents
/// times `rent_mult` (1: today's, landRead/landReadAsIf), the standing read given or appraised.
pub(crate) struct Use { pub built_far: f64, pub usable_now: f64, pub usable_at: f64, pub now: f64, pub at: f64, pub standing: f64, pub dirt: bool, pub adds: bool,
    pub scheme_usable: Option<f64>, pub scheme_use: Option<&'static str> }
fn residual_at(rec: &ParcelRecord, e: &Econ, f: f64) -> Option<crate::land::ResidualScheme> {
    let m = super::land::market_of(e).unwrap_or_else(|| panic!("planning: the land market cannot be read here"));
    match super::land::residual_scheme_at(rec, e, &m, f) { Ok(x) => x, Err(()) => panic!("planning: a residual on a lot the land kernel will not take") }
}
fn use_core(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, q: &Quote) -> Use { use_core_at(s, p, bbl, q, 1.0, None) }
pub(crate) fn use_core_at(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, q: &Quote, rent_mult: f64, standing: Option<f64>) -> Use {
    let rec = &q.rec;
    let mut rec_at = rec.clone();
    rec_at.farMaxComm = JsNum(crate::jsnum::fixed(rec.farMaxComm.0 + q.grant, 2));
    rec_at.farMaxRes = JsNum(crate::jsnum::fixed(rec.farMaxRes.0 + q.grant, 2));
    let usable = |r: &ParcelRecord| envelope_realisation(r, &s.econ) * max(r.farMaxComm.0, r.farMaxRes.0);
    let (usable_now, usable_at) = (usable(rec), usable(&rec_at));
    let dirt = rec.class == AssetClass::Land || rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan();
    let (now, at, scheme_usable, scheme_use) = if rent_mult == 1.0 {
        let (now, _) = builder_read(rec, &s.econ);
        let x = { let m = super::land::market_of(&s.econ).unwrap_or_else(|| panic!("planning: the land market cannot be read here"));
            match super::land::residual_scheme(&rec_at, &s.econ, &m) { Ok(x) => x, Err(()) => panic!("planning: a residual on a lot the land kernel will not take") } };
        (now, x.as_ref().map_or(0.0, |x| x.psf), x.as_ref().map(|x| x.usable), x.as_ref().map(|x| super::land::class_of(x.use_)))
    } else {
        let now = residual_at(rec, &s.econ, rent_mult).map_or(0.0, |x| x.psf);
        let x = residual_at(&rec_at, &s.econ, rent_mult);
        (now, x.as_ref().map_or(0.0, |x| x.psf), x.as_ref().map(|x| x.usable), x.as_ref().map(|x| super::land::class_of(x.use_)))
    };
    let standing = if dirt { 0.0 } else {
        let st = match standing { Some(v) => v, None => {
            let grade = s.holdings.get(bbl).map(|h| h.condition.as_str()).unwrap_or_else(|| super::holding::initial_condition(rec));
            market_appraisal(s, p, rec, bbl, Some(grade)) / max(1.0, rec.lotArea.0)
        } };
        st * rent_mult
    };
    Use { built_far: if rec.lotArea.0 > 0.0 { rec.bldgArea.0 / rec.lotArea.0 } else { 0.0 }, usable_now, usable_at, now, at, standing, dirt,
        adds: at > max(now, standing), scheme_usable, scheme_use }
}
pub(crate) struct Findings { pub need: bool, pub grant_to: f64, pub grant: f64, pub area_far: f64, pub area_built: f64, pub area_zoned: f64,
    pub character: bool, pub prior: bool, pub why: &'static str }
fn findings_of(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, q: &Quote, u: &Use) -> Findings { findings_in(s, p, bbl, q, u, None) }
/// findingsOf, the area's densities given (built, zoned) or read from the lots around.
pub(crate) fn findings_in(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, q: &Quote, u: &Use, area: Option<(f64, f64)>) -> Findings {
    let rec = &q.rec;
    let (current, env) = (q.current, q.env);
    let grant_to = crate::jsnum::fixed(crate::jsnum::min(q.target, max(env, u.scheme_usable.unwrap_or(env))), 2);
    let (mut built, mut zoned) = area.unwrap_or((0.0, 0.0));
    if area.is_none() { for (b, w) in lots::nearby_lots(p, &rec.block) {
        if b == bbl { continue; }
        let Some(r) = lots::resolve_rec_only(p, s, &b) else { continue };
        if !(r.lotArea.0 > 0.0) { continue; }
        if r.class != AssetClass::Land && r.bldgArea.0 > 0.0 { built = max(built, (r.bldgArea.0 / r.lotArea.0) * w); }
        if s.landmarks.as_ref().is_none_or(|l| l.get(&b).is_none()) {
            let own = s.variance.as_ref().and_then(|v| v.get(&b)).map_or(0.0, |v| v.0);
            zoned = max(zoned, max(max(r.farMaxComm.0, r.farMaxRes.0), 0.0) * w - own * w);
        }
    } }
    let area_far = max(built, zoned);
    let character = grant_to <= area_far;
    let prior = s.variance.as_ref().and_then(|v| v.get(bbl)).map_or(0.0, |v| v.0) > 0.0 && u.built_far < current * envelope_realisation(rec, &s.econ);
    let grant = crate::jsnum::fixed(max(0.0, grant_to - env), 2);
    let why = if !u.adds { "need" } else if prior { "prior" } else if !(grant > 0.0) { "nil" } else if !character { "neighbourhood" } else { "granted" };
    Findings { need: u.adds, character, prior, grant_to, grant: if why == "granted" { grant } else { 0.0 }, area_far: crate::jsnum::fixed(area_far, 2), area_built: crate::jsnum::fixed(built, 2), area_zoned: crate::jsnum::fixed(zoned, 2), why }
}
/// findingsLine, less its "refused: ".
pub(crate) fn findings_line(f: &Findings) -> String {
    let line = match f.why {
        "granted" => format!("granted +{} FAR (to {}: what the best scheme builds)", fx(f.grant, 1), fx(f.grant_to, 1)),
        "need" => "refused: no hardship — the site earns as much at the envelope it has".into(),
        "neighbourhood" => format!("refused: out of character — {} FAR against {}", fx(f.grant_to, 1),
            if f.area_far > 0.0 { format!("the area's densest {} ({})", fx(f.area_far, 1), if f.area_built >= f.area_zoned { "built" } else { "zoned" }) } else { "an area with nothing built or zoned".into() }),
        "prior" => "refused: relief already won here stands unbuilt".into(),
        _ => "refused: the best scheme needs no more than the envelope has".into(),
    };
    line.strip_prefix("refused: ").map(|x| x.to_string()).unwrap_or(line)
}

/// zoning.ts decideVariance.
fn decide_variance(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let apps: JsMap<VarianceApplication> = match (&s.varianceApps, &s.varianceApp) {
        (Some(a), _) => a.clone(),
        (None, Some(a)) => { let mut m = JsMap::new(); m.set(&a.bbl, a.clone()); m }
        _ => JsMap::new(),
    };
    if apps.is_empty() { return; }
    s.varianceApps = Some(apps.clone());
    s.varianceApp = None;
    let month = s.month.0;
    let mut due: Vec<VarianceApplication> = apps.0.iter().map(|(_, a)| a.clone()).filter(|a| month >= a.decideM.0).collect();
    // `a.decideM - b.decideM || a.bbl.localeCompare(b.bbl)` (digit keys: byte order)
    due.sort_by(|a, b| { let d = a.decideM.0 - b.decideM.0; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { a.bbl.cmp(&b.bbl) } });
    for app in due {
        let bbl = app.bbl.clone();
        let rec = { let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &bbl) };
        s.varianceApps.as_mut().unwrap().remove(&bbl);
        if s.holdings.get(&bbl).is_none() { continue; }
        let target = app.targetFar.map(|v| v.0).or_else(|| rec.as_ref().map(|r| max(max(r.farMaxComm.0, r.farMaxRes.0), 2.0) + app.grant.0));
        let f = match quote_core(s, p, &bbl, target) {
            None => None,
            Some(q) => { let u = use_core(s, p, &bbl, &q); Some(findings_of(s, p, &bbl, &q, &u)) }
        };
        let granted = f.as_ref().is_some_and(|f| f.why == "granted");
        let far = if granted { f.as_ref().unwrap().grant } else { 0.0 };
        let why = f.as_ref().map_or("need", |f| f.why);
        s.varianceLog.get_or_insert_with(JsMap::new).set(&bbl, GameStateVarianceLogEntry { m: JsNum(month), granted, far: JsNum(if granted { far } else { app.grant.0 }), cost: app.cost, asked: Some(app.grant),
            why: GameStateVarianceLogEntryWhy::from_js(why) });
        let asked = app.grant.0;
        let outcome = if granted { format!("Variance granted: +{} FAR{}", fx(far, 1), if far < asked { format!(" of +{} asked", fx(asked, 1)) } else { String::new() }) }
            else { format!("Variance refused: +{} FAR requested ({})", fx(asked, 1), f.as_ref().map_or("no site to grant on".into(), findings_line)) };
        super::signing::record_property_event(s, &bbl, PropertyEvent { m: JsNum(month), kind: PropertyEventKind::from_js("planning").unwrap(), r#use: None, sf: None, floors: None, party: None, otherParty: None, amount: Some(app.cost), outcome: Some(outcome) });
        let address = rec.as_ref().map_or(bbl.clone(), |r| r.address.clone());
        if granted {
            let v = s.variance.get_or_insert_with(JsMap::new);
            let was = v.get(&bbl).map_or(0.0, |x| x.0);
            v.set(&bbl, JsNum(crate::jsnum::fixed(was + far, 2)));
            news(s, "deal", format!("The board approved the variance at {address}: +{} FAR{}; land value reprices.", fx(far, 1),
                if far < asked { format!(" of the +{} asked — the relief the best scheme needs", fx(asked, 1)) } else { String::new() }));
        } else {
            news(s, "warn", format!("The board refused the variance at {address}{}. Fees lost; envelope unchanged.", f.as_ref().map_or(String::new(), |f| format!(" — {}", findings_line(f)))));
        }
    }
}

/// zoning.ts varianceQuote as the player's filing reads it (fileVariance): what the application costs, how long the
/// board takes, the grant asked, the target, and counsel's read of the findings (findingsLine, whole). None where
/// quoteCore has nothing to apply for.
pub(crate) struct FilingQuote { pub cost: f64, pub months: f64, pub grant: f64, pub target_far: f64, pub findings: String }
pub(crate) fn variance_filing_quote(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, target_far: Option<f64>) -> Option<FilingQuote> {
    let q = quote_core(s, p, bbl, target_far)?;
    let (cost, months) = (q.cost, q.months);
    let u = use_core(s, p, bbl, &q);
    let f = findings_of(s, p, bbl, &q, &u);
    let line = findings_line(&f);
    let findings = if f.why == "granted" { line } else { format!("refused: {line}") };
    Some(FilingQuote { cost, months, grant: q.grant, target_far: q.target, findings })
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

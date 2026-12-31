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

/// What the city's own lawyers and the objectors spend on a hearing: it scales with what is at stake, because so do they.
pub fn hearing_counsel(s: &GameState, land: f64) -> f64 { max(120_000.0, land * 0.035) * s.econ.costIdx.0 }

/// WHAT THE TWO SIDES' EXPERTS MADE OF ONE BUILDING. In Matter of Stahl York Ave. Co. v City of New York (162 AD3d 103, 2018) the
/// owner's studies put the yearly return at -2.87% to 1.19% of the assessed value and the commission's own twenty at 8.68% to
/// 16.93% (https://www.citylandnyc.org/challenge-to-denial-of-hardship-application-fails-on-appeal/). Halfway between the two
/// middles, each side's study pulls 6.8 points its own way.
const STUDY_PULL: f64 = ((0.0868 + 0.1693) / 2.0 - (-0.0287 + 0.0119) / 2.0) / 2.0;
/// How far one reading by the commission sits from the next, one standard deviation: its twenty ran over 8.25 points, and twenty
/// draws from a normal run over 3.735 deviations on average (the d2 constant of ASTM E2587's control charts).
const READING_SD: f64 = (0.1693 - 0.0868) / 3.735;
/// The law's allowance for depreciation, a year, on the assessed value of the building without its land (25-302 v(3)(a)).
const DEPRECIATION: f64 = 0.02;

/// A HARDSHIP CASE, as the commission reads it: a building whose yearly return, after the allowance for depreciation, is under
/// 6% of its assessed value (New York City Administrative Code 25-302 c and v, https://nycadmincode.readthedocs.io/t25/c03/).
#[derive(Clone, Copy, Debug)]
pub struct Case {
    /// what the building can earn a year: its leases as they are, and its empty space let at the market. The law presumes the
    /// year's own income unless there are grounds not to, and space the owner kept off the market is one (the case above).
    pub earns: f64,
    /// `needed`: what it has to earn for the law to call the return reasonable, the allowance for depreciation in it
    pub assessed: f64, pub needed: f64,
    /// what the other side spends
    pub against: f64,
    /// the best case the commission has already turned down here, 0 where none
    pub refused: f64,
}
impl Case {
    /// THE ODDS OF WINNING with `spend` on lawyers, engineers and appraisers, before anything is known of the commission. It
    /// weighs the two sides' studies by what was spent on each (the chance of winning turns on the merits and on both sides'
    /// spending: Hirshleifer and Osborne, "Truth, Effort, and the Legal Battle", Public Choice 108, 2001), so equal spending
    /// leaves the truth, and even a study nobody answers moves it no further than such studies do.
    fn strength(&self, spend: f64) -> f64 {
        let (yours, all) = (max(0.0, spend), max(0.0, spend) + self.against);
        if !(self.assessed > 0.0) || !(all > 0.0) || yours == 0.0 { return 0.0; }
        let seen = (self.earns - self.needed) / self.assessed + STUDY_PULL * (self.against - yours) / all;
        super::draws::phi(-seen / READING_SD)
    }
    /// The same, knowing what was refused before: a case no stronger than one already refused is refused again.
    pub fn odds(&self, spend: f64) -> f64 {
        if self.refused >= 1.0 { return 0.0; }
        max(0.0, (self.strength(spend) - self.refused) / (1.0 - self.refused))
    }
}
/// How strong a case this commission wants before it lets this building go: fixed for the building from the start, and nobody's
/// to see. It is why the player is shown odds and not an answer, and why filing the same case twice gets the same answer.
fn wants(s: &GameState, bbl: &str) -> f64 { super::demand::hash01(&format!("{}:hardship:{bbl}", ns(s.seed.0))) }

fn case_of(s: &GameState, lp: &LandPx, rec: &ParcelRecord, bbl: &str) -> Case {
    use super::value as V;
    let h = s.holdings.get(bbl);
    let cond = super::holding::initial_condition(rec);
    let roll = match h { Some(h) => h.assessed.map_or(h.costBasis.0, |v| v.0), None => super::mark::assessed_value(s, lp, rec, cond) };
    // let at the market, less its taxes
    let market = |cond: &str, idx: Option<f64>| V::noi_yr(rec, &s.econ, cond, true, idx) - roll * V::tax_rate(&s.econ) * V::tax_borne_share(rec);
    let earns = match h.map(super::holding::HoldView::of) {
        None => market(cond, None),
        Some(v) => {
            let at = market(v.condition, v.cond_idx);
            let st = super::holding::operating_statement(rec, &s.econ, &v, s.month.0);
            let all = st.leasedSf + st.vacantSf;
            // (works under way are the owner's own doing: the building is read as it lets)
            if v.renovating_until.is_some_and(|r| s.month.0 < r) || !(all > 0.0) { at }
            // the empty share brings what the market would pay on it: a let building's income is its NOI and its costs (the law
            // leaves an owner's reserves out of them)
            else { st.noi + st.reserve + st.vacantSf / all * (at + st.opex + st.tax) }
        }
    };
    let assessed = roll * T::ASSESS_RATIO;
    let land = lp.value(rec);
    let needed = assessed * HARDSHIP_RETURN + max(0.0, roll - land) * T::ASSESS_RATIO * DEPRECIATION;
    let refused = s.landmarkCases.as_ref().and_then(|c| c.get(bbl)).and_then(|c| c.refused).map_or(0.0, |v| v.0);
    Case { earns, assessed, needed, against: round(hearing_counsel(s, land)), refused }
}
/// The commission rules on a case that `spend` was put behind: granted or not, and kept, so the next one starts from it.
fn rule_on(s: &mut GameState, bbl: &str, c: &Case, spend: f64) -> bool {
    let (made, want, month) = (c.strength(spend), wants(s, bbl), s.month);
    let won = made > want;
    let kept = s.landmarkCases.get_or_insert_with(JsMap::new);
    let mut row = kept.get(bbl).cloned().unwrap_or(LandmarkCase { refused: None, wonM: None });
    if won { row.wonM = Some(month); } else { row.refused = Some(JsNum(max(made, c.refused))); }
    kept.set(bbl, row);
    won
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
        let (rec, case) = {
            let st: &GameState = s;
            let mut snap = TownSnap::new(st, p);
            let lp = LandPx::new(&st.econ, m.as_ref());
            let rec = lots::resolve_rec(p, st, &mut snap, &bbl);
            match rec {
                Some(r) if is_built(&r) && !st.merged.as_ref().is_some_and(|x| x.get(&bbl).is_some()) => { let c = case_of(st, &lp, &r, &bbl); (r, c) }
                _ => continue,
            }
        };
        let mine = s.holdings.get(&bbl).is_some();
        let figures = format!("It could earn {} a year, and hardship means under {}.", money(case.earns), money(case.needed));
        let mut spend = cal.contest.as_ref().map(|c| c.cost.0);
        if cal.designated == Some(true) {
            let won = rule_on(s, &bbl, &case, spend.unwrap_or(0.0));
            if won {
                if let Some(lm) = s.landmarks.as_mut() { lm.remove(&bbl); }
                if let Some(h) = s.holdings.get_mut(&bbl) { h.landmarked = None; }
            }
            let text = if won { format!("Your attorney won: {} is no longer a historic landmark. You can demolish, enlarge or convert it now. {figures}", rec.address) }
                else { format!("Your attorney lost: {} stays a historic landmark. {figures} The same case will lose again. A stronger one may win.", rec.address) };
            news(s, if won { "event" } else { "warn" }, text);
            continue;
        }
        // a firm hires lawyers where its case is likelier to hold than not, and spends what the other side does
        if spend.is_none() && !mine && case.odds(case.against) > 0.5 {
            if let Some(i) = crate::state::firm_of(&s.rivals, &bbl) {
                if s.rivals[i].cash.0 >= case.against { s.rivals[i].cash.0 -= case.against; spend = Some(case.against); }
            }
        }
        if spend.is_some_and(|x| rule_on(s, &bbl, &case, x)) {
            news(s, if mine { "event" } else { "info" }, format!("{}{} will not be a historic landmark: its owner showed hardship. {figures} It may be altered or demolished.", rec.address, if mine { " (yours)" } else { "" }));
            continue;
        }
        s.landmarks.get_or_insert_with(JsMap::new).set(&bbl, JsNum(month));
        if mine { s.holdings.get_mut(&bbl).unwrap().landmarked = Some(true); }
        news(s, if mine { "warn" } else { "info" }, format!("{} is now a historic landmark{}. {}It cannot be demolished, enlarged or converted. Leases slightly above market from now on.", rec.address, if mine { " (one of yours)" } else { "" },
            if spend.is_some() { format!("The owner's hardship case failed. {figures} ") } else { String::new() }));
    }
    let x = month * LANDMARK_RATE + super::demand::hash01(&format!("{}:landmark", ns(s.seed.0)));
    if (x + LANDMARK_RATE).floor() == x.floor() { return; }
    let st: &GameState = s;
    let mut snap = TownSnap::new(st, p);
    let mut cands: Vec<(String, f64, f64)> = Vec::new();
    for (b, _) in p.0.iter() {
        if st.landmarks.as_ref().is_some_and(|l| l.get(b).is_some()) || st.landmarkCalendar.as_ref().is_some_and(|c| c.get(b).is_some()) || st.developments.get(b).is_some()
            // (the commission does not name a building twice that it has let go)
            || st.landmarkCases.as_ref().and_then(|c| c.get(b)).is_some_and(|c| c.wonM.is_some()) { continue; }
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
    let case = case_of(st, &lp, &rec, &bbl);
    s.landmarkCalendar.get_or_insert_with(JsMap::new).set(&bbl, GameStateLandmarkCalendarEntry { calM: JsNum(month), voteM: JsNum(month + HEARING_M), contest: None, designated: None });
    let tail = if mine { format!("You can hire an attorney to stop it. It is easier to win if the building could earn under {} a year. Today it could earn {}.", money(case.needed), money(case.earns)) } else { String::new() };
    news(s, if mine { "warn" } else { "info" }, format!("The city will vote on making {}{} a historic landmark in {}. No demolition until then. {tail}", rec.address, if mine { " (one of yours)" } else { "" },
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

/// The hardship case on one building today, or None where there is no building.
pub fn landmark_case(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Option<Case> {
    let mut snap = TownSnap::new(s, p);
    let rec = lots::resolve_rec(p, s, &mut snap, bbl)?;
    if !is_built(&rec) { return None; }
    let m = super::land::market_of(&s.econ);
    let lp = LandPx::new(&s.econ, m.as_ref());
    Some(case_of(s, &lp, &rec, bbl))
}
/// zoning.ts HEARING_M, for the contest of a designated building (its hearing calendared on the day).
pub(crate) const LANDMARK_HEARING_M: f64 = HEARING_M;

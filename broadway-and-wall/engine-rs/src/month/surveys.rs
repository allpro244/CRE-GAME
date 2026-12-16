//! THE BROKERS' SURVEYS (propmarket.ts): `tickBrokerSurvey`, each class on its month of the quarter, six indications
//! of what the street's buyers would pay for a stabilised building, read as caps (`surveyClass`, `surveyCap`); and
//! `tickLandSurvey`, the land panel read two lots a month (`landSurveyPrints`), each the second-best number of the
//! land funds and builders (and, with no land fund on the street, the fund a sponsor would raise). Each is the
//! TypeScript function of the same name, line for line, its operations in the same order.
use std::cell::RefCell;
use crate::fmt::to_fixed;
use crate::jsnum::max;
use crate::state::types::{AssetClass, CapPrint, GameState, GameStateLandTapeItem, ParcelRecord, Rival};
use crate::state::{JsMap, JsNum};
use super::appr::{js_num, BUILT_CLASSES};
use super::dealview::DealView;
use super::firmplans::{self, BankerView, PlanOpts};
use super::{dealview, firmops, holding, land, lots, mind, room, tape, value};

fn truthy(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
fn fixed(x: f64, d: u32) -> f64 { js_num(&to_fixed(x, d)) }
fn built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 }

/// The town's records of one class (or its lots), by demand and then by BBL, as the surveys sample them.
fn sample(s: &GameState, p: &JsMap<ParcelRecord>, keep: &dyn Fn(&ParcelRecord) -> bool) -> Vec<ParcelRecord> {
    let mut snap = lots::TownSnap::new(s, p);
    let keys: Vec<String> = p.keys().map(|k| k.to_string()).collect();
    let mut recs: Vec<ParcelRecord> = keys.iter().filter_map(|b| lots::resolve_rec(p, s, &mut snap, b)).filter(|r| keep(r)).collect();
    firmops::js_sort_by(&mut recs, |a, b| { let d = a.demandScore.0 - b.demandScore.0; if d != 0.0 && !d.is_nan() { d } else if a.bbl < b.bbl { -1.0 } else { 1.0 } });
    recs
}

/// propmarket.ts surveyCap: the cap a price implies on a stabilised building (its stabilised income before the owner's
/// tax over the price, less that tax), with impliedCap's guards.
pub fn survey_cap(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, view: &DealView, price: f64) -> Option<f64> {
    if !(price > 0.0) || !built(rec) { return None; }
    let e = &s.econ;
    if !(value::income_value_as_is(lp, rec, e, view.cond, Some(view.cond_idx)) > lp.value(rec) * 1.02) { return None; }
    let c = (view.stab_pre / price - view.tau) * 100.0;
    if c > 0.5 && c < 40.0 { Some(fixed(c, 3)) } else { None }
}

/// One indication: the cap, the building's features, its BBL and its location premium.
pub struct Indication { pub c: f64, pub x: (JsNum, JsNum, JsNum), pub bbl: String, pub lp: f64 }

/// propmarket.ts surveyClass: for a spread of a class's buildings, every firm that would buy one gives its own number
/// for it let (income plans), and the second best is read through the appraiser's income as a cap.
pub fn survey_class(s: &GameState, p: &JsMap<ParcelRecord>, k: &str, want: f64) -> Vec<Indication> {
    let firms: Vec<&Rival> = s.rivals.iter().filter(|r| r.failedM.is_none() && !truthy(r.stressMs)).collect();
    if firms.is_empty() { return Vec::new(); }
    let recs = sample(s, p, &|r| r.class.as_str() == k && r.bldgArea.0 > 0.0);
    if recs.is_empty() { return Vec::new(); }
    let e = &s.econ;
    let mk = land::market_of(e);
    let lp = value::LandPx::new(e, mk.as_ref());
    let snap = RefCell::new(lots::TownSnap::new(s, p));
    let rs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
    let step = max(1.0, (recs.len() as f64 / want).floor()) as usize;
    let mut out = Vec::new();
    // propmarket.ts: the survey only prices, so its loop runs inside withRoomMemo (each firm's line room and ticket
    // read once for it)
    let _memo = room::room_memo_scope();
    let mut i = step / 2;
    while i < recs.len() {
        let rec = &recs[i];
        i += step;
        let cond = holding::initial_condition(rec);
        let mark = value::asset_value(&lp, rec, e, cond, None);
        let Some(view) = dealview::deal_view(s, &lp, rec, &rec.bbl, mark, Some(cond), None, false, true, false, false) else { continue };
        let lot = mk.as_ref().and_then(|m| firmplans::lot_of(s, rec, m));
        let o = PlanOpts { income: true, ..Default::default() };
        let mut maxes: Vec<f64> = firms.iter().filter(|r| mark >= room::ticket_of(s, &lp, &rs, r))
            .map(|r| firmplans::firm_limit(s, &lp, &rs, r, rec, Some(&view), &o, lot.as_ref()).map_or(0.0, |l| l.max))
            .filter(|m| *m > 0.0).collect();
        firmops::js_sort_by(&mut maxes, |a, b| b - a);
        let px = maxes.get(1).or(maxes.first()).copied().unwrap_or(0.0);
        if px == 0.0 || px.is_nan() { continue; }
        if let Some(c) = survey_cap(s, &lp, rec, &view, px) {
            out.push(Indication { c, x: tape::features(s, rec, cond, Some(view.cond_idx)), bbl: rec.bbl.clone(), lp: fixed(view.loc_prem, 3) });
        }
    }
    out
}

/// propmarket.ts tickBrokerSurvey: every class, each on its own month of the quarter, six indications at half weight.
pub fn tick_broker_survey(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    for (i, k) in BUILT_CLASSES.iter().enumerate() {
        if (s.month.0 + i as f64) % 3.0 != 0.0 { continue; }
        for ind in survey_class(s, p, k, 6.0) {
            let pr = CapPrint {
                m: s.month, k: serde_json::from_value(serde_json::json!(k)).expect("class"), bbl: ind.bbl, kind: serde_json::from_value(serde_json::json!("s")).expect("kind"),
                c: JsNum(ind.c), ca: None, x: ind.x, w: JsNum(0.5), rd: None, nb: None, why: None, f: None,
                lp: if ind.lp != 0.0 { Some(JsNum(ind.lp)) } else { None },
            };
            tape::push_print(s, pr);
        }
    }
}

/// propmarket.ts LAND_SURVEY_LOTS: the land panel's size.
const LAND_SURVEY_LOTS: usize = 24;
/// propmarket.ts entrantPremiumPp: a land fund's equity target, the middle of its row.
fn entrant_premium_pp() -> f64 { let r = super::tables::get(super::tables::CAPITAL_PREMIUM, "land_fund").unwrap(); (r[0] + r[1]) / 2.0 }

/// propmarket.ts landSurveyPrints: the panel's indications (with `slice`, that month's lots of the year) and how many
/// lots were tried. None where nobody on the street would be asked.
pub fn land_survey_prints(s: &GameState, p: &JsMap<ParcelRecord>, slice: Option<usize>) -> Option<(Vec<(f64, (JsNum, JsNum))>, f64)> {
    let firms: Vec<&Rival> = s.rivals.iter().filter(|r| {
        if r.failedM.is_some() { return false; }
        let m = mind::mind_of(s, r);
        m.r#box.land.as_str() == "to_bank" || serde_json::to_value(m.build).unwrap().as_str() != Some("none")
    }).collect();
    let pure_banker = firms.iter().any(|r| { let m = mind::mind_of(s, r); m.r#box.land.as_str() == "to_bank" && serde_json::to_value(m.build).unwrap().as_str() == Some("none") });
    let entrant = if pure_banker { None } else { Some(BankerView { id: "entrant", lean: 0.0, eq_prem: entrant_premium_pp(), ltv_cap: 0.15, file_spread: 0.0, own: None }) };
    if firms.is_empty() && entrant.is_none() { return None; }
    let recs = sample(s, p, &|r| (r.class == AssetClass::Land || !(r.bldgArea.0 > 0.0)) && r.lotArea.0 > 0.0);
    if recs.is_empty() { return None; }
    let e = &s.econ;
    let mk = land::market_of(e);
    let lp = value::LandPx::new(e, mk.as_ref());
    let snap = RefCell::new(lots::TownSnap::new(s, p));
    let rs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
    let step = max(1.0, (recs.len() as f64 / LAND_SURVEY_LOTS as f64).floor()) as usize;
    let mut prints = Vec::new();
    let mut tried = 0.0;
    let (mut i, mut j) = (step / 2, 0usize);
    while i < recs.len() && j < LAND_SURVEY_LOTS {
        let (ii, jj) = (i, j);
        i += step; j += 1;
        if slice.is_some_and(|sl| jj % 12 != sl) { continue; }
        let rec = &recs[ii];
        tried += 1.0;
        let lot = mk.as_ref().and_then(|m| firmplans::lot_of(s, rec, m));
        let mut asked: Vec<f64> = firms.iter().map(|r| if !(rec.lotArea.0 > 0.0) { 0.0 } else {
            firmplans::firm_limit(s, &lp, &rs, r, rec, None, &PlanOpts::default(), lot.as_ref()).map_or(0.0, |l| l.max)
        }).collect();
        if let Some(bv) = entrant.as_ref() { asked.push(match lot.as_ref() { Some(l) => firmplans::hold_value_for(s, bv, rec, l, false), None => f64::NAN }); }
        let mut maxes: Vec<f64> = asked.into_iter().filter(|m| *m > 0.0).collect();
        if maxes.is_empty() { continue; }
        firmops::js_sort_by(&mut maxes, |a, b| b - a);
        let px = maxes.get(1).copied().unwrap_or(maxes[0]);
        let mark = tape::land_read_parts(e, rec).map_or(f64::NAN, |(_, texture)| texture) * rec.lotArea.0;
        let l = if mark > 0.0 { e.landIdx.0 * px / mark } else { f64::NAN };
        if l.is_finite() && l > 0.0 { prints.push((l, tape::land_x(rec))); }
    }
    Some((prints, tried))
}

/// propmarket.ts tickLandSurvey: two of the panel's lots a month; the year's prints only while at least half the
/// lots tried in the last twelve months drew a bid (the censoring rule).
pub fn tick_land_survey(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let slice = (s.month.0 % 12.0) as usize;
    let Some((prints, tried_now)) = land_survey_prints(s, p, Some(slice)) else { return };
    let month = s.month.0;
    let mut tally: Vec<(JsNum, JsNum, JsNum)> = s.econ.landSurveyTally.take().unwrap_or_default().into_iter().filter(|t| t.0 .0 > month - 12.0).collect();
    tally.push((JsNum(month), JsNum(tried_now), JsNum(prints.len() as f64)));
    let tried = tally.iter().fold(0.0, |a, t| a + t.1 .0);
    let drew = tally.iter().fold(0.0, |a, t| a + t.2 .0);
    s.econ.landSurveyTally = Some(tally);
    if 2.0 * drew < tried { return; }
    for (l, x) in prints {
        tape::push_land_print(s, GameStateLandTapeItem { m: JsNum(month), L: JsNum(l), w: JsNum(0.5), kind: serde_json::from_value(serde_json::json!("s")).unwrap(), x: Some(x) });
    }
}

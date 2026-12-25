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
use super::{dealview, firmops, holding, land, lanes, lots, mind, room, tape, value};

fn truthy(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
fn fixed(x: f64, d: u32) -> f64 { js_num(&to_fixed(x, d)) }
fn built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 }

/// The town's lots that `stands` takes by the class and the floor area on them now, and `keep` by their record, by
/// demand and then by BBL, as the surveys sample them: each one's place in `p`.
fn sample(s: &GameState, p: &JsMap<ParcelRecord>, stands: impl Fn(AssetClass, f64) -> bool + Sync, keep: impl Fn(&ParcelRecord) -> bool + Sync) -> Vec<usize> {
    let mut found: Vec<(f64, usize)> = lanes::each(p.len(), 64, |i| {
        let (bbl, lot) = &p.0[i];
        let (class, feet) = (lots::class_now(s, lot), s.built.get(&lot.bbl).map_or(lot.bldgArea, |b| b.bldgArea).0);
        debug_assert!(lots::resolve_rec_only(p, s, bbl).is_some_and(|r| r.class == class && r.bldgArea.0 == feet));
        if !stands(class, feet) { return None; }
        lots::resolve_rec_only(p, s, bbl).filter(|r| keep(r)).map(|r| (r.demandScore.0, i))
    }).into_iter().flatten().collect();
    firmops::js_sort_by(&mut found, |a, b| { let d = a.0 - b.0; if d != 0.0 && !d.is_nan() { d } else if p.0[a.1].1.bbl < p.0[b.1].1.bbl { -1.0 } else { 1.0 } });
    found.into_iter().map(|x| x.1).collect()
}

/// propmarket.ts surveyCap: the cap a price implies on a stabilised building (its stabilised income before the owner's
/// tax over the price, less that tax), with impliedCap's guards.
pub fn survey_cap(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, view: &DealView, price: f64) -> Option<f64> {
    if !(price > 0.0) || !built(rec) { return None; }
    let e = &s.econ;
    if !(value::income_value_as_is(lp, rec, e, view.cond, Some(view.cond_idx)) > lp.value(rec) * 1.02) { return None; }
    let c = (view.stab_pre / (price + view.ground.pv) - view.tau) * 100.0;
    if c > 0.5 && c < 40.0 { Some(fixed(c, 3)) } else { None }
}

/// One indication: the cap, the building's features, its BBL, its location premium, and what the same buyers would take
/// off it empty (None where none of them would buy it so).
pub struct Indication { pub c: f64, pub x: (JsNum, JsNum, JsNum), pub bbl: String, pub lp: f64, pub unlet: Option<f64> }

/// propmarket.ts surveyClass: for a spread of a class's buildings, every firm that would buy one gives its own number
/// for it let (income plans), and the second best is read through the appraiser's income as a cap. The same firms are
/// asked for it empty: the second best of those, over what the appraiser makes of it (its let value less the rent and
/// commission to fill it), against the same for it let, is the cut an unlet building takes (value::unlet_cut).
pub fn survey_class(s: &GameState, p: &JsMap<ParcelRecord>, k: &str, want: f64) -> Vec<Indication> {
    let firms: Vec<usize> = s.rivals.iter().enumerate().filter(|(_, r)| r.failedM.is_none() && !truthy(r.stressMs)).map(|(i, _)| i).collect();
    if firms.is_empty() { return Vec::new(); }
    let e = &s.econ;
    let mk = land::market_of(e);
    let lp = value::LandPx::new(e, mk.as_ref());
    let snap = RefCell::new(lots::TownSnap::new(s, p));
    let rs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
    let recs = sample(s, p, |class, feet| class.as_str() == k && feet > 0.0, |_| true);
    if recs.is_empty() { return Vec::new(); }
    let step = max(1.0, (recs.len() as f64 / want).floor()) as usize;
    let mut out = Vec::new();
    // propmarket.ts: the survey only prices, so its loop runs inside withRoomMemo (each firm's line room and ticket
    // read once for it)
    let _memo = room::room_memo_scope();
    // the buildings, then the firms' tickets (where any building was read), then each firm's number for each building it
    // could close on, shared out and told in the old order
    let at: Vec<ParcelRecord> = recs.iter().skip(step / 2).step_by(step).filter_map(|&i| rs(&p.0[i].0)).collect();
    let seen = lanes::read(s, &lp, &rs, at.len(), 1, |lp, _, i| {
        let rec = &at[i];
        let cond = holding::initial_condition(rec);
        let mark = value::asset_value(lp, rec, e, cond, None);
        let view = dealview::deal_view(s, lp, rec, &rec.bbl, mark, Some(cond), None, false, true, false, false)?;
        let empty = holding::Disclosure { roll: Some(&[]), occ: Some(0.0), cond: Some(cond), cond_idx: Some(view.cond_idx), res_rent_psf: None };
        let let_v = view.stab_pre / (value::cap_rate_for(rec, e, cond, Some(view.cond_idx)) / 100.0 + view.tau);
        // (one whose own roll the street has seen is not asked about as if it were empty)
        let unlet = dealview::deal_view_own(s, lp, rec, &rec.bbl, mark, Some(cond), Some(view.cond_idx), false, false, Some(empty), false, true)
            .filter(|v| v.occ == 0.0).and_then(|v| {
                let left = let_v - v.vac_gap? * value::waited_years(v.to_let_y?, view.stab_pre / let_v) - v.fill.unwrap_or(0.0);
                (left > 0.0).then_some((v, left / let_v))
            });
        Some((cond, mark, view, mk.as_ref().and_then(|m| firmplans::lot_of(s, rec, m)), let_v, unlet))
    });
    if seen.iter().all(|x| x.is_none()) { return out; }
    let o = PlanOpts { income: true, ..Default::default() };
    let tickets = room::tickets_of(s, &lp, &rs, &firms);
    let mut asks: Vec<(usize, usize)> = Vec::new();
    for (i, x) in seen.iter().enumerate() { if let Some(x) = x { for (&f, t) in firms.iter().zip(&tickets) { if x.1 >= *t { asks.push((i, f)); } } } }
    // each of them asked twice: for it let, and for it empty
    let limits = lanes::read(s, &lp, &rs, 2 * asks.len(), 2, |lp, recs, n| {
        let (i, f) = asks[n / 2];
        let x = seen[i].as_ref().unwrap();
        let view = if n % 2 == 0 { &x.2 } else { let Some((v, _)) = &x.5 else { return 0.0 }; v };
        firmplans::limit_of(s, lp, recs, &s.rivals[f], &at[i], Some(view), &o, x.3.as_ref()).map_or(0.0, |l| l.max)
    });
    let second = |i: usize, empty: usize| {
        let mut maxes: Vec<f64> = asks.iter().enumerate().filter(|(n, a)| a.0 == i && limits[2 * n + empty] > 0.0).map(|(n, _)| limits[2 * n + empty]).collect();
        firmops::js_sort_by(&mut maxes, |a, b| b - a);
        maxes.get(1).or(maxes.first()).copied().unwrap_or(0.0)
    };
    for (i, x) in seen.iter().enumerate() {
        let Some((cond, _, view, _, let_v, unlet)) = x else { continue };
        let (rec, cond) = (&at[i], *cond);
        let px = second(i, 0);
        if px == 0.0 || px.is_nan() { continue; }
        if let Some(c) = survey_cap(s, &lp, rec, view, px) {
            out.push(Indication { c, x: tape::features(s, rec, cond, Some(view.cond_idx)), bbl: rec.bbl.clone(), lp: fixed(view.loc_prem, 3),
                unlet: unlet.as_ref().and_then(|(_, left)| { let e = second(i, 1); (e > 0.0).then(|| 1.0 - (e / (let_v * left)) / (px / let_v)) }) });
        }
    }
    out
}

/// The survey's cut for an unlet building, by class: this quarter's answers into the last ones, which fade as the survey's
/// caps do (SURVEY_LAG_M). The first answers stand as they are.
pub fn note_unlet(s: &mut GameState, k: &str, got: &[Indication]) {
    let cuts: Vec<f64> = got.iter().filter_map(|i| i.unlet).collect();
    if cuts.is_empty() { return; }
    let now = cuts.iter().sum::<f64>() / cuts.len() as f64;
    let m = s.econ.unletCut.get_or_insert_with(JsMap::new);
    let keep = crate::fmath::pow(0.5, 3.0 / super::tables::SURVEY_LAG_M);
    let v = m.get(k).map_or(now, |was| keep * was.0 + (1.0 - keep) * now);
    m.set(k, JsNum(fixed(v, 5)));
}

/// The buildings of a class the brokers ask about in a quarter.
// [M: how many are asked, the number the quarterly survey has always used]
pub const SURVEY_A_QUARTER: f64 = 6.0;
/// propmarket.ts tickBrokerSurvey: every class, each on its own month of the quarter, six indications at half weight.
pub fn tick_broker_survey(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    for (i, k) in BUILT_CLASSES.iter().enumerate() {
        if (s.month.0 + i as f64) % 3.0 != 0.0 { continue; }
        let got = survey_class(s, p, k, SURVEY_A_QUARTER);
        note_unlet(s, k, &got);
        for ind in got {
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

/// One lot's bid: the land index it implies, the lot's place and size, its district, and the bid over what a builder could pay.
pub struct LandBid { pub l: f64, pub x: (JsNum, JsNum), pub d: String, pub r: f64 }

/// propmarket.ts landSurveyPrints: the panel's indications (with `slice`, that month's lots of the year) and how many
/// lots were tried. None where nobody on the street would be asked.
pub fn land_survey_prints(s: &GameState, p: &JsMap<ParcelRecord>, slice: Option<usize>) -> Option<(Vec<LandBid>, f64)> {
    let firms: Vec<&Rival> = s.rivals.iter().filter(|r| {
        if r.failedM.is_some() { return false; }
        let m = mind::mind_of(s, r);
        m.r#box.land.as_str() == "to_bank" || serde_json::to_value(m.build).unwrap().as_str() != Some("none")
    }).collect();
    let pure_banker = firms.iter().any(|r| { let m = mind::mind_of(s, r); m.r#box.land.as_str() == "to_bank" && serde_json::to_value(m.build).unwrap().as_str() == Some("none") });
    let entrant = if pure_banker { None } else { Some(BankerView { id: "entrant", lean: 0.0, eq_prem: entrant_premium_pp(), ltv_cap: 0.15, file_spread: 0.0, own: None }) };
    if firms.is_empty() && entrant.is_none() { return None; }
    let e = &s.econ;
    let mk = land::market_of(e);
    let lp = value::LandPx::new(e, mk.as_ref());
    let snap = RefCell::new(lots::TownSnap::new(s, p));
    let rs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
    let recs = sample(s, p, |class, feet| class == AssetClass::Land || !(feet > 0.0), |r| r.lotArea.0 > 0.0);
    if recs.is_empty() { return None; }
    let step = max(1.0, (recs.len() as f64 / LAND_SURVEY_LOTS as f64).floor()) as usize;
    let mut prints = Vec::new();
    let mut tried = 0.0;
    let (mut i, mut j) = (step / 2, 0usize);
    while i < recs.len() && j < LAND_SURVEY_LOTS {
        let (ii, jj) = (i, j);
        i += step; j += 1;
        if slice.is_some_and(|sl| jj % 12 != sl) { continue; }
        let Some(rec) = &rs(&p.0[recs[ii]].0) else { continue };
        tried += 1.0;
        let lot = mk.as_ref().and_then(|m| firmplans::lot_of(s, rec, m));
        let mut asked: Vec<f64> = lanes::read(s, &lp, &rs, firms.len(), 2, |lp, recs, n| if !(rec.lotArea.0 > 0.0) { 0.0 } else {
            firmplans::limit_of(s, lp, recs, firms[n], rec, None, &PlanOpts::default(), lot.as_ref()).map_or(0.0, |l| l.max)
        });
        if let Some(bv) = entrant.as_ref() { asked.push(match lot.as_ref() { Some(l) => firmplans::hold_value_for(s, bv, rec, l, false), None => f64::NAN }); }
        let mut maxes: Vec<f64> = asked.into_iter().filter(|m| *m > 0.0).collect();
        if maxes.is_empty() { continue; }
        firmops::js_sort_by(&mut maxes, |a, b| b - a);
        let px = maxes.get(1).copied().unwrap_or(maxes[0]);
        let (income, texture) = tape::land_read_parts(e, rec).unwrap_or((f64::NAN, f64::NAN));
        let mark = texture * rec.lotArea.0;
        let l = if mark > 0.0 { e.landIdx.0 * px / mark } else { f64::NAN };
        if l.is_finite() && l > 0.0 { prints.push(LandBid { l, x: tape::land_x(rec), d: rec.district.clone(), r: px / (income * rec.lotArea.0) }); }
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
    for b in prints {
        tape::push_land_print(s, GameStateLandTapeItem { m: JsNum(month), L: JsNum(b.l), w: JsNum(0.5), kind: serde_json::from_value(serde_json::json!("s")).unwrap(), x: Some(b.x), d: None, r: None });
    }
}

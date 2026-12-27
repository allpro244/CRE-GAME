//! THE OPENING'S SURVEYS (propmarket.ts openingCapSurvey, openingLandSurvey): cap rates and the land level open where
//! the street's own bidders say, and each index starts from those indications. The survey pieces are the month's
//! (month/surveys.rs, propmarket.rs, tape.rs); what is private there is restated here.
use crate::fmath::{exp, log};
use crate::jsnum::fixed;
use crate::month::appr::BUILT_CLASSES as K;
use crate::month::propmarket::{dot, grid_beta, w_median, z_land};
use crate::month::surveys::{land_survey_prints, note_unlet, survey_class, Indication, SURVEY_A_QUARTER};
use crate::month::tables::{self as T, get};
use crate::month::tape::grid_add;
use crate::state::types::{ApprIndex, GameState, GameStateLandTapeItem, ParcelRecord};
use crate::state::{JsMap, JsNum};

fn yr_of(m: f64) -> f64 { (m / 12.0).floor() }
/// propmarket.ts newIndex.
fn new_index(nz: usize, x: f64, s0: f64, n0: f64, p: f64) -> ApprIndex {
    ApprIndex { nYr: JsNum(0.0), W: JsNum(0.0), Szz: vec![JsNum(0.0); nz * nz], Szy: vec![JsNum(0.0); nz], Syy: JsNum(0.0), cur: None, yrs: Vec::new(),
        x: JsNum(x), P: JsNum(p), s0: JsNum(s0), n0: JsNum(n0), r#ref: None }
}
/// propmarket.ts logVar: (v, n).
fn log_var(xs: &[f64]) -> (f64, f64) {
    let ls: Vec<f64> = xs.iter().copied().filter(|x| *x > 0.0).map(log).collect();
    let n = ls.len() as f64;
    if n < 2.0 { return (0.0, 0.0); }
    let mean = ls.iter().fold(0.0, |a, x| a + x) / n;
    (ls.iter().fold(0.0, |a, x| a + (x - mean) * (x - mean)) / (n - 1.0), n - 1.0)
}
/// zCap of a survey indication ({ x, kind: "s", w: 0.5 }).
fn z_cap_s(p: &Indication) -> [f64; 7] { [p.x.0 .0 - T::CAP_REF_X[0], p.x.1 .0 - T::CAP_REF_X[1], p.x.2 .0 - T::CAP_REF_X[2], 0.0, 0.0, 0.0, 0.0] }
/// netCap of a survey indication.
fn net_cap(p: &Indication) -> f64 { let c = p.c - p.lp; if c > 0.5 { c } else { f64::NAN } }
/// propmarket.ts surveyAtRef: (level, fit, each indication restated to the reference building).
fn survey_at_ref(pts: &[Indication]) -> Option<(f64, [f64; 3], Vec<f64>)> {
    let rows: Vec<([f64; 7], f64)> = pts.iter().map(|p| (z_cap_s(p), log(net_cap(p)))).filter(|r| r.1.is_finite()).collect();
    if rows.is_empty() { return None; }
    let mut ix = new_index(7, 0.0, 0.0, 0.0, 1.0);
    for (z, y) in &rows { grid_add(&mut ix, 0.0, z, *y, 0.5); }
    let beta = grid_beta(&ix);
    let at: Vec<f64> = rows.iter().map(|(z, y)| y - dot(&beta, z)).collect();
    let level = at.iter().fold(0.0, |a, v| a + v) / at.len() as f64;
    Some((level, [beta[0], beta[1], beta[2]], at.into_iter().map(exp).collect()))
}

/// propmarket.ts openingCapSurvey. It asks about as many buildings of each class as the brokers do over the years their record
/// is kept for (all of them where the town has fewer). The town stood before the game opens, and its appraisers with it. Asked
/// about 16, the fit had too little to go by and was drawn most of the way to nothing (T::RIDGE): what good condition takes off a
/// cap rate opened at a third of what the year's bids went on to show, so new buildings opened too cheap and the land they
/// would stand on at a half to a third of its price a few months later.
pub fn opening_cap_survey(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if !s.rivals.iter().any(|r| r.failedM.is_none()) { return; }
    let mut last: Vec<Option<Vec<Indication>>> = vec![None, None, None, None];
    if s.econ.capFit.is_none() { s.econ.capFit = Some(JsMap::new()); }
    for pass in 0..2 {
        for (i, k) in K.iter().enumerate() {
            let pts = survey_class(s, p, k, SURVEY_A_QUARTER * T::TAPE_MONTHS / 3.0);
            if pass == 1 { note_unlet(s, k, &pts); }
            let r = survey_at_ref(&pts);
            last[i] = Some(pts);
            let Some((level, fit, _)) = r else { continue };
            s.econ.capRate.set(k, JsNum(fixed(exp(level), 3)));
            s.econ.capFit.as_mut().unwrap().set(k, (JsNum(fit[0]), JsNum(fit[1]), JsNum(fit[2])));
        }
    }
    for k in K { if !(s.econ.capRate.get(k).map_or(f64::NAN, |v| v.0) > 0.0) { s.econ.capRate.set(k, JsNum(get(T::CAP_BASE, k).unwrap())); } }
    let mut idx = JsMap::new();
    for (i, k) in K.iter().enumerate() {
        let pts = last[i].take().unwrap_or_default();
        let base = match survey_at_ref(&pts) { Some((_, _, at)) => at, None => pts.iter().map(net_cap).collect() };
        let (v, n) = log_var(&base);
        let mut ix = new_index(7, log(s.econ.capRate.get(k).unwrap().0), v, n, if n != 0.0 { v / (n + 1.0) } else { T::CAP_Q0 * T::CAP_Q0 });
        for q in &pts { grid_add(&mut ix, yr_of(s.month.0), &z_cap_s(q), log(net_cap(q)), 0.5); }
        idx.set(k, ix);
    }
    s.econ.capIdx = Some(idx);
    if s.econ.capRead.is_none() { s.econ.capRead = Some(JsMap::new()); }
    for k in K {
        let c = s.econ.capRate.get(k).unwrap().0;
        let read = serde_json::from_str(&format!(r#"{{"n":0,"win":0,"med":{c},"p25":{c},"p75":{c},"ageM":0,"noBid":0,"trades":0}}"#, c = super::econ::num(c))).expect("capRead");
        s.econ.capRead.as_mut().unwrap().set(k, read);
    }
}

/// propmarket.ts openingLandSurvey. Its bids on empty lots are also the town's first land sales, at the survey's half weight:
/// each keeps its district and what it was of the builder's sum, for the comps desk (month/apprmonth.rs tick_land_comps).
pub fn opening_land_survey(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let Some((got, tried)) = land_survey_prints(s, p, None) else { return };
    if 2.0 * (got.len() as f64) < tried || got.is_empty() { return; }
    let med = w_median(&got.iter().map(|b| (b.l, 1.0)).collect::<Vec<_>>(), 0.5);
    if !(med > 0.0) || !med.is_finite() { return; }
    s.econ.landIdx = JsNum(med);
    let (v, n) = log_var(&got.iter().map(|b| b.l).collect::<Vec<_>>());
    let mut ix = new_index(4, log(med), v, n, if n != 0.0 { v / (n + 1.0) } else { T::LAND_Q0 * T::LAND_Q0 });
    ix.r#ref = Some("s".into());
    let m = s.month.0;
    let mut prints = Vec::new();
    for b in got {
        let print = GameStateLandTapeItem { m: JsNum(m), L: JsNum(b.l), w: JsNum(0.5), kind: serde_json::from_str("\"s\"").unwrap(), x: Some(b.x), d: Some(b.d), r: b.r.is_finite().then(|| JsNum(b.r)) };
        grid_add(&mut ix, yr_of(m), &z_land(&print), log(b.l), 0.5);
        prints.push(print);
    }
    s.econ.landIx = Some(ix);
    s.landTape = Some(prints);
}

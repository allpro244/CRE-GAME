//! firmMind.ts: a firm's founding mind (`foundMind`, `mindOf`), and plans.ts `ownTilt`.
//! firmMind.ts's `mindFlat` switch (every founding draw at its median) is a
//! test instrument that the game never turns on, so this port has none.
use std::rc::Rc;
use crate::fmath;
use crate::fmt::number_to_string;
use crate::jsnum::{max, min, round};
use crate::state::types::{Box as MindBox, Edge, FirmMind, FirmMindOutlook, GameState, Person, Rival};
use crate::state::{JsNum, Nullable};
use serde_json::Value;
use super::demand::hash01;
use super::tables as T;

const START_YEAR: f64 = 2000.0;
fn js_str(x: f64) -> String { if x.is_nan() { "null".into() } else { number_to_string(x) } }
fn or(x: f64, d: f64) -> f64 { if x.is_nan() { d } else { x } }
fn r2(x: f64) -> f64 { round(x * 100.0) / 100.0 }
fn lerp(u: f64, lo: f64, hi: f64) -> f64 { lo + (hi - lo) * u }
fn word<T: serde::de::DeserializeOwned>(w: &str) -> T { serde_json::from_value(Value::String(w.into())).expect("a word the type knows") }
fn num(x: f64) -> Value { serde_json::to_value(JsNum(x)).unwrap() }

/// founding: a firm's draw of `what`, fixed at its founding.
pub fn founding(s: &GameState, id: &str, what: &str) -> f64 { hash01(&format!("{}:mind:{id}:{what}", js_str(s.seed.0))) }

/// negotiation.ts normCdf.
pub fn norm_cdf(z: f64) -> f64 {
    let x = z / std::f64::consts::SQRT_2;
    let t = 1.0 / (1.0 + 0.3275911 * x.abs());
    let y = 1.0 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * fmath::exp(-x * x);
    0.5 * (1.0 + if x >= 0.0 { y } else { -y })
}
/// z: a standard normal from a uniform (Acklam).
fn z(u: f64) -> f64 {
    let p = min(1.0 - 1e-9, max(1e-9, u));
    let a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
    let b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
    let c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    let d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
    let q0 = (-2.0 * fmath::log(min(p, 1.0 - p))).sqrt();
    let tail = (((((c[0] * q0 + c[1]) * q0 + c[2]) * q0 + c[3]) * q0 + c[4]) * q0 + c[5]) / ((((d[0] * q0 + d[1]) * q0 + d[2]) * q0 + d[3]) * q0 + 1.0);
    if p < 0.02425 { return tail; }
    if p > 1.0 - 0.02425 { return -tail; }
    let q = p - 0.5;
    let t = q * q;
    (((((a[0] * t + a[1]) * t + a[2]) * t + a[3]) * t + a[4]) * t + a[5]) * q / (((((b[0] * t + b[1]) * t + b[2]) * t + b[3]) * t + b[4]) * t + 1.0)
}
/// foundingAge: an age from the age table, above the youngest a principal is.
fn founding_age(u: f64) -> f64 {
    let lo = norm_cdf((T::AGE_MIN - T::AGE_MEAN) / T::AGE_SD);
    T::AGE_MEAN + T::AGE_SD * z(lo + u * (1.0 - lo))
}

/// sourceOf: where a firm's money comes from (its mind's, when it has no word of its own).
pub fn source_of(r: &Rival) -> String {
    if let Some(c) = &r.capital { return serde_json::to_value(c).unwrap().as_str().unwrap().to_string(); }
    if let Some(m) = &r.mind { return serde_json::to_value(m.capital).unwrap().as_str().unwrap().to_string(); }
    "private_operator".into()
}

fn principals(s: &GameState, r: &Rival, c: &str) -> Vec<Person> { principals_at(s, r, c, None) }

/// firmMind.ts principals: the founders, or (`seat_m` given) the team that takes the seats at a succession, drawn
/// the same way under their own key; a family's next generation carries the family's name.
fn principals_at(s: &GameState, r: &Rival, c: &str, seat_m: Option<f64>) -> Vec<Person> {
    let born = r.bornM.0;
    let yr = START_YEAR + (max(0.0, seat_m.unwrap_or_else(|| or(born, s.month.0))) / 12.0).floor();
    let opening = seat_m.is_none() && or(born, 0.0) <= 0.0;
    let founder = r.founder.as_deref().filter(|f| !f.is_empty());
    let founder_sur = r.founder.as_deref().map(|f| f.split(' ').last().unwrap_or("")).filter(|x| !x.is_empty());
    let heir = seat_m.is_some() && c == "family_office";
    let roles = T::get(T::MIND_ROLES, c).unwrap();
    let fr = T::get(T::MIND_FROM, c).unwrap();
    let mut out = Vec::new();
    for i in 0..2 {
        let u = |k: &str| match seat_m { None => founding(s, &r.id, &format!("p{i}:{k}")), Some(sm) => founding(s, &r.id, &format!("seat{}:p{i}:{k}", crate::fmt::number_to_string(sm))) };
        let given = match founder { Some(f) if i == 0 && seat_m.is_none() => f.split(' ').next().unwrap_or("").to_string(), _ => T::MIND_GIVEN[(u("g") * T::MIND_GIVEN.len() as f64).floor() as usize].to_string() };
        let sur = match founder_sur { Some(f) if i == 0 && (seat_m.is_none() || heir) => f.to_string(), _ => T::MIND_SURNAME[(u("s") * T::MIND_SURNAME.len() as f64).floor() as usize].to_string() };
        let af = founding_age(u("a"));
        let age = round(if opening && af < T::RETIRE_AGE { af + u("t") * (T::RETIRE_AGE - af) } else { af });
        out.push(Person {
            name: format!("{given} {sur}"), role: roles[i].to_string(), born: JsNum(yr - age),
            from: fr[(u("f") * fr.len() as f64).floor() as usize].to_string(), joinedM: seat_m.map(JsNum), diesM: None,
        });
    }
    out
}

/// firmMind.ts successorTeam: the team that takes over a firm's seats at its succession, this month. No RNG.
pub fn successor_team(s: &GameState, r: &Rival, c: &str) -> Vec<Person> { principals_at(s, r, c, Some(s.month.0)) }

/// horizonOf: a closed-end fund's investment period and end, from its vintage.
pub fn horizon_of(s: &GameState, r: &Rival, capital: &str) -> Value {
    let life = T::get(T::CAPITAL_LIFE, capital).unwrap();
    if life.is_empty() { return serde_json::json!({ "kind": "indefinite" }); }
    let vintage = [r.fundM.map_or(f64::NAN, |x| x.0), r.bornM.0, r.mind.as_ref().map_or(f64::NAN, |m| m.foundedM.0), s.month.0].into_iter().find(|x| !x.is_nan()).unwrap_or(f64::NAN);
    serde_json::json!({ "kind": "closed_end", "vintageM": num(vintage), "investEndM": num(vintage + round(12.0 * life[0])), "endM": num(vintage + round(12.0 * life[1])) })
}

/// foundMind: a firm's mind as it was founded, from its capital and its draws.
pub fn found_mind(s: &GameState, r: &Rival) -> FirmMind {
    let capital = source_of(r);
    let c = capital.as_str();
    let u = |k: &str| founding(s, &r.id, k);
    let prem = T::get(T::CAPITAL_PREMIUM, c).unwrap();
    let ltv = T::get(T::CAPITAL_LTV, c).unwrap();
    let hold = T::get(T::CAPITAL_HOLD, c).unwrap();
    let build = T::get(T::CAPITAL_BUILD, c).unwrap();
    let own_crews = build == "to_sell" || build == "to_hold";
    let dealt = r.targetLtv.0;
    FirmMind {
        v: JsNum(2.0),
        capital: word(c),
        basis: word(T::get(T::CAPITAL_BASIS, c).unwrap()),
        premiumPp: JsNum(r2(lerp(u("premium"), prem[0], prem[1]))),
        ltvTarget: JsNum(r2(min(ltv[2], if dealt.is_nan() { lerp(u("ltv"), ltv[0], ltv[1]) } else { dealt }))),
        ltvMax: JsNum(ltv[2]),
        holdYears: if hold.is_empty() { Nullable::Null } else { Nullable::Val(JsNum(round(lerp(u("hold"), hold[0], hold[1])))) },
        horizon: horizon_of(s, r, c),
        build: word(build),
        r#box: MindBox {
            classes: match &r.classes { Some(v) => Nullable::Val(v.clone()), None => Nullable::Null },
            land: word(T::get(T::CAPITAL_LAND, c).unwrap()),
            plans: T::get(T::CAPITAL_PLANS, c).unwrap().iter().map(|p| word(p)).collect(),
            worn: T::get(T::CAPITAL_WORN, c).unwrap(),
            keeps: T::get(T::CAPITAL_KEEPS, c).map(|k| JsNum(round(lerp(u("keeps"), k[0], k[1])))),
            grade: T::INSTITUTIONAL.contains(&c).then(|| JsNum(r2(u("grade")))),
        },
        edge: Edge { buildCost: JsNum(if own_crews { r2(1.0 - lerp(u("crews"), T::GC_FEE[0], T::GC_FEE[1])) } else { 1.0 }), leaseMonths: JsNum(1.0), leaseRent: JsNum(1.0), spec: None },
        outlook: FirmMindOutlook { optimism: JsNum(r2(z(u("optimism")))), extrapolation: JsNum(r2(max(-1.0, min(1.0, u("extrapolation") * 2.0 - 1.0)))) },
        people: principals(s, r, c),
        foundedM: JsNum(or(r.bornM.0, s.month.0)),
    }
}

/// HOW LONG A FIRM KEEPS WHAT IT BUYS, in years: a fund's plan, or for one with no date to sell by its own habit, from quick
/// trader to owner for a generation (tables.rs CAPITAL_KEEPS). It staffs, borrows and bids on it: a short view buys and sells more, takes
/// the loan that is cheap to leave, and counts the cost of the next sale; a long one pays up for a fixed rate and for the building.
pub fn keeps_yr(m: &FirmMind) -> f64 { match &m.holdYears { Nullable::Val(v) => v.0, _ => m.r#box.keeps.map_or(T::DIRECT_HOLD_Y, |v| v.0) } }

/// WHAT A FIRM PAYS TO BUILD AT A FINISH (`spec`, tables.rs BUILD_TIERS), as a share of a contractor's price. Its own crews save
/// the contractor's fee on the kind of building they have put up, the one it was founded on: a crew that frames plain flats does
/// not know a tower's curtain wall, and there it hires a contractor like anyone else. So one builder goes on building plain
/// buildings and the next fine ones. [Assumed: that crews carry over to no other finish. No study of how much of the saving would was found.]
pub fn build_cost_at(m: &FirmMind, spec: f64) -> f64 { if m.edge.spec.is_some_and(|v| (v.0 - spec).abs() > 1e-9) { 1.0 } else { m.edge.buildCost.0 } }
/// The most of a job's cost the firm borrows. One that builds for a living takes the loan it was set up to work with, careful or
/// bold; every builder took the most a bank would write. For the others the range they are founded in is for buildings they buy.
pub fn job_ltv(m: &FirmMind) -> f64 { if matches!(m.capital.as_str(), "merchant_builder" | "developer_owner") { min(m.ltvTarget.0, m.ltvMax.0) } else { m.ltvMax.0 } }

/// Keep reads cheap for both saved and newly founded firms. A shared handle stays
/// valid even if a nested lookup clears the thread-local founding cache.
pub enum MindRef<'a> {
    Saved(&'a FirmMind),
    Founded(Rc<FirmMind>),
}

impl std::ops::Deref for MindRef<'_> {
    type Target = FirmMind;
    fn deref(&self) -> &FirmMind {
        match self {
            Self::Saved(m) => m,
            Self::Founded(m) => m,
        }
    }
}

/// mindOf: the firm's mind, or the one it would be founded with.
pub fn mind_of<'a>(s: &GameState, r: &'a Rival) -> MindRef<'a> {
    if let Some(m) = &r.mind { return MindRef::Saved(m); }
    // foundMind is a pure function of the seed, the month and seven of the firm's fields (its founding draws are
    // hashed from the seed and its id): the minds already founded are kept by exactly those, numbers bit for bit, so
    // no number moves (it was ~0.5 s of a held 3-month run, asked for every firm at every read of its mind)
    let key = FoundKey {
        id: r.id.clone(), seed: s.seed.0.to_bits(), month: s.month.0.to_bits(), capital: source_of(r),
        ltv: r.targetLtv.0.to_bits(), born: r.bornM.0.to_bits(), fund: r.fundM.map(|x| x.0.to_bits()),
        founder: r.founder.clone(), classes: r.classes.as_ref().map(|c| format!("{c:?}")),
    };
    if let Some(m) = FOUND.with(|f| f.borrow().get(&key).cloned()) { return MindRef::Founded(m); }
    let m = Rc::new(found_mind(s, r));
    FOUND.with(|f| {
        let mut f = f.borrow_mut();
        // a month's firms, give or take: the memo never outgrows a few hundred minds
        if f.len() > 4096 { f.clear(); }
        f.insert(key, m.clone());
    });
    MindRef::Founded(m)
}
/// What foundMind reads: the seed, the month, and the firm's id, capital, target leverage, birth, fund vintage,
/// founder and classes.
#[derive(PartialEq, Eq, Hash)]
struct FoundKey { id: String, seed: u64, month: u64, capital: String, ltv: u64, born: u64, fund: Option<u64>, founder: Option<String>, classes: Option<String> }
thread_local! {
    static FOUND: std::cell::RefCell<std::collections::HashMap<FoundKey, Rc<FirmMind>>> = std::cell::RefCell::new(std::collections::HashMap::new());
}

/// plans.ts ownTilt: how far a firm leans off the street's growth on what it has seen itself.
pub fn own_tilt(m: &FirmMind, g: f64, dev: f64, cls: f64) -> f64 {
    let x = m.outlook.extrapolation.0;
    if x > 0.0 { return x * (g - cls); }
    if x < 0.0 { return -x * (1.0 / (1.0 + dev) - 1.0) * T::GAP_CLOSE_YR; }
    0.0
}

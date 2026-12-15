//! value.ts'S READS FOR THE SCREENS, the building's quality (RUST_PORT_PLAN.md, the interface's calls, group (b)):
//! its score, card and letter, its condition and wear, its parts' lives, its rentable feet and a renovation's
//! cost. Each runs the Rust port on the state as handed, leaves it untouched and answers the TypeScript
//! function's return value (`ret`, JSON as JSON.stringify writes it).
//!
//! A parcel record is passed as its bbl (`resolveRec`, as the interface resolves it); one not in the table reads
//! null. Proved by test/rs-action.mjs (test/rs-action/valuereads.mjs).
use serde_json::{json, Value};
use crate::jsnum::{max, min, round};
use crate::month::tables as T;
use crate::month::{appraise, land, leasedesk, lots, networth, parts, rent, screens, stamps, value};
use crate::state::types::*;
use super::{arg, num, text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
fn n(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
fn opt(args: &[Value], i: usize) -> Option<f64> { arg(args, i).as_f64() }
fn with_rec<R>(s: &GameState, bbl: &str, f: impl FnOnce(&ParcelRecord) -> R) -> Option<R> {
    lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let rec = lots::resolve_rec(p, s, &mut snap, bbl)?;
        Some(f(&rec))
    })
}
fn or_null(v: Option<Value>) -> Outcome { ans(v.unwrap_or(Value::Null)) }
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
/// A part's index in PART_IDS (roof, facade, mech, lobby).
fn part(args: &[Value], i: usize) -> Option<usize> { let k = text(args, i); parts::PART_IDS.iter().position(|x| *x == k) }
/// A Condition argument; None for `undefined`.
fn grade(args: &[Value], i: usize) -> Option<&'static str> { arg(args, i).as_str().and_then(Condition::from_js).map(|c| c.as_str()) }

/// value.ts buildingGrade: the letter a score reads as.
pub fn building_grade(score: f64) -> &'static str { if score >= 90.0 { "Trophy" } else if score >= 72.0 { "A" } else if score >= 50.0 { "B" } else { "C" } }
/// value.ts condScore100: a condition index on the card's 0-100 scale.
pub fn cond_score_100(idx: f64) -> f64 { 100.0 * max(0.0, min(1.0, (idx - 0.20) / 0.77)) }
/// value.ts bonesSpec: the bones' grade, else the building's spec.
fn bones_spec(rec: &ParcelRecord) -> f64 { match &rec.grades { Some(g) => g.bones.0, None => rec.buildSpec.map_or(0.5, |v| v.0) } }
/// buildingScore's return from its parts (score rounded, each part rounded).
fn score_json(p: (f64, f64, f64, f64)) -> Value {
    json!({ "score": n(p.0), "grade": building_grade(p.0), "structure": n(round(p.1)), "condition": n(round(p.2)), "competitiveness": n(round(p.3)) })
}
/// value.ts partEffAgeM: how far through its life a part at `idx` is, in months.
fn part_eff_age_m(rec: &ParcelRecord, i: usize, idx: f64, month: f64) -> f64 {
    let open = parts::part_new(rec, month, i);
    let span = open - T::PART_END;
    if span > 0.0 { max(0.0, parts::part_life_m(i, parts::part_spec(rec, i)) * (open - idx) / span) } else { 0.0 }
}

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    let b = text(args, 0);
    Some(match name {
        "buildingGrade" => ans(Value::String(building_grade(num(args, 0)).into())),
        // (rec, h, s): the bbl, the holding's condIdx or undefined (the street's read of the deed)
        "buildingScore" => {
            let given = opt(args, 1);
            or_null(with_rec(s, &b, |rec| {
                let idx = given.unwrap_or_else(|| stamps::street_cond_idx_at(s, rec));
                let none = crate::state::JsMap::new();
                score_json(rent::building_score_parts(rec, Some(idx), s.month.0, s.stockVintage.as_ref().unwrap_or(&none)))
            }))
        }
        "condScore100" => ans(n(cond_score_100(num(args, 0)))),
        // (rec, econ, use, condIdx)
        "scoreCard" => {
            let (u, i) = (arg(args, 1).as_str().map(String::from), opt(args, 2));
            or_null(with_rec(s, &b, |rec| score_card(rec, &s.econ, u.as_deref(), i)))
        }
        // (rec, month, condition, h): the holding's condIdx or undefined
        "condIdxOf" => {
            let (m, c, h) = (num(args, 1), grade(args, 2), opt(args, 3));
            or_null(with_rec(s, &b, |rec| n(match (h, c) {
                (Some(x), _) => x,
                (None, Some(c)) => T::get(T::COND_CENTRE, c).unwrap_or(0.65),
                (None, None) => rent::initial_cond_idx(rec, m, None),
            })))
        }
        "condWear" => { let q = num(args, 1); or_null(with_rec(s, &b, |rec| n(leasedesk::cond_wear(rec, q)))) }
        "gradesAt" => { let x = n(num(args, 0)); ans(json!({ "bones": x, "roof": x, "facade": x, "mech": x, "lobby": x })) }
        "initialCondIdx" => {
            let (m, g) = (opt(args, 1).unwrap_or(0.0), grade(args, 2));
            or_null(with_rec(s, &b, |rec| n(rent::initial_cond_idx(rec, m, g))))
        }
        // (rec, k, idx, month)
        "partDueM" => {
            let (k, idx, m) = (part(args, 1), num(args, 2), num(args, 3));
            or_null(k.and_then(|k| with_rec(s, &b, |rec| n(round(m + parts::part_life_m(k, parts::part_spec(rec, k)) - part_eff_age_m(rec, k, idx, m))))))
        }
        "partEffAgeM" => {
            let (k, idx, m) = (part(args, 1), num(args, 2), num(args, 3));
            or_null(k.and_then(|k| with_rec(s, &b, |rec| n(part_eff_age_m(rec, k, idx, m)))))
        }
        // (k, spec): spec undefined reads 0.5 (specWearMult's default)
        "partLifeM" => or_null(part(args, 0).map(|k| n(parts::part_life_m(k, opt(args, 1).unwrap_or(0.5))))),
        // (p): the parts
        "roofLeaking" => ans(Value::Bool(arg(args, 0).get("roof").and_then(Value::as_f64).unwrap_or(f64::NAN) < T::PART_END)),
        "specOfGrades" => match serde_json::from_value::<BuildGrades>(arg(args, 0).clone()) {
            Ok(g) => ans(n(lots::spec_of_grades(&g))),
            Err(e) => Outcome::err(format!("specOfGrades: {e}")),
        },
        "capPlanBillMo" => ans(n(leasedesk::cap_plan_bill_mo(num(args, 0), num(args, 1), num(args, 2)))),
        "renovationCost" => or_null(with_rec(s, &b, |rec| n(if rec.class == AssetClass::Land || !truthy(rec.bldgArea.0) { 0.0 } else {
            round(rec.bldgArea.0 * T::get(T::RENO_COST_PSF, rec.class.as_str()).unwrap_or(f64::NAN) * s.econ.costIdx.0)
        }))),
        "plateEfficiency" => {
            let ref_loss = lots::core_loss(T::REF_PLATE_SF, None);
            ans(n(max(0.78, min(1.0, (1.0 - lots::core_loss(num(args, 0), None)) / (1.0 - ref_loss)))))
        }
        // (plateSf, floors): floors undefined is the core with a lift and stairs
        "rentableRatio" => ans(n(lots::rentable_ratio(num(args, 0), opt(args, 1)))),
        "rentableSf" => or_null(with_rec(s, &b, |rec| n(lots::rentable_sf(rec)))),
        "rentableFromSpec" => ans(n(crate::month::supply::rentable_from_spec(num(args, 0), num(args, 1)))),
        // ---- the land, the marks and the net worth
        // (parcels, s, bbl)
        "resolveRec" => { let b = text(args, 0); or_null(with_rec(s, &b, |rec| serde_json::to_value(rec).unwrap_or(Value::Null))) }
        "bareLandRec" => {
            let b = text(args, 0);
            let base = lots::with_parcels(|p| p.get(&b).is_some());
            or_null(if base { with_rec(s, &b, |rec| serde_json::to_value(appraise::bare_lot(rec)).unwrap_or(Value::Null)) } else { None })
        }
        // (rec, econ)
        "landPsfNow" => or_null(with_rec(s, &b, |rec| { let m = land::market_of(&s.econ); n(value::LandPx::new(&s.econ, m.as_ref()).psf(rec)) })),
        // (recs, econ): a Float64Array, which JSON.stringify writes as an object of its indices
        "landPricesFor" => {
            let bs: Vec<String> = arg(args, 0).as_array().map_or(Vec::new(), |a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect());
            let m = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, m.as_ref());
            let mut o = serde_json::Map::new();
            for (i, b) in bs.iter().enumerate() { o.insert(i.to_string(), with_rec(s, b, |rec| n(lp.psf(rec))).unwrap_or(Value::Null)); }
            ans(Value::Object(o))
        }
        // (rec, econ, occ)
        "collateralAsIs" => { let o = num(args, 1); or_null(with_rec(s, &b, |rec| n(networth::collateral_as_is(rec, &s.econ, o)))) }
        // (s, h, rec): the holding's bbl
        "isVacantLandLoanCollateral" => or_null(s.holdings.get(&b).and_then(|h| with_rec(s, &b, |rec| Value::Bool(
            !(h.groundLeased == Some(true) && s.groundLeases.as_ref().and_then(|g| g.get(&b)).map_or(0.0, |g| g.rentYr.0) > 0.0)
                && (rec.class == AssetClass::Land || !truthy(rec.bldgArea.0)))))),
        // (gl, bare, econ, month, improvementSf): the ground lease on the bbl, its bare lot (bareLandRec)
        "leasedFeeValue" => {
            let (m, imp) = (num(args, 1), opt(args, 2).unwrap_or(0.0));
            let gl = s.groundLeases.as_ref().and_then(|g| g.get(&b)).cloned();
            or_null(gl.and_then(|gl| with_rec(s, &b, |rec| {
                let mk = land::market_of(&s.econ);
                n(crate::month::credit::leased_fee_value(&gl, &value::LandPx::new(&s.econ, mk.as_ref()), &appraise::bare_lot(rec), &s.econ, m, imp))
            })))
        }
        // (s, parcels)
        "netWorth" => ans(n(lots::with_parcels(|p| crate::month::monthclose::portfolio_mark(s, p).0))),
        // (s, parcels, h)
        "ownedHoldingValue" => {
            let h = s.holdings.get(&b).cloned();
            or_null(h.map(|h| n(lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                let mut dv = crate::month::streetmonth::DeskViews::new(p);
                crate::month::credit::owned_holding_value(s, &mut dv, p, &mut snap, &h)
            }))))
        }
        // (rec, h, econ)
        "propertyTaxYr" => or_null(s.holdings.get(&b).and_then(|h| with_rec(s, &b, |rec| n(appraise::property_tax_yr(rec, &crate::month::holding::HoldView::of(h), &s.econ))))),
        _ => return None,
    })
}

/// value.ts scoreCard: the score's lines, each out of 100.
fn score_card(rec: &ParcelRecord, econ: &Econ, use_: Option<&str>, cond_idx: Option<f64>) -> Value {
    let sp = screens::score_parts(rec, econ, use_, cond_idx);
    let mut building = Value::Null;
    if let Some(ctx) = econ.tierCtx.as_ref().filter(|_| rec.class != AssetClass::Land && truthy(rec.bldgArea.0)) {
        let cls = use_.unwrap_or(rec.class.as_str());
        let month = ctx.month.0;
        let year = T::START_YEAR + (month / 12.0).floor();
        let vintage = ctx.vintage.get(cls).map(|v| v.0);
        let idx = cond_idx.unwrap_or_else(|| rent::unrecorded_cond_idx(rec, month));
        let built = if truthy(rec.yearBuilt.0) { rec.yearBuilt.0 } else { year };
        let age = year - built;
        let stock_age = year - vintage.unwrap_or(year - 40.0);
        let bs = rent::building_score_parts(rec, cond_idx, month, &ctx.vintage);
        building = json!({
            "score": n(bs.0), "grade": building_grade(bs.0),
            "bones": n(round(100.0 * max(0.0, min(1.0, bones_spec(rec))))),
            "condition": n(round(cond_score_100(idx))),
            "newness": n(round(100.0 / (1.0 + crate::fmath::exp((age - stock_age) / 10.0)))),
            "built": n(built), "stockYear": vintage.map_or(Value::Null, |v| n(round(v))),
        });
    }
    json!({ "overall": sp["score"], "location": sp["location"], "locWeight": sp["locWeight"], "building": building })
}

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
use super::jn;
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
pub fn building_grade(score: f64) -> &'static str { if score >= 90.0 { "Trophy" } else if score >= crate::month::rent::CLASS_A { "A" } else if score >= crate::month::rent::CLASS_B { "B" } else { "C" } }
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
        "renovationFunding" => or_null(with_rec(s, &b, |rec| {
            let Some(h) = s.holdings.get(&b) else { return Value::Null };
            let (work, buyout, refunds) = super::renovation::funding(rec, s, h);
            let mk = crate::month::land::market_kept(&s.econ);
            let sum = crate::month::renovation::full(s, &crate::month::value::LandPx::new(&s.econ, mk.as_deref()), rec, &crate::month::holding::HoldView::of(h), buyout);
            serde_json::json!({"work":work, "buyout":buyout, "refunds":refunds, "total":work+buyout+refunds, "months": n(sum.months), "rentNow": n(sum.rent_now), "rent": n(sum.rent), "now": n(sum.now), "left": n(sum.left)})
        })),
        "renovationCost" => or_null(with_rec(s, &b, |rec| n(crate::month::renovation::cost(rec, &s.econ)))),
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
        // (lens): a map lens's value for every lot at once (src/ui/kit/lensData.ts compute, value/land/zoning/vacancy): one
        // call, where a lot at a time is thousands of messages to the desktop's native engine
        "lensValues" => {
            let lens = text(args, 0);
            let out = lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                let mut raw: Vec<(String, f64)> = Vec::new();
                let keys: Vec<String> = p.keys().map(String::from).collect();
                for bbl in keys {
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, &bbl) else { continue };
                    let lot = rec.lotArea.0;
                    match lens.as_str() {
                        "land" => {
                            if !(lot > 0.0) { continue; }
                            let a = crate::month::cityappr::of(s, p, &rec); raw.push((bbl.clone(), crate::month::cityappr::land_shown(s, &a, &bbl)));
                        }
                        // the appraisal every page shows for the property (cityAppraisal)
                        "value" => {
                            let v = crate::month::cityappr::read(s, p, &rec).v;
                            if v > 0.0 { let v = if s.holdings.get(&bbl).is_some() { v } else { crate::month::screens::appraise(&bbl, v).1 }; raw.push((bbl, v)); }
                        }
                        "zoning" => {
                            if !(lot > 0.0) { continue; }
                            let far = max(rec.farMaxComm.0, rec.farMaxRes.0);
                            if !(far > 0.0) { raw.push((bbl, 0.0)); continue; }
                            let used = rec.bldgArea.0 / (lot * far);
                            raw.push((bbl, round(100.0 * max(0.0, min(1.0, 1.0 - used)))));
                        }
                        "vacancy" => {
                            if matches!(rec.class, AssetClass::Land) || !(rec.bldgArea.0 > 0.0) { continue; }
                            let occ = match s.holdings.get(&bbl) {
                                Some(h) if h.groundLeased != Some(true) => crate::month::holding::physical_occ(&rec, &crate::month::holding::HoldView::of(h)),
                                _ => value::occupancy(&rec, &s.econ),
                            };
                            raw.push((bbl, round(100.0 * max(0.0, min(1.0, occ)))));
                        }
                        _ => {}
                    }
                }
                if lens == "land" {
                    let top = raw.iter().fold(0.0_f64, |a, (_, v)| if *v > a { *v } else { a });
                    for e in raw.iter_mut() { e.1 = if top > 0.0 { round(100.0 * e.1 / top) } else { 0.0 }; }
                }
                raw
            });
            let mut m = serde_json::Map::new();
            for (b, v) in out { m.insert(b, jn(v)); }
            ans(Value::Object(m))
        }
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
        "portfolioMark" => ans(lots::with_parcels(|p| { let (nw, gav) = crate::month::monthclose::portfolio_mark(s, p); json!({ "nw": n(nw), "gav": n(gav) }) })),
        "nextAppraisals" => ans(lots::with_parcels(|p| crate::month::apprmonth::next_appraisals(s, p))),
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
        // (rec, econ): the whole read, the scheme with every use's bid and the option
        "landRead" => or_null(with_rec(s, &b, |rec| land_read_json(s, rec)).flatten()),
        // (s, rec, h, parcels): the holding's bbl
        "valueBridge" => {
            let h = s.holdings.get(&b).cloned();
            let rec = with_rec(s, &b, |rec| rec.clone());
            ans(match (h, rec) { (Some(h), Some(rec)) => value_bridge(s, &rec, &h).unwrap_or(Value::Null), _ => Value::Null })
        }
        // (s, rec, bbl, grade, parcels)
        "marketValueBridge" => {
            let g = grade(args, 1);
            let rec = with_rec(s, &b, |rec| rec.clone());
            ans(rec.and_then(|rec| super::as_shown(s, &b, |s| market_value_bridge(s, &rec, &b, g))).unwrap_or(Value::Null))
        }
        _ => return None,
    })
}

/// value.ts landRead: None where the land kernel will not take the lot or the market.
fn land_read_json(s: &GameState, rec: &ParcelRecord) -> Option<Value> {
    use crate::land::{self as kernel, products::PRODUCTS};
    let mk = land::market_of(&s.econ)?;
    let kr = land::rec_of(rec, &s.econ)?;
    let cx = kernel::Ctx::new(&mk);
    let w = kernel::land_read_whole(&kr, &cx);
    let cls = |u: usize| land::class_of(u);
    let work = |x: &kernel::Work| json!({ "stabNoi": jn(x.stab_noi), "exitYieldPct": jn(x.exit_yield_pct), "taxPct": jn(x.tax_pct), "forgone": jn(x.forgone), "carry": jn(x.carry), "queue": jn(x.queue), "months": jn(x.months) });
    let priced = kernel::residual_scheme(&kr, &cx);
    let best = crate::month::screens::built_now(&kr, &mk).map_or(Value::Null, |(psf, u, us)| {
        let mut x = json!({ "psf": jn(psf), "use": cls(u), "usable": jn(us.usable), "floors": jn(us.floors), "coverage": jn(us.coverage) });
        if let Some(p) = us.product { x["product"] = Value::String(PRODUCTS[p].key.into()); }
        x
    });
    let scheme = priced.map_or(Value::Null, |sc| {
        let mut wk = work(&sc.work);
        let (ls, load, lg, cx_) = land::scheme_upkeep(&s.econ, &land::as_built(rec, &sc.built), sc.work.stab_noi, s.econ.m.map_or(0.0, |m| m.0));
        wk["upkeep"] = json!({ "leaseShare": jn(ls), "load": jn(load), "locG": jn(lg), "cx": jn(cx_) });
        let all: Vec<Value> = sc.all.iter().map(|(u, psf, us)| {
            let mut row = json!({ "use": cls(*u), "psf": jn(*psf) });
            if let Some(us) = us {
                let mut x = json!({ "costPsf": jn(us.cost_psf), "usable": jn(us.usable), "floors": jn(us.floors), "coverage": jn(us.coverage), "work": work(&us.work),
                    "built": serde_json::to_value(land::as_built(rec, &us.built)).unwrap_or(Value::Null) });
                if let Some(p) = us.product { x["product"] = Value::String(PRODUCTS[p].key.into()); }
                row["scheme"] = x;
            }
            row
        }).collect();
        let mut o = json!({ "psf": jn(sc.psf), "use": cls(sc.use_), "valuePsf": jn(sc.value_psf), "costPsf": jn(sc.cost_psf), "usable": jn(sc.usable),
            "floors": jn(sc.floors), "coverage": jn(sc.coverage), "all": all, "work": wk });
        if let Some(p) = sc.product { o["product"] = Value::String(PRODUCTS[p].key.into()); }
        o
    });
    let option = w.opt.map_or(Value::Null, |o| json!({
        "psf": jn(o.psf), "intrinsicPsf": jn(o.intrinsic_psf), "v": jn(o.v), "k": jn(o.k), "vStar": jn(o.v_star), "beta": jn(o.beta), "sigma": jn(o.sigma),
        "delta": jn(o.delta), "exercise": o.exercise, "use": cls(o.use_), "interimPsf": jn(o.interim_psf),
    }));
    Some(json!({
        "psf": jn(w.psf), "builder": jn(w.builder), "holder": jn(w.holder), "income": jn(w.income), "texture": jn(w.texture),
        "sales": jn(w.sales), "salesW": jn(w.sales_w), "seedW": jn(w.seed_w),
        "winner": (["builder", "holder", "sales", "texture"][w.winner as usize]), "scheme": scheme, "best": best, "option": option,
    }))
}

/// value.ts valueBridge: the owned deed's mark, step by step.
fn value_bridge(s: &mut GameState, rec: &ParcelRecord, h: &Holding) -> Option<Value> {
    let o = lots::with_parcels(|p| { let mut dv = crate::month::streetmonth::DeskViews::new(p); crate::month::credit::owned_value_parts(s, &mut dv, rec, h) });
    let parts = o.parts?;
    let sales = if h.groundLeased == Some(true) { 1.0 } else { crate::month::mark::market_adj(s, rec) };
    build_bridge(rec, &s.econ, &crate::month::holding::HoldView::of(h), s.month.0, &h.bbl, &parts, o.leaving_adj, o.roll_adj, o.value, sales)
}
/// value.ts marketValueBridge: yours through valueBridge; a disclosed building's on the vessel marketAppraisal marks.
fn market_value_bridge(s: &mut GameState, rec: &ParcelRecord, bbl: &str, grade: Option<&'static str>) -> Option<Value> {
    use crate::month::holding;
    if let Some(h) = s.holdings.get(bbl).cloned() { return value_bridge(s, rec, &h); }
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return None; }
    let s: &GameState = s;
    let d = holding::disclosure_for(s, bbl)?;
    let cond = d.cond.or(grade).unwrap_or_else(|| holding::initial_condition(rec));
    let idx = d.cond_idx.unwrap_or_else(|| holding::cond_idx_for_grade(s, rec, d.cond.or(grade)));
    let mk = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    let mut vessel = holding::as_if_owned(s, bbl, 0.0, &d, rec);
    vessel.cost_basis = 0.0;
    vessel.assessed = Some(value::freehold_value(&lp, rec, &s.econ, cond, Some(idx)));
    let p = appraise::holding_value_parts(&lp, rec, &s.econ, &vessel, Some(s.month.0));
    build_bridge(rec, &s.econ, &vessel, s.month.0, bbl, &p, 0.0, 0.0, p.value, crate::month::mark::market_adj(s, rec))
}
/// value.ts buildBridge: the appraisal's steps, small ones folded into "other", and the facts the lines quote. `sales`:
/// what recent buyers paid against the appraisers' read (mark::market_adj), which every other appraisal is times.
#[allow(clippy::too_many_arguments)]
fn build_bridge(rec: &ParcelRecord, e: &Econ, h: &crate::month::holding::HoldView, month: f64, bbl: &str, p: &appraise::ValueParts, leaving_adj: f64, roll_adj: f64, raw_mark: f64, sales: f64) -> Option<Value> {
    use crate::month::holding;
    if !p.building { return None; }
    let mut raw: Vec<(&str, f64)> = Vec::new();
    if p.noi > 0.0 {
        raw.push(("anchor", p.noi / p.capIdx));
        raw.push(("buildingCap", p.noi / p.cap - p.noi / p.capIdx));
        raw.push(("flatsRoll", p.gapF * p.Df - p.gapF / p.cap));
        raw.push(("leaseRoll", p.gapC * p.Dc - p.gapC / p.cap + p.signed));
        raw.push(("vacancy", p.vacN / p.cap - p.vacCost));
    } else {
        raw.push(("stabilised", p.stab));
        raw.push(("flatsRoll", p.gapF * p.Df));
        raw.push(("leaseRoll", p.gapC * p.Dc + p.signed));
        raw.push(("vacancy", -p.vacCost));
    }
    let net = p.marked - p.abate - p.catchUp;
    let operating = max(net, p.runOff);
    let freehold = max(p.floor, operating) + p.tAbPv;
    raw.push(("firstLeaseUp", p.firstUp - p.blended));
    raw.push(("unlet", p.marked + p.works - p.firstUp));
    raw.push(("works", -p.works));
    raw.push(("freeRent", -p.abate));
    raw.push(("catchUp", -p.catchUp));
    // Show the winning alternative only. A negative residual is not land value.
    raw.push(("noResidual", max(0.0, -net)));
    let alternative = if p.runOff > p.floor { "runOff" } else { "landFloor" };
    raw.push((alternative, max(0.0, max(p.runOff, p.floor) - max(0.0, net))));
    raw.push(("taxAbatement", p.tAbPv));
    raw.push(("groundRent", p.value - freehold));
    raw.push(("leaving", leaving_adj));
    raw.push(("rollover", roll_adj));
    let mark = raw_mark * sales;
    raw.push(("sales", mark - raw_mark));
    let (lo, mid, hi) = screens::appraise(bbl, mark);
    // (the steps end on the mark, which is what a lender lends on: buy.rs `appraised`)
    let small = max(1000.0, mark.abs() * 0.005);
    let mut steps: Vec<(&str, f64)> = Vec::new();
    let mut other = 0.0;
    for (k, v) in raw {
        let start = k == "anchor" || k == "stabilised";
        let named = k == "buildingCap";
        if start || (named && v != 0.0) || v.abs() >= small { steps.push((k, v)); } else { other += v; }
    }
    if other.abs() >= 0.5 { steps.push(("other", other)); } else if other != 0.0 { steps[0].1 += other; }
    let res_sf = lots::use_rentable_sf(rec, "multifamily");
    let (mut vs_mkt, mut months) = (Value::Null, Value::Null);
    if res_sf > 0.0 {
        let mk = holding::flats_mark_psf(rec, e, h);
        vs_mkt = n(if mk > 0.0 { holding::flats_roll_psf(rec, e, h) / mk - 1.0 } else { 0.0 });
        let km = 1.0 - crate::fmath::pow(1.0 - holding::roll_terms(rec, e, h, month).flat_k, 1.0 / 12.0);
        if km > 0.0 { months = n(1.0 / km); }
    }
    let sf_tot = h.tenants.iter().fold(0.0, |a, t| a + t.sf.0);
    let walt = if sf_tot > 0.0 { h.tenants.iter().fold(0.0, |a, t| a + ((t.endM.0 - month) / 12.0) * t.sf.0) / sf_tot } else { 0.0 };
    let total = steps.iter().fold(0.0, |a, st| a + st.1);
    Some(json!({
        "steps": steps.iter().map(|(k, v)| json!({ "key": k, "v": n(*v) })).collect::<Vec<_>>(),
        "mark": n(mark), "total": n(total), "band": json!({ "lo": n(lo), "mid": n(mid), "hi": n(hi) }),
        "parts": serde_json::to_value(p).unwrap_or(Value::Null),
        "info": json!({
            "cls": rec.class.as_str(), "occ": n(holding::physical_occ(rec, h)), "stabOcc": n(value::stabilised_occupancy(rec, e)),
            "leases": n(h.tenants.iter().filter(|t| t.defaulted != Some(true)).count() as f64),
            "walt": n(walt), "stabNoi": n(p.cap * p.stab), "flatsVsMkt": vs_mkt, "flatsMonths": months, "repairs": n(p.repairs),
        }),
    }))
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

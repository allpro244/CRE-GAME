//! The player's development actions (dev.ts): the house policy, a building demolished, a capital job started, a
//! site marketed build-to-suit, a shell converted, ground broken; and the Build desk's reads (dev.ts, proforma.ts,
//! capplan.ts, products.ts layoutProduct). (A landmark contested and a variance filed are filings.rs's.)
use serde_json::Value;
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::month::{credit, lots, streetmonth};
use crate::month::tables as T;
use super::{arg, num, Outcome};

fn news(s: &mut GameState, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
}
fn money(x: f64) -> String { crate::month::demand::money(x) }

/// The dev actions this module answers; None for a name it does not know.
/// (A done action's copy carries no noted reserves: action_json clears them, as cloneState does.)
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "setOpsPolicy" => set_ops_policy(s, arg(args, 0), arg(args, 1), arg(args, 2)),
        "demolish" => demolish(s, &super::text(args, 0)),
        "clearAndBuild" => clear_and_build(s, args),
        "clearAndDemolish" => clear_and_demolish(s, &super::text(args, 0)),
        // dev.ts clearBuildToSuit: the offer and the signed terms dropped; TS hands back the state untouched with neither
        "clearBuildToSuit" => {
            let b = super::text(args, 0);
            let had_offer = s.holdings.get(&b).is_some_and(|h| h.btsOffer.is_some());
            let had_prospect = s.btsProspects.as_ref().is_some_and(|x| x.get(&b).is_some());
            if !had_offer && !had_prospect { return Some(Outcome { keep: true, ..Default::default() }); }
            if let Some(h) = s.holdings.get_mut(&b) { h.btsOffer = None; }
            crate::month::devplan::drop_bts_prospect(s, &b);
            Outcome::ok()
        }
        "startDevelopment" => start_development(s, args),
        // ---- read only: the Build desk's reads (dev.ts), each answering `ret` and leaving the state as it was
        "btsTermY" => ret(jn(crate::month::devplan::bts_term_y(arg(args, 0).as_f64()))),
        // (rec, s): the record passed as its bbl
        "demolitionCost" => ret(lots::with_parcels(|p| lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &super::text(args, 0)))
            .map_or(Value::Null, |r| jn(crate::month::value::wreck_cost(r.bldgArea.0, s.econ.costIdx.0)))),
        "designShaped" => ret(Value::Bool(serde_json::from_value::<BuildingDesign>(arg(args, 0).clone()).is_ok_and(|d| design_shaped(&d)))),
        "devFundingNeed" => {
            let pl = arg(args, 0);
            let f = |k: &str| pl.get(k).and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
            let hedge = arg(args, 1).as_f64().unwrap_or(0.0);
            let margin = crate::jsnum::round(f("costTotal") * 0.06);
            ret(serde_json::json!({ "whole": jnum(f("equity") + f("pointsCost") + margin + hedge), "dayOne": jnum(f("equityAtClose") + f("pointsCost") + hedge), "margin": jnum(margin) }))
        }
        "takeoutHedgeRequired" => { let pl = arg(args, 0); let f = |k: &str| pl.get(k).and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
            ret(Value::Bool(f("commitment") > 0.0 && f("ltc") > 0.6 + 1e-9)) }
        "takeoutHedgeCost" => { let pl = arg(args, 0); let f = |k: &str| pl.get(k).and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
            ret(jn(hedge_cost(f("commitment"), f("months"), arg(args, 1).as_str().unwrap_or("")))) }
        "takeoutRead" => ret(takeout_read(arg(args, 0), arg(args, 1), arg(args, 2).as_str().unwrap_or(""))),
        "tierProfit" => ret(jn(tier_profit(arg(args, 0)))),
        // (s, parcels, bbl, plan, reuse): what the scheme would fetch on the day it opens (opening_value)
        "openingValue" => ret(opening_value(s, &super::text(args, 0), arg(args, 1), arg(args, 2).as_bool() == Some(true)).unwrap_or(Value::Null)),
        "siteDebtAtGroundbreak" => {
            let (due, balance, penalty, lender) = site_debt(s, &super::text(args, 0));
            let mut o = serde_json::json!({ "due": jnum(due), "balance": jnum(balance), "penalty": jnum(penalty) });
            if let Some(l) = lender { o["lender"] = Value::String(l); }
            ret(o)
        }
        "groundbreakPurse" => {
            let bbl = super::text(args, 0);
            let (total, fund, closed) = lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                let mut dv = streetmonth::DeskViews::new(p);
                groundbreak_purse(s, &mut dv, p, &mut snap, &bbl)
            });
            ret(serde_json::json!({ "total": jnum(total), "fund": fund, "closed": closed }))
        }
        "adaptiveReuseEligibility" => {
            let (whys, occ) = lots::with_parcels(|p| reuse_whys(s, p, &super::text(args, 0)));
            let mut o = serde_json::Map::new();
            o.insert("ok".into(), Value::Bool(whys.is_empty()));
            if let Some(w) = whys.first() { o.insert("why".into(), Value::String(w.1.clone())); }
            o.insert("whys".into(), Value::Array(whys.iter().map(|(k, t)| serde_json::json!({ "key": k, "text": t })).collect()));
            if let Some(x) = occ { o.insert("occupancy".into(), jnum(x)); }
            ret(Value::Object(o))
        }
        // (rec, k): the grades a part may be replaced at; the record passed as its bbl
        "partGrades" => {
            let k = super::text(args, 1);
            ret(lots::with_parcels(|p| lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &super::text(args, 0)))
                .and_then(|r| crate::month::parts::PART_IDS.iter().position(|x| *x == k).map(|i| part_grades(&r, i)))
                .map_or(Value::Null, |g| Value::Array(g.into_iter().map(|(spec, label, same)| serde_json::json!({ "spec": jn(spec), "label": label, "same": same })).collect())))
        }
        // (rec, s, p, grade): the job (a PROGRAMS entry, read by its id) at its grade or the part's
        "programCost" => {
            let id = arg(args, 1).get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let grade = arg(args, 2).as_f64();
            ret(lots::with_parcels(|p| lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &super::text(args, 0))).and_then(|r| {
                let &(id, _, part) = PROGRAMS.iter().find(|x| x.0 == id)?;
                let psf = T::PROGRAMS.iter().find(|x| x.0 == id)?.1;
                Some(jn(crate::jsnum::round(crate::month::dealview::program_area(&r, id) * psf * crate::month::dealview::spec_cost_mult(grade.unwrap_or_else(|| crate::month::parts::part_spec(&r, part))) * s.econ.costIdx.0)))
            }).unwrap_or(Value::Null))
        }
        // (rec, s, h, p, grade): the job's effect on a held building (the record and the holding passed as its bbl)
        "programEffect" => {
            let b = super::text(args, 0);
            let id = arg(args, 1).get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let grade = arg(args, 2).as_f64();
            ret(lots::with_parcels(|p| {
                let rec = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &b)?;
                let h = s.holdings.get(&b)?;
                let &(id, _, part) = PROGRAMS.iter().find(|x| x.0 == id)?;
                Some(program_effect(s, &rec, h, id, part, grade))
            }).unwrap_or(Value::Null))
        }
        // (s, parcels, bbl, plan, use): would anybody in this town build the plan (the desk's verdict), and the margin bar
        "townBuilderRead" => {
            let pl = arg(args, 1).clone();
            let use_ = super::text(args, 2);
            let f = |k: &str| pl.get(k).and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
            let up = pl.get("upkeep").map(|u| { let g = |k: &str| u.get(k).and_then(|v| v.as_f64()).unwrap_or(f64::NAN); crate::month::firmplans::Upkeep { lease_share: g("leaseShare"), load: g("load"), loc_g: g("locG") } });
            let sp = crate::month::streetread::StartPlan { yield_on_cost: f("yieldOnCost"), exit_cap: f("exitCap"), months: f("months"), sf: f("sf"), tax_load_pct: f("taxLoadPct"), upkeep: up };
            let stretch = equity_stretch_peek(s);
            let financeable = f("ltcMax") > 0.0 && f("commitment") > 0.0;
            let (h, who) = lots::with_parcels(|p| { let town = crate::month::maturities::Town::new(s, p); crate::month::streetread::street_read(s, &town, &sp, &use_, financeable, true, Some(stretch)) });
            let m = crate::land::value::DEV_MARGIN;
            let vc = f("yieldOnCost") / crate::jsnum::max(1e-6, f("exitCap") * (1.0 + m)) * (1.0 + m);
            ret(serde_json::json!({ "h": jn(h), "who": who, "vc": jn(vc) }))
        }
        // ---- proforma.ts: the desk's massing and programme reads (a record passed as its bbl)
        "dominantOf" => ret(Value::String(dominant_of_arg().into())),
        "farMaxFor" => ret(rec_arg(s, args, 0).map_or(Value::Null, |r| jn(far_max_for(&r)))),
        "gradesCostMult" => ret(serde_json::from_value::<BuildGrades>(arg(args, 0).clone()).map_or(Value::Null, |g| jn(crate::month::devplan::grades_cost_mult(&g)))),
        "specCostMult" => ret(jn(crate::month::dealview::spec_cost_mult(num(args, 0)))),
        // (e, u, ownSf, preLet, vac, ahead = true): the state's econ, as the interface passes it
        "leaseUpMonthsOf" => ret(jn(crate::month::econ::lease_up_months_of(&s.econ, &super::text(args, 1), num(args, 2), num(args, 3), num(args, 4), arg(args, 5).as_bool().unwrap_or(true)))),
        "maxCoverageFor" => ret(jn(max_coverage_for(&super::text(args, 0), super::ordered_mix(1, &[]).as_ref()))),
        "maxFloorsFor" => { let (c, u) = (num(args, 1), arg(args, 2).as_str().map(String::from)); ret(rec_arg(s, args, 0).map_or(Value::Null, |r| jn(max_floors_for(&r, c, u.as_deref())))) }
        // the height each use pays best at on the lot, started now, None where it cannot be built (a mixed building's: its flats')
        "bestFloors" => { let u = arg(args, 1).as_str().map_or(crate::land::MIXED, |u| class_ix(u).unwrap_or(crate::land::market::MULTIFAMILY)); ret(rec_arg(s, args, 0).and_then(|r| {
            let (kr, mk) = crate::month::land::rec_of(&r, &s.econ).zip(crate::month::land::market_kept(&s.econ))?;
            crate::land::best_heights(&kr, &crate::land::Ctx::new(&mk)).get(u.min(3)).copied().flatten()
        }).map_or(Value::Null, jn)) }
        "zoningEnvelope" => {
            let u = super::text(args, 1);
            ret(rec_arg(s, args, 0).map_or(Value::Null, |r| {
                let lo = crate::jsnum::round(crate::land::value::MIN_COVERAGE * 100.0) as i64;
                let mut i = crate::jsnum::round(max_coverage_for(&u, None) * 100.0) as i64;
                let mut out = Vec::new();
                while i >= lo { let c = i as f64 / 100.0; out.push(serde_json::json!({ "c": jn(c), "f": jn(max_floors_for(&r, c, Some(&u))) })); i -= 1; }
                Value::Array(out)
            }))
        }
        // ---- capplan.ts: the capital plan's reads (a record and the holding passed as its bbl; `gav` is not read)
        "capRead" => ret(rec_arg(s, args, 0).map_or(Value::Null, |r| cap_read(s, &r, num(args, 1)))),
        "capPaths" | "programRows" | "partSchedule" => {
            let b = super::text(args, 0);
            let years = arg(args, 2).as_f64().unwrap_or(10.0);
            ret(match (rec_arg(s, args, 0), s.holdings.get(&b)) {
                (Some(r), Some(h)) => match name {
                    "capPaths" => Value::Array([0usize, 1].iter().map(|&pl| cap_path(s, &r, h, pl, years, None)).collect()),
                    "programRows" => program_rows(s, &r, h, years),
                    _ => part_schedule(s, &r, h, years),
                },
                _ => Value::Null,
            })
        }
        // products.ts layoutProduct(p, lotSf, coverage): the product (read by its key) laid out on a lot of that size
        "layoutProduct" => {
            let key = arg(args, 0).get("key").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let site = crate::land::products::index_of(&key).and_then(|i| crate::land::products::layout(&crate::land::products::PRODUCTS[i], num(args, 1), arg(args, 2).as_f64()));
            ret(site.map_or(Value::Null, |x| serde_json::json!({ "gsf": jn(x.gsf), "coverage": jn(x.coverage), "pavedSf": jn(x.paved_sf), "parkingSf": jn(x.parking_sf),
                "courtSf": jn(x.court_sf), "openSf": jn(x.open_sf), "excessSf": jn(x.excess_sf), "stalls": jn(x.stalls), "doors": jn(x.doors) })))
        }
        "cityValueToReplacement" => ret(jn(city_value_to_replacement(&s.econ))),
        // no zoning: no programme is barred (value.ts zoneUseBar)
        "reuseZoneBar" => ret(Value::Null),
        // (econ, k): the econ's cost index
        "classBuildCostPsf" => {
            let k = super::text(args, 1);
            let ci = arg(args, 0).get("costIdx").and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
            ret(jn(class_build_cost_psf(ci, &k)))
        }
        // (econ, k): the same foot, by what it pays for, and its cost at each height
        "buildCostRead" => {
            let (e, k) = (arg(args, 0), super::text(args, 1));
            let of = |x: &str| e.get(x).and_then(|v| v.as_f64());
            ret(build_cost_read(of("costIdx").unwrap_or(f64::NAN), of("costInputIdx"), &k))
        }
        // (mix, costTotal): the mix in its written order
        "constructionQuotes" => {
            let mix = super::ordered_mix(0, &[]).unwrap_or_default();
            let qs = crate::month::devdesk::construction_quotes(s, &crate::month::devdesk::asker(s, Some(crate::month::devdesk::YOU)), &mix, num(args, 1));
            ret(Value::Array(qs.iter().map(|q| { let mut o = serde_json::json!({ "lender": q.lender, "ratePct": jnum(q.rate_pct), "ltcMax": jnum(q.ltc_max), "points": jnum(q.points), "open": q.open });
                if let Some(w) = &q.why { o["why"] = Value::String(w.clone()); } o }).collect()))
        }
        // (bbl, half): the half-built job a listing carries
        "takeoverEquityNeed" => {
            let half: Option<ListingHalfBuilt> = serde_json::from_value(arg(args, 1).clone()).ok();
            ret(half.map_or(Value::Null, |h| jn(lots::with_parcels(|p| crate::month::takeover::takeover_equity_need(s, p, &super::text(args, 0), &h)))))
        }
        // (bbl, target, customMix): the conversion priced on the shell's value, where the deed may be converted
        "planAdaptiveReuse" => {
            let bbl = super::text(args, 0);
            let target = match arg(args, 1).as_str() { Some("mixed") => "mixed", _ => "multifamily" };
            let mix = super::ordered_mix(2, &[]);
            ret(lots::with_parcels(|p| {
                // (a loan, a sale or tenants bar the start, not the study: only a building that can never be converted has none)
                if reuse_whys(s, p, &bbl).0.iter().any(|w| w.0 == "never") { return Value::Null; }
                let h = s.holdings.get(&bbl).unwrap().clone();
                let mut snap = lots::TownSnap::new(s, p);
                let mut dv = streetmonth::DeskViews::new(p);
                let opp = credit::owned_holding_value(s, &mut dv, p, &mut snap, &h);
                // the whole plan, as planDevelopment answers it: the study beside it reads its rents, costs and cap rate
                let of = [Value::String(bbl.clone()), Value::String("mixed".into())];
                crate::month::devplan::plan_reuse_at(s, p, &bbl, opp, target, mix.as_ref(), Some(crate::month::devdesk::YOU)).map_or(Value::Null, |x| plan_whole_json(s, &of, &x))
            }))
        }
        // read only: the desk's plan (the fields Rust's plan carries, under DevPlan's names)
        "planDevelopment" => Outcome { ret: Some(lots::with_parcels(|p| plan_development_q(s, p, args))), ..Default::default() },
        "startAdaptiveReuse" | "clearAndConvert" => {
            let target = match arg(args, 1).as_str() { Some("mixed") => "mixed", _ => "multifamily" };
            let mix = super::ordered_mix(2, &[]);
            (if name == "clearAndConvert" { clear_and_convert } else { start_adaptive_reuse })(s, &super::text(args, 0), target, mix.as_ref())
        }
        "proposeBuildToSuit" => propose_build_to_suit(s, &super::text(args, 0), &super::text(args, 1), num(args, 2), arg(args, 3).as_f64().unwrap_or(0.62), arg(args, 4).as_f64()),
        // startPrograms(s, parcels, bbl, jobs: { id, grade }[]): several parts at once, all or none
        "startPrograms" => {
            let jobs: Vec<(String, Option<f64>)> = arg(args, 1).as_array().into_iter().flatten().map(|j| (super::text(std::slice::from_ref(&j["id"]), 0), j["grade"].as_f64())).collect();
            start_programs(s, &super::text(args, 0), &jobs)
        }
        "startProgram" => start_program(s, &super::text(args, 0), &super::text(args, 1), arg(args, 2).as_f64()),
        _ => return None,
    })
}

/// value.ts askPctOfStance
fn ask_pct_of_stance(stance: Option<f64>) -> f64 { crate::jsnum::round(stance.unwrap_or(0.0) * T::ASK_STEP * 100.0) }
/// value.ts askStanceOfPct
fn ask_stance_of_pct(pct: f64) -> f64 {
    let p = if pct.is_finite() { crate::jsnum::max(T::ASK_MIN_PCT, crate::jsnum::round(pct)) } else { 0.0 };
    p / (T::ASK_STEP * 100.0)
}

/// dev.ts setOpsPolicy: the house policy, and (unless `applyToBook` is false) every deed but a leased fee run by it.
/// A setting the player gave a building of its own stays: only what still stood at the old policy moves, each of the three on its own.
/// `exceptions`: those too.
pub fn set_ops_policy(s: &mut GameState, ops: &Value, apply: &Value, exceptions: &Value) -> Outcome {
    let Ok(ops) = serde_json::from_value::<GameStateOpsPolicy>(ops.clone()) else { return Outcome::err("setOpsPolicy: no policy") };
    // `applyToBook = true`: an argument left out is true, any other read as JavaScript reads it
    let apply = match apply { Value::Null => true, Value::Bool(b) => *b, Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0), Value::String(t) => !t.is_empty(), _ => true };
    let every = exceptions.as_bool() == Some(true);
    let was = s.opsPolicy.replace(ops.clone());
    if apply {
        let old_ask = ask_pct_of_stance(was.as_ref().and_then(|o| o.stance).map(|v| v.0));
        let (old_service, old_plan) = was.as_ref().map_or((0.0, 1.0), |o| (o.service.0, o.plan.0));
        let st = ask_stance_of_pct(ask_pct_of_stance(ops.stance.map(|v| v.0)));
        for (_, h) in s.holdings.0.iter_mut() {
            if h.groundLeased == Some(true) { continue; }
            let on_ask = ask_pct_of_stance(h.stance.map(|v| v.0)) == old_ask && h.stanceBy.iter().flat_map(|m| m.0.iter()).all(|(_, v)| ask_pct_of_stance(Some(v.0)) == old_ask);
            if every || on_ask {
                crate::month::leasedesk::ask_changes(h);
                h.stance = Some(JsNum(st)); h.stanceBy = None;
            }
            if every || h.service.map_or(0.0, |v| v.0) == old_service { h.service = Some(ops.service); }
            if every || h.plan.map_or(1.0, |v| v.0) == old_plan { h.plan = Some(ops.plan); }
        }
        // types.ts serviceSpec / planSpec labels
        let service = match ops.service.0 { x if x == -1.0 => "lean", x if x == 1.0 => "institutional", _ => "market" };
        let plan = if ops.plan.0 == 0.0 { "deferred" } else { "maintained" };
        let ask = if st > 0.0 { "push rents" } else if st < 0.0 { "fill space" } else { "market rents" };
        news(s, format!("House policy: {ask}, {service} service, upkeep {plan}. {}", if every { "Applies to all your buildings from this month." } else { "Buildings you set apart keep their own." }));
    }
    Outcome::ok()
}



/// WHAT NO MONEY REMOVES: why this building can never come down, or not yet. Its loans and its tenants are not among them
/// (`clear_building` pays those off).
fn raze_bar(s: &GameState, rec: &ParcelRecord, bbl: &str) -> Option<String> {
    let h = s.holdings.get(bbl)?;
    if h.groundLeased == Some(true) || s.groundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) {
        return Some("The tenant who leases your land controls this building, so you cannot demolish it.".into());
    }
    if let Some(why) = super::consent_for(s, Some(h), super::Consent::Redevelop) { return Some(why); }
    if h.groundRentOut.is_some() { return Some("You sold the land under this building. Buy the land back first.".into()); }
    if rec.class == AssetClass::Land || rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { return Some("No building to demolish.".into()); }
    if s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) { return Some("This is a historic landmark. It cannot be demolished unless an attorney gets the landmark lifted.".into()); }
    if let Some(v) = s.landmarkCalendar.as_ref().and_then(|l| l.get(bbl)) { return Some(format!("The city votes in {} on making this a historic landmark. No demolition until then.", crate::month::econ::month_label(v.voteM.0))); }
    if s.developments.get(bbl).is_some() { return Some("Construction is already underway.".into()); }
    crate::month::sales::under_contract(s, bbl)
}
/// How much of a building is let: over a fifth, its tenants are bought out before it comes down or is converted.
fn let_share(rec: &ParcelRecord, h: &Holding) -> f64 {
    (h.tenants.iter().fold(0.0, |a, t| a + t.sf.0) + lots::use_rentable_sf(rec, "multifamily") * h.occ.map_or(0.0, |v| v.0)) / crate::jsnum::max(1.0, lots::rentable_sf(rec))
}

/// A BUILDING FREED FOR WHAT COMES NEXT, IN ONE PRESS: out of the portfolio facility, its loans paid off, its tenants bought
/// out where more than a fifth of it is let. Each is the action you would press yourself, at its own charges and with its own
/// refusals. A refusal part way leaves the state half done: the caller puts it back.
pub(super) fn clear_building(s: &mut GameState, bbl: &str) -> Result<(), String> {
    let step = |o: Outcome| o.err.map_or(Ok(()), Err);
    if let Some(f) = s.facility.as_ref().filter(|f| f.bbls.iter().any(|b| b == bbl)) {
        // (the lender keeps no facility on fewer than two buildings: the last ones go when its whole balance is repaid)
        let (n, bal) = (f.bbls.len(), f.balance.0);
        step(if n <= 2 && bal > 0.0 { super::debt::repay_facility(s, bal, true) } else { super::debt::release_from_facility(s, bbl) })?;
    }
    let Some(h) = s.holdings.get(bbl) else { return Err("You don't own that.".into()) };
    if h.loan.val().is_some() { step(super::debt::pay_off_loan(s, bbl))?; }
    else if h.mezz.as_ref().and_then(|m| m.val()).is_some_and(|m| m.balance.0 > 0.0) { step(super::debt::pay_off_mezz(s, bbl))?; }
    let full = lots::with_parcels(|p| lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl)).is_some_and(|rec| s.holdings.get(bbl).is_some_and(|h| let_share(&rec, h) > 0.2));
    if full { step(super::leasing::buy_out_leases(s, bbl))?; }
    Ok(())
}
/// The building cleared, then `then` done to it; any refusal along the way and nothing happened.
pub(super) fn cleared_then(s: &mut GameState, bbl: &str, then: impl FnOnce(&mut GameState) -> Outcome) -> Outcome {
    let before = s.clone();
    let o = match clear_building(s, bbl) { Ok(()) => then(s), Err(e) => Outcome::err(e) };
    if o.err.is_some() { *s = before; }
    o
}
/// Everything between you and an empty lot, paid and done in one press.
pub fn clear_and_demolish(s: &mut GameState, bbl: &str) -> Outcome {
    let bar = lots::with_parcels(|p| lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl)).and_then(|rec| raze_bar(s, &rec, bbl));
    if let Some(why) = bar { return Outcome::err(why); }
    cleared_then(s, bbl, |s| demolish(s, bbl))
}
/// The same, and ground broken on the new building (`args` are startDevelopment's own).
fn clear_and_build(s: &mut GameState, args: &[Value]) -> Outcome {
    let bbl = super::text(args, 0);
    let before = s.clone();
    let mut o = clear_and_demolish(s, &bbl);
    if o.err.is_none() { o = start_development(s, args); }
    if o.err.is_some() { *s = before; }
    o
}
/// The same, and the conversion started in it.
fn clear_and_convert(s: &mut GameState, bbl: &str, target: &str, mix: Option<&JsMap<JsNum>>) -> Outcome {
    // (what money does not remove is said first, not a bill it would not help to pay)
    let bar = lots::with_parcels(|p| reuse_whys(s, p, bbl)).0.into_iter().find(|w| !matches!(w.0, "loan" | "facility" | "let"));
    if let Some((_, why)) = bar { return Outcome::err(why); }
    cleared_then(s, bbl, |s| start_adaptive_reuse(s, bbl, target, mix))
}

/// dev.ts demolish (withinAdvanceCap over demolishUncapped): the building taken down to a vacant site, the wrecking
/// paid from cash and the line, the tenants' deposits handed back.
pub fn demolish(s: &mut GameState, bbl: &str) -> Outcome {
    let before = s.clone();
    let o = lots::with_parcels(|p| demolish_uncapped(s, p, bbl));
    if o.err.is_none() {
        if let Some(why) = super::advance_cap_refusal(&before, s) { return Outcome::err(why); }
    }
    o
}
fn demolish_uncapped(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Outcome {
    let mut snap = lots::TownSnap::new(s, p);
    let rec = lots::resolve_rec(p, s, &mut snap, bbl);
    let (Some(h), Some(rec)) = (s.holdings.get(bbl), rec) else { return Outcome::err("You don't own that.") };
    if let Some(why) = raze_bar(s, &rec, bbl) { return Outcome::err(why); }
    if h.loan.val().is_some() || h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0) > 0.0 { return Outcome::err("Pay off the mortgage before demolishing."); }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) { return Outcome::err("Release this building from the portfolio facility first."); }
    let leased = let_share(&rec, h);
    if leased > 0.2 {
        return Outcome::err(format!("The building is {}% leased, max 20% to demolish. Halt leasing and let leases expire, or buy them out (Leasing).", crate::fmt::to_fixed(100.0 * leased, 1)));
    }
    let cost = crate::month::value::wreck_cost(rec.bldgArea.0, s.econ.costIdx.0);
    let was = s.cash.0;
    let mut dv = streetmonth::DeskViews::new(p);
    let total = credit::fundable_on(s, &mut dv, p, &mut snap, true, bbl);
    if total < cost { return Outcome::err(format!("Demolition costs {}; available {} ({}).", money(cost), money(total), credit::pot_words(s, &mut dv, p, &mut snap, bbl))); }
    credit::fund_and_book(s, &mut dv, p, &mut snap, cost, "capex", true, Some(bbl));
    crate::month::citygrowth::retire_building(s, &rec);
    s.built.set(bbl, BuiltOverride { class: BuiltClassOrLand::from_js("land").unwrap(), design: None, mix: None, bldgArea: JsNum(0.0), floors: JsNum(0.0), buildSpec: None,
        yearBuilt: JsNum(0.0), suites: None, cov: None, product: None, draw: None, anchors: None, house: None, net: None, shell: None });
    let dep = crate::month::deedexit::deposits_on(s.holdings.get(bbl).unwrap());
    crate::month::signing::move_deposit(s, bbl, -dep);
    if let Err(e) = credit::settle_short(s, p, was) { return Outcome::err(e); }
    let m = s.month;
    let nh = s.holdings.get_mut(bbl).unwrap();
    nh.tenants.clear();
    nh.occ = None; nh.makeReady = None; nh.deliveredM = None; nh.shellSf = None; nh.leasingHold = None;
    nh.condition = Condition::Standard;
    nh.lastCapM = Some(m);
    s.lois.retain(|l| l.bbl != bbl);
    crate::month::groundlease::restrike_appraisal(s, &mut dv, p, bbl);
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text: format!("Demolished · {} · {}. The lot is now vacant land.", rec.address, money(cost)), bbl: None, why: None, lease: None });
    Outcome::ok()
}

/// dev.ts PROGRAMS: (id, label, part index: 0 roof, 1 facade, 2 mech, 3 lobby).
const PROGRAMS: [(&str, &str, usize); 4] = [("roof", "Roof", 0), ("facade", "Facade", 1), ("systems", "Systems", 2), ("lobby", "Lobby", 3)];
/// value.ts buildTier(spec).label
fn tier_label(spec: f64) -> &'static str {
    match crate::month::playerquote::build_tier(spec) { "value" => "Value", "premium" => "Premium", "trophy" => "Trophy", _ => "Standard" }
}
/// dev.ts partGrades: the part's own grade (like for like) and the build tiers one step down and up, as (spec, label,
/// like for like).
fn part_grades(rec: &ParcelRecord, part: usize) -> Vec<(f64, &'static str, bool)> {
    let now = crate::month::parts::part_spec(rec, part);
    let key = crate::month::playerquote::build_tier(now);
    let i = T::BUILD_TIERS.iter().position(|t| t.0 == key).unwrap() as i64;
    let mut out = vec![(now, tier_label(now), true)];
    for j in [i - 1, i + 1] {
        if let Some(t) = (j >= 0).then(|| T::BUILD_TIERS.get(j as usize)).flatten() { if (t.1 - now).abs() > 1e-9 { out.push((t.1, tier_label(t.1), false)); } }
    }
    out
}
/// dev.ts gradeFor: the grade a job may be done at (one step from the part's own), or None for like for like.
fn grade_for(rec: &ParcelRecord, part: usize, grade: Option<f64>) -> Option<f64> {
    let grade = grade?;
    let now = crate::month::parts::part_spec(rec, part);
    let key = crate::month::playerquote::build_tier(now);
    let i = T::BUILD_TIERS.iter().position(|t| t.0 == key).unwrap() as i64;
    let mut out = vec![(now, true)];
    for j in [i - 1, i + 1] {
        if let Some(t) = (j >= 0).then(|| T::BUILD_TIERS.get(j as usize)).flatten() { if (t.1 - now).abs() > 1e-9 { out.push((t.1, false)); } }
    }
    out.into_iter().find(|x| (x.0 - grade).abs() < 1e-9).filter(|x| !x.1).map(|x| x.0)
}

/// dev.ts startProgram (withinAdvanceCap over startProgramUncapped): a job on one part, like for like or one grade
/// up or down, paid through the ledger now and done in its months.
pub fn start_program(s: &mut GameState, bbl: &str, id: &str, grade: Option<f64>) -> Outcome { start_programs(s, bbl, &[(id.to_string(), grade)]) }
/// Several parts' jobs side by side, each at its own full price: all of them, or none.
fn start_programs(s: &mut GameState, bbl: &str, jobs: &[(String, Option<f64>)]) -> Outcome {
    let before = s.clone();
    if jobs.is_empty() { return Outcome::err("No such program."); }
    for (id, grade) in jobs {
        let o = lots::with_parcels(|p| start_program_uncapped(s, p, bbl, id, *grade));
        if o.err.is_some() { return o; }
    }
    if let Some(why) = super::advance_cap_refusal(&before, s) { return Outcome::err(why); }
    Outcome::ok()
}
fn start_program_uncapped(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, id: &str, grade: Option<f64>) -> Outcome {
    use crate::month::{dealview, parts};
    let mut snap = lots::TownSnap::new(s, p);
    let rec = lots::resolve_rec(p, s, &mut snap, bbl);
    let prog = PROGRAMS.iter().find(|x| x.0 == id);
    let (Some(h), Some(rec), Some(&(id, label, part))) = (s.holdings.get(bbl), rec, prog) else { return Outcome::err("No such program.") };
    let g = grade_for(&rec, part, grade);
    if let Some(gr) = grade { if g.is_none() && (gr - parts::part_spec(&rec, part)).abs() > 1e-9 { return Outcome::err("A part is replaced like for like or one grade up or down."); } }
    // programRefusal
    if h.groundLeased == Some(true) || s.groundLeases.as_ref().is_some_and(|x| x.get(bbl).is_some()) { return Outcome::err("The tenant who leases your land controls this building and its upkeep."); }
    if rec.class == AssetClass::Land || rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { return Outcome::err("Nothing to improve on a vacant lot."); }
    if let Some(why) = super::consent_for(s, Some(h), super::Consent::Redevelop) { return Outcome::err(why); }
    if h.renovatingUntilM.is_some() { return Outcome::err("A renovation is already under way here."); }
    if parts::jobs_on(h).any(|x| x.id == id) { return Outcome::err(format!("{label} work is already under way here.")); }
    let now = parts::parts_now(&rec, h, s.month.0);
    if g.is_none() && now[part] >= parts::part_new(&rec, s.month.0, part) - 0.005 { return Outcome::err(format!("The {} here is already in new condition.", label.to_lowercase())); }
    let cost_psf = T::PROGRAMS.iter().find(|x| x.0 == id).map(|x| (x.1, x.2)).unwrap();
    let cost = crate::jsnum::round(dealview::program_area(&rec, id) * cost_psf.0 * dealview::spec_cost_mult(g.unwrap_or_else(|| parts::part_spec(&rec, part))) * s.econ.costIdx.0);
    let mut dv = streetmonth::DeskViews::new(p);
    let total = credit::fundable_on(s, &mut dv, p, &mut snap, true, bbl);
    if total < cost { return Outcome::err(format!("{label} costs {}; available {} ({}).", money(cost), money(total), credit::pot_words(s, &mut dv, p, &mut snap, bbl))); }
    // beginProgram
    credit::fund_and_book(s, &mut dv, p, &mut snap, cost, "capex", true, Some(bbl));
    crate::month::devmonth::capitalize_part(s, bbl, label, cost);
    let until = s.month.0 + cost_psf.1;
    parts::start_job(s.holdings.get_mut(bbl).unwrap(), HoldingProgram { id: id.into(), untilM: JsNum(until), grade: g.map(JsNum) });
    let at = g.map_or(String::new(), |g| format!(" to {}", tier_label(g)));
    news(s, format!("{label}{at} started · {} · {}.", rec.address, money(cost)));
    Outcome::ok()
}

/// dev.ts proposeBuildToSuit: the site marketed to an office, anchor-retail or industrial user at a scheme and a term.
pub fn propose_build_to_suit(s: &mut GameState, bbl: &str, use_: &str, floors: f64, coverage: f64, term: Option<f64>) -> Outcome {
    let term_y = crate::month::devplan::bts_term_y(term);
    if !matches!(use_, "office" | "retail" | "industrial") { return Outcome::err("Build-to-suit is for office HQ, anchor retail or industrial users."); }
    let Some(h) = s.holdings.get(bbl) else { return Outcome::err("Buy the site before marketing a build-to-suit.") };
    if s.developments.get(bbl).is_some() { return Outcome::err("Construction is already under way."); }
    if s.btsProspects.as_ref().is_some_and(|x| x.get(bbl).is_some()) { return Outcome::err("A tenant has already signed build-to-suit terms here. Build for it, or go back to building on spec first."); }
    if let Some(why) = crate::month::sales::under_contract(s, bbl) { return Outcome::err(why); }
    if s.groundLeases.as_ref().is_some_and(|x| x.get(bbl).is_some()) { return Outcome::err("That lot is on a ground lease. Only its tenant can build there."); }
    if s.merged.as_ref().is_some_and(|x| x.get(bbl).is_some()) { return Outcome::err("That lot is part of a larger assembled site. Market the whole site."); }
    lots::with_parcels(|p| {
        let rec = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl);
        let Some(rec) = rec.filter(|r| r.class == AssetClass::Land && !(r.bldgArea.0 > 0.0)) else { return Outcome::err("Build-to-suit needs a vacant lot.") };
        let _ = rec;
        let ask = crate::month::devplan::Ask { by: Some(crate::month::devdesk::YOU.into()), use_: use_.into(), floors, coverage, cost_mult: None, bts: None, land_basis: None, lead_m: 0.0, ltc_wanted: None, product: None, spec: 0.5, grades: None, mix: None, shell: false, player: None };
        let Some(plan) = crate::month::devplan::plan_development(s, p, bbl, &ask) else { return Outcome::err("That building does not fit this site. Change the floors or the lot coverage.") };
        let m = s.month;
        let h = s.holdings.get_mut(bbl).unwrap();
        // (one offer on the land at a time: this one takes the ground lease offer's place)
        h.groundOffer = None;
        let prev = h.btsOffer.take();
        let same = prev.as_ref().is_some_and(|x| x.r#use.as_str() == use_ && x.floors.0 == plan.floors && (x.coverage.0 - coverage).abs() < 0.001
            && crate::month::devplan::bts_term_y(x.termY.map(|v| v.0)) == term_y);
        let prev = prev.filter(|_| same);
        h.btsOffer = Some(HoldingBtsOffer { r#use: BuiltClass::from_js(use_).unwrap(), floors: JsNum(plan.floors), coverage: JsNum(coverage), termY: Some(JsNum(term_y)),
            sinceM: prev.as_ref().map_or(m, |x| x.sinceM), lastWalk: prev.and_then(|x| x.lastWalk), lookAcc: None });
        Outcome { msg: Some(if same { "Still listed. No tenant has signed yet.".into() } else {
            format!("Build-to-suit listed · {}-floor {use_} · {} sf · {}-year term.", crate::fmt::number_to_string(plan.floors), crate::fmt::to_locale_string(crate::jsnum::round(plan.sf)), crate::fmt::number_to_string(term_y))
        }), ..Default::default() }
    })
}

// ---- breaking ground: the purse, the cheque, what was said (dev.ts)

/// The last month a job may start on a lot the live fund owns, or owns with you: the end of its buying years. None for a
/// lot with no fund in it.
pub(crate) fn fund_starts_by(s: &GameState, h: &Holding) -> Option<f64> {
    if h.fundOwned != Some(true) && !(crate::month::fund::co_share_on(s, h) > 0.0) { return None; }
    s.fund.as_ref().and_then(|f| f.val()).filter(|f| f.settled != Some(true)).map(|f| f.investEndM.0)
}
/// dev.ts groundbreakPurse: whose money breaks ground on the deed and how much of it there is: (total, the fund's
/// purse, why it is closed).
fn groundbreak_purse(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> (f64, bool, Option<String>) {
    let h = s.holdings.get(bbl).cloned();
    let co = h.as_ref().map_or(0.0, |h| crate::month::fund::co_share_on(s, h));
    let fund = s.fund.as_ref().and_then(|f| f.val()).cloned();
    if co > 0.0 {
        if let Some(fv) = &fund {
            let closed = (s.month.0 > fv.investEndM.0).then(|| "Your fund co-owns this lot and its investment period is over. It cannot start a new job.".to_string());
            let fund_purse = crate::jsnum::max(0.0, fv.cash.0) + crate::jsnum::max(0.0, fv.uncalled.0);
            let own = credit::fundable_now(s, dv, p, snap, true);
            return (crate::jsnum::max(0.0, crate::jsnum::min(own / (1.0 - co), fund_purse / co)), false, closed);
        }
    }
    let is_fund = h.as_ref().is_some_and(|h| matches!(crate::month::sale::vehicle_of(s, h), Some(crate::month::sale::Vehicle::Fund)));
    match fund.filter(|_| is_fund) {
        None => (credit::fundable_now(s, dv, p, snap, true), false, None),
        Some(f) => {
            let closed = (s.month.0 > f.investEndM.0).then(|| "The fund's investment period is over. It can finish and run what it owns, but it cannot start a new job.".to_string());
            (crate::jsnum::max(0.0, f.cash.0) + crate::jsnum::max(0.0, f.uncalled.0), true, closed)
        }
    }
}
/// dev.ts payFromPurse (a "dev" cheque): the sponsor's cash then the line, or the vehicle's cash then a call.
fn pay_from_purse(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str, amt: f64, vehicle: bool) {
    if !(amt > 0.0) { return; }
    if !vehicle { credit::fund_and_book(s, dv, p, snap, amt, "dev", true, Some(bbl)); return; }
    crate::month::signing::vehicle_pay(s, amt, "build");
    crate::month::fund::log_books_deed(s, "dev", amt, bbl, true);
}

/// yourStudy.ts yourProForma, on the plan's per-use lines (devplan::use_lines) and the income a signed lease holds
/// beyond the market part (`contract_noi`: none on a conversion): (noi, value, yoc, profit), or None where the study
/// lacks a rent, its months or its cap.
fn your_pro_forma(plan: &crate::month::devplan::Plan, lines: &[(&'static str, f64, f64, f64)], g: &YourStudy, contract_noi: f64) -> Option<(f64, f64, f64, f64)> {
    if plan.built.is_none() { return None; }
    let rent = |u: &str| g.rent.as_ref().and_then(|r| r.get(u)).map(|v| v.0);
    if lines.iter().any(|l| !(rent(l.0).unwrap_or(f64::NAN) > 0.0)) { return None; }
    let lease_up_m = g.leaseUpM.map_or(f64::NAN, |v| v.0);
    let cap = g.cap.map_or(f64::NAN, |v| v.0);
    if !(lease_up_m >= 0.0) || !(cap > 0.0) { return None; }
    let (mut mkt, mut lost_yr) = (0.0, 0.0);
    for &(u, sf, opex, recovery) in lines {
        // vacOf: the study's, else the lender's floor (100 - defaultLeasedPct)
        let vac = match g.vac.as_ref().and_then(|v| v.get(u)) { Some(v) if v.0 >= 0.0 => v.0, _ => 100.0 - crate::jsnum::round((1.0 - 0.05) * 1000.0) / 10.0 };
        let occ = crate::jsnum::max(0.0, crate::jsnum::min(1.0, 1.0 - vac / 100.0));
        let gpr = sf * rent(u).unwrap();
        let r = gpr * occ;
        let recovered = opex * occ * recovery;
        let egi = r + recovered;
        let noi = egi - opex - egi * T::MGMT_FEE;
        mkt += noi;
        lost_yr += r + recovered;
    }
    let share = plan.market_share;
    let noi = mkt * share + contract_noi;
    // (the months to 95% let, as the desk quotes them for a building of so many spaces: devplan.rs let_by)
    let by = plan.built.as_ref().map_or(3.0, |b| crate::month::devplan::let_by(crate::month::devplan::spaces_of(b, plan.market_share)).mean);
    let tau = crate::jsnum::max(1e-6, lease_up_m / by);
    let empty = if lease_up_m > 0.0 { 1.0 / (1.0 - crate::fmath::exp(-1.0 / tau)) } else { 0.0 };
    let forgone = crate::jsnum::max(0.0, (lost_yr / 12.0) * share * empty - plan.lease_up_covered);
    let exit_yield = cap + plan.tax_load_pct;
    // dev.ts reserveGap: the scheme's capital plan against the market spec's, as a share of its value
    let gap = {
        let cx = if plan.stab_noi > 0.0 && plan.exit_yield > 0.0 { plan.upkeep_cx * (plan.exit_yield / 100.0) / plan.stab_noi } else { f64::NAN };
        if cx > 0.0 { cx * (1.0 - crate::month::dealview::spec_wear_mult(Some(0.5)) / crate::month::dealview::spec_wear_mult(Some(plan.spec))) } else { 0.0 }
    };
    let value = if exit_yield > 0.0 { noi / (exit_yield / 100.0 + gap) } else { 0.0 };
    let yoc = if plan.basis_total + forgone > 0.0 { (noi / (plan.basis_total + forgone)) * 100.0 } else { 0.0 };
    Some((noi, value, yoc, value - plan.basis_total - forgone))
}
/// dev.ts saidAt: the plan's budget and programme as the ground breaks, the study on the lot's draft (only the
/// scheme's uses) and the player's own pro forma on it.
fn said_at(m: f64, plan: &crate::month::devplan::Plan, lines: &[(&'static str, f64, f64, f64)], study: Option<&YourStudy>, contract_noi: f64) -> JobSaid {
    let mut out = JobSaid { startM: JsNum(m), cost: JsNum(crate::jsnum::round(plan.cost_total)), months: JsNum(plan.months), study: None, yours: None };
    let Some(g) = study else { return out };
    let only = |by: &JsMap<JsNum>| { let mut o = JsMap::new(); for l in lines { if let Some(v) = by.get(l.0) { o.set(l.0, *v); } } o };
    out.study = Some(YourStudy { rent: g.rent.as_ref().map(only), vac: g.vac.as_ref().map(only), leaseUpM: g.leaseUpM, cap: g.cap });
    if let Some((noi, value, yoc, profit)) = your_pro_forma(plan, lines, g, contract_noi) {
        out.yours = Some(JobSaidYours { noi: JsNum(crate::jsnum::round(noi)), value: JsNum(crate::jsnum::round(value)), yoc: JsNum(crate::jsnum::fixed(yoc, 3)), profit: JsNum(crate::jsnum::round(profit)) });
    }
    out
}

/// dev.ts adaptiveReuseEligibility: why the deed cannot be converted, or None.
fn reuse_refusal(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Option<String> { reuse_eligibility(s, p, bbl).0 }
/// dev.ts adaptiveReuseEligibility: (why not, the occupancy where it was read).
fn reuse_eligibility(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> (Option<String>, Option<f64>) {
    let (whys, occ) = reuse_whys(s, p, bbl);
    (whys.into_iter().next().map(|x| x.1), occ)
}
/// Every reason the building cannot be converted, as (key, sentence), and its occupancy where it was read. What the
/// owner can clear ("sale", "loan", "let") is listed whole, so nobody pays off a loan to find the next bar; anything
/// else ("never") stands alone.
fn reuse_whys(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> (Vec<(&'static str, String)>, Option<f64>) {
    let never = |w: &str| (vec![("never", w.to_string())], None);
    let Some(h) = s.holdings.get(bbl) else { return never("You do not own this building.") };
    let Some(rec) = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl) else { return never("You do not own this building.") };
    if rec.class == AssetClass::Land || rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { return never("There is no building here to convert."); }
    let mf = lots::mix_of(&rec).iter().find(|x| x.0 == "multifamily").map_or(0.0, |x| x.1);
    if rec.class == AssetClass::Multifamily || mf > 0.5 { return never("This building is already mostly apartments."); }
    if s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) { return never("This is a historic landmark. It cannot be converted unless an attorney gets the landmark lifted."); }
    if s.developments.get(bbl).is_some() { return never("Work is already under way here."); }
    if h.groundLeased == Some(true) || s.groundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) { return never("The tenant who leases your land controls this building."); }
    let mut out = Vec::new();
    if let Some(why) = crate::month::sales::under_contract(s, bbl) { out.push(("sale", why)); }
    if h.loan.val().is_some() || h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0) > 0.0 {
        out.push(("loan", "Pay off the loan on this building first.".to_string()));
    }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) {
        out.push(("facility", "Release this building from the portfolio facility first.".to_string()));
    }
    let occupied = h.tenants.iter().fold(0.0, |a, t| a + t.sf.0) + h.occ.map_or(0.0, |v| v.0) * lots::use_rentable_sf(&rec, "multifamily");
    let occupancy = occupied / crate::jsnum::max(1.0, lots::rentable_sf(&rec));
    if occupancy > 0.20 { out.push(("let", format!("Empty the building first. It is {}% leased, max 20% to convert.", crate::fmt::to_fixed(occupancy * 100.0, 1)))); }
    (out, Some(occupancy))
}

/// dev.ts startAdaptiveReuse (withinAdvanceCap over startAdaptiveReuseUncapped): the shell converted to housing (or a
/// mix), the day-one cheque from the purse that owns the deed, the old stock off the market, the job on the queue.
pub fn start_adaptive_reuse(s: &mut GameState, bbl: &str, target: &str, mix: Option<&JsMap<JsNum>>) -> Outcome {
    let before = s.clone();
    let o = lots::with_parcels(|p| start_adaptive_reuse_uncapped(s, p, bbl, target, mix));
    if o.err.is_none() {
        if let Some(why) = super::advance_cap_refusal(&before, s) { return Outcome::err(why); }
    }
    o
}
fn start_adaptive_reuse_uncapped(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, target: &str, mix: Option<&JsMap<JsNum>>) -> Outcome {
    if let Some(why) = super::consent_for(s, s.holdings.get(bbl), super::Consent::Redevelop) { return Outcome::err(why); }
    if s.holdings.get(bbl).is_some_and(|h| h.groundRentOut.is_some()) { return Outcome::err("You sold the land under this building. Buy the land back first."); }
    if let Some(why) = reuse_refusal(s, p, bbl) { return Outcome::err(why); }
    let mut snap = lots::TownSnap::new(s, p);
    let rec = lots::resolve_rec(p, s, &mut snap, bbl).unwrap();
    let mut dv = streetmonth::DeskViews::new(p);
    let h = s.holdings.get(bbl).unwrap().clone();
    let opportunity = credit::owned_holding_value(s, &mut dv, p, &mut snap, &h);
    let Some(plan) = crate::month::devplan::plan_reuse_at(s, p, bbl, opportunity, target, mix, Some(crate::month::devdesk::YOU)) else { return Outcome::err("That conversion cannot be planned.") };
    let (total, fund, closed) = groundbreak_purse(s, &mut dv, p, &mut snap, bbl);
    if let Some(c) = closed { return Outcome::err(c); }
    if let Some(why) = crate::month::fundlimits::job_refusal(s, p, bbl, plan.equity + plan.points_cost) { return Outcome::err(why); }
    let available = if fund { total } else { crate::jsnum::max(0.0, total - crate::month::buy::held_by_raises(s, Some(bbl))) };
    // devFundingNeed(plan).whole: the equity, the points and a change-order margin
    if available < plan.equity + plan.points_cost + crate::jsnum::round(plan.cost_total * 0.06) {
        return Outcome::err(format!("The conversion needs {}: its equity, the loan fee and a change-order margin. Available {}.", money(plan.equity + plan.points_cost + crate::jsnum::round(plan.cost_total * 0.06)), money(available)));
    }
    let day_one = plan.equity_at_close + plan.points_cost;
    if available < day_one { return Outcome::err(format!("{} is due at closing. Available {}.", money(day_one), money(available))); }
    let lines = crate::month::devplan::use_lines(&rec, &s.econ, &plan);
    let said = said_at(s.month.0, &plan, &lines, h.devDraft.as_ref().and_then(|d| d.study.as_ref()), 0.0);
    let was = s.cash.0;
    pay_from_purse(s, &mut dv, p, &mut snap, bbl, day_one, fund);
    let old_mix = lots::mix_of(&rec);
    crate::month::citygrowth::retire_building(s, &rec);
    let dep = crate::month::deedexit::deposits_on(s.holdings.get(bbl).unwrap());
    crate::month::signing::move_deposit(s, bbl, -dep);
    if let Err(e) = credit::settle_short(s, p, was) { return Outcome::err(e); }
    { let nh = s.holdings.get_mut(bbl).unwrap(); nh.tenants.clear(); nh.occ = Some(JsNum(0.0)); }
    // (the space the letters were for is a building site: withdrawn, as a demolition withdraws them)
    s.lois.retain(|l| l.bbl != bbl);
    let m = s.month.0;
    crate::month::supply::queue_supply_project(s, bbl, SupplySource::Reuse, None, m + plan.months,
        crate::month::supply::programme_sf(crate::month::supply::job_rentable(plan.sf, plan.floors, Some(JsNum(plan.net))), &plan.mix));
    let mut j = serde_json::json!({
        "bbl": bbl, "use": target, "mix": plan.mix, "sf": plan.sf, "net": plan.net, "floors": plan.floors, "coverage": plan.coverage,
        "costTotal": plan.cost_total, "hardCost": plan.hard_cost, "contract": "gmp", "landBasis": plan.land_basis,
        "contingency": plan.contingency, "contingencyUsed": 0, "lender": plan.lender, "commitment": plan.commitment, "drawn": 0, "loanBalance": 0,
        "interestReserve": plan.interest_reserve, "reserveUsed": 0, "leaseUpReserve": plan.lease_up, "equityBudget": plan.equity,
        "equitySpent": plan.equity_at_close, "equityPrefunded": plan.equity_at_close, "ratePct": plan.rate_pct, "startM": m,
        "deliverM": m + plan.months, "baseMonths": plan.months, "piped": true, "signed": [], "events": 0, "setbackLog": [],
        "mode": "reuse", "reuseOldSf": lots::rentable_sf(&rec),
    });
    if let Some((pct, years)) = crate::month::takeover::abatement_at_start(&s.econ) { j["taxAbate"] = serde_json::json!({ "pct": pct, "years": years }); }
    let mut d: Development = serde_json::from_value(j).expect("startAdaptiveReuse: a development");
    // the maps as written, in their order (a `json!` object sorts its keys; a mix's order breaks a tie for its dominant use)
    d.mix = plan.mix.clone();
    d.reuseFrom = Some({ let mut m = JsMap::new(); for (k, v) in &old_mix { m.set(k, JsNum(*v)); } m });
    d.said = Some(said);
    // the building it works in, design and all: looks only, the plan is not priced from them
    d.shell = Some(crate::month::devmonth::standing_shell(s, bbl));
    d.design = crate::month::devmonth::design_of(&d.shell);
    s.developments.set(bbl, d);
    crate::month::devdesk::sign_yours(s, bbl, plan.spread, plan.open_spread, 0.0);
    crate::month::lenderfile::note_construction(s, plan.lender, plan.commitment, plan.months);
    crate::month::takeover::sign_contract_player(s, bbl, plan.bid.as_ref());
    let party = crate::month::privatecredit::firm_short(s);
    crate::month::signing::record_property_event(s, bbl, PropertyEvent { m: s.month, kind: PropertyEventKind::from_js("build-start").unwrap(), r#use: Some(target.into()),
        sf: Some(JsNum(plan.sf)), floors: Some(JsNum(plan.floors)), party: Some(party), otherParty: None, amount: None, outcome: Some(format!("Adaptive reuse from {}", rec.class.as_str())) });
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Deal, bbl: Some(bbl.into()), why: None, lease: None,
        text: format!("Conversion started at {}: {} to {}, {} sf, opens {}.", rec.address, match rec.class.as_str() { "mixed" => "mixed use", "industrial" => "industrial space", k => crate::month::playerquote::kind_word(k) }, if target == "multifamily" { "apartments" } else { "mixed use" },
            crate::fmt::to_locale_string(crate::jsnum::round(plan.sf)), crate::month::econ::month_label(m + plan.months)) });
    Outcome { msg: Some("Conversion started.".into()), ..Default::default() }
}

/// The player's planDevelopment(s, parcels, bbl, use, floors, coverage = 0.6, contract = "gmp", ltcWanted, custom,
/// lender, spec = 0.5, landBasisOverride) as a devplan::Ask: custom's mix, product, grades, shell, lead and the
/// player's desk asks (groundRetail, form; a build-to-suit is the action's, not the query's).
fn player_ask(args: &[Value]) -> crate::month::devplan::Ask {
    let custom = arg(args, 6);
    let c = |k: &str| custom.get(k).cloned().unwrap_or(Value::Null);
    let opt = |v: &Value| v.as_f64();
    crate::month::devplan::Ask {
        by: Some(crate::month::devdesk::YOU.into()),
        use_: super::text(args, 1), floors: num(args, 2), coverage: opt(arg(args, 3)).unwrap_or(0.6), cost_mult: None,
        // custom.bts, as the pro forma reads it (proposedBts; a product's anchors take its place)
        bts: serde_json::from_value::<BtsCommitment>(c("bts")).ok().map(|b| crate::land::Bts { use_: crate::month::devplan::class_ix(b.r#use.as_str()), credit: b.credit.0, sf: b.sf.0, rent_psf: b.rentPsf.0, term_m: b.termM.0, ti_psf: b.tiPsf.0 }),
        land_basis: opt(arg(args, 9)), lead_m: opt(&c("leadM")).unwrap_or(0.0), ltc_wanted: opt(arg(args, 5)),
        product: c("product").as_str().map(String::from), spec: opt(arg(args, 8)).unwrap_or(0.5),
        grades: serde_json::from_value(c("grades")).ok(), mix: super::ordered_mix(6, &["mix"]), shell: c("shell").as_bool() == Some(true),
        player: Some(crate::month::devplan::PlayerAsk {
            lender: arg(args, 7).as_str().map(String::from),
            cost_plus: arg(args, 4).as_str() == Some("costplus"),
            ground_retail: match c("groundRetail").as_str() { Some("on") => Some(true), Some("off") => Some(false), _ => None },
            form: c("form").as_object().map(|f| (f.get("retained").and_then(|v| v.as_f64()).unwrap_or(f64::NAN), f.get("skin").and_then(|v| v.as_f64()).unwrap_or(f64::NAN))),
        }),
    }
}
/// A plan under DevPlan's names (the fields Rust's plan carries).
fn plan_json(x: &crate::month::devplan::Plan) -> Value {
    let n = |v: f64| serde_json::to_value(v).unwrap_or(Value::Null);
    let mut o = serde_json::Map::new();
    for (k, v) in [("sf", x.sf), ("rentable", x.rentable), ("floors", x.floors), ("coverage", x.coverage), ("far", x.far), ("farMax", x.far_max),
        ("hardCost", x.hard_cost), ("softCost", x.soft_cost), ("contingency", x.contingency), ("demo", x.demo), ("leaseUp", x.lease_up),
        ("leaseUpForgone", x.lease_up_forgone), ("leaseUpTauM", x.lease_up_tau_m), ("marketShare", x.market_share), ("leaseUpCovered", x.lease_up_covered),
        ("costTotal", x.cost_total), ("landBasis", x.land_basis), ("landCarry", x.land_carry), ("basisTotal", x.basis_total), ("stabNoi", x.stab_noi),
        ("exitYield", x.exit_yield), ("taxYr1", x.tax_yr1), ("taxLoadPct", x.tax_load_pct), ("ltc", x.ltc), ("ltcMax", x.ltc_max),
        ("commitment", x.commitment), ("interestReserve", x.interest_reserve), ("ratePct", x.rate_pct), ("openSpread", x.open_spread), ("points", x.points), ("pointsCost", x.points_cost),
        ("equity", x.equity), ("equityAtClose", x.equity_at_close), ("months", x.months), ("yieldOnCost", x.yield_on_cost),
        ("yieldOnCostExLand", x.yield_on_cost_ex_land), ("exitCap", x.exit_cap), ("requiredYield", x.required_yield), ("hurdleRatio", x.hurdle_ratio),
        ("spec", x.spec), ("btsShare", x.bts_share)] { o.insert(k.into(), n(v)); }
    o.insert("lender".into(), Value::String(x.lender.into()));
    // (a Value object sorts its keys; the replay compares by key)
    o.insert("mix".into(), serde_json::to_value(&x.mix).unwrap());
    Value::Object(o)
}
fn plan_development_q(s: &GameState, p: &JsMap<ParcelRecord>, args: &[Value]) -> Value {
    crate::month::devplan::plan_development(s, p, &super::text(args, 0), &player_ask(args)).map_or(Value::Null, |x| plan_whole_json(s, args, &x))
}
/// dev.ts planDevelopment's whole DevPlan, as JSON.stringify writes it (the screens read every field): plan_json's
/// numbers and the rest.
fn plan_whole_json(s: &GameState, args: &[Value], x: &crate::month::devplan::Plan) -> Value {
    use crate::fmt::to_fixed;
    use crate::land::value as lv;
    use serde_json::json;
    let jn = super::jn;
    let mut o = match plan_json(x) { Value::Object(m) => m, _ => unreachable!() };
    let custom = arg(args, 6);
    o.insert("net".into(), jn(x.net));
    o.insert("use".into(), Value::String(super::text(args, 1)));
    o.insert("contract".into(), Value::String(arg(args, 4).as_str().unwrap_or("gmp").to_string()));
    if let Some((gc, name, markup)) = &x.bid { o.insert("bid".into(), json!({ "gc": jn(*gc), "name": name, "markup": jn(*markup) })); }
    // useLines: each use of the scheme as built, its feet, operating cost, recovery and today's street rent
    if let Some(b) = &x.built {
        let mk = crate::month::land::market_of(&s.econ).unwrap_or_else(|| panic!("planDevelopment: the land market cannot be read here"));
        let own = crate::land::market::Rents::of(&mk);
        let on = crate::land::lot::LotReads::new(&mk, b.loc(), [0.0; 4], b.build_spec);
        let mut ul = serde_json::Map::new();
        for (k, v) in x.mix.0.iter() {
            if !(v.0 > 0.0) { continue; }
            let u = crate::month::devplan::class_ix(k);
            let sf = lv::use_rentable_sf(b, u);
            ul.insert(k.clone(), json!({ "sf": jn(sf), "opex": jn(sf * on.opex(u) * on.loc_opex(u)),
                "recovery": jn(lv::RECOVERY_RATE[u]), "street": jn(on.use_rent(b, &own, u)) }));
        }
        o.insert("useLines".into(), Value::Object(ul));
    }
    if let Some(b) = &x.built {
        let by = crate::month::devplan::let_by(crate::month::devplan::spaces_of(b, x.market_share));
        o.insert("letBy".into(), json!({ "spaces": jn(by.spaces), "mean": jn(by.mean), "lo": jn(by.lo), "hi": jn(by.hi) }));
    }
    let l = &x.noi_lines;
    o.insert("noiLines".into(), json!({ "rentable": jn(l[0]), "gpr": jn(l[1]), "vacancy": jn(l[2]), "recovered": jn(l[3]), "egi": jn(l[4]), "opex": jn(l[5]), "mgmt": jn(l[6]), "noi": jn(l[7]) }));
    o.insert("taxAbate".into(), x.abate.map_or(Value::Null, |(pct, years)| json!({ "pct": jn(pct), "years": jn(years) })));
    o.insert("marketCap".into(), jn(x.market_cap));
    o.insert("capToday".into(), jn(x.cap_today));
    o.insert("ltcSizedBy".into(), match x.ltc_sized_by {
        1 => json!({ "test": "value", "value": jn(x.sized_value) }),
        2 => json!({ "test": "takeout", "letShare": jn(x.let_at_takeout), "leaseUpM": jn(x.lease_up_tau_m), "afterM": 24, "dscr": 1.25 }),
        3 => json!({ "test": "lease" }),
        _ => json!({ "test": "cost" }),
    });
    if custom.get("grades").is_some_and(|g| !g.is_null()) { o.insert("grades".into(), custom.get("grades").cloned().unwrap()); }
    // bts: the commitment the scheme was drawn around, its feet held to the use's share
    if let (Some(sf), Some(Value::Object(b))) = (x.bts_sf, custom.get("bts")) {
        if x.product.is_none_or(|(i, _)| crate::land::products::PRODUCTS[i].anchors.is_empty()) {
            let mut b = b.clone();
            b.insert("sf".into(), jn(sf));
            o.insert("bts".into(), Value::Object(b));
        }
    }
    // lenderNote: why the desk will not lend, or why the scheme falls short of the hurdle
    let note = if x.ltc == 0.0 { Some("No construction lender will lend on this job right now. Sign a tenant first, or fund it all with equity.".to_string()) }
        else if x.hurdle_ratio < 1.0 {
            let tail = if x.hurdle_ratio * (1.0 + lv::DEV_MARGIN) >= 1.0 {
                format!("Profit on cost {}%, min {}%.", to_fixed((x.hurdle_ratio * (1.0 + lv::DEV_MARGIN) - 1.0) * 100.0, 0), to_fixed(lv::DEV_MARGIN * 100.0, 0))
            } else { "Cost exceeds completed value.".to_string() };
            Some(format!("Yield on cost {}%, required {}% ({}% exit cap plus {}% property tax = {}%, plus the developer margin). {tail}",
                to_fixed(x.yield_on_cost, 2), to_fixed(x.required_yield, 2), to_fixed(x.market_cap, 2), to_fixed(x.exit_yield - x.market_cap, 2), to_fixed(x.exit_yield, 2)))
        } else { None };
    if let Some(n) = note { o.insert("lenderNote".into(), Value::String(n)); }
    // product: the product, its site plan, its anchors (unnamed until the close), the trade draw
    if let (Some((i, draw)), Some(site)) = (x.product, &x.site) {
        let pt = &crate::land::products::PRODUCTS[i];
        let use_ = crate::month::land::class_of(pt.use_);
        let anchors: Vec<Value> = x.anchors.iter().map(|a| json!({
            "name": "", "sector": if use_ == "industrial" { "logistics" } else if a.label == "big box" { "apparel" } else { "food" },
            "credit": jn(a.credit), "use": use_, "sf": jn(a.sf), "rentPsf": jn(a.rent_psf), "termM": jn(a.term_m), "tiPsf": jn(a.ti_psf),
            "recovery": "nnn", "signedM": jn(s.econ.m.map_or(0.0, |v| v.0)), "bumpPct": jn(a.bump_pct), "floors": 1, "coverage": jn(site.coverage),
        })).collect();
        let mut pr = json!({ "key": pt.key, "site": { "gsf": jn(site.gsf), "coverage": jn(site.coverage), "pavedSf": jn(site.paved_sf), "parkingSf": jn(site.parking_sf),
            "courtSf": jn(site.court_sf), "openSf": jn(site.open_sf), "excessSf": jn(site.excess_sf), "stalls": jn(site.stalls), "doors": jn(site.doors) }, "anchors": anchors });
        if let Some(d) = draw { pr["draw"] = jn(d); }
        o.insert("product".into(), pr);
    }
    let u = &x.upkeep;
    o.insert("upkeep".into(), json!({ "leaseShare": jn(u.lease_share), "load": jn(u.load), "locG": jn(u.loc_g), "cx": jn(x.upkeep_cx) }));
    Value::Object(o)
}

/// dev.ts designShaped: a design with a chosen form, or a signature stacked in more than one piece.
fn design_shaped(d: &BuildingDesign) -> bool {
    d.form.as_deref().is_some_and(|f| !f.is_empty()) || (d.signature.as_deref().is_some_and(|x| !x.is_empty()) && d.stack.as_ref().map_or(0, |x| x.len()) > 1)
}
/// debt.ts payOffDue: (balance, penalty) on a loan paid off this month.
fn pay_off_due(l: &Loan, month: f64, e: &Econ) -> (f64, f64) {
    crate::month::facility::pay_off_due(l, month, e)
}
/// dev.ts siteDebtAtGroundbreak: the land loan the construction lender has repaid at close: (due, balance, penalty, lender).
fn site_debt(s: &GameState, bbl: &str) -> (f64, f64, f64, Option<String>) {
    let Some(h) = s.holdings.get(bbl) else { return (0.0, 0.0, 0.0, None) };
    let mezz = h.mezz.as_ref().and_then(|m| m.val()).filter(|m| m.balance.0 > 0.0);
    let senior = h.loan.val();
    if senior.is_none() && mezz.is_none() { return (0.0, 0.0, 0.0, None); }
    let (sb, sp) = senior.map_or((0.0, 0.0), |l| pay_off_due(l, s.month.0, &s.econ));
    let (mb, mp) = mezz.map_or((0.0, 0.0), |l| pay_off_due(l, s.month.0, &s.econ));
    let lender = senior.map(|l| l.holder.clone().unwrap_or_else(|| crate::month::playerloans::product_lender(l.product.as_str()).to_string()));
    (sb + sp + mb + mp, sb + mb, sp + mp, lender)
}
/// dev.ts payFromPurse for a cheque of `cat` ("dev", "debtSvc", or "principal": a loan repaid, booked as the negative
/// principal it is).
#[allow(clippy::too_many_arguments)]
fn pay_cat(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str, amt: f64, cat: &str, vehicle: bool) {
    if !(amt > 0.0) { return; }
    if !vehicle {
        if cat == "principal" {
            let paid = credit::pay_on(s, dv, p, snap, amt, true, bbl);
            crate::month::playerloans::log_principal(s, -paid, bbl);
        } else { credit::fund_and_book(s, dv, p, snap, amt, cat, true, Some(bbl)); }
        return;
    }
    crate::month::signing::vehicle_pay(s, amt, "build");
    crate::month::fund::log_books_deed(s, if cat == "principal" { "borrowed" } else { cat }, if cat == "principal" { -amt } else { amt }, bbl, true);
}

/// dev.ts startDevelopment (withinAdvanceCap over startDevelopmentUncapped): ground broken on a lot the player owns, on
/// the desk's plan for the asks (startDevelopment(s, parcels, bbl, use, floors, coverage = 0.6, contract = "gmp",
/// ltcWanted, custom, lender, spec = 0.5)), the whole job and the day-one cheque tested against the purse that owns
/// the deed, the land loan retired at close, the hedge the lender requires bought.
pub fn start_development(s: &mut GameState, args: &[Value]) -> Outcome {
    let before = s.clone();
    let o = lots::with_parcels(|p| start_development_uncapped(s, p, args));
    if o.err.is_none() {
        if let Some(why) = super::advance_cap_refusal(&before, s) { return Outcome::err(why); }
    }
    o
}
fn start_development_uncapped(s: &mut GameState, p: &JsMap<ParcelRecord>, args: &[Value]) -> Outcome {
    use crate::month::devplan;
    let bbl = super::text(args, 0);
    let bbl = bbl.as_str();
    let use_ = super::text(args, 1);
    let contract = arg(args, 4).as_str().unwrap_or("gmp").to_string();
    let custom = arg(args, 6).clone();
    let c = |k: &str| custom.get(k).cloned().unwrap_or(Value::Null);
    let mut outside = crate::jsnum::max(0.0, crate::jsnum::round(c("syndicate").get("outside").and_then(|v| v.as_f64()).unwrap_or(0.0)));
    // who circled an older save's raise, in the order they are written
    let mut syn_sources = super::ordered_mix(6, &["syndicate", "sources"]);
    if outside > 0.0 && s.raises.as_ref().is_none_or(|r| r.get(bbl).is_none()) {
        return Outcome::err("Single deals cannot be syndicated. Raise a fund (Capital, Investors) and build on a site the fund owns.");
    }
    if outside > 0.0 { if let Some(bar) = crate::month::syndicate::syndicate_bar(s, bbl) { return Outcome::err(bar); } }
    let mut snap = lots::TownSnap::new(s, p);
    let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { return Outcome::err("Unknown parcel.") };
    let Some(h0) = s.holdings.get(bbl).cloned() else { return Outcome::err("Buy the land first.") };
    if rec.class != AssetClass::Land { return Outcome::err("Demolish the existing building first."); }
    if s.developments.get(bbl).is_some() { return Outcome::err("Construction is already underway."); }
    if let Some(why) = crate::month::sales::under_contract(s, bbl) { return Outcome::err(why); }
    if s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) { return Outcome::err("This is a historic landmark. The building cannot be replaced unless an attorney gets the landmark lifted."); }
    if s.landmarkCalendar.as_ref().is_some_and(|l| l.get(bbl).is_some()) { return Outcome::err(format!("The city votes in {} on making this a historic landmark. No demolition until then.", crate::month::econ::month_label(s.landmarkCalendar.as_ref().unwrap().get(bbl).unwrap().voteM.0))); }
    if s.groundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) { return Outcome::err("That lot is on a ground lease. Only its tenant can build there until the lease ends."); }
    if s.merged.as_ref().is_some_and(|m| m.get(bbl).is_some()) { return Outcome::err("That lot is part of a larger assembled site. Build on the whole site."); }
    // the anchor is the one on the book: the signed terms held against this site, when the caller's copy is them
    let bts: Option<BtsCommitment> = serde_json::from_value::<BtsCommitment>(c("bts")).ok().and_then(|want| {
        let signed = s.btsProspects.as_ref().and_then(|b| b.get(bbl))?;
        (signed.name == want.name && signed.signedM.0 == want.signedM.0).then(|| signed.clone())
    });
    // the design's form is priced as the desk priced it
    let design: Option<BuildingDesign> = serde_json::from_value(c("design")).ok();
    let form = match c("form").as_object() {
        Some(f) => Some((f.get("retained").and_then(|v| v.as_f64()).unwrap_or(f64::NAN), f.get("skin").and_then(|v| v.as_f64()).unwrap_or(f64::NAN))),
        None => design.as_ref().filter(|d| design_shaped(d)).map(|d| (d.formRetained.map_or(1.0, |v| v.0), d.formSkin.map_or(1.0, |v| v.0))),
    };
    let opt = |v: &Value| v.as_f64();
    let ask = devplan::Ask {
        by: Some(crate::month::devdesk::YOU.into()),
        use_: use_.clone(), floors: num(args, 2), coverage: opt(arg(args, 3)).unwrap_or(0.6), cost_mult: None,
        bts: bts.as_ref().map(|b| crate::land::Bts { use_: devplan::class_ix(b.r#use.as_str()), credit: b.credit.0, sf: b.sf.0, rent_psf: b.rentPsf.0, term_m: b.termM.0, ti_psf: b.tiPsf.0 }),
        land_basis: None, lead_m: 0.0, ltc_wanted: opt(arg(args, 5)), product: c("product").as_str().map(String::from),
        spec: opt(arg(args, 8)).unwrap_or(0.5), grades: serde_json::from_value(c("grades")).ok(), mix: super::ordered_mix(6, &["mix"]), shell: c("shell").as_bool() == Some(true),
        player: Some(devplan::PlayerAsk {
            lender: arg(args, 7).as_str().map(String::from), cost_plus: contract == "costplus",
            ground_retail: match c("groundRetail").as_str() { Some("on") => Some(true), Some("off") => Some(false), _ => None }, form,
        }),
    };
    let Some(plan) = devplan::plan_development(s, p, bbl, &ask) else { return Outcome::err("Too small to build. Add floors or lot coverage.") };
    if [plan.sf, plan.floors, plan.cost_total, plan.commitment, plan.interest_reserve, plan.equity, plan.equity_at_close, plan.points_cost, plan.months, plan.rate_pct].iter().any(|v| !v.is_finite()) {
        return Outcome::err("This building cannot be priced, so no lender will fund it.");
    }
    // the takeout hedge: a lender above 60% LTC closes with a cap or a forward lock (dev.ts takeoutHedgeRequired/Cost)
    let required = plan.commitment > 0.0 && plan.ltc > 0.6 + 1e-9;
    let mut kind = c("takeout").as_str().map(String::from).unwrap_or_else(|| (if required { "cap" } else { "float" }).into());
    if !(plan.commitment > 0.0) { kind = "float".into(); }
    if required && kind == "float" { return Outcome::err("A construction loan above 60% of cost needs a rate cap or a fixed lock on the takeout loan. Choose one, or borrow less."); }
    let hedge = if !(plan.commitment > 0.0) || kind == "float" { 0.0 } else if kind == "fixed" { crate::jsnum::round(plan.commitment * 0.01) }
        else { crate::jsnum::round(plan.commitment * 0.0125 * ((plan.months + 60.0) / 36.0) * 0.6) };
    // devFundingNeed(plan, hedge)
    let margin = crate::jsnum::round(plan.cost_total * 0.06);
    let whole = plan.equity + plan.points_cost + margin + hedge;
    let day_one = plan.equity_at_close + plan.points_cost + hedge;
    let (site_due, site_balance, site_penalty, _) = site_debt(s, bbl);
    let site_loan = s.holdings.get(bbl).and_then(|h| crate::month::playerloans::owed_on(s, h));
    let site_file = s.holdings.get(bbl).map_or(0.0, crate::month::facility::file_due_on);
    if site_due > 0.0 && s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) {
        return Outcome::err("This site secures your portfolio facility. Release it first. The construction lender requires a first lien.");
    }
    if site_due > 0.0 { if let Some(why) = super::consent_for(s, Some(&h0), super::Consent::Redevelop) { return Outcome::err(why); } }
    let site_note = if site_due > 0.0 { format!(" and the {} land loan, which the construction lender requires repaid at close", money(site_due)) } else { String::new() };
    let commit_cap = whole + site_due;
    let mut dv = streetmonth::DeskViews::new(p);
    let (total, fund, closed) = groundbreak_purse(s, &mut dv, p, &mut snap, bbl);
    let vehicle = fund && s.fund.as_ref().and_then(|f| f.val()).is_some();
    if let Some(c) = closed { return Outcome::err(c); }
    if let Some(why) = crate::month::fundlimits::job_refusal(s, p, bbl, commit_cap) { return Outcome::err(why); }
    // A SYNDICATED JOB: the sponsor's site counts at its equity (the mark less the land loan this closing repays),
    // and the investors' commitment closes at what the rules allow, pro rata across who circled
    let land_equity = if outside > 0.0 { crate::jsnum::max(0.0, crate::jsnum::round(credit::owned_holding_value(s, &mut dv, p, &mut snap, &h0) - site_due)) } else { 0.0 };
    if outside > 0.0 {
        let most = crate::month::syndicate::max_outside(s, commit_cap, land_equity);
        if outside > most + 1.0 {
            if !c("syndicate").get("clamp").is_some_and(js_truthy) || !(most >= 1.0) {
                return Outcome::err(format!("Friends-and-family max {} (capped at your own equity, less prior commitments).", money(most)));
            }
            let k = most.floor() / outside;
            outside = most.floor();
            if let Some(src) = syn_sources.as_mut() { for (_, v) in src.0.iter_mut() { *v = JsNum((v.0 * k).floor()); } }
        }
    }
    let fundable = (if vehicle { total } else { crate::jsnum::max(0.0, total - crate::month::buy::held_by_raises(s, Some(bbl))) }) + outside;
    let (words, note) = if vehicle { ("the fund can call", " (its cash and uncalled commitments)") }
        else if outside > 0.0 { ("you can fund", " with your investors' commitment and the line of credit") } else { ("you can fund", " including the line of credit") };
    if fundable < commit_cap {
        return Outcome::err(format!("Equity short {} to finish the job. It needs {} of equity ({} at closing), loan fees and a change-order margin{site_note}; {words} {}{note}. Reduce floors or coverage, or add capital.",
            money(commit_cap - fundable), money(plan.equity), money(plan.equity_at_close), money(fundable)));
    }
    if fundable < day_one + site_due {
        return Outcome::err(format!("Equity short {} at closing. Equity and loan fees due that day are {} of {} in total{site_note}. Reduce floors or coverage, or raise cash.",
            money(day_one + site_due - fundable), money(day_one), money(plan.equity + plan.points_cost)));
    }
    // read before the closing moves money: the land's mark and the study
    let land_mark = crate::jsnum::round(credit::owned_holding_value(s, &mut dv, p, &mut snap, &h0));
    let lines = devplan::use_lines(&rec, &s.econ, &plan);
    let contract_noi = crate::jsnum::max(0.0, plan.stab_noi - plan.market_noi * plan.market_share);
    let said = said_at(s.month.0, &plan, &lines, h0.devDraft.as_ref().and_then(|d| d.study.as_ref()), contract_noi);
    let projected = crate::month::claimjob::projected_dev_irr(&plan);
    if let Some(l) = s.deedCf.as_mut().and_then(|d| d.get_mut(bbl)) { l.plan = Some(DeedLedgerPlan { irr: JsNum(projected) }); }
    // THE SYNDICATE IS FORMED AT THE CLOSE, before its cheques are booked; `bridge` fronts the investors' share of
    // them until the deal settles below (it nets to zero and books nothing)
    let mut bridge = 0.0;
    if outside > 0.0 {
        crate::month::syndicate::form_syndication(s, bbl, outside, commit_cap, land_equity, syn_sources.take());
        let pitch = match c("syndicate").get("pitch").and_then(|v| v.as_str()) { Some("base") => 1.0, Some("aggressive") => 1.15, _ => 0.75 };
        let m = s.month.0;
        let w = s.syndications.as_mut().unwrap().get_mut(bbl).unwrap();
        let hs: Vec<f64> = w.hurdles.iter().map(|x| x.0).collect();
        let ps: Vec<f64> = w.promotes.iter().map(|x| x.0).collect();
        w.pitchIrr = Some(JsNum(crate::month::claimjob::lp_net_irr(projected, crate::jsnum::max(1.0, plan.months + 12.0) / 12.0, &hs, &ps) * pitch));
        w.pitchDeliverM = Some(JsNum(m + plan.months));
        w.pitchNoi = Some(JsNum(plan.stab_noi));
        bridge = crate::jsnum::min(outside, crate::jsnum::round(w.lpShare.0 * (day_one + crate::jsnum::max(0.0, site_due))));
        s.cash.0 += bridge;
    }
    pay_cat(s, &mut dv, p, &mut snap, bbl, day_one - hedge, "dev", vehicle);
    if hedge > 0.0 { pay_cat(s, &mut dv, p, &mut snap, bbl, hedge, "debtSvc", vehicle); }
    if site_due > 0.0 {
        pay_cat(s, &mut dv, p, &mut snap, bbl, site_balance, "principal", vehicle);
        pay_cat(s, &mut dv, p, &mut snap, bbl, site_penalty, "debtSvc", vehicle);
        let nh = s.holdings.get_mut(bbl).unwrap();
        nh.loan = crate::state::Nullable::Null;
        if nh.mezz.is_some() { nh.mezz = Some(crate::state::Nullable::Null); }
        news(s, format!("Land loan repaid · {} · {}{} at construction closing. The construction lender now holds the first lien on the site.", rec.address, money(site_balance),
            if site_penalty > 0.0 { format!(" + {} {}", money(site_penalty), crate::month::facility::charge_words(site_penalty, site_file)) } else { String::new() }));
    }
    crate::month::lenderfile::note_construction(s, plan.lender, plan.commitment, plan.months);
    let who = crate::month::privatecredit::firm_short(s);
    crate::month::groundbreak::note_record_plan(s, p, bbl, crate::month::devmonth::dominant_of(&plan.mix), plan.sf, plan.floors, &who);
    let m = s.month.0;
    crate::month::supply::queue_supply_project(s, bbl, SupplySource::Player, None, m + plan.months,
        crate::month::supply::programme_sf(crate::month::supply::job_rentable(plan.sf, plan.floors, Some(JsNum(plan.net))), &plan.mix));
    let idx = s.econ.indexRate.0;
    let mut j = serde_json::json!({
        "landMark": land_mark, "spec": plan.spec, "bbl": bbl, "use": use_, "sf": plan.sf, "net": plan.net, "floors": plan.floors, "coverage": plan.coverage,
        "costTotal": plan.cost_total, "hardCost": plan.hard_cost, "contract": contract, "landBasis": plan.land_basis,
        "contingency": plan.contingency, "contingencyUsed": 0, "lender": plan.lender, "commitment": plan.commitment, "drawn": 0, "loanBalance": 0,
        "interestReserve": plan.interest_reserve, "reserveUsed": 0, "leaseUpReserve": plan.lease_up, "equityBudget": plan.equity,
        "equitySpent": plan.equity_at_close, "equityPrefunded": plan.equity_at_close, "ratePct": plan.rate_pct, "startM": m,
        "deliverM": m + plan.months, "baseMonths": plan.months, "piped": true, "signed": [], "events": 0, "setbackLog": [], "mix": {},
    });
    match kind.as_str() {
        "cap" => { j["takeout"] = serde_json::json!({ "kind": "cap", "strike": crate::jsnum::fixed(idx + 1.5, 2), "expiresM": m + plan.months + 60.0 }); }
        "fixed" => { j["takeout"] = serde_json::json!({ "kind": "fixed", "ratePct": crate::jsnum::fixed(idx + plan.open_spread + 0.75, 2) }); }
        _ => {}
    }
    if let Some((pct, years)) = crate::month::takeover::abatement_at_start(&s.econ) { j["taxAbate"] = serde_json::json!({ "pct": pct, "years": years }); }
    let mut d: Development = serde_json::from_value(j).expect("startDevelopment: a development");
    if contract == "costplus" { d.inputsAt = s.econ.costInputIdx; }
    // the maps as written, in their order (a `json!` object sorts its keys)
    d.mix = plan.mix.clone();
    d.grades = plan.grades.clone();
    d.said = Some(said);
    d.design = design;
    d.bts = bts.clone().map(|mut b| { if let Some(sf) = plan.bts_sf { b.sf = JsNum(sf); } b });
    // a product: its key, its anchors named and signed today (nameAnchors), the trade draw it was priced on
    if let Some((i, draw)) = plan.product {
        let pt = &crate::land::products::PRODUCTS[i];
        d.product = Some(pt.key.to_string());
        d.anchors = Some(name_anchors(bbl, m, pt, &plan));
        d.draw = draw.map(JsNum);
    }
    let bts_held = d.bts.clone();
    s.developments.set(bbl, d);
    crate::month::devdesk::sign_yours(s, bbl, plan.spread, plan.open_spread, site_loan.filter(|o| o.0 == plan.lender).map_or(0.0, |o| o.1));
    crate::month::takeover::sign_contract_player(s, bbl, plan.bid.as_ref());
    devplan::drop_bts_prospect(s, bbl);
    if let Some(h) = s.holdings.get_mut(bbl) { h.btsOffer = None; }
    let named = lots::named_use(&use_, &plan.mix, plan.floors);
    crate::month::signing::record_property_event(s, bbl, PropertyEvent { m: s.month, kind: PropertyEventKind::from_js("build-start").unwrap(), r#use: Some(named.to_string()),
        sf: Some(JsNum(plan.sf)), floors: Some(JsNum(plan.floors)), party: Some(who), otherParty: None, amount: None, outcome: None });
    let text = format!("Groundbreaking · {}: {} floor{}, {}k sf of {} at {} FAR on a {} contract. ${}M budget, {}, {}. Delivery {}.",
        rec.address, crate::fmt::number_to_string(plan.floors), if plan.floors == 1.0 { "" } else { "s" }, crate::fmt::to_fixed(plan.sf / 1000.0, 0),
        match named { "mixed" => "mixed use", "industrial" => "industrial space", k => crate::month::playerquote::kind_word(k) }, crate::fmt::number_to_string(plan.far), if contract == "gmp" { "GMP" } else { "cost-plus" },
        crate::fmt::to_fixed(plan.cost_total / 1e6, 1), funded_words(plan.commitment, plan.cost_total, plan.lender),
        match &bts_held { Some(b) => format!("for {} on a {}-year build-to-suit", b.name, crate::fmt::number_to_string(crate::jsnum::round(b.termM.0 / 12.0))), None => "on spec".into() },
        crate::month::econ::month_label(m + plan.months));
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Deal, text, bbl: None, why: None, lease: None });
    if outside > 0.0 {
        crate::month::syndicate::settle_syndications_with(s, p, false, Some(bbl));
        s.cash.0 -= bridge;
        let w = s.syndications.as_ref().unwrap().get(bbl).unwrap();
        let text = format!("Investors' commitment · {} · {} · {}, {}% of equity calls, {}% preferred return. You contribute the site and guarantee completion; overruns beyond their commitment are yours.",
            rec.address, w.investor, money(w.lpCommit.0), crate::fmt::number_to_string(crate::jsnum::round(w.lpShare.0 * 100.0)),
            crate::fmt::number_to_string(crate::jsnum::round(w.hurdles[0].0 * 100.0)));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Deal, text, bbl: None, why: None, lease: None });
    }
    Outcome::ok()
}

/// dev.ts nameAnchors over the pro forma's anchor leases (proforma.ts `anchors`): each a tenant of its label's pool (hash.ts hash01),
/// picked by a hash of the lot, the month and its place, the next free name on a collision; signed this month.
fn name_anchors(bbl: &str, month: f64, pt: &crate::land::products::Product, plan: &crate::month::devplan::Plan) -> Vec<BtsCommitment> {
    let mut labels: Vec<&str> = Vec::new();
    for a in pt.anchors { let mut i = 0.0; while i < a.n { labels.push(a.label); i += 1.0; } }
    let pool_of = |l: &str| T::ANCHOR_NAMES.iter().find(|x| x.0 == l).map(|x| x.1);
    let mut used: Vec<&str> = Vec::new();
    let use_ = crate::month::land::class_of(pt.use_);
    plan.anchors.iter().enumerate().map(|(i, x)| {
        let pool = labels.get(i).and_then(|l| pool_of(l)).or_else(|| pool_of("single tenant")).unwrap();
        let n = pool.len();
        let mut j = ((crate::month::demand::hash01(&format!("{bbl}|{}|{i}", crate::fmt::number_to_string(month))) * n as f64).floor() as usize) % n;
        let mut k = 0;
        while k < n && used.contains(&pool[j]) { j = (j + 1) % n; k += 1; }
        used.push(pool[j]);
        let sector = if use_ == "industrial" { "logistics" } else if x.label == "big box" { "apparel" } else { "food" };
        BtsCommitment { name: pool[j].to_string(), sector: Sector::from_js(sector).unwrap(), ind: crate::month::trades::anchor_trade(pool[j]).map(|i| JsNum(i as f64)), credit: JsNum(x.credit), r#use: BuiltClass::from_js(use_).unwrap(),
            sf: JsNum(x.sf), rentPsf: JsNum(x.rent_psf), termM: JsNum(x.term_m), tiPsf: JsNum(x.ti_psf), recovery: BtsCommitmentRecovery::from_js("nnn").unwrap(),
            signedM: JsNum(month), bumpPct: Some(JsNum(x.bump_pct)), floors: Some(JsNum(1.0)), coverage: Some(JsNum(plan.coverage)), startByM: None }
    }).collect()
}

/// JavaScript's truthiness of an argument's value.
fn js_truthy(v: &Value) -> bool {
    match v { Value::Null => false, Value::Bool(b) => *b, Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0 && !x.is_nan()), Value::String(t) => !t.is_empty(), _ => true }
}
fn ret(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
/// A number as JSON writes it (NaN and Infinity null).
fn jn(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
fn jnum(x: f64) -> Value { jn(x) }
/// dev.ts takeoutHedgeCost
/// Who pays for the budget a headline prints: the loan as a share of that budget. (`ltc` is a share of the budget and the
/// loan's interest reserve together, so it read less than the loan covers.)
fn funded_words(commitment: f64, budget: f64, lender: &str) -> String {
    if !(commitment > 0.0 && budget > 0.0) { return "all equity".into(); }
    format!("{}% funded by {lender}", crate::fmt::to_fixed(commitment / budget * 100.0, 0))
}
fn hedge_cost(commitment: f64, months: f64, kind: &str) -> f64 {
    if !(commitment > 0.0) || kind == "float" { return 0.0; }
    if kind == "fixed" { return crate::jsnum::round(commitment * 0.01); }
    crate::jsnum::round(commitment * 0.0125 * ((months + 60.0) / 36.0) * 0.6)
}
/// dev.ts takeoutRead(econ, plan, kind): the mini-perm's rate today and 300bp up, its service, the coverage, the value
/// over the loan.
fn takeout_read(econ: &Value, plan: &Value, kind: &str) -> Value {
    let f = |o: &Value, k: &str| o.get(k).and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
    let idx = f(econ, "indexRate");
    let strike = crate::jsnum::fixed(idx + 1.5, 2);
    let over = f(plan, "openSpread");
    let at = |i: f64| over + if kind == "fixed" { idx + 0.75 } else if kind == "cap" { crate::jsnum::min(i, strike) } else { i };
    let rate = crate::jsnum::fixed(at(idx), 2);
    let stress = crate::jsnum::fixed(at(idx + 3.0), 2);
    let (commit, noi, exit) = (f(plan, "commitment"), f(plan, "stabNoi"), f(plan, "exitYield"));
    let svc = commit * rate / 100.0;
    let svc_s = commit * stress / 100.0;
    let value = if exit > 0.0 { noi / (exit / 100.0) } else { 0.0 };
    let mut o = serde_json::json!({ "ratePct": jn(rate), "stressPct": jn(stress), "debtSvc": jn(svc),
        "dscr": jn(if svc > 0.0 { noi / svc } else { f64::INFINITY }), "dscrStress": jn(if svc_s > 0.0 { noi / svc_s } else { f64::INFINITY }),
        "valueToLoan": jn(if commit > 0.0 { value / commit } else { f64::INFINITY }) });
    if kind == "cap" { o["strike"] = jn(strike); }
    o
}
/// dev.ts tierProfit on a plan's JSON: the scheme at the exit yield (plus the reserve gap) less what goes in and what
/// it forgoes while it lets.
fn tier_profit(p: &Value) -> f64 {
    let f = |k: &str| p.get(k).and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
    let (noi, exit) = (f("stabNoi"), f("exitYield"));
    if !(exit > 0.0) { return f64::NEG_INFINITY; }
    // reserveGap(p)
    let cx = p.get("upkeep").and_then(|u| u.get("cx")).and_then(|v| v.as_f64());
    let gap = match cx {
        Some(c) if noi > 0.0 && exit > 0.0 => {
            let x = c * (exit / 100.0) / noi;
            let spec = p.get("spec").and_then(|v| v.as_f64());
            if x > 0.0 { x * (1.0 - crate::month::dealview::spec_wear_mult(Some(0.5)) / crate::month::dealview::spec_wear_mult(spec)) } else { 0.0 }
        }
        _ => 0.0,
    };
    noi / (exit / 100.0 + gap) - f("basisTotal") - p.get("leaseUpForgone").and_then(|v| v.as_f64()).unwrap_or(0.0)
}
/// LEASED, IT STILL STANDS ON ITS LAND (owner, 2027-01-01: 3,800 feet of apartments on a lot worth $18M read "−$17.78M leased,
/// $433K if empty"). The empty building was appraised with its site under it (appraise.rs `site`) and the leased one at its rent
/// alone. What a builder pays for the site with the finished building on it let: the lot, less what wrecking it and buying out
/// full leases at today's rents take. With the share of it buyers pay (value::with_site), which the page reads it by.
fn site_once_let(s: &GameState, rec: &ParcelRecord, h: &Holding) -> (f64, f64) {
    use crate::month::{holding, land, leasedesk, lots, mark, rent, value};
    let (e, month) = (&s.econ, s.month.0);
    let mut hv = holding::HoldView::of(h);
    if hv.occ.is_some() { hv.occ = Some(rent::use_occupancy(rec, e, "multifamily", true)); }
    let mut clearing = holding::vacant_possession_cost(rec, e, &hv, month);
    for u in leasedesk::leasable_uses(rec) {
        if u == "multifamily" { continue; }
        let signed = h.tenants.iter().filter(|t| t.r#use.map_or(rec.class.as_str(), |x| x.as_str()) == u).fold(0.0, |a, t| a + t.sf.0);
        let sf = crate::jsnum::max(0.0, lots::use_rentable_sf(rec, &u) * rent::use_occupancy(rec, e, &u, true) - signed);
        clearing += sf * rent::use_rent_psf_yr(rec, e, hv.condition, &u, hv.cond_idx) * T::get(T::LEASE_TERM_M, &u).unwrap_or(0.0) / 12.0 * T::BUYOUT_PREMIUM;
    }
    let m = land::market_of(e);
    let lp = value::LandPx::new(e, m.as_ref());
    (value::land_floor_over(&lp, rec, e, 0.0, clearing, f64::NEG_INFINITY) * mark::market_adj(s, rec), e.siteShare.map_or(1.0, |k| k.0))
}
/// SOLD THE DAY IT OPENS. The scheme as `devmonth::deliver` leaves it (the building, its four new parts, no tenant but one
/// that signed before the start), appraised as the player's own deed is (credit::live_holding_value) at today's market:
/// `value`, the share of it leased, and what selling takes of a price (sale::sale_tax_quote), %. Read only: the lot is put
/// back as it was. test/opening-value.mjs holds it to the appraisal of the same building once it has opened.
fn opening_value(s: &mut GameState, bbl: &str, plan: &Value, reuse: bool) -> Option<Value> {
    use crate::month::{appraise, credit, devmonth, holding::HoldView, leasedesk, leasereads, parts, rent, sale};
    let f = |k: &str| plan.get(k).and_then(|v| v.as_f64());
    let (sf, floors, rentable, spec) = (f("sf")?, f("floors")?, f("rentable")?, f("spec").unwrap_or(0.5));
    if !(sf > 0.0) { return None; }
    let mix: JsMap<JsNum> = serde_json::from_value(plan.get("mix")?.clone()).ok()?;
    let grades: Option<BuildGrades> = plan.get("grades").and_then(|g| serde_json::from_value(g.clone()).ok());
    let product = plan.get("product").filter(|v| !v.is_null());
    let month = s.month.0;
    let mut b: BuiltOverride = serde_json::from_value(serde_json::json!({
        "class": devmonth::dominant_of(&mix), "bldgArea": sf, "floors": floors, "buildSpec": spec, "net": f("net").unwrap_or(rentable / sf),
        "yearBuilt": T::START_YEAR + (month / 12.0).floor() })).ok()?;
    b.mix = Some(mix.clone());
    if let Some(&(pk, pu, suite)) = product.and_then(|p| p.get("key")).and_then(|k| k.as_str()).and_then(|k| devmonth::PRODUCT_SUITE.iter().find(|x| x.0 == k)) {
        b.product = Some(pk.to_string());
        let mut su = JsMap::new(); su.set(pu, JsNum(crate::jsnum::min(suite, sf))); b.suites = Some(su);
        b.draw = product.and_then(|p| p.get("draw")).and_then(|v| v.as_f64()).map(|d| JsNum(crate::jsnum::fixed(d, 2)));
    }
    let signed: Vec<BtsCommitment> = plan.get("bts").into_iter().chain(product.and_then(|p| p.get("anchors")).and_then(|a| a.as_array()).into_iter().flatten())
        .filter_map(|v| serde_json::from_value(v.clone()).ok()).collect();
    lots::with_parcels(|p| {
        // the lot's own record with the building on it, then the lot as it was
        let was = s.built.get(bbl).cloned();
        let was_graded = s.gradesOf.as_ref().map(|m| m.get(bbl).cloned());
        s.built.set(bbl, b);
        if let Some(g) = &grades { s.gradesOf.get_or_insert_with(JsMap::new).set(bbl, g.clone()); }
        let rec = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl);
        match was { Some(b) => { s.built.set(bbl, b); } None => { s.built.remove(bbl); } }
        match (was_graded, s.gradesOf.as_mut()) {
            (None, _) => s.gradesOf = None,
            (Some(Some(g)), Some(m)) => { m.set(bbl, g); }
            (Some(None), Some(m)) => { m.remove(bbl); }
            _ => {}
        }
        let rec = rec?;
        let mut bones = p.get(bbl)?.clone();
        if !reuse { bones.yearBuilt = rec.yearBuilt; }
        bones.buildSpec = Some(JsNum(spec));
        bones.grades = grades.clone();
        let ceiling = rent::cond_ceiling(&bones, month);
        let at = |x: f64| crate::jsnum::min(ceiling, crate::land::value::opening_cond_idx(x));
        let new = if grades.is_some() { [0, 1, 2, 3].map(|i| at(parts::part_spec(&bones, i))) } else { [at(spec); 4] };
        let mut h: Holding = serde_json::from_value(serde_json::json!({ "bbl": bbl, "boughtM": month, "costBasis": 0, "loan": null, "condition": "good", "tenants": [], "cfHistory": [] })).ok()?;
        h.condIdx = Some(JsNum(if grades.is_some() { parts::parts_mean(&new) } else { new[0] }));
        h.parts = Some(parts::to(new));
        h.svcIdx = Some(JsNum(0.70));
        let ops = s.opsPolicy.as_ref();
        h.service = Some(JsNum(ops.map_or(0.0, |o| o.service.0)));
        h.plan = Some(JsNum(ops.map_or(1.0, |o| o.plan.0)));
        h.lastCapM = Some(JsNum(month));
        h.deliveredM = Some(JsNum(month));
        // taxed on what the lot is assessed at and the work on it, as at delivery
        let (cost, lot) = (f("costTotal").unwrap_or(0.0), s.holdings.get(bbl));
        h.assessed = Some(JsNum(lot.map_or_else(|| f("landBasis").unwrap_or(0.0), |x| x.assessed.map_or(x.costBasis.0, |v| v.0)) + cost));
        h.groundRentOut = s.holdings.get(bbl).and_then(|x| x.groundRentOut.clone());
        if let Some(a) = plan.get("taxAbate").filter(|a| !a.is_null()) {
            let g = |k: &str| a.get(k).and_then(|v| v.as_f64()).unwrap_or(0.0);
            h.taxAbate = Some(HoldingTaxAbate { pct: JsNum(g("pct")), untilM: JsNum(month + g("years") * 12.0) });
        }
        if mix.get("multifamily").is_some_and(|v| v.0 > 0.0) { h.occ = Some(JsNum(0.0)); }
        h.tenants = signed.iter().map(|b| {
            let rec = b.recovery.as_str();
            devmonth::tenant(&b.name, b.r#use.as_str(), b.sector, b.ind, b.credit.0, b.sf.0, b.rentPsf.0, rec == "nnn", rec, month, month + b.termM.0, b.bumpPct, leasereads::deposit_for(b.rentPsf.0, b.sf.0, b.credit.0))
        }).collect();
        let mut shell = JsMap::new();
        for u in leasedesk::leasable_uses(&rec) {
            if u == "multifamily" { continue; }
            let free = crate::jsnum::round(leasereads::use_vacant_sf(&rec, &h, &u, Some(month)));
            if free > 0.0 { shell.set(&u, JsNum(free)); }
        }
        h.shellSf = if shell.is_empty() { None } else { Some(shell) };
        let value = crate::jsnum::round(credit::live_holding_value(s, &mut streetmonth::DeskViews::new(p), &rec, &h));
        let leased = appraise::held_occupancy(&rec, &s.econ, &HoldView::of(&h));
        let sell = if value > 0.0 { (1.0 - sale::sale_tax_quote(&h, value, s).0 / value) * 100.0 } else { 0.0 };
        let (site, share) = if h.groundRentOut.is_some() { (0.0, 1.0) } else { site_once_let(s, &rec, &h) };
        Some(serde_json::json!({ "value": jn(value), "leased": jn(leased), "sellPct": jn(sell), "site": jn(site), "siteShare": jn(share) }))
    })
}

/// dev.ts classBuildCostPsf: a gross foot of the class built today, ex land, on the three-floor reference shell.
/// class_build_cost_psf by what it pays for, dollars a gross foot: materials and site labour at the contractor's own cost, the
/// contractor's markup (the index over its inputs, contractors.rs), and the soft costs with the contingency. `heights` is the
/// whole foot at each number of floors, on the use's typical floor (value.rs use_cost_sized): offices and flats, which are what is built tall.
pub fn build_cost_read(ci: f64, inputs: Option<f64>, k: &str) -> Value {
    use crate::land::value as v;
    let (i, all) = (crate::month::devplan::class_ix(k), class_build_cost_psf(ci, k));
    let hard = all / ((1.0 + v::SOFT_COST) * (1.0 + v::CONTINGENCY));
    let own = inputs.filter(|x| *x > 0.0).map(|x| hard * x / ci);
    let heights: Vec<Value> = if i == crate::land::market::OFFICE || i == crate::land::market::MULTIFAMILY {
        [3.0, 5.0, 10.0, 20.0, 30.0, 40.0, 60.0].iter().map(|&f| {
            let at = v::use_cost_sized(i, f, 1.0, 0.0) * ci * (1.0 + v::SOFT_COST) * (1.0 + v::CONTINGENCY);
            serde_json::json!({ "floors": f, "psf": jn(at) })
        }).collect()
    } else { Vec::new() };
    serde_json::json!({ "total": jn(all), "inputs": own.map_or(Value::Null, jn), "markup": own.map_or(Value::Null, |x| jn(hard - x)), "soft": jn(all - hard), "heights": heights })
}
fn class_build_cost_psf(ci: f64, k: &str) -> f64 {
    let i = crate::month::devplan::class_ix(k);
    crate::land::value::HARD_COST_PSF[i] * crate::land::value::construction_type_mult(i, 3.0) * ci * (1.0 + crate::land::value::SOFT_COST) * (1.0 + crate::land::value::CONTINGENCY)
}
/// dev.ts cityValueToReplacement: the town's finished product (value.ts classValuePsf, per gross foot of the reference
/// shell) over what it costs to build, weighted by the stock.
fn city_value_to_replacement(e: &Econ) -> f64 {
    let (mut v, mut c) = (0.0, 0.0);
    for k in ["office", "retail", "multifamily", "industrial"] {
        let value = crate::month::citygov::class_value_psf(e, k, None) * crate::month::supply::rentable_from_spec(45_000.0, 3.0) / 45_000.0;
        let w = crate::jsnum::max(1.0, e.stock.get(k).map_or(1.0, |x| x.0));
        v += value * w;
        c += class_build_cost_psf(e.costIdx.0, k) * w;
    }
    if c > 0.0 { v / c } else { 1.0 }
}

/// value.ts withPartGrade: the record once part `part` is at grade `g` (the grades with that one changed, the spec read
/// from them).
fn with_part_grade(rec: &ParcelRecord, part: usize, g: f64) -> ParcelRecord {
    let s0 = rec.buildSpec.map_or(0.5, |v| v.0);
    let mut grades = rec.grades.clone().unwrap_or(BuildGrades { bones: JsNum(s0), roof: JsNum(s0), facade: JsNum(s0), mech: JsNum(s0), lobby: JsNum(s0) });
    match part { 0 => grades.roof = JsNum(g), 1 => grades.facade = JsNum(g), 2 => grades.mech = JsNum(g), _ => grades.lobby = JsNum(g) }
    let mut r = rec.clone();
    r.buildSpec = Some(JsNum(lots::spec_of_grades(&grades)));
    r.grades = Some(grades);
    r
}
/// dev.ts programEffect: what the job does to the part, the condition, the rent and (the plant) the operating cost.
fn program_effect(s: &GameState, rec: &ParcelRecord, h: &Holding, id: &str, part: usize, grade: Option<f64>) -> Value {
    use crate::month::{holding, parts};
    let month = s.month.0;
    let ps = parts::parts_now(rec, h, month);
    let from_part = ps[part];
    let g = grade_for(rec, part, grade);
    let to_part = match g { None => crate::jsnum::max(from_part, parts::part_new(rec, month, part)), Some(g) => parts::part_new(&with_part_grade(rec, part, g), month, part) };
    let due = parts::part_due_m(rec, part, from_part, month);
    let state = if parts::jobs_on(h).any(|p| p.id == id) { "running" } else if due <= month { "due" } else { "fresh" };
    let from = h.condIdx.map_or_else(|| parts::parts_mean(&ps), |v| v.0);
    let mut after = ps; after[part] = to_part;
    let to = parts::parts_mean(&after);
    let rec1 = match g { None => rec.clone(), Some(g) => with_part_grade(rec, part, g) };
    let r0 = crate::month::value::market_rent_psf_yr(rec, &s.econ, holding::cond_grade(from), Some(from));
    let r1 = crate::month::value::market_rent_psf_yr(&rec1, &s.econ, holding::cond_grade(to), Some(to));
    let mut opex_pct = 0.0;
    if part == 2 && rec.class != AssetClass::Land {
        let cls = rec.class.as_str();
        let v0 = holding::HoldView::of(h);
        let mut v1 = holding::HoldView::of(h);
        v1.systems_done = true; v1.parts = Some(after); v1.cond_idx = Some(to);
        let a = holding::managed_opex_psf(cls, &s.econ, holding::plant_save(rec, &v0), h.service.map(|v| v.0));
        let b = holding::managed_opex_psf(cls, &s.econ, holding::plant_save(&rec1, &v1), h.service.map(|v| v.0));
        opex_pct = if a > 0.0 { b / a - 1.0 } else { 0.0 };
    }
    // Planning amount only. Today's price grown at expected inflation, discounted
    // at the property's required return. Ordinary wear is already in as-is income.
    let psf = T::PROGRAMS.iter().find(|x| x.0 == id).unwrap().1;
    let price = crate::jsnum::round(crate::month::dealview::program_area(rec, id) * psf
        * crate::month::dealview::spec_cost_mult(grade.unwrap_or_else(|| parts::part_spec(rec, part))) * s.econ.costIdx.0);
    let inflation = s.econ.nat.as_ref().map_or(0.02, |n| n.inflExp.0);
    // (the return the building's own appraisal reads it at: the cap rate its value page shows)
    let mk = crate::month::land::market_kept(&s.econ);
    let lp = crate::month::value::LandPx::new(&s.econ, mk.as_deref());
    let cap = crate::month::appraise::holding_value_parts(&lp, rec, &s.econ, &holding::HoldView::of(h), Some(month)).cap;
    let months = T::PROGRAMS.iter().find(|x| x.0 == id).unwrap().2;
    // (a building bought this month has no parts on its record yet: without them the job under way was read as not begun in the
    // building as it stands and as done in the one after, so its gain was added to every other job's)
    let hv = holding::HoldView { parts: Some(ps), ..holding::HoldView::of(h) };
    let sum = crate::month::renovation::job(s, &lp, rec, &hv, &rec1, after, part == 2, months, price);
    // (against the appraisal as the deed carries it)
    let mark = crate::month::renovation::marked(s, &lp, rec, &holding::HoldView::of(h), &rec1, after, part == 2);
    let counted: Vec<&str> = PROGRAMS.iter().filter(|x| mark.done >> x.2 & 1 == 1).map(|x| x.0).collect();
    let rate = cap + crate::month::dealview::underwritten_growth_pct(&s.econ) / 100.0;
    let due_pv = if state == "running" { 0.0 } else if due <= month { price }
        else { price * crate::fmath::pow((1.0 + inflation) / (1.0 + rate), (due - month) / 12.0) };
    // Return display scores with the quote. A second, asynchronous read on a
    // just-returned index could show a replacement taking condition to zero.
    let score = super::valuereads::cond_score_100;
    serde_json::json!({ "state": state, "dueM": jn(due), "duePV": jn(due_pv),
        "partBefore": jn(score(from_part)), "partAfter": jn(score(to_part)),
        "buildingBefore": jn(score(from)), "buildingAfter": jn(score(to)), "partFrom": jn(from_part), "partTo": jn(to_part), "condFrom": jn(from), "condTo": jn(to),
        "rentPct": jn(if r0 > 0.0 { r1 / r0 - 1.0 } else { 0.0 }), "opexPct": jn(opex_pct),
        "rentNow": jn(sum.rent_now), "rent": jn(sum.rent), "left": jn(sum.left),
        "adds": jn(mark.adds), "counted": { "ids": counted, "cost": jn(mark.cost), "gain": jn(mark.gain) } })
}

/// dev.ts equityStretchPeek: equityStretch's read without striking the month's memo (the desk reads, it does not move).
fn equity_stretch_peek(s: &GameState) -> f64 {
    let e = &s.econ;
    let of = |n: Option<f64>, u: Option<f64>| match (n, u) { (Some(n), Some(u)) if u < 0.98 => crate::jsnum::max(0.5, crate::jsnum::min(2.5, (1.0 - n) / (1.0 - u))), _ => 1.0 };
    let (n0, u0) = (e.ltcNow.map(|v| v.0), e.ltcUsual.map(|v| v.0));
    if e.ltcUsualM.map(|v| v.0) == Some(s.month.0) { return of(n0, u0); }
    let d = crate::month::devdesk::DESKS.iter().find(|d| d.0 == T::CONSTRUCTION_LENDER).unwrap();
    let mut mix = JsMap::new(); mix.set("office", JsNum(1.0));
    let base = crate::month::devdesk::construction_ltc(&mix, e.creditIdx.0, e.constructionAppetite.map_or(1.0, |v| v.0));
    let now = crate::jsnum::fixed(crate::jsnum::max(0.0, crate::jsnum::min(d.4, base * d.3)), 3);
    if !now.is_finite() { return of(n0, u0); }
    of(Some(now), Some(match u0 { None => now, Some(u) => u + (now - u) / 36.0 }))
}

/// The record an argument names (its bbl), resolved as the interface resolves it.
fn rec_arg(s: &GameState, args: &[Value], i: usize) -> Option<ParcelRecord> {
    let b = super::text(args, i);
    lots::with_parcels(|p| lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &b))
}
/// A built class's place in the kernel's tables; None for any other use.
fn class_ix(u: &str) -> Option<usize> { ["office", "retail", "multifamily", "industrial"].iter().position(|c| *c == u) }
/// proforma.ts dominantOf: the first key holding the largest share ("office" for none); a missing or null share is 0
/// (`mix[k] ?? 0`). The mix comes as an object in its written order, or as its entries (`[[use, share], ...]`).
fn dominant_of_arg() -> String {
    use super::Ordered;
    let share = |v: &Ordered| match v { Ordered::Num(n) => *n, _ => 0.0 };
    let pairs: Vec<(String, f64)> = match super::ordered_arg(0) {
        Some(Ordered::Obj(m)) => m.0.iter().map(|(k, v)| (k.to_string(), share(v))).collect(),
        Some(Ordered::Arr(a)) => a.iter().filter_map(|e| match e {
            Ordered::Arr(kv) => match kv.first() { Some(Ordered::Text(k)) => Some((k.clone(), kv.get(1).map_or(0.0, share))), _ => None },
            _ => None,
        }).collect(),
        _ => Vec::new(),
    };
    let (mut best, mut bv): (Option<&str>, f64) = (None, f64::NEG_INFINITY);
    for (k, v) in &pairs { if best.is_none() || *v > bv { best = Some(k); bv = *v; } }
    best.unwrap_or("office").to_string()
}
/// The most floor area to a lot's own size that could stand on it (a landmark keeps what it has).
fn far_max_for(r: &ParcelRecord) -> f64 { let c = crate::land::value::MAX_COVERAGE[0]; r.frozenFar.map_or_else(|| c * max_floors_for(r, c, None), |f| f.0) }
/// proforma.ts maxCoverageFor: a use's own limit; a mixed programme's, the tightest of its uses' (devMix's stack when
/// none is given).
fn max_coverage_for(u: &str, mix: Option<&JsMap<JsNum>>) -> f64 {
    if u != "mixed" { return crate::jsnum::min(1.0, class_ix(u).map_or(1.0, |i| crate::land::value::MAX_COVERAGE[i])); }
    let m = crate::month::devplan::normalize_mix(&mix.cloned().unwrap_or_default());
    let mut cap = 1.0;
    for (k, v) in m.0.iter() { if v.0 > 0.0 { cap = crate::jsnum::min(cap, class_ix(k).map_or(1.0, |i| crate::land::value::MAX_COVERAGE[i])); } }
    cap
}
/// proforma.ts maxFloorsFor: the storeys the envelope allows at the coverage, the plate's slenderness and core, and the
/// use's own limit (shops and sheds two).
fn max_floors_for(r: &ParcelRecord, coverage: f64, u: Option<&str>) -> f64 {
    use crate::jsnum::{max, min};
    let c = max(0.08, coverage);
    let f = |x: Option<JsNum>| x.map_or(0.0, |v| v.0);
    let kept = max(1.0, r.frozenFar.map_or(f64::INFINITY, |v| (v.0 / c).ceil()));
    let physical = min(kept, crate::land::value::physical_max_floors(r.lotArea.0 * c, f(r.lotFront), f(r.lotDepth)));
    match u { Some("retail") => min(physical, 2.0), Some("industrial") => min(physical, 2.0), _ => physical }
}

/// bands.ts scoreDraw: how much more often a tenant looking in the class's bands lands on a building of this score than
/// on the average empty foot (1 with no bands).
fn score_draw(e: &Econ, k: &str, score: f64) -> f64 {
    let Some(bk) = e.bands.as_ref().and_then(|b| b.get(k)) else { return 1.0 };
    let at = |v: &[JsNum], i: usize| v.get(i).map_or(f64::NAN, |x| x.0);
    let p = e.playerNow.as_ref().and_then(|p| p.band.as_ref()).and_then(|b| b.get(k));
    let n = 10;
    let vac: Vec<f64> = (0..bk.stock.len()).map(|b| crate::jsnum::max(0.0, at(&bk.stock, b) - at(&bk.occ, b)) + p.map_or(0.0, |p| crate::jsnum::max(0.0, at(&p.sf, b) - at(&p.occ, b)))).collect();
    let vac_all = vac.iter().fold(0.0, |a, v| a + v);
    let occ_all = bk.occ.iter().fold(0.0, |a, v| a + v.0);
    if !(vac_all > 0.0) || !(occ_all > 0.0) { return 1.0; }
    let d_here = crate::month::rent::score_rent_mult(e, k, score) * crate::jsnum::max(0.05, 1.0);
    let centre = |b: usize| b as f64 * 10.0 + 5.0;
    let (mut here, mut avg) = (0.0, 0.0);
    for j in 0..n {
        let lookers = at(&bk.occ, j) / occ_all;
        if !(lookers > 0.0) { continue; }
        let mut w_all = 0.0;
        for i in 0..n { w_all += crate::month::bands::move_odds(centre(j), at(&bk.rent, j), centre(i), at(&bk.rent, i)) * vac.get(i).copied().unwrap_or(f64::NAN); }
        if !(w_all > 0.0) { continue; }
        here += lookers * crate::month::bands::move_odds(centre(j), at(&bk.rent, j), score, d_here) / w_all;
        avg += lookers / vac_all;
    }
    if avg > 0.0 { here / avg } else { 1.0 }
}
/// capplan.ts capRead: the building at a condition: its grade, its rent, its draw on the bands, its value.
fn cap_read(s: &GameState, rec: &ParcelRecord, idx: f64) -> Value {
    let grade = crate::month::holding::cond_grade(idx);
    let use_ = crate::month::leasereads::dominant_use(rec);
    let mk = crate::month::land::market_of(&s.econ);
    let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
    serde_json::json!({ "condIdx": jn(idx), "grade": grade,
        "rentPsf": jn(crate::month::value::market_rent_psf_yr(rec, &s.econ, grade, Some(idx))),
        "draw": jn(score_draw(&s.econ, &use_, crate::month::rent::overall_score(rec, &s.econ, Some(&use_), Some(idx)))),
        "value": jn(crate::month::value::asset_value(&lp, rec, &s.econ, grade, Some(idx))) })
}
/// value.ts stepParts: a month's wear on each part, and (when the plan was paid) its upkeep back, under the ceiling.
fn step_parts(rec: &ParcelRecord, p: &mut [f64; 4], wear: f64, month: f64, kept: bool, ceil: f64) {
    use crate::month::parts;
    let leaking = parts::roof_leaking(p);
    for i in 0..4 {
        p[i] -= parts::part_wear(rec, i, wear);
        if kept { p[i] += parts::part_upkeep_back(rec, i, wear, month, leaking); }
        p[i] = crate::jsnum::max(0.20, crate::jsnum::min(ceil, p[i]));
    }
}
/// The parts a capital plan starts from: the holding's, else what the next month will make of its condition.
fn parts0(rec: &ParcelRecord, h: &Holding, month: f64) -> [f64; 4] {
    crate::month::parts::parts_now(rec, h, month)
}
/// capplan.ts capPath: the building under a capital plan (0 Defer, 1 Maintain) year by year, and where it ends;
/// `bump` replaces a part at a month (programRows).
fn cap_path(s: &GameState, rec: &ParcelRecord, h: &Holding, plan: usize, years: f64, bump: Option<(f64, usize)>) -> Value {
    use crate::month::{leasedesk as ld, parts};
    let mult = if plan == 0 { 0.0 } else { 1.0 };
    let repl = crate::month::value::replacement_cost(rec, &s.econ);
    let mut p = parts0(rec, h, s.month.0);
    let mut idx = h.condIdx.map_or_else(|| crate::month::rent::initial_cond_idx(rec, h.boughtM.0, Some(h.condition.as_str())), |v| v.0);
    let (mut out, mut total) = (Vec::new(), 0.0);
    let mut y = 0.0;
    while y < years {
        let mut spend = 0.0;
        for m in 0..12 {
            let k = y * 12.0 + m as f64;
            let q = s.month.0 + k + 1.0;
            let wear = ld::cond_wear(rec, q);
            let ceil = crate::month::rent::cond_ceiling(rec, q);
            let bill = ld::cap_plan_bill_mo(repl, wear, mult);
            if bill > 0.0 { spend += bill; }
            step_parts(rec, &mut p, wear, q, bill > 0.0, ceil);
            if let Some((at, part)) = bump { if k + 1.0 == at { p[part] = crate::jsnum::max(p[part], building_new(rec, q)); } }
            idx = parts::parts_mean(&p);
        }
        total += spend;
        out.push(serde_json::json!({ "yr": jn(y + 1.0), "spend": jn(spend), "condIdx": jn(idx) }));
        y += 1.0;
    }
    serde_json::json!({ "plan": plan, "label": if plan == 0 { "Defer" } else { "Maintain" }, "years": out, "total": jn(total), "end": cap_read(s, rec, idx) })
}
/// capplan.ts programRows: each job, what it costs and lifts, and where the building ends with it done.
fn program_rows(s: &GameState, rec: &ParcelRecord, h: &Holding, years: f64) -> Value {
    let plan = if h.plan.is_some_and(|v| v.0 == 0.0) { 0 } else { 1 };
    Value::Array(PROGRAMS.iter().map(|&(id, label, part)| {
        let fx = program_effect(s, rec, h, id, part, None);
        let months = T::PROGRAMS.iter().find(|x| x.0 == id).unwrap().2;
        let end = cap_path(s, rec, h, plan, years, Some((months, part)))["end"].clone();
        let cost = crate::jsnum::round(crate::month::dealview::program_area(rec, id) * T::PROGRAMS.iter().find(|x| x.0 == id).unwrap().1
            * crate::month::dealview::spec_cost_mult(crate::month::parts::part_spec(rec, part)) * s.econ.costIdx.0);
        let f = |k: &str| fx[k].as_f64().unwrap_or(f64::NAN);
        serde_json::json!({ "id": id, "label": label, "cost": jn(cost), "months": jn(months), "lift": jn(f("condTo") - f("condFrom")), "end": end,
            "dueM": fx["dueM"].clone(), "running": fx["state"] == "running" })
    }).collect())
}
/// capplan.ts partSchedule: when each part falls due over the years under the holding's plan, and its job's cost
/// (the part new again once replaced).
fn part_schedule(s: &GameState, rec: &ParcelRecord, h: &Holding, years: f64) -> Value {
    use crate::month::{leasedesk as ld, parts};
    let mult = if h.plan.is_some_and(|v| v.0 == 0.0) { 0.0 } else { 1.0 };
    let repl = crate::month::value::replacement_cost(rec, &s.econ);
    let mut p = parts0(rec, h, s.month.0);
    let running = parts::job_bits(h);
    let mut rows = Vec::new();
    let mut m = 0.0;
    while m <= years * 12.0 {
        let q = s.month.0 + m;
        if m > 0.0 {
            let wear = ld::cond_wear(rec, q);
            step_parts(rec, &mut p, wear, q, ld::cap_plan_bill_mo(repl, wear, mult) > 0.0, crate::month::rent::cond_ceiling(rec, q));
        }
        for (k, &(id, label, part)) in PROGRAMS.iter().enumerate() {
            let _ = k;
            if m == 0.0 && running >> part & 1 == 1 { continue; }
            let new = building_new(rec, q);
            if parts::part_due_m(rec, part, p[part], q) <= q && new - p[part] >= 0.005 {
                let cost = crate::jsnum::round(crate::month::dealview::program_area(rec, id) * T::PROGRAMS.iter().find(|x| x.0 == id).unwrap().1
                    * crate::month::dealview::spec_cost_mult(parts::part_spec(rec, part)) * s.econ.costIdx.0);
                rows.push(serde_json::json!({ "part": parts::PART_IDS[part], "label": label, "m": jn(q), "cost": jn(cost) }));
                p[part] = new;
            }
        }
        m += 1.0;
    }
    Value::Array(rows)
}

/// value.ts partNew with no part: where the building opens today (its own spec, not a part's), as capplan.ts reads it.
fn building_new(rec: &ParcelRecord, month: f64) -> f64 {
    crate::jsnum::min(crate::month::rent::cond_ceiling(rec, month), crate::land::value::opening_cond_idx(rec.buildSpec.map_or(0.5, |v| v.0)))
}

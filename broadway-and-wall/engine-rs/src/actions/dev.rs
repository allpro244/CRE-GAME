//! The player's development and planning actions (dev.ts, zoning.ts): the house policy, a landmark contested,
//! a variance filed.
use serde_json::Value;
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::month::{credit, lots, planning, streetmonth};
use crate::month::tables as T;
use super::{arg, num, Outcome};

fn news(s: &mut GameState, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
}
fn money(x: f64) -> String { crate::month::demand::money(x) }

/// The dev actions this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    let o = run_on(name, s, args)?;
    // each answers on a clone (cloneState), which carries no noted reserves (GameState.monthReserve)
    if o.err.is_none() { s.monthReserve = None; }
    Some(o)
}
fn run_on(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "setOpsPolicy" => set_ops_policy(s, arg(args, 0), arg(args, 1)),
        "contestLandmark" => contest_landmark(s, &super::text(args, 0)),
        "demolish" => demolish(s, &super::text(args, 0)),
        "proposeBuildToSuit" => propose_build_to_suit(s, &super::text(args, 0), &super::text(args, 1), num(args, 2), arg(args, 3).as_f64().unwrap_or(0.62), arg(args, 4).as_f64()),
        "startProgram" => start_program(s, &super::text(args, 0), &super::text(args, 1), arg(args, 2).as_f64()),
        "fileVariance" => { let t = num(args, 1); file_variance(s, &super::text(args, 0), if t.is_nan() && arg(args, 1).is_null() { None } else { Some(t) }) }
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
pub fn set_ops_policy(s: &mut GameState, ops: &Value, apply: &Value) -> Outcome {
    let Ok(ops) = serde_json::from_value::<GameStateOpsPolicy>(ops.clone()) else { return Outcome::err("setOpsPolicy: no policy") };
    // `applyToBook = true`: an argument left out is true, any other read as JavaScript reads it
    let apply = match apply { Value::Null => true, Value::Bool(b) => *b, Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0), Value::String(t) => !t.is_empty(), _ => true };
    s.opsPolicy = Some(ops.clone());
    if apply {
        let st = ask_stance_of_pct(ask_pct_of_stance(ops.stance.map(|v| v.0)));
        for (_, h) in s.holdings.0.iter_mut() {
            if h.groundLeased == Some(true) { continue; }
            h.service = Some(ops.service); h.plan = Some(ops.plan); h.stance = Some(JsNum(st));
        }
        // types.ts serviceSpec / planSpec labels
        let service = match ops.service.0 { x if x == -1.0 => "lean", x if x == 1.0 => "institutional", _ => "market" };
        let plan = if ops.plan.0 == 0.0 { "defer" } else { "maintain" };
        let ask = if st > 0.0 { "push rents" } else if st < 0.0 { "fill space" } else { "ask the market" };
        news(s, format!("House policy: {ask}, buildings run {service}, capital plan {plan}. Applies to all holdings from this month."));
    }
    Outcome::ok()
}

/// zoning.ts contestLandmark: counsel paid now; the vote reads the hardship test when it sits.
pub fn contest_landmark(s: &mut GameState, bbl: &str) -> Outcome {
    let designated = s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some());
    let cal = s.landmarkCalendar.as_ref().and_then(|c| c.get(bbl)).cloned().or_else(|| designated.then(||
        GameStateLandmarkCalendarEntry { calM: s.month, voteM: JsNum(s.month.0 + planning::HEARING_M), contest: None, designated: Some(true) }));
    let Some(cal) = cal else { return Outcome::err("The commission has not calendared this building.") };
    if s.holdings.get(bbl).is_none() { return Outcome::err("Only the owner can contest a designation."); }
    if cal.contest.is_some() { return Outcome::err("You are already contesting it."); }
    lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        let rec = lots::resolve_rec(p, s, &mut snap, bbl).filter(planning::is_built);
        let Some(rec) = rec else { return Outcome::err("There is no building here to designate.") };
        let mk = crate::month::land::market_of(&s.econ);
        let (noi, needed, hardship, counsel) = planning::hardship(s, &crate::month::value::LandPx::new(&s.econ, mk.as_ref()), &rec, bbl);
        let (_, _, total) = credit::spendable(s, &mut dv, p, &mut snap, true);
        if total < counsel { return Outcome::err(format!("Counsel for the hearing {}; available {}.", money(counsel), money(total))); }
        credit::fund_and_book(s, &mut dv, p, &mut snap, counsel, "dev", true, Some(bbl));
        let m = s.month;
        s.landmarkCalendar.get_or_insert_with(JsMap::new).set(bbl, GameStateLandmarkCalendarEntry {
            contest: Some(GameStateLandmarkCalendarEntryContest { by: "player".into(), m, cost: JsNum(counsel) }), ..cal.clone() });
        let address = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl).map_or(bbl.to_string(), |r| r.address);
        let d = cal.designated == Some(true);
        news(s, format!("Counsel retained to {} of {address} ({}). The commission {} {}. {}",
            if d { "apply for hardship relief from the landmarking" } else { "contest the landmarking" }, money(counsel),
            if d { "hears it" } else { "votes" }, crate::month::econ::month_label(cal.voteM.0),
            if hardship { format!("Today the building earns {} a year against the {} a reasonable return needs, so the hardship case holds.", money(noi), money(needed)) }
            else { format!("Today it earns {} a year, over the {} a reasonable return needs, so the hardship case does not hold yet.", money(noi), money(needed)) }));
        Outcome { msg: Some("Contested.".into()), ..Default::default() }
    })
}

/// zoning.ts fileVariance: the application filed, its fees paid from cash and the line.
pub fn file_variance(s: &mut GameState, bbl: &str, target_far: Option<f64>) -> Outcome {
    if s.holdings.get(bbl).is_none() { return Outcome::err("You must own it to apply."); }
    let pending = match (&s.varianceApps, &s.varianceApp) {
        (Some(a), _) => a.clone(),
        (None, Some(a)) => { let mut m = JsMap::new(); m.set(&a.bbl, a.clone()); m }
        _ => JsMap::new(),
    };
    if pending.get(bbl).is_some() { return Outcome::err("Application already pending for this site."); }
    if s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) { return Outcome::err("Landmarked; the envelope cannot change."); }
    lots::with_parcels(|p| {
        let Some(q) = planning::quote_core(s, p, bbl, target_far) else {
            let rec = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl);
            let Some(rec) = rec else { return Outcome::err("There is no parcel there to apply about.") };
            if rec.lotArea.0 == 0.0 || rec.lotArea.0.is_nan() {
                return Outcome::err(if s.merged.as_ref().is_some_and(|m| m.get(bbl).is_some()) {
                    format!("{} is part of an assemblage — its land has moved into the site it was folded into. Apply on the parent lot, which is the one the board thinks exists.", rec.address)
                } else {
                    format!("{} has no lot area on record, so there is no site to grant relief on. That is a fault rather than a rule — please report the address.", rec.address)
                });
            }
            return Outcome::err("Nothing to apply for here.");
        };
        let (cost, months) = planning::quote_terms(s, bbl, &q);
        let u = planning::use_core(s, p, bbl, &q);
        let findings = planning::findings_of(s, p, bbl, &q, &u);
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        let (cash, line, total) = credit::spendable(s, &mut dv, p, &mut snap, true);
        if total < cost { return Outcome::err(format!("Application fees {}; available {} ({} cash, {} on the line).", money(cost), money(total), money(cash), money(line))); }
        credit::fund_and_book(s, &mut dv, p, &mut snap, cost, "dev", true, Some(bbl));
        let m = s.month.0;
        let mut apps = pending;
        apps.set(bbl, VarianceApplication { bbl: bbl.into(), filedM: JsNum(m), decideM: JsNum(m + months), cost: JsNum(cost), grant: JsNum(q.grant), targetFar: Some(JsNum(q.target)), odds: None });
        s.varianceApps = Some(apps);
        s.varianceApp = None;
        let address = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl).map_or(bbl.to_string(), |r| r.address);
        news(s, format!("Application filed at {address}: {} FAR over the district maximum. The board sits {}; on today's record counsel reads it {}.",
            crate::fmt::to_fixed(q.grant, 1), crate::month::econ::month_label(m + months), planning::findings_line_full(&findings)));
        Outcome { msg: Some("Filed.".into()), ..Default::default() }
    })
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
    if h.groundLeased == Some(true) || s.groundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) {
        return Outcome::err("The ground lessee controls the building; it cannot be demolished.");
    }
    if let Some(why) = super::consent_for(s, Some(h), super::Consent::Redevelop) { return Outcome::err(why); }
    if h.groundRentOut.is_some() { return Outcome::err("You sold the land under this building. Buy the land back first."); }
    if rec.class == AssetClass::Land || rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { return Outcome::err("No building to demolish."); }
    if s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) { return Outcome::err("Landmarked; demolition not permitted."); }
    if s.landmarkCalendar.as_ref().is_some_and(|l| l.get(bbl).is_some()) { return Outcome::err("Calendared for landmarking: nothing comes down until the commission votes."); }
    if s.developments.get(bbl).is_some() { return Outcome::err("Construction is already underway."); }
    if h.sale.is_some() { return Outcome::err("It is listed for sale. Withdraw the listing first."); }
    if h.loan.val().is_some() || h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0) > 0.0 { return Outcome::err("Pay off the mortgage before demolishing."); }
    let leased = h.tenants.iter().fold(0.0, |a, t| a + t.sf.0) + lots::use_rentable_sf(&rec, "multifamily") * h.occ.map_or(0.0, |v| v.0);
    if leased / crate::jsnum::max(1.0, lots::rentable_sf(&rec)) > 0.2 {
        return Outcome::err("Cannot demolish occupied space. Halt leasing and let leases expire, or buy them out (Leasing).");
    }
    let cost = crate::month::value::wreck_cost(rec.bldgArea.0, s.econ.costIdx.0);
    let mut dv = streetmonth::DeskViews::new(p);
    let (cash, line, total) = credit::spendable(s, &mut dv, p, &mut snap, true);
    if total < cost { return Outcome::err(format!("Demolition costs {}; available {} ({} cash, {} on the line).", money(cost), money(total), money(cash), money(line))); }
    credit::fund_and_book(s, &mut dv, p, &mut snap, cost, "capex", true, Some(bbl));
    s.built.set(bbl, BuiltOverride { class: BuiltClassOrLand::from_js("land").unwrap(), design: None, mix: None, bldgArea: JsNum(0.0), floors: JsNum(0.0), buildSpec: None,
        yearBuilt: JsNum(0.0), suites: None, cov: None, product: None, draw: None, anchors: None, house: None });
    let dep = crate::month::deedexit::deposits_on(s.holdings.get(bbl).unwrap());
    crate::month::signing::move_deposit(s, bbl, -dep);
    let m = s.month;
    let nh = s.holdings.get_mut(bbl).unwrap();
    nh.tenants.clear();
    nh.occ = None; nh.makeReady = None; nh.deliveredM = None; nh.shellSf = None; nh.leasingHold = None;
    nh.condition = Condition::Standard;
    nh.lastCapM = Some(m);
    s.lois.retain(|l| l.bbl != bbl);
    crate::month::groundlease::restrike_appraisal(s, &mut dv, p, bbl);
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text: format!("Demolished · {} · {}. Vacant site.", rec.address, money(cost)), bbl: None, why: None, lease: None });
    Outcome::ok()
}

/// dev.ts PROGRAMS: (id, label, part index: 0 roof, 1 facade, 2 mech, 3 lobby).
const PROGRAMS: [(&str, &str, usize); 4] = [("roof", "Roof", 0), ("facade", "Facade", 1), ("systems", "Mechanicals", 2), ("lobby", "Lobby", 3)];
/// value.ts buildTier(spec).label
fn tier_label(spec: f64) -> &'static str {
    match crate::month::playerquote::build_tier(spec) { "value" => "Value", "premium" => "Premium", "trophy" => "Trophy", _ => "Standard" }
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
pub fn start_program(s: &mut GameState, bbl: &str, id: &str, grade: Option<f64>) -> Outcome {
    let before = s.clone();
    let o = lots::with_parcels(|p| start_program_uncapped(s, p, bbl, id, grade));
    if o.err.is_none() {
        if let Some(why) = super::advance_cap_refusal(&before, s) { return Outcome::err(why); }
    }
    o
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
    if h.groundLeased == Some(true) || s.groundLeases.as_ref().is_some_and(|x| x.get(bbl).is_some()) { return Outcome::err("The ground lessee controls the building and its capital plan."); }
    if rec.class == AssetClass::Land || rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { return Outcome::err("Nothing to improve on a vacant lot."); }
    if let Some(why) = super::consent_for(s, Some(h), super::Consent::Redevelop) { return Outcome::err(why); }
    if h.program.is_some() { return Outcome::err("A capital program is already running."); }
    let c = h.condIdx.map_or(0.6, |v| v.0);
    let now = h.parts.as_ref().map_or([c, c, c, c], parts::of);
    if g.is_none() && now[part] >= parts::part_new(&rec, s.month.0, part) - 0.005 { return Outcome::err(format!("The {} here is as good as new.", label.to_lowercase())); }
    let cost_psf = T::PROGRAMS.iter().find(|x| x.0 == id).map(|x| (x.1, x.2)).unwrap();
    let cost = crate::jsnum::round(dealview::program_area(&rec, id) * cost_psf.0 * dealview::spec_cost_mult(g.unwrap_or_else(|| parts::part_spec(&rec, part))) * s.econ.costIdx.0);
    let mut dv = streetmonth::DeskViews::new(p);
    let (cash, line, total) = credit::spendable(s, &mut dv, p, &mut snap, true);
    if total < cost { return Outcome::err(format!("{label} costs {}; available {} ({} cash, {} on the line).", money(cost), money(total), money(cash), money(line))); }
    // beginProgram
    credit::fund_and_book(s, &mut dv, p, &mut snap, cost, "capex", true, Some(bbl));
    let until = s.month.0 + cost_psf.1;
    s.holdings.get_mut(bbl).unwrap().program = Some(HoldingProgram { id: id.into(), untilM: JsNum(until), grade: g.map(JsNum) });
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
    if s.btsProspects.as_ref().is_some_and(|x| x.get(bbl).is_some()) { return Outcome::err("Build-to-suit terms already signed. Accept them or return to spec first."); }
    if h.sale.is_some() { return Outcome::err("It is listed for sale. Withdraw the listing first."); }
    if h.groundOffer.is_some() { return Outcome::err("It is offered for ground lease. Withdraw that first."); }
    if s.groundLeases.as_ref().is_some_and(|x| x.get(bbl).is_some()) { return Outcome::err("That site is ground-leased; the lessee builds."); }
    if s.merged.as_ref().is_some_and(|x| x.get(bbl).is_some()) { return Outcome::err("That lot is part of an assemblage. Market the whole site."); }
    lots::with_parcels(|p| {
        let rec = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl);
        let Some(rec) = rec.filter(|r| r.class == AssetClass::Land && !(r.bldgArea.0 > 0.0)) else { return Outcome::err("Build-to-suit requires a vacant site.") };
        let _ = rec;
        let ask = crate::month::devplan::Ask { use_: use_.into(), floors, coverage, cost_mult: None, bts: None, land_basis: None, lead_m: 0.0, ltc_wanted: None, product: None, spec: 0.5, grades: None, mix: None, shell: false };
        let Some(plan) = crate::month::devplan::plan_development(s, p, bbl, &ask) else { return Outcome::err("That program does not fit this site.") };
        let m = s.month;
        let h = s.holdings.get_mut(bbl).unwrap();
        let prev = h.btsOffer.take();
        let same = prev.as_ref().is_some_and(|x| x.r#use.as_str() == use_ && x.floors.0 == plan.floors && (x.coverage.0 - coverage).abs() < 0.001
            && crate::month::devplan::bts_term_y(x.termY.map(|v| v.0)) == term_y);
        let prev = prev.filter(|_| same);
        h.btsOffer = Some(HoldingBtsOffer { r#use: BuiltClass::from_js(use_).unwrap(), floors: JsNum(plan.floors), coverage: JsNum(coverage), termY: Some(JsNum(term_y)),
            sinceM: prev.as_ref().map_or(m, |x| x.sinceM), lastWalk: prev.and_then(|x| x.lastWalk), lookAcc: None });
        Outcome { msg: Some(if same { "Still on the book — an anchor comes when one comes.".into() } else {
            format!("Build-to-suit listed · {} fl of {use_} · {} sf · {}-year term.", crate::fmt::number_to_string(plan.floors), crate::fmt::to_locale_string(crate::jsnum::round(plan.sf)), crate::fmt::number_to_string(term_y))
        }), ..Default::default() }
    })
}

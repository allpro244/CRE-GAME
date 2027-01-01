//! THE CRANES THAT WERE ALREADY UP (dev.ts `seedOpeningPipeline`, `openingProject`, `openingPlansDue`,
//! `openingFramesDue`, `rankQuotas`, `openingBuilderFirm`, `pastSpaceMarket`, and breakCityGround's backdated
//! branch). The town's builders are on the street from the first day, each with its share of the frames standing
//! and the sites signed for, found on its own canvass, decided on the market of the month each was decided.
use std::collections::HashMap;
use crate::jsnum::{fixed, max, min, round};
use crate::month::appr::BUILT_CLASSES;
use crate::month::citygrowth::TYPICAL_SF;
use crate::month::tables::{self as T, get};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};

/// devTeam.ts PROJECTS_PER_PM.
const PROJECTS_PER_PM: f64 = 3.0;

fn rec_of(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Option<std::sync::Arc<ParcelRecord>> {
    crate::month::lots::resolve_rec_shared(p, s, &crate::month::lots::TownSnap::new(s, p), bbl)
}
fn stock(e: &Econ, k: &str) -> f64 { e.stock.get(k).map_or(0.0, |v| v.0) }
fn mid_build(k: &str) -> f64 { let b = get(T::BUILD_MONTHS, k).unwrap(); (b[0] + b[1]) / 2.0 }

/// dev.ts openingPlansDue: the sites signed for by use, in typical buildings of floor area (citygrowth.rs TYPICAL_SF).
fn opening_plans_due(e: &Econ, want: f64) -> [f64; 4] {
    let mut due = [0.0; 4];
    let mut w = [0.0; 4];
    let mut tot = 0.0;
    for (i, k) in BUILT_CLASSES.iter().enumerate() { w[i] = max(0.0, stock(e, k)) * get(T::COMPLETION_SHARE, k).unwrap(); tot += w[i]; }
    if !(tot > 0.0) || !(want > 0.0) { return due; }
    let mut build = 0.0;
    for (i, k) in BUILT_CLASSES.iter().enumerate() { build += (w[i] / tot) * mid_build(k); }
    let rate = want / build;
    for (i, k) in BUILT_CLASSES.iter().enumerate() { due[i] = rate * (w[i] / tot) * T::CLOSE_WINDOW_M; }
    due
}
/// dev.ts openingFramesDue: the sites under way by use, in typical buildings of floor area.
fn opening_frames_due(e: &Econ, want: f64) -> [f64; 4] {
    let w: Vec<f64> = BUILT_CLASSES.iter().map(|k| max(0.0, stock(e, k)) * get(T::COMPLETION_SHARE, k).unwrap() * mid_build(k)).collect();
    let tot: f64 = w.iter().sum();
    let mut due = [0.0; 4];
    if tot > 0.0 && want > 0.0 { for i in 0..4 { due[i] = want * w[i] / tot; } }
    due
}
/// dev.ts rankQuotas: `total` over `n` firms in proportion to 1/rank.
fn rank_quotas(total: f64, n: usize) -> Vec<f64> {
    let ws: f64 = (0..n).map(|i| 1.0 / (i as f64 + 1.0)).sum();
    (0..n).map(|i| total / (i as f64 + 1.0) / ws).collect()
}
/// dev.ts openingBuilderFirm: a name, a merchant builder's money, no cash yet.
fn opening_builder_firm(s: &mut GameState) -> usize {
    let n = s.nextBuilderId.map_or(1.0, |v| v.0);
    s.nextBuilderId = Some(JsNum(n + 1.0));
    let (name, founder) = crate::month::founders::builder_name(s, n);
    let row = "merchant_builder";
    let v = serde_json::json!({ "id": format!("r{}", s.rivals.len()), "name": name, "founder": founder, "builderProf": crate::month::founders::builder_prof_of(row),
        "capital": row, "cash": 0, "debt": 0, "bbls": [], "targetLtv": crate::month::firmentry::founded_ltv(s, &format!("r{}", s.rivals.len()), row), "bornM": s.month.0, "career": [] });
    s.rivals.push(serde_json::from_value(v).unwrap());
    s.rivals.len() - 1
}

/// The space market as it stood: cityVac, rentIdx and effRentIdx, set back by the undo.
struct Past { vac: JsMap<JsNum>, rent: JsMap<JsNum>, eff: Option<JsMap<JsNum>> }
/// dev.ts pastSpaceMarket: the space market `lag` months before the opening, off the pre-history; the undo is
/// returned (None when there is no history to read). The land memo it swaps is a memo only.
fn past_space_market(e: &mut Econ, lag: f64) -> Option<Past> {
    let pre = e.preVacMult.as_ref()?;
    if pre.is_empty() || !(lag > 0.0) { return None; }
    let now = pre[pre.len() - 1].0;
    let then = pre[max(0.0, pre.len() as f64 - lag) as usize].0;
    if !(now > 0.0) || then == now { return None; }
    let past = Past { vac: e.cityVac.clone(), rent: e.rentIdx.clone(), eff: e.effRentIdx.clone() };
    let rr = super::econ::rent_mult_of(then) / super::econ::rent_mult_of(now);
    for k in BUILT_CLASSES {
        let v = past.vac.get(k).map_or(f64::NAN, |x| x.0);
        e.cityVac.set(k, JsNum(max(0.02, min(0.40, v * then / now))));
        e.rentIdx.set(k, JsNum(past.rent.get(k).map_or(f64::NAN, |x| x.0) * rr));
        if let (Some(er), Some(pe)) = (e.effRentIdx.as_mut(), past.eff.as_ref()) { er.set(k, JsNum(pe.get(k).map_or(f64::NAN, |x| x.0) * rr)); }
    }
    Some(past)
}
fn undo_past(e: &mut Econ, p: Past) {
    e.cityVac = p.vac; e.rentIdx = p.rent;
    if let (Some(pe), true) = (p.eff, e.effRentIdx.is_some()) { e.effRentIdx = Some(pe); }
}

/// The scheme today's market gives the firm on a lot (OPENING_SCHEMES): its use, floors and product.
type Scheme0 = Option<(&'static str, f64, Option<usize>)>;

/// dev.ts breakCityGround with a backdate (the opening's frames): the job stamped as of its start, part spent along
/// the S-curve, its deed and its equity on the deciding firm's book, its contract signed. False when nothing started.
#[allow(clippy::too_many_arguments)]
fn break_backdated(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, rec: &ParcelRecord, use_: &str, floors: f64, plate: f64,
    backdate: f64, ltc: f64, fi: usize, product: Option<&str>) -> bool {
    if s.merged.as_ref().and_then(|m| m.get(bbl)).is_some_and(|v| !v.is_empty()) || !(rec.lotArea.0 > 0.0) { return false; }
    let lead = crate::month::devmonth::dominant_of(&crate::month::groundbreak::dev_mix(use_));
    let Some(u) = crate::month::devplan::underwrite_development(s, p, bbl, use_, floors, plate, None, 0.0, product, 0.5, Some(ltc), Some(&s.rivals[fi].id)) else { return false };
    let plan = u.plan;
    let (sf, floors, prog, months) = (plan.sf, plan.floors, plan.mix.clone(), plan.months);
    let back_m = if backdate != 0.0 && !backdate.is_nan() { (backdate * max(0.0, months - 1.0)).floor() } else { 0.0 };
    let now_m = s.month.0;
    let start_m = now_m - back_m;
    let deliver_m = start_m + months;
    if s.rivals[fi].failedM.is_some() { return false; }
    let mut job = serde_json::json!({ "bbl": bbl, "use": use_, "sf": sf, "floors": floors, "startM": start_m, "deliverM": deliver_m, "spec": 0.5 });
    if plan.yield_on_cost.is_finite() { job["yoc"] = serde_json::json!(fixed(plan.yield_on_cost, 2)); }
    let mut job: GameStateCityJobsItem = serde_json::from_value(job).unwrap();
    // the programme in its own order (through serde_json's Map it would come back sorted, and a mix is walked)
    job.mix = Some(prog.clone());
    job.net = Some(JsNum(plan.net));
    s.cityJobs.get_or_insert_with(Vec::new).push(job);
    s.month = JsNum(start_m);
    let name = s.rivals[fi].name.clone();
    crate::month::groundbreak::note_record_plan(s, p, bbl, lead, sf, floors, &name);
    let by_use = crate::month::supply::programme_sf(crate::month::supply::job_rentable(sf, floors, Some(JsNum(plan.net))), &prog);
    crate::month::supply::queue_supply_project(s, bbl, SupplySource::City, None, deliver_m, by_use);
    let ji = s.cityJobs.as_ref().unwrap().iter().position(|j| j.bbl == bbl).unwrap();
    let job = &mut s.cityJobs.as_mut().unwrap()[ji];
    if !(job.cost.map_or(0.0, |v| v.0) != 0.0) {
        job.cost = Some(JsNum(plan.cost_total));
        let t1 = if back_m > 0.0 { min(1.0, (back_m + 1.0) / max(1.0, months)) } else { 0.0 };
        let progress = t1 * t1 * (3.0 - 2.0 * t1);
        let equity = round(plan.cost_total * (1.0 - plan.ltc));
        let contingency = round(plan.contingency);
        let spent = round((plan.cost_total - contingency) * progress);   // (cityjobs.rs job_cost_now)
        job.contingency = Some(JsNum(contingency));
        job.spent = Some(JsNum(spent));
        job.equityLeft = Some(JsNum(max(0.0, equity - spent)));
        job.debt = Some(JsNum(max(0.0, spent - equity)));
        job.commitment = Some(JsNum(plan.commitment));
        job.ratePct = Some(JsNum(plan.rate_pct));
    }
    let id = s.rivals[fi].id.clone();
    job.firmId = Some(id.clone());
    job.merchant = None; job.builderId = None; job.coInvest = None;
    job.lender = Some(plan.lender.to_string());
    (job.spread, job.openSpread) = (Some(JsNum(plan.spread)), Some(JsNum(plan.open_spread)));
    let (spent, debt) = (job.spent.map_or(0.0, |v| v.0), job.debt.map_or(0.0, |v| v.0));
    let town = crate::month::maturities::Town::new(s, p);
    let mut memo = crate::month::firmend::StreetMemo::new();
    crate::month::transfer::transfer_deed(s, &town, bbl, fi, 0.0, true, None, &mut memo);
    let r = &mut s.rivals[fi];
    r.basis = Some(JsNum(round(r.basis.map_or(0.0, |v| v.0) + plan.land_basis + max(0.0, spent - debt))));
    r.lastBuildM = Some(JsNum(start_m));
    // the part-built job's loan is the firm's debt from the first day
    crate::month::rivaldebt::sync_debt(s, fi);
    let text = format!("Under construction at {}: {} floor{} of {}", rec.address, crate::fmt::number_to_string(floors), if floors == 1.0 { "" } else { "s" }, match use_ { "mixed" => "mixed use", "industrial" => "industrial space", k => crate::month::playerquote::kind_word(k) });
    crate::month::firmops::log_firm(s, &id, FirmMove::Build, text, Some(bbl), Some(plan.cost_total));
    if let Some(ji) = s.cityJobs.as_ref().and_then(|js| js.iter().position(|x| x.bbl == bbl && x.startM.0 == start_m)) { crate::month::groundbreak::sign_firm_contract(s, ji, plan.bid.as_ref()); }
    let ev = PropertyEvent { m: s.month, kind: PropertyEventKind::from_js("build-start").unwrap(), r#use: Some(use_.to_string()), sf: Some(JsNum(sf)), floors: Some(JsNum(floors)),
        party: Some(name), otherParty: None, amount: None, outcome: None };
    crate::month::firmops::record_property_event(s, bbl, ev);
    s.month = JsNum(now_m);
    true
}

/// A frame or a plan of class `plan_class`: the class has `due` of them at the opening and `done` are found, both in typical
/// buildings of floor area, as the running months count work (citygrowth.rs job_load). A count of buildings let one tower
/// stand for ten.
struct Want { frame: bool, plan_class: &'static str, due: f64, done: f64 }
impl Want {
    /// Where a building of `x` typical ones stands in the class's share, by the middle of its floor: the nearer the end, the
    /// longer ago it was begun. None past the end: more than the town's crews were building.
    fn place(&self, x: f64) -> Option<f64> { let at = (self.done + x / 2.0) / self.due; (at <= 1.0).then_some(at) }
}
/// A firm's walk of its canvass for one class.
struct Walk { lots: std::rc::Rc<Vec<String>>, at: usize }

/// dev.ts openingProject: the firm walks its canvass from where it stopped and takes the first site whose own scheme
/// clears the ground on the market of the month it was decided, that it can fund and that fits what the class has left.
/// Returns the sponsor's equity still to come on it, and its floor area in typical buildings.
fn opening_project(s: &mut GameState, p: &JsMap<ParcelRecord>, fi: usize, walk: &mut Walk, o: &Want, first: bool, schemes: &mut HashMap<String, Scheme0>) -> Option<(f64, f64)> {
    let job_at: std::collections::HashSet<String> = s.cityJobs.iter().flatten().map(|j| j.bbl.clone()).collect();
    while walk.at < walk.lots.len() {
        let bbl = walk.lots[walk.at].clone();
        walk.at += 1;
        if s.holdings.get(&bbl).is_some() || s.developments.get(&bbl).is_some() || s.merged.as_ref().and_then(|m| m.get(&bbl)).is_some_and(|v| !v.is_empty()) || job_at.contains(&bbl) { continue; }
        // the lot itself first: most of a canvass is built, and the two scans below walk every firm's lots
        let Some(rec) = rec_of(s, p, &bbl) else { continue };
        if rec.class != AssetClass::Land || rec.lotArea.0 < 1500.0 { continue; }
        if s.cityPlans.iter().flatten().any(|pl| pl.bbl == bbl || pl.assemble.as_ref().is_some_and(|a| a.iter().any(|x| *x == bbl))) { continue; }
        if crate::month::listings::is_civic_land(s, &bbl) || crate::state::firm_of(&s.rivals, &bbl).is_some() { continue; }
        let key = format!("{}|{}|{bbl}", s.rivals[fi].id, s.rivals[fi].capital.as_ref().map_or("undefined", |c| c.as_str()));
        let ds0 = match schemes.get(&key) {
            Some(x) => *x,
            None => {
                let mk = crate::month::land::market_of(&s.econ);
                let v = mk.and_then(|mk| crate::month::citygrowth::dev_scheme(s, &s.rivals[fi], &rec, &mk, None)).map(|d| (d.on.use_, d.floors, d.product));
                schemes.insert(key, v);
                v
            }
        };
        let Some((use0, floors0, product0)) = ds0 else { continue };
        let use_: &str = if use0 == "retail" && crate::month::firmreview::retail_wants_mixed(s, &rec) { "mixed" } else { use0 };
        let lead = crate::month::devmonth::dominant_of(&crate::month::groundbreak::dev_mix(use_));
        if lead != o.plan_class { continue; }
        let plate = crate::month::firmreview::city_coverage(use_);
        let borrows = crate::month::mind::job_ltv(&crate::month::mind::mind_of(s, &s.rivals[fi]));
        // (a builder breaks ground the month it closes on the site)
        let lead_m = T::CLOSE_WINDOW_M;
        let prod0 = product0.map(|i| crate::land::products::PRODUCTS[i].key);
        let Some(u0) = crate::month::devplan::underwrite_development(s, p, &bbl, use_, floors0, plate, None, lead_m, prod0, 0.5, Some(borrows), Some(&s.rivals[fi].id)) else { continue };
        // a site counts whole, a plan by the floor of its own class (as econ.startOwed counts it)
        let part = |mix: &JsMap<JsNum>| if o.frame { 1.0 } else { mix.get(lead).map_or(1.0, |v| v.0) };
        let Some(at) = o.place(u0.plan.sf * part(&u0.plan.mix) / TYPICAL_SF) else { continue };
        let ago = if o.frame { (at * max(0.0, u0.plan.months - 1.0)).floor() + lead_m } else { (at * lead_m).floor() };
        let pays_then = |s: &GameState, borrows: f64| {
            let mk = crate::month::land::market_of(&s.econ)?;
            let ds = crate::month::citygrowth::dev_scheme(s, &s.rivals[fi], &rec, &mk, None)?;
            let prod = ds.product.map(|i| crate::land::products::PRODUCTS[i].key);
            let u = crate::month::devplan::underwrite_development(s, p, &bbl, use_, ds.floors, plate, None, lead_m, prod, 0.5, Some(borrows), Some(&s.rivals[fi].id))?;
            // the sum its start will be held to (month/streetread.rs site_worth), at the usual leverage: the town has no past to stretch from
            let b = crate::month::streetread::site_worth(s, &s.rivals[fi], &u.plan, use_, &mk, 1.0);
            if (u.financeable || crate::month::streetread::builds_without_bank(s, &s.rivals[fi])) && b - u.plan.land_basis >= 0.0 { Some((b, u.plan)) } else { None }
        };
        // whether it pays on the day it was started or signed for, with `borrows` of its cost lent, and the plan
        let then = |s: &mut GameState, borrows: f64| {
            let undo = past_space_market(&mut s.econ, ago);
            let pass = pays_then(s, borrows);
            if let Some(pa) = undo { undo_past(&mut s.econ, pa); }
            pass
        };
        let Some((mut b_, mut plan)) = then(s, borrows) else { continue };
        if first {
            let o2 = GameStateBuilderOpeningsItem { bbl: bbl.clone(), basis: JsNum(plan.basis_total), ltc: JsNum(plan.ltc), m: s.month, land: Some(JsNum(plan.land_basis)) };
            let fit = crate::month::land::market_of(&s.econ).and_then(|mk| crate::month::founders::founder_scheme(s, p, &mk, &o2));
            if let Some((row, _, _, _)) = fit {
                let ltv = crate::month::firmentry::founded_ltv(s, &s.rivals[fi].id, row);
                let r = &mut s.rivals[fi];
                if r.capital.as_ref().map(|c| c.as_str()) != Some(row) {
                    r.capital = TakePrivateRecordCapital::from_js(row);
                    r.builderProf = Some(crate::month::founders::builder_prof_of(row));
                    r.targetLtv = JsNum(ltv);
                    r.mind = None;
                    // (a firm that keeps what it builds borrows as it does, not as the one it was taken for)
                    let Some(x) = then(s, crate::month::mind::job_ltv(&crate::month::mind::mind_of(s, &s.rivals[fi]))) else { continue };
                    (b_, plan) = x;
                }
            }
        }
        if o.frame {
            if !break_backdated(s, p, &bbl, &rec, use_, floors0, plate, at, plan.ltc, fi, prod0) { continue; }
            let id = s.rivals[fi].id.clone();
            return s.cityJobs.iter().flatten().find(|j| j.bbl == bbl && j.firmId.as_deref() == Some(id.as_str())).map(|j| (j.equityLeft.map_or(0.0, |v| v.0), j.sf.0 / TYPICAL_SF));
        }
        let share = plan.mix.get(lead).map_or(1.0, |v| v.0);
        let c = crate::month::firmreview::Commit { bbl: bbl.clone(), rec: (*rec).clone(), use_: use_.to_string(), floors: plan.floors, plate, spec: 0.5, ltc: plan.ltc, kids: Vec::new(), folded: Default::default(),
            land: plan.land_basis, limit: b_, sf: plan.sf * share, contest: None, redev: false };
        let id = s.rivals[fi].id.clone();
        if crate::month::firmreview::commit_plan(s, None, &c, &id, ago, true, false) {
            return Some((plan.equity * crate::month::room::sponsor_share_of(s, &s.rivals[fi]), plan.sf * share / TYPICAL_SF));
        }
    }
    None
}

/// dev.ts seedOpeningPipeline.
pub fn seed_opening_pipeline(s: &mut GameState, p: &JsMap<ParcelRecord>, bbls: &[String]) {
    if s.month.0 != 0.0 || s.cityJobs.as_ref().is_some_and(|j| !j.is_empty()) || s.openingPipelineSeeded == Some(true) { return; }
    s.openingPipelineSeeded = Some(true);
    s.cityJobs.get_or_insert_with(Vec::new);
    let want = round(crate::month::citygrowth::crew_capacity(bbls.len(), &s.econ));
    let due = opening_plans_due(&s.econ, want);
    if s.builderFirms != Some(true) { crate::month::supply::sync_supply_views(&mut s.econ, true); s.econ.preVacMult = None; return; }
    let n = super::composition::opening_builders(&s.econ) as usize;
    let plan_total: f64 = due.iter().sum();
    let quota = rank_quotas(want + plan_total, n);
    let frame_q = rank_quotas(want, n);
    let firms: Vec<usize> = (0..n).map(|_| opening_builder_firm(s)).collect();
    let mut walks: Vec<Vec<Walk>> = firms.iter().map(|&fi| {
        let lots = std::rc::Rc::new(crate::month::citygrowth::canvass(s, p, bbls, fi, bbls.len() as f64));
        (0..4).map(|_| Walk { lots: lots.clone(), at: 0 }).collect()
    }).collect();
    let frames_due = opening_frames_due(&s.econ, want);
    let mut owed = vec![0.0; n];
    // each firm's schemes, and the floor of its sites and plans in typical buildings
    let mut got = vec![0.0; n];
    let mut load = vec![0.0; n];
    let mut schemes: HashMap<String, Scheme0> = HashMap::new();
    for (frame, share, quota) in [(true, frames_due, frame_q), (false, due, quota)] {
        for (ki, k) in BUILT_CLASSES.iter().enumerate() {
            let mut w = Want { frame, plan_class: k, due: share[ki], done: 0.0 };
            while w.done < w.due {
                let mut order: Vec<usize> = (0..n).collect();
                order.sort_by_key(|&i| !(load[i] < quota[i]));
                let Some((i, eq, x)) = order.into_iter().find_map(|i| opening_project(s, p, firms[i], &mut walks[i][ki], &w, got[i] == 0.0, &mut schemes).map(|(eq, x)| (i, eq, x))) else { break };
                owed[i] += eq; got[i] += 1.0; load[i] += x; w.done += x;
            }
        }
    }
    for (i, &fi) in firms.iter().enumerate() {
        let pm = max(1.0, (got[i] / PROJECTS_PER_PM).ceil());
        let basis = s.rivals[fi].basis.map_or(0.0, |v| v.0);
        let cash = round(owed[i] + crate::month::firmbills::firm_overhead_annual(s.econ.costIdx.0, basis) + 12.0 * crate::month::firmbills::dev_team_cost_monthly(s, pm));
        let m = s.month;
        let r = &mut s.rivals[fi];
        r.cash = JsNum(cash);
        let kind = if r.capital.as_ref().map(|c| c.as_str()) == Some("developer_owner") { "build-to-hold developer" } else { "merchant builder" };
        let text = format!("Founded by {}, {kind}, {} active project{}, {} cash", r.founder.as_deref().unwrap_or("undefined"), crate::fmt::number_to_string(got[i]),
            if got[i] == 1.0 { "" } else { "s" }, crate::month::demand::money(cash));
        r.career.get_or_insert_with(Vec::new).push(RivalCareerItem { m, text });
        let town = crate::month::maturities::Town::new(s, p);
        crate::month::transfer::size_dev_team_with(s, fi, Some(&town));
        if let Some(t) = s.rivals[fi].devTeam.as_mut() {
            let slots = pm * PROJECTS_PER_PM;
            t.P = JsNum(pm); t.slots = JsNum(slots);
            t.L = JsNum(((slots * 12.0 / max(1.0, t.D.0)) * T::LOOKS_PER_CLOSE / 12.0).ceil());
        }
    }
    crate::month::plans::sync_filed_plans(s);
    crate::month::supply::sync_supply_views(&mut s.econ, true);
    s.econ.preVacMult = None;
}

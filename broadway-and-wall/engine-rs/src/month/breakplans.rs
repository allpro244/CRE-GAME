//! THE COMMITTED SCHEMES COME DUE (dev.ts `breakCommittedPlans`, step 7 PR 7.12; RUST_PORT_PLAN.md phase 3 item 5):
//! each plan on file whose start month has come is re-read on today's numbers and the firm's own mind. It starts
//! (`breakCityGround`: the job on the city's list, the firm's claim, the contract signed at its bid), closes on its
//! land contract and holds the lot, or walks away (the deposit stays with the holder). With dev.ts `assemblyFree`
//! and `demolishFor`.
use crate::jsnum::{fixed, max, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::tables as T;
use super::firmreview as fr;

fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
fn rec_of(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Option<ParcelRecord> {
    let mut snap = super::lots::TownSnap::new(s, p);
    super::lots::resolve_rec(p, s, &mut snap, bbl)
}

/// dev.ts assemblyFree: a vacant lot nobody holds, plans or builds on, free to fold into a site (the plan that asks is off
/// the file while it is asked, so its own claim on the lot does not count against it).
fn assembly_free(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> bool {
    if s.merged.as_ref().and_then(|m| m.get(bbl)).is_some_and(|v| !v.is_empty()) || s.holdings.get(bbl).is_some() || s.developments.get(bbl).is_some()
        || owner_of(s, bbl).is_some() || s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) { return false; }
    if let Some(o) = s.built.get(bbl) { if o.class.as_str() != "land" { return false; } }
    if s.cityJobs.iter().flatten().any(|j| j.bbl == bbl) || s.cityPlans.iter().flatten().any(|pl| pl.bbl == bbl || pl.assemble.as_ref().is_some_and(|a| a.iter().any(|x| x == bbl))) { return false; }
    rec_of(s, p, bbl).is_some_and(|r| r.class == AssetClass::Land && r.lotArea.0 > 0.0)
}

/// dev.ts demolishFor: the building comes down the day the firm that bought it breaks ground.
fn demolish_for(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, rec: &ParcelRecord, firm: &str, use_: &str) {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return; }
    s.built.set(bbl, BuiltOverride { class: BuiltClassOrLand::from_js("land").unwrap(), design: None, mix: None, bldgArea: JsNum(0.0), floors: JsNum(0.0), buildSpec: None,
        yearBuilt: JsNum(0.0), suites: None, cov: None, product: None, draw: None, anchors: None, house: None });
    let cls = rec.class.as_str();
    if T::get(T::CITY_STOCK, cls).is_some() { super::citygrowth::retire_stock(&mut s.econ, rec); }
    s.demolished = Some(JsNum(s.demolished.map_or(0.0, |v| v.0) + 1.0));
    let built = if rec.yearBuilt.0 != 0.0 && !rec.yearBuilt.0.is_nan() { crate::fmt::number_to_string(rec.yearBuilt.0) } else { String::new() };
    let ev = PropertyEvent { m: s.month, kind: PropertyEventKind::from_js("demolished").unwrap(), r#use: Some(cls.to_string()), sf: Some(rec.bldgArea), floors: None, party: None,
        otherParty: None, amount: None, outcome: Some(format!("{} building bought by {firm} under contract and cleared for {use_}", if built.is_empty() { "Older" } else { &built })) };
    super::firmops::record_property_event(s, bbl, ev);
    let yours = s.holdings.0.iter().any(|(b, _)| p.get(b).is_some_and(|x| x.block == rec.block));
    let text = format!("Teardown · {} (built {}): {firm} bought it under contract and is clearing it for {use_}.", rec.address, if built.is_empty() { "earlier" } else { &built });
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js(if yours { "event" } else { "info" }).unwrap(), text, bbl: Some(bbl.to_string()), why: None, lease: None });
}

/// breakCityGround's options (the monthly path: a firm's committed scheme; the opening's backdated frames are not
/// the month's).
pub struct CityGround<'a> { pub quiet: bool, pub spec: Option<f64>, pub ltc: Option<f64>, pub firm_id: Option<&'a str>, pub land_basis: Option<f64>, pub product: Option<&'a str>, pub deposit: Option<f64>, pub folded: &'a fr::Folded }

/// dev.ts breakCityGround (no backdate): the job on the city's list and in the pipeline, claimed by the firm that
/// decided it if its balance sheet carries it (rivals.ts claimJob), else unwound; its contract signed at the plan's
/// bid. False when nothing started.
#[allow(clippy::too_many_arguments)]
pub fn break_city_ground(s: &mut GameState, p: &JsMap<ParcelRecord>, adj: Option<&JsMap<Vec<String>>>, bbl: &str, rec: &ParcelRecord, use_: &str, floors: f64, plate: f64,
    o: &CityGround, memo: &mut super::firmend::StreetMemo) -> bool {
    if s.merged.as_ref().and_then(|m| m.get(bbl)).is_some_and(|v| !v.is_empty()) || !(rec.lotArea.0 > 0.0) { return false; }
    let lead = super::devmonth::dominant_of(&super::groundbreak::dev_mix(use_));
    let Some(u) = super::devplan::underwrite_development(s, p, bbl, use_, floors, plate, o.land_basis, 0.0, o.product, o.spec.unwrap_or(0.5), o.ltc) else { return false };
    let plan = u.plan;
    let (sf, floors, prog, months) = (plan.sf, plan.floors, plan.mix.clone(), plan.months);
    let start_m = s.month.0;
    let deliver_m = start_m + months;
    let Some(own) = o.firm_id.and_then(|id| s.rivals.iter().position(|r| r.id == id && r.failedM.is_none())) else { return false };
    let mut job = serde_json::json!({ "bbl": bbl, "use": use_, "sf": sf, "floors": floors, "startM": start_m, "deliverM": deliver_m });
    if let Some(sp) = o.spec { job["spec"] = serde_json::json!(sp); }
    if plan.yield_on_cost.is_finite() { job["yoc"] = serde_json::json!(fixed(plan.yield_on_cost, 2)); }
    let mut job: GameStateCityJobsItem = serde_json::from_value(job).unwrap();
    // THE PROGRAMME IN ITS OWN ORDER: through serde_json's Map it came back sorted, and a job's mix is walked (at
    // delivery it is the building's mix, dev.ts: its class is the first largest share, and every read sums over it)
    job.mix = Some(prog.clone());
    s.cityJobs.get_or_insert_with(Vec::new).push(job);
    let name = s.rivals[own].name.clone();
    super::groundbreak::note_record_plan(s, p, bbl, lead, sf, floors, &name);
    let by_use = super::supply::programme_sf(super::supply::rentable_from_spec(sf, floors), &prog);
    super::supply::queue_supply_project(s, bbl, SupplySource::City, None, deliver_m, by_use);
    let near = adj.and_then(|a| a.get(bbl)).is_some_and(|ns| ns.iter().any(|a| s.holdings.get(a).is_some()));
    let mut held = false;
    let claimed = super::claimjob::claim_job(s, p, bbl, use_, sf, floors, deliver_m, near, &plan, own, &mut held, o.deposit.unwrap_or(0.0), o.folded, memo);
    let Some(claimed) = claimed else {
        if let Some(js) = s.cityJobs.as_mut() { js.retain(|j| !(j.bbl == bbl && j.startM.0 == start_m)); }
        super::devmonth::cancel_supply_project(s, bbl);
        if held { super::ownsites::pool_held(s); fr::note_opening(s, bbl, plan.basis_total, plan.ltc, Some(plan.land_basis)); }
        return false;
    };
    let share = prog.get(lead).map_or(1.0, |v| v.0);
    let stock = s.econ.stock.get(lead).map(|v| v.0);
    if claimed == own && !o.quiet && sf * share >= 0.015 * max(1.0, stock.unwrap_or(0.0)) {
        let vac = s.econ.cityVac.get(lead).map_or(0.0, |v| v.0);
        let label = if lead == "multifamily" { "Flats".to_string() } else { T::SECTOR_LABEL.iter().find(|(k, _)| *k == lead).map_or(lead.to_string(), |(_, v)| v.to_string()) };
        let text = format!("{} broke ground at {}: {} sf of {lead}, {} floors, opening {}. {label} vacancy is {}% today; this is {}% more space.",
            s.rivals[claimed].name, rec.address, crate::fmt::to_locale_string(round(sf)), crate::fmt::number_to_string(floors), super::econ::month_label(deliver_m),
            crate::fmt::to_fixed(vac * 100.0, 1), crate::fmt::to_fixed(100.0 * sf * share / max(1.0, stock.unwrap_or(1.0)), 1));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("info").unwrap(), text, bbl: Some(bbl.to_string()), why: None, lease: None });
    }
    if let Some(ji) = s.cityJobs.as_ref().and_then(|js| js.iter().position(|x| x.bbl == bbl && x.startM.0 == start_m)) { super::groundbreak::sign_firm_contract(s, ji, plan.bid.as_ref()); }
    let party = s.rivals[claimed].name.clone();
    let ev = PropertyEvent { m: s.month, kind: PropertyEventKind::from_js("build-start").unwrap(), r#use: Some(use_.to_string()), sf: Some(JsNum(sf)), floors: Some(JsNum(floors)),
        party: Some(party), otherParty: None, amount: None, outcome: None };
    super::firmops::record_property_event(s, bbl, ev);
    true
}

/// How a plan on file ended, on the record the filings are weighed by.
fn note_outcome(s: &mut GameState, k: &str, started: bool) {
    let m = s.month;
    s.econ.planOutcomes.get_or_insert_with(Vec::new).push(EconPlanOutcomesItem { m, k: BuiltClass::from_js(k).unwrap(), started });
}
/// The class a plan is filed under.
fn lead_of(pl: &GameStateCityPlansItem) -> String { match &pl.lead { Some(l) => l.as_str().to_string(), None => super::devmonth::dominant_of(&super::groundbreak::dev_mix(&pl.r#use)).to_string() } }
/// A plan taken off the file, with its place in the team and its money, and where it stood.
fn take_off(s: &mut GameState, pl: &GameStateCityPlansItem) -> usize {
    let plans = s.cityPlans.as_mut().unwrap();
    let at = plans.iter().position(|x| x.bbl == pl.bbl && x.firmId == pl.firmId && x.decidedM.0 == pl.decidedM.0).unwrap();
    plans.remove(at);
    at
}
/// The plan firm `id` has come due on its own lot, taken off the file with its place in the team and its money (and
/// where it stood, for `ownsites` to put it back if the start must wait).
pub(super) fn off_file(s: &mut GameState, id: &str, bbl: &str) -> Option<(usize, GameStateCityPlansItem)> {
    let plans = s.cityPlans.as_mut()?;
    let at = plans.iter().position(|x| x.own == Some(true) && x.bbl == bbl && x.firmId.as_deref() == Some(id))?;
    Some((at, plans.remove(at)))
}
/// A plan taken off the file for good: built, or given up.
pub(super) fn plan_ended(s: &mut GameState, pl: &GameStateCityPlansItem, started: bool) { note_outcome(s, &lead_of(pl), started); }
/// The same scheme once the lot is the firm's: nothing left to close on, its money is the building's alone, and its owner's
/// review starts it.
fn on_own_lot(s: &GameState, p: &JsMap<ParcelRecord>, r: &Rival, pl: &GameStateCityPlansItem) -> GameStateCityPlansItem {
    let u = super::devplan::underwrite_development(s, p, &pl.bbl, &pl.r#use, pl.floors.0, pl.plate.0, None, max(0.0, pl.breakM.0 - s.month.0), None, pl.spec.0, Some(pl.ltc.0));
    let equity = u.map(|u| JsNum(round(u.plan.equity * super::investors::partner_share(s, r, u.plan.equity, super::claimjob::deal_pitch(&u.plan)))));
    GameStateCityPlansItem { own: Some(true), contract: None, redev: None, equity: equity.or(pl.equity), ..pl.clone() }
}

/// dev.ts breakCommittedPlans.
pub fn break_committed_plans(s: &mut GameState, p: &JsMap<ParcelRecord>, adj: Option<&JsMap<Vec<String>>>) {
    if s.cityPlans.as_ref().is_none_or(|x| x.is_empty()) { return; }
    let Some(mk) = super::land::market_of(&s.econ) else { return };
    let own_money = s.rivals.iter().any(|r| r.failedM.is_none() && super::streetread::builds_without_bank(s, r));
    s.econ.planOutcomes.get_or_insert_with(Vec::new);
    let outcome = note_outcome;
    super::streetread::equity_stretch(s);
    let mut memo = super::firmend::StreetMemo::new();
    let plans = s.cityPlans.clone().unwrap();
    let month = s.month.0;
    for pl in &plans {
        if pl.builderId.as_deref().is_some_and(|id| !id.is_empty() && s.builders.iter().flatten().find(|b| b.id == id).is_some_and(|b| b.failedM.is_some())) { take_off(s, pl); outcome(s, &lead_of(pl), false); continue; }
        let firm = pl.firmId.as_deref().filter(|x| !x.is_empty()).and_then(|id| s.rivals.iter().position(|r| r.id == id));
        if pl.firmId.as_deref().is_some_and(|x| !x.is_empty()) && firm.is_none_or(|i| s.rivals[i].failedM.is_some() || s.rivals[i].retiredM.is_some()) { take_off(s, pl); outcome(s, &lead_of(pl), false); continue; }
        let c = pl.contract.clone();
        let redev = pl.redev == Some(true);
        let mine = firm.is_some() && firm == owner_of(s, &pl.bbl);
        if pl.own == Some(true) {
            // its owner's review starts it or gives it up (ownsites.rs); here it goes if the lot has
            if !mine { take_off(s, pl); outcome(s, &lead_of(pl), false); }
            continue;
        }
        if mine && !redev && pl.assemble.as_ref().is_none_or(|a| a.is_empty()) {
            // the firm came by the lot another way: its contract is over, the deposit comes back and the scheme stands
            if let (Some(fi), Some(c)) = (firm, c.as_ref()) { if let Some(h) = c.holder.as_deref() { fr::deposit_leg(s, fi, h, -c.deposit.0); } }
            let at = take_off(s, pl);
            let own = on_own_lot(s, p, &s.rivals[firm.unwrap()], pl);
            s.cityPlans.as_mut().unwrap().insert(at, own); continue;
        }
        // a lot gone to somebody else ends the scheme that month, not at its start: its money is free again
        if s.holdings.get(&pl.bbl).is_some() || (!redev && s.built.get(&pl.bbl).is_some_and(|b| b.bldgArea.0 > 0.0)) || s.developments.get(&pl.bbl).is_some()
            || s.cityJobs.iter().flatten().any(|j| j.bbl == pl.bbl) || owner_of(s, &pl.bbl).is_some() {
            if let (Some(fi), Some(c)) = (firm, c.as_ref()) { if let Some(h) = c.holder.as_deref() { if c.deposit.0 != 0.0 && !c.deposit.0.is_nan() { fr::deposit_leg(s, fi, h, -c.deposit.0); } } }
            take_off(s, pl);
            outcome(s, &lead_of(pl), false); continue;
        }
        if month < pl.breakM.0 { continue; }
        // its own money and its own place in the team are its own to start with
        let at = take_off(s, pl);
        let before = s.merged.clone();
        let kids: Vec<String> = match &pl.assemble { Some(a) if !a.is_empty() && a.iter().all(|k| assembly_free(s, p, k)) => a.clone(), _ => Vec::new() };
        let (land_ov, folded) = if kids.is_empty() { (None, fr::Folded::default()) } else { let (l, f) = fr::assembled_land_basis(s, p, &mk, &pl.bbl, &kids); (Some(l), f) };
        let rec = rec_of(s, p, &pl.bbl);
        let lead = lead_of(pl);
        let fail = |s: &mut GameState, before: Option<JsMap<String>>| { s.merged = before; outcome(s, &lead, false); };
        let Some(rec) = rec.filter(|r| redev || r.class == AssetClass::Land) else { fail(s, before); continue };
        let standing = redev && rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
        let use_ = pl.r#use.clone();
        let (fl, plate, spec, ltc) = (pl.floors.0, pl.plate.0, pl.spec.0, pl.ltc.0);
        let uw = |s: &GameState, land: Option<f64>| super::devplan::underwrite_development(s, p, &pl.bbl, &use_, fl, plate, land, 0.0, None, spec, Some(ltc));
        let ov = if standing { Some(super::devfeas::redevelopment_basis(s, &rec, &mk)) } else { land_ov };
        let Some(u_now) = uw(s, ov) else { fail(s, before); continue };
        let s_ = u_now.plan.land_basis;
        let u = match &c { Some(c) if kids.is_empty() => uw(s, Some(c.price.0)).unwrap_or(u_now), _ => u_now };
        let fundable = u.financeable || match firm { Some(fi) => super::streetread::builds_without_bank(s, &s.rivals[fi]), None => own_money };
        let mut b_ = f64::NEG_INFINITY;
        if fundable {
            let sp = super::devfeas::start_plan(&u.plan);
            let h = match firm {
                Some(fi) => super::streetread::firm_hurdle(s, fi, &sp, &use_, true, None),
                None => { let town = super::maturities::Town::new(s, p); super::streetread::street_read(s, &town, &sp, &use_, u.financeable, true, None).0 }
            };
            if h.is_finite() { b_ = u.plan.land_basis + u.plan.basis_total * (h - 1.0); }
        }
        let w = if standing {
            let lp = super::value::LandPx::new(&s.econ, Some(&mk));
            super::value::income_value_as_is(&lp, &rec, &s.econ, super::flats::grade_of(s, &rec), None)
        } else if let (Some(fi), true) = (firm, kids.is_empty()) {
            let r = &s.rivals[fi];
            let bidder = super::bidder::bidder_of(s, r);
            let bv = super::firmplans::BankerView { id: &r.id, lean: bidder.lean, eq_prem: bidder.eq_prem, ltv_cap: bidder.ltv_cap, file_spread: bidder.file_spread, own: None };
            match super::firmplans::lot_of(s, &rec, &mk) { Some(l) => super::firmplans::hold_value_for(s, &bv, &rec, &l, true), None => 0.0 }
        } else { 0.0 };
        let walked_text = |c: &GameStateCityPlansItemContract| format!("Walked from the contract on {}; the {} deposit stays with the owner", rec.address, super::demand::money(c.deposit.0));
        if let Some(c) = &c {
            if !(max(max(b_, w), s_) >= c.price.0 - c.deposit.0) {
                if let Some(fi) = firm { let id = s.rivals[fi].id.clone(); super::firmops::log_firm(s, &id, FirmMove::Build, walked_text(c), Some(&pl.bbl), Some(c.price.0)); }
                fail(s, before); continue;
            }
        }
        let go = b_ >= max(w, s_) && {
            let land = match &c { Some(c) if kids.is_empty() => Some(c.price.0), _ => land_ov };
            let o = CityGround { spec: Some(spec), ltc: Some(ltc), firm_id: pl.firmId.as_deref(), land_basis: land, deposit: c.as_ref().map(|c| c.deposit.0), folded: &folded, quiet: false, product: None };
            break_city_ground(s, p, adj, &pl.bbl, &rec, &use_, fl, plate, &o, &mut memo)
        };
        if go {
            if let (true, Some(fi)) = (standing, firm) { let name = s.rivals[fi].name.clone(); demolish_for(s, p, &pl.bbl, &rec, &name, &use_); }
            super::supply::sync_supply_views(&mut s.econ, true);
            outcome(s, &lead, true);
            let owner = if kids.is_empty() { None } else { owner_of(s, &pl.bbl) };
            let Some(oi) = owner else { s.merged = before; continue };
            if adj.and_then(|a| a.get(&pl.bbl)).is_some_and(|ns| ns.iter().any(|a| s.holdings.get(a).is_some())) || kids.len() >= 2 {
                let n = kids.len();
                let text = format!("{} bought {n} lot{} next to {} to build on: {} sf site, one {}-storey building.", s.rivals[oi].name, if n > 1 { "s" } else { "" }, rec.address,
                    crate::fmt::to_locale_string(round(rec.lotArea.0)), crate::fmt::number_to_string(fl));
                s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("info").unwrap(), text, bbl: Some(pl.bbl.clone()), why: None, lease: None });
            }
            continue;
        }
        s.merged = before;
        let mut held = false;
        let rest = c.as_ref().map_or(0.0, |c| max(0.0, c.price.0 - c.deposit.0));
        match (&c, firm) {
            (Some(c), Some(fi)) if kids.is_empty() && s.rivals[fi].cash.0 >= rest => {
                super::transfer::owner_sells(s, p, &pl.bbl, rest);
                let r = &mut s.rivals[fi];
                r.cash = JsNum(r.cash.0 - rest);
                super::cityjobs::note_deployed(r, rest);
                r.basis = Some(JsNum(round(r.basis.map_or(0.0, |v| v.0) + c.price.0)));
                let q0 = if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 { Some(super::buying::conveyed_cond_idx(s, &rec)) } else { None };
                let town = super::maturities::Town::new(s, p);
                super::transfer::transfer_deed(s, &town, &pl.bbl, fi, c.price.0, true, Some(&rec), &mut memo);
                super::buying::take_conveyed_cond(s, fi, &rec, q0);
                let id = s.rivals[fi].id.clone();
                super::firmops::log_firm(s, &id, FirmMove::Buy, format!("Closed on {} under its contract and holds it for a later start", rec.address), Some(&pl.bbl), Some(c.price.0));
                // its planning is done: the scheme waits on the lot it was drawn for, for its new owner's review
                held = !standing;
            }
            (Some(c), Some(fi)) => { let id = s.rivals[fi].id.clone(); super::firmops::log_firm(s, &id, FirmMove::Build, walked_text(c), Some(&pl.bbl), Some(c.price.0)); }
            _ => {}
        }
        if held { let own = on_own_lot(s, p, &s.rivals[firm.unwrap()], pl); s.cityPlans.as_mut().unwrap().insert(at, own); } else { outcome(s, &lead, false); }
    }
}

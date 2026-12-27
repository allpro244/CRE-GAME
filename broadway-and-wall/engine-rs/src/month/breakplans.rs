//! THE COMMITTED SCHEMES COME DUE (dev.ts `breakCommittedPlans`, step 7 PR 7.12; RUST_PORT_PLAN.md phase 3 item 5):
//! each plan on file whose start month has come is re-read on today's numbers and the firm's own mind. It starts
//! (`breakCityGround`: the job on the city's list, the firm's claim, the contract signed at its bid) or the firm keeps
//! the lot for later. The land was bought within the contract's three months (landclose.rs). With dev.ts
//! `assemblyFree` and `demolishFor`.
use crate::jsnum::{fixed, max, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::tables as T;

fn rec_of(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Option<ParcelRecord> {
    let mut snap = super::lots::TownSnap::new(s, p);
    super::lots::resolve_rec(p, s, &mut snap, bbl)
}

/// dev.ts assemblyFree: a vacant lot nobody holds, plans or builds on, free to fold into the site at `lead`. The
/// plan for `lead` is still on file as its land closes, so its own claim on the lot does not count against it.
pub(super) fn assembly_free(s: &GameState, p: &JsMap<ParcelRecord>, lead: &str, bbl: &str) -> bool {
    if s.merged.as_ref().and_then(|m| m.get(bbl)).is_some_and(|v| !v.is_empty()) || s.holdings.get(bbl).is_some() || s.developments.get(bbl).is_some()
        || crate::state::firm_of(&s.rivals, bbl).is_some() || s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) { return false; }
    if let Some(o) = s.built.get(bbl) { if o.class.as_str() != "land" { return false; } }
    if s.cityJobs.iter().flatten().any(|j| j.bbl == bbl) || s.cityPlans.iter().flatten().any(|pl| pl.bbl == bbl || (pl.bbl != lead && pl.assemble.as_ref().is_some_and(|a| a.iter().any(|x| x == bbl)))) { return false; }
    rec_of(s, p, bbl).is_some_and(|r| r.class == AssetClass::Land && r.lotArea.0 > 0.0)
}

/// dev.ts demolishFor: the building comes down the day the firm that bought it breaks ground.
fn demolish_for(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, rec: &ParcelRecord, firm: &str, use_: &str) {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return; }
    s.built.set(bbl, BuiltOverride { class: BuiltClassOrLand::from_js("land").unwrap(), design: None, mix: None, bldgArea: JsNum(0.0), floors: JsNum(0.0), buildSpec: None,
        yearBuilt: JsNum(0.0), suites: None, cov: None, product: None, draw: None, anchors: None, house: None, net: None, shell: None });
    let cls = rec.class.as_str();
    if T::get(T::CITY_STOCK, cls).is_some() { super::citygrowth::retire_stock(&mut s.econ, rec); }
    s.demolished = Some(JsNum(s.demolished.map_or(0.0, |v| v.0) + 1.0));
    let use_ = if use_ == "mixed" { "mixed use" } else { T::get(T::USE_WORD, use_).unwrap_or(use_) };
    let built = if rec.yearBuilt.0 != 0.0 && !rec.yearBuilt.0.is_nan() { crate::fmt::number_to_string(rec.yearBuilt.0) } else { String::new() };
    let ev = PropertyEvent { m: s.month, kind: PropertyEventKind::from_js("demolished").unwrap(), r#use: Some(cls.to_string()), sf: Some(rec.bldgArea), floors: None, party: None,
        otherParty: None, amount: None, outcome: Some(format!("{} building bought by {firm} and cleared for {use_}", if built.is_empty() { "Older" } else { &built })) };
    super::firmops::record_property_event(s, bbl, ev);
    let yours = s.holdings.0.iter().any(|(b, _)| p.get(b).is_some_and(|x| x.block == rec.block));
    let text = format!("Teardown · {} (built {}): {firm} bought it to build on and is clearing it for {use_}.", rec.address, if built.is_empty() { "earlier" } else { &built });
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js(if yours { "event" } else { "info" }).unwrap(), text, bbl: Some(bbl.to_string()), why: None, lease: None });
}

/// breakCityGround's options (the monthly path: a firm's committed scheme; the opening's backdated frames are not
/// the month's).
pub struct CityGround<'a> { pub quiet: bool, pub spec: Option<f64>, pub ltc: Option<f64>, pub firm_id: Option<&'a str>, pub land_basis: Option<f64>, pub product: Option<&'a str> }

/// dev.ts breakCityGround (no backdate): the job on the city's list and in the pipeline, claimed by the firm that
/// decided it if its balance sheet carries it (rivals.ts claimJob), else unwound; its contract signed at the plan's
/// bid. False when nothing started.
#[allow(clippy::too_many_arguments)]
pub fn break_city_ground(s: &mut GameState, p: &JsMap<ParcelRecord>, adj: Option<&JsMap<Vec<String>>>, bbl: &str, rec: &ParcelRecord, use_: &str, floors: f64, plate: f64,
    o: &CityGround) -> bool {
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
    job.net = Some(JsNum(plan.net));
    s.cityJobs.get_or_insert_with(Vec::new).push(job);
    let name = s.rivals[own].name.clone();
    super::groundbreak::note_record_plan(s, p, bbl, lead, sf, floors, &name);
    let by_use = super::supply::programme_sf(super::supply::job_rentable(sf, floors, Some(JsNum(plan.net))), &prog);
    super::supply::queue_supply_project(s, bbl, SupplySource::City, None, deliver_m, by_use);
    let near = adj.and_then(|a| a.get(bbl)).is_some_and(|ns| ns.iter().any(|a| s.holdings.get(a).is_some()));
    let mut held = false;
    let claimed = super::claimjob::claim_job(s, p, bbl, use_, sf, floors, deliver_m, near, &plan, own, &mut held);
    let Some(claimed) = claimed else {
        if let Some(js) = s.cityJobs.as_mut() { js.retain(|j| !(j.bbl == bbl && j.startM.0 == start_m)); }
        super::devmonth::cancel_supply_project(s, bbl);
        if held { super::ownsites::pool_held(s); }
        return false;
    };
    let share = prog.get(lead).map_or(1.0, |v| v.0);
    let stock = s.econ.stock.get(lead).map(|v| v.0);
    if claimed == own && !o.quiet && sf * share >= 0.015 * max(1.0, stock.unwrap_or(0.0)) {
        let vac = s.econ.cityVac.get(lead).map_or(0.0, |v| v.0);
        let label = if lead == "multifamily" { "Apartment".to_string() } else { T::SECTOR_LABEL.iter().find(|(k, _)| *k == lead).map_or(lead.to_string(), |(_, v)| v.to_string()) };
        let text = format!("{} broke ground at {}: {} sf of {}, {} floor{}, opening {}. {label} vacancy is {}% today; this is {}% more space.",
            s.rivals[claimed].name, rec.address, crate::fmt::to_locale_string(round(sf)), T::get(T::USE_WORD, lead).unwrap_or(lead), crate::fmt::number_to_string(floors), if floors == 1.0 { "" } else { "s" }, super::econ::month_label(deliver_m),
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

/// A scheme off the file: the ground broken, or not.
pub(super) fn outcome(s: &mut GameState, pl: &GameStateCityPlansItem, started: bool) {
    let k = match &pl.lead { Some(l) => l.as_str(), None => super::devmonth::dominant_of(&super::groundbreak::dev_mix(&pl.r#use)) };
    let m = s.month;
    s.econ.planOutcomes.get_or_insert_with(Vec::new).push(EconPlanOutcomesItem { m, k: BuiltClass::from_js(k).unwrap(), started });
}

/// A site as its firm reads it on today's numbers: the lot, its plan, and what it is worth built on, held as it stands,
/// and sold. `build` is what the site is worth with the approvals still to come and the land carried through them.
pub struct SiteRead { pub rec: ParcelRecord, pub standing: bool, pub u: super::devplan::Underwriting, pub build: f64, pub hold: f64, pub land: f64 }
impl SiteRead {
    /// Whether the firm would build here on this read.
    pub fn builds(&self) -> bool { would_build(self.build, self.hold, self.land) }
}
/// ONE TEST OF A SITE, asked when a firm signs for it and on the day it would break ground: building on it is worth more than
/// leaving it as it stands, and more than the ground's own price. A signing used to ask only about the price, so one in nine
/// was for a site worth more to the firm left alone, which its own start would have turned down that day.
pub(super) fn would_build(build: f64, hold: f64, land: f64) -> bool { build >= max(hold, land) }
/// What a site is worth to a firm that leaves it as it stands: a building's income, or the wait for a better day to build.
pub(super) fn left_alone(s: &GameState, r: &Rival, rec: &ParcelRecord, mk: &crate::land::market::Market) -> f64 {
    if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 {
        return super::value::income_value_as_is(rec, &s.econ, super::flats::grade_of(s, rec), None);
    }
    let b = super::bidder::bidder_of(s, r);
    let bv = super::firmplans::BankerView { id: &r.id, lean: b.lean, eq_prem: b.eq_prem, ltv_cap: b.ltv_cap, file_spread: b.file_spread, own: None };
    super::firmplans::lot_of(s, rec, mk).map_or(0.0, |l| super::firmplans::hold_value_for(s, &bv, rec, &l, true))
}
/// `price`: what the firm pays or paid for the ground. `land_ov`: the ground's price today where neighbours come with it.
#[allow(clippy::too_many_arguments)]
pub fn site_read(s: &mut GameState, p: &JsMap<ParcelRecord>, mk: &crate::land::market::Market, pl: &GameStateCityPlansItem, fi: usize, land_ov: Option<f64>, price: Option<f64>) -> Option<SiteRead> {
    let redev = pl.redev == Some(true);
    let rec = rec_of(s, p, &pl.bbl).filter(|r| redev || r.class == AssetClass::Land)?;
    let standing = redev && rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
    let wait = max(0.0, pl.breakM.0 - s.month.0);
    let stretch = super::streetread::equity_stretch(s);
    let s: &GameState = s;
    let uw = |land: Option<f64>| super::devplan::underwrite_site(s, p, &rec, &pl.r#use, pl.floors.0, pl.plate.0, land, wait, None, pl.spec.0, Some(pl.ltc.0));
    let now = uw(if standing && land_ov.is_none() { Some(super::devfeas::redevelopment_basis(s, &rec, mk)) } else { land_ov })?;
    let land = now.plan.land_basis;
    let u = match price { Some(px) => uw(Some(px)).unwrap_or(now), None => now };
    let r = &s.rivals[fi];
    let build = if u.financeable || super::streetread::builds_without_bank(s, r) { super::streetread::site_worth(s, r, &u.plan, &pl.r#use, mk, stretch, wait) } else { f64::NEG_INFINITY };
    let hold = left_alone(s, r, &rec, mk);
    Some(SiteRead { rec, standing, u, build, hold, land })
}

/// The schemes on file, once a month: the contracts that have run out are closed on (landclose.rs), and a scheme whose
/// approvals are in starts, on land its firm holds. One that no longer pays, or cannot be paid for, leaves the firm the lot.
pub fn break_committed_plans(s: &mut GameState, p: &JsMap<ParcelRecord>, adj: Option<&JsMap<Vec<String>>>) {
    if s.cityPlans.as_ref().is_none_or(|x| x.is_empty()) { return; }
    let Some(mk) = super::land::market_of(&s.econ) else { return };
    s.econ.planOutcomes.get_or_insert_with(Vec::new);
    let mut memo = super::firmend::StreetMemo::new();
    super::landclose::close_on_sites(s, p, adj, &mk, &mut memo);
    let plans = s.cityPlans.clone().unwrap();
    let month = s.month.0;
    let mut keep: Vec<GameStateCityPlansItem> = Vec::with_capacity(plans.len());
    for pl in plans {
        let firm = pl.firmId.as_deref().and_then(|id| s.rivals.iter().position(|r| r.id == id && r.failedM.is_none() && r.retiredM.is_none()));
        let Some(fi) = firm else { outcome(s, &pl, false); continue };
        if month < super::landclose::closes_m(&pl) { keep.push(pl); continue; }
        // a site its firm has sold since, or is selling, takes the scheme with it
        let selling = s.listings.iter().any(|l| l.bbl == pl.bbl) || s.portfolios.iter().flatten().any(|pf| pf.bbls.contains(&pl.bbl)) || s.cityJobs.iter().flatten().any(|j| j.bbl == pl.bbl);
        if !super::landclose::has_deed(s, &pl) || selling { outcome(s, &pl, false); continue; }
        // (nor does a firm build on a site it has agreed to sell, or is talking to another firm about: it waits for the answer)
        let in_deal = s.talks.as_ref().and_then(|t| t.get(&pl.bbl)).is_some_and(|t| t.agreed == Some(true))
            || s.negs.iter().flat_map(|m| &m.0).any(|(_, n)| n.bbl == pl.bbl && (n.state == NegotiationState::Psa
                || n.state == NegotiationState::Open && n.buyer.get("k").and_then(|k| k.as_str()) == Some("firm")));
        if month < pl.breakM.0 || in_deal { keep.push(pl); continue; }
        let price = pl.contract.as_ref().map(|c| c.price.0);
        // The city's answer stands for this lot while the firm holds it, as it does for one of yours (actions/dev.rs): a job that
        // cannot start this month can start in a later one (ownsites.rs), and does not wait for the city twice.
        s.rivals[fi].approved.get_or_insert_with(JsMap::new).set(&pl.bbl, s.month);
        let Some(read) = site_read(s, p, &mk, &pl, fi, None, price) else { outcome(s, &pl, false); continue };
        let pays = read.builds();
        let SiteRead { rec, standing, land, .. } = read;
        // the ground stands at what the firm paid for it
        let o = CityGround { spec: Some(pl.spec.0), ltc: Some(pl.ltc.0), firm_id: pl.firmId.as_deref(), land_basis: Some(price.unwrap_or(land)), quiet: false, product: None };
        let go = pays && break_city_ground(s, p, adj, &pl.bbl, &rec, &pl.r#use, pl.floors.0, pl.plate.0, &o);
        if go {
            s.rivals[fi].approved.as_mut().unwrap().remove(&pl.bbl);
            if standing { let name = s.rivals[fi].name.clone(); demolish_for(s, p, &pl.bbl, &rec, &name, &pl.r#use); }
            super::supply::sync_supply_views(&mut s.econ, true);
        } else {
            let id = s.rivals[fi].id.clone();
            super::firmops::log_firm(s, &id, FirmMove::Build, format!("Did not start at {} as planned, and keeps the site", rec.address), Some(&pl.bbl), None);
        }
        outcome(s, &pl, go);
    }
    s.cityPlans = Some(keep);
}

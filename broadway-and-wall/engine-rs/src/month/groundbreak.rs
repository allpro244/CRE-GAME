//! A FIRM BREAKS GROUND (rivals.ts `breakGround`; contractors.ts `signContract` on a firm's job; dev.ts
//! `noteRecordPlan`; RUST_PORT_PLAN.md phase 3 item 5): the standing building cleared (or the shell kept for a
//! conversion), the deal's investors signed and the first equity drawn, the job on the city's list, its
//! contract signed at the bid its plan was priced on, the delivery queued, a build-to-suit tenant poached.
use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::tables as tb;

/// proforma.ts devMix (no custom programme): one use, or the street's mixed stack.
pub(crate) fn dev_mix(use_: &str) -> JsMap<JsNum> {
    let mut m = JsMap::new();
    if use_ == "mixed" { m.set("retail", JsNum(0.15)); m.set("office", JsNum(0.45)); m.set("multifamily", JsNum(0.40)); }
    else { m.set(use_, JsNum(1.0)); }
    m
}

/// contractors.ts signContract for a firm's job (the last one on the list): the job signs with the plan's contractor at
/// its markup, and the winning bid goes on the book the index reads. Nothing before the contractors have a book.
pub fn sign_firm_contract(s: &mut GameState, ji: usize, bid: Option<&(f64, String, f64)>) {
    let Some((gc, _, markup)) = bid else { return };
    let Some(b) = s.econ.gcs.as_ref() else { return };
    let (id, name, firm) = if *gc == tb::OUT_OF_TOWN { (tb::OUT_OF_TOWN, tb::OUT_OF_TOWN_NAME.to_string(), None) } else {
        match b.firms.iter().position(|f| f.id.0 == *gc && f.failedM.is_none()) { Some(i) => (b.firms[i].id.0, b.firms[i].name.clone(), Some(i)), None => return }
    };
    let sf = {
        let j = &mut s.cityJobs.as_mut().unwrap()[ji];
        j.gc = Some(JsNum(id)); j.gcBid = Some(JsNum(*markup));
        j.sf.0
    };
    let b = s.econ.gcs.as_mut().unwrap();
    if let Some(i) = firm { b.firms[i].won = JsNum(b.firms[i].won.0 + 1.0); }
    b.signed.get_or_insert_with(Vec::new).push(ContractorBookSignedItem { who: "firm".into(), gc: name, markup: JsNum(*markup), sf: JsNum(sf), w: JsNum(max(0.0, sf) / tb::GC_JOB_SF) });
}

/// dev.ts noteRecordPlan: a filing bigger than anything standing in its class is news.
pub fn note_record_plan(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, use_: &str, sf: f64, floors: f64, who: &str) {
    if s.recordPlan.is_none() {
        let mut rp = JsMap::new();
        for k in ["office", "retail", "multifamily", "industrial"] { rp.set(k, JsNum(0.0)); }
        for (_, r) in p.0.iter() {
            if r.class == AssetClass::Land || !(r.bldgArea.0 != 0.0 && !r.bldgArea.0.is_nan()) { continue; }
            let k = r.class.as_str();
            if let Some(v) = rp.get(k) { if r.bldgArea.0 > v.0 { rp.set(k, r.bldgArea); } }
        }
        s.recordPlan = Some(rp);
    }
    if sf <= s.recordPlan.as_ref().unwrap().get(use_).map_or(0.0, |v| v.0) { return; }
    s.recordPlan.as_mut().unwrap().set(use_, JsNum(sf));
    let addr = { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, bbl).map_or_else(|| bbl.to_string(), |r| r.address) };
    let label = tb::SECTOR_LABEL.iter().find(|(k, _)| *k == use_).map_or(use_, |(_, v)| v).to_lowercase();
    let text = format!("Record filing · {who} · largest {label} building in the city: {} sf, {} floors, at {addr}.",
        crate::fmt::to_locale_string(round(sf)), crate::fmt::number_to_string(floors));
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("event").unwrap(), text, bbl: Some(bbl.to_string()), why: None, lease: None });
}

/// The standing building's tenants paid to give up their leases, by the firm that clears it: its deal's investors put in
/// their share, and the rest is its own cheque on the deed. The tenants have no account here to pay it into, as when
/// you buy yours out (actions/leasing.rs buy_out); they look for space once the street's rolls find the building gone.
pub(super) fn buy_tenants_out(s: &mut GameState, ri: usize, bbl: &str, rec: &ParcelRecord, buyout: f64) {
    if !(buyout > 0.0) { return; }
    let month = s.month.0;
    let cash0 = s.rivals[ri].cash.0;
    super::cityjobs::jv_fund(s, ri, bbl, buyout);
    let r = &mut s.rivals[ri];
    r.cash = JsNum(r.cash.0 - buyout);
    let own = cash0 - r.cash.0;
    super::cityjobs::note_deployed(r, own);
    super::firmops::tag_rival_deed(month, r, "dev", buyout, Some(bbl));
    let id = r.id.clone();
    super::firmops::log_firm(s, &id, FirmMove::Build, format!("Paid the tenants of {} {} to give up their leases", rec.address, super::demand::money(buyout)), Some(bbl), Some(buyout));
}

/// rivals.ts breakGround. `deal`: the investors as the firm read them deciding (dealPartners when absent).
#[allow(clippy::too_many_arguments)]
pub fn break_ground(s: &mut GameState, p: &JsMap<ParcelRecord>, ri: usize, bbl: &str, rec: &ParcelRecord, use_: &str, plan: &super::devplan::Plan,
    redev: bool, reuse: bool, deal: Option<super::investors::JvDeal>) {
    let (sf, floors, cost) = (plan.sf, plan.floors, plan.cost_total);
    let what = if reuse { " (a conversion)" } else if redev { " (a teardown)" } else { "" };
    let rid = s.rivals[ri].id.clone();
    super::firmops::log_firm(s, &rid, FirmMove::Build, format!("Broke ground at {}: {} floors of {use_}{what}", rec.address, crate::fmt::number_to_string(floors)), Some(bbl), Some(cost));
    let day_one = round(plan.day_one_works());
    let lead = super::devmonth::dominant_of(&dev_mix(use_));
    let month = s.month.0;
    let deliver_m = month + plan.months;
    if s.cityJobs.is_none() { s.cityJobs = Some(Vec::new()); }
    let old_sf = if redev { rec.bldgArea.0 } else { 0.0 };
    let rname = s.rivals[ri].name.clone();
    if redev {
        let old_cls = rec.class.as_str();
        s.built.set(bbl, BuiltOverride { class: BuiltClassOrLand::from_js("land").unwrap(), design: None, mix: None, bldgArea: JsNum(0.0), floors: JsNum(0.0), buildSpec: None,
            yearBuilt: JsNum(0.0), suites: None, cov: None, product: None, draw: None, anchors: None, house: None });
        if super::appr::BUILT_CLASSES.contains(&old_cls) { super::citygrowth::retire_stock(&mut s.econ, rec); }
        if !reuse { s.demolished = Some(JsNum(s.demolished.map_or(0.0, |v| v.0) + 1.0)); }
        let ev = PropertyEvent { m: s.month, kind: PropertyEventKind::from_js(if reuse { "converted" } else { "demolished" }).unwrap(), r#use: Some(old_cls.to_string()), sf: Some(JsNum(old_sf)),
            floors: None, party: None, otherParty: None, amount: None,
            outcome: Some(if reuse { format!("{rname} is converting it to {use_}") } else { format!("{rname} cleared for denser {use_}") }) };
        super::firmops::record_property_event(s, bbl, ev);
    }
    let deal = match deal { Some(d) => d, None => { let pitch = super::claimjob::deal_pitch(plan); super::investors::deal_partners(s, ri, plan.equity, pitch) } };
    super::investors::form_jv(s, ri, bbl, plan.land_basis, &deal);
    super::cityjobs::jv_fund(s, ri, bbl, day_one);
    {
        let r = &mut s.rivals[ri];
        r.cash = JsNum(r.cash.0 - day_one);
        super::firmops::tag_rival_deed(month, r, "dev", day_one, Some(bbl));
    }
    buy_tenants_out(s, ri, bbl, rec, plan.buyout);
    let mut job = serde_json::json!({
        "bbl": bbl, "use": use_, "sf": sf, "floors": floors, "startM": month, "deliverM": deliver_m, "mix": plan.mix,
        "firmId": rid, "cost": cost, "spent": day_one + plan.buyout, "contingency": round(plan.contingency),
        "equityLeft": max(0.0, round(plan.equity) - day_one - plan.buyout), "debt": 0, "commitment": round((cost - plan.buyout) * max(0.0, plan.ltc) * 1.12),
        "ratePct": plan.rate_pct, "lender": plan.lender,
    });
    if let Some((i, draw)) = plan.product {
        job["product"] = serde_json::json!(crate::land::products::PRODUCTS[i].key);
        if let Some(d) = draw { job["draw"] = serde_json::json!(d); }
    }
    let mut job: GameStateCityJobsItem = serde_json::from_value(job).expect("breakGround: the job");
    // the mix as the plan wrote it, in its order: a `json!` object sorts its keys, so an office over shops came out
    // office first where TypeScript keeps retail first, and the block's footfall summed its uses in another order
    // (seed 12007 m155, TS_RETIRE_PLAN.md)
    job.mix = Some(plan.mix.clone());
    s.cityJobs.as_mut().unwrap().push(job);
    let ji = s.cityJobs.as_ref().unwrap().len() - 1;
    sign_firm_contract(s, ji, plan.bid.as_ref());
    note_record_plan(s, p, bbl, lead, sf, floors, &rname);
    let programme = super::supply::programme_sf(super::supply::rentable_from_spec(sf, floors), &plan.mix);
    super::supply::queue_supply_project(s, bbl, SupplySource::from_js("rival").unwrap(), None, deliver_m, programme);
    super::claimjob::poach_for_build_to_suit(s, p, ri, rec, lead, sf, deliver_m);
    let text = if reuse {
        format!("{rname} is converting {} — {}k sf of obsolete {} to {}k sf of {use_}.", rec.address, crate::fmt::to_fixed(old_sf / 1000.0, 0), rec.class.as_str(), crate::fmt::to_fixed(sf / 1000.0, 0))
    } else if redev {
        format!("{rname} is tearing down {} for {}k sf of {use_} (was {}k).", rec.address, crate::fmt::to_fixed(sf / 1000.0, 0), crate::fmt::to_fixed(old_sf / 1000.0, 0))
    } else {
        format!("{rname} is building on their own land at {} — {}k sf of {use_}, ${}M.", rec.address, crate::fmt::to_fixed(sf / 1000.0, 0), crate::fmt::to_fixed(cost / 1e6, 1))
    };
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("event").unwrap(), text, bbl: None, why: None, lease: None });
}

/// dev.ts replacementSearch: the best replacement the site takes (each use the firm builds, each rung of the ladder adding
/// 8% to what stands), against what the standing building is worth as a building (`oc`), on the owner's own hurdle
/// (rivals.ts firmHurdle): the best clearing scheme, and the best hurdle seen. `buyout`: what its tenants are paid to go.
#[allow(clippy::too_many_arguments)]
fn replacement_search(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, site: &ParcelRecord, cls: &str, old_all: f64, oc: f64, buyout: f64, ri: usize)
    -> (Option<(super::devplan::Plan, &'static str, f64)>, f64) {
    let ltc = super::mind::mind_of(s, &s.rivals[ri]).ltvMax.0;
    let mut best: Option<(super::devplan::Plan, &'static str, f64)> = None;
    let mut max_h = 0.0f64;
    let Some(kr) = super::land::rec_of(site, &s.econ) else { return (None, 0.0) };
    for (ki, k) in super::appr::BUILT_CLASSES.iter().enumerate() {
        if !super::streetread::box_builds(s, &s.rivals[ri], k) { continue; }
        let plate = super::devfeas::coverage_of(k);
        // cityInfillCap (value.ts heightCapFloors: what the plate can stand up) against maxFloorsFor
        let cap = crate::land::value::physical_max_floors(site.lotArea.0 * 0.62, kr.lot_front, kr.lot_depth);
        let env = max(1.0, crate::jsnum::min(cap, crate::land::max_floors_for(&kr, plate, ki)));
        for fl in super::devfeas::floor_ladder(k, env) {
            if site.lotArea.0 * plate * fl < old_all * 1.08 { continue; }
            let Some(u) = super::devplan::underwrite_development(s, p, bbl, k, fl, plate, Some(oc), 0.0, None, 0.5, Some(ltc)) else { continue };
            if !u.financeable && !super::streetread::builds_without_bank(s, &s.rivals[ri]) { continue; }
            let plan = u.plan.with_buyout(buyout);
            let h = super::streetread::firm_hurdle(s, ri, &super::devfeas::start_plan(&plan), k, true, None);
            max_h = max(max_h, h);
            if h < 1.0 { continue; }
            if best.as_ref().map_or(true, |b| h > b.2) { best = Some((plan, k, h)); }
        }
    }
    let _ = cls;
    (best, max_h)
}

/// dev.ts ownerRedevelopment: an owner weighing its own building against the best building its site now pays for, with
/// its tenants paid `buyout` to go.
pub fn owner_redevelopment(s: &mut GameState, p: &JsMap<ParcelRecord>, ri: usize, bbl: &str, rec: &ParcelRecord, buyout: f64) -> Option<(&'static str, super::devplan::Plan, f64)> {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return None; }
    let mk = super::land::market_of(&s.econ)?;
    let oc = super::devfeas::let_site_basis(s, rec, &mk, buyout);
    let (best, _) = replacement_search(s, p, bbl, rec, rec.class.as_str(), rec.bldgArea.0, oc, buyout, ri);
    best.map(|(plan, k, h)| (k, plan, h))
}

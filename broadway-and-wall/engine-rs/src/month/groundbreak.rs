//! A FIRM BREAKS GROUND (rivals.ts `breakGround`; contractors.ts `signContract` on a firm's job; dev.ts
//! `noteRecordPlan`; RUST_PORT_PLAN.md phase 3 item 5): the standing building cleared (or the shell kept for a
//! conversion), the deal's investors signed and the first equity drawn, the job on the city's list, its
//! contract signed at the bid its plan was priced on, the delivery queued, a build-to-suit tenant poached.
use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::tables as tb;

/// proforma.ts devMix (no custom programme): one use, or the street's mixed stack.
pub fn dev_mix(use_: &str) -> JsMap<JsNum> {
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
    let label = if use_ == "multifamily" { "apartment".to_string() } else { tb::SECTOR_LABEL.iter().find(|(k, _)| *k == use_).map_or(use_, |(_, v)| v).to_lowercase() };
    let text = format!("Record filing · {who} · largest {label} building in the city: {} sf, {} floor{}, at {addr}.",
        crate::fmt::to_locale_string(round(sf)), crate::fmt::number_to_string(floors), if floors == 1.0 { "" } else { "s" });
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("event").unwrap(), text, bbl: Some(bbl.to_string()), why: None, lease: None });
}

/// rivals.ts breakGround. `deal`: the investors as the firm read them deciding (dealPartners when absent).
#[allow(clippy::too_many_arguments)]
pub fn break_ground(s: &mut GameState, p: &JsMap<ParcelRecord>, ri: usize, bbl: &str, rec: &ParcelRecord, use_: &str, plan: &super::devplan::Plan,
    redev: bool, reuse: bool, deal: Option<super::investors::JvDeal>) {
    let (sf, floors, cost) = (plan.sf, plan.floors, plan.cost_total);
    let what = if reuse { " (a conversion)" } else if redev { " (a teardown)" } else { "" };
    let rid = s.rivals[ri].id.clone();
    let use_noun = match use_ { "mixed" => "mixed use", "industrial" => "industrial space", k => super::playerquote::kind_word(k) };
    super::firmops::log_firm(s, &rid, FirmMove::Build, format!("Broke ground at {}: {} floor{} of {use_noun}{what}", rec.address, crate::fmt::number_to_string(floors), if floors == 1.0 { "" } else { "s" }), Some(bbl), Some(cost));
    let day_one = round(plan.equity * 0.40);
    let lead = super::devmonth::dominant_of(&dev_mix(use_));
    let month = s.month.0;
    let deliver_m = month + plan.months;
    if s.cityJobs.is_none() { s.cityJobs = Some(Vec::new()); }
    let old_sf = if redev { rec.bldgArea.0 } else { 0.0 };
    let rname = s.rivals[ri].name.clone();
    let shell = reuse.then(|| super::devmonth::standing_shell(s, bbl));   // (before the lot reads as cleared)
    if redev {
        let old_cls = rec.class.as_str();
        s.built.set(bbl, BuiltOverride { class: BuiltClassOrLand::from_js("land").unwrap(), design: None, mix: None, bldgArea: JsNum(0.0), floors: JsNum(0.0), buildSpec: None,
            yearBuilt: JsNum(0.0), suites: None, cov: None, product: None, draw: None, anchors: None, house: None, net: None, shell: None });
        if super::appr::BUILT_CLASSES.contains(&old_cls) { super::citygrowth::retire_building(s, rec); }
        if !reuse { s.demolished = Some(JsNum(s.demolished.map_or(0.0, |v| v.0) + 1.0)); }
        let ev = PropertyEvent { m: s.month, kind: PropertyEventKind::from_js(if reuse { "converted" } else { "demolished" }).unwrap(), r#use: Some(old_cls.to_string()), sf: Some(JsNum(old_sf)),
            floors: None, party: None, otherParty: None, amount: None,
            outcome: Some(if reuse { format!("{rname} is converting it to {use_noun}") } else { format!("{rname} cleared it for {use_noun}") }) };
        super::firmops::record_property_event(s, bbl, ev);
    }
    let deal = match deal { Some(d) => d, None => { let pitch = super::claimjob::deal_pitch(plan); super::investors::deal_partners(s, ri, super::claimjob::cheque_of(s, plan), pitch) } };
    // (the lot goes into the partnership as the firm's own: what it owes on it is the firm's to pay, not its partners')
    let back = if plan.commitment > 0.0 { super::cityjobs::lot_loan_at(s, ri, bbl, plan.lender) } else { 0.0 };
    if plan.commitment > 0.0 { super::cityjobs::retire_lot_loan(s, ri, bbl, 0.0, "", false); }
    super::investors::form_jv(s, ri, bbl, plan.land_basis, &deal);
    super::cityjobs::jv_fund(s, ri, bbl, day_one);
    {
        let r = &mut s.rivals[ri];
        r.cash = JsNum(r.cash.0 - day_one);
        super::firmops::tag_rival_deed(month, r, "dev", day_one, Some(bbl));
    }
    super::cityjobs::pay_points(s, ri, bbl, super::claimjob::points_of(s, plan));
    let mut job = serde_json::json!({
        "bbl": bbl, "use": use_, "sf": sf, "floors": floors, "startM": month, "deliverM": deliver_m, "mix": plan.mix,
        "firmId": rid, "cost": cost, "spent": day_one, "contingency": round(plan.contingency),
        "equityLeft": max(0.0, round(plan.equity) - day_one), "debt": 0, "commitment": round(cost * max(0.0, plan.ltc) * 1.12),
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
    job.net = Some(JsNum(plan.net));
    if super::room::played(s) { job.letting = Some(JsNum(round(plan.lease_up))); }
    job.shell = shell;
    s.cityJobs.as_mut().unwrap().push(job);
    let ji = s.cityJobs.as_ref().unwrap().len() - 1;
    super::devdesk::sign_job(s, ji, plan.spread, plan.open_spread, back);
    sign_firm_contract(s, ji, plan.bid.as_ref());
    note_record_plan(s, p, bbl, lead, sf, floors, &rname);
    let programme = super::supply::programme_sf(super::supply::job_rentable(sf, floors, Some(JsNum(plan.net))), &plan.mix);
    super::supply::queue_supply_project(s, bbl, SupplySource::from_js("rival").unwrap(), None, deliver_m, programme);
    super::claimjob::poach_for_build_to_suit(s, p, ri, rec, lead, sf, deliver_m);
    let text = if reuse {
        format!("{rname} is converting {}: {}k sf of obsolete {} to {}k sf of {use_noun}.", rec.address, crate::fmt::to_fixed(old_sf / 1000.0, 0), match rec.class.as_str() { "mixed" => "mixed use", "industrial" => "industrial space", k => super::playerquote::kind_word(k) }, crate::fmt::to_fixed(sf / 1000.0, 0))
    } else if redev {
        format!("{rname} is tearing down {} for {}k sf of {use_noun} (was {}k).", rec.address, crate::fmt::to_fixed(sf / 1000.0, 0), crate::fmt::to_fixed(old_sf / 1000.0, 0))
    } else {
        format!("{rname} is building on its own land at {}: {}k sf of {use_noun}, ${}M.", rec.address, crate::fmt::to_fixed(sf / 1000.0, 0), crate::fmt::to_fixed(cost / 1e6, 1))
    };
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("event").unwrap(), text, bbl: None, why: None, lease: None });
}

/// dev.ts replacementSearch: the best replacement the site takes (each use the firm builds, each rung of the ladder adding
/// 8% to what stands), against what the standing building is worth as a building (`oc`), on the owner's own hurdle
/// (rivals.ts firmHurdle): the best clearing scheme, and the best hurdle seen.
fn replacement_search(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, site: &ParcelRecord, cls: &str, old_all: f64, oc: f64, ri: usize)
    -> (Option<(super::devplan::Plan, &'static str, f64)>, f64) {
    let ltc = super::mind::job_ltv(&super::mind::mind_of(s, &s.rivals[ri]));
    let mut best: Option<(super::devplan::Plan, &'static str, f64)> = None;
    let mut max_h = 0.0f64;
    let Some(kr) = super::land::rec_of(site, &s.econ) else { return (None, 0.0) };
    let Some(mk) = super::land::market_kept(&s.econ) else { return (None, 0.0) };
    let tops = crate::land::best_heights(&kr, &crate::land::Ctx::new(&mk));
    for (ki, k) in super::appr::BUILT_CLASSES.iter().enumerate() {
        if !super::streetread::box_builds(s, &s.rivals[ri], k) { continue; }
        let plate = super::devfeas::coverage_of(k);
        let env = crate::land::max_floors_for(&kr, plate, ki);
        // (at the height that pays best, or the least that adds 8% to what stands)
        let need = (old_all * 1.08 / max(1.0, site.lotArea.0 * plate)).ceil();
        for fl in tops[ki].map(|t| max(t, need)).filter(|t| *t <= env) {
            let Some(u) = super::devplan::underwrite_development(s, p, bbl, k, fl, plate, Some(oc), 0.0, None, 0.5, Some(ltc), Some(&s.rivals[ri].id)) else { continue };
            if !u.financeable && !super::streetread::builds_without_bank(s, &s.rivals[ri]) { continue; }
            let h = super::streetread::firm_hurdle(s, ri, &super::devfeas::start_plan(&u.plan), k, true, None);
            max_h = max(max_h, h);
            if h < 1.0 { continue; }
            if best.as_ref().map_or(true, |b| h > b.2) { best = Some((u.plan, k, h)); }
        }
    }
    let _ = cls;
    (best, max_h)
}

/// dev.ts ownerRedevelopment: an owner weighing its own building against the best building its site now pays for.
pub fn owner_redevelopment(s: &mut GameState, p: &JsMap<ParcelRecord>, ri: usize, bbl: &str, rec: &ParcelRecord) -> Option<(&'static str, super::devplan::Plan, f64)> {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return None; }
    let mk = super::land::market_of(&s.econ)?;
    let oc = super::devfeas::redevelopment_basis(s, rec, &mk);
    let (best, _) = replacement_search(s, p, bbl, rec, rec.class.as_str(), rec.bldgArea.0, oc, ri);
    best.map(|(plan, k, h)| (k, plan, h))
}

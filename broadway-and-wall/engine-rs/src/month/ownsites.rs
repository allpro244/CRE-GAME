//! THE OWNER'S REVIEW OF ITS OWN SITES (rivals.ts `reviewOwnSites`, competitor rebuild step 6.16; with devTeam.ts
//! `notePencil`, rivals.ts `poolHeld`; RUST_PORT_PLAN.md phase 3 item 5). A firm's lots, and the buildings it could clear
//! or rework, go before its committee on the annual business plan (and at once when the land market's scheme for a lot
//! changes, or the deed was just bought): built at its own margin (B), held for a builder (W), sold now (S) or kept
//! as it stands (K). It lists what a buyer nets more for, reworks what pays, and takes on what its team, its desk and its
//! money allow, best surplus per dollar of its equity first. A scheme for a vacant lot is signed first, and comes back
//! here to start or be given up once its planning is done, as one on a lot under contract does (breakplans.rs).
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::maturities::Town;
use super::tables as T;

const SITE_REVIEW_M: f64 = 12.0;

/// devTeam.ts notePencil: a site passed the firm's own development test this month (its deal flow, pencils12).
pub fn note_pencil(s: &mut GameState, ri: usize, bbl: &str) {
    let month = s.month.0;
    let r = &mut s.rivals[ri];
    r.lastPencilM = Some(JsNum(month));
    let mut ring: Vec<RivalPencilsItem> = r.pencils.take().unwrap_or_default().into_iter().filter(|x| x.m.0 > month - 12.0 && x.bbl != bbl).collect();
    ring.push(RivalPencilsItem { m: JsNum(month), bbl: bbl.to_string() });
    r.pencils = Some(ring);
}
/// rivals.ts poolHeld: a start no firm could fund for want of the deal's investors, counted on the year's pool.
pub fn pool_held(s: &mut GameState) {
    let p = super::investors::investor_pool(s);
    p.held = Some(JsNum(p.held.map_or(0.0, |v| v.0) + 1.0));
}
/// rivals.ts siteKey: the land market's scheme for a lot, as a key (a change is a review event).
fn site_key(s: &GameState, rec: &ParcelRecord, mk: &crate::land::market::Market) -> String {
    match super::land::residual_scheme(rec, &s.econ, mk) {
        Ok(Some(sc)) if sc.psf > 0.0 => format!("{}|{}|{}", super::land::class_of(sc.use_), crate::fmt::number_to_string(sc.floors),
            sc.product.map_or("", |i| crate::land::products::PRODUCTS[i].key)),
        _ => "-".into(),
    }
}

/// `due`: on a scheme already signed and planned.
struct Start { bbl: String, rec: ParcelRecord, use_: String, plan: super::devplan::Plan, redev: bool, reuse: bool, due: bool, rank: f64, alt: f64, net: f64, ask: f64 }
struct Repos { bbl: String, rec: ParcelRecord, q: f64, spend: f64, months: f64, rank: f64 }

fn list_site(s: &mut GameState, ri: usize, bbl: &str, ask: f64, reserve: f64, n: JsMap<JsNum>, t: String) {
    let (id, name) = (s.rivals[ri].id.clone(), s.rivals[ri].name.clone());
    let ev = super::why::Ev { a: Some(WhyEventA::Rival), aid: Some(id.clone()), name: Some(name), bbl: Some(bbl.to_string()), n: Some(n), ..super::why::Ev::new("market.list", t) };
    let why_id = super::why::why(s, ev, &[]);
    let month = s.month.0;
    let mut li: Listing = serde_json::from_value(serde_json::json!({
        "bbl": bbl, "ask": ask, "reserve": reserve, "whyId": why_id, "listedM": month, "expiresM": month + T::LISTING_TERM_M, "sellerId": id, "reason": "voluntary",
    })).expect("reviewOwnSites: the listing");
    super::firmops::on_seller_clock(s, &mut li);
    s.listings.push(li);
}

/// rivals.ts reviewOwnSites.
pub fn review_own_sites(s: &mut GameState, p: &JsMap<ParcelRecord>, ri: usize) {
    if s.rivals[ri].bbls.is_empty() { return; }
    let mk = super::land::market_of(&s.econ);
    review_own_sites_on(s, p, ri, mk)
}
/// review_own_sites on the land market of the state's econ, already made (None: refused, and nothing is reviewed).
pub(super) fn review_own_sites_on(s: &mut GameState, p: &JsMap<ParcelRecord>, ri: usize, mk: Option<crate::land::market::Market>) {
    if s.rivals[ri].bbls.is_empty() { return; }
    let Some(mk) = mk else { return };
    let month = s.month.0;
    let m = super::mind::mind_of(s, &s.rivals[ri]);
    let clears = m.r#box.plans.contains(&PlanKind::Redevelop) || m.r#box.plans.contains(&PlanKind::Convert);
    let repos = m.r#box.plans.contains(&PlanKind::Reposition);
    struct Item { bbl: String, rec: ParcelRecord, land: bool, last: f64, ev: bool, key: Option<String>, fresh: Option<f64>, due: Option<GameStateCityPlansItem> }
    let mut queue: Vec<Item> = Vec::new();
    let rid = s.rivals[ri].id.clone();
    let filed: Vec<GameStateCityPlansItem> = s.cityPlans.iter().flatten().filter(|x| x.firmId.as_deref() == Some(rid.as_str())).cloned().collect();
    let mut snap = super::lots::TownSnap::new(s, p);
    let own: Vec<String> = s.rivals[ri].bbls.to_vec();
    for (bbl, taken) in own.iter().zip(super::rivalsmonth::taken(s, &own)) {
        let r = &s.rivals[ri];
        if taken || s.developments.get(bbl).is_some() || s.holdings.get(bbl).is_some() || r.works.as_ref().is_some_and(|w| w.get(bbl).is_some()) { continue; }
        if s.merged.as_ref().is_some_and(|x| x.get(bbl).is_some()) { continue; }
        let Some(rec) = super::lots::resolve_rec(p, s, &mut snap, bbl) else { continue };
        if !(rec.lotArea.0 > 0.0) { continue; }
        let land = rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0);
        let landmarked = s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) || s.landmarkCalendar.as_ref().is_some_and(|l| l.get(bbl).is_some());
        if !land && (s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) || !(repos || (clears && !landmarked))) { continue; }
        // a lot with the firm's scheme on file waits for it: neither sold nor started before its planning is done
        let due = if land { filed.iter().find(|x| x.bbl == *bbl) } else { None };
        if due.is_some_and(|x| x.own != Some(true) || month < x.breakM.0) { continue; }
        let last = super::rivalsmonth::review_since(s, r, bbl);
        let key = if land { Some(site_key(s, &rec, &mk)) } else { None };
        let since = r.heldSince.as_ref().and_then(|h| h.get(bbl)).map(|v| v.0);
        let fresh = r.lastReviewM.as_ref().and_then(|x| x.get(bbl)).is_none() && since.is_some_and(|v| month - v < SITE_REVIEW_M);
        let ev = fresh || due.is_some() || (land && r.siteScheme.as_ref().and_then(|x| x.get(bbl)).is_some_and(|k| Some(k) != key.as_ref()));
        if !ev && month - last < SITE_REVIEW_M { continue; }
        queue.push(Item { bbl: bbl.clone(), rec, land, last, ev, key, fresh: if fresh { since } else { None }, due: due.cloned() });
    }
    if queue.is_empty() { return; }
    let n_own = s.rivals[ri].bbls.len() as f64;
    let events = queue.iter().filter(|q| q.ev).count();
    super::firmops::js_sort_by(&mut queue, |a, b| if a.ev == b.ev {
        let d = a.last - b.last;
        if d != 0.0 && !d.is_nan() { d } else if a.bbl < b.bbl { -1.0 } else if a.bbl > b.bbl { 1.0 } else { 0.0 }
    } else if a.ev { -1.0 } else { 1.0 });
    let take = events + (n_own / SITE_REVIEW_M).ceil() as usize;
    queue.truncate(take);
    // a signed scheme its owner gives up comes off the file, its money and its place in the team with it
    let give_up = |s: &mut GameState, it: &Item| if it.due.is_some() {
        if let Some((_, pl)) = super::breakplans::off_file(s, &rid, &it.bbl) { super::breakplans::plan_ended(s, &pl, false); }
        if let Some(k) = &it.key { s.rivals[ri].siteScheme.get_or_insert_with(JsMap::new).set(&it.bbl, k.clone()); }
    };
    let sells = !s.rivals[ri].stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan());
    let mut starts: Vec<Start> = Vec::new();
    let mut reposq: Vec<Repos> = Vec::new();
    let mut was: Vec<(String, Option<f64>)> = Vec::new();
    // the reviewed deeds listed on the way (none was on the tape when its review began)
    let mut listed: Vec<String> = Vec::new();
    for it in queue {
        let bbl = it.bbl.clone();
        let rec = it.rec.clone();
        was.push((bbl.clone(), s.rivals[ri].lastReviewM.as_ref().and_then(|x| x.get(&bbl)).map(|v| v.0)));
        s.rivals[ri].lastReviewM.get_or_insert_with(JsMap::new).set(&bbl, JsNum(it.fresh.unwrap_or(month)));
        // (a lot with a scheme on file keeps the site's reading it was signed on)
        if let (Some(k), None) = (&it.key, &it.due) { s.rivals[ri].siteScheme.get_or_insert_with(JsMap::new).set(&bbl, k.clone()); }
        let r = &s.rivals[ri];
        let own_o = super::firmplans::PlanOpts { owner: true, held_m: Some(super::seller::deed_held_m(s, r, &bbl)), end_m: super::team::deed_end_m(s, r, &bbl), ..Default::default() };
        let grade = if it.land { None } else { Some(super::mark::asset_grade(r, &rec)) };
        let view = if it.land { None } else {
            let lp = super::value::LandPx::new(&s.econ, Some(&mk));
            // (planning::market_appraisal: no deed of yours is in the queue)
            let p_ref = super::planning::street_appraisal(s, &lp, &rec, &bbl, grade);
            super::dealview::deal_view(s, &lp, &rec, &bbl, p_ref, grade, Some(super::mark::deed_cond_idx(s, r, &rec)), false, false, false, false)
        };
        let lot = super::firmplans::lot_of(s, &rec, &mk);
        let pv = super::firmplans::plan_values(s, r, &rec, view.as_ref(), &own_o, false, lot.as_ref());
        let lp = super::value::LandPx::new(&s.econ, Some(&mk));
        let net = |s: &GameState, px: f64| px - super::firmplans::street_sale_cost(px, s) - super::seller::gains_tax_on(s, &lp, r, &bbl, Some(&rec), px);
        let money = super::demand::money;
        if it.land {
            let b = pv.iter().find(|x| x.plan == "redevelop").map_or(0.0, |x| x.value);
            let bidder = super::bidder::bidder_of(s, r);
            let bv = super::firmplans::BankerView { id: &r.id, lean: bidder.lean, eq_prem: bidder.eq_prem, ltv_cap: bidder.ltv_cap, file_spread: bidder.file_spread, own: None };
            let w = max(0.0, match &lot { Some(l) => super::firmplans::hold_value_for(s, &bv, &rec, l, true), None => 0.0 });
            let keep = max(b, w);
            let (mut sv, mut top) = (0.0, 0.0);
            if sells {
                // (nothing before the first ground is broken writes what the land market reads)
                let town = Town::with_market(s, p, Some(mk.clone()));
                let li = super::bidround::RoundListing { bbl: bbl.clone(), ask: max(1.0, keep), ..Default::default() };
                let bids = town.read(s, |lp2, recs, _| super::bidround::land_bid_round(s, lp2, recs, &rec, &li, lot.as_ref(), None).0);
                top = bids.first().map_or(0.0, |x| x.bid);
                sv = if top > 0.0 { net(s, top) } else { 0.0 };
            }
            if sells && sv > keep {
                let reserve = round((keep + super::seller::gains_tax_on(s, &lp, r, &bbl, Some(&rec), keep) + super::firmplans::street_sale_cost(keep, s)) / 1000.0) * 1000.0;
                let ask = round(top / 1000.0) * 1000.0;
                let mut n = JsMap::new();
                n.set("ask", JsNum(ask)); n.set("reserve", JsNum(reserve)); n.set("wait", JsNum(round(w))); n.set("build", JsNum(round(b))); n.set("top", JsNum(round(top)));
                let t = format!("{} lists {}: a buyer would pay {}, more than the {} it is worth to them {}", r.name, rec.address, money(top), money(keep), if b >= w { "built on" } else { "held" });
                list_site(s, ri, &bbl, ask, reserve, n, t);
                listed.push(bbl.clone());
                give_up(s, &it);
                continue;
            }
            if !(b > 0.0) || b < max(w, sv) { give_up(s, &it); continue; }
            // a scheme signed for a use that is no longer the lot's best is worth what that use makes here today (a mixed one
            // is the shops a lot takes, with floors above: firmreview.rs)
            let b_due = match &it.due {
                Some(f) => {
                    let (use_, sc) = (if f.r#use == "mixed" { "retail" } else { f.r#use.as_str() }, lot.as_ref().and_then(|l| l.sc.as_ref()));
                    if sc.is_some_and(|x| super::land::class_of(x.use_) == use_) { b } else { super::citygrowth::worth_of_use(s, r, &rec, sc, use_) }
                }
                None => b,
            };
            let stands = b_due > 0.0 && b_due >= max(w, sv);
            // where that no longer pays it comes off the file, and the lot is drawn below for the use that does
            if !stands { give_up(s, &it); }
            if let Some(f) = it.due.as_ref().filter(|_| stands) {
                // the scheme it signed, on today's numbers (a product is the one the site was read for that day, and its site plan sets its plate)
                let product = s.rivals[ri].siteScheme.as_ref().and_then(|x| x.get(&bbl)).and_then(|k| k.split('|').nth(2)).filter(|k| !k.is_empty()).map(str::to_string);
                let plate = if product.is_some() { 1.0 } else { f.plate.0 };
                let Some(uw) = super::devplan::underwrite_development(s, p, &bbl, &f.r#use, f.floors.0, plate, None, 0.0, product.as_deref(), f.spec.0, Some(f.ltc.0)) else { give_up(s, &it); continue };
                // no desk lends on it this month: it stays on file and is asked again the next
                if !uw.financeable { continue; }
                let eq = uw.plan.equity * super::room::sponsor_share_of(s, &s.rivals[ri]);
                starts.push(Start { bbl: bbl.clone(), rec: rec.clone(), use_: f.r#use.clone(), plan: uw.plan, redev: false, reuse: false, due: true, rank: (b_due - max(w, sv)) / max(1.0, eq), alt: w, net: sv, ask: top });
                continue;
            }
            let Ok(Some(hbu)) = super::land::residual_scheme(&rec, &s.econ, &mk) else { continue };
            if !(hbu.psf > 0.0) { continue; }
            let use_ = super::land::class_of(hbu.use_);
            let mut floors = hbu.floors;
            let kr = super::land::rec_of(&rec, &s.econ).unwrap();
            let infill = crate::land::value::physical_max_floors(rec.lotArea.0 * 0.62, kr.lot_front, kr.lot_depth);
            if floors > infill { floors = infill; }
            let cap = match use_ { "retail" => Some(crate::land::value::RETAIL_FLOORS_MAX), "industrial" => Some(crate::land::value::INDUSTRIAL_FLOORS_MAX), _ => None };
            if let Some(c) = cap { if floors > c { floors = c; } }
            let product = hbu.product.map(|i| crate::land::products::PRODUCTS[i].key);
            let Some(uw) = super::devplan::underwrite_development(s, p, &bbl, use_, floors, hbu.coverage, None, super::firmreview::plan_lead_m(super::firmreview::lead_of(use_)), product, 0.5, None) else { continue };
            if !uw.financeable { continue; }
            let eq = uw.plan.equity * super::room::sponsor_share_of(s, &s.rivals[ri]);
            starts.push(Start { bbl: bbl.clone(), rec: rec.clone(), use_: use_.to_string(), plan: uw.plan, redev: false, reuse: false, due: false, rank: (b - max(w, sv)) / max(1.0, eq), alt: w, net: sv, ask: top });
            continue;
        }
        let Some(best) = pv.first() else { continue };
        if !matches!(best.plan, "redevelop" | "convert" | "reposition") { continue; }
        let landmarked = s.landmarks.as_ref().is_some_and(|l| l.get(&bbl).is_some()) || s.landmarkCalendar.as_ref().is_some_and(|l| l.get(&bbl).is_some());
        if best.plan != "reposition" && (!clears || landmarked) { continue; }
        let k = pv.get(1).map_or(0.0, |x| x.value);
        let mark = super::mark::mark_value(s, &lp, r, &rec, false);
        let sv = net(s, mark);
        if best.value < max(k, sv) { continue; }
        if best.plan == "reposition" {
            let Some(v) = &view else { continue };
            let (q, spend, months) = super::firmplans::reposition_work(s, &rec, v.cond_idx, v.catch_up);
            if !(spend > 0.0) { continue; }
            reposq.push(Repos { bbl: bbl.clone(), rec: rec.clone(), q, spend, months, rank: (best.value - max(k, sv)) / max(1.0, spend) });
            continue;
        }
        if best.plan == "convert" {
            let Some(plan) = super::devplan::plan_reuse_at(s, p, &bbl, mark, "multifamily", None) else { continue };
            let eq = plan.equity * super::room::sponsor_share_of(s, r);
            starts.push(Start { bbl: bbl.clone(), rec: rec.clone(), use_: "multifamily".to_string(), plan, redev: true, reuse: true, due: false, rank: (best.value - max(k, sv)) / max(1.0, eq), alt: k, net: sv, ask: mark });
            continue;
        }
        let Some((u, plan, _)) = super::groundbreak::owner_redevelopment(s, p, ri, &bbl, &rec) else { continue };
        let eq = plan.equity * super::room::sponsor_share_of(s, &s.rivals[ri]);
        starts.push(Start { bbl: bbl.clone(), rec: rec.clone(), use_: u.to_string(), plan, redev: true, reuse: false, due: false, rank: (best.value - max(k, sv)) / max(1.0, eq), alt: k, net: sv, ask: mark });
    }
    let back = |s: &mut GameState, bbl: &str, was: &[(String, Option<f64>)]| {
        let prev = was.iter().find(|(b, _)| b == bbl).and_then(|(_, v)| *v);
        let lr = s.rivals[ri].lastReviewM.get_or_insert_with(JsMap::new);
        match prev { None => { lr.remove(bbl); } Some(v) => lr.set(bbl, JsNum(v)) }
    };
    super::firmops::js_sort_by(&mut reposq, |a, b| { let d = b.rank - a.rank; if d != 0.0 && !d.is_nan() { d } else if a.bbl < b.bbl { -1.0 } else { 1.0 } });
    // what the firm can put to work, kept from one deed to the next until its money or its books move (a deed passed over
    // only gets its review's date back)
    let mut dep: Option<f64> = None;
    let deployable = |s: &GameState, broke: bool, dep: &mut Option<f64>| {
        // (breaking ground moves the standing stock, which the land market reads)
        let now = || { let town = if broke { Town::new(s, p) } else { Town::with_market(s, p, Some(mk.clone())) }; super::position::deployable(s, &town, &s.rivals[ri]) };
        let v = *dep.get_or_insert_with(now);
        debug_assert_eq!(v.to_bits(), now().to_bits());
        v
    };
    for x in &reposq {
        if x.spend > deployable(s, false, &mut dep) { back(s, &x.bbl, &was); continue; }
        let draw = super::cityjobs::line_draw_for(s, ri, x.spend);
        if s.rivals[ri].cash.0 + draw < x.spend { back(s, &x.bbl, &was); continue; }
        dep = None;
        super::rivaldebt::draw_line(s, ri, draw);
        let cost = round(x.spend);
        let r = &mut s.rivals[ri];
        r.cash = JsNum(r.cash.0 - cost);
        r.capexYr = Some(JsNum(r.capexYr.map_or(0.0, |v| v.0) + cost));
        super::firmops::tag_rival_deed(month, r, "capex", cost, Some(&x.bbl));
        r.works.get_or_insert_with(JsMap::new).set(&x.bbl, RivalWorksEntry { q: JsNum(x.q), doneM: JsNum(month + max(1.0, x.months)), cost: JsNum(cost) });
        let id = r.id.clone();
        super::firmops::log_firm(s, &id, FirmMove::Build, format!("Repositioning {}: {} of work, done {}", x.rec.address, super::demand::money(cost), super::econ::month_label(month + max(1.0, x.months))), Some(&x.bbl), Some(cost));
    }
    if starts.is_empty() { return; }
    super::firmops::js_sort_by(&mut starts, |a, b| { let d = b.rank - a.rank; if d != 0.0 && !d.is_nan() { d } else if a.bbl < b.bbl { -1.0 } else { 1.0 } });
    let mut broke = false;
    for x in starts {
        note_pencil(s, ri, &x.bbl);
        // a scheme come due has its own place in the team and its own money: off the file while it is asked, and back on it if the start must wait
        let signed = if x.due { super::breakplans::off_file(s, &rid, &x.bbl) } else { None };
        if signed.is_some() { dep = None; }
        let wait = |s: &mut GameState, dep: &mut Option<f64>| {
            back(s, &x.bbl, &was);
            if let Some((at, pl)) = &signed { s.cityPlans.get_or_insert_with(Vec::new).insert(*at, pl.clone()); *dep = None; }
        };
        if super::room::dev_room(s, &s.rivals[ri], month, None) <= 0.0 { wait(s, &mut dep); continue; }
        let plan = &x.plan;
        if plan.commitment > 0.0 && !super::rivaldebt::desk_with_room(s, &s.rivals[ri].id, plan.commitment, false) { wait(s, &mut dep); continue; }
        let pitch = super::claimjob::deal_pitch(plan);
        let deal = super::investors::deal_partners(s, ri, plan.equity, pitch);
        let share = deal.g;
        if plan.equity * share > deployable(s, broke, &mut dep) {
            if sells && x.net > x.alt && x.ask > 0.0 && !listed.contains(&x.bbl) {
                let r = s.rivals[ri].clone();
                let lp = super::value::LandPx::new(&s.econ, Some(&mk));
                let keep = max(0.0, x.alt);
                let reserve = round((keep + super::seller::gains_tax_on(s, &lp, &r, &x.bbl, Some(&x.rec), keep) + super::firmplans::street_sale_cost(keep, s)) / 1000.0) * 1000.0;
                let ask = round(max(x.ask, reserve) / 1000.0) * 1000.0;
                let mut n = JsMap::new();
                n.set("ask", JsNum(ask)); n.set("reserve", JsNum(reserve)); n.set("keep", JsNum(round(keep))); n.set("need", JsNum(round(plan.equity * share))); n.set("top", JsNum(round(x.ask)));
                let t = format!("{} lists {}: it cannot fund the scheme it bought it for, and a buyer would pay more than the {} it is worth to it without one", r.name, x.rec.address, super::demand::money(keep));
                list_site(s, ri, &x.bbl, ask, reserve, n, t);
                listed.push(x.bbl.clone());
                if let Some((_, pl)) = &signed { super::breakplans::plan_ended(s, pl, false); }
                dep = None;
                continue;
            }
            wait(s, &mut dep); continue;
        }
        if !x.redev && !x.due {
            // signed today and built once it is planned; its money is spoken for from today
            let lead = super::firmreview::lead_of(&x.use_);
            let c = super::firmreview::Commit { bbl: x.bbl.clone(), rec: x.rec.clone(), use_: x.use_.clone(), floors: plan.floors, plate: plan.coverage, spec: plan.spec, ltc: plan.ltc, kids: Vec::new(),
                land: plan.land_basis, limit: plan.land_basis, sf: plan.sf * plan.mix.get(lead).map_or(1.0, |v| v.0), contest: None, redev: false, own: true, equity: plan.equity * share };
            if super::firmreview::commit_plan(s, Some(ri), &c, &rid, 0.0, false, true) { dep = None; }
            continue;
        }
        let need = round(plan.equity * 0.40 * share);
        let draw = super::cityjobs::line_draw_for(s, ri, need);
        if s.rivals[ri].cash.0 + draw < need {
            if deal.short {
                let n0 = round(plan.equity * 0.40 * deal.g0);
                if s.rivals[ri].cash.0 + super::cityjobs::line_draw_for(s, ri, n0) >= n0 { pool_held(s); }
            }
            wait(s, &mut dep); continue;
        }
        (dep, broke) = (None, true);
        super::rivaldebt::draw_line(s, ri, draw);
        super::groundbreak::break_ground(s, p, ri, &x.bbl, &x.rec, &x.use_, &x.plan, x.redev, x.reuse, Some(deal));
        if let Some((_, pl)) = &signed { super::breakplans::plan_ended(s, pl, true); }
    }
    let _ = min;
}

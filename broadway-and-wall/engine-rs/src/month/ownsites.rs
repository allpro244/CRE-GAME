//! THE OWNER'S REVIEW OF ITS OWN SITES (rivals.ts `reviewOwnSites`, competitor rebuild step 6.16; with devTeam.ts
//! `notePencil`, rivals.ts `poolHeld`; RUST_PORT_PLAN.md phase 3 item 5). A firm's lots, and the buildings it could clear
//! or rework, go before its committee on the annual business plan (and at once when the land market's scheme for a lot
//! changes, or a building was just bought): built at its own margin (B), held for a builder (W), sold now (S) or kept
//! as it stands (K). It lists what a buyer nets more for, reworks what pays, and starts what its team, its desk and its
//! money allow, best surplus per dollar of its equity first.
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
/// A lot as firmplans::lot_of reads it off the land market, before its upkeep (None: the land kernel will not take it).
type LandRead = Option<(crate::land::market::Rec, Option<crate::land::ResidualScheme>, Vec<crate::land::Scheme>)>;
/// Each lot's read, shared out: a function of the lot's record, the econ and the market alone.
fn land_reads(s: &GameState, recs: &[&ParcelRecord], mk: &crate::land::market::Market) -> Vec<LandRead> {
    if recs.is_empty() { return Vec::new(); }
    let cx = crate::land::Ctx::new(mk);
    super::lanes::each(recs.len(), 1, |i| super::land::rec_of(recs[i], &s.econ).map(|kr| {
        let (sc, picks) = crate::land::residual_full(&kr, &cx);
        (kr, sc, picks)
    }))
}
/// rivals.ts siteKey: the land market's scheme for a lot, as a key (a change is a review event).
fn site_key(read: &LandRead) -> String {
    match read {
        Some((_, Some(sc), _)) if sc.psf > 0.0 => format!("{}|{}|{}", super::land::class_of(sc.use_), crate::fmt::number_to_string(sc.floors),
            sc.product.map_or("", |i| crate::land::products::PRODUCTS[i].key)),
        _ => "-".into(),
    }
}

/// A deed before the committee: when it was last looked at, and what brings it here now.
struct Item { bbl: String, rec: ParcelRecord, land: bool, last: f64, ev: bool, key: Option<String>, fresh: Option<f64>, read: Option<LandRead> }
/// What the firm reads of a deed before it asks anyone: a building's numbers, the lot's schemes, what each plan is worth
/// to it and what a lot is worth to it held.
struct Worth<'m> { lot: Option<super::firmplans::Lot<'m>>, pv: Vec<super::firmplans::PlanValue>, wait: f64 }
/// Each deed's worth to the firm, shared out: a read of the state as it stands and of the deed's own record.
fn worths<'m>(s: &GameState, p: &JsMap<ParcelRecord>, ri: usize, mk: &'m crate::land::market::Market, items: &[Item]) -> Vec<Worth<'m>> {
    let snap = std::cell::RefCell::new(super::lots::TownSnap::new(s, p));
    let recs = |b: &str| super::lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
    let r = &s.rivals[ri];
    super::lanes::read(s, &super::value::LandPx::new(&s.econ, Some(mk)), &recs, items.len(), 1, |lp, _, k| {
        let Item { bbl, rec, land, read, .. } = &items[k];
        let own = super::firmplans::PlanOpts { owner: true, held_m: Some(super::seller::deed_held_m(s, r, bbl)), end_m: super::team::deed_end_m(s, r, bbl), reinvests: super::seller::reinvests(s, r, bbl), ..Default::default() };
        let grade = if *land { None } else { Some(super::mark::asset_grade(s, r, rec)) };
        let view = if *land { None } else {
            // (planning::market_appraisal: no deed of yours is in the queue)
            let p_ref = super::planning::street_appraisal(s, lp, rec, bbl, grade);
            super::dealview::deal_view(s, lp, rec, bbl, p_ref, grade, Some(super::mark::deed_cond_idx(s, r, rec)), false, false, false, false)
        };
        // (nothing before the first ground is broken writes what the land market or a lot's read takes of the econ)
        let lot = match read.clone() { Some(x) => x.map(|(kr, sc, picks)| super::firmplans::finish_lot(s, rec, mk, kr, sc, picks)), None => super::firmplans::lot_of(s, rec, mk) };
        debug_assert_eq!(format!("{:?}", lot.as_ref().map(|l| (&l.kr, &l.sc, &l.picks))), format!("{:?}", super::firmplans::lot_of(s, rec, mk).as_ref().map(|l| (&l.kr, &l.sc, &l.picks))));
        let pv = super::firmplans::plan_values(s, r, rec, view.as_ref(), &own, false, lot.as_ref());
        let wait = match &lot {
            Some(l) if *land => {
                let bidder = super::bidder::bidder_of(s, r);
                let bv = super::firmplans::BankerView { id: &r.id, lean: bidder.lean, eq_prem: bidder.eq_prem, ltv_cap: bidder.ltv_cap, file_spread: bidder.file_spread, own: None };
                super::firmplans::hold_value_for(s, &bv, rec, l, true)
            }
            _ => 0.0,
        };
        Worth { lot, pv, wait }
    })
}

struct Start { bbl: String, rec: ParcelRecord, use_: &'static str, plan: super::devplan::Plan, redev: bool, reuse: bool, rank: f64, alt: f64, net: f64, ask: f64 }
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
    let mk = super::land::market_kept(&s.econ);
    let mut snap = super::lots::TownSnap::new(s, p);
    let recs = s.rivals[ri].bbls.iter().map(|b| super::lots::resolve_rec(p, s, &mut snap, b)).collect();
    review_own_sites_on(s, p, ri, mk, recs)
}
/// review_own_sites on the land market of the state's econ, already made (None: refused, and nothing is reviewed), and on
/// each deed's record in the order the firm holds them.
pub(super) fn review_own_sites_on(s: &mut GameState, p: &JsMap<ParcelRecord>, ri: usize, mk: Option<std::sync::Arc<crate::land::market::Market>>, recs: Vec<Option<ParcelRecord>>) {
    if s.rivals[ri].bbls.is_empty() { return; }
    let Some(mk) = mk else { return };
    let month = s.month.0;
    let m = super::mind::mind_of(s, &s.rivals[ri]);
    let clears = m.r#box.plans.contains(&PlanKind::Redevelop) || m.r#box.plans.contains(&PlanKind::Convert);
    let repos = m.r#box.plans.contains(&PlanKind::Reposition);
    let mut open: Vec<(&String, ParcelRecord, bool)> = Vec::new();
    let own: Vec<String> = s.rivals[ri].bbls.to_vec();
    debug_assert_eq!(own.len(), recs.len());
    for ((bbl, taken), rec) in own.iter().zip(super::rivalsmonth::taken(s, &own)).zip(recs) {
        let r = &s.rivals[ri];
        if taken || s.developments.get(bbl).is_some() || s.holdings.get(bbl).is_some() || r.works.as_ref().is_some_and(|w| w.get(bbl).is_some()) { continue; }
        if s.merged.as_ref().is_some_and(|x| x.get(bbl).is_some()) { continue; }
        let Some(rec) = rec else { continue };
        if !(rec.lotArea.0 > 0.0) { continue; }
        let land = rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0);
        // (nor may the owner of a building alone clear it: the land's owner has the lot)
        let landmarked = super::appraise::land_lease_of(s, bbl).is_some() || s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) || s.landmarkCalendar.as_ref().is_some_and(|l| l.get(bbl).is_some());
        let repos = repos || super::seller::reinvests(s, r, bbl);
        if !land && (s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) || !(repos || (clears && !landmarked))) { continue; }
        open.push((bbl, rec, land));
    }
    // each lot's scheme on the land market, which its key is read off and its review below plans on
    let mut reads = land_reads(s, &open.iter().filter(|x| x.2).map(|x| &x.1).collect::<Vec<_>>(), &mk).into_iter();
    let mut queue: Vec<Item> = Vec::new();
    for (bbl, rec, land) in open {
        let r = &s.rivals[ri];
        let last = super::rivalsmonth::review_since(s, r, bbl);
        let read = if land { reads.next() } else { None };
        let key = read.as_ref().map(site_key);
        let since = r.heldSince.as_ref().and_then(|h| h.get(bbl)).map(|v| v.0);
        let fresh = !land && r.lastReviewM.as_ref().and_then(|x| x.get(bbl)).is_none() && since.is_some_and(|v| month - v < SITE_REVIEW_M);
        let ev = fresh || (land && r.siteScheme.as_ref().and_then(|x| x.get(bbl)).is_some_and(|k| Some(k) != key.as_ref()));
        if !ev && month - last < SITE_REVIEW_M { continue; }
        queue.push(Item { bbl: bbl.clone(), rec, land, last, ev, key, fresh: if fresh { since } else { None }, read });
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
    let sells = !s.rivals[ri].stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan());
    let mut starts: Vec<Start> = Vec::new();
    let mut reposq: Vec<Repos> = Vec::new();
    let mut was: Vec<(String, Option<f64>)> = Vec::new();
    // the reviewed deeds listed on the way (none was on the tape when its review began)
    let mut listed: Vec<String> = Vec::new();
    // the queue's worths, read together: a review writes the date and the scheme it saw, which no worth reads, and may put
    // a lot on the tape; the rest are read again after that
    let mut read = Vec::new().into_iter();
    for (k, it) in queue.iter().enumerate() {
        if read.len() == 0 { read = worths(s, p, ri, &mk, &queue[k..]).into_iter(); }
        let Worth { lot, pv, wait } = read.next().unwrap();
        let (bbl, rec) = (&it.bbl, &it.rec);
        was.push((bbl.clone(), s.rivals[ri].lastReviewM.as_ref().and_then(|x| x.get(bbl)).map(|v| v.0)));
        s.rivals[ri].lastReviewM.get_or_insert_with(JsMap::new).set(bbl, JsNum(it.fresh.unwrap_or(month)));
        if let Some(k) = &it.key { s.rivals[ri].siteScheme.get_or_insert_with(JsMap::new).set(bbl, k.clone()); }
        let r = &s.rivals[ri];
        let lp = super::value::LandPx::new(&s.econ, Some(&mk));
        let net = |s: &GameState, px: f64| px - super::firmplans::street_sale_cost(px, s) - super::seller::gains_tax_on(s, &lp, r, bbl, Some(rec), px);
        let money = super::demand::money;
        if it.land {
            let b = pv.iter().find(|x| x.plan == "redevelop").map_or(0.0, |x| x.value);
            let w = max(0.0, wait);
            let keep = max(b, w);
            let (mut sv, mut top) = (0.0, 0.0);
            if sells {
                // (nothing before the first ground is broken writes what the land market reads)
                let town = Town::with_market(s, p, Some(mk.clone()));
                let li = super::bidround::RoundListing { bbl: bbl.clone(), ask: max(1.0, keep), ..Default::default() };
                let bids = town.read(s, |lp2, recs, _| super::bidround::land_bid_round(s, lp2, recs, rec, &li, lot.as_ref(), None).0);
                top = bids.first().map_or(0.0, |x| x.bid);
                sv = if top > 0.0 { net(s, top) } else { 0.0 };
            }
            if sells && sv > keep {
                let reserve = round((keep + super::seller::gains_tax_on(s, &lp, r, bbl, Some(rec), keep) + super::firmplans::street_sale_cost(keep, s)) / 1000.0) * 1000.0;
                let ask = round(top / 1000.0) * 1000.0;
                let mut n = JsMap::new();
                n.set("ask", JsNum(ask)); n.set("reserve", JsNum(reserve)); n.set("wait", JsNum(round(w))); n.set("build", JsNum(round(b))); n.set("top", JsNum(round(top)));
                let t = format!("{} lists {}: a buyer would pay {}, more than the {} it is worth to them {}", r.name, rec.address, money(top), money(keep), if b >= w { "built on" } else { "held" });
                list_site(s, ri, bbl, ask, reserve, n, t);
                listed.push(bbl.clone());
                read = Vec::new().into_iter();
                continue;
            }
            if !(b > 0.0) || b < max(w, sv) { continue; }
            let Some(hbu) = lot.as_ref().and_then(|l| l.sc.as_ref()) else { continue };
            if !(hbu.psf > 0.0) { continue; }
            let use_ = super::land::class_of(hbu.use_);
            let mut floors = hbu.floors;
            let cap = match use_ { "retail" => Some(crate::land::value::RETAIL_FLOORS_MAX), "industrial" => Some(crate::land::value::INDUSTRIAL_FLOORS_MAX), _ => None };
            if let Some(c) = cap { if floors > c { floors = c; } }
            let product = hbu.product.map(|i| crate::land::products::PRODUCTS[i].key);
            let Some(uw) = super::devplan::underwrite_development(s, p, bbl, use_, floors, hbu.coverage, None, 0.0, product, 0.5, None) else { continue };
            if !uw.financeable { continue; }
            let eq = uw.plan.equity * super::room::sponsor_share_of(s, r);
            starts.push(Start { bbl: bbl.clone(), rec: rec.clone(), use_, plan: uw.plan, redev: false, reuse: false, rank: (b - max(w, sv)) / max(1.0, eq), alt: w, net: sv, ask: top });
            continue;
        }
        let Some(best) = pv.first() else { continue };
        if !matches!(best.plan, "redevelop" | "convert" | "reposition") { continue; }
        // (nor may the owner of a building alone clear it: the land's owner has the lot)
        let landmarked = super::appraise::land_lease_of(s, bbl).is_some() || s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) || s.landmarkCalendar.as_ref().is_some_and(|l| l.get(bbl).is_some());
        if best.plan != "reposition" && (!clears || landmarked) { continue; }
        let k = pv.get(1).map_or(0.0, |x| x.value);
        // (today's appraisal: the books' own can be a year old, and a site it cannot build on was put up for sale at that)
        let mark = super::mark::mark_value(s, &lp, r, rec, true);
        let sv = net(s, mark);
        if best.value < max(k, sv) { continue; }
        if best.plan == "reposition" {
            let Some(w) = best.inputs.works else { continue };
            let (q, spend, months) = (w.cond_idx, round(w.cost), w.months);
            reposq.push(Repos { bbl: bbl.clone(), rec: rec.clone(), q, spend, months, rank: (best.value - max(k, sv)) / max(1.0, spend) });
            continue;
        }
        if best.plan == "convert" {
            let Some(plan) = super::devplan::plan_reuse_at(s, p, bbl, mark, "multifamily", None) else { continue };
            let eq = plan.equity * super::room::sponsor_share_of(s, r);
            starts.push(Start { bbl: bbl.clone(), rec: rec.clone(), use_: "multifamily", plan, redev: true, reuse: true, rank: (best.value - max(k, sv)) / max(1.0, eq), alt: k, net: sv, ask: mark });
            continue;
        }
        let Some((u, plan, _)) = super::groundbreak::owner_redevelopment(s, p, ri, bbl, rec) else { continue };
        let eq = plan.equity * super::room::sponsor_share_of(s, &s.rivals[ri]);
        starts.push(Start { bbl: bbl.clone(), rec: rec.clone(), use_: u, plan, redev: true, reuse: false, rank: (best.value - max(k, sv)) / max(1.0, eq), alt: k, net: sv, ask: mark });
    }
    let back = |s: &mut GameState, bbl: &str, was: &[(String, Option<f64>)]| {
        let prev = was.iter().find(|(b, _)| b == bbl).and_then(|(_, v)| *v);
        let lr = s.rivals[ri].lastReviewM.get_or_insert_with(JsMap::new);
        match prev { None => { lr.remove(bbl); } Some(v) => lr.set(bbl, JsNum(v)) }
    };
    super::firmops::js_sort_by(&mut reposq, |a, b| { let d = b.rank - a.rank; if d != 0.0 && !d.is_nan() { d } else if a.bbl < b.bbl { -1.0 } else { 1.0 } });
    // what the firm can put to work, kept from one deed to the next until its money or its books move (a deed passed over
    // only gets its review's date back)
    let mut means = super::position::Means::default();
    // (breaking ground moves the standing stock, which the land market reads)
    let town = |s: &GameState, broke: bool| if broke { Town::new(s, p) } else { Town::with_market(s, p, Some(mk.clone())) };
    for x in &reposq {
        if means.short_of(s, || town(s, false), &s.rivals[ri], x.spend) { back(s, &x.bbl, &was); continue; }
        let draw = super::cityjobs::line_draw_for(s, ri, x.spend);
        if s.rivals[ri].cash.0 + draw < x.spend { back(s, &x.bbl, &was); continue; }
        means.money_moved();
        super::rivaldebt::draw_line(s, ri, draw);
        let cost = round(x.spend);
        let r = &mut s.rivals[ri];
        r.cash = JsNum(r.cash.0 - cost);
        r.capexYr = Some(JsNum(r.capexYr.map_or(0.0, |v| v.0) + cost));
        super::firmops::tag_rival_deed(month, r, "capex", cost, Some(&x.bbl));
        // (what a rebuilding costs is part of what the building cost, as a renovation of yours is)
        if month > 0.0 { super::seller::add_cost(r, &x.bbl, cost, true); }
        r.works.get_or_insert_with(JsMap::new).set(&x.bbl, RivalWorksEntry { q: JsNum(x.q), doneM: JsNum(month + max(1.0, x.months)), cost: JsNum(cost) });
        let id = r.id.clone();
        super::firmops::log_firm(s, &id, FirmMove::Build, format!("Repositioning {}: {} of work, done {}", x.rec.address, super::demand::money(cost), super::econ::month_label(month + max(1.0, x.months))), Some(&x.bbl), Some(cost));
    }
    if starts.is_empty() { return; }
    super::firmops::js_sort_by(&mut starts, |a, b| { let d = b.rank - a.rank; if d != 0.0 && !d.is_nan() { d } else if a.bbl < b.bbl { -1.0 } else { 1.0 } });
    let mut broke = false;
    for x in starts {
        note_pencil(s, ri, &x.bbl);
        if super::room::dev_room(s, &s.rivals[ri], month, None) <= 0.0 { back(s, &x.bbl, &was); continue; }
        let plan = &x.plan;
        let (cheque, fee) = (super::claimjob::cheque_of(s, plan), super::claimjob::points_of(s, plan));
        if plan.commitment > 0.0 && !super::rivaldebt::desk_with_room(s, &s.rivals[ri].id, plan.commitment, false) { back(s, &x.bbl, &was); continue; }
        let pitch = super::claimjob::deal_pitch(plan);
        let deal = super::investors::deal_partners(s, ri, cheque, pitch);
        let share = deal.g;
        // the mortgage on what stands there is paid off when the construction loan closes (cityjobs.rs `retire_lot_loan`)
        let payoff = if plan.commitment > 0.0 { let (owed, early) = super::cityjobs::lot_owed(s, ri, &x.bbl); owed + early } else { 0.0 };
        if cheque * share > super::fundlimits::firm_job_room(s, &s.rivals[ri]) || means.short_of(s, || town(s, broke), &s.rivals[ri], cheque * share + payoff + super::firmbills::hire_yr(s, &s.rivals[ri])) {
            if sells && x.net > x.alt && x.ask > 0.0 && !listed.contains(&x.bbl) {
                let r = &s.rivals[ri];
                let lp = super::value::LandPx::new(&s.econ, Some(&mk));
                let keep = max(0.0, x.alt);
                let reserve = round((keep + super::seller::gains_tax_on(s, &lp, r, &x.bbl, Some(&x.rec), keep) + super::firmplans::street_sale_cost(keep, s)) / 1000.0) * 1000.0;
                let ask = round(max(x.ask, reserve) / 1000.0) * 1000.0;
                let mut n = JsMap::new();
                n.set("ask", JsNum(ask)); n.set("reserve", JsNum(reserve)); n.set("keep", JsNum(round(keep))); n.set("need", JsNum(round(cheque * share + payoff))); n.set("top", JsNum(round(x.ask)));
                let t = format!("{} lists {}: it cannot pay for the building it planned there, and a buyer would pay more than the {} the site is worth to it as it stands", r.name, x.rec.address, super::demand::money(keep));
                list_site(s, ri, &x.bbl, ask, reserve, n, t);
                listed.push(x.bbl.clone());
                means = Default::default();
                continue;
            }
            back(s, &x.bbl, &was); continue;
        }
        let need = round((plan.equity * 0.40 + fee) * share + payoff);
        let draw = super::cityjobs::line_draw_for(s, ri, need);
        if s.rivals[ri].cash.0 + draw < need {
            if deal.short {
                let n0 = round((plan.equity * 0.40 + fee) * deal.g0 + payoff);
                if s.rivals[ri].cash.0 + super::cityjobs::line_draw_for(s, ri, n0) >= n0 { pool_held(s); }
            }
            back(s, &x.bbl, &was); continue;
        }
        // (a building on a site the firm already has waits for the city as one on a site it signs for; a conversion keeps its shell)
        if super::room::played(s) && !x.reuse && s.rivals[ri].approved.as_ref().is_none_or(|a| a.get(&x.bbl).is_none()) {
            let lead = super::devmonth::dominant_of(&super::groundbreak::dev_mix(x.use_));
            let price = JsNum(round(plan.land_basis));
            let pl = GameStateCityPlansItem {
                bbl: x.bbl.clone(), r#use: x.use_.into(), floors: JsNum(plan.floors), plate: JsNum(plan.coverage), spec: JsNum(0.5), ltc: JsNum(plan.ltc),
                decidedM: JsNum(month), breakM: JsNum(month + T::get(T::PLAN_LEAD_M, lead).unwrap()), lead: TenantUse::from_js(lead), sf: Some(JsNum(round(plan.sf))), builderId: None,
                firmId: Some(s.rivals[ri].id.clone()), assemble: None, redev: if x.redev { Some(true) } else { None },
                contract: Some(GameStateCityPlansItemContract { price, deposit: price, holder: None, limit: price, lots: None }),
            };
            // (the test of a site it signs for, and of the day it breaks ground: worth building on with the city's answer still to come)
            if !super::breakplans::site_read(s, p, &mk, &pl, ri, None, Some(price.0)).is_some_and(|r| r.builds()) { continue; }
            s.cityPlans.get_or_insert_with(Vec::new).push(pl);
            means = Default::default();
            continue;
        }
        (means, broke) = (Default::default(), true);
        if let Some(a) = s.rivals[ri].approved.as_mut() { a.remove(&x.bbl); }
        super::rivaldebt::draw_line(s, ri, draw);
        super::groundbreak::break_ground(s, p, ri, &x.bbl, &x.rec, x.use_, &x.plan, x.redev, x.reuse, Some(deal));
    }
    let _ = min;
}

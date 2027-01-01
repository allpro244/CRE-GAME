//! THE FRAME NOBODY OWNS (rivals.ts `frameBid`, `orphanToTape`, `rescueOrphan`; RUST_PORT_PLAN.md phase 3 item 5).
//! A sponsor that dies mid-job leaves a part-built building; the receiver lists it at what the room's builders
//! would pay for it (each builder's number is the finished building at its own margin less the cost to finish),
//! and relists it, cheaper, every two years it does not sell.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsNum;

const LISTING_TERM_M: f64 = 6.0;

fn use_ix(u: &str) -> usize { super::appr::BUILT_CLASSES.iter().position(|c| *c == u).unwrap_or(crate::land::MIXED) }

/// The finished building as the street values it, as if vacant, at the job's use, floors and plate (the pro forma
/// every scheme runs): (value, the exit yield, the tax load, the income forgone while it lets, its upkeep).
fn frame_finished(s: &GameState, j: &GameStateCityJobsItem, rec: &ParcelRecord, mk: &crate::land::market::Market) -> Option<(f64, f64, f64, f64, super::firmplans::Upkeep)> {
    let kr = super::land::rec_of(rec, &s.econ)?;
    let floors = max(1.0, if j.floors.0 != 0.0 && !j.floors.0.is_nan() { j.floors.0 } else { 1.0 });
    let coverage = min(1.0, j.sf.0 / max(1.0, rec.lotArea.0 * floors));
    let sc = crate::land::Scheme { use_: use_ix(&j.r#use), floors, coverage, envelope_far: crate::land::value::far_limit(&kr), product: None, cost_mult: 1.0, lead_m: 0.0 };
    let ext = crate::land::Ext { spec: Some(j.spec.map_or(0.5, |v| v.0)), ..Default::default() };
    // a mixed job is the street's mixed stack (proforma.ts devMix("mixed"): MIXED_STACK, in its key order)
    let desk = if sc.use_ == crate::land::MIXED {
        let mut mix = crate::land::value::Mix::empty();
        mix.set(crate::land::market::RETAIL, 0.15); mix.set(crate::land::market::OFFICE, 0.45); mix.set(crate::land::market::MULTIFAMILY, 0.40);
        crate::land::Desk { mix: Some(mix), ..Default::default() }
    } else { crate::land::Desk::default() };
    let pf = crate::land::pro_forma_ext(&kr, &crate::land::Ctx::new(mk), &sc, &desk, &ext)?;
    if !(pf.exit_yield_pct > 0.0) { return None; }
    let (lease_share, load, loc_g, _) = super::land::scheme_upkeep(&s.econ, &super::land::as_built(rec, &pf.built), pf.stab_noi, s.month.0);
    Some((pf.stab_noi / (pf.exit_yield_pct / 100.0), pf.exit_yield_pct / 100.0, (pf.exit_yield_pct - pf.exit_cap) / 100.0, pf.lease_up_forgone,
        super::firmplans::Upkeep { lease_share, load, loc_g }))
}

/// rivals.ts frameBid: what a builder would pay for somebody else's half-built frame; 0 when finishing it does not pay.
pub fn frame_bid(s: &GameState, r: &Rival, j: &GameStateCityJobsItem, rec: &ParcelRecord, mk: &crate::land::market::Market) -> f64 {
    if !super::streetread::box_builds(s, r, &j.r#use) { return 0.0; }
    let Some((value, exit_yield, tax, forgone, up)) = frame_finished(s, j, rec, mk) else { return 0.0 };
    let to_finish = to_finish(j);
    let left = max(0.0, j.deliverM.0 - s.month.0);
    let m = super::mind::mind_of(s, r);
    let margin = super::firmplans::margin_at(s, r, &m, super::firmplans::asset_rate(s, r, &m), &j.r#use, left / 12.0, exit_yield, tax, &up);
    max(0.0, value / (1.0 + margin) - to_finish - forgone)
}

/// The work left, at what it costs as it stands (job_cost_now): a contingency nothing has called on is not work.
pub fn to_finish(j: &GameStateCityJobsItem) -> f64 { max(0.0, super::cityjobs::job_cost_now(j) - j.spent.map_or(0.0, |v| v.0)) }
/// The equity a restart needs, ahead of the construction loan that pays for the rest (the job's `equityLeft` on the day).
pub fn restart_equity(j: &GameStateCityJobsItem) -> f64 { round(to_finish(j) * 0.45) }
/// What the firm still owes on the lot, early charge and all: paid off as the restart's construction loan closes, as at any
/// start (cityjobs.rs `retire_lot_loan`).
fn lot_payoff(s: &GameState, i: usize, bbl: &str) -> f64 { let (owed, early) = super::cityjobs::lot_owed(s, i, bbl); owed + early }
/// The firm has the money to take the stalled job on: the price and the restart's equity, out of what it can deploy
/// (the test its own starts and purchases take, position.rs). A firm running off its book starts nothing.
fn can_restart(s: &GameState, p: &crate::state::JsMap<ParcelRecord>, i: usize, j: &GameStateCityJobsItem, price: f64) -> bool {
    let r = &s.rivals[i];
    if r.runOffM.is_some() { return false; }
    let need = price + restart_equity(j) + lot_payoff(s, i, &j.bbl);
    let town = super::maturities::Town::new(s, p);
    super::position::deployable(s, &town, r) >= need
}

/// Work is under way on the lot (a city job not stalled).
pub fn under_way(s: &GameState, bbl: &str) -> bool {
    s.cityJobs.iter().flatten().any(|j| j.bbl == bbl && j.orphaned != Some(true) && j.groundLease != Some(true))
}
fn firm_job(s: &GameState, bbl: &str) -> Option<usize> {
    s.cityJobs.iter().flatten().position(|j| j.bbl == bbl && j.groundLease != Some(true) && j.firmId.as_deref().is_some_and(|f| !f.is_empty()))
}
/// The firm still answering for a stalled job on the lot.
pub fn stalled_sponsor(s: &GameState, bbl: &str) -> Option<String> {
    let j = &s.cityJobs.as_ref()?[firm_job(s, bbl)?];
    if j.orphaned == Some(true) { j.firmId.clone() } else { None }
}
/// The construction loan a firm's sale of the lot has to pay: secured on the land, so the deed cannot pass clear of it.
pub fn frame_lien(s: &GameState, firm: &str, bbl: &str) -> f64 {
    firm_job(s, bbl).map(|k| &s.cityJobs.as_ref().unwrap()[k]).filter(|j| j.firmId.as_deref() == Some(firm)).map_or(0.0, |j| max(0.0, j.debt.map_or(0.0, |v| v.0)))
}
/// The lot has left the job's sponsor. Its construction lender keeps what the closing paid it and charges off the
/// rest, the sponsor is out, and the frame goes with the land: whoever holds the deed may finish it or clear it.
pub fn release_frame(s: &mut GameState, bbl: &str, paid: f64) {
    let Some(k) = firm_job(s, bbl) else { return };
    if s.cityJobs.as_ref().unwrap()[k].orphaned != Some(true) { super::firmops::orphan_city_job(s, k); }
    let (firm, debt, lender, share) = {
        let j = &mut s.cityJobs.as_mut().unwrap()[k];
        (j.firmId.take().unwrap(), max(0.0, j.debt.replace(JsNum(0.0)).map_or(0.0, |v| v.0)), j.lender.clone(), j.share)
    };
    let ri = s.rivals.iter().position(|r| r.id == firm);
    let loss = round(max(0.0, debt - max(0.0, paid)));
    if loss > 0.0 {
        let desk = lender.filter(|l| !l.is_empty()).unwrap_or_else(|| super::tables::CONSTRUCTION_LENDER.to_string());
        let borrower = ri.map_or_else(|| "a failed developer".to_string(), |i| s.rivals[i].name.clone());
        super::rivaldebt::charge_lender_loss(s, &desk, super::rivaldebt::kept(loss, share), Some(super::rivaldebt::Who { borrower, id: Some(firm), bbl: Some(bbl.to_string()),
            cls: LossClass::Construction, how: Some("stalled project sold".into()), why: None }));
        if let Some(i) = ri {
            let rec = s.rivals[i].creditRec.take();
            s.rivals[i].creditRec = super::rivaldebt::note_resolved(s, rec, &mut None, debt, loss, false);
        }
    }
    if let Some(i) = ri { super::rivaldebt::sync_debt(s, i); }
}

/// What the town's builders would pay for the stalled job, best first (its own sponsor and firms in arrears aside).
fn room_bids(s: &GameState, j: &GameStateCityJobsItem, rec: &ParcelRecord, mk: &crate::land::market::Market) -> Vec<f64> {
    let mut bids: Vec<f64> = s.rivals.iter()
        .filter(|r| r.failedM.is_none() && j.firmId.as_deref() != Some(r.id.as_str()) && !r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan())
            && super::mind::mind_of(s, r).build != BuildMode::None)
        .map(|r| frame_bid(s, r, j, rec, mk)).filter(|b| *b > 0.0).collect();
    bids.sort_by(|a, b| b.partial_cmp(a).unwrap());
    bids
}
/// What the site of a job sells for with the work on it: what the town's builders would pay (`with_frame`'s own reading, for a
/// job still running too), or the bare lot where that is more.
pub fn site_sells_for(s: &GameState, j: &GameStateCityJobsItem, rec: &ParcelRecord, mk: Option<&crate::land::market::Market>, lot: f64) -> f64 {
    let bids = mk.map_or(Vec::new(), |mk| room_bids(s, j, rec, mk));
    max(lot, round(bids.get(1).or(bids.first()).copied().unwrap_or(0.0)))
}
pub(super) fn stalled_on<'a>(s: &'a GameState, bbl: &str) -> Option<&'a GameStateCityJobsItem> {
    s.cityJobs.iter().flatten().find(|j| j.bbl == bbl && j.orphaned == Some(true))
}
/// The stalled job is worth more to some builder than its bare site is.
pub fn frame_pays(s: &GameState, rec: &ParcelRecord) -> bool {
    let (Some(mk), Some(j)) = (super::land::market_of(&s.econ), stalled_on(s, &rec.bbl)) else { return false };
    room_bids(s, j, rec, &mk).first().is_some_and(|b| *b > super::value::LandPx::new(&s.econ, Some(&mk)).value(rec))
}
/// What a lot with nobody's half-built building on it is worth: what the town's builders would pay for the job (the second of
/// them, whom the best has to beat; the best where only one would bid), or the bare lot where that is more. It is what a
/// receiver asks for one. It was appraised as the lot alone: $391K for one 94% complete and asking $1.12M.
pub fn with_frame(s: &GameState, lp: &super::value::LandPx, rec: &ParcelRecord, lot: f64) -> f64 {
    if rec.class != AssetClass::Land { return lot; }
    let (Some(mk), Some(j)) = (lp.market(), stalled_on(s, &rec.bbl)) else { return lot };
    let bids = room_bids(s, j, rec, mk);
    max(lot, round(bids.get(1).or(bids.first()).copied().unwrap_or(0.0) / 1000.0) * 1000.0)
}
pub fn half_built_of(j: &GameStateCityJobsItem) -> ListingHalfBuilt {
    let mut hb = serde_json::json!({ "use": j.r#use, "sf": j.sf.0, "floors": j.floors.0,
        "progress": min(0.95, j.spent.map_or(0.0, |v| v.0) / max(1.0, super::cityjobs::job_cost_now(j))), "costToComplete": to_finish(j) });
    if let Some(g) = j.gcBid { hb["gcBid"] = serde_json::json!(g.0); }
    serde_json::from_value(hb).expect("a frame on the tape")
}
/// A site listed with a stalled job on it says so, whoever listed it; a receiver's asks what the frame would fetch.
pub fn tag_frames(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>) {
    if !s.cityJobs.iter().flatten().any(|j| j.orphaned == Some(true)) { return; }
    let Some(mk) = super::land::market_of(&s.econ) else { return };
    for i in 0..s.listings.len() {
        if s.listings[i].halfBuilt.is_some() { continue; }
        let Some(j) = stalled_on(s, &s.listings[i].bbl).cloned() else { continue };
        s.listings[i].halfBuilt = Some(half_built_of(&j));
        if s.listings[i].receiverFor.is_none() { continue; }
        let mut snap = super::lots::TownSnap::new(s, p);
        let Some(rec) = super::lots::resolve_rec(p, s, &mut snap, &j.bbl) else { continue };
        let bids = room_bids(s, &j, &rec, &mk);
        let worth = round(bids.get(1).or(bids.first()).copied().unwrap_or(0.0) / 1000.0) * 1000.0;
        if worth > s.listings[i].ask.0 { s.listings[i].ask = JsNum(worth); }
    }
}

/// The listing of a stalled job's site and frame: asked at what the town's builders would pay (`bids`, best first: the second of them,
/// whom the best has to beat), never under the bare lot (`dirt`), which is the least its seller takes.
fn frame_listing(s: &GameState, j: &GameStateCityJobsItem, bids: &[f64], dirt: f64) -> Listing {
    let (hb, month) = (half_built_of(j), s.month.0);
    let ask = round(max(dirt, bids.get(1).or(bids.first()).copied().unwrap_or(0.0)) / 1000.0) * 1000.0;
    serde_json::from_value(serde_json::json!({
        "bbl": j.bbl, "ask": ask, "listedM": month, "expiresM": month + LISTING_TERM_M, "distress": true,
        "reserve": min(ask, round(dirt / 1000.0) * 1000.0), "halfBuilt": hb,
    })).expect("orphanToTape: the receiver's listing")
}
fn receiver_sale(address: &str, li: &Listing) -> String {
    format!("Receiver sale · {address} · {}% complete, {} for the site and frame.", crate::fmt::to_fixed(li.halfBuilt.as_ref().map_or(0.0, |h| h.progress.0) * 100.0, 0), super::demand::money(li.ask.0))
}
/// WHOEVER TOOK A STOPPED JOB SELLS IT FROM THAT MONTH (winddown.rs receiver_takes_job): the listing any stalled job gets, in its name.
/// Left to the month's round (`orphan_to_tape`), which names nobody, the site was a private owner's, who was paid for it.
pub(super) fn stalled_for_sale(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, rec: &ParcelRecord, holder: &str) -> Listing {
    let month = s.month;
    for j in s.cityJobs.iter_mut().flatten().filter(|j| j.bbl == bbl && j.orphaned == Some(true)) { j.listedM = Some(month); }
    let mk = super::land::market_of(&s.econ);
    let j = stalled_on(s, bbl).expect("the job that stopped");
    let bids = mk.as_ref().map_or(Vec::new(), |mk| room_bids(s, j, rec, mk));
    let dirt = super::value::LandPx::new(&s.econ, mk.as_ref()).value(rec);
    let mut li = frame_listing(s, j, &bids, dirt);
    // (a lot worth less than $500 is not asked at nothing)
    if !(li.ask.0 > 0.0) { li.ask = JsNum(super::streetloans::reo_ask(dirt)); }
    (li.receiverFor, li.reason) = (Some(holder.into()), Some(ListingReason::Receiver));
    let text = receiver_sale(&rec.address, &li);
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("event").unwrap(), text, bbl: None, why: None, lease: None });
    li
}

/// rivals.ts orphanToTape: each orphaned frame not listed in the last two years goes on the tape at the room's
/// second-best number (the best where only one would bid), never under the dirt.
pub fn orphan_to_tape(s: &mut GameState) {
    let Some(mk) = super::land::market_of(&s.econ) else { return };
    super::lots::with_parcels(|p| {
        let n = s.cityJobs.as_ref().map_or(0, |v| v.len());
        for ji in 0..n {
            let j = s.cityJobs.as_ref().unwrap()[ji].clone();
            if j.orphaned != Some(true) { continue; }
            if j.listedM.is_some_and(|m| s.month.0 - m.0 < 24.0) { continue; }
            let mut snap = super::lots::TownSnap::new(s, p);
            let Some(rec) = super::lots::resolve_rec(p, s, &mut snap, &j.bbl) else { continue };
            if s.holdings.get(&j.bbl).is_some() || s.listings.iter().any(|l| l.bbl == j.bbl) { continue; }
            // (a closed firm's land is its receiver's to sell, frame and all: deadfirm.rs dead_firm_month, tag_frames. Listed here it
            // had no receiver to renew it: after six months it stood a month with nobody selling it)
            if s.rivals.iter().any(|r| r.failedM.is_some() && r.bbls.iter().any(|b| *b == j.bbl)) { continue; }
            let bids = room_bids(s, &j, &rec, &mk);
            let dirt = super::value::LandPx::new(&s.econ, Some(&mk)).value(&rec);
            // bought with its land by a firm that owes nothing on it: the owner's to finish or clear (rescue_one), and
            // to sell where some builder would pay more than the bare site for a job it has not the money to finish
            let owner = new_owner(s, &j);
            if let Some(o) = owner {
                if !bids.first().is_some_and(|b| *b > dirt) || can_restart(s, p, o, &j, 0.0) { continue; }
            }
            let mut li = frame_listing(s, &j, &bids, dirt);
            let ask = li.ask.0;
            if !(ask > 0.0) { continue; }
            let relist = j.listedM.is_some();
            let month = s.month.0;
            s.cityJobs.as_mut().unwrap()[ji].listedM = Some(JsNum(month));
            let receiver = receiver_sale(&rec.address, &li);
            if let Some(o) = owner {
                li.distress = None;
                li.sellerId = Some(s.rivals[o].id.clone());
                li.reason = ListingReason::from_js("voluntary");
                super::firmops::on_seller_clock(s, &mut li);
            }
            s.listings.push(li);
            let money = super::demand::money;
            let text = if let Some(o) = owner { format!("{} is selling the stalled project at {} · {}. It cannot fund the {} left to build.", s.rivals[o].name, rec.address, money(ask), money(to_finish(&j))) }
                else if relist { format!("Stalled project relisted · {} · {}. No buyer last time.", rec.address, money(ask)) }
                else { receiver };
            s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("event").unwrap(), text, bbl: None, why: None, lease: None });
        }
    });
}

/// The live firm that bought the land under a stalled job from its sponsor.
fn new_owner(s: &GameState, j: &GameStateCityJobsItem) -> Option<usize> {
    if j.orphaned != Some(true) || j.firmId.as_deref().is_some_and(|f| !f.is_empty()) { return None; }
    s.rivals.iter().position(|r| r.failedM.is_none() && r.bbls.iter().any(|b| *b == j.bbl))
}
/// The live sponsor of a stalled job that still holds its land: once it has the money it may restart, like any builder.
fn sponsor_owner(s: &GameState, j: &GameStateCityJobsItem) -> Option<usize> {
    if j.orphaned != Some(true) { return None; }
    let id = j.firmId.as_deref().filter(|f| !f.is_empty())?;
    s.rivals.iter().position(|r| r.id == id && r.failedM.is_none() && r.bbls.iter().any(|b| *b == j.bbl))
}
/// A frame its owner would not finish at any price is cleared, at the wrecker's price for what stands, once it can pay
/// (its sponsor's too, where no construction lender has a claim on it).
fn clear_frame(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, mk: &crate::land::market::Market, ji: usize) {
    let j = s.cityJobs.as_ref().unwrap()[ji].clone();
    let clear_of_debt = !(j.debt.map_or(0.0, |v| v.0) > 0.0);
    let Some(i) = new_owner(s, &j).or_else(|| sponsor_owner(s, &j).filter(|_| clear_of_debt)) else { return };
    let rec = { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, &j.bbl) };
    let Some(rec) = rec else { return };
    if frame_bid(s, &s.rivals[i], &j, &rec, mk) > 0.0 || frame_pays(s, &rec) { return; }
    let wreck = super::value::wreck_cost(j.sf.0 * half_built_of(&j).progress.0, s.econ.costIdx.0);
    if s.rivals[i].cash.0 < wreck { return; }
    let month = s.month.0;
    let r = &mut s.rivals[i];
    r.cash = JsNum(r.cash.0 - wreck);
    super::firmops::tag_rival_deed(month, r, "dev", wreck, Some(&j.bbl));
    let name = r.name.clone();
    super::devmonth::cancel_supply_project(s, &j.bbl);
    s.cityJobs.as_mut().unwrap().remove(ji);
    for l in s.listings.iter_mut() { if l.bbl == j.bbl { l.halfBuilt = None; } }
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("info").unwrap(),
        text: format!("{name} is clearing the stalled frame at {}: finishing it would not pay.", rec.address), bbl: None, why: None, lease: None });
}

/// rivals.ts rescueOrphan: every frame stalled six months on the receiver's list is offered to the town's builders; one
/// whose land has been bought is its new owner's to restart or clear at once.
pub fn rescue_orphan(s: &mut GameState) {
    let month = s.month.0;
    let stalled = |s: &GameState| -> Vec<usize> { s.cityJobs.iter().flatten().enumerate()
        .filter(|(_, j)| j.orphaned == Some(true) && (j.listedM.is_some_and(|m| month - m.0 >= 6.0) || new_owner(s, j).is_some())).map(|(i, _)| i).collect() };
    let Some(mk) = super::land::market_of(&s.econ) else { return };
    let mut memo = super::firmend::StreetMemo::new();
    super::lots::with_parcels(|p| {
        // last first: a cleared frame leaves the list
        for ji in stalled(s).into_iter().rev() { clear_frame(s, p, &mk, ji); }
        for ji in stalled(s) { rescue_one(s, p, &mk, ji, &mut memo); }
    });
}

/// rivals.ts rescueOne: who takes the frame is who values it most (frameBid) among the builders with the money to
/// close and carry the restart, its own sponsor included while it still holds the land; at the ask when one meets it,
/// at the best bid once it has sat a year.
fn rescue_one(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, mk: &crate::land::market::Market, ji: usize, memo: &mut super::firmend::StreetMemo) {
    let j = s.cityJobs.as_ref().unwrap()[ji].clone();
    if s.holdings.get(&j.bbl).is_some() || j.orphaned != Some(true) { return; }
    let ask = s.listings.iter().find(|l| l.bbl == j.bbl).map_or(0.0, |l| l.ask.0);
    let to_finish = to_finish(&j);
    let rec_j = { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, &j.bbl) };
    let Some(rec_j) = rec_j else { return };
    let month = s.month.0;
    let long_unsold = month - j.listedM.map_or(month, |v| v.0) >= 12.0;
    let (mut taker, mut top): (Option<usize>, f64) = (None, 0.0);
    let owner = new_owner(s, &j);
    let sponsor = sponsor_owner(s, &j);
    for (i, r) in s.rivals.iter().enumerate() {
        if r.failedM.is_some() { continue; }
        let own = owner == Some(i) || sponsor == Some(i);
        if (!own && j.firmId.as_deref() == Some(r.id.as_str())) || super::mind::mind_of(s, r).build == BuildMode::None { continue; }
        // land under new ownership is that owner's: nobody takes the job off it without buying the site on the tape
        if owner.is_some_and(|o| o != i) { continue; }
        if !own && super::room::deal_room(s, r, Some(&j.bbl), None) <= 0.0 { continue; }
        let bid = frame_bid(s, r, &j, &rec_j, mk);
        if !(bid > top) || !can_restart(s, p, i, &j, if own { 0.0 } else { bid }) { continue; }
        taker = Some(i); top = bid;
    }
    let Some(t) = taker else { return };
    let owns = s.rivals[t].bbls.iter().any(|b| *b == j.bbl);
    if !owns && ask > 0.0 && top < ask && !long_unsold { return; }
    let price = if owns { 0.0 } else { round((if ask > 0.0 && top >= ask { ask } else { top }) / 1000.0) * 1000.0 };
    if !owns && !(price > 0.0) { return; }
    // the price and the equity are on the table before the lender funds the rest: its partners' money, then its line
    let due = price + restart_equity(&j) + lot_payoff(s, t, &j.bbl);
    { let town = super::maturities::Town::new(s, p); super::paper::fund_cheque(s, &town, t, due); }
    if s.rivals[t].cash.0 < due { return; }
    if !owns {
        // sellerKey: a firm, the player; whoever else has it is settled with (ownerSells): a lender or a receiver that is selling it, or
        // a private owner. A lender's was passed over, and its sale here paid nobody
        let held = crate::state::firm_of(&s.rivals, &j.bbl).is_some();
        if !held && s.holdings.get(&j.bbl).is_none() {
            super::transfer::owner_sells(s, p, &j.bbl, price);
        }
        let r = &mut s.rivals[t];
        r.cash = JsNum(r.cash.0 - price);
        super::firmops::tag_rival_deed(month, r, "bought", price, Some(&j.bbl));
        super::cityjobs::note_deployed(r, price);
        super::seller::add_cost(r, &j.bbl, price, month > 0.0);
        let town = super::maturities::Town::new(s, p);
        super::transfer::transfer_deed(s, &town, &j.bbl, t, price, true, Some(&rec_j), memo);
    }
    let back = super::rivaldebt::job_owed(&j) + super::cityjobs::lot_loan_at(s, t, &j.bbl, j.lender.as_deref().unwrap_or(""));
    super::cityjobs::retire_lot_loan(s, t, &j.bbl, 0.0, "", false);
    let was = j.firmId.as_deref().and_then(|id| s.rivals.iter().position(|x| x.id == id));
    let taker_id = s.rivals[t].id.clone();
    {
        let jm = &mut s.cityJobs.as_mut().unwrap()[ji];
        jm.orphaned = Some(false);
        jm.firmId = Some(taker_id);
    }
    if let Some(w) = was { if s.rivals[w].failedM.is_none() { super::rivaldebt::sync_debt(s, w); } }
    super::rivaldebt::sync_debt(s, t);
    // (the loan is the lender's to sign again, on the record of the firm that takes it on)
    let rel = -super::bidder::record_spread(s, s.rivals[t].creditRec.as_ref());
    let (spread, open_spread) = super::devdesk::construction_spreads(&s.econ, j.lender.as_deref().unwrap_or(""), rel);
    let rate = super::devdesk::building_rate(&s.econ, spread);
    {
        let jm = &mut s.cityJobs.as_mut().unwrap()[ji];
        jm.equityLeft = Some(JsNum(restart_equity(&j)));
        jm.cost = Some(JsNum(j.spent.map_or(0.0, |v| v.0) + to_finish + max(0.0, j.contingency.map_or(0.0, |v| v.0))));
        jm.ratePct = Some(JsNum(rate));
        let idle = j.idleM.map_or(0.0, |v| v.0);
        let (behind, left) = super::cityjobs::resume_months(max(1.0, j.deliverM.0 - j.startM.0 - idle), half_built_of(&j).progress.0);
        jm.idleM = Some(JsNum(max(0.0, month - j.startM.0 - behind)));
        jm.deliverM = JsNum(month + left);
    }
    super::devdesk::sign_job(s, ji, spread, open_spread, back);
    s.listings.retain(|l| l.bbl != j.bbl);
    let addr = { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, &j.bbl).map_or_else(|| j.bbl.clone(), |r| r.address) };
    let name = s.rivals[t].name.clone();
    let text = if owns { format!("{name} restarted the stalled project it holds at {addr}. Construction resumes.") }
        else { format!("{name} bought the stalled project at {addr} for {}. Construction resumes.", super::demand::money(price)) };
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("event").unwrap(), text, bbl: None, why: None, lease: None });
}

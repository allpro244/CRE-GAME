//! A BUILDER CLOSES ON ITS SITE WITHIN THE WINDOW ANY BUYER HAS. A site signed for a scheme used to stay under contract
//! until the ground broke, 19 months of approvals away, and nobody else could buy it all that time (102 sites signed in
//! a town's first five years, held a median of 19 months). A contract runs CLOSE_WINDOW_M, yours or a firm's: by then the
//! firm buys the site or walks, and its deposit stays with the owner. The approvals run on with the land in its name, at
//! its cost, and the ground breaks on the same day as before (breakplans.rs).
use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::firmreview::{self as fr, Folded};
use super::tables as T;
use super::{breakplans as bp, cityjobs, firmops, firmplans, investors, rivaldebt, transfer};

/// The month a plan's land contract has run out: closed on or walked from by the end of it.
pub fn closes_m(pl: &GameStateCityPlansItem) -> f64 { pl.decidedM.0 + T::CLOSE_WINDOW_M }
/// Whether the plan's own firm holds the site by this contract: paid in full (`deeded`), and not bought some other way
/// (at its lender's sale, say), which leaves the deposit to come home and the scheme to start over.
pub fn has_deed(s: &GameState, pl: &GameStateCityPlansItem) -> bool {
    pl.contract.as_ref().is_some_and(|c| c.holder.is_none() && c.deposit.0 == c.price.0) && crate::state::firm_of(&s.rivals, &pl.bbl).is_some_and(|i| pl.firmId.as_deref() == Some(s.rivals[i].id.as_str()))
}
/// The site in the firm's name: its price paid in full, nobody left to pay, the neighbours part of the lot.
fn deeded(pl: &GameStateCityPlansItem, price: f64) -> GameStateCityPlansItem {
    let limit = pl.contract.as_ref().map_or(price, |c| c.limit.0);
    GameStateCityPlansItem { assemble: None, contract: Some(GameStateCityPlansItemContract { price: JsNum(price), deposit: JsNum(price), holder: None, limit: JsNum(limit), lots: None }), ..pl.clone() }
}
/// Every deposit on the site handed back: its owner no longer has it to sell, or the firm was outbid.
pub fn refund(s: &mut GameState, firm: usize, pl: &GameStateCityPlansItem) {
    let Some(c) = pl.contract.as_ref() else { return };
    if let Some(h) = c.holder.as_deref() { if c.deposit.0 != 0.0 && !c.deposit.0.is_nan() { fr::deposit_leg(s, firm, h, -c.deposit.0); } }
    for l in c.lots.iter().flatten() { if l.deposit.0 != 0.0 { fr::deposit_leg(s, firm, &l.holder, -l.deposit.0); } }
}
/// A plan's contracts together, every lot of its site: (the price, the deposits paid on it).
pub fn signed_for(c: &GameStateCityPlansItemContract) -> (f64, f64) {
    c.lots.iter().flatten().fold((c.price.0, c.deposit.0), |(p, d), l| (p + l.price.0, d + l.deposit.0))
}

/// The month's closings: every signed site whose contract has run out is bought by its firm or given up.
pub fn close_on_sites(s: &mut GameState, p: &JsMap<ParcelRecord>, adj: Option<&JsMap<Vec<String>>>, mk: &crate::land::market::Market, memo: &mut super::firmend::StreetMemo) {
    let month = s.month.0;
    let firm_of_plan = |s: &GameState, pl: &GameStateCityPlansItem| pl.firmId.as_deref().and_then(|id| s.rivals.iter().position(|r| r.id == id && r.failedM.is_none() && r.retiredM.is_none()));
    let due = |s: &GameState, pl: &GameStateCityPlansItem| if month >= closes_m(pl) && !has_deed(s, pl) { firm_of_plan(s, pl) } else { None };
    if !s.cityPlans.iter().flatten().any(|pl| due(s, pl).is_some()) { return; }
    let plans = s.cityPlans.clone().unwrap();
    let mut keep: Vec<GameStateCityPlansItem> = Vec::with_capacity(plans.len());
    for pl in plans {
        let Some(fi) = due(s, &pl) else { keep.push(pl); continue };
        match close_on(s, p, adj, mk, &pl, fi, memo) { Some(paid) => keep.push(deeded(&pl, paid)), None => bp::outcome(s, &pl, false) }
    }
    s.cityPlans = Some(keep);
}

/// One closing: the site read on today's numbers, with the approvals still to come. Returns what the site cost; None
/// where the firm walks or the site is no longer there to buy.
#[allow(clippy::too_many_arguments)]
fn close_on(s: &mut GameState, p: &JsMap<ParcelRecord>, adj: Option<&JsMap<Vec<String>>>, mk: &crate::land::market::Market, pl: &GameStateCityPlansItem, fi: usize, memo: &mut super::firmend::StreetMemo) -> Option<f64> {
    let redev = pl.redev == Some(true);
    // a contract dies with its seller's title: the owner's lender took the lot back, so the deposit comes home and the lot
    // is the lender's to sell, at today's price
    let taken_back = |s: &GameState, b: &str| s.listings.iter().any(|l| l.bbl == b && l.receiverFor.is_some());
    let repossessed = taken_back(s, &pl.bbl);
    let gone = s.holdings.get(&pl.bbl).is_some() || (!redev && s.built.get(&pl.bbl).is_some_and(|b| b.bldgArea.0 > 0.0)) || s.developments.get(&pl.bbl).is_some()
        || s.cityJobs.iter().flatten().any(|j| j.bbl == pl.bbl) || crate::state::firm_of(&s.rivals, &pl.bbl).is_some();
    if repossessed || gone { refund(s, fi, pl); }
    if gone { return None; }
    let c = pl.contract.as_ref().filter(|_| !repossessed);
    // (what it signed for while it could buy, it closes on: room.rs deal_room)
    if c.is_none() && super::room::buys_no_more(s, &s.rivals[fi]) { return None; }
    let before = s.merged.clone();
    let kids: Vec<String> = match &pl.assemble { Some(a) if !a.is_empty() && a.iter().all(|k| bp::assembly_free(s, p, &pl.bbl, k) && !taken_back(s, k)) => a.clone(), _ => Vec::new() };
    let (land_ov, mut folded) = if kids.is_empty() { (None, Folded::default()) } else { let (l, f) = fr::assembled_land_basis(s, p, mk, &pl.bbl, &kids); (Some(l), f) };
    // the neighbours at the price signed with each, less its deposit; where one has gone the site is the lead lot alone, and
    // the others' deposits come home with it
    let mut c = c.cloned();
    if let Some(c) = c.as_mut() {
        let signed = c.lots.clone().unwrap_or_default();
        if kids.is_empty() {
            for l in &signed { if l.deposit.0 != 0.0 { fr::deposit_leg(s, fi, &l.holder, -l.deposit.0); } }
            c.lots = None;
        }
        for x in folded.lots.iter_mut() { if let Some(l) = signed.iter().find(|l| l.bbl == x.0) { x.1 = l.price.0 - l.deposit.0; } }
    }
    // (price, deposits) under contract; a site signed for before each lot had its contract is bought at today's price
    let c = c.map(|c| { let (px, dep) = signed_for(&c); (px + if kids.is_empty() { 0.0 } else { round(folded.legal) }, dep) });
    let read = bp::site_read(s, p, mk, pl, fi, land_ov, c.map(|c| c.0));
    let Some(bp::SiteRead { rec, standing, u, build, hold, land }) = read else { s.merged = before; return None };
    let price = c.map_or(land, |c| c.0);
    let owed = max(0.0, price - c.map_or(0.0, |c| c.1));
    // it buys while the site, built on, held or sold on, is worth more to it than what it still owes: the deposit is gone
    // either way. With nothing signed it buys only to build.
    let worth = if c.is_some() { max(max(build, hold), land - firmplans::street_sale_cost(land, s)) } else { build };
    let deal = investors::deal_partners(s, fi, owed, super::claimjob::deal_pitch(&u.plan));
    let pays = |s: &GameState, g: f64| {
        let need = round(owed * g);
        let town = super::maturities::Town::new(s, p);
        super::claimjob::free_cash(s, &town, &s.rivals[fi]) + cityjobs::line_draw_for(s, fi, need) >= need
    };
    let funded = pays(s, deal.g);
    let id = s.rivals[fi].id.clone();
    if !(worth >= owed) || !funded {
        // (investors who were not there to sign: the scheme is an opening for a new shop)
        if worth >= owed && deal.short && pays(s, deal.g0) { super::ownsites::pool_held(s); fr::note_opening(s, &pl.bbl, u.plan.basis_total, u.plan.ltc, Some(price)); }
        if let Some(c) = c {
            let text = format!("Walked from the contract on {}; the {} deposit stays with the owner{}", rec.address, super::demand::money(c.1), if kids.is_empty() { "" } else { "s" });
            firmops::log_firm(s, &id, FirmMove::Build, text, Some(&pl.bbl), Some(price));
        }
        s.merged = before;
        return None;
    }
    // the firm's cheque and its partners', and each owner paid for its own lot
    let month = s.month.0;
    let need = round(owed * deal.g);
    let draw = cityjobs::line_draw_for(s, fi, need);
    rivaldebt::draw_line(s, fi, draw);
    investors::form_jv(s, fi, &pl.bbl, price - owed, &deal);
    let lp = cityjobs::jv_fund(s, fi, &pl.bbl, owed);
    let r = &mut s.rivals[fi];
    r.cash = JsNum(r.cash.0 - owed);
    cityjobs::note_deployed(r, owed - lp);
    firmops::tag_rival_deed(month, r, "bought", owed - lp, Some(&pl.bbl));
    super::seller::add_cost(r, &pl.bbl, price, month > 0.0);
    let who = r.name.clone();
    let q0 = if standing { Some(super::buying::conveyed_cond_idx(s, &rec)) } else { None };
    {
        // each owner closes on its own lot, so the site is read unfolded; the lawyers' share is paid out of the town
        let merged = s.merged.clone();
        if let Some(m) = s.merged.as_mut() { for (k, _) in &folded.lots { m.remove(k); } }
        let others: f64 = folded.lots.iter().map(|(_, px)| round(*px)).sum::<f64>() + round(folded.legal);
        transfer::owner_sells(s, p, &pl.bbl, max(0.0, owed - others));
        for (k, px) in &folded.lots { transfer::owner_sells(s, p, k, round(*px)); }
        s.merged = merged;
    }
    {
        let town = super::maturities::Town::new(s, p);
        transfer::transfer_deed(s, &town, &pl.bbl, fi, price, true, Some(&rec), memo);
    }
    super::buying::take_conveyed_cond(s, fi, &rec, q0);
    let bought = |b: &str| b == pl.bbl || kids.iter().any(|k| k == b);
    s.listings.retain(|l| !bought(&l.bbl));
    let n = kids.len();
    let text = format!("Bought {}{} to build on, for {}. Building can start in {}", rec.address, if n > 0 { format!(" and {n} lot{} next door", if n > 1 { "s" } else { "" }) } else { String::new() },
        super::demand::money(price), super::econ::month_label(max(pl.breakM.0, month)));
    firmops::log_firm(s, &id, FirmMove::Buy, text, Some(&pl.bbl), Some(price));
    if n >= 2 || (n > 0 && adj.and_then(|a| a.get(&pl.bbl)).is_some_and(|ns| ns.iter().any(|a| s.holdings.get(a).is_some()))) {
        let text = format!("{who} bought {n} lot{} next to {} to build on: {} sf site, one {}-story building.", if n > 1 { "s" } else { "" }, rec.address,
            crate::fmt::to_locale_string(round(rec.lotArea.0)), crate::fmt::number_to_string(pl.floors.0));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text, bbl: Some(pl.bbl.clone()), why: None, lease: None });
    }
    Some(price)
}

/// A scheme decided before the game opened, whose contract had run out by then: the firm bought the site in its month, and
/// opens holding it.
pub fn open_with_deed(s: &mut GameState, p: &JsMap<ParcelRecord>, fi: usize, bbl: &str, price: f64) {
    let Some(at) = s.cityPlans.iter().flatten().position(|pl| pl.bbl == bbl) else { return };
    let (now, bought) = (s.month, closes_m(&s.cityPlans.as_ref().unwrap()[at]));
    if now.0 < bought { return; }
    s.month = JsNum(bought);
    let town = super::maturities::Town::new(s, p);
    transfer::transfer_deed(s, &town, bbl, fi, 0.0, true, None, &mut super::firmend::StreetMemo::new());
    let r = &mut s.rivals[fi];
    r.basis = Some(JsNum(round(r.basis.map_or(0.0, |v| v.0) + price)));
    s.month = now;
    let pl = &mut s.cityPlans.as_mut().unwrap()[at];
    *pl = deeded(pl, round(price));
}

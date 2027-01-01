//! THE BALLOONS THAT LAND THIS MONTH (RUST_PORT_PLAN.md phase 3, item 6):
//! rivals.ts `tickMaturities` and the sale rungs under it — `listUnderDuress`,
//! `listShortSale`, `deedInLieu` — with propmarket.ts `foreclosureSale` and
//! `courthouseBid`, and debt.ts `streetRefiProceeds` with its `binding`.
//!
//! The firm's reads (its marks, the desks' sizing, the rooms) are taken on the
//! state as it stands at each read, between the writes, as the TypeScript
//! takes them. The land market is struck once for the call (nothing here moves
//! a land price's inputs); a lot's record keeps the month's town snapshot.

use std::cell::RefCell;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::demand::money;
use super::firmops::{self, log_firm, on_seller_clock, set_extended, clear_extended, tag_rival_deed};
use super::firmplans::{self, Lot};
use super::seller::{self, DuressOffer};
use super::{appraise, bidround, econ, holderbooks, lots, mark, mind, rivaldebt, room, value, workout};
use super::tables as T;

fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 }
fn n2s(x: f64) -> String { crate::fmt::number_to_string(x) }
fn news(s: &mut GameState, kind: NewsItemKind, bbl: Option<&str>, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: bbl.map(str::to_string), why: None, lease: None });
}

/// The town a firm's month reads: the parcel table, the land market struck once, the lots' snapshot.
pub struct Town<'p> { pub p: &'p JsMap<ParcelRecord>, pub m: Option<std::sync::Arc<crate::land::market::Market>>, snap: RefCell<lots::TownSnap> }
impl<'p> Town<'p> {
    pub fn new(s: &GameState, p: &'p JsMap<ParcelRecord>) -> Town<'p> {
        Town { p, m: super::land::market_kept(&s.econ), snap: RefCell::new(lots::TownSnap::new(s, p)) }
    }
    /// A town on a market already made of the state's econ (`market_of`): a pass that makes one market and writes no
    /// econ (deskcalls.rs desk_calls) reads its towns on it rather than making the same market again for each.
    pub fn with_market(s: &GameState, p: &'p JsMap<ParcelRecord>, m: Option<std::sync::Arc<crate::land::market::Market>>) -> Town<'p> {
        Town { p, m, snap: RefCell::new(lots::TownSnap::new(s, p)) }
    }
    /// A read on the state as it stands: the land price, the lots resolved, a lot's schemes.
    pub fn read<'s, R>(&'s self, s: &GameState, f: impl FnOnce(&value::LandPx, super::room::Recs, &dyn Fn(&ParcelRecord) -> Option<Lot<'s>>) -> R) -> R {
        let _still = super::lendtape::still(s);
        let lp = value::LandPx::new(&s.econ, self.m.as_deref());
        let recs = |b: &str| self.rec(s, b);
        let lot_for = |rec: &ParcelRecord| self.m.as_deref().and_then(|mk| firmplans::lot_of(s, rec, mk));
        f(&lp, &recs, &lot_for)
    }
    pub fn rec(&self, s: &GameState, bbl: &str) -> Option<ParcelRecord> {
        lots::resolve_rec_shared(self.p, s, &self.snap.borrow(), bbl).map(std::sync::Arc::unwrap_or_clone)
    }
}

/// debt.ts streetRefiProceeds with its `binding` (the test that sized the best desk's loan).
pub struct Refi { pub principal: f64, pub binding: &'static str }
pub fn street_refi(s: &GameState, r: &Rival, x: &CityLoan, read: super::quote::Reading, value: f64, noi_yr: f64) -> Refi {
    let ask = rivaldebt::Ask { klass: Some(&x.klass), read, uses: Some(super::liquid::payoff(x.balance.0)), ..Default::default() };
    let (mut principal, mut binding) = rivaldebt::most_lent(s, &r.id, value, noi_yr, mind::mind_of(s, r).ltvMax.0, ask, Some(x));
    // (the lender that would write the most may not write a loan as small as what is owed)
    if value > 0.0 && principal > x.balance.0 {
        let whole = rivaldebt::most_lent(s, &r.id, value, noi_yr, x.balance.0 / value, ask, Some(x));
        if whole.0 < x.balance.0.floor() { (principal, binding) = whole; }
    }
    Refi { principal, binding }
}

/// propmarket.ts courthouseBid: the courthouse room's price (px), the best firm's limit (top) and who.
fn courthouse_bid(s: &GameState, lp: &value::LandPx, recs: super::room::Recs, rec: &ParcelRecord, bbl: &str, mark_v: f64, floor: f64, lot: Option<&Lot>) -> (f64, f64, Option<usize>) {
    let li = bidround::RoundListing { bbl: bbl.to_string(), ask: mark_v, distress: true, open: true, floor: Some(floor), ..Default::default() };
    let (bids, _, _) = bidround::bid_round(s, lp, recs, rec, &li, lot, None);
    let Some(top) = bids.first() else { return (0.0, 0.0, None) };
    (round(max(bids.get(1).map_or(0.0, |b| b.bid), min(floor, top.bid))), top.bid, Some(top.r))
}
/// propmarket.ts foreclosureSale: the courthouse sale's price, whether a third party bid over the credit bid, and who.
pub fn foreclosure_sale(s: &GameState, lp: &value::LandPx, recs: super::room::Recs, rec: &ParcelRecord, bbl: &str, mark_v: f64, claim: f64, lot: Option<&Lot>) -> (f64, bool, Option<usize>) {
    let credit = min(max(0.0, mark_v), max(0.0, claim));
    if !built(rec) {
        let (px, r) = bidround::forced_sale_bid(s, lp, recs, rec, bbl, mark_v, lot);
        if px > credit { return (round(px), true, r); }
        return (round(credit), false, None);
    }
    let (px, top, r) = courthouse_bid(s, lp, recs, rec, bbl, mark_v, credit, lot);
    if r.is_some() && top > credit { return (max(px, round(credit)), true, r); }
    (round(credit), false, None)
}

/// A building sold at foreclosure for one loan, a firm's or yours: the price, whether a bidder paid it, and who. The lender
/// bids what it is owed, or what the building is worth where that is less, and a bidder pays at least what a court would
/// confirm (insolvency.rs `CONFIRMED_AT`).
pub(super) fn sold_for_debt(s: &GameState, town: &Town, rec: &ParcelRecord, mark: f64, owed: f64) -> (f64, bool, Option<usize>) {
    let own = lenders_bid(mark, owed);
    let (px, bid, r) = town.read(s, |lp, recs, lot_for| {
        let lot = lot_for(rec);
        foreclosure_sale(s, lp, recs, rec, &rec.bbl, mark, max(owed, super::insolvency::CONFIRMED_AT * mark), lot.as_ref())
    });
    if bid && px > own { (px, true, r) } else { (own, false, None) }
}
/// What a lender bids for the building behind its loan.
pub(super) fn lenders_bid(mark: f64, owed: f64) -> f64 { round(min(max(0.0, mark), max(0.0, owed))) }
/// What is still short on a loan of `owed` once its building has gone at `px`, and what the sale cost (sale.rs `auction_net`,
/// which the borrower owes too). The borrower is credited with the price or with the building's worth, whichever is more: a
/// court takes off the debt "the market value as determined by the court or the sale price of the property whichever shall be
/// the higher". https://www.nysenate.gov/legislation/laws/RPA/1371
/// Whoever guaranteed the loan owes it, and where nobody did its lender writes it off. A building handed back is credited the
/// same way: the lender need not release the guarantee to take the deed.
/// https://fbtgibbons.com/deed-in-lieu-of-foreclosure-an-overview-in-process-and-logic-for-borrowers-to-consider/
pub(super) fn shortfall(s: &GameState, owed: f64, px: f64, worth: f64) -> (f64, f64) {
    let cost = px - super::sale::auction_net(px, s);
    (max(0.0, round(owed + cost - max(px, worth))), cost)
}

fn listing(bbl: &str, ask: f64, month: f64, expires: f64) -> Listing {
    let mut li: Listing = serde_json::from_value(serde_json::json!({ "bbl": bbl, "ask": 0, "listedM": 0, "expiresM": 0 })).expect("a listing");
    // set as numbers: a NaN is JSON's null, which the listing keeps as TypeScript does
    li.ask = JsNum(ask); li.listedM = JsNum(month); li.expiresM = JsNum(expires);
    li
}

/// rivals.ts listUnderDuress: one named building put on the tape at a motivated seller's price, or rung to you first.
pub fn list_under_duress(s: &mut GameState, town: &Town, i: usize, bbl: &str, rec: &ParcelRecord, o: &DuressOffer) {
    let month = s.month.0;
    let sell_rec = town.rec(s, bbl).unwrap_or_else(|| rec.clone());
    let (floor, vessel) = town.read(s, |lp, _, _| {
        let r = &s.rivals[i];
        let v = appraise::conveyed_vessel(s, &sell_rec, true, Some(mark::asset_grade(s, r, &sell_rec)));
        // genRentRoll's copies of the street's tenants, placed on the stack (plates.ts assignTenantFloors)
        let mut roll = v.tenants.to_vec();
        if !roll.is_empty() { super::leasedesk::assign_tenant_floors(&sell_rec, &mut roll); }
        let vessel = (v.condition, v.cond_idx, roll, v.res_rent_psf, v.occ);
        (seller::duress_reserve(s, lp, r, bbl, o.price, Some(rec)), vessel)
    });
    let mut li = listing(bbl, 0.0, month, month + 8.0);
    li.distress = Some(true);
    li.sellerId = Some(s.rivals[i].id.clone());
    li.cond = Some(ListingCond::from_js(vessel.0).expect("a grade"));
    li.condIdx = vessel.1.map(JsNum);
    li.roll = Some(vessel.2);
    li.resRentPsf = vessel.3.map(JsNum);
    li.occ = vessel.4.map(JsNum);
    let name = s.rivals[i].name.clone();
    let id = s.rivals[i].id.clone();
    let r = &mut s.rivals[i];
    r.dumped = Some(JsNum(r.dumped.map_or(0.0, |v| v.0) + 1.0));
    let dumped = r.dumped.unwrap().0;
    let under = |px: f64| n2s(round((1.0 - px / max(1.0, o.v)) * 100.0));
    if o.rings {
        let ask = o.price;
        li.ask = JsNum(ask);
        li.askFactor = Some(JsNum(0.95 - 0.20 * o.desperate));
        li.earlyUntilM = Some(JsNum(month + 2.0));
        li.quietFrom = Some(name.clone());
        li.reserve = Some(JsNum(min(ask, floor)));
        on_seller_clock(s, &mut li);
        s.listings.push(li);
        log_firm(s, &id, FirmMove::Event, format!("Under pressure, offered {} to you off market", sell_rec.address), Some(bbl), Some(ask));
        super::talklog::note_talk(s, id, Some(bbl), "offer", None, Some(ask), None);
        news(s, NewsItemKind::Deal, Some(bbl), format!("Off-market offer · {} · {} · {}, {}% under appraisal. Exclusive for two months. {}",
            sell_rec.address, name, money(ask), under(ask), if o.desperate > 0.6 { "Distressed seller." } else { "Seller needs cash." }));
        return;
    }
    let px = o.price;
    li.ask = JsNum(px);
    li.reserve = Some(JsNum(floor));
    on_seller_clock(s, &mut li);
    s.listings.push(li);
    log_firm(s, &id, FirmMove::Event, format!("Short of cash, listed {} under appraisal", sell_rec.address), Some(bbl), Some(px));
    let your_street = s.holdings.0.iter().any(|(b, _)| town.p.get(b).is_some_and(|x| x.block == sell_rec.block));
    let known = s.street.as_ref().and_then(|m| m.get(&id)).is_some_and(|t| truthy(t.deals.0));
    let text = if dumped <= 1.0 {
        format!("Listed · {} · {} · {}, {}% under appraisal. The seller is short of cash.", sell_rec.address, name, money(px), under(px))
    } else {
        let nth = if dumped == 2.0 { "second".to_string() } else if dumped == 3.0 { "third".to_string() } else { format!("{}th", n2s(dumped)) };
        format!("Listed · {} · {} · {}. Their {} forced listing this cycle.", sell_rec.address, name, money(px), nth)
    };
    news(s, if your_street || known { NewsItemKind::Event } else { NewsItemKind::Info }, None, text);
}

/// rivals.ts listShortSale (on one deed, or the book): the deed that bleeds most, listed at the lender's floor.
pub fn list_short_sale(s: &mut GameState, town: &Town, i: usize, only: Option<&str>) -> bool {
    let bbls: Vec<String> = match only { Some(b) => vec![b.to_string()], None => s.rivals[i].bbls.to_vec() };
    let pick = town.read(s, |lp, recs, lot_for| {
        let r = &s.rivals[i];
        // a room a deed, on one state: each bidder's line and ticket read once
        let _rooms = super::room::room_memo_scope();
        let mut pick: Option<(String, ParcelRecord, f64, f64, f64)> = None;
        for bbl in &bbls {
            if s.holdings.get(bbl).is_some() || s.listings.iter().any(|l| &l.bbl == bbl) { continue; }
            let Some(rec) = recs(bbl) else { continue };
            if !built(&rec) { continue; }
            let Some(row) = workout::row_on(s, &r.id, bbl) else { continue };
            let mk = mark::mark_asset(s, lp, r, &rec, true);
            let Some(floor) = seller::short_sale_floor(s, r, &rec, bbl, mk.v, Some(mk.noi)) else { continue };
            let lot = lot_for(&rec);
            if bidround::forced_sale_price(s, lp, recs, &rec, bbl, mk.v, lot.as_ref()) < floor { continue; }
            let carry = mk.noi - row.balance.0 * row.ratePct.0 / 100.0;
            if pick.as_ref().is_none_or(|p| carry < p.4) { pick = Some((bbl.clone(), rec, mk.v, floor, carry)); }
        }
        pick
    });
    let Some((bbl, rec, v, floor, _)) = pick else { return false };
    let rnd = |x: f64| round(max(0.0, x) / 1000.0) * 1000.0;
    let month = s.month.0;
    let mut li = listing(&bbl, rnd(max(floor, v)), month, month + 8.0);
    li.reserve = Some(JsNum(rnd(floor)));
    li.sellerId = Some(s.rivals[i].id.clone());
    li.reason = Some(ListingReason::Deleverage);
    li.distress = Some(true);
    on_seller_clock(s, &mut li);
    s.listings.push(li);
    let text = format!("{} listed {} as a short sale. The loan exceeds the building's value and the lender will accept {}.",
        s.rivals[i].name, rec.address, money(rnd(floor)));
    news(s, NewsItemKind::Deal, Some(&bbl), text);
    true
}

/// rivals.ts deedInLieu: hand one back (the deed whose loan came due, or the weakest), or lose one to foreclosure.
pub fn deed_in_lieu(s: &mut GameState, town: &Town, i: usize, why: &str, only: Option<&str>) -> bool {
    let bbls: Vec<String> = match only { Some(b) => vec![b.to_string()], None => s.rivals[i].bbls.to_vec() };
    // (bbl, rec, ratio) and the foreclosure candidate (bbl, rec, ratio, cov)
    let (worst, fore) = town.read(s, |lp, recs, lot_for| {
        let r = &s.rivals[i];
        let _rooms = super::room::room_memo_scope();
        // the buildings it could hand back: the row's balance, what a desk lends against each, and its income
        let mut could: Vec<(&String, ParcelRecord, f64, f64, f64)> = Vec::new();
        for bbl in &bbls {
            if s.holdings.get(bbl).is_some() { continue; }
            if only.is_none() && s.listings.iter().any(|l| &l.bbl == bbl && l.sellerId.as_deref() == Some(r.id.as_str())) { continue; }
            let Some(row) = workout::row_on(s, &r.id, bbl) else { continue };
            if row.heldBy.as_deref().is_some_and(|h| !h.is_empty()) || !(row.balance.0 > 0.0) { continue; }
            let Some(rec) = recs(bbl) else { continue };
            let mk = mark::mark_asset(s, lp, r, &rec, true);
            if mk.v <= 0.0 { continue; }
            let ratio = street_refi(s, r, row, super::balloon::read_of(s, &rec, Some(mark::asset_grade(s, r, &rec))), mk.v, mk.noi).principal / mk.v;
            could.push((bbl, rec, ratio, mk.noi, row.balance.0));
        }
        // What a forced sale of one would fetch takes a round of bids from every firm in town, and it is asked only to
        // tell whether the sale would clear the loan: it hands back the weakest that would not, the first on its list of
        // equals. So they are asked from the weakest up, and the first that would not is the one. Only where every one
        // would clear it is the whole list asked, for the one foreclosed on. A read alone: no order of asking changes one.
        let clears = |x: &(&String, ParcelRecord, f64, f64, f64)| x.4 < seller::route_sale_net(seller::duress_offer(s, lp, recs, r, x.0, &x.1, false, lot_for).price, s);
        let mut by: Vec<usize> = (0..could.len()).collect();
        by.sort_by(|&a, &b| could[a].2.partial_cmp(&could[b].2).unwrap_or(std::cmp::Ordering::Equal));
        debug_assert!(could.iter().all(|x| !x.2.is_nan()), "a loan and a mark are numbers");
        let worst = by.into_iter().find(|&k| only.is_some() || !clears(&could[k]));
        #[cfg(debug_assertions)]
        {
            let mut w: Option<usize> = None;
            for (k, x) in could.iter().enumerate() { if (only.is_some() || !clears(x)) && w.is_none_or(|w| x.2 < could[w].2) { w = Some(k); } }
            assert_eq!(w, worst, "the weakest that a sale would not clear, in the list's order");
        }
        let mut fore: Option<(usize, f64)> = None;
        if worst.is_none() {
            for (k, x) in could.iter().enumerate() {
                let cov = x.3 / max(1.0, x.4);
                if fore.is_none_or(|f| cov < f.1) { fore = Some((k, cov)); }
            }
        }
        let mut pick = |k: usize| { let x = could.swap_remove(k); (x.0.clone(), x.1) };
        (worst.map(&mut pick), fore.map(|f| pick(f.0)))
    });
    let mut surplus = 0.0;
    let worst = match (worst, fore) {
        (Some(w), _) => w,
        (None, Some(f)) if only.is_none() => { surplus = 1.0; f }
        _ => return false,
    };
    let (bbl, rec) = worst;
    let month = s.month.0;
    let desk = workout::desk_for(s, &s.rivals[i], &bbl);
    { let mut r = s.rivals[i].clone(); firmops::note_lost(s, &mut r, &bbl); s.rivals[i] = r; }
    let row0 = s.cityLoans.as_ref().and_then(|l| l.get(&bbl)).cloned();
    let loan_why = row0.as_ref().and_then(|x| x.whyId).map(|v| v.0);
    let held = row0.as_ref().and_then(|x| x.share).map_or(1.0, |v| v.0);
    let mut dflt = row0.as_ref().and_then(|x| x.dflt);
    let guaranteed = row0.as_ref().is_some_and(super::rivaltests::recourse);
    let owed = rivaldebt::drop_deed(s, i, &bbl);
    let id = s.rivals[i].id.clone();
    let name = s.rivals[i].name.clone();
    let jobs: Vec<usize> = s.cityJobs.as_deref().unwrap_or(&[]).iter().enumerate()
        .filter(|(_, j)| j.bbl == bbl && j.firmId.as_deref() == Some(id.as_str()) && j.orphaned != Some(true)).map(|(k, _)| k).collect();
    for k in jobs { firmops::orphan_city_job(s, k); }
    // the land lender's foreclosure wipes out the construction loan behind it, but for a surplus over its claim
    let lien = super::orphans::frame_lien(s, &id, &bbl);
    log_firm(s, &id, FirmMove::Event, format!("Handed {} back to {}", rec.address, desk), Some(&bbl), Some(owed));
    {
        let text = if surplus != 0.0 { format!("Lost {} to foreclosure ({})", rec.address, desk) } else { format!("Handed {} back to {}", rec.address, desk) };
        let mut r = s.rivals[i].clone();
        super::firmend::milestone(s, &mut r, text);
        seller::drop_cost(&mut r, &bbl, super::room::played(s));
        r.bbls.retain(|b| b != &bbl);
        firmops::forget_deed(Some(s), &mut r, &bbl);
        s.rivals[i] = r;
    }
    s.listings.retain(|l| l.bbl != bbl);
    let deed_v = town.read(s, |lp, _, _| appraise::conveyed_value(s, lp, &rec, true, Some(mark::asset_grade(s, &s.rivals[i], &rec))));
    // (what the lender paid out over its loan to take the building is owed to it before the old owner sees more)
    let mut paid_out = 0.0;
    let ask = super::streetloans::reo_ask(deed_v);
    let loan_basis = min(deed_v, max(0.0, owed));
    if surplus != 0.0 {
        let (px, bid, _) = sold_for_debt(s, town, &rec, deed_v, owed);
        // (the lender takes title, so it paid the next bidder's price, and it pays no more than it expects to sell for)
        surplus = if bid { max(0.0, round(min(px, ask) - max(0.0, owed))) } else { 0.0 };
        paid_out = surplus;
        let to_lien = min(surplus, lien);
        super::orphans::release_frame(s, &bbl, to_lien);
        surplus -= to_lien;
        s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + surplus);
    }
    super::orphans::release_frame(s, &bbl, 0.0);
    // what the building does not cover is still the firm's to pay on a loan it guaranteed
    let (still, cost) = if guaranteed && !(paid_out > 0.0) { shortfall(s, max(0.0, owed), lenders_bid(deed_v, owed), deed_v) } else { (0.0, 0.0) };
    if still > 0.0 { rivaldebt::pay_shortfall(s, i, &desk, &bbl, still, 0.0); }
    let loss = max(0.0, owed + cost - still - ask);
    let reserve = town.read(s, |lp, _, _| holderbooks::reo_reserve(s, lp, &rec, &bbl, &desk, owed, deed_v, ask));
    let mut li = listing(&bbl, ask, month, month + firmops::reo_term(s, &desk));
    li.distress = Some(true);
    li.receiverFor = Some(desk.clone());
    li.reason = Some(ListingReason::Receiver);
    li.loanBasis = Some(JsNum(loan_basis));
    li.mark = Some(JsNum(round(deed_v)));
    li.reoBook = Some(JsNum(min(ask, max(0.0, owed) + paid_out)));
    li.reoLoss = Some(JsNum(loss));
    li.reoShare = Some(JsNum(held));
    li.reoSurplus = Some(ReoSurplus { claim: JsNum(max(0.0, owed + cost - still) + paid_out), juniors: None, owner: format!("firm:{id}"), kept: None });
    li.reserve = Some(JsNum(reserve));
    s.listings.push(li);
    let cls = if rec.class == AssetClass::Land { LossClass::Land } else { LossClass::Income };
    rivaldebt::charge_lender_loss(s, &desk, loss * held,
        Some(rivaldebt::Who { borrower: name.clone(), id: Some(id.clone()), bbl: Some(bbl.clone()), cls, how: Some("foreclosure".into()), why: loan_why }));
    let rec0 = s.rivals[i].creditRec.take();
    s.rivals[i].creditRec = rivaldebt::note_resolved(s, rec0, &mut dflt, max(0.0, owed) * held, loss * held, false);
    let off = max(0.0, 1.0 - ask / max(1.0, deed_v));
    let n = s.rivals[i].bbls.len();
    let mut text = if surplus > 0.0 {
        format!("{desk} foreclosed on {whose} {}. {why} The sale repaid the loan, with a {} surplus to the borrower. ", rec.address, money(surplus), whose = super::takeprivate::poss(&name))
    } else {
        format!("{name} gave {} back to {desk} by deed in lieu. {why} {} ", rec.address, if still > 0.0 { format!("It guaranteed the loan and owes the {} left.", money(still)) }
            else if guaranteed { "The building covers the loan.".into() } else { format!("Non-recourse, {} loss to the lender.", money(loss)) })
    };
    if off > 0.06 { text += &format!("{desk} listed it at {}, {}% under appraisal. ", money(ask), crate::fmt::to_fixed(off * 100.0, 0)); }
    else { text += &format!("{desk} listed it at {}, near appraisal. ", money(ask)); }
    text += &format!("{name} still owns {} building{}.", n, if n == 1 { "" } else { "s" });
    news(s, NewsItemKind::Warn, None, text);
    let outcome = if surplus > 0.0 { format!("foreclosed; {desk} took title, surplus to the borrower") } else { format!("deed in lieu; {desk} took title") };
    firmops::record_property_event(s, &bbl, PropertyEvent { m: s.month, kind: PropertyEventKind::Default, r#use: None, sf: None, floors: None,
        party: Some(format!("{name} / {desk}")), otherParty: None, amount: Some(JsNum(owed)), outcome: Some(outcome) });
    true
}

/// A firm's loan come due repaid with its own money: off its books and the lender's.
fn pay_off(s: &mut GameState, i: usize, bbl: &str) {
    if let Some(l) = s.cityLoans.as_mut() { l.remove(bbl); }
    rivaldebt::sync_debt(s, i);
    clear_extended(&mut s.rivals[i], bbl);
}

/// rivals.ts tickMaturities: each loan on its own date, worked down the ladder a sponsor works it.
pub fn tick_maturities(s: &mut GameState, town: &Town, i: usize, aum: f64, noi_yr: f64, land_v: f64) {
    if aum <= 0.0 || s.rivals[i].bbls.is_empty() { return; }
    let id = s.rivals[i].id.clone();
    // (a loan on a deed the firm does not hold is passed over below)
    let rows: Vec<String> = super::firmbills::held_rows(s, &s.rivals[i]).iter().map(|x| x.bbl.clone()).collect();
    for bbl in rows {
        let month = s.month.0;
        let row = |s: &GameState| workout::row_on(s, &id, &bbl).cloned();
        let Some(x) = row(s) else { continue };
        if x.heldBy.as_deref().is_some_and(|h| !h.is_empty()) { continue; }
        let ext = s.rivals[i].extendedTo.as_ref().and_then(|e| e.get(&bbl)).map(|v| v.0);
        match ext { Some(e) => if month < e { continue; }, None => if month < x.maturityM.0 { continue; } }
        // (the date first: it turns most rows away, and the deeds are a list to walk)
        if !s.rivals[i].bbls.contains(&bbl) { continue; }
        let Some(rec) = town.rec(s, &bbl) else { continue };
        let mk = town.read(s, |lp, _, _| mark::mark_asset(s, lp, &s.rivals[i], &rec, true));
        let (v, noi) = (mk.v, mk.noi);
        let due = x.balance.0;
        if due <= 0.0 { continue; }
        let grade = mark::asset_grade(s, &s.rivals[i], &rec);
        let read = super::balloon::read_of(s, &rec, Some(grade));
        let refi = street_refi(s, &s.rivals[i], &x, read, town.read(s, |lp, recs, _| bidround::lent_on(s, lp, recs, &rec, v)), noi);
        let gap = due - refi.principal;
        // an owner that owes little keeps ordinary loans: one its book has no place for is repaid when it falls due, out of
        // what it has over its bills and its signed deals
        let on_it = room::borrows(s, &s.rivals[i]).on_held(v, due);
        if on_it <= 0.0 && s.rivals[i].cash.0 > due {
            let kept = town.read(s, |lp, recs, _| super::firmbills::bills_shared(s, lp, recs, &s.rivals[i]).reserve + room::contracted_equity(s, recs, &s.rivals[i], None));
            if s.rivals[i].cash.0 - kept >= due {
                s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - due);
                tag_rival_deed(month, &mut s.rivals[i], "borrowed", -due, Some(&bbl));
                pay_off(s, i, &bbl);
                continue;
            }
        }
        // the new loan of `to` pays off the old one, all but the gap the firm finds
        let renew = |s: &mut GameState, to: f64| -> bool {
            let Some(fee) = rivaldebt::renew_row(s, i, &bbl, to, v, noi, None, read) else { return false };
            if s.rivals[i].cash.0 >= fee {
                s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - fee);
                tag_rival_deed(s.month.0, &mut s.rivals[i], "debtSvc", fee, Some(&bbl));
            } else {
                if let Some(row) = s.cityLoans.as_mut().and_then(|l| l.get_mut(&bbl)).filter(|x| x.obligorId == id) { row.balance = JsNum(row.balance.0 + fee); }
                rivaldebt::sync_debt(s, i);
            }
            clear_extended(&mut s.rivals[i], &bbl);
            true
        };
        if gap <= 0.0 && renew(s, due) {
            if built(&rec) && v > 0.0 {
                let aim = mind::mind_of(s, &s.rivals[i]).ltvTarget.0;
                let head = round(min(on_it * v, refi.principal) - due);
                // (an ordinary loan past the target is one the book is nearer it with: on_held)
                let book_room = if on_it > aim { head } else { round(aim * aum - s.rivals[i].debt.0) };
                let take = min(head, book_room);
                let now = row(s);
                let term_y = now.as_ref().map_or(0.0, |n| max(0.0, n.maturityM.0 - month) / 12.0);
                let growth = workout::held_growth(s, &s.rivals[i], &rec, noi / v);
                if let Some(now) = &now {
                    if take > 0.0 && workout::debt_pays(noi / v, growth, now.ratePct.0, take, term_y, rivaldebt::product_cost(&s.econ, now.product.as_deref(), take, take))
                        && rivaldebt::most_lent(s, &id, v, noi, 1.0, rivaldebt::Ask { klass: Some(rec.class.as_str()), read, uses: Some(now.balance.0), ..Default::default() }, Some(now)).0 >= now.balance.0 + take {
                        let ask = rivaldebt::Ask { klass: Some(rec.class.as_str()), read, uses: Some(0.0), record: true, ..Default::default() };
                        let take = rivaldebt::originate_row(s, i, &bbl, take, v, noi, ask, false);
                        if take > 0.0 {
                            let row = row(s).unwrap();
                            let cost = rivaldebt::product_cost(&s.econ, row.product.as_deref(), take, take);
                            s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + (take - cost));
                            tag_rival_deed(month, &mut s.rivals[i], "borrowed", take, Some(&bbl));
                            tag_rival_deed(month, &mut s.rivals[i], "debtSvc", cost, Some(&bbl));
                        }
                    }
                }
            }
            continue;
        }
        // 1. write the cheque
        if gap > 0.0 && s.rivals[i].cash.0 >= gap && (refi.principal <= 0.0 || renew(s, refi.principal)) {
            s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - gap);
            tag_rival_deed(month, &mut s.rivals[i], "borrowed", -gap, Some(&bbl));
            if refi.principal <= 0.0 { pay_off(s, i, &bbl); }
            continue;
        }
        // 2. draw the line
        let room = workout::line_room(s, &s.rivals[i], aum, noi_yr, land_v);
        let short = gap - s.rivals[i].cash.0;
        if gap > 0.0 && room >= gap && (refi.principal <= 0.0 || renew(s, refi.principal)) {
            if refi.principal <= 0.0 { pay_off(s, i, &bbl); }
            rivaldebt::add_to_line(s, i, gap);
            let r = &mut s.rivals[i];
            r.revolver = Some(JsNum(r.revolver.map_or(0.0, |v| v.0) + gap));
            continue;
        }
        // 3. ask the desk
        let desk = workout::desk_for(s, &s.rivals[i], &bbl);
        let x = row(s).unwrap();
        let selling = s.rivals[i].balloonSale.as_ref().is_some_and(|b| b.get(&bbl).is_some());
        let (fee, bump, down) = workout::ext_due(s, &desk, due);
        if !selling && workout::may_extend(x.extensions) && workout::desk_will_extend(s, &desk, Some((noi, due * x.ratePct.0 / 100.0)))
            && s.rivals[i].cash.0 + max(0.0, room) >= down {
            // (its paydown from cash, then the line; its fee from what cash is left, else on the loan)
            let on_line = max(0.0, down - max(0.0, s.rivals[i].cash.0)).ceil();
            if on_line > 0.0 { rivaldebt::draw_line(s, i, on_line); }
            let paid = down + if s.rivals[i].cash.0 - down >= fee { fee } else { 0.0 };
            s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - paid);
            tag_rival_deed(month, &mut s.rivals[i], "borrowed", -down, Some(&bbl));
            tag_rival_deed(month, &mut s.rivals[i], "debtSvc", paid - down, Some(&bbl));
            let bal = round(x.balance.0 - down + if paid > down { 0.0 } else { fee });
            let until = month + T::EXTENSION_M;
            if let Some(row) = s.cityLoans.as_mut().and_then(|l| l.get_mut(&bbl)) {
                rivaldebt::pay_on(row, down);
                row.balance = JsNum(bal); row.maturityM = JsNum(until);
                workout::dearer(&mut row.ratePct, &mut row.spread, bump);
                row.extensions = Some(JsNum(row.extensions.map_or(0.0, |v| v.0) + 1.0));
                if let Some(t) = row.test.as_mut() { (t.sweep, t.cleanQs) = (Some(true), None); }
            }
            rivaldebt::sync_debt(s, i);
            set_extended(&mut s.rivals[i], &bbl, until);
            if econ::news_chance(s, &format!("refi:{id}"), 0.25) {
                let text = format!("Refinancing gap · {} · {}: {desk} will lend {} against {} owed (limited by {}). Loan extended to {} with a cash sweep. Shortfall {}.",
                    rec.address, s.rivals[i].name, money(refi.principal), money(due), match refi.binding { "stab" => "stabilized value", "coverage" => "DSCR", "advance rate" => "LTV", w => w }, econ::month_label(until), money(gap));
                news(s, NewsItemKind::Event, None, text);
            }
            continue;
        }
        // 4. ring the investors
        if workout::recallable(s, &s.rivals[i]) >= short {
            let got = workout::call_capital(s, i, short);
            if got > 0.0 && s.rivals[i].cash.0 >= gap && (refi.principal <= 0.0 || renew(s, refi.principal)) {
                s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - gap);
                tag_rival_deed(month, &mut s.rivals[i], "borrowed", -gap, Some(&bbl));
                if refi.principal <= 0.0 { pay_off(s, i, &bbl); }
                if econ::news_chance(s, &format!("balloon:{bbl}"), 0.4) {
                    let text = format!("Capital call · {} · {} from investors to repay the maturing loan on {}.", s.rivals[i].name, money(got), rec.address);
                    news(s, NewsItemKind::Event, None, text);
                }
                continue;
            }
        }
        // 5. sell it, if there is equity in it
        let on_tape = s.listings.iter().any(|l| l.bbl == bbl);
        let held = s.rivals[i].balloonSale.as_ref().and_then(|b| b.get(&bbl)).map(|v| v.0);
        if on_tape && match held { Some(h) => month < h + 8.0, None => ext.is_none() || month < ext.unwrap() + 8.0 } { continue; }
        let offer = if !on_tape && held.is_none() {
            town.read(s, |lp, recs, lot_for| {
                let r = &s.rivals[i];
                let o = seller::duress_offer(s, lp, recs, r, &bbl, &rec, false, lot_for);
                let net = seller::disposal_net(s, lp, r, &bbl, Some(&rec), o.price);
                Some((o, net))
            })
        } else { None };
        if let Some((o, net)) = offer {
            if net > 0.0 {
                list_under_duress(s, town, i, &bbl, &rec, &o);
                set_extended(&mut s.rivals[i], &bbl, month + 6.0);
                s.rivals[i].balloonSale.get_or_insert_with(JsMap::new).set(&bbl, JsNum(month));
                continue;
            }
        }
        // 5b. or short-sell it
        if !on_tape && held.is_none() && list_short_sale(s, town, i, Some(&bbl)) {
            set_extended(&mut s.rivals[i], &bbl, month + 6.0);
            s.rivals[i].balloonSale.get_or_insert_with(JsMap::new).set(&bbl, JsNum(month));
            continue;
        }
        // 6. hand it back
        clear_extended(&mut s.rivals[i], &bbl);
        let why = format!("The loan matured and refinancing fell short: {} available against {} owed.", money(refi.principal), money(due));
        deed_in_lieu(s, town, i, &why, Some(&bbl));
        return;
    }
}

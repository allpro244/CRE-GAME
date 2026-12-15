//! The firm's debt pieces its month reads (rivals.ts): `ltvAim` (its mandate's target leverage; the ceiling is
//! takeprivate.rs `ltv_ceiling`) and `maturityWindow` (step 6.12: a balloon inside REFI_LEAD_M that a refinance
//! at the mandate's ceiling would leave short, and that the firm's money cannot cover, is listed for sale while
//! a sale's time is left, on keep terms where the market covers keeping, else on forced terms).
//!
//! `maturityWindow` reads the firm's position (rivals.ts positionOf: its cash, its line's room, the equity its
//! contracts hold, its year's bills and the balloons' gaps). The firm's month may hand it a snapshot taken at
//! one fixed point (positionOf's window); `mat_pos` reads it fresh, as positionOf does on a state no month has
//! closed on.
use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::demand::money;
use super::econ::month_label;
use super::firmplans::PlanOpts;
use super::maturities::Town;
use super::seller::{self, SaleWhy};
use super::tables as T;
use super::why::{why, Ev};
use super::{appraise, bidround, dealview, firmbills, mark, mind, room, workout};

/// rivals.ts ltvAim: the leverage its mandate aims at (firmMind.ts CAPITAL rows).
pub fn ltv_aim(s: &GameState, r: &Rival) -> f64 { mind::mind_of(s, r).ltvTarget.0 }

/// rivals.ts execSellM: the months a sale takes (the premarket, a round, the contract's close).
pub fn exec_sell_m() -> f64 { T::PREMARKET_M + 1.0 + T::CONTRACT_CLOSE_M }

/// What maturityWindow reads of the firm's position (rivals.ts FirmPosition).
#[derive(Clone, Copy, Debug)]
pub struct MatPos { pub cash: f64, pub line: f64, pub committed: f64, pub uses12: f64, pub noi12: f64, pub all_gaps: f64 }

/// positionOf's read, fresh, for the fields maturityWindow uses. `all_gaps` sums the maturity deadlines' gaps in
/// the deadlines' order (slack, then date: the balloons by date, the rows' order on a tie).
pub fn mat_pos(s: &GameState, town: &Town, r: &Rival) -> MatPos {
    town.read(s, |lp, recs, _| {
        let b = firmbills::bills_of(s, lp, recs, r);
        let m = mind::mind_of(s, r);
        let mut dues: Vec<(f64, f64)> = Vec::new();
        for x in firmbills::rows_of(s, &r.id) {
            if !(x.balance.0 > 0.0) || !r.bbls.contains(&x.bbl) { continue; }
            let hard = r.extendedTo.as_ref().and_then(|e| e.get(&x.bbl)).map_or(x.maturityM.0, |v| v.0);
            // billsOf's gap, where it reads one (a balloon inside the window, on a deed it can resolve)
            let rec = if hard - s.month.0 <= T::REFI_LEAD_M { recs(&x.bbl) } else { None };
            let gap = match rec {
                Some(rec) => {
                    let a = mark::mark_asset(s, lp, r, &rec, true);
                    max(0.0, x.balance.0 - dealview::street_refi_proceeds(s, a.v, a.noi, m.ltvMax.0, None, None).principal)
                }
                None => 0.0,
            };
            dues.push((hard, gap));
        }
        // the deadlines' sort (slack, then hardM); every maturity's exec is the same, so its slack orders by date
        let sell = exec_sell_m();
        dues.sort_by(|a, b| {
            let d = (a.0 - s.month.0 - sell) - (b.0 - s.month.0 - sell);
            let d = if d != 0.0 && !d.is_nan() { d } else { a.0 - b.0 };
            if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal }
        });
        let mut all_gaps = 0.0;
        for d in &dues { all_gaps += d.1; }
        let aum = r.aum.map_or(0.0, |v| v.0);
        MatPos {
            cash: r.cash.0,
            line: max(0.0, workout::line_room(s, r, aum, b.noi12, r.markLand.map_or(0.0, |v| v.0))),
            committed: room::contracted_equity(s, recs, r, None),
            uses12: b.uses12, noi12: b.noi12, all_gaps,
        }
    })
}

/// rivals.ts stakeIn: whether a firm's move is news to you (you know the firm, or it is on your block or in your district).
fn stake_in(s: &GameState, town: &Town, rec: &ParcelRecord, firm_id: &str) -> bool {
    if s.street.as_ref().is_some_and(|m| m.get(firm_id).is_some()) { return true; }
    let bbls: Vec<String> = s.holdings.0.iter().map(|(b, _)| b.clone()).collect();
    for b in bbls {
        if let Some(mine) = town.rec(s, &b) { if mine.block == rec.block || mine.district == rec.district { return true; } }
    }
    false
}

struct Due { bbl: String, hard_m: f64, gap: f64 }

/// rivals.ts maturityWindow(s, parcels, r, own): the firm at `i`, its position `pos` (mat_pos, or the month's
/// snapshot). Adds every event deed to `own`.
pub fn maturity_window(s: &mut GameState, town: &Town, i: usize, own: &mut Vec<String>, pos: Option<MatPos>) {
    let month = s.month.0;
    let mut dues: Vec<Due> = Vec::new();
    {
        let r = &s.rivals[i];
        let ltv_max = mind::mind_of(s, r).ltvMax.0;
        for x in firmbills::rows_of(s, &r.id) {
            if !(x.balance.0 > 0.0) || x.heldBy.as_deref().is_some_and(|h| !h.is_empty()) || own.contains(&x.bbl) || !r.bbls.contains(&x.bbl) { continue; }
            let hard = r.extendedTo.as_ref().and_then(|e| e.get(&x.bbl)).map_or(x.maturityM.0, |v| v.0);
            if hard <= month || hard - month > T::REFI_LEAD_M || r.balloonSale.as_ref().is_some_and(|b| b.get(&x.bbl).is_some()) { continue; }
            let Some(rec) = town.rec(s, &x.bbl) else { continue };
            let gap = town.read(s, |lp, _, _| {
                let a = mark::mark_asset(s, lp, r, &rec, true);
                x.balance.0 - dealview::street_refi_proceeds(s, a.v, a.noi, ltv_max, None, None).principal
            });
            if gap > 0.0 { dues.push(Due { bbl: x.bbl.clone(), hard_m: hard, gap }); }
        }
    }
    if dues.is_empty() { return; }
    let pos = pos.unwrap_or_else(|| mat_pos(s, town, &s.rivals[i]));
    let reserve_ex = max(0.0, pos.uses12 - pos.all_gaps - pos.noi12);
    let avail = pos.cash + pos.line + workout::recallable(s, &s.rivals[i]) - pos.committed - reserve_ex;
    dues.sort_by(|a, b| {
        let d = a.hard_m - b.hard_m;
        if d != 0.0 && !d.is_nan() { return if d < 0.0 { std::cmp::Ordering::Less } else { std::cmp::Ordering::Greater }; }
        a.bbl.cmp(&b.bbl)
    });
    let mut covered = 0.0;
    let sell = exec_sell_m();
    for d in &dues {
        if covered + d.gap <= avail { covered += d.gap; continue; }
        let (bbl, hard_m) = (d.bbl.as_str(), d.hard_m);
        if s.holdings.get(bbl).is_some() || s.portfolios.as_deref().unwrap_or(&[]).iter().any(|p| p.bbls.iter().any(|b| b == bbl)) { continue; }
        // a building it is still putting up is its construction desk's business
        if s.developments.get(bbl).is_some() || s.cityJobs.as_deref().unwrap_or(&[]).iter().any(|j| j.bbl == bbl) { continue; }
        let Some(rec) = town.rec(s, bbl) else { continue };
        let li_at = s.listings.iter().position(|l| l.bbl == bbl);
        let rid = s.rivals[i].id.clone();
        if let Some(k) = li_at { if s.listings[k].sellerId.as_deref() != Some(rid.as_str()) { continue; } }
        own.push(bbl.to_string());
        let expires_m = hard_m - T::CONTRACT_CLOSE_M;
        if expires_m <= month { continue; }
        // the terms, read on the state as it stands
        let (v, forced, keep) = town.read(s, |lp, recs, lot_for| {
            let r = &s.rivals[i];
            let grade = mark::asset_grade(r, &rec);
            let lot = lot_for(&rec);
            let v = appraise::conveyed_value(s, lp, &rec, false, Some(grade));
            let forced = seller::seller_terms(s, lp, recs, r, &rec, bbl, v, SaleWhy::Forced, Some(grade), lot.as_ref());
            // A SALE'S TIME IS LEFT: it sells only where the market covers keeping it to the balloon
            let keep = if hard_m - month - sell > 0.0 && li_at.is_none() && v > 0.0 && !(forced.reserve > v) {
                let built = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
                let exit_px = if built {
                    let view = dealview::deal_view(s, lp, &rec, bbl, max(1.0, v), Some(grade), None, false, false, false, false);
                    Some(max(bidround::forced_sale_price(s, lp, recs, &rec, bbl, max(1.0, v), lot.as_ref()),
                        seller::short_sale_floor(s, r, &rec, bbl, v, view.as_ref().map(|w| w.noi_pre)).unwrap_or(0.0)))
                } else { None };
                let k = PlanOpts { income: true, end_m: Some(hard_m), exit_px, ..Default::default() };
                Some(seller::seller_terms_keeping(s, lp, recs, r, &rec, bbl, v, SaleWhy::Voluntary, Some(grade), Some(&k), lot.as_ref()))
            } else { None };
            (v, forced, keep)
        });
        let _ = v;
        if hard_m - month - sell > 0.0 {
            let Some(keep) = keep else { continue };
            if keep.reserve > v { continue; }
            let t = format!("{} is selling {} ahead of its loan's maturity in {}: a refinance would leave {} it cannot find",
                s.rivals[i].name, rec.address, month_label(hard_m), money(d.gap));
            list(s, town, i, &rec, bbl, keep.ask, keep.reserve, d.gap, hard_m, expires_m, t);
            continue;
        }
        // NO SALE'S TIME IS LEFT: it sells for anything that clears its loan
        if let Some(k) = li_at {
            // a listing of its own drops to forced terms in place (a seller under duress keeps its own)
            let li = &mut s.listings[k];
            if li.distress != Some(true) && (li.reserve.is_none_or(|x| x.0 > forced.reserve) || li.reason != Some(ListingReason::Maturity)) {
                li.reserve = Some(JsNum(li.reserve.map_or(forced.reserve, |x| crate::jsnum::min(x.0, forced.reserve))));
                li.ask = JsNum(crate::jsnum::min(li.ask.0, forced.ask));
                li.expiresM = JsNum(expires_m);
                li.reason = Some(ListingReason::Maturity);
            }
            continue;
        }
        let t = format!("{} must sell {}: its loan matures {} and a refinance would leave {} it cannot find",
            s.rivals[i].name, rec.address, month_label(hard_m), money(d.gap));
        list(s, town, i, &rec, bbl, forced.ask, forced.reserve, d.gap, hard_m, expires_m, t);
    }
}

/// maturityWindow's `list`: the listing, its cause, and the news where you have a stake.
#[allow(clippy::too_many_arguments)]
fn list(s: &mut GameState, town: &Town, i: usize, rec: &ParcelRecord, bbl: &str, ask: f64, reserve: f64, gap: f64, hard_m: f64, expires_m: f64, t: String) {
    let month = s.month.0;
    let (rid, name) = (s.rivals[i].id.clone(), s.rivals[i].name.clone());
    let held_m = month - s.rivals[i].heldSince.as_ref().and_then(|h| h.get(bbl)).map_or(s.rivals[i].bornM.0, |v| v.0);
    let mut n: JsMap<JsNum> = JsMap::new();
    n.set("ask", JsNum(ask)); n.set("heldM", JsNum(held_m)); n.set("gap", JsNum(round(gap)));
    let mut e = Ev::new("market.list", t);
    e.a = Some(WhyEventA::Rival); e.aid = Some(rid.clone()); e.name = Some(name.clone()); e.bbl = Some(bbl.to_string()); e.n = Some(n);
    let why_id = why(s, e, &[]);
    let mut li: Listing = serde_json::from_value(serde_json::json!({ "bbl": bbl, "ask": 0, "listedM": 0, "expiresM": 0 })).expect("a listing");
    li.ask = JsNum(ask); li.reserve = Some(JsNum(reserve)); li.whyId = Some(JsNum(why_id)); li.listedM = JsNum(month); li.expiresM = JsNum(expires_m);
    li.sellerId = Some(rid.clone()); li.reason = Some(ListingReason::Maturity);
    s.listings.push(li);
    // A routine listing is news only where you have a stake (stakeIn).
    if stake_in(s, town, rec, &rid) {
        let text = format!("{} has put {} on the market ahead of its loan's maturity in {}: a refinance would leave {} it cannot find.",
            name, rec.address, month_label(hard_m), money(gap));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Deal, text, bbl: None, why: None, lease: None });
    }
}

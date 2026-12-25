//! A FIRM'S QUIET SALES (rivals.ts and firmDeals.ts step 5 PR12c / 6.10; RUST_PORT_PLAN.md phase 3 item 6).
//!
//! A firm that must sell rings one buyer privately (firmDeals.ts openQuiet), on the one rulebook: the buyer's
//! book and move (firmBook, firmMove, readOpening, finalOffer) against the seller's answer (negotiation.ts
//! sellerAnswer). Around it: the deeds already in quiet talks (rivals.ts quietTalkBbls), the news of a quiet
//! sale near you (quietSoldNews, stakeIn), a build-to-sell mind's sale event (sellerEvent), and a willing
//! seller's listing (listVoluntary). tickRivals (the firms session) calls these.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::lots::{self, TownSnap};
use super::negotiation::{self as N, BuyerBook};
use super::tables as T;
use super::value::LandPx;

// ---------------------------------------------------------------- the buyer's book and move (firmDeals.ts)

/// firmDeals.ts firmBook. `top`, `rivals`, `fin` and `line` as TS leaves them out when absent (or zero).
#[allow(clippy::too_many_arguments)]
pub fn firm_book(w: f64, rho_f: f64, b0: f64, t0: f64, tb: f64, t_end: f64, h: f64, top: Option<f64>, rivals: Option<f64>, fin: bool, line: Option<N::Line>) -> BuyerBook {
    BuyerBook { w, rho_f, b0, t0, tb: min(tb, t_end), h, top, rivals: rivals.filter(|r| *r != 0.0 && !r.is_nan()), seller: None, alt: None, fin, line }
}

/// firmDeals.ts FirmMove.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum FirmMove { Offer { price: f64, accept: bool }, Walk(&'static str) }

/// firmDeals.ts firmMove: the firm's move on its line this month. `a` the seller's word, `standing_bid` its own
/// offer on the table, `rival` (its sealed bid, its number today) when another firm is in the room.
pub fn firm_move(bk: &BuyerBook, t: f64, a: Option<f64>, standing_bid: Option<f64>, t_end: f64, rival: Option<(f64, f64)>) -> FirmMove {
    let floor = min(standing_bid.unwrap_or(0.0), bk.w);
    if let (Some((sealed, rw)), Some(a)) = (rival, a) {
        if a <= rw {
            let px = max(floor, min(max(a, sealed), rw));
            return FirmMove::Offer { price: if N::tick_down(px) >= floor { N::tick_down(px) } else { floor }, accept: false };
        }
    }
    let Some(a) = a else {
        let px = if t <= bk.t0 { N::bid_at(bk, t) } else { max(floor, N::bid_at(bk, t + 1.0)) };
        return FirmMove::Offer { price: px, accept: false };
    };
    let fin_bk;
    let use_bk = if t >= t_end { fin_bk = BuyerBook { fin: true, ..bk.clone() }; &fin_bk } else { bk };
    let (kind, price, _, why) = N::buyer_answer(use_bk, t, a, false);
    match kind {
        "accept" => FirmMove::Offer { price: a, accept: true },
        "walk" if why == "pursuit" => FirmMove::Walk("pursuit"),
        "counter" => FirmMove::Offer { price: max(floor, price), accept: false },
        _ => FirmMove::Offer { price: max(floor, N::tick_down(min(bk.w, bk.top.unwrap_or(bk.w)))), accept: false },
    }
}

/// firmDeals.ts readOpening: the opening on a read of the seller's floor held with credibility Z.
pub fn read_opening(w: f64, rhat: f64, z: f64) -> f64 {
    let sigma = T::VALUATION_SD * max(0.0, 1.0 - z).sqrt();
    if sigma > 0.0 { N::posted_opening(w, rhat, sigma) } else { N::tick_down(min(w, rhat)) }
}
/// firmDeals.ts finalOffer: the firm's final offer is its limit.
pub fn final_offer(w: f64) -> f64 { w }

fn firm_party(id: &str) -> serde_json::Value { serde_json::json!({ "k": "firm", "id": id }) }

// ---------------------------------------------------------------- the quiet route

/// rivals.ts quietTalkBbls: the deeds in open quiet talks with a buyer, in the register's order.
pub(super) fn quiet_talk_bbls(s: &GameState) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    if let Some(negs) = s.negs.as_ref() {
        for (_, n) in negs.0.iter() {
            if n.via == NegotiationVia::Quiet && n.state == NegotiationState::Open && !out.contains(&n.bbl) { out.push(n.bbl.clone()); }
        }
    }
    out
}

/// rivals.ts stakeIn: you have a stake near this deed (a firm you know sells it, or a deed of yours on its block
/// or in its district).
pub(super) fn stake_in(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, rec: &ParcelRecord, firm_id: Option<&str>) -> bool {
    if let Some(f) = firm_id { if s.street.as_ref().is_some_and(|m| m.get(f).is_some()) { return true; } }
    let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
    for b in &keys {
        if let Some(mine) = lots::resolve_rec(p, s, snap, b) { if mine.block == rec.block || mine.district == rec.district { return true; } }
    }
    false
}

/// rivals.ts quietSoldNews: a quiet sale near you is news whenever it happens.
pub(super) fn quiet_sold_news(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, seller: usize, rec: &ParcelRecord, buyer: usize) {
    if !stake_in(s, p, snap, rec, Some(&s.rivals[seller].id.clone())) { return; }
    let (q, text) = (s.month, format!("{} sold {} to {} off market.", s.rivals[seller].name, rec.address, s.rivals[buyer].name));
    s.news.insert(0, NewsItem { q, kind: NewsItemKind::from_js("deal").unwrap(), text, bbl: None, why: None, lease: None });
}

/// rivals.ts sellerEvent: a build-to-sell mind's deed is an event once its planned hold is up, or once it is
/// delivered and let, and not reviewed since.
pub(super) fn seller_event(s: &mut GameState, p: &JsMap<ParcelRecord>, ri: usize, hold_years: Option<f64>, rec: &ParcelRecord, bbl: &str) -> bool {
    let r = &s.rivals[ri];
    let last = r.lastReviewM.as_ref().and_then(|x| x.get(bbl)).map_or(f64::NEG_INFINITY, |v| v.0);
    let since = r.heldSince.as_ref().and_then(|x| x.get(bbl)).map_or(r.bornM.0, |v| v.0);
    if let Some(hy) = hold_years {
        if s.month.0 - since >= 12.0 * hy && last < since + 12.0 * hy { return true; }
    }
    let Some(del) = r.deliveredM.as_ref().and_then(|x| x.get(bbl)).map(|v| v.0) else { return false };
    if last >= del { return false; }
    let grade = super::mark::asset_grade(s, r, rec);
    let cidx = super::mark::deed_cond_idx(s, r, rec);
    let appr = super::planning::market_appraisal(s, p, rec, bbl, Some(grade));
    let mk = super::land::market_kept(&s.econ);
    let lp = LandPx::new(&s.econ, mk.as_deref());
    // read for its letting gap only: no desk is asked (dealView noLoan)
    match super::dealview::deal_view(s, &lp, rec, bbl, max(1.0, appr), Some(grade), Some(cidx), false, false, true, false) {
        Some(v) => !(v.vac_gap.unwrap_or(0.0) > 0.0),
        None => false,
    }
}

/// rivals.ts listVoluntary: a willing seller's listing, one listing term on its seller's clock.
pub(crate) fn list_voluntary(s: &mut GameState, ri: usize, bbl: &str, reserve: f64, ask: f64, why_id: Option<f64>) {
    let mut li: Listing = serde_json::from_value(serde_json::json!({
        "bbl": bbl, "ask": ask, "reserve": reserve, "listedM": s.month.0, "expiresM": s.month.0 + T::LISTING_TERM_M,
        "sellerId": s.rivals[ri].id, "reason": "voluntary",
    })).expect("listing");
    // a NaN term is kept as TypeScript keeps it (json! writes it as null, which reads as no reserve)
    li.ask = JsNum(ask); li.reserve = Some(JsNum(reserve));
    li.whyId = why_id.map(JsNum);
    super::firmops::on_seller_clock(s, &mut li);
    if super::tapetalk::sells_on_plan(&li, true) { super::tapetalk::ask_on_plan(&mut li, s.month.0, ask, ask); }
    s.listings.push(li);
}

/// firmDeals.ts openQuiet's answer.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Quiet { Sold { buyer: usize, price: f64 }, Open, Fell }

/// firmDeals.ts openQuiet: a forced seller rings its top bidder privately. `f` its floor (what the open tape
/// would fetch), `a0` its ask, `t_end` its deadline; `top` the buyer's bid (its firm, its number, its purse).
#[allow(clippy::too_many_arguments)]
pub(super) fn open_quiet(s: &mut GameState, p: &JsMap<ParcelRecord>, seller: usize, rec: &ParcelRecord, bbl: &str, f: f64, a0: f64, t_end: f64,
    top: (usize, f64, Option<f64>), reason: &str, why_id: Option<f64>, memo: &mut super::firmend::StreetMemo) -> Quiet {
    let t = s.month.0;
    let ri = top.0;
    let a0 = max(a0, N::tick_up(f));
    let (rho, rho_s, w, b0, tb, p_fail) = {
        let st: &GameState = s;
        let mk = super::land::market_of(&st.econ);
        let lp = LandPx::new(&st.econ, mk.as_ref());
        let g = super::flats::grade_of(st, rec);
        let rho = super::sellerread::own_read_of(st, &lp, &st.rivals[ri], rec, bbl, a0, Some(g), None, None);
        let rho_s = super::sellerread::own_read_of(st, &lp, &st.rivals[seller], rec, bbl, a0, Some(g), None, None);
        let w = super::firmdeals::firm_w(top.1, top.2);
        if !(w > 0.0) || !(rho > 0.0) { return Quiet::Fell; }
        let (c, z) = super::firmdeals::concession_read(st, &N::party_key("firm", Some(&st.rivals[seller].id)));
        let b0 = min(a0, read_opening(w, min(a0 * crate::fmath::exp(-c.unwrap_or(0.0)), rho), z));
        let tb = min(super::firmdeals::chase_ends(st, &st.rivals[ri], t), t_end);
        (rho, rho_s, w, b0, tb, super::seller::p_fail(st, &N::party_key("firm", Some(&st.rivals[ri].id))))
    };
    let topv = final_offer(w);
    let mv = firm_move(&firm_book(w, rho, b0, t, tb, t_end, 0.0, Some(topv), None, false, None), t, Some(a0), None, t_end, None);
    let bid = match mv { FirmMove::Offer { price, .. } if price > 0.0 => price, _ => return Quiet::Fell };
    let id = N::neg_id(bbl, &N::party_key("firm", Some(&s.rivals[ri].id)));
    let book = N::SellerBook { a0, t0: t, t_end, f, rho: rho_s, wait: None };
    let (moves, _) = N::seller_answer(&book, t, &[N::StandingBid { id: id.clone(), price: bid, p_fail: Some(p_fail), deposit: Some(round(bid * T::PSA_DEPOSIT_PCT)), ..Default::default() }]);
    let Some(m) = moves.first().cloned() else { return Quiet::Fell };
    if m.kind == "accept" {
        return match super::buying::rival_buys(s, p, rec, m.price, Some(ri), None, true, None, false, memo) {
            Some(b) => Quiet::Sold { buyer: b, price: m.price },
            None => Quiet::Fell,
        };
    }
    let l = N::seller_walk_away(f, None);
    let mut seller_offer = serde_json::json!({ "m": t, "by": "seller", "price": m.price });
    if m.fin { seller_offer["final"] = true.into(); }
    let mut exit = serde_json::json!({ "reason": reason });
    if let Some(w) = why_id { exit["whyId"] = w.into(); }
    let n: Negotiation = serde_json::from_value(serde_json::json!({
        "id": id, "bbl": bbl, "via": "quiet", "buyer": firm_party(&s.rivals[ri].id), "seller": firm_party(&s.rivals[seller].id),
        "openedM": t, "t0": t, "T": t_end, "clock": "fund", "A0": a0,
        "offers": [{ "m": t, "by": "buyer", "price": bid }, seller_offer],
        "state": "open",
        "priv": { "F": f, "L": l, "G": N::seller_target(l, rho_s), "W": w, "Tb": tb, "rho": round(rho), "b0": b0 },
        "exit": exit,
    })).expect("negotiation");
    s.negs.get_or_insert_with(JsMap::new).set(&id, n);
    Quiet::Open
}

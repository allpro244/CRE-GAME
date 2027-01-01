// The firm deals that are not on the tape (firmDeals.ts tickOffTape, step 5 PR12a/12c): each open approach and
// quiet talk moves, the desks make their new calls (deskcalls.rs), each owner answers the offers on its deed,
// the accepts are settled against each firm's places and equity (settle) and closed, and the owners name their
// numbers on the deeds not sold. Mutates the talks, the firms' doors and named asks, the deeds and the news.

use std::collections::HashSet;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::deskcalls::{self, DeskCall};
use super::maturities::Town;
use super::negotiation::{self as N, StandingBid};
use super::tapetalk::firm_neg_id;
use super::quiet::{firm_book, firm_move, read_opening, final_offer, list_voluntary, FirmMove};
use super::tables as T;
use super::{brokercalls, firmdeals, firmplans, lanes, lots, room};

type P = JsMap<ParcelRecord>;

fn party_k(v: &serde_json::Value) -> &str { v.get("k").and_then(|x| x.as_str()).unwrap_or("") }
fn party_id(v: &serde_json::Value) -> Option<String> { v.get("id").and_then(|x| x.as_str()).map(String::from) }
fn party_key_of(v: &serde_json::Value) -> String { N::party_key(party_k(v), party_id(v).as_deref()) }
fn rival_by_id(s: &GameState, id: &str) -> Option<usize> { s.rivals.iter().position(|r| r.id == id) }
fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
fn neg<'a>(s: &'a GameState, id: &str) -> Option<&'a Negotiation> { s.negs.as_ref().and_then(|m| m.get(id)) }
fn neg_mut<'a>(s: &'a mut GameState, id: &str) -> Option<&'a mut Negotiation> { s.negs.as_mut().and_then(|m| m.get_mut(id)) }
fn rec_of(s: &GameState, p: &P, bbl: &str) -> Option<ParcelRecord> { lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl) }
fn holder(s: &GameState, p: &P, bbl: &str) -> Option<Holder> { let mut snap = lots::TownSnap::new(s, p); super::owners::holder_of(s, p, &mut snap, bbl) }

/// negotiation.ts standing: a side's last offer.
pub fn standing(n: &Negotiation, by: NegOfferBy) -> Option<&NegOffer> { n.offers.iter().rev().find(|o| o.by == by) }
fn standing_price(n: &Negotiation, by: NegOfferBy) -> Option<f64> { standing(n, by).map(|o| o.price.0) }
fn ask_m(n: &Negotiation) -> f64 { standing(n, NegOfferBy::Seller).map_or(n.openedM.0, |o| o.m.0) }

/// firmDeals.ts postStanding: a side's standing offer replaces its last one; one a side a month.
pub fn post_standing(n: &mut Negotiation, m: f64, by: NegOfferBy, price: f64, fin: bool) -> bool {
    if n.state != NegotiationState::Open || !(price > 0.0) || !price.is_finite() { return false; }
    if standing(n, by).is_some_and(|o| o.m.0 == m) { return false; }
    n.offers.retain(|x| x.by != by);
    n.offers.push(NegOffer { m: JsNum(m), by, price: JsNum(price), r#final: if fin { Some(true) } else { None }, terms: None });
    true
}

/// firmDeals.ts Accept: one firm's accepted deal awaiting the settle.
#[derive(Clone, Debug)]
pub struct Accept { pub firm_id: String, pub key: String, pub price: f64, pub surplus: f64, pub equity: f64 }

/// firmDeals.ts settle: each firm keeps its accepts by surplus while it has places and equity; a deed whose
/// accept was dropped is answered again without that firm (`rerun`: the deeds of a pass, by key, and the accepts they come
/// to in that order), until nothing drops. `out` gathers the
/// firm|deed pairs dropped. Returns (the kept, in deed order; the dropped, in the order dropped).
pub fn settle(acc: Vec<Accept>, cap_of: &mut dyn FnMut(&str) -> (f64, f64), out: &mut HashSet<String>, rerun: &mut dyn FnMut(&[String], &HashSet<String>) -> Vec<Accept>) -> (Vec<Accept>, Vec<Accept>) {
    let mut cur = acc;
    let mut dropped: Vec<Accept> = Vec::new();
    for _ in 0..10_000 {
        let mut firms: Vec<String> = Vec::new();
        for a in &cur { if !firms.contains(&a.firm_id) { firms.push(a.firm_id.clone()); } }
        let mut drop: Vec<usize> = Vec::new();
        for id in &firms {
            let mut list: Vec<usize> = (0..cur.len()).filter(|&k| &cur[k].firm_id == id).collect();
            super::firmops::js_sort_by(&mut list, |&x, &y| {
                let d = cur[y].surplus - cur[x].surplus;
                if d != 0.0 && !d.is_nan() { d } else if cur[x].key < cur[y].key { -1.0 } else if cur[x].key > cur[y].key { 1.0 } else { 0.0 }
            });
            let (k, eqc) = cap_of(id);
            let (mut kept, mut eq) = (0.0, 0.0);
            for &a in &list { if kept < k && eq + cur[a].equity <= eqc { kept += 1.0; eq += cur[a].equity; } else { drop.push(a); } }
        }
        if drop.is_empty() { break; }
        for &d in &drop { out.insert(format!("{}|{}", cur[d].firm_id, cur[d].key)); dropped.push(cur[d].clone()); }
        let mut keys: Vec<String> = drop.iter().map(|&d| cur[d].key.clone()).collect();
        keys.sort(); keys.dedup();
        let mut next: Vec<Accept> = Vec::new();
        for (k, a) in cur.into_iter().enumerate() { if !drop.contains(&k) { next.push(a); } }
        cur = next;
        cur.extend(rerun(&keys, out));
    }
    super::firmops::js_sort_by(&mut cur, |x, y| if x.key < y.key { -1.0 } else if x.key > y.key { 1.0 } else { 0.0 });
    (cur, dropped)
}

/// A firm's places for a deal and the equity it has for one (settle's capOf).
pub(super) fn cap_of(s: &GameState, p: &P, lp: &super::value::LandPx, recs: room::Recs, id: &str) -> (f64, f64) {
    // (a private owner has the money it has put by, and nobody's time to count)
    if let Some(who) = super::privatebuyers::of_key(id) { return (f64::INFINITY, super::owners::holder_by_id(s, p, who).map_or(0.0, |h| super::privatebuyers::free(s, &h, None))); }
    let r = &s.rivals[rival_by_id(s, id).unwrap()];
    (room::deal_room(s, r, None, None), room::equity_room(s, lp, recs, r, None))
}
/// cap_of for every firm of these accepts, on one town, shared out over the cores: settle asks each of them before it has
/// any deed answered again. (A firm only an answer again brings in is read when it is asked for.)
pub(super) fn caps_of(s: &GameState, p: &P, acc: &[Accept]) -> Vec<(String, (f64, f64))> {
    let mut firms: Vec<&str> = Vec::new();
    for a in acc { if !firms.contains(&a.firm_id.as_str()) { firms.push(&a.firm_id); } }
    let caps = Town::new(s, p).read(s, |lp, recs, _| lanes::read(s, lp, recs, firms.len(), 4, |lp, recs, k| cap_of(s, p, lp, recs, firms[k])));
    firms.into_iter().map(String::from).zip(caps).collect()
}

/// propmarket.ts equityNeed on firmDeals.ts chequeView: the equity a firm puts up to close at `price` (the
/// building's deal view, or for dirt the land desk's advance); the price where the lender reads nothing.
pub fn equity_need(s: &GameState, rec: &ParcelRecord, bbl: &str, r: &Rival, price: f64) -> f64 {
    let m = super::land::market_kept(&s.econ);
    equity_need_at(s, &super::value::LandPx::new(&s.econ, m.as_deref()), rec, bbl, r, price)
}
/// equity_need on the market's land prices.
pub(super) fn equity_need_at(s: &GameState, lp: &super::value::LandPx, rec: &ParcelRecord, bbl: &str, r: &Rival, price: f64) -> f64 {
    let cheque: Option<(f64, f64)> = if !(price > 0.0) { None } else if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 {
        super::dealview::deal_view(s, lp, rec, bbl, price, None, None, false, false, false, false).map(|v| (v.debt_a, v.debt_cap))
    } else {
        let land = super::dealview::street_refi_proceeds(s, price, 0.0, 0.95, None, None);
        Some((land.principal / price, f64::INFINITY))
    };
    let Some((debt_a, debt_cap)) = cheque else { return price };
    room::equity_on(s, price, min(debt_a, room::borrows(s, r).on_new(price)), debt_cap)
}

/// firmDeals.ts walkToday on limitToday: W today, on a deed that is not yours (its default view reads the state alone).
fn walk_today_of(s: &GameState, lp: &super::value::LandPx, recs: room::Recs, ri: usize, rec: &ParcelRecord, bbl: &str, reference: f64) -> f64 {
    let r = &s.rivals[ri];
    let view = if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { None } else { firmplans::market_view(s, lp, rec) };
    let lot = lp.on().1.and_then(|mk| firmplans::lot_of(s, rec, mk));
    let lim = firmdeals::limit_today(s, lp, recs, r, rec, view.as_ref(), lot.as_ref());
    firmdeals::walk_today(s, lp, recs, r, rec, bbl, lim, reference, false)
}

/// firmDeals.ts ownerRead: the posted-price optimum against an owner, on its read of the owner's floor.
fn owner_read(s: &GameState, holder_id: &str, w: f64, ask: Option<f64>, rho_f: f64) -> f64 {
    let (c, z) = firmdeals::concession_read(s, &format!("holder:{holder_id}"));
    let rhat = match ask { Some(a) => min(rho_f, match c { Some(c) => a * crate::fmath::exp(-c), None => a / (1.0 + T::OWNER_ROOM) }), None => rho_f };
    read_opening(w, rhat, z)
}

/// firmDeals.ts endTalk. `door`: the firm's door on the deed shuts to its next planning year, and it keeps the
/// owner's named number.
pub fn end_talk(s: &mut GameState, id: &str, state: NegotiationState, why: Option<NegotiationWhy>, door: bool) {
    let Some(n) = neg_mut(s, id) else { return };
    n.state = state;
    n.why = why;
    if !door { return; }
    let n = n.clone();
    let Some(ri) = party_id(&n.buyer).and_then(|b| rival_by_id(s, &b)) else { return };
    let until = firmdeals::chase_ends(s, &s.rivals[ri], n.openedM.0);
    s.rivals[ri].doors.get_or_insert_with(JsMap::new).set(&n.bbl, JsNum(until));
    let named = if n.via == NegotiationVia::Approach && party_k(&n.seller) == "holder" { standing_price(&n, NegOfferBy::Seller) } else { None };
    if let Some(x) = named { if x > 0.0 { s.rivals[ri].namedAsk.get_or_insert_with(JsMap::new).set(&n.bbl, JsNum(x)); } }
}

/// firmDeals.ts toListingTalk: an approach on a deed that has listed goes onto the tape in place.
fn to_listing_talk(s: &mut GameState, id: &str, li: &Listing) {
    let month = s.month.0;
    let n = neg_mut(s, id).unwrap();
    n.via = NegotiationVia::Listing;
    n.clock = match li.clock { Some(c) => serde_json::from_value(serde_json::to_value(c).unwrap()).unwrap(), None => NegotiationClock::Listing };
    n.t0 = JsNum(month);
    n.A0 = li.ask;
    n.T = JsNum(max(month, li.expiresM.0 - 1.0));
    if let Some(sid) = &li.sellerId { n.seller = serde_json::json!({ "k": "firm", "id": sid }); }
    else if let Some(rf) = &li.receiverFor { n.seller = serde_json::json!({ "k": "lender", "id": rf }); }
    n.offers.retain(|o| o.by == NegOfferBy::Buyer);
}

/// What a month does to an open approach: let go, onto the tape (the listing's place), over (its state, why, whether the
/// door shuts), left for the month, or worked at W to the firm's next offer (or it walks, and why).
enum Service { LetGo, Listed(usize), Over(NegotiationState, Option<NegotiationWhy>, bool), Wait, Worked(f64, Result<f64, Option<NegotiationWhy>>) }

/// firmDeals.ts serviceApproach: one month of an open approach, the firm's side, read and not yet written.
fn service_of(s: &GameState, p: &P, lp: &super::value::LandPx, recs: room::Recs, id: &str) -> Service {
    use Service::*;
    let t = s.month.0;
    let n = neg(s, id).unwrap();
    let bbl = n.bbl.as_str();
    let ri = party_id(&n.buyer).and_then(|b| rival_by_id(s, &b));
    let (Some(ri), Some(pv)) = (ri.filter(|&i| s.rivals[i].failedM.is_none()), n.r#priv.as_ref()) else { return LetGo };
    if let Some(li) = s.listings.iter().position(|l| l.bbl == bbl) { return Listed(li); }
    let rec = recs(bbl);
    let held = rec.as_ref().and_then(|rec| super::owners::holder_of_rec(s, p, bbl, rec));
    let (Some(rec), Some(held)) = (rec, held.filter(|h| !deskcalls::owner_firm(s, bbl) && Some(&h.id) == party_id(&n.seller).as_ref())) else { return Over(NegotiationState::SoldElsewhere, None, false) };
    if s.holderExit.as_ref().and_then(|m| m.get(&held.id)).map_or(f64::NEG_INFINITY, |v| v.0) >= n.openedM.0 { return Over(NegotiationState::Expired, Some(NegotiationWhy::Situation), false); }
    if t > ask_m(n) + T::CLOSE_WINDOW_M - 1.0 { return Over(NegotiationState::Expired, None, true); }
    if room::buys_no_more(s, &s.rivals[ri]) { return Over(NegotiationState::Walked, Some(NegotiationWhy::Situation), false); }
    if room::deal_room(s, &s.rivals[ri], Some(bbl), None) <= 0.0 { return Wait; }
    let b0 = pv.b0.map_or(0.0, |v| v.0);
    let a = standing_price(n, NegOfferBy::Seller);
    let sb = standing_price(n, NegOfferBy::Buyer);
    let w = walk_today_of(s, lp, recs, ri, &rec, bbl, a.or(sb).unwrap_or(b0));
    let rho = pv.rho.map_or(0.0, |v| v.0);
    let top = if w > 0.0 && rho > 0.0 { owner_read(s, &held.id, w, a, rho) } else { w };
    let bk = firm_book(w, rho, b0, n.t0.0, pv.Tb.map_or(t, |v| v.0), n.T.0, 0.0, Some(top), None, false, None);
    let mv = firm_move(&bk, t, a, sb, n.T.0, None);
    if !(w > 0.0) || matches!(mv, FirmMove::Offer { price, .. } if !(price > 0.0)) { return Worked(w, Err(Some(NegotiationWhy::PastLimit))); }
    Worked(w, match mv { FirmMove::Walk(why) => Err(serde_json::from_value(serde_json::json!(why)).ok()), FirmMove::Offer { price, .. } => Ok(price) })
}

/// The month's open approaches. What one writes is its own talk and its firm's door and named ask, and none of them
/// reads another's talk or a door: all are read first, shared out over the cores, then written in their order.
fn service_approaches(s: &mut GameState, p: &P, ids: &[String]) {
    if ids.is_empty() { return; }
    let t = s.month.0;
    let moves = {
        let (s, _books, town) = (&*s, room::room_memo_scope(), Town::new(s, p));
        town.read(s, |lp, recs, _| lanes::read(s, lp, recs, ids.len(), 1, |lp, recs, k| service_of(s, p, lp, recs, &ids[k])))
    };
    for (id, mv) in ids.iter().zip(moves) {
        match mv {
            Service::LetGo => { s.negs.as_mut().unwrap().remove(id); }
            Service::Listed(i) => { let li = s.listings[i].clone(); to_listing_talk(s, id, &li); }
            Service::Over(state, why, door) => end_talk(s, id, state, why, door),
            Service::Wait => {}
            Service::Worked(w, mv) => {
                neg_mut(s, id).unwrap().r#priv.as_mut().unwrap().W = Some(JsNum(w));
                match mv {
                    Err(why) => end_talk(s, id, NegotiationState::Walked, why, true),
                    Ok(price) => { post_standing(neg_mut(s, id).unwrap(), t, NegOfferBy::Buyer, price, false); }
                }
            }
        }
    }
}

/// The terms a firm opens on.
struct Opening { w: f64, rho: f64, tb: f64, b0: f64, price: f64 }

/// A desk's opening on the owner's answer; None where it has no number to open on.
fn opening_of(s: &GameState, lp: &super::value::LandPx, recs: room::Recs, c: &DeskCall, ans: &deskcalls::OwnerAnswer) -> Option<Opening> {
    let (r, t, ask) = (&s.rivals[c.r], s.month.0, ans.ask);
    let w = firmdeals::walk_today(s, lp, recs, r, &c.rec, &c.rec.bbl, (c.max, c.keep), ans.value, false);
    let rho = super::sellerread::own_read_of(s, lp, r, &c.rec, &c.rec.bbl, ask.unwrap_or(ans.value), Some(super::flats::grade_of(s, &c.rec)), None, None);
    if !(w > 0.0) || !(rho > 0.0) { return None; }
    let tb = min(firmdeals::chase_ends(s, r, t), t + T::CLOSE_WINDOW_M - 1.0);
    let open = owner_read(s, &c.held.id, w, ask, rho);
    let b0 = match ask { Some(a) => min(a, open), None => open };
    if !(b0 > 0.0) { return None; }
    match firm_move(&firm_book(w, rho, b0, t, tb, f64::INFINITY, 0.0, Some(open), None, false, None), t, ask, None, f64::INFINITY, None) {
        FirmMove::Offer { price, .. } if price > 0.0 => Some(Opening { w, rho, tb, b0, price }),
        _ => None,
    }
}

/// The month's new calls. An owner's answer and a firm's opening read no talk, door or
/// named ask, which is all that an opened approach writes: every owner answers, in the calls' order, then the openings
/// are read, shared out over the cores, then written in that order.
fn open_approaches(s: &mut GameState, p: &P, calls: &[DeskCall]) {
    if calls.is_empty() { return; }
    let asked: Vec<_> = calls.iter().map(|c| (&c.rec, Some(&c.held), c.r)).collect();
    let answers = deskcalls::owners_answer(s, p, &asked);
    let openings = {
        let (s, _books, town) = (&*s, room::room_memo_scope(), Town::new(s, p));
        town.read(s, |lp, recs, _| lanes::read(s, lp, recs, calls.len(), 2, |lp, recs, k| answers[k].as_ref().and_then(|ans| opening_of(s, lp, recs, &calls[k], ans))))
    };
    for ((c, ans), open) in calls.iter().zip(&answers).zip(openings) { open_approach(s, c, ans.as_ref().zip(open)); }
}

/// firmDeals.ts openApproach: a desk's call opens a talk, on the owner's answer (deskcalls.rs ownerAnswersCall), or
/// shuts its door on the deed.
fn open_approach(s: &mut GameState, c: &DeskCall, on: Option<(&deskcalls::OwnerAnswer, Opening)>) {
    let (ri, t, bbl) = (c.r, s.month.0, c.rec.bbl.clone());
    let Some((ans, Opening { w, rho: rho_f, tb, b0, price })) = on else {
        let until = firmdeals::chase_ends(s, &s.rivals[ri], t);
        s.rivals[ri].doors.get_or_insert_with(JsMap::new).set(&bbl, JsNum(until));
        return;
    };
    let ask = ans.ask;
    let rid = s.rivals[ri].id.clone();
    let id = firm_neg_id(&bbl, &rid);
    let offer = |by, price| NegOffer { m: JsNum(t), by, price: JsNum(price), r#final: None, terms: None };
    let f = JsNum(ans.reserve);
    let n = Negotiation {
        id: id.clone(), bbl, via: NegotiationVia::Approach, buyer: super::tapetalk::firm_party(&rid), seller: serde_json::json!({ "k": "holder", "id": c.held.id }),
        openedM: JsNum(t), t0: JsNum(t), T: JsNum(f64::INFINITY), clock: NegotiationClock::Owner, A0: JsNum(ask.unwrap_or(0.0)),
        offers: ask.map(|a| offer(NegOfferBy::Seller, a)).into_iter().chain([offer(NegOfferBy::Buyer, price)]).collect(),
        state: NegotiationState::Open, why: None, psa: None, exit: None, calledM: None,
        r#priv: Some(NegotiationPriv { F: f, L: f, G: f, W: Some(JsNum(w)), Tb: Some(JsNum(tb)), rho: Some(JsNum(rho_f)), b0: Some(JsNum(b0)) }),
    };
    s.negs.get_or_insert_with(JsMap::new).set(&id, n);
}

// Built after the last call opens. A closing can end talks, so keep keys
// only and re-read the current terms and status for every answer. BTreeMap
// visits deeds in the same order as the former sorted, deduplicated list.
type Approaches = std::collections::BTreeMap<String, Vec<String>>;

/// firmDeals.ts deedBids: the owner's view of one deed's offers this month, each firm's with its own floor.
fn deed_bids(s: &GameState, approaches: &Approaches, bbl: &str, out: &HashSet<String>) -> Vec<StandingBid> {
    let t = s.month.0;
    let mut bids: Vec<StandingBid> = Vec::new();
    for key in approaches.get(bbl).into_iter().flatten() {
        let Some(n) = neg(s, key) else { continue };
        if n.bbl != bbl || n.via != NegotiationVia::Approach || party_k(&n.buyer) != "firm" || n.state != NegotiationState::Open || n.r#priv.is_none() { continue; }
        if out.contains(&format!("{}|{}", party_id(&n.buyer).unwrap_or_default(), bbl)) { continue; }
        let Some(b) = standing(n, NegOfferBy::Buyer) else { continue };
        if b.m.0 != t { continue; }
        let f = n.r#priv.as_ref().unwrap().F.0;
        bids.push(StandingBid {
            id: n.id.clone(), price: b.price.0, p_fail: Some(super::seller::p_fail(s, &party_key_of(&n.buyer))), deposit: Some(round(b.price.0 * T::PSA_DEPOSIT_PCT)),
            f: Some(f), ask: Some(standing_price(n, NegOfferBy::Seller)), name_at: Some(round(f * (1.0 + T::OWNER_ROOM) / 1000.0) * 1000.0), ..Default::default()
        });
    }
    bids.sort_by(|x, y| x.id.cmp(&y.id));
    bids
}

/// firmDeals.ts playerCover: the player's live approach bid on the deed.
fn player_cover(s: &GameState, bbl: &str) -> f64 {
    let a = s.approaches.get(bbl);
    if brokercalls::approach_live(a, s.month.0) { a.unwrap().lastBid.map_or(0.0, |v| v.0) } else { 0.0 }
}

fn answer(s: &GameState, approaches: &Approaches, bbl: &str, out: &HashSet<String>) -> Vec<N::Move> {
    let bids = deed_bids(s, approaches, bbl, out);
    N::owner_answer(0.0, None, 0.0, T::OWNER_ROOM, Some(player_cover(s, bbl)), &bids)
}

fn accept_of(s: &GameState, p: &P, approaches: &Approaches, bbl: &str, out: &HashSet<String>) -> Option<Accept> { Town::new(s, p).read(s, |lp, recs, _| accept_on(s, lp, recs, approaches, bbl, out)) }
/// accept_of on a town being read.
fn accept_on(s: &GameState, lp: &super::value::LandPx, recs: room::Recs, approaches: &Approaches, bbl: &str, out: &HashSet<String>) -> Option<Accept> {
    if super::firmreview::under_contract(s, bbl).is_some() { return None; }
    let moves = answer(s, approaches, bbl, out);
    let m = moves.iter().find(|x| x.kind == "accept")?;
    let n = neg(s, &m.id)?;
    let ri = rival_by_id(s, &party_id(&n.buyer)?)?;
    let rec = recs(bbl)?;
    let w = n.r#priv.as_ref().and_then(|x| x.W).map_or(m.price, |v| v.0);
    Some(Accept { firm_id: s.rivals[ri].id.clone(), key: bbl.to_string(), price: m.price, surplus: w - m.price, equity: equity_need_at(s, lp, &rec, bbl, &s.rivals[ri], m.price) })
}

/// firmDeals.ts nearYou: does the player own a building in this district?
fn near_you(s: &GameState, p: &P, district: &str) -> bool {
    if district.is_empty() { return false; }
    let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
    keys.iter().any(|b| rec_of(s, p, b).is_some_and(|r| r.district == district))
}

/// firmDeals.ts closeApproach: the deed changes hands (rivals.ts rivalBuys), the talks on it end, and the player
/// hears what it should.
fn close_approach(s: &mut GameState, p: &P, a: &Accept, memo: &mut super::firmend::StreetMemo) -> bool {
    let id = firm_neg_id(&a.key, &a.firm_id);
    let (Some(_), Some(ri), Some(rec), Some(held)) = (neg(s, &id), rival_by_id(s, &a.firm_id), rec_of(s, p, &a.key), holder(s, p, &a.key)) else { return false };
    let (bbl, price) = (a.key.clone(), a.price);
    let player_talk = s.approaches.get(&bbl).cloned();
    if super::buying::rival_buys(s, p, &rec, price, Some(ri), Some(&held.name), true, None, false, memo).is_none() { return false; }
    let month = s.month;
    s.lastTradeM.get_or_insert_with(JsMap::new).set(&bbl, month);
    end_talk(s, &id, NegotiationState::Closed, None, false);
    let others: Vec<String> = s.negs.as_ref().map_or(Vec::new(), |m| m.0.iter().filter(|(k, o)| *k != id && o.bbl == bbl && party_k(&o.buyer) == "firm" && o.state == NegotiationState::Open).map(|(k, _)| k.clone()).collect());
    for o in others { end_talk(s, &o, NegotiationState::SoldElsewhere, None, false); }
    let (rname, rid) = (s.rivals[ri].name.clone(), s.rivals[ri].id.clone());
    if brokercalls::approach_live(player_talk.as_ref(), month.0) {
        let pt = player_talk.unwrap();
        s.approaches.remove(&bbl);
        s.beaten.get_or_insert_with(Vec::new).push(Beat { bbl: bbl.clone(), firmId: rid, firm: rname.clone(), m: month, yours: JsNum(pt.lastBid.or(pt.ask).map_or(0.0, |v| v.0)), theirs: JsNum(price) });
        let text = format!("{} bought {} from {} for {} during your negotiation. Never listed. Your negotiation is closed.", rname, rec.address, held.name, super::demand::money(price));
        s.news.insert(0, NewsItem { q: month, kind: NewsItemKind::from_js("deal").unwrap(), text, bbl: None, why: None, lease: None });
    } else if near_you(s, p, &rec.district) {
        let text = format!("{} bought {} off-market from {} for {}.", rname, rec.address, held.name, super::demand::money(price));
        s.news.insert(0, NewsItem { q: month, kind: NewsItemKind::from_js("deal").unwrap(), text, bbl: None, why: None, lease: None });
    }
    true
}

/// rivals.ts listForcedExit: a forced exit goes to the open tape on the seller's terms read this month. Only
/// quietFallsThrough calls it, with no news.
pub fn list_forced_exit(s: &mut GameState, p: &P, ri: usize, rec: &ParcelRecord, bbl: &str, reason: ListingReason, why_id: Option<f64>) {
    if s.listings.iter().any(|l| l.bbl == bbl) || owner_of(s, bbl) != Some(ri) || super::firmreview::under_contract(s, bbl).is_some() { return; }
    let town = Town::new(s, p);
    let terms = town.read(s, |lp, recs, lot_for| {
        let r = &s.rivals[ri];
        let grade = super::mark::asset_grade(s, r, rec);
        let v = super::appraise::conveyed_value(s, lp, rec, false, Some(grade));
        let lot = lot_for(rec);
        if reason == ListingReason::Voluntary { super::seller::voluntary_terms(s, lp, recs, r, rec, bbl, v, lot.as_ref()) }
        else { let t = super::seller::seller_terms(s, lp, recs, r, rec, bbl, v, super::seller::SaleWhy::Forced, Some(grade), lot.as_ref()); (t.reserve, t.ask) }
    });
    if reason == ListingReason::Voluntary { list_voluntary(s, ri, bbl, terms.0, terms.1, why_id); return; }
    let mut li: Listing = serde_json::from_value(serde_json::json!({ "bbl": bbl, "ask": terms.1, "reserve": terms.0, "listedM": s.month.0,
        "expiresM": s.month.0 + T::LISTING_TERM_M, "sellerId": s.rivals[ri].id, "reason": reason })).expect("a listing");
    li.ask = JsNum(terms.1); li.reserve = Some(JsNum(terms.0));
    li.whyId = why_id.map(JsNum);
    super::firmops::on_seller_clock(s, &mut li);
    s.listings.push(li);
}

/// firmDeals.ts quietFallsThrough: a quiet talk that ended without a sale; the deed goes to the open tape.
fn quiet_falls_through(s: &mut GameState, p: &P, id: &str) {
    let n = neg(s, id).unwrap().clone();
    let si = if party_k(&n.seller) == "firm" { party_id(&n.seller).and_then(|x| rival_by_id(s, &x)) } else { None };
    let Some(si) = si else { return };
    let Some(rec) = rec_of(s, p, &n.bbl) else { return };
    if s.rivals[si].failedM.is_some() { return; }
    let ex = n.exit.as_ref();
    list_forced_exit(s, p, si, &rec, &n.bbl, ex.and_then(|e| e.reason).unwrap_or(ListingReason::FundLife), ex.and_then(|e| e.whyId).map(|v| v.0));
}

/// How a quiet talk stands before its buyer's move: over (why, and whether the deed goes to the open tape), left for the
/// month, or the buyer's to move (its place, the deed's record, the seller's word).
enum QuietTurn { Over(Option<NegotiationWhy>, bool), Wait, Moves(usize, ParcelRecord, f64) }
fn quiet_turn(s: &GameState, recs: room::Recs, id: &str) -> QuietTurn {
    let n = neg(s, id).unwrap();
    let situation = Some(NegotiationWhy::Situation);
    let si = if party_k(&n.seller) == "firm" { party_id(&n.seller).and_then(|x| rival_by_id(s, &x)) } else { None };
    if si.is_none_or(|i| s.rivals[i].failedM.is_some() || owner_of(s, &n.bbl) != Some(i)) || s.listings.iter().any(|l| l.bbl == n.bbl) { return QuietTurn::Over(situation, false); }
    let ri = party_id(&n.buyer).and_then(|b| rival_by_id(s, &b));
    let (Some(ri), Some(rec)) = (ri.filter(|&i| s.rivals[i].failedM.is_none()), recs(&n.bbl).filter(|_| n.r#priv.is_some())) else { return QuietTurn::Over(situation, true) };
    if s.month.0 > n.T.0 { return QuietTurn::Over(None, true); }
    if room::buys_no_more(s, &s.rivals[ri]) { return QuietTurn::Over(situation, true); }
    if room::deal_room(s, &s.rivals[ri], Some(&n.bbl), None) <= 0.0 { return QuietTurn::Wait; }
    QuietTurn::Moves(ri, rec, standing_price(n, NegOfferBy::Seller).unwrap_or(n.A0.0))
}
/// The month's quiet talks, in their order; the accepts go to the month's settle. What each buyer would pay today is read
/// first, shared out over the cores: a talk writes itself and at most lists its own deed, which no other talk's price
/// reads (a second talk on that deed is over by then).
fn service_quiets(s: &mut GameState, p: &P, ids: &[String]) -> Vec<Accept> {
    if ids.is_empty() { return Vec::new(); }
    let walks = {
        let (s, _books, town) = (&*s, room::room_memo_scope(), Town::new(s, p));
        town.read(s, |lp, recs, _| lanes::read(s, lp, recs, ids.len(), 1, |lp, recs, k| match quiet_turn(s, recs, &ids[k]) {
            QuietTurn::Moves(ri, rec, a) => walk_today_of(s, lp, recs, ri, &rec, &neg(s, &ids[k]).unwrap().bbl, a),
            _ => f64::NAN,
        }))
    };
    ids.iter().zip(walks).filter_map(|(id, w)| service_quiet(s, p, id, w)).collect()
}

/// firmDeals.ts serviceQuiet: one month of a quiet talk, `w` what its buyer would pay today.
fn service_quiet(s: &mut GameState, p: &P, id: &str, w: f64) -> Option<Accept> {
    let t = s.month.0;
    let turn = quiet_turn(s, &|b: &str| rec_of(s, p, b), id);
    let (ri, rec, a) = match turn {
        QuietTurn::Moves(ri, rec, a) => (ri, rec, a),
        QuietTurn::Wait => return None,
        QuietTurn::Over(why, falls) => { end_talk(s, id, NegotiationState::Expired, why, false); if falls { quiet_falls_through(s, p, id); } return None; }
    };
    let n = neg(s, id).unwrap().clone();
    let bbl = n.bbl.clone();
    let pv = n.r#priv.clone().unwrap();
    let b0 = pv.b0.map_or(0.0, |v| v.0);
    let sb = standing_price(&n, NegOfferBy::Buyer);
    // (not read ahead where the talk was not its buyer's to move as the month's talks began)
    let w = if w.is_nan() { Town::new(s, p).read(s, |lp, recs, _| walk_today_of(s, lp, recs, ri, &rec, &bbl, a)) } else { w };
    debug_assert_eq!(w.to_bits(), Town::new(s, p).read(s, |lp, recs, _| walk_today_of(s, lp, recs, ri, &rec, &bbl, a)).to_bits());
    neg_mut(s, id).unwrap().r#priv.as_mut().unwrap().W = Some(JsNum(w));
    let top = final_offer(w);
    let bk = firm_book(w, pv.rho.map_or(0.0, |v| v.0), b0, n.t0.0, pv.Tb.map_or(t, |v| v.0), n.T.0, 0.0, Some(top), None, false, None);
    let mv = firm_move(&bk, t, Some(a), sb, n.T.0, None);
    if !(w > 0.0) || matches!(mv, FirmMove::Offer { price, .. } if !(price > 0.0)) {
        end_talk(s, id, NegotiationState::Walked, Some(NegotiationWhy::PastLimit), false); quiet_falls_through(s, p, id); return None;
    }
    let price = match mv {
        FirmMove::Walk(why) => { let why = serde_json::from_value(serde_json::json!(why)).ok(); end_talk(s, id, NegotiationState::Walked, why, false); quiet_falls_through(s, p, id); return None; }
        FirmMove::Offer { price, .. } => price,
    };
    post_standing(neg_mut(s, id).unwrap(), t, NegOfferBy::Buyer, price, false);
    let n = neg(s, id).unwrap().clone();
    let price = standing_price(&n, NegOfferBy::Buyer).unwrap();
    let g = pv.G.0;
    let book = N::SellerBook { a0: n.A0.0, t0: n.t0.0, t_end: n.T.0, f: pv.F.0, rho: if g > 0.0 { g } else { pv.rho.map_or(n.A0.0, |v| v.0) }, wait: None };
    let bid = StandingBid { id: n.id.clone(), price, p_fail: Some(super::seller::p_fail(s, &party_key_of(&n.buyer))), deposit: Some(round(price * T::PSA_DEPOSIT_PCT)),
        counter: standing_price(&n, NegOfferBy::Seller), ..Default::default() };
    let (moves, _) = N::seller_answer(&book, t, &[bid]);
    match moves.first() {
        Some(m) if m.kind == "accept" => {
            let wv = n.r#priv.as_ref().and_then(|x| x.W).map_or(m.price, |v| v.0);
            Some(Accept { firm_id: s.rivals[ri].id.clone(), key: bbl.clone(), price: m.price, surplus: wv - m.price, equity: equity_need(s, &rec, &bbl, &s.rivals[ri], m.price) })
        }
        Some(m) if m.kind == "counter" => { post_standing(neg_mut(s, id).unwrap(), t, NegOfferBy::Seller, m.price, m.fin); None }
        _ => { end_talk(s, id, NegotiationState::Expired, None, false); quiet_falls_through(s, p, id); None }
    }
}

/// firmDeals.ts closeQuiet: a settled quiet sale closes to its named buyer.
fn close_quiet(s: &mut GameState, p: &P, a: &Accept, memo: &mut super::firmend::StreetMemo) -> bool {
    let id = firm_neg_id(&a.key, &a.firm_id);
    let Some(n) = neg(s, &id).cloned() else { return false };
    let si = if party_k(&n.seller) == "firm" { party_id(&n.seller).and_then(|x| rival_by_id(s, &x)) } else { None };
    let (Some(ri), Some(rec), Some(si)) = (rival_by_id(s, &a.firm_id), rec_of(s, p, &a.key), si) else { return false };
    let Some(buyer) = super::buying::rival_buys(s, p, &rec, a.price, Some(ri), None, true, None, false, memo) else { return false };
    end_talk(s, &id, NegotiationState::Closed, None, false);
    let mut snap = lots::TownSnap::new(s, p);
    super::quiet::quiet_sold_news(s, p, &mut snap, si, &rec, buyer);
    true
}

/// firmDeals.ts pruneFirmNegs: a firm's talks that are over are let go (a walk from a listing that still lives is
/// kept for the listing's life).
pub fn prune_firm_negs(s: &mut GameState) {
    let Some(negs) = s.negs.as_mut() else { return };
    let month = s.month.0;
    // (a deed's first listing)
    let mut listed: crate::fxhash::FxMap<&str, &Listing> = Default::default();
    for l in &s.listings { listed.entry(&l.bbl).or_insert(l); }
    // Retain in record order. JsMap rebuilds its index on a length change.
    negs.retain(|_, n| {
        if n.state == NegotiationState::Open || party_k(&n.buyer) != "firm" { return true; }
        n.state == NegotiationState::Walked && n.via == NegotiationVia::Listing
            && listed.get(n.bbl.as_str()).is_some_and(|li| li.listedM.0 <= n.t0.0 && li.expiresM.0 > month)
    });
    if negs.0.is_empty() { s.negs = None; }
}

fn open_ids(s: &GameState, f: impl Fn(&Negotiation) -> bool) -> Vec<String> {
    let mut ids: Vec<String> = s.negs.as_ref().map_or(Vec::new(), |m| m.0.iter().filter(|(_, n)| f(n)).map(|(_, n)| n.id.clone()).collect());
    ids.sort();
    ids
}

/// firmDeals.ts tickOffTape: the firm deals off the tape, month t.
pub fn tick_off_tape(s: &mut GameState, p: &P) {
    // an owner's open-ended clock is Infinity, which the state's JSON copy carries as null (acquire.ts migrateNegs)
    super::talks::migrate_negs(s);
    let t = s.month.0;
    // 1. the open approaches, the firm's move
    let ids = open_ids(s, |x| x.via == NegotiationVia::Approach && party_k(&x.buyer) == "firm" && x.state == NegotiationState::Open && x.openedM.0 < t);
    service_approaches(s, p, &ids);
    // 1b. the quiet talks: the buyer's move, then the seller's answer
    let ids = open_ids(s, |x| x.via == NegotiationVia::Quiet && x.state == NegotiationState::Open && x.openedM.0 < t);
    let quiet_acc = service_quiets(s, p, &ids);
    // 2. the new calls
    let calls = deskcalls::desk_calls(s, p);
    open_approaches(s, p, &calls);
    // 3. the owners' answers
    let mut out: HashSet<String> = HashSet::new();
    let mut approaches = Approaches::new();
    for (key, n) in s.negs.iter().flat_map(|m| &m.0) {
        if n.via == NegotiationVia::Approach && party_k(&n.buyer) == "firm" && n.state == NegotiationState::Open {
            approaches.entry(n.bbl.clone()).or_default().push(key.clone());
        }
    }
    let quiet_keys: HashSet<String> = quiet_acc.iter().map(|a| a.key.clone()).collect();
    let mut pending: Vec<Accept> = quiet_acc;
    {
        // each owner reads its own deed's offers and answers for itself: shared out, told in the deeds' order
        let (st, deeds): (&GameState, Vec<&str>) = (s, approaches.keys().map(String::as_str).collect());
        let first = Town::new(st, p).read(st, |lp, recs, _| lanes::read(st, lp, recs, deeds.len(), 8, |lp, recs, k| accept_on(st, lp, recs, &approaches, deeds[k], &out)));
        pending.extend(first.into_iter().flatten());
    }
    let mut sold: HashSet<String> = HashSet::new();
    let mut memo = super::firmend::StreetMemo::new();
    let mut pass = 0;
    while !pending.is_empty() && pass < 1_000 {
        pass += 1;
        let kept = {
            let st: &GameState = s;
            let mut caps = caps_of(st, p, &pending);
            let mut cap_of = |fid: &str| -> (f64, f64) {
                if let Some(c) = caps.iter().find(|x| x.0 == fid) { return c.1; }
                let c = Town::new(st, p).read(st, |lp, recs, _| cap_of(st, p, lp, recs, fid));
                caps.push((fid.to_string(), c));
                c
            };
            let mut rerun = |keys: &[String], o: &HashSet<String>| -> Vec<Accept> { keys.iter().filter_map(|key| accept_of(st, p, &approaches, key, o)).collect() };
            settle(std::mem::take(&mut pending), &mut cap_of, &mut out, &mut rerun).0
        };
        for a in kept {
            if quiet_keys.contains(&a.key) {
                if close_quiet(s, p, &a, &mut memo) { sold.insert(a.key.clone()); }
                continue;
            }
            if close_approach(s, p, &a, &mut memo) { sold.insert(a.key.clone()); continue; }
            out.insert(format!("{}|{}", a.firm_id, a.key));
            if let Some(again) = accept_of(s, p, &approaches, &a.key, &out) { pending.push(again); }
        }
    }
    // 5. the owner's word on every deed not sold
    for bbl in approaches.keys() {
        if sold.contains(bbl) { continue; }
        for m in answer(s, &approaches, bbl, &out) {
            if m.kind != "name" { continue; }
            let n = neg_mut(s, &m.id).unwrap();
            if post_standing(n, t, NegOfferBy::Seller, m.price, false) && n.r#priv.is_some() {
                let (opened, buyer) = (n.openedM.0, party_id(&n.buyer));
                if let Some(ri) = buyer.and_then(|b| rival_by_id(s, &b)) {
                    let tb = min(firmdeals::chase_ends(s, &s.rivals[ri], opened), t + T::CLOSE_WINDOW_M - 1.0);
                    neg_mut(s, &m.id).unwrap().r#priv.as_mut().unwrap().Tb = Some(JsNum(tb));
                }
            }
        }
    }
    prune_firm_negs(s);
}

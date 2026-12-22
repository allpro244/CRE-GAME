//! THE MONTH'S REVIEW OF THE TAPE (firmDeals.ts reviewTape; RUST_PORT_PLAN.md phase 3 item 6): the second half of
//! actions.ts tickListingAbsorption. Every firm that would and could buy a listing is in talks with its seller, as
//! far as its team can carry talks (talkRoom, tapePursuits); each firm moves on its line (firmOnListing), more than
//! one at the ask is called for best and final (callForBest); each seller answers every standing offer at once
//! (sellerReview), the player's taken offer is a contract (signPlayer), the firms' accepts are settled across
//! listings (settle: the firms session's) and closed (closeOnTape, afterSale); the counters are posted and an
//! unsold listing's offers go on the tapes; a voluntary listing at its reserve that met nobody is withdrawn; a
//! half-built lot keeps its old path. Each is the TypeScript function of the same name, line for line.
//!
//! Speed memos the TypeScript runs it under, not ported: rivalDebt.ts withLoanIndexHeld (no loan is written in
//! the rooms), propmarket.ts withRoomMemo (each firm's line room and ticket read once while no book is written),
//! TALKS_BY_DEED (the talks indexed by deed while no talk is opened; MEMO_CHECK compares it with the walk).
//!
//! Object identity: TypeScript holds talks by reference. A firm's talk replaced by firmOnListing (one from an
//! earlier listing of the deed, or one closed) leaves the old object in the room's list of talks (onDeed),
//! detached: whatever the review then does to it changes nothing. Here such a talk is skipped (`replaced`).
use std::collections::{HashMap, HashSet};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::bidround::{self, Bid, RoundListing};
use super::dealview::DealView;
use super::lots::{self, TownSnap};
use super::maturities::Town;
use super::negotiation as N;
use super::quiet::{self, FirmMove};
use super::tables as T;
use super::tapetalk::{self as TT, by_buyer, by_seller, firm_neg_id, neg, neg_mut, party_id, party_k, player_neg_id, rival_ix, standing, Accept, TapeBid};
use super::value::LandPx;

type P = JsMap<ParcelRecord>;

/// One listing as the month's review reads it (TapeRoom): the listing's place in s.listings, its record, its room, and
/// the lot's schemes as the round read them.
struct Room<'m> { first_ask: usize, li: usize, bbl: String, rec: ParcelRecord, building: bool, bids: Vec<Bid>, n: f64, view: Option<DealView>, f: f64, t_end: f64, lot: Option<super::firmplans::Lot<'m>> }
/// One firm's place in the room of one listing (TapeAsk): the room, its bid there, its read and the tape's pace.
struct Ask { rm: usize, b: usize, rho_f: f64, h: f64 }

/// The rooms: each room made, and the Map by deed (its key at its first insertion, its value the latest room).
struct Rooms<'m> { all: Vec<Room<'m>>, by: Vec<(String, usize)> }
impl Rooms<'_> {
    fn get(&self, bbl: &str) -> Option<usize> { self.by.iter().find(|(b, _)| b == bbl).map(|x| x.1) }
    fn has(&self, bbl: &str) -> bool { self.get(bbl).is_some() }
    fn set(&mut self, bbl: &str, i: usize) { match self.by.iter_mut().find(|(b, _)| b == bbl) { Some(e) => e.1 = i, None => self.by.push((bbl.to_string(), i)) } }
}

fn firm_of(s: &GameState, b: &Bid) -> String { s.rivals[b.r].id.clone() }
fn tape_bid(b: &Bid) -> TapeBid { TapeBid { r: b.r, bid: b.bid, rd: b.uw.rd, w: b.uw.w, kind: b.kind } }

/// firmDeals.ts honourLegacyFinals: a number signed under the old best and final closes once, then is gone.
fn honour_legacy_finals(s: &mut GameState, p: &P) {
    let month = s.month.0;
    let mut sold: HashSet<String> = HashSet::new();
    for i in 0..s.listings.len() {
        let Some(f) = s.listings[i].r#final.take() else { continue };
        let (Some(fid), Some(px), Some(_)) = (f.firmId.clone(), f.px.map(|v| v.0), f.lost) else { continue };
        if f.m.0 < month - 1.0 { continue; }
        let bbl = s.listings[i].bbl.clone();
        let Some(ri) = rival_ix(s, &fid) else { continue };
        let mut snap = TownSnap::new(s, p);
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &bbl) else { continue };
        let buyer = if super::closing::rival_can_close(s, p, ri, &rec, px, false) {
            let mut memo = super::firmend::StreetMemo::new();
            super::buying::rival_buys(s, p, &rec, px, Some(ri), None, false, None, false, None, &mut memo)
        } else { None };
        super::talks::note_psa(s, &format!("firm:{fid}"), buyer != Some(ri));
        if buyer.is_some() {
            s.lastTradeM.get_or_insert_with(JsMap::new).set(&bbl, JsNum(month));
            let li = s.listings[i].clone();
            TT::settle_reo(s, &li, px);
            sold.insert(bbl);
        }
    }
    if !sold.is_empty() { s.listings.retain(|l| !sold.contains(&l.bbl)); }
}

fn round_listing(l: &Listing) -> RoundListing {
    RoundListing {
        bbl: l.bbl.clone(), ask: l.ask.0, distress: l.distress == Some(true), reserve: l.reserve.map(|v| v.0),
        reason: l.reason.map(|x| x.as_str()), receiver_for: l.receiverFor.clone(), loan_basis: l.loanBasis.map(|v| v.0),
        listed_m: Some(l.listedM.0), cond: l.cond.map(|c| c.as_str()), cond_idx: l.condIdx.map(|v| v.0), tape: true, ..Default::default()
    }
}

/// firmDeals.ts reviewTape.
pub fn review_tape(s: &mut GameState, p: &P) {
    super::credit::loc_memo_clear();
    let t = s.month.0;
    honour_legacy_finals(s, p);
    super::orphans::tag_frames(s, p);
    // talks on a listing that has gone end with it
    {
        let listed: HashSet<String> = s.listings.iter().map(|l| l.bbl.clone()).collect();
        let ids: Vec<String> = s.negs.as_ref().map_or_else(Vec::new, |m| m.0.iter()
            .filter(|(_, n)| party_k(&n.buyer) == "firm" && n.via == NegotiationVia::Listing && n.state == NegotiationState::Open && !listed.contains(&n.bbl))
            .map(|(k, _)| k.clone()).collect());
        for id in ids { TT::end_talk(s, &id, NegotiationState::Expired, Some(NegotiationWhy::Situation), false); }
    }
    // Freeze the same pre-review parcel reads used for class hazards. The
    // first pass changes listing terms, never the underlying parcels.
    let mut snap = TownSnap::new(s, p);
    let records: Vec<_> = s.listings.iter().map(|l| lots::resolve_rec(p, s, &mut snap, &l.bbl)).collect();
    let classes: Vec<_> = records.iter().map(|r| r.as_ref().map_or("land", |x| x.class.as_str())).collect();
    let mut hz: HashMap<String, f64> = HashMap::new();
    let mut drop: HashSet<String> = HashSet::new();
    let mut half_built: Vec<(usize, ParcelRecord)> = Vec::new();
    let mk = super::land::market_of(&s.econ);
    let mut rooms = Rooms { all: Vec::new(), by: Vec::new() };
    let mut asks: Vec<Ask> = Vec::new();

    // ---- A. the rooms, and each firm's move (firmDeals.ts: inside withRoomMemo, each firm's line room and ticket
    // read once for the pass, to callForBest)
    let memo = super::room::room_memo_scope();
    let mut looks: bidround::Looks = s.rivals.iter().map(|r| r.looks.clone()).collect();
    let mut active = Vec::new();
    for (i, rec) in records.into_iter().enumerate() {
        let bbl = s.listings[i].bbl.clone();
        let Some(rec) = rec.filter(|_| !super::listings::is_civic_land(s, &bbl)) else { drop.insert(bbl); continue };
        if s.talks.as_ref().and_then(|x| x.get(&bbl)).is_some_and(|x| x.agreed == Some(true)) { continue; }
        if s.listings[i].earlyUntilM.is_some_and(|e| t < e.0) { continue; }
        let building = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
        // a frame somebody would finish goes to the builders; one nobody would is a site like any other
        if !building && s.listings[i].halfBuilt.is_some() && super::orphans::frame_pays(s, &rec) { half_built.push((i, rec)); continue; }
        active.push((i, rec, building));
    }
    // a deed of the player's on the tape is appraised by a write (its year's mark can fit the caps): no read of the pass
    // is skipped or carried past one
    let own_deeds = active.iter().any(|(i, ..)| s.holdings.get(&s.listings[*i].bbl).is_some());
    // No state, mutable price memo or RNG crosses into a worker.
    let inputs: Vec<_> = active.iter().map(|(_, rec, _)| mk.as_ref().and_then(|_| super::land::rec_of(rec, &s.econ))).collect();
    let cx = mk.as_ref().map(crate::land::Ctx::new);
    let sites = super::lanes::each(inputs.len(), 2, |i| inputs[i].as_ref().zip(cx.as_ref()).map(|(kr, c)| crate::land::residual_full(kr, c)));
    for (((i, rec, building), kr), site) in active.into_iter().zip(inputs).zip(sites) {
        let bbl = s.listings[i].bbl.clone();
        let grade = super::flats::grade_of(s, &rec);
        let own = if own_deeds { Some(super::planning::market_appraisal(s, p, &rec, &bbl, Some(grade))) } else { None };
        if building && s.listings[i].reserve.is_some_and(|r| r.0 > 0.0) {
            // the building is appraised only where a loan on it could hold the seller to a floor
            let firm = crate::state::firm_of(&s.rivals, &bbl).filter(|&fi| super::workout::row_on(s, &s.rivals[fi].id, &bbl).is_some_and(|x| x.balance.0 > 0.0));
            let floor = firm.and_then(|fi| {
                let appr = own.unwrap_or_else(|| super::planning::street_appraisal(s, &LandPx::new(&s.econ, mk.as_ref()), &rec, &bbl, Some(grade)));
                super::seller::short_sale_floor(s, &s.rivals[fi], &rec, &bbl, appr, Some(super::value::noi_yr(&rec, &s.econ, grade, false, None)))
            });
            if let Some(fl) = floor { if fl < s.listings[i].reserve.unwrap().0 { s.listings[i].reserve = Some(JsNum(round(fl / 1000.0) * 1000.0)); } }
        }
        let lp = LandPx::new(&s.econ, mk.as_ref());
        if s.listings[i].read.is_none() {
            let li = &s.listings[i];
            let x = super::sellerread::seller_read_of(s, &lp, p, &rec, &bbl, li.ask.0, li.holder.as_deref());
            let v = round(if x != 0.0 && !x.is_nan() { x } else { li.ask.0 });
            s.listings[i].read = Some(JsNum(v));
        }
        let li = &s.listings[i];
        let rl = round_listing(li);
        let (bids, n, view, lot) = {
            let st: &GameState = s;
            let sn = std::cell::RefCell::new(TownSnap::new(st, p));
            let recs = |b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b);
            let lot = kr.zip(site).map(|(kr, (sc, picks))| super::firmplans::finish_lot(st, &rec, mk.as_ref().unwrap(), kr, sc, picks));
            if building { let (b, n, v) = bidround::bid_round(st, &lp, &recs, &rec, &rl, lot.as_ref(), Some(&mut looks)); (b, n, v, lot) }
            else { let (b, n) = bidround::land_bid_round(st, &lp, &recs, &rec, &rl, lot.as_ref(), Some(&mut looks)); (b, n, None, lot) }
        };
        let ri = rooms.all.len();
        let cls = rec.class.as_str().to_string();
        let h = *hz.entry(cls.clone()).or_insert_with(|| super::firmdeals::class_hazard(s, &classes, &cls));
        let land = view.as_ref().map_or_else(|| lp.value(&rec), |v| v.land);
        let first_ask = asks.len();
        for k in 0..bids.len() {
            asks.push(Ask { rm: ri, b: k, rho_f: land, h });
        }
        rooms.all.push(Room { first_ask, li: i, bbl: bbl.clone(), rec, building, bids, n, view, f: TT::listing_reserve(li), t_end: TT::last_month_of(s, li), lot });
        rooms.set(&bbl, ri);
    }
    // Each buyer's own read of the building, after every bid is in and before any talk changes: shared out.
    let values = {
        let st: &GameState = s;
        let sn = std::cell::RefCell::new(TownSnap::new(st, p));
        super::lanes::read(st, &LandPx::new(&st.econ, mk.as_ref()), &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), asks.len(), 6, |_, _, i| {
            let (b, room) = (asks[i].b, &rooms.all[asks[i].rm]);
            room.view.as_ref().map(|v| super::firmplans::own_read(st, &st.rivals[room.bids[b].r], &room.rec, Some(v)))
        })
    };
    for (a, value) in asks.iter_mut().zip(values) {
        let rho = value.map_or(a.rho_f, |x| max(a.rho_f, x));
        a.rho_f = if rho > 0.0 { rho } else { s.listings[rooms.all[a.rm].li].read.unwrap().0 };
    }
    for (r, l) in s.rivals.iter_mut().zip(looks) { r.looks = l; }

    // each firm keeps the pursuits its team can carry, struck once over the whole tape
    let (kept, dropped, forgone, order) = tape_pursuits(s, &rooms, &asks);
    for r in s.rivals.iter_mut() {
        match forgone.get(&r.id) { Some(v) => r.forgone = Some(RivalForgone { m: JsNum(t), v: JsNum(round(*v)) }), None => if r.forgone.is_some() { r.forgone = None; } }
    }
    let mut on_deed: Vec<(String, Vec<String>)> = Vec::new();
    if let Some(negs) = s.negs.as_ref() {
        for (id, n) in negs.0.iter() {
            if n.via != NegotiationVia::Listing || party_k(&n.buyer) != "firm" || n.state != NegotiationState::Open || !rooms.has(&n.bbl) { continue; }
            match on_deed.iter_mut().find(|(b, _)| *b == n.bbl) { Some(e) => e.1.push(id.clone()), None => on_deed.push((n.bbl.clone(), vec![id.clone()])) }
        }
    }
    let your_talk = |s: &GameState, bbl: &str| -> bool {
        let Some(y) = neg(s, &player_neg_id(bbl)) else { return false };
        y.via == NegotiationVia::Listing && y.state == NegotiationState::Open && s.talks.as_ref().and_then(|x| x.get(bbl)).is_some_and(|x| x.agreed != Some(true))
    };
    let mut others: HashMap<usize, f64> = HashMap::new();
    for (bbl, ri) in &rooms.by {
        let room = &rooms.all[*ri];
        let here = (room.first_ask..room.first_ask + room.bids.len()).filter(|k| kept.contains(k)).count() as f64;
        others.insert(*ri, here - 1.0 + if your_talk(s, bbl) { 1.0 } else { 0.0 });
    }
    // Making offers does not change the buyer record. Reuse the population
    // statistics, while still reading each seller's own history separately.
    let prior = super::firmdeals::concession_prior(s);
    let mut replaced: HashSet<String> = HashSet::new();
    for &k in &order {
        let x = &asks[k];
        let rv = *others.get(&x.rm).unwrap_or(&0.0);
        firm_on_listing(s, &rooms.all[x.rm], x.b, x.rho_f, x.h, rv, prior, &mut replaced);
    }
    // A talk past its chase ends on the firm's walk-away price, read once more. What that takes of the deed alone (the deal
    // at the street's appraisal, a desk's advance at the ask) is the same whoever asks, and the walk below writes only the
    // talks: read once a room, shared out.
    let late = |s: &GameState, n: &Negotiation, fi: usize| t >= min(super::firmdeals::chase_ends(s, &s.rivals[fi], n.openedM.0), n.T.0);
    let mut deed_reads: HashMap<usize, DeedRead> = HashMap::new();
    if !own_deeds {
        let st: &GameState = s;
        let due: Vec<usize> = on_deed.iter().filter_map(|(bbl, ids)| {
            let ri = rooms.get(bbl)?;
            ids.iter().any(|nid| !replaced.contains(nid) && !dropped.contains(nid) && neg(st, nid).filter(|n| n.state == NegotiationState::Open && n.r#priv.is_some())
                .is_some_and(|n| rival_ix(st, party_id(&n.buyer).unwrap_or("")).is_some_and(|fi| !rooms.all[ri].bids.iter().any(|b| b.r == fi) && late(st, n, fi)))).then_some(ri)
        }).collect();
        let sn = std::cell::RefCell::new(TownSnap::new(st, p));
        let reads = super::lanes::read(st, &LandPx::new(&st.econ, mk.as_ref()), &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), due.len(), 2, |lp, _, i| {
            let rm = &rooms.all[due[i]];
            (super::firmdeals::street_view(st, lp, &rm.rec, false), super::firmdeals::cheque_view(st, lp, &rm.rec, &rm.bbl, st.listings[rm.li].ask.0, false))
        });
        deed_reads.extend(due.into_iter().zip(reads));
    }
    for (bbl, ri) in rooms.by.clone() {
        let room = &rooms.all[ri];
        let (mut in_room, mut over): (HashSet<String>, HashSet<String>) = (HashSet::new(), HashSet::new());
        for (offset, bid) in room.bids.iter().enumerate() {
            let k = room.first_ask + offset;
            let id = firm_of(s, bid);
            if !kept.contains(&k) { over.insert(id); continue; }
            in_room.insert(id);
        }
        let ids = on_deed.iter().find(|(b, _)| *b == bbl).map_or_else(Vec::new, |e| e.1.clone());
        for nid in ids {
            // a talk replaced in the rooms is a detached object: nothing done to it reaches the state
            if replaced.contains(&nid) { continue; }
            let Some(n) = neg(s, &nid) else { continue };
            let id = party_id(&n.buyer).unwrap_or("").to_string();
            if n.state != NegotiationState::Open || in_room.contains(&id) { continue; }
            if over.contains(&id) || dropped.contains(&nid) { TT::end_talk(s, &nid, NegotiationState::Walked, Some(NegotiationWhy::Pursuit), false); continue; }
            let Some(fi) = rival_ix(s, &id) else { TT::end_talk(s, &nid, NegotiationState::Expired, Some(NegotiationWhy::Situation), false); continue };
            if late(s, n, fi) {
                if super::room::deal_room(s, &s.rivals[fi], Some(&bbl), None) <= 0.0 { continue; }
                if neg(s, &nid).unwrap().r#priv.is_some() {
                    let ask = s.listings[room.li].ask.0;
                    let w = match deed_reads.get(&ri) {
                        Some(d) => { let w = walk_on(s, p, mk.as_ref(), fi, room, d); debug_assert_eq!(w.to_bits(), walk_today_of(s, p, fi, &room.rec, &bbl, ask).to_bits()); w }
                        None => walk_today_of(s, p, fi, &room.rec, &bbl, ask),
                    };
                    neg_mut(s, &nid).unwrap().r#priv.as_mut().unwrap().W = Some(JsNum(w));
                }
                TT::end_talk(s, &nid, NegotiationState::Walked, Some(NegotiationWhy::PastLimit), false);
            }
        }
    }
    // more than one buyer met the ask: best and final this month
    for (bbl, ri) in rooms.by.clone() { if !your_talk(s, &bbl) { call_for_best(s, &rooms.all[ri]); } }
    std::mem::drop(memo);

    // ---- B to the end
    answer_tape(s, p, &rooms, drop, half_built);
}

/// firmDeals.ts limitToday then walkToday for firm `fi` on a deed (its view at the market's appraisal).
fn walk_today_of(s: &mut GameState, p: &P, fi: usize, rec: &ParcelRecord, bbl: &str, ask: f64) -> f64 {
    let view = super::firmdeals::default_view(s, p, rec, false);
    let town = Town::new(s, p);
    town.read(s, |lp, recs, lot_for| {
        let lot = lot_for(rec);
        let r = &s.rivals[fi];
        let lim = super::firmdeals::limit_today(s, lp, recs, r, rec, view.as_ref(), lot.as_ref());
        super::firmdeals::walk_today(s, lp, recs, r, rec, bbl, lim, ask, false)
    })
}

/// What a walk-away price takes of the deed alone: the deal at the street's appraisal, a desk's advance at the ask.
type DeedRead = (Option<DealView>, Option<(f64, f64)>);
/// walk_today_of on the deed's own reads and the lot's schemes, already made on the market `mk`.
fn walk_on(s: &GameState, p: &P, mk: Option<&crate::land::market::Market>, fi: usize, rm: &Room, (view, cheque): &DeedRead) -> f64 {
    let (lp, sn, r) = (LandPx::new(&s.econ, mk), std::cell::RefCell::new(TownSnap::new(s, p)), &s.rivals[fi]);
    let recs = |b: &str| lots::resolve_rec(p, s, &mut sn.borrow_mut(), b);
    let lim = super::firmdeals::limit_today(s, &lp, &recs, r, &rm.rec, view.as_ref(), rm.lot.as_ref());
    super::firmdeals::walk_on_cheque(s, &lp, &recs, r, &rm.bbl, lim, *cheque)
}

/// firmDeals.ts tapePursuits: (kept asks, dropped idle talks, each firm's forgone surplus, the order its moves run).
fn tape_pursuits(s: &GameState, rooms: &Rooms, asks: &[Ask]) -> (HashSet<usize>, HashSet<String>, HashMap<String, f64>, Vec<usize>) {
    let mut present: HashSet<String> = HashSet::new();
    for x in asks { let rm = &rooms.all[x.rm]; present.insert(format!("{}|{}", firm_of(s, &rm.bids[x.b]), rm.bbl)); }
    let mut held: HashMap<String, f64> = HashMap::new();
    let mut idle: Vec<(String, Vec<String>)> = Vec::new();
    if let Some(negs) = s.negs.as_ref() {
        for (nid, n) in negs.0.iter() {
            if party_k(&n.buyer) != "firm" || n.state != NegotiationState::Open { continue; }
            let id = party_id(&n.buyer).unwrap_or("").to_string();
            if n.via != NegotiationVia::Listing || !rooms.has(&n.bbl) { *held.entry(id).or_insert(0.0) += 1.0; continue; }
            if present.contains(&format!("{id}|{}", n.bbl)) { continue; }
            match idle.iter_mut().find(|(f, _)| *f == id) { Some(e) => e.1.push(nid.clone()), None => idle.push((id, vec![nid.clone()])) }
        }
    }
    // (ask, score, surplus) by firm, in first-seen order
    let mut by: Vec<(String, Vec<(usize, f64, f64)>)> = Vec::new();
    for (k, x) in asks.iter().enumerate() {
        let rm = &rooms.all[x.rm];
        let li = &s.listings[rm.li];
        let b = &rm.bids[x.b];
        let fid = firm_of(s, b);
        let n = neg(s, &firm_neg_id(&li.bbl, &fid));
        let ours = n.filter(|n| n.via == NegotiationVia::Listing && n.t0.0 >= li.listedM.0);
        if ours.is_some_and(|n| n.state == NegotiationState::Walked && n.why == Some(NegotiationWhy::PastLimit)) { continue; }
        let line = ours.filter(|n| n.state == NegotiationState::Open || n.state == NegotiationState::Walked);
        let w = super::firmdeals::firm_w(b.max, Some(b.afford));
        let a = min(line.and_then(|l| standing(l, by_seller()).map(|o| o.price.0)).unwrap_or(f64::INFINITY), li.ask.0);
        let score = if a > 0.0 { (w - a) / a } else { f64::NEG_INFINITY };
        let e = (k, score, if a.is_finite() { w - a } else { 0.0 });
        match by.iter_mut().find(|(f, _)| *f == fid) { Some(v) => v.1.push(e), None => by.push((fid, vec![e])) }
    }
    let (mut kept, mut dropped, mut forgone, mut order) = (HashSet::new(), HashSet::new(), HashMap::new(), Vec::new());
    let mut firms: Vec<String> = Vec::new();
    for f in by.iter().map(|x| &x.0).chain(idle.iter().map(|x| &x.0)) { if !firms.contains(f) { firms.push(f.clone()); } }
    firms.sort();
    let bbl_of = |k: usize| -> &str { &rooms.all[asks[k].rm].bbl };
    let cmp_str = |a: &str, b: &str| if a < b { -1.0 } else if a > b { 1.0 } else { 0.0 };
    for id in &firms {
        let mut list = by.iter().find(|(f, _)| f == id).map_or_else(Vec::new, |e| e.1.clone());
        let mut still = idle.iter().find(|(f, _)| f == id).map_or_else(Vec::new, |e| e.1.clone());
        super::firmops::js_sort_by(&mut list, |p, q| { let d = q.1 - p.1; if d != 0.0 && !d.is_nan() { d } else { cmp_str(bbl_of(p.0), bbl_of(q.0)) } });
        let r = match list.first() { Some(e) => Some(rooms.all[asks[e.0].rm].bids[asks[e.0].b].r), None => rival_ix(s, id) };
        let mut room = r.map_or(f64::INFINITY, |ri| TT::talk_room(s, &s.rivals[ri])) - held.get(id).copied().unwrap_or(0.0);
        if room < list.len() as f64 {
            let at = max(0.0, room);
            if let Some(first) = list.get(at as usize) { if first.2 > 0.0 { forgone.insert(id.clone(), first.2); } }
        }
        for e in &list { let go = room > 0.0; room -= 1.0; if go { kept.insert(e.0); order.push(e.0); } }
        if room < still.len() as f64 {
            let idle_score = |nid: &String| -> f64 {
                let n = neg(s, nid).unwrap();
                let a = standing(n, by_seller()).map(|o| o.price.0).or_else(|| rooms.get(&n.bbl).map(|ri| s.listings[rooms.all[ri].li].ask.0)).unwrap_or(0.0);
                match n.r#priv.as_ref().and_then(|p| p.W) { Some(w) if a > 0.0 => (w.0 - a) / a, _ => f64::NEG_INFINITY }
            };
            super::firmops::js_sort_by(&mut still, |p, q| {
                let d = idle_score(q) - idle_score(p);
                if d != 0.0 && !d.is_nan() { d } else { cmp_str(&neg(s, p).unwrap().bbl, &neg(s, q).unwrap().bbl) }
            });
            let from = max(0.0, room) as usize;
            for nid in still.iter().skip(from) { dropped.insert(nid.clone()); }
        }
    }
    (kept, dropped, forgone, order)
}

/// firmDeals.ts firmOnListing: one firm in the room of one listing, its move this month.
fn firm_on_listing(s: &mut GameState, rm: &Room, bk: usize, rho_f: f64, h: f64, rivals: f64, prior: Option<(f64, f64)>, replaced: &mut HashSet<String>) {
    let t = s.month.0;
    let b = &rm.bids[bk];
    let li = &s.listings[rm.li];
    let (ask, expires) = (li.ask, li.expiresM.0);
    let fid = firm_of(s, b);
    let id = firm_neg_id(&rm.bbl, &fid);
    // (whether it had a talk here, on this listing, and how that one stood)
    let had = neg(s, &id).map(|n| (n.via == NegotiationVia::Listing && n.t0.0 >= li.listedM.0, n.state, n.why));
    let ours = had.is_some_and(|h| h.0);
    if had.is_some_and(|h| h.0 && h.1 == NegotiationState::Walked && h.2 == Some(NegotiationWhy::PastLimit)) { return; }
    if had.is_some_and(|h| h.0 && h.1 == NegotiationState::Walked) {
        let n = neg_mut(s, &id).unwrap();
        n.state = NegotiationState::Open; n.why = None;
    }
    let open_now = neg(s, &id).is_some_and(|n| n.state == NegotiationState::Open);
    if had.is_none() || !ours || !open_now {
        let li = &s.listings[rm.li];
        let seller = if let Some(x) = &li.sellerId { TT::firm_party(x) }
            else if let Some(x) = &li.receiverFor { serde_json::json!({ "k": "lender", "id": x }) }
            else { serde_json::json!({ "k": "holder", "id": li.holder.clone().unwrap_or_else(|| "owner".into()) }) };
        let n = Negotiation {
            id: id.clone(), bbl: li.bbl.clone(), via: NegotiationVia::Listing, buyer: TT::firm_party(&fid), seller,
            openedM: JsNum(t), t0: JsNum(t), T: JsNum(rm.t_end),
            clock: match li.clock { Some(c) => NegotiationClock::from_js(c.as_str()).unwrap(), None => NegotiationClock::Listing },
            A0: ask, offers: Vec::new(), state: NegotiationState::Open, why: None, psa: None,
            r#priv: Some(NegotiationPriv { F: JsNum(rm.f), L: JsNum(rm.f), G: JsNum(rm.f), W: None, Tb: None, rho: None, b0: Some(JsNum(b.bid)) }), exit: None,
        };
        if had.is_some() { replaced.insert(id.clone()); }
        s.negs.get_or_insert_with(JsMap::new).set(&id, n);
    }
    let ri = b.r;
    let w = super::firmdeals::firm_w(b.max, Some(b.afford));
    let (opened, t_now) = { let n = neg(s, &id).unwrap(); (n.openedM.0, max(n.T.0, expires - 1.0)) };
    let tb = super::firmdeals::chase_ends(s, &s.rivals[ri], opened);
    let b0 = {
        let n = neg_mut(s, &id).unwrap();
        n.T = JsNum(t_now);
        let pv = n.r#priv.get_or_insert_with(|| NegotiationPriv { F: JsNum(rm.f), L: JsNum(rm.f), G: JsNum(rm.f), W: None, Tb: None, rho: None, b0: None });
        let b0 = pv.b0.map_or(b.bid, |v| v.0);
        pv.b0 = Some(JsNum(b0));
        pv.W = Some(JsNum(w)); pv.Tb = Some(JsNum(tb)); pv.rho = Some(JsNum(rho_f));
        b0
    };
    let n = neg(s, &id).unwrap();
    if standing(n, by_buyer()).is_some_and(|o| o.m.0 == t) { return; }
    let sw = standing(n, by_seller());
    let said = sw.as_ref().map(|o| o.price.0);
    let outbid = said.is_some_and(|x| x > ask.0);
    let a = if outbid { said.unwrap() } else { min(said.unwrap_or(f64::INFINITY), ask.0) };
    let (c, _) = super::firmdeals::concession_with_prior(s, &TT::party_key_of(&n.seller), prior);
    let line = N::read_line(n.A0.0, n.t0.0, n.T.0, sw.as_ref().filter(|_| !outbid).map(|o| o.price.0), sw.as_ref().map_or(t, |o| o.m.0),
        match c { Some(c) => n.A0.0 * crate::fmath::exp(-c), None => min(a, ask.0) });
    let book = quiet::firm_book(w, rho_f, b0, n.openedM.0, tb, n.T.0, h, Some(quiet::final_offer(w)), Some(rivals), sw.as_ref().is_some_and(|o| o.r#final == Some(true)), Some(line));
    let mv = quiet::firm_move(&book, t, Some(a), standing(n, by_buyer()).map(|o| o.price.0), n.T.0, if outbid { Some((min(b.bid, w), w)) } else { None });
    match mv {
        FirmMove::Walk(why) => TT::end_talk(s, &id, NegotiationState::Walked, NegotiationWhy::from_js(why), false),
        FirmMove::Offer { price, .. } => { TT::post_standing(neg_mut(s, &id).unwrap(), t, by_buyer(), price, false); }
    }
}

/// firmDeals.ts callForBest: two or more firms met the seller's word: each answers with its best.
fn call_for_best(s: &mut GameState, rm: &Room) {
    let t = s.month.0;
    let li_bbl = rm.bbl.clone();
    let ask = s.listings[rm.li].ask.0;
    let mut met: Vec<(String, usize, f64)> = Vec::new();
    for b in &rm.bids {
        let id = firm_neg_id(&li_bbl, &firm_of(s, b));
        let Some(n) = neg(s, &id) else { continue };
        if n.state != NegotiationState::Open || n.via != NegotiationVia::Listing { continue; }
        let Some(o) = standing(n, by_buyer()) else { continue };
        if o.m.0 != t { continue; }
        let word = min(standing(n, by_seller()).map_or(f64::INFINITY, |x| x.price.0), ask);
        if o.price.0 >= word { met.push((id, b.r, b.bid)); }
    }
    if met.len() < 2 { return; }
    for (id, _, bid) in met {
        let n = neg_mut(s, &id).unwrap();
        let w = n.r#priv.as_ref().and_then(|p| p.W).map_or(0.0, |v| v.0);
        let at = n.offers.iter().rposition(|o| o.by == by_buyer()).unwrap();
        let op = n.offers[at].price.0;
        let px = N::tick_down(min(max(op, bid), max(op, w)));
        if px > op { n.offers[at].price = JsNum(px); }
    }
}

/// firmDeals.ts TapeAnswer: the seller's moves, whether its listing is over, and the talks (bid id = talk id).
struct Answer { moves: Vec<N::Move>, expired: bool, talks: Vec<String> }

/// What the answers read and write as the deals settle.
struct Ctx<'a> { s: &'a mut GameState, p: &'a P, rooms: &'a Rooms<'a>, out: HashSet<String>, answers: HashMap<String, Answer>, signed: HashSet<String>, caps: HashMap<String, (f64, f64)> }

/// firmDeals.ts sellerReview: every standing offer on the listing weighed at once.
fn seller_review(c: &mut Ctx, ri: usize, talks: Vec<String>) -> Answer {
    let s = &mut *c.s;
    let rm = &c.rooms.all[ri];
    let t = s.month.0;
    let li = s.listings[rm.li].clone();
    let bbl = li.bbl.clone();
    let mut raw: Vec<(String, f64, f64)> = Vec::new();
    for nid in talks {
        let n = neg(s, &nid).unwrap();
        if c.out.contains(&format!("{}|{bbl}", party_id(&n.buyer).unwrap_or(""))) { continue; }
        raw.push((nid.clone(), standing(n, by_buyer()).unwrap().price.0, super::seller::p_fail(s, &TT::party_key_of(&n.buyer))));
    }
    let yid = player_neg_id(&bbl);
    let yb = neg(s, &yid).filter(|y| y.via == NegotiationVia::Listing && y.state == NegotiationState::Open
        && s.talks.as_ref().and_then(|x| x.get(&bbl)).is_some_and(|x| x.agreed != Some(true))).and_then(|y| standing(y, by_buyer()).map(|o| o.price.0));
    if let Some(ybp) = yb {
        if !c.out.contains(&format!("player|{bbl}")) {
            let mut sn = TownSnap::new(s, c.p);
            let mut dv = super::streetmonth::DeskViews::new(c.p);
            if super::credit::spendable(s, &mut dv, c.p, &mut sn, true).2 >= round(ybp * T::PSA_DEPOSIT_PCT) {
                raw.push((yid, ybp, super::seller::p_fail(s, "player")));
            }
        }
    }
    let mut ls: Vec<f64> = Vec::new();
    let bids: Vec<N::StandingBid> = raw.iter().enumerate().map(|(k, x)| {
        let mut o = 0.0;
        for (j, y) in raw.iter().enumerate() { if j != k { o = max(o, y.1); } }
        let li_w = N::seller_walk_away(rm.f, if o > 0.0 { Some(o) } else { None });
        ls.push(li_w);
        let n = neg(s, &x.0).unwrap();
        let said = standing(n, by_seller()).map(|o| o.price.0);
        N::StandingBid { id: x.0.clone(), price: x.1, p_fail: Some(x.2), deposit: Some(round(x.1 * T::PSA_DEPOSIT_PCT)),
            counter: Some(min(said.unwrap_or(f64::INFINITY), N::tick_up(max(li.ask.0, li_w)))), line: Some((max(n.A0.0, li_w), n.t0.0)), ..Default::default() }
    }).collect();
    let book = N::SellerBook { a0: li.ask.0, t0: li.listedM.0, t_end: rm.t_end, f: rm.f, rho: li.read.map_or(li.ask.0, |v| v.0) };
    let (moves, expired) = N::seller_answer(&book, t, &bids);
    for (k, x) in raw.iter().enumerate() {
        let n = neg_mut(s, &x.0).unwrap();
        if party_k(&n.buyer) != "firm" { continue; }
        if let Some(pv) = n.r#priv.as_mut() { pv.F = JsNum(rm.f); pv.L = JsNum(ls[k]); pv.G = JsNum(N::seller_target(ls[k], book.rho)); }
    }
    Answer { moves, expired, talks: raw.into_iter().map(|x| x.0).collect() }
}

/// answerTape's acceptOf: the firm's accept on a deed, answered afresh (none for no accept, or the player's).
fn accept_of(c: &mut Ctx, bbl: &str) -> Option<Accept> {
    let talks = TT::firm_talks_on(c.s, bbl);
    accept_from(c, bbl, talks)
}

fn accept_from(c: &mut Ctx, bbl: &str, talks: Vec<String>) -> Option<Accept> {
    let ri = c.rooms.get(bbl)?;
    let a = seller_review(c, ri, talks);
    let m = a.moves.iter().find(|m| m.kind == "accept").cloned();
    c.answers.insert(bbl.to_string(), a);
    let m = m?;
    let n = neg(c.s, &m.id).unwrap().clone();
    if party_k(&n.buyer) != "firm" { return None; }
    let fi = rival_ix(c.s, party_id(&n.buyer).unwrap_or(""))?;
    let rm = &c.rooms.all[ri];
    let r = &c.s.rivals[fi];
    // the room's view (struck at the ask) where it has one, else the cheque's view at the price (chequeView, in equity_need)
    let equity = match &rm.view { Some(v) => TT::equity_need_on(c.s, v.debt_a, v.debt_cap, r, m.price), None => TT::equity_need(c.s, &rm.rec, bbl, r, m.price) };
    Some(Accept { firm_id: r.id.clone(), key: bbl.to_string(), price: m.price, surplus: n.r#priv.as_ref().and_then(|p| p.W).map_or(m.price, |w| w.0) - m.price, equity })
}

/// firmDeals.ts standingRoom: each firm in the room at its standing offer this month, best first.
fn standing_room(s: &GameState, rm: &Room) -> Vec<TapeBid> {
    let mut out: Vec<TapeBid> = Vec::new();
    for b in &rm.bids {
        let Some(n) = neg(s, &firm_neg_id(&rm.bbl, &firm_of(s, b))) else { continue };
        if n.state != NegotiationState::Open { continue; }
        if let Some(o) = standing(n, by_buyer()) { if o.m.0 == s.month.0 { out.push(TapeBid { bid: o.price.0, ..tape_bid(b) }); } }
    }
    out.sort_by(|x, y| y.bid.partial_cmp(&x.bid).unwrap_or(std::cmp::Ordering::Equal));
    out
}

/// firmDeals.ts signPlayer: your standing offer taken, a contract with earnest money.
fn sign_player(s: &mut GameState, p: &P, rm: &Room, px: f64) -> bool {
    let bbl = rm.bbl.clone();
    let (kind, name) = match s.talks.as_ref().and_then(|x| x.get(&bbl)) {
        Some(t0) => (t0.sellerKind, t0.sellerName.clone()),
        None => { let mut sn = TownSnap::new(s, p); TT::seller_of(s, p, &mut sn, &bbl) }
    };
    if TT::strike_deal(s, p, &bbl, px, kind, &name, &rm.rec.address).is_err() { return false; }
    let (dep, close_by) = { let t = s.talks.as_ref().and_then(|x| x.get(&bbl)); (t.and_then(|t| t.deposit).map_or(0.0, |v| v.0), t.and_then(|t| t.closeByM).map_or(s.month.0 + T::CLOSE_WINDOW_M, |v| v.0)) };
    let month = s.month;
    if let Some(n) = neg_mut(s, &player_neg_id(&bbl)) {
        n.state = NegotiationState::Psa;
        n.psa = Some(NegotiationPsa { price: JsNum(px), deposit: JsNum(dep), signedM: month, closeByM: JsNum(close_by), consentByM: None });
    }
    TT::news(s, "deal", format!("{} took your standing offer of {} on {}. Under contract; fund it.", super::talks::cap(&name), TT::money(px), rm.rec.address));
    true
}

/// firmDeals.ts closeOnTape: a firm's accept closed, with the record and the news. False when the cheque did not clear.
fn close_on_tape(s: &mut GameState, p: &P, rm: &Room, a: &Accept) -> bool {
    let Some(fi) = rival_ix(s, &a.firm_id) else { return false };
    let room = standing_room(s, rm);
    let li = s.listings[rm.li].clone();
    let ask_cap = rm.view.as_ref().and_then(|v| {
        let mk = super::land::market_of(&s.econ);
        let lp = LandPx::new(&s.econ, mk.as_ref());
        super::tape::implied_cap(s, &lp, &rm.rec, &li.bbl, li.ask.0, v.cond, Some(v.cond_idx), None)
    });
    // what the firm would pay for the deal it bid on this month (the room's view, struck at the ask), on its books as they
    // stand now: the number it bid, unless it has bought another building since and can no longer pay it
    let limit = {
        let town = Town::new(s, p);
        let o = super::firmplans::PlanOpts::default();
        town.read(s, |lp, recs, _| super::firmplans::firm_limit(s, lp, recs, &s.rivals[fi], &rm.rec, rm.view.as_ref(), &o, rm.lot.as_ref()).map_or(0.0, |l| l.max))
    };
    let mut memo = super::firmend::StreetMemo::new();
    let Some(buyer) = super::buying::rival_buys(s, p, &rm.rec, a.price, Some(fi), None, false, None, false, Some(limit), &mut memo) else { return false };
    if rm.building { TT::note_round_closed(s, &li.bbl, &room, rm.n, ask_cap); }
    let won = firm_neg_id(&li.bbl, &s.rivals[fi].id);
    if neg(s, &won).is_some() { TT::end_talk(s, &won, NegotiationState::Closed, None, false); }
    after_sale(s, p, &li, &rm.rec, buyer, a.price);
    true
}

/// firmDeals.ts afterSale: the trade stamped, a receiver's book settled, the other talks over, the news about you.
fn after_sale(s: &mut GameState, p: &P, li: &Listing, rec: &ParcelRecord, buyer: usize, px: f64) {
    let month = s.month.0;
    s.lastTradeM.get_or_insert_with(JsMap::new).set(&li.bbl, JsNum(month));
    TT::settle_reo(s, li, px);
    let ids: Vec<String> = s.negs.as_ref().map_or_else(Vec::new, |m| m.0.iter()
        .filter(|(_, o)| o.bbl == li.bbl && party_k(&o.buyer) == "firm" && o.state == NegotiationState::Open).map(|(k, _)| k.clone()).collect());
    for id in ids { TT::end_talk(s, &id, NegotiationState::SoldElsewhere, None, false); }
    let (bid, bname) = (s.rivals[buyer].id.clone(), s.rivals[buyer].name.clone());
    let talk = s.talks.as_ref().and_then(|x| x.get(&li.bbl)).cloned();
    if let Some(talk) = talk.filter(|x| x.agreed != Some(true)) {
        if let Some(y) = neg_mut(s, &player_neg_id(&li.bbl)) { y.state = NegotiationState::SoldElsewhere; }
        let ts = s.talks.as_mut().unwrap();
        ts.remove(&li.bbl);
        if ts.is_empty() { s.talks = None; }
        let beaten = s.beaten.get_or_insert_with(Vec::new);
        beaten.insert(0, Beat { bbl: li.bbl.clone(), firmId: bid.clone(), firm: bname.clone(), m: JsNum(month), yours: talk.yourPrice, theirs: JsNum(px) });
        beaten.truncate(24);
        let before = s.street.as_ref().and_then(|x| x.get(&bid)).map_or(0.0, |x| x.beats.0);
        let tt = TT::tie(s, &bid);
        tt.beats = JsNum(tt.beats.0 + 1.0);
        let last = s.beaten.as_ref().unwrap().iter().skip(1).any(|b| b.firmId == bid);
        let history = if before > 0.0 && last {
            const W: [&str; 6] = ["", "", "Second", "Third", "Fourth", "Fifth"];
            let k = before + 1.0;
            let word = if k.fract() == 0.0 && (0.0..6.0).contains(&k) { W[k as usize].to_string() } else { format!("{}th", crate::fmt::number_to_string(k)) };
            format!(" {word} time they have outbid you.")
        } else { String::new() };
        TT::news(s, "warn", format!("Outbid · {} · {bname} paid {} vs your {}.{history}", rec.address, TT::money(px), TT::money(talk.yourPrice.0)));
        return;
    }
    let mut sn = TownSnap::new(s, p);
    let keys: Vec<String> = s.holdings.0.iter().map(|(_, h)| h.bbl.clone()).collect();
    let mut on_block = false;
    for b in &keys { if lots::resolve_rec(p, s, &mut sn, b).is_some_and(|r| r.block == rec.block) { on_block = true; } }
    if on_block || s.street.as_ref().is_some_and(|x| x.get(&bid).is_some()) {
        let text = if on_block { format!("{bname} took {} at {} — on your block.", rec.address, TT::money(px)) } else { format!("{bname} took {} at {}. Prior counterparty.", rec.address, TT::money(px)) };
        TT::news(s, "info", text);
    }
}

/// firmDeals.ts answerTape: the sellers answer, the deals close, the tape is pruned.
fn answer_tape(s: &mut GameState, p: &P, rooms: &Rooms, mut drop: HashSet<String>, half_built: Vec<(usize, ParcelRecord)>) {
    let t = s.month.0;
    let mut keys: Vec<String> = rooms.by.iter().map(|x| x.0.clone()).collect();
    keys.sort();
    let mut c = Ctx { s, p, rooms, out: HashSet::new(), answers: HashMap::new(), signed: HashSet::new(), caps: HashMap::new() };
    let mut pending: Vec<Accept> = Vec::new();
    {
        // This pass writes private negotiation targets only. After it, every
        // retry reads the live book because contracts can close or fall out.
        let mut standing = TT::standing_by_deed(c.s);
        for bbl in &keys {
            let talks = standing.remove(bbl).unwrap_or_default();
            if let Some(x) = accept_from(&mut c, bbl, talks) { pending.push(x); }
        }
    }

    // ---- D (the player's): a standing offer of yours the seller took is a contract
    for bbl in &keys {
        let px = c.answers.get(bbl).and_then(|a| a.moves.iter().find(|m| m.kind == "accept")).filter(|m| neg(c.s, &m.id).is_some_and(|n| party_k(&n.buyer) == "player")).map(|m| m.price);
        let Some(px) = px else { continue };
        if sign_player(c.s, p, &rooms.all[rooms.get(bbl).unwrap()], px) { c.signed.insert(bbl.clone()); continue; }
        c.out.insert(format!("player|{bbl}"));
        pending.retain(|a| a.key != *bbl);
        if let Some(again) = accept_of(&mut c, bbl) { pending.push(again); }
    }

    // ---- C and D: settle the firms' accepts, then close them in deed order
    let mut sold: HashMap<String, f64> = HashMap::new();
    let mut walked: Vec<Accept> = Vec::new();
    let mut pass = 0;
    while !pending.is_empty() && pass < 1_000 {
        pass += 1;
        let acc: Vec<Accept> = pending.drain(..).filter(|a| !c.signed.contains(&a.key)).collect();
        c.caps.clear();
        let cell = std::cell::RefCell::new(&mut c);
        let mut local_out: HashSet<String> = HashSet::new();
        let (kept, dropped) = TT::settle(acc, &mut |id: &str| {
            let mut c = cell.borrow_mut();
            if let Some(v) = c.caps.get(id) { return *v; }
            let fi = rival_ix(c.s, id).unwrap();
            let k = super::room::deal_room(c.s, &c.s.rivals[fi], None, None);
            let town = Town::new(c.s, c.p);
            let eq = town.read(c.s, |lp, recs, _| super::room::equity_room(c.s, lp, recs, &c.s.rivals[fi], None));
            c.caps.insert(id.to_string(), (k, eq));
            (k, eq)
        }, &mut local_out, &mut |key: &str, o: &HashSet<String>| {
            let mut c = cell.borrow_mut();
            for x in o { c.out.insert(x.clone()); }
            if c.signed.contains(key) { return None; }
            accept_of(&mut c, key)
        });
        walked.extend(dropped);
        for a in kept {
            let rm = &rooms.all[rooms.get(&a.key).unwrap()];
            if close_on_tape(c.s, p, rm, &a) { sold.insert(a.key.clone(), a.price); continue; }
            c.out.insert(format!("{}|{}", a.firm_id, a.key));
            if let Some(again) = accept_of(&mut c, &a.key) { pending.push(again); }
        }
    }
    let Ctx { s, answers, signed, .. } = c;

    // ---- E: counters, and the street's evidence on the deeds that did not sell
    // The caps the failed rounds print are read first, shared out: a round's offers stand as they are until its own turn,
    // and nothing written below (the talks, the news, the tapes and their indexes) is read for them.
    let failed: Vec<(usize, Vec<TapeBid>)> = rooms.by.iter().filter(|(bbl, ri)| rooms.all[*ri].building && !sold.contains_key(bbl) && !signed.contains(bbl)
        && answers.get(bbl).is_some_and(|a| !a.expired) && !(t - s.listings[rooms.all[*ri].li].listedM.0 < T::PREMARKET_M))
        .map(|(_, ri)| (*ri, standing_room(s, &rooms.all[*ri]))).filter(|x| !x.1.is_empty()).collect();
    let caps = {
        let (st, mk): (&GameState, _) = (s, super::land::market_of(&s.econ));
        let sn = std::cell::RefCell::new(TownSnap::new(st, p));
        super::lanes::read(st, &LandPx::new(&st.econ, mk.as_ref()), &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), failed.len(), 2, |lp, _, i| {
            let rm = &rooms.all[failed[i].0];
            TT::failed_round_caps(st, lp, &rm.rec, &st.listings[rm.li], &failed[i].1, rm.view.as_ref())
        })
    };
    let mut caps: HashMap<usize, Option<(f64, f64)>> = failed.into_iter().map(|x| x.0).zip(caps).collect();
    for (bbl, ri) in &rooms.by {
        let rm = &rooms.all[*ri];
        if sold.contains_key(bbl) || signed.contains(bbl) { continue; }
        let Some(a) = answers.get(bbl) else { continue };
        if a.expired {
            for id in &a.talks { if neg(s, id).is_some_and(|n| party_k(&n.buyer) == "firm") { TT::end_talk(s, id, NegotiationState::Expired, None, false); } }
            continue;
        }
        for m in &a.moves {
            if m.kind != "counter" { continue; }
            let Some(n) = neg(s, &m.id).filter(|n| a.talks.contains(&m.id) && n.state == NegotiationState::Open) else { continue };
            if party_k(&n.buyer) == "firm" { TT::post_standing(neg_mut(s, &m.id).unwrap(), t, by_seller(), m.price, m.fin); continue; }
            let o = NegOffer { m: JsNum(t), by: by_seller(), price: JsNum(m.price), r#final: if m.fin { Some(true) } else { None }, terms: None };
            if standing(n, by_seller()).is_some_and(|x| x.m.0 == t) { continue; }
            neg_mut(s, &m.id).unwrap().offers.push(o);
            let (_, _, top_n) = TT::standing_top(s, bbl);
            let (kind, name) = match s.talks.as_ref().and_then(|x| x.get(bbl)) {
                Some(tk) => (tk.sellerKind, tk.sellerName.clone()),
                None => { let mut sn = TownSnap::new(s, p); TT::seller_of(s, p, &mut sn, bbl) }
            };
            let text = format!("{} came back at {}{}.", super::talks::cap(&name), TT::money(m.price), if m.fin { ", final" } else { "" })
                + &if top_n > 0 { format!(" {top_n} firm{} in talks with offers standing.", if top_n == 1 { "" } else { "s" }) } else { String::new() };
            let n = neg(s, &m.id).unwrap().clone();
            super::talks::mirror_talk(s, &n, kind, &name, Some(&text));
        }
        let li = s.listings[rm.li].clone();
        if t - li.listedM.0 < T::PREMARKET_M { continue; }
        let room = standing_room(s, rm);
        if room.is_empty() { continue; }
        if rm.building {
            match caps.remove(ri) {
                Some(c) => {
                    debug_assert_eq!(c, TT::failed_round_caps(s, &LandPx::new(&s.econ, super::land::market_of(&s.econ).as_ref()), &rm.rec, &li, &room, rm.view.as_ref()));
                    TT::note_failed_round(s, &rm.rec, &li, &room, rm.n, rm.view.as_ref(), c)
                }
                None => TT::note_round_failed(s, &rm.rec, &li, &room, rm.n, rm.view.as_ref()),
            }
        }
        else { TT::note_land_round_failed(s, &rm.rec, &li, &room); }
    }

    // ---- the market has answered: a voluntary listing at its own reserve that met nobody is withdrawn
    let met: HashSet<String> = walked.iter().map(|d| d.key.clone()).collect();
    for (bbl, ri) in &rooms.by {
        if sold.contains_key(bbl) || signed.contains(bbl) || met.contains(bbl) || s.talks.as_ref().is_some_and(|x| x.get(bbl).is_some()) { continue; }
        let li = &s.listings[rooms.all[*ri].li];
        if t - li.listedM.0 < T::PREMARKET_M { continue; }
        if TT::voluntary_at_reserve(li) {
            let ask = li.ask;
            drop.insert(bbl.clone());
            s.withdrawn.get_or_insert_with(JsMap::new).set(bbl, GameStateWithdrawnEntry { m: JsNum(t), ask });
        }
    }

    // ---- half-built lots: today's path (the builders' residual at the ask)
    for (i, rec) in &half_built {
        let li = s.listings[*i].clone();
        let mut memo = super::firmend::StreetMemo::new();
        let Some(buyer) = super::buying::rival_buys(s, p, rec, li.ask.0, None, None, false, None, false, None, &mut memo) else { continue };
        sold.insert(li.bbl.clone(), li.ask.0);
        after_sale(s, p, &li, rec, buyer, li.ask.0);
    }

    if !sold.is_empty() || !drop.is_empty() { s.listings.retain(|l| !sold.contains_key(&l.bbl) && !drop.contains(&l.bbl)); }
    TT::prune_firm_negs(s);
}

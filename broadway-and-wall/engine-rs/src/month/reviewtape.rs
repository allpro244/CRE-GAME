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
struct Room<'m> { first_ask: usize, li: usize, bbl: String, rec: ParcelRecord, building: bool, bids: Vec<Bid>, n: f64, view: Option<DealView>, floor: f64, f: f64, t_end: f64, lot: Option<super::firmplans::Lot<'m>>, owners: Vec<super::privatebuyers::Offer> }
/// One firm's place in the room of one listing (TapeAsk): the room, its bid there, its read and the tape's pace.
struct Ask { rm: usize, b: usize, rho_f: f64, h: f64 }

/// The rooms: each room made, and the Map by deed (its key at its first insertion, its value the latest room).
/// `at`: each deed's place in `by`, never walked.
struct Rooms<'m> { all: Vec<Room<'m>>, by: Vec<(String, usize)>, at: crate::fxhash::FxMap<String, usize> }
impl Rooms<'_> {
    fn get(&self, bbl: &str) -> Option<usize> { self.at.get(bbl).map(|&k| self.by[k].1) }
    fn set(&mut self, bbl: &str, i: usize) { match self.at.get(bbl) { Some(&k) => self.by[k].1 = i, None => { self.at.insert(bbl.to_string(), self.by.len()); self.by.push((bbl.to_string(), i)); } } }
}

fn firm_of<'a>(s: &'a GameState, b: &Bid) -> &'a str { &s.rivals[b.r].id }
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
            super::buying::rival_buys(s, p, &rec, px, Some(ri), None, false, None, false, &mut memo)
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
    // talks on a listing that has gone end with it, also where the building has been listed again since. `open`: the
    // firms' other open talks, by their places in s.negs. A place holds until the tape is pruned: none is let go before,
    // and a new one goes last.
    let mut open: Vec<usize> = Vec::new();
    {
        let listed: crate::fxhash::FxMap<&str, f64> = s.listings.iter().map(|l| (l.bbl.as_str(), l.listedM.0)).collect();
        for (at, (_, n)) in s.negs.iter_mut().flat_map(|m| &mut m.0).enumerate() {
            if n.state != NegotiationState::Open || party_k(&n.buyer) != "firm" { continue; }
            if n.via != NegotiationVia::Listing || listed.get(n.bbl.as_str()).is_some_and(|m| *m <= n.t0.0) { open.push(at); }
            else { (n.state, n.why) = (NegotiationState::Expired, Some(NegotiationWhy::Situation)); }
        }
    }
    // Freeze the same pre-review parcel reads used for class hazards. The
    // first pass changes listing terms, never the underlying parcels.
    let records: Vec<Option<ParcelRecord>> = {
        let st: &GameState = s;
        let sn = std::cell::RefCell::new(TownSnap::new(st, p));
        super::lanes::read(st, &LandPx::new(&st.econ, None), &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), st.listings.len(), 32, |_, recs, i| recs(&st.listings[i].bbl))
    };
    let classes: Vec<_> = records.iter().map(|r| r.as_ref().map_or("land", |x| x.class.as_str())).collect();
    let mut hz: HashMap<String, f64> = HashMap::new();
    let mut drop: HashSet<String> = HashSet::new();
    let mut half_built: Vec<(usize, ParcelRecord)> = Vec::new();
    let mk = super::land::market_of(&s.econ);
    let mut rooms = Rooms { all: Vec::new(), by: Vec::new(), at: Default::default() };
    let mut asks: Vec<Ask> = Vec::new();

    // ---- A. the rooms, and each firm's move (firmDeals.ts: inside withRoomMemo, each firm's line room and ticket
    // read once for the pass, to callForBest)
    let memo = super::room::room_memo_scope();
    let mut looks: bidround::Looks = s.rivals.iter_mut().map(|r| r.looks.take()).collect();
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
    // The rooms go by steps. What a room takes of its deed alone (the floor its loan holds the seller to, the seller's own
    // read, the deal at its ask, the lot's schemes) is read for every listing, shared out. Then the rooms fill one after
    // another (a look spent in one is not there for the next), and then every bid in every room is struck, shared out.
    // Each step writes only a listing's own reserve and read, which no other listing's room takes. With a deed of the
    // player's on the tape, or a deed on it twice (its second room reads the looks its first left), they go one by one.
    let mut met = HashSet::new();
    let one_by_one = own_deeds || active.iter().any(|(i, ..)| !met.insert(s.listings[*i].bbl.as_str()));
    std::mem::drop(met);
    let step = if one_by_one { 1 } else { active.len().max(1) };
    let mut active = active.into_iter();
    loop {
        let now: Vec<(usize, ParcelRecord, bool)> = active.by_ref().take(step).collect();
        if now.is_empty() { break; }
        let own: Vec<Option<f64>> = now.iter().map(|(i, rec, _)| own_deeds.then(|| {
            let (bbl, grade) = (s.listings[*i].bbl.clone(), super::flats::grade_of(s, rec));
            super::planning::market_appraisal(s, p, rec, &bbl, Some(grade))
        })).collect();
        let reads = {
            let st: &GameState = s;
            let sn = std::cell::RefCell::new(TownSnap::new(st, p));
            super::lanes::read(st, &LandPx::new(&st.econ, mk.as_ref()), &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), now.len(), 2, |lp, _, k| {
                let (i, rec, building) = &now[k];
                let li = &st.listings[*i];
                let bbl = li.bbl.as_str();
                // the building is appraised only where a loan on it could hold the seller to a floor
                let floor = if *building && li.reserve.is_some_and(|r| r.0 > 0.0) {
                    let firm = crate::state::firm_of(&st.rivals, bbl).filter(|&fi| super::workout::row_on(st, &st.rivals[fi].id, bbl).is_some_and(|x| x.balance.0 > 0.0));
                    firm.and_then(|fi| {
                        let grade = super::flats::grade_of(st, rec);
                        let appr = own[k].unwrap_or_else(|| super::planning::street_appraisal(st, lp, rec, bbl, Some(grade)));
                        super::seller::short_sale_floor(st, &st.rivals[fi], rec, bbl, appr, Some(super::value::noi_yr(rec, &st.econ, grade, false, None)))
                    })
                } else { None };
                let read = li.read.is_none().then(|| {
                    let x = super::sellerread::seller_read_of(st, lp, p, rec, bbl, li.ask.0, li.holder.as_deref());
                    round(if x != 0.0 && !x.is_nan() { x } else { li.ask.0 })
                });
                let view = if *building { bidround::round_view(st, lp, rec, &round_listing(li)) } else { None };
                // (its schemes are worked out when a firm that builds or banks first asks)
                let lot = mk.as_ref().and_then(|mk| super::firmplans::lot_of(st, rec, mk));
                let land = view.as_ref().map_or_else(|| lp.value(rec), |v| v.land);
                (floor, read, view, lot, land)
            })
        };
        for ((i, ..), (floor, read, ..)) in now.iter().zip(&reads) {
            let li = &mut s.listings[*i];
            if let Some(fl) = *floor { if fl < li.reserve.unwrap().0 { li.reserve = Some(JsNum(round(fl / 1000.0) * 1000.0)); } }
            if let Some(v) = *read { li.read = Some(JsNum(v)); }
        }
        let st: &GameState = s;
        let lp = LandPx::new(&st.econ, mk.as_ref());
        let sn = std::cell::RefCell::new(TownSnap::new(st, p));
        let recs = |b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b);
        let rls: Vec<_> = now.iter().map(|(i, ..)| round_listing(&st.listings[*i])).collect();
        // (a building with no deal at its ask has no room, and no look is asked for)
        let has_room: Vec<bool> = now.iter().zip(&reads).map(|((_, _, building), (_, _, view, ..))| !building || view.is_some()).collect();
        bidround::hand_out_looks(st, &lp, &recs, &mut looks, now.iter().zip(&has_room).filter(|x| *x.1).map(|((_, rec, _), _)| rec.bbl.as_str()));
        let able = super::lanes::read(st, &lp, &recs, now.len(), 8, |_, _, k| {
            let (_, rec, building) = &now[k];
            if has_room[k] { bidround::able_firms(st, rec, &rls[k], !building, &looks) } else { None }
        });
        let opened: Vec<_> = now.into_iter().zip(reads).zip(rls.into_iter().zip(able)).map(|(((i, rec, building), (_, _, view, lot, land)), (rl, able))| {
            let round = if !building { Some(bidround::open_land_round(st, &lp, &recs, &rec, &rl, Some(&mut looks), able)) }
                else { view.map(|v| bidround::open_round(st, &lp, &recs, &rec, &rl, v, Some(&mut looks), able)) };
            (i, rec, building, rl, round, lot, land)
        }).collect();
        let turns: Vec<(usize, usize)> = opened.iter().enumerate().flat_map(|(o, x)| (0..x.4.as_ref().map_or(0, |r| r.count())).map(move |k| (o, k))).collect();
        let struck = super::lanes::read(st, &lp, &recs, turns.len(), 2, |lp, recs, j| {
            let (_, rec, _, rl, round, lot, _) = &opened[turns[j].0];
            round.as_ref().unwrap().bid(st, lp, recs, turns[j].1, rec, rl, lot.as_ref())
        });
        let mut struck = struck.into_iter();
        let mut looked = Vec::with_capacity(opened.len());
        for (i, rec, building, rl, round, lot, land) in opened {
            let floor = rl.floor.unwrap_or_else(|| bidround::purse_floor(&rl));
            let (bids, n, view) = match round {
                Some(r) => {
                    let bids: Vec<Bid> = struck.by_ref().take(r.count()).flatten().collect();
                    looked.push(r.looked(&bids, &rl));
                    bidround::close_round(r, bids, &rl)
                }
                None => (Vec::new(), 0.0, None),
            };
            let ri = rooms.all.len();
            let cls = rec.class.as_str().to_string();
            let h = *hz.entry(cls.clone()).or_insert_with(|| super::firmdeals::class_hazard(st, &classes, &cls));
            let first_ask = asks.len();
            for k in 0..bids.len() {
                asks.push(Ask { rm: ri, b: k, rho_f: land, h });
            }
            let li = &st.listings[i];
            rooms.set(&li.bbl, ri);
            rooms.all.push(Room { first_ask, li: i, bbl: li.bbl.clone(), rec, building, bids, n, view, floor, f: TT::listing_reserve(li), t_end: TT::last_month_of(st, li), lot, owners: Vec::new() });
        }
        bidround::note_looks(&mut looks, &looked);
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
    private_offers(s, p, &mut rooms, &mk);

    // each firm keeps the pursuits its team can carry, struck once over the whole tape
    let (kept, dropped, forgone, order) = tape_pursuits(s, &rooms, &asks, &open);
    for r in s.rivals.iter_mut() {
        match forgone.get(&r.id) { Some(v) => r.forgone = Some(RivalForgone { m: JsNum(t), v: JsNum(round(*v)) }), None => if r.forgone.is_some() { r.forgone = None; } }
    }
    // the open firm talks on each deed in a room, by the deed's place in `rooms.by`
    let mut on_deed: Vec<Vec<usize>> = vec![Vec::new(); rooms.by.len()];
    for nid in open {
        let n = talk_at(s, nid);
        if n.via != NegotiationVia::Listing { continue; }
        if let Some(&at) = rooms.at.get(&n.bbl) { on_deed[at].push(nid); }
    }
    let your_talk = |s: &GameState, bbl: &str| -> bool {
        let Some(y) = neg(s, &player_neg_id(bbl)) else { return false };
        y.via == NegotiationVia::Listing && y.state == NegotiationState::Open && s.talks.as_ref().and_then(|x| x.get(bbl)).is_some_and(|x| x.agreed != Some(true))
    };
    let mut others: Vec<f64> = vec![0.0; rooms.all.len()];
    for (bbl, ri) in &rooms.by {
        let room = &rooms.all[*ri];
        let here = kept[room.first_ask..room.first_ask + room.bids.len()].iter().filter(|k| **k).count() as f64;
        others[*ri] = here - 1.0 + if your_talk(s, bbl) { 1.0 } else { 0.0 };
    }
    // Making offers does not change the buyer record. Reuse the population
    // statistics, while still reading each seller's own history separately.
    let prior = super::firmdeals::concession_prior(s);
    let mut replaced: HashSet<usize> = HashSet::new();
    // A move writes the firm's own talk on the deed and reads no other: worked out shared out, written in their order.
    for now in order.chunks(if one_by_one { 1 } else { order.len().max(1) }) {
        let st: &GameState = s;
        let moves = super::lanes::each(now.len(), 8, |j| {
            let x = &asks[now[j]];
            firm_on_listing(st, &rooms.all[x.rm], x.b, x.rho_f, x.h, others[x.rm], prior)
        });
        let mut old = Vec::with_capacity(moves.len());
        for (had, n, in_place_of) in moves.into_iter().flatten() {
            let Some(at) = had else { let id = n.id.clone(); s.negs.get_or_insert_with(JsMap::new).set(&id, n); continue };
            let talk = &mut s.negs.as_mut().unwrap().0[at];
            debug_assert_eq!(talk.0, n.id);
            old.push(std::mem::replace(&mut talk.1, n));
            if in_place_of { replaced.insert(at); }
        }
        super::lanes::let_go(old);
    }
    // A talk past its chase ends on the firm's walk-away price, read once more. What that takes of the deed alone (the deal
    // at the street's appraisal, a desk's advance at the ask) is the same whoever asks, and the walk below writes only the
    // talks: read once a room, shared out.
    let late = |s: &GameState, n: &Negotiation, fi: usize| t >= min(super::firmdeals::chase_ends(s, &s.rivals[fi], n.openedM.0), n.T.0);
    let mut walks: HashMap<usize, f64> = HashMap::new();
    // (each firm's place by its number: a walk of the firms for every talk; none comes or goes here)
    let firm_at: crate::fxhash::FxMap<String, usize> = s.rivals.iter().enumerate().rev().map(|(i, r)| (r.id.clone(), i)).collect();
    let firm_ix = |s: &GameState, id: &str| { let at = firm_at.get(id).copied(); debug_assert_eq!(at, rival_ix(s, id)); at };
    if !own_deeds {
        let st: &GameState = s;
        // the talks the walk below reads a price for: (the room, the firm, the talk)
        let mut due: Vec<usize> = Vec::new();
        let mut late_talks: Vec<(usize, usize, usize)> = Vec::new();
        for ((bbl, ri), ids) in rooms.by.iter().zip(&on_deed) {
            for &nid in ids {
                if replaced.contains(&nid) || dropped.contains(&nid) { continue; }
                let n = talk_at(st, nid);
                if n.state != NegotiationState::Open || n.r#priv.is_none() { continue; }
                let Some(fi) = firm_ix(st, party_id(&n.buyer).unwrap_or("")) else { continue };
                if rooms.all[*ri].bids.iter().any(|b| b.r == fi) || !late(st, n, fi) || super::room::deal_room(st, &st.rivals[fi], Some(bbl), None) <= 0.0 { continue; }
                if due.last() != Some(ri) { due.push(*ri); }
                late_talks.push((due.len() - 1, fi, nid));
            }
        }
        let sn = std::cell::RefCell::new(TownSnap::new(st, p));
        let (lp, recs) = (LandPx::new(&st.econ, mk.as_ref()), |b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b));
        let reads: Vec<DeedRead> = super::lanes::read(st, &lp, &recs, due.len(), 2, |lp, _, i| {
            let rm = &rooms.all[due[i]];
            (super::firmdeals::street_view(st, lp, &rm.rec, false), super::firmdeals::cheque_view(st, lp, &rm.rec, &rm.bbl, st.listings[rm.li].ask.0, false))
        });
        let ws = super::lanes::read(st, &lp, &recs, late_talks.len(), 2, |lp, recs, i| { let (d, fi, _) = late_talks[i]; walk_on(st, lp, recs, fi, &rooms.all[due[d]], &reads[d]) });
        walks.extend(late_talks.iter().map(|x| x.2).zip(ws));
    }
    for ((bbl, ri), ids) in rooms.by.iter().zip(on_deed) {
        let room = &rooms.all[*ri];
        for nid in ids {
            // a talk replaced in the rooms is a detached object: nothing done to it reaches the state
            if replaced.contains(&nid) { continue; }
            let n = talk_at(s, nid);
            if n.state != NegotiationState::Open { continue; }
            let id = party_id(&n.buyer).unwrap_or("");
            // the firm's own bid in the room, if it made one: a pursuit it kept, or one its team cannot carry
            let bid = room.bids.iter().position(|b| s.rivals[b.r].id == id).map(|k| kept[room.first_ask + k]);
            if bid == Some(true) { continue; }
            if bid.is_some() || dropped.contains(&nid) { end_talk_at(s, nid, NegotiationState::Walked, NegotiationWhy::Pursuit); continue; }
            let Some(fi) = firm_ix(s, id) else { end_talk_at(s, nid, NegotiationState::Expired, NegotiationWhy::Situation); continue };
            // (a firm that buys nothing new any more leaves the table; it would have stood there with no way to close)
            if super::room::buys_no_more(s, &s.rivals[fi]) { end_talk_at(s, nid, NegotiationState::Walked, NegotiationWhy::Pursuit); continue; }
            if late(s, n, fi) {
                if super::room::deal_room(s, &s.rivals[fi], Some(bbl), None) <= 0.0 { continue; }
                if n.r#priv.is_some() {
                    let ask = s.listings[room.li].ask.0;
                    let w = match walks.get(&nid) {
                        Some(&w) => { debug_assert_eq!(w.to_bits(), walk_today_of(s, p, fi, &room.rec, bbl, ask).to_bits()); w }
                        None => walk_today_of(s, p, fi, &room.rec, bbl, ask),
                    };
                    s.negs.as_mut().unwrap().0[nid].1.r#priv.as_mut().unwrap().W = Some(JsNum(w));
                }
                end_talk_at(s, nid, NegotiationState::Walked, NegotiationWhy::PastLimit);
            }
        }
    }
    // more than one buyer met the ask: best and final this month
    let best = {
        let st: &GameState = s;
        super::lanes::each(rooms.by.len(), 32, |k| { let (bbl, ri) = &rooms.by[k]; if your_talk(st, bbl) { Vec::new() } else { call_for_best(st, &rooms.all[*ri]) } })
    };
    for (id, at, px) in best.into_iter().flatten() { neg_mut(s, &id).unwrap().offers[at].price = JsNum(px); }
    std::mem::drop(memo);

    // ---- B to the end
    answer_tape(s, p, &rooms, drop, half_built);
    super::lanes::let_go(rooms.all);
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
/// walk_today_of on the deed's own reads and the lot's schemes, already made on the market of `lp`.
fn walk_on(s: &GameState, lp: &LandPx, recs: super::room::Recs, fi: usize, rm: &Room, (view, cheque): &DeedRead) -> f64 {
    let r = &s.rivals[fi];
    let lim = super::firmdeals::limit_today(s, lp, recs, r, &rm.rec, view.as_ref(), rm.lot.as_ref());
    super::firmdeals::walk_on_cheque(s, lp, recs, r, &rm.bbl, lim, *cheque)
}

/// The talk at a place in s.negs.
fn talk_at(s: &GameState, at: usize) -> &Negotiation { &s.negs.as_ref().unwrap().0[at].1 }
/// firmDeals.ts endTalk of the talk at a place in s.negs, no door shut.
fn end_talk_at(s: &mut GameState, at: usize, state: NegotiationState, why: NegotiationWhy) {
    let n = &mut s.negs.as_mut().unwrap().0[at].1;
    (n.state, n.why) = (state, Some(why));
}

/// firmDeals.ts tapePursuits: (whether each ask is kept, dropped idle talks, each firm's forgone surplus, the order its moves run).
/// `open`: the firms' open talks, by their places in s.negs, in its order; the dropped ones too are told by their places.
fn tape_pursuits(s: &GameState, rooms: &Rooms, asks: &[Ask], open: &[usize]) -> (Vec<bool>, HashSet<usize>, HashMap<String, f64>, Vec<usize>) {
    // a firm by its number: the roster's first of its id, or past the roster for a talk whose firm is gone
    let mut names: Vec<&str> = s.rivals.iter().map(|r| r.id.as_str()).collect();
    let mut ix: crate::fxhash::FxMap<&str, usize> = Default::default();
    for (i, r) in s.rivals.iter().enumerate() { ix.entry(r.id.as_str()).or_insert(i); }
    let firm_at: Vec<usize> = s.rivals.iter().map(|r| ix[r.id.as_str()]).collect();
    let mut present: crate::fxhash::FxMap<(usize, usize), ()> = Default::default();
    for x in asks { let rm = &rooms.all[x.rm]; present.insert((firm_at[rm.bids[x.b].r], rooms.at[&rm.bbl]), ()); }
    let mut held: Vec<f64> = vec![0.0; names.len()];
    let mut idle: Vec<Vec<usize>> = vec![Vec::new(); names.len()];
    for &nid in open {
        let n = talk_at(s, nid);
        let id = party_id(&n.buyer).unwrap_or("");
        let f = *ix.entry(id).or_insert_with(|| { names.push(id); held.push(0.0); idle.push(Vec::new()); names.len() - 1 });
        let Some(&at) = rooms.at.get(&n.bbl).filter(|_| n.via == NegotiationVia::Listing) else { held[f] += 1.0; continue };
        if present.contains_key(&(f, at)) { continue; }
        idle[f].push(nid);
    }
    // (ask, score, surplus) by firm, in the asks' order
    let scores = super::lanes::each(asks.len(), 32, |k| {
        let x = &asks[k];
        let rm = &rooms.all[x.rm];
        let li = &s.listings[rm.li];
        let b = &rm.bids[x.b];
        let n = neg(s, &firm_neg_id(&li.bbl, firm_of(s, b)));
        let ours = n.filter(|n| n.via == NegotiationVia::Listing && n.t0.0 >= li.listedM.0);
        let line = ours.filter(|n| n.state == NegotiationState::Open || n.state == NegotiationState::Walked);
        let w = super::firmdeals::firm_w(b.max, Some(b.afford));
        let a = min(line.and_then(|l| standing(l, by_seller()).map(|o| o.price.0)).unwrap_or(f64::INFINITY), li.ask.0);
        if ours.is_some_and(|n| still_too_dear(n, a, w)) { return None; }
        let score = super::napkin::gain(w, a);
        Some((firm_at[b.r], (k, score, if a.is_finite() { w - a } else { 0.0 })))
    });
    let mut by: Vec<Vec<(usize, f64, f64)>> = vec![Vec::new(); names.len()];
    for (f, x) in scores.into_iter().flatten() { by[f].push(x); }
    let (mut kept, mut dropped, mut forgone, mut order) = (vec![false; asks.len()], HashSet::new(), HashMap::new(), Vec::new());
    let mut firms: Vec<usize> = (0..names.len()).filter(|&f| !by[f].is_empty() || !idle[f].is_empty()).collect();
    firms.sort_by_key(|&f| names[f]);
    let bbl_of = |k: usize| -> &str { &rooms.all[asks[k].rm].bbl };
    let cmp_str = |a: &str, b: &str| if a < b { -1.0 } else if a > b { 1.0 } else { 0.0 };
    for f in firms {
        let (id, mut list, mut still) = (names[f], std::mem::take(&mut by[f]), std::mem::take(&mut idle[f]));
        super::firmops::js_sort_by(&mut list, |p, q| { let d = q.1 - p.1; if d != 0.0 && !d.is_nan() { d } else { cmp_str(bbl_of(p.0), bbl_of(q.0)) } });
        let r = match list.first() { Some(e) => Some(rooms.all[asks[e.0].rm].bids[asks[e.0].b].r), None => rival_ix(s, id) };
        let mut room = r.map_or(f64::INFINITY, |ri| TT::talk_room(s, &s.rivals[ri])) - held[f];
        if room < list.len() as f64 {
            let at = max(0.0, room);
            if let Some(first) = list.get(at as usize) { if first.2 > 0.0 { forgone.insert(id.to_string(), first.2); } }
        }
        for e in &list { let go = room > 0.0; room -= 1.0; if go { kept[e.0] = true; order.push(e.0); } }
        if room < still.len() as f64 {
            let idle_score = |nid: usize| -> f64 {
                let n = talk_at(s, nid);
                let a = standing(n, by_seller()).map(|o| o.price.0).or_else(|| rooms.get(&n.bbl).map(|ri| s.listings[rooms.all[ri].li].ask.0)).unwrap_or(0.0);
                match n.r#priv.as_ref().and_then(|p| p.W) { Some(w) if a > 0.0 => super::napkin::gain(w.0, a), _ => f64::NEG_INFINITY }
            };
            super::firmops::js_sort_by(&mut still, |&p, &q| {
                let d = idle_score(q) - idle_score(p);
                if d != 0.0 && !d.is_nan() { d } else { cmp_str(&talk_at(s, p).bbl, &talk_at(s, q).bbl) }
            });
            let from = max(0.0, room) as usize;
            dropped.extend(&still[from.min(still.len())..]);
        }
    }
    (kept, dropped, forgone, order)
}

/// A firm that walked because the price was past its limit is back when the price `a` comes down to what it would pay, `w`:
/// the broker rings everyone who looked when an owner cuts its price.
fn still_too_dear(n: &Negotiation, a: f64, w: f64) -> bool { n.state == NegotiationState::Walked && n.why == Some(NegotiationWhy::PastLimit) && a > w }

/// firmDeals.ts firmOnListing: one firm in the room of one listing, its move this month: the place in s.negs of the talk
/// it has on the deed (None: it has none), the talk as the move leaves it, and whether that is a new one in the place of
/// another (None: no move).
fn firm_on_listing(s: &GameState, rm: &Room, bk: usize, rho_f: f64, h: f64, rivals: f64, prior: Option<(f64, f64)>) -> Option<(Option<usize>, Negotiation, bool)> {
    use NegotiationState::{Open, Walked};
    let t = s.month.0;
    let b = &rm.bids[bk];
    let li = &s.listings[rm.li];
    let (ask, expires) = (li.ask, li.expiresM.0);
    let id = firm_neg_id(&rm.bbl, firm_of(s, b));
    let at = s.negs.as_ref().and_then(|m| m.position(&id));
    let had = at.map(|at| talk_at(s, at));
    // the talk it has here, on this listing
    let ours = had.filter(|n| n.via == NegotiationVia::Listing && n.t0.0 >= li.listedM.0);
    if ours.is_some_and(|n| still_too_dear(n, min(standing(n, by_seller()).map_or(f64::INFINITY, |o| o.price.0), ask.0), super::firmdeals::firm_w(b.max, Some(b.afford)))) { return None; }
    let on = ours.filter(|n| n.state == Open || n.state == Walked);
    let mut n = match on {
        Some(n) => { let mut n = n.clone(); if n.state == Walked { n.state = Open; n.why = None; } n }
        None => Negotiation {
            id, bbl: li.bbl.clone(), via: NegotiationVia::Listing, buyer: TT::firm_party(firm_of(s, b)),
            seller: if let Some(x) = &li.sellerId { TT::firm_party(x) }
                else if let Some(x) = &li.receiverFor { serde_json::json!({ "k": "lender", "id": x }) }
                else { serde_json::json!({ "k": "holder", "id": li.holder.clone().unwrap_or_else(|| "owner".into()) }) },
            openedM: JsNum(t), t0: JsNum(t), T: JsNum(rm.t_end),
            clock: match li.clock { Some(c) => NegotiationClock::from_js(c.as_str()).unwrap(), None => NegotiationClock::Listing },
            A0: ask, offers: Vec::new(), state: Open, why: None, psa: None,
            r#priv: Some(NegotiationPriv { F: JsNum(rm.f), L: JsNum(rm.f), G: JsNum(rm.f), W: None, Tb: None, rho: None, b0: Some(JsNum(b.bid)) }), exit: None, calledM: None,
        },
    };
    let in_place_of = had.is_some() && on.is_none();
    let w = super::firmdeals::firm_w(b.max, Some(b.afford));
    let tb = super::firmdeals::chase_ends(s, &s.rivals[b.r], n.openedM.0);
    n.T = JsNum(max(n.T.0, expires - 1.0));
    let pv = n.r#priv.get_or_insert_with(|| NegotiationPriv { F: JsNum(rm.f), L: JsNum(rm.f), G: JsNum(rm.f), W: None, Tb: None, rho: None, b0: None });
    let b0 = pv.b0.map_or(b.bid, |v| v.0);
    pv.b0 = Some(JsNum(b0));
    pv.W = Some(JsNum(w)); pv.Tb = Some(JsNum(tb)); pv.rho = Some(JsNum(rho_f));
    if standing(&n, by_buyer()).is_some_and(|o| o.m.0 == t) { return Some((at, n, in_place_of)); }
    let sw = standing(&n, by_seller());
    let said = sw.map(|o| o.price.0);
    let outbid = said.is_some_and(|x| x > ask.0);
    let a = if outbid { said.unwrap() } else { min(said.unwrap_or(f64::INFINITY), ask.0) };
    let (c, _) = super::firmdeals::concession_with_prior(s, &TT::party_key_of(&n.seller), prior);
    let line = N::read_line(n.A0.0, n.t0.0, n.T.0, sw.filter(|_| !outbid).map(|o| o.price.0), sw.map_or(t, |o| o.m.0),
        match c { Some(c) => n.A0.0 * crate::fmath::exp(-c), None => min(a, ask.0) });
    let book = quiet::firm_book(w, rho_f, b0, n.openedM.0, tb, n.T.0, h, Some(quiet::final_offer(w)), Some(rivals), sw.is_some_and(|o| o.r#final == Some(true)), Some(line));
    let mv = quiet::firm_move(&book, t, Some(a), standing(&n, by_buyer()).map(|o| o.price.0), n.T.0, if outbid { Some((min(b.bid, w), w)) } else { None });
    match mv {
        FirmMove::Walk(why) => { n.state = Walked; n.why = NegotiationWhy::from_js(why); }
        FirmMove::Offer { price, .. } => { TT::post_standing(&mut n, t, by_buyer(), price, false); }
    }
    Some((at, n, in_place_of))
}

/// firmDeals.ts callForBest: two or more firms met the seller's word: each answers with its best (the talks whose offer
/// goes up: the talk, the offer's place in it, its price).
fn call_for_best(s: &GameState, rm: &Room) -> Vec<(String, usize, f64)> {
    let t = s.month.0;
    let ask = s.listings[rm.li].ask.0;
    let mut met: Vec<(String, &Negotiation, f64)> = Vec::new();
    for b in &rm.bids {
        let id = firm_neg_id(&rm.bbl, firm_of(s, b));
        let Some(n) = neg(s, &id) else { continue };
        if n.state != NegotiationState::Open || n.via != NegotiationVia::Listing { continue; }
        let Some(o) = standing(n, by_buyer()) else { continue };
        if o.m.0 != t { continue; }
        let word = min(standing(n, by_seller()).map_or(f64::INFINITY, |x| x.price.0), ask);
        if o.price.0 >= word { met.push((id, n, b.bid)); }
    }
    if met.len() < 2 { return Vec::new(); }
    met.into_iter().filter_map(|(id, n, bid)| {
        let w = n.r#priv.as_ref().and_then(|p| p.W).map_or(0.0, |v| v.0);
        let at = n.offers.iter().rposition(|o| o.by == by_buyer()).unwrap();
        let op = n.offers[at].price.0;
        let px = N::tick_down(min(max(op, bid), max(op, w)));
        (px > op).then_some((id, at, px))
    }).collect()
}

/// firmDeals.ts TapeAnswer: the seller's moves, whether its listing is over, and the talks (bid id = talk id).
/// `calls`: it has a firm's offer it would take, and asks you for your best before it does.
struct Answer { moves: Vec<N::Move>, expired: bool, talks: Vec<String>, calls: bool }

/// What the answers read and write as the deals settle.
struct Ctx<'a> { s: &'a mut GameState, p: &'a P, rooms: &'a Rooms<'a>, talks: DeedTalks, answers: HashMap<String, Answer>, signed: HashSet<String>, caps: HashMap<String, (f64, f64)> }

/// The firms' talks on each deed in a room, by the deed's place in `rooms.by`: their places in s.negs, in its order. They
/// hold while the tape is answered: a talk moves on or ends there, and none is added or let go until the tape is pruned.
struct DeedTalks(Vec<Vec<usize>>);
impl DeedTalks {
    fn of(s: &GameState, rooms: &Rooms) -> DeedTalks {
        let mut on: Vec<Vec<usize>> = vec![Vec::new(); rooms.by.len()];
        for (i, (_, n)) in s.negs.iter().flat_map(|m| &m.0).enumerate() {
            if let Some(&at) = rooms.at.get(&n.bbl).filter(|_| party_k(&n.buyer) == "firm") { on[at].push(i); }
        }
        DeedTalks(on)
    }
    /// firmDeals.ts firmTalksOn: the open firm talks on the `at`th deed with a standing offer made this month, by id.
    fn standing(&self, s: &GameState, at: usize) -> Vec<String> {
        let mut ids: Vec<String> = self.0[at].iter().map(|&i| &s.negs.as_ref().unwrap().0[i].1).filter(|n| TT::current_firm_bid(n, s.month.0)).map(|n| n.id.clone()).collect();
        ids.sort();
        ids
    }
}

/// The private owners' offers on each building the whole street has heard of (privatebuyers.rs): shared out, each deed's its own.
fn private_offers(s: &GameState, p: &P, rooms: &mut Rooms, mk: &Option<crate::land::market::Market>) {
    let buyers = super::privatebuyers::Buyers::of(s, p, None);
    if buyers.none() { return; }
    let sn = std::cell::RefCell::new(TownSnap::new(s, p));
    let all = &rooms.all;
    let made = super::lanes::read(s, &LandPx::new(&s.econ, mk.as_ref()), &|b: &str| lots::resolve_rec(p, s, &mut sn.borrow_mut(), b), all.len(), 2, |_, _, i| {
        let (rm, li) = (&all[i], &s.listings[all[i].li]);
        let Some(view) = rm.view.as_ref().filter(|_| rm.building && s.month.0 - li.listedM.0 >= T::PREMARKET_M && s.holdings.get(&rm.bbl).is_none()) else { return Vec::new() };
        let seller = s.streetDeedHolder.as_ref().and_then(|h| h.get(&rm.bbl)).map(String::as_str);
        buyers.offers(s, &rm.rec, view, li.ask.0, seller, None, rm.bids.len(), rm.floor)
    });
    for (rm, made) in rooms.all.iter_mut().zip(made) { rm.owners = made; }
}

/// Your standing offer on a listed deed.
fn your_offer(s: &GameState, bbl: &str) -> Option<f64> {
    let y = neg(s, &player_neg_id(bbl)).filter(|y| y.via == NegotiationVia::Listing && y.state == NegotiationState::Open)?;
    if !s.talks.as_ref().and_then(|x| x.get(bbl)).is_some_and(|x| x.agreed != Some(true)) { return None; }
    standing(y, by_buyer()).map(|o| o.price.0)
}

/// firmDeals.ts sellerReview: every standing offer on the listing weighed at once.
fn seller_review(c: &mut Ctx, ri: usize, talks: Vec<String>, out: &HashSet<String>) -> Answer {
    let rm = &c.rooms.all[ri];
    // your offer stands where you have its deposit
    let yours = your_offer(c.s, &rm.bbl).filter(|_| !out.contains(&format!("player|{}", rm.bbl))).filter(|px| {
        let mut sn = TownSnap::new(c.s, c.p);
        let mut dv = super::streetmonth::DeskViews::new(c.p);
        super::credit::spendable(c.s, &mut dv, c.p, &mut sn, true).2 >= round(px * T::PSA_DEPOSIT_PCT)
    });
    let (a, floors) = weigh(c.s, rm, out, talks, yours);
    tell_floors(c.s, rm, &a, &floors);
    a
}
/// seller_review's read: the seller's answer to the firms' offers and yours, and its walk-away price against each.
fn weigh(s: &GameState, rm: &Room, out: &HashSet<String>, talks: Vec<String>, yours: Option<f64>) -> (Answer, Vec<f64>) {
    let t = s.month.0;
    let (li, bbl) = (&s.listings[rm.li], &rm.bbl);
    let ask = li.ask.0;
    let mut raw: Vec<(String, f64, f64)> = Vec::with_capacity(talks.len() + 1);
    for nid in talks {
        let n = neg(s, &nid).unwrap();
        if !out.is_empty() && out.contains(&format!("{}|{bbl}", party_id(&n.buyer).unwrap_or(""))) { continue; }
        raw.push((nid, standing(n, by_buyer()).unwrap().price.0, super::seller::p_fail(s, &TT::party_key_of(&n.buyer))));
    }
    if let Some(px) = yours { raw.push((player_neg_id(bbl), px, super::seller::p_fail(s, "player"))); }
    for o in &rm.owners {
        let key = super::privatebuyers::key(&o.who);
        if out.is_empty() || !out.contains(&format!("{key}|{bbl}")) { let fail = super::seller::p_fail(s, &key); raw.push((key, o.price, fail)); }
    }
    let mut ls: Vec<f64> = Vec::with_capacity(raw.len());
    let bids: Vec<N::StandingBid> = raw.iter().enumerate().map(|(k, x)| {
        let mut o = 0.0;
        for (j, y) in raw.iter().enumerate() { if j != k { o = max(o, y.1); } }
        let li_w = N::seller_walk_away(rm.f, if o > 0.0 { Some(o) } else { None });
        ls.push(li_w);
        let Some(n) = neg(s, &x.0) else {
            // a private owner's: offered afresh each month, with no talk kept between
            return N::StandingBid { id: x.0.clone(), price: x.1, p_fail: Some(x.2), deposit: Some(round(x.1 * T::PSA_DEPOSIT_PCT)), ..Default::default() };
        };
        let said = standing(n, by_seller()).map(|o| o.price.0);
        N::StandingBid { id: x.0.clone(), price: x.1, p_fail: Some(x.2), deposit: Some(round(x.1 * T::PSA_DEPOSIT_PCT)),
            counter: Some(min(said.unwrap_or(f64::INFINITY), N::tick_up(max(ask, li_w)))), line: Some((max(n.A0.0, li_w), n.t0.0)), ..Default::default() }
    }).collect();
    let (mut moves, expired) = N::seller_answer(&N::SellerBook { a0: ask, t0: li.listedM.0, t_end: rm.t_end, f: rm.f, rho: TT::comes_down_to(li, rm.building), wait: TT::holds_out_for(li, rm.building, t) }, t, &bids);
    // THE LAST WORD BEFORE IT SELLS FOR LESS THAN IT ASKED YOU. A broker with more than one buyer tells each of them there
    // is another and asks for its best (the National Association of Realtors' "A Buyers' and Sellers' Guide to Multiple Offer
    // Negotiations"; its Code of Ethics, Standard of Practice 1-15, on saying that other offers exist). Firms had it
    // (call_for_best); you did not: the seller named you a price and took less from somebody else as the month turned. It
    // asks once, never in its last month, and not where a firm pays what it asked of you.
    let calls = yours.is_some() && t < rm.t_end && neg(s, &player_neg_id(bbl)).is_some_and(|y| y.calledM.is_none() && standing(y, by_seller())
        .is_some_and(|said| moves.iter().any(|m| m.kind == "accept" && m.id != y.id && m.price < said.price.0)));
    if calls { moves.retain(|m| m.kind != "accept"); }
    (Answer { moves, expired, talks: raw.into_iter().map(|x| x.0).collect(), calls }, ls)
}
/// seller_review's write: the seller's floor, walk-away price and target, on each firm's talk.
fn tell_floors(s: &mut GameState, rm: &Room, a: &Answer, floors: &[f64]) {
    let rho = TT::comes_down_to(&s.listings[rm.li], rm.building);
    for (id, l) in a.talks.iter().zip(floors) {
        let Some(n) = neg_mut(s, id).filter(|n| party_k(&n.buyer) == "firm") else { continue };
        if let Some(pv) = n.r#priv.as_mut() { pv.F = JsNum(rm.f); pv.L = JsNum(*l); pv.G = JsNum(N::seller_target(*l, rho)); }
    }
}

/// answerTape's acceptOf: the firm's accept on a deed, answered afresh (none for no accept, or the player's).
fn accept_of(c: &mut Ctx, bbl: &str, out: &HashSet<String>) -> Option<Accept> {
    let ri = c.rooms.get(bbl)?;
    let talks = c.talks.standing(c.s, c.rooms.at[bbl]);
    debug_assert_eq!(talks, TT::firm_talks_on(c.s, bbl));
    let a = seller_review(c, ri, talks, out);
    let t = taken(c.s, &c.rooms.all[ri], ri, &a);
    c.answers.insert(bbl.to_string(), a);
    let (t, mk) = (t?, super::land::market_kept(&c.s.econ));
    Some(accept_at(c.s, &LandPx::new(&c.s.econ, mk.as_deref()), &c.rooms.all[ri], &t))
}
/// accept_of for each of these deeds, in their order. A deed's answer reads and writes its own talks alone (their targets),
/// so the answers are weighed shared out and told in order; one with an offer of yours on it is answered at its turn.
fn accepts_of(c: &mut Ctx, keys: &[String], out: &HashSet<String>) -> Vec<Accept> {
    let weighed = {
        let (st, talks, rooms): (&GameState, _, _) = (c.s, &c.talks, c.rooms);
        let mk = super::land::market_kept(&st.econ);
        let sn = std::cell::RefCell::new(TownSnap::new(st, c.p));
        super::lanes::read(st, &LandPx::new(&st.econ, mk.as_deref()), &|b: &str| lots::resolve_rec(c.p, st, &mut sn.borrow_mut(), b), keys.len(), 4, |lp, _, k| {
            if your_offer(st, &keys[k]).is_some() { return None; }
            let at = *rooms.at.get(&keys[k])?;
            let ri = rooms.by[at].1;
            let (a, floors) = weigh(st, &rooms.all[ri], out, talks.standing(st, at), None);
            let accept = taken(st, &rooms.all[ri], ri, &a).map(|t| accept_at(st, lp, &rooms.all[ri], &t));
            Some((ri, a, floors, accept))
        })
    };
    let mut accepts = Vec::new();
    for (key, w) in keys.iter().zip(weighed) {
        if c.signed.contains(key) { continue; }
        let Some((ri, a, floors, accept)) = w else { accepts.extend(accept_of(c, key, out)); continue };
        tell_floors(c.s, &c.rooms.all[ri], &a, &floors);
        c.answers.insert(key.clone(), a);
        accepts.extend(accept);
    }
    accepts
}
/// A firm's or a private owner's offer the seller takes: the room, the firm (or the owner's place in the room's list), the price, its surplus.
struct Taken { ri: usize, by: By, price: f64, surplus: f64 }
enum By { Firm(usize), Owner(usize) }
/// The offer the seller's answer takes, if it takes one and it is not yours.
fn taken(s: &GameState, rm: &Room, ri: usize, a: &Answer) -> Option<Taken> {
    let m = a.moves.iter().find(|m| m.kind == "accept")?;
    if let Some(who) = super::privatebuyers::of_key(&m.id) {
        let k = rm.owners.iter().position(|o| o.who == who)?;
        return Some(Taken { ri, by: By::Owner(k), price: m.price, surplus: rm.owners[k].limit - m.price });
    }
    let n = neg(s, &m.id).unwrap();
    if party_k(&n.buyer) != "firm" { return None; }
    let fi = rival_ix(s, party_id(&n.buyer).unwrap_or(""))?;
    Some(Taken { ri, by: By::Firm(fi), price: m.price, surplus: n.r#priv.as_ref().and_then(|p| p.W).map_or(m.price, |w| w.0) - m.price })
}
/// The offer as its maker's accept, with the equity it puts up.
fn accept_at(s: &GameState, lp: &LandPx, rm: &Room, t: &Taken) -> Accept {
    let fi = match t.by { By::Firm(i) => i, By::Owner(k) => {
        let o = &rm.owners[k];
        return Accept { firm_id: super::privatebuyers::key(&o.who), key: rm.bbl.clone(), price: t.price, surplus: t.surplus, equity: o.equity };
    } };
    let r = &s.rivals[fi];
    // the room's view (struck at the ask) where it has one, else the cheque's view at the price (chequeView, in equity_need)
    let equity = match &rm.view { Some(v) => TT::equity_need_on(s, v.debt_a, v.debt_cap, r, t.price), None => super::offtape::equity_need_at(s, lp, &rm.rec, &rm.bbl, r, t.price) };
    Accept { firm_id: r.id.clone(), key: rm.bbl.clone(), price: t.price, surplus: t.surplus, equity }
}

/// firmDeals.ts standingRoom: each firm in the room at its standing offer this month, best first.
fn standing_room(s: &GameState, rm: &Room) -> Vec<TapeBid> {
    let mut out: Vec<TapeBid> = Vec::new();
    for b in &rm.bids {
        let Some(n) = neg(s, &firm_neg_id(&rm.bbl, firm_of(s, b))) else { continue };
        if n.state != NegotiationState::Open { continue; }
        if let Some(o) = standing(n, by_buyer()) { if o.m.0 == s.month.0 { out.push(TapeBid { bid: o.price.0, ..tape_bid(b) }); } }
    }
    out.sort_by(|x, y| y.bid.partial_cmp(&x.bid).unwrap_or(std::cmp::Ordering::Equal));
    out
}

/// A round that did not close: the offers standing in it, and what it prints, a building's caps or a lot's land level.
#[derive(Debug)]
struct FailedRound { room: Vec<TapeBid>, caps: Option<(f64, f64)>, level: Option<f64> }
fn failed_round(s: &GameState, lp: &LandPx, rm: &Room) -> Option<FailedRound> {
    let room = standing_room(s, rm);
    if room.is_empty() { return None; }
    let li = &s.listings[rm.li];
    let caps = if rm.building { TT::failed_round_caps(s, lp, &rm.rec, li, &room, rm.view.as_ref()) } else { None };
    let level = if rm.building { None } else { TT::failed_land_level(s, &rm.rec, li, &room) };
    Some(FailedRound { room, caps, level })
}

/// firmDeals.ts signPlayer: your standing offer taken, a contract with earnest money.
fn sign_player(s: &mut GameState, p: &P, rm: &Room, px: f64) -> bool {
    let bbl = rm.bbl.clone();
    let (kind, name) = match s.talks.as_ref().and_then(|x| x.get(&bbl)) {
        Some(t0) => (t0.sellerKind, t0.sellerName.clone()),
        None => { let mut sn = TownSnap::new(s, p); TT::seller_of(s, p, &mut sn, &bbl) }
    };
    if let Err(why) = TT::strike_deal(s, p, &bbl, px, kind, &name, &rm.rec.address) {
        TT::news(s, "warn", format!("{} would take your offer of {} on {}, and it could not be signed. {why}", super::talks::cap(&name), TT::money(px), rm.rec.address));
        return false;
    }
    super::talklog::note_deed_talk(s, &bbl, "deal", Some(px), None, None);
    let (dep, close_by) = { let t = s.talks.as_ref().and_then(|x| x.get(&bbl)); (t.and_then(|t| t.deposit).map_or(0.0, |v| v.0), t.and_then(|t| t.closeByM).map_or(s.month.0 + T::CLOSE_WINDOW_M, |v| v.0)) };
    let month = s.month;
    if let Some(n) = neg_mut(s, &player_neg_id(&bbl)) {
        n.state = NegotiationState::Psa;
        n.psa = Some(NegotiationPsa { price: JsNum(px), deposit: JsNum(dep), signedM: month, closeByM: JsNum(close_by), consentByM: None });
    }
    TT::news(s, "deal", format!("{} took your standing offer of {} on {}. Under contract: now close the purchase.", super::talks::cap(&name), TT::money(px), rm.rec.address));
    true
}

/// firmDeals.ts closeOnTape: a firm's accept closed, with the record and the news. False when the cheque did not clear.
fn close_on_tape(s: &mut GameState, p: &P, rm: &Room, a: &Accept, talks: &[usize]) -> bool {
    if let Some(who) = super::privatebuyers::of_key(&a.firm_id) {
        let Some(t) = super::privatebuyers::terms(s, p, &rm.rec, who, a.price) else { return false };
        let li = s.listings[rm.li].clone();
        let name = super::privatebuyers::close(s, p, &rm.rec, t, a.price, None, &mut super::firmend::StreetMemo::new());
        after_sale(s, p, &li, &rm.rec, Took { key: a.firm_id.clone(), name, firm: false }, a.price, talks.iter().copied());
        return true;
    }
    let Some(fi) = rival_ix(s, &a.firm_id) else { return false };
    let room = standing_room(s, rm);
    let li = s.listings[rm.li].clone();
    let ask_cap = rm.view.as_ref().and_then(|v| {
        let mk = super::land::market_kept(&s.econ);
        let lp = LandPx::new(&s.econ, mk.as_deref());
        super::tape::implied_cap(s, &lp, &rm.rec, &li.bbl, li.ask.0, v.cond, Some(v.cond_idx), None)
    });
    let mut memo = super::firmend::StreetMemo::new();
    let Some(buyer) = super::buying::rival_buys(s, p, &rm.rec, a.price, Some(fi), None, false, None, false, &mut memo) else { return false };
    if rm.building { TT::note_round_closed(s, &li.bbl, &room, rm.n, ask_cap); }
    let won = firm_neg_id(&li.bbl, &s.rivals[fi].id);
    if neg(s, &won).is_some() { TT::end_talk(s, &won, NegotiationState::Closed, None, false); }
    after_sale(s, p, &li, &rm.rec, Took::firm(s, buyer), a.price, talks.iter().copied());
    true
}

/// Who bought it: its key in the talks, its name, and whether it is a firm.
struct Took { key: String, name: String, firm: bool }
impl Took { fn firm(s: &GameState, i: usize) -> Took { Took { key: s.rivals[i].id.clone(), name: s.rivals[i].name.clone(), firm: true } } }

/// firmDeals.ts afterSale: the trade stamped, a receiver's book settled, the other talks over (`talks`: the places in
/// s.negs to look for them), the news about you.
fn after_sale(s: &mut GameState, p: &P, li: &Listing, rec: &ParcelRecord, buyer: Took, px: f64, talks: impl Iterator<Item = usize>) {
    let month = s.month.0;
    s.lastTradeM.get_or_insert_with(JsMap::new).set(&li.bbl, JsNum(month));
    TT::settle_reo(s, li, px);
    if let Some(negs) = s.negs.as_mut() {
        for i in talks {
            let o = &mut negs.0[i].1;
            if o.bbl == li.bbl && party_k(&o.buyer) == "firm" && o.state == NegotiationState::Open { (o.state, o.why) = (NegotiationState::SoldElsewhere, None); }
        }
        debug_assert!(!negs.0.iter().any(|(_, o)| o.bbl == li.bbl && party_k(&o.buyer) == "firm" && o.state == NegotiationState::Open));
    }
    let Took { key: bid, name: bname, firm } = buyer;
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
        // (you deal with firms again and again; a private owner is met once)
        if firm { let tt = TT::tie(s, &bid); tt.beats = JsNum(tt.beats.0 + 1.0); }
        let last = s.beaten.as_ref().unwrap().iter().skip(1).any(|b| b.firmId == bid);
        let history = if before > 0.0 && last {
            const W: [&str; 6] = ["", "", "Second", "Third", "Fourth", "Fifth"];
            let k = before + 1.0;
            let word = if k.fract() == 0.0 && (0.0..6.0).contains(&k) { W[k as usize].to_string() } else { format!("{}th", crate::fmt::number_to_string(k)) };
            format!(" {word} time they have outbid you.")
        } else { String::new() };
        TT::news(s, "warn", format!("Outbid · {} · {bname} paid {} against your {}.{history}", rec.address, TT::money(px), TT::money(talk.yourPrice.0)));
        return;
    }
    let mut sn = TownSnap::new(s, p);
    let keys: Vec<String> = s.holdings.0.iter().map(|(_, h)| h.bbl.clone()).collect();
    let mut on_block = false;
    for b in &keys { if lots::resolve_rec(p, s, &mut sn, b).is_some_and(|r| r.block == rec.block) { on_block = true; } }
    if on_block || s.street.as_ref().is_some_and(|x| x.get(&bid).is_some()) {
        let text = if on_block { format!("{bname} took {} at {}, on your block.", rec.address, TT::money(px)) } else { format!("{bname} took {} at {}. You have dealt with them before.", rec.address, TT::money(px)) };
        TT::news(s, "info", text);
    }
}

/// firmDeals.ts answerTape: the sellers answer, the deals close, the tape is pruned.
fn answer_tape(s: &mut GameState, p: &P, rooms: &Rooms, mut drop: HashSet<String>, half_built: Vec<(usize, ParcelRecord)>) {
    let t = s.month.0;
    let mut keys: Vec<String> = rooms.by.iter().map(|x| x.0.clone()).collect();
    keys.sort();
    let talks = DeedTalks::of(s, rooms);
    // (the firm|deed pairs that are out of their rooms: a purchase that did not close, or one more than the firm can carry)
    let mut out: HashSet<String> = HashSet::new();
    let mut c = Ctx { s, p, rooms, talks, answers: HashMap::new(), signed: HashSet::new(), caps: HashMap::new() };
    let mut pending: Vec<Accept> = {
        // This pass writes private negotiation targets only, each deed's on its own talks: the answers are weighed shared
        // out and told in the deeds' order. (An offer of yours asks for its deposit, which can write: on the spot.)
        // After it, every retry reads the live book because contracts can close or fall out.
        let weighed = {
            let (st, talks, out): (&GameState, _, _) = (c.s, &c.talks, &out);
            super::lanes::each(keys.len(), 8, |k| {
                let at = rooms.at[&keys[k]];
                your_offer(st, &keys[k]).is_none().then(|| weigh(st, &rooms.all[rooms.by[at].1], out, talks.standing(st, at), None))
            })
        };
        let mut hits: Vec<Taken> = Vec::new();
        for (bbl, w) in keys.iter().zip(weighed) {
            let at = rooms.at[bbl];
            let ri = rooms.by[at].1;
            let a = match w {
                Some((a, floors)) => { tell_floors(c.s, &rooms.all[ri], &a, &floors); a }
                None => { let talks = c.talks.standing(c.s, at); seller_review(&mut c, ri, talks, &out) }
            };
            hits.extend(taken(c.s, &rooms.all[ri], ri, &a));
            c.answers.insert(bbl.clone(), a);
        }
        // (and the equity each accept needs reads no talk: shared out, once every seller has answered)
        let st: &GameState = c.s;
        let mk = super::land::market_kept(&st.econ);
        let sn = std::cell::RefCell::new(TownSnap::new(st, p));
        super::lanes::read(st, &LandPx::new(&st.econ, mk.as_deref()), &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), hits.len(), 4, |lp, _, i| accept_at(st, lp, &rooms.all[hits[i].ri], &hits[i]))
    };

    // ---- D (the player's): a standing offer of yours the seller took is a contract
    for bbl in &keys {
        let px = c.answers.get(bbl).and_then(|a| a.moves.iter().find(|m| m.kind == "accept")).filter(|m| neg(c.s, &m.id).is_some_and(|n| party_k(&n.buyer) == "player")).map(|m| m.price);
        let Some(px) = px else { continue };
        if sign_player(c.s, p, &rooms.all[rooms.get(bbl).unwrap()], px) { c.signed.insert(bbl.clone()); continue; }
        out.insert(format!("player|{bbl}"));
        pending.retain(|a| a.key != *bbl);
        if let Some(again) = accept_of(&mut c, bbl, &out) { pending.push(again); }
    }

    // ---- C and D: settle the firms' accepts, then close them in deed order
    let mut sold: HashMap<String, f64> = HashMap::new();
    let mut walked: Vec<Accept> = Vec::new();
    let mut pass = 0;
    while !pending.is_empty() && pass < 1_000 {
        pass += 1;
        let acc: Vec<Accept> = pending.drain(..).filter(|a| !c.signed.contains(&a.key)).collect();
        c.caps = super::offtape::caps_of(c.s, c.p, &acc).into_iter().collect();
        let cell = std::cell::RefCell::new(&mut c);
        let (kept, dropped) = TT::settle(acc, &mut |id: &str| {
            let mut c = cell.borrow_mut();
            if let Some(v) = c.caps.get(id) { return *v; }
            let v = Town::new(c.s, c.p).read(c.s, |lp, recs, _| super::offtape::cap_of(c.s, c.p, lp, recs, id));
            c.caps.insert(id.to_string(), v);
            v
        }, &mut out, &mut |keys: &[String], out: &HashSet<String>| accepts_of(&mut cell.borrow_mut(), keys, out));
        walked.extend(dropped);
        for a in kept {
            let at = rooms.at[&a.key];
            if close_on_tape(c.s, p, &rooms.all[rooms.by[at].1], &a, &c.talks.0[at]) { sold.insert(a.key.clone(), a.price); continue; }
            out.insert(format!("{}|{}", a.firm_id, a.key));
            if let Some(again) = accept_of(&mut c, &a.key, &out) { pending.push(again); }
        }
    }
    let Ctx { s, answers, signed, .. } = c;

    // ---- E: counters, and the street's evidence on the deeds that did not sell
    // The offers of the failed rounds, and the caps or the land level they print, are read first, shared out: a round's
    // offers stand as they are until its own turn, and nothing written below (the talks, the news, the tapes and their
    // indexes) is read for them.
    let mut failed: Vec<Option<FailedRound>> = {
        let (st, mk): (&GameState, _) = (s, super::land::market_kept(&s.econ));
        let sn = std::cell::RefCell::new(TownSnap::new(st, p));
        super::lanes::read(st, &LandPx::new(&st.econ, mk.as_deref()), &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), rooms.by.len(), 8, |lp, _, k| {
            let (bbl, ri) = &rooms.by[k];
            let (rm, li) = (&rooms.all[*ri], &st.listings[rooms.all[*ri].li]);
            if sold.contains_key(bbl) || signed.contains(bbl) || !answers.get(bbl).is_some_and(|a| !a.expired) || t - li.listedM.0 < T::PREMARKET_M { return None; }
            failed_round(st, lp, rm)
        })
    };
    for ((bbl, ri), failed) in rooms.by.iter().zip(&mut failed) {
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
            let text = if a.calls { format!("{} has another offer and asks for your best this month.", super::talks::cap(&name)) } else { text };
            if a.calls { neg_mut(s, &m.id).unwrap().calledM = Some(JsNum(t)); }
            let n = neg(s, &m.id).unwrap().clone();
            super::talks::mirror_talk(s, &n, kind, &name, Some(&text));
            if a.calls { TT::news(s, "warn", format!("Best offers · {} · {} has another offer and asks for your best. It sells to the best one at the end of {}.", rm.rec.address, super::talks::cap(&name), super::econ::month_label(t))); }
        }
        // (an offer it holds in its hand is no failed round)
        if a.calls { continue; }
        if t - s.listings[rm.li].listedM.0 < T::PREMARKET_M { continue; }
        // (the moves above write a talk's seller side, never a firm's standing offer: the rounds stand as they were read)
        let read = failed.take();
        debug_assert_eq!(format!("{read:?}"), format!("{:?}", failed_round(s, &LandPx::new(&s.econ, super::land::market_of(&s.econ).as_ref()), rm)));
        let Some(FailedRound { room, caps, level }) = read else { continue };
        if rm.building { let li = s.listings[rm.li].clone(); TT::note_failed_round(s, &rm.rec, &li, &room, rm.n, rm.view.as_ref(), caps); }
        else if let Some(l) = level { TT::note_failed_land(s, &rm.rec, l); }
    }

    // ---- the market has answered: a voluntary listing at its own reserve that met nobody is withdrawn
    let met: HashSet<String> = walked.iter().map(|d| d.key.clone()).collect();
    for (bbl, ri) in &rooms.by {
        if sold.contains_key(bbl) || signed.contains(bbl) || met.contains(bbl) || s.talks.as_ref().is_some_and(|x| x.get(bbl).is_some()) { continue; }
        let li = &s.listings[rooms.all[*ri].li];
        if t - li.listedM.0 < T::PREMARKET_M { continue; }
        // (a building's owner on its plan asks to the end of its term: its lowest price may still be met)
        if TT::voluntary_at_reserve(li) && !TT::sells_on_plan(li, rooms.all[*ri].building) {
            let ask = li.ask;
            drop.insert(bbl.clone());
            s.withdrawn.get_or_insert_with(JsMap::new).set(bbl, GameStateWithdrawnEntry { m: JsNum(t), ask });
        }
    }

    // ---- half-built lots: today's path (the builders' residual at the ask)
    for (i, rec) in &half_built {
        let li = s.listings[*i].clone();
        let mut memo = super::firmend::StreetMemo::new();
        let Some(buyer) = super::buying::rival_buys(s, p, rec, li.ask.0, None, None, false, None, false, &mut memo) else { continue };
        sold.insert(li.bbl.clone(), li.ask.0);
        let all = s.negs.as_ref().map_or(0, |m| m.len());
        after_sale(s, p, &li, rec, Took::firm(s, buyer), li.ask.0, 0..all);
    }

    if !sold.is_empty() || !drop.is_empty() { s.listings.retain(|l| !sold.contains_key(&l.bbl) && !drop.contains(&l.bbl)); }
    TT::prune_firm_negs(s);
}

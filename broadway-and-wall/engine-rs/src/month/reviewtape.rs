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
/// `at`: each deed's place in `by`, never walked.
struct Rooms<'m> { all: Vec<Room<'m>>, by: Vec<(String, usize)>, at: crate::fxhash::FxMap<String, usize> }
impl Rooms<'_> {
    fn get(&self, bbl: &str) -> Option<usize> { self.at.get(bbl).map(|&k| self.by[k].1) }
    fn set(&mut self, bbl: &str, i: usize) { match self.at.get(bbl) { Some(&k) => self.by[k].1 = i, None => { self.at.insert(bbl.to_string(), self.by.len()); self.by.push((bbl.to_string(), i)); } } }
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
    // talks on a listing that has gone end with it, also where the building has been listed again since
    {
        let listed: HashMap<String, f64> = s.listings.iter().map(|l| (l.bbl.clone(), l.listedM.0)).collect();
        let ids: Vec<String> = s.negs.as_ref().map_or_else(Vec::new, |m| m.0.iter()
            .filter(|(_, n)| party_k(&n.buyer) == "firm" && n.via == NegotiationVia::Listing && n.state == NegotiationState::Open && !listed.get(&n.bbl).is_some_and(|m| *m <= n.t0.0))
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
    let mut rooms = Rooms { all: Vec::new(), by: Vec::new(), at: Default::default() };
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
    // The rooms go by steps. What a room takes of its deed alone (the floor its loan holds the seller to, the seller's own
    // read, the deal at its ask, the lot's schemes) is read for every listing, shared out. Then the rooms fill one after
    // another (a look spent in one is not there for the next), and then every bid in every room is struck, shared out.
    // Each step writes only a listing's own reserve and read, which no other listing's room takes. With a deed of the
    // player's on the tape, or a deed on it twice (its second room reads the looks its first left), they go one by one.
    let mut met = HashSet::new();
    let one_by_one = own_deeds || active.iter().any(|(i, ..)| !met.insert(s.listings[*i].bbl.as_str()));
    std::mem::drop(met);
    let step = if one_by_one { 1 } else { active.len().max(1) };
    let cx = mk.as_ref().map(crate::land::Ctx::new);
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
                let lot = mk.as_ref().zip(cx.as_ref()).and_then(|(mk, cx)| {
                    let kr = super::land::rec_of(rec, &st.econ)?;
                    let (sc, picks) = crate::land::residual_full(&kr, cx);
                    Some(super::firmplans::finish_lot(st, rec, mk, kr, sc, picks))
                });
                (floor, read, view, lot)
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
        // (a building with no deal at its ask has no room, and no look is asked for)
        let opened: Vec<_> = now.into_iter().zip(reads).map(|((i, rec, building), (_, _, view, lot))| {
            let rl = round_listing(&st.listings[i]);
            let round = if !building { Some(bidround::open_land_round(st, &lp, &recs, &rec, &rl, Some(&mut looks))) }
                else { view.map(|v| bidround::open_round(st, &lp, &recs, &rec, &rl, v, Some(&mut looks))) };
            (i, rec, building, rl, round, lot)
        }).collect();
        let turns: Vec<(usize, usize)> = opened.iter().enumerate().flat_map(|(o, x)| (0..x.4.as_ref().map_or(0, |r| r.count())).map(move |k| (o, k))).collect();
        let struck = super::lanes::read(st, &lp, &recs, turns.len(), 2, |lp, recs, j| {
            let (_, rec, _, rl, round, lot) = &opened[turns[j].0];
            round.as_ref().unwrap().bid(st, lp, recs, turns[j].1, rec, rl, lot.as_ref())
        });
        let mut struck = struck.into_iter();
        for (i, rec, building, rl, round, lot) in opened {
            let (bids, n, view) = match round {
                Some(r) => { let bids = struck.by_ref().take(r.count()).flatten().collect(); bidround::close_round(r, bids, &rl, Some(&mut looks)) }
                None => (Vec::new(), 0.0, None),
            };
            let ri = rooms.all.len();
            let cls = rec.class.as_str().to_string();
            let h = *hz.entry(cls.clone()).or_insert_with(|| super::firmdeals::class_hazard(st, &classes, &cls));
            let land = view.as_ref().map_or_else(|| lp.value(&rec), |v| v.land);
            let first_ask = asks.len();
            for k in 0..bids.len() {
                asks.push(Ask { rm: ri, b: k, rho_f: land, h });
            }
            let li = &st.listings[i];
            rooms.set(&li.bbl, ri);
            rooms.all.push(Room { first_ask, li: i, bbl: li.bbl.clone(), rec, building, bids, n, view, f: TT::listing_reserve(li), t_end: TT::last_month_of(st, li), lot });
        }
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
    // the open firm talks on each deed in a room, by the deed's place in `rooms.by`
    let mut on_deed: Vec<Vec<String>> = vec![Vec::new(); rooms.by.len()];
    if let Some(negs) = s.negs.as_ref() {
        for (id, n) in negs.0.iter() {
            if n.via != NegotiationVia::Listing || party_k(&n.buyer) != "firm" || n.state != NegotiationState::Open { continue; }
            if let Some(&at) = rooms.at.get(&n.bbl) { on_deed[at].push(id.clone()); }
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
    let mut walks: HashMap<String, f64> = HashMap::new();
    if !own_deeds {
        let st: &GameState = s;
        // the talks the walk below reads a price for: (the room, the firm, the talk)
        let mut due: Vec<usize> = Vec::new();
        let mut late_talks: Vec<(usize, usize, &str)> = Vec::new();
        for ((bbl, ri), ids) in rooms.by.iter().zip(&on_deed) {
            for nid in ids {
                if replaced.contains(nid) || dropped.contains(nid) { continue; }
                let Some(n) = neg(st, nid).filter(|n| n.state == NegotiationState::Open && n.r#priv.is_some()) else { continue };
                let Some(fi) = rival_ix(st, party_id(&n.buyer).unwrap_or("")) else { continue };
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
        walks.extend(late_talks.iter().map(|x| x.2.to_string()).zip(ws));
    }
    for ((bbl, ri), ids) in rooms.by.iter().zip(on_deed) {
        let room = &rooms.all[*ri];
        for nid in ids {
            // a talk replaced in the rooms is a detached object: nothing done to it reaches the state
            if replaced.contains(&nid) { continue; }
            let Some(n) = neg(s, &nid) else { continue };
            if n.state != NegotiationState::Open { continue; }
            let id = party_id(&n.buyer).unwrap_or("");
            // the firm's own bid in the room, if it made one: a pursuit it kept, or one its team cannot carry
            let bid = room.bids.iter().position(|b| s.rivals[b.r].id == id).map(|k| kept.contains(&(room.first_ask + k)));
            if bid == Some(true) { continue; }
            if bid.is_some() || dropped.contains(&nid) { TT::end_talk(s, &nid, NegotiationState::Walked, Some(NegotiationWhy::Pursuit), false); continue; }
            let Some(fi) = rival_ix(s, id) else { TT::end_talk(s, &nid, NegotiationState::Expired, Some(NegotiationWhy::Situation), false); continue };
            if late(s, n, fi) {
                if super::room::deal_room(s, &s.rivals[fi], Some(bbl), None) <= 0.0 { continue; }
                if neg(s, &nid).unwrap().r#priv.is_some() {
                    let ask = s.listings[room.li].ask.0;
                    let w = match walks.get(&nid) {
                        Some(&w) => { debug_assert_eq!(w.to_bits(), walk_today_of(s, p, fi, &room.rec, bbl, ask).to_bits()); w }
                        None => walk_today_of(s, p, fi, &room.rec, bbl, ask),
                    };
                    neg_mut(s, &nid).unwrap().r#priv.as_mut().unwrap().W = Some(JsNum(w));
                }
                TT::end_talk(s, &nid, NegotiationState::Walked, Some(NegotiationWhy::PastLimit), false);
            }
        }
    }
    // more than one buyer met the ask: best and final this month
    for (bbl, ri) in &rooms.by { if !your_talk(s, bbl) { call_for_best(s, &rooms.all[*ri]); } }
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
/// walk_today_of on the deed's own reads and the lot's schemes, already made on the market of `lp`.
fn walk_on(s: &GameState, lp: &LandPx, recs: super::room::Recs, fi: usize, rm: &Room, (view, cheque): &DeedRead) -> f64 {
    let r = &s.rivals[fi];
    let lim = super::firmdeals::limit_today(s, lp, recs, r, &rm.rec, view.as_ref(), rm.lot.as_ref());
    super::firmdeals::walk_on_cheque(s, lp, recs, r, &rm.bbl, lim, *cheque)
}

/// firmDeals.ts tapePursuits: (kept asks, dropped idle talks, each firm's forgone surplus, the order its moves run).
fn tape_pursuits(s: &GameState, rooms: &Rooms, asks: &[Ask]) -> (HashSet<usize>, HashSet<String>, HashMap<String, f64>, Vec<usize>) {
    // a firm by its number: the roster's first of its id, or past the roster for a talk whose firm is gone
    let mut names: Vec<&str> = s.rivals.iter().map(|r| r.id.as_str()).collect();
    let mut ix: crate::fxhash::FxMap<&str, usize> = Default::default();
    for (i, r) in s.rivals.iter().enumerate() { ix.entry(r.id.as_str()).or_insert(i); }
    let firm_at: Vec<usize> = s.rivals.iter().map(|r| ix[r.id.as_str()]).collect();
    let mut present: crate::fxhash::FxMap<(usize, usize), ()> = Default::default();
    for x in asks { let rm = &rooms.all[x.rm]; present.insert((firm_at[rm.bids[x.b].r], rooms.at[&rm.bbl]), ()); }
    let mut held: Vec<f64> = vec![0.0; names.len()];
    let mut idle: Vec<Vec<String>> = vec![Vec::new(); names.len()];
    if let Some(negs) = s.negs.as_ref() {
        for (nid, n) in negs.0.iter() {
            if party_k(&n.buyer) != "firm" || n.state != NegotiationState::Open { continue; }
            let id = party_id(&n.buyer).unwrap_or("");
            let f = *ix.entry(id).or_insert_with(|| { names.push(id); held.push(0.0); idle.push(Vec::new()); names.len() - 1 });
            let Some(&at) = rooms.at.get(&n.bbl).filter(|_| n.via == NegotiationVia::Listing) else { held[f] += 1.0; continue };
            if present.contains_key(&(f, at)) { continue; }
            idle[f].push(nid.clone());
        }
    }
    // (ask, score, surplus) by firm, in the asks' order
    let mut by: Vec<Vec<(usize, f64, f64)>> = vec![Vec::new(); names.len()];
    for (k, x) in asks.iter().enumerate() {
        let rm = &rooms.all[x.rm];
        let li = &s.listings[rm.li];
        let b = &rm.bids[x.b];
        let n = neg(s, &firm_neg_id(&li.bbl, &s.rivals[b.r].id));
        let ours = n.filter(|n| n.via == NegotiationVia::Listing && n.t0.0 >= li.listedM.0);
        if ours.is_some_and(|n| n.state == NegotiationState::Walked && n.why == Some(NegotiationWhy::PastLimit)) { continue; }
        let line = ours.filter(|n| n.state == NegotiationState::Open || n.state == NegotiationState::Walked);
        let w = super::firmdeals::firm_w(b.max, Some(b.afford));
        let a = min(line.and_then(|l| standing(l, by_seller()).map(|o| o.price.0)).unwrap_or(f64::INFINITY), li.ask.0);
        let score = if a > 0.0 { (w - a) / a } else { f64::NEG_INFINITY };
        by[firm_at[b.r]].push((k, score, if a.is_finite() { w - a } else { 0.0 }));
    }
    let (mut kept, mut dropped, mut forgone, mut order) = (HashSet::new(), HashSet::new(), HashMap::new(), Vec::new());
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
    let (ask, listed_m, read) = { let li = &s.listings[rm.li]; (li.ask.0, li.listedM.0, li.read) };
    let bbl = &rm.bbl;
    let mut raw: Vec<(String, f64, f64)> = Vec::new();
    for nid in talks {
        let n = neg(s, &nid).unwrap();
        if c.out.contains(&format!("{}|{bbl}", party_id(&n.buyer).unwrap_or(""))) { continue; }
        raw.push((nid.clone(), standing(n, by_buyer()).unwrap().price.0, super::seller::p_fail(s, &TT::party_key_of(&n.buyer))));
    }
    let yid = player_neg_id(bbl);
    let yb = neg(s, &yid).filter(|y| y.via == NegotiationVia::Listing && y.state == NegotiationState::Open
        && s.talks.as_ref().and_then(|x| x.get(bbl)).is_some_and(|x| x.agreed != Some(true))).and_then(|y| standing(y, by_buyer()).map(|o| o.price.0));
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
            counter: Some(min(said.unwrap_or(f64::INFINITY), N::tick_up(max(ask, li_w)))), line: Some((max(n.A0.0, li_w), n.t0.0)), ..Default::default() }
    }).collect();
    let book = N::SellerBook { a0: ask, t0: listed_m, t_end: rm.t_end, f: rm.f, rho: read.map_or(ask, |v| v.0) };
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
    let t = taken(c, bbl, talks)?;
    let mk = super::land::market_kept(&c.s.econ);
    Some(accept_at(c.s, &LandPx::new(&c.s.econ, mk.as_deref()), &c.rooms.all[t.ri], &t))
}
/// A firm's offer the seller takes: the room, the firm, the price, its surplus.
struct Taken { ri: usize, fi: usize, price: f64, surplus: f64 }
/// The seller's answer on a deed (kept in `answers`), and the firm's offer it takes, if it takes one.
fn taken(c: &mut Ctx, bbl: &str, talks: Vec<String>) -> Option<Taken> {
    let ri = c.rooms.get(bbl)?;
    let a = seller_review(c, ri, talks);
    let m = a.moves.iter().find(|m| m.kind == "accept").cloned();
    c.answers.insert(bbl.to_string(), a);
    let m = m?;
    let n = neg(c.s, &m.id).unwrap();
    if party_k(&n.buyer) != "firm" { return None; }
    let fi = rival_ix(c.s, party_id(&n.buyer).unwrap_or(""))?;
    Some(Taken { ri, fi, price: m.price, surplus: n.r#priv.as_ref().and_then(|p| p.W).map_or(m.price, |w| w.0) - m.price })
}
/// The offer as the firm's accept, with the equity it puts up.
fn accept_at(s: &GameState, lp: &LandPx, rm: &Room, t: &Taken) -> Accept {
    let r = &s.rivals[t.fi];
    // the room's view (struck at the ask) where it has one, else the cheque's view at the price (chequeView, in equity_need)
    let equity = match &rm.view { Some(v) => TT::equity_need_on(s, v.debt_a, v.debt_cap, r, t.price), None => super::offtape::equity_need_at(s, lp, &rm.rec, &rm.bbl, r, t.price) };
    Accept { firm_id: r.id.clone(), key: rm.bbl.clone(), price: t.price, surplus: t.surplus, equity }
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
    TT::news(s, "deal", format!("{} took your standing offer of {} on {}. Under contract: now close the purchase.", super::talks::cap(&name), TT::money(px), rm.rec.address));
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
    let mut memo = super::firmend::StreetMemo::new();
    let Some(buyer) = super::buying::rival_buys(s, p, &rm.rec, a.price, Some(fi), None, false, None, false, &mut memo) else { return false };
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
    let mut c = Ctx { s, p, rooms, out: HashSet::new(), answers: HashMap::new(), signed: HashSet::new(), caps: HashMap::new() };
    let mut pending: Vec<Accept> = {
        // This pass writes private negotiation targets only. After it, every
        // retry reads the live book because contracts can close or fall out.
        let mut standing = TT::standing_by_deed(c.s);
        let hits: Vec<Taken> = keys.iter().filter_map(|bbl| { let talks = standing.remove(bbl).unwrap_or_default(); taken(&mut c, bbl, talks) }).collect();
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
        c.caps = super::offtape::caps_of(c.s, c.p, &acc).into_iter().collect();
        let cell = std::cell::RefCell::new(&mut c);
        let mut local_out: HashSet<String> = HashSet::new();
        let (kept, dropped) = TT::settle(acc, &mut |id: &str| {
            let mut c = cell.borrow_mut();
            if let Some(v) = c.caps.get(id) { return *v; }
            let v = Town::new(c.s, c.p).read(c.s, |lp, recs, _| super::offtape::cap_of(c.s, lp, recs, id));
            c.caps.insert(id.to_string(), v);
            v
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
    let mut caps: HashMap<usize, (Vec<TapeBid>, Option<(f64, f64)>)> = failed.into_iter().zip(caps).map(|((ri, room), c)| (ri, (room, c))).collect();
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
        if t - s.listings[rm.li].listedM.0 < T::PREMARKET_M { continue; }
        // (the moves above write a talk's seller side, never a firm's standing offer: the rooms read with the caps stand,
        // and a building's room that was empty then is empty now)
        let read = if rm.building { caps.remove(ri) } else { None };
        debug_assert!(!rm.building || format!("{:?}", read.as_ref().map_or(&[][..], |x| &x.0)) == format!("{:?}", standing_room(s, rm)));
        let (room, c) = match read { Some(x) => x, None if rm.building => continue, None => (standing_room(s, rm), None) };
        if room.is_empty() { continue; }
        let li = s.listings[rm.li].clone();
        if rm.building {
            debug_assert_eq!(c, TT::failed_round_caps(s, &LandPx::new(&s.econ, super::land::market_of(&s.econ).as_ref()), &rm.rec, &li, &room, rm.view.as_ref()));
            TT::note_failed_round(s, &rm.rec, &li, &room, rm.n, rm.view.as_ref(), c)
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
        let Some(buyer) = super::buying::rival_buys(s, p, rec, li.ask.0, None, None, false, None, false, &mut memo) else { continue };
        sold.insert(li.bbl.clone(), li.ask.0);
        after_sale(s, p, &li, rec, buyer, li.ask.0);
    }

    if !sold.is_empty() || !drop.is_empty() { s.listings.retain(|l| !sold.contains_key(&l.bbl) && !drop.contains(&l.bbl)); }
    TT::prune_firm_negs(s);
}

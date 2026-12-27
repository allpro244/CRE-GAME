//! takeprivate.ts tickRivalTakeovers: a debt buyer the tape has not fed buys a whole company (and rivals.ts
//! fundCheque, the cheque met from the account, the partners' capital and the line).

use crate::jsnum::{max, min, round};
use crate::state::types::{GameState, NewsItem, NewsItemKind, ParcelRecord, RecordEnd, RivalEndReason};
use crate::state::{JsMap, JsNum};
use super::maturities::Town;
use super::takeprivate::{Quote, Situation};
use super::{assetmgmt, buying, cityjobs, corporate, firmend, firmops, firmplans, lots, mark, mind, position, rivaldebt, room, takeprivate, transfer, workout};

/// takeprivate.ts money (millions to one place).
fn money(n: f64) -> String { takeprivate::money(n) }

/// rivals.ts fundCheque: a cheque the account cannot cover is met by calling the partners' capital, then the line.
pub fn fund_cheque(s: &mut GameState, town: &Town, i: usize, need: f64) -> f64 {
    let short = max(0.0, round(need - s.rivals[i].cash.0));
    if short <= 0.0 { return 0.0; }
    let call = room::call_for_short(s, &s.rivals[i], short);
    let got = if call > 0.0 { workout::call_capital(s, i, call) } else { 0.0 };
    let draw = assetmgmt::line_draw_for(s, town, &s.rivals[i], need);
    if draw > 0.0 { rivaldebt::draw_line(s, i, draw); }
    got + draw
}

/// What buying a company costs over its price: the closing on its buildings, a point on the loans taken on, and the transfer tax,
/// which a change of control owes as a deed does (New York's, https://tax.ny.gov/pubs_and_bulls/tg_bulletins/rett/controlling_interest.htm;
/// you always paid it, a competitor did not).
fn costs_of(s: &GameState, q: &Quote) -> f64 { round(q.debt * 0.01 + q.gross * (0.02 + firmplans::transfer_tax_rate(s))) }

/// takeprivate.ts tickRivalTakeovers: each July, a debt buyer whose tape has not fed it for a year looks for a whole
/// company instead: the boards' own quotes, best equity per dollar of ask first (distress counts double), as many as
/// its team can look at; it takes the one that leaves it most over the ask, paper assumed, deeds as they convey.
pub fn tick_rival_takeovers(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if s.month.0 % 12.0 != 6.0 { return; }
    // livingRivals(s), read once: a firm taken over earlier in the loop still takes its turn (TypeScript's array)
    let raiders: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).collect();
    // Every living firm's quote, by its place on the list. It is the board's own, the same whoever asks, and all the buyers
    // before one that takes a firm over leave the game as it was: worked out once, on all cores, until one does.
    let mut quotes: Option<Vec<Option<Quote>>> = None;
    for ri in raiders {
        let pick = {
            let s: &GameState = s;
            let raider = &s.rivals[ri];
            if raider.builderProf.is_some() || raider.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { continue; }
            let mind = mind::mind_of(s, raider);
            if !mind.r#box.plans.iter().any(|x| x.as_str() == "buy_debt") { continue; }
            if raider.heldSince.as_ref().is_some_and(|h| h.0.iter().any(|(_, m)| s.month.0 - m.0 < 12.0)) { continue; }
            let town = Town::new(s, p);
            let pos = position::position_of(s, Some(&town), raider);
            corporate::with_reads(s, p, |lp, recs, mk| {
                let rm = mark::mark_rival(s, lp, recs, raider);
                let fresh = || super::lanes::read(s, lp, recs, s.rivals.len(), 1, |lp, recs, ti| s.rivals[ti].failedM.is_none().then(|| takeprivate::take_private_quote(s, lp, recs, mk, &s.rivals[ti])));
                #[cfg(debug_assertions)]
                if let Some(q) = &quotes { assert_eq!(format!("{q:?}"), format!("{:?}", fresh()), "a firm's quote moved with no firm taken over"); }
                let quotes = quotes.get_or_insert_with(fresh);
                let mut cands: Vec<(&Quote, usize, f64)> = Vec::new();
                for ti in 0..s.rivals.len() {
                    let Some(q) = quotes[ti].as_ref().filter(|_| ti != ri) else { continue };
                    if !q.available || q.ask <= 0.0 { continue; }
                    let score = (if q.situation == Situation::Distressed { 2.0 } else { 1.0 }) * max(0.0, q.gross - q.debt) / q.ask;
                    cands.push((q, ti, score));
                }
                firmops::js_sort_by(&mut cands, |x, y| { let d = y.2 - x.2; if d != 0.0 && !d.is_nan() { d } else if s.rivals[x.1].id < s.rivals[y.1].id { -1.0 } else if s.rivals[x.1].id > s.rivals[y.1].id { 1.0 } else { 0.0 } });
                let n = max(1.0, pos.team.l);
                let mut pick: Option<(&Quote, usize, f64, f64)> = None;
                for (k, (q, ti, _)) in cands.into_iter().enumerate() {
                    if k as f64 >= n { break; }
                    let fees = costs_of(s, q);
                    let debt_after = raider.debt.0 + q.debt;
                    let aum_after = rm.aum + q.book_mark;
                    if aum_after <= 0.0 || debt_after / aum_after > mind.ltvMax.0 { continue; }
                    let mut worth = 0.0;
                    for (b, v) in &q.deed_values {
                        let lim = recs(b).and_then(|rec| corporate::limit_max(s, lp, recs, mk, raider, &rec));
                        worth += match lim { Some(l) => l, None => v - firmplans::street_sale_cost(*v, s) };
                    }
                    // its one offer, on the most it would pay and on what anyone can work out selling up would leave the owners
                    // (negotiation::posted_opening); never over the ask
                    let of_equity = q.cash - q.debt;
                    let bid = min(q.ask, super::negotiation::posted_opening(worth - fees, q.apart - of_equity, super::tables::VALUATION_SD) + of_equity);
                    let gain = worth - fees + of_equity - bid;
                    if !(bid > 0.0) || gain < 0.0 || pos.deployable < bid - q.cash + fees { continue; }
                    if pick.as_ref().is_none_or(|p| gain > p.2) { pick = Some((q, ti, gain, bid)); }
                }
                // (the board answers it as it answers you: yes at what its owners would have without the sale, or more)
                pick.filter(|p| p.3 >= p.0.keep).map(|p| (p.1, p.3))
            })
        };
        let Some((ti, price)) = pick else { continue };
        let q = quotes.take().and_then(|mut l| l[ti].take()).unwrap();
        let fees = costs_of(s, &q);
        let (tid, rid, rname) = (s.rivals[ti].id.clone(), s.rivals[ri].id.clone(), s.rivals[ri].name.clone());
        for li in s.listings.iter_mut() { if li.sellerId.as_deref() == Some(tid.as_str()) { li.sellerId = Some(rid.clone()); } }
        if let Some(ns) = s.rivalNotes.as_mut() { for rn in ns.iter_mut() { if rn.firmId == tid { rn.firmId = rid.clone(); rn.firm = rname.clone(); } } }
        let tb = s.rivals[ti].bbls.clone();
        if let Some(ps) = s.portfolios.as_mut() { ps.retain(|x| !x.bbls.iter().any(|b| tb.contains(b))); }
        corporate::assume_book(s, ti, ri);
        if let Some(js) = s.cityJobs.as_mut() { for j in js.iter_mut() { if j.firmId.as_deref() == Some(tid.as_str()) { j.firmId = Some(rid.clone()); } } }
        {
            let mut snap = lots::TownSnap::new(s, p);
            let town = Town::new(s, p);
            let mut memo = firmend::StreetMemo::new();
            for bbl in tb {
                let rec_b = lots::resolve_rec(p, s, &mut snap, &bbl);
                let q0 = rec_b.as_ref().filter(|r| r.class.as_str() != "land" && r.bldgArea.0 > 0.0).map(|r| buying::conveyed_cond_idx(s, r));
                transfer::transfer_deed(s, &town, &bbl, ri, 0.0, false, None, &mut memo);
                if let Some(r) = rec_b { buying::take_conveyed_cond(s, ri, &r, q0); }
            }
        }
        rivaldebt::sync_debt(s, ri);
        { let town = Town::new(s, p); fund_cheque(s, &town, ri, price + fees - q.cash); }
        s.rivals[ri].cash = JsNum(s.rivals[ri].cash.0 + (q.cash - price - fees));
        { let mut t = s.rivals[ti].clone(); firmend::close_record(s, &mut t, price, RecordEnd::Takeover); s.rivals[ti] = t; }
        { let mut t = s.rivals[ti].clone(); let mut memo = firmend::StreetMemo::new(); firmend::spin_on_end(s, &mut t, &mut memo); s.rivals[ti] = t; }
        cityjobs::note_deployed(&mut s.rivals[ri], price + fees - q.cash);
        let m = s.month;
        let t = &mut s.rivals[ti];
        t.distributed = Some(JsNum(t.distributed.map_or(0.0, |v| v.0) + price));
        t.bbls = Default::default(); t.debt = JsNum(0.0); t.cash = JsNum(0.0); t.uncalled = Some(JsNum(0.0)); t.aum = Some(JsNum(0.0)); t.stressMs = Some(JsNum(0.0));
        t.heldSince = Some(JsMap::new());
        t.extendedTo = None; t.balloonSale = None; t.deliveredM = None;
        t.failedM = Some(m);
        t.endReason = Some(RivalEndReason::Absorbed);
        t.takenOverBy = Some(rid);
        t.epilogueM = Some(JsNum(-1.0));
        let tname = t.name.clone();
        let n = q.deeds;
        let text = format!("{rname} has bought {tname} outright: {n} building{} appraised at {}, {} to the owners{}, {} of debt taken on.",
            if n == 1 { "" } else { "s" }, money(q.gross), money(price), if q.situation == Situation::Distressed { " (distressed)" } else { "" }, money(q.debt));
        s.news.insert(0, NewsItem { q: m, kind: NewsItemKind::Event, text, bbl: None, why: None, lease: None });
    }
}

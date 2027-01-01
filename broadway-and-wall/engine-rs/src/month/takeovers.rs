//! takeprivate.ts tickRivalTakeovers: a debt buyer the tape has not fed buys a whole company (and rivals.ts
//! fundCheque, the cheque met from the account, the partners' capital and the line).

use crate::jsnum::{max, min, round};
use crate::state::types::{GameState, GameStateTakePrivateBid, NewsItem, NewsItemKind, ParcelRecord, RecordEnd, Rival, RivalEndReason};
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

/// What moving a company costs: the closing on each of its buildings, as you pay it (closingcost.rs), and the transfer tax,
/// which a change of control owes as a deed does (New York's, https://tax.ny.gov/pubs_and_bulls/tg_bulletins/rett/controlling_interest.htm;
/// you always paid it, a competitor did not).
pub(super) fn closing_of(s: &GameState, q: &Quote) -> f64 { round(super::closingcost::package(s, q.gross, q.deeds) + q.gross * firmplans::transfer_tax_rate(s)) }
/// What buying one costs over its price, beside the fees on its new loans: the closing, and paying off its loans early.
fn costs_of(s: &GameState, q: &Quote) -> f64 { closing_of(s, q) + q.early }

/// What the firm's buildings are worth to another: each at the most its own plans would pay. One it has no plan for is worth
/// what selling it on would leave, to a buyer that would do that (`sells_on`), and rules the company out for any other.
fn worth_to(s: &GameState, lp: &super::value::LandPx, recs: room::Recs, mk: Option<&crate::land::market::Market>, r: &Rival, q: &Quote, sells_on: bool) -> Option<f64> {
    let mut worth = 0.0;
    for (b, v) in &q.deed_values {
        let job = takeprivate::job_on(s, &q.id, b);
        let lim = recs(b).and_then(|rec| {
            // (a job under way: what finishing it is worth to a builder, where that is more than the lot is)
            let built = job.zip(mk).map_or(0.0, |(j, mk)| super::orphans::frame_bid(s, r, j, &rec, mk));
            let sold = if sells_on && job.is_some() { v - firmplans::street_sale_cost(*v, s) } else { 0.0 };
            corporate::limit_max(s, lp, recs, mk, r, &rec).map(|l| max(l, max(built, sold))).or((built > 0.0).then_some(max(built, sold)))
        });
        worth += match lim { Some(l) => l, None if sells_on => v - firmplans::street_sale_cost(*v, s), None => return None };
    }
    Some(worth)
}
/// A firm that buys debt buys companies for what is in them (tick_rival_takeovers), and sells on what it does not want.
fn buys_debt(s: &GameState, r: &Rival) -> bool { mind::mind_of(s, r).r#box.plans.iter().any(|x| x.as_str() == "buy_debt") }

/// WHO ELSE WOULD BUY THE COMPANY. A board with an offer in hand asks round before it answers: its directors owe the owners the
/// best price they can find (Revlon v. MacAndrews & Forbes, 506 A.2d 173, Del. 1986). Each firm whose plans want every
/// building, or that buys debt, at the most it would pay the owners: the buildings at its own values less its closing costs and
/// the debt it takes on, plus the cash, and no more than it has the money for. Best first, each to the thousand below.
pub fn most_others_pay(s: &GameState, p: &JsMap<ParcelRecord>, ti: usize, q: &Quote) -> Vec<(usize, f64)> {
    let fees = costs_of(s, q);
    let town = Town::new(s, p);
    let mut out: Vec<(usize, f64)> = corporate::with_reads(s, p, |lp, recs, mk| {
        super::lanes::read(s, lp, recs, s.rivals.len(), 1, |lp, recs, i| {
            let r = &s.rivals[i];
            if i == ti || r.failedM.is_some() || super::room::buys_no_more(s, r) || r.builderProf.is_some() || r.stressMs.is_some_and(|v| v.0 > 0.0) || takeprivate::capital_of(r) == "owner_user" { return None; }
            let aum = mark::mark_rival(s, lp, recs, r).aum + q.book_mark;
            if !(aum > 0.0) || (r.debt.0 + q.debt) / aum > mind::mind_of(s, r).ltvMax.0 { return None; }
            let worth = worth_to(s, lp, recs, mk, r, q, buys_debt(s, r))?;
            Some((i, worth - fees - q.debt + q.cash))
        }).into_iter().flatten().collect()
    });
    // (what each has the money for, asked only of those that want it, and what its own lenders would lend it again)
    out.retain_mut(|(i, most)| {
        if !(*most > 0.0) { return false; }
        let (new_fees, rest) = rivaldebt::borrowed_again(s, &s.rivals[*i], &q.id, &q.owing);
        *most = (min(*most - new_fees, position::deployable(s, &town, &s.rivals[*i]) - fees - new_fees - rest - q.to_build + q.cash) / 1000.0).floor() * 1000.0;
        *most > 0.0
    });
    firmops::js_sort_by(&mut out, |x, y| if y.1 != x.1 { y.1 - x.1 } else if s.rivals[x.0].id < s.rivals[y.0].id { -1.0 } else { 1.0 });
    out
}

/// What a bid of `r`'s for the whole company takes to close at `price`, beside the company's own cash: its price, the closing,
/// what its loans cost it to write again and what its jobs still ask.
pub fn bid_need(s: &GameState, q: &Quote, r: &Rival, price: f64) -> f64 {
    let (new_fees, rest) = rivaldebt::borrowed_again(s, r, &q.id, &q.owing);
    max(0.0, price - q.cash + costs_of(s, q) + new_fees + rest + q.to_build)
}

/// The bid a firm's board has taken: its buildings go with it, and it signs none of them away on their own meanwhile.
pub fn sold_to<'a>(s: &'a GameState, firm_id: &str) -> Option<&'a GameStateTakePrivateBid> {
    s.takePrivate.as_ref()?.bids.as_ref()?.iter().find(|b| b.firmId == firm_id)
}

/// What such a firm answers you about one building. (A receiver sells what it holds whoever is buying the firm.)
pub fn sold_answer(s: &GameState, bbl: &str) -> Option<String> {
    if s.listings.iter().any(|l| l.bbl == bbl && l.receiverFor.is_some()) { return None; }
    let b = sold_to(s, &s.rivals[crate::state::firm_of(&s.rivals, bbl)?].id)?;
    Some(format!("{} is buying {} and every building it owns. It closes next month unless you offer more for the firm.", b.by, b.name))
}

/// A bid that fell through is on your list for as long as a building stays on the market.
pub fn open_again(b: &GameStateTakePrivateBid, month: f64) -> bool { month < b.m.0 + super::tables::LISTING_TERM_M }

/// A COMPETITOR'S BID OVER YOURS CLOSES THE MONTH AFTER, at the price it named, where you have not beaten it: the board took it, so
/// only a bidder that cannot pay any more, or a company with nothing left to buy, stops it. It closes before any firm does
/// anything else that month: run after them, it found the bidder's money spent on something it saw later, or the company's
/// buildings sold one by one. One that falls through is told to you, and the board takes your call again.
pub fn close_standing_bids(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let month = s.month.0;
    let Some(t) = s.takePrivate.as_mut() else { return };
    if let Some(l) = t.lapsed.as_mut() { l.retain(|b| open_again(b, month)); if l.is_empty() { t.lapsed = None; } }
    let Some(bids) = t.bids.take() else { return };
    let (due, wait): (Vec<_>, Vec<_>) = bids.into_iter().partition(|b| month > b.m.0);
    if !wait.is_empty() { t.bids = Some(wait); }
    for mut bid in due {
        let at = |s: &GameState, id: &str| s.rivals.iter().position(|r| r.id == id && r.failedM.is_none());
        let Some(ti) = at(s, &bid.firmId) else { continue };
        let q = corporate::quote_of(s, p, ti);
        let ready = match at(s, &bid.byId) {
            None if s.rivals.iter().any(|r| r.id == bid.byId && (r.takenPrivateM.is_some() || r.takenOverBy.is_some())) => Err("it has been bought itself"),
            None => Err("it has gone out of business"),
            Some(_) if q.property_equity <= 0.0 => Err("the buildings are worth no more than their debt"),
            Some(ri) if s.rivals[ri].stressMs.is_some_and(|v| v.0 > 0.0) => Err("it is behind on its own loans"),
            Some(ri) if position::could_pay(s, &Town::new(s, p), &s.rivals[ri]) < bid_need(s, &q, &s.rivals[ri], bid.price.0) => Err("it can no longer raise the money"),
            Some(ri) => Ok(ri),
        };
        match ready {
            Ok(ri) => {
                take_over(s, p, ti, ri, &q, bid.price.0);
                super::talklog::note_bid(s, &bid, "lost", "won", None);
                if let Some(t) = s.takePrivate.as_mut() { if t.offer.as_ref().is_some_and(|o| o.firmId == bid.firmId) { t.offer = None; } }
            }
            Err(why) => {
                s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text: format!("{} withdrew its bid for {}: {why}.", bid.by, bid.name), bbl: None, why: None, lease: None });
                super::talklog::note_bid(s, &bid, "lapsed", "withdrew", None);
                // (its board is without a sale: a refusal of yours while it had one does not stand)
                let t = s.takePrivate.as_mut().unwrap();
                if let Some(c) = t.cool.as_mut() { c.remove(&bid.firmId); }
                (bid.m, bid.need, bid.why) = (JsNum(month), None, Some(why.into()));
                t.lapsed.get_or_insert_with(Vec::new).push(bid);
            }
        }
    }
}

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
            if super::room::buys_no_more(s, raider) || raider.builderProf.is_some() || raider.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { continue; }
            let mind = mind::mind_of(s, raider);
            if !buys_debt(s, raider) { continue; }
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
                    let worth = worth_to(s, lp, recs, mk, raider, q, true).unwrap();
                    let (new_fees, rest) = rivaldebt::borrowed_again(s, raider, &q.id, &q.owing);
                    let fees = fees + new_fees;
                    // its one offer, on the most it would pay and on what anyone can work out selling up would leave the owners
                    // (negotiation::posted_opening); never over the ask
                    let of_equity = q.cash - q.debt;
                    let bid = min(q.ask, super::negotiation::posted_opening(worth - fees, q.apart - of_equity, super::tables::VALUATION_SD) + of_equity);
                    let gain = worth - fees + of_equity - bid;
                    if !(bid > 0.0) || gain < 0.0 || pos.deployable < bid - q.cash + fees + rest + q.to_build { continue; }
                    if pick.as_ref().is_none_or(|p| gain > p.2) { pick = Some((q, ti, gain, bid)); }
                }
                // (the board answers it as it answers you: yes at what its owners would have without the sale, or more)
                pick.filter(|p| p.3 >= p.0.keep).map(|p| (p.1, p.3))
            })
        };
        let Some((ti, price)) = pick else { continue };
        let q = quotes.take().and_then(|mut l| l[ti].take()).unwrap();
        take_over(s, p, ti, ri, &q, price);
    }
}

/// The loans that came with a company, each paid off by a new one for as much, from whichever lender writes it cheapest for its new
/// owner (one its lender has sold to a note buyer stays with that buyer, and comes across as it stands); a job's construction
/// loan is signed again at its lender's price for that owner. Returns (the fees on the new loans, what no lender would lend again).
fn borrow_again(s: &mut GameState, p: &JsMap<ParcelRecord>, i: usize, bbls: &[String]) -> (f64, f64) {
    let id = s.rivals[i].id.clone();
    let (mut fees, mut rest) = (0.0, 0.0);
    let owing: Vec<(String, String)> = bbls.iter().filter_map(|b| s.cityLoans.as_ref()?.get(b).filter(|x| x.obligorId == id && x.balance.0 > 0.0 && x.heldBy.is_none()).map(|x| (b.clone(), x.klass.clone()))).collect();
    let reads: Vec<(f64, f64, super::quote::Reading<'static>)> = {
        let st: &GameState = s;
        let mk = super::land::market_of(&st.econ);
        let lp = super::value::LandPx::new(&st.econ, mk.as_ref());
        let mut snap = lots::TownSnap::new(st, p);
        owing.iter().map(|(b, _)| {
            let Some(rec) = lots::resolve_rec(p, st, &mut snap, b) else { return (0.0, 0.0, Some("standard").into()) };
            let grade = mark::asset_grade(st, &st.rivals[i], &rec);
            let (value, vessel) = super::appraise::conveyed_deed(st, &lp, &rec, false, Some(grade));
            let land = rec.class.as_str() == "land" || !(rec.bldgArea.0 > 0.0);
            (value, if land { 0.0 } else { super::holding::holding_noi_yr(&rec, &st.econ, &vessel, st.month.0) }, super::balloon::read_of(st, &rec, Some(grade)))
        }).collect()
    };
    for ((b, klass), (value, noi, read)) in owing.iter().zip(reads) {
        let owed = s.cityLoans.as_ref().and_then(|l| l.get(b)).map_or(0.0, |x| x.balance.0);
        // (the years its new owner means to keep it, from today: the ones its old owner had it are not its own)
        let hold_yr = Some(rivaldebt::plan_yr(s, &s.rivals[i]));
        let (f, r) = rivaldebt::pay_off_and_borrow(s, i, b, value, noi, rivaldebt::Ask { klass: Some(klass), read, uses: Some(super::liquid::payoff(owed)), hold_yr, ..Default::default() });
        fees += f; rest += r;
    }
    let rel = -super::bidder::record_spread(s, s.rivals[i].creditRec.as_ref());
    for ji in 0..s.cityJobs.as_ref().map_or(0, |j| j.len()) {
        let j = &s.cityJobs.as_ref().unwrap()[ji];
        if j.firmId.as_deref() != Some(id.as_str()) || !bbls.contains(&j.bbl) || j.orphaned == Some(true) || j.repudiatedM.is_some() { continue; }
        let Some(lender) = j.lender.clone() else { continue };
        let back = rivaldebt::job_owed(j);
        let (spread, open) = super::devdesk::construction_spreads(&s.econ, &lender, rel);
        super::devdesk::sign_job(s, ji, spread, open, back);
    }
    (fees, rest)
}

/// The company bought: `price` to its owners, its loans paid off and written again on the buyer's name, its jobs taken on, its deeds
/// as they convey, its record closed.
fn take_over(s: &mut GameState, p: &JsMap<ParcelRecord>, ti: usize, ri: usize, q: &Quote, price: f64) {
    let fees = costs_of(s, q);
    let (tid, rid, rname) = (s.rivals[ti].id.clone(), s.rivals[ri].id.clone(), s.rivals[ri].name.clone());
    for li in s.listings.iter_mut() { if li.sellerId.as_deref() == Some(tid.as_str()) { li.sellerId = Some(rid.clone()); } }
    if let Some(ns) = s.rivalNotes.as_mut() { for rn in ns.iter_mut() { if rn.firmId == tid { rn.firmId = rid.clone(); rn.firm = rname.clone(); } } }
    let tb = s.rivals[ti].bbls.clone();
    let tb_all: Vec<String> = tb.iter().map(|b| b.to_string()).collect();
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
    // (its line of credit is read on all it now has, the buildings with the debt. It was read on its own buildings with the
    // company's debt already on it: a firm that had counted on its line found nothing there, and its account went below zero)
    {
        let m = Town::new(s, p).read(s, |lp, recs, _| mark::mark_rival(s, lp, recs, &s.rivals[ri]));
        let r = &mut s.rivals[ri];
        (r.aum, r.markNoi, r.markLand) = (Some(JsNum(round(m.aum))), Some(JsNum(m.noi)), Some(JsNum(round(m.land_v))));
    }
    let (new_fees, rest) = borrow_again(s, p, ri, &tb_all);
    { let town = Town::new(s, p); fund_cheque(s, &town, ri, price + fees + new_fees + rest - q.cash); }
    s.rivals[ri].cash = JsNum(s.rivals[ri].cash.0 + (q.cash - price - fees));
    s.rivals[ri].cash = JsNum(s.rivals[ri].cash.0 - (new_fees + rest));
    { let mut t = s.rivals[ti].clone(); firmend::close_record(s, &mut t, price, RecordEnd::Takeover); s.rivals[ti] = t; }
    { let mut t = s.rivals[ti].clone(); let mut memo = firmend::StreetMemo::new(); firmend::spin_on_end(s, &mut t, &mut memo); s.rivals[ti] = t; }
    cityjobs::note_deployed(&mut s.rivals[ri], price + fees + new_fees + rest - q.cash);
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
    let text = format!("{rname} has bought {tname} outright: {n} building{} appraised at {}, {} to the owners{}, {} of debt refinanced.",
        if n == 1 { "" } else { "s" }, money(q.gross), money(price), if q.situation == Situation::Distressed { " (distressed)" } else { "" }, money(q.debt));
    s.news.insert(0, NewsItem { q: m, kind: NewsItemKind::Event, text, bbl: None, why: None, lease: None });
}

//! Your sale book (actions.ts): a deed put on the market (listForSale), the broker's standing instructions on a
//! listing (setSaleInstructions), the ask moved (repriceListing), the leasing exclusive on one building or the whole
//! book (setBroker, setBrokerAll), and the negotiation: your counter to the offer on your desk (counterSale) or to
//! one bidder (counterBid) or to every one at once (counterAll), the list called for its best and final
//! (bestAndFinal), a bid taken (acceptBid). Each as the TypeScript action did it; and an offer taken (acceptSaleOffer,
//! sales.rs accept_sale_offer). test/rs-action.mjs replays them.
use serde_json::Value;
use crate::jsnum::round;
use crate::state::types::*;
use crate::state::JsNum;
use crate::month::lots::{self, TownSnap};
use crate::month::tables as T;
use super::Outcome as Answer;

/// An argument read as the TypeScript reads it: a string, a number (None where absent), a flag, an object.
fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
fn arg_num(a: &[Value], i: usize) -> Option<f64> { a.get(i).and_then(Value::as_f64) }
fn arg_bool(a: &[Value], i: usize) -> bool { a.get(i).and_then(Value::as_bool).unwrap_or(false) }
fn arg_obj(a: &[Value], i: usize) -> &Value { a.get(i).unwrap_or(&Value::Null) }

fn money(x: f64) -> String { crate::month::demand::money(x) }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
fn rec_of(s: &GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str) -> Option<ParcelRecord> {
    let mut snap = TownSnap::new(s, p);
    lots::resolve_rec(p, s, &mut snap, bbl)
}
fn plural(n: f64) -> &'static str { if n == 1.0 { "" } else { "s" } }
fn n2s(x: f64) -> String { crate::fmt::number_to_string(x) }

/// A standing instruction as the action is handed it: absent, given (a number), or given as something that is not
/// one (`null`: JSON's NaN), which actions.ts saleInstructionsError refuses.
#[derive(Clone, Copy, PartialEq)]
enum Num { Absent, Bad, N(f64) }
fn num_of(o: &Value, k: &str) -> Num {
    match o.get(k) { None => Num::Absent, Some(v) => match v.as_f64() { Some(x) if x.is_finite() => Num::N(x), _ => Num::Bad } }
}

/// actions.ts saleInstructionsError: why a set of standing instructions is not one a broker could act on.
fn instructions_error(a: Num, d: Num) -> Option<&'static str> {
    if matches!(a, Num::Bad) || matches!(a, Num::N(x) if x <= 0.0) { return Some("Enter a valid accept price."); }
    if matches!(d, Num::Bad) || matches!(d, Num::N(x) if x <= 0.0) { return Some("Enter a valid decline price."); }
    if let (Num::N(a), Num::N(d)) = (a, d) { if d > a { return Some("Decline price is above the accept price."); } }
    None
}

/// actions.ts setSaleInstructions(s, bbl, ins): `{}` or null withdraws them.
fn set_sale_instructions(s: &mut GameState, bbl: &str, ins: &Value) -> Answer {
    let Some(sale) = s.holdings.get(bbl).and_then(|h| h.sale.as_ref()) else { return Answer::err("That is not on the market.") };
    if sale.unsolicited == Some(true) { return Answer::err("Unsolicited offer. No listing, so no broker to instruct."); }
    let given = !ins.is_null();
    let (a, d) = if given { (num_of(ins, "acceptAtOrAbove"), num_of(ins, "declineBelow")) } else { (Num::Absent, Num::Absent) };
    if given { if let Some(e) = instructions_error(a, d) { return Answer::err(e); } }
    let sale = s.holdings.get_mut(bbl).unwrap().sale.as_mut().unwrap();
    // cleanInstructions: each given number rounded; none given, none kept
    let clean = |x: Num| match x { Num::N(v) => Some(JsNum(round(v))), _ => None };
    let (ca, cd) = (clean(a), clean(d));
    sale.instructions = if ca.is_none() && cd.is_none() { None } else { Some(SaleInstructions { acceptAtOrAbove: ca, declineBelow: cd }) };
    if let Some(o) = sale.offer.as_mut() { o.held = None; o.heldWhy = None; }
    for b in sale.bids.iter_mut().flatten() { b.held = None; }
    Answer::ok()
}

/// actions.ts repriceListing(s, parcels, bbl, ask): the ask moved at any time, up or down, on the same listing. A cut brings back
/// the firms that had let it go at the old ask (month/sales.rs may_return).
fn reprice_listing(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, ask: Option<f64>) -> Answer {
    let Some(was) = s.holdings.get(bbl).and_then(|h| h.sale.as_ref()).map(|x| x.ask.0) else { return Answer::err("That is not on the market.") };
    let Some(rec) = rec_of(s, p, bbl) else { return Answer::err("Unknown parcel.") };
    let px = round(ask.unwrap_or(f64::NAN));
    if !px.is_finite() || px <= 0.0 { return Answer::err("Enter a valid price."); }
    if px == was { return Answer::err("That is already the asking price."); }
    let cut = px < was;
    let sale = s.holdings.get_mut(bbl).unwrap().sale.as_mut().unwrap();
    sale.ask = JsNum(px);
    sale.est = None;
    if cut { sale.passed = None; }
    if cut { news(s, NewsItemKind::Info, format!("Ask cut · {} · {} from {}.", rec.address, money(px), money(was))); }
    else { news(s, NewsItemKind::Warn, format!("Ask raised · {} · {} from {}.", rec.address, money(px), money(was))); }
    Answer::msg(if cut { "Repriced down." } else { "Repriced up." })
}

/// actions.ts setBroker(s, parcels, bbl, on): the leasing exclusive on one commercial building.
fn set_broker(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, on: bool) -> Answer {
    let rec = rec_of(s, p, bbl);
    let (Some(h), Some(rec)) = (s.holdings.get(bbl), rec) else { return Answer::err("You don't own that.") };
    if h.groundLeased == Some(true) { return Answer::err("Ground leased. The ground tenant controls leasing."); }
    let job = crate::month::devlease::job_lets(s, bbl);
    if on && !job.unwrap_or_else(|| lots::is_commercial(&rec)) { return Answer::err("Leasing brokers cover commercial space only."); }
    // (dropped here alone, while "Hire for all" stands, it stays dropped)
    let standing = s.brokerAll == Some(true);
    s.holdings.get_mut(bbl).unwrap().broker = if on { Some(true) } else if standing { Some(false) } else { None };
    news(s, NewsItemKind::Info, if on && job.is_some() {
        format!("Leasing exclusive · {} (under construction) · marketed to every tenant broker. Commission 6% of base rent over the term on each new lease, due when the building opens.", rec.address)
    } else if on {
        format!("Leasing exclusive · {} · marketed to every tenant broker. Commission 6% of base rent over the term on each new lease. You negotiate and sign.", rec.address)
    } else { format!("Leasing exclusive ended · {}. Commission is now 4% on a new lease, 2% on a renewal. LOIs it already brought still pay 6%.", rec.address) });
    Answer::ok()
}

/// actions.ts setBrokerAll(s, parcels, on): the exclusive across the book; a residential or ground-leased building
/// is skipped, not refused.
fn set_broker_all(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, on: bool) -> Answer {
    let keep = s.clone();
    let (mut n, mut skipped) = (0.0, 0.0);
    let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
    for b in &keys {
        let Some(rec) = rec_of(s, p, b) else { continue };
        let job = crate::month::devlease::job_lets(s, b);
        if job.is_none() && (rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan())) { continue; }
        let h = s.holdings.get_mut(b).unwrap();
        if h.groundLeased == Some(true) { skipped += 1.0; continue; }
        if !job.unwrap_or_else(|| lots::is_commercial(&rec)) { skipped += 1.0; continue; }
        let had = h.broker == Some(true);
        h.broker = if on { Some(true) } else { None };
        if on != had { n += 1.0; }
    }
    // the order stands until all are dropped: a building with space to let again gets its broker back (leasingmonth.rs)
    let stood = s.brokerAll == Some(true);
    s.brokerAll = if on { Some(true) } else { None };
    if n == 0.0 && stood != on { return Answer::msg(if on { "Leasing brokers hired whenever a building has space to lease." } else { "Leasing brokers no longer hired for new vacancies." }); }
    if n == 0.0 {
        *s = keep;
        return Answer::err(if on { "Every commercial building already has a leasing broker." } else { "No building has a leasing broker." });
    }
    news(s, NewsItemKind::Info, if on {
        format!("Leasing exclusive · {} building{} · marketed to every tenant broker. Commission 6% of base rent over the term on each new lease. You review every LOI.{}",
            n2s(n), plural(n), if skipped != 0.0 { format!(" {} residential building{} excluded.", n2s(skipped), plural(skipped)) } else { String::new() })
    } else { format!("Leasing exclusive ended · {} building{}. Commission is now 4% on a new lease, 2% on a renewal. LOIs it already brought still pay 6%.", n2s(n), plural(n)) });
    Answer::msg(if on { format!("{} leasing exclusive{}. Brokers find tenants, you sign.", n2s(n), plural(n)) } else { format!("{} leasing exclusive{} ended.", n2s(n), plural(n)) })
}

/// actions.ts listForSale(s, parcels, bbl, ask, mode = "quiet", instructions?): on the market quietly at an ask, or with a
/// broker who puts it to every buyer. It stays there until you sell or withdraw it.
fn list_for_sale(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, ask: Option<f64>, marketed: bool, ins: &Value) -> Answer {
    // `instructions ? ...`: absent or null gives none
    let given = !ins.is_null();
    let (a, d) = if given { (num_of(ins, "acceptAtOrAbove"), num_of(ins, "declineBelow")) } else { (Num::Absent, Num::Absent) };
    if given { if let Some(e) = instructions_error(a, d) { return Answer::err(e); } }
    let clean = |x: Num| match x { Num::N(v) => Some(JsNum(round(v))), _ => None };
    let instr = match (clean(a), clean(d)) { (None, None) => None, (ca, cd) => Some(SaleInstructions { acceptAtOrAbove: ca, declineBelow: cd }) };
    if s.merged.as_ref().is_some_and(|m| m.get(bbl).is_some_and(|v| !v.is_empty())) { return Answer::err("That lot is part of an assemblage. Sell the whole site."); }
    let Some(h) = s.holdings.get(bbl) else { return Answer::err("You don't own that parcel.") };
    if h.renovatingUntilM.is_some_and(|u| s.month.0 < u.0) { return Answer::err("Cannot list during a renovation. Finish the work first."); }
    if s.developments.get(bbl).is_some() { return Answer::err("Cannot sell during construction. Finish the building first."); }
    if let Some(why) = crate::month::sales::under_contract(s, bbl) { return Answer::err(why); }
    let Some(rec) = rec_of(s, p, bbl) else { return Answer::err("Unknown parcel.") };
    let ask = ask.unwrap_or(f64::NAN);
    if !ask.is_finite() || ask <= 0.0 { return Answer::err("Enter a valid price."); }
    let m = s.month.0;
    let sale = HoldingSale { ask: JsNum(round(ask)), listedM: JsNum(m), unsolicited: None, arriveAcc: None,
        mode: Some(if marketed { HoldingSaleMode::Marketed } else { HoldingSaleMode::Quiet }),
        callM: None, bids: None, round: if marketed { Some(JsNum(0.0)) } else { None },
        offer: None, firmT0: None, passed: None, instructions: instr, again: None, est: None };
    let h = s.holdings.get_mut(bbl).unwrap();
    h.sale = Some(crate::month::sales::listed_again(h, sale));
    h.pulled = None;
    super::portfolio::leave_packages(s, p, bbl);
    news(s, NewsItemKind::Info, if marketed {
        format!("Listed with broker · {} · asking price {} · 2.5% fee.", rec.address, money(ask))
    } else { format!("Listed quietly · {} · ask {} · no broker.", rec.address, money(ask)) });
    Answer::ok()
}

fn month_label(m: f64) -> String { crate::month::econ::month_label(m) }
fn idx_of(a: &[Value], i: usize) -> Option<usize> { arg_num(a, i).filter(|x| *x >= 0.0 && x.fract() == 0.0).map(|x| x as usize) }
fn empty_offer(price: f64, expires: f64, from: &str, firm_id: Option<String>) -> HoldingSaleOffer {
    HoldingSaleOffer { price: JsNum(price), expiresM: JsNum(expires), countered: None, from: Some(from.into()), firmId: firm_id, retrade: None, held: None, heldWhy: None, contract: None,
        pkg: None, max: None, cover: None, atM: None, open: None, counterM: None, rivals: None, r#final: None, asm: None, closeM: None, limit: None }
}

/// actions.ts counterSale(s, parcels, bbl, price): your number to the buyer behind the offer on your desk.
fn counter_sale(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, price: Option<f64>) -> Answer {
    let Some(o0) = s.holdings.get(bbl).and_then(|h| h.sale.as_ref()).and_then(|x| x.offer.clone()) else { return Answer::err("There is no offer to counter.") };
    if o0.countered == Some(true) { return Answer::err("They already agreed to your price. Accept it."); }
    if o0.contract == Some(true) { return Answer::err("That is a signed contract."); }
    if o0.counterM.is_some_and(|c| c.0 == s.month.0) { return Answer::err(format!("{} already answered this month. Counter again next month.", o0.from.as_deref().unwrap_or("The buyer"))); }
    let Some(rec) = rec_of(s, p, bbl) else { return Answer::err("Unknown parcel.") };
    let price = price.unwrap_or(f64::NAN);
    if !price.is_finite() || price <= 0.0 { return Answer::err("Enter a valid price."); }
    let px = round(price);
    if px <= o0.price.0 { return Answer::err("A counter must be above the offer. Accept it instead."); }
    let who = o0.from.clone().unwrap_or_else(|| "The buyer".into());
    let (m, listed) = (s.month.0, s.holdings.get(bbl).unwrap().sale.as_ref().unwrap().listedM.0);
    let (open, at) = {
        let o = s.holdings.get_mut(bbl).unwrap().sale.as_mut().unwrap().offer.as_mut().unwrap();
        if o.open.is_none() { o.open = Some(o.price); }
        if o.atM.is_none() { o.atM = Some(JsNum(listed)); }
        o.counterM = Some(JsNum(m));
        (o.open.unwrap().0, o.atM.unwrap().0)
    };
    let cur = o0.price.0;
    let mv = match (&o0.firmId, o0.retrade.as_deref().filter(|r| !r.is_empty())) {
        (Some(id), None) if !id.is_empty() => crate::month::sales::firm_answer(s, p, bbl, id, open, at, px, cur, None),
        _ => None,
    };
    let stands = match &mv { None => true, Some(v) => v.kind == "counter" && v.price <= cur };
    if stands {
        let best = mv.as_ref().is_some_and(|v| v.kind == "counter" && v.fin);
        news(s, NewsItemKind::Info, if best { format!("{who}: {} is best and final · {}.", money(cur), rec.address) }
            else { format!("{who} holds at {} this month · {}.", money(cur), rec.address) });
        return Answer::msg(if best { format!("Best and final at {}.", money(cur)) } else { format!("Holding at {} this month. Counter again next month.", money(cur)) });
    }
    let mv = mv.unwrap();
    if mv.kind == "accept" {
        let o = s.holdings.get_mut(bbl).unwrap().sale.as_mut().unwrap().offer.as_mut().unwrap();
        o.price = JsNum(px); o.countered = Some(true); o.expiresM = JsNum(m + 2.0);
        news(s, NewsItemKind::Deal, format!("Counter accepted at {}: {}, up from {}. Good until {}.", rec.address, money(px), money(cur), month_label(m + 2.0)));
        return Answer::msg(format!("Counter accepted · {}", money(px)));
    }
    if mv.kind == "counter" {
        let o = s.holdings.get_mut(bbl).unwrap().sale.as_mut().unwrap().offer.as_mut().unwrap();
        o.price = JsNum(mv.price); o.expiresM = JsNum(m + 2.0);
        if mv.fin { o.r#final = Some(true); }
        let fin = if mv.fin { ", final" } else { "" };
        news(s, NewsItemKind::Deal, format!("{who} countered at {}{fin} · {} · up from {}. Good until {}.", money(mv.price), rec.address, money(cur), month_label(m + 2.0)));
        return Answer::msg(format!("Countered at {}{fin}.", money(mv.price)));
    }
    let h = s.holdings.get_mut(bbl).unwrap();
    let was_unsolicited = h.sale.as_ref().unwrap().unsolicited == Some(true);
    let gone = h.sale.as_mut().unwrap().offer.take();
    if was_unsolicited { h.sale = None; }
    news(s, NewsItemKind::Warn, format!("{who} walked · {} · {}{}", rec.address,
        if mv.why == "pursuit" { format!("pursuing other deals at your {}.", money(px)) } else { format!("your {} is above their value.", money(px)) },
        if was_unsolicited { " Unsolicited offer withdrawn." } else { "" }));
    if let Some(gone) = gone.filter(|_| !was_unsolicited) {
        if crate::month::sales::backup_steps_up(s, p, bbl, &gone) {
            let c = gone.cover.unwrap();
            return Answer::msg(format!("Buyer walked. {} is next at {}.", c.from, money(c.price.0)));
        }
    }
    Answer::msg("Buyer walked.")
}

fn bids_of<'a>(s: &'a mut GameState, bbl: &str) -> &'a mut Vec<Bid> { s.holdings.get_mut(bbl).unwrap().sale.as_mut().unwrap().bids.as_mut().unwrap() }

/// actions.ts counterBid(s, parcels, bbl, index, price): a private call to one bidder on your list.
fn counter_bid(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, index: Option<usize>, price: Option<f64>) -> Answer {
    let sale0 = s.holdings.get(bbl).and_then(|h| h.sale.clone());
    let b0 = sale0.as_ref().zip(index).and_then(|(x, i)| x.bids.as_ref().and_then(|b| b.get(i)).cloned());
    let (Some(sale0), Some(b0), Some(i)) = (sale0, b0, index) else { return Answer::err("There is no bid there.") };
    if b0.dropped == Some(true) { return Answer::err("That bidder has withdrawn."); }
    if sale0.round.map_or(0.0, |v| v.0) > 0.0 || b0.r#final == Some(true) { return Answer::err("That was its best and final."); }
    if b0.counterM.is_some_and(|c| c.0 == s.month.0) { return Answer::err(format!("{} already answered this month. Counter again next month.", b0.name)); }
    let Some(rec) = rec_of(s, p, bbl) else { return Answer::err("Unknown parcel.") };
    let price = price.unwrap_or(f64::NAN);
    if !price.is_finite() || price <= 0.0 { return Answer::err("Enter a valid price."); }
    let px = round(price);
    if px <= b0.price.0 { return Answer::err("A counter must be above the offer. Accept it instead."); }
    let others = rivals_of(sale0.bids.as_deref().unwrap_or_default(), i);
    let (mv, read) = ask_bidder(s, p, bbl, i, px, others);
    let said = settle_answer(s, bbl, i, px, mv, read);
    let (name, was) = (b0.name, money(b0.price.0));
    if !matches!(said, Said::Holds | Said::Final) { crate::month::sales::rank_bids(bids_of(s, bbl)); }
    match said {
        Said::Final => {
            news(s, NewsItemKind::Info, format!("{name}: {was} is best and final · {}.", rec.address));
            Answer::msg(format!("{name}: {was} is best and final."))
        }
        Said::Holds => {
            news(s, NewsItemKind::Info, format!("{name} holds at {was} this month · {}.", rec.address));
            Answer::msg(format!("{name} holds at {was} this month. Counter again next month."))
        }
        Said::Agreed => {
            news(s, NewsItemKind::Deal, format!("Bid raised · {} · {name} · {} from {was}.", rec.address, money(px)));
            Answer::msg(format!("Bid raised to {}.", money(px)))
        }
        Said::Raised(to) => {
            news(s, NewsItemKind::Info, format!("Counter · {} · {name} countered at {} from {was}.", rec.address, money(to)));
            Answer::msg(format!("{name} countered at {}.", money(to)))
        }
        Said::Walked => {
            news(s, NewsItemKind::Warn, format!("{name} walked · {} · after your {} counter.", rec.address, money(px)));
            Answer::msg(format!("{name} walked."))
        }
    }
}

/// What a bidder says to your counter: it takes your number, comes up to its own, stays where it is, stays there for good,
/// or walks.
enum Said { Agreed, Raised(f64), Holds, Final, Walked }

/// The other firms still bidding, which is what a bidder is told of the room.
fn rivals_of(bids: &[Bid], i: usize) -> f64 {
    bids.iter().enumerate().filter(|(k, x)| *k != i && x.dropped != Some(true) && x.firmId != bids[i].firmId).count() as f64
}

/// Your number put to one bidder: its answer on its own book, and, where its bid moves, what it read then. Notes only that
/// it was asked.
fn ask_bidder(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, i: usize, px: f64, others: f64) -> (Option<crate::month::sales::FirmMove>, Option<BidRead>) {
    let (m, at0) = (s.month, s.holdings.get(bbl).unwrap().sale.as_ref().unwrap().listedM);
    let bid = &mut bids_of(s, bbl)[i];
    bid.countered = Some(true);
    bid.counterM = Some(m);
    let (open, at) = (bid.open.get_or_insert(bid.price).0, bid.atM.get_or_insert(at0).0);
    let (firm, cur) = (bid.firmId.clone(), bid.price.0);
    let mv = firm.as_deref().filter(|x| !x.is_empty()).and_then(|id| crate::month::sales::firm_answer(s, p, bbl, id, open, at, px, cur, Some(others)));
    let moves = mv.as_ref().is_some_and(|v| !stands(v, cur));
    let read = if moves { crate::month::sales::bid_read(s, p, bbl, firm.as_deref(), cur) } else { None };
    (mv, read)
}
/// An answer that leaves the bid where it is.
fn stands(v: &crate::month::sales::FirmMove, cur: f64) -> bool { v.kind == "counter" && v.price <= cur }

/// That answer written on its bid. The list is not ranked again here, so a place in it still names the same bidder.
fn settle_answer(s: &mut GameState, bbl: &str, i: usize, px: f64, mv: Option<crate::month::sales::FirmMove>, read: Option<BidRead>) -> Said {
    let good = crate::month::sales::good_until(s.month.0);
    let b = &mut bids_of(s, bbl)[i];
    let Some(mv) = mv.filter(|v| !stands(v, b.price.0) || v.fin) else { b.note = "Holding at its price.".into(); return Said::Holds };
    if stands(&mv, b.price.0) { b.note = "Best and final.".into(); return Said::Final; }
    if mv.kind == "accept" || mv.kind == "counter" {
        let agreed = mv.kind == "accept";
        let to = if agreed { px } else { mv.price };
        (b.price, b.expiresM, b.read) = (JsNum(to), Some(good), read);
        b.note = if agreed { "Agreed to your counter.".into() } else { format!("Countered at {}.", money(to)) };
        return if agreed { Said::Agreed } else { Said::Raised(to) };
    }
    b.dropped = Some(true);
    b.note = "Walked: your price is above its value.".into();
    let (firm, was) = (b.firmId.clone(), b.price);
    crate::month::sales::let_go(s, bbl, firm.as_deref(), was);
    Said::Walked
}

/// ONE NUMBER TO EVERY BIDDER (counterAll): each hears it in the same moment, so each answers on the bids as they stood
/// before anyone did, and no answer depends on whose came first. A bidder is asked as counter_bid asks it, once a month and
/// never after its last word; a bid already at the price or over it is left alone.
fn counter_all(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, price: Option<f64>) -> Answer {
    let Some(sale) = s.holdings.get(bbl).and_then(|h| h.sale.as_ref()) else { return Answer::err("There are no bids to counter.") };
    let (bids, called) = (sale.bids.clone().unwrap_or_default(), sale.round.map_or(0.0, |v| v.0) > 0.0);
    let live = |b: &Bid| b.dropped != Some(true);
    let last = |b: &Bid| called || b.r#final == Some(true);
    let asked = |b: &Bid| b.counterM.is_some_and(|c| c.0 == s.month.0);
    if !bids.iter().any(live) { return Answer::err("There are no bids to counter."); }
    let can: Vec<usize> = (0..bids.len()).filter(|&i| live(&bids[i]) && !last(&bids[i]) && !asked(&bids[i])).collect();
    if can.is_empty() {
        return Answer::err(if bids.iter().any(|b| live(b) && !last(b)) { "Every bidder already answered this month. Counter again next month." } else { "Every bid is best and final." });
    }
    let Some(rec) = rec_of(s, p, bbl) else { return Answer::err("Unknown parcel.") };
    let price = price.unwrap_or(f64::NAN);
    if !price.is_finite() || price <= 0.0 { return Answer::err("Enter a valid price."); }
    let px = round(price);
    let to: Vec<usize> = can.into_iter().filter(|&i| bids[i].price.0 < px).collect();
    if to.is_empty() { return Answer::err("Every bid is at or over that price. Accept one instead."); }
    let answers: Vec<_> = to.iter().map(|&i| (i, ask_bidder(s, p, bbl, i, px, rivals_of(&bids, i)))).collect();
    let (mut agreed, mut raised, mut held, mut walked) = (0, 0, 0, 0);
    for (i, (mv, read)) in answers {
        match settle_answer(s, bbl, i, px, mv, read) {
            Said::Agreed => agreed += 1,
            Said::Raised(_) => raised += 1,
            Said::Holds | Said::Final => held += 1,
            Said::Walked => walked += 1,
        }
    }
    let now = bids_of(s, bbl);
    crate::month::sales::rank_bids(now);
    let full = |x: f64| format!("${}", crate::fmt::to_locale_string(round(x)));
    let best = now.iter().find(|b| live(b)).map(|b| format!("High bid {} from {}.", full(b.price.0), b.name.trim_end_matches('.')));
    let n = to.len();
    let came = [(agreed, "agreed"), (raised, "raised"), (held, "held"), (walked, "walked")].iter().filter(|x| x.0 > 0).map(|x| format!("{} {}", x.0, x.1)).collect::<Vec<_>>().join(", ");
    let head = format!("Countered {n} bidder{} at {}", plural(n as f64), full(px));
    let kind = if agreed > 0 { NewsItemKind::Deal } else if best.is_none() { NewsItemKind::Warn } else { NewsItemKind::Info };
    let tail = format!("{came}. {}", best.unwrap_or_else(|| "No bids left.".into()));
    news(s, kind, format!("{head} · {}: {tail}", rec.address));
    Answer::msg(format!("{head}: {tail}"))
}

/// YOUR STANDING ORDER ON BIDS (month/standingorders.rs): your broker puts your asking price to every bidder under it, as you
/// would with counter_all. One further off than the order shows you is asked each month. One inside that is asked once and is
/// yours from then on: a buyer near the end of its search walks from a price over its limit, and a bid you want to see is not
/// put at that risk again without you.
pub(crate) fn broker_counters(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str) {
    use crate::month::standingorders::{broker_has, counters_bids, did};
    if !counters_bids(s) { return; }
    let Some(sale) = s.holdings.get(bbl).and_then(|h| h.sale.clone()).filter(|x| x.unsolicited != Some(true)) else { return };
    let px = sale.ask.0;
    // (each firm is asked on today's money, as when you ask)
    let noted = s.monthReserve.take();
    let mut came: Vec<(String, f64, f64)> = Vec::new();
    if let Some(o) = sale.offer.as_ref() {
        // the one offer there is: a quiet listing's, or the next in line's once the buyer in front has gone
        let fresh = o.contract != Some(true) && o.held != Some(true) && o.countered != Some(true) && o.retrade.is_none() && o.counterM.is_none_or(|c| c.0 != s.month.0);
        if fresh && o.price.0 < px && (o.counterM.is_none() || broker_has(s, &sale, o.price.0)) {
            let (was, who) = (o.price.0, o.from.clone().unwrap_or_default());
            let _ = counter_sale(s, p, bbl, Some(px));
            if let Some(now) = s.holdings.get(bbl).and_then(|h| h.sale.as_ref()).and_then(|x| x.offer.as_ref()).filter(|n| n.from == o.from).map(|n| n.price.0) { came.push((who, was, now)); }
        }
    } else if sale.round.map_or(0.0, |v| v.0) == 0.0 {
        let bids = sale.bids.clone().unwrap_or_default();
        let ask = |b: &Bid| b.dropped != Some(true) && b.r#final != Some(true) && b.price.0 < px && b.counterM.is_none_or(|c| c.0 != s.month.0)
            && (b.countered != Some(true) || broker_has(s, &sale, b.price.0));
        let to: Vec<usize> = (0..bids.len()).filter(|&i| ask(&bids[i])).collect();
        let answers: Vec<_> = to.iter().map(|&i| (i, ask_bidder(s, p, bbl, i, px, rivals_of(&bids, i)))).collect();
        for (i, (mv, read)) in answers {
            let said = settle_answer(s, bbl, i, px, mv, read);
            let was = bids[i].price.0;
            match said {
                Said::Agreed => came.push((bids[i].name.clone(), was, px)),
                Said::Raised(now) => came.push((bids[i].name.clone(), was, now)),
                Said::Walked if !broker_has(s, &sale, was) => {
                    let at = rec_of(s, p, bbl).map_or_else(|| bbl.to_string(), |r| r.address);
                    news(s, NewsItemKind::Warn, format!("{} walked · {at} · bid {}, your broker countered at {}.", bids[i].name, money(was), money(px)));
                }
                _ => {}
            }
        }
        if !to.is_empty() { crate::month::sales::rank_bids(bids_of(s, bbl)); }
    }
    s.monthReserve = noted;
    for (who, was, now) in came {
        if now <= was || broker_has(s, &sale, now) { continue; }
        did(s, "bid", Some(bbl), Some(&who), now);
        if sale.offer.is_some() { continue; }   // (counter_sale has said it)
        let at = rec_of(s, p, bbl).map_or_else(|| bbl.to_string(), |r| r.address);
        news(s, NewsItemKind::Deal, format!("Bid raised · {at} · {who} · {} from {}, after your broker's counter.", money(now), money(was)));
    }
}
/// The order as it is given: the bids already in are countered now, not next month.
pub(crate) fn broker_counters_all(s: &mut GameState) {
    if !crate::month::standingorders::counters_bids(s) { return; }
    let on: Vec<String> = s.holdings.0.iter().filter(|(_, h)| h.sale.is_some()).map(|(b, _)| b.clone()).collect();
    lots::with_parcels(|p| for b in &on { broker_counters(s, p, b); });
}

/// actions.ts bestAndFinal(s, parcels, bbl): the list called for its best and final (the top three, on today's books).
pub(crate) fn best_and_final(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str) -> Answer {
    let Some(sale) = s.holdings.get(bbl).and_then(|h| h.sale.as_ref()) else { return Answer::err("No bids to go back to.") };
    if !sale.bids.as_ref().is_some_and(|b| !b.is_empty()) { return Answer::err("No bids to go back to."); }
    if sale.round.map_or(0.0, |v| v.0) > 0.0 { return Answer::err("You already called for best and final once."); }
    let bids0 = sale.bids.clone().unwrap();
    let rec = rec_of(s, p, bbl);
    let mut ix: Vec<usize> = Vec::new();
    let mut xs: Vec<crate::month::negotiation::Finalist> = Vec::new();
    let mut known: Vec<bool> = Vec::new();
    let mut reads: Vec<Option<BidRead>> = Vec::new();
    for (k, b) in bids0.iter().enumerate() {
        if b.dropped == Some(true) { continue; }
        let today = crate::month::sales::walk_away_today(s, p, bbl, b.firmId.as_deref(), b.price.0);
        let kn = match today { Some((w, can, _)) => Some(if can { w } else { 0.0 }), None => b.max.map(|v| v.0) };
        ix.push(k);
        known.push(kn.is_some());
        reads.push(crate::month::sales::bid_read(s, p, bbl, b.firmId.as_deref(), b.price.0));
        xs.push(crate::month::negotiation::Finalist { price: b.price.0, walk: kn.unwrap_or(b.price.0), dropped: false, player: false, finalist: false });
    }
    crate::month::negotiation::deadline_round(&mut xs, 3);
    let (mut walked, mut lifted) = (0.0, 0.0);
    let good = crate::month::sales::good_until(s.month.0);
    let ns = s.holdings.get_mut(bbl).unwrap().sale.as_mut().unwrap();
    let bids = ns.bids.as_mut().unwrap();
    for (j, e) in xs.iter().enumerate() {
        if !e.finalist { continue; }
        let b = &mut bids[ix[j]];
        if e.dropped { b.dropped = Some(true); walked += 1.0; continue; }
        if e.price > b.price.0 { lifted += 1.0; }
        b.price = JsNum(e.price);
        b.expiresM = Some(good);
        b.read = reads[j].take();
        if known[j] { b.max = Some(JsNum(e.walk)); }
    }
    let lost: Vec<(Option<String>, JsNum)> = xs.iter().enumerate().filter(|(_, e)| e.finalist && e.dropped).map(|(j, _)| (bids[ix[j]].firmId.clone(), bids[ix[j]].price)).collect();
    ns.round = Some(JsNum(1.0));
    crate::month::sales::rank_bids(bids);
    let best = bids.iter().find(|b| b.dropped != Some(true)).map(|b| (b.price.0, b.name.clone()));
    for (id, px) in lost { crate::month::sales::let_go(s, bbl, id.as_deref(), px); }
    let addr = rec.map_or(bbl.to_string(), |r| r.address);
    news(s, if best.is_some() { NewsItemKind::Deal } else { NewsItemKind::Warn }, format!("Best and final · {addr}: {} raised, {} walked. {}", n2s(lifted), n2s(walked),
        match &best { Some((px, who)) => format!("High bid {} from {who}.", money(*px)), None => "All bidders withdrew.".into() }));
    Answer::msg(if best.is_some() { "Bids refreshed." } else { "All bidders withdrew." })
}

/// Why a buyer whose bid you took will not sign (first time player 15): what stops it closing at its price, or, where it
/// could close, what took its number to nothing: its money (`purse`) or its own plan for the building.
fn withdrew_why(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, firm: Option<&str>, price: f64, purse: bool) -> &'static str {
    use crate::month::closing::{close_block, Block};
    if firm.is_some_and(|f| crate::month::privatebuyers::of_key(f).is_some()) { return if purse { Block::Money } else { Block::Price }.words(); }
    let (Some(ri), Some(rec)) = (s.rivals.iter().position(|r| Some(r.id.as_str()) == firm), rec_of(s, p, bbl)) else { return Block::Closed.words() };
    crate::month::dealview::as_outsider(|| close_block(s, p, ri, &rec, price, false)).unwrap_or(if purse { Block::Money } else { Block::Price }).words()
}

/// actions.ts acceptBid(s, parcels, bbl, index, name?): you take a bid, and find out whether the buyer meant it.
pub(crate) fn accept_bid(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, index: Option<usize>, name: Option<&str>) -> Answer {
    let bids0: Vec<Bid> = s.holdings.get(bbl).and_then(|h| h.sale.as_ref()).and_then(|x| x.bids.clone()).unwrap_or_default();
    let mut index = index;
    if let Some(nm) = name {
        if index.and_then(|i| bids0.get(i)).map(|b| b.name.as_str()) != Some(nm) {
            match bids0.iter().position(|b| b.name == nm) { Some(at) => index = Some(at), None => return Answer::err("That bid is not on the table.") }
        }
    }
    let Some(i) = index.filter(|&i| bids0.get(i).is_some_and(|b| b.dropped != Some(true))) else { return Answer::err("That bid is not on the table.") };
    let b = bids0[i].clone();
    let rec = rec_of(s, p, bbl);
    let addr = rec.map_or(bbl.to_string(), |r| r.address);
    let m = s.month.0;
    // (the next best bidder is asked if this one does not close: sales.rs backup_steps_up)
    let next = bids0.iter().enumerate().find(|(k, x)| *k != i && x.dropped != Some(true) && x.name != b.name).map(|(_, x)| HoldingSaleOfferCover { from: x.name.clone(), price: x.price, id: x.firmId.clone() });
    let answer = crate::month::sales::answer_to_yes(s, p, bbl, b.firmId.as_deref(), b.price.0);
    if let crate::month::sales::Answered::Walks { money: purse } = answer {
        let why = withdrew_why(s, p, bbl, b.firmId.as_deref(), b.price.0, purse);
        let bids = bids_of(s, bbl);
        bids[i].dropped = Some(true);
        bids[i].note = format!("Withdrew: {why}.");
        crate::month::sales::rank_bids(bids);
        if !purse { crate::month::sales::let_go(s, bbl, b.firmId.as_deref(), b.price); }
        crate::month::sales::note_taken(s, b.firmId.as_deref(), false, true);
        news(s, NewsItemKind::Warn, format!("{} withdrew from {addr} before signing: {why}.", b.name));
        return Answer::msg(format!("{} withdrew: {why}.", b.name));
    }
    if let crate::month::sales::Answered::Cuts(walk) = answer {
        let reason = crate::month::sales::cut_why(s, p, bbl, b.firmId.as_deref(), b.read.as_ref(), b.price.0);
        crate::month::sales::note_taken(s, b.firmId.as_deref(), true, false);
        // Nothing is signed, so every bid stands, this one at its new price and its last: you take it, or another.
        let read = crate::month::sales::bid_read(s, p, bbl, b.firmId.as_deref(), walk);
        let bids = bids_of(s, bbl);
        let x = &mut bids[i];
        (x.price, x.max, x.expiresM) = (JsNum(walk), Some(JsNum(walk)), Some(crate::month::sales::good_until(m)));
        (x.r#final, x.held, x.read) = (Some(true), None, read);
        x.note = format!("Cut from {} after you accepted: {reason}.", money(b.price.0));
        crate::month::sales::rank_bids(bids);
        let others = bids.iter().filter(|x| x.dropped != Some(true)).count() - 1;
        let stand = if others == 0 { "No other bids.".to_string() } else { format!("{others} other bid{} still stand{}.", plural(others as f64), if others == 1 { "s" } else { "" }) };
        news(s, NewsItemKind::Warn, format!("{} has cut its price on {addr}: {reason}. Now {}, down from {}. {stand}", b.name, money(walk), money(b.price.0)));
        return Answer::msg(format!("{} cut its bid to {}: {reason}.", b.name, money(walk)));
    }
    crate::month::sales::note_taken(s, b.firmId.as_deref(), false, false);
    let close_m = m + b.closeM.map_or(T::CONTRACT_CLOSE_M, |v| v.0);
    let ns = s.holdings.get_mut(bbl).unwrap().sale.as_mut().unwrap();
    let mut o = empty_offer(b.price.0, close_m, &b.name, b.firmId.clone());
    o.contract = Some(true);
    o.closeM = b.closeM;
    o.cover = next;
    ns.offer = Some(o);
    ns.bids = None;
    news(s, NewsItemKind::Deal, format!("Under contract · {addr} · {} · {}. Closes {}.", b.name, money(b.price.0), month_label(close_m)));
    Answer::msg(format!("Under contract with {} at {}. Closes {}.", b.name, money(b.price.0), month_label(close_m)))
}

/// The sale actions this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Answer> {
    const NAMES: [&str; 10] = ["listForSale", "setSaleInstructions", "repriceListing", "setBroker", "setBrokerAll", "counterSale", "counterBid", "counterAll", "bestAndFinal", "acceptBid"];
    // your yes to an offer signs it, to close when its buyer is ready (sales.rs sign_offer); a refusal is the state as it was
    if name == "acceptSaleOffer" {
        let b = arg_str(a, 0).to_string();
        // (on what the buyer keeps back today, as the end of the month asked it, not the figure it noted when its month opened)
        let noted = s.monthReserve.take();
        return Some(match lots::with_parcels(|p| crate::month::sales::sign_offer(s, p, &b, false)) { Ok(()) => Answer::ok(), Err(e) => { s.monthReserve = noted; Answer::err(e) } });
    }
    if !NAMES.contains(&name) { return None; }
    // each answers on a clone (actions.ts clone), which carries none of the month's noted reserves
    // (GameState.monthReserve; types.ts cloneStateRaw), and works on it; a refusal hands back the state it was
    // given, which the dispatcher restores whole
    s.monthReserve = None;
    Some(match name {
        "listForSale" => {
            let (b, ask, mk) = (arg_str(a, 0).to_string(), arg_num(a, 1), a.get(2).and_then(Value::as_str) == Some("marketed"));
            let ins = arg_obj(a, 3).clone();
            lots::with_parcels(|p| list_for_sale(s, p, &b, ask, mk, &ins))
        }
        "setSaleInstructions" => set_sale_instructions(s, arg_str(a, 0), arg_obj(a, 1)),
        "repriceListing" => { let (b, ask) = (arg_str(a, 0).to_string(), arg_num(a, 1)); lots::with_parcels(|p| reprice_listing(s, p, &b, ask)) }
        "setBroker" => { let (b, on) = (arg_str(a, 0).to_string(), arg_bool(a, 1)); lots::with_parcels(|p| set_broker(s, p, &b, on)) }
        "setBrokerAll" => { let on = arg_bool(a, 0); lots::with_parcels(|p| set_broker_all(s, p, on)) }
        "counterSale" => { let (b, px) = (arg_str(a, 0).to_string(), arg_num(a, 1)); lots::with_parcels(|p| counter_sale(s, p, &b, px)) }
        "counterBid" => { let (b, i, px) = (arg_str(a, 0).to_string(), idx_of(a, 1), arg_num(a, 2)); lots::with_parcels(|p| counter_bid(s, p, &b, i, px)) }
        "counterAll" => { let (b, px) = (arg_str(a, 0).to_string(), arg_num(a, 1)); lots::with_parcels(|p| counter_all(s, p, &b, px)) }
        "bestAndFinal" => { let b = arg_str(a, 0).to_string(); lots::with_parcels(|p| best_and_final(s, p, &b)) }
        "acceptBid" => {
            let (b, i, nm) = (arg_str(a, 0).to_string(), idx_of(a, 1), a.get(2).and_then(Value::as_str).map(String::from));
            lots::with_parcels(|p| accept_bid(s, p, &b, i, nm.as_deref()))
        }
        _ => return None,
    })
}

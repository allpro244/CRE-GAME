//! The player buying off the tape (acquire.ts): an offer on a listing (`negotiate`), the seller's number taken
//! (`acceptCounter`), the table left (`walkAway`). Each as the TypeScript action does it, on the state in place.
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::month::tables as T;
use crate::month::{brokercalls, lots, negotiation as N, owners, sellerread, seller, talks, tapetalk};
use super::{arg, num, text, Outcome};

type P = JsMap<ParcelRecord>;
fn fmt_m(n: f64) -> String { talks::fmt_m(n) }
fn cap(t: &str) -> String { talks::cap(t) }
fn by_buyer() -> NegOfferBy { tapetalk::by_buyer() }
fn by_seller() -> NegOfferBy { tapetalk::by_seller() }
fn standing(n: &Negotiation, by: NegOfferBy) -> Option<&NegOffer> { n.offers.iter().rev().find(|o| o.by == by) }
fn msg(m: impl Into<String>) -> Outcome { Outcome { msg: Some(m.into()), ..Outcome::default() } }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) { s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None }); }

/// An owner you fell out with: it hears nothing from you under its asking price, and sells to you at it like to anyone.
/// (Lower offers wait, or they could be used to find the least it takes.)
pub(super) fn cold_refuse_msg(name: &str) -> String {
    format!("After your past dealings, {name} will only take the asking price from you.")
}
/// owners.ts coldOnDeed: the named holder of this deed who refuses you today (its name), or None.
pub(super) fn cold_on_deed(s: &GameState, p: &P, bbl: &str) -> Option<String> {
    let mut snap = lots::TownSnap::new(s, p);
    owners::named_on(s, p, &mut snap, bbl).filter(|h| brokercalls::is_cold(s, &h.id)).map(|h| h.name)
}

/// acquire.ts readOf: the seller's read of value for a listing, stamped at its first review, else today's.
pub(super) fn read_of(s: &GameState, p: &P, li: &Listing, rec: &ParcelRecord) -> f64 {
    if let Some(r) = li.read { return r.0; }
    let mk = crate::month::land::market_of(&s.econ);
    let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
    let x = sellerread::seller_read_of(s, &lp, p, rec, &li.bbl, li.ask.0, li.holder.as_deref());
    round(if x != 0.0 && !x.is_nan() { x } else { li.ask.0 })
}

/// YOUR FINAL OFFER THAT THIS SELLER TURNED DOWN: its price and month, while the building is up on the listing it was made on.
/// Both sides are held to it, or "final" is only a word: the page says a refusal ends the talks. What the seller asks of
/// everybody it still takes from you, and that comes down with the listing.
pub(super) fn final_refused(s: &GameState, li: &Listing) -> Option<NegOffer> {
    let n = tapetalk::neg(s, &tapetalk::player_neg_id(&li.bbl))?;
    if n.via != NegotiationVia::Listing || n.state != NegotiationState::Walked || n.openedM.0 < li.listedM.0 { return None; }
    standing(n, by_buyer()).filter(|o| o.r#final == Some(true)).cloned()
}

/// acquire.ts talkOn: the player's talk on this listing (the live one, the one it walked from, or a new one from today's ask).
pub(super) fn talk_on(s: &GameState, p: &P, li: &Listing, rec: &ParcelRecord) -> Negotiation {
    let id = tapetalk::player_neg_id(&li.bbl);
    if let Some(old) = tapetalk::neg(s, &id) {
        if old.via == NegotiationVia::Listing && old.openedM.0 >= li.listedM.0 && (old.state == NegotiationState::Open || old.state == NegotiationState::Walked) {
            let mut n = old.clone();
            n.state = NegotiationState::Open;
            n.T = JsNum(max(old.T.0, li.expiresM.0 - 1.0));
            return n;
        }
    }
    let mut snap = lots::TownSnap::new(s, p);
    Negotiation {
        id, bbl: li.bbl.clone(), via: NegotiationVia::Listing, buyer: serde_json::json!({ "k": "player" }), seller: talks::seller_party(s, p, &mut snap, li),
        openedM: s.month, t0: s.month, T: JsNum(tapetalk::last_month_of(s, li)),
        clock: match li.clock { Some(c) => NegotiationClock::from_js(c.as_str()).unwrap(), None => NegotiationClock::Listing },
        A0: li.ask, offers: Vec::new(), state: NegotiationState::Open, why: None, psa: None,
        r#priv: Some(NegotiationPriv { F: JsNum(0.0), L: JsNum(0.0), G: JsNum(0.0), W: None, Tb: None, rho: Some(JsNum(read_of(s, p, li, rec))), b0: None }),
        exit: None, calledM: None,
    }
}

/// acquire.ts keepNeg: store the negotiation and write the Talks the screens read from it.
fn keep_neg(s: &mut GameState, n: &Negotiation, kind: SellerKind, name: &str, note: &str) {
    s.negs.get_or_insert_with(JsMap::new).set(&n.id.clone(), n.clone());
    if n.state != NegotiationState::Open {
        if s.talks.as_ref().and_then(|t| t.get(&n.bbl)).is_some_and(|t| t.agreed != Some(true)) {
            let t = s.talks.as_mut().unwrap();
            t.remove(&n.bbl);
            if t.is_empty() { s.talks = None; }
        }
        return;
    }
    talks::mirror_talk(s, n, kind, name, Some(note));
}

/// firmDeals.ts firmOffersOn: each firm in talks with an offer standing this month, with its record and earnest money.
fn firm_offers_on(s: &GameState, bbl: &str) -> Vec<N::StandingBid> {
    tapetalk::firm_talks_on(s, bbl).into_iter().map(|id| {
        let n = tapetalk::neg(s, &id).unwrap();
        let price = standing(n, by_buyer()).unwrap().price.0;
        N::StandingBid { id: n.id.clone(), price, p_fail: Some(seller::p_fail(s, &tapetalk::party_key_of(&n.buyer))), deposit: Some(round(price * T::PSA_DEPOSIT_PCT)), ..Default::default() }
    }).collect()
}

/// The best of the firms' standing offers: whose, and how much.
fn top_offer(s: &GameState, street: &[N::StandingBid]) -> Option<(String, f64)> {
    let b = street.iter().max_by(|a, b| a.price.total_cmp(&b.price))?;
    let id = tapetalk::neg(s, &b.id)?.buyer.get("id")?.as_str()?;
    s.rivals.iter().find(|r| r.id == id).map(|r| (r.name.clone(), b.price))
}

/// The negotiation signed: its state `psa`, at the price, with the contract's deposit and dates.
fn signed(s: &GameState, mut n: Negotiation, bbl: &str, px: f64) -> Negotiation {
    let t = s.talks.as_ref().and_then(|t| t.get(bbl));
    n.state = NegotiationState::Psa;
    n.psa = Some(NegotiationPsa {
        price: JsNum(px), deposit: JsNum(t.and_then(|t| t.deposit).map_or(0.0, |v| v.0)), signedM: s.month,
        closeByM: JsNum(t.and_then(|t| t.closeByM).map_or(s.month.0 + T::CLOSE_WINDOW_M, |v| v.0)), consentByM: None,
    });
    n
}

fn with_priv(mut n: Negotiation, f: f64, l: f64, rho: f64) -> Negotiation {
    let old = n.r#priv.take();
    n.r#priv = Some(NegotiationPriv {
        F: JsNum(f), L: JsNum(l), G: JsNum(N::seller_target(l, rho)), rho: Some(JsNum(rho)),
        W: old.as_ref().and_then(|o| o.W), Tb: old.as_ref().and_then(|o| o.Tb), b0: old.as_ref().and_then(|o| o.b0),
    });
    n
}

/// acquire.ts negotiate: your offer on a listing, and the seller's answer.
fn negotiate(s: &mut GameState, p: &P, bbl: &str, price: f64, final_offer: bool) -> Outcome {
    let existing = s.talks.as_ref().and_then(|t| t.get(bbl)).cloned();
    if existing.as_ref().is_some_and(|t| t.agreed == Some(true)) { return Outcome::err("Price already agreed. Now close the purchase."); }
    let rec = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, bbl) };
    let Some(rec) = rec else { return Outcome::err("Unknown parcel.") };
    if !s.listings.iter().any(|l| l.bbl == bbl) { return Outcome::err("That property is no longer on the market."); }
    let px = round(price);
    if !px.is_finite() || px <= 0.0 { return Outcome::err("Name a real number."); }
    if let Some(why) = crate::month::takeovers::sold_answer(s, bbl).or_else(|| crate::month::winddown::not_back_to_you(s, bbl, px)) { return Outcome::err(why); }
    let ask = s.listings.iter().find(|l| l.bbl == bbl).map_or(0.0, |l| l.ask.0);
    if let Some(name) = cold_on_deed(s, p, bbl).filter(|_| px < ask) { return Outcome::err(cold_refuse_msg(&name)); }
    // (an offer that stands can be taken at any month end: one the fund could not close on is not made)
    let split = crate::month::buy::fund_split_of(s, p, bbl, round(price));
    if let Some(why) = crate::month::buy::fund_cannot(s, p, bbl, round(price), split) { return Outcome::err(tapetalk::fund_told(&why)); }

    // (a refusal below that TypeScript answers with `s` is put back by the dispatcher)
    let out = (|| -> Result<Outcome, String> {
        // TS answers on a clone, which carries no noted reserves (GameState.monthReserve: keyed by the firms' objects, which the clone replaces)
        s.monthReserve = None;
        { let mut sn = lots::TownSnap::new(s, p); talks::ensure_negs(s, p, &mut sn); }
        let li = s.listings.iter().find(|l| l.bbl == bbl).unwrap().clone();
        if let Some(o) = final_refused(s, &li).filter(|_| px < li.ask.0) {
            return Err(format!("Your final offer of {} was refused in {}. This seller will only take its asking price of {} from you.", fmt_m(o.price.0), crate::month::econ::month_label(o.m.0), fmt_m(li.ask.0)));
        }
        let (kind, name) = match &existing { Some(t) => (t.sellerKind, t.sellerName.clone()), None => { let mut sn = lots::TownSnap::new(s, p); tapetalk::seller_of(s, p, &mut sn, bbl) } };
        let mut n = talk_on(s, p, &li, &rec);
        let month = s.month.0;
        // negotiation.ts postOffer
        if n.state != NegotiationState::Open { return Err("These talks are over.".into()); }
        if standing(&n, by_buyer()).is_some_and(|o| o.m.0 == month) { return Err(format!("You already made an offer this month. {} will take another next month.", cap(&name))); }
        n.offers.push(NegOffer { m: s.month, by: by_buyer(), price: JsNum(px), r#final: final_offer.then_some(true), terms: None });

        let f = tapetalk::sells_from(&li);
        let street = firm_offers_on(s, bbl);
        let o = street.iter().fold(0.0, |m, b| max(m, b.price));
        let l = N::seller_walk_away(f, if o > 0.0 { Some(o) } else { None });
        let rho = read_of(s, p, &li, &rec);
        if let Some(x) = s.listings.iter_mut().find(|x| x.bbl == bbl) { if x.read.is_none() { x.read = Some(JsNum(rho)); } }
        // (an owner with a plan comes down to its last price)
        let (now, building) = (s.listings.iter().find(|x| x.bbl == bbl).unwrap(), rec.class != crate::state::types::AssetClass::Land && rec.bldgArea.0 > 0.0);
        let (rho, wait) = (tapetalk::comes_down_to(now, building), tapetalk::holds_out_for(now, building, s.month.0));
        let book = N::SellerBook { a0: max(n.A0.0, l), t0: n.t0.0, t_end: n.T.0, f, rho, wait };
        let said_m = standing(&n, by_seller()).cloned();
        // a seller takes the price it asked, unless a firm has offered as much
        if px >= li.ask.0 && px > o {
            tapetalk::strike_deal(s, p, bbl, px, kind, &name, &rec.address)?;
            crate::month::talklog::note_deed_talk(s, bbl, "deal", Some(px), None, None);
            let done = signed(s, with_priv(n, f, l, rho), bbl, px);
            s.negs.get_or_insert_with(JsMap::new).set(&done.id.clone(), done);
            return Ok(msg(format!("Agreed at {}. Now close the purchase.", fmt_m(px))));
        }
        let outbid = top_offer(s, &street).filter(|b| b.1 >= li.ask.0).map_or(String::new(), |(who, at)| format!(" {who} has offered {}.", fmt_m(at)));
        let firms_note = |k: usize| if k > 0 { format!(" {k} firm{} in talks with offers standing.", if k == 1 { "" } else { "s" }) } else { String::new() };
        if let Some(sm) = said_m.as_ref().filter(|x| x.m.0 == month) {
            n = with_priv(n, f, l, rho);
            if px >= sm.price.0 && px >= f && px > o {
                tapetalk::strike_deal(s, p, bbl, px, kind, &name, &rec.address)?;
                crate::month::talklog::note_deed_talk(s, bbl, "deal", Some(px), None, None);
                let done = signed(s, n, bbl, px);
                s.negs.get_or_insert_with(JsMap::new).set(&done.id.clone(), done);
                return Ok(msg(format!("Agreed at {}. Now close the purchase.", fmt_m(px))));
            }
            // (a final offer under it is weighed below: the seller takes it or the talks are over)
            if !final_offer {
                crate::month::talklog::note_deed_talk(s, bbl, "counter", Some(px), Some(sm.price.0), None);
                keep_neg(s, &n, kind, &name, &format!("{} price this month is {}.{}{outbid}", crate::month::takeprivate::poss(&cap(&name)), fmt_m(sm.price.0), firms_note(street.len())));
                return Ok(msg(format!("Their price this month is {}.{outbid}", fmt_m(sm.price.0))));
            }
        }
        let said = said_m.map(|x| x.price.0);
        let counter = min(said.unwrap_or(f64::INFINITY), N::most_asked(li.ask.0, if o < li.ask.0 { min(l, li.ask.0) } else { l }));
        let mut bids = vec![N::StandingBid { id: "player".into(), price: px, counter: Some(counter), p_fail: Some(seller::p_fail(s, "player")), deposit: Some(round(px * T::PSA_DEPOSIT_PCT)), ..Default::default() }];
        bids.extend(street.iter().cloned());
        let (moves, expired) = N::seller_answer(&book, month, &bids);
        n = with_priv(n, f, l, rho);
        let mine = moves.iter().find(|m| m.id == "player").cloned();
        if expired {
            let mut x = n.clone(); x.state = NegotiationState::Expired;
            keep_neg(s, &x, kind, &name, "");
            // TypeScript answers this refusal on the talks it closed (`{ s: next, err }`)
            return Ok(Outcome { keep: true, ..Outcome::err(format!("{} listing has expired. Talks are over.", crate::month::takeprivate::poss(&cap(&name)))) });
        }
        if mine.as_ref().is_some_and(|m| m.kind == "accept") {
            tapetalk::strike_deal(s, p, bbl, px, kind, &name, &rec.address)?;
            crate::month::talklog::note_deed_talk(s, bbl, "deal", Some(px), None, None);
            let done = signed(s, n, bbl, px);
            s.negs.get_or_insert_with(JsMap::new).set(&done.id.clone(), done);
            return Ok(msg(format!("Agreed at {}. Now close the purchase.", fmt_m(px))));
        }
        if final_offer {
            let mut x = n.clone(); x.state = NegotiationState::Walked;
            keep_neg(s, &x, kind, &name, "");
            crate::month::talklog::note_deed_talk(s, bbl, "refused", Some(px), None, None);
            news(s, NewsItemKind::Warn, format!("Final offer refused · {} · {} · {}. Talks over. Still listed.", rec.address, cap(&name), fmt_m(px)));
            return Ok(msg("Final offer refused. Talks over."));
        }
        let Some(mine) = mine else {
            let theirs = standing(&n, by_seller()).map_or(li.ask.0, |o| o.price.0);
            crate::month::talklog::note_deed_talk(s, bbl, "refused", Some(px), None, None);
            keep_neg(s, &n, kind, &name, &format!("{} will not take {} in the last month of its listing. Its last price was {}.", cap(&name), fmt_m(px), fmt_m(theirs)));
            return Ok(msg("Refused. The offer is too low, and the listing is in its last month."));
        };
        let c = mine.price;
        let fin = mine.kind == "counter" && mine.fin;
        n.offers.push(NegOffer { m: s.month, by: by_seller(), price: JsNum(c), r#final: if fin { Some(true) } else { None }, terms: None });
        let left = max(0.0, n.T.0 - month);
        let note = if fin { format!("{} counters at {}, best and final. The listing is in its last month.{outbid}", cap(&name), fmt_m(c)) } else {
            format!("{} counters at {}. You are {} apart; {} month{} left on its listing.{}{outbid}", cap(&name), fmt_m(c), fmt_m(max(0.0, c - px)),
                crate::fmt::number_to_string(left), if left == 1.0 { "" } else { "s" }, firms_note(street.len()))
        };
        keep_neg(s, &n, kind, &name, &note);
        crate::month::talklog::note_deed_talk(s, bbl, "counter", Some(px), Some(c), None);
        news(s, NewsItemKind::Info, format!("{}: you offered {}, {name} countered at {}{}.{outbid}", rec.address, fmt_m(px), fmt_m(c), if fin { ", final" } else { "" }));
        Ok(msg(if fin { format!("Best and final: {}.{outbid}", fmt_m(c)) } else { format!("They countered at {}.{outbid}", fmt_m(c)) }))
    })();
    out.unwrap_or_else(Outcome::err)
}

/// acquire.ts acceptCounter: the seller's standing counter taken. A handshake, not a closing.
fn accept_counter(s: &mut GameState, p: &P, bbl: &str) -> Outcome {
    let Some(t) = s.talks.as_ref().and_then(|t| t.get(bbl)).cloned() else { return Outcome::err("No open negotiation.") };
    if t.agreed == Some(true) { return Outcome::err("Price already agreed. Now close the purchase."); }
    if let Some(why) = crate::month::takeovers::sold_answer(s, bbl) { return Outcome::err(why); }
    let ask = s.listings.iter().find(|l| l.bbl == t.bbl).map_or(f64::INFINITY, |l| l.ask.0);
    if let Some(name) = cold_on_deed(s, p, &t.bbl).filter(|_| t.theirPrice.0 < ask) { return Outcome::err(cold_refuse_msg(&name)); }
    let rec = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, &t.bbl) };
    let Some(rec) = rec else { return Outcome::err("Unknown parcel.") };
    (|| -> Result<Outcome, String> {
        // TS answers on a clone, which carries no noted reserves (GameState.monthReserve: keyed by the firms' objects, which the clone replaces)
        s.monthReserve = None;
        { let mut sn = lots::TownSnap::new(s, p); talks::ensure_negs(s, p, &mut sn); }
        let n = tapetalk::neg(s, &tapetalk::player_neg_id(bbl)).cloned();
        let theirs = n.as_ref().and_then(|n| standing(n, by_seller())).map_or(t.theirPrice.0, |o| o.price.0);
        if let Some(why) = crate::month::winddown::not_back_to_you(s, bbl, theirs) { return Err(why); }
        tapetalk::strike_deal(s, p, &t.bbl, theirs, t.sellerKind, &t.sellerName, &rec.address)?;
        crate::month::talklog::note_deed_talk(s, bbl, "took", None, Some(theirs), None);
        if let Some(mut n) = n {
            if standing(&n, by_buyer()).is_none_or(|o| o.m.0 != s.month.0) { n.offers.push(NegOffer { m: s.month, by: by_buyer(), price: JsNum(theirs), r#final: None, terms: None }); }
            let done = signed(s, n, bbl, theirs);
            s.negs.get_or_insert_with(JsMap::new).set(&done.id.clone(), done);
        }
        Ok(msg(format!("Agreed at {}. Now close the purchase.", fmt_m(theirs))))
    })().unwrap_or_else(Outcome::err)
}

/// acquire.ts closeDeal (closeAgreed): the agreed price funded and the deed taken; the deposit, posted at the
/// handshake, is part of the price (credited before the funding test, and off the acquisitions line after).
fn close_deal(s: &mut GameState, p: &P, bbl: &str, product: &str, lev: f64) -> Outcome {
    let Some(t) = s.talks.as_ref().and_then(|t| t.get(bbl)).cloned() else { return Outcome::err("Nothing is under contract.") };
    let Some(px) = t.agreedPrice.filter(|_| t.agreed == Some(true)).map(|v| v.0) else { return Outcome::err("Nothing is under contract.") };
    let Some(rec) = ({ let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, &t.bbl) }) else { return Outcome::err("Unknown parcel.") };
    // TS answers on a clone, which carries no noted reserves
    s.monthReserve = None;
    let b = t.bbl.clone();
    let dep = t.deposit.map_or(0.0, |v| v.0);
    // Move earnest money from escrow to cash before underwriting. portfolio_mark
    // counts both, so leaving it on the talk also inflates the guarantor cap.
    let before = (s.cash, s.fund.clone());
    if dep > 0.0 {
        crate::month::fund::return_deposit(s, &t);
        if let Some(talk) = s.talks.as_mut().and_then(|ts| ts.get_mut(bbl)) { talk.deposit = None; talk.fundDeposit = None; }
    }
    if let Err(e) = super::purchase::execute_purchase(s, p, &b, px, product, t.offMarket == Some(true), lev, &super::purchase::Opts::default()) {
        if dep > 0.0 {
            (s.cash, s.fund) = before;
            if let Some(talk) = s.talks.as_mut().and_then(|ts| ts.get_mut(bbl)) { talk.deposit = t.deposit; talk.fundDeposit = t.fundDeposit; }
        }
        return Outcome { err: Some(e), keep: true, ..Outcome::default() };
    }
    if dep > 0.0 { crate::month::fund::log_books(s, "bought", -dep); }
    if s.talks.as_ref().and_then(|x| x.get(&b)).is_some_and(|x| x.agreed == Some(true)) { talks::note_psa(s, "player", false); }
    s.listings.retain(|l| l.bbl != b);
    if let Some(tk) = s.talks.as_mut() { tk.remove(&b); if tk.is_empty() { s.talks = None; } }
    let text = format!("{} has bought {} from {} at {}.", crate::month::buy::describe_firm(s, false), rec.address, t.sellerName, fmt_m(px));
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Deal, text, bbl: None, why: None, lease: None });
    msg(format!("Bought at {}.", fmt_m(px)))
}

/// acquire.ts walkAway: leave the table (a signed contract's deposit is the seller's).
fn walk_away(s: &mut GameState, p: &P, bbl: &str) -> Option<Outcome> {
    let Some(t) = s.talks.as_ref().and_then(|t| t.get(bbl)).cloned() else { return super::offmarket::leave_owner(s, p, bbl) };
    // TS answers on a clone, which carries no noted reserves (GameState.monthReserve: keyed by the firms' objects, which the clone replaces)
    s.monthReserve = None;
    s.talks.as_mut().unwrap().remove(&t.bbl);
    if t.agreed == Some(true) {
        talks::forfeit_deposit(s, &t);
        if t.offMarket == Some(true) { s.approaches.remove(bbl); }   // (the papers it was signed on)
    }
    let id = tapetalk::player_neg_id(&t.bbl);
    if tapetalk::neg(s, &id).is_some() {
        if t.agreed == Some(true) || t.offMarket == Some(true) { s.negs.as_mut().unwrap().remove(&id); }
        else if let Some(n) = tapetalk::neg_mut(s, &id) { n.state = NegotiationState::Walked; }
    }
    let month = s.month.0;
    if let Some(li) = s.listings.iter_mut().find(|l| l.bbl == t.bbl) { if li.expiresM.0 <= month { li.expiresM = JsNum(month + 4.0); } }
    if s.talks.as_ref().is_some_and(|x| x.is_empty()) { s.talks = None; }
    let addr = p.get(&t.bbl).map_or_else(|| t.bbl.clone(), |r| r.address.clone());
    let dep = t.deposit.map_or(0.0, |v| v.0);
    if t.agreed == Some(true) {
        news(s, NewsItemKind::Warn, format!("Purchase canceled · {addr}. {} keeps the {} deposit.", cap(&t.sellerName), fmt_m(dep)));
        Some(msg(format!("Purchase canceled. {} lost the {} deposit.", if t.fundDeposit.is_none() { "You" } else if t.fundDeposit == t.deposit { "The fund" } else { "You and the fund" }, fmt_m(dep))))
    } else {
        news(s, NewsItemKind::Info, format!("Negotiation dropped · {addr} · {}.", cap(&t.sellerName)));
        Some(msg("Walked away."))
    }
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    let bbl = text(a, 0);
    Some(match name {
        "negotiate" => lots::with_parcels(|p| negotiate(s, p, &bbl, num(a, 1), arg(a, 2).as_bool().unwrap_or(false))),
        "closeDeal" => lots::with_parcels(|p| close_deal(s, p, &bbl, &text(a, 1), num(a, 2))),
        "acceptCounter" => lots::with_parcels(|p| accept_counter(s, p, &bbl)),
        // walkAway answers `{ s }` alone where there is no talk
        "walkAway" => lots::with_parcels(|p| walk_away(s, p, &bbl)).unwrap_or(Outcome { keep: true, ..Outcome::default() }),
        _ => return None,
    })
}

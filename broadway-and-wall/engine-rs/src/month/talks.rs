//! acquire.ts tickTalks: the player's negotiations a month on. A contract that reaches its closing date unfunded
//! forfeits the deposit and the building relists; a talk on a listing ends with the listing, or when the buyer
//! is someone else; the screens' Talks are written from the negotiation; finished talks are let go.

use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{max, min, round};
use crate::state::types::{GameState, GameStatePsaTapeItem, GameStatePsaTapeItemBy, GameStateBuyerRecordEntry, Listing, NegOffer, NegOfferBy,
    Negotiation, NegotiationClock, NegotiationPriv, NegotiationState, NegotiationVia, NewsItem, NewsItemKind, ParcelRecord, SellerKind, Talks};
use crate::state::{JsMap, JsNum};
use serde_json::json;
use super::{fund, lots, negotiation, owners, tables as T};

/// acquire.ts CLOSE_WINDOW_M: the months a contract runs to its closing.
const CLOSE_WINDOW_M: f64 = 3.0;

/// acquire.ts Cap.
pub(crate) fn cap(t: &str) -> String {
    let mut u = t.encode_utf16();
    match u.next() {
        None => String::new(),
        Some(c0) => { let first = String::from_utf16_lossy(&[c0]).to_uppercase(); first + &String::from_utf16_lossy(&u.collect::<Vec<_>>()) }
    }
}

/// acquire.ts fmtM: the unit follows the money.
pub(crate) fn fmt_m(n: f64) -> String {
    let a = n.abs();
    if a >= 1e9 { return format!("${}B", to_fixed(n / 1e9, 2)); }
    if a >= 1e6 { return super::demand::money(n); }
    if a >= 1e3 { return format!("${}K", number_to_string(round(n / 1e3))); }
    format!("${}", number_to_string(round(n)))
}

fn player_neg(bbl: &str) -> String { negotiation::neg_id(bbl, "player") }

fn addr(p: &JsMap<ParcelRecord>, bbl: &str) -> String { p.get(bbl).map(|r| r.address.clone()).unwrap_or_else(|| bbl.to_string()) }

fn warn(s: &mut GameState, kind: &str, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js(kind).unwrap(), text, bbl: None, why: None, lease: None });
}

/// acquire.ts notePsa: a closed or failed contract on the street's tape and on its buyer's record.
pub fn note_psa(s: &mut GameState, who: &str, failed: bool) {
    let by = if who == "player" { GameStatePsaTapeItemBy::from_js("player") } else { GameStatePsaTapeItemBy::from_js("firm") }.unwrap();
    let month = s.month.0;
    let tape = s.psaTape.get_or_insert_with(Vec::new);
    tape.push(GameStatePsaTapeItem { m: JsNum(month), by, who: Some(who.to_string()), failed });
    while tape.first().is_some_and(|t| t.m.0 <= month - T::PSA_TAPE_M) { tape.remove(0); }
    let br = s.buyerRecord.get_or_insert_with(JsMap::new);
    if br.get(who).is_none() { br.set(who, GameStateBuyerRecordEntry { signed: JsNum(0.0), failed: JsNum(0.0), cN: None, cSum: None, cSq: None }); }
    let rec = br.get_mut(who).unwrap();
    rec.signed = JsNum(rec.signed.0 + 1.0);
    if failed { rec.failed = JsNum(rec.failed.0 + 1.0); }
}

/// acquire.ts payHolder.
fn pay_holder(s: &mut GameState, id: &str, amt: f64) {
    let cash = s.holderCash.get_or_insert_with(JsMap::new);
    let v = round(cash.get(id).map_or(0.0, |v| v.0) + amt);
    cash.set(id, JsNum(v));
}

/// acquire.ts forfeitDeposit: the deposit is the seller's liquidated damages (a dead-deal cost on the player's books).
pub(crate) fn forfeit_deposit(s: &mut GameState, t: &Talks) {
    super::buy::drop_pick(s, &t.bbl);
    let dep = t.deposit.map_or(0.0, |v| v.0);
    if !(dep > 0.0) { return; }
    fund::log_books(s, "bought", -dep);
    // (the fund's part is the fund's loss, not yours)
    let part = t.fundDeposit.map_or(0.0, |v| v.0);
    if part > 0.0 { fund::log_books_fund(s, "ga", part); }
    if dep > part { fund::log_lost_deposit(s, dep - part); }
    note_psa(s, "player", true);
    let holder = |s: &GameState| s.streetDeedHolder.as_ref().and_then(|h| h.get(&t.bbl)).cloned();
    if t.offMarket == Some(true) {
        if let Some(h) = holder(s) { pay_holder(s, &h, dep); }
        return;
    }
    if let Some(r) = s.rivals.iter_mut().find(|r| r.bbls.iter().any(|b| b == &t.bbl)) { r.cash = JsNum(r.cash.0 + dep); return; }
    if let Some(h) = holder(s) { pay_holder(s, &h, dep); }
}

/// acquire.ts standing (negotiation.ts): the side's last offer.
fn standing(n: &Negotiation, by: NegOfferBy) -> Option<&NegOffer> { n.offers.iter().rev().find(|o| o.by == by) }

/// acquire.ts mirrorTalk: the Talks the screens read, written from the negotiation.
pub fn mirror_talk(s: &mut GameState, n: &Negotiation, kind: SellerKind, name: &str, note: Option<&str>) {
    let mine = standing(n, NegOfferBy::from_js("buyer").unwrap()).map(|o| o.price.0);
    let theirs = standing(n, NegOfferBy::from_js("seller").unwrap());
    let round_n = n.offers.iter().filter(|o| o.by == NegOfferBy::from_js("buyer").unwrap()).count() as f64;
    let prev_note = s.talks.as_ref().and_then(|t| t.get(&n.bbl)).map(|t| t.note.clone());
    let t = Talks {
        bbl: n.bbl.clone(), sellerKind: kind, sellerName: name.to_string(),
        yourPrice: JsNum(mine.unwrap_or(0.0)), theirPrice: JsNum(theirs.map_or(n.A0.0, |o| o.price.0)),
        round: JsNum(round_n), maxRounds: JsNum(round_n + max(0.0, n.T.0 - s.month.0)), openedM: n.openedM,
        r#final: if theirs.is_some_and(|o| o.r#final == Some(true)) { Some(true) } else { None }, stalls: None,
        note: note.map(|x| x.to_string()).or(prev_note).unwrap_or_default(),
        agreed: None, agreedPrice: None, closeByM: None, deposit: None, fundDeposit: None, offMarket: None, loans: None, asks: None, incomeThen: None,
    };
    s.talks.get_or_insert_with(JsMap::new).set(&n.bbl.clone(), t);
}

/// acquire.ts sellerParty: who is selling a listed deed, as a party.
pub(crate) fn seller_party(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, li: &Listing) -> serde_json::Value {
    if let Some(id) = &li.sellerId { return json!({ "k": "firm", "id": id }); }
    if let Some(id) = &li.receiverFor { return json!({ "k": "lender", "id": id }); }
    let id = li.holder.clone().or_else(|| owners::holder_of(s, p, snap, &li.bbl).map(|h| h.id)).unwrap_or_else(|| "owner".into());
    json!({ "k": "holder", "id": id })
}

/// acquire.ts ensureNegs: a talk from a save made before the protocol becomes a negotiation with the offers it records.
pub(crate) fn ensure_negs(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap) {
    let talks: Vec<Talks> = s.talks.as_ref().map_or_else(Vec::new, |t| t.0.iter().map(|(_, v)| v.clone()).collect());
    let month = s.month.0;
    for t in talks {
        if t.agreed == Some(true) || t.offMarket == Some(true) { continue; }
        let id = player_neg(&t.bbl);
        if s.negs.as_ref().is_some_and(|n| n.get(&id).is_some()) { continue; }
        let Some(li) = s.listings.iter().find(|l| l.bbl == t.bbl).cloned() else { continue };
        let Some(rec) = lots::resolve_rec(p, s, snap, &t.bbl) else { continue };
        // acquire.ts readOf: the seller's own read, stamped at its first review, else today's
        let rho = match li.read { Some(r) => r.0, None => {
            let mk = super::land::market_of(&s.econ);
            let lp = super::value::LandPx::new(&s.econ, mk.as_ref());
            let x = super::sellerread::seller_read_of(s, &lp, p, &rec, &li.bbl, li.ask.0, li.holder.as_deref());
            round(if x != 0.0 && !x.is_nan() { x } else { li.ask.0 })
        } };
        let opened = min(t.openedM.0, month);
        let at = max(opened, month - 1.0);
        let mut offers = Vec::new();
        if t.yourPrice.0 > 0.0 { offers.push(NegOffer { m: JsNum(at), by: NegOfferBy::from_js("buyer").unwrap(), price: t.yourPrice, r#final: None, terms: None }); }
        offers.push(NegOffer { m: JsNum(at), by: NegOfferBy::from_js("seller").unwrap(), price: t.theirPrice, r#final: if t.r#final == Some(true) { Some(true) } else { None }, terms: None });
        let n = Negotiation {
            id: id.clone(), bbl: li.bbl.clone(), via: NegotiationVia::Listing, buyer: json!({ "k": "player" }), seller: seller_party(s, p, snap, &li),
            openedM: JsNum(opened), t0: JsNum(opened), T: JsNum(max(month, li.expiresM.0 - 1.0)),
            clock: match li.clock { Some(c) => NegotiationClock::from_js(c.as_str()).unwrap(), None => NegotiationClock::Listing },
            A0: JsNum(max(li.ask.0, t.theirPrice.0)), offers, state: NegotiationState::Open, why: None, psa: None,
            r#priv: Some(NegotiationPriv { F: JsNum(0.0), L: JsNum(0.0), G: JsNum(0.0), W: None, Tb: None, rho: Some(JsNum(rho)), b0: None }), exit: None, calledM: None,
        };
        s.negs.get_or_insert_with(JsMap::new).set(&id, n);
    }
}

fn drop_talk(s: &mut GameState, bbl: &str) { if let Some(t) = s.talks.as_mut() { t.remove(bbl); } }

/// acquire.ts tickOne: one month of a live negotiation.
fn tick_one(s: &mut GameState, p: &JsMap<ParcelRecord>, t: &Talks) {
    let month = s.month.0;
    if t.agreed == Some(true) {
        if month >= t.closeByM.map_or(t.openedM.0 + CLOSE_WINDOW_M, |v| v.0) {
            drop_talk(s, &t.bbl);
            forfeit_deposit(s, t);
            if let Some(li) = s.listings.iter_mut().find(|l| l.bbl == t.bbl) { if li.expiresM.0 <= month { li.expiresM = JsNum(month + 4.0); } }
            let text = format!("Contract expired before you closed · {}. {} keeps the {} deposit and relists.", addr(p, &t.bbl), cap(&t.sellerName), fmt_m(t.deposit.map_or(0.0, |v| v.0)));
            warn(s, "warn", text);
        }
        return;
    }
    let id = player_neg(&t.bbl);
    let has_n = s.negs.as_ref().is_some_and(|n| n.get(&id).is_some());
    let Some(exp) = s.listings.iter().find(|l| l.bbl == t.bbl).map(|l| l.expiresM.0) else {
        drop_talk(s, &t.bbl);
        if has_n { s.negs.as_mut().unwrap().get_mut(&id).unwrap().state = NegotiationState::SoldElsewhere; }
        warn(s, "warn", format!("{} sold to another buyer during your negotiation.", addr(p, &t.bbl)));
        return;
    };
    if !has_n { return; }
    let n = s.negs.as_mut().unwrap().get_mut(&id).unwrap();
    n.T = JsNum(max(n.T.0, exp - 1.0));
    if month > n.T.0 {
        n.state = NegotiationState::Expired;
        drop_talk(s, &t.bbl);
        warn(s, "info", format!("Negotiation over · {} · {} listing expired with no deal.", addr(p, &t.bbl), super::takeprivate::poss(&cap(&t.sellerName))));
        return;
    }
    let n = n.clone();
    mirror_talk(s, &n, t.sellerKind, &t.sellerName, None);
}

/// acquire.ts pruneNegs: the player's finished talks are let go; one it walked from is kept while its listing lives.
fn prune_negs(s: &mut GameState) {
    let Some(negs) = s.negs.as_ref() else { return };
    let mut gone = Vec::new();
    for (id, n) in negs.0.iter() {
        if n.buyer.get("k").and_then(|k| k.as_str()) != Some("player") || n.via != NegotiationVia::Listing { continue; }
        if s.talks.as_ref().is_some_and(|t| t.get(&n.bbl).is_some()) { continue; }
        // (a listing in its last month may be signed for longer when the tape is read again, later in this same month
        // (listings.rs reprice_tape): the final offer its seller refused stands for as long as the listing does)
        let li = s.listings.iter().find(|l| l.bbl == n.bbl);
        if n.state == NegotiationState::Walked && li.is_some_and(|l| l.listedM.0 <= n.openedM.0) { continue; }
        gone.push(id.clone());
    }
    let negs = s.negs.as_mut().unwrap();
    for id in &gone { negs.remove(id); }
    if negs.is_empty() { s.negs = None; }
}

/// acquire.ts migrateNegs (its talks): JSON writes an owner's open-ended clock (T = Infinity) as null, read here as
/// NaN; the TypeScript state holds Infinity (save.ts restores it on load), so it is restored before the month reads it.
pub(super) fn migrate_negs(s: &mut GameState) {
    for (_, n) in s.negs.iter_mut().flat_map(|m| &mut m.0) { if n.T.0.is_nan() && n.clock == NegotiationClock::Owner { n.T = JsNum(f64::INFINITY); } }
}

/// acquire.ts tickTalks.
pub fn tick_talks(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    migrate_negs(s);
    let mut snap = lots::TownSnap::new(s, p);
    ensure_negs(s, p, &mut snap);
    let talks: Vec<Talks> = s.talks.as_ref().map_or_else(Vec::new, |t| t.0.iter().map(|(_, v)| v.clone()).collect());
    for t in &talks { tick_one(s, p, t); }
    if s.talks.as_ref().is_some_and(|t| t.is_empty()) { s.talks = None; }
    // (another borrower may have had the money a lender was given for you)
    if s.talks.is_some() { super::buy::call_parents(s, p); }
    prune_negs(s);
}

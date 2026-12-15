//! What the interface reads of buying (acquire.ts): an owner's number's last good month (`approachLastM`,
//! `approachLive`), a listing's last month (`lastMonthOf`), who is selling (`sellerOf`, and the words for a kind of
//! seller, `sellerText`), and the seller's line as your talk reads it (`settleRead`). Read only.
use serde_json::{json, Value};
use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::JsMap;
use crate::month::tables as T;
use crate::month::{lots, negotiation as N, owners, tapetalk};
use super::{arg, text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Outcome::default() } }
fn num_of(v: &Value, k: &str) -> Option<f64> { v.get(k).and_then(Value::as_f64) }

/// acquire.ts approachLastM: the last month an owner's number (or its open request for a bid) is good.
fn approach_last_m(a: &Value) -> f64 { num_of(a, "askM").or_else(|| num_of(a, "q")).unwrap_or(f64::NAN) + T::CLOSE_WINDOW_M - 1.0 }

/// acquire.ts SELLER_TEXT: the words for a kind of seller.
fn seller_text(k: &str) -> Value {
    let (label, blurb, holds) = match k {
        "estate" => ("an estate", "Executors, three heirs and a deadline. They want it done more than they want the last dollar.",
            "It sits in an estate — executors, heirs, and a clock nobody in the family controls. That is the easiest door in this town to get open."),
        "institution" => ("an institutional owner", "A fund rebalancing out of the sector. They have a committee, a number, and no reason to like you.",
            "An institution holds it inside a fund. There is a committee, a mandate and a hold period, and none of the three has heard of you."),
        "partnership" => ("a partnership in dispute", "Two partners who no longer speak. Everything takes twice as long and nobody can say yes quickly.",
            "It belongs to a partnership that no longer speaks. Nothing here gets agreed once — it has to be agreed twice, by people who will not be in the same room."),
        "developer" => ("a developer taking profits", "They built it, they leased it, and they are recycling the equity into the next one.",
            "Whoever built it still owns it. They sell when the profit is banked and the next site is under contract, which makes the timing theirs and not yours."),
        "local" => ("a local family owner", "They have owned it since before you were born and they are in no hurry, but they are reasonable.",
            "The same family has had it for decades. They will take your call and they will not be hurried — nobody here has to sell anything."),
        "lender" => ("a lender's receiver", "A special servicer clearing a book. They will take a haircut to be rid of it and they will not warrant a thing.",
            "A servicer is holding the file for a lender who wants it off the book. It will be sold, and it will be sold to whoever makes it easy."),
        _ => return Value::Null,
    };
    json!({ "label": label, "blurb": blurb, "holds": holds })
}

/// acquire.ts sellerOf: who owns a building (kind, name, and the register's id where a named holder does).
fn seller_of(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Value {
    let mut snap = lots::TownSnap::new(s, p);
    let (kind, name) = tapetalk::seller_of(s, p, &mut snap, bbl);
    // the holder's id: where no firm owns it and it is not a receiver's distress listing, a named holder's
    let firm = s.rivals.iter().any(|r| r.bbls.iter().any(|b| b == bbl));
    let receiver = s.listings.iter().find(|l| l.bbl == bbl).is_some_and(|li| li.distress == Some(true)
        && (li.reason.map(|x| x.as_str()) == Some("receiver") || li.receiverFor.as_deref().is_some_and(|x| !x.is_empty()) || li.loanBasis.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan())));
    let holder = if firm || receiver { None } else { owners::holder_of(s, p, &mut snap, bbl).map(|h| h.id) };
    let mut o = json!({ "kind": kind.as_str(), "name": name });
    if let Some(id) = holder { o["holderId"] = json!(id); }
    o
}

/// acquire.ts settleRead: the seller's line as your talk reads it (the price it reaches by its last month), or null off the tape.
fn settle_read(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Value {
    let Some(li) = s.listings.iter().find(|l| l.bbl == bbl) else { return Value::Null };
    let n = tapetalk::neg(s, &tapetalk::player_neg_id(bbl));
    let live = n.filter(|n| n.via == NegotiationVia::Listing && n.openedM.0 >= li.listedM.0 && (n.state == NegotiationState::Open || n.state == NegotiationState::Walked));
    let a0 = live.map_or(li.ask.0, |n| n.A0.0);
    let t0 = live.map_or(s.month.0, |n| n.t0.0);
    let t_end = match live { Some(n) => max(n.T.0, li.expiresM.0 - 1.0), None => tapetalk::last_month_of(s, li) };
    let (c, z) = crate::month::firmdeals::concession_read(s, &crate::month::comps::seller_key_of(s, p, bbl));
    let prior = match c { Some(c) => a0 * crate::fmath::exp(-c), None => a0 };
    let word = live.and_then(|n| n.offers.iter().rev().find(|o| o.by == tapetalk::by_seller()));
    let line = N::read_line(a0, t0, t_end, word.map(|w| w.price.0), word.map_or(s.month.0, |w| w.m.0), prior);
    let mut o = json!({ "G": round(line.g), "A0": a0, "T": t_end, "Z": z, "fromWord": word.is_some() });
    if let Some(c) = c { o["c"] = json!(c); }
    o
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        "approachLastM" => ans(json!(approach_last_m(arg(a, 0)))),
        // approachLive(a, month): no record, or a refused one, is not live
        "approachLive" => {
            let ap = arg(a, 0);
            let live = ap.is_object() && ap.get("refused").and_then(Value::as_bool) != Some(true) && super::num(a, 1) <= approach_last_m(ap);
            ans(json!(live))
        }
        // lastMonthOf(s, li): a listing lives while its expiry is ahead of the month
        "lastMonthOf" => ans(json!(max(s.month.0, num_of(arg(a, 0), "expiresM").unwrap_or(f64::NAN) - 1.0))),
        "sellerOf" => ans(lots::with_parcels(|p| seller_of(s, p, &text(a, 0)))),
        "sellerText" => ans(seller_text(&text(a, 0))),
        "settleRead" => ans(lots::with_parcels(|p| settle_read(s, p, &text(a, 0)))),
        _ => return None,
    })
}

//! What the interface reads of buying (acquire.ts): the seller's line as your talk reads it (`settleRead`). Read only.
//! (acquire.ts's other reads — approachLastM, approachLive, lastMonthOf, sellerOf, sellerText — are queries.rs's.)
use serde_json::{json, Value};
use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::JsMap;
use crate::month::{lots, negotiation as N, tapetalk};
use super::{text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Outcome::default() } }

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
        "settleRead" => ans(lots::with_parcels(|p| settle_read(s, p, &text(a, 0)))),
        _ => return None,
    })
}

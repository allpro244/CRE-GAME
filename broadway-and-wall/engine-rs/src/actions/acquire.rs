//! What the interface reads of buying (acquire.ts): the seller's line as your talk reads it (`settleRead`). Read only.
//! (acquire.ts's other reads — approachLastM, approachLive, lastMonthOf, sellerOf, sellerText — are queries.rs's.)
use serde_json::{json, Value};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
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
    let said: Vec<_> = live.map_or(Vec::new(), |n| n.offers.iter().filter(|o| o.by == tapetalk::by_seller()).collect());
    let word = said.last();
    // ONE COUNTER IS A PRICE, NOT A PACE: how fast a seller comes down shows only once it has moved from one month to the
    // next, or at its last month, when the counter is its price. Solving one counter for the target told a buyer the least
    // the seller takes, to the dollar, for the cost of one low offer. Until then the read is what sellers here have come
    // off their asks (the record's own spread, one standard deviation each way), and no more than the seller has asked.
    let earlier = word.and_then(|w| said.iter().rev().find(|o| o.m.0 < w.m.0));
    let paced = word.is_some_and(|w| w.m.0 + 1.0 >= t_end) || earlier.is_some();
    let cap = word.map_or(a0, |w| w.price.0);
    let (g, lo, hi) = if let (Some(w), Some(_)) = (word, earlier.filter(|o| word.is_some_and(|w| w.price.0 >= o.price.0))) {
        // (a month on and no lower: it has come down as far as it will)
        (w.price.0, w.price.0, w.price.0)
    } else if paced {
        let g = N::read_line(a0, t0, t_end, word.map(|w| w.price.0), word.map_or(s.month.0, |w| w.m.0), prior).g;
        (g, g, g)
    } else {
        let at = |c: f64| min(cap, a0 * crate::fmath::exp(-max(0.0, c)));
        match (c, concession_sd(s)) { (Some(c), Some(sd)) => (min(cap, prior), at(c + sd), at(c - sd)), _ => (min(cap, prior), min(cap, prior), min(cap, prior)) }
    };
    // a seller already under what sellers here usually come off has shown neither its pace nor its price
    let known = paced || lo < hi;
    let mut o = json!({ "known": known, "G": round(g), "lo": round(lo), "hi": round(hi), "A0": a0, "T": t_end, "Z": z, "fromWord": word.is_some(), "paced": paced });
    if let Some(c) = c { o["c"] = json!(c); }
    o
}
/// How far apart the concessions on record are, every seller's sales together: their standard deviation (of the log of ask
/// over price). None with fewer than two on record.
fn concession_sd(s: &GameState) -> Option<f64> {
    let (n, sum, sq) = s.buyerRecord.as_ref()?.0.iter().fold((0.0, 0.0, 0.0), |a, (_, r)| {
        let v = |x: Option<JsNum>| x.map_or(0.0, |v| v.0);
        (a.0 + v(r.cN), a.1 + v(r.cSum), a.2 + v(r.cSq))
    });
    (n >= 2.0).then(|| max(0.0, (sq - sum * sum / n) / (n - 1.0)).sqrt())
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        "settleRead" => ans(lots::with_parcels(|p| settle_read(s, p, &text(a, 0)))),
        _ => return None,
    })
}

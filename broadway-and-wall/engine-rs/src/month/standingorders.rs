//! THE STANDING ORDERS: the chores a firm does by itself once the player has said so, within the limits the player set
//! (renewals: autolease.rs renew_desk; parts: devmonth.rs tick_auto_replace; bids: sell.rs and portfolio.rs broker_counters; the line's sweep: loc.rs, sale.rs), and what
//! each has done. With none on, nothing here runs and no save has these fields.
use crate::jsnum::max;
use crate::state::types::*;
use crate::state::JsNum;

/// Sign a renewal by itself: the least share of market it may be at, the size it must be under, and whether one under that
/// share is countered.
pub(super) fn renewals(s: &GameState) -> Option<(f64, f64, bool)> {
    let o = s.standing.as_ref()?;
    o.renewAt.map(|at| (at.0, o.renewMaxSf.map_or(f64::INFINITY, |v| v.0), o.renewCounter == Some(true)))
}
/// Whether the firm's order replaces a part that costs this much.
pub(super) fn replaces(s: &GameState, cost: f64) -> bool {
    s.standing.as_ref().is_some_and(|o| o.parts == Some(true) && o.partsMax.is_none_or(|m| cost <= m.0))
}
/// Whether your broker counters the bids on your listings.
pub(crate) fn counters_bids(s: &GameState) -> bool { s.standing.as_ref().is_some_and(|o| o.counterWithin.is_some()) }
/// A bid your broker still has: further under your asking price than the order shows you (src/ui/bidsSeen.ts brokerHas, the same rule).
pub(crate) fn broker_has(s: &GameState, sale: &HoldingSale, price: f64) -> bool { sale.unsolicited != Some(true) && too_far(s, sale.ask.0, price) }
/// The same for a bid on your package. One your broker would have signed, and left for you, is yours to see whatever it is.
pub(crate) fn broker_has_package(s: &GameState, ps: &PortfolioSale, b: &PortfolioSaleBidsItem) -> bool {
    ps.unsolicited != Some(true) && b.signedM.is_none() && b.held != Some(true) && too_far(s, ps.ask.0, b.price.0)
}
fn too_far(s: &GameState, ask: f64, price: f64) -> bool {
    s.standing.as_ref().and_then(|o| o.counterWithin).is_some_and(|w| price < crate::jsnum::round(ask * (1.0 - w.0)))
}
/// The cash the sweep leaves: next month's debt service, or what the player keeps where that is more.
pub(super) fn cash_kept(s: &GameState, service: f64) -> f64 { max(service, s.standing.as_ref().and_then(|o| o.keep).map_or(0.0, |v| v.0)) }

pub(crate) fn did(s: &mut GameState, k: &str, bbl: Option<&str>, name: Option<&str>, v: f64) {
    let (m, kept) = (s.month, super::nwwhy::books_from(s));
    let log = s.standingLog.get_or_insert_with(Vec::new);
    // a month's sweeps are one line
    if k == "sweep" { if let Some(x) = log.iter_mut().find(|x| x.k == k && x.m.0 == m.0) { x.v = JsNum(x.v.0 + v); return; } }
    log.push(StandingDid { m, k: k.into(), bbl: bbl.map(str::to_string), name: name.map(str::to_string), v: JsNum(v) });
    log.retain(|x| x.m.0 >= kept);
}
/// A sweep, where the player's order is what sized it.
pub(super) fn swept(s: &mut GameState, paid: f64) { if paid > 0.0 && s.standing.as_ref().is_some_and(|o| o.keep.is_some()) { did(s, "sweep", None, None, paid); } }

/// The orders as the player sets them: every field as given, one that is missing or not a number is off.
pub fn set(s: &mut GameState, v: &serde_json::Value) {
    let n = |k: &str| v.get(k).and_then(serde_json::Value::as_f64).filter(|x| x.is_finite() && *x >= 0.0).map(JsNum);
    let renew = n("renewAt").filter(|x| x.0 > 0.0);
    let counter = renew.and_then(|_| v.get("renewCounter").and_then(serde_json::Value::as_bool)).filter(|x| *x);
    let parts = v.get("parts").and_then(serde_json::Value::as_bool).filter(|x| *x);
    let o = StandingOrders { renewAt: renew, renewMaxSf: renew.and_then(|_| n("renewMaxSf")), renewCounter: counter, parts, partsMax: parts.and_then(|_| n("partsMax")),
        counterWithin: n("counterWithin").filter(|x| x.0 < 1.0), keep: n("keep").filter(|x| x.0 > 0.0) };
    s.standing = if o.renewAt.is_none() && o.parts.is_none() && o.counterWithin.is_none() && o.keep.is_none() { None } else { Some(o) };
}

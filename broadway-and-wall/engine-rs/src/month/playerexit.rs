//! Small pieces of the player's exits that the month's close reads (insolvency, a forced sale):
//! vehicles.ts `routeProceeds` (who gets what of the owners' side of a closing: the fund, a JV
//! partner, a co-owning fund, a syndicate) and sponsor.ts `markSponsor` (a black mark on the record,
//! said out loud when it costs institutional standing). With refi.rs `release_cost`, facility.rs
//! `stack_payoff`, playerworkout.rs `coupon_fundable` and rivaldebt.rs `charge_lender_loss`.
use crate::jsnum::round;
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::tables as T;
use super::pricing::sponsor_standing;

/// vehicles.ts vehicleOf, as far as routeProceeds reads it
enum Vehicle { Fund, Co(f64), Syn, Jv(f64) }
fn vehicle_of(s: &GameState, h: Option<&Holding>) -> Option<Vehicle> {
    let h = h?;
    let live = s.fund.as_ref().and_then(|f| f.val()).is_some_and(|f| f.settled != Some(true));
    if h.fundOwned == Some(true) && live { return Some(Vehicle::Fund); }
    if let Some(fs) = h.fundShare { if fs.0 > 0.0 && fs.0 < 1.0 && live { return Some(Vehicle::Co(fs.0)); } }
    if s.syndications.as_ref().is_some_and(|m| m.get(&h.bbl).is_some()) { return Some(Vehicle::Syn); }
    h.jv.as_ref().map(|j| Vehicle::Jv(j.share.0))
}
/// vehicles.ts routeProceeds: (toSponsor, toVehicle, toPartner)
pub fn route_proceeds(s: &GameState, h: Option<&Holding>, to_owners: f64) -> (f64, f64, f64) {
    match vehicle_of(s, h) {
        None | Some(Vehicle::Syn) => (to_owners, 0.0, 0.0),
        Some(Vehicle::Fund) => (0.0, to_owners, 0.0),
        Some(Vehicle::Co(share)) => { let v = round(to_owners * share); (to_owners - v, v, 0.0) }
        Some(Vehicle::Jv(share)) => { let p = round(to_owners * share); (to_owners - p, 0.0, p) }
    }
}
/// A building taken from you is on its sale's record with who took it and what that did to your cash: the screens say it
/// the month it happens. `cash0`: your cash before.
pub(super) fn note_taken(s: &mut GameState, bbl: &str, by: &str, cash0: f64) {
    let d = s.cash.0 - cash0;
    if let Some(e) = s.exits.iter_mut().rev().find(|e| e.bbl == bbl) { e.takenBy = Some(by.into()); e.takenCash = Some(JsNum(d)); }
}
/// What the lenders lost on the mark just made, kept on it: whoever lost money on you remembers which of you it was.
pub fn lenders_lost(s: &mut GameState, losses: &[(&str, f64)]) {
    let Some(e) = s.sponsor.events.last_mut() else { return };
    for (lender, loss) in losses {
        if !(*loss >= 1.0) { continue; }
        let m = e.lost.get_or_insert_with(JsMap::new);
        let was = m.get(lender).map_or(0.0, |v| v.0);
        m.set(lender, JsNum(was + round(*loss)));
    }
}
/// The last mark on your record that cost this lender money: (where, what it lost, the month it is off your record).
pub fn lost_on_you(s: &GameState, lender: &str) -> Option<(String, f64, f64)> {
    s.sponsor.events.iter().rev().filter(|e| s.month.0 - e.m.0 < T::SPONSOR_MEMORY_M)
        .find_map(|e| e.lost.as_ref()?.get(lender).map(|v| (e.address.clone(), v.0, e.m.0 + T::SPONSOR_MEMORY_M)))
}
/// sponsor.ts markSponsor
pub fn mark_sponsor(s: &mut GameState, kind: SponsorEventKind, address: &str, amount: f64) {
    let before = sponsor_standing(s).institutional;
    s.sponsor.events.push(SponsorEvent { m: s.month, kind, address: address.into(), amount: JsNum(round(amount)), lost: None });
    if before && !sponsor_standing(s).institutional {
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text: "Your record with lenders is damaged: only bridge, mezzanine and land loans are available until this ages off your record.".into(), bbl: None, why: None, lease: None });
    }
}

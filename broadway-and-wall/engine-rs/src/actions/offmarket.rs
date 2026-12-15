//! The player buying off the market (actions.ts): a blind bid on an owner who wants one (`submitBlindBid`), a
//! counter to the number an owner named (`counterOffMarket`). Each as the TypeScript action does it, on the state in
//! place (the dispatcher puts back the state it was handed on a refusal).
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::month::tables as T;
use crate::month::{brokercalls, lots, owners, tapetalk};
use super::{arg, text, Outcome};

type P = JsMap<ParcelRecord>;
fn money(x: f64) -> String { crate::month::demand::money(x) }
fn msg(m: impl Into<String>) -> Outcome { Outcome { msg: Some(m.into()), ..Outcome::default() } }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) { s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None }); }
fn clamp01(x: f64) -> f64 { max(0.0, min(1.0, x)) }
fn addr(p: &P, bbl: &str) -> String { p.get(bbl).map_or_else(|| bbl.to_string(), |r| r.address.clone()) }

/// owners.ts coldOnDeed + coldRefuseMsg: the named holder of this deed who refuses you today, as the refusal.
pub(super) fn cold_refusal(s: &GameState, p: &P, bbl: &str) -> Option<String> {
    let mut snap = lots::TownSnap::new(s, p);
    owners::holder_of(s, p, &mut snap, bbl).filter(|h| brokercalls::is_cold(s, &h.id)).map(|h| format!(
        "{} will not sell to you. Whatever happened between you, they have not forgotten it. It is still for sale — just not to you.", h.name))
}

/// actions.ts DOOR_MIN_M / DOOR_MAX_M: how long a door stays shut, from a polite no to an insult (months).
const DOOR_MIN_M: f64 = 6.0;
const DOOR_MAX_M: f64 = 30.0;
/// owners.ts KIND_TEMPER's memory: how much longer a holder of each kind keeps the door shut.
fn memory_of(k: SellerKind) -> f64 {
    match k.as_str() { "local" => 1.2, "estate" => 0.9, "institution" => 0.85, "partnership" => 1.05, "developer" => 0.9, _ => 1.0 }
}

/// owners.ts hangUpWithHolder: every open conversation with this holder ends (signed contracts stand).
fn hang_up_with_holder(s: &mut GameState, p: &P, id: &str) {
    let until = s.holderRel.as_ref().and_then(|m| m.get(id)).and_then(|r| r.coldUntilM).map_or(s.month.0 + 1.0, |v| v.0);
    let bbls: Vec<String> = s.approaches.0.iter().map(|(b, _)| b.clone()).collect();
    for b in bbls {
        let hid = { let mut sn = lots::TownSnap::new(s, p); owners::holder_of(s, p, &mut sn, &b).map(|h| h.id) };
        if hid.as_deref() != Some(id) { continue; }
        let a = s.approaches.get_mut(&b).unwrap();
        a.refused = true;
        a.coldUntilM = Some(JsNum(max(a.coldUntilM.map_or(0.0, |v| v.0), until)));
    }
    let Some(talks) = s.talks.as_ref() else { return };
    let open: Vec<String> = talks.0.iter().filter(|(_, t)| t.agreed != Some(true)).map(|(b, _)| b.clone()).collect();
    for b in open {
        let hid = { let mut sn = lots::TownSnap::new(s, p); owners::holder_of(s, p, &mut sn, &b).map(|h| h.id) };
        if hid.as_deref() == Some(id) { s.talks.as_mut().unwrap().remove(&b); }
    }
}

/// owners.ts offend: the offence is the holder's, every deed of theirs reads it, and it hardens with repetition.
fn offend(s: &mut GameState, p: &P, id: &str, months: f64) {
    let rel = s.holderRel.as_ref().and_then(|m| m.get(id)).cloned().unwrap_or(HolderRel { coldUntilM: None, offences: None, deals: None, lastM: None });
    let n = rel.offences.map_or(0.0, |v| v.0) + 1.0;
    let memory = owners::register(s, p).into_iter().find(|h| h.id == id).map_or(1.0, |h| memory_of(h.kind));
    let cold = round(months * (1.0 + 0.5 * (n - 1.0)) * memory);
    let month = s.month.0;
    s.holderRel.get_or_insert_with(JsMap::new).set(id, HolderRel {
        offences: Some(JsNum(n)), coldUntilM: Some(JsNum(max(rel.coldUntilM.map_or(0.0, |v| v.0), month + cold))), lastM: Some(JsNum(month)), deals: rel.deals,
    });
    hang_up_with_holder(s, p, id);
}

/// actions.ts shutDoor + shutDoorWithOwner: this conversation shut for a period set by the offence, and the holder
/// remembers it. Returns the approach's own cold date (what the news reads) and whether a holder's hang-up replaced
/// the approach. TRAP, as TypeScript has it: the hang-up writes a copy of the approach into the state, so the
/// caller's later edits to the one it held (`delete na.ask`) do not land where a holder was found.
pub(super) fn shut_door_with_owner(s: &mut GameState, p: &P, bbl: &str, offence: f64) -> (f64, bool) {
    let month = s.month.0;
    let cold = month + round(DOOR_MIN_M + (DOOR_MAX_M - DOOR_MIN_M) * clamp01(offence));
    if let Some(a) = s.approaches.get_mut(bbl) { a.refused = true; a.coldUntilM = Some(JsNum(cold)); }
    let held = { let mut sn = lots::TownSnap::new(s, p); owners::holder_of(s, p, &mut sn, bbl) };
    match held {
        Some(h) => { offend(s, p, &h.id, round(DOOR_MIN_M + (DOOR_MAX_M - DOOR_MIN_M) * clamp01(offence))); (cold, true) }
        None => (cold, false),
    }
}

/// actions.ts submitBlindBid + bidBlind: a number to an owner who asked for a bid.
pub(super) fn submit_blind_bid(s: &mut GameState, p: &P, bbl: &str, bid: f64) -> Outcome {
    if let Some(e) = cold_refusal(s, p, bbl) { return Outcome::err(e); }
    let Some(a) = s.approaches.get(bbl).cloned() else { return Outcome::err("No open offer request on that building.") };
    if a.refused || a.ask.is_some() || a.reserve.is_none() { return Outcome::err("No open offer request on that building."); }
    if !brokercalls::approach_live(Some(&a), s.month.0) { return Outcome::err("That offer request has expired."); }
    let reserve = a.reserve.unwrap().0;
    let price = round(if bid.is_nan() { 0.0 } else { bid });
    if !price.is_finite() || price <= 0.0 { return Outcome::err("Enter a price."); }
    // TS answers on a clone, which carries no noted reserves (GameState.monthReserve: keyed by the firms' objects, which the clone replaces)
    s.monthReserve = None;
    let probes = {
        let na = s.approaches.get_mut(bbl).unwrap();
        na.lastBid = Some(JsNum(price));
        na.probes = Some(JsNum(na.probes.map_or(0.0, |v| v.0) + 1.0));
        na.probes.unwrap().0
    };
    let ad = addr(p, bbl);
    let rec = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, bbl) };
    let month = s.month.0;
    if price >= reserve {
        let Some(rec) = rec else { return Outcome::err("Unknown parcel.") };
        let (kind, name) = { let mut sn = lots::TownSnap::new(s, p); tapetalk::seller_of(s, p, &mut sn, bbl) };
        if let Err(e) = tapetalk::strike_deal_opts(s, p, bbl, price, kind, &name, &rec.address, true) { return Outcome::err(e); }
        s.approaches.remove(bbl);
        let eager = price >= reserve * 1.15;
        news(s, if eager { NewsItemKind::Warn } else { NewsItemKind::Deal }, if eager {
            format!("{ad}: offer accepted same day, no counter. Possible overpay. Under contract; arrange financing and close.")
        } else { format!("{ad}: offer accepted. Under contract; fund it.") });
        return msg(format!("Under contract at {}. Structure the stack and close.", money(price)));
    }
    let gap = 1.0 - price / reserve;
    let holds = a.holds == Some(true);
    let named = gap <= T::OWNER_ROOM && (holds || probes < 3.0);
    let ends = !holds && (gap > 2.0 * T::OWNER_ROOM || probes >= 3.0);
    if named {
        let ask = round(reserve * (1.0 + T::OWNER_ROOM) / 1000.0) * 1000.0;
        let na = s.approaches.get_mut(bbl).unwrap();
        na.ask = Some(JsNum(ask));
        na.askM = Some(JsNum(month));
        na.named = Some(true);
        news(s, NewsItemKind::Info, format!("{ad}: owner answered your {} bid with an ask of {}.", money(price), money(ask)));
        return msg("Owner named a price.");
    }
    if !ends {
        news(s, NewsItemKind::Info, format!("{ad}: bid declined, no counter."));
        return msg("Owner declined.");
    }
    let (cold, replaced) = shut_door_with_owner(s, p, bbl, max(0.0, gap - 0.10) * 2.0 + 0.15 * (probes - 1.0));
    if !replaced { if let Some(na) = s.approaches.get_mut(bbl) { na.reserve = None; na.ask = None; } }
    news(s, NewsItemKind::Warn, format!("{ad}: owner ended talks{}", if cold - month > 18.0 { " for 18+ months." } else { "." }));
    msg("Owner ended talks.")
}

/// actions.ts counterOffMarket: your counter to the number an owner named (once; their answer is final).
fn counter_off_market(s: &mut GameState, p: &P, bbl: &str, offer: Option<f64>) -> Outcome {
    if let Some(e) = cold_refusal(s, p, bbl) { return Outcome::err(e); }
    let a = s.approaches.get(bbl).cloned();
    let rec = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, bbl) };
    if let Some(a) = a.as_ref() {
        if !a.refused && a.ask.is_none() && a.reserve.is_some() { return Outcome::err("Nothing to counter. The owner wants a bid from you."); }
    }
    let ask = a.as_ref().filter(|a| !a.refused).and_then(|a| a.ask).map(|v| v.0).filter(|v| *v != 0.0 && !v.is_nan());
    let (Some(a), Some(ask), Some(rec)) = (a, ask, rec) else { return Outcome::err("No asking price to counter.") };
    if a.countered == Some(true) { return Outcome::err("You already countered. The current price is final."); }
    if !brokercalls::approach_live(Some(&a), s.month.0) { return Outcome::err("That price has expired."); }
    if let Some(x) = offer { if !x.is_finite() || x <= 0.0 { return Outcome::err("Name a real number."); } }
    s.monthReserve = None;
    s.approaches.get_mut(bbl).unwrap().countered = Some(true);
    let px = round(offer.unwrap_or(ask * 0.88));
    let cut = max(0.0, 1.0 - px / ask);
    // actions.ts ownerFloor: its stored floor, else the ask less the narrowest room
    let floor = a.reserve.map_or(ask / (1.0 + T::OWNER_ROOM), |v| v.0);
    let under = 1.0 - px / max(1.0, floor);
    let month = s.month.0;
    if px >= floor {
        let na = s.approaches.get_mut(bbl).unwrap();
        let k = round(px / 1000.0) * 1000.0;
        na.ask = Some(JsNum(k));
        na.askM = Some(JsNum(month));
        news(s, NewsItemKind::Deal, format!("{}: owner accepted your {} counter.", rec.address, money(k)));
        return msg("Owner accepted.");
    }
    if under <= T::OWNER_ROOM {
        let mid = max(floor, (ask + px) / 2.0);
        let softened = round(min(ask - 1000.0, max(px + 1000.0, mid)) / 1000.0) * 1000.0;
        if softened < ask && softened > px {
            let na = s.approaches.get_mut(bbl).unwrap();
            na.ask = Some(JsNum(softened));
            na.askM = Some(JsNum(month));
            news(s, NewsItemKind::Info, format!("{}: owner cut ask to {} from {}. Final; no further counters.", rec.address, money(softened), money(ask)));
            return msg(format!("Owner came down to {}.", money(softened)));
        }
        news(s, NewsItemKind::Info, format!("{}: owner held at {}.", rec.address, money(ask)));
        return msg("Owner held firm.");
    }
    if a.holds == Some(true) {
        news(s, NewsItemKind::Info, format!("{}: owner held at {}. Final.", rec.address, money(ask)));
        return msg("Owner held firm.");
    }
    let (cold, replaced) = shut_door_with_owner(s, p, bbl, max(0.0, cut - 0.12) * 2.4);
    if !replaced { if let Some(na) = s.approaches.get_mut(bbl) { na.ask = None; } }
    let shut_for = cold - month;
    news(s, if shut_for > 18.0 { NewsItemKind::Warn } else { NewsItemKind::Info },
        format!("{}: owner ended talks{}", rec.address, if shut_for > 18.0 { " for 18+ months." } else { " for now." }));
    msg("They walked.")
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    let bbl = text(a, 0);
    Some(match name {
        "submitBlindBid" => lots::with_parcels(|p| submit_blind_bid(s, p, &bbl, arg(a, 1).as_f64().unwrap_or(f64::NAN))),
        // counterOffMarket(s, parcels, adjacency, bbl, offerPx?): an absent price is the default counter, a present
        // one that is not a number is refused
        "counterOffMarket" => {
            let offer = match a.get(1) { None => None, Some(v) => Some(v.as_f64().unwrap_or(f64::NAN)) };
            lots::with_parcels(|p| counter_off_market(s, p, &bbl, offer))
        }
        _ => return None,
    })
}

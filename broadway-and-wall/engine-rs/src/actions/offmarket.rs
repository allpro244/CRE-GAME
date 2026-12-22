//! The player buying off the market (actions.ts): a blind bid on an owner who wants one (`submitBlindBid`), a
//! counter to the number an owner named (`counterOffMarket`). Each as the TypeScript action does it, on the state in
//! place (the dispatcher puts back the state it was handed on a refusal).
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::month::tables as T;
use crate::month::{brokercalls, lots, owners, tapetalk};
use crate::month::seller::SaleWhy;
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
        "{} will not sell to you. Whatever happened between you, they have not forgotten it. It is still for sale, just not to you.", h.name))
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
    let Some(a) = s.approaches.get(bbl).cloned() else { return Outcome::err("That owner has not asked you for an offer.") };
    if a.refused || a.ask.is_some() || a.reserve.is_none() { return Outcome::err("That owner has not asked you for an offer."); }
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
            format!("{ad}: offer accepted the same day, with no counter. You may have offered too much. Under contract: arrange a loan and close.")
        } else { format!("{ad}: offer accepted. Under contract: now close the purchase.") });
        return msg(format!("Under contract at {}. Choose a loan or pay cash, then close.", money(price)));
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

// ---------------------------------------------------------------------------------------------- approaching an owner

/// actions.ts REFUSE_BASE, HOLDER_ASK, OPINION_SD, ANCHOR_STICKY_UP/DOWN, DREAM_MAX, BLIND_LICENCE, OWNER_FLOOR.
const REFUSE_BASE: f64 = 0.26;
fn holder_ask(k: SellerKind) -> f64 {
    match k.as_str() { "local" => 0.13, "estate" => -0.08, "institution" => 0.05, "partnership" => 0.07, "developer" => 0.02, "lender" => -0.04, _ => 0.0 }
}
const OPINION_SD: f64 = 0.16;
const ANCHOR_STICKY_DOWN: f64 = 0.38;
const ANCHOR_STICKY_UP: f64 = 0.25;
const DREAM_MAX: f64 = 1.5;
const BLIND_LICENCE: f64 = 0.6;
const OWNER_FLOOR: f64 = 0.80;
/// owners.ts KIND_TEMPER's attachment: how much harder a holder of each kind is to prise loose.
fn attachment_of(k: SellerKind) -> f64 {
    match k.as_str() { "local" => 1.16, "estate" => 0.88, "institution" => 0.88, "partnership" => 0.96, "developer" => 0.84, _ => 1.0 }
}
/// owners.ts relMult: offences make a holder harder to talk to, deals closed easier.
fn rel_mult(s: &GameState, id: &str) -> f64 {
    let rel = s.holderRel.as_ref().and_then(|m| m.get(id));
    let off = rel.and_then(|r| r.offences).map_or(0.0, |v| v.0);
    let deals = rel.and_then(|r| r.deals).map_or(0.0, |v| v.0);
    max(0.72, min(1.9, 1.0 + 0.22 * off - 0.09 * deals))
}
/// actions.ts gauss on a stream.
fn gauss(s: &mut GameState, ch: &str) -> f64 {
    let u1 = max(1e-9, crate::month::nation::draw(s, ch));
    (-2.0 * crate::fmath::log(u1)).sqrt() * crate::fmath::cos(2.0 * std::f64::consts::PI * crate::month::nation::draw(s, ch))
}
/// actions.ts levelRatioSinceLooking: the market's level when the owner last looked against today's.
fn level_ratio_since_looking(e: &Econ, rec: &ParcelRecord, age_m: f64) -> f64 {
    let hist = &e.history;
    if hist.len() < 13 { return 1.0; }
    let now = hist.len() as f64 - 1.0;
    let then = max(0.0, now - round(age_m));
    if then >= now { return 1.0; }
    let cls = rec.class.as_str();
    let level = |i: f64| -> f64 {
        let Some(h) = hist.get(i as usize) else { return f64::NAN };
        if cls == "land" || cls == "house" || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return h.landIdx.0; }
        let rent = h.effRent.as_ref().and_then(|m| m.get(cls)).or_else(|| h.rent.as_ref().and_then(|m| m.get(cls))).map(|v| v.0);
        let cap = h.cap.as_ref().and_then(|m| m.get(cls)).map(|v| v.0);
        match (rent, cap) { (Some(r), Some(c)) if r != 0.0 && !r.is_nan() && c != 0.0 && !c.is_nan() => r / c, _ => h.landIdx.0 }
    };
    let (a, b) = (level(then), level(now));
    if !(a > 0.0) || !(b > 0.0) { return 1.0; }
    a / b
}
/// actions.ts ownersView: the owner's own number, anchored on what it last saw and misread by its own spread.
fn owners_view(s: &mut GameState, rec: &ParcelRecord, value: f64, age_m: f64) -> f64 {
    let r = level_ratio_since_looking(&s.econ, rec, age_m);
    let anchored = value * crate::fmath::pow(r, if r > 1.0 { ANCHOR_STICKY_DOWN } else { ANCHOR_STICKY_UP });
    anchored * crate::fmath::exp(OPINION_SD * gauss(s, "sales"))
}
/// actions.ts ownerRoom and ownerNumber's reserve.
fn owner_room(unadvised: f64) -> f64 { T::OWNER_ROOM * (1.0 + clamp01(unadvised)) }
fn owner_reserve(base: f64, holdout: f64) -> f64 { round(base * (1.0 + holdout) / 1000.0) * 1000.0 }
fn owner_ix(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
fn approach(q: f64, refused: bool) -> Approach {
    serde_json::from_value(serde_json::json!({ "q": q, "refused": refused })).expect("an approach")
}

/// actions.ts approachOwner: you ring the owner of a building nobody lists. It refuses, names an ask, or asks for a bid.
fn approach_owner(s: &mut GameState, p: &P, bbl: &str) -> Outcome {
    let rec = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, bbl) };
    let Some(rec) = rec else { return Outcome::err("Unknown parcel.") };
    if s.holdings.get(bbl).is_some() { return Outcome::err("You own it."); }
    if s.listings.iter().any(|l| l.bbl == bbl) { return Outcome::err("Already listed. See the Market tab."); }
    if s.cityJobs.as_deref().unwrap_or(&[]).iter().any(|j| j.bbl == bbl && j.orphaned != Some(true)) {
        return Outcome::err("Crane on site: another owner is building. Not for sale until it completes or goes to a receiver.");
    }
    if let Some(pl) = crate::month::firmreview::under_contract(s, bbl) { return Outcome::err(crate::month::firmreview::contract_answer(s, pl)); }
    let month = s.month.0;
    if let Some(prior) = s.approaches.get(bbl) {
        let shut = if prior.refused && prior.coldUntilM.is_some() { prior.coldUntilM.unwrap().0 } else { prior.q.0 + 6.0 };
        if month < max(shut, prior.q.0 + 6.0) {
            let yrs = (shut - month) / 12.0;
            return Outcome::err(if prior.refused {
                if yrs > 1.5 { "That conversation ended badly and they have not forgotten it. This one is shut for years, not months." } else { "You knocked recently, and the owner hasn't changed their mind." }
            } else if prior.ask.is_none() { "They are already waiting for your offer, not another call." }
            else { "You already have their price, and it still stands." });
        }
    }
    // TS answers on a clone, which carries no noted reserves (GameState.monthReserve)
    s.monthReserve = None;
    let pressure = crate::month::deskcalls::assemblage_pressure(s, bbl, None);
    let owner = owner_ix(s, bbl);
    let stressed = owner.is_some_and(|i| s.rivals[i].stressMs.map_or(0.0, |v| v.0) > 4.0);
    let held = { let mut sn = lots::TownSnap::new(s, p); owners::holder_of(s, p, &mut sn, bbl) };
    if let Some(h) = held.as_ref().filter(|h| brokercalls::is_cold(s, &h.id)) {
        let until = s.holderRel.as_ref().and_then(|m| m.get(&h.id)).and_then(|r| r.coldUntilM).map_or(0.0, |v| v.0);
        let yrs = (until - month) / 12.0;
        return Outcome::err(if yrs > 1.5 {
            format!("{} will not take your call. Whatever happened between you, they own more than this one building and they have not forgotten it.", h.name)
        } else { format!("{} are not taking your call at the moment.", h.name) });
    }
    let demand_linear = 100.0 * crate::month::rent::demand_idx(rec.demandScore.0);
    let refuse_p = min(0.92, max(0.02, REFUSE_BASE
        * (1.0 + 0.449 * pressure)
        * (if rec.class == AssetClass::Land { 0.85 } else { 1.0 })
        * (1.0 - 0.13 * brokercalls::cycle_down(&s.econ))
        * (1.0 + (demand_linear - 50.0) / 390.0)
        * held.as_ref().map_or(1.0, |h| rel_mult(s, &h.id))
        * held.as_ref().map_or(1.0, |h| attachment_of(h.kind))));
    let mk = crate::month::land::market_of(&s.econ);
    let paper = owner.is_none() && held.as_ref().is_some_and(|h| h.kind != SellerKind::Lender) && rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
    if paper {
        s.approaches.set(bbl, approach(month, false));
        crate::month::leasingmonth::stamp_approach(s, &rec, bbl);
    }
    let paper_a = if paper { s.approaches.get(bbl).cloned() } else { None };
    let hf = match (paper, held.as_ref()) {
        (true, Some(h)) => {
            let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
            match crate::month::holderfloor::holder_view(s, &lp, &rec, bbl, Some(&h.id)) {
                Some((view, v)) => { let mut sn = lots::TownSnap::new(s, p); crate::month::holderfloor::holder_floor(s, p, &mut sn, &lp, h, &rec, bbl, &view, v, None).map(|x| x.f) }
                None => None,
            }
        }
        _ => None,
    };
    let vacant = rec.class == AssetClass::Land && !(rec.bldgArea.0 > 0.0) && owner.is_none() && !crate::month::deskcalls::is_civic_land(s, bbl);
    let grade = crate::month::flats::grade_of(s, &rec);
    let firm_f = owner.map(|i| {
        let town = crate::month::maturities::Town::new(s, p);
        let t = town.read(s, |lp, recs, lot_for| {
            let v = max(1.0, crate::month::value::asset_value(lp, &rec, &s.econ, grade, None));
            let lot = lot_for(&rec);
            crate::month::seller::seller_terms(s, lp, recs, &s.rivals[i], &rec, bbl, v, if stressed { SaleWhy::Duress } else { SaleWhy::Voluntary }, Some(grade), lot.as_ref())
        });
        if stressed { max(t.reserve, min(t.ask, t.in_use)) } else { t.reserve }
    });
    let floor_f = if hf.is_some() { hf } else { firm_f };
    let holds = held.as_ref().is_some_and(|h| h.kind != SellerKind::Lender) && owner.is_none() && match hf { Some(f) => f > 0.0, None => vacant };
    if !holds && owner.is_none() && crate::month::nation::draw(s, "econ") < refuse_p {
        s.approaches.set(bbl, approach(month, true));
        let text = match held.as_ref() {
            Some(h) => format!("{}: {} is not selling{}{}", rec.address, h.name, if pressure > 0.4 { ". They know you are assembling a site." } else { "." },
                if h.kind.as_str() == "local" { format!(" Local owner since {}.", crate::fmt::number_to_string(h.since.0)) } else { String::new() }),
            None => format!("{}: owner not selling{}.", rec.address, if pressure > 0.4 { ". They know you are assembling a site" } else { "" }),
        };
        news(s, NewsItemKind::Info, text);
        return Outcome { ret: Some(serde_json::json!({ "refused": true })), ..Outcome::default() };
    }
    let value = {
        let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
        crate::month::value::asset_value(&lp, &rec, &s.econ, crate::month::holding::initial_condition(&rec), None)
    };
    let age_m = match owner {
        Some(i) => {
            let m = s.rivals[i].marks.as_ref().and_then(|x| x.get(bbl)).map(|x| x.m.0);
            let age = match m { Some(m) => max(0.0, month - m), None => month % 12.0 };
            if stressed { min(age, month % 3.0) } else { age }
        }
        None => -T::PRIVATE_VALUATION_AGE_M * crate::fmath::log(max(1e-9, crate::month::nation::draw(s, "sales"))),
    };
    let view = if floor_f.is_some() { 0.0 } else { owners_view(s, &rec, value, age_m) };
    let style_ask = match (held.as_ref(), owner) { (Some(h), None) => holder_ask(h.kind), _ => 0.0 };
    let ripe_land = !vacant && rec.class == AssetClass::Land && match (mk.as_ref(), crate::month::land::rec_of(&rec, &s.econ)) {
        (Some(m), Some(kr)) => crate::land::land_read(&kr, &crate::land::Ctx::new(m)).1 == 0,
        _ => false,
    };
    let holdout = 0.22 * pressure + 0.55 * crate::fmath::pow(pressure, 3.0);
    let markup = if floor_f.is_some() { 0.0 } else {
        let u = crate::month::nation::draw(s, "econ");
        (if ripe_land { 1.0 + 0.15 * crate::fmath::pow(u, 2.0) } else { 1.06 + 0.5 * crate::fmath::pow(u, 2.0) }) + 0.22 * pressure + 0.55 * crate::fmath::pow(pressure, 3.0) + style_ask
    };
    let unadvised = 1.0 - 1.0 / (1.0 + age_m / 24.0);
    let quotes = age_m < T::QUOTE_HALF_M;
    let dream = if floor_f.is_some() { 1.0 } else {
        let u = crate::month::nation::draw(s, "econ");
        1.0 + DREAM_MAX * unadvised * (if quotes { 1.0 } else { 1.0 + BLIND_LICENCE }) * crate::fmath::pow(u, 3.0)
    };
    let number = match floor_f {
        Some(f) => owner_reserve(f, holdout),
        None if vacant => {
            let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
            owner_reserve(crate::month::deskcalls::owner_ask_psf(&lp, &rec, &s.econ) * rec.lotArea.0, holdout)
        }
        None => round(max(value * OWNER_FLOOR, view * markup * dream) / 1000.0) * 1000.0,
    };
    let who = owner.map(|i| s.rivals[i].name.clone()).or_else(|| held.as_ref().map(|h| h.name.clone())).unwrap_or_else(|| "the owner".into());
    // the record: the papers already pulled (the roll), stamped where there are none yet
    let mut a = paper_a.unwrap_or_else(|| approach(month, false));
    a.q = s.month; a.refused = false;
    a.mode = Some(if quotes { ApproachMode::Ask } else { ApproachMode::Offer });
    a.reserve = Some(JsNum(number));
    if holds { a.holds = Some(true); }
    if !quotes {
        s.approaches.set(bbl, a);
        crate::month::leasingmonth::stamp_approach(s, &rec, bbl);
        news(s, NewsItemKind::Info, format!("{}: {who} will take offers and names no price. {}Open until {}.", rec.address, if age_m > 120.0 { "No appraisal in over ten years. " } else { "" }, good_until(s)));
        return Outcome { ret: Some(serde_json::json!({ "blind": true })), ..Outcome::default() };
    }
    let asked = round(number * (1.0 + owner_room(unadvised)) / 1000.0) * 1000.0;
    a.ask = Some(JsNum(asked));
    s.approaches.set(bbl, a);
    crate::month::leasingmonth::stamp_approach(s, &rec, bbl);
    news(s, NewsItemKind::Info, format!("{}: {who} asks {}{} Good until {}.", rec.address, money(asked),
        if stressed { " (motivated seller)." } else if asked > value * 1.5 { " (more than 1.5 times its value)." } else { "." }, good_until(s)));
    Outcome { ret: Some(serde_json::json!({ "ask": asked })), ..Outcome::default() }
}

/// The last month an owner's answer given this month is good, as the building's file prints it.
fn good_until(s: &GameState) -> String { crate::month::econ::month_label(s.month.0 + T::CLOSE_WINDOW_M - 1.0) }

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    let bbl = text(a, 0);
    Some(match name {
        // actions.ts approachOwner(s, parcels, adjacency, bbl)
        "approachOwner" => lots::with_parcels(|p| approach_owner(s, p, &bbl)),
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

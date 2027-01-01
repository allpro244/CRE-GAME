//! The player buying off the market (actions.ts): a blind bid on an owner who wants one (`submitBlindBid`), a
//! counter to the number an owner named (`counterOffMarket`). Each as the TypeScript action does it, on the state in
//! place (the dispatcher puts back the state it was handed on a refusal).
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::month::tables as T;
use crate::month::{brokercalls, lots, owners, stance, tapetalk};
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
    let month = s.month;
    let until = s.holderRel.as_ref().and_then(|m| m.get(id)).and_then(|r| r.coldUntilM).map_or(s.month.0 + 1.0, |v| v.0);
    let bbls: Vec<String> = s.approaches.0.iter().map(|(b, _)| b.clone()).collect();
    for b in bbls {
        let hid = { let mut sn = lots::TownSnap::new(s, p); owners::holder_of(s, p, &mut sn, &b).map(|h| h.id) };
        if hid.as_deref() != Some(id) || s.talks.as_ref().and_then(|t| t.get(&b)).is_some_and(|t| t.agreed == Some(true)) { continue; }
        let a = s.approaches.get_mut(&b).unwrap();
        if !a.refused { a.endM = Some(month); }
        a.refused = true;
        (a.no, a.say, a.wants, a.callM) = (None, None, None, None);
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
    if let Some(a) = s.approaches.get_mut(bbl) { a.refused = true; a.endM = Some(s.month); (a.no, a.say, a.wants, a.callM) = (None, None, None, None); a.coldUntilM = Some(JsNum(cold)); }
    let held = { let mut sn = lots::TownSnap::new(s, p); owners::holder_of(s, p, &mut sn, bbl) };
    match held {
        Some(h) => { offend(s, p, &h.id, round(DOOR_MIN_M + (DOOR_MAX_M - DOOR_MIN_M) * clamp01(offence))); (cold, true) }
        None => (cold, false),
    }
}

/// What an owner who says no to `price` says it would take, as a person puts it: the price it would name (its least, `reserve`,
/// and the room it leaves itself to come down), to two figures. It said no and nothing else, and the next bid was a guess.
/// [K] Under half of it is "nowhere near": a choice of words, and it moves nothing.
fn what_it_takes(price: f64, reserve: f64) -> String {
    let ask = reserve * (1.0 + T::OWNER_ROOM);
    let unit = crate::fmath::pow(10.0, crate::fmath::log10(ask).floor() - 1.0);
    let near = money(round(ask / unit) * unit);
    if price * 2.0 < ask { format!("Nowhere near. It would take something like {near}.") } else { format!("Not at that. It would take closer to {near}.") }
}

/// You end the talks with an owner off the market. Nothing is owed and nobody is put out. The record stays as it stood, so a
/// call back finds the same price, with the counter and the bids you used still used: leaving is no way to a second answer.
pub(super) fn leave_owner(s: &mut GameState, p: &P, bbl: &str) -> Option<Outcome> {
    let month = s.month;
    if !brokercalls::approach_live(s.approaches.get(bbl), month.0) { return None; }
    let a = s.approaches.get_mut(bbl)?;
    if a.ask.is_none() && a.reserve.is_none() { return None; }   // (papers only, kept for a contract)
    (a.refused, a.left, a.endM) = (true, Some(true), Some(month));
    news(s, NewsItemKind::Info, format!("{}: you ended talks with the owner.", addr(p, bbl)));
    Some(msg("Talks ended."))
}

/// actions.ts submitBlindBid + bidBlind: a number to an owner who asked for a bid, or who said it was not selling.
pub(super) fn submit_blind_bid(s: &mut GameState, p: &P, bbl: &str, bid: f64) -> Outcome {
    if let Some(e) = cold_refusal(s, p, bbl) { return Outcome::err(e); }
    if let Some(why) = crate::month::takeovers::sold_answer(s, bbl) { return Outcome::err(why); }
    let Some(a) = s.approaches.get(bbl).cloned() else { return Outcome::err("That owner has not asked you for an offer.") };
    if a.left == Some(true) { return Outcome::err("You ended these talks. Approach the owner to reopen them."); }
    let unasked = a.refused && a.no.is_some();
    if (a.refused && !unasked) || a.ask.is_some() || a.reserve.is_none() { return Outcome::err("That owner has not asked you for an offer."); }
    if !unasked && !brokercalls::approach_live(Some(&a), s.month.0) { return Outcome::err("That offer request has expired."); }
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
        // (an owner that was not selling shows its books once it is: the loans quoted on the deal are quoted on them)
        if unasked { let est = estimate_of(s, p, &rec, bbl); s.approaches.set(bbl, Approach { est, ..approach(month, false) }); crate::month::leasingmonth::stamp_approach(s, &rec, bbl); }
        let (kind, name) = { let mut sn = lots::TownSnap::new(s, p); tapetalk::seller_of(s, p, &mut sn, bbl) };
        if let Err(e) = tapetalk::strike_deal_opts(s, p, bbl, price, kind, &name, &rec.address, true) { return Outcome::err(e); }
        // THE RENT ROLL YOU WERE SHOWN IS STILL YOURS UNDER CONTRACT. It went with the talk, so the contract page and the
        // lenders priced a building they no longer knew: bid at $4.99M on an appraisal of $4.99M, it read 31.8% over one of $3.78M.
        // Only the papers stay, with nothing to answer, till the contract closes or ends.
        if let Some(a) = s.approaches.get(bbl).cloned() {
            s.approaches.set(bbl, Approach { roll: a.roll, occ: a.occ, cond: a.cond, condIdx: a.condIdx, resRentPsf: a.resRentPsf, est: a.est, ..approach(month, false) });
        }
        crate::month::talklog::note_deed_talk(s, bbl, "deal", Some(price), None, None);
        let eager = price >= reserve * 1.15;
        news(s, if eager { NewsItemKind::Warn } else { NewsItemKind::Deal }, if eager {
            format!("{ad}: offer accepted the same day, with no counter. You may have offered too much. Under contract: arrange a loan and close.")
        } else { format!("{ad}: offer accepted. Under contract: now close the purchase.") });
        return msg(format!("Under contract at {}. Choose a loan or pay cash, then close.", money(price)));
    }
    let gap = 1.0 - price / reserve;
    let holds = a.holds == Some(true);
    // close to what would move it, an owner says so with a number; far from it, and after enough tries, it stops answering
    let named = gap <= T::OWNER_ROOM && probes <= if unasked { UNASKED_BIDS } else { ASKED_BIDS - 1.0 };
    if unasked && !named {
        let last = probes >= UNASKED_BIDS;
        if last { let na = s.approaches.get_mut(bbl).unwrap(); na.no = None; na.wants = None; na.reserve = None; }
        else { s.approaches.get_mut(bbl).unwrap().wants = Some(what_it_takes(price, reserve)); }
        crate::month::talklog::note_deed_talk(s, bbl, "refused", Some(price), None, None);
        news(s, NewsItemKind::Info, format!("{ad}: the owner said no to {}.{}", money(price), if last { " They will not read another offer for now." } else { "" }));
        return msg("Owner declined.");
    }
    let ends = probes >= ASKED_BIDS || (!holds && gap > 2.0 * T::OWNER_ROOM);
    if named {
        let est = rec.as_ref().filter(|_| unasked).and_then(|rec| estimate_of(s, p, rec, bbl));
        let ask = round(reserve * (1.0 + T::OWNER_ROOM) / 1000.0) * 1000.0;
        let na = s.approaches.get_mut(bbl).unwrap();
        na.ask = Some(JsNum(ask));
        na.askM = Some(JsNum(month));
        na.named = Some(true);
        na.wants = None;
        if unasked {
            na.est = est;
            (na.refused, na.coldUntilM, na.no, na.callM, na.say, na.q) = (false, None, None, None, None, JsNum(month));
            na.holds = Some(true);
            // (its books of today, not the ones an earlier call was shown)
            (na.roll, na.occ, na.cond, na.condIdx, na.resRentPsf, na.seenM) = (None, None, None, None, None, None);
            if let Some(rec) = rec.as_ref() { crate::month::leasingmonth::stamp_approach(s, rec, bbl); }
        }
        crate::month::talklog::note_deed_talk(s, bbl, "counter", Some(price), Some(ask), None);
        news(s, NewsItemKind::Info, format!("{ad}: owner answered your {} bid with an ask of {}.", money(price), money(ask)));
        return msg("Owner named a price.");
    }
    if !ends {
        s.approaches.get_mut(bbl).unwrap().wants = Some(what_it_takes(price, reserve));
        crate::month::talklog::note_deed_talk(s, bbl, "refused", Some(price), None, None);
        news(s, NewsItemKind::Info, format!("{ad}: bid declined, no counter."));
        return msg("Owner declined.");
    }
    let (cold, replaced) = shut_door_with_owner(s, p, bbl, max(0.0, gap - 0.10) * 2.0 + 0.15 * (probes - 1.0));
    if !replaced { if let Some(na) = s.approaches.get_mut(bbl) { na.reserve = None; } }
    crate::month::talklog::note_deed_talk(s, bbl, "shut", Some(price), None, Some(cold));
    news(s, NewsItemKind::Warn, format!("{ad}: owner ended talks{}", if cold - month > 18.0 { " for 18+ months." } else { "." }));
    msg("Owner ended talks.")
}

/// actions.ts counterOffMarket: your counter to the number an owner named (once; their answer is final).
fn counter_off_market(s: &mut GameState, p: &P, bbl: &str, offer: Option<f64>) -> Outcome {
    if let Some(e) = cold_refusal(s, p, bbl) { return Outcome::err(e); }
    if let Some(why) = crate::month::takeovers::sold_answer(s, bbl) { return Outcome::err(why); }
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
        crate::month::talklog::note_deed_talk(s, bbl, "deal", Some(k), None, None);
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
            crate::month::talklog::note_deed_talk(s, bbl, "counter", Some(px), Some(softened), None);
            news(s, NewsItemKind::Info, format!("{}: owner cut ask to {} from {}. Final; no further counters.", rec.address, money(softened), money(ask)));
            return msg(format!("Owner came down to {}.", money(softened)));
        }
        crate::month::talklog::note_deed_talk(s, bbl, "counter", Some(px), Some(ask), None);
        news(s, NewsItemKind::Info, format!("{}: owner held at {}.", rec.address, money(ask)));
        return msg("Owner held firm.");
    }
    if a.holds == Some(true) {
        crate::month::talklog::note_deed_talk(s, bbl, "counter", Some(px), Some(ask), None);
        news(s, NewsItemKind::Info, format!("{}: owner held at {}. Final.", rec.address, money(ask)));
        return msg("Owner held firm.");
    }
    if let Some(na) = s.approaches.get_mut(bbl) { na.lastBid = Some(JsNum(px)); }
    let (cold, _) = shut_door_with_owner(s, p, bbl, max(0.0, cut - 0.12) * 2.4);
    crate::month::talklog::note_deed_talk(s, bbl, "shut", Some(px), None, Some(cold));
    let shut_for = cold - month;
    news(s, if shut_for > 18.0 { NewsItemKind::Warn } else { NewsItemKind::Info },
        format!("{}: owner ended talks{}", rec.address, if shut_for > 18.0 { " for 18+ months." } else { " for now." }));
    msg("They walked.")
}

// ---------------------------------------------------------------------------------------------- approaching an owner

/// actions.ts ownerRoom: how far over its lowest an owner opens.
fn owner_room(unadvised: f64) -> f64 { T::OWNER_ROOM * (1.0 + clamp01(unadvised)) }
/// How long an owner's no stands before it is worth asking again, months.
const NO_M: f64 = 12.0;
/// Bids an owner reads after saying it is not selling, and those one who asked for a bid reads, before it stops answering.
const UNASKED_BIDS: f64 = 2.0;
const ASKED_BIDS: f64 = 3.0;
fn owner_ix(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
fn approach(q: f64, refused: bool) -> Approach {
    serde_json::from_value(serde_json::json!({ "q": q, "refused": refused })).expect("an approach")
}

/// What a building was thought worth, and to earn, before its owner opened the books: the page says why its figures moved.
fn estimate_of(s: &mut GameState, p: &P, rec: &ParcelRecord, bbl: &str) -> Option<ApproachEst> {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) || crate::month::dealview::disclosed(s, bbl) { return None; }
    let v = crate::month::planning::market_appraisal(s, p, rec, bbl, Some(crate::month::flats::grade_of(s, rec)));
    let noi = crate::month::screens::in_place(s, rec, bbl, v)["noi"].as_f64()?;
    v.is_finite().then(|| ApproachEst { v: JsNum(round(v)), noi: JsNum(round(noi)) })
}

/// actions.ts approachOwner: you ring the owner of a building nobody lists. It says no, names an ask, or asks for a bid, from
/// its own position (month/stance.rs), the one a competitor's call meets.
fn approach_owner(s: &mut GameState, p: &P, bbl: &str) -> Outcome {
    let rec = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, bbl) };
    let Some(rec) = rec else { return Outcome::err("Unknown parcel.") };
    if s.holdings.get(bbl).is_some() { return Outcome::err("You own it."); }
    if s.listings.iter().any(|l| l.bbl == bbl) { return Outcome::err("Already listed. See the Market tab."); }
    if let Some(who) = crate::month::portfolios::sells_for(s, bbl).filter(|_| owner_ix(s, bbl).is_none()) { return Outcome::err(format!("{} has it for sale in a package. See the Market tab.", crate::month::talks::cap(who))); }
    if let Some(j) = s.cityJobs.iter().flatten().find(|j| j.bbl == bbl && j.orphaned != Some(true)) {
        let who = j.firmId.as_deref().and_then(|id| s.rivals.iter().find(|r| r.id == id)).map_or("Another owner", |r| r.name.as_str());
        return Outcome::err(format!("{who} is {}. Not for sale until the work is done, due {}.", if j.shell.is_some() { "converting the building" } else { "building here" }, crate::month::econ::month_label(j.deliverM.0)));
    }
    if let Some(pl) = crate::month::firmreview::under_contract(s, bbl) { return Outcome::err(crate::month::firmreview::contract_answer(s, pl)); }
    if let Some(why) = crate::month::takeovers::sold_answer(s, bbl) { return Outcome::err(why); }
    let month = s.month.0;
    // you left, and its price still stands: the talks open again as you left them
    if let Some(a) = s.approaches.get(bbl).filter(|a| a.left == Some(true)).cloned() {
        // (a price past its date, or the price of an owner that has since sold, is nobody's: this is a first call)
        let sold = s.lastTradeM.as_ref().and_then(|t| t.get(bbl)).is_some_and(|m| a.endM.is_some_and(|e| m.0 > e.0));
        if sold || month > brokercalls::approach_last_m(&a) { s.approaches.remove(bbl); return approach_owner(s, p, bbl); }
        s.approaches.set(bbl, Approach { refused: false, left: None, endM: None, ..a.clone() });
        let ret = match a.ask { Some(x) => serde_json::json!({ "ask": x.0 }), None => serde_json::json!({ "blind": true }) };
        return Outcome { ret: Some(ret), ..Outcome::default() };
    }
    // (in a save from before, an owner that isn't looking to sell had said no and kept its price back: it answers today)
    if let Some(prior) = s.approaches.get(bbl).filter(|a| !(a.refused && stance::Why::was_flat_no(a.no.as_deref()))) {
        // (an owner that named a day is held to it: saves from before had the day twice)
        let shut = match prior.coldUntilM.filter(|_| prior.refused) { Some(c) => prior.callM.filter(|_| prior.no.is_some()).map_or(c.0, |d| min(c.0, d.0)), None => prior.q.0 + 6.0 };
        if month < shut {
            let yrs = (shut - month) / 12.0;
            if let (true, Some(said)) = (prior.refused && prior.no.is_some(), prior.say.as_ref()) {
                // (the later day is in its own words: two in one answer read as a contradiction)
                if prior.callM.is_some_and(|d| d.0 > shut) { return Outcome::err(format!("The owner already said no: \"{said}\" You can send an offer now.")); }
                return Outcome::err(format!("The owner already said no: \"{said}\" You can ask again from {}, or send an offer now.", crate::month::econ::month_label(shut)));
            }
            return Outcome::err(if prior.refused {
                if yrs > 1.5 { "That conversation ended badly and they have not forgotten it. This one is shut for years, not months." } else { "You knocked recently, and the owner hasn't changed their mind." }
            } else if prior.ask.is_none() { "They are already waiting for your offer, not another call." }
            else { "You already have their price, and it still stands." });
        }
    }
    // TS answers on a clone, which carries no noted reserves (GameState.monthReserve)
    s.monthReserve = None;
    let seen = s.approaches.get(bbl).filter(|a| a.roll.is_some() || a.occ.is_some()).cloned();
    let est = estimate_of(s, p, &rec, bbl);
    let pressure = crate::month::deskcalls::assemblage_pressure(s, bbl, None);
    let owner = owner_ix(s, bbl);
    let held = { let mut sn = lots::TownSnap::new(s, p); owners::holder_of(s, p, &mut sn, bbl) };
    if let Some(h) = held.as_ref().filter(|h| brokercalls::is_cold(s, &h.id)) {
        let until = s.holderRel.as_ref().and_then(|m| m.get(&h.id)).and_then(|r| r.coldUntilM).map_or(0.0, |v| v.0);
        let yrs = (until - month) / 12.0;
        return Outcome::err(if yrs > 1.5 {
            format!("{} will not take your call. Whatever happened between you, they own more than this one building and they have not forgotten it.", h.name)
        } else { format!("{} are not taking your call at the moment.", h.name) });
    }
    let mk = crate::month::land::market_of(&s.econ);
    let paper = owner.is_none() && held.as_ref().is_some_and(|h| h.kind != SellerKind::Lender) && rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
    if paper {
        s.approaches.set(bbl, approach(month, false));
        crate::month::leasingmonth::stamp_approach(s, &rec, bbl);
    }
    let paper_a = if paper { s.approaches.get(bbl).cloned() } else { None };
    let vacant = rec.class == AssetClass::Land && !(rec.bldgArea.0 > 0.0) && owner.is_none() && !crate::month::deskcalls::is_civic_land(s, bbl);
    let grade = crate::month::flats::grade_of(s, &rec);
    let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
    let st = match (owner, held.as_ref().filter(|h| h.kind != SellerKind::Lender)) {
        (Some(i), _) => crate::month::maturities::Town::new(s, p).read(s, |lp, recs, lot_for| {
            let v = max(1.0, crate::month::value::asset_value(lp, &rec, &s.econ, grade, None));
            let lot = lot_for(&rec);
            let t = crate::month::seller::seller_terms(s, lp, recs, &s.rivals[i], &rec, bbl, v, SaleWhy::Voluntary, Some(grade), lot.as_ref());
            Some(stance::firm(s, lp, &s.rivals[i], &rec, bbl, t.reserve, t.read))
        }),
        (None, Some(h)) if paper => crate::month::holderfloor::holder_view(s, &lp, &rec, bbl, Some(&h.id)).and_then(|(view, v)| {
            let mut sn = lots::TownSnap::new(s, p);
            let f = crate::month::holderfloor::holder_floor(s, p, &mut sn, &lp, h, &rec, bbl, &view, v, None)?;
            Some(stance::private(s, p, h, &rec, bbl, f.f, v, Some(&f), Some(view.income_pre())))
        }),
        (None, Some(h)) if vacant => {
            let read = crate::month::maturities::Town::new(s, p).read(s, |lp, recs, lot_for| crate::month::deskcalls::lot_worth(s, lp, recs, &rec, h, lot_for(&rec).as_ref()));
            Some(stance::private(s, p, h, &rec, bbl, read, crate::month::value::asset_value(&lp, &rec, &s.econ, crate::month::holding::initial_condition(&rec), None), None, None))
        }
        // nobody with a price: a lender sells what it takes back on the open market, and City Hall by its own process
        _ => None,
    };
    let number = st.map_or(0.0, |st| stance::number(st.lowest, pressure));
    let Some(st) = st.filter(|st| !st.why.refuses() && number > 0.0) else {
        let say = st.map_or_else(|| "It isn't for sale.".to_string(), |st| stance::says(&st, held.as_ref().filter(|_| owner.is_none()), false));
        // (what it showed you before is no less known for a no today)
        let mut a = seen.map_or_else(|| approach(month, true), |x| Approach { roll: x.roll, occ: x.occ, cond: x.cond, condIdx: x.condIdx, resRentPsf: x.resRentPsf, est: x.est, seenM: Some(x.seenM.unwrap_or(x.q)), ..approach(month, true) });
        // it takes the next call when it said it would, or in a year where that is sooner: nothing is lost by asking early
        a.coldUntilM = Some(JsNum(min(month + NO_M, st.and_then(|st| st.call_m).unwrap_or(f64::INFINITY))));
        a.no = st.map(|st| st.why.as_str().to_string());
        a.callM = st.and_then(|st| st.call_m).map(JsNum);
        a.reserve = st.filter(|_| number > 0.0).map(|_| JsNum(number));
        if a.reserve.is_none() { a.no = None; }
        a.say = Some(say.clone());
        s.approaches.set(bbl, a);
        crate::month::talklog::note_deed_talk(s, bbl, "no", None, None, None);
        let who = owner.map(|i| s.rivals[i].name.clone()).or_else(|| held.as_ref().map(|h| h.name.clone())).unwrap_or_else(|| "the owner".into());
        news(s, NewsItemKind::Info, format!("{}: {who} is not selling. \"{say}\"", rec.address));
        return Outcome { ret: Some(serde_json::json!({ "refused": true })), ..Outcome::default() };
    };
    // a firm's opinion of value is as old as its own mark, and it always has one
    let (unadvised, quotes) = match (owner, held.as_ref()) {
        (Some(i), _) => stance::advice(s.rivals[i].marks.as_ref().and_then(|x| x.get(bbl)).map_or(month % 12.0, |x| max(0.0, month - x.m.0))),
        (None, Some(h)) => stance::advice(stance::valued_m_ago(s, h, bbl)),
        _ => (1.0, false),
    };
    let (quotes, not_looking) = (st.why.quotes(quotes), st.why.not_looking());
    let who = owner.map(|i| s.rivals[i].name.clone()).or_else(|| held.as_ref().map(|h| h.name.clone())).unwrap_or_else(|| "the owner".into());
    // the record: the papers already pulled (the roll), stamped where there are none yet
    let mut a = paper_a.unwrap_or_else(|| approach(month, false));
    a.q = s.month; a.refused = false; a.est = est;
    a.mode = Some(if quotes { ApproachMode::Ask } else { ApproachMode::Offer });
    a.reserve = Some(JsNum(number));
    // (an owner who isn't looking to sell is not put out by a low counter: it wasn't asking for one)
    if owner.is_none() || not_looking { a.holds = Some(true); }
    if not_looking { a.no = Some(st.why.as_str().to_string()); }
    let say = stance::says(&st, held.as_ref().filter(|_| owner.is_none()), !quotes);
    a.say = Some(say.clone());
    if !quotes {
        s.approaches.set(bbl, a);
        crate::month::leasingmonth::stamp_approach(s, &rec, bbl);
        crate::month::talklog::note_deed_talk(s, bbl, "open", None, None, None);
        news(s, NewsItemKind::Info, format!("{}: {who} will take offers and names no price. \"{say}\" Open until {}.", rec.address, good_until(s)));
        return Outcome { ret: Some(serde_json::json!({ "blind": true })), ..Outcome::default() };
    }
    let asked = round(number * (1.0 + owner_room(unadvised)) / 1000.0) * 1000.0;
    a.ask = Some(JsNum(asked));
    s.approaches.set(bbl, a);
    crate::month::leasingmonth::stamp_approach(s, &rec, bbl);
    crate::month::talklog::note_deed_talk(s, bbl, "ask", None, Some(asked), None);
    news(s, NewsItemKind::Info, if not_looking { format!("{}: {who} is not looking to sell. \"{say}\" It would take {}, good until {}.", rec.address, money(asked), good_until(s)) }
        else { format!("{}: {who} asks {}. \"{say}\" Good until {}.", rec.address, money(asked), good_until(s)) });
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
            let offer = super::given(a, 1).map(|v| v.as_f64().unwrap_or(f64::NAN));
            lots::with_parcels(|p| counter_off_market(s, p, &bbl, offer))
        }
        _ => return None,
    })
}

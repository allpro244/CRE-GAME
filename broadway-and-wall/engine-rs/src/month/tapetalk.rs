//! THE TALKS ON THE TAPE, THEIR SHARED PIECES (firmDeals.ts, acquire.ts, propmarket.ts, rivals.ts, lenders.ts,
//! auction.ts; RUST_PORT_PLAN.md phase 3 item 6). What the month's review of the tape (reviewtape.rs) and the
//! firms' talks off it share: a side's standing offer (standing, postStanding), a firm's talk ended (endTalk), the
//! firm talks with an offer standing this month (firmTalksOn, standingTop), talks let go (pruneFirmNegs), how many
//! talks a team carries (talkRoom), the seller's last month (lastMonthOf), the listing's floor (listingReserve,
//! voluntaryAtReserve), the equity one closing takes (equityNeed), who owns a deed (sellerOf), the player's
//! contract (strikeDeal), the street's tie with a firm (tie), an REO's sale settled (settleReoSale,
//! settleReoSurplus), and a round on the cap and land tapes (noteRoundClosed, noteRoundFailed,
//! noteLandRoundFailed, beliefs.ts whyBelief). Each is the TypeScript function of the same name, line for line.
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use serde_json::Value;
use super::lots::{self, TownSnap};
use super::negotiation as N;
use super::tables as T;

pub(super) fn money(x: f64) -> String { super::demand::money(x) }
pub(super) fn news(s: &mut GameState, kind: &str, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js(kind).unwrap(), text, bbl: None, why: None, lease: None });
}

// ---------------------------------------------------------------- a talk's parties and offers

/// A party's kind (`k`).
pub fn party_k(v: &Value) -> &str {
    // (its last field, by name: asked of every talk in town many times a month)
    match v.as_object().and_then(|m| m.iter().next_back()) { Some((k, x)) if k == "k" => x.as_str(), _ => v.get("k").and_then(|x| x.as_str()) }.unwrap_or("")
}
/// A party's id, where it has one.
pub fn party_id(v: &Value) -> Option<&str> {
    match v.as_object().and_then(|m| m.iter().next()) { Some((k, x)) if k == "id" => x.as_str(), _ => v.get("id").and_then(|x| x.as_str()) }
}
/// negotiation.ts partyKey of a party.
pub fn party_key_of(v: &Value) -> String { N::party_key(party_k(v), party_id(v)) }
/// firmDeals.ts firmParty.
pub fn firm_party(id: &str) -> Value { serde_json::json!({ "k": "firm", "id": id }) }
/// negId of a firm's talk on a deed.
pub fn firm_neg_id(bbl: &str, firm: &str) -> String {
    let id = format!("{bbl}|firm:{firm}");
    debug_assert_eq!(id, N::neg_id(bbl, &N::party_key("firm", Some(firm))));
    id
}
/// negId of the player's talk on a deed.
pub fn player_neg_id(bbl: &str) -> String { N::neg_id(bbl, "player") }

pub fn by_buyer() -> NegOfferBy { NegOfferBy::from_js("buyer").unwrap() }
pub fn by_seller() -> NegOfferBy { NegOfferBy::from_js("seller").unwrap() }

/// negotiation.ts standing: the side's last offer.

pub fn neg<'a>(s: &'a GameState, id: &str) -> Option<&'a Negotiation> { s.negs.as_ref().and_then(|m| m.get(id)) }
pub fn neg_mut<'a>(s: &'a mut GameState, id: &str) -> Option<&'a mut Negotiation> { s.negs.as_mut().and_then(|m| m.get_mut(id)) }
/// rivals' place by id (firmDeals.ts rivalById).
pub fn rival_ix(s: &GameState, id: &str) -> Option<usize> { s.rivals.iter().position(|r| r.id == id) }

/// An open firm talk on a listing with a standing offer made in month `t`.
pub(super) fn current_firm_bid(n: &Negotiation, t: f64) -> bool {
    n.via == NegotiationVia::Listing && party_k(&n.buyer) == "firm" && n.state == NegotiationState::Open
        && standing(n, by_buyer()).is_some_and(|b| b.m.0 == t)
}

/// firmDeals.ts firmTalksOn: the open firm talks on a listing with a standing offer made this month, by id.
/// (The TypeScript reads them through TALKS_BY_DEED, an index of the same talks: a speed memo, checked by MEMO_CHECK.)
pub fn firm_talks_on(s: &GameState, bbl: &str) -> Vec<String> {
    let t = s.month.0;
    let mut out: Vec<String> = Vec::new();
    if let Some(negs) = s.negs.as_ref() {
        for (_, n) in negs.0.iter() {
            if n.bbl == bbl && current_firm_bid(n, t) { out.push(n.id.clone()); }
        }
    }
    out.sort();
    out
}

/// firmDeals.ts standingTop: the best standing offer a firm made on the deed this month, which firm, how many in talks.
pub fn standing_top(s: &GameState, bbl: &str) -> (f64, Option<String>, usize) {
    let xs = firm_talks_on(s, bbl);
    let (mut price, mut firm) = (0.0, None);
    for id in &xs {
        let n = neg(s, id).unwrap();
        let p = standing(n, by_buyer()).unwrap().price.0;
        if p > price { price = p; firm = party_id(&n.buyer).map(String::from); }
    }
    (price, firm, xs.len())
}

/// firmDeals.ts talkRoom: how many talks a firm's team can carry at once (Infinity for a builder with no team).
pub fn talk_room(s: &GameState, r: &Rival) -> f64 {
    let l = if r.builderProf.is_some() {
        // devTeam.ts teamFor's L
        if r.failedM.is_some() || r.retiredM.is_some() || super::mind::mind_of(s, r).build == BuildMode::None { None }
        else { match &r.devTeam { Some(t) => Some(t.L.0), None => super::room::dev_team_sized(s, r).map(|t| t.l) } }
    } else { Some(super::room::staff_l(s, r)) };
    match l { None => f64::INFINITY, Some(l) => (l * T::OFFERS_PER_LOOK * T::CHASE_M).ceil() }
}

/// acquire.ts lastMonthOf: the seller's last month on the listing.
pub fn last_month_of(s: &GameState, li: &Listing) -> f64 { max(s.month.0, li.expiresM.0 - 1.0) }
/// propmarket.ts listingReserve.
pub fn listing_reserve(li: &Listing) -> f64 { li.reserve.map_or(0.0, |v| v.0) }
/// The least a seller takes from you with nobody else bidding: its reserve, and never over what it asks. An ask is a round
/// figure and can stand under the reserve it was rounded from, and an owner that asked a price takes it.
pub fn sells_from(li: &Listing) -> f64 { min(listing_reserve(li), li.ask.0) }
/// propmarket.ts voluntaryAtReserve: a firm's voluntary listing whose ask stands at its reserve.
pub fn voluntary_at_reserve(li: &Listing) -> bool {
    let Some(res) = li.reserve.map(|v| v.0) else { return false };
    if li.sellerId.is_none() || li.reason.map(|r| r.as_str()) != Some("voluntary") { return false; }
    li.ask.0 <= max(res, round(res / 1000.0) * 1000.0)
}
/// Whether an owner nobody is forcing sells this building on a plan of its own (negotiation.rs ask_plan): it has a lowest
/// price, and no lender, court or fund's end sets the date.
pub fn sells_on_plan(li: &Listing, building: bool) -> bool {
    use ListingReason::*;
    building && li.distress != Some(true) && li.receiverFor.is_none() && li.halfBuilt.is_none() && listing_reserve(li) > 0.0
        && (matches!(li.reason, Some(Voluntary | Review | Rebalance | Retire | Divorce | Trust | Estate | NonCore | Buyout))
            // (a private owner selling ahead of its balloon, while there is time for a sale: listings.rs list_reviews_at)
            || li.reason == Some(Maturity) && li.sellerId.is_none())
}
/// A new listing's ask on its owner's plan, as far down it as the listing is old. `read`: what the owner believes the
/// market pays. `from`: the number it opens from, over its read where it paid more (anchored_ask).
pub fn ask_on_plan(li: &mut Listing, month: f64, read: f64, from: f64) {
    let f = listing_reserve(li);
    let (first, last) = (N::ask_plan(f, max(read, from)).0, N::ask_plan(f, read).1);
    li.read = Some(JsNum(round(read)));
    li.ask = JsNum(N::ask_at(max(first, last), last, li.listedM.0, max(li.listedM.0, li.expiresM.0 - 1.0), month));
}
/// What holding out is worth to a seller on its plan, in `month`; None for a seller without one.
pub fn holds_out_for(li: &Listing, building: bool, month: f64) -> Option<f64> {
    sells_on_plan(li, building).then(|| N::holding_out(listing_reserve(li), li.read.map_or(li.ask.0, |v| v.0), li.expiresM.0 - 1.0 - month))
}
/// The price the seller comes down to by its last month: the end of its plan, or its own read where it has none.
pub fn comes_down_to(li: &Listing, building: bool) -> f64 {
    let read = li.read.map_or(li.ask.0, |v| v.0);
    if sells_on_plan(li, building) { N::ask_plan(listing_reserve(li), read).1 } else { read }
}
/// propmarket.ts equityNeed on a view already struck (answerTape's acceptOf reads the room's view, struck at the
/// ask, where it has one; the firms' `equity_need` strikes chequeView at the price where it has none).
pub fn equity_need_on(s: &GameState, debt_a: f64, debt_cap: f64, r: &Rival, price: f64) -> f64 {
    super::room::equity_on(s, price, min(debt_a, super::room::borrows(s, r).on_new(price)), debt_cap)
}

/// rivals.ts tie: the street's record with a firm, touched this month.
pub fn tie<'a>(s: &'a mut GameState, firm: &str) -> &'a mut StreetTie {
    let month = s.month;
    let st = s.street.get_or_insert_with(JsMap::new);
    if st.get(firm).is_none() { st.set(firm, StreetTie { deals: JsNum(0.0), beats: JsNum(0.0), insults: JsNum(0.0), lastM: month }); }
    let t = st.get_mut(firm).unwrap();
    t.lastM = month;
    t
}

// ---------------------------------------------------------------- who sells

/// acquire.ts SELLER_TEXT's labels (sellerText(k).label).
pub fn seller_label(k: SellerKind) -> &'static str { T::get(T::SELLER_TEXT, k.as_str()).unwrap()[0] }
/// ownership.ts firmSellerKind.
fn firm_seller_kind(r: &Rival) -> SellerKind {
    match super::mind::source_of(r).as_str() { "family_office" => SellerKind::Local, "developer_owner" | "merchant_builder" => SellerKind::Developer, _ => SellerKind::Institution }
}
/// acquire.ts anonymousOwner.
fn anonymous_owner(rec: Option<&ParcelRecord>, month: f64, r: f64) -> SellerKind {
    use SellerKind::*;
    let Some(rec) = rec.filter(|x| x.bldgArea.0 != 0.0 && !x.bldgArea.0.is_nan()) else { return if r < 0.4 { Local } else if r < 0.75 { Partnership } else { Developer } };
    let a = rec.bldgArea.0;
    if a >= 150_000.0 { return Institution; }
    if a >= 60_000.0 || (a >= 25_000.0 && rec.demandScore.0 >= 70.0) { return if r < 0.7 { Institution } else { Partnership }; }
    let yb = if rec.yearBuilt.0 != 0.0 && !rec.yearBuilt.0.is_nan() { rec.yearBuilt.0 } else { T::START_YEAR };
    let age = T::START_YEAR + (month / 12.0).floor() - yb;
    if age <= 15.0 { return if r < 0.65 { Developer } else { Partnership }; }
    if age >= 55.0 && rec.lotArea.0 <= 6_000.0 { return if r < 0.62 { Local } else { Estate }; }
    if r < 0.34 { Local } else if r < 0.6 { Partnership } else if r < 0.82 { Estate } else { Institution }
}
/// acquire.ts sellerOf: who owns this building (kind, name).
pub fn seller_of(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> (SellerKind, String) {
    let (k, name, _) = seller_of_full(s, p, snap, bbl);
    (k, name)
}
/// acquire.ts sellerOf, whole: (kind, name, the register's holder id where a named holder holds it).
pub fn seller_of_full(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> (SellerKind, String, Option<String>) {
    if let Some(ri) = crate::state::firm_of(&s.rivals, bbl) {
        let r = &s.rivals[ri];
        if r.failedM.is_some() { return (SellerKind::Lender, format!("the receiver for {}", r.name), None); }
        let li0 = s.listings.iter().find(|l| l.bbl == bbl);
        let loan = s.cityLoans.as_ref().and_then(|c| c.get(bbl));
        let short = match (li0, loan) { (Some(li), Some(l)) => l.obligorId == r.id && li.reserve.is_some_and(|v| v.0 < l.balance.0), _ => false };
        let stressed = r.stressMs.is_some_and(|v| v.0 > 4.0);
        return (if stressed || short { SellerKind::Lender } else { firm_seller_kind(r) }, r.name.clone(), None);
    }
    let li = s.listings.iter().find(|l| l.bbl == bbl);
    let mut h: i32 = 2166136261u32 as i32;
    for ch in bbl.encode_utf16() { h ^= ch as i32; h = crate::jsnum::imul(h, 16777619); }
    let r = ((h as u32) % 1000) as f64 / 1000.0;
    if let Some(li) = li {
        if li.distress == Some(true) && (li.reason.map(|x| x.as_str()) == Some("receiver") || li.receiverFor.as_deref().is_some_and(|x| !x.is_empty()) || li.loanBasis.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan())) {
            return (SellerKind::Lender, super::portfolios::wound_up(li).unwrap_or(seller_label(SellerKind::Lender)).into(), None);
        }
    }
    if let Some(held) = super::owners::holder_of(s, p, snap, bbl) { return (held.kind, held.name, Some(held.id)); }
    let rec = lots::resolve_rec(p, s, snap, bbl);
    let kind = anonymous_owner(rec.as_ref(), s.month.0, r);
    (kind, seller_label(kind).into(), None)
}

// ---------------------------------------------------------------- the player's contract

/// acquire.ts strikeDeal (a listed deal): a price under contract with hard earnest money. Err with the reason.
pub fn strike_deal(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, px: f64, kind: SellerKind, name: &str, address: &str) -> Result<(), String> {
    strike_deal_opts(s, p, bbl, px, kind, name, address, false)
}
pub fn fund_told(why: &str) -> String { format!("{why} Pay part of it yourself, or offer less.") }
/// strikeDeal with `opts.offMarket`: an off-market handshake needs the approach it came from, not a listing, and its
/// talk says so.
#[allow(clippy::too_many_arguments)]
pub fn strike_deal_opts(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, px: f64, kind: SellerKind, name: &str, address: &str, off_market: bool) -> Result<(), String> {
    let gone = if off_market { s.approaches.get(bbl).is_none() } else { !s.listings.iter().any(|l| l.bbl == bbl) };
    if gone {
        if s.talks.as_ref().and_then(|t| t.get(bbl)).is_some_and(|t| t.agreed != Some(true)) {
            let t = s.talks.as_mut().unwrap();
            t.remove(bbl);
            if t.is_empty() { s.talks = None; }
        }
        return Err(format!("{address} is no longer on the market."));
    }
    let dep = round(px * T::PSA_DEPOSIT_PCT);
    let mut snap = TownSnap::new(s, p);
    let mut dv = super::streetmonth::DeskViews::new(p);
    let (cash, line, total) = super::credit::spendable(s, &mut dv, p, &mut snap, true);
    // THE BUYER PAYS THE DEPOSIT: the fund its share of a deal it is set to buy, where it has the money, and you the rest.
    let split = super::buy::fund_split_of(s, p, bbl, px);
    if let Some(why) = super::buy::fund_cannot(s, p, bbl, px, split) { return Err(fund_told(&why)); }
    let fund_part = match s.fund.as_ref().and_then(|f| f.val()) {
        Some(f) if split > 0.0 && max(0.0, f.cash.0) + max(0.0, f.uncalled.0) >= round(dep * split) => round(dep * split),
        _ => 0.0,
    };
    let own = dep - fund_part;
    if total < own {
        let fm = super::talks::fmt_m;
        return Err(format!("The deposit on {} is {}. You can spend {} ({} in cash, {} on the line of credit).", fm(px), fm(own), fm(total), fm(cash), fm(line)));
    }
    if own > 0.0 { super::credit::fund_and_book(s, &mut dv, p, &mut snap, own, "bought", true, None); }
    if fund_part > 0.0 {
        super::signing::vehicle_pay(s, fund_part, "escrow");
        super::fund::log_books_fund(s, "bought", fund_part);
    }
    let prev = s.talks.as_ref().and_then(|t| t.get(bbl)).cloned();
    let a0 = neg(s, &player_neg_id(bbl)).map_or(f64::NAN, |n| n.A0.0);
    let truthy = |x: f64| x != 0.0 && !x.is_nan();
    let ask0 = if truthy(a0) { a0 } else {
        let ask = s.listings.iter().find(|l| l.bbl == bbl).map_or(f64::NAN, |l| l.ask.0);
        if truthy(ask) { ask } else { let th = prev.as_ref().map_or(f64::NAN, |t| t.theirPrice.0); if truthy(th) { th } else { 0.0 } }
    };
    let key = super::comps::seller_key_of(s, p, bbl);
    super::comps::note_concession(s, &key, ask0, px);
    let month = s.month.0;
    let due = super::econ::month_label(month + T::CLOSE_WINDOW_M - 1.0);
    let fm = super::talks::fmt_m;
    let t = Talks {
        bbl: bbl.to_string(), sellerKind: kind, sellerName: name.to_string(), yourPrice: JsNum(px), theirPrice: JsNum(px),
        round: prev.as_ref().map_or(JsNum(1.0), |t| t.round), maxRounds: prev.as_ref().map_or(JsNum(1.0), |t| t.maxRounds),
        openedM: prev.as_ref().map_or(s.month, |t| t.openedM), r#final: None, stalls: None,
        note: format!("Agreed at {} with {name}{} The {} deposit is paid and non-refundable. Arrange any loan and close by {due}, or the seller keeps the deposit.",
            fm(px), if name.ends_with('.') { "" } else { "." }, fm(dep)),
        agreed: Some(true), agreedPrice: Some(JsNum(px)), closeByM: Some(JsNum(month + T::CLOSE_WINDOW_M)), deposit: Some(JsNum(dep)), fundDeposit: (fund_part > 0.0).then_some(JsNum(fund_part)), offMarket: if off_market { Some(true) } else { None },
        loans: Some(super::buy::loans_when_agreed(s, p, bbl, px)), asks: None,
        incomeThen: super::buy::income_when_agreed(s, p, bbl, px),
    };
    s.talks.get_or_insert_with(JsMap::new).set(bbl, t);
    super::buy::call_parents(s, p);
    super::buy::pick_split(s, bbl, split);
    news(s, "deal", format!("Under contract at {address}: {} agreed with {name}, {} deposit paid. Balance due by {due}.", fm(px), fm(dep)));
    Ok(())
}

/// Both, as firmDeals.ts calls them on a sold listing.
pub fn settle_reo(s: &mut GameState, li: &Listing, price: f64) {
    super::portfolios::settle_reo_sale(s, &li.bbl, li.receiverFor.as_deref(), li.reoBook.map(|v| v.0), li.reoLoss.map(|v| v.0), li.reoShare.map(|v| v.0), price);
    super::portfolios::settle_reo_surplus(s, &li.bbl, li.reoSurplus.as_ref(), price);
}

// ---------------------------------------------------------------- a round on the tapes

/// A bid as the tapes read it: its firm, its bid, its debt rate and leverage, its plan kind ("" for none).
#[derive(Clone, Debug)]
pub struct TapeBid { pub r: usize, pub bid: f64, pub rd: f64, pub w: f64, pub kind: &'static str }

/// beliefs.ts whyBelief: what a firm believed of a class's rent when it priced (an event once a quarter).
pub fn why_belief(s: &mut GameState, r: Option<usize>, k: &str) -> f64 {
    let (id, name) = match r { Some(i) => (s.rivals[i].id.clone(), Some(s.rivals[i].name.clone())), None => ("street".to_string(), None) };
    let q = (s.month.0 / 3.0).floor();
    let key = format!("belief:{id}:{k}:{}", number_to_string(q));
    let has_r = r.is_some();
    super::why::why_once(s, &key, |s| {
        let bs = s.beliefs.as_ref();
        let b = bs.and_then(|b| b.get(&id)).and_then(|a| a.c.get(k)).or_else(|| bs.and_then(|b| b.get("street")).and_then(|a| a.c.get(k))).cloned()
            .unwrap_or_else(|| super::beliefs::from_survey(s, k));
        let who = name.clone().unwrap_or_else(|| "Local builders".into());
        let shop = if has_r { super::beliefs::shop_of(s, &id) } else { String::new() };
        let mut from: Vec<String> = Vec::new();
        if b.nC.0 > 0.0 {
            let ix = shop.get(1..).and_then(|x| if x.is_empty() { None } else { x.parse::<f64>().ok() }).filter(|v| *v != 0.0).unwrap_or(0.0);
            from.push(format!("{} lease{} through {} this quarter", number_to_string(b.nC.0), if b.nC.0 == 1.0 { "" } else { "s" }, super::listings::house_broker_name(s, ix)));
        }
        if b.ownSf.0 > 0.0 { from.push(format!("its own {}k sf", number_to_string(round(b.ownSf.0 / 1000.0)))); }
        from.push(format!("a survey {} months old", number_to_string(b.lagM.0)));
        let n = b.seen.len();
        let trail = if n >= 2 { crate::fmath::pow(b.seen[n - 1].0 / b.seen[n.saturating_sub(5)].0, 1.0 / min(4.0, (n - 1) as f64) * 4.0) - 1.0 } else { 0.0 };
        let mut nm = JsMap::new();
        nm.set("g", JsNum(fixed(b.g.0 * 100.0, 2)));
        nm.set("vac", JsNum(fixed(b.vac.0 * 100.0, 2)));
        nm.set("dgYr", JsNum(fixed(b.dg.0 * 1200.0, 2)));
        nm.set("cap", JsNum(fixed(b.cap.0, 2)));
        nm.set("comps", b.nC);
        nm.set("lagM", b.lagM);
        super::why::Ev { a: Some(WhyEventA::Rival), aid: Some(id.clone()), name: Some(who.clone()), n: Some(nm),
            ..super::why::Ev::new("belief.rent", format!("{who} assumed {}% real {} rent growth ({}% over the last year) and {}% vacancy, based on {}",
                to_fixed(b.g.0 * 100.0, 1), T::get(T::CAP_CLASS_WORD, k).unwrap_or(k), to_fixed(trail * 100.0, 1), to_fixed(b.vac.0 * 100.0, 1), from.join(", "))) }
    }, |_| Vec::new())
}

/// propmarket.ts noteRoundClosed: who was in the room and what the winner paid for its debt, on the trade's print.
pub fn note_round_closed(s: &mut GameState, bbl: &str, bids: &[TapeBid], n: f64, ask_cap: Option<f64>) {
    let month = s.month.0;
    let Some(p) = s.capTape.as_mut().and_then(|t| t.last_mut()) else { return };
    if p.bbl != bbl || p.m.0 != month || p.kind != CapPrintKind::T { return; }
    let top = bids.first().cloned();
    if let Some(t) = &top { p.rd = Some(JsNum(fixed(t.rd * 100.0, 2))); }
    p.nb = Some(JsNum(n));
    if let Some(c) = ask_cap { p.ca = Some(JsNum(c)); }
    let (pk, pwhy, prd) = (p.k, p.why.map(|v| v.0), p.rd.map(|v| v.0));
    let Some(top) = top else { return };
    let Some(wid) = pwhy.filter(|w| *w != 0.0 && !w.is_nan()) else { return };
    let Some(ev) = s.why.as_mut().and_then(|l| l.ev.iter_mut().find(|e| e.id.0 == wid)) else { return };
    let nm = ev.n.get_or_insert_with(JsMap::new);
    nm.set("bidders", JsNum(bids.len() as f64));
    nm.set("debtRate", JsNum(prd.unwrap_or(0.0)));
    nm.set("ltv", JsNum(fixed(top.w, 2)));
    let next = bids.get(1).map_or(String::new(), |b| format!(", next {}", money(b.bid)));
    ev.t += &format!(" · {} bid{}{next} · loan at {}%, {}% LTV", bids.len(), if bids.len() == 1 { "" } else { "s" }, to_fixed(top.rd * 100.0, 1), number_to_string(round(top.w * 100.0)));
    if ev.c.is_none() { ev.c = Some(Vec::new()); }
    let k = serde_json::to_value(pk).unwrap();
    let bel = why_belief(s, Some(top.r), k.as_str().unwrap());
    if let Some(ev) = s.why.as_mut().and_then(|l| l.ev.iter_mut().find(|e| e.id.0 == wid)) { ev.c.get_or_insert_with(Vec::new).push(JsNum(bel)); }
}

/// The listing's reason is forced (not voluntary).
fn forced(li: &Listing) -> bool { li.reason.is_some_and(|r| r.as_str() != "voluntary") }

/// The best income bid of a failed round, whose price prints with the ask's.
fn failed_top(bids: &[TapeBid]) -> Option<&TapeBid> { bids.iter().find(|b| b.kind.is_empty() || super::tape::income_plan(b.kind)) }
/// What noteRoundFailed reads before it writes: the caps the best income bid and the ask imply (None: no print). Nothing
/// a failed round writes (the cap tape, its index, the bids that never came) is read here.
pub(super) fn failed_round_caps(s: &GameState, lp: &super::value::LandPx, rec: &ParcelRecord, li: &Listing, bids: &[TapeBid], view: Option<&super::dealview::DealView>) -> Option<(f64, f64)> {
    if !matches!(rec.class.as_str(), "office" | "retail" | "multifamily" | "industrial") { return None; }
    let (v, top) = (view?, failed_top(bids)?);
    let at = super::tape::cap_reader(s, lp, rec, &li.bbl, v.cond, Some(v.cond_idx), None)?;
    at.at(top.bid).zip(at.at(li.ask.0))
}
/// propmarket.ts noteRoundFailed: the best income bid and the ask met halfway, at half weight, on the cap tape.
#[allow(clippy::too_many_arguments)]
pub fn note_round_failed(s: &mut GameState, rec: &ParcelRecord, li: &Listing, bids: &[TapeBid], n: f64, view: Option<&super::dealview::DealView>) {
    let mk = super::land::market_of(&s.econ);
    let caps = failed_round_caps(s, &super::value::LandPx::new(&s.econ, mk.as_ref()), rec, li, bids, view);
    note_failed_round(s, rec, li, bids, n, view, caps);
}
/// note_round_failed's writes, on the caps already read (failed_round_caps).
#[allow(clippy::too_many_arguments)]
pub(super) fn note_failed_round(s: &mut GameState, rec: &ParcelRecord, li: &Listing, bids: &[TapeBid], n: f64, view: Option<&super::dealview::DealView>, caps: Option<(f64, f64)>) {
    let k = rec.class.as_str();
    if !matches!(k, "office" | "retail" | "multifamily" | "industrial") { return; }
    let Some(v) = view else { return };
    if bids.is_empty() {
        if let Some(rd) = s.econ.capRead.as_mut().and_then(|c| c.get_mut(k)) { rd.noBid = JsNum(rd.noBid.0 + 1.0); }
        return;
    }
    let (Some(top), Some((cb, ca))) = (failed_top(bids), caps) else { return };
    let c = fixed((cb + ca) / 2.0, 3);
    let x = super::tape::features(s, rec, v.cond, Some(v.cond_idx));
    super::tape::push_print(s, CapPrint {
        m: s.month, k: serde_json::from_value(serde_json::json!(k)).unwrap(), bbl: li.bbl.clone(), kind: CapPrintKind::from_js("b").unwrap(), c: JsNum(c), ca: Some(JsNum(ca)), x,
        w: JsNum(0.5), rd: Some(JsNum(fixed(top.rd * 100.0, 2))), nb: Some(JsNum(n)), why: None,
        f: if forced(li) { Some(JsNum(1.0)) } else { None },
        lp: if v.loc_prem != 0.0 { Some(JsNum(fixed(v.loc_prem, 3))) } else { None },
    });
}

/// propmarket.ts noteLandRoundFailed: a land round that did not close, the best bid and the ask met halfway.
pub fn note_land_round_failed(s: &mut GameState, rec: &ParcelRecord, li: &Listing, bids: &[TapeBid]) {
    if let Some(l) = failed_land_level(s, rec, li, bids) { note_failed_land(s, rec, l); }
}
/// What noteLandRoundFailed reads before it writes: the land level the round implies (None: no print). Nothing a failed
/// round writes is read here.
pub(super) fn failed_land_level(s: &GameState, rec: &ParcelRecord, li: &Listing, bids: &[TapeBid]) -> Option<f64> {
    let top = bids.first()?;
    if li.distress == Some(true) || forced(li) { return None; }
    super::tape::implied_land_level(s, rec, (top.bid + li.ask.0) / 2.0)
}
/// note_land_round_failed's write, on the level already read (failed_land_level).
pub(super) fn note_failed_land(s: &mut GameState, rec: &ParcelRecord, level: f64) {
    super::tape::push_land_print(s, GameStateLandTapeItem { m: s.month, L: JsNum(level), w: JsNum(0.5), kind: CapPrintKind::from_js("b").unwrap(), x: Some(super::tape::land_x(rec)), d: None, r: None });
}

// The firms session's (offtape.rs): one copy of each, called from here.
pub use super::offtape::{Accept, settle, post_standing, end_talk, prune_firm_negs, equity_need, standing};

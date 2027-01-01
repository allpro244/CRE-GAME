//! THE PLAYER'S LISTINGS AND SALES (actions.ts tickSales and what it calls; RUST_PORT_PLAN.md phase 3).
//!
//! So far: the holdout. An assembler that owns lots around your deed prices the site your deed completes
//! (actions.ts holdoutAssembler, assemblageGain).
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::lots::{self, TownSnap};
use super::value::LandPx;
use super::tables as T;
use crate::jsnum::{max, min};

/// `adjacency?.[bbl] ?? []` (state::ADJACENCY; none when the city has none, as TS's null).
pub fn neighbours(bbl: &str) -> Vec<String> {
    crate::state::ADJACENCY.with(|a| a.borrow().as_ref().and_then(|m| m.get(bbl)).cloned().unwrap_or_default())
}

/// actions.ts assemblageGain: the block with the holdout in it, cleared, on the firm's own plans, less the
/// demolition of every building on it, less its own number as owner on each lot it already holds there.
pub fn assemblage_gain(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, ri: usize, rec: &ParcelRecord) -> f64 {
    let nbrs = neighbours(&rec.bbl);
    let mut lot = rec.lotArea.0;
    let mut demo = if rec.bldgArea.0 > 0.0 { super::value::wreck_cost(rec.bldgArea.0, s.econ.costIdx.0) } else { 0.0 };
    // the lots it holds there, and each building's view at the market's appraisal (read first: plans.ts
    // planValues builds it when handed none, and the player's own deed reads the state mutably)
    let mut held_lots: Vec<(String, ParcelRecord, Option<super::dealview::DealView>)> = Vec::new();
    let bbls = s.rivals[ri].bbls.clone();
    for b in &bbls {
        if !nbrs.contains(b) { continue; }
        let Some(pr) = lots::resolve_rec(p, s, snap, b) else { continue };
        let v = super::firmdeals::default_view(s, p, &pr, false);
        held_lots.push((b.clone(), pr, v));
    }
    let st: &GameState = s;
    let r = &st.rivals[ri];
    let m = super::land::market_of(&st.econ);
    let lp = LandPx::new(&st.econ, m.as_ref());
    let snap_c = std::cell::RefCell::new(&mut *snap);
    let recs = |b: &str| lots::resolve_rec(p, st, &mut **snap_c.borrow_mut(), b);
    let mut held = 0.0;
    for (b, pr, v) in &held_lots {
        lot += pr.lotArea.0;
        if pr.bldgArea.0 > 0.0 { demo += super::value::wreck_cost(pr.bldgArea.0, st.econ.costIdx.0); }
        let o = super::firmplans::PlanOpts { owner: true, held_m: Some(super::seller::deed_held_m(st, r, b)), end_m: super::team::deed_end_m(st, r, b), exit_px: None, income: false };
        let lt = m.as_ref().and_then(|mk| super::firmplans::lot_of(st, pr, mk));
        held += super::firmplans::limit_of(st, &lp, &recs, r, pr, v.as_ref(), &o, lt.as_ref()).map_or(0.0, |l| l.max);
    }
    let mut block = rec.clone();
    block.class = AssetClass::Land;
    block.bldgArea = crate::state::JsNum(0.0);
    block.lotArea = crate::state::JsNum(lot);
    let lt = m.as_ref().and_then(|mk| super::firmplans::lot_of(st, &block, mk));
    let whole = super::firmplans::limit_of(st, &lp, &recs, r, &block, None, &super::firmplans::PlanOpts::default(), lt.as_ref()).map_or(0.0, |l| l.max);
    whole - demo - held
}

/// actions.ts holdoutAssembler: the living assembler (its plans assemble or redevelop) that owns a lot next to
/// yours and whose assemblage gain is largest (ties by id): (its index, the lots it owns there, the gain).
pub fn holdout_assembler(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, rec: &ParcelRecord, bbl: &str, skip: &[String]) -> Option<(usize, f64, f64)> {
    let nbrs = neighbours(bbl);
    // (a building without its land completes nobody's site)
    if nbrs.is_empty() || super::appraise::land_lease_of(s, bbl).is_some() { return None; }
    let mut best: Option<(usize, f64, f64)> = None;
    for ri in 0..s.rivals.len() {
        let r = &s.rivals[ri];
        if r.failedM.is_some() { continue; }
        if r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) || skip.contains(&r.id) { continue; }
        let plans = &super::mind::mind_of(s, r).r#box.plans;
        if !plans.iter().any(|k| matches!(k, PlanKind::Assemble | PlanKind::Redevelop)) { continue; }
        let n = s.rivals[ri].bbls.iter().filter(|b| nbrs.contains(b)).count() as f64;
        if n < 1.0 { continue; }
        let gain = assemblage_gain(s, p, snap, ri, rec);
        if !(gain > 0.0) { continue; }
        let better = match best { None => true, Some((bi, _, bg)) => gain > bg || (gain == bg && s.rivals[ri].id < s.rivals[bi].id) };
        if better { best = Some((ri, n, gain)); }
    }
    best
}

// ---------------------------------------------------------------- the quiet listing's offer

/// actions.ts StreetBid: a firm in the room for your sale (roomForYourSale).
#[derive(Clone, Debug)]
pub struct StreetBid { pub ri: usize, pub bid: f64, pub walk: f64, pub w: f64, pub afford: f64, pub plan: Option<String> }

/// actions.ts quietOffer's answer: the top bid, its price, the cover (its bid the cover's own answer), its
/// opening and first month, and the count of others in the room.
#[derive(Clone, Debug)]
pub struct QuietOffer { pub top: StreetBid, pub price: f64, pub cover: Option<StreetBid>, pub open: f64, pub t0: f64, pub rivals: f64 }

/// actions.ts ownReadOnListing: a firm's own read of what your listed building fetches, the ask when it has none.
pub fn own_read_on_listing(s: &GameState, lp: &LandPx, rec: &ParcelRecord, ask: f64, r: &Rival) -> f64 {
    let hd = s.holdings.get(&rec.bbl);
    let own = super::sellerread::own_read_of(s, lp, r, rec, &rec.bbl, ask, hd.map(|h| h.condition.as_str()), hd.and_then(|h| h.condIdx).map(|v| v.0), None);
    if own > 0.0 { own } else { ask }
}
/// actions.ts openingOnListing: the posted-price optimum against its read of your floor, never over the ask.
pub fn opening_on_listing(ask: f64, walk: f64, rho_f: f64) -> f64 {
    crate::jsnum::min(ask, super::negotiation::posted_opening(walk, crate::jsnum::min(ask, rho_f), super::tables::VALUATION_SD))
}

/// What a buyer spends to put an offer in writing: a lawyer's flat fee for a letter of intent, $680 on average [S~]
/// (ContractsCounsel, https://www.contractscounsel.com/b/letter-of-intent-cost, seen quoted in a search, not on the page;
/// its other pages say $550 to $980).
const OFFER_COST: f64 = 680.0;
/// What a seller who has to sell takes, under what the building would fetch: 27% less, the average for homes sold after a
/// foreclosure in Massachusetts, 1987 to 2009 (Campbell, Giglio and Pathak, "Forced Sales and House Prices", American
/// Economic Review, 2011).
const FORCED_OFF: f64 = 0.27;
/// The share of the town's recorded building sales whose seller had to sell.
fn forced_share(s: &GameState) -> f64 {
    let (mut n, mut f) = (0.0, 0.0);
    for c in s.comps.iter().flatten().filter(|c| c.cls != "land") { n += 1.0; if c.distress == Some(true) || c.forced == Some(true) { f += 1.0; } }
    if n > 0.0 { f / n } else { 0.0 }
}
/// Whether an offer is worth writing: what the firm would gain at that price, by the chance the seller takes it, against
/// what the letter costs. The seller's lowest price is the firm's own read of it (`rhat`, give or take `sigma`), or that
/// less FORCED_OFF where the seller has to sell, as often as sellers in this town do (`forced`). So low offers are made, and
/// hopeless ones are not: a firm with $51,000 to spend bid $36,000 for a building asking $2.35M, and stood as the best offer.
fn worth_writing(forced: f64, walk: f64, px: f64, ask: f64, rhat: f64, sigma: f64) -> bool {
    if px >= ask { return true; }
    if !(px > 0.0) { return false; }
    let taken = |r: f64| if sigma > 0.0 { super::mind::norm_cdf((crate::fmath::log(px) - crate::fmath::log(r)) / sigma) } else if px >= r { 1.0 } else { 0.0 };
    ((1.0 - forced) * taken(rhat) + forced * taken(rhat * (1.0 - FORCED_OFF))) * (walk - px) >= OFFER_COST
}

/// actions.ts quietOffer: each firm in the room answers your ask on its own line; the best answer from a firm
/// whose number you have not let go is the offer, pushed to the cover's number when both take the ask.
pub fn quiet_offer(s: &GameState, lp: &LandPx, classes: &[&str], rec: &ParcelRecord, sale: &HoldingSale, room: &[StreetBid]) -> Option<QuietOffer> {
    use super::negotiation as N;
    let (ask, t) = (sale.ask.0, s.month.0);
    let hz = super::firmdeals::class_hazard(s, classes, rec.class.as_str());
    let mut ids: Vec<&str> = Vec::new();
    for b in room { let id = s.rivals[b.ri].id.as_str(); if !ids.contains(&id) { ids.push(id); } }
    let rivals = crate::jsnum::max(0.0, ids.len() as f64 - 1.0);
    let (cr_c, cr_z) = super::firmdeals::concession_read(s, "player");
    let sigma = super::tables::VALUATION_SD * crate::jsnum::max(0.0, 1.0 - cr_z).sqrt();
    let forced = forced_share(s);
    struct Ans { b: StreetBid, b0: f64, t0: f64, px: f64, takes: bool }
    let mut answers: Vec<Ans> = Vec::new();
    for b in room {
        let r = &s.rivals[b.ri];
        let t0 = sale.firmT0.as_ref().and_then(|m| m.get(&r.id)).map_or(t, |v| v.0);
        let rho_f = own_read_on_listing(s, lp, rec, ask, r);
        let rhat = crate::jsnum::min(ask * crate::fmath::exp(-cr_c.unwrap_or(0.0)), rho_f);
        let bk = N::BuyerBook { w: b.walk, rho_f, b0: opening_on_listing(ask, b.walk, rho_f), t0, tb: super::firmdeals::chase_ends(s, r, t0), top: Some(b.walk), h: hz,
            rivals: if rivals > 0.0 { Some(rivals) } else { None }, seller: Some((rhat, sigma)), alt: None, fin: false, line: None };
        let (kind, price, _, _) = N::buyer_answer(&bk, t, ask, false);
        let px = match kind { "accept" => ask, "counter" => price, _ => 0.0 };
        if worth_writing(forced, b.walk, px, ask, rhat, sigma) { answers.push(Ans { b: b.clone(), b0: bk.b0, t0, px, takes: kind == "accept" }); }
    }
    let id_of = |a: &Ans| s.rivals[a.b.ri].id.clone();
    super::firmops::js_sort_by(&mut answers, |x, y| {
        let d = y.px - x.px; if d != 0.0 && !d.is_nan() { return d; }
        let d = y.b.walk - x.b.walk; if d != 0.0 && !d.is_nan() { return d; }
        if id_of(x) < id_of(y) { -1.0 } else { 1.0 }
    });
    // (a firm whose number you turned down is neither the offer nor the backup behind it)
    let mut open = answers.iter().filter(|x| sale.passed.as_ref().and_then(|m| m.get(&id_of(x))).map_or(0.0, |v| v.0) < x.px);
    let top = open.next()?;
    let cover = open.find(|x| id_of(x) != id_of(top));
    let price = match cover { Some(c) if top.takes && c.takes => crate::jsnum::max(ask, crate::jsnum::min(top.b.walk, c.b.bid)), _ => top.px };
    Some(QuietOffer { top: top.b.clone(), price: N::tick_down(price), cover: cover.map(|c| StreetBid { bid: N::tick_down(c.px), ..c.b.clone() }), open: top.b0, t0: top.t0, rivals })
}

// ---------------------------------------------------------------- the room, the call, the caller

use super::maturities::Town;

fn news(s: &mut GameState, kind: &str, text: String) {
    let q = s.month;
    s.news.insert(0, NewsItem { q, kind: NewsItemKind::from_js(kind).unwrap(), text, bbl: None, why: None, lease: None });
}
fn money(x: f64) -> String { super::demand::money(x) }
fn rng(s: &mut GameState) -> f64 { super::nation::draw(s, "sales") }
fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * rng(s) }
fn is_built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 }
/// types.ts raiseAlert for a sale: a card, and the news.
fn sale_alert(s: &mut GameState, title: String, body: String, detail: String) {
    let id = s.nextAlertId.map_or(1.0, |v| v.0);
    s.nextAlertId = Some(crate::state::JsNum(id + 1.0));
    let q = s.month;
    let text = format!("{title}. {body}");
    s.alerts.get_or_insert_with(Vec::new).push(Alert { id: crate::state::JsNum(id), q, kind: AlertKind::from_js("sale").unwrap(), tone: AlertTone::from_js("good").unwrap(),
        title, body, detail: Some(detail), bbl: None, why: None, stops: None });
    s.news.insert(0, NewsItem { q, kind: NewsItemKind::Event, text, bbl: None, why: None, lease: None });
    let alerts = s.alerts.as_mut().unwrap();
    if alerts.len() > 8 { let k = alerts.len() - 8; alerts.drain(..k); }
}

/// Whether a firm could close with you at this price, asked as your yes will ask it: on what the firm keeps back today, not
/// the figure it noted when its month opened (room::reserve_of), before its bills and its other business were done.
fn can_pay_you(s: &mut GameState, p: &JsMap<ParcelRecord>, ri: usize, rec: &ParcelRecord, price: f64) -> bool {
    let noted = s.monthReserve.take();
    let can = super::closing::sale_block(s, p, ri, rec, price, false).is_none();
    s.monthReserve = noted;
    can
}

/// actions.ts roomForYourSale: the street's round on your listed deed (the building round, or the land round),
/// each firm that could close at its bid, its walk-away the lower of its number and its purse. None for a leased fee.
pub fn room_for_your_sale(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, bbl: &str, campaign: bool) -> Option<Vec<StreetBid>> {
    let mut looks: super::bidround::Looks = s.rivals.iter().map(|r| r.looks.clone()).collect();
    let out = room_on(s, p, rec, bbl, campaign, Some(&mut looks))?;
    for (r, l) in s.rivals.iter_mut().zip(looks) { r.looks = l; }
    Some(out)
}
/// Who the deed was last bought from, and for how much.
fn sold_to_you(s: &GameState, bbl: &str) -> Option<(String, f64)> {
    let e = s.propertyLog.as_ref()?.get(bbl)?.iter().filter(|e| e.kind == PropertyEventKind::Trade).max_by(|a, b| a.m.0.total_cmp(&b.m.0))?;
    Some((e.otherParty.clone()?, e.amount?.0))
}
/// The room itself. `looks` None: every firm in town reads the listing, whatever its staff has left to look at this month.
fn room_on(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, bbl: &str, campaign: bool, looks: Option<&mut super::bidround::Looks>) -> Option<Vec<StreetBid>> {
    let h = s.holdings.get(bbl)?;
    let sale = h.sale.as_ref()?;
    if h.groundLeased == Some(true) { return None; }
    let li = super::bidround::RoundListing {
        bbl: bbl.to_string(), ask: sale.ask.0, reserve: sale.instructions.as_ref().and_then(|i| i.declineBelow).map(|v| v.0),
        listed_m: if campaign { None } else { Some(sale.listedM.0) }, cond: Some(h.condition.as_str()), cond_idx: h.condIdx.map(|v| v.0), tape: true,
        ..Default::default()
    };
    let bids = {
        let town = Town::new(s, p);
        town.read(s, |lp, recs, lot_for| {
            let lot = lot_for(rec);
            if is_built(rec) { super::bidround::bid_round(s, lp, recs, rec, &li, lot.as_ref(), looks).0 }
            else { super::bidround::land_bid_round(s, lp, recs, rec, &li, lot.as_ref(), looks).0 }
        })
    };
    let mut out = Vec::new();
    let sold = sold_to_you(s, bbl);
    for b in bids {
        // the firm that sold it took that price over the building: it is back when the building is worth as much to it
        if sold.as_ref().is_some_and(|(who, paid)| *who == s.rivals[b.r].name && b.max < *paid) { continue; }
        if !can_pay_you(s, p, b.r, rec, b.bid) { continue; }
        let afford = b.afford;
        out.push(StreetBid { ri: b.r, bid: b.bid, walk: crate::jsnum::max(b.bid, crate::jsnum::round(crate::jsnum::min(b.max, afford) / 1000.0) * 1000.0), w: b.uw.w, afford,
            plan: if b.plan.is_empty() { None } else { Some(b.plan) } });
    }
    Some(out)
}
/// What the first six firms in the room put in writing on a broker's listing: each and its price, one that finds
/// no letter worth writing left out.
fn written_bids<'a>(s: &GameState, rec: &ParcelRecord, ask: f64, floor: f64, room: &'a [StreetBid]) -> Vec<(&'a StreetBid, f64)> {
    let mk = super::land::market_of(&s.econ);
    let lp = LandPx::new(&s.econ, mk.as_ref());
    let forced = forced_share(s);
    room.iter().take(6).filter_map(|b| {
        let read = own_read_on_listing(s, &lp, rec, ask, &s.rivals[b.ri]);
        let opening = opening_on_listing(ask, b.walk, read);
        let price = crate::jsnum::min(b.bid, if b.walk >= floor && opening < floor { floor } else { opening });
        worth_writing(forced, b.walk, price, ask, crate::jsnum::min(ask, read), T::VALUATION_SD).then_some((b, price))
    }).collect()
}
/// Two buyers who would both pay the asking price bid each other up: the keener one to what the next would bid, as far as it
/// can pay, the way they answer a listing off market (quiet_offer).
fn over_ask(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, ask: f64, written: &mut [(&StreetBid, f64)]) {
    let mut at: Vec<usize> = (0..written.len()).filter(|&i| written[i].1 >= ask).collect();
    at.sort_by(|&a, &b| written[b].0.walk.total_cmp(&written[a].0.walk));
    let (Some(&top), Some(&next)) = (at.first(), at.get(1)) else { return };
    let px = super::negotiation::tick_down(min(written[top].0.walk, written[next].0.bid));
    if px > ask && can_pay_you(s, p, written[top].0.ri, rec, px) { written[top].1 = px; }
}
/// How long a broker shows a building before every buyer has had time to read it, months (six to eight weeks) [S~]. No bid
/// waits for it: it is what a fund's investors ask for before its manager may buy from them (note_offered).
pub(crate) const MARKETING_M: f64 = 2.0;
/// A BROKER'S ESTIMATE OF THE BEST BID: the month's bids at this ask (take_bids), asked today on the same purses and
/// letters, with every firm in town reading it, and nothing kept. On a deed already listed, your limits count, and so does
/// what the firms that let it go had offered.
pub fn best_bid_today(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, bbl: &str, ask: f64) -> f64 {
    if s.holdings.get(bbl).is_none() { return 0.0; }
    let due = s.month.0 + 1.0;
    // a firm's offer on another building of yours that runs out before the month's end leaves its money and people free
    let gone = |e: Option<JsNum>| e.is_some_and(|e| e.0 < due);
    let frees = |x: &HoldingSale| x.offer.as_ref().is_some_and(|o| o.contract != Some(true) && gone(Some(o.expiresM))) || x.bids.iter().flatten().any(|b| gone(b.expiresM));
    let others: Vec<(String, HoldingSale)> = s.holdings.0.iter().filter(|(b, _)| &**b != bbl).filter_map(|(b, h)| h.sale.as_ref().filter(|x| frees(x)).map(|x| (b.to_string(), x.clone()))).collect();
    for (b, _) in &others {
        let x = sale_mut(s, b);
        if x.offer.as_ref().is_some_and(|o| o.contract != Some(true) && gone(Some(o.expiresM))) { x.offer = None; }
        if let Some(bids) = x.bids.as_mut() { bids.retain(|b| !gone(b.expiresM)); }
    }
    // (on what each firm keeps back today, not the figure it noted when the month behind us opened)
    let noted = s.monthReserve.take();
    let h = s.holdings.get_mut(bbl).unwrap();
    let was = h.sale.take();
    let instructions = was.as_ref().and_then(|x| x.instructions.clone());
    let floor = instructions.as_ref().and_then(|i| i.declineBelow).map_or(0.0, |v| v.0);
    h.sale = Some(HoldingSale { mode: Some(HoldingSaleMode::Marketed), unsolicited: None, instructions, ..new_sale(ask, s.month.0) });
    let mut firms = 0;
    let best = room_on(s, p, rec, bbl, true, None).map_or(0.0, |room| {
        let mut written = written_bids(s, rec, ask, floor, &room);
        over_ask(s, p, rec, ask, &mut written);
        firms = written.len();
        written.iter().filter(|(b, px)| was.as_ref().is_none_or(|w| ask < w.ask.0 || may_return(w, &s.rivals[b.ri].id, *px))).fold(0.0, |a, x| max(a, x.1))
    });
    let best = owners_bids(s, p, bbl, ask, firms).iter().filter(|o| was.as_ref().is_none_or(|w| ask < w.ask.0 || may_return(w, &super::privatebuyers::key(&o.who), o.price))).fold(best, |a, o| max(a, o.price));
    s.holdings.get_mut(bbl).unwrap().sale = was;
    for (b, x) in others { s.holdings.get_mut(&b).unwrap().sale = Some(x); }
    s.monthReserve = noted;
    best
}

/// The same estimate for a building you do not own, as if it were yours on the rent roll its seller shows: what you could
/// sell it for, before you buy. None where no roll is shown.
pub fn resale_bid_today(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, bbl: &str, ask: f64) -> Option<f64> {
    if !is_built(rec) || s.holdings.get(bbl).is_some() { return None; }
    let mut h: Holding = {
        let d = super::holding::disclosure_for(s, bbl)?;
        serde_json::from_value(super::screens::as_if_owned_json(s, bbl, ask, &d, rec)).ok()?
    };
    super::playernotes::take_street_listing_of(s, rec, &mut h);
    s.holdings.set(bbl, h);
    let best = best_bid_today(s, p, rec, bbl, ask);
    s.holdings.remove(bbl);
    Some(best)
}

/// A firm's view of your deed today, run through `f` with its plan's number and the cheque it can write: None when there
/// is no firm to ask or nothing to price. The deal is read at your asking price, or `at` a price of its own.
fn with_buyer_view<T>(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, ri: usize, price: f64, at: Option<f64>, f: impl FnOnce(&super::dealview::DealView, &dyn Fn(&super::dealview::DealView) -> (f64, f64)) -> T) -> Option<T> {
    super::dealview::as_outsider(|| {
        let h = s.holdings.get(bbl)?.clone();
        let rec = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl)? };
        if !is_built(&rec) { return None; }
        let reference = at.unwrap_or_else(|| h.sale.as_ref().map_or(price, |x| x.ask.0));
        let (cond, cidx) = match h.sale.as_ref() { Some(_) => (Some(h.condition.as_str()), h.condIdx.map(|v| v.0)), None => (None, None) };
        let town = Town::new(s, p);
        let r = &s.rivals[ri];
        town.read(s, |lp, recs, lot_for| {
            let view = super::dealview::deal_view(s, lp, &rec, bbl, reference, cond, cidx, false, false, false, false)?;
            let lot = lot_for(&rec);
            let limits = |v: &super::dealview::DealView| {
                let lim = super::firmplans::firm_limit(s, lp, recs, r, &rec, Some(v), &super::firmplans::PlanOpts::default(), lot.as_ref());
                let keep = super::room::build_keep(s, lp, recs, r, lim.as_ref().and_then(|l| l.plan.inputs.build).unwrap_or(0.0), bbl);
                let mx = lim.as_ref().map_or(0.0, |l| l.max);
                (mx, super::bidround::affordable(s, lp, recs, r, v, bbl, mx, keep))
            };
            Some(f(&view, &limits))
        })
    })
}
/// A private owner's number on your building today, whether it could pay `price`, and whether its money is what stops it
/// (privatebuyers.rs): read as an outsider reads it, at your asking price. None where there is nothing to price.
fn owner_today(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, who: &str, price: f64) -> Option<(f64, bool, bool)> {
    let ask = s.holdings.get(bbl)?.sale.as_ref().map_or(price, |x| x.ask.0);
    let Some((limit, afford)) = super::dealview::as_outsider(|| owners_view(s, p, bbl, ask, |s, rec, v| super::privatebuyers::number(s, p, who, rec, v)))? else { return Some((0.0, false, false)) };
    Some((walk_of((limit, afford)), afford >= price - 1000.0, afford < limit))
}
/// Your building as a private owner reads it at `ask`, the same view a firm has of it (with_buyer_view).
fn owners_view<T>(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, ask: f64, f: impl FnOnce(&GameState, &ParcelRecord, &super::dealview::DealView) -> T) -> Option<T> {
    let (h, rec) = (s.holdings.get(bbl)?, rec_of(s, p, bbl)?);
    if !is_built(&rec) || h.groundLeased == Some(true) { return None; }
    let (cond, cidx) = match h.sale { Some(_) => (Some(h.condition.as_str()), h.condIdx.map(|v| v.0)), None => (None, None) };
    let view = Town::new(s, p).read(s, |lp, _, _| super::dealview::deal_view(s, lp, &rec, bbl, ask, cond, cidx, false, false, false, false))?;
    Some(f(s, &rec, &view))
}
/// What private owners near your building offer for it at your asking price, best first.
fn owners_bids(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, ask: f64, firms: usize) -> Vec<super::privatebuyers::Offer> {
    let buyers = super::privatebuyers::Buyers::of(s, p, Some(bbl));
    if buyers.none() { return Vec::new(); }
    super::dealview::as_outsider(|| owners_view(s, p, bbl, ask, |s, rec, v| buyers.offers(s, rec, v, ask, None, firms))).unwrap_or_default()
}
fn walk_of((mx, afford): (f64, f64)) -> f64 { crate::jsnum::round(crate::jsnum::max(0.0, crate::jsnum::min(mx, afford)) / 1000.0) * 1000.0 }

/// actions.ts walkAwayToday (walkAwayAsOutsider inside value.ts asOutsider): a firm's number and cheque for your
/// deed today, re-run, and whether it could close at `price`. (walk, can close, purse binds); None when there is no
/// firm to ask or nothing to price.
pub fn walk_away_today(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, firm_id: Option<&str>, price: f64) -> Option<(f64, bool, bool)> {
    let h = s.holdings.get(bbl)?;
    if firm_id.is_none() || h.groundLeased == Some(true) { return None; }
    if let Some(who) = firm_id.and_then(super::privatebuyers::of_key) { return owner_today(s, p, bbl, who, price); }
    let reference = h.sale.as_ref().map_or(price, |x| x.ask.0);
    let (rec, can_close, ri) = match super::dealview::as_outsider(|| {
        let rec = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl)? };
        let Some(ri) = s.rivals.iter().position(|x| Some(x.id.as_str()) == firm_id) else { return Some(None) };
        if s.rivals[ri].failedM.is_some() { return Some(None); }
        let can = can_pay_you(s, p, ri, &rec, price);
        Some(Some((rec, can, ri)))
    })? { Some(x) => x, None => return Some((0.0, false, false)) };
    if !is_built(&rec) {
        return super::dealview::as_outsider(|| {
            let town = Town::new(s, p);
            let r = &s.rivals[ri];
            Some(town.read(s, |lp, recs, lot_for| {
                let lot = lot_for(&rec);
                let lim = super::firmdeals::limit_today(s, lp, recs, r, &rec, None, lot.as_ref());
                let walk = super::firmdeals::walk_today(s, lp, recs, r, &rec, bbl, lim, reference, false);
                (walk, can_close, walk < super::firmdeals::firm_w(lim.0, None))
            }))
        });
    }
    with_buyer_view(s, p, bbl, ri, price, None, |v, limits| { let l = limits(v); (walk_of(l), can_close, l.1 < l.0) })
}
/// What a building is to a buyer as it names its price: kept on the bid, so a cut can say what has changed since.
pub fn bid_read(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, firm_id: Option<&str>, price: f64) -> Option<BidRead> {
    let ri = s.rivals.iter().position(|x| Some(x.id.as_str()) == firm_id)?;
    let m = s.month;
    with_buyer_view(s, p, bbl, ri, price, None, |v, _| BidRead { m, noi: JsNum(crate::jsnum::round(v.income_pre())), stab: JsNum(crate::jsnum::round(v.stab_pre)),
        repairs: JsNum(crate::jsnum::round(v.catch_up)), rate: JsNum(v.rd), debtA: JsNum(v.debt_a), debtCap: JsNum(v.debt_cap) })
}
/// WHY A BUYER COMES BACK WITH LESS, IN THE FACTS THAT MOVED ITS PRICE. Each thing it read when it bid is put back in
/// turn and its price worked out again: the one that gives back most of the cut is the reason, with both figures. With
/// none that does, it is the buyer's own forecast or the return it asks. (Of the repricings brokers report, inspection
/// findings and dearer loans are the usual ones; buyers ask 5% to 10% off and sellers give 3% to 5%: Cushman &
/// Wakefield, "Market Matters", October 2026, by way of CRE Daily.)
pub fn cut_why(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, firm_id: Option<&str>, was: Option<&BidRead>, price: f64) -> String {
    let own = "its own forecast of rents and prices moved, nothing in the building";
    let (Some(ri), Some(w)) = (s.rivals.iter().position(|x| Some(x.id.as_str()) == firm_id), was) else { return own.into() };
    let k = |x: f64| if x < 0.0 { format!("\u{2212}{}", super::talks::fmt_m(-x)) } else { super::talks::fmt_m(x) };
    let said = with_buyer_view(s, p, bbl, ri, price, None, |v, limits| {
        let now = walk_of(limits(v));
        let mut why: (f64, Option<String>) = (0.0, None);
        let mut tried = |to: super::dealview::DealView, a: String, b: String, what: &str| {
            let up = walk_of(limits(&to)) - now;
            // (two figures that read alike say nothing)
            if up > why.0 && a != b { why = (up, Some(format!("{what} {a}, was {b} when it bid"))); }
        };
        if v.income_pre() < w.noi.0 {
            tried(super::dealview::DealView { noi_pre: w.noi.0 + v.ground.rent, ..v.clone() }, k(v.income_pre()), k(w.noi.0), "net income before tax is");
        }
        if v.stab_pre < w.stab.0 && v.stab_pre > 0.0 {
            let up = w.stab.0 / v.stab_pre;
            tried(super::dealview::DealView { stab_pre: w.stab.0, vac_gap: v.vac_gap.map(|g| g * up), ..v.clone() }, k(v.stab_pre), k(w.stab.0), "net income before tax at market rents is");
        }
        if v.catch_up > w.repairs.0 {
            tried(super::dealview::DealView { catch_up: w.repairs.0, ..v.clone() }, k(v.catch_up), k(w.repairs.0), "repairs due are");
        }
        if v.debt_cap < w.debtCap.0 || v.debt_a < w.debtA.0 {
            let lent = |cap: f64, a: f64| k(crate::jsnum::min(cap, a * price));
            tried(super::dealview::DealView { debt_cap: crate::jsnum::max(v.debt_cap, w.debtCap.0), debt_a: crate::jsnum::max(v.debt_a, w.debtA.0), ..v.clone() },
                lent(v.debt_cap, v.debt_a), lent(w.debtCap.0, w.debtA.0), "lenders will lend");
        }
        if v.rd > w.rate.0 {
            let by = v.rd - w.rate.0;
            let pc = |x: f64| format!("{}%", crate::fmt::to_fixed(x, 2));
            tried(super::dealview::DealView { rd: w.rate.0, rd_curve: v.rd_curve.as_ref().map(|c| c.iter().map(|x| (x.0, x.1 - by)).collect()), ..v.clone() },
                pc(v.rd), pc(w.rate.0), "a loan on it costs");
        }
        let (up, words) = why;
        words.filter(|_| up * 2.0 >= price - now)
    });
    said.flatten().unwrap_or_else(|| own.into())
}
/// What a buyer whose bid you took does next, on its number today: signs, comes back with less, or walks.
pub enum Answered { Signs, Cuts(f64), Walks { money: bool } }
/// It signs where its number still covers its bid (to the $1,000 it rounds to), comes back with its number where that has
/// come down, and walks only where it cannot pay or cannot close at all.
pub fn answer_to_yes(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, firm_id: Option<&str>, price: f64) -> Answered {
    let Some((walk, can, purse)) = walk_away_today(s, p, bbl, firm_id, price) else { return Answered::Signs };
    if !(walk > 0.0) { return Answered::Walks { money: purse }; }
    if walk < price && past_asking(s, p, bbl, firm_id, walk) { return Answered::Walks { money: purse }; }
    if can { return if walk < price { Answered::Cuts(walk) } else { Answered::Signs }; }
    if purse || !stopped_by_price(s, p, bbl, firm_id, price) { return Answered::Walks { money: purse }; }
    if walk >= price { return Answered::Signs; }
    // Its number was read at your asking price, and it signs on the deal at the price it pays, where the lenders' terms and
    // the property tax are others: down to the price that is worth paying at that price.
    let Some(ri) = s.rivals.iter().position(|x| Some(x.id.as_str()) == firm_id) else { return Answered::Walks { money: false } };
    let mut at = walk;
    for _ in 0..8 {
        if walk_away_today(s, p, bbl, firm_id, at).is_some_and(|x| x.1) { return if past_asking(s, p, bbl, firm_id, at) { Answered::Walks { money: false } } else { Answered::Cuts(at) }; }
        let most = with_buyer_view(s, p, bbl, ri, at, Some(at), |v, limits| limits(v).0).unwrap_or(0.0);
        at = (crate::jsnum::min(most, at - 1000.0) / 1000.0).floor() * 1000.0;
        if !(at > 0.0) { break; }
    }
    Answered::Walks { money: false }
}
/// Whether a cut to `walk` is not worth asking for: under what even a seller who has to sell takes for a building the buyer
/// itself reads at more (FORCED_OFF). It lets the deal go.
fn past_asking(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, firm_id: Option<&str>, walk: f64) -> bool {
    let (Some(r), Some(rec)) = (s.rivals.iter().find(|r| Some(r.id.as_str()) == firm_id), rec_of(s, p, bbl)) else { return false };
    let Some(ask) = s.holdings.get(bbl).and_then(|h| h.sale.as_ref()).map(|x| x.ask.0) else { return false };
    let mk = super::land::market_of(&s.econ);
    walk < own_read_on_listing(s, &LandPx::new(&s.econ, mk.as_ref()), &rec, ask, r) * (1.0 - FORCED_OFF)
}
fn stopped_by_price(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, firm_id: Option<&str>, price: f64) -> bool {
    use super::closing::{close_block, Block};
    let (Some(ri), Some(rec)) = (s.rivals.iter().position(|r| Some(r.id.as_str()) == firm_id), rec_of(s, p, bbl)) else { return false };
    matches!(super::dealview::as_outsider(|| close_block(s, p, ri, &rec, price, false)), Some(Block::Price))
}
/// A bid you took: how the buyer answered, kept by firm.
pub fn note_taken(s: &mut GameState, firm_id: Option<&str>, cut: bool, gone: bool) {
    let Some(id) = firm_id else { return };
    let all = s.bidRecord.get_or_insert_with(JsMap::new);
    let was = all.get(id).cloned().unwrap_or(GameStateBidRecordEntry { taken: JsNum(0.0), cut: JsNum(0.0), gone: JsNum(0.0) });
    let one = |b: bool| if b { 1.0 } else { 0.0 };
    all.set(id, GameStateBidRecordEntry { taken: JsNum(was.taken.0 + 1.0), cut: JsNum(was.cut.0 + one(cut)), gone: JsNum(was.gone.0 + one(gone)) });
}

/// actions.ts unsolicitedBidder: who rings about your deed, and why (an assembler's premium is still drawn).
pub struct Caller { pub ri: usize, pub why: String, pub mult: Option<f64> }
pub fn unsolicited_bidder(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, rec: &ParcelRecord, bbl: &str, value: f64) -> Option<Caller> {
    let firms = super::closing::rivals_who_can_close(s, p, rec, value);
    let nbrs = neighbours(&rec.bbl);
    let around = |s: &GameState, ri: usize| s.rivals[ri].bbls.iter().filter(|b| nbrs.contains(b)).count();
    let neighbour = if nbrs.is_empty() || super::appraise::land_lease_of(s, bbl).is_some() { None } else { firms.iter().copied().find(|&ri| around(s, ri) >= 2) };
    if let Some(ri) = neighbour {
        if rec.class == AssetClass::Land {
            let n = around(s, ri);
            let mult = rrange(s, 1.22, 1.55);
            return Some(Caller { ri, why: format!("They own {n} adjacent lots and are assembling a site."), mult: Some(mult) });
        }
        let mult = rrange(s, 1.12, 1.34);
        return Some(Caller { ri, why: "They own the lots next door and will pay extra to join them.".into(), mult: Some(mult) });
    }
    let mut coll: Vec<(usize, usize)> = Vec::new();
    for &ri in &firms {
        let bs = s.rivals[ri].bbls.clone();
        let n = bs.iter().filter(|b| lots::resolve_rec(p, s, snap, b).is_some_and(|r| r.class == rec.class)).count();
        if n >= 3 { coll.push((ri, n)); }
    }
    coll.sort_by(|a, b| b.1.cmp(&a.1));
    if let Some(&(ri, n)) = coll.first() {
        // the collector rings when its own number clears the mark (rivals.ts firmMaxPrice, as an outsider)
        let mx = super::dealview::as_outsider(|| {
            let view = super::firmdeals::default_view(s, p, rec, false);
            // a building with no view of the deal (marked at nothing): planValues finds no plan, so no limit
            if is_built(rec) && view.is_none() { return 0.0; }
            let town = Town::new(s, p);
            town.read(s, |lp, recs, lot_for| {
                let lot = lot_for(rec);
                super::firmplans::limit_of(s, lp, recs, &s.rivals[ri], rec, view.as_ref(), &super::firmplans::PlanOpts::default(), lot.as_ref()).map_or(0.0, |l| l.max)
            })
        });
        if mx >= value { return Some(Caller { ri, why: format!("They own {n} similar buildings."), mult: None }); }
    }
    let h = s.holdings.get(bbl);
    let occ = if rec.bldgArea.0 > 0.0 {
        let sf = h.map_or(0.0, |h| h.tenants.iter().fold(0.0, |a, t| a + t.sf.0));
        crate::jsnum::min(1.0, sf / rec.bldgArea.0 + h.and_then(|h| h.occ).map_or(0.0, |v| v.0) * 0.5)
    } else { 1.0 };
    if firms.is_empty() { return None; }
    let ri = firms[(rng(s) * firms.len() as f64).floor() as usize];
    Some(Caller { ri, why: if occ < 0.7 { "Priced on the vacant space.".into() } else { "Strategic buyer.".into() }, mult: None })
}

/// actions.ts rankBids: live bids first, highest price first, at one price the one that would go further.
pub fn rank_bids(bids: &mut [Bid]) {
    super::firmops::js_sort_by(bids, |a, b| {
        let d = (if a.dropped == Some(true) { 1.0 } else { 0.0 }) - (if b.dropped == Some(true) { 1.0 } else { 0.0 });
        if d != 0.0 { return d; }
        let d = b.price.0 - a.price.0; if d != 0.0 && !d.is_nan() { return d; }
        b.max.map_or(0.0, |v| v.0) - a.max.map_or(0.0, |v| v.0)
    });
}
fn bid_note(credibility: f64, cash: bool) -> String {
    if cash { "Cash to close, no financing condition.".into() }
    else if credibility > 0.5 { "Subject to financing. Good record of closing.".into() }
    else { "Subject to financing. This buyer may fail to close.".into() }
}

/// A SAVE FROM WHEN OFFERS HAD A DATE: a listing with that date still to come, or one that fell to off market because
/// nobody bid by it (only a broker's listing has a round), is for sale with its broker. Its bids stay as they stand.
pub fn open_listings(s: &mut GameState) {
    let old = |x: &HoldingSale| x.callM.is_some() || x.mode == Some(HoldingSaleMode::Quiet) && x.round.is_some();
    let m = s.month.0;
    for (_, h) in s.holdings.0.iter_mut() {
        if let Some(x) = h.sale.as_mut().filter(|x| old(x)) { x.callM = None; x.mode = Some(HoldingSaleMode::Marketed); }
        // (buyers forget a listing in the time the longest of them would have gone on with it)
        if h.pulled.as_ref().is_some_and(|x| m - x.m.0 > T::CHASE_M) { h.pulled = None; }
    }
}
/// A listing withdrawn, and remembered as it stood (listed_again).
pub fn pull(h: &mut Holding, m: JsNum) {
    if let Some(sale) = h.sale.take().filter(|x| x.unsolicited != Some(true)) {
        h.pulled = Some(std::boxed::Box::new(HoldingPulled { m, sale: HoldingSale { offer: None, ..sale } }));
    }
}
/// THE SAME BUILDING LISTED AGAIN GOES ON FROM WHERE IT WAS: buyers know it, so it is not new to them; the bids still in
/// date stand with the prices, counters and last words they had, and a firm that had let it go is not back with the same
/// number. So withdrawing and listing again draws no new bidder and no new price.
pub fn listed_again(h: &Holding, now: HoldingSale) -> HoldingSale {
    let up = h.sale.as_ref().filter(|x| x.unsolicited != Some(true));
    let Some(was) = up.or(h.pulled.as_ref().filter(|x| now.listedM.0 - x.m.0 <= T::CHASE_M).map(|x| &x.sale)).cloned() else { return now };
    let marketed = now.mode == Some(HoldingSaleMode::Marketed);
    let mut first = was.firmT0.unwrap_or_default();
    for b in was.bids.iter().flatten() { if let (Some(id), Some(at)) = (b.firmId.as_ref(), b.atM) { first.set(id, at); } }
    let bids = was.bids.map(|b| b.into_iter().filter(|b| b.expiresM.is_some_and(|e| now.listedM.0 <= e.0)).collect::<Vec<_>>())
        .filter(|b| marketed && b.iter().any(|b| b.dropped != Some(true)));
    HoldingSale { again: Some(true), arriveAcc: was.arriveAcc, round: if bids.is_some() { was.round.or(now.round) } else { now.round }, bids,
        firmT0: if first.is_empty() { None } else { Some(first) }, passed: if now.ask.0 < was.ask.0 { None } else { was.passed }, ..now }
}
/// A firm that turned the building down, or that you let go, and the price it stood at.
pub fn let_go(s: &mut GameState, bbl: &str, firm_id: Option<&str>, price: JsNum) {
    let Some(sale) = s.holdings.get_mut(bbl).and_then(|h| h.sale.as_mut()) else { return };
    if let Some(id) = firm_id.filter(|x| !x.is_empty()) { sale.passed.get_or_insert_with(JsMap::new).set(id, price); }
}
/// Whether a firm that has let this listing go is back at `px`: only with more than it stood at, which the building or its
/// money has to have become worth. (A cut in the asking price brings it back too: sell.rs reprice_listing.)
fn may_return(sale: &HoldingSale, id: &str, px: f64) -> bool { sale.passed.as_ref().and_then(|m| m.get(id)).is_none_or(|v| px > v.0) }

/// THE MONTH'S BIDS ON A BROKER'S LISTING. There is no day by which they come. A firm bids in the month it has read the
/// listing, wants the building at its own number, and has the money and the people to buy it (room_for_your_sale): its team
/// reads only so many listings a month, so some come at once and others when they get to it, when a deal closes or money
/// comes in. The six keenest in the room that month
/// put it in writing; one that already has keeps its bid.
fn take_bids(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str) {
    let (Some(rec), Some(sale)) = (rec_of(s, p, bbl), s.holdings.get(bbl).and_then(|h| h.sale.clone())) else { return };
    let stands = |id: &str| sale.bids.iter().flatten().any(|b| b.dropped != Some(true) && b.firmId.as_deref() == Some(id));
    let m = s.month;
    let mut bids: Vec<Bid> = Vec::new();
    if let Some(room) = room_for_your_sale(s, p, &rec, bbl, true) {
        let floor = sale.instructions.as_ref().and_then(|i| i.declineBelow).map_or(0.0, |v| v.0);
        let mut written = written_bids(s, &rec, sale.ask.0, floor, &room);
        over_ask(s, p, &rec, sale.ask.0, &mut written);
        let firms = written.len();
        for (b, price) in written {
            let r = &s.rivals[b.ri];
            // (under your lower limit your broker says no, and does not trouble you with it)
            if price < floor || stands(&r.id) || !may_return(&sale, &r.id, price) { continue; }
            let credibility = max(0.2, min(0.97, 1.0 - b.w * (price / max(1.0, b.afford))));
            bids.push(Bid { name: r.name.clone(), firmId: Some(r.id.clone()), price: JsNum(price), credibility: JsNum(credibility), note: bid_note(credibility, b.w <= 0.01),
                plan: b.plan.clone(), max: Some(JsNum(b.walk)), open: Some(JsNum(price)), ..bid_defaults() });
        }
        for o in owners_bids(s, p, bbl, sale.ask.0, firms) {
            let id = super::privatebuyers::key(&o.who);
            if o.price < floor || stands(&id) || !may_return(&sale, &id, o.price) { continue; }
            let Some(h) = super::owners::holder_by_id(s, p, &o.who) else { continue };
            // (how much of what it has put by the purchase takes, as a firm's is read on what it can pay)
            let credibility = max(0.2, min(0.97, 1.0 - 0.5 * (o.equity / max(1.0, super::privatebuyers::free(s, &h, Some(bbl))))));
            bids.push(Bid { name: h.name, firmId: Some(id), price: JsNum(o.price), credibility: JsNum(credibility), note: bid_note(credibility, false),
                plan: None, max: Some(JsNum(o.limit)), open: Some(JsNum(o.price)), ..bid_defaults() });
        }
    } else {
        // ground under somebody else's building has no round: its buyers come at the rate a broker's campaign drew them, each once
        let value = ohv(s, p, bbl);
        let ratio = sale.ask.0 / max(1.0, value);
        let (hot_a, down_a) = (super::brokercalls::cycle_hot(&s.econ), super::brokercalls::cycle_down(&s.econ));
        let phase = 0.35 + 1.0 * hot_a + 0.45 * (1.0 - hot_a) * (1.0 - down_a);
        let expected = min(6.0, max(0.0, 3.4 * phase * max(0.3, super::firmdeals::market_appetite(s)) * max(0.25, 2.1 - ratio)));
        let mut owed = sale.arriveAcc.map_or(0.0, |v| v.0) + expected / MARKETING_M;
        let own = super::closingcost::price_for(s, value);
        let live = super::closing::rivals_who_can_close(s, p, &rec, value);
        let price = crate::jsnum::round(super::bidround::shaded_bid(own, min(max(1.0, crate::jsnum::round(expected)), live.len() as f64)) / 1000.0) * 1000.0;
        let mut open: Vec<usize> = live.into_iter().filter(|&ri| { let id = &s.rivals[ri].id; !stands(id) && may_return(&sale, id, price) }).collect();
        if price < sale.instructions.as_ref().and_then(|i| i.declineBelow).map_or(0.0, |v| v.0) { open.clear(); }
        while owed >= 1.0 && !open.is_empty() {
            owed -= 1.0;
            let ri = open.remove((rng(s) * open.len() as f64).floor() as usize);
            let enthusiasm = rng(s);
            let u = rng(s);
            let credibility = max(0.2, min(0.97, 1.0 - 0.55 * enthusiasm + (u - 0.5) * 0.3));
            let note = if credibility > 0.75 { "Cash to close, no financing condition.".to_string() } else { bid_note(credibility, false) };
            bids.push(Bid { name: s.rivals[ri].name.clone(), firmId: Some(s.rivals[ri].id.clone()), price: JsNum(price), credibility: JsNum(credibility), note,
                max: Some(JsNum(crate::jsnum::round(own / 1000.0) * 1000.0)), ..bid_defaults() });
        }
        // (with nobody left to come, none is owed)
        sale_mut(s, bbl).arriveAcc = Some(JsNum(owed % 1.0));
    }
    if bids.is_empty() { return; }
    for b in bids.iter_mut() {
        // a firm that was here before is still on the search it began then, while that lasts
        let since = sale.firmT0.as_ref().and_then(|t| t.get(b.firmId.as_ref()?)).copied();
        let on = since.filter(|t| s.rivals.iter().find(|r| Some(&r.id) == b.firmId.as_ref()).is_some_and(|r| m.0 <= super::firmdeals::chase_ends(s, r, t.0)));
        b.atM = Some(on.unwrap_or(m));
        b.expiresM = Some(good_until(m.0));
        b.read = bid_read(s, p, bbl, b.firmId.as_deref(), b.price.0);
    }
    rank_bids(&mut bids);
    let (n, new) = (bids.len(), bids[0].clone());
    let x = sale_mut(s, bbl);
    x.est = None;
    let t0 = x.firmT0.get_or_insert_with(JsMap::new);
    for b in &bids { if let (Some(id), Some(at)) = (b.firmId.as_ref(), b.atM) { t0.set(id, at); } }
    let mut all = x.bids.take().unwrap_or_default();
    all.retain(|b| b.dropped != Some(true) || !bids.iter().any(|n| n.firmId == b.firmId));
    // a best and final binds the firms that gave it; one that comes after can still be countered, and the list called again
    if x.round.is_some_and(|r| r.0 > 0.0) { for b in all.iter_mut().filter(|b| b.dropped != Some(true)) { b.r#final = Some(true); b.note = "Best and final.".into(); } }
    x.round = Some(JsNum(0.0));
    all.extend(bids);
    rank_bids(&mut all);
    x.bids = Some(all);
    let live: Vec<f64> = x.bids.iter().flatten().filter(|b| b.dropped != Some(true)).map(|b| b.price.0).collect();
    // (one your broker may take is answered this month, and you hear what came of it: broker_answers)
    if x.instructions.as_ref().and_then(|i| i.acceptAtOrAbove).is_some_and(|a| live[0] >= a.0) { return; }
    // (and so is every bid where your broker counters them: what comes of it is on your desk, or stays with the broker)
    if super::standingorders::counters_bids(s) { return; }
    let title = if n == 1 { format!("{} has bid on {}", new.name, rec.address) } else { format!("{n} new bids on {}", rec.address) };
    let top = new.price.0;
    let body = format!("{} from {}{}. {} Good to {}.", money(top), new.name,
        if live.len() == n { String::new() } else if top >= live[0] { format!(", the best of {}", live.len()) } else { format!(", under the best bid of {}", money(live[0])) },
        if top >= sale.ask.0 { "At or above your asking price.".to_string() } else { format!("{}% below your asking price.", pct(1.0 - top / max(1.0, sale.ask.0))) },
        super::econ::month_label(new.expiresM.map_or(m.0, |v| v.0)));
    sale_alert(s, title, body, money(top));
}
/// A fund building that a broker has shown long enough for every buyer to read it, and the best anyone bid: what its
/// manager must show before he may buy it (actions/fund.rs buy_from_fund). Kept for its year, then taken afresh.
fn note_offered(s: &mut GameState, bbl: &str) {
    if !super::fund::live(s) { return; }
    let m = s.month;
    let Some(h) = s.holdings.get_mut(bbl).filter(|h| h.fundOwned == Some(true)) else { return };
    let shown = h.sale.as_ref().is_some_and(|x| x.mode == Some(HoldingSaleMode::Marketed) && m.0 - x.listedM.0 >= MARKETING_M);
    if shown && h.offered.as_ref().is_none_or(|o| m.0 - o.m.0 > crate::actions::fund::OFFERED_M || o.m.0 < h.sale.as_ref().map_or(0.0, |x| x.listedM.0)) {
        h.offered = Some(HoldingOffered { m, best: JsNum(best_now(h)) });
    }
}
/// The most anyone offers for the deed now.
pub fn best_now(h: &Holding) -> f64 {
    let Some(x) = h.sale.as_ref() else { return 0.0 };
    x.bids.iter().flatten().filter(|b| b.dropped != Some(true)).map(|b| b.price.0).chain(x.offer.iter().map(|o| o.price.0)).fold(0.0, max)
}
fn bid_defaults() -> Bid {
    Bid { name: String::new(), firmId: None, price: crate::state::JsNum(0.0), credibility: crate::state::JsNum(0.0), note: String::new(), dropped: None, plan: None, max: None,
        countered: None, atM: None, open: None, counterM: None, expiresM: None, read: None, r#final: None, closeM: None, held: None }
}

/// The last month a number put on your deed stands: two months on, the life every offer here has always had ("Good for
/// two months"). No published figure for an offer's life was found (searched 2026-12); letters of intent set their own
/// date, inside the 30 to 60 days a buyer takes for its diligence.
pub fn good_until(m: f64) -> JsNum { JsNum(m + 2.0) }

/// A higher bid at renewal, where the building is worth more to the bidder than when it bid: up by the same share, and no
/// further than it would open at if it came to the listing today.
fn raised(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, b: &Bid, walk: f64) -> Option<f64> {
    let was = b.max.filter(|m| m.0 > 0.0 && walk > m.0)?.0;
    // (a private owner's `walk` is held to its money already, and it never opens over the ask: privatebuyers.rs offers)
    if b.firmId.as_deref().and_then(super::privatebuyers::of_key).is_some() {
        let ask = s.holdings.get(bbl)?.sale.as_ref()?.ask.0;
        return Some(super::negotiation::tick_down(crate::jsnum::min(b.price.0 * walk / was, ask))).filter(|px| *px > b.price.0);
    }
    let ri = s.rivals.iter().position(|r| Some(r.id.as_str()) == b.firmId.as_deref())?;
    let (rec, ask) = (rec_of(s, p, bbl)?, s.holdings.get(bbl)?.sale.as_ref()?.ask.0);
    let read = { let mk = super::land::market_of(&s.econ); own_read_on_listing(s, &LandPx::new(&s.econ, mk.as_ref()), &rec, ask, &s.rivals[ri]) };
    let px = super::negotiation::tick_down(crate::jsnum::min(b.price.0 * walk / was, opening_on_listing(ask, walk, read)));
    (px > b.price.0 && can_pay_you(s, p, ri, &rec, px)).then_some(px)
}

/// A bid stands to its date. After it the bidder prices the building again on today's rents, loans and its own purse:
/// it renews, goes up with it, comes down to what the building is worth to it now, or withdraws, and it withdraws too once it has
/// stopped chasing the deal (firmdeals.rs chase_ends). With no bid left the deed is for sale as before.
fn renew_bids(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str) {
    let m = s.month.0;
    let Some(sale) = s.holdings.get(bbl).and_then(|h| h.sale.clone()) else { return };
    let Some(mut bids) = sale.bids.filter(|b| !b.is_empty()) else { return };
    let addr = |s: &GameState| rec_of(s, p, bbl).map_or(bbl.to_string(), |r| r.address);
    let mut said: Vec<String> = Vec::new();
    let mut tired: Vec<(String, JsNum)> = Vec::new();
    let n = bids.len();
    // (one that withdrew leaves the list once its date has passed)
    bids.retain(|b| b.dropped != Some(true) || b.expiresM.is_some_and(|e| m <= e.0));
    let mut changed = bids.len() != n;
    for b in bids.iter_mut() {
        // (a bid from a save made before bids had a date: its two months run from the listing's bid date)
        let ends = b.expiresM.map_or_else(|| good_until(b.atM.unwrap_or(sale.listedM).0).0, |v| v.0);
        if b.dropped == Some(true) || m <= ends { continue; }
        changed = true;
        let opened = b.atM.unwrap_or(sale.listedM).0;
        let chasing = b.firmId.as_deref().and_then(|id| s.rivals.iter().find(|r| r.id == id)).is_none_or(|r| m <= super::firmdeals::chase_ends(s, r, opened));
        let today = match walk_away_today(s, p, bbl, b.firmId.as_deref(), b.price.0) {
            Some((walk, can, purse)) => Some((walk, can || !purse && walk < b.price.0)),
            // ground under somebody else's building has no round: its buyers read the mark, as when they bid
            None => {
                let v = ohv(s, p, bbl);
                let ri = b.firmId.as_deref().and_then(|id| s.rivals.iter().position(|r| r.id == id));
                let rec = rec_of(s, p, bbl);
                ri.zip(rec).map(|(ri, rec)| {
                    let walk = crate::jsnum::round(super::closingcost::price_for(s, v) / 1000.0) * 1000.0;
                    (walk, can_pay_you(s, p, ri, &rec, b.price.0) || walk < b.price.0)
                })
            }
        };
        match today {
            Some((walk, can)) if chasing && walk > 0.0 && can => {
                if walk < b.price.0 {
                    let why = cut_why(s, p, bbl, b.firmId.as_deref(), b.read.as_ref(), b.price.0);
                    said.push(format!("{} cut its bid to {} from {}: {why}", b.name, money(walk), money(b.price.0)));
                    b.note = format!("Cut from {} at renewal: {why}.", money(b.price.0));
                    b.price = JsNum(walk);
                    b.countered = None;
                } else if let Some(px) = raised(s, p, bbl, b, walk) {
                    let read = bid_read(s, p, bbl, b.firmId.as_deref(), px);
                    let why = match (read.as_ref(), b.read.as_ref()) {
                        (Some(now), Some(was)) if money(now.noi.0) != money(was.noi.0) && now.noi.0 > was.noi.0 => format!("net income before tax is {}, was {} when it bid", money(now.noi.0), money(was.noi.0)),
                        _ => "the building is worth more to it today".into(),
                    };
                    said.push(format!("{} raised its bid to {} from {}: {why}", b.name, money(px), money(b.price.0)));
                    b.note = format!("Raised from {} at renewal: {why}.", money(b.price.0));
                    b.price = JsNum(px);
                }
                b.max = Some(JsNum(walk));
                b.expiresM = Some(good_until(m));
                b.read = bid_read(s, p, bbl, b.firmId.as_deref(), b.price.0);
            }
            _ => {
                b.dropped = Some(true);
                if let (false, Some(id)) = (chasing, b.firmId.as_ref()) { tired.push((id.clone(), b.price)); }
                b.note = if chasing { "Withdrew at expiry. Price or financing no longer works.".into() } else { "Withdrew at expiry. Bought elsewhere or stopped looking.".into() };
                said.push(format!("{} withdrew", b.name));
            }
        }
    }
    if changed { rank_bids(&mut bids); }
    let live = bids.iter().filter(|b| b.dropped != Some(true)).count();
    let sm = sale_mut(s, bbl);
    for (id, px) in tired { sm.passed.get_or_insert_with(JsMap::new).set(&id, px); }
    if live == 0 { sm.bids = None; sm.round = sm.round.map(|_| JsNum(0.0)); } else if changed { sm.bids = Some(bids); }
    if live == 0 {
        let a = addr(s);
        news(s, "warn", format!("No bids left · {a}.{} Still for sale.", if said.is_empty() { String::new() } else { format!(" {}.", said.join(", ")) }));
    } else if !said.is_empty() {
        let a = addr(s);
        news(s, "warn", format!("Bids expired · {a}. {}. {live} standing.", said.join(", ")));
    }
}

/// THE MONTH IS OVER, AND EACH BUYER LOOKS AT WHAT IT HAS LEFT. An offer is a letter and binds nobody. A buyer that has
/// spent the money on another building, has no staff for one more or is in trouble itself takes it back then, and does
/// not wait to be told yes. One to whom the building is worth a little less than last month says so and comes down to its
/// number, as a bidder does (answer_to_yes). So an offer you can still see is one you can take: 91 of 327 that stood
/// used to fail when they were taken. A signed contract is held to its day.
pub fn withdraw_offers(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let keys: Vec<String> = s.holdings.0.iter().filter(|(_, h)| h.sale.as_ref().is_some_and(|x| x.offer.is_some() || x.bids.is_some())).map(|(b, _)| b.to_string()).collect();
    for bbl in &keys {
        let Some(rec) = rec_of(s, p, bbl) else { continue };
        let sale = s.holdings.get(bbl).unwrap().sale.clone().unwrap();
        if let Some(o) = sale.offer.as_ref().filter(|o| o.contract != Some(true) && o.pkg != Some(true)) {
            let who = o.from.as_deref().unwrap_or("The buyer");
            let Some(mut why) = stops_buyer(s, p, &rec, o.firmId.as_deref(), o.from.as_deref(), o.price.0, false) else { continue };
            if why == super::closing::Block::Price {
                // (the price is asked about before the lender's fee, so at the number it would sign for the money is asked about again)
                let answer = answer_to_yes(s, p, bbl, o.firmId.as_deref(), o.price.0);
                let signs_at = match answer { Answered::Signs => Some(o.price.0), Answered::Cuts(walk) => Some(walk), Answered::Walks { .. } => None };
                let short = signs_at.and_then(|px| stops_buyer(s, p, &rec, o.firmId.as_deref(), o.from.as_deref(), px, true));
                if let Some(w) = short { why = w; } else { match answer {
                    Answered::Signs => continue,
                    Answered::Cuts(walk) => {
                        sale_mut(s, bbl).offer.as_mut().unwrap().price = JsNum(walk);
                        news(s, "warn", format!("Offer cut · {} · {who} now offers {}, down from {}: that is what it is worth to it today.", rec.address, money(walk), money(o.price.0)));
                        best_in_front(s, p, bbl);
                        continue;
                    }
                    Answered::Walks { .. } => {}
                } }
            }
            let unsol = sale.unsolicited == Some(true);
            if unsol { s.holdings.get_mut(bbl).unwrap().sale = None; } else { sale_mut(s, bbl).offer = None; }
            news(s, "warn", format!("Offer withdrawn · {} · {who}: {}.{}", rec.address, why.words(), if unsol { "" } else { " Still listed." }));
            if !unsol { backup_steps_up(s, p, bbl, o); }
            continue;
        }
        let Some(mut bids) = sale.bids.filter(|b| b.iter().any(|x| x.dropped != Some(true))) else { continue };
        let mut said: Vec<String> = Vec::new();
        for b in bids.iter_mut().filter(|b| b.dropped != Some(true)) {
            // (one whose price alone has moved comes back with less when you take it, as before: answer_to_yes)
            let Some(why) = stops_buyer(s, p, &rec, b.firmId.as_deref(), Some(b.name.as_str()), b.price.0, false).filter(|w| *w != super::closing::Block::Price) else { continue };
            b.dropped = Some(true);
            b.note = format!("Withdrew: {}.", why.words());
            said.push(format!("{} withdrew: {}", b.name, why.words()));
        }
        if said.is_empty() { continue; }
        rank_bids(&mut bids);
        let live = bids.iter().filter(|b| b.dropped != Some(true)).count();
        sale_mut(s, bbl).bids = Some(bids);
        news(s, "warn", format!("Bids · {}. {}. {live} standing.", rec.address, said.join(". ")));
        if live == 0 { no_bids_left(s, bbl); }
    }
}
/// What stops the buyer behind an offer closing on it today; of its money and standing alone where the price is agreed (`bound`).
fn stops_buyer(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, firm: Option<&str>, from: Option<&str>, price: f64, bound: bool) -> Option<super::closing::Block> {
    if let Some(who) = firm.and_then(super::privatebuyers::of_key) {
        return match owner_today(s, p, &rec.bbl, who, price) {
            Some((walk, true, _)) if bound || walk >= price => None,
            Some((walk, true, _)) if walk > 0.0 => Some(super::closing::Block::Price),
            _ => Some(super::closing::Block::Money),
        };
    }
    let Some(ri) = street_buyer_of(s, firm, from) else { return Some(super::closing::Block::Closed) };
    let noted = s.monthReserve.take();
    let stop = super::dealview::as_outsider(|| super::closing::sale_block(s, p, ri, rec, price, bound));
    s.monthReserve = noted;
    stop
}
/// The last bidder has gone: the listing is as it was before them.
fn no_bids_left(s: &mut GameState, bbl: &str) {
    let sm = sale_mut(s, bbl);
    sm.bids = None; sm.round = sm.round.map(|_| JsNum(0.0));
}

// ---------------------------------------------------------------- the closing

/// The signed contract a building is being sold on, in words: who is buying it, at what, and when it closes. None: it is
/// free to be offered.
pub fn under_contract(s: &GameState, bbl: &str) -> Option<String> {
    if let Some((b, m)) = super::portfolio::signed(s).filter(|_| s.portfolioSale.iter().any(|x| x.bbls.iter().any(|b| b == bbl))) {
        return Some(format!("Under contract to {} in a package at {}, closing {}.", b.name, money(b.price.0), super::econ::month_label(m)));
    }
    let o = s.holdings.get(bbl)?.sale.as_ref()?.offer.as_ref().filter(|o| o.contract == Some(true))?;
    Some(format!("Under contract to {} at {}, closing {}.", o.from.as_deref().unwrap_or("a buyer"), money(o.price.0), super::econ::month_label(o.expiresM.0)))
}

/// actions.ts streetBuyerOf: the street firm behind an offer, by id, or by name on an older save; a living one.
fn street_buyer_of(s: &GameState, firm_id: Option<&str>, from: Option<&str>) -> Option<usize> {
    let i = match (firm_id, from) {
        (Some(id), _) if !id.is_empty() => s.rivals.iter().position(|x| x.id == id),
        (_, Some(f)) if !f.is_empty() => s.rivals.iter().position(|x| x.failedM.is_none() && x.name == f),
        _ => None,
    }?;
    if s.rivals[i].failedM.is_none() { Some(i) } else { None }
}

/// actions.ts acceptSaleOffer: the deed closes to the buyer behind the offer. On a refusal the state is as it
/// was (TS returns the state it was given) and the error is the player's.
pub(crate) fn accept_sale_offer(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Result<(), String> {
    let Some(h) = s.holdings.get(bbl).cloned() else { return Err("No live offer.".into()) };
    let Some(offer) = h.sale.as_ref().and_then(|x| x.offer.clone()) else { return Err("No live offer.".into()) };
    if s.month.0 > offer.expiresM.0 { return Err("That offer lapsed.".into()); }
    let rec = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl) };
    let Some(rec) = rec else { return Err("Unknown parcel.".into()) };
    let price = offer.price.0;
    let gain = super::sale::sale_gains(s, &h, price).0;
    let tax = super::sale::sponsors_sale_tax(s, &h, price);
    let yours = super::sale::sponsors_gain(s, &h, price);
    let exchange = super::sale::sale_closes_into_exchange(s, &h, tax);
    let pkg = offer.pkg == Some(true);
    let owner = offer.firmId.as_deref().and_then(super::privatebuyers::of_key);
    let buyer = if pkg || owner.is_some() { None } else { street_buyer_of(s, offer.firmId.as_deref(), offer.from.as_deref()) };
    if owner.is_some() {
        let bound = offer.contract == Some(true) || matches!(answer_to_yes(s, p, bbl, offer.firmId.as_deref(), price), Answered::Signs);
        if let Some(why) = stops_buyer(s, p, &rec, offer.firmId.as_deref(), None, price, bound) {
            return Err(format!("{} cannot buy it at {}: {}.", offer.from.as_deref().unwrap_or("The buyer"), money(price), why.words()));
        }
    } else if !pkg {
        let Some(bi) = buyer else { return Err(format!("{} is out of business and cannot close.", offer.from.clone().unwrap_or_else(|| "That buyer".into()))) };
        if super::room::deal_room(s, &s.rivals[bi], Some(bbl), None) <= 0.0 {
            return Err(format!("{} is at its deal limit and cannot close this one now.", s.rivals[bi].name));
        }
        // (whether it still wants the building at its price is the bidders' question, answer_to_yes; the rest is what it has)
        let bound = offer.contract == Some(true) || matches!(answer_to_yes(s, p, bbl, offer.firmId.as_deref(), price), Answered::Signs);
        if let Some(why) = super::closing::sale_block(s, p, bi, &rec, price, bound) {
            return Err(format!("{} cannot buy it at {}: {}.", s.rivals[bi].name, money(price), why.words()));
        }
    }
    // The loan the buyer was found good for, on the building as you let it, is the one it closes with. It was sized again once
    // the deed had left your books and its leases with it, came out smaller, and a buyer that could pay "could not close".
    let loan = buyer.map(|_| super::closing::AcqLoan::new(s, p, &rec, price));
    let terms = match owner {
        Some(who) => match super::privatebuyers::terms(s, p, &rec, who, price) { None => return Err(format!("{} could not close.", offer.from.as_deref().unwrap_or("The buyer"))), t => t },
        None => None,
    };
    let before = s.clone();
    let mut snap = lots::TownSnap::new(s, p);
    let mut dv = super::streetmonth::DeskViews::new(p);
    let px = super::sale::sale_proceeds_to_seller(s, &mut dv, p, &mut snap, &h, price);
    let (kick, break_fee, release, to_seller) = (px.kick, px.break_fee, px.release, px.to_seller);
    if px.forgiven > 0.0 {
        if let Some(l) = h.loan.val() {
            let lender = super::playerloans::loan_lender(l);
            super::rivaldebt::charge_lender_loss(s, &lender, px.forgiven, Some(super::rivaldebt::Who { borrower: "You".into(), id: Some("player".into()), bbl: Some(bbl.into()),
                cls: LossClass::Income, how: Some("short sale".into()), why: None }));
            if let Some(mut d) = s.holdings.get(bbl).and_then(|x| x.loan.val()).map(|nl| nl.dflt) {
                let cr = s.creditRec.take();
                s.creditRec = super::rivaldebt::note_resolved(s, cr, &mut d, l.balance.0, px.forgiven, false);
                if let Some(nl) = s.holdings.get_mut(bbl).and_then(|x| x.loan.val_mut()) { nl.dflt = d; }
            }
            news(s, "warn", format!("Short sale · {} · {} took {} and released the remaining {} of its loan rather than foreclose. No proceeds to you, no balance owed.",
                rec.address, lender, money(price), money(px.forgiven)));
        }
    }
    let into_fund = super::sale::purse_is_fund(s, &h);
    if into_fund && s.fund.as_ref().and_then(|f| f.val()).is_some() {
        if to_seller >= 0.0 { super::fund::move_fund_cash(s.fund.as_mut().unwrap().val_mut().unwrap(), to_seller, "sale"); }
        else { super::signing::vehicle_pay(s, -to_seller, "sale"); }
    } else { s.cash.0 += to_seller; }
    super::fund::log_books_deed(s, "sold", to_seller + kick + break_fee, bbl, into_fund);
    if kick + break_fee > 0.0 { super::fund::log_books_deed(s, "debtSvc", kick + break_fee, bbl, into_fund); }
    if release > 0.0 && s.facility.is_some() {
        let f = s.facility.as_mut().unwrap();
        f.balance.0 = crate::jsnum::max(0.0, f.balance.0 - release);
        f.bbls.retain(|b| b != bbl);
        let bal = f.balance.0;
        news(s, "info", format!("Facility release · {} · {} (its share of the loan plus {}%). Balance ${}M.", rec.address, money(release),
            crate::fmt::number_to_string(crate::jsnum::round((T::RELEASE_PREMIUM - 1.0) * 100.0)), crate::fmt::to_fixed(bal / 1e6, 1)));
        if bal <= 0.0 { s.facility = None; }
    }
    if exchange {
        super::sale::open_exchange(s, tax, gain, super::sale::exchange_min_price(&before, &h, price), &rec.address, &[bbl.to_string()]);
    } else if tax > 0.0 {
        s.cash.0 -= tax;
        s.taxesPaid = crate::state::JsNum(s.taxesPaid.0 + tax);
        super::fund::log_books(s, "taxes", tax);
    }
    if !exchange { super::sale::note_sale_tax(s, yours, tax); }
    {
        let mut ex = Exit { bbl: bbl.into(), address: rec.address.clone(), boughtM: h.boughtM, soldM: s.month, price: crate::state::JsNum(price), basis: h.costBasis,
            gain: crate::state::JsNum(gain), forced: None, equityIn: None, equityOut: None, irr: None, planIrr: None, takenBy: None, takenCash: None, resold: None };
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = super::streetmonth::DeskViews::new(p);
        super::deedexit::settle_deed_payables_at_exit(s, &mut dv, p, &mut snap, bbl);
        super::deedexit::close_deed_ledger(s, &mut ex);
        s.exits.push(ex);
    }
    if s.exits.len() > 200 { s.exits.remove(0); }
    let kids: Vec<String> = s.merged.as_ref().map_or(Vec::new(), |m| m.0.iter().filter(|(_, par)| par.as_str() == bbl).map(|(c, _)| c.clone()).collect());
    for child in kids {
        let Some(hc) = s.holdings.get(&child).cloned() else { continue };
        super::signing::move_deposit(s, &child, -super::deedexit::deposits_on(&hc));
        s.holdings.remove(&child);
        if let Some(w) = s.workouts.as_mut() { w.remove(&child); }
    }
    if s.groundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) { super::groundlease::transfer_off_book(s, bbl); }
    { let d = s.holdings.get(bbl).map_or(0.0, super::deedexit::deposits_on); super::signing::move_deposit(s, bbl, -d); }
    let m = s.month;
    s.lastTradeM.get_or_insert_with(JsMap::new).set(bbl, m);
    super::deedexit::leave_deed_cond(s, bbl);
    s.holdings.remove(bbl);
    let mut took = None;
    if let Some(bi) = buyer {
        let id = s.rivals[bi].id.clone();
        let named = s.rivals.iter().position(|r| r.id == id);
        let short = super::privatecredit::firm_short(s);
        let mut memo = super::firmend::StreetMemo::new();
        took = match named { Some(ni) => super::buying::rival_buys_on(s, p, &rec, price, Some(ni), Some(&short), false, Some("player"), true, &mut memo, loan), None => None };
        if took.is_none() {
            let name = before.rivals[bi].name.clone();
            *s = before;
            return Err(format!("{name} could not close."));
        }
    }
    if let Some(t) = terms {
        let you = super::privatecredit::firm_short(s);
        super::privatebuyers::close(s, p, &rec, t, price, Some(&you), &mut super::firmend::StreetMemo::new());
    } else if took.is_none() {
        let short = super::privatecredit::firm_short(s);
        super::comps::record_comp(s, &rec, price, offer.from.as_deref().unwrap_or("a buyer"), &short, false, Some(h.condition.as_str()), false, None);
        super::sale::note_register_buy(s, bbl, price, "player");
    }
    if let Some(w) = s.workouts.as_mut() { w.remove(bbl); }
    s.lois.retain(|l| l.bbl != bbl);
    let tail = format!("{}{}{}",
        if kick > 0.0 { format!(". Lender's share of the profit: {}", money(kick)) } else { String::new() },
        if break_fee > 0.0 { format!(", {} {}", super::facility::charge_words(break_fee, super::facility::file_due_on(&h)), money(break_fee)) } else { String::new() },
        if exchange {
            format!(". 1031 open: buy {} of property by {} and the {} of tax is deferred. Any part you do not replace is taxed then.",
                money(super::sale::exchange_min_price(&before, &h, price)), super::econ::month_label(s.month.0 + T::EXCHANGE_WINDOW_M), money(tax))
        } else if tax > 0.0 { format!(" ({} capital-gains tax withheld).", money(tax)) } else { ".".into() });
    news(s, "deal", format!("Closed: {} at {}{}, {} of {} against your depreciated basis{tail}", rec.address, money(price),
        offer.from.as_ref().map_or(String::new(), |f| format!(" to {f}")), if gain >= 0.0 { "a gain" } else { "a loss" }, money(gain.abs())));
    if let Err(e) = super::credit::settle_short(s, p, before.cash.0) { *s = before; return Err(e); }
    super::sale::sweep_loc_idle_cash(s, true);
    Ok(())
}

/// The months every bid and offer on your deeds needs to close, written on it once: what you compare it by, and what you sign.
fn stamp_closings(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let keys: Vec<String> = s.holdings.0.iter().filter(|(_, h)| h.sale.as_ref().is_some_and(|x| x.offer.is_some() || x.bids.iter().flatten().next().is_some())).map(|(k, _)| k.to_string()).collect();
    for bbl in &keys { stamp_closing(s, p, bbl); }
}
fn stamp_closing(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str) {
    let Some(sale) = sale_of(s, bbl).cloned() else { return };
    let Some(rec) = rec_of(s, p, bbl) else { return };
    let takes = |s: &mut GameState, id: Option<&str>, name: Option<&str>, price: f64| match id.and_then(super::privatebuyers::of_key) {
        Some(who) => Some(JsNum(super::closing::owner_closing_months(s, p, who, &rec, price))),
        None => street_buyer_of(s, id, name).map(|i| JsNum(super::closing::closing_months(s, p, i, &rec, price))),
    };
    if let Some(o) = sale.offer.as_ref().filter(|o| o.closeM.is_none() && o.contract != Some(true)) {
        let k = takes(s, o.firmId.as_deref(), o.from.as_deref(), o.price.0);
        sale_mut(s, bbl).offer.as_mut().unwrap().closeM = k;
    }
    for (i, b) in sale.bids.iter().flatten().enumerate().filter(|(_, b)| b.closeM.is_none() && b.dropped != Some(true)) {
        let k = takes(s, b.firmId.as_deref(), Some(&b.name), b.price.0);
        sale_mut(s, bbl).bids.as_mut().unwrap()[i].closeM = k;
    }
}
/// YOU SAY YES TO AN OFFER, AND IT CLOSES WHEN ITS BUYER IS READY (owner, 2026-12-31: "you should not be able to force a seller to
/// close now, right now you can and you get the money"). The contract is signed today, the money comes on its closing month
/// (apply_sale_instructions). It is not signed where the sale could not close as things stand, nor, for your broker (`broker`),
/// where it would leave you short.
pub(crate) fn sign_offer(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, broker: bool) -> Result<(), String> {
    let Some(o) = sale_of(s, bbl).and_then(|x| x.offer.clone()) else { return Err("No live offer.".into()) };
    if o.contract == Some(true) {
        if o.held == Some(true) || s.month.0 >= o.expiresM.0 { return accept_sale_offer(s, p, bbl); }
        return Err(format!("The sale closes in {}. The buyer cannot close sooner.", super::econ::month_label(o.expiresM.0)));
    }
    if s.month.0 > o.expiresM.0 { return Err("That offer lapsed.".into()); }
    stamp_closing(s, p, bbl);
    let before = s.clone();
    let m = s.month.0;
    let close_m = {
        let x = sale_mut(s, bbl).offer.as_mut().unwrap();
        x.expiresM = JsNum(m + x.closeM.map_or(T::CONTRACT_CLOSE_M, |v| v.0));
        (x.contract, x.held, x.heldWhy, x.retrade) = (Some(true), None, None, None);
        x.expiresM.0
    };
    let signed = s.clone();
    let r = accept_sale_offer(s, p, bbl);
    let short = broker && (vehicle_short_at_close(&before, s) || s.cash.0 < 0.0 && s.cash.0 < before.cash.0);
    if r.is_err() || short {
        *s = before;
        return Err(r.err().unwrap_or_else(|| "after the loan payoff and tax you would be short of cash.".into()));
    }
    *s = signed;
    let addr = rec_of(s, p, bbl).map_or(bbl.to_string(), |r| r.address);
    news(s, "deal", format!("Under contract · {addr} · {} · {}. Closes {}.", o.from.as_deref().unwrap_or("the buyer"), money(o.price.0), super::econ::month_label(close_m)));
    Ok(())
}

/// actions.ts declineSaleOffer: the buyer heard no, and does not ring back with the same number. The backup behind it is
/// next in line, unless it is under `floor`, your broker's own limit.
pub(crate) fn decline_sale_offer(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, floor: f64) {
    let Some(sale) = s.holdings.get_mut(bbl).and_then(|h| h.sale.as_mut()) else { return };
    let Some(o) = sale.offer.take() else { return };
    if let Some(id) = o.firmId.as_ref().filter(|x| !x.is_empty()) { sale.passed.get_or_insert_with(JsMap::new).set(id, o.price); }
    if o.cover.as_ref().is_some_and(|c| c.price.0 >= floor) { backup_steps_up(s, p, bbl, &o); }
}
/// An offer cut to less than its backup's bid: the two change places, or the backup is struck off where it could not close.
pub(crate) fn best_in_front(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str) {
    let Some(o) = s.holdings.get(bbl).and_then(|h| h.sale.as_ref()).and_then(|x| x.offer.clone()) else { return };
    if !o.cover.as_ref().is_some_and(|c| c.price.0 > o.price.0) { return; }
    let cover = if backup_steps_up(s, p, bbl, &o) { o.from.clone().map(|from| HoldingSaleOfferCover { from, price: o.price, id: o.firmId.clone() }) } else { None };
    sale_mut(s, bbl).offer.as_mut().unwrap().cover = cover;
}
/// THE BUYER IN FRONT HAS GONE, AND THE BACKUP IS ASKED. Its bid becomes the offer, good for as long as any other, where it
/// would still close at that price today. True where it stepped up.
pub(crate) fn backup_steps_up(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, gone: &HoldingSaleOffer) -> bool {
    // (a building you never listed has no next in line)
    if s.holdings.get(bbl).and_then(|h| h.sale.as_ref()).is_none_or(|x| x.unsolicited == Some(true)) { return false; }
    let (Some(c), Some(rec)) = (gone.cover.as_ref(), rec_of(s, p, bbl)) else { return false };
    // (a private owner goes by the id it bid under)
    let owner = c.id.as_deref().filter(|id| super::privatebuyers::of_key(id).is_some());
    let Some(id) = owner.map(String::from).or_else(|| street_buyer_of(s, None, Some(&c.from)).map(|ri| s.rivals[ri].id.clone())) else { return false };
    if let Some(why) = stops_buyer(s, p, &rec, owner, Some(&c.from), c.price.0, false) {
        news(s, "warn", format!("Backup gone · {} · {}, {}: {}.", rec.address, c.from, money(c.price.0), why.words()));
        return false;
    }
    let m = s.month;
    let sale = sale_mut(s, bbl);
    let since = sale.firmT0.as_ref().and_then(|t| t.get(&id)).copied().unwrap_or(m);
    sale.offer = Some(HoldingSaleOffer { atM: Some(since), open: Some(c.price), ..bare_offer(c.price.0, good_until(m.0).0, &c.from, &id) });
    stamp_closing(s, p, bbl);
    news(s, "deal", format!("Next in line · {} · {} still offers {}. Good for two months.", rec.address, c.from, money(c.price.0)));
    true
}

/// actions.ts vehicleShortAtClose: the close needed the sponsor's money for a vehicle deed.
pub(crate) fn vehicle_short_at_close(before: &GameState, after: &GameState) -> bool {
    let (Some(f0), Some(f1)) = (before.fund.as_ref().and_then(|f| f.val()), after.fund.as_ref().and_then(|f| f.val())) else { return false };
    f1.gpAdvance.map_or(0.0, |v| v.0) > f0.gpAdvance.map_or(0.0, |v| v.0) + 1.0 || (f1.cash.0 < 0.0 && f1.cash.0 < f0.cash.0)
}

/// Bids under your lower limit go without a word: none is news, and none is back with the same number (let_go).
fn drop_under(s: &mut GameState, bbl: &str, floor: f64) {
    let sm = sale_mut(s, bbl);
    let Some(bids) = sm.bids.as_mut() else { return };
    let low = |b: &Bid| b.dropped != Some(true) && b.price.0 < floor;
    let gone: Vec<(Option<String>, JsNum)> = bids.iter().filter(|b| low(b)).map(|b| (b.firmId.clone(), b.price)).collect();
    if gone.is_empty() { return; }
    bids.retain(|b| !low(b));
    let empty = bids.iter().all(|b| b.dropped == Some(true));
    for (id, px) in gone { let_go(s, bbl, id.as_deref(), px); }
    if empty { no_bids_left(s, bbl); }
}
/// YOUR BROKER ANSWERS A LIST OF BIDS WITHIN YOUR LIMITS, with the calls you would make yourself. Once a bid is at or over
/// your number, the bidders are asked for their best and final, and the best is taken as you would take it (sell.rs accept_bid).
/// Bids are ranked by price, as your page ranks them, and of two at one price the buyer that went back on fewer of your
/// deals (the record your page shows) comes first. If it cuts its price or walks when told yes, the next best at or over
/// your number is taken. A sale that would leave you short is not signed: the bid waits for you.
fn broker_answers(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, ins: &SaleInstructions, addr: &str) {
    let floor = ins.declineBelow.map_or(0.0, |v| v.0);
    drop_under(s, bbl, floor);
    crate::actions::sell::broker_counters(s, p, bbl);
    let Some(at) = ins.acceptAtOrAbove.map(|v| v.0) else { return };
    let live = |s: &GameState| -> Vec<(usize, Bid)> { sale_of(s, bbl).and_then(|x| x.bids.as_ref()).into_iter().flatten().cloned().enumerate().filter(|(_, b)| b.dropped != Some(true)).collect() };
    let n = live(s).len();
    if !live(s).iter().any(|(_, b)| b.price.0 >= at) { return; }
    // (what each firm set aside when the month opened is not what it has now: the bidders are asked on today's money, as when you ask)
    let noted = s.monthReserve.take();
    if n > 1 && sale_of(s, bbl).and_then(|x| x.round).is_none_or(|r| r.0 == 0.0) { crate::actions::sell::best_and_final(s, p, bbl); }
    // (each pass signs, or takes a bidder off the list, or lowers its price to what it will sign at)
    for _ in 0..2 * n + 1 {
        let failed = |b: &Bid| b.firmId.as_ref().and_then(|id| s.bidRecord.as_ref()?.get(id)).map_or(0.0, |r| r.cut.0 + r.gone.0);
        let best = live(s).into_iter().filter(|(_, b)| b.price.0 >= at).min_by(|(_, a), (_, b)| b.price.0.total_cmp(&a.price.0).then(failed(a).total_cmp(&failed(b))));
        let Some((i, b)) = best else { break };
        let before = s.clone();
        crate::actions::sell::accept_bid(s, p, bbl, Some(i), Some(&b.name));
        if sale_of(s, bbl).is_none_or(|x| x.offer.is_none()) { continue; }
        let signed = s.clone();
        let r = accept_sale_offer(s, p, bbl);
        let short = vehicle_short_at_close(&before, s) || s.cash.0 < 0.0 && s.cash.0 < before.cash.0;
        if r.is_ok() && !short {
            *s = signed;
            sale_mut(s, bbl).offer.as_mut().unwrap().limit = Some(JsNum(at));
            news(s, "deal", format!("Your broker accepted {} from {} for {addr} on your standing instruction (accept at {} or more){}.", money(b.price.0), b.name, money(at),
                if n > 1 { format!(", the best of {n} bids") } else { String::new() }));
        } else {
            *s = before;
            let why = r.err().unwrap_or_else(|| "after the loan payoff and tax you would be short of cash.".into());
            let x = &mut sale_mut(s, bbl).bids.as_mut().unwrap()[i];
            let told = x.held == Some(true);
            x.held = Some(true);
            x.note = format!("Meets your limit, but {why} Your broker did not sign.");
            if !told { news(s, "warn", format!("Bid held · {addr} · {} from {} meets your limit, but {why} Needs your signature.", money(b.price.0), b.name)); }
        }
        break;
    }
    s.monthReserve = noted;
    if sale_of(s, bbl).is_some_and(|x| x.offer.is_none()) { drop_under(s, bbl, floor); }
}
fn sale_of<'a>(s: &'a GameState, bbl: &str) -> Option<&'a HoldingSale> { s.holdings.get(bbl)?.sale.as_ref() }

/// actions.ts applySaleInstructions: a signed contract closes on its date; the broker takes or turns down an
/// offer on your standing instructions; a close that would leave you short is held for your signature.
pub fn apply_sale_instructions(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
    for bbl in &keys {
        if s.holdings.get(bbl).is_some_and(|h| h.offered.is_some()) {
            let h = s.holdings.get_mut(bbl).unwrap();
            let now = best_now(h);
            if let Some(o) = h.offered.as_mut() { o.best = JsNum(max(o.best.0, now)); }
        }
        let Some(h) = s.holdings.get(bbl) else { continue };
        let Some(sale) = h.sale.as_ref() else { continue };
        let offer = sale.offer.clone();
        let address = |s: &GameState| -> String { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl).map_or(bbl.clone(), |r| r.address) };
        if let Some(o) = offer.as_ref().filter(|o| o.contract == Some(true) && o.held != Some(true) && s.month.0 == o.expiresM.0) {
            let addr = address(s);
            let before = s.clone();
            // TS answers on a clone, which carries no noted reserves (GameState.monthReserve: keyed by the firms' objects, which the clone replaces)
            s.monthReserve = None;
            let r = accept_sale_offer(s, p, bbl);
            let fund_short = vehicle_short_at_close(&before, s);
            let cash_short = s.cash.0 < 0.0 && s.cash.0 < before.cash.0;
            if r.is_err() || fund_short || cash_short {
                *s = before;
                let off = s.holdings.get_mut(bbl).unwrap().sale.as_mut().unwrap().offer.as_mut().unwrap();
                off.held = Some(true);
                off.expiresM = crate::state::JsNum(s.month.0 + 1.0);
                let why = match &r { Err(e) => e.clone(), Ok(()) => "after the loan payoff and tax you would be short of cash.".into() };
                off.heldWhy = Some(why.clone());
                news(s, "warn", format!("Sale held · {addr} · {}: {why} Sign by {}.", money(o.price.0), super::econ::month_label(s.month.0 + 1.0)));
                continue;
            }
            news(s, "deal", format!("Closed: {addr} to {} for {}, on the contract you signed.", o.from.clone().unwrap_or_else(|| "the buyer".into()), money(o.price.0)));
            continue;
        }
        let ins = sale.instructions.clone();
        if sale.unsolicited == Some(true) { continue; }
        if sale.bids.as_ref().is_some_and(|b| !b.is_empty()) {
            if offer.is_none() { let at = address(s); broker_answers(s, p, bbl, &ins.unwrap_or(SaleInstructions { acceptAtOrAbove: None, declineBelow: None }), &at); }
            continue;
        }
        // (one your limits neither take nor turn down is countered, where your broker counters them)
        let limits = |o: &HoldingSaleOffer| ins.as_ref().is_some_and(|i| i.acceptAtOrAbove.is_some_and(|a| o.price.0 >= a.0) || i.declineBelow.is_some_and(|d| o.price.0 < d.0));
        let offer = if offer.as_ref().is_some_and(|o| s.month.0 <= o.expiresM.0 && !limits(o)) {
            crate::actions::sell::broker_counters(s, p, bbl);
            sale_of(s, bbl).and_then(|x| x.offer.clone())
        } else { offer };
        let (Some(o), Some(ins)) = (offer, ins) else { continue };
        if s.month.0 > o.expiresM.0 || o.contract == Some(true) { continue; }
        let addr = address(s);
        let pxs = money(o.price.0);
        if let Some(at) = ins.acceptAtOrAbove.filter(|a| o.price.0 >= a.0) {
            if o.held == Some(true) { continue; }
            let before = s.clone();
            // TS answers on a clone, which carries no noted reserves (GameState.monthReserve: keyed by the firms' objects, which the clone replaces)
            s.monthReserve = None;
            if let Err(why) = sign_offer(s, p, bbl, true) {
                *s = before;
                let off = s.holdings.get_mut(bbl).unwrap().sale.as_mut().unwrap().offer.as_mut().unwrap();
                off.held = Some(true);
                off.heldWhy = Some(why.clone());
                news(s, "warn", format!("Offer held · {addr} · {pxs} meets your standing price, but {why} Needs your signature."));
                continue;
            }
            news(s, "deal", format!("Your broker accepted {pxs} for {addr} on your standing instruction (accept at {} or more).", money(at.0)));
        } else if let Some(below) = ins.declineBelow.filter(|d| o.price.0 < d.0) {
            // TS answers on a clone, which carries no noted reserves (GameState.monthReserve: keyed by the firms' objects, which the clone replaces)
            s.monthReserve = None;
            decline_sale_offer(s, p, bbl, below.0);
            news(s, "info", format!("Your broker turned down {pxs} for {addr} on your standing instruction (decline below {}). The listing stays up.", money(below.0)));
        }
    }
}

// ---------------------------------------------------------------- the month

fn ohv(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> f64 {
    let h = s.holdings.get(bbl).unwrap().clone();
    let mut snap = TownSnap::new(s, p);
    let mut dv = super::streetmonth::DeskViews::new(p);
    super::credit::owned_holding_value(s, &mut dv, p, &mut snap, &h)
}
fn rec_of(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Option<ParcelRecord> { let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl) }
fn sale_mut<'a>(s: &'a mut GameState, bbl: &str) -> &'a mut HoldingSale { s.holdings.get_mut(bbl).unwrap().sale.as_mut().unwrap() }
fn pct(x: f64) -> String { crate::fmt::number_to_string(crate::jsnum::round(x * 100.0)) }

/// The quiet listing's offer from a QuietOffer (tickSales' three `sale.offer = {...}` from quietOffer).
fn offer_of(s: &GameState, q: &QuietOffer) -> HoldingSaleOffer {
    let r = &s.rivals[q.top.ri];
    HoldingSaleOffer { price: JsNum(q.price), expiresM: good_until(s.month.0), countered: None, from: Some(r.name.clone()), firmId: Some(r.id.clone()), retrade: None,
        held: None, heldWhy: None, contract: None, pkg: None, max: Some(JsNum(q.top.walk)), cover: q.cover.as_ref().map(|c| HoldingSaleOfferCover { from: s.rivals[c.ri].name.clone(), price: JsNum(c.bid), id: Some(s.rivals[c.ri].id.clone()) }),
        atM: Some(JsNum(q.t0)), open: Some(JsNum(q.open)), counterM: None, rivals: if q.rivals != 0.0 && !q.rivals.is_nan() { Some(JsNum(q.rivals)) } else { None }, r#final: None, asm: None, closeM: None, limit: None }
}
fn bare_offer(price: f64, expires: f64, from: &str, id: &str) -> HoldingSaleOffer {
    HoldingSaleOffer { price: JsNum(price), expiresM: JsNum(expires), countered: None, from: Some(from.into()), firmId: Some(id.into()), retrade: None, held: None, heldWhy: None, contract: None,
        pkg: None, max: None, cover: None, atM: None, open: None, counterM: None, rivals: None, r#final: None, asm: None, closeM: None, limit: None }
}
pub(crate) fn new_sale(ask: f64, m: f64) -> HoldingSale {
    HoldingSale { ask: JsNum(ask), listedM: JsNum(m), unsolicited: Some(true), arriveAcc: None, mode: None, callM: None, bids: None, round: None, offer: None, firmT0: None,
        passed: None, instructions: None, again: None, est: None }
}
/// The room's answer to your ask: the best offer whose firm could close on it (the number it answers with can be over
/// the bid it came in on, and past what its money or its loan covers).
fn quiet_offer_now(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, bbl: &str, room: &[StreetBid]) -> Option<QuietOffer> {
    let mut room = room.to_vec();
    loop {
        let q = {
            let mut snap = TownSnap::new(s, p);
            let classes = super::firmdeals::tape_classes(s, p, &mut snap);
            let m = super::land::market_of(&s.econ);
            let lp = LandPx::new(&s.econ, m.as_ref());
            quiet_offer(s, &lp, &classes, rec, s.holdings.get(bbl)?.sale.as_ref()?, &room)?
        };
        // (nor is a backup named, or let push the price, that could not close at its own bid)
        let short = if !can_pay_you(s, p, q.top.ri, rec, q.price) { q.top.ri }
            else { match q.cover.as_ref() { Some(c) if !can_pay_you(s, p, c.ri, rec, c.bid) => c.ri, _ => return Some(q) } };
        room.retain(|b| b.ri != short);
    }
}

/// actions.ts tickSales: the month on your deeds. The phone rings (the holdout, then an unsolicited caller), the bids of
/// the firms that are ready come in, offers lapse, a quiet listing's room answers, and the broker works what landed.
pub fn tick_sales(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    open_listings(s);
    let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
    for bbl in &keys {
        let Some(h) = s.holdings.get(bbl) else { continue };
        if h.sale.is_none() && s.developments.get(bbl).is_none() {
            let rec0 = rec_of(s, p, bbl);
            let any_live = s.holdings.0.iter().any(|(_, x)| x.sale.as_ref().is_some_and(|y| y.unsolicited == Some(true)))
                || s.portfolioSale.as_ref().is_some_and(|ps| ps.bbls.iter().any(|b| b == bbl));
            let h = s.holdings.get(bbl).unwrap();
            let bought = h.boughtM.0;
            if let Some(rec0) = rec0.as_ref().filter(|_| !any_live && s.noUnsolicited != Some(true) && s.month.0 - bought > 6.0) {
                let skip = h.holdoutRung.clone().unwrap_or_default();
                let asm = { let mut snap = TownSnap::new(s, p); holdout_assembler(s, p, &mut snap, rec0, bbl, &skip) };
                let v = if asm.is_some() { ohv(s, p, bbl) } else { 0.0 };
                let gain = asm.map_or(0.0, |a| a.2);
                let px = if asm.is_some() && gain >= v && v > 0.0 {
                    crate::jsnum::max(crate::jsnum::round(v), super::negotiation::posted_opening(super::negotiation::tick_down(gain), v, T::VALUATION_SD))
                } else { 0.0 };
                let prem = if v > 0.0 { px / v } else { 1.0 };
                if let Some((ri, n, _)) = asm {
                    if px > 0.0 && can_pay_you(s, p, ri, rec0, px) {
                        let (id, name) = (s.rivals[ri].id.clone(), s.rivals[ri].name.clone());
                        let m = s.month.0;
                        let h = s.holdings.get_mut(bbl).unwrap();
                        h.holdoutRung.get_or_insert_with(Vec::new).push(id.clone());
                        let mut sale = new_sale(px, m);
                        let mut o = bare_offer(px, m + 3.0, &name, &id);
                        o.atM = Some(JsNum(m)); o.open = Some(JsNum(px)); o.asm = Some(JsNum(super::negotiation::tick_down(gain)));
                        sale.offer = Some(o);
                        h.sale = Some(sale);
                        s.lastUnsolicitedM = Some(JsNum(m));
                        news(s, "deal", format!("Assemblage offer · {} · {name} · {} ({}% over appraisal). They own {} adjacent lot{}. Good for three months.",
                            rec0.address, money(px), pct(prem - 1.0), crate::fmt::number_to_string(n), if n == 1.0 { "" } else { "s" }));
                        continue;
                    }
                }
            }
            let quiet = s.month.0 - s.lastUnsolicitedM.map_or(-60.0, |v| v.0) > 30.0;
            if let Some(rec0) = rec0.as_ref().filter(|_| s.month.0 - bought > 18.0 && !any_live && quiet) {
                let credit_ease = crate::jsnum::max(0.4, s.econ.creditIdx.0);
                let pr = (0.0006 + 0.0014 * super::brokercalls::cycle_hot(&s.econ)) * credit_ease * (1.0 + rec0.demandScore.0 / 140.0);
                let seed = s.seed.0;
                let h = s.holdings.get_mut(bbl).unwrap();
                let acc = h.unsolAcc.map_or_else(|| super::demand::hash01(&format!("{}:unsol:{bbl}", crate::fmt::number_to_string(seed))), |v| v.0) + pr;
                h.unsolAcc = Some(JsNum(acc));
                if acc >= 1.0 {
                    h.unsolAcc = Some(JsNum(acc - 1.0));
                    s.lastUnsolicitedM = Some(s.month);
                    let v = ohv(s, p, bbl);
                    let bidder = { let mut snap = TownSnap::new(s, p); unsolicited_bidder(s, p, &mut snap, rec0, bbl, v) };
                    let mut px = 0.0;
                    if let Some(mult) = bidder.as_ref().and_then(|b| b.mult) {
                        let hw = super::brokercalls::cycle_hot(&s.econ);
                        px = crate::jsnum::round(v * mult * rrange(s, 0.86 + 0.14 * hw, 0.98 + 0.12 * hw));
                    } else if let Some(b) = bidder.as_ref() {
                        let id = s.rivals[b.ri].id.clone();
                        px = walk_away_today(s, p, bbl, Some(&id), v).map_or(0.0, |w| super::negotiation::posted_opening(w.0, v, T::VALUATION_SD));
                    }
                    if s.noUnsolicited == Some(true) { continue; }
                    let Some(b) = bidder else { continue };
                    if !(px > 0.0) || !can_pay_you(s, p, b.ri, rec0, px) { continue; }
                    let (id, name) = (s.rivals[b.ri].id.clone(), s.rivals[b.ri].name.clone());
                    let m = s.month.0;
                    let mut sale = new_sale(px, m);
                    let mut o = bare_offer(px, good_until(m).0, &name, &id);
                    o.atM = Some(JsNum(m)); o.open = Some(JsNum(px));
                    sale.offer = Some(o);
                    s.holdings.get_mut(bbl).unwrap().sale = Some(sale);
                    let vv = crate::jsnum::max(1.0, v);
                    let rel = if px >= v { format!("{}% over", pct(px / vv - 1.0)) } else { format!("{}% under", pct(1.0 - px / vv)) };
                    news(s, "deal", format!("Unsolicited offer · {} · {name} · {}, {rel} appraisal. {} Good for two months.", rec0.address, money(px), b.why));
                }
            }
        }
        let Some(sale) = s.holdings.get(bbl).and_then(|h| h.sale.clone()) else { continue };
        let m = s.month.0;
        // Under contract nobody else is asked for a bid, nor while a buyer's own offer waits for your answer (the bidders behind it
        // are heard below). A sale that falls through is back before every buyer the month after.
        if sale.mode == Some(HoldingSaleMode::Marketed) && sale.offer.is_none() { take_bids(s, p, bbl); }
        note_offered(s, bbl);
        renew_bids(s, p, bbl);
        let sale = s.holdings.get(bbl).unwrap().sale.clone().unwrap();
        if sale.bids.as_ref().is_some_and(|b| !b.is_empty()) { continue; }
        if let Some(o) = sale.offer.as_ref().filter(|o| s.month.0 > o.expiresM.0) {
            let a = rec_of(s, p, bbl).map_or(bbl.clone(), |r| r.address);
            let px = o.price;
            let unsol = sale.unsolicited == Some(true);
            {
                let sm = sale_mut(s, bbl);
                if let Some(id) = o.firmId.as_ref() { sm.passed.get_or_insert_with(JsMap::new).set(id, px); }
                sm.offer = None;
            }
            if unsol { s.holdings.get_mut(bbl).unwrap().sale = None; }
            if o.contract == Some(true) {
                news(s, "warn", format!("Sale off · {a} · the {} contract with {} never closed.{}", money(px.0), o.from.as_deref().unwrap_or("the buyer"), if unsol { "" } else { " Listing still active." }));
                if !unsol { backup_steps_up(s, p, bbl, o); }
                continue;
            }
            news(s, "warn", format!("The {} offer on {a} lapsed unanswered.{}", money(px.0), if unsol { " Unsolicited; no listing." } else { " Listing still active." }));
            continue;
        }
        if sale.unsolicited == Some(true) && sale.offer.is_none() { s.holdings.get_mut(bbl).unwrap().sale = None; continue; }
        let Some(rec) = rec_of(s, p, bbl) else { continue };
        let room = if sale.mode == Some(HoldingSaleMode::Marketed) { None } else { room_for_your_sale(s, p, &rec, bbl, false) };
        if let Some(room) = room.as_ref().filter(|r| !r.is_empty()) {
            let ids: Vec<String> = room.iter().map(|b| s.rivals[b.ri].id.clone()).collect();
            let sm = sale_mut(s, bbl);
            let t0 = sm.firmT0.get_or_insert_with(JsMap::new);
            for id in ids { if t0.get(&id).is_none() { t0.set(&id, JsNum(m)); } }
        }
        let has_offer = sale.offer.is_some();
        let _mark = if room.is_some() || has_offer { ohv(s, p, bbl) } else { 0.0 };
        if let (Some(room), Some(o)) = (room.as_ref(), sale.offer.as_ref()) {
            if o.contract != Some(true) && o.retrade.as_ref().is_none_or(|x| x.is_empty()) && o.countered != Some(true) && o.pkg != Some(true) {
                // (a buyer goes over its own offer only as far as the next firm makes it, a step over that firm's bid: with none
                // near, $251K became $301K over a next best of $184K)
                let q = quiet_offer_now(s, p, &rec, bbl, room).map(|mut q| {
                    if Some(&s.rivals[q.top.ri].id) == o.firmId.as_ref() { q.price = crate::jsnum::min(q.price, q.cover.as_ref().map_or(0.0, |c| super::negotiation::tick_up(c.bid + 1.0))); }
                    q
                });
                if let Some(q) = q.filter(|q| q.price > o.price.0) {
                    let other = Some(&s.rivals[q.top.ri].id) != o.firmId.as_ref();
                    let no = offer_of(s, &q);
                    sale_mut(s, bbl).offer = Some(no);
                    let name = s.rivals[q.top.ri].name.clone();
                    news(s, "deal", if other {
                        format!("{name} tops {} · {} · {} against {}. Good for two months.", o.from.clone().unwrap_or_else(|| "the standing offer".into()), rec.address, money(q.price), money(o.price.0))
                    } else { format!("{name} · {} · offer raised to {}.", rec.address, money(q.price)) });
                }
            }
            continue;
        }
        if let Some(o) = sale.offer.as_ref() {
            let late = if o.contract != Some(true) && o.retrade.as_ref().is_none_or(|x| x.is_empty()) && o.countered != Some(true) && o.pkg != Some(true) && o.price.0 < sale.ask.0 {
                room_for_your_sale(s, p, &rec, bbl, true)
            } else { None };
            let q = late.and_then(|l| {
                let f: Vec<StreetBid> = l.into_iter().filter(|b| Some(&s.rivals[b.ri].id) != o.firmId.as_ref() && Some(&s.rivals[b.ri].name) != o.from.as_ref()).collect();
                quiet_offer_now(s, p, &rec, bbl, &f)
            });
            if let Some(q) = q.filter(|q| q.price > o.price.0) {
                let no = offer_of(s, &q);
                sale_mut(s, bbl).offer = Some(no);
                news(s, "deal", format!("{} · {} · offer raised to {}.", s.rivals[q.top.ri].name, rec.address, money(q.price)));
            }
            continue;
        }
        if sale.mode == Some(HoldingSaleMode::Marketed) {
            let est = if s.holdings.get(bbl).is_some_and(|h| h.groundLeased == Some(true)) { None } else { Some(JsNum(best_bid_today(s, p, &rec, bbl, sale.ask.0))) };
            sale_mut(s, bbl).est = est;
            continue;
        }
        if let Some(room) = room.as_ref() {
            if let Some(q) = quiet_offer_now(s, p, &rec, bbl, room) {
                let no = offer_of(s, &q);
                sale_mut(s, bbl).offer = Some(no);
                let tail = match q.cover.as_ref() { Some(c) => format!("; next best {} from {}", money(c.bid), s.rivals[c.ri].name), None => "; no other bids".into() };
                news(s, "deal", format!("Offer in from {}: {} for {} (ask {}){tail}. Good for two months.", s.rivals[q.top.ri].name, money(q.price), rec.address, money(sale.ask.0)));
            }
            continue;
        }
        let value = ohv(s, p, bbl);
        let ratio = sale.ask.0 / crate::jsnum::max(1.0, value);
        let phase_adj = super::firmdeals::market_appetite(s);
        let staleness = crate::jsnum::min(0.06, (s.month.0 - sale.listedM.0) * 0.004);
        let pr = crate::jsnum::max(0.01, crate::jsnum::min(0.5, (0.55 - 0.42 * ratio) * phase_adj + staleness));
        let acc = sale.arriveAcc.map_or(0.0, |v| v.0) + pr;
        sale_mut(s, bbl).arriveAcc = Some(JsNum(acc));
        if acc >= 1.0 {
            sale_mut(s, bbl).arriveAcc = Some(JsNum(acc - 1.0));
            let bid = crate::jsnum::round(crate::jsnum::min(sale.ask.0, super::bidround::shaded_bid(super::closingcost::price_for(s, value), 1.0)));
            let able = super::closing::rivals_who_can_close(s, p, &rec, bid);
            if !able.is_empty() {
                let ri = able[(rng(s) * able.len() as f64).floor() as usize];
                let (id, name) = (s.rivals[ri].id.clone(), s.rivals[ri].name.clone());
                sale_mut(s, bbl).offer = Some(bare_offer(bid, good_until(s.month.0).0, &name, &id));
                news(s, "deal", format!("Offer in from {name}: {} for {} (ask {}). Good for two months.", money(bid), rec.address, money(sale.ask.0)));
            }
        }
    }
    stamp_closings(s, p);
    apply_sale_instructions(s, p);
}

/// A firm's answer to your number (negotiation.ts BuyerMove): accept, counter (its price, whether final), walk (why).
#[derive(Clone, Debug, PartialEq)]
pub struct FirmMove { pub kind: &'static str, pub price: f64, pub fin: bool, pub why: &'static str }

/// actions.ts firmAnswer: the firm behind an offer or a bid answers your number `a` on its own book. `b0` its
/// opening, `t0` its first month, `cur` the number it stands at, `others` the rival bidders it is told of. None:
/// nobody to answer (no firm, no deed, nothing to price), or it could not fund any number it would put.
#[allow(clippy::too_many_arguments)]
pub fn firm_answer(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, firm_id: &str, b0: f64, t0: f64, a: f64, cur: f64, others: Option<f64>) -> Option<FirmMove> {
    use super::negotiation as N;
    let h = s.holdings.get(bbl)?.clone();
    let owner = super::privatebuyers::of_key(firm_id);
    let ri = s.rivals.iter().position(|x| x.id == firm_id);
    if owner.is_none() && ri.is_none() { return None; }
    let rec = rec_of(s, p, bbl)?;
    let (walk, can_close, _) = walk_away_today(s, p, bbl, Some(firm_id), a)?;
    if ri.is_some_and(|i| s.rivals[i].failedM.is_some()) || !(walk > 0.0) { return Some(FirmMove { kind: "walk", price: f64::NAN, fin: false, why: "past-limit" }); }
    let asm_w = h.sale.as_ref().and_then(|x| x.offer.as_ref()).filter(|o| o.firmId.as_deref() == Some(firm_id)).and_then(|o| o.asm).map_or(0.0, |v| v.0);
    let w = max(walk, asm_w);
    // (an owner with one deal in hand keeps after it as long as any firm does: tables.rs CHASE_M)
    let tb = ri.map_or(t0 + T::CHASE_M, |i| super::firmdeals::chase_ends(s, &s.rivals[i], t0));
    let line_now = N::bid_at(&N::BuyerBook { w, rho_f: 0.0, b0: min(b0, w), t0, tb, top: Some(w), h: 0.0, rivals: None, seller: None, alt: None, fin: false, line: None }, s.month.0);
    let anchor = cur > line_now;
    let open = min(if anchor { cur } else { b0 }, w);
    let t0 = if anchor { s.month.0 } else { t0 };
    let rho_f = {
        let m = super::land::market_of(&s.econ);
        let lp = LandPx::new(&s.econ, m.as_ref());
        match ri {
            Some(i) => super::sellerread::own_read_of(s, &lp, &s.rivals[i], &rec, bbl, a, Some(h.condition.as_str()), h.condIdx.map(|v| v.0), None),
            // (an owner reads it for no more than it is worth to the owner itself)
            None => w,
        }
    };
    let (cr_c, cr_z) = super::firmdeals::concession_read(s, "player");
    let rivals = others.or_else(|| h.sale.as_ref().and_then(|x| x.offer.as_ref()).and_then(|o| o.rivals).map(|v| v.0)).unwrap_or(0.0);
    let hz = { let mut snap = TownSnap::new(s, p); let classes = super::firmdeals::tape_classes(s, p, &mut snap); super::firmdeals::class_hazard(s, &classes, rec.class.as_str()) };
    let bk = N::BuyerBook {
        w, rho_f, b0: open, t0, tb, top: Some(w), h: hz,
        rivals: if rivals != 0.0 && !rivals.is_nan() { Some(rivals) } else { None },
        seller: Some((min(a * crate::fmath::exp(-cr_c.unwrap_or(0.0)), rho_f), T::VALUATION_SD * max(0.0, 1.0 - cr_z).sqrt())),
        alt: ri.and_then(|i| super::firmdeals::forgone_of(s, &s.rivals[i])), fin: false, line: None,
    };
    let (kind, price, fin, why) = N::buyer_answer(&bk, s.month.0, a, false);
    if kind == "walk" { return Some(FirmMove { kind, price, fin, why }); }
    if kind == "counter" && cur > 0.0 && cur + N::PRICE_TICK > w { return Some(FirmMove { kind: "counter", price: cur, fin: true, why: "" }); }
    let step = if kind == "counter" && !fin && cur > 0.0 && price <= cur && cur + N::PRICE_TICK <= min(w, a) { cur + N::PRICE_TICK } else { 0.0 };
    let px = if kind == "accept" { a } else { max(open, max(price, step)) };
    let can = |s: &mut GameState, q: f64| if q == a { can_close } else { match (ri, owner) {
        (Some(i), _) => can_pay_you(s, p, i, &rec, q),
        (_, Some(who)) => owner_today(s, p, bbl, who, q).is_some_and(|x| x.1),
        _ => false,
    } };
    if can(s, px) { return Some(if kind == "accept" { FirmMove { kind, price, fin, why } } else { FirmMove { kind: "counter", price: px, fin, why: "" } }); }
    if px != open && can(s, open) { Some(FirmMove { kind: "counter", price: open, fin: false, why: "" }) } else { None }
}

#[cfg(test)]
mod offer_tests {
    use super::worth_writing;
    /// A building asking $2.35M that buyers read at $2.2M, in a town where one seller in five has to sell.
    #[test]
    fn a_hopeless_offer_is_not_written_and_a_low_one_is() {
        let offer = |walk: f64, px: f64| worth_writing(0.2, walk, px, 2_350_000.0, 2_200_000.0, 0.06);
        assert!(!offer(51_000.0, 36_000.0), "an offer of 2% of the price");
        assert!(!offer(1_000_000.0, 900_000.0), "an offer of 40% of what it would fetch");
        assert!(offer(1_800_000.0, 1_600_000.0), "a low offer, on the chance the seller has to sell");
        assert!(offer(2_300_000.0, 2_150_000.0), "a fair one");
        assert!(worth_writing(0.0, 60_000.0, 60_000.0, 60_000.0, 90_000.0, 0.06), "the asking price itself");
    }
}

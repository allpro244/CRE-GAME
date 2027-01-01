//! takeprivate.ts: a board that wants out rings the buyers who could close (`tickTakePrivateApproach`), on the
//! board's own quote for the company (`takePrivateQuote`: what the book is worth and what the board asks).

use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{max, min, round};
use crate::state::types::{GameState, GameStateTakePrivate, GameStateTakePrivateOffer, GameStateCityJobsItem, NewsItem, NewsItemKind, ParcelRecord, Rival};
use crate::state::JsNum;
use super::seller::{self, SaleWhy};
use super::value::LandPx;
use super::{appraise, firmplans, lots, mark, mind, room, tables as T};

/// takeprivate.ts money (its own: millions to one place, thousands with no separator).
pub fn money(n: f64) -> String {
    if n.abs() >= 1e9 { return format!("${}B", to_fixed(n / 1e9, 2)); }
    if n.abs() >= 1e6 { return format!("${}M", to_fixed(n / 1e6, 1)); }
    format!("${}K", number_to_string(round(n / 1000.0)))
}

/// takeprivate.ts poss: "Pell Street Holdings'" — not "Holdings's".
pub fn poss(name: &str) -> String { if name.ends_with('s') { format!("{name}'") } else { format!("{name}'s") } }

/// takeprivate.ts capitalOf: the kind of money a firm runs on — its mind's, else what it was dealt as.
pub fn capital_of(r: &Rival) -> String {
    match &r.mind { Some(m) => serde_json::to_value(m.capital).unwrap().as_str().unwrap().to_string(), None => mind::source_of(r) }
}

/// rivals.ts ltvCeiling: its mandate's leverage ceiling.
pub fn ltv_ceiling(s: &GameState, r: &Rival) -> f64 { mind::mind_of(s, r).ltvMax.0 }

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Situation { Distressed, Strained, Healthy }

/// The months an ordinary sale takes: brought to market, a listing's term, and the closing.
const SALE_M: f64 = T::PREMARKET_M + T::LISTING_TERM_M + T::CONTRACT_CLOSE_M;
/// A FIRM BEHIND ON ITS DEBT STILL OWNS ITS BUILDINGS UNTIL A LENDER TAKES THEM: its notice and its foreclosure run first (the
/// clock stress.rs counts down, T::NOTICE_M and T::FORECLOSE_M; from the notice on a lender takes a building now and then, but
/// none that its owner has on the market: maturities.rs deed_in_lieu). While an ordinary sale fits inside that, its owners need not
/// take what a buyer in town would pay this month. A firm one month late used to go by that, and sold for 5% of its asking price.
pub fn time_to_sell(r: &Rival) -> bool { T::NOTICE_M + T::FORECLOSE_M - r.stressMs.map_or(0.0, |v| v.0) >= SALE_M }

/// WHAT IT CAN PAY ITS BILLS WITH. A firm whose rents do not cover its bills has to have sold a building before its money runs
/// out, so under a sale's months of the gap it is under pressure; so is one that cannot meet a month's bills from what it can
/// reach (its cash, its line, its partners), or whose lender is holding its rents back after a failed loan test.
fn short_of_money(s: &GameState, r: &Rival, m: &mark::BookMark) -> Option<String> {
    let rows = super::firmbills::rows_of(s, &r.id);
    if rows.iter().any(|x| x.test.as_ref().is_some_and(|t| t.sweep == Some(true))) { return Some(format!("{} failed a loan test. Its lender is holding back the rent.", r.name)); }
    let owing = super::firmbills::Owing::of(s, r, &rows);
    let bills = max(0.0, owing.uses - super::firmbills::committed_equity(s, r)) / 12.0;
    let gap = max(0.0, bills - owing.noi12 / 12.0);
    let wants = max(bills, gap * SALE_M);
    if r.cash.0 >= wants { return None; }
    let reach = max(0.0, r.cash.0) + max(0.0, super::workout::line_room(s, r, m.aum, m.noi, m.land_v)) + super::workout::recallable(s, r);
    if reach >= wants { return None; }
    Some(if gap > 0.0 { format!("{} runs {} short a month and has {} of cash and credit.", r.name, money(gap), money(reach)) }
        else { format!("{} has {} of cash and credit against {} of bills a month.", r.name, money(reach), money(bills)) })
}

fn situation_of(s: &GameState, r: &Rival, m: &mark::BookMark) -> (Situation, String) {
    let ltv = m.ltv;
    let st = r.stressMs.map_or(0.0, |v| v.0);
    if st > 0.0 {
        return (Situation::Distressed, format!("{} is {} month{} behind on debt service. {}",
            r.name, number_to_string(st), if st == 1.0 { "" } else { "s" },
            if time_to_sell(r) { "Its owners still have time to sell the buildings before the lender takes them." } else { "Too late for an ordinary sale. The board would sell the company to avoid foreclosure." }));
    }
    let ceiling = ltv_ceiling(s, r);
    if ltv > ceiling * 0.92 {
        return (Situation::Strained, format!("{} is at {}% leverage against a {}% limit. The board is open to a sale.",
            r.name, to_fixed(ltv * 100.0, 0), to_fixed(ceiling * 100.0, 0)));
    }
    if let (Some(o), Some(mo)) = (r.occ, r.mktOcc) {
        if o.0 < mo.0 - 0.08 {
            return (Situation::Strained, format!("{} buildings are {}% leased against a market at {}%.",
                poss(&r.name), to_fixed(o.0 * 100.0, 0), to_fixed(mo.0 * 100.0, 0)));
        }
    }
    if let Some(why) = short_of_money(s, r, m) { return (Situation::Strained, why); }
    (Situation::Healthy, format!("{} is performing and under no pressure to sell.", r.name))
}

/// A job that cannot change hands with the company: one on land the firm does not own.
fn job_off_its_land<'a>(s: &'a GameState, r: &Rival) -> Option<&'a GameStateCityJobsItem> {
    s.cityJobs.as_deref().unwrap_or(&[]).iter().find(|j| j.firmId.as_deref() == Some(r.id.as_str()) && j.orphaned != Some(true) && (j.groundLease == Some(true) || !r.bbls.contains(&j.bbl)))
}
/// The firm's job on one of its own lots, running or stopped.
pub fn job_on<'a>(s: &'a GameState, firm: &str, bbl: &str) -> Option<&'a GameStateCityJobsItem> {
    s.cityJobs.as_deref().unwrap_or(&[]).iter().find(|j| j.bbl == bbl && j.firmId.as_deref() == Some(firm) && j.groundLease != Some(true))
}

/// takeprivate.ts blockers: whether anything stops the deeds moving (the reason's text is the screens').
fn blocked(s: &GameState, r: &Rival) -> bool {
    if job_off_its_land(s, r).is_some() { return true; }
    for b in &r.bbls {
        if s.holdings.get(b).is_some() { return true; }
        if s.cityGroundLeases.as_ref().is_some_and(|g| g.get(b).is_some()) || s.civicLand.as_ref().is_some_and(|c| c.get(b).is_some()) { return true; }
        if s.notes.as_ref().is_some_and(|ns| ns.iter().any(|n| &n.bbl == b)) { return true; }
        if s.talks.as_ref().is_some_and(|t| t.get(b).is_some()) { return true; }
    }
    false
}

/// What tickTakePrivateApproach reads of takePrivateQuote.
#[derive(Debug)]
pub struct Quote { /// the deeds as the quote lists them (by value, highest first), each at its conveyed value; a site with a job on it at what it sells for
    pub deed_values: Vec<(String, f64)>, /// the book marked (markRival's aum, rounded)
    pub book_mark: f64, pub available: bool, pub situation: Situation, pub situation_why: String, pub deeds: usize, pub gross: f64, pub debt: f64, pub cash: f64, pub nav: f64, pub keep: f64, pub ask: f64,
    /// the deeds in the quote's order: (bbl, address, value, land) — what a closing conveys, leg by leg
    pub deed_rows: Vec<(String, String, f64, bool)>,
    /// the tenants' deposits that come across with the rolls (Σ depositsOn of each deed's vessel)
    pub deposits: f64,
    /// the month its board hears an offer of yours under its asking price again, while it does not
    pub cool: Option<f64>,
    /// why it is not for sale (TypeScript's `why`), when it is not
    pub why: Option<String>,
    pub id: String, pub name: String, pub capital: String, pub property_equity: f64,
    /// WHOEVER BUYS THE FIRM PAYS ITS LOANS OFF, AND BORROWS ON THE BUILDINGS ON ITS OWN NAME: what paying them early costs on
    /// each loan's own terms, as selling its building would (rivaldebt.rs exit_penalty); and the loans, which a competitor pays
    /// off with new ones for what is owed today (rivaldebt.rs borrowed_again). (You choose your own: actions/takeprivate.rs.)
    pub early: f64, pub owing: Vec<super::rivaldebt::Owing>,
    /// Σ what each deed leaves its owners without this buyer (`without_you`: the keep's sum, before the debt and the cash)
    pub reserve: f64,
    /// what anyone can work out: the deeds sold one by one at their appraisals, less what selling costs, the debt, plus the cash
    pub apart: f64,
    /// how many of the deeds are on the market by themselves, and what those are listed for
    pub on_sale: usize, pub on_sale_ask: f64,
    /// the equity its jobs under way still ask of whoever owns them
    pub to_build: f64 }

/// WHAT ITS OFFICE COSTS THE OWNERS OF A BUILDING THEY KEEP: a share of the firm's own overhead for as long as its plan holds
/// the building, in today's money at the plan's rate. No building's value carries it, so a firm that goes on is worth its
/// buildings less its office: analysts of property companies price overhead apart from the buildings too
/// (Green Street, https://greenstreet.com/insights/valuation-methodology). A buyer with an office of its own does not take
/// on the fixed part of it.
fn office_of(yr: f64, years: Option<f64>, rate: f64, growth: f64) -> f64 {
    let a = (1.0 + growth) / (1.0 + rate);
    match years {
        Some(y) if (a - 1.0).abs() < 1e-9 => yr * max(0.0, y),
        Some(y) => yr * a * (1.0 - crate::fmath::pow(a, max(0.0, y))) / (1.0 - a),
        None if a < 1.0 => yr * a / (1.0 - a),
        None => f64::INFINITY,
    }
}
/// What the owners would put in their pocket from one building without this buyer, before their tax, which they owe on
/// either sale: sold by itself at its appraisal, or kept with its share of the office. Selling a building pays off its loan early
/// and owes the penalty. A firm behind on its debt cannot
/// keep them: it sells at its appraisal while there is time (`time_to_sell`), and after that goes by what its broker says a buyer
/// in town would pay and could pay today (bidround::forced_sale_ask). One it has already listed under its appraisal fetches no
/// more than it asks for it.
#[allow(clippy::too_many_arguments)]
fn without_you(s: &GameState, lp: &LandPx, recs: room::Recs, r: &Rival, rec: &ParcelRecord, b: &str, value: f64, sit: Situation, grade: &'static str,
    lot: Option<&firmplans::Lot>, office_yr: f64, listed: Option<f64>) -> f64 {
    let net = |px: f64| max(0.0, px - firmplans::street_sale_cost(px, s)) - super::rivaldebt::exit_penalty(s, r, b);
    if let Some(px) = listed.filter(|px| *px < value && (sit != Situation::Distressed || time_to_sell(r))) { return net(px); }
    if sit == Situation::Distressed && time_to_sell(r) { return net(value); }
    if sit == Situation::Distressed { return net(super::bidround::forced_sale_ask(s, lp, recs, rec, b, max(1.0, value), lot)); }
    let t = seller::seller_terms(s, lp, recs, r, rec, b, max(1.0, value), SaleWhy::Voluntary, Some(grade), lot);
    let kept = t.stay.map_or(0.0, |k| k.worth + k.tax - office_of(office_yr, k.years, k.rate, s.econ.nat.as_ref().map_or(0.02, |n| n.inflExp.0)));
    max(net(value), kept)
}

/// One firm's quote on the state as it stands (None: no such firm).
pub fn quote_now(s: &GameState, p: &crate::state::JsMap<ParcelRecord>, firm_id: &str) -> Option<Quote> {
    let r = s.rivals.iter().find(|x| x.id == firm_id)?;
    let mk = super::land::market_of(&s.econ);
    let lp = LandPx::new(&s.econ, mk.as_ref());
    let snap = std::cell::RefCell::new(super::lots::TownSnap::new(s, p));
    let recs = |b: &str| super::lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
    Some(take_private_quote(s, &lp, &recs, mk.as_ref(), r))
}
/// The same of a site with a job on it: sold with the work to the town's builders, or, by a firm that can, finished.
#[allow(clippy::too_many_arguments)]
fn job_without_you(s: &GameState, lp: &LandPx, recs: room::Recs, r: &Rival, rec: &ParcelRecord, b: &str, j: &GameStateCityJobsItem, lot_v: f64, sells: f64, office_yr: f64, sit: Situation,
    lot: Option<&firmplans::Lot>, mk: Option<&crate::land::market::Market>) -> f64 {
    let net = |px: f64| max(0.0, px - firmplans::street_sale_cost(px, s)) - super::rivaldebt::exit_penalty(s, r, b);
    if sit == Situation::Distressed && !time_to_sell(r) {
        return net(super::orphans::site_sells_for(s, j, rec, mk, super::bidround::forced_sale_ask(s, lp, recs, rec, b, max(1.0, lot_v), lot)));
    }
    if sit == Situation::Distressed || j.orphaned == Some(true) { return net(sells); }
    // (finished, less its share of the office until it opens)
    let office = office_yr * max(0.0, j.deliverM.0 - s.month.0) / 12.0;
    max(net(sells), mk.map_or(0.0, |mk| super::orphans::frame_bid(s, r, j, rec, mk)) - office)
}

/// takeprivate.ts takePrivateQuote, the numbers (pure: reads the state, draws nothing, writes nothing). Each deed as it
/// conveys (the firm's grade). THE LEAST A BOARD TAKES IS WHAT ITS OWNERS HAVE WITHOUT THE BUYER (`keep`), as with the owner
/// of one building; it opens at net asset value, a building already listed for less counted at that, or at the owners' own where it is more. It used to refuse any price under net asset
/// value, though it could not have got that by selling: 33 of 35 firms bought in replayed games cost exactly that, those in
/// default too (FINDINGS_STRATEGIES.md).
pub fn take_private_quote(s: &GameState, lp: &LandPx, recs: room::Recs, mk: Option<&crate::land::market::Market>, r: &Rival) -> Quote {
    let m = mark::mark_rival(s, lp, recs, r);
    let (sit, situation_why) = situation_of(s, r, &m);
    let office_yr = 12.0 * super::firmbills::office_cost_monthly(s, r, m.aum);
    let (mut deeds, mut gross, mut reserve, mut apart, mut asked) = (0usize, 0.0, 0.0, 0.0, 0.0);
    let (mut on_sale, mut on_sale_ask) = (0usize, 0.0);
    let mut listed: Vec<(String, f64)> = Vec::new();
    let mut rows: Vec<(String, String, f64, bool)> = Vec::new();
    let mut deposits = 0.0;
    let (mut early, mut owing) = (0.0, Vec::new());
    for b in &r.bbls {
        let Some(rec): Option<ParcelRecord> = recs(b) else { continue };
        let grade = mark::asset_grade(s, r, &rec);
        // the value and the vessel the deed conveys on (leasing.ts conveyedDeed): its deposits come across with it
        let (stands, vessel) = appraise::conveyed_deed(s, lp, &rec, false, Some(grade));
        // (a site with a job on it carries the work at cost, as the firm's own balance sheet does: mark.rs wip_of)
        let job = job_on(s, &r.id, b);
        let value = stands + job.map_or(0.0, mark::work_on);
        deposits += vessel.tenants.iter().fold(0.0, |a, t| a + t.deposit.map_or(0.0, |v| v.0));
        let land = rec.class == crate::state::types::AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan());
        rows.push((b.clone(), rec.address.clone(), round(value), land));
        if let Some(x) = s.cityLoans.as_ref().and_then(|l| l.get(b)).filter(|x| x.obligorId == r.id && x.balance.0 > 0.0 && x.heldBy.is_none()) {
            let noi = if land { 0.0 } else { super::holding::holding_noi_yr(&rec, &s.econ, &vessel, s.month.0) };
            early += super::rivaldebt::exit_penalty(s, r, b);
            owing.push(super::rivaldebt::Owing { bbl: b.clone(), lender: x.lender.clone(), kept: super::rivaldebt::kept(x.balance.0, x.share), sound: x.status == crate::state::types::CityLoanStatus::Current, owed: x.balance.0, value: stands, noi, klass: x.klass.clone(), read: super::balloon::read_of(s, &rec, Some(grade)) });
        }
        deeds += 1;
        let sells = job.map_or(value, |j| super::orphans::site_sells_for(s, j, &rec, mk, stands));
        listed.push((b.clone(), round(sells)));
        apart += round(sells) - firmplans::street_sale_cost(round(sells), s);
        gross += round(value);
        let lot = mk.and_then(|mk| firmplans::lot_of(s, &rec, mk));
        // (nobody pays the company more for a building than the building is on the market for)
        let listing = s.listings.iter().find(|l| l.bbl == *b && l.ask.0 > 0.0).map(|l| l.ask.0);
        if let Some(px) = listing { on_sale += 1; on_sale_ask += px; }
        asked += listing.map_or(round(value), |px| min(px, round(value)));
        if let Some(j) = job {
            reserve += round(job_without_you(s, lp, recs, r, &rec, b, j, stands, listing.map_or(sells, |px| min(px, sells)), office_yr * max(0.0, value) / max(1.0, m.aum), sit, lot.as_ref(), mk));
            continue;
        }
        reserve += round(without_you(s, lp, recs, r, &rec, b, value, sit, grade, lot.as_ref(), office_yr * max(0.0, value) / max(1.0, m.aum), listing));
    }
    if sit == Situation::Distressed && time_to_sell(r) {
        // what it runs short by while its buildings sell: interest and its office over its rents. (Principal it does not pay is
        // still in the debt taken off below.)
        let owing = super::firmbills::Owing::of(s, r, &super::firmbills::rows_of(s, &r.id));
        reserve -= round(max(0.0, -owing.income_mo) * SALE_M);
    }
    let debt = max(0.0, round(r.debt.0));
    let cash = round(r.cash.0);
    let property_equity = gross - debt;
    let nav = property_equity + cash;
    let keep = max(1.0, reserve - debt + cash);
    // (to the thousand above: rounded under what the owners would keep, a board refused its own asking price. A price the
    // thousand would swallow is told to the dollar, and is one)
    let worth = max(asked - debt + cash, keep);
    let ask = if worth < 10_000.0 { max(1.0, round(worth)) } else { (worth / 1000.0).ceil() * 1000.0 };
    let cool = s.takePrivate.as_ref().and_then(|t| t.cool.as_ref()).and_then(|c| c.get(&r.id)).map(|v| v.0).filter(|c| s.month.0 < *c);
    let available = r.failedM.is_none() && deeds > 0 && capital_of(r) != "owner_user" && !(property_equity <= 0.0)
        && !blocked(s, r);
    // deeds.sort((a, b) => b.value - a.value), in V8's order (a NaN difference reads as a tie there)
    super::firmops::js_sort_by(&mut listed, |a, b| b.1 - a.1);
    super::firmops::js_sort_by(&mut rows, |a, b| b.2 - a.2);
    let why = if available { None } else { Some(not_for_sale(s, recs, r, deeds, property_equity)) };
    Quote { early: round(early), owing, cool, deed_values: listed, book_mark: round(m.aum), available, situation: sit, situation_why, deeds, gross, debt, cash, nav, keep, ask,
        deed_rows: rows, deposits, why, id: r.id.clone(), name: r.name.clone(), capital: capital_of(r), property_equity, reserve, on_sale, on_sale_ask, to_build: super::firmbills::committed_equity(s, r), apart: apart - round(early) - debt + cash }
}

/// takePrivateQuote's refusals, in its order (with takeprivate.ts blockers): why the firm is not for sale.
fn not_for_sale(s: &GameState, recs: room::Recs, r: &Rival, deeds: usize, property_equity: f64) -> String {
    if r.failedM.is_some() {
        return if r.takenPrivateM.is_some() { "You already own this firm.".into() } else { format!("{} has failed. Its assets are with the receiver.", r.name) };
    }
    if deeds == 0 { return format!("{} owns no buildings.", r.name); }
    if capital_of(r) == "owner_user" {
        return format!("{} owns its own premises and is not a real estate firm. It is not for sale.", r.name);
    }
    if property_equity <= 0.0 {
        return format!("{} buildings no longer cover their loans. There is no equity to sell. The lenders control the buildings.", poss(&r.name));
    }
    if let Some(j) = job_off_its_land(s, r) {
        return format!("{} is building on land it does not own. The company cannot be sold before {}, when the job is due.", r.name, super::econ::month_label(j.deliverM.0));
    }
    for b in &r.bbls {
        let addr = recs(b).map_or_else(|| b.clone(), |x| x.address.clone());
        if s.holdings.get(b).is_some() { return format!("The record shows you already own {addr}. The title company will not close until that is corrected."); }
        if s.cityGroundLeases.as_ref().is_some_and(|g| g.get(b).is_some()) || s.civicLand.as_ref().is_some_and(|c| c.get(b).is_some()) { return format!("{addr} is on leased or city land, so it cannot be sold with the company."); }
        if s.notes.as_ref().is_some_and(|ns| ns.iter().any(|n| &n.bbl == b)) { return format!("You hold the loan on {addr}. Settle that loan before buying the borrower."); }
        if s.talks.as_ref().is_some_and(|t| t.get(b).is_some()) { return format!("You are already negotiating for {addr}. Finish or walk from that deal first."); }
    }
    String::new()
}

/// takeprivate.ts tickTakePrivateApproach: once a year (July), at most one call every three years, a board whose
/// situation is a reason to sell has its banker ring the player, when the cheque is inside what it could raise.
pub fn tick_take_private_approach(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>) {
    let month = s.month.0;
    if let Some(tp) = s.takePrivate.as_mut() {
        if tp.offer.as_ref().is_some_and(|o| month > o.expiresM.0) { tp.offer = None; }
    }
    if s.gameOver.val().is_some() || month % 12.0 != 6.0 { return; }
    let tp = s.takePrivate.as_ref();
    if tp.is_some_and(|t| t.offer.is_some()) { return; }
    if let Some(l) = tp.and_then(|t| t.lastApproachM) { if month - l.0 < 36.0 { return; } }
    if !super::econ::news_chance(s, "take-private-approach", 0.5) { return; }
    let purse = {
        super::credit::loc_memo_clear();
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = super::streetmonth::DeskViews::new(p);
        super::credit::fundable_now(s, &mut dv, p, &mut snap, true)
    };
    if purse <= 0.0 { return; }
    if s.holdings.len() < 2 { return; }
    let best: Option<(usize, Quote)> = {
        let s: &GameState = s;
        let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
        let mk = super::land::market_of(&s.econ);
        let lp = LandPx::new(&s.econ, mk.as_ref());
        let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
        let tax = firmplans::transfer_tax_rate(s);
        let mut best: Option<(usize, Quote)> = None;
        for (i, r) in s.rivals.iter().enumerate() {
            if r.failedM.is_some() { continue; }
            if r.bbls.len() < 2 || capital_of(r) == "owner_user" { continue; }
            if let Some(c) = s.takePrivate.as_ref().and_then(|t| t.cool.as_ref()).and_then(|c| c.get(&r.id)) { if month < c.0 { continue; } }
            let aum = r.aum.map_or(0.0, |v| v.0);
            let eq = aum - r.debt.0;
            if eq <= 0.0 { continue; }
            let est = (eq + r.debt.0) * 0.40 + aum * 0.026;
            if est > purse { continue; }
            let q = take_private_quote(s, &lp, &recs, mk.as_ref(), r);
            if !q.available || q.situation == Situation::Healthy { continue; }
            let need_est = (q.ask - q.cash + q.debt) * 0.42 + q.gross * tax + q.to_build;
            if need_est > purse { continue; }
            if best.as_ref().is_none_or(|(_, b)| q.gross > b.gross) { best = Some((i, q)); }
        }
        best
    };
    let Some((i, q)) = best else { return };
    let (id, name) = (s.rivals[i].id.clone(), s.rivals[i].name.clone());
    let tp = s.takePrivate.get_or_insert_with(|| GameStateTakePrivate { cool: None, lastApproachM: None, offer: None, done: None, bids: None, lapsed: None });
    tp.lastApproachM = Some(JsNum(month));
    tp.offer = Some(GameStateTakePrivateOffer { firmId: id, name: name.clone(), m: JsNum(month), expiresM: JsNum(month + 4.0), ask: JsNum(q.ask), why: q.situation_why.clone() });
    let text = format!("Company for sale · {name}: banker approached you. {} Ask {}: {} buildings appraised at {}, {} debt, {} cash. Details on the Competitors page.",
        q.situation_why, money(q.ask), q.deeds, money(q.gross), money(q.debt), money(q.cash));
    s.news.insert(0, NewsItem { q: JsNum(month), kind: NewsItemKind::from_js("deal").unwrap(), text, bbl: None, why: None, lease: None });
}

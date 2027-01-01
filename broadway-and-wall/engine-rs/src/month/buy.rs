//! Your purchase (actions.ts executePurchase): the pieces it reads before and around the closing. The paper a
//! deed conveys with (incomingDeposits, conveyedGrade), the fund's share and the cheques a split purchase writes
//! (fund.ts fundSplitOf, fundEntitlement, splitCheques, recordAllocation), the shop that introduced it (broker.ts
//! creditBrokerFee), the firm as the paper names it (firm.ts firmName, describeFirm), the reserve your raises
//! hold (investors.ts heldByRaises), and the coupon a desk matches (debt.ts playerRate).
//! `buy_quote` waits on loans' widened `quote` (playerquote.rs).
#![allow(non_snake_case)]
use crate::state::types::*;
use crate::state::JsNum;
use crate::jsnum::{max, min, round};

fn cond_grade(idx: f64) -> &'static str { for &(g, lo) in super::tables::COND_BANDS { if idx >= lo { return g; } } "obsolete" }

/// The paper a deed conveys with: the listing's disclosed roll, else an approach the owner did not refuse.
enum Paper<'a> { Listing(&'a Listing), Approach(&'a Approach) }
fn paper_of<'a>(s: &'a GameState, bbl: &str) -> Option<Paper<'a>> {
    if let Some(l) = s.listings.iter().find(|l| l.bbl == bbl) { if l.roll.is_some() || l.occ.is_some() { return Some(Paper::Listing(l)); } }
    let ap = s.approaches.get(bbl)?;
    if !ap.refused && (ap.roll.is_some() || ap.occ.is_some()) { Some(Paper::Approach(ap)) } else { None }
}
impl Paper<'_> {
    fn roll(&self) -> Option<&Vec<Tenant>> { match self { Paper::Listing(l) => l.roll.as_ref(), Paper::Approach(a) => a.roll.as_ref() } }
    fn cond(&self) -> Option<ListingCond> { match self { Paper::Listing(l) => l.cond, Paper::Approach(a) => a.cond } }
}

/// actions.ts incomingDeposits: the tenants' security deposits that come with the deed (its disclosed roll).
pub fn incoming_deposits(s: &GameState, bbl: &str) -> f64 {
    let Some(p) = paper_of(s, bbl) else { return 0.0 };
    match p.roll() { Some(r) if !r.is_empty() => r.iter().fold(0.0, |a, t| a + t.deposit.map_or(0.0, |d| d.0)), _ => 0.0 }
}

/// actions.ts conveyedGrade: the grade the deed conveys at, the paper's when a roll was disclosed, a distressed
/// building's a step down when it was not.
pub fn conveyed_grade(s: &GameState, rec: &ParcelRecord, bbl: &str) -> &'static str {
    if let Some(c) = paper_of(s, bbl).and_then(|p| p.cond()) { return c.as_str(); }
    let g = super::flats::grade_of(s, rec);
    let distress = s.listings.iter().find(|l| l.bbl == bbl).is_some_and(|l| l.distress == Some(true));
    if distress && rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 {
        let idx = super::holding::cond_idx_for_grade(s, rec, Some(g));
        return cond_grade(max(0.30, idx - 0.10));
    }
    g
}

fn live_fund(s: &GameState) -> Option<&PlayerFund> {
    let f = s.fund.as_ref().and_then(|f| f.val())?;
    if f.settled == Some(true) || s.month.0 > f.investEndM.0 { None } else { Some(f) }
}
/// The split picked for this deal, or set for the next one.
fn split_set(s: &GameState, bbl: &str) -> Option<f64> {
    s.fundPicks.as_ref().and_then(|m| m.get(bbl)).copied().or(s.fundSplit).map(|v| v.0).or(s.fundPay.map(|on| if on { 1.0 } else { 0.0 }))
}
/// fund.ts fundSplitOf: the fund's share of this purchase, 0-1, while the fund is buying. Your pick on the deal; else
/// the split a save or a test set for the next deal; else the fund, when it can pay for all of it with the largest
/// loan in town, and you when it cannot.
pub fn fund_split_of(s: &GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, price: f64) -> f64 {
    let Some(f) = live_fund(s) else { return 0.0 };
    if let Some(v) = split_set(s, bbl) { return if v.is_finite() { max(0.0, min(1.0, v)) } else { 0.0 }; }
    // (a deposit it has already paid is its money too)
    let posted = s.talks.as_ref().and_then(|t| t.get(bbl)).and_then(|t| t.fundDeposit).map_or(0.0, |v| v.0);
    let have = max(0.0, f.cash.0) + max(0.0, f.uncalled.0) + posted;
    let mut c = s.clone();
    let rec = { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, bbl) };
    let fits = |eq: f64| eq <= have && rec.as_ref().is_none_or(|r| super::fundlimits::buy_refusal(s, p, r, eq).is_none());
    if fits(buy_quote(&mut c, p, bbl, price, "cash", 1.0).equity) { return 1.0; }
    let can = super::quote::products().any(|d| !d.mezz && { let q = buy_quote(&mut c, p, bbl, price, d.id, 1.0); q.principal > 0.0 && fits(q.equity) });
    if can { 1.0 } else { 0.0 }
}
/// The least equity a building asks for, all cash or on any loan on offer up to `most`.
fn least_equity(c: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, price: f64, most: f64) -> f64 {
    let cash = buy_quote(c, p, bbl, price, "cash", 1.0).equity;
    super::quote::products().filter(|d| !d.mezz).fold(cash, |a, d| { let q = buy_quote(c, p, bbl, price, d.id, 1.0); if q.principal > 0.0 { min(a, q.equity + max(0.0, q.principal - most)) } else { a } })
}
/// WHY THE FUND MAY NOT BUY THIS AT ANY LOAN ON OFFER, asked before its deposit is paid: the limit it breaks with the largest loan
/// it may take (fundlimits.rs). The closing said so first, and a $25K deposit was lost to it. The land it has signed for counts
/// as the land it holds does.
pub fn fund_cannot(s: &GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, price: f64, split: f64) -> Option<String> {
    use super::fundlimits as L;
    if !(split > 0.0) { return None; }
    L::bound(s)?;
    let rec_of = |b: &str| { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, b) };
    let rec = rec_of(bbl)?;
    let mut c = with_parents(s, price);
    let (owed, worth) = { let mut dv = super::streetmonth::DeskViews::new(p); let mut snap = super::lots::TownSnap::new(s, p); L::loans(&mut c, &mut dv, p, &mut snap) };
    let part = |c: &mut GameState, b: &str, px: f64, k: f64| k * least_equity(c, p, b, px, max(0.0, L::LOANS * (worth + px * k) - owed) / k);
    let mine = part(&mut c, bbl, price, split);
    let signed: Vec<(String, f64)> = s.talks.iter().flat_map(|t| &t.0).filter(|(b, t)| &**b != bbl && t.agreed == Some(true)).filter_map(|(b, t)| Some((b.to_string(), t.agreedPrice?.0))).collect();
    let mut land = 0.0;
    if L::is_land(&rec) { for (b, px) in signed {
        let k = fund_split_of(s, p, &b, px);
        if k > 0.0 && rec_of(&b).is_some_and(|r| L::is_land(&r)) { land += part(&mut c, &b, px, k); }
    } }
    L::buy_refusal(s, p, &rec, mine).or_else(|| if land > 0.0 { L::land_refusal(s, p, land + mine) } else { None })
}
/// The deal's split, kept on the deal: what you or the default chose, from the deposit to the closing.
pub fn pick_split(s: &mut GameState, bbl: &str, split: f64) {
    if live_fund(s).is_some() { s.fundPicks.get_or_insert_with(crate::state::JsMap::new).set(bbl, JsNum(split)); }
}
/// The deal is over, bought or lost: its pick goes with it.
pub fn drop_pick(s: &mut GameState, bbl: &str) {
    if let Some(m) = s.fundPicks.as_mut() { m.remove(bbl); if m.is_empty() { s.fundPicks = None; } }
}
/// fund.ts fundEntitlement: the share of a purchase's equity the fund's LPA gives it.
pub fn fund_entitlement(s: &GameState, equity: f64) -> f64 {
    let Some(f) = live_fund(s) else { return 0.0 };
    if !(equity > 0.0) { return 0.0; }
    max(0.0, min(1.0, (max(0.0, f.cash.0) + max(0.0, f.uncalled.0)) / equity))
}
/// fund.ts splitCheques: the cheques a split purchase writes.
pub struct Cheques { pub fund_part: f64, pub from_fund_cash: f64, pub fund_call: f64, pub sponsor_part: f64, pub fund_short: bool, pub sponsor_short: bool, pub entitled: f64 }
pub fn split_cheques(s: &GameState, equity: f64, split: f64, sponsor_can_raise: f64) -> Cheques {
    let f = s.fund.as_ref().and_then(|f| f.val());
    let fund_part = if split >= 1.0 { equity } else if split > 0.0 { round(equity * split) } else { 0.0 };
    let (cash, uncalled) = (f.map_or(0.0, |f| f.cash.0), f.map_or(0.0, |f| f.uncalled.0));
    let sponsor_part = equity - fund_part;
    Cheques {
        fund_part, from_fund_cash: max(0.0, min(fund_part, cash)), fund_call: max(0.0, min(uncalled, fund_part - cash)), sponsor_part,
        fund_short: fund_part > 0.0 && cash + uncalled < fund_part, sponsor_short: sponsor_part > 0.0 && sponsor_can_raise < sponsor_part,
        entitled: fund_entitlement(s, equity),
    }
}
/// fund.ts recordAllocation: a purchase that gave the fund less than its entitlement goes on the record.
pub fn record_allocation(s: &mut GameState, bbl: &str, address: &str, equity: f64, fund_share: f64, entitled: f64) -> bool {
    if !(entitled > 0.0) || fund_share * equity >= entitled * equity - 1.0 { return false; }
    // a fund with limits: a deal too small to matter to it is no conflict, and each one within two years costs more
    let times = match super::fundlimits::bound(s) {
        Some(f) if equity < super::fundlimits::SMALL * f.size.0 => return false,
        Some(_) => Some(JsNum(super::fundlimits::repeat_cost(s))).filter(|v| v.0 > 1.0),
        None => None,
    };
    let m = s.month;
    s.fundConflicts.get_or_insert_with(Vec::new).push(GameStateFundConflictsItem { m, bbl: bbl.into(), address: address.into(), fundShare: JsNum(fund_share),
        entitled: JsNum(entitled), equity: JsNum(round(equity)), times });
    let pct = |x: f64| crate::fmt::number_to_string(round(x * 100.0));
    let text = format!("Allocation conflict · {address}: your fund was entitled to {}% of this deal and got {}%. Its investors will see it in the next report.",
        pct(entitled), pct(fund_share));
    s.news.insert(0, NewsItem { q: m, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
    true
}

/// broker.ts creditBrokerFee: a closing paid a fee through this parcel's shop.
pub fn credit_broker_fee(s: &mut GameState, bbl: &str) {
    let id = super::beliefs::broker_id_for(s, bbl);
    super::listings::rel_for(s, &id);
    let m = s.month;
    if let Some(rel) = s.brokerRel.as_mut().and_then(|r| r.get_mut(&id)) { rel.fees.0 += 1.0; rel.lastFeeM = m; }
    let class = super::lots::with_parcels(|p| { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, bbl) }).map(|r| r.class.as_str());
    if let Some(c) = class { super::listings::note_look(s, &id, c, true); }
}

/// firm.ts firmName.
pub fn firm_name(s: &GameState) -> String { s.firm.as_ref().map_or_else(|| "You".into(), |f| f.name.clone()) }
/// firm.ts describeFirm: the firm as a newspaper introduces it, its name and its most quotable true thing.
pub fn describe_firm(s: &GameState, with_epithet: bool) -> String {
    let name = firm_name(s);
    if !with_epithet { return name; }
    // headlineEpithet: the heaviest (a stable sort, so the first of equals)
    let es = s.firm.as_ref().map_or(&[][..], |f| &f.epithets[..]);
    let mut best: Option<&Epithet> = None;
    for e in es { if best.is_none_or(|b| e.weight.0 > b.weight.0) { best = Some(e); } }
    let Some(e) = best else { return name };
    let yrs = ((s.month.0 - e.sinceM.0) / 12.0).floor();
    if yrs >= 8.0 { format!("{name}, {} for {} years,", e.text, crate::fmt::number_to_string(yrs)) } else { format!("{name}, {},", e.text) }
}

/// investors.ts heldByRaises: the cash your raises hold back for their closings.
pub fn held_by_raises(s: &GameState, except: Option<&str>) -> f64 {
    s.raises.as_ref().map_or(0.0, |m| m.0.iter().filter(|(b, _)| Some(b.as_str()) != except).fold(0.0, |t, (_, r)| t + r.reserve.map_or(0.0, |v| v.0)))
}

/// debt.ts playerRate: the coupon after the other desks' quotes are matched (the sheet's, and the matched).
#[allow(clippy::too_many_arguments)]
pub fn player_rate(s: &GameState, p: &super::quote::Product, sheet_pct: f64, amount: f64, price: f64, noi_yr: f64, read: super::quote::Reading, klass: Option<&str>,
    stab: Option<super::playerquote::StabView>, guarantor: Option<f64>, purse: Option<super::liquid::Purse>, appraisal: Option<f64>, old: Option<super::rivaldebt::PaidOff>) -> (f64, f64) {
    let r = player_rate_offers(s, p, sheet_pct, amount, price, noi_yr, read, klass, stab, guarantor, purse, appraisal, old);
    (r.0, r.1)
}
/// `player_rate`, and the quotes it was held to.
#[allow(clippy::too_many_arguments)]
pub fn player_rate_offers(s: &GameState, p: &super::quote::Product, sheet_pct: f64, amount: f64, price: f64, noi_yr: f64, read: super::quote::Reading, klass: Option<&str>,
    stab: Option<super::playerquote::StabView>, guarantor: Option<f64>, purse: Option<super::liquid::Purse>, appraisal: Option<f64>, old: Option<super::rivaldebt::PaidOff>) -> (f64, f64, Vec<super::quote::Contest>) {
    let offers = super::balloon::player_offers(s, p, price, noi_yr, read, klass, stab, guarantor, purse, appraisal, old, amount);
    let won = super::quote::Contest { lender: p.lender, product: p.id, rate_pct: sheet_pct, principal: amount, room: None, over: super::quote::over_usual(s, p, sheet_pct, amount, price, klass).all() };
    (super::quote::matched_rate(s, &won, &offers, amount, price, klass), sheet_pct, offers)
}

/// What a loan of `amount` on a building worth `value` costs you a year, all in: the coupon and what `over_usual` adds to it
/// over ten years, by which every offer in town is weighed. Like them (quote.rs spread_of), each loan is weighed over its own
/// benchmark: a floating coupon counts at the ten-year rate and its spread, not at today's short rate (`floating_for`), or a
/// floating loan would be the cheapest on the page whenever short rates are low and never the one the town takes.
pub fn all_in_cost_pct(s: &GameState, p: &super::quote::Product, rate_pct: f64, amount: f64, value: f64, klass: Option<&str>) -> f64 { all_in_of(s, p.id, rate_pct, &super::quote::over_usual(s, p, rate_pct, amount, value, klass)) }
pub fn all_in_of(s: &GameState, product: &str, rate_pct: f64, over: &super::quote::Over) -> f64 { crate::jsnum::fixed(rate_pct + floating_for(s, product) + over.all(), 2) }
/// What a floating loan's coupon is short of the same spread over the ten-year rate (under nought when short rates are higher); nothing on a fixed one.
pub fn floating_for(s: &GameState, product: &str) -> f64 { super::quote::spread_of(s, product, 0.0) + s.econ.indexRate.0 }

/// actions.ts buyQuote: the loan a desk writes you on a purchase, and what the closing asks of you.
#[derive(Clone, Debug, Default)]
pub struct BuyQuote {
    pub principal: f64, pub rate_pct: f64, pub sheet_pct: Option<f64>, pub equity: f64, pub deposits: f64, pub cap_premium: f64, pub points_fee: f64,
    pub bind: &'static str, pub ltv_cap: f64, pub uw_dscr: f64, pub appraised: f64, pub uw_basis: f64, pub overpay: f64, pub all_in_pct: f64,
    /// what it costs a year besides its rate, part by part
    pub over: super::quote::Over,
    pub uw_noi: f64, pub model_bound: bool, pub req_dscr: f64, pub stab_value: f64, pub stab_noi: f64,
    /// the dollars your cash after closing falls short of what this lender asks (liquid.rs), where that is why it lends nothing
    pub cash_short: f64,
    /// the share of its loan the lender keeps lending on these leases (balloon.rs collateral_haircut_why), and why less than all
    pub hair: f64, pub hair_why: Option<String>, pub sheet_why: Option<String>, pub advance_why: Option<String>, pub guarantor_why: Option<String>,
    /// the other lenders' quotes the rate was held to
    pub offers: Vec<super::quote::Contest>,
    /// the DSCR the note must keep, the months between its tests (None: every quarter), and the penalty for repaying it the day it closes
    pub keeps_dscr: f64, pub test_m: Option<f64>, pub prepay_now: f64,
}
fn nw(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>) -> f64 {
    let mut dv = super::streetmonth::DeskViews::new(p);
    let mut snap = super::lots::TownSnap::new(s, p);
    super::networth::net_worth(s, &mut dv, p, &mut snap)
}
/// What can be paid on a purchase: your cash and your line, a deposit paid already, and the fund's money unless you keep the
/// fund out of the deal.
fn reach(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str) -> f64 {
    let mut dv = super::streetmonth::DeskViews::new(p);
    let mut snap = super::lots::TownSnap::new(s, p);
    let paid = s.talks.as_ref().and_then(|t| t.get(bbl)).and_then(|t| t.deposit).map_or(0.0, |v| v.0);
    let own = super::credit::fundable_now(s, &mut dv, p, &mut snap, true) + paid;
    match live_fund(s) { Some(f) if split_set(s, bbl).is_none_or(|k| k > 0.0) => own + max(0.0, f.cash.0) + max(0.0, f.uncalled.0), _ => own }
}
pub fn buy_quote(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, price: f64, product: &str, lev: f64) -> BuyQuote {
    use super::{playerquote as pq, quote as qt};
    let rec = { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, bbl) };
    let closing = super::closingcost::paid(s, price);
    let deposits = incoming_deposits(s, bbl);
    let base = BuyQuote { equity: price + closing - deposits, deposits, bind: "none", uw_basis: price, hair: 1.0, ..Default::default() };
    let Some(rec) = rec.filter(|_| product != "cash") else { return base };
    let Some(prod) = qt::product_by_id(product).filter(|p| !p.mezz) else { return BuyQuote { bind: "closed", ..base }; };
    let grade = conveyed_grade(s, &rec, bbl);
    let ltv0 = |s: &GameState| pq::stated_ltv(s, &prod, None, None, qt::LossAt::default(), 1.0);
    let no_loan = |s: &GameState, bind: &'static str, rate: f64| BuyQuote { rate_pct: rate, bind, ltv_cap: ltv0(s), ..base.clone() };
    if !pq::product_open(s, &prod) || !qt::window_open(s, &prod) { return no_loan(s, "closed", 0.0); }
    let read = super::balloon::read_of(s, &rec, Some(grade));
    if !read.taken(&prod) { return no_loan(s, "condition", 0.0); }
    let appraised = super::planning::market_appraisal(s, p, &rec, bbl, Some(grade));
    let uw_basis = if appraised > 0.0 { min(price, appraised) } else { price };
    let overpay = max(0.0, price - uw_basis);
    let stab = super::balloon::stab_view_for(&rec, &s.econ, grade, uw_basis, None, super::appraise::ground_on(s, &rec));
    let uw_noi = super::room::in_place_noi(s, &rec, bbl, uw_basis);
    let g1 = nw(s, p);
    let q = pq::quote(s, &prod, uw_basis, uw_noi, Some(rec.class.as_str()), stab, Some(grade), Some(g1), Some(appraised));
    // (the lender has the rent roll whether or not the seller has shown it to you)
    let hair = read.kept;
    let hair_why = if hair < 1.0 { super::balloon::leases_read(s, &rec).1 } else { None };
    let offered = round(q.principal * hair);
    let levered = round(offered * max(0.0, min(1.0, lev)));
    if levered < max(super::tables::MIN_ACQ_LOAN, qt::loan_min(s, &prod)) {
        // your net worth, or the lender's own reason; a dial turned down meets the least it lends
        let why = if q.guarantor_constrained == Some(true) && lev >= 1.0 { "guarantor" } else if levered > 0.0 { "minloan" } else { q.none_why.unwrap_or("minloan") };
        return BuyQuote { appraised, uw_basis, overpay, ..no_loan(s, why, q.rate_pct) };
    }
    let principal = levered;
    let purse = super::liquid::asks(&prod).then(|| super::liquid::Purse { held: reach(s, p, bbl), uses: price + closing - deposits, loan: principal });
    let (left, cash_short) = super::liquid::writes(&s.econ, &prod, principal, q.rate_pct, purse);
    if !(left > 0.0) { return BuyQuote { appraised, uw_basis, overpay, cash_short, ..no_loan(s, "cash", q.rate_pct) }; }
    let g2 = nw(s, p);
    let (rate, sheet, offers) = player_rate_offers(s, &prod, q.rate_pct, principal, uw_basis, uw_noi, read, Some(rec.class.as_str()), stab, Some(g2), purse, Some(appraised), None);
    let ltv_cap = q.stated_ltv.unwrap_or_else(|| ltv0(s));
    let capped = ltv_cap * uw_basis;
    let cap_premium = super::ratecap::on_new(&s.econ, &prod, principal);
    let points_fee = round(principal * super::tables::get(super::tables::PRODUCT_POINTS, prod.id).unwrap_or(0.0));
    // The appraisal is named last but one: `capped` is already sized on it, so a loan under that was cut by the income
    // or by what this lender will lend one borrower, and saying "the appraisal" sends the player after the wrong thing.
    let bind = if q.guarantor_constrained == Some(true) { "guarantor" }
        else if q.stab_constrained == Some(true) { "stab" }
        else if q.dscr_constrained { "dscr" }
        else if q.dy_constrained { "dy" }
        else if q.principal < capped * 0.995 { "credit" }
        else if overpay > price * 0.005 { "appraisal" }
        else { "ltv" };
    let (keeps_dscr, test_m) = super::balloon::coverage_kept(s, &prod, Some(grade), principal, rate, uw_noi);
    let (_, _, prepay, prepay_m, _) = *super::tables::PRODUCT_TERMS.iter().find(|r| r.0 == prod.id).unwrap();
    let prepay_now = super::holderfloor::prepay_penalty(prepay, s.month.0 + prepay_m, principal, rate, prod.floating, s.month.0, &s.econ);
    let over = qt::over_usual(s, &prod, rate, principal, uw_basis, Some(rec.class.as_str()));
    BuyQuote {
        over, keeps_dscr, test_m: test_m.map(|m| m.0), prepay_now, cash_short,
        hair, hair_why, principal, rate_pct: rate, sheet_pct: Some(sheet), equity: price - principal + closing + cap_premium + points_fee - deposits, deposits, cap_premium, points_fee,
        bind, ltv_cap, uw_dscr: q.uw_dscr.unwrap_or(0.0), sheet_why: q.sheet_why.clone(), advance_why: q.advance_why.clone(), all_in_pct: all_in_of(s, prod.id, rate, &over),
        guarantor_why: q.guarantor_why.clone(), appraised, uw_basis, overpay, uw_noi,
        model_bound: q.model_constrained == Some(true),
        req_dscr: qt::required_dscr(s, &prod, Some(grade)), stab_value: stab.map_or(0.0, |v| v.value), stab_noi: stab.map_or(0.0, |v| v.noi_yr), offers,
    }
}

/// The market rate a loan is priced over: the short one for a floating loan, the long one for a fixed.
fn bench_of(s: &GameState, p: &super::quote::Product) -> f64 { if p.floating { super::pricing::short_index_of(&s.econ) } else { s.econ.indexRate.0 } }
/// What each lender offers on a deed the day its price is agreed. Read on a copy: a quote marks the books it reads.
pub fn loans_when_agreed(s: &GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, price: f64) -> Vec<LoanWhenAgreed> {
    use crate::state::JsNum;
    let mut c = s.clone();
    super::quote::products().filter(|pr| !pr.mezz).filter_map(|pr| {
        let q = buy_quote(&mut c, p, bbl, price, pr.id, 1.0);
        (q.principal > 0.0).then(|| LoanWhenAgreed { product: pr.id.to_string(), m: s.month, principal: JsNum(q.principal), ratePct: JsNum(q.rate_pct), bench: JsNum(bench_of(s, &pr)),
            ltvCap: JsNum(q.ltv_cap), noi: JsNum(q.uw_noi), appraised: JsNum(q.appraised) })
    }).collect()
}
/// A building you are buying as its owner's paper has it today: its NOI a year at the price, how full it is, and its roll. None for a lot, or with no paper.
pub fn income_on_paper(s: &GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, price: f64) -> Option<(f64, f64, Vec<Tenant>)> {
    use super::holding;
    let rec = super::lots::resolve_rec_only(p, s, bbl)?;
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return None; }
    let d = holding::disclosure_for(s, bbl)?;
    let h = holding::as_if_owned(s, bbl, price, &d, &rec);
    Some((holding::contract_noi_yr(&rec, &s.econ, &h, s.month.0), holding::physical_occ(&rec, &h), h.tenants.to_vec()))
}
/// THE BUILDING THE PRICE WAS FOR: kept, to say what has changed by the closing. The tenants that matter are those with a tenth of its rent
/// (leasingmonth.rs MAJOR_TENANT) that had not said they were leaving.
pub fn income_when_agreed(s: &GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, price: f64) -> Option<IncomeWhenAgreed> {
    let (noi, occ, roll) = income_on_paper(s, p, bbl, price)?;
    let rent = roll.iter().fold(0.0, |a, t| a + t.rentPsf.0 * t.sf.0);
    let tenants = roll.iter().filter(|t| !leaving(t) && t.rentPsf.0 * t.sf.0 >= super::leasingmonth::MAJOR_TENANT * rent).map(|t| t.name.clone()).collect();
    Some(IncomeWhenAgreed { noi: JsNum(round(noi)), occ: JsNum(occ), tenants })
}
/// It has given notice, or signed for space elsewhere.
pub fn leaving(t: &Tenant) -> bool { t.nonRenewM.is_some() || t.leavingFor.as_deref().is_some_and(|x| !x.is_empty()) }
/// A PRICE IS AGREED AND ITS BUYER ASKS FOR THE LOAN. A national lender that would write it keeps the money for it until the
/// closing (`asks`, lenders.rs `asked_by_you`), and short of capital asks its parent for the rest, as it does for a
/// competitor's loan it loses for want of capital (quote.rs note_shut_out), and has it when its month is struck: the closing
/// comes later than the handshake. Ten of twelve loans quoted on a building the day its price was agreed in the first month
/// were gone a month later, with the deposit paid; once they were raised, other borrowers had the money first. A lender another
/// one beats on both size and cost has no loan to find the money for. A local bank has no parent, and sells the part it cannot hold.
pub fn call_parents(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>) {
    use super::{quote as qt, rivaldebt};
    let deals: Vec<(String, f64)> = s.talks.iter().flat_map(|t| &t.0).filter(|(_, t)| t.agreed == Some(true)).filter_map(|(b, t)| Some((b.to_string(), t.agreedPrice?.0))).collect();
    let desks: Vec<(String, f64)> = s.lenders.as_deref().unwrap_or(&[]).iter().filter(|l| l.failedM.is_none()).map(|l| (l.name.clone(), max(0.0, rivaldebt::reach(l, rivaldebt::name_limit(s, l), rivaldebt::capital_for_you(s, l), rivaldebt::capital_for_you(s, l))))).collect();
    if deals.is_empty() { return; }
    let mut c = with_parents(s, deals.iter().fold(0.0, |a, d| max(a, d.1)));
    for (bbl, price) in &deals {
        // (lender, loan, what it costs all in)
        let loans: Vec<(usize, f64, f64)> = qt::products().filter(|pr| !pr.mezz).filter_map(|pr| {
            let k = desks.iter().position(|d| d.0 == pr.lender)?;
            let q = buy_quote(&mut c, p, bbl, *price, pr.id, 1.0);
            (q.principal > 0.0).then(|| (k, q.principal, qt::spread_of(s, pr.id, q.rate_pct) + q.over.all()))
        }).collect();
        let mut most: Vec<f64> = vec![0.0; desks.len()];
        for &(k, loan, cost) in loans.iter().filter(|x| national(&desks[x.0].0)) {
            if loans.iter().any(|o| (national(&desks[o.0].0) || desks[o.0].1 >= o.1) && o.1 >= loan && o.2 <= cost && (o.1 > loan || o.2 < cost)) { continue; }
            most[k] = max(most[k], loan);
        }
        // (each deal keeps its own: two that count the same money left one short)
        let asks: Vec<_> = desks.iter().zip(most).filter(|x| x.1 > 0.0).map(|(d, m)| (d.0.clone(), crate::state::JsNum(round(m)))).collect();
        if let Some(t) = s.talks.as_mut().and_then(|t| t.get_mut(bbl)) { t.asks = (!asks.is_empty()).then(|| crate::state::JsMap::of(asks)); }
    }
}
/// A lender that is one line of a national company, which can put more capital behind it.
fn national(lender: &str) -> bool { super::tables::get(super::tables::LENDER_PARENT, lender).is_some() }
/// The town as a purchase at this price will find it at its closing: each national lender's parent has put up what the loan takes.
fn with_parents(s: &GameState, price: f64) -> GameState {
    let mut c = s.clone();
    for l in c.lenders.iter_mut().flatten().filter(|l| l.failedM.is_none() && national(&l.name)) {
        let k = super::rivaldebt::target_capital(&l.name);
        let out = l.book.0 + [l.promised, l.wrote].iter().flatten().fold(0.0, |a, v| a + v.0);
        l.capital = crate::state::JsNum(max(l.capital.0, k * out) + k * price);
    }
    c
}
/// What has moved this lender's loan since the price was agreed, in words with the figures; None where nothing has to speak of.
pub fn loan_since_agreed(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, product: &str) -> Option<String> {
    use super::demand::money;
    let t = s.talks.as_ref()?.get(bbl)?.clone();
    let was = t.loans.as_ref()?.iter().find(|l| l.product == product)?.clone();
    let pr = super::quote::product_by_id(product)?;
    let q = buy_quote(s, p, bbl, t.agreedPrice?.0, product, 1.0);
    let far = |a: f64, b: f64, by: f64| (a - b).abs() > by * max(1.0, b.abs());
    let none = !(q.principal > 0.0);
    if !none && !far(q.principal, was.principal.0, 0.005) && (q.rate_pct - was.ratePct.0).abs() < 0.05 { return None; }
    let pc = |x: f64| format!("{}%", crate::fmt::to_fixed(x, 2));
    let share = |x: f64| format!("{}%", crate::fmt::to_fixed(x * 100.0, 0));
    let bench = bench_of(s, &pr);
    let mut why: Vec<String> = Vec::new();
    let mut moved = |k: &str, now: String, then: String| if now != then { why.push(format!("{k} {now}, was {then}")); };
    if !none || q.bind == "minloan" || q.bind == "income" {
        if far(q.uw_noi, was.noi.0, 0.005) && q.uw_noi != 0.0 { moved("NOI", money(q.uw_noi), money(was.noi.0)); }
        if far(q.appraised, was.appraised.0, 0.005) && q.appraised > 0.0 { moved("appraisal", money(q.appraised), money(was.appraised.0)); }
    }
    if (bench - was.bench.0).abs() >= 0.05 { moved("market rate", pc(bench), pc(was.bench.0)); }
    if !none {
        let margin = |r: f64, b: f64| r - b;
        if (margin(q.rate_pct, bench) - margin(was.ratePct.0, was.bench.0)).abs() >= 0.05 { moved("lender's margin", pc(margin(q.rate_pct, bench)), pc(margin(was.ratePct.0, was.bench.0))); }
    }
    if (q.ltv_cap - was.ltvCap.0).abs() >= 0.005 { moved("max LTV", share(q.ltv_cap), share(was.ltvCap.0)); }
    match q.bind {
        "guarantor" => why.push("your net worth limits it".into()),
        "cash" => why.push("your cash after closing is too low".into()),
        "capital" => why.push("the lender is short of capital".into()),
        "borrower" => why.push("the lender is at its limit for you".into()),
        "year" => why.push("the lender is at its limit for the year".into()),
        "closed" => why.push("the lender has stopped lending".into()),
        "condition" => why.push("the building's condition".into()),
        "minloan" if none => why.push("under its smallest loan".into()),
        "income" if none => why.push("NOI too low".into()),
        _ => if let Some(w) = q.advance_why.as_ref().filter(|w| !w.is_empty()) { why.push(w.clone()); },
    }
    let now = if none { "No loan now".to_string() } else { format!("Now {} at {}", money(q.principal), pc(q.rate_pct)) };
    Some(format!("{now}. It was {} at {} when you agreed the price in {}{}.", money(was.principal.0), pc(was.ratePct.0), super::econ::month_label(was.m.0),
        if why.is_empty() { String::new() } else { format!(": {}", why.join("; ")) }))
}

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

fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { s.rivals.iter().position(|r| r.bbls.iter().any(|b| b == bbl)) }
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
        let idx = if owner_of(s, &rec.bbl).is_some() { super::rent::initial_cond_idx(rec, s.month.0, Some(g)) } else { super::holding::cond_idx_for_grade(s, rec, Some(g)) };
        return cond_grade(max(0.30, idx - 0.10));
    }
    g
}

fn live_fund(s: &GameState) -> Option<&PlayerFund> {
    let f = s.fund.as_ref().and_then(|f| f.val())?;
    if f.settled == Some(true) || s.month.0 > f.investEndM.0 { None } else { Some(f) }
}
/// fund.ts fundSplitOf: the fund's share of the next purchase, 0-1, while the vehicle is investing.
pub fn fund_split_of(s: &GameState) -> f64 {
    if live_fund(s).is_none() { return 0.0; }
    let v = s.fundSplit.map(|v| v.0).unwrap_or(if s.fundPay == Some(true) { 1.0 } else { 0.0 });
    if v.is_finite() { max(0.0, min(1.0, v)) } else { 0.0 }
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
    let m = s.month;
    s.fundConflicts.get_or_insert_with(Vec::new).push(GameStateFundConflictsItem { m, bbl: bbl.into(), address: address.into(), fundShare: JsNum(fund_share),
        entitled: JsNum(entitled), equity: JsNum(round(equity)) });
    let pct = |x: f64| crate::fmt::number_to_string(round(x * 100.0));
    let text = format!("Allocation conflict · {address}: your fund was entitled to {}% of this deal and got {}%. Its LPs see it in the next report — a GP taking a mandate deal for itself is the conflict ILPA's principles name first.",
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
    if yrs >= 8.0 { format!("{name}, {} for {} years now,", e.text, crate::fmt::number_to_string(yrs)) } else { format!("{name}, {},", e.text) }
}

/// investors.ts heldByRaises: the cash your raises hold back for their closings.
pub fn held_by_raises(s: &GameState, except: Option<&str>) -> f64 {
    s.raises.as_ref().map_or(0.0, |m| m.0.iter().filter(|(b, _)| Some(b.as_str()) != except).fold(0.0, |t, (_, r)| t + r.reserve.map_or(0.0, |v| v.0)))
}

/// debt.ts playerRate: the coupon after the other desks' quotes are matched (the sheet's, and the matched).
#[allow(clippy::too_many_arguments)]
pub fn player_rate(s: &GameState, p: &super::quote::Product, sheet_pct: f64, amount: f64, price: f64, noi_yr: f64, condition: Option<&str>, klass: Option<&str>,
    stab: Option<super::playerquote::StabView>, guarantor: Option<f64>, spec: Option<f64>, appraisal: Option<f64>) -> (f64, f64) {
    let offers = super::balloon::player_offers(s, p, price, noi_yr, condition, klass, stab, guarantor, spec, appraisal);
    let won = super::quote::Contest { lender: p.lender, product: p.id, rate_pct: sheet_pct, principal: amount, room: None };
    (super::quote::matched_rate(s, &won, &offers, amount, price, klass), sheet_pct)
}

/// debt.ts allInCostPct: what the money costs a year, all in (the coupon, and the points and a cap spread over the hold).
pub fn all_in_cost_pct(p: &super::quote::Product, rate_pct: f64) -> f64 {
    let hold_yrs = max(1.0, min(7.0, p.term_m / 12.0));
    let cap = if p.floating { super::tables::CAP_PREMIUM_PCT } else { 0.0 };
    crate::fmt::to_fixed(rate_pct + (super::tables::get(super::tables::PRODUCT_POINTS, p.id).unwrap_or(0.0) + cap) * 100.0 / hold_yrs, 2).parse::<f64>().unwrap()
}

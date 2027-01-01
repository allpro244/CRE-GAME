//! THE FUND'S LIMITS (FUND_SYSTEM_PLAN.md, pick 6): what its agreement lets one deal, its jobs, its vacant land and
//! its loans take. A fund raised before the limits (no `terms`) has none. Equity is measured at cost, the way an
//! investment limit in a fund agreement is written: what the fund has in the deed, less the deed's loans.
use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::JsMap;
use super::demand::money;
use super::fund::co_share_on;
use super::lots::{resolve_rec, TownSnap};

/// Shares of the fund's size; loans, of what its buildings are worth.
pub const DEAL: f64 = 0.25;
pub const JOBS: f64 = 0.40;
pub const LAND: f64 = 0.10;
pub const LOANS: f64 = 0.70;
/// A deal under this share of the fund is too small to be a conflict.
pub const SMALL: f64 = 0.01;
/// Conflicts this many months back count toward the next one's price (reputation.rs).
pub const REPEAT_M: f64 = 24.0;

fn live(s: &GameState) -> Option<&PlayerFund> { s.fund.as_ref().and_then(|f| f.val()).filter(|f| f.settled != Some(true)) }
/// The live fund that has limits.
pub fn bound(s: &GameState) -> Option<&PlayerFund> { live(s).filter(|f| f.terms.is_some()) }
/// The fund's part of a deed: 1 when it owns it outright.
fn part_of(s: &GameState, h: &Holding) -> f64 { if h.fundOwned == Some(true) { 1.0 } else { co_share_on(s, h) } }
fn debt(h: &Holding) -> f64 { h.loan.val().map_or(0.0, |l| l.balance.0) + h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0) }
/// What the fund has in a deed at cost, and in the job on it.
fn equity_in(s: &GameState, h: &Holding) -> f64 {
    let job = s.developments.get(&h.bbl).map_or(0.0, |d| max(d.equityBudget.0, d.equitySpent.0));
    part_of(s, h) * max(0.0, h.costBasis.0 - debt(h) + job)
}
pub(super) fn is_land(rec: &ParcelRecord) -> bool { rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) }

/// What the fund has in each kind: (its largest deal, its jobs, its vacant land), at cost.
pub fn used(s: &GameState, p: &JsMap<ParcelRecord>) -> (f64, f64, f64) {
    let mut snap = TownSnap::new(s, p);
    let (mut deal, mut jobs, mut land) = (0.0, 0.0, 0.0);
    for (_, h) in &s.holdings.0 {
        let e = if part_of(s, h) > 0.0 { equity_in(s, h) } else { continue };
        deal = max(deal, e);
        if s.developments.get(&h.bbl).is_some() { jobs += e; }
        else if resolve_rec(p, s, &mut snap, &h.bbl).is_some_and(|r| is_land(&r)) { land += e; }
    }
    (deal, jobs, land)
}
fn over(what: &str, limit: f64, size: f64, would: f64) -> Option<String> {
    let most = round(limit * size);
    (would > most + 1.0).then(|| format!("The fund's limit for {what} is {}% of its size, {}. This would take it to {}.",
        crate::fmt::number_to_string(round(limit * 100.0)), money(most), money(would)))
}
/// Why the fund may not put `equity` into buying this deed.
pub fn buy_refusal(s: &GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, equity: f64) -> Option<String> {
    let size = bound(s)?.size.0;
    if !(equity > 0.0) { return None; }
    over("one deal", DEAL, size, equity).or_else(|| if is_land(rec) { land_refusal(s, p, equity) } else { None })
}
/// Why the fund may not put `equity` into vacant land, on top of what it holds.
pub(super) fn land_refusal(s: &GameState, p: &JsMap<ParcelRecord>, equity: f64) -> Option<String> {
    over("vacant land", LAND, bound(s)?.size.0, used(s, p).2 + equity)
}
/// Why the fund may not start a job that needs `equity` more on a deed it has a part of.
pub fn job_refusal(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, equity: f64) -> Option<String> {
    let size = bound(s)?.size.0;
    let h = s.holdings.get(bbl)?;
    let part = part_of(s, h);
    if !(part > 0.0) { return None; }
    let here = equity_in(s, h) + part * equity;
    over("one deal", DEAL, size, here).or_else(|| over("development", JOBS, size, used(s, p).1 + here))
}
// ---- competitors: the same limits on a fund raised since them (`fundTerms`)

/// A competitor's fund that has limits: its size.
pub fn firm_size(r: &Rival) -> Option<f64> { r.fundTerms.and(r.fundSize).map(|v| v.0).filter(|v| *v > 0.0) }
/// Marks the fund a firm has just closed, where it is a fund with an end, with what its agreement lets one deal take of it: its
/// manager's own habit, the same in every fund it raises (tables.rs DEAL_LIMITS).
pub fn bind_firm(s: &mut GameState, i: usize, capital: &str) {
    if !super::tables::get(super::tables::CAPITAL_LIFE, capital).is_some_and(|l| !l.is_empty()) { return; }
    let of = super::tables::DEAL_LIMITS;
    let at = (super::mind::founding(s, &s.rivals[i].id, "one deal") * of.len() as f64).floor() as usize;
    s.rivals[i].fundTerms = Some(crate::state::JsNum(of[at.min(of.len() - 1)]));
}
/// The share of a firm's fund one deal may take. (A fund from a save made before they differed is marked 1, and has your own fund's.)
pub fn firm_deal_share(r: &Rival) -> f64 { r.fundTerms.map(|v| v.0).filter(|v| *v < 1.0).unwrap_or(DEAL) }
/// The most equity a firm's fund may put into one deal. Vacant land has its own limit, but for a fund raised to buy land.
pub fn firm_deal_room(s: &GameState, r: &Rival, land: bool) -> f64 {
    let Some(size) = firm_size(r) else { return f64::INFINITY };
    if land && super::mind::mind_of(s, r).capital != CapitalSource::LandFund { max(0.0, crate::jsnum::min(firm_deal_share(r), LAND) * size - r.markLand.map_or(0.0, |v| v.0)) } else { firm_deal_share(r) * size }
}
/// The most equity it may put into one more job: a deal's limit, and what is left of its limit for development.
pub fn firm_job_room(s: &GameState, r: &Rival) -> f64 {
    let Some(size) = firm_size(r) else { return f64::INFINITY };
    // a job's equity: its cost less the loan it was planned on (groundbreak.rs break_ground writes the commitment with 12% over)
    let jobs = s.cityJobs.iter().flatten().filter(|j| j.firmId.as_deref() == Some(r.id.as_str()))
        .fold(0.0, |a, j| a + max(0.0, j.cost.map_or(0.0, |v| v.0) - j.commitment.map_or(0.0, |v| v.0) / 1.12));
    crate::jsnum::min(firm_deal_share(r) * size, max(0.0, JOBS * size - jobs))
}
/// What one more job may cost an open-end core fund, land and all: a quarter of its gross assets in buildings not yet let,
/// less what its jobs under way will come to. (Its gross assets have the lots and the work done on them in already.)
/// Anyone else has no such limit.
pub fn unfinished_room(s: &GameState, r: &Rival) -> f64 {
    if firm_size(r).is_some() || super::mind::mind_of(s, r).capital != CapitalSource::CoreOpenEnd { return f64::INFINITY; }
    let (mut cost, mut to_spend) = (0.0, 0.0);
    for j in s.cityJobs.iter().flatten().filter(|j| j.firmId.as_deref() == Some(r.id.as_str())) {
        let c = j.cost.map_or(0.0, |v| v.0);
        cost += c;
        to_spend += max(0.0, c - j.spent.map_or(0.0, |v| v.0));
    }
    max(0.0, super::devarm::CORE_UNFINISHED * (r.aum.map_or(0.0, |v| v.0) + to_spend) - cost)
}
/// What one more job may cost an open-end core fund, land and all: a quarter of its gross assets in buildings not yet let,
/// less what its jobs under way will come to. (Its gross assets have the lots and the work done on them in already.)
/// Anyone else has no such limit.
pub fn unfinished_room(s: &GameState, r: &Rival) -> f64 {
    if firm_size(r).is_some() || super::mind::mind_of(s, r).capital != CapitalSource::CoreOpenEnd { return f64::INFINITY; }
    let (mut cost, mut to_spend) = (0.0, 0.0);
    for j in s.cityJobs.iter().flatten().filter(|j| j.firmId.as_deref() == Some(r.id.as_str())) {
        let c = j.cost.map_or(0.0, |v| v.0);
        cost += c;
        to_spend += max(0.0, c - j.spent.map_or(0.0, |v| v.0));
    }
    max(0.0, super::devarm::CORE_UNFINISHED * (r.aum.map_or(0.0, |v| v.0) + to_spend) - cost)
}
/// The most more it may draw on its line: what a fund owes itself, past the loans on its buildings, is held to the share of
/// its commitments your fund's is (`FUND_BORROW_CAP`: ILPA Model LPA, July 2020, "Borrowing and Guarantees").
pub fn firm_line_room(r: &Rival) -> f64 {
    let Some(size) = firm_size(r) else { return f64::INFINITY };
    round(super::tables::FUND_BORROW_CAP * size) - r.lineBal.map_or(0.0, |v| v.0)
}
/// The most of a price or a value it may borrow.
pub fn firm_ltv(r: &Rival) -> f64 { if firm_size(r).is_some() { LOANS } else { 1.0 } }

/// The fund's deeds with no job on them, with its part of each. A job's own loan has its own limit, on its cost.
fn standing(s: &GameState) -> impl Iterator<Item = (f64, &Holding)> {
    s.holdings.0.iter().filter(|(_, h)| s.developments.get(&h.bbl).is_none()).map(|(_, h)| (part_of(s, h), h)).filter(|x| x.0 > 0.0)
}
fn owed(s: &GameState) -> f64 { standing(s).fold(0.0, |a, (k, h)| a + k * debt(h)) }
/// The fund's loans on those deeds, and what the deeds are worth.
pub fn loans(s: &mut GameState, dv: &mut super::streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> (f64, f64) {
    let on: Vec<(f64, Holding)> = standing(s).map(|(k, h)| (k, h.clone())).collect();
    (owed(s), on.iter().fold(0.0, |a, (k, h)| a + k * super::credit::owned_holding_value(s, dv, p, snap, h)))
}
/// The most equity the fund may put into buying this deed.
pub fn buy_room(s: &GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord) -> f64 {
    let Some(f) = bound(s) else { return f64::INFINITY };
    let deal = round(DEAL * f.size.0);
    if is_land(rec) { crate::jsnum::min(deal, max(0.0, round(LAND * f.size.0) - used(s, p).2)) } else { deal }
}
/// Why a loan the player just took is more than the fund may owe.
pub fn loan_refusal(before: &GameState, after: &GameState, p: &JsMap<ParcelRecord>) -> Option<String> {
    bound(after)?;
    if !(owed(after) > owed(before) + 1.0) { return None; }
    let mut c = after.clone();
    let mut snap = TownSnap::new(&c, p);
    let mut dv = super::streetmonth::DeskViews::new(p);
    let (owed, worth) = loans(&mut c, &mut dv, p, &mut snap);
    if !(owed > LOANS * worth + 1.0) { return None; }
    Some(format!("The fund's loans would be {}% of what its buildings are worth. Its limit is {}%. Borrow less.",
        crate::fmt::number_to_string(round(100.0 * owed / max(1.0, worth))), crate::fmt::number_to_string(round(LOANS * 100.0))))
}
/// What keeping a deal from the fund would cost you now, as a multiple: 1, then 2, then 3 for a third within two years.
pub fn repeat_cost(s: &GameState) -> f64 {
    let n = s.fundConflicts.iter().flatten().filter(|c| s.month.0 - c.m.0 < REPEAT_M).count() as f64;
    crate::jsnum::min(3.0, n + 1.0)
}

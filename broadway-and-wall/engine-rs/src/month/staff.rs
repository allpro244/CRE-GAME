//! THE PEOPLE A FIRM PAYS TO BUY AND RUN BUILDINGS. An owner buys the first few buildings a year and looks after the first
//! few itself: that is the owner's own work, paid in the office's base (firmbills.rs firm_overhead_annual). Past that each
//! closing takes a part of a professional's year and each building a part of an asset manager's, whatever the building's
//! size: a lease abstract, a budget, an inspection, a loan's paperwork and a closing binder are the same work on eight
//! thousand feet as on eighty. So a small building costs a big firm more of what it earns, and there is no rule about size
//! anywhere. One rule for your firm (monthclose.rs firm_overhead_monthly) and every competitor (firmbills.rs
//! office_cost_monthly); a competitor counts it in what a building is worth to it (firmplans.rs), to buy or to keep.
use crate::jsnum::{max, min};
use crate::state::types::{AssetClass, CapitalSource, GameState, Rival};
use super::firmbills::statutory_dollars;
use super::tables as T;

/// An asset manager's and an acquisitions professional's pay for one building, or one closing, a year in the game's dollars.
pub fn building_yr(s: &GameState) -> f64 { statutory_dollars(T::AM_PAY, T::STAFF_PAY_YEAR, s) / T::WAGE_SHARE_OF_COMP / T::ASSETS_PER_AM }
pub fn closing_pay(s: &GameState) -> f64 { statutory_dollars(T::ACQ_PAY, T::STAFF_PAY_YEAR, s) / T::WAGE_SHARE_OF_COMP / T::CLOSES_PER_PRO }

/// What of the next one, at this many already, is past what the owner does itself.
fn past(n: f64, own: f64) -> f64 { max(0.0, min(1.0, n + 1.0 - own)) }

/// The staff a firm with these buildings and these closings in the last twelve months pays, $ a year.
pub fn payroll_yr(s: &GameState, buildings: f64, closings: f64) -> f64 {
    max(0.0, buildings - T::ASSETS_PER_AM) * building_yr(s) + max(0.0, closings - T::CLOSES_PER_PRO) * closing_pay(s)
}

/// A competitor's buildings, as its book was last marked, and its closings in the last twelve months.
pub fn buildings_of(r: &Rival) -> f64 { r.bldgs.map_or(0.0, |v| v.0) }
pub fn closings_of(s: &GameState, r: &Rival) -> f64 {
    let since = s.month.0 - 12.0;
    match &r.deals {
        Some(d) => d.iter().filter(|d| d.m.0 > since).count() as f64,
        None => r.heldSince.as_ref().map_or(0.0, |h| h.0.iter().filter(|(_, m)| m.0 > since && m.0 > 0.0).count() as f64),
    }
}
pub fn firm_payroll_yr(s: &GameState, r: &Rival) -> f64 {
    if !super::room::played(s) { return 0.0; }
    payroll_yr(s, buildings_of(r), closings_of(s, r)) + buildings_of(r) * outside_values_yr(s, r)
}
/// What an outside appraiser costs a competitor a year on each building, where its investors want one (tables.rs
/// APPRAISED_YEARLY): every quarter for a fund whose investors come and go, once a year for one client's account.
fn outside_values_yr(s: &GameState, r: &Rival) -> f64 {
    let usd = match super::mind::mind_of(s, r).capital {
        CapitalSource::CoreOpenEnd | CapitalSource::ReitNontraded => T::APPRAISED_QUARTERLY,
        CapitalSource::PensionSma | CapitalSource::CrossBorder => T::APPRAISED_YEARLY,
        _ => return 0.0,
    };
    statutory_dollars(usd, T::APPRAISED_YEAR, s)
}
/// What looking after one building costs this firm a year: the next one it buys, or (`owned`) one it has.
pub fn one_building_yr(s: &GameState, r: &Rival, owned: bool) -> f64 {
    if !super::room::played(s) { return 0.0; }
    past(buildings_of(r) - if owned { 1.0 } else { 0.0 }, T::ASSETS_PER_AM) * building_yr(s) + outside_values_yr(s, r)
}
/// What its next closing costs this firm in its people's time.
pub fn next_closing(s: &GameState, r: &Rival) -> f64 {
    if !super::room::played(s) { return 0.0; }
    past(closings_of(s, r), T::CLOSES_PER_PRO) * closing_pay(s)
}

/// Yours: the standing buildings you run and the closings you made in the last twelve months, kept or sold since.
pub fn your_counts(s: &GameState, p: &crate::state::JsMap<crate::state::types::ParcelRecord>) -> (f64, f64) {
    let mut snap = super::lots::TownSnap::new(s, p);
    let mut n = 0.0;
    for (b, h) in s.holdings.0.iter() {
        if super::holding::HoldView::of(h).ground_leased { continue; }
        if super::lots::resolve_rec(p, s, &mut snap, b).is_some_and(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0) { n += 1.0; }
    }
    let since = s.month.0 - 12.0;
    let bought = |m: f64, paid: f64| m > since && m > 0.0 && paid > 0.0;
    let closings = s.holdings.0.iter().filter(|(_, h)| bought(h.boughtM.0, h.costBasis.0)).count() + s.exits.iter().filter(|e| bought(e.boughtM.0, e.basis.0)).count();
    (n, closings as f64)
}
/// What buying one more building adds to your staff: a year of its asset manager's time, and this closing's.
pub fn your_next(s: &GameState, p: &crate::state::JsMap<crate::state::types::ParcelRecord>) -> (f64, f64) {
    let (n, c) = your_counts(s, p);
    (past(n, T::ASSETS_PER_AM) * building_yr(s), past(c, T::CLOSES_PER_PRO) * closing_pay(s))
}

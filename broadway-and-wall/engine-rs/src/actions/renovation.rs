//! The player's renovation (actions.ts startRenovation): a building taken out of service to be brought back to good,
//! its remaining tenants bought out, paid from cash and the line, refused where it would take a fund past its LPA's
//! borrowing cap (fund.ts withinAdvanceCap).
use serde_json::Value;
use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::JsNum;
use crate::month::tables as T;
use crate::month::{credit, lots, streetmonth};
use super::{text, Consent, Outcome};

fn money(x: f64) -> String { crate::month::demand::money(x) }

/// value.ts renovationCost: the class's renovation cost a square foot, at today's construction costs.
fn renovation_cost(rec: &ParcelRecord, e: &Econ) -> f64 {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return 0.0; }
    let psf = T::RENO_COST_PSF.iter().find(|r| r.0 == rec.class.as_str()).map_or(f64::NAN, |r| r.1);
    round(rec.bldgArea.0 * psf * e.costIdx.0)
}

/// Occupied buildings require a negotiated surrender before immediate possession.
/// Refunds settle liabilities separately and must never be booked as improvement costs.
pub(super) fn funding(rec: &ParcelRecord, s: &GameState, h: &Holding) -> (f64, f64, f64) {
    let buyout = crate::month::holding::vacant_possession_cost(rec, &s.econ, &crate::month::holding::HoldView::of(h), s.month.0);
    (renovation_cost(rec, &s.econ), round(buyout), crate::month::deedexit::deposits_on(h))
}

/// actions.ts startRenovationUncapped.
fn start(s: &mut GameState, bbl: &str) -> Outcome {
    let Some(h) = s.holdings.get(bbl).cloned() else { return Outcome::err("You don't own that parcel.") };
    lots::with_parcels(|p| {
        let rec = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, bbl) };
        if h.groundLeased == Some(true) || s.groundLeases.as_ref().is_some_and(|m| m.get(bbl).is_some()) { return Outcome::err("The tenant who leases your land controls this building."); }
        let Some(rec) = rec.filter(|r| r.class != AssetClass::Land && r.bldgArea.0 != 0.0 && !r.bldgArea.0.is_nan()) else { return Outcome::err("Nothing to renovate on this lot.") };
        if let Some(why) = super::consent_for(s, Some(&h), Consent::Redevelop) { return Outcome::err(why); }
        if h.condition.as_str() == "good" { return Outcome::err("Already in top condition."); }
        if h.renovatingUntilM.is_some() { return Outcome::err("Renovation already under way."); }
        if lots::is_commercial(&rec) {
            let leased = h.tenants.iter().fold(0.0, |a, t| a + t.sf.0);
            if leased / max(1.0, lots::rentable_sf(&rec)) > 0.35 { return Outcome::err(format!("The building is {}% let. It must be 35% or less before a renovation can start.", crate::fmt::to_fixed(100.0 * leased / max(1.0, lots::rentable_sf(&rec)), 0))); }
        }
        if h.program.is_some() { return Outcome::err("Other work is already under way here. It must finish before a renovation can start."); }
        let (build, buyout, dep) = funding(&rec, s, &h);
        let cost = build + buyout;
        let required = cost + dep;
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        let (cash, line, total) = credit::spendable(s, &mut dv, p, &mut snap, true);
        if total < required {
            return Outcome::err(format!("Work, tenant buyouts and deposit returns require {}. You can spend {} ({} cash, {} on the line of credit).", money(required), money(total), money(cash), money(line)));
        }
        credit::fund_and_book(s, &mut dv, p, &mut snap, cost, "capex", true, Some(bbl));
        // Keep full cash capex and deed cash flows. Only surrender cost is a
        // current expense on the income statement, not the construction bill.
        if !credit::fund_purse(s, Some(&h)) {
            crate::month::fund::pnl_add(s, "capex", -build);
        }
        let month = s.month.0;
        if dep > s.cash.0 && h.fundOwned != Some(true) {
            let short = dep - s.cash.0;
            credit::draw_line_in_place(s, &mut dv, p, &mut snap, short);
        }
        s.holdings.get_mut(bbl).unwrap().renovatingUntilM = Some(JsNum(month + T::RENO_MONTHS));
        crate::month::signing::move_deposit(s, bbl, -dep);
        let nh = s.holdings.get_mut(bbl).unwrap();
        // Establish the paid cost once. Tenant surrender is an expense, and a deposit
        // refund settles a liability. Neither is a physical capital improvement.
        nh.renovationInProgress = Some(JsNum(build));
        nh.tenants = Vec::new();
        if nh.occ.is_some() || rec.class == AssetClass::Multifamily { nh.occ = Some(JsNum(0.0)); }
        s.lois.retain(|l| l.bbl != bbl);
        let text = format!("Renovation started · {} · {} · {} months.", rec.address, money(cost), crate::fmt::number_to_string(T::RENO_MONTHS));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
        Outcome::ok()
    })
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        // actions.ts startRenovation: withinAdvanceCap over startRenovationUncapped
        "startRenovation" => {
            let before = s.clone();
            let o = start(s, &text(a, 0));
            if o.err.is_none() { if let Some(why) = super::advance_cap_refusal(&before, s) { return Some(Outcome::err(why)); } }
            o
        }
        _ => return None,
    })
}

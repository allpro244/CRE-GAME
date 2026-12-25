//! THE BUILDING A NEW SYNDICATOR SETS UP FOR (FIRM_CHARACTER_PLAN.md, new firms). A sponsor with no record raises money for
//! one building it has found, not a pool to go shopping with: of 34,455 real estate offerings filed with the SEC on Form D
//! from 2009 to July 2022 the median asks for at most $3M, from 18 investors. Until 2026-12-25 it raised a twentieth of the town's money for the year or the size of a small
//! firm on the street, whichever was less: $30M to $68M in a Great City, where two in five found nothing to buy and gave it
//! back within a year.
//! https://www.slcg.com/files/blog/Reg-D-SLCG%20report-part1.pdf
/*TRIAL*/ pub fn off(k: &str) -> bool { std::env::var("BW_OFF").is_ok_and(|v| v.contains(k)) }
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsMap;
use super::firmplans::{self, PlanOpts};
use super::maturities::Town;
use super::tables as T;
use super::{bidround, dealview, firmbills, mind, room};

/// A building a new firm could buy at its asking price: the lot, and the firm's own money it takes.
pub struct Found { pub bbl: String, pub address: String, pub need: f64 }

/// Of the buildings for sale that a syndicator would pay the asking price for, and could raise the money for (`most`), the
/// one it thinks cheapest. The money is what the building takes: the price and its closing costs less the loan, the works
/// in its plan, and the year of bills every firm keeps in hand (firmbills.rs), which for a firm with nothing is its office.
pub fn first_building(s: &GameState, p: &JsMap<ParcelRecord>, id: &str, most: f64) -> Option<Found> {
    let office = firmbills::firm_overhead_annual(s.econ.costIdx.0, 0.0);
    if !(most > office) { return None; }
    let row = T::get(T::CAPITAL_LTV, "syndicator").unwrap();
    let probe: Rival = serde_json::from_value(serde_json::json!({ "id": id, "name": "founder", "capital": "syndicator", "cash": 0, "debt": 0, "bbls": [],
        "targetLtv": row[0] + (row[1] - row[0]) * mind::founding(s, id, "ltv"), "bornM": s.month.0 })).unwrap();
    let town = Town::new(s, p);
    town.read(s, |lp, recs, lot_for| {
        let price = |li: &Listing| -> Option<(f64, Found)> {
            let (rec, ask) = (recs(&li.bbl)?, li.ask.0);
            if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) || !(ask > 0.0) || li.halfBuilt.is_some() { return None; }
            // (nothing it buys can cost less than its closing costs, so most of a big city's list is past it unread)
            if ask * T::BUY_CLOSING + office > most || !bidround::hears_of_listing(s, id, &li.bbl, Some(li.listedM.0)) { return None; }
            let v = dealview::deal_view(s, lp, &rec, &li.bbl, ask, None, None, false, false, false, false)?;
            let a = min(v.debt_a, room::borrows(s, &probe).on_new(ask));
            let cheque = room::equity_on(ask, a, v.debt_cap);
            if cheque + office > most || !firmplans::box_admits(s, &probe, &rec, Some(&v), &PlanOpts::default()) { return None; }
            let lim = firmplans::firm_limit(s, lp, recs, &probe, &rec, Some(&v), &PlanOpts::default(), lot_for(&rec).as_ref())?;
            let need = round(cheque + max(0.0, lim.plan.inputs.capex) + office);
            (lim.max >= ask && need <= most).then(|| (lim.max / ask, Found { bbl: li.bbl.clone(), address: rec.address.clone(), need }))
        };
        let mut best: Option<(f64, Found)> = None;
        for x in s.listings.iter().filter_map(price) { if best.as_ref().is_none_or(|b| x.0 > b.0) { best = Some(x); } }
        best.map(|x| x.1)
    })
}

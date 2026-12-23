//! The player's partners in a deed (jv.ts): the fund's liquidating trust bought out (buyOutPartner; winddown.rs makes
//! it a partner when the sponsor cannot pay for the fund's share). Selling a stake to an outside partner was removed (owner,
//! 2026-12-21).
//! Each as the TypeScript action does it; a refusal hands the state back as it came (the dispatcher restores it), a
//! success hands back the clone TypeScript works on (no monthReserve: a clone drops it).
use serde_json::Value;
use crate::fmt::to_locale_string as loc;
use crate::jsnum::{max, round};
use crate::month::{credit, firmplans, fund, lots, streetmonth};
use crate::state::types::*;
use crate::state::JsNum;
use super::Outcome;

/// jv.ts JV_DEAL_COST: counsel on the buyout.
const JV_DEAL_COST: f64 = 0.01;

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
fn deal(s: &GameState, text: String) -> NewsItem { NewsItem { q: s.month, kind: NewsItemKind::Deal, text, bbl: None, why: None, lease: None } }

/// jv.ts equityOf: the deed's value to its owner less what is owed on it.
fn equity_of(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, h: &Holding) -> f64 {
    let Some(rec) = lots::resolve_rec(p, s, snap, &h.bbl) else { return 0.0 };
    credit::owned_holding_value_from_rec(s, dv, &rec, h) - h.loan.val().map_or(0.0, |l| l.balance.0) - h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0)
}
/// jv.ts buyoutCost: the partner's share of the equity, with deal costs and transfer tax.
fn buyout_cost(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, h: &Holding) -> f64 {
    let equity = max(0.0, equity_of(s, dv, p, snap, h));
    round(equity * h.jv.as_ref().map_or(0.0, |j| j.share.0) * (1.0 + JV_DEAL_COST + firmplans::transfer_tax_rate(s)))
}

/// The reads the deed's sale and partners screens ask (read-only: an answer, the state untouched).
pub fn read(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    let bbl = arg_str(a, 0).to_string();
    match name {
        "buyoutCost" => {}
        _ => return None,
    }
    Some(lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        // jv.ts buyoutCost(s, parcels, h): the holding passed as its bbl
        match s.holdings.get(&bbl).cloned() { Some(h) => serde_json::json!(buyout_cost(s, &mut dv, p, &mut snap, &h)), None => Value::Null }
    }))
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    let bbl = arg_str(a, 0).to_string();
    match name {
        "buyOutPartner" => {}
        _ => return None,
    }
    Some(lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        match name {
            // jv.ts buyOutPartner(s, parcels, bbl): the partner's share bought back at its equity, costs and transfer tax
            "buyOutPartner" => {
                let Some(h0) = s.holdings.get(&bbl).cloned().filter(|h| h.jv.is_some()) else { return Outcome::err("There is no partner in it.") };
                let cost = buyout_cost(s, &mut dv, p, &mut snap, &h0);
                if credit::fundable_now(s, &mut dv, p, &mut snap, true) < cost { return Outcome::err(format!("Buying out the partner costs ${}, more than your cash and line of credit.", loc(cost))); }
                s.monthReserve = None;
                credit::loc_memo_clear();
                let paid = credit::fund_cash_need(s, &mut dv, p, &mut snap, cost, true);
                if paid < cost { return Outcome::err(format!("Could not raise the ${}.", loc(cost))); }
                fund::log_books_deed(s, "bought", cost, &bbl, false);
                let month = s.month.0;
                let h = s.holdings.get_mut(&bbl).unwrap();
                let partner = h.jv.take().unwrap().partner;
                credit::hold_mark(month, h);
                h.costBasis = JsNum(h.costBasis.0 + cost);
                let addr = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &bbl).map_or_else(|| bbl.clone(), |r| r.address) };
                let n = deal(s, format!("Bought {partner} out of {addr} for ${}. 100% owned.", loc(cost)));
                s.news.insert(0, n);
                Outcome { msg: Some(format!("Bought {partner} out for ${}.", loc(cost))), ..Outcome::ok() }
            }
            _ => unreachable!(),
        }
    }))
}

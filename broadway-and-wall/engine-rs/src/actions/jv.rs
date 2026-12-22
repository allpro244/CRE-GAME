//! The player's partners in a deed (jv.ts): the fund's liquidating trust bought out (buyOutPartner; winddown.rs makes
//! it a partner when the sponsor cannot pay for the fund's share), and the player's fund taking a share of a site it
//! will build (fundTakesSiteShare). Selling a stake to an outside partner was removed (owner, 2026-12-21).
//! Each as the TypeScript action does it; a refusal hands the state back as it came (the dispatcher restores it), a
//! success hands back the clone TypeScript works on (no monthReserve: a clone drops it).
use serde_json::Value;
use crate::fmt::to_locale_string as loc;
use crate::jsnum::{max, min, round};
use crate::month::{credit, deedexit, firmplans, fund, lots, streetmonth, tables as T};
use crate::state::types::*;
use crate::state::JsNum;
use super::Outcome;

/// jv.ts JV_DEAL_COST: counsel on the buyout.
const JV_DEAL_COST: f64 = 0.01;

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
fn arg_num(a: &[Value], i: usize) -> f64 { a.get(i).and_then(Value::as_f64).unwrap_or(f64::NAN) }
fn deal(s: &GameState, text: String) -> NewsItem { NewsItem { q: s.month, kind: NewsItemKind::Deal, text, bbl: None, why: None, lease: None } }
fn pct(x: f64) -> String { crate::fmt::number_to_string(round(x * 100.0)) }

/// jv.ts equityOf: the deed's value to its owner less what is owed on it.
fn equity_of(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, h: &Holding) -> f64 {
    let Some(rec) = lots::resolve_rec(p, s, snap, &h.bbl) else { return 0.0 };
    credit::owned_holding_value_from_rec(s, dv, &rec, h) - h.loan.val().map_or(0.0, |l| l.balance.0) - h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0)
}
/// The tax on a share sold: recapture on the depreciation it carries, capital gains on the rest.
fn share_tax(h: &Holding, share: f64, price: f64) -> f64 {
    let basis_out = share * h.costBasis.0;
    let depr_out = share * h.deprTaken.map_or(0.0, |v| v.0);
    let gain = price - (basis_out - depr_out);
    let recapture = max(0.0, min(depr_out, gain));
    max(0.0, round(recapture * T::RECAPTURE_RATE + max(0.0, gain - recapture) * T::CAP_GAINS_RATE))
}
fn pledged(s: &GameState, bbl: &str) -> bool { s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) }

/// jv.ts siteShareQuote: (equity, price, tax, call), or the refusal.
fn site_share_quote(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str, share: f64) -> Result<(f64, f64, f64, f64), String> {
    let Some(h) = s.holdings.get(bbl).cloned() else { return Err("You don't own that.".into()) };
    if !(share > 0.0 && share <= 1.0) { return Err("The fund's share is between 0 and 100%.".into()); }
    let Some(f) = s.fund.as_ref().and_then(|f| f.val()).cloned() else { return Err("You have no fund that can still buy, so none can take a share of this job.".into()) };
    if f.settled == Some(true) || s.month.0 > f.investEndM.0 { return Err("You have no fund that can still buy, so none can take a share of this job.".into()); }
    if h.fundOwned == Some(true) || h.fundShare.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) {
        return Err("The fund already has a share here, set when it bought in.".into());
    }
    if h.jv.is_some() { return Err("There is a partner in it already.".into()); }
    if s.syndications.as_ref().is_some_and(|m| m.get(bbl).is_some()) { return Err("It already has outside investors.".into()); }
    if pledged(s, bbl) { return Err("This building is pledged to your portfolio facility. Release it there first.".into()); }
    if s.developments.get(bbl).is_some() { return Err("Construction has started. The fund's share is set before you break ground.".into()); }
    if !h.tenants.is_empty() { return Err("The fund can buy into a site, not a building with tenants. To put a let building in the fund, choose the fund's share when you buy it.".into()); }
    let equity = max(0.0, round(equity_of(s, dv, p, snap, &h)));
    let price = round(equity * share);
    if f.cash.0 + f.uncalled.0 < price {
        return Err(format!("The fund's {}% of the site costs ${}. It has ${}, counting what its investors have promised.", pct(share), loc(price), loc(max(0.0, round(f.cash.0 + f.uncalled.0)))));
    }
    let tax = share_tax(&h, share, price);
    let call = max(0.0, min(f.uncalled.0, price - f.cash.0));
    Ok((equity, price, tax, call))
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
        "buyoutCost" | "siteShareQuote" => {}
        _ => return None,
    }
    Some(lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        let share = arg_num(a, 1);
        match name {
            // jv.ts siteShareQuote(s, parcels, bbl, share)
            "siteShareQuote" => match site_share_quote(s, &mut dv, p, &mut snap, &bbl, share) {
                Ok((equity, price, tax, call)) => serde_json::json!({ "ok": true, "share": share, "equity": equity, "price": price, "tax": tax, "call": call }),
                Err(why) => serde_json::json!({ "ok": false, "why": why, "share": share, "equity": 0, "price": 0, "tax": 0, "call": 0 }),
            },
            // jv.ts buyoutCost(s, parcels, h): the holding passed as its bbl
            _ => match s.holdings.get(&bbl).cloned() { Some(h) => serde_json::json!(buyout_cost(s, &mut dv, p, &mut snap, &h)), None => Value::Null },
        }
    }))
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    let bbl = arg_str(a, 0).to_string();
    match name {
        "buyOutPartner" | "fundTakesSiteShare" => {}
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
            // jv.ts fundTakesSiteShare(s, parcels, bbl, share): the fund buys a share of the site at the mark
            _ => {
                let share = arg_num(a, 1);
                let (_, price, tax, call) = match site_share_quote(s, &mut dv, p, &mut snap, &bbl, share) { Ok(q) => q, Err(e) => return Outcome::err(e) };
                s.monthReserve = None;
                {
                    let f = s.fund.as_mut().and_then(|f| f.val_mut()).unwrap();
                    if call > 0.0 {
                        fund::call_lp(f, call);
                    }
                }
                if call > 0.0 { fund::log_books(s, "lpCalled", call); }
                {
                    let f = s.fund.as_mut().and_then(|f| f.val_mut()).unwrap();
                    fund::move_fund_cash(f, -price, "purchase");
                    f.deedTagged = Some(JsNum(f.deedTagged.map_or(0.0, |v| v.0) - price));
                }
                s.cash = JsNum(s.cash.0 + price);
                if tax > 0.0 {
                    s.cash = JsNum(s.cash.0 - tax);
                    s.taxesPaid = JsNum(s.taxesPaid.0 + tax);
                    fund::log_books(s, "taxes", tax);
                }
                let month = s.month.0;
                let h = s.holdings.get_mut(&bbl).unwrap();
                credit::hold_mark(month, h);
                h.costBasis = JsNum(round(h.costBasis.0 * (1.0 - share)) + price);
                if let Some(d) = h.deprTaken.filter(|d| d.0 != 0.0 && !d.0.is_nan()) { h.deprTaken = Some(JsNum(round(d.0 * (1.0 - share)))); }
                if share >= 1.0 { h.fundOwned = Some(true); } else { h.fundShare = Some(JsNum(share)); }
                deedexit::pool_deed_ledger(s, &bbl);
                let addr = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &bbl).map_or_else(|| bbl.clone(), |r| r.address) };
                let text = format!("Your fund bought {}% of the site at {addr} for ${}, its share of the appraised value less debt. It pays and earns alongside you in the same proportion.{}",
                    pct(share), loc(price), if tax > 0.0 { format!(" ${} of tax on your gain.", loc(tax)) } else { String::new() });
                let n = deal(s, text);
                s.news.insert(0, n);
                Outcome { msg: Some(format!("The fund took {}% of the site for ${}.", pct(share), loc(price))), ..Outcome::ok() }
            }
        }
    }))
}

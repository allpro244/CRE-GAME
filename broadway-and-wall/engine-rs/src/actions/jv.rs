//! The player's partners in a deed (jv.ts): a minority stake sold to a passive partner (sellStake), the partner
//! bought out (buyOutPartner), and the player's fund taking a share of a site it will build (fundTakesSiteShare).
//! Each as the TypeScript action does it; a refusal hands the state back as it came (the dispatcher restores it), a
//! success hands back the clone TypeScript works on (no monthReserve: a clone drops it).
use serde_json::Value;
use crate::fmt::to_locale_string as loc;
use crate::jsnum::{max, min, round};
use crate::month::{credit, deedexit, firmplans, fund, lots, streetmonth, tables as T};
use crate::state::types::*;
use crate::state::JsNum;
use super::{consent_for, Consent, Outcome};

/// jv.ts JV_MINORITY_DISCOUNT, JV_DEAL_COST, JV_SHARES, PARTNERS.
const JV_MINORITY_DISCOUNT: f64 = 0.12;
const JV_DEAL_COST: f64 = 0.01;
const JV_SHARES: [f64; 2] = [0.25, 0.49];
const PARTNERS: [&str; 4] = ["Ashgrove Family Office", "Northbridge Pension", "Calloway Private Capital", "Merrow Endowment"];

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
/// The cost basis and depreciation left after a share goes.
fn shed_share(h: &mut Holding, share: f64) {
    h.costBasis = JsNum(round(h.costBasis.0 * (1.0 - share)));
    if let Some(d) = h.deprTaken.filter(|d| d.0 != 0.0 && !d.0.is_nan()) { h.deprTaken = Some(JsNum(round(d.0 * (1.0 - share)))); }
}
fn under_works(s: &GameState, h: &Holding, bbl: &str) -> bool {
    s.developments.get(bbl).is_some() || h.renovatingUntilM.is_some_and(|m| s.month.0 < m.0)
}
fn pledged(s: &GameState, bbl: &str) -> bool { s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) }

/// jv.ts stakeQuote: (equity, price, costs, tax, to owner), or the refusal.
fn stake_quote(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str, share: f64) -> Result<(f64, f64, f64, f64, f64), String> {
    let rec = lots::resolve_rec(p, s, snap, bbl);
    let (Some(h), Some(rec)) = (s.holdings.get(bbl).cloned(), rec) else { return Err("You don't own that.".into()) };
    if !JV_SHARES.contains(&share) { return Err("A minority stake: a quarter, or just under half.".into()); }
    if rec.class == AssetClass::Land || rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() || h.groundLeased == Some(true) {
        return Err("JV partners buy into income-producing buildings only, not land or ground leases.".into());
    }
    if h.jv.is_some() { return Err("There is a partner in it already.".into()); }
    if h.fundOwned == Some(true) || h.fundShare.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) {
        return Err(consent_for(s, Some(&h), Consent::Stake).unwrap_or_else(|| "It is a fund deed — the fund's LPs are its partners.".into()));
    }
    if pledged(s, bbl) { return Err("Pledged to your facility — release it there first.".into()); }
    if s.workouts.as_ref().is_some_and(|w| w.get(bbl).is_some()) { return Err("Nobody buys into a building in workout.".into()); }
    if h.sale.is_some() { return Err("It is on the market. Pull the listing first.".into()); }
    if under_works(s, &h, bbl) { return Err("Not while it is under construction.".into()); }
    let equity = round(equity_of(s, dv, p, snap, &h));
    if equity <= 0.0 { return Err("There is no equity in it to sell a share of.".into()); }
    let gross = round(equity * share * (1.0 - JV_MINORITY_DISCOUNT));
    let costs = round(gross * JV_DEAL_COST);
    let price = gross - costs;
    let tax = share_tax(&h, share, price);
    Ok((equity, price, costs, tax, price - tax))
}

/// jv.ts siteShareQuote: (equity, price, tax, call), or the refusal.
fn site_share_quote(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str, share: f64) -> Result<(f64, f64, f64, f64), String> {
    let Some(h) = s.holdings.get(bbl).cloned() else { return Err("You don't own that.".into()) };
    if !(share > 0.0 && share <= 1.0) { return Err("The fund's share is between 0 and 100%.".into()); }
    let Some(f) = s.fund.as_ref().and_then(|f| f.val()).cloned() else { return Err("Your fund is not investing — it cannot take a share of a new job.".into()) };
    if f.settled == Some(true) || s.month.0 > f.investEndM.0 { return Err("Your fund is not investing — it cannot take a share of a new job.".into()); }
    if h.fundOwned == Some(true) || h.fundShare.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) {
        return Err("The fund is in this deed already; its share was set when it bought in.".into());
    }
    if h.jv.is_some() { return Err("There is a partner in it already.".into()); }
    if s.syndications.as_ref().is_some_and(|m| m.get(bbl).is_some()) { return Err("It is syndicated already.".into()); }
    if pledged(s, bbl) { return Err("Pledged to your facility — release it there first.".into()); }
    if s.developments.get(bbl).is_some() { return Err("Construction is already underway; the split is set at the groundbreak.".into()); }
    if !h.tenants.is_empty() { return Err("The fund buys into a site, not a let building — buy it into the fund at the purchase.".into()); }
    let equity = max(0.0, round(equity_of(s, dv, p, snap, &h)));
    let price = round(equity * share);
    if f.cash.0 + f.uncalled.0 < price {
        return Err(format!("The fund's {}% of the site is ${} — more than its cash and uncalled commitments.", pct(share), loc(price)));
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
        "stakeQuote" | "buyoutCost" | "siteShareQuote" => {}
        _ => return None,
    }
    Some(lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        let share = arg_num(a, 1);
        match name {
            // jv.ts stakeQuote(s, parcels, bbl, share)
            "stakeQuote" => match stake_quote(s, &mut dv, p, &mut snap, &bbl, share) {
                Ok((equity, price, costs, tax, to_owner)) => serde_json::json!({ "ok": true, "share": share, "equity": equity, "price": price, "costs": costs, "tax": tax, "toOwner": to_owner }),
                Err(why) => serde_json::json!({ "ok": false, "why": why, "share": share, "equity": 0, "price": 0, "costs": 0, "tax": 0, "toOwner": 0 }),
            },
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
        "sellStake" | "buyOutPartner" | "fundTakesSiteShare" => {}
        _ => return None,
    }
    Some(lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        match name {
            // jv.ts sellStake(s, parcels, bbl, share): a passive partner buys a minority share, no vote
            "sellStake" => {
                let share = arg_num(a, 1);
                let (_, price, _, tax, to_owner) = match stake_quote(s, &mut dv, p, &mut snap, &bbl, share) { Ok(q) => q, Err(e) => return Outcome::err(e) };
                s.monthReserve = None;
                s.cash = JsNum(s.cash.0 + price);
                fund::log_books_deed(s, "sold", price, &bbl, false);
                if tax > 0.0 {
                    s.cash = JsNum(s.cash.0 - tax);
                    s.taxesPaid = JsNum(s.taxesPaid.0 + tax);
                    fund::log_books(s, "taxes", tax);
                }
                // the partner: a hash of the lot (JavaScript's arithmetic, in floats)
                let mut acc = 11.0_f64;
                for c in bbl.encode_utf16() { acc = acc * 31.0 + c as f64; }
                let partner = PARTNERS[(acc.abs() % PARTNERS.len() as f64) as usize];
                let month = s.month;
                let h = s.holdings.get_mut(&bbl).unwrap();
                shed_share(h, share);
                h.jv = Some(HoldingJv { partner: partner.into(), share: JsNum(share), sinceM: month, price: JsNum(price) });
                let addr = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &bbl).map_or_else(|| bbl.clone(), |r| r.address) };
                let text = format!("{partner} bought {}% of {addr} for ${} — {}% minority discount to equity, no vote. Pro rata on capital calls and distributions.",
                    pct(share), loc(price), pct(JV_MINORITY_DISCOUNT));
                let n = deal(s, text);
                s.news.insert(0, n);
                Outcome { msg: Some(format!("Sold {}% to {partner} — ${} to you after tax.", pct(share), loc(round(to_owner)))), ..Outcome::ok() }
            }
            // jv.ts buyOutPartner(s, parcels, bbl): the partner's share bought back at its equity, costs and transfer tax
            "buyOutPartner" => {
                let Some(h0) = s.holdings.get(&bbl).cloned().filter(|h| h.jv.is_some()) else { return Outcome::err("There is no partner in it.") };
                let cost = buyout_cost(s, &mut dv, p, &mut snap, &h0);
                if credit::fundable_now(s, &mut dv, p, &mut snap, true) < cost { return Outcome::err(format!("Partner buyout costs ${}; not enough cash or line.", loc(cost))); }
                s.monthReserve = None;
                credit::loc_memo_clear();
                let paid = credit::fund_cash_need(s, &mut dv, p, &mut snap, cost, true);
                if paid < cost { return Outcome::err(format!("Could not raise the ${}.", loc(cost))); }
                fund::log_books_deed(s, "bought", cost, &bbl, false);
                let h = s.holdings.get_mut(&bbl).unwrap();
                let partner = h.jv.take().unwrap().partner;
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
                        f.uncalled = JsNum(f.uncalled.0 - call);
                        f.called = JsNum(f.called.0 + call);
                        fund::move_fund_cash(f, call, "call");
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
                let h = s.holdings.get_mut(&bbl).unwrap();
                h.costBasis = JsNum(round(h.costBasis.0 * (1.0 - share)) + price);
                if let Some(d) = h.deprTaken.filter(|d| d.0 != 0.0 && !d.0.is_nan()) { h.deprTaken = Some(JsNum(round(d.0 * (1.0 - share)))); }
                if share >= 1.0 { h.fundOwned = Some(true); } else { h.fundShare = Some(JsNum(share)); }
                deedexit::pool_deed_ledger(s, &bbl);
                let addr = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &bbl).map_or_else(|| bbl.clone(), |r| r.address) };
                let text = format!("Your fund bought {}% of the site at {addr} for ${}, at the mark — it builds alongside you pari passu.{}",
                    pct(share), loc(price), if tax > 0.0 { format!(" ${} of tax on your gain.", loc(tax)) } else { String::new() });
                let n = deal(s, text);
                s.news.insert(0, n);
                Outcome { msg: Some(format!("The fund took {}% of the site for ${}.", pct(share), loc(price))), ..Outcome::ok() }
            }
        }
    }))
}

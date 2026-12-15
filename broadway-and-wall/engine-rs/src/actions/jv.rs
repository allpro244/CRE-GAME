//! A SHARE OF A DEED SOLD, AND BOUGHT BACK (jv.ts and recap.ts): a minority stake sold to a JV partner
//! (`stakeQuote`, `sellStake`), the partner bought out (`buyoutCost`, `buyOutPartner`), the player's fund taking
//! its share of a site before a job breaks ground (`fundTakesSiteShare`, on siteShareQuote), and the syndicate's
//! investors bought out at what a sale would have paid them (`recapQuote`, `recapBuyout`). Each as the TypeScript
//! does it, on the state in place; a refusal hands the state back as it was (the dispatcher's copy).
//!
//! Arguments are the TypeScript call's after (s, parcels), with a holding passed as its bbl (buyoutCost(h) is
//! `buyoutCost(s, parcels, s.holdings[bbl])`). Proved by test/rs-action.mjs (test/rs-action/jv.mjs).
use serde_json::{json, Value};
use crate::fmt::to_locale_string;
use crate::jsnum::{max, min, round};
use crate::month::tables as T;
use crate::month::{credit, fund, lots, streetmonth};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::{num, text, Outcome};

type P = JsMap<ParcelRecord>;
/// jv.ts JV_MINORITY_DISCOUNT, JV_DEAL_COST, JV_SHARES (see the TypeScript for their sources).
const JV_MINORITY_DISCOUNT: f64 = 0.12;
const JV_DEAL_COST: f64 = 0.01;
const JV_SHARES: [f64; 2] = [0.25, 0.49];
const PARTNERS: [&str; 4] = ["Ashgrove Family Office", "Northbridge Pension", "Calloway Private Capital", "Merrow Endowment"];
/// recap.ts RECAP_SEASON_M.
const RECAP_SEASON_M: f64 = 12.0;
/// recap.ts RECAP_PREMIUM (a shape parameter, §4.5: 2–5% below Proven).
fn recap_premium(band: &str) -> f64 { match band { "Emerging" => 0.035, "Proven" => 0.02, "Institutional" | "Blue-chip" => 0.0, _ => 0.05 } }

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
fn n(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
fn news(s: &mut GameState, text: String) { s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Deal, text, bbl: None, why: None, lease: None }); }
fn done(r: Result<String, String>) -> Outcome { match r { Ok(m) => Outcome { msg: Some(m), ..Default::default() }, Err(e) => Outcome::err(e) } }
fn with_town<R>(s: &mut GameState, f: impl FnOnce(&mut GameState, &mut streetmonth::DeskViews, &P, &mut lots::TownSnap) -> R) -> R {
    lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        f(s, &mut dv, p, &mut snap)
    })
}
fn rec_of(s: &GameState, p: &P, bbl: &str) -> Option<ParcelRecord> { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl) }
fn address(s: &GameState, p: &P, bbl: &str) -> String { rec_of(s, p, bbl).map_or_else(|| bbl.to_string(), |r| r.address) }
fn debt_on(h: &Holding) -> f64 { h.loan.val().map_or(0.0, |l| l.balance.0) + h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |l| l.balance.0) }
fn transfer_tax_rate(s: &GameState) -> f64 { crate::month::firmplans::transfer_tax_rate(s) }
fn pct(x: f64) -> String { crate::fmt::number_to_string(round(x * 100.0)) }
/// The tax on selling `share` of a deed's basis and depreciation for `price` (stakeQuote's and siteShareQuote's arithmetic).
fn tax_on(h: &Holding, share: f64, price: f64) -> f64 {
    let (basis_out, depr_out) = (share * h.costBasis.0, share * h.deprTaken.map_or(0.0, |v| v.0));
    let gain = price - (basis_out - depr_out);
    let recapture = max(0.0, min(depr_out, gain));
    max(0.0, round(recapture * T::RECAPTURE_RATE + max(0.0, gain - recapture) * T::CAP_GAINS_RATE))
}

/// jv.ts equityOf: the deed at its mark less its debt.
fn equity_of(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &P, h: &Holding) -> f64 {
    let Some(rec) = rec_of(s, p, &h.bbl) else { return 0.0 };
    credit::owned_holding_value_from_rec(s, dv, &rec, h) - debt_on(h)
}

/// jv.ts StakeQuote: Err(why) or (equity, price, costs, tax).
fn stake_quote(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &P, bbl: &str, share: f64) -> Result<(f64, f64, f64, f64), String> {
    let (Some(h), Some(rec)) = (s.holdings.get(bbl).cloned(), rec_of(s, p, bbl)) else { return Err("You don't own that.".into()) };
    if !JV_SHARES.contains(&share) { return Err("A minority stake: a quarter, or just under half.".into()); }
    if rec.class.as_str() == "land" || rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() || h.groundLeased == Some(true) { return Err("JV partners buy into income-producing buildings only, not land or ground leases.".into()); }
    if h.jv.is_some() { return Err("There is a partner in it already.".into()); }
    if h.fundOwned == Some(true) || h.fundShare.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) {
        return Err(super::consent_for(s, Some(&h), super::Consent::Stake).unwrap_or_else(|| "It is a fund deed — the fund's LPs are its partners.".into()));
    }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) { return Err("Pledged to your facility — release it there first.".into()); }
    if s.workouts.as_ref().is_some_and(|w| w.get(bbl).is_some()) { return Err("Nobody buys into a building in workout.".into()); }
    if h.sale.is_some() { return Err("It is on the market. Pull the listing first.".into()); }
    if s.developments.get(bbl).is_some() || h.renovatingUntilM.is_some_and(|r| s.month.0 < r.0) { return Err("Not while it is under construction.".into()); }
    let equity = round(equity_of(s, dv, p, &h));
    if equity <= 0.0 { return Err("There is no equity in it to sell a share of.".into()); }
    let gross = round(equity * share * (1.0 - JV_MINORITY_DISCOUNT));
    let costs = round(gross * JV_DEAL_COST);
    let price = gross - costs;
    Ok((equity, price, costs, tax_on(&h, share, price)))
}
fn stake_quote_json(q: Result<(f64, f64, f64, f64), String>, share: f64) -> Value {
    match q {
        Ok((equity, price, costs, tax)) => json!({ "ok": true, "share": n(share), "equity": n(equity), "price": n(price), "costs": n(costs), "tax": n(tax), "toOwner": n(price - tax) }),
        Err(why) => json!({ "ok": false, "why": why, "share": n(share), "equity": 0, "price": 0, "costs": 0, "tax": 0, "toOwner": 0 }),
    }
}

/// jv.ts sellStake.
fn sell_stake(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &P, bbl: &str, share: f64) -> Result<String, String> {
    let (_, price, _, tax) = stake_quote(s, dv, p, bbl, share)?;
    s.cash = JsNum(s.cash.0 + price);
    fund::log_books_deed(s, "sold", price, bbl, false);
    if tax > 0.0 {
        s.cash = JsNum(s.cash.0 - tax);
        s.taxesPaid = JsNum(s.taxesPaid.0 + tax);
        fund::log_books(s, "taxes", tax);
    }
    let hash = bbl.chars().fold(11.0f64, |a, c| a * 31.0 + c as u32 as f64);
    let partner = PARTNERS[(hash.abs() % PARTNERS.len() as f64) as usize];
    let m = s.month;
    let h = s.holdings.get_mut(bbl).unwrap();
    h.costBasis = JsNum(round(h.costBasis.0 * (1.0 - share)));
    if let Some(d) = h.deprTaken { if d.0 != 0.0 && !d.0.is_nan() { h.deprTaken = Some(JsNum(round(d.0 * (1.0 - share)))); } }
    h.jv = Some(HoldingJv { partner: partner.into(), share: JsNum(share), sinceM: m, price: JsNum(price) });
    let addr = address(s, p, bbl);
    news(s, format!("{partner} bought {}% of {addr} for ${} — {}% minority discount to equity, no vote. Pro rata on capital calls and distributions.",
        pct(share), to_locale_string(price), pct(JV_MINORITY_DISCOUNT)));
    Ok(format!("Sold {}% to {partner} — ${} to you after tax.", pct(share), to_locale_string(round(price - tax))))
}

/// jv.ts buyoutCost.
fn buyout_cost(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &P, h: &Holding) -> f64 {
    let equity = max(0.0, equity_of(s, dv, p, h));
    round(equity * h.jv.as_ref().map_or(0.0, |j| j.share.0) * (1.0 + JV_DEAL_COST + transfer_tax_rate(s)))
}
/// jv.ts buyOutPartner.
fn buy_out_partner(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &P, snap: &mut lots::TownSnap, bbl: &str) -> Result<String, String> {
    let Some(h0) = s.holdings.get(bbl).filter(|h| h.jv.is_some()).cloned() else { return Err("There is no partner in it.".into()) };
    let cost = buyout_cost(s, dv, p, &h0);
    if credit::fundable_now(s, dv, p, snap, true) < cost { return Err(format!("Partner buyout costs ${}; not enough cash or line.", to_locale_string(cost))); }
    let paid = credit::fund_cash_need(s, dv, p, snap, cost, true);
    if paid < cost { return Err(format!("Could not raise the ${}.", to_locale_string(cost))); }
    fund::log_books_deed(s, "bought", cost, bbl, false);
    let h = s.holdings.get_mut(bbl).unwrap();
    let partner = h.jv.take().unwrap().partner;
    h.costBasis = JsNum(h.costBasis.0 + cost);
    let addr = address(s, p, bbl);
    news(s, format!("Bought {partner} out of {addr} for ${}. 100% owned.", to_locale_string(cost)));
    Ok(format!("Bought {partner} out for ${}.", to_locale_string(cost)))
}

/// jv.ts siteShareQuote: Err(why) or (equity, price, tax, call).
fn site_share_quote(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &P, bbl: &str, share: f64) -> Result<(f64, f64, f64, f64), String> {
    let Some(h) = s.holdings.get(bbl).cloned() else { return Err("You don't own that.".into()) };
    if !(share > 0.0 && share <= 1.0) { return Err("The fund's share is between 0 and 100%.".into()); }
    let f = match s.fund.as_ref().and_then(|f| f.val()) { Some(f) if f.settled != Some(true) && !(s.month.0 > f.investEndM.0) => f.clone(), _ => return Err("Your fund is not investing — it cannot take a share of a new job.".into()) };
    if h.fundOwned == Some(true) || h.fundShare.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { return Err("The fund is in this deed already; its share was set when it bought in.".into()); }
    if h.jv.is_some() { return Err("There is a partner in it already.".into()); }
    if s.syndications.as_ref().is_some_and(|m| m.get(bbl).is_some()) { return Err("It is syndicated already.".into()); }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) { return Err("Pledged to your facility — release it there first.".into()); }
    if s.developments.get(bbl).is_some() { return Err("Construction is already underway; the split is set at the groundbreak.".into()); }
    if !h.tenants.is_empty() { return Err("The fund buys into a site, not a let building — buy it into the fund at the purchase.".into()); }
    let equity = max(0.0, round(equity_of(s, dv, p, &h)));
    let price = round(equity * share);
    if f.cash.0 + f.uncalled.0 < price { return Err(format!("The fund's {}% of the site is ${} — more than its cash and uncalled commitments.", pct(share), to_locale_string(price))); }
    let call = max(0.0, min(f.uncalled.0, price - f.cash.0));
    Ok((equity, price, tax_on(&h, share, price), call))
}
/// jv.ts fundTakesSiteShare.
fn fund_takes_site_share(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &P, bbl: &str, share: f64) -> Result<String, String> {
    let (_, price, tax, call) = site_share_quote(s, dv, p, bbl, share)?;
    if call > 0.0 {
        let f = s.fund.as_mut().and_then(|f| f.val_mut()).unwrap();
        f.uncalled = JsNum(f.uncalled.0 - call);
        f.called = JsNum(f.called.0 + call);
        fund::move_fund_cash(f, call, "call");
        fund::log_books(s, "lpCalled", call);
    }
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
    let h = s.holdings.get_mut(bbl).unwrap();
    h.costBasis = JsNum(round(h.costBasis.0 * (1.0 - share)) + price);
    if let Some(d) = h.deprTaken { if d.0 != 0.0 && !d.0.is_nan() { h.deprTaken = Some(JsNum(round(d.0 * (1.0 - share)))); } }
    if share >= 1.0 { h.fundOwned = Some(true); } else { h.fundShare = Some(JsNum(share)); }
    crate::month::deedexit::pool_deed_ledger(s, bbl);
    let addr = address(s, p, bbl);
    news(s, format!("Your fund bought {}% of the site at {addr} for ${}, at the mark — it builds alongside you pari passu.{}",
        pct(share), to_locale_string(price), if tax > 0.0 { format!(" ${} of tax on your gain.", to_locale_string(tax)) } else { String::new() }));
    Ok(format!("The fund took {}% of the site for ${}.", pct(share), to_locale_string(price)))
}

/// recap.ts RecapQuote: Err(why) or (appraisal, equity, investorsTake, premium, transferTax, price).
fn recap_quote(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &P, snap: &mut lots::TownSnap, bbl: &str) -> Result<[f64; 6], String> {
    let (Some(w), Some(h)) = (s.syndications.as_ref().and_then(|m| m.get(bbl)).cloned(), s.holdings.get(bbl).cloned()) else { return Err("There is no syndicate on that deed.".into()) };
    if s.developments.get(bbl).is_some() { return Err("Not while it is under construction — investors sell a finished building, not a promise.".into()); }
    let seasoned = match h.deliveredM { Some(d) => s.month.0 - d.0 >= RECAP_SEASON_M, None => s.month.0 - w.formedM.0 >= 2.0 * RECAP_SEASON_M };
    if !seasoned { return Err("Not until it has stabilised — a year after delivery.".into()); }
    if h.sale.is_some() { return Err("It is on the market. Pull the listing first.".into()); }
    let appraisal = round(credit::owned_holding_value(s, dv, p, snap, &h));
    let equity = max(0.0, appraisal - debt_on(&h));
    let mut t = w.clone();
    crate::month::sale::settle_period(&mut t, s.month.0, true);
    let take = crate::month::sale::distribute(&mut t, equity).0;
    let band = s.reputation.as_ref().map_or("Unknown", |r| r.band.as_str());
    let rate = recap_premium(band);
    let premium = round(take * rate);
    let cap = crate::month::sale::lp_cap_share(&w);
    let transfer = if cap > 0.5 { round(appraisal * cap * transfer_tax_rate(s)) } else { 0.0 };
    Ok([appraisal, equity, take, premium, transfer, take + premium])
}
fn recap_quote_json(q: Result<[f64; 6], String>) -> Value {
    match q {
        Ok([appraisal, equity, take, premium, transfer, price]) => json!({ "ok": true, "appraisal": n(appraisal), "equity": n(equity), "investorsTake": n(take), "premium": n(premium),
            "transferTax": n(transfer), "price": n(price), "total": n(price + transfer) }),
        Err(why) => json!({ "ok": false, "why": why, "appraisal": 0, "equity": 0, "investorsTake": 0, "premium": 0, "transferTax": 0, "price": 0, "total": 0 }),
    }
}
/// recap.ts recapBuyout.
fn recap_buyout(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &P, snap: &mut lots::TownSnap, bbl: &str) -> Result<String, String> {
    let [appraisal, _, _, _, transfer, price] = recap_quote(s, dv, p, snap, bbl)?;
    let total = price + transfer;
    let money = crate::month::demand::money;
    if credit::fundable_now(s, dv, p, snap, true) < total { return Err(format!("Investor buyout costs {}; exceeds cash and line.", money(total))); }
    crate::month::syndicate::settle_syndications_on(s, p, false, Some(bbl));
    let cap = crate::month::sale::lp_cap_share(s.syndications.as_ref().unwrap().get(bbl).unwrap());
    let paid = credit::fund_cash_need(s, dv, p, snap, total, true);
    if paid < total { return Err(format!("Could not raise the {}.", money(total))); }
    fund::log_books(s, "lpDistributed", price);
    if transfer > 0.0 { fund::log_books_deed(s, "bought", transfer, bbl, false); }
    let m = s.month;
    {
        let w = s.syndications.as_mut().unwrap().get_mut(bbl).unwrap();
        w.lpDist = JsNum(w.lpDist.0 + price);
        w.lpFlows.push(m);
        w.lpFlows.push(JsNum(price));
    }
    let h = s.holdings.get_mut(bbl).unwrap();
    h.costBasis = JsNum(round(h.costBasis.0 * (1.0 - cap) + price));
    s.recaps.get_or_insert_with(Vec::new).push(GameStateRecapsItem { bbl: bbl.into(), m, value: JsNum(appraisal) });
    crate::month::syndicate::close_syndication(s, p, bbl, true);
    Ok(format!("Bought your investors out for {}{}. 100% owned.", money(price), if transfer != 0.0 { format!(" plus {} transfer tax", money(transfer)) } else { String::new() }))
}

/// The actions and reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    let b = text(args, 0);
    Some(match name {
        "stakeQuote" => { let sh = num(args, 1); ans(with_town(s, |s, dv, p, _| stake_quote_json(stake_quote(s, dv, p, &b, sh), sh))) }
        "sellStake" => { let sh = num(args, 1); done(with_town(s, |s, dv, p, _| sell_stake(s, dv, p, &b, sh))) }
        "buyoutCost" => ans(with_town(s, |s, dv, p, _| match s.holdings.get(&b).cloned() { Some(h) => n(buyout_cost(s, dv, p, &h)), None => Value::Null })),
        "buyOutPartner" => done(with_town(s, |s, dv, p, snap| buy_out_partner(s, dv, p, snap, &b))),
        "fundTakesSiteShare" => { let sh = num(args, 1); done(with_town(s, |s, dv, p, _| fund_takes_site_share(s, dv, p, &b, sh))) }
        "recapQuote" => ans(with_town(s, |s, dv, p, snap| recap_quote_json(recap_quote(s, dv, p, snap, &b)))),
        "recapBuyout" => done(with_town(s, |s, dv, p, snap| recap_buyout(s, dv, p, snap, &b))),
        _ => return None,
    })
}

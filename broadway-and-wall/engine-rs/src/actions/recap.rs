//! The sponsor buys its syndicate's investors out of a stabilised deal (recap.ts recapBuyout): the investors' share
//! of today's equity through the waterfall, a premium by the sponsor's band, transfer tax where the investors held
//! the control share. A refusal hands the state back as it came (the dispatcher restores it), a success hands back
//! the clone TypeScript works on.
use serde_json::Value;
use crate::jsnum::{max, round};
use crate::month::{credit, demand::money, firmplans, fund, fundraise, lots, sale, streetmonth, syndicate};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::Outcome;

/// recap.ts RECAP_SEASON_M: a year after delivery (two after formation, for a deed with no delivery).
const RECAP_SEASON_M: f64 = 12.0;
/// recap.ts RECAP_PREMIUM: what investors ask over their waterfall share to sell early, by the sponsor's band.
fn recap_premium(band: &str) -> f64 {
    match band { "Toxic" | "Questioned" | "Unknown" => 0.05, "Emerging" => 0.035, "Proven" => 0.02, _ => 0.0 }
}

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }

struct Quote { appraisal: f64, equity: f64, take: f64, premium: f64, transfer_tax: f64, price: f64, total: f64 }
/// recap.ts recapQuote, or the refusal.
fn recap_quote(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Result<Quote, String> {
    let w = s.syndications.as_ref().and_then(|m| m.get(bbl)).cloned();
    let h = s.holdings.get(bbl).cloned();
    let (Some(w), Some(h)) = (w, h) else { return Err("No outside investors to buy out here.".into()) };
    if s.developments.get(bbl).is_some() { return Err("Investors will not sell during construction.".into()); }
    let m = s.month.0;
    let seasoned = match h.deliveredM { Some(d) => m - d.0 >= RECAP_SEASON_M, None => m - w.formedM.0 >= 2.0 * RECAP_SEASON_M };
    if !seasoned { return Err("Too early. Investors sell from 1 yr after delivery, or 2 yr after they invested if nothing was built.".into()); }
    if h.sale.is_some() { return Err("Listed for sale. Withdraw the listing first.".into()); }
    if let Some(why) = super::portfolio::package_bar(s, bbl) { return Err(why); }
    let appraisal = round(credit::owned_holding_value(s, dv, p, snap, &h));
    let equity = max(0.0, appraisal - h.loan.val().map_or(0.0, |l| l.balance.0) - h.mezz.as_ref().and_then(|x| x.val()).map_or(0.0, |x| x.balance.0));
    let mut t = w.clone();
    sale::settle_period(&mut t, m, true);
    let take = sale::distribute(&mut t, equity).0;
    let premium = round(take * recap_premium(fundraise::player_band(s)));
    let price = take + premium;
    let cap = sale::lp_cap_share(&w);
    let transfer_tax = if cap > 0.5 { round(appraisal * cap * firmplans::transfer_tax_rate(s)) } else { 0.0 };
    Ok(Quote { appraisal, equity, take, premium, transfer_tax, price, total: price + transfer_tax })
}

/// recap.ts recapQuote(s, parcels, bbl), read-only.
pub fn read(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    if name != "recapQuote" { return None; }
    let bbl = arg_str(a, 0).to_string();
    Some(lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        match recap_quote(s, &mut dv, p, &mut snap, &bbl) {
            Ok(q) => serde_json::json!({ "ok": true, "appraisal": q.appraisal, "equity": q.equity, "investorsTake": q.take, "premium": q.premium,
                "transferTax": q.transfer_tax, "price": q.price, "total": q.total }),
            Err(why) => serde_json::json!({ "ok": false, "why": why, "appraisal": 0, "equity": 0, "investorsTake": 0, "premium": 0, "transferTax": 0, "price": 0, "total": 0 }),
        }
    }))
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    if name != "recapBuyout" { return None; }
    let bbl = arg_str(a, 0).to_string();
    Some(lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        let q = match recap_quote(s, &mut dv, p, &mut snap, &bbl) { Ok(q) => q, Err(e) => return Outcome::err(e) };
        if credit::fundable_now(s, &mut dv, p, &mut snap, true) < q.total { return Outcome::err(format!("Investor buyout costs {}, more than your cash and line of credit.", money(q.total))); }
        s.monthReserve = None;
        credit::loc_memo_clear();
        syndicate::settle_syndications_with(s, p, false, Some(&bbl));
        let cap_share = sale::lp_cap_share(s.syndications.as_ref().unwrap().get(&bbl).unwrap());
        let mut snap = lots::TownSnap::new(s, p);
        let paid = credit::fund_cash_need(s, &mut dv, p, &mut snap, q.total, true);
        if paid < q.total { return Outcome::err(format!("Could not raise the {}.", money(q.total))); }
        fund::log_books(s, "lpDistributed", q.price);
        if q.transfer_tax > 0.0 { fund::log_books_deed(s, "bought", q.transfer_tax, &bbl, false); }
        let month = s.month;
        {
            let w = s.syndications.as_mut().unwrap().get_mut(&bbl).unwrap();
            w.lpDist = JsNum(w.lpDist.0 + q.price);
            w.lpFlows.push(month);
            w.lpFlows.push(JsNum(q.price));
        }
        let h = s.holdings.get_mut(&bbl).unwrap();
        credit::hold_mark(month.0, h);
        h.costBasis = JsNum(round(h.costBasis.0 * (1.0 - cap_share) + q.price));
        h.swapGain = h.swapGain.map(|g| JsNum(round(g.0 * (1.0 - cap_share))));
        s.recaps.get_or_insert_with(Vec::new).push(GameStateRecapsItem { bbl: bbl.clone(), m: month, value: JsNum(q.appraisal) });
        syndicate::close_syndication(s, p, &bbl, true);
        Outcome { msg: Some(format!("Investors bought out for {}{}. You own 100%.", money(q.price),
            if q.transfer_tax != 0.0 && !q.transfer_tax.is_nan() { format!(" plus {} transfer tax", money(q.transfer_tax)) } else { String::new() })), ..Outcome::ok() }
    }))
}

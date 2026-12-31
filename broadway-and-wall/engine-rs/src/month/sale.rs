//! WHAT A SALE OF YOURS NETS (actions.ts saleProceedsToSeller and what it reads; RUST_PORT_PLAN.md phase 3).
//!
//! The seller's side of the closing table: the sale's costs and tax
//! (saleTaxQuote, saleFeeRate, quietFeeRate), the owner's gain and the
//! building's (saleGains), the sponsor's own tax (sponsorsSaleTax), the
//! vehicle a deed sits in (vehicles.ts vehicleOf, partnerShare, taxShare,
//! routeProceeds, consentFor, exchangeMinPrice, purseOf), the loan stack's
//! payoff (debt.ts stackPayoff, the loans session's facility.rs), the facility's release (facility.ts
//! releaseCost, refi.rs), a short sale the lender agrees to (shortSaleRelief) and the
//! syndicate's waterfall (waterfall.ts) for what its investors take.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::lots::TownSnap;
use super::streetmonth::DeskViews;
use super::tables as T;

// ---------------------------------------------------------------- vehicles.ts

/// vehicles.ts VehicleRef.
pub enum Vehicle<'a> { Fund, Co(f64), Syn(&'a Syndication), Jv(f64) }

fn fund_live(s: &GameState) -> bool { s.fund.as_ref().and_then(|f| f.val()).is_some_and(|f| f.settled != Some(true)) }

/// vehicles.ts vehicleOf.
pub fn vehicle_of<'a>(s: &'a GameState, h: &Holding) -> Option<Vehicle<'a>> {
    if h.fundOwned == Some(true) && fund_live(s) { return Some(Vehicle::Fund); }
    if let Some(f) = h.fundShare { if f.0 > 0.0 && f.0 < 1.0 && fund_live(s) { return Some(Vehicle::Co(f.0)); } }
    if let Some(d) = s.syndications.as_ref().and_then(|m| m.get(&h.bbl)) { return Some(Vehicle::Syn(d)); }
    if let Some(j) = h.jv.as_ref() { return Some(Vehicle::Jv(j.share.0)); }
    None
}
/// vehicles.ts partnerShare.
pub fn partner_share(s: &GameState, h: &Holding) -> f64 { match vehicle_of(s, h) { Some(Vehicle::Jv(x)) => x, _ => 0.0 } }
/// fund.ts gpCapitalShare.
fn gp_capital_share(s: &GameState) -> f64 {
    match s.fund.as_ref().and_then(|f| f.val()) { Some(f) if f.called.0 > 0.0 => min(1.0, f.gpCommit.0 / f.called.0), _ => 0.0 }
}
/// vehicles.ts taxShare.
pub fn tax_share(s: &GameState, h: &Holding) -> f64 {
    match vehicle_of(s, h) {
        None => 1.0,
        Some(Vehicle::Syn(d)) => 1.0 - lp_cap_share(d),
        Some(Vehicle::Co(f)) => (1.0 - f) + f * gp_capital_share(s),
        Some(Vehicle::Fund) => gp_capital_share(s),
        Some(Vehicle::Jv(x)) => 1.0 - x,
    }
}
/// vehicles.ts consentFor(..., "exchange") is not null: the deed's vehicle has a say in rolling its gain.
pub fn exchange_needs_consent(s: &GameState, h: &Holding) -> bool { !matches!(vehicle_of(s, h), None | Some(Vehicle::Jv(_))) }
/// vehicles.ts exchangeMinPrice.
pub fn exchange_min_price(s: &GameState, h: &Holding, price: f64) -> f64 { round(price * (1.0 - partner_share(s, h))) }
/// vehicles.ts purseOf is "fund".
pub fn purse_is_fund(s: &GameState, h: &Holding) -> bool { matches!(vehicle_of(s, h), Some(Vehicle::Fund)) }

// ---------------------------------------------------------------- waterfall.ts

/// waterfall.ts lpCapShare.
pub fn lp_cap_share(w: &Syndication) -> f64 { let t = w.lpCap.0 + w.gpCap.0; if t > 0.0 { w.lpCap.0 / t } else { 0.0 } }
fn pay_lp(w: &mut Syndication, a: f64) { for b in w.lpBal.iter_mut() { b.0 = max(0.0, b.0 - a); } }
fn contribute(w: &mut Syndication, lp: f64, gp: f64) {
    for k in 0..w.hurdles.len() { w.lpBal[k].0 += lp; }
    w.gpBal.0 += gp; w.lpCap.0 += lp; w.gpCap.0 += gp;
}
/// waterfall.ts distribute: (lp, gp), whole dollars summing to `amount`.
pub fn distribute(w: &mut Syndication, amount: f64) -> (f64, f64) {
    if !(amount > 0.0) { return (0.0, 0.0); }
    let (mut rest, mut lp) = (amount, 0.0);
    let due0 = w.lpBal[0].0 + w.gpBal.0;
    if due0 > 0.0 {
        let x = min(rest, due0);
        let a = x * (w.lpBal[0].0 / due0);
        lp += a;
        pay_lp(w, a);
        w.gpBal.0 = max(0.0, w.gpBal.0 - (x - a));
        rest -= x;
    }
    let cap = lp_cap_share(w);
    let mut k = 1;
    while k < w.hurdles.len() && rest > 0.0 {
        let f = (1.0 - w.promotes[k - 1].0) * cap;
        if f > 0.0 && w.lpBal[k].0 > 0.0 {
            let z = min(rest, w.lpBal[k].0 / f);
            lp += z * f;
            pay_lp(w, z * f);
            rest -= z;
        }
        k += 1;
    }
    if rest > 0.0 {
        let f = (1.0 - w.promotes[w.promotes.len() - 1].0) * cap;
        lp += rest * f;
        pay_lp(w, rest * f);
    }
    let lp_r = round(lp);
    (lp_r, amount - lp_r)
}
/// waterfall.ts settlePeriod: the cash to the sponsor's account (+ a call, − a distribution).
pub fn settle_period(w: &mut Syndication, month: f64, held: bool) -> f64 {
    let p = w.pending.0;
    w.pending = JsNum(0.0);
    w.settled.0 += p;
    if p > 0.0 {
        let (lp, gp) = distribute(w, p);
        w.lpDist.0 += lp; w.gpDist.0 += gp;
        if lp != 0.0 && !lp.is_nan() { w.lpFlows.push(JsNum(month)); w.lpFlows.push(JsNum(lp)); }
        return -lp;
    }
    if p < 0.0 {
        let need = -p;
        let room = if held { max(0.0, w.lpCommit.0 - w.lpCalled.0) } else { 0.0 };
        let lp = min(room, round(need * w.lpShare.0));
        contribute(w, lp, need - lp);
        w.lpCalled.0 += lp;
        w.gpIn.0 += need - lp;
        if lp != 0.0 && !lp.is_nan() { w.lpFlows.push(JsNum(month)); w.lpFlows.push(JsNum(-lp)); }
        return lp;
    }
    0.0
}
/// waterfall.ts investorsTakeOfExit.
pub fn investors_take_of_exit(w: &Syndication, to_owners: f64, month: f64) -> f64 {
    let mut t = w.clone();
    t.pending.0 += to_owners;
    max(0.0, -settle_period(&mut t, month, false))
}

// ---------------------------------------------------------------- the sale

/// actions.ts quietFeeRate: the brokerage a quiet listing pays, less the reach of a name that closes.
pub fn quiet_fee_rate(s: &GameState) -> f64 {
    let firms: Vec<&Rival> = s.rivals.iter().filter(|r| r.failedM.is_none() && r.builderProf.is_none()).collect();
    if firms.is_empty() { return T::SALE_BROKERAGE; }
    let known = firms.iter().filter(|r| s.street.as_ref().and_then(|m| m.get(&r.id)).map_or(0.0, |t| t.deals.0) > 0.0).count() as f64;
    let reach = min(1.0, (known / firms.len() as f64) / 0.5);
    let burnt = 1.0 - super::brokercalls::close_odds(s, "player");
    T::SALE_BROKERAGE * (1.0 - reach * (1.0 - burnt))
}
/// actions.ts saleFeeRate.
pub fn sale_fee_rate(h: &Holding, s: &GameState) -> f64 {
    if h.sale.as_ref().and_then(|x| x.mode).is_some_and(|m| m.as_str() == "marketed") { return 0.025; }
    quiet_fee_rate(s)
}
/// A building its owner put up and sells within a year of its opening.
fn built_to_sell(h: &Holding, s: &GameState) -> bool { h.deliveredM.is_some_and(|d| s.month.0 - d.0 < 12.0) }
/// What a foreclosure auction leaves of its price: the transfer tax and the sale's own costs, and no broker, since nobody is paid
/// to find a buyer for a lender that bids its own loan.
pub fn auction_net(price: f64, s: &GameState) -> f64 { round(price * (1.0 - super::firmplans::transfer_tax_rate(s) - T::SALE_FRICTION)) }
/// actions.ts saleTaxQuote: (net, gain, tax, recapture, appreciation).
pub fn sale_tax_quote(h: &Holding, price: f64, s: &GameState) -> (f64, f64, f64, f64, f64) {
    let net = round(price * (1.0 - sale_fee_rate(h, s) - super::firmplans::transfer_tax_rate(s) - T::SALE_FRICTION));
    let depr = h.deprTaken.map_or(0.0, |v| v.0);
    // If the site changes hands mid-project the buyer receives the work in
    // progress. Completion transfers this same amount into costBasis once.
    let basis = h.costBasis.0 + h.renovationInProgress.map_or(0.0, |v| v.0);
    let gain = net - (basis - depr);
    let (recapture, appreciation) = gain_parts(gain, depr);
    // a building put up to be sold is a builder's stock: its profit is income, not a gain on an investment (26 USC 1221(a)(1)). One
    // kept a year after it opens is an investment (1222)
    let rate = if built_to_sell(h, s) { T::INCOME_TAX_RATE } else { T::CAP_GAINS_RATE };
    (net, gain, gain_tax(gain, depr, rate), recapture, appreciation)
}
fn gain_parts(gain: f64, depr: f64) -> (f64, f64) { let r = max(0.0, min(depr, gain)); (r, max(0.0, gain - r)) }
/// The tax on a gain: the depreciation taken back at its own rate, the rest at `rate`.
pub fn gain_tax(gain: f64, depr: f64, rate: f64) -> f64 { let (r, a) = gain_parts(gain, depr); round(r * T::RECAPTURE_RATE + a * rate) }
/// GIVING UP A BUILDING FOR ITS DEBT IS A SALE. Where you signed for none of it, the price is the whole debt it carried,
/// whatever the building is worth (26 CFR 1.1001-2(a)(1) and (4)(i); Commissioner v. Tufts, 461 U.S. 300). Where you did, the
/// price is the building's worth, and debt cleared over that is income (1.1001-2(a)(2)) but for as much as you were insolvent
/// by (26 USC 108(a)(1)(B), (a)(3)). It was never taxed. `price`: what a sale would net; `owed`: (the debt, signed for?);
/// `cleared`: what of the debt you signed for is forgiven; `worth`: your net worth before.
/// https://www.law.cornell.edu/cfr/text/26/1.1001-2 https://www.law.cornell.edu/uscode/text/26/108
pub fn surrender_tax(s: &GameState, h: &Holding, price: f64, owed: &[(f64, bool)], cleared: f64, worth: f64) -> Surrender {
    let free = owed.iter().filter(|x| !x.1).fold(0.0, |a, x| a + x.0);
    let signed = owed.iter().filter(|x| x.1).fold(0.0, |a, x| a + x.0);
    // (a surplus over the debt is part of the price too)
    let got = max(price, free + min(signed, max(0.0, price - free)));
    let mine = 1.0 - partner_share(s, h);
    let depr = h.deprTaken.map_or(0.0, |v| v.0);
    let gain = got * mine - (h.costBasis.0 + h.renovationInProgress.map_or(0.0, |v| v.0) - depr);
    let part = if partner_share(s, h) > 0.0 { 1.0 } else { tax_share(s, h) };
    let income = max(0.0, cleared - max(0.0, -worth)) * mine;
    let (on_sale, on_debt) = (gain_tax(gain, depr, if built_to_sell(h, s) { T::INCOME_TAX_RATE } else { T::CAP_GAINS_RATE }) * part, income * T::INCOME_TAX_RATE * part);
    Surrender { gain: gain * part, on_sale: round(on_sale), on_debt: round(on_debt) }
}
/// Your part of the gain, the tax on it, and the tax on debt forgiven as income.
#[derive(Clone, Copy, Debug, Default)]
pub struct Surrender { pub gain: f64, pub on_sale: f64, pub on_debt: f64 }
impl Surrender { pub fn tax(&self) -> f64 { self.on_sale + self.on_debt } }
/// It is paid from your cash and the gain or loss goes on the year's return, as a sale's is.
pub fn pay_surrender_tax(s: &mut GameState, x: Surrender) {
    if x.tax() > 0.0 {
        s.cash = JsNum(s.cash.0 - x.tax());
        s.taxesPaid = JsNum(s.taxesPaid.0 + x.tax());
        super::fund::log_books(s, "taxes", x.tax());
    }
    note_sale_tax(s, x.gain, x.on_sale);
}
/// What is taxed again if a building already sold at `price` brings its owner more later: the gain at `price`, the depreciation, the rate.
pub fn taxed_at(s: &GameState, h: &Holding, price: f64) -> (f64, f64, f64) {
    let gain = sale_tax_quote(h, round(price * (1.0 - partner_share(s, h))), s).1;
    (gain, h.deprTaken.map_or(0.0, |v| v.0), if built_to_sell(h, s) { T::INCOME_TAX_RATE } else { T::CAP_GAINS_RATE })
}
/// actions.ts saleGains: (the owner's gain, the building's).
pub fn sale_gains(s: &GameState, h: &Holding, price: f64) -> (f64, f64) {
    let ps = partner_share(s, h);
    if !(ps > 0.0) { let g = sale_tax_quote(h, price, s).1; return (g, g); }
    let owner = sale_tax_quote(h, round(price * (1.0 - ps)), s).1;
    (owner, round(owner / max(1e-6, 1.0 - ps)))
}
/// actions.ts sponsorsSaleTax.
pub fn sponsors_sale_tax(s: &GameState, h: &Holding, price: f64) -> f64 {
    let ps = partner_share(s, h);
    let tax = if ps > 0.0 { sale_tax_quote(h, round(price * (1.0 - ps)), s).2 } else { sale_tax_quote(h, price, s).2 };
    let syn = s.syndications.as_ref().and_then(|m| m.get(&h.bbl)).is_some();
    if matches!(vehicle_of(s, h), Some(Vehicle::Fund) | Some(Vehicle::Co(_))) || syn { return round(tax * tax_share(s, h)); }
    tax
}
/// Your part of the gain the tax at the close is on (below 0: your loss).
pub fn sponsors_gain(s: &GameState, h: &Holding, price: f64) -> f64 {
    let g = sale_gains(s, h, price).0;
    if matches!(vehicle_of(s, h), Some(Vehicle::Fund) | Some(Vehicle::Co(_)) | Some(Vehicle::Syn(_))) { g * tax_share(s, h) } else { g }
}
/// A sale's gain or loss goes on the year's return. The tax taken at the close is on that sale alone; the return nets the
/// year's sales (26 USC 1231(a)). How much of the gain was taxed at each of the two rates follows from the tax.
pub fn note_sale_tax(s: &mut GameState, gain: f64, tax: f64) {
    if gain == 0.0 || gain.is_nan() { return; }
    let yr = (s.month.0 / 12.0).floor();
    let (lo, hi) = (T::CAP_GAINS_RATE, T::INCOME_TAX_RATE);
    let high = if gain > 0.0 { max(0.0, min(gain, (tax - lo * gain) / (hi - lo))) } else { 0.0 };
    let rows = s.salesTax.get_or_insert_with(Vec::new);
    if rows.last().is_none_or(|r| r.yr.0 != yr) { rows.push(SalesTaxYear { yr: JsNum(yr), loss: JsNum(0.0), gainLow: JsNum(0.0), gainHigh: JsNum(0.0) }); }
    let r = rows.last_mut().unwrap();
    if gain < 0.0 { r.loss.0 -= gain; } else { r.gainLow.0 += gain - high; r.gainHigh.0 += high; }
}
/// The year's losses on sales against its gains, once the year is over: (the tax taken at the closings that comes back, the
/// loss left for the year's other income). The loss comes off the gains taxed at 20% first: gain taxed as recapture is
/// capped at the year's net gain on such sales (Schedule D's Unrecaptured Section 1250 Gain Worksheet, line 17,
/// https://www.irs.gov/instructions/i1040sd).
pub fn net_year_sales(s: &mut GameState, last_yr: f64) -> (f64, f64) {
    let Some(rows) = s.salesTax.as_mut() else { return (0.0, 0.0) };
    let (mut back, mut left) = (0.0, 0.0);
    for r in rows.iter().filter(|r| r.yr.0 <= last_yr) {
        let low = min(r.loss.0, r.gainLow.0);
        let high = min(r.loss.0 - low, r.gainHigh.0);
        back += low * T::CAP_GAINS_RATE + high * T::INCOME_TAX_RATE;
        left += r.loss.0 - low - high;
    }
    rows.retain(|r| r.yr.0 > last_yr);
    if rows.is_empty() { s.salesTax = None; }
    (round(back), round(left))
}
/// actions.ts saleClosesIntoExchange.
pub fn sale_closes_into_exchange(s: &GameState, h: &Holding, tax: f64) -> bool { tax > 0.0 && !built_to_sell(h, s) && !exchange_needs_consent(s, h) }   // (nor may stock be exchanged: 1031(a)(2))

/// types.ts nextJulyAfter.
pub fn next_july_after(m: f64, min_gap: f64) -> f64 {
    let earliest = m + min_gap;
    let into = ((earliest % 12.0) + 12.0) % 12.0;
    if into <= 6.0 { earliest + (6.0 - into) } else { earliest + (18.0 - into) }
}
/// actions.ts shortSaleRelief: the principal a lender in a workout forgives to let a short sale close.
pub fn short_sale_relief(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, h: &Holding, short_by: f64) -> f64 {
    let Some(l) = h.loan.val() else { return 0.0 };
    if !(short_by > 0.0) || l.recourse == Some(true) || h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0) > 0.0 { return 0.0; }
    if s.workouts.as_ref().and_then(|w| w.get(&h.bbl)).is_none() { return 0.0; }
    let (bal, rate) = (l.balance.0, l.ratePct.0);
    let as_is = super::credit::owned_holding_value(s, dv, p, snap, h);
    let auction_net = sale_tax_quote(h, as_is, s).0;
    let months = max(1.0, next_july_after(s.month.0, 1.0) - s.month.0);
    let recovery = auction_net - bal * T::FILE_COST - bal * (rate / 100.0) * months / 12.0;
    // (what it is short by has the default's charges in it: what reaches the lender is the balance and those, less that)
    if bal + super::facility::file_due(l) - short_by >= recovery { short_by } else { 0.0 }
}

/// actions.ts saleProceedsToSeller.
#[derive(Clone, Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Proceeds {
    pub net: f64, pub gain: f64, pub tax: f64, pub kick: f64, pub break_fee: f64, pub release: f64,
    pub loan_payoff: f64, pub to_seller: f64, pub partner: f64, pub investors: f64, pub forgiven: f64,
    /// what the seller pays out of the proceeds besides: the tenants' deposits, handed to the buyer (the fund's purse
    /// hands over its own deeds'), and the brokers' bills still owed on the deed, less a partner's share
    pub deposits: f64, pub bills: f64,
}
/// The tenants' deposits that go to the buyer with the deed, and with the lots merged into it.
pub fn deposits_handed(s: &GameState, h: &Holding) -> f64 {
    let kids = s.merged.iter().flat_map(|m| m.0.iter()).filter(|(_, parent)| **parent == h.bbl).filter_map(|(c, _)| s.holdings.get(c));
    std::iter::once(h).chain(kids).fold(0.0, |a, x| a + super::deedexit::deposits_on(x))
}
/// The deposits and brokers' bills a sale of the deed settles from the seller's cash (sales.rs close_sale_offer,
/// deedexit.rs settle_deed_payables_at_exit).
pub(super) fn owed_on_deed(s: &GameState, h: &Holding) -> (f64, f64) {
    if h.fundOwned == Some(true) && fund_live(s) { return (0.0, 0.0); }
    let deposits = deposits_handed(s, h);
    let share = max(0.0, h.jv.as_ref().map_or(0.0, |j| j.share.0));
    let bills = s.leasingPayables.iter().flatten().filter(|x| x.bbl == h.bbl && x.accrued != Some(true)).fold(0.0, |a, x| a + x.amount.0 - round(x.amount.0 * share));
    (deposits, bills)
}
pub fn sale_proceeds_to_seller(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, h: &Holding, price: f64) -> Proceeds {
    let net = sale_tax_quote(h, price, s).0;
    let (gain, prop_gain) = sale_gains(s, h, price);
    let tax = sponsors_sale_tax(s, h, price);
    let kicker = h.loan.val().and_then(|l| l.kicker).map_or(0.0, |v| v.0);
    let kick = if kicker != 0.0 && !kicker.is_nan() && prop_gain > 0.0 { round(prop_gain * kicker) } else { 0.0 };
    let (stack_bal, mut break_fee) = super::facility::stack_payoff(h, s.month.0, &s.econ);
    let out = super::refi::release_cost(s, dv, p, snap, &h.bbl);
    let release = out.principal;
    break_fee += out.penalty;
    let mut loan_payoff = stack_bal;
    let mut to_owners = net - loan_payoff - kick - break_fee - release;
    let mut forgiven = if to_owners < 0.0 { short_sale_relief(s, dv, p, snap, h, -to_owners) } else { 0.0 };
    // a lender that lets a building go for less than it is owed gives up the default's own charges first, which it had not
    // booked: only the rest is its loss
    let waived = min(forgiven, super::facility::file_due_on(h));
    break_fee -= waived;
    forgiven -= waived;
    if waived > 0.0 && forgiven <= 0.0 { to_owners = 0.0; }
    if forgiven > 0.0 { loan_payoff -= forgiven; to_owners = 0.0; }
    let (to_sponsor, to_vehicle, _) = super::playerexit::route_proceeds(s, Some(h), to_owners);
    let to_seller = to_sponsor + to_vehicle;
    let investors = s.syndications.as_ref().and_then(|m| m.get(&h.bbl)).map_or(0.0, |d| investors_take_of_exit(d, to_owners, s.month.0));
    let (deposits, bills) = owed_on_deed(s, h);
    Proceeds { net, gain, tax, kick, break_fee, release, loan_payoff, to_seller, partner: to_owners - to_seller, investors, forgiven, deposits, bills }
}
/// actions.ts sellerCashAtClose: what lands in the sponsor's own account if `price` closes today.
pub fn seller_cash_at_close(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, h: &Holding, price: f64) -> f64 {
    let x = sale_proceeds_to_seller(s, dv, p, snap, h, price);
    let on_fund = h.fundOwned == Some(true) && fund_live(s);
    let co = super::fund::co_share_on(s, h);
    let mine = if co > 0.0 { x.to_seller - round(x.to_seller * co) } else { x.to_seller };
    (if on_fund { 0.0 } else { mine }) - x.investors - x.deposits - x.bills - (if sale_closes_into_exchange(s, h, x.tax) { 0.0 } else { x.tax })
}

// ---------------------------------------------------------------- the close

fn news(s: &mut GameState, kind: &str, text: String) {
    let q = s.month;
    s.news.insert(0, NewsItem { q, kind: NewsItemKind::from_js(kind).unwrap(), text, bbl: None, why: None, lease: None });
}
fn money(x: f64) -> String { super::demand::money(x) }

/// actions.ts exchangeTaxAtRisk.
pub fn exchange_tax_at_risk(ex: &Exchange1031) -> f64 {
    let g = ex.rolledGain.0;
    if g > 0.0 { round(ex.deferredTax.0 * max(0.0, g - ex.rolled.map_or(0.0, |v| v.0)) / g) } else { 0.0 }
}

/// actions.ts applyExchangeReplacement: `deeds` are (bbl, price); a deed's basis comes down by the gain it rolls.
pub fn apply_exchange_replacement(s: &mut GameState, deeds: &[(String, f64)], what: &str) {
    let mut q = deeds.iter().fold(0.0, |a, d| a + max(0.0, d.1));
    if q <= 0.0 { return; }
    let q_all = q;
    let month = s.month.0;
    let remember = |s: &mut GameState, left: f64| {
        let mut keep: Vec<GameStateExchangeBuysItem> = s.exchangeBuys.iter().flatten().filter(|b| b.m.0 == month).cloned().collect();
        if left > 0.0 {
            let mut rest = left;
            for (i, (bbl, price)) in deeds.iter().enumerate() {
                let share = if i == deeds.len() - 1 { rest } else { round(left * max(0.0, *price) / q_all) };
                rest -= share;
                if share > 0.0 && !bbl.is_empty() { keep.push(GameStateExchangeBuysItem { bbl: bbl.clone(), price: JsNum(share), m: JsNum(month) }); }
            }
        }
        if !keep.is_empty() || s.exchangeBuys.is_some() { s.exchangeBuys = Some(keep); }
    };
    if s.exchanges.is_empty() { remember(s, q); return; }
    let mut keep: Vec<Exchange1031> = Vec::new();
    let live = std::mem::take(&mut s.exchanges);
    for mut ex in live {
        let (p, g, q0) = (ex.minPrice.0, max(0.0, ex.rolledGain.0), ex.replaced.map_or(0.0, |v| v.0));
        let need = max(0.0, p - q0);
        let qi = min(q, need);
        if qi <= 0.0 { keep.push(ex); continue; }
        q -= qi;
        let deferred_at = |x: f64| max(0.0, g - max(0.0, p - x));
        let d = round(deferred_at(q0 + qi) - deferred_at(q0));
        let mut left = d;
        for (i, (bbl, price)) in deeds.iter().enumerate() {
            let share = if i == deeds.len() - 1 { left } else { round(d * max(0.0, *price) / q_all) };
            if let Some(h) = s.holdings.get_mut(bbl) {
                // a cost for tax only: what was paid stays on the deed (credit.rs cost_paid)
                let rolled = min(share, h.costBasis.0);
                if rolled > 0.0 {
                    h.costBasis = JsNum(h.costBasis.0 - rolled);
                    h.swapGain = Some(JsNum(h.swapGain.map_or(0.0, |v| v.0) + rolled));
                }
            }
            left -= share;
        }
        ex.replaced = Some(JsNum(q0 + qi));
        ex.rolled = Some(JsNum(ex.rolled.map_or(0.0, |v| v.0) + d));
        let sale = match ex.what.as_deref() { Some(w) if !w.is_empty() => format!(" for {w}"), _ => String::new() };
        if q0 + qi >= p {
            news(s, "deal", format!("1031 completed{sale} · {what} · {} of gain carried over · {} tax deferred.", money(ex.rolled.unwrap().0), money(ex.deferredTax.0)));
            continue;
        }
        let text = format!("1031{sale} · {what}: {} of it counts as replacement, {} of gain carried over. Buy {} more by {} or {} of tax falls due on the shortfall.",
            money(qi), money(d), money(p - (q0 + qi)), super::econ::month_label(ex.deadlineM.0), money(exchange_tax_at_risk(&ex)));
        keep.push(ex);
        news(s, "deal", text);
    }
    s.exchanges = keep;
    remember(s, q);
}

/// actions.ts openExchange: every taxable sale opens its own 1031; a building bought earlier this month counts toward it.
pub fn open_exchange(s: &mut GameState, deferred_tax: f64, rolled_gain: f64, min_price: f64, what: &str, sold: &[String]) { open_exchange_net(s, deferred_tax, rolled_gain, 0.0, min_price, what, sold) }
/// The same for a package with buildings sold at a loss in it: `rolled_gain` is net of `loss`, the tax is on the winners.
pub fn open_exchange_net(s: &mut GameState, deferred_tax: f64, rolled_gain: f64, loss: f64, min_price: f64, what: &str, sold: &[String]) {
    let e = Exchange1031 { deferredTax: JsNum(deferred_tax), rolledGain: JsNum(rolled_gain), minPrice: JsNum(min_price),
        deadlineM: JsNum(s.month.0 + super::tables::EXCHANGE_WINDOW_M), replaced: Some(JsNum(0.0)), rolled: Some(JsNum(0.0)), what: Some(what.to_string()), loss: (loss > 0.0).then_some(JsNum(loss)) };
    let mut all = std::mem::take(&mut s.exchanges);
    all.push(e);
    all.sort_by(|a, b| a.deadlineM.0.partial_cmp(&b.deadlineM.0).unwrap_or(std::cmp::Ordering::Equal));
    s.exchanges = all;
    let month = s.month.0;
    let buys: Vec<GameStateExchangeBuysItem> = s.exchangeBuys.clone().unwrap_or_default();
    let pend_ix: Vec<usize> = buys.iter().enumerate().filter(|(_, b)| b.m.0 == month && b.price.0 > 0.0 && !sold.contains(&b.bbl) && s.holdings.get(&b.bbl).is_some()).map(|(i, _)| i).collect();
    s.exchangeBuys = Some(buys.iter().enumerate().filter(|(i, b)| b.m.0 == month && !pend_ix.contains(i)).map(|(_, b)| b.clone()).collect());
    if !pend_ix.is_empty() {
        let deeds: Vec<(String, f64)> = pend_ix.iter().map(|&i| (buys[i].bbl.clone(), buys[i].price.0)).collect();
        let what = if deeds.len() == 1 { "the building bought earlier this month".to_string() } else { format!("{} buildings bought earlier this month", deeds.len()) };
        apply_exchange_replacement(s, &deeds, &what);
    }
}

/// streetLoans.ts noteRegisterBuy.
pub fn note_register_buy(s: &mut GameState, bbl: &str, price: f64, from: &str) {
    s.registerBuys.get_or_insert_with(JsMap::new).set(bbl, GameStateRegisterBuysEntry { px: JsNum(max(0.0, round(price))), from: from.to_string() });
}

/// credit.ts monthlyDebtService.
pub fn monthly_debt_service(s: &GameState) -> f64 {
    let mut deeds = 0.0;
    for (_, h) in s.holdings.0.iter() {
        deeds += h.loan.val().map_or(0.0, |l| l.monthlyPmt.0);
        if let Some(m) = h.mezz.as_ref().and_then(|m| m.val()) { if m.balance.0 > 0.0 { deeds += m.monthlyPmt.0; } }
    }
    let facility = s.facility.as_ref().map_or(0.0, |f| (f.balance.0 * f.ratePct.0) / 100.0 / 12.0);
    let line = (s.loc.balance.0 * (s.econ.indexRate.0 + super::credit::LOC_SPREAD)) / 100.0 / 12.0;
    round(deeds + facility + line)
}

/// credit.ts sweepLocIdleCash: cash over a month's debt service pays the line down.
pub fn sweep_loc_idle_cash(s: &mut GameState, announce: bool) -> f64 {
    if s.loc.balance.0 <= 0.0 { return 0.0; }
    let keep = super::standingorders::cash_kept(s, monthly_debt_service(s));
    if s.cash.0 <= keep { return 0.0; }
    let sweep = min(s.loc.balance.0, (s.cash.0 - keep).floor());
    if sweep <= 0.0 { return 0.0; }
    s.loc.balance.0 -= sweep;
    s.cash.0 -= sweep;
    super::standingorders::swept(s, sweep);
    super::credit::park_cash(s, sweep);
    super::credit::loc_memo_clear();
    if announce && sweep >= 25_000.0 {
        let bal = s.loc.balance.0;
        let tail = if bal > 0.0 { format!(". Balance {}.", super::credit::loc_money(bal)) } else { ". It is paid off.".into() };
        news(s, "info", format!("Idle cash paid {} down on the line of credit{tail}", super::credit::loc_money(sweep)));
    }
    sweep
}

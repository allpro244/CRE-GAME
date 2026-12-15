//! THE MONTH'S CLOSE (sim.ts `tickMonthSteps`, the inline body after `tickTalks`), piece by piece.
//!
//! - the 1031 clock (sim.ts `closeExchanges`, actions.ts `exchangeTaxAtRisk`);
//! - the firm's own month (sim.ts `chargeFirmMonth`: overhead, the mid-year notice, overdraft and deposit interest);
//! - stale off-market asks lapsing (sim.ts `expireApproaches`).

use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::demand::money;
use super::fund::log_books;
use super::{appraise, credit, firmbills, lots, streetmonth};
use super::maturities::Town;

fn or0(x: Option<JsNum>) -> f64 { x.map_or(0.0, |v| v.0) }

/// actions.ts exchangeTaxAtRisk: the deferred tax the replacement has not yet covered.
pub fn exchange_tax_at_risk(ex: &Exchange1031) -> f64 {
    let g = ex.rolledGain.0;
    if g > 0.0 { round(ex.deferredTax.0 * max(0.0, g - or0(ex.rolled)) / g) } else { 0.0 }
}

/// sim.ts closeExchanges: at the close of the window, the boot's share of the deferred tax is due.
pub fn close_exchanges(s: &mut GameState) {
    let due: Vec<Exchange1031> = s.exchanges.iter().filter(|e| s.month.0 > e.deadlineM.0).cloned().collect();
    for ex in &due {
        let recognised = max(0.0, ex.rolledGain.0 - or0(ex.rolled));
        let tax = exchange_tax_at_risk(ex);
        if tax > 0.0 {
            s.cash = JsNum(s.cash.0 - tax);
            s.taxesPaid = JsNum(s.taxesPaid.0 + tax);
            log_books(s, "taxes", tax);
        }
        let sale = match &ex.what { Some(w) if !w.is_empty() => format!(" ({w})"), _ => String::new() };
        let replaced = or0(ex.replaced);
        let text = if replaced > 0.0 {
            format!("1031 window closed{sale} · {} replaced of {} · {} of gain recognised as boot · {} tax due.",
                money(replaced), money(ex.minPrice.0), money(recognised), money(tax))
        } else {
            format!("1031 window expired{sale} · nothing bought · {} deferred capital-gains tax now due.", money(tax))
        };
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
    }
    if !s.exchanges.is_empty() { let m = s.month.0; s.exchanges.retain(|e| m <= e.deadlineM.0); }
}

/// value.ts portfolioMark(...).gav: every deed at its owned value, and every job in the ground at its budget.
pub fn portfolio_gav(s: &mut GameState, p: &JsMap<ParcelRecord>) -> f64 {
    let mut snap = lots::TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);
    let mut gav = 0.0;
    let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    for h in &hs { gav += credit::owned_holding_value(s, &mut dv, p, &mut snap, h); }
    for d in s.developments.0.iter().map(|(_, d)| d) { gav += d.costTotal.0; }
    gav
}

/// sim.ts firmOverheadMonthly: last month's GAV at the one overhead formula, plus the development managers.
pub fn firm_overhead_monthly(s: &mut GameState, p: &JsMap<ParcelRecord>) -> f64 {
    let gav = match s.prevGav { Some(g) => g.0, None => portfolio_gav(s, p) };
    let n = s.developments.len() as f64;
    let pms = if n > 0.0 { (n / 3.0).ceil() } else { 0.0 };
    round((60_000.0 * s.econ.costIdx.0 + 0.0028 * gav) / 12.0) + firmbills::dev_team_cost_monthly(s, pms)
}

/// sim.ts chargeFirmMonth
pub fn charge_firm_month(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let ga = if s.spectator == Some(true) { 0.0 } else { firm_overhead_monthly(s, p) };
    s.cash = JsNum(s.cash.0 - ga);
    if ga != 0.0 && !ga.is_nan() { log_books(s, "ga", ga); }
    if s.month.0 % 12.0 == 6.0 {
        let m = s.month.0;
        let cut = s.holdings.0.iter().map(|(_, h)| h).filter(|h| h.planCutM.is_some_and(|c| m - c.0 <= 12.0)).count();
        if cut > 0 {
            let text = format!("Capital plan unfunded on {cut} building{} this year. Deferred maintenance: those buildings age faster.", if cut > 1 { "s" } else { "" });
            s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
        }
    }
    if s.cash.0 < 0.0 && !s.setup.as_ref().is_some_and(|g| g.sandbox) {
        let idx = s.econ.shortIndex.map_or(s.econ.indexRate.0, |v| v.0);
        let od = round(-s.cash.0 * (idx + 6.0) / 100.0 / 12.0);
        if od > 0.0 { s.cash = JsNum(s.cash.0 - od); log_books(s, "debtSvc", od); }
    }
    if s.cash.0 > 0.0 {
        let interest = round(firmbills::cash_interest_monthly(s, s.cash.0));
        if interest > 0.0 {
            s.cash = JsNum(s.cash.0 + interest);
            log_books(s, "interest", interest);
            s.depositInterestYr = Some(JsNum(or0(s.depositInterestYr) + interest));
        }
    }
}

/// sim.ts expireApproaches: an ask lapses on time (the record's life, the number's window) or on price.
pub fn expire_approaches(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let town = Town::new(s, p);
    let m = s.month.0;
    let keys: Vec<String> = s.approaches.keys().map(|k| k.to_string()).collect();
    for bbl in keys {
        let a = s.approaches.get(&bbl).unwrap().clone();
        if m > a.q.0 + 12.0 { s.approaches.remove(&bbl); continue; }
        // acquire.ts approachLive: the number is good through (askM ?? q) + CLOSE_WINDOW_M - 1
        if !a.refused && !(m <= a.askM.unwrap_or(a.q).0 + 3.0 - 1.0) { s.approaches.remove(&bbl); continue; }
        let ask = a.ask.map_or(0.0, |v| v.0);
        if a.refused || ask == 0.0 || ask.is_nan() { continue; }
        let Some(rec) = town.rec(s, &bbl) else { continue };
        let v = town.read(s, |lp, _, _| appraise::conveyed_value(s, lp, &rec, false, None));
        if v > 0.0 && ask < v * 0.85 {
            s.approaches.remove(&bbl);
            let text = format!("{}: owner withdrew their asking price (market moved).", rec.address);
            s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
        }
    }
}

fn cond_grade(idx: f64) -> &'static str {
    for &(g, lo) in super::tables::COND_BANDS { if idx >= lo { return g; } }
    "obsolete"
}

/// value.ts cityLoanScale: the median built value of every third lot over a $4M reference, 0.25 to 4.
pub fn city_loan_scale(s: &GameState, p: &JsMap<ParcelRecord>, town: &Town) -> f64 {
    let mut vals: Vec<f64> = Vec::new();
    for (i, bbl) in p.keys().enumerate() {
        if i % 3 != 0 { continue; }
        let Some(rec) = town.rec(s, bbl) else { continue };
        if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { continue; }
        let idx = super::stamps::street_cond_idx_at(s, &rec);
        let v = town.read(s, |lp, _, _| super::value::asset_value(lp, &rec, &s.econ, cond_grade(idx), Some(idx)));
        if v > 0.0 { vals.push(v); }
    }
    if vals.len() < 20 { return 1.0; }
    super::firmops::js_sort_by(&mut vals, |a, b| a - b);
    let med = vals[vals.len() / 2];
    crate::jsnum::fixed(max(0.25, crate::jsnum::min(4.0, med / 4_000_000.0)), 3)
}

/// tax.ts settleIncomeTax: the year's tax after the carried loss (80% of the income at most).
struct TaxYear { sheltered: f64, carry: f64, tax: f64 }
fn settle_income_tax(taxable: f64, carry_in: f64) -> TaxYear {
    let bank = max(0.0, carry_in);
    if !(taxable > 0.0) { return TaxYear { sheltered: 0.0, carry: round(bank - crate::jsnum::min(0.0, taxable)), tax: 0.0 }; }
    let sheltered = crate::jsnum::min(bank, taxable * 0.80);
    let taxed = taxable - sheltered;
    TaxYear { sheltered: round(sheltered), carry: round(bank - sheltered), tax: round(taxed * super::tables::INCOME_TAX_RATE) }
}

/// books.ts closePnlDepreciation: the return just filed replaces the year's accrued depreciation.
fn close_pnl_depreciation(s: &mut GameState, yr: f64, depr: f64) {
    if yr < 0.0 { return; }
    let pnl = s.pnl.get_or_insert_with(Vec::new);
    if !pnl.iter().any(|x| x.yr.0 == yr) {
        let z = JsNum(0.0);
        pnl.push(PnlYear { yr: JsNum(yr), rev: z, noi: z, leasing: z, capex: z, ga: z, intInc: z, intExp: z, depr: z, deprFinal: None, jv: z, fees: None, taxes: z });
        super::firmops::js_sort_by(pnl, |a, b| a.yr.0 - b.yr.0);
        while pnl.len() > 120 { pnl.remove(0); }
    }
    // (types.ts pnlYear: a year shifted off the end is written to a row no longer on the books)
    if let Some(e) = pnl.iter_mut().find(|x| x.yr.0 == yr) { e.depr = JsNum(round(depr)); e.deprFinal = Some(true); }
}

/// sim.ts yearEndTax: January's loan scale, the roll on the firm's deeds, and last year's income tax.
pub fn year_end_tax(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let town = Town::new(s, p);
    s.loanScale = Some(JsNum(city_loan_scale(s, p, &town)));
    let mut taxable = 0.0;
    let live_fund: Option<PlayerFund> = s.fund.as_ref().and_then(|f| f.val()).filter(|f| f.settled != Some(true)).cloned();
    let mut fund_taxable = 0.0;
    let mut firm_depr = 0.0;
    let m = s.month.0;
    let reval = m > 0.0 && m % 12.0 == 0.0 && (m / 12.0) % super::tables::REVAL_YEARS == 0.0;
    let mut snap = lots::TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);
    let bbls: Vec<String> = s.holdings.keys().map(|k| k.to_string()).collect();
    for bbl in bbls {
        let h = s.holdings.get(&bbl).unwrap().clone();
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &h.bbl) else { continue };
        let v = if h.groundLeased == Some(true) { credit::owned_holding_value(s, &mut dv, p, &mut snap, &h) }
            else { town.read(s, |lp, _, _| super::value::asset_value(lp, &rec, &s.econ, h.condition.as_str(), h.condIdx.map(|c| c.0)) * super::mark::market_adj(s, &rec)) };
        let assessed = if reval { round(v) } else { h.assessed.map_or(h.costBasis.0, |a| a.0) };
        // the roll is written before the deed's income is read (its tax line reads it)
        s.holdings.get_mut(&bbl).unwrap().assessed = Some(JsNum(assessed));
        let h = s.holdings.get(&bbl).unwrap().clone();
        let noi = credit::owned_holding_noi_yr_from_rec(s, &rec, &h);
        let loan_int = h.loan.val().map_or(0.0, |l| l.balance.0 * l.ratePct.0 / 100.0);
        let mezz_int = match h.mezz.as_ref().and_then(|x| x.val()) { Some(z) if z.balance.0 > 0.0 => z.balance.0 * z.ratePct.0 / 100.0, _ => 0.0 };
        let interest = loan_int + mezz_int;
        let improvements = town.read(s, |lp, _, _| super::holdertax::depreciable_basis(&rec, lp, h.costBasis.0, v));
        let life = super::holdertax::depr_life_yrs(rec.class.as_str());
        let taken = h.deprTaken.map_or(0.0, |d| d.0);
        let depr = max(0.0, crate::jsnum::min(improvements / life, improvements - taken));
        {
            let hm = s.holdings.get_mut(&bbl).unwrap();
            hm.deprTaken = Some(JsNum(taken + depr));
            hm.deprYr = Some(JsNum(round(depr)));
        }
        let in_fund = credit::fund_purse(s, Some(&h));
        if !in_fund { firm_depr += depr; }
        if in_fund { fund_taxable += noi - interest - depr; continue; }
        let co = super::fund::co_share_on(s, &h);
        if co > 0.0 {
            fund_taxable += (noi - interest - depr) * co;
            taxable += (noi - interest - depr) * (1.0 - co);
            continue;
        }
        if let Some(deal) = s.syndications.as_ref().and_then(|m| m.get(&h.bbl)) {
            let t = deal.lpCap.0 + deal.gpCap.0;
            let lp_share = if t > 0.0 { deal.lpCap.0 / t } else { 0.0 };
            taxable += (noi - interest - depr) * (1.0 - lp_share);
            continue;
        }
        let partner = h.jv.as_ref().map_or(0.0, |j| j.share.0);
        taxable += (noi - interest) * (1.0 - partner) - depr;
    }
    if let Some(f) = &live_fund { taxable += fund_taxable * super::fund::gp_capital_share(f); }
    {
        let last_yr = m / 12.0 - 1.0;
        let ga = s.books.iter().find(|b| b.yr.0 == last_yr).map_or(0.0, |b| b.ga.0);
        let fac_int = match &s.facility { Some(f) if f.balance.0 > 0.0 => f.balance.0 * f.ratePct.0 / 100.0, _ => 0.0 };
        let loc_int = if s.loc.balance.0 > 0.0 { s.loc.balance.0 * super::pricing::loc_rate(s) / 100.0 } else { 0.0 };
        taxable -= ga + fac_int + loc_int;
    }
    taxable += or0(s.promoteIncomeYr);
    s.promoteIncomeYr = Some(JsNum(0.0));
    taxable += or0(s.feeIncomeYr);
    s.feeIncomeYr = Some(JsNum(0.0));
    taxable += or0(s.depositInterestYr);
    s.depositInterestYr = Some(JsNum(0.0));
    close_pnl_depreciation(s, m / 12.0 - 1.0, firm_depr);
    let carry_in = or0(s.taxLossCarry);
    let yr = settle_income_tax(taxable, carry_in);
    let prior_carry = max(0.0, carry_in);
    s.taxLossCarry = Some(JsNum(yr.carry));
    let mm = |n: f64| if n >= 1e6 { money(n) } else { format!("${}K", crate::fmt::number_to_string(round(n / 1000.0))) };
    if yr.tax > 1000.0 {
        s.cash = JsNum(s.cash.0 - yr.tax);
        s.taxesPaid = JsNum(s.taxesPaid.0 + yr.tax);
        log_books(s, "taxes", yr.tax);
        let shel = if yr.sheltered > 1000.0 {
            format!(" {} of carried-forward loss went against it{}", mm(yr.sheltered),
                if yr.carry > 1000.0 { format!(", {} still banked.", mm(yr.carry)) } else { ", and the bank is now empty.".to_string() })
        } else if yr.carry > 1000.0 {
            format!(" {} of loss stays banked — a carryforward reaches only 80% of a year's income.", mm(yr.carry))
        } else { String::new() };
        let text = format!("Tax season: {} due on last year's income (after interest, overhead and depreciation).{shel}", mm(yr.tax));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
    } else if yr.carry > prior_carry + 100_000.0 {
        let text = format!("Tax season: no income tax due — depreciation and interest produced a taxable loss. {} banked against future income; {} carried forward in all.",
            mm(yr.carry - prior_carry), mm(yr.carry));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
    }
}

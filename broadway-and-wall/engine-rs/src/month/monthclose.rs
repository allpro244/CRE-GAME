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

/// value.ts collateralAsIs: a worn building's as-is value holding `occ` of its feet, never under its dirt.
pub fn collateral_as_is(lp: &super::value::LandPx, rec: &ParcelRecord, e: &Econ, occ: f64) -> f64 {
    use super::value as V;
    let cond = "worn";
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return V::asset_value(lp, rec, e, cond, None); }
    let cap_y = V::cap_rate_for(rec, e, cond, None) / 100.0 + V::tax_rate(e) * V::tax_borne_share(rec);
    let noi_nat = V::noi_yr(rec, e, cond, true, None);
    let o = max(0.0, crate::jsnum::min(1.0, occ));
    let mut gap = 0.0;
    for u in lots::uses(rec) {
        let sf = lots::use_rentable_sf(rec, &u);
        let nat = super::rent::use_occupancy(rec, e, &u, true);
        let short = max(0.0, nat - o);
        gap += sf * short * super::rent::appr_rent_psf_yr(rec, e, cond, &u, None);
    }
    let income = noi_nat / cap_y - V::lease_up_loss_pv(rec, e, rec.class.as_str(), gap, None);
    max(max(0.0, income), V::land_appraisal_floor(lp, rec, e, 0.0, 0.0))
}

/// value.ts portfolioMark: (net worth, gross asset value) in one walk of the book.
pub fn portfolio_mark(s: &mut GameState, p: &JsMap<ParcelRecord>) -> (f64, f64) {
    let mut snap = lots::TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);
    let m = s.month.0;
    let mut nw = s.cash.0;
    let mut gav = 0.0;
    nw -= s.facility.as_ref().map_or(0.0, |f| f.balance.0);
    nw -= s.leasingPayables.as_deref().unwrap_or(&[]).iter().fold(0.0, |a, x| a + x.amount.0);
    let live_fund: Option<PlayerFund> = s.fund.as_ref().and_then(|f| f.val()).filter(|f| f.settled != Some(true)).cloned();
    let fund_deposits = |s: &GameState| -> f64 {
        if live_fund.is_none() { return 0.0; }
        let mut n = 0.0;
        for (_, h) in &s.holdings.0 { if h.fundOwned == Some(true) { for t in &h.tenants { n += t.deposit.map_or(0.0, |d| d.0); } } }
        n
    };
    let mut fund_nav = match &live_fund { Some(f) => f.cash.0 - fund_deposits(s), None => 0.0 };
    let partner = super::sale::partner_share;
    let cip_equity = |s: &GameState, bbl: &str| -> f64 {
        match s.developments.get(bbl) { Some(d) => max(0.0, d.equitySpent.0 + d.drawn.0 - d.reserveUsed.0 - d.loanBalance.0), None => 0.0 }
    };
    let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    for h in &hs {
        let v = credit::owned_holding_value(s, &mut dv, p, &mut snap, h);
        gav += v;
        let eq = v - h.loan.val().map_or(0.0, |l| l.balance.0) - h.mezz.as_ref().and_then(|x| x.val()).map_or(0.0, |l| l.balance.0);
        if credit::fund_purse(s, Some(h)) { fund_nav += eq; continue; }
        let co = super::fund::co_share_on(s, h);
        if co > 0.0 { fund_nav += eq * co; nw += eq * (1.0 - co); continue; }
        if let Some(deal) = s.syndications.as_ref().and_then(|x| x.get(&h.bbl)) {
            let mut t = deal.clone();
            let eq_all = eq + cip_equity(s, &h.bbl);
            nw += sponsor_position(&mut t, eq_all, m, true);
            continue;
        }
        nw += eq * (1.0 - partner(s, h));
    }
    for (_, d) in &s.developments.0 {
        let h = s.holdings.get(&d.bbl);
        let share = if live_fund.is_none() { 0.0 } else if credit::fund_purse(s, h) { 1.0 } else { h.map_or(0.0, |h| super::fund::co_share_on(s, h)) };
        if !(share > 0.0) { continue; }
        fund_nav += share * max(0.0, d.equitySpent.0 + d.drawn.0 - d.reserveUsed.0 - d.loanBalance.0);
    }
    if let Some(f) = &live_fund { nw += super::fund::gp_interest_in_fund(f, fund_nav); }
    for (_, deal) in s.syndications.as_ref().map_or(&[][..], |x| &x.0[..]) {
        if s.holdings.get(&deal.bbl).is_none() { let mut t = deal.clone(); nw += sponsor_position(&mut t, 0.0, m, false); }
    }
    nw += s.trustNote.as_ref().and_then(|t| t.val()).map_or(0.0, |t| t.balance.0);
    for r in s.receivership.as_deref().unwrap_or(&[]) { if r.seizedM.is_some() { nw += r.amount.0; } }
    for (_, t) in s.talks.as_ref().map_or(&[][..], |x| &x.0[..]) { if t.agreed == Some(true) { nw += t.deposit.map_or(0.0, |d| d.0); } }
    nw += s.auction.as_ref().map_or(0.0, |a| a.deposit.0);
    for (_, d) in &s.developments.0 {
        let sunk = d.equitySpent.0 + d.drawn.0 - d.reserveUsed.0;
        let h = s.holdings.get(&d.bbl);
        if !(live_fund.is_some() && credit::fund_purse(s, h)) && !s.syndications.as_ref().is_some_and(|x| x.get(&d.bbl).is_some()) {
            nw += (1.0 - h.map_or(0.0, |h| super::fund::co_share_on(s, h))) * max(0.0, sunk - d.loanBalance.0);
        }
        gav += d.costTotal.0;
    }
    let notes = s.notes.clone().unwrap_or_default();
    if !notes.is_empty() {
        let town = Town::new(s, p);
        for n in &notes {
            if n.perf == NotePerf::Performing { nw += n.basis.0; continue; }
            let Some(rec) = town.rec(s, &n.bbl) else { continue };
            let occ = s.rivals.iter().find(|x| x.id == n.obligorId).and_then(|r| r.occ).map_or(0.5, |v| v.0);
            let c = town.read(s, |lp, _, _| collateral_as_is(lp, &rec, &s.econ, occ));
            nw += crate::jsnum::min(n.basis.0, round(c));
        }
    }
    nw -= s.loc.balance.0;
    for (_, h) in &s.holdings.0 {
        if live_fund.is_some() && h.fundOwned == Some(true) { continue; }
        for t in &h.tenants { nw -= t.deposit.map_or(0.0, |d| d.0); }
    }
    (nw, gav)
}

/// waterfall.ts sponsorPosition: what the sponsor would take of a deal wound up at `equity` (on a copy).
fn sponsor_position(t: &mut Syndication, equity: f64, month: f64, held: bool) -> f64 {
    let cash = super::syndicate::settle_period(t, month, held);
    if !(equity > 0.0) { return cash + equity; }
    cash + super::syndicate::distribute_gp(t, equity)
}

/// The month's mark (sim.ts markMonth): GAV for next month's overhead, the net worth on the record.
pub fn mark_month(s: &mut GameState, p: &JsMap<ParcelRecord>) -> f64 {
    let (nw, gav) = portfolio_mark(s, p);
    s.prevGav = Some(JsNum(round(gav)));
    s.nwHistory.push(JsNum(round(nw)));
    nw
}

/// sim.ts quietDeskAndCentury: months with nobody at the door, and the century marker.
pub fn quiet_desk_and_century(s: &mut GameState) {
    let m = s.month.0;
    let at_door = s.lois.iter().filter(|l| m - l.arrivedM.map_or(m, |a| a.0) <= 1.0).count()
        + s.holdings.0.iter().filter(|(_, h)| h.sale.as_ref().is_some_and(|x| x.offer.is_some() || x.bids.as_ref().is_some_and(|b| !b.is_empty()))).count()
        + s.approaches.0.iter().filter(|(_, a)| a.inbound == Some(true) && !a.refused && a.ask.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan())).count()
        + s.talks.as_ref().map_or(0, |t| t.len());
    s.quietMs = Some(JsNum(if at_door > 0 { 0.0 } else { or0(s.quietMs) + 1.0 }));
    let century = s.milestones.get("century").map(|v| v.0);
    if !century.is_some_and(|c| c != 0.0 && !c.is_nan()) && m >= 1200.0 {
        s.milestones.set("century", s.month);
        let lots = max(1.0, s.totalLots.0);
        let built = round((100.0 * (s.builtAtStart.0 + s.built.len() as f64)) / lots);
        let empty0 = round(100.0 * (1.0 - s.builtAtStart.0 / lots));
        let n = crate::fmt::number_to_string;
        let text = format!("\u{25c6} 100 years. Vacant lots then: {}%; built today: {}%; your buildings: {}.", n(empty0), n(built), s.holdings.len());
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Event, text, bbl: None, why: None, lease: None });
    }
}

/// books.ts outsideShare: the minority's share of a deed's income on the firm's statement.
fn outside_share(s: &GameState, h: &Holding) -> f64 {
    if s.syndications.as_ref().is_some_and(|x| x.get(&h.bbl).is_some()) { return 1.0 - super::sale::tax_share(s, h); }
    let co = super::fund::co_share_on(s, h);
    if co > 0.0 { return co; }
    super::sale::partner_share(s, h)
}

/// books.ts stampPnlMonth: the month's accrued interest, the minority's share of it, and a twelfth of the depreciation.
pub fn stamp_pnl_month(s: &mut GameState) {
    let (mut int_exp, mut depr, mut jv_int) = (0.0, 0.0, 0.0);
    for (_, h) in &s.holdings.0 {
        if credit::fund_purse(s, Some(h)) { continue; }
        let mut i = 0.0;
        if let Some(l) = h.loan.val() { if l.balance.0 > 0.0 { i += (l.balance.0 * l.ratePct.0) / 100.0 / 12.0; } }
        if let Some(z) = h.mezz.as_ref().and_then(|x| x.val()) { if z.balance.0 > 0.0 { i += (z.balance.0 * z.ratePct.0) / 100.0 / 12.0; } }
        int_exp += i;
        jv_int += i * outside_share(s, h);
        if s.syndications.as_ref().is_some_and(|x| x.get(&h.bbl).is_some()) { jv_int += (or0(h.deprYr) / 12.0) * outside_share(s, h); }
        depr += or0(h.deprYr) / 12.0;
    }
    if let Some(f) = &s.facility { if f.balance.0 > 0.0 { int_exp += (f.balance.0 * f.ratePct.0) / 100.0 / 12.0; } }
    if s.loc.balance.0 > 0.0 { int_exp += (s.loc.balance.0 * super::pricing::loc_rate(s)) / 100.0 / 12.0; }
    super::fund::pnl_add(s, "intExp", int_exp);
    super::fund::pnl_add(s, "jv", -jv_int);
    super::fund::pnl_add(s, "depr", depr);
}

/// sim.ts closeDeedsMonth: the news trimmed, and deeds that left the book take with them their leased fee
/// (actions.ts transferGroundLeaseOffBook), an assembled site's lots, a workout file and the deed's ledger
/// (types.ts sweepDeedLedgers).
pub fn close_deeds_month(s: &mut GameState) {
    s.news.truncate(120);
    let gl_keys: Vec<String> = s.groundLeases.as_ref().map_or(Vec::new(), |g| g.keys().map(|k| k.to_string()).collect());
    for bbl in gl_keys {
        if s.holdings.get(&bbl).is_none() { super::groundlease::transfer_off_book(s, &bbl); }
    }
    let merged: Vec<(String, String)> = s.merged.as_ref().map_or(Vec::new(), |m| m.0.iter().map(|(k, v)| (k.clone(), v.clone())).collect());
    for (child, parent) in merged {
        if s.holdings.get(&parent).is_some() || s.holdings.get(&child).is_none() { continue; }
        let dep = s.holdings.get(&child).unwrap().tenants.iter().fold(0.0, |a, t| a + t.deposit.map_or(0.0, |d| d.0));
        super::signing::move_deposit(s, &child, -dep);
        s.holdings.remove(&child);
    }
    let wk: Vec<String> = s.workouts.as_ref().map_or(Vec::new(), |w| w.keys().map(|k| k.to_string()).collect());
    for bbl in wk {
        let h = s.holdings.get(&bbl);
        let loan = h.is_some_and(|h| h.loan.val().is_some());
        let mezz = h.and_then(|h| h.mezz.as_ref()).and_then(|z| z.val()).is_some_and(|z| z.balance.0 != 0.0 && !z.balance.0.is_nan());
        if !loan && !mezz { s.workouts.as_mut().unwrap().remove(&bbl); }
    }
    if let Some(cf) = s.deedCf.as_ref() {
        let gone: Vec<String> = cf.keys().filter(|b| s.holdings.get(b).is_none()).map(|b| b.to_string()).collect();
        for b in gone { s.deedCf.as_mut().unwrap().remove(&b); }
    }
}

/// acquire.ts reconcileContracts: a listed building gone from under a contract voids it (voidContract), earnest money back.
pub fn reconcile_contracts(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let Some(talks) = s.talks.as_ref() else { return };
    let all: Vec<Talks> = talks.0.iter().map(|(_, t)| t.clone()).collect();
    for t in all {
        if t.offMarket == Some(true) || s.holdings.get(&t.bbl).is_some() { continue; }
        if s.listings.iter().any(|l| l.bbl == t.bbl) { continue; }
        let why = format!("{} withdrawn before closing; contract void", p.get(&t.bbl).map_or(t.bbl.as_str(), |r| r.address.as_str()));
        // voidContract
        let Some(tk) = s.talks.as_mut().and_then(|m| m.remove(&t.bbl)) else { continue };
        if s.talks.as_ref().is_some_and(|m| m.is_empty()) { s.talks = None; }
        let dep = if tk.agreed == Some(true) { tk.deposit.map_or(0.0, |d| d.0) } else { 0.0 };
        if dep > 0.0 { s.cash = JsNum(s.cash.0 + dep); log_books(s, "bought", -dep); }
        let text = format!("{why}{}.", if dep > 0.0 { format!(" and your {} of earnest money is returned", super::demand::fmt_m(dep)) } else { String::new() });
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
    }
    if s.talks.as_ref().is_some_and(|m| m.is_empty()) { s.talks = None; }
}

/// rivals.ts recordDryPowder: Σ deployable / Σ (deployable + invested equity) over the living firms that bid, to four places.
pub fn record_dry_powder(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let town = Town::new(s, p);
    let (mut dry, mut held) = (0.0, 0.0);
    for r in s.rivals.iter().filter(|r| r.failedM.is_none()) {
        if r.builderProf.is_some() { continue; }
        dry += town.read(s, |lp, recs, _| super::room::deployable(s, lp, recs, r));
        held += max(0.0, r.aum.map_or(0.0, |v| v.0) - r.debt.0);
    }
    let v = if dry + held > 0.0 { round((dry / (dry + held)) * 1e4) / 1e4 } else { 0.0 };
    s.dryHist.get_or_insert_with(Vec::new).push(JsNum(v));
}

/// sim.ts MILESTONES and checkMilestones: each rung passed is stamped with the month and told once.
pub fn check_milestones(s: &mut GameState, nw: f64) {
    if s.setup.as_ref().is_some_and(|g| g.sandbox) { return; }
    let n_hold = s.holdings.len() as f64;
    let delivered = or0(s.delivered);
    let fund = s.fund.as_ref().and_then(|f| f.val());
    let fund1 = fund.is_some_and(|f| f.settled == Some(true) && f.failed != Some(true) && !f.inKind.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan())) || or0(s.fundsRaised) >= 2.0;
    let m = s.month.0;
    let tests: [(&str, &str, bool); 22] = [
        ("deed1", "First deed recorded", n_hold + s.exits.len() as f64 >= 1.0),
        ("lease1", "First lease signed", s.holdings.0.iter().any(|(_, h)| h.tenants.iter().any(|t| t.startM.0 > h.boughtM.0))),
        ("tower1", "First development delivered", delivered >= 1.0),
        ("exit1", "First profitable exit", s.exits.iter().any(|e| e.forced != Some(true) && e.gain.0 > 0.0)),
        ("irr20", "An exit at a 20% IRR", s.exits.iter().any(|e| e.forced != Some(true) && e.irr.as_ref().and_then(|x| x.val()).map_or(-1.0, |v| v.0) >= 0.2)),
        ("nw25", "Net worth $25M", nw >= 25e6),
        ("nw100", "Net worth $100M", nw >= 100e6),
        ("fund1", "A fund raised and returned", fund1),
        ("nw500", "Net worth $500M", nw >= 500e6),
        ("street1", "Top of the league", s.yearMarks.as_deref().unwrap_or(&[]).iter().any(|x| x.y.0 >= 0.0 && x.rank.0 == 1.0)),
        ("nw1b", "The billion-dollar book", nw >= 1e9),
        ("ten", "Ten buildings under management", n_hold >= 10.0),
        ("twentyfive", "A quarter-hundred holdings", n_hold >= 25.0),
        ("half", "Fifty years in town", m >= 600.0),
        ("nw5b", "Five billion under management", nw >= 5e9),
        ("fifty", "Fifty buildings under management", n_hold >= 50.0),
        ("hundred", "A hundred deeds recorded", n_hold + s.exits.len() as f64 >= 100.0),
        ("builder", "Twenty-five buildings of your own making", delivered >= 25.0),
        ("share", "A twentieth of the city's built stock", n_hold >= max(12.0, 0.05 * (s.builtAtStart.0 + s.built.len() as f64))),
        ("diamond", "Seventy-five years in town", m >= 900.0),
        ("sesqui", "A hundred and fifty years in town", m >= 1800.0),
        ("bicent", "Two centuries in town", m >= 2400.0),
    ];
    for (id, label, pass) in tests {
        if s.milestones.get(id).is_none() && pass {
            s.milestones.set(id, s.month);
            s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Event, text: format!("\u{25c6} Milestone: {label}."), bbl: None, why: None, lease: None });
        }
    }
}

/// firmCapital.ts firmCapital(...).tier: the firm's maturity, 0 to 5, off its lenders, clean exits, vehicle and book.
pub fn firm_capital_tier(s: &GameState) -> f64 {
    let vals: Vec<f64> = s.lenderRel.0.iter().map(|(_, v)| v.0).collect();
    let lender = if vals.is_empty() { 20.0 } else { vals.iter().fold(0.0, |a, b| a + b) / vals.len() as f64 };
    let exits = s.exits.iter().filter(|e| e.forced != Some(true) && e.gain.0 > 0.0).count() as f64;
    let fund = s.fund.as_ref().and_then(|f| f.val());
    let live_fund = fund.is_some_and(|f| f.settled != Some(true));
    let fund_realised = fund.is_some_and(|f| f.settled == Some(true) && f.failed != Some(true) && !f.inKind.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()));
    let nw = match s.nwHistory.last() { Some(v) => v.0, None => s.cash.0 };
    let holdings = s.holdings.len() as f64;
    let clamp01 = |x: f64| max(0.0, crate::jsnum::min(1.0, x));
    let pillars = [
        clamp01((lender - 20.0) / 80.0),
        clamp01(exits / 8.0),
        if live_fund { 1.0 } else if s.fundFailedM.is_some() { 0.15 } else if fund_realised { 0.75 } else { 0.0 },
        clamp01(0.55 * crate::jsnum::min(1.0, crate::fmath::log10(max(1.0, nw)) / 9.0) + 0.45 * crate::jsnum::min(1.0, holdings / 40.0)),
    ];
    let score = pillars.iter().fold(0.0, |a, p| a + p) / pillars.len() as f64;
    max(0.0, crate::jsnum::min(5.0, (score * 6.0 - 1e-9).floor()))
}

/// standing.ts streetStanding: (rank, of, medianRival, the name above) among the living firms by equity.
fn street_standing(s: &GameState, town: &Town, nw: f64) -> (f64, f64, f64, Option<String>) {
    let me = s.firm.as_ref().map_or_else(|| "You".to_string(), |f| f.name.clone());
    let mut board: Vec<(String, f64, bool)> = vec![(me, nw, true)];
    for r in s.rivals.iter().filter(|r| r.failedM.is_none()) {
        let aum = town.read(s, |lp, recs, _| super::mark::mark_rival(s, lp, recs, r).aum);
        board.push((r.name.clone(), aum - r.debt.0 + r.cash.0, false));
    }
    super::firmops::js_sort_by(&mut board, |a, b| b.1 - a.1);
    let i = board.iter().position(|x| x.2).unwrap();
    let mut others: Vec<f64> = board.iter().filter(|x| !x.2).map(|x| x.1).collect();
    super::firmops::js_sort_by(&mut others, |a, b| a - b);
    let median = if others.is_empty() { 0.0 } else { others[(others.len() - 1) / 2] };
    ((i + 1) as f64, board.len() as f64, median, if i > 0 { Some(board[i - 1].0.clone()) } else { None })
}

/// standing.ts stampYearMark: the opening mark the first time, then each December's.
pub fn stamp_year_mark(s: &mut GameState, p: &JsMap<ParcelRecord>, nw: f64) {
    let town = Town::new(s, p);
    if s.yearMarks.is_none() {
        let nw0 = s.nwHistory.first().map_or(nw, |v| v.0);
        let (rank, of, med, above) = street_standing(s, &town, nw0);
        let tier = firm_capital_tier(s);
        s.yearMarks = Some(vec![YearMark { y: JsNum(-1.0), m: JsNum(0.0), nw: JsNum(nw0), rank: JsNum(rank), of: JsNum(of), medianRival: JsNum(med), holdings: JsNum(0.0), above, tier: Some(JsNum(tier)) }]);
    }
    if s.month.0 % 12.0 != 11.0 { return; }
    let y = (s.month.0 / 12.0).floor();
    if s.yearMarks.as_ref().unwrap().iter().any(|x| x.y.0 == y) { return; }
    let (rank, of, med, above) = street_standing(s, &town, nw);
    let tier = firm_capital_tier(s);
    let mark = YearMark { y: JsNum(y), m: s.month, nw: JsNum(round(nw)), rank: JsNum(rank), of: JsNum(of), medianRival: JsNum(round(med)), holdings: JsNum(s.holdings.len() as f64), above, tier: Some(JsNum(tier)) };
    let ym = s.yearMarks.as_mut().unwrap();
    ym.push(mark);
    if ym.len() > 240 { let n = ym.len() - 240; ym.drain(1..1 + n); }
}

/// books.ts captureBalanceSnapshot (buildBalanceSheet, line by line): the sheet as December closes.
fn capture_balance_snapshot(s: &mut GameState, p: &JsMap<ParcelRecord>) -> BalanceSnapshot {
    let mut snap = lots::TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);
    let m = s.month.0;
    let (mut prop_gross, mut mortgages, mut land_only, mut bldg_count, mut land_count) = (0.0, 0.0, 0.0, 0.0, 0.0);
    let (mut mezz, mut partners, mut fund_nav, mut fund_deeds) = (0.0, 0.0, 0.0, 0.0);
    let live_fund: Option<PlayerFund> = s.fund.as_ref().and_then(|f| f.val()).filter(|f| f.settled != Some(true)).cloned();
    let deps_on = |h: &Holding| h.tenants.iter().fold(0.0, |a, t| a + t.deposit.map_or(0.0, |d| d.0));
    let fund_deposits = |s: &GameState| -> f64 {
        if live_fund.is_none() { return 0.0; }
        s.holdings.0.iter().filter(|(_, h)| h.fundOwned == Some(true)).fold(0.0, |a, (_, h)| a + deps_on(h))
    };
    if let Some(f) = &live_fund { fund_nav = f.cash.0 - fund_deposits(s); }
    let mut by_class: JsMap<BalanceSnapshotByClassEntry> = JsMap::new();
    let cip_equity = |s: &GameState, bbl: &str| -> f64 {
        match s.developments.get(bbl) { Some(d) => max(0.0, d.equitySpent.0 + d.drawn.0 - d.reserveUsed.0 - d.loanBalance.0), None => 0.0 }
    };
    let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    for h in &hs {
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &h.bbl) else { continue };
        let v = credit::owned_holding_value(s, &mut dv, p, &mut snap, h);
        let debt = h.loan.val().map_or(0.0, |l| l.balance.0);
        let junior = h.mezz.as_ref().and_then(|x| x.val()).map_or(0.0, |l| l.balance.0);
        if credit::fund_purse(s, Some(h)) { fund_nav += v - debt - junior; fund_deeds += 1.0; continue; }
        let co = super::fund::co_share_on(s, h);
        if co > 0.0 { fund_nav += (v - debt - junior) * co; fund_deeds += 1.0; }
        mezz += junior;
        if let Some(deal) = s.syndications.as_ref().and_then(|x| x.get(&h.bbl)) {
            let eq_all = v - debt - junior + cip_equity(s, &h.bbl);
            let mut t = deal.clone();
            partners += eq_all - sponsor_position(&mut t, eq_all, m, true);
        } else {
            partners += (v - debt - junior) * (if co > 0.0 { co } else { super::sale::partner_share(s, h) });
        }
        prop_gross += v;
        mortgages += debt;
        let cls: String = if h.groundLeased == Some(true) { "leased fee".into() }
            else if rec.class == AssetClass::Land || !(rec.floors.0 > 0.0) { "land".into() } else { rec.class.as_str().to_string() };
        if cls == "land" || cls == "leased fee" { land_only += v; land_count += 1.0; } else { bldg_count += 1.0; }
        let e = match by_class.get(&cls) { Some(e) => e.clone(), None => BalanceSnapshotByClassEntry { n: JsNum(0.0), gross: JsNum(0.0), debt: JsNum(0.0) } };
        by_class.set(&cls, BalanceSnapshotByClassEntry { n: JsNum(e.n.0 + 1.0), gross: JsNum(e.gross.0 + v), debt: JsNum(e.debt.0 + debt) });
    }
    for (_, deal) in s.syndications.as_ref().map_or(&[][..], |x| &x.0[..]) {
        if s.holdings.get(&deal.bbl).is_none() { let mut t = deal.clone(); partners -= sponsor_position(&mut t, 0.0, m, false); }
    }
    let (mut cip, mut cip_debt, mut cip_n) = (0.0, 0.0, 0.0);
    for (_, d) in &s.developments.0 {
        let sunk = max(0.0, d.equitySpent.0 + d.drawn.0 - d.reserveUsed.0);
        let lb = d.loanBalance.0;
        let h = s.holdings.get(&d.bbl);
        if live_fund.is_some() && credit::fund_purse(s, h) { fund_nav += max(0.0, sunk - lb); continue; }
        let co = h.map_or(0.0, |h| super::fund::co_share_on(s, h));
        if co > 0.0 { fund_nav += co * max(0.0, sunk - lb); partners += co * max(0.0, sunk - crate::jsnum::min(lb, sunk)); }
        cip += sunk;
        cip_debt += crate::jsnum::min(lb, sunk);
        cip_n += 1.0;
    }
    let mut notes_val = 0.0;
    let notes = s.notes.clone().unwrap_or_default();
    if !notes.is_empty() {
        let town = Town::new(s, p);
        for n in &notes {
            if n.perf == NotePerf::Performing { notes_val += n.basis.0; continue; }
            let Some(rec) = town.rec(s, &n.bbl) else { continue };
            let occ = s.rivals.iter().find(|x| x.id == n.obligorId).and_then(|r| r.occ).map_or(0.5, |v| v.0);
            let c = town.read(s, |lp, _, _| collateral_as_is(lp, &rec, &s.econ, occ));
            notes_val += crate::jsnum::min(n.basis.0, round(c));
        }
    }
    let deposits = s.holdings.0.iter().fold(0.0, |a, (_, h)| a + deps_on(h)) - fund_deposits(s);
    let loc_bal = s.loc.balance.0;
    let loc_lim = credit::line_sizing(s, &mut dv, p, &mut snap).limit;
    let facility = s.facility.as_ref().map_or(0.0, |f| f.balance.0);
    let cash = s.cash.0;
    let fund_interest = live_fund.as_ref().map_or(0.0, |f| super::fund::gp_interest_in_fund(f, fund_nav)) + s.trustNote.as_ref().and_then(|t| t.val()).map_or(0.0, |t| t.balance.0);
    let total_assets = cash + prop_gross + max(0.0, cip) + notes_val + fund_interest;
    let brokers = s.leasingPayables.as_deref().unwrap_or(&[]).iter().fold(0.0, |a, x| a + x.amount.0);
    let total_liab = mortgages + mezz + partners + cip_debt + facility + loc_bal + deposits + brokers;
    let nw_engine = portfolio_mark(s, p).0;
    let rate = super::pricing::loc_rate(s);
    let j = JsNum;
    BalanceSnapshot {
        m: s.month, cash: j(cash), deposits: j(deposits), propGross: j(prop_gross), mortgages: j(mortgages), landOnly: j(land_only),
        bldgCount: j(bldg_count), landCount: j(land_count), byClass: by_class, cip: j(cip), cipDebt: j(cip_debt), cipN: j(cip_n),
        notesVal: j(notes_val), noteCount: j(notes.len() as f64), locBal: j(loc_bal), locLim: j(loc_lim), facility: j(facility),
        fundInterest: Some(j(fund_interest)), fundDeeds: Some(j(fund_deeds)), mezz: Some(j(mezz)), partners: Some(j(partners)),
        totalAssets: j(total_assets), totalLiab: j(total_liab), equity: j(total_assets - total_liab), nwEngine: j(nw_engine), rate: j(rate),
    }
}

/// books.ts maybeStampYearEndBalance: December's sheet kept, one a year, the last 120.
pub fn maybe_stamp_year_end_balance(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if s.month.0 < 0.0 || s.month.0 % 12.0 != 11.0 { return; }
    let snap = capture_balance_snapshot(s, p);
    let yr = (s.month.0 / 12.0).floor();
    let mut without: Vec<BalanceSnapshot> = s.balanceHistory.take().unwrap_or_default().into_iter().filter(|b| (b.m.0 / 12.0).floor() != yr).collect();
    without.push(snap);
    let n = without.len();
    if n > 120 { without.drain(0..n - 120); }
    s.balanceHistory = Some(without);
}

/// sim.ts liquidityNotice: twice a year, cash and line too thin for the leases waiting on empty floors.
pub fn liquidity_notice(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if !(s.cash.0 >= 0.0) || s.gameOver.val().is_some() { return; }
    let mut snap = lots::TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);
    let liquid = s.cash.0 + credit::loc_available(s, &mut dv, p, &mut snap);
    let mut empty_sf = 0.0;
    let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    for h in &hs {
        if s.developments.get(&h.bbl).is_some() { continue; }
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &h.bbl) else { continue };
        if rec.class == AssetClass::Land { continue; }
        empty_sf += super::leasereads::vacant_sf(&rec, h);
    }
    if empty_sf > 8000.0 && liquid < max(400_000.0, empty_sf * 0.35) && s.month.0 % 6.0 == 0.0 {
        let l = if liquid >= 1e6 { money(liquid) } else { format!("${}k", crate::fmt::to_fixed(liquid / 1000.0, 0)) };
        let text = format!("{}k sf vacant vs {l} of cash and line. TI and commissions are due at signing.", crate::fmt::to_fixed(empty_sf / 1000.0, 0));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
    }
}

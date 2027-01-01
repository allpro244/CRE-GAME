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
            // (the losing buildings' part of what was not replaced is a loss of the year, and the tax is on the rest)
            let loss = or0(ex.loss) * recognised / ex.rolledGain.0;
            super::sale::note_sale_tax(s, recognised + loss, tax);
            super::sale::note_sale_tax(s, -loss, 0.0);
        }
        let sale = match &ex.what { Some(w) if !w.is_empty() => format!(" ({w})"), _ => String::new() };
        let replaced = or0(ex.replaced);
        let text = if replaced > 0.0 {
            format!("1031 window closed{sale} · {} replaced of {} · {} of the gain is now taxable · {} tax due.",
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
    for h in &hs { gav += credit::carried_value(s, &mut dv, p, &mut snap, h).0; }
    for d in s.developments.0.iter().map(|(_, d)| d) { gav += d.costTotal.0; }
    gav
}

/// Development managers on staff for so many jobs under way, yours or a competitor's (firmbills.rs managers).
pub(super) fn job_managers(jobs: usize) -> f64 { (jobs as f64 / super::room::PROJECTS_PER_PM).ceil() }
/// What one more job adds to your staff a year, said on the Build page before it starts: a manager, where those you have are full.
pub fn job_staff_yr(s: &GameState) -> f64 {
    let n = s.developments.len();
    12.0 * (firmbills::dev_team_cost_monthly(s, job_managers(n + 1)) - firmbills::dev_team_cost_monthly(s, job_managers(n)))
}
/// sim.ts firmOverheadMonthly: last month's GAV at the one overhead formula, plus the development managers.
pub fn firm_overhead_monthly(s: &mut GameState, p: &JsMap<ParcelRecord>) -> f64 {
    let gav = match s.prevGav { Some(g) => g.0, None => portfolio_gav(s, p) };
    let pms = job_managers(s.developments.len());
    round((firmbills::firm_overhead_annual(s.econ.costIdx.0, gav) - super::manage::kept_yr(Some(&your_run(s, p))) + your_payroll_yr(s, p)) / 12.0) + firmbills::dev_team_cost_monthly(s, pms)
}
/// Your asset managers and acquisitions staff a year (staff.rs).
pub fn your_payroll_yr(s: &GameState, p: &JsMap<ParcelRecord>) -> f64 { let (n, c) = super::staff::your_counts(s, p); super::staff::payroll_yr(s, n, c) }
/// What a building takes off your G&A a year by standing beside others you run (manage.rs): one you have, or would buy.
pub fn ga_saved_yr(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> f64 {
    let Some(rec) = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl).filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0) else { return 0.0 };
    let own = s.holdings.get(bbl);
    let fee = match own {
        Some(h) => super::holding::operating_statement(&rec, &s.econ, &super::holding::HoldView::of(h), s.month.0).mgmt,
        None => super::value::noi_mgmt(&rec, &s.econ, super::holding::initial_condition(&rec), true, None),
    };
    round(super::manage::adds_yr(Some(&your_run(s, p)), &rec, fee, own.is_some()))
}
/// What you run, by district (manage.rs), at this month's fees.
pub fn your_run(s: &GameState, p: &JsMap<ParcelRecord>) -> super::manage::Run {
    let mut run = super::manage::Run::new();
    if s.holdings.0.is_empty() { return run; }
    let mut snap = lots::TownSnap::new(s, p);
    for (b, h) in s.holdings.0.iter() {
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, b).filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0) else { continue };
        let v = super::holding::HoldView::of(h);
        if v.ground_leased { continue; }
        let gut = v.renovating_until.is_some_and(|x| s.month.0 < x);
        super::manage::note(&mut run, &rec.district, lots::rentable_sf(&rec), if gut { 0.0 } else { super::holding::operating_statement(&rec, &s.econ, &v, s.month.0).mgmt });
    }
    run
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
            let text = format!("Planned upkeep was skipped on {cut} building{} this year for lack of cash. {} faster.", if cut > 1 { "s" } else { "" }, if cut > 1 { "Those buildings age" } else { "That building ages" });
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
    super::fund::fund_cash_interest(s);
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
        if (!a.refused || a.left == Some(true)) && !(m <= a.askM.unwrap_or(a.q).0 + 3.0 - 1.0) { s.approaches.remove(&bbl); continue; }
        let ask = a.ask.map_or(0.0, |v| v.0);
        // (an owner's own number stands for as long as it said: it can be low because the owner has a reason to sell)
        if a.refused || ask == 0.0 || ask.is_nan() || a.reserve.is_some() { continue; }
        let Some(rec) = town.rec(s, &bbl) else { continue };
        let v = town.read(s, |lp, _, _| appraise::conveyed_value(s, lp, &rec, false, None));
        if v > 0.0 && ask < v * 0.85 {
            s.approaches.remove(&bbl);
            let text = format!("{}: owner withdrew their asking price (market moved).", rec.address);
            s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
        }
    }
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

/// Close annual counters before any January transactions. Interest and fees
/// already hit the P&L as earned. Promote only hits the tax return.
pub fn open_month(s: &mut GameState) {
    if s.month.0 % 12.0 == 11.0 {
        let promote = or0(s.promoteIncomeYr);
        super::fund::pnl_add(s, "taxAdj", promote);
        s.promoteIncomeYr = Some(JsNum(0.0));
        s.feeIncomeYr = Some(JsNum(0.0));
        s.depositInterestYr = Some(JsNum(0.0));
    }
    s.month.0 += 1.0;
}

/// sim.ts yearEndTax: the roll on the firm's deeds, and last year's income tax.
pub fn year_end_tax(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let town = Town::new(s, p);
    let m = s.month.0;
    let reval = m > 0.0 && m % 12.0 == 0.0 && (m / 12.0) % super::tables::REVAL_YEARS == 0.0;
    let mut snap = lots::TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);
    let bbls: Vec<String> = s.holdings.keys().map(|k| k.to_string()).collect();
    for bbl in bbls {
        let h = s.holdings.get(&bbl).unwrap().clone();
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &h.bbl) else { continue };
        let v = if h.groundLeased == Some(true) { credit::owned_holding_value(s, &mut dv, p, &mut snap, &h) }
            else { town.read(s, |lp, _, _| super::value::freehold_value(lp, &rec, &s.econ, h.condition.as_str(), h.condIdx.map(|c| c.0)) * super::mark::market_adj(s, &rec)) };
        let assessed = if reval { round(v) } else { h.assessed.map_or(h.costBasis.0, |a| a.0) };
        s.holdings.get_mut(&bbl).unwrap().assessed = Some(JsNum(assessed));
    }
    // The tax period is closed. January acquisitions, dispositions and debt
    // changes cannot alter earnings already accrued on last year's deeds.
    let last_yr = m / 12.0 - 1.0;
    let taxable = if let Some(e) = s.pnl.as_mut().and_then(|rows| rows.iter_mut().find(|x| x.yr.0 == last_yr)) {
        e.deprFinal = Some(true);
        e.noi.0 + e.intInc.0 + or0(e.fees) - e.ga.0 - e.intExp.0 - e.jv.0 - e.depr.0 + or0(e.taxAdj)
    } else {
        // Legacy saves without a P&L have no separate interest expense or
        // depreciation. Use only recorded income and overhead for that year.
        s.books.iter().find(|b| b.yr.0 == last_yr).map_or(0.0, |b| b.noi.0 + b.interest.0 + or0(b.fees) - b.ga.0)
    };
    let (back, sale_loss) = super::sale::net_year_sales(s, last_yr);
    let taxable = taxable - sale_loss;
    let carry_in = or0(s.taxLossCarry);
    let yr = settle_income_tax(taxable, carry_in);
    let prior_carry = max(0.0, carry_in);
    s.taxLossCarry = Some(JsNum(yr.carry));
    let mm = |n: f64| if n >= 1e6 { money(n) } else { format!("${}K", crate::fmt::number_to_string(round(n / 1000.0))) };
    if back > 0.0 {
        s.cash = JsNum(s.cash.0 + back);
        s.taxesPaid = JsNum(s.taxesPaid.0 - back);
        log_books(s, "taxes", -back);
        let text = format!("Tax season: {} of tax on last year's sales refunded, for the losses on others.", mm(back));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
    }
    if yr.tax > 1000.0 {
        s.cash = JsNum(s.cash.0 - yr.tax);
        s.taxesPaid = JsNum(s.taxesPaid.0 + yr.tax);
        log_books(s, "taxes", yr.tax);
        let shel = if yr.sheltered > 1000.0 {
            format!(" {} of earlier losses was taken off that income{}", mm(yr.sheltered),
                if yr.carry > 1000.0 { format!(", and {} is still left.", mm(yr.carry)) } else { ", and none is left.".to_string() })
        } else if yr.carry > 1000.0 {
            format!(" {} of earlier losses is still left: they can cover only 80% of a year's income.", mm(yr.carry))
        } else { String::new() };
        let text = format!("Tax season: {} due on last year's income (after interest, overhead, depreciation and losses on sales).{shel}", mm(yr.tax));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
    } else if yr.carry > prior_carry + 100_000.0 {
        let text = format!("Tax season: no income tax due. The year was a loss for tax. {} is saved against future income; {} saved in all.",
            mm(yr.carry - prior_carry), mm(yr.carry));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
    }
}

/// value.ts portfolioMark: (net worth, gross asset value) in one walk of the book.
pub fn portfolio_mark(s: &mut GameState, p: &JsMap<ParcelRecord>) -> (f64, f64) { portfolio_mark_seen(s, p, &mut |_| ()) }
/// A term of the mark, as it goes in (month/nwwhy.rs reads them).
pub(crate) enum Term<'a> {
    /// a deed: its value, how far a signed sale holds that under the appraisal, its loans, and the part of the equity that is the player's
    Deed(&'a Holding, f64, f64, f64, f64),
    /// a job: the money sunk in it past its loan, and the player's part
    Job(&'a str, f64, f64),
    /// lent out, in escrow, or due from a failed bank
    Lent(f64),
    /// the live fund's net asset value, its investors' part and yours together
    Fund(f64),
}
pub(crate) fn portfolio_mark_seen(s: &mut GameState, p: &JsMap<ParcelRecord>, seen: &mut dyn FnMut(Term)) -> (f64, f64) {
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
    // (a contract's deposit is still whoever's paid it until the closing)
    let escrow = |fund: bool| s.talks.as_ref().map_or(&[][..], |x| &x.0[..]).iter().filter(|(_, t)| t.agreed == Some(true))
        .fold(0.0, |a, (_, t)| { let f = t.fundDeposit.map_or(0.0, |d| d.0); a + if fund { f } else { t.deposit.map_or(0.0, |d| d.0) - f } });
    let (own_escrow, fund_escrow) = (escrow(false), escrow(true));
    if live_fund.is_some() { fund_nav += fund_escrow; }
    let partner = super::sale::partner_share;
    let cip_equity = |s: &GameState, bbl: &str| -> f64 {
        match s.developments.get(bbl) { Some(d) => max(0.0, d.equitySpent.0 + d.drawn.0 - d.reserveUsed.0 - d.loanBalance.0), None => 0.0 }
    };
    let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    for h in &hs {
        let (v, cut) = credit::carried_value(s, &mut dv, p, &mut snap, h);
        gav += v;
        let eq = v - h.loan.val().map_or(0.0, |l| l.balance.0) - h.mezz.as_ref().and_then(|x| x.val()).map_or(0.0, |l| l.balance.0);
        if credit::fund_purse(s, Some(h)) { fund_nav += eq; continue; }
        let co = super::fund::co_share_on(s, h);
        if co > 0.0 { fund_nav += eq * co; nw += eq * (1.0 - co); seen(Term::Deed(h, v, cut, v - eq, eq * (1.0 - co))); continue; }
        if let Some(deal) = s.syndications.as_ref().and_then(|x| x.get(&h.bbl)) {
            let mut t = deal.clone();
            let eq_all = eq + cip_equity(s, &h.bbl);
            let yours = sponsor_position(&mut t, eq_all, m, true);
            nw += yours;
            seen(Term::Deed(h, v, cut, v - eq, yours));
            continue;
        }
        nw += eq * (1.0 - partner(s, h));
        seen(Term::Deed(h, v, cut, v - eq, eq * (1.0 - partner(s, h))));
    }
    for (_, d) in &s.developments.0 {
        let h = s.holdings.get(&d.bbl);
        let share = if live_fund.is_none() { 0.0 } else if credit::fund_purse(s, h) { 1.0 } else { h.map_or(0.0, |h| super::fund::co_share_on(s, h)) };
        if !(share > 0.0) { continue; }
        fund_nav += share * max(0.0, d.equitySpent.0 + d.drawn.0 - d.reserveUsed.0 - d.loanBalance.0);
    }
    if let Some(f) = &live_fund { nw += super::fund::gp_interest_in_fund(f, fund_nav); seen(Term::Fund(fund_nav)); }
    for (_, deal) in s.syndications.as_ref().map_or(&[][..], |x| &x.0[..]) {
        if s.holdings.get(&deal.bbl).is_none() { let mut t = deal.clone(); nw += sponsor_position(&mut t, 0.0, m, false); }
    }
    let trust_note = s.trustNote.as_ref().and_then(|t| t.val()).map_or(0.0, |t| t.balance.0);
    nw += trust_note;
    seen(Term::Lent(trust_note));
    for r in s.receivership.as_deref().unwrap_or(&[]) { if r.seizedM.is_some() { nw += r.amount.0; seen(Term::Lent(r.amount.0)); } }
    nw += own_escrow;
    seen(Term::Lent(own_escrow));
    for (_, d) in &s.developments.0 {
        let sunk = d.equitySpent.0 + d.drawn.0 - d.reserveUsed.0;
        let h = s.holdings.get(&d.bbl);
        if !(live_fund.is_some() && credit::fund_purse(s, h)) && !s.syndications.as_ref().is_some_and(|x| x.get(&d.bbl).is_some()) {
            let yours = (1.0 - h.map_or(0.0, |h| super::fund::co_share_on(s, h))) * max(0.0, sunk - d.loanBalance.0);
            nw += yours;
            seen(Term::Job(&d.bbl, max(0.0, sunk - d.loanBalance.0), yours));
        } else if !(live_fund.is_some() && credit::fund_purse(s, h)) { seen(Term::Job(&d.bbl, max(0.0, sunk - d.loanBalance.0), 0.0)); }
        gav += d.costTotal.0;
    }
    let notes = s.notes.clone().unwrap_or_default();
    if !notes.is_empty() {
        let town = Town::new(s, p);
        for n in &notes {
            if n.perf == NotePerf::Performing { nw += n.basis.0; seen(Term::Lent(n.basis.0)); continue; }
            let Some(rec) = town.rec(s, &n.bbl) else { continue };
            let occ = s.rivals.iter().find(|x| x.id == n.obligorId).and_then(|r| r.occ).map_or(0.5, |v| v.0);
            let c = town.read(s, |lp, _, _| super::networth::collateral_as_is_at(lp, &rec, &s.econ, occ));
            let worth = crate::jsnum::min(n.basis.0, round(c));
            nw += worth;
            seen(Term::Lent(worth));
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
    super::apprmonth::stamp_bases(s, p);
    let (nw, gav) = super::nwwhy::close_month(s, p);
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
        let text = format!("100 years. Vacant lots then: {}%; built today: {}%; your buildings: {}.", n(empty0), n(built), s.holdings.len());
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Event, text, bbl: None, why: None, lease: None });
    }
}

/// books.ts outsideShare: the minority's share of a deed's income on the firm's statement.
pub(super) fn outside_share(s: &GameState, h: &Holding) -> f64 {
    if s.syndications.as_ref().is_some_and(|x| x.get(&h.bbl).is_some()) { return 1.0 - super::sale::tax_share(s, h); }
    let co = super::fund::co_share_on(s, h);
    if co > 0.0 { return co; }
    super::sale::partner_share(s, h)
}

/// Pass-through on the fund sleeve only. Direct income less the outside
/// share is already on the firm's P&L.
pub(super) fn gp_tax_share(s: &GameState, h: &Holding) -> f64 {
    let sleeve = if credit::fund_purse(s, Some(h)) { 1.0 } else { super::fund::co_share_on(s, h) };
    sleeve * s.fund.as_ref().and_then(|f| f.val()).map_or(0.0, super::fund::gp_capital_share)
}

/// Accrue interest and depreciation on deeds held this month. A sale must
/// retain those months on the return and recapture only depreciation taken.
pub fn stamp_pnl_month(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let (mut int_exp, mut depr, mut jv_int, mut gp_adj) = (0.0, 0.0, 0.0, 0.0);
    let mut town = None;
    let mut updates = Vec::new();
    for (key, h) in &s.holdings.0 {
        let mut d = 0.0;
        let t = town.get_or_insert_with(|| Town::new(s, p));
        if let Some(rec) = t.rec(s, key) {
            let v = h.yrApprV.map_or(super::credit::cost_paid(h), |v| v.0);
            let basis = t.read(s, |lp, _, _| super::holdertax::depreciable_basis(&rec, lp, h.costBasis.0, v));
            let annual = basis / super::holdertax::depr_life_yrs(rec.class.as_str());
            let taken = or0(h.deprTaken);
            d = (annual / 12.0).min((basis - taken).max(0.0));
            updates.push((key.clone(), taken + d, annual));
        }
        let mut i = 0.0;
        if let Some(l) = h.loan.val() { if l.balance.0 > 0.0 { i += (l.balance.0 * l.ratePct.0) / 100.0 / 12.0; } }
        if let Some(z) = h.mezz.as_ref().and_then(|x| x.val()) { if z.balance.0 > 0.0 { i += (z.balance.0 * z.ratePct.0) / 100.0 / 12.0; } }
        gp_adj -= gp_tax_share(s, h) * (i + d);
        if credit::fund_purse(s, Some(h)) { continue; }
        int_exp += i;
        let outside = outside_share(s, h);
        jv_int += i * outside;
        // A sold JV stake has already reduced the deed's basis.
        if h.jv.is_none() { jv_int += d * outside; }
        depr += d;
    }
    for (key, taken, annual) in updates {
        let h = s.holdings.get_mut(&key).unwrap();
        h.deprTaken = Some(JsNum(taken));
        h.deprYr = Some(JsNum(annual));
    }
    super::fund::pnl_add(s, "taxAdj", gp_adj);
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


/// rivals.ts recordDryPowder: Σ deployable / Σ (deployable + invested equity) over the living firms that bid, to four places.
pub fn record_dry_powder(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let town = Town::new(s, p);
    let firms: Vec<usize> = s.rivals.iter().enumerate().filter(|(_, r)| r.failedM.is_none() && r.builderProf.is_none()).map(|(i, _)| i).collect();
    let ready = town.read(s, |lp, recs, _| super::room::deployables_of(s, lp, recs, &firms));
    let (mut dry, mut held) = (0.0, 0.0);
    for (&i, d) in firms.iter().zip(ready) {
        dry += d;
        held += max(0.0, s.rivals[i].aum.map_or(0.0, |v| v.0) - s.rivals[i].debt.0);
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
        ("deed1", "First purchase", n_hold + s.exits.len() as f64 >= 1.0),
        ("lease1", "First lease signed", s.holdings.0.iter().any(|(_, h)| h.tenants.iter().any(|t| t.startM.0 > h.boughtM.0))),
        ("tower1", "First development delivered", delivered >= 1.0),
        ("exit1", "First profitable sale", s.exits.iter().any(|e| e.forced != Some(true) && e.gain.0 > 0.0)),
        ("irr20", "Sale at 20% IRR", s.exits.iter().any(|e| e.forced != Some(true) && e.irr.as_ref().and_then(|x| x.val()).map_or(-1.0, |v| v.0) >= 0.2)),
        ("nw25", "Net worth $25M", nw >= 25e6),
        ("nw100", "Net worth $100M", nw >= 100e6),
        ("fund1", "First fund closed out", fund1),
        ("nw500", "Net worth $500M", nw >= 500e6),
        ("street1", "Largest firm", s.yearMarks.as_deref().unwrap_or(&[]).iter().any(|x| x.y.0 >= 0.0 && x.rank.0 == 1.0)),
        ("nw1b", "Net worth $1B", nw >= 1e9),
        ("ten", "10 buildings owned", n_hold >= 10.0),
        ("twentyfive", "25 buildings owned", n_hold >= 25.0),
        ("half", "50 years in business", m >= 600.0),
        ("nw5b", "Net worth $5B", nw >= 5e9),
        ("fifty", "50 buildings owned", n_hold >= 50.0),
        ("hundred", "100 purchases", n_hold + s.exits.len() as f64 >= 100.0),
        ("builder", "25 developments delivered", delivered >= 25.0),
        ("share", "5% of the city's buildings", n_hold >= max(12.0, 0.05 * (s.builtAtStart.0 + s.built.len() as f64))),
        ("diamond", "75 years in business", m >= 900.0),
        ("sesqui", "150 years in business", m >= 1800.0),
        ("bicent", "200 years in business", m >= 2400.0),
    ];
    for (id, label, pass) in tests {
        if s.milestones.get(id).is_none() && pass {
            s.milestones.set(id, s.month);
            s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Event, text: format!("Milestone: {label}."), bbl: None, why: None, lease: None });
        }
    }
}

/// firmCapital.ts firmCapital(...).tier: the firm's maturity, 0 to 5, off its lenders, clean exits, vehicle and book.
pub fn firm_capital_tier(s: &GameState) -> f64 { firm_capital_read(s).tier }

/// firmCapital.ts firmCapital's inputs and scores: the lender standing, clean exits, the vehicle, the book.
pub struct FirmCapitalRead { pub paid_m: f64, pub late_m: f64, pub exits: f64, pub live_fund: bool, pub fund_failed: bool, pub fund_realised: bool, pub nw: f64, pub holdings: f64, pub pillars: [f64; 4], pub score: f64, pub tier: f64 }
pub fn firm_capital_read(s: &GameState) -> FirmCapitalRead {
    // months with every loan paid against those with one late, over the ten years lenders look back; ten years is a full record
    let (paid, late) = super::lenderfile::your_months(s);
    let exits = s.exits.iter().filter(|e| e.forced != Some(true) && e.gain.0 > 0.0).count() as f64;
    let fund = s.fund.as_ref().and_then(|f| f.val());
    let live_fund = fund.is_some_and(|f| f.settled != Some(true));
    let fund_realised = fund.is_some_and(|f| f.settled == Some(true) && f.failed != Some(true) && !f.inKind.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()));
    let fund_failed = s.fundFailedM.is_some();
    let nw = match s.nwHistory.last() { Some(v) => v.0, None => s.cash.0 };
    let holdings = s.holdings.len() as f64;
    let clamp01 = |x: f64| max(0.0, crate::jsnum::min(1.0, x));
    let pillars = [
        if paid + late > 0.0 { paid / (paid + late) * crate::jsnum::min(1.0, (paid + late) / super::tables::SPONSOR_MEMORY_M) } else { 0.0 },
        clamp01(exits / 8.0),
        if live_fund { 1.0 } else if fund_failed { 0.15 } else if fund_realised { 0.75 } else { 0.0 },
        clamp01(0.55 * crate::jsnum::min(1.0, crate::fmath::log10(max(1.0, nw)) / 9.0) + 0.45 * crate::jsnum::min(1.0, holdings / 40.0)),
    ];
    let score = pillars.iter().fold(0.0, |a, p| a + p) / pillars.len() as f64;
    let tier = max(0.0, crate::jsnum::min(5.0, (score * 6.0 - 1e-9).floor()));
    FirmCapitalRead { paid_m: paid, late_m: late, exits, live_fund, fund_failed, fund_realised, nw, holdings, pillars, score, tier }
}

/// standing.ts streetStanding: your place on the street by equity among the living firms — the board sorted, your
/// index on it and the living firms' median equity, the player excluded.
pub(crate) struct Board { pub board: Vec<(String, f64, bool)>, pub i: usize, pub median: f64 }
pub(crate) fn street_board(s: &GameState, town: &Town, nw: f64) -> Board {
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
    Board { board, i, median }
}
/// streetStanding as the year mark keeps it: (rank, of, medianRival, the name above).
fn street_standing(s: &GameState, town: &Town, nw: f64) -> (f64, f64, f64, Option<String>) {
    let b = street_board(s, town, nw);
    ((b.i + 1) as f64, b.board.len() as f64, b.median, if b.i > 0 { Some(b.board[b.i - 1].0.clone()) } else { None })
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
pub(crate) fn capture_balance_snapshot(s: &mut GameState, p: &JsMap<ParcelRecord>) -> BalanceSnapshot {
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
        let v = credit::carried_value(s, &mut dv, p, &mut snap, h).0;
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
            let c = town.read(s, |lp, _, _| super::networth::collateral_as_is_at(lp, &rec, &s.econ, occ));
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
        let text = format!("{}k sf is vacant, and you have {l} between cash and your line of credit. TI and commissions are due at signing.", crate::fmt::to_fixed(empty_sf / 1000.0, 0));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
    }
}

#[cfg(test)]
mod staff_tests {
    /// One manager for three jobs: the first adds one, the second and third none, the fourth another.
    #[test]
    fn a_manager_for_every_three_jobs() {
        assert_eq!([0, 1, 2, 3, 4, 6, 7].map(super::job_managers), [0.0, 1.0, 1.0, 1.0, 2.0, 2.0, 3.0]);
    }
}

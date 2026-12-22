//! What a firm owes a year (rivals.ts billsOf): its debt service by row
//! (rivalDebt.ts monthlyService, rowPrincipal, the line's coupon at its
//! bank), its overhead and planning team, its income tax, the equity it has
//! promised to jobs, and the gap on every loan near maturity between the
//! balance and what the street's desks would lend on the building today
//! (the lender's fresh appraisal: markAsset). With what its cash earns on
//! deposit (lenders.ts cashInterestMonthly).
use crate::fmath::pow;
use crate::jsnum::{max, min, round};
use crate::state::types::{CapitalSource, CityLoan, GameState, Lender, LenderKind, ParcelRecord, Rival};
use super::value::LandPx;
use super::{dealview, mark, mind, pricing, quote};
use super::tables as T;

/// rowsOf: the firm's loans on the city's book, in the record's order.
pub fn rows_of<'a>(s: &'a GameState, id: &str) -> Vec<&'a CityLoan> {
    s.cityLoans.as_ref().map_or(Vec::new(), |l| l.0.iter().filter(|(_, x)| x.obligorId == id).map(|(_, x)| x).collect())
}
/// rowPrincipal: a month's principal on a row, nothing while interest-only.
pub fn row_principal(x: &CityLoan, month: f64, rate_pct: f64) -> f64 {
    if !(x.balance.0 > 0.0) { return 0.0; }
    let p = quote::product_by_id(x.product.as_deref().unwrap_or("harbor")).expect("rowPrincipal: a product the sheet knows");
    if month < x.originM.0 + p.io_m { return 0.0; }
    let years_left = max(1.0, p.amort_years - (month - x.originM.0) / 12.0);
    let i = (x.balance.0 * rate_pct) / 100.0 / 12.0;
    min(x.balance.0, max(0.0, quote::monthly_payment(x.balance.0, rate_pct, years_left) - i))
}
/// lineBankOf: the bank it pinned its line at, else the live bank that holds most of its loans.
pub fn line_bank_of<'a>(s: &'a GameState, r: &Rival) -> Option<&'a Lender> {
    line_bank(s, r, None)
}

pub(super) fn line_bank<'a>(s: &'a GameState, r: &Rival, rows: Option<&[&CityLoan]>) -> Option<&'a Lender> {
    let banks = s.lenders.as_deref().unwrap_or(&[]).iter().filter(|l| l.kind == LenderKind::Bank);
    if let Some(lb) = &r.lineBank {
        if let Some(p) = banks.clone().find(|l| &l.name == lb) {
            if p.failedM.is_none() || r.lineBal.map_or(0.0, |v| v.0) > 0.0 { return Some(p); }
        }
    }
    let mut live: Vec<&Lender> = banks.filter(|l| l.failedM.is_none()).collect();
    if live.is_empty() { return None; }
    let mut by: Vec<(String, f64)> = Vec::new();
    let fallback;
    let rows = match rows {
        Some(rows) => rows,
        None => { fallback = rows_of(s, &r.id); &fallback }
    };
    for x in rows {
        match by.iter_mut().find(|(n, _)| *n == x.lender) { Some(e) => e.1 += x.balance.0, None => by.push((x.lender.clone(), x.balance.0)) }
    }
    let held = |n: &str| by.iter().find(|(m, _)| m == n).map_or(0.0, |e| e.1);
    // V8's order (firmops::js_sort_by), `x || y` as JavaScript reads it: a NaN or zero first key falls to the book
    super::firmops::js_sort_by(&mut live, |a, b| {
        let d = held(&b.name) - held(&a.name);
        if d != 0.0 && !d.is_nan() { d } else { b.book.0 - a.book.0 }
    });
    Some(live[0])
}
/// lineRatePct: the line's coupon, the junior sheet's spread over the short index at its bank.
pub fn line_rate_pct(s: &GameState, r: &Rival) -> f64 {
    line_rate(s, r, None)
}

fn line_rate(s: &GameState, r: &Rival, rows: Option<&[&CityLoan]>) -> f64 {
    let name = line_bank(s, r, rows).map(|l| l.name.as_str()).unwrap_or_else(|| quote::product_by_id("harbor").unwrap().lender);
    pricing::bank_rate_pct(pricing::short_index_of(&s.econ), pricing::live_spread(&pricing::desk_px_of(s, name), "junior", None), 0.0, 0.0, 0.0)
}
/// monthlyService with no repricing: interest and principal by row, the line's interest.
pub fn monthly_service(s: &GameState, r: &Rival) -> (f64, f64, Vec<(String, f64)>) {
    let mut by = Vec::new();
    let (interest, amort) = service(s, r, &rows_of(s, &r.id), Some(&mut by));
    (interest, amort, by)
}

// Bills need totals only. Keep the original addition order even for multiple rows on a deed.
fn service(s: &GameState, r: &Rival, rows: &[&CityLoan], mut breakdown: Option<&mut Vec<(String, f64)>>) -> (f64, f64) {
    let (mut interest, mut amort) = (0.0, 0.0);
    for &x in rows {
        let i = (x.balance.0 * x.ratePct.0) / 100.0 / 12.0;
        let a = row_principal(x, s.month.0, x.ratePct.0);
        interest += i; amort += a;
        let Some(by) = breakdown.as_deref_mut() else { continue };
        // byRow[x.bbl] = i + a: a second row on the same deed takes the key's place
        match by.iter_mut().find(|(b, _)| *b == x.bbl) { Some(e) => e.1 = i + a, None => by.push((x.bbl.clone(), i + a)) }
    }
    let lb = r.lineBal.map_or(0.0, |v| v.0);
    if lb > 0.0 { interest += (lb * line_rate(s, r, Some(rows))) / 100.0 / 12.0; }
    (interest, amort)
}
/// firmOverheadAnnual (types.ts): the office and the asset managers.
pub fn firm_overhead_annual(cost_idx: f64, gav: f64) -> f64 { 60_000.0 * cost_idx + 0.0028 * gav }
/// holderFloor.ts cpiAt: CPI-U at a (fractional) year, log-interpolated.
pub fn cpi_at(y: f64) -> f64 {
    let (ys, cs) = (T::CPI_U_YEAR, T::CPI_U_VAL);
    if y <= ys[0] { return cs[0]; }
    for i in 1..ys.len() {
        if y <= ys[i] { return cs[i - 1] * pow(cs[i] / cs[i - 1], (y - ys[i - 1]) / (ys[i] - ys[i - 1])); }
    }
    cs[cs.len() - 1]
}
/// holderFloor.ts statutoryDollars: a figure of `law_year`'s dollars in the game's.
pub fn statutory_dollars(amount: f64, law_year: f64, s: &GameState) -> f64 {
    amount * cpi_at(T::START_YEAR) / cpi_at(law_year) * (s.econ.priceLevel.map_or(1.0, |v| v.0) * s.econ.cpi.map_or(1.0, |v| v.0))
}
/// devTeam.ts devTeamCostMonthly
pub fn dev_team_cost_monthly(s: &GameState, p: f64) -> f64 {
    if !(p > 0.0) { return 0.0; }
    round(p * statutory_dollars(T::PM_WAGE_2023, T::PM_WAGE_YEAR, s) / T::WAGE_SHARE_OF_COMP / 12.0)
}
fn policy(s: &GameState) -> Option<f64> { s.econ.nat.as_ref().map(|n| n.policy.0).filter(|p| p.is_finite()) }
/// bankOf: the player's bank (any live desk that takes deposits).
fn bank_of(s: &GameState) -> Option<&Lender> {
    let live: Vec<&Lender> = s.lenders.as_deref().unwrap_or(&[]).iter().filter(|l| l.failedM.is_none() && l.kind != LenderKind::Conduit).collect();
    if live.is_empty() { return None; }
    let id = s.bankId.as_deref();
    live.iter().find(|l| Some(l.id.as_str()) == id).copied().or(Some(live[0]))
}
/// cashInterestMonthly: the insured part at the bank's posted rate, the rest swept to bills.
pub fn cash_interest_monthly(s: &GameState, cash: f64) -> f64 {
    let bank = bank_of(s);
    let c = max(0.0, cash);
    let at_bank = min(c, 100_000.0 * s.depositCover.map_or(1.0, |v| v.0) * s.econ.costIdx.0);
    let dep = match bank.and_then(|b| b.dep.as_ref()).and_then(|d| d.rate) {
        Some(r) => max(0.0, (r.0 - T::OPERATING_DISCOUNT_PCT) / 100.0),
        None => match policy(s) { Some(p) => max(0.0, (p - T::DEPOSIT_SPREAD_PCT) / 100.0), None => 0.005 },
    };
    let sweep = match policy(s) { Some(p) => max(0.0, (max(0.0, p - T::BILL_FUNDS_GAP_PCT) - T::MMF_EXPENSE_PCT) / 100.0), None => 0.01 };
    (at_bank * dep + (c - at_bank) * sweep) / 12.0
}
/// rivalTaxable: the year's income less interest, straight-line depreciation and overhead.
pub fn rival_taxable(r: &Rival, aum: f64, noi_yr: f64, interest: f64, on_deposit: f64, ga_mo: f64) -> f64 {
    let depr = r.basis.map_or(aum, |v| v.0) * 0.7 / 33.0;
    noi_yr - interest * 12.0 - depr + on_deposit * 12.0 - ga_mo * 12.0
}
/// The part of a year's taxable income a REIT must pay out to stay one (source: IRC 857(a)(1)).
pub const REIT_PAYOUT: f64 = 0.90;
/// What a firm has paid out to its investors since month `from`, off its record's dated flows.
pub fn paid_out_since(r: &Rival, from: f64) -> f64 {
    r.record.as_ref().map_or(0.0, |rec| rec.cf.chunks(2).filter(|x| x[0].0 >= from).fold(0.0, |a, x| a + max(0.0, x[1].0)))
}
/// The income tax on a year's `taxable` income, by whose money the firm is. A pension account is exempt (IRC 501(a)) and
/// an open-end core fund passes its income through to its partners (IRC 701), so neither pays. A REIT deducts the
/// `dividends` it paid for the year (IRC 857(b)(2)(B)). Every other firm's tax stands for what its owners owe.
pub fn income_tax(s: &GameState, r: &Rival, taxable: f64, dividends: f64) -> f64 {
    let taxed = match mind::mind_of(s, r).capital {
        CapitalSource::PensionSma | CapitalSource::CoreOpenEnd => 0.0,
        CapitalSource::ReitListed | CapitalSource::ReitNontraded => taxable - dividends,
        _ => taxable,
    };
    round(max(0.0, taxed) * T::INCOME_TAX_RATE)
}
/// committedEquity: what it has promised its live jobs.
pub fn committed_equity(s: &GameState, r: &Rival) -> f64 {
    let mut owed = 0.0;
    for j in s.cityJobs.as_deref().unwrap_or(&[]) {
        if j.firmId.as_deref() == Some(r.id.as_str()) && j.orphaned != Some(true) { owed += max(0.0, j.equityLeft.map_or(0.0, |v| v.0)); }
    }
    owed
}
/// billsOf
pub struct Bills { pub noi12: f64, pub uses12: f64, pub reserve: f64, pub taxable: f64, pub income_mo: f64, pub gaps: Vec<f64> }
pub fn bills_of(s: &GameState, lp: &LandPx, recs: &dyn Fn(&str) -> Option<ParcelRecord>, r: &Rival) -> Bills {
    bills_for_rows(s, lp, recs, r, &rows_of(s, &r.id))
}

// The caller can reuse this immutable selection for deadlines and borrowing capacity.
pub(super) fn bills_for_rows(s: &GameState, lp: &LandPx, recs: &dyn Fn(&str) -> Option<ParcelRecord>, r: &Rival, rows: &[&CityLoan]) -> Bills {
    let limit = mind::mind_of(s, r).ltvMax.0;
    let gap_rows = rows.iter().filter(|x| falls_due(s, r, x)).filter_map(|x| gap_of(s, lp, recs, r, x, limit)).collect();
    finish_bills(s, r, rows, gap_rows)
}
/// bills_of with the balloons' gaps shared out over the cores, for a caller whose `recs` is the town's own (a lane reads
/// the lots for itself).
pub(super) fn bills_shared(s: &GameState, lp: &LandPx, recs: &dyn Fn(&str) -> Option<ParcelRecord>, r: &Rival) -> Bills {
    let (rows, limit) = (rows_of(s, &r.id), mind::mind_of(s, r).ltvMax.0);
    let due: Vec<&CityLoan> = rows.iter().copied().filter(|x| falls_due(s, r, x)).collect();
    let gaps = super::lanes::read(s, lp, recs, due.len(), 1, |lp, recs, k| gap_of(s, lp, recs, r, due[k], limit));
    finish_bills(s, r, &rows, gaps.into_iter().flatten().collect())
}

// Opening reserves all read the same book. Each row's appraisal is its own read of
// it (shared out); the rows go to the desks in firm and ledger order.
pub fn opening_reserves(s: &GameState, lp: &LandPx, recs: &dyn Fn(&str) -> Option<ParcelRecord>) -> Vec<(usize, f64)> {
    let mut loans: crate::fxhash::FxMap<&str, Vec<&CityLoan>> = Default::default();
    for (_, row) in s.cityLoans.iter().flat_map(|book| &book.0) {
        loans.entry(&row.obligorId).or_default().push(row);
    }
    let living: Vec<(&Rival, usize, &[&CityLoan])> = s.rivals.iter().enumerate().filter(|(_, r)| r.failedM.is_none())
        .map(|(i, r)| (r, i, loans.get(r.id.as_str()).map_or(&[][..], Vec::as_slice))).collect();
    let due: Vec<(&Rival, &CityLoan)> = living.iter().flat_map(|&(r, _, rows)| rows.iter().filter(move |x| falls_due(s, r, x)).map(move |&x| (r, x))).collect();
    let mut marks = super::lanes::read(s, lp, recs, due.len(), 1, |lp, recs, k| {
        let (r, x) = due[k];
        recs(&x.bbl).map(|rec| { let a = mark::mark_asset(s, lp, r, &rec, true); (a.v, a.noi) })
    }).into_iter();
    let mut requests = Vec::new();
    let mut balances = Vec::new();
    let mut firms = Vec::new();
    for (r, i, rows) in living {
        let start = requests.len();
        let limit = mind::mind_of(s, r).ltvMax.0;
        for x in rows.iter().filter(|x| falls_due(s, r, x)) {
            let Some((value, noi)) = marks.next().flatten() else { continue };
            requests.push((value, noi, limit));
            balances.push(x.balance.0);
        }
        firms.push((i, rows, start..requests.len()));
    }
    let proceeds = dealview::refi_batch(s, &requests);
    firms.into_iter().map(|(i, rows, range)| {
        let gaps = range.map(|k| max(0.0, balances[k] - proceeds[k])).collect();
        (i, finish_bills(s, &s.rivals[i], rows, gaps).reserve)
    }).collect()
}

/// Whether a row's gap is on the firm's bills: money owed on a deed it holds, inside the refinancing lead.
fn falls_due(s: &GameState, r: &Rival, x: &CityLoan) -> bool {
    x.balance.0 > 0.0 && r.bbls.contains(&x.bbl)
        && r.extendedTo.as_ref().and_then(|e| e.get(&x.bbl)).map_or(x.maturityM.0, |v| v.0) - s.month.0 <= T::REFI_LEAD_M
}
/// The balance on a row over what the street's desks would lend on the building today (None: no such lot).
fn gap_of(s: &GameState, lp: &LandPx, recs: &dyn Fn(&str) -> Option<ParcelRecord>, r: &Rival, x: &CityLoan, limit: f64) -> Option<f64> {
    let a = mark::mark_asset(s, lp, r, &recs(&x.bbl)?, true);
    Some(max(0.0, x.balance.0 - dealview::street_refi_proceeds(s, a.v, a.noi, limit, None, None).principal))
}

fn finish_bills(s: &GameState, r: &Rival, rows: &[&CityLoan], gap_rows: Vec<f64>) -> Bills {
    let aum = r.aum.map_or(0.0, |v| v.0);
    let noi12 = r.markNoi.map_or(0.0, |v| v.0);
    let gaps = gap_rows.iter().fold(0.0, |sum, gap| sum + gap);
    let (interest, amort) = service(s, r, rows, None);
    let ga_mo = round(firm_overhead_annual(s.econ.costIdx.0, aum) / 12.0) + dev_team_cost_monthly(s, r.devTeam.as_ref().map_or(0.0, |d| d.P.0));
    let taxable = rival_taxable(r, aum, noi12, interest, if r.cash.0 > 0.0 { cash_interest_monthly(s, r.cash.0) } else { 0.0 }, ga_mo);
    let tax = income_tax(s, r, taxable, REIT_PAYOUT * max(0.0, taxable));
    let uses12 = 12.0 * (interest + amort + ga_mo) + tax + committed_equity(s, r) + gaps;
    Bills { noi12, uses12, reserve: max(0.0, uses12 - noi12), taxable, income_mo: noi12 / 12.0 - interest - ga_mo, gaps: gap_rows }
}

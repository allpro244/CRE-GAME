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
use super::{mark, mind, pricing, quote, rivaldebt};
use super::tables as T;

/// The entry of this name in a list, looked for from where the last was found on: at once where the same one is asked for
/// again, a step where the list is asked in its own order, and else about the walk from the start. A name is there once.
#[derive(Default)]
pub(super) struct Along(std::cell::Cell<usize>);
impl Along {
    pub(super) fn find<'a, T>(&self, list: &'a [T], name: impl Fn(&T) -> &str, want: &str) -> Option<&'a T> {
        let from = self.0.get().min(list.len());
        let at = (from..list.len()).chain(0..from).find(|&k| crate::state::same(name(&list[k]), want));
        debug_assert_eq!(at, list.iter().position(|x| name(x) == want));
        if let Some(k) = at { self.0.set(k); }
        at.map(|k| &list[k])
    }
}

/// rowsOf: the firm's loans on the city's book, in the record's order.
pub fn rows_of<'a>(s: &'a GameState, id: &str) -> Vec<&'a CityLoan> {
    super::room::loans_of(s, id).into_iter().map(|(_, x)| x).collect()
}
/// rows_of on the deeds the firm holds, found by the deeds: the book keeps a loan under its deed.
pub(super) fn held_rows<'a>(s: &'a GameState, r: &Rival) -> Vec<&'a CityLoan> {
    let Some(l) = s.cityLoans.as_ref() else { return Vec::new() };
    let mut at: Vec<usize> = r.bbls.iter().filter_map(|b| l.position(b)).filter(|&k| l.0[k].1.obligorId == r.id).collect();
    at.sort_unstable();
    at.dedup();
    let rows: Vec<&CityLoan> = at.into_iter().map(|k| &l.0[k].1).collect();
    debug_assert!({ let w: Vec<&CityLoan> = rows_of(s, &r.id).into_iter().filter(|x| r.bbls.contains(&x.bbl)).collect(); w.len() == rows.len() && w.iter().zip(&rows).all(|(a, b)| std::ptr::eq(*a, *b)) });
    rows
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
/// lineBankOf: the bank its line is at. It stays there while anything is drawn; with nothing drawn it is at the bank with the
/// most room for the firm, as yours is (rivaldebt.rs `line_moves`), its own being the last it drew at, else the live bank
/// that holds most of its loans.
pub fn line_bank_of<'a>(s: &'a GameState, r: &Rival) -> Option<&'a Lender> {
    line_bank(s, r, None)
}

pub(super) fn line_bank<'a>(s: &'a GameState, r: &Rival, rows: Option<&[&CityLoan]>) -> Option<&'a Lender> {
    let banks = s.lenders.as_deref().unwrap_or(&[]).iter().filter(|l| l.kind == LenderKind::Bank);
    let last = r.lineBank.as_ref().and_then(|lb| banks.clone().find(|l| &l.name == lb));
    if last.is_some() && r.lineBal.map_or(0.0, |v| v.0) > 0.0 { return last; }
    let mut live: Vec<&Lender> = banks.filter(|l| l.failedM.is_none()).collect();
    if live.is_empty() { return None; }
    let mut by: Vec<(&str, f64)> = Vec::new();
    let fallback;
    let rows = match rows {
        Some(rows) => rows,
        None => { fallback = rows_of(s, &r.id); &fallback }
    };
    for x in rows {
        match by.iter_mut().find(|(n, _)| *n == x.lender) { Some(e) => e.1 += x.balance.0, None => by.push((&x.lender, x.balance.0)) }
    }
    let held = |n: &str| by.iter().find(|(m, _)| *m == n).map_or(0.0, |e| e.1);
    // V8's order (firmops::js_sort_by), `x || y` as JavaScript reads it: a NaN or zero first key falls to the book
    super::firmops::js_sort_by(&mut live, |a, b| {
        let d = held(&b.name) - held(&a.name);
        if d != 0.0 && !d.is_nan() { d } else { b.book.0 - a.book.0 }
    });
    let own = last.filter(|l| l.failedM.is_none()).unwrap_or(live[0]);
    // (the opening town is laid out on its own books, before any bank's are struck)
    if s.month.0 == 0.0 { return Some(own); }
    Some(rivaldebt::line_moves(own, &live, |l| rivaldebt::desk_room_with_rows(s, l, &r.id, false, Some(rows))))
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
pub fn monthly_service(s: &GameState, r: &Rival) -> (f64, f64, Vec<(String, f64)>) { monthly_service_on(s, r, &rows_of(s, &r.id)) }
/// monthly_service of a firm whose rows are found already (`rows_of`).
pub(super) fn monthly_service_on(s: &GameState, r: &Rival, rows: &[&CityLoan]) -> (f64, f64, Vec<(String, f64)>) {
    let mut by = Vec::new();
    let (interest, amort) = service(s, r, rows, Some(&mut by));
    (interest, amort, by)
}

// Bills need totals only. Keep the original addition order even for multiple rows on a deed.
fn service(s: &GameState, r: &Rival, rows: &[&CityLoan], mut breakdown: Option<&mut Vec<(String, f64)>>) -> (f64, f64) {
    let (mut interest, mut amort) = (0.0, 0.0);
    let mut place: crate::fxhash::FxMap<&str, usize> = Default::default();
    for &x in rows {
        // (it pays nothing on a loan whose buyer has it in default: that note counts what is missed, playernotes.rs)
        let (i, a) = if super::paper::unpaid_note(s, x) { (0.0, 0.0) } else { ((x.balance.0 * x.ratePct.0) / 100.0 / 12.0, row_principal(x, s.month.0, x.ratePct.0)) };
        interest += i; amort += a;
        let Some(by) = breakdown.as_deref_mut() else { continue };
        // byRow[x.bbl] = i + a: a second row on the same deed takes the key's place
        match place.entry(&x.bbl) { std::collections::hash_map::Entry::Occupied(e) => by[*e.get()].1 = i + a, std::collections::hash_map::Entry::Vacant(e) => { e.insert(by.len()); by.push((x.bbl.clone(), i + a)); } }
    }
    let lb = r.lineBal.map_or(0.0, |v| v.0);
    if lb > 0.0 { interest += (lb * line_rate(s, r, Some(rows))) / 100.0 / 12.0; }
    (interest, amort)
}
/// What the office takes a year past its fixed base, for property worth this much: the people who run the firm, its books, its
/// audit and the reports its investors get. What a purchase adds to the firm's own G&A (the buying page says it before the
/// offer), beside the asset managers and the buyers, who are paid by the building and by the deal (staff.rs). It stood for
/// them too until they were on the payroll. All of it together is still less than real firms pay: the median listed property
/// company's G&A was 0.89% of its assets in 2017, nearly 1.20% of those with under $1 billion and 0.72% over $5 billion
/// (Nareit, https://www.reit.com/news/blog/market-commentary/what-are-the-structural-factors-that-boost-long-term-reit-performance).
pub fn ga_added_yr(price: f64) -> f64 { 0.0028 * price }
/// firmOverheadAnnual (types.ts): the office.
pub fn firm_overhead_annual(cost_idx: f64, gav: f64) -> f64 { 60_000.0 * cost_idx + ga_added_yr(gav) }
/// A competitor's office a month: the overhead on `aum`, less what running many feet in one district saves it (manage.rs), and
/// its development managers.
pub fn office_cost_monthly(s: &GameState, r: &Rival, aum: f64) -> f64 {
    round((firm_overhead_annual(s.econ.costIdx.0, aum) - super::manage::firm_kept_yr(r) + super::staff::firm_payroll_yr(s, r)) / 12.0) + dev_team_cost_monthly(s, managers(s, r))
}
/// A firm's jobs under way.
fn jobs_under_way(s: &GameState, r: &Rival) -> usize { super::room::jobs_of(s, &r.id).iter().filter(|j| j.orphaned != Some(true)).count() }
/// The development managers on a firm's payroll. A FIRM HIRES FOR THE JOBS IT HAS, as yours does (monthclose.rs). It paid for
/// the team its money and its sites could keep busy, and never less than one manager, with nothing under way: a new builder
/// spent a tenth of its opening money a year on somebody with nothing to run. Nearly 80% of US home builders and trade
/// contractors are self-employed [S: NAHB, "Most Home Builders are Small Businesses", August 2025, on 2022 data]; NAHB's own
/// members are larger, 3% with no payroll. Until ground breaks the owner does the work, and is paid in the office
/// (firm_overhead_annual). How many jobs it can take on is still room.rs dev_team_of's.
/// https://eyeonhousing.org/2025/08/most-home-builders-are-small-businesses/
/// (Until the game opens they are paid the old way: what a town opens at is on hold.)
pub fn managers(s: &GameState, r: &Rival) -> f64 { if !super::room::played(s) { r.devTeam.as_ref().map_or(0.0, |d| d.P.0) } else if r.devTeam.is_none() { 0.0 } else { super::monthclose::job_managers(jobs_under_way(s, r)) } }
/// What the managers one more job takes on cost its firm a year (yours: monthclose.rs job_staff_yr). A firm holds a year of its
/// bills back before it starts or signs for anything (`Owing::reserve`), and these are bills only once the ground is broken: a
/// builder that left them out started jobs it could staff only with the money for its other buildings' loans.
pub fn hire_yr(s: &GameState, r: &Rival) -> f64 {
    if !super::room::played(s) || r.devTeam.is_none() { return 0.0; }
    let n = jobs_under_way(s, r);
    let cost = |n: usize| dev_team_cost_monthly(s, super::monthclose::job_managers(n));
    12.0 * (cost(n + 1) - cost(n))
}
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
/// committedEquity: what it has promised its live jobs.
pub fn committed_equity(s: &GameState, r: &Rival) -> f64 {
    let mut owed = 0.0;
    for j in super::room::jobs_of(s, &r.id) {
        if j.orphaned != Some(true) { owed += max(0.0, j.equityLeft.map_or(0.0, |v| v.0)); }
    }
    owed
}
/// billsOf
pub struct Bills { pub noi12: f64, pub uses12: f64, pub reserve: f64, pub taxable: f64, pub income_mo: f64, pub home: f64, pub gaps: Vec<f64> }
pub fn bills_of(s: &GameState, lp: &LandPx, recs: &dyn Fn(&str) -> Option<ParcelRecord>, r: &Rival) -> Bills {
    bills_for_rows(s, lp, recs, r, &rows_of(s, &r.id))
}

// The caller can reuse this immutable selection for deadlines and borrowing capacity.
pub(super) fn bills_for_rows(s: &GameState, lp: &LandPx, recs: &dyn Fn(&str) -> Option<ParcelRecord>, r: &Rival, rows: &[&CityLoan]) -> Bills {
    Owing::of(s, r, rows).with(gaps_of(s, lp, recs, r, rows))
}
/// The gap on each of the rows that falls due (none where the deed is no lot of the table), in their order.
pub(super) fn gaps_of(s: &GameState, lp: &LandPx, recs: &dyn Fn(&str) -> Option<ParcelRecord>, r: &Rival, rows: &[&CityLoan]) -> Vec<f64> {
    let due: Vec<&CityLoan> = rows.iter().copied().filter(|x| falls_due(s, r, x)).collect();
    if due.is_empty() { return Vec::new(); }
    let (limit, rooms) = (mind::mind_of(s, r).ltvMax.0, super::rivaldebt::desk_rooms(s, &r.id, false));
    due.into_iter().filter_map(|x| gap_of(s, lp, recs, r, &rooms, x, limit)).collect()
}
/// gaps_of shared out over the cores, for a caller whose `recs` is the town's own (a lane reads the lots for itself).
pub(super) fn gaps_shared(s: &GameState, lp: &LandPx, recs: &dyn Fn(&str) -> Option<ParcelRecord>, r: &Rival, rows: &[&CityLoan]) -> Vec<f64> {
    let due: Vec<&CityLoan> = rows.iter().copied().filter(|x| falls_due(s, r, x)).collect();
    if due.is_empty() { return Vec::new(); }
    let (limit, rooms) = (mind::mind_of(s, r).ltvMax.0, super::rivaldebt::desk_rooms(s, &r.id, false));
    super::lanes::read(s, lp, recs, due.len(), GAPS_A_LANE, |lp, recs, k| gap_of(s, lp, recs, r, &rooms, due[k], limit)).into_iter().flatten().collect()
}
/// Appraisals of a firm's buildings by deed: the grade and condition each was struck at, its value and its income.
pub(super) type Struck = crate::fxhash::FxMap<String, (&'static str, u64, f64, f64)>;
/// gaps_shared on the appraisals in `struck`, which keeps those it strikes: for a caller that asks again while only the
/// firm's money has moved. A building of another grade or condition since is appraised again.
pub(super) fn gaps_struck(s: &GameState, lp: &LandPx, recs: &dyn Fn(&str) -> Option<ParcelRecord>, r: &Rival, rows: &[&CityLoan], struck: &mut Struck) -> Vec<f64> {
    let due: Vec<&CityLoan> = rows.iter().copied().filter(|x| falls_due(s, r, x)).collect();
    if due.is_empty() { return Vec::new(); }
    let (limit, rooms) = (mind::mind_of(s, r).ltvMax.0, super::rivaldebt::desk_rooms(s, &r.id, false));
    let kept = &*struck;
    let found = super::lanes::read(s, lp, recs, due.len(), GAPS_A_LANE, |lp, recs, k| {
        let x = due[k];
        let rec = recs(&x.bbl)?;
        let (grade, q) = (mark::asset_grade(s, r, &rec), mark::deed_cond_idx(s, r, &rec).to_bits());
        let strike = || { let a = mark::mark_asset(s, lp, r, &rec, true); (grade, q, a.v, a.noi) };
        let a = kept.get(&x.bbl).copied().filter(|a| a.0 == grade && a.1 == q).unwrap_or_else(strike);
        debug_assert_eq!((a.2.to_bits(), a.3.to_bits()), { let b = strike(); (b.2.to_bits(), b.3.to_bits()) });
        let gap = max(0.0, x.balance.0 - super::rivaldebt::most_rolled(s, &rooms, x, super::balloon::read_of(s, &rec, Some(grade)), a.2, a.3, limit));
        debug_assert_eq!(Some(gap.to_bits()), gap_of(s, lp, recs, r, &rooms, x, limit).map(f64::to_bits));
        Some((gap, a))
    });
    for (x, a) in due.iter().zip(&found) { if let Some((_, a)) = a { struck.insert(x.bbl.clone(), *a); } }
    found.into_iter().flatten().map(|x| x.0).collect()
}
/// bills_of with the balloons' gaps shared out over the cores, for a caller whose `recs` is the town's own.
pub(super) fn bills_shared(s: &GameState, lp: &LandPx, recs: &dyn Fn(&str) -> Option<ParcelRecord>, r: &Rival) -> Bills {
    let rows = rows_of(s, &r.id);
    Owing::of(s, r, &rows).with(gaps_shared(s, lp, recs, r, &rows))
}
/// The fewest balloons whose gaps are worth a lane.
pub(super) const GAPS_A_LANE: usize = 3;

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
    // each firm's own ceiling, and what each lender has left to lend it
    let terms: Vec<Option<(f64, Vec<f64>)>> = super::lanes::each(living.len(), 8, |k| {
        let (r, _, rows) = living[k];
        rows.iter().any(|x| falls_due(s, r, x)).then(|| (mind::mind_of(s, r).ltvMax.0, super::rivaldebt::desk_rooms(s, &r.id, false)))
    });
    let mut at = 0;
    let of: Vec<usize> = living.iter().enumerate().flat_map(|(k, &(r, _, rows))| rows.iter().filter(move |x| falls_due(s, r, x)).map(move |_| k)).collect();
    let gaps = super::lanes::read(s, lp, recs, due.len(), 1, |lp, recs, k| {
        let ((r, x), (limit, rooms)) = (due[k], terms[of[k]].as_ref()?);
        gap_of(s, lp, recs, r, rooms, x, *limit)
    });
    living.iter().enumerate().map(|(k, &(r, i, rows))| {
        let n = of[at..].iter().take_while(|&&f| f == k).count();
        let mine = gaps[at..at + n].iter().copied().flatten().collect();
        at += n;
        (i, Owing::of(s, r, rows).with(mine).kept())
    }).collect()
}

/// What of a firm's income a month goes home to its investors: a trust's nine tenths of what it is taxed on (26 USC
/// 857(a)(1)), all of a client's, a core fund's or a syndicate's, and none where the firm's owners run it.
pub(super) fn home_a_month(c: CapitalSource, taxable: f64, income_mo: f64) -> f64 {
    match c {
        CapitalSource::ReitListed | CapitalSource::ReitNontraded => 0.90 * max(0.0, taxable) / 12.0,
        CapitalSource::CoreOpenEnd | CapitalSource::PensionSma | CapitalSource::CrossBorder | CapitalSource::Syndicator => max(0.0, income_mo),
        _ => 0.0,
    }
}

/// THE QUARTER'S INCOME IS ITS INVESTORS', and goes home at the quarter's end (payout.rs): what has come in of it since the
/// last is not the firm's to buy with. It was: a pension's account and an investor's from abroad spent each month's rents on
/// one more small building before the quarter was out, sent home nothing, and grew past every firm in town.
fn home_by_now(s: &GameState, r: &Rival, taxable: f64, income_mo: f64) -> f64 {
    let months = (s.month.0 + 1.0) % 3.0;
    if months == 0.0 || !super::room::played(s) || r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) || super::payout::swept_now(r) { return 0.0; }
    months * home_a_month(super::mind::mind_of(s, r).capital, taxable, income_mo)
}

/// Whether a row's gap is on the firm's bills: money owed on a deed it holds, inside the refinancing lead.
pub(super) fn falls_due(s: &GameState, r: &Rival, x: &CityLoan) -> bool {
    // (the dates first: they turn most rows away, and the deeds are a list to walk)
    x.balance.0 > 0.0 && r.extendedTo.as_ref().and_then(|e| e.get(&x.bbl)).map_or(x.maturityM.0, |v| v.0) - s.month.0 <= T::REFI_LEAD_M
        && r.bbls.contains(&x.bbl)
}
/// The balance on a row over the most any lender would lend the firm on the building today (None: no such lot).
pub(super) fn gap_of(s: &GameState, lp: &LandPx, recs: &dyn Fn(&str) -> Option<ParcelRecord>, r: &Rival, rooms: &[f64], x: &CityLoan, limit: f64) -> Option<f64> {
    let rec = recs(&x.bbl)?;
    let a = mark::mark_asset(s, lp, r, &rec, true);
    Some(max(0.0, x.balance.0 - super::rivaldebt::most_rolled(s, rooms, x, super::balloon::read_of(s, &rec, Some(mark::asset_grade(s, r, &rec))), a.v, a.noi, limit)))
}

/// A firm's bills with its balloons' gaps still to add: they come last in the year's uses. `home`: what of the quarter's income
/// so far is its investors' (home_by_now).
pub(super) struct Owing { pub noi12: f64, pub taxable: f64, pub income_mo: f64, pub uses: f64, pub home: f64 }
impl Bills {
    /// What a firm does not buy with: the money it keeps for its bills, and the income so far that is its investors'.
    pub fn kept(&self) -> f64 { self.reserve + self.home }
}
impl Owing {
    pub fn of(s: &GameState, r: &Rival, rows: &[&CityLoan]) -> Owing {
        let aum = r.aum.map_or(0.0, |v| v.0);
        let noi12 = r.markNoi.map_or(0.0, |v| v.0);
        let (interest, amort) = service(s, r, rows, None);
        let ga_mo = office_cost_monthly(s, r, aum);
        let taxable = rival_taxable(r, aum, noi12, interest, if r.cash.0 > 0.0 { cash_interest_monthly(s, r.cash.0) } else { 0.0 }, ga_mo);
        let uses = 12.0 * (interest + amort + ga_mo) + (if taxable > 0.0 { round(taxable * T::INCOME_TAX_RATE) } else { 0.0 }) + committed_equity(s, r)
            // rent its lenders are sweeping is no money of the firm's
            + 12.0 * rows.iter().filter_map(|x| x.test.as_ref()?.swept).fold(0.0, |a, v| a + v.0);
        let income_mo = noi12 / 12.0 - interest - ga_mo;
        Owing { noi12, taxable, income_mo, uses, home: home_by_now(s, r, taxable, income_mo) }
    }
    /// What the firm keeps back with its balloons' gaps coming to `gaps`.
    pub fn reserve(&self, gaps: f64) -> f64 { max(0.0, self.uses + gaps - self.noi12) }
    pub fn with(self, gap_rows: Vec<f64>) -> Bills {
        let gaps = total(&gap_rows);
        Bills { noi12: self.noi12, uses12: self.uses + gaps, reserve: self.reserve(gaps), taxable: self.taxable, income_mo: self.income_mo, home: self.home, gaps: gap_rows }
    }
}
pub(super) fn total(gaps: &[f64]) -> f64 { gaps.iter().fold(0.0, |sum, gap| sum + gap) }

//! The player's portfolio loan, a month of it: one loan on several buildings, each of which secures all of it. It is a
//! mortgage like any other, so its rules are a mortgage's, read on it through the functions a building's loan is read
//! through (playerloans.rs, signing.rs): the payment and what a missed one leaves owed, the coverage and loan to value
//! tests of its lender, the cure, the cash sweep, the default file, the renewal. What is its own is that the buildings are
//! read together, that one can be released, and that a default takes them all (`accelerate`). What each lender offers is in
//! poolquote.rs.
use crate::fmath::pow;
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::credit as cr;
use super::demand::money;
use super::econ::month_label;
use super::lots::{self, TownSnap};
use super::playerloans as pl;
use super::poolquote::{facility_quotes, FQuote};
use super::pricing::short_index_of;
use super::quote as qt;
use super::streetmonth::DeskViews;
use super::tables as T;
use super::rivaldebt;

/// A loan past its date is left standing a year while its interest is paid, as a building's is (playerworkout.rs), and one
/// that is behind has six months from its lender's notice before it files.
pub const HOLDOVER_M: f64 = 12.0;
pub const NOTICE_M: f64 = 6.0;
/// From the filing to the sale: the first July after this many months, as on a building's loan (playerworkout.rs).
const FORECLOSE_M: f64 = 14.0;
pub(crate) const FACILITY_MIN_ASSETS: usize = 2;
/// debt.ts YM_FLOOR
const YM_FLOOR: f64 = 0.01;

fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
fn or(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }
fn fx(x: f64, d: u32) -> String { crate::fmt::to_fixed(x, d) }
/// facility.ts dollars
fn dollars(n: f64) -> String {
    let a = n.abs();
    if a >= 1e6 { return money(n); }
    if a >= 1_000.0 { return format!("${}K", crate::fmt::number_to_string(round(n / 1e3))); }
    format!("${}", crate::fmt::to_locale_string(round(n)))
}
fn fac(s: &mut GameState) -> &mut Facility { s.facility.as_mut().unwrap() }

/// amortize.ts scheduledPayment (facility.ts facilityPmt)
pub fn facility_pmt(principal: f64, rate_pct: f64, io_m_left: f64, amort_years: f64) -> f64 {
    if io_m_left > 0.0 { (principal * rate_pct / 100.0 / 12.0).ceil() } else { round(qt::monthly_payment(principal, rate_pct, amort_years)) }
}
/// debt.ts prepayPenalty, of `paid` paid on the loan. Missed payments are what is paid first, and paying them is not early.
pub fn prepay_penalty(loan: &Loan, paid: f64, month: f64, e: &Econ) -> f64 {
    let balance = max(0.0, paid - or(loan.pastDue, 0.0));
    let p = loan.prepay.map_or("open", |p| p.as_str());
    let left = max(0.0, or(loan.prepayUntilM, 0.0) - month);
    if p == "open" || left <= 0.0 { return 0.0; }
    if p == "stepdown" { return round(balance * min(0.05, 0.01 * (left / 12.0).ceil())); }
    let reinvest = max(0.0, (if loan.floating == Some(true) { e.shortIndex.unwrap_or(e.indexRate).0 } else { e.indexRate.0 }) / 100.0);
    let lost_mo = (balance * max(0.0, loan.ratePct.0 / 100.0 - reinvest)) / 12.0;
    let r = reinvest / 12.0;
    let annuity = if r > 0.0 { (1.0 - pow(1.0 + r, -left)) / r } else { left };
    round(max(balance * YM_FLOOR, lost_mo * annuity))
}
/// What an open default file asks on top of the loan's balance (playerloans.rs sync_file_due): interest at the default
/// rate, and on a loan past its date the point its lender takes to close the file.
pub fn file_due(l: &Loan) -> f64 { l.fileDue.map_or(0.0, |v| v.0) }
/// The same on both of a deed's loans.
pub fn file_due_on(h: &Holding) -> f64 { h.loan.val().map_or(0.0, file_due) + h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, file_due) }
/// What is charged on top of a payoff, in words: `file` of `charged` is the default file's.
pub fn charge_words(charged: f64, file: f64) -> &'static str {
    if !(file > 0.0) { "prepayment penalty" } else if charged > file { "prepayment penalty and default charges" } else { "default charges" }
}
/// debt.ts payOffDue: (balance, what is charged on top: the prepayment penalty and an open default file's own)
pub(crate) fn pay_off_due(loan: &Loan, month: f64, e: &Econ) -> (f64, f64) {
    let balance = max(0.0, round(loan.balance.0));
    if balance <= 0.0 { return (0.0, 0.0); }
    (balance, prepay_penalty(loan, balance, month, e) + file_due(loan))
}
/// debt.ts stackPayoff: (balance, penalty)
pub fn stack_payoff(h: &Holding, month: f64, e: &Econ) -> (f64, f64) {
    let a = h.loan.val().map_or((0.0, 0.0), |l| pay_off_due(l, month, e));
    let b = h.mezz.as_ref().and_then(|m| m.val()).filter(|m| m.balance.0 > 0.0).map_or((0.0, 0.0), |m| pay_off_due(m, month, e));
    (a.0 + b.0, a.1 + b.1)
}

/// The pool's loan as a building's: every rule of a mortgage is read on it by the one function that rule has.
pub(crate) fn note_of(f: &Facility) -> Loan {
    Loan {
        dflt: f.dflt, renewedM: f.renewedM, origValue: None, product: f.productId.clone(), floating: f.floating, bench: f.bench, points: None, recourse: Some(f.recourse),
        prepay: f.prepay, prepayUntilM: f.prepayUntilM, kicker: None, extensions: None, principal: f.drawn, balance: f.balance, ratePct: f.ratePct, spread: f.spread.unwrap_or(JsNum(0.0)),
        ioUntilM: f.ioUntilM, amortYears: f.amortYears, maturityM: f.maturityM, monthlyPmt: f.monthlyPmt, capPremium: None, minDSCR: f.minDSCR, maxLTV: f.maxLTV,
        sweep: f.sweep == Some(true), cleanQs: f.cleanQs.unwrap_or(JsNum(0.0)), dscrFail: f.dscrFail, trap: f.trap, testM: f.testM, breachMs: None, curedPaid: None,
        arrearsMs: f.arrearsMs, pastDue: f.pastDue, fileDue: None, originM: f.originM, holidayUntilM: None, leaseUpRoom: None, holder: Some(f.lender.clone()), holderFirmId: None, cap: f.cap.clone(),
    }
}
/// (what is owed, what paying it off early costs on top)
pub fn pool_due(f: &Facility, month: f64, e: &Econ) -> (f64, f64) { (f.balance.0, pool_penalty(f, f.balance.0, month, e)) }
/// What paying `amt` of it early costs on top.
pub fn pool_penalty(f: &Facility, amt: f64, month: f64, e: &Econ) -> f64 { prepay_penalty(&note_of(f), amt, month, e) }
/// Whether its lender tests the loan against value after closing. One signed before lenders kept to their own rules here
/// was tested by every one of them, and keeps the test it signed.
pub fn ltv_tested(f: &Facility) -> bool { f.prepay.is_none() || pl::product_row(&f.productId).1 }
/// The month a foreclosure sells the buildings.
pub fn sale_month(f: &Facility) -> Option<f64> { f.accelM.map(|m| super::sale::next_july_after(m.0, FORECLOSE_M)) }
/// What brings a loan in default for missed payments back: they, and the default interest since.
pub fn behind(f: &Facility) -> f64 { or(f.pastDue, 0.0) }

/// The player's standing limit on a renewal, where the facility's new rate is over it (balloon.rs over_limit).
pub fn over_roll_limit(s: &GameState, b: &FQuote) -> Option<(f64, f64)> {
    let f = s.facility.as_ref()?;
    let was = if let (Some(true), Some(sp)) = (f.floating, f.spread) { s.econ.indexRate.0 + sp.0 } else { f.ratePct.0 };
    super::balloon::over_limit(s, was, super::balloon::as_fixed(&s.econ, b.floating, b.rate_pct))
}
/// facility.ts renewalMarket: (the cheapest lender for the whole balance, all it costs a year counted, or else the one that
/// writes the most of it, with the loan it signs and the cash that loan still needs; the lender that writes the most). A
/// maturity signs it (tick_facility) and the Lenders page shows it.
pub fn renewal_market(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> (Option<(FQuote, f64, f64)>, Option<FQuote>) {
    let pool: Vec<String> = s.facility.as_ref().unwrap().bbls.iter().filter(|b| s.holdings.get(b).is_some()).cloned().collect();
    if pool.len() < FACILITY_MIN_ASSETS { return (None, None); }
    let open: Vec<FQuote> = facility_quotes(s, dv, p, snap, &pool).into_iter().filter(|x| x.available).collect();
    let bal = s.facility.as_ref().unwrap().balance.0;
    let (mut best, mut most): (Option<&FQuote>, Option<&FQuote>) = (None, None);
    for x in &open {
        if most.is_none_or(|a| x.base > a.base) { most = Some(x); }
        if x.base >= bal && best.is_none_or(|a| x.spread + x.over < a.spread + a.over) { best = Some(x); }
    }
    (best.or(most).map(|b| {
        // the whole balance and its fees out of the new loan as far as it reaches; what it does not is wired
        let gross_up = (bal / (1.0 - b.fee_share())).ceil();
        // (and never under the least that lender writes: what is over the balance is yours)
        let rolled = if b.base >= bal { max(b.least(s), max(bal, min(gross_up, b.base.floor()))) } else { b.base.floor() };
        (b.clone(), rolled, max(0.0, b.closing_fees(rolled) + bal - rolled))
    }), most.cloned())
}
/// The terms a pool's loan is signed on, whether it is the first or takes the place of another.
pub fn sign(s: &GameState, q: &FQuote, draw: f64, bbls: Vec<String>, renewed: bool) -> Facility {
    let month = s.month.0;
    let (keeps, test_m) = q.covenant(s, draw);
    let yes = |on: bool| if on { Some(true) } else { None };
    Facility {
        bbls, renewedM: if renewed { Some(JsNum(month)) } else { None }, balance: JsNum(draw), drawn: JsNum(draw), ratePct: JsNum(q.rate_pct),
        floating: yes(q.floating), spread: if q.floating { Some(JsNum(q.spread)) } else { None }, bench: if q.floating { Some(LoanBench::Short) } else { None },
        lender: q.lender.to_string(), productId: q.product_id.to_string(), originM: JsNum(month), maturityM: JsNum(month + q.term_m), ioUntilM: JsNum(month + q.io_m), amortYears: JsNum(q.amort_years),
        monthlyPmt: JsNum(facility_pmt(draw, q.rate_pct, q.io_m, q.amort_years)), minDSCR: JsNum(keeps), maxLTV: JsNum(q.max_ltv), recourse: q.recourse,
        prepay: LoanPrepay::from_js(q.prepay), prepayUntilM: Some(JsNum(month + q.prepay_m)), testM: test_m, trap: yes(q.trap),
        cap: if q.floating { Some(super::balloon::cap_at_closing(s, q.term_m)) } else { None },
        dscrFail: None, cleanQs: None, pastDue: None, dflt: None, breachedSince: None, sweep: None, arrearsMs: None, defaultM: None, accelM: None, accelWhy: None, noticedM: None,
    }
}
/// The lender's own appraisal is taken at the closing: the last one's does not stand (actions/debt.rs refinance).
pub fn forget_appraisals(s: &mut GameState, bbls: &[String]) {
    for b in bbls { if let Some(h) = s.holdings.get_mut(b) { (h.apprV, h.apprM) = (None, None); } }
}
/// facility.ts takeFacilityRoll: the same buildings on new terms. (what you paid, cash out, the old balance, the old rate,
/// what closing it cost)
pub fn take_facility_roll(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, q: &FQuote, draw: f64) -> (f64, f64, f64, f64, f64) {
    let old = s.facility.clone().unwrap();
    let (old_bal, old_rate) = (old.balance.0, old.ratePct.0);
    let fees = q.closing_fees(draw) + pool_due(&old, s.month.0, &s.econ).1;
    let net = draw - old_bal - fees;
    let cash_out = max(0.0, net);
    let spent = if net < 0.0 { cr::fund_cash_need(s, dv, p, snap, -net, true) } else { 0.0 };
    if cash_out > 0.0 { s.cash = JsNum(s.cash.0 + cash_out); }
    cured(s);
    super::lenderfile::note_borrowed(s, q.lender, draw);
    let r = rivaldebt::note_loan_closed(s, s.creditRec.clone(), q.term_m);
    s.creditRec = Some(r);
    let held: Vec<String> = old.bbls.iter().filter(|b| s.holdings.get(b).is_some()).cloned().collect();
    forget_appraisals(s, &held);
    s.facility = Some(sign(s, q, draw, held, true));
    (spent, cash_out, old_bal, old_rate, fees)
}
/// A default that ends with everything paid, on your record and the town's.
pub fn cured(s: &mut GameState) {
    let Some((mut d, bal)) = s.facility.as_ref().map(|f| (f.dflt, f.balance.0)) else { return };
    if d != Some(true) { return; }
    let rec = s.creditRec.clone();
    s.creditRec = rivaldebt::note_resolved(s, rec, &mut d, bal, 0.0, true);
    fac(s).dflt = d;
}

/// The lender's appraisal of a building in the pool: taken at the closing, then once a year (playerloans.rs reappraise).
fn pledged_value(s: &mut GameState, dv: &mut DeskViews, rec: &ParcelRecord, h: &Holding, origin: f64) -> f64 {
    match h.apprV { Some(v) if h.apprM.is_some_and(|m| m.0 >= origin) => v.0, _ => cr::owned_holding_value_from_rec(s, dv, rec, h) }
}
fn reappraise(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    let (bbls, origin) = { let f = s.facility.as_ref().unwrap(); (f.bbls.clone(), f.originM.0) };
    for b in &bbls {
        let Some(rec) = lots::resolve_rec(p, s, snap, b) else { continue };
        let Some(h) = s.holdings.get_mut(b) else { continue };
        if h.apprM.is_none_or(|m| m.0 < origin) { (h.apprV, h.apprM) = (None, None); }
        pl::reappraise(s, dv, &rec, b);
    }
}
/// facility.ts facilityMetrics: the pool as its lender tests it, each building read as a loan of its own is: (its appraisals,
/// the last twelve months of income, coverage, loan to value)
pub fn facility_metrics(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> (f64, f64, Option<f64>, Option<f64>) {
    let (bbls, origin) = { let f = s.facility.as_ref().unwrap(); (f.bbls.clone(), f.originM.0) };
    let (mut value, mut noi) = (0.0, 0.0);
    for b in &bbls {
        let Some(h) = s.holdings.get(b).cloned() else { continue };
        let Some(rec) = lots::resolve_rec(p, s, snap, b) else { continue };
        value += pledged_value(s, dv, &rec, &h, origin);
        noi += cr::covenant_noi_yr(s, &rec, &h);
    }
    let f = s.facility.as_ref().unwrap();
    let annual = f.monthlyPmt.0 * 12.0;
    (value, noi, if annual > 0.0 { Some(noi / annual) } else { None }, if value > 0.0 { Some(f.balance.0 / value) } else { None })
}
/// (what is owed, what the buildings are worth today) where the first is more (playerloans.rs over_worth).
fn over_worth(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> Option<(f64, f64)> {
    let (bbls, owed) = { let f = s.facility.as_ref().unwrap(); (f.bbls.clone(), f.balance.0) };
    let mut worth = 0.0;
    for b in &bbls { if let Some(h) = s.holdings.get(b).cloned() { worth += cr::owned_holding_value(s, dv, p, snap, &h); } }
    (owed > worth).then_some((owed, worth))
}

/// The paydown that passes the tests the pool fails on these readings, nothing where it passes: what a test takes from cash,
/// and what the page warns of before the first one (src/state/moneyAhead.ts).
pub fn cure_of(s: &GameState, value: f64, noi: f64, dscr: Option<f64>, ltv: Option<f64>) -> f64 {
    let f = s.facility.as_ref().unwrap();
    let (note, month) = (note_of(f), s.month.0);
    let (min_dscr, max_ltv) = (f.minDSCR.0, f.maxLTV.0);
    let d = dscr.filter(|d| min_dscr > 0.0 && *d < min_dscr && *d > 0.0).map(|_| (noi, min_dscr));
    let v = ltv.filter(|l| ltv_tested(f) && *l > max_ltv && value > 0.0).map(|_| (value, max_ltv));
    if d.is_none() && v.is_none() { return 0.0; }
    pl::cure_need(f.balance.0, &|b| super::signing::tested_payment_on(&note, b, month), d, v)
}
/// The sweep: the month's income of the whole pool, less what the loan took of it, pays the loan down.
fn sweep(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, taken: f64) {
    let f = s.facility.as_ref().unwrap();
    if f.sweep != Some(true) || !(f.balance.0 > 0.0) { return; }
    let mut pool_noi = 0.0;
    for b in &f.bbls.clone() {
        let Some(h) = s.holdings.get(b).cloned() else { continue };
        if let Some(rec) = lots::resolve_rec(p, s, snap, b) { pool_noi += cr::owned_holding_noi_yr_from_rec(s, &rec, &h) / 12.0; }
    }
    let skim = min(max(0.0, (pool_noi - taken).floor()), min(max(0.0, s.cash.0.floor()), s.facility.as_ref().unwrap().balance.0));
    if !(skim > 0.0) { return; }
    s.cash = JsNum(s.cash.0 - skim);
    let f = fac(s);
    let late = min(skim, or(f.pastDue, 0.0));
    pay_behind(f, late);
    f.balance = JsNum(max(0.0, f.balance.0 - (skim - late)));
    let (made_up, lender) = (late > 0.0 && !(behind(f) > 0.0), f.lender.clone());
    if late > 0.0 { super::fund::log_books(s, "debtSvc", late); }
    log_principal_firm(s, -(skim - late));
    if made_up {
        current_again(s);
        news(s, NewsItemKind::Info, format!("The cash sweep made up the last of the missed payments on the portfolio loan. Nothing is overdue to {lender}."));
    }
}
/// Money paid on the missed payments comes off both (playerloans.rs pay_past_due).
pub fn pay_behind(f: &mut Facility, paid: f64) {
    let mut n = note_of(f);
    pl::pay_past_due(&mut n, paid);
    (f.balance, f.pastDue) = (n.balance, n.pastDue);
}
/// The missed payments are made up: nothing is owed at once any more, and the default is over. One filed on because it is
/// past its date is still past it.
pub fn current_again(s: &mut GameState) {
    let past_date = s.facility.as_ref().unwrap().accelWhy == Some(FacilityAccelWhy::Maturity);
    if !past_date { cured(s); }
    let f = fac(s);
    (f.arrearsMs, f.defaultM) = (Some(JsNum(0.0)), None);
    if past_date { return; }
    (f.accelM, f.accelWhy) = (None, None);
    if f.breachedSince.is_none() && f.noticedM.is_none() { f.sweep = None; }
}
/// The missed payments paid as soon as the money for them is there, as on a building's loan: by itself until its lender has
/// given notice, and after that only for a player who leaves defaults to his firm, on buildings worth what they owe.
fn catch_up(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> f64 {
    let (due, noticed) = { let f = s.facility.as_ref().unwrap(); (behind(f), f.defaultM.is_some()) };
    if !(due > 0.0) { return 0.0; }
    if noticed && (s.noAutoCure == Some(true) || over_worth(s, dv, p, snap).is_some()) { return 0.0; }
    if cr::fundable_now(s, dv, p, snap, true) < due { return 0.0; }
    let paid = cr::fund_cash_need(s, dv, p, snap, due, true);
    pay_behind(fac(s), paid);
    current_again(s);
    let lender = s.facility.as_ref().unwrap().lender.clone();
    news(s, NewsItemKind::Info, format!("Missed payments made up on the portfolio loan: {} to {lender}. The loan is current.", money(paid)));
    paid
}

/// facility.ts accelerate: from the filing to the sale nothing is billed and interest runs at the default rate, added to what
/// is owed (to what brings it back too, where missed payments are the default); the sweep stays on. Then every building is
/// sold at foreclosure until the balance and the costs are covered, and the rest are yours again.
fn accelerate(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> f64 {
    let q = s.month.0;
    let arrears = s.facility.as_ref().unwrap().accelWhy == Some(FacilityAccelWhy::Arrears);
    if sale_month(s.facility.as_ref().unwrap()).is_some_and(|m| q < m) {
        let f = fac(s);
        let add = pl::filed_interest(f.balance.0, f.ratePct.0);
        f.balance = JsNum(f.balance.0 + add);
        f.pastDue = Some(JsNum(or(f.pastDue, 0.0) + add));
        let pmt = f.monthlyPmt.0;
        let lender = f.lender.clone();
        sweep(s, p, snap, 0.0);
        if paid_off(s) || s.facility.as_ref().unwrap().accelM.is_none() { return 0.0; }
        if !arrears { return settle(s, dv, p, snap).unwrap_or(0.0); }
        let paid = catch_up(s, dv, p, snap);
        // it can pay again, though not yet all that it missed: off the calendar, and still in default (playerworkout.rs)
        if paid <= 0.0 && cr::fundable_now(s, dv, p, snap, true) >= pmt {
            let f = fac(s);
            (f.accelM, f.accelWhy, f.defaultM) = (None, None, Some(JsNum(q)));
            news(s, NewsItemKind::Info, format!("{lender} pulled the portfolio buildings from the foreclosure sale. You can cover debt service. The loan stays in default until you pay all that is owed."));
        }
        return paid;
    }
    const RECEIVER_COST: f64 = 0.06;
    let f = s.facility.as_ref().unwrap();
    let need = (f.balance.0 / (1.0 - RECEIVER_COST)).ceil();
    let bbls = f.bbls.clone();
    let mut gross = 0.0;
    let (mut sold, mut released, mut reo): (Vec<(Holding, f64)>, usize, Vec<(String, f64)>) = (Vec::new(), 0, Vec::new());
    for bbl in &bbls {
        let Some(h) = s.holdings.get(bbl).cloned() else { continue };
        let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { continue };
        if gross >= need { released += 1; continue; }
        let mark = cr::owned_holding_value(s, dv, p, snap, &h);
        // A receiver sells for everyone with a claim, the owner too, so a bidder pays at least what a court would confirm
        // (insolvency.rs CONFIRMED_AT). A lone one paid what was still owed on the pool, however much more the building was
        // worth, where with no bidder the lender took it and the rest of its resale was the owner's.
        let claim = need - gross;
        let hold = super::insolvency::CONFIRMED_AT * mark;
        let (px, bid, winner) = super::maturities::Town::new(s, p).read(s, |lp, recs, lot_for| {
            let lot = lot_for(&rec);
            super::maturities::foreclosure_sale(s, lp, recs, &rec, bbl, mark, max(claim, hold), lot.as_ref())
        });
        let credit = round(min(max(0.0, mark), max(0.0, claim)));
        let mut px = if bid { px } else { credit };
        {
            let mut ex = Exit { bbl: bbl.clone(), address: rec.address.clone(), boughtM: h.boughtM, soldM: s.month, price: JsNum(px), basis: h.costBasis,
                gain: JsNum(px - h.costBasis.0), forced: Some(true), equityIn: None, equityOut: None, irr: None, planIrr: None, takenBy: None, takenCash: None, resold: None };
            super::deedexit::settle_deed_payables_at_exit(s, dv, p, snap, bbl);
            super::deedexit::close_deed_ledger(s, &mut ex);
            s.exits.push(ex);
        }
        if s.groundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) { super::groundlease::transfer_off_book(s, bbl); }
        let dep = super::deedexit::deposits_on(s.holdings.get(bbl).unwrap());
        super::signing::move_deposit(s, bbl, -dep);
        s.lastTradeM.get_or_insert_with(JsMap::new).set(bbl, s.month);
        s.lois.retain(|l| l.bbl != *bbl);
        super::deedexit::leave_deed_cond(s, bbl);
        s.holdings.remove(bbl);
        if let Some(w) = s.workouts.as_mut() { w.remove(bbl); }
        super::playerexit::mark_sponsor(s, SponsorEventKind::Seized, &rec.address, 0.0);
        let seller = super::privatecredit::firm_short(s);
        let lender = s.facility.as_ref().unwrap().lender.clone();
        // (the pool is sold for one debt: what it left is said for them all, below)
        if let Some(e) = s.exits.last_mut() { e.takenBy = Some(lender.clone()); }
        // (what a building resells for over the debt is more of the same price, taxed the same)
        let (gain, depr, rate) = super::sale::taxed_at(s, &h, round(px * (1.0 - RECEIVER_COST)));
        let kept = ReoSurplusKept { share: JsNum(1.0 - super::sale::partner_share(s, &h)), gain: JsNum(gain), depr: JsNum(depr), rate: JsNum(rate) };
        let r = |px: f64| super::insolvency::Reo { lender: lender.clone(), loan_basis: Some(min(mark, px)), reserve: 0.0, reo_loss: 0.0, share: None, kept: Some(kept.clone()) };
        let buyer = super::insolvency::convey_foreclosed(s, p, &rec, px, bid, winner, &seller, mark, &r(px), None);
        if buyer.is_none() {
            // (a bidder that could not close paid nothing: the lender holds it for its claim, and so does the record)
            if bid {
                super::insolvency::convey_foreclosed(s, p, &rec, credit, false, None, &seller, mark, &r(credit), None);
                px = credit;
                if let Some(e) = s.exits.last_mut() { (e.price, e.gain) = (JsNum(credit), JsNum(credit - e.basis.0)); }
            }
            reo.push((bbl.clone(), credit));
        }
        gross += px;
        sold.push((h, px));
    }
    let taken = sold.len();
    let (balance, lender, recourse) = { let f = s.facility.as_ref().unwrap(); (f.balance.0, f.lender.clone(), f.recourse) };
    let costs = round(gross * RECEIVER_COST);
    let surplus = max(0.0, gross - costs - balance);
    if surplus > 0.0 {
        s.cash = JsNum(s.cash.0 + surplus);
        super::fund::log_books(s, "sold", surplus);
    }
    let short = max(0.0, balance - max(0.0, gross - costs));
    // GIVEN UP FOR THE DEBT IS SOLD FOR IT (sale.rs surrender_tax): each building for its part of what the pool owed
    let mut tax = 0.0;
    for (h, px) in &sold {
        let part = if gross > 0.0 { px / gross } else { 1.0 / taken as f64 };
        let x = super::sale::surrender_tax(s, h, round(px * (1.0 - RECEIVER_COST)), &[(round(balance * part), recourse)], 0.0, 0.0);
        tax += x.tax();
        super::sale::pay_surrender_tax(s, x);
    }
    let mut d = s.facility.as_ref().unwrap().dflt;
    let record = s.creditRec.clone();
    s.creditRec = rivaldebt::note_resolved(s, record, &mut d, balance, if recourse { 0.0 } else { short }, false);
    let text = format!("Foreclosure sale \u{b7} portfolio loan \u{b7} {taken} building{} sold for ${}M against ${}M owed{}{}{}{}{}",
        if taken == 1 { "" } else { "s" }, fx(gross / 1e6, 1), fx(balance / 1e6, 1),
        if !reo.is_empty() { format!(" ({} to {lender} on its credit bid)", reo.len()) } else { String::new() },
        if surplus > 0.0 { format!(". Surplus to you {}.", money(surplus)) } else { ". No surplus.".into() },
        if released > 0 { format!(" Loan repaid and {released} building{} released to you.", if released == 1 { " is" } else { "s are" }) } else { String::new() },
        if short > 0.0 { if recourse { format!(" Full recourse: you owe the {} shortfall.", money(short)) } else { format!(" Non-recourse: the {} shortfall is {} loss.", money(short), super::takeprivate::poss(&lender)) } } else { String::new() },
        if tax > 0.0 { format!(" Tax on the sale: {}.", money(tax)) } else { String::new() });
    news(s, NewsItemKind::Warn, text);
    s.facility = None;
    if let Some(e) = s.exits.last_mut().filter(|_| taken > 0) { e.takenCash = Some(JsNum(if recourse { surplus - short } else { surplus })); }
    if short > 0.0 && recourse {
        s.cash = JsNum(s.cash.0 - short);
        if (-short).is_finite() { super::fund::log_books(s, "borrowed", -short); }
    } else if short > 0.0 {
        rivaldebt::charge_lender_loss(s, &lender, short, Some(rivaldebt::Who { borrower: "You".into(), id: Some("player".into()), bbl: None, cls: LossClass::Income, how: Some("receiver sale".into()), why: None }));
        if taken > 0 { super::playerexit::lenders_lost(s, &[(&lender, short)]); }
        let book = reo.iter().fold(0.0, |a, x| a + x.1);
        for (b, px) in &reo {
            if let Some(li) = s.listings.iter_mut().find(|l| l.bbl == *b && l.receiverFor.as_deref() == Some(lender.as_str())) {
                if book > 0.0 {
                    li.reoLoss = Some(JsNum(round(short * px / book)));
                    if let Some(x) = li.reoSurplus.as_mut() { x.claim = JsNum(x.claim.0 + round(short * px / book)); }
                }
            }
        }
    }
    0.0
}

/// The last dollar paid: the loan is gone and the buildings are free.
fn paid_off(s: &mut GameState) -> bool {
    if s.facility.as_ref().is_some_and(|f| f.balance.0 >= 1.0) { return false; }
    cured(s);
    s.facility = None;
    news(s, NewsItemKind::Deal, "Portfolio loan repaid in full. The buildings are free and clear.".into());
    true
}

/// facility.ts tickFacility: the cash the loan took this month. A payment is made whole or missed whole, as on a building's
/// loan (playerloans.rs tick_loan), and a month's tests are its lender's own.
pub fn tick_facility(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> f64 {
    if s.facility.is_none() { return 0.0; }
    let q = s.month.0;
    let held: Vec<String> = s.facility.as_ref().unwrap().bbls.iter().filter(|b| s.holdings.get(b).is_some()).cloned().collect();
    fac(s).bbls = held;
    {
        // (a game saved before a missed payment stayed owed has the months and not the money, which is in the balance)
        let f = fac(s);
        if f.pastDue.is_none() && or(f.arrearsMs, 0.0) > 0.0 { f.pastDue = Some(JsNum(min(f.balance.0, round(f.monthlyPmt.0 * f.arrearsMs.unwrap().0)))); }
    }
    {
        let f = s.facility.as_ref().unwrap();
        if f.accelM.is_some() && f.accelWhy.is_none() && or(f.arrearsMs, 0.0) < T::DEFAULT_DPD_M && f.noticedM.is_none() && q < f.maturityM.0 {
            let lender = f.lender.clone();
            let f = fac(s);
            f.accelM = None;
            f.sweep = Some(true);
            if f.breachedSince.is_none() { f.breachedSince = Some(JsNum(q)); }
            news(s, NewsItemKind::Info, format!("{lender} withdrew its acceleration of the facility. Payments are current. The cash sweep stays on until the covenants are met."));
        }
    }
    reappraise(s, dv, p, snap);
    if s.facility.as_ref().unwrap().accelM.is_some() { return accelerate(s, dv, p, snap); }

    // THE PAYMENT
    let ran_out = s.facility.as_ref().unwrap().cap.as_ref().is_some_and(|c| q >= c.expiresM.0);
    if ran_out { fac(s).cap = None; }
    let bare = note_of(s.facility.as_ref().unwrap());
    if let Some((cost, cap)) = super::ratecap::next_of(s, &bare).filter(|_| bare.floating == Some(true) && bare.cap.is_none()) {
        // (the next cap, at that day's price, as a building's own loan buys it: playerloans.rs next_cap)
        if cr::fundable_now(s, dv, p, snap, true) >= cost {
            if cost > 0.0 {
                cr::fund_and_book(s, dv, p, snap, cost, "debtSvc", true, None);
                news(s, NewsItemKind::Info, format!("Rate cap renewed · portfolio loan · {}% strike until {} · {}.", crate::fmt::to_fixed(cap.strike.0, 2), super::econ::month_label(cap.expiresM.0), super::demand::money(cost)));
            }
            fac(s).cap = Some(cap);
        } else if ran_out {
            news(s, NewsItemKind::Warn, format!("Rate cap expired · portfolio loan. The next one costs {}, more than your cash and available credit. The loan floats uncapped.", super::demand::money(cost)));
        }
    }
    let pmt = {
        let mut n = note_of(s.facility.as_ref().unwrap());
        if n.floating == Some(true) && s.facility.as_ref().unwrap().spread.is_some() { n.ratePct = JsNum(pl::floating_rate(s, &n, 0.0)); }
        let principal = pl::scheduled_principal(&mut n, q);
        let f = fac(s);
        (f.ratePct, f.monthlyPmt) = (n.ratePct, n.monthlyPmt);
        f.balance = JsNum(max(0.0, f.balance.0 - principal));
        n.monthlyPmt.0
    };
    let missed = cr::fundable_now(s, dv, p, snap, true) < pmt;
    let mut out = 0.0;
    if missed {
        super::talklog::note_loan(s, super::talklog::POOL, "missed", None);
        let f = fac(s);
        let mut n = note_of(f);
        pl::miss_payment(&mut n, pmt);
        (f.balance, f.pastDue) = (n.balance, n.pastDue);
        f.arrearsMs = Some(JsNum(or(f.arrearsMs, 0.0) + 1.0));
    } else {
        out += cr::fund_cash_need(s, dv, p, snap, pmt, true);
        out += catch_up(s, dv, p, snap);
    }
    // three months behind, or past its date and not renewed: default interest, added to what is owed (playerloans.rs)
    {
        let f = fac(s);
        let late = f.defaultM.is_some() || or(f.arrearsMs, 0.0) >= T::DEFAULT_DPD_M;
        let add = if late || f.noticedM.is_some() { pl::default_interest(f.balance.0) } else { 0.0 };
        f.balance = JsNum(f.balance.0 + add);
        if late { f.pastDue = Some(JsNum(or(f.pastDue, 0.0) + add)); }
    }
    let (late, owed, lender, n) = { let f = s.facility.as_ref().unwrap(); (or(f.arrearsMs, 0.0), behind(f), f.lender.clone(), f.bbls.len()) };
    if missed && late < T::DEFAULT_DPD_M {
        news(s, NewsItemKind::Warn, format!("Missed payment \u{b7} portfolio loan: {} due to {lender} and no cash to cover it. Month {}. At {} months {lender} opens a default file on all {n} buildings.",
            dollars(pmt), crate::fmt::number_to_string(late), crate::fmt::number_to_string(T::DEFAULT_DPD_M)));
    }
    if owed > 0.0 && late >= T::DEFAULT_DPD_M {
        let mut d = s.facility.as_ref().unwrap().dflt;
        let rec = s.creditRec.clone();
        s.creditRec = rivaldebt::note_loan_default(s, rec, &mut d);
        let f = fac(s);
        f.dflt = d;
        f.sweep = Some(true);
        match f.defaultM {
            None => {
                f.defaultM = Some(JsNum(q));
                news(s, NewsItemKind::Warn, format!("{} months of missed payments on the portfolio loan. {lender} opened a default file and is sweeping cash flow from every building. Pay the {} in arrears by {} or it will foreclose on all {n}.",
                    crate::fmt::number_to_string(late), dollars(owed), month_label(q + NOTICE_M)));
            }
            // (one that can pay again is not foreclosed on: it makes up what it missed as the money comes in)
            Some(m) if missed && q - m.0 >= NOTICE_M => {
                (f.accelM, f.accelWhy) = (Some(JsNum(q)), Some(FacilityAccelWhy::Arrears));
                let sale = sale_month(f).unwrap();
                news(s, NewsItemKind::Warn, format!("{lender} filed to foreclose on all {n} portfolio buildings. Sale {}. Pay the {} in arrears before then to keep them.", month_label(sale), dollars(owed)));
                return out;
            }
            _ => {}
        }
    }

    // THE TESTS
    let (value, noi, dscr, ltv) = facility_metrics(s, dv, p, snap);
    let (note, tests_ltv) = { let f = s.facility.as_ref().unwrap(); (note_of(f), ltv_tested(f)) };
    let (min_dscr, max_ltv) = (note.minDSCR.0, note.maxLTV.0);
    let holiday = q < note.originM.0 + 12.0;
    let d = dscr.filter(|_| min_dscr > 0.0);
    let d_test = min_dscr > 0.0 && pl::tested_in(&note, q);
    {
        let f = fac(s);
        if holiday || !(min_dscr > 0.0) { f.dscrFail = None; } else if d_test { f.dscrFail = Some(d.is_some_and(|d| d < min_dscr)); }
    }
    let d_low = s.facility.as_ref().unwrap().dscrFail == Some(true);
    let l_high = !holiday && tests_ltv && ltv.is_some_and(|l| l > max_ltv);
    let mut breached = d_low || l_high;
    // as a building's loan is cured (playerloans.rs tick_loan): from cash, then the line; not where the player asked to be
    // asked, only with the money that passes the test, and never where the buildings earn nothing or are worth less than
    // they owe, which no paydown puts right
    let mut cash_short = None;
    let failed = ((d_test && d_low) || l_high) && s.noAutoCure != Some(true) && !(d_low && d.is_some_and(|d| d <= 0.0));
    let over = if failed { over_worth(s, dv, p, snap) } else { None };
    if failed && over.is_none() {
        let need = cure_of(s, value, noi, if d_low { dscr } else { None }, ltv);
        let have = cr::fundable_now(s, dv, p, snap, true);
        if need > 0.0 && have < need { cash_short = Some((need, have)); }
        else if need > 0.0 {
            let pay = cr::fund_cash_need(s, dv, p, snap, need, true);
            log_principal_firm(s, -pay);
            super::talklog::note_loan(s, super::talklog::POOL, "paid", Some(pay));
            breached = false;
            let f = fac(s);
            f.balance = JsNum(max(0.0, f.balance.0 - pay));
            tests_met(f);
            f.dscrFail = Some(false);
            recast(s);
            if paid_off(s) { return out; }
            let b = s.facility.as_ref().unwrap().balance.0;
            news(s, NewsItemKind::Info, format!("Cured the portfolio loan's covenant with a {} paydown from cash and credit. Balance ${}M.", money(pay), fx(b / 1e6, 1)));
        }
    }
    if breached {
        let since = s.facility.as_ref().unwrap().breachedSince;
        let f = fac(s);
        f.sweep = Some(true);
        f.cleanQs = Some(JsNum(0.0));
        if since.is_none() {
            f.breachedSince = Some(JsNum(q));
            super::talklog::note_loan(s, super::talklog::POOL, "swept", None);
            let what = match (d_low, dscr) {
                (true, Some(d)) => format!("DSCR {}x, min {}x. ", fx(d, 2), fx(min_dscr, 2)),
                _ => format!("LTV {}%, max {}%. ", fx(ltv.unwrap_or(0.0) * 100.0, 0), fx(max_ltv * 100.0, 0)),
            };
            let unpaid = if let Some((owed, worth)) = over { format!("{} is owed on buildings worth about {}, so nothing is paid unless you pay it. ", money(owed), money(worth)) }
                else { cash_short.map_or(String::new(), |(need, have)| format!("The cure is {} and you have {} of cash and credit, so nothing was paid. ", money(need), money(have))) };
            news(s, NewsItemKind::Warn, format!("Facility covenant breach \u{b7} {lender}: {what}{unpaid}Cash sweep on all pledged buildings until the covenants are met."));
        }
    } else if s.facility.as_ref().unwrap().breachedSince.is_some() && pl::covenant_test_month(q) {
        let under = note.trap == Some(true) && d.is_some_and(|d| d < pl::sweep_ends_at(&note));
        let f = fac(s);
        f.cleanQs = Some(JsNum(if under { 0.0 } else { or(f.cleanQs, 0.0) + 1.0 }));
        if f.cleanQs.unwrap().0 >= 2.0 {
            tests_met(f);
            let on = f.sweep == Some(true);
            news(s, NewsItemKind::Info, format!("The portfolio loan has met its covenants for 2 straight quarters. {}", if on { "The cash sweep stays on for the default." } else { "Cash sweep lifted." }));
        }
    }
    sweep(s, p, snap, out);
    if paid_off(s) { return out; }
    recast(s);

    // THE MATURITY
    if q >= s.facility.as_ref().unwrap().maturityM.0 {
        let bal = s.facility.as_ref().unwrap().balance.0;
        let Left { best, base, limit, fee_short } = match settle(s, dv, p, snap) { Ok(paid) => return out + paid, Err(left) => left };
        let gap = max(0.0, bal - base);
        match s.facility.as_ref().unwrap().noticedM {
            None => {
                let f = fac(s);
                f.noticedM = Some(JsNum(q));
                f.sweep = Some(true);
                let recourse = f.recourse;
                let why = if let (Some((jump, limit)), Some((b, _, _))) = (limit, &best) {
                    format!("the best quote is {} at {}%{}, {} points above the current rate and over your limit of {}. ", b.lender, fx(b.rate_pct, 2), if b.floating { " floating" } else { "" }, fx(jump / 100.0, 2), fx(limit / 100.0, 2))
                } else if fee_short > 0.0 {
                    format!("{} would renew, but its fees run {} over loan proceeds and you cannot fund them. ", best.as_ref().map_or("a lender", |b| b.0.lender), dollars(fee_short))
                } else if base > 0.0 { format!("refinancing proceeds {}, {} short. ", dollars(base), dollars(gap)) } else { "no lender is quoting. ".into() };
                news(s, NewsItemKind::Warn, format!("Facility matured \u{b7} {} outstanding, not renewed: {why}{lender} demands the whole balance. Cash sweep on. You have {} months to refinance, {} or sell buildings. After that it forecloses on all {n}{}.",
                    dollars(bal), crate::fmt::number_to_string(HOLDOVER_M), if base > 0.0 && base < bal { format!("pay it down below {}", dollars(base)) } else { "repay it".into() }, if recourse { ", and you owe any shortfall" } else { "" }));
            }
            Some(nm) if q - nm.0 >= HOLDOVER_M => {
                let f = fac(s);
                (f.accelM, f.accelWhy) = (Some(JsNum(q)), Some(FacilityAccelWhy::Maturity));
                let sale = sale_month(f).unwrap();
                news(s, NewsItemKind::Warn, format!("{lender} filed to foreclose on all {n} portfolio buildings, {} months past maturity. {} is owed{}. Sale {}. Repay or refinance before then to keep them.",
                    crate::fmt::number_to_string(HOLDOVER_M), dollars(bal), if base > 0.0 { format!(" (refinancing proceeds {})", dollars(base)) } else { ", no lender quoting".into() }, month_label(sale)));
            }
            _ => {}
        }
    }
    out
}
/// Why a loan past its date is not settled: the best offer and the most anyone writes, the player's own limit where the offer
/// is over it, and what the offer's fees lack.
struct Left { best: Option<(FQuote, f64, f64)>, base: f64, limit: Option<(f64, f64)>, fee_short: f64 }
/// A loan that has come due, settled as a building's is (playerloans.rs settle_maturity): a new one on the same buildings, or
/// the balance itself from cash and the line. The cash its closing took.
fn settle(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> Result<f64, Left> {
    let (bal, called) = { let f = s.facility.as_ref().unwrap(); (f.balance.0, f.noticedM.is_some() || f.accelM.is_some()) };
    let (best, most) = renewal_market(s, dv, p, snap);
    let base = most.map_or(0.0, |x| x.base);
    // renewed only within the player's own limit on the rate, and once it is overdue only if he leaves defaults to his firm
    let limit = best.as_ref().and_then(|(b, _, _)| over_roll_limit(s, b));
    // (cash goes into a pool worth less than it owes only at the player's word)
    let under_water = |s: &mut GameState, dv: &mut DeskViews, snap: &mut TownSnap| base < bal && over_worth(s, dv, p, snap).is_some();
    if limit.is_some() || (s.noAutoCure == Some(true) && called) || under_water(s, dv, snap) { return Err(Left { best, base, limit, fee_short: 0.0 }); }
    let mut fee_short = 0.0;
    if let Some((rn, rolled, wire)) = best.as_ref() {
        let rolled = *rolled;
        if rolled > rn.closing_fees(rolled) && (*wire <= 0.0 || cr::fundable_now(s, dv, p, snap, true) >= *wire) {
            let (spent, _, old_bal, old_rate, fees) = take_facility_roll(s, dv, p, snap, rn, rolled);
            if rolled != old_bal { log_principal_firm(s, rolled - old_bal); }
            let (n, mat, mp, keeps) = { let f = s.facility.as_ref().unwrap(); (f.bbls.len(), f.maturityM.0, f.monthlyPmt.0, f.minDSCR.0) };
            let gap = if rolled < old_bal { format!("You paid the other {} from cash and the line of credit. ", dollars(old_bal - rolled)) } else { String::new() };
            news(s, NewsItemKind::Deal, format!("Facility renewed \u{b7} {} \u{b7} {} on {n} buildings at {}%, {} yr (was {}%), {} of fees and points{}. {}/mo, DSCR {}x{}, due {}. {gap}{}",
                rn.lender, dollars(rolled), fx(rn.rate_pct, 2), crate::fmt::number_to_string(round(rn.term_m / 12.0)), fx(old_rate, 2), dollars(fees),
                if spent > 0.0 { "" } else { " added to the loan" }, dollars(mp), fx(if mp > 0.0 { rn.noi / (mp * 12.0) } else { 0.0 }, 2), if keeps > 0.0 { format!(", min {}x", fx(keeps, 2)) } else { String::new() }, month_label(mat),
                if called { "No longer past due, cash sweep lifted." } else { "" }));
            return Ok(fees);
        }
        if rn.base >= bal { fee_short = *wire; }
    }
    if cr::fundable_now(s, dv, p, snap, true) >= bal {
        let paid = cr::fund_cash_need(s, dv, p, snap, bal, true);
        let late = min(paid, behind(s.facility.as_ref().unwrap()));
        if late > 0.0 { super::fund::log_books(s, "debtSvc", late); }
        log_principal_firm(s, late - paid);
        cured(s);
        s.facility = None;
        news(s, NewsItemKind::Deal, format!("Facility matured with no refinancing. {} repaid from cash and the line of credit. The buildings are free and clear.", dollars(bal)));
        return Ok(0.0);
    }
    Err(Left { best, base, limit, fee_short })
}
/// The tests are passed: the sweep they started ends, unless a default keeps it on.
pub fn tests_met(f: &mut Facility) {
    f.breachedSince = None;
    f.cleanQs = Some(JsNum(0.0));
    if f.noticedM.is_none() && f.defaultM.is_none() { f.sweep = None; }
}
/// The payment on what is still owed, so what the page shows follows a paydown at once.
pub fn recast(s: &mut GameState) {
    let month = s.month.0;
    let Some(f) = s.facility.as_mut() else { return };
    let mut n = note_of(f);
    f.monthlyPmt = JsNum(super::signing::recast_payment(&mut n, month));
}
/// types.ts logPrincipal with no deed named
fn log_principal_firm(s: &mut GameState, delta: f64) {
    if delta != 0.0 && delta.is_finite() { super::fund::log_books(s, "borrowed", delta); }
}

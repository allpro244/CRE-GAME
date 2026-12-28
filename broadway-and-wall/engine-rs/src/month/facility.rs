//! The player's crossed facility, a month of it (facility.ts `tickFacility`): the pool swept of
//! deeds that left, an old covenant acceleration withdrawn, the floating reprice, the payment
//! (cash, then the line; only funded dollars amortise; arrears and their clock), the pool's
//! covenant (`facilityMetrics`) and its cash cure, the sweep, and the maturity ladder: renewed
//! by the desk that writes the whole balance (`facilityQuotes` with `poolQuality`,
//! `renewalMarket`, `takeFacilityRoll`), retired from liquidity, or called and then accelerated.
//! The receiver's grace months accrue at the default rate; then the receiver sells the pool
//! (`accelerate`: maturities.rs `foreclosure_sale`, the deed's closing, insolvency.rs `convey_foreclosed`).
use crate::fmath::pow;
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::credit as cr;
use super::demand::money;
use super::econ::month_label;
use super::lots::{self, TownSnap};
use super::playerloans::bump_lender_rel;
use super::playerquote as pq;
use super::pricing::{short_index_of, sponsor_standing};
use super::quote::{self as qt, LossAt};
use super::streetmonth::DeskViews;
use super::tables as T;
use super::rivaldebt;

/// facility.ts FACILITY_CURE_M, FACILITY_MIN_ASSETS
const FACILITY_CURE_M: f64 = 12.0;
pub(crate) const FACILITY_MIN_ASSETS: usize = 2;
const FACILITY_DESKS: [&str; 11] = ["harbor", "savings", "savings25", "pelican", "ashford", "bowline", "conduit", "harborFloat", "savingsFloat", "agencyArm", "agencyFixed"];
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
fn pmt_per_dollar(rate_pct: f64, io_m_left: f64, amort_years: f64) -> f64 {
    if io_m_left > 0.0 { rate_pct / 100.0 / 12.0 } else { qt::monthly_payment(1.0, rate_pct, amort_years) }
}
pub fn facility_fees(draw: f64, points: f64) -> f64 { round(draw * 0.01) + round(draw * points) }

/// debt.ts prepayPenalty
pub fn prepay_penalty(loan: &Loan, balance: f64, month: f64, e: &Econ) -> f64 {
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

/// facility.ts poolQuality
#[derive(Clone, Default)]
pub struct PoolQ { pub score: f64, pub hhi_value: f64, pub hhi_class: f64, pub classes: usize, pub value: f64, pub noi: f64, pub why: String }
/// facility.ts poolQuality: (score, value, noi)
pub fn pool_quality(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbls: &[String]) -> (f64, f64, f64) {
    let q = pool_quality_full(s, dv, p, snap, bbls);
    (q.score, q.value, q.noi)
}
/// facility.ts poolQuality, whole
pub fn pool_quality_full(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbls: &[String]) -> PoolQ {
    let (mut value, mut noi) = (0.0, 0.0);
    let mut by_bldg: Vec<f64> = Vec::new();
    let mut by_class: Vec<(&'static str, f64)> = Vec::new();
    for b in bbls {
        let Some(h) = s.holdings.get(b).cloned() else { continue };
        let Some(rec) = lots::resolve_rec(p, s, snap, b) else { continue };
        let v = cr::owned_holding_value(s, dv, p, snap, &h);
        if v <= 0.0 { continue; }
        value += v;
        noi += cr::owned_holding_noi_yr_from_rec(s, &rec, &h);
        by_bldg.push(v);
        let c = rec.class.as_str();
        match by_class.iter_mut().find(|x| x.0 == c) { Some(x) => x.1 += v, None => by_class.push((c, v)) }
    }
    if value <= 0.0 { return PoolQ { score: 0.0, hhi_value: 1.0, hhi_class: 1.0, classes: 0, value: 0.0, noi: 0.0, why: "nothing to pledge".into() }; }
    let hhi_v = by_bldg.iter().fold(0.0, |a, v| a + pow(v / value, 2.0));
    let hhi_c = by_class.iter().fold(0.0, |a, x| a + pow(x.1 / value, 2.0));
    let top = by_bldg.iter().fold(f64::NEG_INFINITY, |a, v| max(a, *v)) / value;
    let why = if by_bldg.len() < FACILITY_MIN_ASSETS { format!("{} building is not enough for a facility", by_bldg.len()) }
        else if top > 0.45 { format!("one building is {}% of the total value", fx(top * 100.0, 0)) }
        else if by_class.len() == 1 { format!("the buildings are all {}", pq::kind_word(by_class[0].0)) }
        else { format!("{} buildings of {} type{}", by_bldg.len(), by_class.len(), if by_class.len() == 1 { "" } else { "s" }) };
    PoolQ { score: max(0.0, min(1.0, ((1.0 - hhi_v) + (1.0 - hhi_c)) / 2.0)), hhi_value: hhi_v, hhi_class: hhi_c, classes: by_class.len(), value, noi, why }
}

/// facility.ts FacilityQuote (what the month reads of it)
#[derive(Clone)]
pub struct FQuote { pub lender: &'static str, pub product_id: &'static str, pub rate_pct: f64, pub base: f64, pub floating: bool, pub spread: f64, pub recourse: bool,
    pub min_dscr: f64, pub advance: f64, pub amort_years: f64, pub term_m: f64, pub io_m: f64, pub points: f64, pub net_to_you: f64, pub noi: f64, pub value: f64, pub available: bool,
    pub payoff: f64, pub penalties: f64, pub why: Option<String>, pub quality_why: String,
    pub label: &'static str, pub binding: &'static str, pub spread_cut: f64, pub max_ltv: f64, pub pmt_per_dollar: f64, pub fees: f64, pub quality: PoolQ }
/// facility.ts facilityQuotes, sorted by what reaches the borrower
pub fn duplicate_collateral(bbls: &[String]) -> bool {
    let mut seen = std::collections::HashSet::new();
    bbls.iter().any(|b| !seen.insert(b))
}

pub fn facility_quotes(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbls: &[String]) -> Vec<FQuote> {
    if duplicate_collateral(bbls) { return Vec::new(); }
    let quality = pool_quality_full(s, dv, p, snap, bbls);
    let (score, value, noi, quality_why) = (quality.score, quality.value, quality.noi, quality.why.clone());
    let (mut payoff, mut penalties) = (0.0, 0.0);
    for b in bbls {
        let Some(h) = s.holdings.get(b) else { continue };
        let (bal, pen) = stack_payoff(h, s.month.0, &s.econ);
        payoff += bal;
        penalties += pen;
    }
    if let Some(f) = &s.facility { payoff += f.balance.0; }
    // what each lender is owed on the loans this one pays off
    let mut owed: Vec<(String, f64)> = bbls.iter().filter_map(|b| s.holdings.get(b)).filter_map(super::playerloans::owed_on).collect();
    if let Some(f) = &s.facility { owed.push((f.lender.clone(), f.balance.0)); }
    let st = sponsor_standing(s);
    let classes: Vec<Option<&'static str>> = bbls.iter().map(|b| lots::resolve_rec(p, s, snap, b).map(|r| r.class.as_str())).collect();
    let n = bbls.iter().filter(|b| s.holdings.get(b).is_some()).count();
    let mut out = Vec::new();
    for id in FACILITY_DESKS {
        let Some(pr) = qt::product_by_id(id) else { continue };
        // (the same lenders turn away the same borrower, whether it pledges one building or ten)
        let closed = pq::closed_why(s, &pr);
        let open = qt::window_open(s, &pr);
        let single = pq::quote(s, &pr, value, noi, None, None, None, None, None);
        let off_class = !pr.classes.is_empty() && classes.iter().any(|c| c.is_some_and(|c| !pr.classes.split(',').any(|x| x == c)));
        let bench = if pr.floating { short_index_of(&s.econ) } else { s.econ.indexRate.0 };
        let spread_cut = 0.35 * score;
        let rate_pct = fixed(max(0.5, single.rate_pct - spread_cut), 2);
        let advance = min(0.85, pq::stated_ltv(s, &pr, None, None, LossAt::default(), 1.0) * (1.0 - st.advance_cut) + 0.06 * score);
        let by_ltv = advance * value;
        let ppd = pmt_per_dollar(rate_pct, pr.io_m, pr.amort_years);
        let by_dscr = if noi > 0.0 { noi / 12.0 / (pr.min_dscr * ppd) } else { 0.0 };
        let by_dy = if noi > 0.0 { noi / 0.085 } else { 0.0 };
        // and no more than this lender has left to lend you, as on any other loan
        let back = owed.iter().filter(|o| o.0 == pr.lender).fold(0.0, |a, o| a + o.1);
        let (_, by_room, _, room_why) = pq::concentration_room_why(s, &pr, None, Some((pr.lender, back)));
        let base = max(0.0, min(by_room, min(by_ltv, min(by_dscr, by_dy))).floor());
        let points = T::get(T::PRODUCT_POINTS, pr.id).unwrap_or(0.0);
        let fees = round(base * 0.01) + round(base * points);
        let caller = s.facility.as_ref().is_some_and(|f| f.accelM.is_some() && f.lender == pr.lender);
        let label = T::PRODUCT_FULL_LABELS.iter().find(|x| x.0 == pr.id).map_or("", |x| x.1);
        let classes_list = || pr.classes.split(',').map(pq::kind_word).collect::<Vec<_>>().join(", ");
        let why = if caller { Some(format!("{} has accelerated this facility and will not refinance it. Use another lender.", pr.lender)) }
            else if n < FACILITY_MIN_ASSETS { Some(format!("{label} needs at least {FACILITY_MIN_ASSETS} buildings.")) }
            else if closed.is_some() { closed }
            else if off_class { Some(format!("{} lends on {} only. This pool includes buildings that are not {}.", label.split(" · ").next().unwrap_or(""), classes_list(), classes_list())) }
            else if !open { Some(format!("{label} is not making new loans.")) }
            else if !(by_room > 0.0) { room_why.map(|w| w.1) }
            else if !(base > 0.0) { Some("This pool's income and value do not support a loan.".into()) }
            else { None };
        let available = why.is_none();
        out.push(FQuote { lender: pr.lender, product_id: pr.id, rate_pct, base, floating: pr.floating, spread: fixed(rate_pct - bench, 2), recourse: pq::recourse(&pr),
            min_dscr: pr.min_dscr, advance, amort_years: pr.amort_years, term_m: pr.term_m, io_m: pr.io_m, points, net_to_you: base - payoff - penalties - fees, noi, value, available,
            payoff, penalties, why, quality_why: quality_why.clone(),
            label, binding: if base == by_room.floor() { "what this lender has left to lend you" } else if base == by_ltv.floor() { "advance rate" } else if base == by_dscr.floor() { "coverage" } else { "debt yield" },
            spread_cut, max_ltv: pr.max_ltv, pmt_per_dollar: ppd, fees, quality: quality.clone() });
    }
    super::firmops::js_sort_by(&mut out, |a, b| b.net_to_you - a.net_to_you);
    out
}
/// The player's standing limit on a renewal, where the facility's new rate is over it (balloon.rs over_limit).
pub fn over_roll_limit(s: &GameState, b: &FQuote) -> Option<(f64, f64)> {
    let f = s.facility.as_ref()?;
    let was = if let (Some(true), Some(sp)) = (f.floating, f.spread) { s.econ.indexRate.0 + sp.0 } else { f.ratePct.0 };
    super::balloon::over_limit(s, was, super::balloon::as_fixed(&s.econ, b.floating, b.rate_pct))
}
/// facility.ts renewalMarket: (the cheapest desk over its own benchmark that writes the whole balance, or else the one that
/// writes the most of it, with the loan it signs and the cash that loan still needs; the desk that advances the most). A
/// maturity signs it (facility_month) and the Lenders page shows it.
pub fn renewal_market(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> (Option<(FQuote, f64, f64)>, Option<FQuote>) {
    let pool: Vec<String> = s.facility.as_ref().unwrap().bbls.iter().filter(|b| s.holdings.get(b).is_some()).cloned().collect();
    if pool.len() < FACILITY_MIN_ASSETS { return (None, None); }
    let open: Vec<FQuote> = facility_quotes(s, dv, p, snap, &pool).into_iter().filter(|x| x.available).collect();
    let bal = s.facility.as_ref().unwrap().balance.0;
    let (mut best, mut most): (Option<&FQuote>, Option<&FQuote>) = (None, None);
    for x in &open {
        if most.is_none_or(|a| x.base > a.base) { most = Some(x); }
        if x.base >= bal && best.is_none_or(|a| x.spread < a.spread) { best = Some(x); }
    }
    (best.or(most).map(|b| {
        // the whole balance and its fees out of the new loan as far as it reaches; what it does not is wired
        let gross_up = (bal / max(0.5, 1.0 - 0.01 - b.points)).ceil();
        let rolled = if b.base >= bal { max(bal, min(gross_up, b.base.floor())) } else { b.base.floor() };
        (b.clone(), rolled, max(0.0, facility_fees(rolled, b.points) + bal - rolled))
    }), most.cloned())
}
/// facility.ts takeFacilityRoll: (spent, cashOut, oldBal, oldRate)
pub fn take_facility_roll(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, q: &FQuote, draw: f64) -> (f64, f64, f64, f64) {
    let month = s.month.0;
    let (old_bal, old_rate, old_lender) = { let f = s.facility.as_ref().unwrap(); (f.balance.0, f.ratePct.0, f.lender.clone()) };
    let fees = facility_fees(draw, q.points);
    let net = draw - old_bal - fees;
    let cash_out = max(0.0, net);
    let spent = if net < 0.0 { cr::fund_cash_need(s, dv, p, snap, -net, true) } else { 0.0 };
    if cash_out > 0.0 { s.cash = JsNum(s.cash.0 + cash_out); }
    bump_lender_rel(s, &old_lender, 0.4);
    bump_lender_rel(s, q.lender, 2.0);
    let r = rivaldebt::note_loan_closed(s, s.creditRec.clone(), q.term_m);
    s.creditRec = Some(r);
    let held: Vec<String> = s.facility.as_ref().unwrap().bbls.iter().filter(|b| s.holdings.get(b).is_some()).cloned().collect();
    let f = fac(s);
    f.bbls = held;
    f.balance = JsNum(draw);
    f.drawn = JsNum(draw);
    f.ratePct = JsNum(q.rate_pct);
    f.floating = if q.floating { Some(true) } else { None };
    f.spread = if q.floating { Some(JsNum(q.spread)) } else { None };
    f.bench = if q.floating { Some(LoanBench::Short) } else { None };
    f.lender = q.lender.to_string();
    f.productId = q.product_id.to_string();
    f.originM = JsNum(month);
    f.maturityM = JsNum(month + q.term_m);
    f.ioUntilM = JsNum(month + q.io_m);
    f.amortYears = JsNum(q.amort_years);
    f.monthlyPmt = JsNum(facility_pmt(draw, q.rate_pct, q.io_m, q.amort_years));
    f.minDSCR = JsNum(q.min_dscr);
    f.maxLTV = JsNum(q.advance);
    f.recourse = q.recourse;
    f.arrearsMs = Some(JsNum(0.0));
    f.breachedSince = None;
    f.sweep = None;
    f.accelM = None;
    f.noticedM = None;
    f.renewedM = Some(JsNum(month));
    (spent, cash_out, old_bal, old_rate)
}

/// facility.ts facilityMetrics: (value, noi, dscr, ltv)
pub fn facility_metrics(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> (f64, f64, Option<f64>, Option<f64>) {
    let bbls = s.facility.as_ref().unwrap().bbls.clone();
    let (mut value, mut noi) = (0.0, 0.0);
    for b in &bbls {
        let Some(h) = s.holdings.get(b).cloned() else { continue };
        let Some(rec) = lots::resolve_rec(p, s, snap, b) else { continue };
        value += cr::owned_holding_value(s, dv, p, snap, &h);
        noi += cr::owned_holding_noi_yr_from_rec(s, &rec, &h);
    }
    let f = s.facility.as_ref().unwrap();
    let annual = f.monthlyPmt.0 * 12.0;
    (value, noi, if annual > 0.0 { Some(noi / annual) } else { None }, if value > 0.0 { Some(f.balance.0 / value) } else { None })
}

/// The paydown that passes both of the pool's tests on these readings, nothing where they pass: what the monthly test takes
/// from cash, and what the page warns of before the first one (src/state/moneyAhead.ts).
pub fn cure_of(s: &GameState, value: f64, noi: f64, dscr: Option<f64>, ltv: Option<f64>) -> f64 {
    let f = s.facility.as_ref().unwrap();
    let q = s.month.0;
    let (rate, min_dscr, max_ltv) = (f.ratePct.0, f.minDSCR.0, f.maxLTV.0);
    // on the payment the test read: the last interest-only month is still interest only (signing.rs tested_payment_on)
    let at = if q - 1.0 < f.ioUntilM.0 { q - 1.0 } else { q };
    let (_, years_left) = super::signing::payment_window(at, f.originM.0, f.ioUntilM.0, f.amortYears.0);
    let io_left = max(0.0, f.ioUntilM.0 - at);
    super::playerloans::cure_need(f.balance.0, &|b| facility_pmt(b, rate, io_left, years_left),
        dscr.filter(|d| *d < min_dscr).map(|_| (noi, min_dscr)), ltv.filter(|l| *l > max_ltv && value > 0.0).map(|_| (value, max_ltv)))
}
/// facility.ts accelerate: the receiver's grace months at the default rate, then the receiver's sale of the pool
/// (each deed a foreclosure sale until the balance and the receiver's costs are covered, the rest released).
fn accelerate(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> f64 {
    let q = s.month.0;
    let f = fac(s);
    if q - or(f.accelM, q) < 3.0 {
        f.balance = JsNum(round(f.balance.0 + (f.balance.0 * (f.ratePct.0 + 2.0)) / 100.0 / 12.0));
        return 0.0;
    }
    const RECEIVER_COST: f64 = 0.06;
    let need = (f.balance.0 / (1.0 - RECEIVER_COST)).ceil();
    let bbls = f.bbls.clone();
    let mut gross = 0.0;
    let (mut taken, mut released, mut reo): (usize, usize, Vec<(String, f64)>) = (0, 0, Vec::new());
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
        let px = if bid { px } else { credit };
        gross += px;
        taken += 1;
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
        let r = |px: f64| super::insolvency::Reo { lender: lender.clone(), loan_basis: Some(min(mark, px)), reserve: 0.0, reo_loss: 0.0, share: None, kept: None };
        let buyer = super::insolvency::convey_foreclosed(s, p, &rec, px, bid, winner, &seller, mark, &r(px), None);
        if buyer.is_none() {
            // (a bidder that could not close paid nothing: the lender holds it for its claim, and so does the record)
            if bid {
                super::insolvency::convey_foreclosed(s, p, &rec, credit, false, None, &seller, mark, &r(credit), None);
                gross += credit - px;
                if let Some(e) = s.exits.last_mut() { (e.price, e.gain) = (JsNum(credit), JsNum(credit - e.basis.0)); }
            }
            reo.push((bbl.clone(), credit));
        }
    }
    let (balance, lender, recourse) = { let f = s.facility.as_ref().unwrap(); (f.balance.0, f.lender.clone(), f.recourse) };
    let costs = round(gross * RECEIVER_COST);
    let surplus = max(0.0, gross - costs - balance);
    if surplus > 0.0 {
        s.cash = JsNum(s.cash.0 + surplus);
        super::fund::log_books(s, "sold", surplus);
    }
    let short = max(0.0, balance - max(0.0, gross - costs));
    let text = format!("Receiver sale \u{b7} facility collateral \u{b7} {taken} building{} sold for ${}M against ${}M owed{}{}{}{}",
        if taken == 1 { "" } else { "s" }, fx(gross / 1e6, 1), fx(balance / 1e6, 1),
        if !reo.is_empty() { format!(" ({} to {lender} on its credit bid)", reo.len()) } else { String::new() },
        if surplus > 0.0 { format!(". Surplus to you {}.", money(surplus)) } else { ". No surplus.".into() },
        if released > 0 { format!(" Loan repaid and {released} building{} released to you.", if released == 1 { " is" } else { "s are" }) } else { String::new() },
        if short > 0.0 { if recourse { format!(" Full recourse: you owe the {} shortfall.", money(short)) } else { format!(" Non-recourse: the {} shortfall is {} loss.", money(short), super::takeprivate::poss(&lender)) } } else { String::new() });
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

/// facility.ts tickFacility: the cash the facility took this month
pub fn tick_facility(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> f64 {
    if s.facility.is_none() { return 0.0; }
    let q = s.month.0;
    let held: Vec<String> = s.facility.as_ref().unwrap().bbls.iter().filter(|b| s.holdings.get(b).is_some()).cloned().collect();
    fac(s).bbls = held;
    {
        let f = s.facility.as_ref().unwrap();
        if f.accelM.is_some() && f.accelWhy.is_none() && or(f.arrearsMs, 0.0) < 3.0 && f.noticedM.is_none() && q < f.maturityM.0 {
            let lender = f.lender.clone();
            let f = fac(s);
            f.accelM = None;
            f.sweep = Some(true);
            if f.breachedSince.is_none() { f.breachedSince = Some(JsNum(q)); }
            news(s, NewsItemKind::Info, format!("{lender} withdrew its acceleration of the facility. Payments are current. The cash sweep stays on until the covenants are met."));
        }
    }
    if s.facility.as_ref().unwrap().accelM.is_some() { return accelerate(s, dv, p, snap); }
    let short = short_index_of(&s.econ);
    let ir = s.econ.indexRate.0;
    let (interest, principal_wanted, pmt) = {
        let f = fac(s);
        if f.floating == Some(true) {
            if let Some(sp) = f.spread { f.ratePct = JsNum(fixed((if f.bench == Some(LoanBench::Short) { short } else { ir }) + sp.0, 2)); }
        }
        let (io, years_left) = super::signing::payment_window(q - 1.0, f.originM.0, f.ioUntilM.0, f.amortYears.0);
        f.monthlyPmt = JsNum(facility_pmt(f.balance.0, f.ratePct.0, max(0.0, f.ioUntilM.0 - (q - 1.0)), years_left));
        let interest = (f.balance.0 * f.ratePct.0) / 100.0 / 12.0;
        (interest, if io { 0.0 } else { max(0.0, min(f.balance.0, f.monthlyPmt.0 - interest)) }, f.monthlyPmt.0)
    };
    let funded = cr::fund_cash_need(s, dv, p, snap, pmt, true);
    let principal_pay = if pmt > 0.0 { round(principal_wanted * (funded / pmt)) } else { 0.0 };
    { let f = fac(s); f.balance = JsNum(max(0.0, f.balance.0 - principal_pay)); }
    let mut out = funded;
    let unpaid = max(0.0, pmt - funded);
    if unpaid > 0.0 {
        super::talklog::note_loan(s, super::talklog::POOL, "missed", None);
        let f = fac(s);
        f.balance = JsNum(round(f.balance.0 + min(unpaid, max(0.0, interest))));
        f.arrearsMs = Some(JsNum(or(f.arrearsMs, 0.0) + 1.0));
        let arrears = f.arrearsMs.unwrap().0;
        let (lender, n, rate) = (f.lender.clone(), f.bbls.len(), f.ratePct.0);
        if arrears >= 3.0 {
            if f.breachedSince.is_none() { f.breachedSince = Some(JsNum(q)); }
            f.sweep = Some(true);
            if arrears >= FACILITY_CURE_M && f.accelM.is_none() {
                f.accelM = Some(JsNum(q));
                f.accelWhy = Some(FacilityAccelWhy::Arrears);
                news(s, NewsItemKind::Warn, format!("{lender} accelerated the facility after {} months of missed payments. The full balance is due, secured by all {n} buildings.", crate::fmt::number_to_string(arrears)));
                return out;
            }
            if arrears == 3.0 {
                news(s, NewsItemKind::Warn, format!("Facility default · {lender}: 3 months of missed payments. Cash sweep on. At {} months the lender accelerates the loan.", crate::fmt::number_to_string(FACILITY_CURE_M)));
            }
        } else {
            news(s, NewsItemKind::Warn, format!("The facility payment came up {} short, month {} in arrears with {lender}. The shortfall is added to the balance at {}%. A third straight month puts all {n} buildings in default with a cash sweep.",
                dollars(unpaid), crate::fmt::number_to_string(arrears), fx(rate, 2)));
        }
    } else { fac(s).arrearsMs = Some(JsNum(0.0)); }

    let (value, noi, dscr, ltv) = facility_metrics(s, dv, p, snap);
    let (min_dscr, max_ltv, origin) = { let f = s.facility.as_ref().unwrap(); (f.minDSCR.0, f.maxLTV.0, f.originM.0) };
    let holiday = q < origin + 12.0;
    let d_low = dscr.is_some_and(|d| d < min_dscr);
    let l_high = ltv.is_some_and(|l| l > max_ltv);
    let mut breached = !holiday && (d_low || l_high);
    // as a building's loan is cured (playerloans.rs tick_loan): not where the player asked to be asked, only with the
    // money that passes the test, and never where the buildings earn nothing, which no paydown puts right
    let mut cash_short = None;
    if breached && s.noAutoCure != Some(true) && !(d_low && dscr.is_some_and(|d| d <= 0.0)) {
        let bal = s.facility.as_ref().unwrap().balance.0;
        let need = cure_of(s, value, noi, dscr, ltv);
        let have = cr::fundable_now(s, dv, p, snap, false);
        if need > 0.0 && have < need { cash_short = Some((need, have)); }
        else if need > 0.0 {
            let pay = cr::fund_cash_need(s, dv, p, snap, need, false);
            fac(s).balance = JsNum(bal - pay);
            log_principal_firm(s, -pay);
            super::talklog::note_loan(s, super::talklog::POOL, "paid", Some(pay));
            breached = false;
            let f = fac(s);
            f.breachedSince = None;
            f.sweep = None;
            let b = f.balance.0;
            if b <= 0.0 {
                s.facility = None;
                news(s, NewsItemKind::Deal, "Facility repaid in full. The buildings are free and clear.".into());
                return out;
            }
            news(s, NewsItemKind::Info, format!("Cured the facility covenant with a {} paydown. Balance ${}M.", money(pay), fx(b / 1e6, 1)));
        }
    }
    if breached {
        let f = s.facility.as_ref().unwrap();
        let lender = f.lender.clone();
        match f.breachedSince {
            None => {
                let f = fac(s);
                f.breachedSince = Some(JsNum(q));
                f.sweep = Some(true);
                super::talklog::note_loan(s, super::talklog::POOL, "swept", None);
                let what = match (d_low, dscr) {
                    (true, Some(d)) => format!("DSCR {}x, min {}x. ", fx(d, 2), fx(min_dscr, 2)),
                    _ => format!("LTV {}%, max {}%. ", fx(ltv.unwrap_or(0.0) * 100.0, 0), fx(max_ltv * 100.0, 0)),
                };
                let unpaid = cash_short.map_or(String::new(), |(need, have)| format!("The cure is {} and you have {} in cash, so nothing was paid. ", money(need), money(have)));
                news(s, NewsItemKind::Warn, format!("Facility covenant breach · {lender}: {what}{unpaid}Cash sweep on all pledged buildings until the covenants are met."));
            }
            Some(since) if q - since.0 == FACILITY_CURE_M => {
                news(s, NewsItemKind::Warn, format!("The facility has been in covenant breach for 1 year. {} cash sweep stays on. It will not accelerate while payments are current. Pay down or refinance to end the sweep.", super::takeprivate::poss(&lender)));
            }
            _ => {}
        }
    } else if s.facility.as_ref().unwrap().breachedSince.is_some() && or(s.facility.as_ref().unwrap().arrearsMs, 0.0) == 0.0 {
        let f = fac(s);
        f.breachedSince = None;
        let called = f.noticedM.is_some();
        if !called { f.sweep = None; }
        news(s, NewsItemKind::Deal, if called { "The facility meets its covenants. The balance is still past due and the cash sweep stays on.".into() } else { "The facility meets its covenants. Cash sweep lifted.".into() });
    }
    if s.facility.as_ref().unwrap().sweep == Some(true) && s.facility.as_ref().unwrap().balance.0 > 0.0 {
        let bbls = s.facility.as_ref().unwrap().bbls.clone();
        let mut pool_noi = 0.0;
        for b in &bbls {
            let Some(h) = s.holdings.get(b).cloned() else { continue };
            let noi_yr = match lots::resolve_rec(p, s, snap, b) { Some(rec) => cr::owned_holding_noi_yr_from_rec(s, &rec, &h), None => 0.0 };
            pool_noi += noi_yr / 12.0;
        }
        let surplus = max(0.0, (pool_noi - funded).floor());
        let skim = min(surplus, min(max(0.0, s.cash.0.floor()), s.facility.as_ref().unwrap().balance.0));
        if skim > 0.0 {
            s.cash = JsNum(s.cash.0 - skim);
            let f = fac(s);
            f.balance = JsNum(max(0.0, f.balance.0 - skim));
            log_principal_firm(s, -skim);
        }
    }
    let (mat, bal) = { let f = s.facility.as_ref().unwrap(); (f.maturityM.0, f.balance.0) };
    if q >= mat && bal > 0.0 {
        let (best, most) = renewal_market(s, dv, p, snap);
        let base = most.map_or(0.0, |x| x.base);
        // renewed only within the player's own limit on the rate, and once it is overdue only if he leaves defaults to his firm
        let over = best.as_ref().and_then(|(b, _, _)| over_roll_limit(s, b));
        let his = over.is_some() || (s.noAutoCure == Some(true) && s.facility.as_ref().unwrap().noticedM.is_some());
        let mut fee_short = 0.0;
        let mut roll: Option<(FQuote, f64)> = None;
        if let Some((b, rolled, wire)) = best.as_ref().filter(|_| !his) {
            let fees = facility_fees(*rolled, b.points);
            if *rolled > fees && (*wire <= 0.0 || cr::fundable_now(s, dv, p, snap, true) >= *wire) { roll = Some((b.clone(), *rolled)); }
            else if b.base >= bal { fee_short = *wire; }
        }
        if let Some((rn, rolled)) = roll {
            let was_called = s.facility.as_ref().unwrap().noticedM.is_some();
            let (spent, cash_out, old_bal, old_rate) = take_facility_roll(s, dv, p, snap, &rn, rolled);
            let fees = rolled - old_bal - cash_out + spent;
            if rolled != old_bal { log_principal_firm(s, rolled - old_bal); }
            out += fees;
            let mp = facility_pmt(rolled, rn.rate_pct, rn.io_m, rn.amort_years);
            let dscr_t = if mp * 12.0 > 0.0 { rn.noi / (mp * 12.0) } else { 0.0 };
            let (n, mat) = { let f = s.facility.as_ref().unwrap(); (f.bbls.len(), f.maturityM.0) };
            let gap = if rolled < old_bal { format!("You paid the other {} from cash and the line of credit. ", dollars(old_bal - rolled)) } else { String::new() };
            news(s, NewsItemKind::Deal, format!("Facility renewed · {} · {} on {n} buildings at {}%, {} yr (was {}%), {} of fees and points{}. {}/mo, DSCR {}x, min {}x, due {}. {gap}{}",
                rn.lender, dollars(rolled), fx(rn.rate_pct, 2), crate::fmt::number_to_string(round(rn.term_m / 12.0)), fx(old_rate, 2), dollars(fees),
                if spent > 0.0 { "" } else { " added to the loan" }, dollars(mp), fx(dscr_t, 2), fx(rn.min_dscr, 2), month_label(mat),
                if was_called { "No longer past due, cash sweep lifted." } else { "" }));
            return out;
        }
        if !his && cr::fundable_now(s, dv, p, snap, true) >= bal {
            let paid = cr::fund_cash_need(s, dv, p, snap, bal, true);
            log_principal_firm(s, -paid);
            s.facility = None;
            news(s, NewsItemKind::Deal, format!("Facility matured with no refinancing. {} repaid from cash and the line of credit. The buildings are free and clear.", dollars(bal)));
            return out;
        }
        let gap = max(0.0, bal - base);
        let (noticed, lender, n) = { let f = s.facility.as_ref().unwrap(); (f.noticedM, f.lender.clone(), f.bbls.len()) };
        match noticed {
            None => {
                let f = fac(s);
                f.noticedM = Some(JsNum(q));
                f.sweep = Some(true);
                let why = if let (Some((jump, limit)), Some((b, _, _))) = (over, &best) {
                    format!("the best quote is {} at {}%{}, {} points above the current rate and over your limit of {}. ", b.lender, fx(b.rate_pct, 2), if b.floating { " floating" } else { "" }, fx(jump / 100.0, 2), fx(limit / 100.0, 2))
                } else if fee_short > 0.0 {
                    format!("{} would renew, but its fees run {} over loan proceeds and you cannot fund them. ", best.as_ref().map_or("a lender", |b| b.0.lender), dollars(fee_short))
                } else if base > 0.0 { format!("refinancing proceeds {}, {} short. ", dollars(base), dollars(gap)) } else { "no lender is quoting. ".into() };
                news(s, NewsItemKind::Warn, format!("Facility matured · {} outstanding, not renewed: {why}{lender} demands the whole balance. Cash sweep on. You have {} months to refinance, {} or sell buildings. After that a receiver sells all {n}{}.",
                    dollars(bal), crate::fmt::number_to_string(FACILITY_CURE_M), if base > 0.0 && base < bal { format!("pay it down below {}", dollars(base)) } else { "repay it".into() }, if s.facility.as_ref().unwrap().recourse { ", and you owe any shortfall" } else { "" }));
            }
            Some(nm) if q - nm.0 >= FACILITY_CURE_M => {
                let f = fac(s);
                f.accelM = Some(JsNum(q));
                f.accelWhy = Some(FacilityAccelWhy::Maturity);
                news(s, NewsItemKind::Warn, format!("Facility accelerated · {lender} · {} still owed {} months past maturity{}. A receiver will sell all {n} buildings unless you repay or refinance.",
                    dollars(bal), crate::fmt::number_to_string(FACILITY_CURE_M), if base > 0.0 { format!(" (refinancing proceeds {})", dollars(base)) } else { ", no lender quoting".into() }));
                return out;
            }
            _ => {}
        }
    }
    out
}
/// types.ts logPrincipal with no deed named
fn log_principal_firm(s: &mut GameState, delta: f64) {
    if delta != 0.0 && delta.is_finite() { super::fund::log_books(s, "borrowed", delta); }
}

//! The player's refinance card, its numbers (debt.ts `refiQuotes`): every sheet's quote on the
//! deed's collateral (`debtCollateral`), cut for the roll, at the coupon the other offers hold it
//! to (`playerRate`), refused where it would close the same loan again (`noOpRefi` with
//! `refiCost`), and what may be written at all; the payoff includes a pledged deed's release
//! (facility.ts `allocatedAmount`, `releaseCost`). The card's words are not ported.
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::balloon::{self, Collateral};
use super::facility::prepay_penalty;
use super::liquid::Purse;
use super::lots::{self, TownSnap};
use super::networth;
use super::playerquote as pq;
use super::pricing::short_index_of;
use super::quote::{self as qt, Contest, Product};
use super::streetmonth::DeskViews;
use super::tables as T;
use super::credit as cr;

const BALLOON_NOTICE_M: f64 = 12.0;
const REFI_FEE: f64 = 0.01;
const RELEASE_PREMIUM: f64 = 1.15;
const FACILITY_MIN_ASSETS: usize = 2;

/// facility.ts allocatedAmount
pub(crate) fn allocated_amount(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> f64 {
    let Some(f) = s.facility.as_ref().filter(|f| f.bbls.iter().any(|b| b == bbl)) else { return 0.0 };
    let (bbls, bal) = (f.bbls.clone(), f.balance.0);
    let (mut tot, mut mine) = (0.0, 0.0);
    for b in &bbls {
        let Some(h) = s.holdings.get(b).cloned() else { continue };
        if lots::resolve_rec(p, s, snap, b).is_none() { continue; }
        let v = cr::owned_holding_value(s, dv, p, snap, &h);
        tot += v;
        if b == bbl { mine = v; }
    }
    if tot > 0.0 { round(bal * (mine / tot)) } else { 0.0 }
}
/// What it takes to have a building out of the portfolio loan: what comes off the balance, what paying that early costs on
/// top, and whether the whole loan goes with it.
#[derive(Clone, Copy, Debug, Default)]
pub struct Release { pub principal: f64, pub penalty: f64, pub unwind: bool }
impl Release { pub fn total(&self) -> f64 { self.principal + self.penalty } }
/// facility.ts releaseCost: the greater of its share of the loan with a premium and the paydown that leaves the loan's debt
/// yield where it was, so the building that earns the most cannot go and leave the lender the empty ones; never over the
/// balance. The prepayment charge is on what is paid. A loan agreement with both tests, and the charge on a release:
/// https://www.sec.gov/Archives/edgar/data/1526113/000152611317000017/gnlexhibit105-loanagreement.htm
pub fn release_cost(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> Release {
    let Some(f) = s.facility.clone().filter(|f| f.bbls.iter().any(|b| b == bbl)) else { return Release::default() };
    let share = round(allocated_amount(s, dv, p, snap, bbl) * RELEASE_PREMIUM);
    let (mut all, mut mine) = (0.0, 0.0);
    for b in &f.bbls {
        let (Some(rec), Some(h)) = (lots::resolve_rec(p, s, snap, b), s.holdings.get(b)) else { continue };
        let noi = cr::covenant_noi_yr(s, &rec, h);
        all += noi;
        if b == bbl { mine = noi; }
    }
    let yields = if all > 0.0 { round(f.balance.0 * mine / all) } else { 0.0 };
    let principal = min(f.balance.0, max(share, yields));
    Release { principal, penalty: super::facility::pool_penalty(&f, principal, s.month.0, &s.econ), unwind: false }
}
/// debt.ts refiFacilityRelease: the same where the building is to have a loan of its own, or the whole loan where too few
/// buildings would be left behind it
pub fn release(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> Option<Release> {
    let f = s.facility.as_ref().filter(|f| f.bbls.iter().any(|b| b == bbl))?;
    if f.bbls.len() > FACILITY_MIN_ASSETS { return Some(release_cost(s, dv, p, snap, bbl)); }
    let (principal, penalty) = super::facility::pool_due(f, s.month.0, &s.econ);
    Some(Release { principal, penalty, unwind: true })
}
/// The building leaves the pool: its release comes off the balance (what was missed first), and the loan goes with the last dollar.
pub fn let_go(s: &mut GameState, bbl: &str, paid: f64) {
    let Some(f) = s.facility.as_mut() else { return };
    let late = min(paid, super::facility::behind(f));
    super::facility::pay_behind(f, late);
    f.balance = JsNum(max(0.0, f.balance.0 - (paid - late)));
    f.bbls.retain(|b| b != bbl);
    let caught_up = late > 0.0 && !(super::facility::behind(f) > 0.0);
    if f.balance.0 <= 0.0 { super::facility::cured(s); s.facility = None; return; }
    if caught_up { super::facility::current_again(s); }
    super::facility::recast(s);
}
/// debt.ts refiCost: (every cost, of which what the old loans charge to be paid off). The 1% is what closing the new loan
/// costs, so it is on what that lender writes, as it is on a competitor's loan (rivaldebt.rs product_cost).
pub fn refi_cost(s: &GameState, h: &Holding, pr: &Product, principal: f64) -> (f64, f64) {
    let mezz = h.mezz.as_ref().and_then(|m| m.val());
    let month = s.month.0;
    let penalty = h.loan.val().map_or(0.0, |l| prepay_penalty(l, l.balance.0, month, &s.econ)) + mezz.map_or(0.0, |m| prepay_penalty(m, m.balance.0, month, &s.econ)) + super::facility::file_due_on(h);
    let points = round(principal * T::get(T::PRODUCT_POINTS, pr.id).unwrap_or(0.0));
    let cap = super::ratecap::on_new(&s.econ, pr, principal);
    (round(principal * REFI_FEE) + points + penalty + cap, penalty)
}
/// You at a refinancing's closing table (liquid.rs): it takes the loans it pays off and what they charge for it, a pledged
/// building's release, and the 1%. `loan`: the one you are after.
pub fn purse(s: &GameState, h: &Holding, release: f64, held: f64, pr: &Product, principal: f64, loan: f64) -> Purse {
    let owed = h.loan.val().map_or(0.0, |l| l.balance.0) + h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0);
    Purse { held, uses: owed + release + refi_cost(s, h, pr, principal).1 + round(principal * REFI_FEE), loan }
}
/// debt.ts noOpRefi: is this the same loan again
fn no_op_refi(s: &GameState, h: &Holding, pledged: bool, pr: &Product, principal: f64, rate_pct: f64) -> bool {
    no_op_refi_why(s, h, pledged, pr, principal, rate_pct).is_some()
}
/// debt.ts noOpRefi, with the desk's words
pub fn no_op_refi_why(s: &GameState, h: &Holding, pledged: bool, pr: &Product, principal: f64, rate_pct: f64) -> Option<String> {
    let loan = h.loan.val()?;
    if loan.product != pr.id { return None; }
    if loan.holder.as_deref().is_some_and(|x| !x.is_empty() && x != pr.lender) { return None; }
    if h.mezz.as_ref().and_then(|m| m.val()).is_some_and(|m| m.balance.0 > 0.0) { return None; }
    if pledged { return None; }
    let month = s.month.0;
    if loan.maturityM.0 - month <= BALLOON_NOTICE_M { return None; }
    if month + pr.term_m - loan.maturityM.0 >= BALLOON_NOTICE_M { return None; }
    let (fee, penalty) = refi_cost(s, h, pr, principal);
    if (principal - loan.balance.0).abs() > fee { return None; }
    let cut = if pr.floating && loan.bench != Some(LoanBench::Long) { loan.spread.0 - fixed(rate_pct - short_index_of(&s.econ), 2) } else { loan.ratePct.0 - rate_pct };
    let saving = (cut / 100.0) * principal * (max(0.0, loan.maturityM.0 - month) / 12.0);
    if saving > fee { return None; }
    let m = super::demand::money;
    let age = month - loan.originM.0;
    let ago = if age <= 0.0 { "this month".to_string() } else { format!("{} month{} ago", crate::fmt::number_to_string(age), if age == 1.0 { "" } else { "s" }) };
    Some(format!("Nothing to refinance: {} closed this loan {} and today's quote is nearly the same, {} against {}, {}% against {}%. Costs of {}{} exceed the savings. This lender renews in the last {} months before maturity.",
        pr.lender, ago, m(principal), m(loan.balance.0), crate::fmt::to_fixed(rate_pct, 2), crate::fmt::to_fixed(loan.ratePct.0, 2), m(fee),
        if penalty > 0.0 { format!(" ({} of it {})", m(penalty), super::facility::charge_words(penalty, super::facility::file_due_on(h))) } else { String::new() }, crate::fmt::number_to_string(BALLOON_NOTICE_M)))
}
fn collateral_for(pr: &Product, c: &Collateral) -> f64 {
    match c.cost_cap { Some(cap) if qt::loss_class_of(pr) != "junior" => min(c.value, cap), _ => c.value }
}

/// One sheet on the card: what it lends, at what (the sheet's own coupon too), and whether it is on offer.
pub struct RefiQuote { pub id: &'static str, pub max_proceeds: f64, pub rate_pct: f64, pub sheet_pct: f64, pub available: bool }
/// debt.ts refiQuotes: (the sheets, the value, the payoff)
pub fn refi_quotes(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> (Vec<RefiQuote>, f64, f64) {
    sheets(s, dv, p, snap, bbl, &mut None, None)
}

/// The private lender needs only the proceeds of competing loans. Matching
/// rates matters here only for a possible no-op refinance of the same product.
/// A matched rate on the player's own quote card is always computed in full.
pub(super) fn competing_proceeds(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap,
    bbl: &str, guarantor: &mut Option<f64>, wanted: fn(&str) -> bool) -> (Vec<(&'static str, f64, bool)>, f64, f64) {
    let (quotes, value, payoff) = sheets(s, dv, p, snap, bbl, guarantor, Some(wanted));
    (quotes.into_iter().map(|q| (q.id, q.max_proceeds, q.available)).collect(), value, payoff)
}

fn sheets(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap,
    bbl: &str, worth: &mut Option<f64>, wanted: Option<fn(&str) -> bool>) -> (Vec<RefiQuote>, f64, f64) {
    let Some(h) = s.holdings.get(bbl).cloned() else { return (Vec::new(), 0.0, 0.0) };
    let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { return (Vec::new(), 0.0, 0.0) };
    let coll = balloon::debt_collateral(s, dv, p, snap, &h, &rec);
    let rel = release(s, dv, p, snap, bbl);
    let guarantor = *worth.get_or_insert_with(|| networth::net_worth(s, dv, p, snap));
    debug_assert_eq!(guarantor.to_bits(), networth::net_worth(s, dv, p, snap).to_bits());
    let cond = Some(h.condition.as_str());
    let klass = Some(coll.quote_class.as_str());
    let read = qt::Reading { condition: cond, cheap: balloon::cheap(&rec), kept: coll.hair };
    let held = super::credit::fundable_on(s, dv, p, snap, true, bbl);
    let owed = super::playerloans::owed_on(s, &h);
    let old = owed.as_ref().map(|o| (o.0.as_str(), o.1, o.2));
    let mut out = Vec::new();
    for pr in qt::products() {
        if wanted.is_some_and(|want| !want(pr.id)) { continue; }
        let basis = collateral_for(&pr, &coll);
        let rq = pq::quote_over(s, &pr, basis, coll.noi, klass, coll.stab, cond, Some(guarantor), Some(coll.value), old);
        let raw = (rq.principal, rq.rate_pct);
        let sheet = raw.1;
        let sized = round(raw.0 * coll.hair);
        let purse = Some(purse(s, &h, rel.map_or(0.0, |r| r.total()), held, &pr, sized, f64::INFINITY));
        let principal = super::liquid::writes(&s.econ, &pr, sized, sheet, purse).0;
        let mut rate = sheet;
        if principal > 0.0 && (wanted.is_none() || h.loan.val().is_some_and(|l| l.product == pr.id)) {
            let offers: Vec<Contest> = balloon::player_offers(s, &pr, basis, coll.noi, read, klass, coll.stab, Some(guarantor), purse, Some(coll.value), old, principal);
            let won = Contest { lender: pr.lender, product: pr.id, rate_pct: sheet, principal, room: None, over: qt::over_usual(s, &pr, sheet, principal, basis, klass).all() };
            rate = qt::matched_rate(s, &won, &offers, principal, basis, klass);
        }
        let noop = principal > 0.0 && no_op_refi(s, &h, rel.is_some(), &pr, principal, rate);
        let available = if !pq::product_open(s, &pr) || !qt::window_open(s, &pr) { false }
            else if !read.taken(&pr) { false }
            else if pr.mezz || noop { false }
            else if !qt::on_income(&pr) { coll.vacant_dirt }
            else { !coll.vacant_dirt && principal > 0.0 };
        out.push(RefiQuote { id: pr.id, max_proceeds: principal, rate_pct: rate, sheet_pct: sheet, available });
    }
    let payoff = h.loan.val().map_or(0.0, |l| l.balance.0) + h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0) + rel.map_or(0.0, |r| r.total());
    (out, coll.value, payoff)
}

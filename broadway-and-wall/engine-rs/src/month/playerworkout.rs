//! The player's default files, a month of each (workout.ts `tickWorkouts`): a matured note's
//! file turned to a balloon file, a covenant file closed once the loan performs, the funded
//! auto-cure (`autoCureIfFunded`, `applyCurePayment`, `refreshCureAmount`), an extension run
//! out, keeping the file current at the default rate (`servicing`), the holdover year
//! (`holdoverDecision`: the desk extends or files, `workoutMood`), the notice clock and
//! its filing, and a filing pulled back while the coupon clears; `reinstateFundedForeclosures`.
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum, Nullable};
use super::credit as cr;
use super::demand::money;
use super::econ::month_label;
use super::lots::{self, TownSnap};
use super::playerloans::{self as pl, balloon_cure, log_principal};
use super::streetmonth::DeskViews;
use super::workout as wo;
use super::{fund, rivaldebt, signing};

/// workout.ts NOTICE_M, FORECLOSE_M
const NOTICE_M: f64 = 6.0;
const FORECLOSE_M: f64 = 14.0;

fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
/// 0.0025 as "0.25", 0.03 as "3"
fn pct2(x: f64) -> String { crate::fmt::number_to_string(fixed(x * 100.0, 2)) }
fn or(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn wk<'a>(s: &'a GameState, bbl: &str) -> Option<&'a Workout> { s.workouts.as_ref().and_then(|w| w.get(bbl)) }
fn wkm<'a>(s: &'a mut GameState, bbl: &str) -> &'a mut Workout { s.workouts.as_mut().unwrap().get_mut(bbl).unwrap() }
fn drop_file(s: &mut GameState, bbl: &str) { if let Some(w) = s.workouts.as_mut() { w.remove(bbl); } pl::sync_file_due(s, bbl); }
fn mezz_val(h: &Holding) -> Option<&Loan> { h.mezz.as_ref().and_then(|m| m.val()) }
/// fileLoan: the junior's note on a mezz file, the senior's otherwise
fn file_loan<'a>(h: Option<&'a Holding>, w: &Workout) -> Option<&'a Loan> {
    let h = h?;
    if w.junior == Some(true) { mezz_val(h) } else { h.loan.val() }
}
fn file_loan_mut<'a>(s: &'a mut GameState, bbl: &str, junior: bool) -> &'a mut Loan {
    let h = s.holdings.get_mut(bbl).unwrap();
    if junior { h.mezz.as_mut().unwrap().val_mut().unwrap() } else { h.loan.val_mut().unwrap() }
}
fn fl(s: &GameState, bbl: &str) -> Option<Loan> { let w = wk(s, bbl)?; file_loan(s.holdings.get(bbl), w).cloned() }
/// types.ts nextJulyAfter
pub fn next_july_after(m: f64, min_gap: f64) -> f64 {
    let earliest = m + min_gap;
    let into = ((earliest % 12.0) + 12.0) % 12.0;
    if into <= 6.0 { earliest + (6.0 - into) } else { earliest + (18.0 - into) }
}

/// An extension's higher rate. A floating coupon is set again every month from its benchmark and its spread, so the
/// step goes on the spread: put on the coupon alone it was gone by the next payment.
fn step_up_rate(l: &mut Loan, points: f64) {
    if super::balloon::floats(l) { l.spread = JsNum(fixed(l.spread.0 + points, 2)); }
    l.ratePct = JsNum(fixed(l.ratePct.0 + points, 2));
}

/// workout.ts couponFundable
pub fn coupon_fundable(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str, pmt: f64) -> bool {
    cr::fundable_on(s, dv, p, snap, true, bbl) >= pmt
}

/// workout.ts workoutMood: (willExtend, why, feePct, bumpPct, paydownPct)
pub struct Mood { pub will_extend: bool, pub why: String, pub fee_pct: f64, pub bump_pct: f64, pub paydown_pct: f64 }
pub fn workout_mood(s: &GameState, lender: &str, bbl: Option<&str>) -> Mood {
    let l = s.lenders.as_deref().unwrap_or(&[]).iter().find(|x| x.name == lender);
    let w_here = bbl.and_then(|b| wk(s, b));
    let h_here = bbl.and_then(|b| s.holdings.get(b));
    let loan_here = match (w_here, h_here) {
        (Some(w), Some(h)) if w.junior == Some(true) && mezz_val(h).is_some() => mezz_val(h),
        (_, Some(h)) => h.loan.val(),
        _ => None,
    };
    let buyer = s.lenders.as_deref().unwrap_or(&[]).iter().any(|x| x.name == lender && x.kind == LenderKind::Fund) || s.rivals.iter().any(|r| r.name == lender);
    let bought = buyer && match bbl {
        Some(_) => loan_here.is_some_and(|ln| ln.holder.as_deref() == Some(lender) && pl::product_lender(&ln.product) != lender),
        None => s.holdings.0.iter().any(|(_, h)| h.loan.val().is_some_and(|ln| ln.holder.as_deref() == Some(lender))),
    };
    if bought {
        return Mood { will_extend: false, fee_pct: 0.0, bump_pct: 0.0, paydown_pct: 0.0, why: format!("{lender} bought this loan at a discount to own the building. No extension.") };
    }
    let Some(l) = l else {
        return Mood { will_extend: false, fee_pct: 0.0, bump_pct: 0.0, paydown_pct: 0.0, why: "No lender left to ask.".into() };
    };
    let (healthy, stretched) = wo::desk_condition(l);
    let h = h_here;
    let last = h.and_then(|h| h.hist.as_ref()).and_then(|v| v.last());
    let junior = w_here.is_some_and(|w| w.junior == Some(true));
    let stack = h.and_then(|h| h.loan.val()).map_or(0.0, |ln| ln.balance.0 * ln.ratePct.0 / 100.0)
        + if junior { h.and_then(mezz_val).map_or(0.0, |m| m.balance.0 * m.ratePct.0 / 100.0) } else { 0.0 };
    let has_note = h.is_some_and(|h| h.loan.val().is_some() || (junior && mezz_val(h).is_some()));
    let perf = if has_note { last.map(|v| (v.get(3).map_or(f64::NAN, |x| x.0), stack)) } else { None };
    let will_extend = wo::desk_will_extend(s, lender, perf);
    let t = wo::ext_terms_of(s, lender);
    let short_coupon = perf.is_some_and(|(n, i)| !(n >= i));
    let why = if short_coupon {
        let (n, i) = perf.unwrap();
        format!("NOI of {}/yr does not cover interest of {}. The lender will not extend a loan that is not covering interest.", money(n), money(i))
    } else if l.failedM.is_some() {
        format!("{lender} has failed. Its receiver leaves loans current on interest in place, with no fee or paydown.")
    } else if l.kind == LenderKind::Conduit {
        if will_extend { "The CMBS special servicer will extend for fees and a paydown.".into() }
        else { "The CMBS special servicer wants a resolution and will not extend.".into() }
    } else if l.kind == LenderKind::Fund {
        if will_extend { format!("{lender} will extend with no paydown, at a debt fund's fee and rate.") } else { format!("{lender} is short of capital and will not extend.") }
    } else if healthy { format!("{lender} is well capitalized and wants performing loans.") }
    else if l.kind == LenderKind::Bank { format!("{lender} is short of capital. Calling the loan would book a loss, so it will give more time.") }
    else if stretched {
        format!("{lender} is stretched, with {}% of its loans delinquent, but has the capital to carry the loan.", crate::fmt::to_fixed(l.delinquent.0 * 100.0, 1))
    } else { format!("{lender} is short of capital and cannot carry a nonperforming loan.") };
    Mood { will_extend, why, fee_pct: t[0], bump_pct: t[1], paydown_pct: t[2] }
}

/// workout.ts refreshCureAmount
pub(crate) fn refresh_cure_amount(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) {
    let rec = lots::resolve_rec(p, s, snap, bbl);
    let Some(w) = wk(s, bbl).cloned() else { return };
    let h = s.holdings.get(bbl).cloned();
    if let (true, Some(m), Some(_)) = (w.junior == Some(true), h.as_ref().and_then(mezz_val), rec.as_ref()) {
        let cure = if w.cause == WorkoutCause::Balloon { balloon_cure(m.balance.0, w.accrued) } else {
            let coupon = if truthy(m.monthlyPmt.0) { m.monthlyPmt.0 } else { (m.balance.0 * m.ratePct.0 / 100.0 / 12.0).ceil() };
            // (an older save's file has no count of what was missed)
            round(m.pastDue.map_or(coupon * max(3.0, or(m.arrearsMs, 3.0)), |v| v.0) + or(w.accrued, 0.0))
        };
        wkm(s, bbl).cure = JsNum(cure);
        pl::sync_file_due(s, bbl);
        return;
    }
    let (Some(h), Some(rec)) = (h, rec) else { return };
    let Some(ln) = h.loan.val() else { return };
    let cure = match w.cause {
        WorkoutCause::Covenant => pl::covenant_cure(s, dv, &rec, &h),
        WorkoutCause::Balloon => balloon_cure(ln.balance.0, w.accrued),
        WorkoutCause::Arrears => round(or(ln.pastDue, 0.0) + or(w.accrued, 0.0)),
    };
    wkm(s, bbl).cure = JsNum(cure);
    pl::sync_file_due(s, bbl);
}

/// workout.ts applyCurePayment
fn apply_cure_payment(s: &mut GameState, bbl: &str, paid: f64, addr: &str) {
    let w = wk(s, bbl).unwrap().clone();
    let junior = w.junior == Some(true);
    let l = fl(s, bbl);
    if let Some(l) = &l {
        if l.dflt == Some(true) {
            let mut d = l.dflt;
            let r = rivaldebt::note_resolved(s, s.creditRec.clone(), &mut d, l.balance.0, 0.0, true);
            s.creditRec = r;
            file_loan_mut(s, bbl, junior).dflt = d;
        }
    }
    let has_senior = s.holdings.get(bbl).unwrap().loan.val().is_some();
    if w.cause == WorkoutCause::Covenant && has_senior && !junior {
        // the missed payments first, which are debt service, then the paydown
        let behind = min(paid, l.as_ref().map_or(0.0, |l| or(l.pastDue, 0.0)));
        if behind > 0.0 { fund::log_books_deed(s, "debtSvc", behind, bbl, false); }
        log_principal(s, -(paid - behind), bbl);
    }
    else if let (WorkoutCause::Balloon, Some(l)) = (w.cause, &l) {
        let principal = min(paid, max(0.0, l.balance.0));
        log_principal(s, -principal, bbl);
        if paid - principal > 0.0 { fund::log_books_deed(s, "debtSvc", paid - principal, bbl, false); }
    } else { fund::log_books_deed(s, "debtSvc", paid, bbl, false); }
    let mezz_retired = w.cause == WorkoutCause::Balloon && junior;
    let month = s.month.0;
    let h = s.holdings.get_mut(bbl).unwrap();
    if w.cause == WorkoutCause::Balloon {
        if junior { h.mezz = Some(Nullable::Null); } else { h.loan = Nullable::Null; }
    } else if w.cause == WorkoutCause::Covenant && h.loan.val().is_some() {
        let ln = h.loan.val_mut().unwrap();
        ln.balance = JsNum(max(0.0, ln.balance.0 - paid));
        ln.pastDue = None;
        if ln.balance.0 < 1.0 { h.loan = Nullable::Null; } else {
            signing::recast_payment(ln, month);
            ln.sweep = false; ln.cleanQs = JsNum(0.0); ln.breachMs = Some(JsNum(0.0)); ln.arrearsMs = Some(JsNum(0.0)); ln.dscrFail = None;
        }
    } else if let (true, Some(Nullable::Val(m))) = (junior, h.mezz.as_mut()) {
        pl::pay_past_due(m, paid);
        m.arrearsMs = Some(JsNum(0.0));
    } else if let Some(ln) = h.loan.val_mut() {
        pl::pay_past_due(ln, paid);
        signing::recast_payment(ln, month);
        ln.sweep = false; ln.cleanQs = JsNum(0.0); ln.breachMs = Some(JsNum(0.0)); ln.arrearsMs = Some(JsNum(0.0));
    }
    drop_file(s, bbl);
    news(s, NewsItemKind::Deal, if mezz_retired { format!("Mezzanine loan on {addr} repaid in full: {} to {}. First mortgage unchanged.", money(paid), w.lender) }
        else if w.cause == WorkoutCause::Balloon { format!("Loan repaid in full: {} to {}. {addr} is free and clear.", money(paid), w.lender) }
        else { format!("Default cured at {addr}: {} to {}. The loan is current.", money(paid), w.lender) });
}

/// workout.ts autoCureIfFunded: true if the file closed. Never for a player who asked to be asked (noAutoCure): the
/// file's price is kept current for him, and paying it is his to do. A first loan past its date is settled as on the
/// day it came due, so the whole balance leaves the player's cash only where no new loan is to be had.
fn auto_cure_if_funded(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> bool {
    let rec = lots::resolve_rec(p, s, snap, bbl);
    let (Some(l), Some(rec)) = (fl(s, bbl), rec) else { return false };
    refresh_cure_amount(s, dv, p, snap, bbl);
    if s.noAutoCure == Some(true) { return false; }
    let w = wk(s, bbl).unwrap();
    let cure = w.cure.0;
    // a loan that passes its tests again waits out its clean quarters like any other, and one that no paydown short of the
    // whole loan would cure is the player's to pay (playerloans.rs tick_loan)
    if w.cause == WorkoutCause::Covenant && (cure <= 0.0 || s.holdings.get(bbl).is_some_and(|h| pl::earns_nothing(s, &rec, h))) { return false; }
    if w.cause == WorkoutCause::Balloon && w.junior != Some(true) {
        if pl::settle_maturity(s, dv, p, snap, &rec, bbl, max(0.0, cure - l.balance.0)).is_some() { return false; }
        if l.dflt == Some(true) {
            let mut d = l.dflt;
            let r = rivaldebt::note_resolved(s, s.creditRec.clone(), &mut d, l.balance.0, 0.0, true);
            s.creditRec = r;
        }
        drop_file(s, bbl);
        return true;
    }
    // MISSED PAYMENTS ARE NO EXCEPTION. They were made up whatever the building was worth, so a firm's last $316K went on a
    // loan without recourse $648K over its building, which the setting says it never does. They are the player's to pay.
    let h = s.holdings.get(bbl).unwrap().clone();
    if pl::over_worth(s, dv, &rec, &h).is_some() { return false; }
    if cr::fundable_on(s, dv, p, snap, true, bbl) < cure { return false; }
    let paid = cr::pay_on(s, dv, p, snap, cure, true, bbl);
    if paid < cure { return false; }
    apply_cure_payment(s, bbl, paid, &rec.address);
    true
}

/// workout.ts holdoverDecision: a year past maturity, the desk extends (twice in a loan's life at most, workout.rs may_extend) or files
fn holdover_decision(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str, addr: &str) {
    let Some(l) = fl(s, bbl) else { return };
    let w = wk(s, bbl).unwrap().clone();
    let junior = w.junior == Some(true);
    let mood = workout_mood(s, &w.lender, Some(bbl));
    let already = !wo::may_extend(l.extensions);
    let (fee, _, down) = wo::ext_due(s, &w.lender, l.balance.0);
    let no_down = cr::fundable_on(s, dv, p, snap, true, bbl) < down;
    if mood.will_extend && !already && !no_down {
        let paid = pay_extension(s, dv, p, snap, bbl, fee, down);
        let ext = super::tables::EXTENSION_M;
        let month = s.month.0;
        let (mat, rate) = {
            let ln = file_loan_mut(s, bbl, junior);
            ln.balance = JsNum(max(0.0, ln.balance.0 - down) + (fee - paid));
            ln.principal = JsNum(max(ln.principal.0, ln.balance.0));
            step_up_rate(ln, mood.bump_pct);
            ln.maturityM = JsNum(month + ext);
            ln.sweep = true;
            ln.extensions = Some(JsNum(or(ln.extensions, 0.0) + 1.0));
            signing::recast_payment(ln, month);
            (ln.maturityM.0, ln.ratePct.0)
        };
        let wm = wkm(s, bbl);
        wm.stage = WorkoutStage::Forbearance;
        // (an auction it had filed for is off: the old date stood in Open items as the month this one was due)
        (wm.saleM, wm.wasSaleM) = (None, None);
        wm.decideM = JsNum(mat);
        wm.asks = JsNum(max(wm.asks.0, 1.0));
        wm.servicedMs = Some(JsNum(0.0));
        wm.servicing = Some(false);
        news(s, NewsItemKind::Info, format!("{} extended the loan on {addr} to {}, a year past maturity: {} fee{}{}, rate to {}%, cash sweep on. {}",
            w.lender, month_label(mat), money(fee), fee_words(fee, paid), if down > 0.0 { format!(", {} paydown", money(down)) } else { String::new() }, crate::fmt::to_fixed(rate, 2),
            if wo::may_extend(l.extensions.map(|n| JsNum(n.0 + 1.0)).or(Some(JsNum(1.0)))) { "One extension remains." } else { "No further extensions." }));
        return;
    }
    let sale = next_july_after(s.month.0, FORECLOSE_M);
    let wm = wkm(s, bbl);
    wm.stage = WorkoutStage::Foreclosure;
    wm.saleM = Some(JsNum(sale));
    wm.decideM = JsNum(sale);
    news(s, NewsItemKind::Warn, format!("{} filed to foreclose on {addr}. The loan is a year past maturity. {} Auction {}. Pay it off, refinance or give a deed in lieu before then.",
        w.lender, if already { "Both extensions are used.".to_string() }
            else if mood.will_extend { format!("An extension requires a {} paydown, more than you have.", money(down)) } else { mood.why }, month_label(sale)));
}
/// An extension's paydown and fee from cash, then the line: what of the fee was paid (the rest goes on the loan).
#[allow(clippy::too_many_arguments)]
fn pay_extension(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str, fee: f64, down: f64) -> f64 {
    let have = cr::fundable_on(s, dv, p, snap, true, bbl);
    let paid = cr::pay_on(s, dv, p, snap, min(down + fee, max(down, have)), true, bbl);
    log_principal(s, -down, bbl);
    let fee_paid = max(0.0, paid - down);
    if fee_paid > 0.0 { fund::log_books_deed(s, "debtSvc", fee_paid, bbl, false); }
    fee_paid
}
fn fee_words(fee: f64, paid: f64) -> String {
    if paid >= fee { String::new() } else if paid > 0.0 { format!(" ({} added to the loan)", money(fee - paid)) } else { " added to the loan".into() }
}
/// workout.ts holdoverSpentOnFiling
fn holdover_spent_on_filing(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str, addr: &str) -> bool {
    let Some(l) = fl(s, bbl) else { return false };
    let w = wk(s, bbl).unwrap();
    if w.cause != WorkoutCause::Balloon || s.month.0 - l.maturityM.0 < 12.0 { return false; }
    let lender = w.lender.clone();
    let down = wo::ext_due(s, &lender, l.balance.0).2;
    if wo::may_extend(l.extensions) && workout_mood(s, &lender, Some(bbl)).will_extend && cr::fundable_on(s, dv, p, snap, true, bbl) >= down { holdover_decision(s, dv, p, snap, bbl, addr); }
    true
}

/// THE MONTH THIS FILE COMES TO A HEAD AS THINGS STAND, the one date every page and Open items show: the auction once it is
/// filed, the end of an extension, else the first month the lender can file. A borrower who can make the payment is waited
/// for, on a loan past its date for a year (`tick_workouts`), and otherwise with no date (None). `pays`: he can.
pub struct Head { pub m: Option<f64>, pub pays: bool }
pub fn comes_to_a_head(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> Option<Head> {
    let w = wk(s, bbl)?.clone();
    let l = fl(s, bbl)?;
    let pays = coupon_fundable(s, dv, p, snap, bbl, l.monthlyPmt.0);
    let next = s.month.0 + 1.0;
    let year = (w.cause == WorkoutCause::Balloon).then_some(max(next, l.maturityM.0 + 12.0));
    let m = match w.stage {
        WorkoutStage::Foreclosure => Some(w.saleM.unwrap_or(w.decideM).0),
        WorkoutStage::Forbearance => Some(w.decideM.0),
        WorkoutStage::Notice if pays => year,
        WorkoutStage::Notice => Some(min(max(next, w.decideM.0), year.unwrap_or(f64::INFINITY))),
    };
    Some(Head { m, pays })
}

/// workout.ts reinstateFundedForeclosures
pub fn reinstate_funded_foreclosures(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    let Some(ws) = s.workouts.as_ref() else { return };
    let bbls: Vec<String> = ws.keys().map(|b| b.to_string()).collect();
    for bbl in &bbls {
        let Some(w) = wk(s, bbl) else { continue };
        if w.stage != WorkoutStage::Foreclosure { continue; }
        if auto_cure_if_funded(s, dv, p, snap, bbl) { continue; }
        let rec = lots::resolve_rec(p, s, snap, bbl);
        let (Some(l), Some(rec)) = (fl(s, bbl), rec) else { continue };
        if !coupon_fundable(s, dv, p, snap, bbl, l.monthlyPmt.0) { continue; }
        if holdover_spent_on_filing(s, dv, p, snap, bbl, &rec.address) { continue; }
        let junior = wk(s, bbl).unwrap().junior == Some(true);
        let m = s.month.0;
        let wm = wkm(s, bbl);
        wm.stage = WorkoutStage::Notice;
        wm.wasSaleM = wm.saleM.take();
        wm.decideM = JsNum(m + NOTICE_M);
        let lender = wm.lender.clone();
        file_loan_mut(s, bbl, junior).arrearsMs = Some(JsNum(0.0));
        news(s, NewsItemKind::Info, format!("{lender} pulled {} from the foreclosure auction. You can cover debt service. The loan stays in default until you pay all that is owed.", rec.address));
    }
}

/// workout.ts tickWorkouts
pub fn tick_workouts(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    let Some(ws) = s.workouts.as_ref() else { return };
    let bbls: Vec<String> = ws.keys().map(|b| b.to_string()).collect();
    for bbl in &bbls {
        let Some(w) = wk(s, bbl).cloned() else { continue };
        let rec = lots::resolve_rec(p, s, snap, bbl);
        let l = file_loan(s.holdings.get(bbl.as_str()), &w).cloned();
        let (Some(l0), Some(rec)) = (l, rec) else { drop_file(s, bbl); continue };
        let junior = w.junior == Some(true);
        let addr = rec.address.clone();
        let lender = w.lender.clone();
        let month = s.month.0;
        let ln = |s: &GameState| file_loan(s.holdings.get(bbl.as_str()), wk(s, bbl).unwrap()).unwrap().clone();

        if w.cause != WorkoutCause::Balloon && month >= l0.maturityM.0 {
            {
                let wm = wkm(s, bbl);
                wm.cause = WorkoutCause::Balloon;
                wm.servicing = Some(true);
                wm.servicedMs = Some(JsNum(0.0));
            }
            refresh_cure_amount(s, dv, p, snap, bbl);
            let cure = wk(s, bbl).unwrap().cure.0;
            news(s, NewsItemKind::Warn, format!("The loan at {addr} matured with {} default file still open. {} is owed. Paying interest buys at most 1 year.", super::takeprivate::poss(&lender), money(cure)));
        }
        if wk(s, bbl).unwrap().cause == WorkoutCause::Covenant && !ln(s).sweep {
            drop_file(s, bbl);
            news(s, NewsItemKind::Info, format!("{addr} meets its covenants. {lender} closed the default file."));
            continue;
        }
        {
            let w = wk(s, bbl).unwrap();
            let l = ln(s);
            let extended = w.stage == WorkoutStage::Forbearance && or(l.extensions, 0.0) >= 1.0;
            if extended && month >= l.maturityM.0 { drop_file(s, bbl); continue; }
            // an extension that was paid for runs to its new date: nothing is due on the default until then, so nothing is
            // taken for it (you can still pay the loan off yourself)
            if !extended && auto_cure_if_funded(s, dv, p, snap, bbl) { continue; }
        }
        // Kept current on the player's word: the payment and the default rate's 15% on top (default_payment), of which
        // the month has already taken the payment itself with the building's income. A second loan's coupon it could not
        // meet then is still owed here.
        let due = default_payment(ln(s).monthlyPmt.0);
        let missed = or(ln(s).arrearsMs, 0.0) > 0.0;
        let taken = if missed { 0.0 } else { ln(s).monthlyPmt.0 };
        let left = max(0.0, due - taken);
        let (servicing, stage) = { let w = wk(s, bbl).unwrap(); (w.servicing == Some(true), w.stage) };
        if servicing && stage != WorkoutStage::Foreclosure {
            if cr::fundable_on(s, dv, p, snap, true, bbl) >= left {
                let paid = cr::pay_on(s, dv, p, snap, left, true, bbl);
                fund::log_books_deed(s, "debtSvc", paid, bbl, false);
                let (served, cause) = {
                    let wm = wkm(s, bbl);
                    wm.servicedMs = Some(JsNum(or(wm.servicedMs, 0.0) + 1.0));
                    wm.decideM = JsNum(month + 1.0);
                    (wm.servicedMs.unwrap().0, wm.cause)
                };
                if missed {
                    let pmt = ln(s).monthlyPmt.0;
                    pl::pay_past_due(file_loan_mut(s, bbl, junior), pmt);
                    if !junior { signing::recast_payment(file_loan_mut(s, bbl, junior), month); }
                }
                file_loan_mut(s, bbl, junior).arrearsMs = Some(JsNum(0.0));
                if served >= 12.0 && cause != WorkoutCause::Balloon {
                    // what he was behind is no longer due at once: it is part of the loan from here, as an extension's fee is
                    let ln = file_loan_mut(s, bbl, junior);
                    ln.pastDue = None;
                    ln.principal = JsNum(max(ln.principal.0, ln.balance.0));
                    drop_file(s, bbl);
                    news(s, NewsItemKind::Deal, format!("{lender} closed the default file on {addr} after a year of on-time payments."));
                } else if cause == WorkoutCause::Balloon && month - ln(s).maturityM.0 >= 12.0 {
                    holdover_decision(s, dv, p, snap, bbl, &addr);
                }
                continue;
            }
            wkm(s, bbl).servicing = Some(false);
            news(s, NewsItemKind::Warn, format!("Missed payment · {addr} · {} due and not covered. {lender} resumes foreclosure.", money(due)));
        }
        let pmt = ln(s).monthlyPmt.0;
        {
            let w = wk(s, bbl).unwrap();
            if w.cause == WorkoutCause::Balloon && w.stage != WorkoutStage::Foreclosure && w.servicing != Some(true) && month - ln(s).maturityM.0 >= 12.0 {
                if coupon_fundable(s, dv, p, snap, bbl, pmt) { holdover_decision(s, dv, p, snap, bbl, &addr); continue; }
                let wm = wkm(s, bbl);
                wm.decideM = JsNum(min(wm.decideM.0, month));
            }
        }
        if wk(s, bbl).unwrap().stage != WorkoutStage::Foreclosure && coupon_fundable(s, dv, p, snap, bbl, pmt) {
            let wm = wkm(s, bbl);
            wm.decideM = JsNum(max(wm.decideM.0, month + 1.0));
            file_loan_mut(s, bbl, junior).arrearsMs = Some(JsNum(0.0));
        }
        let w = wk(s, bbl).unwrap().clone();
        if month < w.decideM.0 { continue; }
        if w.stage == WorkoutStage::Notice || w.stage == WorkoutStage::Forbearance {
            if auto_cure_if_funded(s, dv, p, snap, bbl) { continue; }
            if coupon_fundable(s, dv, p, snap, bbl, pmt) {
                wkm(s, bbl).decideM = JsNum(if w.cause == WorkoutCause::Covenant { month + NOTICE_M } else { month + 1.0 });
                file_loan_mut(s, bbl, junior).arrearsMs = Some(JsNum(0.0));
                let six = (month - w.startM.0) % 6.0 == 0.0;
                if w.cause == WorkoutCause::Covenant && six {
                    news(s, NewsItemKind::Warn, format!("{lender} still requires a paydown on the loan at {addr} ({}). No foreclosure while payments are current. The cash sweep stays on until the covenants are met.", money(w.cure.0)));
                } else if w.cause == WorkoutCause::Balloon && six {
                    news(s, NewsItemKind::Warn, format!("{} loan at {addr} is past maturity. No foreclosure yet while interest is current. Refinance, sell or repay.", super::takeprivate::poss(&lender)));
                }
                continue;
            }
            let sale = next_july_after(month, FORECLOSE_M);
            let wm = wkm(s, bbl);
            wm.stage = WorkoutStage::Foreclosure;
            wm.saleM = Some(JsNum(sale));
            wm.decideM = JsNum(sale);
            news(s, NewsItemKind::Warn, format!("{lender} filed to foreclose on {addr}. Auction {}. Before then, pay what is owed or give a deed in lieu, which costs you less than a foreclosure sale.", month_label(sale)));
            continue;
        }
        if w.stage == WorkoutStage::Foreclosure && coupon_fundable(s, dv, p, snap, bbl, pmt) && holdover_spent_on_filing(s, dv, p, snap, bbl, &addr) { continue; }
        if w.stage == WorkoutStage::Foreclosure && coupon_fundable(s, dv, p, snap, bbl, pmt) {
            let wm = wkm(s, bbl);
            wm.stage = WorkoutStage::Notice;
            wm.wasSaleM = wm.saleM.take();
            wm.decideM = JsNum(month + NOTICE_M);
            file_loan_mut(s, bbl, junior).arrearsMs = Some(JsNum(0.0));
            news(s, NewsItemKind::Info, format!("{lender} paused the foreclosure on {addr}. You can cover debt service. Pay what is owed to close the default file."));
        }
    }
}

/// What a month in default costs a borrower who keeps paying: the loan's payment and 15% on top. The notice prints it.
fn default_payment(pmt: f64) -> f64 { round(pmt * 1.15) }
/// workout.ts serviceWorkout: pay a file at the default rate from portfolio cash (the clock paused), or stop.
pub fn service_workout(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str, on: bool) -> Result<String, String> {
    let (Some(w), Some(l)) = (wk(s, bbl).cloned(), fl(s, bbl)) else { return Err("No loan in default on this building.".into()) };
    if on && w.stage == WorkoutStage::Foreclosure { return Err("The lender has filed to foreclose. Pay all that is owed, give a deed in lieu or let it go to auction.".into()); }
    let month = s.month.0;
    let nw = wkm(s, bbl);
    nw.servicing = Some(on);
    if on { nw.decideM = JsNum(max(nw.decideM.0, month + 1.0)); }
    let place = lots::resolve_rec(p, s, snap, bbl).map(|r| r.address.clone()).filter(|a| !a.is_empty()).unwrap_or_else(|| bbl.to_string());
    if on {
        news(s, NewsItemKind::Deal, format!("Paying the loan on {place} from your cash at the default rate, {}/mo. Foreclosure is on hold.", money(default_payment(l.monthlyPmt.0))));
    } else {
        news(s, NewsItemKind::Warn, format!("You stopped paying the loan on {place}. {} resumes foreclosure.", w.lender));
    }
    Ok(if on { "Foreclosure on hold while you pay." } else { "Stopped." }.into())
}

/// workout.ts cureWorkout: the cure paid (cash, then the line) and the file closed.
pub fn cure_workout(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> Result<String, String> {
    if wk(s, bbl).is_none() || fl(s, bbl).is_none() { return Err("No loan in default on this building.".into()); }
    let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { return Err("Unknown parcel.".into()) };
    refresh_cure_amount(s, dv, p, snap, bbl);
    let (cure, cause) = { let w = wk(s, bbl).unwrap(); (w.cure.0, w.cause) };
    if cause == WorkoutCause::Covenant && cure <= 0.0 { return Err("The loan passes its tests now. The lender closes the file after 2 straight quarters of passing.".into()); }
    let have = cr::fundable_on(s, dv, p, snap, true, bbl);
    if have < cure { return Err(format!("Cure costs {}. You are {} short.", money(cure), money(cure - have))); }
    let paid = cr::pay_on(s, dv, p, snap, cure, true, bbl);
    apply_cure_payment(s, bbl, paid, &rec.address);
    Ok("Cured.".into())
}

/// workout.ts requestForbearance: an extension the desk may give, asked for once a file and given twice at most, for its fee and paydown (cash, then the line).
pub fn request_forbearance(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> Result<String, String> {
    let (Some(w), Some(l)) = (wk(s, bbl).cloned(), fl(s, bbl)) else { return Err("No loan in default on this building.".into()) };
    if w.stage == WorkoutStage::Foreclosure { return Err("The lender has filed to foreclose. No extension.".into()); }
    if !wo::may_extend(l.extensions) { return Err("Both extensions are used, max 2.".into()); }
    if w.asks.0 >= 1.0 { return Err("The lender has already answered. One request per default.".into()); }
    let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { return Err("Unknown parcel.".into()) };
    let mood = workout_mood(s, &w.lender, Some(bbl));
    if !mood.will_extend {
        wkm(s, bbl).asks.0 += 1.0;
        news(s, NewsItemKind::Warn, format!("{} declined to extend the loan at {}. {}", w.lender, rec.address, mood.why));
        return Ok("Lender said no to an extension.".into());
    }
    let (fee, _, paydown) = wo::ext_due(s, &w.lender, l.balance.0);
    if cr::fundable_on(s, dv, p, snap, true, bbl) < paydown {
        return Err(format!("{} will extend for a {}% fee and a {}% paydown ({}). You do not have enough cash.", w.lender,
            pct2(mood.fee_pct), pct2(mood.paydown_pct), money(paydown)));
    }
    // the lender's one answer is used up when it gives it, not when you find you are short of its fee
    wkm(s, bbl).asks.0 += 1.0;
    let fee_paid = pay_extension(s, dv, p, snap, bbl, fee, paydown);
    let ext = super::tables::EXTENSION_M;
    let month = s.month.0;
    let junior = w.junior == Some(true);
    let (mat, rate) = {
        let ln = file_loan_mut(s, bbl, junior);
        ln.balance = JsNum(max(0.0, ln.balance.0 - paydown) + (fee - fee_paid));
        ln.principal = JsNum(max(ln.principal.0, ln.balance.0));
        step_up_rate(ln, mood.bump_pct);
        ln.maturityM = JsNum(month + ext);
        ln.sweep = true;
        ln.extensions = Some(JsNum(or(ln.extensions, 0.0) + 1.0));
        signing::recast_payment(ln, month);
        (ln.maturityM.0, ln.ratePct.0)
    };
    let nw = wkm(s, bbl);
    nw.stage = WorkoutStage::Forbearance;
    nw.decideM = JsNum(mat);
    nw.servicing = Some(false);
    // the price to clear it, on the smaller loan (the button prints it, and the cure takes it)
    refresh_cure_amount(s, dv, p, snap, bbl);
    news(s, NewsItemKind::Info, format!("{} extended the {}loan at {} to {}: {} fee{}, {} paydown, rate to {}%, cash sweep on.", w.lender,
        if junior { "mezzanine " } else { "" }, rec.address, month_label(mat), money(fee), fee_words(fee, fee_paid), money(paydown), crate::fmt::to_fixed(rate, 2)));
    Ok("Extended.".into())
}

/// What each lender loses on a building given back: (the first, the mezzanine).
fn hand_back_loss(h: &Holding, value: f64) -> (f64, f64) {
    let senior = h.loan.val().map_or(0.0, |l| l.balance.0);
    let loss = max(0.0, senior + mezz_val(h).map_or(0.0, |m| m.balance.0) - value * 0.88);
    let first = min(loss, max(0.0, senior - value * 0.88));
    (first, loss - first)
}
/// Giving a building back today: (your tax on the debt it clears, what its lenders would lose). All of the debt is forgiven.
pub fn hand_back_costs(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> (super::sale::Surrender, f64) {
    let Some(h) = s.holdings.get(bbl).cloned() else { return Default::default() };
    let value = cr::owned_holding_value(s, dv, p, snap, &h);
    let owed: Vec<(f64, bool)> = [h.loan.val(), mezz_val(&h)].into_iter().flatten().map(|l| (l.balance.0, l.recourse == Some(true))).collect();
    let free = owed.iter().filter(|x| !x.1).fold(0.0, |a, x| a + x.0);
    let signed = owed.iter().filter(|x| x.1).fold(0.0, |a, x| a + x.0);
    // (nothing over the debt is paid to you, so the price is never more than the debt)
    let price = min(value, free + signed);
    let worth = super::networth::net_worth(s, dv, p, snap);
    let tax = super::sale::surrender_tax(s, &h, price, &owed, max(0.0, signed - max(0.0, price - free)), worth);
    let (a, b) = hand_back_loss(&h, value);
    (tax, a + b)
}

/// workout.ts deedInLieu: the keys handed back on a file; the whole stack settled (each holder takes its loss below
/// 88% of the deed's value), the exit recorded, the deed off the book.
pub fn deed_in_lieu(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> Result<String, String> {
    let w = wk(s, bbl).cloned();
    let h = s.holdings.get(bbl).cloned();
    let has_debt = h.as_ref().is_some_and(|h| h.loan.val().is_some() || mezz_val(h).is_some_and(|m| m.balance.0 > 0.0));
    let (Some(w), Some(h), true) = (w, h, has_debt) else { return Err("No loan in default on this building.".into()) };
    let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { return Err("Unknown parcel.".into()) };
    let value = cr::owned_holding_value(s, dv, p, snap, &h);
    let senior_bal = h.loan.val().map_or(0.0, |l| l.balance.0);
    let mezz_bal = mezz_val(&h).map_or(0.0, |m| m.balance.0);
    let bal = senior_bal + mezz_bal;
    let (senior_loss, mezz_loss) = hand_back_loss(&h, value);
    let loss = senior_loss + mezz_loss;
    let tax = hand_back_costs(s, dv, p, snap, bbl).0;
    // what its sale brings over the debt: yours, less a partner's or investors' share of it, or yours and your fund's as the building was
    let (_, depr, rate) = super::sale::taxed_at(s, &h, min(value, bal));
    let kept = ReoSurplusKept { share: JsNum(super::sale::tax_share(s, &h)), gain: JsNum(tax.gain), depr: JsNum(depr), rate: JsNum(rate) };
    let fund_share = if !fund::live(s) { 0.0 } else if h.fundOwned == Some(true) { 1.0 } else { fund::co_share_on(s, &h) };
    let yours = match s.fund.as_ref().and_then(|f| f.val()).filter(|_| fund_share > 0.0) {
        Some(f) => format!("fund:{}:{}", crate::fmt::number_to_string(f.raisedM.0), crate::fmt::number_to_string(fund_share)),
        None => "player".to_string(),
    };
    let senior_holder = h.loan.val().map_or_else(|| w.lender.clone(), pl::loan_lender);
    let mezz_holder = mezz_val(&h).and_then(|m| m.holder.clone()).unwrap_or_else(|| "Cordage Debt Partners".to_string());
    let who = |cls: LossClass| Some(rivaldebt::Who { borrower: "You".into(), id: Some("player".into()), bbl: Some(bbl.to_string()), cls, how: Some("building handed back".into()), why: None });
    if senior_loss > 0.0 && h.loan.val().is_some() { rivaldebt::charge_lender_loss(s, &senior_holder, senior_loss, who(LossClass::Income)); }
    if mezz_loss > 0.0 { rivaldebt::charge_lender_loss(s, &mezz_holder, mezz_loss, who(LossClass::Junior)); }
    if s.holdings.get(bbl).is_some_and(|x| x.loan.val().is_some()) {
        let mut d = s.holdings.get(bbl).unwrap().loan.val().unwrap().dflt;
        let c = s.creditRec.clone();
        s.creditRec = rivaldebt::note_resolved(s, c, &mut d, senior_bal, senior_loss, false);
        s.holdings.get_mut(bbl).unwrap().loan.val_mut().unwrap().dflt = d;
    }
    if let Some(m) = s.holdings.get(bbl).and_then(mezz_val).filter(|m| m.balance.0 > 0.0).cloned() {
        let mut d = m.dflt;
        let c = s.creditRec.clone();
        s.creditRec = rivaldebt::note_resolved(s, c, &mut d, m.balance.0, mezz_loss, false);
        if let Some(Nullable::Val(x)) = s.holdings.get_mut(bbl).unwrap().mezz.as_mut() { x.dflt = d; }
    }
    {
        let mut ex: Exit = serde_json::from_value(serde_json::json!({ "bbl": bbl, "address": rec.address, "boughtM": h.boughtM, "soldM": s.month, "price": round(bal),
            "basis": h.costBasis, "gain": round(bal - h.costBasis.0), "forced": true })).unwrap();
        super::deedexit::settle_deed_payables_at_exit(s, dv, p, snap, bbl);
        super::deedexit::close_deed_ledger(s, &mut ex);
        s.exits.push(ex);
    }
    let m = s.month;
    super::signing::record_property_event(s, bbl, PropertyEvent { m, kind: PropertyEventKind::Default, r#use: None, sf: None, floors: None,
        party: Some(w.lender.clone()), otherParty: None, amount: Some(JsNum(round(bal))), outcome: Some("Deed in lieu to the lender; debt settled".into()) });
    let me = super::privatecredit::firm_short(s);
    let own_mv = if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 {
        let hn = s.holdings.get(bbl).unwrap().clone();
        Some(cr::owned_value(s, dv, &rec, &hn))
    } else { None };
    super::comps::record_comp_own(s, &rec, round(bal), &w.lender, &me, true, Some(h.condition.as_str()), false, None, own_mv);
    if s.groundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) { super::auction::transfer_ground_lease_off_book(s, bbl); }
    let dep = super::deedexit::deposits_on(s.holdings.get(bbl).unwrap());
    super::signing::move_deposit(s, bbl, -dep);
    s.lastTradeM.get_or_insert_with(JsMap::new).set(bbl, m);
    super::deedexit::leave_deed_cond(s, bbl);
    s.holdings.remove(bbl);
    drop_file(s, bbl);
    s.lois.retain(|l| l.bbl != bbl);
    // THE LENDER HAS IT FOR SALE, as it has one a firm gives back (maturities.rs deed_in_lieu), at a book of what its loan came to less
    // the loss above: its sale makes that loss good or adds to it, and what is over every loan is yours, as it is the firm's.
    // (a firm that holds the first loan keeps it)
    let junior = w.junior == Some(true);
    if junior || !super::auction::note_firm_takes(s, &h, bbl, min(value, bal)) {
        let owe = |to: String, amt: f64| ReoSurplusJuniorsItem { to, amt: JsNum(round(amt)) };
        let (first, second) = (format!("bank:{senior_holder}"), format!("bank:{mezz_holder}"));
        // (the second lender, taking it, paid the first the rest of its loan and has that back first. The first takes it for its own loan:
        // the second waits for the sale, which pays the first before it, and the part it has not written off is on its books till then)
        let (claim, book, lost, others) = if junior { (bal - loss, bal - loss, 0.0, vec![owe(first, senior_loss), owe(second, mezz_loss)]) }
            else { (senior_bal, senior_bal - senior_loss, senior_loss, vec![owe(format!("mezz:{mezz_holder}"), mezz_bal - mezz_loss), owe(second, mezz_loss)]) };
        let juniors = Some(others.into_iter().filter(|x| x.amt.0 > 0.0).collect::<Vec<_>>()).filter(|x| !x.is_empty());
        let owed = if junior { bal - loss } else { bal - mezz_loss };
        let mut li = super::portfolios::held_for_sale(s, p, &rec, &w.lender, value, owed, ReoSurplus { claim: JsNum(round(claim)), juniors, owner: yours, kept: Some(kept) });
        (li.reoBook, li.reoLoss, li.reoShare) = (Some(JsNum(max(1.0, round(book)))), Some(JsNum(round(lost))), Some(JsNum(1.0)));
        s.listings.retain(|l| l.bbl != bbl);
        s.listings.push(li);
    }
    super::playerexit::mark_sponsor(s, SponsorEventKind::Forced, &rec.address, 0.0);
    super::playerexit::lenders_lost(s, &[(&senior_holder, senior_loss), (&mezz_holder, mezz_loss)]);
    super::sale::pay_surrender_tax(s, tax);
    let tax = tax.tax();
    news(s, NewsItemKind::Warn, format!("Handed {} back to {} (deed in lieu). Debt settled in full, no auction. It goes on your credit record. {}{}",
        rec.address, w.lender, if loss > 0.0 { format!("Loss to the lender {}.", money(loss)) } else { "No loss to the lender.".to_string() },
        if tax > 0.0 { format!(" Tax on the debt cleared: {}.", money(tax)) } else { String::new() }));
    Ok("Deed in lieu accepted.".into())
}

//! The player's debt actions (credit.ts, debt.ts, facility.ts, notes.ts, workout.ts, privateCredit.ts).
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsNum;
use crate::month::{credit, lots, streetmonth};
use super::{num, Outcome};

fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}

/// The debt actions this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "drawLoc" => lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            match credit::draw_loc(s, &mut dv, p, &mut snap, num(args, 0)) { Ok(()) => Outcome::ok(), Err(e) => Outcome::err(e) }
        }),
        "repayLoc" => repay_loc(s, num(args, 0)),
        "payOffLoan" => pay_off_loan(s, &super::text(args, 0)),
        "paydownLoan" => paydown_loan(s, &super::text(args, 0), num(args, 1)),
        _ => return None,
    })
}

/// credit.ts repayLoc: the line paid down from cash, never past the balance or the cash on hand.
pub fn repay_loc(s: &mut GameState, amount: f64) -> Outcome {
    if !(s.loc.balance.0 != 0.0 && !s.loc.balance.0.is_nan()) { return Outcome::err("Nothing drawn."); }
    let amt = min(min(round(amount), s.loc.balance.0), max(0.0, s.cash.0));
    if amt <= 0.0 { return Outcome::err("No cash to pay it down with."); }
    s.loc.balance = JsNum(s.loc.balance.0 - amt);
    s.cash = JsNum(s.cash.0 - amt);
    credit::park_cash(s, amt);
    let text = format!("Paid {} down on the line. Balance {}.", credit::loc_money(amt), credit::loc_money(s.loc.balance.0));
    news(s, NewsItemKind::Info, text);
    Outcome::ok()
}

fn loc_str(x: f64) -> String { crate::fmt::to_locale_string(x) }
/// debt.ts payOffDue: (balance, penalty, due) on a loan paid off this month.
fn pay_off_due(l: &Loan, month: f64, e: &Econ) -> (f64, f64, f64) {
    let balance = max(0.0, round(l.balance.0));
    if balance <= 0.0 { return (0.0, 0.0, 0.0); }
    let penalty = crate::month::facility::prepay_penalty(l, balance, month, e);
    (balance, penalty, balance + penalty)
}
/// The town the player's actions read: the parcels, the lots' snapshot, the month's desk views.
fn with_town<R>(s: &mut GameState, f: impl FnOnce(&mut GameState, &mut streetmonth::DeskViews, &crate::state::JsMap<ParcelRecord>, &mut lots::TownSnap) -> R) -> R {
    lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        f(s, &mut dv, p, &mut snap)
    })
}

/// debt.ts payOffLoan (withinAdvanceCap over payOffLoanUncapped): the senior and any mezz retired with cash and the
/// line, the prepayment penalty paid, the workout file closed.
pub fn pay_off_loan(s: &mut GameState, bbl: &str) -> Outcome {
    let before = s.clone();
    let o = with_town(s, |s, dv, p, snap| pay_off_loan_uncapped(s, dv, p, snap, bbl));
    if o.err.is_none() {
        if let Some(why) = super::advance_cap_refusal(&before, s) { return Outcome::err(why); }
    }
    o
}
fn pay_off_loan_uncapped(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Outcome {
    let Some(h) = s.holdings.get(bbl).cloned() else { return Outcome::err("Nothing to pay off on that deed.") };
    let Some(loan) = h.loan.val().cloned() else { return Outcome::err("Nothing to pay off on that deed.") };
    let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { return Outcome::err("Unknown parcel.") };
    if let Some(why) = super::consent_for(s, Some(&h), super::Consent::Debt) { return Outcome::err(why); }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) { return Outcome::err("Pledged to your facility. Release it or repay the facility first."); }
    let month = s.month.0;
    let senior = pay_off_due(&loan, month, &s.econ);
    let mezz = h.mezz.as_ref().and_then(|m| m.val()).filter(|m| m.balance.0 > 0.0).map(|m| pay_off_due(m, month, &s.econ));
    let balance = senior.0 + mezz.map_or(0.0, |m| m.0);
    let penalty = senior.1 + mezz.map_or(0.0, |m| m.1);
    let due = senior.2 + mezz.map_or(0.0, |m| m.2);
    let clear = |s: &mut GameState| {
        let hm = s.holdings.get_mut(bbl).unwrap();
        hm.loan = crate::state::Nullable::Null;
        if hm.mezz.is_some() { hm.mezz = Some(crate::state::Nullable::Null); }
        if let Some(w) = s.workouts.as_mut() { w.remove(bbl); }
    };
    if balance <= 0.0 {
        clear(s);
        return Outcome { msg: Some("Loan cleared; balance was zero.".into()), ..Default::default() };
    }
    let can = credit::fundable_now(s, dv, p, snap, true);
    if can < due {
        let short = due - credit::fundable_now(s, dv, p, snap, true);
        return Outcome::err(if penalty > 0.0 {
            format!("Need ${} to retire this (${} balance + ${} prepayment) — short ${}.", loc_str(due), loc_str(balance), loc_str(penalty), loc_str(short))
        } else { format!("Need ${} cash to retire this loan — short ${}.", loc_str(due), loc_str(short)) });
    }
    let lender = crate::month::playerloans::loan_lender(&loan);
    let paid = credit::fund_cash_need(s, dv, p, snap, due, true);
    if paid < due { return Outcome::err(format!("Could not raise the ${} payoff.", loc_str(due))); }
    crate::month::playerloans::log_principal(s, -balance, bbl);
    if penalty > 0.0 { crate::month::fund::log_books_deed(s, "debtSvc", penalty, bbl, false); }
    clear(s);
    crate::month::playerloans::bump_lender_rel(s, &lender, 0.5);
    if mezz.is_some() { crate::month::playerloans::bump_lender_rel(s, "Cordage Debt Partners", 0.5); }
    let addr = if rec.address.is_empty() { bbl.to_string() } else { rec.address.clone() };
    let and_mezz = if mezz.is_some() { " and Cordage mezz" } else { "" };
    let text = if penalty > 0.0 {
        format!("Paid off {addr}: ${} to {lender}{and_mezz} plus ${} prepayment penalty. Free and clear.", loc_str(balance), loc_str(penalty))
    } else { format!("Paid off {addr}: ${} to {lender}{and_mezz}. Free and clear.", loc_str(balance)) };
    news(s, NewsItemKind::Deal, text);
    Outcome { msg: Some(if penalty > 0.0 { format!("Paid off — ${} (incl. ${} break fee).", loc_str(due), loc_str(penalty)) } else { format!("Paid off — ${}.", loc_str(due)) }), ..Default::default() }
}

/// debt.ts paydownLoan (withinAdvanceCap over paydownLoanUncapped): a partial prepayment from cash and the line,
/// the paper's own prepayment terms on the dollars that leave early, the payment recast, and a breached covenant
/// lifted where the smaller loan is back onside.
pub fn paydown_loan(s: &mut GameState, bbl: &str, amount: f64) -> Outcome {
    let before = s.clone();
    let o = with_town(s, |s, dv, p, snap| paydown_loan_uncapped(s, dv, p, snap, bbl, amount));
    if o.err.is_none() {
        if let Some(why) = super::advance_cap_refusal(&before, s) { return Outcome::err(why); }
    }
    o
}
fn paydown_loan_uncapped(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str, amount: f64) -> Outcome {
    let Some(h0) = s.holdings.get(bbl).cloned() else { return Outcome::err("Nothing to pay down on that deed.") };
    let Some(loan0) = h0.loan.val().cloned() else { return Outcome::err("Nothing to pay down on that deed.") };
    if let Some(why) = super::consent_for(s, Some(&h0), super::Consent::Debt) { return Outcome::err(why); }
    let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { return Outcome::err("Unknown parcel.") };
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) { return Outcome::err("Pledged to your facility. Pay down the facility instead."); }
    let amt = round(amount);
    if !amt.is_finite() || amt <= 0.0 { return Outcome::err("Pay down a positive amount."); }
    let bal = round(loan0.balance.0);
    if amt >= bal { return Outcome::err("That is the full balance. Use Pay off."); }
    let penalty = crate::month::facility::prepay_penalty(&loan0, amt, s.month.0, &s.econ);
    let due = amt + penalty;
    let room = credit::fundable_now(s, dv, p, snap, true);
    if room < due {
        let pen = if penalty > 0.0 { format!(" (${} + ${} to prepay early)", loc_str(amt), loc_str(penalty)) } else { String::new() };
        return Outcome::err(format!("Need ${}{pen} — you have ${} in cash and on your line.", loc_str(due), loc_str(max(0.0, round(room)))));
    }
    let paid = credit::fund_cash_need(s, dv, p, snap, due, true);
    if paid < due { return Outcome::err(format!("Could not raise the ${} from cash and the line.", loc_str(due))); }
    crate::month::playerloans::log_principal(s, -amt, bbl);
    if penalty > 0.0 { crate::month::fund::log_books_deed(s, "debtSvc", penalty, bbl, false); }
    let month = s.month.0;
    {
        let l = s.holdings.get_mut(bbl).unwrap().loan.val_mut().unwrap();
        l.balance = JsNum(max(0.0, l.balance.0 - amt));
        crate::month::signing::recast_payment(l, month);
    }
    let h = s.holdings.get(bbl).unwrap().clone();
    let loan = h.loan.val().unwrap().clone();
    let lender = crate::month::playerloans::loan_lender(&loan);
    let rec_now = lots::resolve_rec(p, s, snap, bbl);
    let addr = rec_now.as_ref().map_or(bbl.to_string(), |r| r.address.clone());
    let mut cured = false;
    if let Some(rn) = &rec_now {
        if loan.dscrFail == Some(true) || loan.breachMs.map_or(0.0, |v| v.0) > 0.0 {
            let d2 = if loan.minDSCR.0 > 0.0 && loan.dscrFail == Some(true) { crate::month::playerloans::dscr(s, rn, &h) } else { None };
            let l2 = if crate::month::playerloans::ltv_tested(&loan) { crate::month::playerloans::ltv(s, dv, rn, &h) } else { None };
            if d2.is_none_or(|d| d >= loan.minDSCR.0) && l2.is_none_or(|l| l <= loan.maxLTV.0) {
                let l = s.holdings.get_mut(bbl).unwrap().loan.val_mut().unwrap();
                l.sweep = false; l.cleanQs = JsNum(0.0); l.breachMs = Some(JsNum(0.0)); l.dscrFail = None;
                cured = true;
            }
        }
    }
    let _ = rec;
    let l = s.holdings.get(bbl).unwrap().loan.val().unwrap().clone();
    let pen_txt = if penalty > 0.0 { format!(", plus ${} to prepay early", loc_str(penalty)) } else { String::new() };
    let text = format!("Paid ${} off the {lender} note on {addr}{pen_txt}. ${} left; the payment is now ${} a month.{}", loc_str(amt),
        loc_str(round(l.balance.0)), loc_str(l.monthlyPmt.0), if cured { " The covenants are back onside: the cash sweep is lifted." } else { "" });
    news(s, NewsItemKind::Deal, text);
    let pen_msg = if penalty > 0.0 { format!(" (+${} prepayment)", loc_str(penalty)) } else { String::new() };
    Outcome { msg: Some(format!("Paid down ${}{pen_msg} — payment now ${}/mo.", loc_str(amt), loc_str(l.monthlyPmt.0))), ..Default::default() }
}

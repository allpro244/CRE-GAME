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
        "buyRateCap" => buy_rate_cap(s, &super::text(args, 0)),
        "placeMezz" => place_mezz(s, &super::text(args, 0)),
        // read only: the quote the mezz panel shows
        "mezzQuote" => { let b = super::text(args, 0); let q = with_town(s, |s, dv, p, snap| mezz_quote(s, dv, p, snap, &b)); Outcome { ret: Some(serde_json::to_value(q).unwrap()), ..Default::default() } }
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

/// debt.ts MezzQuote.
#[derive(Clone, Debug, serde::Serialize)]
#[allow(non_snake_case)]
pub struct MezzQuote { pub available: bool, pub principal: f64, pub ratePct: f64, pub points: f64, pub termM: f64, pub ltvCombined: f64,
    #[serde(skip_serializing_if = "Option::is_none")] pub why: Option<String> }
const MEZZ_SENIOR_OK: [&str; 4] = ["savings", "harbor", "pelican", "conduit"];

/// debt.ts mezzQuote: what Cordage would put behind a clean bank senior, to the top of the stack it writes.
pub fn mezz_quote(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> MezzQuote {
    use crate::month::{playerquote as pq, quote as qt, pricing};
    let empty = |why: &str| MezzQuote { available: false, principal: 0.0, ratePct: 0.0, points: 0.025, termM: 84.0, ltvCombined: 0.0, why: Some(why.to_string()) };
    let (Some(h), Some(rec)) = (s.holdings.get(bbl).cloned(), lots::resolve_rec(p, s, snap, bbl)) else { return empty("You don't own that.") };
    let Some(loan) = h.loan.val().cloned() else { return empty("Mezzanine sits behind a senior — put a first mortgage on first.") };
    if h.mezz.as_ref().and_then(|m| m.val()).is_some_and(|m| m.balance.0 > 0.0) { return empty("There is already mezz on this deed."); }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) { return empty("This deed is pledged to your facility."); }
    if s.workouts.as_ref().is_some_and(|w| w.get(bbl).is_some()) { return empty("A workout file is open — nobody stacks behind a problem."); }
    if !MEZZ_SENIOR_OK.contains(&loan.product.as_str()) || loan.holder.as_deref().is_some_and(|x| !x.is_empty()) {
        return empty("Mezz only stacks behind clean bank seniors — not Cordage, not private holders.");
    }
    let product = qt::product_by_id("mezz").expect("the mezz sheet");
    if !pq::product_open(s, &product) || !qt::window_open(s, &product) { return empty("Cordage will not look at mezz for you right now."); }
    let value = credit::live_holding_value(s, dv, &rec, &h);   // new money: the day's appraisal
    let klass = rec.class.as_str();
    let attach0 = if value > 0.0 { loan.balance.0 / value } else { 0.0 };
    let sheet = qt::stated_ltv(s, &product, Some(klass), Some(h.condition.as_str()), attach0, qt::LossAt::default(), 1.0, false);
    let room = max(0.0, value * sheet - loan.balance.0);
    let principal = (room / 25_000.0).floor() * 25_000.0;
    if principal < 250_000.0 { return empty("No room behind the senior to the top of the stack Cordage will write — pay down the first lien or wait for value."); }
    let stack_top = if value > 0.0 { (loan.balance.0 + principal) / value } else { 0.0 };
    let attach = if value > 0.0 { loan.balance.0 / value } else { 0.0 };
    let spread = pricing::live_spread(&pricing::desk_px_of(s, product.lender), qt::loss_class_of(&product), qt::loan_el(s, &product, stack_top, Some(klass), attach));
    let rate_pct = pricing::bank_rate_pct(s.econ.indexRate.0, spread, pricing::sponsor_standing(s).spread_add, 0.0, 0.0);
    MezzQuote { available: true, principal, ratePct: rate_pct, points: crate::month::tables::get(crate::month::tables::PRODUCT_POINTS, "mezz").unwrap_or(0.0),
        termM: product.term_m, ltvCombined: (loan.balance.0 + principal) / max(1.0, value), why: None }
}

/// debt.ts placeMezz (withinAdvanceCap over placeMezzUncapped): Cordage's mezz closed behind the senior, the points
/// off the proceeds, the line swept with the idle cash.
pub fn place_mezz(s: &mut GameState, bbl: &str) -> Outcome {
    let before = s.clone();
    let o = with_town(s, |s, dv, p, snap| place_mezz_uncapped(s, dv, p, snap, bbl));
    if o.err.is_none() {
        if let Some(why) = super::advance_cap_refusal(&before, s) { return Outcome::err(why); }
    }
    o
}
fn place_mezz_uncapped(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Outcome {
    use crate::month::quote as qt;
    let h0 = s.holdings.get(bbl).cloned();
    if let Some(why) = super::consent_for(s, h0.as_ref(), super::Consent::Debt) { return Outcome::err(why); }
    let q = mezz_quote(s, dv, p, snap, bbl);
    if !q.available || q.principal < 250_000.0 { return Outcome::err(q.why.unwrap_or_else(|| "No mezz quote.".into())); }
    let rec = lots::resolve_rec(p, s, snap, bbl).expect("a deed the quote read");
    let points = round(q.principal * q.points);
    let net = q.principal - points;
    s.cash = JsNum(s.cash.0 + net);
    crate::month::fund::log_books_deed(s, "borrowed", q.principal, bbl, false);
    crate::month::fund::log_books_deed(s, "debtSvc", points, bbl, false);
    let product = qt::product_by_id("mezz").expect("the mezz sheet");
    let h = s.holdings.get(bbl).unwrap().clone();
    let orig_value = round(credit::live_holding_value(s, dv, &rec, &h));
    let month = s.month.0;
    let mezz: Loan = serde_json::from_value(serde_json::json!({
        "product": "mezz", "holder": "Cordage Debt Partners", "floating": false, "points": q.points, "recourse": false,
        "prepay": "stepdown", "prepayUntilM": month + 48.0, "principal": q.principal, "balance": q.principal, "ratePct": q.ratePct,
        "spread": crate::jsnum::fixed(q.ratePct - s.econ.indexRate.0, 2), "ioUntilM": month + product.io_m, "amortYears": 30,
        "maturityM": month + q.termM, "monthlyPmt": round((q.principal * q.ratePct) / 100.0 / 12.0), "minDSCR": product.min_dscr,
        "maxLTV": product.max_ltv, "sweep": false, "cleanQs": 0, "originM": month,
    })).expect("the mezz note");
    // a NaN appraisal is saved as null and the key stays (set as JsNum, not through json!)
    let mut mezz = mezz; mezz.origValue = Some(JsNum(orig_value));
    s.holdings.get_mut(bbl).unwrap().mezz = Some(crate::state::Nullable::Val(mezz));
    crate::month::playerloans::bump_lender_rel(s, "Cordage Debt Partners", 2.0);
    let cr0 = s.creditRec.clone();
    s.creditRec = Some(crate::month::rivaldebt::note_loan_closed(s, cr0, q.termM));
    let text = format!("Mezz closed · {} · Cordage · {} — {}%, {} points, due {}. Net proceeds {}.", rec.address, crate::month::demand::money(q.principal),
        crate::fmt::to_fixed(q.ratePct, 2), crate::fmt::to_fixed(q.points * 100.0, 1), crate::month::econ::month_label(month + q.termM), crate::month::demand::money(net));
    news(s, NewsItemKind::Deal, text);
    crate::month::loc::sweep_loc_idle_cash(s, true);
    Outcome { msg: Some(format!("Mezz closed — {}.", crate::month::demand::money(q.principal))), ..Default::default() }
}

/// debt.ts buyRateCap: a three-year cap on a floating loan's index, its premium from cash then the line.
pub fn buy_rate_cap(s: &mut GameState, bbl: &str) -> Outcome {
    with_town(s, |s, dv, p, snap| {
        let (Some(h), Some(rec)) = (s.holdings.get(bbl).cloned(), lots::resolve_rec(p, s, snap, bbl)) else { return Outcome::err("You don't own that.") };
        let Some(loan) = h.loan.val().cloned() else { return Outcome::err("Fixed-rate loan; a cap only hedges floating debt.") };
        if !loan.floating.unwrap_or(loan.product == "float") { return Outcome::err("Fixed-rate loan; a cap only hedges floating debt."); }
        if loan.cap.is_some() { return Outcome::err("This loan already has a rate cap."); }
        let cost = crate::month::rivaldebt::cap_premium_on(loan.balance.0);
        let (cash, line, total) = credit::spendable(s, dv, p, snap, true);
        if total < cost {
            let m = crate::month::demand::money;
            return Outcome::err(format!("Rate cap premium is {}; available {} ({} cash, {} on the line).", m(cost), m(total), m(cash), m(line)));
        }
        let idx = if matches!(loan.bench, Some(crate::state::types::LoanBench::Short)) { crate::month::pricing::short_index_of(&s.econ) } else { s.econ.indexRate.0 };
        let strike = crate::jsnum::fixed(idx + 0.5, 2);
        credit::fund_and_book(s, dv, p, snap, cost, "debtSvc", true, Some(bbl));
        let month = s.month.0;
        if let Some(l) = s.holdings.get_mut(bbl).and_then(|h| h.loan.val_mut()) {
            l.cap = Some(crate::state::types::LoanCap { strike: JsNum(strike), expiresM: JsNum(month + 36.0) });
        }
        news(s, NewsItemKind::Deal, format!("Rate cap bought at {}: index capped at {}% for three years ({} premium).", rec.address, crate::fmt::to_fixed(strike, 2), crate::month::demand::money(cost)));
        Outcome::default()
    })
}

//! The player's debt actions (credit.ts, debt.ts, facility.ts, notes.ts, workout.ts, privateCredit.ts).
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsNum;
use crate::month::{credit, lots, streetmonth};
use super::{num, text, Outcome, Consent, consent_for, advance_cap_refusal};



fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}

/// A read-only quote's answer.
fn ret(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }

/// An action's Ok(message) or Err(refusal) as its outcome.
fn done(r: Result<String, String>) -> Outcome {
    match r { Ok(msg) => Outcome { msg: Some(msg), ..Default::default() }, Err(e) => Outcome::err(e) }
}

/// The debt actions and the debt screens' read-only quotes; None for a name this module does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "drawLoc" => lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            match credit::draw_loc(s, &mut dv, p, &mut snap, num(args, 0)) { Ok(()) => Outcome::ok(), Err(e) => Outcome::err(e) }
        }),
        "repayLoc" => repay_loc(s, num(args, 0)),
        "payOffLoan" => pay_off_loan(s, &text(args, 0)),
        "payOffMezz" => pay_off_mezz(s, &text(args, 0)),
        "paydownLoan" => paydown_loan(s, &text(args, 0), num(args, 1)),
        "refinance" => refinance(s, &text(args, 0), &text(args, 1), if super::given(args, 2).is_none() { 1.0 } else { num(args, 2) }),
        "openFacility" => {
            let bbls: Vec<String> = args.first().and_then(|v| v.as_array()).map(|a| a.iter().map(|x| x.as_str().unwrap_or("").to_string()).collect()).unwrap_or_default();
            open_facility(s, &bbls, &text(args, 1), if super::given(args, 2).is_none() { 1.0 } else { num(args, 2) })
        }
        "releaseFromFacility" => release_from_facility(s, &text(args, 0)),
        "refinanceFacility" => refinance_facility(s, &text(args, 0), if super::given(args, 1).is_none() { 1.0 } else { num(args, 1) }),
        "repayFacility" => repay_facility(s, num(args, 0), args.get(1).and_then(|v| v.as_bool()).unwrap_or(false)),
        "serviceWorkout" => { let (b, on) = (text(args, 0), args.get(1).and_then(|v| v.as_bool()).unwrap_or(false)); done(with_town(s, |s, _dv, p, snap| crate::month::playerworkout::service_workout(s, p, snap, &b, on))) }
        "cureWorkout" => { let b = text(args, 0); done(with_town(s, |s, dv, p, snap| crate::month::playerworkout::cure_workout(s, dv, p, snap, &b))) }
        "requestForbearance" => { let b = text(args, 0); done(with_town(s, |s, dv, p, snap| crate::month::playerworkout::request_forbearance(s, dv, p, snap, &b))) }
        "deedInLieu" => { let b = text(args, 0); done(with_town(s, |s, _, p, snap| crate::month::playerworkout::deed_in_lieu(s, p, snap, &b))) }
        "buyNote" => { let b = text(args, 0); done(with_town(s, |s, dv, p, snap| crate::month::paper::buy_note(s, dv, p, snap, &b))) }
        "modifyNote" => done(crate::month::paper::modify_note(s, &text(args, 0))),
        "fileOnNote" => { let b = text(args, 0); done(with_town(s, |s, dv, p, snap| crate::month::paper::file_on_note(s, dv, p, snap, &b))) }
        "sellNote" => { let b = text(args, 0); done(lots::with_parcels(|p| crate::month::paper::sell_note(s, p, &b))) }
        "discountedPayoff" => { let b = text(args, 0); done(with_town(s, |s, dv, p, snap| crate::month::paper::discounted_payoff(s, dv, p, snap, &b))) }
        // read only: the note's street bid (the note itself is the argument), and the senior's discounted payoff
        "noteBid" => {
            let n: Note = match args.first().cloned().map(serde_json::from_value) { Some(Ok(n)) => n, _ => return Some(Outcome::err("noteBid: a note")) };
            let (px, bi) = lots::with_parcels(|p| { let town = crate::month::maturities::Town::new(s, p); crate::month::paper::note_bid(s, &town, &n) });
            let buyer = bi.map(|i| s.rivals[i].name.clone());
            Outcome { ret: Some(serde_json::json!({ "px": px, "buyer": buyer })), ..Default::default() }
        }
        "payoffQuote" => {
            let b = text(args, 0);
            let q = with_town(s, |s, dv, p, snap| crate::month::paper::payoff_quote(s, dv, p, snap, &b));
            Outcome { ret: Some(q.map_or(serde_json::Value::Null, |q| serde_json::json!({ "px": q.px, "bal": q.bal, "open": q.open, "why": q.why }))), ..Default::default() }
        }
        "fundPrivateAsk" => { let b = text(args, 0); done(with_town(s, |s, dv, p, snap| crate::month::privatecredit::fund_private_ask(s, dv, p, snap, &b))) }
        "declinePrivateAsk" => done(crate::month::privatecredit::decline_private_ask(s, &text(args, 0))),
        "acceptPrivateBorrowQuote" => { let b = text(args, 0); done(with_town(s, |s, dv, p, snap| crate::month::privatecredit::accept_private_borrow_quote(s, dv, p, snap, &b))) }
        "declinePrivateBorrowQuote" => done(crate::month::privatecredit::decline_private_borrow_quote(s, &text(args, 0))),
        // read only: the refinance card and its advice line
        "refiQuotes" => { let b = text(args, 0); let v = with_town(s, |s, dv, p, snap| super::quotes::refi_quotes(s, dv, p, snap, &b)); Outcome { ret: Some(v), ..Default::default() } }
        "deskAdvice" => {
            let qs: Vec<Value> = args.first().and_then(|v| v.as_array()).cloned().unwrap_or_default();
            let a = super::quotes::desk_advice(&qs, num(args, 1), args.get(2).and_then(|v| v.as_bool()).unwrap_or(false));
            Outcome { ret: Some(a.map_or(Value::Null, Value::String)), ..Default::default() }
        }
        "facilityQuotes" => {
            let bbls: Vec<String> = args.first().and_then(|v| v.as_array()).map(|a| a.iter().map(|x| x.as_str().unwrap_or("").to_string()).collect()).unwrap_or_default();
            let v = with_town(s, |s, dv, p, snap| super::quotes::facility_quotes(s, dv, p, snap, &bbls));
            Outcome { ret: Some(v), ..Default::default() }
        }
        "facilityStatus" => { let v = with_town(s, super::quotes::facility_status); Outcome { ret: Some(Value::String(v)), ..Default::default() } }
        // read only: the small numbers the screens read
        "spendable" => { let (c, l, t) = with_town(s, |s, dv, p, snap| credit::spendable(s, dv, p, snap, true)); ret(serde_json::json!({ "cash": c, "line": l, "total": t })) }
        "locRate" => { let r = crate::month::pricing::loc_rate(s); ret(serde_json::json!(r)) }
        "locAvailable" => { let r = with_town(s, credit::loc_available); ret(serde_json::json!(r)) }
        "locLimit" => { let r = with_town(s, |s, dv, p, snap| credit::line_sizing(s, dv, p, snap).limit); ret(serde_json::json!(r)) }
        "locDrawFor" => {
            let (need, allow) = (num(args, 0), args.get(1).and_then(|o| o.get("allowLoc")).and_then(|v| v.as_bool()).unwrap_or(true));
            let v = with_town(s, |s, dv, p, snap| {
                let n = max(0.0, need.ceil());
                let cash = min(max(0.0, s.cash.0.floor()), n);
                let rest = n - cash;
                let line = if allow { credit::loc_available(s, dv, p, snap) } else { 0.0 };
                let draw = min(line, rest);
                serde_json::json!({ "cash": cash, "draw": draw, "short": rest - draw, "rate": crate::month::pricing::loc_rate(s) })
            });
            ret(v)
        }
        "payOffDue" | "prepayPenalty" => {
            let l: Loan = match args.first().cloned().map(serde_json::from_value) { Some(Ok(l)) => l, _ => return Some(Outcome::err(format!("{name}: a loan"))) };
            let month = num(args, 1);
            if name == "prepayPenalty" { return Some(ret(serde_json::json!(crate::month::facility::prepay_penalty(&l, l.balance.0, month, &s.econ)))); }
            let bal = max(0.0, round(l.balance.0));
            if bal <= 0.0 { return Some(ret(serde_json::json!({ "balance": 0, "penalty": 0, "due": 0 }))); }
            let pen = crate::month::facility::prepay_penalty(&l, bal, month, &s.econ) + crate::month::facility::file_due(&l);
            ret(serde_json::json!({ "balance": bal, "penalty": pen, "due": bal + pen }))
        }
        // read only: paydownDue(s, bbl, amount), what paying that much of a building's loan takes today, as `paydownLoan`
        // charges it. All of the loan is `payOffLoan`: any mezzanine loan is paid off with it
        "paydownDue" => {
            let (b, amt) = (text(args, 0), round(num(args, 1)));
            let (balance, penalty, file) = match s.holdings.get(&b).and_then(|h| h.loan.val().map(|l| (h, l))) {
                Some((h, l)) if amt >= round(l.balance.0) => { let (bal, pen) = crate::month::facility::stack_payoff(h, s.month.0, &s.econ); (bal, pen, crate::month::facility::file_due_on(h)) }
                Some((_, l)) if amt > 0.0 => (amt, crate::month::facility::prepay_penalty(l, amt, s.month.0, &s.econ), 0.0),
                _ => (0.0, 0.0, 0.0),
            };
            ret(serde_json::json!({ "balance": balance, "penalty": penalty, "file": file, "due": balance + penalty }))
        }
        "facilityMetrics" => {
            let v = with_town(s, |s, dv, p, snap| {
                if s.facility.is_none() { return serde_json::json!({ "value": 0, "noi": 0, "dscr": null, "ltv": null, "debtYield": null, "annualDs": 0, "testsLtv": false, "saleM": null, "penalty": 0 }); }
                let (value, noi, dscr, ltv) = crate::month::facility::facility_metrics(s, dv, p, snap);
                let f = s.facility.as_ref().unwrap();
                serde_json::json!({ "value": value, "noi": noi, "dscr": dscr, "ltv": ltv, "debtYield": if f.balance.0 > 0.0 { Some(noi / f.balance.0) } else { None }, "annualDs": f.monthlyPmt.0 * 12.0,
                    "testsLtv": crate::month::facility::ltv_tested(f), "saleM": crate::month::facility::sale_month(f), "penalty": crate::month::facility::pool_due(f, s.month.0, &s.econ).1 })
            });
            ret(v)
        }
        // read only: what the pool's tests would take from cash on today's readings (month/facility.rs cure_of)
        "facilityCureNeed" => {
            let v = with_town(s, |s, dv, p, snap| {
                if s.facility.is_none() { return 0.0; }
                let (value, noi, dscr, ltv) = crate::month::facility::facility_metrics(s, dv, p, snap);
                crate::month::facility::cure_of(s, value, noi, dscr, ltv)
            });
            ret(serde_json::json!(v))
        }
        "facilityDrawTerms" => {
            let (draw, rate, io, am, noi, value) = (num(args, 0), num(args, 1), num(args, 2), num(args, 3), num(args, 4), num(args, 5));
            let pmt = crate::month::facility::facility_pmt(draw, rate, io, am);
            let ds = pmt * 12.0;
            // the coverage a loan of that size would have to keep at the lender it is asked of (0: it tests none)
            let keeps = crate::month::poolquote::covenant_at(s, &text(args, 6), num(args, 7), draw, rate, am, noi);
            ret(serde_json::json!({ "keepsDSCR": keeps, "monthlyPmt": pmt, "annualDs": ds, "dscr": if ds > 0.0 { noi / ds } else { 0.0 }, "ltv": if value > 0.0 { draw / value } else { 0.0 } }))
        }
        "creditBookRoom" => { let r = with_town(s, crate::month::paper::credit_book_room); ret(serde_json::json!(r)) }
        "privateSleeveCapacity" => { let r = with_town(s, crate::month::privatecredit::private_sleeve_capacity); ret(serde_json::json!(r)) }
        "workoutMood" => {
            let (lender, bbl) = (text(args, 0), args.get(1).and_then(|v| v.as_str()).map(|x| x.to_string()));
            let m = crate::month::playerworkout::workout_mood(s, &lender, bbl.as_deref());
            let hand_back = bbl.map_or_else(Default::default, |b| with_town(s, |s, dv, p, snap| crate::month::playerworkout::hand_back_costs(s, dv, p, snap, &b)));
            ret(serde_json::json!({ "willExtend": m.will_extend, "why": m.why, "feePct": m.fee_pct, "bumpPct": m.bump_pct, "paydownPct": m.paydown_pct,
                "handBackTax": hand_back.0.tax(), "handBackLoss": hand_back.1, "handBackOwed": hand_back.2 }))
        }
        // read only: the month a default file comes to a head (playerworkout.rs comes_to_a_head), null where the lender waits
        "workoutHead" => {
            let b = text(args, 0);
            let h = with_town(s, |s, dv, p, snap| crate::month::playerworkout::comes_to_a_head(s, dv, p, snap, &b));
            ret(h.map_or(Value::Null, |h| serde_json::json!({ "m": h.m, "pays": h.pays, "monthly": h.monthly })))
        }
        "pledgeable" => { let v = with_town(s, super::quotes::pledgeable); ret(v) }
        // read only: a deed's debt readings, on its holding or a what-if one the screen passes (args: bbl, holding?)
        "dscr" | "ltv" | "lenderValue" | "nextLenderValue" | "equityCureNeed" | "covenantNoiYr" => {
            let b = text(args, 0);
            let h: Option<Holding> = match args.get(1).filter(|v| !v.is_null()) { Some(v) => serde_json::from_value(v.clone()).ok(), None => s.holdings.get(&b).cloned() };
            let v = with_town(s, |s, dv, p, snap| {
                let (Some(h), Some(rec)) = (h, lots::resolve_rec(p, s, snap, &b)) else { return Value::Null };
                match name {
                    "dscr" => serde_json::json!(crate::month::playerloans::dscr(s, &rec, &h)),
                    "ltv" => serde_json::json!(crate::month::playerloans::ltv(s, dv, &rec, &h)),
                    "lenderValue" => serde_json::json!(crate::month::playerloans::lender_value(s, dv, &rec, &h)),
                    "nextLenderValue" => serde_json::json!(crate::month::playerloans::next_lender_value(s, dv, &rec, &h)),
                    "equityCureNeed" => serde_json::json!(crate::month::playerloans::equity_cure_need(s, dv, &rec, &h, true)),
                    _ => serde_json::json!(credit::covenant_noi_yr(s, &rec, &h)),
                }
            });
            ret(v)
        }
        // read only: the desk list (sim.ts attentionItems), the same list and words the clock stops on (attention.rs)
        "attentionItems" => {
            let v = lots::with_parcels(|p| crate::attention::attention_items(s, Some(p)));
            ret(serde_json::to_value(v).unwrap_or(Value::Null))
        }
        // read only: what stops the clock (sim.ts stopRuleData, stopAt; the month's own rule, attention.rs): the rule
        // at a run's start (args: seen, a list of keys, or null), and what stops it in a later month (args: the rule).
        // A `seen` that is not a list (a Set crosses JSON as {}) answers in TypeScript
        "stopRuleData" => {
            let seen = match args.first() { None | Some(Value::Null) => None, Some(v) => match serde_json::from_value::<Vec<String>>(v.clone()) { Ok(x) => Some(x), Err(_) => return Some(super::unported("a seen that is not a list")) } };
            let r = lots::with_parcels(|p| crate::attention::stop_rule(s, Some(p), seen));
            ret(serde_json::to_value(r).unwrap_or(Value::Null))
        }
        "stopAt" => {
            let Ok(rule) = serde_json::from_value::<crate::attention::StopRule>(args.first().cloned().unwrap_or_default()) else { return Some(super::unported("a rule Rust cannot read")) };
            let it = lots::with_parcels(|p| crate::attention::stop_at(&rule, s, Some(p)));
            ret(serde_json::to_value(it).unwrap_or(Value::Null))
        }
        "buyRateCap" => buy_rate_cap(s, &text(args, 0)),
        "placeMezz" => place_mezz(s, &text(args, 0)),
        // read only: the quote the mezz panel shows
        "mezzQuote" => { let b = text(args, 0); let q = with_town(s, |s, dv, p, snap| mezz_quote(s, dv, p, snap, &b)); Outcome { ret: Some(serde_json::to_value(q).unwrap()), ..Default::default() } }
        _ => return None,
    })
}

/// credit.ts repayLoc: the line paid down from cash, never past the balance or the cash on hand.
pub fn repay_loc(s: &mut GameState, amount: f64) -> Outcome {
    if !(s.loc.balance.0 != 0.0 && !s.loc.balance.0.is_nan()) { return Outcome::err("Line of credit balance is $0."); }
    let amt = min(min(round(amount), s.loc.balance.0), max(0.0, s.cash.0));
    if amt <= 0.0 { return Outcome::err("No cash available for a paydown."); }
    s.loc.balance = JsNum(s.loc.balance.0 - amt);
    s.cash = JsNum(s.cash.0 - amt);
    credit::park_cash(s, amt);
    let text = format!("Line of credit paid down {}. Balance {}.", credit::loc_money(amt), credit::loc_money(s.loc.balance.0));
    news(s, NewsItemKind::Info, text);
    Outcome::ok()
}

fn loc_str(x: f64) -> String { crate::fmt::to_locale_string(x) }
/// debt.ts payOffDue: (balance, what is charged on top of it, due) on a loan paid off this month (facility.rs pay_off_due).
pub(crate) fn pay_off_due(l: &Loan, month: f64, e: &Econ) -> (f64, f64, f64) {
    let (balance, penalty) = crate::month::facility::pay_off_due(l, month, e);
    (balance, penalty, balance + penalty)
}
/// The town the player's actions read: the parcels, the lots' snapshot, the month's desk views.
pub(super) fn with_town<R>(s: &mut GameState, f: impl FnOnce(&mut GameState, &mut streetmonth::DeskViews, &crate::state::JsMap<ParcelRecord>, &mut lots::TownSnap) -> R) -> R {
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
        if let Some(why) = advance_cap_refusal(&before, s) { return Outcome::err(why); }
    }
    o
}
fn pay_off_loan_uncapped(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Outcome {
    let Some(h) = s.holdings.get(bbl).cloned() else { return Outcome::err("You don't own this building.") };
    let Some(loan) = h.loan.val().cloned() else { return Outcome::err("No loan on this building to pay off.") };
    let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { return Outcome::err("Unknown parcel.") };
    if let Some(why) = consent_for(s, Some(&h), Consent::Debt) { return Outcome::err(why); }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) { return Outcome::err("Pledged to your portfolio facility. Release it or repay the facility first."); }
    let month = s.month.0;
    let senior = pay_off_due(&loan, month, &s.econ);
    let mezz = h.mezz.as_ref().and_then(|m| m.val()).filter(|m| m.balance.0 > 0.0).map(|m| pay_off_due(m, month, &s.econ));
    let balance = senior.0 + mezz.map_or(0.0, |m| m.0);
    let penalty = senior.1 + mezz.map_or(0.0, |m| m.1);
    let due = senior.2 + mezz.map_or(0.0, |m| m.2);
    let charges = crate::month::facility::charge_words(penalty, crate::month::facility::file_due_on(&h));
    let clear = |s: &mut GameState| {
        let hm = s.holdings.get_mut(bbl).unwrap();
        hm.loan = crate::state::Nullable::Null;
        if hm.mezz.is_some() { hm.mezz = Some(crate::state::Nullable::Null); }
        if let Some(w) = s.workouts.as_mut() { w.remove(bbl); }
    };
    if balance <= 0.0 {
        clear(s);
        return Outcome { msg: Some("Loan closed at a zero balance.".into()), ..Default::default() };
    }
    let can = credit::fundable_on(s, dv, p, snap, true, bbl);
    if can < due {
        let short = due - can;
        return Outcome::err(if penalty > 0.0 {
            format!("Payoff is ${} (${} balance, ${} {charges}). You are ${} short.", loc_str(due), loc_str(balance), loc_str(penalty), loc_str(short))
        } else { format!("Payoff is ${}. You are ${} short.", loc_str(due), loc_str(short)) });
    }
    let lender = crate::month::playerloans::loan_lender(&loan);
    let paid = credit::pay_on(s, dv, p, snap, due, true, bbl);
    if paid < due { return Outcome::err(format!("Could not fund the ${} payoff.", loc_str(due))); }
    crate::month::playerloans::log_principal(s, -balance, bbl);
    if penalty > 0.0 { crate::month::fund::log_books_deed(s, "debtSvc", penalty, bbl, false); }
    clear(s);
    let addr = if rec.address.is_empty() { bbl.to_string() } else { rec.address.clone() };
    let and_mezz = if mezz.is_some() { " and Cordage (mezzanine loan)" } else { "" };
    let text = if penalty > 0.0 {
        format!("Paid off {addr}: ${} to {lender}{and_mezz}, plus ${} {charges}. The building is free and clear.", loc_str(balance), loc_str(penalty))
    } else { format!("Paid off {addr}: ${} to {lender}{and_mezz}. The building is free and clear.", loc_str(balance)) };
    news(s, NewsItemKind::Deal, text);
    Outcome { msg: Some(if penalty > 0.0 { format!("Paid off: ${}, including ${} {charges}.", loc_str(due), loc_str(penalty)) } else { format!("Paid off: ${}.", loc_str(due)) }), ..Default::default() }
}

/// The mezzanine loan retired by itself, from cash and the line, on the terms of its own note: what it still charges for
/// leaving early, and what an open default file on it asks. The first loan stays as it is.
pub fn pay_off_mezz(s: &mut GameState, bbl: &str) -> Outcome {
    let before = s.clone();
    let o = with_town(s, |s, dv, p, snap| pay_off_mezz_uncapped(s, dv, p, snap, bbl));
    if o.err.is_none() {
        if let Some(why) = advance_cap_refusal(&before, s) { return Outcome::err(why); }
    }
    o
}
fn pay_off_mezz_uncapped(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Outcome {
    let Some(h) = s.holdings.get(bbl).cloned() else { return Outcome::err("You don't own this building.") };
    let Some(mezz) = h.mezz.as_ref().and_then(|m| m.val()).filter(|m| m.balance.0 > 0.0).cloned() else { return Outcome::err("No mezzanine loan on this building to pay off.") };
    let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { return Outcome::err("Unknown parcel.") };
    if let Some(why) = consent_for(s, Some(&h), Consent::Debt) { return Outcome::err(why); }
    let (balance, penalty, due) = pay_off_due(&mezz, s.month.0, &s.econ);
    let charges = crate::month::facility::charge_words(penalty, crate::month::facility::file_due(&mezz));
    let plus = if penalty > 0.0 { format!(", plus ${} {charges}", loc_str(penalty)) } else { String::new() };
    let can = credit::fundable_on(s, dv, p, snap, true, bbl);
    if can < due { return Outcome::err(format!("Payoff is ${}{plus}. You are ${} short.", loc_str(balance), loc_str((due - can).ceil()))); }
    let paid = credit::pay_on(s, dv, p, snap, due, true, bbl);
    if paid < due { return Outcome::err(format!("Could not fund the ${} payoff.", loc_str(due))); }
    crate::month::playerloans::log_principal(s, -balance, bbl);
    if penalty > 0.0 { crate::month::fund::log_books_deed(s, "debtSvc", penalty, bbl, false); }
    s.holdings.get_mut(bbl).unwrap().mezz = Some(crate::state::Nullable::Null);
    // (a default file on the first loan is that lender's, and stays open)
    if let Some(w) = s.workouts.as_mut() { if w.get(bbl).is_some_and(|w| w.junior == Some(true)) { w.remove(bbl); } }
    let holder = crate::month::playerloans::loan_lender(&mezz);
    let addr = if rec.address.is_empty() { bbl.to_string() } else { rec.address.clone() };
    news(s, NewsItemKind::Deal, format!("Paid off the mezzanine loan on {addr}: ${} to {holder}{plus}. First mortgage unchanged.", loc_str(balance)));
    Outcome { msg: Some(format!("Mezzanine loan paid off: ${}.", loc_str(due))), ..Default::default() }
}

/// debt.ts paydownLoan (withinAdvanceCap over paydownLoanUncapped): a partial prepayment from cash and the line,
/// the paper's own prepayment terms on the dollars that leave early, the payment recast, and a breached covenant
/// lifted where the smaller loan is back onside.
pub fn paydown_loan(s: &mut GameState, bbl: &str, amount: f64) -> Outcome {
    let before = s.clone();
    let o = with_town(s, |s, dv, p, snap| paydown_loan_uncapped(s, dv, p, snap, bbl, amount));
    if o.err.is_none() {
        if let Some(why) = advance_cap_refusal(&before, s) { return Outcome::err(why); }
    }
    o
}
fn paydown_loan_uncapped(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str, amount: f64) -> Outcome {
    let Some(h0) = s.holdings.get(bbl).cloned() else { return Outcome::err("You don't own this building.") };
    let Some(loan0) = h0.loan.val().cloned() else { return Outcome::err("No loan on this building to pay down.") };
    if let Some(why) = consent_for(s, Some(&h0), Consent::Debt) { return Outcome::err(why); }
    let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { return Outcome::err("Unknown parcel.") };
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) { return Outcome::err("Pledged to your portfolio facility. Pay down the facility instead."); }
    let amt = round(amount);
    if !amt.is_finite() || amt <= 0.0 { return Outcome::err("Enter an amount above $0."); }
    let bal = round(loan0.balance.0);
    if amt >= bal { return Outcome::err("That is the full balance. Use Pay off."); }
    let penalty = crate::month::facility::prepay_penalty(&loan0, amt, s.month.0, &s.econ);
    let charges = crate::month::facility::charge_words(penalty, 0.0);
    let due = amt + penalty;
    let room = credit::fundable_on(s, dv, p, snap, true, bbl);
    if room < due {
        let pen = if penalty > 0.0 { format!(" (${} plus ${} {charges})", loc_str(amt), loc_str(penalty)) } else { String::new() };
        return Outcome::err(format!("Paydown takes ${}{pen}. You have ${} ({}).", loc_str(due), loc_str(max(0.0, round(room))), credit::pot_words(s, dv, p, snap, bbl)));
    }
    let paid = credit::pay_on(s, dv, p, snap, due, true, bbl);
    if paid < due { return Outcome::err(format!("Could not fund the ${} from cash and available credit.", loc_str(due))); }
    crate::month::playerloans::log_principal(s, -amt, bbl);
    if penalty > 0.0 { crate::month::fund::log_books_deed(s, "debtSvc", penalty, bbl, false); }
    let month = s.month.0;
    {
        let l = s.holdings.get_mut(bbl).unwrap().loan.val_mut().unwrap();
        // the missed payments are what is paid first
        let behind = min(amt, l.pastDue.map_or(0.0, |v| v.0));
        crate::month::playerloans::pay_past_due(l, behind);
        l.balance = JsNum(max(0.0, l.balance.0 - (amt - behind)));
        crate::month::signing::recast_payment(l, month);
    }
    // an open default file asks for what is owed now: the button stood at $1.81M with $1.66M owed, and off until cash covered it
    crate::month::playerworkout::refresh_cure_amount(s, dv, p, snap, bbl);
    crate::month::playerloans::sync_file_due(s, bbl);
    let h = s.holdings.get(bbl).unwrap().clone();
    let loan = h.loan.val().unwrap().clone();
    let lender = crate::month::playerloans::loan_lender(&loan);
    let rec_now = lots::resolve_rec(p, s, snap, bbl);
    let addr = rec_now.as_ref().map_or(bbl.to_string(), |r| r.address.clone());
    let mut cured = false;
    if let Some(rn) = &rec_now {
        if loan.dscrFail == Some(true) || loan.breachMs.map_or(0.0, |v| v.0) > 0.0 {
            // on the payment the test it failed was read on (the last interest-only month's is interest only)
            let mut tested = h.clone();
            if let Some(l) = tested.loan.val_mut() { l.monthlyPmt = JsNum(crate::month::signing::tested_payment_on(&loan, loan.balance.0, month)); }
            let d2 = if loan.minDSCR.0 > 0.0 && loan.dscrFail == Some(true) { crate::month::playerloans::dscr(s, rn, &tested) } else { None };
            let l2 = if crate::month::playerloans::ltv_tested(&loan) { crate::month::playerloans::ltv(s, dv, rn, &h) } else { None };
            if d2.is_none_or(|d| d >= crate::month::playerloans::sweep_ends_at(&loan)) && l2.is_none_or(|l| l <= loan.maxLTV.0) {
                let l = s.holdings.get_mut(bbl).unwrap().loan.val_mut().unwrap();
                l.sweep = false; l.cleanQs = JsNum(0.0); l.breachMs = Some(JsNum(0.0)); l.dscrFail = None;
                cured = true;
            }
        }
    }
    let _ = rec;
    let l = s.holdings.get(bbl).unwrap().loan.val().unwrap().clone();
    let pen_txt = if penalty > 0.0 { format!(", plus ${} {charges}", loc_str(penalty)) } else { String::new() };
    let text = format!("Paid down the {lender} loan on {addr} by ${}{pen_txt}. Balance ${}, debt service ${}/mo.{}", loc_str(amt),
        loc_str(round(l.balance.0)), loc_str(l.monthlyPmt.0), if cured { " Covenants met, cash sweep lifted." } else { "" });
    news(s, NewsItemKind::Deal, text);
    let pen_msg = if penalty > 0.0 { format!(" (plus ${} {charges})", loc_str(penalty)) } else { String::new() };
    Outcome { msg: Some(format!("Paid down ${}{pen_msg}. Debt service ${}/mo.", loc_str(amt), loc_str(l.monthlyPmt.0))), ..Default::default() }
}

/// debt.ts MezzQuote.
#[derive(Clone, Debug, serde::Serialize)]
#[allow(non_snake_case)]
pub struct MezzQuote { pub available: bool, pub principal: f64, pub ratePct: f64, pub points: f64, pub termM: f64, pub ltvCombined: f64,
    #[serde(skip_serializing_if = "Option::is_none")] pub why: Option<String> }
const MEZZ_SENIOR_OK: [&str; 4] = ["savings", "harbor", "pelican", "conduit"];

/// The income a second loan needs, over the payments on both loans with each paid down over 30 years, when it is written and
/// at every test after: Greystone's sheet for one behind an agency loan asks 1.10 of the two together on a 30-year schedule.
/// https://www.greystone.com/wp-content/uploads/2020/06/Fannie-Mae-Greystone-Mezzanine-Loan-Term-Sheet.pdf
pub const MEZZ_MIN_DSCR: f64 = 1.10;
/// A year's payments on a loan paid down over that time.
pub fn service_30(balance: f64, rate_pct: f64) -> f64 { 12.0 * crate::month::quote::monthly_payment(balance, rate_pct, 30.0) }
/// debt.ts mezzQuote: what Cordage would put behind a clean bank senior: the least of what the value, the income and the
/// yield on both loans leave it.
pub fn mezz_quote(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> MezzQuote {
    use crate::month::{playerquote as pq, quote as qt, pricing};
    let empty = |why: &str| MezzQuote { available: false, principal: 0.0, ratePct: 0.0, points: 0.025, termM: 84.0, ltvCombined: 0.0, why: Some(why.to_string()) };
    let (Some(h), Some(rec)) = (s.holdings.get(bbl).cloned(), lots::resolve_rec(p, s, snap, bbl)) else { return empty("You don't own this building.") };
    let Some(loan) = h.loan.val().cloned() else { return empty("Mezzanine debt needs a first mortgage ahead of it. This building has none.") };
    if h.mezz.as_ref().and_then(|m| m.val()).is_some_and(|m| m.balance.0 > 0.0) { return empty("This building already has a mezzanine loan."); }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) { return empty("Pledged to your portfolio facility. Release it first."); }
    if s.workouts.as_ref().is_some_and(|w| w.get(bbl).is_some()) { return empty("The first mortgage is in workout. No mezzanine loan until it is resolved."); }
    if !MEZZ_SENIOR_OK.contains(&loan.product.as_str()) || loan.holder.as_deref().is_some_and(|x| !x.is_empty()) {
        return empty("Cordage lends only behind a fixed-rate first mortgage held by First Harbor, Alden (30 yr amortization), Pelican or Meridian Street.");
    }
    let product = qt::product_by_id("mezz").expect("the mezz sheet");
    if let Some(why) = pq::closed_why(s, &product) { return empty(&why); }
    if !qt::window_open(s, &product) { return empty("Cordage is not quoting you mezzanine debt at this time."); }
    let (value, held, noi) = mezz_value(s, dv, p, snap, &h, &rec);
    let klass = rec.class.as_str();
    let attach0 = if value > 0.0 { loan.balance.0 / value } else { 0.0 };
    let sheet = qt::stated_ltv(s, &product, Some(klass), Some(h.condition.as_str()), attach0, qt::LossAt::default(), 1.0, false);
    let room = max(0.0, value * sheet - loan.balance.0);
    let whole = |x: f64| (x / 25_000.0).floor() * 25_000.0;
    let rate_at = |s: &GameState, principal: f64| {
        let stack_top = if value > 0.0 { (loan.balance.0 + principal) / value } else { 0.0 };
        let spread = pricing::mezz_spread(s, &product, qt::loan_el(s, &product, stack_top, Some(klass), attach0));
        pricing::bank_rate_pct(s.econ.indexRate.0, spread, pricing::sponsor_standing(s).spread_add, 0.0, 0.0)
    };
    // (its payments are worked out at the rate of the most the value allows, the dearest there is: a smaller loan costs no more)
    let by_income = max(0.0, (max(0.0, noi) / MEZZ_MIN_DSCR - service_30(loan.balance.0, loan.ratePct.0)) / service_30(1.0, rate_at(s, whole(room))));
    let by_yield = max(0.0, max(0.0, noi) / product.debt_yield - loan.balance.0);
    let principal = whole(min(room, min(by_income, by_yield)));
    if principal < 250_000.0 {
        let left = "which leaves less than its $250K minimum behind your first mortgage";
        return empty(&if whole(room) < 250_000.0 { format!("Cordage caps combined LTV at {}%, {left}.", crate::fmt::to_fixed(sheet * 100.0, 0)) }
            else if by_income <= by_yield { format!("Cordage needs income of {}x the payments on both loans, {left}.", crate::fmt::to_fixed(MEZZ_MIN_DSCR, 2)) }
            else { format!("Cordage needs income of {}% of both loans, {left}.", crate::fmt::to_fixed(product.debt_yield * 100.0, 1)) });
    }
    let rate_pct = rate_at(s, principal);
    MezzQuote { available: true, principal, ratePct: rate_pct, points: crate::month::tables::get(crate::month::tables::PRODUCT_POINTS, "mezz").unwrap_or(0.0),
        termM: product.term_m, ltvCombined: (loan.balance.0 + principal) / max(1.0, held), why: None }
}
/// What Cordage lends against: (that, the first lender's appraisal, which the page shows both loans against, the income it
/// counts, less the leases about to end as any lender does). Today's
/// appraisal, and no more than the building cost while it is newly bought, as for any lender (balloon.rs debt_collateral),
/// nor than the first lender holds it at: the two loans went to 108% of the price, and the page promised 91% and then
/// showed 109%.
fn mezz_value(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, h: &Holding, rec: &ParcelRecord) -> (f64, f64, f64) {
    let c = crate::month::balloon::debt_collateral(s, dv, p, snap, h, rec);
    let held = crate::month::playerloans::lender_value(s, dv, rec, h);
    (min(held, c.cost_cap.map_or(c.value, |k| min(c.value, k))), held, c.noi * c.hair)
}

/// debt.ts placeMezz (withinAdvanceCap over placeMezzUncapped): Cordage's mezz closed behind the senior, the points
/// off the proceeds, the line swept with the idle cash.
pub fn place_mezz(s: &mut GameState, bbl: &str) -> Outcome {
    let before = s.clone();
    let o = with_town(s, |s, dv, p, snap| place_mezz_uncapped(s, dv, p, snap, bbl));
    if o.err.is_none() {
        if let Some(why) = advance_cap_refusal(&before, s) { return Outcome::err(why); }
    }
    o
}
fn place_mezz_uncapped(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Outcome {
    use crate::month::quote as qt;
    let h0 = s.holdings.get(bbl).cloned();
    if let Some(why) = consent_for(s, h0.as_ref(), Consent::Debt) { return Outcome::err(why); }
    let q = mezz_quote(s, dv, p, snap, bbl);
    if !q.available || q.principal < 250_000.0 { return Outcome::err(q.why.unwrap_or_else(|| "No mezzanine loan available.".into())); }
    let rec = lots::resolve_rec(p, s, snap, bbl).expect("a deed the quote read");
    let points = round(q.principal * q.points);
    let net = q.principal - points;
    s.cash = JsNum(s.cash.0 + net);
    crate::month::fund::log_books_deed(s, "borrowed", q.principal, bbl, false);
    crate::month::fund::log_books_deed(s, "debtSvc", points, bbl, false);
    let product = qt::product_by_id("mezz").expect("the mezz sheet");
    let h = s.holdings.get(bbl).unwrap().clone();
    let orig_value = round(mezz_value(s, dv, p, snap, &h, &rec).0);
    let month = s.month.0;
    let mezz: Loan = serde_json::from_value(serde_json::json!({
        "product": "mezz", "holder": "Cordage Debt Partners", "floating": false, "points": q.points, "recourse": false,
        "prepay": "stepdown", "prepayUntilM": month + 48.0, "principal": q.principal, "balance": q.principal, "ratePct": q.ratePct,
        "spread": crate::jsnum::fixed(q.ratePct - s.econ.indexRate.0, 2), "ioUntilM": month + product.io_m, "amortYears": 30,
        "maturityM": month + q.termM, "monthlyPmt": round((q.principal * q.ratePct) / 100.0 / 12.0), "minDSCR": MEZZ_MIN_DSCR, "trap": true,
        "maxLTV": product.max_ltv, "sweep": false, "cleanQs": 0, "originM": month,
    })).expect("the mezz note");
    // a NaN appraisal is saved as null and the key stays (set as JsNum, not through json!)
    let mut mezz = mezz; mezz.origValue = Some(JsNum(orig_value));
    crate::month::lenderfile::note_borrowed(s, "Cordage Debt Partners", q.principal);
    s.holdings.get_mut(bbl).unwrap().mezz = Some(crate::state::Nullable::Val(mezz));
    let cr0 = s.creditRec.clone();
    s.creditRec = Some(crate::month::rivaldebt::note_loan_closed(s, cr0, q.termM));
    let text = format!("Mezzanine loan closed · {} · Cordage · {} at {}%, {} points, due {}. Net proceeds {}.", rec.address, crate::month::demand::money(q.principal),
        crate::fmt::to_fixed(q.ratePct, 2), crate::fmt::to_fixed(q.points * 100.0, 1), crate::month::econ::month_label(month + q.termM), crate::month::demand::money(net));
    news(s, NewsItemKind::Deal, text);
    crate::month::loc::sweep_loc_idle_cash(s, true);
    Outcome { msg: Some(format!("Mezzanine loan closed: {}.", crate::month::demand::money(q.principal))), ..Default::default() }
}

/// debt.ts buyRateCap: a three-year cap on a floating loan's index, its premium from cash then the line.
pub fn buy_rate_cap(s: &mut GameState, bbl: &str) -> Outcome {
    with_town(s, |s, dv, p, snap| {
        let (Some(h), Some(rec)) = (s.holdings.get(bbl).cloned(), lots::resolve_rec(p, s, snap, bbl)) else { return Outcome::err("You don't own this building.") };
        let Some(loan) = h.loan.val().cloned() else { return Outcome::err("No loan on this building to cap.") };
        if !loan.floating.unwrap_or(loan.product == "float") { return Outcome::err("This loan is fixed rate. Rate caps are for floating loans."); }
        if loan.cap.is_some() { return Outcome::err("This loan already has a rate cap."); }
        let Some((cost, cap)) = crate::month::ratecap::next_of(s, &loan) else { return Outcome::err("No rate cap is sold on a loan past its due date or behind on its payments.") };
        let total = credit::fundable_on(s, dv, p, snap, true, bbl);
        if total < cost {
            let m = crate::month::demand::money;
            return Outcome::err(format!("The rate cap costs {}. You have {} ({}).", m(cost), m(total), credit::pot_words(s, dv, p, snap, bbl)));
        }
        credit::fund_and_book(s, dv, p, snap, cost, "debtSvc", true, Some(bbl));
        let (strike, until) = (cap.strike.0, cap.expiresM.0);
        if let Some(l) = s.holdings.get_mut(bbl).and_then(|h| h.loan.val_mut()) { l.cap = Some(cap); }
        news(s, NewsItemKind::Deal, format!("Rate cap bought on {}: {}% strike until {}, {}.", rec.address, crate::fmt::to_fixed(strike, 2), crate::month::econ::month_label(until), crate::month::demand::money(cost)));
        Outcome::default()
    })
}

/// debt.ts refinance (withinAdvanceCap over refinanceUncapped): the deed's stack retired into a new senior on a
/// sheet the player picks, at `lev` of what it will lend; a pledged deed's release paid at the same table.
pub fn refinance(s: &mut GameState, bbl: &str, product_id: &str, lev: f64) -> Outcome {
    let before = s.clone();
    let o = with_town(s, |s, dv, p, snap| refinance_uncapped(s, dv, p, snap, bbl, product_id, lev));
    if o.err.is_none() {
        if let Some(why) = advance_cap_refusal(&before, s) { return Outcome::err(why); }
    }
    o
}
fn refi_charges(h: &Holding, penalty: f64) -> &'static str { crate::month::facility::charge_words(penalty, crate::month::facility::file_due_on(h)) }
#[allow(clippy::too_many_arguments)]
fn refinance_uncapped(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str, product_id: &str, lev: f64) -> Outcome {
    use crate::month::{balloon, liquid, playerquote as pq, quote as qt, refi, networth, playerloans, demand::money};
    let (Some(h), Some(rec)) = (s.holdings.get(bbl).cloned(), lots::resolve_rec(p, s, snap, bbl)) else { return Outcome::err("You don't own this building.") };
    let release = refi::release(s, dv, p, snap, bbl);
    let Some(product) = qt::product_by_id(product_id) else { return Outcome::err("Pick an available lender.") };
    let label = crate::month::tables::PRODUCT_FULL_LABELS.iter().find(|x| x.0 == product.id).map_or("", |x| x.1);
    if product.mezz { return Outcome::err("This is a mezzanine loan. Use Place mezz."); }
    if let Some(why) = pq::closed_why(s, &product) { return Outcome::err(why); }
    let coll = balloon::debt_collateral(s, dv, p, snap, &h, &rec);
    let value = match coll.cost_cap { Some(cap) if qt::loss_class_of(&product) != "junior" => min(coll.value, cap), _ => coll.value };
    if !qt::on_income(&product) && !coll.vacant_dirt {
        return Outcome::err(if h.groundLeased == Some(true) { "Land loans are for vacant land. This site is ground leased, so use a lender on income property." } else { "Land loans are for vacant land. This site has a building." });
    }
    if qt::on_income(&product) && coll.vacant_dirt { return Outcome::err("Vacant land with no income. Only a land loan is available."); }
    let klass = Some(coll.quote_class.as_str());
    let cond = Some(h.condition.as_str());
    let read = qt::Reading { condition: cond, cheap: balloon::cheap(&rec), kept: coll.hair };
    let nw = networth::net_worth(s, dv, p, snap);
    let owed = playerloans::owed_on(s, &h);
    let old = owed.as_ref().map(|o| (o.0.as_str(), o.1, o.2));
    let full = pq::quote_over(s, &product, value, coll.noi, klass, coll.stab, cond, Some(nw), Some(coll.value), old);
    // (the most it writes, as the card shows it, and then what the loan asked for leaves you: a smaller one takes more of your cash)
    let (held, to_go) = (credit::fundable_on(s, dv, p, snap, true, bbl), release.map_or(0.0, |r| r.total()));
    let sized = round(full.principal * coll.hair);
    let purse = refi::purse(s, &h, to_go, held, &product, sized, f64::INFINITY);
    let (most, mut cash_short) = liquid::writes(&s.econ, &product, sized, full.rate_pct, Some(purse));
    let principal = round(most * max(0.0, min(1.0, lev)));
    if principal > 0.0 { cash_short = liquid::writes(&s.econ, &product, principal, full.rate_pct, Some(refi::purse(s, &h, to_go, held, &product, principal, principal))).1; }
    if cash_short > 0.0 { return Outcome::err(liquid::words(&product, cash_short)); }
    let (rate_pct, _, offers) = crate::month::buy::player_rate_offers(s, &product, full.rate_pct, principal, value, coll.noi, read, klass, coll.stab, Some(nw), Some(purse), Some(coll.value), old);
    let senior_bal = h.loan.val().map_or(0.0, |l| l.balance.0);
    let mezz_bal = h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0);
    let old_bal = senior_bal + mezz_bal;
    let (fee, penalty) = refi::refi_cost(s, &h, &product, principal);
    let charges = refi_charges(&h, penalty);
    let cap_premium = crate::month::ratecap::on_new(&s.econ, &product, principal);
    if principal < 100_000.0 { return Outcome::err("Loan sizes under the $100K minimum."); }
    if principal < balloon::least_loan(s, &product) { return Outcome::err(format!("{} has a {} minimum. This loan sizes to {}.", product.lender, money(qt::loan_min(s, &product)), money(principal))); }
    if let Some(why) = refi::no_op_refi_why(s, &h, release.is_some(), &product, principal, rate_pct) { return Outcome::err(why); }
    let release_price = release.map_or(0.0, |r| r.total());
    let need = max(0.0, old_bal + release_price + fee - principal);
    if need > 0.0 && credit::fundable_on(s, dv, p, snap, true, bbl) < need {
        let yieldmaint = h.loan.val().is_some_and(|l| matches!(l.prepay, Some(crate::state::types::LoanPrepay::Yieldmaint)));
        return Outcome::err(if penalty > 0.0 {
            format!("You need {} at closing beyond the new loan, more than your cash and available credit. That includes {} {charges}{}.", money(need), money(penalty), if yieldmaint { " (yield maintenance)" } else { "" })
        } else if mezz_bal > 0.0 { format!("You need {} at closing beyond the new loan, more than your cash and available credit. The payoff covers both the first mortgage and the mezzanine loan.", money(need)) }
        else if release_price > 0.0 { format!("You need {} at closing beyond the new loan, more than your cash and available credit. That includes {} to release the building from the facility.", money(need), money(release_price)) }
        else { format!("You need {} at closing beyond the new loan, more than your cash and available credit.", money(need)) });
    }
    if !qt::window_open(s, &product) || !read.taken(&product) { return Outcome::err("This lender declined the loan."); }
    let mut new_loan = balloon::write_note(s, &product, value, coll.noi, cond, klass, principal, rate_pct, &offers);
    crate::month::lenderfile::note_borrowed(s, product.lender, new_loan.balance.0);
    crate::month::rivaldebt::lead_yours(s, bbl, &mut new_loan);
    let net_draw = principal - old_bal;
    s.cash = JsNum(s.cash.0 + (net_draw - fee));
    let ps = crate::month::sale::partner_share(s, &h);
    if ps > 0.0 {
        let part = round((net_draw - fee) * ps);
        if part > 0.0 { s.cash = JsNum(s.cash.0 - part); crate::month::fund::log_books_deed(s, "lpDistributed", part, bbl, false); }
        else if part < 0.0 { s.cash = JsNum(s.cash.0 - part); crate::month::fund::log_books_deed(s, "lpCalled", -part, bbl, false); }
    }
    if let (Some(r), true) = (release, s.facility.is_some()) {
        s.cash = JsNum(s.cash.0 - r.total());
        playerloans::log_principal(s, -r.principal, bbl);
        if r.penalty > 0.0 { crate::month::fund::log_books_deed(s, "debtSvc", r.penalty, bbl, false); }
        refi::let_go(s, bbl, r.principal);
    }
    // The loan's money lands before its costs leave: on a fund's building the fee comes out of the proceeds, and the
    // investors are called, or your line drawn, only for what they do not cover.
    playerloans::log_principal(s, net_draw, bbl);
    crate::month::fund::log_books_deed(s, "debtSvc", fee, bbl, false);
    credit::cover_cash_shortfall(s, dv, p, snap);
    {
        let h = s.holdings.get_mut(bbl).unwrap();
        h.loan = crate::state::Nullable::Val(new_loan);
        // the new lender's own appraisal stands: in the old one's yearly month its figure was kept, and a loan could open in breach
        (h.apprV, h.apprM) = (None, None);
        if h.mezz.is_some() { h.mezz = Some(crate::state::Nullable::Null); }
    }
    if let Some(w) = s.workouts.as_mut() { w.remove(bbl); }
    let mut text = format!("Refinanced {}: {} at {}% ({label})", rec.address, money(principal), crate::fmt::to_fixed(rate_pct, 2));
    if mezz_bal > 0.0 { text += &format!(", {} mezzanine loan repaid", money(mezz_bal)); }
    if penalty > 0.0 { text += &format!(", {} {charges}", money(penalty)); }
    if cap_premium > 0.0 { text += &format!(", {} rate cap", money(cap_premium)); }
    if let Some(r) = release { text += &if r.unwind { format!(", facility repaid in full ({})", money(r.total())) } else { format!(", {} facility release price", money(r.total())) }; }
    text += ".";
    news(s, NewsItemKind::Deal, text);
    crate::month::loc::sweep_loc_idle_cash(s, true);
    Outcome::default()
}

/// facility.ts openFacility: the pledged deeds' mortgages and mezz repaid out of a crossed facility's proceeds
/// at `lev` of the borrowing base (a live facility refinanced at the same table); a shortfall from cash, then the line.
pub fn open_facility(s: &mut GameState, bbls: &[String], product_id: &str, lev: f64) -> Outcome {
    use crate::month::{facility as fy, demand::money};
    with_town(s, |s, dv, p, snap| {
        if crate::month::poolquote::duplicate_collateral(bbls) { return Outcome::err("A building can be pledged only once."); }
        if bbls.iter().any(|b| s.holdings.get(b).is_none()) { return Outcome::err("You must own every pledged building."); }
        for b in bbls {
            let Some(rec) = crate::month::lots::resolve_rec(p, s, snap, b) else { return Outcome::err("Unknown parcel.") };
            if let Some(why) = super::quotes::pledge_bar(s, &rec, s.holdings.get(b).unwrap()) { return Outcome::err(format!("{}: {why}", rec.address)); }
        }
        let pool = bbls.to_vec();
        if pool.len() < 2 { return Outcome::err("Pledge at least 2 buildings."); }
        let quotes = crate::month::poolquote::facility_quotes(s, dv, p, snap, &pool);
        let Some(q) = quotes.into_iter().find(|x| x.product_id == product_id) else { return Outcome::err("That lender does not offer facilities.") };
        if !q.available { return Outcome::err(q.why.clone().unwrap_or_else(|| "That lender declined this pool.".into())); }
        let draw = (q.base * max(0.1, min(1.0, lev))).floor();
        if !(draw > 0.0) { return Outcome::err("This pool's income and value do not support a loan."); }
        if draw < q.least(s) { return Outcome::err(format!("{} writes no loan under {}.", q.lender, money(q.least(s)))); }
        let fees = q.closing_fees(draw);
        let cost = q.payoff + q.penalties + fees;
        if cost > draw && credit::spendable(s, dv, p, snap, true).2 < cost - draw {
            return Outcome::err(format!("The facility is {} short of the existing loans, fees and {} of prepayment penalties. Your cash and available credit do not cover it.", money(cost - draw), money(q.penalties)));
        }
        if draw >= cost { s.cash = JsNum(s.cash.0 + (draw - cost)); } else { credit::fund_cash_need(s, dv, p, snap, cost - draw, true); }
        crate::month::lenderfile::note_borrowed(s, q.lender, draw);
        let replacing = s.facility.is_some();
        fy::cured(s);
        s.facility = None;
        for b in &pool {
            if let Some(h) = s.holdings.get_mut(b) {
                h.loan = crate::state::Nullable::Null;
                if h.mezz.is_some() { h.mezz = Some(crate::state::Nullable::Null); }
            }
            if let Some(w) = s.workouts.as_mut() { w.remove(b); }
        }
        fy::forget_appraisals(s, &pool);
        s.facility = Some(fy::sign(s, &q, draw, pool.clone(), false));
        let rec = s.creditRec.take();
        s.creditRec = Some(crate::month::rivaldebt::note_loan_closed(s, rec, q.term_m));
        for b in &pool { crate::month::deedexit::pool_deed_ledger(s, b); }
        crate::month::fund::log_books(s, "debtSvc", fees + q.penalties);
        { let d = draw - q.payoff; if d != 0.0 && d.is_finite() { crate::month::fund::log_books(s, "borrowed", d); } }
        let fx = crate::fmt::to_fixed;
        let mut text = format!("Facility {} · {} · ${}M on {} buildings at {}% ({}). ", if replacing { "refinanced" } else { "closed" }, q.lender, fx(draw / 1e6, 1), pool.len(), fx(q.rate_pct, 2), q.quality.why);
        if q.payoff > 0.0 {
            text += &format!("${}M of existing loans repaid", fx(q.payoff / 1e6, 1));
            text += &if q.penalties > 0.0 { format!(", {} of prepayment penalties. ", money(q.penalties)) } else { ". ".to_string() };
        }
        text += if q.recourse { "Cross-collateralized, full recourse to you." } else { "Cross-collateralized, non-recourse." };
        news(s, NewsItemKind::Deal, text);
        Outcome::default()
    })
}

/// facility.ts logPrincipal with no deed: the firm's own principal line
fn log_principal_firm(s: &mut GameState, d: f64) {
    if d != 0.0 && d.is_finite() { crate::month::fund::log_books(s, "borrowed", d); }
}

/// facility.ts releaseFromFacility: one deed bought out of the pool at its release price (cash, then the line).
pub fn release_from_facility(s: &mut GameState, bbl: &str) -> Outcome {
    use crate::month::demand::money;
    with_town(s, |s, dv, p, snap| {
        let Some(f) = s.facility.as_ref().filter(|f| f.bbls.iter().any(|b| b == bbl)) else { return Outcome::err("That building is not pledged.") };
        if f.bbls.len() <= 2 && f.balance.0 > 0.0 { return Outcome::err("A facility needs at least 2 buildings. Repay the balance to close it."); }
        let out = crate::month::refi::release_cost(s, dv, p, snap, bbl);
        let price = out.total();
        let (cash, line, total) = credit::spendable(s, dv, p, snap, true);
        if total < price {
            return Outcome::err(format!("Release price is {}. You have {} ({} cash, {} available credit).", money(price), money(total), money(cash), money(line)));
        }
        let paid = credit::fund_cash_need(s, dv, p, snap, price, true);
        let charged = min(paid, out.penalty);
        // (missed payments are what is paid first, and an expense)
        let late = min(paid - charged, s.facility.as_ref().map_or(0.0, crate::month::facility::behind));
        if charged + late > 0.0 { crate::month::fund::log_books(s, "debtSvc", charged + late); }
        log_principal_firm(s, -(paid - charged - late));
        crate::month::refi::let_go(s, bbl, paid - charged);
        let bal = s.facility.as_ref().map_or(0.0, |f| f.balance.0);
        let addr = lots::resolve_rec(p, s, snap, bbl).map_or_else(|| bbl.to_string(), |r| r.address.clone());
        let pen = if charged > 0.0 { format!(", {} of it prepayment penalty", money(charged)) } else { String::new() };
        news(s, NewsItemKind::Info, format!("Facility release · {} · {}{pen}. Balance ${}M.", addr, money(paid), crate::fmt::to_fixed(bal / 1e6, 1)));
        if bal <= 0.0 { news(s, NewsItemKind::Deal, "Facility repaid in full. The buildings are free and clear.".into()); }
        Outcome::default()
    })
}

/// facility.ts refinanceFacility: the same pool rolled onto a desk's new paper at `lev` of its base; a paydown
/// below the old balance from cash then the line, cash out above it.
pub fn refinance_facility(s: &mut GameState, product_id: &str, lev: f64) -> Outcome {
    use crate::month::{facility as fy, demand::money};
    with_town(s, |s, dv, p, snap| {
        let Some(f) = s.facility.as_ref() else { return Outcome::err("No facility to refinance.") };
        let bal0 = f.balance.0;
        let pool: Vec<String> = f.bbls.iter().filter(|b| s.holdings.get(b).is_some()).cloned().collect();
        let quotes = crate::month::poolquote::facility_quotes(s, dv, p, snap, &pool);
        let Some(q) = quotes.into_iter().find(|x| x.product_id == product_id) else { return Outcome::err("That lender does not offer facilities.") };
        if !q.available { return Outcome::err(q.why.clone().unwrap_or_else(|| "That lender declined this pool.".into())); }
        let draw = (q.base * max(0.1, min(1.0, lev))).floor();
        if !(draw > 0.0) { return Outcome::err("This pool's income and value do not support a loan."); }
        if draw < q.least(s) { return Outcome::err(format!("{} writes no loan under {}.", q.lender, money(q.least(s)))); }
        let fees = q.closing_fees(draw) + q.penalties;
        let need = max(0.0, bal0 + fees - draw);
        let total = credit::spendable(s, dv, p, snap, true).2;
        let fx = crate::fmt::to_fixed;
        if total < need {
            let mid = if bal0 > draw { format!(" plus a {} paydown ({} will lend ${}M on a ${}M balance)", money(bal0 - draw), q.lender, fx(draw / 1e6, 1), fx(bal0 / 1e6, 1)) }
                else { format!(" less {} of added proceeds", money(draw - bal0)) };
            return Outcome::err(format!("You need {} at closing: {} of fees, points and prepayment penalty{}. You have {}.", money(need), money(fees), mid, money(total)));
        }
        let pmt = fy::facility_pmt(draw, q.rate_pct, q.io_m, q.amort_years);
        let dscr = if pmt * 12.0 > 0.0 { q.noi / (pmt * 12.0) } else { 0.0 };
        let (spent, cash_out, old_bal, old_rate, _) = fy::take_facility_roll(s, dv, p, snap, &q, draw);
        let keeps = s.facility.as_ref().map_or(0.0, |f| f.minDSCR.0);
        let unfunded = max(0.0, (old_bal + fees - draw) - spent);
        let fee_booked = max(0.0, fees - unfunded);
        if fee_booked > 0.0 { crate::month::fund::log_books(s, "debtSvc", fee_booked); }
        log_principal_firm(s, draw - old_bal);
        let text = format!("Facility refinanced · {} · ${}M on {} buildings at {}%, {} yr (was {}%). ${}K/mo, DSCR {}x{}{} Cross-collateralized{}.",
            q.lender, fx(draw / 1e6, 1), pool.len(), fx(q.rate_pct, 2), crate::fmt::number_to_string(round(q.term_m / 12.0)), fx(old_rate, 2),
            crate::fmt::number_to_string(round(pmt / 1000.0)), fx(dscr, 2), if keeps > 0.0 { format!(", min {}x", fx(keeps, 2)) } else { String::new() },
            if cash_out > 0.0 { format!(", {} cash out.", money(cash_out)) } else { ".".into() },
            if q.recourse { ", full recourse to you" } else { "" });
        news(s, NewsItemKind::Deal, text);
        let msg = if cash_out > 0.0 { format!("Refinanced at {}%, {} cash out.", fx(q.rate_pct, 2), money(cash_out)) }
            else { format!("Refinanced at {}%, due {}.", fx(q.rate_pct, 2), crate::month::econ::month_label(s.month.0 + q.term_m)) };
        Outcome { msg: Some(msg), ..Default::default() }
    })
}

/// facility.ts repayFacility (with the parcels, as the screen calls it): the balance paid down from cash, and the line when
/// the owner says so. Missed payments are what is paid first; the rest carries the loan's prepayment charge on top. What
/// passes the tests again lifts the sweep this month. A loan its lender has filed on is brought back by all that was missed,
/// and one past its date by the whole balance.
pub fn repay_facility(s: &mut GameState, amount: f64, use_line: bool) -> Outcome {
    use crate::month::{facility as fy, demand::money, playerloans as pl};
    with_town(s, |s, dv, p, snap| {
        let Some(f) = s.facility.clone() else { return Outcome::err("No facility.") };
        let (bal, accel, behind) = (f.balance.0, f.accelM.is_some(), fy::behind(&f));
        let missed = accel && f.accelWhy == Some(crate::state::types::FacilityAccelWhy::Arrears);
        // (a page rounds the balance it offers to repay)
        let asked = max(0.0, amount).floor();
        let want = if asked >= bal.floor() { bal } else { asked };
        let room = credit::spendable(s, dv, p, snap, use_line).2;
        if want <= 0.0 || room <= 0.0 { return Outcome::err("No funds available for a paydown."); }
        if accel && want < bal && !missed { return Outcome::err("The lender has filed to foreclose on the facility. Repay the full balance or refinance with another lender."); }
        if missed && want < behind { return Outcome::err(format!("The lender has filed to foreclose on the facility. It stops for all the missed payments and default interest, {}, or the full balance.", money(behind))); }
        let penalty = fy::pool_penalty(&f, want, s.month.0, &s.econ);
        let due = want + penalty;
        if room < due.ceil() {
            let pen = if penalty > 0.0 { format!(" ({} plus {} prepayment penalty)", money(want), money(penalty)) } else { String::new() };
            return Outcome::err(format!("Paydown takes {}{pen}. You have {}.", money(due), money(room)));
        }
        let paid = credit::fund_cash_need(s, dv, p, snap, due, use_line) - penalty;
        let late = min(paid, behind);
        if penalty + late > 0.0 { crate::month::fund::log_books(s, "debtSvc", penalty + late); }
        log_principal_firm(s, -(paid - late));
        {
            let f = s.facility.as_mut().unwrap();
            fy::pay_behind(f, late);
            f.balance = JsNum(max(0.0, f.balance.0 - (paid - late)));
        }
        let pen = if penalty > 0.0 { format!(", plus {} prepayment penalty", money(penalty)) } else { String::new() };
        if s.facility.as_ref().unwrap().balance.0 <= 0.0 {
            fy::cured(s);
            s.facility = None;
            news(s, NewsItemKind::Deal, format!("Facility repaid in full{pen}{}. The buildings are free and clear.", if accel { " ahead of the foreclosure sale" } else { "" }));
            return Outcome::default();
        }
        let up_to_date = late > 0.0 && !(fy::behind(s.facility.as_ref().unwrap()) > 0.0);
        if up_to_date { fy::current_again(s); }
        fy::recast(s);
        let (_, _, dscr, ltv) = fy::facility_metrics(s, dv, p, snap);
        let f2 = s.facility.as_mut().unwrap();
        let note = fy::note_of(f2);
        let passes = (f2.minDSCR.0 <= 0.0 || dscr.is_none_or(|d| d >= pl::sweep_ends_at(&note))) && (!fy::ltv_tested(f2) || ltv.is_none_or(|l| l <= f2.maxLTV.0));
        let met = f2.breachedSince.is_some() && passes;
        if met { fy::tests_met(f2); f2.dscrFail = None; }
        let on = f2.sweep == Some(true);
        news(s, NewsItemKind::Deal, format!("Facility paid down {}{pen}.{}{}", money(paid), if up_to_date { " Missed payments made up, the loan is current." } else { "" },
            if met { if on { " Covenants met. The cash sweep stays on for the default." } else { " Covenants met, cash sweep lifted." } } else { "" }));
        Outcome::default()
    })
}

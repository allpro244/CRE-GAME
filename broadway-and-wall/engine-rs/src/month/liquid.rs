//! CASH LEFT AFTER THE CLOSING. The agency lends only to a borrower that still has nine months of the new loan's payments
//! once it has closed: "the combined post-closing liquid assets (excluding any Small Mortgage Loan cash-out proceeds) of the
//! Borrower and all Key Principals equal at least 9 monthly payments of P&I". Nobody asked: a $10M apartment loan closed with
//! $1,000 left in the bank. Fannie Mae's multifamily guide, 910.06. https://mfguide.fanniemae.com/fnmf-pdf/download/3871
//!
//! What counts is cash, investors' undrawn commitments and undrawn credit, the three a mortgage's guaranty adds up (there the
//! credit is a fund's own line): https://www.sec.gov/Archives/edgar/data/908311/000090831124000069/exhibit102-dbxsheratongran.htm
//! A judgement: the guide does not say whether a bank line counts, and one broker says it does not
//! (https://caffreyloans.com/fannie-mae-multifamily-affordable-housing/). It counts here because the game pays your spare cash
//! into the line every month (loc.rs sweep_loc_idle_cash).
//!
//! It is a condition to close, for you, the firms and the private owners alike: the lender holds none of it. The bond lender
//! and the insurers ask for no such multiple in any loan document found, so theirs is not made up here.
use crate::jsnum::{max, min};
use crate::state::types::{Econ, GameState};
use super::quote::{self, Product};
use super::{ratecap, tables as T};

const MONTHS: f64 = 9.0;
/// The lender that asks.
pub fn asks(p: &Product) -> bool { p.lender == "Keystone Agency Finance" }

/// A borrower at the closing table: what it can lay hands on, what the closing takes besides the loan's own points and cap
/// (the price and its costs, or the loan paid off), and the loan it is after (infinite: the most there is).
#[derive(Clone, Copy, Debug)]
pub struct Purse { pub held: f64, pub uses: f64, pub loan: f64 }

/// What paying off a loan takes besides the new one's points and cap: what is owed, and the cost of closing on it.
pub fn payoff(owed: f64) -> f64 { owed * (1.0 + T::REFI_FEE) }
/// What this lender writes of the `offered` loan, and how many dollars the borrower is short where it writes nothing. A loan
/// that puts cash in the borrower's hand is cut to what its own money carries; one it must add to is written or it is not,
/// as a smaller one takes more of its cash.
pub fn writes(e: &Econ, p: &Product, offered: f64, rate_pct: f64, purse: Option<Purse>) -> (f64, f64) {
    let Some(w) = purse.filter(|_| asks(p) && offered > 0.0) else { return (offered, 0.0) };
    let points = T::get(T::PRODUCT_POINTS, p.id).unwrap_or(0.0);
    let need = MONTHS * quote::monthly_payment(1.0, rate_pct, p.amort_years);
    let left = |loan: f64| min(w.held, w.held + loan * (1.0 - points) - ratecap::on_new(e, p, loan) - w.uses);
    let asked = min(offered, w.loan);
    if left(asked) >= need * asked { return (offered, 0.0); }
    let less = (max(0.0, w.held) / need).floor();
    if less > 0.0 && less < asked && left(less) >= need * less { return (less, 0.0); }
    (0.0, need * asked - left(asked))
}
/// ... and why it writes nothing, in words.
pub fn words(p: &Product, short: f64) -> String {
    format!("You would close {} short of the 9 months of debt service {} wants left in cash and credit.", super::demand::money(short), p.lender)
}
/// ... to a firm: its cash and what it can call from its investors, then its line.
pub fn to_firm(s: &GameState, id: &str, p: &Product, offered: f64, rate_pct: f64, uses: f64) -> f64 {
    if !asks(p) || !(offered > 0.0) { return offered; }
    let Some(r) = super::room::rivals_named(s, id).first().copied() else { return offered };
    let at = |held: f64| writes(&s.econ, p, offered, rate_pct, Some(Purse { held, uses, loan: f64::INFINITY })).0;
    let own = r.cash.0 + super::workout::recallable(s, r);
    if at(own) >= offered { return offered; }
    let v = |x: Option<crate::state::JsNum>| x.map_or(0.0, |v| v.0);
    at(own + max(0.0, super::workout::line_room(s, r, v(r.aum), v(r.markNoi), v(r.markLand))))
}
/// ... to a private owner, out of its account and what it has put by. One that has none yet opens it with these months in it (holderbooks.rs).
pub fn owner(s: &GameState, id: &str, uses: f64, loan: f64) -> Option<Purse> {
    s.holderCash.as_ref().and_then(|c| c.get(id)).map(|_| Purse { held: super::privatebuyers::purse(s, id), uses, loan })
}

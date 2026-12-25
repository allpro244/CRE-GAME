//! THE CLIENTS OF A PENSION OR CORE ACCOUNT TAKE MONEY BACK. The account is a slice of what its clients hold, kept near a
//! policy share of the whole. When buildings have run ahead of the rest of their money and the share is over its range, the
//! clients ask the excess back (the denominator effect). The firm pays it from what it has over, and sells for the rest.
//! The register's private institutions have always done this (listings.rs rebalance_sales): the same share, range, month and
//! level for the rest of the money. The firms never did, so in old towns their pension accounts ended with four of the firms' buildings in ten.
//! In life, investors had asked for $20 billion of the US open-end core funds at the end of 2022
//! (https://www.advisorperspectives.com/articles/2023/01/18/investors-seek-to-pull-20-billion-from-core-real-estate-funds).
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsNum;
use super::listings::{eq_index, ALLOC_RANGE, ALLOC_REVIEW_MONTH, RE_ALLOC};

/// Whether the firm runs money its clients can ask back: a separate account or an open-end fund.
fn has_clients(s: &GameState, r: &Rival) -> bool { matches!(super::mind::mind_of(s, r).capital, CapitalSource::PensionSma | CapitalSource::CoreOpenEnd) }

/// The clients' yearly review of the account.
pub(super) fn review(s: &mut GameState, i: usize, aum: f64) {
    if s.month.0.rem_euclid(12.0) != ALLOC_REVIEW_MONTH || !has_clients(s, &s.rivals[i]) { return; }
    let eq = eq_index(&s.econ);
    let r = &mut s.rivals[i];
    let nav = max(0.0, aum - r.debt.0 + r.cash.0);
    let paid_in = r.record.as_ref().map_or(0.0, |x| x.fIn.0);
    // money they put in came out of a purse of its own, at the policy share; money handed back joins the rest
    let rest = |x: f64| x * (1.0 - RE_ALLOC) / RE_ALLOC;
    let other = match &r.clients {
        None => rest(nav),
        Some(c) => max(0.0, c.other.0 * eq / c.eq.0 + rest(max(0.0, paid_in - c.paidIn.0)) + c.back.0),
    };
    let all = nav + other;
    let due = if all > 0.0 && nav / all > RE_ALLOC + ALLOC_RANGE { round(nav - RE_ALLOC * all) } else { 0.0 };
    r.clients = Some(RivalClients { eq: JsNum(eq), other: JsNum(round(other)), paidIn: JsNum(paid_in), due: JsNum(due), back: JsNum(0.0) });
}
/// What the clients have asked back and not had.
pub(super) fn due(r: &Rival) -> f64 { r.clients.as_ref().map_or(0.0, |c| c.due.0) }
/// `amt` more paid out than the quarter's income: it goes to what they asked back.
pub(super) fn paid_back(r: &mut Rival, amt: f64) {
    if let Some(c) = r.clients.as_mut() { let x = min(c.due.0, max(0.0, amt)); c.due = JsNum(c.due.0 - x); c.back = JsNum(c.back.0 + x); }
}

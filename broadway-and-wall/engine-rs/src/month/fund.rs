//! The player's fund for a month: fund.ts `tickFund` (the pref accrues, the GP
//! advance carries the line's coupon and is repaid from spare cash, the LPA's
//! borrowing cap, the management fee, the LPs' pace review, the quarterly
//! distribution after the investment period, the end of the fund's life) with
//! `settleFund`, `applyDistribute`, `waterfall`, `fundReserve`; `tickTrustNote`
//! (the liquidating trust's note paid down); and notes.ts `tickFirmHeldLoans`
//! (a firm holding the player's loan is paid, or repaid). With types.ts
//! `logBooks` for a line that names no deed, `pnlAdd`, `moveFundCash`,
//! `repayAdvance`, `coShareOn`, syndicate.ts `ffNetwork` and sponsor.ts
//! `markSponsor`. types.ts `mleg` writes only the money audit's probe and
//! leaves the state alone, so it has no port here.
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{max, min, round};
use crate::state::types::{BooksMonth, BooksYear, WorkoutStage, GameState, GameStateFfNetwork, GameStateFundHistoryItem, Holding, NewsItem, NewsItemKind, PlayerFund, PnlYear, SponsorEvent};
use crate::state::{JsMap, JsNum, Nullable};
use super::demand::money;
use super::econ::month_label;
use super::pricing::{loc_rate, sponsor_standing};
use super::tables as T;

fn nz(x: f64) -> f64 { if x.is_nan() { 0.0 } else { x } }
fn or(x: Option<JsNum>, d: f64) -> f64 { match x { Some(v) if !v.0.is_nan() => v.0, _ => d } }
fn plural(n: f64) -> &'static str { if n == 1.0 { "" } else { "s" } }

pub(super) fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    let q = s.month;
    s.news.insert(0, NewsItem { q, kind, text, bbl: None, why: None, lease: None });
}
fn fund(s: &GameState) -> Option<&PlayerFund> { match &s.fund { Some(Nullable::Val(f)) => Some(f), _ => None } }
pub(super) fn fm(s: &mut GameState) -> &mut PlayerFund { match &mut s.fund { Some(Nullable::Val(f)) => f, _ => unreachable!("no fund") } }
pub(crate) fn live(s: &GameState) -> bool { fund(s).is_some_and(|f| f.settled != Some(true)) }

// ── the books ───────────────────────────────────────────────────────────

fn add_opt(x: &mut Option<JsNum>, amt: f64) { *x = Some(JsNum(or(*x, 0.0) + amt)); }
fn add(x: &mut JsNum, amt: f64) { *x = JsNum(nz(x.0) + amt); }
/// logBooks for a line that names no deed: the year's books, the month's, and the income statement.
pub fn log_books(s: &mut GameState, key: &str, amt: f64) {
    super::nwwhy::flow(s, "", key, amt);
    log_books_inner(s, key, amt, true)
}
/// A purchase deposit of the firm's own, lost: a dead-deal cost, in the G&A of the books, with a line of its own in why net
/// worth moved, and how much of the G&A it is beside it (`deposits`), for the statements to take it out.
pub(crate) fn log_lost_deposit(s: &mut GameState, amt: f64) {
    super::nwwhy::flow(s, "", "deposit", amt);
    log_books_inner(s, "ga", amt, true);
    let Some(year) = s.books.last_mut() else { return };
    add_opt(&mut year.deposits, amt);
    let yr = year.yr.0;
    if let Some(e) = s.booksMonthly.as_mut().and_then(|b| b.last_mut()) { add_opt(&mut e.deposits, amt); }
    if let Some(e) = s.pnl.iter_mut().flatten().find(|x| x.yr.0 == yr) { add_opt(&mut e.deposits, amt); }
}
/// A line of the live fund's own money that names no deed: in the books, and only the manager's share of it taxed as
/// the manager's.
pub(crate) fn log_books_fund(s: &mut GameState, key: &str, amt: f64) {
    let gp = fund(s).map_or(0.0, gp_capital_share);
    let sign = if key == "interest" { 1.0 } else if key == "ga" { -1.0 } else { 0.0 };
    pnl_add(s, "taxAdj", sign * amt * gp);
    log_books_inner(s, key, amt, false);
}
/// The bank's interest on the fund's cash, at the rate the bank pays on yours.
pub fn fund_cash_interest(s: &mut GameState) {
    if !live(s) { return; }
    let i = round(super::firmbills::cash_interest_monthly(s, fund(s).unwrap().cash.0));
    if !(i > 0.0) { return; }
    move_fund_cash(fm(s), i, "interest");
    log_books_fund(s, "interest", i);
}
/// A contract's deposit back from escrow, each part to who paid it.
pub(crate) fn return_deposit(s: &mut GameState, t: &crate::state::types::Talks) {
    let dep = or(t.deposit, 0.0);
    let part = if live(s) { min(dep, or(t.fundDeposit, 0.0)) } else { 0.0 };
    if part > 0.0 { move_fund_cash(fm(s), part, "escrow"); }
    s.cash = JsNum(s.cash.0 + dep - part);
}
fn log_books_inner(s: &mut GameState, key: &str, amt: f64, pnl: bool) {
    let yr = (s.month.0 / 12.0).floor();
    let z = JsNum(0.0);
    if s.books.last().is_none_or(|e| e.yr.0 != yr) {
        s.books.push(BooksYear { yr: JsNum(yr), noi: z, debtSvc: z, leasing: z, capex: z, dev: z, taxes: z, bought: z, sold: z, ga: z, interest: z, borrowed: Some(z), lpCalled: Some(z), lpDistributed: Some(z), fees: Some(z), deposits: None });
    }
    let e = s.books.last_mut().unwrap();
    match key {
        "noi" => add(&mut e.noi, amt), "debtSvc" => add(&mut e.debtSvc, amt), "leasing" => add(&mut e.leasing, amt),
        "capex" => add(&mut e.capex, amt), "dev" => add(&mut e.dev, amt), "taxes" => add(&mut e.taxes, amt),
        "bought" => add(&mut e.bought, amt), "sold" => add(&mut e.sold, amt), "ga" => add(&mut e.ga, amt),
        "interest" => add(&mut e.interest, amt), "borrowed" => add_opt(&mut e.borrowed, amt), "lpCalled" => add_opt(&mut e.lpCalled, amt),
        "lpDistributed" => add_opt(&mut e.lpDistributed, amt), "fees" => add_opt(&mut e.fees, amt), _ => unreachable!("books key {key}"),
    }
    let month = s.month;
    let bm = s.booksMonthly.get_or_insert_with(Vec::new);
    if bm.last().is_none_or(|e| e.m.0 != month.0) {
        bm.push(BooksMonth { m: month, noi: z, debtSvc: z, leasing: z, capex: z, dev: z, taxes: z, bought: z, sold: z, ga: z, interest: z, borrowed: Some(z), lpCalled: Some(z), lpDistributed: Some(z), fees: Some(z), deposits: None });
        while bm.len() > 48 { bm.remove(0); }
    }
    let me = bm.last_mut().unwrap();
    match key {
        "noi" => add(&mut me.noi, amt), "debtSvc" => add(&mut me.debtSvc, amt), "leasing" => add(&mut me.leasing, amt),
        "capex" => add(&mut me.capex, amt), "dev" => add(&mut me.dev, amt), "taxes" => add(&mut me.taxes, amt),
        "bought" => add(&mut me.bought, amt), "sold" => add(&mut me.sold, amt), "ga" => add(&mut me.ga, amt),
        "interest" => add(&mut me.interest, amt), "borrowed" => add_opt(&mut me.borrowed, amt), "lpCalled" => add_opt(&mut me.lpCalled, amt),
        "lpDistributed" => add_opt(&mut me.lpDistributed, amt), _ => add_opt(&mut me.fees, amt),
    }
    let pk = match key { "noi" => "noi", "leasing" => "leasing", "capex" => "capex", "ga" => "ga", "interest" => "intInc", "taxes" => "taxes", "fees" => "fees", _ => "" };
    if pnl && !pk.is_empty() { pnl_add(s, pk, amt); }
}
/// types.ts DEED_SIGN: which way a booked dollar moves the owner's account on a deed.
pub fn deed_sign(key: &str) -> f64 {
    match key { "noi" | "sold" | "borrowed" | "lpCalled" => 1.0, "debtSvc" | "leasing" | "capex" | "dev" | "bought" | "lpDistributed" => -1.0, _ => 0.0 }
}
/// tagDeed: the deed's own cash-flow line, one entry a month
pub fn tag_deed(s: &mut GameState, key: &str, amt: f64, bbl: &str) {
    let sign = deed_sign(key);
    if sign == 0.0 || amt == 0.0 || !amt.is_finite() { return; }
    let month = s.month.0;
    let led = s.deedCf.get_or_insert_with(JsMap::new);
    if led.get(bbl).is_none() { led.set(bbl, crate::state::types::DeedLedger { cf: Vec::new(), from: None, pooled: None, plan: None, stamp: None, ox: None }); }
    let l = led.get_mut(bbl).unwrap();
    if key == "bought" && amt > 0.0 && l.from.is_none() { l.from = Some(JsNum(month)); }
    let n = l.cf.len();
    // (sold in the month it was bought: the price paid and the price got are two figures, or the money put in would read as the
    // difference between them)
    let flip = key == "sold" && amt > 0.0 && n == 2 && l.cf[1].0 < 0.0;
    if n >= 2 && l.cf[n - 2].0 == month && !flip { l.cf[n - 1] = JsNum(round((l.cf[n - 1].0 + sign * amt) * 100.0) / 100.0); }
    else { l.cf.push(JsNum(month)); l.cf.push(JsNum(round(sign * amt * 100.0) / 100.0)); }
}
thread_local! {
    /// The player is acting (actions/mod.rs), not the month.
    static ACTING: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// Runs `f` as the player's own act: what a click costs the fund past its money, the click lends it.
pub(crate) fn acting<R>(f: impl FnOnce() -> R) -> R {
    let was = ACTING.replace(true);
    let r = f();
    ACTING.set(was);
    r
}
/// Whether you lend the fund what it is short: always on your own act, in the month only when you said so.
pub(crate) fn lends(s: &GameState) -> bool { ACTING.get() || fund(s).is_some_and(|f| f.lend == Some(true)) }
/// What the fund owes past its cash: its unpaid bills.
pub(crate) fn unpaid(f: &PlayerFund) -> f64 { max(0.0, -f.cash.0) }

/// vehicleCollect: money into a fund deed is the vehicle's (its unpaid bills, then the GP's advance, repaid first)
pub fn vehicle_collect(s: &mut GameState, amt: f64, kind: &str) {
    if !live(s) || !(amt > 0.0) { return; }
    let repay = { let f = fund(s).unwrap(); min(max(0.0, amt - unpaid(f)), max(0.0, or(f.gpAdvance, 0.0))) };
    repay_advance(s, repay);
    let rest = amt - repay;
    s.cash = JsNum(s.cash.0 - rest);
    let f = fm(s);
    move_fund_cash(f, rest, kind);
    add_opt(&mut f.deedSettled, amt);
}
/// vehicleReimburse: money out of a fund deed is the vehicle's (its cash, then a call, then the GP's advance)
pub fn vehicle_reimburse(s: &mut GameState, amt: f64, bbl: &str, kind: &str) -> f64 {
    if !live(s) || !(amt > 0.0) { return 0.0; }
    let (cash, uncalled) = { let f = fund(s).unwrap(); (f.cash.0, f.uncalled.0) };
    let short = amt - max(0.0, cash);
    if short > 0.0 && uncalled > 0.0 {
        let call = min(short, uncalled);
        let m = s.month;
        call_lp(fm(s), call, m, Some(bbl));
        log_books(s, "lpCalled", call);
    }
    // what it has, or the whole bill where nobody lends: the part it cannot pay is a bill it owes
    let pay = if lends(s) { min(amt, max(0.0, fund(s).unwrap().cash.0)) } else { amt };
    move_fund_cash(fm(s), -pay, kind);
    s.cash = JsNum(s.cash.0 + pay);
    let adv = amt - pay;
    let f = fm(s);
    if adv > 0.0 { f.gpAdvance = Some(JsNum(or(f.gpAdvance, 0.0) + adv)); }
    f.deedSettled = Some(JsNum(or(f.deedSettled, 0.0) - amt));
    adv
}
/// What the sale of a building the fund has lost leaves over its debt: the fund's, settled as its other buildings' money is.
pub(super) fn deed_surplus(s: &mut GameState, amt: f64) {
    s.cash = JsNum(s.cash.0 + amt);
    add_opt(&mut fm(s).deedTagged, amt);
    vehicle_collect(s, amt, deed_flow("sold"));
    log_books_fund(s, "sold", amt);
}
/// What a line settled through a fund deed was for, on the fund's own ledger (PlayerFund.flows): building work, a price
/// paid or received and loan money are not the building's rent. "purchase", "sale" and "build" are closings the caller
/// moved itself (move_fund_cash), so these have names of their own.
fn deed_flow(key: &str) -> &'static str {
    match key { "dev" => "works", "bought" => "acquired", "sold" => "proceeds", "borrowed" => "loan", _ => "deed" }
}
fn settle_vehicle_deed_flow(s: &mut GameState, key: &str, amt: f64, bbl: &str) {
    if !live(s) || amt == 0.0 || !amt.is_finite() { return; }
    if key == "lpCalled" || key == "lpDistributed" { return; }
    let sign = deed_sign(key);
    if sign == 0.0 { return; }
    let (owned, co) = match s.holdings.get(bbl) { Some(h) => (h.fundOwned == Some(true), co_share_on(s, h)), None => (false, 0.0) };
    if !owned && !(co > 0.0) { return; }
    let signed = sign * amt;
    if signed > 0.0 { vehicle_collect(s, signed, deed_flow(key)); }
    else {
        vehicle_reimburse(s, -signed, bbl, deed_flow(key));
        if key == "dev" || key == "bought" { let f = fm(s); f.deedInvested = Some(JsNum(or(f.deedInvested, 0.0) - signed)); }
    }
}
/// types.ts logBooks for a line that names a deed: the deed's cash flow, the vehicle's settlement, a syndicate's
/// pending, then the books and the income statement (not on a live fund's own deed)
pub fn log_books_deed(s: &mut GameState, key: &str, amt: f64, bbl: &str, vehicle_direct: bool) {
    tag_deed(s, key, amt, bbl);
    let sgn = deed_sign(key);
    let (held, owned, co) = match s.holdings.get(bbl) { Some(h) => (true, h.fundOwned == Some(true), co_share_on(s, h)), None => (false, false, 0.0) };
    let part = if co > 0.0 { round(amt * co) } else { amt };
    if live(s) && sgn != 0.0 && key != "lpCalled" && key != "lpDistributed" && amt.is_finite() && (if held { owned || co > 0.0 } else { vehicle_direct }) {
        let f = fm(s);
        f.deedTagged = Some(JsNum(or(f.deedTagged, 0.0) + sgn * part));
    }
    if co > 0.0 { settle_vehicle_deed_flow(s, key, part, bbl); }
    else if !vehicle_direct { settle_vehicle_deed_flow(s, key, amt, bbl); }
    if sgn != 0.0 && key != "lpCalled" && key != "lpDistributed" && amt.is_finite() {
        if let Some(syn) = s.syndications.as_mut().and_then(|m| m.get_mut(bbl)) {
            syn.pending = JsNum(syn.pending.0 + sgn * amt);
            syn.tagged = JsNum(syn.tagged.0 + sgn * amt);
        }
    }
    let skip_pnl = s.holdings.get(bbl).is_some_and(|h| h.fundOwned == Some(true)) && live(s);
    if key == "noi" {
        let gp = s.holdings.get(bbl).map_or(0.0, |h| super::monthclose::gp_tax_share(s, h));
        pnl_add(s, "taxAdj", amt * gp);
    }
    // (a fund's own deed moves the fund's cash, and a co-owned one the fund's part of it)
    if !(live(s) && if held { owned } else { vehicle_direct }) { super::nwwhy::flow(s, bbl, key, amt - if co > 0.0 { part } else { 0.0 }); }
    log_books_inner(s, key, amt, !skip_pnl);
}
/// A line of the firm's own books that settles one deed's account with its investors.
pub(super) fn log_books_settled(s: &mut GameState, key: &str, amt: f64, bbl: &str) {
    super::nwwhy::flow(s, bbl, key, amt);
    log_books_inner(s, key, amt, true)
}
/// pnlAdd: a line on this year's income statement (opened on first write).
pub fn pnl_add(s: &mut GameState, key: &str, amt: f64) {
    if amt == 0.0 || !amt.is_finite() { return; }
    let yr = (s.month.0 / 12.0).floor();
    let pnl = s.pnl.get_or_insert_with(Vec::new);
    let i = match pnl.iter().position(|x| x.yr.0 == yr) {
        Some(i) => i,
        None => {
            let z = JsNum(0.0);
            pnl.push(PnlYear { yr: JsNum(yr), rev: z, noi: z, leasing: z, capex: z, ga: z, intInc: z, intExp: z, depr: z, deprFinal: None, taxAdj: None, jv: z, fees: None, taxes: z, deposits: None });
            pnl.sort_by(|a, b| (a.yr.0 - b.yr.0).partial_cmp(&0.0).unwrap_or(std::cmp::Ordering::Equal));
            while pnl.len() > 120 { pnl.remove(0); }
            pnl.iter().position(|x| x.yr.0 == yr).unwrap()
        }
    };
    let e = &mut pnl[i];
    match key {
        "rev" => add(&mut e.rev, amt), "noi" => add(&mut e.noi, amt), "leasing" => add(&mut e.leasing, amt), "capex" => add(&mut e.capex, amt),
        "ga" => add(&mut e.ga, amt), "intInc" => add(&mut e.intInc, amt), "intExp" => add(&mut e.intExp, amt), "depr" => add(&mut e.depr, amt),
        "taxAdj" => add_opt(&mut e.taxAdj, amt), "jv" => add(&mut e.jv, amt), "fees" => add_opt(&mut e.fees, amt), "taxes" => add(&mut e.taxes, amt), _ => unreachable!("pnl key {key}"),
    }
}

// ── the vehicle ─────────────────────────────────────────────────────────

/// `co_share_on` with whether the fund is live already known.
pub(super) fn co_share(h: &Holding, live: bool) -> f64 {
    match h.fundShare { Some(f) if f.0 > 0.0 && f.0 < 1.0 && h.fundOwned != Some(true) && live => f.0, _ => 0.0 }
}
/// coShareOn: the fund's share of a deed it co-owns with the sponsor (0 when it owns it outright or not at all).
pub fn co_share_on(s: &GameState, h: &Holding) -> f64 {
    co_share(h, live(s))
}
pub(crate) fn move_fund_cash(f: &mut PlayerFund, amt: f64, kind: &str) {
    if amt == 0.0 || amt.is_nan() { return; }
    f.cash = JsNum(f.cash.0 + amt);
    let fl = f.flows.get_or_insert_with(JsMap::new);
    let was = fl.get(kind).map_or(0.0, |v| nz(v.0));
    fl.set(kind, JsNum(was + amt));
    if kind == "purchase" || kind == "sale" || kind == "build" { add_opt(&mut f.deedSettled, amt); }
}
pub(super) fn repay_advance(s: &mut GameState, amt: f64) {
    if !(amt > 0.0) { return; }
    let f = fm(s);
    f.gpAdvance = Some(JsNum(or(f.gpAdvance, 0.0) - amt));
    let ip = min(amt, max(0.0, or(f.advInterest, 0.0)));
    if ip > 0.0 {
        f.advInterest = Some(JsNum(or(f.advInterest, 0.0) - ip));
        let gp_share = if f.called.0 > 0.0 { min(1.0, f.gpCommit.0 / f.called.0) } else { 0.0 };
        let lp = ip * (1.0 - gp_share);
        pnl_add(s, "intInc", lp);
        s.feeIncomeYr = Some(JsNum(or(s.feeIncomeYr, 0.0) + lp));
    }
}
pub fn gp_capital_share(f: &PlayerFund) -> f64 { if !(f.called.0 > 0.0) { 0.0 } else { min(1.0, f.gpCommit.0 / f.called.0) } }
/// fund.ts gpInterestInFund: what the co-invest and the promote would take of the vehicle wound up at `nav`.
pub fn gp_interest_in_fund(f: &PlayerFund, nav: f64) -> f64 {
    if f.settled == Some(true) || !(nav > 0.0) { return 0.0; }
    let adv = min(nav, max(0.0, or(f.gpAdvance, 0.0)));
    let rest = nav - adv;
    if !(rest > 0.0) { return adv; }
    let w = waterfall(f, rest);
    // what you would give back of the promote if the fund ended here
    let mut end = f.clone();
    record_distribution(&mut end, &w);
    adv + w.promote + w.to_gp - give_back_due(&end)
}
/// What the investors are still short of, in capital and in their preferred return.
pub(crate) fn lp_short(f: &PlayerFund) -> f64 {
    let capital = max(0.0, f.called.0 - f.gpCommit.0) - (or(f.capReturned, 0.0) - gp_returned(f));
    max(0.0, round(capital)) + max(0.0, round(f.prefAccrued.0 - gp_pref(f)))
}
/// THE PROMOTE COMES BACK: at a fund's end the manager owes its investors what they are short, up to the promote paid
/// (the general partner clawback of a fund agreement). A fund raised before the rule keeps its terms.
pub(crate) fn give_back_due(f: &PlayerFund) -> f64 {
    if f.terms.is_none() { 0.0 } else { min(lp_short(f), max(0.0, round(f.promotePaid.0))) }
}
/// The manager gives it back: his cash to the investors, their pref first, and his fund income this year is less.
fn give_back(s: &mut GameState) {
    let give = give_back_due(fm(s));
    if !(give > 0.0) { return; }
    let m = s.month;
    s.cash = JsNum(s.cash.0 - give);
    let f = fm(s);
    // (all of it comes from you and goes to them: nothing in or out of the fund itself)
    note_move(f, m, 0.0, give, None);
    f.gpCapReturned = Some(JsNum(gp_returned(f)));
    f.gpPrefAccrued = Some(JsNum(gp_pref(f)));
    f.lpDistributed = Some(JsNum(lp_receipts(f) + give));
    let pref = min(give, max(0.0, f.prefAccrued.0 - gp_pref(f)));
    f.prefAccrued.0 -= pref;
    add_opt(&mut f.capReturned, give - pref);
    f.distributed.0 += give;
    f.promotePaid.0 -= give;
    f.gaveBack = Some(JsNum(give));
    s.promoteIncomeYr = Some(JsNum(or(s.promoteIncomeYr, 0.0) - give));
    log_books(s, "lpDistributed", give);
    news(s, NewsItemKind::Warn, format!("You gave back {} of your promote. Your fund's investors were short of their money and preferred return.", money(give)));
}
// Older saves only have gross totals. Infer the old pro-rata split once, before
// the next call changes the denominator. No cash is moved by this migration.
fn gp_returned(f: &PlayerFund) -> f64 {
    or(f.gpCapReturned, round(or(f.capReturned, 0.0) * gp_capital_share(f)))
}
fn gp_pref(f: &PlayerFund) -> f64 {
    or(f.gpPrefAccrued, f.prefAccrued.0 * gp_capital_share(f))
}
fn lp_receipts(f: &PlayerFund) -> f64 {
    or(f.lpDistributed, f.distributed.0 - round(f.distributed.0 * gp_capital_share(f)))
}
/// What the investors would still be paid if the fund were wound up at `nav`: their part of it, and any promote you
/// would owe them back (settle_fund).
pub(crate) fn lp_at_end(f: &PlayerFund, nav: f64) -> f64 {
    let w = waterfall(f, max(0.0, round(nav) - round(or(f.gpAdvance, 0.0))));
    let mut end = f.clone();
    record_distribution(&mut end, &w);
    w.to_lp + give_back_due(&end)
}
/// That and what they have had, on each dollar called from them.
pub(crate) fn lp_multiple(f: &PlayerFund, nav: f64) -> Option<f64> {
    let called = f.called.0 - f.gpCommit.0;
    (called > 0.0).then(|| (lp_receipts(f) + lp_at_end(f, nav)) / called)
}
/// What the friends-and-family network still has in a live fund: its part of what the investors have promised and not had
/// back, and never less than its part of what the fund can still call. A competitor's network is free again as it is
/// repaid too (investors.rs in_funds).
pub(crate) fn network_in_fund(f: &PlayerFund) -> f64 {
    let promised = f.size.0 - f.gpCommit.0;
    if !(promised > 0.0) { return 0.0; }
    let still = max(max(0.0, f.uncalled.0), promised - lp_receipts(f));
    round(or(f.ffCommit, 0.0) * min(1.0, max(0.0, still) / promised))
}
/// One more line on the fund's record of calls and payouts (a month's calls for one building are one line).
fn note_move(f: &mut PlayerFund, m: JsNum, amt: f64, you: f64, bbl: Option<&str>) {
    let v = f.moves.get_or_insert_with(Vec::new);
    if let Some(l) = v.iter_mut().rev().take_while(|l| l.m == m).find(|l| l.bbl.as_deref() == bbl && (l.amt.0 > 0.0) == (amt > 0.0)) {
        l.amt.0 += amt;
        if you != 0.0 { l.you = Some(JsNum(l.you.map_or(0.0, |v| v.0) + you)); }
        return;
    }
    v.push(crate::state::types::FundMove { m, amt: JsNum(amt), you: (you != 0.0).then_some(JsNum(you)), bbl: bbl.map(str::to_string) });
}
pub(crate) fn call_lp(f: &mut PlayerFund, call: f64, m: JsNum, bbl: Option<&str>) {
    note_move(f, m, call, 0.0, bbl);
    f.gpCapReturned = Some(JsNum(gp_returned(f)));
    f.gpPrefAccrued = Some(JsNum(gp_pref(f)));
    f.lpDistributed = Some(JsNum(lp_receipts(f)));
    f.uncalled.0 -= call;
    f.called.0 += call;
    move_fund_cash(f, call, "call");
}
pub(crate) struct Fall { gp_capital: f64, gp_pref: f64, pub pref: f64, pub capital: f64, pub split: f64, pub promote: f64, pub to_gp: f64, pub to_lp: f64 }
/// waterfall: the pref, the capital back, then the split and the promote.
pub(crate) fn waterfall(f: &PlayerFund, amount: f64) -> Fall {
    let mut rest = max(0.0, round(amount));
    let pref = min(rest, max(0.0, round(f.prefAccrued.0)));
    rest -= pref;
    let outstanding = max(0.0, f.called.0 - or(f.capReturned, 0.0));
    let capital = min(rest, outstanding);
    rest -= capital;
    let promote = round(rest * f.promote.0);
    let split = rest - promote;
    // Neither partner can recover more than their own unreturned contribution,
    // including when an automatic call was for a fractional dollar.
    let gp_due = min(outstanding, max(0.0, f.gpCommit.0 - gp_returned(f)));
    let gp_capital = if capital == outstanding { gp_due } else {
        max(capital - (outstanding - gp_due), min(gp_due, round(capital * gp_due / outstanding)))
    };
    let gp_pref = if pref > 0.0 {
        min(pref, max(0.0, round(pref * gp_pref(f) / f.prefAccrued.0)))
    } else { 0.0 };
    let to_gp = gp_pref + gp_capital + min(split, round(split * gp_capital_share(f)));
    Fall { gp_pref, gp_capital, pref, capital, split, promote, to_gp, to_lp: pref + capital + split - to_gp }
}
// Both actual cash and property transferred to a liquidating trust retire
// partner balances. Only the cash path posts a cash-book entry.
fn record_distribution(f: &mut PlayerFund, w: &Fall) {
    f.gpCapReturned = Some(JsNum(gp_returned(f) + w.gp_capital));
    f.gpPrefAccrued = Some(JsNum(gp_pref(f) - w.gp_pref));
    f.lpDistributed = Some(JsNum(lp_receipts(f) + w.to_lp));
    f.prefAccrued.0 -= w.pref;
    add_opt(&mut f.capReturned, w.capital);
    f.distributed.0 += w.pref + w.capital + w.split;
    f.promotePaid.0 += w.promote;
}
pub(crate) fn apply_distribute(s: &mut GameState, amount: f64) -> f64 {
    if !live(s) { return 0.0; }
    let mut want = round(min(amount, fm(s).cash.0));
    if want <= 0.0 { return 0.0; }
    let adv = min(want, max(0.0, round(or(fm(s).gpAdvance, 0.0))));
    if adv > 0.0 {
        repay_advance(s, adv);
        move_fund_cash(fm(s), -adv, "advRepay");
        s.cash = JsNum(s.cash.0 + adv);
        want -= adv;
        if want <= 0.0 { return 0.0; }
    }
    let m = s.month;
    let f = fm(s);
    let w = waterfall(f, want);
    note_move(f, m, -want, -(w.promote + w.to_gp), None);
    move_fund_cash(f, -want, "dist");
    record_distribution(f, &w);
    s.cash = JsNum(s.cash.0 + (w.promote + w.to_gp));
    if w.promote > 0.0 { s.promoteIncomeYr = Some(JsNum(or(s.promoteIncomeYr, 0.0) + w.promote)); }
    if w.to_lp > 0.0 { log_books(s, "lpDistributed", w.to_lp); }
    w.to_lp
}
fn loan_pmt(l: &Nullable<crate::state::types::Loan>) -> f64 { match l { Nullable::Val(l) => nz(l.monthlyPmt.0), _ => 0.0 } }
/// fundReserve: 5% of the fund, at most $250K (none with no deeds).
pub(crate) fn fund_reserve(s: &GameState) -> f64 {
    let Some(f) = fund(s) else { return 0.0 };
    let holds = s.holdings.0.iter().any(|(_, h)| h.fundOwned == Some(true) || co_share_on(s, h) > 0.0);
    if holds { min(T::FUND_RESERVE_FLOOR, round(FUND_RESERVE_SHARE * f.size.0)) } else { 0.0 }
}
const FUND_RESERVE_SHARE: f64 = 0.05;
pub(crate) fn deployed_of(f: &PlayerFund) -> f64 {
    let fl = f.flows.as_ref();
    let get = |k: &str| fl.and_then(|m| m.get(k)).map_or(0.0, |v| nz(v.0));
    max(0.0, -get("purchase") - get("build") + or(f.deedInvested, 0.0))
}
pub(crate) fn behind_m(f: &PlayerFund, deployed: f64, month: f64) -> f64 {
    let elapsed = month - f.raisedM.0;
    let period = max(1.0, f.investEndM.0 - f.raisedM.0);
    elapsed - period * deployed / max(1.0, f.size.0)
}
pub(crate) fn lp_would_end_period(f: &PlayerFund, month: f64) -> bool {
    if f.flows.is_none() || f.deployUnmeasured == Some(true) || f.settled == Some(true) || f.lpEndedM.is_some() { return false; }
    if month >= f.investEndM.0 { return false; }
    behind_m(f, deployed_of(f), month) >= T::FUND_LP_REVIEW_M
}
fn scheduled_distribution(s: &mut GameState) -> f64 {
    let Some(f) = fund(s) else { return 0.0 };
    if f.settled == Some(true) || s.month.0 <= f.investEndM.0 { return 0.0; }
    if (s.month.0 - f.raisedM.0) % 3.0 != 0.0 { return 0.0; }
    let excess = (f.cash.0 - fund_reserve(s)).floor();
    if excess <= 0.0 { return 0.0; }
    let before = f.distributed.0 + f.promotePaid.0;
    apply_distribute(s, excess);
    let m = s.month;
    let f = fm(s);
    f.lastDistM = Some(m);
    let out = f.distributed.0 + f.promotePaid.0 - before;
    if out >= 100_000.0 {
        let text = format!("The fund paid out ${}M this quarter, as its agreement requires once its time to buy ends. ${}M stays in the fund as its reserve.",
            to_fixed(out / 1e6, 2), to_fixed(max(0.0, f.cash.0) / 1e6, 2));
        news(s, NewsItemKind::Info, text);
    }
    excess
}
/// markSponsor: a black mark on the player's record, said out loud when it costs institutional standing.
fn mark_sponsor(s: &mut GameState, address: &str, amount: f64) {
    let before = sponsor_standing(s).institutional;
    s.sponsor.events.push(SponsorEvent { m: s.month, kind: serde_json::from_value(serde_json::Value::String("forced".into())).unwrap(), address: address.into(), amount: JsNum(round(amount)), lost: None });
    if before && !sponsor_standing(s).institutional {
        news(s, NewsItemKind::Warn, "You lost your standing with lenders: only bridge, mezzanine and land loans are open to you until this ages off your record.".into());
    }
}
/// settleFund: the vehicle wound up, its cash distributed, its record kept.
pub(super) fn settle_fund(s: &mut GameState) {
    if !live(s) { return; }
    // a contract it was buying is yours from here: you pay it back its deposit before its last payout
    let mut back = 0.0;
    for (_, t) in s.talks.iter_mut().flat_map(|t| t.0.iter_mut()) { back += or(t.fundDeposit.take(), 0.0); }
    if back > 0.0 {
        s.cash = JsNum(s.cash.0 - back);
        move_fund_cash(fm(s), back, "escrow");
        news(s, NewsItemKind::Info, format!("Your fund is winding up, so you took over its contract to buy and paid it back the {} deposit.", money(back)));
    }
    let cash = fm(s).cash.0;
    if cash > 0.0 { apply_distribute(s, cash); }
    // Payouts are in whole dollars, so cents are left in the account, or are short of it. The investors have them with the
    // last payout: left here, they were gone from the books when the next fund took this one's place.
    let cents = fm(s).cash.0;
    // (an account already cents under is the same: tested for being above zero, it closed as a default of $0)
    if cents != 0.0 && cents.abs() < 1.0 {
        move_fund_cash(fm(s), -cents, "dist");
        log_books(s, "lpDistributed", cents);
    }
    let owes = unpaid(fm(s));
    if owes > 0.0 {
        // bills nobody lent it the money for: whoever it owes loses them, and it goes on your record
        move_fund_cash(fm(s), owes, "unpaid");
        log_books(s, "borrowed", owes);
        let m = s.month;
        fm(s).defaultM.get_or_insert(m);
        news(s, NewsItemKind::Warn, format!("Your fund closed owing {} of bills it could not pay.", money(owes)));
    }
    give_back(s);
    let f = fm(s);
    f.settled = Some(true);
    f.uncalled = JsNum(0.0);
    let f = f.clone();
    s.fundSplit = None;
    s.fundPicks = None;
    s.fundPay = None;
    let lp_called = max(0.0, f.called.0 - f.gpCommit.0);
    let lp_paid = lp_receipts(&f);
    let dpi = if lp_called > 0.0 { lp_paid / lp_called } else { 1.0 };
    // Calls can be fractional, but the waterfall pays whole dollars.
    let lp_gain = round(lp_paid - lp_called);
    s.fundHistory.get_or_insert_with(Vec::new).push(GameStateFundHistoryItem { raisedM: f.raisedM, closedM: s.month, size: f.size, called: f.called, distributed: f.distributed, lpDistributed: Some(JsNum(lp_paid)), gpCommit: f.gpCommit, gaveBack: f.gaveBack, invested: (f.deployUnmeasured != Some(true) && f.flows.is_some()).then(|| JsNum(round(deployed_of(&f)))) });
    if let Some(ff) = f.ffCommit.filter(|v| v.0 > 0.0) {
        let ff_share = ff.0 / max(1.0, f.size.0 - f.gpCommit.0);
        let nw0 = s.nwHistory.first().map_or(0.0, |v| nz(v.0));
        let net = s.ffNetwork.get_or_insert_with(|| GameStateFfNetwork { cap: JsNum(max(0.0, round(nw0))) });
        if lp_gain >= 0.0 { net.cap = JsNum(net.cap.0 + round(ff_share * lp_gain)); }
        else { net.cap = JsNum(max(0.0, net.cap.0 - round(0.7 * ff_share * lp_called))); }
    }
    let defaulted = f.defaultM.is_some();
    if lp_gain < 0.0 || defaulted {
        fm(s).failed = Some(true);
        s.fundFailedM = Some(s.month);
        // A default is on the lenders' record too. A fund that lost its investors money and paid every bill cost no
        // lender a dollar: the loss is the fund's own line on the investors' record (reputation.rs, `fundHistory`).
        if defaulted { mark_sponsor(s, "fund default", max(0.0, -lp_gain)); }
        let tail = if defaulted { format!(" after defaulting in {}", month_label(nz(f.defaultM.unwrap().0))) } else { String::new() };
        news(s, NewsItemKind::Warn, format!("The fund paid its investors {} against the {} they put in ({}¢ on the dollar){tail}. It goes on your record with investors.",
            money(lp_paid), money(lp_called), to_fixed(dpi * 100.0, 0)));
    } else {
        news(s, NewsItemKind::Deal, format!("Fund wound down: your investors received {} for the {} they put in ({}x). Your share of the profit (the promote): {}.",
            money(lp_paid), money(lp_called), to_fixed(dpi, 2), money(f.promotePaid.0)));
    }
}
fn call_short(s: &mut GameState, short: f64) {
    let m = s.month;
    let f = fm(s);
    if short > 0.0 && f.uncalled.0 > 0.0 {
        let call = min(short, f.uncalled.0);
        call_lp(f, call, m, None);
        log_books(s, "lpCalled", call);
    }
}

/// The month's management fee: on the fund's size while it can buy, then on the capital still invested.
fn fee_due(f: &PlayerFund, rate: f64, month: f64, net_out: f64) -> f64 { round(if month <= f.investEndM.0 { f.size.0 } else { net_out } * rate / 12.0) }
/// What the fund's fee pays you this month: what it can find of it, from its cash and its investors' promises.
pub fn fee_monthly(s: &GameState) -> f64 {
    let Some(f) = fund(s).filter(|f| f.settled != Some(true)) else { return 0.0 };
    let due = f.mgmtFee.map_or(0.0, |r| fee_due(f, r.0, s.month.0, max(0.0, f.called.0 - or(f.capReturned, 0.0))));
    max(0.0, min(due, max(0.0, f.cash.0) + max(0.0, f.uncalled.0)))
}
/// tickFund.
pub fn tick_fund(s: &mut GameState) {
    if !live(s) { return; }
    let month = s.month.0;
    let rate = if or(fm(s).gpAdvance, 0.0) > 0.0 { loc_rate(s) } else { 0.0 };
    let f = fm(s);
    let net_out = max(0.0, f.called.0 - or(f.capReturned, 0.0));
    let gp_out = min(net_out, max(0.0, f.gpCommit.0 - gp_returned(f)));
    f.gpPrefAccrued = Some(JsNum(gp_pref(f) + gp_out * (f.pref.0 / 12.0)));
    f.prefAccrued = JsNum(f.prefAccrued.0 + net_out * (f.pref.0 / 12.0));
    let owed = or(f.gpAdvance, 0.0);
    if owed > 0.0 {
        let i = round(owed * rate / 1200.0);
        if i > 0.0 {
            f.gpAdvance = Some(JsNum(owed + i));
            add_opt(&mut f.advInterest, i);
            add_opt(&mut f.advInterestTotal, i);
        }
    }
    {
        let due = round(or(fm(s).gpAdvance, 0.0));
        let spare = (fm(s).cash.0 - fund_reserve(s)).floor();
        if due > 0.0 && spare > 0.0 {
            let r = min(due, spare);
            repay_advance(s, r);
            move_fund_cash(fm(s), -r, "advRepay");
            s.cash = JsNum(s.cash.0 + r);
        }
    }
    let cap = |f: &PlayerFund| round(T::FUND_BORROW_CAP * f.size.0);
    {
        let f = fm(s);
        let over = (or(f.gpAdvance, 0.0) - cap(f)).ceil();
        if over > 0.0 {
            let short = over - max(0.0, f.cash.0);
            call_short(s, short);
            let r = min(over, max(0.0, fm(s).cash.0.floor()));
            if r > 0.0 {
                repay_advance(s, r);
                move_fund_cash(fm(s), -r, "advRepay");
                s.cash = JsNum(s.cash.0 + r);
            }
        }
    }
    // bills it could not pay, and since when: at 90 days its investors act, as a lender does
    {
        let f = fm(s);
        f.shortM = if f.cash.0 < -1.0 { Some(f.shortM.unwrap_or(JsNum(month))) } else { None };
    }
    let late = fm(s).shortM.is_some_and(|m| month - m.0 >= T::DEFAULT_DPD_M);
    if late || or(fm(s).gpAdvance, 0.0) > cap(fm(s)) {
        let f = fm(s);
        let (owed, c, bills) = (round(or(f.gpAdvance, 0.0)), cap(f), unpaid(f));
        f.defaultM = Some(JsNum(month));
        f.investEndM = JsNum(min(f.investEndM.0, month - 1.0));
        f.extendedTo = Some(JsNum(month));
        s.fundSplit = None;
        s.fundPicks = None;
        s.fundPay = None;
        if late { news(s, NewsItemKind::Warn, format!("Your fund has defaulted: {} of its bills are 90 days late. Its investors have removed you as manager and are winding it up.", money(bills))); }
        else { news(s, NewsItemKind::Warn, format!("Your fund has defaulted: it owes you {} that you lent it, more than the {} ({}% of its size) its agreement allows, with no cash and nothing left to call. Its investors have removed you as manager and are winding it up.",
            money(owed), money(c), number_to_string(round(T::FUND_BORROW_CAP * 100.0)))); }
        return;
    }
    if let Some(fee_rate) = fm(s).mgmtFee.filter(|v| v.0 > 0.0) {
        let f = fm(s);
        let fee = fee_due(f, fee_rate.0, month, net_out);
        if fee > 0.0 {
            let short = fee - max(0.0, f.cash.0);
            call_short(s, short);
            let f = fm(s);
            let pay = min(fee, max(0.0, f.cash.0));
            if pay > 0.0 {
                move_fund_cash(f, -pay, "fee");
                let lp_part = round(pay * (1.0 - gp_capital_share(f)));
                add_opt(&mut f.feesPaid, pay);
                s.cash = JsNum(s.cash.0 + pay);
                pnl_add(s, "fees", lp_part);
                s.feeIncomeYr = Some(JsNum(or(s.feeIncomeYr, 0.0) + lp_part));
            }
        }
    }
    let age = month - fm(s).raisedM.0;
    if age > 0.0 && age % T::FUND_LP_REVIEW_M == 0.0 && lp_would_end_period(fm(s), month) {
        let f = fm(s);
        let (deployed, behind) = { let d = deployed_of(f); (d, behind_m(f, d, month)) };
        f.lpEndedM = Some(JsNum(month));
        f.investEndM = JsNum(month - 1.0);
        let size = f.size.0;
        let held = s.holdings.0.iter().any(|(_, h)| h.fundOwned == Some(true) || co_share_on(s, h) > 0.0);
        news(s, NewsItemKind::Warn, format!("Your investors voted to end the fund's time to buy: {} of a {} fund invested in {} months, {} months behind an even pace. It makes no new deals. {}",
            money(deployed), money(size), number_to_string(age), number_to_string(round(behind)),
            if held { "The fee now runs on the capital still invested, and spare cash goes back to the investors each quarter." } else { "It owns nothing, so it is wound up now." }));
        if !held { settle_fund(s); return; }
    }
    scheduled_distribution(s);
    let deeds = s.holdings.0.iter().filter(|(_, h)| h.fundOwned == Some(true) || co_share_on(s, h) > 0.0).count() as f64;
    let (life_end, cash) = { let f = fm(s); (f.lifeEndM.0, f.cash.0) };
    if deeds > 0.0 && (month == life_end - 24.0 || month == life_end - 12.0) {
        news(s, NewsItemKind::Warn, format!("Your fund's life ends {} with {} building{} still in it. Sell them, or offer them with a broker and buy what nobody bids more for.",
            month_label(life_end), number_to_string(deeds), plural(deeds)));
    }
    if month == life_end {
        let tail = if deeds > 0.0 {
            format!("{} building{} still to sell. Its investors give you until {}. What is left then goes to them.",
                number_to_string(deeds), plural(deeds), month_label(life_end + T::FUND_EXTENSION_M))
        } else { "Its investors expect to be paid out.".into() };
        news(s, NewsItemKind::Warn, format!("Your fund has reached the end of its life. It holds {} in cash. {tail}", money(cash)));
    }
    // ITS TIME TO BUY IS OVER AND ITS LAST BUILDING IS SOLD: there is nothing left to manage, so it is paid out and closed.
    // Left open to the end of its life it called its investors every month for the manager's fee, for years.
    let closing = s.talks.iter().flat_map(|t| t.0.iter()).any(|(_, t)| or(t.fundDeposit, 0.0) > 0.0);
    if deeds == 0.0 && !closing && month > fm(s).investEndM.0 && month < life_end { settle_fund(s); return; }
    if month >= life_end {
        if deeds == 0.0 { settle_fund(s); }
        else if fm(s).extendedTo.is_none() { fm(s).extendedTo = Some(JsNum(life_end + T::FUND_EXTENSION_M)); }
    }
}

/// tickTrustNote: the liquidating trust pays the sponsor's note down, month by month.
pub fn tick_trust_note(s: &mut GameState) {
    let Some(Nullable::Val(n)) = &mut s.trustNote else { return };
    if !(n.balance.0 > 0.0) || s.month.0 <= n.fromM.0 { return; }
    let pay = min(n.balance.0, n.monthly.0);
    n.balance = JsNum(n.balance.0 - pay);
    let done = n.balance.0 <= 0.0;
    s.cash = JsNum(s.cash.0 + pay);
    log_books(s, "sold", pay);
    if done {
        s.trustNote = Some(Nullable::Null);
        news(s, NewsItemKind::Info, "The trust that wound up your old fund has paid back all it owed you.".into());
    }
}

/// notes.ts tickFirmHeldLoans: a firm that bought the player's loan is paid its instalment, or repaid when the loan goes.
pub fn tick_firm_held_loans(s: &mut GameState) {
    let n = s.firmHeldLoans.as_ref().map_or(0, |v| v.len());
    if n == 0 { return; }
    for i in (0..n).rev() {
        let x = s.firmHeldLoans.as_ref().unwrap()[i].clone();
        let fi = s.rivals.iter().position(|r| r.id == x.firmId);
        let loan = s.holdings.get(&x.bbl).and_then(|h| match &h.loan { Nullable::Val(l) => Some(l.clone()), _ => None });
        if let Some(l) = loan.filter(|l| l.holderFirmId.as_deref() == Some(x.firmId.as_str())) {
            // What you paid it: the month's interest, and what came off the loan. A missed payment goes on the loan, so it
            // brings nothing; one made up later, a cure and a paydown all come off it. None is paid while it forecloses.
            let filed = s.workouts.as_ref().and_then(|w| w.get(&x.bbl)).is_some_and(|w| w.junior != Some(true) && w.stage == WorkoutStage::Foreclosure);
            let got = if filed { 0.0 } else { max(0.0, round(nz(x.bal.0 * l.ratePct.0 / 100.0 / 12.0 + x.bal.0 - l.balance.0))) };
            if let Some(fi) = fi { let r = &mut s.rivals[fi]; r.cash = JsNum(r.cash.0 + got); }
            s.firmHeldLoans.as_mut().unwrap()[i].bal = JsNum(round(l.balance.0));
            continue;
        }
        // (on a building your old fund's trust is selling: still the firm's, and paid out of the sale)
        if s.listings.iter().any(|l| l.bbl == x.bbl && l.reoSurplus.as_ref().is_some_and(|r| r.juniors.iter().flatten().any(|j| j.to.strip_prefix("firm:") == Some(x.firmId.as_str())))) { continue; }
        s.firmHeldLoans.as_mut().unwrap().remove(i);
        let Some(fi) = fi else { continue };
        if x.payoff.is_none() && s.rivals[fi].bbls.iter().any(|b| *b == x.bbl) { continue; }
        let r = &mut s.rivals[fi];
        r.cash = JsNum(r.cash.0 + x.payoff.map_or(x.bal.0, |p| if p.0.is_nan() { x.bal.0 } else { p.0 }));
    }
}

/// What a liquidating trust owes the GP (fund.ts distributeInKind's return).
pub(super) struct InKind { pub advance: f64, pub coinvest: f64, pub promote: f64, pub written_off: f64, pub total: f64 }
/// fund.ts distributeInKind: the trust's NAV through the waterfall, the GP's legs a note on the trust (tickTrustNote pays it).
pub(super) fn distribute_in_kind(s: &mut GameState, nav: f64) -> InKind {
    let mut out = InKind { advance: 0.0, coinvest: 0.0, promote: 0.0, written_off: 0.0, total: 0.0 };
    if !live(s) { return out; }
    let mut rest = max(0.0, round(nav));
    let owed = max(0.0, round(or(fm(s).gpAdvance, 0.0)));
    out.advance = min(rest, owed);
    rest -= out.advance;
    repay_advance(s, out.advance);
    { let f = fm(s); f.gpAdvance = Some(JsNum(0.0)); f.advInterest = Some(JsNum(0.0)); }
    out.written_off = owed - out.advance;
    if rest > 0.0 {
        let f = fm(s);
        let w = waterfall(f, rest);
        record_distribution(f, &w);
        out.coinvest = w.to_gp;
        out.promote = w.promote;
        if w.promote > 0.0 { s.promoteIncomeYr = Some(JsNum(or(s.promoteIncomeYr, 0.0) + w.promote)); }
    }
    out.total = out.advance + out.coinvest + out.promote;
    if out.total > 0.0 {
        let bal = match &s.trustNote { Some(Nullable::Val(n)) => n.balance.0, _ => 0.0 } + out.total;
        let m = s.month;
        s.trustNote = Some(Nullable::Val(crate::state::types::TrustNote { balance: JsNum(bal), monthly: JsNum((bal / T::TRUST_NOTE_M).ceil()), fromM: m }));
    }
    out
}

#[cfg(test)]
mod fund_accounts {
    use super::*;
    use crate::month::fundraise::ff_available;

    fn opening() -> GameState {
        let mut s = crate::creation::open_game(42.0, 10_000_000.0, None, None, None).unwrap();
        s.ffNetwork = Some(GameStateFfNetwork { cap: JsNum(10_000_000.0) });
        s.fund = Some(Nullable::Val(serde_json::from_value(serde_json::json!({
            "raisedM": 0, "size": 10_300_000, "called": 2_806_750, "cash": 2_806_750,
            "uncalled": 7_493_250, "gpCommit": 309_000, "ffCommit": 4_995_500,
            "distributed": 0, "promotePaid": 0, "prefAccrued": 0,
            "investEndM": 60, "lifeEndM": 120, "pref": 0.08, "promote": 0.20
        })).unwrap()));
        s.cash.0 -= 309_000.0;
        log_books(&mut s, "lpCalled", 2_497_750.0);
        s
    }

    #[test]
    fn only_unpaid_principal_participates_even_across_save_and_reload() {
        for sequence in ["CD", "DCD", "DHDCD", "hCD"] {
            let mut s = opening();
            for action in sequence.chars() {
                let f = fund(&s).unwrap();
                let (cash, uncalled) = (f.cash.0, f.uncalled.0);
                assert_eq!(gp_interest_in_fund(f, cash) + s.cash.0, 10_000_000.0);
                match action {
                    'C' => call_short(&mut s, uncalled),
                    'H' => call_short(&mut s, uncalled / 2.0),
                    'D' => { apply_distribute(&mut s, cash); }
                    'h' => { apply_distribute(&mut s, cash / 2.0); }
                    _ => unreachable!(),
                }
                let saved = serde_json::to_vec(fund(&s).unwrap()).unwrap();
                *fm(&mut s) = serde_json::from_slice(&saved).unwrap();
            }
            settle_fund(&mut s);
            let f = fund(&s).unwrap();
            assert_eq!(s.cash.0, 10_000_000.0, "{sequence}");
            assert_eq!(f.distributed.0, 10_300_000.0);
            assert_eq!(f.gpCapReturned.unwrap().0, 309_000.0);
            assert_eq!(lp_receipts(f), 9_991_000.0);
            assert_eq!(s.books.last().unwrap().lpDistributed.unwrap().0, 9_991_000.0);
            assert_eq!(s.books.last().unwrap().lpCalled.unwrap().0, 9_991_000.0);
            assert_eq!(ff_available(&s), 10_000_000.0);
            assert!(s.news[0].text.contains(&format!("investors received {} for the {} they put in", money(9_991_000.0), money(9_991_000.0))));
        }
    }

    /// A fund that ends on a fraction of a dollar pays it out: none is left to vanish when the next fund replaces it, and
    /// a payout rounded up is no unpaid bill.
    #[test]
    fn the_last_cents_are_paid_out() {
        for cents in [0.23, 0.77] {
            let mut s = opening();
            move_fund_cash(fm(&mut s), cents, "deed");
            let (was, paid) = (s.cash.0 + fund(&s).unwrap().cash.0, s.books.last().unwrap().lpDistributed.map_or(0.0, |v| v.0));
            settle_fund(&mut s);
            let f = fund(&s).unwrap();
            let out = s.books.last().unwrap().lpDistributed.unwrap().0 - paid;
            assert_eq!((f.cash.0, f.defaultM), (0.0, None), "{cents} over a whole dollar at the end");
            assert!((was - s.cash.0 - out).abs() < 1e-6, "{} left the two accounts and the books say {out}", was - s.cash.0);
        }
    }

    #[test]
    fn network_gets_only_its_half_of_lp_results() {
        // Same total capital in both branches. The loss is smaller than the GP
        // commitment, so comparing gross proceeds to LP calls would show a gain.
        for (profit, paid, cap) in [
            (-100_000.0, 9_894_000.0, 6_503_150.0),
            (100_000.0, 10_068_600.0, 10_038_800.0),
        ] {
            let mut s = opening();
            call_short(&mut s, 7_493_250.0);
            move_fund_cash(fm(&mut s), profit, "deed");
            settle_fund(&mut s);
            assert_eq!(ff_available(&s), cap);
            let h = &s.fundHistory.as_ref().unwrap()[0];
            assert_eq!(h.lpDistributed.unwrap().0, paid);
            assert_eq!(h.distributed.0, 10_300_000.0 + profit - max(0.0, profit * 0.2));
            assert_eq!(fund(&s).unwrap().failed == Some(true), profit < 0.0);
            assert!(s.news[0].text.contains(&money(paid)));
        }
    }

    #[test]
    fn preference_follows_outstanding_capital_instead_of_lifetime_calls() {
        let mut s = opening();
        apply_distribute(&mut s, 2_806_750.0);
        call_short(&mut s, 7_493_250.0);
        tick_fund(&mut s);
        let f = fund(&s).unwrap();
        assert_eq!(round(f.prefAccrued.0), 49_955.0);
        assert_eq!(gp_pref(f), 0.0);
        assert_eq!(apply_distribute(&mut s, 49_955.0), 49_955.0);
        assert_eq!(s.cash.0, 10_000_000.0);
        tick_fund(&mut s);
        assert_eq!(round(fund(&s).unwrap().prefAccrued.0), 49_955.0);
    }

    #[test]
    fn legacy_repayment_then_in_kind_lp_recovery() {
        let mut s = opening();
        apply_distribute(&mut s, 2_806_750.0);
        let f = fm(&mut s);
        f.gpCapReturned = None;
        f.lpDistributed = None;
        f.gpPrefAccrued = None;
        call_short(&mut s, 7_493_250.0);
        move_fund_cash(fm(&mut s), -7_493_250.0, "purchase");
        assert_eq!(distribute_in_kind(&mut s, 7_493_250.0).total, 0.0);
        settle_fund(&mut s);
        assert_eq!(lp_receipts(fund(&s).unwrap()), 9_991_000.0);
        assert_eq!(s.books.last().unwrap().lpDistributed.unwrap().0, 2_497_750.0);
        assert_eq!(ff_available(&s), 10_000_000.0);
    }
}

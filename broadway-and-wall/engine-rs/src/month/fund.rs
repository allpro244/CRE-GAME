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
use crate::state::types::{BooksMonth, BooksYear, GameState, GameStateFfNetwork, GameStateFundHistoryItem, Holding, NewsItem, NewsItemKind, PlayerFund, PnlYear, SponsorEvent};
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
pub(super) fn live(s: &GameState) -> bool { fund(s).is_some_and(|f| f.settled != Some(true)) }

// ── the books ───────────────────────────────────────────────────────────

fn add_opt(x: &mut Option<JsNum>, amt: f64) { *x = Some(JsNum(or(*x, 0.0) + amt)); }
fn add(x: &mut JsNum, amt: f64) { *x = JsNum(nz(x.0) + amt); }
/// logBooks for a line that names no deed: the year's books, the month's, and the income statement.
pub fn log_books(s: &mut GameState, key: &str, amt: f64) { log_books_inner(s, key, amt, true) }
fn log_books_inner(s: &mut GameState, key: &str, amt: f64, pnl: bool) {
    let yr = (s.month.0 / 12.0).floor();
    let z = JsNum(0.0);
    if s.books.last().is_none_or(|e| e.yr.0 != yr) {
        s.books.push(BooksYear { yr: JsNum(yr), noi: z, debtSvc: z, leasing: z, capex: z, dev: z, taxes: z, bought: z, sold: z, ga: z, interest: z, borrowed: Some(z), lpCalled: Some(z), lpDistributed: Some(z), fees: Some(z) });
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
        bm.push(BooksMonth { m: month, noi: z, debtSvc: z, leasing: z, capex: z, dev: z, taxes: z, bought: z, sold: z, ga: z, interest: z, borrowed: Some(z), lpCalled: Some(z), lpDistributed: Some(z), fees: Some(z) });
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
    if led.get(bbl).is_none() { led.set(bbl, crate::state::types::DeedLedger { cf: Vec::new(), from: None, pooled: None, plan: None, stamp: None, ni: None, nn: None, ox: None, uw: None }); }
    let l = led.get_mut(bbl).unwrap();
    if key == "bought" && amt > 0.0 && l.from.is_none() { l.from = Some(JsNum(month)); }
    let n = l.cf.len();
    if n >= 2 && l.cf[n - 2].0 == month { l.cf[n - 1] = JsNum(round((l.cf[n - 1].0 + sign * amt) * 100.0) / 100.0); }
    else { l.cf.push(JsNum(month)); l.cf.push(JsNum(round(sign * amt * 100.0) / 100.0)); }
}
/// vehicleCollect: money into a fund deed is the vehicle's (the GP's advance repaid first)
pub fn vehicle_collect(s: &mut GameState, amt: f64) {
    if !live(s) || !(amt > 0.0) { return; }
    let repay = min(amt, max(0.0, or(fund(s).unwrap().gpAdvance, 0.0)));
    repay_advance(s, repay);
    let rest = amt - repay;
    s.cash = JsNum(s.cash.0 - rest);
    let f = fm(s);
    move_fund_cash(f, rest, "deed");
    add_opt(&mut f.deedSettled, amt);
}
/// vehicleReimburse: money out of a fund deed is the vehicle's (its cash, then a call, then the GP's advance)
pub fn vehicle_reimburse(s: &mut GameState, amt: f64) -> f64 {
    if !live(s) || !(amt > 0.0) { return 0.0; }
    let (cash, uncalled) = { let f = fund(s).unwrap(); (f.cash.0, f.uncalled.0) };
    let short = amt - max(0.0, cash);
    if short > 0.0 && uncalled > 0.0 {
        let call = min(short, uncalled);
        let f = fm(s);
        f.uncalled = JsNum(f.uncalled.0 - call);
        f.called = JsNum(f.called.0 + call);
        move_fund_cash(f, call, "call");
        log_books(s, "lpCalled", call);
    }
    let pay = min(amt, max(0.0, fund(s).unwrap().cash.0));
    move_fund_cash(fm(s), -pay, "deed");
    s.cash = JsNum(s.cash.0 + pay);
    let adv = amt - pay;
    let f = fm(s);
    if adv > 0.0 { f.gpAdvance = Some(JsNum(or(f.gpAdvance, 0.0) + adv)); }
    f.deedSettled = Some(JsNum(or(f.deedSettled, 0.0) - amt));
    adv
}
fn settle_vehicle_deed_flow(s: &mut GameState, key: &str, amt: f64, bbl: &str) {
    if !live(s) || amt == 0.0 || !amt.is_finite() { return; }
    if key == "lpCalled" || key == "lpDistributed" { return; }
    let sign = deed_sign(key);
    if sign == 0.0 { return; }
    let (owned, co) = match s.holdings.get(bbl) { Some(h) => (h.fundOwned == Some(true), co_share_on(s, h)), None => (false, 0.0) };
    if !owned && !(co > 0.0) { return; }
    let signed = sign * amt;
    if signed > 0.0 { vehicle_collect(s, signed); }
    else {
        vehicle_reimburse(s, -signed);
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
    log_books_inner(s, key, amt, !skip_pnl);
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
            pnl.push(PnlYear { yr: JsNum(yr), rev: z, noi: z, leasing: z, capex: z, ga: z, intInc: z, intExp: z, depr: z, deprFinal: None, jv: z, fees: None, taxes: z });
            pnl.sort_by(|a, b| (a.yr.0 - b.yr.0).partial_cmp(&0.0).unwrap_or(std::cmp::Ordering::Equal));
            while pnl.len() > 120 { pnl.remove(0); }
            pnl.iter().position(|x| x.yr.0 == yr).unwrap()
        }
    };
    let e = &mut pnl[i];
    match key {
        "rev" => add(&mut e.rev, amt), "noi" => add(&mut e.noi, amt), "leasing" => add(&mut e.leasing, amt), "capex" => add(&mut e.capex, amt),
        "ga" => add(&mut e.ga, amt), "intInc" => add(&mut e.intInc, amt), "intExp" => add(&mut e.intExp, amt), "depr" => add(&mut e.depr, amt),
        "jv" => add(&mut e.jv, amt), "fees" => add_opt(&mut e.fees, amt), "taxes" => add(&mut e.taxes, amt), _ => unreachable!("pnl key {key}"),
    }
}

// ── the vehicle ─────────────────────────────────────────────────────────

/// coShareOn: the fund's share of a deed it co-owns with the sponsor (0 when it owns it outright or not at all).
pub fn co_share_on(s: &GameState, h: &Holding) -> f64 {
    match h.fundShare { Some(f) if f.0 > 0.0 && f.0 < 1.0 && h.fundOwned != Some(true) && live(s) => f.0, _ => 0.0 }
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
    adv + w.promote + w.to_gp
}
pub(crate) struct Fall { pub pref: f64, pub capital: f64, pub split: f64, pub promote: f64, pub to_gp: f64, pub to_lp: f64 }
/// waterfall: the pref, the capital back, then the split and the promote.
pub(crate) fn waterfall(f: &PlayerFund, amount: f64) -> Fall {
    let mut rest = max(0.0, round(amount));
    let pref = min(rest, max(0.0, round(f.prefAccrued.0)));
    rest -= pref;
    let capital = min(rest, max(0.0, f.called.0 - or(f.capReturned, 0.0)));
    rest -= capital;
    let promote = round(rest * f.promote.0);
    let split = rest - promote;
    let to_gp = round((pref + capital + split) * gp_capital_share(f));
    Fall { pref, capital, split, promote, to_gp, to_lp: pref + capital + split - to_gp }
}
pub(super) fn apply_distribute(s: &mut GameState, amount: f64) -> f64 {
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
    let f = fm(s);
    let w = waterfall(f, want);
    move_fund_cash(f, -want, "dist");
    f.prefAccrued = JsNum(f.prefAccrued.0 - w.pref);
    f.capReturned = Some(JsNum(or(f.capReturned, 0.0) + w.capital));
    f.distributed = JsNum(f.distributed.0 + (w.pref + w.capital + w.split)); // JS `+=`: the sum first
    f.promotePaid = JsNum(f.promotePaid.0 + w.promote);
    s.cash = JsNum(s.cash.0 + (w.promote + w.to_gp));
    if w.promote > 0.0 { s.promoteIncomeYr = Some(JsNum(or(s.promoteIncomeYr, 0.0) + w.promote)); }
    if w.to_lp > 0.0 { log_books(s, "lpDistributed", w.to_lp); }
    w.to_lp
}
fn loan_pmt(l: &Nullable<crate::state::types::Loan>) -> f64 { match l { Nullable::Val(l) => nz(l.monthlyPmt.0), _ => 0.0 } }
/// fundReserve: six months of the vehicle's debt service, never under the floor (none with no deeds).
pub(crate) fn fund_reserve(s: &GameState) -> f64 {
    let (mut pmt, mut deeds) = (0.0, 0.0);
    for (_, h) in &s.holdings.0 {
        let share = if h.fundOwned == Some(true) { 1.0 } else { co_share_on(s, h) };
        if !(share > 0.0) { continue; }
        deeds += 1.0;
        pmt += share * (loan_pmt(&h.loan) + h.mezz.as_ref().map_or(0.0, loan_pmt));
    }
    if deeds != 0.0 { max(T::FUND_RESERVE_FLOOR, round(6.0 * pmt)) } else { 0.0 }
}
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
        let text = format!("The fund distributed ${}M to its partners this quarter, as its LPA requires after the investment period; ${}M stays in the vehicle as its reserve.",
            to_fixed(out / 1e6, 2), to_fixed(max(0.0, f.cash.0) / 1e6, 2));
        news(s, NewsItemKind::Info, text);
    }
    excess
}
/// markSponsor: a black mark on the player's record, said out loud when it costs institutional standing.
fn mark_sponsor(s: &mut GameState, address: &str, amount: f64) {
    let before = sponsor_standing(s).institutional;
    s.sponsor.events.push(SponsorEvent { m: s.month, kind: serde_json::from_value(serde_json::Value::String("forced".into())).unwrap(), address: address.into(), amount: JsNum(round(amount)) });
    if before && !sponsor_standing(s).institutional {
        news(s, NewsItemKind::Warn, "Lost institutional standing: agency and life-company lenders closed to you until this ages off your record. Bridge lenders still available at bridge rates.".into());
    }
}
/// settleFund: the vehicle wound up, its cash distributed, its record kept.
pub(super) fn settle_fund(s: &mut GameState) {
    if !live(s) { return; }
    let cash = fm(s).cash.0;
    if cash > 0.0 { apply_distribute(s, cash); }
    let f = fm(s);
    f.settled = Some(true);
    f.uncalled = JsNum(0.0);
    let f = f.clone();
    s.fundSplit = Some(JsNum(0.0));
    s.fundPay = None;
    let dpi = if f.called.0 > 0.0 { f.distributed.0 / f.called.0 } else { 1.0 };
    s.fundHistory.get_or_insert_with(Vec::new).push(GameStateFundHistoryItem { raisedM: f.raisedM, closedM: s.month, size: f.size, called: f.called, distributed: f.distributed, gpCommit: f.gpCommit });
    if let Some(ff) = f.ffCommit.filter(|v| v.0 > 0.0) {
        let ff_share = ff.0 / max(1.0, f.size.0 - f.gpCommit.0);
        let lp_called = max(0.0, f.called.0 - f.gpCommit.0);
        let nw0 = s.nwHistory.first().map_or(0.0, |v| nz(v.0));
        let net = s.ffNetwork.get_or_insert_with(|| GameStateFfNetwork { cap: JsNum(max(0.0, round(nw0))) });
        if f.distributed.0 >= lp_called { net.cap = JsNum(net.cap.0 + round(ff_share * (f.distributed.0 - lp_called))); }
        else { net.cap = JsNum(max(0.0, net.cap.0 - round(0.7 * ff_share * lp_called))); }
    }
    let defaulted = f.defaultM.is_some();
    if dpi < 1.0 || defaulted {
        fm(s).failed = Some(true);
        s.fundFailedM = Some(s.month);
        mark_sponsor(s, if defaulted { "fund default" } else { "fund wind-down" }, max(0.0, f.called.0 - f.distributed.0));
        let tail = if defaulted { format!(" after defaulting on its LPA's borrowing cap in {}", month_label(nz(f.defaultM.unwrap().0))) } else { String::new() };
        news(s, NewsItemKind::Warn, format!("The fund returned {} against {} called ({}¢ on the dollar){tail}. Recorded on your investor track record.",
            money(f.distributed.0), money(f.called.0), to_fixed(dpi * 100.0, 0)));
    } else {
        news(s, NewsItemKind::Deal, format!("Fund wound down — LPs received {} on {} called ({}x). Promote to the house: {}.",
            money(f.distributed.0), money(f.called.0), to_fixed(dpi, 2), money(f.promotePaid.0)));
    }
}
fn call_short(s: &mut GameState, short: f64) {
    let f = fm(s);
    if short > 0.0 && f.uncalled.0 > 0.0 {
        let call = min(short, f.uncalled.0);
        f.uncalled = JsNum(f.uncalled.0 - call);
        f.called = JsNum(f.called.0 + call);
        move_fund_cash(f, call, "call");
        log_books(s, "lpCalled", call);
    }
}

/// tickFund.
pub fn tick_fund(s: &mut GameState) {
    if !live(s) { return; }
    let month = s.month.0;
    let rate = if or(fm(s).gpAdvance, 0.0) > 0.0 { loc_rate(s) } else { 0.0 };
    let f = fm(s);
    let net_out = max(0.0, f.called.0 - f.distributed.0);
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
    if or(fm(s).gpAdvance, 0.0) > cap(fm(s)) {
        let f = fm(s);
        let (owed, c) = (round(or(f.gpAdvance, 0.0)), cap(f));
        f.defaultM = Some(JsNum(month));
        f.investEndM = JsNum(min(f.investEndM.0, month - 1.0));
        f.extendedTo = Some(JsNum(month));
        s.fundSplit = Some(JsNum(0.0));
        s.fundPay = None;
        news(s, NewsItemKind::Warn, format!("Your fund has defaulted: it owes you {} in GP advances against the {} ({}% of commitments) its LPA allows, with no cash and nothing left to call. Its LPs have removed you as manager and are winding it up.",
            money(owed), money(c), number_to_string(round(T::FUND_BORROW_CAP * 100.0))));
        return;
    }
    if let Some(fee_rate) = fm(s).mgmtFee.filter(|v| v.0 > 0.0) {
        let f = fm(s);
        let base = if month <= f.investEndM.0 { f.size.0 } else { net_out };
        let fee = round(base * fee_rate.0 / 12.0);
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
        news(s, NewsItemKind::Warn, format!("Your LPs voted to end the fund's investment period: {} of a {} fund invested in {} months, {} months behind an even pace. No new deals; {}",
            money(deployed), money(size), number_to_string(age), number_to_string(round(behind)),
            if held { "the fee now runs on the capital still invested, and spare cash goes back to the partners each quarter." } else { "it owns nothing, so it is wound up now." }));
        if !held { settle_fund(s); return; }
    }
    scheduled_distribution(s);
    let deeds = s.holdings.0.iter().filter(|(_, h)| h.fundOwned == Some(true) || co_share_on(s, h) > 0.0).count() as f64;
    let (life_end, cash) = { let f = fm(s); (f.lifeEndM.0, f.cash.0) };
    if deeds > 0.0 && (month == life_end - 24.0 || month == life_end - 12.0) {
        news(s, NewsItemKind::Warn, format!("Your fund's life ends {} with {} building{} still in the vehicle. LPs are paid from sales; anything unsold after any extension you buy at NAV.",
            month_label(life_end), number_to_string(deeds), plural(deeds)));
    }
    if month == life_end {
        let tail = if deeds > 0.0 {
            format!("{} building{} still to sell — the LPs grant a {}-month extension, and anything unsold by {} is bought in by you at NAV.",
                number_to_string(deeds), plural(deeds), number_to_string(T::FUND_EXTENSION_M), month_label(life_end + T::FUND_EXTENSION_M))
        } else { "LPs expect distributions.".into() };
        news(s, NewsItemKind::Warn, format!("Your fund has reached the end of its life. Remaining vehicle cash is {}; {tail}", money(cash)));
    }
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
        news(s, NewsItemKind::Info, "The fund's liquidating trust has paid off your note — its last building is sold.".into());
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
            if let Some(fi) = fi { if !(or(l.arrearsMs, 0.0) != 0.0) { let r = &mut s.rivals[fi]; r.cash = JsNum(r.cash.0 + round(nz(l.monthlyPmt.0))); } }
            s.firmHeldLoans.as_mut().unwrap()[i].bal = JsNum(round(l.balance.0));
            continue;
        }
        s.firmHeldLoans.as_mut().unwrap().remove(i);
        let Some(fi) = fi else { continue };
        if s.rivals[fi].bbls.iter().any(|b| *b == x.bbl) { continue; }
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
        f.prefAccrued = JsNum(f.prefAccrued.0 - w.pref);
        f.capReturned = Some(JsNum(or(f.capReturned, 0.0) + w.capital));
        f.distributed = JsNum(f.distributed.0 + (w.pref + w.capital + w.split));
        f.promotePaid = JsNum(f.promotePaid.0 + w.promote);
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

/// fund.ts successorBar: the LPA's successor clause on the live vehicle — the refusal, or none when a successor may raise.
pub(crate) fn successor_bar(f: &PlayerFund, month: f64) -> Option<String> {
    use crate::fmt::number_to_string;
    use super::demand::money;
    if f.settled == Some(true) || month > f.investEndM.0 { return None; }
    let deployed = deployed_of(f);
    let unmeasured = f.deployUnmeasured == Some(true);
    if !unmeasured && deployed >= (1.0 - T::SUCCESSOR_DRY_SHARE) * f.size.0 { return None; }
    let need = round((1.0 - T::SUCCESSOR_DRY_SHARE) * 100.0);
    let tail = if unmeasured { ".".to_string() } else {
        format!(" — it has {} of {} in buildings ({}%).", money(deployed), money(f.size.0), number_to_string((100.0 * deployed / max(1.0, f.size.0)).floor()))
    };
    Some(format!("Your fund's agreement holds a successor until it is {}% invested or its investment period ends ({}){tail} Every competitor's fund signs the same clause.",
        number_to_string(need), super::econ::month_label(f.investEndM.0)))
}

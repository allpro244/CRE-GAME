//! THE SELLER'S SIDE OF A CLOSING, its bookkeeping (actions.ts acceptSaleOffer's helpers; RUST_PORT_PLAN.md phase 3).
//!
//! The 1031 a taxable sale opens (actions.ts openExchange, applyExchangeReplacement, exchangeTaxAtRisk), the
//! deed's ledger closed into its exit record (types.ts closeDeedLedger), the brokers' payables settled at the
//! table (leasing.ts settleDeedPayablesAtExit, types.ts accrueToDeed), the condition the deed leaves on the
//! street (value.ts leaveDeedCond), the register's note of an anonymous buyer (streetLoans.ts noteRegisterBuy),
//! and idle cash swept onto the line (credit.ts sweepLocIdleCash, monthlyDebtService).
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::lots::TownSnap;
use super::streetmonth::DeskViews;

fn news(s: &mut GameState, kind: &str, text: String) {
    let q = s.month;
    s.news.insert(0, NewsItem { q, kind: NewsItemKind::from_js(kind).unwrap(), text, bbl: None, why: None, lease: None });
}
fn money(x: f64) -> String { super::demand::money(x) }

/// actions.ts exchangeTaxAtRisk.
pub fn exchange_tax_at_risk(ex: &Exchange1031) -> f64 {
    let g = ex.rolledGain.0;
    if g > 0.0 { round(ex.deferredTax.0 * max(0.0, g - ex.rolled.map_or(0.0, |v| v.0)) / g) } else { 0.0 }
}

/// actions.ts applyExchangeReplacement: `deeds` are (bbl, price); a deed's basis comes down by the gain it rolls.
pub fn apply_exchange_replacement(s: &mut GameState, deeds: &[(String, f64)], what: &str) {
    let mut q = deeds.iter().fold(0.0, |a, d| a + max(0.0, d.1));
    if q <= 0.0 { return; }
    let q_all = q;
    let month = s.month.0;
    let remember = |s: &mut GameState, left: f64| {
        let mut keep: Vec<GameStateExchangeBuysItem> = s.exchangeBuys.iter().flatten().filter(|b| b.m.0 == month).cloned().collect();
        if left > 0.0 {
            let mut rest = left;
            for (i, (bbl, price)) in deeds.iter().enumerate() {
                let share = if i == deeds.len() - 1 { rest } else { round(left * max(0.0, *price) / q_all) };
                rest -= share;
                if share > 0.0 && !bbl.is_empty() { keep.push(GameStateExchangeBuysItem { bbl: bbl.clone(), price: JsNum(share), m: JsNum(month) }); }
            }
        }
        if !keep.is_empty() || s.exchangeBuys.is_some() { s.exchangeBuys = Some(keep); }
    };
    if s.exchanges.is_empty() { remember(s, q); return; }
    let mut keep: Vec<Exchange1031> = Vec::new();
    let live = std::mem::take(&mut s.exchanges);
    for mut ex in live {
        let (p, g, q0) = (ex.minPrice.0, max(0.0, ex.rolledGain.0), ex.replaced.map_or(0.0, |v| v.0));
        let need = max(0.0, p - q0);
        let qi = min(q, need);
        if qi <= 0.0 { keep.push(ex); continue; }
        q -= qi;
        let deferred_at = |x: f64| max(0.0, g - max(0.0, p - x));
        let d = round(deferred_at(q0 + qi) - deferred_at(q0));
        let mut left = d;
        for (i, (bbl, price)) in deeds.iter().enumerate() {
            let share = if i == deeds.len() - 1 { left } else { round(d * max(0.0, *price) / q_all) };
            if let Some(h) = s.holdings.get_mut(bbl) { h.costBasis = JsNum(max(0.0, h.costBasis.0 - share)); }
            left -= share;
        }
        ex.replaced = Some(JsNum(q0 + qi));
        ex.rolled = Some(JsNum(ex.rolled.map_or(0.0, |v| v.0) + d));
        let sale = match ex.what.as_deref() { Some(w) if !w.is_empty() => format!(" for {w}"), _ => String::new() };
        if q0 + qi >= p {
            news(s, "deal", format!("1031 completed{sale} · {what} · {} gain rolled · {} tax deferred.", money(ex.rolled.unwrap().0), money(ex.deferredTax.0)));
            continue;
        }
        let text = format!("1031{sale} · {what}: {} of replacement applied, {} of gain rolled. Buy {} more by {} or {} of tax falls due on the shortfall (boot).",
            money(qi), money(d), money(p - (q0 + qi)), super::econ::month_label(ex.deadlineM.0), money(exchange_tax_at_risk(&ex)));
        keep.push(ex);
        news(s, "deal", text);
    }
    s.exchanges = keep;
    remember(s, q);
}

/// actions.ts openExchange: every taxable sale opens its own 1031; a building bought earlier this month counts toward it.
pub fn open_exchange(s: &mut GameState, deferred_tax: f64, rolled_gain: f64, min_price: f64, what: &str, sold: &[String]) {
    let e = Exchange1031 { deferredTax: JsNum(deferred_tax), rolledGain: JsNum(rolled_gain), minPrice: JsNum(min_price),
        deadlineM: JsNum(s.month.0 + super::tables::EXCHANGE_WINDOW_M), replaced: Some(JsNum(0.0)), rolled: Some(JsNum(0.0)), what: Some(what.to_string()) };
    let mut all = std::mem::take(&mut s.exchanges);
    all.push(e);
    all.sort_by(|a, b| a.deadlineM.0.partial_cmp(&b.deadlineM.0).unwrap_or(std::cmp::Ordering::Equal));
    s.exchanges = all;
    let month = s.month.0;
    let buys: Vec<GameStateExchangeBuysItem> = s.exchangeBuys.clone().unwrap_or_default();
    let pend_ix: Vec<usize> = buys.iter().enumerate().filter(|(_, b)| b.m.0 == month && b.price.0 > 0.0 && !sold.contains(&b.bbl) && s.holdings.get(&b.bbl).is_some()).map(|(i, _)| i).collect();
    s.exchangeBuys = Some(buys.iter().enumerate().filter(|(i, b)| b.m.0 == month && !pend_ix.contains(i)).map(|(_, b)| b.clone()).collect());
    if !pend_ix.is_empty() {
        let deeds: Vec<(String, f64)> = pend_ix.iter().map(|&i| (buys[i].bbl.clone(), buys[i].price.0)).collect();
        let what = if deeds.len() == 1 { "the building bought earlier this month".to_string() } else { format!("{} buildings bought earlier this month", deeds.len()) };
        apply_exchange_replacement(s, &deeds, &what);
    }
}

/// types.ts closeDeedLedger: the deed's ledger, once trusted, read into its exit record.
pub fn close_deed_ledger(s: &mut GameState, e: &mut Exit) {
    let Some(l) = s.deedCf.as_mut().and_then(|m| m.remove(&e.bbl)) else { return };
    let trusted = l.pooled.is_none() && l.stamp.is_none() && l.from.is_some_and(|f| f.0 <= e.boughtM.0);
    if !trusted { return; }
    let Some(r) = super::firmops::ledger_result(&l, e.boughtM.0) else { return };
    e.equityIn = Some(r.r#in);
    e.equityOut = Some(r.out);
    e.irr = Some(r.irr);
    if let Some(p) = l.plan.as_ref() { if p.irr.0.is_finite() { e.planIrr = Some(p.irr); } }
}

/// leasing.ts settleDeedPayablesAtExit: the brokers paid at the closing, out of the proceeds, or accrued to the deed.
pub fn settle_deed_payables_at_exit(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) {
    if !s.leasingPayables.iter().flatten().any(|x| x.bbl == bbl && x.accrued != Some(true)) { return; }
    let all = s.leasingPayables.clone().unwrap();
    let mut keep: Vec<GameStateLeasingPayablesItem> = Vec::new();
    for x in all {
        if x.bbl != bbl || x.accrued == Some(true) { keep.push(x); continue; }
        if super::credit::fundable_now(s, dv, p, snap, true) >= x.amount.0 {
            super::credit::fund_and_book(s, dv, p, snap, x.amount.0, "leasing", true, Some(bbl));
            super::signing::partner_funds(s, bbl, x.amount.0);
            continue;
        }
        if x.amount.0 > 0.0 { super::fund::tag_deed(s, "leasing", x.amount.0, bbl); }
        keep.push(GameStateLeasingPayablesItem { accrued: Some(true), ..x });
    }
    s.leasingPayables = if keep.is_empty() { None } else { Some(keep) };
}

/// value.ts leaveDeedCond.
pub fn leave_deed_cond(s: &mut GameState, bbl: &str) {
    let Some(q) = s.holdings.get(bbl).and_then(|h| h.condIdx).map(|v| v.0) else { return };
    if !q.is_finite() { return; }
    let m = s.month;
    s.deedCond.get_or_insert_with(JsMap::new).set(bbl, GameStateDeedCondEntry { q: JsNum(q), m });
}

/// streetLoans.ts noteRegisterBuy.
pub fn note_register_buy(s: &mut GameState, bbl: &str, price: f64, from: &str) {
    s.registerBuys.get_or_insert_with(JsMap::new).set(bbl, GameStateRegisterBuysEntry { px: JsNum(max(0.0, round(price))), from: from.to_string() });
}

/// credit.ts monthlyDebtService.
pub fn monthly_debt_service(s: &GameState) -> f64 {
    let mut deeds = 0.0;
    for (_, h) in s.holdings.0.iter() {
        deeds += h.loan.val().map_or(0.0, |l| l.monthlyPmt.0);
        if let Some(m) = h.mezz.as_ref().and_then(|m| m.val()) { if m.balance.0 > 0.0 { deeds += m.monthlyPmt.0; } }
    }
    let facility = s.facility.as_ref().map_or(0.0, |f| (f.balance.0 * f.ratePct.0) / 100.0 / 12.0);
    let line = (s.loc.balance.0 * (s.econ.indexRate.0 + super::credit::LOC_SPREAD)) / 100.0 / 12.0;
    round(deeds + facility + line)
}
/// credit.ts sweepLocIdleCash: cash over a month's debt service pays the line down.
pub fn sweep_loc_idle_cash(s: &mut GameState, announce: bool) -> f64 {
    if s.loc.balance.0 <= 0.0 { return 0.0; }
    let keep = monthly_debt_service(s);
    if s.cash.0 <= keep { return 0.0; }
    let sweep = min(s.loc.balance.0, (s.cash.0 - keep).floor());
    if sweep <= 0.0 { return 0.0; }
    s.loc.balance.0 -= sweep;
    s.cash.0 -= sweep;
    super::credit::park_cash(s, sweep);
    super::credit::loc_memo_clear();
    if announce && sweep >= 25_000.0 {
        let bal = s.loc.balance.0;
        let tail = if bal > 0.0 { format!(". Balance {}.", super::credit::loc_money(bal)) } else { " — clear.".into() };
        news(s, "info", format!("Idle cash paid {} down on the line{tail}", super::credit::loc_money(sweep)));
    }
    sweep
}

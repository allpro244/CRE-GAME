//! THE PLAYER'S JOBS, A MONTH (dev.ts `tickDevelopments`, `tickRepudiation`;
//! RUST_PORT_PLAN.md phase 3 item 5).
//!
//! Each job: a site sold or gone cancels the job and its queued supply (a
//! conversion's old space comes back); a new job is queued; the month's work
//! on the S-curve is paid from the prefunded equity, the equity budget, the
//! loan and, past those, a capital call; the loan's interest is paid in cash
//! to a receiver or drawn on the reserve (topped up when it runs dry); a
//! cost-plus job carries the cost index's drift; the site's risk (dev.ts
//! `siteRisk`, on the "dev" stream); a seized lender's job is refinanced at
//! another desk once one sizes enough. Delivery (`deliver`) is NOT ported: a
//! job due this month stops with a named panic.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::nation::draw;
use super::tables as T;

fn news(s: &mut GameState, kind: &str, text: String) {
    let q = s.month;
    s.news.insert(0, NewsItem { q, kind: NewsItemKind::from_js(kind).unwrap(), text, bbl: None, why: None, lease: None });
}
fn money(x: f64) -> String { super::demand::money(x) }
fn fx(x: f64, d: u32) -> String { crate::fmt::to_fixed(x, d) }
fn o(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }
fn curve(t: f64) -> f64 { t * t * (3.0 - 2.0 * t) }

/// supply.ts cancelSupplyProject: the lot's rows off the queue, their starts unwound.
pub fn cancel_supply_project(s: &mut GameState, bbl: &str) {
    super::supply::ensure_queue(&mut s.econ);
    if let Some(b) = s.econ.brokeMonth.as_mut() {
        for p in s.econ.deliveryQueue.iter().flatten() {
            if p.bbl.as_deref() != Some(bbl) || p.broke != Some(true) { continue; }
            for k in super::appr::BUILT_CLASSES {
                let cur = b.get(k).map_or(f64::NAN, |v| v.0);
                b.set(k, JsNum(max(0.0, cur - max(0.0, p.sfByUse.get(k).map_or(0.0, |v| v.0)))));
            }
        }
    }
    s.econ.deliveryQueue.as_mut().unwrap().retain(|p| p.bbl.as_deref() != Some(bbl));
    super::supply::sync_supply_views(&mut s.econ, false);
}
/// market.ts addStock.
pub fn add_stock(e: &mut Econ, k: &str, sf: f64) {
    let base = T::get(T::CITY_STOCK, k).unwrap_or(f64::NAN);
    let cur = e.stock.get(k).map_or(base, |v| v.0);
    e.stock.set(k, JsNum(max(0.0, cur + sf)));
    let dark = e.darkSf.get_or_insert_with(|| { let mut m = JsMap::new(); for c in super::appr::BUILT_CLASSES { m.set(c, JsNum(0.0)); } m });
    let d0 = dark.get(k).map_or(0.0, |v| v.0);
    if sf > 0.0 { dark.set(k, JsNum(d0 + sf)); }
    else if sf < 0.0 { let from = min(d0, -sf); dark.set(k, JsNum(d0 - from)); }
}
/// syndicate.ts chargeDevFee (chargeDealFee): the deal's development fee on a month's spend.
fn charge_dev_fee(s: &mut GameState, bbl: &str, spend: f64) {
    let Some(w) = s.syndications.as_ref().and_then(|m| m.get(bbl)) else { return };
    let fee_rate = o(w.devFee, f64::NAN);
    if !(fee_rate > 0.0) || !(spend > 0.0) { return; }
    let f = round(fee_rate * spend);
    if !(f > 0.0) { return; }
    let t = w.lpCap.0 + w.gpCap.0;
    let lp_share = if t > 0.0 { w.lpCap.0 / t } else { 0.0 };
    super::fund::log_books_deed(s, "dev", f, bbl, false);
    super::fund::log_books(s, "fees", f);
    let w = s.syndications.as_mut().unwrap().get_mut(bbl).unwrap();
    w.feesPaid = Some(JsNum(o(w.feesPaid, 0.0) + f));
    let lp_part = round(f * lp_share);
    super::fund::pnl_add(s, "fees", lp_part - f);
    s.feeIncomeYr = Some(JsNum(o(s.feeIncomeYr, 0.0) + lp_part));
}
fn setback(d: &mut Development, m: f64, kind: &str, cost: Option<f64>, overrun: Option<f64>, months: Option<f64>) {
    if let Some(l) = d.setbackLog.as_mut() { l.push(DevSetback { m: JsNum(m), kind: DevSetbackKind::from_js(kind).unwrap(), cost: cost.map(JsNum), overrun: overrun.map(JsNum), months: months.map(JsNum) }); }
}

/// dev.ts tickRepudiation: a seized lender's job, refinanced at the cheapest open desk that sizes enough.
fn tick_repudiation(s: &mut GameState, bbl: &str, address: &str, progress: f64) {
    let month = s.month.0;
    let d = s.developments.get(bbl).unwrap().clone();
    let months_left = max(2.0, d.deliverM.0 - month);
    let held = d.lender.clone().unwrap_or_else(|| T::CONSTRUCTION_LENDER.to_string());
    let mut open: Vec<super::devdesk::Quote> = super::devdesk::construction_quotes(s, &d.mix, d.costTotal.0).into_iter().filter(|q| q.open && q.lender != held).collect();
    open.sort_by(|a, b| { let x = a.rate_pct - b.rate_pct; if x < 0.0 { std::cmp::Ordering::Less } else if x > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
    let lur = o(d.leaseUpReserve, 0.0);
    let to_complete = max(0.0, d.costTotal.0 - lur) * (1.0 - progress) + lur;
    let equity_left = max(0.0, d.equityBudget.0 - d.equitySpent.0) + o(d.equityPrefunded, 0.0);
    let mut deal = None;
    let mut short = false;
    for q in open {
        let gross = q.ltc_max * d.costTotal.0;
        let reserve = super::devdesk::reserve_for(gross, q.rate_pct, months_left);
        if gross <= d.loanBalance.0 + reserve { continue; }
        let new_money = gross - reserve - d.loanBalance.0;
        if new_money + equity_left + max(0.0, s.cash.0) < to_complete { short = true; continue; }
        deal = Some((q, gross, reserve));
        break;
    }
    let Some((q, gross, reserve)) = deal else {
        if (month - o(d.repudiatedM, month)) % 6.0 == 0.0 && s.holdings.get(bbl).is_some() {
            let text = if short {
                format!("Refinance short · {address}: no lender sizes enough. {}% built, ${}M owed to a receiver, ${}M to complete. Fund the gap or bring a partner.", fx(progress * 100.0, 0), fx(d.loanBalance.0 / 1e6, 1), fx(to_complete / 1e6, 1))
            } else {
                format!("No refinance available · {address}. {}% built, ${}M owed to a receiver; no lender quoting.", fx(progress * 100.0, 0), fx(d.loanBalance.0 / 1e6, 1))
            };
            news(s, "warn", text);
        }
        return;
    };
    let payoff = d.loanBalance.0;
    let points = round(gross * q.points);
    s.cash.0 -= points;
    super::fund::log_books_deed(s, "dev", points, bbl, false);
    {
        let d = s.developments.get_mut(bbl).unwrap();
        d.commitment = JsNum(round(gross));
        d.interestReserve = JsNum(round(reserve));
        d.reserveUsed = JsNum(0.0);
        d.drawn = JsNum(round(payoff));
        d.loanBalance = JsNum(round(payoff));
        d.ratePct = JsNum(q.rate_pct);
        d.lender = Some(q.lender.to_string());
        d.repudiatedM = None;
        d.replaceM = None;
    }
    let f = &mut s.lenderRel;
    let was = f.get(q.lender).map_or(20.0, |v| v.0);
    f.set(q.lender, JsNum(max(0.0, min(100.0, was + 3.0))));
    let to_build = round(gross - reserve - payoff);
    if s.holdings.get(bbl).is_some() {
        news(s, "deal", format!("Construction refinanced · {address} · {} · {}% · ${}M: ${}M to the receiver, ${}M to complete, ${}k points. Work resumes.",
            q.lender, fx(q.rate_pct, 2), fx(gross / 1e6, 1), fx(payoff / 1e6, 1), fx(to_build / 1e6, 1), fx(points / 1e3, 0)));
    }
}

/// dev.ts tickDevelopments.
pub fn tick_developments(s: &mut GameState) {
    let keys: Vec<String> = s.developments.0.iter().map(|(k, _)| k.clone()).collect();
    for key in keys {
        let month = s.month.0;
        let Some(d) = s.developments.get(&key) else { continue };
        let bbl = d.bbl.clone();
        let address = super::lots::with_parcels(|p| p.get(&bbl).map(|r| r.address.clone()));
        if address.is_none() || s.holdings.get(&bbl).is_none() {
            cancel_supply_project(s, &bbl);
            let d = s.developments.get(&key).unwrap();
            if d.mode.as_ref().is_some_and(|m| m.as_str() == "reuse") {
                if let (Some(from), Some(old)) = (d.reuseFrom.clone(), d.reuseOldSf.filter(|v| v.0 != 0.0 && !v.0.is_nan())) {
                    for (u, sh) in from.0.iter() { if sh.0 > 0.0 { add_stock(&mut s.econ, u, old.0 * sh.0); } }
                }
            }
            s.developments.remove(&key);
            continue;
        }
        let address = address.unwrap();
        if d.piped != Some(true) {
            let src = if d.mode.as_ref().is_some_and(|m| m.as_str() == "reuse") { "reuse" } else { "player" };
            let sf_by_use = super::supply::programme_sf(super::supply::rentable_from_spec(d.sf.0, d.floors.0), &d.mix);
            let (st, dl) = (d.startM.0, d.deliverM.0);
            s.developments.get_mut(&key).unwrap().piped = Some(true);
            super::supply::queue_supply_project(s, &bbl, SupplySource::from_js(src).unwrap(), Some(st), dl, sf_by_use);
        }
        let d = s.developments.get_mut(&key).unwrap();
        let span = max(1.0, d.deliverM.0 - d.startM.0);
        let t0 = max(0.0, min(1.0, (month - 1.0 - d.startM.0) / span));
        let t1 = max(0.0, min(1.0, (month - d.startM.0) / span));
        let build_spend = max(0.0, d.costTotal.0 - o(d.leaseUpReserve, 0.0));
        let spent_so_far = o(d.buildSpent, round(build_spend * curve(t0)));
        let spend_now = max(0.0, round(build_spend * curve(t1)) - spent_so_far);
        d.buildSpent = Some(JsNum(spent_so_far + spend_now));
        if d.repudiatedM.is_some() && month >= o(d.replaceM, 0.0) { tick_repudiation(s, &key, &address, curve(t1)); }

        if spend_now > 0.0 {
            let d = s.developments.get_mut(&key).unwrap();
            let from_pre = min(o(d.equityPrefunded, 0.0), spend_now);
            d.equityPrefunded = Some(JsNum(o(d.equityPrefunded, 0.0) - from_pre));
            let rest = spend_now - from_pre;
            let equity_left = max(0.0, d.equityBudget.0 - d.equitySpent.0);
            let from_equity = min(equity_left, rest);
            let hard_room = if d.repudiatedM.is_some() { 0.0 } else { max(0.0, (d.commitment.0 - d.interestReserve.0) - (d.drawn.0 - d.reserveUsed.0)) };
            let from_loan = min(hard_room, rest - from_equity);
            let unfunded = rest - from_equity - from_loan;
            d.equitySpent.0 += from_equity;
            d.drawn.0 += from_loan;
            d.loanBalance.0 += from_loan;
            s.cash.0 -= from_equity + unfunded;
            super::fund::log_books_deed(s, "dev", from_equity + unfunded, &bbl, false);
            charge_dev_fee(s, &bbl, spend_now);
            if unfunded > 0.0 {
                let d = s.developments.get_mut(&key).unwrap();
                d.equitySpent.0 += unfunded;
                d.lastCapitalCall = Some(JsNum(unfunded));
                d.lastCapitalCallM = Some(JsNum(month));
                let amt = if unfunded >= 1_000_000.0 { format!("${}M", fx(unfunded / 1_000_000.0, 2)) } else { format!("${}K", crate::fmt::number_to_string(round(unfunded / 1000.0))) };
                news(s, "warn", format!("Equity call · {address} · {amt}. Budget exceeded remaining equity and loan commitment; funded from cash."));
            }
        }

        let d = s.developments.get(&key).unwrap();
        if d.loanBalance.0 > 0.0 && d.repudiatedM.is_some() {
            let interest = round((d.loanBalance.0 * d.ratePct.0) / 100.0 / 12.0);
            s.cash.0 -= interest;
            super::fund::log_books_deed(s, "debtSvc", interest, &bbl, false);
        } else if d.loanBalance.0 > 0.0 {
            let d = s.developments.get_mut(&key).unwrap();
            let interest = round((d.loanBalance.0 * d.ratePct.0) / 100.0 / 12.0);
            let mut topped = false;
            if d.reserveUsed.0 + interest > d.interestReserve.0 {
                let extra = round(super::devdesk::reserve_for(d.commitment.0, d.ratePct.0, max(3.0, d.deliverM.0 - month)) * 0.5) + interest;
                d.interestReserve.0 += extra;
                d.commitment.0 += extra;
                topped = true;
            }
            d.reserveUsed.0 += interest;
            d.loanBalance.0 += interest;
            d.drawn.0 += interest;
            if topped { news(s, "info", format!("Interest reserve exhausted · {address}. Lender topped it up; added to the loan balance.")); }
        }

        let d = s.developments.get(&key).unwrap();
        if d.contract.as_str() == "costplus" && month > d.startM.0 {
            let remaining = max(0.0, d.hardCost.0 * (1.0 - curve(t1)));
            let prev = s.econ.history.last().and_then(|h| h.costIdx).map(|v| v.0);
            let base = match prev { Some(p) if p != 0.0 && !p.is_nan() => s.econ.costIdx.0 / p - 1.0, _ => 0.0 };
            let drift = base + (-0.0008 + (0.0008 - -0.0008) * draw(s, "dev"));
            let escal = round(remaining * drift);
            if escal > 0.0 { let d = s.developments.get_mut(&key).unwrap(); d.costTotal.0 += escal; d.hardCost.0 += escal; d.equityBudget.0 += escal; }
        }

        let gmp = s.developments.get(&key).unwrap().contract.as_str() == "gmp";
        match super::cityjobs::site_risk(s, curve(t1), gmp, "dev") {
            Some((frac, late)) if late == 0.0 => {
                let d = s.developments.get_mut(&key).unwrap();
                let extra = round(d.costTotal.0 * frac);
                let from_c = min(max(0.0, d.contingency.0 - d.contingencyUsed.0), extra);
                d.contingencyUsed.0 += from_c;
                let overrun = extra - from_c;
                d.costTotal.0 += overrun; d.hardCost.0 += overrun; d.equityBudget.0 += overrun;
                d.events.0 += 1.0;
                setback(d, month, "change", Some(extra), Some(overrun), None);
                let text = if overrun > 0.0 { format!("Change orders at {address}: {}; {} over contingency, funded by you.", money(extra), money(overrun)) }
                    else { format!("Change orders at {address}: {}, absorbed by the contingency.", money(extra)) };
                news(s, if overrun > 0.0 { "warn" } else { "info" }, text);
            }
            Some((frac, late)) if frac == 0.0 => {
                let d = s.developments.get_mut(&key).unwrap();
                d.deliverM.0 += late;
                let dl = d.deliverM.0;
                super::cityjobs::reschedule_supply_project(s, &bbl, dl);
                let d = s.developments.get_mut(&key).unwrap();
                d.events.0 += 1.0;
                setback(d, month, "delay", None, None, Some(late));
                news(s, "warn", format!("Delay · {address} · weather and inspections · delivery now {}.", super::econ::month_label(dl)));
            }
            Some((frac, late)) => {
                let d = s.developments.get_mut(&key).unwrap();
                let extra = round(d.costTotal.0 * frac);
                let from_c = min(max(0.0, d.contingency.0 - d.contingencyUsed.0), extra);
                d.contingencyUsed.0 += from_c;
                let overrun = extra - from_c;
                d.costTotal.0 += overrun; d.hardCost.0 += overrun; d.equityBudget.0 += overrun;
                d.deliverM.0 += late;
                let dl = d.deliverM.0;
                super::cityjobs::reschedule_supply_project(s, &bbl, dl);
                let d = s.developments.get_mut(&key).unwrap();
                d.events.0 += 1.0;
                setback(d, month, "sub", Some(extra), Some(overrun), Some(late));
                news(s, "warn", format!("Subcontractor default · {address} · {} to re-tender · delivery now {}.", money(extra), super::econ::month_label(dl)));
            }
            None => {}
        }
        if month >= s.developments.get(&key).unwrap().deliverM.0 { panic!("devmonth: deliver (a job due to deliver) is not ported"); }
    }
}

//! THE PLAYER'S JOBS, A MONTH (dev.ts `tickDevelopments`, `tickRepudiation`;
//! RUST_PORT_PLAN.md phase 3 item 5).
//!
//! Each job: a site sold or gone cancels the job and its queued supply (a
//! conversion's old space comes back); a new job is queued; the month's work
//! on the S-curve is paid from the prefunded equity, the equity budget, the
//! loan and, past those, a capital call; the loan's interest is paid in cash
//! to a receiver or drawn on the reserve (topped up when it runs dry); a
//! cost-plus job carries labor and material prices as they move; the site's risk (dev.ts
//! `siteRisk`, on the "dev" stream); a seized lender's job is refinanced at
//! another desk once one sizes enough; a job due delivers (`deliver`): the
//! building on the map, its tenants (a build-to-suit, the anchors, the
//! pre-lets signed through signing.rs), the mini-perm, the year's appraisal
//! struck, the alert. A pre-let with no letter (an old save's) stops with a
//! named panic: leasing.ts `genAnchorTenant` is not ported.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum, Nullable};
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

/// dev.ts tickRepudiation: a seized lender's job, refinanced. At the cheapest desk whose loan finishes it on the equity you
/// planned; where none lends that much, at the one that lends most, so the least comes from your cash. The cheapest rate
/// alone took a bank that could lend 14% of the cost, and its owner paid the other $4.3M in capital calls.
fn tick_repudiation(s: &mut GameState, bbl: &str, address: &str, progress: f64) {
    let month = s.month.0;
    let d = s.developments.get(bbl).unwrap().clone();
    let months_left = max(2.0, d.deliverM.0 - month);
    let held = d.lender.clone().unwrap_or_else(|| T::CONSTRUCTION_LENDER.to_string());
    let mut open: Vec<super::devdesk::Quote> = super::devdesk::construction_quotes(s, &super::devdesk::asker(s, Some(super::devdesk::YOU)), &d.mix, d.costTotal.0).into_iter().filter(|q| q.open && q.lender != held).collect();
    open.sort_by(|a, b| { let x = a.all_in() - b.all_in(); if x < 0.0 { std::cmp::Ordering::Less } else if x > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
    let lur = o(d.leaseUpReserve, 0.0);
    let to_complete = max(0.0, d.costTotal.0 - lur) * (1.0 - progress) + lur;
    let equity_left = max(0.0, d.equityBudget.0 - d.equitySpent.0) + o(d.equityPrefunded, 0.0);
    // (a fund's job is paid for by the fund)
    let purse = if super::credit::fund_purse(s, s.holdings.get(bbl)) { s.fund.as_ref().and_then(|f| f.val()).map_or(0.0, |f| max(0.0, f.cash.0) + max(0.0, f.uncalled.0)) } else { max(0.0, s.cash.0) };
    let mut fits = Vec::new();
    let mut short = false;
    for q in open {
        let gross = q.ltc_max * d.costTotal.0;
        let reserve = super::devdesk::reserve_for(gross, q.rate_pct, months_left);
        if gross <= d.loanBalance.0 + reserve { continue; }
        let new_money = gross - reserve - d.loanBalance.0;
        if new_money + equity_left + purse < to_complete { short = true; continue; }
        fits.push((q, gross, reserve, new_money));
    }
    let most = |v: &[(super::devdesk::Quote, f64, f64, f64)]| (0..v.len()).reduce(|a, b| if v[b].3 > v[a].3 { b } else { a });
    let pick = fits.iter().position(|x| x.3 + equity_left >= to_complete).or_else(|| most(&fits));
    let Some((q, gross, reserve, _)) = pick.map(|i| fits.swap_remove(i)) else {
        if (month - o(d.repudiatedM, month)) % 6.0 == 0.0 && s.holdings.get(bbl).is_some() {
            let text = if short {
                format!("Refinance short · {address}: no lender will lend enough. {}% built, ${}M owed to the failed lender's receiver, ${}M to complete. More of your own equity would close the gap.", fx(progress * 100.0, 0), fx(d.loanBalance.0 / 1e6, 1), fx(to_complete / 1e6, 1))
            } else {
                format!("No refinance available · {address}. {}% built, ${}M owed to the failed lender's receiver; no other lender will lend enough to repay it.", fx(progress * 100.0, 0), fx(d.loanBalance.0 / 1e6, 1))
            };
            news(s, "warn", text);
        }
        return;
    };
    let payoff = d.loanBalance.0;
    let points = round(gross * q.points);
    s.cash.0 -= points;
    super::fund::log_books_deed(s, "dev", points, bbl, false);
    super::lenderfile::note_borrowed(s, q.lender, round(gross));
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
        d.relentM = Some(JsNum(month));
    }
    super::devdesk::sign_yours(s, bbl, q.spread, q.open_spread, 0.0);
    let to_build = round(gross - reserve - payoff);
    if s.holdings.get(bbl).is_some() {
        news(s, "deal", format!("Construction refinanced · {address} · {} · {}% · ${}M: ${}M to the receiver, ${}M to complete, ${}k in fees. Work resumes.",
            q.lender, fx(q.rate_pct, 2), fx(gross / 1e6, 1), fx(payoff / 1e6, 1), fx(to_build / 1e6, 1), fx(points / 1e3, 0)));
    }
}

/// dev.ts tickDevelopments.
pub fn tick_developments(s: &mut GameState) {
    super::devlease::end_broken_prelets(s);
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
            let sf_by_use = super::supply::programme_sf(super::supply::job_rentable(d.sf.0, d.floors.0, d.net), &d.mix);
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
                news(s, "warn", format!("Equity call · {address} · {amt}. Costs exceeded the remaining equity and loan, so it was paid from your cash."));
            }
        }

        let d = s.developments.get(&key).unwrap();
        if d.loanBalance.0 > 0.0 && d.repudiatedM.is_some() {
            let interest = round((d.loanBalance.0 * d.ratePct.0) / 100.0 / 12.0);
            s.cash.0 -= interest;
            super::fund::log_books_deed(s, "debtSvc", interest, &bbl, false);
        } else if d.loanBalance.0 > 0.0 {
            let rate = super::devdesk::this_month(&s.econ, d.spread, d.ratePct);
            let d = s.developments.get_mut(&key).unwrap();
            d.ratePct = rate;
            let interest = round((d.loanBalance.0 * rate.0) / 100.0 / 12.0);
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
            if topped { news(s, "info", format!("Interest reserve exhausted · {address}. The lender added to it, which increases the loan.")); }
        }

        let d = s.developments.get(&key).unwrap();
        // COST-PLUS: the owner pays what labor and materials cost on the day, up or down; the contractor's fee was agreed when
        // the ground broke (`gcBid`), so the work left moves with the input index and not with how busy builders are now.
        // It was read against the month's own index, so it never moved, and it could only ever have added: market costs rose
        // 11% over 40 such jobs and their owner paid 0.2% (CONSTRUCTION_COST_FINDINGS.md).
        if d.contract.as_str() == "costplus" {
            if let Some(now) = s.econ.costInputIdx.filter(|v| v.0 > 0.0) {
                let remaining = max(0.0, d.hardCost.0 * (1.0 - curve(t1)));
                let moved = d.inputsAt.filter(|v| v.0 > 0.0).map_or(0.0, |was| round(remaining * (now.0 / was.0 - 1.0)));
                let d = s.developments.get_mut(&key).unwrap();
                d.inputsAt = Some(now);
                if moved != 0.0 {
                    d.costTotal.0 += moved; d.hardCost.0 += moved; d.equityBudget.0 += moved;
                    d.pricesMoved = Some(JsNum(o(d.pricesMoved, 0.0) + moved));
                }
            }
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
                news(s, "warn", format!("Subcontractor failed · {address} · {} to replace it · delivery now {}.", money(extra), super::econ::month_label(dl)));
            }
            None => {}
        }
        if month >= s.developments.get(&key).unwrap().deliverM.0 { deliver(s, &key, &address); }
    }
}

// ---------------------------------------------------------------- delivery

/// products.ts: each product's use and the suite its type lets.
pub(crate) const PRODUCT_SUITE: [(&str, &str, f64); 10] = [("pad", "retail", 15_000.0), ("strip", "retail", 1_800.0), ("neighborhood", "retail", 2_000.0),
    ("community", "retail", 2_500.0), ("power", "retail", 3_000.0), ("grocery", "retail", 70_000.0), ("flex", "industrial", 5_000.0),
    ("shallowbay", "industrial", 15_000.0), ("bulk", "industrial", 1_000_000.0), ("manufacturing", "industrial", 500_000.0)];
pub(super) const MINI_PERM_SPREAD: f64 = 2.1;
const MINI_PERM_IO_M: f64 = 24.0;
pub(super) const MINI_PERM_TERM_M: f64 = 60.0;
/// What a construction lender's own loan is tested on, yours or a firm's: the coverage and the loan to value it keeps, and
/// the month its tests begin, once the building has had time to let.
pub(super) fn mini_perm_tests(month: f64) -> (f64, f64, f64) { (1.05, 0.9, month + 36.0) }
const DRIFT_CAP: f64 = 34.0;
const TOTAL_CAP: f64 = 36.0;

/// proforma.ts dominantOf: the first use holding the largest share.
pub fn dominant_of(mix: &JsMap<JsNum>) -> &'static str {
    let mut best: Option<&str> = None;
    let mut bv = f64::NEG_INFINITY;
    for (k, v) in mix.0.iter() { if best.is_none() || v.0 > bv { best = Some(k.as_str()); bv = v.0; } }
    match best { Some(k) => super::appr::BUILT_CLASSES.iter().copied().find(|c| *c == k).unwrap_or("office"), None => "office" }
}
/// demand.ts nudgeBlockDemand.
pub fn nudge_block_demand(s: &mut GameState, block: &str, pts: f64) {
    let ee = s.blockE.get_or_insert_with(JsMap::new);
    let e = crate::jsnum::fixed(max(-DRIFT_CAP, min(DRIFT_CAP, ee.get(block).map_or(0.0, |v| v.0) + pts)), 2);
    if e == 0.0 { ee.remove(block); } else { ee.set(block, JsNum(e)); }
    let anchor = s.blockA.as_ref().and_then(|a| a.get(block)).map_or(0.0, |v| v.0);
    let next = crate::jsnum::fixed(max(-TOTAL_CAP, min(TOTAL_CAP, anchor + e)), 2);
    if next == 0.0 { s.blockD.remove(block); } else { s.blockD.set(block, JsNum(next)); }
}
pub(crate) fn tenant(name: &str, use_: &str, sector: Sector, ind: Option<JsNum>, credit: f64, sf: f64, rent: f64, net: bool, recovery: &str, start: f64, end: f64, bump: Option<JsNum>, deposit: f64) -> Tenant {
    Tenant { zSeen: None, tasteU: None, name: name.into(), fid: None, ind, hcRef: None, spw: None, hdNote: None, staffSign: None, empRef: None, empInd: None, catch: None, quality: None, rentBud: None,
        r#use: TenantUse::from_js(use_), sector, credit: JsNum(credit), sf: JsNum(sf), rentPsf: JsNum(rent), bumpPct: bump, net, recovery: TenantRecovery::from_js(recovery),
        baseStopPsf: None, expPsf: None, startM: JsNum(start), endM: JsNum(end), freeUntilM: None, fitM: None, rentM: None, renewal: None, defaulted: None, deposit: Some(JsNum(deposit)), staff: Some(JsNum(1.0)),
        fin: None, askedM: None, reliefAskedM: None, nonRenewM: None, nonRenewWhy: None, leavingFor: None, next: None, strainedM: None, floorLo: None, floorHi: None }
}
fn event(m: f64, kind: &str) -> PropertyEvent {
    PropertyEvent { m: JsNum(m), kind: PropertyEventKind::from_js(kind).unwrap(), r#use: None, sf: None, floors: None, party: None, otherParty: None, amount: None, outcome: None }
}
fn resolve(s: &GameState, bbl: &str) -> Option<ParcelRecord> {
    super::lots::with_parcels(|p| { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, bbl) })
}

/// THE BUILDING A CONVERSION OF THE LOT WORKS IN, as it was built (converted before: as it stood before that). The city
/// goes on drawing it; no figure reads it.
pub(crate) fn standing_shell(s: &GameState, bbl: &str) -> Shell {
    s.built.get(bbl).map_or(Nullable::Null, |b| b.shell.clone().unwrap_or_else(|| Nullable::Val(b.clone().into())))
}
/// The design that building wears.
pub(crate) fn design_of(shell: &Option<Shell>) -> Option<BuildingDesign> {
    match shell { Some(Nullable::Val(b)) => b.design.clone(), _ => None }
}

/// dev.ts deliver.
fn deliver(s: &mut GameState, key: &str, address: &str) {
    let month = s.month.0;
    let d = s.developments.get(key).unwrap().clone();
    let bbl = d.bbl.clone();
    s.delivered = Some(JsNum(o(s.delivered, 0.0) + 1.0));
    let dmix = d.mix.clone();
    let dom = dominant_of(&dmix);
    let reuse = d.mode.as_ref().is_some_and(|m| m.as_str() == "reuse");
    // (a conversion begun before the shell was kept has none, and its building is still on the lot)
    let shell = d.shell.clone().or_else(|| reuse.then(|| standing_shell(s, &bbl)));
    s.built.set(&bbl, BuiltOverride { class: BuiltClassOrLand::from_js(dom).unwrap(), design: d.design.clone().or_else(|| design_of(&shell)), mix: Some(dmix.clone()), bldgArea: d.sf, floors: d.floors, buildSpec: None,
        yearBuilt: JsNum(T::START_YEAR + (month / 12.0).floor()), suites: None, cov: d.coverage, product: None, draw: None, anchors: None, house: None, net: d.net, shell });
    if let Some(&(pk, pu, suite)) = d.product.as_deref().and_then(|k| PRODUCT_SUITE.iter().find(|x| x.0 == k)) {
        let b = s.built.get_mut(&bbl).unwrap();
        b.product = Some(pk.to_string());
        let mut su = JsMap::new(); su.set(pu, JsNum(min(suite, d.sf.0))); b.suites = Some(su);
        if let Some(dr) = d.draw { b.draw = Some(JsNum(crate::jsnum::fixed(dr.0, 2))); }
        if let Some(a) = d.anchors.as_ref().filter(|a| !a.is_empty()) { b.anchors = Some(a.iter().map(|x| x.name.clone()).collect()); }
    }
    let block = super::lots::with_parcels(|p| super::demand::demand_model(p).of_bbl_ix.get(&bbl).map(|&i| super::demand::demand_model(p).of_bbl[i].1.clone()));
    if let Some(b) = block { nudge_block_demand(s, &b, min(4.0, 1.0 + d.sf.0 / 150_000.0)); }
    let firm = s.firm.as_ref().map(|f| f.short.clone()).unwrap_or_else(|| "You".into());
    let mut ev = event(month, "delivered");
    ev.r#use = Some(dom.to_string()); ev.sf = Some(d.sf); ev.floors = Some(d.floors); ev.party = Some(firm);
    super::signing::record_property_event(s, &bbl, ev);

    let spec = o(d.spec, 0.5);
    let bones_year = if reuse { super::lots::with_parcels(|p| p.get(&bbl).map(|r| r.yearBuilt.0)).unwrap_or(T::START_YEAR) } else { s.built.get(&bbl).unwrap().yearBuilt.0 };
    s.built.get_mut(&bbl).unwrap().buildSpec = Some(JsNum(spec));
    let mut bones = super::lots::with_parcels(|p| p.get(&bbl).cloned()).unwrap();
    bones.yearBuilt = JsNum(bones_year); bones.buildSpec = Some(JsNum(spec));
    // built part by part (phase 5): the grades are saved, and each part opens at its own grade
    bones.grades = d.grades.clone();
    match &d.grades {
        Some(g) => { s.gradesOf.get_or_insert_with(JsMap::new).set(&bbl, g.clone()); }
        None => { if let Some(m) = s.gradesOf.as_mut() { m.remove(&bbl); } }
    }
    let ceiling = super::rent::cond_ceiling(&bones, month);
    let ops = s.opsPolicy.clone();
    let min_default = s.minLeaseDefault;
    let deposits;
    {
        let h = s.holdings.get_mut(&bbl).unwrap();
        h.condition = Condition::from_js("good").unwrap();
        h.taxAbate = d.taxAbate.as_ref().map(|a| HoldingTaxAbate { pct: a.pct, untilM: JsNum(month + a.years.0 * 12.0) });
        if bones.grades.is_some() {
            let mut p = [0.0; 4];
            for i in 0..4 { p[i] = min(ceiling, crate::land::value::opening_cond_idx(super::parts::part_spec(&bones, i))); }
            h.parts = Some(super::parts::to(p));
            h.condIdx = Some(JsNum(super::parts::parts_mean(&p)));
        } else {
            let c = min(ceiling, crate::land::value::opening_cond_idx(spec));
            h.condIdx = Some(JsNum(c));
            h.parts = Some(super::parts::to([c; 4]));   // a new building: four new parts
        }
        h.service = Some(JsNum(ops.as_ref().map_or(0.0, |o| o.service.0)));
        h.stance = Some(JsNum(ops.as_ref().and_then(|o| o.stance).map_or(0.0, |v| v.0)));
        h.plan = Some(JsNum(ops.as_ref().map_or(1.0, |o| o.plan.0)));
        if let Some(m) = min_default.filter(|v| v.0 != 0.0 && !v.0.is_nan()) { if h.minLeaseSf.is_none() { h.minLeaseSf = Some(m); } }
        h.svcIdx = Some(JsNum(0.70));
        h.lastCapM = Some(JsNum(month));
        // (a lease signed on a site before letters were withdrawn at the start of work ends here, its deposit handed back)
        deposits = super::deedexit::deposits_on(h);
        h.tenants = Vec::new();
        h.deliveredM = Some(JsNum(month));
    }
    super::signing::move_deposit(s, &bbl, -deposits);
    let saved = max(0.0, d.contingency.0 - d.contingencyUsed.0);
    if let Some(b) = &d.bts {
        let dep = super::leasereads::deposit_for(b.rentPsf.0, b.sf.0, b.credit.0);
        super::signing::move_deposit(s, &bbl, dep);
        let rec = b.recovery.as_str();
        s.holdings.get_mut(&bbl).unwrap().tenants.push(tenant(&b.name, b.r#use.as_str(), b.sector, b.ind, b.credit.0, b.sf.0, b.rentPsf.0, rec == "nnn", rec, month, month + b.termM.0, b.bumpPct, dep));
        let mut ev = event(month, "major-lease");
        ev.party = Some(b.name.clone()); ev.sf = Some(b.sf); ev.amount = Some(JsNum(round(b.rentPsf.0 * b.sf.0)));
        ev.outcome = Some(format!("{}-year build-to-suit", crate::fmt::number_to_string(round(b.termM.0 / 12.0))));
        super::signing::record_property_event(s, &bbl, ev);
    }
    for a in d.anchors.iter().flatten() {
        let dep = super::leasereads::deposit_for(a.rentPsf.0, a.sf.0, a.credit.0);
        super::signing::move_deposit(s, &bbl, dep);
        s.holdings.get_mut(&bbl).unwrap().tenants.push(tenant(&a.name, a.r#use.as_str(), a.sector, a.ind, a.credit.0, a.sf.0, a.rentPsf.0, true, a.recovery.as_str(), month, month + a.termM.0, a.bumpPct, dep));
        let mut ev = event(month, "major-lease");
        ev.party = Some(a.name.clone()); ev.sf = Some(a.sf); ev.amount = Some(JsNum(round(a.rentPsf.0 * a.sf.0)));
        ev.outcome = Some(format!("{}-year anchor lease", crate::fmt::number_to_string(round(a.termM.0 / 12.0))));
        super::signing::record_property_event(s, &bbl, ev);
    }
    {
        let h = s.holdings.get_mut(&bbl).unwrap();
        if dmix.get("multifamily").map_or(0.0, |v| v.0) > 0.0 { h.occ = Some(JsNum(0.0)); }
        // what it cost to build: the contingency nothing called on comes back in cash, and was never spent
        let cost = d.costTotal.0 - saved;
        let base = h.assessed.map_or(h.costBasis.0, |v| v.0);
        h.costBasis.0 += cost;
        h.assessed = Some(JsNum(base + cost));
    }
    if saved > 0.0 { s.cash.0 += saved; super::fund::log_books_deed(s, "dev", -saved, &bbl, false); }
    let mut d = d;
    let lease = o(d.leaseUpReserve, 0.0);
    let mut held_reserve = 0.0;
    if lease > 0.0 {
        let room = max(0.0, d.commitment.0 - d.drawn.0);
        let advance = min(lease, room);
        d.drawn.0 += advance;
        let in_fund = super::credit::fund_purse(s, s.holdings.get(&bbl));
        if in_fund { d.loanBalance.0 += advance; s.cash.0 += advance; super::fund::log_books_deed(s, "dev", -advance, &bbl, false); } else { held_reserve = advance; }
        let text = if advance < lease { format!("Lease-up reserve short · {address}: the loan covers {} of {}. The rest of the TI and LC comes from your cash.", money(advance), money(lease)) }
            else if in_fund { format!("Lease-up reserve at {address} ({}) is released for the first tenants' TI.", money(lease)) }
            else { format!("Lease-up reserve · {address} · {} held by the lender; it pays TI and debt service shortfalls before your cash does.", money(lease)) };
        news(s, if advance < lease { "warn" } else { "info" }, text);
    }
    if let Some(built) = resolve(s, &bbl) {
        let h = s.holdings.get(&bbl).unwrap();
        let mut shell = JsMap::new();
        for u in super::leasedesk::leasable_uses(&built) {
            if u == "multifamily" { continue; }
            let free = round(super::leasereads::use_vacant_sf(&built, h, &u, Some(month)));
            if free > 0.0 { shell.set(&u, JsNum(free)); }
        }
        let h = s.holdings.get_mut(&bbl).unwrap();
        h.shellSf = if shell.is_empty() { None } else { Some(shell) };
    }
    let tk = d.takeout.clone();
    let tk_kind = tk.as_ref().and_then(|t| t.get("kind")).and_then(|k| k.as_str()).map(|x| x.to_string());
    let tk_num = |f: &str| tk.as_ref().and_then(|t| t.get(f)).and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
    let fixed_tk = tk_kind.as_deref() == Some("fixed");
    let cap_tk = tk_kind.as_deref() == Some("cap") && tk_num("expiresM") > month;
    let index = s.econ.indexRate.0;
    let over = o(d.openSpread, MINI_PERM_SPREAD);
    let take_rate = if fixed_tk { tk_num("ratePct") } else { crate::jsnum::fixed((if cap_tk { min(index, tk_num("strike")) } else { index }) + over, 2) };
    let lender = d.lender.clone().unwrap_or_else(|| T::CONSTRUCTION_LENDER.to_string());
    {
        let h = s.holdings.get_mut(&bbl).unwrap();
        let lb = h.loan.val().map_or(0.0, |l| l.balance.0);
        let mb = match &h.mezz { Some(crate::state::Nullable::Val(m)) => m.balance.0, _ => 0.0 };
        let carried = max(0.0, round(lb + mb));
        if matches!(h.mezz, Some(crate::state::Nullable::Val(_))) { h.mezz = Some(crate::state::Nullable::Null); }
        let bal = d.loanBalance.0 + carried;
        h.loan = crate::state::Nullable::Val(Loan { dflt: None, renewedM: None, origValue: None, product: "miniperm".into(), floating: Some(!fixed_tk), bench: if fixed_tk { None } else { LoanBench::from_js("long") },
            points: None, recourse: None, prepay: LoanPrepay::from_js("open"), prepayUntilM: Some(JsNum(month)), kicker: None, extensions: None,
            principal: JsNum(bal), balance: JsNum(bal), ratePct: JsNum(take_rate), spread: JsNum(over), ioUntilM: JsNum(month + MINI_PERM_IO_M), amortYears: JsNum(30.0),
            maturityM: JsNum(month + MINI_PERM_TERM_M), monthlyPmt: JsNum(round((bal * take_rate) / 100.0 / 12.0)), capPremium: None, minDSCR: JsNum(mini_perm_tests(month).0), maxLTV: JsNum(mini_perm_tests(month).1), sweep: false,
            cleanQs: JsNum(0.0), dscrFail: None, testM: Some(JsNum(super::playerloans::BANK_TEST_M)), trap: None, breachMs: None, curedPaid: None, arrearsMs: None, pastDue: None, fileDue: None, originM: JsNum(month), holidayUntilM: Some(JsNum(mini_perm_tests(month).2)),
            leaseUpRoom: if held_reserve > 0.0 { Some(JsNum(held_reserve)) } else { None }, holder: Some(lender.clone()), holderFirmId: None, share: d.share,
            cap: if cap_tk { Some(LoanCap { strike: JsNum(tk_num("strike")), expiresM: JsNum(tk_num("expiresM")) }) } else { None } });
    }
    s.lois.retain(|l| !(l.kind.as_str() == "prelease" && l.bbl == bbl));
    let (mut placed, mut lost) = (0.0, 0.0);
    let mut names = super::draws::Names::default();
    for sg in d.signed.iter().flatten() {
        let Some(built) = resolve(s, &bbl) else { lost += sg.sf.0; continue };
        let Some(loi) = &sg.loi else {
            // an older save's pre-let: a size and a discount, placed at market (leasing.ts genAnchorTenant)
            let mut h = s.holdings.get(&bbl).unwrap().clone();
            let mut ok = super::devlease::gen_anchor_tenant(s, &mut names, &built, &mut h, sg.sf.0, sg.discount.0, Some(&sg.r#use));
            if !ok {
                let vac = super::leasereads::use_vacant_sf(&built, &h, &sg.r#use, Some(month));
                ok = vac >= 1.0 && super::devlease::gen_anchor_tenant(s, &mut names, &built, &mut h, vac, sg.discount.0, Some(&sg.r#use));
            }
            s.holdings.set(&bbl, h);
            if ok { placed += 1.0; } else { lost += sg.sf.0; }
            continue;
        };
        let before = s.holdings.get(&bbl).unwrap().tenants.len();
        let mut l = loi.clone();
        l.kind = LOIKind::from_js("new").unwrap();
        l.expiresM = JsNum(month + 1.0);
        let fee = sg.fee.map(|v| v.0); // the broker's rate on the day it was signed
        let failed = super::signing::sign_loi(s, &built, &bbl, &mut l, fee).is_err() || s.holdings.get(&bbl).unwrap().tenants.len() <= before;
        if failed { lost += sg.sf.0; } else { placed += 1.0; }
    }
    if lost > 0.0 {
        news(s, "warn", format!("{address} opened; tenants who had signed for {}k sf could not move in. {} signed tenant{} moved in.",
            fx(lost / 1000.0, 1), crate::fmt::number_to_string(placed), if placed == 1.0 { "" } else { "s" }));
    }
    s.holdings.get_mut(&bbl).unwrap().leasingHold = None;
    let h = s.holdings.get(&bbl).unwrap();
    if h.autoLease.is_none() && h.groundLeased != Some(true) {
        if let Some(built) = resolve(s, &bbl) {
            let on_close = match s.autoLeaseNew { Some(v) => v, None => s.holdings.0.iter().any(|(_, h)| h.autoLease == Some(true) && h.groundLeased != Some(true)) };
            if !super::leasedesk::leasable_uses(&built).is_empty() && on_close { s.holdings.get_mut(&bbl).unwrap().autoLease = Some(true); }
        }
    }
    s.developments.remove(key);
    // value.ts restrikeAppraisal
    if let (Some(h), Some(rec)) = (s.holdings.get(&bbl).cloned(), resolve(s, &bbl)) {
        let v = super::lots::with_parcels(|p| { let mut dv = super::streetmonth::DeskViews::new(p); super::credit::live_holding_value(s, &mut dv, &rec, &h) });
        let h = s.holdings.get_mut(&bbl).unwrap();
        h.yrApprV = Some(JsNum(round(v)));
        h.yrApprY = Some(JsNum((month / 12.0).floor()));
        h.yrApprM = Some(JsNum(month));
    }
    if let Some(said) = d.said.clone() {
        let appraised = s.holdings.get(&bbl).and_then(|h| h.yrApprV);
        s.builtRecords.get_or_insert_with(Vec::new).push(BuiltRecord { bbl: bbl.clone(), r#use: d.r#use, sf: d.sf, floors: d.floors, said, openedM: JsNum(month), cost: JsNum(round(d.costTotal.0 - saved)), setbacks: d.events, appraised, setbackLog: d.setbackLog.clone().filter(|l| !l.is_empty()) });
    }
    let due = if s.holdings.get(&bbl).and_then(|h| h.loan.val()).is_some_and(|l| l.balance.0 > 0.0) { format!("The loan matures {}. Lease up and refinance before then.", super::econ::month_label(month + MINI_PERM_TERM_M)) }
        else { "No loan on the building.".to_string() };
    let body = format!("{} gross sf of {}, {}, ${}M in total{}. {due}", crate::fmt::to_locale_string(round(d.sf.0)), match super::lots::named_use(d.r#use.as_str(), &d.mix, d.floors.0) { "mixed" => "mixed use", "industrial" => "industrial space", k => super::playerquote::kind_word(k) },
        if d.events.0 == 0.0 { "on time".to_string() } else { format!("after {} setback{}", crate::fmt::number_to_string(d.events.0), if d.events.0 > 1.0 { "s" } else { "" }) },
        fx(d.costTotal.0 / 1e6, 1), if saved > 0.0 { format!(", with {} of contingency returned", money(saved)) } else { String::new() });
    let title = format!("{address} is complete");
    let id = o(s.nextAlertId, 1.0);
    s.nextAlertId = Some(JsNum(id + 1.0));
    let text = format!("{title}. {body}");
    let q = s.month;
    s.alerts.get_or_insert_with(Vec::new).push(Alert { id: JsNum(id), q, kind: AlertKind::from_js("delivered").unwrap(), tone: AlertTone::from_js("good").unwrap(), title, body, detail: None, bbl: Some(bbl.clone()), why: None, stops: None });
    s.news.insert(0, NewsItem { q, kind: NewsItemKind::from_js("event").unwrap(), text, bbl: None, why: None, lease: None });
    let alerts = s.alerts.as_mut().unwrap();
    if alerts.len() > 8 { let k = alerts.len() - 8; alerts.drain(..k); }
}

// ---------------------------------------------------------------- capital programmes

/// dev.ts PROGRAMS (id, label, the part it replaces: 0 roof, 1 facade, 2 mech, 3 lobby).
const PROGRAMS: [(&str, &str, usize); 4] = [("roof", "Roof", 0), ("facade", "Facade", 1), ("systems", "Systems", 2), ("lobby", "Lobby", 3)];
/// value.ts condGrade.
fn cond_grade(idx: f64) -> &'static str {
    for (g, lo) in T::COND_BANDS { if idx >= *lo { return g; } }
    "obsolete"
}
/// dev.ts tickPrograms: a finished job makes its part new (BUILDING_QUALITY_PLAN.md PR 8), at
/// the grade it was done to when that differs (PR 14: the grade is the building's from then on).
pub fn tick_programs(s: &mut GameState) {
    let month = s.month.0;
    let keys: Vec<String> = s.holdings.0.iter().map(|(k, _)| k.clone()).collect();
    for key in keys {
        for prog in super::parts::take_done(s.holdings.get_mut(&key).unwrap(), month) {
        let bbl = s.holdings.get(&key).unwrap().bbl.clone();
        s.holdings.get_mut(&key).unwrap().programsDone.get_or_insert_with(JsMap::new).set(&prog.id, JsNum(month));
        let p = PROGRAMS.iter().find(|x| x.0 == prog.id);
        let g = prog.grade.map(|v| v.0);
        if let (Some(g), Some(p)) = (g, p) {
            if let Some(r0) = resolve(s, &bbl) {
                let one = r0.buildSpec.map_or(0.5, |v| v.0);
                let mut gs = r0.grades.clone().unwrap_or(BuildGrades { bones: JsNum(one), roof: JsNum(one), facade: JsNum(one), mech: JsNum(one), lobby: JsNum(one) });
                match p.2 { 0 => gs.roof = JsNum(g), 1 => gs.facade = JsNum(g), 2 => gs.mech = JsNum(g), _ => gs.lobby = JsNum(g) }
                s.gradesOf.get_or_insert_with(JsMap::new).set(&bbl, gs);
            }
        }
        let rec = resolve(s, &bbl);
        let h = s.holdings.get_mut(&key).unwrap();
        if let (Some(rec), Some(p)) = (&rec, p) {
            let mut pts = super::parts::parts_now(rec, h, month);
            let new = super::parts::part_new(rec, month, p.2);
            pts[p.2] = if g.is_some() { new } else { max(pts[p.2], new) };
            h.parts = Some(super::parts::to(pts));
            let idx = super::parts::parts_mean(&pts);
            h.condIdx = Some(JsNum(idx));
            h.condition = Condition::from_js(cond_grade(idx)).unwrap();
            h.lastCapM = Some(JsNum(month));
        }
        let grade = h.condition.as_str();
        if let (Some(rec), Some(p)) = (&rec, p) { news(s, "info", format!("{} complete · {} · condition now {grade}.", p.1, rec.address)); }
        }
    }
}

/// What replacing a part like for like costs today.
fn part_cost(rec: &ParcelRecord, id: &str, cost_psf: f64, part: usize, cost_idx: f64) -> f64 {
    round(super::dealview::program_area(rec, id) * cost_psf * super::dealview::spec_cost_mult(super::parts::part_spec(rec, part)) * cost_idx)
}
/// The parts of a building of yours that are past due with nobody replacing them, their price like for like and their place: none
/// where a standing order replaces them, or the building is being rebuilt or is on ground you let.
pub fn parts_past_due(s: &GameState, rec: &ParcelRecord, h: &Holding) -> Vec<(&'static str, f64, usize)> {
    let month = s.month.0;
    let ordered = |cost: f64| (h.autoReplace == Some(true) || super::standingorders::replaces(s, cost)) && order_covers(s, h, cost);
    let under_way = super::parts::job_bits(h);
    if h.groundLeased == Some(true) || h.renovatingUntilM.is_some_and(|m| month < m.0) || s.developments.get(&h.bbl).is_some() { return Vec::new(); }
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return Vec::new(); }
    let parts = super::parts::parts_now(rec, h, month);
    PROGRAMS.iter().filter(|(_, _, part)| {
        let q = parts[*part];
        under_way >> *part & 1 == 0 && super::parts::part_due_m(rec, *part, q, month) <= month && q < super::parts::part_new(rec, month, *part) - 0.005
    }).map(|&(id, _, part)| (id, part_cost(rec, id, T::PROGRAMS.iter().find(|x| x.0 == id).unwrap().1, part, s.econ.costIdx.0), part)).filter(|x| !ordered(x.1)).collect()
}
/// Whether a standing order may put this much into a deed: yours, or your fund's where the fund's cash and uncalled capital pay
/// for all of it (an order never spends your money on the fund's building). One shared with the fund or with partners, or on
/// ground you let, is replaced by hand.
fn order_covers(s: &GameState, h: &Holding, cost: f64) -> bool {
    if h.groundLeased == Some(true) || h.fundShare.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { return false; }
    if h.fundOwned == Some(true) { return super::credit::fund_side(s, &h.bbl).is_some_and(|(share, purse)| share >= 1.0 && purse >= cost); }
    !matches!(super::sale::vehicle_of(s, h), Some(super::sale::Vehicle::Jv(_)) | Some(super::sale::Vehicle::Syn(_)))
}

/// A part paid for. A new roof, facade, plant or lobby is an improvement: its price goes on the deed's cost, to be
/// depreciated and taken off the gain at a sale, and is no expense of the year (26 USC 263(a), 26 CFR 1.263(a)-3(k)), as a
/// full renovation's bill is. The job goes in the building's history.
pub fn capitalize_part(s: &mut GameState, bbl: &str, label: &str, cost: f64) {
    let Some(h) = s.holdings.get_mut(bbl) else { return };
    // (the roll of a deed bought this year is its price: work on it is not assessed before January's roll)
    if h.assessed.is_none() { h.assessed = Some(h.costBasis); }
    h.costBasis = JsNum(h.costBasis.0 + cost);
    let h = h.clone();
    if !super::credit::fund_purse(s, Some(&h)) { super::fund::pnl_add(s, "capex", -cost); }
    let ev = PropertyEvent { m: s.month, kind: PropertyEventKind::Replaced, r#use: None, sf: None, floors: None, party: None, otherParty: None, amount: Some(JsNum(cost)), outcome: Some(label.into()) };
    super::firmops::record_property_event(s, bbl, ev);
}

/// dev.ts tickAutoReplace: on a deed with a standing order to replace (Holding.autoReplace, or the firm's), every part past
/// due is replaced like for like, the longest past due first, through the same refusals a click meets (programRefusal)
/// and paid as a click pays (beginProgram): a fund's from the fund (`order_covers`).
pub fn tick_auto_replace(s: &mut GameState) {
    super::lots::with_parcels(|p| {
        let mut dv = super::streetmonth::DeskViews::new(p);
        let keys: Vec<String> = s.holdings.0.iter().map(|(k, _)| k.clone()).collect();
        for bbl in keys {
            let Some(h) = s.holdings.get(&bbl) else { continue };
            let own = h.autoReplace == Some(true);
            if !(own || super::standingorders::replaces(s, 0.0)) || h.renovatingUntilM.is_some() || !order_covers(s, h, 0.0) { continue; }
            let mut snap = super::lots::TownSnap::new(s, p);
            let Some(rec) = super::lots::resolve_rec(p, s, &mut snap, &bbl) else { continue };
            if rec.class == AssetClass::Land || rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { continue; }
            let month = s.month.0;
            let parts = super::parts::parts_now(&rec, h, month);
            // programEffect's state and due month, for each job in PROGRAMS' order
            // the parts past due that the order may buy: one over its limit waits for the player, not the rest behind it
            let under_way = super::parts::job_bits(h);
            let mut jobs: Vec<(f64, usize, f64)> = Vec::new();
            for (pi, (id, _, part)) in PROGRAMS.iter().enumerate() {
                let due = super::parts::part_due_m(&rec, *part, parts[*part], month);
                if under_way >> *part & 1 == 1 || !(due <= month) || parts[*part] >= super::parts::part_new(&rec, month, *part) - 0.005 { continue; }
                let cost = part_cost(&rec, id, T::PROGRAMS.iter().find(|x| x.0 == *id).unwrap().1, *part, s.econ.costIdx.0);
                if own || super::standingorders::replaces(s, cost) { jobs.push((due, pi, cost)); }
            }
            // programRefusal (like for like)
            if s.groundLeases.as_ref().is_some_and(|g| g.get(&bbl).is_some()) { continue; }
            jobs.sort_by(|a, b| a.0.total_cmp(&b.0));
            for (_, pi, cost) in jobs {
            let (id, label, _) = PROGRAMS[pi];
            if !order_covers(s, s.holdings.get(&bbl).unwrap(), cost) { continue; }
            let months = T::PROGRAMS.iter().find(|x| x.0 == id).map(|x| x.2).unwrap();
            if super::credit::fundable_on(s, &mut dv, p, &mut snap, true, &bbl) < cost { continue; }
            // beginProgram
            super::credit::fund_and_book(s, &mut dv, p, &mut snap, cost, "capex", true, Some(&bbl));
            capitalize_part(s, &bbl, label, cost);
            super::parts::start_job(s.holdings.get_mut(&bbl).unwrap(), HoldingProgram { id: id.into(), untilM: JsNum(month + months), grade: None });
            super::standingorders::did(s, "parts", Some(&bbl), Some(label), cost);
            news(s, "info", format!("{label} started (due, replaced on your standing order) · {} · {}.", rec.address, money(cost)));
            }
        }
    });
}

/// A full renovation finishes (each deed whose `renovatingUntilM` has come, before the month's income): the building is what
/// renovation.rs leaves it.
pub fn finish_renovation(s: &mut GameState, key: &str, bbl: &str, rec: &ParcelRecord) {
    let month = s.month.0;
    let (done, idx) = super::renovation::after(rec, month);
    super::renovation::write(s, bbl, &done);
    let p = |i| JsNum(super::parts::part_new(&done, month, i));
    let h = s.holdings.get_mut(key).unwrap();
    h.condIdx = Some(JsNum(idx));
    h.parts = Some(BuildingParts { roof: p(0), facade: p(1), mech: p(2), lobby: p(3) });
    h.condition = Condition::from_js(cond_grade(idx)).unwrap();
    h.lastCapM = Some(JsNum(month));
    h.renovatingUntilM = None;
    h.leasingHold = None;
    // A save made before this field existed has no verifiable historical bill.
    // Never substitute today's replacement cost for a missing original invoice.
    if let Some(paid) = h.renovationInProgress.take() {
        h.costBasis.0 += paid.0;
        h.deprYr = None;
    }
    news(s, "deal", format!("Renovation complete · {}. Space back on the market at the new rent.", rec.address));
}
/// The renovations due this month, as tickMonth's holdings loop finishes them (the replay's step; the loop's
/// income for each deed comes after, in the month).
pub fn finish_renovations(s: &mut GameState) {
    let keys: Vec<String> = s.holdings.0.iter().map(|(k, _)| k.clone()).collect();
    for key in keys {
        let h = s.holdings.get(&key).unwrap();
        let bbl = h.bbl.clone();
        let Some(rec) = resolve(s, &bbl) else { continue };
        let h = s.holdings.get(&key).unwrap();
        if h.renovatingUntilM.is_some_and(|m| s.month.0 >= m.0) { finish_renovation(s, &key, &bbl, &rec); }
    }
}

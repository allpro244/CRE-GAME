//! THE PLAYER'S SYNDICATES at the month's close: waterfall.ts (the deal's hurdles and promote) and
//! syndicate.ts `settleSyndications`, `reviewSyndications`, `closeSyndication`, `chargeDealFee`.

use crate::fmath::pow;
use crate::fmt::{to_fixed, to_locale_string};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum, Nullable};
use super::fund::{log_books, log_books_deed, pnl_add};
use super::lots;

fn or0(x: Option<JsNum>) -> f64 { x.map_or(0.0, |v| v.0) }
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }

// ── waterfall.ts ────────────────────────────────────────────────────────

/// accrueMonth: each hurdle balance grows a month at its own rate; the sponsor's at the first.
pub fn accrue_month(w: &mut Syndication) {
    for k in 0..w.hurdles.len() {
        if w.lpBal[k].0 > 0.0 { w.lpBal[k] = JsNum(w.lpBal[k].0 * pow(1.0 + w.hurdles[k].0, 1.0 / 12.0)); }
    }
    if w.gpBal.0 > 0.0 { w.gpBal = JsNum(w.gpBal.0 * pow(1.0 + w.hurdles[0].0, 1.0 / 12.0)); }
}
fn contribute(w: &mut Syndication, lp: f64, gp: f64) {
    for k in 0..w.hurdles.len() { w.lpBal[k] = JsNum(w.lpBal[k].0 + lp); }
    w.gpBal = JsNum(w.gpBal.0 + gp);
    w.lpCap = JsNum(w.lpCap.0 + lp);
    w.gpCap = JsNum(w.gpCap.0 + gp);
}
/// lpCapShare: the investors' share of the capital in.
pub fn lp_cap_share(w: &Syndication) -> f64 {
    let t = w.lpCap.0 + w.gpCap.0;
    if t > 0.0 { w.lpCap.0 / t } else { 0.0 }
}
fn pay_lp(w: &mut Syndication, a: f64) { for b in w.lpBal.iter_mut() { *b = JsNum(max(0.0, b.0 - a)); } }
/// distribute: `amount` through the tiers; (lp, gp).
fn distribute(w: &mut Syndication, amount: f64) -> (f64, f64) {
    if !(amount > 0.0) { return (0.0, 0.0); }
    let (mut rest, mut lp) = (amount, 0.0);
    let due0 = w.lpBal[0].0 + w.gpBal.0;
    if due0 > 0.0 {
        let x = min(rest, due0);
        let a = x * (w.lpBal[0].0 / due0);
        lp += a;
        pay_lp(w, a);
        w.gpBal = JsNum(max(0.0, w.gpBal.0 - (x - a)));
        rest -= x;
    }
    let cap = lp_cap_share(w);
    let mut k = 1;
    while k < w.hurdles.len() && rest > 0.0 {
        let f = (1.0 - w.promotes[k - 1].0) * cap;
        if f > 0.0 && w.lpBal[k].0 > 0.0 {
            let z = min(rest, w.lpBal[k].0 / f);
            lp += z * f;
            pay_lp(w, z * f);
            rest -= z;
        }
        k += 1;
    }
    if rest > 0.0 {
        let f = (1.0 - w.promotes[w.promotes.len() - 1].0) * cap;
        lp += rest * f;
        pay_lp(w, rest * f);
    }
    let lp_r = round(lp);
    (lp_r, amount - lp_r)
}
/// distribute(w, amount).gp
pub fn distribute_gp(w: &mut Syndication, amount: f64) -> f64 { distribute(w, amount).1 }
/// settlePeriod: the month's pending cash through the waterfall (a call when negative). Returns the sponsor's cash.
pub fn settle_period(w: &mut Syndication, month: f64, held: bool) -> f64 {
    let p = w.pending.0;
    w.pending = JsNum(0.0);
    w.settled = JsNum(w.settled.0 + p);
    if p > 0.0 {
        let (lp, gp) = distribute(w, p);
        w.lpDist = JsNum(w.lpDist.0 + lp);
        w.gpDist = JsNum(w.gpDist.0 + gp);
        if truthy(lp) { w.lpFlows.push(JsNum(month)); w.lpFlows.push(JsNum(lp)); }
        return -lp;
    }
    if p < 0.0 {
        let need = -p;
        let room = if held { max(0.0, w.lpCommit.0 - w.lpCalled.0) } else { 0.0 };
        let lp = min(room, round(need * w.lpShare.0));
        contribute(w, lp, need - lp);
        w.lpCalled = JsNum(w.lpCalled.0 + lp);
        w.gpIn = JsNum(w.gpIn.0 + (need - lp));
        if truthy(lp) { w.lpFlows.push(JsNum(month)); w.lpFlows.push(JsNum(-lp)); }
        return lp;
    }
    0.0
}
/// seriesIrr: the annualised IRR of (month, amount) pairs, by bisection; None when it has no sign change.
pub fn series_irr(cf: &[JsNum]) -> Option<f64> {
    if cf.len() < 4 { return None; }
    let m0 = cf[0].0;
    let (mut pos, mut neg) = (false, false);
    let mut i = 1;
    while i < cf.len() { if cf[i].0 > 0.0 { pos = true; } if cf[i].0 < 0.0 { neg = true; } i += 2; }
    if !pos || !neg { return None; }
    let npv = |r: f64| { let mut v = 0.0; let mut i = 0; while i < cf.len() { v += cf[i + 1].0 / pow(1.0 + r, cf[i].0 - m0); i += 2; } v };
    let (mut lo, mut hi) = (-0.99, 1.0);
    let mut flo = npv(lo);
    let fhi = npv(hi);
    if flo * fhi > 0.0 { return None; }
    for _ in 0..200 {
        let mid = (lo + hi) / 2.0;
        let fm = npv(mid);
        if fm.abs() < 1e-6 { lo = mid; hi = mid; break; }
        if flo * fm <= 0.0 { hi = mid; } else { lo = mid; flo = fm; }
    }
    Some(pow(1.0 + (lo + hi) / 2.0, 12.0) - 1.0)
}

// ── syndicate.ts ────────────────────────────────────────────────────────

/// chargeDealFee: the whole fee in cash; the sponsor's income is the investors' share of it.
fn charge_deal_fee(s: &mut GameState, bbl: &str, fee: f64) {
    let f = round(fee);
    if !(f > 0.0) { return; }
    log_books_deed(s, "dev", f, bbl, false);
    log_books(s, "fees", f);
    let w = s.syndications.as_mut().unwrap().get_mut(bbl).unwrap();
    w.feesPaid = Some(JsNum(or0(w.feesPaid) + f));
    let lp_part = round(f * lp_cap_share(w));
    pnl_add(s, "fees", lp_part - f);
    s.feeIncomeYr = Some(JsNum(or0(s.feeIncomeYr) + lp_part));
}

fn address_of(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> String {
    let mut snap = lots::TownSnap::new(s, p);
    lots::resolve_rec(p, s, &mut snap, bbl).map_or_else(|| bbl.to_string(), |r| r.address)
}
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}

/// settleSyndications(s, parcels) as the month runs it (accruing, every deal).
pub fn settle_syndications(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let Some(all) = s.syndications.as_ref() else { return };
    let keys: Vec<String> = all.keys().map(|k| k.to_string()).collect();
    for bbl in keys {
        accrue_month(s.syndications.as_mut().unwrap().get_mut(&bbl).unwrap());
        let held = s.holdings.get(&bbl).is_some();
        if held { let b = s.developments.get(&bbl).is_some(); s.syndications.as_mut().unwrap().get_mut(&bbl).unwrap().building = Some(b); }
        let (am, out) = { let w = s.syndications.as_ref().unwrap().get(&bbl).unwrap(); (w.amFee.map(|v| v.0), max(0.0, w.lpCalled.0 - w.lpDist.0)) };
        if held { if let Some(am) = am { if truthy(am) && am > 0.0 { charge_deal_fee(s, &bbl, (am / 12.0) * out); } } }
        let m = s.month;
        let cash = {
            let w = s.syndications.as_mut().unwrap().get_mut(&bbl).unwrap();
            if !held && w.goneM.is_none() { w.goneM = Some(m); }
            settle_period(w, m.0, held)
        };
        if cash > 0.0 { s.cash = JsNum(s.cash.0 + cash); log_books(s, "lpCalled", cash); }
        else if cash < 0.0 { s.cash = JsNum(s.cash.0 + cash); log_books(s, "lpDistributed", -cash); }
        if !held { close_syndication(s, p, &bbl); }
    }
}

/// closeSyndication (not a recap): the record, the network's lesson, the news, the deal dropped.
fn close_syndication(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str) {
    let w = s.syndications.as_ref().unwrap().get(bbl).unwrap().clone();
    let (lp_in, lp_out) = (w.lpCalled.0, w.lpDist.0);
    let address = address_of(s, p, bbl);
    let rec = SynRecord {
        bbl: w.bbl.clone(), address: address.clone(), investor: w.investor.clone(), formedM: w.formedM, closedM: s.month,
        lpIn: JsNum(lp_in), lpOut: JsNum(lp_out), lpIrr: series_irr(&w.lpFlows).map_or(Nullable::Null, |v| Nullable::Val(JsNum(v))),
        gpIn: w.gpIn, gpOut: w.gpDist, pitchIrr: w.pitchIrr, recap: None,
        misconduct: if w.building == Some(true) { Some(true) } else { None }, sources: w.sources.clone(),
    };
    let closed = s.synClosed.get_or_insert_with(Vec::new);
    closed.push(rec);
    if closed.len() > 200 { closed.remove(0); }
    let nw0 = s.nwHistory.first().map_or(0.0, |v| v.0);
    let net = s.ffNetwork.get_or_insert_with(|| GameStateFfNetwork { cap: JsNum(max(0.0, round(nw0))) });
    let ff_share = match &w.sources { Some(src) => src.get("ff").map_or(0.0, |v| v.0) / max(1.0, w.lpCommit.0), None => 1.0 };
    net.cap = JsNum(if lp_out >= lp_in { net.cap.0 + round(ff_share * (lp_out - lp_in)) } else { max(0.0, net.cap.0 - round(0.7 * ff_share * lp_in)) });
    let multiple = if lp_in > 0.0 { lp_out / lp_in } else { 1.0 };
    let text = format!("The syndicate on {address} is wound up. Your {} put in ${} and took back ${} ({}x){}",
        w.investor.to_lowercase(), to_locale_string(round(lp_in)), to_locale_string(round(lp_out)), to_fixed(multiple, 2),
        if lp_out >= lp_in { "." } else { ". Loss recorded on your track record." });
    news(s, if lp_out >= lp_in { NewsItemKind::Deal } else { NewsItemKind::Warn }, text);
    s.syndications.as_mut().unwrap().remove(bbl);
}

/// reviewSyndications: the quarterly investor report's flags on each live deal.
pub fn review_syndications(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let keys: Vec<String> = s.syndications.as_ref().map_or(Vec::new(), |m| m.keys().map(|k| k.to_string()).collect());
    for key in keys {
        let w = s.syndications.as_ref().unwrap().get(&key).unwrap().clone();
        let Some(h) = s.holdings.get(&w.bbl).cloned() else { continue };
        let mut adds: Vec<(&str, &str)> = Vec::new();
        let building = s.developments.get(&w.bbl).is_some();
        let m = s.month.0;
        if let Some(pd) = w.pitchDeliverM {
            if (building && m > pd.0 + 6.0) || h.deliveredM.is_some_and(|d| d.0 > pd.0 + 6.0) { adds.push(("late", "delivery is more than six months behind what you pitched")); }
        }
        if let Some(cn) = w.cashNeed { if truthy(cn.0) && w.lpCalled.0 + (w.gpIn.0 - or0(w.landIn)) > 1.10 * cn.0 { adds.push(("over", "costs are more than 10% over budget")); } }
        let since = h.deliveredM.map_or(-1.0, |d| m - d.0);
        if since >= 24.0 {
            if let Some(pn) = w.pitchNoi {
                if truthy(pn.0) {
                    let mut snap = lots::TownSnap::new(s, p);
                    let noi = lots::resolve_rec(p, s, &mut snap, &h.bbl).map_or(0.0, |rec| super::credit::owned_holding_noi_yr_from_rec(s, &rec, &h));
                    if noi < 0.85 * pn.0 { adds.push(("leaseup", "the building is still well short of the income you pitched")); }
                }
            }
            let mut paid = 0.0;
            let mut i = 0;
            while i < w.lpFlows.len() { if w.lpFlows[i].0 > m - 12.0 && w.lpFlows[i + 1].0 > 0.0 { paid += w.lpFlows[i + 1].0; } i += 2; }
            if !(paid > 0.0) { adds.push(("dist", "nothing has been distributed in a year")); }
        }
        for (k, why) in adds {
            let ws = s.syndications.as_mut().unwrap().get_mut(&key).unwrap();
            let f = ws.flags.get_or_insert_with(Vec::new);
            if f.iter().any(|x| x == k) { continue; }
            f.push(k.to_string());
            let address = address_of(s, p, &w.bbl);
            news(s, NewsItemKind::Warn, format!("Investor flag · {address} quarterly report: {why}. Recorded on your track record."));
        }
    }
}

//! THE PLAYER'S SYNDICATES at the month's close: waterfall.ts `accrueMonth` and `seriesIrr` (the rest of the
//! waterfall is sale.rs's) and
//! syndicate.ts `settleSyndications`, `reviewSyndications`, `closeSyndication`, `chargeDealFee`.

use crate::fmath::pow;
use crate::fmt::{to_fixed, to_locale_string};
use crate::jsnum::{max, round};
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
pub use super::sale::{lp_cap_share, settle_period};
/// distribute(w, amount).gp
pub fn distribute_gp(w: &mut Syndication, amount: f64) -> f64 { super::sale::distribute(w, amount).1 }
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
pub fn settle_syndications(s: &mut GameState, p: &JsMap<ParcelRecord>) { settle_syndications_with(s, p, true, None) }
/// settleSyndications(s, parcels, accrue, only): without the month's accrual (a buyout's settlement), or one deal.
pub fn settle_syndications_with(s: &mut GameState, p: &JsMap<ParcelRecord>, accrue: bool, only: Option<&str>) {
    let Some(all) = s.syndications.as_ref() else { return };
    let keys: Vec<String> = all.keys().map(|k| k.to_string()).collect();
    for bbl in keys {
        if only.is_some_and(|o| !o.is_empty() && o != bbl) { continue; }
        if accrue { accrue_month(s.syndications.as_mut().unwrap().get_mut(&bbl).unwrap()); }
        let held = s.holdings.get(&bbl).is_some();
        if held { let b = s.developments.get(&bbl).is_some(); s.syndications.as_mut().unwrap().get_mut(&bbl).unwrap().building = Some(b); }
        let (am, out) = { let w = s.syndications.as_ref().unwrap().get(&bbl).unwrap(); (w.amFee.map(|v| v.0), max(0.0, w.lpCalled.0 - w.lpDist.0)) };
        if accrue && held { if let Some(am) = am { if truthy(am) && am > 0.0 { charge_deal_fee(s, &bbl, (am / 12.0) * out); } } }
        let m = s.month;
        let cash = {
            let w = s.syndications.as_mut().unwrap().get_mut(&bbl).unwrap();
            if !held && w.goneM.is_none() { w.goneM = Some(m); }
            settle_period(w, m.0, held)
        };
        if cash > 0.0 { s.cash = JsNum(s.cash.0 + cash); super::fund::log_books_settled(s, "lpCalled", cash, &bbl); }
        else if cash < 0.0 { s.cash = JsNum(s.cash.0 + cash); super::fund::log_books_settled(s, "lpDistributed", -cash, &bbl); }
        if !held { close_syndication(s, p, &bbl, false); }
    }
}

/// closeSyndication: the record, the network's lesson, the news, the deal dropped; a recap (the sponsor bought
/// its investors out) is marked so, and never misconduct.
pub(crate) fn close_syndication(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, recap: bool) {
    let w = s.syndications.as_ref().unwrap().get(bbl).unwrap().clone();
    let (lp_in, lp_out) = (w.lpCalled.0, w.lpDist.0);
    let address = address_of(s, p, bbl);
    let rec = SynRecord {
        bbl: w.bbl.clone(), address: address.clone(), investor: w.investor.clone(), formedM: w.formedM, closedM: s.month,
        lpIn: JsNum(lp_in), lpOut: JsNum(lp_out), lpIrr: series_irr(&w.lpFlows).map_or(Nullable::Null, |v| Nullable::Val(JsNum(v))),
        gpIn: w.gpIn, gpOut: w.gpDist, pitchIrr: w.pitchIrr, recap: if recap { Some(true) } else { None },
        misconduct: if !recap && w.building == Some(true) { Some(true) } else { None }, sources: w.sources.clone(),
    };
    let closed = s.synClosed.get_or_insert_with(Vec::new);
    closed.push(rec);
    if closed.len() > 200 { closed.remove(0); }
    let nw0 = s.nwHistory.first().map_or(0.0, |v| v.0);
    let net = s.ffNetwork.get_or_insert_with(|| GameStateFfNetwork { cap: JsNum(max(0.0, round(nw0))) });
    let ff_share = match &w.sources { Some(src) => src.get("ff").map_or(0.0, |v| v.0) / max(1.0, w.lpCommit.0), None => 1.0 };
    net.cap = JsNum(if lp_out >= lp_in { net.cap.0 + round(ff_share * (lp_out - lp_in)) } else { max(0.0, net.cap.0 - round(0.7 * ff_share * lp_in)) });
    let multiple = if lp_in > 0.0 { lp_out / lp_in } else { 1.0 };
    let text = format!("The investor deal on {address} is {}. Your {} put in ${} and took back ${} ({}x){}",
        if recap { "bought out: the building is yours alone" } else { "wound up" }, w.investor.to_lowercase(), to_locale_string(round(lp_in)), to_locale_string(round(lp_out)), to_fixed(multiple, 2),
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

// ── syndicate.ts: a deal formed at the groundbreaking (an older save's open raise closing) ─────────────

/// investors.ts SOURCE_LABEL
pub fn source_label(id: &str) -> &'static str {
    match id {
        "ff" => "Friends and family", "local" => "Local private investors", "family" => "Family offices and platforms",
        "endowment" => "Endowments and smaller pensions", _ => "Large pensions, insurers and sovereign funds",
    }
}
/// reputation.ts scaleMult
fn scale_mult(s: &GameState) -> f64 {
    let rep = s.reputation.as_ref();
    super::investors::scale_at(rep.and_then(|r| r.sizeRank).map(|v| v.0), rep.map_or(0.0, |r| r.of.0))
}
/// reputation.ts playerTerms: (band, perOwn) — perOwn scaled by the sponsor's reach, to the cent.
pub fn player_per_own(s: &GameState) -> (&'static str, f64) {
    use super::tables as T;
    let band = super::fundraise::player_band(s);
    let per = T::get(T::BAND_PER_OWN, band).unwrap();
    (band, if per > 0.0 { crate::jsnum::fixed(per * scale_mult(s), 2) } else { 0.0 })
}
/// syndicate.ts ffNetwork: the network struck at the founder's opening bankroll the first time it is read.
fn ff_network(s: &mut GameState) {
    if s.ffNetwork.is_none() { s.ffNetwork = Some(GameStateFfNetwork { cap: JsNum(max(0.0, round(s.nwHistory.first().map_or(0.0, |v| v.0)))) }); }
}
/// syndicate.ts outsideCapacity
pub fn outside_capacity(s: &mut GameState) -> f64 {
    let (band, _) = player_per_own(s);
    let ff = super::fundraise::ff_available(s);
    let reach = scale_mult(s);
    super::investors::open_sources(s, band, ff, reach).iter().fold(0.0, |t, x| t + x.1)
}
/// syndicate.ts allocateSources: the network first, then each open pool in the band's order.
fn allocate_sources(s: &mut GameState, amount: f64) -> JsMap<JsNum> {
    let (band, _) = player_per_own(s);
    let ff = super::fundraise::ff_available(s);
    let reach = scale_mult(s);
    let mut out = JsMap::new();
    let mut rest = max(0.0, round(amount));
    for (id, left) in super::investors::open_sources(s, band, ff, reach) {
        let take = crate::jsnum::min(rest, left.floor());
        if take > 0.0 { out.set(id, JsNum(take)); rest -= take; }
        if rest <= 0.0 { break; }
    }
    out
}
/// syndicate.ts maxOutside: the network, the band's dollars per dollar of the sponsor's own, and the cash need.
pub fn max_outside(s: &mut GameState, cash_need: f64, land_equity: f64) -> f64 {
    let (_, per_own) = player_per_own(s);
    if !(per_own > 0.0) { return 0.0; }
    let by_rule = (per_own * (max(0.0, land_equity) + cash_need)) / (1.0 + per_own);
    let cap = outside_capacity(s);
    max(0.0, crate::jsnum::min(crate::jsnum::min(cap, by_rule), cash_need).floor())
}
/// syndicate.ts syndicateBar: why this deed cannot be syndicated, or None.
pub fn syndicate_bar(s: &GameState, bbl: &str) -> Option<&'static str> {
    let Some(h) = s.holdings.get(bbl) else { return Some("You don't own that.") };
    if h.fundOwned == Some(true) { return Some("Your fund owns this building, so the fund's investors are its investors."); }
    if h.fundShare.is_some_and(|v| truthy(v.0)) { return Some("Your fund owns part of it, so the fund's investors are in it already."); }
    if h.jv.is_some() { return Some("There is a partner in it already."); }
    if s.syndications.as_ref().is_some_and(|x| x.get(bbl).is_some()) { return Some("It already has outside investors."); }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) { return Some("This building is pledged to your portfolio facility. Release it there first."); }
    if !(player_per_own(s).1 > 0.0) { return Some("Nobody will put money in a deal with you: your record with investors is toxic."); }
    None
}
/// syndicate.ts formSyndication: the deal formed on the deed, the sponsor's site its first capital, the investors'
/// commitment called pro rata (`lpShare`). Its record is written to `s.syndications`.
pub fn form_syndication(s: &mut GameState, bbl: &str, lp_commit: f64, cash_need: f64, land_equity: f64, sources: Option<JsMap<JsNum>>) {
    use super::tables as T;
    ff_network(s);
    let src = match sources { Some(x) => x, None => allocate_sources(s, lp_commit) };
    let ids: Vec<(String, f64)> = src.0.iter().map(|(k, v)| (k.clone(), v.0)).collect();
    {
        let pool = super::investors::investor_pool(s);
        for (id, v) in &ids { if id != "ff" && truthy(*v) { let u = pool.used.get(id).map_or(0.0, |x| x.0); pool.used.set(id, JsNum(u + v)); } }
    }
    super::investors::commit_local(s, src.get("local").map_or(0.0, |v| v.0));
    // the lead: the largest cheque (a stable sort, descending)
    let mut by = ids.clone();
    by.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let lead = by.first().map_or("ff".to_string(), |x| x.0.clone());
    let (band, _) = player_per_own(s);
    let hurdles: Vec<JsNum> = T::get(T::BAND_HURDLES, band).unwrap().iter().map(|x| JsNum(*x)).collect();
    let promotes: Vec<JsNum> = T::get(T::BAND_PROMOTES, band).unwrap().iter().map(|x| JsNum(*x)).collect();
    let n = hurdles.len();
    let mut w = Syndication {
        bbl: bbl.to_string(), investor: source_label(&lead).to_string(), formedM: s.month,
        lpShare: JsNum(if cash_need > 0.0 { crate::jsnum::min(1.0, lp_commit / cash_need) } else { 0.0 }),
        lpCommit: JsNum(round(lp_commit)), lpCalled: JsNum(0.0), lpDist: JsNum(0.0), gpIn: JsNum(0.0), gpDist: JsNum(0.0),
        hurdles, promotes, lpBal: vec![JsNum(0.0); n], gpBal: JsNum(0.0), lpCap: JsNum(0.0), gpCap: JsNum(0.0),
        pending: JsNum(0.0), tagged: JsNum(0.0), settled: JsNum(0.0), lpFlows: Vec::new(),
        goneM: None, pitchIrr: None, devFee: Some(JsNum(T::get(T::BAND_DEV_FEE, band).unwrap())), amFee: Some(JsNum(T::get(T::BAND_AM_FEE, band).unwrap())),
        feesPaid: Some(JsNum(0.0)), pitchDeliverM: None, pitchNoi: None, cashNeed: None, landIn: None, flags: None, building: None, sources: Some(src),
    };
    let land = max(0.0, round(land_equity));
    if land > 0.0 { w.gpBal.0 += land; w.gpCap.0 += land; w.gpIn.0 += land; }
    w.cashNeed = Some(JsNum(round(cash_need)));
    w.landIn = Some(JsNum(land));
    w.building = Some(true);
    s.syndications.get_or_insert_with(JsMap::new).set(bbl, w);
}

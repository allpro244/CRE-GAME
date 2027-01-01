//! A FIRM IN ARREARS (RUST_PORT_PLAN.md phase 3, item 6): rivals.ts
//! `rivalStressMonth` (pulled out of tickRivals as it was) — the line drawn on
//! an overdrawn account, the month's payments marked, the arrears clock, a
//! capital call, a sale to raise cash (`marketAssetToRaise`) or a short sale,
//! the keys handed back, the failure (`chargeSponsorFailure`), and an empty
//! book's clock and wind-up (`vehicleOver`).

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::demand::money;
use super::firmend::{self, Month, StreetMemo};
use super::maturities::{self, Town};
use super::seller::{self, DuressOffer};
use super::tables as T;
use super::{econ, mind, rivaldebt, workout};

const SITE_REVIEW_M: f64 = 12.0;

fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn building(s: &GameState, id: &str) -> bool {
    s.cityJobs.as_deref().unwrap_or(&[]).iter().any(|j| j.firmId.as_deref() == Some(id) && j.orphaned != Some(true))
}
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
fn plural(n: usize) -> &'static str { if n == 1 { "" } else { "s" } }

/// rivals.ts marketAssetToRaise: the building whose sale on its route nets the least that covers `need`
/// (else the most), listed under duress; false when no sale would raise cash.
pub fn market_asset_to_raise(s: &mut GameState, town: &Town, i: usize, need: f64) -> bool {
    let sell = town.read(s, |lp, recs, lot_for| {
        let r = &s.rivals[i];
        let mut cands: Vec<(String, ParcelRecord, f64)> = Vec::new();
        for bbl in &r.bbls {
            if s.holdings.get(bbl).is_some() || s.listings.iter().any(|l| &l.bbl == bbl) { continue; }
            if super::orphans::under_way(s, bbl) { continue; }
            let Some(rec) = recs(bbl) else { continue };
            let o = seller::duress_offer(s, lp, recs, r, bbl, &rec, true, lot_for);
            let est = seller::disposal_net(s, lp, r, bbl, Some(&rec), o.price);
            cands.push((bbl.clone(), rec, est));
        }
        let by_bbl = |a: &String, b: &String| if a < b { std::cmp::Ordering::Less } else { std::cmp::Ordering::Greater };
        let mut covers: Vec<&(String, ParcelRecord, f64)> = cands.iter().filter(|c| c.2 >= need).collect();
        covers.sort_by(|x, y| { let d = x.2 - y.2; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { by_bbl(&x.0, &y.0) } });
        let mut short: Vec<&(String, ParcelRecord, f64)> = cands.iter().filter(|c| c.2 < need).collect();
        short.sort_by(|x, y| { let d = y.2 - x.2; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { by_bbl(&x.0, &y.0) } });
        let mut pick: Option<(String, ParcelRecord, DuressOffer, f64)> = None;
        let mut biggest: Option<(String, ParcelRecord, DuressOffer, f64)> = None;
        let try_one = |c: &(String, ParcelRecord, f64), pick: &mut Option<(String, ParcelRecord, DuressOffer, f64)>, biggest: &mut Option<(String, ParcelRecord, DuressOffer, f64)>| {
            let o = seller::duress_offer(s, lp, recs, r, &c.0, &c.1, false, lot_for);
            let net = seller::disposal_net(s, lp, r, &c.0, Some(&c.1), o.price);
            if biggest.as_ref().is_none_or(|b| net > b.3) { *biggest = Some((c.0.clone(), c.1.clone(), o.clone(), net)); }
            if net >= need && pick.as_ref().is_none_or(|p| net < p.3) { *pick = Some((c.0.clone(), c.1.clone(), o, net)); }
        };
        for c in &covers { try_one(c, &mut pick, &mut biggest); if pick.is_some() { break; } }
        if pick.is_none() { if let Some(c) = short.first() { try_one(c, &mut pick, &mut biggest); } }
        pick.or(biggest)
    });
    let Some((bbl, rec, o, net)) = sell else { return false };
    if !(net > 0.0) { return false; }
    maturities::list_under_duress(s, town, i, &bbl, &rec, &o);
    true
}

/// rivals.ts chargeSponsorFailure: the failed firm's creditors paid from its buildings' forced sales (each up to the
/// firm's own book value of it) and its account, recourse claims pro rata, the shortfalls charged off its record and to the desks.
pub fn charge_sponsor_failure(s: &mut GameState, town: &Town, i: usize) {
    if s.rivals[i].debt.0 <= 0.0 { return; }
    let sale: Vec<(String, f64)> = town.read(s, |lp, recs, lot_for| {
        let r = &s.rivals[i];
        // a room a deed, on one state: each bidder's line and ticket read once
        let _rooms = super::room::room_memo_scope();
        let mut out = Vec::new();
        for bbl in &r.bbls {
            let Some(rec) = recs(bbl) else { continue };
            let mark = super::mark::mark_value(s, lp, r, &rec, false);
            let lot = lot_for(&rec);
            out.push((bbl.clone(), super::bidround::forced_sale_price(s, lp, recs, &rec, bbl, mark, lot.as_ref())));
        }
        out
    });
    #[derive(Clone)]
    enum On { None, Job(usize), Line, Row(String) }
    struct Claim { lender: String, amt: f64, recourse: bool, bbl: Option<String>, share: f64, paid: f64, on: On }
    let r = &s.rivals[i];
    let mut claims: Vec<Claim> = Vec::new();
    for (k, j) in s.cityJobs.as_deref().unwrap_or(&[]).iter().enumerate() {
        if j.firmId.as_deref() != Some(r.id.as_str()) || !(j.debt.map_or(0.0, |v| v.0) > 0.0) { continue; }
        claims.push(Claim { lender: j.lender.clone().unwrap_or_else(|| T::CONSTRUCTION_LENDER.to_string()), amt: j.debt.unwrap().0, recourse: true, bbl: Some(j.bbl.clone()), share: j.share.map_or(1.0, |v| v.0), paid: 0.0, on: On::Job(k) });
    }
    if r.lineBal.map_or(0.0, |v| v.0) > 0.0 {
        if let Some(bank) = r.lineBank.as_ref().filter(|b| !b.is_empty()) {
            claims.push(Claim { lender: bank.clone(), amt: r.lineBal.unwrap().0, recourse: true, bbl: None, share: 1.0, paid: 0.0, on: On::Line });
        }
    }
    for (_, x) in s.cityLoans.as_ref().map_or(&[][..], |l| &l.0[..]).iter() {
        if x.obligorId != r.id || !(x.balance.0 > 0.0) || x.heldBy.as_deref().is_some_and(|h| !h.is_empty()) { continue; }
        claims.push(Claim { lender: x.lender.clone(), amt: x.balance.0, recourse: super::rivaltests::recourse(x), bbl: Some(x.bbl.clone()), share: x.share.map_or(1.0, |v| v.0), paid: 0.0, on: On::Row(x.bbl.clone()) });
    }
    let live: Vec<(String, f64)> = s.lenders.as_deref().unwrap_or(&[]).iter().filter(|l| l.failedM.is_none()).map(|l| (l.name.clone(), l.book.0)).collect();
    // (a loan its lender has sold is its buyer's claim on the building alone: it was shared out over every bank in town)
    let sold: Vec<(String, f64)> = s.cityLoans.iter().flat_map(|l| &l.0).filter(|(_, x)| x.obligorId == r.id && x.heldBy.is_some()).map(|(_, x)| (x.bbl.clone(), max(0.0, x.balance.0))).collect();
    let residual = r.debt.0 - claims.iter().fold(0.0, |a, c| a + c.amt) - sold.iter().fold(0.0, |a, x| a + x.1);
    let books = live.iter().fold(0.0, |a, l| a + max(0.0, l.1));
    if residual > 1.0 && books > 0.0 {
        for l in &live { if l.1 > 0.0 { claims.push(Claim { lender: l.0.clone(), amt: residual * l.1 / books, recourse: true, bbl: None, share: 1.0, paid: 0.0, on: On::None }); } }
    }
    let mut pool = max(0.0, r.cash.0);
    for (bbl, px) in &sale {
        let owed_on = claims.iter().filter(|c| c.bbl.as_deref() == Some(bbl)).fold(0.0, |a, c| a + c.amt);
        let paid = min(owed_on, max(0.0, *px));
        for c in claims.iter_mut().filter(|c| c.bbl.as_deref() == Some(bbl)) { c.paid += if owed_on > 0.0 { paid * c.amt / owed_on } else { 0.0 }; }
        let to_buyer = sold.iter().filter(|x| x.0 == *bbl).fold(0.0, |a, x| a + x.1);
        pool += max(0.0, max(0.0, *px) - paid - to_buyer);
    }
    let short_recourse = claims.iter().fold(0.0, |a, c| a + if c.recourse { c.amt - c.paid } else { 0.0 });
    let ratio = if short_recourse > 0.0 { min(1.0, pool / short_recourse) } else { 0.0 };
    for c in claims.iter_mut() { if c.recourse { c.paid += (c.amt - c.paid) * ratio; } }
    let mut loss_by: Vec<(String, f64)> = Vec::new();
    let mut add = |k: &str, v: f64| match loss_by.iter_mut().find(|x| x.0 == k) { Some(x) => x.1 += v, None => loss_by.push((k.to_string(), v)) };
    for c in &claims {
        let short = max(0.0, c.amt - c.paid);
        if !(short > 0.0) { continue; }
        add(&c.lender, short * c.share);
        if c.share < 1.0 { add("(participants out of town)", short * (1.0 - c.share)); }
    }
    let loss = round(loss_by.iter().fold(0.0, |a, x| a + x.1));
    if loss <= 0.0 { return; }
    for c in &claims {
        let short = round(max(0.0, c.amt - c.paid));
        if !(short > 0.0) { continue; }
        match &c.on {
            On::None => {}
            On::Line => { let r = &mut s.rivals[i]; let lb = r.lineBal.map_or(0.0, |v| v.0); let cut = min(short, lb); r.lineBal = Some(JsNum(lb - cut)); }
            On::Row(b) => {
                let loans = s.cityLoans.as_mut().unwrap();
                let x = loans.get_mut(b).unwrap();
                let cut = min(short, x.balance.0);
                x.balance = JsNum(x.balance.0 - cut);
                if !(x.balance.0 > 0.0) { loans.remove(b); }
            }
            On::Job(k) => { let j = &mut s.cityJobs.as_mut().unwrap()[*k]; let cut = min(short, j.debt.map_or(0.0, |v| v.0)); j.debt = Some(JsNum(j.debt.map_or(0.0, |v| v.0) - cut)); }
        }
    }
    rivaldebt::sync_debt(s, i);
    let (name, id) = (s.rivals[i].name.clone(), s.rivals[i].id.clone());
    let mut worst = (String::new(), 0.0);
    for (lender, amt) in &loss_by {
        let share = round(*amt);
        if share <= 0.0 { continue; }
        rivaldebt::charge_lender_loss(s, lender, share, Some(rivaldebt::Who { borrower: name.clone(), id: Some(id.clone()), bbl: None, cls: LossClass::Income, how: Some("firm failed".into()), why: None }));
        let est = s.rivals[i].estate.get_or_insert_with(JsMap::new);
        let was = est.get(lender).map_or(0.0, |v| v.0);
        est.set(lender, JsNum(was + share));
        if share > worst.1 { worst = (lender.clone(), share); }
    }
    let wl = live.iter().find(|l| l.0 == worst.0).map(|l| l.0.clone());
    // the desk's book as it stands after the charge (the TypeScript reads the live lender)
    if let Some(wn) = wl {
        let book = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == wn).map_or(0.0, |l| l.book.0);
        if worst.1 > book * 0.02 {
            news(s, NewsItemKind::Warn, format!("{} has the largest exposure to the {} failure: about ${}M of a ${}M loss.", worst.0, name,
                crate::fmt::to_fixed(worst.1 / 1e6, 1), crate::fmt::to_fixed(loss / 1e6, 1)));
        }
    }
}

/// rivals.ts vehicleOver: a vehicle whose period is over (or an evergreen book a review cycle empty and idle).
fn vehicle_over(s: &GameState, r: &Rival) -> bool {
    if building(s, &r.id) { return false; }
    let h = &mind::mind_of(s, r).horizon;
    let closed = h.get("kind").and_then(|k| k.as_str()) == Some("closed_end");
    let invest_end = h.get("investEndM").and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
    let period_over = r.runOffM.is_some() || r.fundEndM.is_some_and(|e| s.month.0 >= e.0) || (closed && s.month.0 >= invest_end);
    if closed || period_over { return period_over && r.fundRaise.is_none(); }
    if r.emptyMs.map_or(0.0, |v| v.0) < SITE_REVIEW_M { return false; }
    let since = s.month.0 - SITE_REVIEW_M;
    match &r.deals {
        Some(d) => !d.iter().any(|x| x.m.0 > since),
        None => !r.heldSince.as_ref().is_some_and(|h| h.0.iter().any(|(_, m)| m.0 > since)),
    }
}

/// What the firm is short of: its overdraft, and the payments it missed and still owes (`rivaldebt::mark_payments`), less
/// its cash. Over nothing, it is behind.
fn short_of(s: &GameState, i: usize) -> f64 { rivaldebt::past_due(s, &s.rivals[i].id) - s.rivals[i].cash.0 }
/// rivals.ts rivalStressMonth.
pub fn rival_stress_month(s: &mut GameState, town: &Town, i: usize, mo: &Month, land_v: f64, memo: &mut StreetMemo) {
    let (aum, noi_yr) = (mo.aum, mo.noi);
    let short = short_of(s, i);
    if short > 0.0 && !s.rivals[i].bbls.is_empty() {
        let room = workout::line_room(s, &s.rivals[i], aum, noi_yr, land_v);
        let draw = min(max(0.0, room), round(short + aum * 0.004));
        if draw > 0.0 { rivaldebt::draw_line(s, i, draw); }
    }
    {
        let r = &mut s.rivals[i];
        r.yrStressMax = Some(JsNum(max(r.yrStressMax.map_or(0.0, |v| v.0), r.stressMs.map_or(0.0, |v| v.0))));
    }
    let ext: Vec<String> = s.rivals[i].extendedTo.as_ref().map_or(Vec::new(), |e| e.0.iter().map(|(k, _)| k.clone()).collect());
    let by = super::firmbills::Along::default();
    let noi_of = |b: &str| by.find(&mo.by, |x| &x.0, b).map_or(0.0, |x| x.2);
    let extended = |b: &str| ext.iter().any(|x| x == b);
    let id = s.rivals[i].id.clone();
    // It asks its partners before it misses a payment: a call goes out when the money runs short, and a loan is late only
    // if what comes back does not cover it. Fund agreements give partners about ten business days to pay a call
    // (https://ilpa.org/wp-content/uploads/2020/07/ILPA-Model-LPA-Term-Sheet-WOF-Version.pdf), inside a loan's 30 days.
    let short = short_of(s, i);
    let need = short + round(aum * 0.004);
    if short > 0.0 && workout::recallable(s, &s.rivals[i]) >= short {
        let got = workout::call_capital(s, i, need);
        if got > 0.0 && short_of(s, i) <= 0.0 && econ::news_chance(s, &format!("call:{id}"), 0.2) {
            let text = format!("Capital call · {} · {} from partners. No forced sale.", s.rivals[i].name, money(got));
            news(s, NewsItemKind::Event, text);
        }
    }
    let short0 = max(0.0, -s.rivals[i].cash.0);
    rivaldebt::mark_payments(s, i, short0, &mo.by_row, &noi_of, &extended);
    let called_short = s.rivals[i].bbls.is_empty() && s.rivals[i].debt.0 > 0.0 && s.rivals[i].cash.0 <= 0.0 && !building(s, &id);
    let behind = short_of(s, i) > 0.0;
    if behind || called_short {
        let stress = s.rivals[i].stressMs.map_or(0.0, |v| v.0) + 1.0;
        s.rivals[i].stressMs = Some(JsNum(stress));
        if stress == 1.0 {
            let n = s.rivals[i].bbls.len();
            let mut r = s.rivals[i].clone();
            firmend::milestone(s, &mut r, format!("Fell behind on its loans with {n} building{}", plural(n)));
            s.rivals[i] = r;
        }
        if behind && stress % 2.0 == 0.0 && !s.rivals[i].bbls.is_empty() && !market_asset_to_raise(s, town, i, need) {
            maturities::list_short_sale(s, town, i, None);
        }
        if stress >= T::NOTICE_M && (stress - T::NOTICE_M) % 3.0 == 0.0 && !s.rivals[i].bbls.is_empty() {
            let missed = rivaldebt::past_due(s, &id) > 0.0;
            maturities::deed_in_lieu(s, town, i, &format!("The borrower was {} months {}.", crate::fmt::number_to_string(stress), if missed { "in arrears" } else { "short of cash" }), None);
        }
        if stress > T::NOTICE_M + T::FORECLOSE_M {
            let mut r = s.rivals[i].clone();
            r.failedM = Some(s.month);
            r.endReason = Some(RivalEndReason::Failed);
            firmend::close_record(s, &mut r, 0.0, RecordEnd::Failed);
            firmend::spin_on_end(s, &mut r, memo);
            let n = r.bbls.len();
            firmend::milestone(s, &mut r, format!("Went under: {n} building{} to the lenders", plural(n)));
            s.rivals[i] = r;
            charge_sponsor_failure(s, town, i);
            // (its lenders' losses count the money it still has as theirs, so they are paid it now, not a month on: a sale the
            // month it fails can leave it some)
            super::deadfirm::settle_estate(s, i, memo);
            let r = &s.rivals[i];
            let n = r.bbls.len();
            let st = crate::fmt::number_to_string(r.stressMs.map_or(0.0, |v| v.0));
            let text = if n > 0 {
                format!("{} has failed. {n} building{} to the lenders after {st} months short of cash. No partner capital, no extension. Receiver sales to follow.", r.name, plural(n))
            } else {
                format!("{} has failed. Its last building was already back with the lender. {st} months in arrears, no assets left for the receiver.", r.name)
            };
            news(s, NewsItemKind::Warn, text);
        }
    } else if s.rivals[i].stressMs.is_some_and(|v| truthy(v.0)) || s.rivals[i].dumped.is_some_and(|v| truthy(v.0)) {
        let st = s.rivals[i].stressMs.map_or(0.0, |v| v.0);
        if st > 1.0 {
            let mut r = s.rivals[i].clone();
            firmend::milestone(s, &mut r, format!("Caught up on its debt after {} months behind", crate::fmt::number_to_string(st)));
            s.rivals[i] = r;
        }
        s.rivals[i].stressMs = Some(JsNum(0.0));
        s.rivals[i].dumped = Some(JsNum(0.0));
    }
    let r = &s.rivals[i];
    if r.builderProf.is_some() && r.failedM.is_none() && r.bbls.is_empty() {
        s.rivals[i].emptyMs = Some(JsNum(0.0));
    } else if r.failedM.is_none() && r.bbls.is_empty() && r.debt.0 <= 0.0 && r.cash.0 >= 0.0 && !r.stressMs.is_some_and(|v| truthy(v.0)) {
        s.rivals[i].emptyMs = Some(JsNum(s.rivals[i].emptyMs.map_or(0.0, |v| v.0) + 1.0));
        if vehicle_over(s, &s.rivals[i]) {
            let mut r = s.rivals[i].clone();
            firmend::return_capital(s, &mut r, memo);
            r.failedM = Some(s.month);
            r.endReason = Some(RivalEndReason::WoundUp);
            let text = format!("{} has wound up. Last building sold, debt repaid, remaining capital returned to partners.", r.name);
            s.rivals[i] = r;
            news(s, NewsItemKind::Event, text);
        }
    } else if !r.bbls.is_empty() {
        s.rivals[i].emptyMs = Some(JsNum(0.0));
    }
}

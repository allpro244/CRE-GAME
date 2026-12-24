//! THE FIRM'S PAYOUT, after its balloons (RUST_PORT_PLAN.md phase 3, item 6):
//! rivals.ts `rivalPayoutMonth` (pulled out of tickRivals as it was) with
//! `settleEmptyBook` and `sweptNow`: an empty book's debt settled, the LPs'
//! annual review of a fund's pace, the surplus paid down to the leverage target
//! and paid out as the firm's money sends it.

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsNum;
use super::demand::money;
use super::maturities::Town;
use super::tables as T;
use super::{bidder, firmbills, mind, rivaldebt, room, workout};

fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn building(s: &GameState, id: &str) -> bool {
    s.cityJobs.as_deref().unwrap_or(&[]).iter().any(|j| j.firmId.as_deref() == Some(id) && j.orphaned != Some(true))
}

/// rivals.ts settleEmptyBook: a book with no deeds has no secured debt; what is left is called and repaid.
pub fn settle_empty_book(s: &mut GameState, i: usize, start_clock: bool) {
    let r = &s.rivals[i];
    if !r.bbls.is_empty() || !(r.debt.0 > 0.0 || r.cash.0 < 0.0) { return; }
    if building(s, &r.id) { return; }
    if r.cash.0 > 0.0 { let c = r.cash.0; let paid = rivaldebt::pay_down(s, i, c); s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - paid); }
    let r = &mut s.rivals[i];
    if start_clock && (r.debt.0 > 0.0 || r.cash.0 < 0.0) { r.stressMs = Some(JsNum(max(1.0, r.stressMs.map_or(0.0, |v| v.0)))); }
}
/// rivals.ts sweptNow: a deed it still owns is under extended paper.
pub fn swept_now(r: &Rival) -> bool {
    let Some(e) = &r.extendedTo else { return false };
    r.bbls.iter().any(|b| e.get(b).is_some())
}

/// rivals.ts rivalPayoutMonth: returns the book's leverage after the payout.
pub fn rival_payout_month(s: &mut GameState, town: &Town, i: usize, aum: f64) -> f64 {
    settle_empty_book(s, i, false);
    let debt = s.rivals[i].debt.0;
    let mut lev = if aum > 0.0 { debt / aum } else if debt > 0.0 { 9.0 } else { 0.0 };
    let id = s.rivals[i].id.clone();
    let building_now = building(s, &id);
    let swept = swept_now(&s.rivals[i]);
    let m = mind::mind_of(s, &s.rivals[i]);
    let cap = serde_json::to_value(m.capital).unwrap().as_str().unwrap().to_string();
    let aim = m.ltvTarget.0;
    let stressed = s.rivals[i].stressMs.is_some_and(|v| truthy(v.0));
    let pays_down = !stressed && debt > 0.0 && aum > 0.0 && lev > aim;
    let pays_out = s.month.0 % 3.0 == 2.0 && !stressed && !building_now && !swept;
    let (bills, committed, reserve) = town.read(s, |lp, recs, _| {
        let r = &s.rivals[i];
        let rows = firmbills::rows_of(s, &r.id);
        let bills = firmbills::Owing::of(s, r, &rows);
        let committed = room::contracted_equity(s, recs, r, None);
        // the balloons' gaps only take from what is left over: they are read where something is, and it would be used
        let left = r.cash.0 - bills.reserve(0.0) - committed;
        let gaps = if left > 0.0 && (pays_down || pays_out) { firmbills::total(&firmbills::gaps_shared(s, lp, recs, r, &rows)) } else { 0.0 };
        debug_assert!(left > 0.0 || !(r.cash.0 - bills.reserve(firmbills::total(&firmbills::gaps_of(s, lp, recs, r, &rows))) - committed > 0.0));
        let reserve = bills.reserve(gaps);
        (bills, committed, reserve)
    });
    let hz = mind::horizon_of(s, &s.rivals[i], &cap);
    let closed = hz.get("kind").and_then(|k| k.as_str()) == Some("closed_end");
    {
        let r = &s.rivals[i];
        if closed && r.uncalled.is_some() && r.fundEndM.is_none() && r.fundDeployed.is_some() && r.fundSize.map_or(0.0, |v| v.0) > 0.0 {
            let f0 = hz["vintageM"].as_f64().unwrap_or(f64::NAN);
            let invest_end = hz["investEndM"].as_f64().unwrap_or(f64::NAN);
            let age = s.month.0 - f0;
            let (size, dep) = (r.fundSize.unwrap().0, r.fundDeployed.unwrap().0);
            if age > 0.0 && age % T::FUND_LP_REVIEW_M == 0.0 && bidder::lp_would_end_pace(f0, invest_end, size, dep, s.month.0) {
                let empty = r.bbls.is_empty() && !building(s, &id);
                let text = format!("Its investors ended the investment period: {} of a {} fund invested in {} months{}", money(dep), money(size),
                    crate::fmt::number_to_string(age), if empty { "; commitments released" } else { "" });
                let mut r = s.rivals[i].clone();
                r.fundEndM = Some(s.month);
                if empty { r.uncalled = Some(JsNum(0.0)); }
                super::firmend::milestone(s, &mut r, text);
                s.rivals[i] = r;
            }
        }
    }
    let investing = bidder::period_open(s, &s.rivals[i]);
    {
        let r = &mut s.rivals[i];
        if let Some(d) = r.distRecent.filter(|d| truthy(d.0)) { r.distRecent = Some(JsNum(round(d.0 * crate::fmath::exp(-1.0 / 24.0)))); }
    }
    debug_assert_eq!(committed.to_bits(), town.read(s, |_, recs, _| room::contracted_equity(s, recs, &s.rivals[i], None)).to_bits());
    let mut surplus = s.rivals[i].cash.0 - reserve - committed;
    if surplus > 0.0 && pays_down {
        let want = min(surplus, (s.rivals[i].debt.0 - aim * aum).ceil());
        let paid = rivaldebt::pay_down(s, i, want);
        if paid > 0.0 {
            s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - paid);
            surplus -= paid;
            lev = s.rivals[i].debt.0 / aum;
        }
    }
    if pays_out {
        let cash = s.rivals[i].cash.0;
        let mut out = match cap.as_str() {
            "reit_listed" | "reit_nontraded" => min(max(0.0, cash - committed), 0.90 * max(0.0, bills.taxable) / 4.0),
            "core_open_end" | "pension_sma" | "syndicator" => min(surplus, 3.0 * max(0.0, bills.income_mo)),
            _ if closed => if investing { 0.0 } else { surplus },
            _ => 0.0,
        };
        // TRIAL "payout": money past the bills, the promises and a year of the team's own buying plan goes back to whoever put
        // it up. A firm that raises deal by deal, and a pension's separate account, plan to buy with new money: they keep none.
        if !closed && super::trial::on("payout") {
            let plan = if matches!(cap.as_str(), "syndicator" | "pension_sma") { 0.0 } else { super::team::team_of(s, &s.rivals[i]).equity_yr };
            out = max(out, max(0.0, surplus - plan));
        }
        out = round(out);
        if out > 0.0 {
            s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - out);
            let mut r = s.rivals[i].clone();
            workout::note_flow(s, &mut r, -out, false);
            r.distributed = Some(JsNum(r.distributed.map_or(0.0, |v| v.0) + out));
            r.distRecent = Some(JsNum(r.distRecent.map_or(0.0, |v| v.0) + out));
            s.rivals[i] = r;
        }
    }
    lev
}

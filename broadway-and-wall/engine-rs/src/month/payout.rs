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

/// THE CASH A REAL ESTATE INVESTMENT TRUST CANNOT KEEP: three quarters of its income has to come from real estate, and interest
/// from the bank does not (26 USC 856(c)(3)), so the interest may be a third of the rents and no more. Money it has just raised may
/// wait a year (856(c)(5)(D)); what it cannot place goes back to the shareholders. Listed companies that found nothing worth its
/// price kept what their buildings sold for: one had $918M in the bank and five deeds. The rents are read net of the buildings'
/// costs, the figure a firm's books keep.
/// https://www.law.cornell.edu/uscode/text/26/856
fn idle_reit_cash(s: &GameState, cash: f64, noi12: f64) -> f64 {
    let interest = 12.0 * firmbills::cash_interest_monthly(s, max(0.0, cash));
    if interest > 0.0 { max(0.0, cash * (1.0 - max(0.0, noi12) / 3.0 / interest)) } else { 0.0 }
}

/// MONEY THAT HAS LAIN IDLE FOR A YEAR GOES BACK TO THE FIRM'S OWNERS: the least it had over its bills, its jobs and its
/// contracts at any quarter's end in the year behind it. Firms held what their buildings sold for however long they found
/// nothing to buy: a private operator had $252M in the bank against $300M of buildings, and stood third in town on it. What
/// the bank pays is under what any owner of buildings asks of its money, so money with no use goes home. A year is what a
/// trust has to place money it has raised (26 USC 856(c)(5)(D), above).
fn lain_idle(r: &mut Rival, month: f64, surplus: f64) -> f64 {
    if !(surplus > 0.0) { r.idle = None; return 0.0; }
    let was = r.idle.get_or_insert(RivalIdle { since: JsNum(month), least: JsNum(round(surplus)) });
    was.least = JsNum(min(was.least.0, round(surplus)));
    if month - was.since.0 < 12.0 { return 0.0; }
    let out = was.least.0;
    r.idle = None;
    out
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
    // A fund that buys no more has nothing to save for but what it has begun: a job's equity to come is in the year's bills
    // (firmbills.rs committed_equity) and that of its schemes on file is held out below. One crane kept $29M in the bank for two years.
    let spent = room::buys_no_more(s, &s.rivals[i]) && s.rivals[i].runOffM.is_none();
    let quarter = s.month.0 % 3.0 == 2.0 && !stressed && !swept;
    // (the income that is its investors' goes home whether it is building or not: what its jobs have still to take is held
    // out of the surplus. A firm that always had one job up never paid a dividend.)
    let home = firmbills::home_a_month(m.capital, 1.0, 1.0) > 0.0;
    let pays_out = quarter && (!building_now || spent || home);
    let (bills, committed, reserve) = town.read(s, |lp, recs, _| {
        let r = &s.rivals[i];
        let rows = firmbills::rows_of(s, &r.id);
        let bills = firmbills::Owing::of(s, r, &rows);
        let committed = room::contracted_equity(s, recs, r, None) + if spent { room::build_keep(s, lp, recs, r, 0.0, "") } else { 0.0 };
        // the balloons' gaps only take from what is left over: they are read where something is, and it would be used
        let left = r.cash.0 - bills.reserve(0.0) - committed;
        let gaps = if left > 0.0 && (pays_down || quarter) { firmbills::total(&firmbills::gaps_shared(s, lp, recs, r, &rows)) } else { 0.0 };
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
    debug_assert!(spent || committed.to_bits() == town.read(s, |_, recs, _| room::contracted_equity(s, recs, &s.rivals[i], None)).to_bits());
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
    let idle = if quarter { lain_idle(&mut s.rivals[i], s.month.0, surplus) } else { 0.0 };
    // (a fund with buying years left has its investors' word that the money is for buying)
    let idle = if closed && investing { 0.0 } else { idle };
    // (and one selling a building to pay for a better one has a use for it: seller.rs wanted)
    let idle = if super::seller::wanted(s, &s.rivals[i]).is_some() { 0.0 } else { idle };
    if pays_out || idle > 0.0 {
        let cash = s.rivals[i].cash.0;
        let mut out = if !pays_out { 0.0 } else { match cap.as_str() {
            "reit_listed" | "reit_nontraded" => max(min(max(0.0, cash - committed), 0.90 * max(0.0, bills.taxable) / 4.0),
                if s.month.0 - max(s.rivals[i].bornM.0, s.rivals[i].ownRaisedM.map_or(f64::NEG_INFINITY, |m| m.0)) < 12.0 { 0.0 } else { min(max(0.0, surplus), idle_reit_cash(s, cash, bills.noi12)) }),
            // (what the clients asked back is already held out of the surplus)
            "core_open_end" | "pension_sma" => { let due = super::clients::due(&s.rivals[i]); min(max(0.0, surplus + due), 3.0 * max(0.0, bills.income_mo) + due) }
            // (one investor's money from abroad, as a pension's account is one client's: the year's income goes home to it)
            "cross_border" => min(max(0.0, surplus), 3.0 * max(0.0, bills.income_mo)),
            "syndicator" => min(surplus, 3.0 * max(0.0, bills.income_mo)),
            _ if closed => if investing { 0.0 } else { surplus },
            _ => 0.0,
        } };
        out = round(max(out, idle));
        if out > 0.0 {
            s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - out);
            workout::note_flow_at(s, i, -out, false);
            let r = &mut s.rivals[i];
            super::clients::paid_back(r, out - 3.0 * max(0.0, bills.income_mo));
            r.distributed = Some(JsNum(r.distributed.map_or(0.0, |v| v.0) + out));
            r.distRecent = Some(JsNum(r.distRecent.map_or(0.0, |v| v.0) + out));
        }
    }
    lev
}

//! THE CITY'S JOBS FUNDED (rivals.ts `fundJobs`, RUST_PORT_PLAN.md phase 3 item 5).
//!
//! Every frame in `cityJobs` draws its month of work: an anonymous merchant
//! builder's from its equity then its loan (`fundAnonymousCityJob`); a firm's
//! after the site's risk (dev.ts `siteRisk`, on the firms' stream), from its
//! investors' calls (`jvCall`/`jvFund`), its account and its line
//! (`lineDrawFor`), the loan, and the capitalised coupon; a firm whose bank
//! failed carries the work in cash and finds another desk. A sponsor that
//! cannot pay stops (`orphanCityJob`: the frame stalls on the queue and its
//! investors' deal closes at 0x, `noteRealised`). `mleg` writes nothing to
//! the state (the money audit's probe), so it has no port.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsNum;
use super::nation::draw;
use super::tables as T;

fn o(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }
fn news(s: &mut GameState, text: String) {
    let q = s.month;
    s.news.insert(0, NewsItem { q, kind: NewsItemKind::from_js("event").unwrap(), text, bbl: None, why: None, lease: None });
}

/// supply.ts rescheduleSupplyProject: every row on the lot moved to the new date and made active.
pub fn reschedule_supply_project(s: &mut GameState, bbl: &str, deliver_m: f64) {
    super::supply::ensure_queue(&mut s.econ);
    for p in s.econ.deliveryQueue.iter_mut().flatten() {
        if p.bbl.as_deref() == Some(bbl) { p.deliverM = JsNum(deliver_m); p.status = SupplyProjectStatus::from_js("active").unwrap(); }
    }
    super::supply::sync_supply_views(&mut s.econ, false);
}
/// supply.ts stallSupplyProject: every row on the lot stalled.
pub fn stall_supply_project(s: &mut GameState, bbl: &str) {
    super::supply::ensure_queue(&mut s.econ);
    for p in s.econ.deliveryQueue.iter_mut().flatten() {
        if p.bbl.as_deref() == Some(bbl) { p.status = SupplyProjectStatus::from_js("stalled").unwrap(); }
    }
    super::supply::sync_supply_views(&mut s.econ, false);
}

/// dev.ts siteRisk: a change order, a delay or a failed sub, on stream `ch`; (frac, lateM). Under a fixed price the
/// contractor pays for most change orders (`shield`), and that is all it changes: one it pays for costs the owner neither
/// money nor time. They were turned into delays, so a fixed price job ran later than the same job on cost plus.
pub fn site_risk(s: &mut GameState, progress: f64, gmp: bool, ch: &str) -> Option<(f64, f64)> {
    if !(progress > 0.04 && progress < 0.97) { return None; }
    let roll = draw(s, ch);
    let shield = if gmp { 0.35 } else { 1.0 };
    if roll < 0.028 * shield { let f = 0.015 + (0.07 - 0.015) * draw(s, ch); return Some((f, 0.0)); }
    if roll < 0.028 { return None; }
    if roll < 0.055 { return Some((0.0, 1.0 + round(draw(s, ch)))); }
    if roll < 0.062 {
        let frac = 0.03 + (0.09 - 0.03) * draw(s, ch);
        return Some((frac, 2.0 + round(draw(s, ch) * 3.0)));
    }
    None
}

/// What a job costs its owner as it stands: the budget, less the contingency nothing has called on. A developer's
/// contingency is spent only on what goes wrong, and what is left at the end was never drawn (a player's comes back at
/// delivery, devmonth.rs). Competitors spent theirs on every job, about 5% more for the same building
/// (CONSTRUCTION_COST_FINDINGS.md). Nor is the money set aside to let the building work: it pays the brokers and the empty
/// months once the building is open, as yours does (devmonth.rs `build_spend`, `leaseUpReserve`). Competitors' went into the
/// works, bought nothing, and the same bills were paid again after the opening (FINDINGS_BUILDERS.md).
pub fn job_cost_now(j: &GameStateCityJobsItem) -> f64 { max(o(j.spent, 0.0), o(j.cost, 0.0) - max(0.0, o(j.contingency, 0.0)) - max(0.0, o(j.letting, 0.0))) }
/// THE LETTING BUDGET ON OPENING DAY: what the construction loan has left to lend of it, paid to the firm and owed on the
/// building, as a fund's is (devmonth.rs `deliver`). The rest was the firm's own equity and is in its account still. Where the
/// building has partners the advance is the deal's: it pays the letting bills before they are asked to (dealcash.rs `settle`).
pub fn release_letting(s: &mut GameState, ri: usize, ji: usize) {
    let j = &mut s.cityJobs.as_mut().unwrap()[ji];
    let set_aside = max(0.0, o(j.letting, 0.0));
    if !(set_aside > 0.0) { return; }
    let debt = o(j.debt, 0.0);
    let advance = if j.repudiatedM.is_some() { 0.0 } else { round(min(set_aside, max(0.0, max(debt, o(j.commitment, 0.0)) - debt))) };
    j.letting = None;
    if !(advance > 0.0) { return; }
    j.debt = Some(JsNum(debt + advance));
    let (bbl, month) = (j.bbl.clone(), s.month.0);
    let r = &mut s.rivals[ri];
    r.cash = JsNum(r.cash.0 + advance);
    super::firmops::tag_rival_deed(month, r, "borrowed", advance, Some(&bbl));
    if let Some(jv) = r.jvs.as_mut().and_then(|j| j.get_mut(&bbl)).filter(|j| j.lp.0 > 0.0) { jv.letting = Some(JsNum(advance)); }
    super::rivaldebt::sync_debt(s, ri);
}
/// THE CONSTRUCTION LENDER'S FEE, paid as the loan closes, as yours is (actions/dev.rs `day_one`). A competitor's plan counted
/// it and nobody paid it. The deal's partners pay their part.
pub(super) fn pay_points(s: &mut GameState, ri: usize, bbl: &str, points: f64) {
    let points = round(points);
    if !(points > 0.0) || !super::room::played(s) { return; }
    let partners_in = jv_fund(s, ri, bbl, points);
    if s.rivals[ri].cash.0 < points { draw_for(s, ri, points); }
    let month = s.month.0;
    let r = &mut s.rivals[ri];
    r.cash = JsNum(r.cash.0 - points);
    note_deployed(r, points - partners_in);
    tag_dev(month, r, points, bbl);
}
/// THE SHARE OF ITS MONTHS OF WORK A JOB HAS HAD, this one counted. Months the site stood still (`idleM`) are neither work done
/// nor work to do: a job stopped for three years and started again is where it was the day it stopped.
pub fn months_share(j: &GameStateCityJobsItem, month: f64) -> f64 {
    let from = j.startM.0 + o(j.idleM, 0.0);
    max(0.0, min(1.0, (month - from + 1.0) / max(1.0, j.deliverM.0 - from)))
}
/// The money a job has taken by that share of its months: slow out of the ground, slow at the finishes.
fn money_share(t: f64) -> f64 { t * t * (3.0 - 2.0 * t) }
/// A STOPPED JOB TAKEN UP AGAIN, whoever takes it: the months of work already in place, read off the money that is in it (the
/// curve above, turned round), and the months left, with two to bring a crew and a crane back and never under three.
pub fn resume_months(work_m: f64, spent_share: f64) -> (f64, f64) {
    let (mut lo, mut hi) = (0.0, 1.0);
    for _ in 0..40 { let t = (lo + hi) * 0.5; if money_share(t) < spent_share { lo = t } else { hi = t } }
    let behind = min(work_m, round(work_m * lo));
    (behind, max(3.0, round(work_m - behind) + 2.0))
}
/// A month with nobody on site: the opening moves out by it, and the work stays where it is.
fn stand_still(j: &mut GameStateCityJobsItem) {
    j.deliverM = JsNum(j.deliverM.0 + 1.0);
    j.idleM = Some(JsNum(o(j.idleM, 0.0) + 1.0));
}
/// rivals.ts monthJobSpend: the gap to the S-curve's target this month.
fn month_job_spend(j: &GameStateCityJobsItem, month: f64) -> f64 {
    let target = round(job_cost_now(j) * money_share(months_share(j, month)));
    max(0.0, target - o(j.spent, 0.0))
}

/// rivals.ts anonShouldOrphan: greenfield work with almost nothing spent, in frightened credit.
fn anon_should_orphan(s: &GameState, j: &GameStateCityJobsItem) -> bool {
    let progress = o(j.spent, 0.0) / max(1.0, o(j.cost, 1.0));
    progress < 0.12 && s.econ.creditIdx.0 < 0.70
}

/// rivals.ts cureOrStop: the slip stands while the firm is curing, inside the cure period.
fn cure_or_stop(j: &mut GameStateCityJobsItem, cash: f64, month: f64) -> bool {
    let Some(sc) = j.slipCash else { j.slipCash = Some(JsNum(cash)); j.slipM = Some(JsNum(month)); return true };
    cash > sc.0 && month - o(j.slipM, month) < T::NOTICE_M
}

/// rivals.ts firmNetworkCap.
fn firm_network_cap(r: &Rival) -> f64 {
    if let Some(f) = &r.ffNet { return f.cap.0; }
    let v = match r.eqHist.as_ref().filter(|h| !h.is_empty()) { Some(h) => h[0].1 .0, None => o(r.aum, 0.0) - r.debt.0 + r.cash.0 };
    round(max(0.0, v))
}
/// investors.ts networkAfterDeal (FF_LOSS_LEAVE 0.7).
fn network_after_deal(cap: f64, ff_share: f64, lp_in: f64, lp_out: f64) -> f64 {
    if lp_out >= lp_in { return cap + round(ff_share * (lp_out - lp_in)); }
    max(0.0, cap - round(0.7 * ff_share * lp_in))
}
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }

/// rivals.ts noteRealised with no deed ledger.
fn note_realised(month: f64, r: &mut Rival, jv: Option<&RivalJvsEntry>, price: f64, lp_out: f64, lost: bool) {
    let mut rows = r.realised.take().unwrap_or_default();
    match jv {
        Some(jv) if jv.lp.0 > 0.0 => {
            let mult = if lost { 0.0 } else { max(0.0, lp_out) / jv.lp.0 };
            let ff = jv.src.as_ref().and_then(|x| x.get("ff")).map_or(0.0, |v| v.0);
            if truthy(ff) && jv.committed.is_some_and(|c| truthy(c.0)) {
                let c = jv.committed.unwrap().0;
                let cap = network_after_deal(firm_network_cap(r), ff / c, jv.lp.0, if lost { 0.0 } else { max(0.0, lp_out) });
                r.ffNet = Some(RivalFfNet { cap: JsNum(cap), fund: r.ffNet.as_ref().and_then(|n| n.fund) });
            }
            let yrs = max(1.0, month - o(jv.mw, jv.m.0)) / 12.0;
            let irr = if mult > 0.0 { crate::fmath::pow(mult, 1.0 / yrs) - 1.0 } else { -1.0 };
            rows.push(RivalRealisedItem { m: JsNum(month), eq: JsNum(round(jv.lp.0 + jv.gp.0)), mult: Some(JsNum(round(mult * 100.0) / 100.0)), lp: Some(true),
                forced: None, irr: Some(JsNum(round(irr * 1000.0) / 1000.0)), pitch: jv.pitch.map(|p| JsNum(round(p.0 * 1000.0) / 1000.0)), deedCf: None });
        }
        _ => {
            let eq = round(max(0.0, price) * (1.0 - max(0.0, min(0.95, r.targetLtv.0))));
            if eq > 0.0 {
                let mut row = RivalRealisedItem { m: JsNum(month), eq: JsNum(eq), mult: None, lp: None, forced: None, irr: None, pitch: None, deedCf: None };
                if lost { row.mult = Some(JsNum(0.0)); } else if r.stressMs.is_some_and(|v| truthy(v.0)) { row.forced = Some(true); }
                rows.push(row);
            }
        }
    }
    while !rows.is_empty() && month - rows[0].m.0 > 360.0 { rows.remove(0); }
    r.realised = Some(rows);
}

/// rivals.ts orphanCityJob: the frame stops, its investors lose the deal, its row stalls.
fn orphan_city_job(s: &mut GameState, ji: usize) {
    let month = s.month.0;
    let j = &mut s.cityJobs.as_mut().unwrap()[ji];
    j.orphaned = Some(true);
    let (firm, bbl) = (j.firmId.clone(), j.bbl.clone());
    if let Some(id) = firm.filter(|f| !f.is_empty()) {
        let played = super::room::played(s);
        if let Some(r) = s.rivals.iter_mut().find(|x| x.id == id).filter(|r| !super::dealcash::stands(played, r, &bbl)) {
            let jv = r.jvs.as_ref().and_then(|m| m.get(&bbl)).cloned();
            if let Some(jv) = &jv { note_realised(month, r, Some(jv), 0.0, 0.0, true); }
            if jv.is_some() { r.jvs.as_mut().unwrap().remove(&bbl); }
        }
    }
    if !bbl.is_empty() { stall_supply_project(s, &bbl); }
}

/// rivals.ts fundAnonymousCityJob.
fn fund_anonymous(s: &mut GameState, ji: usize) {
    let month = s.month.0;
    let j = &s.cityJobs.as_ref().unwrap()[ji];
    if !truthy(o(j.cost, 0.0)) { return; }
    let spend = month_job_spend(j, month);
    if spend <= 0.0 { return; }
    let from_equity = min(spend, max(0.0, o(j.equityLeft, 0.0)));
    let after_equity = spend - from_equity;
    let debt = o(j.debt, 0.0);
    let commitment = max(debt, j.commitment.map_or(o(j.cost, 0.0), |v| v.0));
    let from_debt = min(after_equity, max(0.0, commitment - debt));
    let overrun = after_equity - from_debt;
    if overrun > 0.0 && anon_should_orphan(s, j) {
        orphan_city_job(s, ji);
        news(s, format!("A builder has stopped work on a construction job: its loan is fully drawn, {} more is due, and no new equity is available.", super::demand::money(overrun)));
        return;
    }
    let j = &mut s.cityJobs.as_mut().unwrap()[ji];
    j.equityLeft = Some(JsNum(max(0.0, o(j.equityLeft, 0.0) - from_equity)));
    j.debt = Some(JsNum(o(j.debt, 0.0) + from_debt));
    j.spent = Some(JsNum(o(j.spent, 0.0) + spend));
    let cap = round(o(j.debt, 0.0) * o(j.ratePct, 8.0) / 100.0 / 12.0);
    if cap > 0.0 {
        let room = max(0.0, commitment - o(j.debt, 0.0));
        j.debt = Some(JsNum(o(j.debt, 0.0) + min(cap, room)));
    }
}

/// rivals.ts jvCall: the deal investors' share of an equity cheque on this job.
fn jv_call(r: &Rival, bbl: &str, cheque: f64) -> f64 {
    let Some(jv) = r.jvs.as_ref().and_then(|m| m.get(bbl)) else { return 0.0 };
    if !(cheque > 0.0) { return 0.0; }
    let g = o(jv.g, T::SPONSOR_COINVEST);
    if g >= 1.0 { return 0.0; }
    let lp = round(cheque * (1.0 - g));
    match jv.committed { None => lp, Some(c) => max(0.0, min(lp, c.0 - jv.lp.0)) }
}
/// rivals.ts jvFund: the investors pay their call; returns what came in.
pub(super) fn jv_fund(s: &mut GameState, ri: usize, bbl: &str, cheque: f64) -> f64 {
    let lp = jv_call(&s.rivals[ri], bbl, cheque);
    if !(lp > 0.0) { return 0.0; }
    let month = s.month.0;
    let mut r = s.rivals[ri].clone();
    // poolRivalLedger
    let dc = r.deedCf.get_or_insert_with(crate::state::JsMap::new);
    if dc.get(bbl).is_none() { dc.set(bbl, DeedLedger { cf: vec![], from: None, pooled: None, plan: None, stamp: None, ox: None }); }
    dc.get_mut(bbl).unwrap().pooled = Some(JsNum(1.0));
    let jv = r.jvs.as_mut().unwrap().get_mut(bbl).unwrap();
    jv.mw = Some(JsNum(if jv.lp.0 + lp > 0.0 { (o(jv.mw, jv.m.0) * jv.lp.0 + month * lp) / (jv.lp.0 + lp) } else { month }));
    jv.lp = JsNum(jv.lp.0 + lp);
    jv.gp = JsNum(jv.gp.0 + (cheque - lp));
    r.cash = JsNum(r.cash.0 + lp);
    super::workout::note_flow(s, &mut r, lp, false);
    s.rivals[ri] = r;
    lp
}
/// rivals.ts noteDeployed: a fund's deployed capital.
pub fn note_deployed(r: &mut Rival, amt: f64) {
    if r.uncalled.is_none() || !(amt > 0.0) { return; }
    r.fundDeployed = Some(JsNum(round(o(r.fundDeployed, 0.0) + amt)));
}
/// rivalLedger.ts tagRivalDeed for development equity ("dev", DEED_SIGN -1, dated by the month).
fn tag_dev(month: f64, r: &mut Rival, amt: f64, bbl: &str) {
    if bbl.is_empty() || !truthy(amt) || !amt.is_finite() { return; }
    let dc = r.deedCf.get_or_insert_with(crate::state::JsMap::new);
    if dc.get(bbl).is_none() { dc.set(bbl, DeedLedger { cf: vec![], from: None, pooled: None, plan: None, stamp: None, ox: None }); }
    let l = dc.get_mut(bbl).unwrap();
    let n = l.cf.len();
    if n >= 2 && l.cf[n - 2].0 == month { l.cf[n - 1] = JsNum(round((l.cf[n - 1].0 + -amt) * 100.0) / 100.0); }
    else { l.cf.push(JsNum(month)); l.cf.push(JsNum(round(-amt * 100.0) / 100.0)); }
}

/// What a firm owes on a lot it means to build on, and the charge for paying it early.
pub(super) fn lot_owed(s: &GameState, ri: usize, bbl: &str) -> (f64, f64) {
    let r = &s.rivals[ri];
    let owed = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.obligorId == r.id).map_or(0.0, |x| x.balance.0);
    (owed, if owed > 0.0 { super::rivaldebt::exit_penalty(s, r, bbl) } else { 0.0 })
}
/// THE LOT'S OWN MORTGAGE IS PAID OFF WHEN A CONSTRUCTION LOAN ON IT CLOSES, for a firm as for you (actions/dev.rs
/// `site_debt`): its lender takes a first mortgage, and bank limits count
/// every older loan on the lot against what may be lent (12 CFR 34, subpart D, appendix A; OCC Advisory Letter 2003-7:
/// "deduct any existing senior liens"). Fannie Mae's single-close guide has the new loan "pay off existing liens on the lot".
///
/// `first_draw` of it comes out of the new loan, the rest and the early charge out of the firm's purse; `partners` pay
/// their part of the rest where it is part of the deal they signed.
/// What this lender gets back when a firm's loan on a lot is paid off: its own part, where the loan is its.
pub(super) fn lot_loan_at(s: &GameState, ri: usize, bbl: &str, lender: &str) -> f64 {
    s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.obligorId == s.rivals[ri].id && x.lender == lender && x.heldBy.is_none())
        .map_or(0.0, |x| super::rivaldebt::kept(x.balance.0, x.share))
}
pub(super) fn retire_lot_loan(s: &mut GameState, ri: usize, bbl: &str, first_draw: f64, lender: &str, partners: bool) {
    let (owed, early) = lot_owed(s, ri, bbl);
    if !(owed > 0.0) { return; }
    let own = owed - first_draw;
    s.cityLoans.as_mut().unwrap().remove(bbl);
    if own + early > 0.0 {
        let partners_in = if partners { jv_fund(s, ri, bbl, own) } else { 0.0 };
        if s.rivals[ri].cash.0 < own + early { draw_for(s, ri, own + early); }
        let month = s.month.0;
        let r = &mut s.rivals[ri];
        r.cash = JsNum(r.cash.0 - (own + early));
        note_deployed(r, own + early - partners_in);
        tag_dev(month, r, own + early, bbl);
    }
    let _ = lender; // (whose first draw it is: the money audit writes it down, tools/qa-postings.mjs)
    super::rivaldebt::sync_debt(s, ri);
}
/// rivals.ts lineDrawFor: what the firm's line can add toward `need` (its marks as last struck, else struck now).
pub(super) fn line_draw_for(s: &GameState, ri: usize, need: f64) -> f64 {
    let r = &s.rivals[ri];
    if r.cash.0 >= need { return 0.0; }
    let (aum, noi, land) = match (r.aum, r.markNoi, r.markLand) {
        (Some(a), Some(n), Some(l)) => (a.0, n.0, l.0),
        _ => super::lots::with_parcels(|p| {
            let snap = std::cell::RefCell::new(super::lots::TownSnap::new(s, p));
            let m = super::land::market_of(&s.econ);
            let lp = super::value::LandPx::new(&s.econ, m.as_ref());
            let recs = |b: &str| super::lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
            let mk = super::mark::mark_rival(s, &lp, &recs, r);
            (mk.aum, mk.noi, mk.land_v)
        }),
    };
    let room = max(0.0, super::workout::line_room(s, r, aum, noi, land));
    max(0.0, min(room, need - r.cash.0))
}
fn draw_for(s: &mut GameState, ri: usize, need: f64) {
    let d = line_draw_for(s, ri, need);
    if d > 0.0 { super::rivaldebt::draw_line(s, ri, d); }
}

fn job(s: &mut GameState, ji: usize) -> &mut GameStateCityJobsItem { &mut s.cityJobs.as_mut().unwrap()[ji] }

/// rivals.ts fundJobs (always with the parcel table, as sim.ts calls it).
pub fn fund_jobs(s: &mut GameState) {
    let jobs = s.cityJobs.clone().unwrap_or_default();
    let mut order: Vec<usize> = (0..jobs.len()).collect();
    let prog = |j: &GameStateCityJobsItem| o(j.spent, 0.0) / max(1.0, o(j.cost, 1.0));
    // `.sort((a, b) => bp - ap)`: a NaN difference reads as equal
    order.sort_by(|&a, &b| { let d = prog(&jobs[b]) - prog(&jobs[a]); if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
    for ji in order {
        let month = s.month.0;
        let j = &s.cityJobs.as_ref().unwrap()[ji];
        if j.orphaned == Some(true) { continue; }
        let Some(firm) = j.firmId.clone().filter(|f| !f.is_empty()) else { fund_anonymous(s, ji); continue };
        let Some(ri) = s.rivals.iter().position(|x| x.id == firm).filter(|&i| s.rivals[i].failedM.is_none()) else { orphan_city_job(s, ji); continue };
        let bbl = j.bbl.clone();
        let (cost, deliver, gone) = (o(j.cost, 0.0), j.deliverM.0, money_share(months_share(j, month)));
        if cost > 0.0 && deliver > month {
            // competitors sign at a fixed price (their plans pay CONTRACT_PREMIUM_GMP), so they run a fixed price's risks
            let ev = site_risk(s, gone, true, "rivals");
            if let Some((frac, late)) = ev {
                let j = job(s, ji);
                if frac > 0.0 {
                    let extra = round(o(j.cost, 0.0) * frac);
                    let from_c = min(max(0.0, o(j.contingency, 0.0)), extra);
                    if let Some(c) = j.contingency { j.contingency = Some(JsNum(c.0 - from_c)); }
                    j.cost = Some(JsNum(round(o(j.cost, 0.0) + extra - from_c)));
                }
                if late > 0.0 {
                    j.deliverM = JsNum(j.deliverM.0 + late);
                    let d = j.deliverM.0;
                    if !bbl.is_empty() { reschedule_supply_project(s, &bbl, d); }
                }
            }
        }
        let spend = month_job_spend(&s.cityJobs.as_ref().unwrap()[ji], month);
        let name = s.rivals[ri].name.clone();

        if s.cityJobs.as_ref().unwrap()[ji].repudiatedM.is_some() {
            let j = &s.cityJobs.as_ref().unwrap()[ji];
            let carry = round(o(j.debt, 0.0) * o(j.ratePct, 8.0) / 100.0 / 12.0);
            let partners_in = jv_call(&s.rivals[ri], &bbl, spend + carry);
            if s.rivals[ri].cash.0 + partners_in < spend + carry { draw_for(s, ri, spend + carry - partners_in); }
            if s.rivals[ri].cash.0 + partners_in < spend + carry {
                orphan_city_job(s, ji);
                news(s, format!("{name} has stopped work: its construction lender failed, no other has taken over the loan, and its cash has run out."));
                continue;
            }
            let cash0 = s.rivals[ri].cash.0;
            if partners_in > 0.0 { jv_fund(s, ri, &bbl, spend + carry); }
            {
                let r = &mut s.rivals[ri];
                r.cash = JsNum(r.cash.0 - (spend + carry));
                let dep = cash0 - r.cash.0;
                note_deployed(r, dep);
                tag_dev(month, r, spend + carry, &bbl);
            }
            let j = job(s, ji);
            j.equityLeft = Some(JsNum(max(0.0, o(j.equityLeft, 0.0) - spend)));
            j.spent = Some(JsNum(o(j.spent, 0.0) + spend));
            let j = &s.cityJobs.as_ref().unwrap()[ji];
            if month >= o(j.replaceM, 0.0) {
                let progress = money_share(months_share(j, month));
                let to_complete = max(0.0, o(j.cost, 0.0) * (1.0 - progress));
                let equity_left = max(0.0, o(j.equityLeft, 0.0));
                let held = j.lender.clone().unwrap_or_else(|| T::CONSTRUCTION_LENDER.to_string());
                let rc = max(0.0, s.rivals[ri].cash.0);
                // the cheapest that lends enough to finish it on what the firm has, as yours is (devmonth.rs)
                let quotes = super::devdesk::construction_quotes(s, &super::devdesk::asker(s, Some(&firm)), j.mix.as_ref().unwrap_or(&crate::state::JsMap::new()), o(j.cost, 0.0));
                let desk = quotes.into_iter().filter(|q| q.open && q.lender != held).filter(|q| {
                    let new_money = q.ltc_max * o(j.cost, 0.0) - o(j.debt, 0.0);
                    new_money > 0.0 && new_money + equity_left + rc >= to_complete
                }).reduce(|a, b| if b.all_in() < a.all_in() { b } else { a });
                if let Some(q) = desk {
                    let j = job(s, ji);
                    j.lender = Some(q.lender.to_string());
                    j.ratePct = Some(JsNum(q.rate_pct));
                    super::devdesk::sign_job(s, ji, q.spread, q.open_spread, 0.0);
                    let j = job(s, ji);
                    j.repudiatedM = None;
                    j.replaceM = None;
                }
            }
            continue;
        }

        if spend > 0.0 {
            let j = &s.cityJobs.as_ref().unwrap()[ji];
            let from_equity = min(spend, max(0.0, o(j.equityLeft, 0.0)));
            let after_equity = spend - from_equity;
            let debt = o(j.debt, 0.0);
            let commitment = max(debt, j.commitment.map_or(o(j.cost, 0.0), |v| v.0));
            let from_debt = min(after_equity, max(0.0, commitment - debt));
            let capital_call = after_equity - from_debt;
            let cash_need = from_equity + capital_call;
            let partners_in = jv_call(&s.rivals[ri], &bbl, cash_need);
            if s.rivals[ri].cash.0 + partners_in < cash_need { draw_for(s, ri, cash_need - partners_in); }
            // a month the construction loan pays for whole asks its sponsor for nothing, however short it is elsewhere
            if cash_need > 0.0 && s.rivals[ri].cash.0 + partners_in < cash_need {
                let cash = s.rivals[ri].cash.0;
                let j = job(s, ji);
                if o(j.spent, 0.0) > o(j.cost, 0.0) * 0.15 && cure_or_stop(j, cash, month) {
                    stand_still(j);
                    let d = j.deliverM.0;
                    if !bbl.is_empty() { reschedule_supply_project(s, &bbl, d); }
                    continue;
                }
                orphan_city_job(s, ji);
                news(s, if round(cash_need) >= 1.0 { format!("{name} has stopped work. The construction loan is fully drawn, and the builder could not pay the last {}.", super::demand::money(cash_need)) }
                    else { format!("{name} has stopped work. The builder has run out of money to finish it.") });
                continue;
            }
            let cash0 = s.rivals[ri].cash.0;
            if partners_in > 0.0 { jv_fund(s, ri, &bbl, cash_need); }
            {
                let r = &mut s.rivals[ri];
                r.cash = JsNum(r.cash.0 - cash_need);
                let dep = cash0 - r.cash.0;
                note_deployed(r, dep);
                tag_dev(month, r, cash_need, &bbl);
            }
            let j = job(s, ji);
            j.equityLeft = Some(JsNum(max(0.0, o(j.equityLeft, 0.0) - from_equity)));
            j.debt = Some(JsNum(o(j.debt, 0.0) + from_debt));
            super::rivaldebt::sync_debt(s, ri);
            let j = job(s, ji);
            j.spent = Some(JsNum(o(j.spent, 0.0) + spend));
            j.slipCash = None; j.slipM = None;
        }
        // (a loan signed at a spread floats over the short rate while it builds, as yours does)
        let rate = { let j = &s.cityJobs.as_ref().unwrap()[ji]; j.ratePct.map(|r| super::devdesk::this_month(&s.econ, j.spread, r)) };
        let j = job(s, ji);
        j.ratePct = rate;
        let cap = round(o(j.debt, 0.0) * o(j.ratePct, 8.0) / 100.0 / 12.0);
        if cap > 0.0 {
            let debt = o(j.debt, 0.0);
            let commitment = max(debt, j.commitment.map_or(o(j.cost, 0.0), |v| v.0));
            let capitalised = min(cap, max(0.0, commitment - debt));
            let cash_interest = cap - capitalised;
            if cash_interest > s.rivals[ri].cash.0 { draw_for(s, ri, cash_interest); }
            let cash = s.rivals[ri].cash.0;
            let short = cash_interest > 0.0 && cash_interest > cash;
            if short && !cure_or_stop(job(s, ji), cash, month) {
                orphan_city_job(s, ji);
                news(s, format!("{name} has stopped work: it could not carry the construction loan's interest, and its lender has called the loan."));
                continue;
            }
            if short {
                let j = job(s, ji);
                j.debt = Some(JsNum(o(j.debt, 0.0) + cap));
                super::rivaldebt::sync_debt(s, ri);
                let j = job(s, ji);
                stand_still(j);
                let d = j.deliverM.0;
                if !bbl.is_empty() { reschedule_supply_project(s, &bbl, d); }
                continue;
            }
            let j = job(s, ji);
            j.debt = Some(JsNum(o(j.debt, 0.0) + capitalised));
            super::rivaldebt::sync_debt(s, ri);
            let r = &mut s.rivals[ri];
            r.cash = JsNum(r.cash.0 - cash_interest);
            tag_dev(month, r, cash_interest, &bbl);
        }
    }
}

#[cfg(test)]
mod standing_still {
    use super::*;
    fn job(start: f64, deliver: f64) -> GameStateCityJobsItem {
        serde_json::from_value(serde_json::json!({ "bbl": "a", "use": "office", "sf": 1000, "floors": 4, "startM": start, "deliverM": deliver, "cost": 1000, "spent": 0 })).unwrap()
    }
    /// The owner's report (2026-12-31): a site stood on the map as a finished building, called vacant land, month after month.
    #[test]
    fn a_month_nobody_works_builds_nothing() {
        let mut j = job(0.0, 20.0);
        let at = months_share(&j, 9.0);
        for k in 1..=6 { stand_still(&mut j); assert_eq!(months_share(&j, 9.0 + k as f64), at); }
        assert_eq!(j.deliverM.0, 26.0);
        assert_eq!(months_share(&j, 25.0), 1.0, "and it still finishes on its last month");
    }
    #[test]
    fn a_stopped_job_goes_on_from_what_is_in_it() {
        for done in [0.0, 0.05, 0.3, 0.5, 0.8, 0.95] {
            let (behind, left) = resume_months(24.0, done);
            assert!(behind + left <= 27.0 && left >= 3.0, "{behind} {left}");
            // stopped at `behind` months, idle for five years, taken up again
            let mut j = job(0.0, 24.0);
            j.idleM = Some(JsNum(60.0));
            j.deliverM = JsNum(60.0 + behind + left);
            let now = months_share(&j, 60.0 + behind - 1.0);
            assert!((money_share(now) - done).abs() < 0.12, "{done}: starts again at {now}");
            assert!(now < 0.95);
        }
    }
}

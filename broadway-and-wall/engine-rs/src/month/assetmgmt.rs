//! A FIRM'S ASSET MANAGEMENT (RUST_PORT_PLAN.md phase 3, item 6): rivals.ts
//! `tickAssetManagement`, the first thing a living firm does in its month —
//! its book's occupancy against the market's, its asset managers' reach, a
//! listing exclusive on space that has sat (leasing.ts `exclusivePays`), the
//! largest tenant lost this month in the news, the capital plan's cheque and
//! the plant's wear, finished repositionings and each repositioned deed's grade.
//!
//! The capex cheque goes through rivalLedger.ts's OPEX side channel
//! (`noteRivalOpex`, streetmonth.rs `note_rival_opex`), which the firm's money
//! month takes (`takeRivalOpex`). rivalbook.rs `rival_money` still passes 0.

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::maturities::Town;
use super::tables as T;
use super::{econ, firmops, mark, rent, rivaldebt, value, workout};

const ASSETS_PER_AM: f64 = 16.0;
const EXCLUSIVE_FEE: f64 = 0.06;
const TENANT_REP_FEE: f64 = 0.04;
const LISTED_REACH: f64 = 0.95;
/// types.ts OPS_PLAN[1] ("Fund"): its multiple of the capital plan, and its lift on the wear.
const FUND_MULT: f64 = 1.0;

fn cond_grade(idx: f64) -> &'static str {
    for &(g, lo) in T::COND_BANDS { if idx >= lo { return g; } }
    "obsolete"
}
fn built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan() }

/// leasing.ts reachOf without an exclusive. After five years the share still unreached, 0.49^61, is far less than half the
/// last bit of one, so the reach is the listed one exactly.
fn desk_reach(age_m: f64) -> f64 {
    static WHOLE: std::sync::OnceLock<Vec<f64>> = std::sync::OnceLock::new();
    if age_m >= 60.0 { return LISTED_REACH; }
    if !(age_m >= 0.0 && age_m.fract() == 0.0) { return super::leasereads::reach_of(age_m, false); }
    WHOLE.get_or_init(|| (0..60).map(|m| super::leasereads::reach_of(m as f64, false)).collect())[age_m as usize]
}
/// leasing.ts exclusiveGainM: the months of letting an exclusive's reach buys.
pub fn exclusive_gain_m(age_m: f64, months_to_let: f64) -> f64 {
    let lam = 1.0 / max(1.0, months_to_let);
    let (mut s_in, mut s_ex, mut e_in, mut e_ex) = (1.0, 1.0, 0.0, 0.0);
    let mut t = 0.0;
    while t < 600.0 && s_in > 1e-6 {
        e_in += s_in; e_ex += s_ex;
        s_in *= 1.0 - lam * desk_reach(age_m + t) / LISTED_REACH;
        s_ex *= 1.0 - lam;
        t += 1.0;
    }
    e_in - e_ex
}
/// leasing.ts exclusivePays.
fn exclusive_pays(age_m: f64, months_to_let: f64, term_m: f64) -> bool { exclusive_gain_m(age_m, months_to_let) > (EXCLUSIVE_FEE - TENANT_REP_FEE) * term_m }

/// rivals.ts lineDrawFor: what the line covers of a cheque the account cannot.
pub(super) fn line_draw_for(s: &GameState, town: &Town, r: &Rival, need: f64) -> f64 {
    if r.cash.0 >= need { return 0.0; }
    let (aum, noi, land) = match (r.aum, r.markNoi, r.markLand) {
        (Some(a), Some(n), Some(l)) => (a.0, n.0, l.0),
        _ => town.read(s, |lp, recs, _| { let m = mark::mark_rival(s, lp, recs, r); (m.aum, m.noi, m.land_v) }),
    };
    let room = max(0.0, workout::line_room(s, r, aum, noi, land));
    max(0.0, min(room, need - r.cash.0))
}

/// rivals.ts tickAssetManagement. Gives back each deed's record as it read it, which nothing here moves.
pub fn tick_asset_management(s: &mut GameState, town: &Town, i: usize) -> Vec<Option<ParcelRecord>> {
    let read = manage(s, town, i);
    debug_assert!(read.iter().zip(&s.rivals[i].bbls).all(|(r, b)| format!("{r:?}") == format!("{:?}", town.rec(s, b))));
    read
}
fn manage(s: &mut GameState, town: &Town, i: usize) -> Vec<Option<ParcelRecord>> {
    if s.rivals[i].bbls.is_empty() { s.rivals[i].occ = None; return Vec::new(); }
    let bbls = s.rivals[i].bbls.clone();
    // each deed's record and what its own roll has let, shared out
    let st: &GameState = s;
    let read = town.read(st, |lp, recs, _| super::lanes::read(st, lp, recs, bbls.len(), 12, |_, recs, k| {
        let rec = recs(&bbls[k])?;
        let let_now = if built(&rec) { value::occupancy(&rec, &st.econ) } else { 0.0 };
        Some((rec, let_now))
    }));
    // the market's occupancy with no roll read (value.ts occupancy on an economy without the street's rolls)
    let (sr, fr) = (s.econ.streetRolls.take(), s.econ.flatRolls.take());
    let mut mkt = 0.0;
    for (rec, _) in read.iter().flatten() { if built(rec) { mkt += value::occupancy(rec, &s.econ); } }
    s.econ.streetRolls = sr; s.econ.flatRolls = fr;
    let (mut act, mut n, mut book_sf) = (0.0, 0.0, 0.0);
    for (rec, let_now) in read.iter().flatten() { if built(rec) { act += let_now; n += 1.0; book_sf += rec.bldgArea.0; } }
    if n == 0.0 { s.rivals[i].occ = None; return read.into_iter().map(|x| Some(x?.0)).collect(); }
    {
        let am = match &s.rivals[i].team { Some(t) => t.am.map(|v| v.0), None => Some(super::team::team_of(s, &s.rivals[i]).am) };
        let r = &mut s.rivals[i];
        r.mktOcc = Some(JsNum(mkt / n));
        r.occ = Some(JsNum(act / n));
        r.leaseW = Some(JsNum(match am { Some(am) => min(1.0, (am * ASSETS_PER_AM) / r.bbls.len() as f64), None => 1.0 }));
    }
    // a listing exclusive on space that has sat longer than the reach it buys is worth
    if s.econ.streetRolls.is_some() {
        let month = s.month.0;
        for bbl in &bbls {
            let Some(roll) = s.econ.streetRolls.as_ref().unwrap().get(bbl) else { continue };
            let legs: Vec<(&str, f64)> = ["office", "retail", "industrial"].iter().filter_map(|k| roll.vac.as_ref().and_then(|v| v.get(k)).map(|v| (*k, v.0))).collect();
            if legs.is_empty() { s.econ.streetRolls.as_mut().unwrap().get_mut(bbl).unwrap().broker = None; continue; }
            if roll.broker.is_some_and(|b| b) { continue; }
            let pays = legs.iter().any(|(k, since)| {
                let city = s.econ.cityVac.get(k).map_or(0.0, |v| v.0);
                exclusive_pays(month - since, econ::lease_up_months_of(&s.econ, k, 0.0, 0.0, city, false), T::get(T::LEASE_TERM_M, k).unwrap())
            });
            if pays { s.econ.streetRolls.as_mut().unwrap().get_mut(bbl).unwrap().broker = Some(true); }
        }
    }
    // the largest tenant lost this month
    {
        let mut big: Option<(String, String, f64, Option<EconStreetFailedItemWhy>, Option<f64>)> = None;
        let failed = s.econ.streetFailed.as_deref().unwrap_or(&[]);
        for f in failed.iter().rev() {
            if f.m.0 < s.month.0 { break; }
            // (the floor of the test below, before the deed is looked for)
            if f.sf.0 < 8000.0 || !bbls.contains(&f.bbl) { continue; }
            let Some(rec) = town.rec(s, &f.bbl) else { continue };
            let area = if rec.bldgArea.0.is_nan() { 0.0 } else { rec.bldgArea.0 };
            if f.sf.0 < max(8000.0, 0.2 * area) { continue; }
            if big.as_ref().is_none_or(|b| f.sf.0 > b.2) { big = Some((f.bbl.clone(), f.name.clone(), f.sf.0, f.why, f.whyId.map(|v| v.0))); }
        }
        if let Some((bbl, name, sf, why, why_id)) = big {
            let who = s.rivals[i].name.clone();
            let mv = TenantMove { m: s.month, kind: TenantMoveKind::Walk, sf: JsNum(round(sf)), who: who.clone(), bbl: None, to: None,
                pts: Some(JsNum(crate::jsnum::fixed(100.0 * sf / max(1.0, book_sf), 1))) };
            let tm = s.tenantMoves.get_or_insert_with(Vec::new);
            tm.push(mv);
            if tm.len() > 80 { tm.remove(0); }
            if econ::news_chance(s, &format!("tenant:{}", s.rivals[i].id), 0.35) {
                let addr = town.rec(s, &bbl).map_or_else(|| "one of their buildings".to_string(), |r| r.address.clone());
                let occ = s.rivals[i].occ.map_or(0.0, |v| v.0);
                let text = format!("{} {} {}, giving {} back {}k sf. Portfolio occupancy {}%.", name,
                    if why == Some(EconStreetFailedItemWhy::Left) { "is vacating" } else { "has gone dark at" }, addr, who,
                    crate::fmt::number_to_string(round(sf / 1000.0)), crate::fmt::to_fixed(max(0.0, occ) * 100.0, 0));
                s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Event, text, bbl: None, why: why_id.filter(|w| *w != 0.0 && !w.is_nan()).map(JsNum), lease: None });
            }
        }
    }
    // the capital plan's cheque, and the plant's wear
    if s.rivals[i].condIdx.is_none() { s.rivals[i].condIdx = Some(JsNum(0.72)); }
    let (mut wv, mut wear, mut kept, mut ceil, mut bill) = (0.0, 0.0, 0.0, 0.0, 0.0);
    // (each building's value, wear, plan bill, wear with the plan paid and best condition: shared out, added in the book's order)
    let st: &GameState = s;
    let plants = town.read(st, |lp, recs, _| super::lanes::read(st, lp, recs, read.len(), 6, |lp, _, k| {
        let rec = &read[k].as_ref()?.0;
        if !built(rec) { return None; }
        let w = super::leasedesk::cond_wear(rec, st.month.0);
        // billed on the plant, not the value (dev.ts replacementCost)
        Some((max(0.0, mark::mark_value(st, lp, &st.rivals[i], rec, false)), w, super::leasedesk::cap_plan_bill_mo(value::replacement_cost(rec, &st.econ), w, FUND_MULT),
            super::parts::maintained_wear(rec, w, st.month.0), rent::cond_ceiling(rec, st.month.0)))
    }));
    for (v, w, plan, held, top) in plants.into_iter().flatten() { bill += plan; wv += v; wear += v * w; kept += v * held; ceil += v * top; }
    if wv > 0.0 {
        wear /= wv; kept /= wv; ceil /= wv;
        let c = s.rivals[i].condIdx.unwrap().0 - wear;
        s.rivals[i].condIdx = Some(JsNum(c));
        let draw = if bill > 0.0 { line_draw_for(s, town, &s.rivals[i], bill) } else { 0.0 };
        if bill > 0.0 && s.rivals[i].cash.0 + draw >= bill {
            rivaldebt::draw_line(s, i, draw);
            let id = s.rivals[i].id.clone();
            super::streetmonth::note_rival_opex(s, &id, 0, bill);
            let r = &mut s.rivals[i];
            r.cash = JsNum(r.cash.0 - bill);
            r.capexYr = Some(JsNum(r.capexYr.map_or(0.0, |v| v.0) + bill));
            // funded: the book ages at its parts' rated lives (value.ts maintainedWear)
            r.condIdx = Some(JsNum(r.condIdx.unwrap().0 + (wear - kept)));
        }
        let r = &mut s.rivals[i];
        r.condIdx = Some(JsNum(max(0.20, min(ceil, r.condIdx.unwrap().0))));
    }
    if s.month.0 % 12.0 == 0.0 { s.rivals[i].capexYr = Some(JsNum(0.0)); }
    // finished repositionings
    if let Some(works) = s.rivals[i].works.clone() {
        for (bbl, w) in works.0.iter() {
            if s.month.0 < w.doneM.0 { continue; }
            s.rivals[i].works.as_mut().unwrap().remove(bbl);
            let Some(rec) = town.rec(s, bbl) else { continue };
            if !s.rivals[i].bbls.contains(bbl) { continue; }
            let q = min(rent::cond_ceiling(&rec, s.month.0), w.q.0);
            let g = cond_grade(q);
            let c0 = s.rivals[i].condIdx.map_or(0.72, |v| v.0);
            let entry = RivalCondEntry { grade: Condition::from_js(g).unwrap(), m: s.month, q: JsNum(q), c0: JsNum(c0) };
            s.rivals[i].cond.get_or_insert_with(JsMap::new).set(bbl, entry);
            let id = s.rivals[i].id.clone();
            firmops::log_firm(s, &id, FirmMove::Build, format!("Finished repositioning {}: now {g}", rec.address), Some(bbl), Some(w.cost.0));
        }
    }
    // each repositioned deed's grade as its plant stands
    if let Some(cond) = s.rivals[i].cond.clone() {
        // (nothing above moves what a record is read from: a deed of its own is the one read at the start)
        let own_recs: crate::fxhash::FxMap<&str, &ParcelRecord> = bbls.iter().zip(&read).filter_map(|(b, x)| Some((b.as_str(), &x.as_ref()?.0))).collect();
        for (bbl, own) in cond.0.iter() {
            let ceiling = match own_recs.get(bbl.as_str()) { Some(rec) => Some(rent::cond_ceiling(rec, s.month.0)), None => town.rec(s, bbl).map(|rec| rent::cond_ceiling(&rec, s.month.0)) };
            let Some(ceiling) = ceiling else { s.rivals[i].cond.as_mut().unwrap().remove(bbl); continue };
            let r = &s.rivals[i];
            let q = max(0.20, min(ceiling, own.q.0 + r.condIdx.map_or(own.c0.0, |v| v.0) - own.c0.0));
            let g = cond_grade(q);
            s.rivals[i].cond.as_mut().unwrap().get_mut(bbl).unwrap().grade = Condition::from_js(g).unwrap();
        }
    }
    read.into_iter().map(|x| Some(x?.0)).collect()
}

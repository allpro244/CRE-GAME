//! The firms' balloon workout, the pieces under rivals.ts `tickMaturities`:
//! workout.ts's desk tests and terms (`deskWillExtend`, `extensionFeePct`,
//! `extensionBumpPct`, `extensionMonths`), the paper's desk (`deskFor`), the
//! investors' well (`recallShare`, `recallable`, `callCapital`), the line's
//! room (`lineRoom`) and the growth a firm underwrites on what it holds
//! (plans.ts `heldGrowth`, `growthBelief`).

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsNum;
use super::dealview;
use super::firmbills;
use super::mark;
use super::mind;
use super::rivaldebt;
use super::rivalbook;
use super::tables as T;

fn lender_by_name<'a>(s: &'a GameState, name: &str) -> Option<&'a Lender> {
    s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == name)
}

/// workout.ts deskCondition: healthy and stretched, against the desk's own target.
pub fn desk_condition(l: &Lender) -> (bool, bool) {
    let rel = super::lenders::capital_ratio(l) / max(0.01, rivaldebt::target_capital(&l.name));
    (rel >= 0.7 && l.delinquent.0 < 0.06, rel >= 0.45)
}

/// Whether a lender gives a loan at its date more time: what it can carry and what the building earns decide it, not who asks.
pub fn desk_will_extend(s: &GameState, lender: &str, perf: Option<(f64, f64)>) -> bool {
    let Some(l) = lender_by_name(s, lender) else { return false };
    if let Some((noi, interest)) = perf { if !(noi >= interest) { return false; } }
    // a failed lender's receiver keeps a loan that pays as it is: it asks for nothing the loan does not say
    // https://archive.fdic.gov/view/fdic/9352/fdic_9352_DS1.pdf
    if l.failedM.is_some() { return perf.is_some(); }
    let (healthy, able) = desk_condition(l);
    match l.kind {
        LenderKind::Conduit => healthy,
        // a bank short of capital gives more time, not less: calling the loan in would book the loss
        // https://www.newyorkfed.org/medialibrary/media/research/staff_reports/sr1130.pdf
        LenderKind::Bank => true,
        // an insurer and a debt fund keep the loans they make: as long as they have the capital to carry one
        _ => able,
    }
}
/// Whether a loan extended `n` times may be extended again.
pub fn may_extend(n: Option<JsNum>) -> bool { n.map_or(0.0, |v| v.0) < T::EXTENSIONS_MAX }
/// (fee, rise in the rate, paydown) a lender asks for more time; a failed one's receiver asks for none.
pub fn ext_terms_of(s: &GameState, lender: &str) -> [f64; 3] {
    let l = lender_by_name(s, lender);
    if l.is_some_and(|l| l.failedM.is_some()) { [0.0; 3] } else { ext_terms(l) }
}
/// What an extension costs on a loan of this size: (fee, rise in the rate, paydown), the same for you, a firm and a
/// private owner. The paydown is paid in money or there is no extension; a fee the borrower cannot pay goes on the loan.
pub fn ext_due(s: &GameState, lender: &str, balance: f64) -> (f64, f64, f64) {
    let [fee, bump, down] = ext_terms_of(s, lender);
    (round(balance * fee), bump, round(balance * down))
}
/// WHETHER AN OWNER CAN COUNT ON MORE TIME from the lender it has, should no one lend it enough when its loan comes due: the test its
/// lender puts it to on the day (a building that covers its interest, the paydown in hand, no more than EXTENSIONS_MAX before). It is what an owner
/// falls back on, and in 2009 it is what most did: "prudent loan workouts are often in the best interest of both financial
/// institutions and borrowers" (the bank regulators, 30 October 2009), and banks still extend such loans
/// rather than book the loss (New York Fed Staff Report 1130). Owners here got it on the day and never saw it coming: a year ahead,
/// when no new lender would lend enough, they sold.
/// https://www.federalreserve.gov/newsevents/pressreleases/bcreg20091030a.htm https://www.newyorkfed.org/medialibrary/media/research/staff_reports/sr1130.pdf
pub fn counts_on_time(s: &GameState, lender: &str, noi: f64, balance: f64, rate_pct: f64, extensions: Option<JsNum>, money: f64) -> bool {
    may_extend(extensions) && money >= ext_due(s, lender, balance).2 && desk_will_extend(s, lender, Some((noi, balance * rate_pct / 100.0)))
}
/// A loan's rate up by `bump`, a floating one's over its index.
pub fn dearer(rate: &mut JsNum, spread: &mut Option<JsNum>, bump: f64) {
    rate.0 = crate::jsnum::fixed(rate.0 + bump, 2);
    if let Some(x) = spread { x.0 = crate::jsnum::fixed(x.0 + bump, 2); }
}

/// workout.ts extTerms: (fee, bump, paydown) for the desk's kind and condition.
pub fn ext_terms(l: Option<&Lender>) -> [f64; 3] {
    let kind = l.map_or("bank", |l| l.kind.as_str());
    let t = T::get(T::EXT_TERMS, kind).or_else(|| T::get(T::EXT_TERMS, "bank")).unwrap();
    let healthy = l.is_some_and(|l| desk_condition(l).0);
    let o = if healthy { 0 } else { 3 };
    [t[o], t[o + 1], t[o + 2]]
}
/// workout.ts extensionFeePct.
pub fn extension_fee_pct(s: &GameState, lender: &str) -> f64 {
    match lender_by_name(s, lender) { None => 0.02, Some(l) => ext_terms(Some(l))[0] }
}
/// workout.ts extensionBumpPct.
pub fn extension_bump_pct(s: &GameState, lender: &str) -> f64 { ext_terms(lender_by_name(s, lender))[1] }

/// rivalDebt.ts rowOn: the row on a deed, if it is this firm's.
pub fn row_on<'a>(s: &'a GameState, id: &str, bbl: &str) -> Option<&'a CityLoan> {
    s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.obligorId == id)
}

/// rivals.ts hash32 (FNV-1a over UTF-16 code units).
pub fn hash32(key: &str) -> u32 {
    let mut h: u32 = 2166136261;
    for c in key.encode_utf16() { h ^= c as u32; h = h.wrapping_mul(16777619); }
    h
}

/// rivals.ts deskFor: the desk holding the paper on one of a firm's buildings.
pub fn desk_for(s: &GameState, r: &Rival, bbl: &str) -> String {
    if let Some(row) = row_on(s, &r.id, bbl) { if row.heldBy.is_none() { return row.lender.clone(); } }
    let live: Vec<&Lender> = s.lenders.as_deref().unwrap_or(&[]).iter().filter(|l| l.failedM.is_none()).collect();
    if live.is_empty() { return T::CONSTRUCTION_LENDER.to_string(); }
    let books = live.iter().fold(0.0, |a, l| a + l.book.0);
    if books <= 0.0 { return live[0].name.clone(); }
    let mut t = ((hash32(&format!("{}@{}", r.id, bbl)) % 100_000) as f64 / 100_000.0) * books;
    for l in &live { t -= l.book.0; if t <= 0.0 { return l.name.clone(); } }
    live[live.len() - 1].name.clone()
}

/// rivals.ts recallShare: what the vehicle may recall of what it has paid out.
pub fn recall_share(s: &GameState, r: &Rival) -> f64 {
    let m = mind::mind_of(s, r);
    match T::get(T::CAPITAL_POOL, m.capital.as_str()).unwrap() {
        "principal" | "single" => 1.0,
        "deal" => 0.0,
        _ => {
            let h = &m.horizon;
            if h.get("kind").and_then(|v| v.as_str()) != Some("closed_end") { return 0.0; }
            let vintage = h.get("vintageM").and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
            let end = h.get("investEndM").and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
            let voted_off = r.fundEndM.is_some_and(|e| e.0 >= vintage);
            if s.month.0 < end && !voted_off { 1.0 } else { 0.0 }
        }
    }
}

/// rivals.ts recallable: what the investors could be asked for today, without asking.
pub fn recallable(s: &GameState, r: &Rival) -> f64 {
    let dist = r.distributed.map_or(0.0, |v| v.0);
    let recent = r.distRecent.map_or(0.0, |v| v.0);
    (r.uncalled.map_or(0.0, |v| v.0) + max(0.0, min(dist, recent)) * recall_share(s, r)).floor()
}

/// firmRecord.ts noteFlow: outside equity crossed the firm's account.
pub fn note_flow(s: &GameState, r: &mut Rival, v: f64, in_kind: bool) {
    if v == 0.0 { return; }
    if r.record.is_none() && r.failedM.is_some() { return; }
    if r.record.is_none() {
        let nav = if in_kind { rivalbook::nav_of(r) } else { rivalbook::raw_eq(r) - v };
        rivalbook::open_record(s, r, nav, false);
    }
    flow_on(r.record.as_mut().unwrap(), s.month, v, in_kind);
}
/// note_flow on the firm in its place, copied out only where its record has still to be opened.
pub fn note_flow_at(s: &mut GameState, i: usize, v: f64, in_kind: bool) {
    if v == 0.0 { return; }
    if let Some(rec) = s.rivals[i].record.as_mut() { return flow_on(rec, s.month, v, in_kind); }
    let mut r = s.rivals[i].clone();
    note_flow(s, &mut r, v, in_kind);
    s.rivals[i] = r;
}
fn flow_on(rec: &mut FirmRecord, month: JsNum, v: f64, in_kind: bool) {
    if rec.end.is_none() { if v > 0.0 { rec.fIn = JsNum(rec.fIn.0 + v); } else { rec.fOut = JsNum(rec.fOut.0 - v); } }
    let np = rec.np.map_or((rec.cf.len() / 2) as f64, |x| x.0) + 1.0;
    rec.np = Some(JsNum(np));
    rec.cf.push(month); rec.cf.push(JsNum(-v));
    if in_kind { let ik = rec.ik.get_or_insert_with(Vec::new); ik.push(month); ik.push(JsNum(-v)); }
}

/// rivals.ts callCapital: ring the investors; returns what arrived.
pub fn call_capital(s: &mut GameState, i: usize, want: f64) -> f64 {
    if want <= 0.0 { return 0.0; }
    let got = min(round(want), recallable(s, &s.rivals[i]));
    if got < 100_000.0 { return 0.0; }
    s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + got);
    note_flow_at(s, i, got, false);
    let r = &s.rivals[i];
    let unc = r.uncalled.map_or(0.0, |v| v.0);
    let from_uncalled = min(got, unc);
    if from_uncalled > 0.0 {
        s.rivals[i].uncalled = Some(JsNum(round(unc - from_uncalled)));
    }
    let rest = got - from_uncalled;
    if rest > 0.0 {
        let r = &mut s.rivals[i];
        r.distributed = Some(JsNum(round(r.distributed.map_or(0.0, |v| v.0) - rest)));
        r.distRecent = Some(JsNum(max(0.0, round(r.distRecent.map_or(0.0, |v| v.0) - rest))));
    }
    got
}

/// rivals.ts lineRoomNow (lineRoom's memo is pure: memo-purity.mjs works every hit out again).
pub fn line_room(s: &GameState, r: &Rival, aum: f64, noi_yr: f64, land_v: f64) -> f64 {
    line_room_with_rows(s, r, aum, noi_yr, land_v, None)
}

pub(super) fn line_room_with_rows(s: &GameState, r: &Rival, aum: f64, noi_yr: f64, land_v: f64, rows: Option<&[&CityLoan]>) -> f64 {
    let ceiling = mind::mind_of(s, r).ltvMax.0;
    let wip = mark::wip_of(s, r);
    let gav = aum + max(0.0, r.cash.0 - r.lineBal.map_or(0.0, |v| v.0));
    let aum = max(0.0, aum - wip);
    let land_v = max(0.0, land_v - wip);
    let covenant = round(min(ceiling * aum, T::LOC_LTV * gav));
    let income = max(0.0, aum - land_v);
    let market = dealview::street_refi_proceeds(s, income, noi_yr, ceiling, None, None).principal
        + if land_v > 0.0 { dealview::street_refi_proceeds(s, land_v, 0.0, ceiling, None, None).principal } else { 0.0 };
    let own;
    let rows = match rows { Some(_) => rows, None => { own = firmbills::rows_of(s, &r.id); Some(&own[..]) } };
    let bank_room = match firmbills::line_bank(s, r, rows) { Some(b) => max(0.0, rivaldebt::desk_room_with_rows(s, b, &r.id, false, rows)), None => 0.0 };
    min(min(min(covenant, market) - r.debt.0, bank_room), super::fundlimits::firm_line_room(r))
}

/// forecastRecord.ts forecastLambda.
pub fn forecast_lambda(r: &Rival, k: &str) -> f64 {
    let Some(t) = r.fc.as_ref().and_then(|f| f.e.get(k)) else { return 1.0 };
    if !(t.2 .0 > 0.0) { return 1.0; }
    let mse_st = t.1 .0 / t.2 .0;
    let post = (T::FORECAST_PRIOR_N * mse_st + t.0 .0) / (T::FORECAST_PRIOR_N + t.2 .0);
    let den = post + mse_st;
    if den > 0.0 && den.is_finite() { 2.0 * mse_st / den } else { 1.0 }
}

/// plans.ts growthBelief.
pub fn growth_belief(s: &GameState, r: &Rival, m: &FirmMind, k: &str, loc_g: f64) -> f64 {
    let e = &s.econ;
    let cls = dealview::class_growth(e, k);
    let mut b = cls + loc_g;
    if m.outlook.extrapolation.0 != 0.0 {
        let (g, dev) = super::beliefs::belief_of(s, Some(&r.id), k);
        b += forecast_lambda(r, k) * mind::own_tilt(m, g, dev, cls);
    }
    b += m.outlook.optimism.0 * T::FORECAST_SD_G;
    bounded(e, k, b)
}
/// A belief held to what rents have done, and to what still pays for a new building.
fn bounded(e: &Econ, k: &str, b: f64) -> f64 {
    let b = max(-0.06, min(0.06, b));
    dealview::room_to_build(e, k).map_or(b, |room| min(b, T::GROWTH_DECAY * room))
}

/// plans.ts heldGrowth.
pub fn held_growth(s: &GameState, r: &Rival, rec: &ParcelRecord, yield_now: f64) -> f64 { growth_held(s, rec, yield_now, &|k, loc| growth_belief(s, r, &mind::mind_of(s, r), k, loc)) }
/// The same for a private owner, who has no forecast of its own and expects what the town does (dealview.rs `class_growth`).
pub fn owners_growth(s: &GameState, rec: &ParcelRecord, yield_now: f64) -> f64 { growth_held(s, rec, yield_now, &|k, loc| bounded(&s.econ, k, dealview::class_growth(&s.econ, k) + loc)) }
fn growth_held(s: &GameState, rec: &ParcelRecord, yield_now: f64, belief: &dyn Fn(&str, f64) -> f64) -> f64 {
    let g_base = dealview::underwritten_growth_pct(&s.econ) / 100.0;
    if rec.class == AssetClass::Land || rec.class == AssetClass::House { return g_base; }
    let k = rec.class.as_str();
    let y0 = max(0.01, yield_now);
    g_base + (y0 / (y0 + T::GROWTH_DECAY)) * belief(k, dealview::loc_risk_premium(&s.econ, rec, k).1)
}
/// WHETHER EXTRA DEBT PAYS at a renewal, for a firm and a private owner alike: what the building yields and is expected to
/// grow, over the loan's rate, for as long as the loan runs, against what the extra costs to borrow.
pub fn debt_pays(yield_now: f64, growth: f64, rate_pct: f64, take: f64, term_y: f64, cost: f64) -> bool {
    let spread = yield_now + growth - rate_pct / 100.0;
    spread > 0.0 && spread * take * term_y > cost
}

//! THE STREET'S FIRMS LIVE A MONTH (streetRolls.ts `tickStreetRolls`, with
//! `marketView`, `tickFirms`, `premises`, `renewInPlace`, `staffMonth`,
//! `noteDemand`, `industryMap`; why.ts `whyTenantBooks`; economy.ts
//! `whyFirmDark` and `whyFirmLoss`; history.ts
//! `noteTenantMove`; tenantMarket.ts `movedLine`): each firm's staff and books,
//! the ones that fail or leave, renewals and moves, new firms forming into the
//! town's gap, the brokers' tours and the landlords' contests, and every
//! landlord's review of its ask, the player's included.
//!
//! The opening's fill (`growOpeningStreet`, streetRolls.ts's module flags
//! `growing` and `openingRef`) runs this month with OPENING set (creation/
//! street_open.rs, while the town is founded); in the month it is unset.
//!
//! THE COMMISSIONS A FIRM PAYS (rivalLedger.ts `noteRivalOpex`) are held beside
//! the state, as the TypeScript holds them, until the firm's month takes them
//! (`take_rival_opex`).
#![allow(non_snake_case)]

use std::cell::{Cell, OnceCell, RefCell};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, OnceLock};
use crate::fmath::{exp, log};
use super::pows::pow;
use crate::fmt::{number_to_string, to_fixed, to_locale_string};
use crate::jsnum::{fixed, max, min, round};
use crate::state::{JsMap, JsNum};
use crate::state::types::*;
use super::draws::{self, Names};
use super::forecasts::{note_let, Let};
use super::leasedesk::RenewalCase;
use super::leasereads as lr;
use super::locctx::{self, LocCtx, NumMap};
use super::street;
use super::tables as T;
use super::tenantmkt::{self as tm, DealSide};
use super::why::{pct, why, Ev};
use super::{econ, flats, heldviews, holding, lanes, lots, rent, tenant, trades, value, why_econ};

type P = JsMap<ParcelRecord>;
const COMM: [&str; 3] = ["office", "retail", "industrial"];
fn ki(k: &str) -> usize { match k { "office" => 0, "retail" => 1, _ => 2 } }
fn comm_ix(k: &str) -> Option<usize> { match k { "office" => Some(0), "retail" => Some(1), "industrial" => Some(2), _ => None } }
/// `comm_ix` of the use a firm holds its space for
fn leg_of(t: &Tenant) -> Option<usize> { match t.r#use { None | Some(TenantUse::Office) => Some(0), Some(TenantUse::Retail) => Some(1), Some(TenantUse::Industrial) => Some(2), Some(TenantUse::Multifamily) => None } }
const SEARCH_M: [f64; 3] = [6.0, 4.0, 3.0];
const PATIENCE_M: [f64; 3] = [15.0, 10.0, 9.0];
const HOLDOVER_M: f64 = 6.0;
const SHED_MOVE: f64 = 0.3;
const FORM_M: [f64; 3] = [9.0, 6.0, 6.0];
/// BIGGER TENANTS TAKE BETTER BUILDINGS: how far a company's size in its trade goes with what it spends a foot on rent in its trade (a correlation).
/// In Orlando, leases in the best buildings averaged 8,784 sf against 3,596 in Class B, 2.4 times (Avison Young, 2025). At this, tenants of the best
/// quarter of offices average 1.8 times those of the lower half. Weak: one city, one broker. A shop's size says nothing of what it pays a foot.
const SIZE_PLACE: [f64; 2] = [0.4, 0.0];

thread_local! {
    /// streetRolls.ts `growing` / `openingRef`: set only while the opening street is grown (creation/street_open.rs,
    /// `with_opening`), with each class's reference demand; None in every month of the game.
    static OPENING: std::cell::Cell<Option<[Option<f64>; 3]>> = const { std::cell::Cell::new(None) };
    /// leasing.ts NAMES_IN_USE through the opening: TypeScript keys the names in use on the economy object, which the
    /// opening's months share, so the set built at the opening's first draw is kept (with every name it has taken)
    /// through all of them; a month of the game builds its own.
    static OPENING_STOOD: std::cell::Cell<[bool; 3]> = const { std::cell::Cell::new([false; 3]) };
    static OPENING_NAMES: std::cell::RefCell<Option<Names>> = const { std::cell::RefCell::new(None) };
}
/// The opening street is grown for this much more floor than its space market says is held: some of its firms are still looking
pub const OPENING_GROW: f64 = 1.03;
/// streetRolls.ts `growing` (tickFirms' `opening`): the opening street is being grown.
pub fn opening() -> bool { OPENING.with(|o| o.get().is_some()) }
fn opening_ref(k: usize) -> Option<f64> { OPENING.with(|o| o.get().and_then(|r| r[k])) }
/// Runs `f` with the opening street growing (each class's reference demand, or None), and the flag unset after.
pub fn with_opening<T>(refs: [Option<f64>; 3], f: impl FnOnce() -> T) -> T {
    OPENING.with(|o| o.set(Some(refs)));
    OPENING_STOOD.with(|o| o.set([false; 3]));
    OPENING_NAMES.with(|n| *n.borrow_mut() = Some(Names::default()));
    let out = f();
    OPENING.with(|o| o.set(None));
    OPENING_NAMES.with(|n| *n.borrow_mut() = None);
    out
}
const REQ_FIT: [f64; 3] = [0.8, 0.5, 0.5];
const FIT_W: f64 = 12.0;
const CATCHMENT: f64 = 0.5;
const SHORTLIST: usize = 6;
const RENEWAL_SELF_FEE: f64 = 0.02;
const EXCLUSIVE_FEE: f64 = 0.06;
const TENANT_REP_FEE: f64 = 0.04;
const N_BANDS: f64 = T::N_BANDS;
const DEMAND_NOTE_MOVE: f64 = 0.02;
const DEMAND_NOTE_YEAR: f64 = 0.005;
fn class_name(k: &str) -> &'static str { match k { "office" => "Office", "retail" => "Shop", _ => "Industrial" } }

fn ord(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }
/// JavaScript truthiness of a number
fn truthy(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
fn as_enum<E: serde::de::DeserializeOwned>(k: &str) -> E { serde_json::from_value(serde_json::Value::String(k.into())).expect("enum name") }
fn band_of(sc: f64) -> f64 { max(0.0, min(N_BANDS - 1.0, (sc / 10.0).floor())) }
fn mget(m: &Option<JsMap<JsNum>>, k: &str) -> Option<f64> { m.as_ref().and_then(|x| x.get(k)).map(|v| v.0) }
/// an index into a typed column: an integer in range, else absent (JavaScript reads undefined)
fn idx(i: Option<f64>) -> Option<usize> { i.filter(|v| *v >= 0.0 && v.fract() == 0.0).map(|v| v as usize) }
fn key(f: f64) -> u64 { (f + 0.0).to_bits() }

// ------------------------------------------------------------------ the commissions, on the state
/// rivalLedger.ts noteRivalOpex (GameState.rivalOpex): `which` 0 capex, 1 leasing
pub fn note_rival_opex(s: &mut GameState, id: &str, which: usize, amt: f64) {
    if !(amt > 0.0) { return; }
    let book = s.rivalOpex.get_or_insert_with(JsMap::new);
    if book.get(id).is_none() { book.set(id, GameStateRivalOpexEntry { capex: JsNum(0.0), leasing: JsNum(0.0) }); }
    let o = book.get_mut(id).unwrap();
    if which == 0 { o.capex = JsNum(o.capex.0 + amt); } else { o.leasing = JsNum(o.leasing.0 + amt); }
}
/// rivalLedger.ts takeRivalOpex: [capex, leasing]
pub fn take_rival_opex(s: &mut GameState, id: &str) -> [f64; 2] {
    let Some(o) = s.rivalOpex.as_ref().and_then(|b| b.get(id)).cloned() else { return [0.0, 0.0] };
    let book = s.rivalOpex.as_mut().unwrap();
    book.remove(id);
    if book.0.is_empty() { s.rivalOpex = None; }
    [o.capex.0, o.leasing.0]
}

// ------------------------------------------------------------------ small rules
/// industryMap: each firm's industry as the city's books hold it
pub fn industry_map(s: &GameState) -> NumMap<f64> {
    let mut out = NumMap::default();
    let Some(E) = s.economy.as_ref() else { return out };
    let n = E.L.slot.n.0 as usize;
    let (id, ind) = (&E.f.id, &E.f.ind);
    out.reserve(n);
    for k in 0..n {
        if k >= id.len() { continue; }
        let x = id.get(k);
        if x >= 0.0 { out.insert(key(x), if k < ind.len() { ind.get(k) } else { f64::NAN }); }
    }
    out
}
/// Each named firm's row on the town's books, by its id
pub(super) fn row_map(s: &GameState) -> NumMap<usize> {
    let mut out = NumMap::default();
    let Some(E) = s.economy.as_ref() else { return out };
    for n in 0..E.L.slot.n.0 as usize { let x = E.f.id.get(n); if x >= 0.0 { out.insert(key(x), n); } }
    out
}
pub(super) fn row_in(s: &GameState, rows: &NumMap<usize>, t: &Tenant) -> Option<tenant::Row> {
    super::economy::row_at(s.economy.as_ref()?, *rows.get(&key(t.fid?.0))?)
}
/// sfHead: feet a head of this industry takes on this floor
pub(super) fn sf_head(i: usize, k: &str) -> f64 { T::get(T::SF_PER_JOB, k).unwrap_or(f64::NAN) * tm::sf_mix(Some(i as f64), k) }
/// industries.ts floorOf
fn floor_of(i: usize) -> &'static str {
    let sp = T::INDUSTRY_SPACE[i];
    if sp == "retail" { "retail" } else if sp.starts_with("industrial") { "industrial" } else { "office" }
}
/// firmNeed: the floor it signed for, moved by its staff since
fn firm_need(s: &mut GameState, t: &mut Tenant, ind: &NumMap<f64>) -> f64 {
    street::ensure_firm_in(s, t, Some(ind));
    let k = street::use_of(t);
    street::firm_hc(t) * street::lvl_now(&mut s.econ, k) * ord(t.spw, 1.0)
}
fn firm_need_now(s: &mut GameState, t: &mut Tenant, ind: &NumMap<f64>) -> f64 {
    street::ensure_firm_in(s, t, Some(ind));
    let k = street::use_of(t);
    street::firm_hc(t) * street::lvl_now(&mut s.econ, k) * street::rent_spw(&mut s.econ, k)
}

/// A SAVE COUNTED AT OTHER FEET A WORKER: its discount stores were let at 800 feet for each, and the same floor is the work of half as many
/// again at 530 (gen-industries.py). What they were first counted with is put in the new feet, once, so that no store is over its trade's work for it: the trade
/// keeps the floor it has, and what is past its due goes to the others as its stores leave.
fn recount_stores(s: &mut GameState) {
    let Some(i) = T::INDUSTRY_IDS.iter().position(|x| *x == "genmerch") else { return };
    let now = T::INDUSTRY_SF_PER_WORKER[i];
    let was = s.econ.storeSf.replace(JsNum(now)).map_or(if s.econ.islandHeld0.is_some() { 800.0 } else { now }, |x| x.0);
    if was == now { return; }
    if let Some(x) = s.econ.islandHeld0.as_mut().and_then(|v| v.get_mut(i)) { x.0 = fixed(x.0 * was / now, 4); }
}
/// A SAVE FROM BEFORE A TRADE WAS DUE FLOOR BY ITS JOBS holds firms of trades it never asked for: a trade with no firm on
/// the first day was wanted at nothing for ever, and firms came all the same. Their first count is what they hold now, so
/// the streets' whole floor is shared out and no firm is over its trade's work for want of a count.
fn count_unasked(s: &mut GameState, tg: &mut [f64], named: &[Vec<f64>; 3]) {
    let emp: Vec<f64> = s.econ.eco.as_ref().and_then(|e| e.emp.as_ref()).map_or(Vec::new(), |v| v.iter().map(|x| x.0).collect());
    for (i, t) in tg.iter_mut().enumerate() {
        let tot = named[0][i] + named[1][i] + named[2][i];
        if *t > 0.0 || !(tot > 0.0) || !emp.get(i).is_some_and(|e| *e > 0.0) { continue; }
        let share = min(1.0, tot / emp[i]);
        *t = emp[i] * share;
        if let Some(x) = s.economy.as_mut().and_then(|e| e.sigma.as_mut()).and_then(|v| v.get_mut(i)) { *x = JsNum(share); }
        if let Some(x) = s.econ.islandHeld0.as_mut().and_then(|v| v.get_mut(i)) { *x = JsNum(1.0); }
    }
}

/// staffMonth: one month of a firm's headcount
pub(super) fn staff_month(s: &GameState, t: &mut Tenant, k: &str, c: Option<f64>, ind_of: &NumMap<f64>, grows: bool) -> f64 {
    let e = &s.econ;
    let ind = t.ind.map(|v| v.0).or_else(|| t.fid.and_then(|f| ind_of.get(&key(f.0)).copied()));
    let i_emp = idx(ind).and_then(|i| e.eco.as_ref().and_then(|x| x.emp.as_ref()).and_then(|v| v.get(i)).map(|v| v.0));
    let known = i_emp.is_some_and(|v| v > 0.0);
    let emp = if known { i_emp.unwrap() } else { 1.0 };
    let prev = if known { ord(t.empInd, emp) } else { 1.0 };
    if known { t.empInd = Some(JsNum(emp)); }
    let mut catch_r = 1.0;
    if k == "retail" { if let Some(c) = c.filter(|c| *c > 0.0) {
        if let Some(tc) = t.catch.map(|v| v.0).filter(|v| *v > 0.0) { catch_r = pow(c / tc, CATCHMENT); }
        t.catch = Some(JsNum(c));
    } }
    let z_now = t.fin.as_ref().and_then(|f| f.z).map_or(0.0, |v| v.0);
    let dz = z_now - ord(t.zSeen, z_now);
    // Where they last, a company's staff follow its good and bad years in full: the paper FIRM_Z_RHO comes from measures the staff
    // themselves. (`dz` is what the staff move by over 0.7, the part of it that every other tenant's follow.)
    let dz = if tenant::years_last(t, grows) { dz / 0.7 } else { dz };
    t.zSeen = Some(JsNum(z_now));
    let r = emp / max(1e-6, prev);
    let over = if ind.is_some() { max(1.0, idx(ind).and_then(|i| e.islandFill.as_ref().and_then(|v| v.get(i))).map_or(1.0, |v| v.0)) } else { 1.0 };
    let shed = if over > 1.0 && comm_ix(k).is_some() { pow(over, -1.0 / FORM_M[ki(k)]) } else { 1.0 };
    let fz = exp(0.7 * (dz - mget(&e.dzBar, t.sector.as_str()).unwrap_or(0.0)));
    t.staff = Some(JsNum(max(0.05, min(60.0, ord(t.staff, 1.0) * r.sqrt() * shed * catch_r * fz))));
    if let Some(f) = t.fin.as_mut() { f.staffZ = Some(JsNum(ord(f.staffZ, 1.0) * fz)); }
    dz
}

/// tenantMarket.ts fmtPct
fn fmt_pct(x: f64) -> String { format!("{}{}%", if x >= 0.0 { "+" } else { "−" }, number_to_string(round(x * 100.0).abs())) }
/// tenantMarket.ts movedLine
fn moved_line(to: &str, rent_ch: f64, dl_old: f64, dl_new: f64, dw_old: f64, dw_new: f64) -> String {
    let mut parts = vec![format!("moved to {to}")];
    if rent_ch.is_finite() { parts.push(format!("rent {}", fmt_pct(rent_ch))); }
    let (dl, dw) = (dl_old - dl_new, dw_old - dw_new);
    if dl.is_finite() && dl.abs() >= 100.0 { parts.push(format!("{} m {} clients", number_to_string(round(dl.abs() / 50.0) * 50.0), if dl > 0.0 { "closer to" } else { "further from" })); }
    else if dw.is_finite() && dw.abs() >= 100.0 { parts.push(format!("{} m {} its staff", number_to_string(round(dw.abs() / 50.0) * 50.0), if dw > 0.0 { "closer to" } else { "further from" })); }
    parts.join(" · ")
}
/// history.ts noteTenantMove
fn note_tenant_move(s: &mut GameState, sf: f64, who: &str, bbl: &str, to: &str) {
    let m = s.month;
    let v = s.tenantMoves.get_or_insert_with(Vec::new);
    v.push(TenantMove { m, kind: TenantMoveKind::Leave, sf: JsNum(sf), who: who.into(), bbl: Some(bbl.into()), to: Some(to.into()), pts: None });
    if v.len() > 80 { v.remove(0); }
}

// ------------------------------------------------------------------ why
pub(super) fn why_firm_loss(s: &GameState, fid: f64) -> Option<f64> {
    let v = s.economy.as_ref()?.lkLoss.as_ref()?.get(&number_to_string(fid))?;
    if v.m.0 >= s.month.0 - 24.0 && v.share.0 >= 0.05 { Some(v.id.0) } else { None }
}
fn first_cause_of(s: &mut GameState, sector: &str, fid: Option<f64>, ind: Option<f64>) -> f64 {
    if let Some(l) = fid.and_then(|f| why_firm_loss(s, f)) { return l; }
    let i = econ::industry_of_firm(s, fid, ind);
    if let Some(i) = idx(i) { if let Some(w) = why_econ::why_industry(s, i) { return w; } }
    why_econ::why_trade(s, sector)
}
/// why.ts whyTenantBooks
pub(super) fn why_tenant_books(s: &mut GameState, t: &Tenant) -> f64 {
    let f = t.fin.as_ref().expect("a firm's books");
    let sales = if truthy(f.revRef) && f.rev0.0 > 0.0 { f.revRef.unwrap().0 / f.rev0.0 - 1.0 } else { 0.0 };
    let (cover, liq) = (f.cover.0, f.liqM.0);
    // cover is 99 for a tenant with no interest to pay (tenant.rs tick_tenant_fin)
    let paid = if cover == 99.0 { "no interest to pay".to_string() } else if cover < 0.0 { "an operating loss".to_string() } else { format!("operating profit {}x its interest", to_fixed(cover, 1)) };
    let mut ev = Ev::new("tenant.books", format!("{} · sales {} since signing · {paid} · {} months of cash", t.name, pct(sales), to_fixed(liq, 1)));
    ev.a = Some(WhyEventA::Tenant); ev.name = Some(t.name.clone());
    ev.n = Some(nums(&[("sales", sales), ("cover", cover), ("cashMonths", liq)]));
    let c = first_cause_of(s, t.sector.as_str(), t.fid.map(|v| v.0), t.ind.map(|v| v.0));
    why(s, ev, &[Some(c)])
}
/// economy.ts whyFirmDark
fn why_firm_dark(s: &mut GameState, t: &Tenant, bbl: &str) -> f64 {
    let mut ev = Ev::new("tenant.dark", format!("{} closed · {}k sf", t.name, to_fixed(t.sf.0 / 1000.0, 1)));
    ev.a = Some(WhyEventA::Firm); ev.name = Some(t.name.clone()); ev.bbl = Some(bbl.into());
    ev.n = Some(nums(&[("sf", t.sf.0), ("rentYr", round(t.rentPsf.0 * t.sf.0))]));
    let c = why_tenant_books(s, t);
    why(s, ev, &[Some(c)])
}
fn nums(pairs: &[(&str, f64)]) -> JsMap<JsNum> { let mut m = JsMap::new(); for (k, v) in pairs { m.set(k, JsNum(*v)); } m }

/// noteDemand: a class's demand moved; true when it wrote
fn note_demand(s: &mut GameState, k: &str, sf: f64, heads: &[f64], mover: Option<&(String, f64)>) -> bool {
    let m = s.month.0;
    let n_ind = T::INDUSTRY_IDS.len();
    let fresh = |s: &mut GameState| {
        let ind: Vec<JsNum> = heads.iter().map(|v| JsNum(fixed(*v, 1))).collect();
        s.econ.demandNote.get_or_insert_with(JsMap::new).set(k, EconDemandNoteEntry { m: JsNum(m), sf: JsNum(round(sf)), ind });
        true
    };
    let note = s.econ.demandNote.get_or_insert_with(JsMap::new).get(k).cloned();
    let Some(note) = note.filter(|n| n.ind.len() == n_ind) else { return fresh(s) };
    let ch = sf / max(1.0, note.sf.0) - 1.0;
    if !(ch.abs() >= DEMAND_NOTE_MOVE || (m - note.m.0 >= 12.0 && ch.abs() >= DEMAND_NOTE_YEAR)) { return false; }
    let mut d_ind: Vec<(usize, f64)> = heads.iter().enumerate().map(|(i, v)| (i, v - note.ind.get(i).map_or(0.0, |x| x.0))).filter(|x| x.1.abs() >= 1.0).collect();
    d_ind.sort_by(|a, b| { let d = b.1.abs() - a.1.abs(); if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
    d_ind.truncate(3);
    let sg = |x: f64| format!("{}{}", if x >= 0.0 { "+" } else { "−" }, to_locale_string(round(x).abs()));
    let d_sf = sf - note.sf.0;
    let mut parts: Vec<String> = Vec::new();
    if let Some((name, d)) = mover { if d.abs() >= 1.0 { parts.push(format!("{name} {} staff", sg(*d))); } }
    if !d_ind.is_empty() { parts.push(d_ind.iter().map(|(i, d)| format!("{} {}", T::INDUSTRY_LABELS[*i].to_lowercase(), sg(*d))).collect::<Vec<_>>().join(", ")); }
    let mut n = nums(&[("sf", round(sf)), ("dSf", round(d_sf)), ("pct", fixed(ch * 100.0, 2)), ("months", m - note.m.0)]);
    if let Some((_, d)) = mover { n.set("moverHeads", JsNum(round(*d))); }
    let text = format!("{} demand {}k sf ({}{}%) in {} month{}{}", class_name(k), sg(d_sf / 1000.0), if ch >= 0.0 { "+" } else { "−" }, to_fixed((ch * 100.0).abs(), 1),
        number_to_string(m - note.m.0), if m - note.m.0 == 1.0 { "" } else { "s" }, if parts.is_empty() { String::new() } else { format!(": {}", parts.join(" · ")) });
    let mut ev = Ev::new("demand.class", text);
    ev.a = Some(WhyEventA::City); ev.aid = Some(k.into()); ev.name = Some(format!("{} demand", class_name(k))); ev.n = Some(n);
    let causes: Vec<Option<f64>> = d_ind.iter().take(2).map(|(i, _)| why_econ::why_industry(s, *i)).collect();
    why(s, ev, &causes);
    fresh(s)
}

// ------------------------------------------------------------------ the street as a firm shopping it sees it (marketView)
struct Bld {
    rec: Arc<ParcelRecord>, cond: &'static str, cond_idx: f64, stressed: bool, pos: Option<[f64; 2]>,
    /// its owner, the last firm listing it, and how hard that firm works its leasing
    owner: Option<usize>, care: f64,
    /// by use: its rentable feet, and where it has any its market rent and its score
    sf: [f64; 3], mkt: [f64; 3], sc: [f64; 3],
    /// by use, where firms have their own budgets: its market rent without the market's mark on its quality (`place_of`)
    place: [f64; 3],
    /// minLettableSf by use
    min: [f64; 3],
    /// its catchment, and what the shops' location is worth, where the town's are known (no catchment moves while a view lives)
    catch: Option<f64>, loc: Option<f64>,
}
impl Bld {
    fn mkt(&self, k: usize) -> f64 { self.mkt[k] }
    fn sc(&self, k: usize) -> f64 { self.sc[k] }
    fn cap(&self, k: usize) -> f64 { if self.has(k) { self.sf[k] } else { 0.0 } }
    fn has(&self, k: usize) -> bool { self.sf[k] > 0.0 }
}
/// One of the player's legs on the tour book
struct PCand { bbl: String, avail: f64, floor: f64, sc: f64, mkt: f64, place: f64, foot: Option<f64>, post: f64, load: f64, let_share: f64, pos: Option<[f64; 2]>, book: Option<LandlordAsk>, care: f64 }
/// One suite on a firm's shortlist (tenantMarket.ts Option)
#[derive(Clone, Copy)]
struct Opt {
    /// its place on the rolls, or on the player's list of legs (`player`)
    at: usize,
    take: f64, mkt: f64, ff: f64, ask: f64, post: f64, res: f64, worth: f64, sales: f64, want: f64, mv: f64, joint: f64, u: f64, d_link: f64, d_work: f64,
    stay: bool, player: bool, parts: Option<[f64; 5]>,
}
impl Opt {
    fn side(&self) -> DealSide { DealSide { post: self.post, joint: self.joint, res: self.res } }
    /// This one, for a firm weighing it against the `feet` it is in: what each leaves it in dollars, less the sales it would lose on less floor
    /// than it makes them on now, or than it needs if that is less (`tight_psf`). By the foot, a shop's whole year spread over fewer feet, half
    /// the room looked twice as good, and of the shops that moved 7 in 10 squeezed into under 0.8 of the room they need.
    fn over(&self, feet: f64) -> DealSide {
        if opening() { return self.side(); }
        let by = self.take / max(1.0, feet);
        DealSide { post: self.post, joint: (self.joint - tight_psf(self.sales, self.take, min(self.want, feet))) * by, res: self.post - (self.post - self.res) * by }
    }
}
/// What of a place's worth, $ a foot, is a shop's sales counted whole on `take` feet when it needs `need` for them
fn tight_psf(sales: f64, take: f64, need: f64) -> f64 { sales * max(0.0, 1.0 - take / max(1.0, need)) }
/// What of a place's worth, $ a foot, a firm makes on its whole floor: all of a shop's, whose worth is what its sales leave over the feet it takes; none
/// of an office's, which is the foot's own
fn sales_of(ks: &str, worth: f64) -> f64 { if tm::own_budgets(ks) { max(0.0, worth) } else { 0.0 } }
fn sides(o: Option<&Opt>) -> Option<DealSide> { o.map(|x| x.side()) }

struct View<'p> {
    p: &'p P,
    snap: lots::TownSnap,
    market: Option<crate::land::market::Market>,
    m: f64,
    rolls: Vec<String>,
    /// each roll's building by its place (the rolls keep theirs while a view lives), read once
    at: Vec<OnceLock<Option<Bld>>>,
    /// each roll's owner, the last firm listing it, as the view was made: for the buildings not read then
    lords: Vec<Option<usize>>,
    /// expenseLoadPsf by use and roll, worked out at its first read
    load: [Vec<Cell<Option<f64>>>; 3],
    /// the value each is assessed at (one number, whichever use's load asks), with its roll's change count when read
    assessed: Vec<Cell<(u32, f64)>>,
    foot_tot: f64,
    catch_mean: f64, loc_mean: f64,
    ctx: LocCtx,
    mtl: [Cell<Option<f64>>; 3],
    typ: [Cell<Option<f64>>; 3],
    going: [Cell<Option<f64>>; 3],
    typ_cap: [Cell<Option<f64>>; 3],
    asking: [Cell<Option<Option<f64>>>; 3],
    places: [OnceCell<Places>; 3],
    offices: OnceCell<(f64, f64)>,
    by_use: [OnceCell<Vec<usize>>; 3],
    /// shop's reading of the rolls by use
    look: [RefCell<Looks>; 3],
    floor: Vec<Cell<Floor>>,
    /// the month's own view (tick_firms): every change to a roll goes through roll_mut, book_mut or firm_mut while it
    /// lives, so what is read of a roll may stand until its count moves
    keep: bool,
    player: [Vec<PCand>; 3],
}
/// A roll's floor by use: what its firms hold, and what is being made ready. `v` is the roll's count of floor moves it
/// was read at (0: never).
#[derive(Clone, Copy, Default)]
struct Floor { v: u32, held: [f64; 3], wait: [f64; 3] }
impl Floor {
    fn read(r: &StreetRoll, m: f64) -> Floor {
        let mut f = Floor::default();
        for t in &r.t { if let Some(k) = leg_of(t) { f.held[k] += t.sf.0; } }
        for x in r.ready.iter().flatten() { if x.readyM.0 > m { if let Some(k) = comm_ix(x.r#use.as_str()) { f.wait[k] += x.sf.0; } } }
        f
    }
    fn bits(&self) -> [[u64; 3]; 2] { [self.held, self.wait].map(|x| x.map(f64::to_bits)) }
}
/// The rolls as shop reads them for one use: a Look at each, by its place, and in their order the ones with room to
/// let, up to date with the first `seen` floor moves of the month (None: not listed yet).
#[derive(Default)]
struct Looks { at: Vec<Look>, open: Vec<usize>, seen: Option<usize> }
/// One building's space of one use as a broker weighs it, whichever firm is looking: `v` the roll's change count it was
/// read at (0: never). Every number is a function of the roll, the building and the month, so while the count stands it
/// is the number shop would work out again (checked in debug builds).
#[derive(Clone, Copy)]
struct Look { v: u32, avail: f64, floor: f64, sc: f64, care: f64, root: f64, let_w: f64, keen: f64, reach: f64 }
const UNREAD: Look = Look { v: 0, avail: 0.0, floor: 0.0, sc: 0.0, care: 0.0, root: 0.0, let_w: 0.0, keen: f64::NAN, reach: 0.0 };
impl Look {
    fn read(b: &Bld, avail: f64, k: usize) -> Look {
        let let_share = 1.0 - avail / b.cap(k);
        Look { v: 0, avail, floor: b.min[k], sc: b.sc(k), care: b.care, root: avail.sqrt(), let_w: 0.85 + 0.15 * let_share, keen: f64::NAN, reach: 0.0 }
    }
    #[cfg(debug_assertions)]
    fn bits(&self) -> [u64; 8] { [self.avail, self.floor, self.sc, self.care, self.root, self.let_w, self.keen, self.reach].map(f64::to_bits) }
}
/// shop's (keen, reach): the building's price against its market rent, and how far its listing carries
fn keen_reach(s: &mut GameState, b: &Bld, ri: usize, k: usize, kp: f64, m: f64) -> (f64, f64) {
    let mkt = b.mkt(k);
    let keen = if mkt > 0.0 && kp != 0.0 { min(4.0, pow(mkt / max(0.01, tm::posted_eff(&book_of(s, ri, k, mkt, m))), kp)) } else { 1.0 };
    let r = roll(s, ri);
    (keen, lr::reach_of(r.vac.as_ref().and_then(|x| x.get(COMM[k])).map_or(0.0, |at| m - at.0), r.broker == Some(true)))
}
/// How often a roll has moved this month, from 1: in all, in anything a broker weighs, and in its floor alone.
#[derive(Clone, Copy)]
struct Moves { all: u32, look: u32, floor: u32 }
#[derive(Default)]
struct Touched {
    /// by the roll's place; empty outside the month's own view
    of: Vec<Moves>,
    /// the rolls whose floor moved, one after another
    floors: Vec<usize>,
}
thread_local! { static TOUCHED: RefCell<Touched> = const { RefCell::new(Touched { of: Vec::new(), floors: Vec::new() }) }; }
fn touch(ri: usize, look: bool, floor: bool) {
    TOUCHED.with(|t| {
        let mut t = t.borrow_mut();
        let Some(n) = t.of.get_mut(ri) else { return };
        n.all += 1; n.look += look as u32; n.floor += floor as u32;
        if floor { t.floors.push(ri); }
    });
}

fn roll(s: &GameState, ri: usize) -> &StreetRoll { &s.econ.streetRolls.as_ref().unwrap().0[ri].1 }
fn untold(s: &mut GameState, ri: usize) -> &mut StreetRoll { &mut s.econ.streetRolls.as_mut().unwrap().0[ri].1 }
/// A roll to be changed in any way
fn roll_mut(s: &mut GameState, ri: usize) -> &mut StreetRoll { touch(ri, true, true); untold(s, ri) }
/// A roll for its landlord's side alone: its asks, and since when it has space empty
fn book_mut(s: &mut GameState, ri: usize) -> &mut StreetRoll { touch(ri, true, false); untold(s, ri) }
/// A firm on a roll for its own books, staff and rent: its floor and its use stand
fn firm_mut(s: &mut GameState, ri: usize, i: usize) -> &mut Tenant { touch(ri, false, false); &mut untold(s, ri).t[i] }
fn roll_ix(s: &GameState, bbl: &str) -> Option<usize> { s.econ.streetRolls.as_ref()?.position(bbl) }
/// expOf: what the lease's basis passes to the tenant over the term
fn exp_of(e: &Econ, k: &str, load: f64, term_m: f64) -> f64 { street::tenant_expense_psf_yr(street::lease_basis(k), load, term_m, e) }

/// A street building as the month reads it, from its lot: `owner` the last firm listing it, `cond` its grade
fn bld_of(s: &GameState, owner: Option<usize>, cond: &'static str, bbl: &str, rec: Arc<ParcelRecord>) -> Bld {
    let cond_idx = holding::cond_idx_for_grade(s, &rec, Some(cond));
    let care = owner.map_or(1.0, |o| ord(s.rivals[o].leaseW, 1.0));
    let loan = s.streetLoans.as_ref().and_then(|l| l.get(bbl));
    let stressed = owner.is_some_and(|o| truthy(s.rivals[o].stressMs)) || loan.is_some_and(|l| l.status != StreetLoanStatus::Current);
    let mut b = Bld { pos: tm::pos_of(&rec), cond, cond_idx, care, owner, stressed, sf: COMM.map(|u| lots::use_rentable_sf(&rec, u)), mkt: [0.0; 3], sc: [50.0; 3], place: [0.0; 3],
        min: street::min_lettable_by_use(&rec), catch: None, loc: None, rec };
    for k in 0..3 {
        if !b.has(k) { continue; }
        b.sc[k] = rent::overall_score(&b.rec, &s.econ, Some(COMM[k]), Some(cond_idx));
        b.mkt[k] = rent::use_rent_psf_yr(&b.rec, &s.econ, cond, COMM[k], Some(cond_idx));
        b.place[k] = place_of(&s.econ, &b.rec, k, b.sc[k], b.mkt[k]);
    }
    b
}
/// What a building's place is worth to the firms of a use, $/sf/yr: its market rent (what its size, address, floors and condition make of it)
/// without what this month's market adds or takes for its quality. That mark is made by what firms pay, so a firm that judged by it would pay
/// more because others had.
fn place_of(e: &Econ, rec: &ParcelRecord, k: usize, sc: f64, mkt: f64) -> f64 {
    if k != 2 { mkt / max(0.01, rent::swing_of(e, rec, COMM[k], sc)) } else { mkt }
}
/// THE USE'S PLACES AS ITS FIRMS JUDGE THEM (first read of the month). `ln`: by roll, the log of what a foot of it is worth over the going rent,
/// foot traffic counted (no number where it has none of the use). `by`: the same from the cheapest up, with the share of the feet under it and
/// its score. `line`: that log against the score, (at 0, a point). `width`: what a point's width of the shortlist (FIT_W) is worth in it.
struct Places { idx: f64, ln: Vec<f64>, by: Vec<(f64, f64, f64)>, line: (f64, f64), width: f64 }
impl Places {
    /// the place that `share` of the feet are at or under: (log worth over the going rent, score)
    fn at(&self, share: f64) -> (f64, f64) {
        let l = &self.by;
        let j = l.partition_point(|x| x.1 < share);
        if j == 0 { return l.first().map_or((0.0, 50.0), |x| (x.0, x.2)); }
        if j >= l.len() { return (l[l.len() - 1].0, l[l.len() - 1].2); }
        let (lo, hi) = (l[j - 1], l[j]);
        (lo.0 + (hi.0 - lo.0) * (share - lo.1) / max(1e-9, hi.1 - lo.1), hi.2)
    }
}
/// a lot's block's share of the town's feet
fn catch_in(dm: &super::demand::DemandModel, s: &GameState, foot_tot: f64, bbl: &str) -> Option<f64> {
    let foot = s.blockFoot.as_ref()?;
    let i = *dm.of_bbl_ix.get(bbl)?;
    let v = foot.get(&dm.of_bbl[i].1)?.0;
    if foot_tot > 0.0 { Some(v / foot_tot) } else { None }
}

/// A building's assessed value (`was` where it stands) and its expenseLoadPsf for one use
fn load_read(lp: &value::LandPx, e: &Econ, rec: &ParcelRecord, cond: &str, k: usize, was: Option<f64>) -> (f64, f64) {
    let a = was.unwrap_or_else(|| lr::assessed_at(lp, rec, e, cond));
    debug_assert_eq!(a.to_bits(), lr::assessed_at(lp, rec, e, cond).to_bits(), "the assessed value of {} moved in the month", rec.bbl);
    (a, lr::expense_load_psf(lp, rec, e, cond, COMM[k], Some(a)))
}

impl<'p> View<'p> {
    fn new(s: &mut GameState, p: &'p P) -> View<'p> { Self::new_with(s, p, None) }
    /// marketView with the month's location context when one is already built (tenantMarket.ts locCtx's memo)
    fn new_with(s: &mut GameState, p: &'p P, ctx0: Option<LocCtx>) -> View<'p> {
        let m = s.month.0;
        let rolls: Vec<String> = s.econ.streetRolls.as_ref().map_or(Vec::new(), |r| r.keys().map(|k| k.to_string()).collect());
        let n = rolls.len();
        let snap = lots::TownSnap::new(s, p);
        let market = crate::month::land::market_of(&s.econ);
        let ctx = match ctx0 { Some(c) => c, None => locctx::loc_ctx(s, p) };
        let mut v = View { p, snap, market, m, at: Vec::new(), lords: Vec::new(), rolls, load: [0; 3].map(|_| vec![Cell::new(None); n]), assessed: vec![Cell::new((0, 0.0)); n],
            foot_tot: 0.0, catch_mean: 0.0, loc_mean: 0.0,
            ctx, mtl: Default::default(), typ: Default::default(), going: Default::default(), typ_cap: Default::default(), asking: Default::default(), places: Default::default(), offices: OnceCell::new(),
            by_use: Default::default(), look: Default::default(), floor: vec![Cell::new(Floor::default()); n], keep: false, player: [Vec::new(), Vec::new(), Vec::new()] };
        // the first firm listing each deed, and the last
        let owners = flats::listed_by(&s.rivals);
        if let Some(foot) = s.blockFoot.as_ref() {
            for (_, x) in foot.0.iter() { v.foot_tot += x.0; }
            // every roll's building and catchment is read here, on the state as it stands: shared out, then summed in the rolls' order
            v.at = {
                let st: &GameState = s;
                let (rolls, owners, tot, dm) = (&v.rolls, &owners, v.foot_tot, super::demand::demand_model(p));
                let (lp, snap) = (value::LandPx::new(&st.econ, v.market.as_ref()), RefCell::new(v.snap.clone()));
                lanes::read(st, &lp, &|b: &str| lots::resolve_rec(p, st, &mut snap.borrow_mut(), b), n, 12, |_, recs, i| {
                    let bbl = rolls[i].as_str();
                    OnceLock::from(heldviews::standing_rec(st, bbl, || recs(bbl)).map(|rec| {
                        let cond = flats::grade_with(st, &rec, owners.get(rec.bbl.as_str()).map(|o| o.0));
                        let mut b = bld_of(st, owners.get(bbl).map(|o| o.1), cond, bbl, rec);
                        b.catch = catch_in(&dm, st, tot, bbl);
                        if b.catch.is_some() && b.has(1) { b.loc = Some(rent::location_rent_mult(&b.rec, &st.econ, Some("retail"))); }
                        b
                    }))
                })
            };
            let (mut cw, mut cv, mut lv) = (0.0, 0.0, 0.0);
            for ri in 0..n {
                let Some(b) = v.seen(ri) else { continue };
                let (Some(c), Some(l), cap) = (b.catch, b.loc, b.cap(1)) else { continue };
                cw += cap; cv += cap * c; lv += cap * l;
            }
            v.catch_mean = if cw > 0.0 { cv / cw } else { 0.0 };
            v.loc_mean = if cw > 0.0 { lv / cw } else { 0.0 };
        } else {
            v.at = (0..n).map(|_| OnceLock::new()).collect();
            v.lords = v.rolls.iter().map(|b| owners.get(b.as_str()).map(|o| o.1)).collect();
        }
        // the player's legs on the tour book
        let lp = value::LandPx::new(&s.econ, v.market.as_ref());
        for k in 0..3 {
            let ks = COMM[k];
            let mut list = Vec::new();
            for (_, h) in s.holdings.0.iter() {
                if h.leasingHold == Some(true) || h.renovatingUntilM.is_some_and(|r| m < r.0) || s.developments.get(&h.bbl).is_some() { continue; }
                let Some(rec) = lots::resolve_rec(p, s, &mut v.snap, &h.bbl) else { continue };
                if !(lots::use_rentable_sf(&rec, ks) > 0.0) { continue; }
                let mut tours: HashSet<u64> = HashSet::new();
                for l in &s.lois { if l.bbl == h.bbl && l.kind.as_str() == "new" { tours.insert(key(l.tourId.map_or(-l.id.0, |x| x.0))); } }
                if tours.len() as f64 >= if lr::vacant_sf(&rec, h) > rec.bldgArea.0 * 0.5 { 3.0 } else { 2.0 } { continue; }
                let avail = max(0.0, round(lr::use_vacant_sf(&rec, h, ks, Some(m))));
                let floor = street::min_lettable_sf(&rec, ks);
                if avail < floor { continue; }
                let cond_idx = h.condIdx.map_or_else(|| rent::initial_cond_idx(&rec, m, None), |c| c.0);
                let mkt = rent::use_rent_psf_yr(&rec, &s.econ, h.condition.as_str(), ks, Some(cond_idx));
                let post = lr::current_ask_psf_yr(&rec, &s.econ, h, ks) * (1.0 - lr::current_package(&s.econ, h, ks));
                if !(mkt > 0.0) || !(post > 0.0) { continue; }
                let sc = rent::overall_score(&rec, &s.econ, Some(ks), Some(cond_idx));
                list.push(PCand { bbl: h.bbl.clone(), avail, floor, sc, mkt, place: place_of(&s.econ, &rec, k, sc, mkt), foot: if k == 1 { v.foot_rel(s, &rec) } else { None }, post,
                    load: lr::expense_load_psf(&lp, &rec, &s.econ, h.condition.as_str(), ks, h.assessed.map(|a| a.0)),
                    let_share: 1.0 - avail / max(1.0, lots::use_rentable_sf(&rec, ks)), pos: tm::pos_of(&rec),
                    book: h.ask.as_ref().and_then(|a| a.get(ks)).cloned(), care: lr::reach_of(lr::marketed_age_m(h, ks, m), h.broker == Some(true)) });
            }
            v.player[k] = list;
        }
        v
    }
    /// bld: a street building as the month reads it, by its place on the rolls (resolved once)
    fn bld(&self, s: &GameState, ri: usize) -> Option<&Bld> {
        self.at[ri].get_or_init(|| {
            let bbl = &self.rolls[ri];
            lots::resolve_rec_shared(self.p, s, &self.snap, bbl).map(|rec| { let cond = flats::grade_of(s, &rec); bld_of(s, self.lords[ri], cond, bbl, rec) })
        }).as_ref()
    }
    /// the building where it has been read already
    fn seen(&self, ri: usize) -> Option<&Bld> { self.at.get(ri)?.get()?.as_ref() }
    fn foot_of(&self, c: f64, l: f64) -> Option<f64> {
        if self.catch_mean > 0.0 && self.loc_mean > 0.0 && l > 0.0 { Some((c / self.catch_mean) / (l / self.loc_mean)) } else { None }
    }
    /// footRel of a building on the rolls
    fn foot_rel_at(&self, s: &GameState, ri: usize, b: &Bld) -> Option<f64> {
        let now = || catch_in(&super::demand::demand_model(self.p), s, self.foot_tot, &self.rolls[ri]);
        debug_assert!(!self.keep || b.catch == now());
        self.foot_of(if self.keep { b.catch } else { now() }?, b.loc?)
    }
    /// footRel of any building, the player's too
    fn foot_rel(&self, s: &GameState, rec: &ParcelRecord) -> Option<f64> {
        let c = catch_in(&super::demand::demand_model(self.p), s, self.foot_tot, &rec.bbl)?;
        self.foot_of(c, rent::location_rent_mult(rec, &s.econ, Some("retail")))
    }
    /// The roll's moves this month, 0 of each where nothing read of it may be kept (not the month's own view).
    fn moves(&self, ri: usize) -> Moves { if self.keep { TOUCHED.with(|t| t.borrow().of[ri]) } else { Moves { all: 0, look: 0, floor: 0 } } }
    /// letOf and notReady of a roll, by use
    fn floor(&self, s: &GameState, ri: usize) -> Floor {
        let (v, was) = (self.moves(ri).floor, self.floor[ri].get());
        if v != 0 && was.v == v {
            debug_assert_eq!(was.bits(), Floor::read(roll(s, ri), self.m).bits(), "the floor of {} moved untold", self.rolls[ri]);
            return was;
        }
        let f = Floor { v, ..Floor::read(roll(s, ri), self.m) };
        self.floor[ri].set(f);
        f
    }
    /// availOf: the feet a building has to let of a use
    fn avail(&self, s: &GameState, ri: usize, b: &Bld, k: usize) -> f64 {
        let f = self.floor(s, ri);
        max(0.0, round(b.cap(k) - f.held[k] - f.wait[k]))
    }
    /// The places with room to let of a use, brought up to date in `l`: the rolls whose floor moved since are looked at again.
    fn list_open(&self, s: &GameState, k: usize, l: &mut Looks) {
        let room = |ri: usize, b: &Bld| !(self.avail(s, ri, b, k) < b.min[k]);
        let street = self.street_of(s, k);
        TOUCHED.with(|t| {
            let moved = &t.borrow().floors;
            match l.seen {
                None => l.open = street.iter().copied().filter(|&ri| self.seen(ri).is_some_and(|b| room(ri, b))).collect(),
                Some(n) => for &ri in &moved[n..] {
                    let Some(b) = self.seen(ri).filter(|b| b.has(k)) else { continue };
                    match (l.open.binary_search(&ri), room(ri, b)) { (Ok(i), false) => { l.open.remove(i); } (Err(i), true) => l.open.insert(i, ri), _ => {} }
                },
            }
            l.seen = Some(moved.len());
        });
        debug_assert!(street.iter().copied().filter(|&ri| self.seen(ri).is_some_and(|b| room(ri, b))).eq(l.open.iter().copied()));
    }
    fn load_of(&self, s: &GameState, ri: usize, b: &Bld, k: usize) -> f64 {
        if let Some(v) = self.load[k][ri].get() { return v; }
        let (a, v) = load_read(&value::LandPx::new(&s.econ, self.market.as_ref()), &s.econ, &b.rec, b.cond, k, self.assessed_now(ri));
        self.assessed[ri].set((self.moves(ri).all, a));
        self.load[k][ri].set(Some(v));
        v
    }
    /// The building's assessed value where it stands: it reads the building, its own roll and the month's market, so it
    /// does while the roll does.
    fn assessed_now(&self, ri: usize) -> Option<f64> {
        let (n, was) = self.assessed[ri].get();
        (n != 0 && n == self.moves(ri).all).then_some(was)
    }
    fn months_to_let(&self, s: &GameState, k: usize) -> f64 {
        if let Some(v) = self.mtl[k].get() { return v; }
        let v = econ::lease_up_months_of(&s.econ, COMM[k], 0.0, 0.0, s.econ.cityVac.get(COMM[k]).map_or(0.0, |x| x.0), false);
        self.mtl[k].set(Some(v));
        v
    }
    fn typ_load(&self, s: &GameState, k: usize) -> f64 {
        if let Some(v) = self.typ[k].get() { return v; }
        let (mut w, mut v) = (0.0, 0.0);
        let blds: Vec<(usize, &Bld)> = (0..self.rolls.len()).filter_map(|ri| self.bld(s, ri).map(|b| (ri, b))).filter(|(_, b)| b.has(k)).collect();
        // the loads not read yet first, shared out
        let unread: Vec<(&ParcelRecord, &str, Option<f64>)> = blds.iter().filter(|(ri, _)| self.load[k][*ri].get().is_none()).map(|(ri, b)| (&*b.rec, b.cond, self.assessed_now(*ri))).collect();
        let read = {
            let (p, lp, snap) = (self.p, value::LandPx::new(&s.econ, self.market.as_ref()), RefCell::new(self.snap.clone()));
            lanes::read(s, &lp, &|b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b), unread.len(), 64, |lp, _, i| {
                let (rec, cond, was) = unread[i];
                load_read(lp, &s.econ, rec, cond, k, was)
            })
        };
        let mut read = read.into_iter();
        for (ri, b) in blds {
            let load = self.load[k][ri].get().unwrap_or_else(|| {
                let (a, load) = read.next().unwrap();
                self.assessed[ri].set((self.moves(ri).all, a));
                self.load[k][ri].set(Some(load));
                load
            });
            let c = b.cap(k);
            w += c; v += c * load;
        }
        let out = if w > 0.0 { v / w } else { 0.0 };
        self.typ[k].set(Some(out));
        out
    }
    /// (weight, weighted log) of what the street's landlords post over their market rents, those `of` picks
    fn posts(&self, s: &GameState, k: usize, of: impl Fn(&StreetRoll) -> bool) -> (f64, f64) {
        let (mut w, mut v) = (0.0, 0.0);
        for ri in 0..self.rolls.len() {
            let r = roll(s, ri);
            let Some(L) = r.ask.as_ref().and_then(|a| a.get(COMM[k])) else { continue };
            if !(L.a.0 > 0.0) || !of(r) { continue; }
            let (mkt, cap) = self.bld(s, ri).map_or((0.0, 0.0), |b| (b.mkt(k), b.cap(k)));
            let post = L.a.0 * (1.0 - L.c.0);
            if !(mkt > 0.0) || !(cap > 0.0) || !(post > 0.0) { continue; }
            w += cap; v += cap * log(post / mkt);
        }
        (w, v)
    }
    /// the going post, office: the street's posted effective rents over their market rents (first read of the month)
    fn going(&self, s: &GameState, k: usize) -> f64 {
        if let Some(v) = self.going[k].get() { return v; }
        let (w, v) = if k == 0 { self.posts(s, k, |_| true) } else { (0.0, 0.0) };
        let out = if w > 0.0 { exp(v / w) } else { 1.0 };
        self.going[k].set(Some(out));
        out
    }
    /// what office space is worth to the street's typical office firm over its market rent, by feet let (first read of the
    /// month): the scale its firms choose by, which a landlord moving its ask counts on
    fn typ_cap(&self, s: &GameState, k: usize) -> f64 {
        if let Some(v) = self.typ_cap[k].get() { return v; }
        let mut by: Vec<(&str, f64)> = Vec::new();
        if k == 0 { for ri in 0..self.rolls.len() { for t in roll(s, ri).t.iter() {
            if street::use_of(t) != COMM[k] { continue; }
            let sec = t.sector.as_str();
            match by.iter_mut().find(|x| x.0 == sec) { Some(x) => x.1 += t.sf.0, None => by.push((sec, t.sf.0)) }
        } } }
        let (mut w, mut x) = (0.0, 0.0);
        for (sec, sf) in by { w += sf; x += sf * lr::rent_capacity_now(&s.econ, sec, COMM[k]); }
        let out = if w > 0.0 { x / w } else { 1.0 };
        self.typ_cap[k].set(Some(out));
        out
    }
    /// What the street is asking for space to let (first read of the month). Shops: every landlord's ask, let or empty: in a full town the few
    /// shops still empty are the odd ones, and their asks alone ran from 0.3 to 1.45 of the market rent.
    fn asking(&self, s: &GameState, k: usize) -> Option<f64> {
        if let Some(v) = self.asking[k].get() { return v; }
        let (w, v) = self.posts(s, k, |r| k == 1 || r.vac.as_ref().and_then(|x| x.get(COMM[k])).is_some());
        let out = if w > 0.0 { Some(exp(v / w)) } else { None };
        self.asking[k].set(Some(out));
        out
    }
    /// the use's places, as its firms judge them
    fn places(&self, s: &GameState, k: usize) -> &Places {
        self.places[k].get_or_init(|| {
            let idx = s.econ.effRentIdx.as_ref().and_then(|m| m.get(COMM[k])).or_else(|| s.econ.rentIdx.get(COMM[k])).map_or(0.0, |x| x.0);
            let mut ln = vec![f64::NAN; self.rolls.len()];
            let mut by = Vec::new();
            let (mut w, mut x, mut y, mut xx, mut xy, mut yy) = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
            for ri in 0..self.rolls.len() {
                let Some(b) = self.bld(s, ri) else { continue };
                if !b.has(k) || !(b.place[k] > 0.0) || !(idx > 0.0) { continue; }
                let (c, sc, l) = (b.cap(k), b.sc(k), log(b.place[k] / idx * tm::foot_factor(COMM[k], self.foot_rel_at(s, ri, b))));
                ln[ri] = l; by.push((l, c, sc));
                w += c; x += c * sc; y += c * l; xx += c * sc * sc; xy += c * sc * l; yy += c * l * l;
            }
            by.sort_by(|a, b| a.0.total_cmp(&b.0));
            let mut under = 0.0;
            for p in by.iter_mut() { let c = p.1; p.1 = (under + c / 2.0) / w; under += c; }
            if !(w > 0.0) { return Places { idx, ln, by, line: (0.0, 0.0), width: 1.0 }; }
            let (mx, my) = (x / w, y / w);
            let (vx, vy) = (xx / w - mx * mx, max(0.0, yy / w - my * my));
            let slope = if vx > 1e-6 { (xy / w - mx * my) / vx } else { 0.0 };
            Places { idx, ln, by, line: (my - slope * mx, slope), width: max(1e-3, FIT_W * (vy / max(1.0, vx)).sqrt()) }
        })
    }
    /// A firm's rent budget, over the going rent, where its use's firms have their own. One without (a save from before they had one, read
    /// before its next month) is taken to spend what a place of the quality it shops for is worth.
    fn budget(&self, s: &GameState, firm: &Tenant, k: usize, sc: f64) -> Option<f64> {
        if !tm::own_budgets(COMM[k]) { return None; }
        Some(firm.rentBud.map_or_else(|| { let (at, slope) = self.places(s, k).line; exp(at + slope * ord(firm.quality, sc)) }, |b| b.0))
    }
    /// What the firm's trade can carry over the going rent
    fn capacity(&self, s: &mut GameState, sector: &str, k: usize) -> f64 {
        lr::rent_capacity(&mut s.econ, Some(sector), COMM[k])
    }
    /// WHAT A BUILDING ADDS FOR THIS OFFICE TRADE over what it adds for the average firm, $/sf/yr. A better building earns a firm more the more it
    /// earns a foot, so a trade that spends twice the average on its buildings gains twice as much from each step up from the town's average
    /// office, and loses twice as much from each step down. One that spends the average judges by the market rent, and so does the town as a whole.
    fn address(&self, s: &GameState, firm: &Tenant, place: f64) -> f64 {
        let (spend, avg) = *self.offices.get_or_init(|| {
            let (mut f, mut d, mut w, mut p) = (0.0, 0.0, 0.0, 0.0);
            for ri in 0..self.rolls.len() {
                let Some(b) = self.bld(s, ri) else { continue };
                if !b.has(0) || !(b.place[0] > 0.0) { continue; }
                w += b.cap(0); p += b.cap(0) * b.place[0];
                for t in roll(s, ri).t.iter() {
                    if leg_of(t) != Some(0) { continue; }
                    if let Some(x) = t.ind.and_then(|i| tm::office_spend(i.0 as usize)) { f += t.sf.0; d += t.sf.0 * x; }
                }
            }
            (if f > 0.0 { d / f } else { 0.0 }, if w > 0.0 { p / w } else { 0.0 })
        });
        let g = firm.ind.and_then(|i| tm::office_spend(i.0 as usize)).filter(|_| spend > 0.0).map_or(1.0, |x| x / spend);
        (g - 1.0) * (place - avg)
    }
    /// What a foot of this place is worth to the firm, $/sf/yr (`place`: place_of the building; `cap`: capacity)
    #[allow(clippy::too_many_arguments)]
    fn worth(&self, s: &GameState, firm: &Tenant, budget: Option<f64>, k: usize, mkt: f64, place: f64, sc: f64, take: f64, dist: f64, fr: Option<f64>, cap: f64) -> f64 {
        let ks = COMM[k];
        // no place is worth more to a firm than what its sales leave for rent
        let most = tenant::left_for_rent(&s.econ, firm) / max(1.0, take);
        let Some(b) = budget else { return min(most, tm::worth_of(firm, ks, mkt, sc, take, dist, fr, cap) + if k == 0 { cap * (1.0 - tm::chosen_liking(ks)) * self.address(s, firm, place) } else { 0.0 }) };
        let idx = self.places(s, k).idx;
        if most.is_finite() {
            // its books say the most it can pay, its budget which place is worth paying more for (a shop sells to the people here. What it would pay to stay is held to the cost of going, `tm::stay_most`)
            let own = idx * cap * b;
            return min(most, most * (1.0 - tm::chosen_liking(ks)) + own * log(max(1e-6, place / max(1e-6, idx) * tm::foot_factor(ks, fr)) / max(1e-6, b)) - dist / max(1.0, take));
        }
        min(most, idx * cap * (1.0 - tm::chosen_liking(ks)) * tm::budget_worth(b, place / max(1e-6, idx) * tm::foot_factor(ks, fr)) - dist / max(1.0, take))
    }
    /// A BUDGET FOR EACH FIRM THAT HAS NONE: one already in a building spends what its place is worth, so a save from before firms had budgets
    /// opens on the rents it closed on; one looking, what a place of the quality it shops for is worth. A new firm draws its own (tick_firms).
    fn give_budgets(&self, s: &mut GameState) {
        for k in (0..3).filter(|&k| tm::own_budgets(COMM[k])) {
            let bare = |t: &Tenant| t.rentBud.is_none() && leg_of(t) == Some(k);
            let mut put: Vec<(usize, usize, f64)> = Vec::new();
            for ri in 0..self.rolls.len() { for (i, t) in roll(s, ri).t.iter().enumerate() {
                if bare(t) { let l = self.places(s, k).ln[ri]; if l.is_finite() { put.push((ri, i, exp(l))); } }
            } }
            for (ri, i, b) in put { untold(s, ri).t[i].rentBud = Some(JsNum(fixed(b, 4))); }
            for hi in 0..s.holdings.0.len() {
                let h = &s.holdings.0[hi].1;
                if !h.tenants.iter().any(bare) { continue; }
                let Some(rec) = lots::resolve_rec(self.p, s, &mut self.snap.clone(), &h.bbl) else { continue };
                let ci = h.condIdx.map(|c| c.0);
                let mkt = rent::use_rent_psf_yr(&rec, &s.econ, h.condition.as_str(), COMM[k], ci);
                let sc = rent::overall_score(&rec, &s.econ, Some(COMM[k]), ci);
                let idx = self.places(s, k).idx;
                let b = place_of(&s.econ, &rec, k, sc, mkt) / idx * tm::foot_factor(COMM[k], if k == 1 { self.foot_rel(s, &rec) } else { None });
                if !(b > 0.0) || !b.is_finite() { continue; }
                for t in s.holdings.0[hi].1.tenants.iter_mut() { if bare(t) { t.rentBud = Some(JsNum(fixed(b, 4))); } }
            }
            let (at, slope) = self.places(s, k).line;
            for sk in s.econ.seekers.as_mut().unwrap().iter_mut() {
                if let Some(t) = sk.t.as_mut() { if bare(t) { t.rentBud = Some(JsNum(fixed(exp(at + slope * ord(t.quality, 50.0)), 4))); } }
            }
        }
    }
    /// streetOf: the street's rolls with a `k` leg, in the rolls' order
    fn street_of(&self, s: &GameState, k: usize) -> &[usize] {
        self.by_use[k].get_or_init(|| (0..self.rolls.len()).filter(|&ri| self.bld(s, ri).is_some_and(|b| b.has(k))).collect())
    }
    /// an option's building, by name
    fn bbl_of(&self, k: usize, o: &Opt) -> &str { if o.player { &self.player[k][o.at].bbl } else { &self.rolls[o.at] } }
    /// The view let go, its buildings' records shared out (a record is a dozen small blocks of memory).
    fn end(self) {
        let recs: Vec<Mutex<Option<Arc<ParcelRecord>>>> = self.at.into_iter().filter_map(|b| b.into_inner()?).map(|b| Mutex::new(Some(b.rec))).collect();
        lanes::each(recs.len(), 64, |i| drop(recs[i].lock().unwrap().take()));
    }
}

/// bookOf: the landlord's book on this kind of space, opened at the comps when it has none
fn book_of(s: &mut GameState, ri: usize, k: usize, mkt: f64, m: f64) -> LandlordAsk {
    // a book already open and sound is only read (tm::ask_of writes when there is none, or one with no number in it)
    if let Some(l) = roll(s, ri).ask.as_ref().and_then(|a| a.get(COMM[k])) {
        if l.a.0 > 0.0 && l.a.0.is_finite() && l.c.0.is_finite() { return l.clone(); }
    }
    with_book(s, ri, k, mkt, m, |L, _| L.clone())
}
/// the book, opened, handed to `f` with the economy
fn with_book<R>(s: &mut GameState, ri: usize, k: usize, mkt: f64, m: f64, f: impl FnOnce(&mut LandlordAsk, &Econ) -> R) -> R {
    let mut book = book_mut(s, ri).ask.take().unwrap_or_else(JsMap::new);
    let out = f(tm::ask_of(&mut book, COMM[k], &s.econ, mkt, m), &s.econ);
    untold(s, ri).ask = Some(book);
    out
}

/// value: what `firm` would make of `take` feet of `k` in this building
#[allow(clippy::too_many_arguments)]
fn value_of(s: &mut GameState, v: &View, firm: &Tenant, budget: Option<f64>, k: usize, b: &Bld, ri: usize, take: f64, need: f64, term_m: f64, stay: bool, moving: bool) -> Opt {
    let ks = COMM[k];
    let m = v.m;
    let mkt = b.mkt(k);
    let L = book_of(s, ri, k, mkt, m);
    let post = tm::posted_eff(&L);
    let res = tm::reservation(&L, ks, post, term_m, stay, b.stressed, v.months_to_let(s, k), &s.econ);
    let pc = tm::place_cost(v.ctx.pts_of(firm.fid.map(|f| f.0)), b.pos, tm::hour_cost(firm));
    let fr = if k == 1 { v.foot_rel_at(s, ri, b) } else { None };
    let cap = v.capacity(s, firm.sector.as_str(), k);
    let worth = v.worth(s, firm, budget, k, mkt, b.place[k], b.sc(k), take, pc.0, fr, cap);
    let mv = if !stay && moving { tm::move_cost_psf_yr(&s.econ, ks, term_m, Some(firm), take) } else { 0.0 };
    let u = match firm.tasteU { Some(t) if stay => t.0, _ => tm::luck(ks, firm.fid.map(|f| f.0), &v.rolls[ri], || draws::rng(s)) + if stay { tm::chosen_edge(ks) } else { 0.0 } };
    let typ = v.typ_load(s, k);
    let load = v.load_of(s, ri, b, k);
    let going = v.going(s, k);
    let joint = worth + exp_of(&s.econ, ks, typ, term_m) - post - exp_of(&s.econ, ks, load, term_m) - mv + tm::liking(ks, mkt, going, cap) * u;
    let ff = tm::foot_factor(ks, fr);
    Opt { at: ri, take, mkt, ff, ask: L.a.0, post, res, worth, sales: sales_of(ks, worth), want: need, mv, joint, u, d_link: pc.1, d_work: pc.2, stay, player: false, parts: None }
}

/// shop: the broker's shortlist, valued, best first
#[allow(clippy::too_many_arguments)]
fn shop(s: &mut GameState, v: &View, firm: &Tenant, k: usize, want: f64, from: Option<&str>, stay: Option<Opt>, moving: bool, street_only: bool) -> Vec<Opt> {
    let ks = COMM[k];
    let m = v.m;
    let q = ord(firm.quality, 50.0);
    let term_m = lr::firm_term_m(&s.econ, firm);
    enum C { P(usize), S(usize) }
    let mut tot = 0.0;
    let kp = tm::keen_pow(ks);
    let req_fit = want * REQ_FIT[k];
    let from_ri = from.and_then(|f| roll_ix(s, f));
    let mut looks = v.look[k].borrow_mut();
    // (a want that is no number holds no building back: every one is read)
    let listed = v.keep && !req_fit.is_nan();
    if listed { v.list_open(s, k, &mut looks); }
    let Looks { at: looks, open, .. } = &mut *looks;
    looks.resize(v.rolls.len(), UNREAD);
    let places = if listed { &*open } else { v.street_of(s, k) };
    // a firm with its own budget is shown places worth about that; one without, buildings of about the quality it asks for
    let budget = v.budget(s, firm, k, q);
    let near = budget.map(|b| (log(max(1e-6, b)), v.places(s, k)));
    let mut cands: Vec<(C, f64, f64)> = Vec::with_capacity(places.len() + v.player[k].len());
    if !street_only { for (pi, pc) in v.player[k].iter().enumerate() {
        if Some(pc.bbl.as_str()) == from || pc.avail < min(req_fit, pc.avail + 1.0) { continue; }
        let keen = if kp != 0.0 { min(4.0, pow(pc.mkt / max(0.01, pc.post), kp)) } else { 1.0 };
        let off = match near {
            Some((bud, pl)) => (log(max(1e-6, pc.place / max(1e-6, pl.idx) * tm::foot_factor(ks, pc.foot))) - bud).abs() / pl.width,
            None => (pc.sc - q).abs() / FIT_W,
        };
        let w = pc.avail.sqrt() * exp(-off) * keen * pc.care * (0.85 + 0.15 * pc.let_share);
        if w > 0.0 { cands.push((C::P(pi), pc.avail, w)); tot += w; }
    } }
    for &ri in places {
        if Some(ri) == from_ri { continue; }
        let Some(b) = v.seen(ri) else { continue };
        let l = &mut looks[ri];
        let count = v.moves(ri).look;
        if l.v == 0 || l.v != count { *l = Look { v: count, ..Look::read(b, v.avail(s, ri, b, k), k) }; }
        if l.avail < max(l.floor, min(req_fit, l.avail + 1.0)) { continue; }
        if l.keen.is_nan() {
            (l.keen, l.reach) = keen_reach(s, b, ri, k, kp, m);
            // a book opened there touches the roll, and moves nothing read above
            l.v = v.moves(ri).look;
        }
        #[cfg(debug_assertions)]
        {
            let mut now = Look::read(b, v.avail(s, ri, b, k), k);
            (now.keen, now.reach) = keen_reach(s, b, ri, k, kp, m);
            assert_eq!(l.bits(), now.bits(), "a kept look at {} moved in the month", v.rolls[ri]);
        }
        let off = match near { Some((bud, pl)) => (pl.ln[ri] - bud).abs() / pl.width, None => (l.sc - q).abs() / FIT_W };
        let w = l.root * exp(-off) * l.keen * l.care * l.reach * l.let_w;
        if !(w > 0.0) { continue; }
        cands.push((C::S(ri), l.avail, w)); tot += w;
    }
    let mut out: Vec<Opt> = stay.into_iter().collect();
    let mut n = 0;
    while n < SHORTLIST && tot > 1e-12 && !cands.is_empty() {
        n += 1;
        let mut u = draws::rng(s) * tot;
        let mut at = cands.len() - 1;
        for (i, c) in cands.iter().enumerate() { u -= c.2; if u <= 0.0 { at = i; break; } }
        let (c, avail, w) = cands.swap_remove(at);
        tot -= w;
        match c {
            C::P(pi) => {
                let p = &v.player[k][pi];
                let (pmkt, pplace, psc, ppost, fr) = (p.mkt, p.place, p.sc, p.post, p.foot);
                // THE SMALLEST SUITE THE BUILDING LETS is what a smaller firm signs for (leasingmonth.rs writes its letter for it), and it pays
                // rent on every foot. Only the feet it needs are worth anything to it. (Read at the feet it needs alone, a firm that
                // needs 600 signed for 2,000 at the same rent a foot, over three times what its sales leave for rent, and was gone in months.)
                let need = min(want, p.avail);
                let take = min(p.avail, max(p.floor, need));
                let used = need / max(1.0, take);
                let pc = tm::place_cost(v.ctx.pts_of(firm.fid.map(|f| f.0)), p.pos, tm::hour_cost(firm));
                let cap = v.capacity(s, firm.sector.as_str(), k);
                let worth = v.worth(s, firm, budget, k, pmkt, pplace, psc, need, pc.0, fr, cap) * used;
                let mv = if moving { tm::move_cost_psf_yr(&s.econ, ks, term_m, Some(firm), take) } else { 0.0 };
                let u = tm::luck(ks, firm.fid.map(|f| f.0), &p.bbl, || draws::rng(s));
                let typ = v.typ_load(s, k);
                // (what a place is worth is after a typical building's bills, so those are counted on the feet it needs, and this one's on them all)
                let ex = exp_of(&s.econ, ks, typ, term_m) * used - exp_of(&s.econ, ks, p.load, term_m);
                let going = v.going(s, k);
                let taste = tm::liking(ks, pmkt, going, cap) * u * used;
                let joint = worth + ex - ppost - mv + taste;
                let res = match &p.book { Some(bk) if bk.a.0 > 0.0 => tm::reservation(bk, ks, ppost, term_m, false, false, v.months_to_let(s, k), &s.econ), _ => ppost };
                if joint + ppost - res < 0.0 { continue; }
                let fit = tm::tenant_quality_terms(ord(firm.quality, psc), psc).0;
                out.push(Opt { at: pi, take, mkt: pmkt, ff: tm::foot_factor(ks, fr), ask: ppost, post: ppost, res, worth, sales: sales_of(ks, worth), want, mv, joint, u, d_link: pc.1, d_work: pc.2,
                    stay: false, player: true, parts: Some([cap, fit, pc.0 / max(1.0, take), ex, taste]) });
            }
            C::S(ri) => {
                let Some(b) = v.seen(ri) else { continue };
                let floor = b.min[k];
                let mut take = min(want, avail);
                if avail - take < floor { take = if avail <= want * 1.4 { avail } else { max(floor, avail - floor) }; }
                if take < floor { continue; }
                let o = value_of(s, v, firm, budget, k, b, ri, take, want, term_m, false, moving);
                if o.joint + o.post - o.res < 0.0 { continue; }
                out.push(o);
            }
        }
    }
    out.sort_by(|a, b| { let d = b.joint - a.joint; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
    out
}

// ------------------------------------------------------------------ a firm's premises, renewal and signing
/// premises: the feet a firm renews for, or grows into, in its own building (`me` its place on the roll). Space being made ready, or held for
/// a firm that has signed for it, is not free.
fn premises(b: &Bld, r: &StreetRoll, me: Option<usize>, t: &Tenant, need: f64, m: f64) -> f64 {
    let ks = street::use_of(t);
    let k = ki(ks);
    let cap = b.cap(k);
    let others = r.t.iter().enumerate().fold(0.0, |a, (i, x)| a + if Some(i) != me && street::use_of(x) == ks { x.sf.0 } else { 0.0 })
        + r.ready.iter().flatten().fold(0.0, |a, x| a + if x.readyM.0 > m && x.r#use.as_str() == ks { x.sf.0 } else { 0.0 });
    let free = max(0.0, cap - others - t.sf.0);
    let mut take = if need < t.sf.0 { max(min(t.sf.0, b.min[k]), need) } else { t.sf.0 + min(need - t.sf.0, free) };
    let rest = cap - others - take;
    if rest > 0.0 && rest < b.min[k] - 0.5 { take += rest; }
    max(1.0, round(take))
}

/// renewInPlace: a firm stays on a fresh lease; the feet it gave back
#[allow(clippy::too_many_arguments)]
fn renew_in_place(s: &mut GameState, v: &View, b: &Bld, ri: usize, me: usize, t: &mut Tenant, need: f64, deal: Option<(f64, f64, f64)>, L: &LandlordAsk) -> f64 {
    let ks = street::use_of(t);
    let k = ki(ks);
    let m = s.month.0;
    let mkt = if b.has(k) { b.mkt(k) } else { rent::use_rent_psf_yr(&b.rec, &s.econ, b.cond, ks, Some(b.cond_idx)) };
    let face0 = deal.map_or(L.a.0, |d| d.0);
    let eff = deal.map_or(face0 * (1.0 - L.c.0), |d| d.1);
    {
        let sized = lr::credit_of_size(ks, need);
        let g = lr::fin_grade(tenant::tenant_fin(&mut s.econ, t));
        t.credit = JsNum(min(sized, g));
    }
    let term_m = round(lr::firm_term_m(&s.econ, t));
    let (face, free_m) = tm::lease_shape(face0, eff, 0.0, term_m, ks, lr::renewal_refresh_share((m - ord(t.fitM, t.startM.0)) / 12.0));
    t.rentPsf = JsNum(fixed(face, 2));
    t.endM = JsNum(m + term_m + max(0.0, free_m));
    t.freeUntilM = if free_m > 0.0 { Some(JsNum(m + free_m)) } else { None };
    // a notice it gave the player, who has sold the building since, is over
    (t.nonRenewM, t.nonRenewWhy, t.leavingFor) = (None, None, None);
    let was = t.sf.0;
    t.sf = JsNum(premises(b, roll(s, ri), Some(me), t, need, m));
    if was >= 5000.0 && t.sf.0 < was * 0.85 && t.fin.is_some() && !opening() {
        let ch = ord(t.staff, 1.0) / max(0.05, ord(t.staffSign, 1.0)) - 1.0;
        let mut ev = Ev::new("tenant.downsized", format!("{} renewed smaller · {}k to {}k sf · staff {} since it signed", t.name, to_fixed(was / 1000.0, 1), to_fixed(t.sf.0 / 1000.0, 1), fmt_pct(ch)));
        ev.a = Some(WhyEventA::Tenant); ev.aid = t.fid.map(|f| number_to_string(f.0)); ev.name = Some(t.name.clone()); ev.bbl = Some(v.rolls[ri].clone());
        ev.n = Some(nums(&[("sfWas", was), ("sf", t.sf.0), ("staffCh", fixed(ch, 3))]));
        tenant::tenant_fin(&mut s.econ, t);
        let c = why_tenant_books(s, t);
        why(s, ev, &[Some(c)]);
    }
    t.staffSign = Some(t.staff.unwrap_or(JsNum(1.0)));
    let spw = street::stay_spw(&mut s.econ, ks, t.spw);
    t.hcRef = Some(JsNum(need / (street::lvl_now(&mut s.econ, ks) * spw)));
    t.spw = if spw != 1.0 { Some(JsNum(spw)) } else { None };
    t.deposit = Some(JsNum(lr::deposit_for(t.rentPsf.0, t.sf.0, t.credit.0)));
    let sc = b.sc(k);
    let swing = rent::swing_of(&s.econ, &b.rec, ks, sc);
    let place = rent::place_ln(&s.econ, &b.rec, ks);
    tm::record_lease(&mut s.econ, ks, m, face, face * tm::paid_share(term_m, free_m), mkt * deal.map_or(1.0, |d| d.2), t.sf.0, band_of(sc), swing, true, Some(lr::loc_band_of(&b.rec, ks)), place);
    max(0.0, was - t.sf.0)
}

/// The month's running tallies (tickFirms' closures' state)
struct Month {
    handed: [f64; 3],
    lost: [f64; 3],
    /// fid -> its seeker's place in `e.seekers`
    seeking: NumMap<usize>,
    ind_of: NumMap<f64>,
    /// each named firm's row on the town's books
    rows: NumMap<usize>,
    shed_off: Option<f64>,
    names: Names,
    /// the firms with a letter open, or signed for a building still going up
    held: super::devlease::Held,
    /// the month's odds of failing by credit, each read once
    fail: Vec<(u64, f64)>,
}
impl Month {
    fn fail_of(&mut self, credit: f64) -> f64 {
        if let Some(x) = self.fail.iter().find(|x| x.0 == credit.to_bits()) { return x.1; }
        let p = T::get(T::BACKGROUND_FAIL, &number_to_string(credit)).unwrap_or(f64::NAN);
        self.fail.push((credit.to_bits(), p));
        p
    }
}
/// vacate: the suite goes to make-ready
fn vacate(s: &mut GameState, mo: &mut Month, ri: usize, ks: &str, sf: f64) {
    if let Some(k) = comm_ix(ks) { mo.handed[k] += sf; }
    let ready_m = s.month.0 + lr::make_ready_months(ks);
    roll_mut(s, ri).ready.get_or_insert_with(Vec::new).push(StreetRollReadyItem { r#use: as_enum(ks), sf: JsNum(sf), readyM: JsNum(ready_m) });
}
/// A renewal signed ahead with the player, who has sold the building since, starts in its month (signing.rs `renewals_start`): the room
/// held for it is taken up or its own given back, and this year's costs are the base of its rent.
fn renewal_starts(s: &mut GameState, v: &View, mo: &mut Month, ri: usize, i: usize, b: &Bld) {
    let was = roll(s, ri).t[i].clone();
    let ks = street::use_of(&was).to_string();
    let mut t = holding::renewed(&was, s.month.0);
    if t.sf.0 > was.sf.0 {
        let r = roll_mut(s, ri);
        match r.ready.as_ref().and_then(|x| x.iter().position(|x| x.r#use.as_str() == ks && holding::held_for(&was, x.sf.0, x.readyM.0))) {
            Some(at) => { r.ready.as_mut().unwrap().remove(at); }
            None => t.sf = was.sf,
        }
    }
    let back = was.sf.0 - t.sf.0;
    if back != 0.0 { super::signing::set_suite_fit(&mut t, min(super::leasedesk::suite_fit(&was), if back > 0.0 { 1.0 } else { 1.05 })); }
    let lp = value::LandPx::new(&s.econ, v.market.as_ref());
    t.baseStopPsf = Some(JsNum(fixed(lr::expense_load_psf(&lp, &b.rec, &s.econ, holding::initial_condition(&b.rec), &ks, None), 2)));
    roll_mut(s, ri).t[i] = t;
    if back > 0.0 { vacate(s, mo, ri, &ks, back); }
}
/// renewed: the floor given back, and the landlord's renewal commission
fn renewed(s: &mut GameState, b: &Bld, mo: &mut Month, ri: usize, t: &Tenant, gave_back: f64) {
    if gave_back > 0.0 && !opening() { vacate(s, mo, ri, street::use_of(t), gave_back); }
    if let Some(lord) = b.owner.filter(|_| !opening()) {
        let m = s.month.0;
        let free_m = t.freeUntilM.map_or(0.0, |f| max(0.0, f.0 - m));
        let term_m = max(0.0, t.endM.0 - m - free_m);
        let fee = round(t.rentPsf.0 * t.sf.0 * (term_m / 12.0) * RENEWAL_SELF_FEE);
        if fee > 0.0 { s.rivals[lord].cash.0 -= fee; let id = s.rivals[lord].id.clone(); note_rival_opex(s, &id, 1, fee); }
    }
}

/// signAt: a firm signs where its shortlist says it is best off; the lease, if it signed
#[allow(clippy::too_many_arguments)]
fn sign_at(s: &mut GameState, v: &View, firm: &Tenant, k: usize, pick: &Opt, second: Option<&Opt>, want: f64, from_bbl: Option<&str>, from_player: Option<&str>,
    was: Option<f64>, cause: Option<f64>, contest: Option<(f64, f64)>) -> bool {
    let ks = COMM[k];
    let m = s.month.0;
    let ri = pick.at;
    debug_assert!(!pick.player && roll_ix(s, &v.rolls[ri]) == Some(ri));
    let Some(b) = v.bld(s, ri) else { return false };
    let sc = b.sc(k);
    let qt = tm::tenant_quality_terms(ord(firm.quality, sc), sc);
    let term_m = lr::firm_term_m(&s.econ, firm) * qt.1;
    let eff = match contest { Some((ce, _)) => max(pick.res, min(ce, pick.post + pick.joint)), None => {
        // (the place it leaves, as it weighed it: on the feet it goes to)
        let other = second.map(|x| if x.stay { x.over(pick.take) } else { x.side() });
        tm::deal_eff(&pick.side(), other.as_ref())
    } };
    let (face, free_m) = tm::lease_shape(max(pick.ask, eff), eff, 0.0, term_m, ks, 1.0);
    let mut lease = street::street_lease(s, v.market.as_ref(), &b.rec, b.cond, b.cond_idx, ks, pick.take, &firm.name, &firm.sector, firm.credit.0,
        face / max(0.01, pick.mkt), term_m, free_m);
    lease.fid = firm.fid; lease.quality = firm.quality; lease.rentBud = firm.rentBud; lease.staff = firm.staff; lease.empRef = firm.empRef; lease.fin = firm.fin.clone();
    if firm.ind.is_some() { lease.ind = firm.ind; }
    if firm.empInd.is_some() { lease.empInd = firm.empInd; }
    lease.staffSign = Some(firm.staff.unwrap_or(JsNum(1.0)));
    lease.tasteU = Some(JsNum(fixed(pick.u, 4)));
    // THE TOWN WAS STANDING BEFORE THE YEARS THAT GROW IT: the firms that first fill it are found part way through their leases, any part as
    // likely as any other. Signed all together, they would all come up together, in the player's first year and again ten years on.
    if opening() && !OPENING_STOOD.with(|o| o.get()[k]) {
        let ran = (draws::rng(s) * (lease.endM.0 - lease.startM.0)).floor();
        lease.startM.0 -= ran; lease.endM.0 -= ran;
        if let Some(f) = lease.freeUntilM.as_mut() { f.0 -= ran; }
    }
    let spw = street::rent_spw(&mut s.econ, ks);
    lease.hcRef = Some(JsNum(want / (street::lvl_now(&mut s.econ, ks) * spw)));
    if spw != 1.0 { lease.spw = Some(JsNum(spw)); }
    roll_mut(s, ri).t.push(lease);
    let eff_signed = face * tm::paid_share(term_m, free_m);
    let swing = rent::swing_of(&s.econ, &b.rec, ks, sc);
    let place = rent::place_ln(&s.econ, &b.rec, ks);
    tm::record_lease(&mut s.econ, ks, m, face, eff_signed, pick.mkt * pick.ff, pick.take, band_of(sc), swing, false, Some(lr::loc_band_of(&b.rec, ks)), place);
    let since = roll(s, ri).vac.as_ref().and_then(|x| x.get(ks)).map(|x| x.0);
    let left = v.avail(s, ri, b, k);
    let full = left < b.min[k];
    let mtl = v.months_to_let(s, k);
    let tom = since.map_or(0.0, |at| max(0.0, m - at));
    with_book(s, ri, k, b.mkt(k), m, |L, _| tm::note_letting(L, ks, tom, if full { 1.0 } else { pick.take / max(1.0, pick.take + left) }, opening()));
    let lord = b.owner.filter(|_| !opening());
    if let Some(lord) = lord {
        let fee = round(face * pick.take * (term_m / 12.0) * if roll(s, ri).broker == Some(true) { EXCLUSIVE_FEE } else { TENANT_REP_FEE });
        if fee > 0.0 { s.rivals[lord].cash.0 -= fee; let id = s.rivals[lord].id.clone(); note_rival_opex(s, &id, 1, fee); }
        let mk = pick.mkt * pick.ff;
        if mtl > 0.0 { note_let(s, lord, Let::Time, tom / mtl, mk * pick.take); }
        if mk > 0.0 { note_let(s, lord, Let::Rent, eff_signed / mk, mk * pick.take); }
    }
    if let Some((_, turned)) = contest { if turned > 0.0 { with_book(s, ri, k, b.mkt(k), m, |L, _| tm::note_contest(L, eff_signed, opening())); } }
    if full {
        let r = book_mut(s, ri);
        r.vac.get_or_insert_with(JsMap::new).remove(ks);
        if let Some(x) = r.vsf.as_mut() { x.remove(ks); }
    }
    if (from_bbl.is_some() || from_player.is_some()) && !opening() {
        let from = from_bbl.or(from_player).unwrap();
        let old_rec = lots::resolve_rec(v.p, s, &mut v.snap.clone(), from);
        let pts = v.ctx.pts_of(firm.fid.map(|f| f.0));
        let old = tm::place_cost(pts, old_rec.as_ref().and_then(tm::pos_of), 1.0);
        let rent_ch = match was { Some(r) if r != 0.0 && !r.is_nan() => eff_signed / r - 1.0, _ => f64::NAN };
        let grew = if pick.take > firm.sf.0 * 1.2 { format!(" · {}k to {}k sf", to_fixed(firm.sf.0 / 1000.0, 1), to_fixed(pick.take / 1000.0, 1)) } else { String::new() };
        let line = moved_line(&b.rec.address, rent_ch, old.1, pick.d_link, old.2, pick.d_work) + &grew;
        let mut n = nums(&[("sf", pick.take), ("rentPsf", fixed(eff_signed, 2))]);
        if rent_ch.is_finite() { n.set("rentCh", JsNum(fixed(rent_ch, 3))); }
        if (old.1 - pick.d_link).is_finite() { n.set("closerM", JsNum(round(old.1 - pick.d_link))); }
        let mut ev = Ev::new("tenant.moved", format!("{} {}", firm.name, line));
        ev.a = Some(WhyEventA::Tenant); ev.aid = firm.fid.map(|f| number_to_string(f.0)); ev.name = Some(firm.name.clone()); ev.bbl = Some(from.to_string()); ev.n = Some(n);
        let why_id = why(s, ev, &[cause]);
        let to = b.rec.address.clone();
        if let Some(fb) = from_bbl {
            s.econ.streetFailed.get_or_insert_with(Vec::new).push(EconStreetFailedItem { m: JsNum(m), bbl: fb.into(), name: firm.name.clone(), fid: None, sf: firm.sf,
                r#use: as_enum(ks), why: Some(EconStreetFailedItemWhy::Left), reloc: None, to: Some(to.clone()), credit: None, whyId: Some(JsNum(why_id)) });
            if firm.sf.0 >= 8000.0 { note_tenant_move(s, firm.sf.0, &firm.name, fb, &to); }
        } else if let Some(fp) = from_player {
            if pick.take >= 8000.0 { note_tenant_move(s, pick.take, &firm.name, fp, &to); }
            let owner = b.owner.map(|o| s.rivals[o].name.clone());
            let was_at = old_rec.as_ref().map_or("one of your buildings".to_string(), |r| r.address.clone());
            // it may sign while its lease still runs (sign_ahead)
            let (who, paid) = if firm.endM.0 > m { (format!("{}, leaving your building at {was_at} in {},", firm.name, econ::month_label(firm.endM.0)), "pays") }
                else { (format!("{}, who left your building at {was_at},", firm.name), "paid") };
            let text = format!("{who} signed for {}k sf at {}{} · rent {} vs what it {paid} you.", to_fixed(pick.take / 1000.0, 1), to,
                owner.map_or(String::new(), |o| format!(" ({} building)", super::takeprivate::poss(&o))), if rent_ch.is_finite() { fmt_pct(rent_ch) } else { "n/a".into() });
            s.news.insert(0, NewsItem { q: JsNum(m), kind: NewsItemKind::Info, text, bbl: None, why: Some(JsNum(why_id)), lease: None });
        }
    }
    true
}

/// shedOffShare: the region's empty shed floor off the map, as a share of all its empty shed floor (read once a month)
fn shed_off_share(s: &GameState, v: &View, mo: &mut Month) -> f64 {
    if let Some(x) = mo.shed_off { return x; }
    let e = &s.econ;
    let k0 = "industrial";
    let (mut map_cap, mut let_map) = (0.0, 0.0);
    for ri in 0..v.rolls.len() {
        match v.at[ri].get() {
            Some(b) => if let Some(b) = b { map_cap += b.sf[2]; },
            None => if let Some(rec) = lots::resolve_rec(v.p, s, &mut v.snap.clone(), &v.rolls[ri]) { map_cap += lots::use_rentable_sf(&rec, k0); },
        }
        for t in &roll(s, ri).t { if leg_of(t) == Some(2) { let_map += t.sf.0; } }
    }
    let p_cap = e.playerNow.as_ref().and_then(|p| p.sf.get(k0)).map_or(0.0, |x| x.0);
    let p_let = e.playerNow.as_ref().and_then(|p| p.occ.get(k0)).map_or(0.0, |x| x.0);
    let off_cap = max(0.0, e.stock.get(k0).map_or(0.0, |x| x.0) - map_cap - p_cap);
    let off_occ = max(0.0, e.occupied.get(k0).map_or(0.0, |x| x.0) - let_map - p_let);
    let (av_map, av_off) = (max(0.0, map_cap + p_cap - let_map - p_let), max(0.0, off_cap - off_occ));
    let x = if av_map + av_off > 0.0 { av_off / (av_map + av_off) } else { 0.0 };
    mo.shed_off = Some(x);
    x
}

/// WHETHER ANOTHER BUILDING TAKES A FIRM FROM THE ONE IT IS IN: it is the better deal at both posted rents, and still is when its own landlord,
/// shown the offer, comes down to the least it would take. That is low for a tenant in place, whose going costs months empty and a make-ready.
/// (It went on the posted rents alone, so landlords lost tenants they would have kept for less, and moves that cost firms less to make emptied
/// shops: 62% of shop space stayed at its lease end. Kimco's retention is about 90%, its 2024 annual report,
/// https://s1.q4cdn.com/944058265/files/doc_financials/2024/ar/441211-1_3_Kimco-AR_WR.pdf.)
///
/// THE YEARS THAT GROW THE TOWN BEFORE THE FIRST DAY KEEP THE RULE THEY HAD (`opening`), here and in what a move costs and the most a tenant pays:
/// the town a player is dealt, its rents above all, is on hold. With the new one shops stood 16 months longer in larger shops on the first
/// day, and 1.37% of their floor was in the wrong trades for 1.24% (256 towns).
fn leaves_for(stay: Option<&Opt>, o: &Opt) -> bool {
    if opening() { return stay.is_none_or(|x| o.joint > x.joint); }
    stay.is_none_or(|x| { let a = o.over(x.take); a.joint > x.joint && a.joint + (a.post - a.res) > x.joint + (x.post - x.res) })
}
/// What its landlord is up against, of all the firm was shown: the best that would take it (`leaves_for`), or where none would, the one that comes nearest
fn rival(stay: &Opt, opts: &[Opt]) -> Option<usize> {
    if opening() { return opts.iter().position(|o| !o.stay); }
    let best = |of: &dyn Fn(&Opt) -> Option<f64>| opts.iter().enumerate().filter(|x| !x.1.stay).filter_map(|(i, o)| Some((i, of(o)?)))
        .fold(None, |a: Option<(usize, f64)>, x| if a.is_none_or(|a| x.1 > a.1) { Some(x) } else { a }).map(|x| x.0);
    best(&|o| leaves_for(Some(stay), o).then(|| o.over(stay.take).joint)).or_else(|| best(&|o| { let a = o.over(stay.take); Some(a.joint + a.post - a.res) }))
}
/// The rent a firm on the street stays at, bargained as the player's tenant's is: never over the most it would pay (`tm::stay_most`).
fn bargain_of(s: &mut GameState, t: &Tenant, k: usize, stay: &Opt, opts: &[Opt]) -> f64 {
    let term_m = lr::firm_term_m(&s.econ, t);
    tm::stay_bargain(&stay.side(), rival(stay, opts).map(|i| opts[i].over(stay.take)).as_ref(), tm::stay_most(&s.econ, COMM[k], stay.mkt, term_m, t))
}

/// tickStreetRolls: the town's firms live a month (on their own stream)
pub fn tick_street_rolls(s: &mut GameState, p: &P) {
    if s.econ.streetRolls.is_none() { return; }
    let key = format!("streetfirms|{}", number_to_string(s.month.0));
    flats::privately(s, &key, |s| tick_firms(s, p));
}

/// A firm's month on its own accounts: its staff, its rent's yearly step, its books. It writes the firm alone; the heads
/// it weighs in its trade's mean, and how far its books moved. For a firm on the roll in full, its books open. (`grows`:
/// `opening()`, which only the month's own thread knows.)
fn own_month(s: &GameState, t: &mut Tenant, catch: Option<f64>, ind_of: &NumMap<f64>, rows: &NumMap<usize>, grows: bool) -> (f64, f64) {
    let (hw, dz, due) = staff_and_rent(s, t, catch, ind_of, grows);
    let row = row_in(s, rows, t);
    tenant::tick_open_books(&s.econ, t, due, s.econ.creditIdx.0, row, grows);
    (hw, dz)
}
/// own_month before the firm's books: its staff and its rent's yearly step; the rent due comes last.
fn staff_and_rent(s: &GameState, t: &mut Tenant, catch: Option<f64>, ind_of: &NumMap<f64>, grows: bool) -> (f64, f64, f64) {
    let (m, ks) = (s.month.0, street::use_of(t));
    let hw = street::firm_hc(t);
    let dz = staff_month(s, t, ks, if ks == "retail" { catch } else { None }, ind_of, grows);
    let age = m - t.rentM.unwrap_or(t.startM).0;
    if !grows && age > 0.0 && age % 12.0 == 0.0 {
        let bump = match t.bumpPct { Some(b) if b.0.is_finite() => b.0, _ => T::DEFAULT_BUMP_PCT };
        t.rentPsf = JsNum(fixed(t.rentPsf.0 * (1.0 + bump / 100.0), 2));
    }
    (hw, dz, tenant::rent_bill(t, m))
}
/// What a firm's month on its own accounts moves of it, and what it adds to its trade's mean: its heads, and those by
/// how far its books moved
#[derive(Clone)]
struct Lived { staff: Option<JsNum>, emp_ind: Option<JsNum>, catch: Option<JsNum>, z_seen: Option<JsNum>, rent: JsNum, fin: Option<TenantFin>, heads: f64, moved: f64 }
impl Lived {
    fn of(t: Tenant, hw: f64, dz: f64) -> Lived {
        Lived { staff: t.staff, emp_ind: t.empInd, catch: t.catch, z_seen: t.zSeen, rent: t.rentPsf, fin: t.fin, heads: hw, moved: hw * exp(0.7 * dz) }
    }
    fn put(self, t: &mut Tenant) -> (f64, f64) {
        (t.staff, t.empInd, t.catch, t.zSeen, t.rentPsf, t.fin) = (self.staff, self.emp_ind, self.catch, self.z_seen, self.rent, self.fin);
        (self.heads, self.moved)
    }
}
/// What staying is worth to a firm whose lease is up (its liking for the place is drawn once), None where it has outgrown the building
#[allow(clippy::too_many_arguments)]
fn stay_of(s: &mut GameState, v: &View, b: &Bld, ri: usize, i: usize, t: &mut Tenant, k: usize, need: f64) -> Option<Opt> {
    let room = v.avail(s, ri, b, k);
    if street::outgrown(t, room) { return None; }
    let take = premises(b, roll(s, ri), Some(i), t, need, s.month.0);
    let term = lr::firm_term_m(&s.econ, t);
    let o = value_of(s, v, t, v.budget(s, t, k, b.sc(k)), k, b, ri, take, take, term, true, true);
    if t.tasteU.is_none() { t.tasteU = Some(JsNum(fixed(o.u, 4))); firm_mut(s, ri, i).tasteU = t.tasteU; }
    Some(o)
}
/// The covenant a firm on the street has by its books and its size today: the lower of the two
fn yearly_grade(t: &Tenant) -> f64 {
    let sized = lr::credit_of_size(street::use_of(t), t.sf.0 * super::leasedesk::suite_fit(t));
    t.fin.as_ref().map_or(sized, |f| min(sized, lr::fin_grade(f)))
}
/// Step 1 for one firm on a roll: its month (`lived`: worked out already), and whether it stays on the roll
#[allow(clippy::too_many_arguments)]
fn firm_month(s: &mut GameState, v: &View, mo: &mut Month, ri: usize, i: usize, b: &Bld, dz_acc: &mut Vec<(Sector, [f64; 2])>, lived: Option<Lived>) -> bool {
    let m = s.month.0;
    let bbl = v.rolls[ri].as_str();
    let put = |s: &mut GameState, t: &Tenant| { roll_mut(s, ri).t[i] = t.clone(); };
    let live = |s: &mut GameState, mo: &Month| {
        let mut t = roll(s, ri).t[i].clone();
        street::ensure_firm_in(s, &mut t, Some(&mo.ind_of));
        // a firm without books opens them after its staff and its rent have moved, not before
        let (hw, dz, due) = staff_and_rent(s, &mut t, b.catch, &mo.ind_of, opening());
        let open = s.econ.creditIdx.0;
        let row = row_in(s, &mo.rows, &t);
        tenant::tick_tenant_fin(&mut s.econ, &mut t, due, open, row, opening());
        (t, hw, dz)
    };
    debug_assert!(lived.as_ref().is_none_or(|x| {
        let mut kept = roll(s, ri).t[i].clone();
        let was = x.clone().put(&mut kept);
        let (t, hw, dz) = live(s, mo);
        format!("{kept:?} {was:?}") == format!("{t:?} {:?}", (hw, hw * exp(0.7 * dz)))
    }));
    let (hw, moved) = match lived {
        Some(x) => x.put(firm_mut(s, ri, i)),
        None => { let (t, hw, dz) = live(s, mo); *firm_mut(s, ri, i) = t; (hw, hw * exp(0.7 * dz)) }
    };
    if roll(s, ri).t[i].renewal.as_ref().is_some_and(|r| r.fromM.0 <= m) { renewal_starts(s, v, mo, ri, i, b); }
    let t = &roll(s, ri).t[i];
    // its covenant is read off its books once a year, as the player's tenants' is (leasingmonth.rs), not at its next renewal
    let age = m - t.rentM.unwrap_or(t.startM).0;
    if age > 0.0 && age % 12.0 == 0.0 {
        let g = yearly_grade(t);
        if t.credit.0 != g { firm_mut(s, ri, i).credit = JsNum(g); }
    }
    let t = &roll(s, ri).t[i];
    let (ks, sec, credit) = (street::use_of(t), t.sector, t.credit.0);
    let zi = match dz_acc.iter().position(|x| x.0 == sec) { Some(z) => z, None => { dz_acc.push((sec, [0.0, 0.0])); dz_acc.len() - 1 } };
    dz_acc[zi].1[0] += moved; dz_acc[zi].1[1] += hw;
    let insolvent = tenant::tenant_insolvent(t.fin.as_ref().unwrap());
    let (hc, spw, sf, over) = (street::firm_hc(t), t.spw, t.sf.0, t.endM.0 <= m);
    let fid = t.fid.unwrap().0;
    let fails = mo.fail_of(credit);
    let mut u = 0.0;
    if insolvent || { u = draws::rng(s); u < fails } {
        let t = roll(s, ri).t[i].clone();
        if let Some(k) = comm_ix(ks) { mo.lost[k] += street::firm_hc(&t); }
        let why_id = if t.sf.0 >= 8000.0 { Some(why_firm_dark(s, &t, bbl)) } else { None };
        s.econ.streetFailed.get_or_insert_with(Vec::new).push(EconStreetFailedItem { m: JsNum(m), bbl: bbl.into(), name: t.name.clone(), fid: t.fid, sf: t.sf,
            r#use: as_enum(ks), why: Some(EconStreetFailedItemWhy::Dark), reloc: None, to: None, credit: Some(t.credit), whyId: why_id.map(JsNum) });
        let fs = s.econ.failedSf.get_or_insert_with(|| nums(&[("office", 0.0), ("retail", 0.0), ("multifamily", 0.0), ("industrial", 0.0)]));
        let was = fs.get(ks).map_or(f64::NAN, |x| x.0);
        fs.set(ks, JsNum(was + t.sf.0));
        mo.seeking.remove(&key(fid));
        vacate(s, mo, ri, ks, t.sf.0);
        return false;
    }
    if owners_settle_on_closing(&roll(s, ri).t[i], u, fails) { firm_mut(s, ri, i).nonRenewWhy = Some(CLOSING.into()); }
    let Some(k) = comm_ix(ks) else { return true };
    let mine = mo.seeking.get(&key(fid)).copied();
    // one waiting for a building to open, or for the player's answer, stays where it is, month to month once its lease is up
    if mo.held.any(fid) {
        if mine.is_none() && mo.held.signed(fid) {
            let (want, rent) = (hc * street::lvl_now(&mut s.econ, ks) * ord(spw, 1.0), roll(s, ri).t[i].rentPsf);
            let list = s.econ.seekers.as_mut().unwrap();
            list.push(Seeker { fid: JsNum(fid), r#use: as_enum(ks), want: JsNum(round(want)), since: JsNum(m), why: SeekerWhy::Move,
                from: Some(bbl.into()), t: None, tourM: None, fromPlayer: None, was: Some(SeekerWas { rent }), whyId: None, midLease: None, startup: None });
            mo.seeking.insert(key(fid), list.len() - 1);
        }
        // (a building that leaves the street sends on the firms with a month still to run)
        if roll(s, ri).t[i].endM.0 <= m + 1.0 { firm_mut(s, ri, i).endM = JsNum(m + 2.0); }
        return true;
    }
    // firm_need_now, firm_need: the firm is on the roll in full already
    let need = hc * street::lvl_now(&mut s.econ, ks) * if mine.is_some() || over { street::rent_spw(&mut s.econ, ks) } else { ord(spw, 1.0) };
    // the feet it would stay on
    let keeps = if mine.is_some() || over { hc * street::lvl_now(&mut s.econ, ks) * street::stay_spw(&mut s.econ, ks, spw) } else { need };
    // most firms, most months: a lease still running and room enough
    // (one with a renewal signed ahead has settled its room till that starts)
    if mine.is_none() && !over && (roll(s, ri).t[i].renewal.is_some() || !(need > sf * 1.5) || is_closing(&roll(s, ri).t[i])) { return true; }
    let mut t = roll(s, ri).t[i].clone();
    // one that had signed for other space before the player sold this building (`sign_ahead`) goes when its lease here ends
    if let Some(next) = t.next.as_ref().filter(|_| mine.is_none()) {
        if !over { return true; }
        // (what it signed for may be going up still)
        let to = next.bbl.clone();
        if super::devlease::waits_for_job(s, &mut t, m + 2.0) { put(s, &t); return true; }
        if move_in(s, v.p, &t) {
            let to = lots::resolve_rec(v.p, s, &mut v.snap.clone(), &to).map(|r| r.address);
            s.econ.streetFailed.get_or_insert_with(Vec::new).push(EconStreetFailedItem { m: JsNum(m), bbl: bbl.into(), name: t.name.clone(), fid: t.fid, sf: t.sf,
                r#use: as_enum(ks), why: Some(EconStreetFailedItemWhy::Left), reloc: None, to, credit: None, whyId: None });
            vacate(s, mo, ri, ks, t.sf.0);
            return false;
        }
        t.next = None;
    }
    if let Some(si) = mine {
        s.econ.seekers.as_mut().unwrap()[si].want = JsNum(round(need));
        if t.endM.0 <= m {
            mo.seeking.remove(&key(fid));
            let stay = stay_of(s, v, b, ri, i, &mut t, k, keeps);
            let opts = shop(s, v, &t, k, round(need), Some(bbl), stay, true, true);
            let at = match &stay { Some(x) => rival(x, &opts), None => (!opts.is_empty()).then_some(0) };
            if let Some(best) = at.map(|a| &opts[a]).filter(|o| leaves_for(stay.as_ref(), o)) {
                let (was, why_id) = { let sk = &s.econ.seekers.as_ref().unwrap()[si]; (sk.was.as_ref().map(|w| w.rent.0), sk.whyId.map(|w| w.0)) };
                if sign_at(s, v, &t, k, best, opts.get(if at == Some(0) { 1 } else { 0 }), round(need), Some(bbl), None, was, why_id, None) {
                    vacate(s, mo, ri, ks, t.sf.0);
                    return false;
                }
            }
            let deal = stay.as_ref().map(|o| (o.ask, bargain_of(s, &t, k, o, &opts), o.ff));
            let L = book_of(s, ri, k, b.mkt(k), m);
            let gave = renew_in_place(s, v, b, ri, i, &mut t, keeps, deal, &L);
            put(s, &t);
            renewed(s, b, mo, ri, &t, gave);
        }
        return true;
    }
    if t.endM.0 <= m {
        if is_closing(&t) {
            mo.lost[k] += street::firm_hc(&t);
            let why_id = if t.sf.0 >= 5000.0 && !opening() {
                let mut ev = Ev::new("tenant.closed", format!("{} closed at lease end · {}k sf · {CLOSING}", t.name, to_fixed(t.sf.0 / 1000.0, 1)));
                ev.a = Some(WhyEventA::Tenant); ev.aid = Some(number_to_string(fid)); ev.name = Some(t.name.clone()); ev.bbl = Some(bbl.into());
                ev.n = Some(nums(&[("sf", t.sf.0), ("rentYr", round(t.rentPsf.0 * t.sf.0))]));
                let c = why_tenant_books(s, &t);
                Some(why(s, ev, &[Some(c)]))
            } else { None };
            s.econ.streetFailed.get_or_insert_with(Vec::new).push(EconStreetFailedItem { m: JsNum(m), bbl: bbl.into(), name: t.name.clone(), fid: t.fid, sf: t.sf,
                r#use: as_enum(ks), why: Some(EconStreetFailedItemWhy::Dark), reloc: None, to: None, credit: None, whyId: why_id.map(JsNum) });
            vacate(s, mo, ri, ks, t.sf.0);
            return false;
        }
        let mut leaves = false;
        let mut mover = false;
        if k == 2 && draws::rng(s) < SHED_MOVE {
            mover = true;
            let share = shed_off_share(s, v, mo);
            let acc = ord(s.econ.shedOffAcc, 0.0) + share;
            leaves = acc >= 1.0;
            s.econ.shedOffAcc = Some(JsNum(if leaves { acc - 1.0 } else { acc }));
        }
        if !mover {
            let stay0 = stay_of(s, v, b, ri, i, &mut t, k, keeps);
            let pays = stay0.as_ref().is_some_and(|o| o.joint + o.post - o.res >= 0.0);
            leaves = stay0.is_some() && !pays && shop(s, v, &t, k, round(need), Some(bbl), None, true, true).is_empty();
        }
        if leaves {
            mo.lost[k] += street::firm_hc(&t);
            let why_id = if t.sf.0 >= 5000.0 && !opening() {
                let ind = t.ind.map(|x| x.0).or_else(|| mo.ind_of.get(&key(fid)).copied());
                let ratio = idx(ind).and_then(|i| s.econ.islandFill.as_ref().and_then(|v| v.get(i))).map_or(1.0, |v| v.0);
                let text = format!("{} left the city at lease end · {}k sf{}", t.name, to_fixed(t.sf.0 / 1000.0, 1),
                    if ratio > 1.05 { format!(" · its trade has {}% more firms here than work", number_to_string(round((ratio - 1.0) * 100.0))) } else { String::new() });
                let mut ev = Ev::new("tenant.leftTown", text);
                ev.a = Some(WhyEventA::Tenant); ev.aid = Some(number_to_string(fid)); ev.name = Some(t.name.clone()); ev.bbl = Some(bbl.into());
                ev.n = Some(nums(&[("sf", t.sf.0), ("rentYr", round(t.rentPsf.0 * t.sf.0)), ("firmsPerWork", fixed(ratio, 2))]));
                let c = why_tenant_books(s, &t);
                Some(why(s, ev, &[Some(c)]))
            } else { None };
            s.econ.streetFailed.get_or_insert_with(Vec::new).push(EconStreetFailedItem { m: JsNum(m), bbl: bbl.into(), name: t.name.clone(), fid: t.fid, sf: t.sf,
                r#use: as_enum(ks), why: Some(EconStreetFailedItemWhy::Left), reloc: if mover { Some(true) } else { None }, to: None, credit: None, whyId: why_id.map(JsNum) });
            vacate(s, mo, ri, ks, t.sf.0);
            return false;
        }
        let stay = stay_of(s, v, b, ri, i, &mut t, k, keeps);
        let outgrown = stay.is_none();
        let opts = shop(s, v, &t, k, round(need), Some(bbl), stay, true, false);
        let best_moves = stay.as_ref().and_then(|x| rival(x, &opts)).is_some_and(|i| leaves_for(stay.as_ref(), &opts[i]));
        if outgrown || mover || best_moves {
            let sk = Seeker { fid: JsNum(fid), r#use: as_enum(ks), want: JsNum(round(need)), since: JsNum(m), why: as_enum(if outgrown { "grow" } else { "move" }),
                from: Some(bbl.into()), t: None, tourM: None, fromPlayer: None, was: Some(SeekerWas { rent: t.rentPsf }), whyId: None, midLease: None, startup: None };
            let list = s.econ.seekers.as_mut().unwrap();
            list.push(sk);
            mo.seeking.insert(key(fid), list.len() - 1);
            t.endM = JsNum(m + HOLDOVER_M);
            put(s, &t);
        } else {
            let deal = stay.as_ref().map(|o| (o.ask, bargain_of(s, &t, k, o, &opts), o.ff));
            let L = book_of(s, ri, k, b.mkt(k), m);
            let gave = renew_in_place(s, v, b, ri, i, &mut t, keeps, deal, &L);
            put(s, &t);
            renewed(s, b, mo, ri, &t, gave);
        }
    } else if need > t.sf.0 * 1.5 {
        let room = v.avail(s, ri, b, k);
        if room >= need - t.sf.0 {
            t.sf = JsNum(premises(b, roll(s, ri), Some(i), &t, need, m));
            put(s, &t);
        } else if ord(t.staff, 1.0) > max(0.2, ord(t.staffSign, 1.0)) * 1.5 {
            let sk = Seeker { fid: JsNum(fid), r#use: as_enum(ks), want: JsNum(round(need)), since: JsNum(m), why: SeekerWhy::Grow,
                from: Some(bbl.into()), t: None, tourM: None, fromPlayer: None, was: None, whyId: None, midLease: Some(true), startup: None };
            let list = s.econ.seekers.as_mut().unwrap();
            list.push(sk);
            mo.seeking.insert(key(fid), list.len() - 1);
        }
    }
    true
}

/// What a firm looking around was shown, less what is no better than staying where it is: its lease there is up, and its landlord would
/// have it stay. (It took the best of a month's list whatever that was.) One with no room to stay takes the best there is.
fn beats_staying(s: &mut GameState, v: &View, sk: &Seeker, firm: &Tenant, k: usize, mut opts: Vec<Opt>) -> Vec<Opt> {
    // (a shed firm that set out was moving whatever it was shown: `SHED_MOVE`)
    if opening() || sk.why != SeekerWhy::Move || k == 2 || opts.is_empty() { return opts; }
    let Some(ri) = sk.from.as_deref().and_then(|f| roll_ix(s, f)) else { return opts };
    let Some(i) = roll(s, ri).t.iter().position(|t| t.fid.map(|x| x.0) == Some(sk.fid.0)) else { return opts };
    let Some(b) = v.seen(ri) else { return opts };
    let need = street::need_of(&mut s.econ, firm);
    let stay = stay_of(s, v, b, ri, i, &mut firm.clone(), k, need);
    opts.retain(|o| leaves_for(stay.as_ref(), o));
    opts
}

struct Bidder { si: usize, firm: Tenant, k: usize, opts: Vec<Opt>, at: usize }

fn tick_firms(s: &mut GameState, p: &P) {
    let m = s.month.0;
    if s.econ.seekers.is_none() { s.econ.seekers = Some(Vec::new()); }
    let mut v = View::new(s, p);
    v.give_budgets(s);
    // from here on every change to a roll is counted (roll_mut, book_mut, firm_mut): what is read of one stands until its count moves
    v.keep = true;
    let v = v;
    let n_rolls = v.rolls.len();
    TOUCHED.with(|t| *t.borrow_mut() = Touched { of: vec![Moves { all: 1, look: 1, floor: 1 }; n_rolls], floors: Vec::new() });
    let mut mo = Month { handed: [0.0; 3], lost: [0.0; 3], seeking: NumMap::default(), ind_of: industry_map(s), rows: row_map(s), shed_off: None, names: OPENING_NAMES.with(|n| n.borrow_mut().take()).unwrap_or_default(), held: super::devlease::Held::of(s), fail: Vec::new() };
    for (i, k) in s.econ.seekers.as_ref().unwrap().iter().enumerate() { mo.seeking.insert(key(k.fid.0), i); }
    let mut dz_acc: Vec<(Sector, [f64; 2])> = Vec::new();
    let n_ind = T::INDUSTRY_IDS.len();

    // ---- 1. the firms in the street's buildings: books, failures, expiries
    // Each firm's month on its own accounts is worked out first, shared out a run of rolls at a time: it reads only itself
    // and what this step leaves alone (its trade's sales, the rates, its links, the catchments). It goes on the roll in the
    // firm's turn, as a building's worth is read off the rents on its roll. A firm not on its roll in full, or that signs
    // into one during the step, lives its month in its turn.
    const RUN: usize = 32;
    let mut firms: Vec<usize> = Vec::with_capacity(n_rolls);
    let mut lived = {
        let (st, ind_of, rows, at, grows): (&GameState, _, _, _, _) = (s, &mo.ind_of, &mo.rows, &v.at, opening());
        let runs = lanes::each(n_rolls.div_ceil(RUN), 1, |c| {
            let (mut floors, mut out) = (Vec::with_capacity(RUN), Vec::new());
            for ri in c * RUN..n_rolls.min((c + 1) * RUN) {
                let r = roll(st, ri);
                let catch = at[ri].get().and_then(|b| b.as_ref()?.catch);
                floors.push((r.t.len(), Floor { v: 1, ..Floor::read(r, m) }));
                out.extend(r.t.iter().map(|t| {
                    if t.fid.is_none() || t.staffSign.is_none() || t.hcRef.is_none() || t.fin.is_none() || (t.ind.is_none() && street::use_of(t) != "multifamily") { return None; }
                    let mut t = t.clone();
                    let (hw, dz) = own_month(st, &mut t, catch, ind_of, rows, grows);
                    Some(Lived::of(t, hw, dz))
                }));
            }
            (floors, out)
        });
        let mut lived = Vec::with_capacity(runs.len());
        for (floors, out) in runs {
            for (n, f) in floors { v.floor[firms.len()].set(f); firms.push(n); }
            lived.push(out);
        }
        lived.into_iter().flatten()
    };
    let mut keep: Vec<bool> = Vec::new();
    for ri in 0..n_rolls {
        // (one a firm of the roll as the step began)
        let mut lived = lived.by_ref().take(firms[ri]);
        let Some(b) = v.bld(s, ri) else { lived.for_each(drop); continue };
        if roll(s, ri).ready.is_some() {
            let r = roll_mut(s, ri);
            let rs = r.ready.as_mut().unwrap();
            rs.retain(|x| x.readyM.0 > m);
            if rs.is_empty() { r.ready = None; }
        }
        let n = roll(s, ri).t.len();
        debug_assert!(n >= firms[ri], "a firm left {} before its roll's turn", v.rolls[ri]);
        keep.clear();
        for i in 0..n { keep.push(firm_month(s, &v, &mut mo, ri, i, b, &mut dz_acc, lived.next().flatten())); }
        if !keep.contains(&false) { continue; }
        // the leases signed into this roll while its own firms were read stay with it
        let mut i = 0;
        roll_mut(s, ri).t.retain(|_| { i += 1; keep.get(i - 1) != Some(&false) });
    }
    // Seekers whose firm is gone; new firms that ran out of patience.
    {
        let lost_add: Vec<(usize, f64)> = s.econ.seekers.as_ref().unwrap().iter()
            .filter(|k| k.t.is_some() && !mo.held.any(k.fid.0) && k.from.as_deref().is_none_or(|f| f.is_empty()) && k.why != SeekerWhy::New && m - k.since.0 > PATIENCE_M[ki(k.r#use.as_str())])
            .map(|k| (ki(k.r#use.as_str()), street::firm_hc(k.t.as_ref().unwrap()))).collect();
        for (k, h) in lost_add { mo.lost[k] += h; }
        let list = s.econ.seekers.take().unwrap();
        let rolls = s.econ.streetRolls.as_ref().unwrap();
        let mut out = Vec::new();
        for (i, k) in list.into_iter().enumerate() {
            let from = k.from.as_deref().filter(|f| !f.is_empty());
            let ok = mo.seeking.get(&key(k.fid.0)) == Some(&i)
                && match from { Some(f) => rolls.get(f).is_some_and(|r| r.t.iter().any(|t| t.fid.map(|x| x.0) == Some(k.fid.0))), None => k.t.is_some() }
                && ((from.is_some() && k.midLease != Some(true)) || mo.held.any(k.fid.0) || m - k.since.0 <= PATIENCE_M[ki(k.r#use.as_str())]);
            // the months it waits for its building are not months of looking
            if ok { let wait = if mo.held.signed(k.fid.0) { 1.0 } else { 0.0 }; out.push(Seeker { since: JsNum(k.since.0 + wait), ..k }); }
        }
        s.econ.seekers = Some(out);
        let n = s.econ.seekers.as_ref().unwrap().len();
        for i in 0..n {
            let Some(mut t) = s.econ.seekers.as_mut().unwrap()[i].t.take() else { continue };
            let u = s.econ.seekers.as_ref().unwrap()[i].r#use.as_str();
            let want = round(firm_need_now(s, &mut t, &mo.ind_of));
            t.spw = Some(JsNum(street::rent_spw(&mut s.econ, u)));
            let sk = &mut s.econ.seekers.as_mut().unwrap()[i];
            sk.want = JsNum(want); sk.t = Some(t);
        }
    }

    // ---- 2. space and headcount by class, and the firms that form
    let mut space: Vec<EconStreetSpaceEntry> = (0..3).map(|_| EconStreetSpaceEntry { r#let: JsNum(0.0), cap: JsNum(0.0), seek: JsNum(0.0), ratio: None,
        byBand: Some(EconStreetSpaceEntryByBand { stock: vec![JsNum(0.0); N_BANDS as usize], occ: vec![JsNum(0.0); N_BANDS as usize] }), excess: None, turned: None }).collect();
    let mut scores: [Vec<(f64, f64)>; 3] = [Vec::new(), Vec::new(), Vec::new()];
    for ri in 0..v.rolls.len() {
        let Some(b) = v.bld(s, ri) else { continue };
        for k in 0..3 {
            if !b.has(k) { continue; }
            let c = b.cap(k);
            let l = v.floor(s, ri).held[k];
            let band = band_of(b.sc(k)) as usize;
            let sp = &mut space[k];
            sp.cap.0 += c; sp.r#let.0 += l;
            let bb = sp.byBand.as_mut().unwrap();
            bb.stock[band].0 += c; bb.occ[band].0 += min(c, l);
            scores[k].push((b.sc(k), c));
        }
    }
    {
        let mut hs = std::mem::replace(&mut s.holdings, JsMap::new());
        for (_, h) in hs.0.iter_mut() { for t in h.tenants.iter_mut() { if comm_ix(street::use_of(t)).is_some() { street::ensure_firm_in(s, t, Some(&mo.ind_of)); } } }
        s.holdings = hs;
    }
    for sk in s.econ.seekers.as_ref().unwrap() { if sk.t.is_some() && !mo.held.signed(sk.fid.0) { space[ki(sk.r#use.as_str())].seek.0 += sk.want.0; } }
    {
        let mut dz = JsMap::new();
        for (sec, [a, w]) in &dz_acc { dz.set(sec.as_str(), JsNum(if *w > 0.0 && *a > 0.0 { log(a / w) / 0.7 } else { 0.0 })); }
        s.econ.dzBar = Some(dz);
        let mut prev = JsMap::new();
        if let Some(fb) = s.econ.firmBooks.as_ref() { for (sec, b) in fb.0.iter() { prev.set(sec, b.emp); } }
        s.econ.tradeEmpPrev = Some(prev);
        lr::note_trade_jobs(&mut s.econ);
    }
    let mut named: [Vec<f64>; 3] = [vec![0.0; n_ind], vec![0.0; n_ind], vec![0.0; n_ind]];
    let mut firms = vec![0.0; n_ind];
    // the staff of each trade's office companies and shops with no place yet
    let mut looking = [vec![0.0; n_ind], vec![0.0; n_ind]];
    let mut stuck = [vec![0.0; n_ind], vec![0.0; n_ind]];
    let mut need_sf = [0.0; 3];
    let mut movers: [Option<(String, f64)>; 3] = [None, None, None];
    let mut jobs = 0.0;
    let mut let_sheds = 0.0;
    {
        let mut add = |s: &mut GameState, t: &mut Tenant, holds: bool, space: &mut Vec<EconStreetSpaceEntry>| {
            let ks = street::use_of(t);
            let Some(k) = comm_ix(ks) else { return };
            let heads = tm::tenant_heads(t);
            let ind = t.ind.map(|x| x.0).or_else(|| t.fid.and_then(|f| mo.ind_of.get(&key(f.0)).copied()));
            let need = firm_need(s, t, &mo.ind_of);
            let held = if holds && k == 1 && need > 0.0 { min(1.0, t.sf.0 / need) } else { 1.0 };
            if let Some(i) = idx(ind) { if i < n_ind { named[k][i] += heads * held; firms[i] += 1.0; if k < 2 && !holds { looking[k][i] += heads * held; } } }
            jobs += heads;
            need_sf[k] += need;
            if holds { let sp = &mut space[k]; sp.excess = Some(JsNum(ord(sp.excess, 0.0) + max(0.0, t.sf.0 - need))); }
            let d = heads - ord(t.hdNote, 0.0);
            if movers[k].as_ref().is_none_or(|mv| d.abs() > mv.1.abs()) { movers[k] = Some((t.name.clone(), d)); }
        };
        let mut rolls = s.econ.streetRolls.take().unwrap();
        for (_, r) in rolls.0.iter_mut() { for t in r.t.iter_mut() {
            add(s, t, true, &mut space);
            if leg_of(t) == Some(2) { let_sheds += t.sf.0; }
        } }
        s.econ.streetRolls = Some(rolls);
        let mut hs = std::mem::replace(&mut s.holdings, JsMap::new());
        for (_, h) in hs.0.iter_mut() { for t in h.tenants.iter_mut() { add(s, t, true, &mut space); } }
        s.holdings = hs;
        let mut sks = s.econ.seekers.take().unwrap();
        for sk in sks.iter_mut() { if let Some(t) = sk.t.as_mut() {
            add(s, t, false, &mut space);
            // AN OFFICE COMPANY OR A SHOP THAT HAS SEARCHED ITS MONTHS AND FOUND NO ROOM does its trade's work nowhere here: others may be founded for it. A few
            // very large ones, waiting for a block no building has, else kept the town's small offices empty (looking for 3.3m feet over eight towns
            // at year 10 against 1.4m, and 3.7 points more of the offices empty).
            let k = ki(street::use_of(t));
            if k < 2 && m - sk.since.0 >= SEARCH_M[k] && !mo.held.any(sk.fid.0) {
                if let Some(i) = idx(t.ind.map(|x| x.0)).filter(|i| *i < n_ind) { stuck[k][i] += tm::tenant_heads(t); }
            }
        } }
        s.econ.seekers = Some(sks);
    }
    for k in 0..2 { for i in 0..n_ind { let x = min(stuck[k][i], looking[k][i]); named[k][i] -= x; looking[k][i] -= x; } }
    s.econ.firmJobs = Some(JsNum(round(jobs)));
    if !opening() { for k in 0..3 {
        if !note_demand(s, COMM[k], need_sf[k], &named[k], movers[k].as_ref()) { continue; }
        let mark = |t: &mut Tenant| { if street::use_of(t) == COMM[k] { t.hdNote = Some(JsNum(fixed(tm::tenant_heads(t), 2))); } };
        for (_, r) in s.econ.streetRolls.as_mut().unwrap().0.iter_mut() { r.t.iter_mut().for_each(mark); }
        for (_, h) in s.holdings.0.iter_mut() { h.tenants.iter_mut().for_each(mark); }
        for sk in s.econ.seekers.as_mut().unwrap().iter_mut() { if let Some(t) = sk.t.as_mut() { mark(t); } }
    } }
    let mut gap: [Vec<f64>; 3] = [vec![0.0; n_ind], vec![0.0; n_ind], vec![0.0; n_ind]];
    let mut want = [0.0; 3];
    // the offices and shops let to trades past what their work here needs
    let mut over_sf = [0.0; 2];
    let need: [Vec<f64>; 3] = COMM.map(|ks| trades::floor_need(&s.econ, ks));
    let mut tgt: Option<Vec<f64>> = s.econ.eco.as_ref().and_then(|e| e.target.as_ref()).map(|t| t.iter().map(|x| x.0).collect());
    if let Some(tg) = tgt.as_mut() {
        recount_stores(s);
        if s.econ.islandHeld0.is_none() {
            s.econ.islandHeld0 = Some(tg.iter().enumerate().map(|(i, v)| {
                let tot = named[0].get(i).copied().unwrap_or(f64::NAN) + named[1].get(i).copied().unwrap_or(f64::NAN) + named[2].get(i).copied().unwrap_or(f64::NAN);
                JsNum(if *v > 0.0 && tot > 0.0 { fixed(min(1.0, tot / v), 4) } else { 1.0 })
            }).collect());
        }
        if s.econ.floorShare.is_none() { count_unasked(s, tg, &named); }
        // the heads each trade may go on holding on a floor: its first count, moved with its jobs since
        let mut kept: [Vec<f64>; 3] = [vec![0.0; n_ind], vec![0.0; n_ind], vec![0.0; n_ind]];
        for i in 0..n_ind {
            let tot = named[0][i] + named[1][i] + named[2][i];
            let want0 = tg.get(i).copied().unwrap_or(f64::NAN) * s.econ.islandHeld0.as_ref().and_then(|h| h.get(i)).map_or(1.0, |x| x.0);
            for k in 0..3 { kept[k][i] = want0 * if tot > 0.0 { named[k][i] / tot } else if floor_of(i) == COMM[k] { 1.0 } else { 0.0 }; }
        }
        // ONE SHARE A FLOOR: the part of the floor the whole town needs that stands on these streets, taken once. Every
        // trade is due that same part of its own need, so the mix on the streets follows the town's jobs.
        if s.econ.floorShare.is_none() {
            let mut share = JsMap::new();
            for k in 0..3 {
                let held: f64 = (0..n_ind).map(|i| kept[k][i] * sf_head(i, COMM[k])).sum();
                let all: f64 = need[k].iter().sum();
                share.set(COMM[k], JsNum(if all > 0.0 { held / all } else { 0.0 }));
            }
            s.econ.floorShare = Some(share);
        }
        let mut due_all = vec![0.0; n_ind];
        for k in 0..3 {
            let share = mget(&s.econ.floorShare, COMM[k]).unwrap_or(0.0);
            // OVER is floor a trade was first counted with past its due. The others are short by as much, and take it as
            // its firms leave: until then it is let, and no newcomer is formed for it.
            let (mut over, mut short) = (0.0, 0.0);
            for i in 0..n_ind {
                let hd = sf_head(i, COMM[k]);
                let due = share * need[k][i] / hd;
                due_all[i] += due;
                want[k] += due * hd;
                gap[k][i] = max(0.0, due - named[k][i]);
                if k < 2 { over_sf[k] += max(0.0, named[k][i] - looking[k][i] - max(due, kept[k][i])) * hd; }
                over += max(0.0, min(kept[k][i], named[k][i]) - due) * hd;
                short += gap[k][i] * hd;
            }
            let open = if short > 0.0 { max(0.0, 1.0 - over / short) } else { 0.0 };
            for g in gap[k].iter_mut() { *g *= open; }
        }
        // whole firms cannot match a share to the foot: a trade past its due by less than half a firm of its own is not over
        let fill = (0..n_ind).map(|i| {
            let tot = named[0][i] + named[1][i] + named[2][i];
            let limit = max(kept[0][i] + kept[1][i] + kept[2][i], due_all[i] + tot / (2.0 * max(1.0, firms[i])));
            JsNum(if limit > 0.0 { tot / limit } else { 1.0 })
        }).collect();
        s.econ.islandFill = Some(fill);
        if !opening() { street::note_sales(&mut s.econ, (0..n_ind).map(|i| {
            let tot = named[0][i] + named[1][i] + named[2][i];
            (i, if named[1][i] > 0.0 { tg.get(i).copied().unwrap_or(0.0) * named[1][i] / tot } else { 0.0 })
        }).filter(|x| x.1 > 0.0)); }
    }
    let mut suites: [Vec<(f64, f64)>; 3] = [Vec::new(), Vec::new(), Vec::new()];
    // THE SMALL PLACES STANDING EMPTY, by use: a whole shop or office under the feet a suite is cut to, the player's among them (the feet of each)
    let mut little: [Vec<f64>; 2] = [Vec::new(), Vec::new()];
    let is_little = |a: f64| a < T::COMMERCIAL_SUITE_MIN;
    // the most offices, and the most shop space, any one building on these streets has: a company that needs more than all of it sets up elsewhere
    let mut largest = [0.0; 2];
    for ri in 0..v.rolls.len() {
        let Some(b) = v.seen(ri) else { continue };
        for k in 0..3 {
            if !b.has(k) { continue; }
            let a = v.avail(s, ri, b, k);
            if a >= b.min[k] { suites[k].push((a, b.sc(k))); if k < 2 && is_little(a) { little[k].push(a); } }
        }
        for k in 0..2 { largest[k] = max(largest[k], b.cap(k)); }
    }
    for k in 0..2 { little[k].extend(v.player[k].iter().map(|p| p.avail).filter(|a| is_little(*a))); }
    for (bbl, _) in s.holdings.0.iter() { if let Some(rec) = v.p.get(bbl) { for k in 0..2 { largest[k] = max(largest[k], lots::use_rentable_sf(rec, COMM[k])); } } }
    for k in 0..3 {
        let ks = COMM[k];
        // the feet each trade holds or is looking for, at the feet a head takes
        let mut have_sf: Vec<f64> = (0..n_ind).map(|i| named[k][i] * sf_head(i, ks)).collect();
        let have: f64 = have_sf.iter().fold(0.0, |a, x| a + x);
        space[k].ratio = Some(JsNum(if tgt.is_some() && want[k] > 0.0 { have / want[k] } else { 1.0 }));
        if scores[k].is_empty() { continue; }
        // THE OPENING ONLY: the street grown to the feet its opening space market says are held
        let mut fill = 0.0;
        // what of the floor the whole town needs from a trade is on these streets
        let mut here = mget(&s.econ.floorShare, ks).unwrap_or(0.0);
        if let (true, Some(r)) = (opening(), opening_ref(k)) {
            let p_cap = s.econ.playerNow.as_ref().and_then(|p| p.sf.get(ks)).map_or(0.0, |x| x.0);
            let share = min(1.0, (space[k].cap.0 + p_cap) / max(1.0, s.econ.stock.get(ks).map_or(f64::NAN, |x| x.0)));
            fill = max(0.0, r * share - space[k].r#let.0 - space[k].seek.0) / FORM_M[k];
            here = r * share / max(1e-9, need[k].iter().sum());
            if space[k].r#let.0 * OPENING_GROW >= r * share { OPENING_STOOD.with(|o| { let mut x = o.get(); x[k] = true; o.set(x); }); }
        }
        let mut shed_movers = 0.0;
        if k == 2 && !opening() { if let Some(off_want) = mget(&s.econ.offWant, ks) {
            let e = &s.econ;
            let p_cap = e.playerNow.as_ref().and_then(|p| p.sf.get(ks)).map_or(0.0, |x| x.0);
            let p_let = e.playerNow.as_ref().and_then(|p| p.occ.get(ks)).map_or(0.0, |x| x.0);
            let map_cap = space[k].cap.0 + p_cap;
            let occ_all = e.occupied.get(ks).map_or(0.0, |x| x.0);
            let off_cap = max(0.0, e.stock.get(ks).map_or(0.0, |x| x.0) - map_cap);
            let off_occ = max(0.0, occ_all - let_sheds - p_let);
            let (av_map, av_off) = (max(0.0, map_cap - let_sheds - p_let), max(0.0, off_cap - off_occ));
            let growth = max(0.0, off_want - ord(e.shedRefPrev, off_want));
            s.econ.shedRefPrev = Some(JsNum(off_want));
            let pool = off_occ * SHED_MOVE / 60.0 + growth;
            shed_movers = pool * av_map / max(1.0, av_map + av_off) / street::lvl_now(&mut s.econ, ks);
        } }
        let mut gap_sf = 0.0;
        for i in 0..n_ind { gap_sf += gap[k][i] * sf_head(i, ks); }
        // A firm that closes leaves its customers behind it: as much is founded this month, and the rest of what the trades are short of comes
        // over the months it takes to form a firm. What a new firm can pay is asked where it signs, of its own books (View::worth), and not
        // here off its trade's usual margin.
        let lost_k = mo.lost[k];
        let mut form = (if k == 2 && !opening() { shed_movers } else { 0.0 }) + fill + lost_k
            + if tgt.is_some() { max(0.0, gap_sf - lost_k) / FORM_M[k] } else { 0.0 };
        // AN OFFICE COMPANY OR A SHOP COMES AT ITS TRADE'S OWN SIZES (trades::Sizes), none larger than its whole trade here, and at its full size though that is
        // more than the month has room for. Once it is in, the town has that much more than its work needs, and less is founded until it evens out.
        let sizes_from = |least: f64| -> Vec<Option<trades::Sizes>> { (0..n_ind).map(|i| if k < 2 && need[k][i] > 0.0 { trades::Sizes::of(i, ks, least, min(largest[k], here * need[k][i])) } else { None }).collect() };
        // A BUSINESS TOO SMALL FOR A CUT SUITE OPENS WHERE A SMALL PLACE IS EMPTY, one for each that nobody that small is looking for already; with none
        // it stays at home or in another town, as one too large does. Nearly half of US shops have under 5 staff (trades::WORKPLACES). With every
        // company founded at 2,000 feet or more, a shop under that was let only to a firm that needed up to twice the room: a fifth of the small
        // towns' stood empty (10 towns, 25 years), against a twentieth of all their shops.
        let mut rooms = if k < 2 { little[k].len() as f64 - s.econ.seekers.iter().flatten().filter(|x| x.r#use.as_str() == ks && is_little(x.want.0) && !mo.held.signed(x.fid.0)).count() as f64 } else { 0.0 };
        let cut = sizes_from(T::COMMERCIAL_SUITE_MIN);
        let whole = if rooms > 0.0 { sizes_from(little[k].iter().copied().fold(f64::INFINITY, min)) } else { Vec::new() };
        if k < 2 { form -= over_sf[k] / FORM_M[k]; }
        if !(form > 0.0) { continue; }
        let cap_all = scores[k].iter().fold(0.0, |a, x| a + x.1);
        // A STAND-IN FOR ECONOMY'S FIX. The stop at 60 new firms a use a month is a rail: it binds in Great City's opening
        // and on the handmade Manhattan it held whole uses empty (73% of its offices opened vacant). Economy's branch
        // removes it for every town and moves rents in towns people play today, so it waits for the owner. Until then the
        // stop stays where it was in every generated town (the largest of 58 dealt has 6,507 lots) and a map past 10,000
        // lots has none: its firms form until the floor they want is taken. Delete this with Economy's fix.
        let stop = if s.totalLots.0 > 10_000.0 { u32::MAX } else { 60 };
        // where each trade stands in what its firms spend a foot on rent, among the feet the use's firms hold
        // (the first firms of a new town: among the feet the town needs)
        let spend = (k != 2).then(|| {
            tm::trade_spend(ks, if have > 0.0 { &have_sf } else { &need[k] })
        });
        let mut guard = 0u32;
        while guard < stop && form > 0.0 {
            guard += 1;
            let mut q = 50.0;
            let sizes = if rooms > 0.0 { &whole } else { &cut };
            // A shop or an office firm is founded in a trade, draws what it spends on rent around that trade's place in the town, and shops for places
            // worth that. A shop keeps the budget; an office firm the quality of building. A shed firm picks a building's quality, and its trade is drawn after.
            // (its trade is picked as if it were of the trade's average size: how large it is waits on where it looks)
            let ind_b = if spend.is_some() { match trades::trade_for(&have_sf, &need[k], |i| sizes[i].as_ref().map_or(0.0, |x| x.mean())) { Some(i) => Some(i), None => break } } else { None };
            let mut z = 0.0;
            let born = spend.as_ref().zip(ind_b).map(|((trade, own), ind)| {
                z = draws::phi_inv(draws::rng(s));
                let share = draws::phi(trade[ind] + own * z);
                let (ln, sc) = v.places(s, k).at(share);
                q = max(1.0, min(100.0, sc + draws::rrange(s, -4.0, 4.0)));
                (ind, exp(ln))
            });
            if born.is_none() {
                let mut u = draws::rng(s) * cap_all;
                for x in &scores[k] { u -= x.1; if u <= 0.0 { q = x.0; break; } }
                q = max(1.0, min(100.0, q + draws::rrange(s, -6.0, 6.0)));
            }
            let spw = street::rent_spw(&mut s.econ, ks);
            let by_trade = born.and_then(|(ind, _)| sizes[ind].as_ref());
            let sf = match by_trade {
                Some(x) => round(x.at(draws::phi(SIZE_PLACE[k] * z + (1.0 - SIZE_PLACE[k] * SIZE_PLACE[k]).sqrt() * draws::phi_inv(draws::rng(s))))),
                None => draws::draw_tenant_sf(s, ks, 40_000.0, 120_000.0, draws::size_scale(q)),
            };
            let mut want = round(sf * street::lvl_now(&mut s.econ, ks) * spw);
            if by_trade.is_none() && !suites[k].is_empty() && draws::rng(s) < 0.5 {
                let pick = suites[k][((draws::rng(s) * suites[k].len() as f64).floor() as usize).min(suites[k].len() - 1)];
                want = min(want, pick.0);
                if born.is_none() { q = max(1.0, min(100.0, pick.1 + draws::rrange(s, -4.0, 4.0))); }
            }
            if !(want > 0.0) { break; }
            if by_trade.is_none() && want > form && draws::rng(s) > form / want { break; }
            let feet = want / (street::lvl_now(&mut s.econ, ks) * spw);
            let ind = match born { Some((ind, _)) => ind, None => match trades::trade_for(&have_sf, &need[k], |_| feet) { Some(i) => i, None => break } };
            have_sf[ind] += feet;
            let sector = draws::sector_of(ind);
            let name = mo.names.pick_name(s, ind);
            let startup = is_startup(&name, feet / sf_head(ind, ks));
            let credit = if startup { 0.0 } else { lr::credit_of_size(ks, want) };
            let lv = street::lvl_now(&mut s.econ, ks);
            let mut t: Tenant = serde_json::from_value(serde_json::json!({
                "name": name, "use": ks, "sector": sector, "credit": credit, "quality": round(q), "sf": want, "rentPsf": 0.0,
                "net": false, "startM": m, "endM": m, "staff": 1.0, "staffSign": 1.0,
            })).expect("a new firm");
            t.rentBud = born.filter(|_| tm::own_budgets(ks)).map(|b| JsNum(fixed(b.1, 4)));
            t.hcRef = Some(JsNum(want / (lv * spw)));
            if spw != 1.0 { t.spw = Some(JsNum(spw)); }
            t.ind = Some(JsNum(ind as f64));
            street::ensure_firm_in(s, &mut t, Some(&mo.ind_of));
            let fid = t.fid.unwrap();
            s.econ.seekers.as_mut().unwrap().push(Seeker { fid, r#use: as_enum(ks), want: JsNum(want), since: JsNum(m), why: SeekerWhy::New, from: None, t: Some(t),
                tourM: None, fromPlayer: None, was: None, whyId: None, midLease: None, startup: if startup { Some(true) } else { None } });
            space[k].seek.0 += want;
            if is_little(want) { rooms -= 1.0; }
            form -= want / (street::lvl_now(&mut s.econ, ks) * spw);
        }
    }

    // ---- 3. the search: every looking firm takes its broker's shortlist and signs where it is best off
    let n_sk = s.econ.seekers.as_ref().unwrap().len();
    let mut pool: Vec<usize> = (0..n_sk).collect();
    let mut i = n_sk;
    while i > 1 {
        i -= 1;
        let j = (draws::rng(s) * (i + 1) as f64).floor() as usize;
        pool.swap(i, j);
    }
    let mut signed: HashSet<u64> = HashSet::new();
    {
        let tours = s.econ.playerTours.take().unwrap_or_default();
        s.econ.playerTours = Some(tours.into_iter().filter(|x| x.m.0 >= m - 1.0).collect());
    }
    let mut turned_away = [0.0; 3];
    let mut live: Vec<Bidder> = Vec::new();
    // THE OPENING: the town grows on its opening economy held still, its firms signing one by one, as found
    if opening() { for &si in &pool {
        let sk = s.econ.seekers.as_ref().unwrap()[si].clone();
        if sk.tourM.is_some_and(|t| m - t.0 < 3.0) { continue; }
        let k = ki(sk.r#use.as_str());
        if m - sk.since.0 + 1.0 < SEARCH_M[k] { continue; }
        let from = sk.from.as_deref().filter(|f| !f.is_empty());
        let firm = match from {
            Some(f) => s.econ.streetRolls.as_ref().unwrap().get(f).and_then(|r| r.t.iter().find(|t| t.fid.map(|x| x.0) == Some(sk.fid.0)).cloned()),
            None => sk.t.clone(),
        };
        let Some(firm) = firm else { continue };
        let moving = from.is_some() || sk.fromPlayer.as_deref().is_some_and(|f| !f.is_empty());
        let opts = shop(s, &v, &firm, k, sk.want.0, from, None, moving, false);
        let opts = beats_staying(s, &v, &sk, &firm, k, opts);
        let opts = to_player(s, &v, si, opts);
        if opts.is_empty() { continue; }
        if sign_at(s, &v, &firm, k, &opts[0], opts.get(1), sk.want.0, from, sk.fromPlayer.as_deref().filter(|f| !f.is_empty()),
            sk.was.as_ref().map(|w| w.rent.0), sk.whyId.map(|w| w.0), None) {
            if let Some(from) = from {
                if let Some(ri) = roll_ix(s, from) {
                    roll_mut(s, ri).t.retain(|t| t.fid.map(|x| x.0) != Some(sk.fid.0));
                    vacate(s, &mut mo, ri, street::use_of(&firm), firm.sf.0);
                }
            }
            signed.insert(key(sk.fid.0));
        }
    } }
    if !opening() { for &si in &pool {
        let sk = s.econ.seekers.as_ref().unwrap()[si].clone();
        if sk.tourM.is_some_and(|t| m - t.0 < 3.0) || mo.held.any(sk.fid.0) { continue; }
        let k = ki(sk.r#use.as_str());
        if m - sk.since.0 + 1.0 < SEARCH_M[k] { continue; }
        let from = sk.from.as_deref().filter(|f| !f.is_empty());
        let firm = match from {
            Some(f) => s.econ.streetRolls.as_ref().unwrap().get(f).and_then(|r| r.t.iter().find(|t| t.fid.map(|x| x.0) == Some(sk.fid.0)).cloned()),
            None => sk.t.clone(),
        };
        let Some(firm) = firm else { continue };
        let moving = from.is_some() || sk.fromPlayer.as_deref().is_some_and(|f| !f.is_empty());
        let opts = shop(s, &v, &firm, k, sk.want.0, from, None, moving, false);
        let opts = beats_staying(s, &v, &sk, &firm, k, opts);
        let opts = to_player(s, &v, si, opts);
        if !opts.is_empty() { live.push(Bidder { si, firm, k, opts, at: 0 }); }
    } }
    // Most firms sign for their first choice, and a lease reads the land under its building: those prices are struck here,
    // shared out, and kept with the market (value::LandPx).
    {
        let (e, mk) = (&s.econ, v.market.as_ref());
        let firsts: Vec<&ParcelRecord> = live.iter().filter_map(|bd| v.seen(bd.opts[0].at)).map(|b| &*b.rec).collect();
        lanes::each_with(firsts.len(), 2, || value::LandPx::new(e, mk), |lp, i| { lp.psf(firsts[i]); });
    }
    let room_for = |s: &GameState, v: &View, o: &Opt, k: usize| -> f64 { v.seen(o.at).map_or(0.0, |b| v.avail(s, o.at, b, k)) };
    while !live.is_empty() {
        // proposals by suite, in the order first proposed
        let mut groups: Vec<((usize, usize), Vec<(usize, Option<usize>, f64, f64)>)> = Vec::new();
        let mut bidders: Vec<Bidder> = Vec::new();
        for mut bd in live.into_iter() {
            while bd.at < bd.opts.len() && room_for(s, &v, &bd.opts[bd.at], bd.k) < bd.opts[bd.at].take { bd.at += 1; }
            if bd.at >= bd.opts.len() { continue; }
            let o = &bd.opts[bd.at];
            let mut alt = None;
            for j in bd.at + 1..bd.opts.len() { if room_for(s, &v, &bd.opts[j], bd.k) >= bd.opts[j].take { alt = Some(j); break; } }
            let offer = tm::bargain(&o.side(), alt.map(|j| bd.opts[j].side()).as_ref());
            let ceil = tm::bid_ceiling(&o.side(), alt.map(|j| bd.opts[j].side()).as_ref(), offer);
            let gk = (o.at, bd.k);
            let bi = bidders.len();
            match groups.iter_mut().find(|g| g.0 == gk) { Some(g) => g.1.push((bi, alt, offer, ceil)), None => groups.push((gk, vec![(bi, alt, offer, ceil)])) }
            bidders.push(bd);
        }
        let mut next_ix: Vec<usize> = Vec::new();
        for (_, mut g) in groups {
            g.sort_by(|a, b| { let d = b.3 - a.3; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
            let k = bidders[g[0].0].k;
            let mut room = { let bd = &bidders[g[0].0]; room_for(s, &v, &bd.opts[bd.at], k) };
            let (mut win, mut lose) = (Vec::new(), Vec::new());
            for x in g { let bd = &bidders[x.0]; let take = bd.opts[bd.at].take; if take <= room { room -= take; win.push(x); } else { lose.push(x); } }
            let turned = if lose.is_empty() { 0.0 } else { lose.iter().fold(f64::NEG_INFINITY, |a, x| max(a, x.3)) };
            turned_away[k] += lose.len() as f64;
            for (bi, alt, offer, ceil) in win {
                let contest = if lose.is_empty() { None } else { Some((tm::contest_price(offer, ceil, turned), lose.len() as f64)) };
                let bd = &bidders[bi];
                let sk = s.econ.seekers.as_ref().unwrap()[bd.si].clone();
                let (o, a) = (bd.opts[bd.at], alt.map(|j| bd.opts[j]));
                let firm = bd.firm.clone();
                if sign_at(s, &v, &firm, k, &o, a.as_ref(), sk.want.0, sk.from.as_deref().filter(|f| !f.is_empty()), sk.fromPlayer.as_deref().filter(|f| !f.is_empty()),
                    sk.was.as_ref().map(|w| w.rent.0), sk.whyId.map(|w| w.0), contest) {
                    // landed: and the space it leaves behind
                    if let Some(from) = sk.from.as_deref().filter(|f| !f.is_empty()) {
                        if let Some(ri) = roll_ix(s, from) {
                            roll_mut(s, ri).t.retain(|t| t.fid.map(|x| x.0) != Some(sk.fid.0));
                            vacate(s, &mut mo, ri, street::use_of(&firm), firm.sf.0);
                        }
                    }
                    signed.insert(key(sk.fid.0));
                }
            }
            for x in lose { next_ix.push(x.0); }
        }
        let mut slots: Vec<Option<Bidder>> = bidders.into_iter().map(Some).collect();
        live = next_ix.into_iter().map(|i| { let mut bd = slots[i].take().unwrap(); bd.at += 1; bd }).collect();
    }
    if !signed.is_empty() { s.econ.seekers.as_mut().unwrap().retain(|k| !signed.contains(&key(k.fid.0))); }
    month_close(s, &v, &mo, space, turned_away);
    TOUCHED.with(|t| *t.borrow_mut() = Touched::default());
    v.end();
    if opening() { OPENING_NAMES.with(|n| *n.borrow_mut() = Some(mo.names)); }
}

/// toPlayer: a firm whose best option is one of the player's buildings tours it
fn to_player(s: &mut GameState, v: &View, si: usize, opts: Vec<Opt>) -> Vec<Opt> {
    if opts.first().is_some_and(|o| o.player) {
        let m = s.month.0;
        let o = &opts[0];
        let a = opts[1..].iter().find(|x| !x.player);
        let sk = &s.econ.seekers.as_ref().unwrap()[si];
        let k = ki(sk.r#use.as_str());
        let item = EconPlayerToursItem {
            fid: sk.fid, bbl: v.bbl_of(k, o).to_string(), r#use: as_enum(sk.r#use.as_str()), want: JsNum(o.take), m: JsNum(m), done: None,
            opt: Some(EconPlayerToursItemOpt { joint: JsNum(o.joint), post: JsNum(o.post), res: JsNum(o.res), u: Some(JsNum(o.u)),
                why: o.parts.map(|p| EconPlayerToursItemOptWhy { mkt: JsNum(o.mkt), ff: JsNum(o.ff), worth: JsNum(o.worth), r#move: JsNum(o.mv),
                    cap: JsNum(p[0]), fit: JsNum(p[1]), dist: JsNum(p[2]), exp: JsNum(p[3]), taste: JsNum(p[4]) }) }),
            alt: a.map(|a| EconPlayerToursItemAlt { joint: JsNum(a.joint), post: JsNum(a.post), res: JsNum(a.res), bbl: Some(v.bbl_of(k, a).to_string()) }),
        };
        s.econ.playerTours.get_or_insert_with(Vec::new).push(item);
        s.econ.seekers.as_mut().unwrap()[si].tourM = Some(JsNum(m));
        return Vec::new();
    }
    opts.into_iter().filter(|o| !o.player).collect()
}

/// The month's close: where empty space began, the landlords' prices, the month's totals
fn month_close(s: &mut GameState, v: &View, mo: &Month, mut space: Vec<EconStreetSpaceEntry>, turned_away: [f64; 3]) {
    let m = s.month.0;
    // the month's totals are counted after the signings
    for sp in space.iter_mut() { sp.r#let = JsNum(0.0); sp.seek = JsNum(0.0); for x in sp.byBand.as_mut().unwrap().occ.iter_mut() { *x = JsNum(0.0); } }
    // THE LANDLORDS PRICE
    {
        let e = &s.econ;
        let h12 = if e.history.len() >= 12 { Some(&e.history[e.history.len() - 12]) } else { None };
        let infl12 = match h12 {
            Some(h) if truthy(h.cpiXS) => ord(e.cpiXS, 1.0) / h.cpiXS.unwrap().0 - 1.0,
            Some(h) if truthy(h.cpi) => ord(e.cpi, 1.0) / h.cpi.unwrap().0 - 1.0,
            _ => ord(e.inflExp, 0.02),
        };
        let (mut pkg_w, mut pkg_x) = ([0.0; 3], [0.0; 3]);
        for ri in 0..v.rolls.len() {
            let Some(b) = v.seen(ri) else { continue };
            let avail = [0, 1, 2].map(|k| v.avail(s, ri, b, k));
            let r = book_mut(s, ri);
            for k in 0..3 {
                if !b.has(k) { continue; }
                let (ks, a) = (COMM[k], avail[k]);
                let vac_now = a >= b.min[k];
                let vac = r.vac.get_or_insert_with(JsMap::new);
                let vsf = r.vsf.get_or_insert_with(JsMap::new);
                if vac_now && vac.get(ks).is_none() { vac.set(ks, JsNum(m)); vsf.set(ks, JsNum(round(a))); }
                else if !vac_now { vac.remove(ks); vsf.remove(ks); }
                else {
                    let prev = vsf.get(ks).map_or(round(a), |x| x.0);
                    if a > prev { let at = vac.get(ks).unwrap().0; vac.set(ks, JsNum(fixed(at + (m - at) * (a - prev) / a, 2))); }
                    vsf.set(ks, JsNum(round(a)));
                }
            }
            if r.vac.as_ref().is_some_and(|x| x.is_empty()) { r.vac = None; }
            if r.vsf.as_ref().is_some_and(|x| x.is_empty()) { r.vsf = None; }
            for k in 0..3 {
                if !b.has(k) { continue; }
                let (c, ks) = (b.cap(k), COMM[k]);
                let l = min(c, v.floor(s, ri).held[k]);
                space[k].r#let.0 += l;
                space[k].byBand.as_mut().unwrap().occ[band_of(b.sc(k)) as usize].0 += l;
                if !(b.mkt(k) > 0.0) { continue; }
                let since = roll(s, ri).vac.as_ref().and_then(|x| x.get(ks)).map(|x| x.0);
                book_of(s, ri, k, b.mkt(k), m);
                let o = tm::Review { m, months_to_let: v.months_to_let(s, k), dark_m: since.map(|at| m - at), stressed: b.stressed, infl12, hold_face: opening(), going: v.going(s, k), cap: v.typ_cap(s, k) };
                let c = with_book(s, ri, k, b.mkt(k), m, |L, e| { tm::review_ask(L, e, ks, b.mkt(k), &o); L.c.0 });
                if avail[k] > 0.0 && c.is_finite() { pkg_w[k] += avail[k]; pkg_x[k] += avail[k] * c; }
            }
        }
        // THE PLAYER IS A LANDLORD ON THE SAME BOOK
        let bbls: Vec<String> = s.holdings.0.iter().map(|(_, h)| h.bbl.clone()).collect();
        for (hi, hb) in bbls.iter().enumerate() {
            let Some(rec) = lots::resolve_rec(v.p, s, &mut v.snap.clone(), hb) else { continue };
            for k in 0..3 {
                let ks = COMM[k];
                if !(lots::use_rentable_sf(&rec, ks) > 0.0) {
                    // (nor has a building with none of a kind any of it standing empty: the next one starts its own clock)
                    let h = &mut s.holdings.0[hi].1;
                    for x in [&mut h.askVac, &mut h.askVsf] { if let Some(x) = x.as_mut() { x.remove(ks); } }
                    if let Some(a) = h.ask.as_mut() { if a.get(ks).is_some() { a.remove(ks); } }
                    continue;
                }
                let (cond, ci) = { let h = &s.holdings.0[hi].1; (h.condition.as_str(), h.condIdx.map(|c| c.0)) };
                let mkt = rent::use_rent_psf_yr(&rec, &s.econ, cond, ks, ci);
                if !(mkt > 0.0) { continue; }
                {
                    let h = &mut s.holdings.0[hi].1;
                    let book = h.ask.get_or_insert_with(JsMap::new);
                    tm::ask_of(book, ks, &s.econ, mkt, m);
                }
                let a = max(0.0, round(lr::use_vacant_sf(&rec, &s.holdings.0[hi].1, ks, Some(m))));
                let vac_now = a >= street::min_lettable_sf(&rec, ks);
                let fresh_list = {
                    let h = &mut s.holdings.0[hi].1;
                    let av = h.askVac.get_or_insert_with(JsMap::new);
                    let vs = h.askVsf.get_or_insert_with(JsMap::new);
                    if vac_now && av.get(ks).is_none() { av.set(ks, JsNum(m)); vs.set(ks, JsNum(a)); true }
                    else if !vac_now { av.remove(ks); vs.remove(ks); false }
                    else {
                        let prev = vs.get(ks).map_or(a, |x| x.0);
                        if a > prev { let at = av.get(ks).unwrap().0; av.set(ks, JsNum(fixed(at + (m - at) * (a - prev) / a, 2))); }
                        vs.set(ks, JsNum(a));
                        false
                    }
                };
                // AN OFFICE OF YOURS SETS ITS RENT AS THE STREET'S OWN OFFICES DO (2026-12-25): it opens at what tenants have been
                // signing for and moves on its own months empty (review_ask). It used to be set again every month to the
                // average the street asks for its empty offices, much of it space that fell empty in a full building at a
                // rent raised year on year: $36 to $38 a foot where $24 to $29 was being signed. A new 200,000 foot tower,
                // 12 large towns: 64% let after four years that way, 78% this way. Shops and sheds still follow the street.
                let own_book = tm::weighs_dark(ks);
                if fresh_list && !own_book {
                    let ratio = if s.month.0 > 0.0 && !opening() { v.asking(s, k) } else { None };
                    if let Some(r) = ratio.filter(|r| r.is_finite()) {
                        let c = tm::comps_package(&s.econ, ks);
                        let L = s.holdings.0[hi].1.ask.as_mut().unwrap().get_mut(ks).unwrap();
                        L.c = JsNum(c);
                        L.a = JsNum(fixed(max(0.01, r * mkt / max(0.05, 1.0 - c)), 2));
                    }
                }
                let since = s.holdings.0[hi].1.askVac.as_ref().and_then(|x| x.get(ks)).map(|x| x.0);
                let stressed = s.cash.0 < 0.0 || s.holdings.0[hi].1.loan.val().and_then(|l| l.arrearsMs).map_or(0.0, |x| x.0) > 0.0;
                let o = tm::Review { m, months_to_let: v.months_to_let(s, k), dark_m: since.map(|at| m - at), stressed, infl12, hold_face: opening(), going: v.going(s, k), cap: v.typ_cap(s, k) };
                {
                    let (hs, e) = (&mut s.holdings, &s.econ);
                    let L = hs.0[hi].1.ask.as_mut().unwrap().get_mut(ks).unwrap();
                    tm::review_ask(L, e, ks, mkt, &o);
                }
                if !opening() && s.month.0 > 0.0 && !own_book {
                    let ratio = v.asking(s, k).or_else(|| Some(v.going(s, k)));
                    if let Some(r) = ratio.filter(|r| r.is_finite() && *r > 0.0) {
                        let c = tm::comps_package(&s.econ, ks);
                        let L = s.holdings.0[hi].1.ask.as_mut().unwrap().get_mut(ks).unwrap();
                        L.c = JsNum(c);
                        L.a = JsNum(fixed(max(0.01, r * mkt / max(0.05, 1.0 - c)), 2));
                    }
                }
                let c = s.holdings.0[hi].1.ask.as_ref().unwrap().get(ks).unwrap().c.0;
                if vac_now && c.is_finite() { pkg_w[k] += a; pkg_x[k] += a * c; }
            }
        }
        let mut posted = JsMap::new();
        for k in 0..3 { if pkg_w[k] > 0.0 { posted.set(COMM[k], JsNum(fixed(pkg_x[k] / pkg_w[k], 4))); } }
        s.econ.postedPkg = Some(posted);
    }
    for sk in s.econ.seekers.as_ref().unwrap() { if sk.t.is_some() && !mo.held.signed(sk.fid.0) { space[ki(sk.r#use.as_str())].seek.0 += sk.want.0; } }
    if !opening() { for k in 0..3 {
        let l = space[k].r#let.0;
        if l > 0.0 {
            let was = match s.econ.turnMeas.as_ref().and_then(|t| t.get(COMM[k])) { Some(x) => x.0, None => econ::turnover_yr(&s.econ, COMM[k]) };
            s.econ.turnMeas.get_or_insert_with(JsMap::new).set(COMM[k], JsNum(was + (12.0 * mo.handed[k] / l - was) / 24.0));
        }
    } }
    // the opening's signings turn nobody away and count none (`turnedAway` is left empty)
    if !opening() { for k in 0..3 { space[k].turned = Some(JsNum(turned_away[k])); } }
    let mut ss = JsMap::new();
    for (k, sp) in space.into_iter().enumerate() { ss.set(COMM[k], sp); }
    s.econ.streetSpace = Some(ss);
    if let Some(f) = s.econ.streetFailed.as_mut() { if f.len() > 600 { let n = f.len() - 600; f.drain(..n); } }
}

// ------------------------------------------------------------------ the player's desk (leasing.ts reads the street)
/**
 * The street as the player's leasing desk reads it this month: the desk's view (`deskView`, built at its
 * first read and kept for the month) and the renewal read's (`stayOdds`, built apart, with its memo). A view
 * built first shares the month's location context with the one built after it (tenantMarket.ts locCtx: the
 * desk's view keeps its context for the month; the renewal read's does not keep one it builds).
 */
pub struct DeskViews<'p> { p: &'p P, desk: Option<View<'p>>, stay: Option<View<'p>>, memo: HashMap<String, StayOdds>, ctx_kept: bool }
impl<'p> DeskViews<'p> {
    pub fn new(p: &'p P) -> DeskViews<'p> { DeskViews { p, desk: None, stay: None, memo: HashMap::new(), ctx_kept: false } }
    fn desk(&mut self, s: &mut GameState) -> &View<'p> {
        if self.desk.is_none() {
            let ctx = if self.ctx_kept { self.stay.as_ref().map(|v| v.ctx.clone()) } else { None };
            self.desk = Some(View::new_with(s, self.p, ctx));
            self.ctx_kept = true;
        }
        self.desk.as_ref().unwrap()
    }
    fn stay(&mut self, s: &mut GameState) -> &View<'p> {
        if self.stay.is_none() {
            let ctx = if self.ctx_kept { self.desk.as_ref().map(|v| v.ctx.clone()) } else { None };
            self.stay = Some(View::new_with(s, self.p, ctx));
        }
        self.stay.as_ref().unwrap()
    }
}

/// Why a firm in one of the player's buildings goes at its lease's end.
#[derive(Clone, PartialEq, Debug)]
pub enum Goes {
    /// it needs more floor than the building has to give it, and another, by its address, has it
    Outgrown(String),
    /// the space is worth less to it than the least its landlord would take
    Rent,
    /// another landlord's building, by its address, is the better deal
    Better(String),
}
impl Goes {
    pub fn line(&self) -> String {
        match self {
            Goes::Outgrown(at) => format!("they need more room than the building has, and {at} has it"),
            Goes::Rent => "the rent is more than the space is worth to them".into(),
            Goes::Better(at) => format!("{at} offered them a better deal"),
        }
    }
}

/// The odds a firm stays, and why it is likelier to go, when it is.
#[derive(Clone, Default)]
pub struct StayOdds { pub p: f64, pub goes: Option<Goes> }
/// what a firm offers for the player's space (offerForPlayer)
#[derive(Clone, Default)]
pub struct Offer { pub bid: f64, pub alt: Option<String>, pub res: Option<f64>, pub patience_m: Option<f64> }

fn seeker_ix(s: &GameState, fid: Option<f64>) -> Option<usize> {
    let f = fid?;
    s.econ.seekers.as_ref()?.iter().position(|x| x.fid.0 == f)
}

/// streetRolls.ts holdBack: (patience, share)
pub fn hold_back(s: &GameState, firm: &Tenant, k: &str, sitting: bool) -> (f64, f64) {
    let M = tm::search_months(k);
    let m = s.month.0;
    let patience = if sitting { max(0.0, firm.endM.0 - m) } else {
        let since = seeker_ix(s, firm.fid.map(|f| f.0)).map(|i| s.econ.seekers.as_ref().unwrap()[i].since.0);
        max(0.0, M - (m - since.unwrap_or(m)))
    };
    (patience, held_share(patience, M))
}
/// The share of the bargain a firm with `patience` months left of a search of `M` holds back.
fn held_share(patience: f64, M: f64) -> f64 { if M > 0.0 { patience / (patience + M) } else { 0.0 } }

/// What a suite of the player's makes a firm, $/sf a year before the rent and the move: what the space is worth to it, the
/// town's bills less this building's, and its liking for the place (`u`). A firm already in it also counts the service it has
/// been getting; a street building is run at the market's, which `service_worth_psf` prices at nothing.
#[allow(clippy::too_many_arguments)]
fn players_suite(s: &mut GameState, v: &View, firm: &Tenant, k: usize, rec: &ParcelRecord, sf: f64, score: f64, mkt_here: f64, term_m: f64, sitting: bool, u: f64) -> f64 {
    let ks = COMM[k];
    let pc = tm::place_cost(v.ctx.pts_of(firm.fid.map(|f| f.0)), tm::pos_of(rec), tm::hour_cost(firm));
    let fr = if k == 1 { v.foot_rel(s, rec) } else { None };
    let cap = v.capacity(s, firm.sector.as_str(), k);
    let worth = v.worth(s, firm, v.budget(s, firm, k, score), k, mkt_here, place_of(&s.econ, rec, k, score, mkt_here), score, sf, pc.0, fr, cap);
    let hh = s.holdings.get(&rec.bbl);
    let service = match hh { Some(h) if sitting => super::leasedesk::service_worth_psf(rec, &s.econ, h, ks), _ => 0.0 };
    let lp = value::LandPx::new(&s.econ, v.market.as_ref());
    let load_here = lr::expense_load_psf(&lp, rec, &s.econ, hh.map_or("standard", |h| h.condition.as_str()), ks, hh.and_then(|h| h.assessed.map(|a| a.0)));
    let typ = v.typ_load(s, k);
    worth + service + exp_of(&s.econ, ks, typ, term_m) - exp_of(&s.econ, ks, load_here, term_m) + tm::liking(ks, mkt_here, v.going(s, k), cap) * u
}
/// The least the player's own book on this space says to take.
fn players_res(s: &GameState, v: &View, k: usize, bbl: &str, post_eff: f64, term_m: f64, sitting: bool) -> f64 {
    let ks = COMM[k];
    let L = s.holdings.get(bbl).and_then(|h| h.ask.as_ref()).and_then(|a| a.get(ks));
    let book = LandlordAsk { a: JsNum(L.map_or(post_eff, |l| l.a.0)), c: JsNum(L.map_or(0.0, |l| l.c.0)), t: JsNum(L.map_or(tm::search_months(ks), |l| l.t.0)),
        m: JsNum(L.map_or(s.month.0, |l| l.m.0)) };
    tm::reservation(&book, ks, post_eff, term_m, sitting, false, v.months_to_let(s, k), &s.econ)
}
/// A sitting firm's luck with the building it is in: its own since it signed. One with none written down has a draw of its
/// own for the building, fixed, so what the panels read and what it does weigh the same number; and it had chosen it.
fn sitting_luck(firm: &Tenant, ks: &str, bbl: &str) -> f64 {
    firm.tasteU.map_or_else(|| {
        let who = firm.fid.map_or_else(|| firm.name.clone(), |f| number_to_string(f.0));
        fixed(tm::gumbel(super::demand::hash01(&format!("tk:{who}:{bbl}"))) + tm::chosen_edge(ks), 4)
    }, |u| u.0)
}
/// The offer of a firm that would pay up to `r_max` for the player's suite, against the best other building it was shown.
fn players_offer(s: &GameState, firm: &Tenant, ks: &str, post_eff: f64, r_max: f64, res_l: f64, sitting: bool, alt: String) -> Offer {
    let settle = if r_max >= res_l { max(res_l, min(post_eff, (res_l + r_max) / 2.0)) } else { r_max };
    let (patience, share) = hold_back(s, firm, ks, sitting);
    let open = if r_max >= res_l { settle - (settle - res_l) * share } else { r_max };
    Offer { bid: if open > 0.0 { min(1.0, open / post_eff) } else { 0.0 }, alt: Some(alt), res: Some(r_max), patience_m: Some(patience) }
}

/// WHAT A LEASING BROKER IS WORTH on the biggest empty leg of a building of the player's, $ a foot over one lease at the market's term.
/// `bargain`: what a brokered letter would open at (`brokered_hold`) over what it would open at with nobody bargaining, averaged over the letters the firms looking today would write (`firms`: how many of those read would write one at all).
/// `sooner`: the rent of the months its reach saves (`exclusive_gain_m`). `extra`: the commission's extra points on the face rent.
pub struct HouseRead { pub use_: &'static str, pub age_m: f64, pub term_m: f64, pub firms: f64, pub bargain: f64, pub sooner_m: f64, pub sooner: f64, pub extra: f64 }
/// How many firms the read asks, evenly down the list, and at how many even steps of a firm's luck with a building (`tm::luck`), which
/// nobody knows before it tours. Sizes of the sample only: more of either moves the average's last digits.
const READ_FIRMS: usize = 24;
const READ_LUCK: usize = 32;
/// Works on a copy: reading a firm's shortlist draws on the town's dice.
pub fn house_read(s: &GameState, p: &P, rec: &ParcelRecord, bbl: &str) -> Option<HouseRead> {
    let m = s.month.0;
    let h = s.holdings.get(bbl)?.clone();
    let open_sf = |k: usize| lr::use_vacant_sf(rec, &h, COMM[k], Some(m));
    let k = (0..3).filter(|&k| open_sf(k) > 0.0).max_by(|&a, &b| open_sf(a).total_cmp(&open_sf(b)))?;
    let (ks, avail) = (COMM[k], open_sf(k));
    let term_m = T::get(T::LEASE_TERM_M, ks)?;
    let post_face = lr::current_ask_psf_yr(rec, &s.econ, &h, ks);
    let post = post_face * (1.0 - lr::current_package(&s.econ, &h, ks));
    if !(post > 0.0) { return None; }
    let cond_idx = h.condIdx.map(|c| c.0);
    let score = rent::overall_score(rec, &s.econ, Some(ks), cond_idx);
    let mkt = rent::use_rent_psf_yr(rec, &s.econ, h.condition.as_str(), ks, cond_idx);
    let floor = street::min_lettable_sf(rec, ks);
    // every firm looking for this use that the space could house, wherever it is in its search
    let looking: Vec<usize> = s.econ.seekers.iter().flatten().enumerate()
        .filter(|(_, x)| x.r#use.as_str() == ks && x.from.as_deref() != Some(bbl) && avail >= max(floor, x.want.0 * REQ_FIT[k])).map(|(i, _)| i).collect();
    let step = looking.len().div_ceil(READ_FIRMS).max(1);
    let mut g = s.clone();
    let mut dv = DeskViews::new(p);
    let v = dv.desk(&mut g);
    let res = players_res(&g, v, k, bbl, post, term_m, false);
    let (mut firms, mut letters, mut opened, mut bargained) = (0.0, 0.0, 0.0, 0.0);
    for &i in looking.iter().step_by(step) {
        let sk = &s.econ.seekers.as_ref().unwrap()[i];
        let sf = min(avail, max(floor, sk.want.0));
        let Some(firm) = firm_of_seeker(s, i) else { continue };
        // it tours once it has looked `SEARCH_M` months, or now if it has
        let M = tm::search_months(ks);
        let share = held_share(max(0.0, M - max(m - sk.since.0, SEARCH_M[k] - 1.0)), M);
        let alt = shop(&mut g, v, &firm, k, sf, sk.from.as_deref(), None, true, true).first().map(|o| o.side());
        let base = players_suite(&mut g, v, &firm, k, rec, sf, score, mkt, term_m, false, 0.0);
        let luck = players_suite(&mut g, v, &firm, k, rec, sf, score, mkt, term_m, false, 1.0) - base;
        let moving = tm::move_cost_psf_yr(&s.econ, ks, term_m, Some(&firm), sf);
        let was = letters;
        for q in 0..READ_LUCK {
            let joint = base + luck * tm::gumbel((q as f64 + 0.5) / READ_LUCK as f64) - moving - post;
            // it tours the building it would be best off in, and no other (`to_player`)
            if alt.is_some_and(|a| joint < a.joint) { continue; }
            let opt = super::leasedesk::TourOpt { joint, post, res, u: None };
            let open = |hold: f64| super::leasedesk::tour_open(&opt, alt.as_ref(), post, hold).0 * post;
            let to = open(super::leasedesk::brokered_hold(share));
            if !(to > 0.0) { continue; }
            letters += 1.0; bargained += to; opened += open(share);
        }
        if letters > was { firms += 1.0; }
    }
    let years = term_m / 12.0;
    let lands = if letters > 0.0 { bargained / letters } else { post };
    let bargain = if letters > 0.0 { (bargained - opened) / letters * years } else { 0.0 };
    let shell = super::leasedesk::shell_share(rec, &h, ks, m);
    let fit = super::leasedesk::fit_out_psf(&s.econ, rec, &h, ks, term_m, shell, 1.0);
    let face = super::leasedesk::letter_terms(post_face, lands, fit, term_m, ks, 1.0).0;
    let age_m = lr::marketed_age_m(&h, ks, m);
    let to_let = econ::lease_up_months_of(&s.econ, ks, 0.0, 0.0, s.econ.cityVac.get(ks).map_or(0.0, |x| x.0), false);
    let sooner_m = super::assetmgmt::exclusive_gain_m(age_m, to_let);
    Some(HouseRead { use_: ks, age_m, term_m, firms, bargain, sooner_m, sooner: sooner_m / 12.0 * lands, extra: (EXCLUSIVE_FEE - TENANT_REP_FEE) * face * years })
}

/// streetRolls.ts offerForPlayer
#[allow(clippy::too_many_arguments)]
pub fn offer_for_player(s: &mut GameState, dv: &mut DeskViews, firm: &mut Tenant, use_: &str, sf: f64, rec: &ParcelRecord, score: f64, mkt_here: f64, post_eff: f64, term_m: f64, sitting: bool) -> Offer {
    let Some(k) = comm_ix(use_) else { return Offer { bid: 1.0, ..Default::default() } };
    if !(post_eff > 0.0) || !(mkt_here > 0.0) { return Offer { bid: 1.0, ..Default::default() }; }
    let ks = COMM[k];
    let from = seeker_ix(s, firm.fid.map(|f| f.0)).and_then(|i| s.econ.seekers.as_ref().unwrap()[i].from.clone());
    let v = dv.desk(s);
    let opts = shop(s, v, firm, k, sf, from.as_deref(), None, true, true);
    let Some(c) = opts.into_iter().next() else { return Offer { bid: 1.0, ..Default::default() } };
    let u = if sitting { sitting_luck(firm, ks, &rec.bbl) } else { tm::luck(ks, firm.fid.map(|f| f.0), &rec.bbl, || draws::rng(s)) };
    if sitting { firm.tasteU = Some(JsNum(u)); }
    let r_max = players_suite(s, v, firm, k, rec, sf, score, mkt_here, term_m, sitting, u)
        - (if sitting { 0.0 } else { tm::move_cost_psf_yr(&s.econ, ks, term_m, Some(firm), sf) }) - c.joint - (c.post - c.res);
    let res_l = players_res(s, v, k, &rec.bbl, post_eff, term_m, sitting);
    players_offer(s, firm, ks, post_eff, r_max, res_l, sitting, v.bbl_of(k, &c).to_string())
}

/// THE NEW PLACES THAT ARE STARTUPS, by the people a place opens with: the share of the jobs in new places that brand new firms bring, all trades
/// together (the rest are places an established company opens). US Census, Business Dynamics Statistics 2023, summed over
/// 2014 to 2023: firms of age 0 by firm size (bds2023_fa_fz.csv) over places of age 0 by place size (bds2023_ea_ez.csv),
/// https://www2.census.gov/programs-surveys/bds/tables/time-series/2023/. The tables do not split this by trade.
const STARTUP_SHARE: [(f64, f64); 5] = [(5.0, 0.78), (10.0, 0.58), (20.0, 0.49), (100.0, 0.41), (f64::INFINITY, 0.22)];
/// Whether a firm that opens with this many people is starting up. Its name decides it, so nothing else the month draws moves.
fn is_startup(name: &str, heads: f64) -> bool {
    let share = STARTUP_SHARE.iter().find(|x| heads < x.0).map_or(0.0, |x| x.1);
    super::demand::hash01(&format!("startup:{name}:{}", heads.floor())) < share
}

/// AN OFFICE ALSO CLOSES WITH MONEY IN THE BANK: its owner retires or sells up, or the company is bought and its people move in with the
/// buyer's. Of US workplaces in the office trades with 5 to 499 people, 5.3 to 5.8% close in a year, whatever their size (Census Bureau,
/// Business Dynamics Statistics 2023, sectors 51 to 55, 2000 to 2019, by starting size:
/// https://www2.census.gov/programs-surveys/bds/tables/time-series/2023/bds2023_sec_iez.csv), and about a third of owners who closed call
/// the business a success when it did (Headd, 2003, Small Business Economics 21(1), https://doi.org/10.1023/A:1024433630958, read in
/// its abstract). The rest run out of money, which the books decide (`tenant_insolvent`). With those alone, 2.9% of offices of 20 to 99 people
/// closed in a year and 2.0% of the larger ones, and the rest renewed.
const SOLVENT_CLOSE_YR: f64 = 0.055 / 3.0;
/// What such a tenant says when its lease is nearly up.
pub const CLOSING: &str = "the owners are closing this office or merging it into another";
/// Whether this month settles it. `u` is the month's draw of what no books see coming (BACKGROUND_FAIL: a fraud, a founder's death), past
/// what shuts the company at once: the owners settle on closing, pay the rent they signed for and go when the lease does.
/// (Shops keep nine tenants in ten in life, and more than that go here already, so they are left alone; no such count was looked for on sheds.)
pub(super) fn owners_settle_on_closing(t: &Tenant, u: f64, fail: f64) -> bool {
    street::use_of(t) == "office" && u >= fail && u < fail + SOLVENT_CLOSE_YR / 12.0 && t.nonRenewM.is_none()
}
/// Settled: the reason stands on the tenant (`nonRenewWhy`), and its landlord hears it with the notice (`nonRenewM`), not before.
pub(crate) fn is_closing(t: &Tenant) -> bool { t.nonRenewWhy.as_deref() == Some(CLOSING) }
/// The odds, to a landlord that has heard nothing, that an office tenant settled on closing at some time in a lease as long as it signs for today.
pub(super) fn closing_odds(e: &Econ, t: &Tenant) -> f64 {
    if street::use_of(t) != "office" { return 0.0; }
    1.0 - exp(-SOLVENT_CLOSE_YR * lr::firm_term_m(e, t) / 12.0)
}

/// How many shortlists a firm is shown before its lease is over. One that must move is shown one in every month of a
/// street firm's search, from `SEARCH_M` to the end of its holdover, and one that day (`tick_firms`, `firm_month`).
fn looks(k: usize, must_move: bool) -> usize { if must_move { (HOLDOVER_M - SEARCH_M[k]) as usize + 2 } else { 1 } }

/// A TENANT OF THE PLAYER'S AT ITS LEASE'S END, which decides as every firm on the street does (`firm_month`): its space at
/// what the player posts for it, against the best its broker can show it. Where staying is best it writes, and its offer is
/// returned. Where another building is, it signs there today for when its lease here ends (`firm.next`), and why it goes is
/// returned. One the building has no room for looks as long as a street firm does, takes the best it is shown, and with
/// nowhere to go stays in the room it has, as a street firm does when its search finds nothing. The street's month has run by
/// now, so each building is read as the month left it. However little there is to be shown, it pays no more than like space and the
/// move to it would cost (`tm::stay_most`). (The player's other buildings are not among the options, as in the
/// desk's other offers.)
pub fn renewal_for_player(s: &mut GameState, dv: &mut DeskViews, firm: &mut Tenant, rec: &ParcelRecord, c: &RenewalCase) -> Result<Offer, Goes> {
    let Some(k) = comm_ix(&c.use_).filter(|_| c.post > 0.0 && c.mkt > 0.0) else { return Ok(Offer { bid: 1.0, ..Default::default() }) };
    let ks = COMM[k];
    let v = dv.desk(s);
    let want = round(c.wants);
    let mut opts = Vec::new();
    for _ in 0..looks(k, c.outgrown) {
        opts = shop(s, v, firm, k, want, Some(rec.bbl.as_str()), None, true, true);
        if !opts.is_empty() { break; }
    }
    let u = sitting_luck(firm, ks, &rec.bbl);
    firm.tasteU = Some(JsNum(u));
    let worth = players_suite(s, v, firm, k, rec, c.sf, c.score, c.mkt, c.term_m, true, u);
    let res = players_res(s, v, k, &rec.bbl, c.post, c.term_m, true);
    let away = tm::stay_most(&s.econ, ks, c.mkt, c.term_m, firm);
    // staying, as one more on its broker's list
    let stay = Opt { at: 0, take: c.sf, mkt: c.mkt, ff: 1.0, ask: c.post, post: c.post, res, worth, sales: 0.0, want: c.sf, mv: 0.0, joint: worth - c.post, u, d_link: f64::NAN, d_work: f64::NAN,
        stay: true, player: true, parts: None };
    let at = if c.outgrown { 0 } else { rival(&stay, &opts).unwrap_or(0) };
    let Some(o) = opts.get(at).copied() else {
        // nowhere else in town to go: the rent posted, or the most it would pay if that is less
        let most = min(worth, away);
        let r = min(c.post, most);
        return if r > 0.0 { Ok(Offer { bid: r / c.post, res: Some(most), ..Default::default() }) } else { Err(Goes::Rent) };
    };
    let there = o.over(c.sf);
    if !c.outgrown && !leaves_for(Some(&stay), &o) {
        let offer = players_offer(s, firm, ks, c.post, min(away, worth - there.joint - (there.post - there.res)), res, true, v.bbl_of(k, &o).to_string());
        if offer.bid > 0.0 { return Ok(offer); }
    }
    // the runner-up its new landlord bargains against: the next building it was shown, or staying where that would still do
    let second = opts.iter().enumerate().find(|x| x.0 != at).map(|x| x.1).filter(|x| c.outgrown || x.over(c.sf).joint >= stay.joint).or(if c.outgrown { None } else { Some(&stay) });
    firm.next = sign_ahead(s, v, firm, k, &o, second, want, &rec.bbl);
    let at = v.seen(o.at).map_or_else(|| v.bbl_of(k, &o).to_string(), |b| b.rec.address.clone());
    Err(if c.outgrown { Goes::Outgrown(at) } else { Goes::Better(at) })
}
/// WHAT A LANDLORD CAN SEE OF A SITTING TENANT'S CHOICES, for the renewal card: the market rent, what moving would cost it a year, and the
/// other buildings with room for it, as its broker would list them (`shop`), with the least any of them asks. All net effective, $/sf a year.
/// A landlord knows the tenant's trade, its size and how old its fit-out is, not its books: the move is what it costs an ordinary firm of its
/// trade at the going rate, so the tenant's own limit stands some way over or under what this comes to.
pub struct Choices { pub market: f64, pub moving: f64, pub places: usize, pub from: Option<f64> }
pub fn renewal_choices(s: &mut GameState, dv: &mut DeskViews, firm: &Tenant, rec: &ParcelRecord, c: &RenewalCase) -> Option<Choices> {
    let k = comm_ix(&c.use_)?;
    let ks = COMM[k];
    let usual = Tenant { fin: None, ..firm.clone() };
    let moving = tm::move_cost_psf_yr(&s.econ, ks, c.term_m, Some(&usual), firm.sf.0);
    let v = dv.stay(s);
    let req_fit = round(c.wants) * REQ_FIT[k];
    let (mut places, mut from) = (0, None::<f64>);
    for &ri in v.street_of(s, k) {
        if v.rolls[ri] == rec.bbl { continue; }
        let Some(b) = v.seen(ri) else { continue };
        if v.avail(s, ri, b, k) < max(b.min[k], req_fit) { continue; }
        places += 1;
        let (r, mkt) = (roll(s, ri), b.mkt(k));
        // (a landlord with no asking rent of its own yet asks what others sign at)
        let post = r.ask.as_ref().and_then(|a| a.get(ks)).map(tm::posted_eff).filter(|p| *p > 0.0 && p.is_finite()).unwrap_or(mkt);
        from = Some(from.map_or(post, |f| min(f, post)));
    }
    Some(Choices { market: c.mkt, moving, places, from })
}
/// A tenant that is leaving one of the player's buildings and has signed nowhere looks as a street firm does (`tick_firms`):
/// once it has searched `SEARCH_M` months from its notice it is shown a shortlist a month, and signs for the best on it.
pub fn look_elsewhere(s: &mut GameState, dv: &mut DeskViews, firm: &mut Tenant, rec: &ParcelRecord, c: &RenewalCase) {
    let Some(k) = comm_ix(&c.use_).filter(|&k| s.month.0 - ord(firm.nonRenewM, s.month.0) + 1.0 >= SEARCH_M[k]) else { return };
    let v = dv.desk(s);
    let want = round(c.wants);
    let opts = shop(s, v, firm, k, want, Some(rec.bbl.as_str()), None, true, true);
    if let Some(o) = opts.first() { firm.next = sign_ahead(s, v, firm, k, o, opts.get(1), want, &rec.bbl); }
}
/// A firm in one of the player's buildings signs for other space while its lease there still runs. The lease waits with it
/// (`Tenant.next`) until it moves in (`move_in`), and the building holds the space meanwhile, as it does space being made ready.
#[allow(clippy::too_many_arguments)]
fn sign_ahead(s: &mut GameState, v: &View, firm: &Tenant, k: usize, pick: &Opt, second: Option<&Opt>, want: f64, from: &str) -> Option<std::boxed::Box<TenantNext>> {
    if !sign_at(s, v, firm, k, pick, second, want, None, Some(from), Some(firm.rentPsf.0), None, None) { return None; }
    let wait = firm.endM.0 - s.month.0;
    let r = roll_mut(s, pick.at);
    let mut lease = r.t.pop()?;
    for at in [Some(&mut lease.startM), Some(&mut lease.endM), lease.freeUntilM.as_mut()].into_iter().flatten() { at.0 += wait; }
    r.ready.get_or_insert_with(Vec::new).push(StreetRollReadyItem { r#use: as_enum(COMM[k]), sf: lease.sf, readyM: JsNum(lease.startM.0 + 1.0) });
    Some(std::boxed::Box::new(TenantNext { bbl: v.bbl_of(k, pick).to_string(), lease }))
}
/// A firm whose lease in one of the player's buildings is over takes up the space it signed for (`sign_ahead`): the firm as
/// it is today, on the terms it signed. False where it signed for none, or the building no longer has it.
pub(super) fn move_in(s: &mut GameState, p: &P, firm: &Tenant) -> bool {
    let Some(next) = firm.next.as_ref() else { return false };
    let mut lease = next.lease.clone();
    (lease.staff, lease.empRef, lease.ind, lease.empInd, lease.credit, lease.fin) = (firm.staff, firm.empRef, firm.ind, firm.empInd, firm.credit, firm.fin.clone());
    let (ks, ready_m) = (street::use_of(&lease).to_string(), lease.startM.0 + 1.0);
    if let Some(ri) = roll_ix(s, &next.bbl) {
        let r = roll_mut(s, ri);
        let Some(i) = r.ready.as_ref().and_then(|x| x.iter().position(|x| x.r#use.as_str() == ks && x.sf == lease.sf && x.readyM.0 == ready_m)) else { return false };
        r.ready.as_mut().unwrap().remove(i);
        r.t.push(lease);
        return true;
    }
    // the player has bought the building since
    super::signing::move_in(s, p, &next.bbl, lease, &ks, ready_m)
}

/// The odds that comparison comes out for staying, read before the broker has shown the firm anything: over which street
/// buildings it would be shown (each by its weight in `shop`), and its luck with the ones that has no answer for yet. Draws
/// nothing, opens no landlord's book.
pub fn stay_odds(s: &mut GameState, dv: &mut DeskViews, firm: &Tenant, rec: &ParcelRecord, c: &RenewalCase) -> StayOdds {
    let Some(k) = comm_ix(&c.use_).filter(|_| c.post > 0.0 && c.mkt > 0.0 && s.econ.streetRolls.is_some()) else { return StayOdds { p: 1.0, ..Default::default() } };
    let ks = COMM[k];
    let u = sitting_luck(firm, ks, &rec.bbl);
    let who = match firm.fid { Some(f) => number_to_string(f.0), None => firm.name.clone() };
    let key = format!("{}|{}|{}|{}|{}|{}|{}|{}", rec.bbl, who, ks, number_to_string(round(c.wants)), number_to_string(round(c.sf)), c.outgrown, to_fixed(c.post, 2), to_fixed(u, 4));
    if let Some(was) = dv.memo.get(&key) { return was.clone(); }
    let v = dv.stay(s);
    let m = v.m;
    let worth = players_suite(s, v, firm, k, rec, c.sf, c.score, c.mkt, c.term_m, true, u);
    // (worth less to it than the rent posted, it still writes, at what the space is worth: `renewal_for_player`)
    let pays = worth > 0.0;
    let res = players_res(s, v, k, &rec.bbl, c.post, c.term_m, true);
    let going = v.going(s, k);
    let pts = v.ctx.pts_of(firm.fid.map(|f| f.0));
    let hour = tm::hour_cost(firm);
    let typ_load = v.typ_load(s, k);
    let typ = exp_of(&s.econ, ks, typ_load, c.term_m);
    let (mv_foot, mv_lost) = tm::move_cost_yr(&s.econ, ks, c.term_m, Some(firm));
    let cap = v.capacity(s, firm.sector.as_str(), k);
    let mtl = v.months_to_let(s, k);
    // the standard its broker would look for, and the space, as `shop` reads them
    let q = ord(firm.quality, 50.0);
    let budget = v.budget(s, firm, k, q);
    let want = round(c.wants);
    let req_fit = want * REQ_FIT[k];
    // (its weight on the broker's list, the odds it wins the firm once shown, its place)
    let mut cands: Vec<(f64, f64, usize)> = Vec::new();
    for &ri in v.street_of(s, k) {
        if v.rolls[ri] == rec.bbl { continue; }
        let Some(b) = v.seen(ri) else { continue };
        let avail = v.avail(s, ri, b, k);
        let floor = b.min[k];
        if avail < max(floor, min(req_fit, avail + 1.0)) { continue; }
        let mkt = b.mkt(k);
        // the landlord's book as it stands, or as the first firm to look would open it
        let r = roll(s, ri);
        let L = match r.ask.as_ref().and_then(|a| a.get(ks)) {
            Some(l) if l.a.0 > 0.0 && l.a.0.is_finite() && l.c.0.is_finite() => l.clone(),
            _ => tm::ask_of(&mut r.ask.clone().unwrap_or_else(JsMap::new), ks, &s.econ, mkt, m).clone(),
        };
        let post = tm::posted_eff(&L);
        let kp = tm::keen_pow(ks);
        let keen = if mkt > 0.0 && kp != 0.0 { min(4.0, pow(mkt / max(0.01, post), kp)) } else { 1.0 };
        let reach = lr::reach_of(r.vac.as_ref().and_then(|x| x.get(ks)).map_or(0.0, |at| m - at.0), r.broker == Some(true));
        let off = match budget { Some(b) => { let pl = v.places(s, k); (pl.ln[ri] - log(max(1e-6, b))).abs() / pl.width } None => (b.sc(k) - q).abs() / FIT_W };
        let w = avail.sqrt() * exp(-off) * keen * b.care * reach * (0.85 + 0.15 * (1.0 - avail / b.cap(k)));
        if !(w > 0.0) { continue; }
        let mut take = min(want, avail);
        if avail - take < floor { take = if avail <= want * 1.4 { avail } else { max(floor, avail - floor) }; }
        if take < floor { cands.push((w, 0.0, ri)); continue; }
        let pc = tm::place_cost(pts, b.pos, hour);
        let fr = if k == 1 { v.foot_rel_at(s, ri, b) } else { None };
        let load = v.load_of(s, ri, b, k);
        let floor_worth = v.worth(s, firm, budget, k, mkt, b.place[k], b.sc(k), take, pc.0, fr, cap);
        let there = floor_worth + typ - exp_of(&s.econ, ks, load, c.term_m) - mv_foot - mv_lost / max(1.0, take);
        // it wins the firm where the firm's luck with it is above what makes the space worth the least its landlord takes
        // and, where its own space would still do, a better deal than that at both posted rents
        let least = tm::reservation(&L, ks, post, c.term_m, false, b.stressed, mtl, &s.econ);
        // even when this landlord comes down to its own least (`leaves_for`)
        let must = if c.outgrown { least } else { {
            let by = c.sf / max(1.0, take);
            max(least, tight_psf(sales_of(ks, floor_worth), take, min(want, c.sf)) + max((worth - c.post) * by + post, (worth - res) * by + least))
        } };
        let liking = max(1e-9, tm::liking(ks, mkt, going, cap));
        let x = (must - there) / liking;
        let wins = if tm::own_luck(ks) && firm.fid.is_some() { if tm::luck(ks, firm.fid.map(|f| f.0), &v.rolls[ri], || 0.5) > x { 1.0 } else { 0.0 } }
            else { 1.0 - exp(-exp(-max(-50.0, min(50.0, x)))) };
        cands.push((w, wins, ri));
    }
    // none of those shown wins it. All are shown where the list has room; past that each place on it goes by weight among
    // those left, which the ones shown before it, and turned down, have thinned.
    let (mut tot, mut won, mut lost, mut thins) = (0.0, 0.0, 0.0, 0.0);
    let mut likeliest: Option<(f64, usize)> = None;
    for (w, wins, ri) in &cands {
        tot += w; won += w * wins; lost += w * (1.0 - wins); thins += w * w * (1.0 - wins);
        if w * wins > likeliest.map_or(0.0, |x| x.0) { likeliest = Some((w * wins, *ri)); }
    }
    let none_wins = if cands.len() <= SHORTLIST { cands.iter().fold(1.0, |a, x| a * (1.0 - x.1)) } else {
        let each = if lost > 0.0 { thins / lost } else { 0.0 };
        (0..SHORTLIST).fold(1.0, |a, i| a * (1.0 - min(1.0, won / max(1e-12, tot - i as f64 * each))))
    };
    let stays = pow(none_wins, looks(k, c.outgrown) as f64);
    let p = if pays { stays } else { 0.0 };
    let goes = if p >= 0.5 { None } else if stays >= 0.5 { Some(Goes::Rent) } else {
        likeliest.and_then(|x| v.seen(x.1)).map(|b| b.rec.address.clone()).map(if c.outgrown { Goes::Outgrown } else { Goes::Better })
    };
    let out = StayOdds { p, goes };
    dv.memo.insert(key, out.clone());
    out
}

/// streetRolls.ts seekerFirm: the firm a player's-desk tour is for, in talks from now
pub fn seeker_firm(s: &mut GameState, fid: f64, want: f64) -> Option<(Tenant, f64)> {
    if super::devlease::Held::of(s).any(fid) { return None; }
    let i = seeker_ix(s, Some(fid))?;
    let firm = firm_of_seeker(s, i)?;
    s.econ.seekers.as_mut().unwrap()[i].tourM = Some(s.month);
    Some((firm, want))
}
/// Where a firm looking comes from: it is in the town already, it is starting up, or it is opening here from elsewhere.
pub(super) fn origin_of(k: &Seeker) -> LOIOrigin {
    if k.why != SeekerWhy::New { LOIOrigin::Town } else if k.startup == Some(true) { LOIOrigin::Startup } else { LOIOrigin::Away }
}
pub(super) fn origin_of_firm(s: &GameState, fid: f64) -> Option<LOIOrigin> {
    s.econ.seekers.as_ref()?.iter().find(|k| k.fid.0 == fid).map(origin_of)
}
/// The months a firm of this use looks before it signs, and the months it looks for before it gives up.
pub(super) fn search_span(use_: &str) -> (f64, f64) { let k = ki(use_); (SEARCH_M[k], PATIENCE_M[k]) }
/// streetRolls.ts releaseSeeker
pub fn release_seeker(s: &mut GameState, fid: Option<f64>) {
    if let Some(i) = seeker_ix(s, fid) { s.econ.seekers.as_mut().unwrap()[i].tourM = None; }
}
pub fn firm_of_seeker(s: &GameState, i: usize) -> Option<Tenant> {
    let k = &s.econ.seekers.as_ref()?[i];
    if let Some(t) = &k.t { return Some(t.clone()); }
    let from = k.from.as_ref()?;
    s.econ.streetRolls.as_ref()?.get(from)?.t.iter().find(|t| t.fid.map(|f| f.0) == Some(k.fid.0)).cloned()
}

/// streetRolls.ts leaseOutlook: who of the firms looking could take one of the player's empty legs and why the rest
/// do not — the firms looking, those whose need the space holds, the expected takers over their taste, and medians of
/// what the space is worth to them, the least the landlord takes, the move, the bills against the town's, their
/// trade's capacity, and the market rent. None for a use that is not commercial, a deed not held, or nothing to let.
/// A deed not yours is read as it would convey at `price`: the rent roll its seller shows, with the asking rent and the
/// space being made ready that come with it (purchase.rs). None where no roll is shown: a buyer could not know.
pub(crate) fn lease_outlook(s: &mut GameState, p: &P, bbl: &str, use_: &str, price: Option<f64>) -> Option<serde_json::Value> {
    if !COMM.contains(&use_) { return None; }
    let k = ki(use_);
    let rec = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl)? };
    let h = match s.holdings.get(bbl) {
        Some(h) => h.clone(),
        None => {
            let d = holding::disclosure_for(s, bbl)?;
            let mut h: Holding = serde_json::from_value(super::screens::as_if_owned_json(s, bbl, price?, &d, &rec)).ok()?;
            super::playernotes::take_street_listing_of(s, &rec, &mut h);
            h
        }
    };
    let m = s.month.0;
    let avail = max(0.0, round(lr::use_vacant_sf(&rec, &h, use_, Some(m))));
    let cond = holding::HoldView::of(&h).condition;
    let cond_idx = h.condIdx.map_or_else(|| rent::initial_cond_idx(&rec, m, None), |v| v.0);
    let mkt = rent::use_rent_psf_yr(&rec, &s.econ, cond, use_, Some(cond_idx));
    let post = lr::current_ask_psf_yr(&rec, &s.econ, &h, use_) * (1.0 - lr::current_package(&s.econ, &h, use_));
    if !(avail > 0.0) || !(mkt > 0.0) || !(post > 0.0) { return None; }
    let v = View::new(s, p);
    let sc = rent::overall_score(&rec, &s.econ, Some(use_), Some(cond_idx));
    let load = { let lp = value::LandPx::new(&s.econ, v.market.as_ref()); lr::expense_load_psf(&lp, &rec, &s.econ, cond, use_, h.assessed.map(|x| x.0)) };
    let pos = tm::pos_of(&rec);
    let book = h.ask.as_ref().and_then(|a| a.get(use_)).cloned();
    let ff = if k == 1 { v.foot_rel(s, &rec) } else { None };
    let going = v.going(s, k);
    let (mut looking, mut fit, mut would) = (0.0, 0.0, 0.0);
    let (mut w_, mut rs_, mut mv_, mut b_, mut c_, mut t_) = (Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let n_seek = s.econ.seekers.as_ref().map_or(0, |x| x.len());
    let held = super::devlease::Held::of(s);
    for i in 0..n_seek {
        let sk = s.econ.seekers.as_ref().unwrap()[i].clone();
        if sk.r#use.as_str() != use_ || held.signed(sk.fid.0) { continue; }
        looking += 1.0;
        if sk.from.as_deref() == Some(bbl) || avail < sk.want.0 * REQ_FIT[k] { continue; }
        let Some(firm) = firm_of_seeker(s, i) else { continue };
        fit += 1.0;
        let term_m = lr::firm_term_m(&s.econ, &firm);
        let take = min(sk.want.0, avail);
        let cap = v.capacity(s, firm.sector.as_str(), k);
        let pc = tm::place_cost(v.ctx.pts_of(firm.fid.map(|f| f.0)), pos, tm::hour_cost(&firm));
        let worth = v.worth(s, &firm, v.budget(s, &firm, k, sc), k, mkt, place_of(&s.econ, &rec, k, sc, mkt), sc, take, pc.0, ff, cap);
        let moving = sk.from.as_deref().is_some_and(|f| !f.is_empty()) || sk.fromPlayer.as_deref().is_some_and(|f| !f.is_empty());
        let mv = if moving { tm::move_cost_psf_yr(&s.econ, use_, term_m, Some(&firm), take) } else { 0.0 };
        let res = match &book { Some(bk) if bk.a.0 > 0.0 => tm::reservation(bk, use_, post, term_m, false, false, v.months_to_let(s, k), &s.econ), _ => post };
        let typ = v.typ_load(s, k);
        let bills = exp_of(&s.econ, use_, load, term_m) - exp_of(&s.econ, use_, typ, term_m);
        let surplus = worth - bills - mv - res;
        let scale = tm::liking(use_, mkt, going, cap);
        would += if scale > 0.0 { 1.0 - exp(-exp(surplus / scale)) } else if surplus >= 0.0 { 1.0 } else { 0.0 };
        w_.push(worth); rs_.push(res); mv_.push(mv); b_.push(bills); c_.push(cap); t_.push(pc.0 / max(1.0, take));
    }
    let med = |a: &[f64]| -> f64 {
        if a.is_empty() { return 0.0; }
        let mut b = a.to_vec();
        super::firmops::js_sort_by(&mut b, |x, y| x - y);
        let i = b.len() >> 1;
        if b.len() % 2 == 1 { b[i] } else { (b[i - 1] + b[i]) / 2.0 }
    };
    Some(serde_json::json!({ "looking": looking, "fit": fit, "would": would, "worth": med(&w_), "res": med(&rs_), "move": med(&mv_), "bills": med(&b_), "capacity": med(&c_), "travel": med(&t_), "mkt": mkt }))
}

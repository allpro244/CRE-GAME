//! THE PLAYER'S LEASING MONTH (leasing.ts `tickLeasing`), piece by piece.
//!
//! First piece: the paper on every open off-market conversation
//! (`stampApproaches` / `stampApproach`), with the rent roll it reads
//! (`genRentRoll` / `buildRentRoll`, no closing and no settlement).

use crate::fmath::pow;
use crate::fmt::{number_to_string, to_fixed, to_locale_string};
use crate::jsnum::{fixed, imul, max, min, round, to_uint32};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::{autolease, credit, draws, fund, holding, leasedesk as ld, leasereads as lr, lots, rent, respond, signing, stamps, street, streetmonth, tenant, tenantmkt as tm, value, why};
use super::econ::month_label;
use super::holding::HoldView;
use super::leasedesk::{bump_of, recovery_of};
use super::streetmonth::DeskViews;
use super::tables as T;

/// Months before a lease ends that its tenant is asked about renewing. Until then it can be extended early (actions/leasing.rs
/// `blend_extend_quote`), so there is never a month with neither, nor one with both. (The rule was here as a bare 6.)
pub const RENEWAL_M: f64 = 6.0;

fn cond_grade(idx: f64) -> &'static str {
    for &(g, lo) in T::COND_BANDS { if idx >= lo { return g; } }
    "obsolete"
}

/// What `buildRentRoll` writes on the vessel when nothing settles.
pub struct Roll { pub tenants: Vec<Tenant>, pub occ: Option<f64>, pub res_rent_psf: Option<f64> }

/// leasing.ts genRentRoll(s, rec, vessel, distressed, settle = false): the
/// roll drawn on a stream seeded from the deed, with the state's own rng and
/// streams put back afterwards. `vessel` is the empty holding it is drawn on
/// (condition, condIdx, assessed, costBasis).
pub fn gen_rent_roll_unsettled(s: &mut GameState, rec: &ParcelRecord, vessel: &Holding, distressed: bool) -> Roll {
    let saved = s.rng;
    let saved_streams = s.streams.clone();
    let mut hsh: i32 = (2166136261u32 ^ to_uint32(s.seed.0)) as i32;
    let key = if distressed { format!("{}#d", rec.bbl) } else { rec.bbl.clone() };
    for c in key.encode_utf16() { hsh ^= c as i32; hsh = imul(hsh, 16777619); }
    let h = hsh as u32;
    s.rng = JsNum(h as f64);
    if let Some(st) = s.streams.as_mut() { st.set("leasing", JsNum(if h == 0 { 1.0 } else { h as f64 })); }
    let roll = build_rent_roll(s, rec, vessel, distressed);
    s.rng = saved;
    s.streams = saved_streams;
    roll
}

/// A tenant's own open request: a lower rent, or space back.
pub fn ask_of<'a>(s: &'a GameState, t: &Tenant, bbl: &str) -> Option<&'a TenantAsk> {
    s.asks.iter().flatten().find(|a| a.bbl == bbl && a.name == t.name && a.tenantStartM.0 == t.startM.0)
}

fn build_rent_roll(s: &mut GameState, rec: &ParcelRecord, vessel: &Holding, distressed: bool) -> Roll {
    let mut out = Roll { tenants: Vec::new(), occ: None, res_rent_psf: None };
    if !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return out; }
    let mf = lots::mix_of(rec).iter().find(|(k, _)| k == "multifamily").map_or(0.0, |r| r.1);
    if mf > 0.0 {
        let on_roll = s.econ.flatRolls.as_ref().is_some_and(|f| f.get(&rec.bbl).is_some());
        let occ = if on_roll { rent::use_occupancy(rec, &s.econ, "multifamily", false) } else {
            let base = rent::use_occupancy(rec, &s.econ, "multifamily", false);
            let d = if distressed { draws::rrange(s, -0.38, -0.16) } else { draws::rrange(s, -0.05, 0.04) };
            min(0.99, max(0.12, base + d))
        };
        out.occ = Some(occ);
        let mut v = vessel.clone();
        v.occ = Some(JsNum(occ));
        out.res_rent_psf = holding::street_flats_psf(&s.econ, &rec.bbl).or_else(|| Some(holding::flats_mark_psf(rec, &s.econ, &HoldView::of(&v))));
    }
    if !lots::is_commercial(rec) { return out; }
    if let Some(t) = current_roll(s, rec) { out.tenants = t; }
    out
}

/// Who leases space in a building the player does not own, today, on their floors; None where the street keeps no roll of it.
pub fn current_roll(s: &GameState, rec: &ParcelRecord) -> Option<Vec<Tenant>> {
    if !lots::is_commercial(rec) { return None; }
    let mut t = s.econ.streetRolls.as_ref()?.get(&rec.bbl)?.t.clone();
    // assignTenantFloors, then blocksOf (which assigns again)
    ld::assign_tenant_floors(rec, &mut t);
    ld::assign_tenant_floors(rec, &mut t);
    Some(t)
}

/// leasing.ts stampApproach
pub fn stamp_approach(s: &mut GameState, rec: &ParcelRecord, bbl: &str) {
    let Some(a) = s.approaches.get(bbl) else { return };
    if a.refused { return; }
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return; }
    if a.roll.is_some() || a.occ.is_some() { return; }
    let ask = a.ask.map_or(0.0, |v| v.0);
    let idx = stamps::street_cond_idx_at(s, rec);
    let cond = cond_grade(idx);
    let assessed = { let mk = super::land::market_of(&s.econ); let lp = value::LandPx::new(&s.econ, mk.as_ref()); value::freehold_value(&lp, rec, &s.econ, cond, None) };
    let vessel: Holding = serde_json::from_value(serde_json::json!({
        "bbl": rec.bbl, "boughtM": s.month.0, "costBasis": ask, "assessed": assessed, "loan": null,
        "condition": cond, "condIdx": idx, "tenants": [], "cfHistory": [],
    })).expect("vessel");
    let roll = gen_rent_roll_unsettled(s, rec, &vessel, false);
    let a = s.approaches.get_mut(bbl).expect("approach");
    a.cond = Some(serde_json::from_value(serde_json::Value::String(cond.into())).expect("cond"));
    a.condIdx = Some(JsNum(idx));
    a.resRentPsf = roll.res_rent_psf.map(JsNum);
    a.roll = Some(roll.tenants);
    if let Some(o) = roll.occ { a.occ = Some(JsNum(o)); }
}

/// leasing.ts stampApproaches
pub fn stamp_approaches(s: &mut GameState, parcels: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap) {
    let keys: Vec<String> = s.approaches.keys().map(String::from).collect();
    for bbl in keys {
        let Some(a) = s.approaches.get(&bbl) else { continue };
        if a.refused || a.roll.is_some() || a.occ.is_some() { continue; }
        if let Some(rec) = lots::resolve_rec(parcels, s, snap, &bbl) { stamp_approach(s, &rec, &bbl); }
    }
}

// ---------------------------------------------------------------- the month

/// leasing.ts MF_LEASEUP_MAX: the most of a block of flats one month can let
const MF_LEASEUP_MAX: f64 = 0.08;
/// leasing.ts MAKE_READY_PSF: turn cost, $/sf before cost inflation
const MAKE_READY_PSF: f64 = 3.9;
/// What the owner pays when these tenants of one building leave at lease end: the space turned, and each part floor put
/// back into its plate. A renewal letter names it beforehand at today's costs ("moveOutCost").
pub(crate) fn make_ready_cost(rec: &ParcelRecord, out: &[Tenant], cost_idx: f64) -> f64 {
    let sf = out.iter().fold(0.0, |a, t| a + t.sf.0);
    round(sf * MAKE_READY_PSF * cost_idx) + out.iter().fold(0.0, |n, t| n + ld::recombination_cost(rec, t, cost_idx))
}
/// types.ts OPS_SERVICE[].aim (lean, market, institutional)
pub(super) const SVC_AIM: [f64; 3] = [0.22, 0.55, 0.90];
/// types.ts OPS_PLAN[].mult and .lift (defer, fund, reposition)
/// types.ts OPS_PLAN mult: Defer, Maintain.
const PLAN_MULT: [f64; 2] = [0.0, 1.0];

fn tab(t: &[(&str, f64)], k: &str) -> f64 { t.iter().find(|r| crate::state::same(r.0, k)).map_or(f64::NAN, |r| r.1) }
fn truthy(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
fn on(x: Option<bool>) -> bool { x == Some(true) }
fn news(s: &mut GameState, kind: NewsItemKind, text: String, bbl: Option<&str>, why: Option<f64>) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: bbl.map(String::from), why: why.map(JsNum), lease: None });
}
fn ev(k: &str, a: WhyEventA, name: Option<&str>, bbl: &str, n: &[(&str, f64)], t: String) -> super::why::Ev {
    let mut m = JsMap::new();
    for (key, v) in n { m.set(key, JsNum(*v)); }
    super::why::Ev { k: k.into(), a: Some(a), aid: None, name: name.map(String::from), bbl: Some(bbl.into()), n: Some(m), t, m: None }
}
fn credit_label(c: f64) -> String { match c { x if x == 0.0 => "C".into(), x if x == 1.0 => "B".into(), x if x == 2.0 => "A".into(), x => number_to_string(x) } }
fn tenant_use(t: &Tenant, rec: &ParcelRecord) -> String { t.r#use.map_or_else(|| lr::dominant_use(rec), |u| u.as_str().to_string()) }
fn first_leasable(rec: &ParcelRecord) -> String { ld::leasable_uses(rec).into_iter().next().unwrap_or_else(|| "office".into()) }

/// vehicles.ts purseOf: is the deed the fund's
fn purse_is_fund(s: &GameState, h: &Holding) -> bool {
    on(h.fundOwned) && s.fund.as_ref().and_then(|f| f.val()).is_some_and(|f| f.settled != Some(true))
}
/// leasing.ts flatTurnover
fn flat_turnover(e: &Econ) -> f64 {
    e.eco.as_ref().and_then(|x| x.flatMoveOut).map_or_else(|| super::econ::turnover_yr(e, "multifamily"), |v| v.0)
}
/// types.ts raiseAlert (a tenant's, with its bbl and why)
fn raise_alert(s: &mut GameState, bbl: &str, why: f64, title: String, body: String, detail: String) {
    let id = s.nextAlertId.map_or(1.0, |v| v.0);
    s.nextAlertId = Some(JsNum(id + 1.0));
    let text = format!("{title}. {body}");
    let q = s.month;
    s.alerts.get_or_insert_with(Vec::new).push(Alert { id: JsNum(id), q, kind: AlertKind::from_js("tenant").unwrap(), tone: AlertTone::from_js("bad").unwrap(),
        title, body, detail: Some(detail), bbl: Some(bbl.into()), why: Some(JsNum(why)), stops: Some(true) });
    s.news.insert(0, NewsItem { q, kind: NewsItemKind::Warn, text, bbl: None, why: Some(JsNum(why)), lease: None });
    let alerts = s.alerts.as_mut().unwrap();
    if alerts.len() > 8 { let k = alerts.len() - 8; alerts.drain(..k); }
}
/// streetRolls.ts catchShareOf: the block's share of the town's footfall
fn catch_share_of(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Option<f64> {
    let foot = s.blockFoot.as_ref()?;
    let mut tot = 0.0;
    for (_, v) in foot.0.iter() { tot += v.0; }
    let dm = super::demand::demand_model(p);
    let i = *dm.of_bbl_ix.get(bbl)?;
    let v = foot.get(&dm.of_bbl[i].1)?.0;
    if tot > 0.0 { Some(v / tot) } else { None }
}
/// streetRolls.ts playerTenantLeft: a firm whose lease is over moves into the space it signed for elsewhere (true), or is
/// out looking, as it has been since it gave notice
fn player_tenant_left(s: &mut GameState, p: &JsMap<ParcelRecord>, t: &mut Tenant, bbl: &str, why_id: Option<f64>) -> bool {
    if on(t.defaulted) || streetmonth::is_closing(t) { return false; }
    if streetmonth::move_in(s, p, t) { return true; }
    street::to_seekers_from(s, t, "move", Some(bbl));
    if let Some(sk) = s.econ.seekers.as_mut().and_then(|v| v.last_mut()).filter(|sk| Some(sk.fid) == t.fid) {
        if let Some(at) = t.nonRenewM { sk.since = at; }
        if let Some(w) = why_id.filter(|w| *w != 0.0 && !w.is_nan()) { sk.whyId = Some(JsNum(w)); }
    }
    false
}
/// leasing.ts ageMarketedSpace: how long each leg's empty space has been on the market
fn age_marketed_space(rec: &ParcelRecord, h: &mut Holding, m: f64) {
    for k in ["office", "retail", "industrial"] {
        if !(lots::use_rentable_sf(rec, k) > 0.0) { continue; }
        let a = lr::use_vacant_sf(rec, h, k, Some(m));
        let on_mkt = a >= street::min_lettable_sf(rec, k) && !on(h.leasingHold);
        let was = h.mktSince.as_ref().and_then(|x| x.get(k)).cloned();
        if !on_mkt {
            if was.is_some() {
                let ms = h.mktSince.as_mut().unwrap();
                ms.remove(k);
                if ms.is_empty() { h.mktSince = None; }
            }
            continue;
        }
        let ms = h.mktSince.get_or_insert_with(JsMap::new);
        let Some(w) = was else { ms.set(k, HoldingMktSinceEntry { m: JsNum(m), sf: JsNum(round(a)) }); continue };
        let mut w = w;
        if a > w.sf.0 { w.m = JsNum(fixed(w.m.0 + (m - w.m.0) * (a - w.sf.0) / a, 2)); }
        w.sf = JsNum(round(a));
        ms.set(k, w);
    }
}

/// The share of an owner's rent at which one tenant is said on its own: 10%, where a public company must name a customer
/// [S] (FASB ASC 280-10-50-42, major customers; SFAS 131, 1997).
pub const MAJOR_TENANT: f64 = 0.10;
/// A year of all the rent the player collects: the commercial leases, and the apartments let at what their tenants pay.
pub fn rent_collected(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap) -> f64 {
    let mut sum = 0.0;
    for (bbl, h) in &s.holdings.0 {
        for t in &h.tenants { sum += t.rentPsf.0 * t.sf.0; }
        let (Some(occ), Some(psf)) = (h.occ, h.resRentPsf) else { continue };
        if let Some(rec) = lots::resolve_rec(p, s, snap, bbl) { sum += occ.0 * psf.0 * lots::use_rentable_sf(&rec, "multifamily"); }
    }
    sum
}
/// A bankrupt tenant too small to stop for.
struct SmallFailure { name: String, address: String, rent_yr: f64, kept: f64, text: String, why: f64 }
/// The month's small bankruptcies: one in its own words, several in one line, the largest named.
fn tell_small(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, mut small: Vec<SmallFailure>) {
    if small.len() < 2 {
        if let Some(x) = small.pop() { news(s, NewsItemKind::Warn, x.text, None, Some(x.why)); }
        return;
    }
    let lost = small.iter().fold(0.0, |a, x| a + x.rent_yr);
    let kept = small.iter().fold(0.0, |a, x| a + x.kept);
    let share = lost / max(1.0, lost + rent_collected(s, p, snap)) * 100.0;
    small.sort_by(|a, b| b.rent_yr.total_cmp(&a.rent_yr));
    let named: Vec<String> = small.iter().take(3).map(|x| format!("{} at {}", x.name, x.address)).collect();
    let more = if small.len() > 3 { format!(" and {} more", small.len() - 3) } else { String::new() };
    news(s, NewsItemKind::Warn, format!("{} smaller tenants went bankrupt and left: {}{more}. ${}K a year of rent gone, {}% of your rent roll. Deposits kept: ${}K.",
        small.len(), named.join(", "), number_to_string(round(lost / 1000.0)), to_fixed(share, 1), to_fixed(kept / 1000.0, 0)), None, None);
}

/// Why a tenant goes that signed, before the player bought its building, for one still going up.
const PRELET_ELSEWHERE: &str = "they have signed for space in a building still going up";
/// leasing.ts tickLeasing: the player's leasing month
pub fn tick_leasing(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap) {
    credit::loc_memo_clear();
    // one set of views for the month, as TS keeps them on the state object
    let mut dv = DeskViews::new(p);
    let q = s.month.0;
    // each firm's row in the town's books (rows move only in the economy's own step)
    let rows = streetmonth::row_map(s);
    // A tenant without its industry may need the same firm register. Neither
    // the rows nor their industries move during leasing. Build it at most once.
    let mut industries = None;
    let held = super::devlease::Held::of(s);
    stamp_approaches(s, p, snap);
    {
        let (holdings, devs) = (&s.holdings, &s.developments);
        // (one touring on the player's counter has its answer to give first)
        s.lois.retain(|l| (l.expiresM.0 > q || l.awaitM.is_some() && l.pending.is_some()) && holdings.get(&l.bbl).is_some_and(|h| !on(h.groundLeased))
            && (l.kind != LOIKind::Prelease || devs.get(&l.bbl).is_some()));
    }
    // the tenants who toured answer
    let due: Vec<(f64, LOIPending)> = s.lois.iter()
        .filter(|l| l.awaitM.is_some_and(|a| !(a.0 > q)) && l.pending.is_some())
        .map(|l| (l.id.0, l.pending.clone().unwrap())).collect();
    for (id, pd) in due {
        let c = respond::Counter { rent_psf: Some(pd.rentPsf.0), ti_psf: Some(pd.tiPsf.0), free_m: Some(pd.freeM.0), bump_pct: Some(pd.bumpPct.0),
            term_m: Some(pd.termM.0), best_final: false, due: true };
        let _ = respond::respond_loi(s, p, snap, id, respond::Action::Counter, Some(c));
    }
    credit::loc_memo_clear();
    // a relief ask let lapse is an answer
    if s.asks.as_ref().is_some_and(|a| !a.is_empty()) {
        let live = |s: &GameState, a: &TenantAsk| a.expiresM.0 > q && s.holdings.get(&a.bbl).is_some_and(|h| !on(h.groundLeased));
        let all = s.asks.clone().unwrap();
        let lapsed: Vec<TenantAsk> = all.iter().filter(|a| !live(s, a)).cloned().collect();
        let kept: Vec<TenantAsk> = all.iter().filter(|a| live(s, a)).cloned().collect();
        s.asks = Some(kept);
        for a in lapsed {
            let Some(h) = s.holdings.get_mut(&a.bbl) else { continue };
            let Some(t) = h.tenants.iter_mut().find(|x| x.name == a.name && x.startM.0 == a.tenantStartM.0) else { continue };
            t.strainedM = Some(JsNum(q));
            let rec = lots::resolve_rec(p, s, snap, &a.bbl);
            let addr = rec.map_or_else(|| a.bbl.clone(), |r| r.address.clone());
            let what = if a.kind == Some(TenantAskKind::Giveback) { "Request to hand space back" } else { "Rent relief request" };
            news(s, NewsItemKind::Info, format!("{what} lapsed · {} · {}. Full rent stays due.", a.name, addr), None, None);
        }
        if s.asks.as_ref().is_some_and(|a| a.is_empty()) { s.asks = None; }
    }
    signing::withdraw_dead_letters(s, p, snap, q, None);

    let mut ask_issued = false;
    let mut small: Vec<SmallFailure> = Vec::new();
    let bbls: Vec<String> = s.holdings.keys().map(String::from).collect();
    for bbl in bbls {
        if s.holdings.get(&bbl).is_none() { continue; }
        let Some(rec) = lots::resolve_rec(p, s, snap, &bbl) else { continue };
        macro_rules! hm { () => { s.holdings.get_mut(&bbl).unwrap() } }
        macro_rules! hr { () => { s.holdings.get(&bbl).unwrap() } }
        if on(hr!().groundLeased) {
            let h = hm!();
            h.broker = None; h.leasingHold = None; h.specSuites = None; h.makeReady = None; h.planCutM = None; super::parts::end_jobs(h);
            if !h.tenants.is_empty() { h.tenants = Vec::new(); }
            h.occ = None; h.flats = None;
            continue;
        }
        // THE FLATS
        let res_share = lots::mix_of(&rec).iter().find(|(k, _)| k == "multifamily").map_or(0.0, |r| r.1);
        let let_by_register = res_share > 0.0 && hr!().flats.as_ref().is_some_and(|f| f.m.0 == q);
        if res_share > 0.0 && !let_by_register {
            let e = &s.econ;
            let h = hr!();
            let target = rent::use_occupancy(&rec, e, "multifamily", false);
            let res_sf = lots::use_rentable_sf(&rec, "multifamily");
            let stab = rent::use_occupancy(&rec, e, "multifamily", true);
            let now = h.occ.map_or_else(|| if h.deliveredM.is_some_and(|d| q - d.0 < 1.0) { 0.0 } else { target }, |v| v.0);
            let stock_mf = e.stock.get("multifamily").map_or(0.0, |v| v.0);
            let ov = super::citygov::opening_vac("multifamily");
            let occ_city = e.occupied.get("multifamily").map_or(stock_mf * (1.0 - ov), |v| v.0);
            let pool_mf = e.pool.as_ref().and_then(|x| x.get("multifamily")).map_or(occ_city, |v| v.0);
            let movers = occ_city * flat_turnover(e) / 12.0 + max(0.0, (pool_mf - occ_city) * 0.055);
            let vacant_city = max(1.0, stock_mf - occ_city);
            let mine = max(0.0, res_sf * (1.0 - now));
            let occ_share = if stock_mf > 0.0 { occ_city / stock_mf } else { 1.0 - ov };
            let quality = max(0.3, stab / max(0.01, occ_share));
            let mut flat = HoldView::of(h);
            let ask_now = holding::managed_rent_psf_yr(&rec, e, &flat, "multifamily");
            flat.stance = Some(0.0);
            let ask_ratio = ask_now / max(0.01, holding::managed_rent_psf_yr(&rec, e, &flat, "multifamily"));
            let weight = quality * pow(max(0.5, ask_ratio), -3.0);
            let share = min(1.0, (mine * weight) / max(mine, vacant_city));
            let won = if on(h.leasingHold) { 0.0 } else { min(min(movers * share, res_sf * MF_LEASEUP_MAX), mine) };
            let left = res_sf * now * flat_turnover(e) / 12.0;
            let jitter = draws::rrange(s, -0.002, 0.002);
            let occ = min(0.99, max(0.0, now + (won - left) / max(1.0, res_sf) + jitter));
            hm!().occ = Some(JsNum(occ));
            let h = hr!();
            let mkt = holding::flats_mark_psf(&rec, &s.econ, &HoldView::of(h));
            let in_place = h.resRentPsf.map_or(mkt, |v| v.0);
            let r = fixed(holding::flat_roll_month(&s.econ, rec.yearBuilt.0, in_place, mkt, res_sf * now, left, won), 4);
            hm!().resRentPsf = Some(JsNum(r));
        }
        let renovating = hr!().renovatingUntilM.is_some_and(|r| q < r.0);
        // (a conversion's space is off the market until it opens; what lets before then is a pre-lease, devlease.rs)
        let closed = renovating || s.developments.get(&bbl).is_some();

        // CONDITION, SERVICE AND THE CAPITAL PLAN
        if !renovating && rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 {
            {
                let h = hm!();
                h.lastCapM = Some(h.lastCapM.unwrap_or(h.boughtM));
                if h.condIdx.is_none() { h.condIdx = Some(JsNum(rent::initial_cond_idx(&rec, h.boughtM.0, Some(h.condition.as_str())))); }
            }
            // the four parts (value.ts syncParts, stepParts): wear and upkeep land on each part
            let ceil = rent::cond_ceiling(&rec, q);
            let mut pts = super::parts::sync_parts(hm!(), ceil, &rec);
            let was = hr!().condition.as_str();
            let wear = ld::cond_wear(&rec, q);
            let leaking = super::parts::roof_leaking(&pts);
            for i in 0..4 { pts[i] -= super::parts::part_wear(&rec, i, wear); }
            {
                let h = hm!();
                let svc = h.service.map_or(0.0, |v| v.0);
                let aim = SVC_AIM[(svc + 1.0) as usize];
                let cur = h.svcIdx.map_or(ld::SVC_START, |v| v.0);
                h.svcIdx = Some(JsNum(cur + (aim - cur) * ld::SVC_SPEED));
            }
            let plan = min(1.0, hr!().plan.map_or(1.0, |v| v.0)) as usize;
            let want = ld::cap_plan_bill_mo(value::replacement_cost(&rec, &s.econ), wear, PLAN_MULT[plan]);
            if want > 0.0 && (s.cash.0 >= want || credit::fundable_on(s, &mut dv, p, snap, true, &bbl) >= want) {
                let paid = credit::fund_and_book(s, &mut dv, p, snap, want, "capex", true, Some(&bbl));
                signing::partner_funds(s, &bbl, paid);
                for i in 0..4 { pts[i] += super::parts::part_upkeep_back(&rec, i, wear, q, leaking); }
                let h = hm!();
                h.lastCapM = Some(JsNum(q));
            } else if want > 0.0 {
                let h = hm!();
                if h.planCutM.map(|v| v.0) != Some(q - 1.0) || h.planCutSinceM.is_none() { h.planCutSinceM = Some(JsNum(q)); }
                h.planCutM = Some(JsNum(q));
            }
            let (now_cond, plan_cut) = {
                let h = hm!();
                for x in pts.iter_mut() { *x = max(0.20, min(ceil, *x)); }
                h.parts = Some(super::parts::to(pts));
                h.condIdx = Some(JsNum(super::parts::parts_mean(&pts)));
                let g = cond_grade(h.condIdx.unwrap().0);
                h.condition = serde_json::from_value(serde_json::Value::String(g.into())).expect("a grade");
                (g, h.planCutM.map(|v| v.0))
            };
            if now_cond != was && tab(T::CONDITION_RENT_MULT, now_cond) < tab(T::CONDITION_RENT_MULT, was) {
                let text = if now_cond == "obsolete" {
                    format!("{} is now obsolete. Building systems at end of life. Lower rents and fewer lenders until renovated.", rec.address)
                } else {
                    format!("{} downgraded to {} condition. Expect lower rents.{}", rec.address, now_cond,
                        if plan_cut.is_some_and(|c| q - c < 24.0) { " Planned repairs were not paid for." } else { "" })
                };
                news(s, NewsItemKind::Warn, text, None, None);
            }
        }

        if !lots::is_commercial(&rec) { continue; }

        // one that has signed for a building still going up (`devlease::sign_for_job`) stays month to month until it opens. If it never
        // will, the tenant is asked again, with three months to sign in, as any letter gives
        for i in 0..hr!().tenants.len() {
            let t = &hr!().tenants[i];
            if t.leavingFor.is_none() { continue; }
            let Some(to) = t.next.as_ref().map(|n| n.bbl.clone()) else { continue };
            let mut t = t.clone();
            // (its owners have settled on closing it since)
            if streetmonth::is_closing(&t) { t.next = None; }
            else if s.econ.streetRolls.as_ref().is_some_and(|r| r.get(&to).is_some()) || s.holdings.get(&to).is_some() { continue; }
            else {
                let until = max(t.endM.0, q + 1.0);
                if !super::devlease::waits_for_job(s, &mut t, until) {
                    (t.next, t.leavingFor, t.nonRenewM, t.nonRenewWhy) = (None, None, None, None);
                    if t.endM.0 <= q { t.endM = JsNum(q + 3.0); }
                }
            }
            hm!().tenants[i] = t;
        }

        ld::ask_stood(hm!(), 1.0);

        // LEASES THAT RAN OUT, and the renewals that follow them
        for t in hr!().tenants.iter().filter(|t| t.renewal.as_ref().is_some_and(|r| r.fromM.0 <= q)).cloned().collect::<Vec<_>>() {
            let r = t.renewal.as_ref().unwrap();
            news(s, NewsItemKind::Info, format!("Renewal starts · {} · {}. ${}/sf on {} sf, from ${}/sf on {} sf.", t.name, rec.address,
                to_fixed(r.rentPsf.0, 2), to_locale_string(round(r.sf.0)), to_fixed(t.rentPsf.0, 2), to_locale_string(round(t.sf.0))), None, None);
        }
        signing::renewals_start(s, &rec, &bbl);
        let moved_out: Vec<Tenant> = hr!().tenants.iter().filter(|t| t.endM.0 <= q).cloned().collect();
        if !moved_out.is_empty() {
            let left: Vec<usize> = hr!().tenants.iter().enumerate().filter(|(_, t)| t.endM.0 <= q).map(|(i, _)| i).collect();
            hm!().tenants.retain(|t| t.endM.0 > q);
            signing::letters_follow(s, &bbl, &left);
            let cost_idx = s.econ.costIdx.0;
            let out_sf = moved_out.iter().fold(0.0, |a, t| a + t.sf.0);
            let turn_cost = make_ready_cost(&rec, &moved_out, cost_idx);
            s.cash = JsNum(s.cash.0 - turn_cost);
            fund::log_books_deed(s, "capex", turn_cost, &bbl, false);
            signing::partner_funds(s, &bbl, turn_cost);
            let returned = moved_out.iter().fold(0.0, |a, t| a + t.deposit.map_or(0.0, |d| d.0));
            if returned > 0.0 { signing::move_deposit(s, &bbl, -returned); }
            let mut entries: Vec<HoldingMakeReadyItem> = Vec::new();
            for mo in &moved_out {
                let u = tenant_use(mo, &rec);
                let block = ld::block_id_for_sf(&rec, hm!(), &u, mo.sf.0);
                entries.push(HoldingMakeReadyItem { sf: mo.sf, r#use: mo.r#use, readyM: JsNum(q + lr::make_ready_months(&u)), blockId: block.map(JsNum) });
            }
            let down = entries.iter().fold(f64::NEG_INFINITY, |a, e| max(a, e.readyM.0 - q));
            hm!().makeReady.get_or_insert_with(Vec::new).extend(entries);
            let mut order: Vec<usize> = (0..moved_out.len()).collect();
            order.sort_by(|&a, &b| {
                let (x, y) = (&moved_out[a], &moved_out[b]);
                let d = y.sf.0 * y.rentPsf.0 - x.sf.0 * x.rentPsf.0;
                d.partial_cmp(&0.0).unwrap_or(std::cmp::Ordering::Equal)
            });
            let mut left_why: Vec<(usize, f64)> = Vec::new();
            for &i in order.iter().take(4) {
                let mo = &moved_out[i];
                let mut c = mo.clone();
                tenant::tenant_fin(&mut s.econ, &mut c);
                let books = streetmonth::why_tenant_books(s, &c);
                let text = format!("{} left at lease end · {}k sf · −${}k/yr{}", mo.name, to_fixed(mo.sf.0 / 1000.0, 1),
                    number_to_string(round(mo.rentPsf.0 * mo.sf.0 / 1000.0)),
                    mo.nonRenewWhy.as_deref().filter(|w| !w.is_empty()).map_or(String::new(), |w| format!(" · {w}")));
                let e = ev("tenant.left", WhyEventA::Tenant, Some(&mo.name), &rec.bbl, &[("sf", mo.sf.0), ("rentYr", round(mo.rentPsf.0 * mo.sf.0))], text);
                let id = why::why(s, e, &[Some(books)]);
                left_why.push((i, id));
            }
            let mut moved: Vec<bool> = Vec::with_capacity(moved_out.len());
            for (i, mo) in moved_out.iter().enumerate() {
                let u = tenant_use(mo, &rec);
                signing::note_tenant_sf_change(s, &u, mo.sf.0);
                let outcome = match mo.nonRenewWhy.as_deref().filter(|w| !w.is_empty()) { Some(w) => format!("did not renew: {w}"), None => "lease expired, no renewal".into() };
                let row: PropertyEvent = serde_json::from_value(serde_json::json!({
                    "m": q, "kind": "tenant-out", "party": mo.name, "sf": round(mo.sf.0), "use": u,
                    "amount": round(mo.rentPsf.0 * 100.0) / 100.0, "outcome": outcome,
                })).expect("an event");
                signing::record_property_event(s, &rec.bbl, row);
                let w = left_why.iter().find(|x| x.0 == i).map(|x| x.1);
                let mut t = mo.clone();
                moved.push(player_tenant_left(s, p, &mut t, &rec.bbl, w));
            }
            let mut notable: Option<(&Tenant, bool)> = None;
            {
                let mut ix: Vec<usize> = (0..moved_out.len()).collect();
                let key = |t: &Tenant| (q - t.startM.0) * 2.0 + t.sf.0 / 1000.0;
                ix.sort_by(|&a, &b| { let d = key(&moved_out[b]) - key(&moved_out[a]); d.partial_cmp(&0.0).unwrap_or(std::cmp::Ordering::Equal) });
                if let Some(&i) = ix.first() { notable = Some((&moved_out[i], moved[i])); }
            }
            let mut gone = String::new();
            if let Some((n, moved)) = notable {
                let yrs_in = ((q - n.startM.0) / 12.0).floor();
                if yrs_in >= 8.0 || n.sf.0 >= 8000.0 {
                    let to = n.next.as_ref().filter(|_| moved).and_then(|x| lots::resolve_rec(p, s, snap, &x.bbl));
                    gone = format!(" {}{} {}.", n.name, if yrs_in >= 8.0 { format!(" ({} years)", number_to_string(yrs_in)) } else { String::new() },
                        to.map_or(if streetmonth::is_closing(n) { "closed" } else { "moved out; seeking space elsewhere" }.to_string(), |r| format!("moved to {}", r.address)));
                }
            }
            let left_ids: Vec<Option<f64>> = left_why.iter().map(|x| Some(x.1)).collect();
            // (the page's Open items reads the make-ready off this line: ui/docket/build.ts)
            let text = format!("Lease expiry · {} · {}k sf vacant · ${}K make-ready · {} month{} until it can be leased.{}", rec.address, to_fixed(out_sf / 1000.0, 1),
                to_fixed(turn_cost / 1000.0, 0), number_to_string(down), if down == 1.0 { "" } else { "s" }, gone);
            let n = moved_out.len() as f64;
            let e = ev("building.rollover", WhyEventA::Player, None, &rec.bbl, &[("sf", out_sf), ("firms", n), ("monthsToMarket", down)],
                format!("{} · {} lease{} expired · {}k sf vacant", rec.address, number_to_string(n), if n == 1.0 { "" } else { "s" }, to_fixed(out_sf / 1000.0, 1)));
            let w = why::why(s, e, &left_ids);
            news(s, NewsItemKind::Info, text, None, Some(w));
        }
        {
            let pre_let = super::devlease::job_lets(s, &bbl) == Some(true);
            let h = hm!();
            if let Some(mr) = h.makeReady.as_mut() {
                mr.retain(|m| m.readyM.0 > q);
                if mr.is_empty() { h.makeReady = None; }
            }
            // (a job's lot has no space yet: its broker is working the building to come)
            let empty = lr::vacant_sf(&rec, h);
            let job = s.developments.get(&bbl).is_some();
            if on(h.broker) && !job && empty <= 500.0 { h.broker = None; }
            // "Hire for all" stands: a building with space to let again has its broker back (one dropped there alone is `Some(false)`)
            let hire = on(s.brokerAll) && h.broker.is_none() && if job { pre_let } else { empty > 500.0 && lots::is_commercial(&rec) };
            if hire { h.broker = Some(true); }
            age_marketed_space(&rec, h, q);
            if hire { news(s, NewsItemKind::Info, if job { format!("Leasing broker hired · {} · under construction.", rec.address) } else { format!("Leasing broker hired · {} · {} sf vacant.", rec.address, to_locale_string(round(empty))) }, None, None); }
        }

        // TENANTS THAT FAIL
        let mut i = hr!().tenants.len();
        while i > 0 {
            i -= 1;
            let credit_open = s.econ.creditIdx.0;
            let insolvent = {
                let row = streetmonth::row_in(s, &rows, &hr!().tenants[i]);
                let GameState { econ, holdings, .. } = &mut *s;
                let t = &mut holdings.get_mut(&bbl).unwrap().tenants[i];
                let due = tenant::rent_bill(t, q);
                tenant::tick_tenant_fin(econ, t, due, credit_open, row, false);
                tenant::tenant_insolvent(t.fin.as_ref().unwrap())
            };
            if !insolvent {
                let fails = tab(T::BACKGROUND_FAIL, &number_to_string(hr!().tenants[i].credit.0));
                let u; let fell = { u = draws::rng(s); u < fails };
                if streetmonth::owners_settle_on_closing(&hr!().tenants[i], u, fails) { hm!().tenants[i].nonRenewWhy = Some(streetmonth::CLOSING.into()); }
                if !fell { continue; }
            }
            let t = hr!().tenants[i].clone();
            let kept = round(t.deposit.map_or(0.0, |d| d.0));
            let why_books = streetmonth::why_tenant_books(s, &t);
            hm!().tenants.remove(i);
            signing::release_held(hm!(), &t);
            signing::letters_follow(s, &bbl, &[i]);
            if kept > 0.0 { fund::log_books_deed(s, "noi", kept, &bbl, true); }
            if kept > 0.0 && purse_is_fund(s, hr!()) {
                if let Some(f) = s.fund.as_mut().and_then(|f| f.val_mut()) { f.deedSettled = Some(JsNum(f.deedSettled.map_or(0.0, |v| v.0) + kept)); }
            }
            let merge = ld::recombination_cost(&rec, &t, s.econ.costIdx.0);
            if merge > 0.0 {
                s.cash = JsNum(s.cash.0 - merge);
                fund::log_books_deed(s, "capex", merge, &bbl, false);
                signing::partner_funds(s, &bbl, merge);
            }
            let u = tenant_use(&t, &rec);
            let down = lr::make_ready_months(&u);
            let block = ld::block_id_for_sf(&rec, hm!(), &u, t.sf.0);
            hm!().makeReady.get_or_insert_with(Vec::new).push(HoldingMakeReadyItem { sf: t.sf, readyM: JsNum(q + down), r#use: t.r#use, blockId: block.map(JsNum) });
            signing::note_tenant_sf_change(s, &u, t.sf.0);
            let rsf = max(1.0, lots::rentable_sf(&rec));
            hm!().wentDark = Some(HoldingWentDark { q: JsNum(q), name: t.name.clone(), sf: t.sf, share: JsNum(t.sf.0 / rsf) });
            let left_m = t.endM.0 - q;
            let row: PropertyEvent = serde_json::from_value(serde_json::json!({
                "m": q, "kind": "tenant-out", "party": t.name, "sf": round(t.sf.0), "use": u,
                "amount": round(t.rentPsf.0 * 100.0) / 100.0,
                "outcome": format!("went dark (credit {}) with {} month{} left · deposit kept {}", credit_label(t.credit.0), number_to_string(left_m), if left_m == 1.0 { "" } else { "s" },
                    if kept > 0.0 { format!("${}K", number_to_string(round(kept / 1000.0))) } else { "none".into() }),
            })).expect("an event");
            signing::record_property_event(s, &rec.bbl, row);
            let yrs_in = ((q - t.startM.0) / 12.0).floor();
            let tenure = if yrs_in >= 8.0 { format!(", {} years in the building,", number_to_string(yrs_in)) } else { String::new() };
            let left_txt = if left_m / 12.0 > 1.0 { format!("{} years", to_fixed(left_m / 12.0, 1)) } else { format!("{} month{}", number_to_string(left_m), if left_m == 1.0 { "" } else { "s" }) };
            // (the alert's own title names the tenant and the building)
            let empties = format!("{}k sf vacant, {} left on the lease. Deposit kept: ${}K.", to_fixed(t.sf.0 / 1000.0, 1), left_txt, to_fixed(kept / 1000.0, 0));
            let dark_text = format!("{}{} filed for bankruptcy and went dark at {}. {empties}", t.name, tenure, rec.address);
            let rent_yr = t.rentPsf.0 * t.sf.0;
            let e = ev("tenant.dark", WhyEventA::Tenant, Some(&t.name), &rec.bbl, &[("sf", t.sf.0), ("rentYr", round(rent_yr)), ("monthsLeft", left_m)],
                format!("{} went dark · {}k sf · rent roll −${}k/yr", t.name, to_fixed(t.sf.0 / 1000.0, 1), number_to_string(round(rent_yr / 1000.0))));
            let dark_why = why::why(s, e, &[Some(why_books)]);
            // A TENANT THAT MATTERS TO YOU (late game 4): by its share of all the rent you collect, whatever it was of its
            // building. A $539M firm was stopped for $84K a year, 75 times in two years.
            let book_rent = rent_yr + rent_collected(s, p, snap);
            if rent_yr >= MAJOR_TENANT * book_rent {
                let detail = format!("${}K a year of rent gone · {}% of the building · {}% of your rent roll.", number_to_string(round(rent_yr / 1000.0)),
                    number_to_string(round((t.sf.0 / rsf) * 100.0)), number_to_string(round((rent_yr / max(1.0, book_rent)) * 100.0)));
                raise_alert(s, &rec.bbl, dark_why, format!("{} went dark at {}", t.name, rec.address), format!("It filed for bankruptcy{}. {empties}", if yrs_in >= 8.0 { format!(" after {} years in the building", number_to_string(yrs_in)) } else { String::new() }), detail);
            } else {
                small.push(SmallFailure { name: t.name.clone(), address: rec.address.clone(), rent_yr, kept, text: dark_text, why: dark_why });
            }
        }

        // A TENANT THAT HAS SHRUNK ASKS TO HAND SPACE BACK
        if !ask_issued {
            let n = hr!().tenants.len();
            for i in 0..n {
                let t = hr!().tenants[i].clone();
                let left = t.endM.0 - q;
                if left < 12.0 || left > 60.0 || t.renewal.is_some() || t.next.is_some() { continue; }
                if t.reliefAskedM.is_some_and(|r| q - r.0 < 48.0) { continue; }
                if ask_of(s, &t, &bbl).is_some() { continue; }
                let need_g = t.sf.0 * ld::suite_fit(&t);
                if need_g >= t.sf.0 * 0.62 { continue; }
                let u = t.r#use.map_or_else(|| rec.class.as_str().to_string(), |u| u.as_str().to_string());
                let fw = ld::fit_want_sf(&rec, need_g, t.sf.0, Some(&u));
                let new_sf = max(street::min_lettable_sf(&rec, &u), if fw != 0.0 && !fw.is_nan() { fw } else { t.sf.0 });
                let freed = t.sf.0 - new_sf;
                if freed < t.sf.0 * 0.15 { continue; }
                if ld::hash_chance(&format!("gb:{}:{}:{}:{}:{}", number_to_string(s.seed.0), bbl, t.name, number_to_string(t.startM.0), number_to_string(q))) >= 0.05 { continue; }
                hm!().tenants[i].reliefAskedM = Some(JsNum(q));
                ask_issued = true;
                let id = s.nextAskId.map_or(1.0, |v| v.0);
                s.nextAskId = Some(JsNum(id + 1.0));
                s.asks.get_or_insert_with(Vec::new).push(TenantAsk { id: JsNum(id), bbl: bbl.clone(), name: t.name.clone(), tenantStartM: t.startM,
                    sf: t.sf, currentPsf: t.rentPsf, askPsf: t.rentPsf, addM: JsNum(0.0), arrivedM: JsNum(q), expiresM: JsNum(q + 3.0),
                    kind: Some(serde_json::from_value(serde_json::Value::String("giveback".into())).unwrap()), giveSf: Some(JsNum(freed)) });
                let yrs_in = ((q - t.startM.0) / 12.0).floor();
                let who = if yrs_in >= 8.0 { format!(", your tenant of {} years at {},", number_to_string(yrs_in), rec.address) } else { format!(" at {}", rec.address) };
                let text = format!("{}{} wants to hand back {}k sf (downsizing). Take the space back or hold them to the lease. Respond by {}.",
                    t.name, who, to_fixed(freed / 1000.0, 1), month_label(q + 2.0));
                news(s, NewsItemKind::Warn, text, Some(&bbl), None);
                break;
            }
        }
        // A TENANT IN TROUBLE ASKS FOR RELIEF
        if !ask_issued {
            let n = hr!().tenants.len();
            for i in 0..n {
                let t = hr!().tenants[i].clone();
                let left = t.endM.0 - q;
                if left < 12.0 || left > 60.0 || t.renewal.is_some() || t.next.is_some() { continue; }
                if s.lois.iter().any(|l| l.bbl == bbl && l.kind == LOIKind::Expansion && l.tenantIdx.map(|v| v.0) == Some(i as f64)) { continue; }
                if ld::suite_fit(&t) < 0.62 { continue; }
                if t.reliefAskedM.is_some_and(|r| q - r.0 < 48.0) { continue; }
                if ask_of(s, &t, &bbl).is_some() { continue; }
                let u = t.r#use.map_or_else(|| rec.class.as_str().to_string(), |u| u.as_str().to_string());
                // (what others sign at here, whatever this building asks)
                let market = max(1.0, rent::use_rent_psf_yr(&rec, &s.econ, hr!().condition.as_str(), &u, hr!().condIdx.map(|c| c.0)));
                let over = t.rentPsf.0 / market;
                let stress = ld::industry_stress(&s.econ, t.sector.as_str());
                // It asks when its money will not last the year, for the rent at which it lasts the lease it offers. (One in its free months
                // pays no rent to cut. Any that lost money in a month asked, whatever it had in the bank, for 10% or 15% off: a cut
                // that saved few of them, and new shops asked before they had paid their first rent.)
                if !(tenant::lasts_m(&s.econ, &t, tenant::rent_bill(&t, q)) < tenant::DOUBT_M) || t.freeUntilM.is_some_and(|f| f.0 > q) { continue; }
                let add_m = round(24.0 + 24.0 * min(1.0, max(0.0, over - 1.0)) + 24.0 * min(1.0, stress * 2.0));
                let Some(ask_psf) = tenant::rent_to_last(&s.econ, &t, q, left + add_m).map(|r| fixed(r, 2)).filter(|r| *r > 0.0) else { continue };
                // One that would need a rent worth less to its landlord than a no has nothing to offer: no landlord grants that, and a
                // smaller cut would not save it. It goes on paying until its money is gone. (Three in four asked for cuts of 64 to 89%,
                // so the answer was always no.)
                let r = autolease::relief_read(s, &rec, &bbl, &t, ask_psf, left + add_m);
                if r.yes < r.no { continue; }
                // nor for less than its own lawyer costs it
                if (t.rentPsf.0 - ask_psf) * t.sf.0 * left / 12.0 <= autolease::amend_legal(&s.econ, ask_psf * t.sf.0) { continue; }
                hm!().tenants[i].reliefAskedM = Some(JsNum(q));
                ask_issued = true;
                let id = s.nextAskId.map_or(1.0, |v| v.0);
                s.nextAskId = Some(JsNum(id + 1.0));
                s.asks.get_or_insert_with(Vec::new).push(TenantAsk { id: JsNum(id), bbl: bbl.clone(), name: t.name.clone(), tenantStartM: t.startM,
                    sf: t.sf, currentPsf: t.rentPsf, askPsf: JsNum(ask_psf), addM: JsNum(add_m), arrivedM: JsNum(q), expiresM: JsNum(q + 3.0), kind: None, giveSf: None });
                let yrs_in = ((q - t.startM.0) / 12.0).floor();
                let who = if yrs_in >= 8.0 { format!(", your tenant of {} years at {},", number_to_string(yrs_in), rec.address) } else { format!(" at {}", rec.address) };
                let why_txt = if stress > 0.3 { format!("{} downturn", T::INDUSTRY_LABEL.iter().find(|r| r.0 == t.sector.as_str()).map_or("undefined", |r| r.1).to_lowercase()) } else { "its business is losing money".into() };
                let text = format!("{}{} requests rent relief ({}). Paying ${}/sf vs ${} market. Offers ${}/sf for {} more years of term. Respond by {}.",
                    t.name, who, why_txt, to_fixed(t.rentPsf.0, 2), to_fixed(market, 2), to_fixed(ask_psf, 2), number_to_string(round(add_m / 12.0)), month_label(q + 2.0));
                news(s, NewsItemKind::Warn, text, None, None);
                break;
            }
        }

        // THE ANNIVERSARY BUMP, THE COVENANT, AND THE HEADCOUNT
        let catch = catch_share_of(s, p, &bbl);
        let n = hr!().tenants.len();
        for i in 0..n {
            let age = q - hr!().tenants[i].rentM.unwrap_or(hr!().tenants[i].startM).0;
            if age > 0.0 && age % 12.0 == 0.0 {
                let GameState { econ, holdings, .. } = &mut *s;
                let t = &mut holdings.get_mut(&bbl).unwrap().tenants[i];
                t.rentPsf = JsNum(fixed(t.rentPsf.0 * (1.0 + bump_of(t.bumpPct) / 100.0), 2));
                let fg = lr::fin_grade(tenant::tenant_fin(econ, t));
                let u = tenant_use(t, &rec);
                let sized = ld::size_grade(&u, t.sf.0 * ld::suite_fit(t));
                t.credit = JsNum(min(sized.unwrap_or(t.credit.0), fg));
            }
            let u = tenant_use(&hr!().tenants[i], &rec);
            let ind_of = industries.get_or_insert_with(|| streetmonth::industry_map(s));
            let t = &mut s.holdings.get_mut(&bbl).unwrap().tenants[i];
            streetmonth::staff_month(&s.econ, t, &u, if u == "retail" { catch } else { None }, ind_of, false);
        }

        // A TENANT THAT HAS GROWN ASKS FOR THE SPACE NEXT DOOR
        let mut i = 0;
        while i < hr!().tenants.len() && !on(hr!().leasingHold) && !closed {
            let t = hr!().tenants[i].clone();
            let ix = i;
            i += 1;
            let need = t.sf.0 * ld::suite_fit(&t);
            if need < t.sf.0 * 1.30 { continue; }
            if t.endM.0 - q < 12.0 || t.renewal.is_some() || t.next.is_some() { continue; }
            if t.askedM.is_some_and(|a| q - a.0 < 24.0) { continue; }
            if s.lois.iter().any(|l| l.bbl == bbl && l.tenantIdx.map(|v| v.0) == Some(ix as f64)) { continue; }
            // one asking you for a lower rent, or to hand space back, wants no more of it
            if ask_of(s, &t, &bbl).is_some() { continue; }
            let u = t.r#use.map_or_else(|| first_leasable(&rec), |u| u.as_str().to_string());
            let free = lr::use_vacant_sf(&rec, hr!(), &u, Some(q));
            let dead = ld::unlettable_remainder_sf(&rec, hr!(), Some(&u));
            let remnant = if dead > 0.0 { min(free, dead).floor() } else { 0.0 };
            if remnant > 0.0 {
                hm!().tenants[ix].askedM = Some(JsNum(q));
                let leg_market = holding::managed_rent_psf_yr(&rec, &s.econ, &HoldView::of(hr!()), &u);
                let id = s.nextLoiId.0; s.nextLoiId = JsNum(id + 1.0);
                let mut loi: LOI = serde_json::from_value(serde_json::json!({
                    "id": id, "arrivedM": q, "bbl": bbl, "kind": "expansion", "use": u, "name": t.name, "sector": t.sector, "credit": t.credit.0,
                    "sf": remnant, "rentPsf": fixed(leg_market, 2), "termM": max(24.0, t.endM.0 - q), "tiPsf": 0, "freeM": 0, "bumpPct": bump_of(t.bumpPct),
                    "net": t.net, "recovery": recovery_of(&t), "expiresM": q + 3.0, "tenantIdx": ix,
                })).expect("a letter");
                loi.ind = t.ind;
                s.lois.push(loi);
                let text = format!("Expansion request · {} · {} · {} sf adjacent, below the {} sf minimum suite. Coterminous with their lease. Awaiting your answer.",
                    t.name, rec.address, to_locale_string(remnant), to_locale_string(street::min_lettable_sf(&rec, &u)));
                news(s, NewsItemKind::Deal, text, Some(&bbl), None);
                continue;
            }
            // all the empty floor is there to take, as it is for a street firm (streetmonth.rs firm_month). An address once had to keep up to 30%
            // empty, in the player's buildings alone.
            if free < street::min_lettable_sf(&rec, &u) { continue; }
            let want_sf = ld::fit_want_sf(&rec, min(free, need - t.sf.0), free, Some(&u));
            if want_sf == 0.0 || want_sf.is_nan() || want_sf > free + lots::typical_suite_sf(&rec, &u) * 0.15 { continue; }
            hm!().tenants[ix].askedM = Some(JsNum(q));
            let x_term = max(24.0, t.endM.0 - q);
            let hc = hr!().clone();
            let (face, pkg) = ld::letter_post(&s.econ, &rec, &hc, &u);
            let x_post_eff = face * (1.0 - pkg);
            let score = rent::overall_score(&rec, &s.econ, Some(&u), hc.condIdx.map(|v| v.0));
            let mkt_here = rent::use_rent_psf_yr(&rec, &s.econ, hc.condition.as_str(), &u, hc.condIdx.map(|v| v.0));
            let mut firm = hr!().tenants[ix].clone();
            let x_offer = streetmonth::offer_for_player(s, &mut dv, &mut firm, &u, want_sf, &rec, score, mkt_here, x_post_eff, x_term, true);
            hm!().tenants[ix] = firm;
            if !(x_offer.bid > 0.0) { continue; }
            let x_eff = x_post_eff * x_offer.bid;
            let hc = hr!().clone();
            let fit = ld::fit_out_psf(&s.econ, &rec, &hc, &u, x_term, ld::shell_share(&rec, &hc, &u, q), 1.0);
            let (r_psf, ti_psf, free_m) = ld::letter_terms(face, x_eff, fit, x_term, &u, 1.0);
            let id = s.nextLoiId.0; s.nextLoiId = JsNum(id + 1.0);
            let mut loi: LOI = serde_json::from_value(serde_json::json!({
                "id": id, "arrivedM": q, "bbl": bbl, "kind": "expansion", "use": u, "name": t.name, "sector": t.sector, "credit": t.credit.0,
                "sf": want_sf, "rentPsf": r_psf, "termM": x_term, "tiPsf": ti_psf, "freeM": free_m, "bumpPct": bump_of(t.bumpPct),
                "net": t.net, "recovery": recovery_of(&t), "expiresM": q + 3.0, "tenantIdx": ix,
            })).expect("a letter");
            loi.ind = t.ind;
            ld::stamp_money(&mut loi, &s.econ, &u, Some(&t));
            ld::stamp_reservation(&mut loi, x_eff, x_offer.res, x_offer.patience_m, x_offer.alt.as_deref());
            s.lois.push(loi);
            let text = format!("{} at {} wants the adjacent {}k sf, coterminous with their lease.", t.name, rec.address, to_fixed(want_sf / 1000.0, 1));
            news(s, NewsItemKind::Deal, text, Some(&bbl), None);
        }

        // RENEWALS, SIX MONTHS OUT, or as soon after as the tenant can be asked: with a letter on the desk for more room, a hold
        // on the leasing, or a building bought later than that, it could not be
        // one that had signed for a building still going up when its building was bought gives notice; if that falls through, it is asked
        for t in hm!().tenants.iter_mut() {
            let goes = t.fid.is_some_and(|f| held.signed(f.0));
            if goes && t.leavingFor.is_none() { t.leavingFor = Some(PRELET_ELSEWHERE.into()); }
            if !goes && t.leavingFor.as_deref() == Some(PRELET_ELSEWHERE) { (t.leavingFor, t.nonRenewM, t.nonRenewWhy) = (None, None, None); }
        }
        let mut i = 0;
        while i < hr!().tenants.len() && !on(hr!().leasingHold) {
            let ix = i;
            i += 1;
            if hr!().tenants[ix].endM.0 > q + RENEWAL_M || hr!().tenants[ix].next.is_some() && hr!().tenants[ix].nonRenewM.is_some() { continue; }
            let t = hr!().tenants[ix].clone();
            if t.nonRenewM.is_some() {
                // it goes, and has signed nowhere yet: it looks while its lease here runs
                if t.leavingFor.as_deref().is_some_and(|x| !x.is_empty()) { continue; }
                let hc = hr!().clone();
                let case = ld::renewal_case(&mut s.econ, &rec, &hc, &t, q);
                let mut firm = t;
                streetmonth::look_elsewhere(s, &mut dv, &mut firm, &rec, &case);
                hm!().tenants[ix] = firm;
                continue;
            }
            if s.lois.iter().any(|l| l.bbl == bbl && l.tenantIdx.map(|v| v.0) == Some(ix as f64)) { continue; }
            // (an office whose owners have settled on closing it gives its notice now, and looks nowhere else)
            let closing = streetmonth::is_closing(&t).then_some(streetmonth::CLOSING);
            if closing.is_some() { hm!().tenants[ix].leavingFor = closing.map(String::from); }
            if let Some(lf) = closing.or(t.leavingFor.as_deref().filter(|x| !x.is_empty())) {
                let lf = lf.to_string();
                { let tt = &mut hm!().tenants[ix]; tt.nonRenewM = Some(JsNum(q)); tt.nonRenewWhy = Some(lf.clone()); }
                let text = format!("Non-renewal · {} · {}: {}. {}k sf available {}.", t.name, rec.address, lf, to_fixed(t.sf.0 / 1000.0, 1), month_label(t.endM.0));
                news(s, NewsItemKind::Warn, text, None, None);
                continue;
            }
            let hc = hr!().clone();
            let case = ld::renewal_case(&mut s.econ, &rec, &hc, &t, q);
            let mut firm = t.clone();
            let answer = streetmonth::renewal_for_player(s, &mut dv, &mut firm, &rec, &case);
            hm!().tenants[ix] = firm;
            if let Err(goes) = &answer {
                let w = goes.line();
                { let tt = &mut hm!().tenants[ix]; tt.nonRenewM = Some(JsNum(q)); tt.nonRenewWhy = Some(w.clone()); }
                let yrs_in = ((q - t.startM.0) / 12.0).floor();
                let text = format!("Non-renewal · {}{} · {}: {}. {}k sf available {}.", t.name, if yrs_in >= 8.0 { format!(" ({} years)", number_to_string(yrs_in)) } else { String::new() },
                    rec.address, w, to_fixed(t.sf.0 / 1000.0, 1), month_label(t.endM.0));
                news(s, NewsItemKind::Warn, text, None, None);
                continue;
            }
            let Ok(stay) = answer else { continue };
            let ld::RenewalCase { use_: t_use, sf, face, post: r_post_eff, term_m, .. } = case;
            let stay_res = stay.res.unwrap_or(r_post_eff);
            let renew_eff = r_post_eff * stay.bid;
            let renew_term = round(term_m);
            let refresh = lr::renewal_refresh_share((q - t.fitM.map_or(t.startM.0, |v| v.0)) / 12.0);
            let hc = hr!().clone();
            let fit = ld::fit_out_psf(&s.econ, &rec, &hc, &t_use, renew_term, 0.0, 1.0) * refresh;
            let (r_psf, ti_psf, free_m) = ld::letter_terms(face, renew_eff, fit, renew_term, &t_use, refresh);
            let bump = round(max(0.0, min(5.0, bump_of(t.bumpPct) - min(0.35, 8.0 * max(0.0, ld::labour_slack(&s.econ))))) * 4.0) / 4.0;
            let id = s.nextLoiId.0; s.nextLoiId = JsNum(id + 1.0);
            let mut loi: LOI = serde_json::from_value(serde_json::json!({
                "id": id, "arrivedM": s.month.0, "bbl": bbl, "kind": "renewal", "use": t_use, "name": t.name, "sector": t.sector, "credit": t.credit.0,
                "sf": sf, "rentPsf": r_psf, "termM": renew_term, "tiPsf": ti_psf, "freeM": free_m, "bumpPct": bump,
                "net": t.net, "recovery": recovery_of(&t), "expiresM": t.endM.0, "tenantIdx": ix,
            })).expect("a letter");
            loi.ind = t.ind;
            ld::stamp_money(&mut loi, &s.econ, &t_use, Some(&t));
            ld::stamp_reservation(&mut loi, renew_eff, Some(stay_res), stay.patience_m, stay.alt.as_deref());
            s.lois.push(loi);
        }

        // DARK MONTHS, AND THE TOURS THAT BECOME LETTERS
        let vac = lr::vacant_sf(&rec, hr!()) - lr::not_ready_sf(hr!(), q, None);
        let min_dom = street::min_lettable_sf(&rec, &lr::dominant_use(&rec));
        if vac >= min_dom && !on(hr!().leasingHold) && !closed {
            let h = hm!(); h.darkMs = Some(JsNum(h.darkMs.map_or(0.0, |v| v.0) + 1.0));
        } else if truthy(hr!().darkMs) {
            hm!().darkMs = Some(JsNum(0.0));
        }
        let open_tours = |s: &GameState| -> usize {
            let mut seen: Vec<f64> = Vec::new();
            for l in s.lois.iter().filter(|l| l.bbl == bbl && l.kind == LOIKind::New) {
                let k = l.tourId.map_or(-l.id.0, |v| v.0);
                if !seen.contains(&k) { seen.push(k); }
            }
            seen.len()
        };
        let loi_cap = if vac > rec.bldgArea.0 * 0.5 { 3 } else { 2 };
        if !closed && !on(hr!().leasingHold) && vac >= min_dom && open_tours(s) < loi_cap {
            let mut picks: Vec<EconPlayerToursItem> = s.econ.playerTours.as_ref().map_or_else(Vec::new, |v| v.iter().filter(|x| x.bbl == bbl).cloned().collect());
            if !picks.is_empty() { if let Some(v) = s.econ.playerTours.as_mut() { v.retain(|x| x.bbl != bbl); } }
            for pi in 0..picks.len() {
                if on(picks[pi].done) { continue; }
                picks[pi].done = Some(true);
                let pk = picks[pi].clone();
                if open_tours(s) >= loi_cap { streetmonth::release_seeker(s, Some(pk.fid.0)); continue; }
                let u = pk.r#use.as_str().to_string();
                let leg_vac = lr::use_vacant_sf(&rec, hr!(), &u, Some(q));
                if !(leg_vac > 400.0) { streetmonth::release_seeker(s, Some(pk.fid.0)); continue; }
                let spec_live = hr!().specSuites.as_ref().is_some_and(|sp| sp.r#use.as_str() == u && s.month.0 >= sp.readyM.0);
                let shell = if spec_live { 0.0 } else { ld::shell_share(&rec, hr!(), &u, q) };
                let pool_sf = leg_vac;
                let floor_sf = street::min_lettable_sf(&rec, &u);
                let Some((first, first_want)) = streetmonth::seeker_firm(s, pk.fid.0, pk.want.0) else { continue };
                let want = min(min(leg_vac, pool_sf), max(floor_sf, round(first_want)));
                let Some((block, sf, demise_sf)) = ld::match_block(&rec, hm!(), &u, want) else { streetmonth::release_seeker(s, first.fid.map(|v| v.0)); continue };
                if truthy(hr!().minLeaseSf) && sf < min(hr!().minLeaseSf.unwrap().0, leg_vac - 1.0) { streetmonth::release_seeker(s, first.fid.map(|v| v.0)); continue; }
                let last_block = block.sf.0 >= leg_vac - 1.0;
                if !last_block && sf > pool_sf + street::min_lettable_sf(&rec, &u) * 0.15 { streetmonth::release_seeker(s, first.fid.map(|v| v.0)); continue; }
                let demise_cost = if demise_sf > 0.0 { round(ld::DEMISE_PSF * demise_sf * s.econ.costIdx.0) } else { 0.0 };
                let b_cond = hr!().condIdx.map_or_else(|| rent::initial_cond_idx(&rec, s.month.0, None), |v| v.0);
                let b_score = rent::overall_score(&rec, &s.econ, Some(&u), Some(b_cond));
                let mut party: Vec<Tenant> = vec![first];
                let mut party_tour: Vec<usize> = vec![pi];
                for oi in 0..picks.len() {
                    if party.len() >= 3 || oi == pi || picks[oi].r#use.as_str() != u || on(picks[oi].done) { continue; }
                    if let Some((more, _)) = streetmonth::seeker_firm(s, picks[oi].fid.0, picks[oi].want.0) {
                        party.push(more); party_tour.push(oi); picks[oi].done = Some(true);
                    }
                }
                let n_tour = party.len();
                {
                    let m = s.month;
                    let h = hm!();
                    let mut log: Vec<JsNum> = h.tourLog.clone().unwrap_or_default().into_iter().filter(|x| x.0 > m.0 - 24.0).collect();
                    for _ in 0..n_tour { log.push(m); }
                    h.tourLog = Some(log);
                }
                let tour_id = s.nextTourId.map_or(1.0, |v| v.0);
                s.nextTourId = Some(JsNum(tour_id + 1.0));
                for k in 0..n_tour {
                    let mut seeker = party[k].clone();
                    let t_q = seeker.quality.map_or(b_score, |v| v.0);
                    let (_, term_bias, tt_ti, _) = tm::tenant_quality_terms(t_q, b_score);
                    let credit = seeker.credit.0;
                    let term_m = round(lr::firm_term_m(&s.econ, &seeker)
                        * (if sf > lots::typical_suite_sf(&rec, &u) * 2.5 { 1.15 } else { 1.0 })
                        * max(0.8, 1.0 - 5.0 * max(0.0, ld::labour_slack(&s.econ))) * term_bias);
                    let hc = hr!().clone();
                    let post_face = lr::current_ask_psf_yr(&rec, &s.econ, &hc, &u) * (if spec_live { 1.05 } else { 1.0 });
                    let post_eff = post_face * (1.0 - lr::current_package(&s.econ, &hc, &u));
                    let tour = &picks[party_tour[k]];
                    let (patience, hold_share) = streetmonth::hold_back(s, &seeker, &u, false);
                    let (bid, res, taste_u, read): (f64, Option<f64>, Option<f64>, Option<serde_json::Value>) = if let Some(o) = tour.opt.as_ref() {
                        // (the suite may be more than the feet it was read at: one shown to a larger firm on the same tour, or the last of the
                        // space. It pays for every foot, and only those it needs are worth anything to it: streetmonth.rs `shop`)
                        let spare = o.why.as_ref().map_or(0.0, |w| w.worth.0) * max(0.0, 1.0 - tour.want.0 / max(1.0, sf));
                        let opt = ld::TourOpt { joint: o.joint.0 - spare, post: o.post.0, res: o.res.0, u: o.u.map(|v| v.0) };
                        let alt = tour.alt.as_ref().map(|a| tm::DealSide { post: a.post.0, joint: a.joint.0, res: a.res.0 });
                        // a leasing broker has bargained by the time the letter is written: it opens halfway to the street's deal
                        let house = on(hc.broker);
                        let (bid, res, tu, rp, rj) = ld::tour_open(&opt, alt.as_ref(), post_eff, if house { ld::brokered_hold(hold_share) } else { hold_share });
                        let mut read = serde_json::json!({ "post": rp, "joint": rj });
                        // what the firm would have opened at with nobody bargaining, as a share of the post
                        if house && bid > 0.0 {
                            read["bid"] = serde_json::json!(fixed(bid, 4));
                            read["firstBid"] = serde_json::json!(fixed(ld::tour_open(&opt, alt.as_ref(), post_eff, hold_share).0, 4));
                        }
                        if let Some(a) = alt.as_ref() {
                            read["altJoint"] = serde_json::json!(fixed(a.joint, 4));
                            read["altPost"] = serde_json::json!(fixed(a.post, 4));
                            read["altGive"] = serde_json::json!(fixed(a.post - a.res, 4));
                        }
                        if let Some(w) = o.why.as_ref() {
                            let mut wv = serde_json::to_value(w).expect("why");
                            if let Some(m) = wv.as_object_mut() { for (_, v) in m.iter_mut() { if let Some(x) = v.as_f64() { *v = serde_json::json!(fixed(x, 4)); } } }
                            read["why"] = wv;
                        }
                        (bid, Some(res), tu, Some(read))
                    } else {
                        let mkt_here = rent::use_rent_psf_yr(&rec, &s.econ, hc.condition.as_str(), &u, hc.condIdx.map(|v| v.0));
                        let o = streetmonth::offer_for_player(s, &mut dv, &mut seeker, &u, sf, &rec, b_score, mkt_here, post_eff, term_m, false);
                        (o.bid, o.res, None, None)
                    };
                    if !(bid > 0.0) { streetmonth::release_seeker(s, seeker.fid.map(|v| v.0)); continue; }
                    let offer_eff = post_eff * bid;
                    let hc = hr!().clone();
                    let fit = ld::fit_out_psf(&s.econ, &rec, &hc, &u, term_m, shell, tt_ti) * (if spec_live { 0.12 } else { 1.0 });
                    let (r_psf, ti_psf, free_m) = ld::letter_terms(post_face, offer_eff, fit, term_m, &u, 1.0);
                    let rcv = street::lease_basis(&u);
                    let id = s.nextLoiId.0; s.nextLoiId = JsNum(id + 1.0);
                    let mut j = serde_json::json!({
                        "id": id, "arrivedM": s.month.0, "tourId": tour_id, "bbl": bbl, "use": u, "kind": "new", "quality": round(t_q),
                        "name": seeker.name, "sector": seeker.sector, "credit": credit, "sf": sf, "blockId": block.id.0, "demiseSf": demise_sf,
                        "demiseCost": demise_cost, "rentPsf": r_psf, "termM": term_m, "tiPsf": ti_psf, "freeM": free_m,
                        "bumpPct": ld::roll_bump_pct(&s.econ, credit), "net": rcv == "nnn", "recovery": rcv, "expiresM": q + 3.0,
                    });
                    if let Some(f) = seeker.fid {
                        j["fid"] = serde_json::json!(f.0);
                        j["origin"] = serde_json::json!(streetmonth::origin_of_firm(s, f.0));
                    }
                    if let Some(tu) = taste_u { j["tasteU"] = serde_json::json!(tu); }
                    if let Some(r) = read { j["tourRead"] = r; }
                    let mut loi: LOI = serde_json::from_value(j).expect("a letter");
                    loi.ind = seeker.ind;
                    let alt_bbl = tour.alt.as_ref().and_then(|a| a.bbl.clone());
                    ld::stamp_money(&mut loi, &s.econ, &u, Some(&seeker));
                    ld::stamp_reservation(&mut loi, offer_eff, res, Some(patience), alt_bbl.as_deref());
                    s.lois.push(loi);
                }
                if on(hr!().autoLease) && !on(hr!().groundLeased) { continue; }
                let text = if n_tour > 1 { format!("{} LOIs for the same {}k sf at {}. Only one can sign.", n_tour, to_fixed(sf / 1000.0, 1), rec.address) }
                    else { format!("LOI received · {}.", rec.address) };
                news(s, NewsItemKind::Info, text, None, None);
            }
        }
    }

    tell_small(s, p, snap, small);
    autolease::auto_lease_desk_in(s, &mut dv, p, snap);
    signing::withdraw_dead_letters(s, p, snap, q, None);
}

/// leasing.ts settleLeasingPayables: the fit-out and commission cheques that waited for money, paid in
/// order while there is money; the first that cannot be paid holds every one behind it
pub fn settle_leasing_payables(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap) {
    let Some(list) = s.leasingPayables.clone().filter(|v| !v.is_empty()) else { return };
    credit::loc_memo_clear();
    let mut dv = DeskViews::new(p);
    let mut keep: Vec<GameStateLeasingPayablesItem> = Vec::new();
    for pay in list {
        if !keep.is_empty() || (if on(pay.accrued) { credit::fundable_now(s, &mut dv, p, snap, true) } else { credit::fundable_on(s, &mut dv, p, snap, true, &pay.bbl) }) < pay.amount.0 { keep.push(pay); continue; }
        if on(pay.accrued) { credit::fund_and_book(s, &mut dv, p, snap, pay.amount.0, "leasing", true, None); continue; }
        credit::fund_and_book(s, &mut dv, p, snap, pay.amount.0, "leasing", true, Some(&pay.bbl));
        if s.holdings.get(&pay.bbl).is_some() { signing::partner_funds(s, &pay.bbl, pay.amount.0); }
    }
    s.leasingPayables = if keep.is_empty() { None } else { Some(keep) };
}

/// tax.ts tickTaxAppeals: an appeal decided on the evidence of the deed's value today
pub fn tick_tax_appeals(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap) {
    use super::demand::money;
    credit::loc_memo_clear();
    let mut dv = DeskViews::new(p);
    let bbls: Vec<String> = s.holdings.keys().map(String::from).collect();
    for bbl in bbls {
        let Some(app) = s.holdings.get(&bbl).and_then(|h| h.taxAppeal.clone()) else { continue };
        if s.month.0 < app.decideM.0 { continue; }
        {
            let h = s.holdings.get_mut(&bbl).unwrap();
            h.taxAppeal = None;
            h.lastTaxAppealM = Some(s.month);
            if on(h.groundLeased) { continue; }
        }
        let hc = s.holdings.get(&bbl).unwrap().clone();
        let evidence = round(credit::owned_holding_value(s, &mut dv, p, snap, &hc));
        let assessed = hc.assessed.map_or(app.assessedAtFile.0, |v| v.0);
        let won = evidence > 0.0 && assessed > evidence * 1.05;
        let month = s.month.0;
        let row = move |amount: f64, outcome: String| -> PropertyEvent {
            serde_json::from_value(serde_json::json!({ "m": month, "kind": "planning", "amount": amount, "outcome": outcome })).expect("an event")
        };
        if won {
            let target = min(app.target.0, if evidence != 0.0 { evidence } else { app.target.0 });
            let before = round(assessed);
            let now = min(before, target);
            s.holdings.get_mut(&bbl).unwrap().assessed = Some(JsNum(now));
            let annual = max(0.0, round((before - now) * value::tax_rate(&s.econ)));
            let text = format!("Tax appeal won: {} assessment reduced to {}. Real estate taxes down about {}/yr.", money(before), money(now), money(annual));
            news(s, NewsItemKind::Deal, text, Some(&bbl), None);
            let r = row(now, format!("Tax appeal won; assessment reduced from {} to {}", money(before), money(now)));
            signing::record_property_event(s, &bbl, r);
        } else {
            let text = format!("Tax appeal denied. Assessment stays {}. Filing cost not recovered.", money(assessed));
            news(s, NewsItemKind::Warn, text, Some(&bbl), None);
            let r = row(assessed, "Tax appeal denied; assessment stands".into());
            signing::record_property_event(s, &bbl, r);
        }
    }
}

/// leasehold.ts tickLeaseholds: the ground rent a leasehold pays steps each year and resets to market
/// at each review (never down): on your buildings, and on the ones sold on with their land already gone
pub fn tick_leaseholds(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap) {
    let bbls: Vec<String> = s.holdings.keys().chain(s.econ.landLeases.iter().flat_map(|l| l.keys())).map(String::from).collect();
    let put = |s: &mut GameState, bbl: &str, g: HoldingGroundRentOut| match s.holdings.get_mut(bbl) {
        Some(h) => h.groundRentOut = Some(g),
        None => if let Some(l) = s.econ.landLeases.as_mut() { l.set(bbl, g); },
    };
    let m = s.month.0;
    for bbl in bbls {
        let Some(mut g) = super::appraise::land_lease_of(s, &bbl).cloned() else { continue };
        if m - g.lastStepM.0 >= 12.0 {
            g.rentYr = JsNum(round(g.rentYr.0 * (1.0 + g.stepPct.0)));
            g.lastStepM = JsNum(g.lastStepM.0 + 12.0);
        }
        let every = g.resetEveryM.map_or(T::GROUND_FMV_RESET_M, |v| v.0);
        let reset = !(m - g.lastResetM.unwrap_or(g.startM).0 < every || m >= g.endM.0);
        let bare = if reset && p.get(&bbl).is_some() { lots::resolve_rec(p, s, snap, &bbl).map(|r| super::appraise::bare_lot(&r)) } else { None };
        let Some(bare) = bare else { put(s, &bbl, g); continue };
        let yrs_left = (g.endM.0 - m) / 12.0;
        let land = { let mk = super::land::market_of(&s.econ); value::LandPx::new(&s.econ, mk.as_ref()).value(&bare) };
        let market = round(land * super::appraise::ground_rent_rate(&s.econ, g.stepPct.0, 1.0, min(every / 12.0, yrs_left)));
        let old = g.rentYr.0;
        g.rentYr = JsNum(max(old, market));
        g.lastResetM = Some(JsNum(m));
        g.lastStepM = JsNum(m);
        let (holder, now) = (g.holder.clone(), g.rentYr.0);
        put(s, &bbl, g);
        if s.holdings.get(&bbl).is_none() { continue; }
        let addr = lots::resolve_rec(p, s, snap, &bbl).map_or_else(|| bbl.clone(), |r| r.address.clone());
        let (kind, text) = if now > old {
            (NewsItemKind::Warn, format!("Ground rent under {} reset to market by {}: ${} to ${} a year ({}-year review).", addr, holder, to_locale_string(old), to_locale_string(now), number_to_string(every / 12.0)))
        } else {
            (NewsItemKind::Info, format!("Ground rent under {} reviewed at market by {}; stays ${} a year (upward only).", addr, holder, to_locale_string(old)))
        };
        news(s, kind, text, None, None);
    }
}

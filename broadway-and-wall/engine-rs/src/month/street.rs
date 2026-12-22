//! BUILDINGS JOIN AND LEAVE THE STREET (streetRolls.ts `syncStreetRolls`,
//! with `syncFlats`): a building that stops being the street's sends its
//! firms looking; one the player sold keeps its tenants and its listing; a
//! delivery opens empty, or with the firms that pre-let it on the paper they
//! signed (leasing.ts `streetLease`). The opening's fill (`growOpeningStreet`)
//! runs only when the town is founded and is not ported.

use serde_json::{json, Value};
use crate::fmath::{log, pow};
use crate::jsnum::{fixed, max, min, round};
use crate::state::{JsMap, JsNum};
use crate::state::types::*;
use super::{land, lots, rent, value};
use super::tables as T;

const COMM: [&str; 3] = ["office", "retail", "industrial"];
fn nz(x: f64) -> f64 { if x.is_nan() { 0.0 } else { x } }
fn ord(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }
/// `x as T` through its JSON name (an enum from the string the TypeScript holds)
fn as_enum<T: serde::de::DeserializeOwned>(k: &str) -> T { serde_json::from_value(Value::String(k.into())).expect("enum name") }

/// hashU (streetRolls.ts)
fn hash_u(seed: f64, key: &str) -> f64 {
    let mut h: u32 = 2166136261u32 ^ crate::jsnum::to_uint32(seed);
    for c in key.encode_utf16() { h ^= c as u32; h = h.wrapping_mul(16777619); }
    h ^= h >> 15; h = h.wrapping_mul(0x2c1b3c6d); h ^= h >> 12;
    h as f64 / 4294967296.0
}

pub(crate) fn use_of(t: &Tenant) -> &'static str { t.r#use.map_or("office", |u| u.as_str()) }

/// lvlNow: the class's feet a worker against the opening's (records the opening's on first read)
pub(super) fn lvl_now(e: &mut Econ, k: &str) -> f64 {
    let Some(l) = e.spaceLvl.as_ref().and_then(|m| m.get(k)).map(|v| v.0) else { return 1.0 };
    let l0m = e.spaceLvl0.get_or_insert_with(JsMap::new);
    let l0 = match l0m.get(k) { Some(v) => v.0, None => { l0m.set(k, JsNum(l)); l } };
    max(0.2, l / max(1e-6, l0))
}
/// rentSpw: feet a worker answering the rent (offices only)
pub(super) fn rent_spw(e: &mut Econ, k: &str) -> f64 {
    if k != "office" { return 1.0; }
    let el = -(0.55 + 0.24) / 2.0;
    let idx = e.effRentIdx.as_ref().and_then(|m| m.get(k)).map(|v| v.0)
        .or_else(|| e.rentIdx.get(k).map(|v| v.0)).unwrap_or(0.0);
    let r = idx / max(0.05, ord(e.cpi, 1.0));
    if !(r > 0.0) { return 1.0; }
    let m = e.spwRent0.get_or_insert_with(JsMap::new);
    let r0 = match m.get(k) { Some(v) => v.0, None => { m.set(k, JsNum(r)); r } };
    pow(r / max(1e-6, r0), el)
}
/// indOfTrade: a firm's industry, its trade's, by the town's mix, on a hash of its id
fn ind_of_trade(s: &GameState, t: &Tenant) -> f64 {
    let k = use_of(t);
    let idx = |id: &str| T::INDUSTRY_IDS.iter().position(|x| *x == id).map_or(f64::NAN, |i| i as f64);
    let opts = T::get(T::TRADE_TO_INDUSTRY, k).and_then(|m| T::get(m, t.sector.as_str()));
    let Some(opts) = opts.filter(|o| !o.is_empty()) else { return idx(T::get(T::FLOOR_DEFAULT, k).unwrap_or("")) };
    let lq = s.econ.townLQ.as_ref();
    let w_of = |id: &str, w: f64| { let i = idx(id); w * lq.and_then(|l| if i.is_nan() { None } else { l.get(i as usize) }).map_or(1.0, |v| v.0) };
    let tot: f64 = opts.iter().fold(0.0, |a, (id, w)| a + w_of(id, *w));
    let mut x = hash_u(s.seed.0, &format!("ind|{}", t.fid.map_or("undefined".to_string(), |f| crate::fmt::number_to_string(f.0)))) * tot;
    for (id, w) in opts.iter() { x -= w_of(id, *w); if x < 0.0 { return idx(id); } }
    idx(opts[opts.len() - 1].0)
}
/// ensureFirm: a firm identity, its industry, its heads in reference feet
pub(crate) fn ensure_firm(s: &mut GameState, t: &mut Tenant) { ensure_firm_in(s, t, None) }
/// ensureFirm with the month's book of firms' industries (indNow), once the month's roll has read it
pub(super) fn ensure_firm_in(s: &mut GameState, t: &mut Tenant, ind: Option<&std::collections::HashMap<u64, f64>>) {
    if t.fid.is_none() { let n = ord(s.econ.nextFid, 1.0) + 1.0; s.econ.nextFid = Some(JsNum(n)); t.fid = Some(JsNum(n)); }
    if t.ind.is_none() && use_of(t) != "multifamily" {
        let booked = ind.and_then(|m| m.get(&(t.fid.unwrap().0 + 0.0).to_bits()).copied());
        t.ind = Some(JsNum(booked.unwrap_or_else(|| ind_of_trade(s, t))));
    }
    if t.staffSign.is_none() { t.staffSign = Some(t.staff.unwrap_or(JsNum(1.0))); }
    if t.hcRef.is_none() { let l = lvl_now(&mut s.econ, use_of(t)); t.hcRef = Some(JsNum(t.sf.0 / l)); }
}
pub(crate) fn firm_hc(t: &Tenant) -> f64 { ord(t.hcRef, t.sf.0) * ord(t.staff, 1.0) / max(0.2, ord(t.staffSign, 1.0)) }
/// firmNeedNow
fn firm_need_now(s: &mut GameState, t: &mut Tenant) -> f64 {
    ensure_firm(s, t);
    let k = use_of(t);
    firm_hc(t) * lvl_now(&mut s.econ, k) * rent_spw(&mut s.econ, k)
}
/// toSeekers: a firm into the looking pool
fn to_seekers(s: &mut GameState, t: &mut Tenant, why: &str) { to_seekers_from(s, t, why, None) }
/// toSeekers with `fromPlayer`: a firm leaving the player's building, with the rent it paid there
pub(super) fn to_seekers_from(s: &mut GameState, t: &mut Tenant, why: &str, from_player: Option<&str>) {
    let u = use_of(t);
    if !COMM.contains(&u) { return; }
    ensure_firm(s, t);
    let mut firm = t.clone();
    firm.freeUntilM = None;
    firm.deposit = Some(JsNum(0.0));
    let want = round(firm_need_now(s, &mut firm));
    let k = Seeker { fid: t.fid.unwrap(), r#use: as_enum(u), want: JsNum(want), since: s.month, why: as_enum(why), from: None, t: Some(firm),
        tourM: None, fromPlayer: None, was: None, whyId: None, midLease: None };
    let mut k = k;
    if let Some(b) = from_player.filter(|b| !b.is_empty()) { k.fromPlayer = Some(b.to_string()); k.was = Some(SeekerWas { rent: t.rentPsf }); }
    s.econ.seekers.get_or_insert_with(Vec::new).push(k);
}

/// minLettableSf (leasing.ts)
pub(crate) fn min_lettable_sf(rec: &ParcelRecord, u: &str) -> f64 {
    if u == "multifamily" { return 450.0; }
    min(T::COMMERCIAL_SUITE_MIN, lots::typical_suite_sf(rec, u)).floor()
}
/// tenantExpensePsfYr (leasing.ts)
pub(super) fn tenant_expense_psf_yr(basis: &str, load: f64, term_m: f64, e: &Econ) -> f64 {
    if !(load > 0.0) || basis == "gross" { return 0.0; }
    if basis == "nnn" { return load; }
    let t = max(1.0, term_m / 12.0);
    let g = max(0.0, e.inflExp.map(|v| v.0).or_else(|| e.nat.as_ref().map(|n| n.inflExp.0)).unwrap_or(0.02));
    let growth = if g > 1e-6 { (pow(1.0 + g, t) - 1.0) / (t * log(1.0 + g)) - 1.0 } else { 0.0 };
    load * growth
}
pub(super) fn deposit_months(credit: f64) -> f64 { if credit == 2.0 { 1.0 } else if credit == 1.0 { 1.5 } else { 2.0 } }
/// leasing.ts leaseBasis
pub(super) fn lease_basis(u: &str) -> &'static str { if u == "office" { "base" } else if u == "multifamily" { "gross" } else { "nnn" } }

/// streetLease (leasing.ts) for a firm with only its name, trade and covenant
#[allow(clippy::too_many_arguments)]
pub(super) fn street_lease(s: &GameState, m: Option<&crate::land::market::Market>, rec: &ParcelRecord, cond: &str, cond_idx: f64, u: &str, sf: f64,
    name: &str, sector: &Sector, credit: f64, rent_mult: f64, term_m: f64, free_m: f64) -> Tenant {
    let e = &s.econ;
    let lp = value::LandPx::new(e, m);
    let assessed = value::asset_value(&lp, rec, e, cond, None);
    let market = rent::use_rent_psf_yr(rec, e, cond, u, Some(cond_idx));
    let rent_psf = fixed(market * rent_mult, 2);
    let recovery = lease_basis(u);
    // stopPsfNow on the vessel: no abatement, no systems programme, the market's service
    let tax = assessed * value::tax_rate(e) * (1.0 - 0.0) / max(1.0, lots::rentable_sf(rec));
    let stop = value::opex_psf(u, e) * value::loc_opex_mult(rec, e, u) + tax;
    let month = s.month.0;
    let t = json!({
        "name": name, "use": u, "sector": sector, "credit": credit, "sf": round(sf), "rentPsf": rent_psf,
        "net": recovery == "nnn", "recovery": recovery,
        "baseStopPsf": fixed(stop, 2), "expPsf": fixed(tenant_expense_psf_yr(recovery, stop, term_m, e), 2),
        "startM": month, "endM": month + max(12.0, round(term_m)) + max(0.0, round(free_m)),
        "deposit": round((rent_psf * sf) / 12.0 * deposit_months(credit)),
    });
    let mut t: Tenant = serde_json::from_value(t).expect("a street lease");
    // set here, not through the JSON above: a NaN there would read back as absent, where the TypeScript keeps the key
    t.baseStopPsf = Some(JsNum(fixed(stop, 2)));
    t.expPsf = Some(JsNum(fixed(tenant_expense_psf_yr(recovery, stop, term_m, e), 2)));
    t.deposit = Some(JsNum(round((rent_psf * sf) / 12.0 * deposit_months(credit))));
    if free_m > 0.0 { t.freeUntilM = Some(JsNum(month + round(free_m))); }
    t
}

/// movePreleasedIn: the firms that pre-let a delivery take possession
fn move_preleased_in(s: &GameState, m: Option<&crate::land::market::Market>, rec: &ParcelRecord, pre: &[PreLet]) -> Vec<Tenant> {
    let mut out: Vec<Tenant> = Vec::new();
    let cond_idx = crate::land::value::opening_cond_idx(ord(rec.buildSpec, 0.5));
    for p in pre {
        let Some(l) = &p.loi else { continue };
        let u: &str = l.r#use.map_or(p.r#use.as_str(), |x| x.as_str());
        if u == "multifamily" { continue; }
        let left = lots::use_rentable_sf(rec, u) - out.iter().fold(0.0, |a, t| a + if t.r#use.map(|x| x.as_str()) == Some(u) { t.sf.0 } else { 0.0 });
        let sf = min(l.sf.0, left);
        if sf < min(l.sf.0, min_lettable_sf(rec, u)) { continue; }
        let mkt = rent::use_rent_psf_yr(rec, &s.econ, "good", u, Some(cond_idx));
        let mut t = street_lease(s, m, rec, "good", cond_idx, u, sf, &l.name, &l.sector, l.credit.0,
            if mkt > 0.0 { l.rentPsf.0 / mkt } else { 1.0 }, l.termM.0, l.freeM.0);
        // bumpOf
        t.bumpPct = Some(JsNum(match l.bumpPct { Some(b) if b.0.is_finite() => b.0, _ => T::DEFAULT_BUMP_PCT }));
        out.push(t);
    }
    out
}

/// The street's resolved record of a lot, if it is not the player's (eligible / flatsEligible share the read).
fn street_rec(s: &GameState, parcels: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Option<ParcelRecord> {
    if s.holdings.get(bbl).is_some() { return None; }
    let r = lots::resolve_rec(parcels, s, snap, bbl)?;
    if r.class == AssetClass::Land || r.class == AssetClass::House || !(r.bldgArea.0 > 0.0) { return None; }
    Some(r)
}

/// A roll the player ran, as the street carries it on: its firms, its asks, its empty floor and the floor being made ready.
fn held_roll(rec: &ParcelRecord, tenants: Vec<Tenant>, book: Option<EconHeldBooksEntry>, month: f64) -> StreetRoll {
    let mut roll = StreetRoll { t: tenants.into_iter().filter(|t| t.r#use != Some(TenantUse::Multifamily)).collect(), vac: None, vsf: None, ready: None, ask: None, broker: None };
    if let Some(b) = book {
        roll.ask = b.ask.map(|a| serde_json::from_value(serde_json::to_value(a).unwrap()).expect("an asking book"));
        roll.vac = b.vac;
        roll.vsf = b.vsf;
        if let Some(r) = b.ready.filter(|r| !r.is_empty()) {
            let dom = lots::uses(rec).into_iter().next().unwrap_or_else(|| "office".into());
            roll.ready = Some(r.into_iter().filter(|x| x.readyM.0 > month)
                .map(|x| StreetRollReadyItem { r#use: as_enum(x.r#use.map_or(dom.as_str(), |u| u.as_str())), sf: x.sf, readyM: x.readyM }).collect());
        }
    }
    roll
}
/// The asks, empty floor and make-ready of a building the player holds, or None where it has none to carry.
fn held_book(h: &Holding, month: f64) -> Option<EconHeldBooksEntry> {
    let mr = h.makeReady.as_ref();
    if h.ask.is_none() && h.askVac.is_none() && !mr.is_some_and(|m| !m.is_empty()) { return None; }
    let ready: Vec<EconHeldBooksEntryReadyItem> = mr.map_or(Vec::new(), |m| m.iter().filter(|r| r.readyM.0 > month)
        .map(|r| EconHeldBooksEntryReadyItem { r#use: r.r#use, sf: r.sf, readyM: r.readyM }).collect());
    Some(EconHeldBooksEntry { ask: h.ask.clone(), vac: h.askVac.clone(), vsf: h.askVsf.clone(), ready: if ready.is_empty() { None } else { Some(ready) } })
}

/// The day a deed leaves the player's hands its tenants stay with the building. The month's sync would put them back, but
/// only next month: until then the building read at its corner's usual fill, so its buyer, its new lender and its next
/// listing all priced a building nobody had seen (a half-let one sold at the price of a full one).
pub(super) fn leave_tenants(s: &mut GameState, bbl: &str) {
    if s.econ.streetRolls.is_none() { return; }
    // land under a ground lease: the building is the lessee's, and its tenants were never on the player's roll to leave
    if [&s.groundLeases, &s.cityGroundLeases].into_iter().flatten().any(|g| g.get(bbl).is_some()) { return; }
    let Some(h) = s.holdings.get(bbl).cloned() else { return };
    let rec = lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl) });
    let Some(rec) = rec.filter(|r| r.class != AssetClass::Land && r.class != AssetClass::House && r.bldgArea.0 > 0.0) else { return };
    let month = s.month.0;
    if lots::is_commercial(&rec) {
        let roll = held_roll(&rec, h.tenants.clone(), held_book(&h, month), month);
        s.econ.streetRolls.as_mut().unwrap().set(bbl, roll);
    }
    let cap = lots::use_rentable_sf(&rec, "multifamily");
    if let (true, Some(occ)) = (cap > 0.0, h.occ) {
        s.econ.flatRolls.get_or_insert_with(JsMap::new).set(bbl, serde_json::from_value::<FlatRoll>(json!({ "occ": round(cap * occ.0) })).expect("a flat roll"));
    }
}

/// syncStreetRolls (streetRolls.ts) over `bbls`
pub fn sync_street_rolls(s: &mut GameState, parcels: &JsMap<ParcelRecord>, bbls: &[String]) {
    let opening = s.econ.streetRolls.is_none();
    if s.econ.streetRolls.is_none() { s.econ.streetRolls = Some(JsMap::new()); }
    let mut snap = lots::TownSnap::new(s, parcels);
    let recs: Vec<Option<ParcelRecord>> = bbls.iter().map(|b| street_rec(s, parcels, &mut snap, b)).collect();
    let market = land::market_of(&s.econ);
    let month = s.month.0;
    for (bbl, base) in bbls.iter().zip(&recs) {
        let rec = base.as_ref().filter(|r| lots::is_commercial(r));
        let has = s.econ.streetRolls.as_ref().unwrap().get(bbl).is_some();
        if rec.is_none() || has {
            if let Some(p) = s.econ.preleased.as_mut() { if p.get(bbl).is_some() { p.remove(bbl); } }
        }
        let Some(rec) = rec else {
            if has {
                let mut gone = s.econ.streetRolls.as_mut().unwrap().remove(bbl).unwrap();
                if s.holdings.get(bbl).is_none() {
                    for t in gone.t.iter_mut() { if t.endM.0 > month { to_seekers(s, t, "move"); } }
                }
            }
            continue;
        };
        if has { continue; }
        // A lessee's building whose land has left the player's book. The lessee let it, so nobody here knows its tenants:
        // it keeps no roll and reads at its corner's usual fill. One finished since the last sync is new and opens empty,
        // and one whose lease has ended comes back vacant, as it does to the player (groundlease.rs).
        if s.cityGroundLeases.as_ref().and_then(|g| g.get(bbl)).and_then(|g| g.builtM).is_some_and(|b| b.0 < month - 1.0) { continue; }
        if let Some(sold) = s.econ.heldTenants.as_ref().and_then(|m| m.get(bbl)).cloned() {
            let book = s.econ.heldBooks.as_ref().and_then(|m| m.get(bbl)).cloned();
            let roll = held_roll(rec, sold, book, month);
            s.econ.streetRolls.as_mut().unwrap().set(bbl, roll);
            continue;
        }
        let pre = s.econ.preleased.as_mut().and_then(|p| p.remove(bbl));
        let t = match pre { Some(pre) => move_preleased_in(s, market.as_ref(), rec, &pre), None => Vec::new() };
        s.econ.streetRolls.as_mut().unwrap().set(bbl, StreetRoll { t, vac: None, vsf: None, ready: None, ask: None, broker: None });
    }
    if s.econ.preleased.as_ref().is_some_and(|p| p.is_empty()) { s.econ.preleased = None; }
    if let Some(sk) = s.econ.seekers.take() {
        let rolls = s.econ.streetRolls.as_ref().unwrap();
        s.econ.seekers = Some(sk.into_iter().filter(|k| k.from.as_deref().is_none_or(|f| f.is_empty() || rolls.get(f).is_some())).collect());
    }
    sync_flats(s, bbls, &recs, opening);
    // what the player holds today, so a sale next month can carry it to the street
    let mut held = JsMap::new();
    let mut books = JsMap::new();
    for (b, h) in s.holdings.0.iter() {
        held.set(&b, h.tenants.clone());
        if let Some(b_) = held_book(h, month) { books.set(&b, b_); }
    }
    s.econ.heldTenants = Some(held);
    s.econ.heldBooks = Some(books);
    // a street with no rolls before this one is founded: its years before the game are grown (growOpeningStreet)
    if opening { crate::creation::street_open::grow_opening_street(s, parcels); }
}

/// syncFlats: blocks of flats join and leave the street (after the town's founding)
fn sync_flats(s: &mut GameState, bbls: &[String], recs: &[Option<ParcelRecord>], opening: bool) {
    if s.econ.flatRolls.is_none() { s.econ.flatRolls = Some(JsMap::new()); }
    let year = T::START_YEAR + (s.month.0 / 12.0).floor();
    for (bbl, base) in bbls.iter().zip(recs) {
        let rec = base.as_ref().filter(|r| lots::use_rentable_sf(r, "multifamily") > 0.0);
        let has = s.econ.flatRolls.as_ref().unwrap().get(bbl).is_some();
        let Some(rec) = rec else { if has { s.econ.flatRolls.as_mut().unwrap().remove(bbl); } continue };
        if has { continue; }
        let cap = lots::use_rentable_sf(rec, "multifamily");
        let occ = if let Some(sold) = s.econ.heldFlats.as_ref().and_then(|m| m.get(bbl)) {
            round(cap * sold.0)
        } else if !opening && year - (if rec.yearBuilt.0 != 0.0 && !rec.yearBuilt.0.is_nan() { rec.yearBuilt.0 } else { 1900.0 }) <= 1.0 {
            0.0
        } else {
            round(cap * rent::use_occupancy(rec, &s.econ, "multifamily", true))
        };
        s.econ.flatRolls.as_mut().unwrap().set(bbl, serde_json::from_value::<FlatRoll>(json!({ "occ": occ })).expect("a flat roll"));
    }
    let mut held = JsMap::new();
    for (b, h) in s.holdings.0.iter() { if let Some(o) = h.occ { held.set(b, o); } }
    s.econ.heldFlats = Some(held);
    let _ = nz;
}

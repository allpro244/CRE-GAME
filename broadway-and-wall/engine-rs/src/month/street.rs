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
use super::room::Recs;
use super::{land, lanes, lots, rent, value};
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
/// WHAT SHOPS PAY FOLLOWS WHAT THEY SELL. Thirteen US metros, 1982 to 2008: shop rent after inflation rises 0.56% for each 1% more shop sales
/// and falls 0.665% for each 1% more shop space (Hendershott, Jennen and MacGregor, "Modeling space market dynamics: an illustration using
/// panel data for US retail", 2009 slides: https://eres.architexturez.net/system/files/sources/eres2009_280.content.ppt, published 2013 as
/// doi.org/10.1007/s11146-013-9426-z). Read the other way round, the space shops want falls 1.5% for each 1% dearer rent and rises 0.84% for
/// each 1% more sales.
const SHOP_RENT_BY_SALES: f64 = 0.56;
const SHOP_RENT_BY_SPACE: f64 = -0.665;
/// The month's shop sales, from the jobs that sell them: `jobs` by industry on the town's shop floors, at what a worker sells and today's pay
pub(super) fn note_sales(e: &mut Econ, jobs: impl Iterator<Item = (usize, f64)>) {
    let cpi = max(0.05, ord(e.cpi, 1.0));
    let pay = ord(e.wageIdx, 1.0) / cpi;
    let sales = jobs.fold(0.0, |a, (i, n)| a + n * T::INDUSTRY_OUT_PER_WORKER_K[i]) * pay;
    if !(sales > 0.0) { return; }
    if let Some(x) = e.shopSales.as_mut() { x.sales = JsNum(sales); return; }
    let rent = e.effRentIdx.as_ref().and_then(|m| m.get("retail")).or_else(|| e.rentIdx.get("retail")).map_or(0.0, |v| v.0) / cpi;
    let sf0 = e.stock.get("retail").copied().unwrap_or(JsNum(0.0));
    e.shopSales = Some(EconShopSales { sales0: JsNum(sales), pay0: JsNum(pay), sf0, rent0: JsNum(rent), sales: JsNum(sales) });
}
/// A FIRM OUTGROWS ITS FLOOR BY ITS PEOPLE, a quarter more of them than when it signed and no room beside it (`room`, the feet free there). One
/// that settled for less floor than it looked for has worked in it since: half the shops do, and none of them must move for it.
pub(crate) fn outgrown(t: &Tenant, room: f64) -> bool {
    let more = t.sf.0 * (ord(t.staff, 1.0) / max(0.2, ord(t.staffSign, 1.0)) - 1.0);
    more > t.sf.0 * 0.25 && room < more
}
/// The feet a worker a firm in place renews at. A SHOP THAT STAYS KEEPS ITS SHOP: one room behind one shop front is not cut or doubled because
/// the street's rent moved, so what rent does to a store's size it does where stores are chosen, by new shops and those that move.
pub(super) fn stay_spw(e: &mut Econ, k: &str, signed: Option<JsNum>) -> f64 { if k == "retail" { ord(signed, 1.0) } else { rent_spw(e, k) } }
/// rentSpw: feet a worker answering the rent (offices and shops)
pub(super) fn rent_spw(e: &mut Econ, k: &str) -> f64 {
    // (a shop worker who sells more needs more floor to do it on)
    let (el, sold) = match k {
        "office" => (-(0.55 + 0.24) / 2.0, 1.0),
        // sheds: no study of theirs was found, so the office figure stands in (a weak source)
        "industrial" => (-(0.55 + 0.24) / 2.0, 1.0),
        "retail" => (1.0 / SHOP_RENT_BY_SPACE, e.shopSales.as_ref().filter(|x| x.pay0.0 > 0.0).map_or(1.0, |x| {
            pow(max(1e-3, ord(e.wageIdx, 1.0) / max(0.05, ord(e.cpi, 1.0)) / x.pay0.0), SHOP_RENT_BY_SALES / -SHOP_RENT_BY_SPACE)
        })),
        _ => return 1.0,
    };
    let idx = e.effRentIdx.as_ref().and_then(|m| m.get(k)).map(|v| v.0)
        .or_else(|| e.rentIdx.get(k).map(|v| v.0)).unwrap_or(0.0);
    let r = idx / max(0.05, ord(e.cpi, 1.0));
    if !(r > 0.0) { return 1.0; }
    let m = e.spwRent0.get_or_insert_with(JsMap::new);
    let r0 = match m.get(k) { Some(v) => v.0, None => { m.set(k, JsNum(r)); r } };
    pow(r / max(1e-6, r0), el) * sold
}
/// indOfTrade: a firm's industry, its trade's, by the town's mix, on a hash of its id
fn ind_of_trade(s: &GameState, t: &Tenant) -> f64 {
    ind_by(s, use_of(t), t.sector.as_str(), hash_u(s.seed.0, &format!("ind|{}", t.fid.map_or("undefined".to_string(), |f| crate::fmt::number_to_string(f.0)))))
}
/// an industry of a trade by the town's mix, at `u` from 0 to 1
pub(super) fn ind_by(s: &GameState, k: &str, sector: &str, u: f64) -> f64 {
    let idx = |id: &str| T::INDUSTRY_IDS.iter().position(|x| *x == id).map_or(f64::NAN, |i| i as f64);
    let opts = T::get(T::TRADE_TO_INDUSTRY, k).and_then(|m| T::get(m, sector));
    let Some(opts) = opts.filter(|o| !o.is_empty()) else { return idx(T::get(T::FLOOR_DEFAULT, k).unwrap_or("")) };
    let lq = s.econ.townLQ.as_ref();
    let w_of = |id: &str, w: f64| { let i = idx(id); w * lq.and_then(|l| if i.is_nan() { None } else { l.get(i as usize) }).map_or(1.0, |v| v.0) };
    let tot: f64 = opts.iter().fold(0.0, |a, (id, w)| a + w_of(id, *w));
    let mut x = u * tot;
    for (id, w) in opts.iter() { x -= w_of(id, *w); if x < 0.0 { return idx(id); } }
    idx(opts[opts.len() - 1].0)
}
/// ensureFirm: a firm identity, its industry, its heads in reference feet
pub(crate) fn ensure_firm(s: &mut GameState, t: &mut Tenant) { ensure_firm_in(s, t, None) }
/// ensureFirm with the month's book of firms' industries (indNow), once the month's roll has read it
pub(super) fn ensure_firm_in(s: &mut GameState, t: &mut Tenant, ind: Option<&super::locctx::NumMap<f64>>) {
    if t.fid.is_none() { let n = ord(s.econ.nextFid, 1.0) + 1.0; s.econ.nextFid = Some(JsNum(n)); t.fid = Some(JsNum(n)); }
    if t.ind.is_none() && use_of(t) != "multifamily" {
        let booked = ind.and_then(|m| m.get(&(t.fid.unwrap().0 + 0.0).to_bits()).copied());
        t.ind = Some(JsNum(booked.unwrap_or_else(|| ind_of_trade(s, t))));
    }
    if t.staffSign.is_none() { t.staffSign = Some(t.staff.unwrap_or(JsNum(1.0))); }
    if t.hcRef.is_none() { let l = lvl_now(&mut s.econ, use_of(t)); t.hcRef = Some(JsNum(t.sf.0 / l)); }
}
pub(crate) fn firm_hc(t: &Tenant) -> f64 { ord(t.hcRef, t.sf.0) * ord(t.staff, 1.0) / max(0.2, ord(t.staffSign, 1.0)) }
/// The feet a tenant of the player's needs now: a street firm's own sum (`firm_need_now`), read without writing on the
/// firm. One whose heads were never written down needs the suite it signed for, moved by its staff since.
pub(super) fn need_of(e: &mut Econ, t: &Tenant) -> f64 {
    let k = use_of(t);
    if t.hcRef.is_none() { return t.sf.0 * super::leasedesk::suite_fit(t); }
    firm_hc(t) * lvl_now(e, k) * stay_spw(e, k, t.spw)
}
/// The feet it would look for in a new place, at the feet a worker of today's rents (the street's `firm_need_now`)
pub(super) fn moving_need(e: &mut Econ, t: &Tenant) -> f64 {
    let k = use_of(t);
    if t.hcRef.is_none() { return need_of(e, t); }
    firm_hc(t) * lvl_now(e, k) * rent_spw(e, k)
}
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
    firm.next = None;
    firm.deposit = Some(JsNum(0.0));
    let want = round(firm_need_now(s, &mut firm));
    let k = Seeker { fid: t.fid.unwrap(), r#use: as_enum(u), want: JsNum(want), since: s.month, why: as_enum(why), from: None, t: Some(firm),
        tourM: None, fromPlayer: None, was: None, whyId: None, midLease: None, startup: None };
    let mut k = k;
    if let Some(b) = from_player.filter(|b| !b.is_empty()) { k.fromPlayer = Some(b.to_string()); k.was = Some(SeekerWas { rent: t.rentPsf }); }
    s.econ.seekers.get_or_insert_with(Vec::new).push(k);
}

/// minLettableSf (leasing.ts)
pub(crate) fn min_lettable_sf(rec: &ParcelRecord, u: &str) -> f64 {
    if u == "multifamily" { return 450.0; }
    min(T::COMMERCIAL_SUITE_MIN, lots::typical_suite_sf(rec, u)).floor()
}
/// min_lettable_sf of each commercial use, the building's floors stacked once
pub(super) fn min_lettable_by_use(rec: &ParcelRecord) -> [f64; 3] {
    let stacks = lots::stacks_of(rec);
    COMM.map(|u| {
        let sf = lots::use_rentable_sf(rec, u);
        let whole = || max(1.0, if sf != 0.0 && !sf.is_nan() { sf } else { lots::rentable_sf(rec) });
        let plate = stacks.iter().find(|x| x.use_ == u).map_or_else(whole, |x| x.plate_sf);
        let least = min(T::COMMERCIAL_SUITE_MIN, lots::market_norm_suite_sf(u, plate)).floor();
        debug_assert_eq!(least.to_bits(), min_lettable_sf(rec, u).to_bits());
        least
    })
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
    let assessed = value::freehold_value(&lp, rec, e, cond, None);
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

/// A lease on a building not open yet is taken up by `f`, with its people and its books.
pub(super) fn bring_firm(e: &mut Econ, t: &mut Tenant, f: Tenant, u: &str) {
    (t.fid, t.quality, t.rentBud, t.staff, t.staffSign) = (f.fid, f.quality, f.rentBud, f.staff, Some(f.staff.unwrap_or(JsNum(1.0))));
    (t.empRef, t.empInd, t.ind, t.credit) = (f.empRef, f.empInd, f.ind, f.credit);
    t.hcRef = Some(JsNum(firm_hc(&f)));
    let spw = rent_spw(e, u);
    if spw != 1.0 { t.spw = Some(JsNum(spw)); }
    t.fin = f.fin;
}

/// movePreleasedIn: the firms that pre-let a delivery take possession. A company of the town's leaves the space it waited
/// in and comes with its people and its books; one that is no longer on the looking list does not come.
fn move_preleased_in(s: &mut GameState, m: Option<&crate::land::market::Market>, rec: &ParcelRecord, pre: &[PreLet]) -> Vec<Tenant> {
    let mut out: Vec<Tenant> = Vec::new();
    let cond_idx = crate::land::value::opening_cond_idx(ord(rec.buildSpec, 0.5));
    for p in pre {
        let Some(l) = &p.loi else { continue };
        let u: &str = l.r#use.map_or(p.r#use.as_str(), |x| x.as_str());
        if u == "multifamily" { continue; }
        let left = lots::use_rentable_sf(rec, u) - out.iter().fold(0.0, |a, t| a + if t.r#use.map(|x| x.as_str()) == Some(u) { t.sf.0 } else { 0.0 });
        let sf = min(l.sf.0, left);
        if sf < min(l.sf.0, min_lettable_sf(rec, u)) { continue; }
        let firm = match l.fid { Some(f) => match super::signing::seeker_signed(s, f.0) { Some(t) => Some(t), None => continue }, None => None };
        let mkt = rent::use_rent_psf_yr(rec, &s.econ, "good", u, Some(cond_idx));
        let mut t = street_lease(s, m, rec, "good", cond_idx, u, sf, &l.name, &l.sector, l.credit.0,
            if mkt > 0.0 { l.rentPsf.0 / mkt } else { 1.0 }, l.termM.0, l.freeM.0);
        // bumpOf
        t.bumpPct = Some(JsNum(match l.bumpPct { Some(b) if b.0.is_finite() => b.0, _ => T::DEFAULT_BUMP_PCT }));
        // the trade it was named for
        if l.ind.is_some() { t.ind = l.ind; }
        if let Some(f) = firm {
            bring_firm(&mut s.econ, &mut t, f, u);
        }
        out.push(t);
    }
    out
}

/// A lot as the street's registers read it, on the state before either moves: whether its building is one the street lets
/// (`firms` to firms, `homes` as flats), whether it is on that register already, and its record where it joins one.
struct LotRead { firms: bool, on_firms: bool, homes: bool, on_homes: bool, rec: Option<ParcelRecord> }
fn read_lot(s: &GameState, recs: Recs, bbl: &str) -> LotRead {
    let on_firms = s.econ.streetRolls.as_ref().is_some_and(|r| r.get(bbl).is_some());
    let on_homes = s.econ.flatRolls.as_ref().is_some_and(|r| r.get(bbl).is_some());
    // the player's own is not the street's (eligible / flatsEligible share the read)
    let rec = if s.holdings.get(bbl).is_some() { None } else { recs(bbl) }
        .filter(|r| r.class != AssetClass::Land && r.class != AssetClass::House && r.bldgArea.0 > 0.0);
    let firms = rec.as_ref().is_some_and(lots::is_commercial);
    let homes = rec.as_ref().is_some_and(|r| lots::use_rentable_sf(r, "multifamily") > 0.0);
    LotRead { firms, on_firms, homes, on_homes, rec: rec.filter(|_| (firms && !on_firms) || (homes && !on_homes)) }
}

/// syncStreetRolls (streetRolls.ts) over `bbls`
pub fn sync_street_rolls(s: &mut GameState, parcels: &JsMap<ParcelRecord>, bbls: &[String]) {
    let opening = s.econ.streetRolls.is_none();
    if s.econ.streetRolls.is_none() { s.econ.streetRolls = Some(JsMap::new().into()); }
    // each lot is read first, shared out: what the loops below write (the registers, the firms looking, the pre-lets) moves
    // no record, and no lot but its own on a register
    let read: Vec<LotRead> = {
        let st: &GameState = s;
        lots::cornices_ahead(st, parcels);
        let (lp, snap) = (value::LandPx::new(&st.econ, None), std::cell::RefCell::new(lots::TownSnap::new(st, parcels)));
        lanes::read(st, &lp, &|b: &str| lots::resolve_rec(parcels, st, &mut snap.borrow_mut(), b), bbls.len(), 64, |_, recs, i| read_lot(st, recs, &bbls[i]))
    };
    let market = land::market_of(&s.econ);
    let month = s.month.0;
    let mut opened: Vec<(&String, &ParcelRecord, Vec<PreLet>)> = Vec::new();
    for (bbl, lot) in bbls.iter().zip(&read) {
        let has = lot.on_firms;
        if !lot.firms || has {
            if let Some(p) = s.econ.preleased.as_mut() { if p.get(bbl).is_some() { p.remove(bbl); } }
        }
        if !lot.firms {
            if has {
                let mut gone = s.econ.streetRolls.as_mut().unwrap().remove(bbl).unwrap();
                if s.holdings.get(bbl).is_none() {
                    for t in gone.t.iter_mut() { if t.endM.0 > month { to_seekers(s, t, "move"); } }
                }
            }
            continue;
        }
        let Some(rec) = lot.rec.as_ref().filter(|_| !has) else { continue };
        if let Some(sold) = s.econ.heldTenants.as_ref().and_then(|m| m.get(bbl)).cloned() {
            let book = s.econ.heldBooks.as_ref().and_then(|m| m.get(bbl)).cloned();
            // (a renewal signed ahead starts with the new owner: this year's costs for its base, and no more space held for it)
            let pending = sold.clone();
            let sold = super::holding::signed_roll(&sold, month).map_or(sold, |mut v| {
                let lp = value::LandPx::new(&s.econ, market.as_ref());
                for (t, _) in v.iter_mut().zip(&pending).filter(|(_, was)| was.renewal.is_some()) {
                    let u = t.r#use.map_or_else(|| rec.class.as_str().to_string(), |u| u.as_str().to_string());
                    t.baseStopPsf = Some(JsNum(fixed(super::leasereads::expense_load_psf(&lp, rec, &s.econ, super::holding::initial_condition(rec), &u, None), 2)));
                }
                v
            });
            let mut roll = StreetRoll { t: sold.into_iter().filter(|t| t.r#use != Some(TenantUse::Multifamily)).collect(), vac: None, vsf: None, ready: None, ask: None, broker: None };
            if let Some(b) = book {
                roll.ask = b.ask.map(|a| serde_json::from_value(serde_json::to_value(a).unwrap()).expect("an asking book"));
                roll.vac = b.vac;
                roll.vsf = b.vsf;
                if let Some(r) = b.ready.filter(|r| !r.is_empty()) {
                    let dom = lots::uses(rec).into_iter().next().unwrap_or_else(|| "office".into());
                    roll.ready = Some(r.into_iter().filter(|x| x.readyM.0 > month && !pending.iter().any(|t| super::holding::held_for(t, x.sf.0, x.readyM.0)))
                        .map(|x| StreetRollReadyItem { r#use: as_enum(x.r#use.map_or(dom.as_str(), |u| u.as_str())), sf: x.sf, readyM: x.readyM }).collect());
                }
            }
            s.econ.streetRolls.as_mut().unwrap().set(bbl, roll);
            continue;
        }
        if let Some(pre) = s.econ.preleased.as_mut().and_then(|p| p.remove(bbl)) { opened.push((bbl, rec, pre)); }
        s.econ.streetRolls.as_mut().unwrap().set(bbl, StreetRoll { t: Vec::new(), vac: None, vsf: None, ready: None, ask: None, broker: None });
    }
    if s.econ.preleased.as_ref().is_some_and(|p| p.is_empty()) { s.econ.preleased = None; }
    if let Some(sk) = s.econ.seekers.take() {
        let rolls = s.econ.streetRolls.as_ref().unwrap();
        s.econ.seekers = Some(sk.into_iter().filter(|k| k.from.as_deref().is_none_or(|f| f.is_empty() || rolls.get(f).is_some())).collect());
    }
    // the tenants of the buildings that opened move in once every roll, and every firm looking, is in its place
    for (bbl, rec, pre) in opened {
        let t = move_preleased_in(s, market.as_ref(), rec, &pre);
        // the room signed for by tenants whose leases still run is held until each comes (`devlease::sign_for_job`)
        // (its landlord may have sold the building it is in since)
        let waiting = pre.iter().any(|x| x.loi.is_none());
        let theirs = s.holdings.0.iter().flat_map(|(_, h)| h.tenants.iter()).chain(s.econ.streetRolls.iter().flat_map(|r| r.0.iter()).flat_map(|(_, r)| r.t.iter()));
        let held: Vec<StreetRollReadyItem> = theirs.filter(|_| waiting).filter_map(|x| x.next.as_ref()).filter(|n| n.bbl == *bbl)
            .map(|n| StreetRollReadyItem { r#use: as_enum(use_of(&n.lease)), sf: n.lease.sf, readyM: JsNum(n.lease.startM.0 + 1.0) }).collect();
        let roll = s.econ.streetRolls.as_mut().unwrap().get_mut(bbl).unwrap();
        roll.t = t;
        if !held.is_empty() { roll.ready = Some(held); }
    }
    sync_flats(s, bbls, &read, opening);
    // what the player holds today, so a sale next month can carry it to the street
    let mut held = JsMap::new();
    let mut books = JsMap::new();
    for (b, h) in s.holdings.0.iter() {
        held.set(&b, h.tenants.clone());
        let mr = h.makeReady.as_ref();
        if h.ask.is_none() && h.askVac.is_none() && !mr.is_some_and(|m| !m.is_empty()) { continue; }
        let ready: Vec<EconHeldBooksEntryReadyItem> = mr.map_or(Vec::new(), |m| m.iter().filter(|r| r.readyM.0 > month)
            .map(|r| EconHeldBooksEntryReadyItem { r#use: r.r#use, sf: r.sf, readyM: r.readyM }).collect());
        books.set(&b, EconHeldBooksEntry { ask: h.ask.clone(), vac: h.askVac.clone(), vsf: h.askVsf.clone(), ready: if ready.is_empty() { None } else { Some(ready) } });
    }
    s.econ.heldTenants = Some(held);
    s.econ.heldBooks = Some(books);
    // a street with no rolls before this one is founded: its years before the game are grown (growOpeningStreet)
    if opening { crate::creation::street_open::grow_opening_street(s, parcels); }
}

/// syncFlats: blocks of flats join and leave the street (after the town's founding)
fn sync_flats(s: &mut GameState, bbls: &[String], read: &[LotRead], opening: bool) {
    if s.econ.flatRolls.is_none() { s.econ.flatRolls = Some(JsMap::new().into()); }
    let year = T::START_YEAR + (s.month.0 / 12.0).floor();
    for (bbl, lot) in bbls.iter().zip(read) {
        if !lot.homes { if lot.on_homes { s.econ.flatRolls.as_mut().unwrap().remove(bbl); } continue; }
        let Some(rec) = lot.rec.as_ref().filter(|_| !lot.on_homes) else { continue };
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

//! THE FAMILY'S BUILDINGS (setup.ts inheritPortfolio): a setup that inherits takes `inherit` modest buildings from
//! its chosen ring, appraised, with their rolls, deposits and a fresh harbor loan at the family's leverage.
use super::econ::{num, obj};
use crate::jsnum::{min, round};
use crate::month::firmops::js_sort_by;
use crate::state::types::{AssetClass, DeedLedger, GameState, Holding, NewsItem, NewsItemKind, ParcelRecord, StreetRoll, StreetRollReadyItem, HoldingMakeReadyItem};
use crate::state::{JsMap, JsNum};
use serde_json::Value;

const FAMILY_BAND: [f64; 2] = [600_000.0, 3_500_000.0];
const FAMILY_LTV: f64 = 0.35;

/// setup.ts hash01 (its own, not hash.ts's): FNV-1a with a short finaliser.
fn family_hash01(key: &str) -> f64 {
    let mut h: u32 = 2166136261;
    for c in key.encode_utf16() { h ^= c as u32; h = h.wrapping_mul(16777619); }
    h ^= h >> 15; h = h.wrapping_mul(2246822507); h ^= h >> 13;
    h as f64 / 4294967296.0
}

/// leasing.ts takeStreetListing (as month/playernotes.rs has it, private there).
fn take_street_listing(s: &GameState, rec: &ParcelRecord, h: &mut Holding, street: StreetRoll) {
    if let Some(a) = street.ask { h.ask = Some(a); }
    if let Some(v) = street.vac { h.askVac = Some(v); }
    if let Some(v) = street.vsf { h.askVsf = Some(v); }
    let month = s.month.0;
    let ready: Vec<StreetRollReadyItem> = street.ready.unwrap_or_default().into_iter().filter(|r| r.readyM.0 > month).collect();
    if !ready.is_empty() {
        let mut mr: Vec<HoldingMakeReadyItem> = h.makeReady.take().unwrap_or_default().into_iter().filter(|r| r.readyM.0 > month).collect();
        for r in ready {
            let block = crate::month::leasedesk::block_id_for_sf(rec, h, r.r#use.as_str(), r.sf.0);
            mr.push(HoldingMakeReadyItem { sf: r.sf, readyM: r.readyM, r#use: Some(serde_json::from_value(serde_json::json!(r.r#use)).expect("a use")), blockId: block.map(JsNum) });
        }
        h.makeReady = Some(mr);
    }
}
/// leasing.ts genRentRoll(s, rec, h) with settle (as month/playernotes.rs settled_roll has it, private there): the
/// roll, its tenants' deposits to cash (a deed of the player's own, not a fund's), the street's listing with it.
fn settled_roll(s: &mut GameState, rec: &ParcelRecord, h: &mut Holding) {
    let roll = crate::month::leasingmonth::gen_rent_roll_unsettled(s, rec, h, false);
    if let Some(o) = roll.occ { h.occ = Some(JsNum(o)); }
    if let Some(r) = roll.res_rent_psf { h.resRentPsf = Some(JsNum(r)); }
    for t in &roll.tenants {
        let d = t.deposit.map_or(0.0, |v| v.0);
        if d != 0.0 && !d.is_nan() { s.cash = JsNum(s.cash.0 + d); }
    }
    h.tenants.extend(roll.tenants);
    if rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan() && crate::month::lots::is_commercial(rec) {
        if let Some(street) = s.econ.streetRolls.as_ref().and_then(|r| r.get(&rec.bbl)).cloned() { take_street_listing(s, rec, h, street); }
        crate::month::leasedesk::blocks_of(rec, h);
    }
}

/// debt.ts stabViewFor, no condition index (as month/balloon.rs has it, private there).
fn stab_view_for(rec: &ParcelRecord, e: &crate::state::types::Econ, condition: &str, basis: f64) -> Option<crate::month::playerquote::StabView> {
    use crate::month::value as V;
    let built = rec.class != AssetClass::Land && rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan();
    let tax = if built { basis * V::tax_rate(e) * V::tax_borne_share(rec) } else { 0.0 };
    let stab_noi = V::noi_yr(rec, e, condition, true, None) - tax;
    let stab_cap = V::cap_rate_for(rec, e, condition, None);
    if !(stab_cap > 0.0 && stab_noi > 0.0) { return None; }
    Some(crate::month::playerquote::StabView { noi_yr: stab_noi, value: (stab_noi / stab_cap) * 100.0 })
}

/// setup.ts inheritPortfolio: the deeds taken, in order.
pub fn inherit_portfolio(s: &mut GameState, parcels: &JsMap<ParcelRecord>) -> Vec<String> {
    let n = s.setup.as_ref().map_or(0.0, |x| x.inherit.0);
    if n == 0.0 || n.is_nan() { return Vec::new(); }
    let mut built: Vec<String> = Vec::new();
    for (bbl, rec) in parcels.0.iter() {
        if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { continue; }
        if s.rivals.iter().any(|r| r.bbls.iter().any(|b| b == bbl)) || crate::month::listings::is_civic_land(s, bbl)
            || s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) { continue; }
        built.push(bbl.clone());
    }
    js_sort_by(&mut built, |a, b| {
        let d = parcels.get(a).unwrap().demandScore.0 - parcels.get(b).unwrap().demandScore.0;
        if d != 0.0 && !d.is_nan() { d } else if a < b { -1.0 } else { 1.0 }
    });
    let third = built.len() / 3;
    let home = s.setup.as_ref().map_or("any", |x| x.home.as_str());
    let tier: Vec<String> = match home {
        "edge" => built[..third].to_vec(),
        "middle" => built[third..2 * third].to_vec(),
        "core" => built[2 * third..].to_vec(),
        _ => built,
    };
    let seed = crate::fmt::number_to_string(s.seed.0);
    let mut ranked: Vec<(String, f64)> = tier.into_iter().map(|b| { let r = family_hash01(&format!("{seed}:family:{b}")); (b, r) }).collect();
    js_sort_by(&mut ranked, |a, b| a.1 - b.1);
    let prod = crate::month::quote::product_by_id("harbor").expect("harbor");
    if s.econ.streetRolls.is_none() {
        let keys: Vec<String> = parcels.keys().map(String::from).collect();
        crate::month::street::sync_street_rolls(s, parcels, &keys);
    }
    let mut took: Vec<String> = Vec::new();
    for (bbl, _) in ranked {
        if took.len() as f64 >= n { break; }
        let rec = parcels.get(&bbl).unwrap();
        let grade = crate::month::flats::grade_of(s, rec);
        let ci = crate::month::holding::cond_idx_for_grade(s, rec, Some(grade));
        let v0 = {
            let mk = crate::month::land::market_of(&s.econ);
            let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
            crate::month::value::asset_value(&lp, rec, &s.econ, grade, Some(ci))
        };
        if !(v0 >= FAMILY_BAND[0] && v0 <= FAMILY_BAND[1]) { continue; }
        let ops = s.opsPolicy.clone();
        let text = obj(&[("bbl", Value::from(bbl.clone()).to_string()), ("boughtM", num(s.month.0)), ("costBasis", num(v0)), ("assessed", num(v0)),
            ("loan", "null".into()), ("condition", Value::from(grade).to_string()), ("condIdx", num(ci)),
            ("service", num(ops.as_ref().map_or(0.0, |o| o.service.0))), ("stance", num(ops.as_ref().and_then(|o| o.stance).map_or(0.0, |v| v.0))),
            ("plan", num(ops.as_ref().map_or(1.0, |o| o.plan.0))), ("svcIdx", num(crate::month::leasedesk::SVC_START)), ("tenants", "[]".into()), ("cfHistory", "[]".into())]);
        let mut h: Holding = serde_json::from_str(&text).expect("holding");
        s.holdings.set(&bbl, h.clone());
        settled_roll(s, rec, &mut h);
        s.holdings.set(&bbl, h.clone());
        let value = {
            let mut dv = crate::month::streetmonth::DeskViews::new(parcels);
            round(crate::month::credit::owned_holding_value_from_rec(s, &mut dv, rec, &h))
        };
        if !(value > 0.0) { s.holdings.remove(&bbl); continue; }
        h.costBasis = JsNum(value);
        h.assessed = Some(JsNum(value));
        s.holdings.set(&bbl, h.clone());
        let noi = crate::month::room::in_place_noi(s, rec, &bbl, value);
        if noi > 0.0 {
            let stab = stab_view_for(rec, &s.econ, grade, value);
            let full = crate::month::playerquote::quote(s, &prod, value, noi, Some(rec.class.as_str()), stab, Some(grade), None, None).principal;
            let lev = if full > 0.0 { min(1.0, (FAMILY_LTV * value) / full) } else { 0.0 };
            if lev > 0.0 {
                let loan = crate::month::balloon::originate(s, &prod, value, noi, lev, Some(grade).into(), Some(rec.class.as_str()), stab, None, None, None, None);
                if let Some(l) = &loan { crate::month::lenderfile::note_borrowed(s, prod.lender, l.balance.0); }
                let hh = s.holdings.get_mut(&bbl).unwrap();
                hh.loan = match loan { Some(l) => crate::state::Nullable::Val(l), None => crate::state::Nullable::Null };
            }
        }
        let bal = s.holdings.get(&bbl).unwrap().loan.val().map_or(0.0, |l| l.balance.0);
        let equity = value - bal;
        let m = s.month;
        s.deedCf.get_or_insert_with(JsMap::new).set(&bbl, serde_json::from_str::<DeedLedger>(&format!(r#"{{"cf":[{},{}],"from":{}}}"#, num(m.0), num(-equity), num(m.0))).expect("deedCf"));
        took.push(bbl.clone());
        if let Some(r) = s.econ.streetRolls.as_mut() { r.remove(&bbl); }
    }
    if !took.is_empty() {
        let total = took.iter().fold(0.0, |a, b| a + s.holdings.get(b).unwrap().costBasis.0);
        let debt = took.iter().fold(0.0, |a, b| a + s.holdings.get(b).unwrap().loan.val().map_or(0.0, |l| l.balance.0));
        let money = crate::month::demand::money;
        let addrs: Vec<String> = took.iter().map(|b| parcels.get(b).unwrap().address.clone()).collect();
        let paper = if debt > 0.0 { format!("new loan of {} from {}", money(debt), prod.lender) } else { "no debt".to_string() };
        let text = format!("Inherited buildings: {}. Appraised at {}, {paper}. Leases and tenant deposits transfer to you.", addrs.join(", "), money(total));
        s.news.push(NewsItem { q: s.month, kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
    }
    took
}

/// newGame's inheritance: the family's buildings, then the record's first net worth.
pub fn inherit(s: &mut GameState, parcels: &JsMap<ParcelRecord>) {
    inherit_portfolio(s, parcels);
    let mut dv = crate::month::streetmonth::DeskViews::new(parcels);
    let mut snap = crate::month::lots::TownSnap::new(s, parcels);
    let nw = crate::month::networth::net_worth(s, &mut dv, parcels, &mut snap);
    s.nwHistory = vec![JsNum(nw)];
}

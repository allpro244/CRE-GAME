//! What the interface reads of your buy box (buybox.ts): whether one is set (`buyBoxSet`), whether a deed at an ask
//! fits it (`inBuyBox`), the box your book suggests (`suggestBuyBox`), whether a lot is open dirt (`isOpenSite`),
//! whether a lot's ask pencils for a builder (`landPencils`), and the open lots that do (`sitesThatPencil`). Read
//! only: each answers a value and leaves the state as it was.
use serde_json::{json, Value};
use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::JsMap;
use crate::month::tables as T;
use crate::month::{credit, firmops, land, lots, value};
use super::{arg, num, text, Outcome};

type P = JsMap<ParcelRecord>;
fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Outcome::default() } }

/// landRead's builder ($/sf a builder's best scheme pays; 0 where none does), the building to put up now (use, floors: screens::built_now), and whether
/// the builder's number carries the lot's price (winner "builder").
fn land_read(s: &GameState, rec: &ParcelRecord) -> (f64, Option<(&'static str, f64)>, bool) {
    let Some(mk) = land::market_of(&s.econ) else { return (0.0, None, false) };
    let scheme = land::residual_scheme(rec, &s.econ, &mk).ok().flatten();
    let builder = scheme.as_ref().map_or(0.0, |b| b.psf);
    let winner = land::rec_of(rec, &s.econ).is_some_and(|kr| crate::land::land_read(&kr, &crate::land::Ctx::new(&mk)).1 == 0);
    (builder, scheme.as_ref().and_then(crate::month::screens::built_now).map(|(u, b)| (land::class_of(u), b.floors)), winner)
}

/// buybox.ts landPencils: a lot's ask, with closing, inside what a builder's best scheme pays for it.
fn land_pencils(s: &GameState, rec: &ParcelRecord, ask: f64) -> (bool, f64, f64) {
    if !(rec.lotArea.0 > 0.0) || !(ask > 0.0) { return (false, 0.0, 0.0); }
    let (builder, _, _) = land_read(s, rec);
    let ask_psf = ask / rec.lotArea.0;
    (builder > 0.0 && ask_psf * (1.0 + T::BUY_CLOSING) <= builder, builder, ask_psf)
}

/// buybox.ts buyBoxSet.
fn box_set(b: Option<&BuyBox>) -> bool {
    b.is_some_and(|b| b.uses.as_ref().is_some_and(|u| !u.is_empty()) || b.minCap.map_or(0.0, |v| v.0) > 0.0 || b.maxAsk.map_or(0.0, |v| v.0) > 0.0 || b.land == Some(true))
}

/// buybox.ts inBuyBox: whether a deed at this ask fits the box (no box: everything does).
fn in_buy_box(s: &GameState, p: &P, bbl: &str, ask: f64) -> bool {
    let b = s.buyBox.as_ref();
    if !box_set(b) { return true; }
    let b = b.unwrap();
    let rec = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, bbl) };
    let Some(rec) = rec else { return false };
    let max_ask = b.maxAsk.map_or(0.0, |v| v.0);
    if max_ask > 0.0 && ask > max_ask { return false; }
    let land_ok = b.land == Some(true);
    if rec.class == AssetClass::Land { return land_ok && land_pencils(s, &rec, ask).0; }
    let uses = b.uses.as_deref().unwrap_or(&[]);
    let min_cap = b.minCap.map_or(0.0, |v| v.0);
    if land_ok && uses.is_empty() && !(min_cap != 0.0 && !min_cap.is_nan()) { return false; }
    if !uses.is_empty() && !uses.iter().any(|u| u.as_str() == rec.class.as_str()) { return false; }
    if min_cap > 0.0 {
        if !(rec.bldgArea.0 > 0.0) || !(ask > 0.0) { return false; }
        let noi = crate::month::screens::in_place(s, &rec, bbl, ask)["noi"].as_f64().unwrap_or(f64::NAN);
        if !((noi / ask) * 100.0 >= min_cap) { return false; }
    }
    true
}

/// buybox.ts suggestBuyBox: the box your book already draws (its uses, half again its largest ticket, its lower-quartile
/// yield less a point), or null where it has under two buildings with a basis.
fn suggest(s: &GameState, p: &P) -> Value {
    let mut uses: Vec<&'static str> = Vec::new();
    let mut yields: Vec<f64> = Vec::new();
    let mut max_basis = 0.0;
    let mut snap = lots::TownSnap::new(s, p);
    for (_, h) in s.holdings.0.iter() {
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &h.bbl) else { continue };
        if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) || h.groundLeased == Some(true) { continue; }
        let c = rec.class.as_str();
        if !uses.contains(&c) { uses.push(c); }
        max_basis = max(max_basis, credit::cost_paid(h));
        if credit::cost_paid(h) > 0.0 { yields.push((credit::owned_holding_noi_yr_from_rec(s, &rec, h) / credit::cost_paid(h)) * 100.0); }
    }
    if yields.len() < 2 || !(max_basis > 0.0) { return Value::Null; }
    firmops::js_sort_by(&mut yields, |a, b| a - b);
    let q1 = yields[((yields.len() - 1) as f64 * 0.25).floor() as usize];
    json!({ "uses": uses, "maxAsk": round((max_basis * 1.5) / 50_000.0) * 50_000.0, "minCap": max(0.0, round((q1 - 1.0) * 4.0) / 4.0) })
}

/// buybox.ts isOpenSite: vacant dirt nobody is building on, not yours, not the city's, not landmarked or folded in.
fn is_open_site(s: &GameState, p: &P, bbl: &str, building: &[String]) -> bool {
    let Some(raw) = p.get(bbl) else { return false };
    if raw.class != AssetClass::Land || raw.bldgArea.0 > 0.0 { return false; }
    if s.holdings.get(bbl).is_some() || building.iter().any(|b| b == bbl) || s.developments.get(bbl).is_some()
        || s.groundLeases.as_ref().is_some_and(|m| m.get(bbl).is_some()) { return false; }
    if s.landmarks.as_ref().is_some_and(|m| m.get(bbl).is_some()) || crate::month::deskcalls::is_civic_land(s, bbl)
        || s.merged.as_ref().is_some_and(|m| m.get(bbl).is_some()) { return false; }
    true
}
fn building(s: &GameState) -> Vec<String> { s.cityJobs.as_deref().unwrap_or(&[]).iter().filter(|j| j.orphaned != Some(true)).map(|j| j.bbl.clone()).collect() }

/// buybox.ts sitesThatPencil: the open lots off the market a builder's scheme carries the price of, cheapest first.
fn sites_that_pencil(s: &GameState, p: &P, limit: f64) -> Value {
    let listed: Vec<&str> = s.listings.iter().map(|l| l.bbl.as_str()).collect();
    let build = building(s);
    let mk = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    let mut snap = lots::TownSnap::new(s, p);
    let mut out: Vec<(f64, Value)> = Vec::new();
    for (bbl, _) in p.0.iter() {
        if listed.contains(&bbl.as_str()) || !is_open_site(s, p, bbl, &build) { continue; }
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { continue };
        if rec.class != AssetClass::Land || rec.bldgArea.0 > 0.0 || !(rec.lotArea.0 > 0.0) { continue; }
        let (builder, scheme, winner) = land_read(s, &rec);
        let Some((u, floors)) = scheme.filter(|_| winner && builder > 0.0) else { continue };
        let v = round(lp.value(&rec));
        // the winning scheme must carry the price with its closing costs, as the For sale filter asks
        if !land_pencils(s, &rec, v).0 { continue; }
        out.push((v, json!({ "bbl": bbl, "address": rec.address, "lotArea": rec.lotArea, "use": u, "floors": floors, "value": v, "builderPsf": builder })));
    }
    firmops::js_sort_by(&mut out, |a, b| a.0 - b.0);
    let n = if limit.is_nan() { 0 } else { max(0.0, limit) as usize };
    Value::Array(out.into_iter().take(n).map(|x| x.1).collect())
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        // buyBoxSet(b): the box handed in (the interface's draft), not the state's
        "buyBoxSet" => ans(json!(box_set(serde_json::from_value::<BuyBox>(arg(a, 0).clone()).ok().as_ref()))),
        "inBuyBox" => ans(json!(lots::with_parcels(|p| in_buy_box(s, p, &text(a, 0), num(a, 1))))),
        "suggestBuyBox" => ans(lots::with_parcels(|p| suggest(s, p))),
        "isOpenSite" => ans(json!(lots::with_parcels(|p| is_open_site(s, p, &text(a, 0), &building(s))))),
        "landPencils" => ans(lots::with_parcels(|p| {
            let rec = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, &text(a, 0)) };
            match rec {
                Some(rec) => { let (pencils, b, ap) = land_pencils(s, &rec, num(a, 1)); json!({ "pencils": pencils, "builderPsf": b, "askPsf": ap }) }
                None => Value::Null,
            }
        })),
        "sitesThatPencil" => ans(lots::with_parcels(|p| sites_that_pencil(s, p, if arg(a, 0).is_null() { 12.0 } else { num(a, 0) }))),
        _ => return None,
    })
}

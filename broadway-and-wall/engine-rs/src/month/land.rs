//! THE LAND PRICE ON THE TYPED STATE: value.ts `landPsfNow` (and
//! `landValue`), struck by the phase-1 kernel (crate::land) on the market and
//! the lot as landRs.ts lays them out (`landMarketRs`, `landRecRs`).
//!
//! The kernel was proved against readLand value for value (phase 1); what is
//! new here is only the crossing: the same fields picked off the typed state,
//! refused where landRs.ts refuses them (a null, NaN or infinity anywhere in
//! what crosses). A market or a lot that is refused has no price here: the
//! TypeScript prices it in its own engine, and the reader reports it.

use serde_json::{Map, Value};
use crate::jsnum::min;
use crate::land::market::{Market, Rec, REC_STRIDE};
use crate::land::{land_psf, market_ok, Ctx};
use crate::state::types::{Econ, ParcelRecord};
use crate::state::{JsMap, JsNum};
use super::tables as T;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::Arc;

const CLASSES: [&str; 4] = ["office", "retail", "multifamily", "industrial"];
/** types.ts CONSTRUCTION_LENDER */
const CONSTRUCTION_LENDER: &str = "Alden Savings & Trust";

struct Refused;
type R<T> = Result<T, Refused>;

/// landRs.ts clean: a copy refusing null (JSON's NaN and infinities too).
fn clean(v: &Value) -> R<Value> {
    Ok(match v {
        Value::Null => return Err(Refused),
        Value::Array(xs) => Value::Array(xs.iter().map(clean).collect::<R<_>>()?),
        Value::Object(o) => { let mut out = Map::new(); for (k, x) in o { out.insert(k.clone(), clean(x)?); } Value::Object(out) }
        x => x.clone(),
    })
}

/// A field as `e.k` reads it: absent is undefined, null is null.
fn get<'a>(o: &'a Value, k: &str) -> Option<&'a Value> { o.as_object().and_then(|m| m.get(k)) }

/// landRs.ts byClass: the four classes present, each picked by `f`.
fn by_class(d: Option<&Value>, f: &dyn Fn(&Value) -> R<Value>) -> R<Option<Value>> {
    let d = match d { None => return Ok(None), Some(Value::Null) => return Err(Refused), Some(d) => d };
    let mut out = Map::new();
    for u in CLASSES { if let Some(x) = get(d, u) { out.insert(u.into(), f(x)?); } }
    Ok(Some(Value::Object(out)))
}
fn id(x: &Value) -> R<Value> { Ok(x.clone()) }
/// `{ a: x.a, b: x.b, … }` of an object (a field absent stays absent; a non-object is refused, as a TypeError would be).
fn pick(x: &Value, ks: &[&str]) -> R<Value> {
    if !x.is_object() { return Err(Refused); }
    let mut out = Map::new();
    for k in ks { if let Some(v) = get(x, k) { out.insert((*k).into(), v.clone()); } }
    Ok(Value::Object(out))
}
/// `x && f(x)`: undefined stays undefined, null is refused.
fn and(x: Option<&Value>, f: &dyn Fn(&Value) -> R<Value>) -> R<Option<Value>> {
    match x { None => Ok(None), Some(Value::Null) => Err(Refused), Some(x) => f(x).map(Some) }
}

fn market_value(e: &Value) -> R<Value> {
    let mut m = Map::new();
    let mut put = |k: &str, v: Option<Value>| { if let Some(v) = v { m.insert(k.into(), v); } };
    for k in ["locIdxMean", "landIdx", "cpi", "costIdx", "costInputIdx", "indexRate", "landSeedW",
        "locIdxDevP90", "creditIdx", "constructionAppetite", "taxMult", "priceLevel"] {
        put(k, get(e, k).cloned());
    }
    put("tenderExp", and(get(e, "tenderExp"), &|t| pick(t, &["loads", "markup"]))?);
    for k in ["locIdxMeanBy", "cityVac", "streetVac", "sublet", "stock", "pipeline", "classDrvTrend", "rentIdx", "effRentIdx",
        "rentExp", "capRate", "occupied", "absorb12", "turnMeas", "pool", "darkSf", "landSigma", "filed", "planRho", "capFit"] {
        put(k, by_class(get(e, k), &id)?);
    }
    put("locRisk", by_class(get(e, "locRisk"), &|t| pick(t, &["prem"]))?);
    put("landQueue", by_class(get(e, "landQueue"), &|q| pick(q, &["psf", "ahead", "total", "absYr", "r"]))?);
    put("bands", by_class(get(e, "bands"), &|b| pick(b, &["stock", "occ", "rent", "read"]))?);
    put("locBands", by_class(get(e, "locBands"), &|b| pick(b, &["w", "rent", "read"]))?);
    put("tierCtx", and(get(e, "tierCtx"), &|t| {
        let mut o = pick(t, &["month"])?;
        if let Some(v) = by_class(get(t, "vintage"), &id)? { o.as_object_mut().unwrap().insert("vintage".into(), v); }
        Ok(o)
    })?);
    put("opexIdx", and(get(e, "opexIdx"), &|o| pick(o, &["labour", "energy", "ins"]))?);
    // e.deskPx?.[CONSTRUCTION_LENDER]
    let px = match get(e, "deskPx") { None => None, Some(Value::Null) => None, Some(d) => get(d, CONSTRUCTION_LENDER) };
    put("desk", and(px, &|p| {
        let loss = |d: Option<&Value>| -> R<Value> { pick(d.ok_or(Refused)?, &["construction", "land"]) };
        let mut o = pick(p, &["fund", "opex"])?;
        let om = o.as_object_mut().unwrap();
        om.insert("el".into(), loss(get(p, "el"))?);
        om.insert("cap".into(), loss(get(p, "cap"))?);
        Ok(o)
    })?);
    // e.gov?.policy.abate ?? undefined
    let abate = match get(e, "gov") { None | Some(Value::Null) => None, Some(g) => get(g, "policy").and_then(|p| get(p, "abate")).filter(|a| !a.is_null()) };
    put("abate", and(abate, &|a| pick(a, &["pct", "years"]))?);
    clean(&Value::Object(m))
}

/// A field of the economy as its JSON writes it: absent when an optional field is unset.
trait Field {
    fn field(&self) -> Option<serde_json::Result<Value>>;
}
impl<T: serde::Serialize> Field for Option<T> {
    fn field(&self) -> Option<serde_json::Result<Value>> { self.as_ref().map(serde_json::to_value) }
}
impl Field for crate::state::JsNum {
    fn field(&self) -> Option<serde_json::Result<Value>> { Some(serde_json::to_value(self)) }
}
impl<V: serde::Serialize> Field for crate::state::JsMap<V> {
    fn field(&self) -> Option<serde_json::Result<Value>> { Some(serde_json::to_value(self)) }
}
/// The economy's JSON, only the fields `market_value` reads: each written as the
/// whole economy's JSON writes it (the whole was written for every call before,
/// street rolls and all, which was most of a firm's month in Rust).
fn econ_fields(e: &Econ) -> Option<Value> {
    let mut m = Map::new();
    macro_rules! put { ($($f:ident),*) => { $( if let Some(v) = e.$f.field() { m.insert(stringify!($f).into(), v.ok()?); } )* } }
    put!(locIdxMean, landIdx, cpi, costIdx, costInputIdx, indexRate, landSeedW, locIdxDevP90, creditIdx,
        constructionAppetite, taxMult, priceLevel, tenderExp, locIdxMeanBy, cityVac, streetVac, sublet, stock, pipeline,
        classDrvTrend, rentIdx, effRentIdx, rentExp, capRate, occupied, absorb12, turnMeas, pool, darkSf, landSigma, filed,
        planRho, capFit, locRisk, landQueue, bands, locBands, tierCtx, opexIdx, deskPx, gov);
    Some(Value::Object(m))
}

/// The economy as the land under a deed is priced on it: for LandPx and market_of alone, which read none of the big
/// records left out of the copy (the street's leases, nine tenths of it, each building's rent read, the comps, the
/// searches, the history and so on). For a step that prices a deed while it writes the state.
pub fn econ_for_land(s: &mut crate::state::types::GameState) -> Econ {
    let x = &mut s.econ;
    let big = (x.streetRolls.take(), x.flatRolls.take(), x.subjRent.take(), x.eco.take(), x.comps.take(), x.assessRoll.take(), x.streetFailed.take(), x.seekers.take(), std::mem::take(&mut x.history));
    let e = x.clone();
    (x.streetRolls, x.flatRolls, x.subjRent, x.eco, x.comps, x.assessRoll, x.streetFailed, x.seekers, x.history) = big;
    e
}

/// The market as the land kernel reads it (landRs.ts landMarketRs), or None
/// where it cannot cross or the kernel would not take it.
///
/// A pure function of the econ's fields: the last few sets of numbers read and the markets made of them are kept, and
/// a call on the same numbers, bit for bit, gets that market again rather than making it anew (it was ~14% of a held
/// month's Rust time, called for every LandPx; the opening's builders read each site on today's market and on a past one
/// by turns, so one market kept was never the one asked for).
pub fn market_of(e: &Econ) -> Option<Market> { market_kept(e).map(|m| (*m).clone()) }
/// market_of, the kept market itself: for a reader that only prices on it.
pub fn market_kept(e: &Econ) -> Option<Arc<Market>> {
    // the numbers `market_value` reads (`market_key`), held against the kept ones: the same numbers make the same market.
    // The fields' JSON value is built on a miss.
    MARKETS.with(|c| {
        let (now, kept) = &mut *c.borrow_mut();
        now.clear();
        market_key(e, now);
        if let Some(m) = kept.iter().rev().find(|x| x.0 == *now).map(|x| &x.1) {
            if cfg!(debug_assertions) && MARKET_CHECK.fetch_add(1, Relaxed) % 16 == 0 {
                assert_eq!(m.as_deref().map(|m| format!("{:?}", Market { gen: 0, ..m.clone() })), market_made(e).map(|m| format!("{m:?}")), "market_key leaves out what the land market reads");
            }
            return m.clone();
        }
        let m = market_made(e).map(|m| Arc::new(Market { gen: MARKET_GEN.fetch_add(1, Relaxed) + 1, ..m }));
        // 32 kept, for today's market and the past months' the opening's builders decided on; the oldest goes
        if kept.len() >= 32 { kept.remove(0); }
        kept.push(Arc::new((now.clone(), m.clone())));
        m
    })
}
/// The two newest markets this thread made, for a lane that reads on the same econ (lanes.rs Lent): it takes them
/// beside its own rather than making them again.
pub(super) type Lent = [Option<Arc<(Vec<u64>, Option<Arc<Market>>)>>; 2];
pub(super) fn lend() -> Lent { MARKETS.with(|c| { let c = c.borrow(); let mut l = c.1.iter().rev().cloned(); [l.next(), l.next()] }) }
pub(super) fn borrow(l: Lent) {
    MARKETS.with(|c| {
        let kept = &mut c.borrow_mut().1;
        for x in l.into_iter().rev().flatten() {
            if kept.iter().rev().any(|k| Arc::ptr_eq(k, &x)) { continue; }
            if kept.len() >= 32 { kept.remove(0); }
            kept.push(x);
        }
    });
}
/// The market of the econ's fields, made anew.
fn market_made(e: &Econ) -> Option<Market> { market_value(&econ_fields(e)?).ok().and_then(|mv| serde_json::from_value::<Market>(mv).ok()).filter(market_ok) }
/// Every number `market_value` picks of the econ, by its bits, in one order: an absent one told apart from any number,
/// a list by its length first, a use's row by its place. A field `market_value` picks goes here too (a debug build makes
/// the market again now and then beside the kept one). The rest of a field it picks from is left out: the city's accounts
/// and the other desks' prices are most of the econ's bytes here, and no land price reads them.
fn market_key(e: &Econ, out: &mut Vec<u64>) {
    type Out = Vec<u64>;
    fn n(o: &mut Out, x: &JsNum) { o.push(x.0.to_bits()); }
    fn ns(o: &mut Out, x: &[JsNum]) { o.push(x.len() as u64); o.extend(x.iter().map(|v| v.0.to_bits())); }
    fn opt<T>(o: &mut Out, x: Option<T>, f: impl FnOnce(&mut Out, T)) { match x { Some(x) => { o.push(1); f(o, x); } None => o.push(0) } }
    fn by<V>(o: &mut Out, m: &JsMap<V>, f: impl Fn(&mut Out, &V)) { for u in CLASSES { opt(o, m.get(u), &f); } }
    let o = out;
    for x in [&e.landIdx, &e.costIdx, &e.indexRate, &e.creditIdx] { n(o, x); }
    for x in [&e.locIdxMean, &e.cpi, &e.costInputIdx, &e.landSeedW, &e.locIdxDevP90, &e.constructionAppetite, &e.taxMult, &e.priceLevel] { opt(o, x.as_ref(), n); }
    opt(o, e.tenderExp.as_ref(), |o, t| { ns(o, &t.loads); ns(o, &t.markup); });
    for m in [&e.cityVac, &e.stock, &e.pipeline, &e.rentIdx, &e.capRate, &e.occupied, &e.absorb12] { by(o, m, n); }
    for m in [&e.locIdxMeanBy, &e.streetVac, &e.sublet, &e.classDrvTrend, &e.effRentIdx, &e.rentExp, &e.turnMeas, &e.pool, &e.darkSf, &e.landSigma, &e.filed, &e.planRho] { opt(o, m.as_ref(), |o, m| by(o, m, n)); }
    opt(o, e.capFit.as_ref(), |o, m| by(o, m, |o, f| { n(o, &f.0); n(o, &f.1); n(o, &f.2); }));
    opt(o, e.locRisk.as_ref(), |o, m| by(o, m, |o, r| ns(o, &r.prem)));
    opt(o, e.landQueue.as_ref(), |o, m| by(o, m, |o, q| { ns(o, &q.psf); ns(o, &q.ahead); n(o, &q.total); n(o, &q.absYr); n(o, &q.r); }));
    opt(o, e.bands.as_ref(), |o, m| by(o, m, |o, b| { ns(o, &b.stock); ns(o, &b.occ); ns(o, &b.rent); opt(o, b.read.as_deref(), ns); }));
    opt(o, e.locBands.as_ref(), |o, m| by(o, m, |o, b| { ns(o, &b.w); ns(o, &b.rent); opt(o, b.read.as_deref(), ns); }));
    opt(o, e.tierCtx.as_ref(), |o, t| { n(o, &t.month); by(o, &t.vintage, n); });
    opt(o, e.opexIdx.as_ref(), |o, x| { n(o, &x.labour); n(o, &x.energy); n(o, &x.ins); });
    opt(o, e.deskPx.as_ref().and_then(|d| d.get(CONSTRUCTION_LENDER)), |o, p| {
        n(o, &p.fund); n(o, &p.opex);
        for d in [&p.el, &p.cap] { for k in ["construction", "land"] { opt(o, d.get(k), n); } }
    });
    opt(o, e.gov.as_ref().and_then(|g| g.policy.abate.val()), |o, a| { n(o, &a.pct); n(o, &a.years); });
}
/// The markets market_of has made on any thread (Market.gen): the land prices struck on one are kept by its number.
static MARKET_GEN: AtomicU64 = AtomicU64::new(0);
static MARKET_CHECK: AtomicU64 = AtomicU64::new(0);
type Kept = Vec<Arc<(Vec<u64>, Option<Arc<Market>>)>>;
thread_local! {
    /// market_kept's numbers (this call's, built in place, the buffer kept), and the last few calls' numbers with what
    /// was made of them, the newest last (None: refused).
    static MARKETS: std::cell::RefCell<(Vec<u64>, Kept)> = const { std::cell::RefCell::new((Vec::new(), Vec::new())) };
}
/// A finite number, or refused (landRs.ts fin).
fn fin(x: f64) -> R<f64> { if x.is_finite() { Ok(x) } else { Err(Refused) } }
/// `x === undefined ? absent : fin(x)`
fn opt(x: Option<f64>, absent: f64) -> R<f64> { match x { None => Ok(absent), Some(v) => fin(v) } }

/// One lot as landRs.ts landRecRs lays it out, or None where it is refused.
pub fn rec_of(r: &ParcelRecord, e: &Econ) -> Option<Rec> { rec_buf(r, e).map(|b| Rec::read(&b)) }

// Internal prices include district utilization in their memo key. External packed lots keep their ABI.
pub const PRICE_STRIDE: usize = REC_STRIDE + 3;
/// The numbers `rec_of` reads the lot from: everything the land kernel knows of it.
pub fn rec_buf(r: &ParcelRecord, e: &Econ) -> Option<[f64; PRICE_STRIDE]> {
    let mut b = [0.0; PRICE_STRIDE];
    let go = |b: &mut [f64; PRICE_STRIDE]| -> R<()> {
        b[REC_STRIDE] = e.parkingFill.as_ref().map_or(f64::NAN, |d| d.get(&r.district).map_or(0.0, |v| v.0));
        b[REC_STRIDE + 1] = r.frozenFar.map_or(f64::NAN, |v| v.0);
        // (of this very lot: one cut up or joined to another is a new lot, and priced afresh)
        b[REC_STRIDE + 2] = r.landKept.filter(|k| k.0.0 > 0.0 && k.1 == r.lotArea).map_or(f64::NAN, |k| k.0.0 * e.cpi.map_or(1.0, |v| v.0));
        b[0] = fin(r.lotArea.0)?;
        b[1] = fin(r.farMaxComm.0)?;
        b[2] = fin(r.farMaxRes.0)?;
        b[3] = opt(r.lotFront.map(|x| x.0), 0.0)?;
        b[4] = opt(r.lotDepth.map(|x| x.0), 0.0)?;
        b[5] = fin(r.demandScore.0)?;
        b[6] = opt(r.retailDraw.map(|x| x.0), f64::NAN)?;
        b[7] = fin(r.landPsf.0)?;
        b[8] = fin(r.yearBuilt.0)?;
        b[9] = if r.class == crate::state::types::AssetClass::Land { 1.0 } else { 0.0 };
        b[10] = fin(r.bldgArea.0)?;
        b[11] = opt(r.siteAt.as_ref().and_then(|s| s.ground).map(|x| x.0), 1.0)?;
        b[12] = match r.product.as_deref() { Some(p) if !p.is_empty() => T::PRODUCT_KEYS.iter().position(|k| *k == p).map_or(-1.0, |i| i as f64), _ => -1.0 };
        b[13] = if r.cornice.is_some() && r.maturity.is_some() { 1.0 } else { 0.0 };
        if let Some(lc) = e.landComps.as_ref().and_then(|c| c.get(&r.district)) {
            b[14] = 1.0;
            b[15] = fin(lc.r.0)?;
            b[16] = fin(lc.w.0)?;
        }
        if let Some(own) = e.filedAt.as_ref().and_then(|f| f.get(&r.bbl)) {
            for (i, u) in CLASSES.iter().enumerate() { b[17 + i] = opt(own.get(u).map(|x| x.0), 0.0)?; }
        }
        for (i, rad) in T::ANCHOR_RADII.iter().enumerate() {
            b[21 + i] = opt(r.tradeDraw.as_ref().and_then(|d| d.get(&crate::fmt::number_to_string(*rad))).map(|x| x.0), f64::NAN)?;
        }
        Ok(())
    };
    go(&mut b).ok()?;
    Some(b)
}

/// The land prices of `recs` on one market: None for a lot that cannot be priced here.
pub fn land_prices(e: &Econ, recs: &[ParcelRecord]) -> Vec<Option<f64>> {
    let Some(m) = market_of(e) else { return vec![None; recs.len()] };
    let cx = Ctx::new(&m);
    recs.iter().map(|r| rec_of(r, e).map(|x| land_psf(&x, &cx))).collect()
}

/// The class a land kernel's use index names.
pub fn class_of(u: usize) -> &'static str { CLASSES[u] }

/// value.ts residualSchemeLive(rec, econ, 1), less its upkeep: None where nothing pays, or where the kernel
/// would not take the lot or the market (Err).
pub fn residual_scheme(r: &ParcelRecord, e: &Econ, m: &Market) -> Result<Option<crate::land::ResidualScheme>, ()> {
    let x = rec_of(r, e).ok_or(())?;
    Ok(crate::land::residual_scheme(&x, &Ctx::new(m)))
}

/// value.ts residualScheme(rec, econ, rentMult): the residual with the underwriter's rents at `rent_mult`.
pub fn residual_scheme_at(r: &ParcelRecord, e: &Econ, m: &Market, rent_mult: f64) -> Result<Option<crate::land::ResidualScheme>, ()> {
    let x = rec_of(r, e).ok_or(())?;
    let cx = Ctx { m, own: crate::land::market::Rents::of(m), uw: crate::land::value::underwriting_rents(m, rent_mult) };
    Ok(crate::land::residual_scheme(&x, &cx))
}

/// proforma.ts asBuiltRec over the lot's record, as the kernel built it (and a product's key and draw).
pub fn as_built(rec: &ParcelRecord, b: &crate::land::value::Built) -> ParcelRecord {
    let mut out = rec.clone();
    out.class = crate::state::types::AssetClass::from_js(CLASSES[b.class]).expect("a built class");
    let mut mix: JsMap<JsNum> = JsMap::new();
    for i in 0..b.mix.n { mix.set(CLASSES[b.mix.k[i]], JsNum(b.mix.v[i])); }
    out.mix = Some(mix);
    out.bldgArea = JsNum(b.bldg_area);
    out.floors = JsNum(b.floors);
    out.net = Some(JsNum(b.net));
    out.buildSpec = Some(JsNum(b.build_spec));
    // a product's key and its trade draw (the kernel carries the lot's own where the scheme is not a product)
    if let Some(i) = b.product { out.product = Some(crate::land::products::PRODUCTS[i].key.to_string()); }
    if let Some(d) = b.retail_draw { out.retailDraw = Some(JsNum(d)); }
    out
}

/// propmarket.ts schemeUpkeep: (leaseShare, load, locG, cx).
pub fn scheme_upkeep(e: &Econ, as_built: &ParcelRecord, stab_noi: f64, month: f64) -> (f64, f64, f64, f64) { scheme_upkeep_of(e, as_built.clone(), stab_noi, month) }
/// scheme_upkeep of a building made for it alone (`as_built`), which it dates.
pub(super) fn scheme_upkeep_of(e: &Econ, mut rec: ParcelRecord, stab_noi: f64, month: f64) -> (f64, f64, f64, f64) {
    rec.yearBuilt = crate::state::JsNum(T::START_YEAR + (month / 12.0).floor());
    let k = rec.class.as_str();
    let (lease_cap, cx) = super::dealview::upkeep_of(&rec, e, "good", None, month, false);
    let (prem, g) = super::dealview::loc_risk_premium(e, &rec, k);
    let spread = rec.product.as_deref().and_then(|p| T::get(T::PRODUCT_CAP_SPREAD, p)).unwrap_or(0.0);
    (if stab_noi > 0.0 { min(1.0, (lease_cap + cx) / stab_noi) } else { 0.0 }, spread / 100.0 + prem / 100.0, g, cx)
}

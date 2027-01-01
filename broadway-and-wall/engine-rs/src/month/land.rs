//! THE LAND PRICE ON THE TYPED STATE: value.ts `landPsfNow` (and
//! `landValue`), struck by the phase-1 kernel (crate::land) on the market and
//! the lot as landRs.ts lays them out (`landMarketRs`, `landRecRs`).
//!
//! The kernel was proved against readLand value for value (phase 1); what is
//! new here is only the crossing: the same fields picked off the typed state,
//! refused where landRs.ts refuses them (a null, NaN or infinity anywhere in
//! what crosses). A market or a lot that is refused has no price here: the
//! TypeScript prices it in its own engine, and the reader reports it.

use crate::jsnum::min;
use crate::land::market::{Abate, Bands, Builder, DeskPx, LandQueue, LocBands, RentClimb, LocRisk, LossBy, Market, OpexIdx, PerClass, Rec, SaleFit, TenderExp, TierCtx, LOT_X, REC_STRIDE, SALE_FIT};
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

/// `x === undefined ? absent : f(x)`, a refusal anywhere refusing the whole.
fn may<X, U>(x: Option<X>, f: impl FnOnce(X) -> R<U>) -> R<Option<U>> { x.map(f).transpose() }
/// A number as it crosses: refused where JSON has none for it (NaN, the infinities), -0 as 0.
fn num(x: &JsNum) -> R<f64> { fin(x.0).map(|v| if v == 0.0 { 0.0 } else { v }) }
fn nums(xs: &[JsNum]) -> R<Vec<f64>> { xs.iter().map(num).collect() }
/// The use's row: looked for first at the use's own place, where a map of the four uses keeps it.
fn use_row<'a, V>(m: &'a JsMap<V>, i: usize) -> Option<&'a V> {
    match m.0.get(i) { Some((k, v)) if k == CLASSES[i] => Some(v), _ => m.get(CLASSES[i]) }
}
/// landRs.ts byClass: the four classes present, each picked by `f`.
fn by_class<V, U>(m: &JsMap<V>, f: impl Fn(&V) -> R<U>) -> R<PerClass<U>> {
    let row = |i: usize| may(use_row(m, i), &f);
    Ok(PerClass { office: row(0)?, retail: row(1)?, multifamily: row(2)?, industrial: row(3)? })
}

/// The construction loan the land under a building is priced with (devdesk.rs `lender_now`).
fn builder_of(e: &Econ) -> Builder {
    let d = super::devdesk::lender_now(e);
    let (spread, open_spread) = super::devdesk::construction_spreads(e, d.0, 0.0);
    Builder { spread, open_spread, points: d.2, scale: d.3, cap: d.4 }
}
/// landRs.ts landMarketRs: the econ's fields the land kernel reads, picked off it.
fn econ_fields(e: &Econ) -> R<Market> {
    let one = |x: &Option<JsNum>| may(x.as_ref(), num);
    let uses = |x: &Option<JsMap<JsNum>>| may(x.as_ref(), |m| by_class(m, num));
    // e.deskPx?.[CONSTRUCTION_LENDER]
    let desk = e.deskPx.as_ref().and_then(|d| d.get(CONSTRUCTION_LENDER));
    let loss = |d: &JsMap<JsNum>| -> R<LossBy> { Ok(LossBy { construction: may(d.get("construction"), num)?, land: may(d.get("land"), num)? }) };
    Ok(Market {
        gen: 0,
        locIdxMean: one(&e.locIdxMean)?, landIdx: num(&e.landIdx)?, cpi: one(&e.cpi)?, costIdx: num(&e.costIdx)?,
        costInputIdx: one(&e.costInputIdx)?, indexRate: Some(num(&e.indexRate)?), landSeedW: one(&e.landSeedW)?, locIdxDevP90: one(&e.locIdxDevP90)?,
        creditIdx: Some(num(&e.creditIdx)?), constructionAppetite: one(&e.constructionAppetite)?, taxMult: one(&e.taxMult)?, priceLevel: one(&e.priceLevel)?,
        tenderExp: may(e.tenderExp.as_ref(), |t| Ok(TenderExp::new(nums(&t.loads)?, nums(&t.markup)?)))?,
        locIdxMeanBy: uses(&e.locIdxMeanBy)?, cityVac: Some(by_class(&e.cityVac, num)?), streetVac: uses(&e.streetVac)?, sublet: uses(&e.sublet)?,
        stock: Some(by_class(&e.stock, num)?), pipeline: Some(by_class(&e.pipeline, num)?), classDrvTrend: uses(&e.classDrvTrend)?,
        rentIdx: by_class(&e.rentIdx, num)?, effRentIdx: uses(&e.effRentIdx)?, rentExp: uses(&e.rentExp)?, capRate: by_class(&e.capRate, num)?,
        occupied: Some(by_class(&e.occupied, num)?), absorb12: Some(by_class(&e.absorb12, num)?), turnMeas: uses(&e.turnMeas)?, pool: uses(&e.pool)?,
        darkSf: uses(&e.darkSf)?, landSigma: uses(&e.landSigma)?, filed: uses(&e.filed)?, planRho: uses(&e.planRho)?,
        capFit: may(e.capFit.as_ref(), |m| by_class(m, |f| Ok(vec![num(&f.0)?, num(&f.1)?, num(&f.2)?])))?,
        locRisk: may(e.locRisk.as_ref(), |m| by_class(m, |r| Ok(LocRisk { prem: nums(&r.prem)? })))?,
        landQueue: may(e.landQueue.as_ref(), |m| by_class(m, |q| Ok(LandQueue { psf: nums(&q.psf)?, ahead: nums(&q.ahead)?, total: num(&q.total)?, absYr: num(&q.absYr)?, r: num(&q.r)? })))?,
        bands: may(e.bands.as_ref(), |m| by_class(m, |b| Ok(Bands { stock: nums(&b.stock)?, occ: nums(&b.occ)?, rent: nums(&b.rent)?, read: may(b.read.as_deref(), nums)? })))?,
        locBands: may(e.locBands.as_ref(), |m| by_class(m, |b| Ok(LocBands { w: nums(&b.w)?, rent: nums(&b.rent)?, read: may(b.read.as_deref(), nums)? })))?,
        rentClimb: may(e.rentClimb.as_ref(), |m| by_class(m, |c| Ok(RentClimb { by: num(&c.by)?, at: num(&c.at)? })))?,
        tierCtx: may(e.tierCtx.as_ref(), |t| Ok(TierCtx { month: num(&t.month)?, vintage: Some(by_class(&t.vintage, num)?) }))?,
        opexIdx: may(e.opexIdx.as_ref(), |o| Ok(OpexIdx { labour: num(&o.labour)?, energy: num(&o.energy)?, ins: num(&o.ins)? }))?,
        desk: may(desk, |p| Ok(DeskPx { fund: num(&p.fund)?, opex: num(&p.opex)?, el: loss(&p.el)?, cap: loss(&p.cap)? }))?,
        builder: Some(builder_of(e)), shortIndex: Some(super::pricing::short_index_of(e)),
        // e.gov?.policy.abate ?? undefined
        abate: may(e.gov.as_ref().and_then(|g| g.policy.abate.val()), |a| Ok(Abate { pct: num(&a.pct)?, years: num(&a.years)? }))?,
    })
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
    // the numbers `econ_fields` reads (`market_key`), held against the kept ones: the same numbers make the same market.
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
fn market_made(e: &Econ) -> Option<Market> { econ_fields(e).ok().filter(market_ok) }
/// Every number `econ_fields` picks of the econ, by its bits, in one order: an absent one told apart from any number,
/// a list by its length first, a use's row by its place. A field `econ_fields` picks goes here too (a debug build makes
/// the market again now and then beside the kept one). The rest of a field it picks from is left out: the city's accounts
/// and the other desks' prices are most of the econ's bytes here, and no land price reads them.
fn market_key(e: &Econ, out: &mut Vec<u64>) {
    type Out = Vec<u64>;
    fn n(o: &mut Out, x: &JsNum) { o.push(x.0.to_bits()); }
    fn ns(o: &mut Out, x: &[JsNum]) { o.push(x.len() as u64); o.extend(x.iter().map(|v| v.0.to_bits())); }
    fn opt<T>(o: &mut Out, x: Option<T>, f: impl FnOnce(&mut Out, T)) { match x { Some(x) => { o.push(1); f(o, x); } None => o.push(0) } }
    fn by<V>(o: &mut Out, m: &JsMap<V>, f: impl Fn(&mut Out, &V)) { for i in 0..CLASSES.len() { opt(o, use_row(m, i), &f); } }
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
    opt(o, e.rentClimb.as_ref(), |o, m| by(o, m, |o, c| { n(o, &c.by); n(o, &c.at); }));
    opt(o, e.tierCtx.as_ref(), |o, t| { n(o, &t.month); by(o, &t.vintage, n); });
    opt(o, e.opexIdx.as_ref(), |o, x| { n(o, &x.labour); n(o, &x.energy); n(o, &x.ins); });
    opt(o, e.deskPx.as_ref().and_then(|d| d.get(CONSTRUCTION_LENDER)), |o, p| {
        n(o, &p.fund); n(o, &p.opex);
        for d in [&p.el, &p.cap] { for k in ["construction", "land"] { opt(o, d.get(k), n); } }
    });
    opt(o, e.gov.as_ref().and_then(|g| g.policy.abate.val()), |o, a| { n(o, &a.pct); n(o, &a.years); });
    let b = builder_of(e);
    o.extend([super::pricing::short_index_of(e), b.spread, b.open_spread, b.points, b.scale, b.cap].map(f64::to_bits));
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
pub fn rec_of(r: &ParcelRecord, e: &Econ) -> Option<Rec> { rec_buf_of(r, e, true).map(|b| Rec::read(&b)) }

// Internal prices include district utilization in their memo key. External packed lots keep their ABI.
pub const PRICE_STRIDE: usize = REC_STRIDE + 3 + SALE_FIT;
/// Where a lot's kept price stands among them (Rec::kept; NaN: none).
pub const KEPT_AT: usize = REC_STRIDE + 2;
/// The numbers `rec_of` reads the lot from: everything the land kernel knows of it.
pub fn rec_buf(r: &ParcelRecord, e: &Econ) -> Option<[f64; PRICE_STRIDE]> { rec_buf_of(r, e, false) }
/// Where the pair (i, j), i no more than j, stands in the upper half of a 5 by 5 written row by row.
pub(super) fn upper(i: usize, j: usize) -> usize { i * (2 * (LOT_X + 1) - i - 1) / 2 + j }
/// The town's reading of its sales (Econ.landSales) at one lot: all that does not turn on its income approach.
fn sale_fit(f: &crate::state::types::EconLandSales, x: &[f64; LOT_X]) -> [f64; SALE_FIT] {
    let at = |p: &[JsNum]| {
        let (mut a, mut b) = (0.0, 0.0);
        for i in 0..LOT_X { for j in i..LOT_X { a += p[upper(i, j)].0 * x[i] * x[j] * if i == j { 1.0 } else { 2.0 }; } b += p[upper(i, LOT_X)].0 * x[i]; }
        [a, b, p[upper(LOT_X, LOT_X)].0]
    };
    let ([a, b, c], [a0, b0, c0]) = (at(&f.p), at(&f.p0));
    [(0..LOT_X).fold(0.0, |s, i| s + f.b[i].0 * x[i]), f.b[LOT_X].0, a, b, c, a0, b0, c0]
}
fn rec_buf_of(r: &ParcelRecord, e: &Econ, kept_too: bool) -> Option<[f64; PRICE_STRIDE]> {
    let mut b = [0.0; PRICE_STRIDE];
    let go = |b: &mut [f64; PRICE_STRIDE]| -> R<()> {
        b[REC_STRIDE] = e.parkingFill.as_ref().map_or(f64::NAN, |d| d.get(&r.district).map_or(0.0, |v| v.0));
        b[REC_STRIDE + 1] = r.frozenFar.map_or(f64::NAN, |v| v.0);
        // (of this very lot: one cut up or joined to another is a new lot, and priced afresh)
        b[KEPT_AT] = r.landKept.filter(|k| k.0.0 > 0.0 && k.1 == r.lotArea).map_or(f64::NAN, |k| k.0.0 * e.cpi.map_or(1.0, |v| v.0));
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
        b[KEPT_AT + 1] = f64::NAN;
        // (a lot's own kept price stands whatever the sales say: `kept_too` where the reader asks what they do)
        if let Some(f) = e.landSales.as_ref().filter(|_| kept_too || !b[KEPT_AT].is_finite()) {
            if let Some(x) = SaleFit::lot_x(b[5], b[1].max(b[2]), b[0]) { b[KEPT_AT + 1..].copy_from_slice(&sale_fit(f, &x)); }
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
    let cx = Ctx { m, own: crate::land::market::Rents::of(m), uw: crate::land::value::underwriting_rents(m, rent_mult), plain: false };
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

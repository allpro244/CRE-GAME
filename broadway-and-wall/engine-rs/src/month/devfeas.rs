//! WHAT PENCILS IN THIS TOWN (dev.ts `refreshDevelopmentFeasibility`;
//! RUST_PORT_PLAN.md phase 3 item 5). Each January (and the first month), a
//! fixed sample of vacant lots and of lots whose building is worth replacing,
//! drawn by an LCG off the seed, is underwritten at every use and every rung of
//! its floor ladder (devplan.rs); the street's best hurdle for each scheme is
//! read (streetread.rs). The market keeps the upper tail of what pencils
//! (`sitePencil`) and of the street's hurdles (`siteHurdle`).
use std::collections::HashSet;
use crate::fmath::pow;
use crate::jsnum::{fixed, max, min};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::appr::BUILT_CLASSES;
use super::maturities::Town;

const LAND_N: usize = 96;
const REDEV_N: usize = 72;

pub(super) fn coverage_of(use_: &str) -> f64 { super::appr::BUILT_CLASSES.iter().position(|c| *c == use_).map_or(1.0, |i| min(1.0, crate::land::value::MAX_COVERAGE[i])) }
fn use_ix(use_: &str) -> usize { super::appr::BUILT_CLASSES.iter().position(|c| *c == use_).unwrap() }
pub(super) fn start_plan(p: &super::devplan::Plan) -> super::streetread::StartPlan {
    super::streetread::StartPlan { yield_on_cost: p.yield_on_cost, exit_cap: p.exit_cap, months: p.months, sf: p.sf, tax_load_pct: p.tax_load_pct, upkeep: Some(p.upkeep) }
}
fn sort_num(v: &mut [f64]) { v.sort_by(|a, b| { let d = a - b; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } }); }

/// dev.ts redevelopmentBasis: what the site is worth as it stands, against the dirt cleared.
pub(super) fn redevelopment_basis(s: &GameState, rec: &ParcelRecord, mk: &crate::land::market::Market) -> f64 {
    let e = &s.econ;
    let lp = super::value::LandPx::new(e, Some(mk));
    let grade = super::flats::grade_of(s, rec);
    let as_building = super::value::income_value_as_is(&lp, rec, e, grade, None);
    let (psf, winner) = lp.read(rec).unwrap_or_else(|| panic!("devfeas: a lot the land kernel will not take"));
    if winner != 0 { return max(as_building, psf * rec.lotArea.0); }
    let cleared = psf * rec.lotArea.0 - if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 { super::value::wreck_cost(rec.bldgArea.0, e.costIdx.0) } else { 0.0 };
    max(as_building, cleared)
}

/// A lot of the sample: its record, the kernel's, and the height each use pays best at.
struct Sampled { rec: ParcelRecord, kr: crate::land::market::Rec, tops: [Option<f64>; 4] }
/// A scheme underwritten on a sampled lot, as the street reads it.
struct Tried { plan: super::streetread::StartPlan, clears: bool, financeable: bool, appetite: f64 }
/// Each use on the lot: the scheme that would go up.
fn try_lot(s: &GameState, p: &JsMap<ParcelRecord>, mk: &crate::land::market::Market, x: &Sampled) -> [Option<Tried>; 4] {
    let Sampled { rec, kr, tops } = x;
    let vacant = rec.class == AssetClass::Land;
    let land = if vacant { None } else { Some(redevelopment_basis(s, rec, mk)) };
    std::array::from_fn(|ui| {
        let use_ = BUILT_CLASSES[ui];
        let plate = coverage_of(use_);
        // (a vacant lot at the height that pays best; a standing one at that, or the least that adds 8% to what stands)
        let fl = if vacant { tops[ui] } else {
            let need = (rec.bldgArea.0 * 1.08 / max(1.0, rec.lotArea.0 * plate)).ceil();
            tops[ui].map(|t| max(t, need)).filter(|t| *t <= max(1.0, crate::land::max_floors_for(kr, plate, use_ix(use_))))
        };
        fl.and_then(|fl| super::devplan::underwrite_site(s, p, rec, use_, fl, plate, land, 0.0, None, 0.5, None))
            .map(|u| Tried { plan: start_plan(&u.plan), clears: u.clears, financeable: u.financeable, appetite: u.appetite })
    })
}

/// dev.ts refreshDevelopmentFeasibility (bbls: the parcel table's keys).
pub fn refresh_development_feasibility(s: &mut GameState) {
    if s.econ.sitePencil.is_some() && s.month.0 % 12.0 != 0.0 { return; }
    super::lots::with_parcels(|p| {
        let n = p.0.len();
        let mut survey = super::streetread::Survey::default();
        let owned: HashSet<String> = s.rivals.iter().flat_map(|r| r.bbls.iter().cloned()).collect();
        let mut scores: [Vec<f64>; 4] = Default::default();
        let mut hurdles: [Vec<f64>; 4] = Default::default();
        let own_money = s.rivals.iter().any(|r| r.failedM.is_none() && super::streetread::builds_without_bank(s, r));
        let mut chosen: HashSet<&str> = HashSet::new();
        let mut x: u32 = crate::jsnum::to_uint32(s.seed.0) ^ 0x9e3779b1;
        let (mut land_count, mut redev_count) = (0usize, 0usize);
        let max_attempts = std::cmp::min(n * 3, (LAND_N + REDEV_N) * 24);
        let town = Town::new(s, p);
        let mk = town.m.clone().unwrap_or_else(|| panic!("devfeas: the land market cannot be read here"));
        // the sample, drawn first
        let mut sample: Vec<Sampled> = Vec::new();
        let mut attempt = 0;
        while attempt < max_attempts && (land_count < LAND_N || redev_count < REDEV_N) {
            attempt += 1;
            x = x.wrapping_mul(1664525).wrapping_add(1013904223);
            let bbl = p.0[(x as usize) % n].0.as_str();
            if chosen.contains(bbl) { continue; }
            if s.holdings.get(bbl).is_some() || s.developments.get(bbl).is_some() || s.cityJobs.iter().flatten().any(|j| j.bbl == bbl) { continue; }
            if s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) { continue; }
            let Some(rec) = town.rec(s, bbl) else { continue };
            if rec.lotArea.0 < 1_500.0 || owned.contains(bbl) { continue; }
            let kr = super::land::rec_of(&rec, &s.econ).unwrap_or_else(|| panic!("devfeas: a lot the land kernel will not take"));
            let best = || crate::land::best_heights(&kr, &crate::land::Ctx::new(&mk));
            let tops;
            if rec.class == AssetClass::Land {
                if land_count >= LAND_N { continue; }
                tops = best();
                land_count += 1;
            } else {
                if redev_count >= REDEV_N { continue; }
                if rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { continue; }
                tops = best();
                // (what the best building on it would hold)
                let target_sf = BUILT_CLASSES.iter().enumerate().fold(0.0, |a, (i, u)| max(a, rec.lotArea.0 * coverage_of(u) * tops[i].unwrap_or(0.0)));
                if target_sf < rec.bldgArea.0 * 1.12 { continue; }
                redev_count += 1;
            }
            chosen.insert(bbl);
            sample.push(Sampled { rec, kr, tops });
        }
        // each lot's schemes by themselves, shared out; then the street's read of them, in the sample's order
        let tried = {
            let st: &GameState = s;
            super::lanes::read(st, &super::value::LandPx::new(&st.econ, Some(&mk)), &|b: &str| town.rec(st, b), sample.len(), 1, |_, _, i| try_lot(st, p, &mk, &sample[i]))
        };
        for (lot, uses) in sample.iter().zip(tried) {
            for (ui, u) in uses.into_iter().enumerate() {
                if let Some(u) = &u { if lot.rec.class != AssetClass::Land && u.clears && u.appetite > 0.0 { scores[ui].push(u.appetite); } }
                let Some(u) = u.filter(|u| u.financeable || own_money) else { continue };
                let h = survey.best(s, &town, &u.plan, BUILT_CLASSES[ui], u.financeable);
                if lot.rec.class == AssetClass::Land {
                    if h > f64::NEG_INFINITY {
                        if h >= 1.0 { scores[ui].push(min(3.0, pow(h, 1.2))); }
                        hurdles[ui].push(h);
                    }
                } else if h.is_finite() { hurdles[ui].push(h); }
            }
        }
        let mut pencil = JsMap::new();
        for k in BUILT_CLASSES { pencil.set(k, JsNum(0.0)); }
        let mut sh = s.econ.siteHurdle.take().unwrap_or_default();
        for (ui, use_) in BUILT_CLASSES.iter().enumerate() {
            let xs = &mut scores[ui];
            sort_num(xs);
            let at = if xs.is_empty() { 0 } else { (((xs.len() - 1) as f64) * (36.0 / 37.0)).floor() as usize };
            pencil.set(use_, JsNum(xs.get(at).copied().unwrap_or(0.0)));
            let hs = &mut hurdles[ui];
            sort_num(hs);
            if hs.len() >= 4 { sh.set(use_, JsNum(fixed(hs[(((hs.len() - 1) as f64) * (36.0 / 37.0)).floor() as usize], 4))); } else { sh.remove(use_); }
        }
        s.econ.sitePencil = Some(pencil);
        // (what its best site has usually paid, over the last ten years: what buyers hold today's against)
        let mut usual = s.econ.siteUsual.take().unwrap_or_default();
        for k in BUILT_CLASSES {
            let Some(now) = sh.get(k).map(|h| h.0).filter(|h| *h > 0.0).map(crate::fmath::log) else { continue };
            let was = usual.get(k).map_or(now, |v| v.0);
            usual.set(k, JsNum(was + (now - was) * 12.0 / super::tables::CREDIT_MEMORY_M));
        }
        s.econ.siteUsual = Some(usual);
        s.econ.siteHurdle = Some(sh);
    });
}

// ---------------------------------------------------------------- the land queue

const ECONOMIC_LIFE_YR: f64 = 55.0;
fn cond_grade(idx: f64) -> &'static str { for &(g, lo) in super::tables::COND_BANDS { if idx >= lo { return g; } } "obsolete" }
const LAND_QUEUE_SAMPLE: usize = 400;

/// Share a district's office commuter demand across its idle, accessible lots.
/// One car per occupied office job is an upper bound, not a guaranteed paying tenant.
/// Paving and upkeep remain annualized in PARK_COST_YR.
pub fn refresh_parking(s: &mut GameState) {
    let fill = super::lots::with_parcels(|parcels| {
        // each lot's office feet or its stalls by itself, shared out, and summed in the table's order
        let st: &GameState = s;
        let lots = super::lanes::each(parcels.len(), 256, |i| {
            let (id, r) = &parcels.0[i];
            let b = super::lots::Building::standing(st, r);
            if b.class != AssetClass::Land && !(b.area <= 0.0) { return (Some(b.use_rentable_sf("office")), None); }
            if super::mark::site_at_work(st, id) || st.groundLeases.as_ref().is_some_and(|g| g.get(id).is_some()) { return (None, None); }
            let (area, front, depth) = super::lots::ground_now(parcels, st, id, r);
            (None, Some(crate::land::value::parking_stalls(area, front.map_or(0.0, |v| v.0), depth.map_or(0.0, |v| v.0))))
        });
        let mut districts = std::collections::BTreeMap::<&str, (f64, f64)>::new();
        for ((_, r), (office, stalls)) in parcels.0.iter().zip(lots) {
            let sums = districts.entry(&r.district).or_default();
            if let Some(x) = office { sums.0 += x; }
            if let Some(x) = stalls { sums.1 += x; }
        }
        let total: f64 = districts.values().map(|v| v.0).sum();
        let occupied = s.econ.occupied.get("office").map_or(0.0, |v| max(0.0, min(total, v.0)));
        let per_job = super::tables::get(super::tables::SF_PER_JOB, "office").unwrap();
        let mut fill = JsMap::new();
        for (district, (office, stalls)) in districts {
            let jobs = if total > 0.0 { occupied * (office / total) / per_job } else { 0.0 };
            fill.set(district, JsNum(if stalls > 0.0 { min(1.0, jobs / stalls) } else { 0.0 }));
        }
        fill
    });
    s.econ.parkingFill = Some(fill);
}

/// value.ts refreshLandQueue (bbls: the parcel table's keys): the town's land that would build, by use, in order of
/// what a builder would pay for it, against what each use absorbs a year; and the market's land level.
pub fn refresh_land_queue(s: &mut GameState) {
    refresh_parking(s);
    let e = &mut s.econ;
    if let Some(mkt) = e.landMkt {
        let lb = e.landBelief.map_or(mkt.0, |v| v.0);
        let bm = 1.0 - crate::fmath::pow(0.6, 1.0 / 12.0);
        e.landBelief = Some(JsNum(lb + bm * (mkt.0 - lb)));
    }
    let hl = e.history.len() as f64;
    let l = min(60.0, hl - 1.0);
    // a town less than a year old has too short a record to go by: for the months it lacks it built, and let, what a town of its
    // stock does in an ordinary year, the pace its opening cranes were counted at (creation/pipeline_open.rs)
    let lacks = max(0.0, 12.0 - l);
    let li = l as usize;
    let abs_yr_of = |e: &Econ, use_: &str| -> f64 {
        let h = &e.history;
        let g = |m: &Option<JsMap<JsNum>>| m.as_ref().and_then(|x| x.get(use_)).map(|v| v.0);
        let (now, then) = (&h[h.len() - 1], &h[h.len() - 1 - li]);
        let (mut net, mut comp) = (0.0, 0.0);
        for x in &h[h.len() - li..] { net += g(&x.abs).unwrap_or(0.0); comp += g(&x.comp).unwrap_or(0.0); }
        let lost = comp - (g(&now.stock).unwrap_or(0.0) - g(&then.stock).unwrap_or(0.0));
        let wear = (g(&now.occupied).or_else(|| e.occupied.get(use_).map(|v| v.0)).unwrap_or(0.0) / ECONOMIC_LIFE_YR) * l / 12.0;
        let before = lacks / 12.0 * super::tables::get(super::tables::COMPLETION_SHARE, use_).unwrap() * e.stock.get(use_).map_or(0.0, |v| v.0);
        (max(0.0, net) + max(max(0.0, lost), wear) + before) * 12.0 / (l + lacks)
    };
    e.landQueuePrev = None; e.landQueueW = None;
    // the lots are priced with last month's queue in the market, and their schemes worked out without it. Only the market
    // reads the queue, so it comes off the econ once that is made (a new one is set below) and both read the one econ.
    let mk = super::land::market_kept(&s.econ);
    s.econ.landQueue = None;
    super::lots::with_parcels(|p| {
        let keys = super::lots::town_lots(p);
        let n = keys.len();
        let take = std::cmp::min(n, LAND_QUEUE_SAMPLE);
        let step = n as f64 / take as f64;
        let off = ((crate::jsnum::to_uint32(s.seed.0) ^ 0x9e3779b1) as f64) % max(1.0, step.floor());
        let mk_bare = super::land::market_kept(&s.econ).unwrap_or_else(|| panic!("land queue: the land market cannot be read here"));
        let mut rows: [Vec<(f64, f64)>; 4] = Default::default();
        let (mut mkt_sum, mut mkt_n) = (0.0, 0.0);
        // each lot of the sample by itself, shared out: its land price, and the scheme that would build on it. Summed in order.
        let (st, snap): (&GameState, _) = (&*s, std::cell::RefCell::new(super::lots::TownSnap::new(s, p)));
        let reads = super::lanes::read(st, &super::value::LandPx::new(&st.econ, mk.as_deref()), &|b: &str| super::lots::resolve_rec(p, st, &mut snap.borrow_mut(), b), take, 2, |lp, recs, j| {
            let ix = std::cmp::min(n - 1, ((j as f64) * step).floor() as usize + off as usize);
            let rec = recs(&keys[ix]).filter(|r| r.lotArea.0 > 0.0)?;
            let px = lp.psf(&rec);
            let sch = match super::land::residual_scheme(&rec, &st.econ, &mk_bare) { Ok(x) => x, Err(()) => panic!("land queue: a lot the land kernel will not take") };
            let row = sch.filter(|x| x.psf > 0.0).and_then(|sch| {
                let mut sf = sch.usable * rec.lotArea.0;
                let use_ = super::land::class_of(sch.use_);
                if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 {
                    let idx = super::stamps::street_cond_idx_at(st, &rec);
                    let grade = cond_grade(idx);
                    let as_is = super::value::income_value_as_is(&super::value::LandPx::new(&st.econ, Some(&mk_bare)), &rec, &st.econ, grade, Some(idx));
                    if sch.psf * rec.lotArea.0 <= as_is { return None; }
                    if rec.class.as_str() == use_ { sf -= rec.bldgArea.0; }
                }
                if sf > 0.0 { Some((sch.use_, (sch.psf, sf * step))) } else { None }
            });
            Some((px, row))
        });
        for (px, row) in reads.into_iter().flatten() {
            if px > 0.0 { mkt_sum += crate::fmath::log(px); mkt_n += 1.0; }
            if let Some((u, x)) = row { rows[u].push(x); }
        }
        let mut q = JsMap::new();
        for (ui, use_) in BUILT_CLASSES.iter().enumerate() {
            let abs_yr = abs_yr_of(&s.econ, use_);
            let xs = &mut rows[ui];
            xs.sort_by(|a, b| { let d = b.0 - a.0; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
            let (mut psf, mut ahead) = (Vec::new(), Vec::new());
            let mut cum = 0.0;
            let every = std::cmp::max(1, (xs.len() as f64 / 48.0).ceil() as usize);
            for (i, x) in xs.iter().enumerate() { if i % every == 0 { psf.push(JsNum(fixed(x.0, 2))); ahead.push(JsNum(crate::jsnum::round(cum))); } cum += x.1; }
            let r = s.econ.capRate.get(use_).map_or(f64::NAN, |v| v.0) / 100.0;
            q.set(use_, EconLandQueueEntry { psf, ahead, total: JsNum(crate::jsnum::round(cum)), absYr: JsNum(crate::jsnum::round(abs_yr)), r: JsNum(r) });
        }
        s.econ.landQueue = Some(q);
        if mkt_n > 0.0 {
            let m = crate::fmath::exp(mkt_sum / mkt_n);
            s.econ.landMkt = Some(JsNum(m));
            if s.econ.landBelief.is_none() { s.econ.landBelief = Some(JsNum(m)); }
        }
    });
}

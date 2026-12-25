//! THE OPENING ECONOMY (market.ts initEcon and its pieces; regime.ts simulateHistory, openingLabour;
//! value.ts devPencils; citygen specialty.mjs townLQ).
use crate::fmath::{cos, exp, log, pow, tanh};
use crate::jsnum::{fixed, max, min, round, to_int32};
use crate::month::appr::BUILT_CLASSES;
use crate::month::market::clamp;
use crate::month::tables::{self as T, get};
use crate::rng::{init_streams, mulberry32_step};
use crate::state::types::{AssetClass, Econ, GameState, ParcelRecord};
use crate::state::{JsMap, JsNum};
use serde_json::Value;

fn tab(t: &[(&str, f64)], k: &str) -> f64 { get(t, k).unwrap_or(f64::NAN) }
fn gm(m: &JsMap<JsNum>, k: &str) -> Option<f64> { m.get(k).map(|v| v.0) }
fn om(m: &Option<JsMap<JsNum>>, k: &str) -> Option<f64> { m.as_ref().and_then(|m| m.get(k)).map(|v| v.0) }
fn setm(m: &mut JsMap<JsNum>, k: &str, v: f64) { m.set(k, JsNum(v)); }
fn per_class(f: impl Fn(&str) -> f64) -> JsMap<JsNum> { let mut m = JsMap::new(); for k in BUILT_CLASSES { setm(&mut m, k, f(k)); } m }
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
/// rng.ts initStreams as the state's JSON holds it (in its own key order).
pub fn streams_text(seed: f64) -> String {
    let parts: Vec<String> = init_streams(seed).iter().map(|(k, v)| format!("{}:{}", Value::from(k.to_string()), num(*v))).collect();
    format!("{{{}}}", parts.join(","))
}
/// A number as JSON text.
pub fn num(x: f64) -> String { serde_json::to_string(&x).unwrap() }
/// An object as JSON text, its keys in the order given (serde_json's Map would sort them, and a JsMap read from it
/// would iterate in that order, not JavaScript's).
pub fn obj(pairs: &[(&str, String)]) -> String {
    let parts: Vec<String> = pairs.iter().map(|(k, v)| format!("{}:{v}", Value::from(*k))).collect();
    format!("{{{}}}", parts.join(","))
}
fn text<V: serde::Serialize>(v: &V) -> String { serde_json::to_string(v).expect("serialize") }

// ── the opening's pieces ────────────────────────────────────────────────

/// The year a game opens in, its unemployment and its natural rate (opening.ts openingLabour).
pub struct Open { pub year: f64, pub u: f64, pub u_star: f64 }
const OPENING_RECORD: [(f64, f64, f64); 35] = [
    (1990.0, 5.6, 5.73), (1991.0, 6.9, 5.67), (1992.0, 7.5, 5.60), (1993.0, 6.9, 5.52), (1994.0, 6.1, 5.44), (1995.0, 5.6, 5.37),
    (1996.0, 5.4, 5.29), (1997.0, 4.9, 5.23), (1998.0, 4.5, 5.18), (1999.0, 4.2, 5.14), (2000.0, 4.0, 5.11), (2001.0, 4.7, 5.08),
    (2002.0, 5.8, 5.06), (2003.0, 6.0, 5.05), (2004.0, 5.5, 5.04), (2005.0, 5.1, 5.04), (2006.0, 4.6, 5.04), (2007.0, 4.6, 5.05),
    (2008.0, 5.8, 5.05), (2009.0, 9.3, 5.04), (2010.0, 9.6, 5.03), (2011.0, 8.9, 5.00), (2012.0, 8.1, 4.94), (2013.0, 7.4, 4.88),
    (2014.0, 6.2, 4.80), (2015.0, 5.3, 4.71), (2016.0, 4.9, 4.64), (2017.0, 4.4, 4.57), (2018.0, 3.9, 4.51), (2019.0, 3.7, 4.48),
    (2020.0, 8.1, 4.46), (2021.0, 5.4, 4.45), (2022.0, 3.7, 4.44), (2023.0, 3.6, 4.43), (2024.0, 4.0, 4.42),
];
pub fn opening_labour(seed: f64) -> Open {
    let mut h: u32 = 2166136261u32 ^ (to_int32(seed) as u32);
    for c in "opening-year".bytes() { h ^= c as u32; h = h.wrapping_mul(16777619); }
    h ^= h >> 16; h = h.wrapping_mul(0x85ebca6b); h ^= h >> 13; h = h.wrapping_mul(0xc2b2ae35); h ^= h >> 16;
    let (year, u, us) = OPENING_RECORD[(h as usize) % OPENING_RECORD.len()];
    Open { year, u: u / 100.0, u_star: us / 100.0 }
}

/// market.ts citySize: the jobs and people the floors hold.
pub fn city_size(stock: &JsMap<JsNum>, u_open: f64) -> (f64, f64) {
    let mut jobs = 0.0;
    for k in BUILT_CLASSES {
        let per = tab(T::SF_PER_JOB, k);
        if per > 0.0 { jobs += gm(stock, k).unwrap_or(0.0) / per; }
    }
    jobs /= 1.0 - T::OFF_FLOOR_SHARE_NAT;
    jobs = max(2_000.0, round(jobs));
    let pop0 = round(jobs / (1.0 - u_open) / T::PARTICIPATION);
    (jobs, pop0)
}
/// market.ts regionSize: (jobs0, pop0), the region the town is a share of.
pub fn region_size(stock: &JsMap<JsNum>, parcels: Option<&JsMap<ParcelRecord>>, u_open: f64) -> (f64, f64) {
    let own = city_size(stock, u_open);
    let share = parcels.and_then(|p| p.0.first()).map_or(0.0, |(_, r)| r.regionShare.map_or(0.0, |v| v.0));
    if !(share > 0.0) { return own; }
    let residents = gm(stock, "multifamily").unwrap_or(0.0) * (1.0 - tab(T::OPENING_VAC, "multifamily")) / T::SF_PER_HOME * T::PEOPLE_PER_HOME;
    let pop0 = max(own.1, round(residents / share));
    (round(pop0 * T::PARTICIPATION * (1.0 - u_open)), pop0)
}
/// market.ts cityFloorIntensity: the town's floor-area ratio.
pub fn city_floor_intensity(parcels: &JsMap<ParcelRecord>) -> f64 {
    let (mut lot, mut bldg) = (0.0, 0.0);
    for (_, r) in parcels.0.iter() {
        lot += if truthy(r.lotArea.0) { r.lotArea.0 } else { 0.0 };
        if r.class == AssetClass::Land || !(r.floors.0 > 0.0) || !(r.bldgArea.0 > 0.0) { continue; }
        bldg += r.bldgArea.0;
    }
    if lot > 0.0 { bldg / lot } else { 0.0 }
}
/// market.ts densityPriceScales: (intensity, wage, rent, cost, land).
pub struct Dens { pub intensity: f64, pub wage: f64, pub rent: f64, pub cost: f64, pub land: f64 }
pub fn density_price_scales(city_far: f64) -> Dens {
    let intensity = clamp(city_far / T::REF_CITY_FAR, 0.15, 6.0);
    let wage = pow(intensity, T::DENSITY_WAGE_ELAST);
    let rent = pow(intensity, T::DENSITY_RENT_ELAST);
    let cost = wage;
    let land = pow(rent / pow(cost, 0.35), 1.15);
    Dens { intensity, wage, rent, cost, land }
}
/// market.ts openingTobinQ.
pub fn opening_tobin_q(parcels: Option<&JsMap<ParcelRecord>>) -> f64 {
    let Some(p) = parcels else { return 1.0 };
    let (mut lot, mut vac) = (0.0, 0.0);
    for (_, r) in p.0.iter() {
        let a = if truthy(r.lotArea.0) { r.lotArea.0 } else { 0.0 };
        lot += a;
        if r.class == AssetClass::Land { vac += a; }
    }
    let share = if lot > 0.0 { vac / lot } else { T::Q_V0 };
    let v = max(0.01, share);
    exp(T::Q_ELAST * log(T::Q_V0 / v))
}
/// `mulberry32Step(((seed ^ k) >>> 0) || alt).value`
fn hashed_draw(seed: f64, k: i32, alt: f64) -> f64 {
    let st = (to_int32(seed) ^ k) as u32 as f64;
    mulberry32_step(if st == 0.0 { alt } else { st }).1
}
/// market.ts openingPriceLevel.
pub fn opening_price_level(seed: f64) -> f64 {
    let u1 = max(1e-6, hashed_draw(seed, 0x6a09e667, 13.0));
    let u2 = hashed_draw(seed, to_int32(0x6a09e667u32 as f64 * 7.0 + 0x9e37 as f64), 17.0);
    0.45 * exp(0.35 * (-2.0 * log(u1)).sqrt() * cos(2.0 * std::f64::consts::PI * u2))
}

/// citygen specialty.mjs hash: a string to (0, 1).
fn spec_hash(s: &str) -> f64 {
    let mut x: i32 = 2166136261u32 as i32;
    for c in s.encode_utf16() { x ^= c as i32; x = x.wrapping_mul(16777619); }
    x ^= ((x as u32) >> 13) as i32; x = x.wrapping_mul(0x5bd1e995); x ^= ((x as u32) >> 15) as i32;
    ((x as u32) as f64 + 0.5) / 4294967297.0
}
fn spec_normal(key: &str) -> f64 { (-2.0 * log(spec_hash(&format!("{key}|a")))).sqrt() * cos(2.0 * std::f64::consts::PI * spec_hash(&format!("{key}|b"))) }
/// citygen specialty.mjs townLQ: each traded industry's location quotient, keyed by id.
pub fn town_lq(seed: f64, sd: f64) -> Vec<(&'static str, f64)> {
    let mut out: Vec<(&'static str, f64)> = Vec::new();
    if !(sd > 0.0) { return out; }
    let (mut nat, mut town) = (0.0, 0.0);
    let s = crate::fmt::number_to_string(to_int32(seed) as u32 as f64);
    for (id, jobs) in T::TRADED_JOBS {
        let lq = exp(sd * spec_normal(&format!("lq:{s}:{id}")) - (sd * sd) / 2.0);
        out.push((id, lq));
        nat += jobs; town += jobs * lq;
    }
    let k = if town > 0.0 { nat / town } else { 1.0 };
    for v in out.iter_mut() { v.1 = fixed(v.1 * k, 4); }
    out
}

// ── the pre-history (regime.ts) ─────────────────────────────────────────

fn rrng(seed: f64, step: usize) -> f64 {
    let mut st = (to_int32(seed) ^ (0x9e3779b9u32 as i32)) as f64;
    for _ in 0..=step { st = mulberry32_step(st).0; }
    mulberry32_step(st).1
}
fn vac_mult_of(u_trail: f64) -> f64 { max(0.65, min(1.8, 0.835 + 15.0 * (u_trail - 0.0475))) }
pub(crate) fn rent_mult_of(vac_mult: f64) -> f64 { 1.09 - 0.55 * (vac_mult - 0.835) }
/// regime.ts nationPhase.
fn nation_phase(n: &crate::state::types::EconNat) -> &'static str {
    if n.recM.map_or(0.0, |v| v.0) > 0.0 { return if n.uPeak.map_or(0.0, |v| v.0) >= 0.12 { "depression" } else { "recession" }; }
    let e = n.expM.map_or(0.0, |v| v.0);
    if e < 24.0 { return "recovery"; }
    if e > 96.0 && n.unemp.0 < 0.048 { return "peak"; }
    "expansion"
}
/// regime.ts shortIndexFor.
pub fn short_index_for(policy: f64, credit_idx: f64) -> f64 { fixed(max(0.05, policy + 0.15 + 0.75 * max(0.0, 1.0 - credit_idx)), 2) }
const PRE_VAC_KEEP: usize = 72;

/// regime.ts simulateHistory: the nation's decades before the opening, run on a scratch economy.
fn simulate_history(econ: &mut Econ, seed: f64, shell: &GameState) {
    let mut k = 0usize;
    let mut d = |lo: f64, hi: f64| { let r = rrng(seed, k); k += 1; lo + r * (hi - lo) };
    let anchor = d(0.004, 0.032);
    let cred = 0.95 - 0.50 * pow(d(0.0, 1.0), 3.0);
    let months = round(d(240.0, 720.0));
    let burn_seed = (to_int32(seed) ^ 0x6a09e667) as u32 as f64;
    let u_star = econ.uStar.map(|v| v.0);
    // { ...econ, nat, creditIdx, phase, unemployment, indexRate }
    let mut sc = econ.clone();
    let mut nat = vec![("infl", num(0.02)), ("inflExp", num(0.02)), ("inflSm", num(0.02)), ("unemp", num(u_star.unwrap_or(0.048)))];
    if let Some(u) = u_star { nat.push(("uStar", num(u))); }
    nat.extend([("policy", num(fixed(100.0 * (anchor + 0.02), 2))), ("neutralReal", num(anchor)), ("neutralAnchor", num(anchor)),
        ("inflTarget", num(0.02)), ("credibility", num(cred)), ("shockM", num(0.0)), ("shockSev", num(0.0)), ("recM", num(0.0)),
        ("expM", num(60.0)), ("deep", "false".into()), ("pressureM", num(0.0))]);
    sc.nat = Some(serde_json::from_str(&obj(&nat)).expect("nat"));
    sc.creditIdx = JsNum(1.0);
    sc.phase = serde_json::from_str("\"expansion\"").unwrap();
    sc.unemployment = Some(JsNum(u_star.unwrap_or(0.048)));
    sc.indexRate = JsNum(fixed(100.0 * (anchor + 0.02) + 1.0, 2));
    // the scratch state: { econ, seed, month, streams, rng, news } (the shell's other fields are the opening's, which
    // the nation's month and the credit step do not read)
    let mut s = shell.clone();
    s.econ = sc;
    s.seed = JsNum(burn_seed);
    s.month = JsNum(-months);
    s.streams = Some(serde_json::from_str(&streams_text(burn_seed)).expect("streams"));
    s.rng = s.streams.as_ref().unwrap().get("econ").copied().unwrap();
    s.news = Vec::new();
    s.lenders = None;
    let mut u_hist: Vec<f64> = Vec::new();
    let mut m = -months;
    while m < 0.0 {
        s.month = JsNum(m);
        s.econ.unemployment = Some(s.econ.nat.as_ref().unwrap().unemp);
        crate::month::nation::tick_nation(&mut s);
        crate::month::dealview::tick_risk_ask(&mut s.econ);
        let ph = nation_phase(s.econ.nat.as_ref().unwrap());
        s.econ.phase = serde_json::from_str(&Value::from(ph).to_string()).unwrap();
        crate::month::market::step_credit(&mut s);
        u_hist.push(s.econ.nat.as_ref().unwrap().unemp.0);
        s.news.clear();
        m += 1.0;
    }
    let sc = s.econ;
    let n = sc.nat.clone().unwrap();
    econ.unemployment = Some(n.unemp);
    econ.phase = sc.phase;
    econ.creditIdx = JsNum(fixed(sc.creditIdx.0, 3));
    econ.indexRate = sc.indexRate;
    econ.shortIndex = Some(JsNum(short_index_for(n.policy.0, econ.creditIdx.0)));
    econ.rateRegime = sc.rateRegime;
    econ.rateEma = Some(econ.indexRate);
    // the opening's rents and prices last for decades, so they are struck for a usual year; what bonds ask past one comes in
    // from the first month (dealview.rs tick_risk_ask)
    econ.riskAsk = Some(JsNum(0.0));
    econ.bondsUsual = sc.bondsUsual;
    econ.nat = Some(n);
    let mean = |w: &[f64]| w.iter().fold(0.0, |a, x| a + x) / max(1.0, w.len() as f64);
    let tail = &u_hist[u_hist.len().saturating_sub(36)..];
    let u_trail = mean(tail);
    let mut pre = Vec::new();
    let mut end = std::cmp::max(1, (u_hist.len() as i64 - PRE_VAC_KEEP as i64 + 1).max(1) as usize);
    while end <= u_hist.len() {
        let w = &u_hist[end.saturating_sub(36)..end];
        pre.push(JsNum(fixed(vac_mult_of(mean(w)), 4)));
        end += 1;
    }
    econ.preVacMult = Some(pre);
    let vac_mult = vac_mult_of(u_trail);
    let keys: Vec<String> = econ.cityVac.keys().map(String::from).collect();
    for cls in keys {
        let _ = d(0.88, 1.12);
        let lr = get(T::OPENING_VAC, &cls).unwrap_or(0.11);
        setm(&mut econ.cityVac, &cls, lr * vac_mult);
    }
    let rent_mult = rent_mult_of(vac_mult);
    let keys: Vec<String> = econ.rentIdx.keys().map(String::from).collect();
    for cls in keys {
        let r = gm(&econ.rentIdx, &cls).unwrap_or(f64::NAN);
        let v = fixed(r * rent_mult * d(0.95, 1.05), 2);
        setm(&mut econ.rentIdx, &cls, v);
    }
    econ.effRentIdx = Some(econ.rentIdx.clone());
}

// ── what a new building pencils to (value.ts devPencils, "ordinary", no lease-up) ──

fn developer_optimism(e: &Econ, k: &str) -> f64 {
    let momentum = clamp(gm(&e.rentIdx, k).unwrap_or(0.0) / max(1.0, om(&e.rentExp, k).unwrap_or(1.0)) - 1.0, -0.30, 0.30);
    let cap = if momentum >= 0.0 { 0.45 } else { 0.28 };
    cap * tanh(2.4 * momentum / cap)
}
/// market.ts forwardVacancy, no view, no lot of the asker's own.
fn forward_vacancy(e: &Econ, k: &str, extra_sf: f64, months_ahead: f64) -> f64 {
    let vac_now = gm(&e.cityVac, k).unwrap_or_else(|| tab(T::OPENING_VAC, k));
    let stock = gm(&e.stock, k).unwrap_or(0.0);
    if !truthy(stock) { return vac_now; }
    let stk_now = max(1.0, stock);
    let filed = max(0.0, om(&e.filed, k).unwrap_or(0.0)) * om(&e.planRho, k).unwrap_or(1.0);
    let pipe = max(0.0, gm(&e.pipeline, k).unwrap_or(0.0)) + filed + max(0.0, extra_sf);
    let occ_now = stk_now * (1.0 - vac_now);
    let trend = om(&e.classDrvTrend, k).unwrap_or(0.0) * months_ahead * occ_now;
    clamp((stk_now + pipe - occ_now - trend) / (stk_now + pipe), 0.0, 1.0)
}
fn loc_spread(k: &str) -> (f64, f64, f64) {
    use crate::land::value::LOC_SPREAD as L;
    match k { "office" => L[0], "retail" => L[1], "multifamily" => L[2], _ => L[3] }
}
/// value.ts devPencils(e, k, false, "ordinary"), before its cap of 3: the opening solve reads it back, and a town with
/// little vacant land has a target past the cap (2.5% vacant asks for q = 3.34; the cap reads as 2.498).
fn dev_pencils_uncapped(e: &Econ, k: &str) -> f64 {
    let pivot = om(&e.locIdxMeanBy, k).or(e.locIdxMean.map(|v| v.0)).unwrap_or(0.62);
    let (sexp, smax, smin) = loc_spread(k);
    let loc_mult = min(smax, max(smin, pow(pivot / max(0.01, pivot), sexp)));
    let rent = om(&e.effRentIdx, k).or(gm(&e.rentIdx, k)).unwrap_or(0.0) * loc_mult * (1.0 + developer_optimism(e, k));
    if !(rent > 0.0) { return 0.0; }
    let own_sf = crate::month::supply::rentable_from_spec(45_000.0, 3.0);
    let bm = get(T::BUILD_MONTHS, k).unwrap();
    let fwd = forward_vacancy(e, k, own_sf, tab(T::PLAN_LEAD_M, k) + round(bm[0] + (bm[1] - bm[0]) * (3.0 - 1.0) / 20.0));
    let f = crate::month::econ::between_tenants_sf(1.0, k, e);
    let occ = 1.0 - max(fwd, f / (1.0 + f));
    let opex = crate::month::value::opex_psf(k, e) * pow(loc_mult, T::OPEX_LOC_ELASTICITY);
    let recov = get(T::RECOVERY_RATE, k).unwrap_or(0.0);
    let egi = rent * occ + opex * recov * occ;
    let noi_psf = egi - opex - egi * T::MGMT_FEE;
    if !(noi_psf > 0.0) { return 0.0; }
    let cost_psf = tab(T::HARD_COST_PSF, k) * crate::land::value::construction_type_mult(type_index(k), 3.0) * e.costIdx.0 * (1.0 + T::SOFT_COST) * (1.0 + T::CONTINGENCY);
    let yoc = noi_psf * own_sf / 45_000.0 / max(1.0, cost_psf);
    let tax_load = crate::month::value::tax_rate(e) * (1.0 - if k == "multifamily" { 0.0 } else { get(T::RECOVERY_RATE, k).unwrap_or(0.0) });
    let exit_cap = gm(&e.capRate, k).unwrap_or_else(|| tab(T::CAP_BASE, k)) / 100.0 + tax_load;
    let required = exit_cap * (1.0 + crate::land::value::DEV_MARGIN);
    let ratio = yoc / max(1e-6, required);
    pow(max(0.0, ratio), 1.2)
}
fn type_index(k: &str) -> usize { match k { "office" => 0, "retail" => 1, "multifamily" => 2, _ => 3 } }

/// initEcon's opening rents: each class's rent solved so a new ordinary building's q is the town's (openingTobinQ).
pub fn tobin_solve(e: &mut Econ, target: f64) {
    for k in BUILT_CLASSES {
        let q_at = |e: &mut Econ| -> f64 {
            let r = gm(&e.rentIdx, k).unwrap_or(f64::NAN);
            if e.effRentIdx.is_none() { e.effRentIdx = Some(e.rentIdx.clone()); }
            setm(e.effRentIdx.as_mut().unwrap(), k, r);
            if e.rentExp.is_none() { e.rentExp = Some(e.rentIdx.clone()); }
            setm(e.rentExp.as_mut().unwrap(), k, r);
            let a = dev_pencils_uncapped(e, k);
            if a > 0.0 { pow(a, 1.0 / 1.2) } else { 0.0 }
        };
        let mut q = q_at(e);
        if !(q > 0.0) { continue; }
        let mut it = 0;
        while it < 8 && log(q / target).abs() > 0.005 {
            let r0 = gm(&e.rentIdx, k).unwrap_or(f64::NAN);
            setm(&mut e.rentIdx, k, r0 * 1.05);
            let q1 = q_at(e);
            let slope = log(max(1e-6, q1) / q) / log(1.05);
            setm(&mut e.rentIdx, k, r0 * exp(clamp(log(target / q) / max(0.3, slope), -1.5, 1.5)));
            q = q_at(e);
            if !(q > 0.0) { setm(&mut e.rentIdx, k, r0); break; }
            it += 1;
        }
    }
}

// ── initEcon ────────────────────────────────────────────────────────────

/// initEcon's literal, before anything is drawn: the economy the state is first written with (JSON text).
pub fn econ_literal(city: &JsMap<JsNum>, dens: &Dens) -> String {
    let z = || text(&per_class(|_| 0.0));
    let ov = |k: &str| tab(T::OPENING_VAC, k);
    let cohorts = obj(&BUILT_CLASSES.iter().map(|k| (*k, "[]".to_string())).collect::<Vec<_>>());
    obj(&[
        ("indexRate", num(5.4)), ("phase", "\"expansion\"".into()), ("phaseMLeft", num(0.0)), ("rumoredPhase", "null".into()),
        ("cycleDev", num(0.1)), ("landIdx", num(dens.land)),
        ("capRate", text(&per_class(|k| tab(T::CAP_BASE, k)))),
        ("rentIdx", text(&per_class(|k| tab(T::RENT_BASE, k) * dens.rent))),
        ("costIdx", num(dens.cost)), ("sectorMom", z()), ("pipeline", z()), ("starts", z()), ("creditIdx", num(1.0)), ("employIdx", num(1.0)),
        ("stock", text(city)), ("baseStock", text(city)),
        ("occupied", text(&per_class(|k| gm(city, k).unwrap_or(f64::NAN) * (1.0 - ov(k))))),
        ("cityVac", text(&per_class(ov))), ("absorb12", z()), ("deliveryQueue", "[]".into()), ("cohorts", cohorts),
        ("completions12", z()), ("history", "[]".into()),
    ])
}

/// market.ts initEcon on a state whose economy is still its literal (econ_literal): fills it in. `shell` is the
/// state's JSON, for the pre-history's scratch state.
pub fn init_econ(s: &mut GameState, parcels: Option<&JsMap<ParcelRecord>>) {
    let shell = s.clone();
    let seed = s.seed.0;
    let city = s.econ.stock.clone();
    let open = opening_labour(seed);
    let (jobs0, pop0) = region_size(&city, parcels, open.u_star);
    let dens = density_price_scales(parcels.map_or(T::REF_CITY_FAR, city_floor_intensity));
    let draw = crate::month::nation::draw(s, "econ");
    let e = &mut s.econ;
    e.phaseMLeft = JsNum(round(12.0 + 30.0 * draw));
    if let Some(p) = parcels {
        let (mut w_sum, mut d_sum, mut v_sum) = (0.0, 0.0, 0.0);
        let mut w_by: Vec<(String, f64)> = Vec::new();
        let mut d_by: Vec<(String, f64)> = Vec::new();
        let add = |v: &mut Vec<(String, f64)>, k: &str, x: f64| match v.iter_mut().find(|(c, _)| c == k) { Some(e) => e.1 += x, None => v.push((k.to_string(), x)) };
        let mut land_idx: Vec<f64> = Vec::new();
        for (_, r) in p.0.iter() {
            if r.class == AssetClass::Land && r.lotArea.0 > 1500.0 { land_idx.push(pow(max(0.0, r.demandScore.0) / 100.0, 1.0 / 1.05)); }
            if r.class == AssetClass::Land || !truthy(r.bldgArea.0) { continue; }
            let idx = pow(max(0.0, r.demandScore.0) / 100.0, 1.0 / 1.05);
            let yb = if truthy(r.yearBuilt.0) { r.yearBuilt.0 } else { 1960.0 };
            let vin = min(1.7, max(0.5, 0.5 + max(0.0, 2000.0 - yb) / 80.0));
            w_sum += r.bldgArea.0; d_sum += r.bldgArea.0 * idx; v_sum += r.bldgArea.0 * vin;
            add(&mut w_by, r.class.as_str(), r.bldgArea.0);
            add(&mut d_by, r.class.as_str(), r.bldgArea.0 * idx);
        }
        let mean = if w_sum > 0.0 { fixed(d_sum / w_sum, 4) } else { 0.62 };
        e.locIdxMean = Some(JsNum(mean));
        e.vintageMean = Some(JsNum(if w_sum > 0.0 { fixed(v_sum / w_sum, 4) } else { 1.0 }));
        land_idx.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        e.locIdxDevP90 = Some(JsNum(if land_idx.is_empty() { mean } else { fixed(land_idx[(0.90 * (land_idx.len() - 1) as f64).floor() as usize], 4) }));
        let at = |v: &Vec<(String, f64)>, k: &str| v.iter().find(|(c, _)| c == k).map(|x| x.1);
        e.locIdxMeanBy = Some(per_class(|k| if at(&w_by, k).unwrap_or(0.0) > 0.0 { fixed(at(&d_by, k).unwrap_or(f64::NAN) / at(&w_by, k).unwrap(), 4) } else { mean }));
    } else {
        e.locIdxMean = Some(JsNum(0.62));
        e.vintageMean = Some(JsNum(1.0));
    }
    let ov = |k: &str| tab(T::OPENING_VAC, k);
    e.pool = Some(per_class(|k| gm(&e.stock, k).unwrap_or(f64::NAN) * (1.0 - ov(k))));
    e.inflExp = Some(JsNum(0.02));
    e.slackEma = Some(JsNum(0.0));
    e.buildEma = Some(JsNum(0.02));
    e.crewUtil = Some(JsNum(1.0));
    e.crewIdx = Some(JsNum(1.0));
    e.rentExp = Some(e.rentIdx.clone());
    e.rentExpCpi = Some(JsNum(1.0));
    e.jobs0 = Some(JsNum(jobs0)); e.pop0 = Some(JsNum(pop0));
    // a lot is worth what builders and bidders would pay for it from the first day: the map generator's own number weighs nothing
    e.landSeedW = Some(JsNum(0.0));
    if let Some((_, p)) = parcels.and_then(|p| p.0.first()) {
        if let Some(sd) = p.specSd.filter(|v| truthy(v.0)) {
            let lq = town_lq(p.specSeed.map_or(0.0, |v| v.0), sd.0);
            e.townLQ = Some(T::INDUSTRY_IDS.iter().map(|id| JsNum(lq.iter().find(|(x, _)| x == id).map_or(1.0, |v| v.1))).collect());
        }
    }
    e.population = Some(JsNum(pop0)); e.jobs = Some(JsNum(jobs0)); e.unemployment = Some(JsNum(open.u_star));
    e.openYear = Some(JsNum(open.year)); e.uStar = Some(JsNum(open.u_star));
    e.wageIdx = Some(JsNum(dens.wage)); e.outputIdx = Some(JsNum(dens.wage)); e.cpi = Some(JsNum(1.0));
    e.wage0 = Some(JsNum(dens.wage));
    e.industComp = Some(JsNum(1.0));
    e.cityIntensity = Some(JsNum(dens.intensity));
    e.cityIntensity0 = Some(JsNum(dens.intensity));
    e.builtSf0 = Some(JsNum(BUILT_CLASSES.iter().fold(0.0, |a, k| a + gm(&e.stock, k).unwrap_or(0.0))));
    e.nat = Some(serde_json::from_str(&obj(&[("infl", num(0.021)), ("inflExp", num(0.02)), ("unemp", num(open.u_star)), ("uStar", num(open.u_star)),
        ("policy", num(4.2)), ("neutralReal", num(0.019)), ("shockM", num(0.0)), ("shockSev", num(0.0)), ("credibility", num(0.8)),
        ("recM", num(0.0)), ("expM", num(0.0)), ("deep", "false".into()), ("pressureM", num(0.0))])).unwrap());
    e.concIdx = Some(per_class(|_| 0.0));
    e.pkgDeepM = Some(per_class(|_| 0.0));
    e.effRentIdx = Some(e.rentIdx.clone());
    simulate_history(e, seed, &shell);
    {
        let n = e.nat.as_ref().unwrap();
        let ph = e.phase.as_str();
        let nm = get(T::PHASE_NEXT_M, ph).unwrap();
        let (lo, hi) = (nm[0], nm[1]);
        let u = hashed_draw(seed, 0x3c6ef372, 1.0);
        let rec_m = n.recM.map_or(0.0, |v| v.0);
        e.phaseMLeft = JsNum(if (ph == "recession" || ph == "depression") && rec_m > 0.0 { max(3.0, 12.0 - rec_m) } else { max(3.0, round(u * (lo + (hi - lo) * 0.5))) });
    }
    let p = opening_price_level(seed);
    for k in BUILT_CLASSES { let v = gm(&e.rentIdx, k).unwrap_or(f64::NAN) * p; setm(&mut e.rentIdx, k, v); }
    e.costIdx = JsNum(e.costIdx.0 * p);
    e.wageIdx = Some(JsNum(e.wageIdx.map_or(1.0, |v| v.0) * p));
    e.outputIdx = Some(JsNum(e.outputIdx.map_or(1.0, |v| v.0) * p));
    e.wage0 = Some(JsNum(e.wage0.map_or(1.0, |v| v.0) * p));
    tobin_solve(e, opening_tobin_q(parcels));
    {
        e.priceLevel = Some(JsNum(p));
        for k in BUILT_CLASSES { let v = fixed(gm(&e.rentIdx, k).unwrap_or(f64::NAN), 4); setm(&mut e.rentIdx, k, v); }
        let shelter_gap = gm(&e.rentIdx, "multifamily").unwrap_or(f64::NAN) / max(1e-6, tab(T::RENT_BASE, "multifamily") * p) - 1.0;
        let services_gap = e.wage0.map_or(f64::NAN, |v| v.0) / max(1e-6, p) - 1.0;
        e.col0 = Some(JsNum(fixed(1.0 + 0.33 * shelter_gap + 0.25 * services_gap, 4)));
    }
    for k in BUILT_CLASSES {
        setm(e.concIdx.as_mut().unwrap(), k, 0.0);
        let v = fixed(gm(&e.rentIdx, k).unwrap_or(f64::NAN), 4);
        setm(e.effRentIdx.as_mut().unwrap(), k, v);
    }
    {
        let rent_level = om(&e.effRentIdx, "office").or(gm(&e.rentIdx, "office")).unwrap_or(f64::NAN) / tab(T::RENT_BASE, "office");
        let cost_level = max(0.35 * e.priceLevel.map_or(1.0, |v| v.0), e.costIdx.0);
        e.landIdx = JsNum(clamp(pow(rent_level / cost_level, 1.15), 0.05, 80.0));
    }
    for k in BUILT_CLASSES {
        let vac = gm(&e.cityVac, k).unwrap_or_else(|| ov(k));
        let occ = gm(&e.stock, k).unwrap_or(f64::NAN) * (1.0 - vac);
        setm(&mut e.occupied, k, occ);
        setm(e.pool.as_mut().unwrap(), k, occ);
    }
    e.rentExp = Some(e.rentIdx.clone());
    e.rentExpCpi = Some(JsNum(1.0));
    let conc = e.concIdx.clone().unwrap();
    e.effRentIdx = Some(e.rentIdx.clone());
    for k in BUILT_CLASSES {
        let v = fixed(gm(&e.rentIdx, k).unwrap_or(f64::NAN) * (1.0 - T::CONC_DEPTH * gm(&conc, k).unwrap_or(f64::NAN)), 4);
        setm(e.effRentIdx.as_mut().unwrap(), k, v);
    }
    e.rentAnchor = Some(e.rentIdx.clone());
    e.effAnchor = e.effRentIdx.clone();
    e.costAnchorReal = Some(JsNum(e.costIdx.0 / max(0.35, e.cpi.map_or(1.0, |v| v.0))));
    e.inPlaceReal = e.effRentIdx.clone();
    crate::month::econ::record_history(e, 0.0, None, None);
}

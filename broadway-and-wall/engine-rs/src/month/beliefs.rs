//! beliefs.ts: what each firm (and the street) believes about each class's
//! rent, read off the lagged survey, its own broker's comps and its own
//! book, each weighted by its credibility (credibility.ts). `tickBeliefs`.
use crate::fmath;
use crate::fmt::number_to_string;
use crate::jsnum::{max, min, round};
use crate::state::types::{AgentBelief, ClassBelief, EconHistoryPoint, GameState, GameStateCredK, GameStateCredKCEntry, ParcelRecord};
use crate::state::{JsMap, JsNum, Nullable};
use super::appr::BUILT_CLASSES;
use super::lots;
use super::rent;
use super::tables as T;

fn or(x: Option<&JsNum>, d: f64) -> f64 { match x { Some(v) if !v.0.is_nan() => v.0, _ => d } }
fn clamp(x: f64, a: f64, b: f64) -> f64 { max(a, min(b, x)) }
/// A number in a template string, as the state's JSON gives it to JavaScript (a null prints "null").
fn js_str(x: f64) -> String { if x.is_nan() { "null".into() } else { number_to_string(x) } }

use super::demand::hash01;
/// broker.ts brokerIdFor: the house broker a parcel lists with.
pub fn broker_id_for(s: &GameState, bbl: &str) -> String { format!("b{}", broker_ix(s, bbl)) }
thread_local! {
    /// brokerIdFor is a pure function of (seed, parcel), read millions of times a month: each parcel's answer is
    /// kept here. The seed is part of the key, so a different game never reads another's (CPU_USE_REPORT.md).
    static BROKER_OF: std::cell::RefCell<(u64, crate::fxhash::FxMap<String, u8>)> = Default::default();
}
/// brokerIdFor's number: the house broker a parcel lists with is "b" and this (0, 1 or 2).
pub fn broker_ix(s: &GameState, bbl: &str) -> u8 {
    BROKER_OF.with(|c| {
        let mut c = c.borrow_mut();
        let seed = s.seed.0.to_bits();
        if c.0 != seed || c.1.is_empty() { c.1.clear(); c.0 = seed; }
        if let Some(&i) = c.1.get(bbl) { return i; }
        let i = (hash01(&format!("bkof:{}:{bbl}", js_str(s.seed.0))) * 3.0).floor() as u8;
        c.1.insert(bbl.to_string(), i);
        i
    })
}
/// brokerIdFor(s, bbl) === shop, without building the string.
pub fn broker_is(s: &GameState, bbl: &str, shop: &str) -> bool { let b = shop.as_bytes(); b.len() == 2 && b[0] == b'b' && b[1] == b'0' + broker_ix(s, bbl) }
/// shopOf: the house broker a firm hears through.
pub fn shop_of(s: &GameState, id: &str) -> String { format!("b{}", number_to_string((hash01(&format!("bkcl:{}:{id}", js_str(s.seed.0))) * 3.0).floor())) }

// ── credibility.ts ──────────────────────────────────────────────────────

pub struct Cred { pub v: f64, pub k: f64 }
/// credibilityK: Bühlmann-Straub over weighted groups.
pub fn credibility_k(groups: &[(Vec<f64>, Vec<f64>)]) -> Cred {
    let (mut v_num, mut v_den, mut w_tot, mut wx, mut w2) = (0.0, 0.0, 0.0, 0.0, 0.0);
    let (mut wi, mut mi): (Vec<f64>, Vec<f64>) = (Vec::new(), Vec::new());
    for (x, w) in groups.iter().filter(|g| !g.0.is_empty()) {
        let (mut ww, mut ss) = (0.0, 0.0);
        for j in 0..x.len() { ww += w[j]; ss += w[j] * x[j]; }
        let m = if ww > 0.0 { ss / ww } else { 0.0 };
        for j in 0..x.len() { v_num += w[j] * fmath::pow(x[j] - m, 2.0); }
        v_den += x.len() as f64 - 1.0;
        wi.push(ww); mi.push(m);
        w_tot += ww; wx += ww * m; w2 += ww * ww;
    }
    let v = if v_den > 0.0 { v_num / v_den } else { f64::NAN };
    let mut a = f64::NAN;
    if wi.len() >= 2 && w_tot > 0.0 {
        let mean = wx / w_tot;
        let mut b = 0.0;
        for i in 0..wi.len() { b += wi[i] * fmath::pow(mi[i] - mean, 2.0); }
        let den = w_tot - w2 / w_tot;
        a = if den > 0.0 { max(0.0, (b - (wi.len() as f64 - 1.0) * if v.is_finite() { v } else { 0.0 }) / den) } else { f64::NAN };
    }
    let k = if v.is_finite() && a > 0.0 { v / a } else { f64::INFINITY };
    Cred { v, k }
}
/// varianceRatioK.
pub fn variance_ratio_k(sigma2: f64, tau2: f64) -> f64 {
    let s2 = if sigma2.is_finite() { max(0.0, sigma2) } else { f64::INFINITY };
    let t2 = if tau2.is_finite() { max(0.0, tau2) } else { 0.0 };
    if !(t2 > 0.0) { return f64::INFINITY; }
    s2 / t2
}
/// credWeight.
pub fn cred_weight(n: f64, k: f64) -> f64 { if n > 0.0 && k.is_finite() { n / (n + k) } else { 0.0 } }

// ── the survey ──────────────────────────────────────────────────────────

fn lag_of(k: &str) -> f64 { if k == "multifamily" { T::FLATS_LAG_M } else { T::SURVEY_LAG_M } }
fn survey_at(h: &[EconHistoryPoint], back: f64) -> Option<&EconHistoryPoint> {
    if h.is_empty() { return None; }
    let i = max(0.0, h.len() as f64 - 1.0 - back);
    h.get(i as usize)
}
fn pick(m: Option<&JsMap<JsNum>>, k: &str) -> Option<f64> { m.and_then(|m| m.get(k)).filter(|v| !v.0.is_nan()).map(|v| v.0) }
fn real_rent(p: Option<&EconHistoryPoint>, k: &str) -> f64 {
    let Some(p) = p else { return f64::NAN };
    let r = pick(p.effRent.as_ref(), k).or_else(|| pick(p.rent.as_ref(), k));
    let cpi = or(p.cpi.as_ref(), 1.0);
    match r { Some(r) if r != 0.0 && r > 0.0 && cpi > 0.0 => r / cpi, _ => f64::NAN }
}
fn occ_growth_m(h: &[EconHistoryPoint], back: f64, k: &str) -> f64 {
    let a = survey_at(h, back).and_then(|p| pick(p.occupied.as_ref(), k));
    let b = survey_at(h, back + 12.0).and_then(|p| pick(p.occupied.as_ref(), k));
    match (a, b) { (Some(a), Some(b)) if a != 0.0 && b != 0.0 && a > 0.0 && b > 0.0 && h.len() as f64 > back + 12.0 => fmath::pow(a / b, 1.0 / 12.0) - 1.0, _ => 0.0 }
}

/// fromSurvey: a belief formed from the lagged survey alone.
pub fn from_survey(s: &GameState, k: &str) -> ClassBelief {
    let h = &s.econ.history;
    let l = lag_of(k);
    let n = h.len() as f64;
    let mut seen: Vec<f64> = Vec::new();
    let mut q = T::SEEN_Q - 1.0;
    while q >= 0.0 {
        if !(n - 1.0 - l - 3.0 * q < 0.0) { let v = real_rent(survey_at(h, l + 3.0 * q), k); if v.is_finite() { seen.push(v); } }
        q -= 1.0;
    }
    let mut g = 0.0;
    for i in 1..seen.len() { g += T::BELIEF_ALPHA * (4.0 * fmath::log(seen[i] / seen[i - 1]) - g); }
    let mut dg = 0.0;
    let mut q = min(T::SEEN_Q, ((n - l - 12.0) / 3.0).floor()) - 1.0;
    while q >= 0.0 { dg += T::BELIEF_ALPHA * (occ_growth_m(h, l + 3.0 * q, k) - dg); q -= 1.0; }
    let p = survey_at(h, l);
    let mean = if seen.is_empty() { f64::NAN } else { seen.iter().fold(0.0, |a, b| a + b) / seen.len() as f64 };
    let now = seen.last().copied().unwrap_or(f64::NAN);
    ClassBelief {
        g: JsNum(clamp(g, -T::G_RANGE, T::G_RANGE)),
        dev: JsNum(if seen.len() >= 12 && now.is_finite() { clamp(now / mean - 1.0, -0.6, 1.5) } else { 0.0 }),
        vac: JsNum(p.and_then(|p| pick(p.vac.as_ref(), k)).unwrap_or_else(|| T::get(T::OPENING_VAC, k).unwrap())),
        dg: JsNum(dg),
        cap: JsNum(p.and_then(|p| pick(p.cap.as_ref(), k)).unwrap_or_else(|| or(s.econ.capRate.get(k), 0.0))),
        nC: JsNum(0.0), ownSf: JsNum(0.0), lagM: JsNum(l),
        seen: seen.into_iter().map(JsNum).collect(),
    }
}

/// A firm's own book of a class: its let share and feet, off the street's rolls.
fn own_lots(s: &GameState, parcels: &JsMap<ParcelRecord>, bbls: &[String], k: &str) -> (Vec<f64>, Vec<f64>) {
    let (mut x, mut w) = (Vec::new(), Vec::new());
    for bbl in bbls {
        let Some(rec) = lots::resolve_rec_only(parcels, s, bbl) else { continue };
        if rec.class.as_str() != k { continue; }
        let area = lots::use_rentable_sf(&rec, k);
        let Some(sh) = rent::street_let_share(&rec, &s.econ, k) else { continue };
        if !(area > 0.0) { continue; }
        x.push(sh); w.push(area);
    }
    (x, w)
}

fn alive(r: &crate::state::types::Rival) -> bool { r.failedM.is_none() && r.retiredM.is_none() }

/// credTable: how much a comp and a firm's own book are worth against the survey, by class.
fn cred_table(s: &GameState, parcels: &JsMap<ParcelRecord>) -> GameStateCredK {
    let e = &s.econ;
    let h = &e.history;
    let fin = |x: f64| if x.is_finite() { Nullable::Val(JsNum(x)) } else { Nullable::Null };
    let mut c = JsMap::new();
    for k in BUILT_CLASSES {
        let mut by_q: Vec<(f64, Vec<f64>)> = Vec::new();
        for x in e.comps.as_ref().and_then(|m| m.get(k)).map_or(&[][..], |v| &v[..]) {
            if x.r.is_some_and(|r| r.0 != 0.0 && !r.0.is_nan()) || !(x.e.0 > 0.0) { continue; }
            let q = (x.m.0 / 3.0).floor();
            match by_q.iter_mut().find(|(qq, _)| *qq == q) { Some(a) => a.1.push(fmath::log(x.e.0)), None => by_q.push((q, vec![fmath::log(x.e.0)])) }
        }
        let groups: Vec<(Vec<f64>, Vec<f64>)> = by_q.into_iter().map(|(_, x)| { let w = vec![1.0; x.len()]; (x, w) }).collect();
        let sigma2 = credibility_k(&groups).v;
        let l = lag_of(k);
        let (mut ss, mut n) = (0.0, 0.0);
        let mut i = max(l, h.len() as f64 - 3.0 * T::SEEN_Q);
        while i < h.len() as f64 {
            let a = real_rent(h.get(i as usize), k);
            let b = real_rent(h.get((i - l) as usize), k);
            i += 1.0;
            if !(a > 0.0) || !(b > 0.0) { continue; }
            ss += fmath::pow(fmath::log(a / b), 2.0); n += 1.0;
        }
        let comp = variance_ratio_k(sigma2, if n != 0.0 { ss / n } else { f64::NAN });
        let mut own: Vec<(Vec<f64>, Vec<f64>)> = Vec::new();
        for r in &s.rivals {
            if !alive(r) { continue; }
            let g = own_lots(s, parcels, &r.bbls, k);
            if !g.0.is_empty() { own.push(g); }
        }
        c.set(k, GameStateCredKCEntry { comp: fin(comp), own: fin(credibility_k(&own).k) });
    }
    GameStateCredK { m: s.month, c }
}

fn cred_of(s: &GameState, k: &str, own: bool) -> f64 {
    match s.credK.as_ref().and_then(|c| c.c.get(k)) {
        Some(e) => match if own { &e.own } else { &e.comp } { Nullable::Val(v) if !v.0.is_nan() => v.0, _ => f64::INFINITY },
        None => f64::INFINITY,
    }
}

fn shop_cap(s: &GameState, shop: &str, k: &str) -> Option<f64> {
    let t = s.capTape.as_deref().unwrap_or(&[]);
    for p in t.iter().rev() {
        if p.k.as_str() != k || p.kind.as_str() != "t" || !broker_is(s, &p.bbl, &shop) { continue; }
        let back = s.month.0 - p.m.0;
        let h = &s.econ.history;
        if h.is_empty() { return None; }
        let i = max(0.0, h.len() as f64 - 1.0 - back);
        return h.get(i as usize).and_then(|p| pick(p.cap.as_ref(), k));
    }
    None
}

/// update: one agent's beliefs, a quarter on.
fn update(s: &mut GameState, parcels: &JsMap<ParcelRecord>, id: &str, bbls: Option<&[String]>) {
    let shop = if bbls.is_some() { shop_of(s, id) } else { String::new() };
    let prev = s.beliefs.as_ref().and_then(|b| b.get(id)).cloned();
    let cpi = or(s.econ.cpi.as_ref(), 1.0);
    let mut out = JsMap::new();
    for k in BUILT_CLASSES {
        let old = prev.as_ref().and_then(|p| p.c.get(k)).filter(|o| !o.seen.is_empty());
        let Some(old) = old else { out.set(k, from_survey(s, k)); continue };
        let h = &s.econ.history;
        let l = lag_of(k);
        let p = survey_at(h, l);
        let news = real_rent(p, k);
        let (mut csf, mut cv, mut n_c) = (0.0, 0.0, 0.0);
        if !shop.is_empty() {
            let seed = js_str(s.seed.0);
            for c in s.econ.comps.as_ref().and_then(|m| m.get(k)).map_or(&[][..], |v| &v[..]) {
                if c.m.0 <= s.month.0 - 3.0 || c.r.is_some_and(|r| r.0 != 0.0 && !r.0.is_nan()) { continue; }
                let cs = format!("b{}", number_to_string((hash01(&format!("lc:{seed}:{k}:{}:{}:{}:{}", js_str(c.m.0), js_str(c.sf.0), js_str(c.b.0), js_str(c.e.0))) * 3.0).floor()));
                if cs != shop { continue; }
                csf += c.sf.0; cv += c.e.0 * c.sf.0; n_c += 1.0;
            }
        }
        let w = cred_weight(n_c, cred_of(s, k, false));
        let comp = if csf > 0.0 && cpi > 0.0 { cv / csf / cpi } else { f64::NAN };
        let obs = if comp.is_finite() { if news.is_finite() { w * comp + (1.0 - w) * news } else { comp } } else { news };
        let mut seen: Vec<f64> = old.seen.iter().map(|v| v.0).collect();
        let mut g = old.g.0;
        if obs.is_finite() && obs > 0.0 {
            let last = seen[seen.len() - 1];
            if last > 0.0 { g += T::BELIEF_ALPHA * (4.0 * fmath::log(obs / last) - g); }
            seen.push(obs);
            while seen.len() as f64 > T::SEEN_Q { seen.remove(0); }
        }
        let mean = seen.iter().fold(0.0, |a, b| a + b) / seen.len() as f64;
        let now = seen[seen.len() - 1];
        let (own_sf, own_occ) = match bbls {
            None => (0.0, 0.0),
            Some(b) => { let (x, w) = own_lots(s, parcels, b, k); let mut sf = 0.0; let mut lt = 0.0; for i in 0..x.len() { sf += w[i]; lt += w[i] * x[i]; } (sf, if sf > 0.0 { lt / sf } else { 0.0 }) }
        };
        let wo = cred_weight(own_sf, cred_of(s, k, true));
        let vac_s = p.and_then(|p| pick(p.vac.as_ref(), k)).unwrap_or(old.vac.0);
        let vac = if wo > 0.0 { wo * (1.0 - own_occ) + (1.0 - wo) * vac_s } else { vac_s };
        let dg = old.dg.0 + T::BELIEF_ALPHA * (occ_growth_m(h, l, k) - old.dg.0);
        let cap = (if !shop.is_empty() { shop_cap(s, &shop, k) } else { None }).or_else(|| p.and_then(|p| pick(p.cap.as_ref(), k))).unwrap_or(old.cap.0);
        out.set(k, ClassBelief {
            g: JsNum(clamp(g, -T::G_RANGE, T::G_RANGE)),
            dev: JsNum(if seen.len() >= 12 { clamp(now / mean - 1.0, -0.6, 1.5) } else { 0.0 }),
            vac: JsNum(vac), dg: JsNum(dg), cap: JsNum(cap), nC: JsNum(n_c), ownSf: JsNum(round(own_sf)), lagM: JsNum(l),
            seen: seen.into_iter().map(JsNum).collect(),
        });
    }
    let all = s.beliefs.get_or_insert_with(JsMap::new);
    all.set(id, AgentBelief { m: s.month, shop, c: out });
}

/// tickBeliefs: each quarter every live firm and the street re-read what they believe.
pub fn tick_beliefs(s: &mut GameState, parcels: &JsMap<ParcelRecord>) {
    let due = s.month.0 % 3.0 == 0.0;
    let mut live: Vec<String> = vec!["street".into()];
    if due || s.credK.is_none() { s.credK = Some(cred_table(s, parcels)); }
    if due || s.beliefs.as_ref().and_then(|b| b.get("street")).is_none() {
        if s.beliefs.is_none() { s.beliefs = Some(JsMap::new()); }
        update(s, parcels, "street", None);
    }
    let firms: Vec<(String, Vec<String>)> = s.rivals.iter().filter(|r| alive(r)).map(|r| (r.id.clone(), r.bbls.to_vec())).collect();
    for (id, bbls) in firms {
        live.push(id.clone());
        if due || s.beliefs.as_ref().and_then(|b| b.get(&id)).is_none() {
            if s.beliefs.is_none() { s.beliefs = Some(JsMap::new()); }
            update(s, parcels, &id, Some(&bbls));
        }
    }
    if due { if let Some(b) = s.beliefs.as_mut() { b.retain(|id, _| live.iter().any(|x| x == id)); } }
}

/// beliefOf: a firm's belief of a class (the street's when it has none), as (g, dev).
pub fn belief_of(s: &GameState, id: Option<&str>, k: &str) -> (f64, f64) {
    let b = s.beliefs.as_ref();
    let got = b.and_then(|b| b.get(id.unwrap_or("street"))).and_then(|a| a.c.get(k))
        .or_else(|| b.and_then(|b| b.get("street")).and_then(|a| a.c.get(k)));
    match got { Some(c) => (c.g.0, c.dev.0), None => { let c = from_survey(s, k); (c.g.0, c.dev.0) } }
}

pub struct CredSums { pub n: f64, pub sx: f64, pub sxx: f64 }
pub struct CredFromSums { pub k: f64, pub z: Vec<f64> }
/// credibilityFromSums: Bühlmann-Straub over groups held as running sums.
pub fn credibility_from_sums(groups: &[CredSums]) -> CredFromSums {
    let (mut v_num, mut v_den, mut w_tot, mut wx, mut w2, mut r) = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
    for g in groups {
        if !(g.n > 0.0) { continue; }
        let m = g.sx / g.n;
        v_num += max(0.0, g.sxx - g.sx * m);
        v_den += max(0.0, g.n - 1.0);
        w_tot += g.n; wx += g.sx; w2 += g.n * g.n; r += 1.0;
    }
    let v = if v_den > 0.0 { v_num / v_den } else { f64::NAN };
    let mut a = f64::NAN;
    if r >= 2.0 && w_tot > 0.0 {
        let mean = wx / w_tot;
        let mut b = 0.0;
        for g in groups { if g.n > 0.0 { b += g.n * fmath::pow(g.sx / g.n - mean, 2.0); } }
        let den = w_tot - w2 / w_tot;
        a = if den > 0.0 { max(0.0, (b - (r - 1.0) * if v.is_finite() { v } else { 0.0 }) / den) } else { f64::NAN };
    }
    let k = if v.is_finite() && a > 0.0 { v / a } else { f64::INFINITY };
    CredFromSums { k, z: groups.iter().map(|g| if g.n > 0.0 && k.is_finite() { g.n / (g.n + k) } else { 0.0 }).collect() }
}

/// beliefOf(s, who, k).cap: a firm's read of the class's cap (the street's when it has none), %.
pub fn belief_cap(s: &GameState, id: Option<&str>, k: &str) -> f64 {
    let b = s.beliefs.as_ref();
    let got = b.and_then(|b| b.get(id.unwrap_or("street"))).and_then(|a| a.c.get(k))
        .or_else(|| b.and_then(|b| b.get("street")).and_then(|a| a.c.get(k)));
    match got { Some(c) => c.cap.0, None => from_survey(s, k).cap.0 }
}

/// capCycle: the survey's ten-year cap record of a class, (mean of the logs, the AR(1) coefficient); None under twelve quarters.
pub fn cap_cycle(s: &GameState, k: &str) -> Option<(f64, f64)> {
    let h = &s.econ.history;
    let l = lag_of(k);
    let n = h.len() as f64;
    let mut xs: Vec<f64> = Vec::new();
    let mut q = T::SEEN_Q - 1.0;
    while q >= 0.0 {
        if !(n - 1.0 - l - 3.0 * q < 0.0) {
            if let Some(c) = survey_at(h, l + 3.0 * q).and_then(|p| p.cap.as_ref()).and_then(|m| m.get(k)) {
                if c.0 > 0.0 { xs.push(fmath::log(c.0)); }
            }
        }
        q -= 1.0;
    }
    if xs.len() < 12 { return None; }
    let mean = xs.iter().fold(0.0, |a, b| a + b) / xs.len() as f64;
    let (mut num, mut den) = (0.0, 0.0);
    for i in 1..xs.len() { num += (xs[i] - mean) * (xs[i - 1] - mean); den += fmath::pow(xs[i - 1] - mean, 2.0); }
    Some((mean, if den > 0.0 { clamp(num / den, 0.0, 1.0) } else { 1.0 }))
}

/// capReversionLn.
pub fn cap_reversion_ln(s: &GameState, k: &str, cap_now: f64, years: f64) -> f64 {
    let Some((mean_ln, rho)) = cap_cycle(s, k) else { return 0.0 };
    if !(cap_now > 0.0) || !(years > 0.0) { return 0.0; }
    (1.0 - fmath::pow(rho, 4.0 * years)) * (mean_ln - fmath::log(cap_now))
}

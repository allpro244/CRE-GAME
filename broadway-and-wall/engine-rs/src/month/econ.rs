//! market.ts tickEcon: the city's month, in the order the TypeScript runs it.
//! The steps already ported (tickSwans, tickNation, tickIndustryCycle,
//! stepCredit, settleSupplyDeliveries, ...) are called here; what tickEcon
//! does inline is ported in this file, block by block, each block named for
//! the line in market.ts it comes from.
use crate::fmath::{exp, log, pow};
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{max, min, round};
use crate::state::types::{Comp, Econ, EconAges, EconCostInputsPrev, EconHistoryPoint, EconIndustryPhaseEntry, EconOffMapEntry, EconOnlineCat,
    EconRentFiltEntry, EconRentPathEntry, EconSecularEntry, GameState, GameStateCityPlansItem, NewsItem, NewsItemKind, WhyEvent, WhyEventA, WhyLedger};
use crate::state::{JsMap, JsNum};
use super::appr::{js_num, BUILT_CLASSES};
use super::market::{clamp, payroll_growth12, unshift_news};
use super::nation::draw;
use super::tables::*;
use super::tenant::hash_normal;
use super::why::{why, why_nation, why_once, Ev};
use super::why_econ::{why_industry, why_town};

/// A table's entry (the tables hold every class the step reads).
fn get<T: Copy>(o: &[(&str, T)], k: &str) -> T { super::tables::get(o, k).unwrap() }

/// `x ?? d` on an optional number.
fn o(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }
fn some(x: f64) -> Option<JsNum> { Some(JsNum(x)) }
/// A number's truthiness in JavaScript.
fn t(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * draw(s, "econ") }

/// market.ts 3901: the register's people and labour market, then the wage-price system.
fn wages_and_prices(s: &mut GameState) {
    let seed = s.seed.0;
    let e = &mut s.econ;
    if e.population.is_none() {
        e.population = some(o(e.pop0, 240_000.0));
        e.jobs = some(o(e.jobs0, 132_000.0));
        e.unemployment = some(OPENING_UNEMP);
        e.wageIdx = some(1.0); e.outputIdx = some(1.0); e.cpi = some(1.0);
    }
    if let Some(d) = e.eco.as_ref().filter(|d| d.persons.0 > 0.0) {
        e.jobs = some(round(d.jobs.0));
        e.unemployment = some(clamp(d.unemp.0, 0.0, 0.5));
        e.participation = some(d.lf.0 / d.persons.0);
        e.population = some(round(d.persons.0));
        e.ages = Some(EconAges { kids: d.ages.kids, work: d.ages.work, old: d.ages.old });
        if e.adults0.is_none() { e.adults0 = some(d.ages.work.0 + d.ages.old.0); }
        let left = s.households.as_ref().and_then(|h| h.vacLeft.as_ref());
        let posted = left.filter(|l| !l.is_empty()).map(|l| l.iter().fold(0.0, |t, v| t + v.0));
        e.jobVac = some(if d.heads.0 > 0.0 { max(0.0, posted.unwrap_or(d.heads.0 - d.jobs.0) / max(1.0, d.lf.0)) } else { 0.0 });
        e.migRate = some((d.arrived.0 - d.left.0) / max(1.0, d.households.0));
        e.employIdx = JsNum(o(e.jobs, 0.0) / max(1.0, o(e.jobsFilled0, o(e.jobs0, o(e.jobs, 0.0)))));
    }
    if e.inflExp.is_none() { e.inflExp = some(0.02); }
    let infl_exp = o(e.inflExp, 0.0);
    let h12 = if e.history.len() >= 12 { Some(e.history[e.history.len() - 12].clone()) } else { None };
    let infl12 = match h12.as_ref().and_then(|h| h.cpi).filter(|c| t(Some(*c))) { Some(c) => o(e.cpi, f64::NAN) / c.0 - 1.0, None => infl_exp };
    let nat_infl = e.nat.as_ref().map_or(infl_exp, |n| n.infl.0);
    const SHELTER_W: f64 = 0.33;
    let nat_cpi_prev = e.natCpi.map_or(o(e.cpi, f64::NAN), |v| v.0);
    let nat_cpi = nat_cpi_prev * (1.0 + nat_infl / 12.0);
    e.natCpi = some(nat_cpi);
    let nat_cpi12 = match h12.as_ref().and_then(|h| h.natCpi).filter(|c| t(Some(*c))) { Some(c) => nat_cpi / c.0 - 1.0, None => nat_infl };
    let shelter12 = match e.shelter12 {
        Some(v) => v.0,
        None => match h12.as_ref().and_then(|h| h.rent.as_ref()).and_then(|r| r.get("multifamily").copied()).filter(|c| t(Some(*c))) {
            Some(r) => e.rentIdx.get("multifamily").map_or(f64::NAN, |v| v.0) / r.0 - 1.0,
            None => nat_cpi12,
        },
    };
    let wage12 = match h12.as_ref().and_then(|h| h.wageIdx).filter(|c| t(Some(*c))) { Some(w) => o(e.wageIdx, 1.0) / w.0 - 1.0, None => 0.0 };
    let nat_wage12 = match h12.as_ref().and_then(|h| h.natWageIdx).filter(|c| t(Some(*c))) { Some(w) => o(e.natWageIdx, 1.0) / w.0 - 1.0, None => wage12 };
    let nat_shelter12 = nat_wage12;
    let price_rel = e.eco.as_ref().and_then(|d| d.priceRel);
    let local_w = (1.0 - SHELTER_W) * e.eco.as_ref().map_or(0.0, |d| o(d.localShare, 0.0));
    let d_local = match (price_rel, e.priceRelPrev) { (Some(p), Some(q)) => log(p.0 / max(1e-6, q.0)), _ => 0.0 };
    if let Some(p) = price_rel { e.priceRelPrev = Some(p); }
    let local_m = SHELTER_W * (shelter12 - nat_shelter12) / 12.0 + local_w * d_local;
    e.cpi = some(o(e.cpi, f64::NAN) * (1.0 + nat_infl / 12.0 + local_m));
    let infl_xs = nat_infl / 12.0 + (local_w / (1.0 - SHELTER_W)) * d_local;
    e.cpiXS = some(clamp(e.cpiXS.map_or(o(e.cpi, f64::NAN), |v| v.0) * (1.0 + clamp(infl_xs, -0.01, 0.02)), 0.5, 1000.0));
    e.inflExp = some(infl_exp + 0.020 * (infl12 - infl_exp));

    const PRODUCTIVITY: f64 = 0.011;
    let tfp0 = e.nat.as_ref().and_then(|n| n.tfpG);
    if tfp0.is_none() {
        let h = hash_normal(&format!("{}|tfp", crate::fmt::number_to_string(seed)));
        s.econ.nat.as_mut().unwrap().tfpG = some(PRODUCTIVITY + TFP_SD * h);
    }
    let u = draw(s, "nation");
    let e = &mut s.econ;
    let nn = e.nat.as_mut().unwrap();
    let g = nn.tfpG.unwrap().0;
    nn.tfpG = some(g + ((PRODUCTIVITY - g) / TFP_TAU_M
        + TFP_SD * (2.0 / TFP_TAU_M).sqrt() * 3f64.sqrt() * (2.0 * u - 1.0)));
    let k_now = nn.dem.as_ref().map(|d| d.K.0);
    let k_deep = match (k_now, nn.kSeen) { (Some(k), Some(seen)) if k != 0.0 && !k.is_nan() && t(Some(seen)) => clamp(12.0 * log(k / seen.0), -0.05, 0.05), _ => 0.0 };
    if let Some(k) = k_now.filter(|k| *k != 0.0 && !k.is_nan()) { nn.kSeen = some(k); }
    let tfp = nn.tfpG.unwrap().0;
    let prod_era = tfp + CAPITAL_SHARE * k_deep;
    nn.techLn = some(o(nn.techLn, 0.0) + tfp / 12.0);
    let hoarding = -(if o(nn.recM, 0.0) > 0.0 { if nn.deep == Some(true) { 0.021 } else { 0.011 } } else { 0.0 });
    let productivity = prod_era + hoarding;
    let nat_prev = e.natWageIdx.map_or(o(e.wageIdx, f64::NAN), |v| v.0);
    {
        let n = e.nat.as_ref();
        let nat_tight = n.map_or(0.0, |n| max(-0.06, min(0.055, o(n.uStar, NAT_U_STAR) - n.unemp.0)));
        let nat_growth = (0.42 * n.map_or(o(e.inflExp, 0.0), |n| n.inflExp.0) + 0.58 * nat_cpi12) / 12.0 + productivity / 12.0 + nat_tight * 0.012;
        e.natWageIdx = some(nat_prev * (1.0 + max(0.0, nat_growth)));
    }
    let posted = e.eco.as_ref().and_then(|d| d.wage);
    e.wageIdx = some(match posted { Some(p) if p.0 > 0.0 => p.0, _ => o(e.wageIdx, f64::NAN) * (o(e.natWageIdx, f64::NAN) / max(1e-9, nat_prev)) });
    e.outputIdx = some(js_num(&crate::fmt::to_fixed((o(e.jobs, 0.0) / o(e.jobs0, 132_000.0)) * o(e.wageIdx, f64::NAN), 4)));
}

/// market.ts 4299: the secular eras, the online share, the factories.
fn secular(s: &mut GameState) {
    if s.econ.secular.is_none() {
        let mut m = JsMap::new();
        for k in ["office", "retail", "multifamily"] { m.set(k, EconSecularEntry { idx: JsNum(1.0), drift: JsNum(0.0), leftM: JsNum(0.0) }); }
        m.set("industrial", EconSecularEntry { idx: JsNum(o(s.econ.industComp, 1.0)), drift: JsNum(0.0), leftM: JsNum(0.0) });
        s.econ.secular = Some(m);
    }
    let menus: [(&str, &[(f64, f64)]); 4] = [
        ("office", &[(-0.009, 3.0), (0.0, 2.0), (0.008, 2.0), (0.014, 1.0)]),
        ("retail", &[(-0.02, 1.5), (-0.008, 2.0), (0.0, 2.0), (0.005, 2.0), (0.012, 1.0)]),
        ("multifamily", &[(-0.012, 1.0), (-0.004, 2.0), (0.0, 3.0), (0.007, 3.0), (0.013, 0.5)]),
        ("industrial", &[(-0.0172, 2.0), (-0.006, 2.0), (0.0, 2.0), (0.012, 3.0)]),
    ];
    let mut retail_erosion = 0.0;
    for k in BUILT_CLASSES {
        let menu = menus.iter().find(|(n, _)| *n == k).unwrap().1;
        if s.econ.secular.as_ref().unwrap().get(k).unwrap().leftM.0 <= 0.0 {
            let tot_w = menu.iter().fold(0.0, |a, (_, w)| a + w);
            let mut roll = draw(s, "econ") * tot_w;
            let mut drift = menu[0].0;
            for (d, w) in menu { roll -= w; if roll <= 0.0 { drift = *d; break; } }
            let left = round(rrange(s, 144.0, 300.0));
            let sec = s.econ.secular.as_mut().unwrap().get_mut(k).unwrap();
            sec.drift = JsNum(drift);
            sec.leftM = JsNum(left);
        }
        let e = &mut s.econ;
        let jobs = o(e.jobs, 1.0);
        if k == "multifamily" {
            let lj = log(max(1.0, jobs));
            let r0 = *e.jobsLogRef.get_or_insert(JsNum(lj));
            let r = r0.0 + (lj - r0.0) / 60.0;
            e.jobsLogRef = some(r);
        }
        let jlr = o(e.jobsLogRef, 0.0);
        let sec = e.secular.as_mut().unwrap().get_mut(k).unwrap();
        sec.leftM = JsNum(sec.leftM.0 - 1.0);
        if k == "office" { sec.drift = JsNum(0.0); }
        if k == "retail" || k == "industrial" { sec.drift = JsNum(0.0); }
        if k == "multifamily" {
            let lj = log(max(1.0, jobs));
            let g = (lj - jlr) / 5.0;
            sec.drift = JsNum(HEADSHIP_TREND + HEADSHIP_JOBS * (g - NAT_JOB_TREND));
        }
        if k == "retail" && sec.drift.0 < -0.005 { retail_erosion = -sec.drift.0; }
        let coupled = if k == "industrial" { sec.drift.0 + 0.6 * retail_erosion } else { sec.drift.0 };
        let span = if coupled < 0.0 { (sec.idx.0 - 0.45) / (1.0 - 0.45) } else { (2.2 - sec.idx.0) / (2.2 - 1.0) };
        if k == "office" { sec.idx = JsNum(1.0); continue; }
        if k == "retail" || k == "industrial" { continue; }
        sec.idx = JsNum(clamp(sec.idx.0 * (1.0 + (coupled / 12.0) * max(0.0, span)), 0.45, 2.2));
    }
    {
        let e = &mut s.econ;
        let tech_ln = e.nat.as_ref().map_or(0.0, |n| o(n.techLn, 0.0));
        let cpi = o(e.cpi, 1.0);
        let real_of = |k: &str| {
            let eff = e.effRentIdx.as_ref().and_then(|m| m.get(k)).map_or_else(|| e.rentIdx.get(k).unwrap().0, |v| v.0);
            let anc = e.effAnchor.as_ref().and_then(|m| m.get(k)).or_else(|| e.rentAnchor.as_ref().and_then(|m| m.get(k))).map_or_else(|| e.rentIdx.get(k).unwrap().0, |v| v.0);
            log(max(1e-6, (eff / max(1e-6, cpi)) / max(1e-6, anc)))
        };
        let adv = ONLINE_TECH * tech_ln + ONLINE_COST * (real_of("retail") - real_of("industrial"));
        let z0 = log(ONLINE_0 / (ONLINE_REACH - ONLINE_0));
        let up = 1.0 / (1.0 + exp(-(z0 + adv)));
        let at0 = ONLINE_0 / ONLINE_REACH;
        let goods_r = get(ONLINE_REACH_BY, "goods");
        let groc_r = get(ONLINE_REACH_BY, "groceries");
        let oc = e.onlineCat.get_or_insert(EconOnlineCat { goods: JsNum(goods_r * at0), groceries: JsNum(groc_r * at0) });
        oc.goods = JsNum(oc.goods.0 + (goods_r * up - oc.goods.0) / 60.0);
        oc.groceries = JsNum(oc.groceries.0 + (groc_r * up - oc.groceries.0) / 60.0);
        let online = (1.0 - ONLINE_GROCERY_W) * oc.goods.0 + ONLINE_GROCERY_W * oc.groceries.0;
        e.online = some(online);
        let q = e.nat.as_ref().and_then(|n| n.dem.as_ref()).map_or(0.0, |d| o(d.q, 0.0));
        let manuf = max(0.3, o(e.manufIdx, 1.0) * (1.0 - MANUF_FX * q / 12.0));
        e.manufIdx = some(manuf);
        e.secular.as_mut().unwrap().get_mut("industrial").unwrap().idx = JsNum(manuf * (1.0 + ONLINE_SHED * (online - ONLINE_0)));
    }
    let e = &mut s.econ;
    let ind = |m: Option<&JsMap<JsNum>>| m.and_then(|m| m.get("industrial")).copied().filter(|v| t(Some(*v)));
    let comp = match (e.eco.as_ref(), e.eco0.as_ref()) {
        (Some(ec), Some(ec0)) => match (ind(ec.floorSf.as_ref()), ind(ec0.floorSf.as_ref()), ec0.jobs.filter(|j| t(Some(*j)))) {
            (Some(f), Some(f0), Some(j0)) if ec.jobs.0 > 0.0 => Some((f.0 / ec.jobs.0) / (f0.0 / j0.0)),
            _ => None,
        },
        _ => None,
    };
    e.industComp = some(comp.unwrap_or_else(|| e.secular.as_ref().unwrap().get("industrial").unwrap().idx.0));
}

// ---------------------------------------------------------------- the space market's helpers (market.ts, proforma.ts)

fn gm(m: &JsMap<JsNum>, k: &str) -> Option<f64> { m.get(k).map(|v| v.0) }
fn om(m: &Option<JsMap<JsNum>>, k: &str) -> Option<f64> { m.as_ref().and_then(|m| m.get(k)).map(|v| v.0) }
pub(super) fn zero4() -> JsMap<JsNum> { let mut m = JsMap::new(); for k in BUILT_CLASSES { m.set(k, JsNum(0.0)); } m }
fn add(m: &mut JsMap<JsNum>, k: &str, x: f64) { let v = gm(m, k).unwrap_or(f64::NAN); m.set(k, JsNum(v + x)); }
fn put(m: &mut JsMap<JsNum>, k: &str, x: f64) { m.set(k, JsNum(x)); }

/// reletMonths (market.ts)
pub fn relet_months(k: &str) -> f64 { match k { "office" => 5.5, "industrial" => 2.5, "multifamily" => 1.0, _ => 3.5 } }
/// turnoverYr (market.ts)
pub fn turnover_yr(e: &Econ, k: &str) -> f64 { match om(&e.turnMeas, k) { Some(m) if m > 0.0 => m, _ => get(TURNOVER_YR, k) } }
/// darkSfOf (market.ts)
pub fn dark_sf_of(e: &Econ, k: &str) -> f64 { max(0.0, om(&e.darkSf, k).unwrap_or(0.0)) }
/// housableStock (market.ts)
pub fn housable_stock(e: &Econ, k: &str) -> f64 { max(0.0, gm(&e.stock, k).unwrap_or(0.0) - dark_sf_of(e, k)) }
/// reletLag (market.ts)
pub fn relet_lag(e: &Econ, k: &str) -> f64 {
    let stk = max(1.0, gm(&e.stock, k).unwrap_or(0.0));
    let occ = max(0.0, gm(&e.occupied, k).unwrap_or(0.0));
    let movers = occ * (turnover_yr(e, k) / 12.0);
    let unhoused = max(0.0, om(&e.pool, k).unwrap_or(occ) - occ);
    let vacant = max(stk * 0.001, housable_stock(e, k) - occ);
    let theta = max(1e-9, (movers + unhoused) / vacant);
    let d0 = relet_months(k);
    let dm = min(d0, get(MAKE_READY_M, k));
    let search = min(2.0 * (d0 - dm), get(SEARCH_AT_PARITY, k) * pow(theta, -0.5));
    (dm + search) / d0
}
/// betweenTenantsSf (market.ts)
pub fn between_tenants_sf(occupied: f64, k: &str, e: &Econ) -> f64 {
    max(0.0, occupied) * (turnover_yr(e, k) / 12.0) * relet_months(k) * relet_lag(e, k)
}
/// grossLettingsMo (proforma.ts)
pub fn gross_lettings_mo(e: &Econ, u: &str) -> f64 {
    let stk = gm(&e.stock, u).unwrap_or_else(|| get(CITY_STOCK, u));
    let occ = gm(&e.occupied, u).unwrap_or_else(|| stk * (1.0 - gm(&e.cityVac, u).unwrap_or_else(|| get(OPENING_VAC, u))));
    max(0.0, (occ * turnover_yr(e, u) + gm(&e.absorb12, u).unwrap_or(0.0)) / 12.0)
}
/// The room tenants hold and do not need, as space a new building lets against: none, since no firm here can rent it
/// (land/value.rs `Letting::of`, the same rule and the same exception before the game opens).
pub fn spare_offered(e: &Econ, u: &str) -> f64 {
    if e.tierCtx.as_ref().is_some_and(|t| t.month.0 >= 1.0) { 0.0 } else { max(0.0, om(&e.sublet, u).unwrap_or(0.0)) }
}
/// leaseUpMonthsOf (proforma.ts)
pub fn lease_up_months_of(e: &Econ, u: &str, own_sf: f64, pre_let: f64, vac: f64, ahead: bool) -> f64 {
    let stk = max(1.0, gm(&e.stock, u).unwrap_or_else(|| get(CITY_STOCK, u)));
    let own = max(0.0, own_sf);
    let base = if ahead { stk + max(0.0, gm(&e.pipeline, u).unwrap_or(0.0)) + own } else { stk };
    let avail = max(0.0, vac * base + if ahead { spare_offered(e, u) - own * clamp(pre_let, 0.0, 1.0) } else { 0.0 });
    let l = gross_lettings_mo(e, u);
    let floor = relet_months(u);
    if !(l > 0.0) { return if avail > 0.0 { 240.0 } else { floor }; }
    max(floor, min(240.0, avail / l))
}
/// ownsClass (market.ts): does the player hold any of this class?
fn owns_class(s: &GameState, k: &str) -> bool {
    for (_, h) in &s.holdings.0 {
        if k == "multifamily" { if o(h.occ, 0.0) > 0.0 { return true; } continue; }
        for t in &h.tenants { if t.r#use.map_or("office", |u| u.as_str()) == k { return true; } }
    }
    false
}
/// pushNews (market.ts)
pub fn push_news(s: &mut GameState, kind: &str, text: String, why: Option<f64>) {
    let item = NewsItem { q: s.month, kind: NewsItemKind::from_js(kind).unwrap(), text, bbl: None, why: why.filter(|w| t(Some(JsNum(*w)))).map(JsNum), lease: None };
    unshift_news(s, item);
}
/// newsChance (market.ts): a fixed hash of the seed, the month and a key.
pub fn news_chance(s: &GameState, key: &str, p: f64) -> bool {
    let seed = crate::jsnum::to_uint32(s.seed.0);
    // Math.imul(a, b) >>> 0 is the product mod 2^32
    let mut h: u32 = 2166136261u32 ^ seed ^ (crate::jsnum::to_int32(s.month.0 + 1.0) as u32).wrapping_mul(0x9e3779b1);
    for c in key.encode_utf16() { h ^= c as u32; h = h.wrapping_mul(16777619); }
    ((h % 100000) as f64) / 100000.0 < p
}

/// readOut (tenantMarket.ts): the comps of the window, as they signed.
pub(crate) fn read_out(e: &mut Econ, k: &str, m: f64) -> Option<(f64, f64, f64, f64, f64)> {
    let list = e.comps.as_mut()?.get_mut(k)?;
    while !list.is_empty() && list[0].m.0 < m - RENT_COMP_WINDOW_M { list.remove(0); }
    let n_new = list.iter().filter(|c| !t(c.r)).count() as f64;
    let use_new = n_new >= MIN_NEW;
    let (mut sf, mut f, mut ef, mut n) = (0.0, 0.0, 0.0, 0.0);
    for c in list.iter() { if use_new && t(c.r) { continue; } sf += c.sf.0; f += c.f.0 * c.sf.0; ef += c.e.0 * c.sf.0; n += 1.0; }
    if !(sf > 0.0) { return None; }
    let (face, eff) = (f / sf, ef / sf);
    Some((face, eff, max(0.0, min(1.0, (1.0 - eff / max(1e-9, face)) / CONC_DEPTH)), sf, n))
}
/// filteredReadOut (tenantMarket.ts): the rent read through a Kalman filter on the month's comps.
pub fn filtered_read_out(e: &mut Econ, k: &str, m: f64) -> Option<(f64, f64, f64, f64, f64)> {
    let face0 = gm(&e.rentIdx, k).unwrap_or(0.0);
    let eff0 = om(&e.effRentIdx, k).unwrap_or(0.0);
    if e.comps.as_ref().and_then(|c| c.get(k)).is_none() || !(face0 > 0.0) || !(eff0 > 0.0) { return read_out(e, k, m); }
    {
        let list = e.comps.as_mut().unwrap().get_mut(k).unwrap();
        while !list.is_empty() && list[0].m.0 < m - RENT_COMP_WINDOW_M { list.remove(0); }
    }
    let rf = e.rentFilt.get_or_insert_with(JsMap::new);
    if rf.get(k).is_none() { rf.set(k, EconRentFiltEntry { P: JsNum(RENT_Q), bP: None, lP: None, rgF: None, rgE: None, rgP: None, rgC: None }); }
    let st = rf.get_mut(k).unwrap();
    st.P = JsNum(st.P.0 + RENT_Q);
    if let Some(p) = st.rgP.as_mut() { p.0 += RENT_Q; }
    let list = e.comps.as_ref().unwrap().get(k).unwrap();
    let obs: Vec<&Comp> = list.iter().filter(|c| c.m.0 == m).collect();
    if obs.is_empty() { return None; }
    let ys: Vec<f64> = list.iter().map(|c| log(c.e.0)).collect();
    let my = ys.iter().fold(0.0, |a, b| a + b) / ys.len() as f64;
    let rv = max(1e-4, ys.iter().fold(0.0, |a, b| a + (b - my) * (b - my)) / max(1.0, ys.len() as f64 - 1.0));
    // THE SAME READING AS THE OPENING'S (read_out): the rent of the average FOOT signed, not the average lease. The mean of the logs left out
    // that big leases pay more a foot and that a mean of logs sits under the mean, so every game's first year fell from the one reading to the
    // other: offices 9%, shops 2 to 5% (eight towns). `n`: how many leases of one size the month's signings are worth as evidence; the mean of
    // a few leases reads low by half their spread over that.
    //
    // EVERY LEASE SIGNED IS A DEAL, a renewal as much as a new one. New leases alone are a few of the month's (shops in Great City: 14 against 23
    // renewals), and not a fair few: with little to choose from they are the long empty shops, let cheap, so asking rents fell by a third in a
    // year while shops filled and the renewals were struck 40% above them. The Columbia and CompStak rent index (1.1 million US leases) counts
    // new leases, renewals, extensions and expansions together by their feet, with the kind of deal in its sums
    // (https://business.columbia.edu/sites/default/files-efs/imce-uploads/svannieuwerburgh/papers/CQR_12012025.pdf). So the filter reads two things
    // at once: the rent a new lease strikes, and how far over it a renewal is struck, which drifts from month to month as the rent does. A renewal
    // struck higher than usual moves both, as far as each is in doubt, and the new leases say which it was.
    let of = |ren: bool| -> Vec<&Comp> { obs.iter().copied().filter(|c| t(c.r) == ren).collect() };
    let many = |l: &[&Comp]| { let f = l.iter().fold(0.0, |a, c| a + c.sf.0); max(1.0, f * f / max(1.0, l.iter().fold(0.0, |a, c| a + c.sf.0 * c.sf.0))) };
    let mean = |l: &[&Comp], g: &dyn Fn(&Comp) -> f64| {
        let f = l.iter().fold(0.0, |a, c| a + c.sf.0);
        log(l.iter().fold(0.0, |a, c| a + g(c) * c.sf.0) / max(1.0, f)) + rv / (2.0 * many(l))
    };
    let (new, ren) = (of(false), of(true));
    let st = e.rentFilt.as_mut().unwrap().get_mut(k).unwrap();
    // (before any renewal was read the gap may be as wide as one lease stands from another)
    let (mut pg, mut pc) = (o(st.rgP, rv), o(st.rgC, 0.0));
    let (mut lf, mut le, mut gf, mut ge) = (log(face0), log(eff0), o(st.rgF, 0.0), o(st.rgE, 0.0));
    if !new.is_empty() {
        let s = st.P.0 + rv / many(&new);
        let (k1, k2) = (st.P.0 / s, pc / s);
        let (df, de) = (mean(&new, &|c| c.f.0) - lf, mean(&new, &|c| c.e.0) - le);
        lf += k1 * df; gf += k2 * df; le += k1 * de; ge += k2 * de;
        pg -= k2 * pc; pc -= k1 * pc; st.P = JsNum((1.0 - k1) * st.P.0);
    }
    if !ren.is_empty() {
        let (a, b) = (st.P.0 + pc, pc + pg);
        let s = a + b + rv / many(&ren);
        let (k1, k2) = (a / s, b / s);
        let (df, de) = (mean(&ren, &|c| c.f.0) - lf - gf, mean(&ren, &|c| c.e.0) - le - ge);
        lf += k1 * df; gf += k2 * df; le += k1 * de; ge += k2 * de;
        st.P = JsNum(st.P.0 - k1 * a); pg -= k2 * b; pc -= k1 * b;
    }
    (st.rgF, st.rgE, st.rgP, st.rgC) = (Some(JsNum(gf)), Some(JsNum(ge)), Some(JsNum(pg)), Some(JsNum(pc)));
    let (face, eff) = (exp(lf), exp(le));
    let list = e.comps.as_ref().unwrap().get(k).unwrap();
    let mut sf = 0.0;
    for c in list { sf += c.sf.0; }
    Some((face, eff, max(0.0, min(1.0, (1.0 - eff / max(1e-9, face)) / CONC_DEPTH)), sf, list.len() as f64))
}

/// Seed the unobserved part of a regional market at its modeled occupancy
/// before the observed leases replace the estimate on mapped parcels.
pub(crate) fn initial_off_map(e: &Econ, k: &str, off_sf: f64, off_share: f64, idx: f64) -> EconOffMapEntry {
    let estimate = match om(&e.aggOcc, k) {
        Some(a) => a * off_share,
        None => off_sf * gm(&e.occupied, k).unwrap() / max(1.0, gm(&e.stock, k).unwrap()),
    };
    let occ = JsNum(clamp(estimate, 0.0, off_sf));
    EconOffMapEntry { occ, need: occ, idx: JsNum(idx), pend: None }
}

/// The floor a use has on file and not begun.
fn count_owed(e: &mut Econ, plans: &Option<Vec<GameStateCityPlansItem>>, k: &str) {
    let so = e.startOwed.get_or_insert_with(zero4);
    put(so, k, 0.0);
    for p in plans.iter().flatten() {
        if p.lead.is_some_and(|l| l.as_str() == k) { add(so, k, max(0.0, o(p.sf, 0.0))); }
    }
}
/// The same for every use, on the day the town opens.
pub fn count_opening_owed(s: &mut GameState) { for k in BUILT_CLASSES { count_owed(&mut s.econ, &s.cityPlans, k); } }

/// What the street reads of a use's space: the space its firms hold and do not need, on offer for sublet (the offer moves to
/// it over `lag` months); the share that stands empty, in town and on the street; and both by quality and place, off the
/// signings of `month`.
fn read_space(e: &mut Econ, k: &str, lag: f64, month: f64) {
    let mf = k == "multifamily";
    let p_sf = e.playerNow.as_ref().and_then(|p| gm(&p.sf, k)).unwrap_or(0.0);
    let p_occ = e.playerNow.as_ref().and_then(|p| gm(&p.occ, k)).unwrap_or(0.0);
    let occ = gm(&e.occupied, k).unwrap();
    let mut excess = 0.0;
    if !mf {
        excess = e.streetSpace.as_ref().and_then(|m| m.get(k)).and_then(|f| f.excess).map_or(0.0, |x| x.0);
        excess += match e.offMap.as_ref().and_then(|m| m.get(k)) {
            Some(m) => max(0.0, m.occ.0 - m.need.0),
            None => max(0.0, occ - om(&e.offWant, k).unwrap_or(occ)),
        };
    }
    let marketable = clamp(excess * get(DEMISABLE, k), 0.0, occ * get(SUBLET_MAX, k));
    {
        let sub = e.sublet.get_or_insert_with(zero4);
        let v = gm(sub, k).unwrap_or(f64::NAN);
        let v = v + (marketable - v) / lag;
        put(sub, k, clamp(v, 0.0, occ));
    }
    let stock_k = gm(&e.stock, k).unwrap();
    put(&mut e.cityVac, k, clamp(1.0 - occ / stock_k, 0.0, 1.0));
    let street_sf = stock_k - p_sf;
    if e.streetVac.is_none() { e.streetVac = Some(e.cityVac.clone()); }
    let v = if street_sf > stock_k * 0.05 { clamp(1.0 - max(0.0, occ - p_occ) / street_sf, 0.0, 1.0) } else { gm(&e.cityVac, k).unwrap() };
    put(e.streetVac.as_mut().unwrap(), k, v);
    super::bands::tick_bands(e, k, Some(month));
}
/// The same on the day the town opens, off the last signings of the street that was grown for it (creation/street_open.rs).
/// The street is years old, so its firms' spare space has long been on offer: the offer opens at what it would move to.
pub fn read_opening_space(e: &mut Econ, month: f64) { for k in BUILT_CLASSES { read_space(e, k, 1.0, month); } }

/// market.ts 4530: each class's month — expectations, starts, deliveries, demand, occupancy, sublet, vacancy.
fn space_market(s: &mut GameState, month_deliveries: &JsMap<JsNum>, month_abs: &mut JsMap<JsNum>, month_comp: &mut JsMap<JsNum>) {
    let month = s.month.0;
    // what the tenants of the buildings that came down since the last count gave up: absorption is the change in occupied
    // feet from count to count, theirs with the rest
    let cleared = s.econ.clearedLet.take();
    for k in BUILT_CLASSES {
        let mf = k == "multifamily";
        let owns = owns_class(s, k);
        let e = &mut s.econ;
        let stk = gm(&e.stock, k).unwrap_or_else(|| get(CITY_STOCK, k));
        if e.rentExp.is_none() { e.rentExp = Some(e.rentIdx.clone()); }
        let cpi_now = o(e.cpi, 1.0);
        let cpi_was = o(e.rentExpCpi, cpi_now);
        {
            let re = e.rentExp.as_mut().unwrap();
            let real_was = gm(re, k).unwrap_or(f64::NAN) / max(1e-9, cpi_was);
            put(re, k, (real_was + 0.045 * (gm(&e.rentIdx, k).unwrap_or(f64::NAN) / max(1e-9, cpi_was) - real_was)) * cpi_now);
        }
        let re0 = o(e.rateEma, e.indexRate.0);
        e.rateEma = some(re0 + 0.085 * (e.indexRate.0 - o(e.rateEma, e.indexRate.0)));

        put(&mut e.starts, k, round(om(&e.brokeMonth, k).unwrap_or(0.0)));
        if let Some(b) = e.brokeMonth.as_mut() { put(b, k, 0.0); }
        let dm = round(om(&e.decidedMonth, k).unwrap_or(0.0));
        put(e.decided.get_or_insert_with(zero4), k, dm);
        if let Some(b) = e.decidedMonth.as_mut() { put(b, k, 0.0); }
        count_owed(e, &s.cityPlans, k);
        if e.cohorts.is_none() { let mut m = JsMap::new(); for c in BUILT_CLASSES { m.set(c, Vec::new()); } e.cohorts = Some(m); }
        let delivered = gm(month_deliveries, k).unwrap_or(f64::NAN);
        let c12 = e.completions12.get_or_insert_with(zero4);
        put(c12, k, gm(c12, k).unwrap_or(f64::NAN) * (11.0 / 12.0) + delivered);
        put(e.supplyPress.get_or_insert_with(JsMap::new), k, delivered / stk);
        put(&mut e.stock, k, stk + delivered);
        let eff_now = om(&e.effRentIdx, k).unwrap_or_else(|| gm(&e.rentIdx, k).unwrap_or(f64::NAN));
        if e.inPlaceReal.is_none() { e.inPlaceReal = Some(e.effAnchor.clone().or_else(|| e.rentAnchor.clone()).unwrap_or_else(|| e.rentIdx.clone())); }
        {
            let cpi = o(e.cpi, 1.0);
            let ip = e.inPlaceReal.as_mut().unwrap();
            let v = gm(ip, k).unwrap_or(f64::NAN);
            put(ip, k, v + get(LEASE_ROLL, k) * (eff_now / max(0.35, cpi) - v));
        }

        if e.jobsFilled0.is_none() && e.history.len() > 1 && o(e.jobs, 0.0) > 0.0 { e.jobsFilled0 = e.jobs; }
        let driver = {
            let eco = e.eco.as_ref();
            let eco0 = e.eco0.as_ref();
            if mf {
                match (eco.and_then(|d| d.islandWant), eco0.and_then(|d| d.islandWant)) {
                    (Some(w), Some(w0)) if t(Some(w0)) => max(0.05, w.0 / w0.0),
                    _ => 1.0,
                }
            } else {
                match (eco.and_then(|d| d.floorSf.as_ref()), eco0.and_then(|d| d.floorSf.as_ref()).and_then(|f| f.get(k)).copied()) {
                    (Some(fs), Some(f0)) if t(Some(f0)) => max(0.05, gm(fs, k).unwrap_or(0.0) / f0.0),
                    _ => 1.0,
                }
            }
        };
        {
            let cd = e.classDrv.get_or_insert_with(JsMap::new);
            let prev_d = gm(cd, k).unwrap_or(driver);
            put(cd, k, driver);
            let g = if prev_d > 0.0 { driver / prev_d - 1.0 } else { 0.0 };
            let ct = e.classDrvTrend.get_or_insert_with(JsMap::new);
            let tr = match gm(ct, k) { Some(v) => v, None => { put(ct, k, g); g } };
            put(ct, k, tr + (g - tr) / 60.0);
            let sm = gm(&e.sectorMom, k).unwrap_or(f64::NAN);
            put(&mut e.sectorMom, k, clamp(sm + (MOM_UNITS * (g - tr) - sm) / 6.0, -0.02, 0.02));
            if e.sectorPhase.is_none() {
                let mut m = JsMap::new();
                for c in BUILT_CLASSES { m.set(c, EconIndustryPhaseEntry::Steady); }
                e.sectorPhase = Some(m);
            }
            let mom = gm(&e.sectorMom, k).unwrap();
            let ph = if mom > 0.006 { "boom" } else if mom < -0.006 { "bust" } else { "steady" };
            let sp = e.sectorPhase.as_mut().unwrap();
            if sp.get(k).map(|p| p.as_str()) != Some(ph) {
                sp.set(k, EconIndustryPhaseEntry::from_js(ph).unwrap());
                if ph != "steady" {
                    let kind = if owns { if ph == "boom" { "event" } else { "warn" } } else { "info" };
                    let label = get(SECTOR_LABEL, k);
                    let text = if ph == "boom" { format!("{label} upturn: tenants expanding.") } else { format!("{label} demand softening.") };
                    push_news(s, kind, text, None);
                }
            }
        }
        let e = &mut s.econ;
        assert!(SWANS_OFF, "tickEcon: swanClassLevel is ported only with the swans off");
        let swan_lvl = 1.0 * om(&e.swanSpace, k).unwrap_or(1.0);
        if !mf { put(e.spaceLvl.get_or_insert_with(JsMap::new), k, swan_lvl); }
        // (let, cap, seek, excess) of the firms on the map
        let firms: Option<(f64, f64, f64, Option<f64>)> = if !mf {
            e.streetSpace.as_ref().and_then(|m| m.get(k)).map(|f| (f.r#let.0, f.cap.0, f.seek.0, f.excess.map(|x| x.0)))
        } else {
            e.flatSpace.as_ref().map(|f| (f.r#let.0, f.cap.0, f.seek.0, None))
        };
        let p_sf = e.playerNow.as_ref().and_then(|p| gm(&p.sf, k));
        let p_now = e.playerNow.as_ref().and_then(|p| gm(&p.occ, k));
        let off_share = firms.map_or(0.0, |f| max(0.0, 1.0 - (f.1 + p_sf.unwrap_or(0.0)) / max(1.0, gm(&e.stock, k).unwrap())));
        let firms_only = firms.is_some();
        let base = om(&e.baseStock, k).unwrap_or_else(|| get(CITY_STOCK, k)) * (1.0 - get(OPENING_VAC, k));
        let reanchor = !mf && om(&e.offRef, k).is_none();
        let off_want_prev = om(&e.offWant, k);
        let mut off_idx = driver * swan_lvl;
        let target_raw;
        if mf { target_raw = base * driver * swan_lvl; } else {
            let f = if firms.is_some() { max(0.02, off_share) } else { 1.0 };
            let w = e.eco.as_ref().and_then(|d| d.workSf.as_ref()).and_then(|m| gm(m, k));
            let w0 = e.eco0.as_ref().and_then(|d| d.workSf.as_ref()).and_then(|m| gm(m, k));
            let work = match (w, w0) { (Some(w), Some(w0)) if t(Some(JsNum(w))) && t(Some(JsNum(w0))) => max(0.05, w / w0), _ => 1.0 };
            off_idx = work * swan_lvl;
            let r = match om(&e.offRef, k) {
                Some(r) => r,
                None => {
                    let r = if firms.is_some() {
                        e.offMap.as_ref().and_then(|m| m.get(k)).map(|m| m.occ.0)
                            .unwrap_or_else(|| om(&e.aggOcc, k).unwrap_or_else(|| gm(&e.occupied, k).unwrap()) * f)
                    } else { gm(&e.occupied, k).unwrap() };
                    put(e.offRef.get_or_insert_with(JsMap::new), k, r);
                    r
                }
            };
            if e.offRef.is_none() { e.offRef = Some(JsMap::new()); }
            let want = r * work * swan_lvl;
            put(e.offWant.get_or_insert_with(JsMap::new), k, want);
            target_raw = want / f;
        }
        if e.darkSf.is_none() { e.darkSf = Some(zero4()); }
        let housable = housable_stock(e, k);
        let search_fringe = between_tenants_sf(gm(&e.occupied, k).unwrap_or(0.0), k, e);
        let pool_target = min(target_raw, housable + search_fringe);
        if e.pool.is_none() { e.pool = Some(e.occupied.clone()); }
        {
            let pool = e.pool.as_mut().unwrap();
            let p = gm(pool, k).unwrap_or(f64::NAN);
            let p = p + (pool_target - p) / get(DEMAND_FORM_M, k);
            put(pool, k, p - 0.25 * max(0.0, p - housable * 1.02));
        }

        let mut absorb = 0.0;
        if let Some((f_let, f_cap, f_seek, _)) = firms {
            let before = gm(&e.occupied, k).unwrap() + om(&cleared, k).unwrap_or(0.0);
            let on_map = f_cap + p_sf.unwrap_or(0.0);
            let let_map = f_let + p_now.unwrap_or(0.0);
            let off_sf = max(0.0, gm(&e.stock, k).unwrap() - on_map);
            let first_count = e.offMap.as_ref().and_then(|m| m.get(k)).is_none();
            if first_count {
                let initial = initial_off_map(e, k, off_sf, off_share, off_idx);
                e.offMap.get_or_insert_with(JsMap::new).set(k, initial);
            }
            let (mut occ, mut need, idx0) = { let m = e.offMap.as_ref().unwrap().get(k).unwrap(); (m.occ.0, m.need.0, m.idx.0) };
            let r = if reanchor || !(idx0 > 0.0) { 1.0 } else { off_idx / idx0 };
            let d_need = need * (r - 1.0);
            if k == "industrial" {
                let av_map = max(0.0, on_map - let_map);
                let av_off = max(0.0, off_sf - occ);
                let to_map = av_map / max(1.0, av_map + av_off);
                let reloc = occ * SHED_MOVE / 60.0;
                let mut lost = 0.0;
                for f in e.streetFailed.iter().flatten() {
                    if f.m.0 == month && f.r#use.as_str() == k && f.reloc == Some(true) { lost += f.sf.0; }
                }
                // the firms looking for a first home: fid -> the feet it wants (a Map: the last write wins, the first sets the order)
                let mut looking: Vec<(f64, f64)> = Vec::new();
                for sk in e.seekers.iter().flatten() {
                    if sk.r#use.as_str() == k && sk.why.as_str() == "new" && !sk.from.as_ref().is_some_and(|f| !f.is_empty()) {
                        match looking.iter_mut().find(|(f, _)| *f == sk.fid.0) { Some(x) => x.1 = sk.want.0, None => looking.push((sk.fid.0, sk.want.0)) }
                    }
                }
                let has = |fid: f64| looking.iter().any(|(f, _)| *f == fid);
                let mut pend = e.offMap.as_mut().unwrap().get_mut(k).unwrap().pend.take().unwrap_or_default();
                let mut back = 0.0;
                let mut housed: Option<std::collections::HashSet<u64>> = None;
                let ids: Vec<String> = pend.keys().map(|x| x.to_string()).collect();
                for id in ids {
                    let fid = js_num(&id);
                    if has(fid) { continue; }
                    if housed.is_none() {
                        let mut h = std::collections::HashSet::new();
                        for (_, roll) in e.streetRolls.iter().flat_map(|m| m.0.iter()) { for tn in &roll.t { if let Some(f) = tn.fid { h.insert(f.0.to_bits()); } } }
                        for (_, hd) in &s.holdings.0 { for tn in &hd.tenants { if let Some(f) = tn.fid { h.insert(f.0.to_bits()); } } }
                        housed = Some(h);
                    }
                    if !housed.as_ref().unwrap().contains(&fid.to_bits()) { back += pend.get(&id).unwrap().0; }
                    pend.remove(&id);
                }
                for sk in e.seekers.iter().flatten() {
                    let key = crate::fmt::number_to_string(sk.fid.0);
                    if has(sk.fid.0) && (sk.since.0 == month || pend.get(&key).is_some()) { pend.set(&key, sk.want); }
                }
                need = max(0.0, need - (if occ > 0.0 { reloc * need / occ } else { 0.0 }) + min(0.0, d_need)
                    + (reloc + max(0.0, d_need)) * (1.0 - to_map) + lost + back);
                occ -= reloc;
                put(e.offWant.get_or_insert_with(JsMap::new), k, off_want_prev.unwrap_or(need) + d_need);
                e.offMap.as_mut().unwrap().get_mut(k).unwrap().pend = Some(pend);
            } else { need += d_need; }
            let room = max(0.0, off_sf - between_tenants_sf(occ, k, e) - occ);
            let gap_off = need - occ;
            occ += if gap_off > 0.0 { min(room, gap_off / get(MOVE_IN_M, k)) } else { gap_off / get(MOVE_OUT_M, k) };
            occ = clamp(occ, 0.0, off_sf);
            let unmet = need - occ - max(0.0, off_sf - between_tenants_sf(occ, k, e) - occ);
            if unmet > 0.0 { need -= 0.25 * unmet; }
            {
                let m = e.offMap.as_mut().unwrap().get_mut(k).unwrap();
                m.occ = JsNum(occ); m.need = JsNum(need); m.idx = JsNum(off_idx);
            }
            put(&mut e.occupied, k, min(gm(&e.stock, k).unwrap(), let_map + occ));
            let occ_k = gm(&e.occupied, k).unwrap();
            absorb = if first_count { 0.0 } else { occ_k - before };
            put(e.pool.as_mut().unwrap(), k, occ_k + f_seek + max(0.0, need - occ));
            if let Some(p) = p_now { put(e.playerOcc.get_or_insert_with(zero4), k, p); }
        } else if let Some(p) = p_now {
            let o0 = gm(&e.occupied, k).unwrap();
            let v = match om(&e.playerOcc, k) {
                Some(prev) => max(0.0, o0 + (p - prev)),
                None => max(0.0, o0 + p - p_sf.unwrap_or(0.0) * (o0 / max(1.0, gm(&e.stock, k).unwrap()))),
            };
            put(&mut e.occupied, k, v);
            put(e.playerOcc.get_or_insert_with(zero4), k, p);
        }
        if !firms_only {
            if !mf {
                let share = if e.streetRolls.is_some() { 0.0 } else {
                    super::tenant::tick_street_tenants(e, k, super::tables::get(SECTOR_CLASSES, k).unwrap_or(&[]), month)
                };
                if share > 0.0 {
                    let o0 = gm(&e.occupied, k).unwrap();
                    let street = max(0.0, o0 - p_now.unwrap_or(0.0));
                    let shed = street * share;
                    put(&mut e.occupied, k, o0 - shed);
                    let pool = e.pool.as_mut().unwrap();
                    put(pool, k, max(0.0, gm(pool, k).unwrap() - shed));
                    add(e.failedSf.get_or_insert_with(zero4), k, shed);
                }
            }
            let occ = gm(&e.occupied, k).unwrap();
            let gap_sf = gm(e.pool.as_ref().unwrap(), k).unwrap() - occ;
            let noise = rrange(s, -0.0005, 0.0005);
            let e = &mut s.econ;
            absorb = clamp(gap_sf / (if gap_sf > 0.0 { get(MOVE_IN_M, k) } else { get(MOVE_OUT_M, k) }), -0.03 * occ, 0.03 * occ) + occ * noise;
            let in_transit = between_tenants_sf(occ, k, e);
            let player_dark = match p_now { Some(p) => max(0.0, p_sf.unwrap_or(0.0) - p), None => 0.0 };
            let street_cap = max(p_now.unwrap_or(0.0), housable - in_transit - player_dark);
            let next = clamp(occ + absorb, 0.0, max(street_cap, min(occ, housable)));
            put(&mut e.occupied, k, if next > street_cap { next - 0.5 * (next - street_cap) } else { next });
        }
        let e = &mut s.econ;
        read_space(e, k, SUBLET_TAU, month);
        {
            let vac = gm(&e.cityVac, k).unwrap_or_else(|| get(OPENING_VAC, k));
            let lu = lease_up_months_of(e, k, 0.0, 0.0, vac, false);
            let ds = e.darkSf.as_mut().unwrap();
            let v = om(&Some(ds.clone()), k).unwrap_or(0.0);
            put(ds, k, max(0.0, v * (1.0 - 1.0 / max(1.0, lu))));
        }
        let stock_k = gm(&e.stock, k).unwrap();
        let st = e.structTight.get_or_insert_with(zero4);
        put(st, k, max(0.0, (target_raw - housable) / max(1.0, stock_k)));
        if let Some((_, _, f_seek, _)) = firms {
            let v = max(0.0, (f_seek - max(0.0, housable - gm(&e.occupied, k).unwrap())) / max(1.0, stock_k));
            put(e.structTight.as_mut().unwrap(), k, v);
        }
        let a12 = gm(&e.absorb12, k).unwrap_or(f64::NAN);
        put(&mut e.absorb12, k, a12 * (11.0 / 12.0) + absorb);
        put(month_abs, k, absorb);
        put(month_comp, k, delivered);
    }
}

// ---------------------------------------------------------------- the cause ledger's pointers and the month's reads (why.ts, whyReads.ts, space.ts)

/// whyGet (why.ts): the event with this id, while the ledger holds it.
pub(crate) fn why_get(s: &GameState, id: Option<f64>) -> Option<&WhyEvent> {
    let l = s.why.as_ref()?;
    let id = id.filter(|x| t(Some(JsNum(*x))))?;
    if l.ev.is_empty() { return None; }
    let at = id - l.ev[0].id.0;
    if at >= 0.0 && at.fract() == 0.0 { if let Some(e) = l.ev.get(at as usize) { if e.id.0 == id { return Some(e); } } }
    l.ev.iter().find(|x| x.id.0 == id)
}
/// whyMark (why.ts): a named pointer to the event behind a number on screen.
pub fn why_mark(s: &mut GameState, name: &str, id: Option<f64>) -> Option<f64> {
    if let Some(i) = id.filter(|x| t(Some(JsNum(*x)))) {
        s.why.get_or_insert_with(|| WhyLedger { next: JsNum(1.0), ev: Vec::new(), key: JsMap::new() }).key.set(&format!("@{name}"), JsNum(i));
    }
    id
}
/// whyAt (why.ts): the event a named pointer holds, while the ledger still has it.
pub fn why_at(s: &GameState, name: &str) -> Option<f64> {
    let id = s.why.as_ref().and_then(|l| l.key.get(&format!("@{name}"))).map(|v| v.0);
    match id { Some(i) if t(Some(JsNum(i))) && why_get(s, Some(i)).is_some() => Some(i), _ => None }
}
/// prevOf (whyReads.ts): the last value a mark was written at, and when.
fn prev_of(s: &GameState, mark: &str, field: &str) -> Option<(f64, f64)> {
    let e = why_get(s, why_at(s, mark))?;
    let v = e.n.as_ref()?.get(field)?;
    Some((v.0, e.m.0))
}
/// monthLabel (types.ts)
pub fn month_label(m: f64) -> String {
    const NAMES: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    // MONTH_NAMES[i]: undefined for a NaN or fractional month, as JavaScript reads an array
    let i = ((m % 12.0) + 12.0) % 12.0;
    let name = if i.fract() == 0.0 && (0.0..12.0).contains(&i) { NAMES[i as usize] } else { "undefined" };
    format!("{} {}", name, number_to_string(2000.0 + (m / 12.0).floor()))
}
fn sgn_pct(x: f64, d: u32) -> String { format!("{}{}%", if x >= 0.0 { "+" } else { "\u{2212}" }, to_fixed((x * 100.0).abs(), d)) }
fn k_sf(sf: f64) -> String { if sf >= 1e6 { format!("{}M", to_fixed(sf / 1e6, 1)) } else { format!("{}k", number_to_string(round(sf / 1000.0))) } }
fn nmap(pairs: &[(&str, f64)]) -> JsMap<JsNum> { let mut m = JsMap::new(); for (k, v) in pairs { m.set(k, JsNum(*v)); } m }
fn ev(k: &str, a: &str, aid: Option<&str>, name: Option<&str>, n: JsMap<JsNum>, t: String) -> Ev {
    let mut e = Ev::new(k, t);
    e.a = WhyEventA::from_js(a); e.aid = aid.map(Into::into); e.name = name.map(Into::into); e.n = Some(n);
    e
}

/// availability (space.ts): vacant feet plus sublet, of the stock.
pub fn availability(e: &Econ, k: &str) -> f64 {
    let stock = gm(&e.stock, k).unwrap_or_else(|| get(CITY_STOCK, k));
    gm(&e.cityVac, k).unwrap_or_else(|| get(OPENING_VAC, k)) + om(&e.sublet, k).unwrap_or(0.0) / max(1.0, stock)
}
fn avail_yoy(e: &Econ, k: &str) -> f64 {
    let h = &e.history;
    let then = if h.len() >= 13 { h[h.len() - 13].avail.as_ref().and_then(|a| gm(a, k)) } else { None };
    match then { None => 0.0, Some(t) => availability(e, k) - t }
}
/// space.ts packageOf: the share of the face rent the market's package gives back.
pub fn package_of(e: &Econ, k: &str) -> f64 {
    let face = gm(&e.rentIdx, k).unwrap_or(0.0);
    let eff = om(&e.effRentIdx, k).unwrap_or(face);
    if face > 0.0 { max(0.0, 1.0 - eff / face) } else { 0.0 }
}
/// space.ts realEffRentYoy: real effective rent now against twelve months ago (0 before a year of record).
pub fn real_eff_rent_yoy(e: &Econ, k: &str) -> f64 {
    let h = &e.history;
    let then = if h.len() >= 13 { Some(&h[h.len() - 13]) } else { None };
    let eff_then = then.and_then(|t| om(&t.effRent, k).or_else(|| om(&t.rent, k)));
    let (Some(t), Some(et)) = (then, eff_then) else { return 0.0 };
    if !(et != 0.0 && !et.is_nan() && et > 0.0) { return 0.0; }
    let now = om(&e.effRentIdx, k).or_else(|| gm(&e.rentIdx, k)).unwrap_or(0.0) / max(0.01, o(e.cpi, 1.0));
    now / (et / max(0.01, o(t.cpi, 1.0))) - 1.0
}
/// space.ts marketBalance: (state, soft, pkg, availCh, rentCh, note) — who has the whip hand, read off what the market is doing.
pub fn market_balance(e: &Econ, k: &str) -> (&'static str, bool, f64, f64, f64, &'static str) {
    let (pkg, avail_ch, rent_ch) = (package_of(e, k), avail_yoy(e, k), real_eff_rent_yoy(e, k));
    let year = e.history.len() >= 13;
    let (tighter, looser) = (avail_ch < -0.01, avail_ch > 0.01);
    let (up, down) = (rent_ch > 0.01, rent_ch < -0.01);
    // (a shortage also needs less space on offer than the class's long-run average, OPENING_VAC: rents can climb out of a slump with a sixth of it empty)
    let state = if !year { "balanced" }
        else if pkg >= 0.12 && looser && down { "glut" }
        else if (up && !looser) || (tighter && !down) { if rent_ch > 0.05 && avail_ch <= 0.0 && availability(e, k) < get(OPENING_VAC, k) { "acute shortage" } else { "landlord's market" } }
        else if (down && !tighter) || (looser && !up) { "tenant's market" }
        else { "balanced" };
    let note = match state {
        "acute shortage" => "Real rents are rising fast and space is getting scarcer. Most sites are worth building on, which often leads to oversupply.",
        "landlord's market" => "Real rents are rising or space is getting scarcer. Landlords can raise rents and cut concessions, and new buildings have demand waiting.",
        "balanced" => "Rents are tracking inflation. A new building has to work at today's rents.",
        "tenant's market" => "Real rents are slipping or vacancy is rising. Expect concessions, longer downtime and slower lease-up. Building on spec is a bet on a recovery.",
        _ => "Supply is well ahead of demand. Face rents hold at first, then drop. New construction will not work until the excess is absorbed.",
    };
    (state, state == "tenant's market" || state == "glut", pkg, avail_ch, rent_ch, note)
}
pub(crate) fn months_of_supply(e: &Econ, k: &str) -> Option<f64> {
    let stock = gm(&e.stock, k).unwrap_or_else(|| get(CITY_STOCK, k));
    let vacant = stock * availability(e, k);
    let pipe = gm(&e.pipeline, k).unwrap_or(0.0);
    let pace = gm(&e.absorb12, k).unwrap_or(0.0) / 12.0;
    if pace <= 0.0 { return None; }
    Some((vacant + pipe) / pace)
}
/// whyVacancy (whyReads.ts): a class's availability, once a month.
pub fn why_vacancy(s: &mut GameState, k: &str) -> f64 {
    let key = format!("vac:{k}:{}", number_to_string(s.month.0));
    why_once(s, &key, |s| {
        let e = &s.econ;
        let vac = availability(e, k);
        let stock = gm(&e.stock, k).unwrap_or(0.0);
        let (yoy, pkg, mos) = (avail_yoy(e, k), package_of(e, k), months_of_supply(e, k));
        let p = prev_of(s, &format!("vac:{k}"), "vac");
        let ps = prev_of(s, &format!("vac:{k}"), "stock");
        let since = match p { Some((v, m)) => format!(", {}{} pts since {}", if vac - v >= 0.0 { "+" } else { "\u{2212}" }, to_fixed(((vac - v) * 100.0).abs(), 1), month_label(m)), None => String::new() };
        let built = match ps { Some((v, _)) if stock - v > 0.0 => format!(" \u{b7} {} sf delivered since", k_sf(stock - v)), _ => String::new() };
        let pipe_k = gm(&e.pipeline, k).unwrap_or(0.0);
        let pipe = if pipe_k > 0.0 { format!(" \u{b7} {} sf being built", k_sf(pipe_k)) } else { String::new() };
        let label = get(SECTOR_LABEL, k);
        let mos_t = match mos { None => "negative absorption".to_string(), Some(m) => format!("{} month{} of supply", number_to_string(round(m)), if round(m) == 1.0 { "" } else { "s" }) };
        ev("market.vacancy", "trade", Some(k), Some(label),
            nmap(&[("vac", vac), ("yoy", yoy), ("pkg", pkg), ("mos", mos.unwrap_or(-1.0)), ("stock", stock), ("pipeline", pipe_k)]),
            format!("{label} availability {}% ({}{} pts on a year \u{b7} concessions {}% of face rent \u{b7} {mos_t}){since}{built}{pipe}",
                to_fixed(vac * 100.0, 1), if yoy >= 0.0 { "+" } else { "\u{2212}" }, to_fixed((yoy * 100.0).abs(), 1), to_fixed(pkg * 100.0, 1)))
    }, |s| vec![why_town(s), Some(why_nation(s))])
}

/// industryOfFirm (economy.ts)
pub(super) fn industry_of_firm(s: &GameState, fid: Option<f64>, ind: Option<f64>) -> Option<f64> {
    if let Some(i) = ind { return Some(i); }
    let ec = s.economy.as_ref()?;
    let fid = fid?;
    let n = ec.L.slot.n.0 as usize;
    // ids[k] === fid; past an array's end JavaScript reads undefined
    for k in 0..n {
        if k < ec.f.id.len() && ec.f.id.get(k) == fid { return if k < ec.f.ind.len() { Some(ec.f.ind.get(k)) } else { None }; }
    }
    None
}

/// noteReads (whyReads.ts): once a month, after the month has settled, write what moved past its step.
fn note_reads(s: &mut GameState) {
    let yearly = s.month.0 % 12.0 == 0.0;
    for k in BUILT_CLASSES {
        let p = prev_of(s, &format!("vac:{k}"), "vac");
        if p.is_none() || yearly || (availability(&s.econ, k) - p.unwrap().0).abs() >= 0.005 {
            let id = why_vacancy(s, k);
            why_mark(s, &format!("vac:{k}"), Some(id));
        }
    }
    {
        let r = om(&Some(s.econ.rentIdx.clone()), "multifamily").unwrap_or(0.0);
        let p = prev_of(s, "rent:multifamily", "rent");
        if r > 0.0 && (p.is_none() || p.is_some_and(|(v, _)| v > 0.0 && (r / v - 1.0).abs() >= 0.01)) {
            let ch = match p { Some((v, _)) if v > 0.0 => r / v - 1.0, _ => 0.0 };
            let label = get(SECTOR_LABEL, "multifamily");
            let t = format!("Apartment rent ${}/sf a year{} \u{b7} availability {}%", to_fixed(r, 2),
                p.map_or(String::new(), |(_, m)| format!(", {} since {}", sgn_pct(ch, 1), month_label(m))), to_fixed(availability(&s.econ, "multifamily") * 100.0, 1));
            let e = ev("market.rent", "trade", Some("multifamily"), Some(label), nmap(&[("rent", r), ("ch", ch)]), t);
            let c0 = why_at(s, "vac:multifamily").or_else(|| Some(why_vacancy(s, "multifamily")));
            let c1 = why_town(s);
            let c2 = Some(why_nation(s));
            let id = why(s, e, &[c0, c1, c2]);
            why_mark(s, "rent:multifamily", Some(id));
        }
    }
    {
        let w = o(s.econ.wageIdx, 0.0);
        let p = prev_of(s, "wage", "wage");
        if w > 0.0 && (p.is_none() || yearly || (w / p.unwrap().0 - 1.0).abs() >= 0.015) {
            let ch = p.map_or(0.0, |(v, _)| w / v - 1.0);
            let un = o(s.econ.unemployment, 0.0);
            let nu = s.econ.nat.as_ref().map_or(0.0, |n| n.unemp.0);
            let t = format!("Local pay {} \u{b7} {}% unemployed here, {}% nationally",
                p.map_or_else(|| format!("index {}", to_fixed(w, 2)), |(_, m)| format!("{} since {}", sgn_pct(ch, 1), month_label(m))),
                to_fixed(un * 100.0, 1), to_fixed(nu * 100.0, 1));
            let e = ev("city.pay", "city", None, None, nmap(&[("wage", w), ("ch", ch), ("unemp", un), ("natUnemp", nu)]), t);
            let c = [why_town(s), Some(why_nation(s))];
            let id = why(s, e, &c);
            why_mark(s, "wage", Some(id));
        }
    }
    {
        let c = s.econ.costIdx.0;
        let p = prev_of(s, "cost", "cost");
        if c > 0.0 && (p.is_none() || yearly || (c / p.unwrap().0 - 1.0).abs() >= 0.02) {
            let ch = p.map_or(0.0, |(v, _)| c / v - 1.0);
            let mk = s.econ.gcs.as_ref().map_or(0.0, |g| g.idx.0);
            let pm = prev_of(s, "cost", "markup");
            let trades = super::contractors::why_trades(s);
            let markup_moved = pm.map_or(0.0, |(v, _)| (mk - v).abs());
            let inputs = match p { Some((v, _)) => (c / (1.0 + mk)) / (v / (1.0 + pm.map_or(mk, |x| x.0))) - 1.0, None => 0.0 };
            let t = format!("Construction cost {} \u{b7} materials and labor {} \u{b7} contractors bid {}% over direct cost",
                p.map_or_else(|| format!("index {}", to_fixed(c, 2)), |(_, m)| format!("{} since {}", sgn_pct(ch, 1), month_label(m))),
                sgn_pct(inputs, 1), to_fixed(mk * 100.0, 1));
            let e = ev("construction.cost", "trade", None, Some("construction"), nmap(&[("cost", c), ("ch", ch), ("markup", mk), ("inputs", inputs)]), t);
            let causes = if inputs.abs() > markup_moved {
                let a = why_at(s, "wage"); [a, Some(trades), Some(why_nation(s))]
            } else {
                let a = why_at(s, "wage"); [Some(trades), a, Some(why_nation(s))]
            };
            let id = why(s, e, &causes);
            why_mark(s, "cost", Some(id));
        }
    }
    {
        let l = s.econ.landIdx.0;
        let p = prev_of(s, "land", "land");
        if l > 0.0 && (p.is_none() || yearly || (l / p.unwrap().0 - 1.0).abs() >= 0.03) {
            let e0 = &s.econ;
            let ch = p.map_or(0.0, |(v, _)| l / v - 1.0);
            let bd = o(e0.buildDemand, 1.0);
            let book = max(0.0, bd) / max(1e-6, e0.buildNorm.map_or(bd, |v| v.0));
            let rent = why_at(s, "rent:office");
            let cost = why_at(s, "cost");
            let pr = prev_of(s, "land", "rent");
            let pc = prev_of(s, "land", "cost");
            let rent_now = om(&e0.effRentIdx, "office").unwrap_or_else(|| gm(&e0.rentIdx, "office").unwrap());
            let cost_now = e0.costIdx.0;
            let d_r = pr.map_or(0.0, |(v, _)| rent_now / v - 1.0);
            let d_c = pc.map_or(0.0, |(v, _)| cost_now / v - 1.0);
            let t = format!("Land {} \u{b7} office rent {}, build cost {} \u{b7} builders bidding {}x a normal year",
                p.map_or_else(|| format!("index {}", to_fixed(l * 100.0, 0)), |(_, m)| format!("{} since {}", sgn_pct(ch, 1), month_label(m))),
                sgn_pct(d_r, 1), sgn_pct(d_c, 1), to_fixed(book, 1));
            let e = ev("land.month", "trade", None, Some("land"), nmap(&[("land", l), ("ch", ch), ("rent", rent_now), ("cost", cost_now), ("builders", book)]), t);
            let n = Some(why_nation(s));
            let causes = if d_r.abs() >= d_c.abs() { [rent, cost, n] } else { [cost, rent, n] };
            let id = why(s, e, &causes);
            why_mark(s, "land", Some(id));
        }
    }
    if s.month.0 % 3.0 == 0.0 {
        let mut inds: Vec<f64> = Vec::new();
        for (_, h) in &s.holdings.0 {
            for tn in &h.tenants {
                if let Some(i) = industry_of_firm(s, tn.fid.map(|x| x.0), tn.ind.map(|x| x.0)) { if !inds.contains(&i) { inds.push(i); } }
            }
        }
        for i in inds { why_industry(s, i as usize); }
    }
    {
        let r = s.econ.indexRate.0;
        let p = prev_of(s, "rate", "rate");
        if r.is_finite() && (p.is_none() || yearly || (r - p.unwrap().0).abs() >= 0.25) {
            let pol = s.econ.nat.as_ref().map_or(0.0, |n| n.policy.0);
            let t = format!("Base rate {}%{} \u{b7} the central bank at {}%", to_fixed(r, 2),
                p.map_or(String::new(), |(v, m)| format!(", {}{} pts since {}", if r - v >= 0.0 { "+" } else { "\u{2212}" }, to_fixed((r - v).abs(), 2), month_label(m))), to_fixed(pol, 2));
            let e = ev("rate.base", "nation", None, None, nmap(&[("rate", r), ("ch", p.map_or(0.0, |(v, _)| r - v)), ("policy", pol)]), t);
            let c = [Some(why_nation(s))];
            let id = why(s, e, &c);
            why_mark(s, "rate", Some(id));
        }
    }
}

/// `+x.toFixed(n)`
fn fx(x: f64, n: u32) -> f64 { js_num(&to_fixed(x, n)) }
fn fx4(m: &JsMap<JsNum>, n: u32, f: impl Fn(&str, f64) -> f64) -> JsMap<JsNum> {
    let mut o = JsMap::new();
    for k in BUILT_CLASSES { o.set(k, JsNum(fx(f(k, gm(m, k).unwrap_or(f64::NAN)), n))); }
    o
}
fn round4(m: &JsMap<JsNum>) -> JsMap<JsNum> { let mut o = JsMap::new(); for k in BUILT_CLASSES { o.set(k, JsNum(round(gm(m, k).unwrap_or(0.0)))); } o }

/// recordHistory (market.ts): the month's line in the city's record.
/// `abs`/`comp` None: the line written without the month's flows (restampOpeningHistory).
pub fn record_history(e: &mut Econ, q: f64, abs: Option<&JsMap<JsNum>>, comp: Option<&JsMap<JsNum>>) {
    let sub = e.sublet.clone();
    let stock = e.stock.clone();
    let p = EconHistoryPoint {
        q: JsNum(q),
        indexRate: JsNum(fx(e.indexRate.0, 2)),
        policy: e.nat.as_ref().map(|n| JsNum(fx(n.policy.0, 2))),
        rateRegime: e.rateRegime.map(|v| JsNum(fx(v.0, 2))),
        landIdx: JsNum(fx(e.landIdx.0, 4)),
        costIdx: Some(JsNum(fx(e.costIdx.0, 4))),
        inflExp: e.inflExp.map(|v| JsNum(fx(v.0, 5))),
        cycleDev: JsNum(fx(e.cycleDev.0, 3)),
        capOffice: JsNum(fx(gm(&e.capRate, "office").unwrap_or(f64::NAN), 2)),
        rentOffice: JsNum(fx(gm(&e.rentIdx, "office").unwrap_or(f64::NAN), 2)),
        creditIdx: Some(JsNum(fx(e.creditIdx.0, 3))),
        employIdx: Some(JsNum(fx(e.employIdx.0, 3))),
        population: e.population,
        jobs: e.jobs,
        unemployment: e.unemployment.map(|v| JsNum(fx(v.0, 4))),
        natUnemp: e.nat.as_ref().map(|n| JsNum(fx(n.unemp.0, 4))),
        wageIdx: e.wageIdx.map(|v| JsNum(fx(v.0, 4))),
        natWageIdx: e.natWageIdx.map(|v| JsNum(fx(v.0, 4))),
        natCpi: e.natCpi.map(|v| JsNum(fx(v.0, 4))),
        cpiXS: e.cpiXS.map(|v| JsNum(fx(v.0, 4))),
        outputIdx: e.outputIdx,
        cpi: e.cpi.map(|v| JsNum(fx(v.0, 4))),
        vac: Some(fx4(&e.cityVac, 4, |_, v| v)),
        avail: Some(fx4(&e.cityVac, 4, |k, v| (if v.is_nan() { 0.0 } else { v }) + om(&sub, k).unwrap_or(0.0) / max(1.0, gm(&stock, k).unwrap_or(1.0)))),
        rent: Some(fx4(&e.rentIdx, 2, |_, v| v)),
        effRent: e.effRentIdx.as_ref().map(|m| fx4(m, 2, |_, v| v)),
        cap: Some(fx4(&e.capRate, 2, |_, v| v)),
        abs: abs.map(round4),
        comp: comp.map(round4),
        stock: Some(round4(&e.stock)),
        occupied: Some(round4(&e.occupied)),
    };
    e.history.push(p);
    if e.history.len() > 1260 { e.history.remove(0); }
}

/// measurePropertyVol (market.ts): the trailing ten years' spread (or mean) of each class's yearly change.
fn measure_property_vol(e: &Econ, mean: bool) -> Option<JsMap<JsNum>> {
    let h = &e.history;
    if (h.len() as f64) < VOL_MIN_M + 1.0 { return None; }
    let from = max(VOL_OPENING_M, h.len() as f64 - VOL_WINDOW_M - 12.0) as usize;
    let mut out = JsMap::new();
    for c in BUILT_CLASSES {
        let v = |p: &EconHistoryPoint| -> f64 {
            let rent = p.effRent.as_ref().and_then(|m| gm(m, c)).or_else(|| p.rent.as_ref().and_then(|m| gm(m, c)));
            let cap = p.cap.as_ref().and_then(|m| gm(m, c));
            let tr = |x: Option<f64>| x.is_some_and(|x| x != 0.0 && !x.is_nan());
            if mean { return if tr(rent) && rent.unwrap() > 0.0 { rent.unwrap() } else { f64::NAN }; }
            if tr(rent) && tr(cap) && rent.unwrap() > 0.0 && cap.unwrap() > 0.0 { rent.unwrap() / cap.unwrap() } else { f64::NAN }
        };
        let mut xs = Vec::new();
        let mut i = from + 12;
        while i < h.len() { let (a, b) = (v(&h[i - 12]), v(&h[i])); if a > 0.0 && b > 0.0 { xs.push(log(b / a)); } i += 1; }
        if (xs.len() as f64) < VOL_MIN_M / 2.0 { return None; }
        let m = xs.iter().fold(0.0, |x, y| x + y) / xs.len() as f64;
        let sd = (xs.iter().fold(0.0, |x, y| x + (y - m) * (y - m)) / max(1.0, xs.len() as f64 - 1.0)).sqrt();
        out.set(c, JsNum(fx(if mean { m } else { sd }, 4)));
    }
    Some(out)
}

/// tickEcon (market.ts): the city's month.
pub fn tick_econ(s: &mut GameState) {
    s.econ.m = Some(s.month);
    super::market::tick_swans(s);
    super::nation::tick_nation(s);
    super::dealview::tick_risk_ask(&mut s.econ);
    if s.month.0 >= 0.0 { super::dealview::tick_owners(&mut s.econ); }
    super::market::tick_industry_cycle(s);
    {
        let e = &mut s.econ;
        let step = clamp(1.8 * payroll_growth12(e), -0.08, 0.06);
        let spring = -0.048 * e.cycleDev.0;
        e.cycleDev = JsNum(clamp(e.cycleDev.0 + step + spring, -1.0, 1.0));
    }
    super::market::step_credit(s);
    wages_and_prices(s);
    let mut month_abs = JsMap::new();
    let mut month_comp = JsMap::new();
    secular(s);
    let deliveries = super::supply::settle_supply_deliveries(s);
    break_due_starts(s);
    for p in s.econ.deliveryQueue.iter_mut().flatten() { p.broke = None; }
    space_market(s, &deliveries, &mut month_abs, &mut month_comp);
    s.econ.rentExpCpi = some(o(s.econ.cpi, 1.0));
    {
        let e = &mut s.econ;
        let built0 = max(1.0, o(e.builtSf0, 1.0));
        let built = BUILT_CLASSES.iter().fold(0.0, |a, k| a + gm(&e.stock, k).unwrap_or(0.0));
        let i0 = e.cityIntensity0.or(e.cityIntensity).map_or(1.0, |v| v.0);
        e.cityIntensity = some(clamp(i0 * (built / built0), 0.15, 6.0));
    }
    rents(s);
    {
        let e = &mut s.econ;
        let h12 = if e.history.len() >= 12 { Some(e.history[e.history.len() - 12].clone()) } else { None };
        if e.growthExp.is_none() { e.growthExp = Some(zero4()); }
        for k in BUILT_CLASSES {
            let e = &mut s.econ;
            let then = h12.as_ref().and_then(|h| h.rent.as_ref()).and_then(|r| gm(r, k));
            let hc = h12.as_ref().and_then(|h| h.cpi).map(|v| v.0);
            let real_g12 = match (then, hc) {
                (Some(th), Some(c)) if th != 0.0 && !th.is_nan() && th > 0.0 && c != 0.0 && !c.is_nan() => (gm(&e.rentIdx, k).unwrap() / th) / (o(e.cpi, 1.0) / c) - 1.0,
                _ => 0.0,
            };
            let ge = e.growthExp.as_mut().unwrap();
            let g = gm(ge, k).unwrap_or(f64::NAN);
            put(ge, k, g + (1.0 / 120.0) * (clamp(real_g12, -0.15, 0.15) - g));
            rrange(s, -0.045, 0.045);
        }
    }
    super::capread::tick_cap_read(s);
    rrange(s, -0.003, 0.003);
    super::propmarket::tick_land_read(s);
    build_cost(s);
    {
        let month = s.month.0;
        let e = &mut s.econ;
        record_history(e, month, Some(&month_abs), Some(&month_comp));
        let cm = o(e.creditIdxMean, 1.0);
        e.creditIdxMean = some(cm + (e.creditIdx.0 - o(e.creditIdxMean, 1.0)) / CREDIT_MEMORY_M);
        if month % 12.0 == 0.0 {
            e.landSigma = measure_property_vol(e, false);
            e.landDrift = measure_property_vol(e, true);
        }
    }
    note_reads(s);
    {
        let e = &s.econ;
        let hist = &e.history;
        if hist.len() > 12 {
            let now = gm(&e.cityVac, "office").unwrap_or(0.0);
            let then = hist[hist.len() - 13].vac.as_ref().and_then(|v| gm(v, "office")).unwrap_or(now);
            let dpp = (now - then) * 100.0;
            let cool = s.month.0 - o(e.vacTellM, -999.0) >= 24.0;
            if dpp >= 2.0 && cool {
                s.econ.vacTellM = Some(s.month);
                push_news(s, "rumor", format!("Office vacancy is {} points higher than a year ago. Historically, real rents are lower three years later, with about a third of the decline still to come.", to_fixed(dpp, 1)), None);
            }
        }
    }
}

/// breakDueStarts (supply.ts): the month's starts on the queue, into the month's ground broken.
fn break_due_starts(s: &mut GameState) {
    let month = s.month.0;
    let e = &mut s.econ;
    super::supply::ensure_queue(e);
    for p in e.deliveryQueue.iter_mut().flatten() {
        if p.awaiting != Some(true) || p.startM.0 > month || p.status.as_str() != "active" { continue; }
        let b = e.brokeMonth.get_or_insert_with(zero4);
        for k in BUILT_CLASSES { add(b, k, max(0.0, gm(&p.sfByUse, k).unwrap_or(0.0))); }
        p.awaiting = None;
    }
}

/// market.ts 5244: the month's rent read off the leases, and the cause ledger's mark of it.
fn rents(s: &mut GameState) {
    let month = s.month.0;
    for k in BUILT_CLASSES {
        let e = &mut s.econ;
        if e.concIdx.is_none() { e.concIdx = Some(zero4()); }
        if e.effRentIdx.is_none() { e.effRentIdx = Some(e.rentIdx.clone()); }
        super::market::tick_capitulation(e, k);
        if k == "multifamily" { continue; }
        let before = gm(&e.rentIdx, k).unwrap();
        let ro = filtered_read_out(e, k, month);
        if let Some((face, eff, conc, _, _)) = ro {
            put(&mut e.rentIdx, k, fx(face, 4));
            put(e.effRentIdx.as_mut().unwrap(), k, fx(eff, 4));
            put(e.concIdx.as_mut().unwrap(), k, fx(conc, 4));
        }
        let now = gm(&e.rentIdx, k).unwrap();
        let nom_ch = if before > 0.0 { now / before - 1.0 } else { 0.0 };
        e.rentPath.get_or_insert_with(JsMap::new).set(k, EconRentPathEntry { escalation: JsNum(0.0), drift: JsNum(nom_ch), nomCh: JsNum(nom_ch) });
        let label = get(SECTOR_LABEL, k);
        let rid = match ro {
            Some((_, eff_ro, _, sf, n)) => {
                let eff_idx = gm(e.effRentIdx.as_ref().unwrap(), k).unwrap();
                let t = format!("{label} asking rent ${}/sf, {}{}% this month \u{b7} {} leases in six months, ${} after concessions",
                    to_fixed(now, 2), if nom_ch >= 0.0 { "+" } else { "\u{2212}" }, to_fixed((nom_ch * 100.0).abs(), 1), number_to_string(n), to_fixed(eff_ro, 2));
                let ev0 = ev("market.rent", "trade", Some(k), Some(label), nmap(&[("rent", now), ("eff", eff_idx), ("ch", nom_ch), ("leases", n), ("sf", sf)]), t);
                let c0 = why_at(s, &format!("vac:{k}")).or_else(|| Some(why_vacancy(s, k)));
                let c1 = Some(why_nation(s));
                let id = why(s, ev0, &[c0, c1]);
                why_mark(s, &format!("rent:{k}"), Some(id))
            }
            None => None,
        };
        if let Some((face, eff, _, sf, n)) = ro {
            if nom_ch.abs() >= 0.006 {
                let line = format!("{label} asking rents {} {}% this month: {} leases in the last six months, {}k sf, signed at ${} asking and ${} after concessions.",
                    if nom_ch < 0.0 { "fell" } else { "rose" }, to_fixed((nom_ch * 100.0).abs(), 1), number_to_string(n), to_fixed(sf / 1000.0, 0), to_fixed(face, 2), to_fixed(eff, 2));
                s.econ.rentWhy.get_or_insert_with(JsMap::new).set(k, line.clone());
                if nom_ch.abs() >= 0.012 || (owns_class(s, k) && news_chance(s, &format!("rentwhy:{k}"), 0.22)) {
                    s.news.insert(0, NewsItem { q: s.month, kind: if nom_ch < 0.0 { NewsItemKind::Warn } else { NewsItemKind::Info }, text: line, bbl: None, why: rid.map(JsNum), lease: None });
                }
            }
        }
    }
}

/// market.ts 5390: what is being built, then the cost of building it — inputs, the contractors' month, the index.
fn build_cost(s: &mut GameState) {
    {
        let e = &mut s.econ;
        let (mut pipe, mut stk) = (0.0, 0.0);
        for k in BUILT_CLASSES { pipe += gm(&e.pipeline, k).unwrap_or(0.0); stk += gm(&e.stock, k).unwrap_or_else(|| get(CITY_STOCK, k)); }
        let build_rate = if stk > 0.0 { pipe / stk } else { 0.0 };
        e.buildEma = some(o(e.buildEma, build_rate) + 0.06 * (build_rate - o(e.buildEma, build_rate)));
    }
    const LABOUR_SHARE: f64 = 0.45;
    const TRADES_PRODUCTIVITY: f64 = 0.007;
    let e = &mut s.econ;
    let cpi_now = max(0.35, e.natCpi.or(e.cpi).map_or(1.0, |v| v.0));
    let wage_now = max(0.1, o(e.wageIdx, 1.0));
    let mat_now = cpi_now * exp(MATERIALS_OIL * o(e.oilLn, 0.0));
    let input_growth = match e.costInputsPrev.as_ref() {
        Some(p) => (1.0 - LABOUR_SHARE) * (mat_now / p.mat.map_or(p.cpi.0, |m| m.0) - 1.0) + LABOUR_SHARE * ((wage_now / p.wage.0 - 1.0) - TRADES_PRODUCTIVITY / 12.0),
        None => o(e.inflExp, 0.02) / 12.0,
    };
    e.costInputsPrev = Some(EconCostInputsPrev { cpi: JsNum(cpi_now), wage: JsNum(wage_now), mat: some(mat_now) });
    if let Some(ci) = e.costInputIdx { e.costInputIdx = some(ci.0 * max(0.5, 1.0 + input_growth)); }
    // materials and pay move for their own reasons. A monthly roll was added to them: it is drawn still, so that no other draw shifts
    rrange(s, -0.0012, 0.0012);
    super::contractors::tick_contractors(s);
    let e = &mut s.econ;
    // (a new game's cost stands at its opening until the contractors have a book: citygrowth.rs tick_crews)
    if let (Some(ci), Some(b)) = (e.costInputIdx, e.gcs.as_ref()) { e.costIdx = JsNum(ci.0 * max(0.2, 1.0 + b.idx.0)); }
    e.costShock = some(0.0);
}

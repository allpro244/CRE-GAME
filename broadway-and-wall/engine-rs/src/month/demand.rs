//! demand.ts: where the city wants to be. The blocks and their neighbourhoods
//! (`demandModel`, made once per parcel table), and the month (`tickDemand`):
//! the trades' momentum by block, the public works (stations, parks,
//! bridges) and the lots the city takes for them, construction and the
//! poles, and each block's drift.
use crate::fmath;
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::{
    AssetClass, BooksMonth, BooksYear, CityGovWorksItem, GameState, GameStateCivicLandEntry, GameStateCivicLandEntryKind,
    GameStateLinesItem, GameStateLinesItemKind, NewsItem, NewsItemKind, ParcelRecord,
};
use crate::state::{JsMap, JsNum, Nullable};
use super::appr::BUILT_CLASSES;
use super::lots;
use super::rent;
use super::tables as T;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

fn or(x: Option<&JsNum>, d: f64) -> f64 { match x { Some(v) if !v.0.is_nan() => v.0, _ => d } }
fn nz(x: f64) -> f64 { if x.is_nan() { 0.0 } else { x } }
fn clamp(v: f64, a: f64, b: f64) -> f64 { max(a, min(b, v)) }
fn tab(t: &[(&str, f64)], k: &str) -> f64 { T::get(t, k).unwrap_or(f64::NAN) }
/// An insertion-ordered dictionary of numbers (a JavaScript object of them).
type Dict = Vec<(String, f64)>;
fn dict_add(d: &mut Dict, k: &str, v: f64) { match d.iter_mut().find(|(x, _)| x == k) { Some(e) => e.1 = nz(e.1) + v, None => d.push((k.to_string(), 0.0 + v)) } }

/// hash01 (demand.ts): FNV-1a with a murmur finish, in [0, 1).
pub fn hash01(s: &str) -> f64 {
    let mut h: u32 = 2166136261;
    for c in s.encode_utf16() { h ^= c as u32; h = h.wrapping_mul(16777619); }
    h ^= h >> 16; h = h.wrapping_mul(2246822507);
    h ^= h >> 13; h = h.wrapping_mul(3266489909);
    h ^= h >> 16;
    h as f64 / 4294967296.0
}

pub struct BlockGeom { pub id: String, pub bbls: Vec<String>, pub cx: f64, pub cy: f64, pub land_area: f64, pub base_d: f64, pub neighbours: Vec<(usize, f64)>, pub nb_land_area: f64 }
pub struct DemandModel {
    pub blocks: Vec<BlockGeom>,
    pub block_ix: HashMap<String, usize>,
    /// parcel -> block, in table order
    pub of_bbl: Vec<(String, String)>,
    pub of_bbl_ix: HashMap<String, usize>,
    pub base_stock: HashMap<String, Dict>,
    pub e0: HashMap<String, f64>,
    pub mix0: HashMap<String, f64>,
    /// each block's trade weights, by SECTORS
    pub trades: Vec<Dict>,
    pub land_w: Vec<f64>,
    pub land_w_tot: f64,
    pub ref_jobs: f64, pub ref_pop: f64, pub ref_amen: f64,
    pub sector_share: Dict,
}
impl DemandModel {
    fn block_of(&self, bbl: &str) -> Option<&str> { self.of_bbl_ix.get(bbl).map(|&i| self.of_bbl[i].1.as_str()) }
}

/// contribution: (jobs, residents, amenity) of a class's occupied feet.
fn contribution(cls: &str, sf: f64) -> (f64, f64, f64) {
    match cls {
        "office" => (sf / tab(T::SF_PER_JOB, "office"), 0.0, 0.0),
        "industrial" => (sf / tab(T::SF_PER_JOB, "industrial"), 0.0, 0.0),
        "retail" => (sf / tab(T::SF_PER_JOB, "retail"), 0.0, sf),
        _ => (0.0, sf / 900.0, 0.0),
    }
}
fn emergence_of(j: f64, r: f64, a: f64) -> f64 { let mix = fmath::cbrt(max(0.0, j) * max(0.0, r) * max(0.0, a)); mix / (mix + 0.55) }
fn intensity_of(j: f64, r: f64, a: f64) -> f64 { fmath::cbrt((max(0.0, j) + T::LEG_FLOOR) * (max(0.0, r) + T::LEG_FLOOR) * (max(0.0, a) + T::LEG_FLOOR)) }

/// useOccupancy at mid-cycle (demand.ts MID_CYCLE: an Econ with nothing on it), stabilised.
fn opening_occupancy(rec: &ParcelRecord, use_: &str) -> f64 {
    let dem = if use_ == "retail" { rent::retail_demand_of(rec) } else { rec.demandScore.0 };
    let loc = 0.22 * (rent::demand_idx(nz(dem)) - 0.62);
    let age = max(0.0, 2000.0 - if rec.yearBuilt.0 != 0.0 && !rec.yearBuilt.0.is_nan() { rec.yearBuilt.0 } else { 1960.0 });
    let vintage = min(1.7, max(0.5, 0.5 + age / 80.0));
    let vac = tab(T::OPENING_VAC, use_) * (vintage / 1.0);
    clamp(1.0 - vac + loc, 0.28, 0.99)
}

fn trades_of(id: &str, sf: &Dict) -> Dict {
    let get = |c: &str| sf.iter().find(|(k, _)| k == c).map_or(0.0, |x| nz(x.1));
    let mut tot = 0.0;
    for c in BUILT_CLASSES { tot += get(c); }
    tot = max(1.0, tot);
    let mut w: Dict = Vec::new();
    let mut sum = 0.0;
    for k in T::SECTORS {
        let mut v = 0.0;
        for c in BUILT_CLASSES {
            let aff = T::get(T::TRADE_AFFINITY, c).and_then(|m| T::get(m, k)).unwrap_or(1.0);
            v += (get(c) / tot) * aff;
        }
        v = fmath::pow(max(0.0, v) * (0.35 + 1.3 * hash01(&format!("{id}:{k}"))), T::EMP_CONC);
        w.push((k.to_string(), v)); sum += v;
    }
    for e in w.iter_mut() { e.1 /= max(1e-9, sum); }
    w
}

thread_local! { static MODEL: RefCell<Option<Rc<DemandModel>>> = const { RefCell::new(None) }; }
/// The table changed (state::load_parcels).
pub fn forget_table() { MODEL.with(|m| *m.borrow_mut() = None); }

/// demandModel: the blocks, their neighbourhoods and their opening reads.
pub fn demand_model(parcels: &JsMap<ParcelRecord>) -> Rc<DemandModel> {
    if let Some(m) = MODEL.with(|m| m.borrow().clone()) { return m; }
    let m = Rc::new(build_model(parcels));
    MODEL.with(|c| *c.borrow_mut() = Some(m.clone()));
    m
}
fn build_model(parcels: &JsMap<ParcelRecord>) -> DemandModel {
    let n = parcels.len();
    let mut model = DemandModel { blocks: Vec::new(), block_ix: HashMap::new(), of_bbl: Vec::new(), of_bbl_ix: HashMap::new(), base_stock: HashMap::new(),
        e0: HashMap::new(), mix0: HashMap::new(), trades: Vec::new(), land_w: Vec::new(), land_w_tot: 1.0, ref_jobs: 1.0, ref_pop: 1.0, ref_amen: 1.0, sector_share: Vec::new() };
    if n == 0 { return model; }
    let (mut lat0, mut lon0) = (0.0, 0.0);
    for (_, r) in &parcels.0 { lon0 += r.centroid.0.0; lat0 += r.centroid.1.0; }
    lon0 /= n as f64; lat0 /= n as f64;
    let m_lon = T::M_PER_DEG_LAT * fmath::cos((lat0 * std::f64::consts::PI) / 180.0);
    let mut base_occ: HashMap<String, Dict> = HashMap::new();
    let mut acc: Vec<(String, [f64; 4])> = Vec::new();
    let mut acc_ix: HashMap<String, usize> = HashMap::new();
    for (bbl, r) in &parcels.0 {
        let id = r.block.clone();
        model.of_bbl_ix.insert(bbl.clone(), model.of_bbl.len());
        model.of_bbl.push((bbl.clone(), id.clone()));
        let x = (r.centroid.0.0 - lon0) * m_lon;
        let y = (r.centroid.1.0 - lat0) * T::M_PER_DEG_LAT;
        let i = *acc_ix.entry(id.clone()).or_insert_with(|| { acc.push((id.clone(), [0.0; 4])); acc.len() - 1 });
        let a = &mut acc[i].1;
        a[0] += x * r.lotArea.0; a[1] += y * r.lotArea.0; a[2] += r.lotArea.0; a[3] += r.demandScore.0 * r.lotArea.0;
        if r.class != AssetClass::Land && r.bldgArea.0 > 0.0 {
            let st = model.base_stock.entry(id.clone()).or_default();
            let so = base_occ.entry(id.clone()).or_default();
            for (k, share) in lots::mix_of(r) {
                let sf = r.bldgArea.0 * nz(share);
                dict_add(st, &k, sf);
                dict_add(so, &k, sf * opening_occupancy(r, &k));
            }
        }
    }
    for (id, a) in &acc {
        model.block_ix.insert(id.clone(), model.blocks.len());
        model.blocks.push(BlockGeom { id: id.clone(), bbls: Vec::new(), cx: a[0] / max(1.0, a[2]), cy: a[1] / max(1.0, a[2]), land_area: a[2], base_d: a[3] / max(1.0, a[2]), neighbours: Vec::new(), nb_land_area: 0.0 });
    }
    for (bbl, id) in &model.of_bbl { let i = model.block_ix[id]; model.blocks[i].bbls.push(bbl.clone()); }
    let nb = model.blocks.len();
    for b in 0..nb {
        let mut nb_area = 0.0;
        let mut out = Vec::new();
        for o in 0..nb {
            let d = fmath::hypot(&[model.blocks[b].cx - model.blocks[o].cx, model.blocks[b].cy - model.blocks[o].cy]);
            if d > T::REACH_M { continue; }
            let w = if b == o { 1.0 } else { clamp(1.0 - d / T::REACH_M, 0.0, 1.0) };
            out.push((o, w));
            nb_area += model.blocks[o].land_area * w;
        }
        model.blocks[b].neighbours = out;
        model.blocks[b].nb_land_area = max(1.0, nb_area);
    }
    let mut dens: [Vec<f64>; 3] = [Vec::new(), Vec::new(), Vec::new()];
    let mut raw: Vec<(f64, f64, f64)> = Vec::new();
    for b in &model.blocks {
        let (mut j, mut r, mut am) = (0.0, 0.0, 0.0);
        for &(o, w) in &b.neighbours {
            let Some(st) = base_occ.get(&model.blocks[o].id) else { continue };
            for (k, v) in st { let c = contribution(k, nz(*v) * w); j += c.0; r += c.1; am += c.2; }
        }
        let acres = b.nb_land_area / 43_560.0;
        let v = (j / acres, r / acres, am / acres);
        raw.push(v);
        dens[0].push(v.0); dens[1].push(v.1); dens[2].push(v.2);
    }
    let p80 = |arr: &Vec<f64>| { let mut s = arr.clone(); s.sort_by(|x, y| x.partial_cmp(y).unwrap_or(std::cmp::Ordering::Equal)); max(1e-6, *s.get((s.len() as f64 * 0.8).floor() as usize).unwrap_or(&1.0)) };
    model.ref_jobs = p80(&dens[0]); model.ref_pop = p80(&dens[1]); model.ref_amen = p80(&dens[2]);
    for (i, b) in model.blocks.iter().enumerate() {
        let v = raw[i];
        model.e0.insert(b.id.clone(), emergence_of(v.0 / model.ref_jobs, v.1 / model.ref_pop, v.2 / model.ref_amen));
        model.mix0.insert(b.id.clone(), intensity_of(v.0 / model.ref_jobs, v.1 / model.ref_pop, v.2 / model.ref_amen));
    }
    model.land_w_tot = 0.0;
    for b in 0..nb {
        let mut sf: Dict = Vec::new();
        for &(o, w) in &model.blocks[b].neighbours {
            let Some(st) = model.base_stock.get(&model.blocks[o].id) else { continue };
            for (k, v) in st { dict_add(&mut sf, k, nz(*v) * w); }
        }
        model.trades.push(trades_of(&model.blocks[b].id, &sf));
        let mut lv = 0.0;
        for bbl in &model.blocks[b].bbls { if let Some(r) = parcels.get(bbl) { lv += r.lotArea.0 * r.landPsf.0; } }
        model.land_w.push(lv);
        model.land_w_tot += lv;
    }
    model.land_w_tot = max(1.0, model.land_w_tot);
    let mut acc: Dict = Vec::new();
    let mut tot = 0.0;
    for (b, w) in model.blocks.iter().zip(&model.trades) {
        let Some(st) = model.base_stock.get(&b.id) else { continue };
        let mut jobs = 0.0;
        for (c, v) in st { jobs += contribution(c, nz(*v)).0; }
        if jobs <= 0.0 { continue; }
        for k in T::SECTORS { let v = jobs * w.iter().find(|(x, _)| x == k).map_or(0.0, |x| x.1); dict_add(&mut acc, k, v); tot += v; }
    }
    for k in T::SECTORS {
        let v = if tot > 0.0 { acc.iter().find(|(x, _)| x == k).map_or(0.0, |x| x.1) / tot } else { 1.0 / T::SECTORS.len() as f64 };
        model.sector_share.push((k.to_string(), v));
    }
    model
}

// ── the month ───────────────────────────────────────────────────────────

/// The occupied feet by block and class (occupiedStock).
fn occupied_stock(s: &GameState, parcels: &JsMap<ParcelRecord>, model: &DemandModel, stabilised: bool) -> HashMap<String, Dict> {
    let mut out: HashMap<String, Dict> = HashMap::new();
    for (bbl, id) in &model.of_bbl {
        let Some(base) = parcels.get(bbl) else { continue };
        let b = s.built.get(bbl).filter(|b| b.bldgArea.0 > 0.0);
        let rec: std::borrow::Cow<ParcelRecord> = match b {
            Some(b) => { let mut r = base.clone(); r.class = AssetClass::from_js(b.class.as_str()).unwrap(); r.bldgArea = b.bldgArea; r.floors = b.floors; r.yearBuilt = b.yearBuilt; r.mix = b.mix.clone(); std::borrow::Cow::Owned(r) }
            None => std::borrow::Cow::Borrowed(base),
        };
        if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { continue; }
        let h = s.holdings.get(bbl);
        for (cls, share) in lots::mix_of(&rec) {
            let comp_sf = rec.bldgArea.0 * nz(share);
            if comp_sf <= 0.0 { continue; }
            let occ = match h {
                Some(h) => if cls == "multifamily" {
                    match h.occ { Some(o) if !o.0.is_nan() => o.0, _ => rent::use_occupancy(&rec, &s.econ, &cls, true) }
                } else {
                    let mut l = 0.0;
                    for t in &h.tenants { if t.r#use.map_or(cls.as_str(), |u| u.as_str()) == cls { l += nz(t.sf.0); } }
                    min(1.0, l / comp_sf)
                },
                None => rent::use_occupancy(&rec, &s.econ, &cls, stabilised),
            };
            if id.is_empty() { continue; }
            dict_add(out.entry(id.clone()).or_default(), &cls, comp_sf * occ);
        }
    }
    out
}

fn construction_lift(s: &GameState, model: &DemandModel, b: &BlockGeom) -> f64 {
    let month = s.month.0;
    let mut lift = 0.0;
    let mut add = |bbl: &str, sf: f64, start_m: f64, deliver_m: f64| {
        if bbl.is_empty() || sf <= 0.0 || month >= deliver_m { return; }
        let Some(id) = model.block_of(bbl).filter(|i| !i.is_empty()) else { return };
        let Some(&gi) = model.block_ix.get(id) else { return };
        let g = &model.blocks[gi];
        let dist = fmath::hypot(&[b.cx - g.cx, b.cy - g.cy]);
        if dist > T::REACH_M { return; }
        let span = max(1.0, deliver_m - start_m);
        let prog = clamp((month - start_m) / span, 0.0, 1.0);
        let w = clamp(1.0 - dist / T::REACH_M, 0.0, 1.0) * (0.25 + 0.75 * prog);
        lift += w * min(T::CONSTRUCTION_PTS_PER_100K, (sf / 100_000.0) * T::CONSTRUCTION_PTS_PER_100K);
    };
    for (_, d) in &s.developments.0 { add(&d.bbl, d.sf.0, d.startM.0, d.deliverM.0); }
    for j in s.cityJobs.iter().flatten() { if j.orphaned == Some(true) { continue; } add(&j.bbl, j.sf.0, j.startM.0, j.deliverM.0); }
    lift
}
fn pole_lift(s: &GameState, b: &BlockGeom) -> f64 {
    let mut v = 0.0;
    for p in s.poles.iter().flatten() { let d = fmath::hypot(&[p.cx.0 - b.cx, p.cy.0 - b.cy]); v += p.level.0 * fmath::exp(-(d * d) / (2.0 * p.r.0 * p.r.0)); }
    v
}
fn transit_lift(s: &GameState, b: &BlockGeom) -> f64 {
    let m = s.month.0;
    let mut v = 0.0;
    for l in s.lines.iter().flatten() {
        let priced = if m >= l.openM.0 { 1.0 } else if m >= l.openM.0 - 24.0 { T::LINE_DIGGING } else if m >= l.annM.0 { T::LINE_EARLY }
            else if l.rumorM.is_some_and(|r| m >= nz(r.0)) { T::LINE_RUMOR } else { 0.0 };
        if priced == 0.0 { continue; }
        let sig = or(l.sigma.as_ref(), T::LINE_SIGMA);
        let d = fmath::hypot(&[b.cx - l.cx.0, b.cy - l.cy.0]);
        v += l.pts.0 * priced * fmath::exp(-(d * d) / (2.0 * sig * sig));
    }
    v
}

fn tick_employment(s: &mut GameState, model: &DemandModel) {
    let Some(mom) = s.econ.industryMom.clone() else { return };
    let share = |k: &str| model.sector_share.iter().find(|(x, _)| x == k).map_or(1.0 / T::SECTORS.len() as f64, |x| x.1);
    let mut city = 0.0;
    for k in T::SECTORS { city += share(k) * or(mom.get(k), 0.0); }
    let bj = s.blockJ.get_or_insert_with(JsMap::new);
    for (b, w) in model.blocks.iter().zip(&model.trades) {
        let mut m = 0.0;
        for k in T::SECTORS { m += w.iter().find(|(x, _)| x == k).map_or(0.0, |x| x.1) * or(mom.get(k), 0.0); }
        let next = clamp(or(bj.get(&b.id), 0.0) * (1.0 - T::EMP_DECAY) + T::EMP_RESPONSE * (m - city), -T::EMP_CAP, T::EMP_CAP);
        if next.abs() < 0.005 { bj.remove(&b.id); } else { bj.set(&b.id, JsNum(fixed(next, 3))); }
    }
}

fn kind_str(k: Option<GameStateLinesItemKind>) -> &'static str { k.map_or("station", |k| k.as_str()) }
fn news_at(s: &mut GameState, kind: &str, text: String, bbl: Option<String>) {
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js(kind).unwrap(), text, bbl, why: None, lease: None });
}
fn work_opened(kind: &str, n: &str, since: f64) -> String {
    let y = number_to_string(since);
    match kind {
        "park" => format!("The park at {n} opened this morning (first proposed {y})."),
        "bridge" => format!("The {n} bridge opened this morning (first proposed {y})."),
        _ => format!("The {n} station opened this morning (first proposed {y})."),
    }
}
fn work_rumor(kind: &str, n: &str, yrs: f64) -> String {
    let y = number_to_string(yrs);
    match kind {
        "park" => format!("The parks department is sketching a new park at {n}. Unfunded; vote {y} years out."),
        "bridge" => format!("Engineers surveying at {n} for a bridge. Unfunded; vote {y} years out."),
        _ => format!("City Hall is circulating plans for a new station near {n}. Unfunded; decision {y} years out."),
    }
}
fn work_funded(kind: &str, n: &str, yrs: f64) -> String {
    let y = number_to_string(yrs);
    match kind {
        "park" => format!("The city funded the new park at {n}. Construction this year; opens in {y}. Park frontage should reprice."),
        "bridge" => format!("The bridge at {n} is funded; opens in {y} years."),
        _ => format!("The transit authority funded the new station at {n}. Service in {y} years; values within a five-minute walk should rise."),
    }
}
fn work_shelved(kind: &str, n: &str) -> String {
    match kind {
        "park" => format!("The park at {n} was cut from the budget."),
        "bridge" => format!("The bridge at {n} was voted down."),
        _ => format!("The station plan at {n} died in committee this morning. Speculative land values reset."),
    }
}

/// citygov.ts cityFundsWork: City Hall takes a public work onto its books, or cannot.
fn city_funds_work(s: &mut GameState, kind: &str, id: &str, months: f64) -> bool {
    let cost_idx = or(Some(&s.econ.costIdx), 1.0);
    let Some(g) = s.econ.gov.as_mut() else { return true };
    if matches!(g.control, Nullable::Val(_)) || !g.open { return false; }
    if kind == "park" && g.defShare.0 > 0.03 { return false; }
    let wc = T::get(T::WORK_COST, kind).unwrap_or_else(|| tab(T::WORK_COST, "station"));
    let cost = wc * cost_idx * T::get(T::WORK_CITY_SHARE, kind).unwrap_or(1.0);
    g.works.push(CityGovWorksItem { id: id.to_string(), kind: kind.to_string(), left: JsNum(cost), perM: JsNum(cost / max(12.0, months)) });
    true
}

/// money.ts money.
pub fn money(n: f64) -> String {
    if !n.is_finite() { return "$—".into(); }
    let a = n.abs();
    let sign = if n < 0.0 { "\u{2212}$" } else { "$" };
    if a >= 1e9 { return format!("{sign}{}B", to_fixed(a / 1e9, 2)); }
    if a >= 1e6 { return format!("{sign}{}M", to_fixed(a / 1e6, 2)); }
    if a >= 10_000.0 { return format!("{sign}{}K", number_to_string(round(a / 1000.0))); }
    format!("{sign}{}", crate::fmt::to_locale_string(round(a)))
}
/// acquire.ts fmtM.
pub(super) fn fmt_m(n: f64) -> String {
    let a = n.abs();
    if a >= 1e9 { return format!("${}B", to_fixed(n / 1e9, 2)); }
    if a >= 1e6 { return money(n); }
    if a >= 1e3 { return format!("${}K", number_to_string(round(n / 1e3))); }
    format!("${}", number_to_string(round(n)))
}

/// types.ts logBooks for a line that names no deed: the year's and the month's books.
pub fn log_books_bought(s: &mut GameState, amt: f64) {
    let yr = (s.month.0 / 12.0).floor();
    if s.books.last().is_none_or(|e| e.yr.0 != yr) {
        let z = JsNum(0.0);
        s.books.push(BooksYear { yr: JsNum(yr), noi: z, debtSvc: z, leasing: z, capex: z, dev: z, taxes: z, bought: z, sold: z, ga: z, interest: z, borrowed: Some(z), lpCalled: Some(z), lpDistributed: Some(z), fees: Some(z) });
    }
    let e = s.books.last_mut().unwrap();
    e.bought = JsNum(nz(e.bought.0) + amt);
    let month = s.month;
    let bm = s.booksMonthly.get_or_insert_with(Vec::new);
    if bm.last().is_none_or(|e| e.m.0 != month.0) {
        let z = JsNum(0.0);
        bm.push(BooksMonth { m: month, noi: z, debtSvc: z, leasing: z, capex: z, dev: z, taxes: z, bought: z, sold: z, ga: z, interest: z, borrowed: Some(z), lpCalled: Some(z), lpDistributed: Some(z), fees: Some(z) });
        while bm.len() > 48 { bm.remove(0); }
    }
    let me = bm.last_mut().unwrap();
    me.bought = JsNum(nz(me.bought.0) + amt);
}

/// acquire.ts voidContract: a deal on a lot the city took falls away, its deposit returned.
pub(super) fn void_contract(s: &mut GameState, bbl: &str, why: &str) {
    let Some(talks) = s.talks.as_mut() else { return };
    let Some(t) = talks.remove(bbl) else { return };
    if talks.is_empty() { s.talks = None; }
    let dep = if t.agreed == Some(true) { or(t.deposit.as_ref(), 0.0) } else { 0.0 };
    if dep > 0.0 { s.cash = JsNum(s.cash.0 + dep); log_books_bought(s, -dep); }
    let tail = if dep > 0.0 { format!(" and your {} of earnest money is returned", fmt_m(dep)) } else { String::new() };
    news_at(s, "warn", format!("{why}{tail}."), None);
}

fn deed_taken(s: &GameState, bbl: &str) -> bool {
    if s.holdings.get(bbl).is_some() || s.developments.get(bbl).is_some()
        || s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) || s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) { return true; }
    if s.cityJobs.iter().flatten().any(|j| j.bbl == bbl) { return true; }
    s.rivals.iter().any(|r| !r.failedM.is_some_and(|f| f.0 != 0.0 && !f.0.is_nan()) && r.bbls.iter().any(|b| b == bbl))
}

fn claim_civic_lot(s: &GameState, model: &DemandModel, parcels: &JsMap<ParcelRecord>, id: &str, ann_m: f64, kind: &str) -> Option<String> {
    let min_area = if kind == "park" { 1800.0 } else { 600.0 };
    let host = model.block_ix.get(id).map(|&i| &model.blocks[i]);
    let mut pool: Vec<String> = Vec::new();
    let consider = |bbl: &str, pool: &mut Vec<String>| {
        let Some(rec) = lots::resolve_rec_only(parcels, s, bbl) else { return };
        if rec.class != AssetClass::Land || nz(rec.bldgArea.0) > 0.0 || !(rec.lotArea.0 > min_area) { return; }
        if deed_taken(s, bbl) { return; }
        pool.push(bbl.to_string());
    };
    if let Some(h) = host { for bbl in &h.bbls { consider(bbl, &mut pool); } }
    if pool.is_empty() {
        if let Some(h) = host { for &(o, _) in &h.neighbours { for bbl in &model.blocks[o].bbls { consider(bbl, &mut pool); } } }
    }
    if pool.is_empty() { return None; }
    let salt = if kind == "park" { "parklot" } else { "stnlot" };
    let i = min((pool.len() - 1) as f64, (hash01(&format!("{}:{salt}:{id}:{}", number_to_string(s.seed.0), number_to_string(ann_m)) ) * pool.len() as f64).floor()) as usize;
    Some(pool[i].clone())
}

fn take_civic_lots(s: &mut GameState, model: &DemandModel, parcels: &JsMap<ParcelRecord>) {
    let n = s.lines.as_ref().map_or(0, |l| l.len());
    for i in 0..n {
        let (kind, ann_m, site_bbl, id, name) = { let l = &s.lines.as_ref().unwrap()[i]; (kind_str(l.kind), l.annM.0, l.siteBbl.clone(), l.id.clone(), l.name.clone()) };
        if kind != "park" && kind != "station" { continue; }
        if s.month.0 < ann_m || site_bbl.is_some_and(|b| !b.is_empty()) { continue; }
        let Some(site) = claim_civic_lot(s, model, parcels, &id, ann_m, kind) else { continue };
        { let l = &mut s.lines.as_mut().unwrap()[i]; l.siteBbl = Some(site.clone()); l.bbl = Some(site.clone()); }
        let mut cl = s.civicLand.take().unwrap_or_else(JsMap::new);
        cl.set(&site, GameStateCivicLandEntry { kind: GameStateCivicLandEntryKind::from_js(kind).unwrap(), fromM: s.month });
        s.civicLand = Some(cl);
        s.listings.retain(|x| x.bbl != site);
        let addr = parcels.get(&site).map(|p| p.address.clone());
        if s.talks.as_ref().is_some_and(|t| t.get(&site).is_some()) {
            void_contract(s, &site, &format!("The city took {} — your deal on it is void", addr.clone().unwrap_or_else(|| site.clone())));
        }
        if s.approaches.get(&site).is_some() { s.approaches.remove(&site); }
        let addr = addr.unwrap_or(name);
        let text = if kind == "park" { format!("The city has bought the vacant lot at {addr} for the new park.") } else { format!("The transit authority has taken the lot at {addr} for the new station.") };
        news_at(s, "event", text, Some(site));
    }
}

fn tick_transit(s: &mut GameState, model: &DemandModel, parcels: &JsMap<ParcelRecord>) {
    let month = s.month.0;
    if month < 24.0 { return; }
    if month % 12.0 != 0.0 { take_civic_lots(s, model, parcels); return; }
    let n = s.lines.as_ref().map_or(0, |l| l.len());
    let mut keep = vec![true; n];
    for i in 0..n {
        let l = s.lines.as_ref().unwrap()[i].clone();
        if l.rumorM.is_none() || month != l.annM.0 { continue; }
        let kind = kind_str(l.kind);
        let killed = s.econ.gov.as_ref().map_or(0.0, |g| nz(g.defShare.0)) > 0.0;
        if killed || !city_funds_work(s, kind, &l.id, l.openM.0 - month) {
            keep[i] = false;
            let text = if killed { work_shelved(kind, &l.name) } else {
                let why = if s.econ.gov.as_ref().is_some_and(|g| matches!(g.control, Nullable::Val(_))) { "the control board has frozen new capital spending" } else { "the city cannot borrow for it" };
                format!("City Hall cannot fund the {kind} at {}: {why}. The plan is shelved.", l.name)
            };
            news_at(s, "warn", text, l.bbl.clone());
        } else {
            news_at(s, "event", work_funded(kind, &l.name, round((l.openM.0 - month) / 12.0)), l.bbl.clone());
        }
    }
    if keep.iter().any(|k| !k) {
        let mut it = keep.iter();
        s.lines.as_mut().unwrap().retain(|_| *it.next().unwrap());
    }
    take_civic_lots(s, model, parcels);
    let seed = number_to_string(s.seed.0);
    let yr = (month / 12.0).floor();
    let x = yr * T::LINE_RATE + hash01(&format!("{seed}:line"));
    if (x + T::LINE_RATE).floor() == x.floor() { return; }
    let lines = s.lines.clone().unwrap_or_default();
    let cand: Vec<&BlockGeom> = model.blocks.iter().filter(|b| b.base_d < 55.0 && !lines.iter().any(|l| fmath::hypot(&[l.cx.0 - b.cx, l.cy.0 - b.cy]) < 900.0)).collect();
    if cand.is_empty() { return; }
    let yrs = number_to_string(yr);
    let b = cand[min((cand.len() - 1) as f64, (hash01(&format!("{seed}:where:{yrs}")) * cand.len() as f64).floor()) as usize];
    let rec = parcels.get(&b.bbls[0]);
    let name = match rec {
        Some(r) => { let a = r.address.as_str(); let d = a.len() - a.trim_start_matches(|c: char| c.is_ascii_digit()).len(); if d > 0 && a[d..].starts_with(char::is_whitespace) { a[d..].trim_start().to_string() } else { a.to_string() } }
        None => "the north end".to_string(),
    };
    let kr = hash01(&format!("{seed}:kind:{yrs}"));
    let kind = if kr < 0.55 { "station" } else if kr < 0.8 { "park" } else { "bridge" };
    let host = rec.map_or(b.bbls[0].clone(), |r| r.bbl.clone());
    let line = GameStateLinesItem {
        id: b.id.clone(), cx: JsNum(b.cx), cy: JsNum(b.cy), name: name.clone(), kind: GameStateLinesItemKind::from_js(kind), sigma: Some(JsNum(tab(T::WORK_KIND_SIGMA, kind))), bbl: Some(host.clone()),
        rumorM: Some(s.month), annM: JsNum(month + T::RUMOR_M), openM: JsNum(month + T::RUMOR_M + tab(T::WORK_KIND_BUILD_M, kind)),
        pts: JsNum(fixed(tab(T::WORK_KIND_LO, kind) + tab(T::WORK_KIND_SPAN, kind) * hash01(&format!("{seed}:size:{yrs}")), 1)), siteBbl: None,
    };
    s.lines.get_or_insert_with(Vec::new).push(line);
    news_at(s, "event", work_rumor(kind, &name, round(T::RUMOR_M / 12.0)), Some(host));
}

/// tickDemand: a month of the blocks' demand.
pub fn tick_demand(s: &mut GameState, parcels: &JsMap<ParcelRecord>) {
    let model = demand_model(parcels);
    if model.blocks.is_empty() { return; }
    let occ = occupied_stock(s, parcels, &model, true);
    if s.blockE.is_none() { s.blockE = Some(JsMap::new()); }
    let mut ss = JsMap::new();
    for (k, v) in &model.sector_share { ss.set(k, JsNum(*v)); }
    s.econ.sectorShare = Some(ss);

    tick_employment(s, &model);
    tick_transit(s, &model, parcels);

    let mut mine: HashMap<String, String> = HashMap::new();
    for bbl in s.holdings.keys().chain(s.developments.keys()) {
        if let Some(id) = model.block_of(bbl).filter(|i| !i.is_empty()) {
            if !mine.contains_key(id) { mine.insert(id.to_string(), parcels.get(bbl).map_or(bbl.to_string(), |p| p.address.clone())); }
        }
    }

    const SPILL_GAIN: f64 = 1.5;
    let (mut short_sf, mut stock_sf) = (0.0, 0.0);
    for k in BUILT_CLASSES {
        let stk = or(s.econ.stock.get(k), 0.0);
        stock_sf += stk;
        short_sf += max(0.0, or(s.econ.structTight.as_ref().and_then(|t| t.get(k)), 0.0)) * stk;
    }
    let unhoused = if stock_sf > 0.0 { min(0.5, short_sf / stock_sf) } else { 0.0 };
    let cur_d = |s: &GameState, i: usize| model.blocks[i].base_d + or(s.blockD.get(&model.blocks[i].id), 0.0);
    let spill = |s: &GameState, bi: usize| -> f64 {
        let b = &model.blocks[bi];
        if !(unhoused > 0.01) || b.neighbours.is_empty() { return 0.0; }
        let (mut wsum, mut dsum) = (0.0, 0.0);
        for &(o, w) in &b.neighbours { wsum += w; dsum += w * cur_d(s, o); }
        if !(wsum > 0.0) { return 0.0; }
        SPILL_GAIN * unhoused * max(0.0, dsum / wsum - cur_d(s, bi))
    };

    let nb = model.blocks.len();
    let mut raw = vec![0.0; nb];
    let mut civic = vec![0.0; nb];
    for bi in 0..nb {
        let b = &model.blocks[bi];
        let (mut j, mut r, mut a) = (0.0, 0.0, 0.0);
        for &(o, w) in &b.neighbours {
            let Some(st) = occ.get(&model.blocks[o].id) else { continue };
            for (k, v) in st { let c = contribution(k, nz(*v) * w); j += c.0; r += c.1; a += c.2; }
        }
        let acres = b.nb_land_area / 43_560.0;
        let mix = intensity_of((j / acres) / model.ref_jobs, (r / acres) / model.ref_pop, (a / acres) / model.ref_amen);
        let m0 = model.mix0.get(&b.id).copied().unwrap_or(mix);
        let lr = clamp(fmath::log(mix / max(1e-6, m0)), -T::LOG_CAP, T::LOG_CAP);
        raw[bi] = T::RESPONSE * lr + or(s.blockJ.as_ref().and_then(|x| x.get(&b.id)), 0.0) + pole_lift(s, b) + construction_lift(s, &model, b) + spill(s, bi);
        civic[bi] = transit_lift(s, b);
    }
    // the catchments: occupied feet as the street's rolls hold them, people by block
    let occ_now = occupied_stock(s, parcels, &model, false);
    let mut foot = JsMap::new();
    for b in &model.blocks {
        let mut p = 0.0;
        for &(o, w) in &b.neighbours {
            let Some(st) = occ_now.get(&model.blocks[o].id) else { continue };
            for (k, v) in st { let c = contribution(k, nz(*v) * w); p += c.0 + c.1; }
        }
        foot.set(&b.id, JsNum(p));
    }
    s.blockFoot = Some(foot);

    let (mut centre, mut area_tot) = (0.0, 0.0);
    for bi in 0..nb { let a = model.blocks[bi].land_area; centre += (raw[bi] + civic[bi]) * a; area_tot += a; }
    centre /= max(1.0, area_tot);

    for bi in 0..nb {
        let id = model.blocks[bi].id.clone();
        let target = clamp(raw[bi] + civic[bi] - centre, -T::DRIFT_CAP, T::DRIFT_CAP);
        let be = s.blockE.as_mut().unwrap();
        let was = or(be.get(&id), 0.0);
        let e = fixed(was + (target - was) * T::MOMENTUM, 2);
        if e == 0.0 { be.remove(&id); } else { be.set(&id, JsNum(e)); }
        let anchor = or(s.blockA.as_ref().and_then(|a| a.get(&id)), 0.0);
        let now = or(s.blockD.get(&id), 0.0);
        let next = fixed(clamp(anchor + e, -T::TOTAL_CAP, T::TOTAL_CAP), 2);
        if next == 0.0 { s.blockD.remove(&id); } else { s.blockD.set(&id, JsNum(next)); }
        if let Some(addr) = mine.get(&id) {
            if next.abs() > now.abs() && (next.abs() / 10.0).floor() > (now.abs() / 10.0).floor() {
                let step = number_to_string((next.abs() / 10.0).floor() * 10.0);
                if next > 0.0 { news_at(s, "deal", format!("Demand up {step} points around {addr} since you entered; rents, tenant quality and land values rising."), None); }
                else { news_at(s, "warn", format!("Demand down {step} points around {addr}; vacancy rising and values falling."), None); }
            }
        }
    }

    let opened: Vec<(Option<String>, String, String, f64)> = s.lines.iter().flatten().filter(|l| s.month.0 == l.openM.0)
        .map(|l| (l.siteBbl.clone().or_else(|| l.bbl.clone()), kind_str(l.kind).to_string(), l.name.clone(), 2000.0 + (or(l.rumorM.as_ref(), l.annM.0) / 12.0).floor())).collect();
    for (bbl, kind, name, since) in opened { news_at(s, "event", work_opened(&kind, &name, since), bbl); }
}

/// blockReport: what a block is made of right now, for the panel (the model's numbers, phrased for a person;
/// actions/queries.rs). None for a block the model does not know.
pub fn block_report(s: &GameState, parcels: &JsMap<ParcelRecord>, block: &str) -> Option<serde_json::Value> {
    use serde_json::{json, Value};
    let num = |x: f64| serde_json::to_value(x).unwrap_or(Value::Null);
/// demand.ts MIXED_PROBE: the mixed stack blockReport tries against the single uses.
const MIXED_PROBE: [(&str, f64); 3] = [("retail", 0.15), ("office", 0.45), ("multifamily", 0.40)];
/// demand.ts blockReport: a block's jobs, residents and amenity in its walk, against the city's full measure of each;
/// its drift since the opening, hiring, top trades, the nearest funded line, and the programme that would lift it
/// most per foot (and whether any use stands out). None for a block the model does not know.
pub(crate) fn block_report(s: &GameState, parcels: &JsMap<ParcelRecord>, block: &str) -> Option<serde_json::Value> {
    use serde_json::json;
    let model = demand_model(parcels);
    let &bi = model.block_ix.get(block)?;
    let b = &model.blocks[bi];
    let occ = occupied_stock(s, parcels, &model, true);
    let (mut j, mut r, mut a) = (0.0, 0.0, 0.0);
    for &(o, w) in &b.neighbours {
        let Some(st) = occ.get(&model.blocks[o].id) else { continue };
        for (k, v) in st { let c = contribution(k, nz(*v) * w); j += c.0; r += c.1; a += c.2; }
    }
    let acres = b.nb_land_area / 43_560.0;
    let norm = |jj: f64, rr: f64, aa: f64| emergence_of((jj / acres) / model.ref_jobs, (rr / acres) / model.ref_pop, (aa / acres) / model.ref_amen);
    let mix = json!({ "jobs": num((j / acres) / model.ref_jobs), "residents": num((r / acres) / model.ref_pop), "amenity": num((a / acres) / model.ref_amen) });
    // demand.ts PROBE_SF and MIXED_PROBE (retail 0.15, office 0.45, multifamily 0.40)
    const PROBE_SF: f64 = 60_000.0;
    let here = norm(j, r, a);
    let cands: [(&str, &[(&str, f64)]); 5] = [("office", &[("office", 1.0)]), ("retail", &[("retail", 1.0)]), ("multifamily", &[("multifamily", 1.0)]),
        ("industrial", &[("industrial", 1.0)]), ("mixed", &[("retail", 0.15), ("office", 0.45), ("multifamily", 0.40)])];
    let mut wants = "mixed";
    let (mut best, mut second) = (f64::NEG_INFINITY, f64::NEG_INFINITY);
    for (key, mx) in cands {
        let (mut cj, mut cr, mut ca) = (0.0, 0.0, 0.0);
        for &(u, sh) in mx { let c = contribution(u, PROBE_SF * sh); cj += c.0; cr += c.1; ca += c.2; }
        let gain = norm(j + cj, r + cr, a + ca) - here;
        if gain > best { second = best; best = gain; wants = key; } else if gain > second { second = gain; }
    }
    let get = |m: &Option<JsMap<JsNum>>| m.as_ref().and_then(|m| m.get(block)).map_or(0.0, |v| v.0);
    let mut trades: Vec<(&str, f64)> = T::SECTORS.iter().map(|k| (*k, model.trades[bi].iter().find(|(x, _)| x == k).map_or(0.0, |x| x.1))).collect();
    super::firmops::js_sort_by(&mut trades, |x, y| y.1 - x.1);
    let mut line: Option<(String, f64, f64, &'static str)> = None;
    for l in s.lines.iter().flatten() {
        let sig = or(l.sigma.as_ref(), T::LINE_SIGMA);
        let d = fmath::hypot(&[b.cx - l.cx.0, b.cy - l.cy.0]);
        if d > sig * 1.6 { continue; }
        let p = l.pts.0 * fmath::exp(-(d * d) / (2.0 * sig * sig));
        if line.as_ref().is_none_or(|x| p > x.2) { line = Some((l.name.clone(), l.openM.0 - s.month.0, fixed(p, 1), kind_str(l.kind))); }
    }
    Some(json!({
        "jobs": num(round(j)), "residents": num(round(r)), "amenitySf": num(round(a)),
        "baseD": num(b.base_d),
        "drift": num(fixed(s.blockD.get(block).map_or(0.0, |v| v.0) - get(&s.blockA), 2)),
        "hiring": num(fixed(get(&s.blockJ), 1)),
        "trades": trades.iter().take(3).map(|(k, sh)| json!({ "k": k, "label": T::get(T::INDUSTRY_LABEL, k).unwrap_or(""), "share": num(*sh) })).collect::<Vec<_>>(),
        "line": line.map_or(Value::Null, |(name, out, pts, kind)| json!({ "name": name, "monthsOut": num(out), "pts": num(pts), "kind": kind })),
        "mix": mix, "wants": wants,
        "balanced": !(best > second * 1.35),
    for &(n, w) in &b.neighbours {
        let Some(st) = occ.get(&model.blocks[n].id) else { continue };
        for (k, v) in st { let c = contribution(k, v * w); j += c.0; r += c.1; a += c.2; }
    }
    let acres = b.nb_land_area / 43_560.0;
    let norm = |jj: f64, rr: f64, aa: f64| emergence_of((jj / acres) / model.ref_jobs, (rr / acres) / model.ref_pop, (aa / acres) / model.ref_amen);
    let mix = json!({ "jobs": (j / acres) / model.ref_jobs, "residents": (r / acres) / model.ref_pop, "amenity": (a / acres) / model.ref_amen });
    const PROBE_SF: f64 = 60_000.0;
    let here = norm(j, r, a);
    let cands: [(&str, &[(&str, f64)]); 5] = [("office", &[("office", 1.0)]), ("retail", &[("retail", 1.0)]), ("multifamily", &[("multifamily", 1.0)]), ("industrial", &[("industrial", 1.0)]), ("mixed", &MIXED_PROBE)];
    let mut wants = "mixed";
    let (mut best_gain, mut second_gain) = (f64::NEG_INFINITY, f64::NEG_INFINITY);
    for (key, m) in cands {
        let (mut cj, mut cr, mut ca) = (0.0, 0.0, 0.0);
        for &(u, share) in m { let c = contribution(u, PROBE_SF * share); cj += c.0; cr += c.1; ca += c.2; }
        let gain = norm(j + cj, r + cr, a + ca) - here;
        if gain > best_gain { second_gain = best_gain; best_gain = gain; wants = key; } else if gain > second_gain { second_gain = gain; }
    }
    let mut trades: Vec<(&str, f64)> = T::SECTORS.iter().map(|k| (*k, model.trades.get(bi).and_then(|t| t.iter().find(|(x, _)| x == k)).map_or(0.0, |x| x.1))).collect();
    super::firmops::js_sort_by(&mut trades, |x, y| y.1 - x.1);
    let trades: Vec<serde_json::Value> = trades.into_iter().take(3).map(|(k, share)| json!({ "k": k, "label": T::get(T::INDUSTRY_LABEL, k).unwrap_or(""), "share": share })).collect();
    let mut line: Option<serde_json::Value> = None;
    let mut best_pts = f64::NAN;
    for l in s.lines.as_deref().unwrap_or(&[]) {
        let sig = l.sigma.map_or(T::LINE_SIGMA, |v| v.0);
        let d = fmath::hypot(&[b.cx - l.cx.0, b.cy - l.cy.0]);
        if d > sig * 1.6 { continue; }
        let p = l.pts.0 * fmath::exp(-(d * d) / (2.0 * sig * sig));
        if line.is_none() || p > best_pts {
            best_pts = fixed(p, 1);
            line = Some(json!({ "name": l.name, "monthsOut": l.openM.0 - s.month.0, "pts": fixed(p, 1), "kind": l.kind.map_or("station", |k| k.as_str()) }));
        }
    }
    let g = |m: Option<&JsMap<JsNum>>| m.and_then(|m| m.get(block)).map_or(0.0, |v| v.0);
    Some(json!({
        "jobs": round(j), "residents": round(r), "amenitySf": round(a), "baseD": b.base_d,
        "drift": fixed(g(Some(&s.blockD)) - g(s.blockA.as_ref()), 2), "hiring": fixed(g(s.blockJ.as_ref()), 1),
        "trades": trades, "line": line, "mix": mix, "wants": wants, "balanced": !(best_gain > second_gain * 1.35),
    }))
}

//! demand.ts: where the city wants to be. The blocks and their neighbourhoods
//! (`demandModel`, made once per parcel table), and the month (`tickDemand`):
//! the public works (stations, parks, bridges) and the lots the city takes
//! for them, and each block's drift.
//!
//! WHAT MOVES A BLOCK. How many people pass it on foot (`passing`): those who work, live and come to shop in each block of
//! the town, counted off the leases as they stand, by one rule whoever owns the building (`people`, `trips`). The
//! drift is the log of that against the day the game opened, less the town's own, so a block gains only where its
//! surroundings outgrow the town. Nothing caps it: a tenth tower adds less than the first because it is a smaller share
//! of what is there, and the score stays inside 0 to 100 because the drift moves it on a logit (lots.rs live_demand).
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
use std::sync::Arc;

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
    /// of each person who sets out from a block, how much of them goes by each 100 m of another: a row for each block passed (`passing`)
    pass: Vec<f32>,
    /// the footfall round each block on the opening table: what a game saved before `blockOpen` was kept measures from
    pub open: Vec<[f64; 3]>,
    /// each block's building feet on the opening table
    pub feet: Vec<f64>,
    pub sector_share: Dict,
}
impl DemandModel {
    fn block_of(&self, bbl: &str) -> Option<&str> { self.of_bbl_ix.get(bbl).map(|&i| self.of_bbl[i].1.as_str()) }
}

/// PEOPLE ON THE STREET: person trips a weekday in New York City's own planning manual (CEQR Technical Manual, December
/// 2025, table 16-2): 18.0 for 1,000 ft of offices, 8.18 for an apartment, 78.2 for 1,000 ft of shops that people travel
/// to. (Its 329 for a local shop is mostly the workers and residents counted here already.) It has no rate for a shed,
/// whose staff are taken to come and go as an office's do.
const TRIPS_OFFICE_SF: f64 = 18.0 / 1000.0;
const TRIPS_HOME: f64 = 8.18;
const TRIPS_SHOP_SF: f64 = 78.2 / 1000.0;
/// Two places on a right-angled grid are 4/pi as far to walk as they are apart, over every heading. Distances here are the straight ones.
const AS_THE_CROW: f64 = std::f64::consts::PI / 4.0;
/// HOW FAR THEY WALK, in metres: 1,720 feet on average in Manhattan (Fruin 1971, as quoted in New York City Planning's
/// Pedestrian Level of Service Study, 2006, which uses his median), the city the trips above were counted in. They fall away
/// as exp(-d): of the walks people take in the US that fits with an R2 of 0.98 (Yang and Diez-Roux 2012, American Journal
/// of Preventive Medicine 43(1)), and it puts half of Fruin's under 1,190 feet, where he found 1,070.
const WALK_M: f64 = 1720.0 * 0.3048 * AS_THE_CROW;
/// WHO PASSES: those still walking `m` metres from where they set out are spread round a circle that far out, so this much
/// of each of them goes by each 100 m of it. Nobody is out of reach, and a place twice as far counts for under half. Until
/// 2027 it was a straight line down to nothing at 270 m, with no source.
fn passing(m: f64) -> f64 { 100.0 * fmath::exp(-m / WALK_M) / (2.0 * std::f64::consts::PI * m) }
/// The same on the block they set out from, over the whole of it (`r`: a round one's radius).
fn passing_home(r: f64) -> f64 { 100.0 * WALK_M * (1.0 - fmath::exp(-r / WALK_M)) / (std::f64::consts::PI * r * r) }
/// Five minutes on foot, at the 4.27 feet a second measured on Lower Manhattan's sidewalks (the same study): the walk the
/// panels count jobs, homes and shops within.
const FIVE_MIN_M: f64 = 300.0 * 4.27 * 0.3048 * AS_THE_CROW;
/// WHAT MORE OF THEM ARE WORTH, in points of push (0.04 of log-odds each) for a log unit of footfall. A shop's rent rises
/// 0.25% for each 1% more people going by (Koster, Pasidis and van Ommeren 2019, Dutch shopping streets: "at least 0.25").
/// A point here moves a shop's rent by its exponent over DEMAND_GAMMA, times what is left of the score, times 0.04; the
/// shop space of eight generated towns opens at a score of 52 on average, so 0.25 is 9.4 points. For offices, where they
/// are half of the footfall, twice as many jobs nearby is then 7% more rent at 60: published, 6 to 8% over a US zipcode
/// (Liu, Rosenthal and Strange 2018; Rosenthal, Strange and Urrego 2022) and about 20% in London (Dericks and Koster 2021).
const SLOPE: f64 = 0.25 / (1.45 / 1.05 * (1.0 - 0.52) * 0.04);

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

thread_local! { static MODEL: RefCell<Option<Arc<DemandModel>>> = const { RefCell::new(None) }; }
/// What a lane reads of it (month::lanes).
pub(super) fn lend() -> Option<Arc<DemandModel>> { MODEL.with(|m| m.borrow().clone()) }
pub(super) fn borrow(l: Option<Arc<DemandModel>>) { MODEL.with(|m| *m.borrow_mut() = l); }
/// The table changed (state::load_parcels).
pub fn forget_table() { MODEL.with(|m| *m.borrow_mut() = None); }

/// demandModel: the blocks, their neighbourhoods and their opening reads.
pub fn demand_model(parcels: &JsMap<ParcelRecord>) -> Arc<DemandModel> {
    if let Some(m) = MODEL.with(|m| m.borrow().clone()) { return m; }
    let m = Arc::new(build_model(parcels));
    MODEL.with(|c| *c.borrow_mut() = Some(m.clone()));
    m
}
fn build_model(parcels: &JsMap<ParcelRecord>) -> DemandModel {
    let n = parcels.len();
    let mut model = DemandModel { blocks: Vec::new(), block_ix: HashMap::new(), of_bbl: Vec::new(), of_bbl_ix: HashMap::new(), base_stock: HashMap::new(),
        e0: HashMap::new(), pass: Vec::new(), open: Vec::new(), feet: Vec::new(), sector_share: Vec::new() };
    if n == 0 { return model; }
    let (mut lat0, mut lon0) = (0.0, 0.0);
    for (_, r) in &parcels.0 { lon0 += r.centroid.0.0; lat0 += r.centroid.1.0; }
    lon0 /= n as f64; lat0 /= n as f64;
    let m_lon = T::M_PER_DEG_LAT * fmath::cos((lat0 * std::f64::consts::PI) / 180.0);
    let mut base_occ: HashMap<String, Dict> = HashMap::new();
    let mut acc: Vec<(String, [f64; 5])> = Vec::new();
    let mut acc_ix: HashMap<String, usize> = HashMap::new();
    for (bbl, r) in &parcels.0 {
        let id = r.block.clone();
        model.of_bbl_ix.insert(bbl.clone(), model.of_bbl.len());
        model.of_bbl.push((bbl.clone(), id.clone()));
        let x = (r.centroid.0.0 - lon0) * m_lon;
        let y = (r.centroid.1.0 - lat0) * T::M_PER_DEG_LAT;
        let i = *acc_ix.entry(id.clone()).or_insert_with(|| { acc.push((id.clone(), [0.0; 5])); acc.len() - 1 });
        let a = &mut acc[i].1;
        a[0] += x * r.lotArea.0; a[1] += y * r.lotArea.0; a[2] += r.lotArea.0; a[3] += r.demandScore.0 * r.lotArea.0;
        if r.class != AssetClass::Land && r.bldgArea.0 > 0.0 {
            acc[i].1[4] += r.bldgArea.0;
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
        model.feet.push(a[4]);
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
    // who passes each block from every other. A block's people set out from all over it, so none of them pass a neighbour
    // more thickly than they do its own edge.
    let round: Vec<f64> = model.blocks.iter().map(|b| (max(1.0, b.land_area) * 0.3048 * 0.3048 / std::f64::consts::PI).sqrt()).collect();
    model.pass = vec![0.0; nb * nb];
    for b in 0..nb {
        model.pass[b * nb + b] = passing_home(round[b]) as f32;
        for o in b + 1..nb {
            let d = fmath::hypot(&[model.blocks[b].cx - model.blocks[o].cx, model.blocks[b].cy - model.blocks[o].cy]);
            let w = passing(max(d, max(round[b], round[o]))) as f32;
            model.pass[b * nb + o] = w;
            model.pass[o * nb + b] = w;
        }
    }
    let mut there = vec![Here::default(); nb];
    for (b, x) in model.blocks.iter().zip(&mut there) { for (k, v) in base_occ.get(&b.id).into_iter().flatten() { x.add(&Here::of(k, nz(*v), nz(*v)), 1.0); } }
    for bi in 0..nb { let v = model.passers(bi, &there).trips(); model.open.push(v); }
    // (jobs, homes, shops) an acre near by, for the opening's anchor (creation/demand_open.rs)
    let mut raw: Vec<(f64, f64, f64)> = Vec::new();
    for b in &model.blocks {
        let (mut j, mut r, mut am) = (0.0, 0.0, 0.0);
        for &(o, w) in &b.neighbours {
            let Some(st) = base_occ.get(&model.blocks[o].id) else { continue };
            for (k, v) in st { let c = contribution(k, nz(*v) * w); j += c.0; r += c.1; am += c.2; }
        }
        let acres = b.nb_land_area / 43_560.0;
        raw.push((j / acres, r / acres, am / acres));
    }
    fn p80<T>(rows: &[T], leg: impl Fn(&T) -> f64) -> f64 { let mut s: Vec<f64> = rows.iter().map(leg).collect(); s.sort_by(|x, y| x.partial_cmp(y).unwrap_or(std::cmp::Ordering::Equal)); max(1e-6, *s.get((s.len() as f64 * 0.8).floor() as usize).unwrap_or(&1.0)) }
    let refs = (p80(&raw, |v| v.0), p80(&raw, |v| v.1), p80(&raw, |v| v.2));
    for (b, v) in model.blocks.iter().zip(&raw) { model.e0.insert(b.id.clone(), emergence_of(v.0 / refs.0, v.1 / refs.1, v.2 / refs.2)); }
    // the trades round each block at the opening, for the city's own shares of them below
    let trades: Vec<Dict> = model.blocks.iter().map(|b| {
        let mut sf: Dict = Vec::new();
        for &(o, w) in &b.neighbours {
            let Some(st) = model.base_stock.get(&model.blocks[o].id) else { continue };
            for (k, v) in st { dict_add(&mut sf, k, nz(*v) * w); }
        }
        trades_of(&b.id, &sf)
    }).collect();
    let mut acc: Dict = Vec::new();
    let mut tot = 0.0;
    for (b, w) in model.blocks.iter().zip(&trades) {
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

/// Who a place holds: its jobs, the part of them at a desk or in a shed, its homes, and the feet of its shops that are let.
#[derive(Clone, Copy, Default)]
struct Here { jobs: f64, desks: f64, homes: f64, shops: f64 }
impl Here {
    /// A use's gross feet with somebody at work in them, and those let or lived in.
    fn of(k: &str, worked: f64, let_: f64) -> Here {
        let jobs = contribution(k, worked).0;
        let (_, homes, shops) = contribution(k, let_);
        Here { jobs, desks: if k == "retail" { 0.0 } else { jobs }, homes, shops }
    }
    fn add(&mut self, o: &Here, w: f64) {
        self.jobs += o.jobs * w; self.desks += o.desks * w; self.homes += o.homes * w; self.shops += o.shops * w;
    }
    /// The trips a weekday that its offices and sheds, its homes and its shops put on the street.
    fn trips(&self) -> [f64; 3] { [self.desks * tab(T::SF_PER_JOB, "office") * TRIPS_OFFICE_SF, self.homes * TRIPS_HOME, self.shops * TRIPS_SHOP_SF] }
}

/// WHO IS THERE, block by block in the model's order, counted off the leases as they stand. One rule for every owner: feet
/// let over feet to let, on the building's gross feet. A tenant's jobs are its space at the use's feet a job, times how
/// full it has filled the suite since it signed (leasedesk.rs suite_fit), so a trade that hires fills the streets round
/// its offices. A building going up, and a tower nobody has leased, bring nobody.
/// A parcel reads the state as it stands and nothing of another's, so they are worked out on the lanes and added here in
/// the table's order.
fn people(s: &GameState, parcels: &JsMap<ParcelRecord>, model: &DemandModel) -> Vec<Here> {
    let read = |i: usize| -> Option<(usize, Here)> {
        let (bbl, id) = &model.of_bbl[i];
        let base = parcels.get(bbl)?;
        // (a cleared lot's entry is land with no feet: what the table says stood there is gone)
        let rec: std::borrow::Cow<ParcelRecord> = match s.built.get(bbl) {
            Some(b) => { let mut r = base.clone(); r.class = AssetClass::from_js(b.class.as_str()).unwrap(); r.bldgArea = b.bldgArea; r.floors = b.floors; r.yearBuilt = b.yearBuilt; r.mix = b.mix.clone(); r.net = b.net; std::borrow::Cow::Owned(r) }
            None => std::borrow::Cow::Borrowed(base),
        };
        if rec.class == AssetClass::Land || rec.class == AssetClass::House && rec.mix.is_none() || !(rec.bldgArea.0 > 0.0) { return None; }
        let bi = *model.block_ix.get(id)?;
        // (a building on land you have leased out is its tenant's, and has no leases of its own in the game: it counts
        // at the occupancy of its market, as a building does wherever no roll is kept)
        let h = s.holdings.get(bbl).filter(|h| h.groundLeased != Some(true));
        let rents = h.map(|h| &h.tenants).or_else(|| s.econ.streetRolls.as_ref()?.get(bbl).map(|r| &r.t));
        let mut out = Here::default();
        let mut of = |k: &str, share: f64| {
            let sf = rec.bldgArea.0 * nz(share);
            if !(sf > 0.0) { return; }
            let (worked, let_) = match (k, rents) {
                ("multifamily", _) => { let v = sf * match h.and_then(|h| h.occ) { Some(o) if !o.0.is_nan() => o.0, _ => rent::use_occupancy(&rec, &s.econ, k, false) }; (v, v) }
                (_, Some(rents)) => {
                    let (mut let_sf, mut worked) = (0.0, 0.0);
                    for t in rents { if t.r#use.map_or(k, |u| u.as_str()) == k { let_sf += nz(t.sf.0); worked += nz(t.sf.0) * super::leasedesk::suite_fit(t); } }
                    let gross = sf / max(1.0, max(let_sf, lots::use_rentable_sf(&rec, k)));
                    (worked * gross, let_sf * gross)
                }
                _ => { let v = sf * rent::use_occupancy(&rec, &s.econ, k, false); (v, v) }
            };
            out.add(&Here::of(k, worked, let_), 1.0);
        };
        match &rec.mix { Some(m) => for (k, v) in &m.0 { of(k.as_str(), v.0); }, None => of(rec.class.as_str(), 1.0) }
        Some((bi, out))
    };
    // (some hundreds of parcels to a list)
    const ROWS: usize = 256;
    let n = model.of_bbl.len();
    let rows = super::lanes::each(n.div_ceil(ROWS), 1, |c| (c * ROWS..n.min((c + 1) * ROWS)).filter_map(read).collect::<Vec<_>>());
    let mut out = vec![Here::default(); model.blocks.len()];
    for (bi, c) in rows.into_iter().flatten() { out[bi].add(&c, 1.0); }
    out
}

impl DemandModel {
    fn passed_by(&self, bi: usize) -> &[f32] { let nb = self.blocks.len(); &self.pass[bi * nb..(bi + 1) * nb] }
    /// Who passes a block, of the people in every block of the town.
    fn passers(&self, bi: usize, who: &[Here]) -> Here {
        let mut v = Here::default();
        for (w, x) in self.passed_by(bi).iter().zip(who) { v.add(x, *w as f64); }
        v
    }
    /// The same for every block.
    fn all_passers(&self, who: &[Here]) -> Vec<Here> { super::lanes::each(self.blocks.len(), 16, |bi| self.passers(bi, who)) }
    /// The blocks five minutes' walk from one, itself among them.
    fn five_min(&self, bi: usize) -> impl Iterator<Item = usize> + '_ {
        let b = &self.blocks[bi];
        (0..self.blocks.len()).filter(move |&o| fmath::hypot(&[b.cx - self.blocks[o].cx, b.cy - self.blocks[o].cy]) <= FIVE_MIN_M)
    }
}
/// What the people at work, at home and at the shops have each pushed a block since its opening, in points: SLOPE for a log
/// unit of the three together, shared out as they made it. (The whole town passes, so no street opens near nobody: the one
/// trip is for a town with no building in it.)
fn pushes(now: [f64; 3], open: [f64; 3]) -> [f64; 3] {
    let (a, b) = (max(1.0, now.iter().sum()), max(1.0, open.iter().sum()));
    let per = if (a - b).abs() < 1e-6 * b { SLOPE / b } else { SLOPE * fmath::log(a / b) / (a - b) };
    [(now[0] - open[0]) * per, (now[1] - open[1]) * per, (now[2] - open[2]) * per]
}
/// Where a block's push is measured from: the footfall round it the day the game opened.
fn opened_at(s: &GameState, model: &DemandModel, bi: usize) -> [f64; 3] {
    s.blockOpen.as_ref().and_then(|m| m.get(&model.blocks[bi].id)).map_or(model.open[bi], |v| [v.0.0, v.1.0, v.2.0])
}
/// The opening, counted as every later month is, so that a block moves only for what has changed on its streets
/// (creation/mod.rs first_listings, once the town's leases are dealt).
pub fn note_opening(s: &mut GameState, parcels: &JsMap<ParcelRecord>) {
    let model = demand_model(parcels);
    let near = model.all_passers(&people(s, parcels, &model));
    let mut m = JsMap::new();
    for (b, v) in model.blocks.iter().zip(&near) { let v = v.trips(); m.set(&b.id, (JsNum(fixed(v[0], 2)), JsNum(fixed(v[1], 2)), JsNum(fixed(v[2], 2)))); }
    s.blockOpen = Some(m);
}
/// A block's own score today: its lots' average at the opening, moved as theirs are.
fn score_now(s: &GameState, b: &BlockGeom) -> f64 { lots::live_demand(s, b.base_d, &b.id) }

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

fn kind_str(k: Option<GameStateLinesItemKind>) -> &'static str { k.map_or("station", |k| k.as_str()) }
fn news_at(s: &mut GameState, kind: &str, text: String, bbl: Option<String>) {
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js(kind).unwrap(), text, bbl, why: None, lease: None });
}
fn work_opened(kind: &str, n: &str, since: f64) -> String {
    let y = number_to_string(since);
    match kind {
        "park" => format!("New park opens at {n}. First proposed in {y}."),
        "bridge" => format!("{n} bridge opens to traffic. First proposed in {y}."),
        _ => format!("{n} station opens. First proposed in {y}."),
    }
}
fn work_rumor(kind: &str, n: &str, yrs: f64) -> String {
    let y = number_to_string(yrs);
    match kind {
        "park" => format!("Parks department sketching a new park at {n}. Unfunded, vote in {y} years."),
        "bridge" => format!("Engineers surveying at {n} for a bridge. Unfunded, vote in {y} years."),
        _ => format!("City Hall circulating plans for a station near {n}. Unfunded, decision in {y} years."),
    }
}
fn work_funded(kind: &str, n: &str, yrs: f64) -> String {
    let y = number_to_string(yrs);
    match kind {
        "park" => format!("City funds new park at {n}. Construction starts this year, opening in {y} years. Land values facing the park expected to rise."),
        "bridge" => format!("City funds bridge at {n}, opening in {y} years."),
        _ => format!("Transit authority funds new station at {n}, service in {y} years. Values within a five-minute walk expected to rise."),
    }
}
fn work_shelved(kind: &str, n: &str) -> String {
    match kind {
        "park" => format!("Planned park at {n} cut from the budget."),
        "bridge" => format!("Planned bridge at {n} voted down."),
        _ => format!("Station plan at {n} died in committee. Land values that rose on the plan expected to fall back."),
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
    super::nwwhy::flow(s, "", "bought", amt);
    let yr = (s.month.0 / 12.0).floor();
    if s.books.last().is_none_or(|e| e.yr.0 != yr) {
        let z = JsNum(0.0);
        s.books.push(BooksYear { yr: JsNum(yr), noi: z, debtSvc: z, leasing: z, capex: z, dev: z, taxes: z, bought: z, sold: z, ga: z, interest: z, borrowed: Some(z), lpCalled: Some(z), lpDistributed: Some(z), fees: Some(z), deposits: None });
    }
    let e = s.books.last_mut().unwrap();
    e.bought = JsNum(nz(e.bought.0) + amt);
    let month = s.month;
    let bm = s.booksMonthly.get_or_insert_with(Vec::new);
    if bm.last().is_none_or(|e| e.m.0 != month.0) {
        let z = JsNum(0.0);
        bm.push(BooksMonth { m: month, noi: z, debtSvc: z, leasing: z, capex: z, dev: z, taxes: z, bought: z, sold: z, ga: z, interest: z, borrowed: Some(z), lpCalled: Some(z), lpDistributed: Some(z), fees: Some(z), deposits: None });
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
    if dep > 0.0 { super::fund::return_deposit(s, &t); log_books_bought(s, -dep); }
    let tail = if dep > 0.0 { format!(". Your {} deposit is returned", fmt_m(dep)) } else { String::new() };
    news_at(s, "warn", format!("{why}{tail}."), None);
}

/// Somebody has a claim on the lot, so the city builds on another: you, a firm, a ground lease, a job, or a lender selling it.
pub fn deed_taken(s: &GameState, bbl: &str) -> bool {
    if s.holdings.get(bbl).is_some() || s.developments.get(bbl).is_some()
        || s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) || s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) { return true; }
    if s.cityJobs.iter().flatten().any(|j| j.bbl == bbl) || super::portfolios::sells_for(s, bbl).is_some() { return true; }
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
            void_contract(s, &site, &format!("City took {} for public use. Your deal is void", addr.clone().unwrap_or_else(|| site.clone())));
        }
        if s.approaches.get(&site).is_some() { s.approaches.remove(&site); }
        let addr = addr.unwrap_or(name);
        let text = if kind == "park" { format!("City buys vacant lot at {addr} for new park.") } else { format!("Transit authority takes {addr} for new station.") };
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
                let why = if s.econ.gov.as_ref().is_some_and(|g| matches!(g.control, Nullable::Val(_))) { "control board has frozen new capital spending" } else { "city cannot borrow for it" };
                format!("City shelves the {kind} at {}: {why}.", l.name)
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
    let cand: Vec<&BlockGeom> = model.blocks.iter().filter(|b| score_now(s, b) < 55.0 && !lines.iter().any(|l| fmath::hypot(&[l.cx.0 - b.cx, l.cy.0 - b.cy]) < 900.0)).collect();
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

/// WHAT PUSHES EACH BLOCK, in points before the town's own average comes off: the people at work, at home and at the shops
/// round it against the opening, the spill from fuller blocks, a major employer's district, and the public works; with
/// that average. It is taken over the buildings the town opened with, whose rent the town's own is (econ.locIdxMeanBy,
/// creation/econ.rs): what they gain together is a rise in the town's rents, which its vacancy already sets, and only what
/// a block gains beyond them is its address. (Over the land instead, houses going up on the empty edge of a small town took
/// 5 to 10% off rents across it where nothing had changed. Over the feet that stand today, a new district of towers was
/// measured mostly against itself.)
struct Pushes { by: Vec<[f64; 6]>, centre: f64 }
fn push_all(s: &GameState, model: &DemandModel, near: &[Here]) -> Pushes {
    const SPILL_GAIN: f64 = 1.5;
    let (mut short_sf, mut stock_sf) = (0.0, 0.0);
    for k in BUILT_CLASSES {
        let stk = or(s.econ.stock.get(k), 0.0);
        stock_sf += stk;
        short_sf += max(0.0, or(s.econ.structTight.as_ref().and_then(|t| t.get(k)), 0.0)) * stk;
    }
    let unhoused = if stock_sf > 0.0 { min(0.5, short_sf / stock_sf) } else { 0.0 };
    let scores: Vec<f64> = if unhoused > 0.01 { model.blocks.iter().map(|b| score_now(s, b)).collect() } else { Vec::new() };
    let spill = |bi: usize| -> f64 {
        if scores.is_empty() { return 0.0; }
        let (mut wsum, mut dsum) = (0.0, 0.0);
        for (o, (w, d)) in model.passed_by(bi).iter().zip(&scores).enumerate() { if o != bi { wsum += *w as f64; dsum += *w as f64 * d; } }
        if wsum > 0.0 { SPILL_GAIN * unhoused * max(0.0, dsum / wsum - scores[bi]) } else { 0.0 }
    };
    // read once for every block: nothing here writes on the state
    let by: Vec<[f64; 6]> = super::lanes::each(model.blocks.len(), 16, |bi| {
        let b = &model.blocks[bi];
        let [j, h, r] = pushes(near[bi].trips(), opened_at(s, model, bi));
        [j, h, r, spill(bi), pole_lift(s, b), transit_lift(s, b)]
    });
    let (mut centre, mut feet) = (0.0, 0.0);
    for (w, p) in model.feet.iter().zip(&by) { centre += p.iter().sum::<f64>() * w; feet += w; }
    Pushes { by, centre: centre / max(1.0, feet) }
}

/// tickDemand: a month of the blocks' demand.
pub fn tick_demand(s: &mut GameState, parcels: &JsMap<ParcelRecord>) {
    let model = demand_model(parcels);
    if model.blocks.is_empty() { return; }
    let who = people(s, parcels, &model);
    let near = model.all_passers(&who);
    let mut ss = JsMap::new();
    for (k, v) in &model.sector_share { ss.set(k, JsNum(*v)); }
    s.econ.sectorShare = Some(ss);
    // (what a game saved before `people` counted the staff kept of its trades' hiring)
    s.blockJ = None;

    tick_transit(s, &model, parcels);

    // a block of yours, by the first of your addresses on it
    let mut mine: HashMap<String, (String, f64)> = HashMap::new();
    for bbl in s.holdings.keys().chain(s.developments.keys()) {
        if let Some(id) = model.block_of(bbl).filter(|i| !i.is_empty()) {
            if !mine.contains_key(id) { mine.insert(id.to_string(), parcels.get(bbl).map_or((bbl.to_string(), 50.0), |p| (p.address.clone(), p.demandScore.0))); }
        }
    }

    let p = push_all(s, &model, &near);
    // the shops' catchments: the workers and the homes within REACH_M, nearer ones counting for more. (Not those that pass:
    // what a shop can pay is its catchment over its address's rent, each against the town's (streetmonth.rs foot_of), and
    // rents fall off from corner to corner far faster than the town's walkers do. Read off them, shop leases signed 10%
    // dearer over 14 towns. TODO.md has it.)
    let mut foot = JsMap::new();
    for b in &model.blocks {
        let mut v = Here::default();
        for &(o, w) in &b.neighbours { v.add(&who[o], w); }
        foot.set(&b.id, JsNum(v.jobs + v.homes));
    }
    s.blockFoot = Some(foot);

    // a block that is no longer yours is told of afresh if it is again
    if let Some(m) = s.blockSaid.as_mut() { m.retain(|k, _| mine.contains_key(k)); }
    for (b, by) in model.blocks.iter().zip(&p.by) {
        let anchor = or(s.blockA.as_ref().and_then(|a| a.get(&b.id)), 0.0);
        let now = or(s.blockD.get(&b.id), 0.0);
        // from the score it has: a game saved under the old limits can hold more in `blockE` than ever showed
        let was = now - anchor;
        let e = fixed(was + (by.iter().sum::<f64>() - p.centre - was) * T::MOMENTUM, 2);
        let blocks_e = s.blockE.get_or_insert_with(JsMap::new);
        if e == 0.0 { blocks_e.remove(&b.id); } else { blocks_e.set(&b.id, JsNum(e)); }
        let next = fixed(anchor + e, 2);
        if next == 0.0 { s.blockD.remove(&b.id); } else { s.blockD.set(&b.id, JsNum(next)); }
        if let Some((addr, base)) = mine.get(&b.id) {
            // each ten points of its score, up or down, since the opening, and none of them twice: `blockSaid` is the furthest
            // one told, or where it stood when the block became yours
            let at = |d: f64| lots::live_demand_at(s, *base, &b.id, d);
            let z = ((at(next) - at(anchor)) / 10.0).trunc();
            let told = s.blockSaid.as_ref().and_then(|m| m.get(&b.id)).map(|x| x.0);
            let new = told.is_some_and(|a| z != 0.0 && (z.abs() > a.abs() || z * a < 0.0));
            if new || told.is_none() { s.blockSaid.get_or_insert_with(JsMap::new).set(&b.id, JsNum(z)); }
            if new {
                let (step, year) = (number_to_string(z.abs() * 10.0), number_to_string(T::START_YEAR));
                let (kind, text) = if z > 0.0 { ("deal", format!("Demand up {step} points around {addr} since {year}. Rents, tenant credit and land values rising.")) }
                    else { ("warn", format!("Demand down {step} points around {addr} since {year}. Vacancy rising, values falling.")) };
                news_at(s, kind, text, None);
            }
        }
    }

    let opened: Vec<(Option<String>, String, String, f64)> = s.lines.iter().flatten().filter(|l| s.month.0 == l.openM.0)
        .map(|l| (l.siteBbl.clone().or_else(|| l.bbl.clone()), kind_str(l.kind).to_string(), l.name.clone(), 2000.0 + (or(l.rumorM.as_ref(), l.annM.0) / 12.0).floor())).collect();
    for (bbl, kind, name, since) in opened { news_at(s, "event", work_opened(&kind, &name, since), bbl); }
}

/// Every block's pushes in points, as `push_all` has them, and the town's average that comes off them (src/bin/demand-read.rs).
pub fn push_table(s: &GameState, parcels: &JsMap<ParcelRecord>) -> (Vec<[f64; 6]>, f64) {
    let model = demand_model(parcels);
    let p = push_all(s, &model, &model.all_passers(&people(s, parcels, &model)));
    (p.by, p.centre)
}

/// blockReport: who is within five minutes' walk of a lot, and what has moved its demand, for the panel (the model's numbers, phrased
/// for a person; actions/city.rs). Every point of it is a point of that lot's own 0 to 100 score, the one the map and the
/// panels show; for a joined site, its best lot's (lots.rs resolve_only_on). None for a block the model does not know.
pub fn block_report(s: &GameState, parcels: &JsMap<ParcelRecord>, block: &str, bbl: &str) -> Option<serde_json::Value> {
    use serde_json::{json, Value};
    let num = |x: f64| serde_json::to_value(x).unwrap_or(Value::Null);
    let model = demand_model(parcels);
    let live = |r: &ParcelRecord| lots::live_demand(s, r.demandScore.0, &r.block);
    let joined = s.merged.iter().flat_map(|m| m.0.iter()).filter(|(_, site)| site.as_str() == bbl).map(|(c, _)| c.as_str());
    let lot = joined.chain(std::iter::once(bbl)).filter_map(|b| parcels.get(b)).fold(None, |best: Option<&ParcelRecord>, r| match best { Some(x) if live(x) >= live(r) => best, _ => Some(r) });
    let &bi = model.block_ix.get(lot.map_or(block, |r| r.block.as_str()))?;
    let b = &model.blocks[bi];
    let base = lot.map_or(b.base_d, |r| r.demandScore.0);
    let score = |push: f64| lots::live_demand_at(s, base, &b.id, or(s.blockA.as_ref().and_then(|a| a.get(&b.id)), 0.0) + push);
    let who = people(s, parcels, &model);
    let mut v = Here::default();
    for o in model.five_min(bi) { v.add(&who[o], 1.0); }
    let p = push_all(s, &model, &model.all_passers(&who));
    let by = p.by[bi];
    let heads = by.iter().sum::<f64>() - p.centre;
    let (open, to) = (score(0.0), score(heads));
    // the points of score a point of push is worth on the way there (nowhere to go: at its opening)
    let k = if heads.abs() > 0.5 { (to - open) / heads } else { score(0.5) - score(-0.5) };
    let pts = |x: f64| num(fixed(x * k, 1));
    // who works there, by trade
    let mut trades: Vec<(&str, f64)> = T::SECTORS.iter().map(|k| (*k, 0.0)).collect();
    for o in model.five_min(bi) { for bbl in &model.blocks[o].bbls {
        let rents = s.holdings.get(bbl).map(|h| &h.tenants).or_else(|| s.econ.streetRolls.as_ref()?.get(bbl).map(|r| &r.t));
        for t in rents.into_iter().flatten() {
            let n = contribution(t.r#use.map_or("office", |u| u.as_str()), nz(t.sf.0) * super::leasedesk::suite_fit(t)).0;
            if let Some(x) = trades.iter_mut().find(|x| x.0 == t.sector.as_str()) { x.1 += n; }
        }
    } }
    let all = max(1e-9, trades.iter().map(|x| x.1).sum::<f64>());
    super::firmops::js_sort_by(&mut trades, |x, y| y.1 - x.1);
    let mut line: Option<(String, f64, f64, &'static str)> = None;
    for l in s.lines.iter().flatten() {
        let sig = or(l.sigma.as_ref(), T::LINE_SIGMA);
        let d = fmath::hypot(&[b.cx - l.cx.0, b.cy - l.cy.0]);
        if d > sig * 1.6 { continue; }
        let p = l.pts.0 * fmath::exp(-(d * d) / (2.0 * sig * sig));
        if line.as_ref().is_none_or(|x| p > x.2) { line = Some((l.name.clone(), l.openM.0 - s.month.0, p, kind_str(l.kind))); }
    }
    Some(json!({
        "jobs": num(round(v.jobs)), "residents": num(round(v.homes * T::PEOPLE_PER_HOME)), "amenitySf": num(round(v.shops)),
        "open": num(open), "now": num(lots::live_demand(s, base, &b.id)), "to": num(to),
        "why": json!({ "offices": pts(by[0]), "homes": pts(by[1]), "shops": pts(by[2]), "spill": pts(by[3]), "employer": pts(by[4]), "works": pts(by[5]), "town": pts(-p.centre) }),
        "trades": trades.iter().take(3).filter(|x| x.1 > 0.0).map(|(k, n)| json!({ "k": k, "label": T::get(T::INDUSTRY_LABEL, k).unwrap_or(""), "share": num(n / all) })).collect::<Vec<_>>(),
        "line": line.map_or(Value::Null, |(name, out, p, kind)| json!({ "name": name, "monthsOut": num(out), "pts": pts(p), "kind": kind })),
    }))
}

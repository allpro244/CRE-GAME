//! dev.ts tickCityGrowth and the steps it runs, bottom-up.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsNum, Nullable};
use super::appr::BUILT_CLASSES;
use super::tables as tb;

/// dev.ts TYPICAL_SF: the measured median building of the generated city [D].
pub const TYPICAL_SF: f64 = 26_000.0;
/// dev.ts MAINTENANCE_SHARE: repair and fit-out's share of construction work [S~].
const MAINTENANCE_SHARE: f64 = 0.45;

fn gm(m: &crate::state::JsMap<JsNum>, k: &str) -> Option<f64> { m.get(k).map(|v| v.0) }
/// The share of a use's floor being built at any time in an ordinary year: what is finished a year x how long one takes.
fn in_air(k: &str) -> f64 {
    let bm = tb::get(tb::BUILD_MONTHS, k).unwrap();
    tb::get(tb::COMPLETION_SHARE, k).unwrap() * ((bm[0] + bm[1]) / 2.0) / 12.0
}

/// market.ts refPipeShare.
pub fn ref_pipe_share(e: &Econ) -> f64 {
    let (mut tot, mut acc, mut flat) = (0.0, 0.0, 0.0);
    for k in BUILT_CLASSES {
        let w = max(0.0, gm(&e.stock, k).unwrap_or(0.0));
        tot += w; acc += w * in_air(k); flat += in_air(k);
    }
    if tot > 0.0 { acc / tot } else { flat / BUILT_CLASSES.len() as f64 }
}

/// The town's new building in an ordinary year, in typical jobs under way at once.
fn town_work(n_lots: usize, e: &Econ) -> f64 {
    let mut stock = 0.0;
    for k in BUILT_CLASSES { stock += gm(&e.stock, k).unwrap_or(0.0); }
    if stock > 0.0 { (stock * ref_pipe_share(e)) / TYPICAL_SF } else { n_lots as f64 / 165.0 }
}
/// The same in the rest of the region: on the floor its firms need beyond what they hold in town, and its renters' flats at what a
/// household takes in town (economy.rs economy_to_engine). On the day a game opens the floor is read off the heads its economy opened
/// with. None before there is an economy.
fn work_off_map(s: &GameState) -> Option<f64> {
    let e = &s.econ;
    let eco = e.eco.as_ref()?;
    let opening = if eco.floorSf.is_none() { Some(super::economy::region_floor(&s.economy.as_ref()?.cur.as_ref()?.heads)) } else { None };
    let floor = eco.floorSf.as_ref().or(opening.as_ref())?;
    let held = |k: &str| gm(&e.occupied, k).unwrap_or(0.0);
    let here = eco.islandWant.map_or(0.0, |v| v.0);
    Some(BUILT_CLASSES.iter().map(|k| in_air(k) * if *k == "multifamily" {
        if here > 0.0 { max(0.0, eco.renters.0 - here) * held(k) / here } else { 0.0 }
    } else { max(0.0, gm(floor, k).unwrap_or(0.0) - held(k)) }).sum::<f64>() / TYPICAL_SF)
}

/// dev.ts crewCapacity: the town's own part of the region's crews, which is what stands half built on the day a game opens.
pub fn crew_capacity(n_lots: usize, e: &Econ) -> f64 { max(1.0, round(town_work(n_lots, e) * e.crewIdx.map(|v| v.0).unwrap_or(1.0))) }

/// dev.ts jobLoad.
pub fn job_load(s: &GameState) -> f64 {
    let mut load = 0.0;
    for j in s.cityJobs.iter().flatten() {
        if j.orphaned != Some(true) && j.startM.0 <= s.month.0 && j.gc.map(|g| g.0) != Some(tb::OUT_OF_TOWN) { load += max(0.0, j.sf.0) / TYPICAL_SF; }
    }
    for (_, d) in s.developments.0.iter() {
        if d.startM.0 <= s.month.0 && d.gc.map(|g| g.0) != Some(tb::OUT_OF_TOWN) { load += max(0.0, d.sf.0) / TYPICAL_SF; }
    }
    load
}

/// dev.ts tickCrews. THE TRADES ARE THE REGION'S. A contractor hires, and takes work, as far as a crew will drive in a morning, and
/// the mapped town is only a part of that. So the crews, and the work that fills them, are counted over the whole region: the
/// town's own jobs one by one, the rest at an ordinary year's building on the floor there.
///
/// ONLY WORK UNDER CONTRACT USES CREWS (#1911). A contractor's backlog is signed construction contracts (Associated Builders and
/// Contractors, Construction Backlog Indicator, method note: work under contract, not yet done) [S]. Plans on file count in
/// `buildDemand`, which reads who is after land (CONSTRUCTION_COST_FINDINGS.md).
pub fn tick_crews(s: &mut GameState, n_lots: usize) {
    let (live, town, away) = (job_load(s), town_work(n_lots, &s.econ), work_off_map(s).unwrap_or(0.0));
    // building off the map moves with the nation's cycle, as the trades' orders do
    let pace = s.economy.as_ref().map_or(1.0, |x| crate::fmath::exp(super::economy::nation_cycle(&s.econ, x, super::economy::industry_index("construction"))));
    let e = &mut s.econ;
    // a plan counts at the share of its use's plans that start (plans.rs), as it does in the land's supply
    let plans = BUILT_CLASSES.iter().map(|k| om(&e.filed, k).unwrap_or(0.0) * om(&e.planRho, k).unwrap_or(1.0)).sum::<f64>() / TYPICAL_SF;
    let (first, was) = (e.crewAway.is_none(), e.crewWorkforce.map_or(1.0, |v| v.0));
    let older = first && e.gcs.is_some();
    let mut ci = e.crewIdx.map(|v| v.0).unwrap_or(1.0);
    // an older save counted the town's trades alone: the rest of the region's stand at an ordinary year's
    if older { ci = (town * ci + away) / (town + away); }
    // repair and fit-out go with the buildings, however many contractors there are
    let steady = (town + away) * (MAINTENANCE_SHARE / (1.0 - MAINTENANCE_SHARE));
    let crews = max(1.0, (town + away + steady) * ci);
    let util = (live + away * pace + steady) / crews;
    e.crewWorkforce = Some(JsNum(crews));
    e.crewSteady = Some(JsNum(steady));
    e.crewAway = Some(JsNum(away * pace));
    let cu0 = e.crewUtil.filter(|_| !older).map_or(util, |v| v.0);
    let cu = cu0 + 0.08 * (util - cu0);
    e.crewUtil = Some(JsNum(cu));
    let lost = min(0.9, e.gcs.as_ref().map(|g| g.crewLoss.0).unwrap_or(0.0));
    if let Some(g) = e.gcs.as_mut() { g.crewLoss = JsNum(0.0); }
    e.crewIdx = Some(JsNum(ci * (1.0 + 0.010 * (cu - 1.0)) * (1.0 - lost)));
    let new_book = (live + plans) / max(1e-6, town);
    let bd0 = e.buildDemand.map(|v| v.0).unwrap_or(new_book);
    let bd = bd0 + 0.08 * (new_book - bd0);
    e.buildDemand = Some(JsNum(bd));
    let bn0 = e.buildNorm.map(|v| v.0).unwrap_or(bd);
    e.buildNorm = Some(JsNum(bn0 + 0.008 * (bd - bn0)));
    if first { super::contractors::strike_book(s, was); }
}

// ---------------------------------------------------------------- the exit valves

/// dev.ts CAPITULATED_M: the landlords' package at its deepest this long [K].
const CAPITULATED_M: f64 = 24.0;

fn om(m: &Option<crate::state::JsMap<JsNum>>, k: &str) -> Option<f64> { m.as_ref().and_then(|m| m.get(k)).map(|v| v.0) }

/// market.ts residenceVac.
fn residence_vac(e: &Econ, k: &str) -> f64 {
    let stk = max(1.0, gm(&e.stock, k).unwrap_or(0.0));
    (super::econ::dark_sf_of(e, k) + super::econ::between_tenants_sf(gm(&e.occupied, k).unwrap_or(0.0), k, e)) / stk
}
/// dev.ts surplusSf.
fn surplus_sf(e: &Econ, k: &str) -> f64 {
    let stock = gm(&e.stock, k).unwrap_or(0.0);
    let empty = max(0.0, stock - gm(&e.occupied, k).unwrap_or(0.0));
    max(0.0, empty - residence_vac(e, k) * stock)
}
/// dev.ts onSchedule.
fn on_schedule(s: &GameState, key: &str, rate: f64) -> f64 {
    if !(rate > 0.0) { return 0.0; }
    let x = (s.month.0 - 1.0) * rate + super::demand::hash01(&format!("{}:sched:{}", crate::fmt::number_to_string(s.seed.0), key));
    (x + rate).floor() - x.floor()
}
/// The feet of one use in a building that the month's count took as let: off the street's roll, or off the record of what
/// you held when the month opened (street.rs `sync_street_rolls`), which a buyout or a sale since has not touched.
fn counted_let(s: &GameState, rec: &ParcelRecord, k: &str) -> f64 {
    let (e, bbl, cap) = (&s.econ, &rec.bbl, super::lots::use_rentable_sf(rec, k));
    let feet = if k == "multifamily" {
        match e.heldFlats.as_ref().and_then(|m| m.get(bbl)) {
            Some(o) => cap * o.0,
            None => e.flatRolls.as_ref().and_then(|m| m.get(bbl)).map_or(0.0, |r| r.occ.0),
        }
    } else {
        let roll = e.heldTenants.as_ref().and_then(|m| m.get(bbl)).or_else(|| e.streetRolls.as_ref().and_then(|m| m.get(bbl)).map(|r| &r.t));
        roll.into_iter().flatten().filter(|t| t.r#use.map_or(rec.class.as_str(), |u| u.as_str()) == k).map(|t| max(0.0, t.sf.0)).sum()
    };
    if feet > 0.0 { min(feet, cap) } else { 0.0 }
}
/// A BUILDING COMES DOWN, or is emptied to be converted: its floors leave the town's stock, and the tenants on them leave
/// the town's occupied feet the same day. Only the floors used to go, and the tenants stayed until the next month's count: a
/// full shed cleared in a tight market left more space occupied than there was (seed 550991, month 181: 48,419 of 48,420 sf
/// let, then 2,035,139 occupied of 2,007,779).
pub(crate) fn retire_building(s: &mut GameState, rec: &ParcelRecord) {
    let on_street = s.econ.flatRolls.as_ref().is_some_and(|m| m.get(&rec.bbl).is_some());
    for k in BUILT_CLASSES {
        let sf = super::lots::use_rentable_sf(rec, k);
        if !(sf > 0.0) { continue; }
        let gone = counted_let(s, rec, k);
        let e = &mut s.econ;
        super::devmonth::add_stock(e, k, -sf);
        // (the flats are counted after the town's space is, so next month's count reads this one's)
        if on_street && k == "multifamily" { if let Some(f) = e.flatSpace.as_mut() {
            f.cap = JsNum(max(0.0, f.cap.0 - sf));
            f.r#let = JsNum(max(0.0, f.r#let.0 - gone));
        } }
        if !(gone > 0.0) { continue; }
        let was = gm(&e.occupied, k).unwrap_or(0.0);
        let left = max(0.0, was - gone);
        e.occupied.set(k, JsNum(left));
        let c = e.clearedLet.get_or_insert_with(super::econ::zero4);
        c.set(k, JsNum(gm(c, k).unwrap_or(0.0) + was - left));
    }
}
fn owned_by_firm(s: &GameState, bbl: &str) -> bool { crate::state::firm_of(&s.rivals, bbl).is_some() }
/// dev.ts yourDistrict.
fn your_district(s: &GameState, p: &crate::state::JsMap<ParcelRecord>, district: &str) -> bool {
    !district.is_empty() && s.holdings.0.iter().any(|(b, _)| super::lots::resolve_rec_only(p, s, b).is_some_and(|r| r.district == district))
}
fn year_or(rec: &ParcelRecord, alt: f64) -> f64 { if super::market::truthy(rec.yearBuilt.0) { rec.yearBuilt.0 } else { alt } }
fn year_label(rec: &ParcelRecord) -> String { if super::market::truthy(rec.yearBuilt.0) { crate::fmt::number_to_string(rec.yearBuilt.0) } else { "Older".into() } }

/// The screen both valves share: a building nobody holds, plans or protects.
fn clearable(s: &GameState, bbl: &str) -> bool {
    if s.holdings.get(bbl).is_some() || s.developments.get(bbl).is_some() { return false; }
    if s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) || super::appraise::land_lease_of(s, bbl).is_some() { return false; }
    if s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) || s.landmarkCalendar.as_ref().is_some_and(|l| l.get(bbl).is_some()) { return false; }
    if s.cityJobs.iter().flatten().any(|j| j.bbl == bbl) { return false; }
    if owned_by_firm(s, bbl) || s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) { return false; }
    true
}

/// Clear `bbl` to land: its floors and its tenants off the town's count, the record and the paper.
pub fn clear_lot(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, rec: &ParcelRecord, use_: &str, outcome: String, text: String) {
    let bbl = rec.bbl.clone();
    let old_sf = rec.bldgArea.0;
    s.built.set(&bbl, BuiltOverride { class: BuiltClassOrLand::from_js("land").unwrap(), design: None, mix: None, bldgArea: JsNum(0.0), floors: JsNum(0.0), buildSpec: None,
        yearBuilt: JsNum(0.0), suites: None, cov: None, product: None, draw: None, anchors: None, house: None, net: None, shell: None });
    retire_building(s, rec);
    s.demolished = Some(JsNum(s.demolished.map_or(0.0, |v| v.0) + 1.0));
    let mut ev = PropertyEvent { m: s.month, kind: PropertyEventKind::from_js("demolished").unwrap(), r#use: None, sf: Some(JsNum(old_sf)), floors: None, party: None, otherParty: None, amount: None, outcome: Some(outcome) };
    ev.r#use = Some(use_.to_string());
    super::firmops::record_property_event(s, &bbl, ev);
    if your_district(s, p, &rec.district) {
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("info").unwrap(), text, bbl: None, why: None, lease: None });
    }
}

/// dev.ts worthMoreCleared.
fn worth_more_cleared(s: &GameState, lp: &super::value::LandPx, rec: &ParcelRecord, cond: &str) -> bool {
    super::value::income_value_as_is(rec, &s.econ, cond, None) < lp.value(rec) - super::value::wreck_cost(rec.bldgArea.0, s.econ.costIdx.0)
}

/// The worst empty-ish anonymous building of a class, on its own stream (dev.ts's two valves).
fn worst_of(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, keys: &[String], ch: &str, use_: &str, surplus: f64, tries: usize, looks: Option<usize>, min_age: f64, m_zone: bool) -> Option<ParcelRecord> {
    let mk = super::land::market_of(&s.econ);
    let mut snap = super::lots::TownSnap::new(s, p);
    let mut worst: Option<(ParcelRecord, f64)> = None;
    let mut seen = 0;
    for _ in 0..tries {
        if looks.is_some_and(|l| seen >= l) { break; }
        let u = super::nation::draw(s, ch);
        let bbl = &keys[(u * keys.len() as f64).floor() as usize];
        let Some(rec) = super::lots::resolve_rec(p, s, &mut snap, bbl) else { continue };
        if rec.class.as_str() != use_ || !super::market::truthy(rec.bldgArea.0) { continue; }
        seen += 1;
        if rec.bldgArea.0 > surplus * 1.05 { continue; }
        if !clearable(s, bbl) { continue; }
        let age = tb::START_YEAR + (s.month.0 / 12.0).floor() - year_or(&rec, 1900.0);
        if age < min_age { continue; }
        let cond = super::flats::grade_of(s, &rec);
        if cond != "obsolete" && cond != "worn" && cond != "standard" { continue; }
        let cond_w = if cond == "obsolete" { 1.4 } else if cond == "worn" { 1.15 } else { 1.0 };
        let mz = if m_zone && rec.zoneDist.starts_with('M') { 1.25 } else { 1.0 };
        let score = cond_w * mz * age * (1.15 - min(1.0, rec.demandScore.0 / 80.0));
        if worst.as_ref().is_some_and(|(_, w)| score <= *w) { continue; }
        let lp = super::value::LandPx::new(&s.econ, mk.as_ref());
        if !worth_more_cleared(s, &lp, &rec, cond) { continue; }
        worst = Some((rec, score));
    }
    worst.map(|(r, _)| r)
}

/// dev.ts tickIndustrialExit.
pub fn tick_industrial_exit(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, keys: &[String]) {
    let e = &s.econ;
    let ic = e.industComp.map_or(1.0, |v| v.0);
    let deep_old = om(&e.pkgDeepM, "industrial").unwrap_or(0.0) >= CAPITULATED_M;
    if ic > 0.92 && !deep_old { return; }
    let office_short = om(&e.structTight, "office").unwrap_or(0.0) > 0.08
        && gm(&e.cityVac, "office").unwrap_or_else(|| super::citygov::opening_vac("office")) <= residence_vac(e, "office") + 0.015;
    let stock = gm(&e.stock, "industrial").unwrap_or(0.0);
    let surplus = surplus_sf(e, "industrial");
    if surplus < 4000.0 { return; }
    let share = surplus / max(1.0, stock);
    if on_schedule(s, "indust-exit", if office_short { 0.12 } else { min(0.9, 0.3 + 2.2 * share) }) == 0.0 { return; }
    let Some(rec) = worst_of(s, p, keys, "indust", "industrial", surplus, 600, Some(36), 35.0, true) else { return };
    let outcome = format!("{} industrial building demolished, no manufacturing tenants left", year_label(&rec));
    let text = format!("Teardown · {} · vacant industrial, no replacement tenant. Lot held vacant.", rec.address);
    clear_lot(s, p, &rec, "industrial", outcome, text);
}

/// dev.ts tickSurplusExit.
pub fn tick_surplus_exit(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, keys: &[String]) {
    let e = &s.econ;
    let mut cand: Vec<(&str, f64, f64)> = Vec::new();
    for use_ in ["office", "retail", "multifamily"] {
        if om(&e.pkgDeepM, use_).unwrap_or(0.0) < CAPITULATED_M { continue; }
        let stock = gm(&e.stock, use_).unwrap_or(0.0);
        let surplus = surplus_sf(e, use_);
        if surplus < 8000.0 { continue; }
        cand.push((use_, surplus, stock));
    }
    if cand.is_empty() { return; }
    let worst_share = cand.iter().fold(f64::NEG_INFINITY, |a, c| max(a, c.1 / max(1.0, c.2)));
    let pace = min(0.5, max(0.06, worst_share * 2.2));
    if on_schedule(s, "surplus-exit", pace) == 0.0 { return; }
    let chosen = cand.iter().skip(1).fold(cand[0], |a, c| if c.1 > a.1 { *c } else { a });
    let (use_, surplus) = (chosen.0, chosen.1);
    let Some(rec) = worst_of(s, p, keys, "exit", use_, surplus, 36, None, 30.0, false) else { return };
    let outcome = format!("{} {} building demolished after years vacant", year_label(&rec), if use_ == "multifamily" { "apartment" } else { use_ });
    let text = format!("Teardown · {} · {} vacant for years. Lot held vacant.", rec.address, if use_ == "multifamily" { "apartments" } else { "floors" });
    clear_lot(s, p, &rec, use_, outcome, text);
}

/// dev.ts retireOffMapSurplus.
pub fn retire_off_map_surplus(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, keys: &[String]) {
    if s.econ.offMapSf.is_none() {
        let mut mapped = [0.0f64; 4];
        let mut snap = super::lots::TownSnap::new(s, p);
        for bbl in keys {
            let Some(rec) = super::lots::resolve_rec(p, s, &mut snap, bbl) else { continue };
            if rec.class == AssetClass::Land || !super::market::truthy(rec.bldgArea.0) { continue; }
            let let_sf = super::lots::rentable_sf(&rec);
            if let Some(mix) = &rec.mix { for (i, k) in BUILT_CLASSES.iter().enumerate() { mapped[i] += let_sf * mix.get(k).map_or(0.0, |v| v.0); } }
            else if let Some(i) = BUILT_CLASSES.iter().position(|k| *k == rec.class.as_str()) { mapped[i] += let_sf; }
        }
        let mut off = crate::state::JsMap::new();
        for k in BUILT_CLASSES { off.set(k, JsNum(0.0)); }
        for (i, k) in BUILT_CLASSES.iter().enumerate() { off.set(k, JsNum(max(0.0, gm(&s.econ.stock, k).unwrap_or(0.0) - mapped[i]))); }
        s.econ.offMapSf = Some(off);
    }
    for k in BUILT_CLASSES {
        let off = om(&s.econ.offMapSf, k).unwrap_or(0.0);
        if off < 1000.0 { continue; }
        if om(&s.econ.pkgDeepM, k).unwrap_or(0.0) < CAPITULATED_M { continue; }
        let stock = max(1.0, gm(&s.econ.stock, k).unwrap_or(0.0));
        let surplus = surplus_sf(&s.econ, k);
        if surplus <= 0.0 { continue; }
        let share = surplus / stock;
        let cut = min(surplus * (off / stock), off * min(0.004, share * 0.01));
        if cut <= 0.0 { continue; }
        super::devmonth::add_stock(&mut s.econ, k, -cut);
        s.econ.offMapSf.as_mut().unwrap().set(k, JsNum(off - cut));
    }
}

// ---------------------------------------------------------------- the firm's own scheme

/// plans.ts DevScheme: the scheme on site, its floors and product, the market's winning use, and the
/// neighbours it would assemble (bbl, price, surplus).
#[derive(Clone, Debug)]
pub struct DevScheme { pub on: super::firmplans::SchemeOnSite, pub floors: f64, pub product: Option<usize>, pub winner: Option<usize>, pub kids: Vec<(String, f64, f64)> }

/// The best scheme on `site` this firm would build, of the residual's rows (plans.ts devScheme's bestOn).
fn best_on(s: &GameState, r: &Rival, m: &FirmMind, ra: f64, site: &ParcelRecord, sc: Option<&crate::land::ResidualScheme>) -> Option<(super::firmplans::SchemeOnSite, f64, Option<usize>)> {
    let mut best: Option<(super::firmplans::SchemeOnSite, f64, Option<usize>)> = None;
    let Some(sc) = sc else { return None };
    let month = s.econ.m.map_or(0.0, |v| v.0);
    for (ui, _, row) in &sc.all {
        let Some(u) = row else { continue };
        if !(u.work.exit_yield_pct > 0.0) { continue; }
        let use_ = super::land::class_of(*ui);
        if let Nullable::Val(c) = &m.r#box.classes { if !c.iter().any(|x| x.as_str() == use_) { continue; } }
        if m.build == BuildMode::OwnUse && use_ != "office" && use_ != "industrial" { continue; }
        let (lease_share, load, loc_g, _) = super::land::scheme_upkeep(&s.econ, &super::land::as_built(site, &u.built), u.work.stab_noi, month);
        let up = super::firmplans::Upkeep { lease_share, load, loc_g };
        let b = super::firmplans::scheme_at(s, r, m, ra, site, use_, u.usable, u.cost_psf, &u.work, &up);
        if let Some(b) = b { if best.as_ref().map_or(true, |x| b.site > x.0.site) { best = Some((b, u.floors, u.product)); } }
    }
    best
}

/// The map a scheme assembles on (plans.ts devScheme's `map`): the parcel table and the lot adjacency.
pub struct Map<'a> { pub p: &'a crate::state::JsMap<ParcelRecord>, pub adj: Option<&'a crate::state::JsMap<Vec<String>>> }

/// plans.ts devScheme: the firm's own best scheme on the lot, and with the map, each vacant neighbour nobody
/// holds tried in bbl order, joining while its marginal surplus is positive.
pub fn dev_scheme(s: &GameState, r: &Rival, rec: &ParcelRecord, mk: &crate::land::market::Market, map: Option<&Map>) -> Option<DevScheme> {
    let m = super::mind::mind_of(s, r);
    if m.build == BuildMode::None || !(rec.lotArea.0 > 0.0) { return None; }
    let ra = super::firmplans::asset_rate(s, r, &m);
    let scheme = |x: &ParcelRecord| super::land::residual_scheme(x, &s.econ, mk).unwrap_or_else(|_| panic!("devScheme: a lot the land kernel will not take"));
    let sc = scheme(rec);
    let (mut best, mut floors, mut product) = best_on(s, r, &m, ra, rec, sc.as_ref())?;
    let mut cur = rec.clone();
    let mut kids: Vec<(String, f64, f64)> = Vec::new();
    // A site is put together from lots somebody on the register can sign for: one its lender has taken back has no owner
    // there, and is sold on the open market.
    let signs = |b: &str| s.streetDeedHolder.as_ref().is_none_or(|h| h.get(b).is_some());
    if let Some(Map { p, adj: Some(adj) }) = map.filter(|_| signs(&rec.bbl)) {
        let mut ns: Vec<String> = adj.get(&rec.bbl).cloned().unwrap_or_default();
        ns.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
        let mut snap = super::lots::TownSnap::new(s, p);
        for n in &ns {
            if *n == rec.bbl || s.holdings.get(n).is_some() || s.merged.as_ref().is_some_and(|x| x.get(n).is_some()) || owned_by_firm(s, n) || s.developments.get(n).is_some() { continue; }
            if s.cityJobs.iter().flatten().any(|j| j.bbl == *n) || s.cityPlans.iter().flatten().any(|pl| pl.bbl == *n || pl.assemble.as_ref().is_some_and(|a| a.iter().any(|x| x == n))) { continue; }
            if !signs(n) { continue; }
            let Some(kr) = super::lots::resolve_rec(p, s, &mut snap, n) else { continue };
            if kr.class != AssetClass::Land || !(kr.lotArea.0 > 0.0) { continue; }
            let price = super::devfeas::redevelopment_basis(s, &kr, mk);
            let wreck = if kr.bldgArea.0 > 0.0 { super::value::wreck_cost(kr.bldgArea.0, s.econ.costIdx.0) } else { 0.0 };
            if best.site / cur.lotArea.0 * kr.lotArea.0 - price - wreck < 0.0 { continue; }
            let mut merged = cur.clone();
            merged.lotArea = JsNum(cur.lotArea.0 + kr.lotArea.0);
            let Some((b, fl, pr)) = best_on(s, r, &m, ra, &merged, scheme(&merged).as_ref()) else { continue };
            let surplus = b.site - best.site - price - wreck;
            if !(surplus > 0.0) { continue; }
            kids.push((n.clone(), round(price), round(surplus)));
            cur = merged; best = b; floors = fl; product = pr;
        }
    }
    Some(DevScheme { on: best, floors, product, winner: sc.as_ref().map(|x| x.use_), kids })
}

// ---------------------------------------------------------------- the canvass

/// The month's lots by district, each district's in the list's order and the districts in string order: the table's own,
/// so one serves every firm's canvass.
pub(super) struct Districts<'a> { p: &'a crate::state::JsMap<ParcelRecord>, keys: &'a [String], by: std::sync::Arc<Vec<(String, Vec<u32>)>> }
impl<'a> Districts<'a> {
    fn of(p: &'a crate::state::JsMap<ParcelRecord>, keys: &'a [String]) -> Districts<'a> {
        Districts { p, keys, by: std::sync::Arc::new(super::lots::by_district(keys.iter().map(|b| p.get(b).map_or("", |r| r.district.as_str())))) }
    }
    /// `of` for the whole table's lots (lots::town_lots), which keeps them by district.
    pub(super) fn of_table(p: &'a crate::state::JsMap<ParcelRecord>, keys: &'a [String]) -> Districts<'a> {
        let by = super::lots::town_districts(p);
        debug_assert_eq!(by, Districts::of(p, keys).by);
        Districts { p, keys, by }
    }
}
/// dev.ts canvass: `n` doors a month over the districts, in proportion to the firm's own deeds there plus one, each
/// district walked lot by lot from where the firm's cursor stopped (Rival.canvass); a tie for the last door is broken
/// by a hash of firm, district and month. Mutates the cursor; draws nothing. `keys` is the month's lot list.
pub fn canvass(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, keys: &[String], ri: usize, n: f64) -> Vec<String> {
    if !(n > 0.0) || keys.is_empty() { return Vec::new(); }
    canvass_in(s, &Districts::of(p, keys), ri, n).into_iter().map(String::from).collect()
}
/// canvass over the lots already put by district.
pub(super) fn canvass_in<'a>(s: &mut GameState, town: &Districts<'a>, ri: usize, n: f64) -> Vec<&'a str> {
    let by = &town.by;
    if !(n > 0.0) || by.is_empty() { return Vec::new(); }
    let at: crate::fxhash::FxMap<&str, usize> = by.iter().enumerate().map(|(i, (d, _))| (d.as_str(), i)).collect();
    let mut own = vec![0usize; by.len()];
    for b in s.rivals[ri].bbls.iter() { if let Some(&i) = at.get(town.p.get(b).map_or("", |r| r.district.as_str())) { own[i] += 1; } }
    let w: Vec<f64> = own.iter().map(|&k| k as f64 + 1.0).collect();
    let tot: f64 = w.iter().sum();
    let quota: Vec<f64> = w.iter().map(|x| (x * n) / tot).collect();
    let mut take: Vec<f64> = quota.iter().map(|q| q.floor()).collect();
    let mut left = n - take.iter().sum::<f64>();
    let (seed, id, month) = (crate::fmt::number_to_string(s.seed.0), s.rivals[ri].id.clone(), crate::fmt::number_to_string(s.month.0));
    let mut order: Vec<(usize, f64, f64)> = by.iter().enumerate()
        .map(|(i, (d, _))| (i, quota[i] - take[i], super::demand::hash01(&format!("{seed}:canvass:{id}:{d}:{month}")))).collect();
    super::firmops::js_sort_by(&mut order, |a, b| { let d = b.1 - a.1; if d != 0.0 && !d.is_nan() { d } else { b.2 - a.2 } });
    for o in &order { if left <= 0.0 { break; } take[o.0] += 1.0; left -= 1.0; }
    let mut out: Vec<&'a str> = Vec::new();
    let cur = s.rivals[ri].canvass.get_or_insert_with(crate::state::JsMap::new);
    for (i, (d, lots)) in by.iter().enumerate() {
        let k = take[i];
        if k == 0.0 { continue; }
        let len = lots.len();
        let start = (super::demand::hash01(&format!("{seed}:canvass:{id}:{d}")) * len as f64).floor() as usize;
        let at = cur.get(d).map_or(0.0, |v| v.0);
        let m = min(k, len as f64) as usize;
        for j in 0..m { out.push(town.keys[lots[(start + at as usize + j) % len] as usize].as_str()); }
        cur.set(d, JsNum((at + k) % len as f64));
    }
    out
}

/// devTeam.ts tickDevTeams: every living firm's development team, sized each January and for a firm not yet sized,
/// its money read with the parcel table (transfer.rs `size_dev_team_with`).
pub fn tick_dev_teams(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>) {
    for i in 0..s.rivals.len() {
        let r = &s.rivals[i];
        if r.failedM.is_some() || r.retiredM.is_some() { continue; }
        if r.devTeam.is_none() || s.month.0 % 12.0 == 0.0 {
            let town = super::maturities::Town::new(s, p);
            super::devarm::consider(s, i, &town);
            super::transfer::size_dev_team_with(s, i, Some(&town));
        }
    }
}

/// dev.ts tickCityGrowth: the crews, the exit valves, the deliveries, the openings and the builders, the teams, the
/// committed schemes coming due, and every firm's development review.
pub fn tick_city_growth(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, adj: Option<&crate::state::JsMap<Vec<String>>>) {
    if s.cityJobs.is_none() { s.cityJobs = Some(Vec::new()); }
    let keys = super::lots::town_lots(p);
    tick_crews(s, keys.len());
    tick_industrial_exit(s, p, &keys);
    tick_surplus_exit(s, p, &keys);
    retire_off_map_surplus(s, p, &keys);
    super::deliveries::tick_deliveries(s, p);
    super::founders::public_openings(s, p);
    super::founders::tick_builders(s, p, adj);
    tick_dev_teams(s, p);
    super::breakplans::break_committed_plans(s, p, adj);
    super::firmreview::firm_dev_reviews(s, p, &keys, adj);
}

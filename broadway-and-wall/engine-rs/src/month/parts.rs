//! value.ts THE FOUR PARTS (BUILDING_QUALITY_PLAN.md §4.2-4.3): roof, facade,
//! mechanicals and lobby, each worn at its own rate and grade, kept up to its
//! rated life under Maintain, and condition as their weighted mean. A mirror,
//! in the same order of operations, so the floats match bit for bit.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsNum;
use super::tables as T;

/// value.ts PART_IDS, in order: roof, facade, mech, lobby.
pub const PART_IDS: [&str; 4] = ["roof", "facade", "mech", "lobby"];
fn tab(t: &[(&str, f64)], k: &str) -> f64 { T::get(t, k).unwrap() }

pub type Parts = [f64; 4];
pub fn of(p: &BuildingParts) -> Parts { [p.roof.0, p.facade.0, p.mech.0, p.lobby.0] }
pub fn to(p: Parts) -> BuildingParts { BuildingParts { roof: JsNum(p[0]), facade: JsNum(p[1]), mech: JsNum(p[2]), lobby: JsNum(p[3]) } }

/// THE JOBS UNDER WAY on a building's parts: one on each at most, side by side (a roofer, a facade crew, the plant's fitters and
/// the lobby's work in different places). `Holding.program` holds the first, `programsAlso` the rest.
pub fn jobs_on(h: &Holding) -> impl Iterator<Item = &HoldingProgram> { h.program.iter().chain(h.programsAlso.iter().flatten()) }
/// The place in PART_IDS of the part a job (tables.rs PROGRAMS) replaces.
pub fn part_of(id: &str) -> Option<usize> { match id { "roof" => Some(0), "facade" => Some(1), "systems" => Some(2), "lobby" => Some(3), _ => None } }
/// Those parts, a bit each in PART_IDS' order.
pub fn job_bits(h: &Holding) -> u8 { jobs_on(h).filter_map(|p| part_of(&p.id)).fold(0, |a, i| a | 1 << i) }
pub fn start_job(h: &mut Holding, job: HoldingProgram) {
    if h.program.is_none() { h.program = Some(job) } else { h.programsAlso.get_or_insert_with(Vec::new).push(job) }
}
/// The jobs whose month has come, taken off the building.
pub fn take_done(h: &mut Holding, month: f64) -> Vec<HoldingProgram> {
    if !jobs_on(h).any(|p| month >= p.untilM.0) { return Vec::new(); }
    let all: Vec<HoldingProgram> = h.program.take().into_iter().chain(h.programsAlso.take().into_iter().flatten()).collect();
    let (done, left): (Vec<_>, Vec<_>) = all.into_iter().partition(|p| month >= p.untilM.0);
    for p in left { start_job(h, p); }
    done
}
/// Every job dropped: the building is sold, let as land or renovated whole.
pub fn end_jobs(h: &mut Holding) { (h.program, h.programsAlso) = (None, None); }

fn build_spec(rec: &ParcelRecord) -> f64 { rec.buildSpec.map_or(0.5, |v| v.0) }
/// value.ts partSpec
pub fn part_spec(rec: &ParcelRecord, i: usize) -> f64 { super::dealview::part_spec(rec, PART_IDS[i]) }
fn wear_mult(spec: f64) -> f64 { super::dealview::spec_wear_mult(Some(spec)) }
/// value.ts partWear: the part's share of the month's wear at its own grade.
pub fn part_wear(rec: &ParcelRecord, i: usize, wear: f64) -> f64 {
    let (ps, bs) = (part_spec(rec, i), build_spec(rec));
    let w = tab(T::PART_WEAR, PART_IDS[i]);
    if ps == bs { wear * w } else { wear * w * wear_mult(ps) / wear_mult(bs) }
}
/// value.ts partLifeM
pub fn part_life_m(i: usize, spec: f64) -> f64 { round(tab(T::PART_LIFE_Y, PART_IDS[i]) * 12.0 / wear_mult(spec)) }
/// value.ts partNew with a part: where it opens on this building today.
pub fn part_new(rec: &ParcelRecord, month: f64, i: usize) -> f64 {
    min(super::rent::cond_ceiling(rec, month), crate::land::value::opening_cond_idx(part_spec(rec, i)))
}
/// value.ts partMaintainedWear
pub fn part_maintained_wear(rec: &ParcelRecord, i: usize, wear: f64, month: f64) -> f64 {
    let rated = max(0.0, part_new(rec, month, i) - T::PART_END) / part_life_m(i, part_spec(rec, i));
    min(part_wear(rec, i, wear), rated)
}
/// value.ts roofLeaking
pub fn roof_leaking(p: &Parts) -> bool { p[0] < T::PART_END }
/// value.ts partUpkeepBack
pub fn part_upkeep_back(rec: &ParcelRecord, i: usize, wear: f64, month: f64, leaking: bool) -> f64 {
    if leaking && i != 0 { return 0.0; }
    part_wear(rec, i, wear) - part_maintained_wear(rec, i, wear, month)
}
/// value.ts maintainedWear: the parts' maintained wear at their weights.
pub fn maintained_wear(rec: &ParcelRecord, wear: f64, month: f64) -> f64 {
    let mut a = 0.0;
    for i in 0..4 { a += tab(T::PART_WEIGHT, PART_IDS[i]) * part_maintained_wear(rec, i, wear, month); }
    a
}
/// value.ts partsMean
pub fn parts_mean(p: &Parts) -> f64 {
    if p[0] == p[1] && p[1] == p[2] && p[2] == p[3] { return p[0]; }
    let (mut a, mut w) = (0.0, 0.0);
    for i in 0..4 { let k = tab(T::PART_WEIGHT, PART_IDS[i]); a += k * p[i]; w += k; }
    a / w
}
/// value.ts syncParts(h, ceil, rec, month): the parts and condIdx kept as one. Returns the parts.
pub fn sync_parts(h: &mut Holding, ceil: f64, rec: &ParcelRecord) -> Parts {
    let c = h.condIdx.map_or(0.6, |v| v.0);
    if h.parts.is_none() {
        let gone = max(0.0, min(ceil, crate::land::value::opening_cond_idx(build_spec(rec))) - c);
        let mut p = [0.0; 4];
        for i in 0..4 {
            p[i] = max(0.20, min(ceil, min(ceil, crate::land::value::opening_cond_idx(part_spec(rec, i))) - gone * tab(T::PART_WEAR, PART_IDS[i])));
        }
        let d = c - parts_mean(&p);
        if d != 0.0 { for x in p.iter_mut() { *x = max(0.20, min(ceil, *x + d)); } }
        h.condIdx = Some(JsNum(parts_mean(&p)));
        h.parts = Some(to(p));
    }
    let mut p = of(h.parts.as_ref().unwrap());
    let d = c - parts_mean(&p);
    if d == 0.0 { return p; }
    if p[0] == p[1] && p[1] == p[2] && p[2] == p[3] && c >= 0.20 && c <= ceil {
        p = [c; 4];
        h.parts = Some(to(p));
        return p;
    }
    for x in p.iter_mut() { *x = max(0.20, min(ceil, *x + d)); }
    h.condIdx = Some(JsNum(parts_mean(&p)));
    h.parts = Some(to(p));
    p
}
/// The four parts as they stand in `month`: the building's own once a month has worked them out, and until then what that
/// month will make of its condition (sync_parts). Read as one average until then, a roof and a facade fell due together
/// the month a building was bought, and only one of them a month later.
pub fn parts_now(rec: &ParcelRecord, h: &Holding, month: f64) -> Parts {
    if let Some(p) = &h.parts { return of(p); }
    let mut x = h.clone();
    if x.condIdx.is_none() { x.condIdx = Some(JsNum(super::rent::initial_cond_idx(rec, h.boughtM.0, Some(h.condition.as_str())))); }
    sync_parts(&mut x, super::rent::cond_ceiling(rec, month), rec)
}
/// value.ts partDueM: the month a part falls due (now plus what is left of its life).
pub fn part_due_m(rec: &ParcelRecord, i: usize, idx: f64, month: f64) -> f64 {
    let open = part_new(rec, month, i);
    let span = open - T::PART_END;
    let life = part_life_m(i, part_spec(rec, i));
    let eff = if span > 0.0 { max(0.0, life * (open - idx) / span) } else { 0.0 };
    round(month + life - eff)
}

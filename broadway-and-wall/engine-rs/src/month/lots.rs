//! THE LOT AS THE CITY READS IT (value.ts resolveRec and what it stands on;
//! mix.ts, plates.ts, leasing.ts isCommercial). The parcel table is the one
//! lib.rs `parcels_load` handed over (state::PARCELS).
//!
//! value.ts keeps its derived views of the table (the blocks and their
//! neighbours, the trade-area grid, the town's mean ground) in caches keyed on
//! the table's identity and cut; here they are made once per table, when it
//! is loaded (`forget_table`). The month's trade-area snapshot (value.ts
//! DRAW_SNAP) is kept for one state read (`TownSnap`), as a replay's fresh
//! state gives it in TypeScript.
use crate::fmath;
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::{AssetClass, GameState, ParcelRecord, ParcelRecordSiteAt};
use crate::state::{JsMap, JsNum, PARCELS};
use super::tables as T;
use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

/// `x ?? d` on a number read off JSON: null (NaN here) takes the default.
fn or(x: Option<&JsNum>, d: f64) -> f64 { match x { Some(v) if !v.0.is_nan() => v.0, _ => d } }
/// JavaScript truthiness of a number.
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn clamp(v: f64, a: f64, b: f64) -> f64 { max(a, min(b, v)) }

/// The class a delivered building carries, as the deed's class.
fn asset(c: &str) -> AssetClass { AssetClass::from_js(c).expect("class") }

// ── the use mix (mix.ts) ────────────────────────────────────────────────

/// OFFICES OR FLATS OVER SHOPS ARE OFFICES OR FLATS (owner, 2026-12-07, and again 2026-12-31: "When you build an office
/// building with retail on the bottom it should not be called mixed use, same with apartments"). The use upstairs when the
/// building is that use and shops, and the shops are its ground floor or less than half of it; None otherwise. It used to stop
/// at 1.25 floors of shops, and an 8 floor building with 16% retail was "Mixed-Use". A name only: rents, values and the
/// splits by use still read the whole mix.
pub fn over_shops<'a>(mix: impl Iterator<Item = (&'a str, f64)>, floors: f64) -> Option<&'a str> {
    let (mut shops, mut up, mut n) = (0.0, None, 0);
    for (u, v) in mix {
        if !(v > 0.001) { continue; }
        if u == "retail" { shops = v; } else { up = Some(u); n += 1; }
    }
    if !(shops > 0.0) || n != 1 || !matches!(up, Some("office" | "multifamily")) || !(floors >= 2.0) { return None; }
    if shops < 0.5 || shops <= 1.25 / floors { up } else { None }
}
/// The use a job is named by: a mixed scheme that is offices or flats over shops is that use.
pub fn named_use<'a>(use_: &'a str, mix: &'a JsMap<JsNum>, floors: f64) -> &'a str {
    if use_ != "mixed" { return use_; }
    over_shops(mix.0.iter().map(|(k, v)| (k.as_str(), v.0)), floors).unwrap_or(use_)
}
/// mixOf: the building's shares by use; a land or a house lets none.
pub fn mix_of(rec: &ParcelRecord) -> Vec<(String, f64)> {
    let mut out = Vec::new();
    each_use(rec, |k, v| out.push((k.to_string(), v)));
    out
}
/// Each entry of mixOf in its order, read where it stands (no copy of the keys).
pub fn each_use<'a>(rec: &'a ParcelRecord, mut f: impl FnMut(&'a str, f64)) {
    if let Some(m) = &rec.mix { for (k, v) in &m.0 { f(k, v.0); } return; }
    match rec.class { AssetClass::Land | AssetClass::House => {} c => f(c.as_str(), 1.0) }
}
/// One use's share of mixOf (`?? 0`, a null too).
pub(super) fn share_of(rec: &ParcelRecord, k: &str) -> f64 { Building::of(rec).share(k) }
/// useSf: the gross feet of one use.
pub fn use_sf(rec: &ParcelRecord, use_: &str) -> f64 { Building::of(rec).use_sf(use_) }
/// uses: the building's uses, biggest share first (an insertion sort, ties in the mix's order).
pub fn uses(rec: &ParcelRecord) -> Vec<String> { uses_ref(rec).into_iter().map(String::from).collect() }
/// `uses`, the names lent from the record (each carried with its share, a null's 0, while they are sorted).
pub fn uses_ref(rec: &ParcelRecord) -> Vec<&str> {
    let mut m: Vec<(&str, f64)> = Vec::new();
    each_use(rec, |k, v| {
        let v = if v.is_nan() { 0.0 } else { v };
        let mut j = m.len();
        m.push((k, v));
        while j > 0 && v - m[j - 1].1 > 0.0 { m[j] = m[j - 1]; j -= 1; }
        m[j] = (k, v);
    });
    m.into_iter().map(|x| x.0).collect()
}
/// commercialShare.
pub fn commercial_share(rec: &ParcelRecord) -> f64 {
    share_of(rec, "office") + share_of(rec, "retail") + share_of(rec, "industrial")
}
/// leasing.ts isCommercial: a building with named tenants in it.
pub fn is_commercial(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && commercial_share(rec) > 0.02 }
pub fn is_commercial_use(u: &str) -> bool { u == "office" || u == "retail" || u == "industrial" }

// ── rentable feet (value.ts) ────────────────────────────────────────────

fn vertical_core_sf(plate: f64, floors: Option<f64>) -> f64 {
    let Some(f) = floors.filter(|f| f.is_finite()) else { return T::CORE_STAIRS_SF + T::CORE_LIFT_SF };
    let fl = round(f);
    if fl <= 1.0 { return 0.0; }
    let lift = fl >= 5.0 || (fl >= 3.0 && plate >= 3000.0);
    T::CORE_STAIRS_SF + if lift { T::CORE_LIFT_SF } else { 0.0 }
}
/// coreLoss: the share of a floor the core takes.
pub fn core_loss(plate: f64, floors: Option<f64>) -> f64 { 0.07 + vertical_core_sf(plate, floors) / max(400.0, plate) }
/// rentableRatio.
pub fn rentable_ratio(plate: f64, floors: Option<f64>) -> f64 { clamp(1.0 - core_loss(plate, floors), 0.72, 0.92) }
/// plateOf.
pub fn plate_of(rec: &ParcelRecord) -> f64 { Building::of(rec).plate() }
/// The share of a building that can be let: what it was measured at when it was built (ParcelRecord.net), else the old rule.
pub fn net_share(rec: &ParcelRecord) -> f64 { Building::of(rec).net_share() }
/// rentableSf.
pub fn rentable_sf(rec: &ParcelRecord) -> f64 {
    if !truthy(rec.bldgArea.0) { return 0.0; }
    rec.bldgArea.0 * net_share(rec)
}
/// useRentableSf.
pub fn use_rentable_sf(rec: &ParcelRecord, use_: &str) -> f64 { Building::of(rec).use_rentable_sf(use_) }

/// What stands on a lot, as its feet are read: lent by a record, or by the table and what was built since (`standing`),
/// with no record made of the two.
#[derive(Clone, Copy)]
pub(super) struct Building<'a> { pub class: AssetClass, pub area: f64, floors: f64, mix: Option<&'a JsMap<JsNum>>, net: Option<JsNum> }
impl<'a> Building<'a> {
    fn of(rec: &'a ParcelRecord) -> Building<'a> { Building { class: rec.class, area: rec.bldgArea.0, floors: rec.floors.0, mix: rec.mix.as_ref(), net: rec.net } }
    /// What stands on the table's lot now, as resolve_rec_only's record has it.
    pub(super) fn standing(s: &'a GameState, rec: &'a ParcelRecord) -> Building<'a> {
        match s.built.get(&rec.bbl) {
            Some(b) => Building { class: asset(b.class.as_str()), area: b.bldgArea.0, floors: b.floors.0, mix: b.mix.as_ref(), net: b.net },
            None => Building::of(rec),
        }
    }
    fn share(&self, k: &str) -> f64 {
        let v = match (self.mix, self.class) {
            (Some(m), _) => m.0.iter().find(|(x, _)| x == k).map(|(_, v)| v.0),
            (None, AssetClass::Land | AssetClass::House) => None,
            (None, c) => (c.as_str() == k).then_some(1.0),
        };
        v.filter(|v| !v.is_nan()).unwrap_or(0.0)
    }
    fn use_sf(&self, use_: &str) -> f64 { (if truthy(self.area) { self.area } else { 0.0 }) * self.share(use_) }
    fn plate(&self) -> f64 { if !truthy(self.area) || !truthy(self.floors) { T::REF_PLATE_SF } else { self.area / max(1.0, self.floors) } }
    fn net_share(&self) -> f64 { self.net.map_or_else(|| rentable_ratio(self.plate(), Some(max(1.0, if truthy(self.floors) { self.floors } else { 1.0 }))), |n| n.0) }
    pub(super) fn use_rentable_sf(&self, use_: &str) -> f64 { self.use_sf(use_) * self.net_share() }
}

// ── the plates (plates.ts) ──────────────────────────────────────────────

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlateStack { #[serde(rename = "use")] pub use_: String, pub plate_sf: f64, pub floors: f64, pub floor_lo: f64, pub floor_hi: f64 }

/// stacksOf: the commercial uses stacked, retail at grade, then industrial, then office.
pub fn stacks_of(rec: &ParcelRecord) -> Vec<PlateStack> {
    let total_floors = max(1.0, if truthy(rec.floors.0) { rec.floors.0 } else { 1.0 });
    let weights: Vec<(&str, f64)> = uses_ref(rec).into_iter().filter(|u| is_commercial_use(u))
        .map(|u| (u, use_rentable_sf(rec, u))).filter(|(_, sf)| *sf > 0.0).collect();
    let comm_sf = weights.iter().fold(0.0, |a, w| a + w.1);
    if !(comm_sf > 0.0) { return Vec::new(); }
    let mf_sf = use_rentable_sf(rec, "multifamily");
    let r = rentable_sf(rec);
    let bldg = if truthy(r) { r } else { comm_sf + mf_sf };
    let mut comm_floors = total_floors;
    if mf_sf > 0.0 && bldg > 0.0 { comm_floors = max(1.0, min(total_floors, round((comm_sf / bldg) * total_floors))); }
    let order = |u: &str| match u { "retail" => 0, "industrial" => 1, "office" => 2, _ => 99 };
    let mut sorted = weights;
    sorted.sort_by(|a, b| order(a.0).cmp(&order(b.0)));
    let mut cursor = 1.0;
    let mut remaining = comm_floors;
    let mut stacks: Vec<PlateStack> = Vec::new();
    let n = sorted.len();
    for (i, (use_, sf)) in sorted.into_iter().enumerate() {
        let after = (n - i - 1) as f64;
        if remaining <= 0.0 && !stacks.is_empty() {
            let (floors, floor_lo, floor_hi) = stacks.last().map(|l| (l.floors, l.floor_lo, l.floor_hi)).unwrap();
            stacks.push(PlateStack { use_: use_.into(), plate_sf: sf / floors, floors, floor_lo, floor_hi });
            continue;
        }
        let mut floors = if i == n - 1 { max(1.0, remaining) } else {
            let want = max(1.0, round((sf / comm_sf) * comm_floors));
            let cap = if remaining > after { remaining - after } else { remaining };
            max(1.0, min(want, max(1.0, cap)))
        };
        floors = max(1.0, min(floors, max(1.0, if truthy(remaining) { remaining } else { 1.0 })));
        stacks.push(PlateStack { use_: use_.into(), plate_sf: sf / floors, floors, floor_lo: cursor, floor_hi: cursor + floors - 1.0 });
        cursor += floors;
        remaining = max(0.0, remaining - floors);
    }
    stacks
}
/// stackForUse.
pub fn stack_for_use(rec: &ParcelRecord, use_: &str) -> Option<PlateStack> {
    if !is_commercial_use(use_) { return None; }
    stacks_of(rec).into_iter().find(|s| s.use_ == use_)
}
/// marketNormSuiteSf.
pub fn market_norm_suite_sf(use_: &str, plate: f64) -> f64 {
    if !is_commercial_use(use_) { return 900.0; }
    min(plate, T::get(T::MARKET_NORM_SF, use_).unwrap_or(f64::NAN))
}
/// typicalSuiteSf.
pub fn typical_suite_sf(rec: &ParcelRecord, use_: &str) -> f64 {
    let u = use_rentable_sf(rec, use_);
    let a = max(1.0, if truthy(u) { u } else { rentable_sf(rec) });
    if use_ == "multifamily" { return min(a, 900.0); }
    let plate = stack_for_use(rec, use_).map_or(a, |s| s.plate_sf);
    market_norm_suite_sf(use_, plate)
}

// ── live demand (value.ts) ──────────────────────────────────────────────

/// liveDemand: a lot's demand score moved by its block's drift since the opening.
pub fn live_demand(s: &GameState, base: f64, block: &str) -> f64 { live_demand_at(s, base, block, or(s.blockD.get(block), 0.0)) }
/// live_demand with the block's drift in hand.
pub(super) fn live_demand_at(s: &GameState, base: f64, block: &str, drift: f64) -> f64 {
    let anchor = or(s.blockA.as_ref().and_then(|a| a.get(block)), 0.0);
    let start = max(2.0, min(100.0, base + anchor));
    let moved = drift - anchor;
    if !truthy(moved) { return start; }
    let p = max(0.005, min(0.995, start / 100.0));
    let x = fmath::log(p / (1.0 - p)) + moved * T::DRIFT_LOGIT_PER_PT;
    // (from where it stands: a lot at 100 has no log-odds of its own, and fell to 99.5 on its first move, up or down)
    max(2.0, min(100.0, start + 100.0 * (1.0 / (1.0 + fmath::exp(-x)) - p)))
}

// ── the record (value.ts resolveRecOnly, resolveBase, anchorOpen) ───────

fn anchor_open(s: &GameState, bbl: &str, names: Option<&Vec<String>>) -> bool {
    let Some(h) = s.holdings.get(bbl) else { return true };
    let Some(names) = names.filter(|n| !n.is_empty()) else { return true };
    h.tenants.iter().any(|t| names.contains(&t.name) && t.endM.0 > s.month.0)
}

/// value.ts specOfGrades: five equal grades are that grade; otherwise the grades at their hard-cost shares, in GRADE_KEYS order.
pub fn spec_of_grades(g: &crate::state::types::BuildGrades) -> f64 {
    let v = [g.bones.0, g.roof.0, g.facade.0, g.mech.0, g.lobby.0];
    if v[0] == v[1] && v[1] == v[2] && v[2] == v[3] && v[3] == v[4] { return v[0]; }
    let mut a = 0.0;
    for (i, k) in ["bones", "roof", "facade", "mech", "lobby"].iter().enumerate() { a += super::tables::get(super::tables::GRADE_SHARE, k).unwrap_or(0.0) * v[i]; }
    a
}

/// resolveBase: what stands on the lot now, its zoning, its live demand and what its land has been priced at (apprmonth.rs).
fn resolve_base(s: &GameState, rec: &ParcelRecord) -> ParcelRecord {
    let mut r = resolve_standing(s, rec);
    r.landKept = s.landKept.as_ref().and_then(|k| k.get(&rec.bbl)).copied();
    r.siteKept = s.siteKept.as_ref().and_then(|k| k.get(&rec.bbl)).copied();
    // a bare lot is taxed on January's appraisal (cityappr.rs, value.rs lot_statement_at)
    if r.class == AssetClass::Land || !(r.bldgArea.0 > 0.0) {
        r.landTaxed = s.cityAppr.as_ref().and_then(|a| a.get(&rec.bbl)).map(|a| JsNum(super::cityappr::land_shown(s, a, &rec.bbl)));
    }
    r
}
fn resolve_standing(s: &GameState, rec: &ParcelRecord) -> ParcelRecord {
    let bbl = rec.bbl.as_str();
    let b = s.built.get(bbl);
    let adj = or(s.landAdj.get(bbl), 0.0);
    let dd = or(s.blockD.get(&rec.block), 0.0);
    let marked = s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some());
    // specOf[bbl] ?? b.buildSpec: a null in specOf falls through, a null buildSpec is kept (null)
    // gradesOf[bbl] (phase 5): the grades' cost-weighted mean (value.ts specOfGrades) before specOf and built
    let grades = s.gradesOf.as_ref().and_then(|x| x.get(bbl));
    let spec: Option<f64> = match grades {
        Some(g) => Some(spec_of_grades(g)),
        None => match s.specOf.as_ref().and_then(|x| x.get(bbl)) {
            Some(v) if !v.0.is_nan() => Some(v.0),
            _ => b.and_then(|b| b.buildSpec).map(|v| v.0),
        },
    };
    let renewed = s.renewedOf.as_ref().and_then(|m| m.get(bbl)).copied();
    // (a drift that has exactly undone the opening's anchor is a move all the same)
    let moved = truthy(dd) || s.blockA.as_ref().is_some_and(|a| truthy(or(a.get(&rec.block), 0.0)));
    if b.is_none() && !truthy(adj) && !moved && !marked && spec.is_none() && renewed.is_none() { return rec.clone(); }
    let mut out = rec.clone();
    if let Some(sp) = spec { out.buildSpec = Some(JsNum(sp)); }
    if let Some(g) = grades { out.grades = Some(g.clone()); }
    if marked {
        let built_far = if rec.lotArea.0 > 0.0 { rec.bldgArea.0 / rec.lotArea.0 } else { 0.0 };
        out.frozenFar = Some(JsNum(built_far));
    }
    if renewed.is_some() { out.effYear = renewed; }
    if truthy(adj) { out.landPsf = JsNum(rec.landPsf.0 * adj); }
    if moved {
        let d1 = live_demand_at(s, rec.demandScore.0, &rec.block, dd);
        out.demandScore = JsNum(d1);
        out.landPsf = JsNum(out.landPsf.0 * ((0.6 + 0.9 * d1 / 100.0) / (0.6 + 0.9 * rec.demandScore.0 / 100.0)));
    }
    if let Some(b) = b {
        out.class = asset(b.class.as_str());
        out.bldgArea = b.bldgArea; out.floors = b.floors; out.yearBuilt = b.yearBuilt;
        out.mix = b.mix.clone();
        out.suites = b.suites.clone();
        out.net = b.net;
        let res = use_rentable_sf(&out, "multifamily");
        out.unitsRes = JsNum(if res > 0.0 { max(1.0, round(res / typical_suite_sf(&out, "multifamily"))) } else { 0.0 });
        if let Some(p) = b.product.as_ref().filter(|p| !p.is_empty()) { out.product = Some(p.clone()); }
        if let Some(d) = b.draw { if anchor_open(s, bbl, b.anchors.as_ref()) { out.retailDraw = Some(d); } }
    }
    out
}

/// What a resolved record's class is, without resolving it.
pub(super) fn class_now(s: &GameState, rec: &ParcelRecord) -> AssetClass { s.built.get(&rec.bbl).map_or(rec.class, |b| asset(b.class.as_str())) }
/// Whether a building stands on a lot of the loaded table, without resolving its record; None with no table loaded, or no such lot.
pub(super) fn built_on(s: &GameState, bbl: &str) -> Option<bool> {
    let on = |p: &JsMap<ParcelRecord>| p.get(bbl).map(|r| class_now(s, r) != AssetClass::Land && s.built.get(bbl).map_or(r.bldgArea.0, |b| b.bldgArea.0) > 0.0);
    // SAFETY: as in with_parcels
    if let Some(p) = LOANED.get() { return on(unsafe { p.as_ref() }); }
    PARCELS.with(|p| p.borrow().as_ref().and_then(on))
}
/// resolveRecOnly (resolveRecBare): the record without its stamps, a merged site assembled.
pub fn resolve_rec_only(parcels: &JsMap<ParcelRecord>, s: &GameState, bbl: &str) -> Option<ParcelRecord> { resolve_only_on(parcels, s, s.merged.as_ref(), bbl) }
/// resolve_rec_only with the lots merged as `merged` has them.
fn resolve_only_on(parcels: &JsMap<ParcelRecord>, s: &GameState, merged: Option<&JsMap<String>>, bbl: &str) -> Option<ParcelRecord> {
    let rec = parcels.get(bbl)?;
    if let Some(m) = merged {
        if m.get(bbl).is_some_and(|p| !p.is_empty()) {
            let mut r = resolve_base(s, rec);
            r.lotArea = JsNum(0.0); r.farMaxComm = JsNum(0.0); r.farMaxRes = JsNum(0.0);
            return Some(r);
        }
        let pieces = pieces_of(parcels, m, bbl, rec);
        if !pieces.is_empty() {
            // A site trades at its best lot's address, as its block stands today. (The best lot's opening demand was read on
            // the lead lot's drift: two lots at 38 and 40 on two blocks joined to a site at 46.)
            let live: Vec<ParcelRecord> = pieces.iter().map(|c| resolve_base(s, c)).collect();
            let dm = live.iter().fold(0.0, |m, c| if c.demandScore.0 > m { c.demandScore.0 } else { m });
            let fm = 0.6 + 0.9 * dm / 100.0;
            let (mut psf, mut comm, mut res, mut kept, mut kept_sf) = (0.0, 0.0, 0.0, 0.0, 0.0);
            for (c, live) in pieces.iter().zip(&live) {
                let a = if c.lotArea.0.is_nan() { 0.0 } else { c.lotArea.0 };
                psf += a * live.landPsf.0 * fm / (0.6 + 0.9 * live.demandScore.0 / 100.0);
                comm += a * c.farMaxComm.0;
                res += a * c.farMaxRes.0;
                if let Some(k) = live.landKept { kept += k.0.0 * k.1.0; kept_sf += k.1.0; }
            }
            let area = area_of(&pieces);
            if area > rec.lotArea.0 {
                let mut site = rec.clone();
                let (front, depth) = site_shape(&pieces, area);
                site.lotFront = front; site.lotDepth = depth;
                site.lotArea = JsNum(area);
                site.farMaxComm = JsNum(comm / max(1.0, area)); site.farMaxRes = JsNum(res / max(1.0, area));
                let mut out = resolve_base(s, &site);
                out.landPsf = JsNum(psf / max(1.0, area)); out.demandScore = JsNum(dm);
                // until its first month as one site its ground is priced at what its lots were (apprmonth.rs tick_land_kept,
                // which drops a folded lot's own price: a lot already in the lead's site is in the lead's price)
                if (kept_sf - area).abs() < 1.0 && kept > 0.0 { out.landKept = Some((JsNum(kept / area), JsNum(area))); }
                return Some(out);
            }
        }
    }
    Some(resolve_base(s, rec))
}
/// The lot and the lots folded into it (none, where none are).
fn pieces_of<'a>(parcels: &'a JsMap<ParcelRecord>, merged: &JsMap<String>, bbl: &str, rec: &'a ParcelRecord) -> Vec<&'a ParcelRecord> {
    let mut kids = merged.0.iter().filter(|(_, p)| crate::state::same(p, bbl)).filter_map(|(c, _)| parcels.get(c)).peekable();
    if kids.peek().is_none() { return Vec::new(); }
    std::iter::once(rec).chain(kids).collect()
}
/// The lots folded into each site, by the lot that leads it.
pub(super) fn joined_lots(s: &GameState) -> crate::fxhash::FxMap<&str, Vec<&str>> {
    let mut out: crate::fxhash::FxMap<&str, Vec<&str>> = Default::default();
    for (c, p) in s.merged.iter().flat_map(|m| m.0.iter()) { if !p.is_empty() { out.entry(p.as_str()).or_default().push(c.as_str()); } }
    out
}
/// A joined site's front and depth: as deep as the lead lot and as wide as that leaves, but along no more street than its
/// lots had between them. The rest of its ground lies behind.
fn site_shape(pieces: &[&ParcelRecord], area: f64) -> (Option<JsNum>, Option<JsNum>) {
    let lead = pieces[0];
    let Some(d) = lead.lotDepth.filter(|d| d.0 > 0.0) else { return (lead.lotFront, lead.lotDepth) };
    let street: f64 = pieces.iter().map(|c| c.lotFront.filter(|f| f.0 > 0.0).map_or(f64::INFINITY, |f| f.0)).sum();
    let front = crate::jsnum::min(area / d.0, street);
    (Some(JsNum(front)), Some(if front < street { d } else { JsNum(area / front) }))
}
fn area_of(pieces: &[&ParcelRecord]) -> f64 { pieces.iter().fold(0.0, |t, c| t + if c.lotArea.0.is_nan() { 0.0 } else { c.lotArea.0 }) }
/// The ground resolve_rec_only's record of the lot has, with no record made.
pub(super) fn lot_area_now(parcels: &JsMap<ParcelRecord>, s: &GameState, bbl: &str, rec: &ParcelRecord) -> f64 {
    let Some(m) = s.merged.as_ref().filter(|m| !m.is_empty()) else { return rec.lotArea.0 };
    if m.get(bbl).is_some_and(|p| !p.is_empty()) { return 0.0; }
    let pieces = pieces_of(parcels, m, bbl, rec);
    if pieces.is_empty() { rec.lotArea.0 } else { max(area_of(&pieces), rec.lotArea.0) }
}
/// lot_area_now with the lot's front and depth (a joined site's: site_shape).
pub(super) fn ground_now(parcels: &JsMap<ParcelRecord>, s: &GameState, bbl: &str, rec: &ParcelRecord) -> (f64, Option<JsNum>, Option<JsNum>) {
    let area = lot_area_now(parcels, s, bbl, rec);
    let (front, depth) = match s.merged.as_ref() {
        Some(m) if area > rec.lotArea.0 => site_shape(&pieces_of(parcels, m, bbl, rec), area),
        _ => (rec.lotFront, rec.lotDepth),
    };
    debug_assert!(resolve_rec_only(parcels, s, bbl).is_some_and(|r| r.lotArea.0.to_bits() == area.to_bits() && r.lotFront == front && r.lotDepth == depth));
    (area, front, depth)
}

// ── the table's geometry (value.ts blockGeo, drawGrid, GROUND_MEAN) ─────

struct Geo {
    /// the table's lots, in its order
    names: Arc<Vec<String>>,
    /// the blocks in first-seen order, each with its lots by their place in the table
    by_block: Vec<(String, Vec<u32>)>,
    block_ix: HashMap<String, usize>,
    /// each block's neighbours within COMP_RADIUS_M and their weights (itself first, at 1)
    neigh: Vec<Vec<(usize, f64)>>,
    /// the lot-area-weighted mean of groundRaw (siteGroundMult)
    ground_mean: f64,
    /// each lot's shore distance and its siteGroundMult, in the table's order
    ground: Vec<(Option<JsNum>, f64)>,
    /// the districts in string order, each with its lots by their place in the table
    districts: Arc<Vec<(String, Vec<u32>)>>,
    /// the trade-area grid's bounds: every deed with a centroid, in table order
    lon0: f64, lon1: f64, lat0: f64, lat1: f64,
}
thread_local! { static GEO: RefCell<Option<Arc<Geo>>> = const { RefCell::new(None) }; }
/// The table changed: its derived views go (state::load_parcels).
pub fn forget_table() { super::owners::forget_table(); GEO.with(|g| *g.borrow_mut() = None); TOWN.with(|t| *t.borrow_mut() = None); super::heldviews::new_hold(); }

fn ground_raw(shore: Option<&JsNum>) -> f64 {
    match shore { Some(m) if m.0 >= 0.0 => 1.0 + T::SITE_FILL_PREMIUM * fmath::exp(-m.0 / T::SITE_FILL_REACH_M), _ => 1.0 }
}

fn geo(parcels: &JsMap<ParcelRecord>) -> Arc<Geo> {
    if let Some(g) = GEO.with(|g| g.borrow().clone()) { return g; }
    let mut by_block: Vec<(String, Vec<u32>)> = Vec::new();
    let mut block_ix: HashMap<String, usize> = HashMap::new();
    let mut acc: Vec<[f64; 3]> = Vec::new();
    for (at, (_, p)) in parcels.0.iter().enumerate() {
        if p.block.is_empty() { continue; }
        let i = *block_ix.entry(p.block.clone()).or_insert_with(|| { by_block.push((p.block.clone(), Vec::new())); acc.push([0.0; 3]); by_block.len() - 1 });
        by_block[i].1.push(at as u32);
        let c = p.centroid;
        acc[i][0] += c.0.0; acc[i][1] += c.1.0; acc[i][2] += 1.0;
    }
    let centre: Vec<Option<(f64, f64)>> = acc.iter().map(|a| if a[2] > 0.0 { Some((a[0] / a[2], a[1] / a[2])) } else { None }).collect();
    let mut neigh = Vec::with_capacity(by_block.len());
    for b in 0..by_block.len() {
        let mut out = vec![(b, 1.0)];
        if let Some(c0) = centre[b] {
            let m_lon = T::M_PER_DEG_LAT * fmath::cos((c0.1 * std::f64::consts::PI) / 180.0);
            for o in 0..by_block.len() {
                if o == b { continue; }
                let Some(c1) = centre[o] else { continue };
                let d = fmath::hypot(&[(c1.0 - c0.0) * m_lon, (c1.1 - c0.1) * T::M_PER_DEG_LAT]);
                if d >= T::COMP_RADIUS_M { continue; }
                out.push((o, 1.0 - d / T::COMP_RADIUS_M));
            }
        }
        neigh.push(out);
    }
    let (mut w, mut x) = (0.0, 0.0);
    for (_, p) in &parcels.0 { if !(p.lotArea.0 > 0.0) { continue; } w += p.lotArea.0; x += p.lotArea.0 * ground_raw(p.shoreM.as_ref()); }
    let (mut lon0, mut lon1, mut lat0, mut lat1) = (f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY, f64::NEG_INFINITY);
    for (_, p) in &parcels.0 {
        let c = p.centroid;
        if c.0.0 < lon0 { lon0 = c.0.0; } if c.0.0 > lon1 { lon1 = c.0.0; }
        if c.1.0 < lat0 { lat0 = c.1.0; } if c.1.0 > lat1 { lat1 = c.1.0; }
    }
    let ground_mean = if w > 0.0 { x / w } else { 1.0 };
    let ground = parcels.0.iter().map(|(_, p)| (p.shoreM, ground_raw(p.shoreM.as_ref()) / ground_mean)).collect();
    let districts = Arc::new(by_district(parcels.0.iter().map(|(_, p)| p.district.as_str())));
    let g = Arc::new(Geo { names: Arc::new(parcels.keys().map(String::from).collect()), by_block, block_ix, neigh, ground_mean, ground, districts, lon0, lon1, lat0, lat1 });
    GEO.with(|c| *c.borrow_mut() = Some(g.clone()));
    g
}

/// A list's places by the district of each, in string order, each district's in the list's order.
pub(super) fn by_district<'a>(of: impl Iterator<Item = &'a str>) -> Vec<(String, Vec<u32>)> {
    let mut by: Vec<(String, Vec<u32>)> = Vec::new();
    for (at, d) in of.enumerate() {
        let i = by.iter().position(|(x, _)| x == d).unwrap_or_else(|| { by.push((d.to_string(), Vec::new())); by.len() - 1 });
        by[i].1.push(at as u32);
    }
    by.sort_by(|a, b| a.0.encode_utf16().cmp(b.0.encode_utf16()));
    by
}
/// by_district of `town_lots`.
pub(super) fn town_districts(parcels: &JsMap<ParcelRecord>) -> Arc<Vec<(String, Vec<u32>)>> { geo(parcels).districts.clone() }
/// Every lot in the table, in its order.
pub(super) fn town_lots(parcels: &JsMap<ParcelRecord>) -> Arc<Vec<String>> { geo(parcels).names.clone() }
/// siteGroundMult: the lot's ground against the town's typical site.
pub fn site_ground_mult(parcels: &JsMap<ParcelRecord>, bbl: &str) -> f64 {
    let g = geo(parcels);
    let at = parcels.position(bbl);
    let shore = at.and_then(|i| parcels.0[i].1.shoreM);
    match at.and_then(|i| g.ground.get(i)) { Some((x, mult)) if *x == shore => *mult, _ => ground_raw(shore.as_ref()) / g.ground_mean }
}

/// townMaturity.
pub fn town_maturity(s: &GameState) -> f64 { min(1.0, max(0.0, s.month.0) / 780.0) }

/// The tallest standing building on one block (value.ts blockTopFloors).
fn block_top_floors(s: &GameState, merged: Option<&JsMap<String>>, parcels: &JsMap<ParcelRecord>, lots: &[u32]) -> f64 {
    let mut top = 0.0;
    for &at in lots {
        let (bbl, rec) = &parcels.0[at as usize];
        let merged = merged.is_some_and(|m| m.get(bbl).is_some_and(|p| !p.is_empty()));
        let d = if merged { None } else { s.built.get(bbl) };
        let (land, floors) = match d { Some(d) => (d.class.as_str() == "land", d.floors.0), None => (rec.class == AssetClass::Land, rec.floors.0) };
        if land || !(floors > 0.0) { continue; }
        if floors > top { top = floors; }
    }
    top
}
/// blockDatumFloors / corniceDatum: the best distance-adjusted height near the block.
pub fn cornice_datum(s: &GameState, parcels: &JsMap<ParcelRecord>, block: &str) -> f64 { cornice_datum_on(s, s.merged.as_ref(), parcels, block) }
fn cornice_datum_on(s: &GameState, merged: Option<&JsMap<String>>, parcels: &JsMap<ParcelRecord>, block: &str) -> f64 {
    // value.ts corniceDatum: memoised per state object for the month (the held state's: month/heldviews.rs)
    super::heldviews::cornice(s, block, || cornice_datum_now(s, merged, parcels, block))
}
fn cornice_datum_now(s: &GameState, merged: Option<&JsMap<String>>, parcels: &JsMap<ParcelRecord>, block: &str) -> f64 {
    let g = geo(parcels);
    let mut datum = 0.0;
    match g.block_ix.get(block) {
        Some(&i) => for &(b, w) in &g.neigh[i] {
            let adjusted = block_top_floors(s, merged, parcels, &g.by_block[b].1) * w;
            if adjusted > datum { datum = adjusted; }
        },
        None => {}
    }
    datum.floor()
}

/// The datum of every block the player doesn't hold whole, for a step that reads every lot not the player's: a block's tallest
/// building is found once, not once for each block near it. (A datum is what the month's first read found, so a block that step
/// does not read is left to the one that does.)
pub(super) fn cornices_ahead(s: &GameState, parcels: &JsMap<ParcelRecord>) {
    super::heldviews::cornices_ahead(s, |known| {
        let g = geo(parcels);
        let tops: Vec<f64> = g.by_block.iter().map(|(_, lots)| block_top_floors(s, s.merged.as_ref(), parcels, lots)).collect();
        let read = |lots: &[u32]| lots.iter().any(|&at| s.holdings.get(&parcels.0[at as usize].0).is_none());
        g.by_block.iter().zip(&g.neigh).filter(|((block, lots), _)| read(lots) && !known(block)).map(|((block, _), near)| {
            let datum = near.iter().fold(0.0, |datum, &(b, w)| { let adjusted = tops[b] * w; if adjusted > datum { adjusted } else { datum } }).floor();
            debug_assert_eq!(datum, cornice_datum_now(s, s.merged.as_ref(), parcels, block));
            (block.clone(), datum)
        }).collect()
    });
}
/// value.ts nearbyLots: the lots within a few streets of a block, each with its distance weight (the block's own at 1).
pub fn nearby_lots(parcels: &JsMap<ParcelRecord>, block: &str) -> Vec<(String, f64)> {
    let g = geo(parcels);
    let mut out = Vec::new();
    match g.block_ix.get(block) {
        Some(&i) => for &(b, w) in &g.neigh[i] { for &at in &g.by_block[b].1 { out.push((parcels.0[at as usize].0.clone(), w)); } },
        None => {}
    }
    out
}

/// The town as the month's first trade-area read found it (value.ts drawSnap): each deed's floor area and floor area x live demand.
/// The held state's steps share one (value.ts keeps it for the state object's month, DRAW_ON): see `TOWN`.
pub struct TownSnap { data: Arc<TownData>, memo: Arc<Mutex<crate::fxhash::FxMap<(String, u64), f64>>> }
pub struct TownData { area: Vec<f64>, ad: Vec<f64>, w: f64, d: f64 }
thread_local! {
    /// The held state's town (value.ts DRAW_SNAP and DRAW_MEMO, keyed on the state, its month and the table):
    /// heldviews' key, and the town and trade areas read in it. A lot split drops it (`forget_table`).
    static TOWN: std::cell::RefCell<Option<((u64, f64), TownSnap)>> = const { std::cell::RefCell::new(None) };
}
/// What a lane reads of this thread's town (month::lanes): the geometry, and the held state's snapshot as it stands.
#[derive(Clone, Default)]
pub(super) struct Lent { geo: Option<Arc<Geo>>, town: Option<((u64, f64), TownSnap)> }
pub(super) fn lend() -> Lent { Lent { geo: GEO.with(|g| g.borrow().clone()), town: TOWN.with(|t| t.borrow().clone()) } }
pub(super) fn borrow(l: Lent, table: Option<&JsMap<ParcelRecord>>) { LOANED.set(table.map(std::ptr::NonNull::from)); GEO.with(|g| *g.borrow_mut() = l.geo); TOWN.with(|t| *t.borrow_mut() = l.town); }
/// The held state's snapshot, where the month has read it already (None: `s` is not held, or nothing has read it yet).
pub(super) fn held_town(s: &GameState) -> Option<TownSnap> {
    let key = super::heldviews::held_key(s)?;
    TOWN.with(|c| c.borrow().as_ref().filter(|(k, _)| *k == key).map(|(_, t)| t.clone()))
}
impl Clone for TownSnap {
    fn clone(&self) -> Self { TownSnap { data: self.data.clone(), memo: self.memo.clone() } }
}
impl TownSnap {
    pub fn new(s: &GameState, parcels: &JsMap<ParcelRecord>) -> TownSnap {
        if let Some(t) = super::heldviews::standing_town(|| Self::build(s, parcels)) { return t; }
        let Some(key) = super::heldviews::held_key(s) else { return Self::build(s, parcels) };
        if let Some(t) = TOWN.with(|c| c.borrow().as_ref().filter(|(k, _)| *k == key).map(|(_, t)| t.clone())) { return t; }
        let t = Self::build(s, parcels);
        TOWN.with(|c| *c.borrow_mut() = Some((key, t.clone())));
        t
    }
    fn build(s: &GameState, parcels: &JsMap<ParcelRecord>) -> TownSnap {
        let n = parcels.len();
        let (mut area, mut ad) = (vec![0.0; n], vec![0.0; n]);
        let (mut w, mut d) = (0.0, 0.0);
        for (i, (b, p)) in parcels.0.iter().enumerate() {
            let a = match s.built.get(b) { Some(x) if !x.bldgArea.0.is_nan() => x.bldgArea.0, _ => if p.bldgArea.0.is_nan() { 0.0 } else { p.bldgArea.0 } };
            if !(a > 0.0) { continue; }
            area[i] = a;
            ad[i] = a * live_demand(s, p.demandScore.0, &p.block);
            w += a; d += ad[i];
        }
        TownSnap { data: Arc::new(TownData { area, ad, w, d }), memo: Default::default() }
    }
}
/// tradeAreaDemand: the demand of the trade area round a lot, weighted by floor area.
pub fn trade_area_demand(snap: &mut TownSnap, parcels: &JsMap<ParcelRecord>, bbl: &str, radius: f64) -> f64 {
    let key = (bbl.to_string(), radius.to_bits());
    if let Some(v) = snap.memo.lock().unwrap().get(&key) { return *v; }
    let Some(me) = parcels.get(bbl) else { return 50.0 };
    let g = geo(parcels);
    let c0 = (me.centroid.0.0, me.centroid.1.0);
    let m_lon = T::M_PER_DEG_LAT * fmath::cos((c0.1 * std::f64::consts::PI) / 180.0);
    let (mut w, mut d) = (0.0, 0.0);
    let (r2lo, r2hi) = (radius * radius * (1.0 - 1e-9), radius * radius * (1.0 + 1e-9));
    let fx = max((g.lon0 - c0.0).abs(), (g.lon1 - c0.0).abs()) * m_lon;
    let fy = max((g.lat0 - c0.1).abs(), (g.lat1 - c0.1).abs()) * T::M_PER_DEG_LAT;
    let sd = &*snap.data;
    if fx * fx + fy * fy < r2lo { w = sd.w; d = sd.d; } else {
        // every deed in table order: the grid's candidates are a superset of the circle in the same order, so the same sum
        for (i, (_, p)) in parcels.0.iter().enumerate() {
            if !(sd.area[i] > 0.0) { continue; }
            let c = p.centroid;
            let (dx, dy) = ((c.0.0 - c0.0) * m_lon, (c.1.0 - c0.1) * T::M_PER_DEG_LAT);
            let d2 = dx * dx + dy * dy;
            if d2 > r2hi || (d2 >= r2lo && fmath::hypot(&[dx, dy]) > radius) { continue; }
            w += sd.area[i];
            d += sd.ad[i];
        }
    }
    let out = fixed(if w > 0.0 { d / w } else if me.demandScore.0.is_nan() { 50.0 } else { me.demandScore.0 }, 2);
    snap.memo.lock().unwrap().insert(key, out);
    out
}

/// resolveRec: the record stamped with the cornice datum, the town's maturity, its site's cost
/// draw and, on a lot big enough to carry a centre, its anchor's trade-area draw.
pub fn resolve_rec(parcels: &JsMap<ParcelRecord>, s: &GameState, snap: &mut TownSnap, bbl: &str) -> Option<ParcelRecord> { resolve_rec_on(parcels, s, s.merged.as_ref(), snap, bbl) }
/// resolve_rec with the lots merged as `merged` has them: a site as it would stand assembled, `s` left as it is.
pub(super) fn resolve_rec_on(parcels: &JsMap<ParcelRecord>, s: &GameState, merged: Option<&JsMap<String>>, snap: &mut TownSnap, bbl: &str) -> Option<ParcelRecord> {
    let mut r = resolve_only_on(parcels, s, merged, bbl)?;
    r.cornice = Some(JsNum(cornice_datum_on(s, merged, parcels, &r.block)));
    r.maturity = Some(JsNum(town_maturity(s)));
    r.siteAt = Some(ParcelRecordSiteAt { m: s.month, seed: s.seed, ground: Some(JsNum(site_ground_mult(parcels, bbl))) });
    if r.class == AssetClass::Land && r.lotArea.0 >= T::ANCHORED_LOT_MIN_SF && !(r.bldgArea.0 > 0.0) {
        let mut draw = JsMap::new();
        for &m in T::ANCHOR_RADII { draw.set(&crate::fmt::number_to_string(m), JsNum(trade_area_demand(snap, parcels, &r.bbl, m))); }
        r.tradeDraw = Some(draw);
    }
    Some(r)
}

thread_local! {
    /// On a lane (month::lanes), for the length of a batch: the loaded table of the thread that shares it out.
    static LOANED: std::cell::Cell<Option<std::ptr::NonNull<JsMap<ParcelRecord>>>> = const { std::cell::Cell::new(None) };
}
/// resolve_rec shared: the record kept while the town stands still (heldviews::standing), else resolved here.
pub fn resolve_rec_shared(parcels: &JsMap<ParcelRecord>, s: &GameState, snap: &TownSnap, bbl: &str) -> Option<std::sync::Arc<ParcelRecord>> {
    super::heldviews::standing_rec(s, bbl, || resolve_rec(parcels, s, &mut snap.clone(), bbl))
}

/// Runs `f` with the loaded parcel table (panics if none was loaded: a step that reads lots needs it).
pub fn with_parcels<R>(f: impl FnOnce(&JsMap<ParcelRecord>) -> R) -> R {
    // SAFETY: lanes.rs `read` holds the table borrowed until every lane is out of the batch, and each clears this first.
    if let Some(p) = LOANED.get() { return f(unsafe { p.as_ref() }); }
    PARCELS.with(|p| f(p.borrow().as_ref().expect("no parcel table loaded (parcels_load)")))
}
/// The kind of building this is, where a table is loaded (a test may play a step with none).
pub(super) fn klass_if_loaded(s: &GameState, bbl: &str) -> Option<&'static str> {
    if LOANED.get().is_none() && PARCELS.with(|p| p.borrow().is_none()) { return None; }
    with_parcels(|p| resolve_rec_only(p, s, bbl)).map(|r| r.class.as_str())
}
/// The table is this thread's loaded one (on a lane, its caller's).
pub(super) fn is_loaded(parcels: &JsMap<ParcelRecord>) -> bool {
    match LOANED.get() { Some(p) => std::ptr::eq(p.as_ptr(), parcels), None => PARCELS.with(|p| p.borrow().as_ref().is_some_and(|t| std::ptr::eq(t, parcels))) }
}

#[cfg(test)]
mod named_tests {
    use super::*;
    fn mix(m: &[(&str, f64)]) -> JsMap<JsNum> { let mut o = JsMap::new(); for (k, v) in m { o.set(k, JsNum(*v)); } o }
    #[test]
    fn offices_or_flats_over_shops_are_named_by_what_is_upstairs() {
        for up in ["office", "multifamily"] {
            // one floor of shops, a little over one (the 16% of 8 floors that read "Mixed-Use"), and two storeys with shops below
            for (shops, floors) in [(0.125, 8.0), (0.16, 8.0), (0.3, 4.0), (0.5, 2.0)] {
                assert_eq!(named_use("mixed", &mix(&[("retail", shops), (up, 1.0 - shops)]), floors), up);
            }
            assert_eq!(named_use("mixed", &mix(&[("retail", 0.6), (up, 0.4)]), 5.0), "mixed", "mostly shops");
        }
        assert_eq!(named_use("mixed", &mix(&[("retail", 0.15), ("office", 0.45), ("multifamily", 0.4)]), 8.0), "mixed");
        assert_eq!(named_use("mixed", &mix(&[("office", 0.5), ("multifamily", 0.5)]), 8.0), "mixed");
    }
}

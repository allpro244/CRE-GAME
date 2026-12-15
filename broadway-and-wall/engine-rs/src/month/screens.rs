//! THE SCREENS' READS (actions/queries.rs asks them; batch 3): value.ts `inPlace`, `scoreParts` (with
//! `buildingScore`'s parts), `appraise`, `netEquivalentRent` (with `classExpensePsf`'s total) and `newerStock`; leasing.ts `avgUnitSf`, `flatCount`, `suiteSf`, `unitStatusByUse`,
//! `unitStatus`, `occupancyRead` and `portfolioOccupancy`; dev.ts `maxBuildable`; space.ts `submarkets`,
//! `deliverySchedule`, `legVacancy` and `legRent`; history.ts `describePropertyEvent`. None had a Rust port; each is
//! the TypeScript function of the same name, line for line, its operations in the same order. None draws a random
//! number or writes on the state.
use serde_json::{json, Value};
use crate::fmt::{number_to_string, to_fixed, to_locale_string};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::holding::{self, HoldView};
use super::lots::{self, TownSnap};
use super::{leasereads, rent};

fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn n(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
fn dirt(rec: &ParcelRecord) -> bool { rec.class == AssetClass::Land || !truthy(rec.bldgArea.0) }

// ---------------------------------------------------------------- value.ts

/// value.ts asIfOwned, as the object it returns: the disclosed building on the house policy, its roll the paper's.
fn as_if_owned_json(s: &GameState, bbl: &str, price: f64, d: &holding::Disclosure, rec: &ParcelRecord) -> Value {
    let mut o = json!({
        "bbl": bbl, "boughtM": n(s.month.0), "costBasis": n(price), "assessed": n(price), "loan": null,
        "condition": d.cond.unwrap_or_else(|| holding::initial_condition(rec)),
        "condIdx": n(d.cond_idx.unwrap_or_else(|| holding::cond_idx_for_grade(s, rec, d.cond))),
        "tenants": serde_json::to_value(d.roll.unwrap_or(&[])).unwrap(), "cfHistory": [],
        "service": n(s.opsPolicy.as_ref().map_or(0.0, |o| o.service.0)),
        "stance": n(s.opsPolicy.as_ref().and_then(|o| o.stance).map_or(0.0, |v| v.0)),
        "plan": n(s.opsPolicy.as_ref().map_or(1.0, |o| o.plan.0)),
    });
    let m = o.as_object_mut().unwrap();
    if let Some(occ) = d.occ { m.insert("occ".into(), n(occ)); }
    if let Some(r) = d.res_rent_psf { m.insert("resRentPsf".into(), n(r)); }
    if s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) { m.insert("landmarked".into(), Value::Bool(true)); }
    o
}

/// value.ts inPlace(rec, s, bbl, price) as the interface calls it (no paper of its own, outside no firm's read):
/// { noi, occ, disclosed, h } — your roll, the disclosed roll, or the class's income.
pub fn in_place(s: &GameState, rec: &ParcelRecord, bbl: &str, price: f64) -> Value {
    let e = &s.econ;
    // hiddenFromStreet: false outside a firm's read
    if let Some(own) = s.holdings.get(bbl) {
        if own.groundLeased == Some(true) {
            return json!({ "noi": n(super::credit::owned_holding_noi_yr_from_rec(s, rec, own)), "occ": 1, "disclosed": true, "h": own });
        }
        let h = HoldView::of(own);
        return json!({ "noi": n(holding::contract_noi_yr(rec, e, &h, s.month.0)), "occ": n(holding::physical_occ(rec, &h)), "disclosed": true, "h": own });
    }
    if dirt(rec) {
        return json!({ "noi": n(super::dealview::noi_after_tax_yr(rec, e, "standard", price)), "occ": 0, "disclosed": true, "h": null });
    }
    match holding::disclosure_for(s, bbl) {
        None => {
            let cond = holding::initial_condition(rec);
            json!({ "noi": n(super::dealview::noi_after_tax_yr(rec, e, cond, price)), "occ": n(super::value::occupancy(rec, e)), "disclosed": false, "h": null })
        }
        Some(d) => {
            let h = holding::as_if_owned(s, bbl, price, &d, rec);
            json!({ "noi": n(holding::contract_noi_yr(rec, e, &h, s.month.0)), "occ": n(holding::physical_occ(rec, &h)), "disclosed": true,
                "h": as_if_owned_json(s, bbl, price, &d, rec) })
        }
    }
}

/// value.ts buildingGrade
fn building_grade(score: f64) -> &'static str { if score >= 90.0 { "Trophy" } else if score >= 72.0 { "A" } else if score >= 50.0 { "B" } else { "C" } }

/// value.ts scoreParts: the score tenants shop on, and its parts (the address, the building's card, the address's weight).
pub fn score_parts(rec: &ParcelRecord, e: &Econ, use_: Option<&str>, cond_idx: Option<f64>) -> Value {
    let cls = use_.unwrap_or(rec.class.as_str());
    let building = match &e.tierCtx {
        Some(ctx) if rec.class != AssetClass::Land && truthy(rec.bldgArea.0) => {
            let (score, structure, condition, competitiveness) = rent::building_score_parts(rec, cond_idx, ctx.month.0, &ctx.vintage);
            json!({ "score": n(score), "grade": building_grade(score), "structure": n(round(structure)), "condition": n(round(condition)), "competitiveness": n(round(competitiveness)) })
        }
        _ => Value::Null,
    };
    json!({
        "score": n(round(rent::overall_score(rec, e, use_, cond_idx))),
        // max(0, min(100, dem ?? 50)): locScoreOf's own reading
        "location": n(round(rent::loc_score_of(rec, cls))),
        "locWeight": n(super::tables::get(super::tables::SCORE_LOC_WEIGHT, cls).unwrap_or(0.5)),
        "building": building,
    })
}

/// value.ts appraise: the appraiser's fixed per-parcel read (±3.5%) and the ±6% band around it.
pub fn appraise(bbl: &str, value: f64) -> (f64, f64, f64) {
    let mut h: u32 = 2166136261;
    for c in bbl.encode_utf16() { h ^= c as u32; h = h.wrapping_mul(16777619); }
    let bias = ((((h >> 8) % 1000) as f64) / 1000.0 - 0.5) * 0.07;
    let mid = value * (1.0 + bias);
    (mid * 0.94, mid, mid * 1.06)
}

/// value.ts classExpensePsf(...).total: the class's average bill, $/sf a year (the market opex and the tax on an
/// average building of the class, its value the NOI at the class cap).
fn class_expense_total(e: &Econ, k: &str, rent: f64) -> f64 {
    let opex = super::value::opex_psf(k, e);
    let unrec = 1.0 - super::tables::get(super::tables::RECOVERY_RATE, k).unwrap_or(0.0);
    let occ = 1.0 - e.cityVac.get(k).map_or(0.08, |v| v.0);
    let cap = max(0.03, e.capRate.get(k).map_or(7.0, |v| v.0) / 100.0);
    let value_psf = max(0.0, (max(0.0, rent) * occ - unrec * opex) / cap);
    let tax = value_psf * super::value::tax_rate(e);
    opex + tax
}
/// value.ts netEquivalentRent(econ, k, rent = econ.rentIdx[k] ?? 0): the rent less what the landlord pays and does not recover.
pub fn net_equivalent_rent(e: &Econ, k: &str, rent: Option<f64>) -> f64 {
    let rent = rent.unwrap_or_else(|| e.rentIdx.get(k).map_or(0.0, |v| v.0));
    if !(rent > 0.0) { return 0.0; }
    max(0.0, rent - (1.0 - super::tables::get(super::tables::RECOVERY_RATE, k).unwrap_or(0.0)) * class_expense_total(e, k, rent))
}

/// value.ts newerStock(s, parcels, rec, since, limit = 3): the newer buildings of the record's use delivered since
/// `since`, newest first ({ n, sf, latest }).
pub fn newer_stock(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, rec: &ParcelRecord, since: f64, limit: f64) -> Value {
    struct Row { bbl: String, address: String, year: f64, sf: f64 }
    let mut all: Vec<Row> = Vec::new();
    for (bbl, b) in s.built.0.iter() {
        if *bbl == rec.bbl || b.class.as_str() != rec.class.as_str() || !truthy(b.bldgArea.0) || !truthy(b.yearBuilt.0) { continue; }
        if b.yearBuilt.0 < since || b.yearBuilt.0 <= rec.yearBuilt.0 { continue; }
        let address = lots::resolve_rec(p, s, snap, bbl).map_or_else(|| bbl.clone(), |r| r.address);
        all.push(Row { bbl: bbl.clone(), address, year: b.yearBuilt.0, sf: b.bldgArea.0 });
    }
    super::firmops::js_sort_by(&mut all, |a, b| {
        let y = b.year - a.year;
        if truthy(y) { return y; }
        let f = b.sf - a.sf;
        if truthy(f) { return f; }
        if a.bbl < b.bbl { -1.0 } else { 1.0 }
    });
    let sf = all.iter().fold(0.0, |a, x| a + x.sf);
    // slice(0, limit): ToIntegerOrInfinity, a negative end counted from the back
    let len = all.len() as f64;
    let rel = if limit.is_nan() { 0.0 } else { limit.trunc() };
    let end = if rel < 0.0 { max(len + rel, 0.0) } else { min(rel, len) } as usize;
    json!({ "n": all.len(), "sf": n(sf),
        "latest": all[..end].iter().map(|x| json!({ "bbl": x.bbl, "address": x.address, "year": n(x.year) })).collect::<Vec<_>>() })
}

// ---------------------------------------------------------------- leasing.ts

/// leasing.ts avgUnitSf: the flat the households let (the leg over its count, at least 300 ft).
pub fn avg_unit_sf(rec: &ParcelRecord) -> f64 {
    let area = lots::use_rentable_sf(rec, "multifamily");
    if area <= 0.0 { return 0.0; }
    max(300.0, super::flats::flat_unit_sf(rec, area))
}
/// leasing.ts flatCount
pub fn flat_count(rec: &ParcelRecord) -> f64 {
    let area = lots::use_rentable_sf(rec, "multifamily");
    if area > 0.0 { max(1.0, round(area / avg_unit_sf(rec))) } else { 0.0 }
}
/// leasing.ts suiteSf: the typical suite of the first leasable use (the dominant use's without one)
pub fn suite_sf(rec: &ParcelRecord) -> f64 {
    let u = super::leasedesk::leasable_uses(rec).into_iter().next().unwrap_or_else(|| leasereads::dominant_use(rec));
    lots::typical_suite_sf(rec, &u)
}
/// leasing.ts UnitRow: (use, total, leased, vacant, notReady, sfPer)
pub struct UnitRow { pub use_: String, pub total: f64, pub leased: f64, pub vacant: f64, pub not_ready: f64, pub sf_per: f64 }
fn row_json(r: &UnitRow) -> Value {
    json!({ "use": r.use_, "total": n(r.total), "leased": n(r.leased), "vacant": n(r.vacant), "notReady": n(r.not_ready), "sfPer": n(r.sf_per) })
}
/// leasing.ts unitStatusByUse. plates.ts blocksOf writes the tenants' floors on the holding: here on a copy.
pub fn unit_status_by_use(rec: &ParcelRecord, h0: &Holding, month: f64) -> Vec<UnitRow> {
    let mut h = h0.clone();
    let mut out = Vec::new();
    for use_ in lots::uses(rec) {
        let sf = lots::use_rentable_sf(rec, &use_);
        if sf <= 0.0 { continue; }
        if use_ == "multifamily" {
            let sf_per = avg_unit_sf(rec);
            let total = flat_count(rec);
            let leased = min(total, round(h.occ.map_or(0.0, |v| v.0) * total));
            out.push(UnitRow { use_, total, leased, vacant: total - leased, not_ready: 0.0, sf_per });
            continue;
        }
        let sf_per = lots::stack_for_use(rec, &use_).map_or_else(|| lots::typical_suite_sf(rec, &use_), |st| st.plate_sf);
        let vacant_blocks = super::leasedesk::blocks_of(rec, &mut h).into_iter().filter(|b| b.r#use.as_str() == use_).count() as f64;
        let du = leasereads::dominant_use(rec);
        let leased_n = h.tenants.iter().filter(|t| t.r#use.map_or(du.as_str(), |u| u.as_str()) == use_).count() as f64;
        let total = max(1.0, leased_n + vacant_blocks);
        let leased = leased_n;
        let nr = min(max(0.0, total - leased), round(leasereads::not_ready_sf(&h, month, Some(&use_)) / sf_per));
        out.push(UnitRow { use_, total, leased, vacant: max(0.0, total - leased - nr), not_ready: nr, sf_per });
    }
    out
}
/// leasing.ts unitStatus: the rows summed, the building's suite, and the rows.
pub fn unit_status(rec: &ParcelRecord, h: &Holding, month: f64) -> Value {
    let by = unit_status_by_use(rec, h, month);
    let sum = |f: &dyn Fn(&UnitRow) -> f64| by.iter().fold(0.0, |a, r| a + f(r));
    json!({
        "total": n(sum(&|r| r.total)), "leased": n(sum(&|r| r.leased)), "vacant": n(sum(&|r| r.vacant)),
        "notReady": n(sum(&|r| r.not_ready)), "sfPer": n(suite_sf(rec)), "byUse": by.iter().map(row_json).collect::<Vec<_>>(),
    })
}
/// The feet let: the commercial roll and the let flats (occupancyRead's and portfolioOccupancy's numerator).
fn leased_sf(rec: &ParcelRecord, h: &Holding) -> f64 {
    h.tenants.iter().fold(0.0, |a, t| a + t.sf.0) + lots::use_rentable_sf(rec, "multifamily") * h.occ.map_or(0.0, |v| v.0)
}
/// leasing.ts occupancyRead: (occ, lettableOcc, remainderSf, fullyLet)
pub fn occupancy_read(rec: &ParcelRecord, h: &Holding) -> (f64, f64, f64, bool) {
    let remainder = super::leasedesk::unlettable_remainder_sf(rec, h, None);
    let occ = holding::physical_occ(rec, &HoldView::of(h));
    let lettable = max(1.0, lots::rentable_sf(rec) - remainder);
    let lettable_occ = min(1.0, leased_sf(rec, h) / lettable);
    (occ, lettable_occ, remainder, remainder > 0.0 && lettable_occ >= 0.9995)
}
/// leasing.ts portfolioOccupancy: (leasedSf, lettableSf, occ) over the operated deeds; None with nothing lettable.
pub fn portfolio_occupancy(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> Option<(f64, f64, f64)> {
    let (mut leased, mut lettable) = (0.0, 0.0);
    for h in s.holdings.0.iter().map(|(_, h)| h) {
        // isLeasedFee, or an assembled child lot
        if h.groundLeased == Some(true) || s.merged.as_ref().is_some_and(|m| m.get(&h.bbl).is_some_and(|v| !v.is_empty())) { continue; }
        let Some(rec) = lots::resolve_rec(p, s, snap, &h.bbl) else { continue };
        if dirt(&rec) { continue; }
        let (_, _, remainder, _) = occupancy_read(&rec, h);
        lettable += max(0.0, lots::rentable_sf(&rec) - remainder);
        leased += leased_sf(&rec, h);
    }
    if lettable <= 0.0 { return None; }
    Some((round(leased), round(lettable), min(1.0, leased / lettable)))
}

// ---------------------------------------------------------------- dev.ts

/// dev.ts maxBuildable: the largest building the planner draws on a lot, over the footprints the desk offers.
/// (`c` steps by adding 0.01, as the TypeScript loop does: the sum drifts, and so does the last footprint tried.)
pub fn max_buildable(rec: &ParcelRecord, e: &Econ) -> Option<(f64, f64, f64)> {
    use crate::land::{max_floors_for, value::{MAX_COVERAGE, MIN_COVERAGE}};
    let kr = super::land::rec_of(rec, e)?;
    let envelope = rec.lotArea.0 * max(max(rec.farMaxComm.0, rec.farMaxRes.0), 2.0);
    let mut best = (0.0, 1.0, 0.6);
    for u in 0..4 {
        let mut c = MIN_COVERAGE;
        while c <= MAX_COVERAGE[u] + 1e-4 {
            let fl = max_floors_for(&kr, c, u);
            let gsf = min(rec.lotArea.0 * c * fl, envelope);
            if gsf > best.0 + 1.0 { best = (round(gsf / 100.0) * 100.0, fl, c); }
            c += 0.01;
        }
    }
    Some(best)
}

// ---------------------------------------------------------------- space.ts

/// space.ts SubmarketLeg: (sf, occSf, rentSum, demandSum, lots)
#[derive(Clone, Copy, Default)]
struct Leg { sf: f64, occ_sf: f64, rent_sum: f64, demand_sum: f64, lots: f64 }
fn leg_json(l: &Leg) -> Value { json!({ "sf": n(l.sf), "occSf": n(l.occ_sf), "rentSum": n(l.rent_sum), "demandSum": n(l.demand_sum), "lots": n(l.lots) }) }
struct Sub { district: String, name: String, legs: [Leg; 4], total_sf: f64, vacant_lots: f64, land_sf: f64 }

/// space.ts submarkets: every district's (or block's) inventory, occupancy, rent and demand, class by class,
/// biggest first.
pub fn submarkets(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbls: &[String], block: bool) -> Value {
    let mut by: Vec<Sub> = Vec::new();
    let mut at: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for bbl in bbls {
        let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { continue };
        let dk = if rec.district.is_empty() { "—".to_string() } else { rec.district.clone() };
        let d = if block { format!("{dk}|{}", rec.block) } else { dk };
        let i = *at.entry(d.clone()).or_insert_with(|| {
            by.push(Sub { district: d, name: rec.districtName.clone().unwrap_or_else(|| rec.district.clone()), legs: [Leg::default(); 4], total_sf: 0.0, vacant_lots: 0.0, land_sf: 0.0 });
            by.len() - 1
        });
        let m = &mut by[i];
        if dirt(&rec) { m.vacant_lots += 1.0; m.land_sf += rec.lotArea.0; continue; }
        let cond = holding::initial_condition(&rec);
        for u in lots::uses(&rec) {
            let sf = lots::use_rentable_sf(&rec, &u);
            if sf <= 0.0 { continue; }
            let k = super::appr::BUILT_CLASSES.iter().position(|c| *c == u).expect("submarkets: a use");
            let leg = &mut m.legs[k];
            leg.sf += sf;
            leg.occ_sf += sf * rent::use_occupancy(&rec, &s.econ, &u, false);
            leg.rent_sum += sf * rent::use_rent_psf_yr(&rec, &s.econ, cond, &u, None);
            leg.demand_sum += sf * rec.demandScore.0;
            leg.lots += 1.0;
            m.total_sf += sf;
        }
    }
    super::firmops::js_sort_by(&mut by, |a, b| b.total_sf - a.total_sf);
    Value::Array(by.iter().map(|m| {
        let mut legs = serde_json::Map::new();
        for (k, l) in super::appr::BUILT_CLASSES.iter().zip(m.legs.iter()) { legs.insert((*k).into(), leg_json(l)); }
        json!({ "district": m.district, "name": m.name, "legs": legs, "totalSf": n(m.total_sf), "vacantLots": n(m.vacant_lots), "landSf": n(m.land_sf) })
    }).collect())
}
/// space.ts legVacancy and legRent, on a leg (sf, occSf, rentSum)
pub fn leg_vacancy(sf: f64, occ_sf: f64) -> f64 { if sf > 0.0 { 1.0 - occ_sf / sf } else { 0.0 } }
pub fn leg_rent(sf: f64, rent_sum: f64) -> f64 { if sf > 0.0 { rent_sum / sf } else { 0.0 } }

/// space.ts deliverySchedule: what is under construction, by class, bucketed into forward years (overdue in the first).
pub fn delivery_schedule(e: &Econ, month: f64, years: f64) -> Value {
    let mut out = serde_json::Map::new();
    for k in super::appr::BUILT_CLASSES {
        // new Array(years).fill(0)
        let mut buckets = vec![0.0; years as usize];
        for c in e.cohorts.as_ref().and_then(|m| m.get(k)).map_or(&[][..], |v| &v[..]) {
            let yr = ((c.m.0 - month) / 12.0).floor();
            if yr >= 0.0 && yr < years { buckets[yr as usize] += c.sf.0; }
            else if yr < 0.0 { buckets[0] += c.sf.0; }
        }
        out.insert(k.into(), Value::Array(buckets.into_iter().map(n).collect()));
    }
    Value::Object(out)
}

// ---------------------------------------------------------------- history.ts

/// history.ts describePropertyEvent: { when, title, detail } for one line of a deed's history.
pub fn describe_property_event(e: &PropertyEvent) -> Value {
    let when = super::econ::month_label(e.m.0);
    let money = super::demand::money;
    let sf_of = |x: Option<JsNum>| x.map(|v| v.0).filter(|v| truthy(*v)).map(|v| format!("{} sf", to_locale_string(round(v))));
    let floors = e.floors.map_or("?".to_string(), |f| number_to_string(f.0));
    let amount = e.amount.map(|v| v.0).filter(|v| truthy(*v));
    let party = |d: &str| e.party.clone().unwrap_or_else(|| d.into());
    let (title, detail) = match e.kind {
        PropertyEventKind::Trade => (
            format!("Deed transferred{}", amount.map_or(String::new(), |a| format!(" · {}", money(a)))),
            format!("{} → {}{}", e.otherParty.as_deref().unwrap_or("Seller"), party("Buyer"), e.outcome.as_ref().filter(|o| !o.is_empty()).map_or(String::new(), |o| format!(" · {o}"))),
        ),
        PropertyEventKind::BuildStart | PropertyEventKind::Delivered => {
            let start = e.kind == PropertyEventKind::BuildStart;
            (
                format!("{} · {floors} floors", if start { "Ground broken" } else { "Building opened" }),
                format!("{} of {}{}", sf_of(e.sf).unwrap_or_else(|| (if start { "Project" } else { "New building" }).into()), e.r#use.as_deref().unwrap_or("mixed use"),
                    e.party.as_ref().filter(|p| !p.is_empty()).map_or(String::new(), |p| format!(" · {p}"))),
            )
        }
        PropertyEventKind::Demolished => ("Building demolished".into(), e.outcome.clone().unwrap_or_else(|| "The site was cleared for redevelopment.".into())),
        PropertyEventKind::Converted => ("Conversion begun".into(), e.outcome.clone().unwrap_or_else(|| "The shell is being converted to a new use.".into())),
        PropertyEventKind::Default => ("Default / enforcement".into(), e.outcome.clone().or_else(|| e.party.clone()).unwrap_or_else(|| "The secured party took control.".into())),
        PropertyEventKind::MajorLease => (
            format!("Major lease · {}", party("Tenant")),
            format!("{}{}", sf_of(e.sf).unwrap_or_else(|| "Material space".into()), amount.map_or(String::new(), |a| format!(" · {} annual rent", money(a)))),
        ),
        PropertyEventKind::Planning => ("Planning decision".into(), e.outcome.clone().unwrap_or_else(|| "The legal envelope changed.".into())),
        PropertyEventKind::TenantOut => (
            format!("Tenant out · {}", party("Tenant")),
            format!("{}{}{} · {}", sf_of(e.sf).unwrap_or_else(|| "Space".into()), e.r#use.as_ref().filter(|u| !u.is_empty()).map_or(String::new(), |u| format!(" of {u}")),
                amount.map_or(String::new(), |a| format!(" at ${}/sf", to_fixed(a, 2))), e.outcome.as_deref().unwrap_or("left")),
        ),
    };
    json!({ "when": when, "title": title, "detail": detail })
}

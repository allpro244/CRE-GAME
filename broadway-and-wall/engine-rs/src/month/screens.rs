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
pub fn as_if_owned_json(s: &GameState, bbl: &str, price: f64, d: &holding::Disclosure, rec: &ParcelRecord) -> Value {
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
pub fn row_json(r: &UnitRow) -> Value {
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

// ---------------------------------------------------------------- batch 4: the screens' small reads

/// actions.ts siteDeeds: the site's root and every deed folded into it (childrenIndex: `merged` in its order).
pub fn site_deeds(s: &GameState, bbl: &str) -> Vec<String> {
    let root = s.merged.as_ref().and_then(|m| m.get(bbl)).cloned().unwrap_or_else(|| bbl.to_string());
    let mut out = vec![root.clone()];
    if let Some(m) = &s.merged { for (child, parent) in &m.0 { if *parent == root { out.push(child.clone()); } } }
    out
}

/// actions.ts saleExchangeNote: the 1031 a sale at `price` opens, in a sentence (saleExchangeLadder's minPrice, gain
/// and tax); None where it opens none.
pub fn sale_exchange_note(s: &mut GameState, dv: &mut super::streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, h: &Holding, price: f64) -> Option<String> {
    use super::sale;
    let tax = sale::sale_proceeds_to_seller(s, dv, p, snap, h, price).tax;
    if !sale::sale_closes_into_exchange(s, h, tax) { return None; }
    let (pp, g) = (sale::exchange_min_price(s, h, price), max(0.0, sale::sale_gains(s, h, price).0));
    if !(g > 0.0) || !(pp > 0.0) { return None; }
    let money = super::demand::money;
    let by = super::econ::month_label(s.month.0 + super::tables::EXCHANGE_WINDOW_M);
    let floor = pp - g;
    Some(format!("1031, automatic: the {} of tax is deferred only if you buy {} of property by {by} \u{2014} the sale price, not the tax; a loan on the new building counts. Buy less and the shortfall is taxed first: {}",
        money(tax), money(pp),
        if floor > 0.0 { format!("under {} defers nothing, and each $1M bought above that defers {}.", money(floor), money(tax / g * 1e6)) } else { "every $1 bought defers its share.".to_string() }))
}

/// comps.ts salesYear: the building sales market over twelve months (land as k "land").
pub fn sales_year(s: &GameState, k: Option<&str>) -> Value {
    let tape: Vec<&GameStateSalesTapeItem> = s.salesTape.iter().flatten().filter(|c| match k { Some(k) => c.k == k, None => c.k != "land" }).collect();
    let m = s.month.0;
    let now: Vec<&&GameStateSalesTapeItem> = tape.iter().filter(|c| c.m.0 > m - 12.0).collect();
    let prev: Vec<&&GameStateSalesTapeItem> = tape.iter().filter(|c| c.m.0 <= m - 12.0).collect();
    let med = |xs: &[&&GameStateSalesTapeItem]| {
        let mut a: Vec<f64> = xs.iter().filter(|c| c.sf.0 > 0.0).map(|c| c.price.0 / c.sf.0).collect();
        super::firmops::js_sort_by(&mut a, |x, y| x - y);
        let n = a.len();
        if n == 0 { 0.0 } else if n % 2 == 1 { a[n >> 1] } else { (a[n / 2 - 1] + a[n / 2]) / 2.0 }
    };
    json!({
        "n": now.len(),
        "vol": n(now.iter().fold(0.0, |a, c| a + c.price.0)),
        "medPsf": n(med(&now)),
        "medPsfPrev": if prev.len() >= 3 { n(med(&prev)) } else { Value::Null },
        "distShare": n(if now.is_empty() { 0.0 } else { now.iter().filter(|c| c.d.is_some_and(|d| truthy(d.0))).count() as f64 / now.len() as f64 }),
        "since": n(s.salesTapeFrom.map_or(0.0, |v| v.0)),
    })
}

/// dev.ts takeoutHedgeCost: the cap or the lock on the takeout's commitment.
pub fn takeout_hedge_cost(commitment: f64, months: f64, kind: &str) -> f64 {
    if !(commitment > 0.0) || kind == "float" { return 0.0; }
    if kind == "fixed" { return round(commitment * super::tables::TAKEOUT_LOCK_FEE); }
    let tenor = months + 60.0;
    round(commitment * 0.0125 * (tenor / 36.0) * 0.6)
}
/// dev.ts takeoutHedgeRequired
pub fn takeout_hedge_required(commitment: f64, ltc: f64) -> bool { commitment > 0.0 && ltc > super::tables::TAKEOUT_HEDGE_LTC + 1e-9 }

/// goals.ts goalDef: the goal's row (the first, Landlord, for an id that is none).
pub fn goal_def(id: &str) -> Value {
    let g = super::tables::GOALS.iter().find(|g| g.0 == id).unwrap_or(&super::tables::GOALS[0]);
    json!({ "id": g.0, "label": g.1, "detail": g.2, "years": n(g.3) })
}

/// holderLife.ts holdersUnderPressure: the private holders whose situation has a date on it, the biggest books first.
pub fn holders_under_pressure(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> Value {
    let lead = super::tables::REFI_LEAD_M;
    let m = s.month.0;
    let mut due: std::collections::HashSet<&str> = std::collections::HashSet::new();
    for (_, x) in s.streetLoans.iter().flat_map(|l| l.0.iter()) {
        if x.maturityM.0 - m <= lead && (x.gap.map_or(0.0, |g| g.0) > 0.0 || x.status == StreetLoanStatus::Default) { due.insert(x.holderId.as_str()); }
    }
    let mut out: Vec<(Holder, f64, Vec<&'static str>)> = Vec::new();
    for h in super::owners::register(s, p) {
        if h.kind == SellerKind::Lender { continue; }
        let mut why: Vec<&'static str> = Vec::new();
        let st = s.holderLife.as_ref().and_then(|l| l.get(&h.id));
        if super::holderlife::estate_death_m(s, &h).is_some() { why.push("estate"); }
        if st.and_then(|x| x.needs.as_ref()).is_some_and(|ns| ns.iter().any(|n| n.what == DatedNeedWhat::Buyout)) { why.push("buyout"); }
        if due.contains(h.id.as_str()) { why.push("maturity"); }
        if st.and_then(|x| x.dissolvedM).is_some_and(|d| m - d.0 <= lead) { why.push("dissolved"); }
        if st.and_then(|x| x.retiredM).is_some_and(|d| m - d.0 <= lead) { why.push("retired"); }
        if st.and_then(|x| x.divorce.as_ref()).is_some_and(|d| m - d.m.0 <= lead) { why.push("divorce"); }
        if why.is_empty() { continue; }
        let k = super::holderfloor::holdings_of(s, p, snap, &h.id).len() as f64;
        if k != 0.0 { out.push((h, k, why)); }
    }
    super::firmops::js_sort_by(&mut out, |a, b| { let d = b.1 - a.1; if d != 0.0 && !d.is_nan() { d } else if a.0.id < b.0.id { -1.0 } else if a.0.id > b.0.id { 1.0 } else { 0.0 } });
    Value::Array(out.iter().map(|(h, k, why)| json!({ "h": h, "n": n(*k), "why": why })).collect())
}

/// jobTrouble.ts jobTrouble: what is wrong with a construction job, in words; None while it runs.
pub fn job_trouble(g: &GameState, j: &GameStateCityJobsItem) -> Option<(&'static str, String)> {
    let firm = j.firmId.as_deref().filter(|f| !f.is_empty()).and_then(|f| g.rivals.iter().find(|r| r.id == f));
    if j.orphaned == Some(true) || firm.is_some_and(|f| f.failedM.is_some()) {
        return Some(if j.listedM.is_some() {
            ("Stalled \u{b7} for sale", "The developer failed. Work stopped, and the receiver has put the half-built frame on the market. A buyer takes it as it stands and pays to finish it.".into())
        } else { ("Stalled", "The developer failed. Work stopped and the frame is standing empty until a buyer takes it over.".into()) });
    }
    if j.repudiatedM.is_some() {
        let l = j.lender.as_deref().filter(|l| !l.is_empty()).map_or(String::new(), |l| format!(" ({l})"));
        return Some(("Loan cut off", format!("The construction lender{l} was seized and stopped funding draws. The developer has to carry the work from its own cash or the contractor walks off.")));
    }
    if j.slipCash.is_some() {
        return Some(("Behind on draws", format!("{} missed a construction draw or an interest payment. The lender is letting the schedule slip while it catches up; if it falls further behind, work stops.", firm.map_or("The developer", |f| f.name.as_str()))));
    }
    if let Some(f) = firm { if let Some(ms) = f.stressMs.filter(|v| truthy(v.0)) {
        return Some(("Developer in trouble", format!("{} is {} month{} behind on its debt. The job is still going, but the firm may not be able to finish it.", f.name, number_to_string(ms.0), if ms.0 == 1.0 { "" } else { "s" })));
    } }
    if g.econ.deliveryQueue.iter().flatten().any(|q| q.bbl.as_deref() == Some(j.bbl.as_str()) && q.status == SupplyProjectStatus::Stalled) {
        return Some(("Stalled", "Work on site has stopped and the opening date is on hold.".into()));
    }
    if j.deliverM.0 <= g.month.0 { return Some(("Overdue", "It was due to open and has not.".into())); }
    None
}

/// leasing.ts depositsHeld: every tenant's deposit the player holds.
pub fn deposits_held(s: &GameState) -> f64 {
    let mut t = 0.0;
    for (_, h) in &s.holdings.0 { for x in &h.tenants { t += x.deposit.map_or(0.0, |d| d.0); } }
    t
}

/// leasing.ts autoLeaseRule: the building's auto-lease rule in one line (autoAcceptToday on the record, else the general rule).
pub fn auto_lease_rule(s: &mut GameState, bbl: &str, rec: Option<&ParcelRecord>) -> String {
    let r = rec.and_then(|rec| super::autolease::auto_accept_today(s, rec, bbl));
    let Some(r) = r else { return "Signs any letter worth more than waiting for the next one at your ask; one counter at your ask, then sign or pass.".into() };
    let fell = r.accept_psf < r.ask_psf - 0.005;
    let c = super::autolease::auto_caps_of(s, s.holdings.get(bbl).unwrap());
    let parts: Vec<String> = [
        c.free.map(|f| format!("free rent up to {} mo a year of term", to_fixed(f, 1))),
        c.ti.map(|t| format!("fit-out up to {} months' rent a year of term", to_fixed(t, 1))),
        if c.mkt { Some("never under market rent".to_string()) } else { None },
        c.max_sf.map(|m| format!("only leases under {} sf", to_locale_string(m))),
    ].into_iter().flatten().collect();
    format!("Signs at your ask (${}/sf){}{}. Counters once at your ask, then signs or passes.", to_fixed(r.ask_psf, 2),
        if fell { format!(", or down to ${}/sf (falls as the space sits empty; about {} months to the next letter)", to_fixed(r.accept_psf, 2), number_to_string(round(r.wait_m))) } else { String::new() },
        if parts.is_empty() { String::new() } else { format!("; {}", parts.join(", ")) })
}

/// mix.ts overShops: offices or flats over a ground storey of shops (the use upstairs), else None.
fn over_shops(rec: &ParcelRecord) -> Option<String> {
    if rec.class == AssetClass::Land { return None; }
    let m = lots::mix_of(rec);
    let r = m.iter().find(|(k, _)| k == "retail").map_or(0.0, |x| x.1);
    if !(r > 0.001) { return None; }
    let others: Vec<&String> = m.iter().filter(|(k, v)| k != "retail" && *v > 0.001).map(|(k, _)| k).collect();
    if others.len() != 1 || (others[0] != "office" && others[0] != "multifamily") { return None; }
    let floors = max(1.0, if truthy(rec.floors.0) { rec.floors.0 } else { 1.0 });
    if floors >= 2.0 && r <= 1.25 / floors { Some(others[0].clone()) } else { None }
}
/// mix.ts mixName: "office over ground-floor retail", else mixLabel's split ("58% office · 42% retail").
pub fn mix_name(rec: &ParcelRecord) -> String {
    let word = |u: &str| super::tables::get(super::tables::USE_WORD, u).unwrap_or("undefined");
    if let Some(up) = over_shops(rec) { return format!("{} over ground-floor retail", word(&up)); }
    let m = lots::mix_of(rec);
    lots::uses(rec).iter().map(|u| format!("{}% {}", number_to_string(round(m.iter().find(|(k, _)| k == u).map_or(0.0, |x| x.1) * 100.0)), word(u))).collect::<Vec<_>>().join(" \u{b7} ")
}

/// propmarket.ts capReadLine: the cap read's line, numbers first; None with no read.
pub fn cap_read_line(e: &Econ, k: &str) -> Option<String> {
    let r = e.capRead.as_ref()?.get(k)?;
    let w = super::tables::get(super::tables::CAP_CLASS_WORD, k).unwrap_or("undefined");
    if !truthy(r.win.0) {
        let cap = e.capRate.get(k).map_or(f64::NAN, |v| v.0);
        return Some(format!("{w} cap {}%: no {w} sale or bid in three years \u{2014} the read is stale", to_fixed(cap, 2)));
    }
    Some(format!("{w} cap {}%: {} trade{} in {} months ({}-{}%){}{}", to_fixed(r.med.0, 2), number_to_string(r.trades.0), if r.trades.0 == 1.0 { "" } else { "s" },
        number_to_string(r.win.0), to_fixed(r.p25.0, 1), to_fixed(r.p75.0, 1),
        r.debt.map_or(String::new(), |d| format!(", buyers' debt {}%", to_fixed(d.0, 1))),
        r.bidAsk.map_or(String::new(), |d| format!(", bid-ask {}pp", to_fixed(d.0, 1)))))
}

/// value.ts buildTier: the named tier nearest a spec (Standard by default), the whole row.
pub fn build_tier_json(spec: f64) -> Value {
    let key = super::playerquote::build_tier(spec);
    let t = super::tables::BUILD_TIER_TEXT.iter().find(|t| t[0] == key).unwrap();
    json!({ "key": key, "label": t[1], "spec": n(super::tables::get(super::tables::BUILD_TIERS, key).unwrap()), "blurb": t[2] })
}
/// types.ts planSpec: the ops plan's row (Maintain unless 0).
pub fn plan_spec(v: Option<f64>) -> Value {
    let p = super::tables::OPS_PLAN[if v == Some(0.0) { 0 } else { 1 }];
    json!({ "key": n(p.0), "label": p.1, "mult": n(p.2), "blurb": p.3 })
}

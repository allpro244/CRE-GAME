//! A building on the table (propmarket.ts dealView): the parts of the
//! underwriting that do not depend on who is bidding, for a deed whose income
//! the street reads off the market (no roll of its own in a bidder's hands:
//! not the player's deed, nothing disclosed). With upkeepOf, catchUpCapex
//! (dev.ts), locRiskPremium, the street's loan (debt.ts streetRefiProceeds,
//! stabViewFor) and its coupon at each size (streetRateAt).
use crate::jsnum::{max, min, round};
use crate::state::types::{AssetClass, Econ, GameState, ParcelRecord};
use crate::state::JsMap;
use super::playerquote::StabView;
use super::quote::{self, Product};
use super::room::same_id;
use super::appraise::Ground;
use super::{econ as mkt, holding, lots, pricing, rent, value};
use super::tables as T;

fn tab(t: &[(&str, f64)], k: &str) -> Option<f64> { t.iter().find(|r| crate::state::same(r.0, k)).map(|r| r.1) }
fn cond_grade(idx: f64) -> &'static str {
    for &(g, lo) in T::COND_BANDS { if idx >= lo { return g; } }
    "obsolete"
}
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }

/// specWearMult
pub fn spec_wear_mult(spec: Option<f64>) -> f64 { let s = spec.unwrap_or(0.5); max(0.75, min(1.3, 1.0 + 0.6 * (0.5 - s))) }

/// upkeepOf: the re-letting capital a year, and the capital plan a year (on the building's replacement cost).
pub fn upkeep_of(rec: &ParcelRecord, e: &Econ, c: &str, q: Option<f64>, month: f64, standing: bool) -> (f64, f64) {
    let k = rec.class.as_str();
    let mut lease_cap = 0.0;
    for u in lots::uses_ref(rec) {
        let Some(p) = tab(T::RENEW_P, u) else { continue };
        let sf = lots::use_rentable_sf(rec, u);
        if !(sf > 0.0) { continue; }
        let rent_ = if standing { rent::appr_rent_psf_yr(rec, e, c, u, q) } else { rent::use_rent_psf_yr(rec, e, c, u, q) };
        let (lo, hi) = T::TI_ASK.iter().find(|r| r.0 == u).or_else(|| T::TI_ASK.iter().find(|r| r.0 == "office")).map(|r| (r.1, r.2)).unwrap();
        let ci = e.costIdx.0;
        let base = tab(T::RENT_BASE, u).unwrap_or(f64::NAN);
        let ti = if rent_ > 0.0 { (min(lo * ci, (lo / base) * rent_) + min(hi * ci, (hi / base) * rent_)) / 2.0 } else { ((lo + hi) / 2.0) * ci };
        let refresh = max(0.0, min(1.0, min(0.5, 0.15 + 0.035 * max(0.0, 5.0))));
        let per_sf = (1.0 - p) * (ti + T::LC_NEW * rent_) + p * (refresh * ti + T::LC_RENEW * rent_);
        lease_cap += per_sf * sf * rent::use_occupancy(rec, e, u, true);
    }
    let yb = if truthy(rec.yearBuilt.0) { rent::eff_year(rec) } else { T::START_YEAR };
    let age = max(0.0, T::START_YEAR + (month / 12.0).floor() - yb);
    let wear = tab(T::COND_DECAY, k).unwrap_or(0.0024) * (1.0 + min(0.5, age / 220.0)) * spec_wear_mult(rec.buildSpec.map(|x| x.0));
    (lease_cap, T::CAP_PLAN_RATE * value::replacement_cost(rec, e) * wear / T::COND_WEAR_REF)
}

/// dev.ts catchUpCapex: the deferred maintenance up to the standard floor, at today's cost index.
pub fn catch_up_capex(rec: &ParcelRecord, cond_idx: f64, cost_idx: f64, month: f64) -> f64 {
    catch_up_capex_parts(rec, cond_idx, cost_idx, month, None)
}
/// dev.ts programArea: the feet a job is priced on (the footprint for the roof, the building for the rest).
pub fn program_area(rec: &ParcelRecord, id: &str) -> f64 { if id == "roof" { rec.bldgArea.0 / max(1.0, rec.floors.0) } else { rec.bldgArea.0 } }
/// value.ts partSpec: what a part was built or last replaced to (its grade, or the one spec).
pub fn part_spec(rec: &ParcelRecord, id: &str) -> f64 {
    let one = rec.buildSpec.map_or(0.5, |v| v.0);
    match &rec.grades { None => one, Some(g) => match id { "roof" => g.roof.0, "facade" => g.facade.0, "systems" | "mech" => g.mech.0, _ => g.lobby.0 } }
}
/// proforma.ts specCostMult: a grade's hard-cost multiplier (Standard 1).
pub fn spec_cost_mult(spec: f64) -> f64 { 1.0 + 0.62 * (crate::land::value::clamp01(spec) - 0.5) }
/// value.ts partNew: where a part lands when it is replaced.
pub fn part_new(rec: &ParcelRecord, month: f64) -> f64 { min(rent::cond_ceiling(rec, month), crate::land::value::opening_cond_idx(rec.buildSpec.map(|x| x.0).unwrap_or(0.5))) }
/// dev.ts catchUpCapex with the building's parts: each part below standard at its job's price per point of its life (no parts: four at the condition).
pub fn catch_up_capex_parts(rec: &ParcelRecord, cond_idx: f64, cost_idx: f64, month: f64, parts: Option<[f64; 4]>) -> f64 {
    remaining_capex(rec, cond_idx, cost_idx, month, parts, 0)
}

/// A prepaid replacement covers only its own component until delivery.
pub fn remaining_capex(rec: &ParcelRecord, cond_idx: f64, cost_idx: f64, month: f64, parts: Option<[f64; 4]>, funded: u8) -> f64 {
    let to = min(T::CATCHUP_TO, rent::cond_ceiling(rec, month));
    if !(rec.bldgArea.0 > 0.0) { return 0.0; }

    let mut cost = 0.0;
    for &(id, cost_psf, _) in T::PROGRAMS {
        let i = match id { "roof" => 0, "facade" => 1, "systems" => 2, _ => 3 };
        if funded >> i & 1 == 1 { continue; }
        let short = to - parts.map(|p| p[i]).unwrap_or(cond_idx);
        if short <= 0.0 { continue; }
        // Use the same new condition and grade as the actual replacement job.
        // A component beyond its service life needs at most one full replacement.
        let span = super::parts::part_new(rec, month, i) - T::PART_END;
        let fraction = if span > 0.0 { min(1.0, short / span) } else { 1.0 };
        cost += program_area(rec, id) * cost_psf * spec_cost_mult(part_spec(rec, id)) * cost_idx * fraction;
    }
    cost
}

/// Replacements on a building, and where they leave it: its condition, the bill, and the months they take side by side.
#[derive(Clone, Copy, Debug, Default)]
pub struct Works { pub cond_idx: f64, pub cost: f64, pub months: f64, pub due_done: bool,
    /// which of the parts it replaces, a bit each in PART_IDS' order
    pub parts: u8 }
/// The sets of jobs a building's four parts allow, and how many there are (works_on).
pub type WorkSets = ([Works; 15], usize);
/// THE REPLACEMENTS WORTH ASKING ABOUT ON A BUILDING: every set of its four parts, each part at the price an owner pays
/// for the job (actions/dev.rs start_program) and left as that job leaves it, from the set that lifts its condition most
/// down, less those that cost more than one lifting it as far. `parts`: the four as they stand (none on record: each at
/// `idx`); `idx` their mean; `funded`: the jobs already paid for, left out (parts.rs `job_bits`). An item is curable where doing it adds more than
/// it costs, and that is asked item by item (the cost to cure, The Appraisal of Real Estate, Appraisal Institute): asked
/// of all four together, a roof that paid for itself four times over was turned down along with a facade that did not.
pub fn works_on(rec: &ParcelRecord, idx: f64, cost_idx: f64, month: f64, parts: Option<[f64; 4]>, funded: u8) -> WorkSets {
    let mut out = [Works::default(); 15];
    if !(rec.bldgArea.0 > 0.0) { return (out, 0); }
    let due_to = min(T::CATCHUP_TO, rent::cond_ceiling(rec, month));
    let mut jobs = [(0.0, 0.0, false, 0.0, 0u8); 4];
    let (mut n, mut due) = (0, 0);
    for &(id, cost_psf, months) in T::PROGRAMS {
        let i = match id { "roof" => 0, "facade" => 1, "systems" => 2, _ => 3 };
        if funded >> i & 1 == 1 { continue; }
        let now = parts.map_or(idx, |p| p[i]);
        let new = super::parts::part_new(rec, month, i);
        // (a part in new condition is not replaced: start_program refuses it)
        if now >= new - 0.005 { continue; }
        let w = tab(T::PART_WEIGHT, super::parts::PART_IDS[i]).unwrap_or(0.0);
        jobs[n] = (w * (new - now), program_area(rec, id) * cost_psf * spec_cost_mult(part_spec(rec, id)) * cost_idx, now < due_to, months, 1 << i);
        due += (now < due_to) as usize;
        n += 1;
    }
    let mut all = [Works::default(); 15];
    let sets = (1usize << n) - 1;
    for (k, o) in all.iter_mut().enumerate().take(sets) {
        let (mut q, mut cost, mut left, mut months, mut which) = (idx, 0.0, due, 0.0, 0);
        for (i, j) in jobs[..n].iter().enumerate() { if (k + 1) >> i & 1 == 1 { q += j.0; cost += j.1; left -= j.2 as usize; months = max(months, j.3); which |= j.4; } }
        *o = Works { cond_idx: q, cost, months, due_done: due > 0 && left == 0, parts: which };
    }
    let all = &mut all[..sets];
    all.sort_by(|a, b| b.cond_idx.total_cmp(&a.cond_idx).then(a.cost.total_cmp(&b.cost)));
    let mut m = 0;
    for w in all.iter() { if m == 0 || w.cost < out[m - 1].cost { out[m] = *w; m += 1; } }
    (out, m)
}
/// A set of jobs worth pricing, and about what the building is worth let with them done, before the bill.
#[derive(Clone, Copy, Debug, Default)]
pub struct Worthy { pub works: Works, pub let_v: f64 }
/// The sets of works_on worth pricing, the likeliest to pay first. The let building's income over its yield is worked out as
/// it stands (`stab`) and with every part done; what a shorter list adds to it is read off the line between them, by the
/// condition it reaches (`income`: the let building's). A set whose bill is over KEENEST times that gain is nobody's to do.
pub(super) fn works_worth(rec: &ParcelRecord, e: &Econ, income: &value::Income, site: &value::CapSite, idx: f64, month: f64, parts: Option<[f64; 4]>, funded: u8, stab: f64) -> ([Worthy; 15], usize) {
    let mut out = [Worthy::default(); 15];
    let (sets, n) = works_on(rec, idx, e.costIdx.0, month, parts, funded);
    if n == 0 { return (out, 0); }
    let q = sets[0].cond_idx;
    let g = cond_grade(q);
    let gain = income.at(rec, e, g, Some(q)).0 / (site.at(q) / 100.0 + value::tax_rate(e) * value::tax_borne_share(rec)) - stab;
    let mut m = 0;
    for w in &sets[..n] {
        let more = gain * (w.cond_idx - idx) / (q - idx);
        if more * KEENEST > w.cost { out[m] = Worthy { works: *w, let_v: stab + more }; m += 1; }
    }
    out[..m].sort_by(|a, b| (b.let_v - b.works.cost).total_cmp(&(a.let_v - a.works.cost)));
    (out, m)
}
/// More than any reader makes of the same work: its yield, its growth and its loan are its own. [M]: over 93,000 readings of
/// a town in years 1, 10 and 20 (every fifth firm, every building, three conditions), 1.05 in the middle and 1.35 at most.
const KEENEST: f64 = 1.5;
/// How far off that line a building can be, as a share of its value: its score is a whole number, and a point of it moves its
/// rent band. [M]: priced to 0.01, the worst of 1,852 jobs added 2.1% of the building's value over its bill; to this, 1.1%.
const BUMP: f64 = 0.02;
/// The better of a building left as it stands (`left`, worth `worth(&left)`) and one of `sets` done, priced by `price` with
/// its bill off. The set that leaves it in the best condition is priced first. What any other is worth before its bill is
/// read off the line between the two nearest priced on either side of it, and the one that reads best is priced, till none
/// reads within BUMP of the best priced.
pub fn best_of_works<W>(left: W, sets: &[Worthy], stab: f64, worth: impl Fn(&W) -> f64, mut price: impl FnMut(usize, &Works) -> W) -> W {
    if sets.is_empty() { return left; }
    let v0 = worth(&left);
    // (what the building is worth let, and what this reader makes of it before the bill: as it stands, then each set priced)
    let mut told = [(0.0, 0.0); 16];
    told[0] = (stab, v0);
    let (mut n, mut done) = (1, [false; 15]);
    let mut best = left;
    let mut k = (0..sets.len()).fold(0, |a, b| if sets[b].let_v > sets[a].let_v { b } else { a });
    loop {
        done[k] = true;
        let v = price(k, &sets[k].works);
        told[n] = (sets[k].let_v, worth(&v) + sets[k].works.cost); n += 1;
        if worth(&v) > worth(&best) { best = v; }
        let mut next: Option<(usize, f64)> = None;
        for (i, y) in sets.iter().enumerate() {
            if done[i] { continue; }
            let (mut lo, mut hi) = (told[0], told[1]);
            for t in &told[..n] { if t.0 <= y.let_v && t.0 >= lo.0 { lo = *t; } if t.0 >= y.let_v && t.0 <= hi.0 { hi = *t; } }
            let at = if hi.0 > lo.0 { lo.1 + (hi.1 - lo.1) * (y.let_v - lo.0) / (hi.0 - lo.0) } else { max(lo.1, hi.1) } - y.works.cost;
            if at + BUMP * v0 > worth(&best) && next.is_none_or(|x| at > x.1) { next = Some((i, at)); }
        }
        match next { Some((i, _)) => k = i, None => return best }
    }
}
/// The building with a set of jobs done: what it earns let, and what it costs to keep (upkeep_of), each worked out when a
/// buyer first asks: most sets are never priced.
#[derive(Debug)]
pub struct Improved { pub works: Works, stab_pre: std::sync::OnceLock<f64>, upkeep: std::sync::OnceLock<(f64, f64)> }

/// The parts once the replacements under way are done.
pub fn with_jobs(rec: &ParcelRecord, mut parts: [f64; 4], jobs: u8, month: f64) -> [f64; 4] {
    for (i, p) in parts.iter_mut().enumerate() { if jobs >> i & 1 == 1 { *p = max(*p, super::parts::part_new(rec, month, i)); } }
    parts
}
/// The condition a building stands at once the deferred maintenance `catch_up_capex` prices is done: each part below
/// standard brought up to it (no parts: the building as a whole).
pub fn caught_up_idx(rec: &ParcelRecord, cond_idx: f64, month: f64, parts: Option<[f64; 4]>) -> f64 {
    let to = min(T::CATCHUP_TO, rent::cond_ceiling(rec, month));
    match parts { Some(p) => super::parts::parts_mean(&p.map(|x| max(x, to))), None => max(cond_idx, to) }
}

/// locRiskPremium: what an address's place adds to its yield, and its growth against the class. Read across the bands around its
/// score, as its rent and its vacancy are (rent::band_kernel), over the bands the class has space in. It was the one band the score
/// fell in, so an office whose address went from 69 to 70 went from a 3.5% yield to a 9.3% one, and lost half its value, in a month.
pub fn loc_risk_premium(e: &Econ, rec: &ParcelRecord, k: &str) -> (f64, f64) {
    let Some(t) = e.locRisk.as_ref().and_then(|m| m.get(k)) else { return (0.0, 0.0) };
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return (0.0, 0.0); }
    let Some(bk) = e.bands.as_ref().and_then(|b| b.get(k)) else { return (0.0, 0.0) };
    let w = T::get(T::SCORE_LOC_WEIGHT, k).unwrap_or(0.5);
    let score = w * rent::loc_score_of(rec, k) + (1.0 - w) * 50.0;
    if score.is_nan() { return (0.0, 0.0); }
    let near = rent::band_kernel(score);
    let (mut on, mut prem, mut g) = (0.0, 0.0, 0.0);
    for (b, n) in near.iter().enumerate() {
        if !(bk.stock.get(b).is_some_and(|x| x.0 > 0.0)) { continue; }
        on += n; prem += n * t.prem.get(b).map_or(0.0, |x| x.0); g += n * t.g.get(b).map_or(0.0, |x| x.0);
    }
    if on > 0.0 { (prem / on, g / on) } else { (0.0, 0.0) }
}

/// debt.ts streetRateAt: a sheet's coupon to a street borrower at `ltv` of the basis.
pub fn street_rate_at(s: &GameState, p: &Product, ltv: f64, klass: Option<&str>) -> f64 {
    let bench = if p.floating { pricing::short_index_of(&s.econ) } else { s.econ.indexRate.0 };
    pricing::bank_rate_pct(bench, quote::product_spread(s, p, Some(max(0.05, ltv)), klass), 0.0, 0.0, 0.0)
}

/// What the street's desks lend on a building at a price (streetRefiProceeds).
#[derive(Clone, Debug, Default)]
pub struct StreetLoan { pub principal: f64, pub rate_pct: f64, pub lender: &'static str, pub product: Option<&'static str> }

const INCOME_DESKS: [&str; 3] = ["savings", "harbor", "cordage"];
const LAND_DESKS: [&str; 1] = ["land"];
/// debt.ts streetRefiProceeds: the desks a borrower who is not the player walks, and the most any writes.
pub fn street_refi_proceeds(s: &GameState, value: f64, noi_yr: f64, max_ltv: f64, stab: Option<StabView>, only: Option<&[&str]>) -> StreetLoan {
    street_proceeds_on(s, value, noi_yr, max_ltv, stab, only, quote::Reading::default())
}
/// ... on a building its lenders have read.
fn street_proceeds_on(s: &GameState, value: f64, noi_yr: f64, max_ltv: f64, stab: Option<StabView>, only: Option<&[&str]>, read: quote::Reading) -> StreetLoan {
    let desks: &[&str] = if noi_yr > 0.0 { only.unwrap_or(&INCOME_DESKS) } else { &LAND_DESKS };
    best_proceeds(value, max_ltv, desks.iter().filter_map(|id| {
        let p = quote::product_by_id(id)?;
        if !quote::window_open(s, &p) { return None; }
        let (principal, rate) = quote::street_quote(s, &p, value, noi_yr, None, stab, read);
        Some((p, principal, rate))
    }))
}

// Ties go to the first desk. No later offer can exceed the borrower's
// ceiling, so we can stop pricing once that desk is known.
fn best_proceeds(value: f64, max_ltv: f64, offers: impl Iterator<Item = (Product, f64, f64)>) -> StreetLoan {
    let cap = round(max_ltv * value);
    let mut out = StreetLoan::default();
    let mut best = 0.0;
    for (p, principal, rate) in offers {
        let pr = min(principal, cap);
        if pr > best {
            best = pr;
            out.lender = p.lender;
            out.rate_pct = rate;
            out.product = Some(p.id);
            if best == cap { break; }
        }
    }
    out.principal = round(max(0.0, best));
    out
}

/// debt.ts stabViewFor: the plan a bridge lender sizes on (balloon.rs has it, for you and for the street alike). `ground` is
/// the lease the building's land is on (appraise::ground_on): what the borrower's own part of the property earns and is worth.
pub fn stab_view_for(rec: &ParcelRecord, e: &Econ, condition: &str, basis: f64, cond_idx: Option<f64>, ground: Ground) -> Option<StabView> {
    super::balloon::stab_view_for(rec, e, condition, basis, cond_idx, ground)
}

/// value.ts noiAfterTaxYr: a building's income less the tax the price assesses; a lot's is its noiYr, the lot's
/// statement (`value::lot_statement_noi`), with no tax taken off again.
pub fn noi_after_tax_yr(rec: &ParcelRecord, e: &Econ, condition: &str, price: f64) -> f64 {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return value::lot_statement_noi(rec, e); }
    value::noi_yr(rec, e, condition, false, None) - price * value::tax_rate(e) * value::tax_borne_share(rec)
}

/// noi_after_tax_yr of a building as its owner has it: on leased land the rent comes out, and the tax is on the land and
/// the building together (value::freehold_value). Its flats bring in the rent on their tenants' leases, not what an
/// empty one would let at, as they do on a firm's book and on yours (holding::street_flats_psf).
pub fn owners_noi_after_tax_yr(s: &GameState, rec: &ParcelRecord, condition: &str, price: f64) -> f64 {
    let g = super::appraise::ground_on(s, rec);
    noi_after_tax_yr(rec, &s.econ, condition, price + g.pv) - g.rent + flats_in_place_less_market(&s.econ, rec, condition)
}
/// What a building's flats collect a year less what `value::noi_yr` counts for them, after the manager's fee on it.
fn flats_in_place_less_market(e: &Econ, rec: &ParcelRecord, condition: &str) -> f64 {
    let sf = super::lots::use_rentable_sf(rec, "multifamily");
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) || !(sf > 0.0) { return 0.0; }
    let Some(paid) = super::holding::street_flats_psf(e, &rec.bbl) else { return 0.0 };
    sf * super::rent::use_occupancy(rec, e, "multifamily", false) * (paid - super::rent::appr_rent_psf_yr(rec, e, condition, "multifamily", None)) * (1.0 - super::tables::MGMT_FEE)
}

/// value.ts noiAfterTaxYr for any deed: a lot (land, or no building) is its lotStatementYr, which carries its own tax.
pub fn lot_noi_after_tax_yr(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, condition: &str, price: f64) -> f64 {
    let area = rec.bldgArea.0;
    if rec.class == AssetClass::Land || area == 0.0 || area.is_nan() { return value::lot_statement_noi_at(&s.econ, lp, rec, false); }
    owners_noi_after_tax_yr(s, rec, condition, price)
}

/// What a deal's buyers could do to the building's parts: what works_worth reads of it, and its answer, worked out once for
/// all of them.
#[derive(Debug)]
pub struct Plant { rec: ParcelRecord, income: value::Income, month: f64, parts: Option<[f64; 4]>, funded: u8, worth: std::sync::OnceLock<(Vec<Worthy>, Vec<Improved>)> }
/// The deal's numbers that do not depend on the bidder (DealView, less its roll).
#[derive(Clone, Debug)]
pub struct DealView {
    pub k: &'static str, pub cond: &'static str, pub cond_idx: f64, pub noi_pre: f64, pub stab_pre: f64, pub tau: f64,
    pub lease_cap: f64, pub cx: f64, pub catch_up: f64, pub debt_a: f64, pub debt_cap: f64, pub rd: f64,
    pub rd_curve: Option<Vec<(f64, f64)>>, pub prod: f64, pub land: f64, pub loc_prem: f64, pub loc_g: f64, pub occ: f64, pub clearing: f64,
    pub roll: Option<holding::RollTerms>, pub vac_gap: Option<f64>, pub to_let_y: Option<f64>, pub strand_y: f64, pub abate: Option<f64>,
    /// the commission to let the empty space, present with vac_gap (value.ts letGapCommission)
    pub fill: Option<f64>,
    /// the building's rent roll if it were ordinary, read with `roll` (value.ts ordinaryRollRent)
    pub ord_rent: Option<f64>,
    /// the ground lease the building stands on: `noi_pre`, `stab_pre` and what they are worth are the land's and the
    /// building's together, and this is what of it goes to the land's owner
    pub ground: Ground,
    /// what a lender reads of the building (balloon.rs read_of)
    pub read: quote::Reading<'static>,
    /// the management fee in `stab_pre`: what an owner that runs others beside it keeps part of (manage.rs)
    pub fee: f64,
    /// the building whose parts could be replaced (at_best); None where the read is of a stabilised building
    pub plant: Option<std::sync::Arc<Plant>>,
    /// the points it is short of Class A, by the score on its card (rent.rs short_of_a)
    pub short_a: f64,
    /// the building's cap at any condition
    pub site: value::CapSite,
}
impl DealView {
    /// The years its empty space waits, for a firm that lets at `pace` times the market's months: the pace is the firm's own,
    /// the years before a strand's neighbour leaves are nobody's (value.rs strand_wait_months).
    pub fn let_years(&self, pace: f64) -> f64 { self.strand_y + (self.to_let_y.unwrap_or(0.0) - self.strand_y) * pace }
    /// The same deal with jobs on its parts done. The leases in place run to their ends; the empty space lets at the better
    /// building's rent.
    fn with_works(&self, e: &Econ, f: &Improved) -> DealView {
        let (stab_pre, q) = (self.stab_with(e, f), f.works.cond_idx);
        let up = if self.stab_pre > 0.0 { stab_pre / self.stab_pre } else { 1.0 };
        let (lease_cap, cx) = *f.upkeep.get_or_init(|| { let p = self.plant.as_ref().unwrap(); upkeep_of(&p.rec, e, cond_grade(q), Some(q), p.month, true) });
        DealView { cond: cond_grade(q), cond_idx: q, stab_pre, lease_cap, cx,
            vac_gap: self.vac_gap.map(|g| g * up), short_a: self.short_a_with(e, f), plant: None, ..self.clone() }
    }
    /// The better of the deal as it stands and with jobs on its parts done, each priced by `price` with the bill off: a
    /// buyer does the work and lets at that rent, or leaves it, at `stab_pre`, and keeps the money.
    pub fn at_best<V>(&self, e: &Econ, worth: impl Fn(&V) -> f64, price: impl Fn(&DealView, f64) -> V) -> V {
        let (sets, all) = self.works(e);
        best_of_works(price(self, 0.0), sets, self.let_value(), worth, |k, w| price(&self.with_works(e, &all[k]), w.cost))
    }
    /// The let building's income over its yield, as it stands.
    pub fn let_value(&self) -> f64 {
        self.plant.as_ref().map_or(0.0, |_| self.stab_pre / (self.site.at(self.cond_idx) / 100.0 + self.tau))
    }
    /// The jobs on its parts worth a buyer's while to price (works_worth), and the building with each done.
    pub fn works(&self, e: &Econ) -> (&[Worthy], &[Improved]) {
        let Some(p) = &self.plant else { return (&[], &[]) };
        let (sets, all) = p.worth.get_or_init(|| {
            let (sets, n) = works_worth(&p.rec, e, &p.income, &self.site, self.cond_idx, p.month, p.parts, p.funded, self.let_value());
            let all = sets[..n].iter().map(|x| Improved { works: x.works, stab_pre: Default::default(), upkeep: Default::default() }).collect();
            (sets[..n].to_vec(), all)
        });
        (sets, all)
    }
    /// What the building earns let with one of `works`' sets done.
    pub fn stab_with(&self, e: &Econ, f: &Improved) -> f64 {
        let q = f.works.cond_idx;
        *f.stab_pre.get_or_init(|| { let p = self.plant.as_ref().unwrap(); p.income.at(&p.rec, e, cond_grade(q), Some(q)).0 })
    }
    /// Whether it would be Class A with one of `works`' sets done.
    pub fn short_a_with(&self, e: &Econ, f: &Improved) -> f64 { self.plant.as_ref().map_or(self.short_a, |p| min(self.short_a, rent::short_of_a(&p.rec, e, f.works.cond_idx))) }
    /// The owner's income a year before property tax, its ground rent paid.
    pub fn income_pre(&self) -> f64 { self.noi_pre - self.ground.rent }
    /// The owner's income a year at a price, its tax and its ground rent paid.
    pub fn noi_at(&self, price: f64) -> f64 { self.noi_pre - self.tau * (price + self.ground.pv) - self.ground.rent }
    /// The most the lenders lend on it, as a loan on the land and the building together: what they lend on the building,
    /// and the same share of the land.
    pub fn whole_debt_cap(&self) -> f64 { self.debt_cap + self.debt_a * self.ground.pv }
}

/// value.ts disclosureFor is not null: a listing or an open conversation that sent the roll over.
pub fn disclosed(s: &GameState, bbl: &str) -> bool {
    if let Some(li) = s.listings.iter().find(|l| same_id(&l.bbl, bbl)) { if li.roll.is_some() || li.occ.is_some() { return true; } }
    s.approaches.get(bbl).is_some_and(|a| !a.refused && (a.roll.is_some() || a.occ.is_some()))
}
/// Whether this port reads the deed: a building the street reads off the market (not the player's, nothing disclosed).
pub fn street_read(s: &GameState, bbl: &str) -> bool { s.holdings.get(bbl).is_none() && !disclosed(s, bbl) }

const BRIDGE_DESKS: [&str; 1] = ["cordage"];
#[allow(clippy::too_many_arguments)]
fn street_loan(s: &GameState, rec: &ParcelRecord, read: quote::Reading, cond_idx: f64, price: f64, noi: f64, desks: &[&str], ground: Ground) -> StreetLoan {
    // the plan's value is a bridge sheet's alone (quote.rs quote_on), and a lot with no income goes to the land desk
    let bridge = noi > 0.0 && desks.iter().any(|d| quote::product_by_id(d).is_some_and(|p| p.bridge));
    let stab = if bridge { stab_view_for(rec, &s.econ, read.condition.unwrap_or("standard"), price, Some(cond_idx), ground) } else { None };
    street_proceeds_on(s, price, noi, 0.95, stab, Some(desks), read)
}

thread_local! {
    /// value.ts asOutsider's counter: inside it every read of the player's deed is a firm's (hiddenFromStreet).
    static OUTSIDE: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
}
/// What a lane reads as (month::lanes).
pub(super) fn lend() -> u32 { OUTSIDE.get() }
pub(super) fn borrow(n: u32) { OUTSIDE.set(n); }
/// value.ts asOutsider: `f` reads the player's undisclosed deeds as a firm on the street does, however deep the
/// read goes (TS keeps this as a counter; the Rust readers also take an explicit `outside`).
pub fn as_outsider<T>(f: impl FnOnce() -> T) -> T {
    OUTSIDE.with(|o| o.set(o.get() + 1));
    let out = f();
    OUTSIDE.with(|o| o.set(o.get() - 1));
    out
}
/// value.ts hiddenFromStreet: the player's deed, read by a firm (`outside`, or inside `as_outsider`), before it
/// is on offer.
pub fn hidden_from_street(s: &GameState, bbl: &str, outside: bool) -> bool {
    (outside || OUTSIDE.with(|o| o.get()) > 0) && s.holdings.get(bbl).is_some_and(|h| h.sale.is_none())
}

/// dealView (no `own` paper passed): None for land or a price of nothing. `outside` is a firm's read (value.ts asOutsider).
#[allow(clippy::too_many_arguments)]
pub fn deal_view(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, bbl: &str, p_ref: f64, cond: Option<&'static str>, cond_idx: Option<f64>,
    steps: bool, stabilised: bool, no_loan: bool, outside: bool) -> Option<DealView> {
    deal_view_own(s, lp, rec, bbl, p_ref, cond, cond_idx, steps, stabilised, None, no_loan, outside)
}

/// dealView with `own`: the roll its owner holds (leasing.ts ownerDisclosure), read where nothing is disclosed.
#[allow(clippy::too_many_arguments)]
pub fn deal_view_own<'a>(s: &'a GameState, lp: &value::LandPx, rec: &ParcelRecord, bbl: &str, p_ref: f64, cond: Option<&'static str>, cond_idx: Option<f64>,
    steps: bool, stabilised: bool, own_paper: Option<holding::Disclosure<'a>>, no_loan: bool, outside: bool) -> Option<DealView> {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) || !(p_ref > 0.0) { return None; }
    let _still = super::lendtape::still(s);
    let e = &s.econ;
    let li = s.listings.iter().find(|l| same_id(&l.bbl, bbl));
    let hidden = hidden_from_street(s, bbl, outside);
    let own = if hidden { None } else { s.holdings.get(bbl) };
    let q_street = holding::deed_idx(s, rec);
    let c: &'static str = match li.and_then(|l| l.cond) { Some(lc) => lc.as_str(), None => cond.unwrap_or_else(|| cond_grade(q_street)) };
    let q_seen = match li.and_then(|l| l.condIdx).map(|v| v.0).or(cond_idx).or_else(|| own.and_then(|o| o.condIdx).map(|v| v.0)) {
        Some(v) => v,
        None => holding::cond_idx_for_grade(s, rec, Some(c)),
    };
    // your own building's parts as they stand, the jobs paid for counted as done (appraise::holding_value_parts)
    let funded = own.map_or(0, super::parts::job_bits);
    let parts = own.and_then(|o| o.parts.as_ref()).map(super::parts::of).map(|p| with_jobs(rec, p, funded, e.m.map_or(s.month.0, |v| v.0)));
    let q_seen = match (funded, &parts) { (1.., Some(p)) => super::parts::parts_mean(p), _ => q_seen };
    let c = if funded != 0 && parts.is_some() { cond_grade(q_seen) } else { c };
    let q = if steps { min(q_seen, T::COND_BANDS.iter().find(|(_, lo)| q_seen >= *lo).map_or(q_seen, |b| b.1)) } else { q_seen };
    let k = rec.class.as_str();
    let tau = value::tax_rate(e) * value::tax_borne_share(rec);
    let month = s.month.0;
    let ground = super::appraise::ground_on(s, rec);
    let whole = p_ref + ground.pv;
    // the in-place read (value.ts inPlace): the owner's roll, the disclosed roll, or the class's income
    let disc = if steps || own.is_some() { None } else { holding::disclosure_on(s, li, bbl).or(own_paper) };
    let signed = own.and_then(|o| holding::signed_roll(&o.tenants, month));
    let (in_noi, in_occ, hv): (f64, Option<f64>, Option<holding::HoldView>) = if steps {
        (noi_after_tax_yr(rec, e, cond_grade(q), whole) - ground.rent, None, None)
    } else if let Some(o) = own {
        let mut h = holding::HoldView::of(o);
        if let Some(roll) = &signed { h.tenants = roll; }
        if h.ground_leased {
            let gl = s.groundLeases.as_ref().and_then(|g| g.get(bbl)).map_or(0.0, |g| max(0.0, g.rentYr.0));
            (gl, Some(1.0), Some(h))
        } else { (holding::contract_noi_yr(rec, e, &h, month), Some(holding::physical_occ(rec, &h)), Some(h)) }
    } else if let Some(d) = &disc {
        let h = holding::as_if_owned(s, bbl, p_ref, d, rec);
        (holding::contract_noi_yr(rec, e, &h, month), Some(holding::physical_occ(rec, &h)), Some(h))
    } else {
        (noi_after_tax_yr(rec, e, holding::initial_condition(rec), whole) - ground.rent, Some(value::occupancy(rec, e)), None)
    };
    let income = value::Income::of(rec, e, true);
    let (stab_pre, fee) = income.at(rec, e, c, Some(q));
    let noi_at = if stabilised { stab_pre - tau * whole - ground.rent } else { in_noi };
    let noi_pre = noi_at + tau * whole + ground.rent;
    let e_month = e.m.map_or(month, |v| v.0);
    let (lease_cap, cx) = upkeep_of(rec, e, c, Some(q), e_month, true);
    let catch_up = if stabilised { 0.0 } else { remaining_capex(rec, q, e.costIdx.0, e_month, parts, funded) };
    let plant = (!stabilised).then(|| std::sync::Arc::new(Plant { rec: rec.clone(), income, month: e_month, parts,
        funded, worth: Default::default() }));
    // the loan a buyer bids with is the best one really on offer: every open lender with room for it, on this class and
    // in this condition, as the closing asks them (rivaldebt::pick_desk). The debt fund lends on the plan, and where
    // none of the others will.
    let more = |principal: f64, dearer: f64| if dearer >= principal * 1.45 { f64::INFINITY } else { max(principal, dearer) };
    // (nobody outside has read the leases of a building of yours that is not for sale)
    let read = if no_loan { quote::Reading::default() } else if hidden { quote::Reading { condition: Some(c), cheap: super::balloon::cheap(rec), kept: 1.0 } } else { super::balloon::read_of(s, rec, Some(c)) };
    let shelf = (!no_loan && !steps && noi_at > 0.0).then(|| match super::lendtape::tape(s) { Some(t) => t.shelf(s, Some(k), read), None => std::rc::Rc::new(quote::Shelf::of(s, Some(k), read)) });
    let mut rd_curve = shelf.as_ref().map(|x| x.curve(p_ref, noi_at, Some(k), read, e.indexRate.0)).filter(|v| !v.is_empty());
    let (mut debt_a, mut debt_cap, mut rd) = (0.0, 0.0, 0.0);
    if let (Some(x), Some(&(reach, rate))) = (&shelf, rd_curve.as_ref().and_then(|v| v.last())) {
        (debt_a, rd) = (reach, rate);
        debt_cap = more(reach * p_ref, x.most(p_ref * 1.5, noi_at - tau * p_ref * 0.5, Some(k), read));
    } else if !no_loan {
        let q1 = street_loan(s, rec, read, q, p_ref, noi_at, &BRIDGE_DESKS, ground);
        if let Some(p) = q1.product.and_then(quote::product_by_id).filter(|_| q1.principal > 0.0) {
            let clock = |rate: f64| e.indexRate.0 + quote::spread_of(s, p.id, rate) + quote::over_of(s, &p, rate, &quote::Keeper::usual(e), 0.0).all();
            debt_a = q1.principal / p_ref;
            rd = clock(q1.rate_pct);
            debt_cap = more(q1.principal, street_loan(s, rec, read, q, p_ref * 1.5, noi_at - tau * p_ref * 0.5, &BRIDGE_DESKS, ground).principal);
            let mut v: Vec<(f64, f64)> = quote::REACHES.iter().filter(|l| **l < debt_a - 0.01).map(|l| (*l, min(rd, clock(street_rate_at(s, &p, *l, None))))).collect();
            v.push((debt_a, rd));
            rd_curve = Some(v);
        }
    }
    let prod = rec.product.as_deref().and_then(|p| tab(T::PRODUCT_CAP_SPREAD, p)).unwrap_or(0.0);
    let site = value::CapSite::of(rec, e);
    let (loc_prem, loc_g) = (site.risk, site.growth);
    let roll = match &hv { Some(h) if !stabilised && !h.ground_leased => Some(holding::roll_terms(rec, e, h, month)), _ => None };
    let ord_rent = roll.as_ref().map(|_| value::ordinary_roll_rent(rec, e, c, Some(q)));
    let g_f = roll.as_ref().map_or(0.0, |r| r.flat_gap);
    let (mut vac_gap, mut to_let_y, mut fill, mut strand_y) = (None, None, None, 0.0);
    if let Some(h) = &hv {
        if !stabilised && noi_pre - g_f < stab_pre {
            let gap = max(0.0, value::stabilised_occupancy(rec, e) - in_occ.unwrap_or(f64::NAN));
            if gap > 0.0 {
                // (a building of several uses as its appraisal has it; undiscounted, as the years are here)
                let mixed = super::appraise::empty_mixed(rec, e, h, 0.0);
                vac_gap = Some(min(stab_pre - noi_pre + g_f, mixed.map_or_else(|| holding::lease_up_gap_noi_yr(rec, e, h, gap * lots::rentable_sf(rec)), |x| x.0)));
                to_let_y = Some(mixed.map_or_else(|| value::own_to_let_months(rec, e, k, Some(q), h.tenants, h.vac.and_then(|v| v.get(k)).map(|v| v.0)) / 12.0, |x| x.1));
                strand_y = mixed.map_or_else(|| value::strand_wait_months(rec, e, k, h.tenants) / 12.0, |x| x.3);
                fill = Some(if let Some(x) = mixed { x.2 } else { value::let_gap_commission(rec, e, h.condition, h.cond_idx, gap * lots::rentable_sf(rec)) });
            }
        }
    }
    let abate = match &hv { Some(h) if !stabilised && !h.ground_leased => holding::remaining_abatement(h, month), _ => 0.0 };
    let mut clearing = 0.0;
    if let Some(h) = &hv { clearing = holding::vacant_possession_cost(rec, e, h, month); } else {
        for u in lots::uses_ref(rec) {
            let sf_u = lots::use_rentable_sf(rec, u);
            if !(sf_u > 0.0) { continue; }
            let occ_u = match in_occ { Some(o) => o, None => rent::use_occupancy(rec, e, u, true) };
            clearing += sf_u * occ_u * rent::appr_rent_psf_yr(rec, e, c, u, Some(q)) * (tab(T::LEASE_TERM_M, u).unwrap_or(f64::NAN) / 2.0 / 12.0) * T::BUYOUT_PREMIUM;
        }
    }
    Some(DealView {
        k, cond: c, cond_idx: q, noi_pre, stab_pre, tau, lease_cap, cx, catch_up, debt_a, debt_cap, rd, rd_curve, prod,
        land: if ground.pv > 0.0 { 0.0 } else { lp.value(rec) }, loc_prem, loc_g, occ: in_occ.unwrap_or_else(|| value::occupancy(rec, e)), clearing,
        roll, vac_gap, to_let_y, strand_y, abate: if abate > 0.0 { Some(abate) } else { None }, fill, ord_rent, ground, read, fee, plant, site,
        short_a: rent::short_of_a(rec, e, q),
    })
}

/// One bidder's temperament as the underwriting reads it (propmarket.ts Bidder).
#[derive(Clone, Debug)]
pub struct Bidder { pub lean: f64, pub lease: f64, pub ltv_cap: f64, pub eq_prem: f64, pub file_spread: f64, pub builds: bool }
/// What the building is worth to one bidder, and its capital stack (Underwriting).
#[derive(Clone, Debug)]
pub struct Underwriting { pub v: f64, pub r: f64, pub r_e: f64, pub rd: f64, pub w: f64, pub g: f64 }

/// bentIndex: the policy index as an equity investor's base, bent at low rates.
pub fn bent_index(i: f64) -> f64 { i + T::BEND * (crate::fmath::exp(-i / T::BEND) - crate::fmath::exp(-T::BEND_REF / T::BEND)) }
/// What an equity buyer asks before its own premium: the base rate, and the price of risk this month (`risk_ask`).
pub fn equity_base(e: &Econ) -> f64 { bent_index(e.indexRate.0) + risk_ask(e) }
/// How much more than usual investors ask to hold property, in points a year on its whole price, before any loan (as the
/// survey asks it): `tick_risk_ask`'s running figure.
pub fn risk_ask(e: &Econ) -> f64 { e.riskAsk.map_or(0.0, |v| v.0) }
/// THE PRICE OF RISK. What investors ask of property over the ten-year follows what lenders ask of companies over it: 1.06
/// points for each point on Baa bonds, the mean of the eight long-run estimates in Duca and Ling's table 3 (0.81 to 1.29,
/// by class), and 41% of the gap is closed each quarter, the mean of their eight adjustment speeds (28% to 60%). In
/// 2007 to 2009 office buyers' premium went up 2.99 points this way. A firm's own premium stands for a usual year, so
/// only what bonds ask past their own last ten years is added (`bonds_usual`): over a cycle it comes to nothing. The survey is of firms that buy and sell: a private owner sitting on a
/// building asks what it did when it bought (holderfloor.rs holder_keep).
/// https://www.dallasfed.org/-/media/documents/research/papers/2015/wp1504.pdf
const RISK_PER_BOND_PT: f64 = 1.06;
const RISK_CLOSED_Q: f64 = 0.41;
/// What bonds asked over the last ten years, for a save that has not kept it: read off the nation's record of unemployment.
fn bonds_usual(e: &Econ) -> f64 {
    let us: Vec<f64> = e.history.iter().rev().take(T::CREDIT_MEMORY_M as usize).filter_map(|p| p.natUnemp).map(|u| u.0).filter(|u| u.is_finite()).collect();
    if us.is_empty() { return super::pricing::corp_spread_new(e); }
    super::pricing::corp_spread_at(us.iter().sum::<f64>() / us.len() as f64)
}
/// The month's step (from nothing on record, the figure bonds call for today).
pub fn tick_risk_ask(e: &mut Econ) {
    if e.nat.is_none() { return; }
    let bonds = super::pricing::corp_spread_new(e);
    let usual = e.bondsUsual.map_or_else(|| bonds_usual(e), |v| v.0);
    e.bondsUsual = Some(crate::state::JsNum(usual + (bonds - usual) / T::CREDIT_MEMORY_M));
    let to = RISK_PER_BOND_PT * (bonds - usual);
    let was = e.riskAsk.map_or(to, |v| v.0);
    e.riskAsk = Some(crate::state::JsNum(was + (1.0 - crate::fmath::pow(1.0 - RISK_CLOSED_Q, 1.0 / 3.0)) * (to - was)));
}
/// OWNERS GO BY LAST YEAR'S MARKET. Months behind the market that the price an owner would sell at runs, up and down: in New York and Phoenix
/// what buyers would pay fell "a full year earlier" than what owners would take (Van Dijk, Geltner and Van de Minne, DNB working paper 583).
/// Early in 2009 buyers' prices were 28% down on the year and owners' rose 1% in the quarter, "property owners refusing to sell into such losses",
/// and the sales went with them (MIT Center for Real Estate, 12 May 2009). An owner here took today's number the month it changed.
/// https://www.dnb.nl/media/mfdcuyr2/working-paper-no-583_tcm47-371999.pdf
/// https://news.mit.edu/2009/tbi-0512.html
const OWNERS_LATE_M: f64 = 12.0;
/// What a foot of the class is worth on the town's figures: its let rent over its yield, in logs.
fn class_price(e: &Econ, k: &str) -> Option<f64> {
    let of = |m: Option<&JsMap<crate::state::JsNum>>| m.and_then(|m| m.get(k)).map(|v| v.0).filter(|v| *v > 0.0);
    let rent = of(e.effRentIdx.as_ref()).or_else(|| of(Some(&e.rentIdx)))?;
    let cap = of(Some(&e.capRate))?;
    let vac = e.cityVac.get(k).map_or(0.0, |v| v.0);
    Some(crate::fmath::log(rent * max(0.01, 1.0 - vac) / cap))
}
/// The month's step: what owners go by follows the market a year behind, and they add the inflation they expect to it.
pub fn tick_owners(e: &mut Econ) {
    let up = e.nat.as_ref().map_or(0.02, |n| n.inflExp.0) / 12.0;
    let now: Vec<(&str, f64)> = super::appr::BUILT_CLASSES.iter().filter_map(|k| Some((*k, class_price(e, k)?))).collect();
    let by = e.ownersBy.get_or_insert_with(JsMap::new);
    for (k, p) in now {
        let was = by.get(k).map_or(p, |v| v.0);
        by.set(k, crate::state::JsNum(was + up + (p - was - up) / OWNERS_LATE_M));
    }
}
/// How far over (or under) today's market an owner that need not sell puts its building: the share of today's price.
pub fn owners_late(e: &Econ, k: &str) -> f64 {
    match (e.ownersBy.as_ref().and_then(|m| m.get(k)), class_price(e, k)) { (Some(by), Some(now)) => crate::fmath::exp(by.0 - now), _ => 1.0 }
}

/// THE RENT OUTLOOK. How much more or less rents are expected to grow over the coming year than the class's record says,
/// a share, off the town's jobs. Investors write next year's rent down when jobs go, before any rent has fallen: the
/// growth they put in for downtown offices was -2.00% in late 2009 and 1.39% in mid 2011 (PwC's survey), while payrolls
/// were 3.74% down and 1.09% up on the year (BLS): 0.70 points for each point of job growth. Read against the town's own
/// ten-year pace, since the class's record already holds that.
/// https://prnewswire.com/news-releases/us-commercial-real-estate-investors-remain-cautiously-optimistic-as-overall-fundamentals-stabilize-according-to-latest-pwc-real-estate-investor-survey-124344924.html
/// https://fred.stlouisfed.org/graph/fredgraph.csv?id=PAYEMS
const RENT_PER_JOBS: f64 = 0.70;
pub fn jobs_outlook(e: &Econ) -> f64 {
    let h = &e.history;
    let back = |m: usize| h.len().checked_sub(m).and_then(|i| h[i].jobs).map(|v| v.0).filter(|v| *v > 0.0);
    let (Some(now), Some(then)) = (e.jobs.map(|v| v.0).filter(|v| *v > 0.0), back(12)) else { return 0.0 };
    let past = min(120.0, (h.len() as f64 / 12.0).floor() * 12.0);
    let Some(old) = back(past as usize) else { return 0.0 };
    RENT_PER_JOBS * (crate::fmath::log(now / then) - crate::fmath::log(now / old) * 12.0 / past)
}
/// What everyone in town expects of a class's real rents next year: its ten-year record and the outlook for jobs.
pub fn class_growth(e: &Econ, k: &str) -> f64 {
    e.growthExp.as_ref().and_then(|g| g.get(k)).map_or(0.0, |v| if v.0.is_nan() { 0.0 } else { v.0 }) + jobs_outlook(e)
}
/// market.ts underwrittenGrowthPct: the contract bump and expected inflation over it.
pub fn underwritten_growth_pct(e: &Econ) -> f64 {
    let infl = e.nat.as_ref().map_or(0.02, |n| n.inflExp.0);
    T::CONTRACT_BUMP_PCT + max(0.0, infl - 0.02) * 100.0
}
/// BUILDING HOLDS RENTS TO WHAT PAYS FOR IT. How far this class's rents can still rise before its best site pays a builder
/// (devfeas.rs siteHurdle), in logs; nothing where one pays; and where the best pays more than the best here has paid over
/// the last ten years, the share rents have to fall as the new buildings come. Real rents go back to the rent that pays for a
/// building, from over it as from under: the gap is in the rent equations for London and Sydney (Hendershott, MacGregor
/// and Tse 2001, tables 1 and 2), and British investors price it in (Hendershott and MacGregor, NBER 9894; the work it answers found American
/// and Australian ones too slow to). A buyer here only stopped counting on a rise once building paid: with money held cheap for
/// ten years its best site paid five times over, and it still counted on today's rents for good. In a usual year the one
/// best site pays a little too (flats 1.1 to 1.3 times over) and real rents stay where they are, so only what it pays past
/// that is counted.
/// https://inspen.gov.my/images/INSPEN/Publication2025/JPVS%20Book/JVPS%20VOL.%204/Estimating%20the%20Rental%20Adjustment%20Process.pdf
/// https://ideas.repec.org/p/nbr/nberwo/9894.html
pub fn room_to_build(e: &Econ, k: &str) -> Option<f64> {
    let of = |m: &Option<JsMap<crate::state::JsNum>>| m.as_ref().and_then(|m| m.get(k)).map(|v| v.0);
    let now = crate::fmath::log(of(&e.siteHurdle).filter(|h| *h > 0.0)?);
    let past = now - max(0.0, of(&e.siteUsual).unwrap_or(now));
    Some(if now <= 0.0 { -now } else if past > 0.0 { crate::fmath::exp(-past) - 1.0 } else { 0.0 })
}
/// value.ts gapDuration
pub fn gap_duration(r: f64, kappa: f64) -> f64 { 1.0 / max(0.05, 1.0 - (1.0 - kappa) / (1.0 + r)) }
/// rdAt: the desk's coupon at a share of the price, off the deal's curve.
pub fn rd_at(v: &DealView, ltv: f64) -> f64 {
    let Some(c) = v.rd_curve.as_ref().filter(|c| !c.is_empty()) else { return v.rd };
    if ltv <= c[0].0 { return c[0].1; }
    for i in 1..c.len() {
        if ltv <= c[i].0 { let (l0, r0) = c[i - 1]; let (l1, r1) = c[i]; return r0 + (r1 - r0) * (ltv - l0) / max(1e-9, l1 - l0); }
    }
    c[c.len() - 1].1
}

/// How much of the price to borrow, up to `cap` of it, and at what rate (a fraction): as far as the loan goes, unless the
/// last of it comes only from a lender so dear that the buyer's own money is cheaper.
pub fn cheapest_mix(v: &DealView, cap: f64, file_spread: f64, equity: f64) -> (f64, f64) {
    let top = min(v.debt_a, cap);
    let rate = |l: f64| (rd_at(v, l) + file_spread) / 100.0;
    let mut best = (top, rate(top));
    let cost = |(l, r): (f64, f64)| l * r + (1.0 - l) * equity;
    for &(l, _) in v.rd_curve.iter().flatten().filter(|p| p.0 < top) {
        let at = (l, rate(l));
        if cost(at) < cost(best) - 1e-12 { best = at; }
    }
    best
}

/// valueTo for a view with no roll read and nothing still abated (the street's read). A building is priced as it stands,
/// at the rent it gets and no bill, and with the parts replaced that are worth replacing, at the bill and the rent that
/// earns (works_on), and is worth the better. An appraiser takes off the cost to cure only where it is no more than what
/// the wear takes off the value uncured (the Appraisal Institute, quoted in
/// https://www.txdot.gov/manuals/row/apr/chapter-3--valuation---legal-aspects---policy/procedures_on_appraisals_of_specific_types_and_sit/exempt-damages--cost-to-cure-.html).
pub fn value_to(e: &Econ, v: &DealView, b: &Bidder, rent_sig: Option<&dyn Fn(&str) -> (f64, f64)>) -> Underwriting {
    v.at_best(e, |u: &Underwriting| u.v, |v, works| value_as(e, v, b, rent_sig, works))
}
/// The price of a view as it is read, less `works`, the money put in on the day.
fn value_as(e: &Econ, v: &DealView, b: &Bidder, rent_sig: Option<&dyn Fn(&str) -> (f64, f64)>, works: f64) -> Underwriting {
    let r_e = (equity_base(e) + b.eq_prem) / 100.0;
    let (a, rd) = if v.debt_a > 0.0 { cheapest_mix(v, b.ltv_cap, b.file_spread, r_e) } else { (min(v.debt_a, b.ltv_cap), r_e) };
    // the lender's share of the price of risk falls on the buyer's own money (risk_ask is asked on the whole building)
    let r_e = r_e + if a > 0.0 && a < 1.0 { risk_ask(e) / 100.0 * a / (1.0 - a) } else { 0.0 };
    let g_base = underwritten_growth_pct(e) / 100.0;
    let mut belief = class_growth(e, v.k) + v.loc_g;
    if let Some(sig) = rent_sig {
        if b.lean != 0.0 {
            let (g, dev) = sig(v.k);
            belief += if b.lean > 0.0 { b.lean * g } else { -b.lean * (1.0 / (1.0 + dev) - 1.0) * T::GAP_CLOSE_YR };
        }
    }
    belief = super::market::clamp(belief, -0.06, 0.06);
    let y0 = max(0.01, a * rd + (1.0 - a) * r_e - g_base);
    let mut gr = (y0 / (y0 + T::GROWTH_DECAY)) * belief;
    if let Some(room) = room_to_build(e, v.k) {
        gr = min(gr, if room > 0.0 { y0 * (1.0 - crate::fmath::exp(-room)) } else { y0 / (y0 + T::GROWTH_DECAY) * T::GROWTH_DECAY * room });
    }
    let g = g_base + gr;
    let load = v.tau + v.prod / 100.0 + v.loc_prem / 100.0;
    let x = v.stab_pre - v.lease_cap - v.cx;
    let den = |x: f64| max(0.01, x);
    let mut val = x / den(a * rd + (1.0 - a) * r_e - g + load);
    let mut w = a;
    let lent = v.whole_debt_cap();
    if a > 0.0 && a * val > lent {
        let d = lent;
        val = (x + d * (r_e - rd)) / den(r_e - g + load);
        w = if val > 0.0 { d / val } else { 0.0 };
    }
    let r = w * rd + (1.0 - w) * r_e;
    let dur_mkt = gap_duration(r, T::GAP_CLOSE_YR * if v.noi_pre < v.stab_pre { b.lease } else { 1.0 });
    let d = v.roll.as_ref().map(|t| holding::roll_durations(t, r));
    let g_f = v.roll.as_ref().map_or(0.0, |t| t.flat_gap);
    let vac = match (v.vac_gap, v.to_let_y) { (Some(g), Some(_)) => min(g, max(0.0, v.stab_pre - v.noi_pre + g_f)), _ => 0.0 };
    let g_c = v.noi_pre - v.stab_pre + vac - g_f;
    val += g_f * d.map_or(dur_mkt, |x| x.0) + g_c * d.and_then(|x| x.1).unwrap_or(dur_mkt) - vac * value::waited_years(v.strand_y + (v.to_let_y.unwrap_or(0.0) - v.strand_y) / max(0.25, b.lease), den(r - g + load));
    // a signed lease is worth more than the market's rent (value.ts contractPremiumValue)
    if let Some(t) = &v.roll { val += value::contract_premium_value(e, v.k, &t.leases, v.ord_rent.unwrap_or(0.0), r); }
    val -= works + v.abate.unwrap_or(0.0);
    if vac > 0.0 { val -= v.fill.unwrap_or(0.0); }
    // (the land's owner has the rent and the land back: what a buyer would pay to have them itself)
    val -= v.ground.pv;
    if b.builds { val = max(val, v.land); }
    Underwriting { v: max(0.0, val), r, r_e, rd, w, g }
}

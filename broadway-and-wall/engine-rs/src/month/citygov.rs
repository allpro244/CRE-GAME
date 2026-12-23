//! CITY HALL (citygov.ts `tickCityGov`, RUST_PORT_PLAN.md phase 3 item 5).
//!
//! The town's budget, month by month: the roll (revalued every REVAL_YEARS,
//! the rate rolled back on the new list), the abated roll, the credit spread
//! City Hall borrows at, the capital programme and the voted works, the
//! pension plan, the bonds and notes as they fall due (a roll the market
//! refuses is a fiscal crisis and a control board), July's budget by the
//! mayor's platform, November's elections, and what the town's jobs and
//! households read of it (`bsJobPull`, `fiscalRel`, `taxMult`). Draws on the
//! "citygov" stream only (names, the opening platform, the vote's noise).
//! `mleg` writes nothing to the state (the money audit's probe).
use crate::fmath::{cos, exp, log, pow};
use crate::fmt::{number_to_string as ns, to_fixed};
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum, Nullable};
use super::appr::BUILT_CLASSES;
use super::nation::draw;
use super::tables as T;

const TRANSFER_TAX: f64 = 0.006;
const SERVICES_PC: f64 = 1_400.0;
const PER_PUPIL: f64 = 15_600.0;
const PUPILS_PER_CHILD: f64 = 0.68;
const AID_GENERAL: f64 = 0.04;
const SCHOOL_LOCAL_EFFORT: f64 = 0.0052;
const AID_SCHOOL_FEDERAL: f64 = 0.11;
const NAT_COMM_PC: f64 = 62_000.0;
const COCS_COMMERCIAL: f64 = 0.30;
const FEES_PC: f64 = 890.0;
const CAPITAL_PC: f64 = 500.0;
const AVG_PAY: f64 = 70_000.0;
const TAXABLE_SALES_PC: f64 = 12_000.0;
const SALES_RATE: f64 = 0.015;
const LABOR_SHARE: f64 = 0.60;
const OWN_RATE: f64 = 0.657;
const HOME_SF: f64 = 1_800.0;
// PEN
const PEN_LIAB_PAYROLL: f64 = 5.5;
const PEN_FUNDED0: f64 = 0.75;
const PEN_ASSUMED: f64 = 0.07;
const PEN_NC_TOTAL: f64 = 0.12;
const PEN_MEMBER: f64 = 0.05;
const PEN_BENEFITS: f64 = 0.055;
const PEN_ERP: f64 = 0.025;
const PEN_ASSUME_M: f64 = 120.0;
const PEN_DURATION: f64 = 12.0;
const WAGNER_ELAST: f64 = 0.5;
const WAGNER_EMA_M: f64 = 60.0;
const PEN_SWEETEN: f64 = 1.2;
const MUNI_RATIO: f64 = 0.80;
const BOND_YEARS: f64 = 20.0;
const STATE_YEARS: f64 = 15.0;
const NOTE_M: f64 = 12.0;
const RESERVE_MONTHS: f64 = 2.0;
// SPREAD
const SP_BASE: f64 = 0.30;
const SP_DEBT_NORM: f64 = 1.5;
const SP_PER_DEBT: f64 = 1.0;
const SP_PER_DEFICIT: f64 = 15.0;
const SP_PER_PAYABLES: f64 = 10.0;
const SP_PEN_NORM: f64 = 1.0;
const SP_PER_PEN: f64 = 0.3;
const CLOSE_SPREAD: f64 = 3.0;
const SHUT_SPREAD: f64 = 1.25;
const STATE_SPREAD: f64 = 1.0;
const DEFERRED: f64 = 0.4;
const PROP_LO: f64 = 0.0;
const PROP_HI: f64 = 2.5;
const WAGE_HI: f64 = 0.05;
const SERVICE_LO: f64 = 0.6;
const SERVICE_HI: f64 = 1.2;
const STEP_PROP: f64 = 0.12;
const STEP_SERVICE: f64 = 0.06;
const WAGE_SEMI: f64 = 1.0;
const LOCAL_MULT: f64 = 1.5;
const JOB_ADJ_M: f64 = 24.0;
const SERVICE_WTP: f64 = 1.0;
const ABATE_PCT: f64 = 0.7;
const ABATE_YEARS: f64 = 15.0;
const RGB_SHARE: f64 = 0.7;
const TRANSFER_POPULIST: f64 = 0.010;
const U_NORM: f64 = 0.057;
/// market.ts PEOPLE_PER_HOME
const PEOPLE_PER_HOME: f64 = 2.51;

const FIRST: [&str; 20] = ["Abe", "Ed", "Rose", "Fiorella", "John", "Bill", "David", "Mary", "Frank", "Ruth", "Kathryn", "Ray", "Carmen", "Lou", "Helen", "Vincent", "Dolores", "Tom", "Ada", "Sam"];
const LAST: [&str; 20] = ["Beame", "Koch", "Dinkins", "Wagner", "Lindsay", "Moran", "Kowalski", "Haskell", "Ortiz", "Brennan", "Whitlock", "Garrity", "Novak", "Pryor", "Delaney", "Stroud", "Abernathy", "Castellano", "Rourke", "Lindqvist"];

fn label(p: &str) -> &'static str { match p { "growth" => "pro-growth", "populist" => "populist", _ => "austerity" } }
fn party(p: &str) -> &'static str { match p { "growth" => "Civic Alliance", "populist" => "Labor-Tenants", _ => "Taxpayers' League" } }
fn o(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn clamp(v: f64, a: f64, b: f64) -> f64 { max(a, min(b, v)) }
fn gk(m: &JsMap<JsNum>, k: &str) -> Option<f64> { m.get(k).map(|v| v.0) }
pub(super) fn opening_vac(k: &str) -> f64 { T::get(T::OPENING_VAC, k).unwrap() }
fn js_mod(a: f64, b: f64) -> f64 { a % b }

fn zero_lines() -> BudgetLines {
    let z = JsNum(0.0);
    BudgetLines {
        rev: BudgetLinesRev { property: z, payroll: z, sales: z, transfer: z, fees: z, aid: z, interest: z },
        spend: BudgetLinesSpend { services: z, schools: z, pensions: z, interest: z, capital: z },
        principal: z, notesRepaid: z, borrowed: z,
    }
}
pub(crate) fn rev_total(r: &BudgetLinesRev) -> f64 { r.property.0 + r.payroll.0 + r.sales.0 + r.transfer.0 + r.fees.0 + r.aid.0 + r.interest.0 }
fn spend_total(x: &BudgetLinesSpend) -> f64 { x.services.0 + x.schools.0 + x.pensions.0 + x.interest.0 + x.capital.0 }
pub(crate) fn op_spend(x: &BudgetLinesSpend) -> f64 { x.services.0 + x.schools.0 + x.pensions.0 + x.interest.0 }
fn add_lines(a: &mut BudgetLines, b: &BudgetLines) {
    let (ar, br) = (&mut a.rev, &b.rev);
    for (x, y) in [(&mut ar.property, br.property), (&mut ar.payroll, br.payroll), (&mut ar.sales, br.sales), (&mut ar.transfer, br.transfer), (&mut ar.fees, br.fees), (&mut ar.aid, br.aid), (&mut ar.interest, br.interest)] { x.0 += y.0; }
    let (as_, bs) = (&mut a.spend, &b.spend);
    for (x, y) in [(&mut as_.services, bs.services), (&mut as_.schools, bs.schools), (&mut as_.pensions, bs.pensions), (&mut as_.interest, bs.interest), (&mut as_.capital, bs.capital)] { x.0 += y.0; }
    a.principal.0 += b.principal.0; a.notesRepaid.0 += b.notesRepaid.0; a.borrowed.0 += b.borrowed.0;
}
pub(crate) fn city_debt(g: &CityGov, kind: Option<&str>) -> f64 {
    g.bonds.iter().fold(0.0, |a, b| a + if kind.map_or(true, |k| b.kind.as_str() == k) { b.face.0 } else { 0.0 })
}

/// value.ts classValuePsf: a class's value a foot at an occupancy (the market's, by default).
pub(crate) fn class_value_psf(e: &Econ, k: &str, occ: Option<f64>) -> f64 {
    let occ = occ.unwrap_or_else(|| 1.0 - gk(&e.cityVac, k).unwrap_or_else(|| opening_vac(k)));
    let rent = e.effRentIdx.as_ref().and_then(|m| gk(m, k)).or_else(|| gk(&e.rentIdx, k)).unwrap_or(f64::NAN);
    let opex = super::value::opex_psf(k, e);
    let recov = T::get(T::RECOVERY_RATE, k).unwrap_or(0.0);
    let egi = rent * occ + opex * recov * occ;
    let noi = egi - opex - egi * T::MGMT_FEE;
    let cap = max(3.0, gk(&e.capRate, k).unwrap_or(f64::NAN)) / 100.0;
    noi / (cap + super::value::tax_rate(e) * (1.0 - recov))
}
/// market.ts islandResidents: (residents, homes).
fn island_residents(e: &Econ) -> (f64, f64) {
    let homes = max(0.0, gk(&e.occupied, "multifamily").unwrap_or(0.0) / T::SF_PER_HOME);
    (round(homes * PEOPLE_PER_HOME), round(homes))
}
/// cityPeople: (persons, kids, households).
fn city_people(e: &Econ) -> (f64, f64, f64) {
    let hh = match &e.eco { Some(x) => x.households.0, None => o(e.population, 0.0) / T::HH_SIZE };
    let kids_per_hh = match &e.ages { Some(a) => a.kids.0 / max(1.0, hh), None => super::households::kids_per_household() };
    if let Some(isl) = e.eco.as_ref().and_then(|x| x.island.as_ref()) {
        if isl.persons.0 > 0.0 { return (isl.persons.0, isl.kids.0, isl.households.0); }
    }
    let (res, homes) = island_residents(e);
    (res, homes * kids_per_hh, homes)
}
fn median_income(e: &Econ) -> f64 { T::HH_INCOME_REF * o(e.wageIdx, 1.0) }
/// homeprice.ts fundamentalHomePsf.
fn fundamental_home_psf(e: &Econ) -> f64 {
    let rate = e.indexRate.0 / 100.0 + T::MORTGAGE_SPREAD;
    let m = rate / 12.0;
    let amort = m / (1.0 - pow(1.0 + m, -360.0));
    let per_dollar = (1.0 - T::HOME_DOWN) * amort + T::TAX_INS / 12.0;
    (T::NEW_BUYER_MULT * median_income(e) * T::DTI) / 12.0 / per_dollar / T::REF_HOME_SF
}
/// marketRoll: (commercial, homes).
fn market_roll(e: &Econ) -> (f64, f64) {
    let mut commercial = 0.0;
    for k in BUILT_CLASSES {
        let stk = gk(&e.stock, k).unwrap_or(0.0);
        if !(stk > 0.0) { continue; }
        let occ = clamp(gk(&e.occupied, k).unwrap_or(stk * (1.0 - opening_vac(k))) / stk, 0.0, 1.0);
        commercial += stk * max(0.0, class_value_psf(e, k, Some(occ)));
    }
    let households = city_people(e).2;
    let off = max(0.0, households - island_residents(e).1);
    let owners = min(off, households * OWN_RATE);
    let home_price = fundamental_home_psf(e) * HOME_SF;
    let flat = max(0.0, class_value_psf(e, "multifamily", None)) * T::SF_PER_HOME;
    (commercial, owners * home_price + (off - owners) * flat)
}
fn abated_value(e: &Econ, g: &CityGov, m: f64) -> f64 {
    let mut v = 0.0;
    for c in &g.abated {
        if c.endM.0 <= m { continue; }
        for (i, k) in BUILT_CLASSES.iter().enumerate() {
            let sf = c.sf.get(i).map_or(f64::NAN, |x| x.0);
            if sf > 0.0 {
                let psf = g.reval.as_ref().and_then(|r| r.psf.get(i)).map(|x| x.0).unwrap_or_else(|| max(0.0, class_value_psf(e, k, None)));
                v += sf * psf * c.pct.0;
            }
        }
    }
    v
}
fn revalue(e: &Econ, m: f64) -> CityGovReval {
    let psf = BUILT_CLASSES.iter().map(|k| {
        let stk = gk(&e.stock, k).unwrap_or(0.0);
        if !(stk > 0.0) { return JsNum(max(0.0, class_value_psf(e, k, None))); }
        let occ = clamp(gk(&e.occupied, k).unwrap_or(stk * (1.0 - opening_vac(k))) / stk, 0.0, 1.0);
        JsNum(max(0.0, class_value_psf(e, k, Some(occ))))
    }).collect();
    CityGovReval { m: JsNum(m), psf, perHh: JsNum(market_roll(e).1 / max(1.0, city_people(e).2)) }
}
fn grand_list(e: &Econ, r: &CityGovReval) -> f64 {
    let mut v = 0.0;
    for (i, k) in BUILT_CLASSES.iter().enumerate() { v += max(0.0, gk(&e.stock, k).unwrap_or(0.0)) * r.psf.get(i).map_or(f64::NAN, |x| x.0); }
    v + city_people(e).2 * r.perHh.0
}
fn payroll_base(e: &Econ) -> f64 {
    let isl = e.eco.as_ref().and_then(|x| x.island.as_ref()).map_or(0.0, |i| i.jobs.0);
    let jobs = if truthy(isl) { isl } else { let j = o(e.jobs, 0.0); if truthy(j) { j } else { 0.0 } };
    jobs * AVG_PAY * o(e.wageIdx, 1.0)
}
fn amort_factor(r: f64) -> f64 { if r > 1e-6 { r / (1.0 - pow(1.0 + r, -30.0)) } else { 1.0 / 30.0 } }

fn compute_lines(s: &GameState, g: &CityGov, capital: f64, transfer_base: f64) -> BudgetLines {
    let e = &s.econ;
    let p = &g.policy;
    let w = o(e.wageIdx, 1.0);
    let (pop, kids, _) = city_people(e);
    let mut l = zero_lines();
    let q = p.service.0 * pow(max(0.2, o(g.incEma, 1.0)), WAGNER_ELAST);
    let (commercial, homes) = market_roll(e);
    l.spend.services = JsNum((SERVICES_PC * pop * w + COCS_COMMERCIAL * T::TAX_RATE * max(0.0, commercial - NAT_COMM_PC * pop * w)) * q / 12.0);
    l.spend.schools = JsNum(PER_PUPIL * kids * PUPILS_PER_CHILD * w * q / 12.0);
    let payroll = LABOR_SHARE * (l.spend.services.0 + l.spend.schools.0) * 12.0;
    l.spend.pensions = JsNum(max(0.0, (PEN_NC_TOTAL - PEN_MEMBER) * payroll + amort_factor(o(g.pension.assumed, PEN_ASSUMED)) * (g.pension.liab.0 - g.pension.assets.0)) / 12.0);
    l.spend.interest = JsNum(g.bonds.iter().fold(0.0, |a, b| a + b.face.0 * b.coupon.0) / 12.0);
    l.spend.capital = JsNum(capital);
    l.rev.property = JsNum(max(0.0, (g.assessed.0 - abated_value(e, g, s.month.0)) * p.propRate.0) / 12.0);
    l.rev.payroll = JsNum(payroll_base(e) * p.wageRate.0 / 12.0);
    l.rev.sales = JsNum(pop * TAXABLE_SALES_PC * w * p.salesRate.0 / 12.0);
    l.rev.transfer = JsNum(transfer_base * p.transferRate.0);
    l.rev.fees = JsNum(FEES_PC * pop * w * q / 12.0);
    let school_aid = max(AID_SCHOOL_FEDERAL * l.spend.schools.0, l.spend.schools.0 - SCHOOL_LOCAL_EFFORT * (commercial + homes) / 12.0);
    l.rev.aid = JsNum(school_aid + AID_GENERAL * l.spend.services.0);
    l.rev.interest = JsNum(max(0.0, g.cash.0) * max(0.0, o(e.shortIndex, e.indexRate.0)) / 100.0 / 12.0);
    l
}
fn city_payroll(l: &BudgetLines) -> f64 { LABOR_SHARE * (l.spend.services.0 + l.spend.schools.0) * 12.0 }
fn yield_for(e: &Econ, g: &CityGov, kind: &str) -> f64 {
    let base = if kind == "note" { o(e.shortIndex, e.indexRate.0) } else { e.indexRate.0 };
    max(0.0, base * MUNI_RATIO + if kind == "state" { STATE_SPREAD } else { g.spread.0 }) / 100.0
}
fn first_july(m: f64) -> f64 { let x = js_mod(6.0 - js_mod(m, 12.0) + 12.0, 12.0); m + if truthy(x) { x } else { 12.0 } }
fn next_november(m: f64) -> f64 { let x = js_mod(10.0 - js_mod(m, 12.0) + 12.0, 12.0); m + if truthy(x) { x } else { 12.0 } }
fn borrow(m: f64, e: &Econ, g: &mut CityGov, kind: &str, face: f64) {
    if !(face > 0.0) { return; }
    let c = yield_for(e, g, kind);
    let k = CityBondKind::from_js(kind).unwrap();
    if kind == "note" { g.bonds.push(CityBond { face: JsNum(face), coupon: JsNum(c), matM: JsNum(m + NOTE_M), kind: k }); }
    else {
        let n = if kind == "state" { STATE_YEARS } else { BOND_YEARS };
        let fj = first_july(m);
        let mut j = 0.0;
        while j < n { g.bonds.push(CityBond { face: JsNum(face / n), coupon: JsNum(c), matM: JsNum(fj + 12.0 * j), kind: k }); j += 1.0; }
    }
    g.cash.0 += face;
    g.mo.borrowed.0 += face;
}
fn scheduled12(g: &CityGov, m: f64) -> f64 {
    g.bonds.iter().fold(0.0, |a, b| a + if b.kind.as_str() != "note" && b.matM.0 > m && b.matM.0 <= m + 12.0 { b.face.0 } else { 0.0 })
}
fn update_spread(e: &Econ, g: &mut CityGov) {
    let rev = max(1.0, g.rev12.0);
    let debt_ratio = city_debt(g, None) / rev;
    let payables = max(0.0, -g.cash.0) / rev;
    let pen_gap = max(0.0, g.pension.liab.0 - g.pension.assets.0) / rev;
    let raw = SP_BASE + SP_PER_DEBT * max(0.0, debt_ratio - SP_DEBT_NORM) + SP_PER_DEFICIT * g.defShare.0
        + SP_PER_PAYABLES * payables + SP_PER_PEN * max(0.0, pen_gap - SP_PEN_NORM);
    let stress = clamp(0.9 / max(0.3, e.creditIdx.0), 1.0, 2.5);
    g.spread = JsNum(raw * stress);
    g.shut = e.panic.is_some() || e.debtShut == Some(true) || e.creditIdx.0 < 0.55;
    g.open = if g.control.val().is_some() { true } else { g.spread.0 < CLOSE_SPREAD && !(g.shut && g.spread.0 > SHUT_SPREAD) };
}
fn draw_name(s: &mut GameState) -> String {
    let a = FIRST[(draw(s, "citygov") * FIRST.len() as f64).floor() as usize];
    let b = LAST[(draw(s, "citygov") * LAST.len() as f64).floor() as usize];
    format!("{a} {b}")
}
fn ensure_stream(s: &mut GameState) {
    let seed = s.seed.0;
    let Some(st) = s.streams.as_mut() else { return };
    if st.get("citygov").is_some() { return; }
    let sd = crate::jsnum::to_uint32(seed);
    let mut h: u32 = 2166136261u32 ^ sd;
    for c in "citygov".encode_utf16() { h ^= c as u32; h = h.wrapping_mul(16777619); }
    st.set("citygov", JsNum(if h == 0 { 1.0 } else { h as f64 }));
}
fn push_news(s: &mut GameState, kind: &str, text: String, why: Option<f64>) { super::econ::push_news(s, kind, text, why); }
fn note(s: &mut GameState, kind: &str, text: String, wire: &str, why: Option<f64>) {
    let m = s.month;
    let g = s.econ.gov.as_mut().unwrap();
    g.log.push(CityGovLogItem { m, kind: CityGovLogItemKind::from_js(kind).unwrap(), text: text.clone() });
    if g.log.len() > 80 { g.log.remove(0); }
    push_news(s, wire, text, why);
}
fn real_income(e: &Econ) -> f64 { income_of(e, o(e.jobs, 0.0), o(e.population, 1.0)) }
fn income_of(e: &Econ, jobs: f64, people: f64) -> f64 { o(e.wageIdx, 1.0) / max(1e-6, o(e.cpi, 1.0)) * jobs / max(1.0, people) }
fn rent_burden(e: &Econ) -> f64 {
    let r = e.effRentIdx.as_ref().and_then(|m| gk(m, "multifamily")).or_else(|| gk(&e.rentIdx, "multifamily")).unwrap_or(f64::NAN);
    r * T::SF_PER_HOME / max(1.0, median_income(e))
}
fn publish_rate(e: &mut Econ, rate: f64) { e.taxMult = Some(JsNum(rate / T::TAX_RATE)); }
fn publish(e: &mut Econ) {
    let pr = e.gov.as_ref().unwrap().policy.propRate.0;
    publish_rate(e, pr);
}
fn roll_total(e: &Econ) -> Option<f64> {
    let r = e.assessRoll.as_ref()?;
    let mut t = 0.0;
    for (_, v) in r.0.iter() { t += v.0; }
    Some(round(t))
}
fn ev(k: &str, name: Option<String>, n: &[(&str, f64)], t: String) -> super::why::Ev {
    let mut m = JsMap::new();
    for (key, v) in n { m.set(key, JsNum(*v)); }
    super::why::Ev { k: k.into(), a: WhyEventA::from_js("city"), aid: None, name, bbl: None, n: Some(m), t, m: None }
}

/// THE LEVY (REAL_ECONOMY_PLAN.md 6.1): what property must bring in the year ahead. The year's running costs, the bonds
/// that fall due inside it and a third of what the reserve lacks, less all the other revenue: "Tax levy = budget -
/// revenues", and the rate is the levy over the roll (New York State, Department of Taxation and Finance,
/// https://www.tax.ny.gov/pit/property/learn/proptaxcalc.htm). `transfer`: a year's transfer tax, from the sales on record.
fn levy_needed(s: &GameState, g: &CityGov, transfer: f64) -> f64 {
    let l = compute_lines(s, g, 0.0, 0.0);
    let spend = op_spend(&l.spend) * 12.0;
    let lacks = spend * RESERVE_MONTHS / 12.0 - (g.cash.0 - city_debt(g, Some("note")));
    spend + scheduled12(g, s.month.0) + lacks / 3.0 - (rev_total(&l.rev) - l.rev.property.0) * 12.0 - transfer
}
/// City Hall's books on the day it opens, its mayor still to be named: twenty years of bonds in a ladder, a pension plan
/// three quarters funded, two months in reserve, no tax on wages, and the property tax rate that closes them. A building
/// is worth less where its tax is higher and the roll is what the buildings are worth, so the rate is struck again on
/// the roll it leaves until it holds still.
fn opening_books(s: &mut GameState) -> CityGov {
    let m = s.month.0;
    let e = &s.econ;
    let z = JsNum(0.0);
    // the people the register has just counted (econ.rs reads them into the town's figures next month), or the estimates before it has
    let (inc0, u_at) = match e.eco.as_ref().filter(|d| d.persons.0 > 0.0) {
        Some(d) => (income_of(e, round(d.jobs.0), round(d.persons.0)), clamp(d.unemp.0, 0.0, 0.5)),
        None => (real_income(e), o(e.unemployment, U_NORM)),
    };
    let mut g = CityGov {
        cash: z, bonds: vec![], pension: CityGovPension { liab: z, assets: z, assumed: Some(JsNum(PEN_ASSUMED)) }, incEma: Some(JsNum(1.0)), inc0: Some(JsNum(inc0)),
        policy: CityPolicy { propRate: JsNum(T::TAX_RATE), wageRate: z, salesRate: JsNum(SALES_RATE), transferRate: JsNum(TRANSFER_TAX), abate: Nullable::Null, rentCap: Nullable::Null, service: JsNum(1.0) },
        policy0: CityGovPolicy0 { propRate: z, wageRate: z },
        assessed: z, reval: None, abated: vec![], prevStock: BUILT_CLASSES.iter().map(|k| JsNum(gk(&e.stock, k).unwrap_or(0.0))).collect(),
        mo: zero_lines(), fy: zero_lines(), lastFy: None, rev12: z, op12: z, defShare: z, spread: JsNum(SP_BASE), open: true, shut: false,
        capUnfunded: z, works: vec![],
        mayor: CityGovMayor { name: String::new(), platform: Platform::Growth, sinceM: JsNum(m), nextElectionM: z, share: z, terms: JsNum(1.0), uAt: JsNum(u_at) },
        control: Nullable::Null, crises: vec![], failedRolls: vec![], jApplied: z, burden0: z, rentBurden0: JsNum(rent_burden(e)), log: vec![], hist: vec![],
    };
    let cap_yr = CAPITAL_PC * city_people(e).0 * e.costIdx.0;
    let c = yield_for(e, &g, "bond");
    let fj = first_july(m);
    let mut k = 1.0;
    while k <= BOND_YEARS { g.bonds.push(CityBond { face: JsNum(cap_yr / BOND_YEARS * (BOND_YEARS + 1.0 - k)), coupon: JsNum(c), matM: JsNum(fj + 12.0 * (k - 1.0)), kind: CityBondKind::from_js("bond").unwrap() }); k += 1.0; }
    let top = T::TAX_RATE * PROP_HI;
    let mut owed = 0.0;
    for _ in 0..50 {
        publish_rate(&mut s.econ, g.policy.propRate.0);
        let (commercial, homes) = market_roll(&s.econ);
        g.assessed = JsNum(commercial + homes);
        let payroll = city_payroll(&compute_lines(s, &g, 0.0, 0.0));
        g.pension.liab = JsNum(PEN_LIAB_PAYROLL * payroll);
        g.pension.assets = JsNum(PEN_FUNDED0 * g.pension.liab.0);
        g.cash = JsNum(op_spend(&compute_lines(s, &g, 0.0, 0.0).spend) * RESERVE_MONTHS);
        let levy = levy_needed(s, &g, 0.0);
        let was = g.policy.propRate.0;
        g.policy.propRate = JsNum(clamp(levy / max(1.0, g.assessed.0), T::TAX_RATE * PROP_LO, top));
        owed = levy - g.policy.propRate.0 * g.assessed.0;
        if (g.policy.propRate.0 - was).abs() < 1e-12 { break; }
    }
    publish_rate(&mut s.econ, g.policy.propRate.0);
    g.reval = Some(revalue(&s.econ, m));
    // a town whose property cannot carry its budget taxes wages from the start
    if g.policy.propRate.0 >= top { g.policy.wageRate = JsNum(clamp(owed / max(1.0, payroll_base(&s.econ)), 0.0, WAGE_HI)); }
    g.policy0 = CityGovPolicy0 { propRate: g.policy.propRate, wageRate: g.policy.wageRate };
    let l = compute_lines(s, &g, 0.0, 0.0);
    g.rev12 = JsNum(rev_total(&l.rev) * 12.0);
    g.op12 = JsNum(op_spend(&l.spend) * 12.0);
    g.burden0 = JsNum((l.rev.property.0 + l.rev.payroll.0 + l.rev.sales.0) * 12.0 / max(1.0, payroll_base(&s.econ)));
    update_spread(&s.econ, &mut g);
    g
}
/// The rate City Hall will open at, for everyone who prices a building before it does (creation/mod.rs open_game).
pub fn opening_rate(s: &mut GameState) { if s.econ.gov.is_none() { opening_books(s); } }
/// City Hall opens: its books, its mayor and the news of both. In a new game this is the opening itself (creation/mod.rs
/// first_listings), in an older save its second month.
pub fn open_city_hall(s: &mut GameState) {
    let e = &s.econ;
    if e.gov.is_some() || !truthy(o(e.population, 0.0)) || !truthy(o(e.jobs, 0.0)) || !(e.ages.is_some() || e.eco.is_some()) { return; }
    let m = s.month.0;
    ensure_stream(s);
    let platform = ["growth", "populist", "austerity"][(draw(s, "citygov") * 3.0).floor() as usize];
    let name = draw_name(s);
    let next_el = next_november(m) + 12.0 * (draw(s, "citygov") * 4.0).floor();
    let mut g = opening_books(s);
    g.mayor.name = name;
    g.mayor.platform = Platform::from_js(platform).unwrap();
    g.mayor.nextElectionM = JsNum(next_el);
    let text = format!("City Hall: Mayor {} ({}) presides over a ${}M budget. Property tax {}%, payroll tax {}%.", g.mayor.name, label(platform),
        to_fixed(g.op12.0 / 1e6, 0), to_fixed(g.policy.propRate.0 * 100.0, 2), to_fixed(g.policy.wageRate.0 * 100.0, 2));
    s.econ.gov = Some(g);
    push_news(s, "event", text, None);
}

fn gov(s: &mut GameState) -> &mut CityGov { s.econ.gov.as_mut().unwrap() }

/// citygov.ts tickCityGov.
pub fn tick_city_gov(s: &mut GameState) {
    if s.econ.gov.is_none() {
        if s.econ.ages.is_some() { open_city_hall(s); }
        return;
    }
    let m = s.month.0;
    ensure_stream(s);
    let ri = real_income(&s.econ);
    let index = s.econ.indexRate.0;
    {
        let g = gov(s);
        g.mo = zero_lines();
        if g.inc0.is_none() { g.inc0 = Some(JsNum(ri)); g.incEma = Some(JsNum(1.0)); }
        let ema = o(g.incEma, 1.0);
        g.incEma = Some(JsNum(ema + (ri / max(1e-9, g.inc0.unwrap().0) - ema) / WAGNER_EMA_M));
    }
    let exp_ret = index / 100.0 + PEN_ERP;
    {
        let g = gov(s);
        let was = o(g.pension.assumed, PEN_ASSUMED);
        let now = was + (exp_ret - was) / PEN_ASSUME_M;
        g.pension.assumed = Some(JsNum(now));
        g.pension.liab = JsNum(g.pension.liab.0 * exp(-PEN_DURATION * (now - was)));
    }
    let is_reval = m > 0.0 && m % 12.0 == 0.0 && (m / 12.0) % T::REVAL_YEARS == 0.0;
    if s.econ.gov.as_ref().unwrap().reval.is_none() || is_reval {
        let next = revalue(&s.econ, m);
        let e = &s.econ;
        let g = e.gov.as_ref().unwrap();
        let new_rate = match &g.reval {
            Some(r) => { let (was, now) = (grand_list(e, r), grand_list(e, &next)); if was > 0.0 && now > 0.0 { Some(clamp(g.policy.propRate.0 * was / now, T::TAX_RATE * PROP_LO, T::TAX_RATE * PROP_HI)) } else { None } }
            None => None,
        };
        let g = gov(s);
        if let Some(r) = new_rate { g.policy.propRate = JsNum(r); }
        g.reval = Some(next);
    }
    {
        let assessed = grand_list(&s.econ, s.econ.gov.as_ref().unwrap().reval.as_ref().unwrap());
        let stock_now: Vec<JsNum> = BUILT_CLASSES.iter().map(|k| JsNum(gk(&s.econ.stock, k).unwrap_or(0.0))).collect();
        let g = gov(s);
        g.assessed = JsNum(assessed);
        let added: Vec<JsNum> = stock_now.iter().enumerate().map(|(i, v)| JsNum(max(0.0, v.0 - g.prevStock.get(i).map_or(v.0, |p| p.0)))).collect();
        g.prevStock = stock_now;
        if let Some(a) = g.policy.abate.val() {
            if added.iter().any(|x| x.0 > 0.0) { let row = CityGovAbatedItem { endM: JsNum(m + a.years.0 * 12.0), pct: a.pct, sf: added }; g.abated.push(row); }
        }
        g.abated.retain(|c| c.endM.0 > m);
    }
    {
        let mut g = s.econ.gov.take().unwrap();
        update_spread(&s.econ, &mut g);
        s.econ.gov = Some(g);
    }
    let persons = city_people(&s.econ).0;
    let cost_idx = s.econ.costIdx.0;
    let capital = {
        let g = gov(s);
        let mut capital = CAPITAL_PC * persons * cost_idx / 12.0 * if g.open && g.control.val().is_none() { 1.0 } else { DEFERRED };
        for w in g.works.iter_mut() { let x = min(w.left.0, w.perM.0); capital += x; w.left.0 -= x; }
        g.works.retain(|w| w.left.0 > 1.0);
        g.capUnfunded.0 += capital;
        capital
    };
    let mut transfer_base = 0.0;
    for c in s.comps.iter().flatten() { if c.m.0 == m - 1.0 { transfer_base += c.price.0; } }
    let l = compute_lines(s, s.econ.gov.as_ref().unwrap(), capital, transfer_base);
    let payroll = city_payroll(&l);
    {
        let g = gov(s);
        let benefits = PEN_BENEFITS * g.pension.liab.0 / 12.0;
        g.pension.liab = JsNum(g.pension.liab.0 * (1.0 + o(g.pension.assumed, PEN_ASSUMED) / 12.0) + PEN_NC_TOTAL * payroll / 12.0 - benefits);
        g.pension.assets = JsNum(g.pension.assets.0 * (1.0 + exp_ret / 12.0) + l.spend.pensions.0 + PEN_MEMBER * payroll / 12.0 - benefits);
        if g.pension.assets.0 > PEN_SWEETEN * g.pension.liab.0 { g.pension.liab.0 += (g.pension.assets.0 - PEN_SWEETEN * g.pension.liab.0) / 60.0; }
        g.mo.rev = l.rev.clone(); g.mo.spend = l.spend.clone();
        g.cash.0 += rev_total(&l.rev) - spend_total(&l.spend);
    }
    let due_face = {
        let g = gov(s);
        let due: Vec<CityBond> = g.bonds.iter().filter(|b| b.matM.0 <= m).cloned().collect();
        if due.is_empty() { None } else {
            let face = due.iter().fold(0.0, |a, b| a + b.face.0);
            g.bonds.retain(|b| b.matM.0 > m);
            g.cash.0 -= face;
            g.mo.principal.0 += face;
            g.mo.notesRepaid.0 += due.iter().fold(0.0, |a, b| a + if b.kind.as_str() == "note" { b.face.0 } else { 0.0 });
            Some(())
        }
    };
    if due_face.is_some() && s.econ.gov.as_ref().unwrap().cash.0 < 0.0 {
        let need = -s.econ.gov.as_ref().unwrap().cash.0;
        if s.econ.gov.as_ref().unwrap().open {
            let mut g = s.econ.gov.take().unwrap();
            let kind = if g.control.val().is_some() { "state" } else { "note" };
            borrow(m, &s.econ, &mut g, kind, need);
            s.econ.gov = Some(g);
        } else { start_crisis(s, need); }
    }
    {
        let mut g = s.econ.gov.take().unwrap();
        if g.cash.0 < 0.0 && g.open { let kind = if g.control.val().is_some() { "state" } else { "note" }; let need = -g.cash.0; borrow(m, &s.econ, &mut g, kind, need); }
        s.econ.gov = Some(g);
    }
    if m % 12.0 == 6.0 { fiscal_year(s); }
    if m == s.econ.gov.as_ref().unwrap().mayor.nextElectionM.0 { election(s); }
    {
        let g = gov(s);
        g.rev12.0 += (rev_total(&l.rev) * 12.0 - g.rev12.0) / 12.0;
        g.op12.0 += (op_spend(&l.spend) * 12.0 - g.op12.0) / 12.0;
        let sch = scheduled12(g, m);
        g.defShare = JsNum(max(0.0, (g.op12.0 + sch - g.rev12.0) / max(1.0, g.rev12.0)));
        let mo = g.mo.clone();
        add_lines(&mut g.fy, &mo);
    }
    let e = &s.econ;
    let g = e.gov.as_ref().unwrap();
    let p = &g.policy;
    let w_ref = payroll / max(1e-9, p.service.0) / (AVG_PAY * o(e.wageIdx, 1.0));
    let d_w = w_ref * (p.service.0 - 1.0);
    let j_star = log(max(0.5, 1.0 + LOCAL_MULT * d_w / max(1.0, o(e.jobs, 1.0)))) - WAGE_SEMI * (p.wageRate.0 - g.policy0.wageRate.0);
    let pull = (j_star - g.jApplied.0) / JOB_ADJ_M;
    let svc_gain = (l.spend.services.0 + l.spend.schools.0) * 12.0 * (1.0 - 1.0 / max(0.1, p.service.0)) / max(1.0, city_people(e).2);
    let fiscal = max(0.01, 1.0 + SERVICE_WTP * svc_gain / max(1.0, median_income(e)) - (p.wageRate.0 - g.policy0.wageRate.0));
    gov(s).jApplied.0 += pull;
    let e = &mut s.econ;
    e.bsJobPull = Some(JsNum(o(e.bsJobPull, 0.0) + pull));
    e.fiscalRel = Some(JsNum(fiscal));
    publish(e);
}

fn fiscal_year(s: &mut GameState) {
    let m = s.month.0;
    let yr = T::START_YEAR + (m / 12.0).floor();
    let roll_t = roll_total(&s.econ);
    {
        let g = gov(s);
        if m >= 12.0 || g.fy.rev.property.0 > 0.0 {
            // `{ ...JSON.parse(JSON.stringify(g.fy)), yr }`: a NaN goes through as null, which the typed state reads as NaN
            let f = g.fy.clone();
            g.lastFy = Some(CityGovLastFy { rev: f.rev, spend: f.spend, principal: f.principal, notesRepaid: f.notesRepaid, borrowed: f.borrowed, yr: JsNum(yr) });
            let rev = rev_total(&g.fy.rev);
            let op = op_spend(&g.fy.spend);
            let item = CityGovHistItem { yr: JsNum(yr), rev: JsNum(rev), spend: JsNum(op + g.fy.spend.capital.0), deficit: JsNum(rev - op - (g.fy.principal.0 - g.fy.notesRepaid.0)),
                debt: JsNum(city_debt(g, None)), spread: JsNum(fixed(g.spread.0, 2)), propRate: g.policy.propRate, wageRate: g.policy.wageRate, service: JsNum(fixed(g.policy.service.0, 3)),
                platform: g.mayor.platform, control: g.control.val().is_some(), roll: roll_t.map(JsNum) };
            g.hist.push(item);
            if g.hist.len() > 150 { g.hist.remove(0); }
        }
        g.fy = zero_lines();
    }
    {
        let mut g = s.econ.gov.take().unwrap();
        if g.capUnfunded.0 > 0.0 && g.open {
            let pay_go = min(g.capUnfunded.0, max(0.0, g.cash.0 - g.op12.0 * 3.0 / 12.0));
            let kind = if g.control.val().is_some() { "state" } else { "bond" };
            let face = g.capUnfunded.0 - pay_go;
            borrow(m, &s.econ, &mut g, kind, face);
            g.capUnfunded = JsNum(0.0);
        }
        s.econ.gov = Some(g);
    }
    let board_text = {
        let g = gov(s);
        let notes = city_debt(g, Some("note"));
        let target = g.op12.0 * RESERVE_MONTHS / 12.0;
        // how far the year that closed was from paying its way: what a control board is judged on
        let gap = g.op12.0 + scheduled12(g, m) - g.rev12.0 + (target - (g.cash.0 - notes)) / 3.0;
        let mut board = None;
        let rev12 = g.rev12.0;
        let own = g.spread.0 < CLOSE_SPREAD / 2.0;
        let last_crisis = g.crises.last().map(|c| c.m.0);
        let spread = g.spread.0;
        if let Some(c) = g.control.val_mut() {
            c.balancedYrs = JsNum(if gap <= 0.02 * rev12 { c.balancedYrs.0 + 1.0 } else { 0.0 });
            if c.balancedYrs.0 >= 3.0 && m - c.sinceM.0 >= 36.0 && own {
                g.control = Nullable::Null;
                board = Some(format!("The control board has handed the city its books back after {} years. Three balanced budgets, a spread of {} points, and the city can sell its own bonds again.",
                    ns(round((m - last_crisis.unwrap_or(m)) / 12.0)), to_fixed(spread, 2)));
            }
        }
        board
    };
    if let Some(t) = board_text { note(s, "board", t, "event", None); }

    let mut g = s.econ.gov.take().unwrap();
    let before = g.policy.clone();
    let plat: String = if g.control.val().is_some() { "board".into() } else { g.mayor.platform.as_str().into() };
    let yrs_in = ((m - g.mayor.sinceM.0) / 12.0).floor();
    // the transfer tax of the year just closed (the town's first July closes five months)
    let transfer = g.lastFy.as_ref().map_or(0.0, |f| f.rev.transfer.0) * 12.0 / min(12.0, max(1.0, m - 1.0));
    let roll = max(1.0, g.assessed.0 - abated_value(&s.econ, &g, m));
    let levy = levy_needed(s, &g, transfer);
    let gap = levy - g.policy.propRate.0 * roll;
    let pay_base = max(1.0, payroll_base(&s.econ));
    // the mayor chooses the services. What the taxes would take of the town's pay beyond what they took when City Hall
    // opened is what a mayor who promised lower taxes, or cuts first, takes out of them; what they leave is what brings
    // them back, and a populist builds on it
    let l = compute_lines(s, &g, 0.0, 0.0);
    let svc_cost = max(1.0, (l.spend.services.0 + l.spend.schools.0) * 12.0 / max(0.1, g.policy.service.0));
    let over = levy + (l.rev.payroll.0 + l.rev.sales.0) * 12.0 - g.burden0.0 * pay_base;
    let full = if plat == "populist" { 1.15 } else { 1.0 };
    let by = match plat.as_str() {
        "board" => -0.5 * max(0.0, gap),
        "growth" if over > 0.0 => -0.8 * over,
        "austerity" if over > 0.0 => -0.5 * over,
        _ if over <= 0.0 && g.policy.service.0 < full => min(max(-over, if plat == "populist" && yrs_in < 2.0 { 0.03 * levy } else { 0.0 }), (full - g.policy.service.0) * svc_cost),
        _ => 0.0,
    };
    g.policy.service = JsNum(clamp(g.policy.service.0 + clamp(by / svc_cost, -STEP_SERVICE, STEP_SERVICE), SERVICE_LO, SERVICE_HI));
    // and property pays for the year they chose, whoever the mayor is; a control board does not lower it
    let (rate, step) = (g.policy.propRate.0, g.policy.propRate.0 * STEP_PROP);
    let to = clamp(levy_needed(s, &g, transfer) / roll, if plat == "board" { rate } else { rate - step }, rate + step);
    g.policy.propRate = JsNum(clamp(to, T::TAX_RATE * PROP_LO, T::TAX_RATE * PROP_HI));
    let p = &mut g.policy;
    if plat == "growth" {
        if p.abate.val().is_none() { p.abate = Nullable::Val(CityPolicyAbate { pct: JsNum(ABATE_PCT), years: JsNum(ABATE_YEARS) }); }
        else if p.transferRate.0 > TRANSFER_TAX { p.transferRate = JsNum(max(TRANSFER_TAX, p.transferRate.0 - 0.001)); }
        if p.rentCap.val().is_some() && yrs_in >= 2.0 { p.rentCap = Nullable::Null; }
    } else if plat == "populist" {
        if p.abate.val().is_some() { p.abate = Nullable::Null; }
        if p.rentCap.val().is_none() { p.rentCap = Nullable::Val(CityPolicyRentCap { share: JsNum(RGB_SHARE), sinceYr: JsNum(yr) }); }
        else if p.transferRate.0 < TRANSFER_POPULIST { p.transferRate = JsNum(min(TRANSFER_POPULIST, p.transferRate.0 + 0.002)); }
    } else if plat == "austerity" && p.abate.val().is_some() { p.abate = Nullable::Null; }

    let p = g.policy.clone();
    let mut bits: Vec<String> = Vec::new();
    if (p.propRate.0 - before.propRate.0).abs() > 1e-5 { bits.push(format!("property tax {}% → {}%", to_fixed(before.propRate.0 * 100.0, 2), to_fixed(p.propRate.0 * 100.0, 2))); }
    if (p.wageRate.0 - before.wageRate.0).abs() > 1e-5 { bits.push(format!("payroll tax {}% → {}%", to_fixed(before.wageRate.0 * 100.0, 2), to_fixed(p.wageRate.0 * 100.0, 2))); }
    if (p.service.0 - before.service.0).abs() > 0.004 { bits.push(format!("services {}{}%", if p.service.0 > before.service.0 { "+" } else { "" }, to_fixed((p.service.0 / before.service.0 - 1.0) * 100.0, 0))); }
    if (p.transferRate.0 - before.transferRate.0).abs() > 1e-6 { bits.push(format!("transfer tax {}%", to_fixed(p.transferRate.0 * 100.0, 1))); }
    let (ab, ab0) = (p.abate.val().is_some(), before.abate.val().is_some());
    let (rc, rc0) = (p.rentCap.val().is_some(), before.rentCap.val().is_some());
    if ab != ab0 { bits.push(match p.abate.val() { Some(a) => format!("new buildings' tax abated {}% for {} years", ns(round(a.pct.0 * 100.0)), ns(a.years.0)), None => "abatements for new building ended".into() }); }
    if rc != rc0 { bits.push(match p.rentCap.val() { Some(r) => format!("rent stabilisation on every apartment built by {} (renewals held to ~{}% of inflation)", ns(r.sinceYr.0), ns(round(RGB_SHARE * 100.0))), None => "rent stabilisation repealed".into() }); }
    let who = if g.control.val().is_some() { "The control board".to_string() } else { format!("Mayor {}", g.mayor.name) };
    let total = (g.op12.0 + g.capUnfunded.0) / 1e6;
    let ctrl = g.control.val().is_some();
    s.econ.gov = Some(g);
    if ab != ab0 || rc != rc0 { s.econ.govStamp = Some(JsNum(o(s.econ.govStamp, 0.0) + 1.0)); }
    let gap_s = if gap > 0.0 { format!("${}M gap", to_fixed(gap / 1e6, 1)) } else { format!("${}M surplus", to_fixed(-gap / 1e6, 1)) };
    let tax_why = if !bits.is_empty() {
        let t = format!("FY{} budget · {gap_s} · property tax {}% → {}% · payroll tax {}% → {}% · {}", ns(yr + 1.0), to_fixed(before.propRate.0 * 100.0, 2), to_fixed(p.propRate.0 * 100.0, 2),
            to_fixed(before.wageRate.0 * 100.0, 2), to_fixed(p.wageRate.0 * 100.0, 2), if ctrl { "the control board".to_string() } else { format!("the mayor runs {}", label(&plat)) });
        let e = ev("city.budget", Some(who.clone()), &[("gap", gap), ("propRate", p.propRate.0), ("wageRate", p.wageRate.0), ("propWas", before.propRate.0), ("wageWas", before.wageRate.0), ("service", p.service.0)], t);
        let c1 = super::econ::why_at(s, "city:mayor");
        let c2 = super::why_econ::why_town(s);
        let c3 = super::why::why_nation(s);
        let id = super::why::why(s, e, &[c1, c2, Some(c3)]);
        super::econ::why_mark(s, "tax", Some(id))
    } else { None };
    let text = format!("{who} adopted the FY{} budget: ${}M, {}.{}", ns(yr + 1.0), to_fixed(total, 0),
        if gap > 0.0 { format!("a ${}M gap", to_fixed(gap / 1e6, 1)) } else { format!("a ${}M surplus", to_fixed(-gap / 1e6, 1)) },
        if !bits.is_empty() { format!(" {}.", bits.join("; ")) } else { " No change in rates.".into() });
    if !bits.is_empty() { note(s, "policy", text, "event", tax_why); } else { push_news(s, "info", text, None); }
    publish(&mut s.econ);
}

fn start_crisis(s: &mut GameState, need: f64) {
    let m = s.month.0;
    let (spread_at, shut, cut, surcharge, prop) = {
        let mut g = s.econ.gov.take().unwrap();
        g.failedRolls.push(JsNum(m));
        let (spread_at, shut) = (g.spread.0, g.shut);
        g.control = Nullable::Val(CityGovControl { sinceM: JsNum(m), balancedYrs: JsNum(0.0) });
        borrow(m, &s.econ, &mut g, "state", need);
        let gap = max(0.0, g.op12.0 + scheduled12(&g, m) - g.rev12.0) + need / 2.0;
        let svc_cost = max(1.0, (g.mo.spend.services.0 + g.mo.spend.schools.0) * 12.0 / max(0.1, g.policy.service.0));
        let cut = clamp(0.5 * gap / svc_cost, 0.05, 0.20);
        g.policy.service = JsNum(clamp(g.policy.service.0 * (1.0 - cut), SERVICE_LO, SERVICE_HI));
        let surcharge = clamp(0.5 * gap / max(1.0, g.assessed.0) / g.policy.propRate.0, 0.05, 0.40);
        g.policy.propRate = JsNum(clamp(g.policy.propRate.0 * (1.0 + surcharge), T::TAX_RATE * PROP_LO, T::TAX_RATE * PROP_HI));
        g.crises.push(CityGovCrisesItem { m: JsNum(m), face: JsNum(need), spread: JsNum(fixed(spread_at, 2)), shut, cut: JsNum(fixed(cut, 3)), surcharge: JsNum(fixed(surcharge, 3)) });
        let prop = g.policy.propRate.0;
        s.econ.gov = Some(g);
        (spread_at, shut, cut, surcharge, prop)
    };
    publish(&mut s.econ);
    let t = format!("${}M of city debt could not be refinanced · spread {} pts · services −{}%, property tax +{}%", to_fixed(need / 1e6, 1), to_fixed(spread_at, 2), ns(round(cut * 100.0)), ns(round(surcharge * 100.0)));
    let e = ev("city.crisis", None, &[("due", need), ("spread", spread_at), ("cut", cut), ("surcharge", surcharge), ("propRate", prop)], t);
    let c1 = super::why_econ::why_town(s);
    let c2 = super::why::why_nation(s);
    let id = super::why::why(s, e, &[c1, Some(c2)]);
    let id = super::econ::why_mark(s, "city:mayor", Some(id));
    super::econ::why_mark(s, "tax", id);
    let text = format!("${}M of city debt came due and could not be refinanced (spread {}{}); the state took the budget: services −{}%, property tax +{}%.", to_fixed(need / 1e6, 1), to_fixed(spread_at, 2),
        if shut { ", credit shut" } else { "" }, ns(round(cut * 100.0)), ns(round(surcharge * 100.0)));
    gov(s).log.push(CityGovLogItem { m: JsNum(m), kind: CityGovLogItemKind::from_js("crisis").unwrap(), text });
    s.econ.blackSwans.get_or_insert_with(Vec::new).push(EconBlackSwansItem { m: JsNum(m), kind: EconBlackSwansItemKind::from_js("fiscal").unwrap(), size: JsNum(round(cut * 100.0)), sf: JsNum(0.0), title: Some("the city could not pay its bills".into()), bbls: None });
    let body = format!("${}M of the city's debt came due and {}. The state has taken the budget: {}% of city services cut and {}% on every property-tax bill, now {}%.", to_fixed(need / 1e6, 1),
        if shut { "the credit markets are shut".to_string() } else { format!("nobody would refinance it at a spread of {} points", to_fixed(spread_at, 1)) }, ns(round(cut * 100.0)), ns(round(surcharge * 100.0)), to_fixed(prop * 100.0, 2));
    // news, not a card: it was dressed as a black swan, and those are off (blackswans.rs BLACK_SWANS_OFF)
    push_news(s, "warn", format!("The city cannot pay its bills. {body}"), id);
}

fn election(s: &mut GameState) {
    let m = s.month.0;
    let e = &s.econ;
    let u = o(e.unemployment, U_NORM);
    let g = e.gov.as_ref().unwrap();
    let l = &g.mo;
    let burden = (l.rev.property.0 + l.rev.payroll.0 + l.rev.sales.0) * 12.0 / max(1.0, payroll_base(e));
    let xu = (u - U_NORM) * 100.0;
    let xtax = (burden / max(1e-9, g.burden0.0) - 1.0) * 100.0;
    let xrent = (rent_burden(e) / max(1e-9, g.rentBurden0.0) - 1.0) * 100.0;
    let ctrl = g.control.val().is_some();
    let xfisc = g.defShare.0 * 100.0 + max(0.0, g.spread.0 - SP_BASE) * 3.0 + if ctrl { 10.0 } else { 0.0 } + if g.crises.iter().any(|c| m - c.m.0 < 48.0) { 15.0 } else { 0.0 };
    let names = ["growth", "populist", "austerity"];
    let mut uu = [0.8 * max(0.0, xu) + 0.4 * max(0.0, xtax), 0.4 * max(0.0, xrent) + 0.4 * max(0.0, xu), 0.8 * xfisc];
    let inc = g.mayor.platform.as_str();
    let ii = names.iter().position(|x| *x == inc).unwrap();
    uu[ii] += 4.0 - 1.0 * (u - g.mayor.uAt.0) * 100.0 - if g.crises.iter().any(|c| c.m.0 >= g.mayor.sinceM.0) { 8.0 } else { 0.0 };
    let prev = g.mayor.clone();
    let def_share = g.defShare.0;
    for i in 0..3 {
        let a = draw(s, "citygov");
        let b = draw(s, "citygov");
        let z = (-2.0 * log(max(1e-9, a))).sqrt() * cos(2.0 * std::f64::consts::PI * b);
        uu[i] += 2.0 * z;
    }
    let mut ex: Vec<(&str, f64)> = names.iter().enumerate().map(|(i, p)| (*p, exp(uu[i] / 5.0))).collect();
    let tot = ex.iter().fold(0.0, |a, (_, v)| a + v);
    ex.sort_by(|a, b| { let d = b.1 - a.1; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
    let (win, wv) = ex[0];
    let share = wv / tot;
    let reelect = win == inc && prev.terms.0 < 3.0;
    let mayor = if reelect {
        CityGovMayor { terms: JsNum(prev.terms.0 + 1.0), nextElectionM: JsNum(m + 48.0), share: JsNum(share), uAt: JsNum(u), ..prev.clone() }
    } else {
        let name = draw_name(s);
        CityGovMayor { name, platform: Platform::from_js(win).unwrap(), sinceM: JsNum(m + 2.0), nextElectionM: JsNum(m + 48.0), share: JsNum(share), terms: JsNum(1.0), uAt: JsNum(u) }
    };
    let new_name = mayor.name.clone();
    gov(s).mayor = mayor;
    let why = [format!("unemployment {}%", to_fixed(u * 100.0, 1)), format!("taxes {}{}% against pay since the start", if xtax >= 0.0 { "+" } else { "" }, to_fixed(xtax, 0)),
        format!("rents {}{}% against incomes", if xrent >= 0.0 { "+" } else { "" }, to_fixed(xrent, 0)),
        if ctrl { "the city under a control board".to_string() } else { format!("a deficit of {}%", to_fixed(def_share * 100.0, 1)) }].join(", ");
    let pct = to_fixed(share * 100.0, 0);
    let t = format!("{new_name} ({}) {} with {pct}% · {why}", label(win), if reelect { "re-elected" } else { "elected" });
    let e = ev("city.election", Some(new_name.clone()), &[("share", share), ("unemp", u), ("tax", xtax), ("rent", xrent), ("deficit", def_share)], t);
    let c1 = super::why_econ::why_town(s);
    let c2 = super::why::why_nation(s);
    let id = super::why::why(s, e, &[c1, Some(c2)]);
    let el_why = super::econ::why_mark(s, "city:mayor", Some(id));
    let text = if reelect {
        format!("Election: Mayor {} ({}) re-elected with {pct}%. The issues: {why}.", prev.name, label(win))
    } else {
        format!("Election: {new_name} ({}, {}) wins City Hall with {pct}%, over Mayor {}. The issues: {why}. {}", party(win), label(win), prev.name,
            if win == "growth" { "Promises lower taxes and abatements for new building." } else if win == "populist" { "Promises rent stabilisation and a bigger tax bill for landlords." } else { "Promises to balance the books, by cuts first." })
    };
    note(s, "election", text, "event", el_why);
}

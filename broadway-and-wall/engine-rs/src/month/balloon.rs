//! What a maturing loan of the player's is renewed on (debt.ts): the collateral a desk sizes
//! new money on (`debtCollateral`: the day's appraisal, seasoning on cost, contract income,
//! `collateralHaircut` for a concentrated or rolling roll, the bridge plan and its age
//! `seasonPlan`), the ladder of desks and the one that writes it (`balloonLadder`), and the
//! note it signs (`originate`, with `playerOffers`/`playerRate`: the coupon held to the
//! best other offer, recorded in the contest).
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use super::playerquote::StabView;
use crate::state::{JsMap, JsNum};
use super::credit as cr;
use super::holding::{self, HoldView};
use super::lots::{self, TownSnap};
use super::networth;
use super::playerquote as pq;
use super::pricing::short_index_of;
use super::quote::{self as qt, Contest, Product};
use super::streetmonth::DeskViews;
use super::tables as T;
use super::{leasedesk, playerloans, rivaldebt};

const REFI_SEASON_M: f64 = 6.0;
const PLAN_CREDIT_M: f64 = 36.0;
const PLAN_FADE_M: f64 = 24.0;
/// debt.ts REFI_FEE
const REFI_FEE: f64 = 0.01;
/// debt.ts CAP_TERM_M
const CAP_TERM_M: f64 = 36.0;
const LADDER: [&str; 9] = ["pelican", "ashford", "agencyFixed", "conduit", "bowline", "savings25", "savings", "harbor", "cordage"];

fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }

/// value.ts concentration: the largest tenant's share of the roll
fn concentration(h: &Holding) -> f64 {
    let (mut top, mut total) = (0.0, 0.0);
    for t in &h.tenants { let a = t.rentPsf.0 * t.sf.0; total += a; if a > top { top = a; } }
    if total > 0.0 { top / total } else { 0.0 }
}
/// leasing.ts walt
pub(crate) fn walt(h: &Holding, q: f64) -> f64 {
    let tot = h.tenants.iter().fold(0.0, |a, t| a + t.sf.0);
    if tot == 0.0 || tot.is_nan() { return 0.0; }
    h.tenants.iter().fold(0.0, |a, t| a + ((t.endM.0 - q) / 12.0) * t.sf.0) / tot
}
/// value.ts industryConcentration: (the top trade's share, the stressed share, the top trade)
fn industry_concentration(h: &Holding, e: &Econ) -> (f64, f64, Option<String>) {
    let mut total = 0.0;
    let mut by: Vec<(&str, f64)> = Vec::new();
    for t in &h.tenants {
        let a = t.rentPsf.0 * t.sf.0;
        total += a;
        let k = t.sector.as_str();
        match by.iter_mut().find(|x| x.0 == k) { Some(x) => x.1 += a, None => by.push((k, a)) }
    }
    if total <= 0.0 { return (0.0, 0.0, None); }
    let (mut top_v, mut stressed, mut top) = (0.0, 0.0, None);
    for (k, v) in &by {
        if *v > top_v { top_v = *v; top = Some(k.to_string()); }
        stressed += v * leasedesk::industry_stress(e, k);
    }
    (top_v / total, stressed / total, top)
}
/// debt.ts collateralHaircut(...).mult
pub fn collateral_haircut(h: &Holding, month: f64, e: &Econ, rec: &ParcelRecord) -> f64 { collateral_haircut_why(h, month, e, rec).0 }
/// debt.ts collateralHaircut: (mult, why)
pub fn collateral_haircut_why(h: &Holding, month: f64, e: &Econ, rec: &ParcelRecord) -> (f64, Option<String>) {
    if h.tenants.is_empty() { return (1.0, None); }
    let comm_sf = if rec.bldgArea.0 > 0.0 { max(0.0, min(1.0, lots::commercial_share(rec))) } else { 1.0 };
    if comm_sf <= 0.02 { return (1.0, None); }
    let conc = concentration(h);
    let w = walt(h, month);
    let (mut sf_tot, mut w_credit, mut roll_sf) = (0.0, 0.0, 0.0);
    for t in &h.tenants {
        sf_tot += t.sf.0;
        w_credit += t.credit.0 * t.sf.0;
        if t.endM.0 - month <= 24.0 { roll_sf += t.sf.0; }
    }
    let credit = if truthy(sf_tot) { w_credit / sf_tot } else { 0.0 };
    let roll_share = if truthy(sf_tot) { roll_sf / sf_tot } else { 0.0 };
    let conc_hit = max(0.0, conc - 0.35) / 0.65 * if credit >= 1.6 && w >= 8.0 { 0.0 } else if credit >= 1.6 || w >= 5.0 { 0.05 } else { 0.10 };
    let roll_hit = max(0.0, roll_share - 0.5) / 0.5 * 0.10;
    let (share, stressed, sector) = industry_concentration(h, e);
    let ind_hit = (if h.tenants.len() >= 4 { max(0.0, share - 0.5) / 0.5 * 0.06 } else { 0.0 }) + stressed * 0.15;
    let mult = max(0.75, 1.0 - comm_sf * (conc_hit + roll_hit + ind_hit));
    let pc = |x: f64| crate::fmt::to_fixed(x * 100.0, 0);
    let why = if mult >= 0.995 { None }
        else if let (true, Some(sec)) = (ind_hit > 0.05, sector.as_deref()) {
            let label = T::INDUSTRY_LABEL.iter().find(|x| x.0 == sec).map_or("", |x| x.1).to_lowercase();
            Some(format!("{}% of the rent comes from {label} tenants{}", pc(share), if stressed > 0.25 { ", and that industry is shrinking" } else { "" }))
        }
        else if conc_hit > 0.03 && roll_hit > 0.03 { Some(format!("one tenant has {}% of the let space and {}% of it is on leases ending within two years", pc(conc), pc(roll_share))) }
        else if conc_hit > 0.03 { Some(format!("one tenant has {}% of the let space", pc(conc))) }
        else if roll_hit > 0.03 { Some(format!("{}% of the let space is on leases ending within two years", pc(roll_share))) }
        else { None };
    (mult, why)
}

/// debt.ts debtCollateral
pub struct Collateral { pub value: f64, pub noi: f64, pub vacant_dirt: bool, pub quote_class: String, pub hair: f64, pub stab: Option<StabView>, pub cost_cap: Option<f64> }
/// value.ts isVacantLandLoanCollateral
fn vacant_dirt(s: &GameState, h: &Holding, rec: &ParcelRecord) -> bool {
    if h.groundLeased == Some(true) && s.groundLeases.as_ref().and_then(|g| g.get(&h.bbl)).map_or(0.0, |g| g.rentYr.0) > 0.0 { return false; }
    rec.class == AssetClass::Land || !truthy(rec.bldgArea.0)
}
/// debt.ts planStartM
fn plan_start_m(h: &Holding) -> f64 {
    max(h.boughtM.0, max(h.deliveredM.map_or(f64::NEG_INFINITY, |v| v.0), h.renovatingUntilM.map_or(f64::NEG_INFINITY, |v| v.0)))
}
/// debt.ts seasonPlan (the plan's value)
fn season_plan(plan: StabView, age_m: f64) -> Option<StabView> {
    if !(age_m > PLAN_CREDIT_M) { return Some(plan); }
    let w = max(0.0, 1.0 - (age_m - PLAN_CREDIT_M) / PLAN_FADE_M);
    if w > 0.0 { Some(StabView { noi_yr: plan.noi_yr, value: plan.value * w }) } else { None }
}
/// debt.ts stabViewFor: the plan's stabilised income (proFormaNOIYr) and its value at the building's cap.
pub(crate) fn stab_view_for(rec: &ParcelRecord, e: &Econ, condition: &str, basis: f64, cond_idx: Option<f64>) -> Option<StabView> {
    let built = rec.class != AssetClass::Land && rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan();
    let tax = if built { basis * super::value::tax_rate(e) * super::value::tax_borne_share(rec) } else { 0.0 };
    let stab_noi = super::value::noi_yr(rec, e, condition, true, None) - tax;
    let stab_cap = super::value::cap_rate_for(rec, e, condition, cond_idx);
    if !(stab_cap > 0.0 && stab_noi > 0.0) { return None; }
    Some(StabView { noi_yr: stab_noi, value: (stab_noi / stab_cap) * 100.0 })
}
pub fn debt_collateral(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, h: &Holding, rec: &ParcelRecord) -> Collateral {
    let dirt = vacant_dirt(s, h, rec);
    let value = cr::live_holding_value(s, dv, rec, h);
    let month = s.month.0;
    let fresh = h.deliveredM.is_none_or(|d| d.0 < h.boughtM.0);
    let cost_cap = if fresh && month - h.boughtM.0 < REFI_SEASON_M && h.costBasis.0 > 0.0 { Some(h.costBasis.0) } else { None };
    let noi = match lots::resolve_rec(p, s, snap, &h.bbl) {
        None => 0.0,
        Some(r) if h.groundLeased == Some(true) => cr::owned_holding_noi_yr_from_rec(s, &r, h),
        Some(r) => holding::contract_noi_yr(&r, &s.econ, &HoldView::of(h), month),
    };
    let quote_class = if dirt { "land".to_string() } else if rec.class == AssetClass::Land { "office".to_string() } else { rec.class.as_str().to_string() };
    let hair = collateral_haircut(h, month, &s.econ, rec);
    let plan = if !dirt && h.groundLeased != Some(true) && rec.bldgArea.0 > 0.0 {
        stab_view_for(rec, &s.econ, h.condition.as_str(), value, h.condIdx.map(|v| v.0))
    } else { None };
    let stab = plan.and_then(|v| season_plan(v, month - plan_start_m(h)));
    Collateral { value, noi, vacant_dirt: dirt, quote_class, hair, stab, cost_cap }
}
/// debt.ts collateralFor
fn collateral_for(p: &Product, c: &Collateral) -> f64 {
    match c.cost_cap { Some(cap) if qt::loss_class_of(p) != "junior" => min(c.value, cap), _ => c.value }
}

/// debt.ts balloonLadder: the desk that renews, what it writes, and the fee
pub struct Ladder { pub fee: f64, pub product: Product, pub principal: f64, pub rate_pct: f64, pub guarantor: f64, pub coll: Collateral }
pub fn balloon_ladder(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, h: &Holding, rec: &ParcelRecord, balance: f64) -> Ladder {
    let coll = debt_collateral(s, dv, p, snap, h, rec);
    let guarantor = networth::net_worth(s, dv, p, snap);
    let cond = h.condition.as_str();
    let spec = rec.buildSpec.map(|v| v.0);
    let ids: &[&str] = if coll.vacant_dirt { &["land"] } else { &LADDER };
    let ladder: Vec<Product> = ids.iter().map(|id| qt::product_by_id(id).unwrap())
        .filter(|pr| pq::product_open(s, pr) && qt::window_open(s, pr) && pq::condition_ok(pr, Some(cond), spec)).collect();
    let klass = Some(coll.quote_class.as_str());
    let sized: Vec<(Product, f64, f64)> = ladder.iter().map(|pr| {
        let q = pq::quote(s, pr, collateral_for(pr, &coll), coll.noi, klass, coll.stab, Some(cond), Some(guarantor), Some(coll.value));
        let (pp, r) = (q.principal, q.rate_pct);
        (*pr, round(pp * coll.hair), r)
    }).collect();
    let mut pick: Option<(Product, f64, f64)> = None;
    for x in sized.iter().filter(|x| x.1 >= balance) { if pick.as_ref().is_none_or(|a| qt::spread_of(s, x.0.id, x.2) < qt::spread_of(s, a.0.id, a.2)) { pick = Some(*x); } }
    if pick.is_none() { for x in &sized { if pick.as_ref().is_none_or(|a| x.1 > a.1) { pick = Some(*x); } } }
    let (product, principal, rate_pct) = match pick {
        Some(x) => x,
        None => {
            let pr = qt::products().next().unwrap();
            let r = pq::quote(s, &pr, coll.value, coll.noi, klass, coll.stab, Some(cond), None, None).rate_pct;
            (pr, 0.0, r)
        }
    };
    let points = T::get(T::PRODUCT_POINTS, product.id).unwrap_or(0.0);
    let fee = round(balance * (REFI_FEE + points)) + if product.floating { rivaldebt::cap_premium_on(balance) } else { 0.0 };
    Ladder { fee, product, principal, rate_pct, guarantor, coll }
}

/// amortize.ts scheduledPayment
fn scheduled_payment(balance: f64, rate_pct: f64, io: bool, amort_years: f64) -> f64 {
    if io { (balance * rate_pct / 100.0 / 12.0).ceil() } else { round(qt::monthly_payment(balance, rate_pct, amort_years)) }
}
/// debt.ts playerOffers: every other desk's quote to the player on this building
#[allow(clippy::too_many_arguments)]
pub fn player_offers(s: &GameState, chosen: &Product, price: f64, noi_yr: f64, condition: Option<&str>, klass: Option<&str>, stab: Option<StabView>, guarantor: Option<f64>, spec: Option<f64>, appraisal: Option<f64>) -> Vec<Contest> {
    let land = !(noi_yr > 0.0);
    let mut out = Vec::new();
    for pr in qt::products() {
        if pr.lender == chosen.lender { continue; }
        if (qt::loss_class_of(&pr) == "land") != land { continue; }
        if !pq::product_open(s, &pr) || !qt::window_open(s, &pr) || !pq::condition_ok(&pr, condition, spec) { continue; }
        let q = pq::quote(s, &pr, price, noi_yr, klass, if pr.bridge { stab } else { None }, condition, guarantor, appraisal);
        let (pp, r) = (q.principal, q.rate_pct);
        if pp > 0.0 { out.push(Contest { lender: pr.lender, product: pr.id, rate_pct: r, principal: pp, room: None, over: qt::over_of(s, &pr, r, T::HOLD_YR) }); }
    }
    out
}
/// debt.ts originate: the note the player signs, at the coupon the other offers hold it to
#[allow(clippy::too_many_arguments)]
pub fn originate(s: &mut GameState, product: &Product, price: f64, noi_yr: f64, lev: f64, condition: Option<&str>, klass: Option<&str>, stab: Option<StabView>, guarantor: Option<f64>, spec: Option<f64>, appraisal: Option<f64>) -> Option<Loan> {
    if !pq::product_open(s, product) || !qt::window_open(s, product) || !pq::condition_ok(product, condition, spec) { return None; }
    let fq = pq::quote(s, product, price, noi_yr, klass, stab, condition, guarantor, appraisal);
    let (full_p, full_r) = (fq.principal, fq.rate_pct);
    let principal = round(full_p * max(0.0, min(1.0, lev)));
    if principal < 100_000.0 { return None; }
    let offers = player_offers(s, product, price, noi_yr, condition, klass, stab, guarantor, spec, appraisal);
    let won = Contest { lender: product.lender, product: product.id, rate_pct: full_r, principal, room: None, over: qt::over_of(s, &product, full_r, T::HOLD_YR) };
    let rate = qt::matched_rate(s, &won, &offers, principal, price, klass);
    let pmt = scheduled_payment(principal, rate, product.io_m > 0.0, product.amort_years);
    let month = s.month.0;
    let short = short_index_of(&s.econ);
    let cap_strike = if product.floating { Some(fixed(short + 1.0, 2)) } else { None };
    let (_, recourse, prepay, prepay_m, kicker) = *T::PRODUCT_TERMS.iter().find(|r| r.0 == product.id).unwrap();
    let loan = Loan {
        dflt: None, renewedM: None, origValue: Some(JsNum(round(price))), product: product.id.to_string(), floating: Some(product.floating),
        bench: if product.floating { Some(LoanBench::Short) } else { None },
        points: T::get(T::PRODUCT_POINTS, product.id).map(JsNum), recourse: Some(recourse),
        prepay: Some(serde_json::from_value(serde_json::Value::String(prepay.into())).expect("a prepay")),
        prepayUntilM: Some(JsNum(month + prepay_m)), kicker: if kicker < 0.0 { None } else { Some(JsNum(kicker)) }, extensions: None,
        principal: JsNum(principal), balance: JsNum(principal), ratePct: JsNum(rate),
        spread: JsNum(fixed(rate - if product.floating { short } else { s.econ.indexRate.0 }, 2)),
        ioUntilM: JsNum(month + product.io_m), amortYears: JsNum(product.amort_years), maturityM: JsNum(month + product.term_m), monthlyPmt: JsNum(pmt),
        capPremium: cap_strike.map(|_| JsNum(rivaldebt::cap_premium_on(principal))),
        minDSCR: JsNum(fixed(min(product.min_dscr, qt::required_dscr(s, product, condition)), 2)), maxLTV: JsNum(product.max_ltv),
        sweep: false, cleanQs: JsNum(0.0), dscrFail: None, breachMs: None, curedPaid: None, arrearsMs: None, originM: JsNum(month),
        holidayUntilM: None, leaseUpRoom: None, holder: None, holderFirmId: None,
        cap: cap_strike.map(|k| LoanCap { strike: JsNum(k), expiresM: JsNum(month + min(product.term_m, CAP_TERM_M)) }),
    };
    qt::note_competition(s, &Contest { lender: product.lender, product: product.id, rate_pct: rate, principal, room: None, over: qt::over_of(s, &product, rate, T::HOLD_YR) }, &offers, principal, price, klass);
    playerloans::bump_lender_rel(s, product.lender, 2.0);
    let r = rivaldebt::note_loan_closed(s, s.creditRec.clone(), product.term_m);
    s.creditRec = Some(r);
    Some(loan)
}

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
use super::liquid::{self, Purse};
use super::quote::{self as qt, Contest, Product, Reading};
use super::streetmonth::DeskViews;
use super::tables as T;
use super::{leasedesk, playerloans, ratecap, rivaldebt};

const REFI_SEASON_M: f64 = 6.0;
const PLAN_CREDIT_M: f64 = 36.0;
const PLAN_FADE_M: f64 = 24.0;
/// debt.ts REFI_FEE
const REFI_FEE: f64 = 0.01;
/// The smallest first mortgage any lender writes (actions/debt.rs refuses a smaller one in the same words).
pub(super) const MIN_NEW_LOAN: f64 = 100_000.0;
/// ... and the least this lender writes (quote.rs loan_min).
pub fn least_loan(s: &GameState, p: &Product) -> f64 { max(MIN_NEW_LOAN, qt::loan_min(s, p)) }

fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }

/// value.ts concentration: the largest tenant's share of the roll
fn concentration(tenants: &[Tenant]) -> f64 {
    let (mut top, mut total) = (0.0, 0.0);
    for t in tenants { let a = t.rentPsf.0 * t.sf.0; total += a; if a > top { top = a; } }
    if total > 0.0 { top / total } else { 0.0 }
}
/// leasing.ts walt
pub(crate) fn walt(h: &Holding, q: f64) -> f64 { walt_of(&h.tenants, q) }
fn walt_of(tenants: &[Tenant], q: f64) -> f64 {
    let tot = tenants.iter().fold(0.0, |a, t| a + t.sf.0);
    if tot == 0.0 || tot.is_nan() { return 0.0; }
    tenants.iter().fold(0.0, |a, t| a + ((t.endM.0 - q) / 12.0) * t.sf.0) / tot
}
/// value.ts industryConcentration: (the top trade's share, the stressed share, the top trade)
fn industry_concentration(tenants: &[Tenant], e: &Econ) -> (f64, f64, Option<String>) {
    let mut total = 0.0;
    let mut by: Vec<(&str, f64)> = Vec::new();
    for t in tenants {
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
pub fn collateral_haircut(h: &Holding, month: f64, e: &Econ, rec: &ParcelRecord) -> f64 { collateral_haircut_why(&h.tenants, month, e, rec).0 }
/// debt.ts collateralHaircut: (mult, why), on the rent roll of a building held or being bought
pub fn collateral_haircut_why(tenants: &[Tenant], month: f64, e: &Econ, rec: &ParcelRecord) -> (f64, Option<String>) { roll_haircut(tenants, leased_share(rec), month, e) }
/// WHAT A LENDER READS OF A BUILDING BEFORE IT LENDS, the same whoever borrows on it and whatever its seller has shown you:
/// its condition, whether it is of the cheapest construction, and its leases, which take a little off the loan where one
/// tenant pays most of the rent, many are about to end or a trade is shrinking. The leases were read on your loans alone, and
/// on 307 of 390 buildings for sale a firm was lent more than you.
pub fn read_of(s: &GameState, rec: &ParcelRecord, condition: Option<&'static str>) -> Reading<'static> {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return condition.into(); }
    Reading { condition, cheap: cheap(rec), kept: leases_read(s, rec).0 }
}
/// The share of its loan a lender keeps lending on a building's leases, and why less than all.
pub fn leases_read(s: &GameState, rec: &ParcelRecord) -> (f64, Option<String>) {
    let tenants = match s.holdings.get(&rec.bbl) {
        Some(h) => &h.tenants[..],
        None => s.econ.streetRolls.as_ref().and_then(|m| m.get(&rec.bbl)).map_or(&[][..], |x| &x.t),
    };
    if tenants.is_empty() { (1.0, None) } else { collateral_haircut_why(tenants, s.month.0, &s.econ, rec) }
}
/// ... of a building being bought, in the condition its deed conveys it in.
pub fn read_bought(s: &GameState, rec: &ParcelRecord) -> Reading<'static> {
    read_of(s, rec, Some(s.holdings.get(&rec.bbl).map_or_else(|| super::buy::conveyed_grade(s, rec, &rec.bbl), |h| h.condition.as_str())))
}
/// Of the cheapest construction, whatever its age.
pub fn cheap(rec: &ParcelRecord) -> bool { rec.buildSpec.is_some_and(|v| pq::build_tier(v.0) == "value") }
/// The share of a building that is let to businesses.
pub(super) fn leased_share(rec: &ParcelRecord) -> f64 { if rec.bldgArea.0 > 0.0 { max(0.0, min(1.0, lots::commercial_share(rec))) } else { 1.0 } }
/// ... on any roll, one building's or several (poolquote.rs), `comm_sf` the share of the space on it.
pub(super) fn roll_haircut(tenants: &[Tenant], comm_sf: f64, month: f64, e: &Econ) -> (f64, Option<String>) {
    if tenants.is_empty() { return (1.0, None); }
    if comm_sf <= 0.02 { return (1.0, None); }
    let conc = concentration(tenants);
    let w = walt_of(tenants, month);
    let (mut sf_tot, mut w_credit, mut roll_sf) = (0.0, 0.0, 0.0);
    for t in tenants {
        sf_tot += t.sf.0;
        w_credit += t.credit.0 * t.sf.0;
        if t.endM.0 - month <= 24.0 { roll_sf += t.sf.0; }
    }
    let credit = if truthy(sf_tot) { w_credit / sf_tot } else { 0.0 };
    let roll_share = if truthy(sf_tot) { roll_sf / sf_tot } else { 0.0 };
    let conc_hit = max(0.0, conc - 0.35) / 0.65 * if credit >= 1.6 && w >= 8.0 { 0.0 } else if credit >= 1.6 || w >= 5.0 { 0.05 } else { 0.10 };
    let roll_hit = max(0.0, roll_share - 0.5) / 0.5 * 0.10;
    let (share, stressed, sector) = industry_concentration(tenants, e);
    let ind_hit = (if tenants.len() >= 4 { max(0.0, share - 0.5) / 0.5 * 0.06 } else { 0.0 }) + stressed * 0.15;
    let mult = max(0.75, 1.0 - comm_sf * (conc_hit + roll_hit + ind_hit));
    let pc = |x: f64| crate::fmt::to_fixed(x * 100.0, 0);
    // the shares are of the commercial tenants alone, and `conc` is of their rent: a building with apartments says so
    let (rent, space) = if comm_sf < 1.0 { ("commercial rent", "leased commercial space") } else { ("rent", "leased space") };
    let why = if mult >= 0.995 { None }
        else if let (true, Some(sec)) = (ind_hit > 0.05, sector.as_deref()) {
            let label = T::INDUSTRY_LABEL.iter().find(|x| x.0 == sec).map_or("", |x| x.1).to_lowercase();
            Some(format!("{}% of the {rent} comes from {label} tenants{}", pc(share), if stressed > 0.25 { ", and that industry is shrinking" } else { "" }))
        }
        else if conc_hit > 0.03 && roll_hit > 0.03 { Some(format!("one tenant pays {}% of the {rent} and {}% of the {space} expires within 2 years", pc(conc), pc(roll_share))) }
        else if conc_hit > 0.03 { Some(format!("one tenant pays {}% of the {rent}", pc(conc))) }
        else if roll_hit > 0.03 { Some(format!("{}% of the {space} expires within 2 years", pc(roll_share))) }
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
/// On leased land it is the owner's own part of both: the ground rent is paid first (`ground`, appraise::ground_on).
pub(crate) fn stab_view_for(rec: &ParcelRecord, e: &Econ, condition: &str, basis: f64, cond_idx: Option<f64>, ground: super::appraise::Ground) -> Option<StabView> {
    let built = rec.class != AssetClass::Land && rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan();
    let tax = if built { (basis + ground.pv) * super::value::tax_rate(e) * super::value::tax_borne_share(rec) } else { 0.0 };
    let stab_noi = super::value::noi_yr(rec, e, condition, true, None) - tax;
    let stab_cap = super::value::cap_rate_for(rec, e, condition, cond_idx);
    if !(stab_cap > 0.0 && stab_noi > 0.0) { return None; }
    let (noi_yr, value) = (stab_noi - ground.rent, (stab_noi / stab_cap) * 100.0 - ground.pv);
    if !(noi_yr > 0.0 && value > 0.0) { return None; }
    Some(StabView { noi_yr, value })
}
pub fn debt_collateral(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, h: &Holding, rec: &ParcelRecord) -> Collateral {
    let dirt = vacant_dirt(s, h, rec);
    let mut value = cr::live_holding_value(s, dv, rec, h);
    if dirt {
        let st: &GameState = s;
        let (mk, sn) = (super::land::market_kept(&st.econ), std::cell::RefCell::new(lots::TownSnap::new(st, p)));
        value = super::bidround::lent_on(st, &super::value::LandPx::new(&st.econ, mk.as_deref()), &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), rec, value);
    }
    let month = s.month.0;
    let fresh = h.deliveredM.is_none_or(|d| d.0 < h.boughtM.0);
    let cost_cap = if fresh && month - h.boughtM.0 < REFI_SEASON_M && cr::cost_paid(h) > 0.0 { Some(cr::cost_paid(h)) } else { None };
    let noi = match lots::resolve_rec(p, s, snap, &h.bbl) {
        None => 0.0,
        Some(r) if h.groundLeased == Some(true) => cr::owned_holding_noi_yr_from_rec(s, &r, h),
        Some(r) => holding::contract_noi_yr(&r, &s.econ, &HoldView::of(h), month),
    };
    let quote_class = if dirt { "land".to_string() } else if rec.class == AssetClass::Land { "office".to_string() } else { rec.class.as_str().to_string() };
    let hair = collateral_haircut(h, month, &s.econ, rec);
    let plan = if !dirt && h.groundLeased != Some(true) && rec.bldgArea.0 > 0.0 {
        stab_view_for(rec, &s.econ, h.condition.as_str(), value, h.condIdx.map(|v| v.0), super::appraise::ground_on(s, rec))
    } else { None };
    let stab = plan.and_then(|v| season_plan(v, month - plan_start_m(h)));
    Collateral { value, noi, vacant_dirt: dirt, quote_class, hair, stab, cost_cap }
}
/// debt.ts collateralFor
fn collateral_for(p: &Product, c: &Collateral) -> f64 {
    match c.cost_cap { Some(cap) if qt::loss_class_of(p) != "junior" => min(c.value, cap), _ => c.value }
}

/// Does the coupon follow a benchmark?
pub fn floats(l: &Loan) -> bool { l.floating.unwrap_or(l.product == "float") }
/// A coupon beside a fixed one: a floating rate is its spread over its own benchmark, carried on the long rate that
/// fixed loans are priced on. Today's floating coupon is under or over a fixed one with the short rate, and that
/// says nothing about which loan is dearer.
pub fn as_fixed(e: &Econ, floating: bool, rate_pct: f64) -> f64 {
    if floating { rate_pct - short_index_of(e) + e.indexRate.0 } else { rate_pct }
}
/// The player's standing limit on a renewal (debtPolicy.rollMaxJumpBp), where the loan on offer is over it: (what the
/// rate rises by, the limit), in basis points. Both rates as `as_fixed` puts them.
pub fn over_limit(s: &GameState, was: f64, now: f64) -> Option<(f64, f64)> {
    let limit = s.debtPolicy.as_ref()?.rollMaxJumpBp?.0;
    let jump = round((now - was) * 100.0);
    if jump > limit { Some((jump, limit)) } else { None }
}
/// ... for a building's loan and the new one its ladder picks. A cap on a floating loan ends with it.
pub fn over_roll_limit(s: &GameState, old: &Loan, lad: &Ladder) -> Option<(f64, f64)> {
    if lad.principal <= 0.0 { return None; }
    let was = if floats(old) { s.econ.indexRate.0 + old.spread.0 } else { old.ratePct.0 };
    over_limit(s, was, as_fixed(&s.econ, lad.product.floating, lad.rate_pct))
}
/// "Alden Savings & Trust at 7.90%, 2.10 points more than this loan"
pub fn offer_words(old: &Loan, lad: &Ladder, jump: f64) -> String {
    let (fx, mixed) = (crate::fmt::to_fixed, lad.product.floating != floats(old));
    format!("{} at {}%{}, {} points above the current rate{}", lad.product.lender, fx(lad.rate_pct, 2), if lad.product.floating { " floating" } else { "" },
        fx(jump / 100.0, 2), if mixed { " on a fixed-rate basis" } else { "" })
}

/// debt.ts balloonLadder: the desk that renews, what it writes (nothing under the smallest loan written), at the rate
/// the player would sign, and what that loan costs: nothing where there is none. `write`: the loan it would write for what is
/// owed: that, or the least it writes at all where that is more and nobody writes so small a one. The rest is the owner's in
/// cash. It read as no loan, so $1.46M owed with $2.1M and $3.3M on offer took $868K of the owner's cash to renew.
pub struct Ladder { pub write: f64, pub fee: f64, pub product: Product, pub principal: f64, pub rate_pct: f64, pub guarantor: f64, pub coll: Collateral, pub read: Reading<'static>, pub purse: Purse }
pub fn balloon_ladder(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, h: &Holding, rec: &ParcelRecord, balance: f64) -> Ladder {
    let coll = debt_collateral(s, dv, p, snap, h, rec);
    ladder_on(s, dv, p, snap, h, rec, balance, coll)
}
/// The same on a building read as earning and worth so much (creditreads.rs: what a renewal would take if either fell).
#[allow(clippy::too_many_arguments)]
pub fn ladder_on(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, h: &Holding, rec: &ParcelRecord, balance: f64, coll: Collateral) -> Ladder {
    let guarantor = networth::net_worth(s, dv, p, snap);
    let read = Reading { condition: Some(h.condition.as_str()), cheap: cheap(rec), kept: coll.hair };
    // what the closing leaves you, for the lender that asks: this loan pays off the old one and what closing costs
    let purse = Purse { held: cr::fundable_on(s, dv, p, snap, true, &h.bbl), uses: liquid::payoff(balance), loan: balance };
    let ids: &[&str] = if coll.vacant_dirt { &qt::LAND_SHEETS } else { &qt::INCOME_SHEETS };
    let ladder: Vec<Product> = ids.iter().map(|id| qt::product_by_id(id).unwrap())
        .filter(|pr| pq::product_open(s, pr) && qt::window_open(s, pr) && read.taken(pr)).collect();
    let klass = Some(coll.quote_class.as_str());
    let owed = super::playerloans::owed_on(s, h);
    let old = owed.as_ref().map(|o| (o.0.as_str(), o.1, o.2));
    // (the sheet, what it writes, its rate, what the loan you need costs a year over its benchmark, all in: as every offer is weighed)
    let sized: Vec<(Product, f64, f64, f64)> = ladder.iter().map(|pr| {
        let q = pq::quote_over(s, pr, collateral_for(pr, &coll), coll.noi, klass, coll.stab, read.condition, Some(guarantor), Some(coll.value), old);
        let r = q.rate_pct;
        let pp = liquid::writes(&s.econ, pr, round(q.principal * coll.hair), r, Some(Purse { loan: max(balance, least_loan(s, pr)), ..purse })).0;
        (*pr, pp, r, qt::spread_of(s, pr.id, r) + qt::over_usual(s, pr, r, min(balance, pp), coll.value, klass).all())
    }).filter(|x| x.1 >= least_loan(s, &x.0)).collect();
    let mut pick: Option<(Product, f64, f64, f64)> = None;
    for x in sized.iter().filter(|x| x.1 >= balance && balance >= least_loan(s, &x.0)) { if pick.as_ref().is_none_or(|a| x.3 < a.3) { pick = Some(*x); } }
    // (a fund's loans have a limit of their own, so its buildings borrow no more than they owe)
    if pick.is_none() && super::credit::fund_side(s, &h.bbl).is_none() { for x in sized.iter().filter(|x| x.1 >= balance) { if pick.as_ref().is_none_or(|a| x.3 < a.3) { pick = Some(*x); } } }
    if pick.is_none() { for x in sized.iter().filter(|x| x.1 < balance) { if pick.as_ref().is_none_or(|a| x.1 > a.1) { pick = Some(*x); } } }
    let Some((product, principal, sheet_pct, _)) = pick else {
        let pr = qt::products().next().unwrap();
        let rate_pct = pq::quote(s, &pr, coll.value, coll.noi, klass, coll.stab, read.condition, None, None).rate_pct;
        return Ladder { write: 0.0, fee: 0.0, product: pr, principal: 0.0, rate_pct, guarantor, coll, read, purse };
    };
    let rate_pct = terms(s, &product, coll.value, coll.noi, 1.0, read, klass, coll.stab, Some(guarantor), Some(purse), None, old).map_or(sheet_pct, |t| t.1);
    let points = T::get(T::PRODUCT_POINTS, product.id).unwrap_or(0.0);
    // as the refinance card costs a loan (refi.rs refi_cost): the points and the cap on what is written
    let write = min(principal, max(balance, least_loan(s, &product)));
    let fee = round(write * (REFI_FEE + points)) + ratecap::on_new(&s.econ, &product, write);
    Ladder { write, fee, product, principal, rate_pct, guarantor, coll, read, purse }
}

/// amortize.ts scheduledPayment
fn scheduled_payment(balance: f64, rate_pct: f64, io: bool, amort_years: f64) -> f64 {
    if io { (balance * rate_pct / 100.0 / 12.0).ceil() } else { round(qt::monthly_payment(balance, rate_pct, amort_years)) }
}
/// debt.ts playerOffers: every other desk's quote to the player on this building (`old`: the loan it pays off, as
/// playerquote.rs quote_over has it), less what the leases take off it and as far as your cash after closing goes (`purse`),
/// each weighed for the `amount` you borrow
#[allow(clippy::too_many_arguments)]
pub fn player_offers(s: &GameState, chosen: &Product, price: f64, noi_yr: f64, read: Reading, klass: Option<&str>, stab: Option<StabView>, guarantor: Option<f64>, purse: Option<Purse>, appraisal: Option<f64>, old: Option<super::rivaldebt::PaidOff>, amount: f64) -> Vec<Contest> {
    let land = !(noi_yr > 0.0);
    let mut out = Vec::new();
    for pr in qt::products() {
        if pr.lender == chosen.lender { continue; }
        if (qt::loss_class_of(&pr) == "land") != land { continue; }
        if !pq::product_open(s, &pr) || !qt::window_open(s, &pr) || !read.taken(&pr) { continue; }
        let q = pq::quote_over(s, &pr, price, noi_yr, klass, if pr.bridge { stab } else { None }, read.condition, guarantor, appraisal, old);
        let r = q.rate_pct;
        let pp = liquid::writes(&s.econ, &pr, round(q.principal * read.kept), r, purse).0;
        if pp > 0.0 { out.push(Contest { lender: pr.lender, product: pr.id, rate_pct: r, principal: pp, room: None, over: qt::over_usual(s, &pr, r, min(amount, pp), price, klass).all() }); }
    }
    out
}
/// What the player signs on a sheet: (the principal, the coupon the other offers hold it to, those offers)
#[allow(clippy::too_many_arguments)]
fn terms(s: &GameState, product: &Product, price: f64, noi_yr: f64, lev: f64, read: Reading, klass: Option<&str>, stab: Option<StabView>, guarantor: Option<f64>, purse: Option<Purse>, appraisal: Option<f64>, old: Option<super::rivaldebt::PaidOff>) -> Option<(f64, f64, Vec<Contest>)> {
    if !pq::product_open(s, product) || !qt::window_open(s, product) || !read.taken(product) { return None; }
    let fq = pq::quote_over(s, product, price, noi_yr, klass, stab, read.condition, guarantor, appraisal, old);
    let (full_p, full_r) = (fq.principal * read.kept, fq.rate_pct);
    let principal = round(full_p * max(0.0, min(1.0, lev)));
    if principal < least_loan(s, product) { return None; }
    let offers = player_offers(s, product, price, noi_yr, read, klass, stab, guarantor, purse, appraisal, old, principal);
    let won = Contest { lender: product.lender, product: product.id, rate_pct: full_r, principal, room: None, over: qt::over_usual(s, product, full_r, principal, price, klass).all() };
    let rate = qt::matched_rate(s, &won, &offers, principal, price, klass);
    Some((principal, rate, offers))
}
/// The coverage a loan of `principal` must keep and the months between its tests (playerloans::coverage_test), its
/// coverage at closing read on the payment that also repays principal, where the loan has one.
pub fn coverage_kept(s: &GameState, product: &Product, condition: Option<&str>, principal: f64, rate: f64, noi_yr: f64) -> (f64, Option<JsNum>) {
    let pmt = scheduled_payment(principal, rate, product.io_m >= product.term_m, product.amort_years);
    playerloans::coverage_test(s, product, min(product.min_dscr, qt::required_dscr(s, product, condition)), noi_yr / max(1.0, pmt * 12.0))
}
/// debt.ts originate: the note the player signs, at the coupon the other offers hold it to
#[allow(clippy::too_many_arguments)]
pub fn originate(s: &mut GameState, product: &Product, price: f64, noi_yr: f64, lev: f64, read: Reading, klass: Option<&str>, stab: Option<StabView>, guarantor: Option<f64>, purse: Option<Purse>, appraisal: Option<f64>, old: Option<super::rivaldebt::PaidOff>) -> Option<Loan> {
    let (principal, rate, offers) = terms(s, product, price, noi_yr, lev, read, klass, stab, guarantor, purse, appraisal, old)?;
    Some(write_note(s, product, price, noi_yr, read.condition, klass, principal, rate, &offers))
}
/// The rate cap a floating loan's lender has its borrower buy at the closing: a point over the short rate, for three years.
pub(super) fn cap_at_closing(s: &GameState, term_m: f64) -> LoanCap { ratecap::bought(s, s.month.0 + term_m) }
/// The note itself, on terms already quoted: nothing is weighed again, so what was quoted is what is signed. `offers`: the
/// other lenders' quotes the rate was held to.
#[allow(clippy::too_many_arguments)]
pub fn write_note(s: &mut GameState, product: &Product, price: f64, noi_yr: f64, condition: Option<&str>, klass: Option<&str>, principal: f64, rate: f64, offers: &[Contest]) -> Loan {
    let pmt = scheduled_payment(principal, rate, product.io_m > 0.0, product.amort_years);
    let month = s.month.0;
    let short = short_index_of(&s.econ);
    let cap = if product.floating { Some(cap_at_closing(s, product.term_m)) } else { None };
    let (_, recourse, prepay, prepay_m, kicker) = *T::PRODUCT_TERMS.iter().find(|r| r.0 == product.id).unwrap();
    let (keeps, test_m) = coverage_kept(s, product, condition, principal, rate, noi_yr);
    let loan = Loan {
        dflt: None, renewedM: None, origValue: Some(JsNum(round(price))), product: product.id.to_string(), floating: Some(product.floating),
        bench: if product.floating { Some(LoanBench::Short) } else { None },
        points: T::get(T::PRODUCT_POINTS, product.id).map(JsNum), recourse: Some(recourse),
        prepay: Some(serde_json::from_value(serde_json::Value::String(prepay.into())).expect("a prepay")),
        prepayUntilM: Some(JsNum(month + prepay_m)), kicker: if kicker < 0.0 { None } else { Some(JsNum(kicker)) }, extensions: None,
        principal: JsNum(principal), balance: JsNum(principal), ratePct: JsNum(rate),
        spread: JsNum(fixed(rate - if product.floating { short } else { s.econ.indexRate.0 }, 2)),
        ioUntilM: JsNum(month + product.io_m), amortYears: JsNum(product.amort_years), maturityM: JsNum(month + product.term_m), monthlyPmt: JsNum(pmt),
        capPremium: cap.as_ref().map(|_| JsNum(ratecap::on_new(&s.econ, product, principal))),
        minDSCR: JsNum(keeps), maxLTV: JsNum(product.max_ltv),
        sweep: false, cleanQs: JsNum(0.0), dscrFail: None, testM: test_m, breachMs: None, curedPaid: None, arrearsMs: None, pastDue: None, fileDue: None, originM: JsNum(month),
        trap: if playerloans::is_trap(s, product) { Some(true) } else { None }, holidayUntilM: None, leaseUpRoom: None, holder: None, holderFirmId: None, share: None,
        cap,
    };
    qt::note_competition(s, &Contest { lender: product.lender, product: product.id, rate_pct: rate, principal, room: None, over: qt::over_usual(s, product, rate, principal, price, klass).all() }, offers, principal, price, klass);
    let r = rivaldebt::note_loan_closed(s, s.creditRec.clone(), product.term_m);
    s.creditRec = Some(r);
    loan
}

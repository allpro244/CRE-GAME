//! What every lender offers on several of the player's buildings at once, crossed: each of them secures the whole loan.
//! There is no second rule book here. The pool is read building by building as a refinance reads one (balloon.rs
//! `debt_collateral`), sized and priced through the same function as a loan on one building (playerquote.rs `quote_on`),
//! and its rate is held to the other lenders' offers in the same way (quote.rs `matched_at`). What pooling changes is what
//! it changes in life: strong buildings carry weak ones, small ones reach a lender's least loan together, one tenant is
//! less of the whole, and what goes wrong at one building alone does not happen to the rest (quote.rs `shared_vol`).
use crate::fmath::pow;
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::JsMap;
use super::balloon;
use super::facility::{pool_due, stack_payoff, FACILITY_MIN_ASSETS};
use super::lots::{self, TownSnap};
use super::playerquote::{self as pq, Backing, Kind};
use super::quote::{self as qt, Contest, Product};
use super::streetmonth::DeskViews;
use super::tables as T;

/// The loans written on several buildings: every first mortgage on income but the debt fund's, which lends on a plan for one.
const POOL_SHEETS: [&str; 11] = ["harbor", "savings", "savings25", "pelican", "ashford", "bowline", "conduit", "harborFloat", "savingsFloat", "agencyArm", "agencyFixed"];

/// One building behind the loan, as a lender reads it: what it lends on (the value, or the cost in the first months), the
/// value, and the income under lease.
struct Deed { address: String, klass: String, condition: &'static str, spec: Option<f64>, lend: f64, worth: f64, noi: f64 }
/// The buildings together.
pub struct Pool { deeds: Vec<Deed>, lend: f64, pub value: f64, pub noi: f64, hair: f64, hair_why: Option<String>, spread: f64, kinds: Vec<(String, &'static str, f64)> }

/// The pool as its page describes it: (value, income under lease, how many kinds, the spread of the value over the buildings,
/// in words).
#[derive(Clone, Default)]
pub struct PoolQ { pub hhi_value: f64, pub classes: usize, pub value: f64, pub noi: f64, pub why: String }

impl Pool {
    pub fn read(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbls: &[String]) -> Pool {
        let mut deeds: Vec<Deed> = Vec::new();
        let (mut tenants, mut area, mut comm): (Vec<Tenant>, f64, f64) = (Vec::new(), 0.0, 0.0);
        for b in bbls {
            let Some(h) = s.holdings.get(b).cloned() else { continue };
            let Some(rec) = lots::resolve_rec(p, s, snap, b) else { continue };
            let c = balloon::debt_collateral(s, dv, p, snap, &h, &rec);
            if !(c.value > 0.0) { continue; }
            let sf = max(1.0, rec.bldgArea.0);
            area += sf;
            comm += sf * balloon::leased_share(&rec);
            tenants.extend(h.tenants.iter().cloned());
            deeds.push(Deed { address: rec.address.clone(), klass: c.quote_class, condition: h.condition.as_str(), spec: rec.buildSpec.map(|v| v.0),
                lend: c.cost_cap.map_or(c.value, |k| min(k, c.value)), worth: c.value, noi: c.noi });
        }
        let sum = |f: &dyn Fn(&Deed) -> f64| deeds.iter().fold(0.0, |a, d| a + f(d));
        let (lend, value, noi) = (sum(&|d| d.lend), sum(&|d| d.worth), sum(&|d| d.noi));
        let mut kinds: Vec<(String, &'static str, f64)> = Vec::new();
        for d in &deeds {
            let w = if lend > 0.0 { d.lend / lend } else { 0.0 };
            match kinds.iter_mut().find(|k| k.0 == d.klass && k.1 == d.condition) { Some(k) => k.2 += w, None => kinds.push((d.klass.clone(), d.condition, w)) }
        }
        let spread = if lend > 0.0 { sum(&|d| pow(d.lend / lend, 2.0)) } else { 1.0 };
        // (one roll: a tenant that is all of one building is a part of ten)
        let (hair, hair_why) = balloon::roll_haircut(&tenants, if area > 0.0 { comm / area } else { 1.0 }, s.month.0, &s.econ);
        Pool { deeds, lend, value, noi, hair, hair_why, spread, kinds }
    }
    fn quality(&self) -> PoolQ {
        let n = self.deeds.len();
        let mut classes: Vec<&str> = self.kinds.iter().map(|k| k.0.as_str()).collect();
        classes.sort_unstable();
        classes.dedup();
        let top = self.deeds.iter().fold(0.0, |a, d| max(a, d.worth)) / max(1.0, self.value);
        let why = if n == 0 { "nothing to pledge".into() }
            else if top > 0.45 && n > 1 { format!("one building is {}% of the total value", crate::fmt::to_fixed(top * 100.0, 0)) }
            else if classes.len() == 1 { format!("the buildings are all {}", pq::kind_word(classes[0])) }
            else { format!("{n} buildings of {} types", classes.len()) };
        PoolQ { hhi_value: self.spread, classes: classes.len(), value: self.value, noi: self.noi, why }
    }
}

/// One lender's offer on the pool. `base`: the most it writes; `min_dscr`: the coverage the loan must keep (0: it is not
/// tested), `test_m` the months between tests; `need`: the coverage it was sized to. `over`: what it costs a year besides
/// its coupon, in points.
#[derive(Clone)]
pub struct FQuote { pub lender: &'static str, pub label: &'static str, pub product_id: &'static str, pub rate_pct: f64, pub base: f64, pub floating: bool, /** the share of it a rate cap costs */ pub hedge: f64, pub spread: f64, /** what it costs a year besides its rate */ pub over: qt::Over,
    pub recourse: bool, pub need: f64, pub min_dscr: f64, pub test_m: Option<f64>, pub trap: bool, pub max_ltv: f64, pub ltv_tested: bool,
    pub amort_years: f64, pub term_m: f64, pub io_m: f64, pub points: f64, pub prepay: &'static str, pub prepay_m: f64,
    pub binding: &'static str, pub payoff: f64, pub penalties: f64, pub fees: f64, pub net_to_you: f64, pub available: bool, pub why: Option<String>, pub quality: PoolQ, pub noi: f64 }
impl FQuote {
    /// The part of the loan its closing costs.
    pub fn fee_share(&self) -> f64 { T::REFI_FEE + self.points + self.hedge }
    /// The smallest loan this lender writes.
    pub fn least(&self, s: &GameState) -> f64 { qt::product_by_id(self.product_id).map_or(0.0, |pr| balloon::least_loan(s, &pr)) }
    /// What closing a loan of `draw` costs: the 1% of a refinance, the lender's points, and a floating loan's rate cap.
    pub fn closing_fees(&self, draw: f64) -> f64 {
        round(draw * T::REFI_FEE) + round(draw * self.points) + round(draw * self.hedge)
    }
    /// The coverage a loan of `draw` must keep, and the months between its tests, as on one building (balloon.rs
    /// `coverage_kept`): read on the payment that also repays principal, where the loan has one.
    pub fn covenant(&self, s: &GameState, draw: f64) -> (f64, Option<crate::state::JsNum>) {
        let Some(pr) = qt::product_by_id(self.product_id) else { return (self.min_dscr, None) };
        let pmt = super::facility::facility_pmt(draw, self.rate_pct, if self.io_m >= self.term_m { self.io_m } else { 0.0 }, self.amort_years);
        super::playerloans::coverage_test(s, &pr, min(pr.min_dscr, self.need), self.noi / max(1.0, pmt * 12.0))
    }
}

/// The coverage a pool's loan of `draw` would have to keep at this lender: `need` is what it was sized to. 0 where it tests none.
pub fn covenant_at(s: &GameState, product: &str, need: f64, draw: f64, rate: f64, amort: f64, noi: f64) -> f64 {
    let Some(pr) = qt::product_by_id(product) else { return 0.0 };
    let pmt = super::facility::facility_pmt(draw, rate, if pr.io_m >= pr.term_m { pr.io_m } else { 0.0 }, amort);
    super::playerloans::coverage_test(s, &pr, min(pr.min_dscr, need), noi / max(1.0, pmt * 12.0)).0
}
pub fn duplicate_collateral(bbls: &[String]) -> bool {
    let mut seen = std::collections::HashSet::new();
    bbls.iter().any(|b| !seen.insert(b))
}

/// Every lender's offer on these buildings, the one that leaves you the most first.
pub fn facility_quotes(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbls: &[String]) -> Vec<FQuote> {
    if duplicate_collateral(bbls) { return Vec::new(); }
    let pool = Pool::read(s, dv, p, snap, bbls);
    let guarantor = super::networth::net_worth(s, dv, p, snap);
    let month = s.month.0;
    // what it pays off, and what each lender gets back of it
    let (mut payoff, mut penalties, mut owed): (f64, f64, Vec<(String, f64)>) = (0.0, 0.0, Vec::new());
    for h in bbls.iter().filter_map(|b| s.holdings.get(b)) {
        let (bal, pen) = stack_payoff(h, month, &s.econ);
        payoff += bal;
        penalties += pen;
        owed.extend(super::playerloans::owed_on(s, h).map(|o| (o.0, o.1)));
    }
    if let Some(f) = &s.facility {
        let (bal, pen) = pool_due(f, month, &s.econ);
        payoff += bal;
        penalties += pen;
        owed.push((f.lender.clone(), f.balance.0));
    }
    let kinds: Vec<Kind> = pool.kinds.iter().map(|k| Kind { klass: Some(k.0.as_str()), condition: Some(k.1), w: k.2 }).collect();
    let of = Backing { kinds: &kinds, spread: pool.spread, parts: false };
    let quality = pool.quality();
    let s: &GameState = s;
    let quotes: Vec<(Product, pq::PlayerQuote, f64, Option<String>)> = POOL_SHEETS.iter().filter_map(|id| qt::product_by_id(id)).map(|pr| {
        let back = owed.iter().filter(|o| o.0 == pr.lender).fold(0.0, |a, o| a + o.1);
        let q = pq::quote_on(s, &pr, pool.lend, pool.noi, &of, None, Some(guarantor), Some(pool.value), Some((pr.lender, back, back)));
        let base = round(q.principal * pool.hair).floor();
        let base = if base >= balloon::least_loan(s, &pr) { base } else { 0.0 };
        let why = no_offer(s, &pr, &pool, &q, base);
        (pr, q, base, why)
    }).collect();
    let shares: Vec<(Option<&str>, f64)> = kinds.iter().map(|k| (k.klass, k.w)).collect();
    let costs = |pr: &Product, rate_pct: f64, base: f64| qt::over_of(s, pr, rate_pct, &qt::Keeper::usual(&s.econ), if pool.lend > 0.0 { qt::shared_guarantee(s, pr, base / pool.lend, &shares, pool.spread) } else { 0.0 });
    let contests: Vec<Contest> = quotes.iter().filter(|x| x.3.is_none())
        .map(|(pr, q, base, _)| Contest { lender: pr.lender, product: pr.id, rate_pct: q.rate_pct, principal: *base, room: None, over: costs(pr, q.rate_pct, *base).all() }).collect();
    let mut out: Vec<FQuote> = quotes.into_iter().map(|(pr, q, base, why)| {
        let available = why.is_none();
        let rate_pct = if !available { q.rate_pct } else {
            let won = contests.iter().find(|c| c.product == pr.id).cloned().unwrap();
            let others: Vec<Contest> = contests.iter().filter(|c| c.lender != pr.lender).cloned().collect();
            qt::matched_at(s, &won, &others, base, |p| qt::shared_el(s, p, max(0.05, min(1.0, base / pool.lend)), &shares, pool.spread))
        };
        let (_, recourse, prepay, prepay_m, _) = *T::PRODUCT_TERMS.iter().find(|r| r.0 == pr.id).unwrap();
        let bench = if pr.floating { super::pricing::short_index_of(&s.econ) } else { s.econ.indexRate.0 };
        let mut f = FQuote { lender: pr.lender, label: T::PRODUCT_FULL_LABELS.iter().find(|x| x.0 == pr.id).map_or("", |x| x.1), product_id: pr.id,
            rate_pct, base, floating: pr.floating, hedge: super::ratecap::hedge(&s.econ, &pr), spread: fixed(rate_pct - bench, 2), over: costs(&pr, rate_pct, base),
            recourse, need: of.mix(|k| qt::required_dscr(s, &pr, k.condition)), min_dscr: 0.0, test_m: None, trap: super::playerloans::is_trap(s, &pr),
            max_ltv: pr.max_ltv, ltv_tested: super::playerloans::product_row(pr.id).1,
            amort_years: pr.amort_years, term_m: pr.term_m, io_m: pr.io_m, points: T::get(T::PRODUCT_POINTS, pr.id).unwrap_or(0.0), prepay, prepay_m,
            binding: super::bestloan::binding_word(&q), payoff, penalties, fees: 0.0, net_to_you: 0.0, available, why, quality: quality.clone(), noi: pool.noi };
        let (keeps, test_m) = f.covenant(s, base);
        f.min_dscr = keeps;
        f.test_m = test_m.map(|m| m.0);
        f.fees = f.closing_fees(base);
        f.net_to_you = base - payoff - penalties - f.fees;
        f
    }).collect();
    super::firmops::js_sort_by(&mut out, |a, b| b.net_to_you - a.net_to_you);
    out
}

/// Why this lender offers nothing on the pool, what it lends on first; a building it would refuse alone is refused by name.
fn no_offer(s: &GameState, pr: &Product, pool: &Pool, q: &pq::PlayerQuote, base: f64) -> Option<String> {
    if let Some(f) = s.facility.as_ref().filter(|f| f.accelM.is_some() && f.lender == pr.lender) {
        return Some(format!("{} has accelerated this facility and will not refinance it. Use another lender.", f.lender));
    }
    if pool.deeds.len() < FACILITY_MIN_ASSETS { return Some(format!("Needs at least {FACILITY_MIN_ASSETS} buildings.")); }
    let kinds: Vec<&str> = pr.classes.split(',').filter(|c| !c.is_empty()).collect();
    if let Some(d) = pool.deeds.iter().find(|d| !kinds.is_empty() && !kinds.contains(&d.klass.as_str())) {
        return Some(format!("Lends on {} only. {} is {}.", kinds.iter().map(|k| pq::kind_word(k)).collect::<Vec<_>>().join(", "), d.address, pq::kind_word(&d.klass)));
    }
    if let Some(w) = pq::closed_why(s, pr) { return Some(w); }
    if !qt::window_open(s, pr) { return Some("The CMBS market is shut. No new loans until it reopens.".into()); }
    if let Some(d) = pool.deeds.iter().find(|d| !pq::condition_ok(pr, Some(d.condition), d.spec)) {
        return Some(if pq::build_tier(d.spec.unwrap_or(0.5)) == "value" { format!("Does not lend on value-grade construction. {} is.", d.address) }
            else { format!("Declined on the condition of {}. Renovate it first or leave it out.", d.address) });
    }
    if base > 0.0 { return None; }
    if q.room_capped { if let Some(w) = pq::concentration_room_why(s, pr, None, None).3 { return Some(format!("{}.", w.1)); } }
    let least = balloon::least_loan(s, pr);
    if q.principal > 0.0 || q.none_why == Some("minloan") { return Some(format!("Loan sizes below {} {} minimum.", super::takeprivate::poss(pr.lender), super::demand::money(least))); }
    Some("NOI does not support a loan.".into())
}

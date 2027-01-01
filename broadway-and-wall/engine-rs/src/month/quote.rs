//! The desks' quotes on the street: debt.ts `quote` as a borrower who is not
//! the player gets it (no standing, no file, no concentration, no hold size),
//! with what it reads — the products (`PRODUCTS`, `productById`), pricing.ts
//! `lossClassOf`, the risk model (`deskRiskView`, the land tape, the balloon
//! loss curve, `deskAdvance` and its reference loss), `statedLtv`, `loanEl`,
//! `productSpread`, `requiredDscr`, `loanMin`, `sizeRest`, `windowOpen`,
//! amortize.ts `monthlyPayment` — and rivalDebt.ts `deskQuotes`, every open
//! sheet's quote on a building, cheapest first. A sheet as the books stand and
//! its answers are remembered on their full inputs, bit for bit (`Sheet::of`,
//! `quote_on`), as the TypeScript remembers `deskAdvance`.
use crate::fmath::{exp, log};
use super::pows::pow;
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::GameState;
use std::sync::Arc;
use super::lenders::{lender_appetite, nat_win, underwriting_standards};
use super::pricing::{bank_rate_pct, cost_floor, desk_px_of, live_spread, short_index_of};
use super::tables as T;
use super::{playerquote::StabView, ratecap};

/// One loan product (debt.ts PRODUCTS).
#[derive(Clone, Copy, PartialEq)]
pub struct Product {
    /// its place in PRODUCT_ROWS
    pub(super) at: usize,
    pub id: &'static str, pub lender: &'static str, pub floating: bool, pub term_m: f64, pub io_m: f64, pub amort_years: f64,
    pub max_ltv: f64, pub min_dscr: f64, pub debt_yield: f64, pub min_loan: f64, pub max_loan: f64,
    pub window: bool, pub bridge: bool, pub mezz: bool, pub min_condition: &'static str, pub classes: &'static str,
}
pub fn products() -> impl Iterator<Item = Product> { (0..T::PRODUCT_ROWS.len()).map(product_at) }
fn product_at(at: usize) -> Product {
    let r = &T::PRODUCT_ROWS[at];
    Product {
        at, id: r.0, lender: r.1, floating: r.2, term_m: r.3, io_m: r.4, amort_years: r.5, max_ltv: r.6, min_dscr: r.7, debt_yield: r.8,
        min_loan: r.9, max_loan: r.10, window: r.11, bridge: r.12, mezz: r.13, min_condition: r.14, classes: r.15,
    }
}
pub fn product_by_id(id: &str) -> Option<Product> { T::PRODUCT_ROWS.iter().position(|r| r.0 == id).map(product_at) }

/// pricing.ts lossClassOf: land sheets lend on dirt; the fund's bridge and mezz are transitional paper.
pub fn loss_class_of(p: &Product) -> &'static str {
    if p.id == "land" || p.id == "tideLand" { "land" } else if p.mezz || p.bridge || p.id == "cordage" || p.id == "private" { "junior" } else { "income" }
}
/// How long this lender's loans on a class run, in months: the first sheet it lists (none: it writes no such loan).
pub(super) fn first_term_m(lender: &str, cls: &str) -> Option<f64> {
    (0..T::PRODUCT_ROWS.len()).map(product_at).find(|p| p.lender == lender && loss_class_of(p) == cls).map(|p| p.term_m)
}
pub fn on_income(p: &Product) -> bool { loss_class_of(p) != "land" }

/// amortize.ts monthlyPayment: the level payment; a zero rate is straight-line.
pub fn monthly_payment(principal: f64, rate_pct: f64, years: f64) -> f64 {
    let i = rate_pct / 100.0 / 12.0;
    let n = max(1.0, years * 12.0);
    if i <= 0.0 { return principal / n; }
    (principal * i) / (1.0 - pow(1.0 + i, -n))
}

/// windowOpen: a desk too short of capital to quote is shut; the conduit only while the national bond market is open.
pub fn window_open(s: &GameState, p: &Product) -> bool {
    if lender_appetite(s, p.lender) < 0.12 { return false; }
    if !p.window { return true; }
    nat_win(s) >= 0.6
}

// ── the risk model ──────────────────────────────────────────────────────

#[derive(Clone, Copy)]
pub struct RiskV { pub sigma: f64, pub mu: f64 }
fn asset_vol(index_vol: f64) -> f64 { shared_vol(index_vol, 1.0) }
/// ...and for a loan on several buildings at once, `spread` the sum of the squares of their shares of the value: 1 for one
/// building, a half for two alike. The market moves them all; what happens to one building alone does not happen to the rest,
/// so that part of the risk falls with the number of them.
fn shared_vol(index_vol: f64, spread: f64) -> f64 { (index_vol * index_vol + T::IDIO_VOL * T::IDIO_VOL * spread).sqrt() }
fn infl_of(s: &GameState) -> f64 { log(1.0 + s.econ.nat.as_ref().map_or(0.02, |n| n.inflExp.0)) }
/// The land index's yearly growth over these months: how many readings, their mean and their spread. Every quote asks, and
/// the index moves once a month: the last answer is kept with the index it was read from.
fn land_growth(h: &[crate::state::types::EconHistoryPoint]) -> (f64, f64, f64) {
    thread_local! { static LAST: std::cell::RefCell<(Vec<u64>, (f64, f64, f64))> = const { std::cell::RefCell::new((Vec::new(), (0.0, f64::NAN, f64::NAN))) }; }
    LAST.with(|last| {
        let mut last = last.borrow_mut();
        if last.0.len() != h.len() || !last.0.iter().zip(h).all(|(was, x)| *was == x.landIdx.0.to_bits()) {
            let mut xs = Vec::new();
            for i in 12..h.len() {
                let (a, b) = (h[i - 12].landIdx.0, h[i].landIdx.0);
                if a > 0.0 && b > 0.0 { xs.push(log(b / a)); }
            }
            let n = xs.len() as f64;
            let m = xs.iter().fold(0.0, |x, y| x + y) / n;
            let sd = (xs.iter().fold(0.0, |x, y| x + (y - m) * (y - m)) / max(1.0, n - 1.0)).sqrt();
            *last = (h.iter().map(|x| x.landIdx.0.to_bits()).collect(), (n, m, sd));
        }
        last.1
    })
}
fn land_risk_read(s: &GameState, infl: f64) -> RiskV {
    let h = &s.econ.history;
    // ten years of readings, each on the month a year before it
    let (n, m, sd) = land_growth(&h[h.len().saturating_sub(132)..]);
    if n < 24.0 { return RiskV { sigma: asset_vol(T::NATIONAL_LAND_VOL), mu: infl }; }
    let yrs = min(10.0, n / 12.0);
    let w = yrs / (yrs + T::RISK_PRIOR_YEARS);
    RiskV { sigma: asset_vol((w * sd * sd + (1.0 - w) * T::NATIONAL_LAND_VOL * T::NATIONAL_LAND_VOL).sqrt()), mu: min(m, infl) }
}
/// deskRiskView: a class's value process, the local tape weighted against the national record.
pub fn desk_risk_view(s: &GameState, klass: Option<&str>) -> RiskV { risk_view(s, klass, infl_of(s), 1.0) }
fn risk_view(s: &GameState, klass: Option<&str>, infl: f64, spread: f64) -> RiskV {
    if klass == Some("land") { return land_risk_read(s, infl); }
    let e = &s.econ;
    let pick = |m: &Option<crate::state::JsMap<crate::state::JsNum>>| klass.filter(|k| !k.is_empty()).and_then(|k| m.as_ref().and_then(|m| m.get(k)).map(|v| v.0));
    let sig = pick(&e.landSigma);
    let drift = pick(&e.landDrift);
    let (Some(sig), Some(drift)) = (sig.filter(|v| *v > 0.005), drift) else { return RiskV { sigma: shared_vol(T::NATIONAL_PROPERTY_VOL, spread), mu: infl } };
    let yrs = min(10.0, e.history.len() as f64 / 12.0);
    let w = yrs / (yrs + T::RISK_PRIOR_YEARS);
    let mu_local = w * drift + (1.0 - w) * infl;
    RiskV { sigma: shared_vol((w * sig * sig + (1.0 - w) * T::NATIONAL_PROPERTY_VOL * T::NATIONAL_PROPERTY_VOL).sqrt(), spread), mu: min(mu_local, infl) }
}

/// Abramowitz & Stegun 7.1.26, as debt.ts writes it.
#[cfg(test)]
fn erf(x: f64) -> f64 {
    let t = 1.0 / (1.0 + 0.3275911 * x.abs());
    let y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-x * x);
    if x >= 0.0 { y } else { -y }
}
/// `norm_cdf` of each, its powers worked out side by side.
#[inline]
pub(super) fn norm_cdfs<const N: usize>(x: [f64; N]) -> [f64; N] {
    // (loops: the compiler makes a call a number of an array's `map`)
    let (mut out, mut e) = ([0.0; N], [0.0; N]);
    for i in 0..N { out[i] = x[i] / std::f64::consts::SQRT_2; e[i] = -out[i] * out[i]; }
    crate::fmath::exp_col(&mut e);
    for i in 0..N {
        let (x, e) = (out[i], e[i]);
        let t = 1.0 / (1.0 + 0.3275911 * x.abs());
        let y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * e;
        out[i] = 0.5 * (1.0 + if x >= 0.0 { y } else { -y });
    }
    out
}
#[cfg(test)]
fn norm_cdf(x: f64) -> f64 { 0.5 * (1.0 + erf(x / std::f64::consts::SQRT_2)) }
#[cfg(test)]
#[test]
fn tails_side_by_side_are_the_tails() {
    let mut seed = 3u64;
    let mut u = || { seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17; (seed as f64 / u64::MAX as f64 - 0.5) * if seed % 7 == 0 { 200.0 } else { 9.0 } };
    for _ in 0..100_000 { let x = [u(), u(), u(), u()]; assert_eq!(norm_cdfs(x).map(f64::to_bits), x.map(|x| norm_cdf(x).to_bits())); }
    for x in [0.0, -0.0, f64::INFINITY, f64::NEG_INFINITY] { assert_eq!(norm_cdfs([x, 1.0]).map(f64::to_bits), [x, 1.0].map(|x| norm_cdf(x).to_bits())); }
}

/// balloonLeft: the share of the opening balance still owed at the balloon.
pub fn balloon_left(p: &Product, rate_pct: f64) -> f64 {
    let k = max(0.0, p.term_m - p.io_m);
    let n = max(1.0, p.amort_years * 12.0);
    let i = max(1e-6, rate_pct / 1200.0);
    if k <= 0.0 { return 1.0; }
    max(0.0, (pow(1.0 + i, n) - pow(1.0 + i, min(n, k))) / (pow(1.0 + i, n) - 1.0))
}

/// lossCurve: the loss on paper to `L` of value — run down before the balloon, or short at it.
fn loss_at(p: &Product, v: RiskV, k_over_y: f64, left: f64, l: f64) -> f64 {
    LossCurve::of(p, v, k_over_y, left).at(l)
}

// All points of one desk's advance search use the same risk, term and
// amortization. Compute their common factors once, without retaining any
// state between loans or changing the sequence of trial advances.
struct LossCurve { t: f64, kk: f64, sd: f64, nu_t: f64, pw: f64, owed_k: f64, d1c: f64, rec_e: f64, left: f64 }
impl LossCurve {
    fn of(p: &Product, v: RiskV, k_over_y: f64, left: f64) -> Self {
        let t = max(1.0, p.term_m / 12.0);
        let kk = min(1.0, k_over_y);
        let (sigma, mu) = (v.sigma, v.mu);
        let nu = mu - sigma * sigma / 2.0;
        let sd = sigma * t.sqrt();
        let nu_t = nu * t;
        let pw = 2.0 * nu / (sigma * sigma);
        let owed_k = 1.0 + left;
        let d1c = (mu + sigma * sigma / 2.0) * t;
        let rec_e = T::RECOVERY * exp(mu * t);
        Self { t, kk, sd, nu_t, pw, owed_k, d1c, rec_e, left }
    }
    /// How likely the income falls short before the balloon, the loss where it does, and the loss at the balloon where not.
    fn parts(&self, l: f64) -> (f64, f64, f64) { self.tails(l).0 }
    /// `parts`, and what its slope is made of (`look`): the chance's own, and the share of the balloon's loss made good.
    #[inline]
    fn tails(&self, l: f64) -> ((f64, f64, f64), (f64, f64, f64)) {
        let Self { t, kk, sd, nu_t, pw, owed_k, d1c, rec_e, left } = *self;
        let bar = l * kk;
        let (lb, inside) = (l * left, bar > 0.0 && bar < 1.0);
        // the four tails, those not asked for read at nought
        let log_bar = if inside { log(bar) } else { 0.0 };
        let (a, b) = if inside { ((log_bar - nu_t) / sd, (log_bar + nu_t) / sd) } else { (0.0, 0.0) };
        let d1 = if lb > 0.0 { (log(T::RECOVERY / lb) + d1c) / sd } else { 0.0 };
        let d2 = if lb > 0.0 { d1 - sd } else { 0.0 };
        let [near, far, owed, back] = norm_cdfs([a, b, -d2, -d1]);
        // (not pows::pow: each trial advance is a new number, and would only push out the ones asked for again)
        let again = if inside { crate::fmath::pow(bar, pw) * far } else { 0.0 };
        let hit = if inside { min(1.0, near + again) } else if bar >= 1.0 { 1.0 } else { 0.0 };
        let owed_mid = l * owed_k / 2.0;
        let term_loss = max(0.0, owed_mid - T::RECOVERY * bar);
        let b_el = if lb > 0.0 { max(0.0, (lb * owed - rec_e * back) / (lb * t)) } else { 0.0 };
        ((hit, term_loss, lb * b_el * t), (a, again, if lb > 0.0 { rec_e * back } else { 0.0 }))
    }
    fn at(&self, l: f64) -> f64 {
        if !(l > 0.0) { return 0.0; }
        let (hit, term_loss, balloon_loss) = self.parts(l);
        hit * term_loss + (1.0 - hit) * balloon_loss
    }
    /// The loss at `x` in its parts; None outside the advances a search tries.
    fn look(&self, x: f64) -> Option<Look> {
        if !(x > 0.0 && x < 0.98) { return None; }
        let ((hit, term, balloon), tail) = self.tails(x);
        Some(Look { x, hit, term, balloon, tail })
    }
    /// The loss a year at a look, and its slope.
    fn rise(&self, k: &Look) -> (f64, f64) {
        let (Look { x, hit, term, balloon, tail: (a, again, back) }, d) = (*k, k.x * self.t);
        let rise = if hit < 1.0 { (2.0 * PDF_AT_NOUGHT * exp(-a * a / 2.0) / self.sd + self.pw * again) / x } else { 0.0 };
        ((hit * term + (1.0 - hit) * balloon) / d, rise * (term - balloon) / d + (1.0 - hit) * back / (x * d))
    }
    /// Where the search for the advance that spends `budget` turns: every advance up to the first number loses less than the
    /// budget a year, and every one from the second on loses more, so the search need only work out the trial advances
    /// between them. The curve rises all the way there (`passes`: below, as long as `balloon` is under the budget; above, as
    /// long as `term` is over it), so one look on either side of the turning point settles all the rest. `from` is a look
    /// already taken; the next ones go where a cubic through the last two and their slopes meets the budget, which comes
    /// within `fine` of it in two or three. (0 and infinity where a side can't be told: then the search asks.)
    fn around(&self, budget: f64, lo: f64, from: Look, fine: f64) -> (f64, f64) {
        const NONE: (f64, f64) = (0.0, f64::INFINITY);
        // [M] limits on the sum's own rounding, as in `passes`, which this reads as it is worked out: a few parts in 1e15
        let hair = budget * 1e-8 + 1e-10;
        let over = budget + hair;
        // (where a market falls so fast that the chance is a small difference of large numbers, `erf`'s error shows in it)
        if !(budget > 1e-5 && from.term / (from.x * self.t) >= over && self.nu_t > -self.sd) { return NONE; }
        let side = |k: &Look, el: f64| if el >= over { 1 } else if el < budget - hair && k.balloon / (k.x * self.t) < budget - hair { -1 } else { 0 };
        let (mut a, mut b) = NONE;
        let (mut p_x, (mut p_el, mut p_slope)) = (from.x, self.rise(&from));
        match side(&from, p_el) { 1 => b = from.x, -1 => a = from.x, _ => {} }
        let mut at = p_x - (p_el - budget) / p_slope;
        for n in 0..8 {
            let (under, above) = (max(a, lo), min(b, 0.98));
            if !(under < above) { break; }
            let step = max(1.2 * hair / p_slope, fine);
            let x = if n == 0 { at } else if a == 0.0 || (b < f64::INFINITY && at - a > b - at) { at - step } else { at + step };
            // (an answer at or under the least advance is told from there)
            let x = if x > under && x < above { x } else if a == 0.0 && x <= lo && b > lo { lo } else { (under + above) / 2.0 };
            let Some(k) = self.look(x) else { break };
            let (el, slope) = self.rise(&k);
            match side(&k, el) { 1 => b = x, -1 => a = x, _ => if (el - budget).abs() > hair { break } }
            if a > 0.0 && b - a <= 5.0 * step { break; }
            let (y0, y1) = (p_el - budget, el - budget);
            let (h, t) = (y1 - y0, -y0 / (y1 - y0));
            let (t2, t3) = (t * t, t * t * t);
            let on = (2.0 * t3 - 3.0 * t2 + 1.0) * p_x + (t3 - 2.0 * t2 + t) * h / p_slope + (3.0 * t2 - 2.0 * t3) * x + (t3 - t2) * h / slope;
            at = if on > max(a, lo) && on < min(b, 0.98) { on } else { x - y1 / slope };
            (p_x, p_el, p_slope) = (x, el, slope);
        }
        (a, b)
    }
}
/// 1 over the root of 2 pi: the bell curve's height at its middle.
const PDF_AT_NOUGHT: f64 = 0.3989422804014327;
/// One look at a `LossCurve`: the advance, how likely the income falls short, the loss where it does, the loss at the balloon
/// where not, and what the slope is made of.
#[derive(Clone, Copy)]
struct Look { x: f64, hit: f64, term: f64, balloon: f64, tail: (f64, f64, f64) }
impl Look {
    /// Whether the search for the advance that spends `budget` (`advance_until`, nothing ahead of the loan) surely ends at
    /// `x` or higher, from this one look at `x`. The loss a year is an average of two: `term`, the same at every advance, and
    /// `balloon`, which rises with it, weighted by `hit`, which rises too. So with the average under the budget at `x`,
    /// it is under it at every smaller advance as well if `balloon` is (both are under it, or `term` is over it and the
    /// average has only risen on the way to `x`). False where that can't be told; the hair's breadth covers the rounding, and a
    /// budget next to nothing is left to the search, where the curve is no smoother than `erf`'s own error (1.5e-7).
    fn passes(&self, on: &LossCurve, budget: f64) -> bool {
        // [M] limits on this sum's own rounding, not on any loan: a search answers wherever they say no
        const HAIR: f64 = 1e-4;   // [M]
        const LEAST: f64 = 1e-5;  // [M] over 60 times the error of `erf` (Abramowitz & Stegun 7.1.26: 1.5e-7)
        if !(budget > LEAST) { return false; }
        let most = budget * (1.0 - HAIR) * self.x * on.t;
        self.balloon < most && self.hit * self.term + (1.0 - self.hit) * self.balloon < most
    }
}

fn cap_avg(s: &GameState) -> f64 {
    let (mut sum, mut n) = (0.0, 0.0);
    for (_, v) in s.econ.capRate.0.iter() { sum += v.0; n += 1.0; }
    sum / max(1.0, n)
}
fn cap_of(s: &GameState, klass: Option<&str>) -> Option<f64> {
    klass.filter(|k| !k.is_empty()).and_then(|k| s.econ.capRate.get(k)).map(|v| v.0).filter(|v| *v != 0.0 && !v.is_nan())
}
#[derive(Clone, Copy, Default)]
pub struct LossAt { pub yield_pct: Option<f64>, pub rate_pct: Option<f64> }
#[derive(Clone, Copy)]
struct Inputs { v: RiskV, left: f64, k_over_y: f64 }

fn loss_inputs(p: &Product, v: RiskV, coupon: f64, cap_pct: f64) -> Inputs {
    Inputs { v, left: balloon_left(p, coupon), k_over_y: over_yield(p, yearly_cost(p, coupon), cap_pct) }
}
/// What a dollar of loan takes of the income a year at this rate.
fn yearly_cost(p: &Product, rate_pct: f64) -> f64 { if p.term_m <= p.io_m { rate_pct / 100.0 } else { 12.0 * monthly_payment(1.0, rate_pct, p.amort_years) } }
fn over_yield(p: &Product, k: f64, cap_pct: f64) -> f64 { if loss_class_of(p) == "land" { f64::INFINITY } else { k / max(0.01, cap_pct / 100.0) } }
fn tranche_el(p: &Product, inputs: Inputs, l: f64, attach: f64) -> f64 {
    let Inputs { v, left, k_over_y } = inputs;
    let t = max(1.0, p.term_m / 12.0);
    if attach > 0.0 && l > attach { return (loss_at(p, v, k_over_y, left, l) - loss_at(p, v, k_over_y, left, attach)) / ((l - attach) * t); }
    if l > 0.0 { loss_at(p, v, k_over_y, left, l) / (l * t) } else { 0.0 }
}
fn prior_el(c: &str) -> f64 { T::get(T::PRIOR_EL, c).unwrap() }
/// Whether a sheet prices the loan's own expected loss (loanEl is not null).
fn scaled(p: &Product) -> bool { let cls = loss_class_of(p); !(cls == "land" || (cls == "junior" && !p.mezz)) }
fn loss_scale(px: &crate::state::types::DeskPx, p: &Product) -> Option<f64> {
    if !scaled(p) { return None; }
    let cls = loss_class_of(p);
    let e = px.el.get(if cls == "junior" { "income" } else { cls }).map(|v| v.0).unwrap_or(prior_el("income"));
    Some(100.0 * max(0.25, e / prior_el("income")))
}

/// loanEl: this loan's expected loss a year, in points, scaled by the desk's own experience.
pub fn loan_el(s: &GameState, p: &Product, ltv: f64, klass: Option<&str>, attach: f64) -> Option<f64> {
    if !scaled(p) { return None; }
    let d = Sheet::of(s, p, klass, 0.0);
    d.scale.map(|x| x * tranche_el(p, d.base, ltv, attach))
}

fn desk_ref_el(p: &Product, ref_v: RiskV, r: Inputs, attach: f64, policy: f64, t: f64) -> f64 {
    if attach > 0.0 && policy > attach {
        (loss_at(p, ref_v, r.k_over_y, r.left, policy) - loss_at(p, ref_v, r.k_over_y, r.left, attach)) / ((policy - attach) * t)
    } else { loss_at(p, ref_v, r.k_over_y, r.left, policy) / (policy * t) }
}
// All reads of the live book happen here. One sheet can price many
// buildings in a single immutable batch. It never retains borrower data.
pub(super) struct Sheet {
    /// one number a set of reads (never used again), for `quote_on`'s answers
    id: u64,
    /// its advance on a price with no income read and nothing held back for repairs: the same whatever the price
    flat: std::sync::OnceLock<f64>,
    /// what a bank with too much on this class of building takes off its loan (`class_cut`), and every lender for the
    /// value it expects to go (`value_kept`)
    cut: f64,
    /// what it costs over its own benchmark, all in, at each share of `REACHES`
    ladder: std::sync::OnceLock<[f64; REACHES.len()]>,
    product: Product,
    base: Inputs,
    /// the income its coupon takes, a dollar of loan (`loss_inputs`)
    k: f64,
    /// its loan's yearly loss at the policy ceiling, where most of its quotes are priced
    top_el: std::sync::OnceLock<(f64, f64)>,
    /// no coverage test of its asks less income than this, a dollar of loan (`at_most`)
    least_cover: f64,
    coupon: f64,
    cap: f64,
    budget: f64,
    spread: super::pricing::Spread,
    scale: Option<f64>,
    index: f64,
    benchmark: f64,
    /// the share of its loan a rate cap costs, where it floats
    hedge: f64,
    standards: f64,
    pub(super) minimum: f64,
    open: bool,
    /// the borrower a quote with nobody in it is weighed for (`Keeper::usual`)
    usual: Keeper,
}

impl Sheet {
    /// The coupon over its own benchmark on a loan of `ltv` of the price.
    fn spread_at(&self, ltv: f64) -> f64 {
        bank_rate_pct(self.benchmark, self.spread.live(self.scale.map(|x| x * tranche_el(&self.product, self.base, max(0.05, ltv), 0.0))), 0.0, 0.0, 0.0) - self.benchmark
    }
    /// ...and all in, to the usual owner (`carried_cost`).
    ///
    /// The guarantee is left out. This is what a building's price is worked out on, and a price takes the loan to be paid in
    /// full whatever happens, which is all a signer promises. It decides who lends, not what the building is worth.
    fn all_in(&self, spread: f64) -> f64 { spread + carried_cost(&self.product, spread, self.benchmark, self.hedge, &self.usual).all() }
    fn ladder(&self) -> &[f64; REACHES.len()] { self.ladder.get_or_init(|| REACHES.map(|l| self.all_in(self.spread_at(l)))) }
    /// What signing for this lender's loan is expected to take from the borrower a year, in points, on a loan of `ltv` of
    /// the price: nothing where it has no recourse, else the loss the lender itself expects on that loan (a land
    /// lender's on its land loans: it prices those by the kind, not one by one).
    ///
    /// A JUDGEMENT, CHECKED AT ONE POINT: a signer pays its lender whatever the building does not bring (auction.rs yours_to_lender,
    /// facility.rs). How much that is a year no source says, so it is taken to be as much as the lender expects to lose itself,
    /// with no number of its own. Banks ask 0.20 to 0.52 less a year where they have recourse, on loans of 57% of value, and
    /// this comes to 0.3 to 0.4 there. Over about 65% of value it comes to more than that, which nothing measured bears out.
    /// https://www.federalreserve.gov/econres/feds/files/2021079pap.pdf
    /// ONE SUM, TWO SIDES: the bank's rate is not cut for it here. It stands on what banks lose after their signers have paid
    /// (PRIOR_EL is net charge-offs) and comes out near the 2.28 over its benchmark that they ask on offices and shops in the
    /// same paper, where seven in ten are signed for. Cutting it again would count the guarantee twice.
    pub(super) fn guarantee(&self, ltv: f64) -> f64 {
        if !super::playerquote::recourse(&self.product) { return 0.0; }
        self.scale.map_or_else(|| self.spread.class_loss(), |x| x * self.el_kept(fixed(max(0.05, min(1.0, ltv)), 4)))
    }
    /// `el` at a share to the hundredth of a point, remembered: the month asks the same few thousand again and again.
    fn el_kept(&self, ltv: f64) -> f64 {
        const N: usize = 2048;
        thread_local! { static KEPT: std::cell::RefCell<Vec<(u64, u64, f64)>> = const { std::cell::RefCell::new(Vec::new()) }; }
        let at = ((self.id.rotate_left(29) ^ ltv.to_bits()).wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 53) as usize;
        KEPT.with(|c| {
            let mut c = c.borrow_mut();
            // (a sheet's number is never nought)
            if c.is_empty() { c.resize(N, (0, 0, 0.0)); }
            if c[at].0 != self.id || c[at].1 != ltv.to_bits() { c[at] = (self.id, ltv.to_bits(), self.el(ltv)); }
            c[at].2
        })
    }
    /// Whether `o` is this very sheet (sheets are kept by all they were made of, and numbered).
    pub(super) fn same(&self, o: &Sheet) -> bool {
        self.id == o.id || (self.product == o.product && self.open == o.open && [self.cut, self.coupon, self.cap, self.budget, self.index, self.benchmark, self.hedge, self.standards, self.minimum, self.usual.own, self.scale.unwrap_or(-1.0), self.base.v.sigma, self.base.v.mu, self.base.left, self.base.k_over_y]
            .iter().zip([o.cut, o.coupon, o.cap, o.budget, o.index, o.benchmark, o.hedge, o.standards, o.minimum, o.usual.own, o.scale.unwrap_or(-1.0), o.base.v.sigma, o.base.v.mu, o.base.left, o.base.k_over_y]).all(|(a, b)| a.to_bits() == b.to_bits()))
    }
    /// The rate a year a loan of `ltv` of the price is expected to lose.
    fn el(&self, ltv: f64) -> f64 {
        let (at, top) = *self.top_el.get_or_init(|| { let l = fixed(max(0.20, self.product.max_ltv - 0.03), 4); (l, tranche_el(&self.product, self.base, l, 0.0)) });
        if ltv.to_bits() == at.to_bits() { top } else { tranche_el(&self.product, self.base, ltv, 0.0) }
    }
    /// `at_most`, and no more than its coverage test leaves at the lowest coupon it could ask (a dollar over: its loan is
    /// rounded to a whole one).
    pub(super) fn at_most_covered(&self, price: f64, noi_yr: f64, klass: Option<&str>) -> f64 {
        min(self.at_most(price, noi_yr, klass), max(0.0, noi_yr) / self.least_cover + 1.0)
    }
    /// No more than this, whatever the rest of its tests say: the policy ceiling and the income over the loan.
    pub(super) fn at_most(&self, price: f64, noi_yr: f64, klass: Option<&str>) -> f64 {
        let p = &self.product;
        let (loose, shut) = (max(0.0, self.standards), max(0.0, -self.standards));
        let dy = p.debt_yield * (if klass == Some("multifamily") { 0.85 } else { 1.0 }) * (1.0 + 0.25 * shut - 0.12 * loose);
        min((p.max_ltv - 0.03) * self.cut * price, if dy > 0.0 { max(0.0, noi_yr) / dy } else { f64::INFINITY })
    }

    /// The sheet as the books stand. All it takes of the state is in `key`, by its bits, and the rest is worked out of
    /// those numbers, so the sheet kept for the same ones is this sheet whatever was written since it was made.
    pub(super) fn of(s: &GameState, p: &Product, klass: Option<&str>, attach: f64) -> Arc<Self> { Self::over(s, p, klass, attach, 1.0) }
    /// `of`, for a loan on several buildings (`shared_vol`).
    pub(super) fn over(s: &GameState, p: &Product, klass: Option<&str>, attach: f64, spread: f64) -> Arc<Self> {
        // a NaN no sum gives: the desk's price has no such class
        const NONE: u64 = 0x7ff8_dead_0000_0001;
        type Key = [u64; 21];
        thread_local! { static KEPT: std::cell::RefCell<Vec<Vec<(Key, Arc<Sheet>)>>> = const { std::cell::RefCell::new(Vec::new()) }; }
        static MADE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let cls = loss_class_of(p);
        // (The day the game opens, land is still lent on at what the sheets said before they kept to the supervisors' limit:
        // opening prices are on hold.)
        let listed = *p == product_at(p.at);
        let p = &match p.id { "land" if s.month.0 < 1.0 => Product { max_ltv: 0.70, ..*p }, "tideLand" if s.month.0 < 1.0 => Product { max_ltv: 0.75, ..*p }, _ => *p };
        let px = desk_px_of(s, p.lender);
        let (appetite, infl, index) = (lender_appetite(s, p.lender), infl_of(s), s.econ.indexRate.0);
        let v = risk_view(s, if cls == "land" { Some("land") } else { klass }, infl, spread);
        let cap = cap_of(s, klass).unwrap_or_else(|| cap_avg(s));
        let benchmark = if p.floating { short_index_of(&s.econ) } else { index };
        let hedge = ratecap::hedge(&s.econ, p);
        let (standards, minimum, open) = (underwriting_standards(s), loan_min(s, p), window_open(s, p));
        let cut = klass.filter(|_| cls != "land").map_or(1.0, |k| class_cut(s, p.lender, k).0) * value_kept(s, p);
        let raw = |m: &crate::state::JsMap<crate::state::JsNum>, k: &str| m.get(k).map_or(NONE, |v| v.0.to_bits());
        let n = f64::to_bits;
        let key: Key = [open as u64, n(attach), n(px.fund.0), n(px.opex.0), raw(&px.el, cls), raw(&px.el, "income"), raw(&px.cap, cls), n(appetite),
            n(infl), n(v.sigma), n(v.mu), n(index), n(cap), n(benchmark), n(standards), n(minimum), n(cut), n(p.max_ltv), n(hedge),
            n(super::dealview::risk_ask(&s.econ)), px.scarce.map_or(0, |v| n(v.0))];
        KEPT.with(|c| {
            let mut c = c.borrow_mut();
            if c.is_empty() { c.resize_with(T::PRODUCT_ROWS.len(), Vec::new); }
            let kept = &mut c[p.at];
            // (the table's own rows only: a caller may alter its copy of a product)
            if let Some((_, d)) = kept.iter().rev().find(|(k, _)| listed && *k == key) { return d.clone(); }
            let own = px.el.get(cls).map(|v| v.0).unwrap_or(prior_el(cls));
            let x = max(0.25, own / prior_el(cls));
            let appetite = max(0.2, appetite);
            let coupon = index + cost_floor(&px, "income", None);
            let base = loss_inputs(p, v, coupon, cap);
            let t = max(1.0, p.term_m / 12.0);
            let policy = min(0.99, max(attach + 0.02, p.max_ltv - 0.03));
            let ref_v = RiskV { sigma: asset_vol(T::NATIONAL_PROPERTY_VOL), mu: infl };
            let ref_el = desk_ref_el(p, ref_v, base, attach, policy, t);
            let (spread, scale) = (super::pricing::Spread::of(&px, cls), loss_scale(&px, p));
            // the coupon with nothing lost, a basis point under for the rounding, in a building needing no work
            let least_rate = bank_rate_pct(benchmark, spread.live(scale.map(|_| 0.0)), 0.0, 0.0, 0.0) - 0.01;
            let least_cover = max(1e-6, yearly_cost(p, underwritten(p, least_rate, benchmark, index)) * coverage(standards, p, None)) * (1.0 - 1e-9);
            let d = Arc::new(Self { id: MADE.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1, flat: Default::default(), cut, ladder: Default::default(), product: *p, base, k: yearly_cost(p, coupon), top_el: Default::default(), least_cover, coupon, cap, budget: (ref_el / x) * appetite,
                spread, scale, index, benchmark, hedge, standards, minimum, open, usual: Keeper::usual(&s.econ) });
            if !listed { return d; }
            // the classes' sheets of a month or two, the oldest out first
            if kept.len() >= 16 { kept.remove(0); }
            kept.push((key, d.clone()));
            d
        })
    }
}

/// How much of today's price a lender counts on lasting, 1 or less: it lends its share of what it expects the building to
/// be worth, not of the price. When the town loses jobs the coming years' rents are written down (dealview.rs
/// jobs_outlook, fading as buyers' own outlook does), and the value with them, over the life of the loan. In October 2008
/// 85% of banks had tightened on property loans in three months; asked why they had on business loans, all but one of 53
/// gave a weaker or less certain economic outlook as a reason. A good year adds nothing: no lender lends on a rise.
/// https://www.federalreserve.gov/boarddocs/snloansurvey/200811/fullreport.pdf
pub fn value_kept(s: &GameState, p: &Product) -> f64 {
    let ahead = (1.0 - exp(-T::GROWTH_DECAY * max(1.0, p.term_m / 12.0))) / T::GROWTH_DECAY;
    exp(min(0.0, super::dealview::jobs_outlook(&s.econ)) * ahead)
}
/// A bank with more on one class of building than it wants (45% of its loans, or a quarter over the class's share of the
/// town) lends less on the next one, to any borrower: what is left of the loan, with the shares behind it.
pub(super) fn class_cut(s: &GameState, lender: &str, klass: &str) -> (f64, Option<(f64, f64)>) {
    let Some(l) = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == lender).filter(|l| l.kind == crate::state::types::LenderKind::Bank && l.book.0 > 0.0) else { return (1.0, None) };
    let Some(book) = l.classBook.as_ref().filter(|_| klass != "land") else { return (1.0, None) };
    let tot = book.0.iter().fold(0.0, |a, (_, v)| a + v.0);
    if !(tot > 40_000_000.0) { return (1.0, None); }
    let stock = s.econ.stock.0.iter().fold(0.0, |a, (_, v)| a + v.0);
    let town = if stock > 0.0 { s.econ.stock.get(klass).map_or(0.0, |v| v.0) / stock } else { 0.0 };
    let cap = min(0.95, max(0.45, town * 1.25));
    let share = book.get(klass).map_or(0.0, |v| v.0) / tot;
    if !(share > cap) { return (1.0, None); }
    (max(0.35, 1.0 - 0.8 * (share - cap) / max(0.05, 1.0 - cap)), Some((share, cap)))
}

/// deskAdvance: the advance at which the loan's expected loss meets the desk's loss budget.
pub fn desk_advance(s: &GameState, p: &Product, klass: Option<&str>, attach: f64, at: LossAt, enough: Option<&dyn Fn(f64) -> bool>) -> f64 {
    shared_advance(s, p, klass, 1.0, attach, at, enough)
}
/// `desk_advance` on several buildings (`shared_vol`).
pub fn shared_advance(s: &GameState, p: &Product, klass: Option<&str>, spread: f64, attach: f64, at: LossAt, enough: Option<&dyn Fn(f64) -> bool>) -> f64 {
    advance_until(&Sheet::over(s, p, klass, attach, spread), attach, at, |lo, _| enough.is_some_and(|f| f(lo)))
}

impl Sheet {
    fn curve(&self, at: LossAt) -> LossCurve {
        let (p, cap) = (&self.product, at.yield_pct.unwrap_or(self.cap));
        let Inputs { v, left, k_over_y } = match at.rate_pct {
            Some(rate) => loss_inputs(p, self.base.v, rate, cap),
            // (its own coupon's: worked out with the sheet)
            None => Inputs { k_over_y: over_yield(p, self.k, cap), ..self.base },
        };
        LossCurve::of(p, v, k_over_y, left)
    }
}
// The full search can only return a value inside [lo, hi]. A caller that
// consumes a capped or rounded result can prove that result is already
// fixed. Raw advances still use the original 40 steps and callback order.
fn advance_until(d: &Sheet, attach: f64, at: LossAt, done: impl Fn(f64, f64) -> bool) -> f64 {
    search(&d.curve(at), d.budget, attach, (0.0, f64::INFINITY), done)
}
/// The search itself. `known`: advances up to the first surely spend less than the budget, and those from the second on
/// more (`LossCurve::around`), so those needn't be worked out.
fn search(curve: &LossCurve, budget: f64, attach: f64, known: (f64, f64), done: impl Fn(f64, f64) -> bool) -> f64 {
    let t = curve.t;
    let loss = |l: f64| curve.at(l);
    let lo0 = if attach > 0.0 { loss(attach) } else { 0.0 };
    let el = |l: f64| if attach > 0.0 && l > attach { (loss(l) - lo0) / ((l - attach) * t) }
        else if l > 0.0 { loss(l) / (l * t) } else { 0.0 };
    let mut lo = max(0.2, attach + 0.01);
    let mut hi = 0.99;
    let (under, over) = known;
    debug_assert!(attach == 0.0 || known == (0.0, f64::INFINITY));
    if done(lo, hi) { return lo; }
    let dear = |l: f64| { let v = l >= over || (l > under && el(l) > budget); debug_assert_eq!(v, el(l) > budget); v };
    let cheap = |l: f64| { let v = l <= under || (l < over && el(l) < budget); debug_assert_eq!(v, el(l) < budget, "at {l}, known {known:?}"); v };
    if !(lo >= hi || dear(lo)) {
        for _ in 0..40 {
            let m = (lo + hi) / 2.0;
            if cheap(m) { lo = m; if done(lo, hi) { return lo; } } else { hi = m; }
        }
    }
    lo
}

/// statedLtv: the sheet's advance — the risk model, the repairs holdback, the policy ceiling (a borrower off the street: no file).
pub fn stated_ltv(s: &GameState, p: &Product, klass: Option<&str>, condition: Option<&str>, attach: f64, at: LossAt, over: f64, ltv_only: bool) -> f64 {
    sheet_ltv(&Sheet::of(s, p, klass, attach), condition, attach, at, over, ltv_only)
}
fn sheet_ltv(d: &Sheet, condition: Option<&str>, attach: f64, at: LossAt, over: f64, ltv_only: bool) -> f64 {
    let p = &d.product;
    let income = on_income(p);
    let worn = if income && matches!(condition, Some("worn") | Some("obsolete")) { -T::REPAIRS_HOLDBACK } else { 0.0 };
    let rel = 0.0;
    let adjusted = |l: f64| l * max(1.0, over) + worn + rel;
    let sheet = |l: f64| fixed(max(0.20, min(p.max_ltv - 0.03, adjusted(l))), 4);
    // most sheets stop at their policy ceiling: where the risk model surely allows that much, there is nothing to search,
    // and where it doesn't, that look says about where the search ends
    let curve = d.curve(at);
    let mut known = (0.0, f64::INFINITY);
    if attach == 0.0 {
        let x = (p.max_ltv - 0.03 - worn) / max(1.0, over) + 1e-9;
        if let Some(look) = curve.look(x) {
            if adjusted(x) >= p.max_ltv - 0.03 && look.passes(&curve, d.budget) {
                debug_assert!(sheet(x).to_bits() == sheet(advance_until(d, attach, at, |_, _| false)).to_bits());
                return sheet(x);
            }
            known = curve.around(d.budget, 0.2, look, if ltv_only { 1e-5 } else { 1e-9 });
        }
    }
    let model = search(&curve, d.budget, attach, known, |lo, hi| {
        // Positive multiplier, monotone clamps and the same decimal rounding
        // as the published sheet. Check only once the bracket is narrow.
        ltv_only && (adjusted(lo) >= p.max_ltv - 0.03
            || (hi - lo <= 0.0001 && sheet(lo) == sheet(hi)))
    });
    sheet(model)
}
/// productSpread: the desk's live spread with this loan's own expected loss; `ltv` defaults to the sheet's.
pub fn product_spread(s: &GameState, p: &Product, ltv: Option<f64>, klass: Option<&str>) -> f64 {
    let ltv = ltv.unwrap_or_else(|| stated_ltv(s, p, klass, None, 0.0, LossAt::default(), 1.0, false));
    shared_product_spread(s, p, ltv, klass, 1.0)
}
/// `product_spread` on several buildings (`shared_vol`).
pub fn shared_product_spread(s: &GameState, p: &Product, ltv: f64, klass: Option<&str>, spread: f64) -> f64 {
    if !scaled(p) { return live_spread(&desk_px_of(s, p.lender), loss_class_of(p), None); }
    let d = Sheet::over(s, p, klass, 0.0, spread);
    d.spread.live(d.scale.map(|x| x * d.el(ltv)))
}
/// requiredDscr: the sheet's coverage, tightened in a shut market, loosened in a loose one, more for a tired building.
pub fn required_dscr(s: &GameState, p: &Product, condition: Option<&str>) -> f64 {
    coverage(underwriting_standards(s), p, condition)
}
fn coverage(st: f64, p: &Product, condition: Option<&str>) -> f64 {
    // (the agency publishes its minimum, and does not ease it in good times)
    let (loose, shut) = (if p.id.starts_with("agency") { 0.0 } else { max(0.0, st) }, max(0.0, -st));
    let worn = if matches!(condition, Some("worn") | Some("obsolete")) { 0.10 } else { 0.0 };
    max(1.0, p.min_dscr * (1.0 + 0.25 * shut - 0.12 * loose) + worn)
}
/// Whether a lender takes a building in this condition, whoever owns it (the life companies want it well kept).
pub fn takes_condition(p: &Product, condition: Option<&str>) -> bool {
    match (p.min_condition, condition) { ("", _) | (_, None) => true, ("good", Some(c)) => c == "good", (_, Some(c)) => c == "good" || c == "standard" }
}
/// What a lender reads of a building besides its price and its income, whoever owns it and whoever borrows: its condition,
/// whether it is of the cheapest construction, and the share of its loan the lender keeps lending on these leases
/// (balloon.rs read_of). A condition alone reads as a building with nothing against its leases.
#[derive(Clone, Copy, Debug)]
pub struct Reading<'a> { pub condition: Option<&'a str>, pub cheap: bool, pub kept: f64 }
impl Default for Reading<'_> { fn default() -> Self { Self { condition: None, cheap: false, kept: 1.0 } } }
impl<'a> From<Option<&'a str>> for Reading<'a> { fn from(condition: Option<&'a str>) -> Self { Self { condition, ..Default::default() } } }
impl Reading<'_> {
    /// Whether this lender lends on it at all: the insurers and the like want it well kept and well built.
    pub fn taken(&self, p: &Product) -> bool { takes_condition(p, self.condition) && !(self.cheap && !p.min_condition.is_empty()) }
}
/// loanMin: the smallest loan a sheet writes. It moves with prices in general and in steps, as lenders reset theirs, and
/// not with what this town's buildings are worth. Nobody, you, a firm or a private owner, is lent less than the smallest
/// loan there is, by a lender that names no minimum of its own either.
/// (First Harbor and Cordage wrote firms and owners any amount, so one with $3 left to lend wrote a loan of $3.)
pub fn loan_min(s: &GameState, p: &Product) -> f64 {
    if p.min_loan == 0.0 { return super::balloon::MIN_NEW_LOAN; }
    let steps = (crate::fmath::log(max(0.01, s.econ.cpi.map_or(1.0, |v| v.0))) / crate::fmath::log(T::LOAN_MIN_STEP) + 1e-9).floor();
    max(super::balloon::MIN_NEW_LOAN, round(p.min_loan * pow(T::LOAN_MIN_STEP, steps) / 50_000.0) * 50_000.0)
}

/// sizeRest: the loan sized by coverage, the desk's own model, the debt yield and (a bridge) the plan's value.
pub fn size_rest(s: &GameState, p: &Product, by_ltv: f64, price: f64, noi_yr: f64, rate_pct: f64, stab: Option<StabView>, klass: Option<&str>, condition: Option<&str>) -> (f64, f64, &'static str) {
    size_on(&Sheet::of(s, p, klass, 0.0), by_ltv, price, noi_yr, rate_pct, stab, klass, condition)
}
/// The rate a loan is tested at: a floating one's a point up, or as if fixed.
fn underwritten(p: &Product, rate_pct: f64, benchmark: f64, index: f64) -> f64 { if p.floating { max(rate_pct + 1.0, rate_pct - benchmark + index) } else { rate_pct } }
/// WHAT A BRIDGE LENDS ON THE PLAN: two thirds of what the building will be worth let, as far as what it will earn covers the
/// payments, and only where it will earn more than it does. A finished building with thin income has no plan to lend on: it
/// was lent 77% of its value at the middle, and 62 of 177 could not keep the coverage they had to from the day they closed.
/// `k` is what a dollar of the loan takes a year, `need` the coverage asked.
pub(super) fn plan_leg(p: &Product, by_ltv: f64, noi_yr: f64, k: f64, need: f64, stab: Option<StabView>) -> f64 {
    match stab { Some(v) if p.bridge && v.value > 0.0 && v.noi_yr > noi_yr => max(0.0, round(min(by_ltv, min(T::STAB_LTV * v.value, v.noi_yr / max(1e-6, k * need))))), _ => 0.0 }
}
fn size_on(d: &Sheet, by_ltv: f64, price: f64, noi_yr: f64, rate_pct: f64, stab: Option<StabView>, klass: Option<&str>, condition: Option<&str>) -> (f64, f64, &'static str) {
    let p = &d.product;
    let st = d.standards;
    let (loose, shut) = (max(0.0, st), max(0.0, -st));
    let uw_rate = underwritten(p, rate_pct, d.benchmark, d.index);
    let yield_pct = if price > 0.0 { 100.0 * max(0.0, noi_yr) / price } else { 0.0 };
    let k_uw = yearly_cost(p, uw_rate);
    let by_cover = max(0.0, noi_yr) / max(1e-6, k_uw * coverage(st, p, condition));
    let dy_floor = p.debt_yield * (if klass == Some("multifamily") { 0.85 } else { 1.0 }) * (1.0 + 0.25 * shut - 0.12 * loose);
    let by_debt_yield = if dy_floor > 0.0 { max(0.0, noi_yr) / dy_floor } else { f64::INFINITY };
    let enough = |lo: f64, hi: f64| {
        let low = lo * price;
        // Preserve the exact binding tests below. Ties go to LTV, but
        // debt yield needs a strict win over the modeled proceeds.
        if low >= by_cover { return true; }
        if low >= by_ltv || low > by_debt_yield { return true; }
        let high = hi * price;
        high < by_cover && high < by_ltv && high <= by_debt_yield
            && high - low < 1.0 && round(low) == round(high)
    };
    let by_model = if noi_yr > 0.0 && price > 0.0 {
        let at = LossAt { yield_pct: Some(yield_pct), rate_pct: Some(uw_rate) };
        // the smallest advance at which another test decides: where the risk model surely allows it, nothing is searched
        let x = min(by_ltv, min(by_debt_yield, by_cover)) / price * (1.0 + 1e-12) + 1e-9;
        let curve = LossCurve::of(p, d.base.v, over_yield(p, k_uw, yield_pct), balloon_left(p, uw_rate));
        let look = if x > 0.2 { curve.look(x) } else { None };
        let sure = look.is_some_and(|k| enough(x, x) && k.passes(&curve, d.budget));
        debug_assert!(!sure || { let full = advance_until(d, 0.0, at, |_, _| false); full >= x });
        (if sure { x } else {
            let known = look.map_or((0.0, f64::INFINITY), |k| curve.around(d.budget, 0.2, k, 0.2 / price));
            search(&curve, d.budget, 0.0, known, enough)
        }) * price
    } else { 0.0 };
    let by_dscr = min(by_model, by_cover);
    let in_place = max(0.0, round(min(by_ltv, min(by_dscr, by_debt_yield))));
    let by_stab = plan_leg(p, by_ltv, noi_yr, k_uw, coverage(st, p, condition), stab);
    let principal = max(in_place, by_stab);
    // which test sized it (debt.ts streetRefiProceeds' `binding`, from sizeRest's flags)
    let on_plan = by_stab > in_place;
    let binding = if on_plan { "stab" }
        else if by_debt_yield < by_ltv && by_debt_yield < by_dscr { "debt yield" }
        else if by_dscr < by_ltv && by_dscr <= by_debt_yield && by_model < by_cover { "risk model" }
        else if by_dscr < by_ltv && by_dscr <= by_debt_yield { "coverage" }
        else { "advance rate" };
    (if p.min_loan != 0.0 && principal < d.minimum { 0.0 } else { principal }, rate_pct, binding)
}

/// quote, for a borrower off the street: the coupon and the most the sheet writes on this building.
pub fn street_quote<'a>(s: &GameState, p: &Product, price: f64, noi_yr: f64, klass: Option<&str>, stab: Option<StabView>, read: impl Into<Reading<'a>>) -> (f64, f64) {
    let (pr, rate, _) = street_quote_why(s, p, price, noi_yr, klass, stab, read);
    (pr, rate)
}
/// street_quote with the test that sized it ("advance rate" where none of the others bound).
pub fn street_quote_why<'a>(s: &GameState, p: &Product, price: f64, noi_yr: f64, klass: Option<&str>, stab: Option<StabView>, read: impl Into<Reading<'a>>) -> (f64, f64, &'static str) {
    quote_on(&Sheet::of(s, p, klass, 0.0), price, noi_yr, klass, stab, read.into())
}
/// The quote a sheet gives, remembered on all it takes: the sheet, the price and income, the plan's value where the
/// sheet reads one, and what it asks of the class and the condition. The month asks the desks the same quote again and
/// again (a balloon's gap and a firm's line in every round of bids).
/// Then less of it for the leases, and nothing under the least it writes.
pub(super) fn quote_on(d: &Sheet, price: f64, noi_yr: f64, klass: Option<&str>, stab: Option<StabView>, read: Reading) -> (f64, f64, &'static str) {
    let (principal, rate, why) = quote_kept(d, price, noi_yr, klass, stab, read.condition);
    if read.kept >= 1.0 || !(principal > 0.0) { return (principal, rate, why); }
    let principal = round(principal * read.kept);
    (if d.product.min_loan != 0.0 && principal < d.minimum { 0.0 } else { principal }, rate, why)
}
fn quote_kept(d: &Sheet, price: f64, noi_yr: f64, klass: Option<&str>, stab: Option<StabView>, condition: Option<&str>) -> (f64, f64, &'static str) {
    const N: usize = 2048;
    #[derive(Clone, Copy)]
    struct Told { key: [u64; 5], principal: f64, rate: f64, why: &'static str }
    thread_local! { static KEPT: std::cell::RefCell<Vec<Told>> = const { std::cell::RefCell::new(Vec::new()) }; }
    let p = &d.product;
    let stab = if p.bridge { stab } else { None };
    let writes = p.classes.is_empty() || klass.is_some_and(|k| p.classes.split(',').any(|c| c == k));
    let asked = [writes, klass == Some("multifamily"), matches!(condition, Some("worn") | Some("obsolete")), condition == Some("standard"), stab.is_some()];
    let key = [asked.iter().fold(d.id, |k, b| k << 1 | *b as u64), price.to_bits(), noi_yr.to_bits(), stab.map_or(0, |v| v.value.to_bits()), stab.map_or(0, |v| v.noi_yr.to_bits())];
    let at = (key.iter().fold(0u64, |h, k| (h.rotate_left(29) ^ k).wrapping_mul(0x9e37_79b9_7f4a_7c15)) >> 53) as usize;
    let kept = KEPT.with(|c| c.borrow().get(at).filter(|x| x.key == key).copied());
    if let Some(x) = kept {
        debug_assert!({ let q = quote_fresh(d, price, noi_yr, klass, stab, condition, writes); (q.0.to_bits(), q.1.to_bits(), q.2) == (x.principal.to_bits(), x.rate.to_bits(), x.why) });
        return (x.principal, x.rate, x.why);
    }
    let (principal, rate, why) = quote_fresh(d, price, noi_yr, klass, stab, condition, writes);
    KEPT.with(|c| {
        let mut c = c.borrow_mut();
        // (a sheet's number is never nought, so an empty place answers nothing)
        if c.is_empty() { c.resize(N, Told { key: [0; 5], principal: 0.0, rate: 0.0, why: "" }); }
        c[at] = Told { key, principal, rate, why };
    });
    (principal, rate, why)
}
fn quote_fresh(d: &Sheet, price: f64, noi_yr: f64, klass: Option<&str>, stab: Option<StabView>, condition: Option<&str>, writes: bool) -> (f64, f64, &'static str) {
    let p = &d.product;
    let worth = max(price, 0.0);
    let over = if price > 0.0 { worth / price } else { 1.0 };
    let bench = d.benchmark;
    let own_yield = if on_income(p) && worth > 0.0 && noi_yr > 0.0 { LossAt { yield_pct: Some(100.0 * noi_yr / worth), rate_pct: None } } else { LossAt::default() };
    let ltv = || sheet_ltv(d, condition, 0.0, own_yield, over, true);
    let sheet = if own_yield.yield_pct.is_none() && over == 1.0 && !matches!(condition, Some("worn") | Some("obsolete")) { *d.flat.get_or_init(ltv) } else { ltv() };
    let price_at = |ltv: f64| bank_rate_pct(bench, d.spread.live(d.scale.map(|x| x * d.el(ltv))), 0.0, 0.0, 0.0);
    let rate_pct = price_at(sheet);
    let by_ltv = sheet * d.cut * price;
    if !d.open { return (0.0, rate_pct, "advance rate"); }
    if !writes { return (0.0, rate_pct, "advance rate"); }
    if !on_income(p) { return (max(0.0, round(by_ltv)), rate_pct, "advance rate"); }
    let mut sized = size_on(d, by_ltv, worth, noi_yr, rate_pct, stab, klass, condition);
    let mut pass = 0;
    while pass < 2 && price > 0.0 {
        pass += 1;
        let at = sized.0 / price;
        if !(at > 0.0) || at >= sheet - 0.005 { break; }
        let r = price_at(at);
        if (r - sized.1).abs() < 0.005 { break; }
        let next = size_on(d, by_ltv, worth, noi_yr, r, stab, klass, condition);
        let at_next = next.0 / price;
        let r_final = if at_next > at + 0.0005 { price_at(min(sheet, at_next)) } else { r };
        sized = if r_final > r + 0.0005 { size_on(d, min(by_ltv, next.0), worth, noi_yr, r_final, stab, klass, condition) } else { next };
    }
    sized
}

/// The borrower a loan is weighed for: how many more years it keeps the building, and what its own money has to earn a year.
#[derive(Clone, Copy, Debug)]
pub struct Keeper { pub hold_yr: f64, /** in percent */ own: f64, /** `own` by the month */ own_m: f64 }
impl Keeper {
    /// `premium_pp` is what this borrower asks over the base every equity buyer starts from (dealview.rs equity_base): the
    /// firm's own, a private owner's own. Where nobody is named, the middle of what private owner-operators ask
    /// (CAPITAL_PREMIUM).
    pub fn of(e: &crate::state::types::Econ, hold_yr: f64, premium_pp: Option<f64>) -> Self {
        let premium_pp = premium_pp.unwrap_or_else(|| { let r = T::get(T::CAPITAL_PREMIUM, "private_operator").unwrap(); (r[0] + r[1]) / 2.0 });
        let own = max(0.5, super::dealview::equity_base(e) + premium_pp);
        Self { hold_yr, own, own_m: pow(1.0 + own / 100.0, 1.0 / 12.0) - 1.0 }
    }
    /// You, and a quote with nobody in it, over the usual years. The game holds no return that you ask, so yours is that of
    /// the kind of owner you are.
    pub fn usual(e: &crate::state::types::Econ) -> Self { Self::of(e, T::HOLD_YR, None) }
}
/// What a loan costs its borrower each year besides its coupon, in points of the loan.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Over {
    /// its points at closing, a floating loan's rate cap, and what its contract charges to pay it off at the sale
    pub fees: f64,
    /// paying it down out of money that earns more at work (under nought for an owner whose money earns less than the coupon)
    pub principal: f64,
    /// what signing for it is expected to take (`Sheet::guarantee`)
    pub guarantee: f64,
}
impl Over { pub fn all(&self) -> f64 { self.fees + self.principal + self.guarantee } }

/// What a loan at this coupon costs this borrower besides it, `guarantee` known.
pub fn over_of(s: &GameState, p: &Product, rate_pct: f64, who: &Keeper, guarantee: f64) -> Over {
    Over { guarantee, ..carried_cost(p, spread_of(s, p.id, rate_pct), if p.floating { short_index_of(&s.econ) } else { s.econ.indexRate.0 }, ratecap::hedge(&s.econ, p), who) }
}
/// ...for you, or for nobody in particular, on a loan of `amount` on a building worth `value`.
pub fn over_usual(s: &GameState, p: &Product, rate_pct: f64, amount: f64, value: f64, klass: Option<&str>) -> Over {
    over_of(s, p, rate_pct, &Keeper::usual(&s.econ), guarantee_of(s, p, amount, value, klass))
}
/// `Sheet::guarantee` of a loan of `amount` on a building worth `value`.
pub fn guarantee_of(s: &GameState, p: &Product, amount: f64, value: f64, klass: Option<&str>) -> f64 {
    if value > 0.0 && super::playerquote::recourse(p) { Sheet::of(s, p, if on_income(p) { klass } else { None }, 0.0).guarantee(amount / value) } else { 0.0 }
}
/// ...on several buildings (`shared_el`).
pub fn shared_guarantee(s: &GameState, p: &Product, ltv: f64, of: &[(Option<&str>, f64)], spread: f64) -> f64 {
    if super::playerquote::recourse(p) { shared_el(s, p, max(0.05, min(1.0, ltv)), of, spread).unwrap_or(0.0) } else { 0.0 }
}
/// One desk's quote on a building: the sheet, its coupon, its term, the most it writes, and what the borrower pays for it
/// each year besides the coupon, in points (`over_of`), `signed` of it for the guarantee.
#[derive(Clone)]
pub struct DeskQuote { pub lender: &'static str, pub rate_pct: f64, pub term_m: f64, pub product: &'static str, pub principal: f64, pub over: f64, pub signed: f64 }
/// What a loan costs each year besides its coupon, its guarantee aside: everything its borrower pays at the closing, each
/// month and at the sale, valued at what the borrower's own money has to earn (`who`) and spread over the years it keeps the loan.
/// A loan that runs out first is replaced on the same terms, and so is a cap (`hedge`, the share of the loan it costs),
/// over its own shorter life.
///
/// PAYING PRINCIPAL is money put into the loan. It comes back at the sale with the loan's own rate on it, and the
/// borrower's money has to earn more than that, so the difference is a cost for as long as the money is in. It is the
/// appraisers' Ellwood formula: a mortgage costs its yearly payment less the share of it paid off by the sale times the
/// sinking fund factor at the owner's own yield (here month by month, with the interest-only months counted). An
/// interest-only loan with no fees costs its coupon, and so does any loan to an owner whose money earns no more than that.
/// https://arxiv.org/pdf/2512.05736 (section 3.8)
pub(super) fn carried_cost(p: &Product, spread: f64, index: f64, hedge: f64, who: &Keeper) -> Over {
    let term = p.term_m / 12.0;
    let kept = max(0.5, min(who.hold_yr, term));
    let (c, y) = (max(0.5, index + spread), who.own_m);
    // a dollar at the sale today, and a dollar a month until then: what a yearly cost is spread over
    let off = pow(1.0 + y, -12.0 * kept);
    let months = (1.0 - off) / y;
    let yearly = 12.0 / months;
    let points = 100.0 * T::get(T::PRODUCT_POINTS, p.id).unwrap_or(0.0);
    let left = min(T::get(T::PRODUCT_PREPAY_M, p.id).unwrap_or(0.0) / 12.0, term - T::OPEN_BEFORE_MATURITY_M / 12.0) - kept;
    let exit = match T::get(T::PRODUCT_PREPAY, p.id) {
        _ if !(left > 0.0) => 0.0,
        Some("stepdown") => min(5.0, left.ceil()),
        Some("yieldmaint") => { let r = max(0.001, index / 100.0); max(100.0 * T::YM_FLOOR, max(0.0, spread) * (1.0 - pow(1.0 + r, -left)) / r) }
        _ => 0.0,
    };
    let caps = if hedge > 0.0 { 100.0 * hedge * 12.0 * y / (1.0 - pow(1.0 + y, -min(12.0 * kept, ratecap::runs(p.term_m)))) } else { 0.0 };
    // the months that repay principal, and what each pays over the interest on a dollar of loan
    let paying = 12.0 * kept - min(12.0 * kept, p.io_m);
    let principal = if paying > 0.0 && p.term_m > p.io_m {
        let i = c / 1200.0;
        let more = monthly_payment(1.0, c, p.amort_years) - i;
        let paid = (pow(1.0 + y, -p.io_m) - off) / y;
        let back = off * (pow(1.0 + i, paying) - 1.0) / i;
        100.0 * more * (paid - back) * yearly
    } else { 0.0 };
    Over { fees: (points + exit * off) * yearly + caps, principal, guarantee: 0.0 }
}
pub(super) const INCOME_SHEETS: [&str; 12] = ["pelican", "ashford", "agencyFixed", "conduit", "bowline", "savings25", "savings", "harbor", "cordage", "harborFloat", "savingsFloat", "agencyArm"];
pub(super) const LAND_SHEETS: [&str; 2] = ["land", "tideLand"];
/// Every sheet that lends on a building of this class (the debt fund's first: it goes highest), or on land with no income.
pub(super) fn sheets_for(noi_yr: f64, klass: Option<&str>) -> impl Iterator<Item = Product> + '_ {
    let sheets: &'static [&'static str] = if noi_yr > 0.0 { &["cordage", "savings", "harbor", "conduit", "agencyFixed", "bowline", "savings25", "ashford", "pelican", "harborFloat", "savingsFloat", "agencyArm"] } else { &LAND_SHEETS };
    sheets.iter().filter_map(|id| product_by_id(id)).filter(move |p| p.classes.is_empty() || klass.is_some_and(|k| p.classes.split(',').any(|c| c == k)))
}
/// ...each of them that is open and whose lender still stands, with the lender's place on the list.
pub(super) fn writers<'a>(s: &'a GameState, noi_yr: f64, klass: Option<&'a str>) -> impl Iterator<Item = (Product, usize)> + 'a {
    let ls = s.lenders.as_deref().unwrap_or(&[]);
    sheets_for(noi_yr, klass).filter_map(move |p| {
        let k = ls.iter().position(|l| l.name == p.lender)?;
        (ls[k].failedM.is_none() && window_open(s, &p)).then_some((p, k))
    })
}
/// rivalDebt.ts deskQuotes: every open sheet's quote on this building, the cheapest to a typical owner first (each over its
/// own benchmark, `spread_of`, with what it costs besides, `over_of`).
pub fn desk_quotes<'a>(s: &GameState, value: f64, noi_yr: f64, klass: Option<&str>, stab: Option<StabView>, read: impl Into<Reading<'a>>) -> Vec<DeskQuote> {
    desk_quotes_for(s, value, noi_yr, klass, stab, read, &Keeper::usual(&s.econ), f64::INFINITY)
}
/// `desk_quotes` for one borrower (`who`) that wants `amount` (the most each writes, where that is more): the cheapest to it first.
#[allow(clippy::too_many_arguments)]
pub fn desk_quotes_for<'a>(s: &GameState, value: f64, noi_yr: f64, klass: Option<&str>, stab: Option<StabView>, read: impl Into<Reading<'a>>, who: &Keeper, amount: f64) -> Vec<DeskQuote> {
    let read = read.into();
    let mut out = Vec::new();
    let sheets: &[&str] = if noi_yr > 0.0 { &INCOME_SHEETS } else { &LAND_SHEETS };
    for id in sheets {
        let Some(p) = product_by_id(id) else { continue };
        // An ineligible sheet always has zero proceeds. Only this filtered
        // list can discard it before pricing (street_quote also returns a rate).
        if !p.classes.is_empty() && !klass.is_some_and(|k| p.classes.split(',').any(|c| c == k)) { continue; }
        if !read.taken(&p) || !window_open(s, &p) { continue; }
        let Some(l) = s.lenders.as_deref().unwrap_or(&[]).iter().find(|x| x.name == p.lender) else { continue };
        if l.failedM.is_some() { continue; }
        let d = Sheet::of(s, &p, klass, 0.0);
        let (principal, rate_pct, _) = quote_on(&d, value, max(0.0, noi_yr), klass, if p.bridge { stab } else { None }, read);
        if !(principal > 0.0) { continue; }
        let signed = if value > 0.0 { d.guarantee(min(amount, principal) / value) } else { 0.0 };
        let over = over_of(s, &p, rate_pct, who, signed).all();
        out.push(DeskQuote { lender: p.lender, rate_pct, term_m: p.term_m, product: p.id, principal, over, signed });
    }
    super::firmops::js_sort_by(&mut out, |a, b| (spread_of(s, a.product, a.rate_pct) + a.over) - (spread_of(s, b.product, b.rate_pct) + b.over));
    out
}

// ── the best loan on offer ──────────────────────────────────────────────

/// The shares of a price a buyer's loan is priced at, short of the most it can borrow.
pub(super) const REACHES: [f64; 4] = [0.2, 0.35, 0.5, 0.65];
/// The sheets that lend on a building as it stands (Cordage lends on a plan, and where none of these will).
const STANDING_SHEETS: [&str; 11] = ["conduit", "agencyFixed", "savings", "harbor", "bowline", "ashford", "pelican", "savings25", "savingsFloat", "harborFloat", "agencyArm"];
/// What a lender has left to lend one borrower: its capital at its target less its book, its year's limit, and its limit on
/// one borrower; a local bank sells what is over its capital or that last one (rivaldebt.rs reach).
/// The opening's books are struck before any lender's are, so month 0 asks for no room.
pub(super) fn spare_of(s: &GameState, l: &crate::state::types::Lender) -> f64 {
    if s.month.0 == 0.0 { return f64::INFINITY; }
    let of_name = super::rivaldebt::name_limit(s, l);
    super::rivaldebt::reach(l, of_name, super::rivaldebt::capital_left(l), min(of_name, super::rivaldebt::left_to_lend(l)))
}
/// Every lender that would write on a building of this class today, with what it has left to lend.
pub(super) struct Shelf(Vec<(Arc<Sheet>, f64)>);
impl Shelf {
    pub(super) fn same(&self, o: &Shelf) -> bool { self.0.len() == o.0.len() && self.0.iter().zip(&o.0).all(|(a, b)| a.0.same(&b.0) && a.1.to_bits() == b.1.to_bits()) }
    pub(super) fn of(s: &GameState, klass: Option<&str>, read: Reading) -> Self {
        let ls = s.lenders.as_deref().unwrap_or(&[]);
        Self(STANDING_SHEETS.iter().filter_map(|id| {
            let p = product_by_id(id)?;
            if !p.classes.is_empty() && !klass.is_some_and(|k| p.classes.split(',').any(|c| c == k)) { return None; }
            if !read.taken(&p) || !window_open(s, &p) { return None; }
            let l = ls.iter().find(|x| x.name == p.lender)?;
            if l.failedM.is_some() { return None; }
            let spare = spare_of(s, l);
            (spare > 0.0).then(|| (Sheet::of(s, &p, klass, 0.0), spare))
        }).collect())
    }
    /// The most any of them writes at a price.
    pub(super) fn most(&self, price: f64, noi_yr: f64, klass: Option<&str>, read: Reading) -> f64 {
        let mut best = 0.0;
        for (d, spare) in &self.0 {
            // (never sized where it could not beat the best so far)
            if min(*spare, d.at_most_covered(price, noi_yr, klass)) <= best {
                debug_assert!(min(*spare, quote_on(d, price, noi_yr, klass, None, read).0) <= best);
                continue;
            }
            best = max(best, min(*spare, quote_on(d, price, noi_yr, klass, None, read).0));
        }
        best
    }
    /// The cheapest loan at each share of a price, all in and on the ten-year's clock (`spread_of`, `carried_cost`), rising
    /// with the share. The last is the most any of them writes. Empty where none lends.
    pub(super) fn curve(&self, price: f64, noi_yr: f64, klass: Option<&str>, read: Reading, index: f64) -> Vec<(f64, f64)> {
        const N: usize = STANDING_SHEETS.len();
        if !(price > 0.0) || !(noi_yr > 0.0) { return Vec::new(); }
        // each lender's reach, its spread there, and its sheet
        let (mut got, mut n): ([(f64, f64, usize); N], usize) = ([(0.0, 0.0, 0); N], 0);
        for (i, (d, spare)) in self.0.iter().enumerate() {
            let most = min(*spare, d.at_most(price, noi_yr, klass) * read.kept) / price;
            let ladder = d.ladder();
            // a lender no cheaper anywhere than one already read, and with no more to lend, changes nothing
            if got[..n].iter().any(|&(reach, _, j)| reach >= most && self.0[j].0.ladder().iter().zip(ladder).all(|(a, b)| a <= b)) { continue; }
            let (principal, rate, _) = quote_on(d, price, noi_yr, klass, None, read);
            if !(principal > 0.0) { continue; }
            let short = *spare < principal;
            let take = min(*spare, principal);
            if short && d.product.min_loan != 0.0 && take < d.minimum { continue; }
            let reach = take / price;
            let own = rate - d.benchmark;
            got[n] = (reach, d.all_in(if short { min(own, d.spread_at(reach)) } else { own }), i);
            n += 1;
        }
        let got = &mut got[..n];
        got.sort_by(|a, b| a.0.total_cmp(&b.0));
        let Some(&(top, _, _)) = got.last() else { return Vec::new() };
        // one lender's spread at a share it reaches: its ladder between the rungs, its quote at the top
        let at = |&(reach, own, i): &(f64, f64, usize), l: f64| -> f64 {
            if l >= reach { return own; }
            let ladder = self.0[i].0.ladder();
            let (mut lo, mut hi) = ((REACHES[0], min(own, ladder[0])), (reach, own));
            for (r, x) in REACHES.iter().zip(ladder) { if *r <= l { lo = (*r, min(own, *x)); } else if *r < reach { hi = (*r, min(own, *x)); break; } }
            if l <= lo.0 { lo.1 } else { lo.1 + (hi.1 - lo.1) * (l - lo.0) / max(1e-9, hi.0 - lo.0) }
        };
        let best = |l: f64| got.iter().filter(|g| g.0 >= l - 1e-9).fold(f64::INFINITY, |a, g| min(a, at(g, l)));
        let mut out: Vec<(f64, f64)> = Vec::with_capacity(REACHES.len() + 2 * n);
        for l in REACHES { if l < top - 0.01 { out.push((l, index + best(l))); } }
        for (k, g) in got.iter().enumerate() {
            let here = best(g.0);
            // the cheapest lender's own ceiling is a step: past it the next one's price is asked
            if k + 1 == n || at(g, g.0) <= here + 1e-9 {
                out.push((g.0, index + here));
                if k + 1 < n && got[k + 1].0 > g.0 + 0.002 { out.push((g.0 + 0.001, index + best(g.0 + 0.001))); }
            }
        }
        out.sort_by(|a, b| a.0.total_cmp(&b.0));
        out
    }
    /// The cheapest spread at a share of a price, by the lenders' own ceilings (no building in hand).
    fn least(&self, ltv: f64) -> Option<f64> {
        let x = self.0.iter().filter(|(d, _)| d.product.max_ltv - 0.03 >= ltv).fold(f64::INFINITY, |a, (d, _)| min(a, d.all_in(d.spread_at(ltv))));
        x.is_finite().then_some(x)
    }
}
/// What a building loan costs at a leverage, all in and on the ten-year's clock: the cheapest open lender's (the debt
/// fund's where no other lends).
pub fn going_rate_pct(s: &GameState, ltv: f64) -> f64 {
    match super::lendtape::tape(s) { Some(t) => t.going_rate_pct(s, ltv), None => going_rate_on(s, &Shelf::of(s, None, Reading::default()), ltv) }
}
/// ...on the lenders open to a building of no class.
pub(super) fn going_rate_on(s: &GameState, shelf: &Shelf, ltv: f64) -> f64 {
    let least = shelf.least(ltv).unwrap_or_else(|| {
        let p = product_by_id("cordage").expect("the debt fund");
        let spread = product_spread(s, &p, Some(max(0.05, ltv)), None);
        spread + carried_cost(&p, spread, short_index_of(&s.econ), ratecap::hedge(&s.econ, &p), &Keeper::usual(&s.econ)).all()
    });
    s.econ.indexRate.0 + least
}

// ── the contest (debt.ts matchedRate, noteShutOut, noteCompetition) ─────

/// One desk's offer in a contest: its quote, what it costs this borrower besides the coupon and, where asked, its room.
#[derive(Clone, Debug)]
pub struct Contest { pub lender: &'static str, pub product: &'static str, pub rate_pct: f64, pub principal: f64, pub room: Option<f64>, pub over: f64 }
impl Contest {
    /// what the borrower pays a year over the benchmark, all in
    fn all_in(&self, s: &GameState) -> f64 { spread_of(s, self.product, self.rate_pct) + self.over }
}
/// A coupon over its own benchmark. Loans are compared on this: a floating coupon is not cheaper than a fixed one
/// because the short rate is under the ten-year today (the swap that fixes it costs the difference).
pub(super) fn spread_of(s: &GameState, product: &str, rate_pct: f64) -> f64 {
    rate_pct - if product_by_id(product).is_some_and(|p| p.floating) { short_index_of(&s.econ) } else { s.econ.indexRate.0 }
}
/// The best other offer, all in.
fn runner_up(s: &GameState, won_lender: &str, quotes: &[Contest], amount: f64) -> f64 {
    let mut best = f64::INFINITY;
    for q in quotes {
        if q.lender != won_lender && q.principal >= amount * 0.98 && !q.room.is_some_and(|r| r < amount) { best = min(best, q.all_in(s)); }
    }
    best
}
fn won_el(s: &GameState, p: &Product, amount: f64, value: f64, klass: Option<&str>) -> Option<f64> {
    if value > 0.0 { loan_el(s, p, max(0.05, min(1.0, amount / value)), klass, 0.0) } else { None }
}
/// ...on several buildings: `of` the kinds they are and the share of the value each is.
pub fn shared_el(s: &GameState, p: &Product, ltv: f64, of: &[(Option<&str>, f64)], spread: f64) -> Option<f64> {
    if !scaled(p) { return None; }
    of.iter().try_fold(0.0, |a, (k, w)| { let d = Sheet::over(s, p, *k, 0.0, spread); d.scale.map(|x| a + w * x * tranche_el(p, d.base, ltv, 0.0)) })
}
/// matchedRate: the winner prices to a basis point under what the runner-up costs the borrower all in, never under its own
/// economic cost.
pub fn matched_rate(s: &GameState, won: &Contest, quotes: &[Contest], amount: f64, value: f64, klass: Option<&str>) -> f64 {
    matched_at(s, won, quotes, amount, |p| won_el(s, p, amount, value, klass))
}
/// `matched_rate`, `el` the yearly loss the winner expects of this loan.
pub fn matched_at(s: &GameState, won: &Contest, quotes: &[Contest], amount: f64, el: impl Fn(&Product) -> Option<f64>) -> f64 {
    let Some(p) = product_by_id(won.product) else { return won.rate_pct };
    if !(amount > 0.0) { return won.rate_pct; }
    // (its own fees and exit cost are what they are: only its coupon can move)
    let runner = runner_up(s, won.lender, quotes, amount) - won.over;
    let mine = spread_of(s, won.product, won.rate_pct);
    if !runner.is_finite() || runner - 0.01 >= mine { return won.rate_pct; }
    let cost = super::pricing::economic_cost(&desk_px_of(s, won.lender), loss_class_of(&p), el(&p));
    let spr = min(mine, max(cost, runner - 0.01));
    fixed(max(0.05, won.rate_pct - mine + spr), 2)
}
/// noteShutOut: a national desk that would have won at its ask but had no room calls its parent for the capital.
pub fn note_shut_out(s: &mut GameState, won: &Contest, quotes: &[Contest], amount: f64) {
    let won_all = won.all_in(s);
    for q in quotes {
        let Some(room) = q.room else { continue };
        if q.lender == won.lender || room >= amount { continue; }
        if q.principal < amount * 0.98 || !(q.all_in(s) < won_all) || T::get(T::LENDER_PARENT, q.lender).is_none() { continue; }
        let Some(l) = s.lenders.as_mut().and_then(|ls| ls.iter_mut().find(|x| x.name == q.lender)) else { continue };
        // (more capital does not lend it past its year's limit)
        if l.failedM.is_some() || super::aptcap::left(l) < amount { continue; }
        l.parentCall = Some(crate::state::JsNum(l.parentCall.map_or(0.0, |v| v.0) + round(amount - max(0.0, room))));
    }
}
/// noteCompetition: the month's tape of how contested its loans were, by loss class.
pub fn note_competition(s: &mut GameState, won: &Contest, quotes: &[Contest], amount: f64, value: f64, klass: Option<&str>) {
    use crate::state::types::LoanCompete;
    use crate::state::{JsMap, JsNum};
    let Some(p) = product_by_id(won.product) else { return };
    if !(amount > 0.0) { return; }
    let cls = loss_class_of(&p);
    let mine = spread_of(s, won.product, won.rate_pct);
    let best = runner_up(s, won.lender, quotes, amount) - won.over;
    let margin = mine - super::pricing::economic_cost(&desk_px_of(s, won.lender), cls, won_el(s, &p, amount, value, klass));
    let book = s.loanCompete.get_or_insert_with(|| JsMap::new());
    if book.get(cls).is_none() { book.set(cls, LoanCompete { n: JsNum(0.0), sole: JsNum(0.0), gapSum: JsNum(0.0), marginSum: JsNum(0.0) }); }
    note_shut_out(s, won, quotes, amount);
    let c = s.loanCompete.as_mut().unwrap().get_mut(cls).unwrap();
    c.n = JsNum(c.n.0 + 1.0);
    c.marginSum = JsNum(fixed(c.marginSum.0 + margin, 4));
    if best.is_finite() { c.gapSum = JsNum(fixed(c.gapSum.0 + (best - mine), 4)); } else { c.sole = JsNum(c.sole.0 + 1.0); }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// `LossCurve::passes` says yes only where the search itself goes at least as high, over every sheet, a wide spread of
    /// markets, incomes and rates, and budgets on both sides of the answer; and it says yes most times it could.
    #[test]
    fn a_sure_advance_is_one_the_search_reaches() {
        let mut seed = 7u64;
        let mut u = |a: f64, b: f64| { seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17; a + (b - a) * (seed >> 11) as f64 / (1u64 << 53) as f64 };
        let (mut could, mut said) = (0, 0);
        for i in 0..60_000 {
            let p = product_at(i % T::PRODUCT_ROWS.len());
            let v = RiskV { sigma: u(0.10, 0.45), mu: u(-0.12, 0.06) };
            let rate = u(1.0, 16.0);
            let curve = LossCurve::of(&p, v, over_yield(&p, yearly_cost(&p, rate), u(0.5, 20.0)), balloon_left(&p, rate));
            let el = |l: f64| curve.at(l) / (l * curve.t);
            // a budget spent somewhere from a fifth of the price to all of it, or one of no matter where
            let budget = if i % 3 == 0 { u(0.0, 0.05) } else { el(u(0.15, 1.0)) };
            let (mut lo, mut hi) = (0.2, 0.99);
            if !(el(lo) > budget) { for _ in 0..40 { let m = (lo + hi) / 2.0; if el(m) < budget { lo = m } else { hi = m } } }
            for x in [u(0.2, 0.97), lo - 1e-3, lo - 1e-7, lo + 1e-7, lo + 1e-3] {
                if x <= 0.2 { continue; }
                let sure = curve.look(x).is_some_and(|k| k.passes(&curve, budget));
                assert!(!sure || lo >= x, "{} at {x}: the search stops at {lo} (sigma {}, mu {}, rate {rate}, budget {budget})", p.id, v.sigma, v.mu);
                if x < lo - 0.01 && budget > 1e-5 { could += 1; said += sure as usize; }
            }
        }
        assert!(could > 10_000 && said as f64 > 0.75 * could as f64, "{said} of {could}");
    }
}

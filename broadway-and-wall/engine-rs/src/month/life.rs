//! When a holder's people die (life.ts): the SSA period life table scaled to
//! the owners of investment property (κ solved so life expectancy at 40 is
//! Chetty's 90th percentile), a death by inverse survival keyed on the
//! person, and annuities on one or more lives. Each is the TypeScript
//! function of the same name, line for line, its operations in the same
//! order. Pure; the tables and κ are kept per thread as the TypeScript keeps
//! them per module.

use crate::fmath::{exp, log, pow};
use crate::fmt::number_to_string;
use super::demand::hash01;

pub use crate::state::types::Sex;

const SSA_M: [(f64, f64); 26] = [
    (0.0, 0.0058), (1.0, 0.0004), (5.0, 0.00012), (10.0, 0.00012), (15.0, 0.0005), (20.0, 0.0013), (25.0, 0.0017), (30.0, 0.0021),
    (35.0, 0.0026), (40.0, 0.0031), (45.0, 0.0040), (50.0, 0.0057), (55.0, 0.0086), (60.0, 0.0124), (65.0, 0.0172), (70.0, 0.0248),
    (75.0, 0.0375), (80.0, 0.0595), (85.0, 0.0975), (90.0, 0.162), (95.0, 0.258), (100.0, 0.36), (105.0, 0.46), (110.0, 0.56),
    (115.0, 0.66), (119.0, 0.75),
];
const SSA_F: [(f64, f64); 26] = [
    (0.0, 0.0049), (1.0, 0.0003), (5.0, 0.0001), (10.0, 0.0001), (15.0, 0.00025), (20.0, 0.0005), (25.0, 0.0007), (30.0, 0.0009),
    (35.0, 0.0013), (40.0, 0.0017), (45.0, 0.0024), (50.0, 0.0034), (55.0, 0.0051), (60.0, 0.0074), (65.0, 0.0106), (70.0, 0.0162),
    (75.0, 0.0258), (80.0, 0.0425), (85.0, 0.0725), (90.0, 0.128), (95.0, 0.216), (100.0, 0.316), (105.0, 0.42), (110.0, 0.53),
    (115.0, 0.64), (119.0, 0.75),
];
/// The last age in the table: nobody is alive at its end.
const OMEGA: usize = 120;
/// Expected age at death of a 40-year-old at the 90th income percentile (Chetty et al. 2016).
fn chetty_p90_age40(sex: Sex) -> f64 { match sex { Sex::M => 85.4, Sex::F => 87.9 } }

fn q_raw(sex: Sex, x: f64) -> f64 {
    let l: &[(f64, f64)] = match sex { Sex::M => &SSA_M, Sex::F => &SSA_F };
    if x <= l[0].0 { return l[0].1; }
    for k in 1..l.len() {
        let (a1, q1) = l[k];
        let (a0, q0) = l[k - 1];
        if x <= a1 { return q0 * pow(q1 / q0, (x - a0) / (a1 - a0)); }
    }
    1.0
}

fn l_table(sex: Sex, kappa: f64) -> Vec<f64> {
    let mut l = vec![0.0; OMEGA + 1];
    l[0] = 1.0;
    for x in 0..OMEGA {
        l[x + 1] = if x + 1 >= OMEGA { 0.0 } else { l[x] * (1.0 - crate::jsnum::min(1.0, kappa * q_raw(sex, x as f64))) };
    }
    l
}
fn e_at(l: &[f64], x: usize) -> f64 {
    if !(l[x] > 0.0) { return 0.0; }
    let mut t = 0.0;
    for k in x..OMEGA { t += (l[k] + l[k + 1]) / 2.0; }
    t / l[x]
}

thread_local! {
    static KAPPA: std::cell::RefCell<[Option<f64>; 2]> = const { std::cell::RefCell::new([None, None]) };
    static L_MEMO: std::cell::RefCell<std::collections::HashMap<(u8, bool), std::rc::Rc<Vec<f64>>>> = std::cell::RefCell::new(std::collections::HashMap::new());
    static A_MEMO: std::cell::RefCell<std::collections::HashMap<String, f64>> = std::cell::RefCell::new(std::collections::HashMap::new());
}
fn sex_ix(sex: Sex) -> usize { match sex { Sex::M => 0, Sex::F => 1 } }

/// life.ts kappaOf: the scale on the table's hazard that gives Chetty's life expectancy at 40.
pub fn kappa_of(sex: Sex) -> f64 {
    if let Some(k) = KAPPA.with(|c| c.borrow()[sex_ix(sex)]) { return k; }
    let want = chetty_p90_age40(sex) - 40.0;
    let (mut lo, mut hi) = (log(0.02), log(2.0));
    for _ in 0..50 {
        let mid = (lo + hi) / 2.0;
        if e_at(&l_table(sex, exp(mid)), 40) > want { lo = mid; } else { hi = mid; }
    }
    let k = exp((lo + hi) / 2.0);
    KAPPA.with(|c| c.borrow_mut()[sex_ix(sex)] = Some(k));
    k
}

fn l_of(sex: Sex, raw: bool) -> std::rc::Rc<Vec<f64>> {
    let key = (sex_ix(sex) as u8, raw);
    if let Some(l) = L_MEMO.with(|m| m.borrow().get(&key).cloned()) { return l; }
    let l = std::rc::Rc::new(l_table(sex, if raw { 1.0 } else { kappa_of(sex) }));
    L_MEMO.with(|m| m.borrow_mut().insert(key, l.clone()));
    l
}

/// life.ts survival: S(age), deaths even within each year (UDD).
pub fn survival(sex: Sex, age: f64, raw: bool) -> f64 {
    if age <= 0.0 { return 1.0; }
    if age >= OMEGA as f64 { return 0.0; }
    let l = l_of(sex, raw);
    let i = age.floor() as usize;
    let f = age - i as f64;
    l[i] - f * (l[i] - l[i + 1])
}
fn age_at_survival(sex: Sex, target: f64, raw: bool) -> f64 {
    let l = l_of(sex, raw);
    if target >= 1.0 { return 0.0; }
    if target <= 0.0 { return OMEGA as f64; }
    let mut i = 0usize;
    while i < OMEGA - 1 && l[i + 1] >= target { i += 1; }
    let d = l[i] - l[i + 1];
    if d > 0.0 { i as f64 + (l[i] - target) / d } else { i as f64 + 1.0 }
}

/// life.ts lifeU: the uniform a person's death is read from.
pub fn life_u(seed: f64, id: &str, gen: f64, i: &str) -> f64 {
    hash01(&format!("{}:life:{id}:{}:{i}", number_to_string(seed), number_to_string(gen)))
}

/// life.ts deathAgeAfter: age at death of a person known to be alive at `a`.
pub fn death_age_after(sex: Sex, a: f64, u: f64, raw: bool) -> f64 {
    let sa = survival(sex, a, raw);
    crate::jsnum::max(a, age_at_survival(sex, crate::jsnum::max(1e-12, u) * sa, raw))
}
/// life.ts deathAgeBetween: age at death of a person known to have died between a0 and a1.
pub fn death_age_between(sex: Sex, a0: f64, a1: f64, u: f64, raw: bool) -> f64 {
    if !(a1 > a0) { return a0; }
    let (s0, s1) = (survival(sex, a0, raw), survival(sex, a1, raw));
    if !(s0 > s1) { return a0 + u * (a1 - a0); }
    crate::jsnum::min(a1, crate::jsnum::max(a0, age_at_survival(sex, s0 - u * (s0 - s1), raw)))
}

#[derive(Clone, Copy, Debug)]
pub enum AnnuityMode { Single, Joint, Last }
/// life.ts annuity: ā at force of interest δ, paid monthly while the life lasts (single), while all last (joint)
/// or until the last death (last).
pub fn annuity(lives: &[(f64, Sex)], delta: f64, mode: AnnuityMode) -> f64 {
    let n = lives.len();
    let mname = match mode { AnnuityMode::Single => "single", AnnuityMode::Joint => "joint", AnnuityMode::Last => "last" };
    let mut key = format!("{mname}:{}:", number_to_string(crate::jsnum::round(delta * 1e4)));
    for (j, (age, sex)) in lives.iter().enumerate() {
        if j > 0 { key.push(','); }
        key.push_str(sex.as_str());
        key.push_str(&number_to_string(crate::jsnum::max(0.0, age.floor())));
    }
    if let Some(v) = A_MEMO.with(|m| m.borrow().get(&key).copied()) { return v; }
    let d = crate::jsnum::round(delta * 1e4) / 1e4;
    let ages: Vec<f64> = lives.iter().map(|(a, _)| crate::jsnum::max(0.0, a.floor())).collect();
    let sexes: Vec<Sex> = lives.iter().map(|(_, s)| *s).collect();
    let s0: Vec<f64> = (0..n).map(|j| survival(sexes[j], ages[j], false)).collect();
    let p_of = |j: usize, m: f64| if s0[j] > 0.0 { survival(sexes[j], ages[j] + m / 12.0, false) / s0[j] } else { 0.0 };
    let mut pv = 0.0;
    for mi in 0..(12 * OMEGA) {
        let m = mi as f64;
        let alive = match mode {
            AnnuityMode::Joint => { let mut a = 1.0; for j in 0..n { a *= p_of(j, m); } a }
            AnnuityMode::Last => { let mut q = 1.0; for j in 0..n { q *= 1.0 - p_of(j, m); } 1.0 - q }
            AnnuityMode::Single => p_of(0, m),
        };
        if !(alive > 1e-9) { break; }
        pv += exp(-d * m / 12.0) * alive / 12.0;
    }
    A_MEMO.with(|mm| { let mut mm = mm.borrow_mut(); if mm.len() > 50_000 { mm.clear(); } mm.insert(key, pv); });
    pv
}

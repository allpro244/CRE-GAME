//! Who a private holder is (holderLife.ts): its people, founded once from
//! sourced distributions and pure in (seed, holder, generation, anchor); its
//! kind of money and mind; the month its basis was set; the lock-in on its
//! deferred gain; who manages its book and until when; a divorce; its dated
//! needs; an estate's clock. Each is the TypeScript function of the same
//! name, line for line, its operations in the same order. Read only; the
//! lives are kept per thread, as the TypeScript keeps them per module.

use crate::fmath::{exp, log};
use crate::fmt::number_to_string;
use crate::jsnum::{max, min, round};
use crate::state::types::{GameState, Holder, HolderLifeStateForm, HolderTier, LifePerson, LifePersonRole, SellerKind, Sex};
use crate::state::JsNum;
use super::life::{self, AnnuityMode};
use super::tables as T;

const OWNER_AGE: [(f64, f64, f64); 6] = [(25.0, 35.0, 0.09), (35.0, 45.0, 0.14), (45.0, 55.0, 0.175), (55.0, 65.0, 0.235), (65.0, 75.0, 0.23), (75.0, 90.0, 0.13)];
const BUILDER_AGE: [(f64, f64, f64); 5] = [(25.0, 35.0, 0.08), (35.0, 45.0, 0.19), (45.0, 55.0, 0.28), (55.0, 65.0, 0.30), (65.0, 80.0, 0.15)];
const COUPLE_SHARE: f64 = 0.75;
const SINGLE_FEMALE: f64 = 0.55;
fn widowed_65(sex: Sex) -> f64 { match sex { Sex::M => 0.11, Sex::F => 0.31 } }
const SPOUSE_GAP_Y: f64 = 2.0;
const CHILDREN: [(f64, f64); 6] = [(0.0, 0.16), (1.0, 0.19), (2.0, 0.35), (3.0, 0.18), (4.0, 0.08), (5.0, 0.04)];
const BOY_SHARE: f64 = 105.0 / 205.0;
const PARTNER_GEOM: f64 = 0.5;
const GENERAL_SHARE: f64 = 0.12;
const OWNER_FEMALE: f64 = 0.21;
const BUILDER_FEMALE: f64 = 0.09;
const RETIRE_AGE: [(f64, f64, f64); 5] = [(55.0, 62.0, 0.17), (62.0, 66.0, 0.25), (66.0, 70.0, 0.24), (70.0, 75.0, 0.18), (75.0, 85.0, 0.16)];
const DIVORCE_RATE: [(f64, f64); 6] = [(25.0, 0.034), (35.0, 0.021), (45.0, 0.017), (55.0, 0.014), (65.0, 0.009), (f64::INFINITY, 0.004)];
pub const LETTERS_M: f64 = 3.0;
pub const CREDITORS_M: f64 = 7.0;
/// households.ts ASFR: births a year per 1,000 women, by five-year band from 15.
const ASFR: [f64; 7] = [12.7, 55.4, 91.0, 95.1, 54.5, 12.5, 1.1];
/// holderFloor.ts ESTATE_DUE_M: the estate tax return is due nine months after the death (§6075).
pub const ESTATE_DUE_M: f64 = 9.0;
/// holderLife.ts DIRECT_HOLD_Y: a direct holder's expected hold.
pub const DIRECT_HOLD_Y: f64 = 12.0;

/// HolderLives: the holder's people at its anchor.
#[derive(Clone, Debug)]
pub struct Lives {
    pub gen: f64, pub anchor_m: f64, pub form: HolderLifeStateForm,
    pub principals: Vec<LifePerson>, pub heirs: Vec<LifePerson>, pub collateral: bool,
    /// (month, how): "purchase", "stepped_up" or "half_stepped_up"
    pub basis: (f64, &'static str),
    /// (diedM, lettersM, taxDueM, distM)
    pub estate: Option<(f64, f64, f64, f64)>,
}

fn fd(s: &GameState, id: &str, what: &str) -> f64 { super::mind::founding(s, &format!("hmind:{id}"), what) }
fn month_of_year(y: f64) -> f64 { round((y - T::START_YEAR) * 12.0) }

fn age_from(u: f64, v: f64, bands: &[(f64, f64, f64)]) -> f64 {
    let tot = bands.iter().fold(0.0, |a, b| a + b.2);
    let mut x = u * tot;
    for &(a0, a1, w) in bands {
        if x < w { return a0 + v * (a1 - a0); }
        x -= w;
    }
    let last = bands[bands.len() - 1];
    last.0 + v * (last.1 - last.0)
}
fn birth_age(u: f64, v: f64) -> f64 {
    let bands: Vec<(f64, f64, f64)> = ASFR.iter().enumerate().map(|(i, w)| (15.0 + 5.0 * i as f64, 20.0 + 5.0 * i as f64, *w)).collect();
    age_from(u, v, &bands)
}
fn pick(u: f64, rows: &[(f64, f64)]) -> f64 {
    let tot = rows.iter().fold(0.0, |a, r| a + r.1);
    let mut x = u * tot;
    for &(v, w) in rows { if x < w { return v; } x -= w; }
    rows[rows.len() - 1].0
}

struct Ctx<'a> { s: &'a GameState, id: &'a str, gen: f64, anchor_m: f64 }
fn g(c: &Ctx, what: &str) -> f64 { fd(c.s, c.id, &format!("g{}:{what}", number_to_string(c.gen))) }
fn lu(c: &Ctx, i: &str) -> f64 { life::life_u(c.s.seed.0, c.id, c.gen, i) }

fn living(c: &Ctx, role: LifePersonRole, sex: Sex, age: f64, i: &str) -> LifePerson {
    let born_m = c.anchor_m - round(12.0 * age);
    let t = life::death_age_after(sex, age, lu(c, i), false);
    LifePerson { role, sex, bornM: JsNum(born_m), diedM: JsNum(max(c.anchor_m + 1.0, born_m + round(12.0 * t))) }
}

fn children_of(c: &Ctx, mother_born_m: f64) -> Vec<LifePerson> {
    let n = pick(g(c, "kids"), &CHILDREN) as usize;
    let mut out = Vec::new();
    for j in 0..n {
        let b = birth_age(g(c, &format!("kid{j}")), g(c, &format!("kidAge{j}")));
        let sex = if g(c, &format!("kidSex{j}")) < BOY_SHARE { Sex::M } else { Sex::F };
        let born_m = mother_born_m + round(12.0 * b);
        let t = life::death_age_after(sex, 0.0, lu(c, &format!("c{j}")), false);
        out.push(LifePerson { role: LifePersonRole::Child, sex, bornM: JsNum(born_m), diedM: JsNum(born_m + max(1.0, round(12.0 * t))) });
    }
    // Array.prototype.sort, stable, on bornM
    out.sort_by(|a, b| a.bornM.0.partial_cmp(&b.bornM.0).unwrap_or(std::cmp::Ordering::Equal));
    out
}

/// holderLife.ts foundHeirs: the children of a person who takes a book, founded once for generation `gen`.
pub fn found_heirs(s: &GameState, id: &str, gen: f64, anchor_m: f64, head: &LifePerson) -> Vec<LifePerson> {
    let c = Ctx { s, id, gen, anchor_m };
    children_of(&c, if head.sex == Sex::F { head.bornM.0 } else { head.bornM.0 + 12.0 * SPOUSE_GAP_Y })
}

fn family(c: &Ctx, bands: &[(f64, f64, f64)], female_single: f64, since_m: f64) -> (Vec<LifePerson>, Vec<LifePerson>, (f64, &'static str)) {
    let age = age_from(g(c, "age"), g(c, "ageIn"), bands);
    let couple = g(c, "couple") < COUPLE_SHARE;
    let head_sex = if couple { Sex::M } else if g(c, "sex") < female_single { Sex::F } else { Sex::M };
    let head = living(c, LifePersonRole::Head, head_sex, age, "0");
    let mut principals = vec![head];
    let mother_age = if head_sex == Sex::F { age } else { max(18.0, age - SPOUSE_GAP_Y) };
    if couple { principals.push(living(c, LifePersonRole::Spouse, Sex::F, mother_age, "1")); }
    let heirs = children_of(c, c.anchor_m - round(12.0 * mother_age));
    let pb = birth_age(g(c, "pb"), g(c, "pbIn"));
    let m_age = age + pb;
    let f_age = m_age + SPOUSE_GAP_Y;
    let m_t = life::death_age_between(Sex::F, pb, m_age, lu(c, "pm"), false);
    let f_t = life::death_age_between(Sex::M, pb + SPOUSE_GAP_Y, f_age, lu(c, "pf"), false);
    let parent_died_m = max(c.anchor_m - round(12.0 * (m_age - m_t)), c.anchor_m - round(12.0 * (f_age - f_t)));
    let mut basis = if parent_died_m > since_m { (parent_died_m, "stepped_up") } else { (since_m, "purchase") };
    if !couple && age >= 65.0 && g(c, "widow") < widowed_65(head_sex) {
        let sp_sex = if head_sex == Sex::M { Sex::F } else { Sex::M };
        let sp_age = if head_sex == Sex::M { age - SPOUSE_GAP_Y } else { age + SPOUSE_GAP_Y };
        let t = life::death_age_between(sp_sex, max(18.0, sp_age - (age - 18.0)), sp_age, lu(c, "sp"), false);
        let died_m = c.anchor_m - round(12.0 * (sp_age - t));
        if died_m > basis.0 { basis = (died_m, "half_stepped_up"); }
    }
    (principals, heirs, basis)
}

#[allow(clippy::type_complexity)]
fn day_one_estate(c: &Ctx, since_m: f64) -> (HolderLifeStateForm, Vec<LifePerson>, Vec<LifePerson>, (f64, &'static str), Option<(f64, f64, f64, f64)>) {
    let age = age_from(g(c, "age"), g(c, "ageIn"), &OWNER_AGE);
    let couple = g(c, "couple") < COUPLE_SHARE;
    let sex = if couple { Sex::M } else if g(c, "sex") < SINGLE_FEMALE { Sex::F } else { Sex::M };
    let a0 = max(18.0, age - (c.anchor_m - since_m) / 12.0);
    let t = life::death_age_between(sex, a0, age, lu(c, "0"), false);
    let born_m = c.anchor_m - round(12.0 * age);
    let decedent = LifePerson { role: LifePersonRole::Decedent, sex, bornM: JsNum(born_m), diedM: JsNum(min(c.anchor_m - 1.0, born_m + round(12.0 * t))) };
    let d_died = decedent.diedM.0;
    let mut principals = vec![decedent];
    let mother_age = if sex == Sex::F { age } else { max(18.0, age - SPOUSE_GAP_Y) };
    let mut last_m = d_died;
    let mut alive = false;
    if couple {
        let at_d = mother_age - (c.anchor_m - d_died) / 12.0;
        let s_t = life::death_age_after(Sex::F, at_d, lu(c, "1"), false);
        let sp_born = c.anchor_m - round(12.0 * mother_age);
        let sp = LifePerson { role: LifePersonRole::Spouse, sex: Sex::F, bornM: JsNum(sp_born), diedM: JsNum(max(d_died + 1.0, sp_born + round(12.0 * s_t))) };
        let sp_died = sp.diedM.0;
        principals.push(sp);
        if sp_died > c.anchor_m { alive = true; } else { last_m = sp_died; }
    }
    let heirs = children_of(c, c.anchor_m - round(12.0 * mother_age));
    let (letters_m, tax_due_m) = (last_m + LETTERS_M, last_m + ESTATE_DUE_M);
    let estate = (last_m, letters_m, tax_due_m, max(letters_m + CREDITORS_M, tax_due_m));
    let form = if alive { HolderLifeStateForm::Trust } else if c.anchor_m < estate.3 { HolderLifeStateForm::Estate } else { HolderLifeStateForm::Settled };
    (form, principals, heirs, (d_died, "stepped_up"), if alive { None } else { Some(estate) })
}

/// /^[^&]+ & [^&\s]+$/ and not /(Sons|Daughters)$/: a two-surname partnership's name.
fn two_names(name: &str) -> bool {
    let amps: Vec<usize> = name.match_indices('&').map(|(i, _)| i).collect();
    if amps.len() != 1 { return false; }
    let i = amps[0];
    let (pre, post) = (&name[..i], &name[i + 1..]);
    let ok = pre.len() >= 2 && pre.ends_with(' ') && post.len() >= 2 && post.starts_with(' ') && !post[1..].chars().any(|c| c.is_whitespace());
    ok && !(name.ends_with("Sons") || name.ends_with("Daughters"))
}

fn partners_of(c: &Ctx, h: &Holder) -> Vec<LifePerson> {
    let mut n = 2.0;
    if !two_names(&h.name) {
        let u = g(c, "partners");
        n = min(6.0, 2.0 + (log(max(1e-9, 1.0 - u)) / log(1.0 - PARTNER_GEOM)).floor());
    }
    let mut out = Vec::new();
    for i in 0..(n as usize) {
        let age = age_from(g(c, &format!("p{i}age")), g(c, &format!("p{i}in")), &OWNER_AGE);
        let sex = if g(c, &format!("p{i}sex")) < OWNER_FEMALE { Sex::F } else { Sex::M };
        out.push(living(c, LifePersonRole::Partner, sex, age, &i.to_string()));
    }
    out
}

thread_local! {
    static LIVES: std::cell::RefCell<std::collections::HashMap<String, std::rc::Rc<Lives>>> = std::cell::RefCell::new(std::collections::HashMap::new());
}

/// holderLife.ts lifeAnchorOf.
pub fn life_anchor_of(s: &GameState) -> f64 { s.lifeAnchorM.map_or(0.0, |v| v.0) }

/// holderLife.ts livesOf: the holder's people, pure in (seed, holder, generation, anchor).
pub fn lives_of(s: &GameState, h: &Holder) -> std::rc::Rc<Lives> {
    let st = s.holderLife.as_ref().and_then(|m| m.get(&h.id));
    let gen = st.map_or(0.0, |x| x.r#gen.0);
    let mut anchor_m = life_anchor_of(s);
    let firm = if h.id.starts_with('x') { s.rivals.iter().find(|r| format!("x{}", r.id) == h.id) } else { None };
    if firm.is_some() {
        let mut pin_m = f64::INFINITY;
        if let Some(dh) = &s.deedHolder { for (_, p) in dh.0.iter() { if p.id == h.id && p.m.0 < pin_m { pin_m = p.m.0; } } }
        if pin_m.is_finite() { anchor_m = max(anchor_m, pin_m); }
    }
    if let Some(st) = st { if st.people.is_some() { if let Some(a) = st.anchorM { anchor_m = a.0; } } }
    if let Some(people) = st.and_then(|x| x.people.as_ref()) {
        // a later generation: read off the state every time, never memoised (holderLife.ts livesOf)
        let st = st.unwrap();
        let heirs = st.heirs.clone().unwrap_or_default();
        return std::rc::Rc::new(Lives {
            gen, anchor_m, form: st.form.unwrap_or(HolderLifeStateForm::Family), principals: people.clone(), collateral: heirs.is_empty(), heirs,
            basis: (anchor_m, "stepped_up"), estate: None,
        });
    }
    // the holder itself, not only its id (holderLife.ts livesOf: ids are places in the register)
    let key = format!("{}|{}|{}|{}|{}|{}|{}", number_to_string(s.seed.0), number_to_string(anchor_m), h.id, number_to_string(gen), h.kind.as_str(), number_to_string(h.since.0), h.name);
    if let Some(got) = LIVES.with(|m| m.borrow().get(&key).cloned()) { return got; }
    let c = Ctx { s, id: &h.id, gen, anchor_m };
    let since_m = month_of_year(h.since.0);
    let mut out = match h.kind {
        SellerKind::Institution | SellerKind::Lender => Lives {
            gen, anchor_m, form: if h.kind == SellerKind::Institution { HolderLifeStateForm::Institution } else { HolderLifeStateForm::Lender },
            principals: Vec::new(), heirs: Vec::new(), collateral: false, basis: (since_m, "purchase"), estate: None,
        },
        _ if firm.is_some() => {
            let people = firm.unwrap().mind.as_ref().map_or(&[][..], |m| &m.people[..]);
            let principals: Vec<LifePerson> = people.iter().enumerate().map(|(i, p)| {
                let born_m = month_of_year(p.born.0) + (12.0 * g(&c, &format!("p{i}month"))).floor();
                let sex = if g(&c, &format!("p{i}sex")) < OWNER_FEMALE { Sex::F } else { Sex::M };
                living(&c, if i == 0 { LifePersonRole::Head } else { LifePersonRole::Partner }, sex, max(18.0, (anchor_m - born_m) / 12.0), &i.to_string())
            }).collect();
            let heirs = match principals.first() {
                Some(head) => children_of(&c, if head.sex == Sex::F { head.bornM.0 } else { head.bornM.0 + 12.0 * SPOUSE_GAP_Y }),
                None => Vec::new(),
            };
            Lives { gen, anchor_m, form: HolderLifeStateForm::Family, principals, heirs, collateral: false, basis: (since_m, "purchase"), estate: None }
        }
        SellerKind::Estate => {
            let (form, principals, heirs, basis, estate) = day_one_estate(&c, since_m);
            Lives { gen, anchor_m, form, principals, heirs, collateral: false, basis, estate }
        }
        SellerKind::Partnership => {
            let form = if g(&c, "entity") < GENERAL_SHARE { HolderLifeStateForm::GeneralPartnership } else { HolderLifeStateForm::Llc };
            Lives { gen, anchor_m, form, principals: partners_of(&c, h), heirs: Vec::new(), collateral: false, basis: (since_m, "purchase"), estate: None }
        }
        _ => {
            let dev = h.kind == SellerKind::Developer;
            let (principals, heirs, basis) = family(&c, if dev { &BUILDER_AGE } else { &OWNER_AGE }, if dev { BUILDER_FEMALE } else { SINGLE_FEMALE }, since_m);
            Lives { gen, anchor_m, form: if dev { HolderLifeStateForm::Developer } else { HolderLifeStateForm::Family }, principals, heirs, collateral: false, basis, estate: None }
        }
    };
    use HolderLifeStateForm as F;
    out.collateral = !matches!(out.form, F::Institution | F::Lender | F::GeneralPartnership | F::Llc) && out.heirs.is_empty();
    let out = std::rc::Rc::new(out);
    LIVES.with(|m| { let mut m = m.borrow_mut(); if m.len() > 200_000 { m.clear(); } m.insert(key, out.clone()); });
    out
}

/// firmMind.ts SMA_NAME: /\b(Mutual|Life|Assurance|Pension|Insurance|Employees)\b/.
fn sma_name(name: &str) -> bool {
    name.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')).any(|w| matches!(w, "Mutual" | "Life" | "Assurance" | "Pension" | "Insurance" | "Employees"))
}

/// holderLife.ts holderCapital: what kind of money a holder is.
pub fn holder_capital(s: &GameState, h: &Holder) -> &'static str {
    match h.kind {
        SellerKind::Institution => if h.name.contains("Investment Trust") { "reit_nontraded" } else if sma_name(&h.name) { "pension_sma" } else { "core_open_end" },
        SellerKind::Lender => "core_open_end",
        SellerKind::Developer => "developer_owner",
        SellerKind::Partnership => "private_operator",
        SellerKind::Estate => if lives_of(s, h).form == HolderLifeStateForm::Settled { "private_operator" } else { "family_office" },
        _ => if h.tier == HolderTier::Major || h.name.ends_with("Family Holdings") { "family_office" } else { "private_operator" },
    }
}

/// holderLife.ts holderBasisMonth: the month the deed last traded, else the holder's basis (a purchase spread over
/// its year by a hash of the parcel).
pub fn holder_basis_month(s: &GameState, h: &Holder, bbl: &str) -> f64 {
    if let Some(t) = s.lastTradeM.as_ref().and_then(|m| m.get(bbl)) { return t.0; }
    let b = lives_of(s, h).basis;
    let mut m = b.0;
    if b.1 == "purchase" {
        let mut x: u32 = 2166136261;
        for c in bbl.encode_utf16() { x ^= c as u32; x = x.wrapping_mul(16777619); }
        m += (x % 12) as f64;
    }
    m
}

/// holderFloor.ts taxStatusOf.
pub fn tax_status_of(h: &Holder) -> &'static str {
    match h.kind {
        SellerKind::Estate => "estate",
        SellerKind::Institution => if h.name.contains("Pension") || h.name.contains("Endowment") { "exempt" } else if h.name.contains("Investment Trust") { "reit" } else { "corporate" },
        SellerKind::Lender => "corporate",
        _ => "individual",
    }
}

/// holderLife.ts HolderMind.
#[derive(Clone, Debug)]
pub struct HolderMind { pub capital: &'static str, pub premium_pp: f64, pub ltv_target: f64, pub ltv_max: f64, pub plans: Vec<&'static str>, pub tax: &'static str }
fn r2(x: f64) -> f64 { round(x * 100.0) / 100.0 }
/// firmMind.ts holderPremiumPp: the holder's own place in its row's premium range.
pub fn holder_premium_pp(s: &GameState, holder_id: &str, c: &str) -> f64 {
    let p = T::get(T::CAPITAL_PREMIUM, c).unwrap();
    let u = super::mind::founding(s, &format!("holder:{holder_id}"), "premium");
    r2(p[0] + (p[1] - p[0]) * u)
}
/// holderLife.ts holderMind.
pub fn holder_mind(s: &GameState, h: &Holder) -> HolderMind {
    let capital = holder_capital(s, h);
    let ltv = T::get(T::CAPITAL_LTV, capital).unwrap();
    let plans = T::get(T::CAPITAL_PLANS, capital).unwrap().iter().copied()
        .filter(|p| matches!(*p, "hold" | "lease_up_hold" | "lease_up_sell" | "reposition")).collect();
    HolderMind {
        capital, premium_pp: holder_premium_pp(s, &h.id, capital),
        ltv_target: r2(ltv[0] + (ltv[2] - ltv[0]) * fd(s, &h.id, "ltv")), ltv_max: ltv[2], plans, tax: tax_status_of(h),
    }
}

/// holderLife.ts lambdaSale.
pub fn lambda_sale() -> f64 { std::f64::consts::LN_2 / DIRECT_HOLD_Y }

/// holderLife.ts inheritedShare: the share of an individual's buildings held by heirs, in the steady state.
pub fn inherited_share() -> f64 {
    let ahead = |sf: &dyn Fn(f64) -> f64| { let mut e = 0.0; for t in 0..80 { let t = t as f64; e += (sf(t) + sf(t + 1.0)) / 2.0; } e };
    let one = |sex: Sex, a: f64| move |t: f64| life::survival(sex, a + t, false) / max(1e-12, life::survival(sex, a, false));
    let (mut e, mut w) = (0.0, 0.0);
    for &(a0, a1, share) in &OWNER_AGE {
        let a = (a0 + a1) / 2.0;
        let m = one(Sex::M, a);
        let f = one(Sex::F, max(18.0, a - SPOUSE_GAP_Y));
        let last = ahead(&|t| 1.0 - (1.0 - m(t)) * (1.0 - f(t)));
        let single = SINGLE_FEMALE * ahead(&one(Sex::F, a)) + (1.0 - SINGLE_FEMALE) * ahead(&m);
        e += share * (COUPLE_SHARE * last + (1.0 - COUPLE_SHARE) * single);
        w += share;
    }
    let ld = w / e;
    let ls = lambda_sale();
    ld / (ld + ls)
}

/// holderLife.ts lockSlices: whose deaths step the basis up, slice by slice: (share, lives (age, sex), mode).
pub fn lock_slices(s: &GameState, h: &Holder) -> Vec<(f64, Vec<(f64, Sex)>, AnnuityMode)> {
    if matches!(h.kind, SellerKind::Institution | SellerKind::Lender | SellerKind::Estate) { return Vec::new(); }
    let l = lives_of(s, h);
    let month = s.month.0;
    let life_of = |p: &LifePerson| (max(0.0, (month - p.bornM.0) / 12.0), p.sex);
    let gone: Vec<f64> = s.holderLife.as_ref().and_then(|m| m.get(&h.id)).and_then(|x| x.left.as_ref()).map_or_else(Vec::new, |v| v.iter().map(|x| x.0).collect());
    let alive: Vec<&LifePerson> = l.principals.iter().enumerate().filter(|(j, p)| !gone.contains(&(*j as f64)) && p.diedM.0 > month && p.bornM.0 <= month).map(|(_, p)| p).collect();
    let couple = alive.len() == 2 && alive.iter().any(|p| p.role == LifePersonRole::Head) && alive.iter().any(|p| p.role == LifePersonRole::Spouse);
    if couple {
        let lives: Vec<(f64, Sex)> = alive.iter().map(|p| life_of(p)).collect();
        return vec![(0.5, lives.clone(), AnnuityMode::Joint), (0.5, lives, AnnuityMode::Last)];
    }
    let who: Vec<&LifePerson> = if !alive.is_empty() { alive } else { l.heirs.iter().filter(|p| p.diedM.0 > month && p.bornM.0 <= month).collect() };
    let n = who.len() as f64;
    who.iter().map(|p| (1.0 / n, vec![life_of(p)], AnnuityMode::Single)).collect()
}

/// holderLife.ts lockInShare: the present value of the tax a keeper expects to pay, per dollar a sale would owe.
pub fn lock_in_share(s: &GameState, h: &Holder, r: f64) -> Option<f64> {
    let sl = lock_slices(s, h);
    if sl.is_empty() { return None; }
    let ls = lambda_sale();
    let d = max(1e-6, r + ls);
    let mut x = 0.0;
    for (w, lives, mode) in &sl { x += w * ls * life::annuity(lives, d, *mode); }
    Some(min(1.0, max(0.0, x)))
}

/// holderLife.ts selfManaged: an owner-operator in the small and middle tiers.
pub fn self_managed(s: &GameState, h: &Holder) -> bool {
    if h.tier == HolderTier::Major || (h.kind != SellerKind::Local && h.kind != SellerKind::Partnership) { return false; }
    let l = lives_of(s, h);
    if !matches!(l.form, HolderLifeStateForm::Family | HolderLifeStateForm::GeneralPartnership | HolderLifeStateForm::Llc) { return false; }
    holder_capital(s, h) == "private_operator"
}
/// holderLife.ts managers.
pub fn managers(l: &Lives) -> Vec<usize> {
    if l.form == HolderLifeStateForm::Family { return l.principals.iter().position(|p| p.role == LifePersonRole::Head).into_iter().collect(); }
    (0..l.principals.len()).collect()
}
/// holderLife.ts retireMOf.
pub fn retire_m_of(s: &GameState, h: &Holder, l: &Lives, j: usize) -> f64 {
    let p = &l.principals[j];
    let gn = number_to_string(l.gen);
    let r = age_from(fd(s, &h.id, &format!("g{gn}:ret{j}")), fd(s, &h.id, &format!("g{gn}:retIn{j}")), &RETIRE_AGE);
    p.bornM.0 + round(12.0 * r)
}
/// holderLife.ts managesUntilM: the month the holder stops managing its own book.
pub fn manages_until_m(s: &GameState, h: &Holder) -> Option<f64> {
    if !self_managed(s, h) { return None; }
    let l = lives_of(s, h);
    let gone: Vec<f64> = s.holderLife.as_ref().and_then(|m| m.get(&h.id)).and_then(|x| x.left.as_ref()).map_or_else(Vec::new, |v| v.iter().map(|x| x.0).collect());
    let mut end = f64::NEG_INFINITY;
    for j in managers(&l) {
        if gone.contains(&(j as f64)) { continue; }
        let p = &l.principals[j];
        end = max(end, min(p.diedM.0, retire_m_of(s, h, &l, j)));
    }
    if end.is_finite() { Some(end) } else { None }
}
/// holderLife.ts selfManagementPV.
pub fn self_management_pv(s: &GameState, h: &Holder, mgmt_yr: f64, r: f64) -> f64 {
    if !(mgmt_yr > 0.0) { return 0.0; }
    let Some(end) = manages_until_m(s, h) else { return 0.0 };
    if end <= s.month.0 { return 0.0; }
    let t = (end - s.month.0) / 12.0;
    if r > 1e-9 { mgmt_yr * (1.0 - exp(-r * t)) / r } else { mgmt_yr * t }
}

/// holderLife.ts divorceMOf: the month a couple on the register divorces, or None.
pub fn divorce_m_of(s: &GameState, h: &Holder, l: &Lives) -> Option<f64> {
    if l.form != HolderLifeStateForm::Family && l.form != HolderLifeStateForm::Developer { return None; }
    let head = l.principals.iter().find(|p| p.role == LifePersonRole::Head)?;
    let wife = l.principals.iter().find(|p| p.role == LifePersonRole::Spouse)?;
    let end = min(head.diedM.0, wife.diedM.0);
    let mut need = -log(max(1e-12, 1.0 - fd(s, &h.id, &format!("g{}:divorce", number_to_string(l.gen)))));
    let mut m = l.anchor_m;
    for &(below, rate) in &DIVORCE_RATE {
        let band_end = if below.is_finite() { wife.bornM.0 + 12.0 * below } else { end };
        if band_end <= m { continue; }
        let to = min(band_end, end);
        let hz = rate * (to - m) / 12.0;
        if need <= hz { return Some(m + max(1.0, (12.0 * need / rate).ceil())); }
        need -= hz;
        m = to;
        if m >= end { break; }
    }
    None
}

/// A balloon a holder has falling due (datedNeeds' `maturing`).
pub struct Maturing { pub balance: f64, pub value: f64, pub maturity_m: f64, pub gap: Option<f64> }
/// holderLife.ts datedNeeds: what the holder owes on a date inside `horizon_m`, and the gap its balloons leave.
pub fn dated_needs(s: &GameState, h: &Holder, horizon_m: f64, maturing: Option<&[Maturing]>) -> f64 {
    let mut usd = 0.0;
    let month = s.month.0;
    if let Some(needs) = s.holderLife.as_ref().and_then(|m| m.get(&h.id)).and_then(|x| x.needs.as_ref()) {
        for n in needs {
            if n.dueM.0 - month > horizon_m && n.what == crate::state::types::DatedNeedWhat::Buyout { continue; }
            usd += n.usd.0 * (1.0 + n.ratePct.0 / 100.0 * max(0.0, month - n.sinceM.0) / 12.0);
        }
    }
    if let Some(mat) = maturing.filter(|m| !m.is_empty()) {
        let mut ltv_max = -1.0;
        for x in mat {
            if x.maturity_m - month > horizon_m { continue; }
            if ltv_max < 0.0 { ltv_max = if h.kind == SellerKind::Lender { 0.0 } else { holder_mind(s, h).ltv_max }; }
            usd += crate::jsnum::max(crate::jsnum::max(0.0, x.balance - ltv_max * x.value), x.gap.unwrap_or(0.0));
        }
    }
    usd
}

/// holderLife.ts estateDeathM: the death an estate in administration runs from, until it distributes.
pub fn estate_death_m(s: &GameState, h: &Holder) -> Option<f64> {
    let st = s.holderLife.as_ref().and_then(|m| m.get(&h.id));
    if let Some(e) = st.and_then(|x| x.estate.as_ref()) { return if e.doneM.is_none() { Some(e.diedM.0) } else { None }; }
    if h.kind != SellerKind::Estate || st.is_some_and(|x| x.people.is_some()) { return None; }
    let l = lives_of(s, h);
    match l.estate { Some(e) if l.form == HolderLifeStateForm::Estate && s.month.0 < e.3 => Some(e.0), _ => None }
}

/// holderLife.ts holdersUnderPressure: the private holders with a dated situation on the public record (an estate, a
/// buyout owed, a balloon its takeout will not cover, a partnership dissolved, a retirement, a divorce), the biggest
/// books first, as { h, n, why }.
pub(crate) fn holders_under_pressure(s: &GameState, parcels: &crate::state::JsMap<crate::state::types::ParcelRecord>) -> serde_json::Value {
    let month = s.month.0;
    let mut due: std::collections::HashSet<&str> = std::collections::HashSet::new();
    for (_, x) in s.streetLoans.as_ref().map_or(&[][..], |m| &m.0[..]) {
        if x.maturityM.0 - month <= T::REFI_LEAD_M && (x.gap.map_or(0.0, |v| v.0) > 0.0 || x.status.as_str() == "default") { due.insert(x.holderId.as_str()); }
    }
    let mut out: Vec<(Holder, f64, Vec<&'static str>)> = Vec::new();
    let mut snap = super::lots::TownSnap::new(s, parcels);
    for h in super::owners::register(s, parcels) {
        if h.kind == SellerKind::Lender { continue; }
        let mut why: Vec<&'static str> = Vec::new();
        let st = s.holderLife.as_ref().and_then(|m| m.get(&h.id));
        if estate_death_m(s, &h).is_some() { why.push("estate"); }
        if st.and_then(|x| x.needs.as_ref()).is_some_and(|n| n.iter().any(|n| n.what.as_str() == "buyout")) { why.push("buyout"); }
        if due.contains(h.id.as_str()) { why.push("maturity"); }
        if st.and_then(|x| x.dissolvedM).is_some_and(|m| month - m.0 <= T::REFI_LEAD_M) { why.push("dissolved"); }
        if st.and_then(|x| x.retiredM).is_some_and(|m| month - m.0 <= T::REFI_LEAD_M) { why.push("retired"); }
        if st.and_then(|x| x.divorce.as_ref()).is_some_and(|d| month - d.m.0 <= T::REFI_LEAD_M) { why.push("divorce"); }
        if why.is_empty() { continue; }
        let n = super::holderfloor::holdings_of(s, parcels, &mut snap, &h.id).len() as f64;
        if n != 0.0 { out.push((h, n, why)); }
    }
    super::firmops::js_sort_by(&mut out, |a, b| { let d = b.1 - a.1; if d != 0.0 { d } else if a.0.id < b.0.id { -1.0 } else if a.0.id > b.0.id { 1.0 } else { 0.0 } });
    serde_json::Value::Array(out.into_iter().map(|(h, n, why)| serde_json::json!({ "h": h, "n": n, "why": why })).collect())
}

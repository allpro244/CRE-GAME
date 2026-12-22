//! tenantBooks.ts: a tenant firm's own accounts — revenue, costs, cash, debt,
//! its bank line — the same books for the player's tenants, the street's and
//! the representative cohorts. They read; the lease decisions are elsewhere.
use crate::fmath::{cos, exp, log};
use crate::fmt::number_to_string;
use crate::jsnum::{imul, max, min, round};
use crate::state::types::{Econ, EconRevAnchor, StreetCohort, Tenant, TenantFin};
use crate::state::{JsMap, JsNum};
use super::tables::{self as tb, get};

/// hashNormal (value.ts): one standard normal off a key (FNV and djb2, murmur3-mixed, Box-Muller).
pub fn hash_normal(key: &str) -> f64 { KeyHash::new().put(key).normal() }
/// hashNormal's two running hashes. They take a key one UTF-16 unit at a time and no `str` ends inside a character, so
/// a key's parts put one after another hash as the whole key does.
struct KeyHash(i32, i32);
impl KeyHash {
    fn new() -> KeyHash { KeyHash(2166136261u32 as i32, 5381) }
    fn put(self, part: &str) -> KeyHash {
        let KeyHash(mut h1, mut h2) = self;
        for c in part.encode_utf16() {
            h1 ^= c as i32; h1 = imul(h1, 16777619);
            h2 = imul(h2, 33) ^ c as i32;
        }
        KeyHash(h1, h2)
    }
    fn num(self, x: f64) -> KeyHash { with_num(x, |t| self.put(t)) }
    fn normal(self) -> f64 {
        let KeyHash(h1, h2) = self;
        let u1 = ((fmix32(h1 as u32) % 1_000_000) as f64 + 0.5) / 1_000_000.0;
        let u2 = ((fmix32((h2 ^ h1) as u32) % 1_000_000) as f64 + 0.5) / 1_000_000.0;
        (-2.0 * log(u1)).sqrt() * cos(2.0 * std::f64::consts::PI * u2)
    }
}
/// number_to_string(x) lent to `f`. A whole number below 2^53 is its plain decimal digits in JavaScript (0 and -0 both
/// "0"), written here on the stack; any other goes through number_to_string itself.
fn with_num<R>(x: f64, f: impl FnOnce(&str) -> R) -> R {
    if !(x.abs() < 9007199254740992.0) || x.trunc() != x { return f(&number_to_string(x)); }
    // 16 digits and a sign
    let (mut buf, mut at, mut n) = ([0u8; 17], 17, x.abs() as u64);
    loop { at -= 1; buf[at] = b'0' + (n % 10) as u8; n /= 10; if n == 0 { break; } }
    if x < 0.0 { at -= 1; buf[at] = b'-'; }
    let t = std::str::from_utf8(&buf[at..]).expect("digits");
    debug_assert_eq!(t, number_to_string(x));
    f(t)
}
/// murmur3's 32-bit finaliser.
fn fmix32(mut h: u32) -> u32 {
    h ^= h >> 16; h = h.wrapping_mul(0x85ebca6b);
    h ^= h >> 13; h = h.wrapping_mul(0xc2b2ae35);
    h ^= h >> 16;
    h
}

/// number_to_string of a credit grade: the three there are as they stand.
fn credit_key(c: f64) -> std::borrow::Cow<'static, str> {
    if c == 0.0 { "0".into() } else if c == 1.0 { "1".into() } else if c == 2.0 { "2".into() } else { number_to_string(c).into() }
}
fn grade(c: f64, f: &str) -> f64 { get(get(tb::GRADE, &credit_key(c)).expect("a credit grade"), f).unwrap() }
fn profile(sector: &str, f: &str) -> f64 { get(get(tb::FIRM_PROFILE, sector).expect("a trade"), f).unwrap() }

/// shedBook (tenantBooks.ts): a shed tenant's margin and rent share, from its industry.
fn shed_book(i: usize) -> (f64, f64) {
    let id = tb::INDUSTRY_IDS[i];
    let rent = tb::SHED_RENT_PSF_2023 * tb::INDUSTRY_SF_PER_WORKER[i] / max(1.0, tb::INDUSTRY_OUT_PER_WORKER_K[i] * 1000.0);
    (get(tb::SHED_MARGIN, id).unwrap_or(tb::INDUSTRY_GOS[i]), max(0.005, min(0.15, rent)))
}
fn industry_index(id: &str) -> Option<usize> { tb::INDUSTRY_IDS.iter().position(|x| *x == id) }

/// bookProfile (tenantBooks.ts): the margin and rent share a tenant's books are struck on, (margin, rent).
pub fn book_profile(sector: &str, use_: Option<&str>, ind: Option<f64>) -> (f64, f64) {
    let p = (profile(sector, "margin"), profile(sector, "rent"));
    if use_ != Some("industrial") { return p; }
    let id = ind.and_then(|i| tb::INDUSTRY_IDS.get(i as usize).copied());
    if let Some(i) = id.and_then(industry_index) {
        if tb::INDUSTRY_SPACE[i].starts_with("industrial") { return shed_book(i); }
    }
    let opts = get(tb::TRADE_TO_INDUSTRY, "industrial").and_then(|t| get(t, sector));
    let Some(opts) = opts.filter(|o| !o.is_empty()) else { return p };
    let (mut w, mut mg, mut rt) = (0.0, 0.0, 0.0);
    for (k, x) in opts { let b = shed_book(industry_index(k).unwrap()); w += x; mg += x * b.0; rt += x * b.1; }
    (mg / w, rt / w)
}

/// tradeProd (tenantBooks.ts): the trade's sales per worker against its opening.
pub fn trade_prod(e: &Econ, sector: &str) -> f64 {
    match e.firmBooks.as_ref().and_then(|b| b.get(sector)) { Some(b) => b.sales.0 / max(1e-6, b.emp.0), None => 1.0 }
}

/// revAnchor (tenantBooks.ts): the rents and prices tenants' revenue was anchored at, set once.
pub fn rev_anchor(e: &mut Econ) -> &mut EconRevAnchor {
    if e.revAnchor.is_none() {
        let ri = |k: &str| e.rentIdx.get(k).copied();
        let mut rent = JsMap::new();
        let mut eff = JsMap::new();
        for k in ["office", "retail", "industrial"] {
            // `{ office: e.rentIdx?.office, ... }`: an absent index is an absent key once written
            if let Some(v) = ri(k) { rent.set(k, v); }
            if let Some(v) = e.effRentIdx.as_ref().and_then(|m| m.get(k).copied()).or(ri(k)) { eff.set(k, v); }
        }
        e.revAnchor = Some(EconRevAnchor { cpi: JsNum(e.cpi.map_or(1.0, |v| v.0)), rent, eff: Some(eff), prod: None, byCpi: Some(true) });
    }
    e.revAnchor.as_mut().unwrap()
}

/// lenderDebtCap (market.ts): what a lender will lend against a year's earnings.
pub fn lender_debt_cap(lev: f64, rate: f64, ebitda_yr: f64, appetite: f64) -> f64 {
    let a = max(0.0, appetite);
    min(lev * a, a / (max(0.01, rate) * tb::LENDER_COVER)) * max(0.0, ebitda_yr)
}
/// appetiteOfWindow (market.ts): the share of an ordinary year's lending on offer.
pub fn appetite_of_window(credit_idx: f64) -> f64 { max(0.0, (credit_idx - tb::CREDIT_SHUT) / (1.0 - tb::CREDIT_SHUT)) }

/// tenantFin (tenantBooks.ts): the tenant's books, opened at signing if it has none.
pub fn tenant_fin<'a>(e: &mut Econ, t: &'a mut Tenant) -> &'a mut TenantFin {
    if t.fin.is_none() {
        let sector = t.sector.as_str();
        let use_ = t.r#use.map(|u| u.as_str());
        let (b_margin, b_rent) = book_profile(sector, use_, t.ind.map(|v| v.0));
        let credit = t.credit.0;
        let key = format!("{}|{}|{}", t.name, number_to_string(t.startM.0), sector);
        let z1 = hash_normal(&format!("{key}|m"));
        let z3 = hash_normal(&format!("{key}|l"));
        let k = use_.unwrap_or("office");
        let spj = get(tb::SF_PER_JOB, k).filter(|v| *v != 0.0 && !v.is_nan()).unwrap_or(230.0);
        let (a_rent, a_cpi) = { let a = rev_anchor(e); (a.rent.get(k).map(|v| v.0), a.cpi.0) };
        let rent_yr = max(1.0, t.rentPsf.0 * t.sf.0);
        let mkt = max(0.01, e.rentIdx.get(k).map_or(t.rentPsf.0, |v| v.0));
        let heads = t.hcRef.map_or(t.sf.0, |v| v.0) / max(0.2, t.staffSign.map_or(1.0, |v| v.0)) / max(1.0, spj);
        let rel = max(0.2, min(5.0, t.rentPsf.0 / mkt));
        let per_head = a_rent.unwrap_or(mkt) * spj / b_rent
            * (e.cpi.map_or(1.0, |v| v.0) / max(1e-6, a_cpi)) * trade_prod(e, sector) * rel;
        let rev0 = max(rent_yr * 1.05, heads * per_head);
        let rent_share = rent_yr / rev0;
        let margin = min(0.45, b_margin * grade(credit, "margin") * exp(0.25 * z1)) + b_rent - rent_share;
        let long = e.indexRate.0 / 100.0;
        let (p_lev, p_spread, p_float) = (profile(sector, "lev"), profile(sector, "spread"), profile(sector, "float"));
        let g_spread = grade(credit, "spread");
        let lev = min(p_lev * grade(credit, "lev") * exp(0.3 * z3),
            1.0 / ((long + p_spread + g_spread) * tb::LENDER_COVER * (if credit == 0.0 { 0.75 } else { 1.0 })));
        let cash_m = grade(credit, "cashM");
        t.fin = Some(TenantFin {
            rev0: JsNum(rev0), prod0: JsNum(trade_prod(e, sector)), cpi0: None,
            otherShare: JsNum(max(0.2, 1.0 - max(0.0, margin) - rent_share)), revRef: None,
            cash: JsNum(cash_m * rev0 / 12.0), debt: JsNum(lev * max(0.0, margin) * rev0),
            fixed: JsNum(long + p_spread + g_spread), spread: JsNum(p_spread + g_spread), float: JsNum(p_float), lev: JsNum(lev),
            cover: JsNum(99.0), liqM: JsNum(cash_m), margin: JsNum(margin),
            z: None, zM: None, zN: Some(JsNum(0.0)), staffZ: None, dep: Some(JsNum(0.0)), line: None, lineM: None, ebRef: None,
        });
    }
    t.fin.as_mut().unwrap()
}

/// tickTenantFin (tenantBooks.ts): a month of the tenant's books.
pub fn tick_tenant_fin(e: &mut Econ, t: &mut Tenant, rent_due_yr: f64, credit_open: f64) {
    tenant_fin(e, t);
    tick_open_books(e, t, rent_due_yr, credit_open);
}
/// tick_tenant_fin for a tenant whose books are open: it reads the economy and writes the tenant alone.
pub(super) fn tick_open_books(e: &Econ, t: &mut Tenant, rent_due_yr: f64, credit_open: f64) {
    let sector = t.sector.as_str();
    let prod = trade_prod(e, sector);
    let short = e.nat.as_ref().map_or(4.0, |n| n.policy.0) / 100.0;
    let long = e.indexRate.0 / 100.0;
    let cpi = e.cpi.map_or(1.0, |v| v.0);
    let mth = e.m.map_or(0.0, |v| v.0);
    // (no link struck yet, no key to write)
    let links = e.eco.as_ref().and_then(|x| x.linkDz.as_ref()).filter(|l| !l.is_empty());
    let link = match (t.fid, links) { (Some(fid), Some(l)) => with_num(fid.0, |k| l.get(k).map_or(0.0, |v| v.0)), _ => 0.0 };
    let (name, credit, staff, deposit) = (t.name.as_str(), t.credit.0, t.staff.map_or(1.0, |v| v.0), t.deposit.map_or(0.0, |v| v.0));
    let f = t.fin.as_mut().unwrap();
    if f.cpi0.is_none() { f.cpi0 = Some(JsNum(cpi)); }
    let price_level = cpi / max(1e-6, f.cpi0.unwrap().0);
    let zg = get(tb::Z_GRADE, &credit_key(credit)).unwrap();
    if f.zM.map(|v| v.0) != Some(mth) {
        // hashNormal(`${name}|${sector}|${round(rev0)}|z|${month}`), the key hashed as its parts
        let draw = KeyHash::new().put(name).put("|").put(sector).put("|").num(round(f.rev0.0)).put("|z|").num(mth).normal();
        debug_assert_eq!(draw.to_bits(), hash_normal(&format!("{name}|{sector}|{}|z|{}", number_to_string(round(f.rev0.0)), number_to_string(mth))).to_bits());
        f.z = Some(JsNum(tb::Z_RHO * f.z.map_or(0.0, |v| v.0) + tb::Z_SIG * zg * draw + link));
        f.zM = Some(JsNum(mth));
        if let Some(n) = f.zN.as_mut() { n.0 += 1.0; }
    }
    let sig = tb::Z_SIG * zg;
    let zn = f.zN.map_or(f64::INFINITY, |v| v.0);
    let own = exp(f.z.map_or(0.0, |v| v.0) - 0.5 * sig * sig * (1.0 - super::pows::pow(tb::Z_RHO, 2.0 * zn)) / (1.0 - tb::Z_RHO * tb::Z_RHO));
    let rev = f.rev0.0 * staff / max(1e-6, f.staffZ.map_or(1.0, |v| v.0)) * (prod / max(1e-6, f.prod0.0)) * price_level * own;
    let rr = f.revRef.map_or(rev, |v| v.0);
    f.revRef = Some(JsNum(rr + (rev - rr) / 12.0));
    let other = f.otherShare.0 * (0.4 * f.revRef.unwrap().0 + 0.6 * rev);
    let ebitda = rev - other - rent_due_yr;
    f.fixed.0 += (long + f.spread.0 - f.fixed.0) / 60.0;
    let rate = f.float.0 * (short + f.spread.0) + (1.0 - f.float.0) * f.fixed.0;
    let interest = f.debt.0 * rate;
    let tax = 0.21 * max(0.0, ebitda - interest);
    f.cash.0 += (ebitda - interest - tax) / 12.0;
    if f.dep.is_none() { f.dep = Some(JsNum(deposit)); }
    if deposit != f.dep.unwrap().0 { f.cash.0 -= deposit - f.dep.unwrap().0; f.dep = Some(JsNum(deposit)); }
    let costs_m = (other + rent_due_yr + interest) / 12.0;
    let app = appetite_of_window(credit_open);
    let er = f.ebRef.map_or(ebitda, |v| v.0);
    f.ebRef = Some(JsNum(er + (ebitda - er) / 12.0));
    if f.line.is_none() || f.lineM.is_none() || mth - f.lineM.unwrap().0 >= 12.0 || mth < f.lineM.unwrap().0 {
        f.line = Some(JsNum(lender_debt_cap(f.lev.0 * 1.5, rate / 1.5, f.ebRef.unwrap().0, app)));
        f.lineM = Some(JsNum(mth));
    }
    let cap = f.line.unwrap().0;
    if f.cash.0 < costs_m && f.debt.0 < cap {
        let draw = min(cap - f.debt.0, costs_m * 1.5);
        f.debt.0 += draw; f.cash.0 += draw;
    } else if f.cash.0 > tb::CASH_KEEP_M * costs_m {
        let spare = f.cash.0 - tb::CASH_KEEP_M * costs_m;
        let repay = min(spare * 0.5, max(0.0, f.debt.0 - f.lev.0 * max(0.0, ebitda)));
        f.debt.0 -= repay; f.cash.0 -= repay + (spare - repay) * 0.15;
    }
    let target = lender_debt_cap(f.lev.0, rate, ebitda, app);
    if f.debt.0 < target { f.debt.0 += (target - f.debt.0) / 36.0; }
    f.cover = JsNum(if interest > 0.0 { ebitda / interest } else if ebitda > 0.0 { 99.0 } else { -1.0 });
    f.liqM = JsNum(f.cash.0 / max(1e-9, costs_m));
    f.margin = JsNum(ebitda / max(1e-9, rev));
}

/// tenantInsolvent (tenantBooks.ts): out of cash.
pub fn tenant_insolvent(f: &TenantFin) -> bool { f.cash.0 < 0.0 }

/// freshCohortTenant (tenantBooks.ts): a representative street tenant on fresh books.
fn fresh_cohort_tenant(e: &Econ, k: &str, sector: &str, credit: f64, m: f64) -> Tenant {
    let rent = max(0.01, e.inPlaceReal.as_ref().and_then(|x| x.get(k)).map_or(1.0, |v| v.0) * e.cpi.map_or(1.0, |v| v.0));
    // the object literal, as JavaScript writes it (serde fills the rest as absent)
    serde_json::from_value(serde_json::json!({
        "name": format!("street-{k}-{sector}-{}-{}", number_to_string(credit), number_to_string(m)),
        "sector": sector, "credit": credit, "sf": 1000.0, "rentPsf": rent, "net": false, "startM": m, "endM": m + 96.0, "staff": 1.0,
    })).expect("a fresh cohort tenant")
}

/// tickStreetTenants (tenantBooks.ts): the representative cohorts' month; the share of the class's street that failed.
pub fn tick_street_tenants(e: &mut Econ, k: &str, sectors: &[&str], month: f64) -> f64 {
    if sectors.is_empty() { return 0.0; }
    let share = |e: &Econ, sec: &str| e.sectorShare.as_ref().and_then(|m| m.get(sec)).map_or(1.0, |v| v.0);
    if e.streetCohorts.is_none() { e.streetCohorts = Some(JsMap::new()); }
    if e.streetCohorts.as_ref().unwrap().get(k).is_none() {
        let tot0 = sectors.iter().fold(0.0, |a, sec| a + share(e, sec));
        let tot = if tot0 != 0.0 && !tot0.is_nan() { tot0 } else { 1.0 };
        let mut book = Vec::new();
        for sec in sectors {
            for c in [2.0, 1.0, 0.0] {
                for i in 0..tb::STREET_PER_COHORT as usize {
                    let mut t = fresh_cohort_tenant(e, k, sec, c, month);
                    t.name += &format!("-{i}");
                    let w = (share(e, sec) / tot) * get(tb::STREET_GRADE_SF, &credit_key(c)).unwrap() / tb::STREET_PER_COHORT;
                    book.push(StreetCohort { t, w: JsNum(w) });
                }
            }
        }
        e.streetCohorts.as_mut().unwrap().set(k, book);
    }
    let market_rent = max(0.01, e.inPlaceReal.as_ref().and_then(|x| x.get(k)).map_or(1.0, |v| v.0) * e.cpi.map_or(1.0, |v| v.0));
    let mut book = std::mem::take(e.streetCohorts.as_mut().unwrap().get_mut(k).unwrap());
    let mut failed = 0.0;
    for c in book.iter_mut() {
        let t = &mut c.t;
        let emp = e.firmBooks.as_ref().and_then(|b| b.get(t.sector.as_str())).map_or(1.0, |b| b.emp.0);
        let prev = t.empRef.map_or(emp, |v| v.0);
        t.empRef = Some(JsNum(emp));
        t.staff = Some(JsNum(max(0.4, min(2.6, t.staff.map_or(1.0, |v| v.0) * emp / max(1e-6, prev)))));
        t.rentPsf.0 += (market_rent - t.rentPsf.0) / 96.0;
        t.sf = JsNum(1000.0 * t.staff.unwrap().0);
        let (credit_idx, due) = (e.creditIdx.0, t.rentPsf.0 * t.sf.0);
        tick_tenant_fin(e, t, due, credit_idx);
        let f = t.fin.as_mut().unwrap();
        let bad = tenant_insolvent(f);
        let odds = if bad { 1.0 } else { get(tb::BACKGROUND_FAIL, &credit_key(t.credit.0)).unwrap() };
        failed += c.w.0 * (if bad { 1.0 } else { 0.0 });
        let renew = min(1.0, odds + 1.0 / 96.0);
        let cpi = e.cpi.map_or(1.0, |v| v.0);
        let staff = t.staff.map_or(1.0, |v| v.0);
        let rev = f.rev0.0 * staff * cpi / max(1e-6, f.cpi0.map_or(cpi, |v| v.0));
        let credit = t.credit.0;
        let long = e.indexRate.0 / 100.0;
        let lev_now = min(f.lev.0, 1.0 / ((long + f.spread.0) * tb::LENDER_COVER));
        f.cash.0 += renew * (grade(credit, "cashM") * rev / 12.0 - f.cash.0);
        f.debt.0 += renew * (lev_now * max(0.02, f.margin.0) * rev - f.debt.0);
        f.fixed.0 += renew * (long + f.spread.0 - f.fixed.0);
        t.staff = Some(JsNum(staff + renew * (1.0 - staff)));
    }
    let tot0 = book.iter().fold(0.0, |a, c| a + c.w.0);
    let tot = if tot0 != 0.0 && !tot0.is_nan() { tot0 } else { 1.0 };
    *e.streetCohorts.as_mut().unwrap().get_mut(k).unwrap() = book;
    failed / tot
}

/// Not a step: a month of the books of every street tenant, as the street's rolls keep them (test/rs-step.mjs tenantBooks).
pub fn tick_all_street_books(e: &mut Econ) {
    let Some(mut rolls) = e.streetRolls.take() else { return };
    for (_, r) in rolls.0.iter_mut() {
        for t in r.t.iter_mut() {
            let (due, open) = (t.rentPsf.0 * t.sf.0, e.creditIdx.0);
            tick_tenant_fin(e, t, due, open);
        }
    }
    e.streetRolls = Some(rolls);
}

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
        e.revAnchor = Some(EconRevAnchor { cpi: JsNum(e.cpi.map_or(1.0, |v| v.0)), rent, eff: Some(eff), prod: None });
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
        if keeps_row(t) { open_real_books(e, t); return t.fin.as_mut().unwrap(); }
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
            z: None, zM: None, zN: Some(JsNum(0.0)), staffZ: None, dep: Some(JsNum(0.0)), line: None, lineM: None, ebRef: None, own: None, pay: None, left: None,
        });
    }
    t.fin.as_mut().unwrap()
}

/// A FIRM'S ROW ON THE TOWN'S BOOKS (economy.rs), a month in $: its share of what its trade sells here, what it pays its people, its suppliers
/// and the taxman, its rent and interest, and what it holds and owes. A firm has these books and no others.
#[derive(Clone, Copy, Debug)]
pub struct Row { pub rev: f64, pub wages: f64, pub inputs: f64, pub tax: f64, pub rent: f64, pub interest: f64, pub cash: f64, pub debt: f64 }
/// Whether the tenant is a firm the economy keeps a row for (not a household, nor a stand-in for a whole trade)
fn keeps_row(t: &Tenant) -> bool { t.fid.is_some() && t.r#use.is_none_or(|u| matches!(u.as_str(), "office" | "retail" | "industrial")) }
/// The industries a tenant may be in, with their shares: its own once it has one
fn trades(t: &Tenant) -> Vec<(usize, f64)> {
    if let Some(i) = t.ind.map(|v| v.0).filter(|i| *i >= 0.0 && *i < tb::INDUSTRY_IDS.len() as f64) { return vec![(i as usize, 1.0)]; }
    let k = t.r#use.map_or("office", |u| u.as_str());
    let opts = get(tb::TRADE_TO_INDUSTRY, k).and_then(|m| get(m, t.sector.as_str())).filter(|o| !o.is_empty());
    let Some(opts) = opts else { return vec![(industry_index(get(tb::FLOOR_DEFAULT, k).unwrap()).unwrap(), 1.0)] };
    let w = opts.iter().fold(0.0, |a, o| a + o.1);
    opts.iter().filter_map(|(id, x)| industry_index(id).map(|i| (i, x / w))).collect()
}
/// WHAT A FIRM'S PLACE COSTS IT A YEAR at month `m`, $: its rent, once any free months are over, and the taxes and running costs its lease
/// passes on, which fall due from the first day. Every reader of a firm's books takes this one bill, the years the street grows before the
/// game opens included: a shop that cannot carry it closes there, not in the player's first year.
pub fn rent_bill(t: &Tenant, m: f64) -> f64 {
    let rent = if m >= t.freeUntilM.map_or(f64::NEG_INFINITY, |v| v.0) { t.rentPsf.0 * t.sf.0 } else { 0.0 };
    if keeps_row(t) { rent + t.expPsf.map_or(0.0, |v| v.0) * t.sf.0 } else { rent }
}
/// A FIRM'S YEAR AS ITS TRADE RUNS, until the town's economy has a row for it (the month it is founded, and the years the street grows before
/// the game opens): the same tables the economy opens on (BEA sales, pay, purchases and taxes a worker, at the town's wages).
/// (sales, payroll, purchases and taxes), $/yr, at `own` times the trade's sales a head. The trades here run short of staff, some more than
/// others: a job sells and is paid what it does in this town (economy.rs a_job_here).
fn trade_year(e: &Econ, t: &Tenant, own: f64) -> (f64, f64, f64) {
    let (heads, w) = (super::tenantmkt::tenant_heads(t), e.wageIdx.map_or(1.0, |v| v.0));
    let here = |v: fn(&crate::state::types::EcoDrive) -> &Option<Vec<JsNum>>, i: usize| e.eco.as_ref().and_then(|d| v(d).as_ref()?.get(i)).map_or(1.0, |v| v.0);
    let (mut rev, mut pay, mut other) = (0.0, 0.0, 0.0);
    for (i, x) in trades(t) {
        let r = x * heads * tb::INDUSTRY_OUT_PER_WORKER_K[i] * 1000.0 * w * own * here(|d| &d.sells, i);
        rev += r;
        pay += x * heads * tb::COMP_PER_WORKER_2023 * tb::INDUSTRY_WAGE_REL[i] * w * here(|d| &d.paid, i);
        other += r * (tb::IO_ROW_SUM[i] + tb::INDUSTRY_PRIMARY[i] + tb::INDUSTRY_PROD_TAX[i]);
    }
    (rev, pay, other)
}
/// THE OPENING'S BOOKS ON THE TOWN'S OWN STAFF. The street grows before its people are counted, on trades with every job filled. Once they
/// are, each firm reads its year anew: off its trade here, then off its own first month.
pub fn restate_opening_books(s: &mut crate::state::types::GameState) {
    let one = |t: &mut Tenant| if keeps_row(t) { if let Some(f) = t.fin.as_mut().filter(|f| f.own == Some(true)) {
        (f.revRef, f.ebRef, f.left, f.line, f.lineM) = (None, None, None, None, None);
    } };
    if let Some(r) = s.econ.streetRolls.as_mut() { for (_, r) in r.0.iter_mut() { r.t.iter_mut().for_each(one); } }
    for (_, h) in s.holdings.0.iter_mut() { h.tenants.iter_mut().for_each(one); }
    for x in s.econ.seekers.iter_mut().flatten() { x.t.iter_mut().for_each(one); }
}
/// A firm's books the day it opens: its trade's year, its own terms with a bank, and the cash its grade keeps. A firm that was here before the
/// game opened has the debt its earnings carry; a new one has its owners' money and borrows as it earns.
fn open_real_books(e: &Econ, t: &mut Tenant) {
    let (sector, credit) = (t.sector.as_str(), t.credit.0);
    let z3 = hash_normal(&format!("{}|{}|{}|l", t.name, number_to_string(t.startM.0), sector));
    let (rev, pay, other) = trade_year(e, t, 1.0);
    let rent = rent_bill(t, f64::INFINITY);
    let long = e.indexRate.0 / 100.0;
    let (p_lev, p_spread, p_float) = (profile(sector, "lev"), profile(sector, "spread"), profile(sector, "float"));
    let g_spread = grade(credit, "spread");
    let lev = min(p_lev * grade(credit, "lev") * exp(0.3 * z3),
        1.0 / ((long + p_spread + g_spread) * tb::LENDER_COVER * (if credit == 0.0 { 0.75 } else { 1.0 })));
    let (cash_m, year) = (grade(credit, "cashM"), rev - pay - other - rent);
    t.fin = Some(TenantFin {
        rev0: JsNum(rev), prod0: JsNum(1.0), cpi0: None, otherShare: JsNum((pay + other) / max(1e-9, rev)), revRef: None,
        cash: JsNum(cash_m * rev / 12.0), debt: JsNum(if e.eco.as_ref().is_none_or(|d| !(d.persons.0 > 0.0)) { lev * max(0.0, year) } else { 0.0 }),
        fixed: JsNum(long + p_spread + g_spread), spread: JsNum(p_spread + g_spread), float: JsNum(p_float), lev: JsNum(lev),
        cover: JsNum(99.0), liqM: JsNum(cash_m), margin: JsNum(year / max(1e-9, rev)),
        z: None, zM: None, zN: Some(JsNum(0.0)), staffZ: None, dep: None, line: None, lineM: None, ebRef: None,
        own: Some(true), pay: Some(JsNum(pay)), left: Some(JsNum(rev - pay - other)),
    });
}
/// What a firm's year leaves for rent once its people, suppliers, the taxman and its bank are paid, $/yr: off its own books, or its trade's year
/// for one not founded yet or whose books an older save kept apart. No limit for a tenant the economy keeps no books for.
pub fn left_for_rent(e: &Econ, t: &Tenant) -> f64 {
    if let Some(l) = t.fin.as_ref().and_then(|f| f.left) { return max(0.0, l.0); }
    if !keeps_row(t) { return f64::INFINITY; }
    let (rev, pay, other) = trade_year(e, t, 1.0);
    max(0.0, rev - pay - other)
}
/// What a firm pays its bank a year on what it owes: part at the short rate, part at the rate its loans were fixed at
pub fn own_rate(e: &Econ, f: &TenantFin) -> f64 {
    let short = e.nat.as_ref().map_or(4.0, |n| n.policy.0) / 100.0;
    f.float.0 * (short + f.spread.0) + (1.0 - f.float.0) * f.fixed.0
}
/// What a bank asks today of an ordinary firm of this covenant (`sector`: its trade's own spread, or the mean of all), a year
pub fn usual_rate(e: &Econ, sector: Option<&str>, credit: f64) -> f64 {
    let sp = sector.map_or_else(|| tb::FIRM_PROFILE.iter().fold(0.0, |a, (k, _)| a + profile(k, "spread")) / tb::FIRM_PROFILE.len() as f64, |k| profile(k, "spread"));
    e.indexRate.0 / 100.0 + sp + grade(credit, "spread")
}
/// WHAT MONEY COSTS A FIRM, a year, for a cheque of `bill` $: off its own books. What it holds over a month's costs (under that it draws on its
/// line, `line_draw`) it can spend: that would have paid down its loans, or sat at the short rate. The rest it borrows today, part at
/// the short rate and part at the long, over both its bank's spread for it.
pub fn money_rate(e: &Econ, t: &Tenant, bill: f64) -> f64 {
    let Some(f) = t.fin.as_ref() else { return usual_rate(e, Some(t.sector.as_str()), t.credit.0) };
    let short = e.nat.as_ref().map_or(4.0, |n| n.policy.0) / 100.0;
    let borrow = f.float.0 * (short + f.spread.0) + (1.0 - f.float.0) * (e.indexRate.0 / 100.0 + f.spread.0);
    let spare = if f.liqM.0 > 1.0 { max(0.0, f.cash.0) * (1.0 - 1.0 / f.liqM.0) } else { 0.0 };
    if !(spare > 0.0) || !(bill > 0.0) { return borrow; }
    let owed = min(1.0, max(0.0, f.debt.0) / spare);
    let idle = owed * own_rate(e, f) + (1.0 - owed) * short;
    let own = min(1.0, spare / bill);
    own * idle + (1.0 - own) * borrow
}
/// How far a firm's sales a head stand from its trade's, in logs: its own fortunes, less what its staff have followed them
pub fn sales_a_head(f: &TenantFin) -> f64 { f.z.map_or(0.0, |v| v.0) - log(max(1e-6, f.staffZ.map_or(1.0, |v| v.0))) }

/// THE GOOD AND BAD YEARS OF OFFICE COMPANIES AND SHEDS LAST. What a US workplace's staff gains or loses for good fades by 5% a year: 0.9489 of
/// it is there a year on (Pugsley, Sedlacek and Sterk, "The Nature of Firm Growth", CFM Discussion Paper 2017-37, Table 1, the shocks after it opens:
/// https://www.lse.ac.uk/CFM/assets/pdf/CFM-Discussion-Papers-2017/CFMDP2017-37-Paper.pdf). It covers nearly every private employer of every
/// trade, each measured against its own four digit industry. A year's shocks measure 0.2554 there and 0.26 here (Z_SIG), so only how fast they fade
/// was wrong: at Z_RHO, 17% a year. Of US workplaces with 20 to 99 people that stay open, sheds cut 8.2% of their jobs in a year (Census Bureau, Business
/// Dynamics Statistics 2023, 2000 to 2019: https://www2.census.gov/programs-surveys/bds/tables/time-series/2023/bds2023_sec_iez.csv, sectors 31 to
/// 33, 42 and 48 to 49): 6.3% here at Z_RHO, 9.0% now. Shops cut 8.7% there and 4.8% here, and keep Z_RHO all the same: at this one they
/// come nearer (7.0%), but keep 68% of their space at a lease's end where they kept 73%, and in life about 90%.
const FIRM_Z_RHO: f64 = 0.995638; // 0.9489 ^ (1 / 12)
/// Whether a firm's good and bad years last. (`grows`: the street a new town opens on, grown with the offices' alone lasting, stays as it is.)
pub(super) fn years_last(t: &Tenant, grows: bool) -> bool { match t.r#use.map_or("office", |u| u.as_str()) { "office" => true, "industrial" => !grows, _ => false } }

/// tickTenantFin (tenantBooks.ts): a month of the tenant's books.
pub fn tick_tenant_fin(e: &mut Econ, t: &mut Tenant, rent_due_yr: f64, credit_open: f64, row: Option<Row>, grows: bool) {
    tenant_fin(e, t);
    tick_open_books(e, t, rent_due_yr, credit_open, row, grows);
}
/// tick_tenant_fin for a tenant whose books are open: it reads the economy and writes the tenant alone. `row`: the firm's own row of the
/// town's books, whose month it is read off; without one yet, its trade's ordinary year.
pub(super) fn tick_open_books(e: &Econ, t: &mut Tenant, rent_due_yr: f64, credit_open: f64, row: Option<Row>, grows: bool) {
    let real = keeps_row(t);
    if let (true, Some(r), Some(f)) = (real, row, t.fin.as_mut().filter(|f| f.own.is_none())) {
        // an older save's firm: the town's books take over, its line struck again on what it really earns
        (f.own, f.line, f.lineM, f.ebRef, f.revRef) = (Some(true), None, None, None, None);
        f.rev0 = JsNum(12.0 * r.rev);
    }
    let sector = t.sector.as_str();
    let rho = if years_last(t, grows) { FIRM_Z_RHO } else { tb::Z_RHO };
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
        f.z = Some(JsNum(rho * f.z.map_or(0.0, |v| v.0) + tb::Z_SIG * zg * draw + link));
        f.zM = Some(JsNum(mth));
        if let Some(n) = f.zN.as_mut() { n.0 += 1.0; }
    }
    let sig = tb::Z_SIG * zg;
    let zn = f.zN.map_or(f64::INFINITY, |v| v.0);
    let own = exp(f.z.map_or(0.0, |v| v.0) - 0.5 * sig * sig * (1.0 - super::pows::pow(rho, 2.0 * zn)) / (1.0 - rho * rho));
    if real && (row.is_some() || f.own.is_some()) { real_month(e, t, rent_due_yr, credit_open, own, row); return; }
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

/// A MONTH OF A FIRM'S REAL BOOKS. With a row, everything is read off it: the economy has already moved the money (economy.rs, every firm's
/// month), and the bank's line is struck here for the months to come. Without one, the firm's trade's year at `own` times its sales a head,
/// and the money moves here by the economy's own rules.
fn real_month(e: &Econ, t: &mut Tenant, rent_due_yr: f64, credit_open: f64, own: f64, row: Option<Row>) {
    let mth = e.m.map_or(0.0, |v| v.0);
    let long = e.indexRate.0 / 100.0;
    let deposit = t.deposit.map_or(0.0, |v| v.0);
    let staff_z = t.fin.as_ref().unwrap().staffZ.map_or(1.0, |v| v.0);
    let (rev, pay, other, rent) = match row {
        Some(r) => (12.0 * r.rev, 12.0 * r.wages, 12.0 * (r.inputs + r.tax), 12.0 * r.rent),
        None => { let (rev, pay, other) = trade_year(e, t, own / max(1e-6, staff_z)); (rev, pay, other, rent_due_yr) }
    };
    let f = t.fin.as_mut().unwrap();
    f.fixed.0 += (long + f.spread.0 - f.fixed.0) / 60.0;
    let rate = own_rate(e, f);
    let slow = |was: Option<JsNum>, now: f64| Some(JsNum(was.map_or(now, |w| w.0 + (now - w.0) / 12.0)));
    let interest = match row { Some(r) => 12.0 * r.interest, None => f.debt.0 * rate };
    let ebitda = rev - pay - other - rent;
    f.revRef = slow(f.revRef, rev);
    f.ebRef = slow(f.ebRef, ebitda);
    f.pay = Some(JsNum(pay));
    f.dep = Some(JsNum(deposit));
    let costs_m = (pay + other + rent + interest) / 12.0;
    let app = appetite_of_window(credit_open);
    if f.line.is_none() || f.lineM.is_none() || mth - f.lineM.unwrap().0 >= 12.0 || mth < f.lineM.unwrap().0 {
        f.line = Some(JsNum(lender_debt_cap(f.lev.0 * 1.5, rate / 1.5, f.ebRef.unwrap().0, app)));
        f.lineM = Some(JsNum(mth));
    }
    // (the first reading on an older save: the bank writes off what is over the line this same month, economy.rs tick_firms)
    let owed = match row { Some(_) if f.left.is_none() => min(interest, max(0.0, f.line.unwrap().0) * rate), _ => interest };
    f.left = slow(f.left, rev - pay - other - owed);
    match row {
        Some(r) => { f.cash = JsNum(r.cash); f.debt = JsNum(r.debt); }
        None => {
            f.cash.0 += (ebitda - interest - tb::CORP_TAX * max(0.0, ebitda - interest)) / 12.0;
            let target = lender_debt_cap(f.lev.0, rate, ebitda, app);
            if f.debt.0 < target { let l = (target - f.debt.0) / tb::DEBT_ADJ_M; f.debt.0 += l; f.cash.0 += l; }
            else if f.cash.0 > tb::ECON_CASH_KEEP_M * costs_m { let r = min((f.cash.0 - tb::ECON_CASH_KEEP_M * costs_m) * 0.5, f.debt.0 - target); f.debt.0 -= r; f.cash.0 -= r; }
            if f.cash.0 > tb::ECON_CASH_KEEP_M * costs_m { f.cash.0 -= (f.cash.0 - tb::ECON_CASH_KEEP_M * costs_m) * tb::PAYOUT_M; }
            let d = line_draw(f.cash.0, f.debt.0, f.line.unwrap().0, costs_m);
            f.debt.0 += d; f.cash.0 += d;
        }
    }
    f.cover = JsNum(if interest > 0.0 { ebitda / interest } else if ebitda > 0.0 { 99.0 } else { -1.0 });
    f.liqM = JsNum(f.cash.0 / max(1e-9, costs_m));
    f.margin = JsNum(ebitda / max(1e-9, rev));
}
/// What a firm short of a month's costs draws on its line (economy.rs draws it the same way)
pub fn line_draw(cash: f64, debt: f64, line: f64, costs_m: f64) -> f64 {
    if cash < costs_m && debt < line { min(line - debt, costs_m * tb::ECON_CASH_KEEP_M) } else { 0.0 }
}

/// What a tenant is short of in a year, $, with `bill` $ a year for its space: under nothing, it makes money. (The lesser, the greater)
/// of this month's rate and the past year's: one bad month passes, and so does a bad year that has turned.
fn short_yr(e: &Econ, t: &Tenant, f: &TenantFin, bill: f64) -> (f64, f64) {
    let earns = f.margin.0 * f.revRef.map_or(f.rev0.0, |v| v.0);
    let now = bill - rent_bill(t, e.m.map_or(0.0, |v| v.0)) - earns + f.debt.0 * own_rate(e, f);
    let year = f.left.map_or(now, |left| bill - left.0);
    (min(now, year), max(now, year))
}
/// What it has to go on with, $: its cash and what is left of its line
fn has(f: &TenantFin) -> f64 { max(0.0, f.cash.0) + f.line.map_or(0.0, |l| max(0.0, l.0 - f.debt.0)) }
/// HOW MANY MONTHS A TENANT'S MONEY LASTS with `bill` $ a year for its space, as its books stand: infinity for one that makes money.
/// Read off this month alone it told nobody much: of the tenants it gave six months to a year, in three saved towns, one in three was gone
/// within the year. Where the past year said so too, 85% were.
pub fn lasts_m(e: &Econ, t: &Tenant, bill: f64) -> f64 { lasts(e, t, bill, |s| s.0) }
/// The same by the harder of the two rates: how long it lasts at the least.
pub fn lasts_least_m(e: &Econ, t: &Tenant, bill: f64) -> f64 { lasts(e, t, bill, |s| s.1) }
fn lasts(e: &Econ, t: &Tenant, bill: f64, of: fn((f64, f64)) -> f64) -> f64 {
    let Some(f) = t.fin.as_ref() else { return f64::INFINITY };
    let short = of(short_yr(e, t, f, bill));
    if short > 0.0 { has(f) / short * 12.0 } else { f64::INFINITY }
}
/// WHEN A TENANT IS IN TROUBLE: its money will not last a year. That is when a company's own accounts have to doubt that it can go on (FASB
/// ASU 2014-15, Going Concern: obligations falling due within one year, https://storage.fasb.org/ASU%202014-15.pdf) [S].
pub const DOUBT_M: f64 = 12.0;
/// The rent, $ a foot, at which its money lasts `months` more by the kinder rate; none where no rent would do it. (What a tenant asks is
/// what it may get. In two saved towns 3 of 68 asked for more than 60% off so, 17 of 63 by the middle of the two rates, 19 of 60 by the
/// harder; of those granted 44%, 27% and 11% were gone within the year all the same, and of those refused about 80%.)
pub fn rent_to_last(e: &Econ, t: &Tenant, m: f64, months: f64) -> Option<f64> {
    let f = t.fin.as_ref()?;
    let cut = (short_yr(e, t, f, rent_bill(t, m)).0 - has(f) / max(1.0, months) * 12.0) / max(1.0, t.sf.0);
    (cut < t.rentPsf.0).then_some(t.rentPsf.0 - max(0.0, cut))
}

/// tenantInsolvent (tenantBooks.ts): out of cash, its line drawn.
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
        tick_tenant_fin(e, t, due, credit_idx, None, false);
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
            tick_tenant_fin(e, t, due, open, None, false);
        }
    }
    e.streetRolls = Some(rolls);
}

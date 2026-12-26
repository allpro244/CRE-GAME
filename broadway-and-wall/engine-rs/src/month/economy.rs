//! economy.ts, the month's second half: the money (`tickEconomy`), and the
//! month as the engine will read it (`economyToEngine`), with what they call
//! of sfc.ts (the ledger), households.ts (the register's money and labour)
//! and market.ts (the lenders). Ported value for value: the same operations
//! in the same order, so the same doubles.
#![allow(non_snake_case)]
use crate::fxhash::FxMap;

use crate::fmath::{exp, log, pow};
use crate::fmt::{number_to_string, to_fixed, to_locale_string};
use crate::jsnum::{fixed, imul, max, min, round, to_int32};
use crate::state::whole;
use crate::state::types::{
    ConstructionDemand, EcoDrive, EcoDriveAges, EcoDriveBuyersItem, EcoDriveIsland, EcoDriveTradeEntry, Econ, EconEco0,
    EconomyMonth, EconomyMonthHealth, EconomyState, EconomyStateEma, EconomyStateIhItem, FirmColumns, GameState, Ledger,
    Posted, WhyEventA,
};
use crate::state::{JsMap, JsNum, Nullable, TypedArray};
use super::tables::{self as tb, get};
use super::why::{why, why_once, Ev};
use super::why_econ::why_exports;

/// N_IND: the industries.
const N: usize = tb::INDUSTRY_IDS.len();
/// N_IND, for the month's opening (migrateEconomy's guard).
pub const N_IND: usize = N;
const FLOORS: [&str; 3] = ["office", "retail", "industrial"];
const NO_SEC: f64 = 255.0;

fn jsv(v: &[f64]) -> Vec<JsNum> { v.iter().map(|x| JsNum(*x)).collect() }
fn fv(v: &[JsNum]) -> Vec<f64> { v.iter().map(|x| x.0).collect() }
/// `arr[i]` on a plain array: undefined (NaN in arithmetic) past its end.
fn at(v: &[JsNum], i: usize) -> f64 { v.get(i).map_or(f64::NAN, |x| x.0) }
/// `arr[i]` on a Float64Array the step made: the same.
fn atf(v: &[f64], i: usize) -> f64 { v.get(i).copied().unwrap_or(f64::NAN) }
fn opt(v: Option<JsNum>, d: f64) -> f64 { v.map_or(d, |x| x.0) }
fn pay_split(k: &str) -> f64 { get(tb::PAY_SPLIT, k).unwrap() }
pub(super) fn industry_index(id: &str) -> usize { tb::INDUSTRY_IDS.iter().position(|x| *x == id).expect("an industry") }
/// A firm column index (a Uint8Array's value) as an index.
fn ix(x: f64) -> usize { x as usize }

// ---------------------------------------------------------------- sfc.ts: the ledger
/// A named agent (string) or a slot (number).
#[derive(Clone, Copy)]
pub enum Acc<'a> { Named(&'a str), Slot(usize) }
use Acc::{Named, Slot};
const HH: Acc = Named("hh");
const GOV: Acc = Named("gov");
const BANK: Acc = Named("bank");
const LAND: Acc = Named("land");
const ROW: Acc = Named("row");
const MKT: Acc = Named("mkt");

fn class_of<'a>(L: &'a Ledger, a: Acc<'a>) -> &'a str { match a { Slot(_) => &L.slot.cls, Named(k) => k } }
/// Where a payment's giver, taker and flow stand in their maps, found the first time it is made. For one payment made
/// again and again (the same named agents and key): the maps only grow.
type Stood = [usize; 3];
const UNSEEN: Stood = [usize::MAX; 3];
/// `o[k] = (o[k] ?? 0) + v`; `at` is where `k` stands, past the end where it is still to be found.
fn add_in(m: &mut JsMap<JsNum>, k: &str, v: f64, at: &mut usize) {
    if *at >= m.0.len() {
        *at = m.position(k).unwrap_or_else(|| { m.set(k, JsNum(0.0)); m.position(k).unwrap() });
    }
    debug_assert_eq!(m.0[*at].0, k);
    m.0[*at].1.0 += v;
}
fn add_to(L: &mut Ledger, a: Acc, v: f64, at: &mut usize) { match a { Slot(n) => L.slot.cash.add(n, v), Named(k) => add_in(&mut L.bal, k, v, at) } }
/// transfer (sfc.ts): the one way money moves.
pub fn transfer(L: &mut Ledger, from: Acc, to: Acc, amount: f64, what: &str, key: Option<&str>) { transfer_at(L, from, to, amount, what, key, &mut { UNSEEN }) }
/// `transfer`, for a payment made firm after firm.
fn transfer_at(L: &mut Ledger, from: Acc, to: Acc, amount: f64, what: &str, key: Option<&str>, at: &mut Stood) {
    if !amount.is_finite() {
        let fs = match from { Slot(n) => n.to_string(), Named(k) => k.to_string() };
        let ts = match to { Slot(n) => n.to_string(), Named(k) => k.to_string() };
        panic!("sfc.transfer: non-finite amount {} {fs}>{ts}:{what}", number_to_string(amount));
    }
    if amount == 0.0 { return; }
    add_to(L, from, -amount, &mut at[0]);
    add_to(L, to, amount, &mut at[1]);
    match key {
        Some(k) => add_in(&mut L.flow, k, amount, &mut at[2]),
        None => { let k = format!("{}>{}:{what}", class_of(L, from), class_of(L, to)); add_in(&mut L.flow, &k, amount, &mut at[2]); }
    }
    L.n = JsNum(L.n.0 + 1.0);
}
pub fn cash_of(L: &Ledger, a: Acc) -> f64 { match a { Slot(n) => L.slot.cash.get(n), Named(k) => L.bal.get(k).map_or(0.0, |x| x.0) } }
pub fn debt_of(L: &Ledger, a: Acc) -> f64 { match a { Slot(n) => L.slot.debt.get(n), Named(k) => L.loans.get(k).map_or(0.0, |x| x.0) } }
fn add_debt(L: &mut Ledger, a: Acc, v: f64) {
    match a {
        Slot(n) => L.slot.debt.add(n, v),
        Named(k) => add_in(&mut L.loans, k, v, &mut { usize::MAX }),
    }
}
fn lend(L: &mut Ledger, b: Acc, amount: f64, key: Option<&str>, at: &mut Stood) {
    if !(amount > 0.0) { return; }
    transfer_at(L, BANK, b, amount, "loan", key, at);
    add_debt(L, b, amount);
}
fn repay(L: &mut Ledger, b: Acc, amount: f64, key: Option<&str>, at: &mut Stood) {
    let a = min(amount, debt_of(L, b));
    if !(a > 0.0) { return; }
    transfer_at(L, b, BANK, a, "repay", key, at);
    add_debt(L, b, -a);
}
pub fn sell_bond(L: &mut Ledger, holder: &str, amount: f64) {
    if !(amount > 0.0) { return; }
    transfer(L, Named(holder), GOV, amount, "bonds", None);
    let b = L.bonds.get(holder).map_or(0.0, |x| x.0);
    L.bonds.set(holder, JsNum(b + amount));
}
fn slot_n(L: &Ledger) -> usize { L.slot.n.0 as usize }
pub fn ledger_sum(L: &Ledger) -> f64 {
    let mut s = 0.0;
    for (_, v) in &L.bal.0 { s += v.0; }
    for i in 0..slot_n(L) { s += L.slot.cash.get(i); }
    s
}
pub fn ledger_gross(L: &Ledger) -> f64 {
    let mut s = 0.0;
    for (_, v) in &L.bal.0 { s += v.0.abs(); }
    for i in 0..slot_n(L) { s += L.slot.cash.get(i).abs(); }
    s
}

// ---------------------------------------------------------------- market.ts: the lenders
/// shortIndexOf (market.ts), with regime.ts shortIndexFor.
pub fn short_index_of(e: &Econ) -> f64 {
    if let Some(v) = e.shortIndex { return v.0; }
    if let Some(n) = e.nat.as_ref() {
        let (policy, c) = (n.policy.0, e.creditIdx.0);
        return fixed(max(0.05, policy + 0.15 + 0.75 * max(0.0, 1.0 - c)), 2);
    }
    max(0.05, e.indexRate.0 - 1.40)
}
pub fn appetite_of_window(c: f64) -> f64 { max(0.0, (c - tb::CREDIT_SHUT) / (1.0 - tb::CREDIT_SHUT)) }
pub fn lender_debt_cap(lev: f64, rate: f64, ebitda_yr: f64, appetite: f64) -> f64 {
    let a = max(0.0, appetite);
    min(lev * a, a / (max(0.01, rate) * tb::LENDER_COVER)) * max(0.0, ebitda_yr)
}

// ---------------------------------------------------------------- households.ts: the register, read
fn reg_a(s: &GameState) -> Option<&crate::state::types::HouseholdArrays> {
    let r = s.households.as_ref()?;
    // (a packed register is unpacked in place first: not yet ported, and a live state carries its arrays)
    Some(r.a.as_ref().expect("households: a packed register (unpackHouseholds) is not ported to Rust"))
}
/// `add` told each of `n` rows' `terms` in the rows' order, the terms worked out on the lanes some thousands of rows at a
/// time: every sum adds the same numbers in the same order as one loop over the rows. A term a row does not have is 0,
/// which leaves a running sum's bits as they are (one that starts at 0 is never -0).
fn each_row<R: Send>(n: usize, terms: impl Fn(usize) -> R + Sync, mut add: impl FnMut(R)) {
    const ROWS: usize = 16384;
    for from in (0..n).step_by(ROWS) { for t in super::lanes::each(ROWS.min(n - from), 1024, |i| terms(from + i)) { add(t); } }
}
/// taxRate (households.ts), with homeprice.ts medianIncome.
fn tax_rate(gross: f64, e: &Econ) -> f64 {
    if !(gross > 0.0) { return 0.0; }
    let med = tb::HH_INCOME_REF * opt(e.wageIdx, 1.0);
    let z = log(gross / max(1.0, med)) / tb::INCOME_SIGMA;
    let (zs, tr) = (tb::TAX_Z, tb::TAX_RATES);
    if z <= zs[0] { return tr[0]; }
    if z >= zs[4] { return tr[4]; }
    let mut i = 0;
    while z > zs[i + 1] { i += 1; }
    tr[i] + (tr[i + 1] - tr[i]) * (z - zs[i]) / (zs[i + 1] - zs[i])
}
pub struct HouseholdMoney {
    pub wages: f64, pub pensions: f64, pub ui: f64, pub tax: f64, pub tax_local: f64, pub rent: f64, pub mortgage: f64,
    pub property_tax: f64, pub home_insurance: f64, pub spend: f64, pub households: f64, pub persons: f64, pub owner_value: f64,
    pub spend_cat: JsMap<JsNum>, pub transfers: f64,
}
/// householdMoney (households.ts): the register's month in money, weighted.
pub fn household_money(s: &GameState) -> Option<HouseholdMoney> {
    let r = s.households.as_ref()?;
    let a = reg_a(s)?;
    let e = &s.econ;
    let books = s.economy.as_ref().and_then(|E| E.cur.as_ref()).is_some_and(|c| c.m.0 == s.month.0);
    let (mut wages, mut pensions, mut ui, mut tax, mut tax_local, mut rent, mut mortgage, mut owner_cost, mut hh, mut persons, mut owner_value) =
        (0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
    // a slot's month, and what it adds to the wages, the pensions and the unemployment insurance
    let slot = |x: f64, wage: f64, un: f64, w: f64| -> (f64, [f64; 3]) {
        if x == tb::EMP_NONE || (books && x == tb::EMP_OTHER) { return (0.0, [0.0; 3]); }
        if x == tb::EMP_RETIRED { return (wage / 12.0, [0.0, w * wage / 12.0, 0.0]); }
        if x == tb::EMP_UNEMP { let v = if un <= tb::UI_MONTHS { (tb::UI_REPLACE * wage) / 12.0 } else { 0.0 }; return (v, [0.0, 0.0, w * v]); }
        (wage / 12.0, [w * wage / 12.0, 0.0, 0.0])
    };
    each_row(r.n.0 as usize, |i| {
        let w = a.wt.get(i);
        let (g1, s1) = slot(a.emp1.get(i), a.wage1.get(i), a.un1.get(i), w);
        let (g2, s2) = slot(a.emp2.get(i), a.wage2.get(i), a.un2.get(i), w);
        let (g3, s3) = slot(a.emp3.get(i), a.wage3.get(i), a.un3.get(i), w);
        let gross = g1 + g2 + g3;
        let t = tax_rate(gross * 12.0, e);
        let ten = a.ten.get(i);
        let own = ten == tb::TEN_OWN;
        ([s1, s2, s3], [w, w * (a.adults.get(i) + a.kids.get(i)), w * gross * t, w * gross * tb::STATE_LOCAL_TAX,
            if ten == tb::TEN_RENT || ten == tb::TEN_MAINLAND { w * a.rent.get(i) } else { 0.0 },
            if own && a.mort.get(i) > 0.0 { w * a.mortPmt.get(i) } else { 0.0 },
            if own { w * (tb::TAX_INS / 12.0) * a.hval.get(i) } else { 0.0 }, if own { w * a.hval.get(i) } else { 0.0 }])
    }, |(slots, t)| {
        for s in slots { wages += s[0]; pensions += s[1]; ui += s[2]; }
        hh += t[0]; persons += t[1]; tax += t[2]; tax_local += t[3]; rent += t[4]; mortgage += t[5]; owner_cost += t[6]; owner_value += t[7];
    });
    let spend_cat = r.flow.spendCat.clone().unwrap_or_else(|| {
        let mut m = JsMap::new();
        for k in ["groceries", "goods", "eatingOut", "services", "health", "education"] { m.set(k, JsNum(0.0)); }
        m
    });
    Some(HouseholdMoney {
        wages, pensions, ui, tax, tax_local, rent, mortgage, property_tax: owner_cost * (0.9 / 1.4), home_insurance: owner_cost * (0.5 / 1.4),
        spend: r.flow.spend.0, households: hh, persons, owner_value, spend_cat, transfers: opt(r.flow.transfers, 0.0),
    })
}
/// The people in `household_money`, alone.
fn register_persons(s: &GameState) -> f64 {
    let (Some(r), Some(a)) = (s.households.as_ref(), reg_a(s)) else { return 0.0 };
    (0..r.n.0 as usize).fold(0.0, |t, i| t + a.wt.get(i) * (a.adults.get(i) + a.kids.get(i)))
}
/// isPlaced (households.ts)
fn is_placed(x: f64) -> bool { x >= 0.0 || x < tb::EMP_OFF }
/// registerPayroll (households.ts): each industry's payroll and earners, as its earners are paid.
pub fn register_payroll(s: &GameState) -> Option<(Vec<f64>, Vec<f64>)> {
    let r = s.households.as_ref()?;
    let a = reg_a(s)?;
    let (mut wages, mut earners) = (vec![0.0; N], vec![0.0; N]);
    each_row(r.n.0 as usize, |i| {
        let w = a.wt.get(i);
        (w, [(&a.emp1, &a.ind1, &a.wage1), (&a.emp2, &a.ind2, &a.wage2), (&a.emp3, &a.ind3, &a.wage3)].map(|(emp, ind, wage)| {
            let k = ind.get(i);
            // (a Float64Array written past its end keeps nothing)
            if is_placed(emp.get(i)) && k != tb::IND_NONE && ix(k) < N { (ix(k), w * wage.get(i) / 12.0) } else { (N, 0.0) }
        }))
    }, |(w, slots)| for (k, pay) in slots { if k < N { wages[k] += pay; earners[k] += w; } });
    Some((wages, earners))
}
pub struct RegisterLabour {
    pub employed: f64, pub unemployed: f64, pub lf: f64, pub persons: f64, pub households: f64,
    pub kids: f64, pub work: f64, pub old: f64,
    pub island_renters: f64, pub mainland_renters: f64, pub owners: f64, pub doubled: f64, pub island_persons: f64, pub island_kids: f64,
}
/// registerLabour (households.ts): the register's people and its labour force, weighted.
pub fn register_labour(s: &GameState) -> Option<RegisterLabour> {
    let r = s.households.as_ref()?;
    let a = reg_a(s)?;
    let mut o = RegisterLabour { employed: 0.0, unemployed: 0.0, lf: 0.0, persons: 0.0, households: 0.0, kids: 0.0, work: 0.0, old: 0.0,
        island_renters: 0.0, mainland_renters: 0.0, owners: 0.0, doubled: 0.0, island_persons: 0.0, island_kids: 0.0 };
    each_row(r.n.0 as usize, |i| {
        let w = a.wt.get(i);
        let (ad, k) = (a.adults.get(i), a.kids.get(i));
        let couple = min(ad, if a.partner.get(i) == 1.0 { 2.0 } else { 1.0 });
        let slot = |x: f64| if x == tb::EMP_NONE || x == tb::EMP_RETIRED { 0u8 } else if x == tb::EMP_UNEMP { 1 } else { 2 };
        ([w, w * (ad + k), w * k, w * couple, w * (ad - couple)], a.age.get(i) >= 65.0, a.oAge.get(i) >= 65.0, a.ten.get(i),
            [slot(a.emp1.get(i)), slot(a.emp2.get(i)), slot(a.emp3.get(i))])
    }, |([w, persons, kids, couple, oth], old, o_old, t, slots)| {
        o.households += w;
        o.persons += persons;
        o.kids += kids;
        if old { o.old += couple; } else { o.work += couple; }
        if o_old { o.old += oth; } else { o.work += oth; }
        if t == tb::TEN_RENT { o.island_renters += w; o.island_persons += persons; o.island_kids += kids; }
        else if t == tb::TEN_MAINLAND { o.mainland_renters += w; }
        else if t == tb::TEN_OWN { o.owners += w; }
        else { o.doubled += w; }
        for x in slots { if x == 1 { o.unemployed += w; } else if x == 2 { o.employed += w; } }
    });
    o.lf = o.employed + o.unemployed;
    Some(o)
}
// ---------------------------------------------------------------- per-industry money
/// perHead: output per head and pay per head, a month.
fn per_head(w: f64) -> (Vec<f64>, Vec<f64>) {
    let (mut opw, mut pay) = (vec![0.0; N], vec![0.0; N]);
    for i in 0..N {
        opw[i] = tb::INDUSTRY_OUT_PER_WORKER_K[i] * 1000.0 * w / 12.0;
        pay[i] = tb::COMP_PER_WORKER_2023 * tb::INDUSTRY_WAGE_REL[i] * w / 12.0;
    }
    (opw, pay)
}
/// The built class an industry's space rents at (marketRent, natRentPerHead).
fn space_class(i: usize) -> &'static str {
    let sp = tb::INDUSTRY_SPACE[i];
    if sp == "retail" { "retail" } else if sp.starts_with("industrial") { "industrial" } else { "office" }
}
fn market_rent(s: &GameState, i: usize) -> f64 { s.econ.rentIdx.get(space_class(i)).map_or(0.0, |x| x.0) }
fn rent_per_head(s: &GameState, i: usize, opw: &[f64]) -> f64 {
    let off = tb::INDUSTRY_OFF_FLOOR[i];
    (1.0 - off) * tb::INDUSTRY_SF_PER_WORKER[i] * market_rent(s, i) / 12.0 + off * opw[i] * tb::INDUSTRY_RENT[i]
}
fn nat_rent_per_head(s: &GameState, i: usize, opw_nat: &[f64]) -> f64 {
    let off = tb::INDUSTRY_OFF_FLOOR[i];
    let e = &s.econ;
    let nat_p = opt(e.priceLevel, 1.0) * max(0.1, e.natCpi.or(e.cpi).map_or(1.0, |x| x.0));
    (1.0 - off) * tb::INDUSTRY_SF_PER_WORKER[i] * get(tb::RENT_BASE, space_class(i)).unwrap() * nat_p / 12.0 + off * opw_nat[i] * tb::INDUSTRY_RENT[i]
}
/// spendVector: what the households bought, by industry.
fn spend_vector(online: (f64, f64), cat: &JsMap<JsNum>) -> Vec<f64> {
    let mut v = vec![0.0; N];
    let (goods, groceries) = online;
    let mut total = 0.0;
    for (c, bridge) in tb::SPEND_BRIDGE {
        let sh = cat.get(c).map_or(0.0, |x| x.0);
        total += sh;
        let o = if *c == "groceries" { groceries } else if *c == "goods" { goods } else { 0.0 };
        for (k, x) in *bridge {
            if *k == "primary" { continue; }
            let i = industry_index(k);
            let d = sh * x;
            if o > 0.0 && tb::IND_RETAIL.iter().any(|r| *r as usize == i) {
                v[i] += d * (1.0 - o);
                v[tb::IND_ONLINE as usize] += d * o;
            } else { v[i] += d; }
        }
    }
    let _ = total;
    v
}
/// onlineOf: (goods, groceries).
fn online_of(e: &Econ) -> (f64, f64) {
    if let Some(c) = e.onlineCat.as_ref() { return (c.goods.0, c.groceries.0); }
    let o = max(0.0, min(1.0, opt(e.online, 0.0)));
    (o, o)
}
/// inputSplit: each industry's purchases per $ of output, local and leaking.
fn input_split(rpc: &[f64]) -> (Vec<f64>, Vec<f64>) {
    let (mut loc, mut imp) = (vec![0.0; N], vec![0.0; N]);
    for i in 0..N {
        let mut l = 0.0;
        for j in 0..N { l += tb::IO_A_FLAT[i * N + j] * atf(rpc, j); }
        loc[i] = l;
        imp[i] = tb::IO_ROW_SUM[i] - l + tb::INDUSTRY_PRIMARY[i];
    }
    (loc, imp)
}
/// solve: x = rpc . (A'x + f) + X, by fixed-point iteration. (x, iters)
fn solve(rpc: &[f64], f: &[f64], X: &[f64], x0: Option<&[f64]>) -> (Vec<f64>, f64) {
    let mut x = vec![0.0; N];
    let mut nx = vec![0.0; N];
    for i in 0..N { x[i] = match x0.and_then(|v| v.get(i)) { Some(v) => *v, None => X[i] + f[i] }; }
    let mut it = 0;
    while it < 200 {
        let mut worst = 0.0;
        for j in 0..N {
            let mut d = f[j];
            for i in 0..N { d += tb::IO_A_FLAT[i * N + j] * x[i]; }
            nx[j] = atf(rpc, j) * d + X[j];
            worst = max(worst, (nx[j] - x[j]).abs() / max(1.0, nx[j]));
        }
        std::mem::swap(&mut x, &mut nx);
        if worst < 1e-12 { break; }
        it += 1;
    }
    (x, (it + 1) as f64)
}
/// financing: the trade whose books an industry's firms keep, (lev, spread); None for a city department.
fn financing(i: usize) -> Option<(f64, f64)> {
    let like = tb::INDUSTRY_FINANCE_LIKE[i];
    if like.is_empty() { return None; }
    let p = get(tb::FIRM_PROFILE, like)?;
    Some((get(p, "lev").unwrap(), get(p, "spread").unwrap()))
}
/// An industry's orders on the nation's business cycle since the game opened, in logs.
pub(super) fn nation_cycle(e: &Econ, E: &EconomyState, j: usize) -> f64 {
    let gap = e.nat.as_ref().and_then(|n| n.gap).map_or(0.0, |x| x.0);
    tb::INDUSTRY_CYCLE_BETA[j] * tb::NAT_SALES_PER_GAP * (gap - opt(E.gap0, 0.0))
}
/// exportHeads: an industry's exports this month, in heads.
fn export_heads(s: &GameState, E: &EconomyState, j: usize) -> f64 {
    let e = &s.econ;
    let cyc = nation_cycle(e, E, j);
    let fx = if tb::INDUSTRY_GROUP[j] == "making" { opt(e.manufIdx, 1.0) / max(1e-6, E.manuf0.0) } else { 1.0 };
    let o = |v: &Option<Vec<JsNum>>| v.as_ref().and_then(|a| a.get(j)).map_or(0.0, |x| x.0);
    o(&E.XJ0) * exp(o(&E.lnNat) + o(&E.lnShare) + opt(E.swanLn, 0.0) + o(&E.swanInd) + cyc) * fx
}
/// buildingSpend: what the town spends a month on building the pipeline.
fn building_spend(s: &GameState) -> f64 {
    let e = &s.econ;
    let mut out = 0.0;
    for k in super::appr::BUILT_CLASSES {
        let sf = e.pipeline.get(k).map_or(0.0, |x| x.0);
        if !(sf > 0.0) { continue; }
        let psf = get(tb::HARD_COST_PSF, k).unwrap() * get(tb::CONSTRUCTION_TYPE_MULT_3, k).unwrap() * e.costIdx.0 * (1.0 + tb::SOFT_COST) * (1.0 + tb::CONTINGENCY);
        let bm = get(tb::BUILD_MONTHS, k).unwrap();
        let months = (bm[0] + bm[1]) / 2.0;
        out += sf * psf / months;
    }
    out
}
fn construction_bought(s: &GameState, hm: &HouseholdMoney, firm_rent: f64) -> ConstructionDemand {
    ConstructionDemand {
        pipeline: JsNum(building_spend(s)),
        repairCommercial: JsNum(tb::REPAIR_PER_COMMERCIAL_RENT * firm_rent),
        repairFlats: JsNum(tb::REPAIR_PER_FLAT_RENT * hm.rent),
        repairOwners: JsNum(tb::REPAIR_OWNER_PER_VALUE_YR / 12.0 * hm.owner_value),
        publicWorks: JsNum(0.0),
    }
}
fn con_total(c: &ConstructionDemand) -> f64 { c.pipeline.0 + c.repairCommercial.0 + c.repairFlats.0 + c.repairOwners.0 + c.publicWorks.0 }

/// `F[REV_RING[k]]`
fn ring(F: &mut FirmColumns, k: usize) -> &mut TypedArray {
    match k {
        0 => &mut F.h0, 1 => &mut F.h1, 2 => &mut F.h2, 3 => &mut F.h3, 4 => &mut F.h4, 5 => &mut F.h5,
        6 => &mut F.h6, 7 => &mut F.h7, 8 => &mut F.h8, 9 => &mut F.h9, 10 => &mut F.h10, _ => &mut F.h11,
    }
}
/// A Map keyed by a number (SameValueZero): -0 is 0. The bits spread one to one (an odd multiple, folded), as FxHash
/// reads its place off the low ones and a whole number's are all nought.
pub(super) fn num_key(x: f64) -> u64 { let h = (if x == 0.0 { 0 } else { x.to_bits() }).wrapping_mul(0x9e37_79b9_7f4a_7c15); h ^ (h >> 32) }
/// A place (a slot, a row of a list) by a firm's number, as a Map keyed by it: read off a table for the whole numbers the
/// town hands out, up from nought and down from it, and off a map for any other. A number set twice holds the last place.
#[derive(Default)]
pub(super) struct ById { up: Vec<u32>, down: Vec<u32>, rest: FxMap<u64, u32> }
impl ById {
    const TABLE: usize = 1 << 20;
    fn whole(id: f64) -> Option<usize> { let i = id.abs() as usize; (i < Self::TABLE && i as f64 == id.abs()).then_some(i) }
    /// Sets `id`'s place, and gives the one it had.
    pub(super) fn set(&mut self, id: f64, place: usize) -> Option<usize> {
        let to = place as u32 + 1;
        let was = match Self::whole(id) {
            Some(i) => {
                let t = if id < 0.0 { &mut self.down } else { &mut self.up };
                if i >= t.len() { t.resize((i + 1).max(t.len() * 2).max(1024), 0); }
                std::mem::replace(&mut t[i], to)
            }
            None => self.rest.insert(num_key(id), to).unwrap_or(0),
        };
        (was > 0).then(|| was as usize - 1)
    }
    pub(super) fn get(&self, id: f64) -> Option<usize> {
        let at = match Self::whole(id) {
            Some(i) => (if id < 0.0 { &self.down } else { &self.up }).get(i).copied(),
            None => self.rest.get(&num_key(id)).copied(),
        };
        at.filter(|at| *at > 0).map(|at| at as usize - 1)
    }
}

/// linkFlows: what each named link carried this month.
fn link_flows(E: &mut EconomyState) {
    let nf = slot_n(&E.L);
    let F = &E.f;
    let Some(lk) = E.lk.as_mut() else { return };
    if lk.s.is_empty() { return; }
    let mut slot = ById::default();
    for n in 0..nf { if F.id.get(n) >= 0.0 { slot.set(F.id.get(n), n); } }
    // each link's supplier and customer, by their slots (their places in the columns), and its industry
    let ends = super::lanes::each(lk.s.len(), 2000, |l| (slot.get(lk.s.get(l)), slot.get(lk.c.get(l)), ix(lk.j.get(l))));
    // how many suppliers of an industry each customer names
    let mut per = vec![0u32; nf * N];
    for &(_, nc, j) in &ends { if let Some(nc) = nc.filter(|_| j < N) { per[nc * N + j] += 1; } }
    let flows = super::lanes::each(ends.len(), 2000, |l| {
        let (Some(ns), Some(nc), j) = ends[l] else { return 0.0 };
        let a = tb::IO_A_FLAT.get(ix(F.ind.get(nc)) * N + j).copied().filter(|_| j < N).unwrap_or(f64::NAN);
        let buy = F.rev.get(nc) * a * E.rpc.get(j).map_or(0.0, |x| x.0);
        let p = if j < N { per[nc * N + j] as f64 } else { 1.0 };
        min(tb::CUSTOMER_CAP * F.rev.get(ns), tb::LINK_SHARE / p * buy)
    });
    for (l, f) in flows.into_iter().enumerate() { lk.f.set(l, f); }
}

/// unitCoster: a firm's unit cost against the nation's for its industry.
struct UnitCoster { opw_nat: Vec<f64>, rent_nat: Vec<f64>, rent_mkt: Vec<f64>, agg: Vec<f64>, nat_w: f64 }
fn unit_coster(s: &GameState, E: &mut EconomyState, nat_w: f64) -> UnitCoster {
    let opw_nat = per_head(nat_w).0;
    let opw_here = per_head(opt(s.econ.wageIdx, 1.0)).0;
    let (mut rent_nat, mut rent_mkt) = (vec![0.0; N], vec![0.0; N]);
    for i in 0..N { rent_nat[i] = nat_rent_per_head(s, i, &opw_nat); rent_mkt[i] = rent_per_head(s, i, &opw_here); }
    let mut H = vec![0.0; N];
    for n in 0..slot_n(&E.L) { H[ix(E.f.ind.get(n))] += E.f.hc.get(n); }
    let H0 = E.aggH0.get_or_insert_with(|| jsv(&H));
    let agg = (0..N).map(|i| { let h0 = at(H0, i); if H[i] > 0.0 && h0 > 0.0 { pow(H[i] / h0, -tb::AGGLOM_ELAST) } else { 1.0 } }).collect();
    UnitCoster { opw_nat, rent_nat, rent_mkt, agg, nat_w }
}
impl UnitCoster {
    fn of(&self, F: &FirmColumns, n: usize) -> f64 { self.at_pay(F, n, F.pay.get(n)) }
    fn at_pay(&self, F: &FirmColumns, n: usize, pay: f64) -> f64 {
        let i = ix(F.ind.get(n));
        let rent_head = if F.id.get(n) >= 0.0 && F.hc.get(n) > 0.0 { F.rent.get(n) / F.hc.get(n) } else { self.rent_mkt[i] };
        (1.0 + tb::INDUSTRY_COMP[i] * (pay / self.nat_w - 1.0) + (rent_head - self.rent_nat[i]) / max(1e-6, self.opw_nat[i])) * self.agg[i]
    }
}
/// hashU01: a uniform [0,1) from a firm and a month.
fn hash_u01(id: f64, m: f64) -> f64 {
    let mut h = (imul(to_int32(id) ^ (0x9e3779b9u32 as i32), 0x85ebca6bu32 as i32) ^ imul(to_int32(m), 0xc2b2ae35u32 as i32)) as u32;
    h ^= h >> 16; h = h.wrapping_mul(0x85ebca6b); h ^= h >> 13; h = h.wrapping_mul(0xc2b2ae35); h ^= h >> 16;
    h as f64 / 4294967296.0
}
/// tickQuality: each firm's quality, kept up by spending. `ln_pay`: the log of each firm's pay (a millionth at least).
fn tick_quality(E: &mut EconomyState, is_new: &[bool], ln_pay: &[f64], played: bool) {
    let nf = slot_n(&E.L);
    let (L, F) = (&E.L, &mut E.f);
    let (mut zh, mut zs, mut ph, mut ps) = (vec![0.0; 2 * N], vec![0.0; 2 * N], vec![0.0; N], vec![0.0; N]);
    for n in 0..nf {
        let i = ix(F.ind.get(n));
        let g = 2 * i + if F.id.get(n) >= 0.0 { 1 } else { 0 };
        let hc = F.hc.get(n);
        zh[g] += hc; zs[g] += hc * F.z.get(n); ph[i] += hc; ps[i] += hc * ln_pay[n];
    }
    for n in 0..nf {
        let i = ix(F.ind.get(n));
        let g = 2 * i + if F.id.get(n) >= 0.0 { 1 } else { 0 };
        let target = F.z.get(n) - (if zh[g] > 0.0 { zs[g] / zh[g] } else { 0.0 }) + ln_pay[n] - (if ph[i] > 0.0 { ps[i] / ph[i] } else { 0.0 });
        if is_new[n] { F.q.set(n, target); continue; }
        let costs = F.wages.get(n) + F.inputs.get(n) + F.rent.get(n);
        let q = F.q.get(n);
        if cash_of(L, Slot(n)) >= costs { F.q.set(n, q + tb::Q_DEP * (target - q)); } else { F.q.set(n, q + log(1.0 - tb::Q_DEP)); }
    }
    let mut qs = vec![0.0; N];
    // QUALITY IS AGAINST THE KIND'S AVERAGE, AS A BUYER MEETS IT: exp(q), not its log. The nation's firms are the same kind of
    // firms and differ as widely, so the town's average firm is worth its price like the nation's average one. The logs were
    // centred instead. A town opens with firms much alike, they grow apart over twenty years, and with its logs held at
    // nought the average firm's exp(q) rose: the town won 5% (small towns) to 25% (great cities) more of the nation's orders than it
    // opened with, for nothing. (From the day the game opens, so that the opening stays as it is.)
    for n in 0..nf { let q = F.q.get(n); qs[ix(F.ind.get(n))] += F.hc.get(n) * if played { exp(q) } else { q }; }
    for (q, h) in qs.iter_mut().zip(&ph) { if *h > 0.0 { *q /= h; if played { *q = log(*q); } } }
    for n in 0..nf { let i = ix(F.ind.get(n)); if ph[i] > 0.0 { F.q.set(n, F.q.get(n) - qs[i]); } }
}

/// WHAT A TOWN'S SLACK DOES TO ITS PAY, in logs over the nation's: the wage curve, an elasticity of -0.1 to local
/// unemployment (Blanchflower and Oswald 2006, "The Wage Curve", New Palgrave: with twice the unemployment "a worker's wage
/// will then be 10% lower"). That is the whole of it as measured, the bargaining over how hard it is to hire included (their
/// 1995 paper takes the curve to be "explained by bargaining or efficiency wage forces"). The openings for each person out of
/// work used to be added on top, at some five times the measured size: a town with newcomers froze its pay for eight years.
pub fn pay_slack(u_loc: f64, u_nat: f64) -> f64 { tb::WAGE_CURVE * log(max(0.01, u_loc) / max(0.01, u_nat)) }
/// postPayAndPrices: what the town's firms post — pay, and prices.
fn post_pay_and_prices(s: &GameState, E: &mut EconomyState, pr: Option<&(Vec<f64>, Vec<f64>)>, spend: &[f64]) {
    let e = &s.econ;
    let nf = slot_n(&E.L);
    let m = s.month.0;
    let nat_w = max(1e-6, e.natWageIdx.or(e.wageIdx).map_or(1.0, |x| x.0));
    let lab = register_labour(s);
    let u_loc = match &lab { Some(l) if l.lf > 0.0 => l.unemployed / l.lf, _ => opt(e.unemployment, 0.05) };
    let u_nat = e.nat.as_ref().map_or(u_loc, |n| n.unemp.0);
    let emp: Vec<JsNum> = E.emp.clone().unwrap_or_default();
    let implied: Vec<JsNum> = E.last.val().map(|l| l.impliedHeads.clone()).unwrap_or_default();
    let mut open = vec![0.0; N];
    let (mut openings, mut jobs) = (0.0, 0.0);
    for i in 0..N {
        let want = emp.get(i).map_or(0.0, |x| x.0);
        let have = pr.map_or(want, |p| p.1[i]);
        open[i] = if want > 0.0 { max(0.0, want - have) / want } else { 0.0 };
        openings += max(0.0, want - have); jobs += want;
    }
    let _ = jobs;
    let (mut pS, mut wS, mut hS) = (vec![0.0; N], vec![0.0; N], vec![0.0; N]);
    {
        let F = &E.f;
        for n in 0..nf {
            let i = ix(F.ind.get(n));
            let h = max(0.0, F.hc.get(n));
            let p = F.price.get(n);
            pS[i] += h * (if p > 0.0 { p } else { 1.0 });
            wS[i] += h * F.pay.get(n) / nat_w;
            hS[i] += h;
        }
    }
    let jr: Vec<f64> = (0..N).map(|i| {
        let gos = tb::INDUSTRY_GOS[i];
        if !(hS[i] > 0.0) || !(gos > 0.0) { return 1.0; }
        let (P, W) = (pS[i] / hS[i], wS[i] / hS[i]);
        let (pt, comp) = (tb::INDUSTRY_PROD_TAX[i], tb::INDUSTRY_COMP[i]);
        max(0.0, P * (1.0 - pt) - (1.0 - comp - gos - pt) - comp * W) / gos
    }).collect();
    let close = 1.0 - exp(-std::f64::consts::LN_2 / tb::WAGE_GAP_HALF_M);
    let slack = pay_slack(u_loc, u_nat);
    let prev_nat = E.posted.as_ref().map_or(nat_w, |p| p.natW.0);
    let unit_cost = unit_coster(s, E, nat_w);
    let F = &E.f;
    let is_new: Vec<bool> = (0..nf).map(|n| !(F.price.get(n) > 0.0)).collect();
    // what each firm posts, off its own row alone: what it owes its pay, the pay, its price if it sets one now, the pay's log
    let posts = super::lanes::each(nf, 512, |n| {
        let i = ix(F.ind.get(n));
        let gos = tb::INDUSTRY_GOS[i];
        let (pay, mut owe) = (F.pay.get(n), F.owe.get(n));
        let rel = log(max(1e-6, pay) / prev_nat);
        let margin = if F.rev.get(n) > 0.0 { F.ebitda.get(n) / F.rev.get(n) } else { gos };
        let target = slack + tb::RENT_SHARE * (margin - gos);
        let mut next = nat_w * exp(rel + (target - rel) * close);
        if next < pay { owe += log(pay / next); next = pay; }
        else if owe > 0.0 {
            let room = log(next / pay);
            let rp = min(owe, room * 0.12 + 0.00008);
            owe -= rp;
            next = pay * exp(room - rp);
        }
        let price = if is_new[n] || hash_u01(F.id.get(n), m) < 1.0 / tb::PRICE_DUR_M {
            let (em, im) = (at(&emp, i), at(&implied, i));
            let press = if em > 0.0 && im > 0.0 { log(im / em) } else { 0.0 };
            Some(max(0.5, unit_cost.at_pay(F, n, next) * exp(tb::PRICE_DEMAND * press)))
        } else { None };
        (min(0.25, max(0.0, owe)), next, price, log(max(1e-6, next)))
    });
    let F = &mut E.f;
    let mut ln_pay = Vec::with_capacity(nf);
    for (n, (owe, pay, price, ln)) in posts.into_iter().enumerate() {
        F.owe.set(n, owe); F.pay.set(n, pay); ln_pay.push(ln);
        if let Some(p) = price { F.price.set(n, p); }
    }
    tick_quality(E, &is_new, &ln_pay, s.month.0 >= 0.0);
    let F = &E.f;
    let (mut hp, mut hh, mut hpr) = (vec![0.0; N], vec![0.0; N], vec![0.0; N]);
    let (mut tp, mut th) = (0.0, 0.0);
    for n in 0..nf {
        let i = ix(F.ind.get(n));
        let (hc, pay) = (F.hc.get(n), F.pay.get(n));
        hp[i] += hc * pay; hh[i] += hc; hpr[i] += hc * F.price.get(n); tp += hc * pay; th += hc;
    }
    let pay_idx: Vec<f64> = (0..N).map(|i| if hh[i] > 0.0 { hp[i] / hh[i] } else { nat_w }).collect();
    let (mut wp, mut ws, mut all) = (0.0, 0.0, 0.0);
    for i in 0..N {
        let local = spend[i] * E.rpc.get(i).map_or(0.0, |x| x.0);
        all += spend[i];
        if hh[i] > 0.0 && local > 0.0 { wp += local * hpr[i] / hh[i]; ws += local; }
    }
    let wage = if th > 0.0 { tp / th } else { opt(e.wageIdx, 1.0) };
    let hist = E.wageHist.get_or_insert_with(Vec::new);
    hist.push(JsNum(wage));
    if hist.len() > 13 { hist.remove(0); }
    let wage12 = if hist.len() == 13 { Some(JsNum(wage / hist[0].0 - 1.0)) } else { None };
    E.posted = Some(Posted {
        m: JsNum(m), wage: JsNum(wage), payIdx: jsv(&pay_idx), jr: Some(jsv(&jr)), fill: Some(open.iter().map(|o| JsNum(1.0 - o)).collect()),
        priceRel: JsNum(if ws > 0.0 { wp / ws } else { 1.0 }), localShare: JsNum(if all > 0.0 { ws / all } else { 0.0 }),
        openings: JsNum(openings), unemp: JsNum(u_loc), natW: JsNum(nat_w), wage12,
    });
}

// ---------------------------------------------------------------- the month, second half: the money
/// tickEconomy (economy.ts): the month's money, after the household register has been matched to the heads.
pub fn tick_economy(s: &mut GameState) {
    {
        let Some(E) = s.economy.as_ref() else { return };
        let Some(cur) = E.cur.as_ref() else { return };
        if cur.m.0 != s.month.0 { return; }
    }
    let Some(hm) = household_money(s) else { return };
    let mut E = whole(s.economy.take().unwrap());
    tick_economy_on(s, &mut E, &hm);
    s.economy = Some(E.into());
}

fn tick_economy_on(s: &GameState, E: &mut EconomyState, hm: &HouseholdMoney) {
    let e = &s.econ;
    let opening = matches!(E.last, Nullable::Null);
    let short = short_index_of(e) / 100.0;
    let w = opt(e.wageIdx, 1.0);
    let (opw, pay) = per_head(w);
    let nf = slot_n(&E.L);
    let cur = E.cur.clone().unwrap();
    let heads: Vec<f64> = fv(&cur.heads);
    let hd = |i: usize| atf(&heads, i);
    let rent_mkt: Vec<f64> = (0..N).map(|i| rent_per_head(s, i, &opw)).collect();
    let rent_of = |F: &FirmColumns, n: usize| if F.id.get(n) >= 0.0 { F.rent.get(n) } else { F.hc.get(n) * rent_mkt[ix(F.ind.get(n))] };

    // ---- each firm's payroll this month
    let pr = register_payroll(s);
    for n in 0..nf { if !(E.f.pay.get(n) > 0.0) { E.f.pay.set(n, w); } }
    let mut hp = vec![0.0; N];
    for n in 0..nf { hp[ix(E.f.ind.get(n))] += E.f.hc.get(n) * E.f.pay.get(n); }
    let cash_split = pay_split("cash");
    let wages_of = |F: &FirmColumns, n: usize| {
        let i = ix(F.ind.get(n));
        match &pr {
            Some(p) => if hp[i] > 0.0 { p.0[i] / cash_split * F.hc.get(n) * F.pay.get(n) / hp[i] } else { 0.0 },
            None => F.hc.get(n) * pay[i] * F.pay.get(n) / w,
        }
    };

    // ---- 3. final demand
    let C = hm.spend;
    let sv = spend_vector(online_of(e), &hm.spend_cat);
    let (ig, ic, ins) = (tb::IND_GOV as usize, tb::IND_CON as usize, tb::IND_INS as usize);
    let G = hd(ig) * opw[ig];
    let (mut firm_rent, mut comp) = (0.0, 0.0);
    for n in 0..nf { firm_rent += rent_of(&E.f, n); comp += wages_of(&E.f, n); }
    let con = construction_bought(s, hm, firm_rent);
    let P = con_total(&con);
    let ins_emp = comp * pay_split("insurance");
    let fed_health = tb::FED_HEALTH_PER_PERSON_2023 / 12.0 * w * hm.persons;
    let (mut fH, mut fG, mut fC, mut fd) = (vec![0.0; N], vec![0.0; N], vec![0.0; N], vec![0.0; N]);
    fH[..N].copy_from_slice(&sv[..N]);
    let (mut fIns, mut fFed) = (vec![0.0; N], vec![0.0; N]);
    for hw in tb::IND_HEALTH { let (h, wt) = (hw[0] as usize, hw[1]); fIns[h] = tb::MLR * ins_emp * wt; fFed[h] = fed_health * wt; }
    fIns[ins] += (1.0 - tb::MLR) * ins_emp;
    fG[ig] = G; fC[ic] = P;
    for j in 0..N { fd[j] = fH[j] + fIns[j] + fFed[j] + fG[j] + fC[j]; }

    if opening {
        E.persons0 = Some(JsNum(hm.persons));
        let S: Vec<f64> = (0..N).map(|i| hd(i) * opw[i]).collect();
        for j in 0..N {
            let mut D = fd[j];
            for i in 0..N { D += tb::IO_A_FLAT[i * N + j] * S[i]; }
            let not_foreign = 1.0 - tb::INDUSTRY_FOREIGN_IMPORT[j];
            let rpc = if D > 0.0 { min(not_foreign, S[j] / D) } else { not_foreign };
            E.rpc.push(JsNum(rpc));
            E.X0.push(JsNum(max(0.0, S[j] - rpc * D)));
            E.sigW.push(JsMap::new());
        }
        E.XJ0 = Some(E.X0.iter().enumerate().map(|(j, v)| JsNum(v.0 / atf(&opw, j))).collect());
        E.x0 = Some(jsv(&S));
        E.sigma = Some(heads.iter().enumerate().map(|(i, h)| JsNum(if *h > 0.0 { min(1.0, at(&cur.named, i) / h) } else { 0.0 })).collect());
        for n in 0..nf {
            let F = &E.f;
            if F.id.get(n) >= 0.0 && F.sec.get(n) != NO_SEC {
                let sec = tb::SECTORS[ix(F.sec.get(n))];
                let hc = F.hc.get(n);
                let sw = &mut E.sigW[ix(F.ind.get(n))];
                let v = sw.get(sec).map_or(0.0, |x| x.0);
                sw.set(sec, JsNum(v + hc));
            }
        }
    }
    // Exports, in heads at unit labour cost
    let mut X: Vec<f64> = (0..N).map(|j| export_heads(s, E, j) * opw[j]).collect();

    // ---- 4. the output that demand calls for
    let e_rpc: Vec<f64> = fv(&E.rpc);
    let last_x: Option<Vec<f64>> = if opening { None } else { E.last.val().map(|l| fv(&l.x)) };
    let (demand_x, iters0) = solve(&e_rpc, &fd, &X, last_x.as_deref());
    let mut rpc = e_rpc.clone();
    let (mut x, mut iters) = (demand_x.clone(), iters0);
    let mut served = vec![1.0; N];
    if let Some(p) = pr.as_ref() {
        for _pass in 0..4 {
            let mut cut = false;
            for j in 0..N {
                if tb::INDUSTRY_WHERE[j] != "local" || !(rpc[j] > 0.0) { continue; }
                let cap = p.1[j] * opw[j] / (1.0 - tb::NAT_OPEN_RATE);
                if x[j] > cap * (1.0 + 1e-6) { let k = cap / x[j]; rpc[j] *= k; X[j] *= k; served[j] *= k; cut = true; }
            }
            if !cut { break; }
            (x, iters) = solve(&rpc, &fd, &X, Some(&x.clone()));
        }
        let was = E.servedM.get_or_insert_with(Vec::new);
        let mut slow = false;
        for j in 0..N {
            if tb::INDUSTRY_WHERE[j] != "local" || !(atf(&e_rpc, j) > 0.0) { continue; }
            let now = served[j];
            // (a hole in the array, which JSON carries as null: read as NaN here, undefined there)
            let prev = was.get(j).map(|x| x.0).filter(|x| !x.is_nan()).unwrap_or(now);
            let use_ = if now > prev { prev + (now - prev) / tb::TENDER_M } else { now };
            if use_ < now { let k = use_ / max(1e-9, now); rpc[j] *= k; X[j] *= k; served[j] = use_; slow = true; }
            while was.len() <= j { was.push(JsNum(f64::NAN)); }
            was[j] = JsNum(served[j]);
        }
        if slow { (x, iters) = solve(&rpc, &fd, &X, Some(&x.clone())); }
    }
    let mut buy: Vec<[f64; 5]> = Vec::with_capacity(N);
    for j in 0..N {
        let (mut firms, mut con_b) = (0.0, 0.0);
        for i in 0..N { let a = tb::IO_A_FLAT[i * N + j] * x[i]; if i == ic { con_b += a; } else { firms += a; } }
        let r = rpc[j];
        buy.push([r * (fH[j] + fIns[j] + fFed[j]), r * firms, r * fG[j], r * (fC[j] + con_b), X[j]]);
    }

    // ---- 5. the buyers pay the market
    let L = &mut E.L;
    let r_con = rpc[ic];
    let (mut c_local, mut g_local, mut x_tot) = (0.0, 0.0, 0.0);
    for j in 0..N { c_local += rpc[j] * fH[j]; g_local += buy[j][2]; x_tot += X[j]; }
    let land_build = con.pipeline.0 + con.repairCommercial.0 + con.repairFlats.0;
    transfer(L, HH, MKT, c_local, "spend", Some("hh>mkt:spend"));
    transfer(L, HH, ROW, C - c_local, "imports", Some("hh>row:imports"));
    transfer(L, HH, MKT, r_con * con.repairOwners.0, "building", Some("hh>mkt:home repairs"));
    transfer(L, HH, ROW, (1.0 - r_con) * con.repairOwners.0, "imports", Some("hh>row:home repairs"));
    transfer(L, GOV, MKT, g_local, "provision", Some("gov>mkt:provision"));
    transfer(L, GOV, ROW, G - g_local, "imports", Some("gov>row:imports"));
    transfer(L, GOV, MKT, r_con * con.publicWorks.0, "building", Some("gov>mkt:public works"));
    transfer(L, GOV, ROW, (1.0 - r_con) * con.publicWorks.0, "imports", Some("gov>row:public works"));
    transfer(L, LAND, MKT, r_con * land_build, "building", Some("land>mkt:building and repairs"));
    transfer(L, LAND, ROW, (1.0 - r_con) * land_build, "imports", Some("land>row:imports"));
    transfer(L, ROW, MKT, x_tot, "exports", Some("row>mkt:exports"));
    let mut fed_local = 0.0;
    for hw in tb::IND_HEALTH { let h = hw[0] as usize; fed_local += rpc[h] * fFed[h]; }
    transfer(L, ROW, MKT, fed_local, "health", Some("row>mkt:medicare and medicaid"));
    let mut ins_local = (1.0 - tb::MLR) * rpc[ins];
    for hw in tb::IND_HEALTH { let (h, wt) = (hw[0] as usize, hw[1]); ins_local += tb::MLR * wt * rpc[h]; }

    // ---- 6. every firm's month
    let (loc, imp) = input_split(&rpc);
    let F = &mut E.f;
    let (mut zh, mut zs) = (vec![0.0; 2 * N], vec![0.0; 2 * N]);
    let size: Vec<f64> = (0..nf).map(|n| F.hc.get(n) * exp(F.z.get(n))).collect();
    for n in 0..nf {
        let g = 2 * ix(F.ind.get(n)) + if F.id.get(n) >= 0.0 { 1 } else { 0 };
        zh[g] += F.hc.get(n); zs[g] += size[n];
    }
    let (mut wsum, mut n_ind, mut wt) = (vec![0.0; N], vec![0.0; N], vec![0.0; nf]);
    for n in 0..nf {
        let i = ix(F.ind.get(n));
        let g = 2 * i + if F.id.get(n) >= 0.0 { 1 } else { 0 };
        wt[n] = size[n] * (if zs[g] > 0.0 { zh[g] / zs[g] } else { 1.0 });
        wsum[i] += wt[n]; n_ind[i] += 1.0;
    }
    let credit = appetite_of_window(e.creditIdx.0);
    let (ps_cash, ps_ins) = (pay_split("cash"), pay_split("insurance"));
    let ring_k = (((s.month.0 % 12.0) + 12.0) % 12.0) as usize;
    let K = tb::ECON_CASH_KEEP_M;
    let mut wages_cash = 0.0;
    let mut stood = [UNSEEN; 18];
    for n in 0..nf {
        let i = ix(F.ind.get(n));
        let share = if wsum[i] > 0.0 { wt[n] / wsum[i] } else { 1.0 / n_ind[i] };
        let rev = x[i] * share;
        let wages = wages_of(F, n);
        let (in_loc, in_imp) = (rev * loc[i], rev * imp[i]);
        let rent = rent_of(F, n);
        let prod_tax = rev * tb::INDUSTRY_PROD_TAX[i];
        let debt = debt_of(L, Slot(n));
        // a named firm borrows on its own terms, up to its own line; one that only stands for the rest of its trade, on the trade's
        let own = F.id.get(n) >= 0.0 && F.rate.get(n) > 0.0;
        let P0 = if own { Some((F.lev.get(n), 0.0)) } else { financing(i) };
        let rate = match P0 { Some(_) if own => F.rate.get(n), Some((_, spread)) => short + spread, None => 0.0 };
        let interest = debt * rate / 12.0;
        let ebitda = rev - wages - in_loc - in_imp - rent - prod_tax;
        let pbt = ebitda - interest;
        let income_tax = if P0.is_some() { tb::CORP_TAX * max(0.0, pbt) } else { 0.0 };
        let sl = Slot(n);
        transfer_at(L, MKT, sl, rev, "sales", Some("mkt>firm:sales"), &mut stood[0]);
        transfer_at(L, sl, HH, wages * ps_cash, "wages", Some("firm>hh:wages"), &mut stood[1]);
        transfer_at(L, sl, MKT, wages * ps_ins * ins_local, "health", Some("firm>mkt:health insurance"), &mut stood[2]);
        transfer_at(L, sl, ROW, wages * ps_ins * (1.0 - ins_local), "imports", Some("firm>row:health insurance"), &mut stood[3]);
        transfer_at(L, sl, ROW, wages * (1.0 - ps_cash - ps_ins), "benefits", Some("firm>row:retirement and payroll tax"), &mut stood[4]);
        transfer_at(L, sl, MKT, in_loc, "inputs", Some("firm>mkt:inputs"), &mut stood[5]);
        transfer_at(L, sl, ROW, in_imp, "imports", Some("firm>row:imports"), &mut stood[6]);
        transfer_at(L, sl, LAND, rent, "rent", Some("firm>land:rent"), &mut stood[7]);
        transfer_at(L, sl, GOV, prod_tax * tb::PROD_TAX_LOCAL, "tax", Some("firm>gov:production tax"), &mut stood[8]);
        transfer_at(L, sl, ROW, prod_tax * (1.0 - tb::PROD_TAX_LOCAL), "tax", Some("firm>row:production tax"), &mut stood[9]);
        transfer_at(L, sl, BANK, interest, "interest", Some("firm>bank:interest"), &mut stood[10]);
        transfer_at(L, sl, ROW, income_tax, "tax", Some("firm>row:income tax"), &mut stood[11]);
        wages_cash += wages * ps_cash;
        let mut payout = 0.0;
        match P0 {
            None => {
                let (cash, want) = (cash_of(L, sl), K * (wages + in_loc + in_imp + rent));
                if cash > want { transfer_at(L, sl, GOV, cash - want, "budget", Some("firm>gov:budget returned"), &mut stood[12]); }
                else { transfer_at(L, GOV, sl, want - cash, "budget", Some("gov>firm:budget"), &mut stood[13]); }
            }
            Some((lev, _)) => {
                let costs_m = wages + in_loc + in_imp + rent + prod_tax + interest;
                let target = lender_debt_cap(lev, rate, ebitda * 12.0, credit);
                let mut cash = cash_of(L, sl);
                if debt < target { lend(L, sl, (target - debt) / tb::DEBT_ADJ_M, Some("bank>firm:loan"), &mut stood[14]); }
                else if cash > K * costs_m { repay(L, sl, min((cash - K * costs_m) * 0.5, debt - target), Some("firm>bank:repay"), &mut stood[15]); }
                cash = cash_of(L, sl);
                if cash > K * costs_m {
                    payout = (cash - K * costs_m) * tb::PAYOUT_M;
                    transfer_at(L, sl, HH, payout * tb::LOCAL_OWNER_SHARE, "payout", Some("firm>hh:payout"), &mut stood[16]);
                    transfer_at(L, sl, ROW, payout * (1.0 - tb::LOCAL_OWNER_SHARE), "payout", Some("firm>row:payout"), &mut stood[17]);
                }
                cash = cash_of(L, sl);
                if own { lend(L, sl, super::tenant::line_draw(cash, debt_of(L, sl), F.line.get(n), costs_m), Some("bank>firm:line"), &mut { UNSEEN }); }
                else if cash < 0.0 { lend(L, sl, -cash, Some("bank>firm:overdraft"), &mut { UNSEEN }); }
            }
        }
        F.eq.set(n, F.eq.get(n) + (pbt - income_tax - payout));
        F.rev.set(n, rev); F.wages.set(n, wages); F.inputs.set(n, in_loc + in_imp); F.rent.set(n, rent); F.prodTax.set(n, prod_tax);
        F.interest.set(n, interest); F.incomeTax.set(n, income_tax); F.payout.set(n, payout); F.ebitda.set(n, ebitda);
        ring(F, ring_k).set(n, rev);
        if P0.is_none() { F.eq.set(n, cash_of(L, sl) - debt_of(L, sl)); }
    }

    link_flows(E);
    post_pay_and_prices(s, E, pr.as_ref(), &sv);

    // ---- 7. households, the city, the landlords
    let L = &mut E.L;
    transfer(L, ROW, HH, hm.pensions, "pensions", Some("row>hh:pensions"));
    transfer(L, GOV, HH, hm.ui, "ui", Some("gov>hh:unemployment insurance"));
    transfer(L, ROW, HH, hm.transfers, "transfers", Some("row>hh:SNAP and EITC"));
    transfer(L, HH, ROW, hm.tax - hm.tax_local, "tax", Some("hh>row:income tax"));
    transfer(L, HH, GOV, hm.tax_local, "tax", Some("hh>gov:income and sales tax"));
    transfer(L, HH, LAND, hm.rent, "rent", Some("hh>land:rent"));
    transfer(L, HH, BANK, hm.mortgage, "mortgage", Some("hh>bank:mortgage"));
    transfer(L, HH, GOV, hm.property_tax, "tax", Some("hh>gov:property tax"));
    transfer(L, HH, ROW, hm.home_insurance, "insurance", Some("hh>row:home insurance"));
    if cash_of(L, GOV) < 0.0 { let v = -cash_of(L, GOV); sell_bond(L, "row", v); }
    if cash_of(L, LAND) < 0.0 { let v = -cash_of(L, LAND); lend(L, LAND, v, None, &mut { UNSEEN }); }

    // the past year, rolled
    {
        let cur_emp: Vec<f64> = match &E.emp { Some(v) => fv(v), None => heads.clone() };
        let cur_x = X.clone();
        let cur_hh: Vec<f64> = buy.iter().map(|b| b[0]).collect();
        let cur_firms: Vec<f64> = buy.iter().map(|b| b[1]).collect();
        let cur_share: Vec<f64> = match &E.lnShare { Some(v) => fv(v), None => vec![0.0; N] };
        let cur_heads = heads.iter().fold(0.0, |a, v| a + v);
        match E.ema.as_mut() {
            None => E.ema = Some(EconomyStateEma { emp: jsv(&cur_emp), X: jsv(&cur_x), hh: jsv(&cur_hh), firms: jsv(&cur_firms), share: jsv(&cur_share), heads: JsNum(cur_heads), C: JsNum(C) }),
            Some(m) => {
                let k = 1.0 / 12.0;
                let mv = |a: &mut Vec<JsNum>, b: &[f64]| { for i in 0..a.len() { a[i] = JsNum(a[i].0 + (atf(b, i) - a[i].0) * k); } };
                mv(&mut m.emp, &cur_emp); mv(&mut m.X, &cur_x); mv(&mut m.hh, &cur_hh); mv(&mut m.firms, &cur_firms); mv(&mut m.share, &cur_share);
                m.heads = JsNum(m.heads.0 + (cur_heads - m.heads.0) * k);
                m.C = JsNum(m.C.0 + (C - m.C.0) * k);
            }
        }
    }
    let lsum = ledger_sum(&E.L);
    let lgross = ledger_gross(&E.L);
    let market = cash_of(&E.L, MKT);
    E.last = Nullable::Val(EconomyMonth {
        m: JsNum(s.month.0), C: JsNum(C), G: JsNum(G), P: JsNum(P), X: JsNum(x_tot), hhWagesRegister: JsNum(hm.wages), hhWagesFirms: JsNum(wages_cash),
        x: jsv(&x), buy: buy.iter().map(|b| jsv(b)).collect(), heads: jsv(&heads), namedHeads: cur.named.clone(),
        impliedHeads: demand_x.iter().enumerate().map(|(i, v)| JsNum(v / max(1e-9, opw[i]))).collect(), served: Some(jsv(&served)),
        engHeads: Some(cur.eng.clone()), regEarners: Some(pr.as_ref().map_or_else(Vec::new, |p| jsv(&p.1))), jobsEngine: Some(JsNum(opt(e.jobs, 0.0))),
        con: Some(con), oil: Some(JsNum(opt(E.oil, tb::OIL_PRICE_2000))), oilReal: Some(JsNum(exp(opt(E.lnOil, 0.0)))),
        health: Some(EconomyMonthHealth { employers: JsNum(ins_emp), federal: JsNum(fed_health) }),
        ledgerSum: JsNum(lsum), ledgerGross: JsNum(lgross), market: JsNum(market), iters: JsNum(iters),
    });
    // the screens' twelve-month trend by industry
    let (mut rev_i, mut eb_i) = (vec![0.0; N], vec![0.0; N]);
    for n in 0..nf { let i = ix(E.f.ind.get(n)); rev_i[i] += E.f.rev.get(n); eb_i[i] += E.f.ebitda.get(n); }
    let ih = E.ih.get_or_insert_with(Vec::new);
    ih.push(EconomyStateIhItem {
        m: JsNum(s.month.0), x: jsv(&x), heads: jsv(&heads), ex: jsv(&X),
        mg: (0..N).map(|i| JsNum(if rev_i[i] > 0.0 { eb_i[i] / rev_i[i] } else { 0.0 })).collect(),
    });
    if ih.len() > 13 { let k = ih.len() - 13; ih.drain(0..k); }
}

// ---------------------------------------------------------------- what the engine reads (step 2)
/// What `f` pushes for each tenant (and whether it is housed), in the order the town's firms are read: the street's rolls,
/// some at a time on the lanes, the player's deeds, the firms still looking.
fn each_tenant<'s, T: Send>(s: &'s GameState, f: impl Fn(&'s crate::state::types::Tenant, bool, &mut Vec<T>) + Sync) -> Vec<T> {
    const ROLLS: usize = 256;
    let rolls: &[_] = s.econ.streetRolls.as_ref().map_or(&[], |r| &r.0[..]);
    let mut parts = super::lanes::each(rolls.len().div_ceil(ROLLS), 1, |k| {
        let mut v = Vec::new();
        for (_, r) in &rolls[k * ROLLS..rolls.len().min((k + 1) * ROLLS)] { for t in &r.t { f(t, true, &mut v); } }
        v
    });
    let mut rest = Vec::new();
    for (_, h) in &s.holdings.0 { for t in &h.tenants { f(t, true, &mut rest); } }
    for k in s.econ.seekers.as_deref().unwrap_or(&[]) { if let Some(t) = k.t.as_ref() { f(t, false, &mut rest); } }
    parts.push(rest);
    parts.into_iter().flatten().collect()
}
/// `firm_names` of the firms `ids` alone, in their order.
pub(super) fn names_of<'s>(s: &'s GameState, ids: &[f64]) -> Vec<Option<&'s str>> {
    let mut out = vec![None; ids.len()];
    if ids.is_empty() { return out; }
    // (an id asked for twice: both read the name found for its last place)
    let mut at = ById::default();
    for (k, id) in ids.iter().enumerate() { at.set(*id, k); }
    for (k, name) in each_tenant(s, |t, _, v| if let Some(k) = t.fid.and_then(|f| at.get(f.0)) { v.push((k, t.name.as_str())); }) { out[k] = Some(name); }
    ids.iter().map(|id| at.get(*id).and_then(|k| out[k])).collect()
}
/// firmNames: each named firm's name by its id (later entries win, as a Map's set).
fn firm_names(s: &GameState) -> FxMap<u64, &str> {
    let mut out = FxMap::default();
    if let Some(rolls) = s.econ.streetRolls.as_ref() {
        for (_, r) in &rolls.0 { for t in &r.t { if let Some(f) = t.fid { out.insert(num_key(f.0), t.name.as_str()); } } }
    }
    for (_, h) in &s.holdings.0 { for t in &h.tenants { if let Some(f) = t.fid { out.insert(num_key(f.0), t.name.as_str()); } } }
    if let Some(sk) = s.econ.seekers.as_ref() {
        for k in sk { if let Some(t) = k.t.as_ref() { if let Some(f) = t.fid { out.insert(num_key(f.0), t.name.as_str()); } } }
    }
    out
}
/// The floor the region's firms need, by use: their heads by industry, at the feet a worker takes and the share who work on a floor.
pub(super) fn region_floor(heads: &[JsNum]) -> JsMap<JsNum> {
    let mut m = floor_map();
    for i in 0..N { add_map(&mut m, tb::INDUSTRY_FLOOR[i], at(heads, i) * (1.0 - tb::INDUSTRY_OFF_FLOOR[i]) * (1.0 - tb::INDUSTRY_REMOTE[i]) * tb::INDUSTRY_SF_PER_WORKER[i]); }
    m
}
fn floor_map() -> JsMap<JsNum> { let mut m = JsMap::new(); for k in FLOORS { m.set(k, JsNum(0.0)); } m }
fn add_map(m: &mut JsMap<JsNum>, k: &str, v: f64) { let x = m.get(k).map_or(0.0, |x| x.0); m.set(k, JsNum(x + v)); }

/// economyToEngine (economy.ts): the month, as the engine will read it, into `s.econ.eco`.
/// WHAT A JOB HERE SELLS AND COSTS IN PAY, by industry, over the same job filled all year (sales a worker and pay a worker are national
/// figures): off the month just booked, or, before there is one, off the people the opening has put to work. A firm being founded
/// plans on these (tenant.rs trade_year).
fn a_job_here(s: &GameState) -> Option<(Vec<JsNum>, Vec<JsNum>)> {
    let E = s.economy.as_ref()?;
    let (opw, _) = per_head(opt(s.econ.wageIdx, 1.0));
    let share = |v: f64, of: f64| JsNum(if of > 0.0 && v.is_finite() { v / of } else { 1.0 });
    if let Some(l) = E.last.val() {
        let on = l.regEarners.as_ref()?;
        return Some(((0..N).map(|i| share(at(&l.x, i), at(&l.heads, i) * opw[i])).collect(), (0..N).map(|i| share(at(on, i), at(&l.heads, i))).collect()));
    }
    let (heads, on) = (&E.cur.as_ref()?.heads, register_payroll(s)?.1);
    Some(((0..N).map(|i| JsNum(if tb::INDUSTRY_WHERE[i] == "local" { min(1.0, share(on[i], at(heads, i)).0 / (1.0 - tb::NAT_OPEN_RATE)) } else { 1.0 })).collect(),
        (0..N).map(|i| share(on[i], at(heads, i))).collect()))
}
pub fn economy_to_engine(s: &mut GameState) {
    if s.households.is_none() { return; }
    let Some(lab) = register_labour(s) else { return };
    let month = s.month.0;
    let hr = s.households.as_ref().unwrap();
    let fl = &hr.flow;
    let mut d = EcoDrive {
        m: JsNum(month), jobs: JsNum(lab.employed), lf: JsNum(lab.lf), unemp: JsNum(if lab.lf > 0.0 { lab.unemployed / lab.lf } else { 0.0 }),
        persons: JsNum(lab.persons), households: JsNum(lab.households), ages: EcoDriveAges { kids: JsNum(lab.kids), work: JsNum(lab.work), old: JsNum(lab.old) },
        renters: JsNum(lab.island_renters + lab.mainland_renters),
        arrived: JsNum(opt(fl.arrived, 0.0)), left: JsNum(opt(fl.left, 0.0)), heads: JsNum(0.0),
        buyRate: None, islandWant: None, flatMoveOut: None, flatLeaseMove: None, buyers: None, floorSf: None, workSf: None, floorHeads: None,
        emp: None, empPrev: None, target: None, trade: None, island: None, wage: None, payIdx: None, priceRel: None, localShare: None, linkDz: None,
        sells: None, paid: None,
    };
    let has_last = s.economy.as_ref().is_some_and(|E| !matches!(E.last, Nullable::Null));
    if has_last && fl.bought.is_some() && d.renters.0 > 0.0 { d.buyRate = Some(JsNum(12.0 * fl.bought.unwrap().0 / d.renters.0)); }
    if let Some(v) = hr.islandWant { d.islandWant = Some(v); }
    if let Some(v) = hr.moveOutYr { d.flatMoveOut = Some(v); }
    if let Some(v) = hr.leaseMoveRate { d.flatLeaseMove = Some(v); }
    if let Some(b) = hr.buyers.as_ref() { d.buyers = Some(b.iter().map(|x| EcoDriveBuyersItem { m: x.m, inc: x.inc, w: x.w }).collect()); }
    let island_jobs = match s.economy.as_ref().and_then(|E| E.cur.as_ref()) {
        Some(c) if c.m.0 == month => c.named.iter().fold(0.0, |a, v| a + v.0),
        _ => 0.0,
    };
    d.island = Some(EcoDriveIsland { persons: JsNum(lab.island_persons), kids: JsNum(lab.island_kids), households: JsNum(lab.island_renters), jobs: JsNum(island_jobs) });
    if let Some((sells, paid)) = a_job_here(s) { (d.sells, d.paid) = (Some(sells), Some(paid)); }
    if let Some(E) = s.economy.as_ref() {
        let ok = has_last && E.cur.as_ref().is_some_and(|c| c.m.0 == month) && E.emp.is_some() && E.emp0.is_some() && E.x0.is_some();
        if ok {
            let heads = &E.cur.as_ref().unwrap().heads;
            let (emp, emp0, x0) = (E.emp.as_ref().unwrap(), E.emp0.as_ref().unwrap(), E.x0.as_ref().unwrap());
            d.heads = JsNum(heads.iter().fold(0.0, |a, v| a + v.0));
            d.floorSf = Some(region_floor(heads));
            let mut work_sf = floor_map();
            for i in 0..N {
                add_map(&mut work_sf, tb::INDUSTRY_FLOOR[i], at(emp, i) * (1.0 - tb::INDUSTRY_OFF_FLOOR[i]) * (1.0 - tb::INDUSTRY_REMOTE[i]) * tb::INDUSTRY_SF_PER_WORKER[i]);
            }
            d.workSf = Some(work_sf);
            d.floorHeads = Some(emp.iter().enumerate().map(|(i, h)| JsNum(h.0 * (1.0 - tb::INDUSTRY_OFF_FLOOR.get(i).copied().unwrap_or(f64::NAN)))).collect());
            d.emp = Some(emp.clone());
            d.empPrev = Some(E.empPrev.as_ref().unwrap_or(emp).clone());
            d.target = Some(emp.iter().enumerate().map(|(i, v)| JsNum(v.0 * E.sigma.as_ref().and_then(|a| a.get(i)).map_or(0.0, |x| x.0))).collect());
            let w0 = E.w0.0;
            let real = (if w0 != 0.0 && !w0.is_nan() { w0 } else { 1.0 }) / max(1e-6, opt(s.econ.wageIdx, 1.0));
            let F = &E.f;
            let (mut rev, mut ebitda) = (vec![0.0; N], vec![0.0; N]);
            for n in 0..slot_n(&E.L) { let i = ix(F.ind.get(n)); rev[i] += F.rev.get(n); ebitda[i] += F.ebitda.get(n); }
            let last_x = &E.last.val().unwrap().x;
            let mut trade = JsMap::new();
            for sec in tb::SECTORS {
                // (wt, emp, sales, margin)
                let mut acc = [0.0f64; 4];
                let add = |acc: &mut [f64; 4], i: usize, w: f64| {
                    if !(w > 0.0) || !(at(emp0, i) > 0.0) || !(at(x0, i) > 0.0) { return; }
                    acc[0] += w;
                    acc[1] += w * at(emp, i) / at(emp0, i);
                    acc[2] += w * at(last_x, i) / at(x0, i) * real;
                    acc[3] += w * (if rev[i] > 0.0 { ebitda[i] / rev[i] } else { tb::INDUSTRY_GOS[i] });
                };
                for i in 0..N { add(&mut acc, i, E.sigW.get(i).and_then(|m| m.get(sec)).map_or(0.0, |x| x.0)); }
                if !(acc[0] > 0.0) {
                    for fl2 in FLOORS {
                        let opts = get(tb::TRADE_TO_INDUSTRY, fl2).and_then(|t| get(t, sec)).unwrap_or(&[]);
                        for (k, w) in opts { add(&mut acc, industry_index(k), *w); }
                    }
                }
                let [wt, em, sales, mg] = acc;
                if wt > 0.0 { trade.set(sec, EcoDriveTradeEntry { emp: JsNum(em / wt), sales: JsNum(sales / wt), margin: JsNum(mg / wt) }); }
            }
            d.trade = Some(trade);
        }
    }
    if let Some(E) = s.economy.as_mut() {
        if E.linkDz.as_ref().is_some_and(|m| !m.is_empty()) { d.linkDz = E.linkDz.take(); E.linkDz = Some(JsMap::new()); }
    }
    let posted = s.economy.as_ref().and_then(|E| E.posted.clone());
    if let Some(p) = posted.as_ref() {
        d.wage = Some(p.wage); d.payIdx = Some(p.payIdx.clone()); d.priceRel = Some(p.priceRel); d.localShare = Some(p.localShare);
        why_pay(s, p);
    }
    if s.economy.is_some() { why_orders(s); }
    let (floor_sf, work_sf, jobs, renters, island_want) = (d.floorSf.clone(), d.workSf.clone(), d.jobs, d.renters, d.islandWant);
    let e = &mut s.econ;
    e.eco = Some(d);
    if let Some(fsf) = floor_sf.as_ref() {
        if e.eco0.as_ref().and_then(|x| x.floorSf.as_ref()).is_none() {
            let mig = e.eco0.as_ref().and_then(|x| x.mig.clone());
            let eco0 = e.eco0.get_or_insert_with(eco0_empty);
            eco0.floorSf = Some(match mig {
                Some(mig) => {
                    let mut m = JsMap::new();
                    for (k, v) in &fsf.0 { m.set(k, JsNum(v.0 / max(1e-6, mig.get(k).map_or(1.0, |x| x.0)))); }
                    m
                }
                None => fsf.clone(),
            });
            if eco0.jobs.is_none() { eco0.jobs = Some(jobs); }
            eco0.mig = None;
        }
    }
    if let Some(wsf) = work_sf {
        let eco0 = e.eco0.get_or_insert_with(eco0_empty);
        if eco0.workSf.is_none() { eco0.workSf = Some(wsf); }
    }
    let eco0 = e.eco0.get_or_insert_with(eco0_empty);
    if eco0.renters.is_none() { eco0.renters = Some(renters); }
    if let Some(iw) = island_want { if eco0.islandWant.is_none() { eco0.islandWant = Some(iw); } }
}
fn eco0_empty() -> EconEco0 { EconEco0 { floorSf: None, workSf: None, renters: None, jobs: None, islandWant: None, mig: None } }

/// whyPay: once a year, why the town's pay moved.
fn why_pay(s: &mut GameState, p: &Posted) {
    let Some(w12) = p.wage12.map(|x| x.0) else { return };
    if s.month.0 % 12.0 != 0.0 { return; }
    let key = format!("town.wages:{}", number_to_string(s.month.0));
    let (openings, unemp, price_rel) = (p.openings.0, p.unemp.0, p.priceRel.0);
    why_once(s, &key, |_| {
        let mut n = JsMap::new();
        n.set("wage12", JsNum(w12)); n.set("openings", JsNum(round(openings))); n.set("unemp", JsNum(unemp)); n.set("priceRel", JsNum(price_rel));
        let mut ev = Ev::new("town.wages", format!("Wages {} {}%: {} openings, {}% unemployed",
            if w12 >= 0.0 { "up" } else { "down" }, to_fixed(w12.abs() * 100.0, 1), to_locale_string(round(openings)), to_fixed(unemp * 100.0, 1)));
        ev.a = Some(WhyEventA::City);
        ev.n = Some(n);
        ev
    }, |_| Vec::new());
}

/// whyOrders: once a year, the firms whose national orders moved most.
fn why_orders(s: &mut GameState) {
    let month = s.month.0;
    {
        let E = s.economy.as_ref().unwrap();
        if month % 12.0 != 0.0 || matches!(E.last, Nullable::Null) || E.xa0.is_none() { return; }
    }
    let mut E = whole(s.economy.take().unwrap());
    let names = firm_names(s);
    let nf = slot_n(&E.L);
    let mut S = vec![0.0; N];
    for n in 0..nf { S[ix(E.f.ind.get(n))] += E.f.xo.get(n); }
    struct Mv { n: usize, ch: f64, usd: f64 }
    let mut moves: Vec<Mv> = Vec::new();
    {
        let l = E.last.val().unwrap();
        let F = &mut E.f;
        for n in 0..nf {
            let i = ix(F.ind.get(n));
            let was = F.xo12.get(n);
            if F.id.get(n) >= 0.0 && was > 0.0 && S[i] > 0.0 && F.rev.get(n) > 0.0 {
                let b4 = l.buy.get(i).and_then(|b| b.get(4)).map_or(0.0, |x| x.0);
                let usd = b4 * F.xo.get(n) / S[i];
                let ch = F.xo.get(n) / was - 1.0;
                if usd >= 0.1 * F.rev.get(n) && ch.abs() >= 0.03 && names.contains_key(&num_key(F.id.get(n))) { moves.push(Mv { n, ch, usd }); }
            }
            F.xo12.set(n, F.xo.get(n));
        }
    }
    // a stable sort, as Array.prototype.sort (the comparator's NaN read as 0)
    moves.sort_by(|a, b| {
        let c = b.ch.abs() * b.usd - a.ch.abs() * a.usd;
        if c > 0.0 { std::cmp::Ordering::Greater } else if c < 0.0 { std::cmp::Ordering::Less } else { std::cmp::Ordering::Equal }
    });
    let nat_w = E.posted.as_ref().map(|p| p.natW.0).or(s.econ.natWageIdx.map(|x| x.0)).unwrap_or(1.0);
    let unit_cost = unit_coster(s, &mut E, nat_w);
    let mut evs = Vec::new();
    for mv in moves.iter().take(12) {
        let F = &E.f;
        let (n, ch, usd) = (mv.n, mv.ch, mv.usd);
        let id = F.id.get(n);
        let name = names.get(&num_key(id)).unwrap().to_string();
        let uc = unit_cost.of(F, n) - 1.0;
        let i = ix(F.ind.get(n));
        let q = F.q.get(n);
        let pc = |x: f64| format!("{}{}%", if x < 0.0 { "\u{2212}" } else { "+" }, to_fixed((x * 100.0).abs(), 0));
        let cost = format!("unit cost {} vs nation, quality {} vs its trade", pc(uc), pc(exp(q) - 1.0));
        let mut nm = JsMap::new();
        nm.set("orders", JsNum(ch)); nm.set("unitCost", JsNum(uc)); nm.set("quality", JsNum(q)); nm.set("exportsYr", JsNum(round(usd * 12.0)));
        let t = if ch >= 0.0 { format!("{name} won {}% more of national orders: {cost}", to_fixed(ch * 100.0, 0)) }
            else { format!("{name} lost {}% of its national orders: {cost}", to_fixed(-ch * 100.0, 0)) };
        let mut ev = Ev::new("firm.orders", t);
        ev.a = Some(WhyEventA::Firm); ev.aid = Some(number_to_string(id)); ev.name = Some(name); ev.n = Some(nm);
        evs.push((ev, i));
    }
    s.economy = Some(E.into());
    for (ev, i) in evs {
        let c = why_exports(s, i);
        why(s, ev, &[c]);
    }
}

// ---------------------------------------------------------------- the month, first half: who employs whom (economy.ts tickFirms)
/// economy.ts `stream`: mulberry32 on `s.streams.economy` only.
struct ERand { st: f64 }
impl ERand {
    fn of(s: &GameState) -> ERand {
        let st = s.streams.as_ref().and_then(|m| m.get("economy")).map(|v| v.0)
            .unwrap_or_else(|| crate::rng::channel_seed(s.seed.0, "economy"));
        ERand { st: to_int32(st) as f64 }
    }
    fn u(&mut self) -> f64 { let (st, v) = crate::rng::mulberry32_step(self.st); self.st = st; v }
    fn n(&mut self) -> f64 {
        let a = max(1e-12, self.u());
        let b = self.u();
        (-2.0 * log(a)).sqrt() * crate::fmath::cos(2.0 * std::f64::consts::PI * b)
    }
    fn done(&self, s: &mut GameState) { if let Some(m) = s.streams.as_mut() { m.set("economy", JsNum(self.st)); } }
}

/// A firm the engine sees: readFirms' `Seen`.
struct Seen { sec: &'static str, floor: &'static str, hc: f64, rent_mo: f64, z: f64, ind: Option<f64>, bank: Option<Bank>, deposit: f64 }
/// A firm's terms with its bank and what it opened with (its lease's books): debt over a year's earnings, rate, line, cash, debt, and the
/// deposit that cash has already paid
#[derive(Clone, Copy)]
struct Bank { lev: f64, rate: f64, line: f64, cash: f64, debt: f64, dep: f64 }
/// readFirms: every named firm in town, in the engine's own order (a Map by firm id).
fn read_firms(s: &GameState) -> (Vec<(f64, Seen)>, ById) {
    let m = s.month.0;
    let all = each_tenant(s, |t, housed, v| {
        let Some(fid) = t.fid.map(|v| v.0) else { return };
        let use_ = t.r#use.map_or("office", |u| u.as_str());
        let Some(floor) = FLOORS.iter().find(|f| **f == use_).copied() else { return };
        let rent_yr = if housed { super::tenant::rent_bill(t, m) } else { 0.0 };
        v.push((fid, Seen {
            sec: t.sector.as_str(), floor, hc: super::tenantmkt::tenant_heads(t), rent_mo: rent_yr / 12.0,
            z: t.fin.as_ref().map_or(0.0, super::tenant::sales_a_head), ind: t.ind.map(|v| v.0),
            bank: t.fin.as_ref().filter(|f| f.own.is_some()).map(|f| Bank { lev: f.lev.0, rate: super::tenant::own_rate(&s.econ, f), line: f.line.map_or(0.0, |v| v.0), cash: f.cash.0, debt: f.debt.0,
                dep: f.dep.or(t.deposit).map_or(0.0, |v| v.0) }),
            deposit: t.deposit.map_or(0.0, |v| v.0),
        }));
    });
    // a firm on several floors is read off the first
    let (mut out, mut at): (Vec<(f64, Seen)>, ById) = (Vec::with_capacity(all.len()), ById::default());
    for (fid, seen) in all { if at.get(fid).is_none() { at.set(fid, out.len()); out.push((fid, seen)); } }
    (out, at)
}

fn industry_ix(id: &str) -> usize { industry_index(id) }
/// assign: a new firm's industry (two draws whatever the answer).
fn assign(R: &mut ERand, sec: &str, floor: &str, intended: Option<f64>, lq: Option<&[JsNum]>) -> f64 {
    R.u(); let b = R.u();
    if let Some(x) = intended { if x >= 0.0 && x < N as f64 { return x; } }
    let opts = tb::TRADE_TO_INDUSTRY.iter().find(|(f, _)| *f == floor).and_then(|(_, m)| m.iter().find(|(k, _)| *k == sec)).map(|(_, o)| *o);
    let Some(opts) = opts.filter(|o| !o.is_empty()) else {
        return industry_ix(get(tb::FLOOR_DEFAULT, floor).unwrap()) as f64;
    };
    let w_of = |k: &str, w: f64| w * lq.and_then(|l| l.get(industry_ix(k))).map_or(1.0, |v| v.0);
    let tot = opts.iter().fold(0.0, |t, o| t + w_of(o.0, o.1));
    let mut x = b * tot;
    for (k, w) in opts { x -= w_of(k, *w); if x < 0.0 { return industry_ix(k) as f64; } }
    industry_ix(opts[opts.len() - 1].0) as f64
}

/// The firm columns, in COLS order: id, ind, sec, openM, then F64.
fn cols_mut(F: &mut FirmColumns) -> [&mut TypedArray; 38] {
    [&mut F.id, &mut F.ind, &mut F.sec, &mut F.openM, &mut F.hc, &mut F.z, &mut F.eq, &mut F.rev, &mut F.wages, &mut F.inputs,
     &mut F.rent, &mut F.prodTax, &mut F.interest, &mut F.incomeTax, &mut F.payout, &mut F.ebitda,
     &mut F.h0, &mut F.h1, &mut F.h2, &mut F.h3, &mut F.h4, &mut F.h5, &mut F.h6, &mut F.h7, &mut F.h8, &mut F.h9, &mut F.h10, &mut F.h11,
     &mut F.pay, &mut F.owe, &mut F.price, &mut F.xo, &mut F.xo12, &mut F.q, &mut F.lev, &mut F.rate, &mut F.line, &mut F.dep]
}
/// A typed array of `cap` zeros holding the first `n` of `a` (growCols, ensureSlots).
fn regrow(a: &TypedArray, n: usize, cap: usize) -> TypedArray {
    let k = n.min(a.len()).min(cap);
    match a {
        TypedArray::U8(v) => { let mut w = vec![0u8; cap]; w[..k].copy_from_slice(&v[..k]); TypedArray::U8(w) }
        _ => { let mut w = vec![0.0; cap]; for (i, x) in w.iter_mut().enumerate().take(k) { *x = a.get(i); } TypedArray::F64(w) }
    }
}
fn alloc_cols() -> FirmColumns {
    let f = || TypedArray::F64(Vec::new());
    FirmColumns {
        rent: f(), hc: f(), z: f(), eq: f(), rev: f(), wages: f(), inputs: f(), prodTax: f(), interest: f(), incomeTax: f(), payout: f(), ebitda: f(),
        h0: f(), h1: f(), h2: f(), h3: f(), h4: f(), h5: f(), h6: f(), h7: f(), h8: f(), h9: f(), h10: f(), h11: f(),
        pay: f(), owe: f(), price: f(), xo: f(), xo12: f(), q: f(), lev: f(), rate: f(), line: f(), dep: f(), id: f(), ind: TypedArray::U8(Vec::new()), sec: TypedArray::U8(Vec::new()), openM: f(),
    }
}
/// sfc.ts ensureSlots / addSlot.
fn add_slot(L: &mut Ledger) -> usize {
    let n = slot_n(L);
    let len = L.slot.cash.len();
    if n + 1 > len {
        let mut cap = len.max(64);
        while cap < n + 1 { cap *= 2; }
        L.slot.cash = regrow(&L.slot.cash, n, cap);
        L.slot.debt = regrow(&L.slot.debt, n, cap);
    }
    L.slot.n = JsNum((n + 1) as f64);
    L.slot.cash.set(n, 0.0); L.slot.debt.set(n, 0.0);
    n
}
fn grow_cols(E: &mut EconomyState) {
    let cap = E.L.slot.cash.len();
    if E.f.id.len() >= cap && E.f.rate.len() >= cap && E.f.dep.len() >= cap { return; }
    let n = slot_n(&E.L);
    for c in cols_mut(&mut E.f) { *c = regrow(c, n, cap); }
}
/// addFirm: a ledger slot and a row of columns.
fn add_firm(E: &mut EconomyState, id: f64, ind: f64, sec: f64, hc: f64, z: f64, m: f64) -> usize {
    let n = add_slot(&mut E.L);
    grow_cols(E);
    let c = &mut E.f;
    c.id.set(n, id); c.ind.set(n, ind); c.sec.set(n, sec); c.openM.set(n, m);
    for col in cols_mut(c).into_iter().skip(4) { col.set(n, 0.0); }
    c.hc.set(n, hc); c.z.set(n, z);
    n
}
/// sfc.ts compactSlots: the old index -> new index (-1 dropped).
fn compact_slots(L: &mut Ledger, keep: &[bool]) -> Vec<i64> {
    let sn = slot_n(L);
    let mut map = vec![0i64; sn];
    let mut j = 0usize;
    for i in 0..sn {
        if !keep[i] {
            let (c, d) = (L.slot.cash.get(i), L.slot.debt.get(i));
            if c.abs() > 1e-6 || d.abs() > 1e-6 { panic!("sfc.compactSlots: slot {i} closed holding cash {} debt {}", number_to_string(c), number_to_string(d)); }
            map[i] = -1; continue;
        }
        let (c, d) = (L.slot.cash.get(i), L.slot.debt.get(i));
        L.slot.cash.set(j, c); L.slot.debt.set(j, d); map[i] = j as i64; j += 1;
    }
    for i in j..sn { L.slot.cash.set(i, 0.0); L.slot.debt.set(i, 0.0); }
    L.slot.n = JsNum(j as f64);
    map
}
/// sfc.ts chargeOff
fn charge_off(L: &mut Ledger, n: usize) {
    let owed = L.slot.debt.get(n);
    if owed != 0.0 && !owed.is_nan() { write_off(L, n, owed); }
    L.slot.debt.set(n, 0.0);
}
/// The bank gives up on `owed` of what a firm owes it
fn write_off(L: &mut Ledger, n: usize, owed: f64) {
    let c = L.slot.cls.clone();
    let v = L.chargeOffs.get(&c).map_or(0.0, |x| x.0);
    L.chargeOffs.set(&c, JsNum(v + owed));
    L.slot.debt.add(n, -owed);
}
fn set_bank(F: &mut FirmColumns, n: usize, b: Option<Bank>) {
    if let Some(b) = b { F.lev.set(n, b.lev); F.rate.set(n, b.rate); F.line.set(n, b.line); }
}
/// The deposit a firm's lease asks for, out of its own cash to its landlord, and back when it asks for less
fn hold_deposit(E: &mut EconomyState, n: usize, deposit: f64) {
    let due = deposit - E.f.dep.get(n);
    if due == 0.0 { return; }
    if due > 0.0 { transfer(&mut E.L, Slot(n), LAND, due, "deposit", Some("firm>land:deposit")); }
    else { transfer(&mut E.L, LAND, Slot(n), -due, "deposit", Some("land>firm:deposit back")); }
    E.f.dep.set(n, deposit);
    E.f.eq.add(n, -due);
}
/// A named firm's row, as its lease reads it (tenant.rs); None before the row has a month on it
pub fn row_at(E: &EconomyState, n: usize) -> Option<super::tenant::Row> {
    let F = &E.f;
    if !(F.rev.get(n) > 0.0) { return None; }
    Some(super::tenant::Row { rev: F.rev.get(n), wages: F.wages.get(n), inputs: F.inputs.get(n), tax: F.prodTax.get(n), rent: F.rent.get(n),
        interest: F.interest.get(n), cash: cash_of(&E.L, Slot(n)), debt: debt_of(&E.L, Slot(n)) })
}
/// `row_at` for the firm `fid`, found by its id
pub fn row_of(s: &GameState, fid: Option<f64>) -> Option<super::tenant::Row> {
    let (E, fid) = (s.economy.as_ref()?, fid?);
    row_at(E, (0..slot_n(&E.L)).find(|&n| E.f.id.get(n) == fid)?)
}
/// closeBooks: a firm gone, its cash to its owners, its debt charged off.
fn close_books(L: &mut Ledger, n: usize) {
    let cash = cash_of(L, Slot(n));
    if cash > 0.0 {
        transfer(L, Slot(n), HH, cash * tb::LOCAL_OWNER_SHARE, "payout", Some("firm>hh:payout"));
        let rest = cash_of(L, Slot(n));
        transfer(L, Slot(n), ROW, rest, "payout", Some("firm>row:payout"));
    } else if cash < 0.0 {
        transfer(L, BANK, Slot(n), -cash, "overdraft", Some("bank>firm:overdraft at closing"));
    }
    charge_off(L, n);
}
/// openBooks: CASH_KEEP_M months of a firm's costs in the bank (and, at the opening, its trade's debt).
fn open_books(E: &mut EconomyState, n: usize, opw_m: f64, short: f64, opening: bool, bank: Option<Bank>) {
    let ind = ix(E.f.ind.get(n));
    if let Some(b) = bank {
        // a named firm brings the books it was founded with: its owners' cash and, if it was here before the game opened, its loans
        if opening { transfer(&mut E.L, BANK, Slot(n), b.cash, "open", Some("bank>firm:opening deposits")); }
        else { transfer(&mut E.L, ROW, Slot(n), b.cash, "capital", Some("row>firm:capital in")); }
        if b.debt > 0.0 { add_debt(&mut E.L, Slot(n), b.debt); }
        E.f.eq.set(n, b.cash - b.debt);
        return;
    }
    let gos = tb::INDUSTRY_GOS[ind];
    let rev = E.f.hc.get(n) * opw_m;
    let cash = tb::ECON_CASH_KEEP_M * rev * (1.0 - gos);
    if !opening {
        transfer(&mut E.L, ROW, Slot(n), cash, "capital", Some("row>firm:capital in"));
        E.f.eq.set(n, cash);
        return;
    }
    let debt = match financing(ind) {
        Some((lev, spread)) => min(lev, 1.0 / (max(0.01, short + spread) * tb::LENDER_COVER)) * 12.0 * gos * rev,
        None => 0.0,
    };
    transfer(&mut E.L, BANK, Slot(n), cash, "open", Some("bank>firm:opening deposits"));
    if debt > 0.0 { add_debt(&mut E.L, Slot(n), debt); }
    E.f.eq.set(n, cash - debt);
}

/// openingOffMap: the off-map firms' heads at the opening, by industry.
fn opening_off_map(s: &GameState, named: &[f64], con_open: f64) -> Vec<f64> {
    let jobs = s.econ.jobs.map_or(0.0, |v| v.0) / (1.0 - tb::NAT_OPEN_RATE);
    let named_tot = named.iter().fold(0.0, |a, v| a + v);
    let mut O = max(0.0, jobs - named_tot);
    let (ic, ig) = (tb::IND_CON as usize, tb::IND_GOV as usize);
    let _ = ig;
    let mut out = vec![0.0; N];
    let mut own = vec![0.0; N];
    let mut fixed = con_open;
    for i in 0..N {
        if i == ic || tb::INDUSTRY_OUTSIDE[i] != 0.0 { continue; }
        let of = tb::INDUSTRY_OFF_FLOOR[i];
        own[i] = max(0.0, tb::NAT_EMP_SHARE[i] * of * jobs - if of >= 1.0 { named[i] } else { 0.0 });
        fixed += own[i];
    }
    let k = if fixed > O { O / fixed } else { 1.0 };
    for i in 0..N { out[i] = k * own[i]; }
    out[ic] = k * con_open;
    O -= k * fixed;
    let mut d = vec![0.0; N];
    let mut dt = 0.0;
    let lq = s.econ.townLQ.as_deref();
    for i in 0..N {
        if i == ic || tb::INDUSTRY_OUTSIDE[i] != 0.0 { continue; }
        let of = tb::INDUSTRY_OFF_FLOOR[i];
        if of >= 1.0 { continue; }
        let l = lq.and_then(|l| l.get(i)).map_or(1.0, |v| v.0);
        d[i] = max(0.0, tb::NAT_EMP_SHARE[i] * l * (1.0 - of) * jobs - named[i]);
        dt += d[i];
    }
    for i in 0..N { if d[i] > 0.0 { out[i] += O * d[i] / dt; } }
    out
}
/// openingConstruction: construction's heads at the opening.
fn opening_construction(s: &GameState, E: &EconomyState, hm: &HouseholdMoney, named: &[f64], eng: &[f64], opw: &[f64]) -> f64 {
    let F = &E.f;
    let ic = tb::IND_CON as usize;
    let mut firm_rent = 0.0;
    for n in 0..slot_n(&E.L) { if F.id.get(n) >= 0.0 { firm_rent += F.rent.get(n); } }
    let mut D = 0.0;
    for i in 0..N {
        if i == ic { continue; }
        firm_rent += eng[i] * rent_per_head(s, i, opw);
        D += tb::IO_A_FLAT[i * N + ic] * (named[i] + eng[i]) * opw[i];
    }
    D += con_total(&construction_bought(s, hm, firm_rent));
    D / (1.0 - tb::IO_A_FLAT[ic * N + ic]) / opw[ic]
}
/// staff: each industry toward the heads its output needs.
fn staff(E: &mut EconomyState, persons: f64) {
    let ig = tb::IND_GOV as usize;
    let last = match &E.last { Nullable::Val(l) => l.impliedHeads.clone(), _ => return };
    let emp = E.emp.as_mut().unwrap();
    E.empPrev = Some(emp.clone());
    for i in 0..N {
        if i == ig {
            emp[i] = JsNum(E.gov0.map_or(emp[i].0, |v| v.0) * (persons / max(1.0, E.persons0.map_or(persons, |v| v.0))) * exp(E.swanLn.map_or(0.0, |v| v.0)));
            continue;
        }
        let target = last.get(i).map_or(f64::NAN, |v| v.0);
        let e = emp[i].0;
        emp[i] = JsNum(e + (target - e) * if target > e { tb::U_DOWN_SPEED } else { tb::U_UP_SPEED });
    }
}
fn tick_oil(s: &GameState, E: &mut EconomyState) {
    let e = &s.econ;
    E.lnOil = Some(JsNum(e.oilLn.map_or(0.0, |v| v.0)));
    if E.natCpi0.is_none() { E.natCpi0 = Some(JsNum(e.oilCpi0.or(e.natCpi).or(e.cpi).map_or(1.0, |v| v.0))); }
    E.oil = Some(JsNum(e.oil.map_or(tb::OIL_PRICE_2000, |v| v.0)));
}
fn nat_trend_now(E: &EconomyState, i: usize, kept: f64) -> f64 {
    E.natTr.as_ref().and_then(|v| v.get(i)).map_or(0.0, |v| v.0) - (tb::NAT_TREND[i] - tb::NAT_TREND_MEAN) * (1.0 - kept)
}
fn tender_orders(E: &mut EconomyState, month: f64, entry_yr: f64, size: f64) {
    let nf = slot_n(&E.L);
    if nf == 0 { return; }
    let F = &mut E.f;
    let mut H = vec![0.0; N];
    let mut S = vec![0.0; N];
    for n in 0..nf { let i = ix(F.ind.get(n)); H[i] += F.hc.get(n); S[i] += F.xo.get(n); }
    let pull = |F: &FirmColumns, n: usize| {
        let p = F.price.get(n);
        exp(F.q.get(n)) * pow(if p > 0.0 { p } else { 1.0 }, -tb::INDUSTRY_SUBST_ELAST[ix(F.ind.get(n))])
    };
    let sh: Vec<f64> = fv(E.lnShare.as_ref().unwrap());
    if E.xa0.is_none() {
        if !(0..nf).any(|n| F.price.get(n) > 0.0) { return; }
        let mut a0 = vec![0.0; N];
        for n in 0..nf { let i = ix(F.ind.get(n)); if H[i] > 0.0 { a0[i] += F.hc.get(n) / H[i] * pull(F, n); } }
        E.xa0 = Some(a0.iter().map(|v| JsNum(if *v > 0.0 { *v } else { 1.0 })).collect());
        for n in 0..nf {
            let i = ix(F.ind.get(n));
            let x = if H[i] > 0.0 { F.hc.get(n) / H[i] * exp(sh[i]) } else { 0.0 };
            F.xo.set(n, x); let x2 = F.xo.get(n); F.xo12.set(n, x2);
        }
        E.xoTot = Some(H.iter().enumerate().map(|(i, h)| JsNum(if *h > 0.0 { exp(sh[i]) } else { 0.0 })).collect());
        return;
    }
    let a0 = fv(E.xa0.as_ref().unwrap());
    if E.xoTot.is_none() { E.xoTot = Some(jsv(&S)); }
    let r = 1.0 / tb::TENDER_M;
    let fill = E.posted.as_ref().and_then(|p| p.fill.as_ref()).map(|v| fv(v));
    let can = |i: usize| match &fill { Some(f) if f.get(i).is_some_and(|x| x.is_finite()) => max(0.0, f[i]) / (1.0 - tb::NAT_OPEN_RATE), _ => 1.0 };
    // ORDERS ARE WON BY THE FIRMS THERE TO BID. When a firm closes, its share of its trade's bidders goes with it, and its old customers
    // find a new supplier wherever there is one. A trade went on winning what all its firms had won, so those left had a closed employer's
    // orders back within the year. In Germany a mass layoff still costs its region more jobs four years on than in its first
    // (Gathmann, Helm and Schonberg 2020). New bidders come as founders do when a town has more workers than firms: half of the gap a
    // year (ENTRY_PER_LS).
    if month >= 0.0 {
        let back = 1.0 - pow(1.0 - tb::ENTRY_PER_LS, 1.0 / 12.0);
        for b in E.bidders.get_or_insert_with(|| vec![JsNum(1.0); N]) { b.0 += (1.0 - b.0) * back; }
    }
    let bid = |i: usize| E.bidders.as_ref().and_then(|b| b.get(i)).map_or(1.0, |b| b.0);
    let pool: Vec<f64> = S.iter().enumerate().map(|(i, v)| (r * size * bid(i) + entry_yr / 12.0 * v) * can(i)).collect();
    for v in S.iter_mut() { *v = 0.0; }
    let now = &*F;
    let pulls = super::lanes::each(nf, 1000, |n| pull(now, n));
    for n in 0..nf {
        let i = ix(F.ind.get(n));
        if !(H[i] > 0.0) { continue; }
        let x = (1.0 - r - if F.id.get(n) < 0.0 { tb::EXIT_YR / 12.0 } else { 0.0 }) * F.xo.get(n) + pool[i] * F.hc.get(n) / H[i] * pulls[n] / atf(&a0, i);
        F.xo.set(n, x);
        S[i] += F.xo.get(n);
    }
    let sh = E.lnShare.as_mut().unwrap();
    let tot = E.xoTot.as_mut().unwrap();
    for i in 0..N { if H[i] > 0.0 { sh[i] = JsNum(log(max(1e-6, S[i]))); tot[i] = JsNum(S[i]); } }
}
fn tick_exports(s: &GameState, E: &mut EconomyState, R: &mut ERand) {
    let e = &s.econ;
    if E.lnNat.is_none() || E.natTr.is_none() || E.lnShare.is_none() {
        E.lnNat = Some(vec![JsNum(0.0); N]); E.lnShare = Some(vec![JsNum(0.0); N]);
        E.natTr = Some((0..N).map(|i| JsNum(tb::NAT_TREND[i] + tb::NAT_TREND_SD * R.n())).collect());
        E.gap0 = Some(JsNum(e.nat.as_ref().and_then(|n| n.gap).map_or(0.0, |v| v.0))); E.swanLn = Some(JsNum(0.0));
        return;
    }
    if E.natX.is_none() { E.natX = Some(vec![JsNum(0.0); N]); }
    let z0 = E.natZ.map_or(0.0, |v| v.0);
    let mut z = 0.0;
    let kept = pow(0.5, max(0.0, s.month.0 - E.openM.0) / 12.0 / tb::NAT_TREND_HALF_Y);
    for i in 0..N {
        let u = R.u();
        let uni = 3f64.sqrt() * (2.0 * u - 1.0);
        let tr = E.natTr.as_mut().unwrap();
        tr[i] = JsNum(tr[i].0 + ((tb::NAT_TREND[i] - tr[i].0) / tb::NAT_TREND_TAU_M + tb::NAT_TREND_SD * (2.0 / tb::NAT_TREND_TAU_M).sqrt() * uni));
        let now = nat_trend_now(E, i, kept);
        let X = E.natX.as_mut().unwrap();
        X[i] = JsNum(X[i].0 + now / 12.0);
        z += tb::NAT_EMP_SHARE[i] * exp(X[i].0);
    }
    let nz = log(z);
    E.natZ = Some(JsNum(nz));
    for i in 0..N {
        let now = nat_trend_now(E, i, kept);
        let ln = E.lnNat.as_mut().unwrap();
        ln[i] = JsNum(ln[i].0 + (tb::NAT_LABOUR_FORCE_GROWTH / 12.0 + now / 12.0 - (nz - z0)));
    }
    let lf_now = e.eco.as_ref().map(|x| x.lf.0);
    let past = E.lfPast.get_or_insert_with(Vec::new);
    if let Some(lf) = lf_now { if lf > 0.0 { past.push(JsNum(lf)); if past.len() > 13 { past.remove(0); } } }
    let g_ex = if past.len() == 13 && past[0].0 > 0.0 { log(past[12].0 / past[0].0) - tb::NAT_LABOUR_FORCE_GROWTH } else { 0.0 };
    // THE ORDERS A TOWN WINS GO WITH THE FIRMS IT HAS, AND THOSE WITH ITS WORKERS: a constant number of firms for each worker
    // "requires that the number of firms grow so that labor demand can meet the increase in labor supply" (Karahan, Pugsley
    // and Sahin, New York Fed Staff Report 888, equation 1). So the nation's re-tender is won at the opening's share times how the
    // town's labour force has grown against the nation's. It was the opening's share alone: a town that grew by a quarter
    // lost the orders its new firms had won and kept its newcomers out of work, and one that shrank won back orders nobody
    // was there to fill.
    let mut size = 1.0;
    if let Some(lf) = lf_now.filter(|x| *x > 0.0) {
        let nat = exp(tb::NAT_LABOUR_FORCE_GROWTH * max(0.0, s.month.0 - E.openM.0) / 12.0);
        size = lf / nat / E.lf0.get_or_insert(JsNum(lf / nat)).0;
    }
    tender_orders(E, s.month.0, max(0.0, tb::ENTRY_YR + tb::ENTRY_PER_LS * g_ex), size);
    E.swanLn = Some(JsNum(E.swanLn.map_or(0.0, |v| v.0) + log(max(0.5, 1.0 + e.bsJobPull.map_or(0.0, |v| v.0)))));
    if let Some(sw) = e.swanSec.as_ref() {
        let lvl = E.swanInd.get_or_insert_with(|| vec![JsNum(0.0); N]);
        for (k, g) in sw.0.iter() {
            let mut rows: Vec<(&str, f64)> = Vec::new();
            for (_, fl) in tb::TRADE_TO_INDUSTRY { if let Some((_, r)) = fl.iter().find(|(s2, _)| *s2 == k.as_str()) { for (id, w) in r.iter() { rows.push((id, *w)); } } }
            let tot = rows.iter().fold(0.0, |a, r| a + r.1);
            for (id, w) in rows { let j = industry_ix(id); lvl[j] = JsNum(lvl[j].0 + g.0 * w / max(1e-9, tot)); }
        }
    }
}

/// tickLinks: who sells to whom, by name.
fn tick_links(s: &mut GameState, E: &mut EconomyState, R: &mut ERand, opening: bool) {
    let nf = slot_n(&E.L);
    let m = s.month.0;
    // the rows as plain numbers (a Float32Array's element read as JavaScript reads it)
    let (mut ls, mut lc, mut lj, mut lm0, mut lren, mut lfl): (Vec<f64>, Vec<f64>, Vec<f64>, Vec<f64>, Vec<f64>, Vec<f64>) = match E.lk.as_ref() {
        Some(l) => {
            let v = |a: &TypedArray| (0..a.len()).map(|i| a.get(i)).collect::<Vec<f64>>();
            (v(&l.s), v(&l.c), v(&l.j), v(&l.m0), v(&l.ren), v(&l.f))
        }
        None => Default::default(),
    };
    let mut dz: JsMap<JsNum> = E.linkDz.take().unwrap_or_else(JsMap::new);
    let quiet = opening || matches!(E.last, Nullable::Null) || m - E.openM.0 < tb::LINKS_PER_FIRM + 1.0;
    // the slot of each named firm by id (a Map: insertion order is slot order)
    let mut slot_ix = ById::default();
    let mut slot_order: Vec<(f64, usize)> = Vec::new();
    for n in 0..nf { let id = E.f.id.get(n); if id >= 0.0 { if slot_ix.set(id, n).is_none() { slot_order.push((id, n)); } else { let p = slot_order.iter().position(|x| num_key(x.0) == num_key(id)).unwrap(); slot_order[p].1 = n; } } }
    let F = &E.f;
    let cost_m = |n: usize| max(1.0, F.wages.get(n) + F.inputs.get(n) + F.rent.get(n));
    let distressed = |L: &Ledger, n: usize| cash_of(L, Slot(n)) < cost_m(n);
    let mut gone: Vec<(f64, String, &'static str, Option<f64>)> = Vec::new();
    for x in s.econ.streetFailed.as_deref().unwrap_or(&[]) {
        let Some(fid) = x.fid.map(|v| v.0) else { continue };
        if !(x.m.0 >= m - 1.0) || x.to.is_some() { continue; }
        let w = if x.why.map(|w| w.as_str()) == Some("dark") { "closed" } else { "left town" };
        match gone.iter_mut().find(|g| num_key(g.0) == num_key(fid)) {
            Some(g) => { g.1 = x.name.clone(); g.2 = w; g.3 = x.whyId.map(|v| v.0); }
            None => gone.push((fid, x.name.clone(), w, x.whyId.map(|v| v.0))),
        }
    }
    let gone_of = |fid: f64| gone.iter().find(|g| num_key(g.0) == num_key(fid)).cloned();
    // the losses, collected then recorded in order (why needs the state)
    struct Loss { sf: f64, cf: f64, share: f64, flow: f64, how: &'static str, cause: Option<f64> }
    let mut losses: Vec<Loss> = Vec::new();
    let loss_of = |l: usize, how: &'static str, cause: Option<f64>, ls: &[f64], lc: &[f64], lfl: &[f64], dz: &mut JsMap<JsNum>, losses: &mut Vec<Loss>| {
        let sf = ls[l];
        let Some(ns) = slot_ix.get(sf) else { return };
        let share = min(0.6, lfl[l] / max(1.0, F.rev.get(ns)));
        if !(share > 0.0) || quiet { return; }
        let k = number_to_string(sf);
        let v = dz.get(&k).map_or(0.0, |x| x.0);
        dz.set(&k, JsNum(v + log(1.0 - share)));
        if share < 0.02 { return; }
        losses.push(Loss { sf, cf: lc[l], share, flow: lfl[l], how, cause });
    };
    // ---- 1. links whose firm is gone, and contracts up for renewal
    let mut keep = vec![true; ls.len()];
    // the supplier's and the customer's slot of each link kept
    let mut ends: Vec<(usize, usize)> = Vec::with_capacity(ls.len());
    for l in 0..ls.len() {
        let ns = slot_ix.get(ls[l]);
        let Some(nc) = slot_ix.get(lc[l]) else {
            let g = gone_of(lc[l]);
            let how = g.as_ref().map_or("gone", |g| g.2);
            loss_of(l, how, g.and_then(|g| g.3), &ls, &lc, &lfl, &mut dz, &mut losses);
            keep[l] = false; continue;
        };
        let Some(ns) = ns else { keep[l] = false; continue };
        if lren[l] <= m {
            let dist = distressed(&E.L, ns);
            let p = tb::SWITCH_P + if dist { tb::SWITCH_DISTRESS } else { 0.0 };
            if R.u() < p {
                loss_of(l, if dist { "at renewal, short of cash" } else { "at renewal, to a better offer" }, None, &ls, &lc, &lfl, &mut dz, &mut losses);
                keep[l] = false; continue;
            }
            lren[l] = m + tb::LINK_TERM_LO + (R.u() * tb::LINK_TERM_SPAN).floor();
        }
        ends.push((ns, nc));
    }
    if keep.iter().any(|k| !k) {
        for col in [&mut ls, &mut lc, &mut lj, &mut lm0, &mut lren, &mut lfl] {
            let mut i = 0;
            col.retain(|_| { let k = keep[i]; i += 1; k });
        }
    }
    // ---- 2. firms short of named suppliers sign one a month
    // (by the customer's slot: how many it has, and those of a firm short of them)
    let mut have = vec![0.0; nf];
    for &(_, nc) in &ends { have[nc] += 1.0; }
    let mut sup_of: FxMap<usize, Vec<usize>> = FxMap::default();
    for &(ns, nc) in &ends { if have[nc] < tb::LINKS_PER_FIRM { sup_of.entry(nc).or_default().push(ns); } }
    let mut by_ind: Vec<Vec<usize>> = vec![Vec::new(); N];
    for (_, n) in &slot_order { by_ind[ix(F.ind.get(*n))].push(*n); }
    let rpc = fv(&E.rpc);
    let mut wj = vec![0.0; N];
    let mut p_bar = vec![1.0; N];
    for j in 0..N {
        let (mut h, mut p) = (0.0, 0.0);
        for &n in &by_ind[j] { if F.price.get(n) > 0.0 { h += F.hc.get(n); p += F.hc.get(n) * F.price.get(n); } }
        if h > 0.0 { p_bar[j] = p / h; }
    }
    // what draws a buyer to each supplier of an industry: its size, its cash, its quality and its price, none of which a
    // signing moves, so each industry's are worked out at its first buyer
    let mut pulls: Vec<Option<Vec<f64>>> = vec![None; N];
    for &(fid, nc) in &slot_order {
        if have[nc] >= tb::LINKS_PER_FIRM { continue; }
        let (u1, u2) = (R.u(), R.u());
        let ci = ix(F.ind.get(nc));
        let row = &tb::IO_A_FLAT[ci * N..ci * N + N];
        let mut tot = 0.0;
        for j in 0..N { wj[j] = if !by_ind[j].is_empty() && !rpc.is_empty() { row[j] * rpc.get(j).copied().unwrap_or(0.0) } else { 0.0 }; tot += wj[j]; }
        if !(tot > 0.0) { continue; }
        let mut x = u1 * tot;
        let mut j = 0;
        while j < N - 1 { x -= wj[j]; if x < 0.0 { break; } j += 1; }
        let cand = &by_ind[j];
        let mut ct = 0.0;
        let pull = pulls[j].get_or_insert_with(|| cand.iter().map(|&n| {
            let cash_m = cash_of(&E.L, Slot(n)) / cost_m(n);
            let pr = F.price.get(n);
            F.hc.get(n) * (0.25 + min(1.0, cash_m / 3.0)) * exp(F.q.get(n)) * pow((if pr > 0.0 { pr } else { 1.0 }) / p_bar[j], -tb::INDUSTRY_SUBST_ELAST[j])
        }).collect());
        let mine = sup_of.get(&nc).map_or(&[][..], |l| &l[..]);
        let wt: Vec<f64> = cand.iter().zip(pull.iter()).map(|(&n, w)| {
            if n == nc || mine.contains(&n) { return 0.0; }
            ct += w; *w
        }).collect();
        if !(ct > 0.0) { continue; }
        let mut y = u2 * ct;
        let mut k = 0;
        while k < cand.len() - 1 { y -= wt[k]; if y < 0.0 { break; } k += 1; }
        let ns = cand[k];
        let sf = F.id.get(ns);
        ls.push(sf); lc.push(fid); lj.push(j as f64); lm0.push(m);
        lren.push(m + tb::LINK_TERM_LO + (R.u() * tb::LINK_TERM_SPAN).floor());
        let flow = min(tb::CUSTOMER_CAP * F.rev.get(ns), tb::LINK_SHARE / (have[nc] + 1.0) * F.rev.get(nc) * row[j] * rpc.get(j).copied().unwrap_or(0.0));
        lfl.push(flow);
        if !quiet && F.rev.get(ns) > 0.0 {
            let key = number_to_string(sf);
            let v = dz.get(&key).map_or(0.0, |x| x.0);
            dz.set(&key, JsNum(v + log(1.0 + min(0.5, flow / F.rev.get(ns)))));
        }
    }
    // linksOf: typed columns
    E.lk = Some(crate::state::types::Links {
        s: TypedArray::I32(ls.iter().map(|x| to_int32(*x)).collect()),
        c: TypedArray::I32(lc.iter().map(|x| to_int32(*x)).collect()),
        j: TypedArray::U8(lj.iter().map(|x| to_int32(*x) as u8).collect()),
        m0: TypedArray::I16(lm0.iter().map(|x| to_int32(*x) as i16).collect()),
        ren: TypedArray::I16(lren.iter().map(|x| to_int32(*x) as i16).collect()),
        f: TypedArray::F32(lfl.iter().map(|x| *x as f32).collect()),
    });
    E.linkDz = Some(dz);
    // the cause ledger: each loss, in the order it was found
    let ids: Vec<f64> = losses.iter().flat_map(|x| [x.sf, x.cf]).collect();
    let names: Vec<Option<String>> = names_of(s, &ids).into_iter().map(|n| n.map(String::from)).collect();
    for (x, names) in losses.into_iter().zip(names.chunks_exact(2)) {
        let sup = names[0].clone().unwrap_or_else(|| "a firm".into());
        let cus = names[1].clone().or_else(|| gone_of(x.cf).map(|g| g.1)).unwrap_or_else(|| "a customer".into());
        let mut n = JsMap::new();
        n.set("share", JsNum(x.share)); n.set("flowYr", JsNum(round(x.flow * 12.0)));
        let ev = Ev { a: Some(WhyEventA::Firm), aid: Some(number_to_string(x.sf)), name: Some(sup.clone()), n: Some(n),
            ..Ev::new("firm.lostCustomer", format!("{sup} lost {cus} ({}% of sales) · {}", to_fixed(x.share * 100.0, 0), x.how)) };
        let id = why(s, ev, &[x.cause]);
        let key = number_to_string(x.sf);
        let lk = E.lkLoss.get_or_insert_with(JsMap::new);
        let replace = match lk.get(&key) { None => true, Some(p) => p.m.0 < m - 24.0 || x.share >= p.share.0 };
        if replace { lk.set(&key, crate::state::types::EconomyStateLkLossEntry { id: JsNum(id), m: JsNum(m), share: JsNum(x.share) }); }
    }
    if let Some(lk) = E.lkLoss.as_mut() {
        let old: Vec<String> = lk.0.iter().filter(|(_, v)| v.m.0 < m - 24.0).map(|(k, _)| k.clone()).collect();
        for k in old { lk.remove(&k); }
    }
}

/// economy.ts tickFirms: the month's first half. Firms that closed close their books, new ones open theirs,
/// each industry staffs toward its orders, the off-map sample holds the rest, and the named links renew.
pub fn tick_firms(s: &mut GameState) {
    if s.households.is_none() { return; }
    // the households' month in money opens the off-map sample; a month after that asks only for their people
    let opens = s.economy.as_ref().is_none_or(|E| E.emp.is_none() || matches!(E.last, Nullable::Null));
    let hm = if opens { household_money(s) } else { None };
    let mut R = ERand::of(s);
    let (seen, seen_at) = read_firms(s);
    let opening = s.economy.is_none();
    let mut E = match s.economy.take() {
        Some(E) => whole(E),
        None => {
            let e = &s.econ;
            let L = Ledger { bal: JsMap::new(), loans: JsMap::new(), bonds: JsMap::new(), flow: JsMap::new(), chargeOffs: JsMap::new(), n: JsNum(0.0),
                slot: crate::state::types::LedgerSlot { cash: TypedArray::F64(Vec::new()), debt: TypedArray::F64(Vec::new()), n: JsNum(0.0), cls: "firm".into() } };
            let v = serde_json::json!({
                "v": 1, "openM": s.month.0, "f": serde_json::to_value(alloc_cols()).unwrap(), "nextOff": -1, "L": serde_json::to_value(&L).unwrap(),
                "w0": e.wageIdx.map_or(1.0, |v| v.0), "lnY0": e.nat.as_ref().and_then(|n| n.lnY).map_or(0.0, |v| v.0), "manuf0": e.manufIdx.map_or(1.0, |v| v.0),
                "tech0": e.nat.as_ref().and_then(|n| n.techLn).map_or(0.0, |v| v.0),
                "rpc": [], "X0": [], "sig0": [], "prod0": [], "sigW": [], "last": null,
            });
            serde_json::from_value(v).expect("a new economy")
        }
    };
    if E.tech0.is_none() { E.tech0 = Some(JsNum(s.econ.nat.as_ref().and_then(|n| n.techLn).map_or(0.0, |v| v.0))); }
    E.L.flow = JsMap::new(); E.L.n = JsNum(0.0);
    tick_oil(s, &mut E);
    tick_exports(s, &mut E, &mut R);
    let short = short_index_of(&s.econ) / 100.0;
    let (opw, _) = per_head(opt(s.econ.wageIdx, 1.0));

    // ---- the named firms: gone ones close, new ones get an industry and books
    // (a save from before firms had a bank has no such column yet)
    let older = !opening && !E.f.id.is_empty() && E.f.rate.is_empty();
    // (nor of the deposits its landlords hold: those were paid before)
    let deps = !opening && !E.f.id.is_empty() && E.f.dep.is_empty();
    grow_cols(&mut E);
    // a firm that closes or opens: its share of the trade's heads, off or onto those that bid for its orders (tender_orders)
    let trade: Vec<f64> = E.cur.as_ref().map_or(Vec::new(), |c| fv(&c.heads));
    let bids = |E: &mut EconomyState, n: usize, sign: f64| {
        let i = ix(E.f.ind.get(n));
        let (hc, all) = (E.f.hc.get(n), atf(&trade, i));
        if let (Some(b), true) = (E.bidders.as_mut().and_then(|b| b.get_mut(i)), all > 0.0) { b.0 += sign * hc / all; }
    };
    {
        let n0 = slot_n(&E.L);
        let mut keep = vec![false; n0];
        let mut have = vec![false; seen.len()];
        for n in 0..n0 {
            let id = E.f.id.get(n);
            if id < 0.0 { keep[n] = true; continue; }
            let Some(k) = seen_at.get(id) else {
                if !opening { if let Some(emp) = E.emp.as_mut() { let i = ix(E.f.ind.get(n)); emp[i] = JsNum(max(0.0, emp[i].0 - E.f.hc.get(n))); } }
                bids(&mut E, n, -1.0);
                close_books(&mut E.L, n); keep[n] = false; continue;
            };
            let sn = &seen[k].1;
            E.f.hc.set(n, sn.hc); E.f.z.set(n, sn.z); E.f.rent.set(n, sn.rent_mo); have[k] = true; keep[n] = true;
            if let Some(b) = sn.bank {
                // an older save lent every firm whatever it lost, and kept it at no cash: its bank writes off what no bank would have lent, and its
                // owners put in what any firm opens with, so the weak ones fail over the months ahead and not all in one
                if older {
                    let d = max(0.0, E.L.slot.debt.get(n) - max(0.0, b.line));
                    if d > 0.0 { write_off(&mut E.L, n, d); }
                    let costs = E.f.wages.get(n) + E.f.inputs.get(n) + E.f.prodTax.get(n) + E.f.rent.get(n) + E.f.interest.get(n);
                    let put = max(0.0, tb::ECON_CASH_KEEP_M * costs - cash_of(&E.L, Slot(n)));
                    if put > 0.0 && put.is_finite() { transfer(&mut E.L, ROW, Slot(n), put, "capital", Some("row>firm:capital in")); }
                    E.f.eq.add(n, d + if put.is_finite() { put } else { 0.0 });
                }
                set_bank(&mut E.f, n, sn.bank);
                if deps { E.f.dep.set(n, sn.deposit); }
                hold_deposit(&mut E, n, sn.deposit);
            }
        }
        if keep.iter().any(|k| !k) {
            let map = compact_slots(&mut E.L, &keep);
            let moves: Vec<(usize, usize)> = map.iter().enumerate().filter(|&(n, &j)| j >= 0 && j as usize != n).map(|(n, &j)| (n, j as usize)).collect();
            for col in cols_mut(&mut E.f) {
                match col {
                    TypedArray::F64(v) if n0 <= v.len() => for &(n, j) in &moves { v[j] = v[n]; },
                    col => for &(n, j) in &moves { let v = col.get(n); col.set(j, v); },
                }
            }
        }
        for (k, (fid, sn)) in seen.iter().enumerate() {
            if have[k] { continue; }
            let ind = assign(&mut R, sn.sec, sn.floor, sn.ind, s.econ.townLQ.as_deref());
            let sec = tb::SECTORS.iter().position(|x| *x == sn.sec).map_or(-1.0, |p| p as f64);
            let n = add_firm(&mut E, *fid, ind, sec, sn.hc, sn.z, s.month.0);
            if !opening { bids(&mut E, n, 1.0); }
            E.f.rent.set(n, sn.rent_mo);
            set_bank(&mut E.f, n, sn.bank);
            open_books(&mut E, n, atf(&opw, ix(ind)), short, opening, sn.bank);
            if let Some(b) = sn.bank { E.f.dep.set(n, b.dep); hold_deposit(&mut E, n, sn.deposit); }
        }
    }
    if let Some(b) = E.bidders.as_mut() { for x in b.iter_mut() { x.0 = max(0.0, x.0); } }
    let nf = slot_n(&E.L);
    let mut named = vec![0.0; N];
    for n in 0..nf { if E.f.id.get(n) >= 0.0 { named[ix(E.f.ind.get(n))] += E.f.hc.get(n); } }

    // ---- each industry's employment, and the off-map sample that holds what the named firms do not
    let ig = tb::IND_GOV as usize;
    debug_assert_eq!(hm.is_some(), opening || E.emp.is_none() || matches!(E.last, Nullable::Null));
    if let Some(hm) = &hm {
        let eng0 = opening_off_map(s, &named, 0.0);
        let con_open = opening_construction(s, &E, hm, &named, &eng0, &opw);
        let eng = opening_off_map(s, &named, con_open);
        E.gov0 = Some(JsNum(eng[ig]));
        let emp: Vec<f64> = (0..N).map(|i| eng[i] + named[i]).collect();
        E.emp = Some(jsv(&emp)); E.emp0 = Some(jsv(&emp)); E.empPrev = Some(jsv(&emp));
    } else { staff(&mut E, register_persons(s)); }
    let emp = fv(E.emp.as_ref().unwrap());
    let has_last = !matches!(E.last, Nullable::Null);
    if !opening && has_last && E.XJ0.is_none() {
        let w0 = if E.w0.0 == 0.0 || E.w0.0.is_nan() { 1.0 } else { E.w0.0 };
        let opw0 = per_head(w0).0;
        E.XJ0 = Some(E.X0.iter().enumerate().map(|(j, v)| JsNum(v.0 / max(1e-9, atf(&opw0, j)))).collect());
    }
    if !opening && has_last {
        if E.sigma.is_none() { E.sigma = Some(emp.iter().enumerate().map(|(i, v)| JsNum(if *v > 0.0 { min(1.0, named[i] / v) } else { 0.0 })).collect()); }
        if E.x0.is_none() { E.x0 = Some(emp.iter().enumerate().map(|(i, v)| JsNum(v * opw[i])).collect()); }
        if E.emp0.is_none() { E.emp0 = Some(jsv(&emp)); }
    }
    let off: Vec<f64> = (0..N).map(|i| max(0.0, emp[i] - named[i])).collect();
    if opening {
        for i in 0..N {
            for _ in 0..(tb::OFF_PER as usize) {
                let id = E.nextOff.0; E.nextOff = JsNum(id - 1.0);
                let z = tb::OFF_Z_SIG * R.n() / (1.0 - tb::OFF_Z_RHO * tb::OFF_Z_RHO).sqrt();
                let n = add_firm(&mut E, id, i as f64, tb::NO_SEC, off[i] / tb::OFF_PER, z, s.month.0);
                open_books(&mut E, n, opw[i], short, true, None);
            }
        }
    } else {
        for n in 0..slot_n(&E.L) {
            if E.f.id.get(n) < 0.0 {
                let i = ix(E.f.ind.get(n));
                E.f.hc.set(n, off[i] / tb::OFF_PER);
                let z = tb::OFF_Z_RHO * E.f.z.get(n) + tb::OFF_Z_SIG * R.n();
                E.f.z.set(n, z);
            }
        }
    }
    let heads: Vec<f64> = (0..N).map(|i| named[i] + off[i]).collect();
    E.cur = Some(crate::state::types::EconomyStateCur { m: s.month, heads: jsv(&heads), named: jsv(&named), eng: jsv(&emp) });
    tick_links(s, &mut E, &mut R, opening);
    s.economy = Some(E.into());
    R.done(s);
}

/// economy.ts firmLinks: a named firm's customers and suppliers on the link book — who, the flow a month, its share of
/// the seller's sales, since when, and a supplier's industry — the biggest flows first.
pub(crate) fn firm_links(s: &GameState, fid: f64) -> serde_json::Value {
    use serde_json::json;
    let (mut cust, mut sup): (Vec<(f64, serde_json::Value)>, Vec<(f64, serde_json::Value)>) = (Vec::new(), Vec::new());
    if let (Some(E), Some(lk)) = (s.economy.as_ref(), s.economy.as_ref().and_then(|e| e.lk.as_ref())) {
        let names = firm_names(s);
        let F = &E.f;
        let n_slots = E.L.slot.n.0 as usize;
        let rev_of = |id: f64| { for n in 0..n_slots { if F.id.get(n) == id { return F.rev.get(n); } } 0.0 };
        let nm = |id: f64| names.get(&num_key(id)).copied().unwrap_or("a firm");
        for l in 0..lk.s.len() {
            let (sl, cl, fl, m0) = (lk.s.get(l), lk.c.get(l), lk.f.get(l), lk.m0.get(l));
            if sl == fid { cust.push((fl, json!({ "fid": cl, "name": nm(cl), "flow": fl, "share": fl / max(1.0, rev_of(fid)), "since": m0 }))); }
            if cl == fid {
                let label = tb::INDUSTRY_LABELS.get(lk.j.get(l) as usize).copied().unwrap_or("undefined");
                sup.push((fl, json!({ "fid": sl, "name": nm(sl), "flow": fl, "share": fl / max(1.0, rev_of(sl)), "since": m0, "industry": label })));
            }
        }
    }
    super::firmops::js_sort_by(&mut cust, |a, b| b.0 - a.0);
    super::firmops::js_sort_by(&mut sup, |a, b| b.0 - a.0);
    json!({ "customers": cust.into_iter().map(|x| x.1).collect::<Vec<_>>(), "suppliers": sup.into_iter().map(|x| x.1).collect::<Vec<_>>() })
}

//! economy.ts, the month's second half: the money (`tickEconomy`), and the
//! month as the engine will read it (`economyToEngine`), with what they call
//! of sfc.ts (the ledger), households.ts (the register's money and labour)
//! and market.ts (the lenders). Ported value for value: the same operations
//! in the same order, so the same doubles.
#![allow(non_snake_case)]
use std::collections::HashMap;

use crate::fmath::{exp, log, pow};
use crate::fmt::{number_to_string, to_fixed, to_locale_string};
use crate::jsnum::{fixed, imul, max, min, round, to_int32};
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
fn industry_index(id: &str) -> usize { tb::INDUSTRY_IDS.iter().position(|x| *x == id).expect("an industry") }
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
fn add_to(L: &mut Ledger, a: Acc, v: f64) {
    match a {
        Slot(n) => L.slot.cash.add(n, v),
        Named(k) => { let b = L.bal.get(k).map_or(0.0, |x| x.0); L.bal.set(k, JsNum(b + v)); }
    }
}
/// transfer (sfc.ts): the one way money moves.
pub fn transfer(L: &mut Ledger, from: Acc, to: Acc, amount: f64, what: &str, key: Option<&str>) {
    if !amount.is_finite() {
        let fs = match from { Slot(n) => n.to_string(), Named(k) => k.to_string() };
        let ts = match to { Slot(n) => n.to_string(), Named(k) => k.to_string() };
        panic!("sfc.transfer: non-finite amount {} {fs}>{ts}:{what}", number_to_string(amount));
    }
    if amount == 0.0 { return; }
    add_to(L, from, -amount);
    add_to(L, to, amount);
    let k = match key { Some(k) => k.to_string(), None => format!("{}>{}:{what}", class_of(L, from), class_of(L, to)) };
    let f = L.flow.get(&k).map_or(0.0, |x| x.0);
    L.flow.set(&k, JsNum(f + amount));
    L.n = JsNum(L.n.0 + 1.0);
}
pub fn cash_of(L: &Ledger, a: Acc) -> f64 { match a { Slot(n) => L.slot.cash.get(n), Named(k) => L.bal.get(k).map_or(0.0, |x| x.0) } }
pub fn debt_of(L: &Ledger, a: Acc) -> f64 { match a { Slot(n) => L.slot.debt.get(n), Named(k) => L.loans.get(k).map_or(0.0, |x| x.0) } }
fn add_debt(L: &mut Ledger, a: Acc, v: f64) {
    match a {
        Slot(n) => L.slot.debt.add(n, v),
        Named(k) => { let b = L.loans.get(k).map_or(0.0, |x| x.0); L.loans.set(k, JsNum(b + v)); }
    }
}
pub fn lend(L: &mut Ledger, b: Acc, amount: f64, key: Option<&str>) {
    if !(amount > 0.0) { return; }
    transfer(L, BANK, b, amount, "loan", key);
    add_debt(L, b, amount);
}
pub fn repay(L: &mut Ledger, b: Acc, amount: f64, key: Option<&str>) {
    let a = min(amount, debt_of(L, b));
    if !(a > 0.0) { return; }
    transfer(L, b, BANK, a, "repay", key);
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
    let mut slot = |x: f64, wage: f64, un: f64, w: f64, wages: &mut f64| -> f64 {
        if x == tb::EMP_NONE || (books && x == tb::EMP_OTHER) { return 0.0; }
        if x == tb::EMP_RETIRED { pensions += w * wage / 12.0; return wage / 12.0; }
        if x == tb::EMP_UNEMP { let v = if un <= tb::UI_MONTHS { (tb::UI_REPLACE * wage) / 12.0 } else { 0.0 }; ui += w * v; return v; }
        *wages += w * wage / 12.0;
        wage / 12.0
    };
    for i in 0..(r.n.0 as usize) {
        let w = a.wt.get(i);
        hh += w;
        persons += w * (a.adults.get(i) + a.kids.get(i));
        let gross = slot(a.emp1.get(i), a.wage1.get(i), a.un1.get(i), w, &mut wages)
            + slot(a.emp2.get(i), a.wage2.get(i), a.un2.get(i), w, &mut wages)
            + slot(a.emp3.get(i), a.wage3.get(i), a.un3.get(i), w, &mut wages);
        let t = tax_rate(gross * 12.0, e);
        tax += w * gross * t;
        tax_local += w * gross * tb::STATE_LOCAL_TAX;
        let ten = a.ten.get(i);
        if ten == tb::TEN_RENT || ten == tb::TEN_MAINLAND { rent += w * a.rent.get(i); }
        else if ten == tb::TEN_OWN {
            if a.mort.get(i) > 0.0 { mortgage += w * a.mortPmt.get(i); }
            owner_cost += w * (tb::TAX_INS / 12.0) * a.hval.get(i);
            owner_value += w * a.hval.get(i);
        }
    }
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
/// isPlaced (households.ts)
fn is_placed(x: f64) -> bool { x >= 0.0 || x < tb::EMP_OFF }
/// registerPayroll (households.ts): each industry's payroll and earners, as its earners are paid.
pub fn register_payroll(s: &GameState) -> Option<(Vec<f64>, Vec<f64>)> {
    let r = s.households.as_ref()?;
    let a = reg_a(s)?;
    let (mut wages, mut earners) = (vec![0.0; N], vec![0.0; N]);
    for i in 0..(r.n.0 as usize) {
        let w = a.wt.get(i);
        for (emp, ind, wage) in [(&a.emp1, &a.ind1, &a.wage1), (&a.emp2, &a.ind2, &a.wage2), (&a.emp3, &a.ind3, &a.wage3)] {
            let k = ind.get(i);
            if is_placed(emp.get(i)) && k != tb::IND_NONE {
                // (a Float64Array written past its end keeps nothing)
                let k = ix(k);
                if k < N { wages[k] += w * wage.get(i) / 12.0; earners[k] += w; }
            }
        }
    }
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
    for i in 0..(r.n.0 as usize) {
        let w = a.wt.get(i);
        let (ad, k) = (a.adults.get(i), a.kids.get(i));
        o.households += w;
        o.persons += w * (ad + k);
        o.kids += w * k;
        let couple = min(ad, if a.partner.get(i) == 1.0 { 2.0 } else { 1.0 });
        let oth = ad - couple;
        if a.age.get(i) >= 65.0 { o.old += w * couple; } else { o.work += w * couple; }
        if a.oAge.get(i) >= 65.0 { o.old += w * oth; } else { o.work += w * oth; }
        let t = a.ten.get(i);
        if t == tb::TEN_RENT { o.island_renters += w; o.island_persons += w * (ad + k); o.island_kids += w * k; }
        else if t == tb::TEN_MAINLAND { o.mainland_renters += w; }
        else if t == tb::TEN_OWN { o.owners += w; }
        else { o.doubled += w; }
        for x in [a.emp1.get(i), a.emp2.get(i), a.emp3.get(i)] {
            if x == tb::EMP_NONE || x == tb::EMP_RETIRED { continue; }
            if x == tb::EMP_UNEMP { o.unemployed += w; } else { o.employed += w; }
        }
    }
    o.lf = o.employed + o.unemployed;
    Some(o)
}
/// thetaNat (households.ts): the nation's labour-market tightness.
fn theta_nat(e: &Econ) -> f64 {
    let u_n = min(0.5, max(0.01, e.nat.as_ref().map_or(0.0586, |n| n.unemp.0)));
    tb::NAT_OPEN_RATE / (1.0 - tb::NAT_OPEN_RATE) * (1.0 - u_n) / u_n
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
fn pay_owners(L: &mut Ledger, n: usize, amt: f64) {
    transfer(L, Slot(n), HH, amt * tb::LOCAL_OWNER_SHARE, "payout", Some("firm>hh:payout"));
    transfer(L, Slot(n), ROW, amt * (1.0 - tb::LOCAL_OWNER_SHARE), "payout", Some("firm>row:payout"));
}
/// exportHeads: an industry's exports this month, in heads.
fn export_heads(s: &GameState, E: &EconomyState, j: usize) -> f64 {
    let e = &s.econ;
    let gap = e.nat.as_ref().and_then(|n| n.gap).map_or(0.0, |x| x.0);
    let cyc = tb::INDUSTRY_CYCLE_BETA[j] * tb::NAT_SALES_PER_GAP * (gap - opt(E.gap0, 0.0));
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
/// A Map keyed by a number (SameValueZero): -0 is 0.
pub(super) fn num_key(x: f64) -> u64 { if x == 0.0 { 0 } else { x.to_bits() } }

/// linkFlows: what each named link carried this month.
fn link_flows(E: &mut EconomyState) {
    let nf = slot_n(&E.L);
    let F = &E.f;
    let Some(lk) = E.lk.as_mut() else { return };
    if lk.s.is_empty() { return; }
    let mut slot: HashMap<u64, usize> = HashMap::new();
    for n in 0..nf { if F.id.get(n) >= 0.0 { slot.insert(num_key(F.id.get(n)), n); } }
    let mut per: HashMap<(u64, u64), f64> = HashMap::new();
    for l in 0..lk.s.len() { *per.entry((num_key(lk.c.get(l)), num_key(lk.j.get(l)))).or_insert(0.0) += 1.0; }
    for l in 0..lk.s.len() {
        let (ns, nc) = (slot.get(&num_key(lk.s.get(l))).copied(), slot.get(&num_key(lk.c.get(l))).copied());
        let (Some(ns), Some(nc)) = (ns, nc) else { lk.f.set(l, 0.0); continue };
        let j = ix(lk.j.get(l));
        let a = tb::IO_A_FLAT.get(ix(F.ind.get(nc)) * N + j).copied().filter(|_| j < N).unwrap_or(f64::NAN);
        let buy = F.rev.get(nc) * a * E.rpc.get(j).map_or(0.0, |x| x.0);
        let p = per.get(&(num_key(lk.c.get(l)), num_key(lk.j.get(l)))).copied().unwrap_or(1.0);
        lk.f.set(l, min(tb::CUSTOMER_CAP * F.rev.get(ns), tb::LINK_SHARE / p * buy));
    }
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
    fn of(&self, F: &FirmColumns, n: usize) -> f64 {
        let i = ix(F.ind.get(n));
        let rent_head = if F.id.get(n) >= 0.0 && F.hc.get(n) > 0.0 { F.rent.get(n) / F.hc.get(n) } else { self.rent_mkt[i] };
        (1.0 + tb::INDUSTRY_COMP[i] * (F.pay.get(n) / self.nat_w - 1.0) + (rent_head - self.rent_nat[i]) / max(1e-6, self.opw_nat[i])) * self.agg[i]
    }
}
/// hashU01: a uniform [0,1) from a firm and a month.
fn hash_u01(id: f64, m: f64) -> f64 {
    let mut h = (imul(to_int32(id) ^ (0x9e3779b9u32 as i32), 0x85ebca6bu32 as i32) ^ imul(to_int32(m), 0xc2b2ae35u32 as i32)) as u32;
    h ^= h >> 16; h = h.wrapping_mul(0x85ebca6b); h ^= h >> 13; h = h.wrapping_mul(0xc2b2ae35); h ^= h >> 16;
    h as f64 / 4294967296.0
}
/// tickQuality: each firm's quality, kept up by spending.
fn tick_quality(E: &mut EconomyState, is_new: &[bool]) {
    let nf = slot_n(&E.L);
    let (L, F) = (&E.L, &mut E.f);
    let (mut zh, mut zs, mut ph, mut ps) = (vec![0.0; 2 * N], vec![0.0; 2 * N], vec![0.0; N], vec![0.0; N]);
    for n in 0..nf {
        let i = ix(F.ind.get(n));
        let g = 2 * i + if F.id.get(n) >= 0.0 { 1 } else { 0 };
        let hc = F.hc.get(n);
        zh[g] += hc; zs[g] += hc * F.z.get(n); ph[i] += hc; ps[i] += hc * log(max(1e-6, F.pay.get(n)));
    }
    for n in 0..nf {
        let i = ix(F.ind.get(n));
        let g = 2 * i + if F.id.get(n) >= 0.0 { 1 } else { 0 };
        let target = F.z.get(n) - (if zh[g] > 0.0 { zs[g] / zh[g] } else { 0.0 }) + log(max(1e-6, F.pay.get(n))) - (if ph[i] > 0.0 { ps[i] / ph[i] } else { 0.0 });
        if is_new[n] { F.q.set(n, target); continue; }
        let costs = F.wages.get(n) + F.inputs.get(n) + F.rent.get(n);
        let q = F.q.get(n);
        if cash_of(L, Slot(n)) >= costs { F.q.set(n, q + tb::Q_DEP * (target - q)); } else { F.q.set(n, q + log(1.0 - tb::Q_DEP)); }
    }
    let mut qs = vec![0.0; N];
    for n in 0..nf { qs[ix(F.ind.get(n))] += F.hc.get(n) * F.q.get(n); }
    for n in 0..nf { let i = ix(F.ind.get(n)); if ph[i] > 0.0 { F.q.set(n, F.q.get(n) - qs[i] / ph[i]); } }
}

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
    let th_n = theta_nat(e);
    let v_left = s.households.as_ref().and_then(|h| h.vacLeft.as_ref());
    let th_loc = match (v_left, &lab) {
        (Some(v), Some(l)) if !v.is_empty() && l.unemployed > 0.0 => v.iter().fold(0.0, |t, x| t + x.0) / l.unemployed,
        _ => th_n,
    };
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
    let slack = tb::WAGE_CURVE * log(max(0.01, u_loc) / max(0.01, u_nat));
    let prev_nat = E.posted.as_ref().map_or(nat_w, |p| p.natW.0);
    let unit_cost = unit_coster(s, E, nat_w);
    let F = &mut E.f;
    let is_new: Vec<bool> = (0..nf).map(|n| !(F.price.get(n) > 0.0)).collect();
    for n in 0..nf {
        let i = ix(F.ind.get(n));
        let gos = tb::INDUSTRY_GOS[i];
        let pay = F.pay.get(n);
        let rel = log(max(1e-6, pay) / prev_nat);
        let margin = if F.rev.get(n) > 0.0 { F.ebitda.get(n) / F.rev.get(n) } else { gos };
        let target = slack + (1.0 - tb::MATCH_ETA) * tb::COST_PER_HIRE_M * tb::Q_FILL * (th_loc - th_n) + tb::RENT_SHARE * (margin - gos);
        let mut next = nat_w * exp(rel + (target - rel) * close);
        if next < pay { F.owe.set(n, F.owe.get(n) + log(pay / next)); next = pay; }
        else if F.owe.get(n) > 0.0 {
            let room = log(next / pay);
            let rp = min(F.owe.get(n), room * 0.12 + 0.00008);
            F.owe.set(n, F.owe.get(n) - rp);
            next = pay * exp(room - rp);
        }
        F.owe.set(n, min(0.25, max(0.0, F.owe.get(n))));
        F.pay.set(n, next);
        if !(F.price.get(n) > 0.0) || hash_u01(F.id.get(n), m) < 1.0 / tb::PRICE_DUR_M {
            let (em, im) = (at(&emp, i), at(&implied, i));
            let press = if em > 0.0 && im > 0.0 { log(im / em) } else { 0.0 };
            let p = max(0.5, unit_cost.of(F, n) * exp(tb::PRICE_DEMAND * press));
            F.price.set(n, p);
        }
    }
    tick_quality(E, &is_new);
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
    let mut E = s.economy.take().unwrap();
    tick_economy_on(s, &mut E, &hm);
    s.economy = Some(E);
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
    if let (false, Some(p)) = (opening, pr.as_ref()) {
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
    for n in 0..nf {
        let g = 2 * ix(F.ind.get(n)) + if F.id.get(n) >= 0.0 { 1 } else { 0 };
        zh[g] += F.hc.get(n); zs[g] += F.hc.get(n) * exp(F.z.get(n));
    }
    let (mut wsum, mut n_ind, mut wt) = (vec![0.0; N], vec![0.0; N], vec![0.0; nf]);
    for n in 0..nf {
        let i = ix(F.ind.get(n));
        let g = 2 * i + if F.id.get(n) >= 0.0 { 1 } else { 0 };
        wt[n] = F.hc.get(n) * exp(F.z.get(n)) * (if zs[g] > 0.0 { zh[g] / zs[g] } else { 1.0 });
        wsum[i] += wt[n]; n_ind[i] += 1.0;
    }
    let credit = appetite_of_window(e.creditIdx.0);
    let (ps_cash, ps_ins) = (pay_split("cash"), pay_split("insurance"));
    let ring_k = (((s.month.0 % 12.0) + 12.0) % 12.0) as usize;
    let K = tb::ECON_CASH_KEEP_M;
    let mut wages_cash = 0.0;
    for n in 0..nf {
        let i = ix(F.ind.get(n));
        let share = if wsum[i] > 0.0 { wt[n] / wsum[i] } else { 1.0 / n_ind[i] };
        let rev = x[i] * share;
        let wages = wages_of(F, n);
        let (in_loc, in_imp) = (rev * loc[i], rev * imp[i]);
        let rent = rent_of(F, n);
        let prod_tax = rev * tb::INDUSTRY_PROD_TAX[i];
        let debt = debt_of(L, Slot(n));
        let P0 = financing(i);
        let rate = match P0 { Some((_, spread)) => short + spread, None => 0.0 };
        let interest = debt * rate / 12.0;
        let ebitda = rev - wages - in_loc - in_imp - rent - prod_tax;
        let pbt = ebitda - interest;
        let income_tax = if P0.is_some() { tb::CORP_TAX * max(0.0, pbt) } else { 0.0 };
        let sl = Slot(n);
        transfer(L, MKT, sl, rev, "sales", Some("mkt>firm:sales"));
        transfer(L, sl, HH, wages * ps_cash, "wages", Some("firm>hh:wages"));
        transfer(L, sl, MKT, wages * ps_ins * ins_local, "health", Some("firm>mkt:health insurance"));
        transfer(L, sl, ROW, wages * ps_ins * (1.0 - ins_local), "imports", Some("firm>row:health insurance"));
        transfer(L, sl, ROW, wages * (1.0 - ps_cash - ps_ins), "benefits", Some("firm>row:retirement and payroll tax"));
        transfer(L, sl, MKT, in_loc, "inputs", Some("firm>mkt:inputs"));
        transfer(L, sl, ROW, in_imp, "imports", Some("firm>row:imports"));
        transfer(L, sl, LAND, rent, "rent", Some("firm>land:rent"));
        transfer(L, sl, GOV, prod_tax * tb::PROD_TAX_LOCAL, "tax", Some("firm>gov:production tax"));
        transfer(L, sl, ROW, prod_tax * (1.0 - tb::PROD_TAX_LOCAL), "tax", Some("firm>row:production tax"));
        transfer(L, sl, BANK, interest, "interest", Some("firm>bank:interest"));
        transfer(L, sl, ROW, income_tax, "tax", Some("firm>row:income tax"));
        wages_cash += wages * ps_cash;
        let mut payout = 0.0;
        match P0 {
            None => {
                let (cash, want) = (cash_of(L, sl), K * (wages + in_loc + in_imp + rent));
                if cash > want { transfer(L, sl, GOV, cash - want, "budget", Some("firm>gov:budget returned")); }
                else { transfer(L, GOV, sl, want - cash, "budget", Some("gov>firm:budget")); }
            }
            Some((lev, _)) => {
                let costs_m = wages + in_loc + in_imp + rent + prod_tax + interest;
                let target = lender_debt_cap(lev, rate, ebitda * 12.0, credit);
                let mut cash = cash_of(L, sl);
                if debt < target { lend(L, sl, (target - debt) / tb::DEBT_ADJ_M, Some("bank>firm:loan")); }
                else if cash > K * costs_m { repay(L, sl, min((cash - K * costs_m) * 0.5, debt - target), Some("firm>bank:repay")); }
                cash = cash_of(L, sl);
                if cash > K * costs_m { payout = (cash - K * costs_m) * tb::PAYOUT_M; pay_owners(L, n, payout); }
                cash = cash_of(L, sl);
                if cash < 0.0 { lend(L, sl, -cash, Some("bank>firm:overdraft")); }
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
    if cash_of(L, LAND) < 0.0 { let v = -cash_of(L, LAND); lend(L, LAND, v, None); }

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
/// firmNames: each named firm's name by its id (later entries win, as a Map's set).
pub(super) fn firm_names(s: &GameState) -> HashMap<u64, String> {
    let mut out = HashMap::new();
    if let Some(rolls) = s.econ.streetRolls.as_ref() {
        for (_, r) in &rolls.0 { for t in &r.t { if let Some(f) = t.fid { out.insert(num_key(f.0), t.name.clone()); } } }
    }
    for (_, h) in &s.holdings.0 { for t in &h.tenants { if let Some(f) = t.fid { out.insert(num_key(f.0), t.name.clone()); } } }
    if let Some(sk) = s.econ.seekers.as_ref() {
        for k in sk { if let Some(t) = k.t.as_ref() { if let Some(f) = t.fid { out.insert(num_key(f.0), t.name.clone()); } } }
    }
    out
}
fn floor_map() -> JsMap<JsNum> { let mut m = JsMap::new(); for k in FLOORS { m.set(k, JsNum(0.0)); } m }
fn add_map(m: &mut JsMap<JsNum>, k: &str, v: f64) { let x = m.get(k).map_or(0.0, |x| x.0); m.set(k, JsNum(x + v)); }

/// economyToEngine (economy.ts): the month, as the engine will read it, into `s.econ.eco`.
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
    if let Some(E) = s.economy.as_ref() {
        let ok = has_last && E.cur.as_ref().is_some_and(|c| c.m.0 == month) && E.emp.is_some() && E.emp0.is_some() && E.x0.is_some();
        if ok {
            let heads = &E.cur.as_ref().unwrap().heads;
            let (emp, emp0, x0) = (E.emp.as_ref().unwrap(), E.emp0.as_ref().unwrap(), E.x0.as_ref().unwrap());
            d.heads = JsNum(heads.iter().fold(0.0, |a, v| a + v.0));
            let mut floor_sf = floor_map();
            for i in 0..N {
                add_map(&mut floor_sf, tb::INDUSTRY_FLOOR[i], at(heads, i) * (1.0 - tb::INDUSTRY_OFF_FLOOR[i]) * (1.0 - tb::INDUSTRY_REMOTE[i]) * tb::INDUSTRY_SF_PER_WORKER[i]);
            }
            d.floorSf = Some(floor_sf);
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
        let mut ev = Ev::new("town.wages", format!("wages {} {}%: {} openings, {}% unemployed",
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
    let names = firm_names(s);
    let mut E = s.economy.take().unwrap();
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
        let name = names.get(&num_key(id)).unwrap().clone();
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
    s.economy = Some(E);
    for (ev, i) in evs {
        let c = why_exports(s, i);
        why(s, ev, &[c]);
    }
}

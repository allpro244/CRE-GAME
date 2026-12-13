//! THE PRIVATE OWNERS' MORTGAGES (streetLoans.ts), ported bottom-up
//! (RUST_PORT_PLAN.md phase 3). This file starts with the note a private deed
//! carries on the first day (openingNote), which ownership.ts deedNote reads
//! on a state the street's loans have not been seeded on yet.

use std::collections::HashMap;
use crate::fmath::pow;
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::JsNum;
use super::holderbooks as hb;
use super::holderlife as hl;
use super::tables as T;
use super::{pricing, quote, rivaldebt};

/// streetLoans.ts LAND_ADVANCE: the most a lender advances on a vacant lot. [S~ land loans 25-35% LTV, lender term sheets]
const LAND_ADVANCE: f64 = 0.35;

/// streetLoans.ts amortised: what a note of `principal` has come to `k` months into an `n`-month schedule.
pub fn amortised(principal: f64, rate_pct: f64, n: f64, k: f64) -> f64 {
    let i = rate_pct / 100.0 / 12.0;
    if k <= 0.0 { return principal; }
    if i <= 0.0 { return principal * max(0.0, 1.0 - k / n); }
    let g = pow(1.0 + i, n);
    max(0.0, principal * (g - pow(1.0 + i, k)) / (g - 1.0))
}

/// streetLoans.ts buyerAdvance: the leverage a holder buys with (its kind of money's target; a lot at most LAND_ADVANCE).
pub fn buyer_advance(s: &GameState, h: &Holder, dirt: bool) -> f64 {
    if h.kind == SellerKind::Lender { return 0.0; }
    let aim = hl::holder_mind(s, h).ltv_target;
    if dirt { min(aim, LAND_ADVANCE) } else { aim }
}

/// The deed openingNote reads: its value, its NOI, whether it is dirt, its class and condition.
pub struct OpenDeed<'a> { pub bbl: &'a str, pub v: f64, pub noi: f64, pub dirt: bool, pub klass: &'a str, pub condition: Option<&'a str> }

/// streetLoans.ts openingNote: the note a private deed carries on the first day, and how many months into its term it is.
pub fn opening_note(s: &GameState, h: &Holder, d: &OpenDeed) -> Option<(f64, f64)> {
    let aim = buyer_advance(s, h, d.dirt);
    if !(aim > 0.0) || !(d.v > 0.0) { return None; }
    let q = quote::desk_quotes(s, d.v, d.noi, Some(d.klass), None, d.condition).into_iter().next()?;
    let p = quote::product_by_id(q.product);
    let n = max(12.0, p.map_or(25.0, |p| p.amort_years) * 12.0);
    let term_m = max(1.0, q.term_m);
    let age = max(0.0, s.month.0 - hl::holder_basis_month(s, h, d.bbl));
    let into = age % term_m;
    let rolled_at = age - into;
    let first = min(aim * d.v, q.principal);
    let rolled = if rolled_at > 0.0 { amortised(first, q.rate_pct, n, rolled_at) } else { first };
    let mut amount = rolled;
    let take = first - rolled;
    if rolled_at > 0.0 && take > 0.0 && !d.dirt && hl::estate_death_m(s, h).is_none() {
        let spread = d.noi / d.v - q.rate_pct / 100.0;
        let cost = rivaldebt::product_cost(Some(q.product), take, first);
        if spread > 0.0 && spread * take * term_m / 12.0 > cost { amount = first; }
    }
    let amount = round(amount);
    if amount >= 1.0 { Some((amount, into)) } else { None }
}

// ------------------------------------------------------------------ debt service and the desks' room

/// streetLoans.ts streetDebtService: one month's interest, and principal once the interest-only period has run.
pub fn street_debt_service(s: &GameState, x: &StreetLoan) -> (f64, f64) {
    let p = quote::product_by_id(&x.product);
    let io_m = p.map_or(0.0, |p| p.io_m);
    let interest = x.balance.0 * x.ratePct.0 / 100.0 / 12.0;
    if io_m > 0.0 && s.month.0 < x.originM.0 + io_m { return (interest, 0.0); }
    let n = max(12.0, round(p.map_or(T::HOLDER_AMORT_M / 12.0, |p| p.amort_years) * 12.0));
    let into = max(0.0, s.month.0 - x.originM.0 - io_m);
    let left = max(1.0, n - into);
    let i = x.ratePct.0 / 100.0 / 12.0;
    let pmt = if i > 0.0 { x.balance.0 * i / (1.0 - pow(1.0 + i, -left)) } else { x.balance.0 / left };
    (interest, max(0.0, min(x.balance.0, pmt - interest)))
}

fn share(x: &StreetLoan) -> f64 { x.share.map_or(1.0, |v| v.0) }

/// streetLoans.ts holderExposure: `from` plus what this desk has lent this holder on the register, in its order.
pub fn holder_exposure(s: &GameState, lender: &str, holder_id: &str, from: f64) -> f64 {
    let mut e = from;
    if let Some(l) = s.streetLoans.as_ref() { for (_, x) in l.0.iter() { if x.lender == lender && x.holderId == holder_id { e += x.balance.0 * share(x); } } }
    e
}

/// streetLoans.ts holderExposures: what every desk has lent this holder, by desk, each summed from 0 in the register's order.
pub fn holder_exposures(s: &GameState, holder_id: &str) -> HashMap<String, f64> {
    let mut out: HashMap<String, f64> = HashMap::new();
    if let Some(l) = s.streetLoans.as_ref() { for (_, x) in l.0.iter() { if x.holderId == holder_id { *out.entry(x.lender.clone()).or_insert(0.0) += x.balance.0 * share(x); } } }
    out
}

fn live_lender<'a>(s: &'a GameState, name: &str) -> Option<&'a Lender> {
    s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == name).filter(|l| l.failedM.is_none())
}

/// streetLoans.ts roomOf: the room a desk has for one more loan to this holder, the lesser of its single-name and capital limits.
pub fn room_of(s: &GameState, lender: &str, holder_id: &str, replacing: f64, held: Option<&HashMap<String, f64>>) -> f64 {
    let Some(l) = live_lender(s, lender) else { return 0.0 };
    let book = max(0.0, l.book.0) - replacing;
    let exposure = match held { Some(h) if replacing == 0.0 => h.get(lender).copied().unwrap_or(0.0), _ => holder_exposure(s, lender, holder_id, -replacing) };
    let name_room = rivaldebt::name_limit_at(&l.name, l.kind, l.capital.0, book) - exposure;
    min(name_room, l.capital.0 / max(0.01, rivaldebt::target_capital(&l.name)) - book)
}

/// streetLoans.ts deskHasRoom: can this desk carry another `amount` to this holder (`extra`: what it wrote this month).
pub fn desk_has_room(s: &GameState, lender: &str, holder_id: &str, amount: f64, extra: &HashMap<String, f64>, replacing: f64, held: Option<&HashMap<String, f64>>) -> bool {
    let Some(l) = live_lender(s, lender) else { return false };
    let book = max(0.0, l.book.0) + extra.get(lender).copied().unwrap_or(0.0) - replacing;
    let exposure = match held { Some(h) => h.get(lender).copied().unwrap_or(0.0), None => holder_exposure(s, lender, holder_id, 0.0) } - replacing;
    let name_room = rivaldebt::name_limit_at(&l.name, l.kind, l.capital.0, book) - exposure;
    let cap_room = l.capital.0 / max(0.01, rivaldebt::target_capital(&l.name)) - book;
    min(name_room, cap_room) >= amount
}

// ------------------------------------------------------------------ the shop and the note it writes

/// rivalDebt.ts shopLoan's Offer: one desk's quote, the room it has for this borrower, and whether it writes the whole amount.
#[derive(Clone, Copy, Debug)]
pub struct Offer { pub lender: &'static str, pub rate_pct: f64, pub term_m: f64, pub product: &'static str, pub principal: f64, pub room: f64, pub writes: bool }
impl Offer {
    fn contest(&self) -> quote::Contest { quote::Contest { lender: self.lender, product: self.product, rate_pct: self.rate_pct, principal: self.principal, room: Some(self.room) } }
}

/// rivalDebt.ts shopLoan for a borrower that takes the sheets' coupons (no `price`): every open sheet's offer, in deskQuotes' order.
pub fn shop_offers(s: &GameState, value: f64, noi_yr: f64, amount: f64, klass: Option<&str>, condition: Option<&str>, room: Option<&dyn Fn(&str) -> f64>) -> Vec<Offer> {
    quote::desk_quotes(s, value, noi_yr, klass, None, condition).into_iter().map(|c| {
        let room = room.map_or(f64::INFINITY, |f| f(c.lender));
        Offer { lender: c.lender, rate_pct: c.rate_pct, term_m: c.term_m, product: c.product, principal: c.principal, room, writes: c.principal >= amount * 0.98 && room >= amount }
    }).collect()
}

/// streetLoans.ts Deed: one of a holder's deeds as the register reads it.
#[derive(Clone, Debug)]
pub struct Deed { pub bbl: String, pub h: Holder, pub v: f64, pub noi: f64, pub dirt: bool, pub klass: String, pub condition: Option<&'static str>, pub up: Option<hb::DeedUpkeep> }

/// streetLoans.ts writeLoan: a loan at the best quote this building can get today; None when no desk will lend on it.
pub fn write_loan(s: &mut GameState, d: &Deed, amount: f64, into: f64, pick: Option<&dyn Fn(&Offer) -> bool>, strict: bool) -> Option<StreetLoan> {
    let held = holder_exposures(s, &d.h.id);
    let klass = Some(d.klass.as_str());
    let qs = {
        let st: &GameState = s;
        let room = |lender: &str| room_of(st, lender, &d.h.id, 0.0, Some(&held));
        shop_offers(st, d.v, d.noi, amount, klass, d.condition, Some(&room))
    };
    if qs.is_empty() { return None; }
    let ok = |c: &Offer| pick.is_none_or(|f| f(c));
    let q = qs.iter().find(|c| c.principal >= amount * 0.98 && ok(c)).or_else(|| qs.iter().find(|c| ok(c))).or(if strict { None } else { qs.first() })?;
    // never over what the desk writes on the building
    let amount = min(amount, q.principal);
    let land_k = if d.klass == "land" { None } else { klass };
    let all: Vec<quote::Contest> = qs.iter().map(|c| c.contest()).collect();
    let rate_pct = quote::matched_rate(s, &q.contest(), &all, amount, d.v, land_k);
    let won = quote::Contest { rate_pct, ..q.contest() };
    quote::note_competition(s, &won, &all, amount, d.v, land_k);
    let p = quote::product_by_id(q.product);
    let term_m = q.term_m;
    let k = into % max(1.0, term_m);
    let n = max(12.0, p.map_or(25.0, |p| p.amort_years) * 12.0);
    let balance = round(amortised(amount, rate_pct, n, max(0.0, k - p.map_or(0.0, |p| p.io_m))));
    Some(StreetLoan {
        dflt: None, bbl: d.bbl.clone(), lender: q.lender.to_string(), holderId: d.h.id.clone(), holder: d.h.name.clone(), balance: JsNum(balance),
        ratePct: JsNum(rate_pct), spread: if p.is_some_and(|p| p.floating) { Some(JsNum(fixed(rate_pct - pricing::short_index_of(&s.econ), 2))) } else { None },
        product: q.product.to_string(), originM: JsNum(s.month.0 - k), maturityM: JsNum(s.month.0 - k + term_m), klass: d.klass.clone(),
        status: StreetLoanStatus::Current, arrearsMs: JsNum(0.0), noiYr: JsNum(round(d.noi)), value: JsNum(round(d.v)),
        extensions: None, balloonM: None, whyId: None, share: None, leadM: None, gap: None,
    })
}

/// streetLoans.ts buyerLoan: the buyer's note, the cheapest desk that writes it whole with room, else the biggest cheque a desk with room writes.
pub fn buyer_loan(s: &mut GameState, d: &Deed, want: f64, extra: &HashMap<String, f64>) -> Option<StreetLoan> {
    let (lender, product, amt) = {
        let st: &GameState = s;
        let offers = shop_offers(st, d.v, d.noi, want, Some(&d.klass), d.condition, None);
        let fits = |q: &Offer| { let amt = min(want, q.principal); if amt > 0.0 && desk_has_room(st, q.lender, &d.h.id, amt, extra, 0.0, None) { amt } else { 0.0 } };
        let q = match offers.iter().find(|q| q.principal >= want * 0.98 && fits(q) > 0.0) {
            Some(q) => Some(*q),
            None => {
                // [...offers].sort((a, b) => fits(b) - fits(a))[0]: a stable sort, the biggest cheque first
                let mut by: Vec<(f64, &Offer)> = offers.iter().map(|q| (fits(q), q)).collect();
                by.sort_by(|a, b| { let d = b.0 - a.0; if d > 0.0 { std::cmp::Ordering::Greater } else if d < 0.0 { std::cmp::Ordering::Less } else { std::cmp::Ordering::Equal } });
                by.first().map(|x| *x.1)
            }
        }?;
        let amt = fits(&q);
        if !(amt > 0.0) { return None; }
        (q.lender, q.product, amt)
    };
    let pick = move |c: &Offer| c.product == product && c.lender == lender;
    write_loan(s, d, amt, 0.0, Some(&pick), true)
}

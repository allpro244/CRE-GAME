//! THE PRIVATE OWNERS' MORTGAGES (streetLoans.ts), ported bottom-up
//! (RUST_PORT_PLAN.md phase 3). This file starts with the note a private deed
//! carries on the first day (openingNote), which ownership.ts deedNote reads
//! on a state the street's loans have not been seeded on yet.

use std::collections::{HashMap, HashSet};
use serde_json::json;
use crate::fmt::to_locale_string;
use crate::fxhash::FxMap;
use super::pows::pow;
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::holderbooks as hb;
use super::holderfloor as hf;
use super::value::LandPx;
use super::holderlife as hl;
use super::tables as T;
use super::demand::money;
use super::{appraise, aptcap, bidround, dealview, firmplans, flats, land, lanes, lots, owners, pricing, quote, ratecap, rivaldebt, value, why, workout};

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

/// The deed openingNote reads: its value, its NOI, whether it is dirt, its class and what a lender reads of it.
pub struct OpenDeed<'a> { pub bbl: &'a str, pub v: f64, pub noi: f64, pub dirt: bool, pub klass: &'a str, pub read: quote::Reading<'a> }

/// streetLoans.ts openingNote: the note a private deed carries on the first day, and how many months into its term it is.
pub fn opening_note(s: &GameState, h: &Holder, d: &OpenDeed) -> Option<(f64, f64)> {
    let aim = buyer_advance(s, h, d.dirt);
    if !(aim > 0.0) || !(d.v > 0.0) { return None; }
    let q = quote::desk_quotes_for(s, d.v, d.noi, Some(d.klass), None, d.read, &hl::keeper(s, h), aim * d.v).into_iter().next()?;
    let p = quote::product_by_id(q.product);
    let n = max(12.0, p.map_or(25.0, |p| p.amort_years) * 12.0);
    let term_m = max(1.0, q.term_m);
    let age = max(0.0, s.month.0 - hl::holder_basis_month(s, h, d.bbl));
    let into = age % term_m;
    let rolled_at = age - into;
    let first = min(aim * d.v, q.principal);
    if first < super::balloon::MIN_NEW_LOAN { return None; }
    let rolled = if rolled_at > 0.0 { amortised(first, q.rate_pct, n, rolled_at) } else { first };
    let mut amount = rolled;
    let take = first - rolled;
    if rolled_at > 0.0 && take > 0.0 && !d.dirt && hl::estate_death_m(s, h).is_none() {
        let spread = d.noi / d.v - q.rate_pct / 100.0;
        let cost = rivaldebt::product_cost(&s.econ, Some(q.product), take, first);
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

/// streetLoans.ts roomOf: what a desk will write of one more loan to this holder: within the lesser of its single-name and
/// capital limits, or past it where it sells the rest (rivaldebt.rs reach).
pub fn room_of(s: &GameState, lender: &str, holder_id: &str, replacing: f64, held: Option<&HashMap<String, f64>>) -> f64 {
    let Some(l) = live_lender(s, lender) else { return 0.0 };
    let book = max(0.0, l.book.0) - replacing;
    let exposure = match held { Some(h) if replacing == 0.0 => h.get(lender).copied().unwrap_or(0.0), _ => holder_exposure(s, lender, holder_id, -replacing) };
    min(writes_up_to(s, l, holder_id, book, exposure), aptcap::left(l))
}
fn writes_up_to(s: &GameState, l: &Lender, holder_id: &str, book: f64, exposure: f64) -> f64 {
    let limit = rivaldebt::name_limit_at(s, &l.name, l.kind, l.capital.0, book);
    let of_capital = rivaldebt::capital_left(l) + l.book.0 - book;
    let room = min(limit - exposure, of_capital);
    if !rivaldebt::sells_shares(l) { return room; }
    let stuck = s.streetLoans.iter().flat_map(|x| &x.0).filter(|(_, x)| x.holderId == holder_id && x.lender == l.name && x.status != StreetLoanStatus::Current).fold(0.0, |a, (_, x)| a + x.balance.0 * share(x));
    rivaldebt::reach(l, limit - stuck, of_capital, room)
}

/// streetLoans.ts deskHasRoom: can this desk carry another `amount` to this holder (`extra`: what it wrote this month).
pub fn desk_has_room(s: &GameState, lender: &str, holder_id: &str, amount: f64, extra: &HashMap<String, f64>, replacing: f64, held: Option<&HashMap<String, f64>>) -> bool {
    live_lender(s, lender).is_some() && room_left(s, lender, holder_id, extra, replacing, held) >= amount
}
/// ... and how much it can: `replacing` is its own old loan to this holder, which the new one pays off.
pub fn room_left(s: &GameState, lender: &str, holder_id: &str, extra: &HashMap<String, f64>, replacing: f64, held: Option<&HashMap<String, f64>>) -> f64 {
    let Some(l) = live_lender(s, lender) else { return 0.0 };
    let book = max(0.0, l.book.0) + extra.get(lender).copied().unwrap_or(0.0) - replacing;
    let exposure = match held { Some(h) => h.get(lender).copied().unwrap_or(0.0), None => holder_exposure(s, lender, holder_id, 0.0) } - replacing;
    // (the loan it pays off frees capital, and none of the year's limit: a renewal is a new loan)
    max(0.0, min(writes_up_to(s, l, holder_id, book, exposure), aptcap::left(l)))
}
/// What this lender gets back when its loan `x` to this holder is paid off: its own part.
pub(super) fn paid_back(x: &StreetLoan, lender: &str) -> f64 { if x.lender == lender { x.balance.0 * share(x) } else { 0.0 } }
/// What a lender reads of a private building (balloon.rs read_of); bare land has nothing to read.
pub(super) fn read_of(s: &GameState, rec: Option<&ParcelRecord>) -> quote::Reading<'static> {
    rec.filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0).map_or_else(Default::default, |r| super::balloon::read_of(s, r, Some(flats::grade_of(s, r))))
}

// ------------------------------------------------------------------ the shop and the note it writes

/// rivalDebt.ts shopLoan's Offer: one desk's quote, the room it has for this borrower, and whether it writes the whole amount.
#[derive(Clone, Copy, Debug)]
pub struct Offer { pub lender: &'static str, pub rate_pct: f64, pub term_m: f64, pub product: &'static str, pub principal: f64, pub room: f64, pub writes: bool, pub over: f64 }
impl Offer {
    fn contest(&self) -> quote::Contest { quote::Contest { lender: self.lender, product: self.product, rate_pct: self.rate_pct, principal: self.principal, room: Some(self.room), over: self.over } }
}

/// Every lender's quote to this owner (`who`, holderlife.rs keeper) on a building, the cheapest to it first for the loan it wants: a
/// bank it already borrows from takes a little off (`rivaldebt::Regular`).
#[allow(clippy::too_many_arguments)]
pub fn quotes_to(s: &GameState, holder_id: &str, who: &quote::Keeper, value: f64, noi_yr: f64, amount: f64, klass: Option<&str>, read: quote::Reading) -> Vec<quote::DeskQuote> {
    let mut out = quote::desk_quotes_for(s, value, noi_yr, klass, None, read, who, amount);
    let regular = super::lenderfile::Regular::owner(s, holder_id);
    for q in &mut out { q.rate_pct = max(0.05, q.rate_pct - regular.off(q.lender)); }
    let cost = |q: &quote::DeskQuote| quote::spread_of(s, q.product, q.rate_pct) + q.over;
    super::firmops::js_sort_by(&mut out, |a, b| cost(a) - cost(b));
    out
}

/// rivalDebt.ts shopLoan for a borrower that takes the sheets' coupons (no `price`): every open sheet's offer, in deskQuotes' order.
/// The closing takes `amount`, the loan paid off or the part of the price its own people do not bring.
#[allow(clippy::too_many_arguments)]
pub fn shop_offers(s: &GameState, holder_id: &str, who: &quote::Keeper, value: f64, noi_yr: f64, amount: f64, klass: Option<&str>, read: quote::Reading, room: Option<&dyn Fn(&str) -> f64>) -> Vec<Offer> {
    let purse = super::liquid::owner(s, holder_id, amount, amount);
    quotes_to(s, holder_id, who, value, noi_yr, amount, klass, read).into_iter().map(|c| {
        let room = room.map_or(f64::INFINITY, |f| f(c.lender));
        let principal = quote::product_by_id(c.product).map_or(c.principal, |p| super::liquid::writes(&s.econ, &p, c.principal, c.rate_pct, purse).0);
        Offer { lender: c.lender, rate_pct: c.rate_pct, term_m: c.term_m, product: c.product, principal, room,
            writes: principal >= amount * 0.98 && room >= amount && amount >= quote::product_by_id(c.product).map_or(0.0, |p| quote::loan_min(s, &p)), over: c.over }
    }).collect()
}

/// streetLoans.ts Deed: one of a holder's deeds as the register reads it.
#[derive(Clone, Debug)]
pub struct Deed { pub bbl: String, pub h: Holder, pub v: f64, pub noi: f64, pub dirt: bool, pub klass: String, /** what a lender reads of it */ pub read: quote::Reading<'static>, pub up: Option<hb::DeedUpkeep> }

/// A loan as a desk would write it today, and the desks it beat: nothing is on the books until it is signed.
pub struct Sheet { pub loan: StreetLoan, won: quote::Contest, all: Vec<quote::Contest>, amount: f64, value: f64, klass: Option<String> }
impl Sheet {
    /// The loan, signed: the desks that lost it take note, and a bank sells what is over its limit.
    pub fn sign(mut self, s: &mut GameState) -> StreetLoan {
        quote::note_competition(s, &self.won, &self.all, self.amount, self.value, self.klass.as_deref());
        let l = &mut self.loan;
        l.share = rivaldebt::lead(s, &l.lender, rivaldebt::Borrower::Owner(&l.holderId), &l.bbl, l.balance.0, 0.0);
        self.loan
    }
}
/// streetLoans.ts writeLoan: a loan at the best quote this building can get today; None when no desk will lend on it.
pub fn write_loan(s: &mut GameState, d: &Deed, amount: f64, into: f64, pick: Option<&dyn Fn(&Offer) -> bool>, strict: bool) -> Option<StreetLoan> {
    Some(loan_sheet(s, d, amount, into, pick, strict)?.sign(s))
}
/// write_loan before it is signed.
fn loan_sheet(s: &GameState, d: &Deed, amount: f64, into: f64, pick: Option<&dyn Fn(&Offer) -> bool>, strict: bool) -> Option<Sheet> {
    let held = holder_exposures(s, &d.h.id);
    let klass = Some(d.klass.as_str());
    let qs = {
        let room = |lender: &str| room_of(s, lender, &d.h.id, 0.0, Some(&held));
        shop_offers(s, &d.h.id, &hl::keeper(s, &d.h), d.v, d.noi, amount, klass, d.read, Some(&room))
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
    let p = quote::product_by_id(q.product);
    let term_m = q.term_m;
    let k = into % max(1.0, term_m);
    let n = max(12.0, p.map_or(25.0, |p| p.amort_years) * 12.0);
    let balance = round(amortised(amount, rate_pct, n, max(0.0, k - p.map_or(0.0, |p| p.io_m))));
    let loan = StreetLoan {
        dflt: None, bbl: d.bbl.clone(), lender: q.lender.to_string(), holderId: d.h.id.clone(), holder: d.h.name.clone(), balance: JsNum(balance),
        ratePct: JsNum(rate_pct), spread: if p.is_some_and(|p| p.floating) { Some(JsNum(fixed(rate_pct - pricing::short_index_of(&s.econ), 2))) } else { None },
        cap: p.filter(|p| p.floating).map(|_| ratecap::running(s, s.month.0 - k, s.month.0 - k + term_m).into()),
        product: q.product.to_string(), originM: JsNum(s.month.0 - k), maturityM: JsNum(s.month.0 - k + term_m), klass: d.klass.clone(),
        status: StreetLoanStatus::Current, arrearsMs: JsNum(0.0), noiYr: JsNum(round(d.noi)), value: JsNum(round(d.v)),
        extensions: None, balloonM: None, whyId: None, share: None, leadM: None, gap: None,
    };
    Some(Sheet { loan, won, all, amount, value: d.v, klass: land_k.map(String::from) })
}

/// streetLoans.ts buyerLoan: the buyer's note, the cheapest desk that writes it whole with room, else the biggest cheque a desk with room writes.
pub fn buyer_loan(s: &mut GameState, d: &Deed, want: f64, extra: &HashMap<String, f64>) -> Option<StreetLoan> {
    Some(buyer_sheet(s, d, want, extra)?.sign(s))
}
/// buyer_loan before it is signed.
pub fn buyer_sheet(st: &GameState, d: &Deed, want: f64, extra: &HashMap<String, f64>) -> Option<Sheet> {
    let (lender, product, amt) = {
        let offers = shop_offers(st, &d.h.id, &hl::keeper(st, &d.h), d.v, d.noi, want, Some(&d.klass), d.read, None);
        let fits = |q: &Offer| {
            let amt = min(min(want, q.principal), room_left(st, q.lender, &d.h.id, extra, 0.0, None).floor());
            if amt > 0.0 && amt >= quote::product_by_id(q.product).map_or(0.0, |p| quote::loan_min(st, &p)) { amt } else { 0.0 }
        };
        let q = match offers.iter().find(|q| fits(q) >= want * 0.98) {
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
    loan_sheet(st, d, amt, 0.0, Some(&pick), true)
}

// ------------------------------------------------------------------ closings and retirements

fn loss_who(x: &StreetLoan, how: &str, why: Option<f64>) -> rivaldebt::Who {
    rivaldebt::Who { borrower: x.holder.clone(), id: Some(format!("h:{}", x.holderId)), bbl: Some(x.bbl.clone()), cls: if x.klass == "land" { LossClass::Land } else { LossClass::Income }, how: Some(how.to_string()), why }
}

/// streetLoans.ts ownerCloses: the seller's side of a private closing. The price comes into the holder's
/// account, its costs, note, prepayment penalty and gains tax go out; a sale short of the note is a short sale.
/// (The money audit's legs, `mleg`, write nothing to the state.)
pub fn owner_closes(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, lp: &LandPx, seller_id: &str, x: Option<StreetLoan>, bbl: &str, price: f64) {
    s.holderCash.get_or_insert_with(JsMap::new);
    let tax = owner_tax(s, p, snap, lp, seller_id, bbl, price);
    owner_paid(s, p, seller_id, x, bbl, price, tax);
}
/// owner_closes' read: the tax the seller pays, the only thing that asks the land's price.
pub(super) fn owner_tax(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, lp: &LandPx, seller_id: &str, bbl: &str, price: f64) -> f64 {
    let Some(h) = owners::holder_by_id(s, p, seller_id) else { return 0.0 };
    let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { return 0.0 };
    hf::holder_sale_tax(s, p, snap, lp, &h, &rec, bbl, max(0.0, round(price))).tax
}
/// owner_closes' writes, on the tax already read.
pub(super) fn owner_paid(s: &mut GameState, p: &JsMap<ParcelRecord>, seller_id: &str, x: Option<StreetLoan>, bbl: &str, price: f64, tax: f64) {
    let px = max(0.0, round(price));
    let costs = firmplans::street_sale_cost(px, s);
    let (mut payoff, mut penalty) = (0.0, 0.0);
    if let Some(mut x) = x {
        let sh = share(&x);
        payoff = min(x.balance.0, px - costs);
        if payoff >= x.balance.0 { penalty = min(hf::street_prepay_penalty(&x, s.month.0, &s.econ), max(0.0, px - costs - payoff)); }
        if payoff < x.balance.0 {
            rivaldebt::charge_lender_loss(s, &x.lender, round((x.balance.0 - payoff) * sh), Some(loss_who(&x, "short sale", None)));
            rivaldebt::note_resolved(s, None, &mut x.dflt, x.balance.0 * sh, round((x.balance.0 - payoff) * sh), false);
        } else if x.dflt == Some(true) {
            rivaldebt::note_resolved(s, None, &mut x.dflt, x.balance.0 * sh, 0.0, true);
        }
        if let Some(l) = s.streetLoans.as_mut() { l.remove(&x.bbl); }
    }
    // (the tax comes out of what the sale leaves, then out of all the owner has, as far as that goes: the gain is on what it
    // paid, whatever it owes, and one that sold for less than its loan once paid it out of an account with nothing in it)
    let (left, had) = (px - costs - payoff - penalty, super::privatebuyers::purse(s, seller_id));
    let tax = min(tax, max(0.0, left) + had);
    let mut was = s.holderCash.as_ref().and_then(|c| c.get(seller_id)).map_or(0.0, |v| v.0);
    was += super::privatebuyers::from_saved(s, seller_id, tax - left - max(0.0, was));
    let cash = s.holderCash.as_mut().unwrap();
    cash.set(seller_id, JsNum(round(was + px - costs - payoff - penalty - tax)));
    if let Some(m) = s.streetDeedHolder.as_mut() { m.remove(bbl); }
    read_again(s, p, seller_id);
    super::privatebuyers::bank(s, seller_id, p.get(bbl).map(|r| r.district.as_str()));
}

/// ONE OWNER'S BOOK, READ AGAIN THE DAY IT BUYS OR SELLS: what its buildings pay it and the reserve they need, as the quarterly
/// read strikes everybody's (read_holders). Until that read an owner went on being paid the rent of a building it had sold,
/// and its last sale's money was held back as a reserve for buildings it no longer had, then dropped with its account.
pub fn read_again(s: &mut GameState, p: &JsMap<ParcelRecord>, id: &str) {
    if s.holderCfads.is_none() { return; }
    let Some(h) = owners::holder_by_id(s, p, id) else { return };
    let deeds: Vec<hb::CfadsDeed> = {
        let m = land::market_kept(&s.econ);
        let lp = LandPx::new(&s.econ, m.as_deref());
        let mut snap = lots::TownSnap::new(s, p);
        s.streetDeedHolder.iter().flat_map(|d| d.0.iter()).filter(|(_, who)| who == id).filter_map(|(bbl, _)| {
            let rec = lots::resolve_rec(p, s, &mut snap, bbl)?;
            let v = s.streetDeedValue.as_ref()?.get(bbl)?.0;
            let (grade, dirt) = (flats::grade_of(s, &rec), rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0));
            Some(hb::CfadsDeed { v, noi: dealview::lot_noi_after_tax_yr(s, &lp, &rec, grade, v), dirt, up: Some(hb::deed_upkeep(s, &rec, v, dirt, grade)) })
        }).collect()
    };
    if deeds.is_empty() { s.holderCfads.as_mut().unwrap().remove(id); return; }
    let (mut svc, mut maturing) = (0.0, Vec::new());
    for (_, x) in s.streetLoans.iter().flat_map(|l| l.0.iter()).filter(|(_, x)| x.holderId == id) {
        let (i, a) = street_debt_service(s, x);
        svc += 12.0 * (i + a);
        if let Some(row) = falls_due(s, x) { maturing.push(row); }
    }
    let (cfads, _, cap) = hb::holder_cfads(s, &deeds, svc, hl::dated_needs(s, &h, 12.0, Some(&maturing)));
    s.holderCfads.as_mut().unwrap().set(id, GameStateHolderCfadsEntry { cfads: JsNum(cfads), cap: JsNum(cap) });
}
/// A loan that falls due inside the year, as its owner's dated needs count it.
pub(super) fn falls_due(s: &GameState, x: &StreetLoan) -> Option<hl::Maturing> {
    (x.maturityM.0 - s.month.0 <= 12.0).then(|| hl::Maturing { balance: x.balance.0, value: x.value.0, maturity_m: x.maturityM.0, gap: x.gap.map(|g| g.0) })
}

/// streetLoans.ts retire: a note on a deed with no holder on the record to settle it, retired at the deed's value.
pub fn retire(s: &mut GameState, x: &StreetLoan, price: f64) {
    let net = price - firmplans::street_sale_cost(price, s);
    if net < x.balance.0 {
        rivaldebt::charge_lender_loss(s, &x.lender, round((x.balance.0 - max(0.0, net)) * share(x)), Some(loss_who(x, "short sale", None)));
    }
    if let Some(l) = s.streetLoans.as_mut() { l.remove(&x.bbl); }
}

// ------------------------------------------------------------------ the quarterly read

/// streetLoans.ts readHolders: who holds what, what it earns, and every change of hands since the last read.
/// The first call seeds the opening book: each deed's opening note (openingNote), spread across the desks in the
/// market's proportions (bookShareOf) less what each already holds of the town's named paper (loanbook.ts
/// cityLoanBook, ledgerbook.rs), best debt yield first, no note over a desk's one-borrower limit.
pub fn read_holders(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let seeding = s.streetLoans.is_none();
    s.streetLoans.get_or_insert_with(JsMap::new);
    let econ = land::econ_for_land(s);
    let m = land::market_of(&econ);
    let lp = LandPx::new(&econ, m.as_ref());
    let mut snap = lots::TownSnap::new(s, p);
    s.streetDeedHolder.get_or_insert_with(JsMap::new);
    s.streetDeedValue.get_or_insert_with(JsMap::new);
    let mut books: Vec<(Holder, Vec<hb::CfadsDeed>)> = Vec::new();
    let mut book_at: FxMap<String, usize> = Default::default();
    // a change of hands to the register: the deed, its leverage, and the price
    let mut fresh: Vec<(Deed, f64, f64)> = Vec::new();
    // the opening book's notes: the deed, its leverage, and how far into its term
    let mut opening: Vec<(Deed, f64, f64)> = Vec::new();
    // a deed a desk took back and is selling is the desk's until it sells
    let mut receiver: HashSet<String> = s.listings.iter().filter(|l| l.receiverFor.as_deref().is_some_and(|r| !r.is_empty())).map(|l| l.bbl.clone()).collect();
    for pf in s.portfolios.iter().flatten() { if pf.reo == Some(true) && pf.sellerLender.is_some() { for b in &pf.bbls { receiver.insert(b.clone()); } } }
    s.registerBuys.get_or_insert_with(JsMap::new);
    let keys: Vec<String> = p.keys().map(|k| k.to_string()).collect();
    let mut here: HashSet<&str> = HashSet::new();
    // Each private deed as its holder reads it, on the state as it stands. The loop writes the notes, the holders' cash and
    // premiums, the desks' losses and each deed's own value and holder; no other deed's holder, value, income or upkeep reads them.
    // Its record is kept where it changed hands.
    let rows: Vec<Option<(Option<ParcelRecord>, Deed)>> = {
        let st: &GameState = s;
        let (lp, sn) = (LandPx::new(&st.econ, m.as_ref()), std::cell::RefCell::new(snap.clone()));
        lanes::read(st, &lp, &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), keys.len(), 32, |lp, recs, i| {
            let bbl = &keys[i];
            if st.merged.as_ref().and_then(|m| m.get(bbl)).is_some_and(|v| !v.is_empty()) || receiver.contains(bbl) { return None; }
            let rec = recs(bbl)?;
            let h = owners::holder_of_rec(st, p, bbl, &rec)?;
            let grade = flats::grade_of(st, &rec);
            let stored = st.streetDeedValue.as_ref().unwrap().get(bbl).map(|v| v.0);
            let v = match stored { Some(v) if st.month.0 % 12.0 != 0.0 => v, _ => value::asset_value(lp, &rec, &st.econ, grade, None) };
            let dirt = rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0);
            let noi = dealview::lot_noi_after_tax_yr(st, lp, &rec, grade, v);
            let klass = if dirt { "land".into() } else { rec.class.as_str().into() };
            let up = Some(hb::deed_upkeep(st, &rec, v, dirt, grade));
            let sold = !seeding && st.streetDeedHolder.as_ref().unwrap().get(bbl) != Some(&h.id);
            // (a loan the game opens with was made years ago, on leases that have ended since)
            let read = if dirt { Default::default() } else if sold { super::balloon::read_of(st, &rec, Some(grade)) } else { quote::Reading { condition: Some(grade), cheap: super::balloon::cheap(&rec), kept: 1.0 } };
            Some((sold.then_some(rec), Deed { bbl: bbl.clone(), h, v, noi, dirt, klass, read, up }))
        })
    };
    for (bbl, row) in keys.iter().zip(rows) {
        let Some((sold, d)) = row else { continue };
        let (h, v, noi, dirt) = (&d.h, d.v, d.noi, d.dirt);
        s.streetDeedValue.as_mut().unwrap().set(bbl, JsNum(round(v)));
        here.insert(bbl);
        let deed = hb::CfadsDeed { v, noi, dirt, up: d.up };
        match book_at.get(&h.id) { Some(&i) => books[i].1.push(deed), None => { book_at.insert(h.id.clone(), books.len()); books.push((h.clone(), vec![deed])); } };
        if seeding {
            let t = if v > 0.0 { opening_note(s, h, &OpenDeed { bbl, v, noi, dirt, klass: &d.klass, read: d.read }) } else { None };
            s.streetDeedHolder.as_mut().unwrap().set(bbl, h.id.clone());
            if let Some((amount, into)) = t { opening.push((d, amount / v, into)); }
        } else if let Some(rec) = sold {
            let x = s.streetLoans.as_ref().unwrap().get(bbl).cloned();
            let old = s.streetDeedHolder.as_ref().unwrap().get(bbl).cloned();
            // the new holder pays the price a sale to the market put on it, else its appraisal
            let px = s.registerBuys.as_ref().unwrap().get(bbl).map_or(round(v), |b| b.px.0);
            match (&old, &x) {
                (Some(o), _) => owner_closes(s, p, &mut snap, &lp, o, x.clone(), bbl, px),
                (None, Some(x)) => retire(s, x, v),
                (None, None) => {}
            }
            s.registerBuys.as_mut().unwrap().remove(bbl);
            // what the price reveals: the new holder's required return on this deed
            if !dirt && h.kind != SellerKind::Lender {
                if let Some((view, _)) = hf::holder_view(s, &lp, &rec, bbl, Some(&h.id)) { hf::reveal_premium(s, h, &rec, bbl, &view, px); }
            }
            let ltv = buyer_advance(s, h, dirt);
            s.streetDeedHolder.as_mut().unwrap().set(bbl, h.id.clone());
            fresh.push((d, if v > 0.0 { ltv } else { 0.0 }, px));
        } else if let Some(l) = s.streetLoans.as_mut().unwrap().get_mut(bbl) {
            l.value = JsNum(round(v));
            l.noiYr = JsNum(round(noi));
        }
    }
    // a deed that left the register paid its mortgage off at the closing (who took it names only the money
    // audit's leg, which writes nothing to the state)
    let left: Vec<(String, String)> = s.streetDeedHolder.as_ref().unwrap().0.iter().filter(|(k, _)| !here.contains(k.as_str())).cloned().collect();
    for (bbl, id) in left {
        if !receiver.contains(&bbl) {
            let x = s.streetLoans.as_ref().unwrap().get(&bbl).cloned();
            let px = s.streetDeedValue.as_ref().unwrap().get(&bbl).map(|v| v.0).or(x.as_ref().map(|x| x.value.0)).unwrap_or(0.0);
            owner_closes(s, p, &mut snap, &lp, &id, x, &bbl, px);
        }
        s.streetDeedHolder.as_mut().unwrap().remove(&bbl);
    }
    let gone: Vec<StreetLoan> = s.streetLoans.as_ref().unwrap().0.iter().filter(|(k, _)| !here.contains(k.as_str())).map(|(_, x)| x.clone()).collect();
    for x in gone { let v = x.value.0; retire(s, &x, v); }
    let drop: Vec<String> = s.registerBuys.as_ref().unwrap().keys().filter(|k| !here.contains(*k)).map(String::from).collect();
    for k in drop { s.registerBuys.as_mut().unwrap().remove(&k); }
    let drop: Vec<String> = s.streetDeedValue.as_ref().unwrap().keys().filter(|k| !here.contains(*k)).map(String::from).collect();
    for k in drop { s.streetDeedValue.as_mut().unwrap().remove(&k); }
    if let Some(hp) = s.holderPrem.as_mut() {
        let drop: Vec<String> = hp.keys().filter(|k| !here.contains(*k)).map(String::from).collect();
        for k in drop { hp.remove(&k); }
    }
    if seeding && !opening.is_empty() { seed_opening_book(s, p, &mut snap, opening); }
    // the buyers' notes: the cheapest desk with room for what it would write; with none, the buyer pays cash
    let mut extra: HashMap<String, f64> = HashMap::new();
    for (d, ltv, _px) in &fresh {
        let want = d.v * ltv;
        let loan = if want > 0.0 { buyer_loan(s, d, want, &extra) } else { None };
        if let Some(loan) = loan.filter(|l| l.balance.0 > 0.0) {
            *extra.entry(loan.lender.clone()).or_insert(0.0) += loan.balance.0;
            aptcap::lent(s, &loan.lender, loan.balance.0);
            let term = loan.maturityM.0 - loan.originM.0;
            s.streetLoans.as_mut().unwrap().set(&d.bbl, loan);
            rivaldebt::note_loan_closed(s, None, term);
        }
    }
    // what each holder's buildings pay before debt service, a year, and its reserve
    let mut svc_yr: FxMap<&str, f64> = Default::default();
    let mut maturing: FxMap<&str, Vec<hl::Maturing>> = Default::default();
    for (_, x) in s.streetLoans.as_ref().unwrap().0.iter() {
        let (i, a) = street_debt_service(s, x);
        match svc_yr.get_mut(x.holderId.as_str()) { Some(e) => *e += 12.0 * (i + a), None => { svc_yr.insert(&x.holderId, 12.0 * (i + a)); } }
        if let Some(row) = falls_due(s, x) { maturing.entry(&x.holderId).or_default().push(row); }
    }
    let mut cf: JsMap<GameStateHolderCfadsEntry> = JsMap::new();
    s.holderCash.get_or_insert_with(JsMap::new);
    for (h, deeds) in &books {
        let id = &h.id;
        let svc = svc_yr.get(id.as_str()).copied().unwrap_or(0.0);
        let needs = hl::dated_needs(s, h, 12.0, maturing.get(id.as_str()).map(|e| e.as_slice()));
        let (cfads, _, cap) = hb::holder_cfads(s, deeds, svc, needs);
        cf.set(id, GameStateHolderCfadsEntry { cfads: JsNum(cfads), cap: JsNum(cap) });
        let cash = s.holderCash.as_mut().unwrap();
        if cash.get(id).is_none() { cash.set(id, JsNum(round(cap))); }
    }
    // an owner that holds nothing in town any more takes its money home
    let cash = s.holderCash.as_mut().unwrap();
    let drop: Vec<String> = cash.keys().filter(|k| cf.get(k).is_none()).map(String::from).collect();
    for k in drop { cash.remove(&k); }
    s.holderCfads = Some(cf);
}

/// lenders.ts bookShareOf: a desk's share of the town's property debt
fn book_share_of(name: &str, kind: &str) -> f64 { T::get(T::BOOK_SHARE_OF, name).or_else(|| T::get(T::BOOK_SHARE_KIND, kind)).unwrap_or(0.0) }
/// readHolders' opening book (the `seeding` branch)
fn seed_opening_book(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, mut fresh: Vec<(Deed, f64, f64)>) {
    let total = fresh.iter().fold(0.0, |a, f| a + f.0.v * f.1);
    // deskTotals(cityLoanBook(s)).named: every named dollar each desk has out, in the book's order
    let mut named: Vec<(String, f64)> = Vec::new();
    for (holder, _, bal) in super::ledgerbook::classed_loan_book(s, p, snap) {
        match named.iter_mut().find(|x| x.0 == holder) { Some(x) => x.1 += bal, None => named.push((holder, bal)) }
    }
    let named_of = |n: &str| named.iter().find(|x| x.0 == n).map_or(0.0, |x| x.1);
    let live: Vec<(String, LenderKind)> = s.lenders.as_deref().unwrap_or(&[]).iter().filter(|l| l.failedM.is_none()).map(|l| (l.name.clone(), l.kind)).collect();
    let share_sum = { let x = live.iter().fold(0.0, |a, l| a + book_share_of(&l.0, l.1.as_str())); if x != 0.0 && !x.is_nan() { x } else { 1.0 } };
    let all = total + live.iter().fold(0.0, |a, l| a + named_of(&l.0));
    let mut room: Vec<(String, f64)> = Vec::new();
    let mut name_cap: Vec<(String, f64)> = Vec::new();
    for (name, kind) in &live {
        let target = all * book_share_of(name, kind.as_str()) / share_sum;
        room.push((name.clone(), target - named_of(name)));
        name_cap.push((name.clone(), rivaldebt::name_limit_at(s, name, *kind, target * rivaldebt::target_capital(name), target)));
    }
    let dy = |f: &(Deed, f64, f64)| f.0.noi / max(1.0, f.0.v * f.1);
    fresh.sort_by(|a, b| {
        let c = dy(b) - dy(a);
        if c != 0.0 && !c.is_nan() { return if c < 0.0 { std::cmp::Ordering::Less } else { std::cmp::Ordering::Greater }; }
        a.0.bbl.cmp(&b.0.bbl)
    });
    for (d, ltv, into) in &fresh {
        let amt = d.v * ltv;
        let pick = |q: &Offer| room.iter().find(|x| x.0 == q.lender).map_or(0.0, |x| x.1) >= amt && amt <= name_cap.iter().find(|x| x.0 == q.lender).map_or(0.0, |x| x.1);
        let Some(loan) = write_loan(s, d, amt, *into, Some(&pick), false) else { continue };
        if !(loan.balance.0 > 0.0) { continue; }
        match room.iter_mut().find(|x| x.0 == loan.lender) { Some(x) => x.1 -= loan.balance.0, None => room.push((loan.lender.clone(), -loan.balance.0)) }
        let term = loan.maturityM.0 - loan.originM.0;
        s.streetLoans.as_mut().unwrap().set(&d.bbl, loan);
        rivaldebt::note_loan_closed(s, None, term);
    }
}

// ------------------------------------------------------------------ the month: payments, the balloon, the court

/// streetLoans.ts usdK: `$1,234k`.
fn usd_k(n: f64) -> String { format!("${}k", to_locale_string(round(n / 1000.0))) }

fn put(s: &mut GameState, x: &StreetLoan) { s.streetLoans.as_mut().unwrap().set(&x.bbl, x.clone()); }

/// lenders.ts reoAsk: what a desk lists a building it took back at, its mark to the thousand.
/// (To the nearest thousand; a sliver worth less than that is asked at its value, in whole dollars and never at
/// nothing: a mark under fifty cents rounded to a listing at $0.)
pub fn reo_ask(mark: f64) -> f64 {
    let ask = max(0.0, round(mark / 1000.0) * 1000.0);
    if ask > 0.0 || mark.is_nan() { ask } else { max(1.0, round(mark)) }
}

/// streetLoans.ts foreclose: the desk takes the building and sells it; what it will not fetch is its charge-off.
pub fn foreclose(s: &mut GameState, lp: &LandPx, mut x: StreetLoan, addr: &str, rec: Option<&ParcelRecord>) {
    let month = s.month.0;
    let sh = share(&x);
    let ask = reo_ask(x.value.0);
    let loss = max(0.0, round(x.balance.0 - ask));
    rivaldebt::charge_lender_loss(s, &x.lender, round(loss * sh), Some(loss_who(&x, "foreclosure", x.whyId.map(|v| v.0))));
    rivaldebt::note_resolved(s, None, &mut x.dflt, x.balance.0 * sh, round(loss * sh), false);
    let loss_why = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == x.lender).and_then(|l| l.lossWhy);
    s.streetLoans.as_mut().unwrap().remove(&x.bbl);
    if let Some(m) = s.streetDeedHolder.as_mut() { m.remove(&x.bbl); }
    s.deedSalt.get_or_insert_with(JsMap::new).set(&x.bbl, JsNum(month));
    s.lastTradeM.get_or_insert_with(JsMap::new).set(&x.bbl, JsNum(month));
    // the owner's own listing comes down with its title: what is for sale now is the lender's
    s.listings.retain(|l| l.bbl != x.bbl);
    if s.holdings.get(&x.bbl).is_none() {
        let reserve = rec.map_or(0.0, |r| hb::reo_reserve(s, lp, r, &x.bbl, &x.lender, x.balance.0, x.value.0, ask));
        let l = json!({
            "bbl": x.bbl, "ask": ask, "listedM": month, "expiresM": month + 12.0, "distress": true, "receiverFor": x.lender, "reason": "receiver",
            "loanBasis": min(x.value.0, x.balance.0), "mark": round(x.value.0), "reoBook": min(ask, x.balance.0), "reoLoss": loss, "reoShare": sh, "reserve": reserve,
            "reoSurplus": { "claim": JsNum(x.balance.0), "owner": format!("holder:{}", x.holderId) },
        });
        let mut l: Listing = serde_json::from_value(l).expect("a receiver's listing");
        // (set as numbers: a NaN is JSON's null, which the listing keeps as TypeScript does)
        l.loanBasis = Some(JsNum(min(x.value.0, x.balance.0))); l.mark = Some(JsNum(round(x.value.0))); l.reserve = Some(JsNum(reserve));
        s.listings.push(l);
    }
    let text = format!("{} foreclosed on {} at {}. {} owed, listed at {}{}.", x.lender, x.holder, addr, money(x.balance.0), money(ask),
        if loss > 0.0 { format!(", a {} loss to the bank", money(loss)) } else { String::new() });
    s.news.insert(0, NewsItem { q: JsNum(month), kind: NewsItemKind::Info, text, bbl: Some(x.bbl.clone()), why: loss_why.or(x.whyId), lease: None });
}

/// streetLoans.ts payMonth: each holder pays its debt service out of what its buildings earned, or does not;
/// then the calendar: balloons, then the court. (The money audit's legs write nothing to the state.)
pub fn pay_month(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if s.streetLoans.is_none() { return; }
    let econ = land::econ_for_land(s);
    let m = land::market_of(&econ);
    let lp = LandPx::new(&econ, m.as_ref());
    let mut snap = lots::TownSnap::new(s, p);
    // the notes are held out of the state while their holders pay: no payment writes or reads another's
    let mut notes = s.streetLoans.take().unwrap();
    // each holder's notes by their places, the holders as first met
    let mut by: Vec<(String, Vec<usize>)> = Vec::new();
    // (each holder's place in `by`: looked up, never walked)
    let mut at: FxMap<String, usize> = Default::default();
    for (i, (_, x)) in notes.0.iter().enumerate() {
        match at.get(&x.holderId) { Some(&j) => by[j].1.push(i), None => { at.insert(x.holderId.clone(), by.len()); by.push((x.holderId.clone(), vec![i])); } }
    }
    s.holderCash.get_or_insert_with(JsMap::new);
    let idx = pricing::short_index_of(&s.econ);
    // every holder with a book runs its account
    let ids: Vec<String> = s.holderCfads.as_ref().map_or(Vec::new(), |c| c.keys().map(String::from).collect());
    for id in ids { if !at.contains_key(&id) { by.push((id, Vec::new())); } }
    for (id, mine) in &by {
        // floating paper floats, as far as its cap; one that has run out is replaced at that day's price (ratecap.rs), or the
        // loan floats uncapped until its owner has the money
        let have = s.holderCash.as_ref().unwrap().get(id).map_or(0.0, |v| v.0);
        let mut caps = 0.0;
        for &i in mine {
            let x = &mut notes.0[i].1;
            let Some(sp) = x.spread else { continue };
            if x.cap.as_ref().is_some_and(|c| s.month.0 >= c.expiresM.0) { x.cap = None; }
            if x.cap.is_none() && x.maturityM.0 > s.month.0 && x.arrearsMs.0 == 0.0 && x.balloonM.is_none() {
                let cost = ratecap::cost(&s.econ, x.balance.0, x.maturityM.0 - s.month.0);
                if have - caps >= cost {
                    x.cap = Some(ratecap::bought(s, x.maturityM.0).into());
                    caps += cost;
                }
            }
            x.ratePct = JsNum(fixed(max(0.05, ratecap::index_paid(idx, x.cap.as_ref()) + sp.0), 2));
        }
        let svc: Vec<(f64, f64)> = mine.iter().map(|&i| street_debt_service(s, &notes.0[i].1)).collect();
        let due = svc.iter().fold(0.0, |a, d| a + d.0 + d.1);
        let flow = s.holderCfads.as_ref().and_then(|c| c.get(id)).map(|f| (f.cfads.0, f.cap.0));
        let mut c = have - caps + flow.map_or(0.0, |f| f.0 / 12.0) - due;
        let mut missed = vec![false; mine.len()];
        if c < 0.0 {
            // stop feeding the buildings that carry themselves least, until what is not paid covers the hole
            let cover = |j: usize| notes.0[mine[j]].1.noiYr.0 / 12.0 / max(1.0, svc[j].0 + svc[j].1);
            let mut order: Vec<usize> = (0..mine.len()).collect();
            order.sort_by(|&a, &b| { let d = cover(a) - cover(b); if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
            for j in order {
                if c >= 0.0 { break; }
                // (what it has put by goes to a building worth more than is owed on it before its lender is let have it)
                let x = &notes.0[mine[j]].1;
                if x.value.0 > x.balance.0 { c += super::privatebuyers::from_saved(s, id, -c); }
                if c >= 0.0 { break; }
                missed[j] = true;
                c += svc[j].0 + svc[j].1;
            }
            // (buildings that do not pay their own running costs are paid for out of what it has put by, while it has any)
            if c < 0.0 { c += super::privatebuyers::from_saved(s, id, -c); }
        }
        for (j, &i) in mine.iter().enumerate() {
            let x = &mut notes.0[i].1;
            let (interest, amort) = svc[j];
            // three months behind, or a balloon unpaid: the lender's default interest, as on yours and a firm's
            if x.balloonM.is_some() || missed[j] && x.arrearsMs.0 + 1.0 >= T::DEFAULT_DPD_M {
                let penalty = super::playerloans::default_interest(x.balance.0);
                x.balance = JsNum(x.balance.0 + penalty);
            }
            // a balloon not repaid is a default every month it stays unpaid
            if x.balloonM.is_some() && !missed[j] {
                x.arrearsMs = JsNum(x.arrearsMs.0 + 1.0);
                x.balance = JsNum(max(0.0, round(x.balance.0 - amort)));
                x.status = StreetLoanStatus::Default;
                continue;
            }
            if missed[j] {
                if x.arrearsMs.0 == 0.0 {
                    let cf = flow.map_or(0.0, |f| f.0);
                    let mut n = JsMap::new();
                    n.set("owedMo", JsNum(round(interest + amort)));
                    n.set("buildingNoiMo", JsNum(round(x.noiYr.0 / 12.0)));
                    n.set("holderCfadsMo", JsNum(round(cf / 12.0)));
                    n.set("holderDueMo", JsNum(round(due)));
                    n.set("balance", JsNum(x.balance.0));
                    let t = format!("{} missed its payment to {} · cash flow before debt service {}/mo against {}/mo due · out of cash", x.holder, x.lender, usd_k(cf / 12.0), usd_k(due));
                    let ev = why::Ev { k: "loan.default".into(), a: Some(WhyEventA::Household), aid: Some(format!("h:{}", x.holderId)), name: Some(x.holder.clone()), bbl: Some(x.bbl.clone()), n: Some(n), t, m: None };
                    x.whyId = Some(JsNum(why::why(s, ev, &[])));
                }
                x.arrearsMs = JsNum(x.arrearsMs.0 + 1.0);
                // ninety days past due on its coupon: a default in the town's book
                if x.arrearsMs.0 >= T::DEFAULT_DPD_M { rivaldebt::note_loan_default(s, None, &mut x.dflt); }
                x.balance = JsNum(round(x.balance.0 + interest));   // unpaid interest is still owed
            } else {
                x.arrearsMs = JsNum(0.0);
                if x.dflt == Some(true) { let ead = x.balance.0 * share(x); rivaldebt::note_resolved(s, None, &mut x.dflt, ead, 0.0, true); }
                x.balance = JsNum(max(0.0, round(x.balance.0 - amort)));
            }
            let own = x.noiYr.0 / 12.0 / max(1.0, interest + amort);
            x.status = if x.arrearsMs.0 >= 1.0 { StreetLoanStatus::Default }
                else if x.extensions.map_or(0.0, |v| v.0) > 0.0 || (x.klass != "land" && !rivaldebt::bridge_desk(&x.lender) && own < 1.0) { StreetLoanStatus::Watch }
                else { StreetLoanStatus::Current };
        }
        let cap = max(flow.map_or(0.0, |f| f.1), 0.0);
        // (what its reserve does not need goes home, but for what it puts by for its next building)
        let _kept = super::privatebuyers::save_of_income(s, id, c - cap);
        s.holderCash.as_mut().unwrap().set(id, JsNum(round(max(0.0, min(c, cap)))));
    }
    s.streetLoans = Some(notes);
    // the calendar: balloons, then the court
    let keys: Vec<String> = s.streetLoans.as_ref().unwrap().keys().map(String::from).collect();
    for k in keys {
        let Some(x) = s.streetLoans.as_ref().unwrap().get(&k) else { continue };
        if x.balance.0 <= 0.0 { s.streetLoans.as_mut().unwrap().remove(&k); continue; }
        let (court, balloon) = (x.arrearsMs.0 >= T::NOTICE_M + T::FORECLOSE_M, s.month.0 >= x.maturityM.0);
        if !court && !balloon { continue; }
        let x = x.clone();
        if court {
            let rec = lots::resolve_rec(p, s, &mut snap, &x.bbl);
            let addr = rec.as_ref().map_or(x.bbl.clone(), |r| r.address.clone());
            let who = x.holderId.clone();
            foreclose(s, &lp, x, &addr, rec.as_ref());
            // (the building's rent is its lender's from today)
            read_again(s, p, &who);
            super::privatebuyers::bank(s, &who, rec.as_ref().map(|r| r.district.as_str()));
            continue;
        }
        roll_balloon(s, p, &mut snap, &lp, x);
    }
}

/// streetLoans.ts rollBalloon: the best takeout in town, or the gap paid, or an extension, or a default.
pub fn roll_balloon(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, lp: &LandPx, mut x: StreetLoan) {
    s.holderCash.get_or_insert_with(JsMap::new);
    let month = s.month.0;
    let cash_of = |s: &GameState, id: &str| super::privatebuyers::purse(s, id);
    let read = read_of(s, lots::resolve_rec(p, s, snap, &x.bbl).as_ref());
    let who = hl::keeper_by_id(s, p, &x.holderId);
    // a loan in arrears on its coupon is nobody's takeout; one whose only default is the balloon keeps ringing round
    if x.arrearsMs.0 == 0.0 || x.balloonM.is_some() {
        let none: HashMap<String, f64> = HashMap::new();
        let mut all = shop_offers(s, &x.holderId, &who, x.value.0, x.noiYr.0, x.balance.0, Some(&x.klass), read, None);
        let held = holder_exposures(s, &x.holderId);
        // (a lender short of room writes what it has room for, as it does for you)
        for q in &mut all { q.principal = min(q.principal, room_left(s, q.lender, &x.holderId, &none, paid_back(&x, q.lender), Some(&held)).floor()); }
        let qs: Vec<usize> = (0..all.len()).filter(|&i| {
            let least = quote::product_by_id(all[i].product).map_or(0.0, |p| quote::loan_min(s, &p));
            all[i].principal > 0.0 && min(all[i].principal, x.balance.0) >= least
        }).collect();
        let full = qs.iter().copied().find(|&i| all[i].principal >= x.balance.0 * 0.98);
        // [...qs].sort((a, b) => b.principal - a.principal)[0]: a stable sort, the most first
        let mut by_most = qs.clone();
        by_most.sort_by(|&a, &b| { let d = all[b].principal - all[a].principal; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
        let most = by_most.first().copied();
        let gap = most.map_or(x.balance.0, |i| x.balance.0 - all[i].principal);
        let able = cash_of(s, &x.holderId) >= gap;
        // nobody lends on it, and its owner has the money: repaid, as a firm repays one (maturities.rs)
        // (It defaulted, with the money in its account.)
        if qs.is_empty() && able {
            if x.dflt == Some(true) { let ead = x.balance.0 * share(&x); rivaldebt::note_resolved(s, None, &mut x.dflt, ead, 0.0, true); }
            super::privatebuyers::spend(s, &x.holderId, x.balance.0);
            s.streetLoans.as_mut().unwrap().remove(&x.bbl);
            return;
        }
        let take = full.or(most.filter(|_| able));
        let regular = x.balloonM.is_none();
        if let Some(t) = take {
            let take = all[t];
            if full.is_none() {
                super::privatebuyers::spend(s, &x.holderId, gap);
                x.balance = JsNum(round(x.balance.0 - gap));
                put(s, &x);
            }
            // the renewing desk is held to the runner-up's term sheet
            let klass_el = if x.klass == "land" { None } else { Some(x.klass.as_str()) };
            let qc: Vec<quote::Contest> = qs.iter().map(|&i| all[i].contest()).collect();
            let rate = quote::matched_rate(s, &take.contest(), &qc, x.balance.0, x.value.0, klass_el);
            let won = quote::Contest { rate_pct: rate, ..take.contest() };
            quote::note_competition(s, &won, &qc, x.balance.0, x.value.0, klass_el);
            // (a national desk this borrower could not use for want of room)
            let shut: Vec<quote::Contest> = (0..all.len()).filter(|i| !qs.contains(i) && T::get(T::LENDER_PARENT, all[*i].lender).is_some()).map(|i| {
                let q = all[i];
                quote::Contest { room: Some(room_of(s, q.lender, &x.holderId, paid_back(&x, q.lender), None)), ..q.contest() }
            }).collect();
            quote::note_shut_out(s, &won, &shut, x.balance.0);
            let pr = quote::product_by_id(take.product);
            let back = paid_back(&x, take.lender);
            x.lender = take.lender.to_string(); x.product = take.product.to_string(); x.ratePct = JsNum(rate);
            if x.dflt == Some(true) { let ead = x.balance.0 * share(&x); rivaldebt::note_resolved(s, None, &mut x.dflt, ead, 0.0, true); }
            rivaldebt::note_loan_closed(s, None, take.term_m);
            aptcap::lent(s, &x.lender, x.balance.0);
            x.originM = JsNum(month); x.maturityM = JsNum(month + take.term_m); x.extensions = Some(JsNum(0.0));
            x.arrearsMs = JsNum(0.0); x.balloonM = None;
            x.share = rivaldebt::lead(s, take.lender, rivaldebt::Borrower::Owner(&x.holderId), &x.bbl, x.balance.0, back);
            x.spread = if pr.is_some_and(|p| p.floating) { Some(JsNum(fixed(rate - pricing::short_index_of(&s.econ), 2))) } else { None };
            x.cap = pr.filter(|p| p.floating).map(|_| ratecap::bought(s, x.maturityM.0).into());
            // (its cap is paid for in cash, or goes on the loan, as a firm's costs do: maturities.rs)
            let cap_cost = pr.map_or(0.0, |p| ratecap::on_new(&s.econ, &p, x.balance.0));
            if cap_cost > 0.0 {
                let left = round(cash_of(s, &x.holderId) - cap_cost);
                if left >= 0.0 { s.holderCash.as_mut().unwrap().set(&x.holderId, JsNum(left)); } else { x.balance = JsNum(x.balance.0 + cap_cost); }
            }
            x.status = StreetLoanStatus::Current;
            put(s, &x);
            // and an owner that levers re-levers at renewal
            if full.is_some() && regular { cash_out_at_renewal(s, p, snap, &x.bbl); }
            return;
        }
        // else its lender may give it more time, on the terms it gives anyone (workout.rs)
        let coupon = x.balance.0 * x.ratePct.0 / 100.0;
        let (fee, bump, down) = workout::ext_due(s, &x.lender, x.balance.0);
        let cash = cash_of(s, &x.holderId);
        if x.balloonM.is_none() && workout::may_extend(x.extensions) && cash >= down && workout::desk_will_extend(s, &x.lender, Some((x.noiYr.0, coupon))) {
            let paid = down + if cash - down >= fee { fee } else { 0.0 };
            super::privatebuyers::spend(s, &x.holderId, paid);
            x.balance = JsNum(round(x.balance.0 - down + if paid > down { 0.0 } else { fee }));
            workout::dearer(&mut x.ratePct, &mut x.spread, bump);
            x.extensions = Some(JsNum(x.extensions.map_or(0.0, |v| v.0) + 1.0));
            x.maturityM = JsNum(month + T::EXTENSION_M);
            x.status = StreetLoanStatus::Watch;
            put(s, &x);
            return;
        }
    }
    // no takeout, no extension: the balloon is not paid, and the clock starts
    if x.balloonM.is_none() {
        x.balloonM = Some(JsNum(month)); x.arrearsMs = JsNum(max(1.0, x.arrearsMs.0));
        let most = shop_offers(s, &x.holderId, &who, x.value.0, x.noiYr.0, x.balance.0, Some(&x.klass), read, None).iter().fold(0.0, |a, q| max(a, q.principal));
        let hc = cash_of(s, &x.holderId);
        let mut n = JsMap::new();
        n.set("balance", JsNum(x.balance.0));
        n.set("bestTakeout", JsNum(round(most)));
        n.set("value", JsNum(x.value.0));
        n.set("noiYr", JsNum(x.noiYr.0));
        n.set("holderCash", JsNum(round(hc)));
        let t = format!("{} loan from {} matured unpaid · {} owed · max refinancing {} · building value {}", super::takeprivate::poss(&x.holder), x.lender, usd_k(x.balance.0), usd_k(most), usd_k(x.value.0));
        let ev = why::Ev { k: "loan.default".into(), a: Some(WhyEventA::Household), aid: Some(format!("h:{}", x.holderId)), name: Some(x.holder.clone()), bbl: Some(x.bbl.clone()), n: Some(n), t, m: None };
        x.whyId = Some(JsNum(why::why(s, ev, &[])));
        // an owner with equity sells: it lists at what its broker hears the street would pay today, for the building as it stands and
        // not as the lender's file last had it
        if let Some(rec) = lots::resolve_rec(p, s, snap, &x.bbl) {
            if s.holdings.get(&x.bbl).is_none() && !s.listings.iter().any(|l| l.bbl == x.bbl) {
                let mk = land::market_of(&s.econ);
                let lot = mk.as_ref().and_then(|mk| firmplans::lot_of(s, &rec, mk));
                let cell = std::cell::RefCell::new(lots::TownSnap::new(s, p));
                let v = appraise::conveyed_value(s, lp, &rec, true, None);
                let recs = |b: &str| lots::resolve_rec(p, s, &mut cell.borrow_mut(), b);
                let heard = bidround::forced_sale_ask(s, lp, &recs, &rec, &x.bbl, v, lot.as_ref());
                if heard - firmplans::street_sale_cost(heard, s) > x.balance.0 {
                    let building = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
                    let noi_pre = if building { dealview::deal_view(s, lp, &rec, &x.bbl, v, None, None, false, false, false, false).map(|v| v.income_pre()) } else { None };
                    let reserve = round(hb::default_floor(s, Some(x.ratePct.0), &rec, heard, noi_pre) / 1000.0) * 1000.0;
                    let ask = round(heard / 1000.0) * 1000.0;
                    let l = json!({ "bbl": x.bbl, "ask": max(ask, reserve), "listedM": month, "expiresM": month + T::NOTICE_M + T::FORECLOSE_M, "distress": true, "reserve": reserve });
                    let mut l: Listing = serde_json::from_value(l).expect("a balloon sale's listing");
                    l.ask = JsNum(max(ask, reserve)); l.reserve = Some(JsNum(reserve));
                    s.listings.push(l);
                }
            }
        }
    }
    x.status = StreetLoanStatus::Default;
    x.maturityM = JsNum(month + 1.0);
    put(s, &x);
}

/// streetLoans.ts cashOutAtRenewal: a holder re-levers at renewal by the firms' rule, when leverage pays for the table.
pub fn cash_out_at_renewal(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) {
    let x = s.streetLoans.as_ref().unwrap().get(bbl).unwrap().clone();
    if x.klass == "land" || !(x.value.0 > 0.0) { return; }
    let Some(h) = owners::holder_of(s, p, snap, &x.bbl) else { return };
    if h.id != x.holderId || h.kind == SellerKind::Lender || hl::estate_death_m(s, &h).is_some() { return; }
    let aim = hl::holder_mind(s, &h).ltv_target;
    let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { return };
    let read = read_of(s, Some(&rec));
    let Some(q) = quote::desk_quotes(s, x.value.0, x.noiYr.0, Some(&x.klass), None, read).into_iter().find(|c| c.lender == x.lender && c.product == x.product) else { return };
    let Some(pr) = quote::product_by_id(&x.product) else { return };
    let most = super::liquid::writes(&s.econ, &pr, min(aim * x.value.0, q.principal), q.rate_pct, super::liquid::owner(s, &x.holderId, x.balance.0, f64::INFINITY)).0;
    let take = round(most - x.balance.0);
    if !(take > 0.0) { return; }
    let term_y = max(0.0, x.maturityM.0 - s.month.0) / 12.0;
    // (its cap is on the whole loan, and the renewal has paid for the part that was owed)
    let cost = rivaldebt::product_cost(&s.econ, Some(&x.product), take, x.balance.0 + take) - ratecap::on_new(&s.econ, &pr, x.balance.0);
    let yield_now = x.noiYr.0 / x.value.0;
    if !super::workout::debt_pays(yield_now, super::workout::owners_growth(s, &rec, yield_now), x.ratePct.0, take, term_y, cost) { return; }
    if !desk_has_room(s, &x.lender, &x.holderId, x.balance.0 + take, &HashMap::new(), paid_back(&x, &x.lender), None) { return; }
    let cash = s.holderCash.get_or_insert_with(JsMap::new);
    let was = cash.get(&x.holderId).map_or(0.0, |v| v.0);
    cash.set(&x.holderId, JsNum(round(was + take - cost)));
    let share = rivaldebt::lead(s, &x.lender, rivaldebt::Borrower::Owner(&x.holderId), bbl, x.balance.0 + take, paid_back(&x, &x.lender));
    let loan = s.streetLoans.as_mut().unwrap().get_mut(bbl).unwrap();
    (loan.balance, loan.share) = (JsNum(x.balance.0 + take), share);
    super::privatebuyers::bank(s, &x.holderId, None);
}

/// streetLoans.ts retireFoldedLoans: a lot folded into a site was sold into it; its owner's note is paid off at its last mark.
pub fn retire_folded_loans(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if s.streetLoans.is_none() || s.merged.is_none() { return; }
    // no lot with a note is folded into a site: nothing to retire
    let folded = |s: &GameState, bbl: &str| s.merged.as_ref().unwrap().get(bbl).is_some_and(|v| !v.is_empty());
    if !s.streetLoans.as_ref().unwrap().keys().any(|b| folded(s, b)) { return; }
    let econ = land::econ_for_land(s);
    let m = land::market_of(&econ);
    let lp = LandPx::new(&econ, m.as_ref());
    let mut snap = lots::TownSnap::new(s, p);
    let keys: Vec<String> = s.streetLoans.as_ref().unwrap().keys().map(String::from).collect();
    for bbl in keys {
        if !s.merged.as_ref().unwrap().get(&bbl).is_some_and(|v| !v.is_empty()) { continue; }
        let Some(x) = s.streetLoans.as_ref().unwrap().get(&bbl).cloned() else { continue };
        match s.streetDeedHolder.as_ref().and_then(|m| m.get(&bbl)).cloned() {
            Some(id) => {
                let px = s.streetDeedValue.as_ref().and_then(|m| m.get(&bbl)).map_or(x.value.0, |v| v.0);
                owner_closes(s, p, &mut snap, &lp, &id, Some(x), &bbl, px);
            }
            None => { let v = x.value.0; retire(s, &x, v); }
        }
    }
}

/// streetLoans.ts tickStreetLoans: lots folded into sites retired, the register read each quarter, the month paid.
pub fn tick_street_loans(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if s.lenders.as_ref().is_none_or(|l| l.is_empty()) { return; }
    retire_folded_loans(s, p);
    if s.streetLoans.is_none() || s.month.0 % 3.0 == 0.0 { read_holders(s, p); }
    pay_month(s, p);
}

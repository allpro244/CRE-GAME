//! THE PRIVATE OWNERS' MORTGAGES (streetLoans.ts), ported bottom-up
//! (RUST_PORT_PLAN.md phase 3). This file starts with the note a private deed
//! carries on the first day (openingNote), which ownership.ts deedNote reads
//! on a state the street's loans have not been seeded on yet.

use std::collections::{HashMap, HashSet};
use serde_json::json;
use crate::fmt::to_locale_string;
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
use super::{bidround, dealview, firmplans, flats, land, lanes, lots, owners, pricing, quote, rivaldebt, value, why};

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

/// The deed openingNote reads: the lot, its value, its NOI, whether it is dirt, its class and condition.
pub struct OpenDeed<'a> { pub bbl: &'a str, pub rec: &'a ParcelRecord, pub v: f64, pub noi: f64, pub dirt: bool, pub klass: &'a str, pub condition: Option<&'a str> }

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
        let spread = levered_spread(s, d.rec, d.noi, d.v, q.rate_pct);
        let cost = rivaldebt::product_cost(Some(q.product), take, take);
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

// ------------------------------------------------------------------ closings and retirements

fn loss_who(x: &StreetLoan, how: &str, why: Option<f64>) -> rivaldebt::Who {
    rivaldebt::Who { borrower: x.holder.clone(), id: Some(format!("h:{}", x.holderId)), bbl: Some(x.bbl.clone()), cls: if x.klass == "land" { LossClass::Land } else { LossClass::Income }, how: Some(how.to_string()), why }
}

/// streetLoans.ts ownerCloses: the seller's side of a private closing. The price comes into the holder's
/// account, its costs, note, prepayment penalty and gains tax go out; a sale short of the note is a short sale.
/// (The money audit's legs, `mleg`, write nothing to the state.)
pub fn owner_closes(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, lp: &LandPx, seller_id: &str, x: Option<StreetLoan>, bbl: &str, price: f64) {
    s.holderCash.get_or_insert_with(JsMap::new);
    let px = max(0.0, round(price));
    let costs = firmplans::street_sale_cost(px, s);
    let tax = match owners::holder_by_id(s, p, seller_id) {
        Some(h) => match lots::resolve_rec(p, s, snap, bbl) { Some(rec) => hf::holder_sale_tax(s, p, snap, lp, &h, &rec, bbl, px).tax, None => 0.0 },
        None => 0.0,
    };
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
    let cash = s.holderCash.as_mut().unwrap();
    let was = cash.get(seller_id).map_or(0.0, |v| v.0);
    cash.set(seller_id, JsNum(round(was + px - costs - payoff - penalty - tax)));
    if let Some(m) = s.streetDeedHolder.as_mut() { m.remove(bbl); }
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
    let mut books: Vec<(String, Holder, Vec<Deed>)> = Vec::new();
    let mut here: HashSet<String> = HashSet::new();
    // a change of hands to the register: the deed, its leverage, and the price
    let mut fresh: Vec<(Deed, f64, f64)> = Vec::new();
    // the opening book's notes: the deed, its leverage, and how far into its term
    let mut opening: Vec<(Deed, f64, f64)> = Vec::new();
    // a deed a desk took back and is selling is the desk's until it sells
    let mut receiver: HashSet<String> = s.listings.iter().filter(|l| l.receiverFor.as_deref().is_some_and(|r| !r.is_empty())).map(|l| l.bbl.clone()).collect();
    for pf in s.portfolios.iter().flatten() { if pf.reo == Some(true) && pf.sellerLender.is_some() { for b in &pf.bbls { receiver.insert(b.clone()); } } }
    s.registerBuys.get_or_insert_with(JsMap::new);
    let keys: Vec<String> = p.keys().map(|k| k.to_string()).collect();
    // Each private deed as its holder reads it, on the state as it stands. The loop writes the notes, the holders' cash and
    // premiums, the desks' losses and each deed's own value and holder; no other deed's holder, value, income or upkeep reads them.
    let rows: Vec<Option<(ParcelRecord, Deed)>> = {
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
            Some((rec, Deed { bbl: bbl.clone(), h, v, noi, dirt, klass, condition: if dirt { None } else { Some(grade) }, up }))
        })
    };
    for (bbl, row) in keys.iter().zip(rows) {
        let Some((rec, d)) = row else { continue };
        let (h, v, noi, dirt) = (d.h.clone(), d.v, d.noi, d.dirt);
        s.streetDeedValue.as_mut().unwrap().set(bbl, JsNum(round(v)));
        here.insert(bbl.clone());
        match books.iter_mut().find(|b| b.0 == h.id) { Some(b) => b.2.push(d.clone()), None => books.push((h.id.clone(), h.clone(), vec![d.clone()])) };
        let x = s.streetLoans.as_ref().unwrap().get(bbl).cloned();
        let old = s.streetDeedHolder.as_ref().unwrap().get(bbl).cloned();
        if seeding {
            let t = if v > 0.0 { opening_note(s, &h, &OpenDeed { bbl, rec: &rec, v, noi, dirt, klass: &d.klass, condition: d.condition }) } else { None };
            if let Some((amount, into)) = t { opening.push((d, amount / v, into)); }
        } else if old.as_deref() != Some(h.id.as_str()) {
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
                if let Some((view, _)) = hf::holder_view(s, &lp, &rec, bbl, Some(&h.id)) { hf::reveal_premium(s, &h, &rec, bbl, &view, px); }
            }
            let ltv = buyer_advance(s, &h, dirt);
            fresh.push((d, if v > 0.0 { ltv } else { 0.0 }, px));
        } else if x.is_some() {
            let l = s.streetLoans.as_mut().unwrap().get_mut(bbl).unwrap();
            l.value = JsNum(round(v));
            l.noiYr = JsNum(round(noi));
        }
        s.streetDeedHolder.as_mut().unwrap().set(bbl, h.id.clone());
    }
    // a deed that left the register paid its mortgage off at the closing (who took it names only the money
    // audit's leg, which writes nothing to the state)
    let seen: Vec<(String, String)> = s.streetDeedHolder.as_ref().unwrap().0.iter().map(|(k, v)| (k.clone(), v.clone())).collect();
    for (bbl, id) in seen {
        if here.contains(&bbl) { continue; }
        if !receiver.contains(&bbl) {
            let x = s.streetLoans.as_ref().unwrap().get(&bbl).cloned();
            let px = s.streetDeedValue.as_ref().unwrap().get(&bbl).map(|v| v.0).or(x.as_ref().map(|x| x.value.0)).unwrap_or(0.0);
            owner_closes(s, p, &mut snap, &lp, &id, x, &bbl, px);
        }
        s.streetDeedHolder.as_mut().unwrap().remove(&bbl);
    }
    let gone: Vec<StreetLoan> = s.streetLoans.as_ref().unwrap().0.iter().filter(|(k, _)| !here.contains(k)).map(|(_, x)| x.clone()).collect();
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
            let term = loan.maturityM.0 - loan.originM.0;
            s.streetLoans.as_mut().unwrap().set(&d.bbl, loan);
            rivaldebt::note_loan_closed(s, None, term);
        }
    }
    // what each holder's buildings pay before debt service, a year, and its reserve
    let mut svc_yr: Vec<(String, f64)> = Vec::new();
    let mut maturing: Vec<(String, Vec<hl::Maturing>)> = Vec::new();
    for (_, x) in s.streetLoans.as_ref().unwrap().0.iter() {
        let (i, a) = street_debt_service(s, x);
        match svc_yr.iter_mut().find(|e| e.0 == x.holderId) { Some(e) => e.1 += 12.0 * (i + a), None => svc_yr.push((x.holderId.clone(), 12.0 * (i + a))) }
        if x.maturityM.0 - s.month.0 <= 12.0 {
            let row = hl::Maturing { balance: x.balance.0, value: x.value.0, maturity_m: x.maturityM.0, gap: x.gap.map(|g| g.0) };
            match maturing.iter_mut().find(|e| e.0 == x.holderId) { Some(e) => e.1.push(row), None => maturing.push((x.holderId.clone(), vec![row])) }
        }
    }
    let mut cf: JsMap<GameStateHolderCfadsEntry> = JsMap::new();
    s.holderCash.get_or_insert_with(JsMap::new);
    for (id, h, deeds) in &books {
        let cd: Vec<hb::CfadsDeed> = deeds.iter().map(|d| hb::CfadsDeed { v: d.v, noi: d.noi, dirt: d.dirt, up: d.up }).collect();
        let svc = svc_yr.iter().find(|e| &e.0 == id).map_or(0.0, |e| e.1);
        let needs = hl::dated_needs(s, h, 12.0, maturing.iter().find(|e| &e.0 == id).map(|e| e.1.as_slice()));
        let (cfads, _, cap) = hb::holder_cfads(s, &cd, svc, needs);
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
        name_cap.push((name.clone(), rivaldebt::name_limit_at(name, *kind, target * rivaldebt::target_capital(name), target)));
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
/// (To the nearest thousand; a sliver worth less than that is asked at its value, never listed at nothing.)
pub fn reo_ask(mark: f64) -> f64 {
    let ask = max(0.0, round(mark / 1000.0) * 1000.0);
    if ask > 0.0 || mark.is_nan() { ask } else { max(0.0, round(mark)) }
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
    if s.holdings.get(&x.bbl).is_none() && !s.listings.iter().any(|l| l.bbl == x.bbl) {
        let reserve = rec.map_or(0.0, |r| hb::reo_reserve(s, lp, r, &x.bbl, &x.lender, x.balance.0, x.value.0, ask));
        let l = json!({
            "bbl": x.bbl, "ask": ask, "listedM": month, "expiresM": month + 12.0, "distress": true, "receiverFor": x.lender, "reason": "receiver",
            "loanBasis": min(x.value.0, x.balance.0), "mark": round(x.value.0), "reoBook": ask, "reoLoss": loss, "reoShare": sh, "reserve": reserve,
        });
        let mut l: Listing = serde_json::from_value(l).expect("a receiver's listing");
        // (set as numbers: a NaN is JSON's null, which the listing keeps as TypeScript does)
        l.loanBasis = Some(JsNum(min(x.value.0, x.balance.0))); l.mark = Some(JsNum(round(x.value.0))); l.reserve = Some(JsNum(reserve));
        s.listings.push(l);
    }
    let text = format!("{} foreclosed on {} at {}: {} owed, listed at {}{}.", x.lender, x.holder, addr, money(x.balance.0), money(ask),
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
    let mut by: Vec<(String, Vec<String>)> = Vec::new();
    for (k, x) in s.streetLoans.as_ref().unwrap().0.iter() {
        match by.iter_mut().find(|e| e.0 == x.holderId) { Some(e) => e.1.push(k.clone()), None => by.push((x.holderId.clone(), vec![k.clone()])) }
    }
    s.holderCash.get_or_insert_with(JsMap::new);
    let idx = pricing::short_index_of(&s.econ);
    // every holder with a book runs its account
    let ids: Vec<String> = s.holderCfads.as_ref().map_or(Vec::new(), |c| c.keys().map(String::from).collect());
    for id in ids { if !by.iter().any(|e| e.0 == id) { by.push((id, Vec::new())); } }
    for (id, keys) in &by {
        let mut loans: Vec<StreetLoan> = keys.iter().map(|k| s.streetLoans.as_ref().unwrap().get(k).unwrap().clone()).collect();
        // floating paper floats
        for x in loans.iter_mut() { if let Some(sp) = x.spread { x.ratePct = JsNum(fixed(max(0.05, idx + sp.0), 2)); } }
        let svc: Vec<(f64, f64)> = loans.iter().map(|x| street_debt_service(s, x)).collect();
        let due = svc.iter().fold(0.0, |a, d| a + d.0 + d.1);
        let flow = s.holderCfads.as_ref().and_then(|c| c.get(id)).map(|f| (f.cfads.0, f.cap.0));
        let mut c = s.holderCash.as_ref().unwrap().get(id).map_or(0.0, |v| v.0) + flow.map_or(0.0, |f| f.0 / 12.0) - due;
        let mut missed = vec![false; loans.len()];
        if c < 0.0 {
            // stop feeding the buildings that carry themselves least, until what is not paid covers the hole
            let cover = |j: usize| loans[j].noiYr.0 / 12.0 / max(1.0, svc[j].0 + svc[j].1);
            let mut order: Vec<usize> = (0..loans.len()).collect();
            order.sort_by(|&a, &b| { let d = cover(a) - cover(b); if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
            for j in order {
                if c >= 0.0 { break; }
                missed[j] = true;
                c += svc[j].0 + svc[j].1;
            }
        }
        for (j, x) in loans.iter_mut().enumerate() {
            let (interest, amort) = svc[j];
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
                    let t = format!("{} missed its payment to {} · its buildings clear {}/mo before debt against {}/mo owed · cash gone", x.holder, x.lender, usd_k(cf / 12.0), usd_k(due));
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
        for x in &loans { put(s, x); }
        let cap = max(flow.map_or(0.0, |f| f.1), 0.0);
        s.holderCash.as_mut().unwrap().set(id, JsNum(round(max(0.0, min(c, cap)))));
    }
    // the calendar: balloons, then the court
    let keys: Vec<String> = s.streetLoans.as_ref().unwrap().keys().map(String::from).collect();
    for k in keys {
        let Some(x) = s.streetLoans.as_ref().unwrap().get(&k).cloned() else { continue };
        if x.balance.0 <= 0.0 { s.streetLoans.as_mut().unwrap().remove(&k); continue; }
        if x.arrearsMs.0 >= T::NOTICE_M + T::FORECLOSE_M {
            let rec = lots::resolve_rec(p, s, &mut snap, &x.bbl);
            let addr = rec.as_ref().map_or(x.bbl.clone(), |r| r.address.clone());
            foreclose(s, &lp, x, &addr, rec.as_ref());
            continue;
        }
        if s.month.0 >= x.maturityM.0 { roll_balloon(s, p, &mut snap, &lp, x); }
    }
}

/// streetLoans.ts rollBalloon: the best takeout in town, or the gap paid, or an extension, or a default.
pub fn roll_balloon(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, lp: &LandPx, mut x: StreetLoan) {
    s.holderCash.get_or_insert_with(JsMap::new);
    let month = s.month.0;
    let cash_of = |s: &GameState, id: &str| s.holderCash.as_ref().unwrap().get(id).map_or(0.0, |v| v.0);
    // a loan in arrears on its coupon is nobody's takeout; one whose only default is the balloon keeps ringing round
    if x.arrearsMs.0 == 0.0 || x.balloonM.is_some() {
        let none: HashMap<String, f64> = HashMap::new();
        let all = shop_offers(s, x.value.0, x.noiYr.0, x.balance.0, Some(&x.klass), None, None);
        let held = holder_exposures(s, &x.holderId);
        let qs: Vec<usize> = (0..all.len()).filter(|&i| {
            let q = &all[i];
            desk_has_room(s, q.lender, &x.holderId, min(q.principal, x.balance.0), &none, if q.lender == x.lender { x.balance.0 } else { 0.0 }, Some(&held))
        }).collect();
        // ...and if no desk in town can carry the whole balance, the cheapest that will write it leads a syndicate
        let mut full = qs.iter().copied().find(|&i| all[i].principal >= x.balance.0 * 0.98);
        let mut sh = 1.0;
        if full.is_none() {
            if let Some(lead) = (0..all.len()).find(|&i| all[i].principal >= x.balance.0 * 0.98) {
                let room = room_of(s, all[lead].lender, &x.holderId, if all[lead].lender == x.lender { x.balance.0 * share(&x) } else { 0.0 }, None);
                if room > 0.0 { full = Some(lead); sh = max(0.05, min(1.0, room / x.balance.0)); }
            }
        }
        // [...qs].sort((a, b) => b.principal - a.principal)[0]: a stable sort, the most first
        let mut by_most = qs.clone();
        by_most.sort_by(|&a, &b| { let d = all[b].principal - all[a].principal; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
        let most = by_most.first().copied();
        let gap = most.map_or(f64::INFINITY, |i| x.balance.0 - all[i].principal);
        let take = full.or(most.filter(|_| cash_of(s, &x.holderId) >= gap));
        let regular = x.balloonM.is_none();
        if let Some(t) = take {
            let take = all[t];
            if full.is_none() {
                let c = round(cash_of(s, &x.holderId) - gap);
                s.holderCash.as_mut().unwrap().set(&x.holderId, JsNum(c));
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
                quote::Contest { room: Some(room_of(s, q.lender, &x.holderId, if q.lender == x.lender { x.balance.0 } else { 0.0 }, None)), ..q.contest() }
            }).collect();
            quote::note_shut_out(s, take.lender, rate, &shut, x.balance.0);
            let pr = quote::product_by_id(take.product);
            x.lender = take.lender.to_string(); x.product = take.product.to_string(); x.ratePct = JsNum(rate);
            if x.dflt == Some(true) { let ead = x.balance.0 * share(&x); rivaldebt::note_resolved(s, None, &mut x.dflt, ead, 0.0, true); }
            rivaldebt::note_loan_closed(s, None, take.term_m);
            x.originM = JsNum(month); x.maturityM = JsNum(month + take.term_m); x.extensions = Some(JsNum(0.0));
            x.arrearsMs = JsNum(0.0); x.balloonM = None;
            x.share = if sh < 1.0 { Some(JsNum(fixed(sh, 4))) } else { None };
            x.spread = if pr.is_some_and(|p| p.floating) { Some(JsNum(fixed(rate - pricing::short_index_of(&s.econ), 2))) } else { None };
            x.status = StreetLoanStatus::Current;
            put(s, &x);
            // and an owner that levers re-levers at renewal
            if full.is_some() && regular { cash_out_at_renewal(s, p, snap, &x.bbl); }
            return;
        }
        // a desk extends paper whose building still pays its coupon, twice, a year at a time, at its own price today
        let coupon = x.balance.0 * x.ratePct.0 / 100.0;
        if x.balloonM.is_none() && x.noiYr.0 >= coupon && x.extensions.map_or(0.0, |v| v.0) < 2.0 {
            x.extensions = Some(JsNum(x.extensions.map_or(0.0, |v| v.0) + 1.0));
            x.maturityM = JsNum(month + 12.0);
            let pr = quote::product_by_id(&x.product);
            let ltv_now = if x.value.0 != 0.0 && !x.value.0.is_nan() && x.value.0 > 0.0 { Some(x.balance.0 / x.value.0) } else { None };
            let land_k = x.klass == "land";
            let spr = match &pr {
                Some(pp) => quote::product_spread(s, pp, ltv_now, if land_k { None } else { Some(x.klass.as_str()) }),
                None => pricing::live_spread(&pricing::desk_px_of(s, &x.lender), if land_k { "land" } else { "income" }, None),
            };
            if pr.is_some_and(|p| p.floating) { x.spread = Some(JsNum(fixed(spr, 2))); } else { x.ratePct = JsNum(pricing::bank_rate_pct(s.econ.indexRate.0, spr, 0.0, 0.0, 0.0)); }
            x.status = StreetLoanStatus::Watch;
            put(s, &x);
            return;
        }
    }
    // no takeout, no extension: the balloon is not paid, and the clock starts
    if x.balloonM.is_none() {
        x.balloonM = Some(JsNum(month)); x.arrearsMs = JsNum(max(1.0, x.arrearsMs.0));
        let most = quote::desk_quotes(s, x.value.0, x.noiYr.0, Some(&x.klass), None, None).iter().fold(0.0, |a, q| max(a, q.principal));
        let hc = cash_of(s, &x.holderId);
        let mut n = JsMap::new();
        n.set("balance", JsNum(x.balance.0));
        n.set("bestTakeout", JsNum(round(most)));
        n.set("value", JsNum(x.value.0));
        n.set("noiYr", JsNum(x.noiYr.0));
        n.set("holderCash", JsNum(round(hc)));
        let t = format!("{}'s balloon with {} came due unpaid · owes {} · the most any desk will lend on it is {} · building worth {}", x.holder, x.lender, usd_k(x.balance.0), usd_k(most), usd_k(x.value.0));
        let ev = why::Ev { k: "loan.default".into(), a: Some(WhyEventA::Household), aid: Some(format!("h:{}", x.holderId)), name: Some(x.holder.clone()), bbl: Some(x.bbl.clone()), n: Some(n), t, m: None };
        x.whyId = Some(JsNum(why::why(s, ev, &[])));
        // an owner with equity sells: it lists at what its broker hears the street would pay today
        if let Some(rec) = lots::resolve_rec(p, s, snap, &x.bbl) {
            if s.holdings.get(&x.bbl).is_none() && !s.listings.iter().any(|l| l.bbl == x.bbl) {
                let mk = land::market_of(&s.econ);
                let lot = mk.as_ref().and_then(|mk| firmplans::lot_of(s, &rec, mk));
                let cell = std::cell::RefCell::new(lots::TownSnap::new(s, p));
                let recs = |b: &str| lots::resolve_rec(p, s, &mut cell.borrow_mut(), b);
                let heard = bidround::forced_sale_ask(s, lp, &recs, &rec, &x.bbl, x.value.0, lot.as_ref());
                if heard - firmplans::street_sale_cost(heard, s) > x.balance.0 {
                    let building = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
                    let noi_pre = if building { dealview::deal_view(s, lp, &rec, &x.bbl, x.value.0, None, None, false, false, false, false).map(|v| v.noi_pre) } else { None };
                    let reserve = round(hb::default_floor(s, Some(x.ratePct.0), &rec, x.value.0, noi_pre) / 1000.0) * 1000.0;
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

/// What a borrowed dollar earns a holder over its coupon: the building's income and the growth its owner counts on it
/// (workout::owner_growth), as a firm reads its own (maturities.rs). On the income alone an owner refuses every loan whose
/// coupon is above the building's yield, however much its value is expected to grow.
fn levered_spread(s: &GameState, rec: &ParcelRecord, noi: f64, v: f64, rate_pct: f64) -> f64 {
    noi / v + super::workout::owner_growth(s, rec, noi / v) - rate_pct / 100.0
}
/// streetLoans.ts cashOutAtRenewal: a holder re-levers at renewal by the firms' rule, when leverage pays for the table.
pub fn cash_out_at_renewal(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) {
    let x = s.streetLoans.as_ref().unwrap().get(bbl).unwrap().clone();
    if x.klass == "land" || !(x.value.0 > 0.0) || x.share.is_some() { return; }
    let Some(h) = owners::holder_of(s, p, snap, &x.bbl) else { return };
    if h.id != x.holderId || h.kind == SellerKind::Lender || hl::estate_death_m(s, &h).is_some() { return; }
    let aim = hl::holder_mind(s, &h).ltv_target;
    let Some(q) = quote::desk_quotes(s, x.value.0, x.noiYr.0, Some(&x.klass), None, None).into_iter().find(|c| c.lender == x.lender && c.product == x.product) else { return };
    let take = round(min(aim * x.value.0, q.principal) - x.balance.0);
    if !(take > 0.0) { return; }
    let term_y = max(0.0, x.maturityM.0 - s.month.0) / 12.0;
    let Some(rec) = lots::resolve_rec(p, s, snap, &x.bbl) else { return };
    let spread = levered_spread(s, &rec, x.noiYr.0, x.value.0, x.ratePct.0);
    // the renewal is done: what is left to weigh is the new money and what it costs to borrow, as a firm weighs it
    let cost = rivaldebt::product_cost(Some(&x.product), take, take);
    if !(spread > 0.0) || spread * take * term_y <= cost { return; }
    if !desk_has_room(s, &x.lender, &x.holderId, x.balance.0 + take, &HashMap::new(), x.balance.0, None) { return; }
    let cash = s.holderCash.get_or_insert_with(JsMap::new);
    let was = cash.get(&x.holderId).map_or(0.0, |v| v.0);
    cash.set(&x.holderId, JsNum(round(was + take - cost)));
    s.streetLoans.as_mut().unwrap().get_mut(bbl).unwrap().balance = JsNum(x.balance.0 + take);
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

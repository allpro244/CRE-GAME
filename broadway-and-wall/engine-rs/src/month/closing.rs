// Whether a firm can close on a deed at a price (rivals.ts rivalCanClose,
// rivalsWhoCanClose): the loan a desk writes it (acquisitionLoan), the cheque
// and how it is raised (closingFinance), the loan's cost at the table
// (closingFee), and whether its mandate has a plan worth the price (hasPlanAt).
// Read only: the same test a bid list asks of every firm before anybody bids.

use crate::jsnum::{max, min};
use crate::state::types::*;
use crate::state::JsMap;
use super::maturities::Town;
use super::playerquote::StabView;
use super::tables as T;
use super::{dealview, firmplans, holding, mark, quote, rivaldebt, room, workout};

fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
fn is_land(rec: &ParcelRecord) -> bool { rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) }

/// rivals.ts acquisitionLoan(s, parcels, rec, price): the underwriting a desk writes a buyer's loan on, the
/// lesser of the price and the appraisal; `of` is the loan for one firm (its own leverage cap).
pub struct AcqLoan { pub uw: f64, pub noi: f64, pub stab: Option<StabView>, pub read: quote::Reading<'static>, klass: AssetClass, price: f64 }
impl AcqLoan {
    pub fn new(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, price: f64) -> AcqLoan {
        let read = super::balloon::read_bought(s, rec);
        let grade = read.condition.unwrap_or("standard");
        let appraised = super::planning::market_appraisal(s, p, rec, &rec.bbl, Some(grade));
        let uw = if appraised > 0.0 { min(price, appraised) } else { price };
        let noi = room::in_place_noi(s, rec, &rec.bbl, uw);
        let stab = dealview::stab_view_for(rec, &s.econ, grade, uw, None, super::appraise::ground_on(s, rec));
        AcqLoan { uw, noi, stab, read, klass: rec.class, price }
    }
    pub fn of(&self, s: &GameState, r: &Rival) -> f64 {
        let ask = rivaldebt::Ask { klass: Some(self.klass.as_str()), stab: self.stab, read: self.read, uses: Some(taken(s, self.price)), standing: true, ..Default::default() };
        room::purchase_loan(rivaldebt::most_lent(s, &r.id, self.uw, self.noi, min(1.0, room::borrows(s, r).on_new(self.uw)), ask, None).0)
    }
}

/// What a purchase takes, its loan's own costs aside.
pub fn taken(s: &GameState, price: f64) -> f64 { price + super::closingcost::paid(s, price) }
/// A building this big, or with this many leases, takes a buyer a second month to go through: more roofs, plant and leases to
/// read, and a letter to be had from each tenant. The cut is a judgement: contracts give 30 days on a small building and 60 on a
/// large one, and none was found that says where one becomes the other.
const BIG_DEAL_SF: f64 = 50_000.0;
const MANY_LEASES: usize = 5;
fn looks_over(s: &GameState, rec: &ParcelRecord) -> f64 {
    let leases = s.holdings.get(&rec.bbl).map_or(0, |h| h.tenants.len());
    if !is_land(rec) && (rec.bldgArea.0 >= BIG_DEAL_SF || leases > MANY_LEASES) { 2.0 } else { 1.0 }
}
/// HOW LONG A BUYER TAKES TO PAY (owner, 2026-12-31: "you might get an offer at $800k with a 1 month close, and a $1M offer with a
/// 3 month close"). From the day you say yes it looks the property over, a month for land or a small building and two for a large
/// one or many leases (30 to 60 days), then a month more for its lender where it borrows (about 30 days); a cash buyer has none.
/// One whose people are all on other deals that month closes the first month they are free, inside the three a deal keeps them.
pub fn closing_months(s: &mut GameState, p: &JsMap<ParcelRecord>, i: usize, rec: &ParcelRecord, price: f64) -> f64 {
    let months = looks_over(s, rec) + if AcqLoan::new(s, p, rec, price).of(s, &s.rivals[i]) > 0.0 { 1.0 } else { 0.0 };
    let free = |k: f64| room::deal_room_at(s, &s.rivals[i], Some(&rec.bbl), None, s.month.0 + k) > 0.0;
    let mut k = months;
    while k < T::DEAL_WORK_M && !free(k) { k += 1.0; }
    if free(k) { k } else { months }
}

/// The same for a private owner (privatebuyers.rs): the look over, and a month for the loan its lender would write.
pub fn owner_closing_months(s: &GameState, p: &JsMap<ParcelRecord>, who: &str, rec: &ParcelRecord, price: f64) -> f64 {
    let borrows = super::owners::holder_by_id(s, p, who).is_some_and(|h| room::purchase_loan(price * super::streetloans::buyer_advance(s, &h, false)) > 0.0);
    looks_over(s, rec) + if borrows { 1.0 } else { 0.0 }
}

/// rivals.ts closingCheque: the equity and the closing costs.
pub fn closing_cheque(s: &GameState, price: f64, debt: f64) -> f64 { price - debt + super::closingcost::paid(s, price) }

/// rivals.ts closingFinance's answer.
#[derive(Clone, Debug)]
pub struct Fin { pub debt: f64, pub equity: f64, pub reserve: f64, pub closing: f64, pub need: f64, pub call: f64, pub draw: f64, pub aum: f64 }

/// rivals.ts closingFinance: the cheque (equity, costs, the fee and the reserve kept back), and what a capital
/// call and the line raise toward it beyond the cash not already held for a signed closing.
pub fn closing_finance(s: &GameState, town: &Town, r: &Rival, price: f64, debt: f64, held: f64, fee: f64) -> Fin {
    town.read(s, |lp, recs, _| closing_finance_on(s, lp, recs, r, price, debt, held, fee))
}
/// closing_finance on a town being read.
#[allow(clippy::too_many_arguments)]
pub(super) fn closing_finance_on(s: &GameState, lp: &super::value::LandPx, recs: room::Recs, r: &Rival, price: f64, debt: f64, held: f64, fee: f64) -> Fin {
    let closing = super::closingcost::paid(s, price);
    let equity = price - debt;
    let reserve = room::reserve_of(s, lp, recs, r);
    let (aum, noi, land) = match (r.aum, r.markNoi, r.markLand) {
        (Some(a), Some(n), Some(l)) => (a.0, n.0, l.0),
        _ => { let m = mark::mark_rival(s, lp, recs, r); (m.aum, m.noi, m.land_v) }
    };
    let room_ = max(0.0, workout::line_room(s, r, aum, noi, land));
    let need = closing_cheque(s, price, debt) + fee + reserve;
    let free = r.cash.0 - held;
    let short = max(0.0, need - free);
    let call = room::call_for_short(s, r, short);
    Fin { debt, equity, reserve, closing, need, call, draw: max(0.0, min(room_, need - free - call)), aum }
}

/// rivals.ts closingFee: the acquisition loan's cost at the table (rivalDebt.ts originationCost).
pub fn closing_fee(s: &mut GameState, i: usize, rec: &ParcelRecord, price: f64, debt: f64) -> f64 {
    if !(debt > 0.0) { return 0.0; }
    let noi = room::in_place_noi(s, rec, &rec.bbl, price);
    let read = super::balloon::read_bought(s, rec);
    let stab = dealview::stab_view_for(rec, &s.econ, read.condition.unwrap_or("standard"), price, None, super::appraise::ground_on(s, rec));
    closing_fee_on(s, i, rec, price, debt, (noi, stab, read))
}
/// The income, the plan and the building as a lender has read them.
pub(super) type Known = (f64, Option<StabView>, quote::Reading<'static>);
/// closing_fee on what its lender has read already. A building of yours is read before it leaves your books: read again after, its
/// leases gone, the loan was the same and its fee four times as much.
pub(super) fn closing_fee_on(s: &mut GameState, i: usize, rec: &ParcelRecord, price: f64, debt: f64, (noi, stab, read): Known) -> f64 {
    if !(debt > 0.0) { return 0.0; }
    let klass = rec.class.as_str();
    rivaldebt::origination_cost(s, i, &rec.bbl, debt, price, noi, rivaldebt::Ask { klass: Some(klass), stab, read, uses: Some(taken(s, price)), ..Default::default() })
}

/// rivals.ts hasPlanAt: the firm's best plan for the deed, on the deal as offered, is worth at least `price`.
pub fn has_plan_at(s: &GameState, town: &Town, r: &Rival, rec: &ParcelRecord, price: f64) -> bool {
    let land = is_land(rec);
    let li = s.listings.iter().find(|l| l.bbl == rec.bbl);
    // (a building you sell is in the condition it is in, which is what its bid was made on: sales.rs with_buyer_view)
    let (cond, cond_idx) = match s.holdings.get(&rec.bbl).filter(|h| h.sale.is_some()) {
        Some(h) => (Some(h.condition.as_str()), h.condIdx.map(|v| v.0)),
        None => (li.and_then(|l| l.cond).map(|c| c.as_str()), li.and_then(|l| l.condIdx).map(|v| v.0)),
    };
    town.read(s, |lp, recs, lot_for| {
        let view = if land { None } else {
            dealview::deal_view(s, lp, rec, &rec.bbl, max(1.0, price), cond, cond_idx, false, false, false, false)
        };
        if !land && view.is_none() { return false; }
        let lot = lot_for(rec);
        let o = firmplans::PlanOpts { owner: false, held_m: None, end_m: None, exit_px: None, income: false };
        firmplans::limit_of(s, lp, recs, r, rec, view.as_ref(), &o, lot.as_ref()).map_or(0.0, |l| l.max) >= price
    })
}

/// Why a firm cannot close, the first thing that stops it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Block { Closed, WindingDown, Arrears, Owner, Full, Money, Price }
impl Block {
    /// The reason in the player's words, after "withdrew: ".
    pub fn words(self) -> &'static str {
        match self {
            Block::Closed => "it has gone out of business",
            Block::WindingDown => "it is winding down",
            Block::Arrears => "it is behind on its own debts",
            Block::Owner => "it already owns the building",
            Block::Full => "it has as many deals as its staff can handle",
            Block::Money => "it cannot raise the money",
            Block::Price => "it no longer thinks the building is worth its bid",
        }
    }
}
/// rivals.ts rivalCanClose: nothing stops it (`close_block`).
pub fn rival_can_close(s: &mut GameState, p: &JsMap<ParcelRecord>, i: usize, rec: &ParcelRecord, price: f64, bound: bool) -> bool {
    close_block(s, p, i, rec, price, bound).is_none()
}
/// What stops a firm closing at `price`: it must be alive and not in trouble, not the seller, a place in its team, the cheque in its
/// account or on its line, and (unless `bound` by a signed contract) a plan worth the price.
pub fn close_block(s: &mut GameState, p: &JsMap<ParcelRecord>, i: usize, rec: &ParcelRecord, price: f64, bound: bool) -> Option<Block> {
    {
        let r = &s.rivals[i];
        if r.failedM.is_some() { return Some(Block::Closed); }
        if r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { return Some(Block::Arrears); }
    }
    if owner_of(s, &rec.bbl) == Some(i) { return Some(Block::Owner); }
    if room::deal_room(s, &s.rivals[i], Some(&rec.bbl), None) <= 0.0 { return Some(if room::buys_no_more(s, &s.rivals[i]) { Block::WindingDown } else { Block::Full }); }
    let held = { let town = Town::new(s, p); town.read(s, |_, recs, _| room::contracted_equity(s, recs, &s.rivals[i], Some(&rec.bbl))) };
    let debt = AcqLoan::new(s, p, rec, price).of(s, &s.rivals[i]);
    let fee = if held > 0.0 { closing_fee(s, i, rec, price, debt) } else { 0.0 };
    let town = Town::new(s, p);
    let r = &s.rivals[i];
    let fin = closing_finance(s, &town, r, price, debt, held, fee);
    if r.cash.0 - held + fin.call + fin.draw < fin.need { return Some(Block::Money); }
    if bound || has_plan_at(s, &town, r, rec, price) { None } else { Some(Block::Price) }
}

/// close_block for a building of yours, with the lender's fee in the cheque as the sale itself has it (buying.rs rival_buys).
/// close_block leaves the fee out where the firm holds nothing for another closing, which spares a town of firms the asking,
/// so a buyer with just enough was let through here and then could not close.
pub fn sale_block(s: &mut GameState, p: &JsMap<ParcelRecord>, i: usize, rec: &ParcelRecord, price: f64, bound: bool) -> Option<Block> {
    if let Some(b) = close_block(s, p, i, rec, price, bound) { return Some(b); }
    let loan = AcqLoan::new(s, p, rec, price);
    let debt = loan.of(s, &s.rivals[i]);
    let fee = closing_fee_on(s, i, rec, price, debt, (loan.noi, loan.stab, loan.read));
    let town = Town::new(s, p);
    let held = town.read(s, |_, recs, _| room::contracted_equity(s, recs, &s.rivals[i], Some(&rec.bbl)));
    let fin = closing_finance(s, &town, &s.rivals[i], price, debt, held, fee);
    (s.rivals[i].cash.0 - held + fin.call + fin.draw < fin.need).then_some(Block::Money)
}

/// rivals.ts rivalsWhoCanClose: every living firm that could close on the deed at the price.
pub fn rivals_who_can_close(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, price: f64) -> Vec<usize> {
    let mut out = Vec::new();
    for i in 0..s.rivals.len() {
        if s.rivals[i].failedM.is_some() { continue; }
        if rival_can_close(s, p, i, rec, price, false) { out.push(i); }
    }
    out
}

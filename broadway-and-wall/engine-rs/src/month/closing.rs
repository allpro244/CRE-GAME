// Whether a firm can close on a deed at a price (rivals.ts rivalCanClose,
// rivalsWhoCanClose): the loan a desk writes it (acquisitionLoan), the cheque
// and how it is raised (closingFinance), the loan's cost at the table
// (closingFee), and whether its mandate has a plan worth the price (hasPlanAt).
// Read only: the same test a bid list asks of every firm before anybody bids.

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsMap;
use super::maturities::Town;
use super::tables as T;
use super::{dealview, firmplans, holding, mark, rivaldebt, room, workout};

fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
fn is_land(rec: &ParcelRecord) -> bool { rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) }

/// rivals.ts acquisitionLoan(s, parcels, rec, price): the underwriting a desk writes a buyer's loan on, the
/// lesser of the price and the appraisal; `of` is the loan for one firm (its own leverage cap).
pub struct AcqLoan { pub uw: f64, pub noi: f64, pub stab: Option<f64> }
impl AcqLoan {
    pub fn new(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, price: f64) -> AcqLoan {
        let grade = holding::initial_condition(rec);
        let appraised = super::planning::market_appraisal(s, p, rec, &rec.bbl, Some(grade));
        let uw = if appraised > 0.0 { min(price, appraised) } else { price };
        let noi = room::in_place_noi(s, rec, &rec.bbl, uw);
        let stab = dealview::stab_view_for(rec, &s.econ, grade, uw, None);
        AcqLoan { uw, noi, stab }
    }
    pub fn of(&self, s: &GameState, r: &Rival) -> f64 {
        min(self.uw, dealview::street_refi_proceeds(s, self.uw, self.noi, room::deal_ltv_cap(s, r), self.stab, None).principal)
    }
}

/// rivals.ts closingCheque: the equity and the closing costs.
pub fn closing_cheque(price: f64, debt: f64) -> f64 { price - debt + round(price * T::BUY_CLOSING) }

/// rivals.ts closingFinance's answer.
#[derive(Clone, Debug)]
pub struct Fin { pub debt: f64, pub equity: f64, pub reserve: f64, pub closing: f64, pub need: f64, pub call: f64, pub draw: f64, pub aum: f64 }

/// rivals.ts closingFinance: the cheque (equity, costs, the fee and the reserve kept back), and what a capital
/// call and the line raise toward it beyond the cash not already held for a signed closing.
pub fn closing_finance(s: &GameState, town: &Town, r: &Rival, price: f64, debt: f64, held: f64, fee: f64) -> Fin {
    let closing = round(price * T::BUY_CLOSING);
    let equity = price - debt;
    let (reserve, aum, noi, land) = town.read(s, |lp, recs, _| {
        let reserve = room::reserve_of(s, lp, recs, r);
        let (aum, noi, land) = match (r.aum, r.markNoi, r.markLand) {
            (Some(a), Some(n), Some(l)) => (a.0, n.0, l.0),
            _ => { let m = mark::mark_rival(s, lp, recs, r); (m.aum, m.noi, m.land_v) }
        };
        (reserve, aum, noi, land)
    });
    let room_ = max(0.0, workout::line_room(s, r, aum, noi, land));
    let need = closing_cheque(price, debt) + fee + reserve;
    let free = r.cash.0 - held;
    let short = max(0.0, need - free);
    let call = room::call_for_short(s, r, short);
    Fin { debt, equity, reserve, closing, need, call, draw: max(0.0, min(room_, need - free - call)), aum }
}

/// rivals.ts closingFee: the acquisition loan's cost at the table (rivalDebt.ts originationCost).
pub fn closing_fee(s: &GameState, r: &Rival, rec: &ParcelRecord, price: f64, debt: f64) -> f64 {
    if !(debt > 0.0) { return 0.0; }
    let cond = holding::initial_condition(rec);
    let noi = room::in_place_noi(s, rec, &rec.bbl, price);
    let stab = dealview::stab_view_for(rec, &s.econ, cond, price, None);
    let klass = rec.class.as_str();
    rivaldebt::origination_cost(s, r, &rec.bbl, debt, price, noi, rivaldebt::Ask { klass: Some(klass), stab, condition: Some(cond), opening: false, record: false })
}

/// What a purchase at `price` takes out of the buyer's own purse, `a` of it lent and `cap` at most: the price and its
/// costs, less the loan, with what the closing pays the desk for it.
pub fn purse_need(s: &GameState, r: &Rival, rec: &ParcelRecord, a: f64, cap: f64, price: f64) -> f64 {
    let loan = min(a * price, cap);
    closing_fee(s, r, rec, price, loan) + if a * price <= cap { price * max(0.05, 1.0 + T::BUY_CLOSING - a) } else { price * (1.0 + T::BUY_CLOSING) - cap }
}

/// The most a purse of `avail` buys on the same terms: the price whose purse_need is `avail`. The fee follows the loan
/// and the loan the price, so the fee is asked at a price and the price struck again on what the loan nets of it.
pub fn purse_price(s: &GameState, r: &Rival, rec: &ParcelRecord, a: f64, cap: f64, avail: f64) -> f64 {
    if !(avail > 0.0) { return 0.0; }
    let mut share = 0.0;
    loop {
        let p1 = avail / max(0.05, 1.0 + T::BUY_CLOSING - a * (1.0 - share));
        let price = if a * p1 <= cap { p1 } else { (avail + cap * (1.0 - share)) / (1.0 + T::BUY_CLOSING) };
        let loan = min(a * price, cap);
        let fee = closing_fee(s, r, rec, price, loan);
        // to the dollar the fee is charged in; more than that over is a dearer desk writing the smaller loan
        if !(fee > share * loan + 1.0) { return price; }
        share = fee / loan;
    }
}

/// rivals.ts hasPlanAt: the firm's best plan for the deed, on the deal as offered, is worth at least `price`.
pub fn has_plan_at(s: &GameState, town: &Town, r: &Rival, rec: &ParcelRecord, price: f64) -> bool {
    let land = is_land(rec);
    let li = s.listings.iter().find(|l| l.bbl == rec.bbl);
    town.read(s, |lp, recs, lot_for| {
        let view = if land { None } else {
            dealview::deal_view(s, lp, rec, &rec.bbl, max(1.0, price), li.and_then(|l| l.cond).map(|c| c.as_str()), li.and_then(|l| l.condIdx).map(|v| v.0), false, false, false, false)
        };
        if !land && view.is_none() { return false; }
        let lot = lot_for(rec);
        let o = firmplans::PlanOpts { owner: false, held_m: None, end_m: None, exit_px: None, income: false };
        firmplans::firm_limit(s, lp, recs, r, rec, view.as_ref(), &o, lot.as_ref()).map_or(0.0, |l| l.max) >= price
    })
}

/// rivals.ts rivalCanClose: alive and not in trouble, not the seller, a place in its team, the cheque in its
/// account or on its line, and (unless `bound` by a signed contract) a plan worth the price.
pub fn rival_can_close(s: &mut GameState, p: &JsMap<ParcelRecord>, i: usize, rec: &ParcelRecord, price: f64, bound: bool) -> bool {
    {
        let r = &s.rivals[i];
        if r.failedM.is_some() || r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { return false; }
    }
    if owner_of(s, &rec.bbl) == Some(i) { return false; }
    if room::deal_room(s, &s.rivals[i], Some(&rec.bbl), None) <= 0.0 { return false; }
    let held = { let town = Town::new(s, p); town.read(s, |_, recs, _| room::contracted_equity(s, recs, &s.rivals[i], Some(&rec.bbl))) };
    let debt = AcqLoan::new(s, p, rec, price).of(s, &s.rivals[i]);
    let town = Town::new(s, p);
    let r = &s.rivals[i];
    let fee = closing_fee(s, r, rec, price, debt);
    let fin = closing_finance(s, &town, r, price, debt, held, fee);
    if r.cash.0 - held + fin.call + fin.draw < fin.need { return false; }
    bound || has_plan_at(s, &town, r, rec, price)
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

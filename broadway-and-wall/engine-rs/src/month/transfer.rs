//! A DEED CHANGES HANDS (RUST_PORT_PLAN.md phase 3, item 6): rivals.ts
//! `transferDeed` (one deed, one owner), `firmSells` (a firm's sale settled:
//! the gains tax, the loan and the line retired, the deal investors' take,
//! the ledger closed onto the record), `noteDeal`, `takeJv`, rivalLedger.ts
//! `moveRivalLedger`, streetLoans.ts `noteRegisterBuy` and `ownerSells`, and
//! devTeam.ts `sizeDevTeam`.

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::maturities::Town;
use super::tables as T;
use super::{firmops, rivaldebt, room, seller, workout};

/// rivals.ts takeJv: the deal investors' interest in a deed, removed.
pub fn take_jv(r: &mut Rival, bbl: &str) -> Option<RivalJvsEntry> { r.jvs.as_mut().and_then(|j| j.remove(bbl)) }

/// rivals.ts dealLog: the firm's deal log, or one read off the deeds it holds.
fn deal_log(r: &Rival) -> Vec<RivalDealsItem> {
    if let Some(d) = &r.deals { return d.clone(); }
    r.heldSince.as_ref().map_or_else(Vec::new, |h| h.0.iter().map(|(b, m)| RivalDealsItem { m: *m, to: JsNum(m.0 + T::DEAL_WORK_M), bbl: b.clone() }).collect())
}
/// rivals.ts noteDeal: a deal on the log, once.
pub fn note_deal(r: &mut Rival, bbl: &str, month: f64) {
    let mut log: Vec<RivalDealsItem> = deal_log(r).into_iter().filter(|d| (month - d.m.0 < 12.0 || month < d.to.0) && !(d.bbl == bbl && d.m.0 == month)).collect();
    log.push(RivalDealsItem { m: JsNum(month), to: JsNum(month + T::DEAL_WORK_M), bbl: bbl.to_string() });
    r.deals = Some(log);
}

/// rivals.ts gainsTax: the tax charged at the closing, the deed's basis share retired.
fn gains_tax(s: &mut GameState, town: &Town, i: usize, bbl: &str, rec: Option<&ParcelRecord>, price: f64) -> f64 {
    let tax = town.read(s, |lp, _, _| seller::gains_tax_on(s, lp, &s.rivals[i], bbl, rec, price));
    let tax = round(tax * super::dealcash::tax_part(s, &s.rivals[i], bbl));
    let played = room::played(s);
    let r = &mut s.rivals[i];
    seller::drop_cost(r, bbl, played);
    r.taxPaid = Some(JsNum(r.taxPaid.map_or(0.0, |v| v.0) + tax));
    tax
}

/// devTeam.ts sizeDevTeam(s, null, r): the development team stored (or dropped for a firm that does not build).
pub fn size_dev_team(s: &mut GameState, i: usize) { size_dev_team_with(s, i, None) }
/// devTeam.ts sizeDevTeam(s, parcels, r): as size_dev_team, the firm's money read with the parcel table where given.
pub fn size_dev_team_with(s: &mut GameState, i: usize, town: Option<&Town>) {
    match room::dev_team_sized_with(s, &s.rivals[i], town) {
        None => s.rivals[i].devTeam = None,
        Some(t) => s.rivals[i].devTeam = Some(RivalDevTeam { P: JsNum(t.p), slots: JsNum(t.slots), L: JsNum(t.l), D: JsNum(round(t.d * 10.0) / 10.0),
            E: JsNum(if t.e.is_finite() { round(t.e) } else { 0.0 }), sizedM: s.month }),
    }
}

/// firmops.rs forget_deed on the state's own firm, in place: beside the firm it is handed, it touches only the deeds' conditions.
fn forget(s: &mut GameState, i: usize, bbl: &str) {
    let mut firms = std::mem::take(&mut s.rivals);
    firmops::forget_deed(Some(s), &mut firms[i], bbl);
    s.rivals = firms;
}

/// rivals.ts firmSells: the sale settled on the seller's books; returns what it netted (after the deal investors).
/// `outside`: the buyer is off the street's books ("x:…"), so the register hears of the purchase.
pub fn firm_sells(s: &mut GameState, town: &Town, i: usize, bbl: &str, price: f64, outside: bool, rec: Option<&ParcelRecord>, memo: &mut super::firmend::StreetMemo) -> f64 {
    let tax = gains_tax(s, town, i, bbl, rec, price);
    let own_build = s.rivals[i].deliveredM.as_ref().is_some_and(|d| d.get(bbl).is_some());
    let led = firmops::take_rival_ledger(&mut s.rivals[i], bbl);
    let bought_m = s.rivals[i].heldSince.as_ref().and_then(|h| h.get(bbl)).map(|v| v.0);
    let id = s.rivals[i].id.clone();
    let row_debt = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.obligorId == id).map_or(0.0, |x| max(0.0, x.balance.0));
    let played = room::played(s);
    let costs = super::firmplans::street_sale_cost(price, s);
    let early = rivaldebt::exit_penalty(s, &s.rivals[i], bbl);
    let theirs = if played { super::dealcash::of_sale(s, &s.rivals[i], bbl, price, costs, early) } else { 0.0 };
    s.rivals[i].bbls.retain(|b| b != bbl);
    super::privatecredit::withdraw_asks(s);
    let jv = take_jv(&mut s.rivals[i], bbl);
    forget(s, i, bbl);
    let relief = rivaldebt::settle_sale(s, i, bbl, price, tax + costs + early + theirs);
    // (paid out of the sale as far as it goes, as a private owner's is)
    let penalty = min(early, max(0.0, price - relief - tax - costs));
    let net = price - relief - tax - costs - penalty;
    let partners_out = if played { theirs } else { seller::jv_lp_take(jv.as_ref(), net, s.month.0) };
    s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + (net - partners_out));
    if outside { s.registerBuys.get_or_insert_with(JsMap::new).set(bbl, GameStateRegisterBuysEntry { px: JsNum(max(0.0, round(price))), from: format!("rival:{id}") }); }
    // (a flow of nothing is not noted: most sales have no deal investors to pay)
    if -partners_out != 0.0 { workout::note_flow_at(s, i, -partners_out, false); }
    let mut led = led;
    if let Some(l) = led.as_mut() {
        firmops::tag_ledger(l, s.month.0, "sold", price - costs - penalty);
        if row_debt > 0.0 { firmops::tag_ledger(l, s.month.0, "borrowed", -row_debt); }
    }
    let month = s.month.0;
    let deed = firmops::close_rival_ledger(led, bought_m);
    firmops::note_realised(month, &mut s.rivals[i], jv.as_ref(), price, partners_out, false, deed);
    super::payout::settle_empty_book(s, i, true);
    if s.rivals[i].failedM.is_some() { super::deadfirm::settle_estate(s, i, memo); }
    else if own_build { size_dev_team(s, i); }
    net - partners_out
}

/// rivals.ts transferDeed: strip the deed from whoever has it (paying them where there is a price), then record it on `to`.
pub fn transfer_deed(s: &mut GameState, town: &Town, bbl: &str, to: usize, price: f64, deal: bool, rec: Option<&ParcelRecord>, memo: &mut super::firmend::StreetMemo) {
    let mut since: Option<f64> = None;
    // (a deed on no firm's list, as after its seller's sale, has nobody to be taken from)
    let from = if crate::state::firm_of(&s.rivals, bbl).is_some() { s.rivals.len() } else { 0 };
    for k in 0..from {
        if k == to || !s.rivals[k].bbls.iter().any(|b| b == bbl) { continue; }
        if !deal && price <= 0.0 && since.is_none() { since = Some(s.rivals[k].heldSince.as_ref().and_then(|h| h.get(bbl)).map_or(s.rivals[k].bornM.0, |v| v.0)); }
        if price > 0.0 { firm_sells(s, town, k, bbl, price, false, rec, memo); continue; }
        if !deal {
            if let Some(l) = firmops::take_rival_ledger(&mut s.rivals[k], bbl) { s.rivals[to].deedCf.get_or_insert_with(JsMap::new).set(bbl, l); }
            if s.rivals[k].costOf.as_ref().is_some_and(|m| m.get(bbl).is_some()) { let c = seller::drop_cost(&mut s.rivals[k], bbl, true); seller::add_cost(&mut s.rivals[to], bbl, c, true); }
        }
        s.rivals[k].bbls.retain(|b| b != bbl);
        let jv = take_jv(&mut s.rivals[k], bbl);
        forget(s, k, bbl);
        if !deal { super::dealcash::carry(s, to, bbl, jv); }
        rivaldebt::settle_sale(s, k, bbl, 0.0, 0.0);
    }
    let month = s.month.0;
    let r = &mut s.rivals[to];
    let arrived = !r.bbls.iter().any(|b| b == bbl);
    if arrived { r.bbls.push(bbl.to_string()); }
    if !deal && r.deals.is_none() { r.deals = Some(deal_log(r)); }
    r.heldSince.get_or_insert_with(JsMap::new).set(bbl, JsNum(since.unwrap_or(month)));
    if arrived && deal { note_deal(r, bbl, month); }
    // land bought from someone other than the job's sponsor: the old job's loan has nothing left to take
    let new_id = s.rivals[to].id.clone();
    if super::orphans::stalled_sponsor(s, bbl).is_some_and(|id| id != new_id) { super::orphans::release_frame(s, bbl, 0.0); }
}

/// Whether a deed outside the firms' books has somebody to pay for it: its private owner, or the lender that took it back.
pub fn has_seller(s: &GameState, bbl: &str) -> bool {
    s.streetDeedHolder.as_ref().is_some_and(|h| h.get(bbl).is_some()) || super::owners::kept_by(s, bbl).is_some()
        || s.listings.iter().any(|l| l.bbl == bbl && l.receiverFor.is_some())
}
/// streetLoans.ts ownerSells: a register deed sold; its holder closes (paid, its note retired); returns who was paid.
pub fn owner_sells(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, price: f64) -> String {
    let id = s.streetDeedHolder.as_ref().and_then(|h| h.get(bbl)).cloned();
    let pending = s.registerBuys.as_mut().and_then(|r| r.remove(bbl)).is_some();
    let id = if let Some(id) = id { id } else {
        // a lot its lender took back is the lender's to sell: its books settle on the price and its listing is done
        if let Some(k) = s.listings.iter().position(|l| l.bbl == bbl && l.receiverFor.is_some()) {
            let li = s.listings.remove(k);
            super::tapetalk::settle_reo(s, &li, price);
            return "x:receiver".into();
        }
        if pending { return "x:market".into(); }
        match super::owners::kept_by(s, bbl) { Some(h) => h.id.clone(), None => return "x:owner".into() }
    };
    s.holderCash.get_or_insert_with(JsMap::new);
    // (streetloans.rs owner_closes in its two halves: the land is priced on the state's own econ, let go before the writes)
    let tax = {
        let m = super::land::market_kept(&s.econ);
        let lp = super::value::LandPx::new(&s.econ, m.as_deref());
        super::streetloans::owner_tax(s, p, &mut super::lots::TownSnap::new(s, p), &lp, &id, bbl, price)
    };
    let x = s.streetLoans.as_ref().and_then(|l| l.get(bbl)).cloned();
    super::streetloans::owner_paid(s, &id, x, bbl, price, tax, p.get(bbl).map(|r| r.district.as_str()));
    format!("holder:{id}")
}

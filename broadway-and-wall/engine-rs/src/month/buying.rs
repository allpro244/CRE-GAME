// A firm buys a deed (rivals.ts rivalBuys): the named buyer (or, for a
// stalled frame, the firm whose bid for the job clears the price by the
// most), its equity, the call, the line and the acquisition loan, the seller
// paid, the deed conveyed in the condition it was sold in, the comp
// recorded. And the pieces it reads: conveyedCondIdx, takeConveyedCond,
// noteUnderwriting, streetLoanCost, adjoinsOwnDirt, ltvCeiling, sellerKey.

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::closing::{closing_fee, closing_finance, closing_finance_on, has_plan_at, AcqLoan, Fin};
use super::maturities::Town;
use super::tables as T;
use super::{comps, firmops, firmplans, holding, mark, mind, rent, rivaldebt, room, transfer, workout};

fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
fn is_land(rec: &ParcelRecord) -> bool { rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) }
fn rk(r: &Rival) -> String { format!("rival:{}", r.id) }
fn exiting(r: &Rival) -> bool { r.homeBy.is_some() || r.sellByM.is_some() }
fn stressed(r: &Rival) -> bool { r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }

/// rivals.ts ltvCeiling: the most the firm's mandate lets it owe on its book.
fn ltv_ceiling(s: &GameState, r: &Rival) -> f64 { mind::mind_of(s, r).ltvMax.0 }
/// rivals.ts buildsAtAll.
pub fn builds_at_all(s: &GameState, r: &Rival) -> bool { mind::mind_of(s, r).build != BuildMode::None }

/// rivals.ts adjoinsOwnDirt: the lot touches a lot of the firm's own dirt (the adjacency table, merged lots by their root).
pub fn adjoins_own_dirt(s: &GameState, recs: room::Recs, r: &Rival, bbl: &str) -> bool {
    let Some(ns) = crate::state::ADJACENCY.with(|a| a.borrow().as_ref().map(|t| t.get(bbl).cloned().unwrap_or_default())) else { return false };
    for n in ns {
        let root = s.merged.as_ref().and_then(|m| m.get(&n)).cloned().unwrap_or(n);
        if root == bbl || !r.bbls.iter().any(|b| *b == root) { continue; }
        if recs(&root).is_some_and(|rc| rc.class == AssetClass::Land) { return true; }
    }
    false
}

/// rivalDebt.ts streetLoanCost: a row's points and cap on what was borrowed.
pub fn street_loan_cost(row: &CityLoan, borrowed: f64) -> f64 { rivaldebt::product_cost(row.product.as_deref(), borrowed, 0.0) }

/// dealReview.ts noteUnderwriting: the first year's income a buyer underwrote, for its look-back.
pub fn note_underwriting(l: Option<&mut DeedLedger>, month: f64, k: &str, noi1: f64) {
    let Some(l) = l else { return };
    if !(noi1 > 0.0) { return; }
    let Some(ki) = super::appr::BUILT_CLASSES.iter().position(|c| *c == k) else { return };
    l.uw = Some((JsNum(month), JsNum(round(noi1)), JsNum(ki as f64)));
}

/// rivals.ts conveyedCondIdx: the condition a building is sold in (its offering, its owner's record, yours, the street's).
pub fn conveyed_cond_idx(s: &GameState, rec: &ParcelRecord) -> f64 {
    let d = holding::disclosure_for(s, &rec.bbl);
    if let Some(q) = d.as_ref().and_then(|d| d.cond_idx) { return q; }
    if let Some(i) = owner_of(s, &rec.bbl) { if s.rivals[i].failedM.is_none() { return mark::deed_cond_idx(s, &s.rivals[i], rec); } }
    if let Some(h) = s.holdings.get(&rec.bbl) {
        // (a replacement you have paid for goes with the deed: the buyer priced it as done, dealview::deal_view_own)
        if let (Some(job), Some(p)) = (&h.program, &h.parts) { return super::parts::parts_mean(&super::dealview::with_program(rec, super::parts::of(p), &job.id, s.month.0)); }
        if let Some(q) = h.condIdx { return q.0; }
    }
    holding::cond_idx_for_grade(s, rec, d.as_ref().and_then(|d| d.cond))
}

/// rivals.ts takeConveyedCond: the buyer's record of the building, in the condition it was sold in, held to its ceiling.
pub fn take_conveyed_cond(s: &mut GameState, i: usize, rec: &ParcelRecord, q0: Option<f64>) {
    let Some(q0) = q0 else { return };
    if is_land(rec) { return; }
    let q = max(0.20, min(rent::cond_ceiling(rec, s.month.0), q0));
    let g = holding::cond_grade(q);
    let month = s.month;
    let r = &mut s.rivals[i];
    let c0 = r.condIdx.map_or(0.72, |v| v.0);
    r.cond.get_or_insert_with(JsMap::new).set(&rec.bbl, RivalCondEntry {
        grade: Condition::from_js(g).unwrap(), m: month, q: JsNum(q), c0: JsNum(c0),
    });
}

/// rivals.ts sellerKey: who a sale pays (a firm, you, a receiver, or the deed's owner off the books).
pub fn seller_key(s: &GameState, bbl: &str, seller: Option<usize>) -> String {
    if let Some(i) = seller { return rk(&s.rivals[i]); }
    if s.holdings.get(bbl).is_some() { return "player".into(); }
    if s.listings.iter().any(|l| l.bbl == bbl && l.receiverFor.is_some()) { return "x:receiver".into(); }
    "x:owner".into()
}

fn class_noun(k: &str) -> &str { match k { "office" => "office", "multifamily" => "apartments", "retail" => "retail", "industrial" => "industrial", "land" => "a site", _ => k } }

/// rivals.ts rivalBuys: `prefer` buys the deed at `price` if it can close (None if not); with no one preferred, a
/// stalled frame goes to the firm whose bid for the job clears the price by the most. Returns the buyer.
#[allow(clippy::too_many_arguments)]
pub fn rival_buys(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, price: f64, prefer: Option<usize>, seller_name: Option<&str>,
    off_market: bool, payee: Option<&str>, signed: bool, memo: &mut super::firmend::StreetMemo) -> Option<usize> {
    rival_buys_on(s, p, rec, price, prefer, seller_name, off_market, payee, signed, memo, None)
}
/// rival_buys with the underwriting its lender has done already (`sized`), where the building can no longer be read as it was sold.
#[allow(clippy::too_many_arguments)]
pub fn rival_buys_on(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, price: f64, prefer: Option<usize>, seller_name: Option<&str>,
    off_market: bool, payee: Option<&str>, signed: bool, memo: &mut super::firmend::StreetMemo, sized: Option<AcqLoan>) -> Option<usize> {
    let bbl = rec.bbl.clone();
    let seller = owner_of(s, &bbl);
    let concede_key = comps::seller_key_of(s, p, &bbl);
    let known = sized.as_ref().map(|l| (l.noi, l.stab));
    let loan = sized.unwrap_or_else(|| AcqLoan::new(s, p, rec, price));
    let closing = round(price * T::BUY_CLOSING);
    if prefer.is_some_and(|pi| Some(pi) == seller || stressed(&s.rivals[pi])) { return None; }
    // one town for every read down to the sale: nothing is written before it (closing_fee asks the desks, no record kept)
    let town = Town::new(s, p);
    let draw_for = |s: &mut GameState, town: &Town, i: usize, held: f64, with_fee: bool| -> Fin {
        let debt = loan.of(s, &s.rivals[i]);
        let fee = match known { _ if !with_fee => 0.0, Some((noi, stab)) => super::closing::closing_fee_on(s, i, rec, price, debt, noi, stab), None => closing_fee(s, i, rec, price, debt) };
        closing_finance(s, town, &s.rivals[i], price, debt, held, fee)
    };
    let held_of = |s: &GameState, i: usize, except: Option<&str>| town.read(s, |_, recs, _| room::contracted_equity(s, recs, &s.rivals[i], except));
    if let Some(pi) = prefer {
        if !signed && s.rivals[pi].builderProf.is_none() && !has_plan_at(s, &town, &s.rivals[pi], rec, price) { return None; }
        if !signed && room::deal_room(s, &s.rivals[pi], Some(&bbl), None) <= 0.0 { return None; }
        let held = held_of(s, pi, Some(&bbl));
        let fin0 = draw_for(s, &town, pi, held, true);
        if s.rivals[pi].cash.0 - held + fin0.call + fin0.draw < fin0.need { return None; }
    }
    let mut candidates: Vec<usize> = Vec::new();
    // with no one preferred, each candidate's cheque: it stands to the choice of the buyer, nothing is written before it
    let mut fins: Vec<Fin> = Vec::new();
    if let Some(pi) = prefer { candidates.push(pi); } else {
        let able = |s: &GameState, r: &Rival, held: f64, fin: &Fin| {
            if r.cash.0 - held + fin.call + fin.draw < fin.need { return false; }
            let aum_after = fin.aum + price;
            let debt_after = r.debt.0 + fin.debt + fin.draw;
            if aum_after > 0.0 && debt_after / aum_after > ltv_ceiling(s, r) { return false; }
            !(fin.debt + fin.draw > 0.0 && fin.aum > 0.0 && r.debt.0 / fin.aum > ltv_ceiling(s, r))
        };
        // every firm is asked the same of the state as it stands: shared out over the cores. One with money held for a
        // signed closing asks the desks its loan's cost too (closing_fee takes the state whole): here, after.
        let _books = room::room_memo_scope();
        let st: &GameState = s;
        let asked: Vec<Option<(f64, Option<Fin>)>> = town.read(st, |lp, recs, _| super::lanes::read(st, lp, recs, st.rivals.len(), 8, |lp, recs, i| {
            let (s, r) = (st, &st.rivals[i]);
            if r.failedM.is_some() || Some(i) == seller || exiting(r) { return None; }
            let bx = &mind::mind_of(s, r).r#box;
            let out_of_box = if is_land(rec) { matches!(bx.land, BoxLand::Never) } else {
                match &bx.classes { crate::state::Nullable::Val(c) => !c.iter().any(|x| x.as_str() == rec.class.as_str()), _ => false }
            };
            if out_of_box { return None; }
            if room::deal_room(s, r, Some(&bbl), None) <= 0.0 { return None; }
            let at = if rec.class == AssetClass::Land { price / T::LAND_SHARE_TYPICAL } else { price };
            if room::ticket_over(s, lp, recs, r, at) && !(rec.class == AssetClass::Land && builds_at_all(s, r) && adjoins_own_dirt(s, recs, r, &bbl)) { return None; }
            let held = room::contracted_equity(s, recs, r, None);
            if held > 0.0 { return Some((held, None)); }
            let fin = closing_finance_on(s, lp, recs, r, price, loan.of(s, r), held, 0.0);
            if able(s, r, held, &fin) { Some((held, Some(fin))) } else { None }
        }));
        for (i, x) in asked.into_iter().enumerate() {
            let Some((held, fin)) = x else { continue };
            let fin = match fin { Some(f) => f, None => {
                let f = draw_for(s, &town, i, held, true);
                if !able(s, &s.rivals[i], held, &f) { continue; }
                f
            } };
            candidates.push(i);
            fins.push(fin);
        }
    }
    if candidates.is_empty() { return None; }
    let li_at = s.listings.iter().find(|l| l.bbl == bbl);
    let is_distress = li_at.is_some_and(|l| l.distress == Some(true));
    let (li_cond, li_cond_idx) = (li_at.and_then(|l| l.cond).map(|c| c.as_str()), li_at.and_then(|l| l.condIdx).map(|v| v.0));
    let going_in_noi = known.map_or_else(|| room::in_place_noi(s, rec, &bbl, price), |k| k.0);
    let mut best = prefer;
    if prefer.is_none() {
        let Some(job) = s.cityJobs.as_deref().unwrap_or(&[]).iter().find(|j| j.bbl == bbl).cloned() else { return None };
        let mut top = f64::NEG_INFINITY;
        let _books = room::room_memo_scope();
        let (st, mk): (&GameState, _) = (s, town.m.as_deref());
        // (NaN: the cheque is past what the firm can deploy)
        let surpluses = town.read(st, |lp, recs, _| super::lanes::read(st, lp, recs, candidates.len(), 4, |lp, recs, k| {
            let (r, fin) = (&st.rivals[candidates[k]], &fins[k]);
            // rivals.ts frameBid (dev/city's orphans.rs)
            let surplus = (match mk { Some(mk) => super::orphans::frame_bid(st, r, &job, rec, mk), None => 0.0 }) - price;
            // positionOf's deployable, read where the bid clears the price; the restart's equity too: a frame bought with
            // the last of the money stands, and what it borrowed on the lot is paid off when the works are lent on
            if surplus >= 0.0 && fin.equity + fin.closing + fin.debt + super::orphans::restart_equity(&job) > min(super::fundlimits::firm_job_room(st, r), room::deployable(st, lp, recs, r)) { return f64::NAN; }
            surplus
        }));
        for (&ci, surplus) in candidates.iter().zip(surpluses) {
            debug_assert_eq!(room::deployable(s, &super::value::LandPx::new(&s.econ, mk), &|b: &str| town.rec(s, b), &s.rivals[ci]).to_bits(), super::position::position_of(s, Some(&town), &s.rivals[ci]).deployable.to_bits());
            if !(surplus >= 0.0) { continue; }
            if surplus > top || (surplus == top && best.is_some_and(|b| s.rivals[ci].id < s.rivals[b].id)) { top = surplus; best = Some(ci); }
        }
    }
    let Some(bi) = best.take() else { return None };
    let built = !is_land(rec);
    let uw_noi1 = if built {
        let (cond, cond_idx) = (li_cond, li_cond_idx);
        let lp = super::value::LandPx::new(&s.econ, town.m.as_deref());
        firmplans::underwritten_noi1(s, &lp, &s.rivals[bi], rec, &bbl, price, cond, cond_idx)
    } else { 0.0 };
    let q0 = if built { Some(conveyed_cond_idx(s, rec)) } else { None };
    {
        let month = s.month.0;
        let won = &mut s.rivals[bi];
        won.buysM = Some(match &won.buysM { Some(b) if b.m.0 == month => RivalBuysM { m: JsNum(month), n: JsNum(b.n.0 + 1.0) }, _ => RivalBuysM { m: JsNum(month), n: JsNum(1.0) } });
        let yr = (month / 12.0).floor();
        if won.buysM.as_ref().unwrap().n.0 == 3.0 && won.spreeY.map_or(-1.0, |v| v.0) != yr {
            won.spreeY = Some(JsNum(yr));
            let ci_now = s.econ.creditIdx.0;
            let what = if is_land(rec) { "lots".to_string() } else if rec.class == AssetClass::Multifamily { "apartment building".to_string() } else { format!("{} building", rec.class.as_str()) };
            let dn = rec.districtName.as_deref().filter(|d| !d.is_empty());
            let name = s.rivals[bi].name.clone();
            let text = if ci_now < 0.92 {
                format!("{name} bought three buildings this month in a tight credit market{}.", dn.map_or(String::new(), |d| format!(", the latest in {d}")))
            } else if is_distress {
                format!("{name} bought three buildings this month, the latest from a distressed seller.")
            } else {
                format!("{name} closed three deals this month. Latest: {}{}.", if what == "lots" { "one lot".to_string() } else { format!("one {what}") }, dn.map_or(String::new(), |d| format!(" in {d}")))
            };
            s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text: text.trim().to_string(), bbl: None, why: None, lease: None });
        }
    }
    let payee_key = payee.map(String::from).unwrap_or_else(|| seller_key(s, &bbl, seller));
    if payee_key == "x:owner" { transfer::owner_sells(s, p, &bbl, price); }
    if let Some(si) = seller {
        let town = Town::new(s, p);
        transfer::firm_sells(s, &town, si, &bbl, price, false, Some(rec), memo);
    }
    let sold = Town::new(s, p);
    let fin = draw_for(s, &sold, bi, 0.0, true);
    if fin.call > 0.0 { workout::call_capital(s, bi, fin.call); }
    let month = s.month.0;
    {
        let r = &mut s.rivals[bi];
        r.cash = JsNum(r.cash.0 - (fin.equity + closing));
        firmops::tag_rival_deed(month, r, "bought", fin.equity + closing, Some(&bbl));
        if built { note_underwriting(r.deedCf.as_mut().and_then(|m| m.get_mut(&bbl)), month, rec.class.as_str(), uw_noi1); }
        super::cityjobs::note_deployed(r, fin.equity + closing);
    }
    if fin.debt > 0.0 {
        let cond = holding::initial_condition(rec);
        let stab = known.map_or_else(|| super::dealview::stab_view_for(rec, &s.econ, cond, price, None, super::appraise::ground_on(s, rec)), |k| k.1);
        let lent = rivaldebt::originate_row(s, bi, &bbl, fin.debt, price, going_in_noi, rivaldebt::Ask { klass: Some(rec.class.as_str()), stab, condition: Some(cond), ..Default::default() }, false);
        // (a lender that writes less than the firm counted on leaves the firm to find the rest)
        let short = fin.debt - lent;
        if short > 0.0 {
            let r = &mut s.rivals[bi];
            r.cash = JsNum(r.cash.0 - short);
            firmops::tag_rival_deed(month, r, "bought", short, Some(&bbl));
        }
        if lent > 0.0 {
            let row = s.cityLoans.as_ref().unwrap().get(&bbl).unwrap().clone();
            let cost = street_loan_cost(&row, lent);
            let r = &mut s.rivals[bi];
            r.cash = JsNum(r.cash.0 - cost);
            firmops::tag_rival_deed(month, r, "bought", cost, Some(&bbl));
        }
    }
    // (the line is drawn after the mortgage is signed: the bank behind it may be the mortgage's lender too)
    if fin.draw > 0.0 { rivaldebt::draw_line(s, bi, fin.draw); }
    if fin.debt > 0.0 {
        if s.rivals[bi].cash.0 < 0.0 { let top = super::cityjobs::line_draw_for(s, bi, 0.0); if top > 0.0 { rivaldebt::draw_line(s, bi, top); } }
    }
    {
        let played = super::room::played(s);
        let r = &mut s.rivals[bi];
        super::seller::add_cost(r, &bbl, price + closing, played);
        r.aum = Some(JsNum(round(r.aum.map_or(0.0, |v| v.0) + price)));
    }
    let intent: Option<&'static str> = if built {
        let town = Town::new(s, p);
        town.read(s, |lp, recs, lot_for| {
            let o = firmplans::PlanOpts { owner: false, held_m: None, end_m: None, exit_px: None, income: false };
            // firmLimit with no view of the deal, as rivalBuys asks it (planValues reads it at its market appraisal)
            let lot = lot_for(rec);
            firmplans::limit_of(s, lp, recs, &s.rivals[bi], rec, None, &o, lot.as_ref()).map(|l| l.plan.plan)
        })
    } else { None };
    let neg_key = format!("{bbl}|firm:{}", s.rivals[bi].id);
    let a0 = s.negs.as_ref().and_then(|n| n.get(&neg_key)).map_or(0.0, |n| n.A0.0);
    let ask0 = if a0 != 0.0 && !a0.is_nan() { a0 } else { s.listings.iter().find(|l| l.bbl == bbl).map_or(0.0, |l| if l.ask.0 != 0.0 && !l.ask.0.is_nan() { l.ask.0 } else { 0.0 }) };
    comps::note_concession(s, &concede_key, ask0, price);
    { let town = Town::new(s, p); transfer::transfer_deed(s, &town, &bbl, bi, 0.0, true, None, memo); }
    take_conveyed_cond(s, bi, rec, q0);
    let was_distress = s.listings.iter().find(|l| l.bbl == bbl).is_some_and(|l| l.distress == Some(true));
    let seller_name2 = match seller { Some(si) => s.rivals[si].name.clone(), None => seller_name.unwrap_or("a private owner").to_string() };
    let grade = seller.map(|si| mark::asset_grade(s, &s.rivals[si], rec));
    let buyer_name = s.rivals[bi].name.clone();
    comps::record_comp(s, rec, price, &buyer_name, &seller_name2, was_distress, grade, off_market, intent);
    let what = if is_land(rec) { "a site".to_string() } else { class_noun(rec.class.as_str()).to_string() };
    let how = if was_distress { ", a distress sale" } else if off_market { ", off market" } else { "" };
    let id = s.rivals[bi].id.clone();
    firmops::log_firm(s, &id, FirmMove::Buy, format!("Bought {} ({what}) from {seller_name2}{how}", rec.address), Some(&bbl), Some(price));
    if let Some(si) = seller { let sid = s.rivals[si].id.clone(); firmops::log_firm(s, &sid, FirmMove::Sell, format!("Sold {} to {buyer_name}", rec.address), Some(&bbl), Some(price)); }
    Some(bi)
}

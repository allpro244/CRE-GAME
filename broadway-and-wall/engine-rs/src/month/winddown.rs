//! A FUND'S END: sim.ts windDownFund (the extension runs out; the sponsor buys each deed in at NAV through the
//! waterfall, or it goes in kind to the LPs' liquidating trust with its mortgage; a defaulted fund's jobs go to the
//! receiver) and sim.ts receiverTakesJob (a job in the ground sold for the land and about half of what was sunk;
//! the ground lease goes off the book with groundlease.rs transfer_off_book, the month's sweep is monthclose.rs').
//! fund.rs distribute_in_kind settles the trust.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum, Nullable};
use super::demand::money;
use super::lots::{resolve_rec, TownSnap};
use super::streetmonth::DeskViews;
use super::tables as T;
use super::{credit, deedexit, fund, signing};

fn plural(n: f64) -> &'static str { if n == 1.0 { "" } else { "s" } }
fn loan_bal(h: &Holding) -> f64 { match &h.loan { Nullable::Val(l) => l.balance.0, _ => 0.0 } }
fn mezz_bal(h: &Holding) -> f64 { match &h.mezz { Some(Nullable::Val(l)) => l.balance.0, _ => 0.0 } }

pub(super) struct Receivered { pub address: String, pub sunk: f64, pub gross: f64, pub surplus: f64, pub shortfall: f64 }
/// sim.ts receiverTakesJob.
pub(super) fn receiver_takes_job(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> Receivered {
    let d = s.developments.get(bbl).unwrap().clone();
    let h = s.holdings.get(bbl).unwrap().clone();
    let rec = resolve_rec(p, s, snap, bbl).unwrap();
    let sunk = max(0.0, round(d.equitySpent.0 + d.drawn.0));
    let gross = round(super::groundlease::land_value(s, &rec) + sunk * 0.55);
    let net = round(gross * 0.95);
    let lien = round(d.loanBalance.0 + loan_bal(&h));
    let surplus = max(0.0, net - lien);
    let shortfall = max(0.0, lien - net);
    s.cash = JsNum(s.cash.0 + surplus);
    if surplus > 0.0 { fund::log_books_deed(s, "sold", surplus, bbl, false); }
    if shortfall > 0.0 {
        let lender = d.lender.clone().unwrap_or_else(|| "the construction lender".into());
        super::rivaldebt::charge_lender_loss(s, &lender, shortfall, Some(super::rivaldebt::Who {
            borrower: "You".into(), id: Some("player".into()), bbl: Some(bbl.into()), cls: LossClass::Construction, how: Some("forced sale".into()), why: None }));
    }
    // whoever finishes it signs a new fixed price for the work left, so a cost-plus job takes on that contract's premium
    let hard_left = max(0.0, d.hardCost.0 * (1.0 - min(1.0, d.buildSpent.map_or(0.0, |v| v.0) / max(1.0, d.costTotal.0))));
    let resign = if d.contract.as_str() == "costplus" { round(hard_left * crate::land::value::CONTRACT_PREMIUM_GMP) } else { 0.0 };
    let mut job: GameStateCityJobsItem = serde_json::from_value(serde_json::json!({
        "bbl": bbl, "use": d.r#use.as_str(), "sf": d.sf, "floors": if d.floors.0.is_nan() { JsNum(1.0) } else { d.floors },
        "startM": d.startM, "deliverM": d.deliverM, "cost": round(d.costTotal.0) + resign, "spent": sunk,
        "contingency": max(0.0, round(d.contingency.0 - d.contingencyUsed.0)), "orphaned": true })).unwrap();
    job.shell = d.shell.clone();
    s.cityJobs.get_or_insert_with(Vec::new).push(job);
    super::cityjobs::stall_supply_project(s, bbl);
    let mut ex = Exit { bbl: bbl.into(), address: rec.address.clone(), boughtM: h.boughtM, soldM: s.month, price: JsNum(gross), basis: h.costBasis,
        gain: JsNum(gross - h.costBasis.0), forced: Some(true), equityIn: None, equityOut: None, irr: None, planIrr: None };
    deedexit::settle_deed_payables_at_exit(s, dv, p, snap, bbl);
    deedexit::close_deed_ledger(s, &mut ex);
    s.exits.push(ex);
    let dep = deedexit::deposits_on(s.holdings.get(bbl).unwrap());
    signing::move_deposit(s, bbl, -dep);
    s.developments.remove(bbl);
    deedexit::leave_deed_cond(s, bbl);
    s.holdings.remove(bbl);
    if let Some(w) = s.workouts.as_mut() { w.remove(bbl); }
    Receivered { address: rec.address.clone(), sunk, gross, surplus, shortfall }
}

/// sim.ts windDownFund.
pub fn wind_down_fund(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    let Some(Nullable::Val(f)) = &s.fund else { return };
    if f.settled == Some(true) { return; }
    let Some(ext) = f.extendedTo else { return };
    if s.month.0 < ext.0 { return; }
    let defaulted = f.defaultM.is_some();
    let (mut receivered, mut receiver_surplus) = (0.0, 0.0);
    if defaulted {
        let jobs: Vec<String> = s.developments.0.iter().map(|(_, d)| d.bbl.clone()).collect();
        for b in jobs {
            if !s.holdings.get(&b).is_some_and(|h| h.fundOwned == Some(true)) { continue; }
            let r = receiver_takes_job(s, dv, p, snap, &b);
            receivered += 1.0;
            receiver_surplus += r.surplus;
        }
    }
    let deeds: Vec<String> = s.holdings.0.iter().filter(|(_, h)| h.fundOwned == Some(true)).map(|(_, h)| h.bbl.clone()).collect();
    if deeds.iter().any(|b| s.developments.get(b).is_some()) { return; }
    let co_deeds: Vec<String> = s.holdings.0.iter().filter(|(_, h)| fund::co_share_on(s, h) > 0.0).map(|(_, h)| h.bbl.clone()).collect();
    if !defaulted && co_deeds.iter().any(|b| s.developments.get(b).is_some()) { return; }
    let (mut bought_in, mut in_kind, mut paid_total, mut trust_nav) = (0.0, 0.0, 0.0, 0.0);
    for b in &co_deeds {
        let h = s.holdings.get(b).unwrap().clone();
        let share = fund::co_share_on(s, &h);
        let value = credit::owned_holding_value(s, dv, p, snap, &h);
        let eq = value - loan_bal(&h) - mezz_bal(&h);
        let price = max(0.0, round(eq * share));
        let paid = if !defaulted && price > 0.0 { credit::fund_cash_need(s, dv, p, snap, price, true) } else { 0.0 };
        s.holdings.get_mut(b).unwrap().fundShare = None;
        deedexit::pool_deed_ledger(s, b);
        if price > 0.0 && paid >= price {
            fund::move_fund_cash(fund::fm(s), paid, "buyIn");
            paid_total += paid;
            bought_in += 1.0;
            continue;
        }
        s.cash = JsNum(s.cash.0 + paid);
        trust_nav += price;
        in_kind += 1.0;
        let m = s.month;
        let h = s.holdings.get_mut(b).unwrap();
        credit::hold_mark(m.0, h);
        h.costBasis = JsNum(round(h.costBasis.0 * (1.0 - share)));
        if let Some(d) = h.deprTaken { if d.0 != 0.0 && !d.0.is_nan() { h.deprTaken = Some(JsNum(round(d.0 * (1.0 - share)))); } }
        h.jv = Some(HoldingJv { partner: "Your fund's liquidating trust".into(), share: JsNum(share), sinceM: m, price: JsNum(price) });
    }
    for b in &deeds {
        let h = s.holdings.get(b).unwrap().clone();
        let rec = resolve_rec(p, s, snap, b);
        let value = credit::owned_holding_value(s, dv, p, snap, &h);
        let eq = value - loan_bal(&h) - mezz_bal(&h);
        let price = max(0.0, round(eq));
        let paid = if !defaulted && price > 0.0 { credit::fund_cash_need(s, dv, p, snap, price, true) } else { 0.0 };
        if price > 0.0 && paid >= price {
            fund::move_fund_cash(fund::fm(s), paid, "buyIn");
            let dep = deedexit::deposits_on(s.holdings.get(b).unwrap());
            s.cash = JsNum(s.cash.0 + dep);
            signing::vehicle_pay(s, dep, "deposit");
            paid_total += paid;
            s.holdings.get_mut(b).unwrap().fundOwned = None;
            deedexit::pool_deed_ledger(s, b);
            bought_in += 1.0;
            continue;
        }
        s.cash = JsNum(s.cash.0 + paid);
        trust_nav += price;
        in_kind += 1.0;
        let address = rec.map(|r| r.address).unwrap_or_else(|| b.to_string());
        s.exits.push(Exit { bbl: b.to_string(), address, boughtM: h.boughtM, soldM: s.month, price: JsNum(round(value)), basis: h.costBasis,
            gain: JsNum(round(value - h.costBasis.0)), forced: Some(true), equityIn: None, equityOut: None, irr: None, planIrr: None });
        deedexit::pool_deed_ledger(s, b);
        deedexit::settle_deed_payables_at_exit(s, dv, p, snap, b);
        let mut ex = s.exits.pop().unwrap();
        deedexit::close_deed_ledger(s, &mut ex);
        s.exits.push(ex);
        if s.groundLeases.as_ref().is_some_and(|m| m.get(b).is_some()) { super::groundlease::transfer_off_book(s, b); }
        let dep = deedexit::deposits_on(s.holdings.get(b).unwrap());
        signing::move_deposit(s, b, -dep);
        let m = s.month;
        s.lastTradeM.get_or_insert_with(JsMap::new).set(b, m);
        deedexit::leave_deed_cond(s, b);
        s.holdings.remove(b);
        if let Some(w) = s.workouts.as_mut() { w.remove(b); }
        s.lois.retain(|l| &l.bbl != b);
    }
    let cash = fund::fm(s).cash.0;
    if cash > 0.0 { fund::apply_distribute(s, cash); }
    let to_gp = if in_kind != 0.0 || defaulted { Some(fund::distribute_in_kind(s, trust_nav)) } else { None };
    if in_kind != 0.0 { let f = fund::fm(s); f.inKind = Some(JsNum(f.inKind.map_or(0.0, |v| v.0) + in_kind)); }
    let note = T::TRUST_NOTE_M;
    if defaulted {
        let mut text = String::from("Your defaulted fund is wound up by its investors. ");
        if receivered != 0.0 {
            text += &format!("{} job{} in the ground went to the receiver{}. ", crate::fmt::number_to_string(receivered), plural(receivered),
                if receiver_surplus > 0.0 { format!(" ({} over the construction loans, to the fund)", money(receiver_surplus)) } else { String::new() });
        }
        if in_kind != 0.0 { text += &format!("{} building{} went to the investors' liquidating trust, mortgages included. ", crate::fmt::number_to_string(in_kind), plural(in_kind)); }
        if let Some(g) = &to_gp {
            if g.total > 0.0 { text += &format!("Your trust share: {} of GP advances (senior), {} co-invest; paid as a note over {} months. ", money(g.advance), money(g.coinvest), crate::fmt::number_to_string(note)); }
            if g.written_off > 0.0 { text += &format!("{} of GP advances written off.", money(g.written_off)); }
        }
        fund::news(s, NewsItemKind::Warn, text);
    } else if bought_in + in_kind > 0.0 {
        let mut text = String::from("Fund extension expired.");
        if bought_in != 0.0 { text += &format!(" You bought {} building{} at NAV for {}, through the waterfall.", crate::fmt::number_to_string(bought_in), plural(bought_in), money(paid_total)); }
        if in_kind != 0.0 { text += &format!(" {} building{} went to the investors' liquidating trust, mortgages included.", crate::fmt::number_to_string(in_kind), plural(in_kind)); }
        if let Some(g) = &to_gp {
            if g.total > 0.0 {
                text += &format!(" Your trust share: {} GP advances (senior), {} co-invest{}; paid as a note over {} months.", money(g.advance), money(g.coinvest),
                    if g.promote > 0.0 { format!(", {} promote", money(g.promote)) } else { String::new() }, crate::fmt::number_to_string(note));
            }
            if g.written_off > 0.0 { text += &format!(" {} of GP advances written off.", money(g.written_off)); }
        }
        fund::news(s, if in_kind != 0.0 { NewsItemKind::Warn } else { NewsItemKind::Deal }, text);
    }
    fund::settle_fund(s);
}

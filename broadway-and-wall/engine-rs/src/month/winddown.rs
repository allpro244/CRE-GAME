//! A FUND'S END: sim.ts windDownFund (the extension runs out: what was not sold goes in kind to
//! the LPs' liquidating trust with its mortgage, at what a sale would leave; a defaulted fund's jobs go to the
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

/// Who has the buildings of a fund of yours that has ended, until they sell.
pub(crate) const TRUST: &str = "Your fund's liquidating trust";
/// Who sells a job whose loans were paid in full. It settled with you and the lender the day it took the job: what the site sells
/// for since is its own, and it is nobody in town.
const RECEIVER: &str = "the receiver";

fn plural(n: f64) -> &'static str { if n == 1.0 { "" } else { "s" } }
fn loan_bal(h: &Holding) -> f64 { match &h.loan { Nullable::Val(l) => l.balance.0, _ => 0.0 } }
fn mezz_bal(h: &Holding) -> f64 { match &h.mezz { Some(Nullable::Val(l)) => l.balance.0, _ => 0.0 } }

pub(crate) struct Receivered { pub address: String, pub sunk: f64, pub gross: f64, pub surplus: f64, pub shortfall: f64 }
/// What a receiver gets for a job in the ground: (what went into it, the price, what that nets, the loans on it).
fn job_sale(s: &GameState, d: &Development, h: &Holding, rec: &ParcelRecord) -> (f64, f64, f64, f64) {
    let sunk = max(0.0, round(d.equitySpent.0 + d.drawn.0));
    let gross = round(super::groundlease::land_value(s, rec) + sunk * 0.55);
    (sunk, gross, round(gross * 0.95), round(d.loanBalance.0 + loan_bal(h)))
}
/// What it would leave after its loans (insolvency.rs: creditors take only a job that pays them).
pub(super) fn job_leaves(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, d: &Development) -> f64 {
    let (Some(h), Some(rec)) = (s.holdings.get(&d.bbl), resolve_rec(p, s, snap, &d.bbl)) else { return 0.0 };
    let (_, _, net, lien) = job_sale(s, d, h, &rec);
    net - lien - super::deedexit::deposits_on(h)
}
/// sim.ts receiverTakesJob.
pub(crate) fn receiver_takes_job(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> Receivered {
    let d = s.developments.get(bbl).unwrap().clone();
    let h = s.holdings.get(bbl).unwrap().clone();
    let rec = resolve_rec(p, s, snap, bbl).unwrap();
    let (sunk, gross, net, lien) = job_sale(s, &d, &h, &rec);
    let surplus = max(0.0, net - lien);
    let shortfall = max(0.0, lien - net);
    s.cash = JsNum(s.cash.0 + surplus);
    if surplus > 0.0 { fund::log_books_deed(s, "sold", surplus, bbl, false); }
    let lender = d.lender.clone().unwrap_or_else(|| "the construction lender".into());
    if shortfall > 0.0 {
        super::rivaldebt::charge_lender_loss(s, &lender, super::rivaldebt::kept(shortfall, d.share), Some(super::rivaldebt::Who {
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
        gain: JsNum(gross - h.costBasis.0), forced: Some(true), equityIn: None, equityOut: None, irr: None, planIrr: None, takenBy: None, takenCash: None, resold: None };
    deedexit::settle_deed_payables_at_exit(s, dv, p, snap, bbl);
    deedexit::close_deed_ledger(s, &mut ex);
    s.exits.push(ex);
    let dep = deedexit::deposits_on(s.holdings.get(bbl).unwrap());
    signing::move_deposit(s, bbl, -dep);
    s.developments.remove(bbl);
    deedexit::leave_deed_cond(s, bbl);
    s.holdings.remove(bbl);
    if let Some(w) = s.workouts.as_mut() { w.remove(bbl); }
    // WHO TOOK IT IS WHO SELLS IT, and is paid when it sells: the lender that is short, or else the receiver. You are paid or charged
    // above, for good. The lender has it on its books at what it was paid for here, so the sale makes its loss good or adds to it.
    let short = shortfall > 0.0;
    let mut li = super::orphans::stalled_for_sale(s, p, bbl, &rec, if short { &lender } else { RECEIVER });
    li.reoSurplus = Some(ReoSurplus { claim: JsNum(if short { lien } else { 0.0 }), juniors: None, owner: if short { format!("bank:{lender}") } else { "x:receiver".into() }, kept: None });
    if short { (li.reoBook, li.reoLoss, li.reoShare) = (Some(JsNum(max(1.0, net))), Some(JsNum(shortfall)), Some(JsNum(1.0))); }
    s.listings.retain(|l| l.bbl != bbl);
    s.listings.push(li);
    Receivered { address: rec.address.clone(), sunk, gross, surplus, shortfall }
}

/// WHO TOOK A JOB FROM YOU DOES NOT SELL IT BACK TO YOU FOR LESS: why not, where `price` is under what it was taken at. You were paid
/// for about half of the work in it and a builder pays far less for a stalled site, so stopping it and buying it back paid you.
pub(crate) fn not_back_to_you(s: &GameState, bbl: &str, price: f64) -> Option<String> {
    let li = s.listings.iter().find(|l| l.bbl == bbl && l.halfBuilt.is_some())?;
    // (only a job of yours is listed so: a firm's stalled job has the firm to pay)
    if !li.reoSurplus.as_ref().is_some_and(|x| x.owner == "x:receiver" || x.owner.starts_with("bank:")) { return None; }
    let took = s.exits.iter().rev().find(|e| e.bbl == bbl && e.forced == Some(true))?.price.0;
    (price < took).then(|| format!("{} took this job from you at ${} and will not sell it back to you for less.",
        super::talks::cap(li.receiverFor.as_deref().unwrap_or(RECEIVER)), crate::fmt::to_locale_string(round(took))))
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
    let (mut in_kind, mut trust_nav) = (0.0, 0.0);
    for b in &co_deeds {
        let h = s.holdings.get(b).unwrap().clone();
        let share = fund::co_share_on(s, &h);
        let value = credit::owned_holding_value(s, dv, p, snap, &h);
        let eq = super::sale::sale_tax_quote(&h, value, s).0 - loan_bal(&h) - mezz_bal(&h);
        let price = max(0.0, round(eq * share));
        s.holdings.get_mut(b).unwrap().fundShare = None;
        deedexit::pool_deed_ledger(s, b);
        trust_nav += price;
        in_kind += 1.0;
        let m = s.month;
        let h = s.holdings.get_mut(b).unwrap();
        credit::hold_mark(m.0, h);
        h.costBasis = JsNum(round(h.costBasis.0 * (1.0 - share)));
        h.swapGain = h.swapGain.map(|g| JsNum(round(g.0 * (1.0 - share))));
        if let Some(d) = h.deprTaken { if d.0 != 0.0 && !d.0.is_nan() { h.deprTaken = Some(JsNum(round(d.0 * (1.0 - share)))); } }
        h.jv = Some(HoldingJv { partner: TRUST.into(), share: JsNum(share), sinceM: m, price: JsNum(price) });
    }
    for b in &deeds {
        let h = s.holdings.get(b).unwrap().clone();
        let rec = resolve_rec(p, s, snap, b);
        let value = credit::owned_holding_value(s, dv, p, snap, &h);
        let eq = super::sale::sale_tax_quote(&h, value, s).0 - loan_bal(&h) - mezz_bal(&h);
        let price = max(0.0, round(eq));
        trust_nav += price;
        in_kind += 1.0;
        let address = rec.as_ref().map(|r| r.address.clone()).unwrap_or_else(|| b.to_string());
        s.exits.push(Exit { bbl: b.to_string(), address, boughtM: h.boughtM, soldM: s.month, price: JsNum(round(value)), basis: h.costBasis,
            gain: JsNum(round(value - h.costBasis.0)), forced: Some(true), equityIn: None, equityOut: None, irr: None, planIrr: None, takenBy: None, takenCash: None, resold: None });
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
        // THE TRUST HAS IT FOR SALE, its mortgages still on it: each stays on its lender's books until the sale pays it
        // (portfolios.rs owed_till_sold), and the building's rent carries it until then. What is over them is the investors', out of town:
        // your own part of the trust is the note below.
        if let Some(rec) = rec {
            let owe = |to: String, amt: f64| ReoSurplusJuniorsItem { to, amt: JsNum(amt) };
            let mut loans: Vec<ReoSurplusJuniorsItem> = Vec::new();
            if let Some(l) = h.loan.val().filter(|l| l.balance.0 > 0.0) {
                // (a firm that bought the loan is paid its balance out of the sale too, and nothing before: fund.rs tick_firm_held_loans)
                let firm = l.holderFirmId.as_ref().filter(|id| s.firmHeldLoans.iter().flatten().any(|x| x.bbl == *b && x.firmId == **id)).cloned();
                if let Some(x) = firm.as_ref().and_then(|id| s.firmHeldLoans.as_mut()?.iter_mut().find(|x| x.bbl == *b && x.firmId == *id)) { x.payoff = Some(JsNum(0.0)); }
                loans.push(owe(firm.map_or_else(|| format!("loan:{}", super::playerloans::loan_lender(l)), |id| format!("firm:{id}")), l.balance.0));
            }
            if let Some(m) = h.mezz.as_ref().and_then(|m| m.val()).filter(|m| m.balance.0 > 0.0) {
                loans.push(owe(format!("mezz:{}", m.holder.as_deref().unwrap_or("Cordage Debt Partners")), m.balance.0));
            }
            let owed = loan_bal(&h) + mezz_bal(&h);
            let rest = ReoSurplus { claim: JsNum(0.0), juniors: Some(loans).filter(|x| !x.is_empty()), owner: "x:investors".into(), kept: None };
            let li = super::portfolios::held_for_sale(s, p, &rec, TRUST, value, owed, rest);
            s.listings.retain(|l| l.bbl != *b);
            s.listings.push(li);
        }
    }
    // the trust takes the fund's unpaid bills with its buildings
    let bills = min(trust_nav, fund::unpaid(fund::fm(s)));
    if bills > 0.0 { trust_nav -= bills; fund::move_fund_cash(fund::fm(s), bills, "unpaid"); fund::log_books(s, "borrowed", bills); }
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
    } else if in_kind > 0.0 {
        let mut text = String::from("Fund extension expired.");
        { text += &format!(" {} building{} went to the investors' liquidating trust, mortgages included.", crate::fmt::number_to_string(in_kind), plural(in_kind)); }
        if let Some(g) = &to_gp {
            if g.total > 0.0 {
                text += &format!(" Your trust share: {} GP advances (senior), {} co-invest{}; paid as a note over {} months.", money(g.advance), money(g.coinvest),
                    if g.promote > 0.0 { format!(", {} promote", money(g.promote)) } else { String::new() }, crate::fmt::number_to_string(note));
            }
            if g.written_off > 0.0 { text += &format!(" {} of GP advances written off.", money(g.written_off)); }
        }
        fund::news(s, NewsItemKind::Warn, text);
    }
    fund::settle_fund(s);
}

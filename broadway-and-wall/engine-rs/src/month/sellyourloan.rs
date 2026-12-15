//! A desk sells the player's loan (notes.ts `maybeSellYourLoan`): first a defaulted loan to a competitor that hunts
//! distress (`sellYourDefaultToACompetitor`: each debt buyer that can fund it offers what the paper is worth to it,
//! its bid for the deed discounted to the July auction; the bank takes the best if it beats its own ask, `paperAsk`),
//! then, from a desk whose capital is well under target, a performing loan to a debt fund with room.
use crate::fmath::pow;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsMap;
use super::demand::money;
use super::lots::{self, TownSnap};
use super::maturities::Town;
use super::rivaldebt::{self, Who};
use super::streetmonth::DeskViews;
use super::{credit, dealview, firmops, firmplans, mind, playerloans, position};

fn lender_by_name<'a>(s: &'a GameState, name: &str) -> Option<&'a Lender> { s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == name) }
fn news(s: &mut GameState, kind: NewsItemKind, text: String, bbl: Option<String>) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl, why: None, lease: None });
}

/// notes.ts TIME_DISC: fourteen months at 13%
fn time_disc() -> f64 { pow(1.13, -14.0 / 12.0) }
/// notes.ts paperAsk: what a bank takes for a defaulted loan
pub fn paper_ask(bal: f64, value: f64, p: f64) -> f64 { min(bal, value) * time_disc() * (1.06 - 0.20 * p) }

/// notes.ts paperBuyers (with no lot to admit): the firms that buy this paper and can fund `px`
pub fn paper_buyers(s: &GameState, town: &Town, px: f64, performing: bool, obligor_id: Option<&str>) -> Vec<usize> {
    let mut out = Vec::new();
    for (i, r) in s.rivals.iter().enumerate() {
        if r.failedM.is_some() || r.stressMs.is_some_and(|m| m.0 != 0.0 && !m.0.is_nan()) || obligor_id == Some(r.id.as_str()) { continue; }
        let m = mind::mind_of(s, r);
        let debt = m.r#box.plans.contains(&PlanKind::BuyDebt);
        if !debt && !(performing && m.capital == CapitalSource::PensionSma) { continue; }
        let pos = position::position_of(s, Some(town), r);
        if pos.lev > m.ltvMax.0 || pos.deployable < px { continue; }
        out.push(i);
    }
    out
}

/// notes.ts sellYourDefaultToACompetitor
fn sell_your_default_to_a_competitor(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    let Some(ws) = s.workouts.as_ref() else { return };
    let files: Vec<String> = ws.0.iter().map(|(k, _)| k.clone()).collect();
    let town = Town::new(s, p);
    let hunters = paper_buyers(s, &town, 0.0, false, None);
    if hunters.is_empty() { return; }
    let mut used: Vec<String> = Vec::new();
    for key in files {
        let Some(w) = s.workouts.as_ref().and_then(|ws| ws.get(&key)).cloned() else { continue };
        let Some(h) = s.holdings.get(&w.bbl).cloned() else { continue };
        let Some(loan) = h.loan.val() else { continue };
        if w.junior == Some(true) || loan.holder.as_ref().is_some_and(|x| !x.is_empty()) || w.stage == WorkoutStage::Forbearance { continue; }
        let bank = playerloans::product_lender(&loan.product);
        let pr = firmops::lender_pressure(lender_by_name(s, bank));
        if pr < 0.35 && s.month.0 - w.startM.0 < 3.0 { continue; }
        let Some(rec) = lots::resolve_rec(p, s, snap, &w.bbl) else { continue };
        let bal = round(loan.balance.0);
        let value = credit::owned_holding_value(s, dv, p, snap, &h);
        let to_july = { let x = ((6.0 - (s.month.0 % 12.0)) + 12.0) % 12.0; if x != 0.0 && !x.is_nan() { x } else { 12.0 } };
        let (mut buyer, mut px): (Option<usize>, f64) = (None, 0.0);
        let found = town.read(s, |lp, recs, lot_for| {
            let view = dealview::deal_view(s, lp, &rec, &w.bbl, value, None, None, false, false, false, false)?;
            let lot = lot_for(&rec);
            let o = firmplans::PlanOpts::default();
            for &i in &hunters {
                let r = &s.rivals[i];
                if used.contains(&r.id) || !firmplans::box_admits(s, r, &rec, Some(&view), &o) { continue; }
                let Some(lim) = firmplans::firm_limit(s, lp, recs, r, &rec, Some(&view), &o, lot.as_ref()) else { continue };
                let offer = round(min(bal, lim.max / pow(1.0 + max(0.0, lim.uw.r), to_july / 12.0)));
                if !(offer > px) { continue; }
                if position::position_of(s, Some(&town), r).deployable >= offer { buyer = Some(i); px = offer; }
            }
            Some(())
        });
        if found.is_none() { continue; }
        let Some(bi) = buyer else { continue };
        if px < paper_ask(bal, value, pr) { continue; }
        let pct = px / max(1.0, bal);
        let (bid, bname) = (s.rivals[bi].id.clone(), s.rivals[bi].name.clone());
        used.push(bid.clone());
        let equity = round(px * 0.34);
        s.rivals[bi].cash = crate::state::JsNum(s.rivals[bi].cash.0 - equity);
        rivaldebt::add_to_line(s, bi, px - equity);
        rivaldebt::charge_lender_loss(s, bank, bal - px, Some(Who { borrower: "You".into(), id: Some("player".into()), bbl: Some(w.bbl.clone()), cls: LossClass::Income, how: Some("note sold at a discount".into()), why: None }));
        {
            let l = s.holdings.get_mut(&w.bbl).unwrap().loan.val_mut().unwrap();
            l.holder = Some(bname.clone());
            l.holderFirmId = Some(bid.clone());
        }
        s.workouts.as_mut().unwrap().get_mut(&key).unwrap().lender = bname.clone();
        s.firmHeldLoans.get_or_insert_with(Vec::new).push(GameStateFirmHeldLoansItem { bbl: w.bbl.clone(), firmId: bid, paid: crate::state::JsNum(px), bal: crate::state::JsNum(bal), m: s.month, payoff: None });
        news(s, NewsItemKind::Warn, format!("{bank} has sold your defaulted loan on {} to {bname}, at {} cents. Loan-to-own buyer: no extensions; if the July auction ends at its credit bid it takes the deed. Cure, refinance, sell or negotiate a discounted payoff.",
            rec.address, crate::fmt::to_fixed(pct * 100.0, 0)), Some(w.bbl.clone()));
    }
}

/// notes.ts maybeSellYourLoan
pub fn maybe_sell_your_loan(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    sell_your_default_to_a_competitor(s, dv, p, snap);
    let mut book: Vec<(String, f64)> = s.holdings.0.iter()
        .filter_map(|(k, h)| h.loan.val().filter(|l| l.holder.as_ref().is_none_or(|x| x.is_empty())).map(|l| (k.clone(), l.balance.0))).collect();
    super::firmops::js_sort_by(&mut book, |a, b| b.1 - a.1);
    let mut sold_from: Vec<&'static str> = Vec::new();
    for (key, _) in book {
        let Some(l) = s.holdings.get(&key).and_then(|h| h.loan.val()) else { continue };
        if l.holder.as_ref().is_some_and(|x| !x.is_empty()) { continue; }
        let from = playerloans::product_lender(&l.product);
        if sold_from.contains(&from) { continue; }
        if firmops::lender_pressure(lender_by_name(s, from)) < 0.55 { continue; }
        let Some(to) = s.lenders.as_deref().unwrap_or(&[]).iter()
            .find(|x| x.kind == LenderKind::Fund && x.failedM.is_none() && x.name != from && firmops::lender_pressure(Some(x)) == 0.0).map(|x| x.name.clone()) else { continue };
        sold_from.push(from);
        let bbl = s.holdings.get(&key).unwrap().bbl.clone();
        s.holdings.get_mut(&key).unwrap().loan.val_mut().unwrap().holder = Some(to.clone());
        let addr = lots::resolve_rec(p, s, snap, &bbl).map_or(bbl.clone(), |r| r.address);
        news(s, NewsItemKind::Warn, format!("{from} sold your loan on {addr} to {to}. Same balance and rate; new holder unlikely to grant extensions."), None);
    }
}

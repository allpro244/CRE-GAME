//! THE INSOLVENCY CLOCK at the month's close (sim.ts `insolvencyMonth`): the months underwater, the
//! creditors' seizure of one asset a month from six (the forced sale, its liens, the lenders' losses, the
//! exit), the receiver taking a job in the ground, and the end at two years. With rivals.ts
//! `conveyForeclosed` (the creditors' sale: a firm that buys it, or the receiver's listing).

use crate::fmt::to_fixed;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum, Nullable};
use super::demand::money;
use super::fund::log_books_deed;
use super::{comps, credit, deedexit, lots, sale, signing, streetmonth};
use super::lots::TownSnap;
use super::maturities::Town;
use super::streetmonth::DeskViews;

fn news(s: &mut GameState, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
}

/// The creditors' sale (rivals.ts conveyForeclosed): `reo` is (lender, loan basis, the senior's loss, its share).
pub(super) struct Reo { pub(super) lender: String, pub(super) loan_basis: f64, pub(super) reo_loss: f64, pub(super) share: Option<f64> }
pub(super) fn convey_foreclosed(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, px: f64, bid: bool, winner: Option<usize>,
    seller: &str, creditors: &str, cond: Option<&'static str>, mark: f64, reo: Option<&Reo>) -> Option<String> {
    s.listings.retain(|l| l.bbl != rec.bbl);
    let m = s.month.0;
    // the listing's numbers go on the struct, not through JSON: a NaN reserve stays a key, as TypeScript writes it
    let listing = |ask: f64| -> Listing {
        serde_json::from_value(serde_json::json!({ "bbl": rec.bbl, "ask": ask, "listedM": m, "expiresM": m + 12.0, "distress": true })).unwrap()
    };
    let reserve_at = |s: &GameState, ask: f64| -> f64 {
        match reo {
            Some(r) => Town::new(s, p).read(s, |lp, _, _| super::holderbooks::reo_reserve(s, lp, rec, &rec.bbl, &r.lender, r.loan_basis, mark, ask)),
            None => 0.0,
        }
    };
    if bid {
        let mut li = listing(px);
        li.reserve = Some(JsNum(reserve_at(s, px)));
        s.listings.push(li);
        let mut memo = super::firmend::StreetMemo::new();
        let mut took = match winner { Some(w) => super::buying::rival_buys(s, p, rec, px, Some(w), Some(seller), false, Some("x:receiver"), false, &mut memo), None => None };
        if took.is_none() {
            let mut able = super::closing::rivals_who_can_close(s, p, rec, px);
            let town = Town::new(s, p);
            let mut keen: std::collections::HashMap<usize, f64> = std::collections::HashMap::new();
            for &i in &able {
                let k = town.read(s, |lp, recs, lot_for| {
                    let lot = lot_for(rec);
                    super::firmplans::limit_of(s, lp, recs, &s.rivals[i], rec, None, &super::firmplans::PlanOpts::default(), lot.as_ref()).map_or(0.0, |l| l.max)
                }) - px;
                keen.insert(i, k);
            }
            super::firmops::js_sort_by(&mut able, |a, b| {
                let d = keen[b] - keen[a];
                if d != 0.0 && !d.is_nan() { d } else if s.rivals[*a].id < s.rivals[*b].id { -1.0 } else { 1.0 }
            });
            if let Some(&i) = able.first() { took = super::buying::rival_buys(s, p, rec, px, Some(i), Some(seller), false, Some("x:receiver"), false, &mut memo); }
        }
        if let Some(i) = took {
            // the receiver's listing goes (the sale may already have taken it)
            if let Some(k) = s.listings.iter().rposition(|l| l.bbl == rec.bbl && l.listedM.0 == m && l.distress == Some(true) && l.ask.0 == px) { s.listings.remove(k); }
            return Some(s.rivals[i].name.clone());
        }
        // NOBODY CLOSED. Where a lender is owed, its own bid stands and it takes the deed. The deed was left for sale with no
        // lender named on it, so its sale paid nobody, the loan's loss was never made good and a sale nobody made went on the record.
        s.listings.retain(|l| l.bbl != rec.bbl);
        if reo.is_none() {
            comps::record_comp(s, rec, px, creditors, seller, true, cond, false, None);
            let mut li = listing(px);
            li.reserve = Some(JsNum(0.0));
            s.listings.push(li);
            return None;
        }
    }
    let ask = super::streetloans::reo_ask(mark);
    let mut li = listing(ask);
    match reo {
        Some(r) => {
            li.receiverFor = Some(r.lender.clone());
            li.reason = Some(ListingReason::from_js("receiver").unwrap());
            li.loanBasis = Some(JsNum(round(r.loan_basis)));
            li.mark = Some(JsNum(round(mark)));
            li.reserve = Some(JsNum(reserve_at(s, ask)));
            li.reoBook = Some(JsNum(round(px)));
            li.reoLoss = Some(JsNum(max(0.0, round(r.reo_loss))));
            // (you were credited with what it bid: only a sale over that and its loss leaves you more)
            li.reoSurplus = Some(ReoSurplus { claim: JsNum(max(0.0, round(px)) + max(0.0, round(r.reo_loss))), juniors: None, owner: "player".into() });
            if let Some(sh) = r.share { if sh < 1.0 { li.reoShare = Some(JsNum(max(0.0, sh))); } }
        }
        None => li.reserve = Some(JsNum(0.0)),
    }
    s.listings.push(li);
    None
}

/// The holdings the creditors may take: not a job in the ground, not on file (unless `filed_too`), not a loan the
/// firm can still pay (workout.ts couponFundable).
fn seizable(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, filed_too: bool) -> Vec<String> {
    let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    let mut out = Vec::new();
    for h in hs {
        if s.developments.get(&h.bbl).is_some() { continue; }
        if !filed_too && s.workouts.as_ref().is_some_and(|w| w.get(&h.bbl).is_some()) { continue; }
        if let Some(l) = h.loan.val() { if credit::fundable_on(s, dv, p, snap, true, &h.bbl) >= l.monthlyPmt.0 { continue; } }
        out.push(h.bbl.clone());
    }
    out
}

/// sim.ts insolvencyMonth.
pub fn insolvency_month(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if s.cash.0 >= 0.0 { s.underwaterMs = Some(JsNum(0.0)); }
    let sandbox = s.setup.as_ref().is_some_and(|g| g.sandbox);
    if !(s.cash.0 < 0.0 && !sandbox) { s.insolventMs = JsNum(0.0); return; }
    s.insolventMs = JsNum(s.insolventMs.0 + 1.0);
    s.underwaterMs = Some(JsNum(s.underwaterMs.map_or(0.0, |v| v.0) + 1.0));
    if s.insolventMs.0 == 3.0 { news(s, "Your cash has been below zero for 3 months. In 3 more, creditors start seizing your buildings.".into()); }
    if s.underwaterMs.map_or(0.0, |v| v.0) >= 24.0 {
        s.gameOver = Nullable::Val(GameStateGameOver { cause: "Insolvency: cash below zero for 2 years. Creditors took over the firm. Game over.".into(), complete: None });
        news(s, "Game over: cash below zero for 2 years. Creditors foreclosed on the portfolio.".into());
        return;
    }
    if !(s.insolventMs.0 >= 6.0) { return; }
    let mut snap = TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);
    credit::cover_cash_shortfall(s, &mut dv, p, &mut snap);
    if s.cash.0 >= 0.0 { s.insolventMs = JsNum(0.0); return; }
    let mut owned = seizable(s, &mut dv, p, &mut snap, false);
    if owned.is_empty() && credit::loc_available(s, &mut dv, p, &mut snap) <= 0.0 && credit::fundable_now(s, &mut dv, p, &mut snap, true) <= 0.0 {
        owned = seizable(s, &mut dv, p, &mut snap, true);
    }
    if !owned.is_empty() {
        seize_one(s, p, &mut dv, &mut snap, &owned);
        s.insolventMs = JsNum(if s.cash.0 < 0.0 { 6.0 } else { 0.0 });
    } else if credit::loc_available(s, &mut dv, p, &mut snap) > 0.0 || credit::fundable_now(s, &mut dv, p, &mut snap, true) > 0.0 {
        credit::cover_cash_shortfall(s, &mut dv, p, &mut snap);
        if s.cash.0 >= 0.0 { s.insolventMs = JsNum(0.0); }
    } else if s.developments.0.iter().any(|(_, d)| s.holdings.get(&d.bbl).is_some()) {
        let mut jobs: Vec<Development> = s.developments.0.iter().filter(|(_, d)| s.holdings.get(&d.bbl).is_some()).map(|(_, d)| d.clone()).collect();
        super::firmops::js_sort_by(&mut jobs, |a, b| (b.equitySpent.0 + b.drawn.0) - (a.equitySpent.0 + a.drawn.0));
        let d = jobs.remove(0);
        let cash0 = s.cash.0;
        let r = super::winddown::receiver_takes_job(s, &mut dv, p, &mut snap, &d.bbl);
        super::playerexit::note_taken(s, &d.bbl, "creditors", cash0);
        super::playerexit::mark_sponsor(s, SponsorEventKind::Seized, &r.address, r.shortfall);
        credit::cover_cash_shortfall(s, &mut dv, p, &mut snap);
        let text = format!("Receiver took your project at {}: {}% built, valued at {}. {}{}", r.address,
            crate::fmt::number_to_string(round(100.0 * r.sunk / max(1.0, d.costTotal.0))), money(r.gross),
            if r.surplus > 0.0 { format!("You receive {} after the construction loan is repaid. ", money(r.surplus)) } else { "That did not cover the construction loan. ".into() },
            if s.cash.0 < 0.0 { "Cash still negative." } else { "Cash back to positive." });
        news(s, text);
        s.insolventMs = JsNum(if s.cash.0 < 0.0 { 6.0 } else { 0.0 });
    } else {
        s.gameOver = Nullable::Val(GameStateGameOver { cause: "Insolvency: creditors seized all assets and debts remain. Game over.".into(), complete: None });
        news(s, "Game over: creditors seized all assets.".into());
    }
}

/// The creditors take the most valuable seizable asset (the firm's own before a syndicate's) and sell it.
fn seize_one(s: &mut GameState, p: &JsMap<ParcelRecord>, dv: &mut DeskViews, snap: &mut TownSnap, owned: &[String]) {
    let mine: Vec<String> = owned.iter().filter(|b| !s.syndications.as_ref().is_some_and(|x| x.get(b).is_some())).cloned().collect();
    let pool = if mine.is_empty() { owned.to_vec() } else { mine };
    let cash0 = s.cash.0;
    let (mut pick, mut pick_v) = (pool[0].clone(), f64::NEG_INFINITY);
    for b in &pool {
        let h = s.holdings.get(b).unwrap().clone();
        let v = if lots::resolve_rec(p, s, snap, b).is_some() { credit::owned_holding_value(s, dv, p, snap, &h) } else { 0.0 };
        if v > pick_v { pick_v = v; pick = b.clone(); }
    }
    let ph = s.holdings.get(&pick).unwrap().clone();
    let rec = lots::resolve_rec(p, s, snap, &pick).unwrap();
    let gp_out = s.syndications.as_ref().is_some_and(|x| x.get(&pick).is_some());
    let month = s.month.0;
    let (lien, break_fee) = super::facility::stack_payoff(&ph, month, &s.econ);
    let senior_only = Holding { mezz: None, ..ph.clone() };
    let (senior_bal, senior_pen) = super::facility::stack_payoff(&senior_only, month, &s.econ);
    let release = super::refi::release_cost(s, dv, p, snap, &pick);
    let net_share = sale::sale_tax_quote(&ph, 1_000_000.0, s).0 / 1_000_000.0;
    let claim = ((lien + break_fee + release + max(0.0, -s.cash.0)) / max(1e-6, net_share)).ceil();
    let fsale = if gp_out { None } else {
        Some(Town::new(s, p).read(s, |lp, recs, lot_for| { let lot = lot_for(&rec); super::maturities::foreclosure_sale(s, lp, recs, &rec, &pick, pick_v, claim, lot.as_ref()) }))
    };
    let gross = match fsale { Some((px, _, _)) => px, None => round(pick_v * 0.97) };
    let (net, _, tax, _, _) = sale::sale_tax_quote(&ph, gross, s);
    let shortfall = max(0.0, lien + break_fee - net);
    let secured = ph.loan.val().is_some() || ph.mezz.as_ref().is_some_and(|m| m.val().is_some());
    let (to_sponsor, to_vehicle, _) = super::playerexit::route_proceeds(s, Some(&ph), net - lien - break_fee + (if secured { shortfall } else { 0.0 }) - release);
    let to_borrower = to_sponsor + to_vehicle;
    s.cash = JsNum(s.cash.0 + to_borrower);
    if to_borrower >= 0.0 { log_books_deed(s, "sold", to_borrower, &pick, false); } else { log_books_deed(s, "debtSvc", -to_borrower, &pick, false); }
    let yours = sale::sponsors_gain(s, &ph, gross);
    let owed = if credit::fund_purse(s, Some(&ph)) || super::fund::co_share_on(s, &ph) > 0.0 { round(tax * sale::tax_share(s, &ph)) } else { tax };
    if owed > 0.0 {
        s.cash = JsNum(s.cash.0 - owed);
        s.taxesPaid = JsNum(s.taxesPaid.0 + owed);
        super::fund::log_books(s, "taxes", owed);
    }
    sale::note_sale_tax(s, yours, owed);
    let loan = ph.loan.val().cloned();
    let mezz = ph.mezz.as_ref().and_then(|m| m.val()).cloned();
    let lender_of = |l: &Loan| l.holder.clone().unwrap_or_else(|| super::quote::product_by_id(&l.product).map(|x| x.lender.to_string()).unwrap_or_default());
    let mortgagee: Option<String> = match (&loan, &mezz) {
        (Some(l), _) => Some(lender_of(l)),
        (None, Some(z)) => Some(z.holder.clone().unwrap_or_else(|| "Cordage Debt Partners".into())),
        _ => None,
    };
    let (mut senior_charged, mut you_pay) = (0.0, 0.0);
    if shortfall > 0.0 && (loan.is_some() || mezz.is_some()) {
        let senior_claim = if loan.is_some() { senior_bal + senior_pen } else { 0.0 };
        let mezz_hole = min(shortfall, max(0.0, lien + break_fee - senior_claim));
        let senior_hole = shortfall - mezz_hole;
        let l_rec = loan.as_ref().is_some_and(|l| l.recourse == Some(true));
        let z_rec = mezz.as_ref().is_some_and(|z| z.recourse == Some(true));
        you_pay = (if senior_hole > 0.0 && l_rec { senior_hole } else { 0.0 }) + (if mezz_hole > 0.0 && z_rec { mezz_hole } else { 0.0 });
        if you_pay > 0.0 { s.cash = JsNum(s.cash.0 - you_pay); log_books_deed(s, "debtSvc", you_pay, &pick, false); }
        let who = |cls: LossClass| Some(super::rivaldebt::Who { borrower: "You".into(), id: Some("player".into()), bbl: Some(pick.clone()), cls, how: Some("forced sale".into()), why: None });
        if senior_hole > 0.0 { if let Some(l) = &loan { if !l_rec { super::rivaldebt::charge_lender_loss(s, &lender_of(l), senior_hole, who(LossClass::Income)); senior_charged = senior_hole; } } }
        if mezz_hole > 0.0 && !z_rec {
            let holder = mezz.as_ref().and_then(|z| z.holder.clone()).unwrap_or_else(|| "Cordage Debt Partners".into());
            super::rivaldebt::charge_lender_loss(s, &holder, mezz_hole, who(LossClass::Junior));
        }
    }
    if release > 0.0 {
        if let Some(f) = s.facility.as_mut() {
            f.balance = JsNum(max(0.0, f.balance.0 - release));
            f.bbls.retain(|b| *b != pick);
            if f.balance.0 <= 0.0 { s.facility = None; }
        }
    }
    {
        let mut ex = Exit { bbl: pick.clone(), address: rec.address.clone(), boughtM: ph.boughtM, soldM: s.month, price: JsNum(gross), basis: ph.costBasis,
            gain: JsNum(gross - ph.costBasis.0), forced: Some(true), equityIn: None, equityOut: None, irr: None, planIrr: None, takenBy: None, takenCash: None };
        deedexit::settle_deed_payables_at_exit(s, dv, p, snap, &pick);
        deedexit::close_deed_ledger(s, &mut ex);
        s.exits.push(ex);
    }
    if s.groundLeases.as_ref().is_some_and(|g| g.get(&pick).is_some()) { super::groundlease::transfer_off_book(s, &pick); }
    let dep = deedexit::deposits_on(s.holdings.get(&pick).unwrap());
    signing::move_deposit(s, &pick, -dep);
    s.lastTradeM.get_or_insert_with(JsMap::new).set(&pick, s.month);
    deedexit::leave_deed_cond(s, &pick);
    s.holdings.remove(&pick);
    if let Some(w) = s.workouts.as_mut() { w.remove(&pick); }
    let firm = super::privatecredit::firm_short(s);
    let cond = ph.condition.as_str();
    let mut fire_buyer: Option<String> = None;
    match fsale {
        Some((px, bid, winner)) => {
            let own_claim = if loan.is_some() { senior_bal + senior_pen } else { lien + break_fee };
            let share = if net > 0.0 { min(1.0, max(0.0, own_claim) / net) } else { 1.0 };
            let reo = match &mortgagee { Some(mg) if lien > 0.0 && !mg.is_empty() => Some(Reo { lender: mg.clone(), loan_basis: min(round(pick_v), lien), reo_loss: senior_charged, share: Some(share) }), _ => None };
            fire_buyer = convey_foreclosed(s, p, &rec, px, bid, winner, &firm, "your creditors", Some(cond), pick_v, reo.as_ref());
        }
        None => comps::record_comp(s, &rec, gross, "the deal's investors", &firm, true, Some(cond), false, None),
    }
    super::playerexit::mark_sponsor(s, if you_pay >= 1.0 { SponsorEventKind::Deficiency } else { SponsorEventKind::Seized }, &rec.address, if you_pay >= 1.0 { you_pay } else { shortfall });
    s.lois.retain(|l| l.bbl != pick);
    super::playerexit::note_taken(s, &pick, "creditors", cash0);
    credit::cover_cash_shortfall(s, dv, p, snap);
    let under = to_fixed(100.0 * (1.0 - gross / max(1.0, pick_v)), 0);
    let mortgagee_named = mortgagee.as_ref().filter(|m| !m.is_empty());
    let head = if gp_out {
        format!("Your creditors took your interest in {}. Investors removed you as manager and took the building at {} (appraisal less transfer costs, investors paid first). ", rec.address, money(gross))
    } else if fsale.is_some_and(|f| !f.1 || fire_buyer.is_none() && lien > 0.0 && mortgagee_named.is_some()) {
        format!("The creditors took {} by credit bid at {}{}: {}. {} ", rec.address, money(gross),
            match mortgagee_named { Some(m) if lien > 0.0 => format!(" ({m} holds title)"), _ => String::new() },
            if claim < pick_v { format!("the debt owed, {under}% under appraisal") } else { format!("appraised value, against {} owed", money(claim)) },
            if fsale.is_some_and(|f| f.1) { "The high bidder did not close." } else { "No higher bids." })
    } else {
        format!("The creditors took {} and {} at {}, {}. ", rec.address,
            match &fire_buyer { Some(b) => format!("sold it to {b}"), None => "listed it for sale".into() }, money(gross),
            if gross < pick_v { format!("{under}% under appraisal") } else { "at or above appraisal".into() })
    };
    let recourse_any = loan.as_ref().is_some_and(|l| l.recourse == Some(true)) || mezz.as_ref().is_some_and(|z| z.recourse == Some(true));
    let liens = if lien > 0.0 || release > 0.0 {
        if shortfall > 0.0 {
            format!("That did not cover the {} mortgage{}. ", money(lien), if you_pay > 0.0 { format!("; on your guarantee, {} of the {} shortfall is charged to you", money(you_pay), money(shortfall)) }
                else { format!("; {}, so the lenders wrote off {}", if recourse_any { "your guarantee was not called (the loss fell on the non-recourse loan)" } else { "the loan was non-recourse" }, money(shortfall)) })
        } else { format!("Loans of ${}M repaid, {} surplus to you. ", to_fixed((lien + release) / 1e6, 2), money(max(0.0, to_borrower))) }
    } else {
        format!("You receive {} after sale costs{}. ", money(max(0.0, to_borrower)), if owed > 0.0 { format!(" and {} tax on the gain", money(owed)) } else { String::new() })
    };
    let tail = if s.cash.0 < 0.0 { "Cash still negative." } else { "Cash back to positive." };
    news(s, format!("{head}{liens}{tail}"));
}

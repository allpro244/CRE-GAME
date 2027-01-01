//! auction.ts: FORECLOSURE SALES, with no courthouse auction (#1283). The banks notice sales on the street's
//! buildings and the borrowers who can, reinstate (`tickBankForeclosures`); a funded reinstate pulls your building
//! out (workout.ts `reinstateFundedForeclosures`); each August the files whose July has passed are sold
//! (`settleForeclosures`): your notes take their deeds on your credit bid, and your buildings and the firms' go to the
//! best bidder or to their lenders by one rule (maturities.rs `sold_for_debt`, `shortfall`).

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::lots::{self, TownSnap};
use super::streetmonth::DeskViews;
use super::tables as T;
use super::{appraise, closing, deedexit, firmops, fund, insolvency, mark, maturities, playerexit, playerloans, playernotes, playerworkout, rivaldebt, rivaltests, sale, value};

type P = JsMap<ParcelRecord>;

fn money(x: f64) -> String { super::demand::money(x) }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
fn clamp_occ(r: &Rival) -> f64 { max(0.15, min(0.95, r.occ.map_or(0.6, |v| v.0))) }
fn collateral(rec: &ParcelRecord, s: &GameState, occ: f64) -> f64 { super::networth::collateral_as_is(rec, &s.econ, occ) }
fn rival_ix(s: &GameState, id: &str) -> Option<usize> { s.rivals.iter().position(|r| r.id == id) }
fn has_deed(r: &Rival, bbl: &str) -> bool { r.bbls.iter().any(|b| b == bbl) }
fn loan_of(h: &Holding) -> Option<&Loan> { h.loan.val() }
fn mezz_of(h: &Holding) -> Option<&Loan> { h.mezz.as_ref().and_then(|m| m.val()) }

/// auction.ts tickBankForeclosures: the desks' files on the street, reinstated where the borrower can and should, and each
/// lender's own worst loan three months behind: it files, modifies the loan, or waits. A late loan on land goes back through
/// its firm (stress.rs), and one lender's never holds up another's.
///
/// WHAT STOPS A SALE is what was missed and the default interest on it, as on yours (playerworkout.rs `refresh_cure_amount`):
/// a borrower who pays "the principal and interest due and the costs of the action" ends it.
/// https://www.nysenate.gov/legislation/laws/RPA/1341
/// It was 8% of the whole loan, whatever had been missed.
pub fn tick_bank_foreclosures(s: &mut GameState, p: &P) {
    if s.bankFcls.is_none() { s.bankFcls = Some(Vec::new()); }
    let mut i = s.bankFcls.as_ref().unwrap().len();
    while i > 0 {
        i -= 1;
        let f = s.bankFcls.as_ref().unwrap()[i].clone();
        let ri = rival_ix(s, &f.firmId);
        let rec = { let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &f.bbl) };
        let (Some(rec), Some(ri)) = (rec, ri) else { s.bankFcls.as_mut().unwrap().remove(i); continue };
        if !has_deed(&s.rivals[ri], &f.bbl) || s.holdings.get(&f.bbl).is_some() { s.bankFcls.as_mut().unwrap().remove(i); continue; }
        // the notice goes with the loan it enforces: paid off, refinanced with another desk, sold to whoever holds it now
        // (the buyer files its own), or written off when its firm failed
        let row = s.cityLoans.as_ref().and_then(|l| l.get(&f.bbl)).filter(|x| x.obligorId == f.firmId && x.heldBy.is_none()).cloned();
        let Some((mut row, cure)) = row.and_then(|x| { let due = x.pastDue.map_or(0.0, |v| v.0); (due > 0.0).then_some((x, due)) }) else { s.bankFcls.as_mut().unwrap().remove(i); continue };
        if s.rivals[ri].failedM.is_some() { continue; }
        // (a loan it guaranteed is paid whatever the building is worth: the shortfall would be its to pay)
        let worth_it = rivaltests::recourse(&row) || collateral(&rec, s, clamp_occ(&s.rivals[ri])) >= row.balance.0;
        if s.rivals[ri].cash.0 >= cure && worth_it {
            s.bankFcls.as_mut().unwrap().remove(i);
            rivaldebt::pay_missed(s, ri, &f.bbl, cure);
            let was = s.rivals[ri].creditRec.take();
            s.rivals[ri].creditRec = rivaldebt::note_resolved(s, was, &mut row.dflt, (row.balance.0 - cure) * row.share.map_or(1.0, |v| v.0), 0.0, true);
            s.cityLoans.as_mut().unwrap().get_mut(&f.bbl).unwrap().dflt = row.dflt;
            let text = format!("{} paid {} to bring its loan at {} current. {} canceled the foreclosure sale.", s.rivals[ri].name, money(cure), rec.address, f.lender);
            news(s, NewsItemKind::Info, text);
        }
    }
    let lenders: Vec<usize> = (0..s.lenders.as_ref().map_or(0, |l| l.len())).collect();
    for li in lenders {
        let l = s.lenders.as_ref().unwrap()[li].clone();
        if l.failedM.is_some() { continue; }
        let rows: Vec<CityLoan> = s.cityLoans.as_ref().map_or_else(Vec::new, |m| m.0.iter().map(|(_, x)| x).filter(|x| {
            x.arrearsMs.map_or(0.0, |v| v.0) >= T::DEFAULT_DPD_M && x.lender == l.name && x.heldBy.is_none() && x.klass != "land"
                && s.holdings.get(&x.bbl).is_none() && !s.bankFcls.as_ref().unwrap().iter().any(|f| f.bbl == x.bbl)
                && s.rivals.iter().any(|r| r.id == x.obligorId && r.failedM.is_none() && has_deed(r, &x.bbl))
        }).cloned().collect());
        if rows.is_empty() { continue; }
        let mut row = rows[0].clone();
        for b in rows.iter().skip(1) {
            let (ba, aa) = (b.arrearsMs.map_or(0.0, |v| v.0), row.arrearsMs.map_or(0.0, |v| v.0));
            if ba > aa || (ba == aa && b.balance.0 > row.balance.0) { row = b.clone(); }
        }
        let ri = rival_ix(s, &row.obligorId).unwrap();
        let bbl = row.bbl.clone();
        let rec = { let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &bbl) };
        let Some(rec) = rec else { continue };
        {
            let noi = {
                let mk = super::land::market_of(&s.econ);
                let lp = value::LandPx::new(&s.econ, mk.as_ref());
                mark::mark_asset(s, &lp, &s.rivals[ri], &rec, false).noi
            };
            let io_coupon = row.balance.0 * (row.ratePct.0 / 100.0);
            let recovery = collateral(&rec, s, clamp_occ(&s.rivals[ri])) * (1.0 - T::FILE_COST);
            let loss = max(0.0, row.balance.0 - recovery);
            let target = rivaldebt::target_capital(&l.name);
            let cap_after = if l.book.0 > 0.0 { (l.capital.0 - loss) / max(1.0, l.book.0 - row.balance.0) } else { 1.0 };
            let last_mod = row.modM;
            if noi >= io_coupon && last_mod.is_none_or(|m| s.month.0 - m.0 >= 24.0) {
                let month = s.month;
                let x = s.cityLoans.as_mut().unwrap().get_mut(&bbl).unwrap();
                // (what was missed is on the balance already: it is owed with the rest from here)
                (x.pastDue, x.arrearsMs) = (None, Some(JsNum(0.0)));
                x.maturityM = JsNum(max(x.maturityM.0, month.0) + 12.0);
                x.modM = Some(month);
                continue;
            }
            if loss > 0.0 && cap_after < target { continue; }
        }
        let debt = round(row.balance.0);
        let sale_m = playerworkout::next_july_after(s.month.0, 5.0);
        let r = &s.rivals[ri];
        let f: BankForeclosure = serde_json::from_value(serde_json::json!({ "bbl": bbl, "lender": l.name, "firmId": r.id, "firm": r.name, "debt": debt, "noticedM": s.month, "saleM": sale_m })).unwrap();
        let text = format!("{} has scheduled a foreclosure sale of {} building at {}: {} owed, auction {}. {} can stop it by bringing the loan current.",
            l.name, super::takeprivate::poss(&r.name), rec.address, money(debt), super::econ::month_label(sale_m), r.name);
        s.bankFcls.as_mut().unwrap().push(f);
        news(s, NewsItemKind::Event, text);
    }
}

/// auction.ts FIRST_SALE_M: the first sales settle the month after the third July.
pub const FIRST_SALE_M: f64 = 31.0;

/// auction.ts settleForeclosures: every file whose July has passed. Your notes settle on your credit bid; a building of yours or
/// of a firm's is sold for its debt.
pub fn settle_foreclosures(s: &mut GameState, p: &P) {
    let july = s.month.0 - 1.0;
    let mut sold = 0usize;
    // your note on a firm's deed: your credit bid takes it
    let notes: Vec<Note> = s.notes.clone().unwrap_or_default();
    for n in notes {
        if n.perf.as_str() != "nonperforming" || n.filedM.is_none() { continue; }
        if n.saleM.is_none_or(|m| m.0 > july) { continue; }
        let rec = { let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &n.bbl) };
        let Some(rec) = rec else { continue };
        let ri = rival_ix(s, &n.obligorId);
        let claim = round(n.face.0 + n.arrears.map_or(0.0, |v| v.0) + n.face.0 * T::FILE_COST);
        let as_is = round(collateral(&rec, s, ri.map_or(0.35, |i| clamp_occ(&s.rivals[i]))));
        let excess = max(0.0, as_is - claim);
        { let mut snap = TownSnap::new(s, p); let mut dv = DeskViews::new(p); playernotes::take_deed(s, &mut dv, p, &mut snap, &n, playernotes::DeedHow::Foreclosure); }
        if excess > 0.0 && s.holdings.get(&n.bbl).is_some() {
            s.cash = JsNum(s.cash.0 - excess);
            fund::log_books_deed(s, "bought", excess, &n.bbl, false);
            let h = s.holdings.get_mut(&n.bbl).unwrap();
            h.costBasis = JsNum(round(h.costBasis.0 + excess));
            if let Some(i) = ri { s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + excess); }
        }
        if let Some(ns) = s.notes.as_mut() { ns.retain(|x| x.id != n.id); }
        news(s, NewsItemKind::Deal, format!("Foreclosure sale · {}: you took the building with a credit bid of your loan.", n.address));
        sold += 1;
    }
    // your building under a workout in foreclosure
    let ws: Vec<Workout> = s.workouts.as_ref().map_or_else(Vec::new, |w| w.0.iter().map(|(_, x)| x.clone()).collect());
    for w in ws {
        if w.stage.as_str() != "foreclosure" || w.saleM.is_none_or(|m| m.0 > july) { continue; }
        let h = s.holdings.get(&w.bbl);
        let rec = { let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &w.bbl) };
        let has_debt = h.is_some_and(|h| loan_of(h).is_some() || mezz_of(h).is_some_and(|m| m.balance.0 > 0.0));
        let Some(rec) = rec.filter(|_| has_debt) else { continue };
        sell_yours(s, p, &rec, &w.bbl, false);
        sold += 1;
    }
    // a firm's building on a lender's notice
    let mut reo: Vec<(String, String, String)> = Vec::new();
    let fcls: Vec<BankForeclosure> = s.bankFcls.clone().unwrap_or_default();
    for f in fcls {
        if f.saleM.0 > july { continue; }
        let rec = { let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &f.bbl) };
        let ri = rival_ix(s, &f.firmId);
        let (Some(rec), Some(ri)) = (rec, ri) else { continue };
        if !has_deed(&s.rivals[ri], &f.bbl) || s.holdings.get(&f.bbl).is_some() { continue; }
        if s.listings.iter().any(|l| l.bbl == f.bbl) { continue; }
        let Some(row) = s.cityLoans.as_ref().and_then(|l| l.get(&f.bbl)).filter(|x| x.obligorId == f.firmId && x.heldBy.is_none()).cloned() else { continue };
        if !sell_a_firms(s, p, &rec, ri, &row) { reo.push((f.lender.clone(), f.bbl.clone(), f.firm.clone())); }
        sold += 1;
    }
    // a bank that took more than one building off the same borrower sells the book as one ticket (portfoliosale.ts)
    let mut by_lender: Vec<(String, Vec<String>, String)> = Vec::new();
    for (lender, bbl, borrower) in reo {
        match by_lender.iter_mut().find(|x| x.0 == lender) { Some(g) => g.1.push(bbl), None => by_lender.push((lender, vec![bbl], borrower)) }
    }
    for (lender, bbls, borrower) in by_lender { if bbls.len() >= 2 { super::portfolios::open_reo_portfolio(s, p, &lender, &bbls, Some(&borrower), None); } }
    if sold > 1 { news(s, NewsItemKind::Info, format!("July foreclosure auctions: {sold} building{} sold.", if sold == 1 { "" } else { "s" })); }
}

/// actions.ts transferGroundLeaseOffBook: the ground lease leaves with the fee, onto the city's book.
pub(super) fn transfer_ground_lease_off_book(s: &mut GameState, bbl: &str) {
    let Some(gl) = s.groundLeases.as_ref().and_then(|g| g.get(bbl)).cloned() else { return };
    s.cityGroundLeases.get_or_insert_with(JsMap::new).set(bbl, gl);
    if let Some(g) = s.groundLeases.as_mut() { g.remove(bbl); }
    if s.groundLeases.as_ref().is_some_and(|g| g.0.is_empty()) { s.groundLeases = None; }
    if let Some(h) = s.holdings.get_mut(bbl) { h.groundLeased = None; }
}

/// A firm's building sold for its loan: whether a bidder bought it (its lender did not).
fn sell_a_firms(s: &mut GameState, p: &P, rec: &ParcelRecord, ri: usize, row: &CityLoan) -> bool {
    let (bbl, lender, owed) = (row.bbl.clone(), row.lender.clone(), max(0.0, row.balance.0));
    let (rid, rname) = (s.rivals[ri].id.clone(), s.rivals[ri].name.clone());
    let (mark, (px, bid, winner)) = {
        let town = maturities::Town::new(s, p);
        let mark = town.read(s, |lp, _, _| appraise::conveyed_value(s, lp, rec, true, Some(mark::asset_grade(s, &s.rivals[ri], rec))));
        (mark, maturities::sold_for_debt(s, &town, rec, mark, owed))
    };
    let loan = bid.then(|| closing::AcqLoan::new(s, p, rec, px));
    s.rivals[ri].bbls.retain(|b| b != &bbl);
    { let mut r = s.rivals[ri].clone(); firmops::note_lost(s, &mut r, &bbl); s.rivals[ri] = r; }
    { let mut r = s.rivals[ri].clone(); firmops::forget_deed(Some(s), &mut r, &bbl); s.rivals[ri] = r; }
    rivaldebt::drop_deed(s, ri, &bbl);
    super::orphans::release_frame(s, &bbl, 0.0);
    if let Some(b) = s.bankFcls.as_mut() { b.retain(|x| x.bbl != bbl); }
    let reo = |basis: f64, loss: f64| insolvency::Reo { lender: lender.clone(), loan_basis: Some(min(mark, basis)), reserve: 0.0, reo_loss: loss, share: row.share.map(|v| v.0), kept: None };
    let buyer = if bid { insolvency::convey_foreclosed(s, p, rec, px, true, winner, &rname, mark, &reo(px, 0.0), loan) } else { None };
    // (a bidder that could not close paid nothing: the lender's own bid stands)
    let px = if buyer.is_some() { px } else { maturities::lenders_bid(mark, owed) };
    let (short, cost) = maturities::shortfall(s, owed, px, mark);
    let (unpaid, over) = if buyer.is_some() { (max(0.0, owed + cost - px), max(0.0, px - cost - owed)) } else { (short, 0.0) };
    let yours = if rivaltests::recourse(row) { short } else { 0.0 };
    let loss = unpaid - yours;
    let ask = if buyer.is_none() {
        insolvency::convey_foreclosed(s, p, rec, owed + cost - short, false, None, &rname, mark, &reo(owed + cost - short, loss), None);
        let li = s.listings.iter_mut().rev().find(|l| l.bbl == bbl).unwrap();
        if let Some(x) = li.reoSurplus.as_mut() { x.owner = format!("firm:{rid}"); }
        li.ask.0
    } else { 0.0 };
    if over > 0.0 { s.rivals[ri].cash = JsNum(s.rivals[ri].cash.0 + over); }
    if yours > 0.0 { rivaldebt::pay_shortfall(s, ri, &lender, &bbl, yours, 0.0); }
    let held = row.share.map_or(1.0, |v| v.0);
    if loss > 0.0 {
        rivaldebt::charge_lender_loss(s, &lender, loss * held, Some(rivaldebt::Who { borrower: rname.clone(), id: Some(rid), bbl: Some(bbl.clone()), cls: LossClass::Income, how: Some("foreclosure".into()), why: row.whyId.map(|v| v.0) }));
    }
    let (was, mut dflt) = (s.rivals[ri].creditRec.take(), row.dflt);
    s.rivals[ri].creditRec = rivaldebt::note_resolved(s, was, &mut dflt, owed * held, loss * held, false);
    let m = s.month;
    s.lastTradeM.get_or_insert_with(JsMap::new).set(&bbl, m);
    let whose = super::takeprivate::poss(&rname);
    let owes = if yours > 0.0 { format!(" {rname} guaranteed the loan and owes the {} shortfall.", money(yours)) } else { String::new() };
    news(s, NewsItemKind::Event, match &buyer {
        Some(b) => format!("{lender} foreclosed on {whose} building at {}. {b} bought it at auction for {}.{owes}", rec.address, money(px)),
        None => format!("{lender} took {whose} building at {} at auction on a credit bid. It is now REO, listed at {}.{owes}", rec.address, money(ask)),
    });
    buyer.is_some()
}

/// YOUR LOANS ON A BUILDING THAT GOES FOR WHAT IT OWES, sold at `px` or handed back. `senior` and `mezz`: what each lender is
/// owed, default interest included. `cost`: the sale's. `holes`: what the building leaves unpaid of each, the mezzanine lender's
/// first. `yours`: what of that you guaranteed. `price`: what it counts as sold for on your tax return.
pub(super) struct Stack { pub(super) bal: f64, senior: f64, mezz: f64, cost: f64, holes: (f64, f64), yours: (f64, f64), price: f64 }
impl Stack {
    pub(super) fn you_owe(&self) -> f64 { self.yours.0 + self.yours.1 }
    pub(super) fn lenders_lose(&self) -> f64 { self.holes.0 + self.holes.1 - self.you_owe() }
}
fn signed(l: Option<&Loan>) -> bool { l.is_some_and(|l| l.recourse == Some(true)) }
/// What is owed on the building: (the mortgage, the mezzanine loan), the open file's charges on the loan it is on.
fn claims(h: &Holding, w: Option<&Workout>) -> (f64, f64) {
    let of = |l: Option<&Loan>| l.map_or(0.0, |l| l.balance.0);
    let accrued = w.and_then(|w| w.accrued).map_or(0.0, |v| v.0);
    let bal = round(of(loan_of(h)) + of(mezz_of(h)) + accrued);
    let senior = if loan_of(h).is_some() { round(of(loan_of(h)) + if w.is_some_and(|w| w.junior == Some(true)) { 0.0 } else { accrued }) } else { 0.0 };
    (senior, bal - senior)
}
fn stack_at(s: &GameState, h: &Holding, w: Option<&Workout>, value: f64, bid: Option<f64>) -> Stack {
    let (senior, mezz) = claims(h, w);
    let bal = senior + mezz;
    let px = bid.unwrap_or_else(|| maturities::lenders_bid(value, bal));
    let (short, cost) = maturities::shortfall(s, bal, px, value);
    let unpaid = if bid.is_some() { max(0.0, bal + cost - px) } else { short };
    let split = |x: f64| { let j = min(x, max(0.0, mezz)); (x - j, j) };
    let (holes, owed) = (split(unpaid), split(short));
    let yours = (if signed(loan_of(h)) { owed.0 } else { 0.0 }, if signed(mezz_of(h)) { owed.1 } else { 0.0 });
    Stack { bal, senior, mezz, cost, holes, yours, price: max(px - cost, min(bal, max(px, value) - cost)) }
}
/// Handing a building back today: what it leaves of your loans, and your tax on the debt it clears.
pub(super) fn handed_back(s: &GameState, h: &Holding, w: Option<&Workout>, value: f64) -> (Stack, sale::Surrender) {
    let x = stack_at(s, h, w, value, None);
    let tax = tax_on(s, h, &x);
    (x, tax)
}
/// (none of a loan you guaranteed is forgiven, so none of it is income)
fn tax_on(s: &GameState, h: &Holding, x: &Stack) -> sale::Surrender { sale::surrender_tax(s, h, x.price, &[(x.senior, signed(loan_of(h))), (x.mezz, signed(mezz_of(h)))], 0.0, 0.0) }

/// YOUR BUILDING GOES FOR WHAT IT OWES, sold at its lender's foreclosure or handed back to it: by the same rule as a firm's
/// (`sell_a_firms`). At a sale the best bid over the lender's own takes it; handed back, nobody bids. Either way you owe the
/// shortfall on what you guaranteed, and only that is yours to pay: it used to go at whatever was owed on it, or up to 35% less
/// where its lender was short of capital, whatever the building was worth.
pub(super) fn sell_yours(s: &mut GameState, p: &P, rec: &ParcelRecord, bbl: &str, handed_back: bool) {
    let h = s.holdings.get(bbl).unwrap().clone();
    let value = { let mut snap = TownSnap::new(s, p); let mut dv = DeskViews::new(p); super::credit::owned_holding_value(s, &mut dv, p, &mut snap, &h) };
    if !handed_back {
        let (senior, mezz) = claims(&h, s.workouts.as_ref().and_then(|w| w.get(bbl)));
        let (px, bid, winner) = maturities::sold_for_debt(s, &maturities::Town::new(s, p), rec, value, senior + mezz);
        if bid {
            let before = s.clone();
            if settle_yours(s, p, rec, &h, value, Some((px, winner)), false) { return; }
            // (a bidder that could not close paid nothing: the lender's own bid stands)
            *s = before;
            super::credit::loc_memo_clear();
        }
    }
    settle_yours(s, p, rec, &h, value, None, handed_back);
}
/// Whether the sale stood: false where the high bidder did not close, with the state part changed.
fn settle_yours(s: &mut GameState, p: &P, rec: &ParcelRecord, h: &Holding, value: f64, sale: Option<(f64, Option<usize>)>, handed_back: bool) -> bool {
    let (bbl, address) = (rec.bbl.as_str(), rec.address.as_str());
    let w = s.workouts.as_ref().unwrap().get(bbl).unwrap().clone();
    let cash0 = s.cash.0;
    let x = stack_at(s, h, Some(&w), value, sale.map(|b| b.0));
    let px = sale.map_or_else(|| maturities::lenders_bid(value, x.bal), |b| b.0);
    let junior = w.junior == Some(true);
    // (what other banks took of the mortgage is their loss and their recovery)
    let shared = loan_of(h).and_then(|l| l.share);
    let holder = w.lender.clone();
    let loan_for = sale.map(|b| closing::AcqLoan::new(s, p, rec, b.0));
    let tax = tax_on(s, h, &x);
    sale::pay_surrender_tax(s, tax);
    // (what the building resells for over the debt is more of the same price, taxed the same)
    let (_, depr, rate) = sale::taxed_at(s, h, x.price);
    let kept = ReoSurplusKept { share: JsNum(sale::tax_share(s, h)), gain: JsNum(tax.gain), depr: JsNum(depr), rate: JsNum(rate) };
    // (yours, or yours and your fund's as the building was)
    let fund_share = if !fund::live(s) { 0.0 } else if h.fundOwned == Some(true) { 1.0 } else { fund::co_share_on(s, h) };
    let whose = match s.fund.as_ref().and_then(|f| f.val()).filter(|_| fund_share > 0.0) {
        Some(f) => format!("fund:{}:{}", crate::fmt::number_to_string(f.raisedM.0), crate::fmt::number_to_string(fund_share)),
        None => "player".to_string(),
    };
    let tax = tax.tax();
    let (to_sponsor, to_vehicle, _) = playerexit::route_proceeds(s, Some(h), if sale.is_some() { max(0.0, px - x.cost - x.bal) } else { 0.0 });
    let surplus = to_sponsor + to_vehicle;
    if surplus > 0.0 { s.cash = JsNum(s.cash.0 + surplus); fund::log_books_deed(s, "sold", surplus, bbl, false); }
    let senior_holder = loan_of(h).map_or_else(|| holder.clone(), playerloans::loan_lender);
    let mezz_holder = mezz_of(h).and_then(|m| m.holder.clone()).unwrap_or_else(|| "Cordage Debt Partners".to_string());
    let (you_pay, loss) = (x.you_owe(), (x.holes.0 - x.yours.0, x.holes.1 - x.yours.1));
    if you_pay > 0.0 { s.cash = JsNum(s.cash.0 - you_pay); fund::log_books_deed(s, "debtSvc", you_pay, bbl, false); }
    let who = |cls: LossClass| Some(rivaldebt::Who { borrower: "You".into(), id: Some("player".into()), bbl: Some(bbl.to_string()), cls, how: Some(if handed_back { "building handed back" } else { "auction" }.into()), why: None });
    if loss.0 > 0.0 { rivaldebt::charge_lender_loss(s, &senior_holder, rivaldebt::kept(loss.0, shared), who(LossClass::Income)); }
    if loss.1 > 0.0 { rivaldebt::charge_lender_loss(s, &mezz_holder, loss.1, who(LossClass::Junior)); }
    for (l, claim, lost) in [(loan_of(h), x.senior, loss.0), (mezz_of(h), x.mezz, loss.1)] {
        let (Some(l), true) = (l, claim > 0.0) else { continue };
        let (cr, mut d) = (s.creditRec.clone(), l.dflt);
        s.creditRec = rivaldebt::note_resolved(s, cr, &mut d, claim, lost, false);
    }
    {
        let mut ex: Exit = serde_json::from_value(serde_json::json!({ "bbl": bbl, "address": address, "boughtM": h.boughtM, "soldM": s.month, "price": px,
            "basis": h.costBasis, "gain": px - h.costBasis.0, "forced": true })).unwrap();
        { let mut snap = TownSnap::new(s, p); let mut dv = DeskViews::new(p); deedexit::settle_deed_payables_at_exit(s, &mut dv, p, &mut snap, bbl); }
        deedexit::close_deed_ledger(s, &mut ex);
        s.exits.push(ex);
    }
    let m = s.month;
    if handed_back {
        super::signing::record_property_event(s, bbl, PropertyEvent { m, kind: PropertyEventKind::Default, r#use: None, sf: None, floors: None,
            party: Some(holder.clone()), otherParty: None, amount: Some(JsNum(x.bal)), outcome: Some("Deed in lieu to the lender".into()) });
    }
    if s.groundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) { transfer_ground_lease_off_book(s, bbl); }
    let dep = deedexit::deposits_on(s.holdings.get(bbl).unwrap());
    super::signing::move_deposit(s, bbl, -dep);
    s.lastTradeM.get_or_insert_with(JsMap::new).set(bbl, m);
    deedexit::leave_deed_cond(s, bbl);
    s.holdings.remove(bbl);
    if let Some(w) = s.workouts.as_mut() { w.remove(bbl); }
    s.lois.retain(|l| l.bbl != bbl);
    // A FIRM THAT BOUGHT YOUR LOAN is its lender: paid at a sale, and with no bid over its own the building is its own, for what
    // the sale costs it and what a mezzanine lender behind it is due out of its price
    let holder_firm = loan_of(h).and_then(|l| l.holderFirmId.clone()).and_then(|id| s.rivals.iter().position(|r| r.id == id && r.failedM.is_none()));
    if let Some(fi) = holder_firm {
        let fid = s.rivals[fi].id.clone();
        let held = s.firmHeldLoans.as_mut().and_then(|v| v.iter_mut().find(|x| x.bbl == bbl && x.firmId == fid));
        let paid = held.as_ref().map(|x| x.paid.0);
        if let Some(l) = held { l.payoff = Some(JsNum(round(if sale.is_some() { x.senior - loss.0 } else { x.yours.0 - x.cost - (x.mezz - x.holes.1) }))); }
        if sale.is_none() {
            let r = &mut s.rivals[fi];
            super::seller::add_cost(r, bbl, paid.unwrap_or(px), m.0 > 0.0);
            r.bbls.push(bbl.to_string());
            r.heldSince.get_or_insert_with(JsMap::new).set(bbl, m);
            super::transfer::note_deal(r, bbl, m.0);
        }
    }
    let seller = super::privatecredit::firm_short(s);
    let mut buyer = None;
    let own = rivaldebt::kept(loss.0, shared);
    // THE LENDER THAT TAKES IT is out its loan and the sale's cost, less what it lost and what you paid it. The first lender takes it
    // for its own loan: what the building covers of a mezzanine loan waits for the resale, which pays the first lender before it, and
    // is on that lender's books till then. The mezzanine lender taking it has paid the first what the building covers of its loan
    let waits = if junior { 0.0 } else { max(0.0, x.mezz - x.holes.1) };
    let book = x.bal + x.cost - x.holes.0 - x.holes.1;
    let reo = insolvency::Reo { lender: holder.clone(), loan_basis: Some(min(value, book)), reserve: 0.0, reo_loss: if junior { 0.0 } else { loss.0 }, share: shared.filter(|_| !junior).map(|v| v.0), kept: Some(kept) };
    if let Some((px, winner)) = sale {
        buyer = insolvency::convey_foreclosed(s, p, rec, px, true, winner, &seller, value, &reo, loan_for);
        if buyer.is_none() { return false; }
    } else if holder_firm.is_none() {
        insolvency::convey_foreclosed(s, p, rec, book - waits, false, None, &seller, value, &reo, None);
        let left = s.listings.iter_mut().rev().find(|l| l.bbl == bbl).and_then(|l| l.reoSurplus.as_mut()).unwrap();
        left.owner = whose;
        // (then what was lost, the first loan's before the other's, to whoever paid it. The rest is the owner's)
        let first = if junior { vec![("player".to_string(), x.yours.0), (format!("bank:{senior_holder}"), own), ("x:other banks".into(), loss.0 - own)] } else { vec![(format!("mezz:{mezz_holder}"), waits)] };
        let second = [("player".to_string(), x.yours.1), (format!("bank:{mezz_holder}"), loss.1)];
        let juniors: Vec<ReoSurplusJuniorsItem> = first.into_iter().chain(second).filter(|x| x.1 > 0.0).map(|(to, amt)| ReoSurplusJuniorsItem { to, amt: JsNum(amt) }).collect();
        if !juniors.is_empty() { left.juniors = Some(juniors); }
    }
    playerexit::note_taken(s, bbl, &holder, cash0);
    let lost = loss.0 + loss.1;
    let (kind, amount) = if handed_back { (SponsorEventKind::Forced, 0.0) } else if you_pay > 0.0 { (SponsorEventKind::Deficiency, you_pay) } else { (SponsorEventKind::Seized, lost) };
    playerexit::mark_sponsor(s, kind, address, amount);
    playerexit::lenders_lost(s, &[(&senior_holder, own), (&mezz_holder, loss.1)]);
    let parts: Vec<String> = [(senior_holder.as_str(), own), ("other banks", loss.0 - own), (mezz_holder.as_str(), loss.1)].iter().filter(|x| x.1 > 0.0).map(|x| format!("{} {}", x.0, money(x.1))).collect();
    let mut tail = if you_pay > 0.0 { format!("You guaranteed the loan, so you owe the {} shortfall.{}", money(you_pay), if lost > 0.0 { format!(" Written off: {}.", parts.join(", ")) } else { String::new() }) }
        else if lost > 0.0 { format!("{}, so the {} shortfall is written off: {}.", if signed(loan_of(h)) || signed(mezz_of(h)) { "Your guarantee was not called" } else { "You did not guarantee the loan" }, money(lost), parts.join(", ")) }
        else if surplus > 0.0 { format!("The debt is repaid. Surplus to you: {}.", money(surplus)) }
        else { "The debt is repaid. If a resale brings more, the rest is yours.".into() };
    if tax > 0.0 { tail += &format!(" Tax on the debt cleared: {}.", money(tax)); }
    news(s, NewsItemKind::Warn, if handed_back { format!("Handed {address} back to {holder} (deed in lieu). It goes on your credit record. {tail}") }
        else if let Some(b) = buyer { format!("{holder} foreclosed on {address}. {b} bought it at auction for {}. {tail}", money(px)) }
        else { format!("{holder} took {address} at auction for {} on a credit bid. {tail}", money(px)) });
    true
}

/// auction.ts tickAuction: the banks' files, a funded reinstate, then August's settlement.
pub fn tick_auction(s: &mut GameState, p: &P) {
    tick_bank_foreclosures(s, p);
    { let mut snap = TownSnap::new(s, p); let mut dv = DeskViews::new(p); playerworkout::reinstate_funded_foreclosures(s, &mut dv, p, &mut snap); }
    if s.month.0 >= FIRST_SALE_M && s.month.0 % 12.0 == 7.0 { settle_foreclosures(s, p); }
}

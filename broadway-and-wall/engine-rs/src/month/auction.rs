//! auction.ts: FORECLOSURE SALES, with no courthouse auction (#1283). The banks notice sales on the street's
//! buildings and the borrowers who can, reinstate (`tickBankForeclosures`); a funded reinstate pulls your building
//! out (workout.ts `reinstateFundedForeclosures`); each August the files whose July has passed settle on the
//! foreclosing party's credit bid (`settleForeclosures`): your notes take their deeds, your buildings under a
//! workout go to their lenders (`yoursToLender`), and the banks' go to their REO desks.

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::lots::{self, TownSnap};
use super::streetmonth::DeskViews;
use super::tables as T;
use super::{deedexit, firmops, fund, holderbooks, mark, playerexit, playerloans, playernotes, playerworkout, rivaldebt, sale, value};

type P = JsMap<ParcelRecord>;

fn money(x: f64) -> String { super::demand::money(x) }
/// market.ts rrange on the econ stream.
fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * super::nation::draw(s, "econ") }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
fn clamp_occ(r: &Rival) -> f64 { max(0.15, min(0.95, r.occ.map_or(0.6, |v| v.0))) }
fn collateral(rec: &ParcelRecord, s: &GameState, occ: f64) -> f64 { super::networth::collateral_as_is(rec, &s.econ, occ) }
fn rival_ix(s: &GameState, id: &str) -> Option<usize> { s.rivals.iter().position(|r| r.id == id) }
fn lender_ix(s: &GameState, name: &str) -> Option<usize> { s.lenders.as_ref().and_then(|ls| ls.iter().position(|l| l.name == name)) }
fn has_deed(r: &Rival, bbl: &str) -> bool { r.bbls.iter().any(|b| b == bbl) }
fn loan_of(h: &Holding) -> Option<&Loan> { h.loan.val() }
fn mezz_of(h: &Holding) -> Option<&Loan> { h.mezz.as_ref().and_then(|m| m.val()) }

/// auction.ts tickBankForeclosures: the desks' files on the street, reinstated where the borrower can and should,
/// and at most one new notice a month (a desk files on its own loan in arrears, modifies it, or waits).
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
        let owed = s.cityLoans.as_ref().and_then(|l| l.get(&f.bbl)).is_some_and(|x| x.obligorId == f.firmId && x.heldBy.is_none()
            && (x.lender == f.lender || x.arrearsMs.map_or(0.0, |v| v.0) > 0.0));
        if !owed { s.bankFcls.as_mut().unwrap().remove(i); continue; }
        if s.rivals[ri].failedM.is_some() { continue; }
        let cure = max(1.0, round(f.debt.0 * 0.08));
        let r = &s.rivals[ri];
        let can_fund = r.cash.0 >= cure;
        let equity = collateral(&rec, s, clamp_occ(r)) - f.debt.0;
        let stress = r.stressMs.map_or(0.0, |v| v.0);
        if can_fund && (stress == 0.0 || equity > cure) {
            s.rivals[ri].cash = JsNum(s.rivals[ri].cash.0 - cure);
            s.bankFcls.as_mut().unwrap().remove(i);
            let rid = s.rivals[ri].id.clone();
            if let Some(row) = s.cityLoans.as_mut().and_then(|l| l.get_mut(&f.bbl)) {
                if row.lender == f.lender && row.obligorId == rid { row.arrearsMs = Some(JsNum(0.0)); }
            }
            let text = format!("{} paid ${}K to bring its loan at {} current. {} canceled the foreclosure sale.", s.rivals[ri].name, crate::fmt::to_fixed(cure / 1000.0, 0), rec.address, f.lender);
            news(s, NewsItemKind::Info, text);
        }
    }
    if s.bankFcls.as_ref().unwrap().len() >= 4 { return; }
    let lenders: Vec<usize> = (0..s.lenders.as_ref().map_or(0, |l| l.len())).collect();
    for li in lenders {
        let l = s.lenders.as_ref().unwrap()[li].clone();
        if l.failedM.is_some() { continue; }
        let rows: Vec<CityLoan> = s.cityLoans.as_ref().map_or_else(Vec::new, |m| m.0.iter().map(|(_, x)| x).filter(|x| {
            x.arrearsMs.map_or(0.0, |v| v.0) >= 3.0 && x.lender == l.name && x.heldBy.is_none()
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
        let Some(rec) = rec else { return };
        if rec.class.as_str() == "land" { return; }
        if row.balance.0 < 600_000.0 { return; }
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
                x.balance = JsNum(round(x.balance.0 + io_coupon / 12.0 * x.arrearsMs.map_or(0.0, |v| v.0)));
                x.arrearsMs = Some(JsNum(0.0));
                x.maturityM = JsNum(max(x.maturityM.0, month.0) + 12.0);
                x.modM = Some(month);
                rivaldebt::sync_debt(s, ri);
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
        return;
    }
}

/// auction.ts estimate: the flyer's number, a drive-by appraisal with no access to the roll.
fn estimate(s: &mut GameState, as_is: f64) -> f64 { round(as_is * rrange(s, 0.92, 1.08) / 10_000.0) * 10_000.0 }

/// auction.ts FIRST_SALE_M: the first sales settle the month after the third July.
pub const FIRST_SALE_M: f64 = 31.0;

/// auction.ts settleForeclosures: every file whose July has passed, settled on the foreclosing party's credit bid.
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
    // your building under a workout in foreclosure: the lender's credit bid takes it
    let ws: Vec<Workout> = s.workouts.as_ref().map_or_else(Vec::new, |w| w.0.iter().map(|(_, x)| x.clone()).collect());
    for w in ws {
        if w.stage.as_str() != "foreclosure" || w.saleM.is_none_or(|m| m.0 > july) { continue; }
        let h = s.holdings.get(&w.bbl);
        let rec = { let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &w.bbl) };
        let has_debt = h.is_some_and(|h| loan_of(h).is_some() || mezz_of(h).is_some_and(|m| m.balance.0 > 0.0));
        let Some(rec) = rec.filter(|_| has_debt) else { continue };
        let address = rec.address.clone();
        yours_to_lender(s, p, &rec, &w.bbl, &address);
        sold += 1;
    }
    // a firm's building on a lender's notice: the desk's credit bid takes it to REO
    let mut reo: Vec<(String, String, String)> = Vec::new();
    let fcls: Vec<BankForeclosure> = s.bankFcls.clone().unwrap_or_default();
    for f in fcls {
        if f.saleM.0 > july { continue; }
        let rec = { let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &f.bbl) };
        let ri = rival_ix(s, &f.firmId);
        let (Some(rec), Some(ri)) = (rec, ri) else { continue };
        if !has_deed(&s.rivals[ri], &f.bbl) || s.holdings.get(&f.bbl).is_some() { continue; }
        if s.listings.iter().any(|l| l.bbl == f.bbl) { continue; }
        let occ = clamp_occ(&s.rivals[ri]);
        let c = collateral(&rec, s, occ);
        let est = estimate(s, c);
        s.rivals[ri].bbls.retain(|b| b != &f.bbl);
        { let mut r = s.rivals[ri].clone(); firmops::note_lost(s, &mut r, &f.bbl); s.rivals[ri] = r; }
        { let mut r = s.rivals[ri].clone(); firmops::forget_deed(Some(s), &mut r, &f.bbl); s.rivals[ri] = r; }
        let row = s.cityLoans.as_ref().and_then(|l| l.get(&f.bbl)).cloned();
        let own = row.as_ref().is_some_and(|x| x.heldBy.is_none() && x.lender == f.lender);
        let held = row.as_ref().and_then(|x| x.share).map_or(1.0, |v| v.0);
        let loan_why = row.as_ref().and_then(|x| x.whyId).map(|v| v.0);
        let owed = rivaldebt::drop_deed(s, ri, &f.bbl);
        super::orphans::release_frame(s, &f.bbl, 0.0);
        if let Some(b) = s.bankFcls.as_mut() { b.retain(|x| x.bbl != f.bbl); }
        let lst = round(est * rrange(s, 0.78, 0.9) / 1000.0) * 1000.0;
        let reo_loss = if own { max(0.0, owed - lst) } else { 0.0 };
        let rname = s.rivals[ri].name.clone();
        let rid = s.rivals[ri].id.clone();
        if reo_loss > 0.0 {
            rivaldebt::charge_lender_loss(s, &f.lender, reo_loss * held, Some(rivaldebt::Who { borrower: rname.clone(), id: Some(rid.clone()), bbl: Some(f.bbl.clone()),
                cls: if rec.class.as_str() == "land" { LossClass::Land } else { LossClass::Income }, how: Some("foreclosure".into()), why: loan_why }));
        }
        s.listings.retain(|x| x.bbl != f.bbl);
        let reserve = { let mk = super::land::market_of(&s.econ); let lp = value::LandPx::new(&s.econ, mk.as_ref()); holderbooks::reo_reserve(s, &lp, &rec, &f.bbl, &f.lender, f.debt.0, est, lst) };
        let exp = s.month.0 + round(rrange(s, 8.0, 14.0));
        let mut v = serde_json::json!({ "bbl": f.bbl, "ask": lst, "listedM": s.month, "expiresM": exp, "distress": true, "reserve": reserve,
            "receiverFor": f.lender, "reason": "receiver" });
        v["reoSurplus"] = serde_json::json!({ "claim": max(0.0, owed), "owner": format!("firm:{rid}") });
        let mut li: Listing = serde_json::from_value(v).unwrap();
        // numbers set on the struct: a NaN (an as-is value on a market that cannot price it) stays as TypeScript's null
        li.ask = JsNum(lst); li.reserve = Some(JsNum(reserve));
        if own { li.loanBasis = Some(JsNum(min(est, max(0.0, owed)))); li.mark = Some(JsNum(est)); li.reoBook = Some(JsNum(min(lst, max(0.0, owed)))); li.reoLoss = Some(JsNum(reo_loss)); li.reoShare = Some(JsNum(held)); }
        s.listings.push(li);
        let m = s.month;
        s.lastTradeM.get_or_insert_with(JsMap::new).set(&f.bbl, m);
        news(s, NewsItemKind::Event, format!("{} took {} building at {} at auction on a credit bid. It is now REO, listed at {}.", f.lender, super::takeprivate::poss(&rname), rec.address, money(lst)));
        reo.push((f.lender.clone(), f.bbl.clone(), f.firm.clone()));
        sold += 1;
    }
    // a bank that took more than one building off the same borrower sells the book as one ticket (portfoliosale.ts)
    let mut by_lender: Vec<(String, Vec<String>, String)> = Vec::new();
    for (lender, bbl, borrower) in reo {
        match by_lender.iter_mut().find(|x| x.0 == lender) { Some(g) => g.1.push(bbl), None => by_lender.push((lender, vec![bbl], borrower)) }
    }
    for (lender, bbls, borrower) in by_lender { if bbls.len() >= 2 { super::portfolios::open_reo_portfolio(s, p, &lender, &bbls, Some(&borrower), None); } }
    if sold > 1 { news(s, NewsItemKind::Info, format!("July foreclosure auctions: {sold} building{} taken by the lenders.", if sold == 1 { "" } else { "s" })); }
}

/// actions.ts transferGroundLeaseOffBook: the ground lease leaves with the fee, onto the city's book.
pub(super) fn transfer_ground_lease_off_book(s: &mut GameState, bbl: &str) {
    let Some(gl) = s.groundLeases.as_ref().and_then(|g| g.get(bbl)).cloned() else { return };
    s.cityGroundLeases.get_or_insert_with(JsMap::new).set(bbl, gl);
    if let Some(g) = s.groundLeases.as_mut() { g.remove(bbl); }
    if s.groundLeases.as_ref().is_some_and(|g| g.0.is_empty()) { s.groundLeases = None; }
    if let Some(h) = s.holdings.get_mut(bbl) { h.groundLeased = None; }
}

/// A firm that holds your loan keeps the building it gets for it, at what it paid for the loan (`price` where that is not known).
/// False where a lender holds the loan.
pub(super) fn note_firm_takes(s: &mut GameState, h: &Holding, bbl: &str, price: f64) -> bool {
    let Some(fi) = loan_of(h).and_then(|l| l.holderFirmId.clone()).and_then(|id| s.rivals.iter().position(|r| r.id == id && r.failedM.is_none())) else { return false };
    let fid = s.rivals[fi].id.clone();
    let paid = s.firmHeldLoans.as_ref().and_then(|v| v.iter().find(|x| x.bbl == bbl && x.firmId == fid)).map(|x| x.paid.0);
    let month = s.month.0;
    let r = &mut s.rivals[fi];
    super::seller::add_cost(r, bbl, paid.unwrap_or(price), month > 0.0);
    r.bbls.push(bbl.to_string());
    r.heldSince.get_or_insert_with(JsMap::new).set(bbl, JsNum(month));
    super::transfer::note_deal(r, bbl, month);
    if paid.is_some() { if let Some(x) = s.firmHeldLoans.as_mut().and_then(|v| v.iter_mut().find(|x| x.bbl == bbl && x.firmId == fid)) { x.payoff = Some(JsNum(0.0)); } }
    true
}

/// auction.ts yoursToLender: your building to its lender on its credit bid; the net pays the senior then the
/// junior, a guarantee follows its note, and the desk lists its REO (or a firm holding your paper books the deed).
fn yours_to_lender(s: &mut GameState, p: &P, rec: &ParcelRecord, bbl: &str, address: &str) {
    let w = s.workouts.as_ref().unwrap().get(bbl).unwrap().clone();
    let h = s.holdings.get(bbl).unwrap().clone();
    let cash0 = s.cash.0;
    let senior_bal = loan_of(&h).map_or(0.0, |l| l.balance.0);
    let mezz_bal = mezz_of(&h).map_or(0.0, |m| m.balance.0);
    let accrued = w.accrued.map_or(0.0, |v| v.0);
    let junior = w.junior == Some(true);
    let bal = round(senior_bal + mezz_bal + accrued);
    let holder = w.lender.clone();
    let pressure = super::firmops::lender_pressure(s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == holder));
    let gross = round(round(bal * (1.0 - 0.35 * pressure)));
    let senior_claim = if loan_of(&h).is_some() { round(senior_bal + if junior { 0.0 } else { accrued }) } else { 0.0 };
    let mezz_claim = bal - senior_claim;
    let net = sale::auction_net(gross, s);
    let shortfall = max(0.0, bal - net);
    let tax = sale::surrender_tax(s, &h, net, &[(senior_claim, loan_of(&h).is_some_and(|l| l.recourse == Some(true))), (mezz_claim, mezz_of(&h).is_some_and(|m| m.recourse == Some(true)))], 0.0, 0.0);
    sale::pay_surrender_tax(s, tax);
    // (what the building resells for over the debt is more of the same price, taxed the same)
    let (_, depr, rate) = sale::taxed_at(s, &h, net);
    let kept = serde_json::json!({ "share": 1.0 - sale::partner_share(s, &h), "gain": JsNum(tax.gain), "depr": JsNum(depr), "rate": rate });
    let tax = tax.tax();
    let (to_sponsor, to_vehicle, _) = playerexit::route_proceeds(s, Some(&h), max(0.0, net - bal));
    let surplus = to_sponsor + to_vehicle;
    if surplus > 0.0 { s.cash = JsNum(s.cash.0 + surplus); fund::log_books_deed(s, "sold", surplus, bbl, false); }
    let mezz_hole = min(shortfall, max(0.0, mezz_claim));
    let senior_hole = shortfall - mezz_hole;
    let senior_holder = loan_of(&h).map_or_else(|| holder.clone(), playerloans::loan_lender);
    let mezz_holder = mezz_of(&h).and_then(|m| m.holder.clone()).unwrap_or_else(|| "Cordage Debt Partners".to_string());
    let loan_rec = loan_of(&h).is_some_and(|l| l.recourse == Some(true));
    let mezz_rec = mezz_of(&h).is_some_and(|m| m.recourse == Some(true));
    let you_pay = (if senior_hole > 0.0 && loan_rec { senior_hole } else { 0.0 }) + (if mezz_hole > 0.0 && mezz_rec { mezz_hole } else { 0.0 });
    let recourse = you_pay > 0.0;
    if you_pay > 0.0 { s.cash = JsNum(s.cash.0 - you_pay); fund::log_books_deed(s, "debtSvc", you_pay, bbl, false); }
    let who = |cls: LossClass| Some(rivaldebt::Who { borrower: "You".into(), id: Some("player".into()), bbl: Some(bbl.to_string()), cls, how: Some("auction".into()), why: None });
    if senior_hole > 0.0 && !loan_rec { rivaldebt::charge_lender_loss(s, &senior_holder, senior_hole, who(LossClass::Income)); }
    if mezz_hole > 0.0 && !mezz_rec { rivaldebt::charge_lender_loss(s, &mezz_holder, mezz_hole, who(LossClass::Junior)); }
    if let Some(loan) = loan_of(&h) {
        let mut d = s.holdings.get(bbl).and_then(|x| loan_of(x)).and_then(|l| l.dflt);
        let cr = s.creditRec.clone();
        s.creditRec = rivaldebt::note_resolved(s, cr, &mut d, senior_claim, if loan.recourse == Some(true) { 0.0 } else { senior_hole }, false);
        if let Some(l) = s.holdings.get_mut(bbl).and_then(|x| x.loan.val_mut()) { l.dflt = d; }
    }
    if let Some(m) = mezz_of(&h) {
        if mezz_claim > 0.0 {
            let mut d = s.holdings.get(bbl).and_then(|x| mezz_of(x)).and_then(|l| l.dflt);
            let cr = s.creditRec.clone();
            s.creditRec = rivaldebt::note_resolved(s, cr, &mut d, mezz_claim, if m.recourse == Some(true) { 0.0 } else { mezz_hole }, false);
            if let Some(l) = s.holdings.get_mut(bbl).and_then(|x| x.mezz.as_mut().and_then(|m| m.val_mut())) { l.dflt = d; }
        }
    }
    let mut parts: Vec<String> = Vec::new();
    if senior_hole > 0.0 && !loan_rec { parts.push(format!("{senior_holder} {}", money(senior_hole))); }
    if mezz_hole > 0.0 && !mezz_rec { parts.push(format!("{mezz_holder} {}{}", money(mezz_hole), if senior_hole > 0.0 { " (first loss)" } else { "" })); }
    let lender_loss = parts.join(", ");
    let not_called = if loan_rec || mezz_rec { "Your guarantee was not called (the loss fell on the loan you did not guarantee)" } else { "You did not guarantee the loan" };
    {
        let h_now = s.holdings.get(bbl).unwrap().clone();
        let mut ex: Exit = serde_json::from_value(serde_json::json!({ "bbl": bbl, "address": address, "boughtM": h_now.boughtM, "soldM": s.month, "price": gross,
            "basis": h_now.costBasis, "gain": gross - h_now.costBasis.0, "forced": true })).unwrap();
        { let mut snap = TownSnap::new(s, p); let mut dv = DeskViews::new(p); deedexit::settle_deed_payables_at_exit(s, &mut dv, p, &mut snap, bbl); }
        deedexit::close_deed_ledger(s, &mut ex);
        s.exits.push(ex);
    }
    if !note_firm_takes(s, &h, bbl, gross) {
        let ohv = { let h_now = s.holdings.get(bbl).unwrap().clone(); let mut snap = TownSnap::new(s, p); let mut dv = DeskViews::new(p); super::credit::owned_holding_value(s, &mut dv, p, &mut snap, &h_now) };
        let est = estimate(s, ohv);
        let lst = round(est * rrange(s, 0.78, 0.9) / 1000.0) * 1000.0;
        let senior = loan_of(&h).is_some() && !junior;
        let claim = if senior { senior_claim } else { mezz_claim };
        let recovered = if senior { min(senior_claim, net) } else { max(0.0, net - senior_claim) };
        let hole = if senior { if loan_rec { 0.0 } else { senior_hole } } else if mezz_rec { 0.0 } else { mezz_hole };
        let book = if lender_ix(s, &holder).is_some() { max(0.0, min(claim, recovered)) } else { 0.0 };
        let surplus_of = if senior {
            let juniors: Vec<serde_json::Value> = if mezz_claim > 0.0 && mezz_hole > 0.0 { vec![serde_json::json!({ "to": if mezz_rec { "player".to_string() } else { format!("bank:{mezz_holder}") }, "amt": mezz_hole })] } else { vec![] };
            serde_json::json!({ "claim": senior_claim, "juniors": juniors, "owner": "player", "kept": kept })
        } else { serde_json::json!({ "claim": bal, "owner": "player", "kept": kept }) };
        s.listings.retain(|x| x.bbl != bbl);
        let reserve = { let mk = super::land::market_of(&s.econ); let lp = value::LandPx::new(&s.econ, mk.as_ref()); holderbooks::reo_reserve(s, &lp, rec, bbl, &holder, bal, est, lst) };
        let exp = s.month.0 + round(rrange(s, 8.0, 14.0));
        let mut v = serde_json::json!({ "bbl": bbl, "ask": lst, "listedM": s.month, "expiresM": exp, "distress": true, "reserve": reserve, "receiverFor": holder, "reason": "receiver" });
        v["reoSurplus"] = surplus_of;
        let mut li: Listing = serde_json::from_value(v).unwrap();
        li.ask = JsNum(lst); li.reserve = Some(JsNum(reserve));
        if book > 0.0 { li.loanBasis = Some(JsNum(min(est, claim))); li.mark = Some(JsNum(est)); li.reoBook = Some(JsNum(book)); li.reoLoss = Some(JsNum(hole)); li.reoShare = Some(JsNum(1.0)); }
        s.listings.push(li);
    }
    if s.groundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) { transfer_ground_lease_off_book(s, bbl); }
    let dep = deedexit::deposits_on(s.holdings.get(bbl).unwrap());
    super::signing::move_deposit(s, bbl, -dep);
    let m = s.month;
    s.lastTradeM.get_or_insert_with(JsMap::new).set(bbl, m);
    deedexit::leave_deed_cond(s, bbl);
    s.holdings.remove(bbl);
    if let Some(w) = s.workouts.as_mut() { w.remove(bbl); }
    s.lois.retain(|l| l.bbl != bbl);
    playerexit::note_taken(s, bbl, &holder, cash0);
    playerexit::mark_sponsor(s, if recourse { SponsorEventKind::Deficiency } else { SponsorEventKind::Seized }, address, if recourse { you_pay } else { shortfall });
    playerexit::lenders_lost(s, &[(&senior_holder, if loan_rec { 0.0 } else { senior_hole }), (&mezz_holder, if mezz_rec { 0.0 } else { mezz_hole })]);
    let tail = if shortfall > 0.0 {
        if recourse { format!("You guaranteed the loan, so {} of the {} shortfall is charged to you.{}", money(you_pay), money(shortfall), if lender_loss.is_empty() { String::new() } else { format!(" Written off: {lender_loss}.") }) }
        else { format!("{not_called}, so the {} shortfall is written off: {lender_loss}.", money(shortfall)) }
    } else { format!("The debt is repaid. Surplus to you: {}.", money(surplus)) };
    let tail = if tax > 0.0 { format!("{tail} Tax on the debt cleared: {}.", money(tax)) } else { tail };
    news(s, NewsItemKind::Warn, format!("{holder} took {address} at auction for {} on a credit bid. {tail}", money(gross)));
}

/// auction.ts tickAuction: the banks' files, a funded reinstate, then August's settlement.
pub fn tick_auction(s: &mut GameState, p: &P) {
    tick_bank_foreclosures(s, p);
    { let mut snap = TownSnap::new(s, p); let mut dv = DeskViews::new(p); playerworkout::reinstate_funded_foreclosures(s, &mut dv, p, &mut snap); }
    if s.month.0 >= FIRST_SALE_M && s.month.0 % 12.0 == 7.0 { settle_foreclosures(s, p); }
}

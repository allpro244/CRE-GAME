//! THE PACKAGE MARKET (portfoliosale.ts `tickPortfolios`): each book on the tape keeps only what its seller still
//! owns; it clears at the best whole-book bid over its floor (propmarket.ts packageBids) or walks its price; a
//! receiver cuts every quarter and at last breaks the book up; and a firm that fails this month hands its whole book
//! to the desk that financed most of it (rivals.ts `receiverDeskFor`, `openReoPortfolio`). With `grossOf`,
//! rivals.ts `notePackage` and lenders.ts `settleReoSale`. Each is the TypeScript function of the same name, line
//! for line. Two pieces are other sessions': actions.ts `acceptSaleOffer` (sales.rs) and rivalDebt.ts
//! `financePackage` (package.rs).
use crate::fmt::to_fixed;
use crate::jsnum::{max, min, round};
use crate::state::types::{GameState, Listing, NewsItem, NewsItemKind, ParcelRecord, PortfolioListing};
use crate::state::{JsMap, JsNum};
use super::{firmops, land, lots, mark, room, value};
use super::tables as T;

type P = JsMap<ParcelRecord>;
/// portfoliosale.ts money (its own: millions to one place, thousands with no separator), as takeprivate.ts.
fn money(x: f64) -> String { super::takeprivate::money(x) }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) { s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None }); }
fn owner_ix(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * super::nation::draw(s, "econ") }

/// lenders.ts SELL_COSTS: broker and closing on a desk's REO sale.
const SELL_COSTS: f64 = 0.03;

/// rivalDebt.ts financePackage: the winner's debt on the book, deed by deed (package.rs).
fn finance_package(s: &mut GameState, w: usize, debt: f64, marks: &[(String, f64, f64, Option<&'static str>, super::quote::Reading<'static>)]) {
    let items: Vec<(&str, f64, f64, Option<&str>, super::quote::Reading)> = marks.iter().map(|(b, v, n, k, c)| (b.as_str(), *v, *n, *k, *c)).collect();
    super::package::finance_package(s, w, debt, &items);
}
/// actions.ts acceptSaleOffer on a copy (sales.rs works in place and restores on Err): Ok(state after) or Err.
fn accept_sale_offer(s: &GameState, p: &P, bbl: &str) -> Result<GameState, String> {
    let mut n = s.clone();
    super::sales::accept_sale_offer(&mut n, p, bbl).map(|_| n)
}

/// portfoliosale.ts grossOf: what each deed is worth on its own (mark.rs deed_value), added up.
pub fn gross_of(s: &GameState, p: &P, bbls: &[String]) -> f64 {
    let mk = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    let mut sn = lots::TownSnap::new(s, p);
    let mut v = 0.0;
    for b in bbls { if let Some(rec) = lots::resolve_rec(p, s, &mut sn, b) { v += mark::deed_value(s, &lp, &rec); } }
    v
}
/// The values a package's one price is split by, deed by deed: gross_of's, at least a dollar each.
pub fn split_values(s: &GameState, p: &P, bbls: &[String]) -> Vec<(String, f64)> {
    let mk = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    let mut sn = lots::TownSnap::new(s, p);
    bbls.iter().map(|b| (b.clone(), lots::resolve_rec(p, s, &mut sn, b).map_or(1.0, |rec| max(1.0, mark::deed_value(s, &lp, &rec))))).collect()
}

/// auction.ts REO_SELL_COSTS.
const REO_SELL_COSTS: f64 = 0.03;
/// WHOEVER A BUILDING WENT TO HAS IT FOR SALE THE SAME MONTH: the lender you handed it to, your old fund's trust, a deal's
/// investors. It is theirs until a firm or you buy it (listings.rs puts it up again each time its listing runs out). With nobody
/// named on it the register gave it to a private owner who never paid for it, and wrote that owner a new loan.
/// `owed`: what its sale has to pay before they see a dollar. They wait for a price that pays it while the building is worth more.
pub fn held_for_sale(s: &GameState, p: &P, rec: &ParcelRecord, holder: &str, worth: f64, owed: f64, surplus: crate::state::types::ReoSurplus) -> Listing {
    let ask = super::streetloans::reo_ask(worth);
    let reserve = {
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        // (owing nothing, the least they take is what a court's sale would bring)
        super::holderbooks::reo_reserve(s, &lp, rec, &rec.bbl, holder, if owed > 0.0 { owed } else { worth }, worth, ask)
    };
    let mut li: Listing = serde_json::from_value(serde_json::json!({ "bbl": rec.bbl, "ask": 0, "listedM": s.month, "expiresM": s.month.0 + super::firmops::reo_term(s, holder),
        "distress": true, "receiverFor": holder, "reason": "receiver" })).expect("a listing");
    // (the numbers on the struct: a NaN is JSON's null)
    (li.ask, li.reserve, li.mark, li.reoSurplus) = (JsNum(ask), Some(JsNum(reserve)), Some(JsNum(round(worth))), Some(surplus));
    if owed > 0.0 { li.loanBasis = Some(JsNum(min(worth, owed))); }
    li
}

/// WHO IS SELLING A BUILDING THAT ONLY ITS LENDERS HAVE A CLAIM ON, by itself or in a package: (the building, the lender, trust or
/// receiver). It is theirs until it sells, and no private owner's. (A firm's that its lender is selling is the firm's until then.)
pub fn lenders_sales(s: &GameState) -> impl Iterator<Item = (&str, &str)> {
    s.listings.iter().filter_map(|l| Some((l.bbl.as_str(), l.receiverFor.as_deref()?)))
        .chain(s.portfolios.iter().flatten().filter(|pf| pf.reo == Some(true)).filter_map(|pf| Some((pf.sellerLender.as_deref()?, &pf.bbls))).flat_map(|(who, bbls)| bbls.iter().map(move |b| (b.as_str(), who))))
        .filter(|x| !x.1.is_empty())
}
pub fn sells_for<'a>(s: &'a GameState, bbl: &str) -> Option<&'a str> { lenders_sales(s).find(|x| x.0 == bbl).map(|x| x.1) }

/// A LOAN STILL OWED ON A BUILDING FOR SALE: a fund's trust takes its buildings with their mortgages (winddown.rs), the lender you handed
/// a building to takes it under any second loan (playerworkout.rs), and its listing says what each lender is owed, "loan:" the first
/// loan and "mezz:" the second. It is on the lender's books until the sale pays it. A "bank:" has written its part off already, and
/// only gets some of it back.
fn still_owed(to: &str) -> Option<(&str, bool)> { to.strip_prefix("loan:").map(|l| (l, false)).or_else(|| to.strip_prefix("mezz:").map(|l| (l, true))) }
/// Those loans: (the building, who is selling it, the lender, whether it is a second loan, the balance).
pub fn owed_till_sold(s: &GameState) -> impl Iterator<Item = (&str, &str, &str, bool, f64)> {
    s.listings.iter().filter_map(|l| Some((l.bbl.as_str(), l.receiverFor.as_deref().unwrap_or(""), l.reoSurplus.as_ref()?.juniors.as_ref()?)))
        .flat_map(|(b, who, js)| js.iter().filter_map(move |j| still_owed(&j.to).map(|(l, second)| (b, who, l, second, j.amt.0))))
}

/// auction.ts settleReoSurplus: what an REO's sale clears over the desk's claim goes to the junior liens in priority,
/// then the former owner. A loan still owed is paid off here, and what the sale is short of it is its lender's loss.
pub fn settle_reo_surplus(s: &mut GameState, bbl: &str, x: Option<&crate::state::types::ReoSurplus>, price: f64) {
    let Some(x) = x else { return };
    let mut rest = round(price * (1.0 - REO_SELL_COSTS) - x.claim.0);
    if !(rest > 0.0) { rest = 0.0; }
    for j in x.juniors.iter().flatten() {
        let amt = min(rest, round(j.amt.0));
        if let Some((lender, second)) = still_owed(&j.to) {
            // (the trust's loans, or yours on a building you handed back)
            let (borrower, id) = if x.owner == "x:investors" { ("your old fund's trust", None) } else { ("You", Some("player".to_string())) };
            super::rivaldebt::charge_lender_loss(s, lender, round(j.amt.0) - amt, Some(super::rivaldebt::Who { borrower: borrower.into(), id, bbl: Some(bbl.to_string()),
                cls: if second { crate::state::types::LossClass::Junior } else { crate::state::types::LossClass::Income }, how: Some("sold for less than its loan".into()), why: None }));
        } else if amt > 0.0 { pay_surplus(s, &j.to, amt, bbl, None); }
        rest -= amt;
    }
    if rest > 0.0 { pay_surplus(s, &x.owner, rest, bbl, x.kept.as_ref()); }
}
/// Sold for nobody in town: a trust's investors, a deal's, a receiver ("x:"). Who its listing names is not a lender.
pub fn wound_up(li: &Listing) -> Option<&str> { li.receiverFor.as_deref().filter(|_| li.reoSurplus.as_ref().is_some_and(|x| x.owner.starts_with("x:"))) }
/// Who the rest of the price goes to: you, you and your fund ("fund:", the month it was raised and its share of the building), a
/// firm, a private owner, a lender. Anyone else is out of town.
fn pay_surplus(s: &mut GameState, to: &str, amt: f64, bbl: &str, kept: Option<&crate::state::types::ReoSurplusKept>) {
    let your_fund = to.strip_prefix("fund:").and_then(|x| x.split_once(':'));
    if to == "player" || your_fund.is_some() {
        let all = amt;
        let amt = kept.map_or(amt, |k| round(amt * k.share.0));
        let fund_part = your_fund.map_or(0.0, |(_, share)| round(all * share.parse::<f64>().unwrap_or(0.0)));
        let cash = if your_fund.is_some() { all - fund_part } else { amt };
        // (a fund that has ended has paid everyone out: its part of what comes in after that is its investors', out of town)
        let ended = your_fund.is_some_and(|(raised, _)| !(super::fund::live(s) && crate::fmt::number_to_string(super::fund::fm(s).raisedM.0) == raised));
        if ended && !(cash > 0.0) { return; }
        if your_fund.is_some() && !ended { super::fund::deed_surplus(s, fund_part); }
        // (what is taxed as yours: with the fund alive, your share of its part too)
        let amt = if ended { cash } else { amt };
        if cash > 0.0 {
            s.cash = JsNum(s.cash.0 + cash);
            super::fund::log_books_settled(s, "sold", cash, bbl);
        }
        // (more of the same sale's price, taxed as the rest of it was. A loss on the sale is on that year's return already: what
        // comes back of it is a gain)
        let tax = kept.map_or(0.0, |k| { let was = max(0.0, k.gain.0); max(0.0, super::sale::gain_tax(was + amt, k.depr.0, k.rate.0) - super::sale::gain_tax(was, k.depr.0, k.rate.0)) });
        if tax > 0.0 {
            s.cash = JsNum(s.cash.0 - tax);
            s.taxesPaid = JsNum(s.taxesPaid.0 + tax);
            super::fund::log_books(s, "taxes", tax);
        }
        if kept.is_some() { super::sale::note_sale_tax(s, amt, tax); }
        let m = s.month;
        // (on the record of the sale it is the rest of: the card, the income statement and the history read it there)
        let at = s.exits.iter_mut().rev().find(|e| e.bbl == bbl && e.forced == Some(true)).map(|e| {
            let was = e.resold.unwrap_or(crate::state::types::ExitResold { m, cash: JsNum(0.0), tax: JsNum(0.0) });
            if cash > 0.0 { e.resold = Some(crate::state::types::ExitResold { m, cash: JsNum(was.cash.0 + cash), tax: JsNum(was.tax.0 + tax) }); }
            e.address.clone()
        });
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text: format!("{} resold: {} over the debt paid to you{}{}.", at.unwrap_or_else(|| "A foreclosed building".into()), super::demand::money(if cash > 0.0 { cash } else { all }), if cash > 0.0 { "" } else { "r fund" }, if tax > 0.0 { format!(", less {} tax", super::demand::money(tax)) } else { String::new() }), bbl: None, why: None, lease: None });
        return;
    }
    if let Some(id) = to.strip_prefix("firm:") {
        let Some(r) = s.rivals.iter_mut().find(|x| x.id == id) else { return };
        if r.failedM.is_some() { r.distributed = Some(JsNum(r.distributed.map_or(0.0, |v| v.0) + amt)); return; }
        r.cash = JsNum(r.cash.0 + amt);
        return;
    }
    if let Some(id) = to.strip_prefix("holder:") {
        let cash = s.holderCash.get_or_insert_with(JsMap::new);
        let was = cash.get(id).map_or(0.0, |v| v.0);
        cash.set(id, JsNum(was + amt));
        // (put by, as what any sale leaves an owner is)
        let near = lots::with_parcels(|p| p.get(bbl).map(|r| r.district.clone()));
        super::privatebuyers::bank(s, id, near.as_deref());
        return;
    }
    if let Some(name) = to.strip_prefix("bank:") {
        super::deadfirm::credit_lender_recovery(s, name, amt, crate::state::types::LossClass::Junior);
    }
}

/// lenders.ts settleReoSale: a desk's REO sale trues its charge-off up (a loss under the book, a recovery over it).
/// The book is never over what the desk was owed: a building worth more than its debt can sell under its value and
/// still repay the loan in full.
pub fn settle_reo_sale(s: &mut GameState, bbl: &str, receiver_for: Option<&str>, reo_book: Option<f64>, reo_loss: Option<f64>, reo_share: Option<f64>, price: f64) {
    let Some(lender) = receiver_for.filter(|x| !x.is_empty()) else { return };
    let Some(book) = reo_book.filter(|b| *b > 0.0) else { return };
    let share = reo_share.unwrap_or(1.0);
    let gap = (book - price * (1.0 - SELL_COSTS)) * share;
    if gap > 0.0 {
        super::rivaldebt::charge_lender_loss(s, lender, round(gap), Some(super::rivaldebt::Who { borrower: "a building it had taken back".into(), id: None, bbl: Some(bbl.to_string()),
            cls: crate::state::types::LossClass::Income, how: Some("sold below its book value".into()), why: None }));
    } else if gap < 0.0 {
        super::deadfirm::credit_lender_recovery(s, lender, min(-gap, reo_loss.unwrap_or(0.0) * share), crate::state::types::LossClass::Income);
    }
}

/// rivals.ts notePackage: the package's deeds stay in the team's hands until it has worked them all.
pub(crate) fn note_package(s: &mut GameState, w: usize, bbls: &[String], month: f64) {
    if s.rivals[w].builderProf.is_some() || bbls.is_empty() { return; }
    let (_, slots) = room::staff_of(s, &s.rivals[w]);
    let to = month + T::DEAL_WORK_M * (bbls.len() as f64 / slots).ceil();
    let r = &mut s.rivals[w];
    if r.deals.is_none() {
        // dealLog: the deeds held, each a deal worked from the month it was bought
        let items: Vec<serde_json::Value> = r.heldSince.iter().flat_map(|h| h.0.iter()).map(|(b, m)| serde_json::json!({ "m": m, "to": JsNum(m.0 + T::DEAL_WORK_M), "bbl": b })).collect();
        r.deals = Some(serde_json::from_value(serde_json::Value::Array(items)).expect("deal log"));
    }
    for d in r.deals.as_mut().unwrap().iter_mut() { if d.m.0 == month && bbls.contains(&d.bbl) { d.to = JsNum(to); } }
}

/// rivals.ts receiverDeskFor: the desk with the largest piece of a failed firm's book, and what the firm owes.
fn receiver_desk_for(s: &GameState, p: &P, ri: usize) -> (String, f64) {
    let r = &s.rivals[ri];
    let mk = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    let mut sn = lots::TownSnap::new(s, p);
    let mut by: Vec<(String, f64)> = Vec::new();
    for bbl in &r.bbls {
        let Some(rec) = lots::resolve_rec(p, s, &mut sn, bbl) else { continue };
        let v = mark::mark_value(s, &lp, r, &rec, false);
        let d = super::workout::desk_for(s, r, bbl);
        match by.iter_mut().find(|(k, _)| *k == d) { Some(e) => e.1 += v, None => by.push((d, 0.0 + v)) }
    }
    let (mut best, mut best_v) = (String::new(), -1.0);
    for (name, v) in by { if v > best_v { best_v = v; best = name; } }
    (best, max(0.0, r.debt.0))
}

/// portfoliosale.ts openReoPortfolio: a desk puts a book it took back out whole, priced toward its loan basis.
pub fn open_reo_portfolio(s: &mut GameState, p: &P, lender: &str, bbls: &[String], borrower: Option<&str>, basis: Option<f64>) {
    let clean: Vec<String> = bbls.iter().filter(|b| s.holdings.get(b).is_none()).cloned().collect();
    if clean.len() < 2 { return; }
    let gross = gross_of(s, p, &clean);
    if gross <= 0.0 { return; }
    let open = match basis {
        Some(b) => {
            let pr = super::firmops::lender_pressure(s.lenders.as_ref().and_then(|ls| ls.iter().find(|l| l.name == lender)));
            max(1000.0, round((gross * (1.0 - pr) + min(gross, max(0.0, b)) * pr) / 1000.0) * 1000.0)
        }
        None => round(gross * rrange(s, 0.80, 1.00) / 1000.0) * 1000.0,
    };
    let mut books: JsMap<crate::state::types::PortfolioListingReoBooksEntry> = JsMap::new();
    for l in &s.listings {
        if clean.contains(&l.bbl) && l.receiverFor.as_deref() == Some(lender) && (l.reoBook.is_some_and(|b| b.0 > 0.0) || l.reoSurplus.is_some()) {
            books.set(&l.bbl, crate::state::types::PortfolioListingReoBooksEntry { reoBook: l.reoBook.unwrap_or(JsNum(0.0)), reoLoss: l.reoLoss, reoShare: l.reoShare, reoSurplus: l.reoSurplus.clone() });
        }
    }
    s.listings.retain(|l| !clean.contains(&l.bbl));
    let next = s.nextPortfolioId.map_or(1.0, |v| v.0) + 1.0;
    s.nextPortfolioId = Some(JsNum(next));
    let mut pf: PortfolioListing = serde_json::from_value(serde_json::json!({
        "id": format!("pf{}", crate::fmt::number_to_string(next)), "bbls": clean, "ask": 0, "gross": 0, "listedM": 0, "expiresM": 0, "cuts": 0,
        "reo": true, "sellerLender": lender, "reason": format!("{lender} took these buildings back together and wants them off its books."),
    })).expect("package");
    pf.ask = JsNum(open); pf.gross = JsNum(gross); pf.listedM = s.month; pf.expiresM = JsNum(s.month.0 + 12.0);
    pf.reoBorrower = borrower.map(String::from);
    if !books.0.is_empty() { pf.reoBooks = Some(books); }
    s.portfolios.get_or_insert_with(Vec::new).push(pf);
    news(s, NewsItemKind::Warn, format!("{lender} has taken {} buildings{} into receivership and is selling them as one package at {}. See Packages for sale on the Market page. The price is cut every three months until it sells.",
        clean.len(), borrower.map_or(String::new(), |b| format!(" from {b}")), money(open)));
}

/// portfoliosale.ts tickPortfolios.
pub fn tick_portfolios(s: &mut GameState, p: &P) {
    if s.portfolios.is_none() { s.portfolios = Some(Vec::new()); }
    let ids: Vec<String> = s.portfolios.as_ref().unwrap().iter().map(|x| x.id.clone()).collect();
    let mk = land::market_of(&s.econ);
    for id in ids {
        let Some(pi) = s.portfolios.as_ref().unwrap().iter().position(|x| x.id == id) else { continue };
        let pf = s.portfolios.as_ref().unwrap()[pi].clone();
        let still = |s: &GameState, b: &str| if pf.player == Some(true) { s.holdings.get(b).is_some() }
            else if let Some(sid) = pf.sellerId.as_deref() { owner_ix(s, b).is_some_and(|i| s.rivals[i].id == sid) }
            else { owner_ix(s, b).is_none() && s.holdings.get(b).is_none() };
        let mut pf = pf.clone();
        if !pf.bbls.iter().all(|b| still(s, b)) {
            let all = gross_of(s, p, &pf.bbls);
            pf.bbls.retain(|b| still(s, b));
            if pf.bbls.is_empty() { s.portfolios.as_mut().unwrap().retain(|x| x.id != id); continue; }
            let kept = gross_of(s, p, &pf.bbls);
            if all > 0.0 && kept > 0.0 { pf.ask = JsNum(max(1000.0, round((pf.ask.0 * kept / all) / 1000.0) * 1000.0)); }
        }
        let g = gross_of(s, p, &pf.bbls);
        pf.gross = JsNum(if g != 0.0 && !g.is_nan() { g } else { pf.gross.0 });
        s.portfolios.as_mut().unwrap()[pi] = pf.clone();
        // --- 1. a buyer this month?
        let mut owned: std::collections::HashMap<String, f64> = std::collections::HashMap::new();
        for b in &pf.bbls { if s.holdings.get(b).is_some() { if let Some(rec) = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, b) } {
            let mut dv = super::streetmonth::DeskViews::new(p);
            let h = s.holdings.get(b).cloned().unwrap();
            let v = super::credit::owned_holding_value_from_rec(s, &mut dv, &rec, &h);
            owned.insert(b.clone(), v);
        } } }
        let top = super::portfolio::package_bids(s, p, &pf.bbls, pf.sellerId.as_deref(), false, &owned).into_iter().next();
        let floor_px = pf.reserve.map_or_else(|| pf.ask.0 * if pf.reo == Some(true) { 0.88 } else { 0.92 }, |r| r.0);
        if let Some(top) = top.filter(|t| t.bid >= floor_px) {
            let w = top.r;
            let ask = top.bid;
            s.portfolios.as_mut().unwrap()[pi].ask = JsNum(ask);
            let win_debt = { let sn = std::cell::RefCell::new(lots::TownSnap::new(s, p)); let st: &GameState = s; let rs = |b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b);
                min(ask, super::portfolio::package_finance(st, &rs, &st.rivals[w], &pf.bbls, ask, false).0) };
            let win_eq = ask - win_debt;
            // each deed's share of the one price is by what it is worth on its own, read before any of them moves
            let vals = split_values(s, p, &pf.bbls);
            let val_of = |b: &str| vals.iter().find(|x| x.0 == b).map_or(1.0, |x| x.1);
            let tot_v = { let t = vals.iter().fold(0.0, |a, x| a + x.1); if t != 0.0 && !t.is_nan() { t } else { 1.0 } };
            let (mut to_you, mut debt_off, mut conveyed) = (0.0, 0.0, 0usize);
            if pf.player == Some(true) {
                let cash0 = s.cash.0;
                let mut work = s.clone();
                // TS answers on a clone, which carries no noted reserves (GameState.monthReserve: keyed by the firms' objects, which the clone replaces)
                work.monthReserve = None;
                let own: Vec<String> = pf.bbls.iter().filter(|b| work.holdings.get(b).is_some()).cloned().collect();
                if own.is_empty() { continue; }
                let mut ok = true;
                for b in &own {
                    debt_off += work.holdings.get(b).unwrap().loan.val().map_or(0.0, |l| l.balance.0);
                    let share = max(1000.0, round(ask * (val_of(b) / tot_v)));
                    let wr = &work.rivals[w];
                    let sale = serde_json::json!({ "ask": share, "listedM": work.month, "offer": { "price": share, "expiresM": work.month.0 + 1.0, "from": wr.name, "firmId": wr.id, "pkg": true } });
                    work.holdings.get_mut(b).unwrap().sale = Some(serde_json::from_value(sale).expect("sale"));
                    match accept_sale_offer(&work, p, b) { Ok(next) => { work = next; conveyed += 1; } Err(_) => { ok = false; break; } }
                }
                if !ok || conveyed != own.len() { continue; }
                *s = work;
                to_you = max(0.0, round(s.cash.0 - cash0));
                super::sale::sweep_loc_idle_cash(s, true);
            }
            // each deed's share of the one price; the last takes the rounding
            let marks: Vec<(String, f64, f64, Option<&'static str>, super::quote::Reading<'static>)> = {
                let mut sn = lots::TownSnap::new(s, p);
                vals.iter().map(|(b, v)| match lots::resolve_rec(p, s, &mut sn, b) {
                    Some(rec) => (b.clone(), *v, room::in_place_noi(s, &rec, b, *v), Some(rec.class.as_str()), super::balloon::read_bought(s, &rec)),
                    None => (b.clone(), 1.0, 0.0, None, Default::default()),
                }).collect()
            };
            let mut shares: Vec<(String, f64)> = Vec::new();
            let mut left = ask;
            for (i, b) in pf.bbls.iter().enumerate() {
                let sh = if i == pf.bbls.len() - 1 { left } else { round(ask * (val_of(b) / tot_v)) };
                shares.push((b.clone(), sh)); left -= sh;
            }
            let share_of = |b: &str| shares.iter().find(|x| x.0 == b).map_or(0.0, |x| x.1);
            let month = s.month.0;
            for b in &pf.bbls {
                if pf.player == Some(true) && s.holdings.get(b).is_none() {
                    if lots::resolve_rec_only(p, s, b).is_some() {
                        let wr = &mut s.rivals[w];
                        if month > 0.0 { super::seller::add_cost(wr, b, share_of(b), true); }
                        if !wr.bbls.contains(b) { wr.bbls.push(b.clone()); }
                        wr.heldSince.get_or_insert_with(JsMap::new).set(b, JsNum(month));
                        super::transfer::note_deal(wr, b, month);
                        s.lastTradeM.get_or_insert_with(JsMap::new).set(b, JsNum(month));
                    }
                    continue;
                }
                if lots::resolve_rec_only(p, s, b).is_none() { continue; }
                if let Some(pv) = owner_ix(s, b) {
                    let early = super::rivaldebt::exit_penalty(s, &s.rivals[pv], b);
                    let theirs = if room::played(s) && s.rivals[pv].failedM.is_none() { let px = share_of(b); super::dealcash::of_sale(s, &s.rivals[pv], b, px, super::firmplans::street_sale_cost(px, s), early) } else { 0.0 };
                    let mut r = s.rivals[pv].clone();
                    if let Some(jv) = r.jvs.as_ref().and_then(|j| j.get(b)).filter(|_| room::played(s)).cloned() { firmops::note_realised(month, &mut r, Some(&jv), share_of(b), theirs, false, None); }
                    if month > 0.0 { super::seller::drop_cost(&mut r, b, true); }
                    r.bbls.retain(|x| x != b);
                    firmops::forget_deed(Some(s), &mut r, b);
                    s.rivals[pv] = r;
                    if s.rivals[pv].failedM.is_none() {
                        let share = share_of(b);
                        let cost = super::firmplans::street_sale_cost(share, s);
                        let relief = super::rivaldebt::settle_sale(s, pv, b, share, cost + early + theirs);
                        let penalty = crate::jsnum::min(early, crate::jsnum::max(0.0, share - relief - cost));
                        s.rivals[pv].cash = JsNum(s.rivals[pv].cash.0 + (share - relief - cost - penalty - theirs));
                        if theirs > 0.0 { super::workout::note_flow_at(s, pv, -theirs, false); }
                    }
                }
                if let Some(bk) = pf.reoBooks.as_ref().and_then(|m| m.get(b)).cloned() {
                    if let Some(lender) = pf.sellerLender.as_deref() {
                        settle_reo_sale(s, b, Some(lender), Some(bk.reoBook.0), bk.reoLoss.map(|v| v.0), bk.reoShare.map(|v| v.0), share_of(b));
                        settle_reo_surplus(s, b, bk.reoSurplus.as_ref(), share_of(b));
                    }
                }
                super::orphans::release_frame(s, b, share_of(b));
                let wr = &mut s.rivals[w];
                if month > 0.0 { super::seller::add_cost(wr, b, share_of(b), true); }
                if !wr.bbls.contains(b) { wr.bbls.push(b.clone()); }
                wr.heldSince.get_or_insert_with(JsMap::new).set(b, JsNum(month));
                super::transfer::note_deal(wr, b, month);
                s.lastTradeM.get_or_insert_with(JsMap::new).set(b, JsNum(month));
            }
            let in_w: Vec<String> = pf.bbls.iter().filter(|b| s.rivals[w].bbls.contains(b)).cloned().collect();
            note_package(s, w, &in_w, month);
            let wname = s.rivals[w].name.clone();
            s.rivals[w].cash = JsNum(s.rivals[w].cash.0 - win_eq);
            super::cityjobs::note_deployed(&mut s.rivals[w], win_eq);
            finance_package(s, w, win_debt, &marks);
            s.rivals[w].aum = Some(JsNum(round(s.rivals[w].aum.map_or(0.0, |v| v.0) + ask)));
            s.portfolios.as_mut().unwrap().retain(|x| x.id != id);
            if pf.player == Some(true) {
                news(s, NewsItemKind::Deal, format!("{wname} has bought your {conveyed}-building package at {} in one closing: {} of debt paid off, {} net cash to you.", money(ask), money(debt_off), money(to_you)));
                continue;
            }
            let seller = pf.sellerId.as_deref().and_then(|sid| s.rivals.iter().find(|r| r.id == sid)).map(|r| r.name.clone());
            let gross = s.portfolios.as_ref().map_or(pf.gross.0, |_| pf.gross.0);
            news(s, NewsItemKind::Event, format!("{wname} has bought {} buildings from {} for {}, {}% under individual appraisals.",
                pf.bbls.len(), seller.or(pf.sellerLender.clone()).unwrap_or_else(|| "a receiver".into()), money(ask), to_fixed((1.0 - ask / max(1.0, gross)) * 100.0, 0)));
            continue;
        }
        // --- 2. the price walk
        let age = s.month.0 - pf.listedM.0;
        let mut pf = s.portfolios.as_ref().unwrap()[pi].clone();
        if age > 0.0 && age % 3.0 == 0.0 {
            if pf.reo == Some(true) {
                let cut = 0.035 + 0.008 * min(8.0, pf.cuts.0);
                pf.ask = JsNum(round(pf.ask.0 * (1.0 - cut) / 1000.0) * 1000.0);
                pf.cuts = JsNum(pf.cuts.0 + 1.0);
                pf.expiresM = JsNum(s.month.0 + 12.0);
                if let Some(t) = pf.talks.as_mut() { if t.theirPrice.0 > pf.ask.0 { t.theirPrice = pf.ask; } }
                s.portfolios.as_mut().unwrap()[pi] = pf.clone();
                if pf.cuts.0 == 4.0 || pf.cuts.0 == 8.0 {
                    news(s, NewsItemKind::Warn, format!("{} has cut the {}-building {}package again, to {}, {}% under appraisal. Held {} year{}.",
                        pf.sellerLender.clone().unwrap_or_default(), pf.bbls.len(), pf.reoBorrower.as_ref().map_or(String::new(), |b| format!("{b} ")), money(pf.ask.0),
                        to_fixed((1.0 - pf.ask.0 / max(1.0, pf.gross.0)) * 100.0, 0), crate::fmt::number_to_string(round(age / 12.0)), if round(age / 12.0) == 1.0 { "" } else { "s" }));
                }
                if pf.cuts.0 >= 10.0 {
                    for b in &pf.bbls {
                        let Some(rec) = ({ let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, b) }) else { continue };
                        if s.holdings.get(b).is_some() || s.listings.iter().any(|l| &l.bbl == b) { continue; }
                        let ask = {
                            let st: &GameState = s;
                            let lp = value::LandPx::new(&st.econ, mk.as_ref());
                            let v = mark::deed_value(st, &lp, &rec);
                            let sn = std::cell::RefCell::new(lots::TownSnap::new(st, p));
                            let rs = |x: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), x);
                            let lot = mk.as_ref().and_then(|m| super::firmplans::lot_of(st, &rec, m));
                            let a = super::bidround::forced_sale_ask(st, &lp, &rs, &rec, b, v, lot.as_ref());
                            round((if a != 0.0 && !a.is_nan() { a } else { v }) / 1000.0) * 1000.0
                        };
                        let mut li: Listing = serde_json::from_value(serde_json::json!({ "bbl": b, "ask": 0, "listedM": 0, "expiresM": 0, "distress": true, "reserve": 0,
                            "receiverFor": pf.sellerLender, "reason": "receiver" })).expect("listing");
                        li.ask = JsNum(ask); li.listedM = s.month; li.expiresM = JsNum(s.month.0 + 12.0);
                        if let Some(bk) = pf.reoBooks.as_ref().and_then(|m| m.get(b)) { li.reoBook = Some(bk.reoBook); li.reoLoss = bk.reoLoss; li.reoShare = bk.reoShare; li.reoSurplus = bk.reoSurplus.clone(); }
                        s.listings.push(li);
                    }
                    s.portfolios.as_mut().unwrap().retain(|x| x.id != id);
                    news(s, NewsItemKind::Warn, format!("{} broke up the {} package. All {} buildings listed individually at discounted prices.",
                        pf.sellerLender.clone().unwrap_or_default(), pf.reoBorrower.clone().unwrap_or_else(|| "receivership".into()), pf.bbls.len()));
                    continue;
                }
            } else if pf.ask.0 > pf.gross.0 * 0.72 {
                pf.ask = JsNum(round(pf.ask.0 * 0.972 / 1000.0) * 1000.0);
                pf.cuts = JsNum(pf.cuts.0 + 1.0);
                if let Some(t) = pf.talks.as_mut() { if t.theirPrice.0 > pf.ask.0 { t.theirPrice = pf.ask; } }
                s.portfolios.as_mut().unwrap()[pi] = pf.clone();
            }
        }
        // --- 3. expiry
        if pf.reo != Some(true) && s.month.0 >= pf.expiresM.0 {
            if pf.player == Some(true) {
                for b in &pf.bbls { if let Some(h) = s.holdings.get_mut(b) { h.inPackage = None; } }
                news(s, NewsItemKind::Info, format!("Package withdrawn unsold · {} buildings. No buyer this year.", pf.bbls.len()));
            }
            s.portfolios.as_mut().unwrap().retain(|x| x.id != id);
        }
    }
    // --- 3b. a competitor's whole relationship, taken back in one month
    for ri in 0..s.rivals.len() {
        let r = &s.rivals[ri];
        if r.failedM.map(|v| v.0) != Some(s.month.0) || r.bbls.len() < 4 { continue; }
        let name = r.name.clone();
        if s.portfolios.as_ref().unwrap().iter().any(|x| x.reoBorrower.as_deref() == Some(name.as_str())) { continue; }
        let (desk, owed) = receiver_desk_for(s, p, ri);
        if desk.is_empty() { continue; }
        let take: Vec<String> = s.rivals[ri].bbls.iter().filter(|b| s.holdings.get(b).is_none()).cloned().collect();
        if take.len() < 4 { continue; }
        open_reo_portfolio(s, p, &desk, &take, Some(&name), Some(owed));
        let pk = s.portfolios.as_ref().unwrap().iter().find(|x| x.reoBorrower.as_deref() == Some(name.as_str())).map(|x| (x.ask.0, x.gross.0));
        let detail = match pk {
            Some((a, g)) => format!("{} for the package against {} of buildings, {}% under their separate values.", money(a), money(g), to_fixed((1.0 - a / max(1.0, g)) * 100.0, 0)),
            None => format!("{} of debt against {} buildings.", money(owed), take.len()),
        };
        raise_alert_bad(s, format!("{desk} has taken back everything {name} owned"),
            format!("{} buildings went to the lenders this month: everything {name} still owned. {desk} is selling them as one package, priced to the loan. See Packages for sale on the Market page. Cash only, no loans. The price is cut every three months until it sells.", take.len()),
            detail);
    }
}

/// types.ts raiseAlert, a portfolio alert in the bad tone.
fn raise_alert_bad(s: &mut GameState, title: String, body: String, detail: String) {
    use crate::state::types::{Alert, AlertKind, AlertTone};
    let id = s.nextAlertId.map_or(1.0, |v| v.0);
    s.nextAlertId = Some(JsNum(id + 1.0));
    let q = s.month;
    let text = format!("{title}. {body}");
    s.alerts.get_or_insert_with(Vec::new).push(Alert { id: JsNum(id), q, kind: AlertKind::from_js("portfolio").unwrap(), tone: AlertTone::from_js("bad").unwrap(), title, body, detail: Some(detail), bbl: None, why: None, stops: None });
    news(s, NewsItemKind::Warn, text);
    let a = s.alerts.as_mut().unwrap();
    if a.len() > 8 { let k = a.len() - 8; a.drain(..k); }
}

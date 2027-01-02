//! Firms asking the player for a private bridge (privateCredit.ts `tickPrivateCredit`): asks
//! that lapse (and where the borrower went), then, while the player's sleeve has room
//! (`privateSleeveCapacity`: net worth, cash over the reserve, the credit book), a firm that
//! needs the money and has nowhere cheaper to go (`rivalNeedsPrivate`) asks, priced over the
//! debt fund's own sheet (`privateBase`, `privateAdvance`).
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::demand::money;
use super::lenders::underwriting_standards;
use super::lots::{self, TownSnap};
use super::nation::draw;
use super::networth;
use super::pricing::{bank_rate_pct, short_index_of};
use super::quote;
use super::streetmonth::DeskViews;
use super::value::{self as val, LandPx};
use super::{land, mark};

const PRIVATE_CASH_RESERVE: f64 = 500_000.0;
const PRIVATE_BOOK_NW: f64 = 0.35;
const CREDIT_BOOK_NW: f64 = 0.50;
const MAX_ASKS: usize = 2;
const ASK_LIFE_M: f64 = 2.0;
const PRIVATE_PREMIUM: (f64, f64) = (2.5, 5.0);
/// privateCredit.ts PRIVATE_QUOTE_COOL_M
pub const PRIVATE_QUOTE_COOL_M: f64 = 12.0;

fn cl(lo: f64, hi: f64, x: f64) -> f64 { max(lo, min(hi, x)) }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
/// firm.ts firmShort
pub fn firm_short(s: &GameState) -> String { s.firm.as_ref().map_or_else(|| "You".to_string(), |f| f.short.clone()) }
fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * draw(s, "econ") }

/// privateCredit.ts privateBase: the debt fund's own bridge price today
pub fn private_base(s: &GameState) -> f64 {
    let fund = quote::product_by_id("cordage").unwrap();
    bank_rate_pct(short_index_of(&s.econ), quote::product_spread(s, &fund, None, None), 0.0, 0.0, 0.0)
}
/// privateCredit.ts privateAdvance
pub fn private_advance(s: &GameState) -> f64 {
    let st = underwriting_standards(s);
    0.58 + if st >= 0.0 { 0.04 * st } else { 0.10 * st }
}
fn notes(s: &GameState) -> &[Note] { s.notes.as_deref().unwrap_or(&[]) }
/// privateBookFace
pub(crate) fn private_book_face(s: &GameState) -> f64 { notes(s).iter().filter(|n| n.privateOriginated == Some(true)).fold(0.0, |a, n| a + n.face.0) }
/// creditBookFace
pub fn credit_book_face(s: &GameState) -> f64 {
    let purchased = notes(s).iter().filter(|n| n.privateOriginated != Some(true)).fold(0.0, |a, n| a + n.basis.0);
    private_book_face(s) + purchased
}
/// privateSleeveCapacity
pub fn private_sleeve_capacity(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> f64 {
    let nw = max(0.0, networth::net_worth(s, dv, p, snap));
    let by_nw = max(0.0, nw * PRIVATE_BOOK_NW - private_book_face(s));
    let by_cash = max(0.0, s.cash.0 - PRIVATE_CASH_RESERVE);
    let nw2 = max(0.0, networth::net_worth(s, dv, p, snap));
    let by_book = max(0.0, (nw2 * CREDIT_BOOK_NW - credit_book_face(s)).floor());
    min(by_nw, min(by_cash, by_book)).floor()
}
/// deedAlreadyLiens
fn deed_already_liens(s: &GameState, bbl: &str) -> bool {
    notes(s).iter().any(|n| n.bbl == bbl)
        || s.cityLoans.as_ref().is_some_and(|c| c.get(bbl).is_some())
        || s.holdings.get(bbl).is_some_and(|h| h.loan.val().is_some())
}
fn lender_by_name<'a>(s: &'a GameState, name: &str) -> Option<&'a Lender> { s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == name) }
/// rivalNeedsPrivate: (face, why)
fn rival_needs_private(s: &GameState, r: &Rival, as_is: f64) -> Option<(f64, String)> {
    if r.failedM.is_some() || r.bbls.is_empty() { return None; }
    let month = s.month.0;
    let stress = r.stressMs.map_or(0.0, |v| v.0);
    let stressed = stress >= 3.0;
    let dollar = s.econ.priceLevel.map_or(1.0, |v| v.0) * s.econ.cpi.map_or(1.0, |v| v.0);
    let dry = r.cash.0 < max(200_000.0 * dollar, 0.02 * max(1.0, r.aum.map_or(0.0, |v| v.0)));
    let balloon_soon = r.extendedTo.as_ref().is_some_and(|m| m.0.iter().any(|(_, v)| v.0 - month <= 6.0 && v.0 >= month));
    if !stressed && !dry && !balloon_soon { return None; }
    let ltv = cl(0.45, 0.72, private_advance(s) + if stress > 8.0 { 0.08 } else { 0.0 });
    let mut face = round(as_is * ltv / 25_000.0) * 25_000.0;
    let infl = s.econ.cpi.map_or(1.0, |v| v.0);
    face = cl(250_000.0 * infl, 12_000_000.0 * infl, face);
    if face < 250_000.0 * infl || as_is < face / 0.7 { return None; }
    let alden = lender_by_name(s, "Alden Savings & Trust");
    let cordage = lender_by_name(s, "Cordage Debt Partners");
    let bank_shut = alden.is_none_or(|a| a.appetite.0 < 0.2 || a.failedM.is_some());
    let why = if bank_shut { "Banks are not lending and it needs to close this month." }
        else if balloon_soon { "One of its loans matures within 6 months and banks will not refinance it in time." }
        else if cordage.is_some() && s.econ.creditIdx.0 < 0.85 { "It passed on Cordage's rate." }
        else if stressed { "It is in financial distress and does not qualify at a bank." }
        else { return None };
    Some((face, why.to_string()))
}
/// What a firm could still draw on its own bank line. ONE THAT COULD DRAW WHAT IT WANTS DOES, at a far lower rate. An
/// insurer with $7.2M undrawn asked you for $475K at 12.98%.
fn own_line(s: &GameState, p: &JsMap<ParcelRecord>, snap: &TownSnap, r: &Rival) -> f64 {
    let m = land::market_kept(&s.econ);
    let snap = std::cell::RefCell::new(snap.clone());
    let k = mark::mark_rival(s, &LandPx::new(&s.econ, m.as_deref()), &|b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b), r);
    max(0.0, super::workout::line_room(s, r, k.aum, k.noi, k.land_v))
}
fn ask_cool_key(rival_id: &str) -> String { format!("ask:{rival_id}") }

/// Nothing is left to lend on: the firm has gone, or the building is no longer its own.
fn withdrawn(s: &GameState, a: &PrivateCreditAsk) -> bool {
    s.rivals.iter().find(|r| r.id == a.rivalId).is_none_or(|r| r.failedM.is_some() || !r.bbls.contains(&a.bbl))
}
/// A request goes with the building: the month ends with none open on one its firm has sold, lost or handed back. It stayed
/// on the page until it ran out, and lending on it was refused.
pub fn withdraw_asks(s: &mut GameState) {
    let gone: Vec<PrivateCreditAsk> = s.privateAsks.iter().flatten().filter(|a| withdrawn(s, a)).cloned().collect();
    for a in gone {
        s.privateAsks.as_mut().unwrap().retain(|x| x.id != a.id);
        let why = if s.rivals.iter().any(|r| r.id == a.rivalId && r.failedM.is_none()) { "the building changed hands" } else { "the borrower has failed" };
        news(s, NewsItemKind::Rumor, format!("Loan request withdrawn · {} · {} · {why}.", a.rivalName, a.address));
    }
}

/// privateCredit.ts tickPrivateCredit
pub fn tick_private_credit(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    if s.privateAsks.is_none() { s.privateAsks = Some(Vec::new()); }
    let month = s.month.0;
    let mut i = s.privateAsks.as_ref().unwrap().len();
    while i > 0 {
        i -= 1;
        let a = s.privateAsks.as_ref().unwrap()[i].clone();
        if month < a.expiresM.0 { continue; }
        s.privateAsks.as_mut().unwrap().remove(i);
        s.privateQuoteCool.get_or_insert_with(JsMap::new).set(&ask_cool_key(&a.rivalId), JsNum(month + PRIVATE_QUOTE_COOL_M));
        let r = s.rivals.iter().find(|x| x.id == a.rivalId);
        let gone = r.is_none_or(|r| r.failedM.is_some());
        let where_ = if gone { "the borrower has failed" }
            else if !r.unwrap().bbls.iter().any(|b| *b == a.bbl) { "the building was sold" }
            else if deed_already_liens(s, &a.bbl) { "another lender wrote the loan" }
            else { "no lender wrote it" };
        news(s, NewsItemKind::Rumor, format!("Loan request lapsed · {} · {} · {where_}.", a.rivalName, a.address));
    }
    if s.privateAsks.as_ref().unwrap().len() >= MAX_ASKS { return; }
    let sleeve = private_sleeve_capacity(s, dv, p, snap);
    if sleeve < 250_000.0 { return; }
    struct Cand { ri: usize, bbl: String, as_is: f64, face: f64, why: String }
    // every building of a firm that may ask, appraised on the state as it stands: shared out, and taken in the firms' order
    let cands: Vec<Cand> = {
        let st: &GameState = s;
        let asks = st.privateAsks.as_deref().unwrap_or(&[]);
        let may = |r: &Rival| r.failedM.is_none() && !asks.iter().any(|a| a.rivalId == r.id) && !(st.privateQuoteCool.as_ref().and_then(|c| c.get(&ask_cool_key(&r.id))).map_or(-1.0, |v| v.0) > month);
        let deeds: Vec<(usize, &String)> = st.rivals.iter().enumerate().filter(|(_, r)| may(r)).flat_map(|(ri, r)| r.bbls.iter().map(move |b| (ri, b))).collect();
        let m = land::market_kept(&st.econ);
        let snap = std::cell::RefCell::new(&mut *snap);
        super::lanes::read(st, &LandPx::new(&st.econ, m.as_deref()), &|b: &str| lots::resolve_rec(p, st, &mut snap.borrow_mut(), b), deeds.len(), 8, |lp, recs, k| {
            let (ri, bbl) = deeds[k];
            if deed_already_liens(st, bbl) || asks.iter().any(|a| a.bbl == *bbl) { return None; }
            let rec = recs(bbl)?;
            if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return None; }
            let r = &st.rivals[ri];
            let ca = networth::collateral_as_is_at(lp, &rec, &st.econ, r.occ.map_or(0.7, |v| v.0));
            let as_is = round(if ca != 0.0 && !ca.is_nan() { ca } else { val::asset_value(lp, &rec, &st.econ, mark::asset_grade(st, r, &rec), None) });
            if as_is < 400_000.0 { return None; }
            let (face, why) = rival_needs_private(st, r, as_is)?;
            if face > sleeve { return None; }
            Some(Cand { ri, bbl: bbl.clone(), as_is, face, why })
        }).into_iter().flatten().collect()
    };
    if cands.is_empty() { return; }
    let k = (draw(s, "econ") * cands.len() as f64).floor() as usize;
    let pick = &cands[k];
    let rec = lots::resolve_rec(p, s, snap, &pick.bbl).unwrap();
    let rate_pct = fixed(private_base(s) + rrange(s, PRIVATE_PREMIUM.0, PRIVATE_PREMIUM.1), 2);
    let points = fixed(rrange(s, 0.012, 0.028), 3);
    let term_m = round(rrange(s, 6.0, 18.0));
    if own_line(s, p, snap, &s.rivals[pick.ri]) >= pick.face { return; }
    let id = s.nextPrivateAskId.map_or(1.0, |v| v.0) + 1.0;
    s.nextPrivateAskId = Some(JsNum(id));
    let r = &s.rivals[pick.ri];
    let ask = PrivateCreditAsk {
        id: format!("P{}", crate::fmt::number_to_string(id)), rivalId: r.id.clone(), rivalName: r.name.clone(), bbl: pick.bbl.clone(), address: rec.address.clone(),
        face: JsNum(pick.face), ratePct: JsNum(rate_pct), points: JsNum(points), termM: JsNum(term_m), ltv: JsNum(pick.face / max(1.0, pick.as_is)), asIs: JsNum(pick.as_is),
        why: pick.why.clone(), offeredM: JsNum(month), expiresM: JsNum(month + ASK_LIFE_M),
    };
    let text = format!("Loan request · {} asks {} for {} on {}: {}%, {} points, {} mo. {}",
        ask.rivalName, firm_short(s), money(ask.face.0), ask.address, crate::fmt::to_fixed(rate_pct, 2), crate::fmt::to_fixed(points * 100.0, 1), crate::fmt::number_to_string(term_m), ask.why);
    s.privateAsks.as_mut().unwrap().push(ask);
    news(s, NewsItemKind::Rumor, text);
}

// ---------------------------------------------------------------- Phase B: the player borrows private

const MAX_BORROW_QUOTES: usize = 2;
const CHEAP_DESKS: [&str; 4] = ["savings", "harbor", "pelican", "conduit"];

/// debt.ts isPrivatePaper: the private desk's paper, or the fund's sheet held by a name that is no desk's.
pub fn is_private_paper(l: &Loan) -> bool {
    if l.product == "private" { return true; }
    l.product == "cordage" && l.holder.as_deref().is_some_and(|h| !h.is_empty() && !quote::products().any(|p| p.lender == h))
}

/// privateCredit.ts rivalLendRatePct: the lowest coupon that earns the firm its required return on a bridge held
/// at its target leverage on its own line; never under the band's floor. None when its mandate does not lend.
pub fn rival_lend_rate_pct(s: &GameState, r: &Rival) -> Option<f64> {
    let m = super::mind::mind_of(s, r);
    if !m.r#box.plans.iter().any(|p| p.as_str() == "buy_debt") { return None; }
    let index = short_index_of(&s.econ);
    let l = if m.basis.as_str() == "levered_irr" { max(0.0, min(0.95, m.ltvTarget.0)) } else { 0.0 };
    let own = (index + m.premiumPp.0) * (1.0 - l) + l * super::firmbills::line_rate_pct(s, r);
    Some(max(private_base(s) + PRIVATE_PREMIUM.0, own))
}

/// privateCredit.ts rivalCanLend: a lending mandate inside the band's top, with the advance in what it can deploy.
fn rival_can_lend(s: &GameState, town: &super::maturities::Town, r: &Rival, need: f64) -> bool {
    if r.failedM.is_some() || r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { return false; }
    match rival_lend_rate_pct(s, r) { Some(rate) if !(rate > private_base(s) + PRIVATE_PREMIUM.1) => {}, _ => return false }
    super::position::position_of(s, Some(town), r).deployable >= need
}

/// privateCredit.ts cheapestLender: of the firms that will write it, the cheapest (ties by id), and its rate.
fn cheapest_lender(s: &GameState, town: &super::maturities::Town, need: f64) -> Option<(usize, f64)> {
    let mut best: Option<(usize, f64)> = None;
    for (i, r) in s.rivals.iter().enumerate() {
        if !rival_can_lend(s, town, r, need) { continue; }
        let rate = fixed(rival_lend_rate_pct(s, r).unwrap(), 2);
        let better = match best { None => true, Some((b, br)) => rate < br || (rate == br && r.id < s.rivals[b].id) };
        if better { best = Some((i, rate)); }
    }
    best
}

/// privateCredit.ts playerNeedsPrivateBorrow: a lien to take out no cheaper desk will clear (a balloon file, a
/// maturity inside six months, a gap to the payoff, the banks shut), sized to what the collateral carries.
fn player_needs_private_borrow(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str, worth: &mut Option<f64>) -> Option<(f64, f64, String)> {
    let h = s.holdings.get(bbl)?.clone();
    let rec = lots::resolve_rec(p, s, snap, bbl)?;
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return None; }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) { return None; }
    if let Some(l) = h.loan.val() { if is_private_paper(l) { return None; } }
    if h.mezz.as_ref().and_then(|m| m.val()).is_some_and(|m| m.balance.0 > 0.0) { return None; }
    if let Some(l) = h.loan.val() { if s.month.0 - l.originM.0 < 12.0 { return None; } }
    if let Some(m) = h.lastPrivateBridgeM { if s.month.0 - m.0 < 36.0 { return None; } }
    let (quotes, value, payoff) = super::refi::competing_proceeds(s, dv, p, snap, bbl, worth, |id| CHEAP_DESKS.contains(&id) || id == "cordage");
    if value < 400_000.0 { return None; }
    let as_is = round(value);
    let cheap = quotes.iter().filter(|q| CHEAP_DESKS.contains(&q.0) && q.2);
    let best_cheap = cheap.clone().fold(0.0, |a, q| max(a, q.1));
    let cordage_px = quotes.iter().find(|q| q.0 == "cordage").filter(|q| q.2).map_or(0.0, |q| q.1);
    let balloon_file = s.workouts.as_ref().and_then(|w| w.get(bbl)).is_some_and(|w| w.cause.as_str() == "balloon");
    let due_soon = h.loan.val().is_some_and(|l| l.maturityM.0 - s.month.0 <= 6.0);
    let cheap_gap = payoff > 0.0 && best_cheap < payoff * 0.95;
    let shut_out = cheap.count() == 0;
    if !balloon_file && !due_soon && !cheap_gap && !shut_out { return None; }
    if payoff <= 0.0 && !balloon_file { return None; }
    if payoff > 0.0 && best_cheap >= payoff { return None; }
    let ltv = cl(0.45, 0.72, private_advance(s) + 0.03 + if balloon_file { 0.06 } else { 0.0 });
    let cpi = s.econ.cpi.map_or(1.0, |v| v.0);
    let mut principal = round((as_is * ltv) / 25_000.0) * 25_000.0;
    principal = cl(250_000.0 * cpi, 12_000_000.0 * cpi, principal);
    if payoff > 0.0 { principal = max(principal, min(round(payoff / 25_000.0) * 25_000.0, round(as_is * 0.7))); }
    if principal < 250_000.0 { return None; }
    let why = if balloon_file { "Your loan is past maturity and banks will not refinance it.".to_string() }
        else if shut_out { "Institutional lenders have declined this building.".to_string() }
        else if cheap_gap { format!("Other lenders stop near {} against {} owed (loan size or DSCR limit).", money(best_cheap), money(payoff)) }
        else if due_soon { "The loan matures within 6 months and other quotes do not cover the payoff.".to_string() }
        else { "No bank loan available. This is a bridge loan.".to_string() };
    if !balloon_file && cordage_px >= payoff && payoff > 0.0 { return None; }
    Some((principal, as_is, why))
}

/// An offer to a borrower who needs it stands on its terms while the need does and its lender can still fund it, as a term
/// sheet is good until it is signed, withdrawn or the loan it takes out is repaid. It lapsed after two months and the deed
/// was not quoted for a year, so the one offer that saved a building was gone before its loan was due.
fn quote_stands(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, q: &PrivateBorrowQuote, worth: &mut Option<f64>) -> bool {
    if player_needs_private_borrow(s, dv, p, snap, &q.bbl, worth).is_none() { return false; }
    let town = super::maturities::Town::new(s, p);
    s.rivals.iter().find(|r| r.id == q.lenderId).is_some_and(|r| rival_can_lend(s, &town, r, q.principal.0))
}
/// privateCredit.ts tickPrivateBorrow: a quote the deed no longer needs, or its lender cannot fund, lapses; then, while fewer
/// than two are new, a deed that needs one is quoted by the cheapest firm that will lend. Only a quote the player declines
/// keeps the deed from another for a year (decline_private_borrow_quote).
pub fn tick_private_borrow(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    if s.privateBorrowQuotes.is_none() { s.privateBorrowQuotes = Some(Vec::new()); }
    // Renewing or withdrawing a quote changes no balances, deeds or loans.
    // All applications in this pass have the same guarantor and net worth.
    let mut worth = None;
    let n = s.privateBorrowQuotes.as_ref().unwrap().len();
    for i in (0..n).rev() {
        let q = s.privateBorrowQuotes.as_ref().unwrap()[i].clone();
        // sold, or its loan repaid: there is nothing left to take out
        if s.holdings.get(&q.bbl).is_none_or(|h| h.loan.val().is_none()) { s.privateBorrowQuotes.as_mut().unwrap().remove(i); continue; }
        if s.month.0 < q.expiresM.0 { continue; }
        if quote_stands(s, dv, p, snap, &q, &mut worth) {
            s.privateBorrowQuotes.as_mut().unwrap()[i].expiresM = JsNum(s.month.0 + ASK_LIFE_M);
            continue;
        }
        s.privateBorrowQuotes.as_mut().unwrap().remove(i);
        news(s, NewsItemKind::Rumor, format!("{} private loan offer on {} has lapsed.", super::takeprivate::poss(&q.lenderName), q.address));
    }
    // (one that has stood a while keeps nobody else's from coming)
    if s.privateBorrowQuotes.as_ref().unwrap().iter().filter(|q| s.month.0 - q.offeredM.0 < ASK_LIFE_M).count() >= MAX_BORROW_QUOTES { return; }
    let mut cands: Vec<(String, f64, f64, String, usize, f64)> = Vec::new();
    let bbls: Vec<String> = s.holdings.0.iter().map(|(_, h)| h.bbl.clone()).collect();
    for b in bbls {
        if s.privateBorrowQuotes.as_ref().unwrap().iter().any(|q| q.bbl == b) { continue; }
        if s.privateQuoteCool.as_ref().and_then(|c| c.get(&b)).map_or(-1.0, |v| v.0) > s.month.0 { continue; }
        let Some((principal, as_is, why)) = player_needs_private_borrow(s, dv, p, snap, &b, &mut worth) else { continue };
        let best = { let town = super::maturities::Town::new(s, p); cheapest_lender(s, &town, principal) };
        let Some((li, rate)) = best else { continue };
        cands.push((b, principal, as_is, why, li, rate));
    }
    if cands.is_empty() { return; }
    let k = (draw(s, "econ") * cands.len() as f64).floor() as usize;
    let (bbl, principal, as_is, why, li, rate) = cands.swap_remove(k);
    let address = lots::resolve_rec(p, s, snap, &bbl).expect("a deed the quote reads").address;
    let points = fixed(rrange(s, 0.012, 0.028), 3);
    let term_m = round(rrange(s, 6.0, 18.0));
    let id = s.nextPrivateBorrowId.map_or(1.0, |v| v.0) + 1.0;
    s.nextPrivateBorrowId = Some(JsNum(id));
    let q = PrivateBorrowQuote {
        id: format!("B{}", crate::fmt::number_to_string(id)), lenderId: s.rivals[li].id.clone(), lenderName: s.rivals[li].name.clone(),
        bbl, address, principal: JsNum(principal), ratePct: JsNum(rate), points: JsNum(points), termM: JsNum(term_m),
        ltv: JsNum(principal / max(1.0, as_is)), asIs: JsNum(as_is), why, offeredM: s.month, expiresM: JsNum(s.month.0 + ASK_LIFE_M),
    };
    let text = format!("Private loan offer · {} · {} · {} at {}%, {} points, {} mo. {}", q.lenderName, q.address, money(principal),
        crate::fmt::to_fixed(rate, 2), crate::fmt::to_fixed(points * 100.0, 1), crate::fmt::number_to_string(term_m), q.why);
    s.privateBorrowQuotes.as_mut().unwrap().push(q);
    news(s, NewsItemKind::Rumor, text);
}

// ------------------------------------------------------------------------------------------------
// The player's private desk (privateCredit.ts fundPrivateAsk, declinePrivateAsk, acceptPrivateBorrowQuote,
// declinePrivateBorrowQuote): Ok(message) or Err(refusal).
const PRIVATE_OBLIGOR_NW: f64 = 0.15;
fn private_obligor_face(s: &GameState, rival_id: &str) -> f64 {
    notes(s).iter().filter(|n| n.privateOriginated == Some(true) && n.obligorId == rival_id).fold(0.0, |a, n| a + n.face.0)
}

/// privateCredit.ts fundPrivateAsk: a firm's ask funded from cash (never the line), points in, the street's row in your name.
pub fn fund_private_ask(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, id: &str) -> Result<String, String> {
    let Some(ask) = s.privateAsks.as_ref().and_then(|v| v.iter().find(|a| a.id == id)).cloned() else { return Err("That loan request is no longer open.".into()) };
    if s.month.0 > ask.expiresM.0 { return Err("That loan request has lapsed.".into()); }
    let Some(ri) = s.rivals.iter().position(|x| x.id == ask.rivalId).filter(|&i| s.rivals[i].failedM.is_none()) else { return Err("The borrower has gone out of business.".into()) };
    if !s.rivals[ri].bbls.iter().any(|b| *b == ask.bbl) { return Err("They no longer own the building.".into()); }
    if deed_already_liens(s, &ask.bbl) { return Err("That building already has a loan on it.".into()); }
    let points_cost = round(ask.face.0 * ask.points.0);
    let net_to_borrower = ask.face.0 - points_cost;
    let sleeve = private_sleeve_capacity(s, dv, p, snap);
    if ask.face.0 > sleeve { return Err(format!("Over your private lending limit. {} available.", money(sleeve))); }
    if s.cash.0 < ask.face.0 + PRIVATE_CASH_RESERVE { return Err(format!("Lending {} would leave you under the {} minimum cash reserve.", money(ask.face.0), money(PRIVATE_CASH_RESERVE))); }
    let nw = max(0.0, networth::net_worth(s, dv, p, snap));
    let cap = max(0.0, nw * PRIVATE_OBLIGOR_NW - private_obligor_face(s, &ask.rivalId));
    if ask.face.0 > cap { return Err(format!("Over your exposure limit to {}. {} available, max {}% of your net worth per borrower.", ask.rivalName, money(cap), crate::fmt::to_fixed(PRIVATE_OBLIGOR_NW * 100.0, 0))); }
    let Some(rec) = lots::resolve_rec(p, s, snap, &ask.bbl) else { return Err("Unknown parcel.".into()) };
    s.cash = JsNum(s.cash.0 - ask.face.0);
    super::fund::log_books(s, "bought", ask.face.0);
    s.cash = JsNum(s.cash.0 + points_cost);
    super::fund::log_books(s, "interest", points_cost);
    {
        let r = &mut s.rivals[ri];
        r.cash = JsNum(r.cash.0 + net_to_borrower);
        if r.stressMs.map_or(0.0, |v| v.0) > 0.0 { r.stressMs = Some(JsNum(max(0.0, r.stressMs.map_or(0.0, |v| v.0) - 2.0))); }
    }
    let me = firm_short(s);
    let month = s.month.0;
    let (rid, rname) = (s.rivals[ri].id.clone(), s.rivals[ri].name.clone());
    let row: CityLoan = serde_json::from_value(serde_json::json!({ "bbl": ask.bbl, "lender": me, "obligorId": rid, "balance": ask.face, "ratePct": ask.ratePct,
        "originM": month, "maturityM": month + ask.termM.0, "origValue": 0, "klass": rec.class.as_str(), "status": "current", "heldBy": "player" })).unwrap();
    let mut row = row; row.origValue = ask.asIs;
    s.cityLoans.get_or_insert_with(JsMap::new).set(&ask.bbl, row);
    super::rivaldebt::sync_debt(s, ri);
    let nid = s.nextNoteId.map_or(1.0, |v| v.0) + 1.0;
    s.nextNoteId = Some(JsNum(nid));
    s.notes.get_or_insert_with(Vec::new).push(Note {
        id: format!("N{}", crate::fmt::number_to_string(nid)), bbl: ask.bbl.clone(), address: ask.address.clone(), originator: me.clone(), obligorId: rid, obligor: rname.clone(),
        face: ask.face, ratePct: ask.ratePct, maturityM: JsNum(month + ask.termM.0), perf: NotePerf::Performing, boughtM: s.month, basis: ask.face,
        collected: JsNum(points_cost), mods: JsNum(0.0), privateOriginated: Some(true), arrears: None, filedM: None, saleM: None, toldM: None,
    });
    if let Some(v) = s.privateAsks.as_mut() { v.retain(|a| a.id != ask.id); } else { s.privateAsks = Some(Vec::new()); }
    news(s, NewsItemKind::Deal, format!("Private loan closed · {me} to {rname} · {} · {} at {}%, {} points, due {}. Net to borrower {}.", ask.address, money(ask.face.0),
        crate::fmt::to_fixed(ask.ratePct.0, 2), crate::fmt::to_fixed(ask.points.0 * 100.0, 1), super::econ::month_label(month + ask.termM.0), money(net_to_borrower)));
    Ok(format!("Lent {}. Points earned {}.", money(ask.face.0), money(points_cost)))
}

/// privateCredit.ts declinePrivateAsk: the ask passed on, and the firm does not ask again for a year.
pub fn decline_private_ask(s: &mut GameState, id: &str) -> Result<String, String> {
    let Some(ask) = s.privateAsks.as_ref().and_then(|v| v.iter().find(|a| a.id == id)).cloned() else { return Err("That loan request is no longer open.".into()) };
    if let Some(v) = s.privateAsks.as_mut() { v.retain(|a| a.id != id); }
    let until = s.month.0 + PRIVATE_QUOTE_COOL_M;
    s.privateQuoteCool.get_or_insert_with(JsMap::new).set(&ask_cool_key(&ask.rivalId), JsNum(until));
    let me = firm_short(s);
    news(s, NewsItemKind::Info, format!("{me} declined {} loan request on {}.", super::takeprivate::poss(&ask.rivalName), ask.address));
    Ok("Declined.".into())
}

/// privateCredit.ts acceptPrivateBorrowQuote: a firm's bridge takes out the deed's whole stack; its cheque from cash,
/// then its partners and its line.
pub fn accept_private_borrow_quote(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, id: &str) -> Result<String, String> {
    let Some(q) = s.privateBorrowQuotes.as_ref().and_then(|v| v.iter().find(|x| x.id == id)).cloned() else { return Err("That offer is no longer open.".into()) };
    if s.month.0 > q.expiresM.0 { return Err("That offer has lapsed.".into()); }
    let (Some(h), Some(_rec)) = (s.holdings.get(&q.bbl).cloned(), lots::resolve_rec(p, s, snap, &q.bbl)) else { return Err("You don't own this building.".into()) };
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| *b == q.bbl)) { return Err("Pledged to your portfolio facility. Release it first.".into()); }
    let Some(li) = s.rivals.iter().position(|r| r.id == q.lenderId).filter(|&i| s.rivals[i].failedM.is_none()) else { return Err("That lender is no longer lending.".into()) };
    let can = { let town = super::maturities::Town::new(s, p); rival_can_lend(s, &town, &s.rivals[li], q.principal.0) };
    if !can { return Err(format!("{} can no longer make this loan.", s.rivals[li].name)); }
    let points_fee = round(q.principal.0 * q.points.0);
    let senior_bal = h.loan.val().map_or(0.0, |l| l.balance.0);
    let mezz_bal = h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0);
    let old_bal = senior_bal + mezz_bal;
    let month = s.month.0;
    let pp = super::facility::prepay_penalty;
    let penalty = h.loan.val().map_or(0.0, |l| pp(l, l.balance.0, month, &s.econ)) + h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| pp(m, m.balance.0, month, &s.econ)) + super::facility::file_due_on(&h);
    let fee = points_fee + penalty;
    let need = max(0.0, old_bal + fee - q.principal.0);
    if need > 0.0 && super::credit::fundable_now(s, dv, p, snap, true) < need {
        return Err(if penalty > 0.0 { format!("You need {} at closing beyond the new loan, more than your cash and available credit. That includes a {} {}.", money(need), money(penalty), super::facility::charge_words(penalty, super::facility::file_due_on(&h))) }
            else if mezz_bal > 0.0 { format!("You need {} at closing beyond the new loan, more than your cash and available credit. The payoff covers both the first mortgage and the mezzanine loan.", money(need)) }
            else { format!("You need {} at closing beyond the new loan, more than your cash and available credit.", money(need)) });
    }
    let net_to_you = q.principal.0 - points_fee;
    let net_draw = q.principal.0 - old_bal;
    { let town = super::maturities::Town::new(s, p); super::paper::fund_cheque(s, &town, li, net_to_you); }
    s.rivals[li].cash = JsNum(s.rivals[li].cash.0 - net_to_you);
    s.cash = JsNum(s.cash.0 + (net_draw - fee));
    super::credit::cover_cash_shortfall(s, dv, p, snap);
    if fee > 0.0 { super::fund::log_books_deed(s, "debtSvc", fee, &q.bbl, false); }
    super::playerloans::log_principal(s, net_draw, &q.bbl);
    let loan: Loan = serde_json::from_value(serde_json::json!({
        "product": "private", "holder": q.lenderName, "floating": true, "bench": "long", "points": q.points, "recourse": false, "prepay": "open",
        "prepayUntilM": month, "principal": q.principal, "balance": q.principal, "ratePct": q.ratePct, "spread": fixed(q.ratePct.0 - s.econ.indexRate.0, 2),
        "ioUntilM": month + q.termM.0, "amortYears": 30, "maturityM": month + q.termM.0, "monthlyPmt": round(q.principal.0 * q.ratePct.0 / 100.0 / 12.0),
        "minDSCR": 0.90, "maxLTV": 0.92, "sweep": false, "cleanQs": 0, "originM": month,
    })).unwrap();
    let mut loan = loan; loan.origValue = Some(JsNum(round(q.asIs.0)));
    {
        let hm = s.holdings.get_mut(&q.bbl).unwrap();
        hm.loan = crate::state::Nullable::Val(loan);
        hm.lastPrivateBridgeM = Some(JsNum(month));
        if hm.mezz.is_some() { hm.mezz = Some(crate::state::Nullable::Null); }
    }
    if let Some(w) = s.workouts.as_mut() { w.remove(&q.bbl); }
    if let Some(v) = s.privateBorrowQuotes.as_mut() { v.retain(|x| x.id != id); } else { s.privateBorrowQuotes = Some(Vec::new()); }
    news(s, NewsItemKind::Deal, format!("Private loan closed · {} · {} · {} at {}%, {} points, due {}. {}Net proceeds {} after payoff.", q.lenderName, q.address, money(q.principal.0),
        crate::fmt::to_fixed(q.ratePct.0, 2), crate::fmt::to_fixed(q.points.0 * 100.0, 1), super::econ::month_label(month + q.termM.0),
        if penalty > 0.0 { format!("Prepayment penalty {}. ", money(penalty)) } else { String::new() }, money(max(0.0, net_to_you - old_bal - penalty))));
    super::loc::sweep_loc_idle_cash(s, true);
    Ok(format!("Borrowed {} from {}.", money(q.principal.0), q.lenderName))
}

/// privateCredit.ts declinePrivateBorrowQuote: the quote passed on, and the deed is not quoted again for a year.
pub fn decline_private_borrow_quote(s: &mut GameState, id: &str) -> Result<String, String> {
    let Some(q) = s.privateBorrowQuotes.as_ref().and_then(|v| v.iter().find(|x| x.id == id)).cloned() else { return Err("That offer is no longer open.".into()) };
    if let Some(v) = s.privateBorrowQuotes.as_mut() { v.retain(|x| x.id != id); }
    let until = s.month.0 + PRIVATE_QUOTE_COOL_M;
    s.privateQuoteCool.get_or_insert_with(JsMap::new).set(&q.bbl, JsNum(until));
    let me = firm_short(s);
    news(s, NewsItemKind::Info, format!("{me} declined {} private loan offer on {}.", super::takeprivate::poss(&q.lenderName), q.address));
    Ok("Declined.".into())
}

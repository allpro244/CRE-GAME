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

/// privateCredit.ts PRIVATE_CASH_RESERVE
pub const PRIVATE_CASH_RESERVE: f64 = 500_000.0;
const PRIVATE_BOOK_NW: f64 = 0.35;
const CREDIT_BOOK_NW: f64 = 0.50;
/// privateCredit.ts PRIVATE_OBLIGOR_NW
pub const PRIVATE_OBLIGOR_NW: f64 = 0.15;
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
fn private_book_face(s: &GameState) -> f64 { notes(s).iter().filter(|n| n.privateOriginated == Some(true)).fold(0.0, |a, n| a + n.face.0) }
/// creditBookFace
pub fn credit_book_face(s: &GameState) -> f64 {
    let purchased = notes(s).iter().filter(|n| n.privateOriginated != Some(true)).fold(0.0, |a, n| a + n.basis.0);
    private_book_face(s) + purchased
}
/// privateCredit.ts creditBookRoom: how much more credit face (originated) or basis (bought) the book carries
pub fn credit_book_room(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> f64 {
    let nw = max(0.0, networth::net_worth(s, dv, p, snap));
    max(0.0, (nw * CREDIT_BOOK_NW - credit_book_face(s)).floor())
}
/// privateCredit.ts privateObligorFace: originated face already out to one firm
pub fn private_obligor_face(s: &GameState, rival_id: &str) -> f64 {
    notes(s).iter().filter(|n| n.privateOriginated == Some(true) && n.obligorId == rival_id).fold(0.0, |a, n| a + n.face.0)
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
pub fn deed_already_liens(s: &GameState, bbl: &str) -> bool {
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
    let why = if bank_shut { "Banks not lending; needs funding this month." }
        else if balloon_soon { "Balloon due within six months; banks will not refinance in time." }
        else if cordage.is_some() && s.econ.creditIdx.0 < 0.85 { "Cordage's rate is uneconomic; asking you instead." }
        else if stressed { "Borrower under stress; does not qualify at a bank." }
        else { return None };
    Some((face, why.to_string()))
}
fn ask_cool_key(rival_id: &str) -> String { format!("ask:{rival_id}") }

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
    let mut cands: Vec<Cand> = Vec::new();
    for ri in 0..s.rivals.len() {
        if s.rivals[ri].failedM.is_some() { continue; }
        let bbls = s.rivals[ri].bbls.clone();
        for bbl in &bbls {
            if deed_already_liens(s, bbl) { continue; }
            let rid = s.rivals[ri].id.clone();
            if s.privateAsks.as_ref().unwrap().iter().any(|a| a.bbl == *bbl || a.rivalId == rid) { continue; }
            if s.privateQuoteCool.as_ref().and_then(|c| c.get(&ask_cool_key(&rid))).map_or(-1.0, |v| v.0) > month { continue; }
            let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { continue };
            if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { continue; }
            let r = &s.rivals[ri];
            let ca = networth::collateral_as_is(&rec, &s.econ, r.occ.map_or(0.7, |v| v.0));
            let as_is = round(if ca != 0.0 && !ca.is_nan() { ca } else {
                let m = land::market_of(&s.econ);
                let lp = LandPx::new(&s.econ, m.as_ref());
                val::asset_value(&lp, &rec, &s.econ, mark::asset_grade(r, &rec), None)
            });
            if as_is < 400_000.0 { continue; }
            let Some((face, why)) = rival_needs_private(s, r, as_is) else { continue };
            if face > sleeve { continue; }
            cands.push(Cand { ri, bbl: bbl.clone(), as_is, face, why });
        }
    }
    if cands.is_empty() { return; }
    let k = (draw(s, "econ") * cands.len() as f64).floor() as usize;
    let pick = &cands[k];
    let rec = lots::resolve_rec(p, s, snap, &pick.bbl).unwrap();
    let rate_pct = fixed(private_base(s) + rrange(s, PRIVATE_PREMIUM.0, PRIVATE_PREMIUM.1), 2);
    let points = fixed(rrange(s, 0.012, 0.028), 3);
    let term_m = round(rrange(s, 6.0, 18.0));
    let id = s.nextPrivateAskId.map_or(1.0, |v| v.0) + 1.0;
    s.nextPrivateAskId = Some(JsNum(id));
    let r = &s.rivals[pick.ri];
    let ask = PrivateCreditAsk {
        id: format!("P{}", crate::fmt::number_to_string(id)), rivalId: r.id.clone(), rivalName: r.name.clone(), bbl: pick.bbl.clone(), address: rec.address.clone(),
        face: JsNum(pick.face), ratePct: JsNum(rate_pct), points: JsNum(points), termM: JsNum(term_m), ltv: JsNum(pick.face / max(1.0, pick.as_is)), asIs: JsNum(pick.as_is),
        why: pick.why.clone(), offeredM: JsNum(month), expiresM: JsNum(month + ASK_LIFE_M),
    };
    let text = format!("Loan request · {} asks {} for {} against {} — {}%, {} points, {} months. {}",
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
pub fn rival_can_lend(s: &GameState, town: &super::maturities::Town, r: &Rival, need: f64) -> bool {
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
fn player_needs_private_borrow(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> Option<(f64, f64, String)> {
    let h = s.holdings.get(bbl)?.clone();
    let rec = lots::resolve_rec(p, s, snap, bbl)?;
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return None; }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) { return None; }
    if let Some(l) = h.loan.val() { if is_private_paper(l) { return None; } }
    if h.mezz.as_ref().and_then(|m| m.val()).is_some_and(|m| m.balance.0 > 0.0) { return None; }
    if let Some(l) = h.loan.val() { if s.month.0 - l.originM.0 < 12.0 { return None; } }
    if let Some(m) = h.lastPrivateBridgeM { if s.month.0 - m.0 < 36.0 { return None; } }
    let (quotes, value, payoff) = super::refi::refi_quotes(s, dv, p, snap, bbl);
    if value < 400_000.0 { return None; }
    let as_is = round(value);
    let cheap: Vec<&super::refi::RefiQuote> = quotes.iter().filter(|q| CHEAP_DESKS.contains(&q.id)).collect();
    let best_cheap = cheap.iter().filter(|q| q.available).fold(0.0, |a, q| max(a, q.max_proceeds));
    let cordage_px = quotes.iter().find(|q| q.id == "cordage").filter(|q| q.available).map_or(0.0, |q| q.max_proceeds);
    let balloon_file = s.workouts.as_ref().and_then(|w| w.get(bbl)).is_some_and(|w| w.cause.as_str() == "balloon");
    let due_soon = h.loan.val().is_some_and(|l| l.maturityM.0 - s.month.0 <= 6.0);
    let cheap_gap = payoff > 0.0 && best_cheap < payoff * 0.95;
    let shut_out = cheap.iter().all(|q| !q.available);
    if !balloon_file && !due_soon && !cheap_gap && !shut_out { return None; }
    if payoff <= 0.0 && !balloon_file { return None; }
    if payoff > 0.0 && best_cheap >= payoff { return None; }
    let ltv = cl(0.45, 0.72, private_advance(s) + 0.03 + if balloon_file { 0.06 } else { 0.0 });
    let cpi = s.econ.cpi.map_or(1.0, |v| v.0);
    let mut principal = round((as_is * ltv) / 25_000.0) * 25_000.0;
    principal = cl(250_000.0 * cpi, 12_000_000.0 * cpi, principal);
    if payoff > 0.0 { principal = max(principal, min(round(payoff / 25_000.0) * 25_000.0, round(as_is * 0.7))); }
    if principal < 250_000.0 { return None; }
    let why = if balloon_file { "Balloon in default; banks will not refinance.".to_string() }
        else if shut_out { "Institutional lenders declined; private lender available.".to_string() }
        else if cheap_gap { format!("Banks max out near {} vs {} due (hold size or DSCR limit).", money(best_cheap), money(payoff)) }
        else if due_soon { "Maturity within six months; permanent lenders will not cover the takeout.".to_string() }
        else { "Bank financing unavailable; bridge loan.".to_string() };
    if !balloon_file && cordage_px >= payoff && payoff > 0.0 { return None; }
    Some((principal, as_is, why))
}

/// privateCredit.ts tickPrivateBorrow: the player's private quotes lapse (and the deed cools), then, while fewer
/// than two are open, a deed that needs one is quoted by the cheapest firm that will lend.
pub fn tick_private_borrow(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    if s.privateBorrowQuotes.is_none() { s.privateBorrowQuotes = Some(Vec::new()); }
    let n = s.privateBorrowQuotes.as_ref().unwrap().len();
    for i in (0..n).rev() {
        let q = s.privateBorrowQuotes.as_ref().unwrap()[i].clone();
        if s.month.0 < q.expiresM.0 { continue; }
        s.privateBorrowQuotes.as_mut().unwrap().remove(i);
        let cool = s.month.0 + PRIVATE_QUOTE_COOL_M;
        s.privateQuoteCool.get_or_insert_with(JsMap::new).set(&q.bbl, JsNum(cool));
        news(s, NewsItemKind::Rumor, format!("{}'s private quote on {} lapsed. Remaining options: Cordage, a sale, or a cure payment.", q.lenderName, q.address));
    }
    if s.privateBorrowQuotes.as_ref().unwrap().len() >= MAX_BORROW_QUOTES { return; }
    let mut cands: Vec<(String, f64, f64, String, usize, f64)> = Vec::new();
    let bbls: Vec<String> = s.holdings.0.iter().map(|(_, h)| h.bbl.clone()).collect();
    for b in bbls {
        if s.privateBorrowQuotes.as_ref().unwrap().iter().any(|q| q.bbl == b) { continue; }
        if s.privateQuoteCool.as_ref().and_then(|c| c.get(&b)).map_or(-1.0, |v| v.0) > s.month.0 { continue; }
        let Some((principal, as_is, why)) = player_needs_private_borrow(s, dv, p, snap, &b) else { continue };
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
    let text = format!("Private loan quote · {} · {} · {} — {}%, {} points, {} months. {}", q.lenderName, q.address, money(principal),
        crate::fmt::to_fixed(rate, 2), crate::fmt::to_fixed(points * 100.0, 1), crate::fmt::number_to_string(term_m), q.why);
    s.privateBorrowQuotes.as_mut().unwrap().push(q);
    news(s, NewsItemKind::Rumor, text);
}

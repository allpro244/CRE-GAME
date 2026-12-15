//! The player borrows private (privateCredit.ts phase B, `tickPrivateBorrow`): a firm's quote to the player lapses
//! (the deed cools), then, where a deed needs private money (`playerNeedsPrivateBorrow`: a lien no cheaper desk
//! clears, at a size the collateral carries) and a firm will write it (`rivalCanLend`: a mandate that buys debt, a
//! rate inside the private band, the advance within what it can deploy), the cheapest such firm quotes.
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::demand::money;
use super::lots::{self, TownSnap};
use super::maturities::Town;
use super::nation::draw;
use super::privatecredit::{private_advance, private_base, PRIVATE_QUOTE_COOL_M};
use super::streetmonth::DeskViews;
use super::{firmbills, mind, position, pricing, quote, refi};

const ASK_LIFE_M: f64 = 2.0;
const MAX_BORROW_QUOTES: usize = 2;
/// privateCredit.ts PRIVATE_PREMIUM: the private band over the debt fund's sheet
const PRIVATE_PREMIUM: (f64, f64) = (2.5, 5.0);
/// privateCredit.ts CHEAP_DESKS: if these clear the balloon, private money stays quiet
const CHEAP_DESKS: [&str; 4] = ["savings", "harbor", "pelican", "conduit"];

fn cl(lo: f64, hi: f64, x: f64) -> f64 { max(lo, min(hi, x)) }
fn news(s: &mut GameState, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Rumor, text, bbl: None, why: None, lease: None });
}
fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * draw(s, "econ") }

/// debt.ts isPrivatePaper
pub fn is_private_paper(l: &Loan) -> bool {
    if l.product == "private" { return true; }
    l.product == "cordage" && l.holder.as_ref().is_some_and(|h| !h.is_empty() && !quote::products().any(|p| p.lender == h.as_str()))
}

/// privateCredit.ts rivalLendRatePct: the lowest coupon that earns the firm its own required return; None if its
/// mandate does not lend
pub fn rival_lend_rate_pct(s: &GameState, r: &Rival) -> Option<f64> {
    let m = mind::mind_of(s, r);
    if !m.r#box.plans.contains(&PlanKind::BuyDebt) { return None; }
    let index = pricing::short_index_of(&s.econ);
    let l = if m.basis == TargetBasis::LeveredIrr { max(0.0, min(0.95, m.ltvTarget.0)) } else { 0.0 };
    let own = (index + m.premiumPp.0) * (1.0 - l) + l * firmbills::line_rate_pct(s, r);
    Some(max(private_base(s) + PRIVATE_PREMIUM.0, own))
}

/// privateCredit.ts rivalCanLend
fn rival_can_lend(s: &GameState, town: &Town, r: &Rival, need: f64) -> bool {
    if r.failedM.is_some() || r.stressMs.is_some_and(|m| m.0 != 0.0 && !m.0.is_nan()) { return false; }
    match rival_lend_rate_pct(s, r) { None => return false, Some(rate) => if rate > private_base(s) + PRIVATE_PREMIUM.1 { return false; } }
    position::position_of(s, Some(town), r).deployable >= need
}

/// privateCredit.ts cheapestLender: of the firms that will write it, the cheapest (ties by id), and its rate
fn cheapest_lender(s: &GameState, town: &Town, need: f64) -> Option<(usize, f64)> {
    let mut best: Option<(usize, f64)> = None;
    for (i, r) in s.rivals.iter().enumerate() {
        if !rival_can_lend(s, town, r, need) { continue; }
        let rate = fixed(rival_lend_rate_pct(s, r).unwrap(), 2);
        let better = match best { None => true, Some((b, br)) => rate < br || (rate == br && r.id < s.rivals[b].id) };
        if better { best = Some((i, rate)); }
    }
    best
}

/// privateCredit.ts playerNeedsPrivateBorrow: (principal, asIs, why)
fn player_needs_private_borrow(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> Option<(f64, f64, String)> {
    let h = s.holdings.get(bbl)?.clone();
    let rec = lots::resolve_rec(p, s, snap, bbl)?;
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return None; }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) { return None; }
    let loan = h.loan.val();
    if loan.is_some_and(is_private_paper) { return None; }
    if h.mezz.as_ref().and_then(|m| m.val()).is_some_and(|m| m.balance.0 > 0.0) { return None; }
    if loan.is_some_and(|l| s.month.0 - l.originM.0 < 12.0) { return None; }
    if h.lastPrivateBridgeM.is_some_and(|m| s.month.0 - m.0 < 36.0) { return None; }

    let (quotes, value, payoff) = refi::refi_quotes(s, dv, p, snap, bbl);
    if value < 400_000.0 { return None; }
    let as_is = round(value);
    let best_cheap = quotes.iter().filter(|q| CHEAP_DESKS.contains(&q.id) && q.available).fold(0.0, |a, q| max(a, q.max_proceeds));
    let cordage_px = quotes.iter().find(|q| q.id == "cordage").map_or(0.0, |q| if q.available { q.max_proceeds } else { 0.0 });

    let balloon_file = s.workouts.as_ref().and_then(|w| w.get(bbl)).is_some_and(|w| w.cause == WorkoutCause::Balloon);
    let due_soon = loan.is_some_and(|l| l.maturityM.0 - s.month.0 <= 6.0);
    let cheap_gap = payoff > 0.0 && best_cheap < payoff * 0.95;
    let shut_out = quotes.iter().filter(|q| CHEAP_DESKS.contains(&q.id)).all(|q| !q.available);
    if !balloon_file && !due_soon && !cheap_gap && !shut_out { return None; }
    if payoff <= 0.0 && !balloon_file { return None; }
    if payoff > 0.0 && best_cheap >= payoff { return None; }

    let ltv = cl(0.45, 0.72, private_advance(s) + 0.03 + if balloon_file { 0.06 } else { 0.0 });
    let mut principal = round((as_is * ltv) / 25_000.0) * 25_000.0;
    let cpi = s.econ.cpi.map_or(1.0, |c| c.0);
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

/// privateCredit.ts tickPrivateBorrow
pub fn tick_private_borrow(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    if s.privateBorrowQuotes.is_none() { s.privateBorrowQuotes = Some(Vec::new()); }
    let mut i = s.privateBorrowQuotes.as_ref().unwrap().len();
    while i > 0 {
        i -= 1;
        let q = &s.privateBorrowQuotes.as_ref().unwrap()[i];
        if s.month.0 < q.expiresM.0 { continue; }
        let q = s.privateBorrowQuotes.as_mut().unwrap().remove(i);
        s.privateQuoteCool.get_or_insert_with(JsMap::new).set(&q.bbl, JsNum(s.month.0 + PRIVATE_QUOTE_COOL_M));
        news(s, format!("{}'s private quote on {} lapsed. Remaining options: Cordage, a sale, or a cure payment.", q.lenderName, q.address));
    }
    if s.privateBorrowQuotes.as_ref().unwrap().len() >= MAX_BORROW_QUOTES { return; }

    let mut candidates: Vec<(String, f64, f64, String, usize, f64)> = Vec::new();
    let keys: Vec<String> = s.holdings.0.iter().map(|(_, h)| h.bbl.clone()).collect();
    for bbl in keys {
        if s.privateBorrowQuotes.as_ref().unwrap().iter().any(|q| q.bbl == bbl) { continue; }
        if s.privateQuoteCool.as_ref().and_then(|c| c.get(&bbl)).map_or(-1.0, |v| v.0) > s.month.0 { continue; }
        let Some((principal, as_is, why)) = player_needs_private_borrow(s, dv, p, snap, &bbl) else { continue };
        let best = { let town = Town::new(s, p); cheapest_lender(s, &town, principal) };
        let Some((li, rate)) = best else { continue };
        candidates.push((bbl, principal, as_is, why, li, rate));
    }
    if candidates.is_empty() { return; }

    let k = (draw(s, "econ") * candidates.len() as f64).floor() as usize;
    let (bbl, principal, as_is, why, li, rate_pct) = candidates.swap_remove(k);
    let address = lots::resolve_rec(p, s, snap, &bbl).unwrap().address;
    let points = fixed(rrange(s, 0.012, 0.028), 3);
    let term_m = round(rrange(s, 6.0, 18.0));
    let id_n = s.nextPrivateBorrowId.map_or(1.0, |v| v.0) + 1.0;
    s.nextPrivateBorrowId = Some(JsNum(id_n));
    let lender = &s.rivals[li];
    let quote = PrivateBorrowQuote {
        id: format!("B{}", crate::fmt::number_to_string(id_n)),
        lenderId: lender.id.clone(), lenderName: lender.name.clone(), bbl, address,
        principal: JsNum(principal), ratePct: JsNum(rate_pct), points: JsNum(points), termM: JsNum(term_m),
        ltv: JsNum(principal / max(1.0, as_is)), asIs: JsNum(as_is), why, offeredM: s.month, expiresM: JsNum(s.month.0 + ASK_LIFE_M),
    };
    let text = format!("Private loan quote · {} · {} · {} — {}%, {} points, {} months. {}",
        quote.lenderName, quote.address, money(quote.principal.0), crate::fmt::to_fixed(rate_pct, 2), crate::fmt::to_fixed(points * 100.0, 1),
        crate::fmt::number_to_string(term_m), quote.why);
    s.privateBorrowQuotes.as_mut().unwrap().push(quote);
    news(s, text);
}

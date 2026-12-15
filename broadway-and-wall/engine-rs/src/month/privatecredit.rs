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
fn private_book_face(s: &GameState) -> f64 { notes(s).iter().filter(|n| n.privateOriginated == Some(true)).fold(0.0, |a, n| a + n.face.0) }
/// creditBookFace
fn credit_book_face(s: &GameState) -> f64 {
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

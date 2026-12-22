//! takeprivate.ts: a board that wants out rings the buyers who could close (`tickTakePrivateApproach`), on the
//! board's own quote for the company (`takePrivateQuote`: what the book is worth and what the board asks).

use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{max, round};
use crate::state::types::{GameState, GameStateTakePrivate, GameStateTakePrivateOffer, NewsItem, NewsItemKind, ParcelRecord, Rival};
use crate::state::JsNum;
use super::seller::{self, SaleWhy};
use super::value::LandPx;
use super::{appraise, firmplans, lots, mark, mind, room};

/// takeprivate.ts money (its own: millions to one place, thousands with no separator).
pub fn money(n: f64) -> String {
    if n.abs() >= 1e9 { return format!("${}B", to_fixed(n / 1e9, 2)); }
    if n.abs() >= 1e6 { return format!("${}M", to_fixed(n / 1e6, 1)); }
    format!("${}K", number_to_string(round(n / 1000.0)))
}

/// takeprivate.ts poss: "Pell Street Holdings'" — not "Holdings's".
pub fn poss(name: &str) -> String { if name.ends_with('s') { format!("{name}'") } else { format!("{name}'s") } }

/// takeprivate.ts capitalOf: the kind of money a firm runs on — its mind's, else what it was dealt as.
pub fn capital_of(r: &Rival) -> String {
    match &r.mind { Some(m) => serde_json::to_value(m.capital).unwrap().as_str().unwrap().to_string(), None => mind::source_of(r) }
}

/// rivals.ts ltvCeiling: its mandate's leverage ceiling.
pub fn ltv_ceiling(s: &GameState, r: &Rival) -> f64 { mind::mind_of(s, r).ltvMax.0 }

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Situation { Distressed, Strained, Healthy }

fn situation_of(s: &GameState, r: &Rival, ltv: f64) -> (Situation, String) {
    let st = r.stressMs.map_or(0.0, |v| v.0);
    if st > 0.0 {
        return (Situation::Distressed, format!("{} is {} month{} behind on loan payments. The board would rather sell the company than hand the lenders its buildings one at a time.",
            r.name, number_to_string(st), if st == 1.0 { "" } else { "s" }));
    }
    let ceiling = ltv_ceiling(s, r);
    if ltv > ceiling * 0.92 {
        return (Situation::Strained, format!("{} is at {}% leverage against a {}% ceiling: one bad year from being a forced seller, and the board knows it.",
            r.name, to_fixed(ltv * 100.0, 0), to_fixed(ceiling * 100.0, 0)));
    }
    if let (Some(o), Some(mo)) = (r.occ, r.mktOcc) {
        if o.0 < mo.0 - 0.08 {
            return (Situation::Strained, format!("{} buildings are {}% let against a market running {}%. They are losing the leasing war.",
                poss(&r.name), to_fixed(o.0 * 100.0, 0), to_fixed(mo.0 * 100.0, 0)));
        }
    }
    (Situation::Healthy, format!("{} is performing and does not need to sell. A board that does not need to sell is paid to.", r.name))
}

/// takeprivate.ts blockers: whether anything stops the deeds moving (the reason's text is the screens').
fn blocked(s: &GameState, r: &Rival) -> bool {
    if s.cityJobs.as_ref().is_some_and(|js| js.iter().any(|j| j.firmId.as_deref() == Some(r.id.as_str()) && j.orphaned != Some(true))) { return true; }
    for b in &r.bbls {
        if s.holdings.get(b).is_some() { return true; }
        if s.cityGroundLeases.as_ref().is_some_and(|g| g.get(b).is_some()) || s.civicLand.as_ref().is_some_and(|c| c.get(b).is_some()) { return true; }
        if s.notes.as_ref().is_some_and(|ns| ns.iter().any(|n| &n.bbl == b)) { return true; }
        if s.talks.as_ref().is_some_and(|t| t.get(b).is_some()) { return true; }
    }
    false
}

/// What tickTakePrivateApproach reads of takePrivateQuote.
pub struct Quote { /// the deeds as the quote lists them (by value, highest first), each at its conveyed value
    pub deed_values: Vec<(String, f64)>, /// the book marked (markRival's aum, rounded)
    pub book_mark: f64, pub available: bool, pub situation: Situation, pub situation_why: String, pub deeds: usize, pub gross: f64, pub debt: f64, pub cash: f64, pub nav: f64, pub keep: f64, pub ask: f64,
    /// the deeds in the quote's order: (bbl, address, value, land) — what a closing conveys, leg by leg
    pub deed_rows: Vec<(String, String, f64, bool)>,
    /// the tenants' deposits that come across with the rolls (Σ depositsOn of each deed's vessel)
    pub deposits: f64,
    /// why it is not for sale (TypeScript's `why`), when it is not
    pub why: Option<String>,
    pub name: String, pub capital: String, pub property_equity: f64,
    /// Σ the least each deed would sell for on the firm's terms (the keep value's sum, before the debt and the cash)
    pub reserve: f64 }

/// takeprivate.ts takePrivateQuote, the numbers (pure: reads the state, draws nothing, writes nothing). Each deed
/// as it conveys (the firm's grade), the least each would sell for on the firm's terms, the ask max(NAV, keep).
pub fn take_private_quote(s: &GameState, lp: &LandPx, recs: room::Recs, mk: Option<&crate::land::market::Market>, r: &Rival) -> Quote {
    let m = mark::mark_rival(s, lp, recs, r);
    let (sit, situation_why) = situation_of(s, r, m.ltv);
    let why = match sit { Situation::Distressed => SaleWhy::Duress, Situation::Strained => SaleWhy::Forced, Situation::Healthy => SaleWhy::Voluntary };
    let (mut deeds, mut gross, mut reserve) = (0usize, 0.0, 0.0);
    let mut listed: Vec<(String, f64)> = Vec::new();
    let mut rows: Vec<(String, String, f64, bool)> = Vec::new();
    let mut deposits = 0.0;
    for b in &r.bbls {
        let Some(rec): Option<ParcelRecord> = recs(b) else { continue };
        let grade = mark::asset_grade(r, &rec);
        // the value and the vessel the deed conveys on (leasing.ts conveyedDeed): its deposits come across with it
        let (value, vessel) = appraise::conveyed_deed(s, lp, &rec, false, Some(grade));
        deposits += vessel.tenants.iter().fold(0.0, |a, t| a + t.deposit.map_or(0.0, |v| v.0));
        let land = rec.class == crate::state::types::AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan());
        rows.push((b.clone(), rec.address.clone(), round(value), land));
        deeds += 1;
        listed.push((b.clone(), round(value)));
        gross += round(value);
        let lot = mk.and_then(|mk| firmplans::lot_of(s, &rec, mk));
        reserve += seller::seller_terms(s, lp, recs, r, &rec, b, max(1.0, value), why, Some(grade), lot.as_ref()).reserve;
    }
    let debt = max(0.0, round(r.debt.0));
    let cash = round(r.cash.0);
    let property_equity = gross - debt;
    let nav = property_equity + cash;
    let keep = reserve - debt + cash;
    let ask = round(max(nav, keep) / 1000.0) * 1000.0;
    let cool = s.takePrivate.as_ref().and_then(|t| t.cool.as_ref()).and_then(|c| c.get(&r.id)).map(|v| v.0);
    let available = r.failedM.is_none() && deeds > 0 && capital_of(r) != "owner_user" && !(property_equity <= 0.0)
        && !cool.is_some_and(|c| s.month.0 < c) && !blocked(s, r);
    // deeds.sort((a, b) => b.value - a.value), in V8's order (a NaN difference reads as a tie there)
    super::firmops::js_sort_by(&mut listed, |a, b| b.1 - a.1);
    super::firmops::js_sort_by(&mut rows, |a, b| b.2 - a.2);
    let why = if available { None } else { Some(not_for_sale(s, recs, r, deeds, property_equity, cool)) };
    Quote { deed_values: listed, book_mark: round(m.aum), available, situation: sit, situation_why, deeds, gross, debt, cash, nav, keep, ask,
        deed_rows: rows, deposits, why, name: r.name.clone(), capital: capital_of(r), property_equity, reserve }
}

/// takePrivateQuote's refusals, in its order (with takeprivate.ts blockers): why the firm is not for sale.
fn not_for_sale(s: &GameState, recs: room::Recs, r: &Rival, deeds: usize, property_equity: f64, cool: Option<f64>) -> String {
    if r.failedM.is_some() {
        return if r.takenPrivateM.is_some() { "You already own this firm.".into() } else { format!("{} is gone. What is left is the receiver's.", r.name) };
    }
    if deeds == 0 { return format!("{} owns nothing. There is nothing to buy.", r.name); }
    if capital_of(r) == "owner_user" {
        return format!("{} is a company that owns its own premises, not a real estate firm. There is no portfolio for sale, only a business you do not want.", r.name);
    }
    if property_equity <= 0.0 {
        return format!("{} buildings no longer cover their loans. The equity is worth nothing and the board cannot sell what the lenders own. That conversation is with the receiver.", poss(&r.name));
    }
    if let Some(c) = cool.filter(|c| s.month.0 < *c) {
        return format!("{} board turned you down. They will not take the call again before {}.", poss(&r.name), super::econ::month_label(c));
    }
    if s.cityJobs.as_ref().is_some_and(|js| js.iter().any(|j| j.firmId.as_deref() == Some(r.id.as_str()) && j.orphaned != Some(true))) {
        return format!("{} has a building under construction. A construction lender does not agree to a new owner mid-job. Wait until the building is finished.", r.name);
    }
    for b in &r.bbls {
        let addr = recs(b).map_or_else(|| b.clone(), |x| x.address.clone());
        if s.holdings.get(b).is_some() { return format!("The record shows you already own {addr}. The title company will not close this until that is straightened out."); }
        if s.cityGroundLeases.as_ref().is_some_and(|g| g.get(b).is_some()) || s.civicLand.as_ref().is_some_and(|c| c.get(b).is_some()) { return format!("{addr} is on leased or city land, so it cannot be sold with the company."); }
        if s.notes.as_ref().is_some_and(|ns| ns.iter().any(|n| &n.bbl == b)) { return format!("You hold the loan on {addr}. Settle that loan before buying the borrower."); }
        if s.talks.as_ref().is_some_and(|t| t.get(b).is_some()) { return format!("You are already negotiating for {addr}. Finish or walk from that deal first."); }
    }
    String::new()
}

/// takeprivate.ts tickTakePrivateApproach: once a year (July), at most one call every three years, a board whose
/// situation is a reason to sell has its banker ring the player, when the cheque is inside what it could raise.
pub fn tick_take_private_approach(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>) {
    let month = s.month.0;
    if let Some(tp) = s.takePrivate.as_mut() {
        if tp.offer.as_ref().is_some_and(|o| month > o.expiresM.0) { tp.offer = None; }
    }
    if s.gameOver.val().is_some() || month % 12.0 != 6.0 { return; }
    let tp = s.takePrivate.as_ref();
    if tp.is_some_and(|t| t.offer.is_some()) { return; }
    if let Some(l) = tp.and_then(|t| t.lastApproachM) { if month - l.0 < 36.0 { return; } }
    if !super::econ::news_chance(s, "take-private-approach", 0.5) { return; }
    let purse = {
        super::credit::loc_memo_clear();
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = super::streetmonth::DeskViews::new(p);
        super::credit::fundable_now(s, &mut dv, p, &mut snap, true)
    };
    if purse <= 0.0 { return; }
    if s.holdings.len() < 2 { return; }
    let best: Option<(usize, Quote)> = {
        let s: &GameState = s;
        let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
        let mk = super::land::market_of(&s.econ);
        let lp = LandPx::new(&s.econ, mk.as_ref());
        let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
        let tax = firmplans::transfer_tax_rate(s);
        let mut best: Option<(usize, Quote)> = None;
        for (i, r) in s.rivals.iter().enumerate() {
            if r.failedM.is_some() { continue; }
            if r.bbls.len() < 2 || capital_of(r) == "owner_user" { continue; }
            if s.cityJobs.as_ref().is_some_and(|js| js.iter().any(|j| j.firmId.as_deref() == Some(r.id.as_str()) && j.orphaned != Some(true))) { continue; }
            if let Some(c) = s.takePrivate.as_ref().and_then(|t| t.cool.as_ref()).and_then(|c| c.get(&r.id)) { if month < c.0 { continue; } }
            let aum = r.aum.map_or(0.0, |v| v.0);
            let eq = aum - r.debt.0;
            if eq <= 0.0 { continue; }
            let est = (eq + r.debt.0) * 0.40 + aum * 0.026;
            if est > purse { continue; }
            let q = take_private_quote(s, &lp, &recs, mk.as_ref(), r);
            if !q.available || q.situation == Situation::Healthy { continue; }
            let need_est = (q.ask - q.cash + q.debt) * 0.42 + q.gross * tax;
            if need_est > purse { continue; }
            if best.as_ref().is_none_or(|(_, b)| q.gross > b.gross) { best = Some((i, q)); }
        }
        best
    };
    let Some((i, q)) = best else { return };
    let (id, name) = (s.rivals[i].id.clone(), s.rivals[i].name.clone());
    let tp = s.takePrivate.get_or_insert_with(|| GameStateTakePrivate { cool: None, lastApproachM: None, offer: None, done: None });
    tp.lastApproachM = Some(JsNum(month));
    tp.offer = Some(GameStateTakePrivateOffer { firmId: id, name: name.clone(), m: JsNum(month), expiresM: JsNum(month + 4.0), ask: JsNum(q.ask), why: q.situation_why.clone() });
    let text = format!("Company for sale · {name}: banker approached you. {} Ask {}: {} buildings appraised at {}, {} debt, {} cash. Details on the Competitors page.",
        q.situation_why, money(q.ask), q.deeds, money(q.gross), money(q.debt), money(q.cash));
    s.news.insert(0, NewsItem { q: JsNum(month), kind: NewsItemKind::from_js("deal").unwrap(), text, bbl: None, why: None, lease: None });
}

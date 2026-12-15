//! THE PLAYER'S LISTINGS AND SALES (actions.ts tickSales and what it calls; RUST_PORT_PLAN.md phase 3).
//!
//! So far: the holdout. An assembler that owns lots around your deed prices the site your deed completes
//! (actions.ts holdoutAssembler, assemblageGain).
use crate::state::types::*;
use crate::state::JsMap;
use super::lots::{self, TownSnap};
use super::value::LandPx;

/// `adjacency?.[bbl] ?? []` (state::ADJACENCY; none when the city has none, as TS's null).
pub fn neighbours(bbl: &str) -> Vec<String> {
    crate::state::ADJACENCY.with(|a| a.borrow().as_ref().and_then(|m| m.get(bbl)).cloned().unwrap_or_default())
}

/// actions.ts assemblageGain: the block with the holdout in it, cleared, on the firm's own plans, less the
/// demolition of every building on it, less its own number as owner on each lot it already holds there.
pub fn assemblage_gain(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, ri: usize, rec: &ParcelRecord) -> f64 {
    let nbrs = neighbours(&rec.bbl);
    let mut lot = rec.lotArea.0;
    let mut demo = if rec.bldgArea.0 > 0.0 { super::value::wreck_cost(rec.bldgArea.0, s.econ.costIdx.0) } else { 0.0 };
    // the lots it holds there, and each building's view at the market's appraisal (read first: plans.ts
    // planValues builds it when handed none, and the player's own deed reads the state mutably)
    let mut held_lots: Vec<(String, ParcelRecord, Option<super::dealview::DealView>)> = Vec::new();
    let bbls = s.rivals[ri].bbls.clone();
    for b in &bbls {
        if !nbrs.contains(b) { continue; }
        let Some(pr) = lots::resolve_rec(p, s, snap, b) else { continue };
        let v = super::firmdeals::default_view(s, p, &pr, false);
        held_lots.push((b.clone(), pr, v));
    }
    let st: &GameState = s;
    let r = &st.rivals[ri];
    let m = super::land::market_of(&st.econ);
    let lp = LandPx::new(&st.econ, m.as_ref());
    let snap_c = std::cell::RefCell::new(&mut *snap);
    let recs = |b: &str| lots::resolve_rec(p, st, &mut **snap_c.borrow_mut(), b);
    let mut held = 0.0;
    for (b, pr, v) in &held_lots {
        lot += pr.lotArea.0;
        if pr.bldgArea.0 > 0.0 { demo += super::value::wreck_cost(pr.bldgArea.0, st.econ.costIdx.0); }
        let o = super::firmplans::PlanOpts { owner: true, held_m: Some(super::seller::deed_held_m(st, r, b)), end_m: super::team::deed_end_m(st, r, b), exit_px: None, income: false };
        let lt = m.as_ref().and_then(|mk| super::firmplans::lot_of(st, pr, mk));
        held += super::firmplans::firm_limit(st, &lp, &recs, r, pr, v.as_ref(), &o, lt.as_ref()).map_or(0.0, |l| l.max);
    }
    let mut block = rec.clone();
    block.class = AssetClass::Land;
    block.bldgArea = crate::state::JsNum(0.0);
    block.lotArea = crate::state::JsNum(lot);
    let lt = m.as_ref().and_then(|mk| super::firmplans::lot_of(st, &block, mk));
    let whole = super::firmplans::firm_limit(st, &lp, &recs, r, &block, None, &super::firmplans::PlanOpts::default(), lt.as_ref()).map_or(0.0, |l| l.max);
    whole - demo - held
}

/// actions.ts holdoutAssembler: the living assembler (its plans assemble or redevelop) that owns a lot next to
/// yours and whose assemblage gain is largest (ties by id): (its index, the lots it owns there, the gain).
pub fn holdout_assembler(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, rec: &ParcelRecord, bbl: &str, skip: &[String]) -> Option<(usize, f64, f64)> {
    let nbrs = neighbours(bbl);
    if nbrs.is_empty() { return None; }
    let mut best: Option<(usize, f64, f64)> = None;
    for ri in 0..s.rivals.len() {
        let r = &s.rivals[ri];
        if r.failedM.is_some() { continue; }
        if r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) || skip.contains(&r.id) { continue; }
        let plans = super::mind::mind_of(s, r).r#box.plans;
        if !plans.iter().any(|k| matches!(k, PlanKind::Assemble | PlanKind::Redevelop)) { continue; }
        let n = s.rivals[ri].bbls.iter().filter(|b| nbrs.contains(b)).count() as f64;
        if n < 1.0 { continue; }
        let gain = assemblage_gain(s, p, snap, ri, rec);
        if !(gain > 0.0) { continue; }
        let better = match best { None => true, Some((bi, _, bg)) => gain > bg || (gain == bg && s.rivals[ri].id < s.rivals[bi].id) };
        if better { best = Some((ri, n, gain)); }
    }
    best
}

// ---------------------------------------------------------------- the quiet listing's offer

/// actions.ts StreetBid: a firm in the room for your sale (roomForYourSale).
#[derive(Clone, Debug)]
pub struct StreetBid { pub ri: usize, pub bid: f64, pub walk: f64, pub w: f64, pub afford: f64, pub plan: Option<String> }

/// actions.ts quietOffer's answer: the top bid, its price, the cover (its bid the cover's own answer), its
/// opening and first month, and the count of others in the room.
#[derive(Clone, Debug)]
pub struct QuietOffer { pub top: StreetBid, pub price: f64, pub cover: Option<StreetBid>, pub open: f64, pub t0: f64, pub rivals: f64 }

/// actions.ts ownReadOnListing: a firm's own read of what your listed building fetches, the ask when it has none.
pub fn own_read_on_listing(s: &GameState, lp: &LandPx, rec: &ParcelRecord, ask: f64, r: &Rival) -> f64 {
    let hd = s.holdings.get(&rec.bbl);
    let own = super::sellerread::own_read_of(s, lp, r, rec, &rec.bbl, ask, hd.map(|h| h.condition.as_str()), hd.and_then(|h| h.condIdx).map(|v| v.0), None);
    if own > 0.0 { own } else { ask }
}
/// actions.ts openingOnListing: the posted-price optimum against its read of your floor, never over the ask.
pub fn opening_on_listing(ask: f64, walk: f64, rho_f: f64) -> f64 {
    crate::jsnum::min(ask, super::negotiation::posted_opening(walk, crate::jsnum::min(ask, rho_f), super::tables::VALUATION_SD))
}

/// actions.ts quietOffer: each firm in the room answers your ask on its own line; the best answer from a firm
/// whose number you have not let go is the offer, pushed to the cover's number when both take the ask.
pub fn quiet_offer(s: &GameState, lp: &LandPx, classes: &[&str], rec: &ParcelRecord, sale: &HoldingSale, room: &[StreetBid]) -> Option<QuietOffer> {
    use super::negotiation as N;
    let (ask, t) = (sale.ask.0, s.month.0);
    let hz = super::firmdeals::class_hazard(s, classes, rec.class.as_str());
    let mut ids: Vec<&str> = Vec::new();
    for b in room { let id = s.rivals[b.ri].id.as_str(); if !ids.contains(&id) { ids.push(id); } }
    let rivals = crate::jsnum::max(0.0, ids.len() as f64 - 1.0);
    let (cr_c, cr_z) = super::firmdeals::concession_read(s, "player");
    let sigma = super::tables::VALUATION_SD * crate::jsnum::max(0.0, 1.0 - cr_z).sqrt();
    struct Ans { b: StreetBid, b0: f64, t0: f64, px: f64, takes: bool }
    let mut answers: Vec<Ans> = Vec::new();
    for b in room {
        let r = &s.rivals[b.ri];
        let t0 = sale.firmT0.as_ref().and_then(|m| m.get(&r.id)).map_or(t, |v| v.0);
        let rho_f = own_read_on_listing(s, lp, rec, ask, r);
        let rhat = crate::jsnum::min(ask * crate::fmath::exp(-cr_c.unwrap_or(0.0)), rho_f);
        let bk = N::BuyerBook { w: b.walk, rho_f, b0: opening_on_listing(ask, b.walk, rho_f), t0, tb: super::firmdeals::chase_ends(s, r, t0), top: Some(b.walk), h: hz,
            rivals: if rivals > 0.0 { Some(rivals) } else { None }, seller: Some((rhat, sigma)), alt: None, fin: false, line: None };
        let (kind, price, _, _) = N::buyer_answer(&bk, t, ask, false);
        let px = match kind { "accept" => ask, "counter" => price, _ => 0.0 };
        if px > 0.0 { answers.push(Ans { b: b.clone(), b0: bk.b0, t0, px, takes: kind == "accept" }); }
    }
    let id_of = |a: &Ans| s.rivals[a.b.ri].id.clone();
    super::firmops::js_sort_by(&mut answers, |x, y| {
        let d = y.px - x.px; if d != 0.0 && !d.is_nan() { return d; }
        let d = y.b.walk - x.b.walk; if d != 0.0 && !d.is_nan() { return d; }
        if id_of(x) < id_of(y) { -1.0 } else { 1.0 }
    });
    let ti = answers.iter().position(|x| sale.passed.as_ref().and_then(|m| m.get(&id_of(x))).map_or(0.0, |v| v.0) < x.px)?;
    let top = &answers[ti];
    let cover = answers.iter().enumerate().find(|(j, x)| *j != ti && id_of(x) != id_of(top)).map(|(_, x)| x);
    let price = match cover { Some(c) if top.takes && c.takes => crate::jsnum::max(ask, crate::jsnum::min(top.b.walk, c.b.bid)), _ => top.px };
    Some(QuietOffer { top: top.b.clone(), price: N::tick_down(price), cover: cover.map(|c| StreetBid { bid: c.px, ..c.b.clone() }), open: top.b0, t0: top.t0, rivals })
}

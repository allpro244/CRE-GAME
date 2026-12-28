//! The player's answer to a letter of intent at one of its buildings (leasing.ts respondLOI): accept (sign it,
//! drawing the line for a cheque the account cannot cover), counter (the tenant tours or answers by comparing
//! the terms against its reservation: takes them, comes back once at its best, or walks; or it signed at the
//! runner-up while it toured), or pass. TS works on a clone and hands back the original state on a refusal;
//! here the state is changed in place and restored on those paths.
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::leasedesk::{bump_of, net_effective_psf, owner_effective_psf};
use super::leasereads as lr;
use super::lots::{self, TownSnap};
use super::streetmonth::DeskViews;
use super::{credit, demand::money, devlease, econ::month_label, holding, signing, tenantmkt as tm, value};

/// leasing.ts TERM_PUSH_FSTAR / TERM_CUT_FSTAR
const TERM_PUSH_FSTAR: f64 = 0.08;
const TERM_CUT_FSTAR: f64 = 0.04;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Action { Accept, Counter, Pass }

#[derive(Clone, Copy, Default, Debug)]
pub struct Counter {
    pub rent_psf: Option<f64>, pub ti_psf: Option<f64>, pub free_m: Option<f64>, pub bump_pct: Option<f64>,
    pub term_m: Option<f64>, pub best_final: bool, pub due: bool,
}

fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
fn open_term(l: &LOI) -> f64 { l.openTermM.map_or(l.termM.0, |v| v.0) }

/// termBandWidthM
pub fn term_band_width_m(credit: f64) -> f64 { let (lo, hi) = lr::term_band_m(credit); max(12.0, hi - lo) }
/// termPushBands
pub fn term_push_bands(l: &LOI, ask_term_m: f64) -> f64 { (ask_term_m - open_term(l)) / term_band_width_m(l.credit.0) }
/// termIndifferenceShift
pub fn term_indifference_shift(l: &LOI, ask_term_m: f64) -> f64 {
    let d = term_push_bands(l, ask_term_m);
    -(if d >= 0.0 { d * TERM_PUSH_FSTAR } else { -d * TERM_CUT_FSTAR })
}

/// runnerUpOpen
fn runner_up_open(s: &GameState, bbl: &str, use_: &str) -> bool {
    if s.holdings.get(bbl).is_some() { return false; }
    let Some(roll) = s.econ.streetRolls.as_ref().and_then(|r| r.get(bbl)) else { return false };
    roll.vac.as_ref().is_some_and(|v| v.get(use_).is_some())
}

pub enum Answer { Took, Countered(f64), Walked }
/// tenantAnswer
pub fn tenant_answer(l: &LOI, ne_open: f64, ne_ask: f64, best_final: bool, term_cost: f64) -> Answer {
    let res = l.resNE.map_or(ne_open, |v| v.0) - max(0.0, term_cost);
    if ne_ask <= res + 1e-6 { return Answer::Took; }
    if best_final { return Answer::Walked; }
    Answer::Countered(max(ne_open, min((ne_open + ne_ask) / 2.0, res)))
}

/// rentForNE
pub fn rent_for_ne(l: &LOI, target: f64, ti: f64, free_m: f64, bump: f64) -> f64 {
    let at0 = net_effective_psf(l, 0.0, ti, Some(free_m), Some(bump));
    let at1 = net_effective_psf(l, 1.0, ti, Some(free_m), Some(bump));
    let slope = at1 - at0;
    if slope > 1e-9 { (target - at0) / slope } else { f64::NAN }
}

struct Ask { rent: f64, ti: f64, free: f64, bump: f64, term: f64 }
/// counterBack: its last word, at `target` on its own scale. WHAT IT ASKS FOR IS WHAT COSTS IT MOST TO FIND ITSELF. One whose money costs more than the
/// landlord's (`owner_rate`) wants the fit-out paid for and gives rent for it; one whose money costs less fits the space out itself, takes
/// no more of the landlord's than was offered, and wants the rent down. Both sides are better off than at the middle of the
/// two offers. `owner_most`: the most fit-out the landlord has said it pays, $/sf.
fn counter_back(l: &mut LOI, target: f64, a: &Ask, owner_rate: f64, owner_most: f64) {
    let ot = open_term(l);
    l.stage = Some(LOIStage::Countered);
    let open_ti = l.openTiPsf.map_or(a.ti, |v| v.0);
    let cti = match (l.moneyPct, l.buildPsf) {
        (Some(r), Some(most)) if r.0 / 100.0 > owner_rate => max(a.ti, round(max(open_ti, most.0)).min(owner_most.floor())),
        (Some(_), Some(_)) => round(min(a.ti, open_ti)),
        _ => round((a.ti + open_ti) / 2.0),
    };
    let cfree = round((a.free + l.openFreeM.map_or(a.free, |v| v.0)) / 2.0);
    let cbump = round(((a.bump + l.openBumpPct.map_or(a.bump, |v| v.0)) / 2.0) * 4.0) / 4.0;
    l.counterTiPsf = Some(JsNum(cti));
    l.counterFreeM = Some(JsNum(cfree));
    l.counterBumpPct = Some(JsNum(cbump));
    l.termM = JsNum(if a.term != ot { 12.0 * max(1.0, round((a.term + ot) / 24.0)) } else { a.term });
    let r = rent_for_ne(l, target, cti, cfree, cbump);
    let open = l.openRentPsf.map_or(a.rent, |v| v.0);
    // (more rent than was asked only where more fit-out was asked for with it)
    let crent = fixed(min(if cti > a.ti { f64::INFINITY } else { a.rent }, max(0.0, if r.is_finite() { r } else { open })), 2);
    l.counterWhy = l.moneyPct.and_then(|m| {
        let pct = to_fixed(m.0, 1);
        if m.0 / 100.0 > owner_rate { (cti > a.ti).then(|| format!("Money costs them {pct}% a year, so they want your TI and will pay rent for it")) }
        else if l.kind == LOIKind::Renewal { None }
        else { Some(format!("Money costs them only {pct}% a year, so they will pay for their own TI and want lower rent")) }
    });
    l.counterRentPsf = Some(JsNum(crent));
    l.rentPsf = JsNum(crent);
    l.tiPsf = JsNum(cti);
    l.freeM = JsNum(cfree);
    l.bumpPct = Some(JsNum(cbump));
}

/// counterBack, for the auto desk's counter (tenantCounterOutcome)
#[allow(clippy::too_many_arguments)]
pub fn counter_back_pub(l: &mut LOI, target: f64, rent: f64, ti: f64, free: f64, bump: f64, term: f64, owner_rate: f64, owner_most: f64) {
    counter_back(l, target, &Ask { rent, ti, free, bump, term }, owner_rate, owner_most);
}

/// managedRentPsfYr(rec, econ, h, loi.use): the use's own market, or the building's blend without one
pub fn market_rent(rec: &ParcelRecord, e: &Econ, h: &Holding, use_: Option<&str>) -> f64 {
    let hv = holding::HoldView::of(h);
    match use_ {
        Some(u) => holding::managed_rent_psf_yr(rec, e, &hv, u),
        None => value::blend_by(rec, |u| super::rent::use_rent_psf_yr(rec, e, hv.condition, u, hv.cond_idx) * holding::face_gross_up(e, u))
            * holding::ask_premium(&hv, ""),
    }
}

/// WHAT OTHERS SIGN AT for the letter's space, after free rent and fit-out: the market rent every page shows, whatever this building
/// asks. (`market_rent` carries the owner's own ask, so an ask raised 30% came back in the reply as a market 30% dearer.)
fn signs_at(rec: &ParcelRecord, e: &Econ, h: &Holding, use_: Option<&str>) -> f64 {
    let at = |u: &str| super::rent::use_rent_psf_yr(rec, e, h.condition.as_str(), u, h.condIdx.map(|c| c.0));
    use_.map_or_else(|| value::blend_by(rec, |u| at(u)), at)
}

fn remove_loi(s: &mut GameState, id: f64) { s.lois.retain(|o| o.id.0 != id); }
fn put_loi(s: &mut GameState, l: LOI) { if let Some(o) = s.lois.iter_mut().find(|o| o.id.0 == l.id.0) { *o = l; } }

/// What the sign closure leaves behind: whether the line was drawn (and the letter as it stood at the draw,
/// which is what TS's `next.lois` holds from then on: drawLoc's clone orphans the letter object).
struct Signed { drawn: f64, at_draw: Option<LOI> }

/// respondLOI's `sign`: Err(why) on a refusal
fn sign(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, rec: &ParcelRecord, fee: Option<f64>, l: &mut LOI, out: &mut Signed) -> Result<(), String> {
    // The job holds the signed terms until delivery, when the fit-out is funded.
    if l.kind == LOIKind::Prelease { return devlease::commit_prelease(s, l, rec); }
    let (cost, own) = (signing::loi_signing_cash(l), signing::signing_need(s, l));
    if s.cash.0 < own {
        let short = ((own - s.cash.0) / 1000.0).ceil() * 1000.0;
        let mut dv = DeskViews::new(p);
        let avail = credit::loc_available(s, &mut dv, p, snap);
        if short > avail {
            let ti = round(l.tiPsf.0 * l.sf.0);
            return Err(format!("Signing costs {}{}. You are {} short, available credit {}.", money(cost), if own < cost { format!(", your part {}", money(own)) } else { String::new() }, money(short), money(avail))
                + &if ti > 0.0 { format!(" TI is {}. Counter with no TI and a lower rent to have the tenant pay for it.", money(ti)) } else { String::new() });
        }
        let mut dv = DeskViews::new(p);
        credit::draw_loc(s, &mut dv, p, snap, short)?;
        out.drawn = short;
        out.at_draw = Some(l.clone());
    }
    if s.holdings.get(&l.bbl).is_none() { return Err("You no longer control that building.".into()); }
    let b = l.bbl.clone();
    let (was, line) = (s.cash.0, s.loc.balance.0);
    signing::sign_loi(s, rec, &b, l, fee)?;
    credit::settle_short(s, p, was)?;
    out.drawn += max(0.0, s.loc.balance.0 - line);
    Ok(())
}

/// respondLOI's drawNote
fn draw_note(drawn: f64) -> String { if drawn != 0.0 { format!(" Drew {} on the line of credit.", money(drawn)) } else { String::new() } }

/// sweepTour
fn sweep_tour(s: &mut GameState, l: &LOI, address: &str) {
    let Some(t) = l.tourId else { return };
    let lost: Vec<String> = s.lois.iter().filter(|o| o.tourId.map(|v| v.0) == Some(t.0) && o.id.0 != l.id.0).map(|o| o.name.clone()).collect();
    if lost.is_empty() { return; }
    s.lois.retain(|o| o.tourId.map(|v| v.0) != Some(t.0) || o.id.0 == l.id.0);
    news(s, NewsItemKind::Info, format!("{} lost the space at {} to {}.", lost.join(" and "), address, l.name));
}

/// leasing.ts respondLOI. Ok is TS's `msg`; Err is its `err` (with the state as TS returns it: the original on most
/// refusals).
pub fn respond_loi(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, id: f64, action: Action, counter: Option<Counter>) -> Result<String, String> {
    // a new state object to the line's memo
    credit::loc_memo_clear();
    let orig = s.clone();
    // TS answers on a clone, which carries no noted reserves (GameState.monthReserve: keyed by the firms' objects, which the clone replaces)
    s.monthReserve = None;
    let restore = |s: &mut GameState, e: String| -> Result<String, String> { *s = orig.clone(); credit::loc_memo_clear(); Err(e) };
    let Some(idx) = s.lois.iter().position(|l| l.id.0 == id) else { return restore(s, "That LOI has expired.".into()) };
    let mut loi = s.lois[idx].clone();
    let (rec, h) = if loi.kind == LOIKind::Prelease {
        let Some(view) = devlease::letter_view(s, &loi) else {
            remove_loi(s, id);
            return Err("That building is no longer under construction.".into());
        };
        view
    } else {
        let rec = lots::resolve_rec(p, s, snap, &loi.bbl);
        let (Some(rec), Some(h)) = (rec, s.holdings.get(&loi.bbl).cloned()) else { return restore(s, "You no longer control that building.".into()) };
        (rec, h)
    };
    if loi.kind != LOIKind::Prelease && s.developments.get(&loi.bbl).is_some() {
        remove_loi(s, id);
        return Err("That building is being rebuilt, so the space is gone. Letter withdrawn.".into());
    }
    if h.groundLeased == Some(true) {
        remove_loi(s, id);
        return Err("Ground leased. The tenant who leases your land controls leasing here.".into());
    }
    let address = rec.address.clone();
    let mut sg = Signed { drawn: 0.0, at_draw: None };

    match action {
        Action::Accept => {
            if let Some(a) = loi.awaitM { return restore(s, format!("They have your counter and are touring other space. Answer due {}.", month_label(a.0))); }
            if let Err(e) = sign(s, p, snap, &rec, signing::exclusive_fee_rate(Some(&h), Some(&loi)), &mut loi, &mut sg) { return restore(s, e); }
            sweep_tour(s, &loi, &address);
            remove_loi(s, id);
            if loi.kind == LOIKind::Prelease {
                let delivery = month_label(loi.deliverM.unwrap_or(s.month).0);
                let pct = round(100.0 * devlease::preleased_share(s, &loi.bbl));
                return Ok(format!("Pre-lease signed: {} at {}, delivery {}. {}% pre-leased.", loi.name, address, delivery, number_to_string(pct)));
            }
            let q = s.month.0;
            signing::withdraw_dead_letters(s, p, snap, q, Some(&loi.bbl));
            let roll = s.holdings.get(&loi.bbl).unwrap_or(&h);
            let occ_pct = 100.0 * signing::lettable_occ(&rec, roll);
            let free_bit = if loi.freeM.0 != 0.0 && !loi.freeM.0.is_nan() {
                format!(" {} month{} free rent before cash rent starts.", number_to_string(loi.freeM.0), if loi.freeM.0 == 1.0 { "" } else { "s" })
            } else { String::new() };
            Ok(format!("Lease signed. {} is {}% leased.{}", address, to_fixed(occ_pct, 0), free_bit) + &draw_note(sg.drawn))
        }
        Action::Counter => {
            let c = counter.unwrap_or_default();
            if loi.stage == Some(LOIStage::Countered) { return restore(s, "Their counter was final. Sign or decline.".into()); }
            let due = c.due;
            if loi.countered == Some(true) && !due {
                return restore(s, match loi.awaitM { Some(a) => format!("They are touring other space. Answer due {}.", month_label(a.0)), None => "You already countered. Waiting on their reply.".into() });
            }
            loi.countered = Some(true);
            loi.pending = None;
            loi.awaitM = None;
            if !due {
                let m1 = s.month.0 + 1.0;
                for o in s.lois.iter_mut() {
                    // (one already weighing your counter keeps the month it answers in)
                    if o.awaitM.is_none() && o.tourId.is_some() && o.tourId.map(|v| v.0) == loi.tourId.map(|v| v.0) && o.id.0 != loi.id.0 {
                        o.expiresM = JsNum(min(o.expiresM.0, m1));
                    }
                }
            }
            if loi.openRentPsf.is_none() { loi.openRentPsf = Some(loi.rentPsf); }
            if loi.openTiPsf.is_none() { loi.openTiPsf = Some(loi.tiPsf); }
            if loi.openFreeM.is_none() { loi.openFreeM = Some(loi.freeM); }
            if loi.openBumpPct.is_none() { loi.openBumpPct = Some(JsNum(bump_of(loi.bumpPct))); }
            if loi.openTermM.is_none() { loi.openTermM = Some(loi.termM); }
            let a = Ask {
                rent: c.rent_psf.map_or(fixed(loi.rentPsf.0 * 1.06, 2), |v| fixed(v, 2)),
                ti: c.ti_psf.map_or(round(loi.tiPsf.0 * 0.7), round),
                free: c.free_m.map_or(loi.freeM.0, |v| max(0.0, round(v))),
                bump: c.bump_pct.map_or(bump_of(loi.bumpPct), |v| round(max(0.0, min(5.0, v)) * 4.0) / 4.0),
                term: c.term_m.map_or(loi.termM.0, |v| max(12.0, round(v))),
            };
            let use_s = loi.r#use.map(|u| u.as_str().to_string());
            let market = signs_at(&rec, &s.econ, &h, use_s.as_deref());
            let (open_ti, open_free, open_bump, ot, opened_at) = (loi.openTiPsf.unwrap().0, loi.openFreeM.unwrap().0, loi.openBumpPct.unwrap().0, loi.openTermM.unwrap().0, loi.openRentPsf.unwrap().0);
            let mut term_view = loi.clone();
            term_view.termM = JsNum(a.term);
            let years = max(1.0, a.term / 12.0);
            let ne_ask = net_effective_psf(&term_view, a.rent, a.ti, Some(a.free), Some(a.bump));
            // what you keep of that rent after free months and the fit-out, as the card says it (the tenant weighs its own figure)
            let you_net = owner_effective_psf(&term_view, a.rent, a.ti, Some(a.free), Some(a.bump));
            let best_final = c.best_final;
            let use_k = use_s.clone().unwrap_or_else(|| rec.class.as_str().to_string());
            let search_m = if use_k == "office" || use_k == "retail" || use_k == "industrial" { tm::search_months(&use_k) } else { 0.0 };
            let pat = loi.patienceM.map_or(0.0, |v| v.0);
            let tour_m = if !due && !best_final && loi.altBbl.is_some() && pat > 1.0 { if pat >= search_m && search_m > 0.0 { 2.0 } else { 1.0 } } else { 0.0 };
            // a sitting tenant answers while its lease still runs, with a month left to sign in
            let ends = if loi.kind == LOIKind::Renewal { loi.tenantIdx.and_then(|i| h.tenants.get(i.0 as usize)).map(|t| t.endM.0) } else { None };
            let wait_m = ends.map_or(tour_m, |e| min(tour_m, e - 1.0 - s.month.0));
            if wait_m > 0.0 {
                loi.pending = Some(LOIPending { rentPsf: JsNum(a.rent), tiPsf: JsNum(a.ti), freeM: JsNum(a.free), bumpPct: JsNum(a.bump), termM: JsNum(a.term) });
                let aw = s.month.0 + wait_m;
                loi.awaitM = Some(JsNum(aw));
                loi.expiresM = JsNum(max(loi.expiresM.0, aw + 1.0));
                news(s, NewsItemKind::Info, format!("{} has your counter at {} (${}/sf) and is touring other space. Reply due {}.", loi.name, address, to_fixed(a.rent, 2), month_label(aw)));
                let msg = format!("{} is touring other space. Answer due {}.", loi.name, month_label(aw));
                put_loi(s, loi);
                return Ok(msg);
            }
            let mut open_view = loi.clone();
            open_view.termM = JsNum(ot);
            let ne_open = net_effective_psf(&open_view, opened_at, open_ti, Some(open_free), Some(open_bump));
            let ans = tenant_answer(&loi, ne_open, ne_ask, best_final, -term_indifference_shift(&loi, a.term) * market);
            loi.askedRentPsf = Some(JsNum(a.rent));
            loi.askedTiPsf = Some(JsNum(a.ti));
            loi.askedFreeM = Some(JsNum(a.free));
            loi.askedBumpPct = Some(JsNum(a.bump));
            loi.askedTermM = Some(JsNum(a.term));
            loi.rentPsf = JsNum(a.rent);
            loi.tiPsf = JsNum(a.ti);
            loi.freeM = JsNum(a.free);
            loi.bumpPct = Some(JsNum(a.bump));
            loi.termM = JsNum(a.term);
            let reply = |s: &mut GameState, loi: &LOI, outcome: LeaseReplyOutcome, r: f64, ti: f64, fr: f64, b: f64| {
                let v = s.leaseReplies.get_or_insert_with(Vec::new);
                v.insert(0, LeaseReply {
                    m: s.month, bbl: loi.bbl.clone(), address: address.clone(), name: loi.name.clone(), outcome,
                    askedRentPsf: JsNum(a.rent), theirRentPsf: JsNum(fixed(r, 2)),
                    askedTiPsf: JsNum(a.ti), theirTiPsf: JsNum(ti),
                    askedFreeM: Some(JsNum(a.free)), theirFreeM: Some(JsNum(fr)),
                    askedBumpPct: Some(JsNum(a.bump)), theirBumpPct: Some(JsNum(b)),
                    sf: loi.sf, marketPsf: JsNum(fixed(market, 2)),
                });
                v.truncate(8);
            };
            let res = loi.resNE.map_or(ne_open, |v| v.0);
            let room = max(0.0, res - ne_open);
            let far_off = ne_ask > res + room;
            let took = matches!(ans, Answer::Took);
            // WHAT YOU POST IS A PRICE, AND MORE THAN THAT IS TALK. Asked for the posted rent, a tenant that cannot meet it halfway gives
            // the most it can. Asked for more, and more than it could meet halfway, it reads that there is no deal to be had by moving: it
            // goes to the building it was weighed against, or its first offer stands as its last word. (It came back at its very limit to
            // any ask, so the highest number on the slider was always the best counter.)
            let (face, pkg) = if loi.kind == LOIKind::Renewal { super::leasedesk::renewal_post(&s.econ, &rec, &h, &use_k) } else { super::leasedesk::letter_post(&s.econ, &rec, &h, &use_k) };
            let bluff = far_off && you_net > face * (1.0 - pkg) + 0.005;
            let ans = match ans { Answer::Countered(_) if bluff => Answer::Countered(ne_open), a => a };
            if (due || bluff) && !took && far_off && loi.altBbl.as_ref().is_some_and(|alt| runner_up_open(s, alt, &use_k)) {
                remove_loi(s, id);
                loi.termM = JsNum(ot);
                reply(s, &loi, LeaseReplyOutcome::Walked, opened_at, open_ti, open_free, open_bump);
                if loi.kind == LOIKind::Renewal {
                    signing::no_renewal(s, &loi, "your counter was over what they would pay");
                    news(s, NewsItemKind::Warn, format!("{} toured other space and will not renew at your counter at {} (${}/sf).", loi.name, address, to_fixed(a.rent, 2)));
                    return Ok(format!("{} will not renew.", loi.name));
                }
                let alt = p.get(loi.altBbl.as_ref().unwrap()).map_or_else(|| "another building".to_string(), |r| r.address.clone());
                news(s, NewsItemKind::Warn, format!("{} toured other space and signed at {}, passing on your counter at {} (${}/sf).", loi.name, alt, address, to_fixed(a.rent, 2)));
                return Ok(format!("{} signed at {}.", loi.name, alt));
            }
            match ans {
                Answer::Took => {
                    if let Err(e) = sign(s, p, snap, &rec, signing::exclusive_fee_rate(Some(&h), Some(&loi)), &mut loi, &mut sg) {
                        let el = e.to_lowercase();
                        if ["lost the space", "demise", "lost the expansion", "no longer control"].iter().any(|k| el.contains(k)) {
                            // the letter stays where TS's `next.lois` has it: the object signLoi worked on, or the copy taken at the draw
                            let kept = sg.at_draw.take().unwrap_or(loi);
                            put_loi(s, kept);
                            return Err(e);
                        }
                        remove_loi(s, id);
                        signing::no_renewal(s, &loi, "you could not fund the TI");
                        news(s, NewsItemKind::Warn, format!("{} accepted your counter at {}, but you could not fund the TI. Deal dead.", loi.name, address));
                        return Err(e);
                    }
                    remove_loi(s, id);
                    sweep_tour(s, &loi, &address);
                    let q = s.month.0;
                    signing::withdraw_dead_letters(s, p, snap, q, Some(&loi.bbl));
                    reply(s, &loi, LeaseReplyOutcome::Took, a.rent, a.ti, a.free, a.bump);
                    let mut bits: Vec<String> = Vec::new();
                    let sf = loi.sf.0;
                    if a.rent != opened_at { bits.push(format!("{}/yr {} face rent", money((a.rent - opened_at) * sf), if a.rent > opened_at { "more" } else { "less" })); }
                    if open_ti != a.ti { bits.push(format!("{} {} TI", money((open_ti - a.ti).abs() * sf), if a.ti < open_ti { "less" } else { "more" })); }
                    if open_free != a.free { bits.push(format!("{} mo {} free rent", number_to_string((open_free - a.free).abs()), if a.free < open_free { "less" } else { "more" })); }
                    if open_bump != a.bump { bits.push(format!("{} pts {} annual increases", to_fixed((a.bump - open_bump).abs(), 2), if a.bump > open_bump { "higher" } else { "lower" })); }
                    if ot != a.term { bits.push(format!("{} yr {} term", to_fixed((a.term - ot).abs() / 12.0, 1), if a.term > ot { "longer" } else { "shorter" })); }
                    let text = format!("{} accepted your counter at {}: ${}/sf", loi.name, address, to_fixed(a.rent, 2))
                        + &if a.free > 0.0 { format!(" with {} mo free", number_to_string(a.free)) } else { String::new() }
                        + &format!(", {}%/yr", to_fixed(a.bump, 2))
                        + &format!(" (${}/sf net effective)", to_fixed(you_net, 2))
                        + &if !bits.is_empty() { format!(". Versus their offer: {}", bits.join(", ")) } else { "".into() }
                        + ".";
                    news(s, NewsItemKind::Deal, text);
                    Ok(format!("{} accepted your counter: ${}/sf, net effective ${}/sf.", loi.name, to_fixed(a.rent, 2), to_fixed(you_net, 2)) + &draw_note(sg.drawn))
                }
                Answer::Walked => {
                    remove_loi(s, id);
                    signing::no_renewal(s, &loi, "your counter was over what they would pay");
                    loi.termM = JsNum(ot);
                    reply(s, &loi, LeaseReplyOutcome::Walked, opened_at, open_ti, open_free, open_bump);
                    let text = format!("{} walked on your counter at {}: ${}/sf", loi.name, address, to_fixed(a.rent, 2))
                        + &if a.free != open_free || a.ti != open_ti || a.bump != open_bump || a.term != ot { format!(" (${}/sf net effective over {} yr)", to_fixed(you_net, 2), to_fixed(years, 0)) } else { String::new() }
                        + &format!(", market rent ${}/sf net effective. ", to_fixed(market, 2))
                        + &format!("Their offer was ${}/sf", to_fixed(opened_at, 2))
                        + &if open_free > 0.0 { format!(" with {} mo free", number_to_string(open_free)) } else { String::new() }
                        + &if a.term != ot { format!(", {} yr (you asked {})", to_fixed(ot / 12.0, 1), to_fixed(a.term / 12.0, 1)) } else { String::new() }
                        + ".";
                    news(s, NewsItemKind::Warn, text);
                    Ok(format!("{} walked. Your counter ${}/sf, ${}/sf net effective. Market rent ${}/sf net effective.", loi.name, to_fixed(a.rent, 2), to_fixed(you_net, 2), to_fixed(market, 2)))
                }
                Answer::Countered(target) => {
                    if due { loi.expiresM = JsNum(max(loi.expiresM.0, s.month.0 + 1.0)); }
                    counter_back(&mut loi, target, &a, tm::landlord_rate(&s.econ, &use_k), f64::INFINITY);
                    let (cr, cti, cfr, cb) = (loi.counterRentPsf.unwrap().0, loi.counterTiPsf.unwrap().0, loi.counterFreeM.unwrap().0, loi.counterBumpPct.unwrap().0);
                    reply(s, &loi, LeaseReplyOutcome::Countered, cr, cti, cfr, cb);
                    let text = format!("{} countered at {}: you asked ${}/sf", loi.name, address, to_fixed(a.rent, 2))
                        + &if a.free > 0.0 || open_free > 0.0 { format!(" / {} mo free", number_to_string(a.free)) } else { String::new() }
                        + &format!(" / {}%/yr", to_fixed(a.bump, 2))
                        + &if a.term != ot { format!(" / {} yr", to_fixed(a.term / 12.0, 1)) } else { String::new() }
                        + &format!(". They came back at ${}/sf, ${}/sf TI", to_fixed(cr, 2), number_to_string(cti))
                        + &if cfr > 0.0 { format!(", {} mo free", number_to_string(cfr)) } else { String::new() }
                        + &format!(", {}%/yr", to_fixed(cb, 2))
                        + &if a.term != ot { format!(", {} yr", to_fixed(loi.termM.0 / 12.0, 1)) } else { String::new() }
                        + &loi.counterWhy.as_ref().map_or(String::new(), |w| format!(". {w}"))
                        + ". Final.";
                    news(s, NewsItemKind::Info, text);
                    let msg = format!("{} came back at ${}/sf and ${}/sf TI, final.{}", loi.name, to_fixed(cr, 2), number_to_string(cti),
                        loi.counterWhy.as_ref().map_or(String::new(), |w| format!(" {w}.")));
                    put_loi(s, loi);
                    Ok(msg)
                }
            }
        }
        Action::Pass => { remove_loi(s, id); signing::no_renewal(s, &loi, "you declined the renewal"); Ok("Declined.".into()) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// The same letter from two firms of one size: 10,000 sf for seven years at $40, $30 of fit-out, one month free, and up to $44 net effective
    fn letter(money_pct: Option<f64>, build: f64) -> LOI {
        let mut l: LOI = serde_json::from_value(serde_json::json!({ "id": 1, "bbl": "x", "kind": "new", "use": "office", "name": "A", "sector": "tech", "credit": 1, "sf": 10000,
            "rentPsf": 40.0, "termM": 84, "tiPsf": 30.0, "freeM": 1, "bumpPct": 2.5, "net": false, "expiresM": 9 })).expect("a letter");
        if let Some(p) = money_pct { l.moneyPct = Some(JsNum(p)); l.buildPsf = Some(JsNum(build)); }
        (l.openRentPsf, l.openTiPsf, l.openFreeM, l.openBumpPct, l.openTermM) = (Some(l.rentPsf), Some(l.tiPsf), Some(l.freeM), l.bumpPct, Some(l.termM));
        l
    }
    /// Asked for $46 and $15 of fit-out; what it comes back with
    fn answered(mut l: LOI) -> LOI {
        let ne = |l: &LOI, r: f64, t: f64| net_effective_psf(l, r, t, Some(1.0), Some(2.5));
        l.resNE = Some(JsNum(ne(&l, 40.0, 30.0) + 4.0));
        let (open, ask) = (ne(&l, 40.0, 30.0), ne(&l, 46.0, 15.0));
        let Answer::Countered(target) = tenant_answer(&l, open, ask, false, 0.0) else { panic!("it counters") };
        counter_back_pub(&mut l, target, 46.0, 15.0, 1.0, 2.5, 84.0, 0.065, f64::INFINITY);
        assert!((ne(&l, l.rentPsf.0, l.tiPsf.0) - target).abs() < 0.02, "its last word is worth what it will pay");
        l
    }
    #[test]
    fn a_firm_asks_for_what_costs_it_most() {
        let (poor, rich, old) = (answered(letter(Some(11.9), 42.0)), answered(letter(Some(5.4), 42.0)), answered(letter(None, 0.0)));
        println!("poor {:?} {:?} {:?}\nrich {:?} {:?} {:?}\nold {:?} {:?}", poor.rentPsf, poor.tiPsf, poor.counterWhy, rich.rentPsf, rich.tiPsf, rich.counterWhy, old.rentPsf, old.tiPsf);
        assert_eq!((poor.tiPsf.0, rich.tiPsf.0, old.tiPsf.0), (42.0, 15.0, 23.0));
        assert!(poor.rentPsf.0 > rich.rentPsf.0 + 4.0 && poor.counterWhy.is_some() && rich.counterWhy.is_some() && old.counterWhy.is_none());
    }
}

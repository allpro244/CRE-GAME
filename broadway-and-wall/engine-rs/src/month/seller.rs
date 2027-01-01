//! A NAMED FIRM AS A SELLER (RUST_PORT_PLAN.md phase 3, item 6): what a sale
//! nets it, the least it takes, its terms, its ask, and the route a sale under
//! duress takes. Readers only; nothing here writes the state.
//!
//! - rivals.ts `basisShare`, `gainsTaxOn`, `jvLpTake`, `disposalNet`,
//!   `duressReserve`, `duressOffer`, `routeSaleNet`, `voluntaryTerms`,
//!   `rivalAsk`;
//! - propmarket.ts `sellerTerms` (with `keeping`: windDown's income-only hold), `redeployCost`, `shortSaleFloor`;
//! - acquire.ts `pFail`, `psaFailRate`; firmMind.ts `deedHeldM`.

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::firmplans::{self, Lot, PlanOpts};
use super::room::Recs;
use super::tables as T;
use super::{appraise, bidround, dealview, holderbooks, holdertax, mark, mind, team, value};

fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 }
fn capital_str(c: CapitalSource) -> String { serde_json::to_value(c).unwrap().as_str().unwrap().to_string() }
fn row_of<'a>(s: &'a GameState, r: &Rival, bbl: &str) -> Option<&'a CityLoan> { super::workout::row_on(s, &r.id, bbl) }
/// rivals.ts ownerOf: the first firm whose book lists the deed.
fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
/// rivals.ts exiting.
fn exiting(r: &Rival) -> bool { r.homeBy.is_some() || r.sellByM.is_some() }

/// WHAT A DEED COST THE FIRM: the price and the works on that deed, as yours is (Holding.costBasis). A sale was taxed on the
/// firm's average cost a deed, so a builder with two bare lots and a new building was taxed as if the building had cost
/// a third of the three: builders paid $16 to $24 of tax for each $100 a project cost, on $20 to $43 of profit (FINDINGS_BUILDERS.md).
/// Basis is the cost of that property: 26 USC 1012. A deed from before costs were kept by deed has its part of what is
/// left, by what each is worth, as the price of several bought together is split (IRS Publication 551).
/// (Until the game opens, `played`, it is the average: a town opens as it did.)
pub fn deed_cost(r: &Rival, bbl: &str, played: bool) -> f64 {
    if !played { let basis = r.basis.map_or(0.0, |v| v.0); return min(basis, basis / max(1.0, r.bbls.len() as f64)); }
    let known = r.costOf.as_ref();
    if let Some(c) = known.and_then(|m| m.get(bbl)) { return c.0; }
    let basis = r.basis.map_or(0.0, |v| v.0);
    let rest = max(0.0, basis - known.map_or(0.0, |m| m.0.iter().fold(0.0, |a, (_, v)| a + v.0)));
    let others: Vec<&String> = r.bbls.iter().filter(|b| known.is_none_or(|m| m.get(b).is_none())).collect();
    let mark = |b: &str| r.marks.as_ref().and_then(|m| m.get(b)).map_or(0.0, |x| max(0.0, x.v.0));
    let all = others.iter().fold(0.0, |a, b| a + mark(b));
    let own = mark(bbl);
    if own > 0.0 && all > 0.0 && others.iter().all(|b| mark(b) > 0.0) { return min(rest, rest * own / all); }
    min(rest, rest / max(1.0, others.len() as f64))
}
/// `cost` more put into a deed: on the firm's books and, once the game is open, on the deed.
pub fn add_cost(r: &mut Rival, bbl: &str, cost: f64, played: bool) {
    let was = if played { deed_cost_kept(r, bbl) } else { None };
    r.basis = Some(JsNum(round(r.basis.map_or(0.0, |v| v.0) + cost)));
    if played { r.costOf.get_or_insert_with(JsMap::new).set(bbl, JsNum(round(was.unwrap_or(0.0) + cost))); }
}
/// What the books already have in a deed the firm holds (None: it does not hold it).
fn deed_cost_kept(r: &Rival, bbl: &str) -> Option<f64> { r.bbls.iter().any(|b| b == bbl).then(|| deed_cost(r, bbl, true)) }
/// A deed gone: its cost comes off the books. Returns what that was.
pub fn drop_cost(r: &mut Rival, bbl: &str, played: bool) -> f64 {
    let cost = deed_cost(r, bbl, played);
    if let Some(m) = r.costOf.as_mut() { m.remove(bbl); }
    r.basis = Some(JsNum(max(0.0, round(r.basis.map_or(0.0, |v| v.0) - cost))));
    cost
}

/// holderFloor.ts firmTaxStatus.
fn firm_tax_status(r: &Rival) -> &'static str {
    let c = match &r.mind { Some(m) => capital_str(m.capital), None => mind::source_of(r) };
    holdertax::capital_tax_status(&c)
}

/// rivals.ts gainsTaxOn: what the revenue would take on a sale at `price`, without taking it.
pub fn gains_tax_on(s: &GameState, lp: &value::LandPx, r: &Rival, bbl: &str, rec: Option<&ParcelRecord>, price: f64) -> f64 {
    let rates = holdertax::gain_rates(firm_tax_status(r), holdertax::year_of_month(s.month.0));
    let cap = r.mind.as_ref().map(|m| m.capital);
    let born = || r.mind.as_ref().map(|m| m.foundedM.0).unwrap_or(r.bornM.0);
    let dealer = matches!(cap, Some(CapitalSource::ReitListed) | Some(CapitalSource::ReitNontraded))
        && s.month.0 - r.heldSince.as_ref().and_then(|h| h.get(bbl)).map_or_else(born, |v| v.0) < T::REIT_SAFE_HARBOUR_M;
    if !dealer && !(rates.a1 > 0.0) && !(rates.a2 > 0.0) { return 0.0; }
    let cost = deed_cost(r, bbl, super::room::played(s));
    let c = firmplans::street_sale_cost(1_000_000.0, s) / 1_000_000.0;
    let x = max(0.0, price) * (1.0 - c);
    let mut d = 0.0;
    if let Some(rec) = rec {
        if built(rec) && cost > 0.0 {
            let from_m = match holdertax::last_sale(s, bbl) { Some((_, m)) => m, None => born() };
            let years = max(0.0, (s.month.0 - from_m) / 12.0);
            d = holdertax::depreciable_basis(rec, lp, cost, max(0.0, price)) * min(1.0, years / holdertax::depr_life_yrs(rec.class.as_str()));
        }
    }
    if dealer { return round(max(0.0, x - (cost - d))); }
    round(holdertax::tax_on_gain(x - (cost - d), d, rates))
}

/// rivals.ts jvLpTake: the deal investors' share of a sale's net, by the waterfall.
pub fn jv_lp_take(jv: Option<&RivalJvsEntry>, net: f64, month: f64) -> f64 {
    let Some(jv) = jv else { return 0.0 };
    if !(net > 0.0) { return 0.0; }
    let paid_in = jv.lp.0 + jv.gp.0;
    if !(paid_in > 0.0) { return 0.0; }
    super::dealcash::share(jv, net, super::dealcash::owed(jv, month))
}

/// rivals.ts disposalNet: what a sale at `px` puts in the firm's account.
pub fn disposal_net(s: &GameState, lp: &value::LandPx, r: &Rival, bbl: &str, rec: Option<&ParcelRecord>, px: f64) -> f64 {
    let tax = round(gains_tax_on(s, lp, r, bbl, rec, px) * super::dealcash::tax_part(s, r, bbl));
    let costs = firmplans::street_sale_cost(px, s);
    let early = super::rivaldebt::exit_penalty(s, r, bbl);
    let theirs = if super::room::played(s) { super::dealcash::of_sale(s, r, bbl, px, costs, early) } else { 0.0 };
    let left = px - super::rivaldebt::sale_relief(s, r, bbl, px, tax + costs + early + theirs) - tax - costs;
    let gross = left - min(early, max(0.0, left));
    if super::room::played(s) { return gross - theirs; }
    gross - jv_lp_take(r.jvs.as_ref().and_then(|j| j.get(bbl)), gross, s.month.0)
}

/// rivals.ts duressReserve: the least price, in thousands, at which a sale nets the firm more than nothing.
pub fn duress_reserve(s: &GameState, lp: &value::LandPx, r: &Rival, bbl: &str, price: f64, rec: Option<&ParcelRecord>) -> f64 {
    let mut hi = (max(0.0, price) / 1000.0).ceil();
    if !(disposal_net(s, lp, r, bbl, rec, hi * 1000.0) > 0.0) { return hi * 1000.0; }
    let mut lo = 0.0;
    while hi - lo > 1.0 {
        let mid = ((lo + hi) / 2.0).floor();
        if disposal_net(s, lp, r, bbl, rec, mid * 1000.0) > 0.0 { hi = mid; } else { lo = mid; }
    }
    hi * 1000.0
}

/// propmarket.ts redeployCost: what putting a sale's proceeds back to work costs money with no planned exit.
pub fn redeploy_cost(s: &GameState, r: &Rival, gross: f64) -> f64 {
    let m = mind::mind_of(s, r);
    if !matches!(m.holdYears, crate::state::Nullable::Null) || exiting(r) || !(gross > 0.0) { return 0.0; }
    // (the money goes into a purchase of the size it plans on, and bears its part of that closing)
    let deal = max(gross, r.team.as_ref().and_then(|t| t.deal).map_or(0.0, |v| v.0));
    gross * (super::closingcost::cost(s, deal) / deal + T::LOAN_POINTS * max(0.0, m.ltvTarget.0))
}

/// propmarket.ts shortSaleFloor: what an underwater owner's lender takes instead of foreclosing.
pub fn short_sale_floor(s: &GameState, r: &Rival, rec: &ParcelRecord, bbl: &str, mark: f64, noi_yr_pre: Option<f64>) -> Option<f64> {
    holderbooks::recovery_floor(s, row_of(s, r, bbl).map(|x| (x.balance.0, Some(x.ratePct.0))), rec, mark, noi_yr_pre)
}

/// firmMind.ts deedHeldM.
pub fn deed_held_m(s: &GameState, r: &Rival, bbl: &str) -> f64 {
    max(0.0, s.month.0 - r.heldSince.as_ref().and_then(|h| h.get(bbl)).map_or(r.bornM.0, |v| v.0))
}

/// What an owner believes the market pays for its building, `own` as it stands (value::read_with_site); under a building on
/// leased land there is no site of its own to sell.
pub fn seller_read(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, v: &dealview::DealView, own: f64) -> f64 {
    if v.ground.pv > 0.0 { max(0.0, own) } else { value::read_with_site(lp, rec, &s.econ, v.clearing, own) }
}
/// propmarket.ts SaleWhy.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum SaleWhy { Duress, Forced, Voluntary }
/// sellerTerms' answer.
#[derive(Clone, Copy, Debug)]
pub struct Terms { pub reserve: f64, pub ask: f64, pub in_use: f64, pub read: f64,
    /// a willing seller's keep before the costs of a sale (None where it must sell): what holding on is worth to it
    pub stay: Option<Stay> }
/// What a building is worth to an owner that keeps it, its later sale tax taken off; the tax a sale today would owe; the
/// years its plan keeps it (None: for good) and the rate that plan is struck at.
#[derive(Clone, Copy, Debug)]
pub struct Stay { pub worth: f64, pub tax: f64, pub years: Option<f64>, pub rate: f64 }

/// propmarket.ts sellerTerms (no `keeping`): a named seller's terms, from its own situation.
#[allow(clippy::too_many_arguments)]
pub fn seller_terms(s: &GameState, lp: &value::LandPx, recs: Recs, r: &Rival, rec: &ParcelRecord, bbl: &str, mark_v: f64, why: SaleWhy,
    grade: Option<&'static str>, lot: Option<&Lot>) -> Terms {
    seller_terms_keeping(s, lp, recs, r, rec, bbl, mark_v, why, grade, lot, None)
}
/// sellerTerms with `keeping` = { income: true, endM, exitPx } (windDown's and maturityWindow's keep on income alone).
#[allow(clippy::too_many_arguments)]
pub fn seller_terms_keeping(s: &GameState, lp: &value::LandPx, recs: Recs, r: &Rival, rec: &ParcelRecord, bbl: &str, mark_v: f64, why: SaleWhy,
    grade: Option<&'static str>, lot: Option<&Lot>, keeping: Option<(f64, Option<f64>)>) -> Terms {
    let listed = s.listings.iter().any(|l| l.bbl == bbl);
    let q_own = match owner_of(s, bbl) { Some(i) if s.rivals[i].id == r.id => Some(mark::deed_cond_idx(s, r, rec)), _ => None };
    // leasing.ts ownerDisclosure: the deed as it conveys at the owner's grade, at its own index where it owns it
    let vessel = if listed || !built(rec) { None } else { Some(appraise::conveyed_vessel(s, rec, false, grade)) };
    let own = || vessel.as_ref().and_then(|v| appraise::owner_disclosure(rec, v, q_own));
    let view0 = dealview::deal_view_own(s, lp, rec, bbl, max(1.0, mark_v), grade, q_own, false, false, own(), true, false);
    let read = match &view0 { Some(v0) => seller_read(s, lp, rec, v0, firmplans::own_read(s, r, rec, Some(v0))), None => mark_v };
    let view = match &view0 {
        None => None,
        Some(_) if read > 0.0 => dealview::deal_view_own(s, lp, rec, bbl, read, grade, q_own, false, false, own(), false, false),
        Some(_) => dealview::deal_view_own(s, lp, rec, bbl, max(1.0, mark_v), grade, q_own, false, false, own(), false, false),
    };
    // (the years its plan keeps the building, None for one it never means to sell, and the rate its plan is struck at)
    let mut kept: (Option<f64>, f64) = (None, 0.0);
    let in_use = match &view {
        Some(v) => {
            let mut o = PlanOpts { owner: true, held_m: Some(deed_held_m(s, r, bbl)), end_m: team::deed_end_m(s, r, bbl), ..Default::default() };
            if let Some((end_m, exit_px)) = keeping { o.income = true; o.end_m = Some(end_m); o.exit_px = exit_px; }
            firmplans::limit_of(s, lp, recs, r, rec, Some(v), &o, lot).map_or(mark_v, |l| { kept = (l.plan.inputs.years, l.uw.r); l.max })
        }
        None => mark_v,
    };
    let row = row_of(s, r, bbl);
    let payoff = row.map_or(0.0, |x| x.balance.0);
    let sell_cost = firmplans::street_sale_cost(1_000_000.0, s) / 1_000_000.0;
    // (what its lender would settle for is what a court would net it: from the best buyer in town, where the firm must sell,
    // and not from the appraisal, which nobody has offered: listings.rs come_down)
    let court = if why == SaleWhy::Forced && payoff > 0.0 {
        let heard = bidround::forced_sale_ask(s, lp, recs, rec, bbl, mark_v, lot);
        if heard > 0.0 { heard } else { mark_v }
    } else { mark_v };
    let clear = min(payoff / max(0.5, 1.0 - sell_cost), short_sale_floor(s, r, rec, bbl, court, view.as_ref().map(|v| v.income_pre())).unwrap_or(f64::INFINITY));
    let rnd = |x: f64| round(max(0.0, x) / 1000.0) * 1000.0;
    match why {
        SaleWhy::Duress => return Terms { reserve: 0.0, ask: rnd(max(read, clear)), in_use, read, stay: None },
        SaleWhy::Forced => return Terms { reserve: rnd(clear), ask: rnd(max(clear, read)), in_use, read, stay: None },
        SaleWhy::Voluntary => {}
    }
    // (a firm that need not sell goes by last year's market, for what it keeps and for what it asks)
    let late = if built(rec) { dealview::owners_late(&s.econ, rec.class.as_str()) } else { 1.0 };
    let (in_use, read) = (in_use * late, read * late);
    let mut carry_cost = 0.0;
    if let (Some(row), Some(v)) = (row, &view) {
        if row.balance.0 > 0.0 {
            let rate = max(0.0, row.ratePct.0) / 100.0;
            let bleed = row.balance.0 * rate - v.income_pre();
            let yrs = max(0.0, (row.maturityM.0 - s.month.0) / 12.0);
            if bleed > 0.0 && yrs > 0.0 { carry_cost = if rate > 0.0 { bleed * (1.0 - crate::fmath::pow(1.0 + rate, -yrs)) / rate } else { bleed * yrs }; }
        }
    }
    // Keeping the building puts its sale tax off, it does not end it. The later sale owes it too: at the plan's own exit,
    // or for a firm with no exit at the register's own rate of sale (holderfloor.rs holder_floor's t_def). What it expects
    // to pay then, at its own rate, comes off the keep, as it does for a private owner. Putting off the tax is worth 10% to
    // 62% of it, by how long the next building is held (Ling and Petrova, https://benny.aeaweb.org/conference/2017/preliminary/paper/Y6B2YAHi).
    let tax = gains_tax_on(s, lp, r, bbl, Some(rec), in_use);
    let rate = max(0.0, kept.1);
    let later = tax * match kept.0 { Some(y) => crate::fmath::pow(1.0 + rate, -max(0.0, y)), None => { let l = super::holderlife::lambda_sale(); l / (l + rate) } };
    let worth = max(0.0, in_use - carry_cost - later);
    let keep = worth + tax + firmplans::street_sale_cost(in_use, s) + super::rivaldebt::exit_penalty(s, r, bbl) + redeploy_cost(s, r, in_use);
    let reserve = rnd(max(clear, keep));
    Terms { reserve, ask: rnd(max(reserve, keep)), in_use, read, stay: Some(Stay { worth, tax, years: kept.0, rate }) }
}

/// rivals.ts voluntaryTerms: a willing seller's reserve, and its ask at its own read (never under the reserve).
#[allow(clippy::too_many_arguments)]
pub fn voluntary_terms(s: &GameState, lp: &value::LandPx, recs: Recs, r: &Rival, rec: &ParcelRecord, bbl: &str, bov: f64, lot: Option<&Lot>) -> (f64, f64) {
    voluntary_of(&seller_terms(s, lp, recs, r, rec, bbl, bov, SaleWhy::Voluntary, Some(mark::asset_grade(s, r, rec)), lot), bov)
}
/// A FIRM SHORT OF MONEY FOR A BUILDING IT WOULD PUT UP SELLS TOWARD IT. Whether a building is worth selling turns on what its
/// money would do next: a firm that could make a dollar on every dollar it is short of gives up one that it would keep if the
/// money went to the bank. Listed trusts pay for much of what they build that way. This is what selling one at the market's
/// price `px` leaves it, after the loan and the tax, and what it gives up under the building's worth to it (`reserve`). None
/// where it is short of nothing, or the building is the one it would put up something else on.
pub fn raised_by(s: &GameState, lp: &value::LandPx, r: &Rival, rec: &ParcelRecord, bbl: &str, px: f64, reserve: f64) -> Option<(f64, f64)> {
    let w = wanted(s, r)?;
    if !(px > 0.0) || w.bbl == bbl { return None; }
    let left = px - firmplans::street_sale_cost(px, s) - row_of(s, r, bbl).map_or(0.0, |x| x.balance.0) - super::rivaldebt::exit_penalty(s, r, bbl)
        - gains_tax_on(s, lp, r, bbl, Some(rec), px);
    (left > 0.0).then_some((left, reserve - px))
}
/// Whether that is worth it to a firm still `short`: only the money it is short of earns what the new building makes.
pub fn sells_for_money(r: &Rival, (left, lost): (f64, f64), short: f64) -> bool { short > 0.0 && r.wants.as_ref().is_some_and(|w| lost <= w.per.0 * min(left, short)) }
/// What a firm is still short of for that building, less what its buildings on the market would leave it.
pub fn still_short(s: &GameState, r: &Rival) -> f64 {
    let Some(w) = wanted(s, r) else { return 0.0 };
    s.listings.iter().filter(|l| l.sellerId.as_deref() == Some(r.id.as_str()))
        .fold(w.usd.0, |a, l| a - (l.ask.0 - firmplans::street_sale_cost(l.ask.0, s) - row_of(s, r, &l.bbl).map_or(0.0, |x| x.balance.0)))
}
/// The building a firm would put up and was short of money for this month or last (rivalsmonth.rs own_review comes before the
/// month's look at sites).
pub fn wanted<'a>(s: &GameState, r: &'a Rival) -> Option<&'a RivalWants> { r.wants.as_ref().filter(|w| s.month.0 - w.m.0 <= 1.0 && w.usd.0 > 0.0) }
/// Whether it has noted one this month that makes it as much as `gain`.
pub fn wants_more(s: &GameState, i: usize, gain: f64) -> bool { s.rivals[i].wants.as_ref().is_some_and(|w| w.m == s.month && w.usd.0 * w.per.0 >= gain) }
/// Notes it, on the lot `bbl`: `usd` short, for `gain` dollars of its own over what the building costs. The best of the month stands.
pub fn note_wanted(s: &mut GameState, i: usize, bbl: &str, usd: f64, gain: f64) {
    if !(usd > 0.0) || !(gain > 0.0) || wants_more(s, i, gain) { return; }
    let (m, new) = (s.month, gain / usd);
    let r = &mut s.rivals[i];
    r.wants = Some(RivalWants { m, bbl: bbl.to_string(), usd: JsNum(round(usd)), per: JsNum(crate::jsnum::fixed(new, 4)) });
}

/// voluntary_terms off the terms already struck at the firm's own grade.
pub fn voluntary_of(t: &Terms, bov: f64) -> (f64, f64) {
    (t.reserve, round(max(t.reserve, if t.read > 0.0 { t.read } else { bov }) / 1000.0) * 1000.0)
}

/// rivals.ts rivalAsk: what a firm quotes you for one of its deeds, and its note.
pub fn rival_ask<'m>(s: &GameState, lp: &value::LandPx, recs: Recs, r: &Rival, bbl: &str, lot_for: &dyn Fn(&ParcelRecord) -> Option<Lot<'m>>) -> (f64, String) {
    let Some(rec) = recs(bbl) else { return (0.0, format!("{}: no deed to quote.", r.name)) };
    let g = mark::asset_grade(s, r, &rec);
    let v = appraise::conveyed_value(s, lp, &rec, false, Some(g));
    let lot = lot_for(&rec);
    if r.stressMs.is_some_and(|x| truthy(x.0) && x.0 > 4.0) {
        let t = seller_terms(s, lp, recs, r, &rec, bbl, v, SaleWhy::Duress, Some(g), lot.as_ref());
        return (round(max(t.reserve, min(t.ask, t.in_use)) / 1000.0) * 1000.0, format!("{} needs cash; priced to pay off its loan.", r.name));
    }
    let t = seller_terms(s, lp, recs, r, &rec, bbl, v, SaleWhy::Voluntary, Some(g), lot.as_ref());
    let deals = s.street.as_ref().and_then(|m| m.get(&r.id)).map_or(0.0, |x| x.deals.0);
    let note = if deals >= 2.0 {
        format!("{}: {} prior deals closed with you.", r.name, if deals == 2.0 { "two".to_string() } else { crate::fmt::number_to_string(deals) })
    } else { format!("{}: will sell at this price.", r.name) };
    (round(max(t.reserve, t.ask) / 1000.0) * 1000.0, note)
}

/// acquire.ts psaFailRate: the share of contracts signed in the trailing window that failed to close.
pub fn psa_fail_rate(s: &GameState) -> f64 {
    let (mut n, mut failed) = (0.0, 0.0);
    for x in s.psaTape.as_deref().unwrap_or(&[]) { if x.m.0 > s.month.0 - T::PSA_TAPE_M { n += 1.0; if x.failed { failed += 1.0; } } }
    if n > 0.0 { failed / n } else { 0.0 }
}
/// acquire.ts pFail: a buyer's chance of failing to close, on its record and the street's.
pub fn p_fail(s: &GameState, who: &str) -> f64 {
    let r = psa_fail_rate(s);
    let rec = s.buyerRecord.as_ref().and_then(|m| m.get(who));
    (rec.map_or(0.0, |x| x.failed.0) + 2.0 * r) / (rec.map_or(0.0, |x| x.signed.0) + 2.0)
}

/// rivals.ts DuressOffer (the deed and its record are the caller's to strike again).
#[derive(Clone, Debug)]
pub struct DuressOffer { pub v: f64, pub heard: f64, pub desperate: f64, pub quiet_ask: f64, pub credible: bool, pub rings: bool, pub why: Option<&'static str>, pub route: &'static str, pub price: f64 }

/// rivals.ts duressOffer: a firm under pressure weighs ringing you against the room.
#[allow(clippy::too_many_arguments)]
pub fn duress_offer<'m>(s: &GameState, lp: &value::LandPx, recs: Recs, r: &Rival, bbl: &str, rec: &ParcelRecord, opinion: bool, lot_for: &dyn Fn(&ParcelRecord) -> Option<Lot<'m>>) -> DuressOffer {
    let sell_rec = recs(bbl).unwrap_or_else(|| rec.clone());
    let v = appraise::conveyed_deed(s, lp, &sell_rec, true, Some(mark::asset_grade(s, r, &sell_rec))).0;
    let credible = !s.holdings.0.is_empty() || s.street.as_ref().and_then(|m| m.get(&r.id)).is_some_and(|t| truthy(t.deals.0));
    let heard = if opinion { v } else { let lot = lot_for(&sell_rec); bidround::forced_sale_price(s, lp, recs, &sell_rec, bbl, v, lot.as_ref()) };
    let aum = r.aum.map_or(0.0, |x| x.0);
    let lev = if aum > 0.0 { r.debt.0 / aum } else { 1.0 };
    let ceiling = mind::mind_of(s, r).ltvMax.0;
    let desperate = max(0.0, min(1.0, r.stressMs.map_or(0.0, |x| x.0) / 8.0 + max(0.0, lev - ceiling) * 2.0));
    let quiet_ask = round(v * (0.95 - 0.20 * desperate) / 1000.0) * 1000.0;
    let rbar = psa_fail_rate(s);
    let why = if !credible { Some("no standing") }
        else if !((1.0 - p_fail(s, "player")) * quiet_ask >= (1.0 - rbar) * heard) { Some("the room pays more") }
        else if s.brokersOff == Some(true) { Some("brokers off") }
        else { None };
    let rings = why.is_none();
    let route = if rings { "call" } else if heard > 0.0 { "room" } else { "tape" };
    let price = if rings { quiet_ask } else { round((if heard > 0.0 { heard } else { v }) / 1000.0) * 1000.0 };
    DuressOffer { v, heard, desperate, quiet_ask, credible, rings, why, route, price }
}

/// rivals.ts routeSaleNet: the price on the sale's route less the cost of selling.
pub fn route_sale_net(price: f64, s: &GameState) -> f64 { price - firmplans::street_sale_cost(price, s) }

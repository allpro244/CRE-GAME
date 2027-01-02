//! THE PLAYER'S PORTFOLIO DESK (portfolio.ts `tickPortfolio`): a book taken to market gets the street's indications
//! (one desk a month, from the firms that can fund the whole cheque, each on its own underwriting clock); an
//! unsolicited approach lapses with its bid; and a fund behind its deployment pace rings with a number for a slice
//! of your best buildings. With `portfolioQuote`, `portfolioBuyers`, portfoliosale.ts `packageCanClose` and
//! `packageFit`, rivals.ts `packageFinance` and `packageRoom`, propmarket.ts `packageBids`. Each is the TypeScript
//! function of the same name, line for line, its operations in the same order.
//!
//! TS's `asOutsider` (value.ts) hides the player's undisclosed deeds from every read under it; here that is the
//! `outside` flag, carried to the reads that look at a deed's holding (dealView, inPlace).
use std::cell::RefCell;
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{max, min, round};
use crate::state::types::{Alert, AlertKind, AlertTone, AssetClass, GameState, Holding, HoldingSaleMode, NewsItem, NewsItemKind, ParcelRecord, PortfolioSale, PortfolioSaleBidsItem, Rival};
use crate::state::{JsMap, JsNum};
use super::appr::js_num;
use super::firmplans::{self, PlanOpts};
use super::{bidder, dealview, econ, firmops, holding, land, lots, room, tape, value};

type P = JsMap<ParcelRecord>;
/// market.ts rrange on its default stream (econ).
fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * super::nation::draw(s, "econ") }
fn truthy(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
fn built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 }
fn owner_ix(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }

/// portfolio.ts REACH, RING_RAMP.
const REACH: f64 = 0.8;
const RING_RAMP: f64 = 0.5;

/// types.ts raiseAlert (an alert with no deed, cause or stop): the card, and the same line in the paper.
fn raise_alert(s: &mut GameState, tone: &str, title: String, body: String, detail: String) {
    let id = s.nextAlertId.map_or(1.0, |v| v.0);
    s.nextAlertId = Some(JsNum(id + 1.0));
    let q = s.month;
    let text = format!("{title}. {body}");
    let bad = tone == "bad";
    s.alerts.get_or_insert_with(Vec::new).push(Alert { id: JsNum(id), q, kind: AlertKind::from_js("portfolio").unwrap(), tone: AlertTone::from_js(tone).unwrap(),
        title, body, detail: Some(detail), bbl: None, why: None, stops: None });
    s.news.insert(0, NewsItem { q, kind: if bad { NewsItemKind::Warn } else { NewsItemKind::Event }, text, bbl: None, why: None, lease: None });
    let alerts = s.alerts.as_mut().unwrap();
    if alerts.len() > 8 { let k = alerts.len() - 8; alerts.drain(..k); }
}
fn news(s: &mut GameState, kind: NewsItemKind, text: String) { s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None }); }
fn money(x: f64) -> String { super::demand::money(x) }
fn pct0(x: f64) -> String { to_fixed(x, 0) }

/// value.ts marketAppraisal: your deed at its owned value (no market check on it), anyone else's at the street's.
fn market_appraisal(s: &mut GameState, p: &P, rec: &ParcelRecord, bbl: &str) -> f64 {
    if let Some(h) = s.holdings.get(bbl).cloned() {
        let mut dv = super::streetmonth::DeskViews::new(p);
        return super::credit::owned_holding_value_from_rec(s, &mut dv, rec, &h);
    }
    let mk = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    tape::market_appraisal_as(s, &lp, rec, bbl, None)
}

/// rivals.ts packageFinance: the desks' loan on the book at the firm's leverage, and the equity the cheque needs.
pub fn package_finance(s: &GameState, recs: room::Recs, r: &Rival, bbls: &[String], price: f64, outside: bool) -> (f64, f64) {
    let debt = room::package_debt(s, recs, r, bbls, price, outside);
    (debt, price - debt)
}

/// portfoliosale.ts packageCanClose: the firm's box admits every deed, its cash covers the equity with a reserve, and
/// its leverage after stays inside its ceiling.
pub fn package_can_close(s: &mut GameState, p: &P, r_ix: usize, bbls: &[String], price: f64, outside: bool) -> bool {
    {
        let r = &s.rivals[r_ix];
        if r.failedM.is_some() || truthy(r.stressMs) { return false; }
        if bbls.iter().any(|b| owner_ix(s, b) == Some(r_ix)) { return false; }
        if !room::package_room(s, r, bbls.len() as f64) { return false; }
    }
    let mut snap = lots::TownSnap::new(s, p);
    let recs: Vec<ParcelRecord> = bbls.iter().filter_map(|b| lots::resolve_rec(p, s, &mut snap, b)).collect();
    // packageFit
    if recs.is_empty() { return false; }
    for rec in &recs {
        let view = if built(rec) {
            let px = market_appraisal(s, p, rec, &rec.bbl);
            let mk = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, mk.as_ref());
            dealview::deal_view(s, &lp, rec, &rec.bbl, px, None, None, false, false, false, outside)
        } else { None };
        if !firmplans::box_admits(s, &s.rivals[r_ix], rec, view.as_ref(), &PlanOpts::default()) { return false; }
    }
    let sn = RefCell::new(lots::TownSnap::new(s, p));
    let st: &GameState = s;
    let rs = |b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b);
    let r = &st.rivals[r_ix];
    let (debt, equity) = package_finance(st, &rs, r, bbls, price, outside);
    if r.cash.0 < equity + max(1_000_000.0 * super::brokercalls::dollar_level(&st.econ), r.cash.0 * 0.05) { return false; }
    let aum_after = r.aum.map_or(0.0, |v| v.0) + price;
    if aum_after > 0.0 && (r.debt.0 + debt) / aum_after > super::mind::mind_of(st, r).ltvMax.0 { return false; }
    true
}

/// portfolio.ts portfolioBuyers: the living firms that could close this book at this price (their indices).
pub fn portfolio_buyers(s: &mut GameState, p: &P, bbls: &[String], price: f64) -> Vec<usize> {
    let _books = room::scope_on(s);
    (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).collect::<Vec<_>>().into_iter().filter(|&i| package_can_close(s, p, i, bbls, price, false)).collect()
}

/// How full a building physically is, flats and commercial together (portfolio.ts occOf).
fn occ_of(rec: &ParcelRecord, h: &Holding) -> f64 {
    if !truthy(Some(rec.bldgArea)) { return 0.0; }
    let comm = h.tenants.iter().fold(0.0, |a, t| a + t.sf.0);
    let res = lots::use_rentable_sf(rec, "multifamily") * h.occ.map_or(0.0, |v| v.0);
    min(1.0, (comm + res) / max(1.0, lots::rentable_sf(rec)))
}

/// portfolio.ts portfolioQuote: the sum of the parts and what the bundle is indicated at (the terms' labels aside).
pub fn portfolio_quote(s: &mut GameState, p: &P, bbls: &[String]) -> (f64, f64) {
    let (sum, indicative, _) = portfolio_quote_depth(s, p, bbls);
    (sum, indicative)
}
/// portfolio.ts portfolioQuote with its `depth`: (sumOfParts, indicative, how many firms in town can fund it).
pub fn portfolio_quote_depth(s: &mut GameState, p: &P, bbls: &[String]) -> (f64, f64, usize) {
    let q = portfolio_quote_full(s, p, bbls);
    (q.sum, q.indicative, q.depth)
}

/// portfolio.ts PortfolioQuote, whole: each term in a broker's words, and what `noiAt` reads of each deed.
pub struct PortfolioQuoteFull {
    pub sum: f64, pub indicative: f64, pub spread: f64, pub why: Vec<(String, f64)>, pub depth: usize,
    /// (bbl, holding, record, value) for each deed that resolves
    pub rows: Vec<(String, Holding, ParcelRecord, f64)>,
}
impl PortfolioQuoteFull {
    /// portfolioQuote's `noiAt(ask)`: the bundle's income, each building re-assessed at its share of the ask (a
    /// leased fee's coupon whatever it resolves as; land and anything unbuilt nothing).
    pub fn noi_at(&self, s: &GameState, ask: f64) -> f64 {
        let n = self.rows.len() as f64;
        self.rows.iter().fold(0.0, |a, (bbl, h, rec, v)| {
            if h.groundLeased == Some(true) { return a + max(0.0, super::credit::owned_holding_noi_yr_from_rec(s, rec, h)); }
            if rec.class == AssetClass::Land || !truthy(Some(rec.bldgArea)) { return a; }
            let share = if self.sum > 0.0 { v / self.sum } else { 1.0 / n };
            let px = max(1.0, round(ask * share));
            let d = holding::Disclosure { roll: Some(&h.tenants), occ: h.occ.map(|x| x.0), cond: Some(h.condition.as_str()), cond_idx: h.condIdx.map(|x| x.0), res_rent_psf: h.resRentPsf.map(|v| v.0) };
            // (rent under contract, as one building's sale page reads it: a free month is not a year without rent)
            let x = holding::contract_noi_yr(rec, &s.econ, &holding::as_if_owned(s, bbl, px, &d, rec), s.month.0);
            // (a building that loses money takes its loss off the rest, as the package's income under it does)
            a + x
        })
    }
}

/// portfolio.ts portfolioQuote: the sum of the parts, and each term that takes the bundle off it, labelled.
pub fn portfolio_quote_full(s: &mut GameState, p: &P, bbls: &[String]) -> PortfolioQuoteFull {
    let mut snap = lots::TownSnap::new(s, p);
    let rows: Vec<(String, Holding, ParcelRecord)> = bbls.iter().filter_map(|b| {
        let h = s.holdings.get(b)?.clone();
        let rec = lots::resolve_rec(p, s, &mut snap, b)?;
        Some((b.clone(), h, rec))
    }).collect();
    let mut dv = super::streetmonth::DeskViews::new(p);
    let vals: Vec<f64> = rows.iter().map(|(_, h, rec)| super::credit::owned_holding_value_from_rec(s, &mut dv, rec, h)).collect();
    let sum = round(vals.iter().fold(0.0, |a, v| a + v));
    let mut why: Vec<(String, f64)> = Vec::new();
    if rows.is_empty() || sum <= 0.0 { return PortfolioQuoteFull { sum: 0.0, indicative: 0.0, spread: 0.0, why, depth: 0, rows: Vec::new() }; }
    let n = rows.len() as f64;
    let scale = min(0.035, 0.006 * crate::fmath::log2(max(2.0, n)) + min(0.018, sum / 4e9));
    if rows.len() > 1 { why.push((format!("Bulk sale of {} properties", rows.len()), scale)); }
    let (mut by_class, mut by_dist): (Vec<(String, f64)>, Vec<(String, f64)>) = (Vec::new(), Vec::new());
    let add = |m: &mut Vec<(String, f64)>, k: &str, v: f64| match m.iter_mut().find(|(x, _)| x == k) { Some(e) => e.1 += v, None => m.push((k.to_string(), 0.0 + v)) };
    for (i, (_, _, rec)) in rows.iter().enumerate() {
        add(&mut by_class, rec.class.as_str(), vals[i]);
        add(&mut by_dist, &rec.district, vals[i]);
    }
    let top = |m: &Vec<(String, f64)>| m.iter().fold(f64::NEG_INFINITY, |a, x| max(a, x.1));
    let (top_class, top_dist) = (top(&by_class) / sum, top(&by_dist) / sum);
    let mixed = -(1.0 - top_class) * 0.075 - (1.0 - top_dist) * 0.03;
    if mixed < -0.002 {
        let label = if top_class < 0.6 { format!("Mixed property types: {}, none over 60%", by_class.len()) } else {
            // [...byClass.entries()].sort((a, b) => b[1] - a[1])[0][0]
            let mut e = by_class.clone();
            firmops::js_sort_by(&mut e, |a, b| b.1 - a.1);
            format!("Mixed types or locations: {}% {}, {} district{}", to_fixed(top_class * 100.0, 0), super::playerquote::kind_word(&e[0].0), by_dist.len(), if by_dist.len() == 1 { "" } else { "s" })
        };
        why.push((label, mixed));
    }
    let mut weak = 0.0;
    for (i, (_, h, rec)) in rows.iter().enumerate() {
        if h.groundLeased == Some(true) { continue; }
        let b = built(rec);
        let occ = if b { occ_of(rec, h) } else { 1.0 };
        let share = vals[i] / sum;
        let mut d = 0.0;
        if b && occ < 0.82 { d += (0.82 - occ) * 0.42; }
        match h.condition.as_str() { "standard" => d += 0.03, "worn" => d += 0.09, "obsolete" => d += 0.20, _ => {} }
        if !b { d += 0.06; }
        weak += share * d;
    }
    if weak > 0.002 { why.push(("Vacancy, condition and land".into(), -weak)); }
    let sum_why = |w: &Vec<(String, f64)>| w.iter().fold(0.0, |a, x| a + x.1);
    let before = round(sum * (1.0 + sum_why(&why)));
    let keys: Vec<String> = rows.iter().map(|r| r.0.clone()).collect();
    let depth = portfolio_buyers(s, p, &keys, before).len();
    if depth == 0 { why.push(("No firm can buy the whole package today".into(), -0.08)); } else {
        let thin = if depth == 1 { -0.06 } else if depth == 2 { -0.025 } else { 0.0 };
        if thin < 0.0 { why.push((format!("Only {depth} buyer{} can take the whole package", if depth == 1 { "" } else { "s" }), thin)); }
    }
    let ci = s.econ.creditIdx.0;
    let credit = -max(0.0, 1.0 - ci) * 0.18;
    if credit < -0.004 { why.push((if ci < 0.8 { "Debt is hard to get" } else { "Debt is tighter than usual" }.into(), credit)); }
    let st = super::pricing::sponsor_standing(s);
    if st.advance_cut > 0.0 { why.push(("Your track record: buyers expect a forced sale".into(), -min(0.05, st.advance_cut * 0.6))); }
    let all: Vec<String> = s.holdings.keys().map(String::from).collect();
    let mut book = 0.0;
    for b in &all {
        let h = s.holdings.get(b).cloned();
        let rec = lots::resolve_rec(p, s, &mut snap, b);
        book += match (rec, h) { (Some(rec), Some(h)) => super::credit::owned_holding_value_from_rec(s, &mut dv, &rec, &h), _ => 0.0 };
    }
    if sum / max(1.0, book) > 0.75 && rows.len() >= 3 { why.push(("You are selling most of your portfolio".into(), -0.02)); }
    let total = max(-0.40, sum_why(&why));
    let rows = rows.into_iter().zip(vals).map(|((b, h, rec), v)| (b, h, rec, v)).collect();
    PortfolioQuoteFull { sum, indicative: round(sum * (1.0 + total)), spread: total, why, depth, rows }
}

/// One firm's bid for a whole book (propmarket.ts PackageBid): its index, its own number and its bid.
pub struct PackageBid { pub r: usize, pub max: f64, pub bid: f64 }

/// propmarket.ts packageBids: each firm with a track record, room in its team and a plan for every deed values the
/// book deed by deed and bids what the field would make it pay, if it can write the cheque itself. Best first.
/// `owned`: your deeds' appraisals (value.ts marketAppraisal on a deed of yours: its owned value), read by the
/// caller, which can (a building whose view is none at its mark is priced as a lot, and planValues then reads it
/// at that appraisal).
pub fn package_bids(s: &GameState, p: &P, bbls: &[String], seller_id: Option<&str>, outside: bool, owned: &std::collections::HashMap<String, f64>) -> Vec<PackageBid> {
    let mut snap = lots::TownSnap::new(s, p);
    let recs: Vec<ParcelRecord> = bbls.iter().filter_map(|b| lots::resolve_rec(p, s, &mut snap, b)).collect();
    if recs.len() < 2 { return Vec::new(); }
    let e = &s.econ;
    let mk = land::market_of(e);
    let lp = value::LandPx::new(e, mk.as_ref());
    let views: Vec<Option<dealview::DealView>> = recs.iter().map(|rec| if !built(rec) { None } else {
        dealview::deal_view(s, &lp, rec, &rec.bbl, max(1.0, super::mark::deed_value(s, &lp, rec)), None, None, false, false, false, outside)
    }).collect();
    let lots_: Vec<Option<firmplans::Lot>> = recs.iter().map(|rec| mk.as_ref().and_then(|m| firmplans::lot_of(s, rec, m))).collect();
    let sn = RefCell::new(lots::TownSnap::new(s, p));
    let rs = |b: &str| lots::resolve_rec(p, s, &mut sn.borrow_mut(), b);
    let month = s.month.0;
    let firms: Vec<usize> = (0..s.rivals.len()).filter(|&i| {
        let r = &s.rivals[i];
        r.failedM.is_none() && Some(r.id.as_str()) != seller_id && !truthy(r.stressMs)
            && (r.bornM.0 <= 0.0 || month - r.bornM.0 >= 36.0)
            && !bbls.iter().any(|b| owner_ix(s, b) == Some(i))
            && room::package_room(s, r, recs.len() as f64)
    }).collect();
    let n = firms.len() as f64;
    let mut out: Vec<PackageBid> = Vec::new();
    for &i in &firms {
        let r = &s.rivals[i];
        let (mut mx, mut lent_on, mut ok) = (0.0, Vec::new(), true);
        for (k, rec) in recs.iter().enumerate() {
            let v = views[k].as_ref();
            // its own plan for each deed; a lot's is landMaxPrice (none on no dirt)
            let m = if v.is_none() && !(rec.lotArea.0 > 0.0) { 0.0 } else if v.is_none() && built(rec) && owned.contains_key(&rec.bbl) {
                // planValues with no view on your deed: the deal at its owned appraisal, or no plan
                let read = dealview::deal_view(s, &lp, rec, &rec.bbl, owned[&rec.bbl], None, None, false, false, false, outside);
                match read.as_ref() { None => 0.0, Some(rv) => firmplans::limit_of(s, &lp, &rs, r, rec, Some(rv), &PlanOpts::default(), lots_[k].as_ref()).map_or(0.0, |l| l.max) }
            } else {
                firmplans::limit_of(s, &lp, &rs, r, rec, v, &PlanOpts::default(), lots_[k].as_ref()).map_or(0.0, |l| l.max)
            };
            if !(m > 0.0) { ok = false; break; }
            mx += m;
            if let Some(v) = v { lent_on.push((v.debt_a, m)); }
        }
        if !ok || !(mx > 0.0) { continue; }
        let bid = round(super::bidround::shaded_bid(mx, n) / 1000.0) * 1000.0;
        let share = room::borrows(s, r).on_new(bid);
        let debt = bid * (lent_on.iter().fold(0.0, |a, &(most, m)| a + min(most, share) * m) / mx);
        let reserve = room::reserve_of(s, &lp, &rs, r);
        let line = max(0.0, room::room_of(s, r));
        if bid + super::closingcost::package(s, bid, bbls.len()) - debt > r.cash.0 - room::contracted_equity(s, &rs, r, None) + room::deal_callable(s, r) + line - reserve { continue; }
        out.push(PackageBid { r: i, max: mx, bid });
    }
    firmops::js_sort_by(&mut out, |a, b| b.bid - a.bid);
    out
}

/// portfolio.ts bidderLimit: how far over its opening bid this desk's committee will go.
fn bidder_limit(s: &mut GameState) -> f64 { js_num(&to_fixed(1.0 + rrange(s, 0.04, 0.16), 3)) }
/// What a firm makes of a package you listed: its opening bid as a share of the likely price, its committee's limit over that
/// bid, and how many months after it is listed it has read the whole of it. Each is the firm's own for these buildings, so a
/// package withdrawn and listed again, or priced up and down, draws the same numbers and no better ones.
fn package_read(s: &GameState, r_ix: usize, bbls: &[String]) -> (f64, f64, f64) {
    let mut of = bbls.to_vec();
    of.sort();
    let (seed, of) = (number_to_string(s.seed.0), of.join(","));
    let u = |what: &str| super::demand::hash01(&format!("{seed}:{what}:{}:{of}", s.rivals[r_ix].id));
    (0.88 + 0.14 * u("pfpx"), js_num(&to_fixed(1.04 + 0.12 * u("pflim"), 3)), 1.0 + (u("pfdd") * 3.0).floor())
}

/// A firm that turned your price for the package down, and that price: it keeps no bid here after that (sales.rs let_go, for one building).
pub fn let_go(s: &mut GameState, bid: &PortfolioSaleBidsItem, at: f64) {
    if let Some(ps) = s.portfolioSale.as_mut() { ps.passed.get_or_insert_with(JsMap::new).set(bid.firmId.as_deref().unwrap_or(&bid.name), JsNum(at)); }
}
/// What a firm that turned your price down would have to pay to be back: that price, or your ask where it is now less. None: it never did.
/// It returns once its own limit reaches that, because the buildings have come to be worth more or you ask less, and bids it.
/// It was back the month after, at the same number, for as long as the package stood (owner, 2026-12-31).
fn back_at(s: &GameState, i: usize) -> Option<f64> {
    let (ps, r) = (s.portfolioSale.as_ref()?, &s.rivals[i]);
    let m = ps.passed.as_ref()?;
    m.get(&r.id).or_else(|| m.get(&r.name)).map(|v| min(ps.ask.0, v.0))
}

/// A firm whose bid was turned away at the number it stood at, without one of yours to come back to: it is back only with more, as
/// one on a single building is (sales.rs may_return). Kept apart from `passed`, which holds what you asked of it: a price it once turned
/// down is forgotten, or it could bid no more than that for good.
pub fn turn_away(s: &mut GameState, bid: &PortfolioSaleBidsItem) {
    let Some(ps) = s.portfolioSale.as_mut() else { return };
    if let Some(m) = ps.passed.as_mut() { for k in bid.firmId.iter().chain([&bid.name]) { m.remove(k); } }
    let (m, who) = (ps.declined.get_or_insert_with(JsMap::new), bid.firmId.as_deref().unwrap_or(&bid.name));
    m.remove(who);   // (kept in the order they were turned away: tick_package `turn`)
    m.set(who, bid.price);
}
/// What a firm pays for the package at the most today, or nothing where it cannot buy it at what it bid. A bid you have countered is
/// its last word, so it pays that.
pub(crate) fn walk_today(s: &mut GameState, p: &P, bbls: &[String], indicative: f64, b: &PortfolioSaleBidsItem) -> f64 {
    let Some(i) = s.rivals.iter().position(|r| b.firmId.as_deref().map_or(r.name == b.name, |id| r.id == id)) else { return 0.0 };
    let (open, limit, _) = package_read(s, i, bbls);
    let most = round(indicative * open * limit);
    if most < b.price.0 || !package_can_close(s, p, i, bbls, b.price.0, false) { return 0.0; }
    // (it offers no more than it could close at)
    if b.countered != Some(true) && package_can_close(s, p, i, bbls, most, false) { most } else { b.price.0 }
}

/// What a firm would bid for the package today, and how far over that it can be countered: the price it comes back at where it turned yours
/// down, else its opening. One whose opening is under your lower limit and that would pay the limit opens there (sales.rs
/// written_bids). Over its opening, only what is left of its limit is left to ask for: countered past it, it could not stand by its bid.
fn bids_today(s: &mut GameState, p: &P, i: usize, bbls: &[String], indicative: f64, floor: f64) -> (f64, f64) {
    let (open, limit, _) = package_read(s, i, bbls);
    let (ask, most) = (s.portfolioSale.as_ref().map_or(0.0, |ps| ps.ask.0), round(indicative * open * limit));
    let opening = round(min(ask, indicative * open));
    let px = back_at(s, i).unwrap_or(opening);
    let px = if px < floor && floor <= ask && most >= floor && package_can_close(s, p, i, bbls, floor, false) { floor } else { px };
    (px, if px > opening { min(limit, most / px) } else { limit })
}
/// Two buyers who would both pay the asking price bid each other up, as two do for one building (sales.rs over_ask): the keener one to what
/// the next would bid with no asking price to stop at, as far as it can pay. Who came up, and to what.
fn over_ask(s: &mut GameState, p: &P, bbls: &[String], ask: f64, indicative: f64) -> Option<(String, f64)> {
    let bids = s.portfolioSale.as_ref()?.bids.clone();
    let mut at: Vec<(f64, &PortfolioSaleBidsItem)> = bids.iter().filter(|b| b.countered != Some(true) && b.price.0 >= ask).map(|b| (walk_today(s, p, bbls, indicative, b), b)).filter(|x| x.0 > 0.0).collect();
    at.sort_by(|a, b| b.0.total_cmp(&a.0));
    let (top, next) = (at.first()?.1, at.get(1)?.1);
    let ix = |s: &GameState, b: &PortfolioSaleBidsItem| s.rivals.iter().position(|r| b.firmId.as_deref().map_or(r.name == b.name, |id| r.id == id));
    let (ti, ni) = (ix(s, top)?, ix(s, next)?);
    let ((open, limit, _), theirs) = (package_read(s, ti, bbls), package_read(s, ni, bbls).0);
    let most = round(indicative * open * limit);
    let px = super::negotiation::tick_down(min(most, max(next.price.0, round(indicative * theirs))));
    if !(px > ask && px > top.price.0) || !package_can_close(s, p, ti, bbls, px, false) { return None; }
    let month = s.month.0;
    let live = &mut s.portfolioSale.as_mut()?.bids;
    let b = live.iter_mut().find(|b| b.name == top.name)?;
    (b.price, b.expiresM, b.limit) = (JsNum(px), JsNum(month + 3.0), Some(JsNum(min(limit, most / px))));
    firmops::js_sort_by(live, |a, b| b.price.0 - a.price.0);
    Some((top.name.clone(), px))
}

/// vehicles.ts purseOf(...) === "fund" (portfolio.ts onFundBook).
pub(crate) fn on_fund_book(s: &GameState, bbl: &str) -> bool { s.holdings.get(bbl).is_some_and(|h| matches!(super::sale::vehicle_of(s, h), Some(super::sale::Vehicle::Fund))) }

/// The deeds a package still has to sell: yours, with no crane on them, and not since joined to another lot (the site they
/// are part of goes whole).
pub fn live_deeds(s: &GameState, bbls: &[String]) -> Vec<String> {
    bbls.iter().filter(|b| s.holdings.get(b).is_some() && s.developments.get(b).is_none() && s.merged.as_ref().is_none_or(|m| m.get(b).is_none())).cloned().collect()
}

/// A BUILDING THAT HAS LEFT THE PACKAGE WITHOUT YOUR TAKING IT OUT (a lender took it, or you handed it back): the rest are asked at their share
/// of the price, and the bids, made for all of them, are gone (actions/portfolio.rs leave_packages). A bid for three was still good on
/// the two that were left. Asked when a deed is handed back, once the month's lenders have taken theirs, and before the month's bids.
pub fn drop_gone(s: &mut GameState, p: &P) {
    let Some(ps) = s.portfolioSale.as_ref() else { return };
    let live = live_deeds(s, &ps.bbls);
    let gone: Vec<String> = ps.bbls.iter().filter(|b| !live.contains(b)).cloned().collect();
    if gone.is_empty() { return; }
    let (contract, unasked) = (signed(s).is_some(), ps.unsolicited == Some(true));
    // (what was signed for was every one of them)
    if contract {
        s.portfolioSale.as_mut().unwrap().bids.clear();
        news(s, NewsItemKind::Warn, "Package contract ended: a building has left the package.".into());
    }
    // (and a buyer that came for them all did not ask for the rest)
    if unasked {
        s.portfolioSale = None;
        if !contract { news(s, NewsItemKind::Warn, "Unsolicited package bid ended: a building has left the package.".into()); }
        return;
    }
    for b in &gone { crate::actions::portfolio::leave_packages(s, p, b); }
}

/// The bid you signed for the package, and the month it closes.
pub fn signed(s: &GameState) -> Option<(&PortfolioSaleBidsItem, f64)> {
    s.portfolioSale.as_ref()?.bids.iter().find_map(|b| Some((b, b.signedM?.0)))
}
/// The months each bid needs to close, as one building's bids say (closing.rs closing_months): two to look over a book of
/// buildings, and a third for its lenders where the buyer borrows.
pub fn stamp_closings(s: &mut GameState, p: &P) {
    let Some(ps) = s.portfolioSale.clone().filter(|x| x.bids.iter().any(|b| b.closeM.is_none())) else { return };
    let takes: Vec<Option<JsNum>> = {
        let sn = RefCell::new(lots::TownSnap::new(s, p));
        let st: &GameState = s;
        let rs = |b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b);
        ps.bids.iter().map(|b| b.closeM.or_else(|| {
            let r = st.rivals.iter().find(|r| b.firmId.as_deref().map_or(r.name == b.name, |id| r.id == id))?;
            Some(JsNum(2.0 + if package_finance(st, &rs, r, &ps.bbls, b.price.0, false).0 > 0.0 { 1.0 } else { 0.0 }))
        })).collect()
    };
    for (b, k) in s.portfolioSale.as_mut().unwrap().bids.iter_mut().zip(takes) { b.closeM = k; }
}
/// portfolio.ts tickPortfolio.
pub fn tick_portfolio(s: &mut GameState, p: &P) {
    tick_package(s, p);
    stamp_closings(s, p);
    crate::actions::portfolio::broker_answers(s, p);
}
fn tick_package(s: &mut GameState, p: &P) {
    drop_gone(s, p);
    if s.portfolioSale.take_if(|ps| ps.bbls.len() < 2).is_some() { news(s, NewsItemKind::Warn, "Package sale canceled: fewer than two buildings left.".into()); }
    // a signed package is nobody else's to bid on: it closes on its month, or its contract ends
    if signed(s).is_some() { crate::actions::portfolio::close_signed(s, p); return; }
    if s.portfolioSale.is_some() {
        let month = s.month.0;
        let live = s.portfolioSale.as_mut().unwrap();
        let unsolicited = live.unsolicited == Some(true);
        let (bbls, ask, listed_m) = (live.bbls.clone(), live.ask.0, live.listedM.0);
        let nbbls = bbls.len();
        // (off market one buyer has it at a time, and your broker brings nobody under your lower limit: sales.rs take_bids)
        let quiet = live.mode == Some(HoldingSaleMode::Quiet);
        let limits = live.instructions.clone();
        let floor = limits.as_ref().and_then(|i| i.declineBelow).map_or(0.0, |v| v.0);
        let (sum_parts, indicative) = if unsolicited { (0.0, 0.0) } else { portfolio_quote(s, p, &bbls) };
        // a bid stands to its date; on a package you listed the bidder then renews it where it would still pay that and can
        // (one that turned your price down lets it run out: it has said its last)
        let mut bids = std::mem::take(&mut s.portfolioSale.as_mut().unwrap().bids);
        bids.retain_mut(|b| {
            if month <= b.expiresM.0 { return true; }
            if let Some(at) = b.refused.filter(|_| !unsolicited) {
                let_go(s, b, at.0);
                news(s, NewsItemKind::Warn, format!("{} let its {} package bid expire: your {} is above its limit.", b.name, money(b.price.0), money(at.0)));
                return false;
            }
            // (off market an offer nobody answers lapses, as one building's does, and the next buyer has its turn)
            if quiet {
                turn_away(s, b);
                news(s, NewsItemKind::Warn, format!("The {} package bid from {} lapsed unanswered. Still for sale.", money(b.price.0), b.name));
                return false;
            }
            let ri = s.rivals.iter().position(|r| b.firmId.as_deref().map_or(r.name == b.name, |id| r.id == id));
            let stays = !unsolicited && ri.is_some_and(|i| {
                let (open, limit, _) = package_read(s, i, &bbls);
                b.price.0 <= round(indicative * open * limit) && package_can_close(s, p, i, &bbls, b.price.0, false)
            });
            if stays { b.expiresM = JsNum(month + 3.0); }
            else if !unsolicited { news(s, NewsItemKind::Warn, format!("{} withdrew its {} package bid at expiry.", b.name, money(b.price.0))); }
            stays
        });
        let nbids = bids.len();
        s.portfolioSale.as_mut().unwrap().bids = bids;
        let age = month - listed_m;
        if unsolicited && nbids == 0 {
            s.portfolioSale = None;
            news(s, NewsItemKind::Info, format!("Unsolicited bid on {} of your buildings lapsed. You can list a package again.", number_to_string(nbbls as f64)));
        } else if !unsolicited {
            let mut pool: Vec<usize> = portfolio_buyers(s, p, &bbls, min(ask, indicative)).into_iter().filter(|&i| {
                let r = &s.rivals[i];
                !s.portfolioSale.as_ref().unwrap().bids.iter().any(|x| x.firmId.as_deref() == Some(r.id.as_str()) || x.name == r.name)
            }).collect();
            let able = pool.len();
            pool.retain(|&i| back_at(s, i).is_none_or(|px| { let (open, limit, _) = package_read(s, i, &bbls); px <= round(indicative * open * limit) && package_can_close(s, p, i, &bbls, px, false) }));
            let asked = pool.len();
            pool.retain(|&i| {
                let px = bids_today(s, p, i, &bbls, indicative, floor).0;
                let (ps, r) = (s.portfolioSale.as_ref().unwrap(), &s.rivals[i]);
                !(px < floor) && ps.declined.as_ref().and_then(|m| m.get(&r.id).or_else(|| m.get(&r.name))).is_none_or(|v| px > v.0)
            });
            if pool.is_empty() && nbids == 0 {
                if age > 0.0 && age % 12.0 == 0.0 && asked > 0 {
                    news(s, NewsItemKind::Warn, if floor > 0.0 { format!("No firm in the city would pay {} or more for your package, your decline price, or more than it already bid.", money(floor)) }
                        else { "Every firm that can pay for your package has already bid, and would pay no more today.".into() });
                } else if age > 0.0 && age % 12.0 == 0.0 && able > 0 {
                    news(s, NewsItemKind::Warn, "Every firm that can pay for your package has turned down your price. They return if you ask less or its value rises.".into());
                } else if age > 0.0 && age % 12.0 == 0.0 {
                    news(s, NewsItemKind::Warn, format!("No firm in the city can buy your whole package, appraised at {}. It stays for sale. The buildings may sell one by one.", money(sum_parts)));
                }
            } else {
                let due = |s: &GameState, i: usize| listed_m + package_read(s, i, &bbls).2;
                let mut ready: Vec<usize> = if indicative >= ask * REACH { pool.iter().copied().filter(|&i| month >= due(s, i)).collect() } else { Vec::new() };
                // (one turned away waits for those that have not been heard: off market it came back a little higher and kept them all out)
                let turn = |s: &GameState, i: usize| s.portfolioSale.as_ref().and_then(|ps| ps.declined.as_ref()).and_then(|m| m.0.iter().position(|(k, _)| *k == s.rivals[i].id || *k == s.rivals[i].name)).map_or(0.0, |at| 1.0 + at as f64);
                firmops::js_sort_by(&mut ready, |&a, &b| { let d = turn(s, a) - turn(s, b); if d != 0.0 { return d; } let d = due(s, a) - due(s, b); if d != 0.0 && !d.is_nan() { d } else if s.rivals[a].id < s.rivals[b].id { -1.0 } else { 1.0 } });
                if !ready.is_empty() && nbids < if quiet { 1 } else { 3 } {
                    let who = ready[0];
                    // one that comes back knows what you would take, and has the money for it now
                    let (price, limit) = bids_today(s, p, who, &bbls, indicative, floor);
                    let (name, id) = (s.rivals[who].name.clone(), s.rivals[who].id.clone());
                    let live = s.portfolioSale.as_mut().unwrap();
                    live.bids.push(PortfolioSaleBidsItem { name: name.clone(), price: JsNum(price), expiresM: JsNum(month + 3.0), countered: None, firmId: Some(id), limit: Some(JsNum(limit)), refused: None, closeM: None, signedM: None, held: None, heldWhy: None });
                    firmops::js_sort_by(&mut live.bids, |a, b| b.price.0 - a.price.0);
                    // (a best and final binds the firms that gave it, and the list may be called again for the new one)
                    live.round = None;
                    let (price, other) = match over_ask(s, p, &bbls, ask, indicative) { Some((n, px)) if n == name => (px, None), x => (price, x) };
                    // (one your broker answers this month is news once it has: broker_answers)
                    if super::standingorders::counters_bids(s) || limits.and_then(|i| i.acceptAtOrAbove).is_some_and(|a| price >= a.0 || other.as_ref().is_some_and(|x| x.1 >= a.0)) { return; }
                    let inside = if price >= sum_parts { "above".to_string() } else { format!("{}% under", pct0((1.0 - price / max(1.0, sum_parts)) * 100.0)) };
                    raise_alert(s, "good", format!("Package bid from {name}"),
                        format!("{} for the {}-building package, {inside} individual appraisals for all {}. Stands to {}.",
                            money(price), nbbls, nbbls, econ::month_label(month + 3.0)),
                        money(price));
                    news(s, NewsItemKind::Deal, format!("{name} bid {} for your {nbbls}-building package, {inside} individual appraisals.", money(price)));
                    if let Some((who, px)) = other { news(s, NewsItemKind::Deal, format!("{who} raised its package bid to {}: {name} would pay your asking price too.", money(px))); }
                }
            }
        }
    }
    // --- the unsolicited approach
    let ringers: Vec<usize> = if s.portfolioSale.is_none() && s.holdings.keys().count() >= 5 {
        (0..s.rivals.len()).filter(|&i| { let r = &s.rivals[i]; r.failedM.is_none() && r.rangPlayerM.is_none() && bidder::deploy_ramp(s, r) >= RING_RAMP }).collect()
    } else { Vec::new() };
    if ringers.is_empty() { return; }
    let mut by_class: Vec<(String, Vec<String>)> = Vec::new();
    let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
    let mut snap = lots::TownSnap::new(s, p);
    for bbl in &keys {
        if s.workouts.as_ref().is_some_and(|w| w.get(bbl).is_some()) || s.holdings.get(bbl).unwrap().sale.is_some() { continue; }
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { continue };
        if rec.class == AssetClass::Land { continue; }
        let px = max(1.0, market_appraisal(s, p, &rec, bbl));
        let seen = { let mk = land::market_of(&s.econ); let lp = value::LandPx::new(&s.econ, mk.as_ref()); dealview::deal_view(s, &lp, &rec, bbl, px, None, None, false, false, false, true) };
        if !seen.is_some_and(|v| v.occ >= 0.8) { continue; }
        let key = format!("{}{}", rec.class.as_str(), if on_fund_book(s, bbl) { "\u{0}fund" } else { "" });
        match by_class.iter_mut().find(|(k, _)| *k == key) { Some(e) => e.1.push(bbl.clone()), None => by_class.push((key, vec![bbl.clone()])) }
    }
    firmops::js_sort_by(&mut by_class, |a, b| b.1.len() as f64 - a.1.len() as f64);
    let Some((bk, bl)) = by_class.into_iter().next() else { return };
    let cls = bk.split('\u{0}').next().unwrap().replace("multifamily", "apartment");
    if bl.len() < 3 { return; }
    let bbls: Vec<String> = bl.into_iter().take(6).collect();
    let (sum_parts, _) = portfolio_quote(s, p, &bbls);
    let mut owned: std::collections::HashMap<String, f64> = std::collections::HashMap::new();
    for b in &bbls { if let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) { let v = market_appraisal(s, p, &rec, b); owned.insert(b.clone(), v); } }
    // only the bids are read as an outsider (asOutsider wraps packageBids, not packageCanClose)
    let bids = package_bids(s, p, &bbls, None, true, &owned);
    let mut who: Vec<PackageBid> = Vec::new();
    for b in bids { if ringers.contains(&b.r) && package_can_close(s, p, b.r, &bbls, b.bid, false) { who.push(b); } }
    if who.is_empty() { return; }
    firmops::js_sort_by(&mut who, |a, b| bidder::deploy_ramp(s, &s.rivals[b.r]) - bidder::deploy_ramp(s, &s.rivals[a.r]));
    let (bi, price) = (who[0].r, who[0].bid);
    s.rivals[bi].rangPlayerM = Some(s.month);
    if s.noUnsolicited == Some(true) { return; }
    let month = s.month.0;
    let limit = bidder_limit(s);
    let (name, id) = (s.rivals[bi].name.clone(), s.rivals[bi].id.clone());
    s.portfolioSale = Some(PortfolioSale { bbls: bbls.clone(), ask: JsNum(price), listedM: s.month, sumOfParts: JsNum(sum_parts), unsolicited: Some(true), passed: None, mode: None, instructions: None, round: None, declined: None,
        bids: vec![PortfolioSaleBidsItem { name: name.clone(), price: JsNum(price), expiresM: JsNum(month + 4.0), countered: None, firmId: Some(id), limit: Some(JsNum(limit)), refused: None, closeM: None, signedM: None, held: None, heldWhy: None }] });
    let n = bbls.len();
    let rel = if price >= sum_parts { "above".to_string() } else { format!("{}% under", pct0((1.0 - price / sum_parts) * 100.0)) };
    raise_alert(s, "good", format!("Unsolicited package bid from {name} on {n} of your buildings"),
        format!("{} for {n} of your {cls} buildings, {rel} individual appraisals. Accept, counter or decline by {} or the bid lapses.",
            money(price), econ::month_label(month + 4.0)),
        money(price));
    news(s, NewsItemKind::Deal, format!("Unsolicited package bid · {name} · {} for {n} of your {cls} buildings, {rel} individual appraisals.", money(price)));
}

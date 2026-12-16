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
use crate::state::types::{Alert, AlertKind, AlertTone, AssetClass, GameState, Holding, NewsItem, NewsItemKind, ParcelRecord, PortfolioSale, PortfolioSaleBidsItem, Rival};
use crate::state::{JsMap, JsNum};
use super::appr::js_num;
use super::firmplans::{self, PlanOpts};
use super::{bidder, dealview, econ, firmops, holding, land, lots, room, tape, value};
use super::tables as T;

type P = JsMap<ParcelRecord>;
/// market.ts rrange on its default stream (econ).
fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * super::nation::draw(s, "econ") }
fn truthy(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
fn built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 }
fn owner_ix(s: &GameState, bbl: &str) -> Option<usize> { s.rivals.iter().position(|r| r.bbls.iter().any(|b| b == bbl)) }

/// portfolio.ts RUN_M, REACH, RING_RAMP.
const RUN_M: f64 = 9.0;
const REACH: f64 = 0.8;
const RING_RAMP: f64 = 0.5;

/// types.ts raiseAlert (an alert with no deed, cause or stop): the card, and the same line in the paper.
fn raise_alert(s: &mut GameState, tone: &str, title: String, body: String, detail: String) {
    let id = s.nextAlertId.map_or(1.0, |v| v.0);
    s.nextAlertId = Some(JsNum(id + 1.0));
    let q = s.month;
    let text = format!("{title} — {body}");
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
    let mut noi = 0.0;
    for b in bbls {
        let Some(rec) = recs(b) else { continue };
        if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { continue; }
        noi += max(0.0, room::in_place_noi_as(s, &rec, b, price / max(1.0, bbls.len() as f64), outside));
    }
    let debt = min(price, dealview::street_refi_proceeds(s, price, noi, room::deal_ltv_cap(s, r), None, None).principal);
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
            let d = holding::Disclosure { roll: Some(&h.tenants), occ: h.occ.map(|x| x.0), cond: Some(h.condition.as_str()), cond_idx: None, res_rent_psf: None };
            let x = holding::holding_noi_yr(rec, &s.econ, &holding::as_if_owned(s, bbl, px, &d, rec), s.month.0);
            a + max(0.0, x)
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
    if rows.len() > 1 { why.push((format!("Scale — one diligence, one closing, {} deeds", rows.len()), scale)); }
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
        let label = if top_class < 0.6 { format!("Mixed asset classes — {} of them, no majority", by_class.len()) } else {
            // [...byClass.entries()].sort((a, b) => b[1] - a[1])[0][0]
            let mut e = by_class.clone();
            firmops::js_sort_by(&mut e, |a, b| b.1 - a.1);
            format!("Not quite one story — {}% {}, {} districts", to_fixed(top_class * 100.0, 0), e[0].0, by_dist.len())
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
    if weak > 0.002 { why.push(("Underwritten off the weakest buildings, not the average".into(), -weak)); }
    let sum_why = |w: &Vec<(String, f64)>| w.iter().fold(0.0, |a, x| a + x.1);
    let before = round(sum * (1.0 + sum_why(&why)));
    let keys: Vec<String> = rows.iter().map(|r| r.0.clone()).collect();
    let depth = portfolio_buyers(s, p, &keys, before).len();
    if depth == 0 { why.push(("No firm in town can fund this book in one cheque — sell them one at a time".into(), -0.08)); } else {
        let thin = if depth == 1 { -0.06 } else if depth == 2 { -0.025 } else { 0.0 };
        if thin < 0.0 { why.push((format!("Thin bidder pool — {depth} firm{} in town can fund it", if depth == 1 { "" } else { "s" }), thin)); }
    }
    let ci = s.econ.creditIdx.0;
    let credit = -max(0.0, 1.0 - ci) * 0.18;
    if credit < -0.004 { why.push((if ci < 0.8 { "Credit is tight — nobody is funding a portfolio right now" } else { "Financing markets are soft" }.into(), credit)); }
    let st = super::pricing::sponsor_standing(s);
    if st.advance_cut > 0.0 { why.push(("Your record — buyers price a forced seller".into(), -min(0.05, st.advance_cut * 0.6))); }
    let all: Vec<String> = s.holdings.keys().map(String::from).collect();
    let mut book = 0.0;
    for b in &all {
        let h = s.holdings.get(b).cloned();
        let rec = lots::resolve_rec(p, s, &mut snap, b);
        book += match (rec, h) { (Some(rec), Some(h)) => super::credit::owned_holding_value_from_rec(s, &mut dv, &rec, &h), _ => 0.0 };
    }
    if sum / max(1.0, book) > 0.75 && rows.len() >= 3 { why.push(("This is essentially your whole book — everybody knows why you are selling".into(), -0.02)); }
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
        dealview::deal_view(s, &lp, rec, &rec.bbl, max(1.0, value::asset_value(&lp, rec, e, holding::initial_condition(rec), None)), None, None, false, false, false, outside)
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
        let (mut mx, mut debt_share, mut ok) = (0.0, 0.0, true);
        for (k, rec) in recs.iter().enumerate() {
            let v = views[k].as_ref();
            // its own plan for each deed; a lot's is landMaxPrice (none on no dirt)
            let m = if v.is_none() && !(rec.lotArea.0 > 0.0) { 0.0 } else if v.is_none() && built(rec) && owned.contains_key(&rec.bbl) {
                // planValues with no view on your deed: the deal at its owned appraisal, or no plan
                let read = dealview::deal_view(s, &lp, rec, &rec.bbl, owned[&rec.bbl], None, None, false, false, false, outside);
                match read.as_ref() { None => 0.0, Some(rv) => firmplans::firm_limit(s, &lp, &rs, r, rec, Some(rv), &PlanOpts::default(), lots_[k].as_ref()).map_or(0.0, |l| l.max) }
            } else {
                firmplans::firm_limit(s, &lp, &rs, r, rec, v, &PlanOpts::default(), lots_[k].as_ref()).map_or(0.0, |l| l.max)
            };
            if !(m > 0.0) { ok = false; break; }
            mx += m;
            if let Some(v) = v { debt_share += min(v.debt_a, room::deal_ltv_cap(s, r)) * m; }
        }
        if !ok || !(mx > 0.0) { continue; }
        let bid = round(super::bidround::shaded_bid(mx, n) / 1000.0) * 1000.0;
        let debt = bid * (debt_share / mx);
        let reserve = room::reserve_of(s, &lp, &rs, r);
        let line = max(0.0, super::workout::line_room(s, r, r.aum.map_or(0.0, |v| v.0), r.markNoi.map_or(0.0, |v| v.0), r.markLand.map_or(0.0, |v| v.0)));
        if bid * (1.0 + T::BUY_CLOSING) - debt > r.cash.0 - room::contracted_equity(s, &rs, r, None) + room::deal_callable(s, r) + line - reserve { continue; }
        out.push(PackageBid { r: i, max: mx, bid });
    }
    firmops::js_sort_by(&mut out, |a, b| b.bid - a.bid);
    out
}

/// portfolio.ts bidderLimit: how far over its opening bid this desk's committee will go.
fn bidder_limit(s: &mut GameState) -> f64 { js_num(&to_fixed(1.0 + rrange(s, 0.04, 0.16), 3)) }

/// vehicles.ts purseOf(...) === "fund" (portfolio.ts onFundBook).
pub(crate) fn on_fund_book(s: &GameState, bbl: &str) -> bool { s.holdings.get(bbl).is_some_and(|h| matches!(super::sale::vehicle_of(s, h), Some(super::sale::Vehicle::Fund))) }

/// portfolio.ts tickPortfolio.
pub fn tick_portfolio(s: &mut GameState, p: &P) {
    if let Some(ps) = s.portfolioSale.as_mut() {
        let keep: Vec<String> = ps.bbls.iter().filter(|b| s.holdings.get(b).is_some()).cloned().collect();
        ps.bbls = keep;
        if ps.bbls.len() < 2 {
            s.portfolioSale = None;
            news(s, NewsItemKind::Warn, "Portfolio sale cancelled: fewer than two buildings left.".into());
        }
    }
    if s.portfolioSale.is_some() {
        let month = s.month.0;
        let live = s.portfolioSale.as_mut().unwrap();
        live.bids.retain(|b| month <= b.expiresM.0);
        let age = month - live.listedM.0;
        let (unsolicited, nbids, nbbls, ask, listed_m) = (live.unsolicited == Some(true), live.bids.len(), live.bbls.len(), live.ask.0, live.listedM.0);
        if unsolicited && nbids == 0 {
            s.portfolioSale = None;
            news(s, NewsItemKind::Info, format!("Unsolicited portfolio approach on {} buildings lapsed. Portfolio desk free.", number_to_string(nbbls as f64)));
        } else if unsolicited {
        } else if age > RUN_M && nbids == 0 {
            s.portfolioSale = None;
            news(s, NewsItemKind::Warn, format!("Portfolio process expired · ask {} · no indication in nine months.", money(ask)));
        } else {
            let bbls = live.bbls.clone();
            let (sum_parts, indicative) = portfolio_quote(s, p, &bbls);
            let pool: Vec<usize> = portfolio_buyers(s, p, &bbls, min(ask, indicative)).into_iter().filter(|&i| {
                let r = &s.rivals[i];
                !s.portfolioSale.as_ref().unwrap().bids.iter().any(|x| x.firmId.as_deref() == Some(r.id.as_str()) || x.name == r.name)
            }).collect();
            if pool.is_empty() && nbids == 0 {
                if age > 0.0 && age % 3.0 == 0.0 {
                    news(s, NewsItemKind::Warn, format!("No firm in town can fund the portfolio at {} of marks. Withdraw it and sell individually, or it will expire.", money(sum_parts)));
                }
            } else {
                let seed = number_to_string(s.seed.0);
                let lm = number_to_string(listed_m);
                let due = |s: &GameState, i: usize| listed_m + 1.0 + (super::demand::hash01(&format!("{seed}:pfdd:{}:{lm}", s.rivals[i].id)) * 3.0).floor();
                let mut ready: Vec<usize> = if indicative >= ask * REACH { pool.iter().copied().filter(|&i| month >= due(s, i)).collect() } else { Vec::new() };
                firmops::js_sort_by(&mut ready, |&a, &b| { let d = due(s, a) - due(s, b); if d != 0.0 && !d.is_nan() { d } else if s.rivals[a].id < s.rivals[b].id { -1.0 } else { 1.0 } });
                if !ready.is_empty() && nbids < 3 {
                    let who = ready[0];
                    let price = round(min(ask, indicative * rrange(s, 0.88, 1.02)));
                    let limit = bidder_limit(s);
                    let (name, id) = (s.rivals[who].name.clone(), s.rivals[who].id.clone());
                    let live = s.portfolioSale.as_mut().unwrap();
                    live.bids.push(PortfolioSaleBidsItem { name: name.clone(), price: JsNum(price), expiresM: JsNum(month + 3.0), countered: None, firmId: Some(id), limit: Some(JsNum(limit)) });
                    firmops::js_sort_by(&mut live.bids, |a, b| b.price.0 - a.price.0);
                    let inside = pct0((1.0 - price / max(1.0, sum_parts)) * 100.0);
                    raise_alert(s, "good", format!("{name} has indicated on your portfolio"),
                        format!("{} for the {}-building book, {inside}% inside the sum of the individual marks. That spread is what you are paying to clear {} buildings in one closing. It is on the Deals desk and it lapses {}.",
                            money(price), nbbls, nbbls, econ::month_label(month + 3.0)),
                        money(price));
                    news(s, NewsItemKind::Deal, format!("{name} indicated {} on the portfolio — {inside}% inside the sum of the individual marks. Bulk discount for {nbbls} buildings in one closing.", money(price)));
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
    let cls = bk.split('\u{0}').next().unwrap().to_string();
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
    s.portfolioSale = Some(PortfolioSale { bbls: bbls.clone(), ask: JsNum(price), listedM: s.month, sumOfParts: JsNum(sum_parts), unsolicited: Some(true),
        bids: vec![PortfolioSaleBidsItem { name: name.clone(), price: JsNum(price), expiresM: JsNum(month + 4.0), countered: None, firmId: Some(id), limit: Some(JsNum(limit)) }] });
    let n = bbls.len();
    let rel = if price >= sum_parts { "above".to_string() } else { format!("{}% inside", pct0((1.0 - price / sum_parts) * 100.0)) };
    raise_alert(s, "good", format!("{name} has approached you about {n} of your buildings"),
        format!("They rang unprompted with {} for {n} of your {cls} buildings, {rel} the sum of the individual marks. Nobody offers on a portfolio they have not already underwritten. Nothing of yours has been listed — the buildings are theirs to name and the answer is yours. It is on the Portfolio and Deals desks, and it lapses {}.",
            money(price), econ::month_label(month + 4.0)),
        money(price));
    news(s, NewsItemKind::Deal, format!("Unsolicited portfolio bid · {name} · {} for {n} of your {cls} buildings — {rel} the sum of the individual marks. Fully underwritten; targets your best buildings.", money(price)));
}

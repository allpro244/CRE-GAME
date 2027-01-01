// A firm winds down (rivals.ts windDown): a closed-end vehicle past its term,
// or a firm whose investors have called their money home or whose heirs must
// sell, puts up what its clock says it must. Deeds with room on the clock are
// listed only when the market beats what keeping them to the deadline is
// worth; the rest at the forced terms, in time to close by the deadline, a
// team's slots at a time. Four or more due at once go as one package
// (portfoliosale.ts listWindDownPackage) where the firms can fund it.

use crate::jsnum::{max, min};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::maturities::Town;
use crate::land::market::Market;
use super::seller::SaleWhy;
use super::tables as T;
use super::why::{why, Ev};
use super::{appraise, bidround, mark, position, seller, team, workout};

type P = JsMap<ParcelRecord>;

/// rivals.ts exitClock: when a called-home or heirs' sale starts and when it must be done.
pub fn exit_clock(r: &Rival) -> Option<(f64, f64)> {
    let a = r.homeBy.map(|h| (h.0, h.0 + T::FUND_EXTENSION_M));
    let b = r.sellByM.map(|h| (0.0, h.0));
    match (a, b) { (Some(a), Some(b)) => Some((min(a.0, b.0), min(a.1, b.1))), (a, b) => a.or(b) }
}
fn exiting(r: &Rival) -> bool { r.homeBy.is_some() || r.sellByM.is_some() }

/// rivals.ts stakeIn: the player has a stake near the deed (a tie to the firm, or a deed on its block or in its district).
pub fn stake_in(s: &GameState, town: &Town, rec: &ParcelRecord, firm_id: Option<&str>) -> bool {
    if let Some(f) = firm_id { if s.street.as_ref().is_some_and(|m| m.get(f).is_some()) { return true; } }
    for (b, _) in s.holdings.0.iter() {
        if let Some(mine) = town.rec(s, b) { if mine.block == rec.block || mine.district == rec.district { return true; } }
    }
    false
}

/// portfoliosale.ts listWindDownPackage: the deeds due go as one package where the firms can fund it, asked at the
/// sum of the parts or what clears its loans (propmarket.ts sellerTerms, forced), if anybody could close it.
fn list_wind_down_package(s: &mut GameState, p: &P, m: &Option<std::sync::Arc<Market>>, i: usize, take: &[String], expires_m: f64, called: bool) -> bool {
    // a package needs four deeds, and one at a time on the market from any seller
    if take.len() < 4 || s.portfolios.as_deref().unwrap_or(&[]).iter().any(|pf| pf.sellerId.as_deref() == Some(s.rivals[i].id.as_str())) { return false; }
    if s.portfolios.is_none() { s.portfolios = Some(Vec::new()); }
    let gross = super::portfolios::gross_of(s, p, take);
    let reserve = {
        let _books = super::room::scope_on(s);
        let town = Town::with_market(s, p, m.clone());
        let mut reserve = 0.0;
        for b in take {
            let Some(rec) = town.rec(s, b) else { continue };
            reserve += town.read(s, |lp, recs, lot_for| {
                let v = max(1.0, mark::mark_value(s, lp, &s.rivals[i], &rec, false));
                let lot = lot_for(&rec);
                seller::seller_terms(s, lp, recs, &s.rivals[i], &rec, b, v, SaleWhy::Forced, None, lot.as_ref()).reserve
            });
        }
        reserve
    };
    let ask = crate::jsnum::round(max(gross, reserve) / 1000.0) * 1000.0;
    // portfoliosale.ts packageBuyers: you, if you could fund it with its closing costs, and every other firm that can close it
    let you = {
        let mut snap = super::lots::TownSnap::new(s, p);
        let mut dv = super::streetmonth::DeskViews::new(p);
        super::credit::fundable_now(s, &mut dv, p, &mut snap, true) >= super::closingcost::all_in(s, ask)
    };
    let mut buyers = if you { 1 } else { 0 };
    let seller = s.rivals[i].id.clone();
    for k in 0..s.rivals.len() { if s.rivals[k].id != seller && super::portfolio::package_can_close(s, p, k, take, ask, false) { buyers += 1; } }
    if buyers < 1 { return false; }
    let next = s.nextPortfolioId.map_or(1.0, |v| v.0) + 1.0;
    s.nextPortfolioId = Some(JsNum(next));
    let name = s.rivals[i].name.clone();
    let n = crate::fmt::number_to_string(take.len() as f64);
    let reason = if called { format!("{} investors have called their money home, and it is selling {n} buildings as one package.", super::takeprivate::poss(&name)) }
        else { format!("{name} is winding the fund down and selling {n} buildings as one package.") };
    let mut pf: PortfolioListing = serde_json::from_value(serde_json::json!({
        "id": format!("pf{}", crate::fmt::number_to_string(next)), "bbls": take, "ask": 0, "gross": 0, "listedM": 0, "expiresM": 0, "cuts": 0,
        "sellerId": seller, "reason": reason,
    })).expect("package");
    pf.ask = JsNum(ask); pf.gross = JsNum(gross); pf.reserve = Some(JsNum(reserve)); pf.listedM = s.month; pf.expiresM = JsNum(expires_m);
    s.portfolios.get_or_insert_with(Vec::new).push(pf);
    // portfoliosale.ts money: millions to one place
    let text = format!("{name} has put {n} buildings on the market as one package at {}. {}. The price is set by bids from firms that can pay for all of it.",
        super::takeprivate::money(ask), if called { "Its investors want their capital back" } else { "Its fund's hold period is over" });
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Deal, text, bbl: None, why: None, lease: None });
    true
}

struct Due { bbl: String, rec: ParcelRecord, hard_m: f64, v: f64, grade: &'static str, keep: Option<seller::Terms>, cost: f64, li: bool }

fn listing(v: serde_json::Value) -> Listing { serde_json::from_value(v).expect("a listing") }

/// rivals.ts windDown: the deeds the firm's clock puts up this month (listed, re-termed, or in a package); returns
/// every deed it is winding down.
pub fn wind_down(s: &mut GameState, p: &P, i: usize) -> Vec<String> {
    let m = super::land::market_kept(&s.econ);
    wind_down_on(s, p, i, m)
}
/// wind_down on the land market of the state's econ, already made (nothing here writes the econ).
pub(super) fn wind_down_on(s: &mut GameState, p: &P, i: usize, m: Option<std::sync::Arc<Market>>) -> Vec<String> {
    let mut wound: Vec<String> = Vec::new();
    let (mut kept, mut listed): (Vec<Due>, Vec<Due>) = (Vec::new(), Vec::new());
    let ex = exit_clock(&s.rivals[i]);
    let month = s.month.0;
    let id = s.rivals[i].id.clone();
    // the terms are all read before anything is written: one town for them, and each bidder's line and ticket read once
    let rooms = super::room::room_memo_scope();
    let mut town: Option<Town> = None;
    for bbl in s.rivals[i].bbls.clone() {
        let s: &GameState = s;
        let deed_end = team::deed_end_m(s, &s.rivals[i], &bbl);
        let end_m = min(ex.map_or(f64::INFINITY, |e| e.0), deed_end.unwrap_or(f64::INFINITY));
        if !(month >= end_m) || s.holdings.get(&bbl).is_some() { continue; }
        if s.portfolios.as_deref().unwrap_or(&[]).iter().any(|pf| pf.bbls.contains(&bbl)) { wound.push(bbl); continue; }
        // (a lot it has signed away to a builder is sold already: on the market again only if the builder walks)
        if super::firmreview::under_contract(s, &bbl).is_some() { wound.push(bbl); continue; }
        if s.developments.get(&bbl).is_some() || s.cityJobs.as_deref().unwrap_or(&[]).iter().any(|j| j.bbl == bbl) { continue; }
        // a builder has signed for it: it is sold already, and off the market until that closes or falls through
        if super::firmreview::under_contract(s, &bbl).is_some() && !s.listings.iter().any(|l| l.bbl == bbl) { wound.push(bbl); continue; }
        let town = town.get_or_insert_with(|| Town::with_market(s, p, m.clone()));
        let Some(rec) = town.rec(s, &bbl) else { continue };
        let li = s.listings.iter().find(|l| l.bbl == bbl);
        if li.is_some_and(|l| l.sellerId.as_deref() != Some(id.as_str())) { continue; }
        let has_li = li.is_some();
        if !wound.contains(&bbl) { wound.push(bbl.clone()); }
        let r = &s.rivals[i];
        let grade = mark::asset_grade(s, r, &rec);
        let hard_m = min(ex.map_or(f64::INFINITY, |e| e.1), deed_end.map_or(f64::INFINITY, |d| d + T::FUND_EXTENSION_M));
        let v = town.read(s, |lp, _, _| appraise::conveyed_value(s, lp, &rec, false, Some(grade)));
        if has_li { listed.push(Due { bbl, rec, hard_m, v, grade, keep: None, cost: 0.0, li: true }); continue; }
        let built = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
        let keep = town.read(s, |lp, recs, lot_for| {
            let lot = lot_for(&rec);
            let exit_px = if built { Some(bidround::forced_sale_price(s, lp, recs, &rec, &bbl, max(1.0, v), lot.as_ref())) } else { None };
            seller::seller_terms_keeping(s, lp, recs, r, &rec, &bbl, v, SaleWhy::Voluntary, Some(grade), lot.as_ref(), Some((hard_m, exit_px)))
        });
        let proceeds = v - super::firmplans::street_sale_cost(v, s) - workout::row_on(s, &id, &bbl).map_or(0.0, |x| x.balance.0) - super::rivaldebt::exit_penalty(s, r, &bbl);
        let cost = (keep.reserve - v) / max(1.0, proceeds);
        kept.push(Due { bbl, rec, hard_m, v, grade, keep: Some(keep), cost, li: false });
    }
    drop(rooms);
    if kept.len() + listed.len() == 0 { return wound; }
    super::firmops::js_sort_by(&mut kept, |a, b| { let d = b.cost - a.cost; if d != 0.0 && !d.is_nan() { d } else if a.bbl < b.bbl { -1.0 } else if a.bbl > b.bbl { 1.0 } else { 0.0 } });
    super::firmops::js_sort_by(&mut listed, |a, b| if a.bbl < b.bbl { -1.0 } else if a.bbl > b.bbl { 1.0 } else { 0.0 });
    let order: Vec<Due> = kept.into_iter().chain(listed).collect();
    let slots = max(1.0, position::staff_of(s, &s.rivals[i]).slots.0);
    let sell = position::exec_sell_m();
    let slack = |k: usize| order[k - 1].hard_m - month - (sell + T::DEAL_WORK_M * (((k - 1) as f64) / slots).floor());
    let called = exiting(&s.rivals[i]);
    if order.len() >= 4 && slack(4) <= 0.0 && month < order[3].hard_m {
        let take: Vec<&Due> = order.iter().filter(|d| s.talks.as_ref().and_then(|t| t.get(&d.bbl)).is_none()).collect();
        let hard_m = take.iter().fold(f64::INFINITY, |a, d| min(a, d.hard_m));
        let bbls: Vec<String> = take.iter().map(|d| d.bbl.clone()).collect();
        if list_wind_down_package(s, p, &m, i, &bbls, max(hard_m, month + sell), called) {
            s.listings.retain(|l| !(l.sellerId.as_deref() == Some(id.as_str()) && bbls.contains(&l.bbl)));
            return wound;
        }
    }
    let held_since = |s: &GameState, bbl: &str| s.rivals[i].heldSince.as_ref().and_then(|h| h.get(bbl)).map_or(s.rivals[i].bornM.0, |v| v.0);
    let held_y = |s: &GameState, bbl: &str| crate::jsnum::round((month - held_since(s, bbl)) / 12.0);
    for (k, d) in order.iter().enumerate() {
        let expires_m = max(d.hard_m, month + sell);
        if slack(k + 1) > 0.0 {
            if let Some(keep) = &d.keep {
                if !d.li && d.v > 0.0 && keep.reserve <= d.v {
                    s.listings.push(listing(serde_json::json!({ "bbl": d.bbl, "ask": JsNum(keep.ask), "reserve": JsNum(keep.reserve),
                        "listedM": month, "expiresM": JsNum(expires_m), "sellerId": id, "reason": "fund-life" })));
                }
            }
            continue;
        }
        let forced = {
            let town = Town::with_market(s, p, m.clone());
            town.read(s, |lp, recs, lot_for| { let lot = lot_for(&d.rec); seller::seller_terms(s, lp, recs, &s.rivals[i], &d.rec, &d.bbl, d.v, SaleWhy::Forced, Some(d.grade), lot.as_ref()) })
        };
        if d.li {
            if let Some(at) = s.listings.iter().position(|l| l.bbl == d.bbl) {
                let l = &mut s.listings[at];
                let fund_life = l.reason.as_ref().is_some_and(|r| r.as_str() == "fund-life");
                if l.reserve.is_none() || l.reserve.unwrap().0 > forced.reserve || !fund_life {
                    l.reserve = Some(JsNum(forced.reserve));
                    l.ask = JsNum(min(l.ask.0, forced.ask));
                    l.expiresM = JsNum(max(l.expiresM.0, expires_m));
                    l.reason = serde_json::from_value(serde_json::json!("fund-life")).unwrap();
                }
            }
            continue;
        }
        let (name, address) = (s.rivals[i].name.clone(), d.rec.address.clone());
        let mut n = JsMap::new();
        n.set("ask", JsNum(forced.ask));
        n.set("heldM", JsNum(month - held_since(s, &d.bbl)));
        let what = if called { "its investors want their capital back".to_string() } else { format!("its fund's hold period is over after {} years", crate::fmt::number_to_string(held_y(s, &d.bbl))) };
        let ev = Ev { a: Some(WhyEventA::Rival), aid: Some(id.clone()), name: Some(name.clone()), bbl: Some(d.bbl.clone()), n: Some(n),
            ..Ev::new("market.list", format!("{name} must sell {address}: {what}")) };
        let why_id = why(s, ev, &[]);
        s.listings.push(listing(serde_json::json!({ "bbl": d.bbl, "ask": JsNum(forced.ask), "reserve": JsNum(forced.reserve), "whyId": JsNum(why_id),
            "listedM": month, "expiresM": JsNum(expires_m), "sellerId": id, "reason": "fund-life" })));
        let near = { let town = Town::with_market(s, p, m.clone()); stake_in(s, &town, &d.rec, Some(&id)) };
        if near {
            let tail = if called { "Its investors want their capital back.".to_string() } else {
                format!("Its fund's hold period is over after {} years{}.", crate::fmt::number_to_string(held_y(s, &d.bbl)), if super::brokercalls::cycle_down(&s.econ) > 0.5 { ", and the market is weak" } else { "" })
            };
            s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Deal, text: format!("{name} has put {address} on the market. {tail}"), bbl: None, why: None, lease: None });
        }
    }
    wound
}

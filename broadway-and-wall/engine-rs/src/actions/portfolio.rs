//! Your book taken to market whole (portfolio.ts): listed (listPortfolio), withdrawn (delistPortfolio), repriced
//! (repricePortfolio), a bid answered with a number of your own (counterPortfolio), and the schedule every deed in a
//! bundle settles at (portfolioSettlement), which the card, the desk and the close all read. Each as the
//! TypeScript action does it, its operations in the same order.
use serde_json::Value;
use crate::fmt::to_fixed;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::month::credit::owned_holding_value;
use crate::month::facility::FACILITY_MIN_ASSETS;
use crate::month::lots::{self, TownSnap};
use crate::month::portfolio::{live_deeds, on_fund_book, portfolio_quote_depth};
use crate::month::sale::{partner_share, sale_proceeds_to_seller, Proceeds};
use crate::month::streetmonth::DeskViews;
use super::{arg, num, Outcome};

type P = JsMap<ParcelRecord>;
/// What an action says when it is done (TypeScript's `msg`).
fn said(m: impl Into<String>) -> Outcome { Outcome { msg: Some(m.into()), ..Default::default() } }
fn money(x: f64) -> String { crate::month::demand::money(x) }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
/// market.ts rrange on its default stream (econ).
fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * crate::month::nation::draw(s, "econ") }

/// portfolio.ts mixesVehicles: a bundle with deeds on both the fund's book and the sponsor's.
pub fn mixes_vehicles(s: &GameState, bbls: &[String]) -> bool {
    let fund = bbls.iter().filter(|b| on_fund_book(s, b)).count();
    fund > 0 && fund < bbls.len()
}

/// WHAT YOU DO WITH A BUILDING THAT IS FOR SALE TAKES IT OFF THE MARKET BY ITSELF (owner, 2026-12-29). Asked once the action has
/// gone through, so one that is refused leaves the listing and its bids as they were. Only a signed contract stops one
/// (month/sales.rs under_contract). An offer you never asked for is turned down by it.
pub fn off_market(s: &mut GameState, action: &str, args: &[Value]) {
    // (a building handed back, or under a crane, is no longer a package's to sell)
    if matches!(action, "deedInLieu" | "clearAndBuild" | "clearAndConvert") && s.portfolioSale.is_some() { return lots::with_parcels(|p| crate::month::portfolio::drop_gone(s, p)); }
    let bbls: Vec<String> = match action {
        "startDevelopment" | "startAdaptiveReuse" | "startRenovation" | "demolish" | "proposeBuildToSuit" | "offerGroundLease" | "sellLandLeaseBack" => vec![super::text(args, 0)],
        "assembleLots" => arg(args, 0).as_array().map_or(Vec::new(), |a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()),
        _ => return,
    };
    // (a site offered to a tenant is the same site to a buyer: put back up, it goes on from there. Any other is a new thing to buy)
    let same = matches!(action, "proposeBuildToSuit" | "offerGroundLease");
    lots::with_parcels(|p| for bbl in &bbls {
        let m = s.month;
        let Some(h) = s.holdings.get_mut(bbl) else { continue };
        if let Some(sale) = h.sale.clone() {
            crate::month::sales::pull(h, m);
            if !same { h.pulled = None; }
            let bids = sale.bids.iter().flatten().filter(|b| b.dropped != Some(true)).count();
            let address = p.get(bbl).map_or(bbl.as_str(), |r| r.address.as_str());
            news(s, NewsItemKind::Info, if sale.unsolicited == Some(true) { format!("Offer turned down · {address}.") }
                else { format!("Off the market · {address}{}.", match (bids, &sale.offer) { (0, None) => String::new(), (0, Some(_)) => " · its offer is lost".into(), (1, _) => " · its bid is lost".into(), (n, _) => format!(" · its {n} bids are lost") }) });
        }
        leave_packages(s, p, bbl);
    });
}
/// A bid on several of your buildings that you never asked for, turned down by what you did with one of them. Nothing else is owed:
/// the firm rings a player once (month/portfolio.rs rangPlayerM), so it brings no fresh bid sooner.
fn turn_down(s: &mut GameState) {
    if let Some(ps) = s.portfolioSale.take_if(|ps| ps.unsolicited == Some(true)) {
        news(s, NewsItemKind::Info, format!("You turned down {} for {} buildings.", ps.bids.first().map_or("the bid".to_string(), |b| format!("{} from {}", money(b.price.0), b.name)), ps.bbls.len()));
    }
}
/// A building out of the package it was for sale in: the rest are asked at their share of the price, and the bids, made for
/// all of them, are gone. With fewer than two left there is no package, nor one that a buyer asked for as it was.
pub fn leave_packages(s: &mut GameState, p: &P, bbl: &str) {
    let gone = |s: &mut GameState, left: usize| {
        let address = p.get(bbl).map_or(bbl, |r| r.address.as_str());
        news(s, NewsItemKind::Info, if left > 1 { format!("{address} left the package for sale. {left} buildings remain. Bids on the package are lost.") } else { format!("{address} left the package for sale. The package is withdrawn.") });
    };
    if s.portfolioSale.as_ref().is_some_and(|ps| ps.bbls.iter().any(|b| b == bbl)) { turn_down(s); }
    if let Some(mut ps) = s.portfolioSale.take_if(|ps| ps.bbls.iter().any(|b| b == bbl)) {
        ps.bbls.retain(|b| b != bbl);
        let left = ps.bbls.len();
        if left > 1 {
            let sum = crate::month::portfolio::portfolio_quote(s, p, &ps.bbls).0;
            let share = min(1.0, sum / max(1.0, ps.sumOfParts.0));
            ps.ask = JsNum(round(ps.ask.0 * share));
            ps.sumOfParts = JsNum(sum);
            ps.bids.clear();
            (ps.round, ps.declined, ps.passed) = (None, None, None);
            // (your broker's limits were for all of them too: each at its share, as the price is)
            if let Some(i) = ps.instructions.as_mut() { for v in [&mut i.acceptAtOrAbove, &mut i.declineBelow].into_iter().flatten() { v.0 = round(v.0 * share); } }
            s.portfolioSale = Some(ps);
        }
        gone(s, left);
    }
    if s.holdings.get(bbl).is_some_and(|h| h.inPackage == Some(true)) {
        let Some(id) = s.portfolios.iter().flatten().find(|x| x.player == Some(true) && x.bbls.iter().any(|b| b == bbl)).map(|x| x.id.clone()) else { return };
        withdraw_portfolio(s, &id);
        gone(s, 0);
    }
}
/// Why these buildings cannot be listed as a package on what each of them already is, or None.
fn deed_bar(s: &GameState, p: &P, bbls: &[String]) -> Option<String> {
    let address = |b: &str| p.get(b).map_or_else(|| b.to_string(), |r| r.address.clone());
    if let Some(b) = bbls.iter().find(|b| s.merged.as_ref().is_some_and(|m| m.get(b).is_some())) {
        return Some(format!("{} is part of a larger site. List the whole site.", address(b)));
    }
    bbls.iter().find_map(|b| crate::month::sales::under_contract(s, b).map(|why| format!("{}: {why} Leave it out.", address(b))))
}

/// One deed inside a bundle (portfolio.ts PortfolioLeg): its mark, its share of the price, and how it settles.
pub struct Leg { pub bbl: String, pub mark: f64, pub price: f64, pub p: Proceeds }
/// portfolio.ts PortfolioSettlement (the sums the readers here use). `facility_due` is the balance left on a pool of too few
/// buildings with the charge for paying it early, `facility_pen` that charge alone.
pub struct Settlement { pub legs: Vec<Leg>, pub total_mark: f64, pub release: f64, pub tax: f64, pub facility_due: f64, pub facility_pen: f64 }

/// A deed as the package's brokerage reads it (sale.rs sale_fee_rate goes by the deed's own listing, which a package takes down).
/// Listed marketed it pays what one marketed building does, off market what one quiet building does. With no mode, the quiet rate: a
/// bid you never asked for, and a package listed before packages said how they were sold, which keeps the rate it was listed at.
fn by_mode(h: &Holding, mode: Option<HoldingSaleMode>) -> Holding {
    let sale = mode.filter(|m| *m == HoldingSaleMode::Marketed).map(|m| HoldingSale { mode: Some(m), unsolicited: None, ..crate::month::sales::new_sale(0.0, 0.0) });
    Holding { sale, ..h.clone() }
}

/// portfolio.ts portfolioSettlement: the bundle price allocated over the live deeds by their marks, each deed settled
/// at its share (saleProceedsToSeller), the facility walked in the close's order on a copy of it, and what is left of
/// the pool repaid where it falls through its floor. A pure read: the state's facility is as it was handed. `mode`: how the
/// package is sold, which is what its brokerage turns on (by_mode).
pub fn portfolio_settlement(s: &mut GameState, p: &P, bbls: &[String], price: f64, mode: Option<HoldingSaleMode>) -> Settlement {
    let live = live_deeds(s, bbls);
    let mut snap = TownSnap::new(s, p);
    let mut dv = DeskViews::new(p);
    let marks: Vec<f64> = live.iter().map(|b| {
        let h = s.holdings.get(b).cloned().unwrap();
        owned_holding_value(s, &mut dv, p, &mut snap, &h)
    }).collect();
    let total_mark = marks.iter().fold(0.0, |a, v| a + v);
    // the walk's copy of the pool, in place of the state's while each leg is read, the state's put back after
    let own = s.facility.clone();
    let mut work = own.clone();
    let mut legs = Vec::new();
    for (i, bbl) in live.iter().enumerate() {
        let h = s.holdings.get(bbl).cloned().unwrap();
        let alloc = if total_mark > 0.0 { round(price * (marks[i] / total_mark)) } else { 0.0 };
        s.facility = work.clone();
        let pr = sale_proceeds_to_seller(s, &mut dv, p, &mut snap, &by_mode(&h, mode), alloc);
        if let Some(f) = work.as_mut().filter(|f| f.bbls.iter().any(|b| b == bbl)) {
            let late = min(pr.release, crate::month::facility::behind(f));
            crate::month::facility::pay_behind(f, late);
            f.balance = JsNum(max(0.0, f.balance.0 - (pr.release - late)));
            f.bbls.retain(|b| b != bbl);
            if f.balance.0 <= 0.0 { work = None; }
        }
        legs.push(Leg { bbl: bbl.clone(), mark: marks[i], price: alloc, p: pr });
    }
    s.facility = own;
    let (facility_bal, facility_pen) = match &work { Some(f) if f.balance.0 > 0.0 && f.bbls.len() < FACILITY_MIN_ASSETS => crate::month::facility::pool_due(f, s.month.0, &s.econ), _ => (0.0, 0.0) };
    let sum = |f: &dyn Fn(&Leg) -> f64| legs.iter().fold(0.0, |a, l| a + f(l));
    let release = sum(&|l| l.p.release);
    let tax = sum(&|l| l.p.tax);
    Settlement { legs, total_mark, release, tax, facility_due: facility_bal + facility_pen, facility_pen }
}

/// portfolio.ts listPortfolio(s, parcels, bbls, ask), shown to every buyer or off market to one at a time (`quiet`), with your
/// broker's limits where you give any.
fn list_portfolio(s: &mut GameState, p: &P, bbls: &[String], ask: f64, quiet: bool, ins: &Value) -> Outcome {
    let mode = Some(if quiet { HoldingSaleMode::Quiet } else { HoldingSaleMode::Marketed });
    let instructions = match super::sell::read_instructions(ins) { Ok(x) => x, Err(e) => return Outcome::err(e) };
    if let Some(why) = signed_bar(s) { return Outcome::err(why); }
    if s.portfolioSale.as_ref().is_some_and(|ps| ps.unsolicited != Some(true)) { return Outcome::err("You already have a package for sale. One at a time."); }
    let mut clean: Vec<String> = Vec::new();
    for b in bbls { if !clean.contains(b) { clean.push(b.clone()); } }
    clean.retain(|b| s.holdings.get(b).is_some());
    if mixes_vehicles(s, &clean) {
        return Outcome::err("Fund buildings and your own cannot sell in one package: conflict with the fund's investors. Sell the fund's buildings separately.");
    }
    let address = |b: &str| p.get(b).map_or_else(|| b.to_string(), |r| r.address.clone());
    if let Some(b) = clean.iter().find(|b| partner_share(s, s.holdings.get(b).unwrap()) > 0.0) {
        return Outcome::err(format!("{} has a JV partner with consent rights. Sell it alone or buy the partner out first.", address(b)));
    }
    if clean.len() < 2 { return Outcome::err("A package needs at least two buildings."); }
    if let Some(why) = deed_bar(s, p, &clean) { return Outcome::err(why); }
    if let Some(b) = clean.iter().find(|b| s.workouts.as_ref().is_some_and(|w| w.get(b).is_some())) {
        return Outcome::err(format!("{} has a loan in workout. Settle that first or leave it out.", address(b)));
    }
    if let Some(b) = clean.iter().find(|b| s.developments.get(b).is_some()) {
        return Outcome::err(format!("{} is under construction. Finish it first or leave it out.", address(b)));
    }
    let (sum_parts, indicative, depth) = portfolio_quote_depth(s, p, &clean);
    if ask <= 0.0 { return Outcome::err("Enter a price."); }
    // (a bid you never asked for gives way to a package of your own)
    turn_down(s);
    let m = s.month;
    for b in &clean { if let Some(h) = s.holdings.get_mut(b) { crate::month::sales::pull(h, m); } }
    s.portfolioSale = Some(PortfolioSale { bbls: clean.clone(), ask: JsNum(round(ask)), listedM: s.month, sumOfParts: JsNum(sum_parts), bids: Vec::new(), unsolicited: None, passed: None,
        mode, instructions, round: None, declined: None });
    let eager = min(1.0, indicative / max(1.0, ask));
    let rich_ask = ask > indicative * 1.05;
    let book = portfolio_settlement(s, p, &clean, round(ask), mode);
    let pledged = book.release + book.facility_due;
    let n = clean.len();
    let text = format!("{} · {n} buildings · asking {}, individual appraisals {}: {}. {} {}{}",
        if quiet { "Package offered off market to one buyer at a time" } else { "Package listed" }, money(ask), money(sum_parts),
        if ask >= sum_parts { "at or above appraisal".to_string() } else { format!("{}% under", to_fixed((1.0 - ask / sum_parts) * 100.0, 0)) },
        // (nobody today is not nobody for good: it stands for sale until somebody can, as one building does)
        match depth { 0 => "No firm in the city can buy it whole today.".to_string(), 1 => "1 firm in the city can buy it.".to_string(), n => format!("{n} firms in the city can buy it.") },
        if rich_ask { format!("Ask is over the likely price ({}), so expect few bids. ", money(indicative)) }
        else if eager >= 0.95 { "Ask is at the likely price. ".to_string() } else { String::new() },
        if pledged > 0.0 {
            format!("Pays the portfolio facility {} at closing to release the pledged buildings (allocated balance plus release premium{}). ", money(pledged),
                if book.facility_due > 0.0 { format!(", and the full balance once it holds fewer than {FACILITY_MIN_ASSETS} buildings") } else { String::new() })
        } else { String::new() });
    news(s, NewsItemKind::Info, text.trim_end().to_string());
    said(if rich_ask { "Listed. Ask is over the likely price." } else { "Listed." })
}

/// portfolio.ts repricePortfolio(s, ask).
fn reprice_portfolio(s: &mut GameState, ask: f64) -> Outcome {
    let Some(ps) = s.portfolioSale.as_mut() else { return Outcome::err("You have no package for sale.") };
    if ps.bids.iter().any(|b| b.signedM.is_some()) { return Outcome::err("The package is under contract."); }
    if ps.unsolicited == Some(true) { return Outcome::err("This is an unsolicited bid, so there is no asking price to change. Counter or decline."); }
    if ask <= 0.0 { return Outcome::err("Enter a price."); }
    let old = ps.ask.0;
    ps.ask = JsNum(round(ask));
    // (a cut brings back the firms turned away at the old price, as on one building: sell.rs reprice_listing)
    if ask < old { ps.declined = None; }
    if ask > old * 1.02 {
        for b in std::mem::take(&mut ps.bids) { if let Some(at) = b.refused { crate::month::portfolio::let_go(s, &b, at.0); } }
        news(s, NewsItemKind::Warn, format!("Package asking price raised to {}. Open bids withdrawn.", money(ask)));
    } else {
        news(s, NewsItemKind::Info, format!("Package repriced to {}.", money(ask)));
    }
    said("Repriced.")
}

/// A package you have signed away, in words.
fn signed_bar(s: &GameState) -> Option<String> {
    crate::month::portfolio::signed(s).map(|(b, m)| format!("Your package is under contract to {}, closing {}.", b.name, crate::month::econ::month_label(m)))
}

/// The bid a decision is about: the bidder named, or the best one where nobody is.
fn bid_of(s: &GameState, who: &str) -> Result<(usize, PortfolioSaleBidsItem), String> {
    let bids = s.portfolioSale.as_ref().map(|ps| ps.bids.as_slice()).unwrap_or_default();
    if bids.is_empty() { return Err("No open bid.".into()); }
    if who.is_empty() { return Ok((0, bids[0].clone())); }
    bids.iter().position(|b| b.name == who).map(|i| (i, bids[i].clone())).ok_or_else(|| format!("{who} is no longer bidding for the package."))
}

/// portfolio.ts counterPortfolio(s, price, who): inside the bidder's limit it splits the difference; past it, a no
/// (its bid stands to its date, final) or, a limit's room again past it, a goodbye. Neither is back at the same number (let_go).
fn counter_portfolio(s: &mut GameState, price: f64, who: &str) -> Outcome {
    let (at, best) = match bid_of(s, who) { Ok(x) => x, Err(e) => return Outcome::err(e) };
    if let Some(why) = signed_bar(s) { return Outcome::err(why); }
    if best.countered == Some(true) { return Outcome::err("Already countered. One counter per bid."); }
    if !hears(&best, price) { return Outcome::err("That is their final price. Accept or decline."); }
    match ask_bidder(s, at, price) {
        Heard::Raised(meet) => { news(s, NewsItemKind::Deal, format!("{} raised its package bid to {}, final.", best.name, money(meet))); said("Bid raised.") }
        Heard::Held => { news(s, NewsItemKind::Warn, format!("{} declined {}, holds at {}, final.", best.name, money(price), money(best.price.0))); said("Bid held.") }
        Heard::Walked => { news(s, NewsItemKind::Warn, format!("{} withdrew its package bid after a {} counter.", best.name, money(price))); said("Bidder withdrew.") }
    }
}
/// What a bidder for the package says to your number.
enum Heard { Raised(f64), Held, Walked }
/// Whether a number is enough over a bid to be a counter to it.
fn hears(b: &PortfolioSaleBidsItem, price: f64) -> bool { !(price / max(1.0, b.price.0) <= 1.005) }
/// Your number put to one bidder, and its answer written on the list, which is ranked again. Says nothing.
fn ask_bidder(s: &mut GameState, at: usize, price: f64) -> Heard {
    let best = s.portfolioSale.as_ref().unwrap().bids[at].clone();
    let stretch = price / max(1.0, best.price.0);
    s.portfolioSale.as_mut().unwrap().bids[at].countered = Some(true);
    let limit = best.limit.map_or(1.11, |v| v.0);
    if stretch <= limit {
        let meet = round(best.price.0 + (price - best.price.0) * rrange(s, 0.45, 0.9));
        let bids = &mut s.portfolioSale.as_mut().unwrap().bids;
        bids[at].price = JsNum(meet);
        // a raise can put it ahead of the others: highest first, as each month leaves them
        crate::month::firmops::js_sort_by(bids, |a, b| b.price.0 - a.price.0);
        return Heard::Raised(meet);
    }
    let over = (stretch - limit) / max(0.01, limit - 1.0);
    if over < 1.0 {
        s.portfolioSale.as_mut().unwrap().bids[at].refused = Some(JsNum(round(price)));
        return Heard::Held;
    }
    s.portfolioSale.as_mut().unwrap().bids.retain(|b| b.name != best.name);
    crate::month::portfolio::let_go(s, &best, round(price));
    Heard::Walked
}
/// One number to each of `who`, by name: each answers on its own limit, so nobody's answer turns on whose came first.
fn ask_bidders(s: &mut GameState, who: &[PortfolioSaleBidsItem], price: f64) -> Vec<Heard> {
    who.iter().filter_map(|b| { let at = bid_of(s, &b.name).ok()?.0; Some(ask_bidder(s, at, price)) }).collect()
}
fn plural(n: usize) -> &'static str { if n == 1 { "" } else { "s" } }

/// ONE NUMBER TO EVERY BIDDER FOR THE PACKAGE (sell.rs counter_all, for one building): each that has not had its one counter hears
/// it as counter_portfolio puts it; a bid already at the price is left alone.
fn counter_all(s: &mut GameState, price: f64) -> Outcome {
    if let Some(why) = signed_bar(s) { return Outcome::err(why); }
    let bids = s.portfolioSale.as_ref().map(|ps| ps.bids.clone()).unwrap_or_default();
    if bids.is_empty() { return Outcome::err("There are no bids to counter."); }
    let can: Vec<PortfolioSaleBidsItem> = bids.into_iter().filter(|b| b.countered != Some(true)).collect();
    if can.is_empty() { return Outcome::err("Every bid is best and final."); }
    if !price.is_finite() || price <= 0.0 { return Outcome::err("Enter a valid price."); }
    let px = round(price);
    let to: Vec<PortfolioSaleBidsItem> = can.into_iter().filter(|b| hears(b, px)).collect();
    if to.is_empty() { return Outcome::err("Every bid is already at or near that price. Accept one instead."); }
    let answers = ask_bidders(s, &to, px);
    let count = |f: fn(&Heard) -> bool| answers.iter().filter(|a| f(a)).count();
    let (raised, held, walked) = (count(|a| matches!(a, Heard::Raised(_))), count(|a| matches!(a, Heard::Held)), count(|a| matches!(a, Heard::Walked)));
    let came = [(raised, "raised"), (held, "held"), (walked, "walked")].iter().filter(|x| x.0 > 0).map(|x| format!("{} {}", x.0, x.1)).collect::<Vec<_>>().join(", ");
    let best = s.portfolioSale.as_ref().and_then(|ps| ps.bids.first()).map(|b| format!("High bid {} from {}.", money(b.price.0), b.name.trim_end_matches('.')));
    let kind = if raised > 0 { NewsItemKind::Deal } else if best.is_none() { NewsItemKind::Warn } else { NewsItemKind::Info };
    let head = format!("Countered {} bidder{} at {}", to.len(), plural(to.len()), money(px));
    let tail = format!("{came}. {}", best.unwrap_or_else(|| "No bids left.".into()));
    news(s, kind, format!("{head} · package: {tail}"));
    said(format!("{head}: {tail}"))
}

/// THE LIST CALLED FOR ITS BEST AND FINAL (sell.rs best_and_final, for one building): each bidder is asked once, and goes to just over
/// the most any other would pay, or to the most it would pay itself (negotiation.rs deadline_round). One that would not pay its
/// own bid today is gone. What it says is its last word. Off market there is one buyer, and nobody for it to beat.
fn best_and_final(s: &mut GameState, p: &P) -> Outcome {
    if let Some(why) = signed_bar(s) { return Outcome::err(why); }
    let Some(ps) = s.portfolioSale.clone().filter(|ps| !ps.bids.is_empty()) else { return Outcome::err("No bids to go back to.") };
    if ps.unsolicited == Some(true) || ps.mode == Some(HoldingSaleMode::Quiet) { return Outcome::err("Only one buyer is bidding. Counter its bid instead."); }
    if ps.round.is_some_and(|r| r.0 > 0.0) { return Outcome::err("You already called for best and final once."); }
    if ps.bids.iter().all(|b| b.countered == Some(true)) { return Outcome::err("Every bid is best and final."); }
    let live = live_deeds(s, &ps.bbls);
    let indicative = crate::month::portfolio::portfolio_quote(s, p, &live).1;
    let mut xs: Vec<crate::month::negotiation::Finalist> = ps.bids.iter().map(|b| crate::month::negotiation::Finalist {
        price: b.price.0, walk: crate::month::portfolio::walk_today(s, p, &live, indicative, b), ..Default::default() }).collect();
    let n = xs.len();
    crate::month::negotiation::deadline_round(&mut xs, n);
    let month = s.month.0;
    let (mut lifted, mut walked) = (0, Vec::new());
    let mut bids = Vec::new();
    for (b, x) in ps.bids.into_iter().zip(&xs) {
        if x.dropped { walked.push(b); continue; }
        if x.price > b.price.0 { lifted += 1; }
        bids.push(PortfolioSaleBidsItem { price: JsNum(x.price), expiresM: JsNum(month + 3.0), countered: Some(true), ..b });
    }
    crate::month::firmops::js_sort_by(&mut bids, |a, b| b.price.0 - a.price.0);
    let best = bids.first().map(|b| (b.price.0, b.name.clone()));
    let now = s.portfolioSale.as_mut().unwrap();
    (now.bids, now.round) = (bids, Some(JsNum(1.0)));
    for b in &walked { crate::month::portfolio::turn_away(s, b); }
    news(s, if best.is_some() { NewsItemKind::Deal } else { NewsItemKind::Warn }, format!("Best and final · package: {lifted} raised, {} walked. {}", walked.len(),
        match &best { Some((px, who)) => format!("High bid {} from {}.", money(*px), who.trim_end_matches('.')), None => "All bidders withdrew.".into() }));
    said(match &best { Some((px, who)) => format!("Best and final is in. High bid {} from {}.", money(*px), who.trim_end_matches('.')), None => "All bidders withdrew.".into() })
}

/// The one buyer of a quiet package told no (sales.rs decline_sale_offer, for one building): the next has its turn, and it is back only
/// at the price it turned down, or with more than it bid.
fn decline_portfolio_bid(s: &mut GameState, who: &str) -> Outcome {
    let bid = match bid_of(s, who) { Ok((_, b)) => b, Err(e) => return Outcome::err(e) };
    if let Some(why) = signed_bar(s) { return Outcome::err(why); }
    let ps = s.portfolioSale.as_mut().unwrap();
    if ps.unsolicited == Some(true) { return Outcome::err("This is an unsolicited bid. Decline the whole offer instead."); }
    if ps.mode != Some(HoldingSaleMode::Quiet) { return Outcome::err("The package is on the market. Set a decline price to turn bids away."); }
    ps.bids.retain(|b| b.name != bid.name);
    match bid.refused { Some(at) => crate::month::portfolio::let_go(s, &bid, at.0), None => crate::month::portfolio::turn_away(s, &bid) }
    said("Bid declined. Still for sale.")
}

/// Your broker's limits on the package, changed while it is for sale (sell.rs set_sale_instructions, for one building).
fn set_instructions(s: &mut GameState, ins: &Value) -> Outcome {
    let bar = signed_bar(s);
    let Some(ps) = s.portfolioSale.as_mut() else { return Outcome::err("You have no package for sale.") };
    if let Some(why) = bar { return Outcome::err(why); }
    if ps.unsolicited == Some(true) { return Outcome::err("Unsolicited offer. No listing, so no broker to instruct."); }
    ps.instructions = match super::sell::read_instructions(ins) { Ok(x) => x, Err(e) => return Outcome::err(e) };
    for b in ps.bids.iter_mut() { (b.held, b.heldWhy) = (None, None); }
    Outcome::ok()
}

/// YOUR STANDING ORDER ON BIDS, ON A PACKAGE (sell.rs broker_counters, for one building): your broker puts your asking price to each
/// bidder that has not had its one counter. What comes inside the order's share of asking is news, and the rest stays with your
/// broker (standingorders.rs broker_has_package). One that already meets your accept limit is not put at risk with a counter.
pub(crate) fn broker_counters(s: &mut GameState) {
    use crate::month::standingorders::{broker_has_package, counters_bids, did};
    if !counters_bids(s) || crate::month::portfolio::signed(s).is_some() { return; }
    let Some(ps) = s.portfolioSale.clone().filter(|ps| ps.unsolicited != Some(true)) else { return };
    let (px, take) = (ps.ask.0, ps.instructions.as_ref().and_then(|i| i.acceptAtOrAbove).map_or(f64::INFINITY, |v| v.0));
    let to: Vec<PortfolioSaleBidsItem> = ps.bids.iter().filter(|b| b.countered != Some(true) && hears(b, px) && b.price.0 < take).cloned().collect();
    let answers = ask_bidders(s, &to, px);
    for (b, said) in to.iter().zip(answers) {
        let has = |price: f64| broker_has_package(s, &ps, &PortfolioSaleBidsItem { price: JsNum(price), ..b.clone() });
        match said {
            Heard::Raised(now) if !has(now) => {
                did(s, "bid", None, Some(&b.name), now);
                news(s, NewsItemKind::Deal, format!("Bid raised · package · {} · {} from {}, after your broker's counter.", b.name, money(now), money(b.price.0)));
            }
            Heard::Held if !has(b.price.0) => news(s, NewsItemKind::Info, format!("{} holds at {} for your package, final. Your broker countered at {}.", b.name, money(b.price.0), money(px))),
            Heard::Walked if !has(b.price.0) => news(s, NewsItemKind::Warn, format!("{} walked · package · bid {}, your broker countered at {}.", b.name, money(b.price.0), money(px))),
            _ => {}
        }
    }
}

/// YOUR BROKER ANSWERS THE MONTH'S BIDS ON THE PACKAGE within your limits (month/sales.rs broker_answers and apply_sale_instructions,
/// for one building). Bids under your lower limit go, and none is back with the same number. Once one is at or over your accept
/// limit the bidders are asked for their best and final, and the best is signed as you would sign it. A buyer that cannot
/// close takes its bid with it and the next best is asked. A sale that would leave you short is not signed: the bid waits for you.
pub fn broker_answers(s: &mut GameState, p: &P) {
    let Some(ps) = s.portfolioSale.as_ref().filter(|ps| ps.unsolicited != Some(true) && !ps.bids.is_empty()) else { return };
    let (quiet, ins) = (ps.mode == Some(HoldingSaleMode::Quiet), ps.instructions.clone());
    if crate::month::portfolio::signed(s).is_some() || ins.is_none() && !crate::month::standingorders::counters_bids(s) { return; }
    let (take, floor) = ins.map_or((None, None), |i| (i.acceptAtOrAbove.map(|v| v.0), i.declineBelow.map(|v| v.0)));
    // (what each firm set aside when the month opened is not what it has now: month/sales.rs broker_answers)
    let noted = s.monthReserve.take();
    if let Some(floor) = floor {
        let (gone, kept): (Vec<_>, Vec<_>) = std::mem::take(&mut s.portfolioSale.as_mut().unwrap().bids).into_iter().partition(|b| b.price.0 < floor);
        s.portfolioSale.as_mut().unwrap().bids = kept;
        for b in &gone {
            crate::month::portfolio::turn_away(s, b);
            if quiet { news(s, NewsItemKind::Info, format!("Your broker turned down {} from {} for your package on your standing instruction (decline below {}). Still for sale.", money(b.price.0), b.name, money(floor))); }
        }
    }
    broker_counters(s);
    if let Some(take) = take { broker_signs(s, p, take); }
    s.monthReserve = noted;
}
fn broker_signs(s: &mut GameState, p: &P, take: f64) {
    let bids = |s: &GameState| s.portfolioSale.as_ref().map(|ps| ps.bids.clone()).unwrap_or_default();
    let n = bids(s).len();
    if !bids(s).iter().any(|b| b.price.0 >= take) { return; }
    // (refused where there is nobody left to ask: every bid is then its bidder's last word)
    if n > 1 { best_and_final(s, p); }
    for _ in 0..n {
        let failed = |b: &PortfolioSaleBidsItem| b.firmId.as_ref().and_then(|id| s.bidRecord.as_ref()?.get(id)).map_or(0.0, |r| r.cut.0 + r.gone.0);
        let Some(b) = bids(s).into_iter().filter(|b| b.price.0 >= take).min_by(|a, b| b.price.0.total_cmp(&a.price.0).then(failed(a).total_cmp(&failed(b)))) else { return };
        let Some(why) = sign_portfolio_bid(s, p, &b.name, true).err else {
            news(s, NewsItemKind::Deal, format!("Your broker accepted {} from {} for your package on your standing instruction (accept at {} or more){}.", money(b.price.0), b.name, money(take),
                if n > 1 { format!(", the best of {n} bids") } else { String::new() }));
            return;
        };
        // (a buyer that could not close has gone, and the next best is asked)
        let Ok((at, _)) = bid_of(s, &b.name) else { continue };
        let x = &mut s.portfolioSale.as_mut().unwrap().bids[at];
        let told = x.held == Some(true);
        (x.held, x.heldWhy) = (Some(true), Some(why.clone()));
        if !told { news(s, NewsItemKind::Warn, format!("Bid held · package · {} from {} meets your limit, but {why} Needs your signature.", money(b.price.0), b.name)); }
        return;
    }
}

/// A buyer that cannot close when you say yes takes its bid with it, as one for a single building does (accept_bid, sell.rs): left
/// standing, the same bid could be accepted, and refused, for as long as it ran. A call nobody else is bidding on ends with it.
fn bid_gone(s: &mut GameState, bid: &PortfolioSaleBidsItem, why: String) -> Outcome {
    let Some(ps) = s.portfolioSale.as_mut() else { return Outcome::err(why) };
    ps.bids.retain(|b| b.name != bid.name);
    if ps.bids.is_empty() && ps.unsolicited == Some(true) { s.portfolioSale = None; }
    let why = format!("{why} Its bid is withdrawn.");
    news(s, NewsItemKind::Warn, why.clone());
    Outcome { keep: true, ..Outcome::err(why) }
}

/// You take a bid for the package: the contract is signed today and closes when the buyer is ready, as one building's does
/// (month/sales.rs sign_offer). The other bidders are let go. Your broker (`broker`) does not sign where it would leave you short.
fn sign_portfolio_bid(s: &mut GameState, p: &P, who: &str, broker: bool) -> Outcome {
    if let Some((_, m)) = crate::month::portfolio::signed(s) {
        if s.month.0 >= m { return accept_portfolio_bid(s, p, who); }
        return Outcome::err(format!("The package closes in {}. The buyer cannot close sooner.", crate::month::econ::month_label(m)));
    }
    crate::month::portfolio::stamp_closings(s, p);
    let before = s.clone();
    // (what would stop the closing stops the signing)
    let r = accept_portfolio_bid(s, p, who);
    if r.err.is_some() { return r; }
    let short = broker && (crate::month::sales::vehicle_short_at_close(&before, s) || s.cash.0 < 0.0 && s.cash.0 < before.cash.0);
    *s = before;
    if short { return Outcome::err("after the loan payoffs and tax you would be short of cash."); }
    let Ok((at, bid)) = bid_of(s, who) else { return Outcome::err("No open bid.") };
    let m = s.month.0 + bid.closeM.map_or(crate::month::tables::CONTRACT_CLOSE_M, |v| v.0);
    let ps = s.portfolioSale.as_mut().unwrap();
    let n = ps.bbls.len();
    ps.bids = vec![PortfolioSaleBidsItem { signedM: Some(JsNum(m)), expiresM: JsNum(m), held: None, heldWhy: None, ..ps.bids[at].clone() }];
    news(s, NewsItemKind::Deal, format!("Package under contract · {n} buildings · {} · {}. Closes {}.", bid.name, money(bid.price.0), crate::month::econ::month_label(m)));
    said(format!("Package under contract with {} at {}. Closes {}.", bid.name, money(bid.price.0), crate::month::econ::month_label(m)))
}
/// The month a signed package is due: it closes, or its buyer gets one month more, or the contract ends and the package is
/// back before every buyer.
pub fn close_signed(s: &mut GameState, p: &P) {
    let Some((bid, m)) = crate::month::portfolio::signed(s).map(|(b, m)| (b.clone(), m)) else { return };
    if s.month.0 < m { return; }
    let r = accept_portfolio_bid(s, p, &bid.name);
    let Some(why) = r.err else { return };
    let month = s.month.0;
    let Some(b) = s.portfolioSale.as_mut().and_then(|x| x.bids.iter_mut().find(|b| b.name == bid.name)) else { return };
    if b.held == Some(true) { bid_gone(s, &bid, format!("The package sale to {} is off. {why}", bid.name)); return; }
    (b.held, b.heldWhy, b.signedM, b.expiresM) = (Some(true), Some(why.clone()), Some(JsNum(month + 1.0)), JsNum(month + 1.0));
    news(s, NewsItemKind::Warn, format!("Package closing failed: {why} The buyer waits until {}.", crate::month::econ::month_label(month + 1.0)));
}
/// portfolio.ts acceptPortfolioBid(s, parcels, who): the bid named closes (the best, where none is). Every deed settles on its own leg of
/// the one price (portfolioSettlement): its payoffs, its fees, its deposits, its exit and its comp; the pool repaid
/// where it falls through its floor; the sponsor's gain into a 1031 (the fund's taxed at the close); and the deeds
/// land in the buyer's book on its equity and acquisition mortgages written deed by deed (rivalDebt.financePackage).
fn accept_portfolio_bid(s: &mut GameState, p: &P, who: &str) -> Outcome {
    let bid = match bid_of(s, who) { Ok((_, b)) => b, Err(e) => return Outcome::err(e) };
    let ps = s.portfolioSale.clone().unwrap();
    if s.month.0 > bid.expiresM.0 { return Outcome::err("That bid has expired."); }
    let firm0 = match &bid.firmId {
        Some(id) => s.rivals.iter().position(|r| &r.id == id),
        None => s.rivals.iter().position(|r| r.failedM.is_none() && r.name == bid.name),
    };
    let Some(wi) = firm0.filter(|&i| s.rivals[i].failedM.is_none()) else {
        return bid_gone(s, &bid, format!("{} is out of business and cannot close.", bid.name));
    };
    let live0 = live_deeds(s, &ps.bbls);
    if !crate::month::room::package_room(s, &s.rivals[wi], live0.len() as f64) {
        return bid_gone(s, &bid, format!("{} has taken on other deals since it bid and has no capacity for this package.", bid.name));
    }
    if !crate::month::portfolio::package_can_close(s, p, wi, &live0, bid.price.0, false) {
        return bid_gone(s, &bid, format!("{} can no longer close at {}.", bid.name, money(bid.price.0)));
    }
    let keep = s.clone();
    let price = bid.price.0;
    let live = live_deeds(s, &ps.bbls);
    let book = portfolio_settlement(s, p, &live, price, ps.mode);
    // what the winner underwrites, read before the deeds leave your book
    let (fin_debt, fin_equity) = {
        let sn = std::cell::RefCell::new(TownSnap::new(s, p));
        let st: &GameState = s;
        let rs = |b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b);
        crate::month::portfolio::package_finance(st, &rs, &st.rivals[wi], &live, price, false)
    };
    let marks: Vec<(String, f64, f64, Option<&'static str>, crate::month::quote::Reading<'static>)> = {
        let mut snap = TownSnap::new(s, p);
        let mut dv = DeskViews::new(p);
        let mut out = Vec::new();
        for b in &live {
            let rec = lots::resolve_rec(p, s, &mut snap, b);
            let h = s.holdings.get(b).cloned();
            let v = match &h { Some(h) => max(1.0, owned_holding_value(s, &mut dv, p, &mut snap, h)), None => 1.0 };
            let noi = rec.as_ref().map_or(0.0, |r| max(0.0, crate::month::room::in_place_noi(s, r, b, v)));
            out.push((b.clone(), v, noi, rec.as_ref().map(|r| r.class.as_str()), rec.as_ref().map_or_else(Default::default, |r| crate::month::balloon::read_bought(s, r))));
        }
        out
    };
    if book.total_mark <= 0.0 { *s = keep; return Outcome::err("No buildings left in that package."); }
    if mixes_vehicles(s, &live) {
        *s = keep;
        return Outcome::err("This package now mixes fund buildings and your own: conflict with the fund's investors. Withdraw it and sell each building separately.");
    }
    let into_fund = !live.is_empty() && on_fund_book(s, &live[0]);
    // (a package sold at a loss has no gain to put off: its buildings are taxed as sold, and January nets them)
    let exchange = !into_fund && book.legs.iter().map(|l| l.p.gain).sum::<f64>() > 0.0;
    let taxed: f64 = book.legs.iter().map(|l| l.p.tax).sum();
    let lost: f64 = book.legs.iter().map(|l| max(0.0, -l.p.gain)).sum();
    let (mut cash_to_you, mut tax_total, mut gain_total, mut to_fund, mut co_fund) = (0.0, 0.0, 0.0, 0.0, 0.0);
    if into_fund && s.fund.as_ref().and_then(|f| f.val()).is_some() {
        let net = book.legs.iter().fold(0.0, |a, l| a + l.p.to_seller);
        if net >= 0.0 { crate::month::fund::move_fund_cash(s.fund.as_mut().unwrap().val_mut().unwrap(), net, "sale"); }
        else { crate::month::signing::vehicle_pay(s, -net, "sale"); }
    }
    let seller = crate::month::privatecredit::firm_short(s);
    for leg in &book.legs {
        let bbl = leg.bbl.as_str();
        let h = s.holdings.get(bbl).cloned().unwrap();
        let rec = { let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl).unwrap() };
        if into_fund { to_fund += leg.p.to_seller; } else { cash_to_you += leg.p.to_seller; }
        if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) { crate::month::refi::let_go(s, bbl, leg.p.release); }
        gain_total += leg.p.gain;
        // (losses closing into an exchange wait with the gains: 26 USC 1031(c))
        if !(exchange && taxed > 0.0) { let g = crate::month::sale::sponsors_gain(s, &by_mode(&h, ps.mode), leg.price); crate::month::sale::note_sale_tax(s, g, leg.p.tax); }
        tax_total += leg.p.tax;
        let before = s.cash.0;
        crate::month::fund::log_books_deed(s, "sold", leg.p.to_seller + leg.p.kick + leg.p.break_fee, bbl, into_fund);
        if leg.p.kick + leg.p.break_fee > 0.0 { crate::month::fund::log_books_deed(s, "debtSvc", leg.p.kick + leg.p.break_fee, bbl, into_fund); }
        // (your fund's part of a building you own together went to it from your cash)
        co_fund += before - s.cash.0;
        {
            let mut ex = Exit { bbl: bbl.into(), address: rec.address.clone(), boughtM: h.boughtM, soldM: s.month, price: JsNum(leg.price), basis: h.costBasis,
                gain: JsNum(leg.p.gain), forced: None, equityIn: None, equityOut: None, irr: None, planIrr: None, takenBy: None, takenCash: None, resold: None };
            let mut snap = TownSnap::new(s, p);
            let mut dv = DeskViews::new(p);
            crate::month::deedexit::settle_deed_payables_at_exit(s, &mut dv, p, &mut snap, bbl);
            crate::month::deedexit::close_deed_ledger(s, &mut ex);
            s.exits.push(ex);
        }
        // the tape reads the deed as yours still (rawMarketAppraisal: ownedValueParts), as playernotes.rs does
        let own_mv = if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 {
            let mut dv = DeskViews::new(p);
            Some(crate::month::credit::owned_value(s, &mut dv, &rec, &h))
        } else { None };
        crate::month::comps::record_comp_own(s, &rec, leg.price, &bid.name, &seller, false, Some(h.condition.as_str()), false, None, own_mv);
        if s.groundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) { crate::month::groundlease::transfer_off_book(s, bbl); }
        { let d = s.holdings.get(bbl).map_or(0.0, crate::month::deedexit::deposits_on); crate::month::signing::move_deposit(s, bbl, -d); }
        let kids: Vec<String> = s.merged.as_ref().map_or(Vec::new(), |m| m.0.iter().filter(|(_, par)| par.as_str() == bbl).map(|(c, _)| c.clone()).collect());
        for child in kids {
            let Some(hc) = s.holdings.get(&child).cloned() else { continue };
            crate::month::signing::move_deposit(s, &child, -crate::month::deedexit::deposits_on(&hc));
            s.holdings.remove(&child);
            if let Some(w) = s.workouts.as_mut() { w.remove(&child); }
        }
        let m = s.month;
        s.lastTradeM.get_or_insert_with(JsMap::new).set(bbl, m);
        crate::month::deedexit::leave_deed_cond(s, bbl);
        s.holdings.remove(bbl);
        if let Some(w) = s.workouts.as_mut() { w.remove(bbl); }
        s.lois.retain(|l| l.bbl != bbl);
    }
    if book.facility_due > 0.0 && s.facility.is_some() {
        cash_to_you -= book.facility_due;
        crate::month::fund::log_books(s, "sold", -(book.facility_due - book.facility_pen));
        if book.facility_pen > 0.0 { crate::month::fund::log_books(s, "debtSvc", book.facility_pen); }
        let lender = s.facility.as_ref().unwrap().lender.clone();
        news(s, NewsItemKind::Warn, format!("{} of package sale proceeds repaid the {} facility in full: fewer than {FACILITY_MIN_ASSETS} buildings pledged at closing.", money(book.facility_due), lender));
        crate::month::facility::cured(s);
        s.facility = None;
    }
    while s.exits.len() > 200 { s.exits.remove(0); }
    s.cash = JsNum(s.cash.0 + cash_to_you);
    if exchange && tax_total > 0.0 {
        crate::month::sale::open_exchange_net(s, tax_total, gain_total, lost, price, &format!("the {}-building package", live.len()), &live);
    } else if tax_total > 0.0 {
        s.cash = JsNum(s.cash.0 - tax_total);
        s.taxesPaid = JsNum(s.taxesPaid.0 + tax_total);
        crate::month::fund::log_books(s, "taxes", tax_total);
    }
    {
        let closing = round(crate::month::closingcost::package(s, price, live.len()));
        s.rivals[wi].cash = JsNum(s.rivals[wi].cash.0 - (fin_equity + closing));
        crate::month::cityjobs::note_deployed(&mut s.rivals[wi], fin_equity + closing);
        let items: Vec<(&str, f64, f64, Option<&str>, crate::month::quote::Reading)> = marks.iter().map(|x| (x.0.as_str(), x.1, x.2, x.3, x.4)).collect();
        crate::month::package::finance_package(s, wi, fin_debt, &items);
        let w = &mut s.rivals[wi];
        w.aum = Some(JsNum(round(w.aum.map_or(0.0, |v| v.0) + price)));
        let month = s.month.0;
        let all: f64 = marks.iter().map(|x| x.1).sum();
        for b in &live {
            let w = &mut s.rivals[wi];
            // (each deed's part of the price, by what each is worth)
            let part = marks.iter().find(|x| x.0 == *b).map_or(0.0, |x| x.1) / crate::jsnum::max(1.0, all);
            crate::month::seller::add_cost(w, b, (price + closing) * part, true);
            if !w.bbls.contains(b) { w.bbls.push(b.clone()); }
            w.heldSince.get_or_insert_with(JsMap::new).set(b, JsNum(month));
            crate::month::transfer::note_deal(w, b, month);
        }
        crate::month::portfolios::note_package(s, wi, &live, month);
        let id = s.rivals[wi].id.clone();
        crate::month::firmops::log_firm(s, &id, FirmMove::Buy, format!("Bought {} buildings from {} as one package", live.len(), seller), live.first().map(String::as_str), Some(price));
    }
    s.portfolioSale = None;
    let text = format!("Package sold: {} buildings to {} at {}, {}{}", live.len(), bid.name, money(price),
        if into_fund {
            format!("{} to the fund after loan payoffs. {}", money(to_fund), if cash_to_you < 0.0 { format!("{} of your cash went to the facility. ", money(-cash_to_you)) } else { String::new() })
        } else if co_fund >= 1.0 { format!("{} to you and {} to your fund after loan payoffs. ", money(cash_to_you - co_fund), money(co_fund)) }
        else { format!("{} to you after loan payoffs. ", money(cash_to_you)) },
        if exchange && tax_total > 0.0 {
            format!("1031 exchange open: buy {} of property by {} to defer all the tax. Any shortfall is taxed, up to {}.", money(price),
                crate::month::econ::month_label(s.month.0 + crate::month::tables::EXCHANGE_WINDOW_M), money(tax_total))
        } else if tax_total > 0.0 { format!("Tax withheld {}.", money(tax_total)) } else { "No taxable gain.".to_string() });
    news(s, NewsItemKind::Deal, text);
    if let Err(e) = crate::month::credit::settle_short(s, p, keep.cash.0) { *s = keep; return Outcome::err(e); }
    crate::month::sale::sweep_loc_idle_cash(s, true);
    said("Package sold.")
}

/// portfoliosale.ts money (its own: two places for billions, one for millions, whole thousands).
fn book_money(x: f64) -> String { crate::month::takeprivate::money(x) }

/// portfoliosale.ts listStreetPortfolio(s, parcels, bbls, askOverride): your deeds offered to the street as one
/// package (game.portfolios), at the sum of their appraisals unless you name an ask. In place, as TypeScript.
fn list_street_portfolio(s: &mut GameState, p: &P, bbls: &[String], ask_override: Option<f64>) -> Outcome {
    let mut clean: Vec<String> = Vec::new();
    for b in bbls { if !clean.contains(b) { clean.push(b.clone()); } }
    clean.retain(|b| s.holdings.get(b).is_some() && !s.listings.iter().any(|l| &l.bbl == b));
    if clean.len() < 2 { return Outcome::err("A package needs at least two buildings you own that are not already listed."); }
    if let Some(why) = deed_bar(s, p, &clean) { return Outcome::err(why); }
    if s.portfolios.as_ref().is_some_and(|v| v.iter().any(|x| x.player == Some(true))) { return Outcome::err("A package is already listed. One at a time."); }
    let crossed = clean.iter().filter(|b| s.facility.as_ref().is_some_and(|f| f.bbls.contains(b))).count();
    if crossed > 0 { return Outcome::err(format!("{crossed} of these {} pledged to your portfolio facility. Release {} first, or sell them individually.", if crossed == 1 { "is" } else { "are" }, if crossed == 1 { "it" } else { "them" })); }
    let in_workout = clean.iter().filter(|b| s.workouts.as_ref().is_some_and(|w| w.get(b).is_some())).count();
    if in_workout > 0 { return Outcome::err(format!("{in_workout} of these {} in workout. Settle {} first.", if in_workout == 1 { "has a loan" } else { "have loans" }, if in_workout == 1 { "it" } else { "them" })); }
    let gross = crate::month::portfolios::gross_of(s, p, &clean);
    if gross <= 0.0 { return Outcome::err("Those parcels have no appraised value."); }
    let guide = round(gross / 1000.0) * 1000.0;
    let ask = match ask_override { Some(a) if a > 0.0 => round(a / 1000.0) * 1000.0, _ => guide };
    let id = s.nextPortfolioId.map_or(1.0, |v| v.0) + 1.0;
    s.nextPortfolioId = Some(JsNum(id));
    s.portfolios.get_or_insert_with(Vec::new).push(PortfolioListing {
        id: format!("pf{}", crate::fmt::number_to_string(id)), bbls: clean.clone(), reserve: None, ask: JsNum(ask), gross: JsNum(gross),
        listedM: s.month, expiresM: JsNum(s.month.0 + 18.0), cuts: JsNum(0.0), player: Some(true), sellerId: None, sellerLender: None,
        reo: None, reoBorrower: None, reoBooks: None, reason: "Offered as one package.".into(), talks: None,
    });
    for b in &clean { if let Some(h) = s.holdings.get_mut(b) { h.inPackage = Some(true); } }
    let n = clean.len();
    news(s, NewsItemKind::Deal, format!("Package listed · {n} buildings · {}, appraised {}.", book_money(ask), book_money(gross)));
    said(format!("{n}-building package listed at {}.", book_money(ask)))
}

/// portfoliosale.ts withdrawPortfolio(s, id): your package off the street, its deeds out of it.
fn withdraw_portfolio(s: &mut GameState, id: &str) {
    let Some(pf) = s.portfolios.as_ref().and_then(|v| v.iter().find(|x| x.id == id)).cloned() else { return };
    for b in &pf.bbls { if let Some(h) = s.holdings.get_mut(b) { h.inPackage = None; } }
    s.portfolios = Some(s.portfolios.take().unwrap_or_default().into_iter().filter(|x| x.id != id).collect());
}

/// acquire.ts NEVER_INSULTING_SHARE: a counter is never insulting within this share of the asking price.
pub(super) const NEVER_INSULTING_SHARE: f64 = 0.90;

/// portfoliosale.ts buyPortfolio(s, parcels, id, price?): somebody else's book bought whole, all cash (the line
/// counts), each deed conveyed by executePurchase at its share of the price by value, a desk's REO deeds settled
/// with the desk; all of them or none. The package is replacement property for a live 1031.
fn buy_portfolio(s: &mut GameState, p: &P, id: &str, price: Option<f64>) -> Outcome {
    let Some(pf) = s.portfolios.as_ref().and_then(|v| v.iter().find(|x| x.id == id)).cloned() else { return Outcome::err("That package is no longer available.") };
    if pf.player == Some(true) { return Outcome::err("That package is no longer available."); }
    let struck = round(price.unwrap_or(pf.ask.0));
    if struck <= 0.0 { return Outcome::err("Enter a price."); }
    let closing = round(crate::month::closingcost::package(s, struck, pf.bbls.len()));
    let purse = { let mut snap = TownSnap::new(s, p); let mut dv = DeskViews::new(p); crate::month::credit::fundable_now(s, &mut dv, p, &mut snap, true) };
    if purse < struck + closing {
        return Outcome::err(format!("You are {} short, including your line of credit. Packages sell for cash only.", book_money(struck + closing - purse)));
    }
    let seller_name = pf.sellerId.as_ref().and_then(|sid| s.rivals.iter().find(|r| &r.id == sid)).map(|r| r.name.clone())
        .or_else(|| pf.sellerLender.clone()).unwrap_or_else(|| "a receiver".into());
    let vals = crate::month::portfolios::split_values(s, p, &pf.bbls);
    let tot = { let t = vals.iter().fold(0.0, |a, x| a + x.1); if t != 0.0 && !t.is_nan() { t } else { 1.0 } };
    let mut cur = s.clone();
    let mut conveyed: Vec<(String, f64)> = Vec::new();
    let receiver_for = if pf.reo == Some(true) { pf.sellerLender.clone() } else { None };
    for (b, v) in &vals {
        let share = max(1000.0, round(struck * (v / tot)));
        let o = super::purchase::Opts { entity: false, no_exchange: true, receiver_for: receiver_for.clone(), unfunded: false };
        if let Err(e) = super::purchase::execute_purchase(&mut cur, p, b, share, "cash", true, 1.0, &o) {
            return Outcome::err(format!("Not every deed could transfer ({e}). Nothing was bought."));
        }
        if let (Some(bk), Some(lender)) = (pf.reoBooks.as_ref().and_then(|m| m.get(b)).cloned(), pf.sellerLender.as_deref()) {
            crate::month::portfolios::settle_reo_sale(&mut cur, b, Some(lender), Some(bk.reoBook.0), bk.reoLoss.map(|v| v.0), bk.reoShare.map(|v| v.0), share);
            crate::month::portfolios::settle_reo_surplus(&mut cur, b, bk.reoSurplus.as_ref(), share);
        }
        conveyed.push((b.clone(), share));
    }
    if conveyed.is_empty() { return Outcome::err("Nothing in that package could be transferred."); }
    let n = conveyed.len();
    let deeds: Vec<(String, f64)> = conveyed.iter().filter(|(b, _)| cur.holdings.get(b).is_some_and(|h| h.fundOwned != Some(true))).cloned().collect();
    if !deeds.is_empty() { crate::month::sale::apply_exchange_replacement(&mut cur, &deeds, &format!("the {n}-building package")); }
    if let Some(v) = cur.portfolios.as_mut() { v.retain(|x| x.id != id); }
    let text = format!("Package bought · {n} buildings from {seller_name} · {}, appraised {} ({}% discount).", book_money(struck), book_money(pf.gross.0),
        to_fixed((1.0 - struck / max(1.0, pf.gross.0)) * 100.0, 0));
    news(&mut cur, NewsItemKind::Deal, text);
    *s = cur;
    said(format!("{n} buildings bought for {}.", book_money(struck)))
}

/// portfoliosale.ts bookReservation: what a receiver takes for the book (88% of ask for a desk's, 92% a fund's).
fn book_reservation(pf: &PortfolioListing) -> f64 {
    let haircut = if pf.reo == Some(true) || pf.sellerLender.is_some() { 0.88 } else { 0.92 };
    round(pf.ask.0 * haircut)
}

/// portfoliosale.ts offerStreetBook(s, parcels, id, price): at or over the ask they take the ask; at or over the
/// reservation, your number; inside the talking range they come back once; too low, they wait for the next cut.
fn offer_street_book(s: &mut GameState, p: &P, id: &str, price: f64) -> Outcome {
    let Some(pf) = s.portfolios.as_ref().and_then(|v| v.iter().find(|x| x.id == id)).cloned() else { return Outcome::err("That package is no longer available.") };
    if pf.player == Some(true) { return Outcome::err("That package is no longer available."); }
    let px = round(price);
    if px <= 0.0 { return Outcome::err("Enter a price."); }
    let reservation = book_reservation(&pf);
    let ask = pf.ask.0;
    if px >= ask { return buy_portfolio(s, p, id, Some(ask)); }
    if px >= reservation { return buy_portfolio(s, p, id, Some(px)); }
    if let Some(tk) = &pf.talks { if tk.r#final == Some(true) && px < tk.theirPrice.0 { return Outcome::err(format!("Their final price is {}.", book_money(tk.theirPrice.0))); } }
    let insult = min(round(reservation * 0.82), round(ask * NEVER_INSULTING_SHARE));
    if px < insult { return Outcome::err("Offer too low. Seller will wait for the next quarterly price cut."); }
    let prev = pf.talks.as_ref().map_or(ask, |tk| tk.theirPrice.0);
    let theirs = max(reservation, round((prev + px) / 2.0));
    let fin = pf.talks.is_some();
    let m = s.month;
    let Some(live) = s.portfolios.as_mut().and_then(|v| v.iter_mut().find(|x| x.id == id)) else { return Outcome::err("That package is no longer available.") };
    live.talks = Some(PortfolioListingTalks { yourPrice: JsNum(px), theirPrice: JsNum(theirs), openedM: m, r#final: Some(fin) });
    said(if fin { format!("Seller's final price is {}.", book_money(theirs)) } else { format!("Seller countered at {}.", book_money(theirs)) })
}

/// An action TypeScript runs on the state it is handed: done, it keeps the month's noted reserves (Outcome.keep).
fn in_place(o: Outcome) -> Outcome { Outcome { keep: o.err.is_none(), ..o } }

/// The book's actions: Some(outcome) for one of them, None for any other.
/// A number as JSON.stringify writes it (NaN and Infinity read null).
fn jn(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
/// `x ?? 0` on a number JSON null reads NaN for
fn nz(x: f64) -> f64 { if x.is_nan() { 0.0 } else { x } }
fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }

/// portfolio.ts portfolioQuote(s, parcels, bbls), as the desk reads it, run on a copy (the TypeScript is pure).
/// `capAtAsk` is a function there: the screen calls it with the ask it shows, so the arm takes that ask as a second
/// argument and answers `capAtAsk(ask)` in its place (absent when no ask is given).
fn portfolio_quote_json(s: &GameState, p: &P, bbls: &[String], ask: Option<f64>) -> Value {
    let mut w = s.clone();
    let q = crate::month::portfolio::portfolio_quote_full(&mut w, p, bbls);
    let why: Vec<Value> = q.why.iter().map(|(l, x)| serde_json::json!({ "label": l, "pct": jn(*x) })).collect();
    let mut v = serde_json::json!({ "sumOfParts": jn(q.sum), "indicative": jn(q.indicative), "spreadPct": jn(q.spread), "why": why,
        "depth": q.depth, "count": q.rows.len(), "noiYr": jn(if q.rows.is_empty() { 0.0 } else { round(q.noi_at(s, q.indicative)) }) });
    if let Some(k) = ask { v["capAtAsk"] = jn(if q.rows.is_empty() || !(k > 0.0) { 0.0 } else { q.noi_at(s, k) / k * 100.0 }); }
    v
}

/// What your own fund takes of a building you own together as it closes: its part of what is left after the loans, less its part of the brokers'
/// bills and what it still owes you on an advance, which stays with you. The closing's own lines (accept_portfolio_bid), run on `w`, a copy.
fn fund_part(w: &mut GameState, l: &Leg) -> f64 {
    if !(w.holdings.get(&l.bbl).map_or(0.0, |h| crate::month::fund::co_share_on(w, h)) > 0.0) { return 0.0; }
    let (cash, charges) = (w.cash.0, l.p.kick + l.p.break_fee);
    let bills: Vec<f64> = w.leasingPayables.iter().flatten().filter(|x| x.bbl == l.bbl && x.accrued != Some(true)).map(|x| x.amount.0).collect();
    crate::month::fund::log_books_deed(w, "sold", l.p.to_seller + charges, &l.bbl, false);
    if charges > 0.0 { crate::month::fund::log_books_deed(w, "debtSvc", charges, &l.bbl, false); }
    for b in bills { crate::month::fund::log_books_deed(w, "leasing", b, &l.bbl, false); }
    cash - w.cash.0
}
/// portfolio.ts portfolioSettlement(s, parcels, bbls, price), whole (each leg as the desk lists it), on a copy.
fn portfolio_settlement_json(s: &GameState, p: &P, bbls: &[String], price: f64, mode: Option<HoldingSaleMode>) -> Value {
    let mut w = s.clone();
    let st = portfolio_settlement(&mut w, p, bbls, price, mode);
    let to_fund = st.legs.first().is_some_and(|l| on_fund_book(s, &l.bbl));
    // the fund hands its own tenants' deposits over; the brokers' bills on its deeds are yours (Proceeds leaves both out)
    let deposits = |l: &Leg| if to_fund { s.holdings.get(&l.bbl).map_or(0.0, |h| crate::month::sale::deposits_handed(s, h)) } else { l.p.deposits };
    let parts: Vec<f64> = st.legs.iter().map(|l| fund_part(&mut w, l)).collect();
    let co_fund = parts.iter().fold(0.0, |a, x| a + x);
    let mut snap = TownSnap::new(s, p);
    let legs: Vec<Value> = st.legs.iter().zip(&parts).map(|(l, part)| {
        let rec = lots::resolve_rec(p, s, &mut snap, &l.bbl);
        let x = &l.p;
        serde_json::json!({ "bbl": l.bbl, "address": rec.as_ref().map_or_else(|| l.bbl.clone(), |r| r.address.clone()),
            "cls": rec.as_ref().map_or_else(|| Value::from("—"), |r| serde_json::to_value(r.class).unwrap_or(Value::Null)),
            "mark": jn(l.mark), "price": jn(l.price), "net": jn(x.net), "gain": jn(x.gain), "tax": jn(x.tax), "kick": jn(x.kick),
            "breakFee": jn(x.break_fee), "release": jn(x.release), "loanPayoff": jn(x.loan_payoff), "toSeller": jn(x.to_seller),
            "partner": jn(x.partner), "coFund": jn(*part), "investors": jn(x.investors), "forgiven": jn(x.forgiven), "deposits": jn(deposits(l)), "bills": jn(x.bills) })
    }).collect();
    let sum = |f: &dyn Fn(&Proceeds) -> f64| st.legs.iter().fold(0.0, |a, l| a + f(&l.p));
    let (to_seller, investors, bills) = (sum(&|x| x.to_seller), sum(&|x| x.investors), sum(&|x| x.bills));
    let handed = st.legs.iter().fold(0.0, |a, l| a + deposits(l));
    // as a single building's (sale.rs seller_cash_at_close): what is left once everyone the closing pays has been paid.
    // The tax on a fund's gain and what is left of your facility are paid from your own account, not the fund's
    // (nor is it paid at the closing where a 1031 opens: accept_portfolio_bid)
    let tax_now = !to_fund && sum(&|x| x.gain) <= 0.0;
    let net = to_seller - co_fund - investors - handed - bills - if to_fund { 0.0 } else { st.facility_due } - if tax_now { st.tax } else { 0.0 };
    serde_json::json!({ "legs": legs, "totalMark": jn(st.total_mark), "price": jn(price), "loanPayoff": jn(sum(&|x| x.loan_payoff)),
        "kick": jn(sum(&|x| x.kick)), "breakFee": jn(sum(&|x| x.break_fee)), "release": jn(st.release), "tax": jn(st.tax), "toSeller": jn(to_seller),
        "investors": jn(investors), "deposits": jn(handed), "bills": jn(bills), "facilityDue": jn(st.facility_due), "facilityPen": jn(st.facility_pen), "coFund": jn(co_fund), "netToYou": jn(net), "toFund": to_fund })
}

/// portfoliosale.ts streetBookStats(s, parcels, p): what a buyer underwrites opening a street or REO book — each
/// deed's share of the ask by its value, its income (a receiver's book worn at the borrower's occupancy, else
/// inPlace), the book's occupancy and yields, by class.
fn street_book_stats(s: &GameState, p: &P, pf: &PortfolioListing) -> Value {
    let borrower = if let Some(n) = pf.reoBorrower.as_ref().filter(|n| !n.is_empty()) { s.rivals.iter().find(|r| &r.name == n) }
        else if let Some(id) = pf.sellerId.as_ref().filter(|n| !n.is_empty()) { s.rivals.iter().find(|r| &r.id == id) } else { None };
    let receiver_occ = if pf.reo == Some(true) { Some(max(0.15, min(0.95, borrower.and_then(|r| r.occ).map_or(0.4, |v| v.0)))) } else { None };
    let mut snap = TownSnap::new(s, p);
    let vals: Vec<(String, Option<ParcelRecord>, f64)> = crate::month::portfolios::split_values(s, p, &pf.bbls).into_iter()
        .map(|(b, val)| { let rec = lots::resolve_rec(p, s, &mut snap, &b); (b, rec, val) }).collect();
    let tot = vals.iter().fold(0.0, |a, x| a + x.2);
    let tot_v = if tot != 0.0 && !tot.is_nan() { tot } else { 1.0 };
    let ask = pf.ask.0;
    let (mut tot_sf, mut leased_sf, mut noi) = (0.0, 0.0, 0.0);
    let (mut any_disc, mut any_mkt, mut any_recv) = (false, false, false);
    let mut classes: Vec<(String, f64, f64, f64)> = Vec::new();
    let mut assets: Vec<(f64, Value)> = Vec::new();
    for (bbl, rec, val) in &vals {
        let ask_share = max(1000.0, round(ask * (val / tot_v)));
        let Some(rec) = rec else {
            assets.push((*val, serde_json::json!({ "bbl": bbl, "address": bbl, "cls": "?", "sf": 0, "floors": 0, "yearBuilt": 0, "val": 0,
                "askShare": jn(ask_share), "noi": 0, "occ": 0, "land": true, "disclosed": false })));
            continue;
        };
        let land = rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan());
        let (asset_noi, occ, disclosed) = if land { (0.0, 0.0, true) } else if let Some(ro) = receiver_occ {
            let as_is = crate::month::networth::collateral_as_is(rec, &s.econ, ro);
            let cap = crate::month::value::cap_rate_for(rec, &s.econ, "worn", None);
            any_recv = true;
            (if cap > 0.0 { round(as_is * cap / 100.0) } else { 0.0 }, ro, true)
        } else {
            let ip = crate::month::screens::in_place(s, rec, bbl, ask_share);
            let f = |k: &str| ip.get(k).and_then(serde_json::Value::as_f64).unwrap_or(f64::NAN);
            let (n, o, d) = (f("noi"), f("occ"), ip.get("disclosed").and_then(serde_json::Value::as_bool).unwrap_or(false));
            if d { any_disc = true; } else { any_mkt = true; }
            (round(n), o, d)
        };
        let sf = if land { 0.0 } else { rec.bldgArea.0 };
        tot_sf += sf;
        leased_sf += round(sf * occ);
        noi += asset_noi;
        let cls = if land { "land".to_string() } else { rec.class.as_str().to_string() };
        match classes.iter_mut().find(|c| c.0 == cls) {
            Some(c) => { c.1 += 1.0; c.2 += sf; c.3 += asset_noi; }
            None => classes.push((cls.clone(), 1.0, 0.0 + sf, 0.0 + asset_noi)),
        }
        assets.push((*val, serde_json::json!({ "bbl": bbl, "address": rec.address, "cls": cls, "sf": jn(sf), "floors": jn(nz(rec.floors.0)),
            "yearBuilt": jn(nz(rec.yearBuilt.0)), "val": jn(*val), "askShare": jn(ask_share), "noi": jn(asset_noi), "occ": jn(occ), "land": land, "disclosed": disclosed })));
    }
    // assets.sort((a, b) => b.val - a.val): the record-less rows carry val 0 there
    for a in assets.iter_mut() { if a.1["cls"] == "?" { a.0 = 0.0; } }
    crate::month::firmops::js_sort_by(&mut assets, |a, b| b.0 - a.0);
    crate::month::firmops::js_sort_by(&mut classes, |a, b| { let d = b.2 - a.2; if d != 0.0 && !d.is_nan() { d } else { b.1 - a.1 } });
    let basis = if any_recv && !any_disc && !any_mkt { "receiver" } else if any_disc && !any_mkt && !any_recv { "disclosed" }
        else if any_mkt && !any_disc && !any_recv { "market" } else if any_recv || any_disc || any_mkt { "mixed" } else { "market" };
    let gross = pf.gross.0;
    let ratio = |n: f64, d: f64, ok: bool| if ok { jn(n / d) } else { Value::Null };
    serde_json::json!({ "totSf": jn(tot_sf), "leasedSf": jn(leased_sf), "occ": ratio(leased_sf, tot_sf, tot_sf > 0.0), "noi": jn(noi),
        "yieldOnAsk": ratio(noi, ask, ask > 0.0), "yieldOnGross": ratio(noi, gross, gross > 0.0), "askPsf": ratio(ask, tot_sf, tot_sf > 0.0),
        "byClass": classes.iter().map(|c| serde_json::json!({ "cls": c.0, "n": jn(c.1), "sf": jn(c.2), "noi": jn(c.3) })).collect::<Vec<_>>(),
        "assets": assets.into_iter().map(|a| a.1).collect::<Vec<_>>(), "basis": basis })
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    let bbls = |a: &[Value]| -> Vec<String> { arg(a, 0).as_array().map(|v| v.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default() };
    Some(match name {
        "listPortfolio" => { let (b, ask, quiet) = (bbls(a), num(a, 1), arg(a, 2).as_str() == Some("quiet")); lots::with_parcels(|p| list_portfolio(s, p, &b, ask, quiet, arg(a, 3))) }
        // portfolio.ts delistPortfolio(s): the process ended, whatever it was
        "delistPortfolio" => match signed_bar(s) { Some(why) => Outcome::err(why), None => { s.portfolioSale = None; Outcome::ok() } },
        "repricePortfolio" => reprice_portfolio(s, num(a, 0)),
        "counterPortfolio" => counter_portfolio(s, num(a, 0), &super::text(a, 1)),
        "acceptPortfolioBid" => { let who = super::text(a, 0); lots::with_parcels(|p| sign_portfolio_bid(s, p, &who, false)) }
        "declinePortfolioBid" => decline_portfolio_bid(s, &super::text(a, 0)),
        "setPortfolioInstructions" => set_instructions(s, arg(a, 0)),
        "counterAllPortfolio" => counter_all(s, num(a, 0)),
        "portfolioBestAndFinal" => lots::with_parcels(|p| best_and_final(s, p)),
        "listStreetPortfolio" => { let (b, ask) = (bbls(a), arg(a, 1).as_f64()); in_place(lots::with_parcels(|p| list_street_portfolio(s, p, &b, ask))) }
        "buyPortfolio" => { let id = super::text(a, 0); let px = arg(a, 1).as_f64(); lots::with_parcels(|p| buy_portfolio(s, p, &id, px)) }
        "offerStreetBook" => { let (id, px) = (super::text(a, 0), num(a, 1)); lots::with_parcels(|p| offer_street_book(s, p, &id, px)) }
        // portfoliosale.ts acceptStreetBook(s, parcels, id): the receiver's last number taken
        "acceptStreetBook" => {
            let id = super::text(a, 0);
            match s.portfolios.as_ref().and_then(|v| v.iter().find(|x| x.id == id)).and_then(|x| x.talks.as_ref()).map(|tk| tk.theirPrice.0) {
                None => Outcome::err("No open counter."),
                Some(px) => lots::with_parcels(|p| buy_portfolio(s, p, &id, Some(px))),
            }
        }
        "portfolioQuote" => { let (b, k) = (bbls(a), arg(a, 1).as_f64()); ans(lots::with_parcels(|p| portfolio_quote_json(s, p, &b, k))) }
        "portfolioSettlement" => { let (b, px) = (bbls(a), num(a, 1)); let mode = arg(a, 2).as_str().and_then(HoldingSaleMode::from_js).or_else(|| match &s.portfolioSale { Some(ps) => ps.mode, None => Some(HoldingSaleMode::Marketed) }); ans(lots::with_parcels(|p| portfolio_settlement_json(s, p, &b, px, mode))) }
        // the listing passed whole, as the screen holds it (null: not a listing)
        "streetBookStats" => match serde_json::from_value::<PortfolioListing>(arg(a, 0).clone()) {
            Ok(pf) => ans(lots::with_parcels(|p| street_book_stats(s, p, &pf))),
            Err(_) => ans(Value::Null),
        },
        "onFundBook" => ans(Value::Bool(on_fund_book(s, &super::text(a, 0)))),
        "withdrawPortfolio" => { let id = super::text(a, 0); withdraw_portfolio(s, &id); in_place(Outcome::ok()) }
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// A package with three bids, each good for ten per cent more.
    fn three_bids() -> GameState {
        let mut s = crate::creation::open_game(42.0, 100.0, None, None, None).unwrap();
        let bid = |name: &str, price: f64| json!({ "name": name, "price": price, "expiresM": 3, "firmId": name, "limit": 1.10 });
        s.portfolioSale = Some(serde_json::from_value(json!({
            "bbls": ["A", "B"], "ask": 12_000_000, "listedM": 0, "sumOfParts": 12_000_000,
            "bids": [bid("First", 10_000_000.0), bid("Second", 9_900_000.0), bid("Third", 9_000_000.0)]
        })).unwrap());
        s
    }
    fn act(s: &mut GameState, name: &str, args: Value) -> Option<String> { run(name, s, args.as_array().unwrap()).unwrap().err }
    fn bids(s: &GameState) -> Vec<(String, f64, bool)> {
        s.portfolioSale.as_ref().unwrap().bids.iter().map(|b| (b.name.clone(), b.price.0, b.countered == Some(true))).collect()
    }

    #[test]
    fn a_counter_answers_the_bidder_it_names() {
        let mut s = three_bids();
        assert_eq!(act(&mut s, "counterPortfolio", json!([10_890_000, "Second"])), None);
        let b = bids(&s);
        // it came up past the best bid, so it now leads; nobody else moved
        assert!(b[0].0 == "Second" && b[0].1 > 10_000_000.0 && b[0].1 < 10_890_000.0 && b[0].2, "{b:?}");
        assert_eq!(b[1..], [("First".into(), 10_000_000.0, false), ("Third".into(), 9_000_000.0, false)]);
        assert!(act(&mut s, "counterPortfolio", json!([11_500_000, "Second"])).is_some(), "one counter each");
        // far past its limit: that one leaves, the others stay
        assert_eq!(act(&mut s, "counterPortfolio", json!([12_000_000, "Third"])), None);
        assert_eq!(bids(&s).iter().map(|b| b.0.as_str()).collect::<Vec<_>>(), ["Second", "First"]);
        assert!(act(&mut s, "counterPortfolio", json!([10_000_000, "Third"])).is_some());
        assert_eq!(bids(&s).len(), 2);
    }

    #[test]
    fn a_counter_that_names_nobody_answers_the_best_bid() {
        let (mut a, mut b) = (three_bids(), three_bids());
        assert_eq!(act(&mut a, "counterPortfolio", json!([10_500_000])), None);
        assert_eq!(act(&mut b, "counterPortfolio", json!([10_500_000, "First"])), None);
        assert_eq!(bids(&a), bids(&b));
        assert!(bids(&a)[0].1 > 10_000_000.0);
    }
}

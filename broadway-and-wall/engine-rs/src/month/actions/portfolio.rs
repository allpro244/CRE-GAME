//! Your book taken to market whole (portfolio.ts): listed (listPortfolio), withdrawn (delistPortfolio), repriced
//! (repricePortfolio), a bid answered with a number of your own (counterPortfolio), and the schedule every deed in a
//! bundle settles at (portfolioSettlement), which the card, the desk and the close all read. Each as the
//! TypeScript action does it, its operations in the same order.
use serde_json::Value;
use crate::fmt::to_fixed;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::super::credit::owned_holding_value;
use super::super::facility::FACILITY_MIN_ASSETS;
use super::super::lots::{self, TownSnap};
use super::super::portfolio::{on_fund_book, portfolio_quote_depth};
use super::super::sale::{partner_share, sale_proceeds_to_seller, Proceeds};
use super::super::streetmonth::DeskViews;
use super::{arg_num, Answer};

type P = JsMap<ParcelRecord>;
fn money(x: f64) -> String { super::super::demand::money(x) }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
/// market.ts rrange on its default stream (econ).
fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * super::super::nation::draw(s, "econ") }
/// portfolio.ts RUN_M: a process without an indication lapses after this many months.
const RUN_M: f64 = 9.0;

/// portfolio.ts mixesVehicles: a bundle with deeds on both the fund's book and the sponsor's.
pub fn mixes_vehicles(s: &GameState, bbls: &[String]) -> bool {
    let fund = bbls.iter().filter(|b| on_fund_book(s, b)).count();
    fund > 0 && fund < bbls.len()
}

/// One deed inside a bundle (portfolio.ts PortfolioLeg): its mark, its share of the price, and how it settles.
pub struct Leg { pub bbl: String, pub mark: f64, pub price: f64, pub p: Proceeds }
/// portfolio.ts PortfolioSettlement (the sums the readers here use).
pub struct Settlement { pub legs: Vec<Leg>, pub total_mark: f64, pub release: f64, pub tax: f64, pub facility_due: f64 }

/// portfolio.ts portfolioSettlement: the bundle price allocated over the live deeds by their marks, each deed settled
/// at its share (saleProceedsToSeller), the facility walked in the close's order on a copy of it, and what is left of
/// the pool repaid where it falls through its floor. A pure read: the state's facility is as it was handed.
pub fn portfolio_settlement(s: &mut GameState, p: &P, bbls: &[String], price: f64) -> Settlement {
    let live: Vec<String> = bbls.iter().filter(|b| s.holdings.get(b).is_some()).cloned().collect();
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
        let pr = sale_proceeds_to_seller(s, &mut dv, p, &mut snap, &h, alloc);
        if let Some(f) = work.as_mut().filter(|f| f.bbls.iter().any(|b| b == bbl)) {
            f.balance = JsNum(max(0.0, f.balance.0 - pr.release));
            f.bbls.retain(|b| b != bbl);
            if f.balance.0 <= 0.0 { work = None; }
        }
        legs.push(Leg { bbl: bbl.clone(), mark: marks[i], price: alloc, p: pr });
    }
    s.facility = own;
    let facility_due = match &work { Some(f) if f.balance.0 > 0.0 && f.bbls.len() < FACILITY_MIN_ASSETS => f.balance.0, _ => 0.0 };
    let sum = |f: &dyn Fn(&Leg) -> f64| legs.iter().fold(0.0, |a, l| a + f(l));
    let release = sum(&|l| l.p.release);
    let tax = sum(&|l| l.p.tax);
    Settlement { legs, total_mark, release, tax, facility_due }
}

/// portfolio.ts listPortfolio(s, parcels, bbls, ask).
fn list_portfolio(s: &mut GameState, p: &P, bbls: &[String], ask: f64) -> Answer {
    if let Some(ps) = &s.portfolioSale {
        let buyer = ps.bids.first().map(|b| b.name.clone());
        return Answer::err(if ps.unsolicited == Some(true) {
            format!("{} has approached you about {} of your buildings. Answer that or tell them no before you take a book of your own to market — one process at a time.",
                buyer.unwrap_or_else(|| "A buyer".into()), ps.bbls.len())
        } else { "You already have a portfolio in the market. One process at a time.".into() });
    }
    let mut clean: Vec<String> = Vec::new();
    for b in bbls { if !clean.contains(b) { clean.push(b.clone()); } }
    clean.retain(|b| s.holdings.get(b).is_some());
    if mixes_vehicles(s, &clean) {
        return Answer::err("Cannot mix fund and firm buildings in one portfolio (LP conflict). Sell the fund's buildings separately.");
    }
    if clean.iter().any(|b| partner_share(s, s.holdings.get(b).unwrap()) > 0.0) {
        return Answer::err("One building has a JV partner with consent rights. Sell it alone or buy them out first.");
    }
    if clean.len() < 2 { return Answer::err("A portfolio needs at least two buildings."); }
    if clean.iter().any(|b| s.workouts.as_ref().is_some_and(|w| w.get(b).is_some())) {
        return Answer::err("One building is in default workout. Resolve it first.");
    }
    let cranes = clean.iter().filter(|b| s.developments.get(b).is_some()).count();
    if cranes > 0 {
        return Answer::err(format!("{} a crane on site. Deliver it first or exclude it.",
            if cranes == 1 { "One of these has".to_string() } else { format!("{cranes} of these have") }));
    }
    let (sum_parts, indicative, depth) = portfolio_quote_depth(s, p, &clean);
    if ask <= 0.0 { return Answer::err("Name a price."); }
    if depth == 0 {
        return Answer::err(format!("No firm in town can fund a {} portfolio. Sell individually, or wait for a bigger buyer.", money(sum_parts)));
    }
    for b in &clean { if let Some(h) = s.holdings.get_mut(b) { if h.sale.is_some() { h.sale = None; } } }
    s.portfolioSale = Some(PortfolioSale { bbls: clean.clone(), ask: JsNum(round(ask)), listedM: s.month, sumOfParts: JsNum(sum_parts), bids: Vec::new(), unsolicited: None });
    let eager = min(1.0, indicative / max(1.0, ask));
    let rich_ask = ask > indicative * 1.05;
    let book = portfolio_settlement(s, p, &clean, round(ask));
    let pledged = book.release + book.facility_due;
    let n = clean.len();
    let text = format!("Portfolio listed · {n} buildings · ask {} vs {} sum of marks: {}. {depth} firm{} in town can fund it. {}{}Process expires in {} months without an indication.",
        money(ask), money(sum_parts),
        if ask >= sum_parts { "a premium".to_string() } else { format!("{}% under the sum of the parts", to_fixed((1.0 - ask / sum_parts) * 100.0, 0)) },
        if depth == 1 { "" } else { "s" },
        if rich_ask { format!("Above the indicated value ({}); expect thin interest. ", money(indicative)) }
        else if eager >= 0.95 { "Priced at the indication; expect a bid within a quarter. ".to_string() } else { String::new() },
        if pledged > 0.0 {
            format!("{} goes to facility releases at closing (allocated shares at the release premium{}). ", money(pledged),
                if book.facility_due > 0.0 { format!(", plus full repayment once the pool drops below {FACILITY_MIN_ASSETS} assets") } else { String::new() })
        } else { String::new() },
        crate::fmt::number_to_string(RUN_M));
    news(s, NewsItemKind::Info, text);
    Answer::msg(if rich_ask { "In the market — ask is rich against the indication." } else { "In the market." })
}

/// portfolio.ts repricePortfolio(s, ask).
fn reprice_portfolio(s: &mut GameState, ask: f64) -> Answer {
    let Some(ps) = s.portfolioSale.as_mut() else { return Answer::err("Nothing in the market.") };
    if ps.unsolicited == Some(true) { return Answer::err("Unsolicited bid; nothing to reprice. Counter or decline."); }
    if ask <= 0.0 { return Answer::err("Name a price."); }
    let old = ps.ask.0;
    ps.ask = JsNum(round(ask));
    if ask > old * 1.02 {
        ps.bids = Vec::new();
        news(s, NewsItemKind::Warn, format!("Portfolio ask raised to {} mid-process. All indications withdrawn.", money(ask)));
    } else {
        ps.listedM = JsNum(s.month.0 - 1.0);
        news(s, NewsItemKind::Info, format!("Portfolio repriced to {}.", money(ask)));
    }
    Answer::msg("Repriced.")
}

/// portfolio.ts counterPortfolio(s, price): inside the bidder's limit it splits the difference; past it, a no
/// (its bid stands, final) or, a limit's room again past it, a goodbye.
fn counter_portfolio(s: &mut GameState, price: f64) -> Answer {
    let Some(best) = s.portfolioSale.as_ref().and_then(|ps| ps.bids.first()).cloned() else { return Answer::err("Nothing to answer.") };
    if best.countered == Some(true) { return Answer::err("Already countered once."); }
    let stretch = price / max(1.0, best.price.0);
    if stretch <= 1.005 { return Answer::err("That is their final price. Accept or decline."); }
    s.portfolioSale.as_mut().unwrap().bids[0].countered = Some(true);
    let limit = best.limit.map_or(1.11, |v| v.0);
    if stretch <= limit {
        let meet = round(best.price.0 + (price - best.price.0) * rrange(s, 0.45, 0.9));
        s.portfolioSale.as_mut().unwrap().bids[0].price = JsNum(meet);
        news(s, NewsItemKind::Deal, format!("{} raised its portfolio bid to {}. Final.", best.name, money(meet)));
        return Answer::msg("Bid raised.");
    }
    let over = (stretch - limit) / max(0.01, limit - 1.0);
    if over < 1.0 {
        news(s, NewsItemKind::Warn, format!("{} declined {}; holds at {}, final.", best.name, money(price), money(best.price.0)));
        return Answer::msg("Bid held.");
    }
    s.portfolioSale.as_mut().unwrap().bids.retain(|b| b.name != best.name);
    news(s, NewsItemKind::Warn, format!("{} withdrew from the portfolio rather than pay {}.", best.name, money(price)));
    Answer::msg("Bidder walked.")
}

pub fn run(name: &str, a: &[Value], s: &mut GameState) -> Option<Option<Answer>> {
    Some(match name {
        "listPortfolio" => {
            let bbls: Vec<String> = a.first().and_then(Value::as_array).map(|v| v.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
            let ask = arg_num(a, 1).unwrap_or(f64::NAN);
            Some(lots::with_parcels(|p| list_portfolio(s, p, &bbls, ask)))
        }
        // portfolio.ts delistPortfolio(s): the process ended, whatever it was
        "delistPortfolio" => { s.portfolioSale = None; None }
        "repricePortfolio" => Some(reprice_portfolio(s, arg_num(a, 0).unwrap_or(f64::NAN))),
        "counterPortfolio" => Some(counter_portfolio(s, arg_num(a, 0).unwrap_or(f64::NAN))),
        _ => return None,
    })
}

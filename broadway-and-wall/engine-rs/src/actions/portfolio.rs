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
use crate::month::portfolio::{on_fund_book, portfolio_quote_depth};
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
fn list_portfolio(s: &mut GameState, p: &P, bbls: &[String], ask: f64) -> Outcome {
    if let Some(ps) = &s.portfolioSale {
        let buyer = ps.bids.first().map(|b| b.name.clone());
        return Outcome::err(if ps.unsolicited == Some(true) {
            format!("{} has approached you about {} of your buildings. Answer that or tell them no before you take a book of your own to market — one process at a time.",
                buyer.unwrap_or_else(|| "A buyer".into()), ps.bbls.len())
        } else { "You already have a portfolio in the market. One process at a time.".into() });
    }
    let mut clean: Vec<String> = Vec::new();
    for b in bbls { if !clean.contains(b) { clean.push(b.clone()); } }
    clean.retain(|b| s.holdings.get(b).is_some());
    if mixes_vehicles(s, &clean) {
        return Outcome::err("Cannot mix fund and firm buildings in one portfolio (LP conflict). Sell the fund's buildings separately.");
    }
    if clean.iter().any(|b| partner_share(s, s.holdings.get(b).unwrap()) > 0.0) {
        return Outcome::err("One building has a JV partner with consent rights. Sell it alone or buy them out first.");
    }
    if clean.len() < 2 { return Outcome::err("A portfolio needs at least two buildings."); }
    if clean.iter().any(|b| s.workouts.as_ref().is_some_and(|w| w.get(b).is_some())) {
        return Outcome::err("One building is in default workout. Resolve it first.");
    }
    let cranes = clean.iter().filter(|b| s.developments.get(b).is_some()).count();
    if cranes > 0 {
        return Outcome::err(format!("{} a crane on site. Deliver it first or exclude it.",
            if cranes == 1 { "One of these has".to_string() } else { format!("{cranes} of these have") }));
    }
    let (sum_parts, indicative, depth) = portfolio_quote_depth(s, p, &clean);
    if ask <= 0.0 { return Outcome::err("Name a price."); }
    if depth == 0 {
        return Outcome::err(format!("No firm in town can fund a {} portfolio. Sell individually, or wait for a bigger buyer.", money(sum_parts)));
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
    said(if rich_ask { "In the market — ask is rich against the indication." } else { "In the market." })
}

/// portfolio.ts repricePortfolio(s, ask).
fn reprice_portfolio(s: &mut GameState, ask: f64) -> Outcome {
    let Some(ps) = s.portfolioSale.as_mut() else { return Outcome::err("Nothing in the market.") };
    if ps.unsolicited == Some(true) { return Outcome::err("Unsolicited bid; nothing to reprice. Counter or decline."); }
    if ask <= 0.0 { return Outcome::err("Name a price."); }
    let old = ps.ask.0;
    ps.ask = JsNum(round(ask));
    if ask > old * 1.02 {
        ps.bids = Vec::new();
        news(s, NewsItemKind::Warn, format!("Portfolio ask raised to {} mid-process. All indications withdrawn.", money(ask)));
    } else {
        ps.listedM = JsNum(s.month.0 - 1.0);
        news(s, NewsItemKind::Info, format!("Portfolio repriced to {}.", money(ask)));
    }
    said("Repriced.")
}

/// portfolio.ts counterPortfolio(s, price): inside the bidder's limit it splits the difference; past it, a no
/// (its bid stands, final) or, a limit's room again past it, a goodbye.
fn counter_portfolio(s: &mut GameState, price: f64) -> Outcome {
    let Some(best) = s.portfolioSale.as_ref().and_then(|ps| ps.bids.first()).cloned() else { return Outcome::err("Nothing to answer.") };
    if best.countered == Some(true) { return Outcome::err("Already countered once."); }
    let stretch = price / max(1.0, best.price.0);
    if stretch <= 1.005 { return Outcome::err("That is their final price. Accept or decline."); }
    s.portfolioSale.as_mut().unwrap().bids[0].countered = Some(true);
    let limit = best.limit.map_or(1.11, |v| v.0);
    if stretch <= limit {
        let meet = round(best.price.0 + (price - best.price.0) * rrange(s, 0.45, 0.9));
        s.portfolioSale.as_mut().unwrap().bids[0].price = JsNum(meet);
        news(s, NewsItemKind::Deal, format!("{} raised its portfolio bid to {}. Final.", best.name, money(meet)));
        return said("Bid raised.");
    }
    let over = (stretch - limit) / max(0.01, limit - 1.0);
    if over < 1.0 {
        news(s, NewsItemKind::Warn, format!("{} declined {}; holds at {}, final.", best.name, money(price), money(best.price.0)));
        return said("Bid held.");
    }
    s.portfolioSale.as_mut().unwrap().bids.retain(|b| b.name != best.name);
    news(s, NewsItemKind::Warn, format!("{} withdrew from the portfolio rather than pay {}.", best.name, money(price)));
    said("Bidder walked.")
}

/// portfolio.ts acceptPortfolioBid(s, parcels): the best live indication closes. Every deed settles on its own leg of
/// the one price (portfolioSettlement): its payoffs, its fees, its deposits, its exit and its comp; the pool repaid
/// where it falls through its floor; the sponsor's gain into a 1031 (the fund's taxed at the close); and the deeds
/// land in the buyer's book on its equity and acquisition mortgages written deed by deed (rivalDebt.financePackage).
fn accept_portfolio_bid(s: &mut GameState, p: &P) -> Outcome {
    let Some(ps) = s.portfolioSale.clone() else { return Outcome::err("No live indication.") };
    let Some(bid) = ps.bids.first().cloned() else { return Outcome::err("No live indication.") };
    if s.month.0 > bid.expiresM.0 { return Outcome::err("That indication lapsed."); }
    let firm0 = match &bid.firmId {
        Some(id) => s.rivals.iter().position(|r| &r.id == id),
        None => s.rivals.iter().position(|r| r.failedM.is_none() && r.name == bid.name),
    };
    let Some(wi) = firm0.filter(|&i| s.rivals[i].failedM.is_none()) else {
        return Outcome::err(format!("{} is not on the street any more — there is nobody to close with.", bid.name));
    };
    let live0: Vec<String> = ps.bbls.iter().filter(|b| s.holdings.get(b).is_some()).cloned().collect();
    if !crate::month::room::package_room(s, &s.rivals[wi], live0.len() as f64) {
        return Outcome::err(format!("{}'s acquisitions team has taken on other deals since it bid and cannot work the book now.", bid.name));
    }
    if !crate::month::portfolio::package_can_close(s, p, wi, &live0, bid.price.0, false) {
        return Outcome::err(format!("{} cannot fund {} for the book any more.", bid.name, money(bid.price.0)));
    }
    let keep = s.clone();
    let price = bid.price.0;
    let live: Vec<String> = ps.bbls.iter().filter(|b| s.holdings.get(b).is_some()).cloned().collect();
    let book = portfolio_settlement(s, p, &live, price);
    // what the winner underwrites, read before the deeds leave your book
    let (fin_debt, fin_equity) = {
        let sn = std::cell::RefCell::new(TownSnap::new(s, p));
        let st: &GameState = s;
        let rs = |b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b);
        crate::month::portfolio::package_finance(st, &rs, &st.rivals[wi], &live, price, false)
    };
    let marks: Vec<(String, f64, f64, Option<&'static str>, Option<&'static str>)> = {
        let mut snap = TownSnap::new(s, p);
        let mut dv = DeskViews::new(p);
        let mut out = Vec::new();
        for b in &live {
            let rec = lots::resolve_rec(p, s, &mut snap, b);
            let h = s.holdings.get(b).cloned();
            let v = match &h { Some(h) => max(1.0, owned_holding_value(s, &mut dv, p, &mut snap, h)), None => 1.0 };
            let noi = rec.as_ref().map_or(0.0, |r| max(0.0, crate::month::room::in_place_noi(s, r, b, v)));
            out.push((b.clone(), v, noi, rec.as_ref().map(|r| r.class.as_str()), h.as_ref().map(|h| h.condition.as_str())));
        }
        out
    };
    if book.total_mark <= 0.0 { *s = keep; return Outcome::err("There is nothing left in that portfolio."); }
    if mixes_vehicles(s, &live) {
        *s = keep;
        return Outcome::err("Portfolio now mixes fund and firm buildings (LP conflict). Withdraw and sell each separately.");
    }
    let into_fund = !live.is_empty() && on_fund_book(s, &live[0]);
    let exchange = !into_fund;
    let (mut cash_to_you, mut tax_total, mut gain_total, mut to_fund) = (0.0, 0.0, 0.0, 0.0);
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
        if let Some(f) = s.facility.as_mut().filter(|f| f.bbls.iter().any(|b| b == bbl)) {
            f.balance = JsNum(max(0.0, f.balance.0 - leg.p.release));
            f.bbls.retain(|b| b != bbl);
            if f.balance.0 <= 0.0 { s.facility = None; }
        }
        gain_total += leg.p.gain;
        tax_total += leg.p.tax;
        crate::month::fund::log_books_deed(s, "sold", leg.p.to_seller + leg.p.kick + leg.p.break_fee, bbl, into_fund);
        if leg.p.kick + leg.p.break_fee > 0.0 { crate::month::fund::log_books_deed(s, "debtSvc", leg.p.kick + leg.p.break_fee, bbl, into_fund); }
        {
            let mut ex = Exit { bbl: bbl.into(), address: rec.address.clone(), boughtM: h.boughtM, soldM: s.month, price: JsNum(leg.price), basis: h.costBasis,
                gain: JsNum(leg.p.gain), forced: None, equityIn: None, equityOut: None, irr: None, planIrr: None };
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
        crate::month::fund::log_books(s, "sold", -book.facility_due);
        let lender = s.facility.as_ref().unwrap().lender.clone();
        news(s, NewsItemKind::Warn, format!("{} of portfolio proceeds repaid the {} facility in full: the pool fell below {FACILITY_MIN_ASSETS} assets at closing.", money(book.facility_due), lender));
        s.facility = None;
    }
    while s.exits.len() > 200 { s.exits.remove(0); }
    s.cash = JsNum(s.cash.0 + cash_to_you);
    if exchange && tax_total > 0.0 {
        crate::month::sale::open_exchange(s, tax_total, gain_total, price, &format!("the {}-building portfolio", live.len()), &live);
    } else if tax_total > 0.0 {
        s.cash = JsNum(s.cash.0 - tax_total);
        s.taxesPaid = JsNum(s.taxesPaid.0 + tax_total);
        crate::month::fund::log_books(s, "taxes", tax_total);
    }
    {
        let closing = round(price * crate::month::tables::BUY_CLOSING);
        s.rivals[wi].cash = JsNum(s.rivals[wi].cash.0 - (fin_equity + closing));
        crate::month::cityjobs::note_deployed(&mut s.rivals[wi], fin_equity + closing);
        let items: Vec<(&str, f64, f64, Option<&str>, Option<&str>)> = marks.iter().map(|x| (x.0.as_str(), x.1, x.2, x.3, x.4)).collect();
        crate::month::package::finance_package(s, wi, fin_debt, &items);
        let w = &mut s.rivals[wi];
        w.basis = Some(JsNum(round(w.basis.map_or(0.0, |v| v.0) + fin_equity + closing)));
        w.aum = Some(JsNum(round(w.aum.map_or(0.0, |v| v.0) + price)));
        let month = s.month.0;
        for b in &live {
            let w = &mut s.rivals[wi];
            if !w.bbls.contains(b) { w.bbls.push(b.clone()); }
            w.heldSince.get_or_insert_with(JsMap::new).set(b, JsNum(month));
            crate::month::transfer::note_deal(w, b, month);
        }
        crate::month::portfolios::note_package(s, wi, &live, month);
        let id = s.rivals[wi].id.clone();
        crate::month::firmops::log_firm(s, &id, FirmMove::Buy, format!("Bought {} buildings from {} as one portfolio", live.len(), seller), live.first().map(String::as_str), Some(price));
    }
    s.portfolioSale = None;
    let text = format!("Closed the portfolio: {} buildings to {} at {}, {}{}", live.len(), bid.name, money(price),
        if into_fund {
            format!("{} to the fund after payoffs. {}", money(to_fund), if cash_to_you < 0.0 { format!("{} of your own went to the facility. ", money(-cash_to_you)) } else { String::new() })
        } else { format!("{} to you after payoffs. ", money(cash_to_you)) },
        if exchange && tax_total > 0.0 {
            format!("1031 open: redeploy {} by {} to defer all of it; any shortfall is taxed (up to {}).", money(price),
                crate::month::econ::month_label(s.month.0 + crate::month::tables::EXCHANGE_WINDOW_M), money(tax_total))
        } else if tax_total > 0.0 { format!("{} of tax withheld.", money(tax_total)) } else { "No gain, no tax.".to_string() });
    news(s, NewsItemKind::Deal, text);
    crate::month::sale::sweep_loc_idle_cash(s, true);
    said("Portfolio closed.")
}

/// portfoliosale.ts money (its own: two places for billions, one for millions, whole thousands).
fn book_money(x: f64) -> String { crate::month::takeprivate::money(x) }

/// portfoliosale.ts listStreetPortfolio(s, parcels, bbls, askOverride): your deeds offered to the street as one
/// package (game.portfolios), at the sum of their appraisals unless you name an ask. In place, as TypeScript.
fn list_street_portfolio(s: &mut GameState, p: &P, bbls: &[String], ask_override: Option<f64>) -> Outcome {
    let mut clean: Vec<String> = Vec::new();
    for b in bbls { if !clean.contains(b) { clean.push(b.clone()); } }
    clean.retain(|b| s.holdings.get(b).is_some() && !s.listings.iter().any(|l| &l.bbl == b));
    if clean.len() < 2 { return Outcome::err("A portfolio sale needs at least two buildings you own and have not already listed."); }
    if s.portfolios.as_ref().is_some_and(|v| v.iter().any(|x| x.player == Some(true))) { return Outcome::err("A package is already listed. One at a time."); }
    let crossed = clean.iter().filter(|b| s.facility.as_ref().is_some_and(|f| f.bbls.contains(b))).count();
    if crossed > 0 { return Outcome::err(format!("{crossed} of these are pledged to your facility. Release them first, or sell them individually.")); }
    let in_workout = clean.iter().filter(|b| s.workouts.as_ref().is_some_and(|w| w.get(b).is_some())).count();
    if in_workout > 0 { return Outcome::err(format!("{in_workout} of these are in workout. Resolve them first.")); }
    let gross = crate::month::portfolios::gross_of(s, p, &clean);
    if gross <= 0.0 { return Outcome::err("Those parcels have no package value."); }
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
    news(s, NewsItemKind::Deal, format!("Package listed · {n} buildings · {}. Appraised {}; it clears at what the bidders who can fund the whole cheque offer.", book_money(ask), book_money(gross)));
    said(format!("{n} buildings offered as one package at {}.", book_money(ask)))
}

/// portfoliosale.ts withdrawPortfolio(s, id): your package off the street, its deeds out of it.
fn withdraw_portfolio(s: &mut GameState, id: &str) {
    let Some(pf) = s.portfolios.as_ref().and_then(|v| v.iter().find(|x| x.id == id)).cloned() else { return };
    for b in &pf.bbls { if let Some(h) = s.holdings.get_mut(b) { h.inPackage = None; } }
    s.portfolios = Some(s.portfolios.take().unwrap_or_default().into_iter().filter(|x| x.id != id).collect());
}

/// acquire.ts NEVER_INSULTING_SHARE: a counter is never insulting within this share of the asking price.
const NEVER_INSULTING_SHARE: f64 = 0.90;

/// portfoliosale.ts buyPortfolio(s, parcels, id, price?): somebody else's book bought whole, all cash (the line
/// counts), each deed conveyed by executePurchase at its share of the price by value, a desk's REO deeds settled
/// with the desk; all of them or none. The package is replacement property for a live 1031.
fn buy_portfolio(s: &mut GameState, p: &P, id: &str, price: Option<f64>) -> Outcome {
    let Some(pf) = s.portfolios.as_ref().and_then(|v| v.iter().find(|x| x.id == id)).cloned() else { return Outcome::err("That package is no longer available.") };
    if pf.player == Some(true) { return Outcome::err("That package is no longer available."); }
    let struck = round(price.unwrap_or(pf.ask.0));
    if struck <= 0.0 { return Outcome::err("Name a price."); }
    let closing = round(struck * crate::month::tables::BUY_CLOSING);
    let purse = { let mut snap = TownSnap::new(s, p); let mut dv = DeskViews::new(p); crate::month::credit::fundable_now(s, &mut dv, p, &mut snap, true) };
    if purse < struck + closing {
        return Outcome::err(format!("{} short (cash plus undrawn line). Packages are all-cash.", book_money(struck + closing - purse)));
    }
    let seller_name = pf.sellerId.as_ref().and_then(|sid| s.rivals.iter().find(|r| &r.id == sid)).map(|r| r.name.clone())
        .or_else(|| pf.sellerLender.clone()).unwrap_or_else(|| "a receiver".into());
    let vals: Vec<(String, f64)> = {
        let mk = crate::month::land::market_of(&s.econ);
        let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
        let mut snap = TownSnap::new(s, p);
        pf.bbls.iter().map(|b| match lots::resolve_rec(p, s, &mut snap, b) {
            Some(rec) => { let g = crate::month::flats::grade_of(s, &rec); (b.clone(), max(1.0, crate::month::value::asset_value(&lp, &rec, &s.econ, g, None))) }
            None => (b.clone(), 1.0),
        }).collect()
    };
    let tot = { let t = vals.iter().fold(0.0, |a, x| a + x.1); if t != 0.0 && !t.is_nan() { t } else { 1.0 } };
    let mut cur = s.clone();
    let mut conveyed: Vec<(String, f64)> = Vec::new();
    let receiver_for = if pf.reo == Some(true) { pf.sellerLender.clone() } else { None };
    for (b, v) in &vals {
        let share = max(1000.0, round(struck * (v / tot)));
        let o = super::purchase::Opts { entity: false, no_exchange: true, receiver_for: receiver_for.clone() };
        if let Err(e) = super::purchase::execute_purchase(&mut cur, p, b, share, "cash", true, 1.0, &o) {
            return Outcome::err(format!("Could not convey every building ({e}). Nothing closed."));
        }
        if let (Some(bk), Some(lender)) = (pf.reoBooks.as_ref().and_then(|m| m.get(b)).cloned(), pf.sellerLender.as_deref()) {
            crate::month::portfolios::settle_reo_sale(&mut cur, b, Some(lender), Some(bk.reoBook.0), bk.reoLoss.map(|v| v.0), bk.reoShare.map(|v| v.0), share);
            crate::month::portfolios::settle_reo_surplus(&mut cur, b, bk.reoSurplus.as_ref(), share);
        }
        conveyed.push((b.clone(), share));
    }
    if conveyed.is_empty() { return Outcome::err("Nothing in that package could be conveyed."); }
    let n = conveyed.len();
    let deeds: Vec<(String, f64)> = conveyed.iter().filter(|(b, _)| cur.holdings.get(b).is_some_and(|h| h.fundOwned != Some(true))).cloned().collect();
    if !deeds.is_empty() { crate::month::sale::apply_exchange_replacement(&mut cur, &deeds, &format!("the {n}-building package")); }
    if let Some(v) = cur.portfolios.as_mut() { v.retain(|x| x.id != id); }
    let text = format!("Package bought · {n} buildings from {seller_name} · {}. Appraised {} ({}% discount).", book_money(struck), book_money(pf.gross.0),
        to_fixed((1.0 - struck / max(1.0, pf.gross.0)) * 100.0, 0));
    news(&mut cur, NewsItemKind::Deal, text);
    *s = cur;
    said(format!("{n} buildings, one closing, {}.", book_money(struck)))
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
    if px <= 0.0 { return Outcome::err("Name a price."); }
    let reservation = book_reservation(&pf);
    let ask = pf.ask.0;
    if px >= ask { return buy_portfolio(s, p, id, Some(ask)); }
    if px >= reservation { return buy_portfolio(s, p, id, Some(px)); }
    if let Some(tk) = &pf.talks { if tk.r#final == Some(true) && px < tk.theirPrice.0 { return Outcome::err(format!("They said {} was final.", book_money(tk.theirPrice.0))); } }
    let insult = min(round(reservation * 0.82), round(ask * NEVER_INSULTING_SHARE));
    if px < insult { return Outcome::err("Too far below their price. They will wait for the next quarterly cut."); }
    let prev = pf.talks.as_ref().map_or(ask, |tk| tk.theirPrice.0);
    let theirs = max(reservation, round((prev + px) / 2.0));
    let fin = pf.talks.is_some();
    let m = s.month;
    let Some(live) = s.portfolios.as_mut().and_then(|v| v.iter_mut().find(|x| x.id == id)) else { return Outcome::err("That package is no longer available.") };
    live.talks = Some(PortfolioListingTalks { yourPrice: JsNum(px), theirPrice: JsNum(theirs), openedM: m, r#final: Some(fin) });
    said(if fin { format!("They will take {} and that is the last number.", book_money(theirs)) } else { format!("They come back at {}.", book_money(theirs)) })
}

/// An action TypeScript runs on the state it is handed: done, it keeps the month's noted reserves (Outcome.keep).
fn in_place(o: Outcome) -> Outcome { Outcome { keep: o.err.is_none(), ..o } }

/// The book's actions: Some(outcome) for one of them, None for any other.
pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    let bbls = |a: &[Value]| -> Vec<String> { arg(a, 0).as_array().map(|v| v.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default() };
    Some(match name {
        "listPortfolio" => { let (b, ask) = (bbls(a), num(a, 1)); lots::with_parcels(|p| list_portfolio(s, p, &b, ask)) }
        // portfolio.ts delistPortfolio(s): the process ended, whatever it was
        "delistPortfolio" => { s.portfolioSale = None; Outcome::ok() }
        "repricePortfolio" => reprice_portfolio(s, num(a, 0)),
        "counterPortfolio" => counter_portfolio(s, num(a, 0)),
        "acceptPortfolioBid" => lots::with_parcels(|p| accept_portfolio_bid(s, p)),
        "listStreetPortfolio" => { let (b, ask) = (bbls(a), arg(a, 1).as_f64()); in_place(lots::with_parcels(|p| list_street_portfolio(s, p, &b, ask))) }
        "buyPortfolio" => { let id = super::text(a, 0); let px = arg(a, 1).as_f64(); lots::with_parcels(|p| buy_portfolio(s, p, &id, px)) }
        "offerStreetBook" => { let (id, px) = (super::text(a, 0), num(a, 1)); lots::with_parcels(|p| offer_street_book(s, p, &id, px)) }
        // portfoliosale.ts acceptStreetBook(s, parcels, id): the receiver's last number taken
        "acceptStreetBook" => {
            let id = super::text(a, 0);
            match s.portfolios.as_ref().and_then(|v| v.iter().find(|x| x.id == id)).and_then(|x| x.talks.as_ref()).map(|tk| tk.theirPrice.0) {
                None => Outcome::err("No counter on the table."),
                Some(px) => lots::with_parcels(|p| buy_portfolio(s, p, &id, Some(px))),
            }
        }
        "withdrawPortfolio" => { let id = super::text(a, 0); withdraw_portfolio(s, &id); in_place(Outcome::ok()) }
        _ => return None,
    })
}

//! WHAT NEEDS THE PRINCIPAL, AND WHAT STOPS THE CLOCK (sim.ts `attentionItems`, `stopRuleData`, `stopAt`). The
//! docket's list, read off the state, and the stop rule as data: what was on the list and what was due when the run
//! began, the stops the player chose, the cards already seen, and the alerts already raised. `stop_at` answers, for
//! a month the run reached, what stops it (TypeScript's `stopRule` closure, evaluated on its data).
use crate::jsnum::{max, min, round};
use crate::month::lots::TownSnap;
use crate::month::streetmonth::DeskViews;
use crate::month::econ::month_label;
use crate::month::demand::money;
use crate::month::standingorders::{broker_has, broker_has_package};
use crate::state::types::*;
use crate::state::{JsMap, Nullable};
use serde::{Deserialize, Serialize};

type P = JsMap<ParcelRecord>;

/// sim.ts AttentionItem.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Item {
    pub key: String,
    pub label: String,
    #[serde(rename = "lastM", skip_serializing_if = "Option::is_none", default)] pub last_m: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none", default)] pub soft: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none", default)] pub critical: Option<bool>,
    /// What it costs, $, for a list that adds several up.
    #[serde(skip_serializing_if = "Option::is_none", default)] pub cost: Option<f64>,
    /// The part of `cost` for jobs that do not earn it back.
    #[serde(skip_serializing_if = "Option::is_none", default)] pub lose: Option<f64>,
    /// A loan that renews by itself: the rate it would sign today, and the cash that takes.
    #[serde(skip_serializing_if = "Option::is_none", default)] pub renews: Option<Renews>,
}
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Renews { #[serde(rename = "ratePct")] pub rate_pct: f64, pub cash: f64 }
fn item(key: String, label: String) -> Item { Item { key, label, last_m: None, soft: None, critical: None, cost: None, lose: None, renews: None } }
/// `critical: cond || undefined`
fn crit_or_none(c: bool) -> Option<bool> { if c { Some(true) } else { None } }

/// sim.ts TYPICAL_LTV.
const TYPICAL_LTV: f64 = 0.65;
/// debt.ts BALLOON_NOTICE_M.
const BALLOON_NOTICE_M: f64 = 12.0;
/// credit.ts LOC_CASH_RESERVE.
const LOC_CASH_RESERVE: f64 = 250_000.0;
/// A sum over this share of your cash is worth a card or a stop: a display threshold, moneyAhead.ts BIG_PAYDOWN.
const BIG_SUM: f64 = 0.05;
fn worth_a_stop(sum: f64, cash: f64) -> bool { sum > BIG_SUM * max(1.0, cash) }
/// sim.ts OPPORTUNITY_KEYS.
const OPPORTUNITY_KEYS: [&str; 15] = ["watch", "portfolio-bid", "broker", "early-look", "firm-offer", "offer", "sale-bids", "talks", "note", "private-ask", "street-book",
    "take-private", "auction", "private-borrow", "reo"];

fn fx(x: f64, d: u32) -> String { crate::fmt::to_fixed(x, d) }
fn ns(x: f64) -> String { crate::fmt::number_to_string(x) }
fn plural(n: f64) -> &'static str { if n == 1.0 { "" } else { "s" } }
/// "this month", "in 1 month", "in 5 months".
fn in_months(n: f64) -> String { if n <= 0.0 { "this month".into() } else { format!("in {} month{}", ns(n), plural(n)) } }
/// "this month", "within 5 months".
fn within(n: f64) -> String { if n <= 0.0 { "this month".into() } else { format!("within {} month{}", ns(n), plural(n)) } }

/// sim.ts parcelAddr.
fn addr(s: &GameState, p: Option<&P>, snap: &mut Option<TownSnap>, bbl: &str) -> String {
    if let (Some(p), Some(sn)) = (p, snap.as_mut()) {
        if let Some(r) = crate::month::lots::resolve_rec(p, s, sn, bbl) { if !r.address.is_empty() { return r.address; } }
    }
    bbl.to_string()
}
/// credit.ts parkedOnLine.
fn parked_on_line(s: &GameState) -> f64 { max(0.0, min(s.loc.parked.map_or(0.0, |v| v.0), s.loc.balance.0)) }
/// credit.ts operatingReserve.
fn operating_reserve(s: &GameState) -> f64 { max(LOC_CASH_RESERVE, round(6.0 * crate::month::loc::monthly_debt_service(s))) }
/// leasing.ts loiNeedsPrincipal.
fn loi_needs_principal(s: &GameState, l: &LOI) -> bool {
    let h = s.holdings.get(&l.bbl);
    if h.is_some_and(|h| h.groundLeased == Some(true)) { return false; }
    let auto = if l.kind.as_str() == "prelease" { crate::month::devlease::prelease_on_auto(s, &l.bbl) } else { h.is_some_and(|h| h.autoLease == Some(true)) };
    if auto { return l.referred == Some(true); }
    true
}
/// buybox.ts landPencils(...).pencils.
fn land_pencils(s: &GameState, rec: &ParcelRecord, e: &Econ, ask: f64) -> bool {
    if !(rec.lotArea.0 > 0.0) || !(ask > 0.0) { return false; }
    let (Some(m), Some(kr)) = (crate::month::land::market_of(e), crate::month::land::rec_of(rec, e)) else { return false };
    let builder = crate::month::screens::built_now(&kr, &m).map_or(0.0, |b| b.0);
    builder > 0.0 && crate::month::closingcost::all_in(s, ask) <= builder * rec.lotArea.0
}
/// buybox.ts inBuyBox.
fn in_buy_box(s: &GameState, p: &P, snap: &mut TownSnap, bbl: &str, ask: f64) -> bool {
    let Some(b) = s.buyBox.as_ref() else { return true };
    let uses = b.uses.as_ref().map_or(0, |u| u.len());
    let min_cap = b.minCap.map_or(0.0, |v| v.0);
    let max_ask = b.maxAsk.map_or(0.0, |v| v.0);
    let land = b.land == Some(true);
    if !(uses > 0 || min_cap > 0.0 || max_ask > 0.0 || land) { return true; }
    let Some(rec) = crate::month::lots::resolve_rec(p, s, snap, bbl) else { return false };
    if max_ask > 0.0 && ask > max_ask { return false; }
    if rec.class == AssetClass::Land { return land && land_pencils(s, &rec, &s.econ, ask); }
    if land && uses == 0 && min_cap == 0.0 { return false; }
    if uses > 0 && !b.uses.as_ref().unwrap().iter().any(|u| u.as_str() == rec.class.as_str()) { return false; }
    if min_cap > 0.0 {
        if !(rec.bldgArea.0 > 0.0) || !(ask > 0.0) { return false; }
        let cap = (crate::month::room::in_place_noi(s, &rec, bbl, ask) / ask) * 100.0;
        if !(cap >= min_cap) { return false; }
    }
    true
}
/// A lot whose ground is not yours to break (actions/dev.rs start_development refuses it): a landmark or one to be
/// voted on, land leased or sold from under it, or part of a larger site.
fn not_yours_to_build(s: &GameState, h: &Holding) -> bool {
    s.landmarks.as_ref().is_some_and(|l| l.get(&h.bbl).is_some()) || s.landmarkCalendar.as_ref().is_some_and(|l| l.get(&h.bbl).is_some())
        || h.groundRentOut.is_some() || h.groundLeased == Some(true) || s.groundLeases.as_ref().is_some_and(|g| g.get(&h.bbl).is_some()) || s.merged.as_ref().is_some_and(|m| m.get(&h.bbl).is_some())
}
/// The street firm behind an offer has failed (sales.rs street_buyer_of, which then refuses the closing). A package's bid
/// is checked where the package is sold.
fn buyer_gone(s: &GameState, o: &HoldingSaleOffer) -> bool {
    if o.pkg == Some(true) { return false; }
    match (o.firmId.as_deref().filter(|x| !x.is_empty()), o.from.as_deref().filter(|x| !x.is_empty())) {
        (Some(id), _) => !s.rivals.iter().any(|r| r.id == id && r.failedM.is_none()),
        (None, Some(n)) => !s.rivals.iter().any(|r| r.name == n && r.failedM.is_none()),
        _ => true,
    }
}
/// A setback worth stopping for: a contractor that failed, where you pay for it or it opens later, or a quarter's delay.
fn setback_stops(x: &DevSetback) -> bool {
    let (yours, late) = (x.overrun.map_or(0.0, |v| v.0), x.months.map_or(0.0, |v| v.0));
    match x.kind { DevSetbackKind::Gc => true, DevSetbackKind::Sub => yours > 0.0 || late >= 3.0, _ => late >= 3.0 }
}
/// Whose money pays what falls due on a building.
fn purse_words(s: &GameState, h: &Holding) -> &'static str {
    if crate::month::credit::fund_purse(s, Some(h)) { if crate::month::fund::lends(s) { "the fund, then you" } else { "the fund" } }
    else if crate::month::fund::co_share_on(s, h) > 0.0 { "the fund and you" }
    else { "your cash and line of credit" }
}
fn loan_pmt(l: &Nullable<Loan>) -> f64 { l.val().map_or(0.0, |l| l.monthlyPmt.0) }
fn mezz_pmt(h: &Holding) -> f64 { h.mezz.as_ref().map_or(0.0, loan_pmt) }

/// The firm's cash flow as the top bar shows it, a month (src/ui/kit/derive.ts firmCfMonthly), less the rent still let off in a
/// tenant's free months, which the bar shows beside it: until they end the line pays for them.
pub fn firm_cash_flow(s: &mut GameState, p: &P, snap: &mut TownSnap) -> f64 {
    crate::month::summary::portfolio_monthly_cf(s, p, snap) - crate::month::monthclose::firm_overhead_monthly(s, p)
}
/// Where the line of credit is paying your bills: what is left on it and what a month draws. Only what comes round again counts:
/// the cash flow the top bar shows (rent, debt service and overhead as they are now), less a year's leasing spread over the
/// year, and the works and taxes of a usual month (the median of the year: replacements every month count, one cheque or the
/// tax on one sale does not). A month not played yet counts as one with no cheque: in a game's second month one job on the
/// works was "a usual month", and the points on the opening loans were its debt service, $187K a month from a firm earning
/// $1.08M a year. What a building job still takes has its own row (`job-short`).
/// None while you have a month's shortfall in cash, or while a fund's money is in the same books.
fn on_the_line(s: &mut GameState, p: Option<&P>, snap: Option<&mut TownSnap>, dv: Option<&mut DeskViews>) -> Option<(f64, f64)> {
    if !(s.loc.balance.0 > 0.0) || crate::month::fund::live(s) { return None; }
    let year: Vec<_> = s.booksMonthly.iter().flatten().rev().take_while(|b| s.month.0 - b.m.0 < 12.0).collect();
    let mut works: Vec<f64> = year.iter().map(|b| b.capex.0 + b.taxes.0).collect();
    works.resize(12, 0.0);
    works.sort_by(f64::total_cmp);
    let uneven = works[6] + year.iter().fold(0.0, |a, b| a + b.leasing.0) / works.len() as f64;
    let (p, snap, dv) = (p?, snap?, dv?);
    let short = round(uneven - firm_cash_flow(s, p, snap));
    if !(short > 0.0) || s.cash.0 >= short { return None; }
    Some((max(0.0, crate::month::credit::loc_available(s, dv, p, snap)), short))
}

/// sim.ts attentionItems, critical first. Reads the state as TypeScript does (its desk views and the line's memo
/// fill as they go, which is why it takes `&mut`); the caller hands it a copy where the state must stay as it was.
pub fn attention_items(s: &mut GameState, p: Option<&P>) -> Vec<Item> {
    let mut out: Vec<Item> = Vec::new();
    let mut snap: Option<TownSnap> = p.map(|p| TownSnap::new(s, p));
    let month = s.month.0;
    for r in s.receivership.iter().flatten() {
        let Some(sz) = r.seizedM else { continue };
        if month - sz.0 > 1.0 { continue; }
        let m = |v: f64| format!("${}M", fx(v / 1e6, 1));
        let lost = r.lost.map_or(0.0, |v| v.0);
        out.push(Item { critical: Some(true), ..item(format!("bank-seized:{}:{}", r.from, ns(sz.0)),
            format!("{} has failed. {} of your deposit was uninsured: {} due back by {}, {} lost", r.from, m(r.amount.0 + lost), m(r.amount.0), month_label(r.payM.0), m(lost))) });
    }
    // A BUILDING TAKEN FROM YOU: said the month it goes, and it stops the clock. A fund's own have the fund's card.
    for e in &s.exits {
        let Some(by) = e.takenBy.as_ref().filter(|_| e.soldM.0 == month) else { continue };
        let how = if by == "creditors" { "Your creditors took".to_string() } else { format!("{by} foreclosed on") };
        let cash = e.takenCash.map_or(0.0, |v| round(v.0));
        let tail = if cash > 0.0 { format!(", {} left to you", money(cash)) } else if cash < 0.0 { format!(", at a cost of {} to you", money(-cash)) } else { String::new() };
        out.push(Item { critical: Some(true), ..item(format!("taken:{}:{}", e.bbl, ns(month)), format!("{how} {} at {}{tail}", e.address, money(e.price.0))) });
    }
    for l in &s.lois {
        if !loi_needs_principal(s, l) { continue; }
        let by = month_label(l.expiresM.0 - 1.0);
        let label = match l.kind.as_str() {
            "expansion" => format!("{} wants more space. Answer by {by}", l.name),
            "renewal" => format!("{} renewal offer. Answer by {by}", l.name),
            "prelease" => format!("{} pre-lease offer, building under construction. Answer by {by}", l.name),
            _ => format!("{} LOI. Answer by {by}", l.name),
        };
        out.push(Item { last_m: Some(l.expiresM.0 - 1.0), ..item(format!("loi:{}", ns(l.id.0)), label) });
    }
    for a in s.asks.iter().flatten() {
        if s.holdings.get(&a.bbl).is_some_and(|h| h.groundLeased == Some(true)) { continue; }
        let by = month_label(a.expiresM.0 - 1.0);
        let back = a.kind.as_ref().map(|k| k.as_str()) == Some("giveback");
        // a tenant that can pay its full rent and would hand space back loses you nothing if you say no word (actions/leasereads.rs askRead)
        let able = back && s.holdings.get(&a.bbl).and_then(|h| h.tenants.iter().find(|t| t.name == a.name && t.startM.0 == a.tenantStartM.0)).is_some_and(|t| {
            let bill = crate::month::tenant::rent_bill(t, month);
            !crate::month::tenant::lasts_m(&s.econ, t, bill).is_finite() && !crate::month::tenant::lasts_least_m(&s.econ, t, bill).is_finite()
        });
        let label = if back { format!("{} wants to hand space back. Answer by {by}", a.name) } else { format!("{} wants a rent cut. Answer by {by}", a.name) };
        // (a notice until its last month: then it runs out unanswered, and it stops the clock)
        out.push(Item { soft: Some(able || month < a.expiresM.0 - 1.0), last_m: Some(a.expiresM.0 - 1.0), ..item(format!("tenant-ask:{}", ns(a.id.0)), label) });
    }
    let watched = |s: &GameState, b: &str| s.watch.as_ref().is_some_and(|w| w.iter().any(|x| x == b));
    let listings = s.listings.clone();
    for li in &listings {
        if !watched(s, &li.bbl) { continue; }
        let a = addr(s, p, &mut snap, &li.bbl);
        let label = if li.reason.as_ref().map(|r| r.as_str()) == Some("receiver") {
            format!("Watchlist: {a} for sale{} {}{}", if crate::month::portfolios::wound_up(li).is_some() { " at" } else { ", bank-owned," }, money(li.ask.0), li.receiverFor.as_ref().filter(|x| !x.is_empty()).map_or(String::new(), |x| format!(" ({x})")))
        } else { format!("Watchlist: {a} for sale at {}", money(li.ask.0)) };
        out.push(item(format!("watch:{}:{}", li.bbl, ns(li.listedM.0)), label));
    }
    if let Some(f) = s.fund.as_ref().and_then(|f| f.val()) {
        if f.settled != Some(true) && month <= f.investEndM.0 {
            let left = f.investEndM.0 - month;
            let idle = max(0.0, f.cash.0) + max(0.0, f.uncalled.0);
            if [12.0, 6.0, 3.0, 1.0].contains(&left) && f.size.0 > 0.0 && idle > 0.25 * f.size.0 {
                out.push(Item { soft: Some(left != 6.0), last_m: Some(f.investEndM.0), ..item(format!("fund-idle:{}:{}", ns(f.raisedM.0), ns(left)),
                    format!("Fund has {} ({}%) uninvested, {} month{} left to invest", money(idle), ns(round((idle / f.size.0) * 100.0)), ns(left), plural(left))) });
            }
        }
    }
    if let Some(f) = s.fund.as_ref().and_then(|f| f.val()) {
        if f.settled != Some(true) {
            let deployed = crate::month::fund::deployed_of(f);
            let (_, next) = crate::month::bidder::deployment_pace(f.raisedM.0, f.investEndM.0, f.size.0, deployed, month);
            let left = next - month;
            if left > 0.0 && left <= 3.0 && crate::month::fund::lp_would_end_period(f, next) {
                let (behind, _) = crate::month::bidder::deployment_pace(f.raisedM.0, f.investEndM.0, f.size.0, deployed, next);
                out.push(Item { last_m: Some(next - 1.0), ..item(format!("fund-review:{}:{}", ns(f.raisedM.0), ns(next)),
                    format!("Fund investor review {}: {} of {} invested, {} months behind plan. Buying stops unless it invests more first",
                        month_label(next), money(deployed), money(f.size.0), ns(round(behind)))) });
            }
        }
    }
    if let Some(f) = s.fund.as_ref().and_then(|f| f.val()) {
        let live = f.settled != Some(true);
        let owes = if live { crate::month::fund::unpaid(f) } else { 0.0 };
        if owes >= 1.0 {
            let since = f.shortM.map_or(month, |v| v.0);
            let by = since + crate::month::tables::DEFAULT_DPD_M;
            out.push(Item { critical: Some(true), last_m: Some(by - 1.0), ..item(format!("fund-short:{}{}", ns(since), if month >= by - 1.0 { ":last" } else { "" }),
                format!("Fund cannot pay {} of bills. Lend it the money, sell a building or stop a job by {}, or its investors remove you", money(owes), month_label(by - 1.0))) });
        }
        // the end, a building at a time: its last two years, each year once
        let left = f.lifeEndM.0 - month;
        let end = f.extendedTo.map_or(f.lifeEndM.0, |v| v.0);
        // (one under contract closes by itself)
        let signed = |h: &Holding| h.sale.as_ref().and_then(|x| x.offer.as_ref()).is_some_and(|o| o.contract == Some(true) && o.held != Some(true));
        let to_sell = s.holdings.0.iter().filter(|(_, h)| (h.fundOwned == Some(true) || crate::month::fund::co_share_on(s, h) > 0.0) && !signed(h)).count() as f64;
        if live && f.defaultM.is_none() && to_sell > 0.0 && ([24.0, 12.0, 0.0].contains(&left) || (left < 0.0 && [12.0, 6.0].contains(&(end - month)))) {
            // IT STOPS THE CLOCK TWICE: as the investors give it its last two years, with time to sell well, and with six months
            // left, time for one more listing and its closing. The other two are notices.
            let (first, last) = (left == 0.0 && end > month, left < 0.0 && end - month == 6.0);
            let what = format!("{} building{} to sell", ns(to_sell), plural(to_sell));
            out.push(Item { last_m: Some(end), soft: if first || last { None } else { Some(true) }, ..item(format!("fund-end:{}:{}", ns(f.raisedM.0), ns(month)),
                if first { format!("Fund has reached its end, {what}. Its investors take what is unsold in {}", month_label(end)) }
                else if last { format!("Fund ends {}, {}. {what}, or its investors take what is left", month_label(end), in_months(end - month)) }
                else { format!("Fund ends {}, {what}", month_label(end)) }) });
        }
        let adv = if live { f.gpAdvance.map_or(0.0, |v| v.0) } else { 0.0 };
        if adv >= 1.0 {
            let cap = round(crate::month::tables::FUND_BORROW_CAP * f.size.0);
            let room = max(0.0, cap - f.gpAdvance.map_or(0.0, |v| v.0));
            let mut pmt = 0.0;
            for (_, h) in s.holdings.0.iter() {
                let sh = if h.fundOwned == Some(true) { 1.0 } else { crate::month::fund::co_share_on(s, h) };
                if sh > 0.0 { pmt += sh * (loan_pmt(&h.loan) + mezz_pmt(h)); }
            }
            let tail = if room >= pmt { format!("{} left. Past the limit the fund defaults and its investors take the buildings", money(room)) }
                else { format!("Less than one month of debt service ({}) left. Sell a fund building or the fund defaults", money(pmt)) };
            out.push(Item { soft: Some(room >= pmt), ..item(format!("fund-advance:{}", ns(f.raisedM.0)),
                format!("Fund owes you {}, limit {}. {tail}", money(adv), money(cap))) });
        }
    }
    // A FUND ABOUT TO CLOSE (late game 3): your share is due in cash that day, and without it the fund and its legal fee
    // are gone. Up from a year before, as a loan coming due is; short of the money, it stops the clock, and again near the end.
    if let Some(r) = s.fundRaise.clone() {
        use crate::month::fundraise::{FUND_GP_COINVEST, RAISE_M};
        let close = r.m.0 + RAISE_M;
        // (a fund still running holds the next one's closing until it is wound up: fundraise.rs tick_fund_raise)
        let held = s.fund.as_ref().and_then(|f| f.val()).is_some_and(|f| f.settled != Some(true));
        let when = if held && close <= month { "when your current fund is wound up".to_string() } else { month_label(close) };
        if close - month <= BALLOON_NOTICE_M {
            let due = round(r.target.0 * FUND_GP_COINVEST);
            // (your part may come off the line of credit, as it does at the closing: fundraise.rs close_fund_raise)
            let have = if p.is_some() && s.cash.0 < due { crate::month::fundraise::own_money(s) } else { max(0.0, s.cash.0) };
            let short = due - have;
            let near = close - month <= 3.0;
            let stage = if short <= 0.0 { "ready" } else if near { "near" } else { "short" };
            let tail = if short > 0.0 { format!("{} short. Without it there is no fund", money(short)) }
                else if s.cash.0 < due { "part from your line of credit".to_string() } else { "you have it".to_string() };
            out.push(Item { soft: Some(short <= 0.0), critical: crit_or_none(short > 0.0 && near), last_m: if close > month { Some(close - 1.0) } else { None },
                ..item(format!("fund-close:{}:{stage}", ns(r.m.0)), format!("Fund closes {when}. Up to {} of your own cash due, {tail}", money(due))) });
        }
        // Nobody would commit today: said for as long as it is so, for only the closing day counts.
        if let Some(bar) = crate::month::fundraise::raise_bar(s) {
            let near = !held && close - month <= 3.0;
            out.push(Item { critical: crit_or_none(near), last_m: if close > month { Some(close - 1.0) } else { None },
                ..item(format!("fund-barred:{}{}", ns(r.m.0), if near { ":near" } else { "" }), format!("Fund raise at risk. {bar} It closes {when}, and fails if this still stands")) });
        }
        // Nothing sold or started for a year and the raise is off, its legal fee gone: said 3 months before that day.
        let off = crate::month::fundraise::shelved_m(s);
        if off < close && off - month <= 3.0 && off > month {
            out.push(Item { critical: Some(true), last_m: Some(off - 1.0), ..item(format!("fund-close:{}:quiet:near", ns(r.m.0)),
                format!("No building has sold or started here in {} months. If none does by {}, your investors drop out, and the fund raise and its legal fee are lost", ns(month - off + 12.0), month_label(off - 1.0))) });
        }
    }
    for li in &listings {
        if li.reason.as_ref().map(|r| r.as_str()) != Some("receiver") || li.listedM.0 != month || s.holdings.get(&li.bbl).is_some() || watched(s, &li.bbl) { continue; }
        let off = match li.mark { Some(m) if m.0 > 0.0 => round((1.0 - li.ask.0 / m.0) * 100.0), _ => 0.0 };
        let a = addr(s, p, &mut snap, &li.bbl);
        out.push(Item { soft: Some(true), ..item(format!("reo:{}:{}", li.bbl, ns(li.listedM.0)),
            format!("{}: {a} for sale at {}{}{}", if crate::month::portfolios::wound_up(li).is_some() { "Liquidation" } else { "Bank-owned" }, money(li.ask.0), if off >= 3.0 { format!(", {}% under appraised value", ns(off)) } else { String::new() },
                li.receiverFor.as_ref().filter(|x| !x.is_empty()).map_or(String::new(), |x| format!(" ({x})")))) });
    }
    let holdings: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    for h in &holdings {
        if h.deliveredM.map(|v| v.0) != Some(month) || s.merged.as_ref().and_then(|m| m.get(&h.bbl)).is_some_and(|v| !v.is_empty()) { continue; }
        let b = s.built.get(&h.bbl).map(|b| format!(": {}k sf, {} floor{}", ns(round(b.bldgArea.0 / 1000.0)), ns(b.floors.0), plural(b.floors.0)));
        let a = addr(s, p, &mut snap, &h.bbl);
        out.push(item(format!("delivered:{}:{}", h.bbl, ns(month)), format!("{a} is finished{}", b.unwrap_or_default())));
    }
    for b in s.portfolioSale.as_ref().map(|x| x.bids.clone()).unwrap_or_default() {
        if let Some(m) = b.signedM {
            out.push(Item { soft: Some(true), ..item(format!("package-close:{}", ns(b.price.0)), format!("Package sale signed at {}, closes {}", money(b.price.0), month_label(m.0))) });
            continue;
        }
        if s.portfolioSale.as_ref().is_some_and(|x| broker_has_package(s, x, &b)) { continue; }
        out.push(item(format!("portfolio-bid:{}:{}", b.name, ns(b.price.0)), format!("{} bid {} for your package", b.name, money(b.price.0))));
    }
    // (highest first: where the best is still with your broker, they all are. One quiet row, as for one building)
    if let Some((x, top)) = s.portfolioSale.as_ref().and_then(|x| Some((x, x.bids.first()?))).filter(|(x, _)| x.bids.iter().all(|b| broker_has_package(s, x, b))) {
        let n = x.bids.len() as f64;
        out.push(Item { soft: Some(true), ..item(format!("package-for-sale:{}", ns(x.listedM.0)), format!("Package for sale at {}, {} bid{}, best {}, countered at asking by your broker", money(x.ask.0), ns(n), plural(n), money(top.price.0))) });
    }
    // canClose: the purse read once, lazily
    let mut purse: Option<f64> = None;
    let mut dv = p.map(DeskViews::new);
    let mut can_close = |s: &mut GameState, snap: &mut Option<TownSnap>, ask: f64, bbl: Option<&str>| -> bool {
        if s.brokerStops.as_ref().map(|b| b.as_str()) == Some("never") { return false; }
        let (Some(p), Some(sn), Some(dv)) = (p, snap.as_mut(), dv.as_mut()) else { return true };
        if let Some(b) = bbl { if !in_buy_box(s, p, sn, b, ask) { return false; } }
        let pu = match purse { Some(x) => x, None => { let x = crate::month::credit::fundable_now(s, dv, p, sn, true); purse = Some(x); x } };
        pu >= ask * (1.0 - TYPICAL_LTV) + crate::month::closingcost::paid(s, ask)
    };
    let approaches: Vec<(String, Approach)> = s.approaches.0.iter().map(|(k, a)| (k.clone(), a.clone())).collect();
    for (bbl, a) in &approaches {
        if a.inbound == Some(true) && !a.refused && a.ask.is_some_and(|x| x.0 != 0.0 && !x.0.is_nan()) && can_close(s, &mut snap, a.ask.unwrap().0, Some(bbl)) {
            let last = crate::month::brokercalls::approach_last_m(a);
            let left = last - month;
            if left <= 1.0 {
                out.push(Item { last_m: Some(last), ..item(format!("broker:{bbl}:{}", ns(a.q.0)),
                    format!("Off-market offer of {} ends {}", addr(s, p, &mut snap, bbl), if left <= 0.0 { "this month" } else { "next month" })) });
            }
        }
    }
    for li in &listings {
        let Some(until) = li.earlyUntilM.map(|v| v.0) else { continue };
        if month >= until { continue; }
        let left = until - month;
        if left > 2.0 || !can_close(s, &mut snap, li.ask.0, Some(&li.bbl)) { continue; }
        // A FIRM IN TROUBLE RINGS YOU FIRST (maturities.rs list_under_duress): who, how much and until when. It read "A broker's first look".
        if let Some(firm) = li.quietFrom.as_ref() {
            out.push(Item { last_m: Some(until - 1.0), ..item(format!("firm-offer:{}:{}", li.bbl, ns(li.listedM.0)),
                format!("{firm} needs cash and offers you {} for {}. Answer by {}", addr(s, p, &mut snap, &li.bbl), money(li.ask.0), month_label(until - 1.0))) });
            continue;
        }
        let shop = s.brokerRel.as_ref().and_then(|r| r.get(li.via.as_deref().unwrap_or(""))).map_or("A broker".to_string(), |r| r.name.clone());
        out.push(Item { last_m: Some(until - 1.0), ..item(format!("early-look:{}:{}", li.bbl, ns(li.listedM.0)),
            format!("{} first look at {} ends {}", crate::month::takeprivate::poss(&shop), addr(s, p, &mut snap, &li.bbl), if left <= 1.0 { "this month" } else { "next month" })) });
    }
    // A TENANT SIGNED FOR A BUILDING YOU HAVE STILL TO START: it stops the clock when it signs, again half a year before the
    // last day to start, and in its last month.
    let signed: Vec<(String, BtsCommitment)> = s.btsProspects.as_ref().map_or_else(Vec::new, |m| m.0.iter().map(|(k, v)| (k.clone(), v.clone())).collect());
    for (bbl, b) in &signed {
        let (Some(h), Some(tenant_by)) = (s.holdings.get(bbl).cloned(), b.startByM.map(|v| v.0)) else { continue };
        // (on a fund's lot the end of its buying years, where that comes before the tenant's own date)
        let fund_by = crate::actions::dev::fund_starts_by(s, &h).filter(|m| *m < tenant_by);
        if s.developments.get(bbl).is_some() || not_yours_to_build(s, &h) || fund_by.is_some_and(|m| month > m) { continue; }
        let by = fund_by.unwrap_or(tenant_by);
        let a = addr(s, p, &mut snap, bbl);
        out.push(Item { last_m: Some(by), ..item(format!("bts:{bbl}:{}{}", ns(b.signedM.0), if by - month <= 6.0 { ":near" } else { "" }),
            format!("{} signed a build-to-suit at {a}. Break ground by {}, or it leaves", b.name, month_label(by))) });
    }
    // all the rent you collect, read once and only in a month a tenant is going
    let mut book: Option<f64> = None;
    let mut swept: Vec<String> = Vec::new();
    for h in &holdings {
        let a = addr(s, p, &mut snap, &h.bbl);
        if let Some(o) = h.sale.as_ref().and_then(|x| x.offer.as_ref()) {
            if buyer_gone(s, o) {
                // its firm failed before the closing: there is nothing to accept, the sale is off
                out.push(item(format!("sale-off:{}:{}", h.bbl, ns(o.price.0)), format!("{a}: {} failed. Sale at {} is off", o.from.clone().unwrap_or_else(|| "the buyer".into()), money(o.price.0))));
            } else if o.contract == Some(true) && o.held != Some(true) {
                out.push(Item { soft: Some(true), ..item(format!("contract-close:{}:{}", h.bbl, ns(o.price.0)), format!("{a}: sale signed at {}, closes {}", money(o.price.0), month_label(o.expiresM.0))) });
            } else if o.held != Some(true) && o.retrade.is_none() && h.sale.as_ref().is_some_and(|x| broker_has(s, x, o.price.0)) {
                out.push(Item { soft: Some(true), ..item(format!("for-sale:{}:{}", h.bbl, ns(h.sale.as_ref().unwrap().listedM.0)), format!("{a}: offer {}, countered at asking by your broker", money(o.price.0))) });
            } else {
                out.push(Item { last_m: Some(o.expiresM.0), ..item(format!("offer:{}:{}", h.bbl, ns(o.price.0)), format!("{a}: offer {}. Answer by {}", money(o.price.0), month_label(o.expiresM.0))) });
            }
        }
        // (a bidder that dropped out stays on the list: only those still standing are counted)
        let bids: Vec<_> = h.sale.as_ref().and_then(|x| x.bids.as_ref()).map_or_else(Vec::new, |b| b.iter().filter(|b| b.dropped != Some(true)).collect());
        // (highest first: where the best is still with your broker, they all are)
        let mine = bids.first().is_some_and(|b| !h.sale.as_ref().is_some_and(|x| broker_has(s, x, b.price.0)));
        if mine {
            let top = bids[0];
            let n = bids.len() as f64;
            let mut names: Vec<&str> = bids.iter().map(|b| b.name.as_str()).collect();
            names.sort_unstable();
            out.push(item(format!("sale-bids:{}:{}:{}:{}", h.bbl, top.name, ns(top.price.0), names.join("~")), format!("{} bid{} on {a}, best {} from {}", ns(n), plural(n), money(top.price.0), top.name)));
        }
        // for sale with a broker and no bid on it: one quiet row, the same one for as long as it stands, which never stops the clock
        if let Some(x) = h.sale.as_ref().filter(|x| x.mode == Some(HoldingSaleMode::Marketed) && x.offer.is_none() && !mine && month > x.listedM.0) {
            let for_m = month - x.listedM.0;
            let bid = match bids.first() {
                Some(top) => format!("{} bid{}, best {}, countered at asking by your broker", ns(bids.len() as f64), plural(bids.len() as f64), money(top.price.0)),
                None => format!("no bids{}", x.est.map_or(String::new(), |e| if e.0 > 0.0 { format!(". Broker's estimate of the best bid {}", money(e.0)) } else {
                    format!(". Broker expects no bid today{}", x.near.map_or(String::new(), |n| format!(", the most any firm would offer is {}", money(n.0))))
                })),
            };
            out.push(Item { soft: Some(true), ..item(format!("for-sale:{}:{}", h.bbl, ns(x.listedM.0)), format!("{a}: for sale {} month{} at {}, {bid}", ns(for_m), plural(for_m), money(x.ask.0))) });
        }
        if h.groundLeased != Some(true) {
            for t in &h.tenants {
                // A TENANT ON ITS WAY OUT. One that matters to you (leasingmonth.rs MAJOR_TENANT, the measure a bankruptcy stops the
                // clock by) stops it, once. One with a quarter of the building (autolease.rs is_major_lease) has its row until it is
                // out, any other the month it gives notice. One that has signed elsewhere says so years before its notice.
                let gone = t.leavingFor.as_deref().filter(|x| !x.is_empty() && t.nonRenewM.is_none());
                let told = t.nonRenewM.map(|v| v.0);
                if t.endM.0 > month && (gone.is_some() || told.is_some()) {
                    let (book_rent, space) = match (p, snap.as_mut()) {
                        (Some(p), Some(sn)) => (*book.get_or_insert_with(|| crate::month::leasingmonth::rent_collected(s, p, sn)),
                            crate::month::lots::resolve_rec(p, s, sn, &h.bbl).map_or(0.0, |r| crate::month::autolease::commercial_sf(&r))),
                        _ => (0.0, 0.0),
                    };
                    let major = book_rent > 0.0 && t.rentPsf.0 * t.sf.0 >= crate::month::leasingmonth::MAJOR_TENANT * book_rent;
                    let large = major || space > 0.0 && t.sf.0 >= 0.25 * space;
                    let soft = if major { None } else { Some(true) };
                    let when = if t.endM.0 - month > 12.0 { format!("when its lease ends {}", month_label(t.endM.0)) } else { in_months(t.endM.0 - month) };
                    if let Some(m) = told.filter(|m| *m == month || large) {
                        out.push(Item { soft, ..item(format!("nonrenew:{}:{}:{}:{}", h.bbl, t.name, ns(t.startM.0), ns(m)),
                            format!("{} leaving {a} {when}: {}", t.name, t.nonRenewWhy.clone().unwrap_or_else(|| "renewal declined".into()))) });
                    } else if let Some(why) = gone.filter(|_| large) {
                        out.push(Item { soft, ..item(format!("leaving:{}:{}:{}", h.bbl, t.name, ns(t.startM.0)), format!("{} leaving {a} {when}: {why}", t.name)) });
                    }
                }
                // (one with a row for its leaving has no second one for its lease ending)
                if out.last().is_some_and(|a| a.key == format!("leaving:{}:{}:{}", h.bbl, t.name, ns(t.startM.0))) { continue; }
                let mo_left = t.endM.0 - month;
                if mo_left > 0.0 && mo_left <= 6.0 && t.nonRenewM.is_none() {
                    let covered = s.lois.iter().any(|l| l.bbl == h.bbl && l.kind.as_str() == "renewal"
                        && l.tenantIdx.is_some_and(|i| h.tenants.get(i.0 as usize).is_some_and(|x| x.name == t.name)));
                    if !covered {
                        out.push(Item { soft: if h.autoLease == Some(true) { Some(true) } else { None }, ..item(format!("lease-roll:{}:{}:{}", h.bbl, t.name, ns(t.endM.0)),
                            format!("{} lease at {a} ends {}, {}", crate::month::takeprivate::poss(&t.name), month_label(t.endM.0), in_months(mo_left))) });
                    }
                }
            }
            // (each part due, its price, what replacing it alone leaves over that, and whether it pays beside the others)
            let worn: Vec<(&str, f64, f64, bool)> = match (p, snap.as_mut()) {
                (Some(p), Some(sn)) => crate::month::lots::resolve_rec(p, s, sn, &h.bbl).map_or_else(Vec::new, |rec| {
                    let due = crate::month::devmonth::parts_past_due(s, &rec, h);
                    if due.is_empty() { return Vec::new(); }
                    let mk = crate::month::land::market_kept(&s.econ);
                    let lp = crate::month::value::LandPx::new(&s.econ, mk.as_deref());
                    let hv = crate::month::holding::HoldView::of(h);
                    let now = crate::month::appraise::holding_value_parts(&lp, &rec, &s.econ, &hv, Some(month));
                    let done = crate::month::renovation::counted(s, &lp, &rec, &hv, &now).0;
                    due.into_iter().map(|(id, cost, part)| (id, cost, crate::month::renovation::part_left(s, &lp, &rec, h, part, cost), done >> part & 1 == 1)).collect()
                }),
                _ => Vec::new(),
            };
            if !worn.is_empty() {
                // (one line a building, the same until another part wears out or one is replaced)
                let ids: Vec<&str> = worn.iter().map(|w| w.0).collect();
                let many = ids.len() > 1;
                let names = if many { format!("{} and {}", ids[..ids.len() - 1].join(", "), ids[ids.len() - 1]) } else { ids[0].to_string() };
                let names = format!("{}{}", names[..1].to_uppercase(), &names[1..]);
                let cost: f64 = worn.iter().map(|w| w.1).sum();
                let lose: f64 = worn.iter().filter(|w| w.2 < 0.0 && !w.3).map(|w| w.1).sum();
                let pays = if !many && worn[0].2 < 0.0 && worn[0].3 { "a gain with other parts".to_string() }
                    else if !many { format!("{} after cost {}", if lose > 0.0 { "loss" } else { "gain" }, money(worn[0].2.abs())) }
                    else if lose <= 0.0 { "all at a gain".to_string() } else if lose >= cost { "all at a loss".to_string() } else { format!("{} of it at a loss", money(lose)) };
                out.push(Item { soft: Some(true), cost: Some(cost), lose: Some(lose), ..item(format!("parts-due:{}:{}", h.bbl, ids.join("+")),
                    format!("{names} due at {a}. {} to replace, {pays}", money(cost))) });
            }
            if h.planCutM.map(|v| v.0) == Some(month) {
                out.push(item(format!("capital-plan:{}:{}", h.bbl, ns(h.planCutSinceM.or(h.planCutM).unwrap().0)),
                    format!("No cash for planned repairs at {a}. Condition will decline")));
            }
        }
        if let Some(l) = h.loan.val() {
            if l.maturityM.0 - month <= BALLOON_NOTICE_M && l.maturityM.0 > month {
                let mo = l.maturityM.0 - month;
                let rec = match (p, snap.as_mut()) { (Some(p), Some(sn)) => crate::month::lots::resolve_rec(p, s, sn, &h.bbl), _ => None };
                let workout = s.workouts.as_ref().is_some_and(|w| w.get(&h.bbl).is_some());
                let roll = match (rec.as_ref(), p, snap.as_mut(), dv.as_mut()) {
                    (Some(rec), Some(p), Some(sn), Some(dv)) if !workout => {
                        let lad = crate::month::balloon::balloon_ladder(s, dv, p, sn, h, rec, l.balance.0);
                        let over = if lad.principal >= l.balance.0 { None } else { crate::month::playerloans::over_worth(s, dv, rec, h) };
                        // (`on`: what this building's own purse can pay, as the day will: playerloans.rs settle_maturity)
                        let on = crate::month::credit::fundable_on(s, dv, p, sn, true, &h.bbl);
                        Some((lad, crate::month::credit::fundable_now(s, dv, p, sn, true), on, over))
                    }
                    _ => None,
                };
                let due = format!("{a}: loan due {}, {}", month_label(l.maturityM.0), in_months(mo));
                // (one that will not renew stops the clock a year out, six months out and in its last month)
                let far = if mo > 6.0 { "far" } else { "near" };
                let stage = if mo <= 1.0 { "last" } else { far };
                // what happens on the day, worked out as the day will (playerloans.rs settle_maturity)
                out.push(match roll {
                    None => Item { critical: crit_or_none(mo <= 6.0), ..item(format!("balloon:{}:{stage}:gap", h.bbl), due) },
                    Some((lad, have, on, over)) => {
                        let (bal, lender) = (l.balance.0, lad.product.lender);
                        if let Some((jump, limit)) = crate::month::balloon::over_roll_limit(s, l, &lad) {
                            Item { critical: crit_or_none(mo <= 6.0), ..item(format!("balloon:{}:{stage}:jump", h.bbl),
                                format!("{due}. Best new loan is {}, over your limit of {}, so it will not renew on its own. Refinance, repay or sell", crate::month::balloon::offer_words(l, &lad, jump), fx(limit / 100.0, 2))) }
                        } else if lad.principal >= bal && (lad.principal >= bal + lad.fee || have >= lad.fee) {
                            // (playerloans.rs settle_maturity: what the fee has no cash for goes on the new loan)
                            let cash = min(lad.fee, max(0.0, on) + max(0.0, lad.write - bal));
                            Item { soft: Some(true), renews: Some(Renews { rate_pct: lad.rate_pct, cash }), ..item(format!("balloon:{}:{far}:rolls", h.bbl),
                                format!("{due}. It renews on its own with {lender} at about {}%{} unless you refinance or sell", fx(lad.rate_pct, 2), if lad.product.floating { " floating" } else { "" })) }
                        } else {
                            let gap = max(0.0, bal - lad.principal);
                            // it renews by itself, and what that takes is small beside the money that pays it
                            let by_itself = over.is_none() && lad.principal > lad.fee && min(have, on) >= gap + lad.fee && !worth_a_stop(gap + lad.fee, min(have, on));
                            let words = if let Some(o) = over { crate::month::playerloans::over_worth_words(o).trim_end_matches('.').to_string() }
                                else if gap <= 0.0 { format!("{lender} would renew, but you cannot pay the {} fee", money(lad.fee)) }
                                else if lad.principal > lad.fee && have >= gap + lad.fee {
                                    format!("A renewal today is {} short of the {} owed. That and a {} fee come from {} unless you refinance or sell first", money(gap), money(bal), money(lad.fee), purse_words(s, h))
                                } else if have >= bal { format!("No lender would renew it today. The {} owed comes from {} unless you sell first", money(bal), purse_words(s, h)) }
                                else if lad.principal > 0.0 { format!("A renewal today is {} short of the {} owed. Pay it down, refinance or sell first", money(gap), money(bal)) }
                                else { format!("No lender would renew the {} owed today. Pay it down or sell first", money(bal)) };
                            if by_itself { Item { soft: Some(true), renews: Some(Renews { rate_pct: lad.rate_pct, cash: gap + lad.fee }), ..item(format!("balloon:{}:{far}:rolls", h.bbl), format!("{due}. {words}")) } }
                            else { Item { critical: crit_or_none(mo <= 6.0), ..item(format!("balloon:{}:{stage}:gap", h.bbl), format!("{due}. {words}")) } }
                        }
                    }
                });
            }
            if l.sweep { swept.push(h.bbl.clone()); }
            let ms = l.arrearsMs.map_or(0.0, |v| v.0);
            // (once the lender has opened a default file, the file's own row says what is due and by when)
            let file = s.workouts.as_ref().and_then(|w| w.get(&h.bbl));
            if ms > 0.0 && file.is_none_or(|w| w.junior == Some(true)) {
                // (a mezzanine lender that has filed sells the building for both loans: playerloans.rs first_may_open)
                let then = match file.filter(|w| w.stage == WorkoutStage::Foreclosure) {
                    Some(w) => format!("{} auction settles it too", crate::month::takeprivate::poss(&w.lender)),
                    None => format!("{} opens a default file after 3", crate::month::playerloans::loan_lender(l)),
                };
                out.push(Item { critical: Some(true), ..item(format!("arrears:{}:{}", h.bbl, ns(ms)),
                    format!("{a}: {} loan payment{} missed. {then}", ns(ms), plural(ms))) });
            }
        }
        if let Some(m) = h.mezz.as_ref().and_then(|m| m.val()) {
            if m.balance.0 > 0.0 && !s.workouts.as_ref().is_some_and(|w| w.get(&h.bbl).is_some()) {
                let holder = m.holder.clone().unwrap_or_else(|| "Cordage Debt Partners".into());
                let ar = m.arrearsMs.map_or(0.0, |v| v.0);
                if ar > 0.0 {
                    out.push(Item { critical: Some(true), ..item(format!("mezz-arrears:{}:{}", h.bbl, ns(ar)),
                        format!("{a}: {} mezzanine payment{} missed. {holder} opens a default file after 3", ns(ar), plural(ar))) });
                }
                let mo = m.maturityM.0 - month;
                if mo > 0.0 && mo <= 12.0 {
                    let avail = match (p, snap.as_mut(), dv.as_mut()) { (Some(p), Some(sn), Some(dv)) => crate::month::credit::fundable_now(s, dv, p, sn, true), _ => s.cash.0 };
                    let rec = match (p, snap.as_mut()) { (Some(p), Some(sn)) => crate::month::lots::resolve_rec(p, s, sn, &h.bbl), _ => None };
                    let over = match (rec.as_ref(), dv.as_mut()) { (Some(rec), Some(dv)) => crate::month::playerloans::over_worth(s, dv, rec, h), _ => None };
                    let covered = avail >= m.balance.0 && over.is_none();
                    out.push(Item { soft: Some(covered), last_m: Some(m.maturityM.0), ..item(format!("mezz-balloon:{}:{}", h.bbl, if covered { "paid" } else { "short" }),
                        format!("{a}: mezzanine loan due {}, {} to {holder}. {}", month_label(m.maturityM.0), money(m.balance.0), if let Some(o) = over { crate::month::playerloans::over_worth_words(o).trim_end_matches('.').to_string() } else if covered { "Covered by cash and line of credit".into() } else { "More than your cash and line of credit".into() })) });
                }
            }
        }
        if let Some(d) = h.wentDark.as_ref().filter(|d| d.q.0 == month) {
            out.push(Item { soft: Some(true), ..item(format!("tenant-dark:{}:{}", h.bbl, ns(month)),
                format!("{} bankrupt and out of {a} before lease end: {}k sf, {}% of the building, now vacant", d.name, ns(round(d.sf.0 / 1000.0)), ns(round(d.share.0 * 100.0)))) });
        }
        if let Some(l) = h.loan.val().filter(|l| l.renewedM.map(|v| v.0) == Some(month)) {
            out.push(Item { soft: Some(true), ..item(format!("renewed:{}:{}", h.bbl, ns(month)),
                format!("{a}: loan renewed with {} at {}%, due {}", crate::month::playerloans::loan_lender(l), fx(l.ratePct.0, 2), month_label(l.maturityM.0))) });
        }
    }
    if !swept.is_empty() {
        swept.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
        let breach = |b: &str| s.holdings.get(b).and_then(|h| h.loan.val()).and_then(|l| l.breachMs).map_or(0.0, |v| v.0);
        let newest = swept.iter().skip(1).fold(swept[0].clone(), |a, b| if breach(b) < breach(&a) { b.clone() } else { a });
        let label = if swept.len() == 1 { format!("{}: loan covenant breach. Lender is sweeping cash flow", addr(s, p, &mut snap, &swept[0])) } else {
            let names: Vec<String> = swept.iter().take(4).map(|b| addr(s, p, &mut snap, b)).collect();
            format!("{} buildings in loan covenant breach, lenders sweeping cash flow: {}{}", swept.len(), names.join(", "), if swept.len() > 4 { format!(" and {} more", swept.len() - 4) } else { String::new() })
        };
        out.push(item(format!("sweep:{newest}"), label));
    }
    if let Some(fc) = s.facility.as_ref() {
        let mo = fc.maturityM.0 - month;
        if mo <= 12.0 && mo > 0.0 {
            out.push(Item { critical: crit_or_none(mo <= 6.0), ..item(format!("facility-balloon:{}", if mo > 6.0 { "far" } else { "near" }),
                format!("Portfolio facility with {} due {}, {}{}", fc.lender, month_label(fc.maturityM.0), in_months(mo),
                    s.debtPolicy.as_ref().and_then(|d| d.rollMaxJumpBp).map_or(String::new(), |v| format!(". It renews on its own only if the rate rises by {} points or less", fx(v.0 / 100.0, 2))))) });
        }
        if fc.sweep == Some(true) || fc.breachedSince.is_some() {
            out.push(item("facility-sweep".into(), format!("Portfolio facility covenant breach: {} is sweeping cash flow from every pledged building to pay down the loan", fc.lender)));
        }
        let ms = fc.arrearsMs.map_or(0.0, |v| v.0);
        if ms > 0.0 {
            out.push(Item { critical: Some(true), ..item(format!("facility-arrears:{}", ns(ms)),
                format!("Portfolio facility with {}: {} month{} of payments missed, {} buildings pledged", fc.lender, ns(ms), plural(ms), fc.bbls.len())) });
        }
        use crate::month::facility as fy;
        let n = fc.bbls.len();
        match (fy::sale_month(fc), fc.noticedM) {
            (Some(sale), _) => out.push(Item { critical: Some(true), ..item(format!("facility-accel:{}", ns(fc.accelM.map_or(0.0, |v| v.0))),
                format!("{} filed to foreclose on the portfolio facility. All {n} buildings are sold {}, {}, unless you {}", fc.lender, month_label(sale), in_months(max(0.0, sale - month)),
                    if fc.accelWhy == Some(crate::state::types::FacilityAccelWhy::Arrears) { format!("pay the ${}M in arrears", fx(fy::behind(fc) / 1e6, 1)) } else { format!("repay ${}M or refinance with another lender", fx(fc.balance.0 / 1e6, 1)) })) }),
            (None, Some(nm)) => out.push(Item { critical: Some(true), ..item(format!("facility-called:{}", ns(nm.0)),
                format!("{} called the portfolio facility. Refinance or pay ${}M {}, or it forecloses on all {n} buildings",
                    fc.lender, fx(fc.balance.0 / 1e6, 1), within(max(0.0, fy::HOLDOVER_M - (month - nm.0))))) }),
            _ => {}
        }
        if fc.renewedM.map(|v| v.0) == Some(month) {
            out.push(Item { soft: Some(true), ..item(format!("facility-renewed:{}", ns(month)), format!("{} renewed the portfolio facility at {}%, due {}", fc.lender, fx(fc.ratePct.0, 2), month_label(fc.maturityM.0))) });
        }
    }
    let devs: Vec<(String, f64, Option<f64>)> = s.developments.0.iter().map(|(_, d)| (d.bbl.clone(), d.lastCapitalCall.map_or(0.0, |v| v.0), d.lastCapitalCallM.map(|v| v.0))).collect();
    for (bbl, n, cm) in devs {
        if cm == Some(month) && n > 0.0 {
            let amt = if n >= 1_000_000.0 { format!("${}M", fx(n / 1_000_000.0, 2)) } else { format!("${}K", ns(round(n / 1000.0))) };
            let a = addr(s, p, &mut snap, &bbl);
            out.push(item(format!("capital-call:{bbl}:{}", ns(month)), format!("{a}: {amt} construction capital call paid this month")));
        }
    }
    // A JOB GOING WRONG: a lender that has stopped paying for it, for as long as nobody else does, and each setback the
    // month it comes. They were in the news alone, which no page shows, and the cash went without a word.
    let jobs: Vec<Development> = s.developments.0.iter().filter(|(_, d)| s.holdings.get(&d.bbl).is_some()).map(|(_, d)| d.clone()).collect();
    for d in &jobs {
        let a = addr(s, p, &mut snap, &d.bbl);
        if d.repudiatedM.is_some() {
            let lender = d.lender.clone().unwrap_or_else(|| "The construction lender".into());
            let room = max(0.0, (d.commitment.0 - d.interestReserve.0) - (d.drawn.0 - d.reserveUsed.0));
            let next = d.replaceM.map_or(month + 1.0, |v| max(v.0, month + 1.0));
            out.push(Item { critical: Some(true), ..item(format!("job-lender:{}", d.bbl),
                format!("{lender} failed and stopped paying for {a}. You pay the {} it still owed, and interest. Another lender may take over from {}", money(room), month_label(next))) });
        }
        if d.relentM.map(|v| v.0) == Some(month) {
            // what is left to build, past the new loan and the equity you planned, is yours
            let left = max(0.0, d.costTotal.0 - d.buildSpent.map_or(0.0, |v| v.0));
            let have = max(0.0, (d.commitment.0 - d.interestReserve.0) - (d.drawn.0 - d.reserveUsed.0)) + max(0.0, d.equityBudget.0 - d.equitySpent.0) + d.equityPrefunded.map_or(0.0, |v| v.0);
            let more = round(left - have);
            out.push(Item { critical: crit_or_none(more >= 1000.0), ..item(format!("job-loan:{}:{}", d.bbl, ns(month)), format!("{a}: {} took over the construction loan, {} at {}%{}",
                d.lender.clone().unwrap_or_default(), money(d.commitment.0), fx(d.ratePct.0, 2), if more >= 1000.0 { format!(". It leaves {} more for you to pay", money(more)) } else { String::new() })) });
        }
        // (the latest that cost you money or a quarter stays until the building opens or it is put off: it was gone the month after)
        let latest = d.setbackLog.iter().flatten().filter(|x| x.m.0 <= month && setback_stops(x)).map(|x| x.m.0).fold(f64::NEG_INFINITY, max);
        for x in d.setbackLog.iter().flatten().filter(|x| x.m.0 == month || x.m.0 == latest && setback_stops(x)) {
            let (cost, yours, late) = (x.cost.map_or(0.0, |v| v.0), x.overrun.map_or(0.0, |v| v.0), x.months.map_or(0.0, |v| v.0));
            let what = match x.kind.as_str() { "sub" => format!("{a}: subcontractor failed, {} to replace it", money(cost)), "delay" => format!("{a}: weather and inspections"),
                "gc" => format!("{a}: general contractor failed, another takes over"), "bid" => format!("{a}: bids {} over the estimate", money(cost)), "retender" => format!("{a}: replacement contractor costs {} more", money(cost)), _ => format!("{a}: change orders of {}", money(cost)) };
            let pays = if yours > 0.0 { format!(", {} over the contingency and yours to pay", money(yours)) } else if cost > 0.0 { ", covered by the contingency".into() } else { String::new() };
            let when = if late > 0.0 { format!(". Opens {} month{} later, {}", ns(late), plural(late), month_label(d.deliverM.0)) } else { String::new() };
            // a cost that hurts is red; the others that matter stop the clock all the same
            let big = x.m.0 == month && yours > 0.05 * max(1.0, s.cash.0);
            let stops = big || setback_stops(x);
            out.push(Item { critical: crit_or_none(big), soft: if stops { None } else { Some(true) }, ..item(format!("job-setback:{}:{}:{}", d.bbl, x.kind.as_str(), ns(x.m.0)), format!("{what}{pays}{when}")) });
        }
    }
    // WHAT YOUR JOBS STILL TAKE FROM YOU, AGAINST WHAT YOU HAVE. Short of it the bills go on, your cash goes below zero and
    // six months later the job is a receiver's: said while there is still time to sell or borrow.
    let own_left = |d: &Development| {
        let left = max(0.0, d.costTotal.0 - d.buildSpent.map_or(0.0, |v| v.0) - d.equityPrefunded.map_or(0.0, |v| v.0));
        let loan = if d.repudiatedM.is_some() { 0.0 } else { max(0.0, (d.commitment.0 - d.interestReserve.0) - (d.drawn.0 - d.reserveUsed.0)) };
        round(max(0.0, left - loan))
    };
    let mine: Vec<&Development> = jobs.iter().filter(|d| !crate::month::credit::fund_purse(s, s.holdings.get(&d.bbl)) && own_left(d) > 0.0).collect();
    let need = mine.iter().fold(0.0, |a, d| a + own_left(d));
    if let (true, Some(p), Some(sn), Some(dv)) = (need > max(0.0, s.cash.0), p, snap.as_mut(), dv.as_mut()) {
        let have = max(0.0, crate::month::credit::fundable_now(s, dv, p, sn, true));
        if need > have {
            let what = if mine.len() == 1 { format!("{} needs", addr(s, Some(p), &mut snap, &mine[0].bbl)) } else { format!("Your {} jobs need", mine.len()) };
            out.push(Item { critical: Some(true), ..item("job-short".into(), format!("{what} {} more of your cash to finish. Cash and credit {}", money(need), money(have))) });
        }
    }
    let workouts: Vec<Workout> = s.workouts.as_ref().map(|w| w.0.iter().map(|(_, x)| x.clone()).collect()).unwrap_or_default();
    for w in &workouts {
        let stage = w.stage.as_str();
        let servicing = w.servicing == Some(true);
        let a = addr(s, p, &mut snap, &w.bbl);
        // (playerworkout.rs comes_to_a_head: the one date, as the pages have it)
        let head = match (p, snap.as_mut(), dv.as_mut()) {
            (Some(p), Some(sn), Some(dv)) => crate::month::playerworkout::comes_to_a_head(s, dv, p, sn, &w.bbl),
            _ => None,
        }.unwrap_or(crate::month::playerworkout::Head { m: Some(w.saleM.filter(|_| stage == "foreclosure").unwrap_or(w.decideM).0), pays: false, monthly: 0.0 });
        let left = head.m.map_or(f64::INFINITY, |m| max(0.0, m - month));
        // WHILE THE PAYMENTS ARE MET IT DOES NOT FILE: the row said "within 1 month" for seven months running
        let waits = stage == "notice" && !servicing && (head.pays || head.m.is_none());
        let before = |m: f64| month_label(m - 1.0);
        let was = w.wasSaleM.filter(|m| Some(*m) != w.saleM).map_or(String::new(), |m| format!(", moved from {}", month_label(m.0)));
        // its tests pass again: nothing to pay, and the lender closes the file after two quarters (the month it opens is news all the same)
        let passes = stage == "notice" && w.cause == WorkoutCause::Covenant && w.cure.0 <= 0.0 && w.startM.0 < month;
        let label = if passes { format!("{a}: the loan passes its tests. {} closes the file after 2 good quarters", w.lender) } else if stage == "foreclosure" { format!("{} is foreclosing on {a}. Auction {}{was}", w.lender, month_label(head.m.unwrap_or(w.decideM.0))) }
            else if stage == "forbearance" { format!("{}: loan on {a} extended to {}. {} due then", w.lender, month_label(w.decideM.0), money(w.cure.0)) }
            else if servicing { format!("{a}: loan in default, payments current ({} months paid)", ns(w.servicedMs.map_or(0.0, |v| v.0))) }
            else if waits {
                match head.m {
                    Some(m) => format!("{}: {} past due on {a}. Repay, refinance or sell by {}, or it can foreclose. Sooner if a payment is missed", w.lender, money(w.cure.0), before(m)),
                    None => format!("{} wants {} {} on {a}. It forecloses if a payment is missed", w.lender, money(w.cure.0), if w.cause == WorkoutCause::Arrears { "of missed payments" } else { "paid down" }),
                }
            }
            else { format!("{}: {} due on {a} by {}, or it can foreclose", w.lender, money(w.cure.0), head.m.map_or_else(|| month_label(month), before)) };
        // still on file the month before: he asked to be asked, or his firm cannot pay it. He is stopped once more
        let last = stage == "foreclosure" && left <= 1.0;
        let late = waits && left <= 1.0;
        let label = if last { format!("{label}. Pay {} to keep it", money(w.cure.0)) } else { label };
        out.push(Item { critical: crit_or_none(!passes && (stage == "foreclosure" || !servicing)), soft: crit_or_none(passes), ..item(format!("workout:{}:{stage}{}{}", w.bbl, if passes { ":passes" } else if servicing { ":paying" } else if waits { ":met" } else { "" }, if last || late && !passes { ":last" } else { "" }), label) });
    }
    let talks: Vec<Talks> = s.talks.as_ref().map(|t| t.0.iter().map(|(_, x)| x.clone()).collect()).unwrap_or_default();
    for t in &talks {
        let idle_m = max(0.0, month - t.openedM.0);
        let idle = if idle_m <= 0.0 { "Talks opened this month".to_string() } else { format!("Talks open {} month{}", ns(idle_m), plural(idle_m)) };
        let a = addr(s, p, &mut snap, &t.bbl);
        let row = if t.agreed == Some(true) {
            let price = t.agreedPrice.unwrap_or(t.theirPrice).0;
            // what it earns and how full it is beside the day the price was agreed, once that has moved (0.5%, as month/buy.rs loan_since_agreed), and one stop a tenant that has gone since
            let was_now = t.incomeThen.as_ref().and_then(|w| Some((w, crate::month::buy::income_on_paper(s, p?, &t.bbl, price)?)));
            let moved = was_now.as_ref().filter(|(w, now)| (now.0 - w.noi.0).abs() > 0.005 * max(1.0, w.noi.0.abs())).map_or(String::new(), |(w, now)|
                format!(". NOI {}, {} when agreed. {}% occupied, was {}%", money(now.0), money(w.noi.0), ns(round(now.1 * 100.0)), ns(round(w.occ.0 * 100.0))));
            let rows = out.len();
            if let Some((w, now)) = &was_now {
                for name in &w.tenants {
                    let here = now.2.iter().find(|x| x.name == *name);
                    if here.is_some_and(|x| !crate::month::buy::leaving(x)) { continue; }
                    let how = here.map_or("has left".to_string(), |x| format!("is leaving {}", in_months(x.endM.0 - month)));
                    out.push(item(format!("contract-tenant:{}:{name}", t.bbl), format!("Under contract, {a}: {name} {how}{moved}")));
                }
            }
            item(format!("contract:{}", t.bbl), format!("{a}: price agreed at {}. Close by {} or lose the deposit{}", money(price), month_label(t.closeByM.map_or(month + 1.0, |v| v.0) - 1.0), if out.len() > rows { "" } else { &moved }))
        } else if crate::month::tapetalk::neg(s, &crate::month::tapetalk::player_neg_id(&t.bbl)).is_some_and(|n| n.calledM.is_some_and(|m| m.0 == month)) {
            Item { last_m: Some(month), ..item(format!("talks:{}:best", t.bbl), format!("{a}: {} has another offer and asks for your best this month. Your offer is {}", t.sellerName, money(t.yourPrice.0))) }
        } else {
            item(format!("talks:{}:{}", t.bbl, ns(t.theirPrice.0)), format!("{a}: {} asks {}{}. {idle}", t.sellerName, money(t.theirPrice.0), if t.r#final == Some(true) { ", final" } else { "" }))
        };
        out.push(row);
    }
    // A SWAP HAS A ROW FROM THE DAY IT OPENS: its tax was in no list and no forecast until two months before it was taken.
    // Two months out its key changes, and it stops the clock.
    for ex in &s.exchanges {
        let far = ex.deadlineM.0 - month > 2.0;
        // (a small tax is a row, and a line the month it is taken. Its key is the far one's, so it is new if it grows large)
        let stops = !far && worth_a_stop(crate::month::sale::exchange_tax_at_risk(ex), s.cash.0);
        let what = ex.what.clone().unwrap_or_default();
        out.push(Item { soft: if stops { None } else { Some(true) }, ..item(format!("exchange{}:{}:{what}", if stops { "" } else { "-open" }, ns(ex.deadlineM.0)), format!("1031 exchange{}: buy {} of property by {} or owe {} of tax",
            if what.is_empty() { String::new() } else { format!(" ({what})") }, money(max(0.0, ex.minPrice.0 - ex.replaced.map_or(0.0, |v| v.0))), month_label(ex.deadlineM.0),
            money(crate::month::sale::exchange_tax_at_risk(ex)))) });
    }
    for o in s.noteOffers.iter().flatten() {
        out.push(Item { last_m: Some(o.expiresM.0 - 1.0), ..item(format!("note:{}", o.id), format!("{} is selling its loan on {} at {} cents on the dollar", o.lender, o.address, fx(100.0 * o.askPct.0, 0))) });
    }
    for a in s.privateAsks.iter().flatten() {
        out.push(Item { last_m: Some(a.expiresM.0 - 1.0), ..item(format!("private-ask:{}", a.id),
            format!("{} loan request on {} at {}%. Answer by {}", a.rivalName, a.address, fx(a.ratePct.0, 1), month_label(a.expiresM.0 - 1.0))) });
    }
    for q in s.privateBorrowQuotes.iter().flatten() {
        out.push(item(format!("private-borrow:{}", q.id),
            format!("{} loan offer on {} at {}%. Open while the loan is due", q.lenderName, q.address, fx(q.ratePct.0, 1))));
    }
    for pf in s.portfolios.iter().flatten() {
        if pf.player == Some(true) { continue; }
        let who = pf.sellerLender.clone().unwrap_or_else(|| "A seller".into());
        let disc = if pf.gross.0 > 0.0 { fx((1.0 - pf.ask.0 / pf.gross.0) * 100.0, 0) } else { "0".into() };
        out.push(item(format!("street-book:{}", pf.id), if pf.reo == Some(true) {
            format!("{who} is selling {} bank-owned buildings together for ${}M, {disc}% under appraised value", pf.bbls.len(), fx(pf.ask.0 / 1e6, 1))
        } else { format!("{}-building package for sale at ${}M", pf.bbls.len(), fx(pf.ask.0 / 1e6, 1)) }));
    }
    if let Some(o) = s.takePrivate.as_ref().and_then(|t| t.offer.as_ref()) {
        if month <= o.expiresM.0 {
            // what you get, and today's price: the board's own quote, which is what the firm's page asks
            let q = p.and_then(|p| crate::month::takeprivate::quote_now(s, p, &o.firmId));
            let ask = q.as_ref().map_or(o.ask.0, |q| q.ask);
            let land = q.as_ref().map_or(0, |q| q.deed_rows.iter().filter(|r| r.3).count());
            let sites = q.as_ref().map_or(0, |q| q.deed_rows.iter().filter(|r| r.3 && crate::month::takeprivate::job_on(s, &o.firmId, &r.0).is_some()).count());
            let blds = q.as_ref().map_or_else(|| s.rivals.iter().find(|r| r.id == o.firmId).map_or(0, |r| r.bbls.len()), |q| q.deeds - land);
            let n = |k: usize, one: &str| format!("{k} {one}{}", if k == 1 { "" } else { "s" });
            let own: Vec<String> = [(blds, "building"), (sites, "building project"), (land - sites, "vacant lot")].iter().filter(|x| x.0 > 0).map(|x| n(x.0, x.1)).collect();
            let holds = match own.split_last() { None => "which owns no buildings".into(), Some((l, [])) => l.clone(), Some((l, rest)) => format!("{} and {l}", rest.join(", ")) };
            out.push(Item { last_m: Some(o.expiresM.0), ..item(format!("take-private:{}:{}", o.firmId, ns(o.m.0)),
                format!("{} board will sell you the company, {}, for about {}. Answer by {}", crate::month::takeprivate::poss(&o.name),
                    holds, money(ask), month_label(o.expiresM.0))) });
        }
    }
    for b in s.takePrivate.iter().filter_map(|t| t.lapsed.as_ref()).flatten() {
        if !crate::month::takeovers::open_again(b, month) || !s.rivals.iter().any(|r| r.id == b.firmId && r.failedM.is_none()) { continue; }
        // (only while its board will hear from you: a firm worth no more than its debt has nothing to sell)
        if !p.and_then(|p| crate::month::takeprivate::quote_now(s, p, &b.firmId)).is_some_and(|q| q.available) { continue; }
        out.push(item(format!("take-private:{}:{}:open", b.firmId, ns(b.m.0)),
            format!("{} withdrew its ${} bid for {}: {}. You can offer again", b.by, crate::fmt::to_locale_string(round(b.price.0)), b.name, b.why.as_deref().unwrap_or(""))));
    }
    for n in s.notes.iter().flatten() {
        if n.perf.as_str() == "nonperforming" && n.filedM.is_none() {
            if let Some(told) = n.toldM { out.push(item(format!("npl:{}:{}", n.id, ns(told.0)), format!("{} defaulted on the loan you hold on {}", n.obligor, n.address))); }
        }
    }
    // (the count is kept from the last month the line was over, and stays once the line is paid off in full: month/loc.rs)
    if crate::month::loc::over_months(s) > 0.0 { out.push(item("line-over".into(), "Line of credit balance is over its limit. Pay it down or the lender takes your free cash".into())); }
    if s.cash.0 < 0.0 {
        let ms = s.insolventMs.0;
        // said when it starts and once more in the last month: one line stood for five months and then a building was gone
        let owns = s.holdings.0.iter().any(|(_, h)| !crate::month::credit::fund_purse(s, Some(h)));
        out.push(Item { critical: Some(true), ..item(format!("cash{}", if ms >= 5.0 { ":last" } else { "" }),
            if owns && crate::month::insolvency::nothing_to_take(s) { format!("Cash below zero, and no building your creditors would gain by taking. The game ends {} unless you raise cash", in_months(crate::month::insolvency::end_in(s))) }
            else if owns { format!("Cash below zero. Sell or refinance {}, or creditors take your buildings", within(6.0 - ms)) }
            else { format!("Cash below zero and no buildings of your own. The game ends {} unless you raise cash", in_months(6.0 - ms)) }) });
    } else if let Some((left, short)) = on_the_line(s, p, snap.as_mut(), dv.as_mut()) {
        // YOUR BILLS ARE PAID WITH BORROWED MONEY: the line covers a month's shortfall without a word, and the day it is
        // full your loans go unpaid. Said when it starts, and once more with 3 months left.
        let mo = (left / short).floor();
        // (years of room are no emergency: it stands on the list and stops nothing until a year is left)
        out.push(Item { critical: crit_or_none(mo <= 12.0), ..item(format!("cash-line{}", if mo <= 3.0 { ":last" } else if mo <= 12.0 { ":year" } else { "" }),
            // (one quiet month's draw says nothing of years ahead: past two of them the figure is what is left and what a month took)
            format!("Your cash is spent and your line of credit pays the bills. {} left on it, {}{}/mo", money(left),
                if mo < 1.0 { "less than 1 month at ".to_string() } else if mo > 24.0 { "drawn at ".into() } else { format!("about {} month{} at ", ns(mo), plural(mo)) }, money(short))) });
    } else {
        let mut monthly = 0.0;
        for (_, h) in s.holdings.0.iter() {
            if crate::month::credit::fund_purse(s, Some(h)) { continue; }
            monthly += loan_pmt(&h.loan) + mezz_pmt(h);
        }
        monthly += s.facility.as_ref().map_or(0.0, |f| f.monthlyPmt.0) + (s.loc.balance.0 * crate::month::pricing::loc_rate(s)) / 100.0 / 12.0;
        // (debt service draws the line when cash is out, so what is free on it is cover: a firm that had just paid $324K down on
        // it, with $2.4M free, was stopped for being short)
        let free = match (p, snap.as_mut(), dv.as_mut()) { (Some(p), Some(sn), Some(dv)) => max(0.0, crate::month::credit::loc_available(s, dv, p, sn)), _ => parked_on_line(s) };
        if monthly > 0.0 && s.cash.0 + free < monthly * 3.0 {
            out.push(item("cash-runway".into(), if free > 0.0 { "Cash and available credit cover less than 3 months of debt service".into() } else { "Cash covers less than 3 months of debt service".into() }));
        }
    }
    {
        let (mut committed, mut vehicle) = (0.0, 0.0);
        for l in &s.lois {
            let h = s.holdings.get(&l.bbl);
            // (your own part of it: what a partner or the fund pays of a deed you share is theirs)
            if crate::month::signing::vehicle_signs(s, h) { vehicle += crate::month::signing::loi_signing_cash(l); } else { committed += crate::month::signing::signing_need(s, l); }
        }
        if vehicle > 0.0 && crate::month::signing::vehicle_purse(s) - vehicle < crate::month::fund::fund_reserve(s) {
            out.push(item("ti-book-fund".into(), format!("Signing every open LOI on fund buildings costs {}, more than the fund can spend above its reserve", money(vehicle))));
        }
        let parked_cash = match (p, snap.as_mut(), dv.as_mut()) { (Some(p), Some(sn), Some(dv)) => min(parked_on_line(s), crate::month::credit::loc_available(s, dv, p, sn)), _ => 0.0 };
        // (one letter alone says its own cost, two rows up)
        if committed > 0.0 && s.lois.len() > 1 && s.cash.0 + parked_cash - committed < operating_reserve(s) {
            // the whole bill (commissions too), as each letter shows it
            let bill = s.lois.iter().map(|l| crate::month::signing::signing_bill(s, l)).filter(|b| !b.fund).fold(0.0, |a, b| a + max(0.0, b.now + b.later));
            out.push(Item { soft: Some(true), ..item("ti-book".into(), format!("Signing every open LOI costs {}, cash {}", money(bill), money(max(0.0, s.cash.0 + parked_cash)))) });
        }
    }
    if s.gameOver.val().is_some() { out.push(item("over".into(), "Game over".into())); }
    let (mut c, rest): (Vec<Item>, Vec<Item>) = out.into_iter().partition(|a| a.critical == Some(true));
    c.extend(rest);
    c
}

/// sim.ts StopRuleData: the stop rule as data.
#[derive(Clone, Debug, Serialize, Deserialize, Default)]
pub struct StopRule {
    /// the cards already seen and put off (absent: none given)
    #[serde(default, skip_serializing_if = "Option::is_none")] pub seen: Option<Vec<String>>,
    /// the docket's keys when the run began
    pub before: Vec<String>,
    /// the dated items already due when the run began
    #[serde(rename = "dueAtStart")] pub due_at_start: Vec<String>,
    /// GameState.clockStops when the run began
    #[serde(default, skip_serializing_if = "Option::is_none")] pub mode: Option<String>,
    /// the alerts that stop the clock already raised when the run began
    #[serde(rename = "swansBefore")] pub swans_before: Vec<f64>,
    /// contracts to buy with a deposit down: the building, and the month the deposit goes if it has not closed
    #[serde(default, skip_serializing_if = "Vec::is_empty")] pub deposits: Vec<(String, f64)>,
    /// tax-free swaps with a tax at risk worth a card: the building sold, and the month the tax is taken
    #[serde(default, skip_serializing_if = "Vec::is_empty")] pub swaps: Vec<(String, f64)>,
}
/// The alerts that take the screen (ui/panels/modals.tsx alertTakesScreen) and have no row of their own to stop for. A ground lease
/// signed has a card unless the player muted them (the page has `muted:ground` seen then).
fn alert_stops(a: &Alert, seen: Option<&Vec<String>>) -> bool {
    matches!(a.kind.as_str(), "swan" | "fed") || a.stops == Some(true) || a.kind.as_str() == "ground" && !seen.is_some_and(|x| x.iter().any(|k| k == "muted:ground"))
}

/// A CARD THAT IS PUT UP STOPS THE RUN IN ITS OWN MONTH. What the page raises a card for (state/store.ts landed and yearTold,
/// state/moneyCards.ts eventsBetween) and no row or alert says: read off the month reached, so the run ends there and not
/// months later on something else, with the card about the past. A fund that had raised its money bought nothing for nine months that way.
/// A new card on the page needs its line here.
fn card_of_month(rule: &StopRule, s: &GameState, p: Option<&P>) -> Option<Item> {
    let month = s.month.0;
    let now = |m: Option<crate::state::JsNum>| m.is_some_and(|v| v.0 == month);
    let mut snap: Option<TownSnap> = p.map(|p| TownSnap::new(s, p));
    let fund = s.fund.as_ref().and_then(|f| f.val());
    if let Some(over) = s.fundHistory.iter().flatten().find(|x| x.closedM.0 == month) {
        return Some(item(format!("fund-over:{}", ns(over.raisedM.0)), "Your fund has ended".into()));
    }
    if let Some(f) = fund.filter(|f| f.settled != Some(true)) {
        if f.raisedM.0 == month { return Some(item(format!("fund-raised:{}", ns(month)), format!("Your fund has raised {}. It can buy until {}", money(f.size.0), month_label(f.investEndM.0)))); }
        if now(f.lpEndedM) { return Some(item(format!("fund-stop:{}", ns(month)), "Investors ended your fund's buying".into())); }
    }
    if s.raiseLost.as_ref().is_some_and(|x| x.m.0 == month) { return Some(item(format!("no-fund:{}", ns(month)), "Your fund raise failed".into())); }
    let sold: Vec<&Exit> = s.exits.iter().filter(|e| e.soldM.0 == month && e.forced != Some(true) && e.takenBy.is_none()).collect();
    if let Some(e) = sold.first() {
        return Some(item(format!("sold:{}:{}", e.bbl, ns(month)), if sold.len() == 1 { format!("{} sold at {}", e.address, money(e.price.0)) }
            else { format!("{} buildings sold at {}", sold.len(), money(sold.iter().fold(0.0, |a, e| a + e.price.0))) }));
    }
    if let Some((bbl, _)) = rule.deposits.iter().find(|(b, m)| *m == month && s.holdings.get(b).is_none() && !s.talks.as_ref().is_some_and(|t| t.get(b).is_some_and(|t| t.agreed == Some(true)))) {
        return Some(item(format!("deposit-lost:{bbl}:{}", ns(month)), format!("{}: contract ran out, deposit lost", addr(s, p, &mut snap, bbl))));
    }
    if let Some((what, _)) = rule.swaps.iter().find(|(_, m)| *m == month) {
        return Some(item(format!("swap-over:{}", ns(month)), format!("1031 exchange{} ran out, tax paid", if what.is_empty() { String::new() } else { format!(" for {what}") })));
    }
    if let Some(b) = s.beaten.iter().flatten().find(|b| b.m.0 == month) {
        return Some(item(format!("outbid:{}:{}", b.bbl, ns(month)), format!("{}: {} bought it for {}", addr(s, p, &mut snap, &b.bbl), b.firm, money(b.theirs.0))));
    }
    if let Some(e) = s.exits.iter().find(|e| e.resold.as_ref().is_some_and(|r| r.m.0 == month)) {
        return Some(item(format!("resold:{}:{}", e.bbl, ns(month)), format!("{} resold, {} over its debt paid to you", e.address, money(e.resold.as_ref().map_or(0.0, |r| r.cash.0)))));
    }
    if let Some(g) = s.goal.as_ref().filter(|g| now(g.doneM) || now(g.failedM)) {
        return Some(item(format!("goal:{}", ns(month)), format!("Goal {}: {}", if g.doneM.is_some() { "met" } else { "missed" }, g.label.as_deref().unwrap_or("your goal"))));
    }
    None
}

/// sim.ts stopRuleData.
pub fn stop_rule(s: &mut GameState, p: Option<&P>, seen: Option<Vec<String>>) -> StopRule {
    let start = attention_items(s, p);
    let month = s.month.0;
    let waits = waiting_letters(s);
    let swans_before = s.alerts.iter().flatten().filter(|a| alert_stops(a, seen.as_ref())).map(|a| a.id.0).collect();
    StopRule {
        seen,
        // (a tenant weighing your counter has nothing to ask of you: its answer is new when it comes)
        before: start.iter().filter(|a| !waits.contains(&a.key)).map(|a| a.key.clone()).collect(),
        due_at_start: start.iter().filter(|a| a.last_m.is_some_and(|l| month >= l)).map(|a| a.key.clone()).collect(),
        mode: s.clockStops.as_ref().map(|m| m.as_str().to_string()),
        swans_before,
        deposits: s.talks.iter().flat_map(|t| t.0.iter()).filter(|(_, t)| t.agreed == Some(true) && t.deposit.is_some_and(|d| d.0 > 0.0))
            .map(|(b, t)| (b.to_string(), t.closeByM.map_or(t.openedM.0 + crate::month::tables::CLOSE_WINDOW_M, |v| v.0))).collect(),
        swaps: s.exchanges.iter().filter(|x| worth_a_stop(crate::month::sale::exchange_tax_at_risk(x), s.cash.0)).map(|x| (x.what.clone().unwrap_or_default(), x.deadlineM.0 + 1.0)).collect(),
    }
}
/// The rows of letters whose tenant has your counter and has not answered.
fn waiting_letters(s: &GameState) -> Vec<String> { s.lois.iter().filter(|l| l.awaitM.is_some()).map(|l| format!("loi:{}", ns(l.id.0))).collect() }
/// sim.ts answersYourListing.
fn answers_your_listing(s: &GameState, key: &str) -> bool {
    let mut it = key.split(':');
    let head = it.next().unwrap_or("");
    let bbl = it.next().unwrap_or("");
    if head == "portfolio-bid" { return s.portfolioSale.as_ref().is_some_and(|x| x.unsolicited != Some(true)); }
    if head != "offer" && head != "sale-bids" && head != "sale-off" { return false; }
    s.holdings.get(bbl).and_then(|h| h.sale.as_ref()).is_some_and(|x| x.unsolicited != Some(true))
}
/// The bids a row is about, your listing of one building or of a package, and the listing as the page names it in what it has shown (src/ui/bidsSeen.ts).
fn bids_of(s: &GameState, key: &str) -> Option<(String, Vec<(String, f64, Option<f64>)>)> {
    let mut it = key.split(':');
    match it.next()? {
        "sale-bids" => {
            let bbl = it.next()?;
            let x = s.holdings.get(bbl)?.sale.as_ref()?;
            Some((format!("bids:{bbl}:{}|", ns(x.listedM.0)), x.bids.iter().flatten().filter(|b| b.dropped != Some(true) && !broker_has(s, x, b.price.0)).map(|b| (b.name.clone(), b.price.0, b.expiresM.map(|v| v.0))).collect()))
        }
        "portfolio-bid" => s.portfolioSale.as_ref().map(|x| (format!("portfolio:{}|", ns(x.listedM.0)), x.bids.iter().filter(|b| !broker_has_package(s, x, b)).map(|b| (b.name.clone(), b.price.0, Some(b.expiresM.0))).collect())),
        _ => None,
    }
}
/// Bids you put off stop the clock again for what brings their card back: a new bidder, or a best price above any put off (bidsSeen.ts
/// bidsPutOff, the same rule). None where none on that listing were put off.
fn bids_put_off(s: &GameState, key: &str, seen: &[String]) -> Option<bool> {
    let (listing, bids) = bids_of(s, key)?;
    let mine: Vec<Vec<&str>> = seen.iter().filter_map(|k| k.strip_prefix(&listing)).map(|k| k.split('|').collect()).collect();
    if mine.is_empty() { return None; }
    if bids_last(s, key, Some(&seen.to_vec())) { return Some(false); }
    let told = mine.iter().fold(f64::NEG_INFINITY, |a, k| max(a, k[0].parse().unwrap_or(f64::NEG_INFINITY)));
    let names: Vec<&str> = mine.iter().filter_map(|k| k.get(1)).flat_map(|n| n.split('~')).collect();
    Some(bids.iter().all(|b| b.1 <= told && names.contains(&b.0.as_str())))
}
/// The best of the bids you put off is in its last month, and that has not been said.
fn bids_last(s: &GameState, key: &str, seen: Option<&Vec<String>>) -> bool {
    let Some((listing, bids)) = bids_of(s, key) else { return false };
    let mine: Vec<&str> = seen.into_iter().flatten().filter_map(|k| k.strip_prefix(&listing)).collect();
    let Some(top) = bids.iter().fold(None, |a: Option<&(String, f64, Option<f64>)>, b| if a.is_some_and(|a| a.1 >= b.1) { a } else { Some(b) }) else { return false };
    !mine.is_empty() && top.2.is_some_and(|e| e <= s.month.0) && !mine.iter().any(|k| k.ends_with("|last"))
}
/// sim.ts stopAt: what stops the run in the month `cur` reached, on the rule's data.
pub fn stop_at(rule: &StopRule, cur: &mut GameState, p: Option<&P>) -> Option<Item> {
    let fresh: Vec<&Alert> = cur.alerts.iter().flatten().filter(|a| alert_stops(a, rule.seen.as_ref()) && !rule.swans_before.contains(&a.id.0)).collect();
    let swan = fresh.iter().find(|a| matches!(a.kind.as_str(), "swan" | "fed")).or(fresh.first()).copied();
    if let Some(a) = swan {
        let kind = a.kind.as_str();
        let good = a.tone.as_str() == "good";
        return Some(Item {
            key: format!("{kind}:{}", ns(a.id.0)),
            label: if kind != "swan" { a.title.clone() } else { format!("{}: {}", if good { "Good news for the city" } else { "City shock" }, a.title) },
            last_m: None, soft: None, critical: Some(kind == "swan" && !good), cost: None, lose: None, renews: None,
        });
    }
    let items = attention_items(cur, p);
    let mode = rule.mode.as_deref();
    let month = cur.month.0;
    let waits = waiting_letters(cur);
    // A letter put off is said once more, in its last month (the page then has it seen as `<key>:last`). A tenant's last word on
    // your counter is a new letter (`<key>:final`): put off before the counter, it ran out with nothing said.
    let finals: Vec<String> = cur.lois.iter().filter(|l| l.stage == Some(LOIStage::Countered)).map(|l| format!("loi:{}", ns(l.id.0))).collect();
    let put_off = |a: &Item, x: &Vec<String>| {
        if let Some(off) = bids_put_off(cur, &a.key, x) { return off; }
        if !a.key.starts_with("loi:") { return x.contains(&a.key); }
        let key = if finals.contains(&a.key) { format!("{}:final", a.key) } else { a.key.clone() };
        x.contains(&format!("{key}:last")) || x.contains(&key) && !a.last_m.is_some_and(|l| month >= l)
    };
    let counts = |a: &Item| -> bool {
        if a.critical == Some(true) { return true; }
        if waits.contains(&a.key) || rule.seen.as_ref().is_some_and(|x| put_off(a, x)) { return false; }
        let soft = a.soft == Some(true);
        match mode {
            Some("everything") => true,
            Some("opportunities") => !soft,
            _ => !soft && (!OPPORTUNITY_KEYS.contains(&a.key.split(':').next().unwrap_or("")) || answers_your_listing(cur, &a.key)),
        }
    };
    let due: Vec<Item> = items.into_iter().filter(|a| counts(a) && match a.last_m {
        Some(l) => (month >= l && !rule.due_at_start.contains(&a.key)) || ((a.key.starts_with("loi:") || a.key.starts_with("fund-close:") || a.key.starts_with("fund-barred:") || a.key.starts_with("fund-end:") || a.key.starts_with("bts:")) && !rule.before.contains(&a.key)),
        // a tenant you were told is leaving has not left again when it gives its notice
        None if a.key.starts_with("nonrenew:") && a.key.rsplit_once(':').is_some_and(|(k, _)| rule.before.contains(&k.replacen("nonrenew:", "leaving:", 1))) => false,
        None => !rule.before.contains(&a.key) || bids_last(cur, &a.key, rule.seen.as_ref()),
    }).collect();
    due.iter().find(|a| a.critical == Some(true)).cloned().or_else(|| card_of_month(rule, cur, p)).or_else(|| due.into_iter().next())
}

/// The wasm entry (lib.rs `attention_json`): `attentionItems` [withParcels] → the items; `stopRule` [withParcels,
/// seen | null] → the rule; `stopAt` [withParcels, rule] → the item that stops the run, or null. Each reads a copy of
/// the state (the state handed in is not written back).
pub fn attention_json(name: &str, args: &str, text: &str) -> Result<String, String> {
    let args: Vec<serde_json::Value> = match serde_json::from_str::<serde_json::Value>(args).map_err(|e| format!("args: {e}"))? {
        serde_json::Value::Array(a) => a, serde_json::Value::Null => Vec::new(), v => vec![v] };
    let mut s: GameState = serde_json::from_str(text).map_err(|e| format!("typed: {e}"))?;
    let with_parcels = args.first().and_then(|v| v.as_bool()).unwrap_or(false);
    let table = if with_parcels { Some(crate::state::PARCELS.with(|p| p.borrow().clone()).ok_or("no parcels loaded")?) } else { None };
    let p = table.as_ref();
    let out = match name {
        "attentionItems" => serde_json::to_string(&attention_items(&mut s, p)),
        "stopRule" => {
            let seen: Option<Vec<String>> = args.get(1).filter(|v| !v.is_null()).map(|v| serde_json::from_value(v.clone())).transpose().map_err(|e| format!("seen: {e}"))?;
            serde_json::to_string(&stop_rule(&mut s, p, seen))
        }
        "stopAt" => {
            let rule: StopRule = serde_json::from_value(args.get(1).cloned().unwrap_or_default()).map_err(|e| format!("rule: {e}"))?;
            serde_json::to_string(&stop_at(&rule, &mut s, p))
        }
        _ => return Err(format!("no attention call {name} in Rust")),
    };
    out.map_err(|e| format!("write: {e}"))
}

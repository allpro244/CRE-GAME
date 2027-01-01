//! The desks' price law: pricing.ts (`liveSpread`, `costFloor`,
//! `economicCost`, `bankRatePct`), lenders.ts `deskPricing` / `deskPxOf`
//! (a desk's funding, expected loss and capital charge by loss class),
//! sponsor.ts `sponsorStanding`, market.ts `shortIndexOf`, and credit.ts
//! `lineLender` / `locRate` (the revolver's coupon).
use crate::fmath::pow;
use crate::jsnum::{fixed, max, min};
use crate::state::types::{DeskPx, Econ, GameState, Lender};
use crate::state::{JsMap, JsNum};
use super::nation::short_index_for;
use super::tables as T;

pub const CLASSES: [&str; 4] = ["income", "construction", "land", "junior"];
fn nz(x: f64) -> f64 { if x.is_nan() { 0.0 } else { x } }
fn or(x: Option<JsNum>, d: f64) -> f64 { match x { Some(v) if !v.0.is_nan() => v.0, _ => d } }
fn at(m: &JsMap<JsNum>, k: &str) -> Option<f64> { m.get(k).map(|v| v.0).filter(|v| !v.is_nan()) }

/// liveSpread: what a desk charges over its benchmark for a loss class, never under its costs.
pub fn live_spread(px: &DeskPx, cls: &str, el: Option<f64>) -> f64 {
    Spread::of(px, cls).live(el)
}

// Numeric inputs for one product. The price maps themselves carry mutable
// lookup indices and stay on the simulation thread.
pub(super) struct Spread { fund: f64, loss: f64, opex: f64, cap: f64, scarce: f64 }
impl Spread {
    pub(super) fn of(px: &DeskPx, cls: &str) -> Self {
        Self { fund: px.fund.0, loss: at(&px.el, cls).unwrap_or(0.0), opex: px.opex.0, cap: at(&px.cap, cls).unwrap_or(0.0), scarce: or(px.scarce, 0.0) }
    }
    /// The loss a year this lender expects on its loans of the kind, in points.
    pub(super) fn class_loss(&self) -> f64 { self.loss }
    pub(super) fn live(&self, el: Option<f64>) -> f64 {
        let floor = self.fund + el.unwrap_or(self.loss) + self.opex + self.scarce;
        max(floor, floor + self.cap)
    }
}
/// costFloor: funding, expected loss and running cost, and what the last of a year's limit is worth (`aptcap::near`).
pub fn cost_floor(px: &DeskPx, cls: &str, el: Option<f64>) -> f64 { px.fund.0 + el.or_else(|| at(&px.el, cls)).unwrap_or(0.0) + px.opex.0 + or(px.scarce, 0.0) }
/// economicCost: the floor and the capital charge.
pub fn economic_cost(px: &DeskPx, cls: &str, el: Option<f64>) -> f64 { cost_floor(px, cls, el) + at(&px.cap, cls).unwrap_or(0.0) }
/// bankRatePct: a coupon off a benchmark, to the basis point.
pub fn bank_rate_pct(bench: f64, spread: f64, standing_add: f64, rel: f64, deal_add: f64) -> f64 {
    fixed(max(0.05, bench + spread + standing_add - rel + deal_add), 2)
}

/// shortIndexOf: the short rate (SOFR / prime paper), off the policy rate when the nation runs.
pub fn short_index_of(e: &Econ) -> f64 {
    // a stored null is read as JavaScript returns it: 0 in the arithmetic that follows
    if let Some(v) = e.shortIndex { return nz(v.0); }
    if let Some(n) = &e.nat { return short_index_for(n.policy.0, or(Some(e.creditIdx), 1.0)); }
    max(0.05, e.indexRate.0 - 1.40)
}

pub struct Standing { pub mark: f64, pub spread_add: f64, pub advance_cut: f64, pub institutional: bool }
/// sponsorStanding: the marks on the player's record, decaying over ten years.
pub fn sponsor_standing(s: &GameState) -> Standing {
    let mut mark = 0.0;
    for e in &s.sponsor.events {
        let age = s.month.0 - e.m.0;
        if age < 0.0 || age >= T::SPONSOR_MEMORY_M { continue; }
        let w = 1.0 - age / T::SPONSOR_MEMORY_M;
        mark += w * match e.kind.as_str() { "deficiency" => 1.3, "seized" => 1.15, "dpo" => 0.5, _ => 0.75 };
    }
    Standing { mark, spread_add: min(2.6, 0.45 * mark), advance_cut: min(0.28, 0.075 * mark), institutional: mark < 1.6 }
}

/// lineLender: the bank the line is written at. It stays there while anything is drawn; with nothing drawn it is at the bank
/// with the most room for you (rivaldebt.rs `line_room_yours`), your own where two have as much: a borrower that outgrows
/// its bank's limit is written by a bigger one.
pub fn line_lender(s: &GameState) -> Option<&Lender> {
    let ls = s.lenders.as_deref().unwrap_or(&[]);
    let banks = || ls.iter().filter(|l| l.kind.as_str() == "bank");
    if let Some(name) = s.loc.lender.as_deref().filter(|n| !n.is_empty()) {
        if let Some(p) = banks().find(|l| l.name == name) { return Some(p); }
    }
    let live: Vec<&Lender> = banks().filter(|l| l.failedM.is_none()).collect();
    let own = live.iter().copied().find(|l| s.bankId.as_deref() == Some(l.id.as_str())).or(live.first().copied())?;
    let loans = super::lenders::your_other_loans(s);
    let room = |l: &Lender| super::rivaldebt::line_room_yours(s, l, &loans);
    Some(live.iter().copied().fold((own, room(own)), |a, l| { let r = room(l); if r > a.1 { (l, r) } else { a } }).0)
}

/// What deskPricing reads of a lender.
struct Desk<'a> { name: &'a str, kind: &'a str, book: f64, capital: f64, dep: Option<(Option<f64>, f64)>, panic: f64, bal_ew: Option<&'a JsMap<JsNum>>, loss_ew: Option<&'a JsMap<JsNum>>, scarce: f64 }
impl<'a> Desk<'a> {
    fn of(l: &'a Lender) -> Desk<'a> {
        Desk {
            name: &l.name, kind: l.kind.as_str(), book: l.book.0, capital: l.capital.0,
            dep: l.dep.as_ref().map(|d| (d.rate.map(|r| nz(r.0)), or(d.wholesale, 0.0))),
            panic: or(l.panicBps, 0.0), bal_ew: l.balEw.as_ref(), loss_ew: l.lossEw.as_ref(), scarce: super::aptcap::near(l),
        }
    }
    /// initLenders: a desk as it opens (no deposits priced, no losses seen).
    fn opening(name: &'a str) -> Desk<'a> {
        Desk { name, kind: T::get(T::LENDER_KIND, name).unwrap_or("bank"), book: 0.0, capital: 0.0, dep: None, panic: 0.0, bal_ew: None, loss_ew: None, scarce: 0.0 }
    }
}
fn prior_el(c: &str) -> f64 { T::get(T::PRIOR_EL, c).unwrap() }
/// What the lender's own loans have lost, weighed by its credibility against the industry's long run.
fn loss_record(l: &Desk, c: &str) -> f64 {
    let b = l.bal_ew.and_then(|m| at(m, c)).unwrap_or(0.0);
    let mut tot = 0.0;
    for k in CLASSES { tot += l.bal_ew.and_then(|m| at(m, k)).unwrap_or(0.0); }
    credible(c, l.loss_ew.and_then(|m| at(m, c)).unwrap_or(0.0), b, tot)
}
/// A loss rate in percent, read off `lost` on `b` of loans of a class out of `tot` of every class: the industry's long run,
/// moved toward the loans' own as they come to be enough of the book to go by.
fn credible(c: &str, lost: f64, b: f64, tot: f64) -> f64 {
    let own = if b > 1.0 { 100.0 * lost / b } else { prior_el(c) };
    let w = (2.0 / 3.0) * (b / max(1.0, b + 0.1 * tot));
    (1.0 - w) * prior_el(c) + w * own
}
/// How far the town's buildings have fallen in the last twelve months, in percent of their value (0 if they rose):
/// rent over cap rate, on today's stock.
pub fn price_fall_yr(e: &Econ) -> f64 {
    let h = &e.history;
    if h.len() < 13 { return 0.0; }
    let (now, was) = (&h[h.len() - 1], &h[h.len() - 13]);
    let worth = |p: &crate::state::types::EconHistoryPoint, k: &str| {
        let rent = p.effRent.as_ref().and_then(|m| at(m, k)).or_else(|| p.rent.as_ref().and_then(|m| at(m, k)))?;
        let cap = p.cap.as_ref().and_then(|m| at(m, k))?;
        (rent > 0.0 && cap > 0.0).then(|| rent / cap)
    };
    let (mut a, mut b) = (0.0, 0.0);
    for k in super::appr::BUILT_CLASSES {
        let (Some(sf), Some(x), Some(y)) = (at(&e.stock, k), worth(now, k), worth(was, k)) else { continue };
        a += sf * x; b += sf * y;
    }
    if b > 0.0 { max(0.0, 100.0 * (1.0 - a / b)) } else { 0.0 }
}
/// What every lender in town has written off on a class in the last twelve months, in percent of what is out, weighed by
/// `credible`: the loans of one town are a handful, and losses_ahead was fitted on the whole country's. Read raw, one job
/// gone bad took every construction loan in town from 10% to 18% in a month.
pub fn written_off_yr(s: &GameState, c: &str) -> f64 {
    let (mut loss, mut bal, mut tot) = (0.0, 0.0, 0.0);
    for l in s.lenders.as_deref().unwrap_or(&[]) {
        loss += l.lossYr.as_ref().and_then(|m| at(m, c)).unwrap_or(0.0);
        bal += l.balYr.as_ref().and_then(|m| at(m, c)).unwrap_or(0.0);
        for k in CLASSES { tot += l.balYr.as_ref().and_then(|m| at(m, k)).unwrap_or(0.0); }
    }
    credible(c, loss, bal, tot)
}
/// The losses lenders expect on a class over the next twelve months, in percent: the New York Fed's CLASS model
/// (Hirtle et al., staff report 663, appendix table 2: next quarter's charge-offs on last quarter's and on the year's
/// price fall, run out four quarters), never past the worst quarter in the FDIC's record since 1991, which is as far
/// as its data go. Buildings with tenants: 0.083 + 0.63 written off + 0.0194 a point of price fall; construction
/// (and land, which the FDIC does not show as worse): 0.23 + 0.59 + 0.097.
/// https://www.newyorkfed.org/medialibrary/media/research/staff_reports/sr663.pdf
/// https://www.fdic.gov/quarterly-banking-profile/qbp-time-series-spreadsheets-second-quarter-2026.xlsx
pub fn losses_ahead(s: &GameState, c: &str) -> f64 {
    let fall = price_fall_yr(&s.econ);
    match c {
        "construction" | "land" => min(8.0, 0.23 + 0.59 * written_off_yr(s, "construction") + 0.097 * fall),
        // a second loan has no series of its own: its losses move with the first loans' ahead of it
        "junior" => prior_el(c) / prior_el("income") * losses_ahead(s, "income"),
        _ => min(2.0, 0.083 + 0.63 * written_off_yr(s, "income") + 0.0194 * fall),
    }
}
/// The part of next year's extra loss a loan is charged each year of its life. Losses drift back to normal by `r` a
/// quarter (CLASS: 0.823 on buildings with tenants, 0.801 on construction), so a long loan is charged less of a bad
/// year than a short one: 0.71 over two years, 0.36 over five, 0.18 over ten.
fn bad_year_share(term_m: f64, r: f64) -> f64 {
    let n = max(4.0, term_m / 3.0);
    let mean = |n: f64| (1.0 - pow(r, n)) / n;
    mean(n) / mean(4.0)
}
/// A lender's loan on a class, in months: the first it lists.
fn term_of(lender: &str, c: &str) -> f64 {
    super::quote::first_term_m(lender, c).unwrap_or(if c == "income" { 60.0 } else { 24.0 })
}
/// The loss a lender puts in its price: its record, moved toward the losses it sees coming by the share of the loan's
/// life they will last. (What a bank must hold against a loan has been a forecast like this since CECL, 2020.)
fn expected_loss(s: &GameState, l: &Desk, c: &str) -> f64 {
    let was = loss_record(l, c);
    let r = if c == "income" || c == "junior" { 0.823 } else { 0.801 };
    was + bad_year_share(term_of(l.name, c), r) * (losses_ahead(s, c) - was)
}
fn capital_per_dollar(l: &Desk, capital_ratio: f64) -> f64 {
    // (a bond pool's first loss is what stands under its investment grade classes: 8.5% of one 2025 deal, POOL_OVER_TOP)
    match l.kind { "life" => 0.05, "conduit" => 0.085, _ => capital_ratio }
}
/// A new corporate bond's spread in a usual month, in points [D: what corp_spread_new gives at SPREAD_U_MEAN with no shock].
pub const CORP_SPREAD_USUAL: f64 = 1.5;
/// A company bond's spread at this national unemployment, with no shock to bonds.
pub fn corp_spread_at(u: f64) -> f64 { CORP_SPREAD_USUAL + 100.0 * T::SPREAD_U * (u - T::SPREAD_U_MEAN) }
/// corpSpreadNew (market.ts): a new corporate bond's spread, in points.
pub fn corp_spread_new(e: &Econ) -> f64 {
    let u = e.nat.as_ref().map_or(T::SPREAD_U_MEAN, |n| if n.unemp.0.is_nan() { T::SPREAD_U_MEAN } else { n.unemp.0 });
    100.0 * (0.015 + e.natSw.as_ref().map_or(0.0, |w| nz(w.sp.0)) + T::SPREAD_U * (u - T::SPREAD_U_MEAN))
}
/// What bond buyers ask over the ten-year for the safest slice of a pool of building loans, off what they ask of a
/// company (`corp`): 0.35 + 0.38 of it (33 month-ends of both on one page, 2016 to 2019, R2 0.77), and 1.5 more for each
/// point past 2.0, where buyers of property bonds run for the door first (the bend is in the record; the extra slope is
/// a judgement between 1.25 while bonds were selling and 1.7 with the shut months of 2008 and 2009 in).
/// https://assets.nsre.com/coramerica/newsletters/CRE-Monthly-Recap-January-2019.pdf
/// https://www.federalreserve.gov/publications/images/FSR0520_F1-6.svg
pub fn bond_buyers_spread(corp: f64) -> f64 { max(0.65, 0.35 + 0.38 * corp + BOND_RUN * max(0.0, corp - 2.0)) }
const BOND_RUN: f64 = 1.5;
/// What all the investment grade classes of a pool cost over the safest one, by size: 70, 8.75, 5, 4 and 3.75% of a 2025
/// deal, sold in November 2025 at 0.80, 1.15, 1.60, 2.10 and 4.75, so 1.10 on average and 1.37 times the safest; 1.36
/// times in May 2026 (0.70, 1.00, 1.30, 1.75, 4.15). It goes with the safest one's: BBB- paid 5.9 times as much then and
/// 5.8 times after Lehman (40.00 on 6.95). The 8.5% under them is charged as first-loss money, and the losses apart.
/// (The two sets of class prices were read in search text: the trade body's page would not open.)
/// https://www.sec.gov/Archives/edgar/data/0002063021/000153949725001780/n5151_x5-termsheet.htm
/// https://www.crefc.org/cre/cre/content/News/Items/Research_and_Data/2026/CRE_Securitized_Debt_Update_5_19_26.aspx
/// https://commercialobserver.com/2015/12/the-curious-case-of-creeping-cmbs-spreads/
const POOL_OVER_TOP: f64 = 1.36;
/// What buyers of the agency's bonds ask over the ten-year. The bonds carry a government guarantee, so it is little in a
/// normal month (0.38 in December 2026) and it moves with a company's (`corp`): 0.34 at a usual 1.5 and 0.48 a point, a
/// line through nine readings of both from 2006 to 2026 (R2 0.84). At the top they paid 3.07 in November 2008, when a
/// bond pool's safest class paid 15 over swaps. Never under 0.10, the least on record (the end of 2006). Freddie Mac's
/// 2026 prices and Fannie Mae's of November 2008 were read on their pages; 2006 and 2009 to 2011 in search text only.
/// https://mf.freddiemac.com/docs/k_series_historical_a2_a_bond_spreads.pdf
/// https://multifamily.fanniemae.com/sites/mf/files/migrated-files/content/fact_sheet/wprskret.pdf
/// https://fred.stlouisfed.org/series/BAA10YM
pub fn agency_bond_spread(corp: f64) -> f64 { max(0.10, 0.34 + 0.48 * (corp - CORP_SPREAD_USUAL)) }
/// What a debt fund's own lenders ask over the short rate, wider as banks tighten nationally.
pub fn fund_line_spread(e: &Econ) -> f64 {
    let window = e.nat.as_ref().and_then(|n| n.creditNat).map_or(1.0, |c| if c.0.is_nan() { 1.0 } else { c.0 });
    T::FUND_LINE_SPREAD + T::FUND_LINE_SLOPE * max(0.0, 1.0 - window)
}
/// What a debt fund charges for its partners' money, on top of what its own lenders ask (`fund`): their return, less the
/// points this loan pays at closing. The bridge loan's 2 points over 3 years are more than that return asks, so it is
/// charged nothing here; the mezzanine loan spreads its points over 7 years and is.
fn fund_capital_charge(fund: f64, product: &str) -> f64 {
    let (ask, points) = fund_partners(fund, product);
    max(0.0, ask - points)
}
/// What a debt fund's partners ask past what its lines cost, on each dollar lent, and the points paid at closing that go
/// toward it: both a year, in points of the loan.
pub fn fund_partners(fund: f64, product: &str) -> (f64, f64) {
    let points_yr = 100.0 * T::get(T::PRODUCT_POINTS, product).unwrap() / (super::quote::product_by_id(product).unwrap().term_m / 12.0);
    let share = T::get(T::LENDER_CAPITAL_RATIO, "Cordage Debt Partners").unwrap();
    (share * max(0.0, T::FUND_RETURN_OVER_SHORT - fund), points_yr)
}
/// The spread on a mezzanine loan: its lender's price for a second loan, with this loan's own points counted.
pub fn mezz_spread(s: &GameState, p: &super::quote::Product, el: Option<f64>) -> f64 {
    let px = desk_px_of(s, p.lender);
    live_spread(&px, "junior", el) + fund_capital_charge(px.fund.0, "mezz") - fund_capital_charge(px.fund.0, "cordage")
}
fn desk_pricing_of(s: &GameState, l: &Desk) -> DeskPx {
    let e = &s.econ;
    let (cap_ratio, wholesale) = match (T::get(T::LENDER_CAPITAL_RATIO, l.name), T::get(T::LENDER_WHOLESALE, l.name)) { (Some(c), Some(w)) => (c, w), _ => (0.1, 0.5) };
    let short = short_index_of(e);
    let (fund, d_fund);
    match l.dep {
        Some((Some(rate), w_dep)) if l.kind == "bank" && l.book > 0.0 => {
            let f = max(0.0, l.book - max(0.0, l.capital));
            let wsh = max(wholesale, if f > 0.0 { min(1.0, w_dep / f) } else { wholesale });
            let ws = short + T::WHOLESALE_SPREAD + 1.5 * max(0.0, 1.0 - e.nat.as_ref().and_then(|n| n.creditNat).map_or(1.0, |c| if c.0.is_nan() { 1.0 } else { c.0 }));
            let marg = (1.0 - wsh) * rate + wsh * ws + l.panic;
            let usual = short + T::WHOLESALE_SPREAD;
            let ftp = max(ws + l.panic, marg);
            fund = ftp - short;
            d_fund = ftp - usual;
        }
        _ => {
            let h = &e.history;
            let then = if h.len() >= 13 && !h[h.len() - 13].indexRate.0.is_nan() { h[h.len() - 13].indexRate.0 } else { e.indexRate.0 };
            let hot = max(0.0, e.indexRate.0 - then - 0.6) * wholesale;
            let corp = corp_spread_new(e);
            // what each borrows at today, and in a normal month
            let (rf, usual) = match l.kind {
                "life" => (corp, CORP_SPREAD_USUAL), "fund" => (fund_line_spread(e), T::FUND_LINE_SPREAD),
                "agency" => (agency_bond_spread(corp), agency_bond_spread(CORP_SPREAD_USUAL)),
                "conduit" => (POOL_OVER_TOP * bond_buyers_spread(corp), POOL_OVER_TOP * bond_buyers_spread(CORP_SPREAD_USUAL)), _ => (T::WHOLESALE_SPREAD, T::WHOLESALE_SPREAD) };
            let credit = match e.nat.as_ref().and_then(|n| n.creditNat) { Some(c) if !c.0.is_nan() => c.0, _ => or(Some(e.creditIdx), 1.0) };
            let shut = l.kind == "conduit" && credit < 0.6;
            // (a fund's loans and its lines both float: a jump in the ten-year costs it nothing)
            // (bond buyers' fright is in the bond's price already: the larger of the two, not both)
            let scare = if l.kind == "conduit" { max(0.0, l.panic - POOL_OVER_TOP * BOND_RUN * max(0.0, corp - 2.0)) } else { l.panic };
            fund = rf + if l.kind == "fund" || (l.kind == "conduit" && !shut) { 0.0 } else { hot } + scare;
            d_fund = fund - usual;
        }
    }
    let (mut el, mut d_el, mut cap) = (JsMap::new(), JsMap::new(), JsMap::new());
    // (the buyer of a pool's first loss names its yield before its own tax: "in the mid-teens", close to 20 in 2023
    // https://www.wealthmanagement.com/cmbs/potential-yields-rise-investors-show-more-interest-cmbs-b-piece-notes)
    let tax = if l.kind == "conduit" { 0.0 } else { T::get(T::LENDER_TAX_RATE, l.kind).unwrap_or(0.0) };
    let money = if l.kind == "bank" || l.kind == "fund" { short } else { e.indexRate.0 } + fund;
    for c in CLASSES {
        let x = fixed(expected_loss(s, l, c), 3);
        el.set(c, JsNum(x));
        d_el.set(c, JsNum(fixed(x - prior_el(c), 3)));
        // (the bank rules' weight on a class, 12 CFR 3.32; a fund has none and holds the same share of every loan)
        let charge = if l.kind == "fund" { fund_capital_charge(fund, "cordage") }
            else { capital_per_dollar(l, cap_ratio) * T::get(T::RISK_WEIGHT, c).unwrap() * max(0.0, T::get(T::HURDLE, l.kind).unwrap_or(11.0) / (1.0 - tax) - money) };
        cap.set(c, JsNum(fixed(charge, 3)));
    }
    DeskPx { fund: JsNum(fixed(fund, 3)), fundLong: None, fundShort: None, dFund: JsNum(fixed(d_fund, 3)), el, dEl: d_el, cap, opex: JsNum(T::get(T::LENDING_OPEX_PCT, l.kind).unwrap_or(0.0)),
        scarce: (l.scarce > 0.0).then(|| JsNum(l.scarce)) }
}
/// deskPricing: a desk's price, read off its books today.
pub fn desk_pricing(s: &GameState, l: &Lender) -> DeskPx { desk_pricing_of(s, &Desk::of(l)) }
/// deskPxOf: the price a desk published this month, else its books' price (a desk the town lacks, as it would open).
/// The published price is lent, not copied (a copy a call was a fifth of a deal view's time).
pub fn desk_px_of<'a>(s: &'a GameState, name: &str) -> std::borrow::Cow<'a, DeskPx> {
    use std::borrow::Cow;
    if let Some(p) = s.econ.deskPx.as_ref().and_then(|d| d.get(name)) { return Cow::Borrowed(p); }
    if let Some(l) = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == name) { return Cow::Owned(desk_pricing(s, l)); }
    let n = if T::LENDER_NAMES.contains(&name) { name } else { T::LENDER_NAMES[0] };
    Cow::Owned(desk_pricing_of(s, &Desk::opening(n)))
}

/// locRate: the line's coupon, its bank's junior spread over the short rate, as a firm's is (firmbills.rs line_rate): what it is
/// charged at, sized at and counted at. A property company's credit line floats over the short rate: Urban Edge's $700
/// million one, of January 2026, is SOFR plus 1.00%.
/// https://www.sec.gov/Archives/edgar/data/1611547/000161154726000004/ue-urbanedgepropertiesanno.htm
pub fn loc_rate(s: &GameState) -> f64 {
    let bank = line_lender(s);
    let px = bank.and_then(|b| s.econ.deskPx.as_ref().and_then(|d| d.get(&b.name))).cloned()
        .unwrap_or_else(|| desk_px_of(s, bank.map_or(T::HARBOR_LENDER, |b| b.name.as_str())).into_owned());
    let add = sponsor_standing(s).spread_add;
    let spr = live_spread(&px, "junior", None);
    bank_rate_pct(short_index_of(&s.econ), spr, add, 0.0, 0.0)
}

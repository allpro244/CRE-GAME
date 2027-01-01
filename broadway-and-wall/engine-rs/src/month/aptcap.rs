//! THE AGENCY'S YEAR. Fannie Mae and Freddie Mac may buy only so many apartment loans a year. Their regulator sets the most
//! each year from how much it expects lenders to lend on apartments, and the town's agency is held the same way: to a
//! share of what the town lends on apartments in an ordinary year, by its own record of the last six.
//!
//! THE SHARE. What the two were allowed from 2020 to 2025 (160, 140, 156, 150, 140 and 146 billion dollars) against what
//! all lenders lent on apartments (359.7, 487.3, 480.1, 246.2, 288.7 and 381.8): 892 of 2,244, or 40%. By the year it
//! went from 29% to 61%, because the limit hardly moved while lending doubled and halved: it follows an ordinary year's
//! lending and not the last one's.
//! https://www.fhfa.gov/news/news-release/fhfa-revises-multifamily-loan-purchase-caps-for-fannie-mae-and-freddie-mac (200 for five quarters)
//! https://fhfa.gov/new-multifamily-caps-fannie-mae-and-freddie-mac-2020
//! https://www.fhfa.gov/news/news-release/fhfa-announces-2022-multifamily-loan-purchase-caps-for-fannie-mae-and-freddie-mac
//! https://www.fhfa.gov/news/news-release/fhfa-announces-2023-multifamily-loan-purchase-caps-for-fannie-mae-and-freddie-mac
//! https://www.fhfa.gov/news/news-release/fhfa-announces-2024-multifamily-loan-purchase-caps-for-fannie-mae-and-freddie-mac
//! https://www.fhfa.gov/news/fact-sheet/2025-multifamily-loan-purchase-caps-for-fannie-mae-and-freddie-mac
//! https://newslink.mba.org/?p=141720 https://newslink.mba.org/?p=174056 https://newslink.mba.org/?p=207465 https://newslink.mba.org/?p=235039
//! https://www.mba.org/news-and-research/newsroom/news/2025/09/04/multifamily-lending--increased-17-percent-to--289-billion-in-2024
//! https://www.connectcre.com/stories/mba-multifamily-mortgage-volume-rose-32-in-2025/
//!
//! IN THE YEAR it is raised when the market turns out larger and never cut: in 2016 it went from 31 to 35 billion each "based
//! on increased estimates of the overall size of the 2016 multifamily finance market", and a smaller market than was expected
//! in 2022 was not to lower it.
//! https://www.fhfa.gov/news/news-release/fhfa-adjusts-multifamily-lending-caps-for-fannie-mae-and-freddie-mac
//!
//! AS IT RUNS SHORT the two lend dearer, to make what is left last (`near`), and past it they do not lend (`left`).
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::JsNum;

/// The agency's limit over what the town lends on apartments in an ordinary year.
pub const SHARE: f64 = 0.40;
/// The years an ordinary one is read from: the six the share was measured over.
const YEARS: usize = 6;
/// What the two add to their rates when their limit is nearly used, in points: from 180 to 210 over the ten-year Treasury after
/// the limits were reset in September 2019, "down 30 to 40 basis points in the last three weeks". "Relatively high rates made GSE
/// loans less attractive, and made it more likely the GSEs would stay under the lending limits". The middle of the two.
/// https://www.wealthmanagement.com/financial-planning/freddie-fannie-offer-more-competitive-loan-terms-after-re-set-lending-caps
const NEAR_PP: f64 = 0.35;

fn agency(l: &Lender) -> bool { l.kind == LenderKind::Agency }
/// What this lender may still lend this year; any other lender's year has no limit.
pub fn left(l: &Lender) -> f64 { l.yearCap.as_ref().map_or(f64::INFINITY, |y| max(0.0, y.cap.0 - y.made.0 - y.since.0)) }
/// A loan closes, whoever borrows: what its lender has left this year falls by it there and then.
pub(super) fn lent(s: &mut GameState, lender: &str, amount: f64) {
    if let Some(y) = s.lenders.as_mut().and_then(|ls| ls.iter_mut().find(|l| l.name == lender)).and_then(|l| l.yearCap.as_mut()) { y.since.0 += round(amount); }
}
/// What a limit running short adds to its rates this month, in points.
pub(super) fn near(l: &Lender) -> f64 { l.yearCap.as_ref().map_or(0.0, |y| y.near.0) }

/// Every loan made on apartments that is still owed: (who made it, the month, all of it, the parts other banks hold with it).
/// The agency sells no part of its own. A loan on several buildings
/// counts where the agency made it, which lends on nothing else, or where all of them are apartments.
fn apartment_loans(s: &GameState, each: &mut dyn FnMut(&str, f64, f64)) {
    for (_, x) in s.cityLoans.iter().flat_map(|l| &l.0) {
        if x.klass == "multifamily" && x.heldBy.is_none() { each(&x.lender, x.originM.0, x.balance.0); }
    }
    for (_, x) in s.streetLoans.iter().flat_map(|l| &l.0) {
        if x.klass == "multifamily" { each(&x.lender, x.originM.0, x.balance.0); }
    }
    let lends = |product: &str| super::quote::product_by_id(product).filter(|p| !p.mezz);
    let apartments = |product: &str, bbl: &str| lends(product).is_some_and(|p| p.classes == "multifamily" || super::quote::on_income(&p) && super::lots::klass_if_loaded(s, bbl) == Some("multifamily"));
    for (_, h) in s.holdings.0.iter() {
        let Some(x) = h.loan.val().filter(|x| x.balance.0 > 0.0 && apartments(&x.product, &h.bbl)) else { continue };
        if let Some(l) = x.holder.as_deref().or_else(|| lends(&x.product).map(|p| p.lender)) { each(l, x.originM.0, x.balance.0); }
    }
    if let Some(f) = s.facility.as_ref().filter(|f| f.balance.0 > 0.0 && f.bbls.iter().all(|b| apartments(&f.productId, b))) { each(&f.lender, f.originM.0, f.balance.0); }
}

/// Last month's lending onto the year, January's new limit, and what the limit does to the rates. Before the month's rates are
/// set (lenders.rs price_desks).
pub(super) fn month(s: &mut GameState) {
    let Some(i) = s.lenders.as_ref().and_then(|ls| ls.iter().position(agency)) else { return };
    let (name, now) = (s.lenders.as_ref().unwrap()[i].name.clone(), s.month.0);
    let into = now % 12.0;
    let prices = super::room::price_level(&s.econ);
    let was = s.lenders.as_ref().unwrap()[i].yearCap.clone();
    let y = match was {
        Some(mut y) => {
            let (mut made, mut town, mut since) = (0.0, 0.0, 0.0);
            apartment_loans(s, &mut |who, m, v| if m == now - 1.0 { town += v; if who == name { made += v; } } else if m == now && who == name { since += v; });
            y.since = JsNum(round(since));
            y.made = JsNum(y.made.0 + round(made));
            y.town = JsNum(y.town.0 + round(town));
            if into == 0.0 {
                y.years.push(JsNum(round(y.town.0 / prices)));
                if y.years.len() > YEARS { y.years.remove(0); }
                (y.made, y.town, y.cap) = (JsNum(0.0), JsNum(0.0), JsNum(0.0));
            }
            y
        }
        // the record begins (a new city, or a save from before it was kept): the years are read off the loans still owed
        None => {
            let (mut made, mut town, mut years) = (0.0, 0.0, [0.0; YEARS]);
            let january = now - into;
            apartment_loans(s, &mut |who, m, v| if m >= january { if m < now { town += v; if who == name { made += v; } } } else {
                let back = ((january - 1.0 - m) / 12.0).floor();
                if back < YEARS as f64 { years[YEARS - 1 - back as usize] += v; }
            });
            LenderYearCap { cap: JsNum(0.0), made: JsNum(round(made)), since: JsNum(0.0), town: JsNum(round(town)), years: years.iter().map(|v| JsNum(round(v / prices))).collect(), near: JsNum(0.0) }
        }
    };
    let usual = y.years.iter().fold(0.0, |a, v| a + v.0) / max(1.0, y.years.len() as f64) * prices;
    let cap = max(y.cap.0, round(SHARE * max(usual, y.town.0)));
    // The price goes up as the lending runs ahead of the calendar: nothing on schedule, all of it with the limit used. (A
    // judgement: the sources give the two ends and not the way between them.)
    let gone = into / 12.0;
    let ahead = if cap > 0.0 { max(0.0, min(1.0, (y.made.0 / cap - gone) / (1.0 - gone))) } else { 0.0 };
    // (a town that has never lent on an apartment building has nothing to hold it to)
    s.lenders.as_mut().unwrap()[i].yearCap = (cap > 0.0).then(|| LenderYearCap { cap: JsNum(cap), near: JsNum(fixed(NEAR_PP * ahead, 3)), ..y });
}

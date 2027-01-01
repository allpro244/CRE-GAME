//! THE CONSTRUCTION DESKS' QUOTES (dev.ts `constructionQuotes`, proforma.ts
//! `deskQuote`, `constructionLtc`, `constructionRatePct`, `reserveFor`;
//! RUST_PORT_PLAN.md phase 3 item 5). Read by the player's jobs (a seized
//! lender's replacement, `tickRepudiation`), the build desk and the plans.
use crate::jsnum::{fixed, max, min};
use crate::state::types::*;
use crate::state::JsNum;
use super::tables as T;

/// proforma.ts constructionDesks: (name, spread before its own price is struck, points, scale, cap).
pub const DESKS: [(&str, f64, f64, f64, f64); 4] = [
    ("First Harbor Bank", 2.15, 0.008, 0.92, 0.65),
    ("Alden Savings & Trust", 2.4, 0.010, 1.0, 0.70),
    ("Tidewater Community Bank", 2.05, 0.009, 1.0, 0.75),
    ("Cordage Debt Partners", 4.00, 0.020, 1.05, 0.75),
];
fn desk(name: &str) -> &'static (&'static str, f64, f64, f64, f64) { DESKS.iter().find(|d| d.0 == name).or_else(|| DESKS.iter().find(|d| d.0 == T::CONSTRUCTION_LENDER)).unwrap() }

/// What a desk quotes a job (ConstructionQuote). `spread` is over the short rate while it builds, `open_spread` over the
/// ten-year from the day it opens; `held`, that it lends less than it would for want of money of its own.
#[derive(Clone, Debug)]
pub struct Quote { pub lender: &'static str, pub rate_pct: f64, pub spread: f64, pub open_spread: f64, pub ltc_max: f64, pub points: f64, pub open: bool, pub held: bool, pub why: Option<String> }
impl Quote {
    /// What it costs a year: the rate, and the points over the time the money is out (the 58% drawn on average that its
    /// interest reserve counts, over a job of two years).
    pub fn all_in(&self) -> f64 { self.rate_pct + 100.0 * self.points / (DRAWN * 2.0) }
}
const DRAWN: f64 = 0.58;

/// proforma.ts specShare.
pub fn spec_share(mix: &crate::state::JsMap<JsNum>) -> f64 {
    let g = |k: &str| mix.get(k).map_or(0.0, |v| v.0);
    g("office") + g("retail") + g("industrial")
}
/// proforma.ts constructionLtc.
pub fn construction_ltc(mix: &crate::state::JsMap<JsNum>, credit_idx: f64, appetite: f64) -> f64 {
    let spec = spec_share(mix);
    let base = 0.70 * spec + 0.70 * (1.0 - spec);
    let app = 0.5 + 0.5 * appetite;
    max(0.0, min(0.80, base * 1.0 * app * credit_idx))
}
/// proforma.ts reserveFor: the interest reserve a commitment needs over its months.
pub fn reserve_for(commitment: f64, rate_pct: f64, months: f64) -> f64 { commitment * DRAWN * (rate_pct / 100.0) * (months / 12.0) * 1.16 }
/// A CONSTRUCTION LOAN FLOATS OVER THE SHORT RATE WHILE IT BUILDS, and once the building opens it is over the ten-year, each
/// at the lender's own price: what it charges for a building going up, then what it charges for one that stands (a debt
/// fund's is its bridge loan's). Both are set the day the loan is signed. One lender's sheet: the 30-day rate plus a spread
/// during construction, then a Treasury rate plus its own spread.
/// https://www.capitalimpact.org/download/construction-tenant-improvement-rehab-loans
/// `rel` is what the borrower's record takes off. (points over the short rate, points over the ten-year)
pub fn construction_spreads(e: &Econ, name: &str, rel: f64) -> (f64, f64) {
    let d = desk(name);
    let px = e.deskPx.as_ref().and_then(|x| x.get(d.0));
    let standing = if T::get(T::LENDER_KIND, d.0) == Some("fund") { "junior" } else { "income" };
    (fixed(px.map_or(d.1, |px| super::pricing::live_spread(px, "construction", None)) - rel, 2),
        fixed(px.map_or(super::devmonth::MINI_PERM_SPREAD, |px| super::pricing::live_spread(px, standing, None)) - rel, 2))
}
/// What a construction loan costs this month at `spread` over the short rate.
pub fn building_rate(e: &Econ, spread: f64) -> f64 { super::pricing::bank_rate_pct(super::pricing::short_index_of(e), spread, 0.0, 0.0, 0.0) }
/// proforma.ts constructionRatePct(e, desk, rel) on the construction class.
pub fn construction_rate_pct(e: &Econ, name: &str, rel: f64) -> f64 { building_rate(e, construction_spreads(e, name, rel).0) }

/// Who asks for a construction loan, as the lenders read them: what their own record takes off the rate, and what each
/// desk will write for them (rivaldebt.rs `reach`).
pub struct Asker { rel: f64, rooms: [f64; 4] }
/// The player's name to `asker`; a firm's is its id, and None is nobody: the market's own price.
pub const YOU: &str = "player";
pub fn asker(s: &GameState, by: Option<&str>) -> Asker {
    let firm = by.filter(|b| *b != YOU).and_then(|b| s.rivals.iter().find(|r| r.id == b));
    let rec = if by == Some(YOU) { s.creditRec.as_ref() } else { firm.and_then(|r| r.creditRec.as_ref()) };
    let v = super::bidder::record_spread(s, rec);
    // (the opening's jobs are struck before any lender's books are)
    if s.month.0 <= 0.0 { return Asker { rel: if v == 0.0 { 0.0 } else { -v }, rooms: [f64::INFINITY; 4] }; }
    let ls = s.lenders.as_deref().unwrap_or(&[]);
    let seen = firm.map(|r| super::rivaldebt::rooms_for(s, &r.id));
    let rooms = DESKS.map(|d| match ls.iter().position(|l| l.name == d.0) {
        None => f64::INFINITY,
        Some(i) => match &seen {
            Some(x) => x[i],
            None if by == Some(YOU) => super::rivaldebt::room_for_you(s, &ls[i]),
            None => super::quote::spare_of(s, &ls[i]),
        },
    });
    Asker { rel: if v == 0.0 { 0.0 } else { -v }, rooms }
}

/// dev.ts constructionQuotes: every desk's quote on a job of this mix and cost, with why a desk is shut.
pub fn construction_quotes(s: &GameState, by: &Asker, mix: &crate::state::JsMap<JsNum>, cost_total: f64) -> Vec<Quote> {
    DESKS.iter().zip(by.rooms).map(|(d, room)| {
        let app = super::lenders::lender_appetite(s, d.0);
        let bank = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == d.0);
        // deskQuote
        let base = construction_ltc(mix, s.econ.creditIdx.0, app);
        let uncapped = min(d.4, base * d.3);
        let ltc = if cost_total > 0.0 { min(uncapped, room / (cost_total * 1.1)) } else { uncapped };
        let (spread, open_spread) = construction_spreads(&s.econ, d.0, by.rel);
        let open = app >= 0.12 && ltc > 0.02;
        let held = ltc < uncapped - 0.005;
        let ltc_max = fixed(max(0.0, ltc), 3);
        let why = if bank.is_some_and(|b| b.failedM.is_some()) { Some(format!("{} has failed.", d.0)) }
            else if app < 0.12 { Some(format!("{} has stopped new lending.", d.0)) }
            // the bank's own limit first: a small bank's limit, not the market, is what a big job runs into
            else if held && uncapped > 0.02 { Some(if room >= 1000.0 { format!("{} lends {} at most.", d.0, super::demand::money(room)) } else { format!("{} has nothing left to lend.", d.0) }) }
            else if ltc_max <= 0.02 { Some(format!("{} is not lending on spec buildings right now.", d.0)) }
            else { None };
        Quote { lender: d.0, rate_pct: building_rate(&s.econ, spread), spread, open_spread, ltc_max, points: d.2, open, held, why }
    }).collect()
}
/// The quote a builder takes that names no lender: the one its money costs least with, on the loan it wants (`wanted`, a
/// share of the cost; None: the most any of them lends). What a lender leaves it short of that is the builder's own money, at
/// the return a firm that builds to sell asks on it, so a bank a little cheaper that lends far less is not the cheaper one.
/// At the opening, and where none is open, the town's construction lender's.
pub fn best(s: &GameState, quotes: &[Quote], wanted: Option<f64>) -> usize {
    let home = || quotes.iter().position(|q| q.lender == T::CONSTRUCTION_LENDER).unwrap();
    if s.month.0 <= 0.0 { return home(); }
    let most = quotes.iter().filter(|q| q.open).fold(0.0, |a, q| max(a, q.ltc_max));
    let loan = min(most, wanted.unwrap_or(most));
    let ask = T::get(T::CAPITAL_PREMIUM, "merchant_builder").unwrap();
    let own = super::dealview::equity_base(&s.econ) + (ask[0] + ask[1]) / 2.0;
    let cost = |q: &Quote| { let lends = min(loan, q.ltc_max); lends * q.all_in() + (loan - lends) * own };
    (0..quotes.len()).filter(|&i| quotes[i].open).reduce(|a, b| if cost(&quotes[b]) < cost(&quotes[a]) { b } else { a }).unwrap_or_else(home)
}
/// The desk whose terms the month's land prices and building margins are struck on: the one the market can borrow
/// from at least cost (`strike`, once a month). A state from before it was kept reads the town's construction lender.
pub fn lender_now(e: &Econ) -> &'static (&'static str, f64, f64, f64, f64) { desk(e.constructionLender.as_deref().unwrap_or(T::CONSTRUCTION_LENDER)) }
pub fn strike(s: &mut GameState) {
    let mut mix = crate::state::JsMap::new();
    mix.set("office", JsNum(1.0));
    let quotes = construction_quotes(s, &asker(s, None), &mix, super::balloon::MIN_NEW_LOAN);
    let name = quotes[best(s, &quotes, None)].lender;
    s.econ.constructionLender = Some(name.to_string());
    s.econ.constructionAppetite = Some(JsNum(fixed(super::lenders::lender_appetite(s, name), 4)));
}

/// A CONSTRUCTION LOAN IS SIGNED: what it costs over its index for as long as it lasts, and the part of it its lender keeps
/// (rivaldebt.rs `lead`). `back`: what the same lender is repaid of the loan it takes the place of. A firm's job by its place
/// in the city's list, then yours by its deed.
pub(super) fn sign_job(s: &mut GameState, ji: usize, spread: f64, open_spread: f64, back: f64) {
    let j = &s.cityJobs.as_ref().unwrap()[ji];
    let (bbl, firm, lender, amount) = (j.bbl.clone(), j.firmId.clone(), j.lender.clone(), j.commitment.map_or(0.0, |v| v.0));
    // (one that has failed signs nothing: what other banks hold of its loan stays theirs)
    let open = lender.as_ref().is_none_or(|l| s.lenders.iter().flatten().any(|x| x.name == *l && x.failedM.is_none()));
    let share = match (&firm, &lender) { _ if !open => j.share, (Some(f), Some(l)) => super::rivaldebt::lead(s, l, super::rivaldebt::Borrower::Firm(f), &bbl, amount, back), _ => None };
    let j = &mut s.cityJobs.as_mut().unwrap()[ji];
    (j.share, j.spread, j.openSpread) = (share, lender.as_ref().map(|_| JsNum(spread)), lender.as_ref().map(|_| JsNum(open_spread)));
}
pub fn sign_yours(s: &mut GameState, bbl: &str, spread: f64, open_spread: f64, back: f64) {
    let Some((lender, amount)) = s.developments.get(bbl).and_then(|d| Some((d.lender.clone()?, d.commitment.0))).filter(|x| x.1 > 0.0) else { return };
    let share = super::rivaldebt::lead(s, &lender, super::rivaldebt::Borrower::You, bbl, amount, back);
    let d = s.developments.get_mut(bbl).unwrap();
    (d.share, d.spread, d.openSpread) = (share, Some(JsNum(spread)), Some(JsNum(open_spread)));
}
/// The month's rate on a loan signed at `spread` over the short rate (None: one from before spreads were kept, at its rate).
pub(super) fn this_month(e: &Econ, spread: Option<JsNum>, rate: JsNum) -> JsNum { spread.map_or(rate, |v| JsNum(building_rate(e, v.0))) }

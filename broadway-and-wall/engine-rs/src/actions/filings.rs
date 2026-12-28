//! The player's filings and withdrawals: a tax appeal (tax.ts fileTaxAppeal), a contest
//! of a landmarking (zoning.ts contestLandmark), and a deal-by-deal raise withdrawn (raise.ts cancelRaise). Each as the TypeScript action does it; a refusal hands the state back as it came (the
//! dispatcher restores it), a success hands back the clone TypeScript works on (no monthReserve: a clone drops it).
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::month::{appraise, credit, demand::money, econ::month_label, holding::HoldView, lots, planning, streetmonth, tables as T, value};
use crate::state::types::*;
use crate::state::JsNum;
use super::Outcome;

/// tax.ts COOLDOWN_M: months after an appeal is decided before the same deed can be appealed again.
const COOLDOWN_M: f64 = 36.0;

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
fn info(s: &GameState, text: String, bbl: Option<&str>) -> NewsItem {
    NewsItem { q: s.month, kind: NewsItemKind::Info, text, bbl: bbl.map(str::to_string), why: None, lease: None }
}

/// An appeal's terms. `annual`: the bill comes down by that a year; `yours`: what of that you keep, a year.
/// `worth`: what you keep until the city assesses again (`until`), less the fee.
struct Appeal { assessed: f64, target: f64, fee: f64, months: f64, odds: f64, annual: f64, yours: f64, until: f64, worth: f64 }
/// tax.ts taxAppealQuote, or None where there is nothing to appeal.
fn tax_appeal_quote(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Option<Appeal> {
    let h = s.holdings.get(bbl)?.clone();
    if h.groundLeased == Some(true) || h.taxAppeal.is_some() { return None; }
    let month = s.month.0;
    if h.lastTaxAppealM.map_or(f64::NEG_INFINITY, |v| v.0) + COOLDOWN_M > month { return None; }
    let assessed = round(h.assessed.map_or(h.costBasis.0, |v| v.0));
    let target = round(credit::owned_holding_value(s, dv, p, snap, &h));
    if !(target > 0.0) || assessed <= target * 1.05 { return None; }
    let over = assessed / target - 1.0;
    let annual = round((assessed - target) * value::tax_rate(&s.econ));
    let fee = round(max(7_500.0, annual * 0.35));
    let months = round(8.0 + min(10.0, over * 20.0));
    let odds = max(0.15, min(0.90, 0.25 + over * 1.8));
    // The board goes by the evidence on the day it decides (leasingmonth.rs tick_tax_appeals): it is won where the roll is
    // still over by a twentieth. So what it is worth is read as if value holds, with no odds in it. The roll is struck again
    // each REVAL_YEARS (monthclose.rs year_end_tax): a win lasts to then, and one decided after it is against the new roll.
    let rec = lots::resolve_rec(p, s, snap, bbl)?;
    let cycle = 12.0 * T::REVAL_YEARS;
    let decided = month + months;
    let (mut roll, mut until) = (assessed, ((month / cycle).floor() + 1.0) * cycle);
    if decided >= until {
        until += cycle;
        let mk = crate::month::land::market_kept(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_deref());
        roll = round(value::freehold_value(&lp, &rec, &s.econ, h.condition.as_str(), h.condIdx.map(|c| c.0)) * crate::month::mark::market_adj(s, &rec));
    }
    // what a vacant floor or a gross lease leaves you to pay, your part of the building, and no more than an abatement leaves
    let saves = |abated: bool| {
        let bill = |v: f64| { let mut x = HoldView::of(&h); x.assessed = Some(v); if !abated { x.tax_abate = None; } appraise::property_tax_yr(&rec, &x, &s.econ) };
        if roll > target * 1.05 { max(0.0, bill(roll) - bill(target)) * crate::month::sale::tax_share(s, &h) } else { 0.0 }
    };
    let span = until - decided;
    let abated = h.taxAbate.as_ref().map_or(0.0, |x| max(0.0, min(span, x.untilM.0 - decided)));
    let kept = (if abated > 0.0 { saves(true) * abated } else { 0.0 } + saves(false) * (span - abated)) / 12.0;
    let (yours, worth) = (round(kept * 12.0 / span), round(kept) - fee);
    Some(Appeal { assessed, target, fee, months, odds, annual, yours, until, worth })
}

/// tax.ts taxAppealQuote(s, parcels, bbl), read-only: the appeal's terms, or null.
pub fn read(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    if name != "taxAppealQuote" { return None; }
    let bbl = arg_str(a, 0).to_string();
    Some(lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        match tax_appeal_quote(s, &mut dv, p, &mut snap, &bbl) {
            Some(q) => serde_json::json!({ "assessed": q.assessed, "target": q.target, "annualSavings": q.annual, "fee": q.fee, "months": q.months, "odds": q.odds,
                "yours": q.yours, "untilM": q.until, "worth": q.worth }),
            None => Value::Null,
        }
    }))
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    let bbl = arg_str(a, 0).to_string();
    Some(match name {
        // raise.ts cancelRaise(s, bbl): the raise withdrawn; legal costs sunk, soft commitments released
        "cancelRaise" => {
            if !s.raises.as_ref().is_some_and(|r| r.get(&bbl).is_some()) { return Some(Outcome::err("You are not raising money for that lot.")); }
            s.monthReserve = None;
            s.raises.as_mut().unwrap().remove(&bbl);
            let n = info(s, "You stopped raising money. Legal fees are not refunded, and investor commitments are released.".into(), None);
            s.news.insert(0, n);
            Outcome::ok()
        }
        // sim.ts hangUpOnCall(s, bbl): an owner's open call declined (its approach dropped); the state itself where none is
        // open (TypeScript copies the state shallowly: the month's noted reserve stays)
        "hangUpOnCall" => {
            let open = s.approaches.get(&bbl).is_some_and(|a| a.inbound == Some(true) && !a.refused && a.ask.is_some_and(|x| x.0 != 0.0 && !x.0.is_nan()));
            if !open { return Some(Outcome { keep: true, ..Outcome::default() }) }
            s.approaches.remove(&bbl);
            Outcome { keep: true, ..Outcome::default() }
        }
        // raise.ts closeRaiseNow(s, parcels, bbl): the raise closed early with what is circled, if half the target is in
        "closeRaiseNow" => {
            let Some(r) = s.raises.as_ref().and_then(|r| r.get(&bbl)) else { return Some(Outcome::err("You are not raising money for that lot.")) };
            let have = r.committed.0.iter().fold(0.0, |t, (_, v)| t + v.0);
            if have < 0.5 * r.target.0 { return Some(Outcome::err(format!("Closing needs half the target committed. So far: {} of {}.", money(have), money(r.target.0)))); }
            s.monthReserve = None;
            if lots::with_parcels(|p| crate::month::raise::close_raise(s, p, &bbl)) { Outcome::ok() }
            else { Outcome::err(s.news.first().map_or_else(|| "the close failed".to_string(), |n| n.text.clone())) }
        }
        // tax.ts fileTaxAppeal(s, parcels, bbl): the fee paid (the line funds it), the appeal on file
        "fileTaxAppeal" => lots::with_parcels(|p| {
            let Some(h) = s.holdings.get(&bbl) else { return Outcome::err("You do not own that property.") };
            if h.taxAppeal.is_some() { return Outcome::err("That assessment is already under appeal."); }
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            let Some(Appeal { assessed, target, fee, months, odds, .. }) = tax_appeal_quote(s, &mut dv, p, &mut snap, &bbl) else {
                return Outcome::err("An appeal needs an assessment more than 5% above market value and no appeal decided in the last 3 years.");
            };
            let (cash, line, total) = credit::spendable(s, &mut dv, p, &mut snap, true);
            if total < fee {
                return Outcome::err(format!("The appeal costs {} up front. You can spend {} ({} cash, {} on the line of credit).", money(fee), money(total), money(cash), money(line)));
            }
            s.monthReserve = None;
            // the clone TypeScript works on is a new state to the line's memo
            credit::loc_memo_clear();
            credit::fund_and_book(s, &mut dv, p, &mut snap, fee, "taxes", true, None);
            let month = s.month.0;
            s.holdings.get_mut(&bbl).unwrap().taxAppeal = Some(HoldingTaxAppeal {
                filedM: JsNum(month), decideM: JsNum(month + months), assessedAtFile: JsNum(assessed), target: JsNum(target), fee: JsNum(fee), odds: JsNum(odds),
            });
            let text = format!("Tax appeal filed: assessed at {}, market evidence {}. Cost {}. Decision in {} months.",
                money(assessed), money(target), money(fee), crate::fmt::number_to_string(months));
            let n = info(s, text, Some(&bbl));
            s.news.insert(0, n);
            Outcome { msg: Some("Assessment appealed.".into()), ..Outcome::ok() }
        }),
        // zoning.ts contestLandmark(s, parcels, bbl): counsel retained against a calendared (or designated) building
        "contestLandmark" => lots::with_parcels(|p| {
            let month = s.month.0;
            let designated = s.landmarks.as_ref().is_some_and(|l| l.get(&bbl).is_some());
            let cal = s.landmarkCalendar.as_ref().and_then(|c| c.get(&bbl)).cloned().or_else(|| designated.then(|| GameStateLandmarkCalendarEntry {
                calM: JsNum(month), voteM: JsNum(month + planning::LANDMARK_HEARING_M), contest: None, designated: Some(true) }));
            let Some(cal) = cal else { return Outcome::err("No landmark hearing is planned for this building.") };
            if s.holdings.get(&bbl).is_none() { return Outcome::err("Only the owner can contest a designation."); }
            if cal.contest.is_some() { return Outcome::err("You are already contesting it."); }
            let Some((noi, needed, hardship, counsel)) = planning::landmark_hardship(s, p, &bbl) else { return Outcome::err("There is no building here to designate.") };
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            let total = credit::fundable_on(s, &mut dv, p, &mut snap, true, &bbl);
            if total < counsel { return Outcome::err(format!("Legal cost for the hearing is {}. You can spend {}.", money(counsel), money(total))); }
            s.monthReserve = None;
            credit::loc_memo_clear();
            credit::fund_and_book(s, &mut dv, p, &mut snap, counsel, "dev", true, Some(&bbl));
            let was_designated = cal.designated == Some(true);
            let vote = cal.voteM.0;
            let mut entry = cal;
            entry.contest = Some(GameStateLandmarkCalendarEntryContest { by: "player".into(), m: JsNum(month), cost: JsNum(counsel) });
            s.landmarkCalendar.get_or_insert_with(crate::state::JsMap::new).set(&bbl, entry);
            let addr = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &bbl).map_or_else(|| bbl.clone(), |r| r.address) };
            let text = format!("Lawyers hired to {} of {addr} ({}). The commission {} {}. {}",
                if was_designated { "apply for hardship relief from the landmarking" } else { "contest the landmarking" }, money(counsel),
                if was_designated { "hears it in" } else { "votes in" }, month_label(vote),
                if hardship { format!("NOI is {} a year, under the {} needed for a reasonable return. The hardship case holds today.", money(noi), money(needed)) }
                else { format!("NOI is {} a year, over the {} needed for a reasonable return. The hardship case does not hold today.", money(noi), money(needed)) });
            let n = info(s, text, None);
            s.news.insert(0, n);
            Outcome { msg: Some("Contested.".into()), ..Outcome::ok() }
        }),
        _ => return None,
    })
}

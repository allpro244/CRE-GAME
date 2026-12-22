//! The player's filings and withdrawals: a tax appeal (tax.ts fileTaxAppeal), a variance application and a contest
//! of a landmarking (zoning.ts fileVariance, contestLandmark), and a deal-by-deal raise withdrawn (raise.ts cancelRaise). Each as the TypeScript action does it; a refusal hands the state back as it came (the
//! dispatcher restores it), a success hands back the clone TypeScript works on (no monthReserve: a clone drops it).
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::month::{credit, demand::money, econ::month_label, lots, planning, streetmonth, value};
use crate::state::types::*;
use crate::state::JsNum;
use super::Outcome;

/// tax.ts COOLDOWN_M: months after an appeal is decided before the same deed can be appealed again.
const COOLDOWN_M: f64 = 36.0;

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
fn info(s: &GameState, text: String, bbl: Option<&str>) -> NewsItem {
    NewsItem { q: s.month, kind: NewsItemKind::Info, text, bbl: bbl.map(str::to_string), why: None, lease: None }
}

/// tax.ts taxAppealQuote: (assessed, target, fee, months, odds, annual savings), or None where there is nothing to appeal.
fn tax_appeal_quote(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Option<(f64, f64, f64, f64, f64, f64)> {
    let h = s.holdings.get(bbl)?.clone();
    if h.groundLeased == Some(true) || h.taxAppeal.is_some() { return None; }
    if h.lastTaxAppealM.map_or(f64::NEG_INFINITY, |v| v.0) + COOLDOWN_M > s.month.0 { return None; }
    let assessed = round(h.assessed.map_or(h.costBasis.0, |v| v.0));
    let target = round(credit::owned_holding_value(s, dv, p, snap, &h));
    if !(target > 0.0) || assessed <= target * 1.05 { return None; }
    let over = assessed / target - 1.0;
    let annual = round((assessed - target) * value::tax_rate(&s.econ));
    let fee = round(max(7_500.0, annual * 0.35));
    let months = round(8.0 + min(10.0, over * 20.0));
    let odds = max(0.15, min(0.90, 0.25 + over * 1.8));
    Some((assessed, target, fee, months, odds, annual))
}

/// tax.ts taxAppealQuote(s, parcels, bbl), read-only: the appeal's terms, or null.
pub fn read(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    if name != "taxAppealQuote" { return None; }
    let bbl = arg_str(a, 0).to_string();
    Some(lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        match tax_appeal_quote(s, &mut dv, p, &mut snap, &bbl) {
            Some((assessed, target, fee, months, odds, annual)) => serde_json::json!({ "assessed": assessed, "target": target, "annualSavings": annual, "fee": fee, "months": months, "odds": odds }),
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
            let n = info(s, "You stopped raising money. The legal fees are spent and the investors' promises are released.".into(), None);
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
            if have < 0.5 * r.target.0 { return Some(Outcome::err(format!("You can close once half the target is promised. So far: {} of {}.", money(have), money(r.target.0)))); }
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
            let Some((assessed, target, fee, months, odds, _)) = tax_appeal_quote(s, &mut dv, p, &mut snap, &bbl) else {
                return Outcome::err("You can appeal only when the assessment is more than 5% above today's market value and no appeal was decided in the last 3 years.");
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
            let text = format!("Tax appeal filed: assessed at {}, market evidence says {}. It cost {}. The board decides in {} months.",
                money(assessed), money(target), money(fee), crate::fmt::number_to_string(months));
            let n = info(s, text, Some(&bbl));
            s.news.insert(0, n);
            Outcome { msg: Some("Assessment appealed.".into()), ..Outcome::ok() }
        }),
        // zoning.ts fileVariance(s, parcels, bbl, targetFar?): the application filed and its fees paid (the line funds them)
        "fileVariance" => lots::with_parcels(|p| {
            if s.holdings.get(&bbl).is_none() { return Outcome::err("You must own it to apply."); }
            // zoning.ts pendingVariances: the map, or an old save's single application
            let pending: crate::state::JsMap<VarianceApplication> = match (&s.varianceApps, &s.varianceApp) {
                (Some(m), _) => m.clone(),
                (None, Some(v)) => { let mut m = crate::state::JsMap::new(); m.set(&v.bbl, v.clone()); m }
                (None, None) => crate::state::JsMap::new(),
            };
            if pending.get(&bbl).is_some() { return Outcome::err("Application already pending for this site."); }
            if s.landmarks.as_ref().is_some_and(|l| l.get(&bbl).is_some()) { return Outcome::err("This is a landmark. What can be built here cannot change."); }
            let target = a.get(1).and_then(Value::as_f64);
            let Some(q) = planning::variance_filing_quote(s, p, &bbl, target) else {
                let mut snap = lots::TownSnap::new(s, p);
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, &bbl) else { return Outcome::err("There is no parcel there to apply about.") };
                if rec.lotArea.0 == 0.0 || rec.lotArea.0.is_nan() {
                    let merged = s.merged.as_ref().and_then(|m| m.get(&bbl)).is_some_and(|x| !x.is_empty());
                    return Outcome::err(if merged {
                        format!("{} is part of an assemblage: its land was joined to a bigger site. Apply on the main lot of that site.", rec.address)
                    } else {
                        format!("{} has no lot area on record, so there is no site to grant relief on. That is a fault in the game, not a rule. Please report the address.", rec.address)
                    });
                }
                return Outcome::err("Nothing to apply for here.");
            };
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            let (cash, line, total) = credit::spendable(s, &mut dv, p, &mut snap, true);
            if total < q.cost {
                return Outcome::err(format!("The application fees are {}. You can spend {} ({} cash, {} on the line of credit).", money(q.cost), money(total), money(cash), money(line)));
            }
            s.monthReserve = None;
            credit::loc_memo_clear();
            credit::fund_and_book(s, &mut dv, p, &mut snap, q.cost, "dev", true, Some(&bbl));
            let month = s.month.0;
            let mut apps = pending;
            apps.set(&bbl, VarianceApplication { bbl: bbl.clone(), filedM: JsNum(month), decideM: JsNum(month + q.months), cost: JsNum(q.cost),
                grant: JsNum(q.grant), targetFar: Some(JsNum(q.target_far)), odds: None });
            s.varianceApps = Some(apps);
            s.varianceApp = None;
            let addr = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &bbl).map_or_else(|| bbl.clone(), |r| r.address) };
            let text = format!("Application filed at {addr}: {} FAR over the district maximum. The board decides in {}. On today's record your lawyers read it as {}.",
                crate::fmt::to_fixed(q.grant, 1), month_label(month + q.months), q.findings);
            let n = info(s, text, None);
            s.news.insert(0, n);
            Outcome { msg: Some("Filed.".into()), ..Outcome::ok() }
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
            let (_, _, total) = credit::spendable(s, &mut dv, p, &mut snap, true);
            if total < counsel { return Outcome::err(format!("Lawyers for the hearing cost {}. You can spend {}.", money(counsel), money(total))); }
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
                if hardship { format!("Today the building earns {} a year against the {} a reasonable return needs, so the hardship case holds.", money(noi), money(needed)) }
                else { format!("Today it earns {} a year, over the {} a reasonable return needs, so the hardship case does not hold yet.", money(noi), money(needed)) });
            let n = info(s, text, None);
            s.news.insert(0, n);
            Outcome { msg: Some("Contested.".into()), ..Outcome::ok() }
        }),
        _ => return None,
    })
}

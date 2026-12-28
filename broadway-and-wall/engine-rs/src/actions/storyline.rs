//! THE CAST (storyline.ts `headliners`): the handful of firms that matter to the player right now, each with where
//! it is in its story (arcOf), why it was picked, what is coming for it (comingFor, with plans.ts firmPlanLine) and its
//! kind of money (labelOf). A read: it answers the Headliner list as TypeScript builds it, the firm itself (`r`) as the
//! state holds it. labelOf (queries.rs) and beatsBetween (stories.rs) are already answered; this is the rest of the file.
use serde_json::{Map, Value};
use crate::fmt::{number_to_string as ns, to_fixed};
use crate::jsnum::min;
use crate::month::demand::money;
use crate::month::firmops::js_sort_by;
use crate::month::tables::{self as T, START_YEAR};
use crate::month::{dealview, firmplans, lots, mark, mind, planning, value};
use crate::state::types::*;
use crate::state::JsMap;
use super::Outcome;

type P = JsMap<ParcelRecord>;

/// The cast's arm; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    match name {
        // (s, parcels, max = 6, trouble = true: with the firms in trouble; the net worth chart is of the others that matter)
        "headliners" => {
            let max = args.first().and_then(Value::as_f64).unwrap_or(6.0);
            let with_trouble = args.get(1).and_then(Value::as_bool).unwrap_or(true);
            let s: &GameState = s;
            Some(Outcome { ret: Some(lots::with_parcels(|p| headliners(s, p, max, with_trouble))), ..Default::default() })
        }
        _ => None,
    }
}

fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn has(x: &Option<String>) -> bool { x.as_deref().is_some_and(|v| !v.is_empty()) }
fn yr(m: f64) -> String { ns(START_YEAR + (m / 12.0).floor()) }
fn plural(k: f64) -> &'static str { if k == 1.0 { "" } else { "s" } }
fn plans_include(s: &GameState, r: &Rival, plan: &str) -> bool { mind::mind_of(s, r).r#box.plans.iter().any(|p| p.as_str() == plan) }

#[derive(Clone, Copy, PartialEq)]
enum Role { Trouble, Nemesis, Neighbour, HighFlyer, Circling, Upstart }
const ROLES: [Role; 5] = [Role::Nemesis, Role::Neighbour, Role::HighFlyer, Role::Circling, Role::Upstart];
impl Role {
    fn key(self) -> &'static str {
        match self { Role::Trouble => "trouble", Role::Nemesis => "nemesis", Role::Neighbour => "neighbour", Role::HighFlyer => "highFlyer", Role::Circling => "circling", Role::Upstart => "upstart" }
    }
}

/// A firm that cannot pay its way: months behind on its loans, or else what the next twelve months ask of it over all it can
/// find for them (rent, cash, its credit line, money its investors still owe it). `reserve` counts a loan falling due at what
/// a new one would not cover, so a refinance that will not go through is in it.
fn trouble(s: &GameState, town: &crate::month::maturities::Town, r: &Rival) -> Option<Trouble> {
    let behind = r.stressMs.map_or(0.0, |v| v.0);
    if behind > 0.0 { return Some(Trouble::Behind(behind)); }
    if !(r.debt.0 > 0.0) { return None; }
    let q = crate::month::position::position_of(s, Some(town), r);
    let short = q.reserve - (q.cash + q.line + q.uncalled);
    if short > 0.0 { Some(Trouble::Short(short, q.reserve)) } else { None }
}
#[derive(Clone, Copy)]
enum Trouble { Behind(f64), Short(f64, f64) }

/// storyline.ts headliners(s, parcels, max)
pub fn headliners(s: &GameState, p: &P, max: f64, with_trouble: bool) -> Value {
    let live: Vec<&Rival> = s.rivals.iter().filter(|r| r.failedM.is_none()).collect();
    if live.is_empty() { return Value::Array(Vec::new()); }
    let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
    let mk = crate::month::land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    let marks: Vec<(f64, f64)> = live.iter().map(|r| {
        let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
        let m = mark::mark_rival(s, &lp, &recs, r);
        (m.aum, m.ltv)
    }).collect();
    let mut my_districts: Vec<&str> = Vec::new();
    let mut my_blocks: Vec<&str> = Vec::new();
    for b in s.holdings.keys() {
        if let Some(rec) = p.get(b) { my_districts.push(&rec.district); if !rec.block.is_empty() { my_blocks.push(&rec.block); } }
    }
    let ci = s.econ.creditIdx.0;
    let month = s.month.0;
    let distress_on_tape = s.listings.iter().filter(|l| l.distress == Some(true)).count() as f64;
    let score = |role: Role, i: usize| -> f64 {
        let r = live[i];
        match role {
            Role::Trouble => 0.0,   // (picked on its own, below)
            Role::Nemesis => {
                let t = s.street.as_ref().and_then(|m| m.get(&r.id));
                let paper = s.firmHeldLoans.iter().flatten().filter(|x| x.firmId == r.id).count() as f64 * 10.0;
                t.map_or(0.0, |t| t.beats.0 * 2.0 + t.insults.0 - t.deals.0 * 0.5) + paper
            }
            Role::Neighbour => {
                let mut k = 0.0;
                for b in &r.bbls {
                    let Some(rec) = p.get(b) else { continue };
                    if !rec.block.is_empty() && my_blocks.contains(&rec.block.as_str()) { k += 3.0; }
                    else if my_districts.contains(&rec.district.as_str()) { k += 1.0; }
                }
                for j in s.cityJobs.iter().flatten() {
                    if j.firmId.as_deref() != Some(r.id.as_str()) { continue; }
                    if let Some(rec) = p.get(&j.bbl) { if my_blocks.contains(&rec.block.as_str()) || my_districts.contains(&rec.district.as_str()) { k += 3.0; } }
                }
                k
            }
            Role::HighFlyer => if ci >= 1.0 { marks[i].1 * 10.0 } else { 0.0 },
            Role::Circling => if plans_include(s, r, "buy_debt") && r.cash.0 > 0.0 { distress_on_tape + (1.0 - ci) * 10.0 } else { 0.0 },
            Role::Upstart => if r.bornM.0 > 0.0 && month - r.bornM.0 < 120.0 { 10.0 - (month - r.bornM.0) / 12.0 + r.bbls.len() as f64 * 0.3 } else { 0.0 },
        }
    };
    let mut taken = vec![false; live.len()];
    let mut out: Vec<Value> = Vec::new();
    // FIRMS IN TROUBLE, half the list of six. The table above it already names every firm in default, so one place goes to
    // the longest behind and the rest to the firms about to be.
    if with_trouble {
        let places = (max / 2.0).floor() as usize;
        let town = crate::month::maturities::Town::new(s, p);
        let (mut behind, mut short): (Vec<(usize, f64)>, Vec<(usize, f64, f64)>) = (Vec::new(), Vec::new());
        for (i, r) in live.iter().enumerate() {
            match trouble(s, &town, r) { Some(Trouble::Behind(n)) => behind.push((i, n)), Some(Trouble::Short(x, need)) => short.push((i, x, need)), None => {} }
        }
        js_sort_by(&mut behind, |a, b| b.1 - a.1);
        // the largest part of its bills it has no money for
        js_sort_by(&mut short, |a, b| b.1 / b.2 - a.1 / a.2);
        let late = |x: &(usize, f64)| (x.0, format!("Behind on its loans, {} mo", ns(x.1)));
        let mut picks: Vec<(usize, String)> = behind.iter().take(places.min(1)).map(late).collect();
        picks.extend(short.iter().take(places - picks.len()).map(|x| (x.0, format!("{} short of its next 12 months of bills", money(x.1)))));
        picks.extend(behind.iter().skip(1).take(places - picks.len()).map(late));
        for (i, why) in picks {
            taken[i] = true;
            out.push(headline(s, p, &snap, live[i], Some(Role::Trouble), marks[i].1, Some(&why)));
        }
    }
    for role in ROLES {
        if out.len() as f64 >= max { break; }
        let (mut best, mut bs) = (None, 0.0);
        for i in 0..live.len() {
            if taken[i] { continue; }
            let v = score(role, i);
            if v > bs { bs = v; best = Some(i); }
        }
        let Some(i) = best else { continue };
        taken[i] = true;
        out.push(headline(s, p, &snap, live[i], Some(role), marks[i].1, None));
    }
    // fill to `max` with the biggest firms not yet shown
    let mut rest: Vec<usize> = (0..live.len()).filter(|&i| !taken[i]).collect();
    js_sort_by(&mut rest, |&a, &b| (marks[b].0 - live[b].debt.0) - (marks[a].0 - live[a].debt.0));
    for i in rest {
        if out.len() as f64 >= max { break; }
        out.push(headline(s, p, &snap, live[i], None, marks[i].1, Some("One of the biggest firms in the city")));
    }
    Value::Array(out)
}

fn headline(s: &GameState, p: &P, snap: &std::cell::RefCell<lots::TownSnap>, r: &Rival, role: Option<Role>, ltv: f64, why: Option<&str>) -> Value {
    let mut o = Map::new();
    o.insert("r".into(), serde_json::to_value(r).unwrap_or(Value::Null));
    if let Some(role) = role { o.insert("role".into(), Value::String(role.key().into())); }
    o.insert("arc".into(), Value::String(match arc_of(s, r, ltv) {
        // it cannot pay the year ahead: that is not steady, whatever its leverage
        "steady" | "deploying" | "raising" if role == Some(Role::Trouble) => "strained",
        a => a,
    }.into()));
    let why = match (why, role) { (Some(w), _) => w.to_string(), (None, Some(role)) => why_line(s, r, role), _ => String::new() };
    o.insert("why".into(), Value::String(why));
    o.insert("coming".into(), Value::Array(coming_for(s, p, snap, r, ltv).into_iter().map(Value::String).collect()));
    o.insert("label".into(), Value::String(label_of(s, r)));
    Value::Object(o)
}

/// storyline.ts arcOf: where a firm is in its story.
fn arc_of(s: &GameState, r: &Rival, ltv: f64) -> &'static str {
    if r.failedM.is_some() {
        return if r.takenPrivateM.is_some() || has(&r.takenOverBy) { "takenOver" } else if r.retiredM.is_some() { "steady" } else { "foreclosed" };
    }
    let stress = r.stressMs.map_or(0.0, |v| v.0);
    if stress >= 6.0 { return "crisis"; }
    if stress > 0.0 { return "strained"; }
    let age = s.month.0 - r.bornM.0;
    if r.bornM.0 > 0.0 && age < 6.0 { return "raising"; }
    if r.uncalled.map_or(0.0, |v| v.0) > 0.0 && age < 36.0 { return "deploying"; }
    let max = crate::month::takeprivate::ltv_ceiling(s, r);
    if max > 0.0 && ltv > max * 0.9 { return "overreaching"; }
    "steady"
}

/// storyline.ts labelOf: its kind of money, capitalised.
fn label_of(s: &GameState, r: &Rival) -> String {
    let l = T::get(T::CAPITAL_LABEL, mind::mind_of(s, r).capital.as_str()).unwrap_or("");
    let mut c = l.chars();
    c.next().map_or(String::new(), |f| f.to_uppercase().collect::<String>() + c.as_str())
}

fn why_line(s: &GameState, r: &Rival, role: Role) -> String {
    let t = s.street.as_ref().and_then(|m| m.get(&r.id));
    match role {
        Role::Trouble => String::new(),   // (said where it is picked)
        Role::Nemesis => match t {
            Some(t) => format!("Beat you {} time{}{}", ns(t.beats.0), plural(t.beats.0),
                if truthy(t.insults.0) { format!(", and you have insulted them {}", ns(t.insults.0)) } else { String::new() }),
            None => "Your most frequent opponent".into(),
        },
        Role::Neighbour => "Owns or is building next to your buildings".into(),
        Role::HighFlyer => "The most leveraged firm in the boom".into(),
        Role::Circling => "Has cash to buy bad loans and distressed buildings".into(),
        Role::Upstart => format!("Raised in {} and growing", yr(r.bornM.0)),
    }
}

/// plans.ts firmPlanLine: its own plan for the building that matters most to it (bestPlan, with the view planValues
/// makes when it is handed none).
fn firm_plan_line(s: &GameState, p: &P, snap: &std::cell::RefCell<lots::TownSnap>, r: &Rival) -> Option<String> {
    if r.failedM.is_some() || r.bbls.is_empty() { return None; }
    let mut order: Vec<(&str, f64)> = r.bbls.iter().filter_map(|b| p.get(b).map(|rec| (b.as_str(), if rec.bldgArea.0 > 0.0 { rec.bldgArea.0 } else { rec.lotArea.0 }))).collect();
    js_sort_by(&mut order, |x, y| { let d = y.1 - x.1; if truthy(d) { d } else if x.0 < y.0 { -1.0 } else if x.0 > y.0 { 1.0 } else { 0.0 } });
    let mk = crate::month::land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    for (b, _) in order {
        let Some(rec) = lots::resolve_rec(p, s, &mut snap.borrow_mut(), b) else { continue };
        let land = rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0);
        let view = if land { None } else {
            // the player's own deed is its year's appraisal (a write in Rust's port): on a copy; anyone else's, the read
            let mark = if s.holdings.get(&rec.bbl).is_some() { planning::market_appraisal(&mut s.clone(), p, &rec, &rec.bbl, None) }
                else { crate::month::tape::market_appraisal_as(s, &lp, &rec, &rec.bbl, None) };
            dealview::deal_view(s, &lp, &rec, &rec.bbl, mark, None, None, false, false, false, false)
        };
        if !land && view.is_none() { continue; }
        let lot = mk.as_ref().and_then(|m| firmplans::lot_of(s, &rec, m));
        // (as its owner: what it would buy is no guide to what it does with what it has)
        let o = firmplans::PlanOpts { owner: true, ..Default::default() };
        if let Some(pv) = firmplans::plan_values(s, r, &rec, view.as_ref(), &o, false, lot.as_ref()).into_iter().next() {
            return Some(format!("At {}: {}", rec.address, pv.label));
        }
    }
    None
}

/// storyline.ts comingFor: what is coming for the firm, at most three lines.
fn coming_for(s: &GameState, p: &P, snap: &std::cell::RefCell<lots::TownSnap>, r: &Rival, ltv: f64) -> Vec<String> {
    let mut out = Vec::new();
    let month = s.month.0;
    for x in s.firmHeldLoans.iter().flatten() {
        if x.firmId != r.id { continue; }
        let w = s.workouts.as_ref().and_then(|ws| ws.get(&x.bbl));
        let addr = p.get(&x.bbl).map_or_else(|| x.bbl.clone(), |rec| rec.address.clone());
        out.push(match w.and_then(|w| if w.stage.as_str() == "foreclosure" { w.saleM } else { None }) {
            Some(sale) => format!("Has filed to foreclose on your loan at {addr}: the auction is in {}", yr(sale.0)),
            None => format!("Holds your defaulted loan on {addr}, and wants the building"),
        });
    }
    if let Some(plan) = firm_plan_line(s, p, snap, r) { out.push(plan); }
    let ex = crate::month::firmwinddown::exit_clock(r);
    let (mut end_m, mut hard_m) = (ex.map(|e| e.0), ex.map(|e| e.1));
    for b in &r.bbls {
        if let Some(e) = crate::month::team::deed_end_m(s, r, b) {
            end_m = Some(min(end_m.unwrap_or(e), e));
            hard_m = Some(min(hard_m.unwrap_or(e + T::FUND_EXTENSION_M), e + T::FUND_EXTENSION_M));
        }
    }
    let hold = if end_m.is_none() { planned_hold_m(s, r) } else { 0.0 };
    if let (Some(e), Some(h)) = (end_m, hard_m) {
        if !r.bbls.is_empty() && e - month <= 24.0 {
            let k = r.bbls.len() as f64;
            let why = if r.homeBy.is_some() { "its investors want their money back".to_string() }
                else if r.sellByM.is_some() { "its heirs are selling".to_string() }
                else { format!("its fund's term {} {}", if e <= month { "ended" } else { "ends" }, yr(e)) };
            out.push(format!("Must sell {} building{} by {}: {why}", ns(k), plural(k), yr(h)));
        }
    }
    if hold > 0.0 {
        let mut due = 0.0;
        for b in &r.bbls {
            if let Some(since) = r.heldSince.as_ref().and_then(|h| h.get(b)).map(|v| v.0) {
                if since + hold - month <= 24.0 && since + hold - month > 0.0 { due += 1.0; }
            }
        }
        if due > 0.0 { out.push(format!("Its planned hold ends on {} building{} by {}", ns(due), plural(due), yr(month + 24.0))); }
    }
    let mut nb = 0.0;
    for b in &r.bbls {
        let m = r.extendedTo.as_ref().and_then(|e| e.get(b)).map(|v| v.0)
            .or_else(|| s.cityLoans.as_ref().and_then(|c| c.get(b)).filter(|x| x.obligorId == r.id).map(|x| x.maturityM.0));
        if let Some(m) = m { if m - month <= 12.0 && m >= month { nb += 1.0; } }
    }
    if nb > 0.0 { out.push(format!("{} loan{} due within a year, {}% LTV overall", ns(nb), plural(nb), to_fixed(ltv * 100.0, 0))); }
    // assembly: the first block (in the order the firm's deeds name them) where it holds two lots or more
    let mut by_block: Vec<(&str, f64)> = Vec::new();
    for b in &r.bbls {
        let Some(k) = p.get(b).map(|rec| rec.block.as_str()).filter(|k| !k.is_empty()) else { continue };
        match by_block.iter_mut().find(|(x, _)| *x == k) { Some(e) => e.1 += 1.0, None => by_block.push((k, 1.0)) }
    }
    for (block, k) in by_block {
        if k < 2.0 { continue; }
        let total = p.0.iter().filter(|(_, rec)| rec.block == block).count() as f64;
        if total > k && plans_include(s, r, "assemble") {
            let addr = p.0.iter().find(|(_, rec)| rec.block == block).map_or(block.to_string(), |(_, rec)| rec.address.clone());
            out.push(format!("Holds {} of {} lots on the block at {addr}", ns(k), ns(total)));
            break;
        }
    }
    for j in s.cityJobs.iter().flatten() {
        if j.firmId.as_deref() != Some(r.id.as_str()) || j.orphaned == Some(true) { continue; }
        let months = j.deliverM.0 - month;
        if months > 0.0 && months <= 18.0 {
            let addr = p.get(&j.bbl).map_or_else(|| j.bbl.clone(), |rec| rec.address.clone());
            out.push(format!("Finishes {addr} in {} month{}: {}k sf of {}", ns(months), plural(months), to_fixed(j.sf.0 / 1000.0, 0), match j.r#use.as_str() { "multifamily" => "apartments", "mixed" => "mixed use", u => u }));
        }
    }
    let unc = r.uncalled.map_or(0.0, |v| v.0);
    if unc > 1_000_000.0 { out.push(format!("{} of investor capital uncalled", money(unc))); }
    out.truncate(3);
    out
}

/// rivals.ts plannedHoldM: the mandate's hold, months (none for a closed-end fund or an open hold).
fn planned_hold_m(s: &GameState, r: &Rival) -> f64 {
    let m = mind::mind_of(s, r);
    if m.horizon.get("kind").and_then(Value::as_str) == Some("closed_end") { return 0.0; }
    match m.holdYears.val() { Some(y) => 12.0 * y.0, None => 0.0 }
}

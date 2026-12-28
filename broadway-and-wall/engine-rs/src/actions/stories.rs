//! THE RUN'S STORY, AS THE SCREENS READ IT: the goal list (goals.ts newGoal, goalsOpen; goalDef is queries.rs's), the cause
//! ledger's lookups (why.ts whyAt, whyLatest, whyGet, whyChain), the month's digest (cycleDigest.ts cycleDigest,
//! deliveriesThisMonth, cityDeliveriesThisMonth) and the beats between two months (storyline.ts beatsBetween).
//! All reads: each leaves the state as handed and answers the function's return value (`ret`).
//!
//! A read of two months takes the later one as the state and the earlier one as its first argument (JSON), the
//! way queries.rs's periodRecap does. Proved by test/rs-action.mjs (test/rs-action/stories.mjs, `read: true`).
use serde_json::{json, Value};
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::round;
use crate::month::{lots, towngoals};
use crate::state::types::*;
use super::{arg, num, text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
fn n(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
fn json_of<T: serde::Serialize>(x: &T) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
/// An id or month argument: `undefined` (JSON null or absent) is None.
fn opt(args: &[Value], i: usize) -> Option<f64> { arg(args, i).as_f64() }
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }

// ---------------------------------------------------------------- goals.ts

/// goals.ts GOALS: (id, label, detail, years), in the order the screens list them.
const GOALS: [(GoalId, &str, &str, f64); 12] = [
    // the town fills these three in: which firm, how much, whose block (month/towngoals.rs). Twice in ten years is 7.2% a
    // year; five buildings left alone in five small towns made 2% to 4% (FINDINGS_DETAIL.md IDLE-SAFE). The years are
    // the terms of a wager the player takes, like those below: they decide what a card says, never what the town does
    (GoalId::Firm, "Pass a competitor", "Net worth above the firm ranked just over you", 10.0),
    (GoalId::Double, "Double your net worth", "Twice your net worth the day you picked it", 10.0),
    // [K] five years, as long as the shortest loans here run: one good year does not decide it
    (GoalId::Beat, "Outgrow the median competitor", "Net worth, over five years", 5.0),
    (GoalId::Space, "Own more space", "As much space as the next larger firm", 10.0),
    (GoalId::Block, "Own a block", "Every lot on one block", 20.0),
    (GoalId::Landlord, "Landlord", "500,000 sf leased across your buildings", 15.0),
    (GoalId::Builder, "Builder", "Deliver five buildings of your own", 20.0),
    (GoalId::Nw100, "$100M net worth", "$100M of net worth", 25.0),
    (GoalId::Street, "Largest firm", "The largest firm in the city at year end", 30.0),
    (GoalId::Manager, "Manager", "Raise a fund, invest it and return investors more than they put in", 15.0),
    (GoalId::Developer, "Developer", "Deliver fifteen buildings of your own", 30.0),
    (GoalId::Nw500, "$500M net worth", "$500M of net worth", 40.0),
];
/// Named by the town, not standing on the list (month/towngoals.rs).
fn of_town(id: GoalId) -> bool { matches!(id, GoalId::Firm | GoalId::Double | GoalId::Beat | GoalId::Space | GoalId::Block) }
fn goal_def_json(d: &(GoalId, &str, &str, f64)) -> Value { json!({ "id": d.0.as_str(), "label": d.1, "detail": d.2, "years": n(d.3) }) }
/// goals.ts goalDef: the goal's row, or Landlord for an id that is none.
pub fn goal_def(id: &str) -> &'static (GoalId, &'static str, &'static str, f64) { GOALS.iter().find(|g| g.0.as_str() == id).or_else(|| GOALS.iter().find(|g| g.0 == GoalId::Landlord)).unwrap() }
/// goals.ts goalsOpen: the goals a player could take on now, those the town names first (not the current one, not one already met).
fn goals_open(s: &mut GameState) -> Value {
    lots::with_parcels(|p| towngoals::today(s, p, |s| open_today(s, p)))
}
fn open_today(s: &GameState, p: &crate::state::JsMap<ParcelRecord>) -> Value {
    let met: Vec<GoalId> = s.pastGoals.iter().flatten().chain(s.goal.iter()).filter(|g| g.doneM.is_some()).map(|g| g.id).collect();
    let live = s.goal.as_ref().filter(|g| g.doneM.is_none() && g.failedM.is_none());
    {
        let mut out: Vec<Value> = towngoals::offers(s, p).into_iter()
            // (a goal to double your net worth is a new one each time it is met, not each time you look)
            .filter(|g| !live.is_some_and(|l| l.id == g.id && (l.target == g.target)))
            .map(|g| json!({ "id": g.id.as_str(), "label": g.label.as_deref().unwrap_or(goal_def(g.id.as_str()).1), "detail": g.detail, "years": n(goal_def(g.id.as_str()).3) })).collect();
        let mut snap = lots::TownSnap::new(s, p);
        out.extend(GOALS.iter().filter(|d| !of_town(d.0)).filter(|d| {
            if met.contains(&d.0) || live.is_some_and(|g| g.id == d.0) { return false; }
            let trial = towngoals::blank(d.0, s.month.0);
            let trial = Goal { base: s.delivered.filter(|d| d.0 > 0.0), ..trial };
            crate::month::summary::verdict_of(s, &trial, Some(p), Some(&mut snap)) != Some("done")
        }).map(goal_def_json));
        Value::Array(out)
    }
}

// ---------------------------------------------------------------- why.ts

fn why_get(s: &GameState, id: Option<f64>) -> Option<&WhyEvent> { crate::month::econ::why_get(s, id) }
/// why.ts whyLatest: the newest once-a-month event under a key prefix, looking back `back` months.
fn why_latest(s: &GameState, prefix: &str, back: f64) -> Option<f64> {
    let k = &s.why.as_ref()?.key;
    let mut m = s.month.0;
    while m >= s.month.0 - back {
        if let Some(id) = k.get(&format!("{prefix}:{}", number_to_string(m))).map(|v| v.0) { if truthy(id) && why_get(s, Some(id)).is_some() { return Some(id); } }
        m -= 1.0;
    }
    None
}
/// why.ts whyChain: from an event back through its first-listed cause, at most `depth` steps.
fn why_chain(s: &GameState, id: Option<f64>, depth: f64) -> Vec<&WhyEvent> {
    let mut out: Vec<&WhyEvent> = Vec::new();
    let mut seen: Vec<f64> = Vec::new();
    let mut e = why_get(s, id);
    while let Some(x) = e {
        if !((out.len() as f64) < depth) || seen.contains(&x.id.0) { break; }
        out.push(x);
        seen.push(x.id.0);
        e = why_get(s, x.c.as_ref().and_then(|c| c.first()).map(|v| v.0));
    }
    out
}

// ---------------------------------------------------------------- cycleDigest.ts

const CLASSES: [&str; 4] = ["office", "retail", "multifamily", "industrial"];
/// cycleDigest.ts cycleDigest(game, prev).
/// `pe` is the earlier state's econ as sent (the whole of it, or the three fields read: its capRate, cityVac and
/// indexRate), read where TypeScript reads it: an absent rate is NaN, an absent vacancy 0.
fn cycle_digest(g: &GameState, pe: Option<&Value>) -> Value {
    let e = &g.econ;
    let rate = e.indexRate.0;
    let cap = |e: &Econ, k: &str| e.capRate.get(k).map_or(f64::NAN, |v| v.0);
    let vac = |e: &Econ, k: &str| e.cityVac.get(k).map_or(0.0, |v| v.0);
    let num_at = |pe: &Value, f: &str, k: Option<&str>| { let v = pe.get(f); let v = match k { Some(k) => v.and_then(|m| m.get(k)), None => v }; v.and_then(Value::as_f64) };
    let pcap = |pe: &Value, k: &str| num_at(pe, "capRate", Some(k)).unwrap_or(f64::NAN);
    let pvac = |pe: &Value, k: &str| num_at(pe, "cityVac", Some(k)).unwrap_or(0.0);
    let caps: Vec<Value> = CLASSES.iter().map(|k| {
        let pct = cap(e, k);
        json!({ "cls": k, "pct": n(pct), "dBp": pe.map_or(Value::Null, |pe| n(round((pct - pcap(pe, k)) * 100.0))) })
    }).collect();
    let vacs: Vec<Value> = CLASSES.iter().map(|k| {
        json!({ "cls": k, "pct": n(vac(e, k) * 100.0), "dPp": pe.map_or(Value::Null, |pe| n(round((vac(e, k) - pvac(pe, k)) * 1000.0) / 10.0)) })
    }).collect();
    let (mut balloons, mut floating, mut owed) = (0.0, 0.0, 0.0);
    let m = g.month.0;
    for (_, h) in g.holdings.0.iter() {
        let Some(l) = h.loan.val() else { continue };
        owed += l.balance.0;
        if l.maturityM.0 - m <= 12.0 && l.maturityM.0 > m { balloons += 1.0; }
        if l.floating == Some(true) || l.product == "float" { floating += l.balance.0; }
    }
    // the share is of every dollar owed on the buildings, as the Debt page counts it: second loans and the facility too
    for (_, h) in g.holdings.0.iter() { owed += h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0); }
    if let Some(f) = g.facility.as_ref() { owed += f.balance.0; if f.floating == Some(true) { floating += f.balance.0; } }
    let under = g.developments.len() as f64 + g.cityJobs.iter().flatten()
        .filter(|j| !(g.built.get(&j.bbl).map_or(0.0, |b| b.bldgArea.0) > 0.0) && g.developments.get(&j.bbl).is_none()).count() as f64;
    let phase = json_of(&e.phase);
    let rumored = match e.rumoredPhase.val() { Some(r) => { let r = json_of(r); if r != phase { r } else { Value::Null } } None => Value::Null };
    json!({
        "month": n(m), "label": crate::month::econ::month_label(m), "phase": phase, "rumored": rumored, "ratePct": n(rate),
        "dRateBp": pe.map_or(Value::Null, |pe| n(round((rate - num_at(pe, "indexRate", None).unwrap_or(f64::NAN)) * 100.0))), "caps": caps, "vac": vacs,
        "balloons12": n(balloons), "floatingShare": n(if owed > 0.0 { floating / owed } else { 0.0 }), "underConstruction": n(under),
    })
}
/// cycleDigest.ts deliveriesThisMonth(prev, next): the deeds delivered ground-up this month.
fn deliveries_this_month(prev_devs: &[String], next: &GameState) -> Vec<String> {
    next.holdings.0.iter().filter(|(b, h)| h.deliveredM.is_some_and(|d| d.0 == next.month.0) && prev_devs.contains(b)).map(|(b, _)| b.clone()).collect()
}
/// cycleDigest.ts cityDeliveriesThisMonth(prev, next): the city's jobs that left the pipeline built this month.
fn city_deliveries_this_month(prev_jobs: &[String], next: &GameState) -> Vec<String> {
    let mut before: Vec<&str> = Vec::new();
    for b in prev_jobs { if !before.contains(&b.as_str()) { before.push(b); } }
    let after: Vec<&str> = next.cityJobs.iter().flatten().map(|j| j.bbl.as_str()).collect();
    before.into_iter().filter(|b| !after.contains(b) && next.built.get(b).is_some()).map(String::from).collect()
}

// ---------------------------------------------------------------- storyline.ts

/// storyline.ts beatsBetween(prev, next): what a spectator would stop the clock for.
fn beats_between(prev_rivals: &[Rival], prev_jobs: &[GameStateCityJobsItem], next: &GameState) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for r in &next.rivals {
        // `new Map(rivals.map(r => [r.id, r]))`: the last of a repeated id
        let Some(p) = prev_rivals.iter().rev().find(|x| x.id == r.id) else { out.push(format!("{} has raised a fund and is buying", r.name)); continue };
        let stress = |x: &Rival| x.stressMs.map_or(0.0, |v| v.0);
        if r.failedM.is_some() && p.failedM.is_none() {
            let by = r.takenOverBy.as_ref().and_then(|id| next.rivals.iter().find(|x| &x.id == id)).map(|x| x.name.clone());
            out.push(if r.retiredM.is_some() { format!("{} has wound up; the family keeps the buildings", r.name) }
                else if let Some(by) = by.filter(|b| !b.is_empty()) { format!("{by} has bought {} outright", r.name) }
                else if r.takenPrivateM.is_some() { format!("{} is yours", r.name) }
                else { format!("{} has failed; its buildings go to receivers", r.name) });
        } else if stress(r) >= 6.0 && stress(p) < 6.0 { out.push(format!("{} is six months behind on its debt", r.name)); }
    }
    for j in prev_jobs {
        let Some(fid) = j.firmId.as_deref().filter(|f| !f.is_empty()) else { continue };
        if j.orphaned == Some(true) || j.deliverM.0 != next.month.0 { continue; }
        if let Some(r) = next.rivals.iter().find(|x| x.id == fid) { out.push(format!("{} has delivered {}k sf of {}", r.name, to_fixed(j.sf.0 / 1000.0, 0), match j.r#use.as_str() { "multifamily" => "apartments", "mixed" => "mixed use", u => u })); }
    }
    out
}

/// The earlier state a two-month read is handed (its first argument), or the refusal to read it.
/// The earlier state's one field these reads compare (`key`), from the whole earlier state or from the part the
/// interface sends of it (`{ econ }`, `{ developments }`, ...: src/iface's `part:` kind, one field across where the
/// state is ~5 MB); None where no earlier state was given, null where it lacks the field.
fn earlier_part(args: &[Value], key: &str) -> Option<Value> {
    let v = arg(args, 0);
    if v.is_null() { return None; }
    Some(v.get(key).cloned().unwrap_or(Value::Null))
}
fn parsed<T: serde::de::DeserializeOwned + Default>(v: Value, what: &str) -> Result<T, Outcome> {
    if v.is_null() { return Ok(T::default()); }
    serde_json::from_value::<T>(v).map_err(|e| Outcome::err(format!("the earlier state's {what}: {e}")))
}
fn strings(v: Vec<String>) -> Value { Value::Array(v.into_iter().map(Value::String).collect()) }

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        // (id, month, s?): the third argument says whether the state is passed
        "newGoal" => {
            let (id, month) = (text(args, 0), num(args, 1));
            // one the town names, as it stands today; none by that name today is no goal
            if GoalId::from_js(&id).is_some_and(of_town) {
                let g = lots::with_parcels(|p| towngoals::today(s, p, |s| towngoals::offers(s, p))).into_iter().find(|g| g.id.as_str() == id);
                return Some(ans(g.as_ref().map_or(Value::Null, json_of)));
            }
            let mut g = serde_json::Map::new();
            g.insert("id".into(), arg(args, 0).clone());
            g.insert("setM".into(), n(month));
            g.insert("deadlineM".into(), n(month + goal_def(&id).3 * 12.0));
            if id.starts_with("nw") && arg(args, 2).as_bool() == Some(true) {
                let nw = lots::with_parcels(|p| crate::month::monthclose::portfolio_mark(s, p).0);
                g.insert("base".into(), n(crate::jsnum::round(nw)));
                g.insert("aim".into(), n(crate::month::summary::asks(goal_def(&id).0)));
            } else if id == "landlord" && arg(args, 2).as_bool() == Some(true) {
                let sf = lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); crate::month::summary::let_sf(s, Some(p), Some(&mut snap)) });
                g.insert("base".into(), n(crate::jsnum::round(sf)));
            } else if arg(args, 2).as_bool() == Some(true) { if let Some(d) = s.delivered.filter(|d| d.0 > 0.0) { g.insert("base".into(), n(d.0)); } }
            ans(Value::Object(g))
        }
        "goalsOpen" => ans(goals_open(s)),
        "whyAt" => ans(crate::month::econ::why_at(s, &text(args, 0)).map_or(Value::Null, n)),
        "whyLatest" => { let back = opt(args, 1).unwrap_or(12.0); ans(why_latest(s, &text(args, 0), back).map_or(Value::Null, n)) }
        "whyGet" => ans(why_get(s, opt(args, 0)).map_or(Value::Null, json_of)),
        "whyChain" => { let depth = opt(args, 1).unwrap_or(5.0); ans(Value::Array(why_chain(s, opt(args, 0), depth).into_iter().map(json_of).collect())) }
        // `prev?.econ`: no earlier state, or one without an econ, reads as none
        "cycleDigest" => match earlier_part(args, "econ") { Some(e) if !e.is_null() => ans(cycle_digest(s, Some(&e))), _ => ans(cycle_digest(s, None)) },
        "deliveriesThisMonth" => match earlier_part(args, "developments") {
            None => Outcome::err("deliveriesThisMonth: no earlier state"),
            Some(d) => { let before: Vec<String> = d.as_object().map_or_else(Vec::new, |m| m.keys().cloned().collect()); ans(strings(deliveries_this_month(&before, s))) }
        },
        "cityDeliveriesThisMonth" => match earlier_part(args, "cityJobs") {
            None => Outcome::err("cityDeliveriesThisMonth: no earlier state"),
            Some(j) => { let before: Vec<String> = j.as_array().map_or_else(Vec::new, |a| a.iter().filter_map(|x| x.get("bbl").and_then(|b| b.as_str()).map(String::from)).collect()); ans(strings(city_deliveries_this_month(&before, s))) }
        },
        "beatsBetween" => match (earlier_part(args, "rivals"), earlier_part(args, "cityJobs")) {
            (Some(r), Some(j)) => match (parsed::<Vec<Rival>>(r, "rivals"), parsed::<Vec<GameStateCityJobsItem>>(j, "cityJobs")) {
                (Ok(r), Ok(j)) => ans(strings(beats_between(&r, &j, s))),
                (Err(o), _) | (_, Err(o)) => o,
            },
            _ => Outcome::err("beatsBetween: no earlier state"),
        },
        _ => return None,
    })
}

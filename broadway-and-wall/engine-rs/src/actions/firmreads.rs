//! WHAT THE SCREENS READ OF THE FIRMS (RUST_PORT_PLAN.md, the interface's calls, group (b)): rivals.ts's reads of
//! a firm and its book, firm.ts's names, firmLog.ts's diary, firmMind.ts's words and firmCapital.ts's standing.
//! Each runs the Rust port on the state as handed, leaves it untouched and answers the TypeScript function's
//! return value (`ret`, JSON as JSON.stringify writes it).
//!
//! A Rival argument is passed as its id (`s.rivals.find(r => r.id === id)`); a firm not on the street answers
//! null (the interface never asks it). A parcel record is passed as its bbl (`resolveRec`). Proved by
//! test/rs-action.mjs (test/rs-action/firmreads.mjs).
use serde_json::{json, Map, Value};
use crate::jsnum::round;
use crate::month::tables as T;
use crate::month::{firmdeals, firmentry, flats, lots, mark, mind, value};
use crate::state::types::*;
use crate::state::JsNum;
use super::{arg, num, text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
fn n(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
fn json_of<T: serde::Serialize>(x: &T) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
/// A string enum's word, as its JSON writes it.
fn word<T: serde::Serialize>(x: &T) -> String { serde_json::to_value(x).ok().and_then(|v| v.as_str().map(String::from)).unwrap_or_default() }
fn firm<'a>(s: &'a GameState, id: &str) -> Option<&'a Rival> { s.rivals.iter().find(|r| r.id == id) }
fn with_rec<R>(s: &GameState, bbl: &str, f: impl FnOnce(&ParcelRecord) -> R) -> Option<R> {
    lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let rec = lots::resolve_rec(p, s, &mut snap, bbl)?;
        Some(f(&rec))
    })
}
/// An optional count argument: `undefined` (null or absent) is the default.
fn count(args: &[Value], i: usize, d: f64) -> f64 { arg(args, i).as_f64().unwrap_or(d) }
/// A truthy number (not 0, not NaN, there).
fn truthy(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    let a = text(args, 0);
    Some(match name {
        // ---- rivals.ts
        "marketAppetite" => ans(n(firmdeals::market_appetite(s))),
        "gradeOf" => ans(with_rec(s, &a, |rec| Value::String(flats::grade_of(s, rec).into())).unwrap_or(Value::Null)),
        "rivalCondition" => ans(firm(s, &a).map_or(Value::Null, |r| {
            let c = r.condIdx.map_or(0.8, |v| v.0);
            Value::String((if c > 0.78 { "good" } else if c > 0.52 { "standard" } else { "worn" }).into())
        })),
        // (r, rec): the firm's id, the record's bbl
        "assetGrade" => {
            let b = text(args, 1);
            ans(firm(s, &a).and_then(|r| with_rec(s, &b, |rec| Value::String(mark::asset_grade(s, r, rec).into()))).unwrap_or(Value::Null))
        }
        "markRival" => ans(firm(s, &a).map_or(Value::Null, |r| mark_rival_json(s, r))),
        "livingRivals" => ans(Value::Array(s.rivals.iter().filter(|r| r.failedM.is_none()).map(json_of).collect())),
        "firmEntryPitch" => {
            let p = firmentry::firm_entry_pitch(s);
            ans(json!({ "leverage": n(p.leverage), "product": n(p.product), "thin": n(p.thin), "pitch": n(p.pitch), "traded": n(p.traded), "firms": n(p.firms), "slots": n(p.slots), "distress": p.distress }))
        }
        // ---- firm.ts
        "firmName" => ans(Value::String(s.firm.as_ref().map_or_else(|| "You".into(), |f| f.name.clone()))),
        "firmShort" => ans(Value::String(s.firm.as_ref().map_or_else(|| "You".into(), |f| f.short.clone()))),
        "generateFirmName" => {
            let seed = num(args, 0);
            let f = T::FIRM_FIRST[(round(seed * 2654435761.0).abs() % T::FIRM_FIRST.len() as f64) as usize];
            let x = T::FIRM_SUFFIX[(round(seed * 40503.0).abs() % T::FIRM_SUFFIX.len() as f64) as usize];
            ans(json!({ "name": format!("{f} {x}"), "short": f }))
        }
        // ---- firmLog.ts
        "movesOf" => ans(Value::Array(moves_of(s, &a, count(args, 1, 12.0)).into_iter().map(json_of).collect())),
        "streetMoves" => {
            let (from, cap) = (num(args, 0), count(args, 1, 10.0));
            let mut out = Vec::new();
            for e in s.firmLog.as_deref().unwrap_or(&[]).iter().rev() {
                if out.len() as f64 >= cap { break; }
                if e.m.0 < from { break; }
                if word(&e.kind) != "year" { out.push(json_of(e)); }
            }
            ans(Value::Array(out))
        }
        // ---- firmMind.ts
        "mindOf" => ans(firm(s, &a).map_or(Value::Null, |r| json_of(&*mind::mind_of(s, r)))),
        "capitalLabel" => ans(T::get(T::CAPITAL_LABEL, &a).map_or(Value::Null, |l| Value::String(l.into()))),
        "planWord" => ans(T::get(T::PLAN_WORD, &a).map_or(Value::Null, |l| Value::String(l.into()))),
        // (m, indexRate): the firm's id for its mind, the rate or undefined
        "mandateLine" => {
            let rate = arg(args, 1).as_f64();
            ans(firm(s, &a).map_or(Value::Null, |r| Value::String(mandate_line(&mind::mind_of(s, r), rate.map(|x| x + crate::month::dealview::risk_ask(&s.econ))))))
        }
        // ---- firmCapital.ts
        "firmCapital" => ans(firm_capital(s)),
        // standing.ts firmTier: the tier and its name
        "firmTier" => { let f = crate::month::monthclose::firm_capital_read(s); ans(json!({ "tier": n(f.tier), "label": tier_label(f.tier) })) }
        "firmMilestonesHit" => {
            let mut out: Vec<(String, &str, f64)> = Vec::new();
            for &(id, label) in T::MILESTONE_LABELS { if let Some(at) = s.milestones.get(id) { out.push((id.into(), label, at.0)); } }
            // .sort((a, b) => a.atM - b.atM): stable, a NaN a tie
            crate::month::firmops::js_sort_by(&mut out, |x, y| x.2 - y.2);
            ans(Value::Array(out.into_iter().map(|(id, label, at)| json!({ "id": id, "label": label, "atM": n(at) })).collect()))
        }
        "nextFirmMilestone" => ans(T::MILESTONE_LABELS.iter().find(|(id, _)| s.milestones.get(id).is_none())
            .map_or(Value::Null, |(id, label)| json!({ "id": id, "label": label }))),
        // ---- firmCard.ts (positionOf is rivals.ts's)
        // (parcels, r): whether the interface hands the parcel table (true) or none (false), the firm's id
        "positionOf" => {
            let with_table = arg(args, 0).as_bool().unwrap_or(true);
            let id = text(args, 1);
            ans(firm(s, &id).map_or(Value::Null, |r| position_json(s, r, with_table)))
        }
        "beliefRows" => ans(firm(s, &a).map_or(Value::Null, |r| Value::Array(crate::month::appr::BUILT_CLASSES.iter().map(|k| {
            let (b, st) = (belief(s, Some(&r.id), k), belief(s, None, k));
            json!({ "k": k, "g": n(b.g.0), "gStreet": n(st.g.0), "vac": n(b.vac.0), "vacStreet": n(st.vac.0), "cap": n(b.cap.0), "capStreet": n(st.cap.0), "comps": n(b.nC.0) })
        }).collect()))),
        "cardLines" => ans(firm(s, &a).map_or(Value::Null, |r| card_lines(s, r))),
        // (parcels, r): with the table, or none (null)
        "latestPlan" => {
            let with_table = arg(args, 0).as_bool().unwrap_or(true);
            let id = text(args, 1);
            let r = firm(s, &id).cloned();
            ans(r.and_then(|r| if with_table { latest_plan(s, &r) } else { None }).unwrap_or(Value::Null))
        }
        _ => return None,
    })
}

/// beliefs.ts beliefOf, whole: the firm's belief of a class, else the street's, else the survey's.
fn belief(s: &GameState, id: Option<&str>, k: &str) -> ClassBelief {
    let b = s.beliefs.as_ref();
    let got = b.and_then(|b| b.get(id.unwrap_or("street"))).and_then(|a| a.c.get(k))
        .or_else(|| b.and_then(|b| b.get("street")).and_then(|a| a.c.get(k)));
    match got { Some(c) => c.clone(), None => crate::month::beliefs::from_survey(s, k) }
}

/// rivals.ts positionOf's return, as JSON.stringify writes it.
fn position_json(s: &GameState, r: &Rival, with_table: bool) -> Value {
    use crate::month::{maturities::Town, position};
    let p = if with_table { lots::with_parcels(|tb| { let town = Town::new(s, tb); position::position_of(s, Some(&town), r) }) } else { position::position_of(s, None, r) };
    let mut maturing = json!({ "n": super::jn(p.maturing_n), "balance": super::jn(p.maturing_balance) });
    if let Some(f) = p.maturing_first_m { maturing["firstM"] = super::jn(f); }
    let mut book = Map::new();
    for (k, c) in &p.book { book.insert(k.clone(), super::jn(*c)); }
    let t = &p.team;
    let mut o = json!({
        "cash": super::jn(p.cash), "line": super::jn(p.line), "committed": super::jn(p.committed), "uncalled": super::jn(p.uncalled), "debt": super::jn(p.debt),
        "maturing": maturing, "teamRoom": super::jn(p.team_room), "book": book,
        "noi12": super::jn(p.noi12), "uses12": super::jn(p.uses12), "reserve": super::jn(p.reserve), "deployable": super::jn(p.deployable),
        "lev": super::jn(p.lev), "ltvTarget": super::jn(p.ltv_target), "ltvMax": super::jn(p.ltv_max),
        "deadlines": json_of(&p.deadlines),
        "team": json!({ "holdY": super::jn(t.hold_y), "equityYr": super::jn(t.equity_yr), "dealEquity": super::jn(t.deal_equity), "sellsYr": super::jn(t.sells_yr), "planned": super::jn(t.planned), "acq": super::jn(t.acq), "N": super::jn(t.n), "slots": super::jn(t.slots), "L": super::jn(t.l), "am": super::jn(t.am) }),
        "staff": json_of(&p.staff),
    });
    if let Some((key, share)) = &p.top_district { o["topDistrict"] = json!({ "key": key, "share": super::jn(*share) }); }
    if let Some((inv, life)) = p.clock { o["clock"] = json!({ "investLeftM": super::jn(inv), "lifeLeftM": super::jn(life) }); }
    o
}

/// firmCard.ts cardLines: the card's headline lines, in plain words.
fn card_lines(s: &GameState, r: &Rival) -> Value {
    use crate::fmt::{number_to_string as ns, to_fixed};
    let m = mind::mind_of(s, r);
    let closed = m.horizon.get("kind").and_then(Value::as_str) == Some("closed_end");
    let end_y = || T::START_YEAR + (m.horizon.get("endM").and_then(Value::as_f64).unwrap_or(f64::NAN) / 12.0).floor();
    let fund = if truthy(r.fundSize) {
        let size = r.fundSize.unwrap().0;
        let vintage = T::START_YEAR + (r.fundM.unwrap_or(r.bornM).0 / 12.0).floor();
        let mut f = format!("Fund {}, ${}M, raised in {}", ns(r.funds.map_or(1.0, |v| v.0)), to_fixed(size / 1e6, 0), ns(vintage));
        if closed { f += &format!(" · ends {}", ns(end_y())); }
        if r.fundTerms.is_some() { f += &format!(" · up to {}% in one deal", to_fixed(100.0 * crate::month::fundlimits::firm_deal_share(r), 1).trim_end_matches(".0")); }
        if let Some(d) = r.fundDeployed { f += &format!(" · {}% invested", ns(round(100.0 * d.0 / size))); }
        Some(f)
    } else if closed { Some(format!("A closed-end fund ending {}", ns(end_y()))) } else { None };
    let e = &m.edge;
    let edge = [
        if e.buildCost.0 < 1.0 { match e.spec {
            Some(v) => format!("its own crews (builds {} buildings at {}% of a contractor's price)", crate::month::playerquote::build_tier(v.0), ns(round(100.0 * e.buildCost.0))),
            None => format!("its own crews (builds at {}% of a contractor's price)", ns(round(100.0 * e.buildCost.0))),
        } } else { String::new() },
        if e.leaseMonths.0 != 1.0 { format!("leases space in {}% of the market's time", ns(round(100.0 * e.leaseMonths.0))) } else { String::new() },
        if e.leaseRent.0 != 1.0 { format!("signs at {}% of market rent", ns(round(100.0 * e.leaseRent.0))) } else { String::new() },
    ].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" · ");
    let edge = if edge.is_empty() { "no edge on its record yet".to_string() } else { edge };
    let plans = m.r#box.plans.iter().map(|p| T::get(T::PLAN_WORD, &word(p)).unwrap_or("")).collect::<Vec<_>>().join(", ");
    let land = match word(&m.r#box.land).as_str() { "never" => "no land", "to_build" => "land only to build on", _ => "land to bank for the builders" };
    let worn = if m.r#box.worn { "worn and obsolete buildings too" } else { "standard buildings and better, nothing worn" };
    let build = match word(&m.build).as_str() { "to_sell" => "builds to sell", "to_hold" => "builds to hold", "own_use" => "builds for its own use", _ => "does not build" };
    let o = &m.outlook;
    let (g, c) = (o.optimism.0 * T::FORECAST_SD_G * 100.0, o.optimism.0 * T::FORECAST_SD_CAP * 100.0);
    let sgn = |x: f64| format!("{}{}", if x >= 0.0 { "+" } else { "\u{2212}" }, to_fixed(x.abs(), 2));
    let x = o.extrapolation.0;
    let trend = if x > 1.0 / 3.0 { "follows the trend it has seen" } else if x < -1.0 / 3.0 { "leans against the trend, expecting it to revert" } else { "carries little of the recent trend forward" };
    let mut out = json!({
        "mandate": mandate_line(&m, Some(s.econ.indexRate.0 + crate::month::dealview::risk_ask(&s.econ))),
        "edge": edge,
        "plans": plans,
        "box": format!("{land} · {worn} · {build}"),
        "outlook": format!("expects rent growth {} points a year against the survey and exit caps {} points · {trend}", sgn(g), sgn(-c)),
        "people": m.people.iter().map(|p| format!("{}, {}: {}", p.name, p.role.to_lowercase(), p.from)).collect::<Vec<_>>(),
    });
    if let Some(f) = fund { out["fund"] = Value::String(f); }
    out
}

/// firmCard.ts latestPlan: the plan the firm's own arithmetic picks today for the latest deed it bought and still
/// holds (plans.ts bestPlan, with the view planValues makes when it is handed none). None when it holds no buy.
fn latest_plan(s: &mut GameState, r: &Rival) -> Option<Value> {
    use crate::month::{dealview, firmplans, planning};
    let own: std::collections::HashSet<&str> = r.bbls.iter().map(String::as_str).collect();
    let b = moves_of(s, &r.id, f64::INFINITY).into_iter().find(|x| word(&x.kind) == "buy" && x.bbl.as_deref().is_some_and(|b| own.contains(b)))?.bbl.clone().unwrap();
    lots::with_parcels(|p| {
        let rec = p.get(&b)?.clone();
        let land = rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0);
        let mark = if land { 0.0 } else { planning::market_appraisal(s, p, &rec, &rec.bbl, None) };
        let s: &GameState = s;
        let mk = crate::month::land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let view = if land { None } else { dealview::deal_view(s, &lp, &rec, &rec.bbl, mark, None, None, false, false, false, false) };
        let lot = mk.as_ref().and_then(|m| firmplans::lot_of(s, &rec, m));
        let best = if !land && view.is_none() { None } else {
            firmplans::plan_values(s, r, &rec, view.as_ref(), &firmplans::PlanOpts::default(), false, lot.as_ref()).into_iter().next()
        };
        Some(best.map_or(Value::Null, |pv| json!({ "bbl": b, "address": rec.address.clone(), "plan": T::get(T::PLAN_WORD, pv.plan).unwrap_or("") })))
    }).or(Some(Value::Null))
}

/// firmLog.ts movesOf: a firm's moves, newest first.
pub fn moves_of<'a>(s: &'a GameState, id: &str, cap: f64) -> Vec<&'a FirmLogEntry> {
    let mut out = Vec::new();
    for e in s.firmLog.as_deref().unwrap_or(&[]).iter().rev() {
        if out.len() as f64 >= cap { break; }
        if e.firmId == id { out.push(e); }
    }
    out
}

/// rivals.ts markRival's return: { aum, noiYr, cashYr, landV, ltv, byBbl }.
fn mark_rival_json(s: &GameState, r: &Rival) -> Value {
    lots::with_parcels(|p| {
        let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
        let m = crate::month::land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, m.as_ref());
        let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
        let mk = mark::mark_rival(s, &lp, &recs, r);
        let mut by = Map::new();
        for (b, v, noi, cash) in &mk.by { by.insert(b.clone(), json!({ "v": n(*v), "noi": n(*noi), "cash": n(*cash) })); }
        json!({ "aum": n(mk.aum), "noiYr": n(mk.noi), "cashYr": n(mk.cash), "landV": n(mk.land_v), "ltv": n(mk.ltv), "byBbl": by })
    })
}

/// firmMind.ts mandateLine: "Core-plus fund · office and retail · targets 8.4% unlevered · 25% LTV, 35% at most · 7-year holds".
pub fn mandate_line(m: &FirmMind, index_rate: Option<f64>) -> String {
    let label = T::get(T::CAPITAL_LABEL, m.capital.as_str()).unwrap_or("");
    let mut cs = label.chars();
    let label = cs.next().map_or(String::new(), |c| c.to_uppercase().collect::<String>() + cs.as_str());
    let what = match m.r#box.classes.val() {
        Some(ks) => ks.iter().map(|k| T::get(T::CLASS_WORD, k.as_str()).unwrap_or("")).collect::<Vec<_>>().join(" and "),
        None => "any class".into(),
    };
    let tgt = match index_rate {
        Some(i) => format!("{}%", crate::fmt::to_fixed(i + m.premiumPp.0, 1)),
        None => format!("{} points over the base rate", crate::fmt::to_fixed(m.premiumPp.0, 1)),
    };
    let basis = match word(&m.basis).as_str() { "unlevered" => "unlevered", "levered_irr" => "levered IRR", _ => "its cost of space" };
    let hold = match m.holdYears.val() { None => m.r#box.keeps.map_or("no planned exit".to_string(), |k| format!("no planned exit, keeps a building about {} years", crate::fmt::number_to_string(k.0))), Some(y) => format!("{}-year holds", crate::fmt::number_to_string(y.0)) };
    format!("{label} · {what} · targets {tgt} {basis} · {}% LTV, {}% at most · {hold}",
        crate::fmt::number_to_string(round(m.ltvTarget.0 * 100.0)), crate::fmt::number_to_string(round(m.ltvMax.0 * 100.0)))
}

/// firmCapital.ts firmCapital: the player's firm's standing, four pillars and a tier (the scores are the year
/// mark's, monthclose::firm_capital_read).
pub fn firm_capital(s: &GameState) -> Value {
    let f = crate::month::monthclose::firm_capital_read(s);
    let (lender, exits, held) = (f.lender, f.exits, f.holdings);
    let details = [
        (if lender >= 70.0 { "Strong record with lenders, reflected in loan pricing" } else if lender >= 40.0 { "Average record with lenders" } else { "Little record with lenders yet" }).to_string(),
        if exits == 0.0 { "No profitable sale yet; forced sales do not count".into() } else { format!("{} profitable sale{}", crate::fmt::number_to_string(exits), if exits == 1.0 { "" } else { "s" }) },
        (if f.live_fund { "A fund is active" } else if f.fund_failed { "An earlier fund failed" }
         else if f.fund_realised { "A fund raised and paid back" } else { "No fund raised yet" }).to_string(),
        if f.nw >= 1e9 { "Net worth over $1 billion".into() } else if held >= 10.0 { format!("{} properties", crate::fmt::number_to_string(held)) }
        else if held == 0.0 { "No properties yet".into() } else { "Fewer than 10 properties".into() },
    ];
    let ids = [("lender", "Reputation with lenders"), ("exits", "Profitable sales"), ("vehicle", "Fund"), ("book", "Portfolio")];
    let hit = T::MILESTONE_LABELS.iter().filter(|(id, _)| s.milestones.get(id).is_some()).count() as f64;
    json!({
        "tier": n(f.tier),
        "label": tier_label(f.tier),
        "score": n(f.score),
        "pillars": (0..4).map(|i| json!({ "id": ids[i].0, "label": ids[i].1, "score": n(f.pillars[i]), "detail": details[i] })).collect::<Vec<_>>(),
        "milestonesHit": n(hit),
        "milestonesTotal": n(T::MILESTONE_LABELS.len() as f64),
    })
}
/// TIER_LABEL[tier]: an index off the list reads undefined (absent, as JSON writes it: null here).
fn tier_label(t: f64) -> Value { T::TIER_LABEL.iter().enumerate().find(|(i, _)| *i as f64 == t).map_or(Value::Null, |(_, l)| Value::String((*l).into())) }

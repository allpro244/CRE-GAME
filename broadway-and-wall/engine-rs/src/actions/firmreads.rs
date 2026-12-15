//! WHAT THE SCREENS READ OF THE FIRMS (RUST_PORT_PLAN.md, the interface's calls, group (b)): rivals.ts's reads of
//! a firm and its book, firm.ts's names, firmLog.ts's diary, firmMind.ts's words and firmCapital.ts's standing.
//! Each runs the Rust port on the state as handed, leaves it untouched and answers the TypeScript function's
//! return value (`ret`, JSON as JSON.stringify writes it).
//!
//! A Rival argument is passed as its id (`s.rivals.find(r => r.id === id)`); a firm not on the street answers
//! null (the interface never asks it). A parcel record is passed as its bbl (`resolveRec`). Proved by
//! test/rs-action.mjs (`read: true`).
use serde_json::{json, Map, Value};
use crate::jsnum::{max, min, round};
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
            ans(firm(s, &a).and_then(|r| with_rec(s, &b, |rec| Value::String(mark::asset_grade(r, rec).into()))).unwrap_or(Value::Null))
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
        "mindOf" => ans(firm(s, &a).map_or(Value::Null, |r| json_of(&mind::mind_of(s, r)))),
        "capitalLabel" => ans(T::get(T::CAPITAL_LABEL, &a).map_or(Value::Null, |l| Value::String(l.into()))),
        "planWord" => ans(T::get(T::PLAN_WORD, &a).map_or(Value::Null, |l| Value::String(l.into()))),
        // (m, indexRate): the firm's id for its mind, the rate or undefined
        "mandateLine" => {
            let rate = arg(args, 1).as_f64();
            ans(firm(s, &a).map_or(Value::Null, |r| Value::String(mandate_line(&mind::mind_of(s, r), rate))))
        }
        // ---- firmCapital.ts
        "firmCapital" => ans(firm_capital(s)),
        "firmMilestonesHit" => {
            let mut out: Vec<(String, &str, f64)> = Vec::new();
            for &(id, label) in T::MILESTONE_LABELS { if let Some(at) = s.milestones.get(id) { out.push((id.into(), label, at.0)); } }
            // .sort((a, b) => a.atM - b.atM): stable, a NaN a tie
            crate::month::firmops::js_sort_by(&mut out, |x, y| x.2 - y.2);
            ans(Value::Array(out.into_iter().map(|(id, label, at)| json!({ "id": id, "label": label, "atM": n(at) })).collect()))
        }
        "nextFirmMilestone" => ans(T::MILESTONE_LABELS.iter().find(|(id, _)| s.milestones.get(id).is_none())
            .map_or(Value::Null, |(id, label)| json!({ "id": id, "label": label }))),
        _ => return None,
    })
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
        None => format!("{} points over the loan index", crate::fmt::to_fixed(m.premiumPp.0, 1)),
    };
    let basis = match word(&m.basis).as_str() { "unlevered" => "unlevered", "levered_irr" => "levered IRR", _ => "its cost of space" };
    let hold = match m.holdYears.val() { None => "no planned exit".to_string(), Some(y) => format!("{}-year holds", crate::fmt::number_to_string(y.0)) };
    format!("{label} · {what} · targets {tgt} {basis} · {}% LTV, {}% at most · {hold}",
        crate::fmt::number_to_string(round(m.ltvTarget.0 * 100.0)), crate::fmt::number_to_string(round(m.ltvMax.0 * 100.0)))
}

/// firmCapital.ts firmCapital: the player's firm's standing, four pillars and a tier.
pub fn firm_capital(s: &GameState) -> Value {
    let clamp = |x: f64| max(0.0, min(1.0, x));
    let lender = if s.lenderRel.is_empty() { 20.0 } else {
        let mut t = 0.0;
        for (_, v) in &s.lenderRel.0 { t += v.0; }
        t / s.lenderRel.len() as f64
    };
    let exits = s.exits.iter().filter(|e| !e.forced.unwrap_or(false) && e.gain.0 > 0.0).count() as f64;
    let fund = s.fund.as_ref().and_then(|f| f.val());
    let live_fund = fund.is_some_and(|f| !f.settled.unwrap_or(false));
    let realised = fund.is_some_and(|f| f.settled.unwrap_or(false) && !f.failed.unwrap_or(false) && !truthy(f.inKind));
    let nw = match s.nwHistory.last() { Some(v) => v.0, None => s.cash.0 };
    let held = s.holdings.len() as f64;
    let hit = T::MILESTONE_LABELS.iter().filter(|(id, _)| s.milestones.get(id).is_some()).count() as f64;
    let failed = s.fundFailedM.is_some();
    let pillars = [
        ("lender", "Lender standing", clamp((lender - 20.0) / 80.0),
            (if lender >= 70.0 { "Desks know your name — paper prices it" } else if lender >= 40.0 { "Ordinary banking relationships" } else { "Thin file with the lenders in town" }).to_string()),
        ("exits", "Clean exits", clamp(exits / 8.0),
            if exits == 0.0 { "No profitable voluntary exit on the record".into() } else { format!("{} clean exit{} — LPs and desks notice", crate::fmt::number_to_string(exits), if exits == 1.0 { "" } else { "s" }) }),
        ("vehicle", "Vehicle", if live_fund { 1.0 } else if failed { 0.15 } else if realised { 0.75 } else { 0.0 },
            (if live_fund { "Live fund — LP capital on a second account" } else if failed { "A prior vehicle failed — the street remembers" }
             else if realised { "A fund raised and returned — a track record LPs can underwrite" } else { "No fund raised yet" }).to_string()),
        ("book", "Book", clamp(0.55 * min(1.0, max(1.0, nw).log10() / 9.0) + 0.45 * min(1.0, held / 40.0)),
            if nw >= 1e9 { "Billion-dollar book".into() } else if held >= 10.0 { format!("{} deeds · building the book", crate::fmt::number_to_string(held)) }
            else if held == 0.0 { "No deeds yet".into() } else { "Still building the book".into() }),
    ];
    let score = pillars.iter().fold(0.0, |a, p| a + p.2) / pillars.len() as f64;
    let tier = max(0.0, min(5.0, (score * 6.0 - 1e-9).floor()));
    json!({
        "tier": n(tier),
        "label": T::TIER_LABEL.get(tier as usize).map_or(Value::Null, |l| Value::String((*l).into())),
        "score": n(score),
        "pillars": pillars.iter().map(|(id, label, sc, d)| json!({ "id": id, "label": label, "score": n(*sc), "detail": d })).collect::<Vec<_>>(),
        "milestonesHit": n(hit),
        "milestonesTotal": n(T::MILESTONE_LABELS.len() as f64),
    })
}

//! WHO OWNS WHAT, READ: the owner cards and the register the Owners page is — a firm or a family with its book and
//! its accounts on one statement, and where you stand with it (ownership.ts ownerAt, ownerById, allOwners,
//! ownerIndex; their rivalAccounts and the statement). The index is struck fresh on each ask: TypeScript keeps it by
//! an epoch of the state (the month and the books' lengths), which serves the same books within a state.

use serde_json::{json, Map, Value};
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{max, round};
use crate::month::{brokercalls, holderfloor, lots, mark, mind, owners, tables as T};
use crate::month::maturities::Town;
use crate::state::types::{GameState, Holder, ParcelRecord, Rival, SellerKind};
use crate::state::JsMap;
use super::Outcome;

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }

/// ownership.ts statement: the year at today's marks from the book's worth, its income and its debt; each line rounded.
fn statement(noi: f64, leasing: f64, capex: f64, ga: f64, interest: f64, amort: f64) -> Value {
    let net = noi - leasing - capex - ga - interest - amort;
    json!({ "noi": round(noi), "leasing": round(leasing), "capex": round(capex), "ga": round(ga), "interest": round(interest), "amort": round(amort), "net": round(net) })
}

/// ownership.ts rivalAccounts: a firm's sheet and statement off its own marks.
fn rival_accounts(s: &GameState, town: &Town, r: &Rival) -> (Value, Value) {
    let m = town.read(s, |lp, recs, _| mark::mark_rival(s, lp, recs, r));
    let interest = r.debt.0 * (s.econ.indexRate.0 + 1.9) / 100.0;
    let amort = r.debt.0 / 30.0;
    let ga = crate::month::firmbills::firm_overhead_annual(s.econ.costIdx.0, m.aum) - crate::month::manage::kept_yr(Some(&m.run)) + crate::month::staff::firm_payroll_yr(s, r);
    let built = max(0.0, m.aum - m.land_v);
    let income = statement(m.noi, 0.0018 * built, 0.003 * built, ga, interest, amort);
    let sheet = json!({ "assets": round(m.aum), "debt": round(r.debt.0), "cash": round(r.cash.0), "equity": round(m.aum - r.debt.0 + r.cash.0), "ltv": m.ltv });
    (sheet, income)
}

/// firmMind.ts mandateLine: the firm's kind of money and mandate in a line.
fn mandate_line(m: &crate::state::types::FirmMind, index_rate: f64) -> String {
    let cap = m.capital.as_str();
    let label = T::get(T::CAPITAL_LABEL, cap).unwrap_or("");
    let mut cs = label.chars();
    let head = match cs.next() { Some(c) => c.to_uppercase().collect::<String>() + cs.as_str(), None => String::new() };
    let what = match m.r#box.classes.val() {
        Some(ks) => ks.iter().map(|k| match k.as_str() { "multifamily" => "apartments", x => x }).collect::<Vec<_>>().join(" and "),
        None => "any class".into(),
    };
    let tgt = format!("{}%", to_fixed(index_rate + m.premiumPp.0, 1));
    let basis = match m.basis.as_str() { "unlevered" => "unlevered", "levered_irr" => "levered IRR", _ => "its cost of space" };
    let hold = match m.holdYears.val() { None => m.r#box.keeps.map_or("no planned exit".to_string(), |k| format!("no planned exit, plans and borrows for about {} years", number_to_string(k.0))), Some(y) => format!("{}-year holds", number_to_string(y.0)) };
    format!("{head} \u{b7} {what} \u{b7} targets {tgt} {basis} \u{b7} {}% LTV, {}% at most \u{b7} {hold}", number_to_string(round(m.ltvTarget.0 * 100.0)), number_to_string(round(m.ltvMax.0 * 100.0)))
}

/// ownership.ts firmSellerKind: how a firm sits across the table, off its kind of money.
fn firm_seller_kind(r: &Rival) -> &'static str {
    match mind::source_of(r).as_str() { "family_office" => "local", "developer_owner" | "merchant_builder" => "developer", _ => "institution" }
}

fn view_of_rival(s: &GameState, town: &Town, r: &Rival, book: &[String]) -> Value {
    let (sheet, income) = rival_accounts(s, town, r);
    let t = s.street.as_ref().and_then(|x| x.get(&r.id));
    let (deals, beats, insults) = t.map_or((0.0, 0.0, 0.0), |t| (t.deals.0, t.beats.0, t.insults.0));
    let truthy = |x: f64| x != 0.0 && !x.is_nan();
    let mut parts: Vec<String> = Vec::new();
    if truthy(deals) { parts.push(format!("{} deal{} closed with you", number_to_string(deals), if deals == 1.0 { "" } else { "s" })); }
    if truthy(beats) { parts.push(format!("outbid you on {} deal{}", number_to_string(beats), if beats == 1.0 { "" } else { "s" })); }
    if truthy(insults) { parts.push(format!("{} negotiation{} ended badly", number_to_string(insults), if insults == 1.0 { "" } else { "s" })); }
    let m = mind::mind_of(s, r);
    let mut o = Map::new();
    o.insert("id".into(), json!(r.id)); o.insert("name".into(), json!(r.name));
    o.insert("capital".into(), json!(m.capital.as_str())); o.insert("mandate".into(), json!(mandate_line(&m, s.econ.indexRate.0 + crate::month::dealview::risk_ask(&s.econ))));
    o.insert("operator".into(), json!(true));
    o.insert("kind".into(), json!(if r.failedM.is_some() { "lender" } else { firm_seller_kind(r) }));
    o.insert("note".into(), json!(r.spawnedFrom.as_ref().map_or(String::new(), |f| format!("Founded by former {} staff.", f.firmName))));
    o.insert("since".into(), json!(T::START_YEAR + (r.bornM.0 / 12.0).floor()));
    o.insert("book".into(), json!(book)); o.insert("sheet".into(), sheet); o.insert("income".into(), income);
    o.insert("standing".into(), json!(if parts.is_empty() { "No prior deals.".to_string() } else { parts.join(" \u{b7} ") }));
    o.insert("rel".into(), json!({ "deals": deals, "offences": insults, "beats": beats }));
    o.insert("cold".into(), json!(false));
    if let Some(f) = r.failedM { o.insert("failedM".into(), json!(f.0)); }
    o.insert("stressed".into(), json!(r.stressMs.map_or(0.0, |v| v.0) > 0.0));
    Value::Object(o)
}

/// owners.ts standingWith: where you stand with a private holder, in words.
fn standing_with(s: &GameState, id: &str) -> String {
    let rel = s.holderRel.as_ref().and_then(|m| m.get(id));
    if brokercalls::is_cold(s, id) {
        let until = rel.and_then(|r| r.coldUntilM).map_or(0.0, |v| v.0);
        return format!("Not taking your calls until {}.", number_to_string(T::START_YEAR + (until / 12.0).floor()));
    }
    let off = rel.and_then(|r| r.offences).map_or(0.0, |v| v.0);
    let deals = rel.and_then(|r| r.deals).map_or(0.0, |v| v.0);
    if deals >= 3.0 { return format!("{} prior deals. Good relationship.", number_to_string(deals)); }
    if deals > 0.0 && off == 0.0 { return "Prior deals, no problems.".into(); }
    if off >= 2.0 { return format!("{} lowball offers from you on record.", number_to_string(off)); }
    if off == 1.0 { return "1 lowball offer from you on record.".into(); }
    "No prior deals.".into()
}

fn view_of_holder(s: &GameState, p: &JsMap<ParcelRecord>, town: &Town, h: &Holder, book: &[String]) -> Value {
    let a = town.read(s, |lp, _, _| { let mut snap = lots::TownSnap::new(s, p); holderfloor::holder_accounts(s, p, &mut snap, lp, h, book) });
    let raw = a.raw;
    let income = statement(raw.noi, raw.leasing, raw.capex, raw.ga, raw.interest, raw.amort);
    let sheet = json!({ "assets": a.assets, "debt": a.debt, "cash": a.cash, "equity": round(raw.assets - raw.debt + a.cash), "ltv": if raw.assets > 0.0 { raw.debt / raw.assets } else { 0.0 } });
    let rel = s.holderRel.as_ref().and_then(|m| m.get(&h.id));
    json!({
        "id": h.id, "name": h.name, "kind": h.kind.as_str(), "operator": false, "note": h.note, "since": h.since.0,
        "book": book, "sheet": sheet, "income": income, "standing": standing_with(s, &h.id),
        "rel": { "deals": rel.and_then(|r| r.deals).map_or(0.0, |v| v.0), "offences": rel.and_then(|r| r.offences).map_or(0.0, |v| v.0), "beats": 0 },
        "cold": brokercalls::is_cold(s, &h.id),
    })
}

/// ownership.ts ownerIndex: each owner's book — the firms' own lists first, in the roster's order, then every deed
/// a private holder has, in the table's order — and the firms by id.
type Books = std::rc::Rc<Vec<(String, Vec<String>)>>;
thread_local! {
    /// The held state's owner index (heldviews.rs held_key: the hold generation and the month), with the town it was
    /// read against. TypeScript keeps ownerIndex for the state object (ownership.ts, a WeakMap); rebuilt at every
    /// ownerAt it cost ~5 ms a call in the page's Rust, ~150 calls a month with Market open (RUST_PORT_PLAN.md,
    /// the switch-on's item 5).
    static OWNER_INDEX: std::cell::RefCell<Option<((u64, f64), usize, usize, Books)>> = const { std::cell::RefCell::new(None) };
}
/// ownership.ts ownerIndex: each owner's book, kept for the held state (any other state builds it afresh).
fn owner_index(s: &GameState, p: &JsMap<ParcelRecord>) -> Books {
    let Some(key) = crate::month::heldviews::held_key(s) else { return std::rc::Rc::new(owner_index_build(s, p)) };
    let town = (p as *const JsMap<ParcelRecord> as usize, p.0.len());
    if let Some(b) = OWNER_INDEX.with(|c| c.borrow().as_ref().filter(|(k, a, n, _)| *k == key && *a == town.0 && *n == town.1).map(|x| x.3.clone())) {
        return b;
    }
    let b: Books = std::rc::Rc::new(owner_index_build(s, p));
    OWNER_INDEX.with(|c| *c.borrow_mut() = Some((key, town.0, town.1, b.clone())));
    b
}
fn owner_index_build(s: &GameState, p: &JsMap<ParcelRecord>) -> Vec<(String, Vec<String>)> {
    let mut books: Vec<(String, Vec<String>)> = Vec::new();
    for r in &s.rivals { if !r.bbls.is_empty() { books.push((r.id.clone(), r.bbls.to_vec())); } }
    let mut snap = lots::TownSnap::new(s, p);
    // (what a lender is selling is in nobody's book)
    let lenders: std::collections::HashSet<&str> = crate::month::portfolios::lenders_sales(s).map(|x| x.0).collect();
    for (bbl, _) in &p.0 {
        if s.holdings.get(bbl).is_some() || lenders.contains(bbl.as_str()) { continue; }
        let Some(h) = owners::holder_of(s, p, &mut snap, bbl) else { continue };
        match books.iter_mut().find(|(id, _)| *id == h.id) { Some(b) => b.1.push(bbl.clone()), None => books.push((h.id.clone(), vec![bbl.clone()])) }
    }
    books
}

/// The month's city name for the public owner (ownership.ts).
const PUBLIC_NOTE: &str = "City-owned land. Not for sale.";

/// Whoever has a deed and is no owner in the register: the city, a lender selling it. No accounts are given for one.
fn not_an_owner(id: &str, name: &str, kind: &str, note: &str, since: f64, book: Value, city: bool) -> Value {
    json!({
        "id": id, "name": name, "kind": kind, "operator": false, "publicOwner": city, "note": note, "since": since, "book": book,
        "sheet": { "assets": 0, "debt": 0, "cash": 0, "equity": 0, "ltv": 0 },
        "income": { "noi": 0, "leasing": 0, "capex": 0, "ga": 0, "interest": 0, "amort": 0, "net": 0 },
        "standing": if city { "Not for sale." } else { "" }, "rel": { "deals": 0, "offences": 0, "beats": 0 }, "cold": false,
    })
}

fn owner_at(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Value {
    if s.holdings.get(bbl).is_some() { return Value::Null; }
    let idx = owner_index(s, p);
    let book_of = |id: &str| idx.iter().find(|(x, _)| x == id).map(|x| x.1.clone());
    let town = Town::new(s, p);
    if let Some(ri) = crate::month::deskcalls::owner_of(s, bbl) {
        let r = &s.rivals[ri];
        return view_of_rival(s, &town, r, &book_of(&r.id).unwrap_or_else(|| r.bbls.to_vec()));
    }
    let h = { let mut snap = lots::TownSnap::new(s, p); owners::named_on(s, p, &mut snap, bbl) };
    // (a lender, a trust or a receiver: its accounts are not the building's)
    if let Some(h) = h.as_ref().filter(|h| h.kind == SellerKind::Lender) {
        let book: Vec<&str> = crate::month::portfolios::lenders_sales(s).filter(|x| Some(x.1) == crate::month::portfolios::sells_for(s, bbl) && crate::month::deskcalls::owner_of(s, x.0).is_none()).map(|x| x.0).collect();
        return not_an_owner(&h.id, &h.name, "lender", &h.note, h.since.0, json!(book), false);
    }
    if let Some(h) = h { return view_of_holder(s, p, &town, &h, &book_of(&h.id).unwrap_or_else(|| vec![bbl.to_string()])); }
    if let Some(c) = s.civicLand.as_ref().and_then(|c| c.get(bbl)) {
        let note = if c.kind.as_str() == "park" { format!("{PUBLIC_NOTE} Planned park.") } else { PUBLIC_NOTE.to_string() };
        let book: Vec<String> = s.civicLand.as_ref().map_or_else(Vec::new, |c| c.keys().map(|k| k.to_string()).collect());
        return not_an_owner("city", "the City of Ashport", "institution", &note, T::START_YEAR, json!(book), true);
    }
    Value::Null
}

fn owner_by_id(s: &GameState, p: &JsMap<ParcelRecord>, id: &str) -> Value {
    let idx = owner_index(s, p);
    let town = Town::new(s, p);
    let book = idx.iter().find(|(x, _)| x == id).map(|x| x.1.clone());
    if let Some(r) = s.rivals.iter().find(|r| r.id == id) { return view_of_rival(s, &town, r, &book.unwrap_or_else(|| r.bbls.to_vec())); }
    let Some(book) = book.filter(|b| !b.is_empty()) else { return Value::Null };
    let h = { let mut snap = lots::TownSnap::new(s, p); owners::holder_of(s, p, &mut snap, &book[0]) };
    match h { Some(h) if h.id == id => view_of_holder(s, p, &town, &h, &book), _ => Value::Null }
}

#[allow(dead_code)]
fn all_owners(s: &GameState, p: &JsMap<ParcelRecord>) -> Value {
    let idx = owner_index(s, p);
    let town = Town::new(s, p);
    let mut out: Vec<(f64, Value)> = Vec::new();
    for (id, book) in idx.iter() {
        if let Some(r) = s.rivals.iter().find(|r| &r.id == id) { let v = view_of_rival(s, &town, r, book); out.push((v["sheet"]["assets"].as_f64().unwrap_or(f64::NAN), v)); continue; }
        let h = { let mut snap = lots::TownSnap::new(s, p); owners::holder_of(s, p, &mut snap, &book[0]) };
        if let Some(h) = h.filter(|h| &h.id == id) { let v = view_of_holder(s, p, &town, &h, book); out.push((v["sheet"]["assets"].as_f64().unwrap_or(f64::NAN), v)); }
    }
    crate::month::firmops::js_sort_by(&mut out, |a, b| b.0 - a.0);
    Value::Array(out.into_iter().map(|x| x.1).collect())
}

fn read(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    Some(match name {
        "ownerAt" => lots::with_parcels(|p| owner_at(s, p, arg_str(a, 0))),
        "ownerById" => lots::with_parcels(|p| owner_by_id(s, p, arg_str(a, 0))),
        "allOwners" => lots::with_parcels(|p| all_owners(s, p)),
        // ownerIndex(s, parcels): its books as [id, deeds] pairs in their order, and the firms' ids
        "ownerIndex" => lots::with_parcels(|p| {
            let idx = owner_index(s, p);
            json!({ "books": idx.iter().map(|(id, b)| json!([id, b])).collect::<Vec<_>>(), "rivals": s.rivals.iter().map(|r| r.id.clone()).collect::<Vec<_>>() })
        }),
        _ => return None,
    })
}

/// The reads here, as an action answers: the value, nothing moved.
pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    read(name, s, a).map(|v| Outcome { ret: Some(v), ..Outcome::ok() })
}

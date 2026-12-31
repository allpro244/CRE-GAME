//! THE CITY'S SMALL READS: City Hall's budget and debt, the central bank's chair, a block's and a district's keys,
//! the market's months of supply, a deed's concession package and supportable occupancy, the city's land, answered
//! as TypeScript answers them and nothing moved (citygov.ts revTotal, opSpend, cityDebt; market.ts chairStance;
//! space.ts blockKey, legDemand, monthsOfSupply; absorption.ts currentPackage, supportableOcc; demand.ts isCivicLand; households.ts payInDollars, mainlandStats; demand.ts blockReport; economy.ts economyByIndustry, firmBooks, firmLinks).
//! A budget's lines are asked by name ("lastFy", "mo", "fy" on econ.gov), a deed by its bbl, a parcel record by its
//! bbl as the town resolves it; a pure reader over a small object (a leg, a block's key) takes the object.

use serde_json::{json, Value};
use crate::month::lots;
use crate::state::types::GameState;
use super::Outcome;

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
fn arg_num(a: &[Value], i: usize) -> f64 { a.get(i).and_then(Value::as_f64).unwrap_or(f64::NAN) }
/// `x.k` as JavaScript adds it: a missing field is undefined, and undefined makes the sum NaN.
fn f(v: &Value, k: &str) -> f64 { v.get(k).and_then(Value::as_f64).unwrap_or(f64::NAN) }

/// economy.ts economyByIndustry: each industry's heads, firms, output, exports, margin against BEA's, its regional
/// purchase coefficient, the engine's and the register's head counts, and its oil bill at today's price. None before
/// the economy's first month.
fn economy_by_industry(s: &GameState) -> Value {
    use crate::month::tables as T;
    let Some(e) = s.economy.as_ref() else { return Value::Null };
    let Some(l) = e.last.val() else { return Value::Null };
    let n_ind = T::INDUSTRY_IDS.len();
    let (mut rev, mut ebitda, mut firms, mut named) = (vec![0.0; n_ind], vec![0.0; n_ind], vec![0.0; n_ind], vec![0.0; n_ind]);
    let f = &e.f;
    for n in 0..(e.L.slot.n.0 as usize) {
        let i = f.ind.get(n) as usize;
        rev[i] += f.rev.get(n); ebitda[i] += f.ebitda.get(n); firms[i] += 1.0;
        if f.id.get(n) >= 0.0 { named[i] += 1.0; }
    }
    let at = |v: &[crate::state::JsNum], i: usize| v.get(i).map_or(f64::NAN, |x| x.0);
    Value::Array(T::INDUSTRY_IDS.iter().enumerate().map(|(i, k)| {
        let x = at(&l.x, i);
        let exp = l.buy.get(i).map_or(f64::NAN, |b| at(b, 4));
        json!({
            "id": k, "label": T::INDUSTRY_LABELS[i],
            "heads": super::jn(at(&l.heads, i)), "namedHeads": super::jn(at(&l.namedHeads, i)), "impliedHeads": super::jn(at(&l.impliedHeads, i)),
            "namedFirms": super::jn(named[i]), "firms": super::jn(firms[i]),
            "output": super::jn(x), "exports": super::jn(exp), "exportShare": super::jn(if x > 0.0 { exp / x } else { 0.0 }),
            "margin": super::jn(if rev[i] > 0.0 { ebitda[i] / rev[i] } else { f64::NAN }), "marginBEA": super::jn(T::INDUSTRY_GOS[i]), "rpc": super::jn(at(&e.rpc, i)),
            "engHeads": super::jn(l.engHeads.as_deref().map_or(f64::NAN, |v| at(v, i))), "regEarners": super::jn(l.regEarners.as_deref().map_or(f64::NAN, |v| at(v, i))),
            "oilBill": super::jn(T::INDUSTRY_OIL[i] * l.oilReal.map_or(1.0, |v| v.0)),
        })
    }).collect())
}

/// economy.ts firmBooks: one of the economy's named firms, its statement — revenue by buyer, inputs by industry
/// (local and imported), its costs, margin and payout, its cash, debt and equity. None for a firm not in the books.
fn firm_books(s: &GameState, id: f64) -> Value {
    use crate::month::tables as T;
    const BUYER_TYPES: [&str; 5] = ["households", "firms", "government", "construction", "exports"];
    let Some(e) = s.economy.as_ref() else { return Value::Null };
    let Some(l) = e.last.val() else { return Value::Null };
    let f = &e.f;
    let Some(n) = (0..(e.L.slot.n.0 as usize)).find(|&k| f.id.get(k) == id) else { return Value::Null };
    let n_ind = T::INDUSTRY_IDS.len();
    let i = f.ind.get(n) as usize;
    let b: Vec<f64> = l.buy.get(i).map_or_else(Vec::new, |v| v.iter().map(|x| x.0).collect());
    let tot = { let t = b.iter().fold(0.0, |a, v| a + v); if t == 0.0 || t.is_nan() { 1.0 } else { t } };
    let rev = f.rev.get(n);
    let mut by = serde_json::Map::new();
    for (j, k) in BUYER_TYPES.iter().enumerate() { by.insert((*k).into(), json!(rev * b.get(j).copied().unwrap_or(f64::NAN) / tot)); }
    let mut inputs = serde_json::Map::new();
    for (j, k) in T::INDUSTRY_IDS.iter().enumerate() {
        let a = T::IO_A_FLAT[i * n_ind + j];
        let rpc = e.rpc.get(j).map_or(f64::NAN, |x| x.0);
        inputs.insert((*k).into(), json!({ "local": rev * a * rpc, "imported": rev * a * (1.0 - rpc) }));
    }
    let acc = crate::month::economy::Acc::Slot(n);
    json!({
        "id": id, "industry": T::INDUSTRY_IDS[i], "label": T::INDUSTRY_LABELS[i], "heads": f.hc.get(n),
        "revenue": rev, "revenueBy": Value::Object(by), "inputsBy": Value::Object(inputs),
        "wages": f.wages.get(n), "inputs": f.inputs.get(n), "rent": f.rent.get(n), "prodTax": f.prodTax.get(n), "interest": f.interest.get(n), "incomeTax": f.incomeTax.get(n),
        "ebitda": f.ebitda.get(n), "margin": if rev > 0.0 { f.ebitda.get(n) / rev } else { 0.0 }, "payout": f.payout.get(n),
        "cash": crate::month::economy::cash_of(&e.L, acc), "debt": crate::month::economy::debt_of(&e.L, acc), "equity": f.eq.get(n),
    })
}

fn read(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    Some(match name {
        // revTotal(L) / opSpend(L): L as econ.gov's lines by name
        "revTotal" | "opSpend" => {
            let gov = s.econ.gov.as_ref().map(|g| serde_json::to_value(g).unwrap());
            let Some(l) = gov.as_ref().and_then(|g| g.get(arg_str(a, 0))).filter(|l| l.is_object()) else { return Some(Value::Null) };
            if name == "revTotal" {
                let r = &l["rev"];
                json!(f(r, "property") + f(r, "payroll") + f(r, "sales") + f(r, "transfer") + f(r, "fees") + f(r, "aid") + f(r, "interest"))
            } else {
                let x = &l["spend"];
                json!(f(x, "services") + f(x, "schools") + f(x, "pensions") + f(x, "interest"))
            }
        }
        // cityDebt(g, kind?)
        "cityDebt" => match s.econ.gov.as_ref() { Some(g) => json!(crate::month::citygov::city_debt(g, a.first().and_then(Value::as_str))), None => Value::Null },
        "chairStance" => json!(crate::month::nation::chair_stance(arg_num(a, 0))),
        // blockKey(rec): `${rec.district || "—"}|${rec.block}`, rec as { district?, block }
        "blockKey" => {
            let r = a.first().cloned().unwrap_or(Value::Null);
            let d = match r.get("district") { Some(Value::String(x)) if !x.is_empty() => x.clone(), _ => "\u{2014}".into() };
            let block = match r.get("block") { Some(Value::String(x)) => x.clone(), Some(v) if v.is_number() => crate::fmt::number_to_string(v.as_f64().unwrap()), _ => "undefined".into() };
            json!(format!("{d}|{block}"))
        }
        // legDemand(l): l as { sf, demandSum, ... }
        "legDemand" => { let l = a.first().cloned().unwrap_or(Value::Null); let sf = f(&l, "sf"); json!(if sf > 0.0 { f(&l, "demandSum") / sf } else { 0.0 }) }
        "monthsOfSupply" => match crate::month::econ::months_of_supply(&s.econ, arg_str(a, 0)) { Some(v) => json!(v), None => Value::Null },
        // currentPackage(econ, h, use): the deed by its bbl
        "currentPackage" => match s.holdings.get(arg_str(a, 0)) { Some(h) => json!(crate::month::leasereads::current_package(&s.econ, h, arg_str(a, 1))), None => Value::Null },
        // supportableOcc(econ, rec, use?): the parcel record by its bbl
        "supportableOcc" => {
            let use_ = a.get(1).and_then(Value::as_str).map(String::from);
            let rec = lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, arg_str(a, 0)) });
            match rec { Some(r) => json!(crate::month::leasedesk::supportable_occ(&s.econ, &r, use_.as_deref())), None => Value::Null }
        }
        "economyByIndustry" => economy_by_industry(s),
        "firmBooks" => firm_books(s, arg_num(a, 0)),
        "firmLinks" => crate::month::economy::firm_links(s, arg_num(a, 0)),
        "isCivicLand" => json!(crate::month::listings::is_civic_land(s, arg_str(a, 0))),
        // blockReport(s, parcels, block)
        "blockReport" => lots::with_parcels(|p| crate::month::demand::block_report(s, p, arg_str(a, 0), arg_str(a, 1))).unwrap_or(Value::Null),
        "payInDollars" => crate::month::households::pay_in_dollars(s).unwrap_or(Value::Null),
        "mainlandStats" => crate::month::households::mainland_stats(s).unwrap_or(Value::Null),
        _ => return None,
    })
}

/// The reads here, as an action answers: the value, nothing moved.
pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    read(name, s, a).map(|v| Outcome { ret: Some(v), ..Outcome::ok() })
}

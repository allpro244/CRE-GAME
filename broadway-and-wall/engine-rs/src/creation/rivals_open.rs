//! THE OPENING'S FIRMS (rivals.ts initRivals): the town's deeds shared by kind of owner, the firm seats each kind of
//! money gets, the deeds dealt to them, the firms named and their books opened.
use super::composition::{self as C, NF};
use crate::month::tables::{self as T, get};
use crate::state::types::{AssetClass, GameState, ParcelRecord};
use crate::state::JsMap;
use serde_json::{Map, Value};

/// What the deal reads before any firm exists (rivals.ts openingProbe.last): the target, the seats, the party of each
/// deed, the builders.
pub struct Deal { pub target: C::Target, pub seats: Vec<f64>, pub party: Vec<(String, usize)>, pub builders0: f64 }

fn built_class(c: AssetClass) -> Option<&'static str> {
    match c { AssetClass::Office => Some("office"), AssetClass::Retail => Some("retail"), AssetClass::Multifamily => Some("multifamily"), AssetClass::Industrial => Some("industrial"), _ => None }
}

/// initRivals up to the deal: the town's deeds, their target, the seats and each deed's party.
pub fn opening_deal(s: &GameState, parcels: &JsMap<ParcelRecord>) -> Deal {
    let mk = crate::month::land::market_of(&s.econ);
    let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
    let mut deeds = Vec::new();
    for (b, rec) in parcels.0.iter() {
        let Some(k) = built_class(rec.class) else { continue };
        if !(rec.bldgArea.0 > 0.0) { continue; }
        let v = crate::month::value::asset_value(&lp, rec, &s.econ, crate::month::holding::initial_condition(rec), None);
        if v > 0.0 { deeds.push((b.clone(), k, rec.bldgArea.0, v)); }
    }
    let field = s.setup.as_ref().map(|x| x.field.as_str());
    let drop: Vec<&str> = field.and_then(|f| get(T::FIELD_DROP, f)).map_or(Vec::new(), |d| d.split(',').filter(|x| !x.is_empty()).collect());
    let pop = s.econ.population.map_or(0.0, |v| v.0);
    let dollar = s.econ.priceLevel.map_or(1.0, |v| v.0) * s.econ.cpi.map_or(1.0, |v| v.0);
    let target = C::town_target(deeds, pop, dollar, !drop.contains(&"value_add_fund"));
    let builders0 = if s.builderFirms == Some(true) { C::opening_builders(&s.econ) } else { 0.0 };
    let w: Vec<f64> = (0..NF).map(|k| if drop.contains(&T::FIRM_KINDS[k]) { 0.0 } else { target.deeds[k] }).collect();
    let seats = C::apportion(C::cbp_firms(pop, builders0), &w);
    let party = C::deal_deeds(&target.rows, &seats);
    Deal { target, seats, party, builders0 }
}

fn shares_value(s: &C::Shares) -> Value {
    let mut m = Map::new();
    for (i, v) in s.iter().enumerate() { m.insert(C::party_name(i).into(), num(*v)); }
    Value::Object(m)
}
fn num(x: f64) -> Value { serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number) }
/// The deal as openingProbe.last holds it (JSON, compared as sets).
pub fn deal_value(d: &Deal) -> Value {
    let t = &d.target;
    let rows: Vec<Value> = t.rows.iter().map(|r| serde_json::json!({ "id": r.id, "k": r.k, "sf": num(r.sf), "v": num(r.v), "s": shares_value(&r.s) })).collect();
    let mut seats = Map::new();
    for k in 0..NF { seats.insert(T::FIRM_KINDS[k].into(), num(d.seats[k])); }
    let mut party = Map::new();
    for (b, p) in &d.party { party.insert(b.clone(), Value::from(C::party_name(*p))); }
    serde_json::json!({
        "target": { "emp": num(t.emp), "stock": num(t.stock), "synCut": num(t.syn_cut), "value": shares_value(&t.value), "deeds": shares_value(&t.deeds), "rows": rows },
        "seats": seats, "party": party, "builders0": num(d.builders0),
    })
}

//! The setup screen's read of the street a new game opens on (rivals.ts competitorOpeningTable): the range of the
//! opening firms' stakes, how many there are and their share of the stock, the kinds of money among them, and each
//! firm's typical stake ascending (`rankBy`, which the screen's `rankOf` counts against: rivals.ts openingRank).
//! Read only; the state is not read.
use serde_json::{json, Value};
use crate::jsnum::round;
use crate::month::firmops::js_sort_by;
use crate::month::tables as T;
use super::{arg, Outcome};

/// cityscale.ts sizeAreaScale for a size named alone (an unnamed size reads as k = 1).
fn size_area(k: &str) -> f64 { T::get(T::SIZE_AREA_SCALE, k).unwrap_or(1.0) }

/// rivals.ts competitorOpeningTable.
pub(crate) fn table(city_size: &str, field: Option<&str>, capital: Option<&str>) -> Value {
    let mut keys: Vec<&str> = Vec::new();
    for r in T::OPENING_ROWS { if !keys.contains(&r.0) { keys.push(r.0); } }
    // a size the table does not name reads the measured size nearest it in area (in logs)
    let key = if keys.contains(&city_size) { city_size } else {
        let want = crate::fmath::log(size_area(city_size));
        let d = |k: &str| (crate::fmath::log(size_area(k)) - want).abs();
        keys.iter().fold(keys[0], |a, k| if d(k) < d(a) { k } else { a })
    };
    let want_field = field.unwrap_or("standard");
    let f = if T::OPENING_ROWS.iter().any(|r| r.0 == key && r.1 == want_field) { want_field } else { "standard" };
    let row = T::OPENING_ROWS.iter().find(|r| r.0 == key && r.1 == f).expect("an opening row");
    let mult = capital.and_then(|c| T::get(T::RIVAL_CAPITAL_MULT, c)).unwrap_or(1.0);
    let dry = T::SUCCESSOR_DRY_SHARE * mult;
    let eq: Vec<f64> = T::OPENING_EQ_ROWS.iter().filter(|r| r.0 == key && r.1 == f).map(|r| r.2).collect();
    let rd = |v: f64| round(v / 100_000.0) * 100_000.0;
    let mid = |v: f64| v * (1.0 + dry / 2.0);
    let mut mix: Vec<(f64, Value)> = T::OPENING_MIX_ROWS.iter().filter(|r| r.0 == key && r.1 == f)
        .map(|r| (r.5, json!({ "kind": r.2, "label": r.3, "seats": r.4, "pct": r.5 }))).collect();
    js_sort_by(&mut mix, |a, b| b.0 - a.0);
    json!({
        "lo": rd(eq[0]), "hi": rd(eq[eq.len() - 1] * (1.0 + dry)), "typical": rd(mid(eq[eq.len() / 2])),
        "firms": row.2, "firmShare": row.3 / 100.0,
        "rankBy": eq.iter().map(|v| mid(*v)).collect::<Vec<_>>(),
        "mix": mix.into_iter().map(|m| m.1).collect::<Vec<_>>(),
    })
}

pub fn run(name: &str, _s: &mut crate::state::types::GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        // competitorOpeningTable(citySize, field?, capital?)
        "competitorOpeningTable" => Outcome { ret: Some(table(arg(a, 0).as_str().unwrap_or(""), arg(a, 1).as_str(), arg(a, 2).as_str())), ..Outcome::default() },
        _ => return None,
    })
}

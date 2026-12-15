//! What the interface reads of the firms (rivals.ts): a firm's plant and a deed's grade (`rivalCondition`,
//! `assetGrade`, `gradeOf`), the living firms (`livingRivals`), a firm's book marked (`markRival`), the street's
//! appetite (`marketAppetite`) and the pitch for a new fund (`firmEntryPitch`). Read only. A firm is named by its id.
use serde_json::{json, Value};
use crate::state::types::*;
use crate::month::{flats, firmdeals, fundraise, lots, mark, value};
use super::{text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Outcome::default() } }
fn firm<'a>(s: &'a GameState, id: &str) -> Option<&'a Rival> { s.rivals.iter().find(|r| r.id == id) }

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        // rivalCondition(r): how hard the firm has been running its plant, as a grade
        "rivalCondition" => ans(match firm(s, &text(a, 0)) {
            Some(r) => { let c = r.condIdx.map_or(0.8, |v| v.0); json!(if c > 0.78 { "good" } else if c > 0.52 { "standard" } else { "worn" }) }
            None => Value::Null,
        }),
        // assetGrade(r, rec): the grade the firm's deed carries
        "assetGrade" => ans(lots::with_parcels(|p| {
            let rec = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, &text(a, 1)) };
            match (firm(s, &text(a, 0)), rec) { (Some(r), Some(rec)) => json!(mark::asset_grade(r, &rec)), _ => Value::Null }
        })),
        // gradeOf(s, rec): a firm's grade on its deed, else the street's condition
        "gradeOf" => ans(lots::with_parcels(|p| {
            let rec = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, &text(a, 0)) };
            rec.map_or(Value::Null, |rec| json!(flats::grade_of(s, &rec)))
        })),
        "livingRivals" => ans(json!(fundraise::living_rivals(s).collect::<Vec<_>>())),
        // markRival(s, parcels, r): the firm's book at today's marks
        "markRival" => ans(lots::with_parcels(|p| {
            let Some(r) = firm(s, &text(a, 0)) else { return Value::Null };
            let mk = crate::month::land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, mk.as_ref());
            let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
            let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
            let m = mark::mark_rival(s, &lp, &recs, r);
            let mut by = serde_json::Map::new();
            for (b, v, noi, cash) in &m.by { by.insert(b.clone(), json!({ "v": v, "noi": noi, "cash": cash })); }
            json!({ "aum": m.aum, "noiYr": m.noi, "cashYr": m.cash, "landV": m.land_v, "ltv": m.ltv, "byBbl": by })
        })),
        "marketAppetite" => ans(json!(firmdeals::market_appetite(s))),
        "firmEntryPitch" => {
            let e = fundraise::firm_entry_pitch(s);
            ans(json!({ "leverage": e.leverage, "product": e.product, "thin": e.thin, "pitch": e.pitch, "traded": e.traded, "firms": e.firms, "slots": e.slots, "distress": e.distress }))
        }
        _ => return None,
    })
}

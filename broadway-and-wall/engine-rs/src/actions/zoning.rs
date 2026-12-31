//! The read for a landmark's contest: landmarkHardship, the commission's own test and the odds at each fee (month/planning.rs) on the state as handed.
use serde_json::{json, Value};
use crate::month::{lots, planning as P};
use crate::state::types::GameState;
use super::{text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }

/// To the nearest $5,000: a fee a person would quote.
fn round_to(x: f64) -> f64 { crate::jsnum::round(x / 5000.0) * 5000.0 }

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    let b = text(args, 0);
    Some(match name {
        "landmarkHardship" => ans(lots::with_parcels(|p| match P::landmark_case(s, p, &b) {
            None => Value::Null,
            // the slider's stops: a quarter of what the other side spends to ten times it, each a fifth over the last
            Some(c) => {
                let filed = s.landmarkCalendar.as_ref().and_then(|l| l.get(&b)).and_then(|e| e.contest.as_ref()).map(|x| c.odds(x.cost.0));
                // (a small case has fewer: two that round to one fee are one stop)
                let mut fees: Vec<f64> = (0..=20).map(|i| round_to(c.against * 0.25 * crate::fmath::pow(40.0, i as f64 / 20.0))).collect();
                fees.dedup();
                fees.retain(|x| *x > 0.0);
                let stops: Vec<Value> = fees.iter().map(|&x| json!({ "spend": x, "odds": c.odds(x) })).collect();
                json!({ "earns": c.earns, "assessed": c.assessed, "needed": c.needed, "against": c.against, "refused": c.refused > 0.0, "filed": filed, "stops": stops, "months": P::LANDMARK_HEARING_M })
            }
        })),
        _ => return None,
    })
}

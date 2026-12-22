//! The read for a landmark's contest: landmarkHardship, the commission's own test (month/planning.rs) on the state as handed.
use serde_json::{json, Value};
use crate::month::{lots, planning as P};
use crate::state::types::GameState;
use super::{text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    let b = text(args, 0);
    Some(match name {
        "landmarkHardship" => ans(lots::with_parcels(|p| match P::landmark_hardship_read(s, p, &b) {
            None => Value::Null,
            Some((noi, assessed, needed, hardship, counsel)) => json!({ "noi": noi, "assessed": assessed, "needed": needed, "hardship": hardship, "counsel": counsel }),
        })),
        _ => return None,
    })
}

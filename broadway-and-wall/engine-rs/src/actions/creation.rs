//! A NEW GAME AND A SAVE RESUMED, AS THE INTERFACE CALLS THEM (sim.ts `newGame`, `firstListings`; save.ts
//! `prepareSaveForResume`): the whole of each in Rust (creation/), on the town Rust holds (state::PARCELS).
//!
//! `newGame` makes a state from nothing: through the action entry (action_json, rs-action's replay) it replaces the
//! state it is handed; through the interface (`make_held`) it becomes the held state. `prepareSaveForResume` is a
//! read: the save resumed, or why not, on a copy. A save from an older version migrates in TypeScript (save.ts), so
//! its call answers there.
use serde_json::Value;
use crate::state::types::GameState;
use super::{arg, unported, Outcome};

/// types.ts DEFAULT_START_CASH.
const DEFAULT_START_CASH: f64 = 2_500_000.0;
/// save.ts REGION_SAVE_REFUSAL.
const REGION_SAVE_REFUSAL: &str = "This save is on the region map, which has been removed from the game.";
/// save.ts LEGACY_DRAWN_ISLANDS.
const LEGACY_DRAWN_ISLANDS: [&str; 2] = ["newalden", "kestrel"];
/// save.ts KNOWN_ISLANDS: the procedural island (citygen PROCEDURAL), Manhattan by its tax lots (MANHATTAN), and the
/// whole island drawn by hand (ISLAND).
const KNOWN_ISLANDS: [&str; 3] = ["somewhere", "manhattan", "manhattan-island"];

fn opt(v: &Value) -> Option<&Value> { if v.is_null() { None } else { Some(v) } }

/// sim.ts newGame(seed, parcels, cash0, setup, where), on the town Rust holds: args [seed, cash0, setup, where].
pub fn new_game(args: &[Value]) -> Result<GameState, String> {
    let seed = arg(args, 0).as_f64().unwrap_or(f64::NAN);
    // `cash0 = DEFAULT_START_CASH` where the call leaves it out
    let cash0 = arg(args, 1).as_f64().unwrap_or(DEFAULT_START_CASH);
    crate::creation::new_game(seed, cash0, opt(arg(args, 2)), opt(arg(args, 3)), true)
}

pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "newGame" => match new_game(args) { Ok(n) => { *s = n; Outcome::ok() } Err(e) => unported(&e) },
        // firstListings(s, parcels, bbls): the town's lots in the table's order (what every caller hands it)
        "firstListings" => {
            let same = crate::state::PARCELS.with(|p| p.borrow().as_ref().is_some_and(|t| match arg(args, 0) {
                Value::Array(b) => b.len() == t.0.len() && b.iter().zip(t.0.iter()).all(|(x, (k, _))| x.as_str() == Some(k.as_str())),
                _ => false,
            }));
            if !same { return Some(unported("firstListings on a lot list that is not the town's, in its order")); }
            match crate::creation::first_listings(s) { Ok(()) => { s.monthReserve = None; Outcome::ok() } Err(e) => unported(&e) }
        }
        "prepareSaveForResume" => {
            if s.cityIsland.as_deref() == Some("region") { return Some(Outcome { ret: Some(serde_json::json!({ "ok": false, "reason": REGION_SAVE_REFUSAL })), ..Outcome::ok() }); }
            let mut m = s.clone();
            if let Err(e) = crate::creation::load::load_save(&mut m) { return Some(unported(&e)); }
            let refuse = |r: String| Outcome { ret: Some(serde_json::json!({ "ok": false, "reason": r })), ..Outcome::ok() };
            let island = m.cityIsland.clone();
            if let Some(i) = island.as_deref().filter(|i| !i.is_empty()) {
                if LEGACY_DRAWN_ISLANDS.contains(&i) { return Some(refuse("this game was on a hand-drawn island that has been removed: start a new game on a generated town".into())); }
            }
            if m.citySeed.is_none() { return Some(refuse("save has no city seed".into())); }
            if let Some(i) = island.as_deref().filter(|i| !i.is_empty()) {
                if !KNOWN_ISLANDS.contains(&i) { return Some(refuse(format!("this game is on {i}, which this version does not have. It was saved by a newer version: update the game to open it"))); }
            }
            // the state as text in its own order (Outcome.ret_text), not through serde_json's Value
            let state = match serde_json::to_string(&m) { Ok(v) => v, Err(e) => return Some(unported(&format!("write: {e}"))) };
            Outcome { ret_text: Some(format!("{{\"ok\":true,\"state\":{state}}}")), ..Outcome::ok() }
        }
        _ => return None,
    })
}

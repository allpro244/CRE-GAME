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
        "prepareSaveForResume" => match resumed(s.clone()) {
            // the state as text in its own order (Outcome.ret_text), not through serde_json's Value
            Ok(Ok(m)) => match serde_json::to_string(&m) {
                Ok(state) => Outcome { ret_text: Some(format!("{{\"ok\":true,\"state\":{state}}}")), ..Outcome::ok() },
                Err(e) => return Some(unported(&format!("write: {e}"))),
            },
            Ok(Err(reason)) => Outcome { ret: Some(serde_json::json!({ "ok": false, "reason": reason })), ..Outcome::ok() },
            Err(e) => return Some(unported(&e)),
        },
        _ => return None,
    })
}

/// save.ts prepareSaveForResume on a state of its own: the save as play goes on from it, or in words why it is not opened.
fn resumed(mut m: GameState) -> Result<Result<GameState, String>, String> {
    if m.cityIsland.as_deref() == Some("region") { return Ok(Err(REGION_SAVE_REFUSAL.into())); }
    crate::creation::load::load_save(&mut m)?;
    let island = m.cityIsland.as_deref().filter(|i| !i.is_empty());
    if island.is_some_and(|i| LEGACY_DRAWN_ISLANDS.contains(&i)) {
        return Ok(Err("this game was on a hand-drawn island that has been removed: start a new game on a generated town".into()));
    }
    if m.citySeed.is_none() { return Ok(Err("save has no city seed".into())); }
    if let Some(i) = island.filter(|i| !KNOWN_ISLANDS.contains(i)) {
        return Ok(Err(format!("this game is on {i}, which this version does not have. It was saved by a newer version: update the game to open it")));
    }
    crate::month::signing::mend_letters(&mut m);
    crate::month::sales::open_listings(&mut m);
    // a save from before the record of why net worth moved starts one with its next month
    crate::month::nwwhy::ask(&mut m);
    Ok(Ok(m))
}

/// `s` held as it is once it has been text (a number no text can hold is none), and that text with its big fields marked
/// off: what the lane holds and what the page reads are one state, so the page has nothing to send back.
fn held_as_text(s: GameState) -> Result<String, String> {
    let text = serde_json::to_string(&s).map_err(|e| format!("write: {e}"))?;
    drop(s);
    crate::month::hold_json(&text)?;
    drop(text);
    crate::month::held_with_cuts()
}
/// A SAVE OPENED ON THIS LANE: its text read, resumed and held. The text of the held state (state/mod.rs text_with_cuts),
/// or "refused: " and why, which leaves the lane as it was.
pub fn open_save(text: &str) -> Result<String, String> {
    match resumed(crate::state::crossing(text).map_err(|e| format!("typed: {e}"))?)? {
        Ok(s) => held_as_text(s),
        Err(why) => Ok(format!("refused: {why}")),
    }
}
/// A NEW GAME DEALT ON THIS LANE, on the town it holds: newGame ([seed, cash0, setup, where]) and firstListings, held.
pub fn deal(args: &str) -> Result<String, String> {
    let args: Vec<Value> = serde_json::from_str(args).map_err(|e| format!("args: {e}"))?;
    let made = serde_json::to_string(&new_game(&args)?).map_err(|e| format!("write: {e}"))?;
    let mut s: GameState = serde_json::from_str(&made).map_err(|e| format!("typed: {e}"))?;
    drop(made);
    crate::creation::first_listings(&mut s)?;
    held_as_text(s)
}

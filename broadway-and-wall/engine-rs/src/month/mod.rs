//! THE MONTH'S STEPS ON THE TYPED STATE (RUST_PORT_PLAN.md phase 3).
//!
//! Each step is a port of one function `tickMonthSteps` (sim.ts) calls, run
//! on the typed state (crate::state). A step is proved by replay
//! (test/rs-step.mjs): on real states, the TypeScript step and this one must
//! leave every value the same.
pub mod appr;
pub mod inputs;
pub mod market;
pub mod plans;
pub mod tables;
pub mod why_econ;
pub mod why;

use crate::state::types::GameState;

/// The steps ported so far, by their TypeScript names.
pub const STEPS: &[&str] = &["tickOilPrice", "tickOpexInputs", "tickApprLag", "syncFiledPlans", "stepCredit", "tickCapitulation", "tickIndustryCycle", "whyEcon"];

/// Runs one ported step on `s`; false if `name` is not ported.
pub fn run_step(name: &str, s: &mut GameState) -> bool {
    match name {
        "tickOilPrice" => inputs::tick_oil_price(s),
        "tickOpexInputs" => inputs::tick_opex_inputs(s),
        "tickApprLag" => appr::tick_appr_lag(s),
        "syncFiledPlans" => plans::sync_filed_plans(s),
        "stepCredit" => market::step_credit(s),
        "tickIndustryCycle" => market::tick_industry_cycle(s),
        "whyEcon" => why_econ::why_all(s),
        "tickCapitulation" => for k in appr::BUILT_CLASSES { market::tick_capitulation(&mut s.econ, k) },
        _ => return false,
    }
    true
}

/// A state's JSON, one step run on it in Rust, and its JSON again.
pub fn step_json(name: &str, text: &str) -> Result<String, String> {
    let mut s: GameState = serde_json::from_str(text).map_err(|e| format!("typed: {e}"))?;
    if !run_step(name, &mut s) { return Err(format!("no step {name} in Rust")); }
    serde_json::to_string(&s).map_err(|e| format!("write: {e}"))
}

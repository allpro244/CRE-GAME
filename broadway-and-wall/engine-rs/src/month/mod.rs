//! THE MONTH'S STEPS ON THE TYPED STATE (RUST_PORT_PLAN.md phase 3).
//!
//! Each step is a port of one function `tickMonthSteps` (sim.ts) calls, run
//! on the typed state (crate::state). A step is proved by replay
//! (test/rs-step.mjs): on real states, the TypeScript step and this one must
//! leave every value the same.
pub mod appr;
pub mod contractors;
pub mod econ;
pub mod economy;
pub mod bands;
pub mod capread;
pub mod propmarket;
pub mod inputs;
pub mod lots;
pub mod market;
pub mod nation;
pub mod plans;
pub mod supply;
pub mod tables;
pub mod tenant;
pub mod why_econ;
pub mod why;

use crate::state::types::GameState;

/// The steps ported so far, by their TypeScript names.
pub const STEPS: &[&str] = &["tickOilPrice", "tickOpexInputs", "tickApprLag", "syncFiledPlans", "stepCredit", "tickCapitulation", "tickIndustryCycle", "whyEcon", "tickSwans", "settleSupplyDeliveries", "tenantBooks", "tickStreetTenants", "tickNation", "tickContractors", "tickBands", "tickBandsNoMonth", "tickLandRead", "tickCapRead", "tickEcon", "tickEconomy", "economyToEngine", "resolveRecAll", "resolveRecBareAll"];

/// Runs one ported step on `s`: None if `name` is not ported, else what the
/// step returns, as JSON (None for a step that returns nothing).
pub fn run_step(name: &str, s: &mut GameState) -> Option<Option<String>> {
    let ret = |v: &dyn erased::Ser| Some(Some(v.json()));
    match name {
        "settleSupplyDeliveries" => return ret(&supply::settle_supply_deliveries(s)),
        "tickContractors" => return ret(&contractors::tick_contractors(s)),
        // bands.ts tickBands for each class, as market.ts runs it (with the month), and without it (its read of last month's comps only)
        "tickBands" => { let m = s.month.0; for k in appr::BUILT_CLASSES { bands::tick_bands(&mut s.econ, k, Some(m)) } }
        "tickBandsNoMonth" => for k in appr::BUILT_CLASSES { bands::tick_bands(&mut s.econ, k, None) },
        "tickLandRead" => propmarket::tick_land_read(s),
        "tickCapRead" => capread::tick_cap_read(s),
        "tickEcon" => econ::tick_econ(s),
        "tickEconomy" => economy::tick_economy(s),
        "economyToEngine" => economy::economy_to_engine(s),
        "tickStreetTenants" => {
            let month = s.month.0;
            let out: Vec<f64> = ["office", "retail", "industrial"].iter()
                .map(|k| tenant::tick_street_tenants(&mut s.econ, k, tables::get(tables::SECTOR_CLASSES, k).unwrap_or(&[]), month)).collect();
            return ret(&out);
        }
        // not steps: every lot as resolveRec / resolveRecBare reads it (value.ts), in table order
        "resolveRecAll" => return lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); let out: Vec<_> = p.keys().map(|b| lots::resolve_rec(p, s, &mut snap, b)).collect(); ret(&out) }),
        "resolveRecBareAll" => return lots::with_parcels(|p| { let out: Vec<_> = p.keys().map(|b| lots::resolve_rec_only(p, s, b)).collect(); ret(&out) }),
        "tickOilPrice" => inputs::tick_oil_price(s),
        "tickOpexInputs" => inputs::tick_opex_inputs(s),
        "tickApprLag" => appr::tick_appr_lag(s),
        "syncFiledPlans" => plans::sync_filed_plans(s),
        "stepCredit" => market::step_credit(s),
        "tickIndustryCycle" => market::tick_industry_cycle(s),
        "whyEcon" => why_econ::why_all(s),
        "tickSwans" => market::tick_swans(s),
        "tenantBooks" => tenant::tick_all_street_books(&mut s.econ),
        "tickNation" => nation::tick_nation(s),
        "tickCapitulation" => for k in appr::BUILT_CLASSES { market::tick_capitulation(&mut s.econ, k) },
        _ => return None,
    }
    Some(None)
}

/// A step's return value written as JSON (a trait object for `run_step`'s arms).
mod erased {
    pub trait Ser { fn json(&self) -> String; }
    impl<T: serde::Serialize> Ser for T { fn json(&self) -> String { serde_json::to_string(self).unwrap() } }
}

/// A state's JSON, one step run on it in Rust, and its JSON again.
pub fn step_json(name: &str, text: &str) -> Result<String, String> {
    let mut s: GameState = serde_json::from_str(text).map_err(|e| format!("typed: {e}"))?;
    let Some(ret) = run_step(name, &mut s) else { return Err(format!("no step {name} in Rust")) };
    let out = serde_json::to_string(&s).map_err(|e| format!("write: {e}"))?;
    // what the step returned, after a \u{1} (which JSON never holds unescaped)
    Ok(match ret { Some(r) => format!("{out}\u{1}{r}"), None => out })
}

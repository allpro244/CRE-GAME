//! THE MONTH CLOSE'S READS (RUST_PORT_PLAN.md phase 4, group (b): the queries the Portfolio, Books, property-file,
//! sale and partners screens ask): each answers the TypeScript function's return value (`ret`) and leaves the state
//! as handed. A holding or a raise is passed as its bbl (`game.holdings[bbl]`, `game.raises[bbl]`); one that is not
//! there answers null (the interface never asks it). Proved by test/rs-action.mjs (`read: true`).
//!
//! The quotes the actions price with answer here too, from the same functions: jv.rs (stakeQuote, siteShareQuote,
//! buyoutCost), leasehold.rs (leaseholdQuote, landBuybackCost), recap.rs (recapQuote), filings.rs (taxAppealQuote).
use serde_json::Value;
use crate::month::sale::{vehicle_of, Vehicle};
use crate::state::types::GameState;
use super::{consent_for, Consent, Outcome};

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }

/// vehicles.ts ConsentAction, as the interface names it.
fn consent_of(a: &str) -> Option<Consent> {
    Some(match a {
        "debt" => Consent::Debt, "redevelop" => Consent::Redevelop, "assemble" => Consent::Assemble, "groundLease" => Consent::GroundLease,
        "pledge" => Consent::Pledge, "stake" => Consent::Stake, "exchange" => Consent::Exchange, _ => return None,
    })
}

/// This module's own reads; None for a name it does not know.
fn own(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    let bbl = arg_str(a, 0);
    Some(match name {
        // vehicles.ts consentFor(s, h, action): the refusal a vehicle's partners would give, or null
        "consentFor" => {
            let Some(c) = consent_of(arg_str(a, 1)) else { return Some(Value::Null) };
            consent_for(s, s.holdings.get(bbl), c).map_or(Value::Null, Value::String)
        }
        // vehicles.ts fundShareOf(s, h): the fund's share of the deed (the whole of a fund deed)
        "fundShareOf" => {
            let share = s.holdings.get(bbl).and_then(|h| vehicle_of(s, h)).map_or(0.0, |v| match v { Vehicle::Fund => 1.0, Vehicle::Co(x) => x, _ => 0.0 });
            serde_json::json!(share)
        }
        // investors.ts committedTotal(r): the soft circles a raise holds
        "committedTotal" => match s.raises.as_ref().and_then(|r| r.get(bbl)) {
            Some(r) => serde_json::json!(r.committed.0.iter().fold(0.0, |t, (_, v)| t + v.0)),
            None => Value::Null,
        },
        // investors.ts heldByRaises(s, except?): the reserves the open raises hold back, but the excepted deed's
        "heldByRaises" => serde_json::json!(crate::month::buy::held_by_raises(s, a.first().and_then(Value::as_str))),
        _ => return None,
    })
}

/// The reads the month close answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    let v = own(name, s, a)
        .or_else(|| super::jv::read(name, s, a))
        .or_else(|| super::leasehold::read(name, s, a))
        .or_else(|| super::recap::read(name, s, a))
        .or_else(|| super::filings::read(name, s, a))
        .or_else(|| super::views::read(name, s, a))
        .or_else(|| super::standing::read(name, s, a))?;
    Some(Outcome { ret: Some(v), ..Outcome::ok() })
}

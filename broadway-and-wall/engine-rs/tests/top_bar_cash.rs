//! The top bar's cash flow (month/summary.rs) is what leaves and reaches the firm's account: the interest its cash earns is
//! in it, and a construction loan's interest, drawn from the loan, is not (CASHBAR-b, CASHBAR-c).
//!
//!   CARGO_PROFILE_TYPED_PANIC=unwind cargo test --profile typed --features typed-state --test top_bar_cash
#![cfg(feature = "typed-state")]

use engine_rs::month::{firmbills, lots, summary};
use engine_rs::state::types::GameState;
use serde_json::json;
use std::io::Read;

fn gz(name: &str) -> String {
    let f = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut text = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(&f).unwrap()).read_to_string(&mut text).unwrap();
    text
}
fn bar(s: &GameState) -> f64 { lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); summary::portfolio_monthly_cf(s, p, &mut snap) }) }

#[test]
fn it_is_what_reaches_the_account() {
    assert!(!engine_rs::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz")).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&gz("town0.adjacency.json.gz")).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&gz("conserve-550991-m060.state.json.gz")), "");
    engine_rs::month::with_held(|s| {
        s.cash.0 = 0.0;
        let none = bar(s);
        s.cash.0 = 5e6;
        let earned = firmbills::cash_interest_monthly(s, 5e6);
        assert!(earned > 0.0 && (bar(s) - none - earned).abs() < 0.01, "the interest on $5M is not in it");
        let (was, bbl) = (bar(s), s.listings[0].bbl.clone());
        s.developments.set(&bbl, serde_json::from_value(json!({ "bbl": bbl, "use": "office", "mix": { "office": 1 }, "sf": 50000, "floors": 5, "costTotal": 2e7, "hardCost": 1.4e7, "contract": "gmp",
            "contingency": 7e5, "contingencyUsed": 0, "landBasis": 1e6, "lender": "x", "commitment": 1.2e7, "drawn": 1e7, "loanBalance": 1e7, "ratePct": 7.0, "interestReserve": 5e5, "reserveUsed": 1e5,
            "equityBudget": 8e6, "equitySpent": 8e6, "startM": 0, "deliverM": 80, "preleasedPct": 0 })).unwrap());
        assert_eq!(bar(s), was, "the interest the loan pays itself came off it");
        s.developments.get_mut(&bbl).unwrap().repudiatedM = Some(s.month);
        assert!((was - bar(s) - 1e7 * 0.07 / 12.0).abs() < 0.01, "after the job is given up, the interest is yours to pay");
        Ok(())
    }).unwrap();
}

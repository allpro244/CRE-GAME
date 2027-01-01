//! WHAT CLOSING A PURCHASE COSTS THE BUYER (tables.rs BUY_CLOSING_BILL): the reports and the lawyer, one bill whatever the
//! price, and title insurance, a share of it. One sum for you, every competitor and every private owner.
use crate::jsnum::{max, round};
use crate::state::types::GameState;
use super::{firmbills::cpi_at, tables as T};

/// The bill that does not move with the price, in the game's dollars (firmbills.rs statutory_dollars, its year's share kept).
pub fn bill(s: &GameState) -> f64 {
    static AT_START: std::sync::LazyLock<f64> = std::sync::LazyLock::new(|| T::BUY_CLOSING_BILL * cpi_at(T::START_YEAR) / cpi_at(T::BUY_CLOSING_YEAR));
    *AT_START * (s.econ.priceLevel.map_or(1.0, |v| v.0) * s.econ.cpi.map_or(1.0, |v| v.0))
}
/// The closing costs of a purchase at `price`.
pub fn cost(s: &GameState, price: f64) -> f64 { if price > 0.0 { bill(s) + price * T::BUY_CLOSING_SHARE } else { 0.0 } }
/// cost, in whole dollars: what is paid at the table.
pub fn paid(s: &GameState, price: f64) -> f64 { round(cost(s, price)) }
/// cost of a package of `n` buildings bought at one price: each has its own reports, survey and title.
pub fn package(s: &GameState, price: f64, n: usize) -> f64 { if price > 0.0 { bill(s) * n as f64 + price * T::BUY_CLOSING_SHARE } else { 0.0 } }
/// The price and its closing costs.
pub fn all_in(s: &GameState, price: f64) -> f64 { price + cost(s, price) }
/// The price that comes to `money` with its closing costs: all_in's inverse.
pub fn price_for(s: &GameState, money: f64) -> f64 { max(0.0, money - bill(s)) / (1.0 + T::BUY_CLOSING_SHARE) }

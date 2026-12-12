//! Broadway & Wall's engine in Rust (RUST_PORT_PLAN.md).
//!
//! Every function here gives the same numbers as the TypeScript engine, value
//! for value, on the same inputs. The TypeScript is the reference until a piece
//! is switched over; `test/rs-parity.mjs` proves each piece against it.
use wasm_bindgen::prelude::*;

/// The crate's version, read by the bridge to show the WebAssembly loaded.
#[wasm_bindgen]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

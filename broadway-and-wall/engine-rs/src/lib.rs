//! Broadway & Wall's engine in Rust (RUST_PORT_PLAN.md).
//!
//! Every function here gives the same numbers as the TypeScript engine, value
//! for value, on the same inputs. The TypeScript is the reference until a piece
//! is switched over; `test/rs-parity.mjs` proves each piece against it.
use wasm_bindgen::prelude::*;

pub mod fmath;

/// The crate's version, read by the bridge to show the WebAssembly loaded.
#[wasm_bindgen]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// For the parity tests: one of V8's math functions over many inputs.
/// `op`: pow exp log hypot cbrt log1p expm1 cos atan2 sin tanh log2 log10 atan;
/// two-argument functions read `b`.
#[wasm_bindgen]
pub fn math_batch(op: &str, a: &[f64], b: &[f64]) -> Vec<f64> {
    use fmath::*;
    let f: fn(f64, f64) -> f64 = match op {
        "pow" => pow,
        "exp" => |x, _| exp(x),
        "log" => |x, _| log(x),
        "hypot" => |x, y| hypot(&[x, y]),
        "cbrt" => |x, _| cbrt(x),
        "log1p" => |x, _| log1p(x),
        "expm1" => |x, _| expm1(x),
        "cos" => |x, _| cos(x),
        "sin" => |x, _| sin(x),
        "atan2" => atan2,
        "atan" => |x, _| atan(x),
        "tanh" => |x, _| tanh(x),
        "log2" => |x, _| log2(x),
        "log10" => |x, _| log10(x),
        _ => panic!("math_batch: no function {op}"),
    };
    a.iter().enumerate().map(|(i, &x)| f(x, if b.is_empty() { 0.0 } else { b[i] })).collect()
}

/// For the parity tests: Math.hypot over any number of arguments.
#[wasm_bindgen]
pub fn math_hypot(args: &[f64]) -> f64 {
    fmath::hypot(args)
}


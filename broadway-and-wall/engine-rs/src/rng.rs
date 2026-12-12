//! THE RANDOM STREAMS, DRAW FOR DRAW (RUST_PORT_PLAN.md, phase 0 step 4).
//!
//! `market.ts`: mulberry32 (`mulberry32Step`), the named channels
//! (`RNG_CHANNELS`, `channelSeed`, `initStreams`, `ensureStreams`) and the
//! draw (`rng(s, channel)`). Integer arithmetic only, so the port is exact;
//! `test/rs-parity.mjs rng` compares the streams draw for draw.
use crate::jsmap::JsMap;
use crate::jsnum::{imul, to_int32, to_uint32};

/// `mulberry32Step(a)`: the next state, and the draw in [0, 1).
pub fn mulberry32_step(a: f64) -> (f64, f64) {
    let mut a = to_int32(a);
    a = a.wrapping_add(0x6d2b79f5);
    let mut t = imul(a ^ ((a as u32) >> 15) as i32, 1 | a);
    t = (t.wrapping_add(imul(t ^ ((t as u32) >> 7) as i32, 61 | t))) ^ t;
    let value = ((t ^ ((t as u32) >> 14) as i32) as u32) as f64 / 4294967296.0;
    (a as f64, value)
}

/// `RNG_CHANNELS`: the channels a new game seeds, in order.
pub const RNG_CHANNELS: [&str; 16] = [
    "econ", "leasing", "rivals", "sales", "dev", "lenders", "owners", "indust", "shock", "citygov", "roster", "starts", "calls",
    "reach", "holders", "sites",
];

fn seeded(ch: &str) -> bool { ch != "econ" && RNG_CHANNELS.contains(&ch) }

/// `channelSeed(seed, ch)`: FNV-1a over the channel's UTF-16 code units.
pub fn channel_seed(seed: f64, ch: &str) -> f64 {
    let mut h: u32 = 2166136261u32 ^ to_uint32(seed);
    for c in ch.encode_utf16() {
        h ^= c as u32;
        h = imul(h as i32, 16777619) as u32;
    }
    if h == 0 { 1.0 } else { h as f64 }
}

/// `initStreams(seed)`.
pub fn init_streams(seed: f64) -> JsMap<f64> {
    let mut out = JsMap::new();
    for ch in RNG_CHANNELS { out.set(ch, channel_seed(seed, ch)); }
    out.set("econ", if seed == 0.0 || seed.is_nan() { 1.0 } else { seed });
    out
}

/// The state's random fields: `s.rng`, `s.seed`, `s.streams`.
#[derive(Clone, Debug, PartialEq)]
pub struct Streams {
    pub rng: f64,
    pub seed: Option<f64>,
    pub streams: Option<JsMap<f64>>,
}

impl Streams {
    /// `ensureStreams(s)`.
    pub fn ensure(&mut self) {
        let seed = self.seed.unwrap_or(1.0);
        if let Some(st) = self.streams.as_mut() {
            for ch in RNG_CHANNELS {
                if ch != "econ" && st.get(ch).is_none() { st.set(ch, channel_seed(seed, ch)); }
            }
        }
    }
    /// `rng(s, channel)`: one draw in [0, 1).
    pub fn draw(&mut self, channel: &str) -> f64 {
        let Some(st) = self.streams.as_mut() else {
            let (state, value) = mulberry32_step(self.rng);
            self.rng = state;
            return value;
        };
        let cur = match st.get(channel) {
            Some(&v) => v,
            None => if seeded(channel) { channel_seed(self.seed.unwrap_or(1.0), channel) } else { self.rng },
        };
        let (state, value) = mulberry32_step(cur);
        st.set(channel, state);
        if channel == "econ" { self.rng = state; }
        value
    }
    /// `rrange(s, a, b, channel)`.
    pub fn range(&mut self, a: f64, b: f64, channel: &str) -> f64 { a + (b - a) * self.draw(channel) }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn first_draws_of_seed_1() {
        // mulberry32(1): 0.6270739405881613, 0.002735721180215478, 0.5274470399599522 (as JavaScript computes them)
        let mut s = Streams { rng: 1.0, seed: None, streams: None };
        assert_eq!(s.draw("econ"), 0.6270739405881613);
        assert_eq!(s.draw("econ"), 0.002735721180215478);
        assert_eq!(s.draw("econ"), 0.5274470399599522);
    }
}

//! A FAST HASHER FOR LOOKUP-ONLY MAPS (rustc's FxHash, the multiply-rotate hash rustc uses for its own tables).
//!
//! std's HashMap hashes with SipHash-1-3, which is built to resist a hostile key-chooser and costs several times a
//! simple multiply-rotate per word. The engine's keys are its own (parcel ids, block ids), never an attacker's, and
//! the measured month spent ~0.5 s of its Rust time in SipHash (RUST_PORT_PLAN.md phase 5, the held month's speed).
//!
//! ONLY FOR MAPS THAT ARE NEVER ITERATED. A HashMap's iteration order follows its hasher; a map read only by key gives
//! the same answers whatever the hasher, so swapping it cannot move a number. Every map that takes `FxMap` says so.
use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};

const SEED: u64 = 0x51_7c_c1_b7_27_22_0a_95;

/// rustc-hash's FxHasher (v1): per word, rotate left 5, xor the word, multiply by the seed.
#[derive(Default, Clone, Copy)]
pub struct FxHasher { hash: u64 }
impl FxHasher {
    #[inline]
    fn add(&mut self, w: u64) { self.hash = (self.hash.rotate_left(5) ^ w).wrapping_mul(SEED); }
}
impl Hasher for FxHasher {
    #[inline]
    fn write(&mut self, bytes: &[u8]) {
        let mut b = bytes;
        while b.len() >= 8 { self.add(u64::from_le_bytes(b[..8].try_into().unwrap())); b = &b[8..]; }
        if b.len() >= 4 { self.add(u32::from_le_bytes(b[..4].try_into().unwrap()) as u64); b = &b[4..]; }
        for &x in b { self.add(x as u64); }
    }
    #[inline] fn write_u8(&mut self, i: u8) { self.add(i as u64); }
    #[inline] fn write_u32(&mut self, i: u32) { self.add(i as u64); }
    #[inline] fn write_u64(&mut self, i: u64) { self.add(i); }
    #[inline] fn write_usize(&mut self, i: usize) { self.add(i as u64); }
    #[inline] fn finish(&self) -> u64 { self.hash }
}
pub type FxBuild = BuildHasherDefault<FxHasher>;
/// A HashMap with FxHash: for maps read only by key (see the module's note).
pub type FxMap<K, V> = HashMap<K, V, FxBuild>;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn finds_what_it_holds() {
        let mut m: FxMap<String, usize> = FxMap::default();
        for i in 0..5000 { m.insert(format!("10{i:08}"), i); }
        for i in 0..5000 { assert_eq!(m.get(&format!("10{i:08}")), Some(&i)); }
        assert_eq!(m.get("nope"), None);
    }
}

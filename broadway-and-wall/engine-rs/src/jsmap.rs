//! JAVASCRIPT'S OBJECT KEY ORDER (RUST_PORT_PLAN.md, phase 0 step 5).
//!
//! `Object.keys/values/entries` and `for…in` visit an object's own keys in
//! this order (ECMA-262 OrdinaryOwnPropertyKeys): first every key that is an
//! array index — the canonical decimal form of an integer 0 ≤ i < 2³² − 1,
//! which every bbl ("1001940006") is — in ascending numeric order; then every
//! other string key in the order it was first added (a key deleted and added
//! again goes to the end). The engine loops over deeds, firms and lots that
//! way in ~480 places, so a Rust map in any other order would run the month
//! in another order. `JsMap` keeps exactly that order;
//! `test/rs-parity.mjs keys` replays random inserts and deletes both ways.
use std::collections::{BTreeMap, HashMap};
use std::fmt;

/// Is `k` an array index (ECMA-262 6.1.7): "0", or digits with no leading zero, ≤ 4294967294?
pub fn array_index(k: &str) -> Option<u32> {
    let b = k.as_bytes();
    if b.is_empty() || b.len() > 10 || !b.iter().all(u8::is_ascii_digit) { return None; }
    if b.len() > 1 && b[0] == b'0' { return None; }
    let v: u64 = k.parse().ok()?;
    if v <= 4294967294 { Some(v as u32) } else { None }
}

/// A key as the map yields it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum JsKey<'a> {
    Index(u32),
    Str(&'a str),
}
impl fmt::Display for JsKey<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self { JsKey::Index(i) => write!(f, "{i}"), JsKey::Str(s) => f.write_str(s) }
    }
}

/// An object used as a dictionary, iterated in JavaScript's order.
#[derive(Clone, Debug)]
pub struct JsMap<V> {
    ints: BTreeMap<u32, V>,
    strs: Vec<Option<(String, V)>>,
    at: HashMap<String, usize>,
    holes: usize,
}

impl<V> Default for JsMap<V> {
    fn default() -> Self { Self { ints: BTreeMap::new(), strs: Vec::new(), at: HashMap::new(), holes: 0 } }
}

impl<V: PartialEq> PartialEq for JsMap<V> {
    /// Same keys in the same order with equal values.
    fn eq(&self, o: &Self) -> bool { self.len() == o.len() && self.iter().zip(o.iter()).all(|(a, b)| a == b) }
}

impl<V> JsMap<V> {
    pub fn new() -> Self { Self::default() }
    pub fn len(&self) -> usize { self.ints.len() + self.at.len() }
    pub fn is_empty(&self) -> bool { self.len() == 0 }
    pub fn get(&self, k: &str) -> Option<&V> {
        match array_index(k) {
            Some(i) => self.ints.get(&i),
            None => self.at.get(k).and_then(|&j| self.strs[j].as_ref().map(|(_, v)| v)),
        }
    }
    pub fn get_mut(&mut self, k: &str) -> Option<&mut V> {
        match array_index(k) {
            Some(i) => self.ints.get_mut(&i),
            None => match self.at.get(k) { Some(&j) => self.strs[j].as_mut().map(|(_, v)| v), None => None },
        }
    }
    pub fn contains(&self, k: &str) -> bool { self.get(k).is_some() }
    /// `o[k] = v`: a key already there keeps its place.
    pub fn set(&mut self, k: &str, v: V) {
        match array_index(k) {
            Some(i) => { self.ints.insert(i, v); }
            None => match self.at.get(k) {
                Some(&j) => { if let Some(e) = self.strs[j].as_mut() { e.1 = v; } }
                None => { self.at.insert(k.to_string(), self.strs.len()); self.strs.push(Some((k.to_string(), v))); }
            },
        }
    }
    /// `delete o[k]`.
    pub fn remove(&mut self, k: &str) -> Option<V> {
        match array_index(k) {
            Some(i) => self.ints.remove(&i),
            None => {
                let j = self.at.remove(k)?;
                let out = self.strs[j].take().map(|(_, v)| v);
                self.holes += 1;
                if self.holes > 32 && self.holes * 2 > self.strs.len() { self.compact(); }
                out
            }
        }
    }
    fn compact(&mut self) {
        self.strs.retain(Option::is_some);
        self.at.clear();
        for (j, e) in self.strs.iter().enumerate() { if let Some((k, _)) = e { self.at.insert(k.clone(), j); } }
        self.holes = 0;
    }
    /// `Object.entries(o)`, in JavaScript's order.
    pub fn iter(&self) -> impl Iterator<Item = (JsKey<'_>, &V)> {
        self.ints.iter().map(|(i, v)| (JsKey::Index(*i), v))
            .chain(self.strs.iter().filter_map(|e| e.as_ref().map(|(k, v)| (JsKey::Str(k.as_str()), v))))
    }
    /// `Object.keys(o)`.
    pub fn keys(&self) -> impl Iterator<Item = JsKey<'_>> { self.iter().map(|(k, _)| k) }
    /// `Object.values(o)`.
    pub fn values(&self) -> impl Iterator<Item = &V> { self.iter().map(|(_, v)| v) }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn order() {
        let mut m = JsMap::new();
        for k in ["b", "1001940006", "a", "2", "02", "4294967295", "4294967294", "-1", "1.5", "0"] { m.set(k, 1); }
        let keys: Vec<String> = m.keys().map(|k| k.to_string()).collect();
        assert_eq!(keys, ["0", "2", "1001940006", "4294967294", "b", "a", "02", "4294967295", "-1", "1.5"]);
        m.remove("b");
        m.set("b", 2);
        let keys: Vec<String> = m.keys().map(|k| k.to_string()).collect();
        assert_eq!(keys.last().unwrap(), "b");
    }
}

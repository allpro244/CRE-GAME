//! THE GAME STATE IN RUST (RUST_PORT_PLAN.md phase 2).
//!
//! `types.rs` is generated from src/engine/types.ts (tools/rs-types.mjs). The
//! pieces it is built of are here: a JavaScript number as the state's JSON
//! carries it, null kept apart from absent, an object used as a map (its keys
//! in the order JavaScript keeps them), and a typed array as the state's JSON
//! carries it. `check` reads a state's JSON into the typed state and writes it
//! back, and reports every value that did not come back (a field types.ts does
//! not declare, a type that does not hold what the game puts in it).
pub mod types;

use serde::de::{Deserializer, MapAccess, Visitor};
use serde::ser::{SerializeMap, Serializer};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fmt;

/// A JavaScript number. JSON.stringify writes NaN and the infinities as
/// null; read back, they are NaN here (JSON.parse gives null there).
#[derive(Clone, Copy, Debug, Default, PartialEq, PartialOrd)]
pub struct JsNum(pub f64);
impl std::ops::Deref for JsNum { type Target = f64; fn deref(&self) -> &f64 { &self.0 } }
impl Serialize for JsNum {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        // as JSON.stringify: NaN and the infinities as null, and -0 as 0
        if self.0 == 0.0 { s.serialize_f64(0.0) } else if self.0.is_finite() { s.serialize_f64(self.0) } else { s.serialize_unit() }
    }
}
impl<'de> Deserialize<'de> for JsNum {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(JsNum(Option::<f64>::deserialize(d)?.unwrap_or(f64::NAN)))
    }
}

/// `T | null`: null kept apart from absent (Option<Nullable<T>>).
#[derive(Clone, Debug, PartialEq)]
pub enum Nullable<T> { Null, Val(T) }
impl<T> Nullable<T> {
    /// The value, or None for null.
    pub fn val(&self) -> Option<&T> { match self { Nullable::Val(v) => Some(v), Nullable::Null => None } }
    pub fn val_mut(&mut self) -> Option<&mut T> { match self { Nullable::Val(v) => Some(v), Nullable::Null => None } }
}
impl<T: Serialize> Serialize for Nullable<T> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        match self { Nullable::Null => s.serialize_unit(), Nullable::Val(v) => v.serialize(s) }
    }
}
impl<'de, T: Deserialize<'de>> Deserialize<'de> for Nullable<T> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(match Option::<T>::deserialize(d)? { None => Nullable::Null, Some(v) => Nullable::Val(v) })
    }
}

/// An object used as a map: its entries in the order JavaScript keeps them
/// (as read; a key set later goes last unless it is an array index).
#[derive(Clone, Debug, Default)]
pub struct JsMap<V>(pub Vec<(String, V)>);
impl<V: Serialize> Serialize for JsMap<V> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut m = s.serialize_map(Some(self.0.len()))?;
        for (k, v) in &self.0 { m.serialize_entry(k, v)?; }
        m.end()
    }
}
impl<'de, V: Deserialize<'de>> Deserialize<'de> for JsMap<V> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct V2<V>(std::marker::PhantomData<V>);
        impl<'de, V: Deserialize<'de>> Visitor<'de> for V2<V> {
            type Value = JsMap<V>;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result { f.write_str("an object") }
            fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> Result<JsMap<V>, A::Error> {
                let mut out = Vec::with_capacity(a.size_hint().unwrap_or(0));
                while let Some((k, v)) = a.next_entry::<String, V>()? { out.push((k, v)); }
                Ok(JsMap(out))
            }
        }
        d.deserialize_map(V2(std::marker::PhantomData))
    }
}

/// Whether `k` is an array index as JavaScript orders object keys: the
/// canonical decimal form of an integer below 2^32 - 1. Such keys come
/// first, ascending; the rest follow in the order they were set.
pub fn array_index(k: &str) -> Option<u32> {
    if k.is_empty() || k.len() > 10 || (k.len() > 1 && k.starts_with('0')) || !k.bytes().all(|b| b.is_ascii_digit()) { return None; }
    let v: u64 = k.parse().ok()?;
    if v < 4_294_967_295 { Some(v as u32) } else { None }
}

impl<V> JsMap<V> {
    pub fn new() -> Self { JsMap(Vec::new()) }
    pub fn len(&self) -> usize { self.0.len() }
    pub fn is_empty(&self) -> bool { self.0.is_empty() }
    /// `o[k]`
    pub fn get(&self, k: &str) -> Option<&V> { self.0.iter().find(|(x, _)| x == k).map(|(_, v)| v) }
    pub fn get_mut(&mut self, k: &str) -> Option<&mut V> { self.0.iter_mut().find(|(x, _)| x == k).map(|(_, v)| v) }
    /// `o[k] = v`: in place if present, else where JavaScript puts a new key.
    pub fn set(&mut self, k: &str, v: V) {
        if let Some(slot) = self.get_mut(k) { *slot = v; return; }
        match array_index(k) {
            None => self.0.push((k.to_string(), v)),
            Some(i) => {
                let at = self.0.iter().position(|(x, _)| array_index(x).is_none_or(|j| j > i)).unwrap_or(self.0.len());
                self.0.insert(at, (k.to_string(), v));
            }
        }
    }
    /// `delete o[k]`
    pub fn remove(&mut self, k: &str) -> Option<V> {
        let i = self.0.iter().position(|(x, _)| x == k)?;
        Some(self.0.remove(i).1)
    }
    /// `Object.keys(o)`, in order.
    pub fn keys(&self) -> impl Iterator<Item = &str> { self.0.iter().map(|(k, _)| k.as_str()) }
}

/// A typed array as the state's JSON carries it (test/rs-state.mjs: its
/// constructor's name and its bytes in base64).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TypedArray { pub __ta: String, pub b64: String }

/// Reads a state's JSON into the typed state and back, and compares the two
/// as values (numbers by value, objects by their entries). Returns how many
/// values did not come back, and each kind of miss (its path with map keys
/// and array indices as `*`), how often, and its first instance.
pub fn check(text: &str) -> Result<(usize, Vec<(String, usize, String)>), String> {
    let orig: Value = serde_json::from_str(text).map_err(|e| format!("json: {e}"))?;
    let typed: types::GameState = serde_json::from_str(text).map_err(|e| {
        let at = text.lines().take(e.line().saturating_sub(1)).map(|l| l.len() + 1).sum::<usize>() + e.column().saturating_sub(1);
        let lo = text.floor_char_boundary(at.saturating_sub(160));
        let hi = text.ceil_char_boundary((at + 40).min(text.len()));
        format!("typed: {e}\n      ...{}<<HERE>>{}", &text[lo..text.floor_char_boundary(at.min(text.len()))], &text[text.floor_char_boundary(at.min(text.len()))..hi])
    })?;
    let back = serde_json::to_value(&typed).map_err(|e| format!("write: {e}"))?;
    let mut kinds: Vec<(String, usize, String)> = Vec::new();
    let mut n = 0;
    compare(&orig, &back, &mut String::from("$"), &mut kinds, &mut n);
    kinds.sort_by(|a, b| b.1.cmp(&a.1));
    Ok((n, kinds))
}

/// A path's kind: map keys that are numbers, and array indices, as `*`.
fn kind_of(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for seg in path.split('.') {
        if !out.is_empty() { out.push('.'); }
        let (head, rest) = match seg.find('[') { Some(i) => (&seg[..i], &seg[i..]), None => (seg, "") };
        if !head.is_empty() && head.bytes().all(|b| b.is_ascii_digit()) { out.push('*'); } else { out.push_str(head); }
        let mut in_idx = false;
        for c in rest.chars() {
            match c { '[' => { in_idx = true; out.push_str("[*]"); } ']' => in_idx = false, _ if in_idx => {}, _ => out.push(c) }
        }
    }
    out
}

fn note(kinds: &mut Vec<(String, usize, String)>, n: &mut usize, path: &str, what: String) {
    *n += 1;
    let k = kind_of(path);
    match kinds.iter_mut().find(|x| x.0 == k) {
        Some(x) => x.1 += 1,
        None => kinds.push((k, 1, format!("{path}: {what}"))),
    }
}

fn compare(a: &Value, b: &Value, path: &mut String, out: &mut Vec<(String, usize, String)>, n: &mut usize) {
    match (a, b) {
        (Value::Object(x), Value::Object(y)) => {
            for (k, va) in x {
                let len = path.len();
                path.push('.'); path.push_str(k);
                match y.get(k) {
                    Some(vb) => compare(va, vb, path, out, n),
                    None => note(out, n, path, format!("lost (not in types.ts): {}", short(va))),
                }
                path.truncate(len);
            }
            for (k, v) in y { if !x.contains_key(k) { note(out, n, &format!("{path}.{k}"), format!("added: {}", short(v))); } }
        }
        (Value::Array(x), Value::Array(y)) => {
            if x.len() != y.len() { note(out, n, path, format!("length {} -> {}", x.len(), y.len())); return; }
            for (i, (va, vb)) in x.iter().zip(y).enumerate() {
                let len = path.len();
                path.push_str(&format!("[{i}]"));
                compare(va, vb, path, out, n);
                path.truncate(len);
            }
        }
        (Value::Number(x), Value::Number(y)) => { if x.as_f64() != y.as_f64() { note(out, n, path, format!("{x} -> {y}")); } }
        _ => { if a != b { note(out, n, path, format!("{} -> {}", short(a), short(b))); } }
    }
}

fn short(v: &Value) -> String { let s = v.to_string(); if s.len() > 60 { format!("{}…", &s[..s.floor_char_boundary(60)]) } else { s } }

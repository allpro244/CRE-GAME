//! Phase 2 groundwork (RUST_PORT_PLAN.md): a JavaScript value as the game
//! state holds it, and JSON read and written exactly as `JSON.parse` and
//! `JSON.stringify` do, so a save crosses into Rust and back byte for byte.
//!
//! - Objects keep JavaScript's key order: array-index keys ("0" to
//!   "4294967294", which every bbl is) first, ascending, then the other keys
//!   in the order they were first set (OrdinaryOwnPropertyKeys).
//! - Numbers print as `String(x)` does (fmt.rs number_to_string); NaN and the
//!   infinities print as `null`, as JSON.stringify writes them.
//! - Strings are JavaScript's: UTF-16, so a lone surrogate (which JSON.stringify
//!   writes as `\udxxx`) survives; they are kept as UTF-16 units.

use crate::fmt::number_to_string;
use crate::jsmap::array_index;
use std::collections::HashMap;

/// A JavaScript string: UTF-16 code units.
#[derive(Clone, PartialEq, Eq, Hash, Debug, Default)]
pub struct JsStr(pub Vec<u16>);
impl JsStr {
    pub fn from_str(s: &str) -> JsStr { JsStr(s.encode_utf16().collect()) }
    pub fn to_string_lossy(&self) -> String { String::from_utf16_lossy(&self.0) }
}

#[derive(Clone, PartialEq, Debug)]
pub enum Value {
    Null,
    Bool(bool),
    Num(f64),
    Str(JsStr),
    Arr(Vec<Value>),
    Obj(Obj),
}

/// A plain object's own properties, in JavaScript's order.
#[derive(Clone, Debug, Default)]
pub struct Obj {
    /// array-index keys, ascending
    ints: Vec<(u32, Value)>,
    /// the other keys, in insertion order
    strs: Vec<(JsStr, Value)>,
    /// an index of `strs` once it is long
    at: Option<HashMap<JsStr, usize>>,
}

impl PartialEq for Obj {
    fn eq(&self, o: &Obj) -> bool { self.ints == o.ints && self.strs == o.strs }
}

const INDEX_FROM: usize = 16;

/// The array index a key names, if it names one (UTF-16 units).
fn index_of(k: &JsStr) -> Option<u32> {
    if k.0.is_empty() || k.0.len() > 10 || !k.0.iter().all(|&c| (b'0' as u16..=b'9' as u16).contains(&c)) { return None; }
    let s: String = k.0.iter().map(|&c| c as u8 as char).collect();
    array_index(&s)
}

impl Obj {
    pub fn new() -> Obj { Obj::default() }
    pub fn len(&self) -> usize { self.ints.len() + self.strs.len() }
    pub fn is_empty(&self) -> bool { self.len() == 0 }

    fn find(&self, k: &JsStr) -> Option<usize> {
        match &self.at { Some(m) => m.get(k).copied(), None => self.strs.iter().position(|(x, _)| x == k) }
    }

    pub fn get(&self, k: &JsStr) -> Option<&Value> {
        match index_of(k) {
            Some(i) => self.ints.binary_search_by_key(&i, |e| e.0).ok().map(|j| &self.ints[j].1),
            None => self.find(k).map(|j| &self.strs[j].1),
        }
    }
    pub fn get_str(&self, k: &str) -> Option<&Value> { self.get(&JsStr::from_str(k)) }

    /// `o[k] = v`: a key already there keeps its place.
    pub fn set(&mut self, k: JsStr, v: Value) {
        if let Some(i) = index_of(&k) {
            match self.ints.binary_search_by_key(&i, |e| e.0) {
                Ok(j) => self.ints[j].1 = v,
                Err(j) => self.ints.insert(j, (i, v)),
            }
            return;
        }
        if let Some(j) = self.find(&k) { self.strs[j].1 = v; return; }
        if let Some(m) = self.at.as_mut() { m.insert(k.clone(), self.strs.len()); }
        self.strs.push((k, v));
        if self.at.is_none() && self.strs.len() > INDEX_FROM {
            self.at = Some(self.strs.iter().enumerate().map(|(j, (k, _))| (k.clone(), j)).collect());
        }
    }

    /// The properties in JavaScript's order.
    pub fn iter(&self) -> impl Iterator<Item = (KeyRef<'_>, &Value)> {
        self.ints.iter().map(|(i, v)| (KeyRef::Int(*i), v)).chain(self.strs.iter().map(|(k, v)| (KeyRef::Str(k), v)))
    }
}

pub enum KeyRef<'a> { Int(u32), Str(&'a JsStr) }

// ---------------------------------------------------------------- JSON.parse

pub struct Parser<'a> { b: &'a [u8], i: usize }

#[derive(Debug)]
pub struct JsonError(pub usize, pub &'static str);

impl<'a> Parser<'a> {
    fn ws(&mut self) { while self.i < self.b.len() && matches!(self.b[self.i], b' ' | b'\t' | b'\n' | b'\r') { self.i += 1; } }
    fn err<T>(&self, m: &'static str) -> Result<T, JsonError> { Err(JsonError(self.i, m)) }

    fn value(&mut self) -> Result<Value, JsonError> {
        self.ws();
        match self.b.get(self.i) {
            Some(b'{') => {
                self.i += 1;
                let mut o = Obj::new();
                self.ws();
                if self.b.get(self.i) == Some(&b'}') { self.i += 1; return Ok(Value::Obj(o)); }
                loop {
                    self.ws();
                    if self.b.get(self.i) != Some(&b'"') { return self.err("key"); }
                    let k = self.string()?;
                    self.ws();
                    if self.b.get(self.i) != Some(&b':') { return self.err("colon"); }
                    self.i += 1;
                    let v = self.value()?;
                    o.set(k, v);
                    self.ws();
                    match self.b.get(self.i) { Some(b',') => self.i += 1, Some(b'}') => { self.i += 1; return Ok(Value::Obj(o)); } _ => return self.err("object") }
                }
            }
            Some(b'[') => {
                self.i += 1;
                let mut a = Vec::new();
                self.ws();
                if self.b.get(self.i) == Some(&b']') { self.i += 1; return Ok(Value::Arr(a)); }
                loop {
                    a.push(self.value()?);
                    self.ws();
                    match self.b.get(self.i) { Some(b',') => self.i += 1, Some(b']') => { self.i += 1; return Ok(Value::Arr(a)); } _ => return self.err("array") }
                }
            }
            Some(b'"') => Ok(Value::Str(self.string()?)),
            Some(b't') if self.b[self.i..].starts_with(b"true") => { self.i += 4; Ok(Value::Bool(true)) }
            Some(b'f') if self.b[self.i..].starts_with(b"false") => { self.i += 5; Ok(Value::Bool(false)) }
            Some(b'n') if self.b[self.i..].starts_with(b"null") => { self.i += 4; Ok(Value::Null) }
            Some(c) if *c == b'-' || c.is_ascii_digit() => {
                let s = self.i;
                self.i += 1;
                while self.i < self.b.len() && matches!(self.b[self.i], b'0'..=b'9' | b'.' | b'e' | b'E' | b'+' | b'-') { self.i += 1; }
                // Rust's parse is correctly rounded, as JSON.parse is.
                let t = std::str::from_utf8(&self.b[s..self.i]).map_err(|_| JsonError(s, "number"))?;
                t.parse::<f64>().map(Value::Num).map_err(|_| JsonError(s, "number"))
            }
            _ => self.err("value"),
        }
    }

    fn hex4(&mut self) -> Result<u16, JsonError> {
        let h = self.b.get(self.i..self.i + 4).ok_or(JsonError(self.i, "escape"))?;
        let s = std::str::from_utf8(h).map_err(|_| JsonError(self.i, "escape"))?;
        let v = u16::from_str_radix(s, 16).map_err(|_| JsonError(self.i, "escape"))?;
        self.i += 4;
        Ok(v)
    }

    fn string(&mut self) -> Result<JsStr, JsonError> {
        self.i += 1;
        let mut out: Vec<u16> = Vec::new();
        loop {
            // a run of plain bytes, decoded as UTF-8
            let s = self.i;
            while self.i < self.b.len() && self.b[self.i] != b'"' && self.b[self.i] != b'\\' { self.i += 1; }
            if self.i > s {
                let t = std::str::from_utf8(&self.b[s..self.i]).map_err(|_| JsonError(s, "utf-8"))?;
                out.extend(t.encode_utf16());
            }
            match self.b.get(self.i) {
                Some(b'"') => { self.i += 1; return Ok(JsStr(out)); }
                Some(b'\\') => {
                    self.i += 1;
                    let c = *self.b.get(self.i).ok_or(JsonError(self.i, "escape"))?;
                    self.i += 1;
                    match c {
                        b'"' => out.push(b'"' as u16), b'\\' => out.push(b'\\' as u16), b'/' => out.push(b'/' as u16),
                        b'b' => out.push(8), b'f' => out.push(12), b'n' => out.push(10), b'r' => out.push(13), b't' => out.push(9),
                        b'u' => { let u = self.hex4()?; out.push(u); }
                        _ => return self.err("escape"),
                    }
                }
                _ => return self.err("string"),
            }
        }
    }
}

/// `JSON.parse(text)` (no reviver).
pub fn parse(text: &str) -> Result<Value, JsonError> {
    let mut p = Parser { b: text.as_bytes(), i: 0 };
    let v = p.value()?;
    p.ws();
    if p.i != p.b.len() { return Err(JsonError(p.i, "trailing")); }
    Ok(v)
}

// ---------------------------------------------------------------- JSON.stringify

fn write_str(out: &mut String, s: &[u16]) {
    out.push('"');
    let mut i = 0;
    while i < s.len() {
        let c = s[i];
        match c {
            0x22 => out.push_str("\\\""),
            0x5c => out.push_str("\\\\"),
            0x08 => out.push_str("\\b"),
            0x0c => out.push_str("\\f"),
            0x0a => out.push_str("\\n"),
            0x0d => out.push_str("\\r"),
            0x09 => out.push_str("\\t"),
            c if c < 0x20 => out.push_str(&format!("\\u{c:04x}")),
            0xd800..=0xdbff if i + 1 < s.len() && (0xdc00..=0xdfff).contains(&s[i + 1]) => {
                let cp = 0x10000 + (((c as u32) - 0xd800) << 10) + ((s[i + 1] as u32) - 0xdc00);
                out.push(char::from_u32(cp).unwrap());
                i += 1;
            }
            // a lone surrogate (well-formed JSON.stringify, ES2019)
            0xd800..=0xdfff => out.push_str(&format!("\\u{c:04x}")),
            c => out.push(char::from_u32(c as u32).unwrap()),
        }
        i += 1;
    }
    out.push('"');
}

fn write(out: &mut String, v: &Value) {
    match v {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Num(x) => if x.is_finite() { out.push_str(&number_to_string(*x)) } else { out.push_str("null") },
        Value::Str(s) => write_str(out, &s.0),
        Value::Arr(a) => {
            out.push('[');
            for (j, x) in a.iter().enumerate() { if j > 0 { out.push(','); } write(out, x); }
            out.push(']');
        }
        Value::Obj(o) => {
            out.push('{');
            for (j, (k, x)) in o.iter().enumerate() {
                if j > 0 { out.push(','); }
                match k { KeyRef::Int(i) => { out.push('"'); out.push_str(&i.to_string()); out.push('"'); } KeyRef::Str(s) => write_str(out, &s.0) }
                out.push(':');
                write(out, x);
            }
            out.push('}');
        }
    }
}

/// `JSON.stringify(v)` (no replacer, no indent).
pub fn stringify(v: &Value) -> String {
    let mut out = String::new();
    write(&mut out, v);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    fn rt(s: &str) -> String { stringify(&parse(s).unwrap()) }
    #[test]
    fn like_json() {
        assert_eq!(rt(r#"{"b":1,"a":[1.5,-0,1e21,null,true],"2":"x","1":{}}"#), r#"{"1":{},"2":"x","b":1,"a":[1.5,0,1e+21,null,true]}"#);
        assert_eq!(rt(r#""\u0001\ud800é\n\/""#), "\"\\u0001\\ud800\u{e9}\\n/\"");
        assert_eq!(rt(r#"{"4294967295":1,"4294967294":2}"#), r#"{"4294967294":2,"4294967295":1}"#);
        assert_eq!(rt(r#"{"a":1,"a":2}"#), r#"{"a":2}"#);
        assert_eq!(rt("0.1"), "0.1");
    }
}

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
pub mod parts;
pub mod patch;
#[cfg(target_arch = "wasm32")]
pub mod later;
#[cfg(target_arch = "wasm32")]
pub use later::{whole, Later};
/// A big field of the state: in the page's own engine it is read when something reads it (later.rs), here it is itself.
#[cfg(not(target_arch = "wasm32"))]
pub type Later<T> = T;
#[cfg(not(target_arch = "wasm32"))]
pub fn whole<T>(x: Later<T>) -> T { x }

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

/// For a field `x?: T | null`: present and null is `Some(Null)`, as JavaScript keeps it (serde's
/// own Option reads a null as absent, and the key would be lost on the way back).
/// `x?: T` where types.ts has no null: a stored null crossing in from TypeScript is refused, not read as absent.
/// serde reads null into an Option as None, so a NaN TypeScript held in an optional number (JSON writes it as null)
/// came back as a missing key, and the landing deleted it: `NaN ?? d` and `undefined ?? d` differ. No such null is
/// held in play (the null audit, 2026-12-15: every optional field at every crossing, 24 months, plain and levered);
/// this keeps it so, loudly. Only at the crossing (`crossing`): the engine's own records built through `json!` read
/// a NaN back as absent, as they always have (street.rs street_lease, streetmonth.rs's new firm).
pub fn opt_strict<'de, D: Deserializer<'de>, T: Deserialize<'de>>(d: D) -> Result<Option<T>, D::Error> {
    match Option::<T>::deserialize(d)? {
        Some(v) => Ok(Some(v)),
        None if STRICT.with(|f| f.get()) => Err(serde::de::Error::custom("null in an optional field whose type has no null (a NaN or an infinity in TypeScript?)")),
        None => Ok(None),
    }
}
thread_local! { static STRICT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }
/// The state's big fields (types.rs) as they are written: whole, or while `text_with_cuts` writes the state around them,
/// a mark in their place.
pub fn cut<T: Serialize, S: Serializer>(v: &T, s: S) -> Result<S::Ok, S::Error> { if CUT.get() { s.serialize_str(CUT_MARK) } else { v.serialize(s) } }
thread_local! { static CUT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }
const CUT_MARK: &str = "\u{1}cut";
/// THE STATE'S TEXT WITH ITS BIG FIELDS MARKED OFF: `{"cuts":[[key, .., from, to], ..], "fields":[[key, from, to], ..]}`
/// (`fields`: where each field of the state stands, from its key on), U+0001, and the state as JSON,
/// its letters outside ASCII as \uXXXX so that a place in it is the same number here and in the page. The household
/// register's columns, the firms' ledger and the street's rolls are three quarters of the text and few screens read
/// them: the page reads each when one does (src/iface/runtime.ts decodeNativeState). They are written over the cores,
/// beside the rest.
pub fn text_with_cuts(s: &types::GameState) -> Result<String, String> {
    let said = |e: serde_json::Error| format!("write: {e}");
    let big: Vec<(&str, Box<dyn Fn() -> serde_json::Result<String> + Sync + '_>)> = vec![
        ("\"households\",\"a\"", Box::new(|| without_room(&s.households.as_ref().and_then(|h| h.a.as_ref())))),
        ("\"economy\"", Box::new(|| without_room(&s.economy))),
        ("\"econ\",\"streetRolls\"", Box::new(|| serde_json::to_string(&s.econ.streetRolls))),
        ("\"econ\",\"flatRolls\"", Box::new(|| serde_json::to_string(&s.econ.flatRolls))),
    ];
    let starts: std::sync::Mutex<Vec<(&'static str, usize)>> = Default::default();
    let mut texts = crate::month::lanes::each(big.len() + 1, 1, |i| {
        if i > 0 { return big[i - 1].1().map(plain_text); }
        struct Whole;
        impl Drop for Whole { fn drop(&mut self) { CUT.set(false); } }
        let _whole = Whole;
        CUT.set(true);
        let mut from = 1;
        let mut rest = String::from("{");
        for (k, v) in patch::every_field(s)? {
            if rest.len() > 1 { rest.push(','); from += 1; }
            rest.push('"'); rest.push_str(k); rest.push_str("\":"); rest.push_str(&plain_text(v));
            starts.lock().unwrap().push((k, from));
            from = rest.len();
        }
        rest.push('}');
        Ok(rest)
    }).into_iter().collect::<serde_json::Result<Vec<String>>>().map_err(said)?;
    let rest = texts.remove(0);
    let starts = starts.into_inner().unwrap();
    // the marks in the rest's order, each with the field its key names
    let mark = serde_json::to_string(CUT_MARK).map_err(said)?;
    let mut at: Vec<(usize, usize)> = Vec::new();
    for (from, _) in rest.match_indices(mark.as_str()) {
        let key = rest[..from].strip_suffix("\":").and_then(|x| x.rsplit('"').next()).unwrap_or("");
        if let Some(i) = big.iter().position(|(n, _)| n.rsplit('"').nth(1) == Some(key)) { at.push((from, i)); }
    }
    let given = texts.iter().filter(|t| t.as_str() != "null").count();
    if at.len() != given { debug_assert!(false, "{} big fields marked of {given}", at.len()); return serde_json::to_string(s).map_err(said); }
    let mut out = String::with_capacity(rest.len() + texts.iter().map(String::len).sum::<usize>());
    let (mut cuts, mut last) = (String::new(), 0);
    // where each field starts, once the big ones before it are written out
    let (mut fields, mut next, mut grown) = (Vec::with_capacity(starts.len()), starts.iter().peekable(), 0);
    let mut upto = |to: usize, grown: usize| while let Some((k, f)) = next.next_if(|(_, f)| *f <= to) { fields.push((*k, f + grown)); };
    for (from, i) in at {
        upto(from, grown);
        grown += texts[i].len() - mark.len();
        out.push_str(&rest[last..from]);
        let a = out.len();
        out.push_str(&texts[i]);
        cuts += &format!("{}[{},{a},{}]", if cuts.is_empty() { "" } else { "," }, big[i].0, out.len());
        last = from + mark.len();
    }
    out.push_str(&rest[last..]);
    upto(rest.len(), grown);
    let ends = fields.iter().skip(1).map(|x| x.1 - 1).chain([out.len() - 1]);
    let fields: Vec<String> = fields.iter().zip(ends).map(|((k, a), b)| format!("[\"{k}\",{a},{b}]")).collect();
    Ok(format!("{{\"cuts\":[{cuts}],\"fields\":[{}]}}\u{1}{out}", fields.join(",")))
}
/// JSON with every letter outside ASCII (always inside its strings) as \uXXXX.
fn plain_text(t: String) -> String {
    if t.is_ascii() { return t; }
    let mut out = String::with_capacity(t.len() + t.len() / 16);
    let mut from = 0;
    for (i, c) in t.char_indices().filter(|(_, c)| !c.is_ascii()) {
        out.push_str(&t[from..i]);
        from = i + c.len_utf8();
        for u in c.encode_utf16(&mut [0; 2]) { out.push_str(&format!("\\u{u:04x}")); }
    }
    out.push_str(&t[from..]);
    out
}
/// A state (or anything else) crossing in from TypeScript, read with opt_strict refusing a null it has no room for.
pub fn crossing<T: serde::de::DeserializeOwned>(text: &str) -> serde_json::Result<T> {
    STRICT.with(|f| f.set(true));
    let r = serde_json::from_str(text);
    STRICT.with(|f| f.set(false));
    r
}
/// `crossing` into something already there (patch.rs: a state's changed fields).
pub fn crossing_into<'de, S: serde::de::DeserializeSeed<'de>>(into: S, text: &'de str) -> serde_json::Result<S::Value> {
    let mut d = serde_json::Deserializer::from_str(text);
    STRICT.with(|f| f.set(true));
    let r = into.deserialize(&mut d).and_then(|v| d.end().map(|_| v));
    STRICT.with(|f| f.set(false));
    r
}
pub fn opt_nullable<'de, D: Deserializer<'de>, T: Deserialize<'de>>(d: D) -> Result<Option<Nullable<T>>, D::Error> {
    Nullable::<T>::deserialize(d).map(Some)
}

/// An object used as a map: its entries in the order JavaScript keeps them
/// (as read; a key set later goes last unless it is an array index).
///
/// A lookup by key reads an index of the keys (built on the first lookup of a
/// map past `INDEX_MIN` entries), not a walk of the entries: a walk made the
/// town's readers quadratic in its lots (a lookup per lot in a table of
/// thousands). Entries are only added through `set` and taken away through
/// `remove` (which keep the index) or `retain` (which drops it). The index is
/// checked on every use all the same: where the entries were changed under it
/// (their count is not the one it was built on, or a position it gives does
/// not hold the key asked for) the entries are walked. A lookup writes
/// nothing once the index is built, so several threads may read one map.
#[derive(Clone, Debug, Default)]
pub struct JsMap<V>(pub Vec<(String, V)>, pub KeyIndex);
/// (the index is worked out from the entries)
impl<V: PartialEq> PartialEq for JsMap<V> { fn eq(&self, o: &Self) -> bool { self.0 == o.0 } }
/// The key index of a JsMap (see there): positions by key, and the entries' count it was built on.
#[derive(Clone, Debug, Default)]
pub struct KeyIndex(std::sync::OnceLock<KeyTable>, Tags);
/// A short number for a name each entry carries, beside the key index: whose the entry is (`JsMap::rows_of`). 0: not read
/// yet (`HOLES` of those at most, then all are read again). An entry that is added, replaced or taken away through the map's
/// own calls takes its number with it; who writes the name in place says so (`rows_moved`). A copy of the map reads its own.
#[derive(Debug, Default)]
struct Tags(std::sync::OnceLock<Vec<u32>>, usize);
const HOLES: usize = 32;
impl Clone for Tags { fn clone(&self) -> Self { Tags::default() } }
impl Tags {
    /// (`n`: the entries before the change; numbers read of another count are dropped)
    fn change(&mut self, n: usize, holes: usize, f: impl FnOnce(&mut Vec<u32>)) {
        match self.0.get_mut() { Some(t) if t.len() == n && self.1 + holes <= HOLES => { f(t); self.1 += holes; } Some(_) => self.drop(), None => {} }
    }
    fn drop(&mut self) { self.0.take(); self.1 = 0; }
}
/// Positions by key in one flat table (open addressing, a probe steps to the next slot): a slot is the high half of
/// the key's hash and its position + 1 (0: empty). It holds no key: a hit is checked against the entry it names. A
/// table of cloned keys cost an allocation a key to build and a walk of the heap to shift, and the month builds and
/// shifts them all through its steps.
#[derive(Clone, Debug)]
struct KeyTable { n: usize, slots: Vec<u64> }
/// What the table knows of a key.
enum Hit { At(usize), Absent, Moved }
impl KeyTable {
    fn hash(k: &str) -> u64 {
        use std::hash::Hasher;
        let mut h = crate::fxhash::FxHasher::default();
        h.write(k.as_bytes());
        // spread the last multiply's high bits down: the slot is read off the low ones
        let h = h.finish(); let h = (h ^ (h >> 32)).wrapping_mul(0x9e37_79b9_7f4a_7c15);
        h ^ (h >> 29)
    }
    fn slot(h: u64, i: usize) -> u64 { (h & 0xffff_ffff_0000_0000) | (i as u64 + 1) }
    fn at(slot: u64) -> usize { (slot as u32) as usize - 1 }
    fn build<V>(v: &[(String, V)]) -> KeyTable {
        let mut t = KeyTable { n: v.len(), slots: vec![0; (v.len() * 2).next_power_of_two()] };
        for (i, (k, _)) in v.iter().enumerate() {
            let (h, mask) = (Self::hash(k), t.slots.len() - 1);
            let mut j = h as usize & mask;
            // a key held twice is found at its last place, as the object keeps its last value
            while t.slots[j] != 0 && !(t.slots[j] >> 32 == h >> 32 && v[Self::at(t.slots[j])].0 == *k) { j = (j + 1) & mask; }
            t.slots[j] = Self::slot(h, i);
        }
        t
    }
    /// The slot and position of `k`; Moved: a slot is this key's by its hash but the entry it names is another's.
    fn find<V>(&self, v: &[(String, V)], k: &str) -> (Hit, usize) {
        let (h, mask) = (Self::hash(k), self.slots.len() - 1);
        let (mut j, mut moved) = (h as usize & mask, false);
        loop {
            let s = self.slots[j];
            if s == 0 { return (if moved { Hit::Moved } else { Hit::Absent }, j); }
            if s >> 32 == h >> 32 {
                let i = Self::at(s);
                if i < v.len() && same(&v[i].0, k) { return (Hit::At(i), j); }
                moved = true;
            }
            j = (j + 1) & mask;
        }
    }
    /// A new key at `i`, the entries from there on moved down one. False: the table is full (build another).
    fn insert(&mut self, k: &str, i: usize) -> bool {
        if (self.n + 1) * 4 > self.slots.len() * 3 { return false; }
        if i < self.n { let from = i as u32 + 1; for s in &mut self.slots { if (*s as u32) >= from { *s += 1; } } }
        let (h, mask) = (Self::hash(k), self.slots.len() - 1);
        let mut j = h as usize & mask;
        while self.slots[j] != 0 { j = (j + 1) & mask; }
        self.slots[j] = Self::slot(h, i);
        self.n += 1;
        true
    }
    /// The key at slot `j` and position `i` gone, the entries after it moved up one. `v` still holds it.
    fn remove<V>(&mut self, v: &[(String, V)], j: usize, i: usize) {
        let mask = self.slots.len() - 1;
        // close the gap: a slot further along the run moves back if its own place is not past the gap
        let (mut gap, mut j) = (j, j);
        loop {
            j = (j + 1) & mask;
            let s = self.slots[j];
            if s == 0 { break; }
            let home = Self::hash(&v[Self::at(s)].0) as usize & mask;
            if (j.wrapping_sub(home) & mask) >= (j.wrapping_sub(gap) & mask) { self.slots[gap] = s; gap = j; }
        }
        self.slots[gap] = 0;
        let past = i as u32 + 1;
        for s in &mut self.slots { if (*s as u32) > past { *s -= 1; } }
        self.n -= 1;
    }
}
const INDEX_MIN: usize = 16;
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
                Ok(JsMap::of(out))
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

/// a == b, for names (uses, classes, lots, firms): most differ in length, and are told apart without a call.
#[inline(always)]
pub(crate) fn same(a: &str, b: &str) -> bool { a.len() == b.len() && same_letters(a.as_bytes(), b.as_bytes()) }
/// Of one length. Most names are 4 to 16 letters long: two looks at 8 letters, or at 4, take in all of such a name.
#[inline]
fn same_letters(a: &[u8], b: &[u8]) -> bool {
    let n = a.len();
    if n != b.len() || n > 16 { return a == b; }
    let eight = |x: &[u8], at: usize| u64::from_le_bytes(x[at..at + 8].try_into().unwrap());
    let four = |x: &[u8], at: usize| u32::from_le_bytes(x[at..at + 4].try_into().unwrap());
    if n >= 8 { return eight(a, n - 8) == eight(b, n - 8) && eight(a, 0) == eight(b, 0); }
    if n >= 4 { return four(a, n - 4) == four(b, n - 4) && four(a, 0) == four(b, 0); }
    a.iter().zip(b).all(|(x, y)| x == y)
}

impl<V> JsMap<V> {
    pub fn new() -> Self { JsMap(Vec::new(), KeyIndex::default()) }
    /// A map of these entries, in this order.
    pub fn of(v: Vec<(String, V)>) -> Self { JsMap(v, KeyIndex::default()) }
    pub fn len(&self) -> usize { self.0.len() }
    pub fn is_empty(&self) -> bool { self.0.is_empty() }
    /// The position of `k`, if present: by the index on a map of `INDEX_MIN` entries or more.
    pub(crate) fn position(&self, k: &str) -> Option<usize> { self.place(k).0 }
    /// `position`, and the index's slot that gave it.
    fn place(&self, k: &str) -> (Option<usize>, Option<usize>) {
        let n = self.0.len();
        let walk = || self.0.iter().position(|(x, _)| same(x, k));
        if n < INDEX_MIN {
            let mut i = 0;
            while i < n { if same(&self.0[i].0, k) { return (Some(i), None); } i += 1; }
            return (None, None);
        }
        let ix = self.1 .0.get_or_init(|| KeyTable::build(&self.0));
        // the entries changed under the index: walk them
        if ix.n != n { return (walk(), None); }
        match ix.find(&self.0, k) {
            (Hit::At(i), j) => (Some(i), Some(j)),
            (Hit::Moved, _) => (walk(), None),
            (Hit::Absent, _) => { debug_assert!(walk().is_none()); (None, None) }
        }
    }
    /// `o[k]`
    pub fn get(&self, k: &str) -> Option<&V> { self.position(k).map(|i| &self.0[i].1) }
    pub fn get_mut(&mut self, k: &str) -> Option<&mut V> { self.position(k).map(|i| &mut self.0[i].1) }
    /// `o[k] = v`: in place if present, else where JavaScript puts a new key.
    pub fn set(&mut self, k: &str, v: V) {
        let n = self.0.len();
        if let Some(i) = self.position(k) { self.0[i].1 = v; self.1 .1.change(n, 1, |t| t[i] = 0); return; }
        match array_index(k) {
            None => {
                self.0.push((k.to_string(), v));
                self.1 .1.change(n, 1, |t| t.push(0));
                // the new key goes last: the index, if it was current, stays current with it
                if !self.1 .0.get_mut().is_some_and(|t| t.n == n && t.insert(k, n)) { self.1 .0.take(); }
            }
            Some(i) => {
                // the index, if current, stays current: the entries from `at` move down one and k goes in at `at`
                // (dropping it rebuilt the whole index, a clone of every key, at the next lookup: households' match_jobs
                // and the desks' calls spent ~half their time there; CPU_USE_REPORT.md)
                // the place: the first entry that is not an array index or is a larger one. JavaScript keeps array
                // indices first and ascending, so a binary search finds it (parsing every key made inserts the
                // households' month's cost); its neighbours are checked, and the walk decides if they do not fit
                let past = |x: &str| array_index(x).is_none_or(|j| j > i);
                let at = {
                    let b = self.0.partition_point(|(x, _)| !past(x));
                    if (b == 0 || !past(&self.0[b - 1].0)) && (b == n || past(&self.0[b].0)) && (b < 2 || !past(&self.0[b - 2].0)) { b }
                    else { self.0.iter().position(|(x, _)| past(x)).unwrap_or(n) }
                };
                self.0.insert(at, (k.to_string(), v));
                self.1 .1.change(n, 1, |t| t.insert(at, 0));
                if !self.1 .0.get_mut().is_some_and(|t| t.n == n && t.insert(k, at)) { self.1 .0.take(); }
            }
        }
    }
    /// `delete o[k]`
    pub fn remove(&mut self, k: &str) -> Option<V> {
        let (Some(i), slot) = self.place(k) else { return None };
        // the index, if current, stays current: the key leaves it and the entries after it move up one (a loop that
        // takes keys out of a large map one by one rebuilt the whole index at its next lookup, once per key)
        match (self.1 .0.get_mut(), slot) { (Some(t), Some(j)) => t.remove(&self.0, j, i), _ => { self.1 .0.take(); } }
        self.1 .1.change(self.0.len(), 0, |t| { t.remove(i); });
        Some(self.0.remove(i).1)
    }
    /// The entries whose name (`of`) is `name`, in order. The entries of a book are far apart in memory and their names
    /// farther still, so asking each was the dear part: this reads a number an entry, side by side, and only the name of
    /// an entry whose number fits.
    pub(crate) fn rows_of<'a>(&'a self, name: &str, of: impl Fn(&V) -> &str) -> Vec<&'a (String, V)> { self.places_of(name, of).into_iter().map(|i| &self.0[i]).collect() }
    /// rows_of by their places in the map.
    pub(crate) fn places_of(&self, name: &str, of: impl Fn(&V) -> &str) -> Vec<usize> {
        let walk = || (0..self.0.len()).filter(|&i| of(&self.0[i].1) == name).collect::<Vec<_>>();
        if self.0.len() < INDEX_MIN { return walk(); }
        let num = |s: &str| KeyTable::hash(s) as u32 | 1;
        let tags = self.1 .1 .0.get_or_init(|| self.0.iter().map(|(_, v)| num(of(v))).collect());
        if tags.len() != self.0.len() { return walk(); }
        let (want, mut out) = (num(name), Vec::new());
        // sixteen numbers looked over at once: most hold none of this name's
        for (k, part) in tags.chunks(16).enumerate() {
            if let Ok(part) = <&[u32; 16]>::try_from(part) {
                let mut any = 0u32;
                for t in part { any |= (*t == want) as u32 | (*t == 0) as u32; }
                if any == 0 { continue; }
            }
            for (j, t) in part.iter().enumerate() { let i = k * 16 + j; if (*t == want || *t == 0) && of(&self.0[i].1) == name { out.push(i); } }
        }
        debug_assert_eq!(walk(), out, "a name was written in place without rows_moved");
        out
    }
    /// The names `rows_of` reads were written in place.
    pub(crate) fn rows_moved(&mut self) { self.1 .1.drop(); }
    /// Keep the entries `keep` says to, in their order.
    pub fn retain(&mut self, mut keep: impl FnMut(&str, &V) -> bool) {
        let n = self.0.len();
        self.0.retain(|(k, v)| keep(k, v));
        if self.0.len() != n { self.1 = KeyIndex::default(); }
    }
    /// `Object.keys(o)`, in order.
    pub fn keys(&self) -> impl Iterator<Item = &str> { self.0.iter().map(|(k, _)| k.as_str()) }
}

/// A field nothing changes in place and no month reads often: every copy of its owner shares the one there is. (A month copies
/// tens of thousands of lot records, and each copy's strings were asked of the allocator and given back.)
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Lasting<T>(std::sync::Arc<T>);
impl<T> std::ops::Deref for Lasting<T> { type Target = T; fn deref(&self) -> &T { &self.0 } }
impl<T> From<T> for Lasting<T> { fn from(v: T) -> Self { Lasting(v.into()) } }
impl From<&str> for Lasting<String> { fn from(v: &str) -> Self { v.to_string().into() } }
impl<T: Serialize> Serialize for Lasting<T> { fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> { self.0.serialize(s) } }
impl<'de, T: Deserialize<'de>> Deserialize<'de> for Lasting<T> { fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> { T::deserialize(d).map(Into::into) } }

/// A typed array: its elements, decoded, of its own element type. The
/// state's JSON carries one as its constructor's name and its bytes in
/// base64 (save.ts `b64Of`, test/rs-state.mjs: `{__ta, b64}`); it is read
/// back to the elements and written out to exactly those bytes again.
/// `get` reads an element as JavaScript does (a number), `set` writes one as
/// JavaScript's typed array store converts it (a Float32Array rounds to f32,
/// the integer arrays wrap as ToInt32 does, a Uint8ClampedArray clamps and
/// rounds half to even).
#[derive(Clone, Debug)]
pub enum TypedArray {
    F64(Vec<f64>),
    F32(Vec<f32>),
    I32(Vec<i32>),
    U32(Vec<u32>),
    I16(Vec<i16>),
    U16(Vec<u16>),
    I8(Vec<i8>),
    U8(Vec<u8>),
    U8C(Vec<u8>),
    /// A constructor this does not know, or bytes that are not a whole number
    /// of elements: kept as they came, never read.
    Raw(String, Vec<u8>),
}

/// The same bytes, as they cross: a 0 is not a -0, and a NaN is itself.
impl PartialEq for TypedArray {
    fn eq(&self, o: &Self) -> bool {
        use TypedArray::*;
        match (self, o) {
            (F64(a), F64(b)) => a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x.to_bits() == y.to_bits()),
            (F32(a), F32(b)) => a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x.to_bits() == y.to_bits()),
            (I32(a), I32(b)) => a == b,
            (U32(a), U32(b)) => a == b,
            (I16(a), I16(b)) => a == b,
            (U16(a), U16(b)) => a == b,
            (I8(a), I8(b)) => a == b,
            (U8(a), U8(b)) | (U8C(a), U8C(b)) => a == b,
            (Raw(n, a), Raw(m, b)) => n == m && a == b,
            _ => false,
        }
    }
}

impl TypedArray {
    /// The constructor's name, as `{__ta}` carries it.
    pub fn name(&self) -> &str {
        match self {
            TypedArray::F64(_) => "Float64Array", TypedArray::F32(_) => "Float32Array",
            TypedArray::I32(_) => "Int32Array", TypedArray::U32(_) => "Uint32Array",
            TypedArray::I16(_) => "Int16Array", TypedArray::U16(_) => "Uint16Array",
            TypedArray::I8(_) => "Int8Array", TypedArray::U8(_) => "Uint8Array",
            TypedArray::U8C(_) => "Uint8ClampedArray", TypedArray::Raw(n, _) => n,
        }
    }
    /// `a.length`
    pub fn len(&self) -> usize {
        match self {
            TypedArray::F64(v) => v.len(), TypedArray::F32(v) => v.len(), TypedArray::I32(v) => v.len(),
            TypedArray::U32(v) => v.len(), TypedArray::I16(v) => v.len(), TypedArray::U16(v) => v.len(),
            TypedArray::I8(v) => v.len(), TypedArray::U8(v) => v.len(), TypedArray::U8C(v) => v.len(),
            TypedArray::Raw(..) => 0,
        }
    }
    pub fn is_empty(&self) -> bool { self.len() == 0 }
    /// `a[i]` (undefined past the end, read as NaN: what arithmetic on it gives).
    #[inline]
    pub fn get(&self, i: usize) -> f64 {
        match self {
            TypedArray::F64(v) => v.get(i).copied().unwrap_or(f64::NAN),
            TypedArray::F32(v) => v.get(i).map_or(f64::NAN, |x| *x as f64),
            TypedArray::I32(v) => v.get(i).map_or(f64::NAN, |x| *x as f64),
            TypedArray::U32(v) => v.get(i).map_or(f64::NAN, |x| *x as f64),
            TypedArray::I16(v) => v.get(i).map_or(f64::NAN, |x| *x as f64),
            TypedArray::U16(v) => v.get(i).map_or(f64::NAN, |x| *x as f64),
            TypedArray::I8(v) => v.get(i).map_or(f64::NAN, |x| *x as f64),
            TypedArray::U8(v) | TypedArray::U8C(v) => v.get(i).map_or(f64::NAN, |x| *x as f64),
            TypedArray::Raw(..) => f64::NAN,
        }
    }
    /// `a[i] = x`: converted as the typed array's store converts it; past the end, nothing.
    #[inline]
    pub fn set(&mut self, i: usize, x: f64) {
        if i >= self.len() { return; }
        match self {
            TypedArray::F64(v) => v[i] = x,
            TypedArray::F32(v) => v[i] = x as f32,
            TypedArray::I32(v) => v[i] = crate::jsnum::to_int32(x),
            TypedArray::U32(v) => v[i] = crate::jsnum::to_uint32(x),
            TypedArray::I16(v) => v[i] = crate::jsnum::to_int32(x) as i16,
            TypedArray::U16(v) => v[i] = crate::jsnum::to_int32(x) as u16,
            TypedArray::I8(v) => v[i] = crate::jsnum::to_int32(x) as i8,
            TypedArray::U8(v) => v[i] = crate::jsnum::to_int32(x) as u8,
            TypedArray::U8C(v) => v[i] = clamp_u8(x),
            TypedArray::Raw(..) => {}
        }
    }
    /// `a[i] += x`
    #[inline]
    pub fn add(&mut self, i: usize, x: f64) { let v = self.get(i); self.set(i, v + x); }

    /// The elements' bytes, little-endian, as the array's buffer holds them.
    pub fn to_bytes(&self) -> Vec<u8> {
        fn le<T: Copy, const N: usize>(v: &[T], f: impl Fn(T) -> [u8; N]) -> Vec<u8> {
            let mut out = Vec::with_capacity(v.len() * N);
            for x in v { out.extend_from_slice(&f(*x)); }
            out
        }
        match self {
            TypedArray::F64(v) => le(v, |x: f64| x.to_le_bytes()),
            TypedArray::F32(v) => le(v, |x: f32| x.to_le_bytes()),
            TypedArray::I32(v) => le(v, |x: i32| x.to_le_bytes()),
            TypedArray::U32(v) => le(v, |x: u32| x.to_le_bytes()),
            TypedArray::I16(v) => le(v, |x: i16| x.to_le_bytes()),
            TypedArray::U16(v) => le(v, |x: u16| x.to_le_bytes()),
            TypedArray::I8(v) => v.iter().map(|x| *x as u8).collect(),
            TypedArray::U8(v) | TypedArray::U8C(v) => v.clone(),
            TypedArray::Raw(_, b) => b.clone(),
        }
    }
    /// A typed array of constructor `name` over `b` (`new TA(u8.buffer)`).
    pub fn from_bytes(name: &str, b: Vec<u8>) -> TypedArray {
        fn chunks<T, const N: usize>(b: &[u8], f: impl Fn([u8; N]) -> T) -> Vec<T> {
            b.chunks_exact(N).map(|c| f(c.try_into().unwrap())).collect()
        }
        let size = match name {
            "Float64Array" => 8, "Float32Array" | "Int32Array" | "Uint32Array" => 4,
            "Int16Array" | "Uint16Array" => 2, "Int8Array" | "Uint8Array" | "Uint8ClampedArray" => 1,
            _ => return TypedArray::Raw(name.to_string(), b),
        };
        if b.len() % size != 0 { return TypedArray::Raw(name.to_string(), b); }
        match name {
            "Float64Array" => TypedArray::F64(chunks(&b, f64::from_le_bytes)),
            "Float32Array" => TypedArray::F32(chunks(&b, f32::from_le_bytes)),
            "Int32Array" => TypedArray::I32(chunks(&b, i32::from_le_bytes)),
            "Uint32Array" => TypedArray::U32(chunks(&b, u32::from_le_bytes)),
            "Int16Array" => TypedArray::I16(chunks(&b, i16::from_le_bytes)),
            "Uint16Array" => TypedArray::U16(chunks(&b, u16::from_le_bytes)),
            "Int8Array" => TypedArray::I8(b.iter().map(|x| *x as i8).collect()),
            "Uint8Array" => TypedArray::U8(b),
            _ => TypedArray::U8C(b),
        }
    }
}

/// A typed array whose kind its owner knows (the household register's columns): read and written as `TypedArray` of that
/// kind is, without asking which kind it is at every element. A month reads the register some thirty million times.
#[derive(Clone, Debug, Default)]
pub struct Col<T>(pub Vec<T>);
/// What such a column holds: a number as JavaScript reads it, and as a store of that kind keeps one.
pub trait Elem: Copy + Default + Send + Sync + 'static {
    const NAME: &'static str;
    fn num(self) -> f64;
    fn of(x: f64) -> Self;
    fn bytes(v: &[Self]) -> Vec<u8>;
    fn column(a: TypedArray) -> Option<Vec<Self>>;
}
macro_rules! elem {
    ($t:ty, $kind:ident, $name:literal, $x:ident => $of:expr) => {
        impl Elem for $t {
            const NAME: &'static str = $name;
            #[inline(always)]
            fn num(self) -> f64 { self as f64 }
            #[inline(always)]
            fn of($x: f64) -> Self { $of }
            fn bytes(v: &[Self]) -> Vec<u8> { let mut out = Vec::with_capacity(std::mem::size_of_val(v)); for x in v { out.extend_from_slice(&x.to_le_bytes()); } out }
            fn column(a: TypedArray) -> Option<Vec<Self>> { if let TypedArray::$kind(v) = a { Some(v) } else { None } }
        }
    };
}
elem!(f32, F32, "Float32Array", x => x as f32);
elem!(i32, I32, "Int32Array", x => crate::jsnum::to_int32(x));
elem!(u32, U32, "Uint32Array", x => crate::jsnum::to_uint32(x));
elem!(u16, U16, "Uint16Array", x => crate::jsnum::to_int32(x) as u16);
elem!(u8, U8, "Uint8Array", x => crate::jsnum::to_int32(x) as u8);
impl<T: Elem> Col<T> {
    pub fn len(&self) -> usize { self.0.len() }
    pub fn is_empty(&self) -> bool { self.0.is_empty() }
    /// `a[i]` (undefined past the end, read as NaN)
    #[inline(always)]
    pub fn get(&self, i: usize) -> f64 { match self.0.get(i) { Some(x) => x.num(), None => f64::NAN } }
    /// `a[i] = x`; past the end, nothing.
    #[inline(always)]
    pub fn set(&mut self, i: usize, x: f64) { if let Some(at) = self.0.get_mut(i) { *at = T::of(x); } }
    /// `a[i] += x`
    #[inline(always)]
    pub fn add(&mut self, i: usize, x: f64) { let v = self.get(i); self.set(i, v + x); }
    /// What the column holds of `x` once it is stored there.
    #[inline(always)]
    pub fn kept(&self, x: f64) -> f64 { T::of(x).num() }
}
/// The same bytes, as `TypedArray`'s: a 0 is not a -0, and a NaN is itself.
impl<T: Elem> PartialEq for Col<T> { fn eq(&self, o: &Self) -> bool { self.0.len() == o.0.len() && self.0.iter().zip(&o.0).all(|(x, y)| x.num().to_bits() == y.num().to_bits()) } }
impl<T: Elem> Serialize for Col<T> { fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> { write_array(s, T::NAME, T::bytes(&self.0)) } }
impl<'de, T: Elem> Deserialize<'de> for Col<T> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let a = TypedArray::deserialize(d)?;
        let is = a.name().to_string();
        T::column(a).map(Col).ok_or_else(|| serde::de::Error::custom(format!("a column of {} holding {is}", T::NAME)))
    }
}

/// ToUint8Clamp (ECMA-262 7.1.12): NaN to 0, clamped to [0, 255], halves to even.
fn clamp_u8(x: f64) -> u8 {
    if x.is_nan() || x <= 0.0 { return 0; }
    if x >= 255.0 { return 255; }
    let f = x.floor();
    if f + 0.5 < x { return (f + 1.0) as u8; }
    if x < f + 0.5 { return f as u8; }
    if f % 2.0 == 0.0 { f as u8 } else { (f + 1.0) as u8 }
}

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/// `btoa` over bytes: the standard alphabet, padded with `=`.
pub fn b64_encode(b: &[u8]) -> String {
    let mut out = vec![b'='; b.len().div_ceil(3) * 4];
    for (o, c) in out.chunks_exact_mut(4).zip(b.chunks(3)) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        o[0] = B64[(n >> 18) as usize & 63];
        o[1] = B64[(n >> 12) as usize & 63];
        if c.len() > 1 { o[2] = B64[(n >> 6) as usize & 63]; }
        if c.len() > 2 { o[3] = B64[n as usize & 63]; }
    }
    String::from_utf8(out).expect("base64 is plain letters")
}
/// `atob`: the standard alphabet, padding optional, ASCII whitespace skipped.
pub fn b64_decode(s: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(s.len() / 4 * 3);
    let (mut acc, mut bits) = (0u32, 0u32);
    for ch in s.bytes() {
        let v = match ch {
            b'A'..=b'Z' => ch - b'A', b'a'..=b'z' => ch - b'a' + 26, b'0'..=b'9' => ch - b'0' + 52,
            b'+' => 62, b'/' => 63, b'=' => break, b' ' | b'\t' | b'\n' | b'\x0c' | b'\r' => continue,
            _ => return Err(format!("base64: bad character {:?}", ch as char)),
        };
        acc = (acc << 6) | v as u32; bits += 6;
        if bits >= 8 { bits -= 8; out.push((acc >> bits) as u8); acc &= (1 << bits) - 1; }
    }
    Ok(out)
}

impl Serialize for TypedArray {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> { write_array(s, self.name(), self.to_bytes()) }
}
/// An array of constructor `name` with these bytes, as the state's JSON carries one.
fn write_array<S: Serializer>(s: S, name: &str, b: Vec<u8>) -> Result<S::Ok, S::Error> {
    let mut m = s.serialize_map(None)?;
    m.serialize_entry("__ta", name)?;
    let used = if ROOM.get() { b.iter().rposition(|x| *x != 0).map_or(0, |i| i + 1) } else { b.len() };
    // (an array nearly full goes as it is)
    if b.len() - used < 64 { m.serialize_entry("b64", &b64_encode(&b))?; return m.end(); }
    m.serialize_entry("b64", &b64_encode(&b[..used]))?;
    m.serialize_entry("room", &b.len())?;
    m.end()
}
thread_local! {
    /// THE ROOM A COLUMN KEEPS FOR WHAT IS TO COME IS NOT WRITTEN OUT on its way to the page (`text_with_cuts`): the household
    /// register's columns double when they are full, so up to half of them is zeros. They end in `"room"`, the bytes the
    /// whole array has, and whoever reads one puts the zeros back: it is the same array there. A state's own text
    /// (`state_held`, a saved file) is written whole, as ever.
    static ROOM: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// `v`'s JSON with the empty end of every array left out.
fn without_room<T: Serialize>(v: &T) -> serde_json::Result<String> {
    struct Off;
    impl Drop for Off { fn drop(&mut self) { ROOM.set(false); } }
    let _off = Off;
    ROOM.set(true);
    serde_json::to_string(v)
}
impl<'de> Deserialize<'de> for TypedArray {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        struct Wire { __ta: String, b64: String, #[serde(default)] room: usize }
        let w = Wire::deserialize(d)?;
        let mut b = b64_decode(&w.b64).map_err(serde::de::Error::custom)?;
        if b.len() < w.room { b.resize(w.room, 0); }
        Ok(TypedArray::from_bytes(&w.__ta, b))
    }
}

#[cfg(test)]
mod jsmap_tests {
    use super::*;
    /// The index against a walk: keys set, removed (first, middle, last) and read across the index's threshold, on
    /// the map and on copies of it, in JavaScript's key order (array indices first).
    #[test]
    fn index_matches_a_walk() {
        let mut m: JsMap<u32> = JsMap::new();
        let mut walk: Vec<(String, u32)> = Vec::new();
        let mut x: u64 = 12345;
        let mut next = || { x ^= x << 13; x ^= x >> 7; x ^= x << 17; x };
        for step in 0..20000u32 {
            let r = next();
            let k = if r % 7 == 0 { format!("{}", r % 50) } else { format!("k{}", r % 60) };
            match (r >> 8) % 5 {
                0 | 1 => { m.set(&k, step); }
                2 => {
                    let had = m.len() >= INDEX_MIN && m.1 .0.get().is_some();
                    m.remove(&k);
                    // a removal keeps the index (it is the point: no rebuild at the next lookup)
                    if had { assert!(m.1 .0.get().is_some(), "the index was dropped by a removal at step {step}"); }
                }
                3 => { let c = m.clone(); assert_eq!(c.get(&k), m.get(&k)); m = c; }
                _ => {}
            }
            walk = m.0.iter().map(|(k, v)| (k.clone(), *v)).collect();
            // an index that claims to be current is: every key at its own position (a stale one would only be
            // walked past by `position`'s check, and the map would be slow, not wrong)
            if let Some(t) = m.1 .0.get() {
                if t.n == m.len() { for (i, (k, _)) in m.0.iter().enumerate() { assert!(matches!(t.find(&m.0, k).0, Hit::At(j) if j == i)); } }
            }
            for q in 0..60 { let q = format!("k{q}"); assert_eq!(m.get(&q), walk.iter().find(|(x, _)| *x == q).map(|(_, v)| v)); }
            for q in 0..50 { let q = format!("{q}"); assert_eq!(m.get(&q), walk.iter().find(|(x, _)| *x == q).map(|(_, v)| v)); }
        }
        assert!(walk.len() >= INDEX_MIN);
        let ix: Vec<u32> = m.keys().filter_map(array_index).collect();
        assert!(ix.windows(2).all(|w| w[0] < w[1]));
    }
}

#[cfg(test)]
mod ta_tests {
    use super::*;
    #[test]
    fn round_trip_and_stores() {
        for s in ["", "AA==", "AAE=", "AAEC", "/+/+AAAAAAA="] { assert_eq!(b64_encode(&b64_decode(s).unwrap()), s); }
        let mut a = TypedArray::from_bytes("Uint8ClampedArray", vec![0; 6]);
        for (i, x) in [0.5, 1.5, 2.5, -3.0, 300.0, f64::NAN].iter().enumerate() { a.set(i, *x); }
        assert_eq!(a.to_bytes(), vec![0, 2, 2, 0, 255, 0]);
        let mut b = TypedArray::from_bytes("Int16Array", vec![0; 4]);
        b.set(0, 40000.0); b.set(1, -1.7);
        assert_eq!((b.get(0), b.get(1)), (-25536.0, -1.0));
        let mut c = TypedArray::from_bytes("Float32Array", vec![0; 4]);
        c.set(0, 0.1);
        assert_eq!(c.get(0), 0.1f32 as f64);
        let mut u = TypedArray::from_bytes("Uint8Array", vec![0; 1]);
        u.set(0, 257.9);
        assert_eq!(u.get(0), 1.0);
    }
}

/// Reads a state's JSON into the typed state and back, and compares the two
/// as values (numbers by value, objects by their entries). Returns how many
/// values did not come back, and each kind of miss (its path with map keys
/// and array indices as `*`), how often, and its first instance.
pub fn check(text: &str) -> Result<(usize, Vec<(String, usize, String)>), String> { check_as::<types::GameState>(text) }

/// The parcel table (src/data/types.ts ParcelTable: bbl -> ParcelRecord) read and written back, as `check`.
pub fn check_parcels(text: &str) -> Result<(usize, Vec<(String, usize, String)>), String> { check_as::<JsMap<types::ParcelRecord>>(text) }

thread_local! {
    /// The city's parcel table, handed over once (lib.rs `parcels_load`): the steps that read lots take it from here.
    pub static PARCELS: std::cell::RefCell<Option<JsMap<types::ParcelRecord>>> = const { std::cell::RefCell::new(None) };
}
thread_local! {
    /// The city's lot adjacency (TS `adjacency`: bbl -> the bbls touching it), handed over once (lib.rs `adjacency_load`);
    /// None where the city has none, as TS passes null.
    pub static ADJACENCY: std::cell::RefCell<Option<std::sync::Arc<JsMap<Vec<String>>>>> = const { std::cell::RefCell::new(None) };
}
/// Reads the lot adjacency into ADJACENCY ("null" clears it): its size.
pub fn load_adjacency(text: &str) -> Result<usize, String> {
    let t: Option<JsMap<Vec<String>>> = serde_json::from_str(text).map_err(|e| format!("adjacency: {e}"))?;
    let n = t.as_ref().map_or(0, |t| t.len());
    ADJACENCY.with(|a| *a.borrow_mut() = t.map(std::sync::Arc::new));
    Ok(n)
}
/// Reads the parcel table into PARCELS.
pub fn load_parcels(text: &str) -> Result<usize, String> {
    let t: JsMap<types::ParcelRecord> = serde_json::from_str(text).map_err(|e| format!("parcels: {e}"))?;
    let n = t.len();
    PARCELS.with(|p| *p.borrow_mut() = Some(t));
    crate::month::lots::forget_table();
    crate::month::demand::forget_table();
    Ok(n)
}

fn check_as<T: serde::de::DeserializeOwned + Serialize>(text: &str) -> Result<(usize, Vec<(String, usize, String)>), String> {
    let orig: Value = serde_json::from_str(text).map_err(|e| format!("json: {e}"))?;
    let typed: T = serde_json::from_str(text).map_err(|e| {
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

// ---- a firm's deeds ----

/// A firm's deeds: a list as ever, with a number that names its contents. Every change to the list takes a new number
/// (any mutable borrow of it does), a copy keeps the number of what it copies, so two lists of one number are the
/// same list. `firm_of` reads the numbers to know its index of the street's deeds still holds.
#[derive(Clone, Debug)]
pub struct Deeds(Vec<String>, u64);
fn deeds_number() -> u64 {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
}
/// (the number names the contents of a list and what was copied from it: two lists made apart can hold the same)
impl PartialEq for Deeds { fn eq(&self, o: &Self) -> bool { self.1 == o.1 || self.0 == o.0 } }
impl From<Vec<String>> for Deeds { fn from(v: Vec<String>) -> Self { Deeds(v, deeds_number()) } }
impl Default for Deeds { fn default() -> Self { Vec::new().into() } }
impl std::ops::Deref for Deeds { type Target = Vec<String>; fn deref(&self) -> &Vec<String> { &self.0 } }
impl std::ops::DerefMut for Deeds { fn deref_mut(&mut self) -> &mut Vec<String> { self.1 = deeds_number(); &mut self.0 } }
impl<'a> IntoIterator for &'a Deeds { type Item = &'a String; type IntoIter = std::slice::Iter<'a, String>; fn into_iter(self) -> Self::IntoIter { self.0.iter() } }
impl IntoIterator for Deeds { type Item = String; type IntoIter = std::vec::IntoIter<String>; fn into_iter(self) -> Self::IntoIter { self.0.into_iter() } }
impl Serialize for Deeds { fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> { self.0.serialize(s) } }
impl<'de> Deserialize<'de> for Deeds { fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> { Vec::<String>::deserialize(d).map(Deeds::from) } }

/// Deeds of some of the street's lists: each deed's firm and place on its list, and a table of them by the deed's hash (as
/// KeyTable's: a hit is checked against the deed it names). A deed on two lists is the first firm's (`twice` says there is one).
struct DeedTable { at: Vec<(u32, u32)>, slots: Vec<u64>, twice: bool }
impl DeedTable {
    const fn new() -> DeedTable { DeedTable { at: Vec::new(), slots: Vec::new(), twice: false } }
    /// Made again of these firms' lists (in order).
    fn fill(&mut self, rivals: &[types::Rival], firms: impl Iterator<Item = usize> + Clone) {
        self.at.clear();
        self.twice = false;
        let n: usize = firms.clone().map(|i| rivals[i].bbls.0.len()).sum();
        self.slots.clear();
        self.slots.resize((n * 2 + 2).next_power_of_two(), 0);
        for i in firms {
            for (j, b) in rivals[i].bbls.0.iter().enumerate() {
                let h = KeyTable::hash(b);
                let k = match self.find(rivals, b, h, |_| true) { Ok(_) => { self.twice = true; continue } Err(k) => k };
                self.slots[k] = KeyTable::slot(h, self.at.len());
                self.at.push((i as u32, j as u32));
            }
        }
    }
    /// The firm whose list holds this deed, of those `stands` says yes to, or the free slot the search ended on.
    fn find(&self, rivals: &[types::Rival], bbl: &str, h: u64, stands: impl Fn(usize) -> bool) -> Result<usize, usize> {
        let mask = self.slots.len() - 1;
        let mut k = h as usize & mask;
        while self.slots[k] != 0 {
            if self.slots[k] >> 32 == h >> 32 {
                let (x, y) = self.at[KeyTable::at(self.slots[k])];
                let x = x as usize;
                if stands(x) && same(&rivals[x].bbls.0[y as usize], bbl) { return Ok(x); }
            }
            k = (k + 1) & mask;
        }
        Err(k)
    }
}
/// The street's deeds by the firm that holds each: the lists' numbers `all` was built on, their numbers when last looked at,
/// and the deeds of the lists that had changed by then (`moved`). `under`: the hold it was looked at under (0: under none).
struct Owners { of: Vec<u64>, now: Vec<u64>, all: DeedTable, moved: DeedTable, under: u64 }
thread_local! { static OWNERS: std::cell::RefCell<Owners> = const { std::cell::RefCell::new(Owners { of: Vec::new(), now: Vec::new(), all: DeedTable::new(), moved: DeedTable::new(), under: 0 }) }; }
/// The most lists that may have changed since `all` was built before it is built again: a sale changes two.
const MOVED_LISTS: usize = 32;
/// The first firm that holds this deed: `rivals.iter().position(|r| r.bbls.contains(bbl))`, which every deed asked of
/// the street walked. The lists that are not the ones the table was built on have a table of their own, made again when one
/// of them changes.
pub fn firm_of(rivals: &[types::Rival], bbl: &str) -> Option<usize> {
    let firm = OWNERS.with(|c| {
        let mut c = c.borrow_mut();
        let Owners { of, now, all, moved, under } = &mut *c;
        // (the lists' numbers are compared once while nothing can write the game, and not at every ask)
        let hold = crate::month::lendtape::hold_on(rivals);
        if hold != 0 && *under == hold { debug_assert!(now.iter().copied().eq(rivals.iter().map(|r| r.bbls.1))); }
        else if now.len() != rivals.len() || all.slots.is_empty() || now.iter().zip(rivals).fold(0, |any, (n, r)| any | (n ^ r.bbls.1)) != 0 {
            now.clear();
            now.extend(rivals.iter().map(|r| r.bbls.1));
            let changed = if of.len() == now.len() && !all.slots.is_empty() { of.iter().zip(&*now).filter(|(a, b)| a != b).count() } else { usize::MAX };
            // (with a deed on two lists the first of them can't be told once either has changed)
            if changed > MOVED_LISTS || (changed > 0 && all.twice) {
                of.clone_from(now);
                all.fill(rivals, 0..rivals.len());
            }
            moved.fill(rivals, (0..rivals.len()).filter(|&i| of[i] != now[i]));
        }
        *under = hold;
        let h = KeyTable::hash(bbl);
        // the first of the lists that changed to hold it, and the firm the table names if its list stands (no deed was on two
        // lists, so where it does not, none of the others that stand holds the deed)
        let new = moved.find(rivals, bbl, h, |_| true).ok();
        let old = all.find(rivals, bbl, h, |x| of[x] == now[x]).ok();
        match (new, old) { (Some(a), Some(b)) => Some(a.min(b)), (a, b) => a.or(b) }
    });
    debug_assert_eq!(firm, rivals.iter().position(|r| r.bbls.iter().any(|b| b == bbl)));
    firm
}

#[cfg(test)]
mod key_index_tests {
    use super::*;
    /// A map walked, never indexed, kept in JavaScript's key order: what the indexed one must be at every step.
    fn walked(m: &mut Vec<(String, u32)>, k: &str, v: u32) {
        if let Some(e) = m.iter_mut().find(|e| e.0 == k) { e.1 = v; return; }
        let at = match array_index(k) { None => m.len(), Some(i) => m.iter().position(|(x, _)| array_index(x).is_none_or(|j| j > i)).unwrap_or(m.len()) };
        m.insert(at, (k.to_string(), v));
    }
    #[test]
    fn same_is_equal() {
        let names = ["", "a", "b", "ab", "abc", "abd", "land", "lane", "office", "retail", "multifamily", "industrial", "industriel", "1000000001", "1000000002", "sixteen letters!", "sixteen letterz!", "seventeen letters", "seventeen letterz", "Xeventeen letters"];
        for a in names { for b in names { assert_eq!(same(a, &b.to_string()), a == b, "{a} {b}"); } }
    }
    #[test]
    fn the_index_is_the_walk() {
        let mut seed = 7u64;
        let mut next = |n: u64| { seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (seed >> 33) % n };
        for keys in [12u64, 40, 700] {
            let (mut a, mut b): (JsMap<u32>, Vec<(String, u32)>) = (JsMap::new(), Vec::new());
            for step in 0..6000u32 {
                let i = next(keys);
                let k = match i % 3 { 0 => format!("{}", 1_000_000_000 + i), 1 => format!("h:{i}"), _ => format!("{i}") };
                match next(if step < 3000 { 5 } else { 3 }) {
                    0 => { let at = b.iter().position(|e| e.0 == k); assert_eq!(a.remove(&k), at.map(|i| b.remove(i).1)); }
                    1 => { let gone = next(9) as u32; if next(40) == 0 { a.retain(|_, v| v % 9 != gone); b.retain(|e| e.1 % 9 != gone); } }
                    _ => { a.set(&k, step); walked(&mut b, &k, step); }
                }
                let probe = format!("{}", next(keys));
                assert_eq!(a.get(&probe), b.iter().find(|e| e.0 == probe).map(|e| &e.1));
                assert_eq!(a.get(&k), b.iter().find(|e| e.0 == k).map(|e| &e.1));
            }
            assert_eq!(a.0, b);
            for (k, v) in &b { assert_eq!(a.get(k), Some(v)); }
        }
    }
}

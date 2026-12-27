//! A LONG FIELD BY THE RECORDS IN IT THAT DIFFER (patch.rs, `"part"`). A list crosses as what it is made of, stretches
//! of the old one and new records, in order: `{"list": [[0, 12], {"put": [..]}, [13, 800]]}`. A book by lot or name as
//! the keys that went and the records that are new or changed: `{"map": {"drop": [..], "set": {key: record}}}`. The log
//! of reasons, which is a list and a book, as each of them: `{"of": {"ev": .., "key": ..}, "next": n}`. The page puts them
//! together the same way (src/iface/runtime.ts `parted`), and there a record that did not change is the very same object.
use serde::{de::{DeserializeSeed, Deserializer, Error, IgnoredAny, MapAccess, SeqAccess, Visitor}, Deserialize, Serialize};
use std::marker::PhantomData;
use super::{array_index, types::WhyLedger, JsMap, JsNum};

pub trait Part: Sized {
    /// What makes `now` out of `was`: "" where they cross alike, None where the whole is the better way.
    fn part(now: &Self, was: &Self) -> Option<String>;
    fn take<'de, D: Deserializer<'de>>(&mut self, d: D) -> Result<(), D::Error>;
}
/// A field moved on by its part.
pub struct IntoPart<'a, P>(&'a mut P);
pub fn into_part<P>(p: &mut P) -> IntoPart<'_, P> { IntoPart(p) }
impl<'de, P: Part> DeserializeSeed<'de> for IntoPart<'_, P> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<(), D::Error> { self.0.take(d) }
}
impl<P: Part> Part for Option<P> {
    fn part(now: &Self, was: &Self) -> Option<String> { P::part(now.as_ref()?, was.as_ref()?) }
    fn take<'de, D: Deserializer<'de>>(&mut self, d: D) -> Result<(), D::Error> {
        self.as_mut().ok_or_else(|| D::Error::custom("a part of a field that is not there"))?.take(d)
    }
}
/// (a big field the page's own engine may not have read yet: later.rs)
#[cfg(target_arch = "wasm32")]
impl<P: Part + serde::de::DeserializeOwned + PartialEq> Part for super::Later<P> {
    fn part(now: &Self, was: &Self) -> Option<String> { if now == was { Some(String::new()) } else { P::part(now, was) } }
    fn take<'de, D: Deserializer<'de>>(&mut self, d: D) -> Result<(), D::Error> { P::take(self, d) }
}

/// Two records that cross alike, though Rust may tell them apart (a NaN is not equal to itself, and crosses as null).
fn alike<T: PartialEq + Serialize>(a: &T, b: &T) -> bool { a == b || matches!((serde_json::to_string(a), serde_json::to_string(b)), (Ok(x), Ok(y)) if x == y) }

impl<T: PartialEq + Serialize + for<'a> Deserialize<'a> + Clone> Part for Vec<T> {
    fn part(now: &Self, was: &Self) -> Option<String> {
        // how many records in a row may have gone from a list, for the rest of it still to be found
        let gone = 8;
        enum Piece { Old(usize, usize), New(usize, usize) }
        let mut out: Vec<Piece> = Vec::new();
        let (mut j, mut new) = (0, 0);
        for (i, x) in now.iter().enumerate() {
            let old = |k: usize| was.get(k).is_some_and(|w| w == x);
            let at = if old(j) { Some(j) }
                // changed in its place: the ones after both are the same
                else if matches!((now.get(i + 1), was.get(j + 1)), (Some(a), Some(b)) if a == b) { None }
                else { (j + 1..=j + gone).find(|&k| old(k)) };
            match at {
                Some(k) => {
                    j = k + 1;
                    if let Some(Piece::Old(_, to)) = out.last_mut() { if *to == k { *to = j; continue; } }
                    out.push(Piece::Old(k, j));
                }
                None => {
                    if matches!((now.get(i + 1), was.get(j + 1)), (Some(a), Some(b)) if a == b) { j += 1; }
                    new += 1;
                    if let Some(Piece::New(_, to)) = out.last_mut() { *to = i + 1; continue; }
                    out.push(Piece::New(i, i + 1));
                }
            }
        }
        if new * 2 > now.len() { return None; }
        if now.len() == was.len() && now.iter().zip(was).all(|(a, b)| alike(a, b)) { return Some(String::new()); }
        let mut t = String::from("{\"list\":[");
        for (n, p) in out.iter().enumerate() {
            if n > 0 { t.push(','); }
            match p { Piece::Old(a, b) => t += &format!("[{a},{b}]"), Piece::New(a, b) => t += &format!("{{\"put\":{}}}", serde_json::to_string(&now[*a..*b]).ok()?) }
        }
        t.push_str("]}");
        Some(t)
    }
    fn take<'de, D: Deserializer<'de>>(&mut self, d: D) -> Result<(), D::Error> {
        enum Piece<T> { Old(usize, usize), New(Vec<T>) }
        struct Read<T>(PhantomData<T>);
        impl<'de, T: Deserialize<'de>> Visitor<'de> for Read<T> {
            type Value = Piece<T>;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str("[from, to] or {put}") }
            fn visit_seq<A: SeqAccess<'de>>(self, mut s: A) -> Result<Piece<T>, A::Error> {
                let mut n = || s.next_element::<usize>()?.ok_or_else(|| A::Error::custom("a stretch is [from, to]"));
                let r = Piece::Old(n()?, n()?);
                if s.next_element::<IgnoredAny>()?.is_some() { return Err(A::Error::custom("a stretch is [from, to]")); }
                Ok(r)
            }
            fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<Piece<T>, A::Error> {
                match m.next_key::<String>()?.as_deref() { Some("put") => m.next_value().map(Piece::New), _ => Err(A::Error::custom("new records are {put}")) }
            }
        }
        impl<'de, T: Deserialize<'de>> Deserialize<'de> for Piece<T> {
            fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> { d.deserialize_any(Read(PhantomData)) }
        }
        #[derive(Deserialize)]
        #[serde(bound = "T: Deserialize<'de>", deny_unknown_fields)]
        struct List<T> { list: Vec<Piece<T>> }
        let mut next = Vec::with_capacity(self.len() + 8);
        for p in List::<T>::deserialize(d)?.list {
            match p {
                Piece::Old(a, b) => next.extend_from_slice(self.get(a..b).ok_or_else(|| D::Error::custom(format!("no records {a} to {b}")))?),
                Piece::New(x) => next.extend(x),
            }
        }
        *self = next;
        Ok(())
    }
}

impl<T: PartialEq + Serialize + for<'a> Deserialize<'a>> Part for JsMap<T> {
    fn part(now: &Self, was: &Self) -> Option<String> {
        // the keys in the order they would have: those that stay, then the new ones (numbers come first by themselves)
        let named = |k: &&str| array_index(k).is_none();
        let stay = was.keys().filter(named).filter(|k| now.get(k).is_some());
        if !stay.chain(now.keys().filter(named).filter(|k| was.get(k).is_none())).eq(now.keys().filter(named)) { return None; }
        let gone: Vec<&str> = was.keys().filter(|k| now.get(k).is_none()).collect();
        let (mut set, mut n) = (String::new(), gone.len());
        if n * 2 > now.len() + 1 { return None; }
        for k in now.keys() {
            let v = now.get(k)?;
            if was.get(k).is_some_and(|w| alike(v, w)) { continue; }
            n += 1;
            if n * 2 > now.len() + 1 { return None; }
            if !set.is_empty() { set.push(','); }
            set += &format!("{}:{}", serde_json::to_string(k).ok()?, serde_json::to_string(v).ok()?);
        }
        if set.is_empty() && gone.is_empty() { return Some(String::new()); }
        Some(format!("{{\"map\":{{\"drop\":{},\"set\":{{{set}}}}}}}", serde_json::to_string(&gone).ok()?))
    }
    fn take<'de, D: Deserializer<'de>>(&mut self, d: D) -> Result<(), D::Error> {
        #[derive(Deserialize)]
        #[serde(bound = "T: Deserialize<'de>", deny_unknown_fields)]
        struct Of<T> { drop: Vec<String>, set: JsMap<T> }
        #[derive(Deserialize)]
        #[serde(bound = "T: Deserialize<'de>", deny_unknown_fields)]
        struct Map<T> { map: Of<T> }
        let Of { drop, set } = Map::<T>::deserialize(d)?.map;
        for k in &drop { if self.remove(k).is_none() { return Err(D::Error::custom(format!("no {k} to drop"))); } }
        for (k, v) in set.0 { self.set(&k, v); }
        // (what `rows_of` keeps of each record is of the one that was there)
        self.rows_moved();
        Ok(())
    }
}

impl Part for WhyLedger {
    fn part(now: &Self, was: &Self) -> Option<String> {
        // (it names every field, so one added to the struct and not here does not compile)
        let WhyLedger { next, ev, key } = now;
        let (e, k) = (Part::part(ev, &was.ev)?, Part::part(key, &was.key)?);
        if e.is_empty() && k.is_empty() && alike(next, &was.next) { return Some(String::new()); }
        let of: Vec<String> = [("ev", e), ("key", k)].into_iter().filter(|x| !x.1.is_empty()).map(|(n, p)| format!("\"{n}\":{p}")).collect();
        Some(format!("{{\"of\":{{{}}},\"next\":{}}}", of.join(","), serde_json::to_string(next).ok()?))
    }
    fn take<'de, D: Deserializer<'de>>(&mut self, d: D) -> Result<(), D::Error> {
        struct Of<'a>(&'a mut WhyLedger);
        impl<'de> DeserializeSeed<'de> for Of<'_> {
            type Value = ();
            fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<(), D::Error> { d.deserialize_map(self) }
        }
        impl<'de> Visitor<'de> for Of<'_> {
            type Value = ();
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str("the log's parts") }
            fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<(), A::Error> {
                while let Some(k) = m.next_key::<String>()? {
                    match k.as_str() {
                        "of" => m.next_value_seed(Of(self.0))?,
                        "ev" => m.next_value_seed(into_part(&mut self.0.ev))?,
                        "key" => m.next_value_seed(into_part(&mut self.0.key))?,
                        "next" => self.0.next = m.next_value::<JsNum>()?,
                        _ => return Err(A::Error::custom(format!("the log has no {k}"))),
                    }
                }
                Ok(())
            }
        }
        d.deserialize_map(Of(self))
    }
}

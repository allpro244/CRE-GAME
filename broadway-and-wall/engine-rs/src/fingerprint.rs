//! A value's serialisation as a fingerprint: every event serde's `Serialize` emits, tagged, numbers by their bits,
//! strings by their length and bytes. Two values with the same fingerprint emitted the same events, so they write
//! the same JSON (and the same value), and a number's bits tell 0 from -0 and one NaN from another (stricter than
//! JSON, which writes them alike: a stricter key only misses). No text is formatted: this is a memo key, compared
//! whole (month/land.rs market_of), at a fraction of writing the JSON.
use serde::ser::{self, Serialize};

pub struct Fp<'a>(pub &'a mut Vec<u8>);
#[derive(Debug)]
pub struct Never;
impl std::fmt::Display for Never { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str("fingerprint") } }
impl std::error::Error for Never {}
impl ser::Error for Never { fn custom<T: std::fmt::Display>(_: T) -> Self { Never } }

/// Append `v`'s fingerprint to `out`.
pub fn write<T: Serialize + ?Sized>(v: &T, out: &mut Vec<u8>) -> bool { v.serialize(Fp(out)).is_ok() }

impl Fp<'_> {
    fn tag(&mut self, t: u8) { self.0.push(t); }
    fn str_(&mut self, s: &str) { self.0.extend_from_slice(&(s.len() as u64).to_le_bytes()); self.0.extend_from_slice(s.as_bytes()); }
    fn re(&mut self) -> Fp<'_> { Fp(&mut *self.0) }
}
macro_rules! num { ($f:ident, $t:ty, $tag:expr) => { fn $f(mut self, v: $t) -> Result<(), Never> { self.tag($tag); self.0.extend_from_slice(&v.to_le_bytes()); Ok(()) } } }
impl<'a> ser::Serializer for Fp<'a> {
    type Ok = (); type Error = Never;
    type SerializeSeq = Fp<'a>; type SerializeTuple = Fp<'a>; type SerializeTupleStruct = Fp<'a>; type SerializeTupleVariant = Fp<'a>;
    type SerializeMap = Fp<'a>; type SerializeStruct = Fp<'a>; type SerializeStructVariant = Fp<'a>;
    fn serialize_bool(mut self, v: bool) -> Result<(), Never> { self.tag(if v { 1 } else { 2 }); Ok(()) }
    num!(serialize_i8, i8, 3); num!(serialize_i16, i16, 4); num!(serialize_i32, i32, 5); num!(serialize_i64, i64, 6);
    num!(serialize_u8, u8, 7); num!(serialize_u16, u16, 8); num!(serialize_u32, u32, 9); num!(serialize_u64, u64, 10);
    num!(serialize_f32, f32, 11); num!(serialize_f64, f64, 12); num!(serialize_i128, i128, 13); num!(serialize_u128, u128, 14);
    fn serialize_char(mut self, v: char) -> Result<(), Never> { self.tag(15); self.0.extend_from_slice(&(v as u32).to_le_bytes()); Ok(()) }
    fn serialize_str(mut self, v: &str) -> Result<(), Never> { self.tag(16); self.str_(v); Ok(()) }
    fn serialize_bytes(mut self, v: &[u8]) -> Result<(), Never> { self.tag(17); self.0.extend_from_slice(&(v.len() as u64).to_le_bytes()); self.0.extend_from_slice(v); Ok(()) }
    fn serialize_none(mut self) -> Result<(), Never> { self.tag(18); Ok(()) }
    fn serialize_some<T: Serialize + ?Sized>(mut self, v: &T) -> Result<(), Never> { self.tag(19); v.serialize(self) }
    fn serialize_unit(mut self) -> Result<(), Never> { self.tag(20); Ok(()) }
    fn serialize_unit_struct(mut self, n: &'static str) -> Result<(), Never> { self.tag(21); self.str_(n); Ok(()) }
    fn serialize_unit_variant(mut self, n: &'static str, _: u32, v: &'static str) -> Result<(), Never> { self.tag(22); self.str_(n); self.str_(v); Ok(()) }
    fn serialize_newtype_struct<T: Serialize + ?Sized>(mut self, n: &'static str, v: &T) -> Result<(), Never> { self.tag(23); self.str_(n); v.serialize(self) }
    fn serialize_newtype_variant<T: Serialize + ?Sized>(mut self, n: &'static str, _: u32, var: &'static str, v: &T) -> Result<(), Never> { self.tag(24); self.str_(n); self.str_(var); v.serialize(self) }
    fn serialize_seq(mut self, _: Option<usize>) -> Result<Fp<'a>, Never> { self.tag(25); Ok(self) }
    fn serialize_tuple(mut self, _: usize) -> Result<Fp<'a>, Never> { self.tag(26); Ok(self) }
    fn serialize_tuple_struct(mut self, n: &'static str, _: usize) -> Result<Fp<'a>, Never> { self.tag(27); self.str_(n); Ok(self) }
    fn serialize_tuple_variant(mut self, n: &'static str, _: u32, v: &'static str, _: usize) -> Result<Fp<'a>, Never> { self.tag(28); self.str_(n); self.str_(v); Ok(self) }
    fn serialize_map(mut self, _: Option<usize>) -> Result<Fp<'a>, Never> { self.tag(29); Ok(self) }
    fn serialize_struct(mut self, n: &'static str, _: usize) -> Result<Fp<'a>, Never> { self.tag(30); self.str_(n); Ok(self) }
    fn serialize_struct_variant(mut self, n: &'static str, _: u32, v: &'static str, _: usize) -> Result<Fp<'a>, Never> { self.tag(31); self.str_(n); self.str_(v); Ok(self) }
}
// every compound: its elements each after a mark, then an end mark
macro_rules! compound { ($tr:ident, $f:ident) => {
    impl ser::$tr for Fp<'_> { type Ok = (); type Error = Never;
        fn $f<T: Serialize + ?Sized>(&mut self, v: &T) -> Result<(), Never> { self.tag(40); v.serialize(self.re()) }
        fn end(mut self) -> Result<(), Never> { self.tag(41); Ok(()) } }
} }
compound!(SerializeSeq, serialize_element); compound!(SerializeTuple, serialize_element);
compound!(SerializeTupleStruct, serialize_field); compound!(SerializeTupleVariant, serialize_field);
impl ser::SerializeMap for Fp<'_> { type Ok = (); type Error = Never;
    fn serialize_key<T: Serialize + ?Sized>(&mut self, k: &T) -> Result<(), Never> { self.tag(42); k.serialize(self.re()) }
    fn serialize_value<T: Serialize + ?Sized>(&mut self, v: &T) -> Result<(), Never> { self.tag(43); v.serialize(self.re()) }
    fn end(mut self) -> Result<(), Never> { self.tag(41); Ok(()) } }
impl ser::SerializeStruct for Fp<'_> { type Ok = (); type Error = Never;
    fn serialize_field<T: Serialize + ?Sized>(&mut self, k: &'static str, v: &T) -> Result<(), Never> { self.tag(44); self.str_(k); v.serialize(self.re()) }
    fn skip_field(&mut self, k: &'static str) -> Result<(), Never> { self.tag(45); self.str_(k); Ok(()) }
    fn end(mut self) -> Result<(), Never> { self.tag(41); Ok(()) } }
impl ser::SerializeStructVariant for Fp<'_> { type Ok = (); type Error = Never;
    fn serialize_field<T: Serialize + ?Sized>(&mut self, k: &'static str, v: &T) -> Result<(), Never> { self.tag(44); self.str_(k); v.serialize(self.re()) }
    fn end(mut self) -> Result<(), Never> { self.tag(41); Ok(()) } }

#[cfg(test)]
mod tests {
    use super::*;
    fn fp<T: Serialize>(v: &T) -> Vec<u8> { let mut o = Vec::new(); assert!(write(v, &mut o)); o }
    #[test]
    fn tells_apart_what_json_does() {
        assert_ne!(fp(&0.0f64), fp(&-0.0f64));
        assert_ne!(fp(&1.0f64), fp(&1i64));
        assert_ne!(fp(&vec!["ab", "c"]), fp(&vec!["a", "bc"]));
        assert_ne!(fp(&(Some(1.5f64), None::<f64>)), fp(&(None::<f64>, Some(1.5f64))));
        let mut m = std::collections::BTreeMap::new(); m.insert("k", vec![1.0f64, 2.0]);
        let mut n = std::collections::BTreeMap::new(); n.insert("k", vec![1.0f64]); n.insert("j", vec![2.0]);
        assert_ne!(fp(&m), fp(&n));
        assert_eq!(fp(&m), fp(&m.clone()));
    }
}

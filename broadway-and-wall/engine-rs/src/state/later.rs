//! A BIG FIELD READ WHEN SOMETHING READS IT. Four fields are four fifths of a large town's state (`mod.rs`
//! `text_with_cuts`), and few of the screens' calls look at them. The page's own engine holds each month's state so its
//! reads can answer; it is now given the state with a mark where each of the four stands (lib.rs `state_hold_marked`), and
//! asks the page for one the first time anything here looks at it. From then on it is the plain value.
//!
//! IT CANNOT GO STALE. A mark names the hold it came with, the page keeps that state's own fields for as long as it is
//! the one held (src/iface/runtime.ts `marked`), a state is never edited on the page, and a write here reads it first.
//! The desktop's engine, which plays the months, is always given the whole text and has none of this: there `Later<T>` is
//! `T` (mod.rs). test/page-marks.mjs asks every read of an engine that holds marks and of one that holds the values.
use serde::{de::Error, Deserialize, Deserializer, Serialize, Serializer};
use std::cell::Cell;
use std::sync::OnceLock;

/// `at`: the hold and the field a value still to be read stands under; "" where it was here from the start.
#[derive(Clone, Debug, Default)]
pub struct Later<T> { value: OnceLock<T>, at: Option<Box<str>> }

thread_local! { static MARKED: Cell<bool> = const { Cell::new(false) }; }
/// `f` with the marks read as marks (`state_hold_marked`), not as values.
pub fn marked<R>(f: impl FnOnce() -> R) -> R {
    struct Off;
    impl Drop for Off { fn drop(&mut self) { MARKED.set(false); } }
    let _off = Off;
    MARKED.set(true);
    f()
}
/// What a mark's text starts with; the hold and the field's name follow.
pub const MARK: &str = "\u{1}later:";

/// Who has the fields' texts: the page (lib.rs), or a test.
pub type Ask = fn(&str) -> Option<String>;
static ASK: OnceLock<Ask> = OnceLock::new();
pub fn ask_with(f: Ask) { let _ = ASK.set(f); }

impl<T: serde::de::DeserializeOwned> Later<T> {
    #[cold]
    fn read(&self) -> &T {
        self.value.get_or_init(|| {
            let at = self.at.as_deref().unwrap_or("");
            let text = ASK.get().and_then(|f| f(at)).unwrap_or_else(|| panic!("no text for {at}"));
            super::crossing(&text).unwrap_or_else(|e| panic!("{at}: {e}"))
        })
    }
}
/// The value itself.
pub fn whole<T: serde::de::DeserializeOwned>(x: Later<T>) -> T { let _ = &*x; x.value.into_inner().unwrap() }
impl<T: serde::de::DeserializeOwned> std::ops::Deref for Later<T> {
    type Target = T;
    #[inline]
    fn deref(&self) -> &T { match self.value.get() { Some(v) => v, None => self.read() } }
}
impl<T: serde::de::DeserializeOwned> std::ops::DerefMut for Later<T> {
    #[inline]
    fn deref_mut(&mut self) -> &mut T {
        if self.value.get().is_none() { self.read(); }
        self.at = None;
        self.value.get_mut().unwrap()
    }
}
impl<T> From<T> for Later<T> { fn from(v: T) -> Later<T> { Later { value: OnceLock::from(v), at: None } } }
/// (two that nobody has written since the same hold are the same value, read or not)
impl<T: serde::de::DeserializeOwned + PartialEq> PartialEq for Later<T> {
    fn eq(&self, o: &Later<T>) -> bool { self.at.is_some() && self.at == o.at || **self == **o }
}
impl<T: serde::de::DeserializeOwned + Serialize> Serialize for Later<T> { fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> { (**self).serialize(s) } }
impl<'de, T: Deserialize<'de>> Deserialize<'de> for Later<T> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        if !MARKED.get() { return T::deserialize(d).map(|v| Later { value: OnceLock::from(v), at: None }); }
        let t = String::deserialize(d)?;
        let at = t.strip_prefix(MARK).ok_or_else(|| D::Error::custom("a big field that is not a mark"))?;
        Ok(Later { value: OnceLock::new(), at: Some(at.into()) })
    }
}

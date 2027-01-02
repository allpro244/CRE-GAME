//! What each design is made of: mats/<design>.txt, one block a finish, one line a material:
//!   Frame ece8dd .62 0            colour, roughness, metalness (0 to 1)
//!   Wall 9a4a38 .9 0 brick        the same with a grain the shader draws close up (`GRAINS`)
//!   Glass glass bronze office 5a4635   glass by name: its coating (`COATS`), what stands behind it (`BEHIND`) and the colour of
//!                                 the thin metal the wall shader draws on it from afar
//!   Glass glass low_iron office 899290 unit   a unitized curtain wall with a narrow sealed joint and floor-to-ceiling glass
//!   Glass wall harbor 3a4148      the city's own glass: a wall family of facades.gd (its coating goes by the building's height)
//! A colour is written as it looks on a screen (sRGB). Start a block with `finish srgb` to keep the paint's tones in the
//! Compatibility renderer as well. Plain `finish` preserves the older designs' darker paints there.
//! Rooftops use mats/roof.txt; their names arrive as
//! "r<palette>:Name".
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

/// What mason.gdshader draws on a painted face, by number: nothing; brick courses; cut stone blocks; boards; leaves;
/// gravel; `lamp`, which shines after dark; and `paint`, drawn like `plain`, for what is as matt as stone and is none.
pub const GRAINS: [&str; 8] = ["plain", "brick", "block", "board", "leaf", "gravel", "lamp", "paint"];
/// A matt color without a grain is `paint` when its name begins so. The photographic look gives stone the colors it has in
/// daylight (wall_look.gdshaderinc `wall_paint`); an awning, a door or a tennis court keeps its own.
const PAINTED: [&str; 13] = ["Awn", "Can", "Cloth", "Goods", "Door", "Paint", "Accent", "Court", "Track", "Play", "Hive", "Sign", "Pot"];
/// Every (roughness, metalness, grain) in use, at most `MOST_KINDS`: the shader's table. A painted corner carries its row
/// number in its colour's alpha. Roughness goes by twentieths and metalness by tenths, finer than anyone sees.
pub const MOST_KINDS: usize = 128;
/// The row fits in seven bits. The high bit tells mason.gdshader to encode the paint for Compatibility.
const SRGB: u8 = 128;
static KINDS: Mutex<Vec<[f32; 3]>> = Mutex::new(vec![]);
fn kind(rough: f64, metal: f64, grain: usize) -> u8 {
    let k = [(rough * 20.0).round() as f32 / 20.0, (metal * 10.0).round() as f32 / 10.0, grain as f32];
    let mut t = KINDS.lock().unwrap();
    (match t.iter().position(|x| *x == k) { Some(i) => i, None => { t.push(k); t.len() - 1 } }) as u8
}
/// The rows, for the shader. Reads every material first, so the table is whole.
pub fn kinds() -> Vec<[f32; 3]> {
    roof();
    for d in crate::DESIGNS { of(d.key); }
    KINDS.lock().unwrap().clone()
}

/// The coatings glass can have, by number: facades.gd GLAZING in its order (tests/designs.rs holds the two together).
pub const COATS: [&str; 12] = ["low_iron", "silver", "blue", "bronze", "smoke", "green", "champagne", "graphite", "emerald", "pewter", "black", "seafoam"];
/// What stands behind a sheet of glass, by number: rooms to live in, offices, nothing (the opaque glass over a floor), a shop,
/// a lobby. The last two are laid out in metres (`halls`).
pub const BEHIND: [&str; 5] = ["home", "office", "panel", "shop", "lobby"];
/// The wall shader's flags on a corner of glass: it looks onto a street, and with 1 it is glass by name.
pub const STREET: u8 = 32;
pub const NAMED: u8 = 33;
/// Bit 1 is free on named glass. The glass stays in the same surface as every other coating.
pub const UNIT: u8 = 2;

#[derive(Clone, Debug, PartialEq)]
pub enum Mat {
    /// screen colour, and its row of `kinds` with the optional SRGB flag
    Paint([u8; 3], u8),
    /// a wall family of facades.gd, and what its corners carry: a tint as a screen colour and `STREET`; or for glass by name
    /// its coating with what stands behind it (times 16), its metal's colour in two bytes (5, 6 and 5 bits) and `NAMED`
    Wall(String, [u8; 4]),
}
pub type Table = HashMap<String, Mat>;

pub fn hex(s: &str) -> Option<[u8; 3]> {
    if s.len() != 6 { return None }
    let b = |i: usize| u8::from_str_radix(&s[i..i + 2], 16).ok();
    Some([b(0)?, b(2)?, b(4)?])
}
/// The finishes of one file, in order.
pub fn parse(text: &str) -> Result<Vec<Table>, String> {
    let mut out: Vec<Table> = vec![];
    let mut encoding = 0;
    for (no, line) in text.lines().enumerate() {
        let line = line.trim();
        if line.starts_with("finish") {
            encoding = if line == "finish srgb" { SRGB } else { 0 };
            out.push(Table::new());
            continue
        }
        if line.is_empty() || line.starts_with('#') { continue }
        let w: Vec<&str> = line.split_whitespace().collect();
        let bad = || format!("line {}: {line}", no + 1);
        let m = if w.get(1) == Some(&"wall") {
            let c = hex(w.get(3).unwrap_or(&"3a4148")).ok_or_else(bad)?;
            Mat::Wall(w.get(2).ok_or_else(bad)?.to_string(), [c[0], c[1], c[2], STREET])
        } else if w.get(1) == Some(&"glass") {
            let at = |list: &[&str], i: usize| w.get(i).and_then(|x| list.iter().position(|c| c == x)).ok_or_else(bad);
            let c = hex(w.get(4).unwrap_or(&"6a6e70")).ok_or_else(bad)?;
            let metal = ((c[0] as u16) >> 3) << 11 | ((c[1] as u16) >> 2) << 5 | (c[2] as u16) >> 3;
            let back = at(&BEHIND, 3)?;
            let flags = match w.get(5) {
                None => NAMED,
                Some(&"unit") if back < 3 => NAMED | UNIT,
                _ => return Err(bad()),
            };
            Mat::Wall("harbor".into(), [(at(&COATS, 2)? + 16 * back) as u8, (metal >> 8) as u8, metal as u8, flags])
        } else {
            let f = |i: usize| w.get(i).and_then(|x| x.parse::<f64>().ok()).ok_or_else(bad);
            let (rough, metal) = (f(2)?.clamp(0.0, 1.0), f(3)?.clamp(0.0, 1.0));
            let named = |g: &str| GRAINS.iter().position(|x| *x == g);
            let painted = rough > 0.72 && metal < 0.05 && PAINTED.iter().any(|p| w[0].starts_with(p));
            let grain = named(w.get(4).copied().unwrap_or(if painted { "paint" } else { "plain" })).ok_or_else(bad)?;
            Mat::Paint(hex(w.get(1).ok_or_else(bad)?).ok_or_else(bad)?, kind(rough, metal, grain) | encoding)
        };
        out.last_mut().ok_or("a material before the first `finish`")?.insert(w[0].to_string(), m);
    }
    Ok(out)
}

/// The rooftops' materials: the first table names them all (the special roofs' and the ordinary ones'), each later one is a
/// palette that changes some.
pub fn roof() -> &'static Vec<Table> {
    static T: OnceLock<Vec<Table>> = OnceLock::new();
    T.get_or_init(|| {
        let mut t = parse(include_str!("../mats/roof.txt")).expect("mats/roof.txt");
        for (k, v) in parse(include_str!("../mats/roofplain.txt")).expect("mats/roofplain.txt").remove(0) { t[0].entry(k).or_insert(v); }
        t
    })
}
/// The finishes of a design (`crate::DESIGNS` names its file).
pub fn of(key: &str) -> Option<&'static Vec<Table>> {
    static T: OnceLock<HashMap<&'static str, Vec<Table>>> = OnceLock::new();
    T.get_or_init(|| crate::DESIGNS.iter().map(|d| (d.key, parse(d.mats).unwrap_or_else(|e| panic!("mats/{}.txt {e}", d.key)))).collect()).get(key)
}
/// The glass of a design with a shop (false) or a lobby (true) behind it: its sheets are measured in metres (mesh.rs room).
pub fn halls(key: &str) -> Vec<(String, bool)> {
    let behind = |m: &Mat| match m { Mat::Wall(_, c) if c[3] & NAMED == NAMED => c[0] >> 4, _ => 0 };
    of(key).map_or(vec![], |f| f[0].iter().filter(|m| behind(m.1) >= 3).map(|m| (m.0.clone(), behind(m.1) == 4)).collect())
}
/// The material a face named `name` wears in this finish, counted from 1: one that a later finish leaves out is the first's.
pub fn find(key: &str, finish: usize, name: &str) -> Option<&'static Mat> {
    if let Some((p, n)) = name.strip_prefix('r').and_then(|r| r.split_once(':')) {
        let t = roof();
        if let Ok(p) = p.parse::<usize>() { return t.get(p).and_then(|t| t.get(n)).or_else(|| t[0].get(n)) }
    }
    let f = of(key)?;
    f.get(finish.clamp(1, f.len()) - 1)?.get(name).or_else(|| f[0].get(name))
}

#[test]
fn unitized_glass_shares_the_surface_and_preserves_the_coating() {
    let t = parse("finish\nOld glass bronze office 5a4635\nNew glass bronze office 5a4635 unit").unwrap();
    let Mat::Wall(family, mut paint) = t[0]["Old"].clone() else { panic!() };
    assert_eq!(paint, [19, 90, 38, 33]);
    paint[3] |= UNIT;
    assert_eq!(t[0]["New"], Mat::Wall(family, paint));
    assert!(parse("finish\nShop glass bronze shop 5a4635 unit").is_err());
}

#[test]
fn paint_encoding_shares_the_kind_and_applies_to_one_finish() {
    let t = parse("finish srgb\nMetal 3b4148 0.5 0.4\nfinish\nMetal 3b4148 0.5 0.4").unwrap();
    let Mat::Paint(rgb, row) = t[1]["Metal"] else { panic!() };
    assert!(row < SRGB);
    assert_eq!(t[0]["Metal"], Mat::Paint(rgb, row | SRGB));
}

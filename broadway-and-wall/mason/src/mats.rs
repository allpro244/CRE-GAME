//! What each design is made of: mats/<design>.txt, one block a finish, one line a material:
//!   Frame ece8dd .62 0            colour, roughness, metalness (0 to 1)
//!   Wall 9a4a38 .9 0 brick        the same with a grain the shader draws close up (`GRAINS`)
//!   Glass wall harbor 3a4148      the city's own glass: a wall family of facades.gd and a tint
//! A colour is written as it looks on a screen (sRGB). Rooftops use mats/roof.txt; their names arrive as
//! "r<palette>:Name".
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

/// What mason.gdshader draws on a painted face, by number: nothing; brick courses; cut stone blocks; boards; leaves;
/// gravel; and `lamp`, which shines after dark.
pub const GRAINS: [&str; 7] = ["plain", "brick", "block", "board", "leaf", "gravel", "lamp"];
/// Every (roughness, metalness, grain) in use, at most `MOST_KINDS`: the shader's table. A painted corner carries its row
/// number in its colour's alpha. Roughness goes by twentieths and metalness by tenths, finer than anyone sees.
pub const MOST_KINDS: usize = 128;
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

#[derive(Clone, Debug, PartialEq)]
pub enum Mat {
    /// screen colour, and its row of `kinds`
    Paint([u8; 3], u8),
    /// a wall family of facades.gd, and its tint as a screen colour
    Wall(String, [u8; 3]),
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
    for (no, line) in text.lines().enumerate() {
        let line = line.trim();
        if line.starts_with("finish") { out.push(Table::new()); continue }
        if line.is_empty() || line.starts_with('#') { continue }
        let w: Vec<&str> = line.split_whitespace().collect();
        let bad = || format!("line {}: {line}", no + 1);
        let m = if w.get(1) == Some(&"wall") {
            Mat::Wall(w.get(2).ok_or_else(bad)?.to_string(), hex(w.get(3).unwrap_or(&"3a4148")).ok_or_else(bad)?)
        } else {
            let f = |i: usize| w.get(i).and_then(|x| x.parse::<f64>().ok()).ok_or_else(bad);
            let grain = match w.get(4) { None => 0, Some(g) => GRAINS.iter().position(|x| x == g).ok_or_else(bad)? };
            Mat::Paint(hex(w.get(1).ok_or_else(bad)?).ok_or_else(bad)?, kind(f(2)?.clamp(0.0, 1.0), f(3)?.clamp(0.0, 1.0), grain))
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
/// The material a face named `name` wears in this finish, counted from 1: one that a later finish leaves out is the first's.
pub fn find(key: &str, finish: usize, name: &str) -> Option<&'static Mat> {
    if let Some((p, n)) = name.strip_prefix('r').and_then(|r| r.split_once(':')) {
        let t = roof();
        if let Ok(p) = p.parse::<usize>() { return t.get(p).and_then(|t| t.get(n)).or_else(|| t[0].get(n)) }
    }
    let f = of(key)?;
    f.get(finish.clamp(1, f.len()) - 1)?.get(name).or_else(|| f[0].get(name))
}

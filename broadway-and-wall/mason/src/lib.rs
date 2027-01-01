//! WHOLE BUILDINGS FROM RULES. One call builds a building: its body for a lot of any size and any number of floors, in
//! one of three shapes, with one of three street levels, one of three sets of materials, and a rooftop. See README.md.
pub mod crest;
pub mod curtain;
pub mod fit;
pub mod kit;
pub mod mats;
pub mod mesh;
pub mod out;
pub mod pyrand;
pub mod roofs;
pub mod stack;
pub mod wing;
pub mod d;
pub use d::DESIGNS;
use mesh::Mesh;
use out::{Out, Place};
pub use stack::Step;

/// The lot a design is given: width (street side, x), depth (y), floors, and the player's picks (1 to 3). As one
/// step of a player's own building (stack.rs): `under`, another stands on it; `raised`, it stands on another.
#[derive(Clone, Copy, Debug)]
pub struct Lot { pub w: f64, pub d: f64, pub floors: u32, pub shape: u8, pub ground: u8, pub under: bool, pub raised: bool }
impl Default for Lot { fn default() -> Lot { Lot { w: 20.0, d: 20.0, floors: 1, shape: 1, ground: 1, under: false, raised: false } } }
impl Lot { pub fn step(&self) -> bool { self.under || self.raised } }
/// A flat piece of roof the design leaves free for a rooftop.
#[derive(Clone, Copy, Debug)]
pub struct Tray { pub x0: f64, pub y0: f64, pub x1: f64, pub y1: f64, pub z: f64 }
impl Tray { pub fn area(&self) -> f64 { (self.x1 - self.x0) * (self.y1 - self.y0) } }
/// What a design says about the building it drew: its floor area (m2) and its free roofs, the main one first.
#[derive(Default, Clone, Debug)]
pub struct Info {
    pub area: f64, pub trays: Vec<Tray>,
    /// how high the top of its own paving lies: the city sinks it until that is level with the pavement round it
    pub pave: f64,
    /// the doors people use from the street, the main one first: the middle of the threshold
    pub doors: Vec<mesh::V2>,
    pub boards: Vec<Board>,
    /// the roof over its top floor, where the design finishes its roofs itself and has no tray to say so
    pub eaves: f64,
    pub foot: Foot,
}
/// The floors a design's street level takes up, base and all, how high they reach, and how high each floor over them is.
#[derive(Clone, Copy, Debug, Default)]
pub struct Foot { pub floors: u32, pub z: f64, pub each: f64 }
impl Foot { pub fn z(&self, floors: u32) -> f64 { self.z + (floors as f64 - self.floors as f64) * self.each } }
/// A blank board over a shop, where the game writes the tenant's name: the middle of its face, the way it looks (radians
/// from east, counter-clockwise), its width and height.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Board { pub x: f64, pub y: f64, pub z: f64, pub face: f64, pub w: f64, pub h: f64 }
pub struct Design { pub key: &'static str, pub mats: &'static str, pub build: fn(&mut Mesh, Lot) -> Info, pub step: Plain }
/// The design as one step of a player's own building (stack.rs): its plainest shape, the street level under which its walls
/// go down to the lot's edge, and the fewest floors it can have: a first step with fewer is a taller one cut off. `edge`: how
/// a step ends that another stands on, in place of the design's own crown: the most floors that crown has (0: every step ends
/// as the design does), and what a plain parapet and its coping are made of.
#[derive(Clone, Copy)]
pub struct Plain { pub shape: u8, pub street: u8, pub least: u32, pub edge: (u32, &'static str, &'static str) }

pub fn design(key: &str) -> Option<&'static Design> { DESIGNS.iter().find(|d| d.key == key) }

/// A whole building to draw. `roof` is a recipe of roofs.rs, or "" for none. `yards`: what it leaves free of its plot,
/// outlines in the town's metres. `steps`: the player's own, from the ground up; none for the design's shape. `wings`: the legs
/// of an odd lot that are built on too (wing.rs).
#[derive(Clone, Debug)]
pub struct Spec { pub key: String, pub lot: Lot, pub steps: Vec<Step>, pub finish: u8, pub roof: String, pub at: Place, pub yards: Vec<Vec<mesh::V2>>, pub wings: Vec<fit::Wing> }
impl Default for Spec {
    fn default() -> Spec { Spec { key: String::new(), lot: Lot::default(), steps: vec![], finish: 1, roof: String::new(), at: Place::default(), yards: vec![], wings: vec![] } }
}
impl Spec {
    /// It at one level of detail, with this rooftop.
    pub fn made(&self, roof: &str, level: u8) -> Option<(Mesh, Info)> {
        if self.steps.len() < 2 { building(&self.key, self.lot, roof, level) } else { stack::stepped(&self.key, self.lot, &self.steps, roof, level) }
    }
}

/// The body and the rooftop of one building at one level of detail (0 near, 1 middle, 2 far).
pub fn building(key: &str, lot: Lot, roof: &str, level: u8) -> Option<(Mesh, Info)> {
    if key == "roof" { return Some((roofs::layout(lot.w, lot.d, roof, level), Info::default())) } // a rooftop alone
    let d = design(key)?;
    let mut m = Mesh::of(key, level, lot.w, lot.d);
    let info = (d.build)(&mut m, lot);
    dress(&mut m, &info, roof);
    Some((m, info))
}
/// The rooftop on the free roofs of a building: the main one takes the whole layout; a terrace gets planting to match.
fn dress(m: &mut Mesh, info: &Info, roof: &str) {
    if roof.is_empty() { return }
    for (i, t) in info.trays.iter().enumerate() {
        let r = roofs::layout(t.x1 - t.x0, t.y1 - t.y0, if i == 0 { roof } else { "terrace" }, m.l);
        m.join(&r, (t.x0 + t.x1) / 2.0, (t.y0 + t.y1) / 2.0, t.z, 0.0);
    }
}
/// Any number of buildings, drawn into one set of surfaces.
pub fn draw(specs: &[Spec], level: u8) -> Out {
    let mut o = Out::default();
    for s in specs {
        let whole = s.at.upto == f64::INFINITY;
        let Some((m, info)) = s.made(&s.roof, level) else { o.missing.push(s.key.clone()); continue };
        if s.wings.is_empty() { o.put(&m, &s.key, s.finish as usize, s.at) } else { o.put(&s.whole(m, level), &s.key, s.finish as usize, Place { x: 0.0, y: 0.0, rot: 0.0, quad: None, ..s.at }) }
        if !whole { continue }
        let number = s.roof.split(':').nth(1).and_then(|n| n.parse::<u64>().ok()).unwrap_or(0);
        for (i, y) in s.yards.iter().enumerate() {
            let c = y.iter().fold([0.0; 2], |a, p| [a[0] + p[0] / y.len() as f64, a[1] + p[1] / y.len() as f64]);
            let own: Vec<mesh::V2> = y.iter().map(|p| [p[0] - c[0], p[1] - c[1]]).collect();
            o.put(&roofs::yard(&own, number + i as u64, level), &s.key, s.finish as usize, Place { x: c[0], y: c[1], z: s.at.z + info.pave - 0.005, tone: s.at.tone, ..Place::default() });
        }
    }
    o
}

//! WHOLE BUILDINGS FROM RULES. One call builds a building: its body for a lot of any size and any number of floors, in
//! one of three shapes, with one of three street levels, one of three sets of materials, and a rooftop. See README.md.
pub mod crest;
pub mod fit;
pub mod mats;
pub mod mesh;
pub mod out;
pub mod pyrand;
pub mod roofs;
pub mod d;
pub use d::DESIGNS;
use mesh::Mesh;
use out::{Out, Place};

/// The lot a design is given: width (street side, x), depth (y), floors, and the player's picks (1 to 3).
#[derive(Clone, Copy, Debug)]
pub struct Lot { pub w: f64, pub d: f64, pub floors: u32, pub shape: u8, pub ground: u8 }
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
}
/// A blank board over a shop, where the game writes the tenant's name: the middle of its face, the way it looks (radians
/// from east, counter-clockwise), its width and height.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Board { pub x: f64, pub y: f64, pub z: f64, pub face: f64, pub w: f64, pub h: f64 }
pub struct Design { pub key: &'static str, pub mats: &'static str, pub build: fn(&mut Mesh, Lot) -> Info }

pub fn design(key: &str) -> Option<&'static Design> { DESIGNS.iter().find(|d| d.key == key) }

/// A whole building to draw. `roof` is a recipe of roofs.rs, or "" for none. `parts`: how many buildings of the design stand
/// on it, across and deep (`group`), all in its shape or, `mixed`, each in the next one. `yards`: what they leave free of
/// their plot, outlines in the town's metres.
#[derive(Clone, Debug)]
pub struct Spec { pub key: String, pub lot: Lot, pub finish: u8, pub roof: String, pub at: Place, pub parts: [usize; 2], pub mixed: bool, pub yards: Vec<Vec<mesh::V2>> }
impl Default for Spec {
    fn default() -> Spec { Spec { key: String::new(), lot: Lot { w: 20.0, d: 20.0, floors: 1, shape: 1, ground: 1 }, finish: 1, roof: String::new(), at: Place::default(), parts: [1, 1], mixed: false, yards: vec![] } }
}

/// The body and the rooftop of one building at one level of detail (0 near, 1 middle, 2 far).
pub fn building(key: &str, lot: Lot, roof: &str, level: u8) -> Option<(Mesh, Info)> {
    if key == "roof" { return Some((roofs::layout(lot.w, lot.d, roof, level), Info::default())) } // a rooftop alone
    let d = design(key)?;
    let mut m = Mesh::new(level);
    let info = (d.build)(&mut m, lot);
    if !roof.is_empty() {
        for (i, t) in info.trays.iter().enumerate() {
            // the main roof takes the whole layout; a terrace gets planting to match
            let r = roofs::layout(t.x1 - t.x0, t.y1 - t.y0, if i == 0 { roof } else { "terrace" }, level);
            m.join(&r, (t.x0 + t.x1) / 2.0, (t.y0 + t.y1) / 2.0, t.z, 0.0);
        }
    }
    Some((m, info))
}
/// The way between two buildings of a group, planted (roofs/yard.rs).
pub const WAY: f64 = 6.5;

/// How many buildings of a design that is at most `most` metres long stand on a plot w by d, across and deep.
pub fn parts(w: f64, d: f64, most: f64) -> [usize; 2] {
    [w, d].map(|l| (1..5).find(|n| (l - WAY * (n - 1) as f64) / *n as f64 <= most).unwrap_or(5))
}
/// Where the buildings of a group stand: [middle x, middle y, width, depth], the one at the front left first. No two are
/// quite as wide or deep, and a design draws its small chances from that, so none is a copy of the next.
pub fn cells(lot: Lot, parts: [usize; 2]) -> Vec<[f64; 4]> {
    let line = |l: f64, n: usize| {
        let one = (l - WAY * (n - 1) as f64) / n as f64;
        let uneven = |i: usize| if n < 2 { 0.0 } else if n % 2 == 1 && i == n / 2 { -0.7 * (n - 1) as f64 } else if n % 2 == 1 || i % 2 == 0 { 0.7 } else { -0.7 };
        let mut at = -l / 2.0;
        (0..n).map(|i| { let w = one + uneven(i); let mid = at + w / 2.0; at += w + WAY; (mid, w) }).collect::<Vec<_>>()
    };
    let (x, y) = (line(lot.w, parts[0].max(1)), line(lot.d, parts[1].max(1)));
    y.iter().flat_map(|b| x.iter().map(move |a| [a.0, b.0, a.1, b.1])).collect()
}
/// The buildings that stand on a plot: the middle of each, and what it is built to.
pub fn each(s: &Spec) -> Vec<([f64; 2], Lot)> {
    cells(s.lot, s.parts).iter().enumerate().map(|(i, c)| ([c[0], c[1]], Lot { w: c[2], d: c[3], shape: if s.mixed { 1 + (s.lot.shape - 1 + i as u8) % 3 } else { s.lot.shape }, ..s.lot })).collect()
}
/// A lot too long for one building of its design has several, with ways between them (`planted`, or left bare while they are
/// going up). As `building` otherwise.
pub fn group(s: &Spec, level: u8, planted: bool) -> Option<(Mesh, Info)> {
    let (key, lot, roof, parts) = (s.key.as_str(), s.lot, s.roof.as_str(), s.parts);
    if parts[0].max(1) * parts[1].max(1) == 1 || key == "roof" { return building(key, lot, roof, level) }
    let cells = cells(lot, parts);
    let (mut m, mut all) = (Mesh::new(level), Info::default());
    let (kind, number) = { let mut r = roof.split(':'); (r.next().unwrap_or(""), r.next().and_then(|n| n.parse::<u64>().ok()).unwrap_or(0)) };
    for (i, ([x, y], one)) in each(s).into_iter().enumerate() {
        // one roof of the kind that was asked for; the others go with it
        let own = match i { 0 => roof.to_string(), _ if roofs::PLANS.iter().any(|p| p.0 == kind) => format!("garden:{}", number + 7919 * i as u64), _ if roof.is_empty() => String::new(), _ => format!("{kind}:{}", number + 7919 * i as u64) };
        let (b, info) = building(key, one, &own, level)?;
        m.join(&b, x, y, 0.0, 0.0);
        all.area += info.area;
        all.pave = all.pave.max(info.pave);
        all.eaves = all.eaves.max(info.eaves);
        all.trays.extend(info.trays.iter().map(|t| Tray { x0: t.x0 + x, x1: t.x1 + x, y0: t.y0 + y, y1: t.y1 + y, z: t.z }));
        all.doors.extend(info.doors.iter().map(|p| [p[0] + x, p[1] + y]));
        all.boards.extend(info.boards.iter().map(|b| Board { x: b.x + x, y: b.y + y, ..*b }));
    }
    if !planted { return Some((m, all)) }
    let mut way = |x0: f64, y0: f64, x1: f64, y1: f64, k: u64| {
        let (hw, hd) = ((x1 - x0) / 2.0, (y1 - y0) / 2.0);
        let mut p = mesh::rect(-hw, -hd, hw, hd);
        if k < 10 { p.rotate_left(1) } // (the buildings stand east and west of it)
        m.join(&roofs::yard(&p, true, number + k, level), x0 + hw, y0 + hd, all.pave - 0.005, 0.0)
    };
    let (nx, ny) = (parts[0].max(1), parts[1].max(1));
    for i in 1..nx { let (a, b) = (cells[i - 1], cells[i]); way(a[0] + a[2] / 2.0, -lot.d / 2.0, b[0] - b[2] / 2.0, lot.d / 2.0, i as u64) }
    for j in 1..ny { for i in 0..nx { let (a, b) = (cells[(j - 1) * nx + i], cells[j * nx + i]); way(a[0] - a[2] / 2.0, a[1] + a[3] / 2.0, a[0] + a[2] / 2.0, b[1] - b[3] / 2.0, (10 * j + i) as u64) } }
    Some((m, all))
}
/// Any number of buildings, drawn into one set of surfaces.
pub fn draw(specs: &[Spec], level: u8) -> Out {
    let mut o = Out::default();
    for s in specs {
        let whole = s.at.upto == f64::INFINITY;
        let Some((m, info)) = group(s, level, whole) else { o.missing.push(s.key.clone()); continue };
        o.put(&m, &s.key, s.finish as usize, s.at);
        if !whole { continue }
        let number = s.roof.split(':').nth(1).and_then(|n| n.parse::<u64>().ok()).unwrap_or(0);
        for (i, y) in s.yards.iter().enumerate() {
            let c = y.iter().fold([0.0; 2], |a, p| [a[0] + p[0] / y.len() as f64, a[1] + p[1] / y.len() as f64]);
            let own: Vec<mesh::V2> = y.iter().map(|p| [p[0] - c[0], p[1] - c[1]]).collect();
            o.put(&roofs::yard(&own, false, number + i as u64, level), &s.key, s.finish as usize, Place { x: c[0], y: c[1], z: s.at.z + info.pave - 0.005, tone: s.at.tone, ..Place::default() });
        }
    }
    o
}

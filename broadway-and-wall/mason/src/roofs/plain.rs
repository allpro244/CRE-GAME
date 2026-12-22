//! ORDINARY ROOFS: what three quarters of a real American city has. Five recipes, each with a number that draws the
//! roofing, what stands on it, where, how many and in which colours:
//!   old     before about 1945: tar and silver coat, water tank, brick stair house, skylights, chimneys, coops, washing
//!   mid     1945 to 1980: gravel with paths, a plant house, cooling towers, ducts, rows of fans, a mast, a window rig
//!   late    after 1980: pale membrane, packaged units in rows, screens, chillers, a dish, sedum, a staff terrace
//!   works   shops and works: rows of saw, ridge, vault, dome or box monitors, seamed metal, long ducts
//!   home    houses and small flats: hatch, skylight, chimney pots, one roof in three with a deck
//! How it is done: the tray is cut into sections (a party wall, an expansion joint or a step between them), each with
//! its own roofing; things are put near an anchor, lined up with what stands already (`put`), the big ones first.
//! Every random number is drawn at every level of detail, so the three levels agree; small tones come from a hash of
//! the place (`h`). Names of materials are in mats/roofplain.txt.
use super::*;

/// How a roofing lies: rolls of this width, loose gravel, slabs, or seamed metal.
#[derive(Clone, Copy, PartialEq)]
enum Lay { Roll(f64), Grit, Slabs, Seam }
/// A roofing: how it lies, its three sheet tones, all of it mixed for the middle level and for afar (with
/// the shade of the small things that are left out there: less on a plain roof, more on a busy old one), seams, two patches, stains,
/// the band along the parapet.
struct Skin { lay: Lay, t: [&'static str; 3], m: &'static str, f: [&'static str; 2], s: &'static str, p: &'static str, q: &'static str, w: &'static str, e: &'static str }
macro_rules! skin { ($n:literal, $l:expr) => { Skin { lay: $l, t: [concat!($n, "0"), concat!($n, "1"), concat!($n, "2")], m: concat!($n, "M"), f: [concat!($n, "F"), concat!($n, "D")], s: concat!($n, "S"), p: concat!($n, "P"), q: concat!($n, "Q"), w: concat!($n, "W"), e: concat!($n, "E") } } }
static SKINS: [Skin; 15] = [
    skin!("Tar", Lay::Roll(1.0)), skin!("Sil", Lay::Roll(1.0)), skin!("Bro", Lay::Grit), skin!("Pal", Lay::Grit), skin!("Sla", Lay::Grit),
    skin!("Whi", Lay::Roll(2.6)), skin!("Coo", Lay::Roll(2.0)), skin!("Tan", Lay::Roll(2.6)), skin!("Red", Lay::Roll(1.0)), skin!("Gre", Lay::Roll(1.0)),
    skin!("Rub", Lay::Roll(3.4)), skin!("Pav", Lay::Slabs), skin!("Zin", Lay::Seam), skin!("Cop", Lay::Seam), skin!("Bar", Lay::Seam),
];
/// the standing seams of a metal roof of this paint
fn seam(back: &str) -> &'static str { match back { "Cop0" => "Cop1", "Bar0" => "Bar1", "TarE" => "SilP", "Sil0" => "SilS", _ => "ZinS" } }
const TAR: usize = 0; const SIL: usize = 1; const BRO: usize = 2; const PAL: usize = 3; const SLA: usize = 4; const WHI: usize = 5; const COO: usize = 6;
const TAN: usize = 7; const RED: usize = 8; const GRE: usize = 9; const RUB: usize = 10; const PAV: usize = 11;
/// machines: near paint, far paint with a fan mixed in, and with half of it fans (tmp mixes: see mats)
const UNIT: [[&str; 3]; 4] = [["UnitA", "UnitAF", "UnitAG"], ["UnitB", "UnitBF", "UnitBG"], ["UnitC", "UnitCF", "UnitCG"], ["UnitD", "UnitDF", "UnitDG"]];
/// louvred screens: blade, gap, and the two mixed for the lower levels
const LOUV: [[&str; 3]; 3] = [["Louv0", "LouvG", "LouvM"], ["Lout0", "LoutG", "LoutM"], ["Louw0", "LouwG", "LouwM"]];
/// skylight glass: bar, three tones of pane, the mix
const GLASS: [[&str; 5]; 5] = [["GlaBar", "GlaA0", "GlaA1", "GlaA2", "GlaAM"], ["GlaBarW", "GlaB0", "GlaB1", "GlaB2", "GlaBM"], ["GlaBarW", "GlaC0", "GlaC1", "GlaC2", "GlaCM"], ["GlaBar", "Glo0", "Glo1", "Glo2", "GloM"], ["GlaBarG", "GlaA0", "GlaA1", "GlaA2", "GlaAM"]];

const PARASOL: [(&str, &str); 8] = [("Cloth2", "Cloth0"), ("Cloth1", "Cloth1"), ("Cloth3", "Cloth3"), ("Cloth4", "Cloth4"), ("Cloth0", "Cloth0"), ("Cloth0", "Cloth0"), ("Cloth2", "Cloth2"), ("Cloth1", "Cloth0")];

#[derive(Clone, Copy)]
struct Sec { q: Box4, z: f64, skin: usize }
/// The roof being laid: the section at hand, what stands on it, and the paints this roof was given.
struct P<'a> {
    r: &'a mut R, sec: Box4, z: f64, skin: usize, used: Vec<Box4>, rowx: bool, busy: bool,
    wall: &'static str, cop: &'static str, steel: &'static str, unit: usize, glass: usize, louv: usize, tank: &'static str,
    /// how many chimneys, walks, tide marks, patches and drifts the far level has drawn so far
    seen: [usize; 5],
}
fn area(q: Box4) -> f64 { (q[2] - q[0]) * (q[3] - q[1]) }
fn inset(q: Box4, k: f64) -> Box4 { [q[0] + k, q[1] + k, q[2] - k, q[3] - k] }
fn mid(q: Box4) -> V2 { [(q[0] + q[2]) / 2.0, (q[1] + q[3]) / 2.0] }
/// A place in a box seen from one of its sides (0 south, 1 east, 2 north, 3 west): u to the right along that front, v in.
fn loc(q: Box4, side: u8, u: f64, v: f64, z: f64) -> V3 {
    match side { 0 => [q[0] + u, q[1] + v, z], 1 => [q[2] - v, q[1] + u, z], 2 => [q[2] - u, q[3] - v, z], _ => [q[0] + v, q[3] - u, z] }
}
fn dims(q: Box4, side: u8) -> V2 { let (w, d) = (q[2] - q[0], q[3] - q[1]); if side % 2 == 0 { [w, d] } else { [d, w] } }

impl R {
    pub(super) fn plain(&mut self, kind: &str) {
        let full = [self.x0, self.y0, self.x1, self.y1];
        let a = self.w * self.d;
        // the two names the city already gives out
        let kind = match kind { "plant" => ["mid", "late"][self.rnd.below(2)], "lights" => "works", k => k };
        let kind = if kind == "works" && self.s < 9.0 { "home" } else { kind };
        let mut p = P { r: self, sec: full, z: Z, skin: 0, used: vec![], rowx: true, busy: matches!(kind, "old" | "home"), wall: "BrickRed", cop: "Stone", steel: "Steel", unit: 0, glass: 0, louv: 0, tank: "TankA", seen: [0; 5] };
        p.paints(kind);
        for (i, s) in p.sections(kind, full, a).into_iter().enumerate() {
            p.sec = s.q; p.z = Z + s.z; p.skin = s.skin; p.used.clear();
            let (w, d) = (s.q[2] - s.q[0], s.q[3] - s.q[1]);
            p.rowx = if w > d * 1.35 { true } else if d > w * 1.35 { false } else { p.odd(0.5) };
            p.surface();
            match kind { "old" => p.old(i == 0), "mid" => p.mid(i == 0), "late" => p.late(i == 0), "works" => p.works(i == 0), _ => p.home(i == 0) }
            p.marks();
        }
    }
}

impl P<'_> {
    // ------------------------------------------------------------------ chance
    fn odd(&mut self, p: f64) -> bool { self.r.rnd.random() < p }
    fn uni(&mut self, a: f64, b: f64) -> f64 { self.r.rnd.uniform(a, b) }
    fn one<T: Copy>(&mut self, s: &[T]) -> T { s[self.r.rnd.below(s.len())] }
    /// 0 to 1 from a place on the roof: the same at every level, whatever was drawn before
    fn h(&self, x: f64, y: f64, k: u64) -> f64 {
        let mut a = ((x * 64.0).round() as i64 as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ ((y * 64.0).round() as i64 as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F) ^ (self.r.seed + k * 7919).wrapping_mul(0x1656_67B1_9E37_79F9);
        a = (a ^ (a >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        a = (a ^ (a >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        ((a ^ (a >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    /// Far off only the first few of a kind of small thing are drawn, more of them on a large roof.
    fn few(&mut self, k: usize, most: usize) -> bool {
        if self.r.m.mid() { return true }
        self.seen[k] += 1;
        self.seen[k] <= most + (self.r.w * self.r.d / 700.0) as usize
    }
    fn paints(&mut self, kind: &str) {
        self.wall = match kind {
            "old" | "home" => self.one(&["BrickRed", "BrickRed", "BrickBrown", "BrickBuff", "BrickPaint", "Render"]),
            "mid" => self.one(&["BrickBuff", "BrickBuff", "Block8", "BrickBrown", "Clad", "RenderG", "BrickRed"]),
            "late" => self.one(&["Clad", "CladW", "RenderG", "Render", "CladD", "Block8"]),
            _ => self.one(&["Block8", "BrickRed", "Clad", "BrickBuff", "CladD"]),
        };
        self.cop = match kind { "old" | "home" => self.one(&["Clay", "Stone", "Stone", "LeadD"]), "mid" => self.one(&["Stone", "Lead", "LeadD"]), _ => self.one(&["Lead", "LeadD", "Lead"]) };
        self.steel = self.one(&["Steel", "Steel", "SteelR", "Steel"]);
        self.unit = self.r.rnd.below(4);
        self.glass = match kind { "old" | "home" => self.one(&[0, 0, 3, 4, 1]), "mid" => self.one(&[0, 1, 2]), _ => self.one(&[1, 2, 3, 0]) };
        self.louv = self.r.rnd.below(3);
        self.tank = if kind == "works" { self.one(&["TankSteel", "TankA", "TankC", "TankSteel"]) } else { self.one(&["TankA", "TankB", "TankC", "TankA"]) };
    }
    fn skins(kind: &str) -> &'static [usize] {
        match kind {
            "old" => &[TAR, TAR, TAR, SIL, SIL, SIL, BRO, BRO, RED, RED, GRE, SLA, RUB, PAL],
            "mid" => &[PAL, PAL, PAL, BRO, BRO, BRO, SLA, SLA, SIL, PAV, TAR, GRE],
            "late" => &[WHI, WHI, WHI, COO, COO, TAN, TAN, RUB, RUB, PAV, PAL],
            "works" => &[SIL, SIL, WHI, TAR, TAR, COO, TAN, SLA, RED, RUB],
            _ => &[TAR, TAR, SIL, SIL, SIL, BRO, BRO, RED, RED, GRE, GRE, WHI, PAL, RUB, SLA],
        }
    }
    // ------------------------------------------------------------------ sections
    /// Cuts the tray where a real roof changes: two houses joined, a later wing, a step.
    fn sections(&mut self, kind: &str, full: Box4, a: f64) -> Vec<Sec> {
        let long = { let (w, d) = (full[2] - full[0], full[3] - full[1]); w.max(d) / w.min(d) };
        let most = if kind == "home" { 240.0 } else { 620.0 };
        let u = self.r.rnd.random();
        let mut n = if a < most * 0.6 { 1 + (long > 2.6 && a > 120.0 && u < 0.5) as usize } else if a < most * 1.5 { 1 + (u < 0.55) as usize } else { ((a / most * (0.8 + 0.5 * u)).round() as usize).clamp(2, 6) };
        if self.r.small || self.r.s < 6.0 && long < 2.0 { n = 1 }
        let first = self.one(Self::skins(kind));
        let mut out = vec![Sec { q: full, z: 0.0, skin: first }];
        while out.len() < n {
            let k = (0..out.len()).max_by(|a, b| area(out[*a].q).partial_cmp(&area(out[*b].q)).unwrap()).unwrap();
            let q = out[k].q;
            let (w, d) = (q[2] - q[0], q[3] - q[1]);
            let t = self.one(&[0.32, 0.38, 0.44, 0.56, 0.62, 0.68]);
            let skin = if self.odd(0.62) { self.one(Self::skins(kind)) } else { out[k].skin };
            let step = self.odd(0.5);
            let up = if step { self.uni(0.45, 1.25) } else { 0.0 };
            // the back or west part is the raised one: the lower front keeps the players' view open
            let (p, r) = if w > d { let x = q[0] + w * t; ([q[0], q[1], x, q[3]], [x, q[1], q[2], q[3]]) } else { let y = q[1] + d * t; ([q[0], y, q[2], q[3]], [q[0], q[1], q[2], y]) };
            let z = out[k].z;
            if step {
                self.step(p, z, z + up);
            } else { self.divide(p, r, z, kind) }
            out[k] = Sec { q: p, z: z + up, ..out[k] };
            out.push(Sec { q: r, z, skin });
        }
        out.sort_by(|a, b| area(b.q).partial_cmp(&area(a.q)).unwrap());
        out
    }
    /// the walls and coping of a raised part of the roof
    fn step(&mut self, q: Box4, z0: f64, z1: f64) {
        let (wall, cop) = (self.wall, self.cop);
        self.bx(wall, q, Z + z0, Z + z1, "bt");
        self.z = Z + z1;
        self.frame(cop, q, 0.24, 0.0, 0.20);
    }
    /// a party wall, or a raised joint, along the cut between two parts
    fn divide(&mut self, p: Box4, r: Box4, z: f64, kind: &str) {
        let (x, y) = (r[0] == p[2], p[1] == r[3]);
        let (t, h, wall) = if matches!(kind, "old" | "home") { (0.16, self.uni(0.5, 0.95), self.wall) } else { (0.14, 0.32, "Lead") };
        let q = if x { [r[0] - t, r[1], r[0] + t, r[3]] } else if y { [p[0], p[1] - t, p[2], p[1] + t] } else { return };
        let cop = self.cop;
        self.bx(wall, q, Z + z, Z + z + h, "bt");
        let o = if self.r.m.mid() { 0.05 } else { 0.10 };
        let c = if x { [q[0] - o, q[1], q[2] + o, q[3]] } else { [q[0], q[1] - o, q[2], q[3] + o] };
        if self.r.m.near() { self.bx(cop, c, Z + z + h, Z + z + h + 0.08, "") } else { self.lid(cop, c, Z + z + h + 0.06) }
    }
    // ------------------------------------------------------------------ drawing
    fn bx(&mut self, mat: &str, q: Box4, z0: f64, z1: f64, skip: &str) { self.r.m.bx(mat, q[0], q[1], z0, q[2], q[3], z1, skip) }
    fn lid(&mut self, mat: &str, q: Box4, z: f64) {
        if q[2] - q[0] > 0.02 && q[3] - q[1] > 0.02 { self.r.m.quad(mat, [q[0], q[1], z], [q[2], q[1], z], [q[2], q[3], z], [q[0], q[3], z]) }
    }
    /// Flat marks on the roofing, in layers, so that no two kinds share a height: 0 band, 1 seams or sheet, 2 3 sheets,
    /// drifts, joints, crickets, 4 a coat, 5 a tide mark, 6 7 patches, 8 pads under machines, 9 10 walks, 11 to 13 terraces.
    fn lay(&self, k: usize) -> f64 { self.z + k as f64 * self.r.m.pick(0.012, 0.02, 0.04) }
    fn flat(&mut self, mat: &str, q: Box4, layer: usize) { let z = self.lay(layer); self.lid(mat, q, z) }
    /// a machine or a box with a lid of its own: walls and lid near, far off one lid unless it is big
    fn lump(&mut self, mat: &str, top: &str, q: Box4, z0: f64, z1: f64) {
        let (w, d) = (q[2] - q[0], q[3] - q[1]);
        if self.r.m.mid() || (w.min(d) > 1.5 && z1 - z0 > 1.7) { self.bx(mat, q, z0, z1, "bt") }
        if self.r.m.mid() || w.min(d) > 0.8 { self.lid(top, q, z1) }
    }
    /// a raised edge round a box: four boxes near, further off a lid with the middle left to the caller
    fn frame(&mut self, mat: &str, q: Box4, t: f64, z: f64, h: f64) {
        let b = self.z + z;
        if self.r.m.l == 2 { return }
        for s in [[q[0], q[1], q[2], q[1] + t], [q[0], q[3] - t, q[2], q[3]], [q[0], q[1] + t, q[0] + t, q[3] - t], [q[2] - t, q[1] + t, q[2], q[3] - t]] {
            if self.r.m.near() { self.bx(mat, s, b, b + h, "b") } else { self.lid(mat, s, b + h * 0.6) }
        }
    }
    /// a rectangle on one side of a box, s0 to s1 along it, a little proud of the wall
    #[allow(clippy::too_many_arguments)]
    fn face(&mut self, mat: &str, q: Box4, side: u8, s0: f64, s1: f64, z0: f64, z1: f64, off: f64) {
        self.r.m.quad(mat, loc(q, side, s0, -off, z0), loc(q, side, s1, -off, z0), loc(q, side, s1, -off, z1), loc(q, side, s0, -off, z1))
    }
    fn round(&mut self, mat: &str, x: f64, y: f64, r: f64, z0: f64, z1: f64, n: usize, top: Option<&str>) {
        let p = ngon(x, y, r, n, 0.5);
        self.r.m.prism(mat, &p, z0, z1, None, None);
        if let Some(t) = top { let q: Vec<V3> = p.iter().map(|q| at(*q, z1)).collect(); self.r.m.poly(t, &q) }
    }
    fn dot(&mut self, mat: &str, x: f64, y: f64, r: f64, z: f64, n: usize) { let q: Vec<V3> = ngon(x, y, r, n, 0.5).iter().map(|q| at(*q, z)).collect(); self.r.m.poly(mat, &q) }
    /// something R draws standing on z = 0, set on this section's roof
    fn lift(&mut self, f: impl FnOnce(&mut R)) {
        let n = self.r.m.pts.len();
        f(self.r);
        let dz = self.z - Z;
        for p in &mut self.r.m.pts[n..] { p[2] += dz }
    }
    /// an irregular stain or drift, kept inside the section
    #[allow(clippy::too_many_arguments)]
    fn blob(&mut self, mat: &str, x: f64, y: f64, rx: f64, ry: f64, layer: usize, n: usize, k: u64) { let (s, z) = (inset(self.sec, 0.4), self.lay(layer)); self.spill(mat, s, z, [x, y, rx, ry], n, k) }
    fn spill(&mut self, mat: &str, s: Box4, z: f64, [x, y, rx, ry]: [f64; 4], n: usize, k: u64) {
        let a = [1, 2, 3].map(|j| self.h(x, y, k * 5 + j) * 6.3);
        let p: Vec<V3> = (0..n).map(|i| {
            let t = 2.0 * PI * (i as f64 + 0.3) / n as f64;
            let f = 1.0 + 0.24 * (2.0 * t + a[0]).sin() + 0.13 * (3.0 * t + a[1]).sin() + 0.07 * (5.0 * t + a[2]).sin();
            [cl(x + t.cos() * rx * f, s[0], s[2]), cl(y + t.sin() * ry * f, s[1], s[3]), z]
        }).collect();
        self.r.m.poly(mat, &p);
    }
    // ------------------------------------------------------------------ the roofing
    fn surface(&mut self) {
        let s = &SKINS[self.skin];
        let band = if s.lay == Lay::Grit { 0.55 } else { 0.38 };
        let q = inset(self.sec, band);
        // far off a raised part keeps its coping as the band
        self.flat(if self.r.m.l == 2 && self.z > Z + 0.1 { self.cop } else { s.e }, self.sec, 0);
        let along_x = self.odd(0.5);
        let side = if along_x { 0 } else { 1 };
        let [l, w] = dims(q, side);
        if l < 0.5 || w < 0.5 { self.flat(s.t[0], q, 1); return }
        let strip = |v0: f64, v1: f64, u0: f64, u1: f64| { let (a, b) = (loc(q, side, u0, v0, 0.0), loc(q, side, u1, v1, 0.0)); [a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1])] };
        let far = self.r.m.l == 2;
        let near = self.r.m.near();
        self.flat(if far { s.f[self.busy as usize] } else if s.lay == Lay::Grit { s.t[0] } else if near { s.s } else { s.m }, q, 1);
        // narrow sheets make one tone from afar; wide ones, and slabs on a small roof, still show
        if far && match s.lay { Lay::Grit => false, Lay::Roll(rw) => rw < 1.9 || rw < 2.2 && self.r.w * self.r.d > 300.0, Lay::Slabs => self.r.w * self.r.d > 300.0, Lay::Seam => true } { return }
        match s.lay {
            Lay::Grit => {
                let n = cl(l * w / 45.0, 3.0, 16.0) as usize;
                for i in 0..n {
                    let (x, y) = (self.uni(q[0], q[2]), self.uni(q[1], q[3]));
                    let r = self.uni(1.2, 1.2 + 0.16 * l.min(w).min(22.0));
                    let k = self.uni(0.6, 1.7);
                    if far && (i > 3 || r < 2.0 || !self.few(4, 4)) { continue }
                    self.blob(s.t[1 + i % 2], x, y, r * k, r / k, 2 + i % 2, self.r.m.pick(14, 9, 6), i as u64);
                }
            }
            Lay::Roll(_) | Lay::Seam if s.lay != Lay::Seam || !near => {
                // sheets side by side, each cut once or twice along its length; further off only the paler and darker ones
                let rw = if let Lay::Roll(rw) = s.lay { rw } else { 1.8 };
                let n = (w / rw).round().max(1.0);
                let k = if s.lay == Lay::Seam { 0.0 } else { (l / 13.0).ceil() };
                for j in 0..n as usize {
                    let g = if near { 0.03 } else { 0.0 };
                    let (v0, v1) = (w * j as f64 / n + g, w * (j + 1) as f64 / n - g);
                    let shift = self.h(j as f64, 0.0, 11);
                    let mut at = 0.0;
                    for i in 0..=k as usize {
                        let to = if i as f64 >= k { l } else { l * (i as f64 + 0.15 + 0.7 * shift) / k };
                        let t = [0, 0, 1, 2, 0][(self.h(j as f64, i as f64, 12) * 5.0) as usize];
                        if near || t > 0 { self.flat(s.t[t], strip(v0, v1, at + if i > 0 { g } else { 0.0 }, to - g), 2) }
                        at = to;
                    }
                }
            }
            Lay::Slabs => {
                // rows of slabs in runs of one tone, joints across
                let n = (w / 1.2).round().max(1.0);
                for j in 0..n as usize {
                    let (v0, v1) = (w * j as f64 / n, w * (j + 1) as f64 / n);
                    let k = (l / 7.0).ceil();
                    for i in 0..k as usize {
                        let (a, b) = (l * i as f64 / k, l * (i + 1) as f64 / k);
                        let t = (self.h(j as f64, i as f64, 13) * 3.0) as usize;
                        if near { self.flat(s.t[t], strip(v0 + 0.03, v1 - 0.03, a, b), 2) } else if t > 0 { self.flat(s.t[t], strip(v0, v1, a, b), 2) }
                    }
                }
                let n = (l / 1.2).round() as usize;
                if near { for i in 1..n { let u = l * i as f64 / n as f64; self.flat(s.s, strip(0.0, w, u - 0.03, u + 0.03), 3) } }
            }
            _ => {
                let n = (w / 0.62).round().max(1.0);
                for j in 0..(n / 3.0).ceil() as usize {
                    let (v0, v1) = (w * 3.0 * j as f64 / n, (w * 3.0 * (j + 1) as f64 / n).min(w));
                    let t = s.t[[0, 0, 1, 2, 0][(self.h(j as f64, 0.0, 12) * 5.0) as usize]];
                    self.flat(t, strip(v0, v1, 0.0, l), 2);
                }
                for j in 1..n as usize { let v = w * j as f64 / n; self.flat(s.s, strip(v - 0.035, v + 0.035, 0.0, l), 4) }
            }
        }
    }
    /// What weather and repairs leave: coats of paint, patches, puddles round the drains.
    fn marks(&mut self) {
        let s = &SKINS[self.skin];
        let q = inset(self.sec, 0.8);
        let (w, d) = (q[2] - q[0], q[3] - q[1]);
        if w < 1.5 || d < 1.5 { return }
        let (a, l) = (w * d, self.r.m.l);
        // drains stand in a line down the middle, each in a puddle's tide mark
        let n = cl(a / 170.0, 1.0, 5.0) as usize;
        let off = self.uni(0.25, 0.75);
        for i in 0..n {
            let f = (i as f64 + 0.5) / n as f64;
            let (x, y) = if w > d { (q[0] + w * f, q[1] + d * off) } else { (q[0] + w * off, q[1] + d * f) };
            let (r, k) = (self.uni(0.9, 2.4), self.uni(0.7, 1.4));
            if l < 2 || r > 1.6 && self.few(2, 2) {
                self.blob(s.w, x, y, r * k, r / k, 5, self.r.m.pick(14, 8, 6), 50 + i as u64);
                if l == 0 { let z = self.lay(10); self.dot(s.t[2], x, y, 0.42, z, 8); self.dot("Pit", x, y, 0.17, z + 0.01, 6) }
            }
        }
        if s.lay == Lay::Slabs { return }
        // tapered boards under a membrane shed the rain to the drains: flat diamonds between them, one half in the light
        if matches!(self.skin, WHI | COO | TAN | RUB) && l < 2 {
            for i in 0..=n {
                let (f, z, k) = (i as f64 / n as f64, self.lay(3), 0.5 / n as f64);
                let p = |t: f64, o: f64| { let t = t.clamp(0.0, 1.0); if w > d { [q[0] + w * t, cl(q[1] + d * off + o, q[1], q[3]), z] } else { [cl(q[0] + w * off + o, q[0], q[2]), q[1] + d * t, z] } };
                let o = w.min(d) * 0.13;
                let (a, b, c, e) = (p(f - k * 0.86, 0.0), p(f, -o), p(f + k * 0.86, 0.0), p(f, o));
                let turn = if w > d { 1.0 } else { -1.0 };
                for (m, mut t) in [(s.t[2], vec![a, b, c]), (s.t[1], vec![a, c, e])] { if turn < 0.0 { t.reverse() } self.r.m.poly(m, &t) }
            }
        }
        // a coat of another colour, rolled on in overlapping strips
        let coat = match self.skin { TAR => 0.7, RED | GRE | SIL | RUB => 0.4, WHI | COO | TAN => 0.3, _ => 0.0 };
        if self.odd(coat) {
            let (cw, cd) = (w * self.uni(0.25, 0.6), d * self.uni(0.2, 0.5));
            let (x, y) = (self.uni(q[0], q[2] - cw), self.uni(q[1], q[3] - cd));
            let k = cl(cd / 1.4, 2.0, 7.0) as usize;
            if l == 2 { self.flat(s.q, [x, y, x + cw, y + cd], 4) }
            else { for i in 0..k {
                let (u, v) = (self.h(i as f64, x, 21) * 0.9, self.h(i as f64, y, 22) * 0.9);
                self.flat(s.q, [x + u, y + cd * i as f64 / k as f64, x + cw - v, y + cd * (i + 1) as f64 / k as f64], 4);
            } }
        }
        let grit = s.lay == Lay::Grit;
        let mut done: Vec<Box4> = vec![];
        for i in 0..cl(a / 75.0, 2.0, 9.0) as usize {
            let (pw, pd) = (self.uni(0.7, 2.8), self.uni(0.6, 2.2));
            let (x, y) = (self.uni(q[0], (q[2] - pw).max(q[0])), self.uni(q[1], (q[3] - pd).max(q[1])));
            let two = self.odd(0.4);
            if l == 2 && (pw * pd < 2.6 || !self.few(3, 3)) { continue }
            let m = if i % 3 == 0 { s.q } else { s.p };
            let e = [x, y, (x + pw).min(q[2]), (y + pd).min(q[3])];
            if grit { if i % 3 == 0 { self.blob(s.p, x, y, pw * 0.6, pd * 0.6, 6, self.r.m.pick(10, 7, 5), 80 + i as u64) } continue }
            if done.iter().any(|u| e[0] < u[2] + 0.1 && e[2] > u[0] - 0.1 && e[1] < u[3] + 0.1 && e[3] > u[1] - 0.1) { continue }
            done.push(e);
            self.flat(m, e, 6);
            if two && l == 0 { self.flat(if i % 3 == 0 { s.t[1] } else { s.w }, [e[0] + pw * 0.3, e[1] - 0.3, (e[2] + 0.5).min(q[2]), e[1] + pd * 0.45], 7) }
        }
    }
    // ------------------------------------------------------------------ where things go
    fn free(&self, q: Box4, gap: f64) -> bool { !self.used.iter().any(|u| q[0] < u[2] + gap && q[2] > u[0] - gap && q[1] < u[3] + gap && q[3] > u[1] - gap) }
    /// A free place for something w by d, as near as can be to the point fx, fy of the section (0 to 1, west to east,
    /// south to north), lined up with what stands there already. `edge` 0: well inside, 1: up to the edge.
    fn put(&mut self, w: f64, d: f64, fx: f64, fy: f64, edge: u8) -> Option<Box4> {
        let s = self.sec;
        let set = if edge == 1 { 0.15 } else { cl((s[2] - s[0]).min(s[3] - s[1]) * 0.09, 0.6, 2.2) };
        let back = if edge == 1 { 0.15 } else { 0.7 };
        let r = [s[0] + back, s[1] + set, s[2] - set, s[3] - back];
        let (hx, hy) = (r[2] - w, r[3] - d);
        if hx < r[0] || hy < r[1] { return None }
        let (tx, ty) = (r[0] + (hx - r[0]) * fx, r[1] + (hy - r[1]) * fy);
        const G: f64 = 0.75;
        let list = |lo: f64, hi: f64, t: f64, k: usize, w: f64, used: &[Box4]| -> Vec<V2> {
            let mut v = vec![[t, 0.4]];
            v.extend((0..=11).map(|i| [lo + (hi - lo) * i as f64 / 11.0, 0.8]));
            for u in used.iter().rev().take(6) { v.extend([u[k], u[k + 2] - w].map(|x| [x, 0.0])); v.extend([u[k + 2] + G + 0.01, u[k] - G - 0.01 - w].map(|x| [x, 0.1])) }
            v.retain(|x| x[0] >= lo && x[0] <= hi);
            v
        };
        let (xs, ys) = (list(r[0], hx, tx, 0, w, &self.used), list(r[1], hy, ty, 1, d, &self.used));
        let mut best: Option<(f64, Box4)> = None;
        for x in &xs { for y in &ys {
            let c = (x[0] - tx).hypot(y[0] - ty) + x[1] + y[1];
            if best.is_some_and(|b| b.0 <= c) { continue }
            let q = [x[0], y[0], x[0] + w, y[0] + d];
            if self.free(q, G) { best = Some((c, q)) }
        } }
        let q = best?.1;
        self.used.push(q);
        Some(q)
    }
    /// the same for something l long and b deep that follows this roof's rows (or crosses them)
    fn row(&mut self, l: f64, b: f64, fx: f64, fy: f64, cross: bool) -> Option<Box4> { if self.rowx != cross { self.put(l, b, fx, fy, 0) } else { self.put(b, l, fx, fy, 0) } }
    /// An anchor away from the two sides the players look at.
    fn back(&mut self) -> V2 { self.one(&[[0.0, 1.0], [0.3, 1.0], [0.65, 1.0], [0.0, 0.65], [0.0, 0.3], [0.35, 0.7], [0.5, 0.55], [0.15, 0.85], [1.0, 1.0]]) }
    /// walk pads from one thing to another, by the corner that runs into less
    fn walk(&mut self, a: Box4, b: Box4, mat: &str, w: f64) {
        let (p, q) = (mid(a), mid(b));
        let lay = if mat.starts_with("Pav") { 10 } else { 9 };
        let way = |c: V2| -> [Box4; 2] { [[p, c], [c, q]].map(|[s, t]| [s[0].min(t[0]) - w / 2.0, s[1].min(t[1]) - w / 2.0, s[0].max(t[0]) + w / 2.0, s[1].max(t[1]) + w / 2.0]) };
        let hits = |me: &Self, r: &[Box4; 2]| me.used.iter().filter(|u| **u != a && **u != b && r.iter().any(|q| q[0] < u[2] && q[2] > u[0] && q[1] < u[3] && q[3] > u[1])).count();
        let (r1, r2) = (way([q[0], p[1]]), way([p[0], q[1]]));
        let (h1, h2) = (hits(self, &r1), hits(self, &r2));
        let r = if h1 <= h2 { r1 } else { r2 };
        if h1.min(h2) > 1 || !self.few(1, 1) { return }
        for q in r {
            let (l, d) = (q[2] - q[0], q[3] - q[1]);
            let x = l > d;
            let n = (l.max(d) / (w + 0.08)).round().max(1.0);
            if !self.r.m.near() || n > 40.0 { if self.r.m.mid() || w > 0.7 { self.flat(mat, q, lay) } continue }
            for i in 0..n as usize { let (s, t) = (i as f64 / n, (i + 1) as f64 / n); self.flat(mat, if x { [q[0] + l * s + 0.04, q[1], q[0] + l * t - 0.04, q[3]] } else { [q[0], q[1] + d * s + 0.04, q[2], q[1] + d * t - 0.04] }, lay) }
        }
    }
    // ------------------------------------------------------------------ houses, tanks, chimneys, shafts
    /// a stair, lift or plant house: walls, coping, a roof of its own, a door under a small canopy, a window
    fn house(&mut self, q: Box4, h: f64, top: &str, door: u8) {
        let (z, wall, cop) = (self.z, self.wall, self.cop);
        let o = inset(q, -0.07);
        if self.r.m.near() {
            self.bx(wall, q, z, z + h, "bt");
            self.lid(top, q, z + h);
            self.frame(cop, o, 0.28, h - 0.04, 0.22);
        } else {
            self.bx(wall, q, z, z + h + 0.12, "bt");
            self.lid(cop, o, z + h + 0.12);
            self.lid(top, inset(q, 0.21), z + h + if self.r.m.mid() { 0.14 } else { 0.17 });
        }
        if !self.r.m.mid() { return }
        let paint = if self.h(q[0], q[1], 31) < 0.3 { "DoorR" } else { "Door" };
        let w = dims(q, door)[0];
        let s = (w * 0.28).max(0.35);
        if w < 1.7 { return }
        self.face(paint, q, door, s, s + 1.05, z + 0.05, z + 2.15, 0.03);
        let other = door ^ 1;
        let w2 = dims(q, other)[0];
        let k = ((w2 - 0.8) / 2.2) as i64;
        for i in 0..k { let u = w2 * (i as f64 + 0.5) / k as f64; self.face("Pane", q, other, u - 0.45, u + 0.45, z + 1.1, z + 2.1, 0.03) }
        let (a, b) = (loc(q, door, s - 0.25, -0.9, 0.0), loc(q, door, s + 1.3, 0.0, 0.0));
        let c = [a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1])];
        if !self.r.m.near() { self.lid("Lead", c, z + 2.4) } else {
            self.bx("Lead", c, z + 2.3, z + 2.4, "");
            self.bx("Stone", inset(c, 0.1), z, z + 0.12, "b");
            for i in 0..k { let u = w2 * (i as f64 + 0.5) / k as f64; self.face(cop, q, other, u - 0.6, u + 0.6, z + 0.95, z + 1.1, 0.06) }
        }
    }
    /// a wooden water tank on its steel stand
    fn water(&mut self, x: f64, y: f64, r: f64, h: f64, leg: f64, z0: f64) {
        let (st, wood) = (self.steel, self.tank);
        let lid = if wood == "TankSteel" { wood } else if self.h(x, y, 32) < 0.35 { "TankLidR" } else { "TankLid" };
        let (zb, n) = (z0 + leg, self.r.m.pick(12, 8, 5));
        let c = r * 0.78;
        for (sx, sy) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
            let (px, py) = (x + sx * c, y + sy * c);
            self.bx(st, [px - 0.11, py - 0.11, px + 0.11, py + 0.11], z0, zb, "bt");
        }
        if self.r.m.near() {
            if leg > 1.6 { for s in [-1.0, 1.0] {
                // cross braces on the four sides
                for t in [-1.0, 1.0] {
                    let l = (2.0 * c).hypot(leg - 0.5);
                    let (dx, dz) = (2.0 * c / l, (leg - 0.5) / l);
                    self.r.m.obox(st, [x - t * c, y + s * c, z0 + 0.2], [t * dz, 0.0, -dx], [0.0, t, 0.0], [t * dx, 0.0, dz], 0.08, 0.05, l, "bt");
                    self.r.m.obox(st, [x + s * c, y - t * c, z0 + 0.2], [0.0, t * dz, -dx], [-t, 0.0, 0.0], [0.0, t * dx, dz], 0.08, 0.05, l, "bt");
                }
            } }
            for s in [-1.0, 0.0, 1.0] { self.bx(st, [x - r, y + s * c - 0.1, x + r, y + s * c + 0.1], zb - 0.24, zb, "") }
            self.bx("PipeG", [x - 0.14, y - 0.14, x + 0.14, y + 0.14], z0, zb, "bt");
        }
        self.round(wood, x, y, r, zb, zb + h, n, None);
        if self.r.m.near() { for t in [0.08, 0.3, 0.55, 0.82] { self.round(if wood == "TankSteel" { "Louv0" } else { "TankHoop" }, x, y, r + 0.02, zb + h * t, zb + h * t + 0.07, n, None) } }
        let q = ngon(x, y, r * 1.1, n, 0.5);
        for i in 0..n { let (a, b) = (q[i], q[(i + 1) % n]); self.r.m.poly(lid, &[at(a, zb + h - 0.05), at(b, zb + h - 0.05), [x, y, zb + h + r * 0.62]]) }
        if self.r.m.near() { let zt = zb + h + r * 0.55; self.bx("Lead", [x - 0.16, y - 0.16, x + 0.16, y + 0.16], zt, zt + 0.25, "b") }
    }
    /// a brick chimney with its clay pots
    fn chimney(&mut self, q: Box4, h: f64) {
        let (z, wall) = (self.z, if self.wall.starts_with("Clad") || self.wall.starts_with("Render") { "BrickBrown" } else { self.wall });
        if !self.r.m.mid() { self.bx(wall, q, z, z + h, "bt"); self.lid("Stone", q, z + h); return }
        self.bx(wall, q, z, z + h, "bt");
        if self.r.m.near() { self.bx("Stone", inset(q, -0.09), z + h, z + h + 0.16, "b") } else { self.lid("Stone", inset(q, -0.09), z + h + 0.1) }
        let (w, d) = (q[2] - q[0], q[3] - q[1]);
        let n = (w.max(d) / 0.62) as usize;
        if !self.r.m.near() { let k = w.min(d) / 2.0 - 0.17; self.lid("ClayM", if w > d { [q[0] + 0.14, q[1] + k, q[2] - 0.14, q[3] - k] } else { [q[0] + k, q[1] + 0.14, q[2] - k, q[3] - 0.14] }, z + h + 0.5); return }
        for i in 0..n {
            let f = (i as f64 + 0.5) / n as f64;
            let (x, y) = if w > d { (q[0] + w * f, (q[1] + q[3]) / 2.0) } else { ((q[0] + q[2]) / 2.0, q[1] + d * f) };
            { let t = 0.45 + 0.35 * self.h(x, y, 33); self.round("Clay", x, y, 0.17, z + h + 0.16, z + h + 0.16 + t, 6, Some("Pit")) }
        }
    }
    /// a light well: a low wall round a dark pit
    fn shaft(&mut self, q: Box4) {
        let (z, h, t) = (self.z, 0.85, 0.24);
        let (wall, cop) = (self.wall, self.cop);
        self.bx(wall, q, z, z + h, "bt");
        let i = inset(q, t);
        if !self.r.m.mid() { self.lid(cop, q, z + h); self.lid("PitF", i, z + h + 0.03); return }
        self.frame(cop, inset(q, -0.05), t + 0.05, h, 0.08);
        self.lid("Pit", i, z + 0.15);
        // the inner faces of its walls
        for s in 0..4u8 { let w = dims(i, s)[0]; self.r.m.quad("Pitw", loc(i, s, w, 0.0, z + 0.15), loc(i, s, 0.0, 0.0, z + 0.15), loc(i, s, 0.0, 0.0, z + h), loc(i, s, w, 0.0, z + h)) }
    }
    fn hatch(&mut self, q: Box4) {
        let z = self.z;
        if !self.r.m.mid() { self.lid("Lead", q, z + 0.55); return }
        self.bx("LeadD", q, z, z + 0.45, "bt");
        if self.r.m.near() { self.bx("Lead", inset(q, -0.06), z + 0.45, z + 0.55, "b") } else { self.lid("Lead", q, z + 0.45) }
    }
    // ------------------------------------------------------------------ glass
    /// a sloping field of panes between four corners (ccw from outside, the lower edge first)
    fn panes(&mut self, a: V3, b: V3, c: V3, d: V3, n: usize) {
        let g = GLASS[self.glass];
        if !self.r.m.near() { self.r.m.quad(g[4], a, b, c, d); return }
        self.r.m.quad(g[0], a, b, c, d);
        let nn = norm(cross(sub(b, a), sub(d, a)));
        let up = dot(sub(d, a), sub(d, a)).sqrt().max(0.1);
        let (l, k) = (dot(sub(b, a), sub(b, a)).sqrt(), mul(nn, 0.015));
        let (mu, mv) = (0.045 / l * n as f64, 0.09 / up);
        for i in 0..n {
            let (s, t) = ((i as f64 + mu) / n as f64, (i as f64 + 1.0 - mu) / n as f64);
            let p = |u: f64, v: f64| add(lerp(lerp(a, b, u), lerp(d, c, u), v), k);
            let m = g[1 + (self.h(a[0] + i as f64 * 1.7, a[1] + b[1], 41) * 3.0) as usize];
            self.r.m.quad(m, p(s, mv), p(t, mv), p(t, 1.0 - mv), p(s, 1.0 - mv));
        }
    }
    /// a ridge of glass on a kerb; `hip` metres of slope at both ends (half the depth and more: a pyramid)
    fn ridge(&mut self, q: Box4, h0: f64, h1: f64, hip: f64) {
        let side = if q[2] - q[0] >= q[3] - q[1] { 0 } else { 1 };
        let [w, d] = dims(q, side);
        let hip = hip.min(w / 2.0 - 0.02);
        let (z0, z1) = (self.z + if self.r.m.mid() { h0 } else { 0.0 }, self.z + h1);
        if self.r.m.mid() { self.bx("LeadD", q, self.z, z0, "bt") }
        let p = |u: f64, v: f64, z: f64| loc(q, side, u, v, z);
        let n = (w / 0.8).round().clamp(2.0, 26.0) as usize;
        if self.r.m.l == 2 && w - 2.0 * hip < 0.1 {
            let (g, c) = (GLASS[self.glass][4], [p(0.0, 0.0, z0), p(w, 0.0, z0), p(w, d, z0), p(0.0, d, z0)]);
            for i in 0..4 { self.r.m.poly(g, &[c[i], c[(i + 1) % 4], p(w / 2.0, d / 2.0, z1)]) }
            return;
        }
        self.panes(p(0.0, 0.0, z0), p(w, 0.0, z0), p(w - hip, d / 2.0, z1), p(hip, d / 2.0, z1), n);
        self.panes(p(w, d, z0), p(0.0, d, z0), p(hip, d / 2.0, z1), p(w - hip, d / 2.0, z1), n);
        let g = if hip > 0.05 { GLASS[self.glass][4] } else { "LeadD" };
        self.r.m.poly(g, &[p(0.0, d, z0), p(0.0, 0.0, z0), p(hip, d / 2.0, z1)]);
        self.r.m.poly(g, &[p(w, 0.0, z0), p(w, d, z0), p(w - hip, d / 2.0, z1)]);
        if self.r.m.near() { let (a, b) = (p(hip, d / 2.0 - 0.07, 0.0), p(w - hip, d / 2.0 + 0.07, 0.0)); if w - 2.0 * hip > 0.3 { self.bx("Lead", [a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1])], z1 - 0.03, z1 + 0.07, "b") } }
    }
    /// A tooth: glass rising from the kerb at the front (`side`) to its top at `peak` of the depth, metal falling behind.
    #[allow(clippy::too_many_arguments)]
    fn tooth(&mut self, q: Box4, side: u8, h0: f64, h1: f64, peak: f64, wall: &str, back: &str) {
        let [w, d] = dims(q, side);
        let z = self.z;
        let p = |u: f64, v: f64, h: f64| loc(q, side, u, v, z + h);
        let pk = d * peak;
        let hb = if peak > 0.97 { h1 } else { h0 };
        if self.r.m.l == 2 {
            self.r.m.quad(GLASS[self.glass][4], p(0.0, 0.0, 0.0), p(w, 0.0, 0.0), p(w, pk, h1), p(0.0, pk, h1));
            self.r.m.quad(if peak > 0.97 { wall } else { back }, p(w, d, 0.0), p(0.0, d, 0.0), p(0.0, pk, h1), p(w, pk, h1));
            self.r.m.poly(wall, &[p(0.0, d, 0.0), p(0.0, 0.0, 0.0), p(0.0, pk, h1)]);
            self.r.m.poly(wall, &[p(w, 0.0, 0.0), p(w, d, 0.0), p(w, pk, h1)]);
            return;
        }
        self.r.m.quad(wall, p(0.0, 0.0, 0.0), p(w, 0.0, 0.0), p(w, 0.0, h0), p(0.0, 0.0, h0));
        self.r.m.quad(wall, p(w, d, 0.0), p(0.0, d, 0.0), p(0.0, d, hb), p(w, d, hb));
        self.r.m.poly(wall, &[p(0.0, d, 0.0), p(0.0, 0.0, 0.0), p(0.0, 0.0, h0), p(0.0, pk, h1), p(0.0, d, hb)]);
        self.r.m.poly(wall, &[p(w, 0.0, 0.0), p(w, d, 0.0), p(w, d, hb), p(w, pk, h1), p(w, 0.0, h0)]);
        self.panes(p(0.0, 0.0, h0), p(w, 0.0, h0), p(w, pk, h1), p(0.0, pk, h1), (w / 1.1).round().clamp(1.0, 24.0) as usize);
        if peak <= 0.97 {
            self.r.m.quad(back, p(w, d, h0), p(0.0, d, h0), p(0.0, pk, h1), p(w, pk, h1));
            if self.r.m.near() {
                let n = (w / 1.3).round().max(1.0) as usize;
                for i in 1..n { let u = w * i as f64 / n as f64; self.r.m.quad(seam(back), p(u + 0.04, d, h0 + 0.02), p(u - 0.04, d, h0 + 0.02), p(u - 0.04, pk, h1 + 0.02), p(u + 0.04, pk, h1 + 0.02)) }
            }
        }
    }
    /// a half round vault of glass
    fn vault(&mut self, q: Box4, h0: f64, rise: f64) {
        let side = if q[2] - q[0] >= q[3] - q[1] { 0 } else { 1 };
        let [w, d] = dims(q, side);
        let (z, rise) = if self.r.m.mid() { (self.z + h0, rise) } else { (self.z, rise + h0) };
        if self.r.m.mid() { self.bx("LeadD", q, self.z, z, "bt") }
        let k = self.r.m.pick(6, 4, 2);
        let pt = |i: usize| { let t = PI * i as f64 / k as f64; [d / 2.0 - t.cos() * d / 2.0, t.sin() * rise] };
        let n = (w / 1.2).round().clamp(2.0, 14.0) as usize;
        for i in 0..k { let (a, b) = (pt(i), pt(i + 1)); self.panes(loc(q, side, 0.0, a[0], z + a[1]), loc(q, side, w, a[0], z + a[1]), loc(q, side, w, b[0], z + b[1]), loc(q, side, 0.0, b[0], z + b[1]), n) }
        for u in [0.0, w] {
            let mut e: Vec<V3> = (0..=k).map(|i| { let a = pt(i); loc(q, side, u, a[0], z + a[1]) }).collect();
            let n = crate::out::normal(&e);
            let o = sub(loc(q, side, u, 0.0, 0.0), loc(q, side, w - u, 0.0, 0.0));
            if dot(n, o) < 0.0 { e.reverse() }
            self.r.m.poly("LeadD", &e);
        }
    }
    /// a milky plastic dome on its kerb
    fn dome(&mut self, q: Box4) {
        let z = self.z;
        let (g, w) = (GLASS[2], (q[2] - q[0]).min(q[3] - q[1]));
        if !self.r.m.mid() { self.lid(g[4], q, z + 0.4); return }
        if self.r.m.near() { self.bx("Lead", q, z, z + 0.3, "bt") }
        let (a, b) = (inset(q, 0.04), inset(q, w * 0.24));
        let r = |q: Box4| rect(q[0], q[1], q[2], q[3]);
        self.r.m.loft(g[3], &r(a), &r(b), z + if self.r.m.near() { 0.3 } else { 0.1 }, z + 0.3 + w * 0.2);
        self.lid(g[2], b, z + 0.3 + w * 0.2);
        if self.r.m.near() { self.r.m.prism("Lead", &r(q), z + 0.3, z + 0.3, Some("Lead"), None) }
    }
    // ------------------------------------------------------------------ small things
    fn pipe(&mut self, x: f64, y: f64, r: f64, h: f64, mat: &str) { let z = self.z; if self.r.m.near() { self.round(mat, x, y, r, z, z + h, 5, Some("Pit")); self.dot("LeadD", x, y, r * 2.4, z + 0.05, 6) } else if self.r.m.mid() { let k = r * 2.1; self.lid("LeadD", [x - k, y - k, x + k, y + k], z + h * 0.4) } }
    /// vent pipes and small cowls on a line, as the flats below have their bathrooms
    fn vents(&mut self, n: usize) {
        let q = inset(self.sec, 1.1);
        let f = self.uni(0.2, 0.8);
        for i in 0..n {
            let t = (i as f64 + self.uni(0.3, 0.7)) / n as f64;
            let (x, y) = if self.rowx { (q[0] + (q[2] - q[0]) * t, q[1] + (q[3] - q[1]) * f) } else { (q[0] + (q[2] - q[0]) * f, q[1] + (q[3] - q[1]) * t) };
            let (h, k) = (self.uni(0.5, 1.0), self.odd(0.35));
            if q[2] < q[0] || q[3] < q[1] || !self.free([x - 0.3, y - 0.3, x + 0.3, y + 0.3], 0.1) { continue }
            if k { self.mushroom(x, y, 0.36) } else { self.pipe(x, y, 0.09, h, if h > 0.8 { "LeadD" } else { "Lead" }) }
        }
    }
    /// a spun metal exhaust fan on a kerb
    fn mushroom(&mut self, x: f64, y: f64, r: f64) {
        let z = self.z;
        let k = r * 0.8;
        if self.r.m.l == 2 { if r > 0.6 { self.lid("Vent", [x - r, y - r, x + r, y + r], z + 0.8) } return }
        // a roof has one maker's fans: spun domes, or square hoods
        let hood = self.unit % 2 == 1;
        if self.r.m.l == 1 { self.point("Vent", x, y, r, z + 0.3, z + 0.4 + r * 0.6); return }
        if hood {
            let (t, h) = (r * 0.55, r * 0.55);
            let sq = |k: f64| rect(x - k, y - k, x + k, y + k);
            self.bx("VentD", [x - k, y - k, x + k, y + k], z, z + 0.36, "bt");
            self.r.m.loft("Vent", &sq(r), &sq(t), z + 0.34, z + 0.38 + h);
            self.lid("Vent", [x - t, y - t, x + t, y + t], z + 0.38 + h);
            return;
        }
        self.bx("VentD", [x - k, y - k, x + k, y + k], z, z + 0.34, "bt");
        let (a, b, c) = (ngon(x, y, r * 1.1, 8, 0.5), ngon(x, y, r, 8, 0.5), ngon(x, y, r * 0.42, 8, 0.5));
        self.r.m.loft("VentD", &a, &b, z + 0.36, z + 0.38 + r * 0.22);
        self.r.m.loft("Vent", &b, &c, z + 0.38 + r * 0.22, z + 0.38 + r * 0.55);
        self.dot("VentD", x, y, r * 0.42, z + 0.38 + r * 0.55, 8);
    }
    /// the turning onion of a works roof
    fn turbine(&mut self, x: f64, y: f64, r: f64) {
        let z = self.z;
        if self.r.m.l == 2 { return }
        if self.r.m.l == 1 { self.point("Lead", x, y, r, z + 0.3, z + 0.6 + r * 1.6); return }
        self.round("LeadD", x, y, r * 0.6, z, z + 0.45, 8, None);
        let ring = |k: f64| ngon(x, y, r * k, 8, 0.5);
        for (a, b, h0, h1) in [(0.7, 1.05, 0.45, 0.45 + r * 0.6), (1.05, 0.75, 0.45 + r * 0.6, 0.45 + r * 1.25), (0.75, 0.2, 0.45 + r * 1.25, 0.45 + r * 1.55)] { self.r.m.loft(if a > 1.0 { "Lead" } else { "Wire" }, &ring(a), &ring(b), z + h0, z + h1) }
        self.dot("Lead", x, y, r * 0.2, z + 0.45 + r * 1.55, 8);
    }
    fn dish(&mut self, x: f64, y: f64, r: f64, z: f64) {
        if self.r.m.l == 2 && r < 1.1 { return }
        let n = self.r.m.pick(10, 7, 5);
        // looks up to the south west, where the satellites stand
        let f = norm([-0.35, -0.72, 0.62]);
        let u = norm(cross([0.0, 0.0, 1.0], f));
        let v = cross(f, u);
        let c = [x, y, z + r * 0.75 + 0.35];
        let rim: Vec<V3> = (0..n).map(|i| { let t = 2.0 * PI * i as f64 / n as f64; add(c, add(mul(u, r * t.cos()), add(mul(v, r * t.sin()), mul(f, r * 0.26)))) }).collect();
        for i in 0..n { let (a, b) = (rim[i], rim[(i + 1) % n]); self.r.m.poly("CladW", &[c, a, b]); self.r.m.poly("Lead", &[sub(c, mul(f, 0.03)), b, a]) }
        if self.r.m.mid() { self.bx("LeadD", [x - 0.12, y - 0.02, x + 0.12, y + 0.22], z, c[2] - 0.05, "bt") }
        if self.r.m.near() {
            let tip = add(c, mul(f, r * 1.0));
            for i in [0, n / 3, 2 * n / 3] { let a = sub(tip, rim[i]); let ln = dot(a, a).sqrt(); let ax = norm(a); let sx = norm(cross(ax, f)); self.r.m.obox("Wire", rim[i], sx, cross(ax, sx), ax, 0.045, 0.045, ln, "bt") }
            self.bx("Fan", [tip[0] - 0.1, tip[1] - 0.1, tip[0] + 0.1, tip[1] + 0.1], tip[2] - 0.1, tip[2] + 0.12, "");
            self.bx("Stone", [x - r * 0.6, y - r * 0.5, x + r * 0.6, y + r * 0.7], z, z + 0.14, "b");
        }
    }
    /// an old television aerial, or a pole with a few whips
    fn aerial(&mut self, x: f64, y: f64, h: f64, z: f64) {
        if self.r.m.l > 0 { return }
        self.bx("Wire", [x - 0.04, y - 0.04, x + 0.04, y + 0.04], z, z + h, "b");
        let t = self.h(x, y, 35) * PI;
        let (ax, ay) = ([t.cos(), t.sin(), 0.0], [-t.sin(), t.cos(), 0.0]);
        for k in 0..2 { let zz = z + h - 0.15 - k as f64 * 0.7; self.r.m.obox("Wire", [x, y, zz], ax, ay, [0.0, 0.0, 1.0], 1.7, 0.05, 0.05, "b"); for i in 0..5 { let c = add([x, y, zz], mul(ax, -0.75 + 0.37 * i as f64)); self.r.m.obox("Wire", c, ax, ay, [0.0, 0.0, 1.0], 0.035, 1.3 - 0.16 * i as f64, 0.035, "b") } }
    }
    /// a lattice mast in red and white, guyed to the roof
    fn mast(&mut self, x: f64, y: f64, h: f64, z: f64) {
        let col = |i: usize| if i % 2 == 0 { "Orange" } else { "CladW" };
        let n = (h / 2.2).round() as usize;
        if self.r.m.l == 2 { self.bx("MastF", [x - 0.28, y - 0.28, x + 0.28, y + 0.28], z, z + h, "b"); return }
        for i in 0..n {
            let (a, b) = (z + h * i as f64 / n as f64, z + h * (i + 1) as f64 / n as f64);
            if self.r.m.l > 0 { let r = 0.13; self.bx(col(i), [x - r, y - r, x + r, y + r], a, b, "b"); continue }
            for (sx, sy) in [(-1.0, -1.0), (1.0, -1.0), (0.0, 1.0)] { let (px, py) = (x + sx * 0.28, y + sy * 0.28); self.bx(col(i), [px - 0.05, py - 0.05, px + 0.05, py + 0.05], a, b, "bt") }
            for k in 0..2 { let zz = a + (b - a) * (k as f64 + 0.5) / 2.0; self.bx(col(i), [x - 0.3, y - 0.31, x + 0.3, y - 0.25], zz, zz + 0.06, ""); self.bx(col(i), [x - 0.06, y - 0.28, x + 0.02, y + 0.28], zz + 0.3, zz + 0.36, "") }
        }
        if self.r.m.near() {
            for i in 0..3 { let t = 2.0 * PI * i as f64 / 3.0 + 0.5; let a = [x, y, z + h * 0.8]; let b = [cl(x + t.cos() * h * 0.45, self.r.x0, self.r.x1), cl(y + t.sin() * h * 0.45, self.r.y0, self.r.y1), self.z.min(z)]; let v = sub(b, a); let ax = norm(v); let sx = norm(cross(ax, [0.0, 0.0, 1.0])); self.r.m.obox("Wire", a, sx, cross(ax, sx), ax, 0.035, 0.035, dot(v, v).sqrt(), "bt") }
        }
    }
    /// phone company panels on poles along one side of something
    fn cells(&mut self, q: Box4, side: u8, z: f64) {
        if self.r.m.l > 0 { return }
        let w = dims(q, side)[0];
        for i in 0..3 {
            let p = loc(q, side, w * (0.2 + 0.3 * i as f64), 0.12, 0.0);
            self.bx("Wire", [p[0] - 0.05, p[1] - 0.05, p[0] + 0.05, p[1] + 0.05], z, z + 2.3, "b");
            let f = loc(q, side, w * (0.2 + 0.3 * i as f64), -0.08, 0.0);
            self.bx("CladW", [f[0] - 0.15, f[1] - 0.12, f[0] + 0.15, f[1] + 0.12], z + 0.3, z + 2.2, "");
        }
    }
    // ------------------------------------------------------------------ machines
    /// what turns in the top of a machine
    fn blades(&mut self, x: f64, y: f64, r: f64, z: f64) {
        if self.r.m.near() { self.dot("Fan", x, y, r, z + 0.02, 8); let k = r * 0.28; self.lid("FanM", [x - k, y - k, x + k, y + k], z + 0.04) }
        else if self.r.m.mid() { let k = r * 0.86; self.lid("Fan", [x - k, y - k, x + k, y + k], z + 0.03) }
    }
    /// a packaged cooling unit, its intake hood on `side`
    fn rtu(&mut self, q: Box4, side: u8, h: f64, paint: usize) {
        let z = self.z;
        let u = UNIT[paint];
        let [w, d] = dims(q, side);
        if !self.r.m.mid() { self.lump(u[1], u[1], q, z, z + h); return }
        let v = (d * 0.2).min(0.6);
        let (a, b) = (loc(q, side, 0.0, v, 0.0), loc(q, side, w, d, 0.0));
        let body = [a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1])];
        self.bx(u[0], body, z + 0.25, z + h, "bt");
        self.lid(u[0], body, z + h);
        if self.r.m.near() { self.bx("LeadD", inset(body, 0.12), z, z + 0.25, "bt") }
        let n = if d > 3.6 { 2 } else { 1 };
        for i in 0..n { let p = loc(q, side, w / 2.0, d - (d - v) * (0.24 + 0.36 * i as f64), 0.0); self.blades(p[0], p[1], (w * 0.36).min(d * 0.17).max(0.34), z + h) }
        let p = |x: f64, y: f64, k: f64| loc(q, side, x, y, z + k);
        let (x0, x1, t, l) = (w * 0.12, w * 0.88, h - 0.12, h * 0.42);
        self.r.m.quad(u[0], p(x0, 0.0, l), p(x1, 0.0, l), p(x1, v, t), p(x0, v, t));
        self.r.m.poly(u[0], &[p(x0, v, l), p(x0, 0.0, l), p(x0, v, t)]);
        self.r.m.poly(u[0], &[p(x1, 0.0, l), p(x1, v, l), p(x1, v, t)]);
        if self.r.m.near() {
            let s = loc(q, side, 0.0, v + (d - v) * 0.36, 0.0);
            self.lid("Grille", if side % 2 == 0 { [body[0], s[1] - 0.03, body[2], s[1] + 0.03] } else { [s[0] - 0.03, body[1], s[0] + 0.03, body[3]] }, z + h + 0.012);
            for k in 0..2u8 { let e = dims(body, k)[0]; self.face("Grille", body, k, e * 0.08, e * 0.40, z + 0.5, z + h - 0.25, 0.015); self.face("Grille", body, k, e * 0.68, e * 0.70, z + 0.25, z + h, 0.015) }
        }
    }
    /// an air cooled chiller: a long frame of dark coils under two rows of fans
    fn chiller(&mut self, q: Box4, h: f64, paint: usize) {
        let z = self.z;
        let u = UNIT[paint];
        let side = if q[2] - q[0] >= q[3] - q[1] { 0 } else { 1 };
        let [w, d] = dims(q, side);
        self.lump("Coil", if self.r.m.mid() { u[0] } else { u[2] }, q, z + 0.2, z + h);
        if !self.r.m.mid() { return }
        let n = (w / 1.25).round().max(2.0) as usize;
        let k = if d > 1.7 { 2 } else { 1 };
        for i in 0..n { for j in 0..k { let p = loc(q, side, w * (i as f64 + 0.5) / n as f64, d * (j as f64 + 0.5) / k as f64, 0.0); self.blades(p[0], p[1], (w / n as f64 * 0.41).min(d / k as f64 * 0.44), z + h) } }
        if self.r.m.near() {
            for i in 0..=n { let s = (w - 0.12) * i as f64 / n as f64; for f in [side, side + 2] { self.face(u[0], q, f, s, s + 0.12, z + 0.2, z + h, 0.02) } }
            for f in 0..4u8 { let l = dims(q, f)[0]; self.face(u[0], q, f, 0.0, l, z + h - 0.28, z + h, 0.03) }
        }
    }
    /// a small condenser, as a flat has
    fn condenser(&mut self, x: f64, y: f64, paint: usize) {
        let z = self.z;
        let q = [x - 0.46, y - 0.46, x + 0.46, y + 0.46];
        self.bx(UNIT[paint][0], q, z + 0.12, z + 0.95, "bt");
        self.lid(UNIT[paint][0], q, z + 0.95);
        self.blades(x, y, 0.36, z + 0.95);
        if self.r.m.near() { for s in 0..2u8 { self.face("Grille", q, s, 0.1, 0.82, z + 0.25, z + 0.85, 0.015) } }
    }
    /// condensers in a row on two rails
    fn condensers(&mut self, q: Box4, n: usize) {
        let x = q[2] - q[0] >= q[3] - q[1];
        let (c, l) = (mid(q), (q[2] - q[0]).max(q[3] - q[1]));
        let z = self.z;
        for s in [-0.3, 0.3] { self.bx(self.steel, if x { [q[0], c[1] + s - 0.05, q[2], c[1] + s + 0.05] } else { [c[0] + s - 0.05, q[1], c[0] + s + 0.05, q[3]] }, z, z + 0.12, "b") }
        let u = self.unit;
        if self.r.m.l == 2 { self.lid(UNIT[u][2], if x { [q[0], c[1] - 0.42, q[2], c[1] + 0.42] } else { [c[0] - 0.42, q[1], c[0] + 0.42, q[3]] }, z + 0.9); return }
        for i in 0..n { let t = l * ((i as f64 + 0.5) / n as f64 - 0.5); self.condenser(if x { c[0] + t } else { c[0] }, if x { c[1] } else { c[1] + t }, u) }
    }
    /// a square cooling tower: louvres below, a drum with its fan on top, on a steel frame
    fn tower(&mut self, q: Box4, h: f64) {
        let z = self.z;
        let u = UNIT[self.unit];
        let (c, r) = (mid(q), (q[2] - q[0]).min(q[3] - q[1]) * 0.36);
        if !self.r.m.mid() { self.bx(u[1], q, z, z + h, "b"); self.lid("Fan", [c[0] - r * 0.8, c[1] - r * 0.8, c[0] + r * 0.8, c[1] + r * 0.8], z + h + 0.45); return }
        self.bx(u[0], q, z + 0.45, z + h, "bt");
        self.lid(u[0], q, z + h);
        for s in 0..4u8 {
            let w = dims(q, s)[0];
            self.face("Coil", q, s, 0.1, w - 0.1, z + 0.65, z + h * 0.62, 0.02);
            if self.r.m.near() && s < 2 { for i in 0..4 { let k = z + 0.75 + (h * 0.62 - 0.75) * i as f64 / 4.0; self.face(u[0], q, s, 0.1, w - 0.1, k, k + 0.10, 0.06) } }
        }
        self.round(u[0], c[0], c[1], r, z + h, z + h + 0.55, self.r.m.pick(10, 6, 0), None);
        let n = self.r.m.pick(10, 6, 0);
        self.dot("Fan", c[0], c[1], r, z + h + if self.r.m.near() { 0.42 } else { 0.55 }, n);
        if self.r.m.near() {
            // the inside of the drum, and the motor on its beam
            let p = ngon(c[0], c[1], r - 0.01, 10, 0.5);
            for i in 0..10 { let (a, b) = (p[i], p[(i + 1) % 10]); self.r.m.quad("Grille", at(b, z + h + 0.4), at(a, z + h + 0.4), at(a, z + h + 0.55), at(b, z + h + 0.55)) }
            self.bx("FanM", [c[0] - r, c[1] - 0.07, c[0] + r, c[1] + 0.07], z + h + 0.44, z + h + 0.52, "");
            for s in [q[0] + 0.3, q[2] - 0.3] { self.bx(self.steel, [s - 0.12, q[1] - 0.3, s + 0.12, q[3] + 0.3], z, z + 0.45, "b") }
        }
    }
    /// the round kind: a pale bottle of fibreglass
    fn bottle(&mut self, x: f64, y: f64, r: f64, h: f64) {
        let z = self.z;
        let n = self.r.m.pick(12, 8, 5);
        let m = ["CladW", "TankSteel", "UnitA"][(self.h(x, 0.0, 36) * 3.0) as usize];
        if self.r.m.l == 2 { self.r.m.loft(m, &ngon(x, y, r, 5, 0.5), &ngon(x, y, r * 0.74, 5, 0.5), z, z + h); self.dot("Fan", x, y, r * 0.6, z + h + 0.02, 4); return }
        if self.r.m.near() { self.round("Coil", x, y, r * 0.9, z, z + 0.7, n, None); self.round(m, x, y, r * 1.02, z + h * 0.55, z + h * 0.55 + 0.1, n, None) }
        self.r.m.loft(m, &ngon(x, y, r, n, 0.5), &ngon(x, y, r, n, 0.5), z + if self.r.m.near() { 0.6 } else { 0.0 }, z + h * 0.7);
        self.r.m.loft(m, &ngon(x, y, r, n, 0.5), &ngon(x, y, r * 0.62, n, 0.5), z + h * 0.7, z + h);
        self.dot("Fan", x, y, r * 0.62, z + h, n);
        if self.r.m.near() { self.bx("FanM", [x - r * 0.62, y - 0.06, x + r * 0.62, y + 0.06], z + h, z + h + 0.08, "b") }
    }
    /// A run of square duct through these corners, on legs, with its joints.
    fn duct(&mut self, p: &[V2], z0: f64, s: f64, wrap: bool) {
        let z = self.z + z0;
        let (m, j) = if wrap { ("Wrap", "Wrap") } else { ("Duct", "DuctJ") };
        for w in p.windows(2) {
            let (a, b) = (w[0], w[1]);
            let l = (b[0] - a[0]).abs().max((b[1] - a[1]).abs());
            if l < 0.05 { continue }
            let q = [a[0].min(b[0]) - s / 2.0, a[1].min(b[1]) - s / 2.0, a[0].max(b[0]) + s / 2.0, a[1].max(b[1]) + s / 2.0];
            if self.r.m.l == 2 { if s > 0.5 { self.lid(m, q, z + s) } continue }
            self.bx(m, q, z, z + s, if z0 > 0.3 && self.r.m.near() { "" } else { "b" });
            if !self.r.m.near() { continue }
            let x = (b[0] - a[0]).abs() > (b[1] - a[1]).abs();
            let n = (l / 1.6).round() as usize;
            for i in 1..n.max(1) {
                let t = i as f64 / n as f64;
                let c = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
                let (g, k) = (0.05, s / 2.0 + 0.04);
                self.bx(j, if x { [c[0] - g, c[1] - k, c[0] + g, c[1] + k] } else { [c[0] - k, c[1] - g, c[0] + k, c[1] + g] }, z, z + s + 0.04, if x { "blr" } else { "bfk" });
                if z0 > 0.25 && i % 2 == 1 { let k = k * 0.9; self.bx(self.steel, if x { [c[0] - 0.05, c[1] - k, c[0] + 0.05, c[1] + k] } else { [c[0] - k, c[1] - 0.05, c[0] + k, c[1] + 0.05] }, self.z, z, "bt") }
            }
        }
    }
    /// pipes side by side on sleepers
    fn pipes(&mut self, a: V2, b: V2, n: usize, mat: &str) {
        if self.r.m.l == 2 { return }
        let c = [b[0], a[1]];
        let z = self.z + 0.3;
        for i in 0..n {
            let o = i as f64 * 0.32;
            for (p, q) in [(a, c), (c, b)] {
                let l = (q[0] - p[0]).abs().max((q[1] - p[1]).abs());
                if l < 0.1 { continue }
                let k = [p[0].min(q[0]) + o - 0.1, p[1].min(q[1]) + o - 0.1, p[0].max(q[0]) + o + 0.1, p[1].max(q[1]) + o + 0.1];
                self.bx(mat, k, z, z + 0.2, "b");
                if self.r.m.near() && i == 0 { let x = (q[0] - p[0]).abs() > 0.1; for t in 0..(l / 2.0) as usize { let u = (t as f64 + 0.5) * 2.0; let w = n as f64 * 0.32 + 0.1; self.bx("Board2", if x { [k[0] + u, k[1] - 0.1, k[0] + u + 0.14, k[1] + w] } else { [k[0] - 0.1, k[1] + u, k[0] + w, k[1] + u + 0.14] }, self.z, z, "b") } }
            }
        }
    }
    /// a louvred screen round machines, seen from both sides
    fn screen(&mut self, q: Box4, h: f64) {
        let (z, m) = (self.z, LOUV[self.louv]);
        let t = 0.14;
        let i = inset(q, t);
        for s in 0..4u8 {
            let (w, v) = (dims(q, s)[0], dims(i, s)[0]);
            // blades where the players look, a plain mix of blade and gap on the other sides
            self.face(if s > 1 { m[2] } else if self.r.m.near() { m[1] } else { m[0] }, q, s, 0.0, w, z + 0.2, z + h, 0.0);
            self.r.m.quad(m[if self.r.m.near() && s > 1 { 1 } else { 2 }], loc(i, s, v, 0.0, z + 0.05), loc(i, s, 0.0, 0.0, z + 0.05), loc(i, s, 0.0, 0.0, z + h), loc(i, s, v, 0.0, z + h));
            if self.r.m.near() {
                let n = ((h - 0.2) / 0.36) as usize;
                for k in 0..n {
                    let a = z + 0.24 + k as f64 * 0.36;
                    // a blade: a strip leaning out at its foot, on the outside where players look and on the inside where they look in
                    if s < 2 { self.r.m.quad(m[0], loc(q, s, 0.0, -0.09, a), loc(q, s, w, -0.09, a), loc(q, s, w, -0.01, a + 0.24), loc(q, s, 0.0, -0.01, a + 0.24)) }
                    else { self.r.m.quad(m[0], loc(i, s, v, 0.02, a), loc(i, s, 0.0, 0.02, a), loc(i, s, 0.0, 0.02, a + 0.22), loc(i, s, v, 0.02, a + 0.22)) }
                }
            }
        }
        for s in [[q[0], q[1], q[2], q[1] + t], [q[0], q[3] - t, q[2], q[3]], [q[0], q[1] + t, q[0] + t, q[3] - t], [q[2] - t, q[1] + t, q[2], q[3] - t]] { if self.r.m.near() { self.bx(m[0], inset(s, -0.04), z + h - 0.05, z + h + 0.1, "b") } else if self.r.m.mid() { self.lid(m[0], s, z + h) } }
    }
    // ------------------------------------------------------------------ people
    fn lines(&mut self, q: Box4) {
        // washing on lines between two T posts
        let x = q[2] - q[0] >= q[3] - q[1];
        let z = self.z;
        let l = (q[2] - q[0]).max(q[3] - q[1]);
        let at_ = |t: f64, s: f64| if x { [q[0] + t, (q[1] + q[3]) / 2.0 + s] } else { [(q[0] + q[2]) / 2.0 + s, q[1] + t] };
        for t in [0.1, l - 0.1] { let p = at_(t, 0.0); self.bx("Wire", [p[0] - 0.07, p[1] - 0.07, p[0] + 0.07, p[1] + 0.07], z, z + 2.0, "b"); let (a, b) = (at_(t - 0.04, -0.9), at_(t + 0.04, 0.9)); self.bx("Wire", [a[0], a[1], b[0], b[1]], z + 1.92, z + 2.0, "b") }
        for k in 0..3 {
            let s = -0.8 + 0.8 * k as f64;
            let (a, b) = (at_(0.1, s - 0.02), at_(l - 0.1, s + 0.02));
            self.bx("Wire", [a[0], a[1], b[0], b[1]], z + 1.95, z + 1.98, "b");
            let mut t = self.uni(0.3, 0.9);
            while t < l - 0.9 {
                let w = self.uni(0.5, 1.5).min(l - 0.3 - t);
                let (h, m, gap) = (self.uni(0.6, 1.1), self.one(&["Cloth0", "Cloth0", "Cloth1", "Cloth2", "Cloth3", "Cloth4"]), self.uni(0.1, 0.9));
                if self.r.m.mid() { let (a, b) = (at_(t, s), at_(t + w, s)); let (p, q) = ([at(a, z + 1.93 - h), at(b, z + 1.93 - h)], [at(b, z + 1.93), at(a, z + 1.93)]); self.r.m.quad(m, p[0], p[1], q[0], q[1]); self.r.m.quad(m, p[1], p[0], q[1], q[0]) }
                t += w + gap;
            }
        }
    }
    fn chair(&mut self, x: f64, y: f64, t: f64, mat: &str) {
        if !self.r.m.near() { if self.r.m.mid() { let z = self.z + 0.5; self.lid(mat, [x - 0.3, y - 0.3, x + 0.3, y + 0.3], z) } return }
        let (a, b) = ([t.cos(), t.sin(), 0.0], [-t.sin(), t.cos(), 0.0]);
        let z = self.z;
        self.r.m.obox(mat, [x, y, z + 0.32], a, b, [0.0, 0.0, 1.0], 0.55, 0.55, 0.12, "b");
        let c = add([x, y, z + 0.36], mul(b, 0.3));
        let up = norm([-t.sin() * 0.35, t.cos() * 0.35, 1.0]);
        self.r.m.obox(mat, c, a, cross(up, a), up, 0.55, 0.12, 0.6, "b");
    }
    fn pot(&mut self, x: f64, y: f64, r: f64) {
        let z = self.z;
        let (m, g) = (if self.h(x, y, 37) < 0.6 { "Pot" } else { "PotG" }, if self.h(x, y, 38) < 0.5 { "Green" } else { "Green2" });
        if self.r.m.near() { self.r.m.loft(m, &ngon(x, y, r * 0.7, 6, 0.0), &ngon(x, y, r, 6, 0.0), z, z + 0.5); self.dot("Earth", x, y, r, z + 0.48, 6) }
        let h = 0.5 + 0.7 * self.h(x, y, 39);
        self.tuft(x, y, z + 0.4, r * 1.35, h, g);
    }
    /// a small plant: round near, a green point at the middle level, nothing far off
    fn tuft(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64, mat: &str) {
        if self.r.m.near() { return self.r.bush(x, y, z, r, h, mat, 6) }
        if self.r.m.mid() { self.point(mat, x, y, r, z, z + h) }
    }
    /// four sides rising to a point: what a small round thing is from afar
    fn point(&mut self, mat: &str, x: f64, y: f64, r: f64, z0: f64, z1: f64) {
        let c = [[x - r, y - r, z0], [x + r, y - r, z0], [x + r, y + r, z0], [x - r, y + r, z0]];
        for i in 0..4 { self.r.m.poly(mat, &[c[i], c[(i + 1) % 4], [x, y, z1]]) }
    }
    /// a deck of boards with somewhere to sit; the rail stands where the roof drops
    fn deck(&mut self, q: Box4, weathered: bool) {
        let t = if weathered { ["Grey0", "Grey1", "Grey2", "GreyS"] } else { ["Board0", "Board1", "Board2", "BoardS"] };
        let z = self.z;
        let (w, d) = (q[2] - q[0], q[3] - q[1]);
        if self.r.m.mid() { self.bx(t[3], q, z, z + 0.22, "bt") }
        self.lid(if self.r.m.near() { t[3] } else { t[2] }, q, z + 0.22);
        if self.r.m.near() {
            let x = w > d;
            let l = if x { d } else { w };
            let n = (l / 0.42).round() as usize;
            for i in 0..n { let (a, b) = (l * i as f64 / n as f64 + 0.02, l * (i + 1) as f64 / n as f64 - 0.02); let m = t[(self.h(i as f64, q[0], 40) * 3.0) as usize]; self.lid(m, if x { [q[0], q[1] + a, q[2], q[1] + b] } else { [q[0] + a, q[1], q[0] + b, q[3]] }, z + 0.235) }
            for (a, b) in [([q[0], q[1]], [q[2], q[1] + 0.08]), ([q[2] - 0.08, q[1]], [q[2], q[3]])] {
                self.bx(t[2], [a[0], a[1], b[0], b[1]], z + 1.0, z + 1.1, "");
                self.bx(t[2], [a[0], a[1], b[0], b[1]], z + 0.6, z + 0.66, "");
                let l = (b[0] - a[0]).max(b[1] - a[1]);
                let n = (l / 1.5).round().max(1.0) as usize;
                for i in 0..=n { let s = (l - 0.1) * i as f64 / n as f64; let c = if b[0] - a[0] > b[1] - a[1] { [a[0] + s, a[1]] } else { [a[0], a[1] + s] }; self.bx(t[2], [c[0], c[1], c[0] + 0.1, c[1] + 0.1], z + 0.2, z + 1.0, "bt") }
            }
        }
        let was = self.z;
        self.z += 0.22;
        self.sit(inset(q, 0.35));
        self.z = was;
    }
    /// a few chairs, perhaps a table under a parasol, and pots along the back
    fn sit(&mut self, q: Box4) {
        let (w, d) = (q[2] - q[0], q[3] - q[1]);
        if w < 1.4 || d < 1.4 { return }
        let c = [self.uni(0.35, 0.6), self.uni(0.35, 0.6)];
        let (x, y) = (q[0] + w * c[0], q[1] + d * c[1]);
        let (sun, m) = (self.odd(0.55), self.one(&["Cloth0", "Cloth1", "Cloth2", "Cloth4", "Grey1"]));
        let (sa, sb) = self.one(&PARASOL);
        if w > 2.4 && d > 2.4 {
            if self.r.m.near() { let z = self.z; self.round("Board2", x, y, 0.5, z + 0.62, z + 0.7, 8, Some("Board1")); self.bx("LeadD", [x - 0.05, y - 0.05, x + 0.05, y + 0.05], z, z + 0.62, "bt") }
            if sun { self.lift(|r| r.parasol(x, y, 1.35, sa, sb)) }
            let k = self.r.rnd.below(3) + 2;
            for i in 0..k { let t = 2.0 * PI * i as f64 / k as f64 + c[0]; self.chair(x + t.cos() * 0.95, y + t.sin() * 0.95, t - PI / 2.0, m) }
        } else { for i in 0..2 { let s = (i as f64 - 0.5) * 0.95; self.chair(x + if w > d { s } else { 0.0 }, y + if w > d { 0.0 } else { s }, 0.4, m) } }
        let k = cl((w + d) / 2.2, 1.0, 6.0) as usize;
        for i in 0..k { let f = (i as f64 + 0.5) / k as f64 * (w + d); let r = self.uni(0.26, 0.42); let p = if f < w { [q[0] + f, q[3] - 0.15] } else { [q[0] + 0.15, q[3] - (f - w)] }; self.pot(p[0], p[1], r) }
    }
    /// a pigeon loft: boxes under a lean-to, a wire flight cage in front
    fn coop(&mut self, q: Box4) {
        let z = self.z;
        let m = ["CoopG", "CoopB", "CoopY", "Grey1"][(self.h(q[0], q[1], 42) * 4.0) as usize];
        let c = q[0] + (q[2] - q[0]) * 0.62;
        let hut = [q[0], q[1], c, q[3]];
        let p = |x: f64, y: f64, h: f64| [x, y, z + h];
        let [a, b, e, f] = hut;
        // the hut: its roof falls to the north
        self.r.m.quad(m, p(a, b, 0.0), p(e, b, 0.0), p(e, b, 2.3), p(a, b, 2.3));
        self.r.m.quad(m, p(e, f, 0.0), p(a, f, 0.0), p(a, f, 1.8), p(e, f, 1.8));
        self.r.m.quad(m, p(e, b, 0.0), p(e, f, 0.0), p(e, f, 1.8), p(e, b, 2.3));
        self.r.m.quad(m, p(a, f, 0.0), p(a, b, 0.0), p(a, b, 2.3), p(a, f, 1.8));
        self.r.m.quad("TarQ", p(a - 0.12, b - 0.2, 2.34), p(e + 0.12, b - 0.2, 2.34), p(e + 0.12, f + 0.1, 1.82), p(a - 0.12, f + 0.1, 1.82));
        let cage = [c, q[1] + 0.2, q[2], q[3] - 0.2];
        if self.r.m.l == 2 { self.lid("CageF", cage, z + 1.0); return }
        if !self.r.m.near() { self.bx("CageF", cage, z, z + 1.7, "bl"); return }
        for i in 0..3 { for j in 0..2 { let u = 0.25 + i as f64 * ((e - a - 0.5) / 3.0); self.face("Pit", hut, 0, u, u + (e - a - 0.5) / 3.0 - 0.18, z + 0.5 + 0.85 * j as f64, z + 1.1 + 0.85 * j as f64, 0.02) } }
        self.bx("Box", inset(cage, 0.03), z, z + 0.35, "b");
        for k in 0..5 { let x = cage[0] + (cage[2] - cage[0]) * k as f64 / 4.0; for y in [cage[1], cage[3]] { self.bx("Grey1", [x - 0.05, y - 0.05, x + 0.05, y + 0.05], z, z + 1.8, "b") } self.bx("Wire", [x - 0.03, cage[1], x + 0.03, cage[3]], z + 1.75, z + 1.82, "") }
        for y in [cage[1], (cage[1] + cage[3]) / 2.0, cage[3]] { for h in [0.9, 1.75] { self.bx("Wire", [cage[0], y - 0.03, cage[2], y + 0.03], z + h, z + h + 0.07, "") } }
    }
    /// a roof of low growing plants in trays, in a gravel margin
    fn sedum(&mut self, q: Box4) {
        self.flat("SedE", q, 11);
        let i = inset(q, 0.45);
        let z = self.lay(11) + 0.12;
        if self.r.m.mid() { self.bx("Lead", i, self.z, z, "bt") }
        self.lid("Sed0", i, z);
        let (w, d) = (i[2] - i[0], i[3] - i[1]);
        if self.r.m.l == 2 { return }
        // the kinds grow in drifts
        let n = cl(w * d / 7.0, 3.0, 12.0) as usize;
        for k in 0..n {
            let (a, b, r, o) = (self.h(k as f64, q[0], 43), self.h(k as f64, q[1], 44), 0.7 + self.h(k as f64, w, 45) * w.min(d) * 0.28, 0.7 + self.h(k as f64, d, 46) * 0.8);
            self.spill(["Sed1", "Sed2", "Sed3", "Sed1", "Sed2", "Sed4"][k % 6], i, z + 0.012 * (k + 1) as f64, [i[0] + w * a, i[1] + d * b, r * o, r / o], self.r.m.pick(12, 7, 0), k as u64);
        }
    }
    /// the staff terrace: slabs, a hedge in boxes, tables
    fn terrace_small(&mut self, q: Box4) {
        let (w, d) = (q[2] - q[0], q[3] - q[1]);
        let z = self.z;
        let s = &SKINS[PAV];
        self.flat(s.e, inset(q, -0.12), 11);
        self.flat(s.t[1], q, 12);
        if self.r.m.near() {
            for i in 1..(w / 1.2) as usize { let x = q[0] + w * i as f64 / ((w / 1.2) as usize) as f64; self.flat(s.s, [x - 0.03, q[1], x + 0.03, q[3]], 13) }
            for i in 1..(d / 1.2) as usize { let y = q[1] + d * i as f64 / ((d / 1.2) as usize) as f64; self.flat(s.s, [q[0], y - 0.03, q[2], y + 0.03], 13) }
        }
        // the boxes stand on the two far sides
        for b in [[q[0], q[3] - 0.7, q[2], q[3]], [q[0], q[1], q[0] + 0.7, q[3] - 0.9]] {
            let l = (b[2] - b[0]).max(b[3] - b[1]);
            let x = b[2] - b[0] > b[3] - b[1];
            if self.r.m.l == 2 { self.lid("Green", b, z + 0.9) } else { self.bx("PotG", b, z, z + 0.55, "b") }
            let n = (l / 1.0).round().max(1.0) as usize;
            for i in 0..n { let t = l * (i as f64 + 0.5) / n as f64; let r = self.uni(0.42, 0.55); let g = if i % 3 == 1 { "Green2" } else { "Green" }; let p = if x { [b[0] + t, b[1] + 0.35] } else { [b[0] + 0.35, b[1] + t] }; let h = 0.5 + 0.35 * self.h(p[0], p[1], 45); self.tuft(p[0], p[1], z + 0.5, r, h, g) }
        }
        let i = [q[0] + 0.9, q[1] + 0.2, q[2] - 0.2, q[3] - 0.9];
        let (n, k) = (cl((i[2] - i[0]) / 3.2, 1.0, 3.0) as usize, cl((i[3] - i[1]) / 3.2, 1.0, 2.0) as usize);
        let (a, b) = self.one(&PARASOL);
        for u in 0..n { for v in 0..k { let (x, y) = (i[0] + (i[2] - i[0]) * (u as f64 + 0.5) / n as f64, i[1] + (i[3] - i[1]) * (v as f64 + 0.5) / k as f64); let sun = (u + v) % 2 == 0; self.lift(|r| r.table(x, y, sun, a, b)) } }
    }
    /// window cleaners: a pair of rails round the roof and the carriage that rides them
    fn rig(&mut self) {
        let k = cl(self.r.s * 0.055, 0.8, 1.6);
        let q = inset(self.sec, k);
        let (w, d) = (q[2] - q[0], q[3] - q[1]);
        if w < 8.0 || d < 8.0 { return }
        let paint = self.one(&["CladW", "Yellow", "UnitB", "TankSteel", "UnitA"]);
        if self.r.m.mid() { for g in [0.0, 1.3] {
            let i = inset(q, g);
            for s in [[i[0], i[1], i[2], i[1] + 0.12], [i[0], i[3] - 0.12, i[2], i[3]], [i[0], i[1], i[0] + 0.12, i[3]], [i[2] - 0.12, i[1], i[2], i[3]]] { self.flat("RigRail", s, 13) }
        } }
        // on concrete pads
        if self.r.m.near() { for s in 0..4u8 { let l = dims(q, s)[0]; let n = (l / 2.4) as usize; for i in 0..n { let u = 1.9 + (l - 3.8) * (i as f64 + 0.5) / n as f64; let (a, b) = (loc(q, s, u - 0.2, -0.15, 0.0), loc(q, s, u + 0.2, 1.45, 0.0)); self.flat("RigPad", [a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1])], 12) } } }
        let t = self.uni(0.25, 0.7);
        let on_east = self.odd(0.5);
        let z = self.z;
        let (c, box_) = if on_east { let y = q[1] + d * t; ([q[2] - 0.65, y], [q[2] - 1.5, y - 1.5, q[2] + 0.2, y + 1.5]) } else { let x = q[0] + w * t; ([x, q[1] + 0.65], [x - 1.5, q[1] - 0.2, x + 1.5, q[1] + 1.5]) };
        self.used.push(box_);
        self.lump(paint, paint, box_, z + 0.35, z + 1.5);
        if self.r.m.mid() { self.bx("Steel", [c[0] - 0.4, c[1] - 0.4, c[0] + 0.4, c[1] + 0.4], z + 1.5, z + 2.3, "b") }
        // two booms reach over the edge, with the cradle's ropes
        for s in [-1.05, 1.05] {
            let l = k + 1.0;
            let b = if on_east { [c[0] - 0.6, c[1] + s - 0.11, c[0] + l, c[1] + s + 0.11] } else { [c[0] + s - 0.11, c[1] - l, c[0] + s + 0.11, c[1] + 0.6] };
            self.bx(paint, b, z + 2.15, z + 2.4, "");
        }
        if self.r.m.near() { self.bx("Steel", inset(box_, 0.2), z + 0.05, z + 0.35, "b"); self.face("Fan", box_, if on_east { 0 } else { 1 }, 0.3, 1.3, z + 0.6, z + 1.3, 0.02) }
    }
    /// a few sun panels tilted to the south
    fn pv(&mut self, q: Box4) {
        let z = self.z;
        let k = 1.max(((q[3] - q[1]) / 1.9) as i64);
        let n = 1.max(((q[2] - q[0]) / 1.05) as i64);
        let p = (q[3] - q[1]) / k as f64;
        for i in 0..k {
            let (y0, y1) = (q[1] + p * i as f64, q[1] + p * i as f64 + p.min(1.9) - 0.4);
            let v = |x: f64, t: f64, o: f64| [x, y0 + (y1 - y0) * t, z + 0.3 + 0.55 * t + o];
            self.r.m.quad(if self.r.m.near() { "Lead" } else { "CellF" }, v(q[0], 0.0, 0.0), v(q[2], 0.0, 0.0), v(q[2], 1.0, 0.0), v(q[0], 1.0, 0.0));
            if !self.r.m.mid() { continue }
            self.r.m.quad("LeadD", v(q[2], 1.0, -0.03), v(q[2], 0.0, -0.03), v(q[0], 0.0, -0.03), v(q[0], 1.0, -0.03));
            if self.r.m.near() { for j in 0..n { let w = (q[2] - q[0]) / n as f64; let (a, b) = (q[0] + w * j as f64 + 0.035, q[0] + w * (j + 1) as f64 - 0.035); self.r.m.quad("Cell", v(a, 0.03, 0.015), v(b, 0.03, 0.015), v(b, 0.97, 0.015), v(a, 0.97, 0.015)); if j % 2 == 0 { self.bx("LeadD", [a, y1 - 0.08, a + 0.07, y1], z, z + 0.82, "bt") } } }
        }
    }
    /// a works chimney
    fn stack(&mut self, x: f64, y: f64, r: f64, h: f64) {
        let z = self.z;
        let n = self.r.m.pick(12, 8, 5);
        let b = if self.wall.starts_with("Brick") { self.wall } else { "BrickBrown" };
        self.r.m.loft(b, &ngon(x, y, r, n, 0.5), &ngon(x, y, r * 0.68, n, 0.5), z, z + h);
        self.dot("Pit", x, y, r * 0.68, z + h, n);
        if self.r.m.mid() { self.round("Stone", x, y, r * 0.80, z + h - 0.9, z + h - 0.45, n, Some("Stone")); }
        if self.r.m.near() { self.round("Stone", x, y, r * 0.78, z + h - 0.12, z + h + 0.08, n, Some("Stone")); self.dot("Pit", x, y, r * 0.55, z + h + 0.1, n); self.round("LeadD", x, y, r * 0.86, z + h * 0.45, z + h * 0.45 + 0.12, n, None) }
    }
    /// a dust collector: a drum over a cone, its duct bending in from the roof
    fn cyclone(&mut self, x: f64, y: f64, r: f64) {
        let z = self.z;
        let n = self.r.m.pick(12, 8, 5);
        if self.r.m.l == 2 { self.round("Duct", x, y, r, z + 1.4, z + 4.4, n, Some("DuctJ")); self.bx("DuctJ", [x + r * 0.7, y + r * 0.35, x + r * 0.9 + 1.2, y + r], z, z + 3.9, "b"); return }
        self.r.m.loft("Duct", &ngon(x, y, r * 0.2, n, 0.5), &ngon(x, y, r, n, 0.5), z + 0.9, z + 2.6);
        self.round("Duct", x, y, r, z + 2.6, z + 4.1, n, None);
        self.r.m.loft("DuctJ", &ngon(x, y, r, n, 0.5), &ngon(x, y, r * 0.35, n, 0.5), z + 4.1, z + 4.5);
        self.round("Duct", x, y, r * 0.35, z + 4.5, z + 5.2, n, Some("Fan"));
        if self.r.m.mid() { for (sx, sy) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] { let (px, py) = (x + sx * r * 0.75, y + sy * r * 0.75); self.bx(self.steel, [px - 0.1, py - 0.1, px + 0.1, py + 0.1], z, z + 2.8, "bt") } }
        self.bx("DuctJ", [x - r * 0.9, y + r * 0.35, x + r * 0.9 + 1.2, y + r], z + 3.2, z + 3.9, "");
        self.bx("DuctJ", [x + r * 0.9 + 0.6, y + r * 0.35, x + r * 0.9 + 1.2, y + r], z, z + 3.3, "bt");
    }
    // ------------------------------------------------------------------ groups
    /// a stair house, with the lift's taller house against it where the building is big enough, perhaps a tank on that
    fn stairs(&mut self, at_: V2, h: f64, lift: bool, tank: bool) -> Option<Box4> {
        let a = area(self.sec);
        let (sw, sd) = (self.uni(2.5, 3.2), self.uni(3.4, 4.8 + cl(a * 0.002, 0.0, 1.6)));
        let (lw, ld, lh) = (self.uni(2.9, 3.8), sd * self.uni(0.72, 1.0), h + self.uni(1.1, 2.0));
        let (door, flip, turn) = (self.r.rnd.below(2) as u8, self.odd(0.5), self.odd(0.5));
        let tops: &[&'static str] = &["Tar0", "Sil0", "SilE", "Red0", "Zin0", "Bro0", "Sla0"];
        let (t1, t2) = (self.one(tops), self.one(tops));
        let w = if lift { sw + lw } else { sw };
        let q = if turn { self.put(sd, w, at_[0], at_[1], 0) } else { self.put(w, sd, at_[0], at_[1], 0) }?;
        if !lift { self.house(q, h, t1, door); return Some(q) }
        let (s, l) = if turn {
            if flip { ([q[0], q[1], q[2], q[1] + sw], [q[2] - ld, q[1] + sw, q[2], q[3]]) } else { ([q[0], q[3] - sw, q[2], q[3]], [q[2] - ld, q[1], q[2], q[3] - sw]) }
        } else if flip { ([q[0], q[1], q[0] + sw, q[3]], [q[0] + sw, q[3] - ld, q[2], q[3]]) } else { ([q[2] - sw, q[1], q[2], q[3]], [q[0], q[3] - ld, q[2] - sw, q[3]]) };
        self.house(s, h, t1, door);
        self.house(l, lh, t2, door ^ 1);
        let c = mid(l);
        let zt = self.z + lh + 0.12;
        let r = (l[2] - l[0]).min(l[3] - l[1]) * 0.42;
        if tank { let (th, leg) = (self.uni(2.3, 3.1), self.uni(0.8, 1.6)); self.water(c[0], c[1], r, th, leg, zt) }
        else {
            // what stands on a lift house: a mast, a vent, nothing
            let k = if self.wall.starts_with("Clad") || self.wall.starts_with("Render") { self.one(&[2, 3, 3, 4, 4, 2]) } else { self.r.rnd.below(5) };
            let (hm, r) = (self.uni(5.0, 8.5), self.uni(0.7, 1.1));
            match k { 0 => self.mast(c[0], c[1], hm, zt), 1 => self.aerial(c[0], c[1], 3.4, zt), 4 => self.dish(c[0], c[1], r, zt), 2 => { let was = self.z; self.z = zt; self.mushroom(c[0], c[1], 0.5); self.z = was } _ => self.cells(l, 0, zt) }
        }
        Some(q)
    }
    /// One kind of small skylight, one to six of them in order.
    fn rooflights(&mut self, fx: f64, fy: f64, big: f64) -> Option<Box4> {
        let k = self.r.rnd.below(5);
        let n = cl(self.uni(1.0, 1.6) + big / 160.0, 1.0, 4.0) as usize;
        let (l, b, h) = match k {
            0 => { let s = self.uni(1.5, 2.4); (s, s, s * 0.55) }                   // pyramids
            1 => (self.uni(3.0, 5.0), self.uni(1.7, 2.3), 1.0),                      // ridges
            2 => (self.uni(2.4, 4.2), self.uni(1.8, 2.6), self.uni(1.2, 1.8)),       // studio lights
            3 => { let s = self.uni(1.2, 1.6); (s, s, 0.0) }                         // domes
            _ => (self.uni(1.6, 2.2), self.uni(2.6, 3.8), 0.9),
        };
        let two = n > 1 && self.odd(0.4) && k != 1;
        let (nx, ny) = if two { (n, 2) } else { (n, 1) };
        let g = self.uni(0.8, 1.5);
        let q = self.row(nx as f64 * (l + g) - g, ny as f64 * (b + g) - g, fx, fy, false)?;
        let side = if self.rowx { 0 } else { 1 };
        for i in 0..nx { for j in 0..ny {
            let (u, v) = (i as f64 * (l + g), j as f64 * (b + g));
            let (p, r) = (loc(q, side, u, v, 0.0), loc(q, side, u + l, v + b, 0.0));
            let c = [p[0].min(r[0]), p[1].min(r[1]), p[0].max(r[0]), p[1].max(r[1])];
            match k { 0 => self.ridge(c, 0.4, 0.4 + h, 99.0), 1 | 4 => self.ridge(c, 0.45, 0.45 + h, if n % 2 == 0 { 0.7 } else { 0.0 }), 2 => { let w = self.wall; self.tooth(c, side, 0.5, 0.5 + h, 1.0, if w.starts_with("Brick") { "LeadD" } else { w }, "Zin0") }, _ => self.dome(c) }
        } }
        Some(q)
    }
    /// packaged units side by side, a duct behind them with a branch to each
    fn units(&mut self, q: Box4, n: usize, h: f64, paint: usize) {
        let x = q[2] - q[0] >= q[3] - q[1];
        let side = if x { 0 } else { 1 };
        let [l, d] = dims(q, side);
        let ds = 0.6;
        let ud = d - ds - 0.7;
        let w = l / n as f64;
        let uw = (w - 0.8).min(2.4);
        if self.r.m.l == 2 && n > 1 {
            let (z, u) = (self.z, UNIT[paint][1]);
            let cut = |a: f64, b: f64| { let (a, b) = (loc(q, side, a, 0.0, 0.0), loc(q, side, b, ud, 0.0)); [a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1])] };
            let all = cut((w - uw) / 2.0, l - (w - uw) / 2.0);
            self.bx(u, all, z, z + h, "bt");
            self.lid("Coil", all, z + h - 0.3);
            for i in 0..n { let c = w * (i as f64 + 0.5); self.lid(u, cut(c - uw / 2.0, c + uw / 2.0), z + h) }
        }
        for i in 0..n {
            if self.r.m.l == 2 && n > 1 { break }
            let u = w * (i as f64 + 0.5);
            let (a, b) = (loc(q, side, u - uw / 2.0, 0.0, 0.0), loc(q, side, u + uw / 2.0, ud, 0.0));
            let c = [a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1])];
            self.rtu(c, side, h, paint);
            let (a, b) = (loc(q, side, u, ud - 0.05, 0.0), loc(q, side, u, d - ds, 0.0));
            if self.r.m.near() { self.duct(&[[a[0], a[1]], [b[0], b[1]]], 0.45, 0.5, false) }
            else { let (g, z) = (0.25, self.z); self.bx("Duct", if x { [a[0] - g, a[1], a[0] + g, b[1]] } else { [b[0].min(a[0]), a[1] - g, a[0].max(b[0]), a[1] + g] }, z + 0.45, z + 0.95, if x { "bfk" } else { "blr" }) }
        }
        let (a, b) = (loc(q, side, w * 0.5 - 0.3, d - ds / 2.0, 0.0), loc(q, side, l - w * 0.5 + 0.3, d - ds / 2.0, 0.0));
        if n > 1 { self.duct(&[[a[0], a[1]], [b[0], b[1]]], 0.4, ds, false) }
    }
    /// exhaust fans in a line over one low duct
    fn fanrow(&mut self, q: Box4, n: usize, r: f64) {
        let x = q[2] - q[0] >= q[3] - q[1];
        let c = mid(q);
        let l = (q[2] - q[0]).max(q[3] - q[1]);
        for i in 0..n { let t = l * ((i as f64 + 0.5) / n as f64 - 0.5); self.mushroom(if x { c[0] + t } else { c[0] }, if x { c[1] } else { c[1] + t }, r) }
        if self.r.m.l == 2 { let c = inset(q, 0.12); self.lid("Vent", c, self.z + 0.5) } else { self.flat(SKINS[self.skin].p, q, 8) }
    }
    fn chimneys(&mut self, n: usize) {
        // far off a small roof keeps them all, a large one a few tall ones
        let small = self.r.w * self.r.d < 260.0;
        for i in 0..n {
            let (a, b, h) = (self.uni(0.6, 0.85), self.uni(1.0, 2.4), self.uni(1.1, 2.3));
            let (west, f) = (self.odd(0.5), self.uni(0.05, 0.95));
            let q = if west { self.put(a, b, 0.0, f, 1) } else { self.put(b, a, f, 1.0, 1) };
            if let Some(q) = q { if self.r.m.mid() || small || h > 1.8 && self.few(0, 1) { self.chimney(q, h) } } else if i > 3 { break }
        }
    }
    /// something people do up here: 0 deck, 1 washing, 2 a rug and chairs, 3 a pigeon loft
    fn people(&mut self, what: usize, fx: f64, fy: f64) -> Option<Box4> {
        let a = area(self.sec);
        match what {
            0 => { let (w, d) = (self.uni(3.0, 4.2 + cl(a / 90.0, 0.0, 2.6)), self.uni(2.8, 3.6 + cl(a / 150.0, 0.0, 1.6))); let q = self.row(w, d, fx, fy, false)?; let g = self.odd(0.4); self.deck(q, g); Some(q) }
            1 => { let l = self.uni(4.0, 6.5); let q = self.row(l, 2.0, fx, fy, false)?; self.lines(q); Some(q) }
            2 => { let q = self.put(3.4, 3.0, fx, fy, 0)?; let m = self.one(&["Rug", "RugB", "Grey1"]); self.flat(m, inset(q, 0.2), 11); self.sit(q); Some(q) }
            _ => { let q = self.put(4.0, 2.3, fx, fy, 0)?; self.coop(q); Some(q) }
        }
    }
    /// The middle of the largest bare place, and how far it reaches.
    fn gap(&self) -> (f64, f64, f64) {
        let s = self.sec;
        let mut best = (0.5, 0.5, 0.0);
        for i in 1..12 { for j in 1..12 {
            let (fx, fy) = (i as f64 / 12.0, j as f64 / 12.0);
            let (x, y) = (s[0] + (s[2] - s[0]) * fx, s[1] + (s[3] - s[1]) * fy);
            let edge = (x - s[0]).min(s[2] - x).min(y - s[1]).min(s[3] - y) * 1.15;
            let r = self.used.iter().fold(edge, |r, u| r.min((u[0] - x).max(x - u[2]).max(0.0).hypot((u[1] - y).max(y - u[3]).max(0.0))));
            if r > best.2 { best = (fx, fy, r) }
        } }
        best
    }
    /// Things for the bare places a large roof is left with, each once, until none is wider than `wide` metres.
    fn fill(&mut self, kinds: &[u8], wide: f64, way: Option<Box4>, pad: &str) {
        let mut left = kinds.to_vec();
        let a = area(self.sec);
        for _ in 0..5 {
            let (fx, fy, r) = self.gap();
            if r < wide || left.is_empty() { break }
            let k = left.remove(self.r.rnd.below(left.len().min(3)));
            let n = 2 + self.r.rnd.below(3);
            let q = match k {
                0 => self.rooflights(fx, fy, a),
                1 => { let q = self.row(n as f64 * 1.2, 1.0, fx, fy, false); if let Some(q) = q { self.condensers(q, n) } q }
                2 => { let q = self.row(n as f64 * 1.7 + 1.7, 1.3, fx, fy, false); if let Some(q) = q { self.fanrow(q, n + 1, 0.5) } q }
                3 => { let q = self.row(4.6, 2.6, fx, fy, false); if let Some(q) = q { self.plinths(q) } q }
                4 => { let (w, d, h) = (self.uni(2.4, 3.0), self.uni(3.0, 4.4), self.uni(2.4, 2.8)); let t = self.one(&["Tar0", "Sil0", "Zin0", "Red0"]); let q = self.put(w, d, fx, fy, 0); if let Some(q) = q { self.house(q, h, t, (n % 2) as u8) } q }
                5 => { let q = self.put(5.3 + n as f64, 4.2, fx, fy, 0); if let Some(q) = q { self.pv(q) } q }
                6 => { let q = self.row((r * 1.5).min(9.0), (r * 1.1).min(6.0), fx, fy, false); if let Some(q) = q { self.sedum(q) } q }
                7 => { let u = self.unit; let q = self.row(n as f64 * 3.0, 4.2, fx, fy, false); if let Some(q) = q { self.units(q, n, 1.5, u) } q }
                8 => { let k = self.one(&[1, 2, 3]); self.people(k, fx, fy) }
                _ => { let q = self.put(1.2, 1.0, fx, fy, 0); if let Some(q) = q { self.hatch(q) } q }
            };
            match q {
                Some(q) => if let Some(p) = way { if k != 0 && k != 3 { self.walk(p, q, pad, 0.8) } },
                // nothing fits: leave the place alone
                None => { let s = self.sec; let (x, y) = (s[0] + (s[2] - s[0]) * fx, s[1] + (s[3] - s[1]) * fy); self.used.push([x - 1.0, y - 1.0, x + 1.0, y + 1.0]) }
            }
        }
    }
    /// the steel and concrete feet of a machine long gone
    fn plinths(&mut self, q: Box4) {
        let (z, x) = (self.z, q[2] - q[0] >= q[3] - q[1]);
        let c = mid(q);
        self.flat(SKINS[self.skin].p, inset(q, 0.3), 8);
        for s in [-0.8, 0.8] {
            if self.r.m.mid() { for t in [-1.5, 0.0, 1.5] { let p = if x { [c[0] + t, c[1] + s] } else { [c[0] + s, c[1] + t] }; self.bx("Stone", [p[0] - 0.25, p[1] - 0.25, p[0] + 0.25, p[1] + 0.25], z, z + 0.35, "b") } }
            let b = if x { [q[0], c[1] + s - 0.12, q[2], c[1] + s + 0.12] } else { [c[0] + s - 0.12, q[1], c[0] + s + 0.12, q[3]] };
            self.bx(self.steel, b, z + 0.35, z + 0.6, if self.r.m.near() { "" } else { "b" });
        }
        if self.r.m.near() { for t in [-1.9, 1.9] { let b = if x { [c[0] + t - 0.1, c[1] - 1.1, c[0] + t + 0.1, c[1] + 1.1] } else { [c[0] - 1.1, c[1] + t - 0.1, c[0] + 1.1, c[1] + t + 0.1] }; self.bx(self.steel, b, z + 0.6, z + 0.8, "") } }
    }
    /// a small section, whatever the recipe: a hatch, a light, a vent or two
    fn little(&mut self) {
        let a = area(self.sec);
        if a < 6.0 { return }
        let b = self.back();
        if let Some(q) = self.put(1.1, 0.9, b[0], b[1], 0) { self.hatch(q) }
        if a > 26.0 { let (w, d) = (self.uni(1.2, 1.8), self.uni(1.2, 2.4)); let p = self.odd(0.5); if let Some(q) = self.put(w, d, 0.5, 0.45, 0) { if p { self.dome(q) } else { self.ridge(q, 0.4, 1.1, 0.5) } } }
        if a > 14.0 { let n = 1 + self.r.rnd.below(2); self.chimneys(n) }
        if a > 40.0 && self.odd(0.6) { if let Some(q) = self.row(2.2, 1.0, 0.3, 0.8, false) { self.condensers(q, 2) } }
        self.vents(2);
    }
    // ------------------------------------------------------------------ the recipes, one section at a time
    fn home(&mut self, first: bool) {
        let a = area(self.sec);
        if a < 34.0 { return self.little() }
        let b = self.back();
        let deck = first && self.odd(0.36);
        let room = a > 85.0 && self.odd(0.6);
        let (hw, hd, hh) = (self.uni(2.1, 2.7), self.uni(2.6, 3.6), self.uni(2.3, 2.7));
        let top = self.one(&["Tar0", "Sil0", "SilE", "Red0", "Zin0", "Gre0"]);
        let way = if room { let q = self.put(hw, hd, b[0], b[1], 0); if let Some(q) = q { self.house(q, hh, top, if hw > 2.4 { 1 } else { 0 }) } q } else { let q = self.put(1.2, 0.95, b[0], b[1], 0); if let Some(q) = q { self.hatch(q) } q };
        let n = 1 + self.r.rnd.below(3);
        self.chimneys(n);
        let (fx, fy) = (self.uni(0.35, 0.9), self.uni(0.05, 0.4));
        let spot = if deck { self.people(0, fx, fy) } else if self.odd(0.34) { let k = self.one(&[1, 1, 2, 3]); if a > 60.0 { self.people(k, fx, fy) } else { None } } else { None };
        if let (Some(p), Some(q)) = (way, spot) { self.walk(p, q, "Grey1", 0.7) }
        let (fx, fy) = (self.uni(0.3, 0.7), self.uni(0.3, 0.7));
        if self.odd(0.85) { self.rooflights(fx, fy, a * 0.4); }
        let n = 1 + self.r.rnd.below(3);
        if self.odd(0.6) { if let Some(q) = self.row(n as f64 * 1.15, 1.0, 1.0 - b[0], 0.9, false) { self.condensers(q, n) } }
        if self.odd(0.13) { let n = self.r.rnd.below(3) as f64; if let Some(q) = self.put(3.2 + 1.05 * n, 1.9, 0.6, 0.2, 0) { self.pv(q) } }
        let (x, y) = (self.uni(0.0, 0.6), self.uni(0.5, 1.0));
        match self.r.rnd.below(5) { 0 | 1 => if let Some(q) = self.put(0.4, 0.4, x, y, 0) { let z = self.z; self.aerial(q[0] + 0.2, q[1] + 0.2, 3.0, z) }, 2 => if let Some(q) = self.put(1.0, 1.0, x, y, 0) { let c = mid(q); let z = self.z; self.dish(c[0], c[1], 0.5, z) }, _ => {} }
        self.fill(&[1, 9, 2, 0], 3.4, way, "Grey1");
        self.vents(3 + (a / 60.0) as usize);
    }
    fn old(&mut self, first: bool) {
        let a = area(self.sec);
        if a < 85.0 || self.r.s < 6.0 { return self.home(first) }
        let b = self.back();
        let lift = a > 190.0 && (first || self.odd(0.4));
        let tank = a > 170.0 && self.odd(0.72);
        let top = tank && lift && self.odd(0.45);
        let h = self.uni(2.6, 3.0);
        let way = self.stairs(b, h, lift, top);
        if tank && !top {
            let (r, h, leg) = (self.uni(1.35, 1.6 + cl(a / 1500.0, 0.0, 0.5)), self.uni(2.6, 3.6), self.uni(1.6, 3.2));
            let p = self.back();
            let n = if a > 420.0 && self.odd(0.35) { 2 } else { 1 };
            if let Some(q) = self.row((r * 2.0 + 0.5) * n as f64, r * 2.0, p[0], p[1], false) { let x = q[2] - q[0] >= q[3] - q[1]; let c = mid(q); for i in 0..n { let t = (i as f64 - (n - 1) as f64 / 2.0) * (r * 2.0 + 0.5); let z = self.z; self.water(if x { c[0] + t } else { c[0] }, if x { c[1] } else { c[1] + t }, r, h, leg, z) } }
        }
        // the light wells of deep old buildings, on the sides
        if a > 150.0 && self.odd(0.4) {
            let (w, l) = (self.uni(1.8, 3.0), self.uni(3.0, 6.0));
            let f = self.uni(0.2, 0.7);
            let west = self.odd(0.6);
            let q = if west { self.put(w, l, 0.0, f, 1) } else { self.put(l, w, f, 1.0, 1) };
            if let Some(q) = q { self.shaft(q) }
        }
        let n = 1 + self.r.rnd.below(3) + (a > 350.0) as usize;
        self.chimneys(n);
        let (fx, fy) = (self.uni(0.35, 0.65), self.uni(0.3, 0.6));
        if self.odd(0.85) { self.rooflights(fx, fy, a); }
        if a > 330.0 && self.odd(0.5) { let l = self.uni(6.0, 11.0).min(self.r.w.max(self.r.d) * 0.4); let w = self.uni(2.4, 3.4); if let Some(q) = self.row(l, w, 0.5, 0.35, false) { self.ridge(q, 0.7, 2.1, w * 0.5) } }
        let k = self.one(&[0, 1, 1, 2, 2, 3, 3, 9, 9]);
        let (fx, fy) = (self.uni(0.4, 0.95), self.uni(0.0, 0.3));
        let spot = if k < 9 && (first || a > 200.0) { self.people(k, fx, fy) } else { None };
        if let (Some(p), Some(q)) = (way, spot) { self.walk(p, q, "Grey1", 0.8) }
        // what later owners added
        let n = 2 + self.r.rnd.below(4);
        if self.odd(0.6) { if let Some(q) = self.row(n as f64 * 1.2, 1.0, 1.0 - b[0], 0.75, false) { self.condensers(q, n) } }
        if a > 220.0 && self.odd(0.35) { let p = self.unit; if let Some(q) = self.row(5.6, 4.2, 0.6, 0.55, false) { self.units(q, 2, 1.5, p) } }
        if self.odd(0.4) { let n = 3 + self.r.rnd.below(3); if let Some(q) = self.row(n as f64 * 1.5, 1.2, 0.3, 0.2, false) { self.fanrow(q, n, 0.45) } }
        let (x, y) = (self.uni(0.0, 0.8), self.uni(0.4, 1.0));
        if self.odd(0.5) { if let Some(q) = self.put(0.5, 0.5, x, y, 0) { let c = mid(q); let z = self.z; self.aerial(c[0], c[1], 3.4, z) } }
        self.fill(&[0, 8, 4, 1, 3, 2], 4.4, way, "Grey1");
        self.vents(4 + (a / 80.0) as usize);
    }
    fn mid(&mut self, first: bool) {
        let whole = self.sec;
        let a = area(whole);
        if a < 85.0 || self.r.s < 6.0 { return self.home(first) }
        let rig = first && a > 280.0 && self.odd(0.4);
        if rig { self.rig(); let k = cl(self.r.s * 0.055, 0.8, 1.6) + 1.4; self.sec = [whole[0] + k, whole[1] + k * 0.6, whole[2] - k * 0.6, whole[3] - k] }
        let b = self.back();
        let path = self.one(&["Pav1", "Pav0", "PavQ"]);
        // the plant house: a big plain box, a smaller one on it or beside it
        let (w, d, h) = (self.uni(4.0, 5.2 + cl(a / 160.0, 0.0, 3.4)), self.uni(3.4, 4.6 + cl(a / 260.0, 0.0, 2.0)), self.uni(3.0, 4.0));
        let top = self.one(&["Pal0", "Bro0", "Sil0", "Tar0", "Sla0"]);
        let up = self.odd(0.5);
        let (mk, hm) = (if first { self.r.rnd.below(5) } else { 2 + self.r.rnd.below(3) }, self.uni(7.0, 13.0));
        let hut = if first || a > 260.0 { self.row(w, d, b[0], b[1], false) } else { None };
        if let Some(q) = hut {
            let door = self.r.rnd.below(2) as u8;
            self.house(q, h, top, door);
            // a wall of louvres where the machines breathe
            if self.r.m.mid() { let s = door ^ 1; let l = dims(q, s)[0]; let m = LOUV[self.louv]; self.face(m[2], q, s, l * 0.12, l * 0.88, self.z + 0.6, self.z + h - 0.5, 0.05); if self.r.m.near() { for i in 0..((h - 1.2) / 0.4) as usize { let k = self.z + 0.65 + 0.4 * i as f64; self.face(m[1], q, s, l * 0.12, l * 0.88, k, k + 0.12, 0.07) } } }
            let c = mid(q);
            let zt = self.z + h + 0.1;
            let was = self.z;
            if up { let u = [q[0] + 0.5, c[1] - d * 0.2, q[0] + 0.5 + (q[2] - q[0]) * 0.45, q[3] - 0.5]; self.z = zt; self.house(u, 1.7, "Lead", 0); self.z = was }
            match mk { 0 => self.mast(q[2] - 1.0, c[1] - d * 0.05, hm, zt), 1 | 2 => { self.z = zt; self.mushroom(q[2] - 1.1, c[1], 0.55); if q[3] - q[1] > 4.5 { self.mushroom(q[2] - 1.1, c[1] - 1.6, 0.55) } self.z = was } _ => { let r = self.uni(0.9, 1.4); self.dish(q[2] - 1.5, c[1] - 0.4, r, zt) } }
        }
        // cooling towers beside it
        let n = if a > 480.0 { 2 + self.r.rnd.below(2) } else { 1 + self.r.rnd.below(2) };
        let (s, th, tall) = (self.uni(2.1, 3.0), self.uni(2.7, 3.6), self.odd(0.35));
        if self.odd(0.85) {
            let c = hut.map_or([0.4, 0.7], |q| { let c = mid(q); [cl((c[0] - self.sec[0]) / (self.sec[2] - self.sec[0]) + 0.25, 0.0, 1.0), cl((c[1] - self.sec[1]) / (self.sec[3] - self.sec[1]) - 0.1, 0.0, 1.0)] });
            if let Some(q) = self.row(n as f64 * (s + 0.7) - 0.7, s, c[0], c[1], false) {
                let x = q[2] - q[0] >= q[3] - q[1];
                for i in 0..n { let t = i as f64 * (s + 0.7); let u = if x { [q[0] + t, q[1], q[0] + t + s, q[3]] } else { [q[0], q[1] + t, q[2], q[1] + t + s] }; if tall { let c = mid(u); self.bottle(c[0], c[1], s * 0.5, th) } else { self.tower(u, th) } }
                if let Some(p) = hut { let (c, e) = (mid(p), mid(q)); let m = self.one(&["Pipe", "PipeG", "Wrap"]); self.pipes([c[0], c[1]], [e[0], e[1]], 2, m); self.walk(p, q, path, 0.8) }
            }
        }
        // the air house and its duct
        if a > 200.0 && self.odd(0.6) {
            let (l, w, h) = (self.uni(4.2, 7.0), self.uni(1.9, 2.5), self.uni(1.7, 2.3));
            let (fx, fy) = (self.uni(0.4, 1.0), self.uni(0.2, 0.6));
            if let Some(q) = self.row(l, w, fx, fy, false) {
                let p = self.unit;
                self.rtu(q, if self.rowx { 3 } else { 0 }, h, p);
                if let Some(p) = hut { let (c, e) = (mid(p), mid(q)); let wrap = self.odd(0.4); self.duct(&if self.rowx { vec![[e[0], e[1]], [e[0], c[1]], [c[0], c[1]]] } else { vec![[e[0], e[1]], [c[0], e[1]], [c[0], c[1]]] }, 0.6, 0.7, wrap) }
            }
        }
        let (n, r) = (3 + (a / 130.0).min(4.0) as usize, self.uni(0.42, 0.62));
        let (fx, fy) = (self.uni(0.2, 0.9), self.uni(0.05, 0.4));
        if self.odd(0.75) { if let Some(q) = self.row(n as f64 * r * 3.2, r * 2.6, fx, fy, false) { self.fanrow(q, n, r); if let Some(p) = hut { self.walk(p, q, path, 0.8) } } }
        if self.odd(0.5) { let (fx, fy) = (self.uni(0.3, 0.8), self.uni(0.2, 0.6)); self.rooflights(fx, fy, a); }
        if hut.is_none() || self.odd(0.45) { if let Some(q) = self.put(2.6, 3.6, 1.0 - b[0], b[1], 0) { self.house(q, 2.6, "Tar0", 0); if let Some(p) = hut { self.walk(p, q, path, 0.8) } } }
        if a > 260.0 && self.odd(0.2) { let (w, d) = (self.uni(4.5, 7.0), self.uni(3.6, 5.0)); if let Some(q) = self.row(w, d, 0.8, 0.1, false) { self.terrace_small(q) } }
        if a > 200.0 && self.odd(0.3) { let n = 2 + self.r.rnd.below(3); if let Some(q) = self.row(n as f64 * 1.2, 1.0, 0.8, 0.8, false) { self.condensers(q, n) } }
        self.fill(&[2, 0, 3, 7, 4, 1], 4.4, hut, path);
        self.vents(3 + (a / 120.0) as usize);
        self.sec = whole;
    }
    fn late(&mut self, first: bool) {
        let a = area(self.sec);
        if a < 85.0 || self.r.s < 6.0 { return self.home(first) }
        let (w, d) = (self.sec[2] - self.sec[0], self.sec[3] - self.sec[1]);
        let b = self.back();
        let pad = match self.skin { WHI => "WhiQ", COO => "CooQ", TAN => "TanQ", RUB => "RubQ", _ => "PavQ" };
        let h = self.uni(2.8, 3.3);
        let lift = first && a > 300.0;
        let way = if first || a > 300.0 { self.stairs(b, h, lift, false) } else { None };
        let (l, s) = (w.max(d), w.min(d));
        let paint = self.unit;
        let plan = self.r.rnd.below(5);
        let (fx, fy) = (self.uni(0.25, 0.7), self.uni(0.35, 0.8));
        let main = if plan < 2 && a > 150.0 {
            // machines behind a louvred screen
            let (yl, yb) = (cl(l * self.uni(0.34, 0.5), 6.0, 18.0), cl(s * self.uni(0.34, 0.46), 4.6, 10.0));
            let q = self.row(yl, yb, fx, fy, false);
            let hs = self.uni(2.3, 3.0);
            let cool = self.odd(0.5);
            if let Some(q) = q {
                self.screen(q, hs);
                self.flat(pad, inset(q, 0.2), 8);
                let i = inset(q, 0.9);
                let side = if self.rowx { 0 } else { 1 };
                let [il, ib] = dims(i, side);
                if cool {
                    let k = cl(ib / 2.9, 1.0, 3.0) as usize;
                    for j in 0..k { let v = ib * j as f64 / k as f64; let (p, r) = (loc(i, side, 0.0, v, 0.0), loc(i, side, il * 0.86, v + (ib / k as f64 - 0.8).min(2.2), 0.0)); self.chiller([p[0].min(r[0]), p[1].min(r[1]), p[0].max(r[0]), p[1].max(r[1])], hs - 0.35, paint) }
                } else {
                    let n = cl(il / 2.9, 2.0, 5.0) as usize;
                    let c = { let (p, r) = (loc(i, side, 0.0, 0.0, 0.0), loc(i, side, il, ib.min(5.0), 0.0)); [p[0].min(r[0]), p[1].min(r[1]), p[0].max(r[0]), p[1].max(r[1])] };
                    self.units(c, n, hs - 0.5, paint);
                    if ib > 7.0 { let (p, r) = (loc(i, side, 0.4, 5.6, 0.0), loc(i, side, il - 0.4, (ib).min(7.4), 0.0)); self.chiller([p[0].min(r[0]), p[1].min(r[1]), p[0].max(r[0]), p[1].max(r[1])], hs - 0.6, paint) }
                }
            }
            q
        } else if plan < 4 {
            // rows of packaged units, each on its duct
            let rows = if a > 480.0 { 2 } else { 1 };
            let n = cl(l * 0.55 / 3.1, 1.0, 6.0) as usize;
            let (ud, h) = (self.uni(3.8, 5.0), self.uni(1.4, 1.9));
            let mut got = None;
            for j in 0..rows { let p = self.uni(2.9, 3.3); if let Some(q) = self.row(n as f64 * p, ud, fx, fy - 0.12 * j as f64, false) { self.units(q, n, h, paint); if got.is_some() { if let Some(p) = got { self.walk(p, q, pad, 0.8) } } got = got.or(Some(q)) } }
            got
        } else {
            // chillers in the open, side by side
            let (cl_, cb) = (cl(l * self.uni(0.26, 0.4), 3.6, 9.0), self.uni(1.8, 2.3));
            let n = if a > 420.0 { 3 } else { 2 };
            let q = self.row(cl_, n as f64 * (cb + 0.9) - 0.9, fx, fy, false);
            if let Some(q) = q { let side = if self.rowx { 0 } else { 1 }; let h = self.uni(1.9, 2.3); for j in 0..n { let v = j as f64 * (cb + 0.9); let (p, r) = (loc(q, side, 0.0, v, 0.0), loc(q, side, cl_, v + cb, 0.0)); self.chiller([p[0].min(r[0]), p[1].min(r[1]), p[0].max(r[0]), p[1].max(r[1])], h, paint) } }
            q
        };
        if let (Some(p), Some(q)) = (way, main) { self.walk(p, q, pad, 0.9) }
        let green = a > 130.0 && self.odd(0.42);
        let (gw, gd) = (l * self.uni(0.24, 0.42), s * self.uni(0.24, 0.40));
        let (fx, fy) = (self.uni(0.0, 1.0), self.uni(0.0, 0.35));
        if green { if let Some(q) = self.row(gw.min(14.0), gd.min(9.0), fx, fy, false) { self.sedum(q) } }
        let sit = a > 220.0 && self.odd(0.36);
        let (tw, td) = (self.uni(4.6, 7.4), self.uni(3.8, 5.4));
        if sit { if let Some(q) = self.row(tw, td, 1.0 - fx, 0.1, false) { self.terrace_small(q); if let Some(p) = way { self.walk(p, q, "Pav1", 0.9) } } }
        if self.odd(0.5) { let r = self.uni(0.8, 1.7); let (fx, fy) = (self.uni(0.0, 1.0), self.uni(0.1, 0.9)); if let Some(q) = self.put(r * 2.2, r * 2.2, fx, fy, 0) { let c = mid(q); let z = self.z; self.dish(c[0], c[1], r, z) } }
        if self.odd(0.45) { let n = 3 + self.r.rnd.below(4); let (fx, fy) = (self.uni(0.0, 1.0), self.uni(0.3, 1.0)); if let Some(q) = self.row(n as f64 * 1.6, 1.3, fx, fy, false) { self.fanrow(q, n, 0.48) } }
        if self.odd(0.4) { let (fx, fy) = (self.uni(0.2, 0.9), self.uni(0.1, 0.5)); self.rooflights(fx, fy, a); }
        if a > 160.0 && self.odd(0.22) { let n = self.r.rnd.below(4) as f64; let k = 1.0 + self.r.rnd.below(3) as f64; if let Some(q) = self.put(5.3 + 1.05 * n, 2.3 * k, 0.7, 0.15, 0) { self.pv(q) } }
        if self.odd(0.4) { let n = 2 + self.r.rnd.below(4); if let Some(q) = self.row(n as f64 * 1.2, 1.0, 1.0 - b[0], 0.9, false) { self.condensers(q, n) } }
        self.fill(&[0, 7, 6, 2, 5, 1], 4.6, way, pad);
        self.vents(3 + (a / 130.0) as usize);
    }
    fn works(&mut self, first: bool) {
        let whole = self.sec;
        let a = area(whole);
        let (w, d) = (whole[2] - whole[0], whole[3] - whole[1]);
        if a < 85.0 || w.min(d) < 6.0 { return self.home(first) }
        let what = self.r.rnd.below(7);
        // the service strip lies at the back; the monitors take the rest
        let strip = cl(w.min(d) * self.uni(0.24, 0.32), 3.6, 8.0);
        let north = self.odd(0.5);
        let field = inset(if north { [whole[0], whole[1], whole[2], whole[3] - strip] } else { [whole[0] + strip, whole[1], whole[2], whole[3]] }, 1.0);
        let (fw, fd) = (field[2] - field[0], field[3] - field[1]);
        if fw < 4.0 || fd < 4.0 { return self.home(first) }
        let rowx = if what == 3 { true } else if fw > fd * 1.7 { false } else if fd > fw * 1.7 { true } else { self.odd(0.5) };
        let side = if rowx { 0u8 } else { 1 };
        let [l, b] = dims(field, side);
        // long rows break for a gangway
        let parts = if l > 21.0 { 2 } else { 1 };
        let gap = 1.8;
        let pl = (l - gap * (parts - 1) as f64) / parts as f64;
        let cell = |u0: f64, v0: f64, u1: f64, v1: f64| { let (p, q) = (loc(field, side, u0, v0, 0.0), loc(field, side, u1, v1, 0.0)); [p[0].min(q[0]), p[1].min(q[1]), p[0].max(q[0]), p[1].max(q[1])] };
        let back = self.one(&["Zin0", "Zin0", "Cop0", "Bar0", "Sil0", "TarE"]);
        self.used.push(inset(field, -0.2));
        match what {
            0 | 1 => {
                // the saw: glass to one side, metal to the other, in ranks
                let pitch = self.uni(3.4, 5.2);
                let n = (b / pitch).floor().max(1.0);
                let (pitch, h) = (b / n, self.uni(1.5, 2.3));
                let deep = pitch - self.one(&[0.5, 0.9, 1.4]);
                let face = if self.odd(0.62) { side } else { side + 2 };
                let wall = if self.wall.starts_with("Brick") && self.odd(0.6) { self.wall } else { "LeadD" };
                for i in 0..n as usize { for k in 0..parts { let u = k as f64 * (pl + gap); let v = i as f64 * pitch; self.tooth(cell(u, v, u + pl, v + deep), face, 0.35, h + 0.35, 0.26, wall, back) } }
            }
            2 => {
                // ridges of glass in rows
                let pitch = self.uni(3.8, 5.6);
                let n = (b / pitch).floor().max(1.0);
                let (pitch, wd) = (b / n, self.uni(1.8, 2.8));
                let cut = if pl > 11.0 { 2 } else { 1 };
                let hip = self.one(&[0.0, 0.9]);
                for i in 0..n as usize { for k in 0..parts * cut { let m = (l + 1.4) / (parts * cut) as f64; let u = k as f64 * m; let v = i as f64 * pitch + (pitch - wd) / 2.0; self.ridge(cell(u, v, u + m - 1.4, v + wd), 0.5, 0.5 + wd * 0.42, hip) } }
            }
            3 => {
                // a grid of domes
                let (s, p) = (self.uni(1.2, 1.7), self.uni(3.2, 4.6) + cl(a / 1500.0, 0.0, 1.5));
                let (nx, ny) = ((l / p).floor().max(1.0), (b / p).floor().max(1.0));
                for i in 0..nx as usize { for j in 0..ny as usize { let (u, v) = (l * (i as f64 + 0.5) / nx - s / 2.0, b * (j as f64 + 0.5) / ny - s / 2.0); self.dome(cell(u, v, u + s, v + s)) } }
            }
            4 => {
                // long raised monitors, glazed along both sides
                let wd = self.uni(3.4, 4.8).min(b * 0.6);
                let n = (b / (wd + 3.2)).round().max(1.0);
                let (h, lid) = (self.uni(1.5, 2.2), back);
                for i in 0..n as usize { let v = b * (i as f64 + 0.5) / n - wd / 2.0; let q = cell(0.3, v, l - 0.3, v + wd); self.monitor(q, side, h, lid) }
            }
            5 => {
                // a low gable of seamed metal over the whole field, strips of clear sheet in it, onions on its ridge
                let q = cell(0.0, 0.0, l, b);
                let (h, lid) = (cl(b * self.uni(0.07, 0.11), 0.7, 2.2), self.one(&["Zin0", "Cop0", "Bar0", "Zin0", "Whi0"]));
                self.gable(q, side, h, lid);
            }
            _ => {
                let wd = self.uni(2.2, 3.2);
                let n = (b / (wd + self.uni(2.0, 3.2))).floor().max(1.0);
                let h0 = self.uni(0.4, 0.8);
                for i in 0..n as usize { for k in 0..parts { let u = k as f64 * (pl + gap); let v = b * (i as f64 + 0.5) / n - wd / 2.0; self.vault(cell(u, v, u + pl, v + wd), h0, wd * 0.42) } }
            }
        }
        if parts == 2 && what != 3 && what != 4 && what != 5 && self.odd(0.55) {
            let (p, q) = (loc(field, side, pl + gap / 2.0, 0.6, 0.0), loc(field, side, pl + gap / 2.0, b + 0.6, 0.0));
            let wrap = self.odd(0.5);
            self.duct(&[[p[0], p[1]], [q[0], q[1]]], 0.5, 0.7, wrap);
        }
        // the strip behind: stair house, machines, ducts, a stack or a dust collector
        self.sec = if north { [whole[0], whole[3] - strip, whole[2], whole[3]] } else { [whole[0], whole[1], whole[0] + strip, whole[3]] };
        self.used.clear();
        self.rowx = north;
        let e = self.one(&[0.0, 1.0]);
        let top = self.one(&["Tar0", "Sil0", "Zin0", "SilE", "Red0", "Tar0"]);
        let along = |t: f64| if north { [t, 0.6] } else { [0.4, t] };
        let h = self.uni(2.5, 3.0);
        let p = along(e);
        let hut = if first { let (hw, hd) = (self.uni(2.6, 3.4), cl(strip - 1.6, 2.2, 4.4)); let q = self.row(hw + 0.8, hd, p[0], p[1], false); if let Some(q) = q { self.house(q, h, top, if north { 0 } else { 1 }) } q } else { None };
        let special = if first { self.r.rnd.below(8) } else { 9 };
        let p = along(1.0 - e);
        if a > 260.0 { match special {
            0 => { let (r, h) = (self.uni(0.8, 1.15), self.uni(6.0, 10.0)); if let Some(q) = self.put(r * 2.0, r * 2.0, p[0], p[1], 0) { let c = mid(q); self.stack(c[0], c[1], r, h) } }
            1 | 2 => { let r = self.uni(0.8, 1.1); if let Some(q) = self.put(r * 2.0 + 1.4, r * 2.0, p[0], p[1], 0) { self.cyclone(q[0] + r, q[1] + r, r) } }
            3 | 4 => { if let Some(q) = self.put(3.4, 3.4, p[0], p[1], 0) { let c = mid(q); let (h, leg) = (self.uni(2.8, 3.4), self.uni(2.2, 3.6)); let z = self.z; self.water(c[0], c[1], 1.6, h, leg, z) } }
            _ => {}
        } }
        let n = cl(w.max(d) / 11.0, 1.0, 4.0) as usize;
        let u = self.unit;
        let p = along(0.5);
        let deep = cl(strip - 1.5, 2.6, 4.4);
        let main = if self.odd(0.75) { let q = self.row(n as f64 * 3.0, deep, p[0], p[1], false); if let Some(q) = q { self.units(q, n, 1.5, u) } q } else { let k = 2 + n; let q = self.row(k as f64 * 1.9, 1.6, p[0], p[1], false); if let Some(q) = q { let x = q[2] - q[0] >= q[3] - q[1]; let c = mid(q); for i in 0..k { let t = 1.9 * (i as f64 - (k - 1) as f64 / 2.0); self.turbine(if x { c[0] + t } else { c[0] }, if x { c[1] } else { c[1] + t }, 0.55) } } q };
        if let (Some(p), Some(q)) = (hut, main) { self.walk(p, q, SKINS[self.skin].q, 0.8) }
        let p = along(0.25);
        if self.odd(0.5) { if let Some(q) = self.row(4.4, 1.2, p[0], p[1], false) { self.fanrow(q, 3, 0.48) } }
        self.vents(3);
        self.sec = whole;
    }
    /// a wide low gable of seamed metal, the ridge along its length
    fn gable(&mut self, q: Box4, side: u8, h: f64, lid: &str) {
        let z = self.z;
        let [l, d] = dims(q, side);
        let (e, sm) = (0.35, seam(lid));
        self.bx("LeadD", q, z, z + e, "bt");
        let p = |u: f64, v: f64, o: f64| { let t = 1.0 - (v / d * 2.0 - 1.0).abs(); loc(q, side, u, v, z + e + h * t + o) };
        let m = d / 2.0;
        for (a, b) in [(0.0, m), (m, d)] {
            self.r.m.quad(lid, p(0.0, a, 0.0), p(l, a, 0.0), p(l, b, 0.0), p(0.0, b, 0.0));
            // clear sheets: every third or fourth bay
            let n = (l / 4.2).round().max(1.0) as usize;
            for i in 0..n { let u = l * (i as f64 + 0.5) / n as f64; let (s, t) = (a + (b - a) * 0.14, a + (b - a) * 0.86); self.r.m.quad("Skyl", p(u - 0.42, s, 0.03), p(u + 0.42, s, 0.03), p(u + 0.42, t, 0.03), p(u - 0.42, t, 0.03)) }
            if self.r.m.near() { let k = (l / 0.7).round() as usize; for i in 1..k { let u = l * i as f64 / k as f64; self.r.m.quad(sm, p(u - 0.035, a, 0.04), p(u + 0.035, a, 0.04), p(u + 0.035, b, 0.04), p(u - 0.035, b, 0.04)) } }
        }
        self.r.m.poly("LeadD", &[p(0.0, d, 0.0), p(0.0, 0.0, 0.0), p(0.0, m, 0.0)]);
        self.r.m.poly("LeadD", &[p(l, 0.0, 0.0), p(l, d, 0.0), p(l, m, 0.0)]);
        if self.r.m.mid() { for (a, b) in [(m - 0.3, m), (m, m + 0.3)] { self.r.m.quad("LeadD", p(0.0, a, 0.07), p(l, a, 0.07), p(l, b, 0.07), p(0.0, b, 0.07)) } }
        let n = (l / 5.0).round().max(1.0) as usize;
        let was = self.z;
        self.z = z + e + h - 0.35;
        for i in 0..n { let c = loc(q, side, l * (i as f64 + 0.5) / n as f64, m, 0.0); self.turbine(c[0], c[1], 0.45) }
        self.z = was;
    }
    /// a long raised light: glass along both sides, a low metal gable over it
    fn monitor(&mut self, q: Box4, side: u8, h: f64, lid: &str) {
        let z = self.z;
        let [l, d] = dims(q, side);
        let g = GLASS[self.glass];
        self.bx(if self.r.m.near() { g[0] } else { g[4] }, q, z, z + h, "bt");
        let n = (l / 1.25).round().max(1.0) as usize;
        if self.r.m.mid() { for s in [side, side + 2] {
            self.face("LeadD", q, s, 0.0, l, z, z + 0.45, 0.02);
            if self.r.m.near() && s < 2 { for i in 0..n { let m = g[1 + (self.h(i as f64, q[0], 46) * 3.0) as usize]; self.face(m, q, s, l * i as f64 / n as f64 + 0.05, l * (i + 1) as f64 / n as f64 - 0.05, z + 0.52, z + h - 0.08, 0.02) } }
        }
        for s in [(side + 1) % 4, (side + 3) % 4] { self.face("LeadD", q, s, 0.0, d, z, z + h, 0.02) } }
        let p = |u: f64, v: f64, k: f64| loc(q, side, u, v, z + k);
        let (o, r) = (0.35, h + d * 0.16);
        self.r.m.quad(lid, p(-o, -o, h - 0.03), p(l + o, -o, h - 0.03), p(l + o, d / 2.0, r), p(-o, d / 2.0, r));
        self.r.m.quad(lid, p(l + o, d + o, h - 0.03), p(-o, d + o, h - 0.03), p(-o, d / 2.0, r), p(l + o, d / 2.0, r));
        self.r.m.poly("LeadD", &[p(-o, d + o, h - 0.03), p(-o, -o, h - 0.03), p(-o, d / 2.0, r)]);
        self.r.m.poly("LeadD", &[p(l + o, -o, h - 0.03), p(l + o, d + o, h - 0.03), p(l + o, d / 2.0, r)]);
        if self.r.m.near() {
            for i in 1..n { let u = l * i as f64 / n as f64; self.r.m.quad(seam(lid), p(u - 0.035, -o, h - 0.01), p(u + 0.035, -o, h - 0.01), p(u + 0.035, d / 2.0, r + 0.02), p(u - 0.035, d / 2.0, r + 0.02)); self.r.m.quad(seam(lid), p(u + 0.035, d + o, h - 0.01), p(u - 0.035, d + o, h - 0.01), p(u - 0.035, d / 2.0, r + 0.02), p(u + 0.035, d / 2.0, r + 0.02)) }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_level_draws_the_same_numbers() {
        for kind in ["old", "mid", "late", "works", "home"] { for seed in 0..150u64 {
            let (w, d) = ([9.0, 14.0, 23.0, 40.0, 31.0][seed as usize % 5], [24.0, 18.0, 32.0, 30.0, 11.0][seed as usize % 5]);
            let last: Vec<f64> = (0..3).map(|l| {
                let mut r = R { m: Mesh::new(l), rnd: Rand::new(seed as i64 * 977), seed, x0: -w / 2.0, x1: w / 2.0, y0: -d / 2.0, y1: d / 2.0, w, d, s: w.min(d), small: false, core: [0.0; 4], look: Look::default() };
                r.plain(kind);
                r.rnd.random()
            }).collect();
            assert!(last[0] == last[1] && last[1] == last[2], "{kind}:{seed} {w}x{d} {last:?}");
        } }
    }
}

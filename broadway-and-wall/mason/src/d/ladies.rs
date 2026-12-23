//! WOODEN ROW HOUSES, after the frame rows of Greenpoint and Bushwick in Brooklyn (about 1895): clapboard fronts three
//! windows wide under deep cornices on brackets, stoops with iron rails, every house in a quiet paint of its own. They
//! stand wall to wall along the street and round its corner, and round all four sides of a lot as big as a block.
//! SHAPE 1 flat fronts; 2 a bay as tall as the house on every front, a turret at the street corner; 3 a slate mansard.
//! GROUND 1 stoops behind iron fences, 2 shops, 3 one long porch.
//! Paint: Wall A to E = the paints of a row, Shin A to E = their darker panels, Trim = cream woodwork, Trim2 = the dark
//! woodwork of the lightest house (A).
//!
//! Everything is drawn in a front's own measures (`Fr`): u along the street, o out of the wall, z up; a house facing east
//! is the same house. Houses are closed solids; windows, casings, bays and stoops stand on them, so nothing can open a
//! hole when a level of detail leaves parts away.
use crate::mesh::*;
use crate::{Board, Info, Lot};
use Side::*;

const G1: f64 = 4.1; // the second floor, whatever happens below it
const FL: f64 = 3.1;
const PAV: f64 = 0.08; // the paving
const CUT: f64 = 1.5; // the corner a corner shop gives up for its door
const PR: f64 = 0.85; // how far bays and shops stand out
const CB: f64 = 0.26; // the cornice: its foot under the ceiling of the top floor, its top over it, how far it stands out
const CT: f64 = 0.74;
const CO: f64 = 0.66;
const PD: f64 = 1.9; // how deep a porch is
const MS: f64 = 1.7; // how steep a mansard is, and how high
const MH: f64 = 2.8;
const TUR: f64 = 2.75; // what the turret takes of each front
const WALL: [M4; 5] = ["WallA", "WallB", "WallC", "WallD", "WallE"];
const SHIN: [M4; 5] = ["ShinA", "ShinB", "ShinC", "ShinD", "ShinE"];
const DOOR: [M4; 5] = ["Door", "Door2", "Door", "Door2", "Door"];
const SHOP: [M4; 3] = ["PaintA", "PaintB", "PaintC"];
const AWN: [M4; 3] = ["AwnA", "AwnB", "AwnC"];
type M4 = &'static str;

/// Chance for one piece, seeded by where it stands: a piece that one level of detail leaves out never moves another.
struct Dice(u64);
impl Dice {
    fn at(p: V3, k: u64) -> Dice { let mut d = Dice(p.iter().fold(k, |h, v| (h ^ ((v * 50.0).round() as i64 as u64)).wrapping_mul(0x0000_0100_0000_01b3).rotate_left(23))); d.f(); d }
    fn f(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let v = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((v ^ (v >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn u(&mut self, a: f64, b: f64) -> f64 { a + (b - a) * self.f() }
    fn n(&mut self, k: usize) -> usize { ((self.f() * k as f64) as usize).min(k.max(1) - 1) }
    fn of<T: Copy>(&mut self, s: &[T]) -> T { s[self.n(s.len())] }
}
/// A front in its own measures: u along it, o out of it, z up.
#[derive(Clone, Copy)]
struct Fr { a: V2, d: V2, o: V2 }
impl Fr {
    fn new(a: V2, d: V2) -> Fr { Fr { a, d, o: [d[1], -d[0]] } }
    fn p(&self, u: f64, o: f64) -> V2 { [self.a[0] + self.d[0] * u + self.o[0] * o, self.a[1] + self.d[1] * u + self.o[1] * o] }
    fn at(&self, u: f64, o: f64, z: f64) -> V3 { at(self.p(u, o), z) }
    fn out(&self, u: f64, o: f64) -> Fr { Fr { a: self.p(u, o), ..*self } }
    /// the side to the right of it, from u1 inwards (east of a south front)
    fn right(&self, u1: f64) -> Fr { Fr::new(self.p(u1, 0.0), [-self.o[0], -self.o[1]]) }
}
fn between(p: V2, q: V2) -> (Fr, f64) { let l = (q[0] - p[0]).hypot(q[1] - p[1]).max(1e-6); (Fr::new(p, [(q[0] - p[0]) / l, (q[1] - p[1]) / l]), l) }
fn turn(p: &[V2]) -> f64 { (0..p.len()).map(|i| { let (a, b) = (p[i], p[(i + 1) % p.len()]); a[0] * b[1] - a[1] * b[0] }).sum() }
fn rnd(x: f64) -> usize { x.round().max(0.0) as usize }
/// the axes of the windows between a and b
fn axes(a: f64, b: f64) -> Vec<f64> { let n = if b - a < 1.3 { 0 } else { rnd((b - a) / 1.92).max(1) }; (0..n).map(|i| a + (b - a) * (i as f64 + 0.5) / n as f64).collect() }

fn whole_or(c: &[f64], w: f64) -> f64 { c.first().copied().unwrap_or(w / 2.0) }
/// how much of a bay's width its slanted sides take, so that a narrow one keeps a window in the middle
fn bay_cut(w: f64) -> f64 { (PR * 0.8).min(w * 0.22) }

/// What stands at a side of a house: the street with its door; the street, no door (the long side of a corner house); the
/// yard; the lot line; the next house.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Side { Front, Flank, Back, End, Joint }
/// One house: its plot x0 y0 x1 y1; its south, east, north and west side; its paint; how much its roof lies over the
/// lowest; the side of the house before it; the joints where the corner house beside it leaves a valley in a mansard;
/// whether it stands at the corner of the two streets.
#[derive(Clone, Copy)]
struct House { r: [f64; 4], s: [Side; 4], i: usize, up: f64, prev: usize, v: [bool; 4], corner: bool }
impl House {
    fn side(&self, q: usize) -> (Fr, f64) {
        let [a, b, c, d] = self.r;
        match q { 0 => (Fr::new([a, b], [1.0, 0.0]), c - a), 1 => (Fr::new([c, b], [0.0, 1.0]), d - b), 2 => (Fr::new([c, d], [-1.0, 0.0]), c - a), _ => (Fr::new([a, d], [0.0, -1.0]), d - b) }
    }
    /// what stands at the left and at the right end of side q
    fn ends(&self, q: usize) -> [Side; 2] { [self.s[(q + 3) % 4], self.s[(q + 1) % 4]] }
    /// whether the street goes on round its left and its right end
    fn turns(&self, q: usize) -> [bool; 2] { self.ends(q).map(|s| matches!(s, Front | Flank)) }
}

struct B<'a> { m: &'a mut Mesh, info: Info, w: f64, d: f64, shape: u8, gr: u8, seed: u64,
    /// storeys under the cornice, and the ceiling of the last of them in the lowest house
    nb: usize, zc: f64,
    /// how far the houses stand back from the lot line in the south, east, north and west
    s: [f64; 4],
    /// the woodwork of the house being drawn
    t: M4,
    /// a site with many houses: 1 to 3, less and less work in each
    eco: usize,
    /// one step of a player's own building; one that stands on another
    step: bool, raised: bool }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    for s in ["Green", "Green2", "Bloom", "Leaf"] { m.soft.push(s.into()) }
    let n = lot.floors.max(1) as usize;
    let nb = if lot.shape == 3 { (n - 1).max(1) } else { n }; // (a mansard is the top floor)
    let seed = (lot.w * 20.0).round() as u64 * 7919 + (lot.d * 20.0).round() as u64 * 104729 + lot.floors as u64 * 31 + lot.shape as u64;
    let mut b = B { m, info: Info::default(), w: lot.w, d: lot.d, shape: lot.shape, gr: lot.ground, seed, nb, zc: G1 + (nb - 1) as f64 * FL, s: [0.0; 4], t: "Trim", eco: 0, step: lot.step(), raised: lot.raised };
    let (x, y) = (lot.w / 2.0, lot.d / 2.0);
    b.m.quad_uv("Pave", [-x, -y, PAV], [x, -y, PAV], [x, y, PAV], [-x, y, PAV], [[-x, -y], [x, -y], [x, y], [-x, y]], [0.0; 2]);
    let (hs, yard, by) = b.plan();
    let k = hs.len() * (nb + 2);
    b.eco = [45, 80, 200].iter().filter(|m| k > **m).count();
    for h in &hs { b.house(h); let r = h.r; b.info.area += (r[2] - r[0]) * (r[3] - r[1]) * n as f64 * 0.94 }
    b.yard(yard, by, &hs);
    b.info.pave = PAV;
    b.info.foot = crate::Foot { floors: 1, z: G1, each: FL };
    b.info.eaves = if b.shape == 3 { b.zc + 0.5 + MH } else { b.zc + 0.48 };
    b.info
}

impl B<'_> {
    /// Which houses stand where: along the south street; on round the corner where the lot is deep enough; round all four
    /// sides of a garden where it is as big as a block. Always wall to wall. Also the yard, and the sides of it with houses.
    fn plan(&mut self) -> (Vec<House>, [f64; 4], [bool; 4]) {
        let (w, d, x, y, e) = (self.w, self.d, self.w / 2.0, self.d / 2.0, 0.3);
        let small = w.min(d) < 12.0;
        let wish = if w + d > 200.0 { 7.4 } else { 5.8 }; // how wide a house is, about: wider on the largest sites, which have fewer
        let s: f64 = if self.raised { 1.0 } else { match self.gr { 1 => if small { 2.3 } else { 2.6 }, 2 => 1.75, _ => if small { 2.6 } else { 2.9 } } };
        let most = if self.nb > 3 { 11.5 } else { 10.5 };
        // (a step of a player's own building is one row that fills it)
        let ring = !self.step && w.min(d) > 2.0 * (s.max(2.6) + most) + 8.0;
        let sn = if ring { s.max(2.6) } else { e };
        let deep = d - s - sn;
        let mut dep = if deep < 8.5 || self.step { deep } else { cl(deep * 0.7, 6.5, most) };
        let leg = deep - dep > 5.2;
        let se = if leg { s } else { 1.0 };
        self.s = [s, se, sn, sn];
        let wide = w - se - sn;
        let one = leg && wide < 13.5; // a row along the side street alone, as deep as the lot is wide
        let de = if one { wide } else if leg { cl(wide * 0.5, 7.0, most) } else { wide / rnd(wide / wish).max(1) as f64 };
        if one { dep = deep / rnd(deep / wish).max(2) as f64 }
        let (x0, y0, x1) = (-x + sn, -y + s, x - se);
        let (xc, yc) = (x1 - de, y0 + dep);
        let y1 = if leg { y - sn } else { yc };
        let mut t = self.dice([w, d, 5.0]);
        let mut hs: Vec<House> = vec![];
        let mut add = |r: [f64; 4], s: [Side; 4], prev: usize, v: [bool; 4], corner: bool| {
            let old = |k: usize| hs.len().checked_sub(k).map(|j| hs[j].i);
            let mut i = t.n(5);
            while Some(i) == old(1) || Some(i) == old(2) { i = (i + 1) % 5 }
            let up = if s.iter().filter(|s| **s == Front || **s == Flank).count() > 1 { 0.36 } else { t.of(&[0.0, 0.12, 0.24, 0.36]) };
            hs.push(House { r, s, i, up: if self.shape == 3 { 0.0 } else { up }, prev, v, corner })
        };
        // n houses in a row between two points of a street
        let cells = |a: f64, b: f64| { let n = if b - a < 1.0 { 0 } else { rnd((b - a) / wish).max(1) }; (0..n).map(move |i| (a + (b - a) * i as f64 / n as f64, a + (b - a) * (i + 1) as f64 / n as f64, i == 0, i + 1 == n)).collect::<Vec<_>>() };
        let no = [false; 4];
        let xa = if ring { x0 + de } else { x0 };
        if ring { add([x0, y0, xa, yc], [Front, Joint, Joint, Flank], 2, no, false) }
        let south = cells(xa, xc);
        for (a, b, first, last) in &south { add([*a, y0, *b, yc], [Front, Joint, Back, if *first && !ring { End } else { Joint }], 3, [false, *last && leg, false, *first && ring], false) }
        add([xc, y0, x1, yc], [Front, Flank, if leg { Joint } else { Back }, if south.is_empty() { End } else { Joint }], 3, no, true);
        if leg {
            let yb = if ring { y1 - dep } else { y1 };
            for (a, b, first, last) in cells(yc, yb) { add([xc, a, x1, b], [Joint, Front, if last && !ring { End } else { Joint }, if one { End } else { Back }], 0, [first && !one, false, last && ring, false], false) }
            if ring {
                add([xc, yb, x1, y1], [Joint, Flank, Front, Joint], 0, no, false);
                let mut north = cells(xa, xc);
                north.reverse();
                for (a, b, last, first) in north { add([a, yb, b, y1], [Back, Joint, Front, Joint], 1, [false, first, false, last], false) }
                add([x0, yb, xa, y1], [Joint, Joint, Front, Flank], 1, no, false);
                let mut west = cells(yc, yb);
                west.reverse();
                for (a, b, last, first) in west { add([x0, a, xa, b], [Joint, Back, Joint, Front], 2, [last, false, first, false], false) }
                let (z, k) = (hs.len(), hs[0].i); // the last one meets the first
                if hs[z - 1].i == k { hs[z - 1].i = (0..5).find(|i| *i != k && *i != hs[z - 2].i).unwrap_or(0) }
            }
        }
        match (ring, leg) {
            (true, _) => (hs, [xa, yc, xc, y1 - dep], [true; 4]),
            (_, true) => (hs, if one { [0.0; 4] } else { [x0, yc, xc, y - 0.15] }, [true, true, false, false]),
            _ => (hs, [x0, yc, x1, y - 0.15], [true, false, false, false]),
        }
    }
    /// the street level of side q: the backstreets of a block have no shops
    fn ground(&self, q: usize) -> u8 { if self.gr == 2 && q > 1 { 1 } else { self.gr } }
    /// the floor behind the front door
    fn zf(&self, gr: u8) -> f64 { match gr { 1 => if self.s[0] < 2.5 { 0.82 } else { 0.95 }, 2 => 0.14, _ => 0.6 } }
    /// close by, and few enough houses to draw every bar
    fn rich(&self) -> bool { self.m.near() && self.eco < 2 }
    fn lean(&self) -> bool { !self.m.near() && self.eco > 1 }
    fn dice(&self, p: V3) -> Dice { Dice::at(p, self.seed) }

    // ================================================================ a house
    fn house(&mut self, h: &House) {
        self.t = if h.i == 0 { "Trim2" } else { "Trim" };
        let (wall, zc) = (WALL[h.i], self.zc + h.up);
        let [x0, y0, x1, y1] = h.r;
        let zr = if self.shape == 3 { zc + 0.5 } else { zc + 0.12 };
        // the corner shop has its door across the corner: the house stands over it
        let c = if h.corner && self.gr == 2 { CUT - PR + 0.25 } else { 0.0 };
        if c > 0.0 {
            let (g, l) = between([x1 - c, y0], [x1, y0 + c]);
            self.q(&g, wall, 0.0, l, 0.0, 0.0, G1);
            self.m.poly("Trim", &[[x1, y0 + c, G1], [x1, y0, G1], [x1 - c, y0, G1]]);
        }
        // a stone foot, paint on the fronts, weathered boards behind
        let zb = if self.m.mid() { self.zf(1) - 0.18 } else { 0.0 };
        for q in 0..4 {
            let ((f, l), street) = (h.side(q), matches!(h.s[q], Front | Flank));
            let (a, b) = (if q == 1 { c } else { 0.0 }, if q == 0 { l - c } else { l });
            let m = if street { wall } else { "Rear" };
            if zb > 0.0 { self.q(&f, "Stone", a, b, 0.0, 0.0, zb) }
            if c > 0.0 { self.q(&f, m, a, b, 0.0, zb, G1); self.q(&f, m, 0.0, l, 0.0, G1, zr) } else { self.q(&f, m, 0.0, l, 0.0, zb, zr) }
        }
        if self.shape != 3 { self.m.quad_uv("Tin", [x0, y0, zr], [x1, y0, zr], [x1, y1, zr], [x0, y1, zr], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], [0.0; 2]) }
        for q in 0..4 { match h.s[q] { Front | Flank => self.street(h, q), Back => self.back(h, q), End => self.end(h, q), Joint => {} } }
        if self.shape == 2 && h.corner { self.turret(h) }
        if self.shape == 3 { self.mansard(h, zr) } else { self.flat(h, zr) }
    }
    fn sill(&self, k: usize, zf: f64) -> f64 { if k == 0 { zf + 0.8 } else { G1 + (k - 1) as f64 * FL + 0.7 } }
    /// a side on a street, from the paving to the cornice
    fn street(&mut self, h: &House, q: usize) {
        let ((f, l), gr, door) = (h.side(q), self.ground(q), h.s[q] == Front);
        let (wall, shin, zc, nb, zf) = (WALL[h.i], SHIN[h.i], self.zc + h.up, self.nb, self.zf(gr));
        let tur = self.shape == 2 && h.corner;
        let (a, b) = (if tur && q == 1 { TUR } else { 0.0 }, if tur && q == 0 { l - TUR } else { l });
        let w = b - a;
        let mut t = self.dice(f.at(0.0, 0.0, 2.0));
        let grand = t.f() < 0.34; // its second floor has pediments over the windows, its cornice one in the middle
        // the axes of the windows; a bay stands for two of them
        let whole = axes(a, b);
        let (mut cols, mut bay) = (whole.clone(), None);
        if self.shape == 2 && w > 4.3 {
            let bw = cl(w * 0.46, 2.1, 3.1);
            let b0 = if w < 7.2 { b - 0.3 - bw } else { a + w * 0.56 - bw / 2.0 };
            cols = axes(a, b0 - 0.1);
            cols.extend(axes(b0 + bw + 0.1, b));
            bay = Some([b0, b0 + bw]);
        }
        let ww = cl(w / whole.len().max(1) as f64 - 0.88, 0.72, 1.05);
        let low = gr != 1 && bay.is_some(); // over a shop or a porch the bay starts on the second floor
        let k0 = (gr == 2) as usize;
        for k in k0..nb {
            let us = if k == 0 && low { &whole } else { &cols };
            for (j, u) in us.iter().enumerate() {
                if k == 0 && door && j == 0 { continue }
                self.win(&f, *u, self.sill(k, zf), ww, 1.75, if k == 1 && grand && nb > 1 { 2 } else { 1 })
            }
        }
        if let Some([b0, b1]) = bay {
            let k0 = low as usize;
            if nb > k0 { let fl: Vec<V2> = (k0..nb).map(|k| [self.sill(k, zf), 1.75]).collect(); self.bay(&f, b0, b1, PR, if low { G1 - 0.05 } else { 0.0 }, zc - CB, &fl, wall, shin) } else { bay = None }
        }
        for (e, u) in [(0, 0.0), (1, l - 0.17)] { if (self.m.mid() || self.eco < 2) && (!(tur && e != q) || q > 1) { self.skin(&f, self.t, u, u + 0.17, 0.0, 0.07, if gr == 2 { G1 } else { self.zf(1) - 0.18 }, zc - CB, if self.m.mid() { "flr" } else { "f" }) } }
        self.cornice(&f, l, h.turns(q), zc, shin, bay, grand && self.shape == 1 && !h.corner);
        if self.shape != 2 && door && nb > 2 && whole.len() > 2 && !grand && t.f() < 0.6 { let k = whole.len(); self.escape(&f, (whole[k - 2] + whole[k - 1]) / 2.0, whole[k - 1] - whole[k - 2] + ww + 0.5) }
        let s = self.s[q];
        match gr {
            1 => {
                if door { let c = whole_or(&cols, w); self.door(&f, c, zf, 1.05, 2.15, DOOR[h.i], true); self.hood(&f, c, zf + 2.78); self.stoop(&f, c, s); self.area(h, q, Some(c)) } else { self.area(h, q, None) }
            }
            2 => if door || h.corner {
                if h.corner && q == 0 { self.shop(&f, [0.0, l], PR, true, h.side(1).1, s, h.i, &mut t) }
                else if door { self.shop(&f, [0.0, l], PR, false, l, s, h.i, &mut t) }
                else { // beyond the corner shop: the door of the flats over it, a window or two
                    let us = axes(Self::shop_end(l) + 0.4, l - 0.2);
                    for (j, u) in us.iter().enumerate() {
                        if j == 0 && us.len() > 1 { self.door(&f, *u, 0.14, 0.95, 2.15, DOOR[h.i], true); self.hood(&f, *u, 2.98) } else { self.win(&f, *u, 1.1, 0.85, 1.75, 1) }
                    }
                }
            },
            _ => {
                if door { let c = whole_or(if low { &whole } else { &cols }, w); self.door(&f, c, zf, 1.05, 2.15, DOOR[h.i], true); self.porch(h, q, Some(c)) }
                else if self.s[q] > PD { self.porch(h, q, None) } else { self.area(h, q, None) }
            }
        }
    }
    /// What stands before a front with a stoop: an iron fence on the lot line, low planting. pc: where the steps come down
    fn area(&mut self, h: &House, q: usize, pc: Option<f64>) {
        let (f, l) = h.side(q);
        let e = self.s[q] - 0.15;
        if self.m.l == 2 && self.eco < 2 { self.lid(&f, "AreaF", 0.0, l, 0.0, e + 0.15, PAV + 0.02) } // (the paving under the shade of the bars)
        // it goes on round a corner, unless a shop or a porch stands there; at a free end it comes back to the wall
        let ends = h.ends(q);
        let on = [3, 1].map(|k| { let p = (q + k) % 4; if matches!(h.s[p], Front | Flank) && self.ground(p) == 1 { self.s[p] - 0.15 } else { 0.0 } });
        let a = if on[0] > 0.0 { -on[0] } else if ends[0] == Joint { 0.0 } else { 0.05 };
        let b = if on[1] > 0.0 { l + on[1] } else if ends[1] == Joint { l } else { l - 0.05 };
        if ends[0] != Joint && on[0] == 0.0 { self.iron(f.p(a, 0.1), f.p(a, e)) }
        if ends[1] != Joint && on[1] == 0.0 { self.iron(f.p(b, e), f.p(b, 0.1)) }
        let mut t = self.dice(f.at(0.0, e, 1.0));
        match pc {
            Some(c) => {
                self.iron(f.p(a, e), f.p(c - 0.95, e)); self.iron(f.p(c + 0.95, e), f.p(b, e));
                // a clipped hedge along the fence, or shrubs under the windows
                let (u0, u1) = (c + 1.1, b - 0.12);
                if t.f() < 0.5 { self.hedge(&f, u0, u1, e - 0.55, e - 0.12, 0.62) } else { self.bed(&f, u0, u1.min(l - 0.1), if self.shape == 2 { PR + 0.1 } else { 0.15 }, if self.shape == 2 { PR + 0.65 } else { 0.8 }, PAV, 0.55) }
            }
            None => { self.iron(f.p(a, e), f.p(b, e)); self.hedge(&f, a.max(0.0) + 0.15, b - 0.15, if self.shape == 2 { e - 0.5 } else { 0.12 }, if self.shape == 2 { e - 0.12 } else { 0.55 }, 0.62) }
        }
    }
    fn hedge(&mut self, f: &Fr, u0: f64, u1: f64, o0: f64, o1: f64, h: f64) { if u1 - u0 > 0.3 && o1 - o0 > 0.1 { self.skin(f, if self.m.mid() { "Green" } else { "BedF" }, u0, u1, o0, o1, PAV, PAV + h, if self.m.mid() { "flrkt" } else { "ft" }) } }
    /// An iron fence from p to q: two rails, a post now and then, close up its spears
    fn iron(&mut self, p: V2, q: V2) {
        let (f, l) = between(p, q);
        if l < 0.3 || self.m.l == 2 { return }
        let (z, h) = (PAV, 0.95);
        for r in [0.12, h - 0.2] { if r > 0.5 || self.m.near() { self.skin(&f, "Iron", 0.0, l, -0.02, 0.02, z + r, z + r + self.m.pick(0.05, 0.08, 0.0), if self.m.near() { "fkt" } else { "fk" }) } }
        if !self.m.near() { return }
        let n = rnd(l / 2.3).max(1);
        for i in 0..=n { let u = l * i as f64 / n as f64; self.skin(&f, "Iron", u - 0.035, u + 0.035, -0.035, 0.035, z, z + h + 0.08, "fklrt") }
        self.m.fine = true;
        let n = if self.eco > 2 { 0 } else { rnd(l / [0.15, 0.22, 0.4][self.eco]).max(1) };
        for i in 0..n {
            let (u, z1) = (l * (i as f64 + 0.5) / n as f64, z + h);
            self.skin(&f, "Iron", u - 0.013, u + 0.013, 0.0, 0.0, z + 0.05, z1 - 0.1, "fk");
            for k in [-0.03, 0.03] { self.m.poly("Iron", &[f.at(u + k, 0.0, z1 - 0.1), f.at(u - k, 0.0, z1 - 0.1), f.at(u, 0.0, z1 + 0.03)]) }
        }
        self.m.fine = false;
    }
    /// a bar in the plane of a side wall, from p to q ([o, z]), at u
    fn rake(&mut self, f: &Fr, mat: &str, u: f64, p: V2, q: V2, w: f64, h: f64) {
        let c = |u: f64, p: V2, z: f64| f.at(u, p[0], p[1] + z);
        self.m.quad(mat, c(u - w, p, 0.0), c(u - w, q, 0.0), c(u - w, q, h), c(u - w, p, h));
        self.m.quad(mat, c(u + w, q, 0.0), c(u + w, p, 0.0), c(u + w, p, h), c(u + w, q, h));
        self.m.quad(mat, c(u - w, q, h), c(u + w, q, h), c(u + w, p, h), c(u - w, p, h))
    }
    /// A stoop: a stone landing before the door at c, steps down to the gate, iron rails with newels beside them
    fn stoop(&mut self, f: &Fr, c: f64, s: f64) {
        let (w, z, o) = (0.68, self.zf(1), 0.85);
        let run = s - 0.4 - o;
        if self.m.l == 2 && self.eco > 0 { return self.steps(f, c - w, c + w, 0.0, z, s - 0.6) }
        self.skin(f, "Step", c - w - 0.2, c + w + 0.2, 0.0, o, PAV, z, "flrt");
        self.steps(f, c - w, c + w, o, z, run);
        if self.m.l == 2 { return }
        for u in [c - w - 0.1, c + w + 0.1] {
            let (a, b, d) = ([0.06, z + 0.86], [o, z + 0.86], [o + run, PAV + 0.98]);
            let r = self.m.pick(0.025, 0.04, 0.0);
            self.rake(f, "Iron", u, a, b, r, 0.05); self.rake(f, "Iron", u, b, d, r, 0.05);
            if !self.m.near() { continue }
            for (p, z0) in [(b, z), (d, PAV)] { self.skin(f, "Iron", u - 0.045, u + 0.045, p[0] - 0.045, p[0] + 0.045, z0, p[1] + 0.12, "flrkt") }
            if self.eco > 1 { continue }
            self.m.fine = true;
            let n = if self.eco > 0 { 5 } else { 9 };
            for i in 0..n { // the balusters
                let k = (i as f64 + 0.5) / n as f64 * (o + run);
                let (z0, z1) = if k < o { (z, z + 0.86) } else { let t = (k - o) / run; (z + 0.1 - (z - PAV) * t, z + 0.86 + (PAV + 0.98 - z - 0.86) * t) };
                self.skin(f, "Iron", u, u, k - 0.013, k + 0.013, z0, z1, "lr")
            }
            self.m.fine = false;
        }
    }
    /// steps down from z to the paving between cheeks of the same stone, starting at o
    fn steps(&mut self, f: &Fr, u0: f64, u1: f64, o: f64, z: f64, run: f64) {
        let n = if self.eco > 2 { 3 } else { rnd((z - PAV) / 0.17).max(2) };
        if self.m.l == 2 { self.m.quad("Step", f.at(u0, o + run, PAV), f.at(u1, o + run, PAV), f.at(u1, o, z), f.at(u0, o, z)) }
        else { for i in 0..n { let zt = PAV + (z - PAV) * (n - i) as f64 / (n + 1) as f64; let (a, b) = (o + run * i as f64 / n as f64, o + run * (i + 1) as f64 / n as f64); self.skin(f, "Step", u0, u1, a, b, PAV, zt, "ft") } }
        if self.m.l == 2 { for (u, left) in [(u0, true), (u1, false)] { let mut p = [f.at(u, o, PAV), f.at(u, o + run, PAV), f.at(u, o, z)]; if !left { p.reverse() } self.m.poly("Step", &p) } return }
        if self.eco > 2 { for (u, m) in [(u0, "l"), (u1, "r")] { self.skin(f, "Step", u, u, o, o + run * 0.6, PAV, (z + PAV) * 0.6, m) } return }
        for (a, b) in [(u0 - 0.2, u0), (u1, u1 + 0.2)] { self.exu(f, "Step", &[[o, PAV], [o + run + 0.05, PAV], [o + run + 0.05, PAV + 0.24], [o, z + 0.06]], a, b) }
    }
    /// a flat hood on two consoles over a door, its underside at z
    fn hood(&mut self, f: &Fr, c: f64, z: f64) {
        let t = self.t;
        if self.m.l == 2 { if self.eco < 2 { self.skin(f, t, c - 0.9, c + 0.9, 0.0, 0.7, z, z + 0.2, "ft") } return }
        self.skin(f, t, c - 0.95, c + 0.95, 0.0, 0.72, z, z + 0.18, "flru");
        self.lid(f, "Tin", c - 0.95, c + 0.95, 0.0, 0.72, z + 0.18);
        if self.m.near() && self.eco < 2 {
            self.skin(f, t, c - 1.02, c + 1.02, 0.0, 0.8, z + 0.12, z + 0.2, "flrtu");
            for u in [c - 0.82, c + 0.82] { self.exu(f, t, &[[0.0, z], [0.0, z - 0.62], [0.12, z - 0.62], [0.26, z - 0.3], [0.6, z - 0.12], [0.6, z]], u - 0.07, u + 0.07) }
        } else { for u in [c - 0.82, c + 0.82] { self.exu(f, t, &[[0.0, z], [0.0, z - 0.6], [0.6, z]], u - 0.09, u + 0.09) } }
    }
    /// An iron fire escape over the windows round uc: a balcony under every sill, ladders between them, a short one below
    fn escape(&mut self, f: &Fr, uc: f64, w: f64) {
        if self.eco > 2 { return }
        let (a, b, o, near) = (uc - w / 2.0, uc + w / 2.0, 0.92, self.m.near());
        for k in 1..self.nb {
            let z = G1 + (k - 1) as f64 * FL + 0.42;
            if self.m.l == 2 { self.q(f, "Iron", a, b, o, z - 0.07, z + 0.4); continue }
            self.skin(f, "Iron", a, b, 0.0, o, z - 0.07, z, "flrtu");
            for h in [0.42, 0.88] {
                if h < 0.5 && !near { continue }
                self.skin(f, "Iron", a, b, o - 0.04, o, z + h, z + h + 0.05, "fkt");
                for u in [a, b - 0.04] { self.skin(f, "Iron", u, u + 0.04, 0.0, o, z + h, z + h + 0.05, "lrt") }
            }
            if near && self.eco < 2 {
                self.m.fine = true;
                let n = rnd(w / if self.eco > 0 { 0.4 } else { 0.24 });
                for i in 0..=n { let u = a + (w - 0.03) * i as f64 / n as f64; self.skin(f, "Iron", u, u + 0.03, o - 0.02, o - 0.02, z, z + 0.88, "fk") }
                for i in 1..4 { let y = o * i as f64 / 4.0; for u in [a + 0.02, b - 0.02] { self.skin(f, "Iron", u, u, y, y + 0.03, z, z + 0.88, "lr") } }
                self.m.fine = false;
            }
            if k + 1 < self.nb { // the ladder to the next balcony
                let (p, q) = if k % 2 == 1 { (a + 0.35, b - 0.75) } else { (b - 0.35, a + 0.75) };
                let (y0, y1) = (0.3, 0.75);
                let c = [f.at(p, y1, z), f.at(q, y1, z + FL), f.at(q, y0, z + FL), f.at(p, y0, z)];
                let c = if q > p { c } else { [c[3], c[2], c[1], c[0]] };
                self.m.quad("Iron", c[0], c[1], c[2], c[3]); self.m.quad("Iron", c[3], c[2], c[1], c[0]);
            } else if near { self.skin(f, "Iron", a + 0.3, a + 0.34, 0.1, 0.5, z, z + 2.6, "lr") }
        }
        if near { let z = G1 + 0.35; for u in [b - 0.75, b - 0.35] { self.skin(f, "Iron", u, u + 0.04, o - 0.03, o, z - 1.9, z, "fklr") } for i in 0..6 { let z = z - 1.8 + i as f64 * 0.32; self.skin(f, "Iron", b - 0.75, b - 0.33, o - 0.03, o, z, z + 0.03, "fk") } }
    }
    /// One long porch before the houses: a boarded floor, posts with small brackets, a low tin roof that leans on the
    /// walls and is mitred at the street corner. c: the door its steps lead to
    fn porch(&mut self, h: &House, q: usize, c: Option<f64>) {
        let ((f, l), ends, t) = (h.side(q), h.ends(q), "Trim");
        let own = std::mem::replace(&mut self.t, t); // (one paint for all of it, whatever the house behind wears)
        let go = [3, 1].map(|k| { let p = (q + k) % 4; matches!(h.s[p], Front | Flank) && self.s[p] > PD }); // on round the corner
        let (z, za, zb, zt, r) = (self.zf(3), 2.86, 3.12, G1 - 0.22, 0.32);
        let (a, b) = (if go[0] { -PD } else { 0.0 }, if go[1] { l + PD } else { l });
        let (a1, b1) = (if go[0] { a - r } else { a }, if go[1] { b + r } else { b });
        let (lo, hi) = (ends[0] != Joint && !go[0], ends[1] != Joint && !go[1]);
        self.m.poly_uv("Step", &[f.at(a, PD, z), f.at(b, PD, z), f.at(l, 0.0, z), f.at(0.0, 0.0, z)], &[[a, PD], [b, PD], [l, 0.0], [0.0, 0.0]], [0.0; 2]);
        self.q(&f, "Stone", a, b, PD - 0.02, PAV, z);
        self.m.poly_uv("Tin", &[f.at(a1, PD + r, zb), f.at(b1, PD + r, zb), f.at(l, 0.0, zt), f.at(0.0, 0.0, zt)], &[[a1, PD], [b1, PD], [l, 0.0], [0.0, 0.0]], [0.0; 2]);
        self.q(&f, t, a1, b1, PD + r, zb - 0.16, zb);
        self.skin(&f, t, a, b, PD - 0.16, PD, za, zb, if self.m.mid() { "fk" } else { "f" });
        if self.m.mid() { self.m.poly("Ceil", &[f.at(0.0, 0.0, zb - 0.02), f.at(l, 0.0, zb - 0.02), f.at(b1, PD + r, zb - 0.16), f.at(a1, PD + r, zb - 0.16)]) }
        for (on, u, left) in [(lo, 0.0, true), (hi, l, false)] { // an end that stands free
            if !on { continue }
            let side = |b: &mut Self, m: &str, p: &[V2]| { let mut p: Vec<V3> = p.iter().map(|q| f.at(u, q[0], q[1])).collect(); if !left { p.reverse() } b.m.poly(m, &p) };
            side(self, t, &[[0.0, za], [PD, za], [PD + r, zb - 0.16], [PD + r, zb], [0.0, zt]]);
            side(self, "Stone", &[[0.0, PAV], [PD, PAV], [PD, z], [0.0, z]]);
        }
        // posts and the rail between them, open at the steps
        let gap = c.map(|c| [c - 0.75, c + 0.75]);
        let mut us = vec![if go[0] { a + 0.1 } else { 0.1 }, if go[1] { b - 0.1 } else { l - 0.1 }];
        if ends[0] == Joint { us.remove(0); us.insert(0, 0.0) }
        if ends[1] == Joint { us.pop(); us.push(l) }
        if let Some(g) = gap { us.extend(g.iter().filter(|u| **u > us[0] + 0.5).copied().collect::<Vec<_>>()) }
        us.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let mut more = vec![];
        for w in us.windows(2) { let k = rnd((w[1] - w[0]) / 2.6).max(1); for i in 1..k { more.push(w[0] + (w[1] - w[0]) * i as f64 / k as f64) } }
        us.extend(more);
        us.sort_by(|a, b| a.partial_cmp(b).unwrap());
        for (i, u) in us.iter().enumerate() { if !(ends[1] == Joint && i + 1 == us.len()) { self.post(&f, *u, PD - 0.1, z, za) } }
        for w in us.windows(2) { if gap.is_some_and(|g| w[0] > g[0] - 0.1 && w[1] < g[1] + 0.1) { continue } self.rail(f.p(w[0], PD - 0.1), f.p(w[1], PD - 0.1), z, 0.78) }
        for (on, u) in [(lo, 0.1), (hi, l - 0.1)] { if on { self.rail(f.p(u, 0.0), f.p(u, PD - 0.1), z, 0.78) } }
        if let Some(c) = c { self.steps(&f, c - 0.55, c + 0.55, PD, z, self.s[q] - PD - 0.12) }
        self.t = own
    }
    /// a square post with a bracket to each side
    fn post(&mut self, f: &Fr, u: f64, o: f64, z0: f64, z1: f64) {
        let t = self.t;
        self.skin(f, t, u - 0.085, u + 0.085, o - 0.085, o + 0.085, z0, z1, if self.m.mid() { "flrk" } else { "f" });
        if !self.m.near() || self.eco > 1 { return }
        self.skin(f, t, u - 0.13, u + 0.13, o - 0.13, o + 0.13, z0 + 0.8, z0 + 0.9, "flrktu");
        self.skin(f, t, u - 0.13, u + 0.13, o - 0.13, o + 0.13, z1 - 0.55, z1 - 0.47, "flrktu");
        for k in [-1.0, 1.0] { self.exo(f, t, &[[u + k * 0.08, z1], [u + k * 0.08, z1 - 0.44], [u + k * 0.2, z1 - 0.2], [u + k * 0.5, z1]], o - 0.04, o + 0.04, true) }
    }
    /// a wooden rail with square balusters from p to q
    fn rail(&mut self, p: V2, q: V2, z: f64, h: f64) {
        let ((f, l), t) = (between(p, q), self.t);
        if l < 0.2 || self.m.l == 2 { return }
        self.skin(&f, t, 0.0, l, -0.05, 0.05, z + h - 0.08, z + h, if self.m.near() { "fktu" } else { "fkt" });
        if !self.m.near() { return self.skin(&f, "RailF", 0.0, l, 0.0, 0.0, z + 0.1, z + h - 0.08, "fk") }
        self.skin(&f, t, 0.0, l, -0.035, 0.035, z + 0.08, z + 0.14, "fkt");
        let n = rnd(l / [0.17, 0.26, 0.42, 0.8][self.eco]).max(1);
        let (y, faces) = if self.eco > 0 { (0.0, "fk") } else { (0.02, "fklr") }; // (sheets where there are very many)
        for i in 0..n { let u = l * (i as f64 + 0.5) / n as f64; self.skin(&f, t, u - 0.025, u + 0.025, -y, y, z + 0.14, z + h - 0.08, faces) }
    }

    // ================================================================ what is not the street
    /// the yard side of a house: plain windows, a door on a few wooden steps
    fn back(&mut self, h: &House, q: usize) {
        let (f, l) = h.side(q);
        let (us, zf) = (axes(0.0, l), 0.62);
        let us: Vec<f64> = if us.len() > 2 { us.iter().enumerate().filter(|(i, _)| us.len() != 3 || *i != 1).map(|(_, u)| *u).collect() } else { us };
        for k in 0..self.nb { for (j, u) in us.iter().enumerate() { if k == 0 && j == 0 { continue } self.win(&f, *u, self.sill(k, zf), 0.92, 1.7, 0) } }
        if let Some(u) = us.first().filter(|_| self.m.mid()) {
            self.door(&f, *u, zf, 0.9, 2.05, "Door2", false);
            self.skin(&f, "Fence", u - 0.7, u + 0.7, 0.0, 0.9, PAV, zf - 0.03, "flrt");
            if self.m.mid() { self.skin(&f, "Fence", u - 0.7, u + 0.7, 0.9, 1.25, PAV, 0.34, "flrt") }
        }
        if self.shape != 3 { let z = self.zc + h.up + 0.12; self.skin(&f, "Trim", 0.0, l, 0.0, 0.16, z - 0.24, z + 0.06, if self.m.near() { "flrtu" } else { "ft" }) }
        else { self.eave(&f, l, h) }
    }
    /// the wall on the lot line: the neighbour may stand against it, so only a few small windows
    fn end(&mut self, h: &House, q: usize) {
        let (f, l) = h.side(q);
        let n = rnd(l / 4.4).max(1);
        for k in 0..self.nb { for i in 0..n { self.win(&f, l * (i as f64 + 0.5) / n as f64, self.sill(k, 0.62) + 0.2, 0.75, 1.4, 0) } }
        if self.shape == 3 { self.eave(&f, l, h) }
    }
    /// the plain board and gutter at the foot of a mansard, at the back
    fn eave(&mut self, f: &Fr, l: f64, h: &House) { let z = self.zc + h.up + 0.5; self.skin(f, "Trim", 0.0, l, 0.0, 0.2, z - 0.3, z + 0.02, if self.m.near() { "flrtu" } else { "ft" }) }
    /// A deep wooden cornice along a front, l long: a frieze of panels, brackets, a crown. It goes on round the corner of
    /// the block (`turn`) and round a bay; `peak`: a low pediment in the middle.
    #[allow(clippy::too_many_arguments)]
    fn cornice(&mut self, f: &Fr, l: f64, turn: [bool; 2], zc: f64, shin: &str, bay: Option<V2>, peak: bool) {
        let (t, zb, zm, z1) = (self.t, zc - CB, zc + 0.36, zc + CT);
        let ext = |o: f64| (if turn[0] { -o } else { 0.0 }, if turn[1] { l + o } else { l });
        let run = |b: &mut Self, mat: &str, o0: f64, o1: f64, z0: f64, z1: f64, faces: &str| { let (u0, u1) = ext(o1); b.skin(f, mat, u0, u1, o0, o1, z0, z1, faces) };
        // (from afar a metre lies between its edge and the dormers of a mansard: the gold line of a player's own house follows it and does not climb over them)
        let co = match self.m.l { 0 => CO, 2 if self.shape == 3 => CO + 0.14, _ => CO - 0.04 };
        match self.m.l {
            0 => {
                run(self, t, 0.0, 0.1, zb - 0.12, zb, "flrtu");
                run(self, shin, 0.0, 0.05, zb, zm, "flr");
                run(self, t, 0.0, 0.34, zm - 0.12, zm, "flru");
                run(self, t, 0.0, CO - 0.1, zm, zm + 0.22, "flru");
                run(self, t, 0.0, CO, zm + 0.22, z1, "flru");
            }
            1 => { run(self, shin, 0.0, 0.05, zb, zm, "flr"); run(self, t, 0.0, co, zm, z1, "flr") }
            _ => { self.q(f, shin, 0.0, l, 0.05, zb, zm); run(self, t, 0.0, co, zm - 0.06, z1, "flr") }
        }
        run(self, "Tin", -0.15, co, z1, z1, "t");
        self.skin(f, "Tin", 0.0, l, -0.15, 0.0, zc, z1, "k");
        if self.m.mid() {
            let n = rnd(l / [1.0, 1.0, 1.4, 2.0][self.eco] / self.m.pick(1.0, 1.5, 1.0)).max(1);
            let us: Vec<f64> = (0..=n).map(|i| 0.14 + (l - 0.28) * i as f64 / n as f64).filter(|u| bay.is_none_or(|b| *u < b[0] - 0.2 || *u > b[1] + 0.2)).collect();
            self.brackets(f, &us, CO - 0.16, zm, 0.58);
        }
        if let Some([b0, b1]) = bay { // round the bay
            let k = bay_cut(b1 - b0);
            let r = |e: f64| Self::ring(f, b0, b1, PR, k, e);
            self.band(r(0.05), shin, zb, zm, "");
            if self.m.near() { self.band(r(0.1), t, zb - 0.12, zb, t); self.band(r(CO - 0.12), t, zm, zm + 0.22, ""); self.band(r(CO - 0.02), t, zm + 0.22, z1 + 0.01, "Tin") } else { self.band(r(CO - 0.06), t, zm, z1 + 0.01, "Tin") }
            if self.m.mid() { self.brackets(&f.out(0.0, PR), &[b0 + k + 0.05, (b0 + b1) / 2.0, b1 - k - 0.05], CO - 0.2, zm, 0.55) }
        }
        if peak && self.m.mid() {
            let (c, w, h) = (l / 2.0, 1.25, 0.62);
            let (o0, o1, p) = (-0.15, CO - 0.12, [[c - w, z1], [c + w, z1], [c, z1 + h]]);
            self.m.poly(t, &p.map(|p| f.at(p[0], o1, p[1])));
            self.m.poly("Tin", &[p[1], p[0], p[2]].map(|p| f.at(p[0], o0, p[1])));
            for (a, b) in [(p[1], p[2]), (p[2], p[0])] { self.m.quad("Tin", f.at(a[0], o1, a[1]), f.at(a[0], o0, a[1]), f.at(b[0], o0, b[1]), f.at(b[0], o1, b[1])) }
            if self.m.near() { let k = 0.66; self.m.poly(shin, &[[c - w * k, z1 + 0.08], [c + w * k, z1 + 0.08], [c, z1 + 0.08 + h * k]].map(|p| f.at(p[0], CO - 0.1, p[1]))) }
        }
    }

    // ================================================================ roofs
    /// a flat tin roof between low party walls, each with its stack; a skylight, the hatch
    fn flat(&mut self, h: &House, zr: f64) {
        let top = self.zc + 0.8;
        for q in 0..4 {
            if h.s[q] != End && !(h.s[q] == Joint && h.prev == q) { continue }
            let (f, l) = h.side(q);
            let (o0, o1) = if h.s[q] == End { (-0.3, 0.0) } else { (-0.15, 0.15) };
            let front = matches!(h.ends(q)[1], Front | Flank); // at which end of the wall the street is
            let (a, b) = if front { (0.12, l - 0.16) } else { (0.16, l - 0.12) };
            self.bx(&f, "Tar", a, b, o0, o1, zr - 0.4, top, "bt");
            if self.m.mid() { self.skin(&f, "Cope", a - 0.04, b + 0.04, o0 - 0.05, o1 + 0.05, top, top + 0.08, "fklrt") } else { self.lid(&f, "Cope", a, b, o0, o1, top) }
            let k = if front { 0.42 } else { 0.58 };
            self.chimney(f.p(l * k, (o0 + o1) / 2.0), &f, zr - 0.3, top + 1.0, 1.25);
        }
        let q = h.s.iter().position(|s| *s == Front).unwrap_or(0);
        let (f, l) = h.side(q);
        let dep = if q % 2 == 0 { h.r[3] - h.r[1] } else { h.r[2] - h.r[0] };
        self.furnish(&f.out(l / 2.0, -dep / 2.0), l, dep, zr, h.corner && self.shape == 1)
    }
    /// What stands on the roof of a house, round its middle: a skylight and a hatch; the stair house of the corner one
    fn furnish(&mut self, f: &Fr, l: f64, dep: f64, z: f64, stair: bool) {
        if self.eco > 2 && !self.m.near() || l < 3.4 || dep < 5.0 { return }
        let mut t = self.dice(f.at(0.0, 0.0, 9.0));
        let (hatch, light) = ([t.of(&[-0.22, 0.2]), t.u(0.18, 0.3)], [t.of(&[-0.12, 0.0, 0.14]), t.u(0.08, 0.2)]);
        if stair && dep > 6.5 && l > 5.0 {
            let (w, d, h) = (1.05, 1.6, 2.2);
            let g = f.out(l * 0.12, -dep * 0.14);
            let p = [g.p(-w, d), g.p(w, d), g.p(w, -d), g.p(-w, -d)];
            self.m.prism("Tar", &p, z, z + h, None, None);
            self.skin(&g, "Cope", -w - 0.1, w + 0.1, -d - 0.1, d + 0.1, z + h, z + h + 0.14, "flrkt");
            if self.m.mid() { self.q(&g.right(w).out(0.0, 0.0), "Door2", d - 0.5, d + 0.4, 0.02, z + 0.05, z + 2.0) }
        } else if self.m.mid() { // a hatch
            let g = f.out(l * hatch[0], -dep * hatch[1]);
            self.skin(&g, "Tar", -0.45, 0.45, -0.5, 0.5, z, z + 0.42, "flrk");
            self.lid(&g, "Tin", -0.5, 0.5, -0.55, 0.55, z + 0.43);
        }
        let g = f.out(l * light[0], dep * light[1]); // the skylight over the stairs
        let (a, b, c) = (0.62, 0.95, z + 0.33);
        if self.m.l == 2 { return self.lid(&g, "SkyF", -a, a, -b, b, c) }
        self.skin(&g, "Tar", -a, a, -b, b, z, c - 0.01, "flrk");
        for (x, y) in [(-a, 0.0), (0.0, a)] { let (za, zb) = if x < 0.0 { (c, c + 0.26) } else { (c + 0.26, c) }; self.m.quad_uv("Glass", g.at(x, b, za), g.at(y, b, zb), g.at(y, -b, zb), g.at(x, -b, za), [[0.14, 0.5], [0.7, 0.5], [0.7, 2.0], [0.14, 2.0]], [9.0, 12.0]) }
        if self.m.near() { for (o, r) in [(b, false), (-b, true)] { let mut p = [g.at(-a, o, c), g.at(a, o, c), g.at(0.0, o, c + 0.26)]; if r { p.reverse() } self.m.poly("Tar", &p) } }
        if self.rich() { let c = f.p(l * 0.3, -dep * 0.34); self.lathe("Tar", c, &[[0.06, z], [0.06, z + 0.7], [0.0, z + 0.71]], 6, 0.0) }
    }
    /// the slates over the houses: steep slopes to every side that is free, a dormer over the windows, a flat top
    fn mansard(&mut self, h: &House, z0: f64) {
        let (zt, e, wall) = (z0 + MH, MH / MS, WALL[h.i]);
        let e = e.min((h.r[2] - h.r[0]).min(h.r[3] - h.r[1]) * 0.36);
        let s = MH / e;
        let slope = |x: Side| matches!(x, Front | Flank | Back);
        for q in 0..4 {
            if h.s[q] == Joint { continue }
            let ((f, l), en) = (h.side(q), h.ends(q));
            // its top edge: drawn in where the next side slopes too, on into the corner house where the two leave a valley
            let cut = |k: usize| { let p = (q + [3, 1][k]) % 4; if slope(en[k]) { e } else if h.v[p] && h.s[q] == Back { -e } else { 0.0 } };
            let (c0, c1) = (cut(0), l - cut(1));
            if h.s[q] == End { self.m.quad("Rear", f.at(0.0, 0.0, z0), f.at(l, 0.0, z0), f.at(c1, 0.0, zt), f.at(c0, 0.0, zt)); continue }
            let at = |t: f64, k: f64, up: f64| { let (a, b) = (c0 * k, l + (c1 - l) * k); f.at(a + (b - a) * t, up - e * k, z0 + MH * k) };
            self.m.quad_uv("Slate", at(0.0, 0.0, 0.0), at(1.0, 0.0, 0.0), at(1.0, 1.0, 0.0), at(0.0, 1.0, 0.0), [[0.0, 0.0], [l, 0.0], [c1, 3.2], [c0, 3.2]], [0.0; 2]);
            for k in [0.3, 0.6] { // two courses of slates in the other tone, close by cut to points
                if self.m.near() && self.eco < 2 {
                    let n = rnd(l / if self.eco > 0 { 0.9 } else { 0.55 }).max(1);
                    for i in 0..n { let (t, w) = ((i as f64 + 0.5) / n as f64, 0.46 / n as f64); self.m.quad("Slate2", at(t, k - 0.1, 0.03), at(t + w, k, 0.03), at(t, k + 0.1, 0.03), at(t - w, k, 0.03)) }
                } else { self.m.quad("Slate2", at(0.0, k - 0.05, 0.04), at(1.0, k - 0.05, 0.04), at(1.0, k + 0.05, 0.04), at(0.0, k + 0.05, 0.04)) }
            }
            self.skin(&f, self.t, c0 - if slope(en[0]) { 0.05 } else { 0.0 }, c1 + if slope(en[1]) { 0.05 } else { 0.0 }, -e - 0.22, 0.08 - e, zt - 0.1, zt + 0.18, "fkt");
            let us = axes(0.0, l);
            let n = us.len();
            let us: Vec<f64> = if h.s[q] == Back { vec![l / 2.0] } else if n == 3 { vec![l * 0.27, l * 0.73] } else { us.into_iter().step_by(if n > 4 { 2 } else { 1 }).collect() };
            for u in us { self.dormer(&f, u, z0, s, wall) }
        }
        // the flat top; the corner house gives up a square of it to the valley
        let k = |q: usize| if slope(h.s[q]) { e } else { 0.0 };
        let (a, b, c, d) = (h.r[0] + k(3), h.r[1] + k(0), h.r[2] - k(1), h.r[3] - k(2));
        let mut top = |x0: f64, y0: f64, x1: f64, y1: f64| self.m.quad_uv("Tin", [x0, y0, zt], [x1, y0, zt], [x1, y1, zt], [x0, y1, zt], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], [0.0; 2]);
        let j = |q: usize| h.s[q] == Joint;
        match (0..4).find(|q| j(*q) && j((q + 1) % 4)) {
            Some(q) => { // the notch lies between its joints q and q + 1
                let (east, north) = (q == 0 || q == 1, q == 1 || q == 2);
                let x = if east { c - e } else { a + e };
                if east { top(a, b, x, d) } else { top(x, b, c, d) }
                let (x0, x1) = if east { (x, c) } else { (a, x) };
                if north { top(x0, b, x1, d - e) } else { top(x0, b + e, x1, d) }
            }
            None => top(a, b, c, d),
        }
        for q in 0..4 { // the fire walls, up over the slates, each with its stack
            if h.s[q] != End && !(h.s[q] == Joint && h.prev == q) { continue }
            let ((f, l), en) = (h.side(q), h.ends(q));
            let (o0, o1) = if h.s[q] == End { (-0.3, 0.02) } else { (-0.15, 0.15) };
            let [a, b] = en.map(|x| if x == End { 0.0 } else { e }); // (a joint beside a joint: the valley of a corner house)
            if self.m.mid() { self.exo(&f, "Cope", &[[0.1, z0], [l - 0.1, z0], [l - 0.1, z0 + 0.26], [l - b, zt + 0.28], [a, zt + 0.28], [0.1, z0 + 0.26]], o0, o1, true) }
            else if self.eco < 2 { self.lid(&f, "Cope", a, l - b, o0, o1, zt + 0.2) }
            self.chimney(f.p(l * 0.5, (o0 + o1) / 2.0), &f, zt - 0.1, zt + 1.3, 1.25);
        }
        let q = h.s.iter().position(|s| *s == Front).unwrap_or(0);
        let (f, l) = h.side(q);
        let dep = if q % 2 == 0 { h.r[3] - h.r[1] } else { h.r[2] - h.r[0] };
        self.furnish(&f.out(l / 2.0, -dep / 2.0), l, dep - 2.0 * e, zt, false)
    }
    /// a dormer on a slope of tangent s that starts at z: a sash window in a wooden front under a low gable
    fn dormer(&mut self, f: &Fr, u: f64, z: f64, s: f64, wall: &str) {
        let (t, inn, w, hh) = (self.t, 0.22, 1.45, 1.78);
        let (a, b, z0) = (u - w / 2.0, u + w / 2.0, z + inn * s);
        let (z1, zr) = (z0 + hh, z0 + hh + 0.46);
        let hit = |y: f64| -(y - z) / s; // how far in the slope is at the height y
        self.m.poly(wall, &[[a, z0 - 0.2], [b, z0 - 0.2], [b, z1], [u, zr], [a, z1]].map(|p| f.at(p[0], -inn, p[1])));
        self.skin(f, wall, a, b, hit(z1) - 0.05, -inn, z0 - 0.2, z1, "lr");
        let (o0, o1, e) = (hit(zr) - 0.1, self.m.pick(0.2, 0.2, 0.0) - inn, 0.16);
        let k = (zr - z1) / (w / 2.0);
        let ze = z1 - e * k + 0.05;
        self.slab("Slate", t, [f.at(a - e, o1, ze), f.at(u, o1, zr + 0.05), f.at(u, o0, zr + 0.05), f.at(a - e, o0, ze)], 0.14, [[0.0, 0.0], [0.0, 0.9], [1.2, 0.9], [1.2, 0.0]]);
        self.slab("Slate", t, [f.at(u, o1, zr + 0.05), f.at(b + e, o1, ze), f.at(b + e, o0, ze), f.at(u, o0, zr + 0.05)], 0.14, [[0.0, 0.9], [0.0, 0.0], [1.2, 0.0], [1.2, 0.9]]);
        self.win(&f.out(0.0, -inn), u, z0 + 0.28, 0.82, 1.36, 0);
        if self.rich() { self.skin(&f.out(0.0, -inn), t, a, b, 0.0, 0.1, z1 - 0.06, z1 + 0.06, "ftu") }
    }
    /// The turret at the street corner, eight-sided, from the paving (over a shop from the second floor) to a storey over
    /// the cornice, under a pointed slate roof
    fn turret(&mut self, h: &House) {
        let (wall, shin, t, zc) = (WALL[h.i], SHIN[h.i], self.t, self.zc + h.up);
        let r = 2.0;
        let c = [h.r[2] - r * 0.42, h.r[1] + r * 0.42];
        let pts = |r: f64| ngon(c[0], c[1], r, 8, 0.5);
        let (z0, zt) = (if self.gr == 2 { G1 } else { 0.0 }, zc + 2.95);
        if self.gr == 2 { self.m.loft(t, &pts(r * 0.62), &pts(r), G1 - 0.8, G1) }
        else { self.m.prism("Stone", &pts(r + 0.06), 0.0, self.zf(1) - 0.18, Some("Stone"), None) }
        let far = self.m.l == 2; // (from there its casings are half of what one sees of it)
        self.m.prism(if far { t } else { wall }, &pts(r), z0, zt, None, None);
        let ring = pts(r);
        let zf = self.zf(self.gr);
        for q in 0..8 {
            let (g, l) = between(ring[q], ring[(q + 1) % 8]);
            self.win(&g, l / 2.0, zc + CT + 0.42, 0.72, 1.25, if far { 3 } else { 0 });
            if self.m.mid() { self.q(&g, shin, 0.14, l - 0.14, 0.04, zt - 0.42, zt - 0.06) }
            if -g.o[1] < 0.6 && g.o[0] < 0.6 { continue } // the rest stands in the house
            for k in (self.gr == 2) as usize..self.nb {
                self.win(&g, l / 2.0, self.sill(k, zf), 0.8, 1.75, if far { 3 } else { 0 });
                let z = self.sill(k, zf);
                self.q(&g, if far { wall } else { shin }, 0.16, l - 0.16, if far { 0.06 } else { 0.04 }, z - 0.72, z - 0.22);
            }
        }
        // the cornice of the row goes round it, one of its own stands on top
        let mut round = |e: f64, a: f64, b: f64, m: &str| self.m.prism(m, &pts(r + e), a, b, Some(m), Some(m));
        round(0.08, zc - CB - 0.12, zc - CB, t);
        round(0.36, zc + 0.36, zc + CT, t);
        round(0.2, zt - 0.02, zt + 0.14, t);
        round(0.42, zt + 0.14, zt + 0.32, t);
        let z = zt + 0.32;
        let (hh, prof) = (r * 2.3, [[r + 0.36, 0.0], [r * 0.7, 0.24], [0.001, 1.0]]);
        for w in prof.windows(2) {
            let (a, b) = (pts(w[0][0]), pts(w[1][0]));
            if w[1][0] < 0.01 { for q in 0..8 { self.m.poly("Slate", &[at(a[q], z + hh * w[0][1]), at(a[(q + 1) % 8], z + hh * w[0][1]), at(c, z + hh)]) } } else { self.m.loft("Slate", &a, &b, z + hh * w[0][1], z + hh * w[1][1]) }
        }
        let y = |k: f64| (prof[1][0] * (1.0 - k) + 0.04, z + hh * (prof[1][1] + (1.0 - prof[1][1]) * k)); // one course in the other tone
        let (a, b) = (y(0.2), y(0.34));
        self.m.loft("Slate2", &pts(a.0), &pts(b.0), a.1, b.1);
        if self.m.mid() { self.lathe("Tin", c, &[[0.09, z + hh - 0.3], [0.04, z + hh + 0.1], [0.11, z + hh + 0.28], [0.0, z + hh + 0.75]], self.m.pick(6, 3, 3), 0.0) }
    }

    // ================================================================ the yard
    /// Behind the houses: a strip of paving along their walls, a garden for each between board fences, low planting at its
    /// end; in the middle of a block a common one. `by`: which sides of the yard have houses, the others are the lot line
    fn yard(&mut self, [x0, y0, x1, y1]: [f64; 4], by: [bool; 4], hs: &[House]) {
        let (w, d) = (x1 - x0, y1 - y0);
        if w < 0.8 || d < 0.8 { return }
        let c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
        for q in 0..4 { if !by[q] { self.boards(c[q], c[(q + 1) % 4], 1.7) } }
        let e = 1.35;
        let (a, b, m, n) = (x0 + if by[3] { e } else { 0.1 }, x1 - if by[1] { e } else { 0.1 }, y0 + e, y1 - if by[2] { e } else { 0.1 });
        if b - a < 0.8 || n - m < 0.8 { return }
        let f = Fr::new([a, m], [1.0, 0.0]);
        self.lid(&f, "Lawn", 0.0, b - a, m - n, 0.0, PAV + 0.03);
        // how deep the gardens of the south and north rows are, and those of the others
        let gy = if by[2] { (d * 0.34).min(11.0) } else if by[1] { (d * 0.5).min(6.5) } else { d - 0.1 };
        let gx = if by[3] { (w * 0.34).min(11.0) } else { (w * 0.55).min(6.5) };
        for h in hs { for q in 0..4 {
            if h.s[q] != Back { continue }
            let ((f, l), side) = (h.side(q), q % 2 == 1);
            // (the east and west rows' begin where the others' end)
            let (mut u0, mut u1) = (0.0f64, l);
            if side { let (lo, hi) = (y0 + gy, if by[2] { y1 - gy } else { y1 }); let t = |y: f64| (y - f.a[1]) * f.d[1]; let (p, r) = (t(lo), t(hi)); u0 = u0.max(p.min(r)); u1 = u1.min(p.max(r)) }
            if u1 - u0 < 1.0 { continue }
            let g = if side { gx } else { gy };
            if u1 == l && h.ends(q)[1] == Joint { self.boards(f.p(l, 0.1), f.p(l, g), 1.5) }
            if by[1] { self.boards(f.p(u0, g), f.p(u1, g), 1.5) }
            if g > 3.0 && self.eco < 3 { self.bed(&f, u0 + 0.4, u1 - 0.4, g - 0.95, g - 0.2, PAV + 0.03, 0.8) }
        } }
        let (p, r, s, t) = (x0 + gx, x1 - gx, y0 + gy, y1 - gy);
        if by[2] && r - p > 5.0 && t - s > 5.0 { // the common garden: paths round it and across, hedges beside them
            let f = Fr::new([p, s], [1.0, 0.0]);
            let (l, m) = (r - p, t - s);
            self.lid(&f, "Path", 0.3, l - 0.3, 0.3 - m, -0.3, PAV + 0.05);
            let (nx, ny) = (rnd(l / 13.0).max(1), rnd(m / 13.0).max(1));
            let (a, b) = ((l - 1.6) / nx as f64, (m - 1.6) / ny as f64);
            for i in 0..nx { for j in 0..ny {
                let (u, v) = (1.5 + a * i as f64, 1.5 + b * j as f64);
                let (u1, v1) = (u + a - 1.4, v + b - 1.4);
                self.hedge(&f, u, u1, -v1, -v, 0.5);
                self.lid(&f, "Lawn", u + 0.45, u1 - 0.45, 0.45 - v1, -0.45 - v, PAV + 0.52);
            } }
        }
    }

    // ================================================================ windows, doors, bays
    /// A sash window with its casing on the wall. head: 0 plain, 1 a moulded hood, 2 a low pediment, 3 plain between the
    /// woodwork of a bay
    #[allow(clippy::too_many_arguments)]
    fn win(&mut self, f: &Fr, uc: f64, z0: f64, w: f64, h: f64, head: u8) {
        let (a, b, z1, c, t) = (uc - w / 2.0, uc + w / 2.0, z0 + h, (w * 0.13).min(0.13), self.t);
        let mut d = self.dice(f.at(uc, 0.0, z0));
        let blind = if d.f() < 0.45 { h * d.u(0.2, 0.5) } else { 0.0 };
        let (bay, head) = (head == 3, head % 3);
        let top = z1 + if head > 0 { 0.26 } else { c };
        if self.m.l == 2 { // far off: a pane on its casing; at the backs, and where houses are very many, one face in the mean colour of both
            let both = head > 0 && self.eco < 2;
            if !bay { self.q(f, if both { t } else if t == "Trim" { "WinF" } else { "WinF2" }, a - c, b + c, 0.05, z0 - 0.14, top) }
            if bay || both { self.q(f, "PaneF", a, b, 0.12, z0, z1) }
            return;
        }
        if !self.m.near() {
            self.q(f, t, a - c - 0.03, b + c + 0.03, 0.04, z0 - 0.14, top);
            self.gl(f, "Glass", a, b, 0.08, z0, z1);
            if self.eco > 2 { return }
            self.lid(f, t, a - c, b + c, 0.0, if head > 0 { 0.28 } else { 0.18 }, top);
            if !self.lean() { self.lid(f, t, a - c, b + c, 0.0, 0.2, z0); self.q(f, t, a, b, 0.11, z0 + h * 0.48, z0 + h * 0.48 + 0.08) }
            if blind > 0.0 { self.q(f, "Blind", a, b, 0.10, z1 - blind, z1) }
            return;
        }
        if self.eco > 1 {
            self.q(f, t, a - c, b + c, 0.02, z0, z1);
            self.gl(f, "Glass", a, b, 0.05, z0, z1);
            if blind > 0.0 { self.q(f, "Blind", a, b, 0.07, z1 - blind, z1) }
            if self.eco > 2 { self.q(f, t, a - c - 0.05, b + c + 0.05, 0.16, z1, top); return self.lid(f, t, a - c - 0.05, b + c + 0.05, 0.0, 0.16, top) }
            self.skin(f, t, a - c - 0.05, b + c + 0.05, 0.0, 0.18, z0 - 0.12, z0, "ft");
            self.skin(f, t, a - c - 0.05, b + c + 0.05, 0.0, if head > 0 { 0.24 } else { 0.15 }, z1, top, "ftu");
            return self.q(f, t, a, b, 0.09, z0 + h * 0.48, z0 + h * 0.48 + 0.06);
        }
        self.gl(f, "Glass", a, b, 0.03, z0, z1);
        if blind > 0.0 { self.q(f, "Blind", a, b, 0.045, z1 - blind, z1) }
        for (x, y) in [(a - c, a), (b, b + c)] { self.skin(f, t, x, y, 0.0, 0.12, z0, z1, "flr") }
        self.skin(f, t, a - c - 0.05, b + c + 0.05, 0.0, 0.2, z0 - 0.12, z0, "flrtu");
        self.skin(f, t, a - c, b + c, 0.0, if head > 0 { 0.16 } else { 0.13 }, z1, z1 + if head > 0 { 0.18 } else { c }, "flrtu");
        if head == 1 { self.skin(f, t, a - c - 0.08, b + c + 0.08, 0.0, 0.26, z1 + 0.18, top, "flrtu") }
        if head == 2 { self.exo(f, t, &[[a - c - 0.1, z1 + 0.18], [b + c + 0.1, z1 + 0.18], [uc, z1 + 0.18 + w * 0.34]], 0.0, 0.2, false) }
        self.m.fine = true;
        self.skin(f, t, a, b, 0.03, 0.09, z0 + h * 0.48, z0 + h * 0.48 + 0.06, "ftu");
        for (x, y) in [(a, a + 0.05), (b - 0.05, b)] { self.q(f, t, x, y, 0.055, z0, z1) } // the stiles of the sash
        self.m.fine = false;
    }
    /// A panelled door of two leaves with a light over it, its foot on z0
    #[allow(clippy::too_many_arguments)]
    fn door(&mut self, f: &Fr, uc: f64, z0: f64, w: f64, h: f64, mat: &str, street: bool) {
        let (a, b, t) = (uc - w / 2.0, uc + w / 2.0, self.t);
        if street { let p = f.p(uc, 0.0); self.info.doors.push(p) }
        if !self.m.near() {
            self.q(f, t, a - 0.14, b + 0.14, 0.04, z0, z0 + h + 0.6);
            self.q(f, mat, a, b, 0.08, z0, z0 + h);
            if self.m.mid() { self.gl(f, "Glass", a, b, 0.08, z0 + h + 0.06, z0 + h + 0.44) }
            return;
        }
        self.gl(f, "Glass", a, b, 0.03, z0 + h + 0.08, z0 + h + 0.46);
        self.q(f, mat, a, b, 0.04, z0, z0 + h);
        self.skin(f, t, a, b, 0.0, 0.12, z0 + h, z0 + h + 0.08, "ftu");
        for (x, y) in [(a - 0.14, a), (b, b + 0.14)] { self.skin(f, t, x, y, 0.0, 0.16, z0, z0 + h + 0.46, "flr") }
        self.skin(f, t, a - 0.2, b + 0.2, 0.0, 0.24, z0 + h + 0.46, z0 + h + 0.6, "flrtu");
        if self.eco > 1 { return self.gl(f, "Glass", a + 0.18, b - 0.18, 0.055, z0 + h * 0.5, z0 + h - 0.18) }
        for (x, y) in [(a, uc), (uc, b)] { self.gl(f, "Glass", x + 0.12, y - 0.12, 0.055, z0 + h * 0.46, z0 + h - 0.2) }
        self.m.fine = true;
        for (x, y) in [(a, a + 0.1), (uc - 0.09, uc + 0.09), (b - 0.1, b)] { self.skin(f, mat, x, y, 0.04, 0.085, z0, z0 + h, "flr") }
        for (x, y) in [(z0, z0 + 0.2), (z0 + h * 0.38, z0 + h * 0.46), (z0 + h - 0.16, z0 + h)] { self.skin(f, mat, a, b, 0.04, 0.08, x, y, "ftu") }
        self.skin(f, "Glow", uc + 0.05, uc + 0.11, 0.08, 0.13, z0 + 0.98, z0 + 1.05, "flrt");
        self.m.fine = false;
    }
    /// the plan of a bay window between u0 and u1, grown by e
    fn ring(f: &Fr, u0: f64, u1: f64, pr: f64, k: f64, e: f64) -> [V2; 4] { [f.p(u0 - e * 1.3, 0.0), f.p(u0 + k - e * 0.45, pr + e), f.p(u1 - k + e * 0.45, pr + e), f.p(u1 + e * 1.3, 0.0)] }
    /// A band round a bay: its three faces, its top and its underside
    #[allow(clippy::too_many_arguments)]
    fn band(&mut self, r: [V2; 4], mat: &str, z0: f64, z1: f64, top: &str) {
        for i in 0..3 { let (f, l) = between(r[i], r[i + 1]); self.q(&f, mat, 0.0, l, 0.0, z0, z1) }
        if !top.is_empty() { self.m.poly(top, &r.map(|p| at(p, z1))) }
        if self.m.near() && self.eco < 2 { let mut q = r; q.reverse(); self.m.poly(mat, &q.map(|p| at(p, z0))) }
    }
    /// A canted bay from z0 to z1 with a window on each face at every floor in `fl` ([sill, height])
    #[allow(clippy::too_many_arguments)]
    fn bay(&mut self, f: &Fr, u0: f64, u1: f64, pr: f64, z0: f64, z1: f64, fl: &[V2], wall: &str, panel: &str) {
        let (k, t) = (bay_cut(u1 - u0), self.t);
        let r = Self::ring(f, u0, u1, pr, k, 0.0);
        self.band(r, if self.m.mid() { wall } else { t }, z0, z1, ""); // (far off it is woodwork, panels and panes)
        if z0 < 0.1 { let zb = self.zf(1) - 0.18; self.band(Self::ring(f, u0, u1, pr, k, 0.05), "Stone", 0.0, zb, "Stone") }
        for (j, w) in fl.iter().enumerate() {
            let (s, h) = (w[0], w[1]);
            for i in 0..3 {
                let (g, l) = between(r[i], r[i + 1]);
                let ww = if i == 1 { (l - 0.44).min(1.5) } else { l - 0.44 };
                if ww < 0.3 { continue }
                self.win(&g, l / 2.0, s, ww, h, 3);
                if self.m.mid() || self.eco < 3 { self.q(&g, panel, 0.14, l - 0.14, 0.04, s - 0.72, s - 0.2) }
            }
            if self.m.mid() { for i in [1, 2] { let g = Fr { a: r[i], ..*f }; self.skin(&g, t, -0.1, 0.1, -0.1, 0.07, if j == 0 && z0 < 0.1 { self.zf(1) - 0.1 } else { s - 0.76 }, s + h + 0.12, if i == 1 { "fl" } else { "fr" }) } }
            if j + 1 < fl.len() && self.m.mid() { self.band(Self::ring(f, u0, u1, pr, k, 0.1), t, s + h + 0.14, s + h + 0.34, t) }
        }
    }
    /// brackets under a cornice at the axes u: curled ones close by, plain wedges from further off
    fn brackets(&mut self, f: &Fr, u: &[f64], o: f64, z: f64, h: f64) {
        let t = self.t;
        for u in u.iter().step_by(if self.lean() { 2 } else { 1 }) {
            if self.m.near() && self.eco < 2 { self.exu(f, t, &[[0.0, z], [0.0, z - h], [0.13, z - h], [o * 0.45, z - h * 0.45], [o, z - 0.16], [o, z]], u - 0.075, u + 0.075) }
            else { self.exu(f, t, &[[0.0, z], [0.0, z - h], [o, z]], u - 0.09, u + 0.09) }
        }
    }
    fn chimney(&mut self, c: V2, f: &Fr, z0: f64, z1: f64, w: f64) {
        let g = Fr { a: c, ..*f };
        let (a, b) = (w / 2.0, 0.34);
        self.bx(&g, "Brick", -a, a, -b, b, z0, z1, if self.m.l == 2 { "b" } else { "bt" });
        if self.m.mid() { self.skin(&g, "Brick", -a - 0.08, a + 0.08, -b - 0.08, b + 0.08, z1 - 0.42, z1 - 0.16, "flrktu"); self.skin(&g, "Stone", -a - 0.05, a + 0.05, -b - 0.05, b + 0.05, z1, z1 + 0.1, "flrkt") }
        if self.rich() { for k in [-1.0, 1.0] { self.lathe("Pot", g.p(k * a * 0.5, 0.0), &[[0.13, z1 + 0.1], [0.1, z1 + 0.46], [0.13, z1 + 0.5], [0.05, z1 + 0.51]], 6, 0.0) } }
    }

    // ================================================================ shops
    /// how far the corner shop's front goes on along the side street, `dep` long
    fn shop_end(dep: f64) -> f64 { 4.8f64.min(dep * 0.48) }
    /// the window of a shop between u0 and u1 on the plane o: a stall riser, panes, a lit strip and goods behind them
    fn display(&mut self, f: &Fr, u0: f64, u1: f64, o: f64, paint: &str) {
        if u1 - u0 < 0.4 { return }
        let (z0, z1) = (0.62, 2.95);
        self.skin(f, paint, u0, u1, 0.0, o + 0.06, PAV, z0, "flrt");
        self.gl(f, "Shop", u0, u1, o, z0, z1);
        let n = rnd((u1 - u0) / 1.25).max(1);
        self.q(f, "Glow", u0 + 0.06, u1 - 0.06, o + 0.03, z1 - 0.5, z1 - 0.34);
        if !self.m.mid() { return }
        for i in 0..=n { let u = (u0 + (u1 - u0) * i as f64 / n as f64).clamp(u0 + 0.05, u1 - 0.05); let e = self.m.pick(0.045, 0.07, 0.0); self.skin(f, paint, u - e, u + e, o, o + 0.08, z0, z1, if self.m.near() { "flr" } else { "f" }) }
        self.skin(f, paint, u0, u1, o, o + 0.07, z1 - 0.62, z1 - 0.54, "f");
        for i in 0..n { // what the shop sells, along the foot of the window
            let (a, b) = (u0 + (u1 - u0) * i as f64 / n as f64 + 0.14, u0 + (u1 - u0) * (i + 1) as f64 / n as f64 - 0.14);
            let mut t = self.dice(f.at(a, o, 1.0));
            let m = t.of(&["Goods", "Cloth", "Wood", "Goods"]);
            self.q(f, m, a, b, o + 0.02, z0 + 0.02, z0 + t.u(0.25, 0.6));
            if self.m.near() { let c = a + (b - a) * t.u(0.2, 0.6); self.q(f, t.of(&["Cloth", "Wood", "Goods"]), c, (c + 0.35).min(b), o + 0.03, z0 + 0.02, z0 + t.u(0.7, 1.0)) }
        }
    }
    /// a canvas awning in one dark colour with a pale hem, from the plane o, its low edge `run` further out
    #[allow(clippy::too_many_arguments)]
    fn awning(&mut self, f: &Fr, u0: f64, u1: f64, o: f64, z: f64, run: f64, m: &str) {
        let (z1, h) = (z - run * 0.55, 0.26);
        self.m.quad(m, f.at(u0, o + run, z1), f.at(u1, o + run, z1), f.at(u1, o, z), f.at(u0, o, z));
        self.q(f, m, u0, u1, o + run, z1 - h, z1);
        for (u, left) in [(u0, true), (u1, false)] { let mut p = vec![f.at(u, o, z1), f.at(u, o + run, z1), f.at(u, o, z)]; if !left { p.reverse() } self.m.poly(m, &p) }
        if !self.m.near() { return }
        self.q(f, "Cloth", u0, u1, o + run + 0.01, z1 - h, z1 - h + 0.06);
        self.m.quad(m, f.at(u0, o, z - 0.02), f.at(u1, o, z - 0.02), f.at(u1, o + run, z1 - 0.02), f.at(u0, o + run, z1 - 0.02));
        self.skin(f, m, u0, u1, o + run - 0.01, o + run, z1 - h, z1, "k");
        for (u, left) in [(u0, false), (u1, true)] { let mut p = vec![f.at(u, o, z1), f.at(u, o + run, z1), f.at(u, o, z)]; if !left { p.reverse() } self.m.poly(m, &p) }
    }
    /// a blank board for the tenant's name, in a frame on the plane o
    fn board(&mut self, f: &Fr, uc: f64, o: f64, z: f64, w: f64) {
        let h = 0.5;
        if w < 1.6 { return }
        if self.m.mid() { self.skin(f, "Wood", uc - w / 2.0 - 0.07, uc + w / 2.0 + 0.07, o, o + 0.05, z - h / 2.0 - 0.07, z + h / 2.0 + 0.07, "flrt") }
        self.q(f, "Sign", uc - w / 2.0, uc + w / 2.0, o + 0.09, z - h / 2.0, z + h / 2.0);
        let p = f.at(uc, o + 0.09, z);
        self.info.boards.push(Board { x: p[0], y: p[1], z: p[2], face: f.o[1].atan2(f.o[0]), w, h });
    }
    /// The shop under a house: a door set back between two windows, a board, an awning; at the street corner the door is
    /// cut across the corner and the front runs on round it (`dep` = how long that side is)
    #[allow(clippy::too_many_arguments)]
    fn shop(&mut self, f: &Fr, [u0, u1]: V2, o: f64, corner: bool, dep: f64, s: f64, i: usize, t: &mut Dice) {
        let paint = SHOP[(i + self.seed as usize) % 3];
        let (door, awn) = (DOOR[i], AWN[(i * 2 + self.seed as usize) % 3]);
        let (zb, zt) = (2.95, G1 + 0.02);
        let e = 0.26;
        // the board that carries the house front
        let far = self.m.l == 2;
        self.skin(f, paint, u0 + 0.03, u1 - if corner { 0.0 } else { 0.03 }, 0.0, o, zb, zt - 0.3, if far { "flr" } else { "flru" });
        self.skin(f, paint, u0, u1, 0.0, o + 0.22, zt - 0.26, zt, if far { "flr" } else { "flrtu" });
        self.lid(f, "Tin", u0 + 0.02, u1 - 0.02, 0.0, o + if far { 0.22 } else { 0.14 }, zt + 0.02);
        let pier = |b: &mut Self, a: f64| { b.skin(f, paint, a, a + e, 0.0, o + 0.08, PAV, zt - 0.26, "flr"); if b.m.near() { b.bx(f, paint, a - 0.03, a + e + 0.03, 0.0, o + 0.13, PAV, 0.42, "bk"); b.q(f, "Cloth", a + 0.1, a + e - 0.1, o + 0.09, 0.7, 2.6) } };
        pier(self, u0);
        let (a, b) = (u0 + e, if corner { u1 - CUT } else { u1 - e });
        if !corner { pier(self, u1 - e) }
        let (dw, w) = (1.05, b - a);
        let left = w < 3.4 || t.f() < 0.35; // where the door stands back
        let d0 = if corner { b } else if left { a + 0.1 } else { a + (w - dw) * 0.5 };
        if corner { self.display(f, a, b - 0.12, o - 0.1, paint) } else {
            self.display(f, a, d0 - 0.05, o - 0.1, paint);
            self.display(f, d0 + dw + 0.12, b, o - 0.1, paint);
            self.door(f, d0 + dw / 2.0, 0.14, dw - 0.12, 2.15, door, true);
            self.lid(f, "Step", d0 - 0.05, d0 + dw + 0.12, 0.0, o, PAV + 0.06);
            for (u, m) in [(d0 - 0.05, "fr"), (d0 + dw + 0.12, "fl")] { if u > a + 0.1 && self.m.mid() { self.skin(f, paint, u - 0.05, u + 0.05, 0.0, o - 0.02, PAV, zb, m) } }
        }
        self.board(f, (u0 + u1) / 2.0, o, 3.3, (u1 - u0 - 0.9).min(4.6));
        if t.f() < 0.8 || corner { self.awning(f, a + 0.05, b - 0.05, o + 0.06, zb - 0.02, 1.15, awn) }
        if corner {
            // the corner: a door across it, a post under the house, and the front runs on along the side street
            let (g, l) = between(f.p(u1 - CUT, o - 0.25), f.p(u1 - 0.25, o - CUT));
            self.skin(&g, paint, 0.0, l, -0.2, 0.0, PAV, zb, "fk");
            self.door(&g, l / 2.0, 0.14, 1.05, 2.15, door, true);
            let c = f.p(u1 - 0.17, o - 0.17);
            if self.m.mid() { let n = self.m.pick(8, 5, 4); self.lathe("Iron", c, &[[0.17, PAV], [0.17, 0.5], [0.09, 0.62], [0.09, 2.6], [0.17, 2.72], [0.17, 2.95]], n, 0.5) }
            let (g, end, st) = (f.right(u1), Self::shop_end(dep), CUT - o);
            self.skin(&g, paint, 0.0, end, 0.0, 0.1, zb, zt - 0.3, "fru");
            self.skin(&g, paint, -o - 0.02, end, -0.02, 0.24, zt - 0.27, zt + 0.01, "flrtu");
            for u in [st - 0.02, end - e] { self.skin(&g, paint, u, u + e, 0.0, 0.16, PAV, zt - 0.26, "flr") }
            self.display(&g, st - 0.02 + e, end - e, 0.04, paint);
            self.board(&g, (st + end) / 2.0, 0.1, 3.3, (end - st - 0.5).min(3.2));
            if end - st > 1.6 { self.awning(&g, st + e + 0.05, end - e - 0.05, 0.17, zb - 0.02, 0.9, awn) }
        }
        // crates and tubs beside the door
        let z = PAV;
        for (k, u) in [u0 + 0.75, u1 - if corner { CUT + 1.0 } else { 0.85 }].into_iter().enumerate() {
            if s < 1.6 || t.f() < 0.4 { continue }
            if t.f() < 0.4 { self.tub(f, u, o + 0.45, 0.28, 0.42) }
            else if self.m.near() && self.eco < 2 { for i in 0..3 { let v = u + i as f64 * 0.52 - 0.6; self.skin(f, "Wood", v, v + 0.46, o + 0.22, o + 0.62, z + 0.35, z + 0.6, "flrt"); self.skin(f, "Wood", v + 0.05, v + 0.41, o + 0.27, o + 0.57, z, z + 0.35, "flr"); let c = f.at(v + 0.23, o + 0.42, z + 0.55); self.blob(if (i + k) % 2 == 0 { "Goods" } else { "Leaf" }, c, 0.2, 0.16, 0.1) } }
        }
    }

    // ================================================================ planting, boards
    /// a planted tub
    fn tub(&mut self, f: &Fr, u: f64, o: f64, r: f64, h: f64) {
        if self.m.l == 2 { return }
        let c = f.p(u, o);
        let n = self.m.pick(8, 5, 4);
        self.lathe("Stone", c, &[[r * 0.75, PAV], [r, PAV + h], [r * 0.8, PAV + h], [0.0, PAV + h - 0.02]], n, 0.0);
        self.blob("Green2", at(c, PAV + h - 0.05), r * 1.2, 0.5, 0.3);
    }
    fn blob(&mut self, mat: &str, c: V3, r: f64, h: f64, k: f64) {
        let n = self.m.pick(if self.eco > 0 { 5 } else { 6 }, 4, 4);
        let l: &[V2] = if self.rich() { &[[0.5, 0.0], [0.95, 0.35], [0.75, 0.78], [0.0, 1.0]] } else { &[[0.55, 0.0], [1.0, 0.45], [0.0, 1.0]] };
        let l: Vec<V2> = l.iter().map(|q| [q[0] * r, c[2] + q[1] * h]).collect();
        self.lathe(mat, [c[0], c[1]], &l, n, k)
    }
    /// a strip of low shrubs: clumps near, one soft bank from further off
    fn bed(&mut self, f: &Fr, u0: f64, u1: f64, o0: f64, o1: f64, z: f64, h: f64) {
        if u1 - u0 < 0.4 || o1 - o0 < 0.2 { return }
        if self.m.mid() { self.lid(f, "Soil", u0, u1, o0, o1, z + 0.02) }
        if self.m.l > 0 { return self.skin(f, "BedF", u0 + 0.1, u1 - 0.1, o0 + 0.05, o1 - 0.05, z, z + h * 0.75, if self.m.mid() { "flrkt" } else { "ft" }) }
        let r = ((o1 - o0).min(u1 - u0) * 0.55).min(0.45);
        let n = rnd((u1 - u0) / (r * if self.eco > 0 { 2.8 } else { 2.1 })).max(1);
        for i in 0..n {
            let mut t = self.dice(f.at(u0 + i as f64, o0, z));
            let u = u0 + (u1 - u0) * (i as f64 + 0.5) / n as f64;
            let c = f.at(u.min(u1 - r), (o0 + o1) / 2.0 + t.u(-0.08, 0.08), z);
            self.blob(t.of(&["Green", "Leaf", "Green2", "Green", "Bloom"]), c, r * t.u(0.9, 1.25), h * t.u(0.65, 1.15), t.f())
        }
    }
    /// a boarded garden fence
    fn boards(&mut self, p: V2, q: V2, h: f64) {
        let (f, l) = between(p, q);
        if l < 0.3 { return }
        self.skin(&f, "Fence", 0.0, l, -0.03, 0.03, PAV, h, if self.m.mid() { "fklrt" } else { "fkt" });
        if !self.rich() { return }
        self.bx(&f, "Fence", 0.0, l, -0.07, 0.07, h, h + 0.06, "");
        let n = rnd(l / 2.4).max(1);
        for i in 0..=n { let u = l * i as f64 / n as f64; self.bx(&f, "Fence", u - 0.07, u + 0.07, -0.08, 0.08, PAV, h + 0.12, "b") }
    }

    // ================================================================ pieces
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, f.at((u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), at(f.d, 0.0), [-f.o[0], -f.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    /// a flat face on the wall
    #[allow(clippy::too_many_arguments)]
    fn q(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        self.m.quad_uv(mat, f.at(u0, o, z0), f.at(u1, o, z0), f.at(u1, o, z1), f.at(u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [0.0; 2])
    }
    /// glass, its corners' measures kept off the bars the city's glass draws
    #[allow(clippy::too_many_arguments)]
    fn gl(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        let (a, b, c, d) = (0.14, 0.14 + (u1 - u0).min(1.24), 0.5, 0.5 + (z1 - z0).min(2.9));
        self.m.quad_uv(mat, f.at(u0, o, z0), f.at(u1, o, z0), f.at(u1, o, z1), f.at(u0, o, z1), [[a, c], [b, c], [b, d], [a, d]], [9.0, 12.0])
    }
    #[allow(clippy::too_many_arguments)]
    fn lid(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z: f64) {
        let p = [f.at(u0, o1, z), f.at(u1, o1, z), f.at(u1, o0, z), f.at(u0, o0, z)];
        self.m.quad_uv(mat, p[0], p[1], p[2], p[3], p.map(|q| [q[0], q[1]]), [0.0; 2])
    }
    /// The named faces of a box, whatever its size: front, back, left, right, top, under. For what must not leave by size.
    #[allow(clippy::too_many_arguments)]
    fn skin(&mut self, f: &Fr, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, faces: &str) {
        for c in faces.chars() {
            match c {
                'f' => self.q(f, mat, u0, u1, o1, z0, z1),
                'k' => self.m.quad(mat, f.at(u1, o0, z0), f.at(u0, o0, z0), f.at(u0, o0, z1), f.at(u1, o0, z1)),
                'l' => self.m.quad(mat, f.at(u0, o0, z0), f.at(u0, o1, z0), f.at(u0, o1, z1), f.at(u0, o0, z1)),
                'r' => self.m.quad(mat, f.at(u1, o1, z0), f.at(u1, o0, z0), f.at(u1, o0, z1), f.at(u1, o1, z1)),
                'u' => self.m.quad(mat, f.at(u0, o0, z0), f.at(u1, o0, z0), f.at(u1, o1, z0), f.at(u0, o1, z0)),
                _ => self.lid(f, mat, u0, u1, o0, o1, z1),
            }
        }
    }
    /// an outline [u, z] pulled out from o0 to o1
    fn exo(&mut self, f: &Fr, mat: &str, pts: &[V2], o0: f64, o1: f64, back: bool) {
        let mut p = pts.to_vec();
        if turn(&p) < 0.0 { p.reverse() }
        let n = p.len();
        let r: Vec<V3> = p.iter().map(|q| f.at(q[0], o1, q[1])).collect();
        self.m.poly_uv(mat, &r, &p, [0.0; 2]);
        if back { let r: Vec<V3> = p.iter().rev().map(|q| f.at(q[0], o0, q[1])).collect(); self.m.poly(mat, &r) }
        for i in 0..n { let (a, b) = (p[i], p[(i + 1) % n]); self.m.quad(mat, f.at(a[0], o0, a[1]), f.at(b[0], o0, b[1]), f.at(b[0], o1, b[1]), f.at(a[0], o1, a[1])) }
    }
    /// an outline [o, z] pulled along the wall from u0 to u1
    fn exu(&mut self, f: &Fr, mat: &str, pts: &[V2], u0: f64, u1: f64) {
        let p: Vec<V2> = pts.iter().map(|q| [-q[0], q[1]]).collect();
        self.exo(&f.right(u1), mat, &p, u0 - u1, 0.0, true)
    }
    /// a slab under the face p (counter-clockwise from above), t thick
    fn slab(&mut self, mat: &str, under: &str, p: [V3; 4], t: f64, uv: [V2; 4]) {
        self.m.quad_uv(mat, p[0], p[1], p[2], p[3], uv, [0.0; 2]);
        if self.m.l == 2 { return }
        let q = p.map(|a| [a[0], a[1], a[2] - t]);
        if self.m.near() { self.m.quad(under, q[3], q[2], q[1], q[0]) }
        for i in 0..4 { let j = (i + 1) % 4; self.m.quad(under, q[i], q[j], p[j], p[i]) }
    }
    /// rings [radius, height] turned about a point
    fn lathe(&mut self, mat: &str, c: V2, l: &[V2], n: usize, k: f64) {
        for w in l.windows(2) {
            let (a, b) = (ngon(c[0], c[1], w[0][0], n, k), ngon(c[0], c[1], w[1][0], n, k));
            for i in 0..n {
                let j = (i + 1) % n;
                if w[1][0] < 0.005 { self.m.poly(mat, &[at(a[i], w[0][1]), at(a[j], w[0][1]), at(b[i], w[1][1])]) }
                else if w[0][0] < 0.005 { self.m.poly(mat, &[at(a[i], w[0][1]), at(b[j], w[1][1]), at(b[i], w[1][1])]) }
                else { self.m.quad(mat, at(a[i], w[0][1]), at(a[j], w[0][1]), at(b[j], w[1][1]), at(b[i], w[1][1])) }
            }
        }
    }
}

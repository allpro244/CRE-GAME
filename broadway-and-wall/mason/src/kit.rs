//! WHAT AN ORDINARY NEW YORK BUILDING IS MADE OF: walls with windows in them, piers, courses, cornices, shopfronts, doors,
//! balconies, fire escapes, parapets. Every part knows its three levels of detail, so a design says only what goes where.
//!
//! Things are placed on a `Side`, a straight wall seen from outside: `u` metres along it from its left end, `w` out from it
//! (below 0: behind it), `z` up. A front is drawn in layers: a wall with holes in it (`grid`, `panel`), what fills the holes
//! (`win`, `shop`, `door`), and what stands in front (`pier`, `steps`, `row`, `balcony`).
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
mod more;
pub use more::*;

// ------------------------------------------------------------------------------------------------------------ sides
/// A straight wall: from `a` along `d`, `l` long, looking `o`. `e`: how far a layer in front of it reaches past each end for
/// each metre it stands out (1 at a square corner), so that layers of two sides meet.
#[derive(Clone, Copy, Debug)]
pub struct Side { pub a: V2, pub d: V2, pub o: V2, pub l: f64, pub e: V2 }
impl Side {
    pub fn at(&self, u: f64, w: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * w, self.a[1] + self.d[1] * u + self.o[1] * w, z] }
    pub fn p(&self, u: f64, w: f64) -> V2 { let q = self.at(u, w, 0.0); [q[0], q[1]] }
    /// where a layer `w` in front of it begins and ends
    pub fn u0(&self, w: f64) -> f64 { -self.e[0] * w }
    pub fn u1(&self, w: f64) -> f64 { self.l + self.e[1] * w }
    pub fn span(&self, w: f64) -> V2 { [self.u0(w), self.u1(w)] }
    pub fn face(&self) -> f64 { self.o[1].atan2(self.o[0]) }
    /// it looks onto a street: the main one (south), the one beside it (east), or the cut corner between them
    pub fn street(&self) -> bool { self.o[1] < -0.3 || self.o[0] > 0.9 }
    pub fn main(&self) -> bool { self.o[1] < -0.9 }
    /// the cut corner
    pub fn cut(&self) -> bool { self.o[0].abs() > 0.3 && self.o[1].abs() > 0.3 }
    /// a piece of it with ends of its own
    pub fn part(&self, u0: f64, u1: f64) -> Side { Side { a: self.p(u0, 0.0), l: u1 - u0, e: [if u0 < 0.01 { self.e[0] } else { 0.0 }, if u1 > self.l - 0.01 { self.e[1] } else { 0.0 }], ..*self } }
    /// the same wall `w` further out
    pub fn out(&self, w: f64) -> Side { Side { a: self.p(self.u0(w), w), l: self.u1(w) - self.u0(w), ..*self } }
}
/// The walls of an outline (counter-clockwise, bulging everywhere).
pub fn sides(ring: &[V2]) -> Vec<Side> {
    let e = edges(ring);
    let n = e.len();
    let turn = |a: &Edge, b: &Edge| { let (s, c) = (a.d[0] * b.d[1] - a.d[1] * b.d[0], a.d[0] * b.d[0] + a.d[1] * b.d[1]); (s.atan2(c) / 2.0).tan() };
    (0..n).map(|i| Side { a: e[i].a, d: e[i].d, o: e[i].o, l: e[i].l, e: [turn(&e[(i + n - 1) % n], &e[i]), turn(&e[i], &e[(i + 1) % n])] }).collect()
}
/// A rectangle [x0, y0, x1, y1] with its street corner cut off, `c` along each side (0: square).
pub fn block(r: [f64; 4], c: f64) -> Vec<V2> {
    let [x0, y0, x1, y1] = r;
    if c < 0.05 { rect(x0, y0, x1, y1) } else { vec![[x0, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1], [x0, y1]] }
}
/// A rectangle whose corners are rounded: `r` each (south west, south east, north east, north west), `n` steps a quarter turn.
pub fn rounded(b: [f64; 4], r: [f64; 4], n: usize) -> Vec<V2> {
    let [x0, y0, x1, y1] = b;
    let c = [[x0 + r[0], y0 + r[0]], [x1 - r[1], y0 + r[1]], [x1 - r[2], y1 - r[2]], [x0 + r[3], y1 - r[3]]];
    let own = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    (0..4).flat_map(|i| -> Vec<V2> {
        if r[i] < 0.05 { return vec![own[i]] }
        (0..=n).map(|k| { let a = std::f64::consts::FRAC_PI_2 * (i as f64 + 2.0 + k as f64 / n as f64); [c[i][0] + a.cos() * r[i], c[i][1] + a.sin() * r[i]] }).collect()
    }).collect()
}
/// A bay that stands out of a wall from `u[0]` to `u[1]`: its three walls. `out`: how far; `slant`: how much shorter its front is
/// at each end (0: square).
pub fn jut(s: &Side, u: V2, out: f64, slant: f64) -> Vec<Side> {
    let p = [s.p(u[0], 0.0), s.p(u[0] + slant, out), s.p(u[1] - slant, out), s.p(u[1], 0.0)];
    let mut v = sides(&p);
    v.truncate(3);
    let e = [v[1].e[0], v[1].e[1]];
    v[0].e = [0.0, e[0]];
    v[2].e = [e[1], 0.0];
    v
}
/// Openings `wide` metres wide, evenly along a wall `l` long: about `bay` apart, the first and last `end` from its corners.
pub fn spread(l: f64, end: f64, bay: f64, wide: f64) -> Vec<V2> {
    let n = round_even((l - 2.0 * end) / bay).max(1.0) as usize;
    let b = (l - 2.0 * end) / n as f64;
    let w = wide.min(b - 0.35).max(0.4);
    (0..n).map(|i| { let c = end + (i as f64 + 0.5) * b; [c - w / 2.0, c + w / 2.0] }).collect()
}
/// Each of `cols` made into `n` openings with `gap` between them (pairs and threes under one lintel).
pub fn split(cols: &[V2], n: usize, gap: f64) -> Vec<V2> {
    cols.iter().flat_map(|c| { let w = (c[1] - c[0] - gap * (n - 1) as f64) / n as f64; (0..n).map(move |i| { let u = c[0] + i as f64 * (w + gap); [u, u + w] }) }).collect()
}
/// Which of `n` bays of a front are its strong ones: the ends of a long front, and its middle. None on a short one.
pub fn strong(n: usize) -> Vec<bool> {
    let e = if n >= 22 { 2 } else if n >= 9 { 1 } else { 0 };
    let m = if n >= 13 { if n % 2 == 0 { 2 } else { 3 } } else { 0 };
    (0..n).map(|i| i < e || i >= n - e || (m > 0 && i >= (n - m) / 2 && i < (n - m) / 2 + m)).collect()
}

// ------------------------------------------------------------------------------------------------------------ openings
/// A hole in a wall, and how high its arch rises within it (0: a flat head).
#[derive(Clone, Copy, Debug)]
pub struct Hole { pub u: V2, pub z: V2, pub arch: f64 }
pub fn hole(u: V2, z0: f64, z1: f64) -> Hole { Hole { u, z: [z0, z1], arch: 0.0 } }
impl Hole {
    pub fn w(&self) -> f64 { self.u[1] - self.u[0] }
    pub fn mid(&self) -> f64 { (self.u[0] + self.u[1]) / 2.0 }
    /// its arch from left to right, in `k` steps, `r` outside the edge
    fn curve(&self, k: usize, r: f64) -> Vec<V2> {
        // (a flat arch is part of a larger circle: the usual segment head)
        let (h, a) = (self.w() / 2.0, self.arch.min(self.w() / 2.0));
        let big = (h * h + a * a) / (2.0 * a);
        let t = (h / big).min(1.0).asin();
        (0..=k).map(|i| { let q = -t + 2.0 * t * i as f64 / k as f64; [self.mid() + (big + r) * q.sin(), self.z[1] - big + (big + r) * q.cos()] }).collect()
    }
}
/// How a window is divided.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Panes {
    /// one sheet in a frame
    One,
    /// two sashes, one over the other, each of so many small panes across and up (1, 1: plain)
    Sash(u8, u8),
    /// leaves side by side
    Leaves(u8),
    /// a grid of small panes, across and up: steel windows
    Steel(u8, u8),
    /// a wide fixed sheet between two narrow sashes
    Chicago,
    /// leaves with one long light over them
    Tee(u8),
    /// a wide sheet and a narrow leaf beside it: where the upright between them stands (0 to 1)
    Part(f64),
}
/// What is over a window: nothing, a flat lintel (paint, height), one with a keystone, a splayed one with a keystone, a small
/// cornice, or for an arch a ring of stones.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Over<'a> { None, Lintel(&'a str, f64), Key(&'a str, f64), Splay(&'a str, f64), Hood(&'a str), Ring(&'a str, f64) }
#[derive(Clone, Copy, Debug)]
pub struct Win<'a> {
    pub panes: Panes,
    /// how far the frame stands behind the wall, its paint and its width
    pub deep: f64, pub frame: &'a str, pub bar: f64,
    /// the sides of the hole ("": the wall's own), and a sill that stands out ("": none)
    pub jamb: &'a str, pub sill: &'a str,
    pub over: Over<'a>, pub glass: &'a str,
    /// a flat frame of stone round it: its paint ("": none) and its width
    pub trim: &'a str, pub trim_w: f64,
}
pub const WIN: Win = Win { panes: Panes::Sash(1, 1), deep: 0.20, frame: "Frame", bar: 0.07, jamb: "", sill: "", over: Over::None, glass: "Glass", trim: "", trim_w: 0.18 };
/// A wall with the same windows in every column and row.
#[derive(Clone, Copy)]
pub struct Grid<'a> { pub mat: &'a str, pub u: V2, pub z: V2, pub w: f64, pub cols: &'a [V2], pub rows: &'a [V2], pub win: &'a Win<'a>, /** the wall between a window and the one over it ("": as the rest) */ pub apron: &'a str }
pub const GRID: Grid = Grid { mat: "Wall", u: [0.0; 2], z: [0.0; 2], w: 0.0, cols: &[], rows: &[], win: &WIN, apron: "" };

/// A shopfront: its frame, what is under the glass, its board and its awning ("": none).
#[derive(Clone, Copy, Debug)]
pub struct Shop<'a> { pub frame: &'a str, pub foot: &'a str, pub board: &'a str, pub awning: &'a str, pub glass: &'a str, pub deep: f64, /** about so wide is one sheet */ pub pane: f64 }
pub const SHOP: Shop = Shop { frame: "Iron", foot: "Foot", board: "Board", awning: "", glass: "Shop", deep: 0.35, pane: 1.7 };

/// What shelters an entrance.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Cover<'a> { None, Cloth(&'a str), Metal(&'a str) }
/// The entrance of the house: how wide (0: none), how far under the top of the street level its head is, its doors' frame and
/// glass, the stone round it ("": none), what shelters it, and a pair of lamps.
#[derive(Clone, Copy, Debug)]
pub struct Entry<'a> { pub wide: f64, pub head: f64, pub frame: &'a str, pub glass: &'a str, pub stone: &'a str, pub cover: Cover<'a>, pub lamps: bool }
pub const ENTRY: Entry = Entry { wide: 2.4, head: 1.0, frame: "Iron", glass: "Lobby", stone: "", cover: Cover::None, lamps: false };
/// A street level. With shops: one every `bay` metres between piers `pier` wide. Without (`bay` 0): windows `back` metres
/// apart. `end`: solid wall at the corners. `head`: wall over the openings; `sill`: under the windows. `arch`: how high the
/// heads rise, as a share of the opening's width (0.5: round).
#[derive(Clone, Copy)]
pub struct Street<'a> { pub wall: &'a str, pub bay: f64, pub pier: f64, pub end: f64, pub head: f64, pub arch: f64, pub shop: &'a Shop<'a>, pub entry: Entry<'a>, pub win: &'a Win<'a>, pub win_wide: f64, pub back: f64, pub sill: f64 }
pub const STREET: Street = Street { wall: "Base", bay: 5.2, pier: 0.8, end: 0.8, head: 0.55, arch: 0.0, shop: &SHOP, entry: ENTRY, win: &WIN, win_wide: 1.4, back: 3.4, sill: 1.1 };

pub struct Kit<'a> {
    pub m: &'a mut Mesh, pub info: Info,
    /// the ground floor's height, every other floor's, and how many floors
    pub gh: f64, pub fl: f64, pub n: i32,
    /// 0 a building of middling size, 1 a large one, 2 a very large one: each window gets by with less
    pub lean: u8,
    id: usize,
}
impl<'a> Kit<'a> {
    pub fn new(m: &'a mut Mesh, lot: Lot, gh: f64, fl: f64) -> Kit<'a> {
        let walls = 2.0 * (lot.w + lot.d) * (gh + fl * (lot.floors as f64 - 1.0));
        Kit { m, info: Info::default(), gh, fl, n: lot.floors as i32, lean: (walls > 7_000.0) as u8 + (walls > 17_000.0) as u8, id: 0 }
    }
    /// the level of floor `f` (0 the ground floor)
    pub fn z(&self, f: i32) -> f64 { if f <= 0 { 0.0 } else { self.gh + self.fl * (f - 1) as f64 } }
    /// notes how many floors the street level takes up, base and all (Info::foot)
    pub fn foot(&mut self, floors: i32) { let f = floors.max(1); self.info.foot = crate::Foot { floors: f as u32, z: self.z(f), each: self.fl } }
    /// the windows of floors f0 to f1: from `a` to `b` over each floor
    pub fn rows(&self, f0: i32, f1: i32, a: f64, b: f64) -> Vec<V2> { (f0..f1).map(|f| [self.z(f) + a, self.z(f) + b]).collect() }

    // -------------------------------------------------------------------------------------------------- flat pieces
    pub fn quad(&mut self, s: &Side, mat: &str, u: V2, z: V2, w: f64) {
        if u[1] - u[0] < 1e-4 || z[1] - z[0] < 1e-4 { return }
        self.m.quad_uv(mat, s.at(u[0], w, z[0]), s.at(u[1], w, z[0]), s.at(u[1], w, z[1]), s.at(u[0], w, z[1]), [[u[0], z[0]], [u[1], z[0]], [u[1], z[1]], [u[0], z[1]]], [0.0; 2])
    }
    /// a level strip along a wall between two distances from it, mitred at its corners; `up`: it looks up, else down
    pub fn strip(&mut self, s: &Side, mat: &str, u: Option<V2>, w0: f64, w1: f64, z: f64, up: bool) {
        let (a, b) = (u.unwrap_or(s.span(w0)), u.unwrap_or(s.span(w1)));
        let q = [s.at(a[0], w0, z), s.at(b[0], w1, z), s.at(b[1], w1, z), s.at(a[1], w0, z)];
        if up == (w1 > w0) { self.m.poly(mat, &q) } else { self.m.poly(mat, &[q[3], q[2], q[1], q[0]]) }
    }
    /// an upright box on a wall; `skip` as Mesh::obox (f its face, k its back, l, r, t, b)
    #[allow(clippy::too_many_arguments)]
    pub fn bx(&mut self, s: &Side, mat: &str, u: V2, w: V2, z: V2, skip: &str) {
        let c = s.at((u[0] + u[1]) / 2.0, (w[0] + w[1]) / 2.0, z[0]);
        self.m.obox(mat, c, [s.d[0], s.d[1], 0.0], [-s.o[0], -s.o[1], 0.0], [0.0, 0.0, 1.0], u[1] - u[0], w[1] - w[0], z[1] - z[0], skip)
    }
    /// A pier in front of a wall, from `w[0]` to `w[1]` out. From far away one that hardly stands out is a stripe.
    pub fn pier(&mut self, s: &Side, mat: &str, u: V2, w: V2, z: V2, top: bool) {
        let (wide, deep) = (u[1] - u[0], w[1] - w[0]);
        if self.m.l > 0 && (deep < THIN[self.m.l as usize] || wide < THIN[self.m.l as usize]) { if wide > self.m.pick(0.0, 0.14, 0.28) { self.quad(s, mat, u, z, w[1]) } return }
        self.bx(s, mat, u, w, z, if top { "bk" } else { "bkt" })
    }
    /// The same box over and over: brackets, dentils, panels. `size`: wide, high, how far out.
    pub fn row(&mut self, s: &Side, mat: &str, at: &[f64], w: f64, z: f64, size: V3) {
        if size[1].min(size[0]).max(size[2].min(size[0].max(size[1]))) < THIN[self.m.l as usize] { return }
        for u in at { self.bx(s, mat, [u - size[0] / 2.0, u + size[0] / 2.0], [w, w + size[2]], [z, z + size[1]], if self.m.near() { "kt" } else { "ktb" }) }
    }
    /// A moulding round `ss`: from `z` up, each step (height, how far out). The wall it sits on is `w` out. Returns its top.
    pub fn steps(&mut self, ss: &[Side], mat: &str, z: f64, w: f64, prof: &[V2]) -> f64 {
        let (high, most) = (prof.iter().map(|p| p[0]).sum::<f64>(), prof.iter().fold(0.0f64, |a, p| a.max(p[1])));
        let end = z + high;
        if self.m.l == 2 {
            if high < 0.25 && most < 0.3 { return end }
            // (its broad upper part, as one)
            let low = prof.iter().take_while(|p| p[1] < most * 0.55).map(|p| p[0]).sum::<f64>();
            for s in ss { self.quad(s, mat, s.span(w + most), [z + low, end], w + most); if most > 0.25 { self.strip(s, mat, None, w - 0.05, w + most, end, true) } if low > 0.3 { self.quad(s, mat, s.span(w + 0.02), [z, z + low], w + 0.02) } }
            return end;
        }
        for s in ss {
            let (mut y, mut was) = (z, 0.0);
            for p in prof {
                let (o, was_o) = (w + p[1], w + was);
                if (o - was_o).abs() > self.m.pick(0.004, 0.16, 0.0) { self.strip(s, mat, None, was_o, o, y, p[1] < was) }
                self.quad(s, mat, s.span(o), [y, y + p[0]], o);
                y += p[0];
                was = p[1];
            }
            if was > 0.004 { self.strip(s, mat, None, w - 0.05, w + was, y, true) }
        }
        end
    }
    /// A plain course: `h` high, `out` from the wall. Returns where the wall over it starts: from afar a small one is left out, and that wall
    /// comes down to the one below.
    pub fn course(&mut self, ss: &[Side], mat: &str, z: f64, h: f64, out: f64) -> f64 { let end = self.steps(ss, mat, z, 0.0, &[[h, out]]); if self.m.l == 2 && h < 0.25 && out < 0.3 { z } else { end } }

    // -------------------------------------------------------------------------------------------------- walls
    /// A wall with holes in it. Holes that stand over each other have the same ends; none overlap.
    pub fn panel(&mut self, s: &Side, mat: &str, u: V2, z: V2, w: f64, holes: &[Hole]) { self.panel_with(s, mat, mat, u, z, w, holes) }
    /// The same with `apron` between holes that stand over each other.
    #[allow(clippy::too_many_arguments)]
    pub fn panel_with(&mut self, s: &Side, mat: &str, apron: &str, u: V2, z: V2, w: f64, holes: &[Hole]) {
        let mut h: Vec<Hole> = holes.to_vec();
        h.sort_by(|a, b| (a.u[0], a.z[0]).partial_cmp(&(b.u[0], b.z[0])).unwrap());
        let mut x = u[0];
        let mut i = 0;
        while i < h.len() {
            let c = h[i].u;
            self.quad(s, mat, [x, c[0]], z, w);
            let (mut y, first) = (z[0], i);
            while i < h.len() && (h[i].u[0] - c[0]).abs() < 1e-6 {
                self.quad(s, if i > first { apron } else { mat }, c, [y, h[i].z[0]], w);
                self.haunch(s, mat, &h[i], w);
                y = h[i].z[1];
                i += 1;
            }
            self.quad(s, mat, c, [y, z[1]], w);
            x = c[1];
        }
        self.quad(s, mat, [x, u[1]], z, w);
    }
    /// The wall between an arch and the square round it.
    fn haunch(&mut self, s: &Side, mat: &str, h: &Hole, w: f64) {
        if h.arch <= 0.0 { return }
        let c = h.curve(self.m.pick(12, 6, 4), 0.0);
        let half = c.len() / 2;
        for (u, p) in [(h.u[0], &c[..=half]), (h.u[1], &c[half..])] {
            // (a fan from the corner: the arch bulges towards it)
            let mut q = vec![s.at(u, w, h.z[1])];
            q.extend(p.iter().map(|p| s.at(p[0], w, p[1])));
            self.m.poly(mat, &q);
        }
    }
    /// The glass behind a wall from afar: one sheet, its floors and bays laid so that a window is a room.
    fn sheet(&mut self, s: &Side, glass: &str, u: V2, z: V2, w: f64, pitch: f64, mid: f64) { self.sheet_of(s, glass, u, z, w, pitch, mid, None) }
    /// `long`: how long it says it is, if not as many rooms as it has. By that the wall shader tells windows in a wall, which are
    /// ROOMS long each, from a front of glass.
    #[allow(clippy::too_many_arguments)]
    fn sheet_of(&mut self, s: &Side, glass: &str, u: V2, z: V2, w: f64, pitch: f64, mid: f64, long: Option<f64>) {
        let f = |z: f64| if z < self.gh { z / self.gh } else { 1.0 + (z - self.gh) / self.fl };
        let (k, a, b) = (1.6 / pitch, f(z[0]) * ROOM, f(z[1]) * ROOM);
        // (a mullion of the glass falls behind a pier: `mid` is the middle of a window)
        let first = 0.8 + 1.6 * ((mid - u[0]) * k / 1.6).ceil();
        let x = |v: f64| (v - mid) * k + first;
        self.m.quad_uv(glass, s.at(u[0], w, z[0]), s.at(u[1], w, z[0]), s.at(u[1], w, z[1]), s.at(u[0], w, z[1]), [[x(u[0]), a], [x(u[1]), a], [x(u[1]), b], [x(u[0]), b]], [long.unwrap_or(1.6 * (x(u[1]) / 1.6).ceil()), self.top()]);
    }
    fn top(&self) -> f64 { ROOM * (self.n + 5) as f64 }
    pub fn grid(&mut self, s: &Side, g: &Grid) {
        let k = g.win;
        if g.cols.is_empty() || g.rows.is_empty() { self.quad(s, g.mat, g.u, g.z, g.w); return }
        let apron = if g.apron.is_empty() { g.mat } else { g.apron };
        if self.m.near() {
            let holes: Vec<Hole> = g.cols.iter().flat_map(|c| g.rows.iter().map(|r| hole(*c, r[0], r[1]))).collect();
            self.panel_with(s, g.mat, apron, g.u, g.z, g.w, &holes);
            for h in &holes { self.win(s, h, g.w, g.mat, k) }
            return;
        }
        // piers the whole height, spandrels the whole length, and the glass behind them all
        let mut x = g.u[0];
        for c in g.cols { self.quad(s, g.mat, [x, c[0]], g.z, g.w); x = c[1] }
        self.quad(s, g.mat, [x, g.u[1]], g.z, g.w);
        let across = [g.cols[0][0], g.cols[g.cols.len() - 1][1]];
        let mut y = g.z[0];
        for (i, r) in g.rows.iter().enumerate() { let own = i > 0 && apron != g.mat; self.quad(s, if own { apron } else { g.mat }, across, [y, r[0]], if own { g.w - 0.02 } else { g.w }); y = r[1] }
        self.quad(s, g.mat, across, [y, g.z[1]], g.w);
        let n = g.cols.len();
        let pitch = if n > 1 { (g.cols[n - 1][0] - g.cols[0][0]) / (n - 1) as f64 } else { 1.6 };
        let back = [(across[0] - 2.0 * k.deep).max(s.u0(g.w - k.deep)), (across[1] + 2.0 * k.deep).min(s.u1(g.w - k.deep))];
        // (glass that lies flush with its wall is a front of glass, near by too: greenglass)
        let long = (k.deep > 0.05).then_some(ROOMS * 1.6);
        self.sheet_of(s, k.glass, back, [g.rows[0][0] - k.deep * 1.3, g.rows[g.rows.len() - 1][1] + 0.1], g.w - k.deep, pitch, (g.cols[0][0] + g.cols[0][1]) / 2.0, long);
        // the ledge under each row, which the light catches: seen from above it is a good part of a window
        if self.m.l == 1 { let low = if k.sill.is_empty() { if k.jamb.is_empty() { g.mat } else { k.jamb } } else { k.sill }; for r in g.rows { self.strip(s, low, Some(across), g.w - k.deep, g.w, r[0], true) } }
        // what the frames cover, as one bar a row
        let (ww, wh) = (g.cols[0][1] - g.cols[0][0], g.rows[0][1] - g.rows[0][0]);
        let bar = self.frame_share(k, ww, wh) * wh;
        if bar > 0.04 { for r in g.rows { let c = r[0] + (r[1] - r[0]) * 0.5; self.quad(s, k.frame, across, [c - bar / 2.0, c + bar / 2.0], g.w - k.deep + 0.05) } }
        // from afar the stones round the windows are one band a floor
        if self.m.l == 2 {
            let (mat, area) = stones(k, ww, wh);
            let high = area / pitch;
            if high > 0.06 { for (i, r) in g.rows.iter().enumerate() { let up = g.rows.get(i + 1).map_or(g.z[1], |n| n[0]) - r[1]; self.quad(s, mat, across, [r[1], r[1] + high.min(up * 0.85)], g.w + 0.02) } }
        }
        if self.m.l == 1 { for c in g.cols { for r in g.rows { self.dress(s, &hole(*c, r[0], r[1]), g.w, k) } } }
    }
    /// how much of a window its frame covers
    fn frame_share(&self, k: &Win, w: f64, h: f64) -> f64 {
        let (v, r, thin) = bars(k.panes, w, h);
        let small = match thin { Some((a, b)) => 0.03 * ((a - 1) as f64 * h + (b - 1) as f64 * w), None => 0.0 };
        ((2.0 * (w + h) * k.bar + v.len() as f64 * h * k.bar + r.len() as f64 * w * k.bar + small) / (w * h)).min(0.6)
    }
    /// One window in its hole.
    pub fn win(&mut self, s: &Side, h: &Hole, w: f64, wall: &str, k: &Win) {
        self.id += 1;
        let back = w - k.deep;
        if !self.m.near() {
            // (larger than its hole, so nobody looks past its edges)
            let g = [(h.u[0] - 2.0 * k.deep).max(s.u0(back)), (h.u[1] + 2.0 * k.deep).min(s.u1(back))];
            self.pane(s, k.glass, g, [h.z[0] - k.deep * 1.3, h.z[1] + 0.1], back, 0.0);
            let bar = self.frame_share(k, h.w(), h.z[1] - h.z[0]) * (h.z[1] - h.z[0]);
            let c = (h.z[0] + h.z[1]) / 2.0;
            if bar > 0.04 { self.quad(s, k.frame, h.u, [c - bar / 2.0, c + bar / 2.0], back + 0.05) }
            if self.m.l == 1 { self.strip(s, if !k.sill.is_empty() { k.sill } else if !k.jamb.is_empty() { k.jamb } else { wall }, Some(h.u), back, w, h.z[0], true); self.dress(s, h, w, k) }
            return;
        }
        let jamb = if k.jamb.is_empty() { wall } else { k.jamb };
        // at a corner of the building the window goes round it
        let round = [h.u[0] < 0.01 && s.e[0] > 0.0, h.u[1] > s.l - 0.01 && s.e[1] > 0.0];
        let (a, b) = (if round[0] { s.u0(back) } else { h.u[0] }, if round[1] { s.u1(back) } else { h.u[1] });
        let q = |u: f64, o: f64, z: f64| s.at(u, o, z);
        let spring = h.z[1] - h.arch.min(h.w() / 2.0);
        // (the sides go on to the glass, which stands 5 cm behind the frame: seen along the wall there is no slit; round a
        // corner of the building the side of the corner post does that)
        let end = back - 0.05;
        let l = if round[0] { (k.frame, a + k.bar, back) } else { (jamb, a, w) };
        let r = if round[1] { (k.frame, b - k.bar, back) } else { (jamb, b, w) };
        self.m.quad(l.0, q(l.1, l.2, h.z[0]), q(l.1, end, h.z[0]), q(l.1, end, spring), q(l.1, l.2, spring));
        self.m.quad(r.0, q(r.1, end, h.z[0]), q(r.1, r.2, h.z[0]), q(r.1, r.2, spring), q(r.1, end, spring));
        let low = if k.sill.is_empty() { jamb } else { k.sill };
        self.m.quad(low, q(h.u[0], w, h.z[0]), q(h.u[1], w, h.z[0]), q(b, end, h.z[0]), q(a, end, h.z[0]));
        if h.arch > 0.0 {
            let c = h.curve(12, 0.0);
            for p in c.windows(2) { self.m.quad(jamb, q(p[1][0], w, p[1][1]), q(p[0][0], w, p[0][1]), q(p[0][0], end, p[0][1]), q(p[1][0], end, p[1][1])) }
        } else { self.m.quad(jamb, q(a, end, h.z[1]), q(b, end, h.z[1]), q(h.u[1], w, h.z[1]), q(h.u[0], w, h.z[1])) }
        self.lights(s, &Hole { u: [a, b], ..*h }, back, k);
        if !k.sill.is_empty() {
            let past = if round[0] || round[1] { 0.0 } else { 0.08 };
            self.bx(s, k.sill, [h.u[0] - past, h.u[1] + past], [w, w + 0.07], [h.z[0] - 0.13, h.z[0]], if h.z[0] > 9.0 { "bk" } else { "k" });
        }
        self.over(s, h, w, k);
    }
    /// What is round a window as the middle level shows it: flat, a sill as high as it looks with the light on it.
    fn dress(&mut self, s: &Side, h: &Hole, w: f64, k: &Win) {
        if !k.sill.is_empty() { self.quad(s, k.sill, [h.u[0] - 0.08, h.u[1] + 0.08], [h.z[0] - 0.16, h.z[0]], w + 0.02) }
        self.over(s, h, w, k);
    }
    /// The frame and the glass of a window: one sheet of glass with the bars in front of it.
    fn lights(&mut self, s: &Side, h: &Hole, w: f64, k: &Win) {
        let ([a, b], [z0, z1], t) = (h.u, h.z, k.bar);
        // (where no frame is drawn the glass takes its place: further back one would look down past the sill)
        self.arched(s, k.glass, h, if self.lean < 2 || t > 0.09 { w - 0.05 } else { w });
        let f = w;
        if self.lean < 2 || t > 0.09 {
            let top = if h.arch > 0.0 { z1 - h.arch.min(h.w() / 2.0) } else { z1 };
            self.quad(s, k.frame, [a, a + t], [z0, top], f);
            self.quad(s, k.frame, [b - t, b], [z0, top], f);
            self.quad(s, k.frame, [a + t, b - t], [z0, z0 + t], f);
            if h.arch > 0.0 {
                let (o, i) = (h.curve(12, 0.0), h.curve(12, -t));
                for j in 0..12 { self.m.quad(k.frame, s.at(i[j][0], f, i[j][1]), s.at(i[j + 1][0], f, i[j + 1][1]), s.at(o[j + 1][0], f, o[j + 1][1]), s.at(o[j][0], f, o[j][1])) }
            } else { self.quad(s, k.frame, [a + t, b - t], [z1 - t, z1], f) }
        }
        let (v, r, thin) = bars(k.panes, b - a, z1 - z0);
        let tall = |u: f64| if h.arch > 0.0 { let c = h.curve(12, 0.0); let i = c.iter().position(|p| p[0] >= u).unwrap_or(12).max(1); let (p, q) = (c[i - 1], c[i]); p[1] + (q[1] - p[1]) * ((u - p[0]) / (q[0] - p[0]).max(1e-6)).clamp(0.0, 1.0) } else { z1 };
        for x in &v { let u = a + x * (b - a); let y = tall(u - t / 2.0).min(tall(u + t / 2.0)); self.quad(s, k.frame, [u - t / 2.0, u + t / 2.0], [z0, y], f + 0.004) }
        for y in &r { let z = z0 + y * (z1 - z0); self.quad(s, k.frame, [a + t * 0.5, b - t * 0.5], [z - t / 2.0, z + t / 2.0], f + 0.008) }
        if let Some((nu, nz)) = thin {
            if self.lean < 2 && h.arch <= 0.0 { let was = std::mem::replace(&mut self.m.fine, true);
                for i in 1..nu { let u = a + (b - a) * i as f64 / nu as f64; if v.iter().all(|x| (a + x * (b - a) - u).abs() > 0.05) { self.quad(s, k.frame, [u - 0.016, u + 0.016], [z0, z1], f - 0.02) } }
                for j in 1..nz { let z = z0 + (z1 - z0) * j as f64 / nz as f64; if r.iter().all(|y| (z0 + y * (z1 - z0) - z).abs() > 0.05) { self.quad(s, k.frame, [a, b], [z - 0.016, z + 0.016], f - 0.02) } }
                self.m.fine = was;
            }
        }
    }
    /// glass that fills a hole, arch and all
    fn arched(&mut self, s: &Side, glass: &str, h: &Hole, w: f64) {
        // (a little larger than its hole: it stands behind the frame, and nobody looks past its edge; round a corner of the
        // building it meets the glass of the next wall)
        let past = 0.06;
        let near = |u: f64, at: f64, frame: f64| (u - at).abs() < 1e-6 || (u - frame).abs() < 1e-6;
        let turn = [s.e[0] > 0.0 && near(h.u[0], s.u0(w), s.u0(w + 0.05)), s.e[1] > 0.0 && near(h.u[1], s.u1(w), s.u1(w + 0.05))];
        let u = [if turn[0] { s.u0(w) + past } else { h.u[0] }, if turn[1] { s.u1(w) - past } else { h.u[1] }];
        if h.arch <= 0.0 { self.pane(s, glass, u, h.z, w, past); return }
        let c = h.curve(12, past);
        let mut p: Vec<V2> = vec![[h.u[0] - past, h.z[0] - past], [h.u[1] + past, h.z[0] - past]];
        p.extend(c.iter().rev());
        let (o, r) = self.room(h.z[0]);
        let uv: Vec<V2> = p.iter().map(|q| [o + 0.08 + 1.44 * (q[0] - h.u[0]) / h.w(), r + 0.80 + 2.66 * (q[1] - h.z[0]) / (h.z[1] - h.z[0])]).collect();
        let q: Vec<V3> = p.iter().map(|q| s.at(q[0], w, q[1])).collect();
        let top = self.top();
        self.m.poly_uv(glass, &q, &uv, [ROOMS * 1.6, top]);
    }
    /// where on the game's glass this window's own room is: across, and up
    fn room(&self, z: f64) -> (f64, f64) { ((self.id * 7 % ROOMS as usize) as f64 * 1.6, ((z - self.gh) / self.fl + 1.0).floor().max(0.0) * ROOM) }
    /// a sheet of glass that is one window of the building; `past`: how much wider and higher than `u`, `z`
    pub fn pane(&mut self, s: &Side, glass: &str, u: V2, z: V2, w: f64, past: f64) {
        let (o, r) = self.room(z[0]);
        let (a, b, c, d) = (u[0] - past, u[1] + past, z[0] - past, z[1] + past);
        let top = self.top();
        self.m.quad_uv(glass, s.at(a, w, c), s.at(b, w, c), s.at(b, w, d), s.at(a, w, d), [[o + 0.08, r + 0.8], [o + 1.52, r + 0.8], [o + 1.52, r + 3.46], [o + 0.08, r + 3.46]], [ROOMS * 1.6, top]);
    }
    fn over(&mut self, s: &Side, h: &Hole, w: f64, k: &Win) {
        let near = self.m.near();
        if !k.trim.is_empty() && (near || k.trim_w > 0.15) {
            let (t, o, top) = (k.trim_w, w + 0.03, if h.arch > 0.0 { h.z[1] - h.arch.min(h.w() / 2.0) } else { h.z[1] });
            for u in [[h.u[0] - t, h.u[0]], [h.u[1], h.u[1] + t]] { self.quad(s, k.trim, u, [h.z[0], top], o) }
            if h.arch <= 0.0 { self.quad(s, k.trim, [h.u[0] - t, h.u[1] + t], [h.z[1], h.z[1] + t], o) }
            if k.sill.is_empty() { self.quad(s, k.trim, [h.u[0] - t, h.u[1] + t], [h.z[0] - t, h.z[0]], o) }
        }
        let ([a, b], z, c) = (h.u, h.z[1], h.mid());
        let flat = |m: &mut Kit, mat: &str, p: &[V2], o: f64| { let q: Vec<V3> = p.iter().map(|q| s.at(q[0], o, q[1])).collect(); m.m.poly(mat, &q) };
        match k.over {
            Over::None => {}
            Over::Lintel(mat, t) | Over::Key(mat, t) => {
                if near && self.lean < 2 { self.bx(s, mat, [a - 0.12, b + 0.12], [w, w + 0.05], [z, z + t], if z > 9.0 { "kb" } else { "k" }) } else if near || t > 0.17 { self.quad(s, mat, [a - 0.12, b + 0.12], [z, z + t], w + 0.03) }
                if near && matches!(k.over, Over::Key(..)) { self.bx(s, mat, [c - 0.12, c + 0.12], [w, w + 0.10], [z - 0.03, z + t + 0.07], "kb") }
            }
            Over::Splay(mat, t) => {
                flat(self, mat, &[[a, z], [b, z], [b + t * 0.55, z + t], [a - t * 0.55, z + t]], w + 0.025);
                if near { self.bx(s, mat, [c - 0.11, c + 0.11], [w, w + 0.09], [z - 0.02, z + t + 0.06], "kb") }
            }
            Over::Hood(mat) => {
                if near { for u in [a - 0.06, b + 0.06] { self.bx(s, mat, [u - 0.08, u + 0.08], [w, w + 0.16], [z - 0.02, z + 0.26], "kt") } }
                self.quad(s, mat, [a - 0.14, b + 0.14], [z, z + 0.24], w + 0.03);
                self.bx(s, mat, [a - 0.22, b + 0.22], [w, w + 0.26], [z + 0.24, z + 0.24 + self.m.pick(0.14, 0.2, 0.2)], "k");
            }
            Over::Ring(mat, t) => {
                if h.arch <= 0.0 { return }
                let n = self.m.pick(12, 6, 4);
                let (i, o) = (h.curve(n, 0.0), h.curve(n, t));
                for j in 0..n { flat(self, mat, &[i[j], i[j + 1], o[j + 1], o[j]], w + 0.03) }
                if near { self.bx(s, mat, [c - 0.13, c + 0.13], [w, w + 0.10], [z - 0.05, z + t + 0.08], "kb") }
            }
        }
    }

    // -------------------------------------------------------------------------------------------------- the street
    /// A shopfront in a hole that starts at the pavement: a foot, large sheets of glass with lights over them, a door, a board
    /// for the tenant's name and an awning. `door`: where in it the door is (0 to 1), or none.
    pub fn shop(&mut self, s: &Side, h: &Hole, w: f64, wall: &str, k: &Shop, door: Option<f64>) {
        let ([a, b], [z0, z1], back) = (h.u, h.z, w - k.deep);
        self.id += 1;
        let board = if k.board.is_empty() { 0.0 } else { cl((z1 - z0) * 0.15, 0.45, 0.70) };
        let head = z1 - board;
        let foot = z0 + 0.50;
        let bar = head - 0.72;
        let q = |u: f64, o: f64, z: f64| s.at(u, o, z);
        if self.m.mid() {
            self.m.quad(wall, q(a, w, z0), q(a, back, z0), q(a, back, z1), q(a, w, z1));
            self.m.quad(wall, q(b, back, z0), q(b, w, z0), q(b, w, z1), q(b, back, z1));
            self.m.quad(wall, q(a, back, z1), q(b, back, z1), q(b, w, z1), q(a, w, z1));
        }
        let past = if self.m.mid() { 0.12 } else { 1.5 * k.deep };
        // (from afar it reaches under the pavement, since one looks down on it, but never through the next wall)
        let far = back - 0.03;
        self.pane(s, k.glass, [(a - past).max(s.u0(far)), (b + past).min(s.u1(far))], [z0 - past, head + past], far, 0.0);
        if !self.m.mid() { if board > 0.0 { self.quad(s, k.board, [a, b], [head, z1], w - 0.02) } }
        else {
            self.bx(s, k.foot, [a, b], [back, back + 0.10], [z0, foot], "kb");
            if board > 0.0 {
                let o = (w - 0.06).max(back + 0.08);
                self.bx(s, k.board, [a, b], [back, o], [head, z1], if self.m.near() { "klr" } else { "klrb" });
                let (bw, bh) = ((b - a - 0.5).min(5.2), board - 0.1);
                if bw >= 1.6 { let c = q((a + b) / 2.0, o + 0.012, (head + z1) / 2.0); self.info.boards.push(Board { x: c[0], y: c[1], z: c[2], face: s.face(), w: bw, h: bh }) }
            }
        }
        let n = ((b - a) / k.pane).round().max(1.0) as usize;
        let t = 0.07;
        let edge = |i: usize| a + (b - a) * i as f64 / n as f64;
        let way = door.map(|d| { let c = cl(a + d * (b - a), a + 0.62, b - 0.62); [c - 0.55, c + 0.55] });
        if self.m.mid() {
            let f = back + 0.02;
            if self.m.near() { for i in 0..=n { let u = cl(edge(i), a + t / 2.0, b - t / 2.0); if way.is_none_or(|d| u < d[0] - 0.05 || u > d[1] + 0.05) { self.bx(s, k.frame, [u - t / 2.0, u + t / 2.0], [back, f + 0.04], [foot, head], "kbt") } } }
            self.quad(s, k.frame, [a, b], [bar - self.m.pick(0.05, 0.11, 0.1), bar + self.m.pick(0.05, 0.11, 0.1)], f + 0.03);
            self.quad(s, k.frame, [a, b], [head - 0.06, head], f + 0.02);
        }
        if let Some(d) = way { self.door(s, d, z0, bar - 0.05, back + 0.11, k.frame, k.glass, 1) }
        if !k.awning.is_empty() { self.awning(s, [a + 0.08, b - 0.08], w, (z1 - board - 0.04).min(bar + 0.35), 1.15, 0.62, k.awning) }
    }
    /// A door of `n` leaves whose face is `w` out, with its threshold noted for the game.
    #[allow(clippy::too_many_arguments)]
    pub fn door(&mut self, s: &Side, u: V2, z0: f64, z1: f64, w: f64, frame: &str, glass: &str, n: usize) {
        let c = s.p((u[0] + u[1]) / 2.0, 0.0);
        if s.street() { self.info.doors.push(c) }
        if !self.m.mid() { return }
        self.id += 1;
        self.bx(s, frame, u, [w - 0.12, w], [z0, z1], "kb");
        let one = (u[1] - u[0]) / n as f64;
        for i in 0..n {
            let (a, b) = (u[0] + one * i as f64 + 0.13, u[0] + one * (i + 1) as f64 - 0.13);
            self.pane(s, glass, [a, b], [z0 + 0.34, z1 - 0.14], w + 0.006, 0.0);
            if self.m.near() { let h = if i % 2 == 0 { b - 0.02 } else { a + 0.02 }; self.bx(s, "Brass", [h - 0.02, h + 0.02], [w, w + 0.07], [z0 + 0.95, z0 + 1.35], "k") }
        }
    }
    /// A sloping awning that hangs from `z`, reaches `out` and drops `down`.
    #[allow(clippy::too_many_arguments)]
    pub fn awning(&mut self, s: &Side, u: V2, w: f64, z: f64, out: f64, down: f64, mat: &str) {
        let (o, y) = (w + out, z - down);
        let q = |u: f64, o: f64, z: f64| s.at(u, o, z);
        self.m.quad(mat, q(u[0], o, y), q(u[1], o, y), q(u[1], w, z), q(u[0], w, z));
        if !self.m.mid() { return }
        self.quad(s, mat, u, [y - 0.24, y], o);
        self.m.poly(mat, &[q(u[0], w, y - 0.02), q(u[0], o, y - 0.24), q(u[0], o, y), q(u[0], w, z)]);
        self.m.poly(mat, &[q(u[1], o, y - 0.24), q(u[1], w, y - 0.02), q(u[1], w, z), q(u[1], o, y)]);
        // (its underside, for somebody in the street)
        if self.m.near() { self.m.quad(mat, q(u[0], w, z - 0.02), q(u[1], w, z - 0.02), q(u[1], o, y - 0.02), q(u[0], o, y - 0.02)); self.m.quad(mat, q(u[1], o - 0.01, y - 0.24), q(u[0], o - 0.01, y - 0.24), q(u[0], o - 0.01, y), q(u[1], o - 0.01, y)) }
    }
    /// The canopy of an apartment house: a cloth roof on two poles from the door to the kerb. Stands at most 1.6 m out.
    pub fn canopy(&mut self, s: &Side, u: V2, w: f64, z: f64, out: f64, mat: &str) {
        let o = w + out;
        self.bx(s, mat, u, [w, o], [z, z + 0.42], "k");
        if self.m.near() { for x in [u[0] + 0.09, u[1] - 0.09] { self.bx(s, "Brass", [x - 0.035, x + 0.035], [o - 0.13, o - 0.06], [0.0, z], "tb") } }
    }
    /// A flat metal marquee on rods, lit from below.
    #[allow(clippy::too_many_arguments)]
    pub fn marquee(&mut self, s: &Side, u: V2, w: f64, z: f64, out: f64, h: f64, mat: &str) {
        let o = w + out;
        self.bx(s, mat, u, [w, o], [z, z + h], "k");
        if !self.m.near() { return }
        self.strip(s, "Glow", Some([u[0] + 0.25, u[1] - 0.25]), w + 0.2, o - 0.2, z - 0.006, false);
        for x in [u[0] + 0.35, u[1] - 0.35] {
            let (p, q) = (s.at(x, o - 0.25, z + h), s.at(x, w, z + h + 1.25));
            let d = sub(q, p); let len = dot(d, d).sqrt();
            let az = norm(d); let ax = [s.d[0], s.d[1], 0.0];
            self.m.obox(mat, p, ax, cross(az, ax), az, 0.04, 0.04, len, "tb");
        }
    }
    /// A pair of lamps beside a door.
    pub fn lamps(&mut self, s: &Side, at: &[f64], w: f64, z: f64) {
        for u in at { self.bx(s, "Iron", [u - 0.12, u + 0.12], [w, w + 0.22], [z + 0.42, z + 0.50], "k"); self.bx(s, "Glow", [u - 0.09, u + 0.09], [w + 0.04, w + 0.20], [z, z + 0.42], "kt") }
    }

    // -------------------------------------------------------------------------------------------------- what hangs on a wall
    /// Stones up the ends of a wall, long and short in turn.
    pub fn quoins(&mut self, s: &Side, mat: &str, z: V2, long: f64, short: f64, ends: [bool; 2]) {
        if !self.m.mid() || s.l < 4.0 * long { return }
        let h = self.m.pick(0.55, 1.10, 1.0);
        for i in 0..((z[1] - z[0]) / h).floor() as i32 {
            let (w, y) = (if i % 2 == 0 { long } else { short }, z[0] + i as f64 * h);
            for (u, on) in [([0.0, w], ends[0]), ([s.l - w, s.l], ends[1])] {
                if !on { continue }
                // (with its sides: from round the corner one looks behind a flat one)
                if self.m.near() { self.bx(s, mat, u, [0.0, 0.035], [y + 0.02, y + h - 0.02], "kb") } else { self.quad(s, mat, u, [y + 0.02, y + h - 0.02], 0.035) }
            }
        }
    }
    /// The low rail in front of a French window.
    pub fn guard(&mut self, s: &Side, u: V2, w: f64, z: f64, mat: &str) {
        if !self.m.near() { return }
        let p = [s.at(u[0], w + 0.05, z), s.at(u[1], w + 0.05, z)];
        self.rail(&p, 1.0, mat);
    }
    /// Round a balcony or along a roof's edge: a rail on pickets. `path`: points along it, `h` high.
    pub fn rail(&mut self, path: &[V3], h: f64, mat: &str) {
        for p in path.windows(2) {
            let d = sub(p[1], p[0]);
            let len = dot(d, d).sqrt();
            if len < 0.05 { continue }
            let (ax, up) = (norm(d), [0.0, 0.0, 1.0]);
            let ay = cross(up, ax);
            let c = lerp(p[0], p[1], 0.5);
            if !self.m.near() {
                // (what the pickets cover, as one bar)
                if self.m.mid() { let (a, b) = (add(p[0], [0.0, 0.0, h * 0.70]), add(p[1], [0.0, 0.0, h * 0.70])); let t = [0.0, 0.0, h * 0.30]; self.m.quad(mat, a, b, add(b, t), add(a, t)); self.m.quad(mat, b, a, add(a, t), add(b, t)) }
                continue;
            }
            self.m.obox(mat, add(c, [0.0, 0.0, h - 0.05]), ax, ay, up, len, 0.06, 0.05, "blr");
            self.m.obox(mat, add(c, [0.0, 0.0, 0.10]), ax, ay, up, len, 0.04, 0.04, "bklr");
            let n = (len / [0.26, 0.40, 0.8][self.lean as usize]).round().max(1.0) as usize;
            for i in 0..=n { let q = lerp(p[0], p[1], i as f64 / n as f64); self.m.obox(mat, q, ax, ay, up, 0.035, 0.035, h - 0.05, "tbklr") }
        }
    }
    /// A balcony on the wall: its slab, and round it pickets ("rail"), glass, or a solid front ("solid").
    #[allow(clippy::too_many_arguments)]
    pub fn balcony(&mut self, s: &Side, u: V2, w: f64, z: f64, out: f64, slab: &str, kind: &str, mat: &str) {
        let o = w + out;
        self.bx(s, slab, u, [w, o], [z - 0.20, z], if z > 12.0 && self.lean > 0 { "kb" } else { "k" });
        if !self.m.mid() { if kind == "solid" { self.quad(s, mat, u, [z - 0.2, z + 1.0], o) } return }
        let e = 0.05;
        match kind {
            "solid" => { self.bx(s, mat, [u[0], u[1]], [o - 0.10, o], [z, z + 1.0], "b"); for x in [[u[0], u[0] + 0.1], [u[1] - 0.1, u[1]]] { self.bx(s, mat, x, [w, o - 0.10], [z, z + 1.0], "bkf") } }
            "glass" => {
                // (glass you see through is mostly the wall behind it: its edge is what shows)
                let (a, b) = ([u[0] + e, u[1] - e], [z + 0.95, z + 1.02]);
                self.bx(s, mat, a, [o - e - 0.05, o - e], b, "b");
                for x in [u[0] + e, u[1] - e] { self.bx(s, mat, [x - 0.025, x + 0.025], [w, o - e], b, "bk") }
                let n = ((u[1] - u[0]) / 1.4).round().max(1.0) as usize;
                for i in 0..=n { let x = a[0] + (a[1] - a[0]) * i as f64 / n as f64; self.bx(s, mat, [x - 0.02, x + 0.02], [o - e - 0.04, o - e], [z, z + 0.95], "bt") }
            }
            _ => { let p = [s.at(u[0] + e, w, z), s.at(u[0] + e, o - e, z), s.at(u[1] - e, o - e, z), s.at(u[1] - e, w, z)]; self.rail(&p, 1.02, mat) }
        }
    }
    /// A fire escape down a wall: a balcony at each of the levels `zs` (from the lowest up), a flight between two, and the
    /// ladder under the lowest.
    pub fn fire_escape(&mut self, s: &Side, u: V2, w: f64, zs: &[f64], mat: &str) {
        let out = 1.05;
        let o = w + out;
        for (i, z) in zs.iter().enumerate() {
            if self.m.l == 2 { self.strip(s, mat, Some(u), w, o, *z, true); self.quad(s, mat, u, [z - 0.07, z + 0.10], o); continue }
            self.bx(s, mat, u, [w + 0.04, o], [z - 0.07, *z], if self.m.near() { "k" } else { "kb" });
            let p = [s.at(u[0], w, *z), s.at(u[0], o, *z), s.at(u[1], o, *z), s.at(u[1], w, *z)];
            self.rail(&p, 0.92, mat);
            if !self.m.near() { continue }
            for x in [u[0] + 0.25, u[1] - 0.25] { let a = s.at(x, w, z - 0.75); let b = s.at(x, o - 0.1, z - 0.07); self.beam(a, b, 0.05, mat) }
            // the flight up to the next one, every other one the other way
            let Some(up) = zs.get(i + 1) else { continue };
            let (a, b) = if i % 2 == 0 { (u[0] + 0.55, u[1] - 0.55) } else { (u[1] - 0.55, u[0] + 0.55) };
            for side in [o - 0.62, o - 0.14] { self.beam(s.at(a, side, *z), s.at(b, side, *up), 0.07, mat) }
            let steps = ((up - z) / 0.30).round() as usize;
            for j in 1..steps { let t = j as f64 / steps as f64; let (x, y) = (a + (b - a) * t, z + (up - z) * t); self.bx(s, mat, [x - 0.11, x + 0.11], [o - 0.62, o - 0.14], [y - 0.02, y + 0.02], "bklr") }
        }
        if self.m.near() && !zs.is_empty() { for x in [u[0] + 0.35, u[0] + 0.72] { self.bx(s, mat, [x - 0.02, x + 0.02], [o - 0.08, o - 0.04], [(zs[0] - 2.7).max(0.4), zs[0] + 0.9], "tb") } }
    }
    /// A square bar from p to q.
    pub fn beam(&mut self, p: V3, q: V3, t: f64, mat: &str) {
        let d = sub(q, p);
        let len = dot(d, d).sqrt();
        if len < 1e-3 { return }
        let az = norm(d);
        let ax = if az[2].abs() > 0.99 { [1.0, 0.0, 0.0] } else { norm(cross([0.0, 0.0, 1.0], az)) };
        self.m.obox(mat, p, ax, cross(az, ax), az, t, t, len, "tb")
    }

    // -------------------------------------------------------------------------------------------------- whole street levels
    /// The street level under a front, from the pavement to `top`: shopfronts between piers on the streets, the entrance of
    /// the house in the middle of the main one, and a plain wall with a few windows behind. `w`: how far it stands out.
    pub fn street(&mut self, ss: &[Side], g: &Street, top: f64, w: f64) {
        for s in ss {
            let l = s.span(w);
            if !s.street() || g.bay <= 0.0 && !s.main() {
                // the back, or a side of a house without shops: windows in step with the house
                let cols = if s.street() { spread(s.l, g.end, g.back, g.win_wide) } else { spread(s.l, g.end.max(1.2), g.back * 1.5, g.win_wide) };
                self.grid(s, &Grid { mat: g.wall, u: l, z: [0.0, top], w, cols: &cols, rows: &[[g.sill, (top - g.head).max(g.sill + 1.0)]], win: g.win, ..GRID });
                continue;
            }
            if s.cut() { self.cut_front(s, g, top, w); continue }
            let n = if g.bay > 0.0 { round_even((s.l - 2.0 * g.end + g.pier) / g.bay).max(1.0) as usize } else { round_even((s.l - 2.0 * g.end) / g.back).max(1.0) as usize };
            let bay = (s.l - 2.0 * g.end + if g.bay > 0.0 { g.pier } else { 0.0 }) / n as f64;
            // the entrance takes the bay nearest the middle of the main front (a single bay: beside the shop)
            let mid = if s.main() && g.entry.wide > 0.0 { Some(n / 2) } else { None };
            let mut holes: Vec<(Hole, u8)> = vec![];
            for i in 0..n {
                let u = if g.bay > 0.0 { [g.end + bay * i as f64, g.end + bay * (i + 1) as f64 - g.pier] } else { let c = g.end + bay * (i as f64 + 0.5); let x = g.win_wide.min(bay - 0.4) / 2.0; [c - x, c + x] };
                let c = (u[0] + u[1]) / 2.0;
                let e = g.entry.wide.min(if g.bay > 0.0 { u[1] - u[0] } else { bay - 0.3 });
                if mid == Some(i) {
                    let rest = (u[1] - u[0] - e - 2.0 * g.pier.max(0.3)) / 2.0;
                    if n == 1 && g.bay > 0.0 && u[1] - u[0] - e - g.pier > 1.6 {
                        holes.push((hole([u[0], u[0] + e], 0.0, top - g.entry.head), 2));
                        holes.push((hole([u[0] + e + g.pier, u[1]], 0.0, top - g.head), 1));
                    } else {
                        if g.bay > 0.0 && rest > 0.9 { holes.push((hole([u[0], u[0] + rest], g.sill.min(0.9), top - g.head), 3)) }
                        holes.push((hole([c - e / 2.0, c + e / 2.0], 0.0, top - g.entry.head), 2));
                        if g.bay > 0.0 && rest > 0.9 { holes.push((hole([u[1] - rest, u[1]], g.sill.min(0.9), top - g.head), 3)) }
                    }
                } else if g.bay > 0.0 { holes.push((hole(u, 0.0, top - g.head), 1)) } else { holes.push((hole(u, g.sill, top - g.head), 3)) }
            }
            for h in &mut holes { if g.arch > 0.0 && h.1 != 2 { h.0.arch = (g.arch * h.0.w()).min(h.0.w() / 2.0) } }
            let only: Vec<Hole> = holes.iter().map(|h| h.0).collect();
            self.panel(s, g.wall, l, [0.0, top], w, &only);
            let mut k = 0;
            for (h, kind) in &holes {
                match kind {
                    1 => { k += 1; self.shop(s, h, w, g.wall, g.shop, Some(if h.w() < 2.6 { 0.5 } else if k % 2 == 0 { 0.2 } else { 0.8 })) }
                    2 => self.entrance(s, h, w, g.wall, &g.entry),
                    _ => self.win(s, h, w, g.wall, g.win),
                }
            }
        }
    }
    /// a cut corner: one shop or window that fills it, and its door
    fn cut_front(&mut self, s: &Side, g: &Street, top: f64, w: f64) {
        let e = (s.l * 0.14).clamp(0.25, 0.6);
        let h = Hole { u: [e, s.l - e], z: [if g.bay > 0.0 { 0.0 } else { g.sill }, top - g.head], arch: if g.arch > 0.0 { (g.arch * (s.l - 2.0 * e)).min(s.l / 2.0 - e) } else { 0.0 } };
        self.panel(s, g.wall, s.span(w), [0.0, top], w, &[h]);
        if g.bay > 0.0 { self.shop(s, &h, w, g.wall, g.shop, Some(0.5)) } else { self.win(s, &h, w, g.wall, g.win) }
    }
    /// The entrance of the house: a deep hole with double doors, lights over them, a stone frame round it and what shelters it.
    pub fn entrance(&mut self, s: &Side, h: &Hole, w: f64, wall: &str, e: &Entry) {
        let ([a, b], top) = (h.u, h.z[1]);
        let deep = 0.75;
        let back = w - deep;
        let door = (top - 0.85).clamp(2.3, 2.9).min(top - 0.1);
        let q = |u: f64, o: f64, z: f64| s.at(u, o, z);
        if self.m.mid() {
            self.m.quad(wall, q(a, w, 0.0), q(a, back, 0.0), q(a, back, top), q(a, w, top));
            self.m.quad(wall, q(b, back, 0.0), q(b, w, 0.0), q(b, w, top), q(b, back, top));
            self.m.quad(wall, q(a, back, top), q(b, back, top), q(b, w, top), q(a, w, top));
            self.quad(s, e.frame, [a, b], [door, door + 0.12], back + 0.02);
            if top - door > 0.3 { self.pane(s, e.glass, [a, b], [door + 0.12, top], back, 0.0) }
            if self.m.near() { for t in [0.0, 1.0] { let u = a + (b - a) * t; let u = u.clamp(a + 0.05, b - 0.05); self.quad(s, e.frame, [u - 0.05, u + 0.05], [door, top], back + 0.03) } }
        }
        if !self.m.mid() { self.pane(s, e.glass, [a - 0.3, b + 0.3], [-0.3, top + 0.3], w - 0.3, 0.0) }
        let dw = (b - a).min(2.2);
        let c = (a + b) / 2.0;
        if self.m.mid() { for u in [[a, c - dw / 2.0], [c + dw / 2.0, b]] { if u[1] - u[0] > 0.01 { self.pane(s, e.glass, u, [0.0, door + 0.06], back, 0.0); if self.m.near() { self.quad(s, e.frame, u, [0.0, 0.35], back + 0.02) } } } }
        self.door(s, [c - dw / 2.0, c + dw / 2.0], 0.0, door, back + 0.10, e.frame, e.glass, 2);
        if !e.stone.is_empty() {
            let t = 0.42;
            for u in [[a - t, a], [b, b + t]] { self.pier(s, e.stone, u, [w, w + 0.18], [0.0, top], false) }
            self.bx(s, e.stone, [a - t - 0.12, b + t + 0.12], [w, w + 0.26], [top, top + 0.42], "k");
            self.bx(s, e.stone, [a - t - 0.26, b + t + 0.26], [w, w + 0.42], [top + 0.42, top + 0.42 + self.m.pick(0.14, 0.22, 0.2)], "k");
        }
        match e.cover {
            Cover::None => {}
            Cover::Cloth(mat) => self.canopy(s, [c - 1.25, c + 1.25], w, 2.75, 1.6, mat),
            Cover::Metal(mat) => self.marquee(s, [a - 0.5, b + 0.5], w, (top - 0.55).min(3.4), 1.45, 0.34, mat),
        }
        if e.lamps { self.lamps(s, &[a - if e.stone.is_empty() { 0.35 } else { 0.75 }, b + if e.stone.is_empty() { 0.35 } else { 0.75 }], w, 2.1) }
    }

    // -------------------------------------------------------------------------------------------------- the top
    /// The roof of a tier at `z`: its deck, its parapet `h` high with a coping, and the free roof inside it for the game.
    /// `under`: another tier stands on it, so what is left is a terrace.
    #[allow(clippy::too_many_arguments)]
    pub fn roof(&mut self, ring: &[V2], z: f64, h: f64, wall: &str, cap: &str, deck: &str, under: bool) {
        let ss = sides(ring);
        let t = 0.34;
        let p: Vec<V3> = ring.iter().map(|q| at(*q, z)).collect();
        self.m.poly_uv(deck, &p, ring, [0.0; 2]);
        for s in &ss {
            self.quad(s, wall, s.span(0.0), [z, z + h], 0.0);
            if self.m.mid() || h > 0.3 { let (a, b) = (s.span(-t), [z, z + h]); self.m.quad(wall, s.at(a[1], -t, b[0]), s.at(a[0], -t, b[0]), s.at(a[0], -t, b[1]), s.at(a[1], -t, b[1])) }
            if self.m.mid() { for (w, up) in [(0.06, true), (-t - 0.05, false)] { let a = s.span(w); if up { self.quad(s, cap, a, [z + h - 0.02, z + h + 0.13], w) } else { self.m.quad(cap, s.at(a[1], w, z + h - 0.02), s.at(a[0], w, z + h - 0.02), s.at(a[0], w, z + h + 0.13), s.at(a[1], w, z + h + 0.13)) } } }
            self.strip(s, cap, None, -t - 0.05, 0.06, z + h + if self.m.mid() { 0.13 } else { 0.0 }, true);
        }
        if under { return }
        let i = t + 0.12;
        let mut r = ring.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |r, p| [r[0].min(p[0] + i), r[1].min(p[1] + i), r[2].max(p[0] - i), r[3].max(p[1] - i)]);
        // (a cut or rounded corner takes both sides that meet there in by as much as it needs)
        for s in &ss {
            let (a, b) = (if s.o[0] > 0.0 { 2 } else { 0 }, if s.o[1] > 0.0 { 3 } else { 1 });
            let past = (r[a] - s.a[0]) * s.o[0] + (r[b] - s.a[1]) * s.o[1] + i;
            if past > 1e-6 { let k = past / (s.o[0].abs() + s.o[1].abs()); r[a] -= k * s.o[0].signum() * (s.o[0].abs() > 1e-6) as u8 as f64; r[b] -= k * s.o[1].signum() * (s.o[1].abs() > 1e-6) as u8 as f64 }
        }
        if r[2] - r[0] > 2.0 && r[3] - r[1] > 2.0 { self.info.trays.push(Tray { x0: r[0], y0: r[1], x1: r[2], y1: r[3], z: z + 0.02 }) }
    }
    /// A water tank on its legs.
    pub fn tank(&mut self, x: f64, y: f64, z: f64, r: f64) {
        let (h, leg) = (r * 1.9, 1.9);
        let n = self.m.pick(16, 8, 6);
        if self.m.mid() { for (dx, dy) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] { let k = r * 0.62; self.m.bx("Iron", x + dx * k - 0.09, y + dy * k - 0.09, z, x + dx * k + 0.09, y + dy * k + 0.09, z + leg, "tb") } }
        else { self.m.bx("Iron", x - r * 0.6, y - r * 0.6, z, x + r * 0.6, y + r * 0.6, z + leg, "tb") }
        self.m.prism("Tank", &ngon(x, y, r, n, 0.5), z + leg, z + leg + h, None, Some("Iron"));
        if self.m.near() { for k in 0..4 { let y0 = z + leg + h * (0.08 + 0.27 * k as f64); self.m.prism("Iron", &ngon(x, y, r + 0.02, n, 0.5), y0, y0 + 0.05, None, None) } }
        let (rim, tip) = (ngon(x, y, r + 0.12, n, 0.5), [x, y, z + leg + h + r * 0.62]);
        for i in 0..n { let (a, b) = (rim[i], rim[(i + 1) % n]); self.m.poly("TankTop", &[at(a, z + leg + h), at(b, z + leg + h), tip]) }
    }
    /// The floor area of a tier: `floors` times its outline.
    pub fn area(&mut self, ring: &[V2], floors: i32) {
        let n = ring.len();
        let a: f64 = (0..n).map(|i| { let (p, q) = (ring[i], ring[(i + 1) % n]); p[0] * q[1] - p[1] * q[0] }).sum::<f64>() / 2.0;
        self.info.area += a.abs() * floors as f64;
    }
}
/// A floor of the game's glass (facades.gd harbor), and how many rooms wide a wall of it is taken to be.
const ROOM: f64 = 3.55;
const ROOMS: f64 = 98.0;
/// The stone round a window `w` by `h`: its paint, and how much of it one sees.
fn stones<'a>(k: &Win<'a>, w: f64, h: f64) -> (&'a str, f64) {
    let over = match k.over { Over::None => ("", 0.0), Over::Lintel(m, t) | Over::Key(m, t) | Over::Ring(m, t) => (m, (w + 0.24) * t), Over::Splay(m, t) => (m, (w + t * 0.5) * t), Over::Hood(m) => (m, (w + 0.44) * 0.5) };
    let trim = if k.trim.is_empty() { 0.0 } else { (2.0 * h + w + 2.0 * k.trim_w) * k.trim_w };
    let sill = if k.sill.is_empty() { 0.0 } else { (w + 0.16) * 0.2 };
    (if trim > 0.0 { k.trim } else if over.1 > 0.0 { over.0 } else { k.sill }, over.1 + trim + sill)
}
/// The bars of a window: uprights and rails (0 to 1 across and up), and its small panes across and up.
fn bars(p: Panes, w: f64, h: f64) -> (Vec<f64>, Vec<f64>, Option<(u8, u8)>) {
    let even = |n: u8| (1..n).map(|i| i as f64 / n as f64).collect::<Vec<_>>();
    match p {
        Panes::One => (vec![], vec![], None),
        Panes::Sash(a, b) => (vec![], vec![0.5], (a > 1 || b > 1).then_some((a, 2 * b))),
        Panes::Leaves(n) => (even(n), vec![], None),
        // (the frame of the part that opens is the stronger one)
        Panes::Steel(a, b) => (if a > 2 { vec![(a / 3).max(1) as f64 / a as f64, 1.0 - (a / 3).max(1) as f64 / a as f64] } else { vec![] }, if b > 2 { vec![1.0 - 1.0 / b as f64] } else { vec![] }, Some((a, b))),
        Panes::Chicago => { let n = cl(0.75 / w, 0.18, 0.30); (vec![n, 1.0 - n], vec![], None) }
        Panes::Tee(n) => (even(n), vec![1.0 - cl(0.55 / h, 0.18, 0.34)], None),
        Panes::Part(x) => (vec![x], vec![], None),
    }
}

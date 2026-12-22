//! COURTYARD FLATS, after the Astral Apartments (Brooklyn, 1886), London Terrace (New York, 1930) and the courtyard flats
//! of Chicago (1910 to 1930): a brick house that opens to the street, with bay windows stacked from the ground up, a stone
//! base, quoins, a top floor of round arches under a corbelled cornice, and a parapet with gables, urns and chimneys.
//! Everything stands on one grid of bays about 2.6 m wide. SHAPE 1 is a U round a planted court under two tiled wings,
//! 2 a full block with a round or eight sided corner tower, 3 a block whose upper floors step back in terraces.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.35;
const GH: f64 = 4.3; // the stone base
const REC: f64 = 0.26; // how deep the windows sit
const PAR: f64 = 0.95; // the parapet
const BAY: f64 = 2.6;
const OUT: f64 = 0.9; // how far a bay window stands out
const PV: f64 = 0.1; // the paving
const ATTIC: f64 = 1.5; // the walls of shape 2's attic
const LEAN: f64 = 1.15; // how far the tiled slopes of shape 3 lean back
/// along, outward: south, east, north, west
const DIRS: [([i32; 2], [i32; 2]); 4] = [([1, 0], [0, -1]), ([0, 1], [1, 0]), ([-1, 0], [0, 1]), ([0, -1], [-1, 0])];
type Box4 = [f64; 4]; // x0, y0, x1, y1
/// outlines of the tiled hats: a steep spire that flares at its eaves, and a round dome
const SPIRE: [V2; 6] = [[1.0, 0.0], [0.8, 0.1], [0.58, 0.34], [0.38, 0.58], [0.18, 0.8], [0.0, 1.0]];
const DOME: [V2; 6] = [[1.0, 0.0], [0.97, 0.24], [0.86, 0.5], [0.66, 0.73], [0.38, 0.9], [0.0, 1.0]];

/// Chance for one piece, seeded by where it stands: a piece that one level of detail leaves out never moves another.
struct Dice(u64);
impl Dice {
    fn at(p: V3) -> Dice { let mut d = Dice(p.iter().fold(4, |h, v| (h ^ ((v * 50.0).round() as i64 as u64)).wrapping_mul(0x0000_0100_0000_01b3).rotate_left(23))); d.f(); d }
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
fn rnd(x: f64) -> usize { round_even(x).max(0.0) as usize }
/// the floor line of storey f (0 is the ground)
fn zf(f: i32) -> f64 { if f <= 0 { 0.0 } else { GH + FL * (f - 1) as f64 } }

/// A wall in its own measures: u along it, o out of it, z up.
#[derive(Clone, Copy)]
struct Wall { a: V2, d: V2, o: V2 }
impl Wall {
    fn new(a: V2, d: V2) -> Wall { Wall { a, d, o: [d[1], -d[0]] } }
    fn to(a: V2, b: V2) -> (Wall, f64) { let l = (b[0] - a[0]).hypot(b[1] - a[1]); (Wall::new(a, [(b[0] - a[0]) / l, (b[1] - a[1]) / l]), l) }
    fn at(&self, u: f64, o: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * o, self.a[1] + self.d[1] * u + self.o[1] * o, z] }
    fn p(&self, u: f64, o: f64) -> V2 { let q = self.at(u, o, 0.0); [q[0], q[1]] }
}
/// A straight stretch of wall between two heights (in floors). Ends: 1 outer corner, -1 inner corner, 2 the corner tower.
struct Line { di: usize, f0: i32, f1: i32, run: Vec<(i32, i32)>, us: Vec<f64>, e0: i32, e1: i32, w: Wall }
/// What stands in a stretch of wall: one window, a pair, a small one, nothing, a bay window, a gabled wing's whole end,
/// a window with an iron balcony, one with a fire escape, a deep arch onto a terrace.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind { One, Pair, Small, None, Bay, End, Iron, Escape, Loggia }
#[derive(Clone, Copy)]
struct Ft { a: f64, b: f64, k: Kind, door: bool }
#[derive(Clone, Copy, PartialEq)]
enum Pane { Sash, Arch, Door, Leaf }
#[derive(Clone, Copy)]
struct Hole { a: f64, b: f64, s: f64, t: f64, k: Pane }
/// How a wall ends at its top.
#[derive(Clone, Copy, PartialEq)]
enum Top { On, Para, Eave, Slope, Terrace }

struct B<'a> {
    m: &'a mut Mesh, info: Info, ways: Vec<(u8, V2)>,
    w: f64, d: f64, n: i32, sh: u8, gr: u8, xs: Vec<f64>, ys: Vec<f64>, nx: i32, ny: i32, h: Vec<i32>,
    /// S1: the wings (columns from, to) and how many rows deep the front court is; one: a single wing beside it
    wings: Vec<(i32, i32)>, jc: i32, jr: i32, one: bool,
    /// S2: the corner tower: its middle, half its width, its number of sides, how far the walls run on to meet it
    tower: Option<(V2, f64, usize, f64)>,
    /// S3: the top storey under its tiled slopes (columns to, rows from)
    crown: (i32, i32),
    fy: f64, east: bool,
    /// the walls on the streets and what stands in them
    fronts: Vec<(usize, Wall, Vec<Ft>)>,
    /// 0 for a middling house, 1 for a big one, 2 for a very big one: the more windows, the plainer those off the streets
    big: u8,
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut b = B::plan(m, lot);
    for s in ["Green", "Green2", "Bloom"] { b.m.soft.push(s.into()) }
    let lines = b.lines();
    for l in &lines { b.wall(l) }
    b.roofs();
    if b.tower.is_some() { b.corner() }
    b.street();
    b.ways.sort_by_key(|w| w.0);
    b.info.doors = b.ways.iter().map(|w| w.1).collect();
    b.info.pave = PV;
    b.info
}

impl<'a> B<'a> {
    // ---------------------------------------------------------------- the massing: floors per bay
    fn plan(m: &'a mut Mesh, lot: Lot) -> B<'a> {
        let (w, d, n, sh, gr) = (lot.w, lot.d, (lot.floors as i32).max(2), lot.shape, lot.ground);
        let one = sh == 1 && w < 11.5;
        let east = !one && w >= 10.0 || sh == 2; // room for bay windows on the east side
        let fy = match gr { 1 => cl(d * 0.1, 1.45, 2.4), 2 => 0.98, _ => cl(d * 0.115, 2.0, 2.7) };
        let (x0, y0, x1, y1) = (-w / 2.0 + 0.4, -d / 2.0 + fy, w / 2.0 - if east { 0.98 } else { 0.4 }, d / 2.0 - 0.4);
        let (lx, ly) = (x1 - x0, y1 - y0);
        let lay = |a: f64, parts: &[f64]| -> (Vec<f64>, Vec<i32>) {
            let (mut v, mut k) = (vec![a], vec![0]);
            for p in parts { let c = rnd(p / BAY).max(1); let s = v[v.len() - 1]; for i in 1..=c { v.push(s + p * i as f64 / c as f64) } k.push(v.len() as i32 - 1) }
            (v, k)
        };
        let mut b = B { m, info: Info::default(), ways: vec![], w, d, n, sh, gr, xs: vec![], ys: vec![], nx: 0, ny: 0, h: vec![], wings: vec![], jc: 0, jr: 0, one, tower: None, crown: (0, 0), fy, east, fronts: vec![], big: 0 };
        let mut t = Dice::at([w, d, n as f64 + 0.1 * sh as f64]);
        match sh {
            1 => {
                // a court has the door's bay in its middle and as many bays to both sides
                let court = |g: f64| -> Vec<f64> { if g < 3.5 { return vec![g] } let m = cl(g * 0.42, 1.8, 2.6); let s = (g - m) / 2.0; vec![s, m, s] };
                let (xs, wings) = if one { let (v, k) = lay(x0, &[lx * 0.56, lx * 0.44]); (v, vec![(k[0], k[1])]) } else {
                    let c = if w > 34.0 { 3 } else { 2 };
                    let ww = if c == 2 { cl(lx * 0.31, 3.4, 10.0) } else { cl(lx * 0.21, 6.5, 10.0) };
                    let gap = (lx - ww * c as f64) / (c - 1) as f64;
                    let g = court(gap);
                    let mut p = vec![ww];
                    for _ in 1..c { p.extend(&g); p.push(ww) }
                    let (v, k) = lay(x0, &p);
                    let q = g.len() + 1;
                    (v, (0..c).map(|i| (k[q * i], k[q * i + 1])).collect())
                };
                // the house across the back; a very deep lot has a second court behind it
                let (ys, jc, jr) = if ly > 33.0 { let (v, k) = lay(y0, &[ly * 0.42, ly * 0.28, ly * 0.30]); (v, k[1], k[2]) } else {
                    let back = cl(ly * 0.45, 3.6, 13.0);
                    let (v, k) = lay(y0, &[ly - back, back]);
                    (v, k[1], k[2])
                };
                b.xs = xs; b.ys = ys; b.wings = wings; b.jc = jc; b.jr = jr;
            }
            2 => {
                let tw = cl(0.31 * lx.min(ly), 2.7, 6.6);
                b.xs = lay(x0, &[lx - tw, tw]).0;
                b.ys = lay(y0, &[tw, ly - tw]).0;
                // (the corner is one bay, whatever its size)
                let one = |v: &mut Vec<f64>, a: f64, b: f64| v.retain(|q| *q <= a + 0.01 || *q >= b - 0.01);
                one(&mut b.xs, x1 - tw, x1);
                one(&mut b.ys, y0, y0 + tw);
                let a = (tw + 0.75) / 2.0;
                let k = if t.f() < 0.5 && tw < 5.5 { 8 } else { 12 };
                let c = [x1 + 0.75 - a, y0 - 0.75 + a];
                // where the ring crosses the line of the south wall
                let r = a / (PI / k as f64).cos();
                let p: Vec<V2> = (0..k).map(|i| { let q = 2.0 * PI * (i as f64 + 0.5) / k as f64; [c[0] + r * q.cos(), c[1] + r * q.sin()] }).collect();
                let e = (0..k).filter_map(|i| { let (s, q) = (p[i], p[(i + 1) % k]); if (s[1] - y0) * (q[1] - y0) <= 0.0 && (s[1] - q[1]).abs() > 1e-6 { Some(s[0] + (q[0] - s[0]) * (y0 - s[1]) / (q[1] - s[1])) } else { None } }).fold(f64::MAX, f64::min);
                b.tower = Some((c, a, k, e - (x1 - tw)));
            }
            _ => {
                b.xs = lay(x0, &[lx]).0;
                b.ys = lay(y0, &[ly]).0;
                if b.xs.len() < 3 { b.xs = vec![x0, (x0 + x1) / 2.0, x1] }
                if b.ys.len() < 3 { b.ys = vec![y0, (y0 + y1) / 2.0, y1] }
            }
        }
        b.nx = b.xs.len() as i32 - 1;
        b.ny = b.ys.len() as i32 - 1;
        b.mass(&mut t);
        b
    }
    fn hh(&self, i: i32, j: i32) -> i32 { if i >= 0 && i < self.nx && j >= 0 && j < self.ny { self.h[(i * self.ny + j) as usize] } else { 0 } }
    fn set(&mut self, i0: i32, i1: i32, j0: i32, j1: i32, f: i32) { for i in i0.max(0)..i1.min(self.nx) { for j in j0.max(0)..j1.min(self.ny) { self.h[(i * self.ny + j) as usize] = f } } }
    fn mass(&mut self, t: &mut Dice) {
        let (nx, ny, n) = (self.nx, self.ny, self.n);
        self.h = vec![n; (nx * ny) as usize];
        if self.sh == 1 {
            let (jc, jr) = (self.jc, self.jr);
            self.set(0, nx, 0, jc, 0);
            self.set(0, nx, jr, ny, 0);
            for (a, b) in self.wings.clone() { self.set(a, b, 0, jc, n - 1); self.set(a, b, jr, ny, n - 1) }
        } else if self.sh == 2 {
            // a big block has a light court in its back
            let (lx, ly) = (self.xs[nx as usize] - self.xs[0], self.ys[ny as usize] - self.ys[0]);
            if lx > 19.0 && ly > 24.0 {
                let (c, dp) = (rnd(lx * 0.32 / BAY).max(2) as i32, rnd(ly * 0.36 / BAY) as i32);
                let i0 = (nx - 1 - c) / 2;
                self.set(i0, i0 + c, ny - dp, ny, 0);
                self.jr = ny - dp;
            }
        } else {
            let k = if n >= 7 { 3 } else if n >= 4 { 2 } else { 1 };
            let (mut a, mut b) = (nx, 0);
            let (la, lb) = (if nx < 5 { nx } else { (nx / 2 + 1).max(3) }, (ny / 2).max(1).min(ny - 2).max(1).min(ny - 1));
            self.set(0, nx, 0, ny, n - k);
            for q in 0..k {
                // the first step goes back on both streets, the later ones as chance has it, as long as there is room
                let (mut da, mut db) = if q == 0 { (1, 1) } else { t.of(&[(1, 1), (1, 1), (0, 1), (1, 2), (2, 1), (1, 0)]) };
                if nx > 11 { da += (q != 1) as i32 }
                if ny > 11 { db += (q != 1) as i32 }
                let (pa, pb) = (a, b);
                a = (a - da).max(la.min(a));
                b = (b + db).min(lb.max(b));
                if a == pa && b == pb { if b + 2 < ny { b += 1 } else if a > 2 { a -= 1 } }
                self.set(0, a, b, ny, n - k + q + 1);
                if q == 0 { // and two bays on each street stay a storey higher than their neighbours
                    if nx >= 5 && k > 1 { let i = 1 + t.n((a - 3).max(1) as usize) as i32; self.set(i, i + 2, 0, b, n - k + 1) }
                    if ny >= 7 && k > 1 { let j = b + 1 + t.n((ny - b - 3).max(1) as usize) as i32; self.set(a, nx, j, j + 2, n - k + 1) }
                }
            }
            self.crown = (a, b);
        }
        let mut size = 0.0;
        for i in 0..nx { for j in 0..ny { for (d, o) in DIRS { let l = if d[0] != 0 { self.xs[i as usize + 1] - self.xs[i as usize] } else { self.ys[j as usize + 1] - self.ys[j as usize] }; size += l * (self.hh(i, j) - self.hh(i + o[0], j + o[1])).max(0) as f64 } } }
        self.big = (size > 830.0) as u8 + (size > 1500.0) as u8 + (size > 2100.0) as u8;
        let mut area = 0.0;
        for i in 0..nx { for j in 0..ny { area += self.hh(i, j) as f64 * (self.xs[i as usize + 1] - self.xs[i as usize]) * (self.ys[j as usize + 1] - self.ys[j as usize]) } }
        if self.sh == 1 { for (a, b) in &self.wings { area += 0.6 * (self.xs[*b as usize] - self.xs[*a as usize]) * (self.ys[self.jc as usize] - self.ys[0]) } }
        self.info.area = area;
    }
    /// how the wall over a bay ends
    fn top(&self, i: i32, j: i32, f1: i32) -> Top {
        if self.hh(i, j) > f1 { return Top::On }
        if self.sh == 1 && j < self.eaves() { return Top::Eave }
        if self.sh == 3 { return if f1 == self.n && self.n > 2 { Top::Slope } else if f1 == self.n { Top::Para } else { Top::Terrace } }
        Top::Para
    }
    /// S1: the rows under the wings' tiled roofs; behind them, if there is room, a terrace before the back house
    fn eaves(&self) -> i32 { if self.jc >= 4 { self.jc - 1 } else { self.jc } }

    // ---------------------------------------------------------------- drawing on a wall
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, w.at((u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [w.d[0], w.d[1], 0.0], [-w.o[0], -w.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    #[allow(clippy::too_many_arguments)]
    fn q(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [0.0; 2])
    }
    #[allow(clippy::too_many_arguments)]
    fn lid(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z: f64) { let p = [w.at(u0, o1, z), w.at(u1, o1, z), w.at(u1, o0, z), w.at(u0, o0, z)]; self.m.quad_uv(mat, p[0], p[1], p[2], p[3], p.map(|q| [q[0], q[1]]), [0.0; 2]) }
    /// Only the named faces of a box, whatever its size: front, back (k), left, right, top.
    #[allow(clippy::too_many_arguments)]
    fn skin(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, faces: &str) {
        for f in faces.chars() {
            match f {
                'f' => self.q(w, mat, u0, u1, o1, z0, z1),
                'k' => self.q(w, mat, u1, u0, o0, z0, z1),
                'l' => self.m.quad(mat, w.at(u0, o0, z0), w.at(u0, o1, z0), w.at(u0, o1, z1), w.at(u0, o0, z1)),
                'r' => self.m.quad(mat, w.at(u1, o1, z0), w.at(u1, o0, z0), w.at(u1, o0, z1), w.at(u1, o1, z1)),
                _ => self.lid(w, mat, u0, u1, o0, o1, z1),
            }
        }
    }
    /// A box near, only its named faces from afar.
    #[allow(clippy::too_many_arguments)]
    fn bs(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str, faces: &str) {
        if self.m.near() { self.bx(w, mat, u0, u1, o0, o1, z0, z1, skip) } else { self.skin(w, mat, u0, u1, o0, o1, z0, z1, faces) }
    }
    /// glass; the measures keep the game's own floor line and mullions off our window
    fn glass(&mut self, w: &Wall, mat: &str, p: &[V2], o: f64) {
        let (mut a, mut b) = ([f64::MAX; 2], [f64::MIN; 2]);
        for q in p { for k in 0..2 { a[k] = a[k].min(q[k]); b[k] = b[k].max(q[k]) } }
        let k = 1.5 * rnd((b[0] - a[0]) / 1.2).max(1) as f64;
        let uv: Vec<V2> = p.iter().map(|q| [(q[0] - a[0]) / (b[0] - a[0]) * k, 0.8 + 2.7 * (q[1] - a[1]) / (b[1] - a[1])]).collect();
        let q: Vec<V3> = p.iter().map(|a| w.at(a[0], o, a[1])).collect();
        self.m.poly_uv(mat, &q, &uv, [k, zf(self.n) + 6.0]);
    }
    #[allow(clippy::too_many_arguments)]
    fn gl(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) { self.glass(w, mat, &[[u0, z0], [u1, z0], [u1, z1], [u0, z1]], o) }
    /// A flat wall with openings that stand in columns (every hole of a column has the same width).
    #[allow(clippy::too_many_arguments)]
    fn panel(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, z0: f64, z1: f64, holes: &[Hole], dress: u8) {
        if u1 - u0 < 0.01 || z1 - z0 < 0.01 { return }
        if self.m.l == 2 {
            self.q(w, mat, u0, u1, 0.0, z0, z1);
            if dress == 3 && holes.len() > 1 { // off the streets a column of windows is one strip in the colour of windows and wall
                let mut k = 0;
                while k < holes.len() {
                    let h = holes[k];
                    let col: Vec<&Hole> = holes.iter().filter(|q| (q.a - h.a).abs() < 1e-6).collect();
                    if (0..k).any(|q| (holes[q].a - h.a).abs() < 1e-6) { k += 1; continue }
                    let t = col.iter().fold(0.0f64, |t, q| t.max(q.t));
                    self.q(w, "WinF", h.a, h.b, 0.05, h.s, t);
                    k += 1;
                }
                return;
            }
            let strip = dress > 0 && holes.len() > 2;
            if strip { let mut seen: Vec<f64> = vec![]; for h in holes { if seen.iter().any(|a| (a - h.a).abs() < 1e-6) { continue } seen.push(h.a); let t = holes.iter().filter(|q| (q.a - h.a).abs() < 1e-6).fold(0.0f64, |t, q| t.max(q.t)); self.q(w, "TrimF", h.a - 0.17, h.b + 0.17, 0.03, h.s - 0.26, t + 0.3) } }
            for h in holes { // the stone round it as one face behind the glass, that is smaller by its bars and blind
                let g = (h.b - h.a) * if dress == 0 { 0.12 } else { 0.1 };
                if dress > 0 && !strip { self.q(w, if h.k == Pane::Arch || mat == "Base" { "Trim" } else { "TrimF" }, h.a - 0.17, h.b + 0.17, 0.03, h.s - 0.26, h.t + if h.k == Pane::Arch { 0.2 } else { 0.36 }) }
                self.gl(w, "Glass", h.a + g, h.b - g, if dress == 0 { 0.03 } else { 0.06 }, h.s + 0.12, h.t - if dress == 0 { 0.62 } else { 0.42 });
            }
            return;
        }
        if self.m.mid() && self.big > 2 && dress == 3 {
            self.q(w, mat, u0, u1, 0.0, z0, z1);
            for h in holes { self.gl(w, "Glass", h.a, h.b, 0.03, h.s + 0.05, h.t - 0.05); let m = (h.s + h.t) / 2.0; self.q(w, "Frame", h.a, h.b, 0.06, m - 0.12, m + if self.m.near() { 0.1 } else { 0.2 }); let mut t = Dice::at(w.at(h.a, 0.3, h.s)); let (c, r) = (t.f(), t.u(0.2, 0.62)); if c < 0.45 && h.k == Pane::Sash { self.q(w, "Blind", h.a, h.b, 0.045, h.t - (h.t - h.s) * r, h.t) } self.q(w, "Trim", h.a - 0.16, h.b + 0.16, 0.06, h.s - 0.24, h.s + 0.05); self.q(w, "Head", h.a - 0.1, h.b + 0.1, 0.05, h.t, h.t + 0.34); }
            return;
        }
        let mut cols: Vec<(f64, f64)> = vec![];
        for h in holes { if !cols.iter().any(|c| (c.0 - h.a).abs() < 1e-6) { cols.push((h.a, h.b)) } }
        cols.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut u = u0;
        for c in &cols {
            if c.0 - u > 1e-3 { self.q(w, mat, u, c.0, 0.0, z0, z1) }
            u = c.1;
            let mut z = z0;
            for h in holes.iter().filter(|h| (h.a - c.0).abs() < 1e-6) {
                if h.s - z > 1e-3 { self.q(w, mat, h.a, h.b, 0.0, z, h.s) }
                z = h.t;
                self.hole(w, mat, h, dress);
            }
            if z1 - z > 1e-3 { self.q(w, mat, c.0, c.1, 0.0, z, z1) }
        }
        if u1 - u > 1e-3 { self.q(w, mat, u, u1, 0.0, z0, z1) }
    }
    /// the points of a round head from left to right
    fn arc(&self, a: f64, b: f64, t: f64) -> Vec<V2> {
        let (r, n) = ((b - a) / 2.0, self.m.pick(8, 4, 4));
        (0..=n).map(|i| { let q = PI * (1.0 - i as f64 / n as f64); [(a + b) / 2.0 + r * q.cos(), t - r + r * q.sin()] }).collect()
    }
    /// One window or door in its opening. `dress`: 1 a stone head and sill, 2 a sill, 0 nothing.
    fn hole(&mut self, w: &Wall, mat: &str, h: &Hole, dress: u8) {
        let (a, b, s, t, near) = (h.a, h.b, h.s, h.t, self.m.near());
        let deep = h.k == Pane::Arch && b - a > 1.4; // a loggia
        let (i, round) = (if deep { -0.75 } else { -REC }, h.k == Pane::Arch || (h.k == Pane::Door && b - a > 1.3));
        let sp = if round { t - (b - a) / 2.0 } else { t };
        self.m.quad(mat, w.at(a, 0.0, s), w.at(a, i, s), w.at(a, i, sp), w.at(a, 0.0, sp));
        self.m.quad(mat, w.at(b, i, s), w.at(b, 0.0, s), w.at(b, 0.0, sp), w.at(b, i, sp));
        self.lid(w, if s > PV + 0.3 { "Trim" } else { "Path" }, a, b, i, 0.0, s);
        if round {
            let p = self.arc(a, b, t);
            let m = p.len() / 2;
            let mut l = vec![[a, t]]; l.extend(&p[..=m]);
            let mut r = vec![[b, t]]; r.extend(&p[m..]);
            for f in [l, r] { let q: Vec<V3> = f.iter().map(|q| w.at(q[0], 0.0, q[1])).collect(); self.m.poly_uv(mat, &q, &f, [0.0; 2]) }
            if near { for q in p.windows(2) { self.m.quad(mat, w.at(q[0][0], i, q[0][1]), w.at(q[1][0], i, q[1][1]), w.at(q[1][0], 0.0, q[1][1]), w.at(q[0][0], 0.0, q[0][1])) } }
            let mut g = vec![[a, s], [b, s]]; g.extend(p.iter().rev());
            if h.k == Pane::Door { g[0][1] = sp; g[1][1] = sp; g.remove(2); g.pop(); g.remove(1); g.remove(0); g.insert(0, [a, sp]); g.insert(1, [b, sp]); }
            self.glass(w, "Glass", &g, i);
            if dress % 2 == 1 || h.k == Pane::Door { // the ring of stones round it
                let e = 0.27;
                let q = self.arc(a - e, b + e, t + e);
                for (p, q) in p.windows(2).zip(q.windows(2)) {
                    let f = |v: V2, o: f64| w.at(v[0], o, v[1]);
                    self.m.quad("Trim", f(p[0], 0.08), f(p[1], 0.08), f(q[1], 0.08), f(q[0], 0.08));
                    if near { self.m.quad("Trim", f(q[0], 0.08), f(q[1], 0.08), f(q[1], 0.0), f(q[0], 0.0)); self.m.quad("Trim", f(p[0], i), f(p[1], i), f(p[1], 0.08), f(p[0], 0.08)) }
                }
            }
        } else {
            self.m.quad(mat, w.at(a, i, t), w.at(b, i, t), w.at(b, 0.0, t), w.at(a, 0.0, t));
            if h.k != Pane::Door { self.gl(w, "Glass", a, b, i, s, t) }
        }
        let f = i + 0.05;
        if h.k == Pane::Door { return self.leaves(w, a, b, s, sp, i) }
        // a blind, drawn down here and there
        let mut di = Dice::at(w.at(a, 0.3, s));
        let (c, r) = (di.f(), di.u(0.2, 0.62));
        if c < 0.45 && h.k == Pane::Sash { self.q(w, "Blind", a, b, i + 0.03, t - (t - s) * r, t) }
        let mid = if h.k == Pane::Leaf { s + (t - s) * 0.72 } else { (s + t) / 2.0 + if round { -0.1 } else { 0.0 } };
        if near && dress >= 3 && self.big > 0 { self.q(w, "Frame", a, b, f, mid - 0.06, mid + 0.06); self.q(w, "Frame", a, a + 0.1, f, s, sp); self.q(w, "Frame", b - 0.1, b, f, s, sp) }
        else if near {
            let k = 0.09;
            self.q(w, "Frame", a, a + k, f, s, sp); self.q(w, "Frame", b - k, b, f, s, sp);
            self.q(w, "Frame", a + k, b - k, f, s, s + 0.11);
            if !round { self.q(w, "Frame", a + k, b - k, f, t - 0.1, t) }
            if self.big > 0 { self.q(w, "Frame", a, b, f + 0.01, mid - 0.055, mid + 0.055) } else { self.bx(w, "Frame", a, b, i, i + 0.1, mid - 0.05, mid + 0.05, "klr") }
            if h.k == Pane::Leaf { let c = (a + b) / 2.0; self.bx(w, "Frame", c - 0.06, c + 0.06, i, i + 0.1, s, t, "kbt") }
            else if b - a > 1.05 && dress < 3 { let c = (a + b) / 2.0; self.q(w, "Frame", c - 0.03, c + 0.03, f, mid, if round { t } else { t - 0.1 }) }
        } else { self.q(w, "Frame", a, b, f, mid - if dress == 0 { 0.11 } else { 0.15 }, mid + 0.13); self.q(w, "Frame", a, a + if dress == 0 { 0.11 } else { 0.18 }, f, s, sp) }
        match dress {
            1 | 2 if h.k != Pane::Leaf => self.bs(w, "Trim", a - 0.13, b + 0.13, 0.0, 0.13, s - 0.18, s, "kb", "ft"),
            3 | 5 if h.k != Pane::Leaf => self.skin(w, "Trim", a - 0.1, b + 0.1, 0.0, 0.1, s - 0.18, s, "ft"),
            _ => (),
        }
        if dress >= 3 && !round { self.skin(w, "Head", a - 0.1, b + 0.1, 0.0, 0.05, t, t + 0.34, if near && self.big == 0 { "flr" } else { "f" }) }
        if dress == 1 && !round {
            self.bs(w, "Head", a - 0.1, b + 0.1, 0.0, 0.05, t, t + 0.36, if self.big > 0 { "kt" } else { "k" }, "f");
            if near && self.big < 1 { let c = (a + b) / 2.0; self.bx(w, "Trim", c - 0.13, c + 0.13, 0.0, 0.1, t, t + 0.42, "k") }
        }
    }
    /// a pair of door leaves in an opening
    #[allow(clippy::too_many_arguments)]
    fn leaves(&mut self, w: &Wall, a: f64, b: f64, s: f64, t: f64, i: f64) {
        self.q(w, "Door", a, b, i + 0.02, s, t);
        if !self.m.near() { return }
        let (c, k) = ((a + b) / 2.0, if b - a > 1.3 { 2 } else { 1 });
        for q in 0..k {
            let (p, r) = (a + (b - a) * q as f64 / k as f64, a + (b - a) * (q + 1) as f64 / k as f64);
            for (x0, x1, y0, y1) in [(p, p + 0.12, s, t), (r - 0.12, r, s, t), (p + 0.12, r - 0.12, s, s + 0.25), (p + 0.12, r - 0.12, t - 0.14, t), (p + 0.12, r - 0.12, s + 0.9, s + 1.04)] { self.bx(w, "Door", x0, x1, i, i + 0.08, y0, y1, "k") }
            self.gl(w, "Glass", p + 0.14, r - 0.14, i + 0.035, s + 1.04, t - 0.14);
        }
        for q in [-0.17, 0.17] { if k == 2 { self.bx(w, "Brass", c + q - 0.03, c + q + 0.03, i + 0.08, i + 0.14, s + 0.95, s + 1.35, "k") } }
        self.bx(w, "Trim", a, b, i, i + 0.12, t - 0.02, t + 0.12, "k");
    }
    /// How far a member that stands `out` of the wall and reaches `inn` into it runs past the ends of a stretch, so that two of
    /// them meet at a corner without a gap and without lying in each other.
    #[allow(clippy::too_many_arguments)]
    fn ends(di: usize, u0: f64, u1: f64, e0: i32, e1: i32, out: f64, inn: f64) -> (f64, f64) {
        let f = |e: i32| match (di % 2, e) { (0, 1) => out, (0, -1) => inn, (1, 1) => -inn, (1, -1) => -out, _ => 0.0 };
        (u0 - f(e0), u1 + f(e1))
    }

    // ---------------------------------------------------------------- the walls
    fn lines(&self) -> Vec<Line> {
        let mut hs: Vec<i32> = self.h.clone();
        hs.push(0);
        hs.sort();
        hs.dedup();
        let mut out = vec![];
        for (di, (d, o)) in DIRS.iter().enumerate() {
            let (n, m) = if d[0] != 0 { (self.nx, self.ny) } else { (self.ny, self.nx) };
            for line in 0..m { for t in hs.windows(2) {
                let (f0, f1) = (t[0], t[1]);
                let mut run: Vec<(i32, i32)> = vec![];
                for t in 0..=n {
                    let s = if d[0] + d[1] > 0 { t } else { n - 1 - t };
                    let c = if d[0] != 0 { (s, line) } else { (line, s) };
                    let tw = self.tower.is_some() && c == (self.nx - 1, 0);
                    if t < n && !tw && self.hh(c.0, c.1) >= f1 && self.hh(c.0 + o[0], c.1 + o[1]) <= f0 { run.push(c) }
                    else if !run.is_empty() { out.push(self.line(di, f0, f1, std::mem::take(&mut run))) }
                }
            } }
        }
        out
    }
    fn line(&self, di: usize, f0: i32, f1: i32, run: Vec<(i32, i32)>) -> Line {
        let (d, o) = DIRS[di];
        let end = |c: (i32, i32), s: i32| {
            let p = (c.0 + d[0] * s, c.1 + d[1] * s);
            if self.tower.is_some() && p == (self.nx - 1, 0) { 2 } else if self.hh(p.0, p.1) <= f0 { 1 } else { -1 }
        };
        let (e0, e1) = (end(run[0], -1), end(run[run.len() - 1], 1));
        let (i, j) = run[0];
        let x = self.xs[(if d[0] != 0 { i + (d[0] < 0) as i32 } else { i + (o[0] > 0) as i32 }) as usize];
        let y = self.ys[(if d[1] != 0 { j + (d[1] < 0) as i32 } else { j + (o[1] > 0) as i32 }) as usize];
        let mut us = vec![0.0];
        for c in &run { let l = if d[0] != 0 { self.xs[c.0 as usize + 1] - self.xs[c.0 as usize] } else { self.ys[c.1 as usize + 1] - self.ys[c.1 as usize] }; us.push(us[us.len() - 1] + l) }
        Line { di, f0, f1, run, us, e0, e1, w: Wall::new([x, y], [d[0] as f64, d[1] as f64]) }
    }
    /// is this stretch on one of the two streets?
    fn front(&self, l: &Line) -> bool { l.f0 == 0 && ((l.di == 0 && l.run[0].1 == 0) || (l.di == 1 && l.run[0].0 == self.nx - 1 && self.east)) }
    /// Bay windows two bays wide with single bays between them, the same from both ends. True where a bay window begins.
    fn rhythm(&self, n: usize, t: &mut Dice) -> Vec<Kind> {
        let mut all: Vec<(usize, usize, usize)> = vec![]; // bay windows, gap, end
        for k in 1..=(n + 1) / 3 { for g in 1..=3 {
            let f = n as i32 - 2 * k as i32 - (k as i32 - 1) * g;
            if f >= 0 && f % 2 == 0 && f / 2 <= 2 && !(k == 1 && (g > 1 || f == 0)) { all.push((k, g as usize, f as usize / 2)) }
        } }
        let mut v = vec![Kind::One; n];
        if all.is_empty() { if n >= 2 { v[if n == 2 { 0 } else { n / 2 }] = Kind::Bay } return v } // (one bay wide)
        let (k, g, e) = all[t.n(all.len())];
        for q in 0..k { let i = e + q * (2 + g); v[i] = Kind::Bay; v[i + 1] = Kind::Bay }
        v
    }
    /// what stands in each part of a stretch of wall
    fn parts(&self, l: &Line) -> Vec<Ft> {
        let n = l.run.len();
        let len = l.us[n];
        let mut t = Dice::at([self.w + l.di as f64, self.d, self.n as f64 + l.w.a[0] * 0.1]);
        if self.sh == 1 && l.di == 0 && l.f0 == 0 && l.run[0].1 == 0 { return vec![Ft { a: 0.0, b: len, k: Kind::End, door: false }] }
        let cell = |i: usize, k: Kind| Ft { a: l.us[i], b: l.us[i + 1], k, door: false };
        if self.front(l) || (l.f0 > 0 && l.di < 2 && self.sh == 3) {
            if l.f0 > 0 { return (0..n).map(|i| cell(i, if (l.run[i].0 + l.run[i].1) % 3 != 2 { Kind::Loggia } else { Kind::Pair })).collect() }
            let v = self.rhythm(n, &mut t);
            let mut out = vec![];
            let mut i = 0;
            let mut flat = 0;
            while i < n {
                if v[i] == Kind::Bay { let e = if i + 1 < n && v[i + 1] == Kind::Bay { i + 2 } else { i + 1 }; out.push(Ft { a: l.us[i], b: l.us[e], k: Kind::Bay, door: false }); i = e; continue }
                out.push(cell(i, if l.di == 1 && flat % 3 == 1 { Kind::Iron } else { Kind::One }));
                flat += 1;
                i += 1;
            }
            // the house door: in the plain bay nearest the middle
            if self.sh > 1 && (l.di == 0 || n > 4) {
                let far = |f: &Ft| ((f.a + f.b) / 2.0 - len * if l.di == 0 { 0.5 } else { 0.62 }).abs();
                if let Some(f) = out.iter_mut().filter(|f| f.k != Kind::Bay).min_by(|a, b| far(a).total_cmp(&far(b))) { f.door = true; f.k = Kind::One }
            }
            return out;
        }
        let court = self.sh == 1 && l.f0 == 0 && l.run.iter().all(|c| c.1 <= self.jc);
        let esc = if court && l.di != 0 { 99 } else if l.di == 2 && n > 2 { n / 2 } else if court && n > 2 { n - 1 } else { 99 };
        let iron = t.n(3);
        let gate = if court && l.di == 0 { (0..n).min_by(|a, b| { let f = |i: usize| ((l.us[i] + l.us[i + 1]) / 2.0 - len / 2.0).abs(); f(*a).total_cmp(&f(*b)) }) } else { None };
        (0..n).map(|i| {
            if gate == Some(i) { return Ft { door: true, ..cell(i, Kind::Iron) } }
            let c = if l.di % 2 == 0 { l.run[i].0 } else { l.run[i].1 } as usize;
            cell(i, if i == esc { Kind::Escape } else if court { if (c + iron) % (3 + 2 * self.big as usize) == 0 && l.di != 0 { Kind::Iron } else { Kind::One } }
            else if l.di >= 2 { [Kind::One, Kind::Small, Kind::One, Kind::None, Kind::Pair][(c + iron) % 5] } else { Kind::One })
        }).collect()
    }
    fn holes(&self, f: &Ft, f0: i32, f1: i32, arch: bool, base: bool) -> Vec<Hole> {
        let (c, l) = ((f.a + f.b) / 2.0, f.b - f.a);
        let ww = cl(l * 0.48, 0.8, 1.35).min(l - 0.35);
        let mut v = vec![];
        for q in f0..f1 {
            let z = zf(q);
            let (s, t) = if q == 0 { if base { (1.75, 3.55) } else { (1.5, 3.3) } } else { (z + 0.82, z + 2.62) };
            let k = if arch && q == f1 - 1 { Pane::Arch } else { Pane::Sash };
            let t = if k == Pane::Arch { t + 0.1 } else { t };
            match f.k {
                Kind::None => (),
                Kind::Small => v.push(Hole { a: c - 0.4, b: c + 0.4, s: s + 0.5, t: t.min(s + 1.75), k }),
                Kind::Pair if self.m.l == 2 => v.push(Hole { a: c - cl(l * 0.33, 0.6, 0.95) * 0.9, b: c + cl(l * 0.33, 0.6, 0.95) * 0.9, s, t, k }),
                Kind::Pair => { let e = cl(l * 0.33, 0.6, 0.95); for x in [c - e - 0.13, c + 0.13] { v.push(Hole { a: x, b: x + e, s, t, k }) } }
                Kind::Loggia => { let e = cl(l * 0.62, 1.0, 1.7); v.push(Hole { a: c - e / 2.0, b: c + e / 2.0, s: z + 0.12, t: z + 2.72, k: Pane::Arch }) }
                Kind::Iron | Kind::Escape if q > 0 && k == Pane::Sash => v.push(Hole { a: c - ww / 2.0, b: c + ww / 2.0, s: z + 0.14, t, k: Pane::Leaf }),
                _ => v.push(Hole { a: c - ww / 2.0, b: c + ww / 2.0, s, t, k }),
            }
        }
        v
    }
    fn wall(&mut self, l: &Line) {
        let (w, n) = (l.w, l.run.len());
        let front = self.front(l);
        let tops: Vec<Top> = l.run.iter().map(|c| self.top(c.0, c.1, l.f1)).collect();
        let over = self.tower.map_or(0.0, |t| t.3) + 0.03;
        let (x0, x1) = (if l.e0 == 2 { -over } else { 0.0 }, l.us[n] + if l.e1 == 2 { over } else { 0.0 });
        let (za, zb) = (zf(l.f0), zf(l.f1));
        let fa = l.f0.max(1);
        let parts = self.parts(l);
        if front { self.fronts.push((l.di, w, parts.clone())) }
        let shops = if self.gr == 2 && front { if l.di == 0 { l.us[n] } else { B::side_shops(&parts) } } else { 0.0 };
        // the storey under the tiled slopes is no wall
        let slope = tops[0] == Top::Slope;
        let ft = if slope { l.f1 - 1 } else { l.f1 };
        let arch = tops.iter().all(|t| *t != Top::On) && ft - l.f0 >= 2 && self.n >= 4 && !slope;
        for p in &parts {
            let top_bay = if ft >= 4 && tops[0] != Top::Eave { ft - 1 } else { ft };
            match p.k {
                Kind::Bay | Kind::End => self.stack(&w, l, p, ft, top_bay, arch),
                _ => if ft > fa {
                    let h = self.holes(p, fa, ft, arch, false);
                    self.panel(&w, "Wall", p.a, p.b, zf(fa), zf(ft), &h, if front || (l.f0 > 0 && l.di < 2) { if self.big > 2 { 5 } else { 1 } } else { 3 });
                    self.irons(&w, p, fa, ft - arch as i32);
                }
            }
            if l.f0 == 0 && (p.door || (p.a + p.b) / 2.0 > shops) { self.base(&w, l, p, front) }
        }
        let zt = zf(ft);
        for (a, b) in [(x0, 0.0), (l.us[n], x1)] { if b - a > 0.02 { self.q(&w, "Wall", a, b, 0.0, zf(fa), zt); if l.f0 == 0 && shops < 0.1 { self.q(&w, "Base", a, b, 0.0, 0.0, GH) } } }
        // the courses of stone: over the base, under the arches
        let band = |s: &mut Self, z0: f64, z1: f64, o: f64| { let (a, b) = B::ends(l.di, x0, x1, l.e0, l.e1, o, 0.0); s.bs(&w, "Trim", a, b, 0.0, o, z0, z1, "k", "ft") };
        if l.f0 == 0 && l.f1 > 1 { band(self, GH - 0.36, GH + 0.06, 0.14) }
        if arch && ft - 1 > fa { band(self, zf(ft - 1) + 0.12, zf(ft - 1) + 0.42, 0.13) }
        // a tall house has a base of three floors
        if l.f0 == 0 && ft >= 9 && front { band(self, zf(3) - 0.32, zf(3), 0.16) }
        if l.f0 > 0 && self.m.mid() && self.sh == 3 && l.di < 2 { band(self, za, za + 0.3, 0.07) }
        // the top, stretch by stretch
        let mut i = 0;
        while i < n {
            let mut j = i;
            while j < n && tops[j] == tops[i] { j += 1 }
            let (u0, u1) = (if i == 0 { x0 } else { l.us[i] }, if j == n { x1 } else { l.us[j] });
            let (e0, e1) = (if i == 0 { l.e0 } else { 0 }, if j == n { l.e1 } else { 0 });
            self.edge(&w, l.di, u0, u1, e0, e1, zt, tops[i], ft - l.f0);
            i = j;
        }
        if self.sh == 2 && front && self.n >= 4 && n >= 3 { // a stepped gable over the bay window nearest the middle
            let far = |f: &&Ft| ((f.a + f.b) / 2.0 - l.us[n] / 2.0).abs();
            if let Some(f) = parts.iter().filter(|f| f.k == Kind::Bay).min_by(|a, b| far(a).total_cmp(&far(b))) {
                let g = Wall { a: w.p((f.a + f.b) / 2.0 - 3.0, 0.06), ..w };
                let half = ((f.b - f.a) / 2.0 + 0.15).max(1.5);
                if let Some((u, half, deep)) = self.loft_house(l.di, &parts) {
                    let rise = half * 0.85;
                    self.bs(&g, "Wall", 3.0 - half, 3.0 + half, -0.42, 0.0, zt + 0.02, zt + ATTIC, "bt", "fklr");
                    self.gable(&g, 6.0, half, zt + ATTIC, rise + 0.75);
                    self.oriel(&g, 3.0, zt + 1.25, cl(half * 0.5, 0.8, 1.6), cl(rise * 0.7 + 1.0, 1.7, 2.6));
                    self.attic(&w, u, half, deep, zt + 0.02);
                } else {
                    self.gable(&g, 6.0, half, zt + 0.02, 3.3);
                    self.oriel(&g, 3.0, zt + 1.1, cl(half * 0.5, 0.8, 1.3), 1.55);
                }
            }
        }
        self.quoins(l, zf(fa), zt);
        let _ = (za, zb);
    }
    /// S2: the strip of roof beside the tower: true if it lies along the south street, then the strip and how deep it is.
    fn strip(&self) -> Option<(bool, Box4, Box4)> {
        let (c, a, _, _) = self.tower?;
        let top = if self.jr > 0 { self.jr } else { self.ny };
        let r = [self.xs[0], self.ys[0], self.xs[self.nx as usize], self.ys[top as usize]];
        let (x, y) = (c[0] - a - 0.25, c[1] + a + 0.25);
        let south = (r[3] - y) * (r[2] - r[0]) >= (x - r[0]) * (r[3] - r[1]);
        Some(if south { (true, [r[0], r[1], x, y], [r[0], y, r[2], r[3]]) } else { (false, [x, y, r[2], r[3]], [r[0], r[1], x, r[3]]) })
    }
    /// S2: where a tiled attic stands on that strip behind the gable: its middle along the wall, half its width, its depth.
    fn loft_house(&self, di: usize, parts: &[Ft]) -> Option<(f64, f64, f64)> {
        let (south, s, _) = self.strip()?;
        if south != (di == 0) || self.n < 4 { return None }
        let len = parts.last()?.b;
        let far = |f: &&Ft| ((f.a + f.b) / 2.0 - len / 2.0).abs();
        let f = parts.iter().filter(|f| f.k == Kind::Bay).min_by(|a, b| far(a).total_cmp(&far(b)))?;
        let (u, half) = ((f.a + f.b) / 2.0, ((f.b - f.a) / 2.0 + 0.15).max(1.5));
        // measured along the wall from its own beginning
        let (lo, hi, deep) = if south { (0.0, s[2] - s[0], s[3] - s[1]) } else { (0.0, s[3] - self.ys[1], s[2] - s[0]) };
        if u - half < lo - 0.3 || u + half > hi + 0.05 || deep < 2.9 { return None }
        Some((u, half, deep - 0.45))
    }
    /// The attic itself: brick sides, a tiled roof with its ridge toward the street, a door onto the roof garden.
    fn attic(&mut self, w: &Wall, u: f64, half: f64, deep: f64, z: f64) {
        let (rise, e, ze) = (half * 0.85, 0.28, z + ATTIC);
        let (o0, o1, h) = (-deep, -0.36, half - 0.12);
        self.skin(w, "Wall", u - h, u + h, o0, o1, z, ze, "lr");
        let b = Wall::new(w.p(u + h, o0), [-w.d[0], -w.d[1]]);
        let dw = cl(h * 0.5, 0.9, 1.3);
        self.panel(&b, "Wall", 0.0, 2.0 * h, z, ze, &[], 0);
        self.m.poly("Wall", &[w.at(u + h, o0, ze), w.at(u - h, o0, ze), w.at(u, o0, ze + rise * h / half)]);
        if self.m.mid() { self.skin(&b, "Trim", h - dw / 2.0 - 0.16, h + dw / 2.0 + 0.16, 0.0, 0.08, z + 0.05, z + 2.25, "flrt"); self.gl(&b, "Glass", h - dw / 2.0, h + dw / 2.0, 0.11, z + 0.1, z + 2.1); self.q(&b, "Frame", h - 0.05, h + 0.05, 0.14, z + 0.1, z + 2.1) }
        let n = self.m.pick(4, 2, 1);
        for s in [-1.0, 1.0] {
            let f = |t: f64, o: f64| w.at(u + s * (half + e) * (1.0 - t), o, ze - e * rise / half + (rise + e * rise / half) * t + 0.05);
            for q in 0..n {
                let (a, b) = (q as f64 / n as f64, (q + 1) as f64 / n as f64);
                let mat = if q % 2 == 1 { "Roof2" } else { "Roof" };
                let (oa, ob) = (o0 - 0.2, o1);
                if s > 0.0 { self.m.quad(mat, f(a, ob), f(a, oa), f(b, oa), f(b, ob)) } else { self.m.quad(mat, f(a, oa), f(a, ob), f(b, ob), f(b, oa)) }
            }
            if self.m.near() { // its edge at the back, and the gutter
                let (p, q) = (f(0.0, o0 - 0.2), f(1.0, o0 - 0.2));
                let d = |v: V3| [v[0], v[1], v[2] - 0.14];
                if s > 0.0 { self.m.quad("Trim", d(p), d(q), q, p) } else { self.m.quad("Trim", d(q), d(p), p, q) }
                let (p, q) = (f(0.0, o0 - 0.2), f(0.0, o1));
                if s > 0.0 { self.m.quad("Trim", d(q), d(p), p, q) } else { self.m.quad("Trim", d(p), d(q), q, p) }
            }
        }
    }
    /// Blocks of stone up the corners that a street sees.
    fn quoins(&mut self, l: &Line, z0: f64, z1: f64) {
        if l.di % 2 == 1 { return }
        let n = l.run.len();
        for (e, u, s) in [(l.e0, 0.0, 1.0), (l.e1, l.us[n], -1.0)] {
            if e != 1 { continue }
            if l.di == 2 && s < 0.0 { continue } // the north west one
            let z1 = z1 - 0.62;
            if z1 < z0 + 0.5 { continue }
            if self.m.l == 2 { let (a, b) = if s > 0.0 { (u, u + 0.42) } else { (u - 0.42, u) }; self.q(&l.w, "Quoin", if s > 0.0 { a - 0.05 } else { a }, if s > 0.0 { b } else { b + 0.05 }, 0.05, z0, z1); self.skin(&l.w, "Quoin", a - 0.05, b + 0.05, -0.42, 0.05, z0, z1, if s > 0.0 { "l" } else { "r" }); continue }
            let k = rnd((z1 - z0) / (FL / 4.0)).max(1);
            let st = (z1 - z0) / k as f64;
            for q in 0..k {
                let (p, r) = if q % 2 == 0 { (0.56, 0.34) } else { (0.34, 0.56) };
                let (a, b) = if s > 0.0 { (u - 0.05, u + p) } else { (u - p, u + 0.05) };
                let z = z0 + st * q as f64;
                let side = if s > 0.0 { "l" } else { "r" };
                if self.m.near() { self.bx(&l.w, "Trim", a, b, -r, 0.05, z + 0.03, z + st - 0.03, "bk") } else { self.skin(&l.w, "Trim", a, b, -r, 0.05, z + 0.03, z + st - 0.03, "f"); self.skin(&l.w, "Trim", a, b, -r, 0.05, z + 0.03, z + st - 0.03, side) }
            }
        }
    }
    /// Cornice and parapet, eaves, tiled slope or balustrade.
    #[allow(clippy::too_many_arguments)]
    fn edge(&mut self, w: &Wall, di: usize, u0: f64, u1: f64, e0: i32, e1: i32, z: f64, top: Top, floors: i32) {
        let near = self.m.near();
        let far = self.m.l == 2;
        let ends = |o: f64, i: f64| B::ends(di, u0, u1, e0, e1, o, i);
        match top {
            Top::On => { let (a, b) = ends(0.1, 0.0); if self.m.mid() { self.bs(w, "Trim", a, b, 0.0, 0.1, z - 0.12, z + 0.16, "k", "f") } else { self.q(w, "Trim", a, b, 0.07, z - 0.14, z + 0.2) } }
            Top::Eave if di == 0 => { let (a, b) = ends(0.16, 0.0); self.bs(w, "Trim", a, b, 0.0, 0.16, z - 0.2, z + 0.16, "k", "ft") }
            Top::Eave => {
                if near { self.corbels(w, u0, u1, z - 0.62, z - 0.24, 0.2) } else { self.q(w, "Corb", u0, u1, 0.06, z - 0.62, z - 0.24) }
                let (a, b) = ends(0.3, 0.0);
                self.bs(w, "Trim", a, b, 0.0, 0.3, z - 0.24, z + 0.02, "k", "ft");
            }
            Top::Slope => self.slope(w, u0, u1, e0, e1, z),
            Top::Terrace | Top::Para => {
                let rail = top == Top::Terrace;
                // (a terrace has a slim course only: brick, then its coping, one clean line for every step)
                let (o, lo) = if rail { (0.16, 0.24) } else if floors >= 2 { (0.45, 0.66) } else { (0.3, 0.5) };
                if rail {} else if near { self.corbels(w, u0, u1, z - lo, z - 0.24, o * 0.62) } else { self.q(w, "Corb", u0, u1, 0.07, z - lo, z - 0.24) }
                let (a, b) = ends(o, 0.0);
                if far { self.m.quad("Trim", w.at(a, o, z - 0.24), w.at(b, o, z - 0.24), w.at(b, o, z + 0.02), w.at(a, o, z + 0.02)); self.lid(w, "Trim", a, b, 0.0, o, z + 0.02) }
                else { self.bs(w, "Trim", a, b, 0.0, o, z - 0.24, z + 0.02, "k", "ft") }
                if rail { return self.ledge(w, di, u0, u1, e0, e1, z) }
                let (a, b) = ends(0.0, 0.32);
                let skip = "bt";
                if near { self.bx(w, "Wall", a, b, -0.32, 0.0, z, z + PAR, skip) } else { self.skin(w, "Wall", a, b, -0.32, 0.0, z, z + PAR, "fk"); if e0 == 0 { self.skin(w, "Wall", a, b, -0.32, 0.0, z, z + PAR, "l") } if e1 == 0 { self.skin(w, "Wall", a, b, -0.32, 0.0, z, z + PAR, "r") } }
                let (a, b) = ends(0.1, 0.4);
                self.bs(w, "Trim", a, b, -0.4, 0.1, z + PAR, z + PAR + 0.17, "", "fkt");
                // small piers break it, one every second bay or so
                if far { return }
                let k = rnd((u1 - u0) / 5.0).max(1);
                for q in 0..=k {
                    if (q == 0 && e0 != 1) || (q == k && e1 != 1) || (di % 2 == 1 && (q == 0 || q == k)) { continue }
                    let u = if q == 0 { u0 + 0.22 } else if q == k { u1 - 0.22 } else { u0 + (u1 - u0) * q as f64 / k as f64 };
                    let g = if q == 0 || q == k { 0.32 } else { 0.27 };
                    self.bs(w, "Wall", u - g, u + g, -0.44, 0.14, z + 0.02, z + PAR + 0.45, "bt", "fklr");
                    self.bs(w, "Trim", u - g - 0.08, u + g + 0.08, -0.52, 0.22, z + PAR + 0.45, z + PAR + 0.62, "", "fklrt");
                    if q == 0 || q == k { let c = w.at(u, -0.15, z + PAR + 0.62); self.urn(c, 1.0) }
                }
            }
        }
    }
    /// the row of small brackets under a cornice
    #[allow(clippy::too_many_arguments)]
    fn corbels(&mut self, w: &Wall, u0: f64, u1: f64, z0: f64, z1: f64, o: f64) {
        let k = rnd((u1 - u0) / match self.big { 0 => 0.65, 1 => 0.85, _ => 1.3 }).max(1);
        for q in 0..k { let u = u0 + (u1 - u0) * (q as f64 + 0.5) / k as f64; self.bx(w, "Trim", u - 0.14, u + 0.14, 0.0, o, z0, z1, "kt") }
    }
    /// A stone balustrade; `kerb`: it stands on a wall's edge.
    #[allow(clippy::too_many_arguments)]
    fn balusters(&mut self, w: &Wall, di: usize, u0: f64, u1: f64, e0: i32, e1: i32, z: f64, kerb: bool) {
        let (o0, o1) = (-0.3, 0.02);
        let _ = kerb;
        let (a, b) = B::ends(di, u0, u1, e0, e1, o1, -o0);
        if !self.m.near() {
            self.skin(w, "Balus", a, b, o0, o1, z, z + 0.95, "fk");
            self.lid(w, "Trim", a, b, o0 - 0.05, o1 + 0.05, z + 0.95);
            if self.m.mid() { self.q(w, "Trim", a, b, o1 + 0.04, z + 0.76, z + 0.95); self.q(w, "Trim", b, a, o0 - 0.04, z + 0.76, z + 0.95) }
            for (u, e, s) in [(a, e0, "l"), (b, e1, "r")] { if e != -1 { self.skin(w, "Balus", u, u, o0, o1, z, z + 0.95, s) } }
            return;
        }
        self.bx(w, "Trim", a, b, o0, o1, z, z + 0.2, "b");
        self.bx(w, "Trim", a, b, o0 - 0.05, o1 + 0.05, z + 0.78, z + 0.95, "");
        let k = rnd((b - a) / 2.6).max(1);
        for q in 0..=k { let u = a + 0.17 + (b - a - 0.34) * q as f64 / k as f64; self.bx(w, "Trim", u - 0.17, u + 0.17, o0 - 0.02, o1 + 0.02, z, z + 1.06, "b") }
        let k = rnd((b - a) / match self.big { 0 => 0.42, 1 => 0.52, _ => 0.8 }).max(1);
        for q in 0..k { let u = a + (b - a) * (q as f64 + 0.5) / k as f64; self.bx(w, "Trim", u - 0.09, u + 0.09, -0.21, -0.07, z + 0.2, z + 0.78, "bt") }
    }
    /// The edge of a terrace: brick under a stone coping, with a field of balusters in the middle of every two bays.
    #[allow(clippy::too_many_arguments)]
    fn ledge(&mut self, w: &Wall, di: usize, u0: f64, u1: f64, e0: i32, e1: i32, z: f64) {
        let (o0, o1, near) = (-0.3, 0.02, self.m.near());
        let (a, b) = B::ends(di, u0, u1, e0, e1, o1, -o0);
        if self.m.l == 2 { // brick and balusters as one face in the colour of both
            self.skin(w, "Quoin", a, b, o0, o1, z, z + 0.8, "fk");
            for (u, e, s) in [(a, e0, "l"), (b, e1, "r")] { if e != -1 { self.skin(w, "Quoin", u, u, o0, o1, z, z + 0.96, s) } }
            return self.skin(w, "Trim", a, b, o0 - 0.04, o1 + 0.06, z + 0.8, z + 0.96, "fkt");
        }
        let k = rnd((u1 - u0) / (2.0 * BAY)).max(1);
        let p = (u1 - u0) / k as f64;
        let mut u = a;
        for q in 0..k { if p > 2.4 {
            let c = u0 + p * (q as f64 + 0.5);
            let (x0, x1) = (c - p * 0.3, c + p * 0.3);
            for (x, y) in [(u, x0)] { self.bs(w, "Wall", x, y, o0, o1, z, z + 0.8, "bt", "fk") }
            if near {
                self.bx(w, "Trim", x0, x1, o0, o1, z, z + 0.2, "blr");
                let n = rnd((x1 - x0) / match self.big { 0 => 0.42, 1 => 0.52, _ => 0.8 }).max(1);
                for i in 0..n { let v = x0 + (x1 - x0) * (i as f64 + 0.5) / n as f64; self.bx(w, "Trim", v - 0.1, v + 0.1, -0.23, -0.05, z + 0.2, z + 0.8, "bt") }
            } else { self.skin(w, "Balus", x0, x1, o0, o1, z, z + 0.8, "fk") }
            u = x1;
        } }
        self.bs(w, "Wall", u, b, o0, o1, z, z + 0.8, "bt", "fk");
        if !near { for (u, e, s) in [(a, e0, "l"), (b, e1, "r")] { if e != -1 { self.skin(w, "Wall", u, u, o0, o1, z, z + 0.8, s) } } }
        let (a, b) = B::ends(di, u0, u1, e0, e1, o1 + 0.06, -o0 + 0.06);
        self.bs(w, "Trim", a, b, o0 - 0.06, o1 + 0.06, z + 0.8, z + 0.96, "", "fktlr");
    }
    fn urn(&mut self, c: V3, s: f64) {
        if self.m.l == 1 && self.big == 0 { return self.blob([c[0], c[1], c[2] + 0.2 * s], 0.24 * s, 0.7 * s, "Green") }
        if !self.m.near() { return }
        let r = |r: f64| ngon(c[0], c[1], r * s, 6, 0.0);
        for (a, b, z0, z1) in [(0.13, 0.08, 0.0, 0.14), (0.08, 0.24, 0.14, 0.4), (0.24, 0.2, 0.4, 0.56)] { self.m.loft("Trim", &r(a), &r(b), c[2] + z0 * s, c[2] + z1 * s) }
        self.blob([c[0], c[1], c[2] + 0.5 * s], 0.27 * s, 0.42 * s, "Green");
    }
    /// Iron balconies and fire escapes down a column of windows.
    fn irons(&mut self, w: &Wall, p: &Ft, f0: i32, f1: i32) {
        if p.k != Kind::Iron && p.k != Kind::Escape { return }
        let esc = p.k == Kind::Escape;
        let c = (p.a + p.b) / 2.0;
        let (g, o) = if esc { ((p.b - p.a) / 2.0 + 0.1, 1.05) } else { (cl((p.b - p.a) * 0.36, 0.7, 1.05), 0.75) };
        for f in f0..f1 {
            let z = zf(f) + 0.1;
            if self.m.l == 2 { self.skin(w, if esc { "IronF" } else { "BalF" }, c - g, c + g, 0.0, o, z - 0.05, z + 0.4, "ft"); continue }
            self.bs(w, if esc { "Iron" } else { "Trim" }, c - g, c + g, 0.0, o, z - 0.12, z, "k", "ft");
            if self.m.l == 1 { self.skin(w, "Iron", c - g, c + g, 0.0, o - 0.03, z + 0.45, z + 0.95, "flr"); self.q(w, "Iron", c + g, c - g, o - 0.03, z + 0.45, z + 0.95); self.skin(w, "Iron", c + g, c - g, 0.0, o - 0.03, z + 0.45, z + 0.95, "lr") } else {
                if self.big > 0 { for h in [0.12, 0.92] { self.bx(w, "Iron", c - g, c + g, o - 0.08, o - 0.03, z + h, z + h + 0.05, "klrb"); for s in [-1.0, 1.0] { let u = c + s * (g - 0.025); self.bx(w, "Iron", u - 0.025, u + 0.025, 0.0, o - 0.05, z + h, z + h + 0.05, if s > 0.0 { "kflb" } else { "kfrb" }) } } }
                else { for h in [0.12, 0.92] { self.bx(w, "Iron", c - g, c + g, o - 0.08, o - 0.03, z + h, z + h + 0.05, "k"); for s in [-1.0, 1.0] { let u = c + s * (g - 0.025); self.bx(w, "Iron", u - 0.025, u + 0.025, 0.0, o - 0.05, z + h, z + h + 0.05, "k") } } }
                let k = rnd(2.0 * g / match self.big { 0 => 0.24, 1 | 2 => 0.42, _ => 0.7 });
                for q in 0..=k { let u = c - g + 0.03 + (2.0 * g - 0.06) * q as f64 / k as f64; self.bx(w, "Iron", u - 0.02, u + 0.02, o - 0.05, o - 0.05, z, z + 0.92, "btlr") }
                if self.big == 0 { for s in [-1.0, 1.0] { let u = c + s * (g - 0.03); for q in 1..3 { let v = o * q as f64 / 3.0; self.bx(w, "Iron", u, u, v - 0.018, v + 0.018, z, z + 0.92, "btfk") } } }
            }
            if !esc { let mut t = Dice::at(w.at(c, 1.0, z)); if t.f() < 0.5 { let (a, b) = (w.at(c - g + 0.15, o - 0.02, z + 0.62), w.at(c + g - 0.15, o - 0.02, z + 0.62)); let m = t.of(&["Green", "Green2", "Bloom"]); self.drift(a, b, 0.17, 0.42, m) } }
            else if f + 1 < f1 { // the ladder up to the next one, to and fro
                let s = if f % 2 == 0 { 1.0 } else { -1.0 };
                let (ua, ub) = (c - s * (g - 0.45), c + s * (g - 0.35));
                let (z0, z1) = (z, z + FL - 0.1);
                for o in [0.3, 0.78] {
                    let r = |u: f64, zz: f64| w.at(u, o, zz);
                    let v = [r(ua - 0.09 * s, z0), r(ua + 0.09 * s, z0), r(ub + 0.09 * s, z1), r(ub - 0.09 * s, z1)];
                    let mut k = v; k.reverse();
                    self.m.poly("Iron", &v); self.m.poly("Iron", &k);
                }
                if self.m.near() { let n = if self.big > 0 { 7 } else { 11 }; for q in 1..n { let t = q as f64 / n as f64; let u = ua + (ub - ua) * t; self.bx(w, "Iron", u - 0.08, u + 0.08, 0.3, 0.78, z0 + (z1 - z0) * t, z0 + (z1 - z0) * t + 0.04, "lrbk") } }
            }
        }
    }
    /// A bay window through all floors, with its share of the wall round it.
    fn stack(&mut self, w: &Wall, l: &Line, p: &Ft, ft: i32, fb: i32, arch: bool) {
        let len = p.b - p.a;
        let end = p.k == Kind::End;
        let bw = if end { cl(len * 0.68, 2.3, 5.6).min(len - 0.7) } else { len - cl(len * 0.13, 0.25, 0.7) };
        let c = (p.a + p.b) / 2.0;
        let (a, b) = (c - bw / 2.0, c + bw / 2.0);
        let fa = l.f0.max(1);
        // brick to both sides of it; a broad gable end has a slim window there
        for (x0, x1) in [(p.a, a), (b, p.b)] {
            let s = Ft { a: x0, b: x1, k: if x1 - x0 > 1.5 { Kind::Small } else { Kind::None }, door: false };
            let h = self.holes(&s, fa, ft, false, false);
            self.panel(w, "Wall", x0, x1, zf(fa), zf(ft), &h, 1);
        }
        if ft > fb { // over it a pair of arched windows with a balcony on its roof
            let e = cl(bw * 0.27, 0.62, 1.05);
            let mut h = vec![];
            let z = zf(fb);
            for x in if bw > 2.8 { vec![c - e - 0.16, c + 0.16] } else { vec![c - e / 2.0] } { h.push(Hole { a: x, b: x + e, s: z + 0.5, t: z + 2.72, k: if arch { Pane::Arch } else { Pane::Sash } }) }
            self.panel(w, "Wall", a, b, z, zf(ft), &h, 1);
        }
        let ground = l.f0 == 0 && self.gr == 1;
        let z1 = zf(fb) - if ft > fb { 0.0 } else if self.top(l.run[0].0, l.run[0].1, l.f1) == Top::Eave { 0.0 } else { 0.7 };
        if z1 < zf(fa) + 1.0 && !ground { return self.panel(w, "Wall", a, b, zf(fa), zf(ft), &[], 0) }
        if z1 < zf(ft) && ft == fb { self.q(w, "Wall", a, b, 0.0, z1, zf(ft)) }
        let cut = 0.72f64.min(bw * 0.28);
        let ring = |o: f64| [w.p(a - o, 0.0), w.p(a + cut - o * 0.41, OUT + o), w.p(b - cut + o * 0.41, OUT + o), w.p(b + o, 0.0)];
        let r = ring(0.0);
        if ground { self.bay_faces(&r, "Base", 0.0, GH, 0, 1) }
        if z1 < zf(fa) + 1.0 { // only the ground floor of it: a small tiled roof on it
            if zf(ft) > GH + 0.01 { self.panel(w, "Wall", a, b, GH, zf(ft), &[], 0) }
            let q = ring(0.16);
            self.m.prism("Trim", &q, GH - 0.12, GH + 0.18, Some("Trim"), Some("Trim"));
            let hi = [w.p(a + 0.5, 0.0), w.p(a + cut + 0.4, 0.12), w.p(b - cut - 0.4, 0.12), w.p(b - 0.5, 0.0)];
            self.m.loft("Roof", &q, &hi, GH + 0.18, GH + 0.6);
            self.m.poly("Roof", &hi.map(|p| at(p, GH + 0.6)));
            return;
        }
        self.bay_faces(&r, "Bay", zf(fa), z1, fa, fb);
        let near = self.m.near();
        for f in fa..=fb {
            let (z, h, o) = if f == fb { (z1 - 0.12, 0.3, 0.2) } else { (zf(f) - 0.1, 0.24, 0.1) };
            if f == fb || (self.m.mid() && (f > fa || ground)) { let q = ring(o); self.m.prism("Trim", &q, z, z + h, Some("Trim"), if near { Some("Trim") } else { None }) }
        }
        let shop = self.gr == 2 && self.fronts.last().is_some_and(|f| c < B::side_shops(&f.2));
        if !ground && l.di != 0 && !shop { // corbelled out over the base
            let (lo, hi) = ([w.p(a + 0.25, 0.0), w.p(a + 0.4, 0.05), w.p(b - 0.4, 0.05), w.p(b - 0.25, 0.0)], ring(0.0));
            self.m.loft("Trim", &lo, &hi, GH - 0.95, GH);
        }
        // its roof: a low balustrade, or under a gable a small tiled hood
        let z = z1 + 0.18;
        if end || ft == fb {
            let (lo, hi) = (ring(0.16), [w.p(a + 0.5, 0.0), w.p(a + cut + 0.4, 0.12), w.p(b - cut - 0.4, 0.12), w.p(b - 0.5, 0.0)]);
            self.m.loft("Roof", &lo, &hi, z, z + 0.75);
            self.m.poly("Roof", &hi.map(|p| at(p, z + 0.75)));
        } else {
            let q = ring(-0.02);
            for k in 0..3 { let (f, l) = Wall::to(q[k], q[k + 1]); self.low_rail(&f, 0.0, l, z) }
        }
    }
    /// a small stone rail on a bay window's roof
    fn low_rail(&mut self, w: &Wall, u0: f64, u1: f64, z: f64) {
        if !self.m.near() { self.skin(w, "Balus", u0, u1, -0.18, 0.0, z, z + 0.8, "fkt"); return }
        self.bx(w, "Trim", u0, u1, -0.22, 0.02, z + 0.68, z + 0.82, "");
        let k = rnd((u1 - u0) / 0.32).max(1);
        for q in 0..k { let u = u0 + (u1 - u0) * (q as f64 + 0.5) / k as f64; self.bx(w, "Trim", u - 0.07, u + 0.07, -0.17, -0.03, z, z + 0.68, "bt") }
        self.bx(w, "Trim", u0 - 0.1, u0 + 0.1, -0.24, 0.04, z, z + 0.92, "b"); self.bx(w, "Trim", u1 - 0.1, u1 + 0.1, -0.24, 0.04, z, z + 0.92, "b");
    }
    fn bay_faces(&mut self, r: &[V2; 4], mat: &str, z0: f64, z1: f64, f0: i32, f1: i32) {
        for k in 0..3 {
            let (w, l) = Wall::to(r[k], r[k + 1]);
            let n = if k == 1 && self.m.mid() { rnd(l / 1.25).max(1) } else { 1 };
            let g = if n > 1 { 0.2 } else { cl(l * 0.18, 0.14, 0.3) };
            let mut h = vec![];
            for f in f0..f1 {
                let z = zf(f);
                let (s, t) = if f == 0 { (1.6, 3.5) } else { (z + 0.8, z + 2.72) };
                let t = t.min(z1 - 0.22);
                if t < s + 0.9 { continue }
                for q in 0..n {
                    let (a, b) = (g * 0.7 + (l - g * 1.4) * q as f64 / n as f64, g * 0.7 + (l - g * 1.4) * (q + 1) as f64 / n as f64);
                    h.push(Hole { a: a + g / 2.0, b: b - g / 2.0, s, t, k: Pane::Sash });
                }
            }
            self.panel(&w, if self.m.l == 2 && mat == "Bay" { "BayF" } else { mat }, 0.0, l, z0, z1, &h, 0);
            if self.m.near() { for f in f0.max(1)..f1 { let z = zf(f); if z + 0.7 < z1 { self.q(&w, "BayD", 0.22, l - 0.22, 0.015, z + 0.24, z + 0.66) } } }
        }
    }
    /// The ground floor of a part of a wall.
    fn base(&mut self, w: &Wall, l: &Line, p: &Ft, front: bool) {
        let (len, c, gr) = (p.b - p.a, (p.a + p.b) / 2.0, self.gr);
        let bay = p.k == Kind::Bay || p.k == Kind::End;
        if bay && gr == 1 {
            let bw = if p.k == Kind::End { cl(len * 0.68, 2.3, 5.6).min(len - 0.7) } else { len - cl(len * 0.13, 0.25, 0.7) };
            for (a, b) in [(p.a, c - bw / 2.0), (c + bw / 2.0, p.b)] { self.panel(w, "Base", a, b, 0.0, GH, &[], 0); if self.m.mid() { self.bs(w, "Trim", a, b, 0.0, 0.1, PV, 0.75, "k", "ft") } }
            return;
        }
        if p.door {
            // up a few steps from a front garden, level with the pavement otherwise
            let s = if gr == 1 { if l.di == 0 && self.sh > 1 { 0.95 } else { 0.45 } } else { PV + 0.02 };
            let ww = cl(len * 0.6, 1.1, 1.6);
            let h = Hole { a: c - ww / 2.0, b: c + ww / 2.0, s, t: if gr == 1 { 3.72 } else { 3.3 }, k: Pane::Door };
            self.panel(w, "Base", p.a, p.b, 0.0, GH, &[h], 0);
            if self.m.l == 2 { self.q(w, "Door", h.a, h.b, 0.09, s, h.t - 0.7) }
            self.portal(w, &h, len);
            if s > 0.3 { let out = if l.di == 0 { if self.sh > 1 { self.fy - 0.12 } else { 1.4 } } else { 0.85 }; self.stoop(w, c, ww + 0.5, s, out) }
            let q = w.p(c, 0.0);
            self.ways.push((if l.di == 0 { 0 } else { 1 }, q));
            return;
        }
        if gr == 3 && front && l.di == 1 { // round arches along the side street
            let k = rnd(len / 2.7).max(1);
            let h: Vec<Hole> = (0..k).map(|i| { let (u, e) = (p.a + len * (i as f64 + 0.5) / k as f64, cl(len / k as f64 * 0.62, 0.9, 1.75) / 2.0); Hole { a: u - e, b: u + e, s: 0.95, t: 3.6, k: Pane::Arch } }).collect();
            return self.panel(w, "Base", p.a, p.b, 0.0, GH, &h, 1);
        }
        let h = if bay { let k = rnd(len / 2.4).max(1); (0..k).flat_map(|i| self.holes(&Ft { a: p.a + len * i as f64 / k as f64, b: p.a + len * (i + 1) as f64 / k as f64, k: Kind::Pair, door: false }, 0, 1, false, true)).collect() } else { self.holes(p, 0, 1, false, true) };
        self.panel(w, "Base", p.a, p.b, 0.0, GH, &h, 2);
        if self.m.mid() { self.bs(w, "Trim", p.a, p.b, 0.0, 0.1, PV, 0.75, "k", "ft") }
        if gr == 1 && front && l.di == 1 { let (a, b) = (w.at(p.a + 0.3, 0.5, PV), w.at(p.b - 0.3, 0.5, PV)); self.drift(a, b, 0.36, 0.8, "Green") }
    }
    /// The stone frame of a house door: pilasters, a carved gable over the arch, a lamp to each side.
    fn portal(&mut self, w: &Wall, h: &Hole, len: f64) {
        let (c, g) = ((h.a + h.b) / 2.0, ((h.b - h.a) / 2.0 + 0.62).min(len / 2.0 - 0.04));
        let under = self.gr == 3 && self.sh != 1 && w.o[1] < -0.5; // the porch is over it: a flat top, no gable
        let (zt, e) = (if under { GH - 0.22 } else { GH + 0.1 }, 0.34);
        for (a, b) in [(c - g, c - g + e), (c + g - e, c + g)] {
            self.bs(w, "Trim", a, b, 0.0, 0.3, PV, zt - 0.5, "k", "flr");
            if self.m.near() { self.bx(w, "Trim", a - 0.06, b + 0.06, 0.0, 0.38, PV, h.s.max(0.5) + 0.35, "k"); self.bx(w, "Trim", a - 0.06, b + 0.06, 0.0, 0.38, zt - 0.72, zt - 0.5, "k") }
        }
        self.bs(w, "Trim", c - g - 0.12, c + g + 0.12, 0.0, 0.46, zt - 0.5, zt - 0.22, "k", "flrt");
        if under { if self.m.near() { for s in [-1.0, 1.0] { let u = c + s * (g - e / 2.0); self.lamp(&w.at(u, 0.42, h.s + 1.9)) } } return }
        // a low gable over it: a face, and two stones leaning on each other
        let (za, zb, o, k) = (zt - 0.22, zt + 0.3, 0.32, 0.17);
        let g = g + 0.12;
        self.m.poly("Trim", &[w.at(c - g, o, za), w.at(c + g, o, za), w.at(c, o, zb)]);
        for s in [-1.0, 1.0] {
            let f = |t: f64, o: f64, up: f64| w.at(c + s * g * (1.0 - t), o, za + (zb - za) * t + up);
            let mut put = |v: [V3; 4]| { let mut v = v; if s < 0.0 { v.reverse() } self.m.poly("Trim", &v) };
            put([f(0.0, 0.5, k), f(0.0, 0.0, k), f(1.0, 0.0, k), f(1.0, 0.5, k)]);
            put([f(0.0, 0.5, 0.0), f(0.0, 0.5, k), f(1.0, 0.5, k), f(1.0, 0.5, 0.0)]);
            put([f(0.0, 0.0, 0.0), f(0.0, 0.0, k), f(0.0, 0.5, k), f(0.0, 0.5, 0.0)]);
            put([f(0.0, 0.0, 0.0), f(0.0, 0.5, 0.0), f(1.0, 0.5, 0.0), f(1.0, 0.0, 0.0)]);
        }
        if !self.m.near() { return }
        self.bx(w, "BayD", c - 0.17, c + 0.17, o, o + 0.08, za + 0.03, za + 0.36, "k");
        let g = g - 0.12;
        for s in [-1.0, 1.0] { let u = c + s * (g - e / 2.0); self.lamp(&w.at(u, 0.42, h.s + 1.9)) }
    }
    fn lamp(&mut self, c: &V3) {
        if !self.m.near() { return }
        let c = *c;
        self.m.bx("Glow", c[0] - 0.1, c[1] - 0.1, c[2], c[0] + 0.1, c[1] + 0.1, c[2] + 0.3, "");
        self.m.bx("Iron", c[0] - 0.13, c[1] - 0.13, c[2] + 0.3, c[0] + 0.13, c[1] + 0.13, c[2] + 0.36, "");
        self.m.bx("Iron", c[0] - 0.12, c[1] - 0.12, c[2] - 0.05, c[0] + 0.12, c[1] + 0.12, c[2], "");
    }
    /// Steps up to a door between stone sides.
    fn stoop(&mut self, w: &Wall, c: f64, ww: f64, z: f64, out: f64) {
        let n = rnd((z - PV) / 0.17).max(1);
        let (g, land) = (ww / 2.0, (out * 0.3).max(0.4));
        let tr = (out - land) / n as f64;
        if self.m.l == 2 { self.m.quad("Path", w.at(c - g, out, PV + 0.1), w.at(c + g, out, PV + 0.1), w.at(c + g, land, z), w.at(c - g, land, z)); return }
        for q in 0..n { let (o, zz) = (out - tr * q as f64, PV + (z - PV) * (q + 1) as f64 / n as f64); self.skin(w, "Path", c - g, c + g, if q + 1 == n { 0.0 } else { o - tr - 0.02 }, o, if q == 0 { 0.0 } else { zz - (z - PV) / n as f64 - 0.01 }, zz, "ft") }
        for s in [-1.0, 1.0] { // the sides: a block by the door, a lower one at the foot
            let u = c + s * (g + 0.15);
            self.bs(w, "Base", u - 0.15, u + 0.15, 0.0, land + tr * n as f64 * 0.45, PV, z + 0.35, "bk", "flr");
            self.bs(w, "Trim", u - 0.2, u + 0.2, 0.0, land + tr * n as f64 * 0.45 + 0.05, z + 0.35, z + 0.45, "k", "flrt");
            if n > 3 { self.bs(w, "Base", u - 0.15, u + 0.15, land + tr * n as f64 * 0.45, out, PV, z * 0.5 + 0.1, "bk", "flrt"); let p = w.at(u, out - 0.22, z * 0.5 + 0.1); self.urn(p, 1.0) }
        }
    }

    // ---------------------------------------------------------------- roofs
    /// flat pieces of roof of one height as whole bay rectangles
    fn rects(&self, f: i32) -> Vec<(i32, i32, i32, i32)> {
        let mut used = vec![false; (self.nx * self.ny) as usize];
        let at = |i: i32, j: i32| (i * self.ny + j) as usize;
        let mut out = vec![];
        for j in 0..self.ny {
            let mut i = 0;
            while i < self.nx {
                if self.hh(i, j) != f || used[at(i, j)] { i += 1; continue }
                let mut i1 = i;
                while i1 < self.nx && self.hh(i1, j) == f && !used[at(i1, j)] { i1 += 1 }
                let mut j1 = j + 1;
                while j1 < self.ny && (i..i1).all(|q| self.hh(q, j1) == f && !used[at(q, j1)]) { j1 += 1 }
                for q in i..i1 { for r in j..j1 { used[at(q, r)] = true } }
                out.push((i, i1, j, j1));
                i = i1;
            }
        }
        out
    }
    fn flat(&mut self, mat: &str, r: Box4, z: f64) { let [a, b, c, d] = r; self.m.quad_uv(mat, [a, b, z], [c, b, z], [c, d, z], [a, d, z], [[a, b], [c, b], [c, d], [a, d]], [0.0; 2]) }
    fn roofs(&mut self) {
        let mut hs = self.h.clone();
        hs.sort();
        hs.dedup();
        for f in hs { if f > 0 { for (i0, i1, j0, j1) in self.rects(f) {
            let (mut r, z) = ([self.xs[i0 as usize], self.ys[j0 as usize], self.xs[i1 as usize], self.ys[j1 as usize]], zf(f));
            if self.sh == 1 && j0 == 0 { // a wing under its tiles, and the terrace behind them
                let y = self.ys[self.eaves() as usize];
                self.wing([r[0], r[1], r[2], y], z);
                if y >= r[3] - 0.1 { continue }
                r[1] = y;
            }
            if !(self.sh == 3 && f == self.n && self.n > 2) { self.flat("Deck", r, z + 0.02) }
            // which sides are open to the air
            let open = [(i0..i1).any(|i| self.hh(i, j0 - 1) < f), (j0..j1).any(|j| self.hh(i1, j) < f), (i0..i1).any(|i| self.hh(i, j1) < f), (j0..j1).any(|j| self.hh(i0 - 1, j) < f)];
            if self.sh == 3 && f == self.n && self.n > 2 { self.crown_top(r, z); continue }
            // round the corner tower: the free roof beside it, and a planted terrace on the strip that is left
            if let (Some((south, s, one)), true) = (self.strip(), j0 == 0 && i1 == self.nx) {
                let o = open;
                self.deck(one, z + 0.02, if south { [false, o[1], o[2], o[3]] } else { [o[0], false, o[2], o[3]] });
                let attic = self.fronts.iter().find(|f| (f.0 == 0) == south).cloned().and_then(|f| self.loft_house(f.0, &f.2));
                match attic {
                    None => self.deck(s, z + 0.02, if south { [o[0], false, false, o[3]] } else { [false, o[1], o[2], false] }),
                    // to both sides of the attic
                    Some((u, h, _)) if south => { let c = s[0] + u; self.deck([s[0], s[1], c - h, s[3]], z + 0.02, [o[0], false, false, o[3]]); self.deck([c + h, s[1], s[2], s[3]], z + 0.02, [o[0], false, false, false]) }
                    Some((u, h, _)) => { let c = self.ys[1] + u; self.deck([s[0], s[1], s[2], c - h], z + 0.02, [false, o[1], false, false]); self.deck([s[0], c + h, s[2], s[3]], z + 0.02, [false, o[1], o[2], false]) }
                }
                continue;
            }
            self.deck(r, z + 0.02, open)
        } } }
        self.stacks()
    }
    /// A flat roof: handed over to the player's roof garden where it is wide enough, else a terrace of its own.
    fn deck(&mut self, r: Box4, z: f64, open: [bool; 4]) {
        if r[2] - r[0] < 9.8 || r[3] - r[1] < 9.8 { return self.terrace(r, z, open) }
        let g = open.map(|o| if o { 0.45 } else { 0.1 });
        self.info.trays.push(Tray { x0: r[0] + g[3], y0: r[1] + g[0], x1: r[2] - g[1], y1: r[3] - g[2], z })
    }
    /// chimneys on the parapets at the back
    fn stacks(&mut self) {
        let (x0, x1, y0, y1) = (self.xs[0], self.xs[self.nx as usize], self.ys[0], self.ys[self.ny as usize]);
        let (z, mut t) = (zf(self.n), Dice::at([x0, y1, 8.0]));
        match self.sh {
            1 => {
                let y = self.ys[self.jr as usize];
                for (x, k) in [(x0 + (x1 - x0) * t.u(0.18, 0.3), true), (x0 + (x1 - x0) * t.u(0.7, 0.82), x1 - x0 > 10.0)] { if k { self.chimney(x, y - 0.1, z, 2.6, true) } }
                let ye = self.ys[self.eaves() as usize] - 0.5;
                for (a, b) in self.wings.clone() { let c = (self.xs[a as usize] + self.xs[b as usize]) / 2.0; self.chimney(c, ye, zf(self.n - 1) + 0.6, 4.1, true) }
            }
            2 => { self.chimney(x0 + 0.1, y0 + (y1 - y0) * t.u(0.45, 0.6), z, 2.5, false); if y1 - y0 > 15.0 { self.chimney(x0 + 0.1, y0 + (y1 - y0) * t.u(0.75, 0.9), z, 2.5, false) } self.chimney(x0 + (x1 - x0) * 0.8, y1 - 0.1, z, 2.2, true) }
            _ if self.n > 2 => { let y = self.ys[self.crown.1 as usize]; self.chimney(x0 + 0.42, y + (y1 - y) * t.u(0.3, 0.5), zf(self.n - 1), 5.3, false) }
            _ => (),
        }
        self.info.trays.sort_by(|a, b| b.area().total_cmp(&a.area()));
    }
    /// A wing's tiled roof, its ridge toward the street, with a stepped gable at its end and dormers on its slopes.
    fn wing(&mut self, r: Box4, z: f64) {
        let [x0, y0, x1, y1] = r;
        let (c, half) = ((x0 + x1) / 2.0, (x1 - x0) / 2.0);
        let rise = cl(half * 0.95, 1.7, 3.5);
        let (e, ze) = (0.42, z - 0.42 * rise / half + 0.04);
        let (yf, zr) = (y0 + 0.3, z + rise + 0.04);
        for s in [-1.0, 1.0] {
            // three courses of tiles, one a shade off
            let k = self.m.pick(5, 3, 1);
            for q in 0..k {
                let (t0, t1) = (q as f64 / k as f64, (q + 1) as f64 / k as f64);
                let f = |t: f64| (c + s * (half + e) * (1.0 - t), ze + (zr - ze) * t);
                let ((xa, za), (xb, zb)) = (f(t0), f(t1));
                let mat = if q % 2 == 1 { "Roof2" } else { "Roof" };
                if s > 0.0 { self.m.quad(mat, [xa, yf, za], [xa, y1, za], [xb, y1, zb], [xb, yf, zb]) } else { self.m.quad(mat, [xa, y1, za], [xa, yf, za], [xb, yf, zb], [xb, y1, zb]) }
            }
        }
        // the back end: brick up to the ridge
        self.m.poly("Wall", &[[x1 + e, y1, ze], [x0 - e, y1, ze], [c, y1, zr]]);
        if self.m.mid() { self.m.bx("Roof2", c - 0.14, yf, zr - 0.08, c + 0.14, y1 + 0.05, zr + 0.12, "b") }
        let w = Wall::new([x0, y0], [1.0, 0.0]);
        self.gable(&w, x1 - x0, half, z, rise + 0.95);
        if half > 1.6 { self.oriel(&w, half, z + 0.75, cl(half * 0.42, 0.7, 1.5), cl(rise * 0.72, 1.3, 2.1)) }
        // dormers
        let n = rnd((y1 - yf) / 4.4).max(1);
        if half > 2.2 && y1 - yf > 3.0 { for s in [0, 1] {
            let w = if s == 0 { Wall::new([x1, yf], [0.0, 1.0]) } else { Wall::new([x0, y1], [0.0, -1.0]) };
            for q in 0..n { self.dormer(&w, (y1 - yf) * (q as f64 + 0.5) / n as f64, z + 0.55 * rise / half + 0.04, -0.55, rise / half, cl(half * 0.5, 1.2, 1.5)) }
        } }
    }
    /// A gable that climbs in steps, `c` its middle, `up` its height over z.
    fn gable(&mut self, w: &Wall, l: f64, half: f64, z: f64, up: f64) {
        let _ = l;
        let k = if half > 3.2 { 5 } else { 4 };
        let c = l / 2.0;
        if self.m.l == 2 { // from afar its steps are a slope
            let (h, z1) = (half * 0.32, z + up);
            let p = [[c - half, z], [c + half, z], [c + half, z + up * 0.2], [c + h, z1], [c - h, z1], [c - half, z + up * 0.2]];
            let f: Vec<V3> = p.iter().map(|q| w.at(q[0], 0.0, q[1])).collect();
            let b: Vec<V3> = p.iter().rev().map(|q| w.at(q[0], -0.42, q[1])).collect();
            self.m.poly("Wall", &f); self.m.poly("Wall", &b);
            for k in 1..5 { let (a, b, d) = (p[k], p[k + 1], 0.16); self.m.quad("Trim", w.at(a[0], 0.1, a[1]), w.at(a[0], -0.5, a[1]), w.at(b[0], -0.5, b[1]), w.at(b[0], 0.1, b[1])); if k > 1 { self.m.quad("Trim", w.at(b[0], 0.1, b[1] - 2.0 * d), w.at(a[0], 0.1, a[1] - 2.0 * d), w.at(a[0], 0.1, a[1]), w.at(b[0], 0.1, b[1])) } }
            return;
        }
        for q in 0..k {
            let f = |q: usize| half * q as f64 / k as f64 * 0.86;
            let sides = if self.m.l == 2 { "fkt" } else { "fklrt" };
            let (a, za, zb) = (f(q), z + up * q as f64 / k as f64, z + up * (q + 1) as f64 / k as f64);
            self.bs(w, "Wall", c - half + a, c + half - a, -0.42, 0.0, za, zb, "bt", "fklr");
            if q + 1 == k { self.bs(w, "Trim", c - half + a - 0.07, c + half - a + 0.07, -0.5, 0.1, zb, zb + 0.15, "", sides); continue }
            for (p, r) in [(c - half + a - 0.07, c - half + f(q + 1)), (c + half - f(q + 1), c + half - a + 0.07)] { self.bs(w, "Trim", p, r, -0.5, 0.1, zb, zb + 0.15, "", sides) }
        }
        let c0 = w.at(c, -0.2, z + up + 0.15);
        self.urn(c0, 1.3);
    }
    /// An arched window set on a gable in a stone frame.
    fn oriel(&mut self, w: &Wall, c: f64, z: f64, ww: f64, h: f64) {
        if self.m.l == 2 { self.q(w, "Trim", c - ww / 2.0 - 0.2, c + ww / 2.0 + 0.2, 0.04, z - 0.15, z + h); self.gl(w, "Glass", c - ww / 2.0, c + ww / 2.0, 0.09, z, z + h - 0.2); return }
        let (a, b, t, e) = (c - ww / 2.0, c + ww / 2.0, z + h, 0.24);
        let (p, q) = (self.arc(a, b, t), self.arc(a - e, b + e, t + e));
        let mut g = vec![[a, z], [b, z]]; g.extend(p.iter().rev());
        self.glass(w, "Glass", &g, 0.03);
        let f = |v: V2, o: f64| w.at(v[0], o, v[1]);
        for (p, q) in p.windows(2).zip(q.windows(2)) {
            self.m.quad("Trim", f(p[0], 0.14), f(p[1], 0.14), f(q[1], 0.14), f(q[0], 0.14));
            if self.m.near() { self.m.quad("Trim", f(q[0], 0.14), f(q[1], 0.14), f(q[1], 0.0), f(q[0], 0.0)); self.m.quad("Trim", f(p[0], 0.0), f(p[1], 0.0), f(p[1], 0.14), f(p[0], 0.14)) }
        }
        let sp = t - ww / 2.0;
        for (x0, x1) in [(a - e, a), (b, b + e)] { self.bs(w, "Trim", x0, x1, 0.0, 0.14, z, sp, "kbt", "f") }
        self.bs(w, "Trim", a - e - 0.08, b + e + 0.08, 0.0, 0.2, z - 0.18, z, "k", "ft");
        if self.m.near() { self.bx(w, "Frame", c - 0.05, c + 0.05, 0.03, 0.09, z, t, "kbt"); self.bx(w, "Frame", a, b, 0.03, 0.09, sp - 0.1, sp, "k") }
    }
    /// A dormer window standing out of a slope: `z` where its face meets the tiles, `o` how far in, `k` the slope.
    #[allow(clippy::too_many_arguments)]
    fn dormer(&mut self, w: &Wall, u: f64, z: f64, o: f64, k: f64, ww: f64) {
        let (h, e) = (1.35, ww * 0.42);
        let (a, b, back) = (u - ww / 2.0, u + ww / 2.0, o - h / k - 0.05);
        self.bs(w, "Trim", a, b, back, o, z - 0.15, z + h, "kbt", "flr");
        self.gl(w, "Glass", a + 0.2, b - 0.2, o + 0.03, z + 0.12, z + h - 0.1);
        if self.m.near() { self.bx(w, "Frame", a + 0.2, b - 0.2, o, o + 0.07, z + h * 0.5 - 0.04, z + h * 0.5 + 0.04, "k") }
        // its own little gable roof
        let (g, zt, rb) = (0.16, z + h, o - (h + e) / k - 0.1);
        let f = o + 0.18;
        self.m.poly("Trim", &[w.at(a, o + 0.01, zt), w.at(b, o + 0.01, zt), w.at(u, o + 0.01, zt + e)]);
        let lo = zt - g * e / (ww / 2.0);
        let zt = zt + 0.06;
        self.m.quad("Roof2", w.at(b + g, f, lo), w.at(b + g, back - 0.1, lo), w.at(u, rb, zt + e), w.at(u, f, zt + e));
        self.m.quad("Roof2", w.at(a - g, back - 0.1, lo), w.at(a - g, f, lo), w.at(u, f, zt + e), w.at(u, rb, zt + e));
        if self.m.near() { let d = 0.1; for (x, s) in [(b + g, 1.0), (a - g, -1.0)] { let p = [w.at(x, f, lo), w.at(u, f, zt + e), w.at(u, f, zt + e - d), w.at(x, f, lo - d)]; if s > 0.0 { self.m.poly("Trim", &p) } else { let mut p = p; p.reverse(); self.m.poly("Trim", &p) } } }
    }
    /// S3: tiles that lean back all round the top storey, a dormer to every bay.
    #[allow(clippy::too_many_arguments)]
    fn slope(&mut self, w: &Wall, u0: f64, u1: f64, e0: i32, e1: i32, z: f64) {
        let (lo, hi, h) = (0.24, -LEAN, FL - 0.05);
        let f = |o: f64, z: f64| [w.at(u0 - o * e0 as f64, o, z), w.at(u1 + o * e1 as f64, o, z)];
        // the gutter it stands on
        let [a, b] = f(lo + 0.1, z - 0.22); let [c, d] = f(lo + 0.1, z + 0.08); let [g, k] = f(-0.1, z + 0.08);
        self.m.quad("Trim", a, b, d, c); self.m.quad("Trim", c, d, k, g);
        if self.m.near() { let [e, i] = f(0.0, z - 0.22); self.m.quad("Trim", e, i, b, a) }
        let n = self.m.pick(5, 3, 1);
        for q in 0..n {
            let t = |k: usize| k as f64 / n as f64;
            let [a, b] = f(lo + (hi - lo) * t(q), z + 0.08 + h * t(q)); let [c, d] = f(lo + (hi - lo) * t(q + 1), z + 0.08 + h * t(q + 1));
            self.m.quad(if q % 2 == 1 { "Roof2" } else { "Roof" }, a, b, d, c);
        }
        // a stone curb round the deck
        let zt = z + h + 0.08;
        for (o0, o1, z0, z1) in [(hi + 0.12, hi + 0.12, zt - 0.05, zt + 0.32), (hi + 0.12, hi - 0.16, zt + 0.32, zt + 0.32)] { let [a, b] = f(o0, z0); let [c, d] = f(o1, z1); self.m.quad("Trim", a, b, d, c) }
        let [a, b] = f(hi - 0.16, zt - 0.05); let [c, d] = f(hi - 0.16, zt + 0.32); self.m.quad("Trim", b, a, c, d);
        let n = rnd((u1 - u0) / BAY).max(1);
        for q in 0..n { let u = u0 + (u1 - u0) * (q as f64 + 0.5) / n as f64; if u - u0 < 1.3 || u1 - u < 1.3 { if n > 1 { continue } } self.dormer(w, u, z + 0.5, 0.02, h / (lo - hi), 1.35) }
    }
    /// S3: the deck in the ring of slopes, with the brick house of the water tank on it.
    fn crown_top(&mut self, r: Box4, z: f64) {
        let k = LEAN;
        let r = [r[0] + k, r[1] + k, r[2] - k, r[3] - k];
        let z = z + 0.06;
        self.flat("Deck", r, z);
        let (l, d) = (r[2] - r[0], r[3] - r[1]);
        let s = cl(l.min(d) * 0.4, 2.0, 4.2).min(l.min(d) - 0.7).max(1.6);
        let (x, y) = (r[0] + 0.35, r[3] - 0.35 - s);
        self.tank(x, y, s, z);
        let y1 = y - 0.4;
        if l >= 9.4 && y1 - r[1] >= 9.2 { self.info.trays.push(Tray { x0: r[0] + 0.2, y0: r[1] + 0.2, x1: r[2] - 0.2, y1, z }); if r[2] - x - s > 1.8 { self.terrace([x + s + 0.2, y - 0.1, r[2], r[3]], z, [false; 4]) } }
        else {
            if y - r[1] > 1.4 { self.terrace([r[0], r[1], r[2], y - 0.1], z, [false; 4]) }
            if r[2] - x - s > 1.6 { self.terrace([x + s + 0.2, y - 0.1, r[2], r[3]], z, [false; 4]) }
        }
    }
    /// The water tank's house: brick, tall blind arches, a tiled hat.
    fn tank(&mut self, x: f64, y: f64, s: f64, z: f64) {
        let h = cl(s * 1.2, 3.0, 5.0);
        let p = rect(x, y, x + s, y + s);
        for k in 0..4 {
            let (w, l) = Wall::to(p[k], p[(k + 1) % 4]);
            let n = if s > 3.4 { 2 } else { 1 };
            let e = l / n as f64 * if n == 2 { 0.46 } else { 0.4 };
            let hs: Vec<Hole> = (0..n).map(|i| { let c = l * (i as f64 + 0.5) / n as f64; Hole { a: c - e / 2.0, b: c + e / 2.0, s: z + 0.7, t: z + h - 0.75, k: Pane::Arch } }).collect();
            self.panel(&w, "Wall", 0.0, l, z - 0.05, z + h, &hs, 1);
            let (a, b) = B::ends(k, 0.0, l, 1, 1, 0.3, 0.0);
            self.bs(&w, "Trim", a, b, 0.0, 0.3, z + h - 0.3, z + h, "k", "ft");
            if self.m.near() { self.corbels(&w, 0.2, l - 0.2, z + h - 0.6, z + h - 0.3, 0.18) }
        }
        let q = 0.34;
        let (c, zt) = ([x + s / 2.0, y + s / 2.0], z + h);
        self.hat(&rect(x - q, y - q, x + s + q, y + s + q), c, zt, s * 0.95, &SPIRE);
    }
    /// A tiled hat over a ring, with a finial. `prof` its outline: how far out (1 the ring, 0 the middle), how high (1 the tip).
    fn hat(&mut self, ring: &[V2], c: V2, z: f64, h: f64, prof: &[V2; 6]) {
        let pick: &[usize] = self.m.pick(&[0, 1, 2, 3, 4, 5], &[0, 1, 3, 5], &[0, 1, 3, 5]);
        let at_ = |q: usize| -> Vec<V2> { ring.iter().map(|p| lerp2(c, *p, prof[q][0])).collect() };
        for (q, k) in pick.windows(2).enumerate() {
            let (a, b, za, zb) = (at_(k[0]), at_(k[1]), z + h * prof[k[0]][1], z + h * prof[k[1]][1]);
            let mat = if q % 2 == 1 { "Roof2" } else { "Roof" };
            if k[1] < 5 { self.m.loft(mat, &a, &b, za, zb) } else { for i in 0..a.len() { let j = (i + 1) % a.len(); self.m.poly(mat, &[at(a[i], za), at(a[j], za), at(c, zb)]) } }
        }
        if self.m.near() { let r: Vec<V3> = ring.iter().rev().map(|p| at(*p, z)).collect(); self.m.poly("Trim", &r) }
        if self.m.mid() { self.m.loft("Trim", &ngon(c[0], c[1], 0.2, 4, 0.5), &ngon(c[0], c[1], 0.06, 4, 0.5), z + h - 0.25, z + h + 1.3) }
    }
    /// S2: the round or eight sided tower on the corner, one storey over the parapet, under a tiled hat.
    fn corner(&mut self) {
        let Some((c, a, k, e)) = self.tower else { return };
        let (n, r) = (self.n, a / (PI / k as f64).cos());
        let ring = |r: f64| -> Vec<V2> { ngon(c[0], c[1], r, k, 0.5) };
        let p = ring(r);
        let (x1, y0) = (self.xs[self.nx as usize], self.ys[0]);
        let (zr, zt) = (zf(n), zf(n) + cl(2.6 + 0.3 * n as f64, 3.4, 5.4));
        for i in 0..k {
            let (w, l) = Wall::to(p[i], p[(i + 1) % k]);
            let out = |q: V2| q[0] > x1 + 0.01 || q[1] < y0 - 0.01 || (q[0] - c[0]) - (q[1] - c[1]) > a;
            let (o0, o1) = (out(p[i]), out(p[(i + 1) % k]));
            let ww = cl(l * 0.62, 0.7, 1.3);
            let (u0, u1) = (l / 2.0 - ww / 2.0, l / 2.0 + ww / 2.0);
            if o0 || o1 {
                let whole = o0 && o1;
                let mut h = vec![];
                // a facet that runs into the wall has its window in the part that shows
                let show: Vec<f64> = (0..=40).map(|q| l * q as f64 / 40.0).filter(|u| { let q = w.p(*u, 0.0); q[0] > x1 + 0.05 || q[1] < y0 - 0.05 }).collect();
                let (s0, s1) = if whole { (0.0, l) } else { (show.first().copied().unwrap_or(0.0), show.last().copied().unwrap_or(0.0)) };
                let sw = cl((s1 - s0) * 0.62, 0.0, 1.3);
                let (v0, v1) = if whole { (u0, u1) } else { ((s0 + s1 - sw) / 2.0, (s0 + s1 + sw) / 2.0) };
                let win = v1 - v0 > 0.5;
                if win { for f in 1..n { let z = zf(f); h.push(Hole { a: v0, b: v1, s: z + 0.8, t: z + 2.7, k: Pane::Sash }) } }
                self.panel(&w, "Bay", 0.0, l, GH, zr + 0.25, &h, 0);
                if self.m.near() && win { for f in 1..n { let z = zf(f); self.q(&w, "BayD", v0 - 0.06, v1 + 0.06, 0.015, z + 0.24, z + 0.62) } }
                // the ground
                let shop = self.gr == 2 && whole;
                let door = whole && self.gr == 2 && w.o[0] > 0.6 && w.o[1] < -0.3;
                if shop {
                    let h = if door { Hole { a: u0, b: u1, s: PV + 0.02, t: 2.75, k: Pane::Door } } else { Hole { a: 0.18, b: l - 0.18, s: 0.75, t: 2.95, k: Pane::Sash } };
                    self.panel(&w, "Base", 0.0, l, 0.0, GH, &[h], 0);
                    if door { self.ways.push((2, w.p(l / 2.0, 0.0))) }
                    self.bs(&w, "Door", 0.06, l - 0.06, 0.0, 0.1, 3.12, 3.8, "k", "f");
                    if l > 2.1 { self.board(&w, l / 2.0, 3.46, l - 0.4, 0.5, 0.13) }
                } else {
                    let h = [Hole { a: v0, b: v1, s: 1.6, t: 3.5, k: Pane::Sash }];
                    self.panel(&w, "Base", 0.0, l, 0.0, GH, if win { &h } else { &[] }, 2);
                }
            }
            // the room at the top looks all round
            self.panel(&w, "Bay", 0.0, l, zr + 0.25, zt, &[Hole { a: u0, b: u1, s: zr + 1.3, t: zt - 0.5, k: Pane::Arch }], 0);
        }
        let near = self.m.near();
        for f in 1..=n + 1 {
            let (z, h, o) = if f == n + 1 { (zt - 0.05, 0.35, 0.34) } else if f == n || f == 1 { (zf(f) - 0.3, 0.42, 0.22) } else { (zf(f) - 0.08, 0.22, 0.1) };
            if self.m.mid() || f >= n { let q = ring(r + o); self.m.prism("Trim", &q, z, z + h, Some("Trim"), if near { Some("Trim") } else { None }) }
        }
        let q = ring(r + 0.42);
        if k == 8 { self.hat(&q, c, zt + 0.3, a * 2.35, &SPIRE) } else { self.hat(&q, c, zt + 0.3, a * 1.5, &DOME) }
        // the parapet climbs to it in two steps on both streets
        let tw = 2.0 * a - 0.75;
        for (w, s, l) in [(Wall::new([x1 - tw + e, y0], [1.0, 0.0]), -1.0, x1 - tw - self.xs[0]), (Wall::new([x1, y0 + tw - e], [0.0, 1.0]), 1.0, self.ys[self.ny as usize] - y0 - tw)] {
            let g = cl(l * 0.2, 0.9, 1.7);
            for (b, a0, h) in [(g, -0.1, 1.7), (2.0 * g, g, 0.85)] {
                let (u0, u1): (f64, f64) = if s < 0.0 { (-b, -a0) } else { (a0, b) };
                let z = zr + PAR + 0.17;
                self.bs(&w, "Wall", u0, u1, -0.36, 0.04, z, z + h - 0.17, "bt", "fklr");
                self.bs(&w, "Trim", u0 - 0.08, u1 + 0.08, -0.44, 0.13, z + h - 0.17, z + h, "", "fklrt");
            }
        }
    }
    /// a blank board for a name, its face `o` out of the wall
    #[allow(clippy::too_many_arguments)]
    fn board(&mut self, w: &Wall, u: f64, z: f64, l: f64, h: f64, o: f64) {
        self.q(w, "Sign", u - l / 2.0, u + l / 2.0, o, z - h / 2.0, z + h / 2.0);
        if l < 1.6 || h < 0.35 { return }
        let p = w.at(u, o, z);
        self.info.boards.push(Board { x: p[0], y: p[1], z, face: w.o[1].atan2(w.o[0]), w: l, h });
    }
    fn chimney(&mut self, x: f64, y: f64, z: f64, h: f64, along: bool) {
        let (a, b) = if along { (0.75, 0.36) } else { (0.36, 0.75) };
        self.m.bx("Wall", x - a, y - b, z, x + a, y + b, z + h, "bt");
        self.m.bx("Trim", x - a - 0.1, y - b - 0.1, z + h, x + a + 0.1, y + b + 0.1, z + h + 0.18, "");
        if !self.m.near() { return }
        for q in [-0.42, 0.0, 0.42] { let (u, v) = if along { (x + q, y) } else { (x, y + q) }; self.m.prism("Pot", &ngon(u, v, 0.14, 6, 0.0), z + h + 0.18, z + h + 0.75, Some("Iron"), None) }
    }
    /// A flat roof or a terrace people use: planters along its open edges, then what there is room for.
    fn terrace(&mut self, r: Box4, z: f64, open: [bool; 4]) {
        let mut t = Dice::at([r[0], r[1], z]);
        self.flat("Terr", r, z + 0.03);
        let g = 0.42; // clear of the parapet
        let b = 0.62;
        let q = open.map(|o| if o { g } else { 0.15 });
        let (a0, b0, a1, b1) = (r[0] + q[3], r[1] + q[0], r[2] - q[1], r[3] - q[2]);
        if a1 - a0 < 0.9 || b1 - b0 < 0.9 { return }
        let mut bed = |s: &mut Self, e: Box4| {
            let along = e[2] - e[0] > e[3] - e[1];
            let l = (e[2] - e[0]).max(e[3] - e[1]);
            if l < 0.8 { return }
            if s.m.mid() { s.m.bx("Wood", e[0], e[1], z, e[2], e[3], z + 0.45, "bt") }
            if s.m.mid() { s.flat("Soil", e, z + 0.43) }
            let n = rnd(l / 2.8).max(1);
            let far = s.m.l == 2 && n > 2; // from afar one hedge
            for k in 0..n {
                let (t0, t1) = if far { (0.06, l - 0.06) } else { (l * k as f64 / n as f64 + 0.06, l * (k + 1) as f64 / n as f64 - 0.06) };
                let m = t.of(&["Green", "Green", "Green2", "Bloom"]);
                let h = t.u(0.45, 0.9);
                let (p, q) = if along { let y = (e[1] + e[3]) / 2.0; ([e[0] + t0, y, z + 0.4], [e[0] + t1, y, z + 0.4]) } else { let x = (e[0] + e[2]) / 2.0; ([x, e[1] + t0, z + 0.4], [x, e[1] + t1, z + 0.4]) };
                if far && k + 1 < n { continue }
                let (m, h) = if far { ("Green", 0.65) } else { (m, h) };
                if s.m.l == 2 { s.drift([p[0], p[1], z], [q[0], q[1], z], b * 0.52, h + 0.4, m) } else { s.drift(p, q, b * 0.52, h, m) }
            }
        };
        let deep = b1 - b0 > 1.5;
        let wide = a1 - a0 > 1.5;
        if open[0] && deep { bed(self, [a0, b0, a1, b0 + b]) }
        if open[1] && wide { bed(self, [a1 - b, b0 + if open[0] && deep { b + 0.1 } else { 0.0 }, a1, b1]) }
        if open[2] && b1 - b0 > 5.0 { bed(self, [a0, b1 - b, a1 - if open[1] { b + 0.1 } else { 0.0 }, b1]) }
        if open[3] && a1 - a0 > 5.0 { bed(self, [a0, b0 + if open[0] { b + 0.1 } else { 0.0 }, a0 + b, b1 - if open[2] { b + 0.1 } else { 0.0 }]) }
        // what is left
        let k = 0.3;
        let (x0, y0, x1, y1) = (a0 + if open[3] && a1 - a0 > 5.0 { b + k } else { k }, b0 + if open[0] && deep { b + k } else { k }, a1 - if open[1] && wide { b + k } else { k }, b1 - if open[2] && b1 - b0 > 5.0 { b + k } else { k });
        let (l, d) = (x1 - x0, y1 - y0);
        if l < 0.7 || d < 0.7 { return }
        let along = l > d;
        let (len, wide) = (l.max(d), l.min(d));
        let n = rnd(len / 3.4).max(1);
        let first = t.n(4);
        for q in 0..n {
            let (t0, t1) = (len * q as f64 / n as f64, len * (q + 1) as f64 / n as f64);
            let e = if along { [x0 + t0, y0, x0 + t1, y1] } else { [x0, y0 + t0, x1, y0 + t1] };
            let (cx, cy) = ((e[0] + e[2]) / 2.0, (e[1] + e[3]) / 2.0);
            match (first + q) % 4 {
                0 if wide > 2.2 => self.pergola([e[0] + 0.2, e[1] + 0.2, e[2] - 0.2, e[3] - 0.2], z + 0.03),
                1 | 3 if wide > 1.5 => self.tree(cx, cy, z + 0.03, cl(wide * 0.32, 0.55, 0.85), true),
                2 if wide > 2.0 => { let s = 0.2; self.m.bx("Wood", e[0] + s, e[1] + s, z, e[2] - s, e[3] - s, z + 0.3, "bt"); self.flat("Lawn", [e[0] + s, e[1] + s, e[2] - s, e[3] - s], z + 0.31); let c = t.of(&["Green", "Green2"]); self.blob([cx, cy, z + 0.3], 0.6, 0.8, c) }
                _ => self.table(cx, cy, z + 0.03, wide > 1.7),
            }
        }
    }
    fn pergola(&mut self, r: Box4, z: f64) {
        let [a, b, c, d] = r;
        if c - a < 1.0 || d - b < 1.0 { return }
        let h = 2.4;
        if self.m.l == 2 { for q in 0..2 { let y = b + (d - b) * (q as f64 + 0.5) / 2.0; self.flat("Wood", [a, y - 0.3, c, y + 0.3], z + h) } return }
        let n = rnd((c - a) / 0.5).max(3);
        for q in 0..=n { let x = a + (c - a) * q as f64 / n as f64; if self.m.near() { self.m.bx("Wood", x - 0.05, b - 0.15, z + h, x + 0.05, d + 0.15, z + h + 0.15, "") } else { self.flat("Wood", [x - 0.07, b - 0.15, x + 0.07, d + 0.15], z + h + 0.15) } }
        for y in [b, d] { self.m.bx("Wood", a - 0.15, y - 0.07, z + h - 0.18, c + 0.15, y + 0.07, z + h, ""); for x in [a, c] { if self.m.near() { self.m.bx("Wood", x - 0.07, y - 0.07, z, x + 0.07, y + 0.07, z + h - 0.18, "bt") } } }
        let y = (b + d) / 2.0;
        self.drift([a + 0.2, d - 0.1, z + h + 0.1], [c - (c - a) * 0.4, d - 0.1, z + h + 0.1], 0.32, 0.3, "Green2");
        if self.m.near() { self.m.bx("Wood", a + 0.5, y - 0.3, z + 0.68, c - 0.5, y + 0.3, z + 0.75, ""); for s in [-0.55, 0.55] { self.m.bx("Wood", a + 0.5, y + s - 0.13, z + 0.38, c - 0.5, y + s + 0.13, z + 0.44, "") } }
    }
    /// a round table with two chairs, sometimes under a parasol
    fn table(&mut self, x: f64, y: f64, z: f64, shade: bool) {
        let mut t = Dice::at([x, y, z]);
        if shade && t.f() < 0.75 {
            let (r, m) = (1.15, t.of(&["Cloth", "Cloth2"]));
            let p = ngon(x, y, r, self.m.pick(8, 6, 4), 0.5);
            for i in 0..p.len() { let j = (i + 1) % p.len(); self.m.poly(m, &[at(p[i], z + 2.05), at(p[j], z + 2.05), [x, y, z + 2.5]]); if self.m.mid() { self.m.poly(m, &[at(p[j], z + 2.05), at(p[i], z + 2.05), [x, y, z + 2.49]]) } }
            if self.m.near() { self.m.bx("Iron", x - 0.03, y - 0.03, z, x + 0.03, y + 0.03, z + 2.5, "bt") }
        }
        if !self.m.near() { return }
        self.m.prism("Trim", &ngon(x, y, 0.4, 8, 0.0), z + 0.68, z + 0.73, Some("Trim"), Some("Trim"));
        for s in [-1.0, 1.0] { let q = x + s * 0.75; self.m.bx("Wood", q - 0.2, y - 0.2, z + 0.38, q + 0.2, y + 0.2, z + 0.44, ""); self.m.bx("Wood", q + s * 0.17 - 0.03, y - 0.2, z + 0.44, q + s * 0.17 + 0.03, y + 0.2, z + 0.85, "b"); for (a, b) in [(-0.17, -0.17), (0.17, -0.17), (0.17, 0.17), (-0.17, 0.17)] { self.m.bx("Iron", q + a - 0.02, y + b - 0.02, z, q + a + 0.02, y + b + 0.02, z + 0.38, "bt") } }
    }
    /// A small tree, in the ground or in a tub: a trunk and two uneven crowns.
    fn tree(&mut self, x: f64, y: f64, z: f64, s: f64, tub: bool) {
        let mut t = Dice::at([x, y, z]);
        let mat = t.of(&["Green", "Green", "Green2"]);
        let z0 = if tub { z + 0.5 } else { z } - if self.m.l == 2 { 0.7 * s } else { 0.0 };
        if tub && self.m.mid() { self.m.bx("Wood", x - 0.4, y - 0.4, z, x + 0.4, y + 0.4, z + 0.55, if self.m.near() { "bt" } else { "b" }); if self.m.near() { self.flat("Soil", [x - 0.4, y - 0.4, x + 0.4, y + 0.4], z + 0.52) } }
        if self.m.near() { let g = 0.09 * s.max(0.8); self.m.bx("Wood", x - g, y - g, z, x + g, y + g, z0 + 1.7 * s, "bt") }
        let (n, a) = (self.m.pick(7, 5, 4), t.u(0.0, 2.0 * PI));
        let rings: &[V2] = if self.m.l == 2 { &[[1.0, 0.16], [0.72, 0.9]] } else { &[[0.4, 0.0], [0.95, 0.24], [0.94, 0.6], [0.45, 0.95]] };
        for (dx, dy, r, up) in [(0.0, 0.0, 1.3, 1.25), (a.cos() * 0.8, a.sin() * 0.8, 0.86, 1.1)] {
            if !self.m.near() && dx != 0.0 { return }
            let g = r * s * if self.m.near() { 1.0 } else { 1.14 };
            let ring: Vec<Vec<V3>> = rings.iter().enumerate().map(|(k, [f, q])| (0..n).map(|i| {
                let b = 2.0 * PI * i as f64 / n as f64 + k as f64 * 0.5 + a;
                [x + dx * s + b.cos() * g * f * t.u(0.88, 1.12), y + dy * s + b.sin() * g * f * t.u(0.88, 1.12), z0 + s * (up + 1.7 * r * q)]
            }).collect()).collect();
            if self.m.near() { let u: Vec<V3> = ring[0].iter().rev().copied().collect(); self.m.poly(mat, &u) }
            for p in ring.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, p[0][i], p[0][j], p[1][j], p[1][i]) } }
            self.m.poly(mat, &ring[ring.len() - 1]);
        }
    }

    // ---------------------------------------------------------------- the street
    fn street(&mut self) {
        let (w, d) = (self.w / 2.0, self.d / 2.0);
        self.m.prism("Pave", &rect(-w, -d, w, d), 0.0, PV, Some("Pave"), None);
        if self.sh == 1 { self.courts() }
        if self.sh == 2 && self.jr > 0 {
            let i0 = (0..self.nx).find(|i| self.hh(*i, self.ny - 1) == 0).unwrap_or(0);
            let i1 = (i0..self.nx).find(|i| self.hh(*i, self.ny - 1) > 0).unwrap_or(self.nx);
            self.yard([self.xs[i0 as usize], self.ys[self.jr as usize], self.xs[i1 as usize], d]);
        }
        match self.gr { 1 => self.front_garden(), 2 => self.shops(), _ => self.porch() }
    }
    fn courts(&mut self) {
        let d = self.d / 2.0;
        let (yb, yr) = (self.ys[self.jc as usize], self.ys[self.jr as usize]);
        let mut gaps: Vec<(f64, f64)> = self.wings.windows(2).map(|q| (self.xs[q[0].1 as usize], self.xs[q[1].0 as usize])).collect();
        if self.one { gaps.push((self.xs[self.wings[0].1 as usize], self.w / 2.0)) }
        for (a, b) in gaps {
            self.court([a, if self.gr == 3 { self.ys[0] } else { -d }, b, yb]);
            if self.jr < self.ny { self.yard([a, yr, b, d]) }
        }
    }
    /// The planted court: a path to the house door, hedges, lawns, trees, a fountain if there is room.
    fn court(&mut self, r: Box4) {
        let [x0, y0, x1, y1] = r;
        // the door stands in the bay nearest the middle
        let row: Vec<f64> = (0..self.nx as usize).map(|i| (self.xs[i] + self.xs[i + 1]) / 2.0).filter(|x| *x > x0 && *x < x1).collect();
        let mid = (x0 + self.xs[self.nx as usize].min(x1)) / 2.0;
        let c = row.iter().copied().min_by(|a, b| (a - mid).abs().total_cmp(&(b - mid).abs())).unwrap_or(mid);
        let g = cl((x1 - x0) * 0.14, 0.6, 1.1);
        let front = y0 + if self.gr == 3 { 0.0 } else { 0.55 };
        self.flat("Path", [c - g, y0, c + g, y1], PV + 0.05);
        self.flat("Path", [x0, y1 - 1.5, x1, y1], PV + 0.045);
        let round = x1 - x0 > 7.0 && y1 - y0 > 9.0;
        let yc = y0 + (y1 - y0) * 0.48;
        if round {
            let k = self.m.pick(16, 10, 6);
            let p: Vec<V3> = ngon(c, yc, 2.3, k, 0.5).iter().map(|p| at(*p, PV + 0.13)).collect();
            self.m.poly("Path", &p);
            let (o, i) = (ngon(c, yc, 1.25, k, 0.5), ngon(c, yc, 1.0, k, 0.5));
            self.m.prism("Trim", &o, PV, PV + 0.6, Some("Trim"), None);
            let p: Vec<V3> = i.iter().map(|p| at(*p, PV + 0.62)).collect();
            self.m.poly("Water", &p);
            if self.m.near() { self.m.prism("Trim", &ngon(c, yc, 0.2, 8, 0.0), PV + 0.6, PV + 1.3, None, None); self.m.loft("Trim", &ngon(c, yc, 0.2, 8, 0.0), &ngon(c, yc, 0.6, 8, 0.0), PV + 1.3, PV + 1.5); self.m.prism("Water", &ngon(c, yc, 0.6, 8, 0.0), PV + 1.5, PV + 1.52, Some("Water"), None) }
        }
        for (a, b, s) in [(x0, c - g - 0.08, -1.0), (c + g + 0.08, x1, 1.0)] {
            if b - a < 0.5 { continue }
            let (ya, yb) = (front, y1 - 1.55);
            if yb - ya < 0.8 { continue }
            self.flat("Lawn", [a, ya, b, yb], PV + 0.09);
            // hedges along the path and under the walls
            let h = 0.24;
            let xp = if s < 0.0 { b - h } else { a + h };
            let span = if round { vec![(ya + 0.2, yc - 2.2), (yc + 2.2, yb - 0.1)] } else { vec![(ya + 0.2, yb - 0.1)] };
            for (p, q) in span { if q - p > 0.6 { self.drift([xp, p, PV + 0.08], [xp, q, PV + 0.08], h, 0.6, "Green") } }
            if b - a > 1.7 { let xw = if s < 0.0 { a + 0.4 } else { b - 0.4 }; let mut t = Dice::at([xw, ya, 1.0]); let m = t.of(&["Green2", "Bloom", "Green"]); self.drift([xw, ya + 0.3, PV + 0.08], [xw, yb - 0.1, PV + 0.08], 0.36, 0.8, m) }
            let n = rnd((yb - ya) / 4.6).max(1);
            for q in 0..n {
                let mut t = Dice::at([a, ya + q as f64, 2.0]);
                let y = ya + (yb - ya) * (q as f64 + t.u(0.35, 0.65)) / n as f64;
                let sz = cl((b - a) * 0.4, 0.62, 1.5) * t.u(0.88, 1.1);
                self.tree((a + b) / 2.0 + s * 0.1, y, PV + 0.05, sz, false);
            }
            if self.m.near() { let y = ya + (yb - ya) * if round { 0.16 } else { 0.5 }; let x = c + s * (g + 0.35); self.m.bx("Iron", x - 0.05, y - 0.05, PV, x + 0.05, y + 0.05, PV + 2.5, "bt"); self.lamp(&[x, y, PV + 2.5]) }
        }
        if self.gr == 3 { return }
        // the gate: two brick piers with lamps, an iron rail on a low wall to both sides
        let w = Wall::new([x0, y0 + 0.35], [1.0, 0.0]);
        let (u, l) = (c - x0, x1 - x0);
        for s in [-1.0, 1.0] {
            let v = u + s * (g + 0.42);
            self.m.obox("Wall", w.at(v, 0.0, 0.0), [1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0], 0.62, 0.62, 2.5, "bt");
            self.m.obox("Trim", w.at(v, 0.0, 2.5), [1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0], 0.82, 0.82, 0.2, "");
            self.lamp(&w.at(v, 0.0, 2.75));
        }
        self.fence(&w, 0.0, u - g - 0.73);
        self.fence(&w, u + g + 0.73, l - if self.one { 0.3 } else { 0.0 });
        if self.one { self.m.bx("Wall", x1 - 0.3, y0 + 0.2, 0.0, x1 - 0.02, y1 + 0.02, 1.9, if self.m.l == 2 { "b" } else { "bt" }); self.m.bx("Trim", x1 - 0.36, y0 + 0.14, 1.9, x1 + 0.04, y1 + 0.02, 2.05, ""); }
    }
    /// an iron rail on a low stone wall, a hedge behind it
    fn fence(&mut self, w: &Wall, a: f64, b: f64) {
        if b - a < 0.3 { return }
        self.bs(w, "Trim", a, b, -0.14, 0.14, 0.0, 0.5, "b", "fkt");
        if self.m.l > 0 { if self.m.l == 1 { self.q(w, "Iron", a, b, 0.0, 1.2, 1.32); self.q(w, "Iron", b, a, 0.0, 1.2, 1.32) } return }
        for z in [0.62, 1.2] { self.bx(w, "Iron", a, b, -0.03, 0.03, z, z + 0.05, "") }
        let n = rnd((b - a) / 0.22).max(1);
        for q in 0..=n { let u = a + 0.02 + (b - a - 0.04) * q as f64 / n as f64; self.bx(w, "Iron", u - 0.014, u + 0.014, 0.0, 0.0, 0.5, 1.36, "btlr") }
    }
    /// a garden behind the house
    fn yard(&mut self, r: Box4) {
        let [x0, y0, x1, y1] = r;
        self.flat("Path", [x0, y0, x1, y0 + 1.4], PV + 0.045);
        let e = [x0 + 0.5, y0 + 1.5, x1 - 0.5, y1 - 0.5];
        if e[2] - e[0] < 1.0 || e[3] - e[1] < 1.0 { return }
        self.flat("Lawn", e, PV + 0.08);
        for x in [e[0], e[2]] { self.drift([x, e[1], PV + 0.05], [x, e[3], PV + 0.05], 0.4, 0.8, "Green") }
        let n = rnd((e[3] - e[1]) / 5.0).max(1);
        for q in 0..n { let mut t = Dice::at([x0, y0 + q as f64, 3.0]); let (x, s) = (e[0] + (e[2] - e[0]) * t.u(0.35, 0.65), t.u(1.1, 1.5)); self.tree(x, e[1] + (e[3] - e[1]) * (q as f64 + 0.5) / n as f64, PV + 0.05, cl((e[2] - e[0]) * 0.33, 0.7, s), false) }
    }
    /// GROUND 1: a rail along the pavement, hedges and flowers behind it, a gap for the steps to the door.
    fn front_garden(&mut self) {
        let (w, d) = (self.w / 2.0, self.d / 2.0);
        let y0 = self.ys[0];
        let wl = Wall::new([-w, -d + 0.35], [1.0, 0.0]);
        // the stretches between the courts and the steps
        let mut free: Vec<(f64, f64)> = vec![];
        if self.sh == 1 { for (i, (a, b)) in self.wings.clone().into_iter().enumerate() { free.push((if i == 0 { -w + 0.15 } else { self.xs[a as usize] }, if i + 1 == self.wings.len() && !self.one { w - 0.15 } else { self.xs[b as usize] })) } }
        else {
            let c = self.fronts.iter().find(|f| f.0 == 0).and_then(|f| f.2.iter().find(|p| p.door).map(|p| f.1.at((p.a + p.b) / 2.0, 0.0, 0.0)[0]));
            match c { Some(c) => { free.push((-w + 0.15, c - 1.45)); free.push((c + 1.45, w - 0.15)) } None => free.push((-w + 0.15, w - 0.15)) }
        }
        for (a, b) in free {
            if b - a < 0.5 { continue }
            self.fence(&wl, a + w, b + w);
            let (ya, yb) = (-d + 0.55, y0 - 0.02);
            self.flat("Lawn", [a, ya, b, yb], PV + 0.09);
            let mut t = Dice::at([a, ya, 4.0]);
            self.drift([a + 0.1, ya + 0.32, PV + 0.05], [b - 0.1, ya + 0.32, PV + 0.05], 0.3, 0.85, "Green");
            let n = rnd((b - a) / 1.7).max(1);
            if yb - ya > 1.2 { for q in 0..n { let (x, r) = (a + (b - a) * (q as f64 + t.u(0.3, 0.7)) / n as f64, t.u(0.32, 0.5)); let m = t.of(&["Green2", "Bloom", "Green"]); if self.m.mid() { self.blob([x, ya + 0.95, PV + 0.05], r, r * 1.5, m) } } }
        }
    }
    /// how far the shops run along the side street: whole parts of the wall, about two fifths of it
    fn side_shops(parts: &[Ft]) -> f64 {
        let l = parts.last().map_or(0.0, |p| p.b);
        let mut e = 0.0;
        for p in parts { if p.door || p.b > 17.0 || (p.b > l * 0.62 && e > 0.0) { break } e = p.b; if e > l * 0.36 { break } }
        e
    }
    /// GROUND 2: shop fronts of stone and iron along the street, the house door between them.
    fn shops(&mut self) {
        for (di, w, parts) in self.fronts.clone() {
            let len = parts.last().map_or(0.0, |p| p.b);
            if di == 1 { let e = B::side_shops(&parts); if e > 2.0 { self.shop_row(&w, -self.tower.map_or(0.0, |t| t.3), e, self.tower.is_some(), true) } continue }
            let mut a = 0.0;
            let right = self.sh == 3 || (self.sh == 1 && !self.one && (w.a[0] + len - self.xs[self.nx as usize]).abs() < 0.01);
            for p in parts.iter().filter(|p| p.door) { if p.a - a > 1.2 { self.shop_row(&w, a, p.a, true, true) } a = p.b }
            let e = len + self.tower.map_or(if right && self.east { OUT } else { 0.0 }, |t| t.3);
            if e - a > 1.2 { self.shop_row(&w, a, e, true, true) }
        }
    }
    fn shop_row(&mut self, w: &Wall, a: f64, b: f64, left: bool, right: bool) {
        let l = b - a;
        let n = rnd(l / 3.7).max(1);
        let (o, near) = (OUT, self.m.near());
        // piers of stone, a cornice under the bay windows
        for (u, s, ok) in [(a, "l", left), (b, "r", right)] { if ok { self.skin(w, "Base", u, u, 0.0, o, 0.0, GH - 0.1, s) } }
        self.bs(w, "Trim", a - if left { 0.1 } else { 0.0 }, b + if right { 0.1 } else { 0.0 }, 0.0, o + 0.16, 3.92, GH + 0.04, "k", "flrt");
        if self.m.l == 2 { self.q(w, "Base", a, b, o, 0.0, 3.92) }
        let p = l / n as f64;
        for i in 0..=n { let u = a + p * i as f64; let (x0, x1) = ((u - 0.21).max(a), (u + 0.21).min(b)); if self.m.mid() { self.bs(w, "Base", x0, x1, 0.0, o + 0.02, 0.0, 3.92, "kbt", "flr"); if near { self.bx(w, "Trim", x0 - 0.03, x1 + 0.03, o, o + 0.08, PV, 0.6, "k") } } }
        for i in 0..n {
            let (x0, x1) = (a + p * i as f64 + 0.21, a + p * (i + 1) as f64 - 0.21);
            let mut t = Dice::at(w.at(x0, 0.0, 5.0));
            let c = (x0 + x1) / 2.0;
            // the board
            self.bs(w, "Door", x0, x1, o - 0.3, o - 0.02, 3.12, 3.92, "kt", "f");
            let bw = (x1 - x0) * 0.8;
            self.board(w, c, 3.55, bw, 0.5, o + 0.015);
            // its door to one side
            let dw = 1.0f64.min((x1 - x0) * 0.42);
            let hand = t.f() < 0.5;
            let (cloth, stripes) = (t.f() < 0.78, t.f() < 0.65); // before the goods, that only the near level has
            let (d0, d1) = if hand { (x0, x0 + dw) } else { (x1 - dw, x1) };
            let (g0, g1) = if hand { (d1, x1) } else { (x0, d0) };
            self.ways.push((3, w.p((d0 + d1) / 2.0, o)));
            if self.m.l == 2 { self.q(w, "RoomF", g0, g1, o + 0.05, 0.6, 3.0); self.q(w, "Door", d0, d1, o + 0.05, PV, 2.7) }
            else {
                let i0 = 0.38;
                self.lid(w, "Path", d0, d1, i0, o, PV + 0.03);
                for (u, s) in [(d0, "r"), (d1, "l")] { self.skin(w, "Door", u, u, i0, o - 0.02, PV, 3.12, s) }
                self.leaves(w, d0, d1, PV + 0.03, 2.55, i0);
                self.gl(w, "Shop", d0, d1, i0, 2.62, 3.12);
                self.bs(w, "Door", g0, g1, 0.1, o - 0.08, PV, 0.62, "kb", "ft");
                if near { // a lit window with goods in it
                    self.q(w, "Room", g0, g1, 0.12, 0.62, 3.12);
                    for (u, s) in [(g0, "r"), (g1, "l")] { self.skin(w, "Room", u, u, 0.12, o - 0.1, 0.62, 3.12, s) }
                    let k = rnd((g1 - g0) / 0.55).max(1);
                    for q in 0..k { let u = g0 + (g1 - g0) * (q as f64 + 0.5) / k as f64; let (r, h) = (t.u(0.12, 0.2), t.u(0.2, 0.75)); let m = t.of(&["Goods", "Cloth", "Wood", "Trim", "Bloom", "Cloth2"]); self.bx(w, m, u - r, u + r, 0.4, 0.68, 0.62, 0.62 + h, "bk") }
                    self.bx(w, "Wood", g0 + 0.1, g1 - 0.1, 0.12, 0.4, 1.72, 1.77, "k");
                    for q in 0..k { let u = g0 + (g1 - g0) * (q as f64 + 0.5) / k as f64; let (r, h) = (t.u(0.08, 0.17), t.u(0.15, 0.4)); let m = t.of(&["Goods", "Cloth2", "Trim", "Cloth"]); self.bx(w, m, u - r, u + r, 0.16, 0.34, 1.77, 1.77 + h, "bk") }
                    let k = rnd((g1 - g0) / 1.1).max(1);
                    for q in 0..=k { let u = g0 + 0.03 + (g1 - g0 - 0.06) * q as f64 / k as f64; self.bx(w, "Door", u - 0.035, u + 0.035, o - 0.17, o - 0.09, 0.62, 3.12, "bt") }
                    for z in [0.62, 2.55, 3.04] { self.bx(w, "Door", g0, g1, o - 0.17, o - 0.1, z, z + 0.08, "") }
                } else { self.q(w, "RoomF", g0, g1, o - 0.12, 0.62, 3.12); self.q(w, "Door", g0, g1, o - 0.08, 2.5, 2.66) }
            }
            if cloth { self.awning(w, x0 + 0.02, x1 - 0.02, o + 0.03, 3.14, stripes) }
        }
    }
    /// a cloth over a shop window, striped or plain
    #[allow(clippy::too_many_arguments)]
    fn awning(&mut self, w: &Wall, a: f64, b: f64, o: f64, z: f64, stripes: bool) {
        let (out, fall) = (0.78, 0.55);
        let n = if self.m.near() && stripes { rnd((b - a) / 0.42).max(2) | 1 } else { 1 };
        for q in 0..n {
            let (x0, x1) = (a + (b - a) * q as f64 / n as f64, a + (b - a) * (q + 1) as f64 / n as f64);
            let m = if n == 1 { if stripes { "ClothF" } else { "Cloth" } } else if q % 2 == 0 { "Cloth" } else { "Cloth2" };
            self.m.quad(m, w.at(x0, o + out, z - fall), w.at(x1, o + out, z - fall), w.at(x1, o, z), w.at(x0, o, z));
            if self.m.near() {
                self.m.quad(m, w.at(x1, o + out, z - fall - 0.01), w.at(x0, o + out, z - fall - 0.01), w.at(x0, o, z - 0.01), w.at(x1, o, z - 0.01));
                self.q(w, m, x0, x1, o + out, z - fall - 0.2, z - fall); self.q(w, m, x1, x0, o + out - 0.01, z - fall - 0.2, z - fall);
            }
        }
    }
    /// GROUND 3: a stone porch of round arches along the street with a terrace on its roof.
    fn porch(&mut self) {
        let (w, d) = (self.w / 2.0, self.d / 2.0);
        let (xa, xb, yf, y0) = (-w + 0.3, w - 0.3, -d + 0.25, self.ys[0]);
        let (l, dep, zt) = (xb - xa, y0 - yf, GH - 0.3);
        let s = Wall::new([xa, yf], [1.0, 0.0]);
        // as many arches as put one of them before the house door
        let door = self.ways.iter().filter(|q| q.0 == 0).map(|q| q.1[0] - xa).next().unwrap_or(l / 2.0);
        let off = |n: usize| { let p = l / n as f64; ((door / p).fract() - 0.5).abs() * p + if !(2.3..=3.9).contains(&p) { 9.0 } else { 0.12 * (p - 2.9).abs() } };
        let m = rnd(l / 2.9).max(2);
        let n = [m, m + 1, (m - 1).max(1), m + 2, m.saturating_sub(2).max(1)].into_iter().fold(m, |b, n| if off(n) < off(b) - 1e-6 { n } else { b });
        self.arcade(&s, l, n, zt);
        for (w, tower) in [(Wall::new([xb, yf + 0.5], [0.0, 1.0]), self.tower.is_some()), (Wall::new([xa, y0], [0.0, -1.0]), false)] { let l = dep - 0.5 - if tower { 0.5 } else { 0.0 }; if l > 0.1 { self.arcade(&w, l, 1, zt) } }
        // across the courts it is open to the garden too
        let mut gaps: Vec<(f64, f64)> = if self.sh == 1 { self.wings.windows(2).map(|q| (self.xs[q[0].1 as usize], self.xs[q[1].0 as usize])).collect() } else { vec![] };
        if self.one { gaps.push((self.xs[self.wings[0].1 as usize], xb)) }
        for (a, b) in &gaps { let w = Wall::new([*a, y0 - 0.5], [1.0, 0.0]); self.arcade(&w, b - a, rnd((b - a) / 2.9).max(1), zt); }
        // the deck and its edge
        self.flat("Terr", [xa, yf, xb, y0], GH + 0.03);
        for (a, b) in &gaps { self.m.quad("Trim", [*b, y0, zt], [*a, y0, zt], [*a, y0, GH + 0.03], [*b, y0, GH + 0.03]); let w = Wall::new([*b, y0], [-1.0, 0.0]); self.balusters(&w, 2, 0.0, b - a, 0, 0, GH + 0.03, true) }
        if self.m.near() { self.m.quad("Trim", [xa, y0, zt + 0.01], [xb, y0, zt + 0.01], [xb, yf, zt + 0.01], [xa, yf, zt + 0.01]) }
        for (di, w, l) in [(0, s, l), (1, Wall::new([xb, yf], [0.0, 1.0]), dep), (3, Wall::new([xa, y0], [0.0, -1.0]), dep)] {
            let (e0, e1) = match di { 0 => (1, 1), 1 => (1, 0), _ => (0, 1) };
            let (a, b) = B::ends(di, 0.0, l, e0, e1, 0.16, 0.0);
            self.bs(&w, "Trim", a, b, 0.0, 0.16, zt, GH + 0.05, "k", "ft");
            self.balusters(&w, di, 0.0, l, e0, e1, GH + 0.03, true);
        }
        // seats, planters and lanterns under it, green on its roof
        let p = l / n as f64;
        for i in 0..n {
            let mut t = Dice::at([xa + p * i as f64, yf, 6.0]);
            let c = xa + p * (i as f64 + 0.5);
            let court = gaps.iter().any(|g| c > g.0 - 0.8 && c < g.1 + 0.8);
            if self.m.near() { self.m.bx("Iron", c - 0.015, yf + dep * 0.5 - 0.015, zt - 0.55, c + 0.015, yf + dep * 0.5 + 0.015, zt, "bt"); self.lamp(&[c, yf + dep * 0.5, zt - 0.9]) }
            let near_door = self.ways.iter().any(|q| (q.1[0] - c).abs() < 1.6);
            if !court && !near_door && dep > 1.9 && self.m.near() {
                let y = y0 - 0.55;
                if i % 2 == 0 { self.m.bx("Wood", c - 0.75, y - 0.22, PV + 0.4, c + 0.75, y + 0.2, PV + 0.46, ""); self.m.bx("Wood", c - 0.75, y + 0.2, PV + 0.5, c + 0.75, y + 0.25, PV + 0.9, ""); for q in [-0.6, 0.6] { self.m.bx("Iron", c + q - 0.04, y - 0.2, PV, c + q + 0.04, y + 0.2, PV + 0.4, "bt") } }
                else { self.m.bx("Trim", c - 0.6, y - 0.2, PV, c + 0.6, y + 0.25, PV + 0.5, "b"); self.drift([c - 0.5, y, PV + 0.45], [c + 0.5, y, PV + 0.45], 0.2, 0.6, "Green2") }
            }
            let m = t.of(&["Green", "Green2", "Bloom", "Green"]);
            if t.f() < 0.8 { let y = yf + 0.62; self.m.bx("Wood", c - p * 0.36, y - 0.2, GH + 0.03, c + p * 0.36, y + 0.2, GH + 0.45, "b"); self.drift([c - p * 0.34, y, GH + 0.42], [c + p * 0.34, y, GH + 0.42], 0.24, 0.6, m) }
        }
    }
    /// n round arches in a stone wall one can walk through, its face on w
    fn arcade(&mut self, w: &Wall, l: f64, n: usize, zt: f64) {
        let (p, g) = (l / n as f64, 0.5);
        self.m.quad("Base", w.at(0.0, -g, 0.0), w.at(0.0, 0.0, 0.0), w.at(0.0, 0.0, zt), w.at(0.0, -g, zt));
        self.m.quad("Base", w.at(l, 0.0, 0.0), w.at(l, -g, 0.0), w.at(l, -g, zt), w.at(l, 0.0, zt));
        let e = (p - if n > 1 { 0.7 } else { 0.5 }).min(3.0);
        if e < 0.9 { self.q(w, "Base", 0.0, l, 0.0, 0.0, zt); self.q(&Wall::new(w.p(l, -g), [-w.d[0], -w.d[1]]), "Base", 0.0, l, 0.0, 0.0, zt); return }
        let top = (zt - 0.3).min(PV + 2.15 + e / 2.0);
        if self.m.l == 2 {
            self.q(w, "Base", 0.0, l, 0.0, 0.0, zt);
            self.q(w, "Base", l, 0.0, -g, 0.0, zt);
            for i in 0..n { let c = p * (i as f64 + 0.5); self.q(w, "Shade", c - e / 2.0, c + e / 2.0, 0.05, PV, top - 0.5); self.q(w, "Shade", c + e / 2.0, c - e / 2.0, -g - 0.05, PV, top - 0.5) }
            return;
        }
        let f = |v: V2, o: f64| w.at(v[0], o, v[1]);
        let mut u = 0.0;
        for i in 0..n {
            let c = p * (i as f64 + 0.5);
            let (a, b) = (c - e / 2.0, c + e / 2.0);
            let r = self.arc(a, b, top);
            let (sp, m) = (r[0][1], r.len() / 2);
            for (x0, x1) in [(u, a)] { self.q(w, "Base", x0, x1, 0.0, 0.0, zt); self.q(w, "Base", x1, x0, -g, 0.0, zt) }
            self.q(w, "Base", a, b, 0.0, top, zt); self.q(w, "Base", b, a, -g, top, zt);
            let mut x = vec![[a, top]]; x.extend(&r[..=m]);
            let mut y = vec![[b, top]]; y.extend(&r[m..]);
            for v in [x, y] { for (o, turn) in [(0.0, false), (-g, true)] { let mut q: Vec<V3> = v.iter().map(|k| f(*k, o)).collect(); let mut uv = v.clone(); if turn { q.reverse(); uv.reverse() } self.m.poly_uv("Base", &q, &uv, [0.0; 2]) } }
            self.m.quad("Base", w.at(a, 0.0, 0.0), w.at(a, -g, 0.0), w.at(a, -g, sp), w.at(a, 0.0, sp));
            self.m.quad("Base", w.at(b, -g, 0.0), w.at(b, 0.0, 0.0), w.at(b, 0.0, sp), w.at(b, -g, sp));
            for q in r.windows(2) { self.m.quad("Trim", f(q[0], -g), f(q[1], -g), f(q[1], 0.0), f(q[0], 0.0)) }
            let q = self.arc(a - 0.22, b + 0.22, top + 0.22);
            for (r, q) in r.windows(2).zip(q.windows(2)) { self.m.quad("Trim", f(r[0], 0.06), f(r[1], 0.06), f(q[1], 0.06), f(q[0], 0.06)); if self.m.near() { self.m.quad("Trim", f(q[0], 0.06), f(q[1], 0.06), f(q[1], 0.0), f(q[0], 0.0)) } }
            if self.m.near() { for (x0, x1) in [(a - 0.3, a + 0.02), (b - 0.02, b + 0.3)] { self.bx(w, "Trim", x0, x1, -g - 0.03, 0.09, sp - 0.16, sp, "") } }
            u = b;
        }
        self.q(w, "Base", u, l, 0.0, 0.0, zt); self.q(w, "Base", l, u, -g, 0.0, zt);
    }

    // ---------------------------------------------------------------- planting
    /// a round shrub
    fn blob(&mut self, c: V3, r: f64, h: f64, mat: &str) {
        if self.m.l == 2 && r < 0.65 { return }
        let (n, mut t) = (self.m.pick(6, 4, 4), Dice::at(c));
        let rings: &[V2] = if self.m.near() { &[[0.8, 0.0], [1.05, 0.42], [0.6, 0.88]] } else { &[[1.0, 0.0], [0.74, 0.92]] };
        let ring: Vec<Vec<V3>> = rings.iter().enumerate().map(|(k, [f, q])| (0..n).map(|i| { let a = 2.0 * PI * (i as f64 + k as f64 * 0.5) / n as f64; let g = r * f * t.u(0.88, 1.12); [c[0] + a.cos() * g, c[1] + a.sin() * g, c[2] + h * q] }).collect()).collect();
        for p in ring.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, p[0][i], p[0][j], p[1][j], p[1][i]) } }
        self.m.poly(mat, &ring[ring.len() - 1]);
    }
    /// A low mass of leaves along a line, soft at both ends. `r` half its width.
    fn drift(&mut self, a: V3, b: V3, r: f64, h: f64, mat: &str) {
        let mut t = Dice::at(a);
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        if l < 0.2 { return }
        let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        let near = self.m.near();
        let n = if near { rnd(l / 0.8).max(2) } else { 1 };
        let rows: Vec<[V3; 4]> = (0..=n).map(|k| {
            let end = near && (k == 0 || k == n);
            let (g, h) = (r * if end { 0.6 } else { t.u(0.88, 1.12) }, h * if end { 0.65 } else if near { t.u(0.78, 1.2) } else { 0.96 });
            let p = lerp(a, b, k as f64 / n as f64);
            let at = |s: f64, z: f64| [p[0] - d[1] * s, p[1] + d[0] * s, p[2] + z];
            [at(-g, 0.0), at(-g * 0.72, h), at(g * 0.72, h * 0.94), at(g, 0.0)]
        }).collect();
        for p in rows.windows(2) { for k in 0..3 { self.m.quad(mat, p[0][k], p[1][k], p[1][k + 1], p[0][k + 1]) } }
        let q = rows[0]; self.m.quad(mat, q[0], q[1], q[2], q[3]);
        let q = rows[n]; self.m.quad(mat, q[3], q[2], q[1], q[0]);
    }
}

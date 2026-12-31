//! BRICK FLATS, after the Astral Apartments (Brooklyn, 1886) and the big brick apartment houses New York built in the forty
//! years after it: one solid block of one brick with bay windows stacked from the ground up (bays, quoins, jambs and tower are
//! all of that brick; stone runs across it, as sills, courses and base), a top floor of round arches under a corbelled cornice, and a parapet with stepped gables, urns and chimneys. SHAPE 1 has tall arched recesses
//! in its front, closed by the base below and the top floor above, 2 a round or eight sided tower on its corner under a tiled
//! hat, 3 steps back at the top, the same from both ends, up to a storey under tiles.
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
const JAMB: f64 = 0.65; // the brick to each side of a tall arch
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
/// What stands in a stretch of wall: one window, a pair, a small one, nothing, a bay window, a tall arched recess, a window
/// with an iron balcony, one with a fire escape, a deep arch onto a terrace.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind { One, Pair, Small, None, Bay, Arch, Iron, Escape, Loggia }
#[derive(Clone, Copy)]
struct Ft { a: f64, b: f64, k: Kind, door: bool }
#[derive(Clone, Copy, PartialEq)]
enum Pane { Sash, Arch, Door, Leaf }
#[derive(Clone, Copy)]
struct Hole { a: f64, b: f64, s: f64, t: f64, k: Pane }
impl Hole { fn deep(&self) -> bool { self.k == Pane::Arch && self.b - self.a > 1.4 } } // a loggia
/// How a wall ends at its top.
#[derive(Clone, Copy, PartialEq)]
enum Top { On, Para, Slope, Terrace }

struct B<'a> {
    m: &'a mut Mesh, info: Info, ways: Vec<(u8, V2)>,
    w: f64, d: f64, n: i32, sh: u8, gr: u8, xs: Vec<f64>, ys: Vec<f64>, nx: i32, ny: i32, h: Vec<i32>,
    /// S2: the corner tower: its middle, half its width, its number of sides, how far the walls run on to meet it
    tower: Option<(V2, f64, usize, f64)>,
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
    b.info.foot = crate::Foot { floors: 1, z: GH, each: FL };
    b.info
}

impl<'a> B<'a> {
    // ---------------------------------------------------------------- the massing: floors per bay
    fn plan(m: &'a mut Mesh, lot: Lot) -> B<'a> {
        let (w, d, n, sh, gr) = (lot.w, lot.d, (lot.floors as i32).max(2), lot.shape, lot.ground);
        let east = w >= 10.0 || sh == 2; // room for bay windows on the east side
        let fy = match gr { 1 => cl(d * 0.1, 1.45, 2.4), 2 => 0.98, _ => cl(d * 0.115, 2.0, 2.7) };
        let (x0, y0, x1, y1) = (-w / 2.0 + 0.4, -d / 2.0 + fy, w / 2.0 - if east { 0.98 } else { 0.4 }, d / 2.0 - 0.4);
        let (lx, ly) = (x1 - x0, y1 - y0);
        let lay = |a: f64, l: f64, least: usize| -> Vec<f64> { let c = rnd(l / BAY).max(least); (0..=c).map(|i| a + l * i as f64 / c as f64).collect() };
        let mut b = B { m, info: Info::default(), ways: vec![], w, d, n, sh, gr, xs: lay(x0, lx, 2), ys: lay(y0, ly, 2), nx: 0, ny: 0, h: vec![], tower: None, fy, east, fronts: vec![], big: 0 };
        if sh == 2 {
            let tw = cl(0.31 * lx.min(ly), 2.7, 6.6);
            // (the corner is one bay, whatever its size)
            b.xs = lay(x0, lx - tw, 1); b.xs.push(x1);
            b.ys = lay(y0 + tw, ly - tw, 1); b.ys.insert(0, y0);
            let a = (tw + 0.75) / 2.0;
            let k = if Dice::at([w, d, n as f64 + 0.1 * sh as f64]).f() < 0.5 && tw < 5.5 { 8 } else { 12 };
            let c = [x1 + 0.75 - a, y0 - 0.75 + a];
            // where the ring crosses the line of the south wall
            let p = ngon(c[0], c[1], a / (PI / k as f64).cos(), k, 0.5);
            let e = (0..k).filter_map(|i| { let (s, q) = (p[i], p[(i + 1) % k]); if (s[1] - y0) * (q[1] - y0) <= 0.0 && (s[1] - q[1]).abs() > 1e-6 { Some(s[0] + (q[0] - s[0]) * (y0 - s[1]) / (q[1] - s[1])) } else { None } }).fold(f64::MAX, f64::min);
            b.tower = Some((c, a, k, e - (x1 - tw)));
        }
        b.nx = b.xs.len() as i32 - 1;
        b.ny = b.ys.len() as i32 - 1;
        b.mass();
        b
    }
    fn hh(&self, i: i32, j: i32) -> i32 { if i >= 0 && i < self.nx && j >= 0 && j < self.ny { self.h[(i * self.ny + j) as usize] } else { 0 } }
    fn set(&mut self, i0: i32, i1: i32, j0: i32, j1: i32, f: i32) { for i in i0.max(0)..i1.min(self.nx) { for j in j0.max(0)..j1.min(self.ny) { self.h[(i * self.ny + j) as usize] = f } } }
    fn mass(&mut self) {
        let (nx, ny, n) = (self.nx, self.ny, self.n);
        self.h = vec![n; (nx * ny) as usize];
        if self.sh == 3 { // each step one storey (two or three in a tall house), a bay in from the street and from both ends alike
            let (k, s) = (if n >= 7 { 3 } else if n >= 4 { 2 } else { 1 }, 1 + (n >= 16) as i32 + (n >= 28) as i32);
            self.set(0, nx, 0, ny, n - k * s);
            let (mut a, mut b) = (0, 0);
            for q in 1..=k {
                if nx - 2 * a - 2 >= (nx / 2).max(3) { a += 1 }
                if ny - b - 1 >= (ny / 2).max(2) { b += 1 }
                self.set(a, nx - a, b, ny, n - (k - q) * s);
            }
            // on the street the front stays a step higher round a bay window every 28 m, or between the two in the middle
            // (a lot two bays deep has its top storey on the street already)
            if k > 1 && nx >= 7 && b > 0 {
                let v = self.rhythm(nx as usize, &mut Dice::at([self.w, self.d, n as f64 + self.xs[0] * 0.1]));
                let bays: Vec<i32> = (0..v.len()).filter(|i| v[*i] == Kind::Bay && (*i == 0 || v[*i - 1] != Kind::Bay)).map(|i| i as i32).collect();
                let (m, c) = (bays.len(), rnd(nx as f64 / 11.0));
                if c < 2 && m % 2 == 0 { self.set(bays[m / 2 - 1] + 2, bays[m / 2], 0, 1, n - (k - 1) * s) } else { for i in B::marks(m, c.max(1)) { self.set(bays[i] - 1, bays[i] + 3, 0, 1, n - (k - 1) * s) } }
            }
        }
        let mut size = 0.0;
        for i in 0..nx { for j in 0..ny { for (d, o) in DIRS { let l = if d[0] != 0 { self.xs[i as usize + 1] - self.xs[i as usize] } else { self.ys[j as usize + 1] - self.ys[j as usize] }; size += l * (self.hh(i, j) - self.hh(i + o[0], j + o[1])).max(0) as f64 } } }
        self.big = (size > 830.0) as u8 + (size > 1500.0) as u8 + (size > 2100.0) as u8;
        for i in 0..nx { for j in 0..ny { self.info.area += self.hh(i, j) as f64 * (self.xs[i as usize + 1] - self.xs[i as usize]) * (self.ys[j as usize + 1] - self.ys[j as usize]) } }
    }
    /// Which of m things in a row are marked, k of them or one more, the same from both ends.
    fn marks(m: usize, k: usize) -> Vec<usize> {
        let k = (k + (k + m) % 2).min(m); // (an odd number of them only where one stands in the middle)
        let at = |q: usize| rnd((m * (2 * q + 1)) as f64 / (2 * k) as f64 - 0.5);
        (0..k).map(|q| if 2 * q < k { at(q) } else { m - 1 - at(k - 1 - q) }).collect()
    }
    /// The floors the shaft is divided at: from the base (three floors of a taller house) up to the arcade under the roof, a
    /// dozen at a time. A stone belt runs round the house at each, and shape 1's tall arches stand between them.
    fn tiers(&self) -> Vec<(i32, i32)> {
        let (a, b) = (if self.n >= 9 { 3 } else { 1 }, if self.n >= 4 { self.n - 1 } else { self.n });
        let k = (b - a + 11) / 12;
        (0..k).map(|i| (a + (b - a) * i / k, a + (b - a) * (i + 1) / k)).collect()
    }
    /// how the wall over a bay ends
    fn top(&self, i: i32, j: i32, f1: i32) -> Top {
        if self.hh(i, j) > f1 { Top::On } else if self.sh == 3 && f1 < self.n { Top::Terrace } else if self.sh == 3 && self.n > 2 { Top::Slope } else { Top::Para }
    }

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
    /// A flat wall with openings that stand in columns (every hole of a column has the same width). `dress`: 0 nothing round
    /// them, 1 a stone sill, head and key, 2 a sill, 3 the plain kind off the streets, 5 the streets of a very big house.
    #[allow(clippy::too_many_arguments)]
    fn panel(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, z0: f64, z1: f64, holes: &[Hole], dress: u8) {
        if u1 - u0 < 0.01 || z1 - z0 < 0.01 { return }
        if self.m.l == 2 {
            // (`WallF`: brick with its sills, heads and frames as one colour, the same all over the house)
            self.q(w, if mat == "Wall" { "WallF" } else { mat }, u0, u1, 0.0, z0, z1);
            let first = |k: usize| !(0..k).any(|q| (holes[q].a - holes[k].a).abs() < 1e-6);
            let high = |a: f64| holes.iter().filter(|q| (q.a - a).abs() < 1e-6).fold(0.0f64, |t, q| t.max(q.t));
            if dress == 3 && holes.len() > 1 { // off the streets a column of windows is one strip in the colour of windows and wall
                for (k, h) in holes.iter().enumerate() { if first(k) { self.q(w, "WinF", h.a, h.b, 0.05, h.s, high(h.a)) } }
                return;
            }
            for h in holes { // the stone round an arch or in the base as one face behind the glass, that is smaller by its bars and blind
                let g = (h.b - h.a) * if dress == 0 { 0.12 } else { 0.1 };
                if dress > 0 && (h.k == Pane::Arch || mat == "Base") { self.q(w, "Trim", h.a - 0.17, h.b + 0.17, 0.03, h.s - 0.26, h.t + if h.k == Pane::Arch { 0.2 } else { 0.36 }) }
                self.gl(w, "Glass", h.a + g, h.b - g, if dress == 0 { 0.03 } else { 0.06 }, h.s + 0.12, h.t - if dress == 0 { 0.62 } else { 0.42 });
            }
            return;
        }
        let lie: Vec<bool> = holes.iter().map(|h| h.k != Pane::Door && ((self.m.l == 1 && !h.deep()) || (self.big > 0 && dress == 3) || self.high(h.s))).collect();
        let mut cols: Vec<(f64, f64)> = vec![];
        for (h, _) in holes.iter().zip(&lie).filter(|h| !h.1) { if !cols.iter().any(|c| (c.0 - h.a).abs() < 1e-6) { cols.push((h.a, h.b)) } }
        cols.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut u = u0;
        for c in &cols {
            if c.0 - u > 1e-3 { self.q(w, mat, u, c.0, 0.0, z0, z1) }
            u = c.1;
            let mut z = z0;
            for (h, _) in holes.iter().zip(&lie).filter(|(h, l)| !**l && (h.a - c.0).abs() < 1e-6) {
                if h.s - z > 1e-3 { self.q(w, mat, h.a, h.b, 0.0, z, h.s) }
                z = h.t;
                self.hole(w, mat, h, dress);
            }
            if z1 - z > 1e-3 { self.q(w, mat, c.0, c.1, 0.0, z, z1) }
        }
        if u1 - u > 1e-3 { self.q(w, mat, u, u1, 0.0, z0, z1) }
        for (h, _) in holes.iter().zip(&lie).filter(|h| *h.1) { self.sash(w, h, dress) }
    }
    /// the brick of a plain piece of wall: from afar in the colour of brick and windows' stone, as `panel` draws it there
    fn brick(&self) -> &'static str { if self.m.l == 2 { "WallF" } else { "Wall" } }
    /// Far up a very big house: details there are left out.
    fn high(&self, z: f64) -> bool { self.big > 1 && z > 24.0 }
    /// A window laid flat on its wall: from further off, and on the back of a big house, nobody sees how deep it sits. From
    /// above one looks on its sill and under its head, so for the middle distance the sill is broad and the glass sits high.
    fn sash(&mut self, w: &Wall, h: &Hole, dress: u8) {
        let (a, b, s, t, near) = (h.a, h.b, h.s, h.t, self.m.near() && (dress != 3 || self.big < 3));
        let (round, o, up) = (h.k == Pane::Arch, if dress == 0 { 0.0 } else { 0.1 }, if near { 0.09 } else { 0.46 });
        if round && dress % 2 == 1 {
            let mut p = vec![[a - 0.2, s], [b + 0.2, s]];
            p.extend(self.arc(a, b, t, 0.2).iter().rev());
            let q: Vec<V3> = p.iter().map(|q| w.at(q[0], 0.02, q[1])).collect();
            self.m.poly("Trim", &q);
        } else if !round && dress % 4 == 1 && (near || self.big < 3) || near && dress > 0 { self.q(w, "Head", a - 0.1, b + 0.1, 0.02, t, t + 0.36) }
        if near && dress > 0 { self.skin(w, "Trim", a - o, b + o, 0.0, 0.1, s - 0.18, s, if self.big > 2 { "f" } else { "ft" }) }
        let bare = !near && self.big > 2; // (of thousands of windows each is glass in a stone field, no more)
        if !near { self.q(w, "Trim", a - o / 2.0, b + o / 2.0, 0.03, s - 3.0 * o, if h.k == Pane::Sash { t } else { s + up }) }
        if round {
            let mut p = vec![[a + 0.08, s + up], [b - 0.08, s + up]];
            p.extend(self.arc(a, b, t, -0.08).iter().rev());
            return self.glass(w, "Glass", &p, 0.04);
        }
        if near { self.q(w, "Frame", a, b, 0.02, s, t) }
        let (g, mut di) = (if near { 0.09 } else { 0.15 }, Dice::at(w.at(a, 0.3, s)));
        let (c, r) = (di.f(), di.u(0.2, 0.62));
        let (blind, s, t) = (t - (t - s) * r + if near { 0.0 } else { 0.4 }, s + up, t - 0.1);
        let drawn = c < 0.45 && h.k == Pane::Sash && blind < t - 0.05 && !bare;
        self.gl(w, "Glass", a + g, b - g, 0.04, s, if drawn { blind } else { t });
        if drawn { self.q(w, "Blind", a + g, b - g, 0.04, blind, t) }
        if near && self.big < 3 { let m = (s + t) / 2.0; self.q(w, "Frame", a, b, 0.06, m - 0.05, m + 0.05) }
    }
    /// The points of a round head from left to right, `rise` high, or of a line `e` outside it.
    fn bow(&self, a: f64, b: f64, t: f64, rise: f64, e: f64) -> Vec<V2> {
        let n = self.m.pick(if b - a > 3.0 { 12 } else if b - a > 1.9 { 8 } else { 6 }, 4, 4);
        (0..=n).map(|i| { let q = PI * (1.0 - i as f64 / n as f64); [(a + b) / 2.0 + ((b - a) / 2.0 + e) * q.cos(), t - rise + (rise + e) * q.sin()] }).collect()
    }
    fn arc(&self, a: f64, b: f64, t: f64, e: f64) -> Vec<V2> { self.bow(a, b, t, (b - a) / 2.0, e) }
    /// One window or door in its opening.
    fn hole(&mut self, w: &Wall, mat: &str, h: &Hole, dress: u8) {
        let (a, b, s, t, near) = (h.a, h.b, h.s, h.t, self.m.near());
        let (i, round) = (if h.deep() { -0.75 } else { -REC }, h.k == Pane::Arch || (h.k == Pane::Door && b - a > 1.3));
        let sp = if round { t - (b - a) / 2.0 } else { t };
        // (without an underside the opening runs on over its head, behind the wall)
        let over = if round || h.k == Pane::Door || dress % 5 != 0 { 0.0 } else { 0.3 };
        let side = if h.deep() && !near { t } else { sp + over };
        self.m.quad(mat, w.at(a, 0.0, s), w.at(a, i, s), w.at(a, i, side), w.at(a, 0.0, side));
        self.m.quad(mat, w.at(b, i, s), w.at(b, 0.0, s), w.at(b, 0.0, side), w.at(b, i, side));
        self.lid(w, if s > PV + 0.3 { "Trim" } else { "Path" }, a, b, i, 0.0, s);
        if h.deep() && !near { self.q(w, "Trim", a - 0.1, b + 0.1, 0.05, sp + (t - sp) * 0.75, t + 0.25); return self.gl(w, "Glass", a, b, i, s, t) } // square from further off
        if round {
            let p = self.arc(a, b, t, 0.0);
            let m = p.len() / 2;
            let mut l = vec![[a, t]]; l.extend(&p[..=m]);
            let mut r = vec![[b, t]]; r.extend(&p[m..]);
            for f in [l, r] { let q: Vec<V3> = f.iter().map(|q| w.at(q[0], 0.0, q[1])).collect(); self.m.poly_uv(mat, &q, &f, [0.0; 2]) }
            let ring = dress % 2 == 1 || h.k == Pane::Door;
            if near && !ring { for q in p.windows(2) { self.m.quad(mat, w.at(q[0][0], i, q[0][1]), w.at(q[1][0], i, q[1][1]), w.at(q[1][0], 0.0, q[1][1]), w.at(q[0][0], 0.0, q[0][1])) } }
            let mut g = vec![[a, s], [b, s]]; g.extend(p.iter().rev());
            if h.k == Pane::Door { g[0][1] = sp; g[1][1] = sp; g.remove(2); g.pop(); g.remove(1); g.remove(0); g.insert(0, [a, sp]); g.insert(1, [b, sp]); }
            self.glass(w, "Glass", &g, i);
            if ring { self.ring(w, &p, &self.arc(a, b, t, 0.27), 0.08, i) }
        } else if over == 0.0 { self.m.quad(mat, w.at(a, i, t), w.at(b, i, t), w.at(b, 0.0, t), w.at(a, 0.0, t)) }
        if h.k == Pane::Door { return self.leaves(w, a, b, s, sp, i) }
        let (g, f) = (0.09, i + 0.04);
        let mid = if h.k == Pane::Leaf { s + (t - s) * 0.72 } else { (s + t) / 2.0 + if round { -0.1 } else { 0.0 } };
        if round { for (u0, u1, z0, z1) in [(a, a + g, s, sp), (b - g, b, s, sp), (a + g, b - g, s, s + 0.11)] { self.q(w, "Frame", u0, u1, f, z0, z1) } }
        else { // the frame lies behind the glass
            self.q(w, "Frame", a, b, i, s, t + over);
            self.gl(w, "Glass", a + g, b - g, i + 0.015, s + 0.11, t - 0.1);
        }
        // a blind, drawn down here and there
        let mut di = Dice::at(w.at(a, 0.3, s));
        let (c, r) = (di.f(), di.u(0.2, 0.62));
        if c < 0.45 && h.k == Pane::Sash { self.q(w, "Blind", a + g, b - g, i + 0.025, t - (t - s) * r, t - 0.1) }
        self.q(w, "Frame", a + g, b - g, f, mid - 0.055, mid + 0.055);
        let c = (a + b) / 2.0;
        if h.k == Pane::Leaf { self.q(w, "Frame", c - 0.06, c + 0.06, f, s, t) }
        else if b - a > 1.05 && dress < 3 { self.q(w, "Frame", c - 0.03, c + 0.03, f, mid, if round { t } else { t - 0.1 }) }
        if dress == 0 { return }
        if h.k != Pane::Leaf { let o = if dress < 3 { 0.13 } else { 0.1 }; self.skin(w, "Trim", a - o, b + o, 0.0, o, s - 0.18, s, if dress < 3 && self.big == 0 { "ftlr" } else { "ft" }) }
        if round || dress == 2 { return }
        self.q(w, "Head", a - 0.1, b + 0.1, 0.03, t, t + 0.36);
        if dress == 1 { self.q(w, "Trim", c - 0.13, c + 0.13, 0.05, t, t + 0.42) }
    }
    /// The ring of stones round an arch: from its inner line `p` to its outer `q`, `o` out of the wall and `i` into it.
    fn ring(&mut self, w: &Wall, p: &[V2], q: &[V2], o: f64, i: f64) {
        let f = |v: V2, o: f64| w.at(v[0], o, v[1]);
        for (p, q) in p.windows(2).zip(q.windows(2)) {
            self.m.quad("Trim", f(p[0], o), f(p[1], o), f(q[1], o), f(q[0], o));
            if self.m.near() && self.big < 2 && p[0][1] < 14.0 { self.m.quad("Trim", f(q[0], o), f(q[1], o), f(q[1], 0.0), f(q[0], 0.0)) }
            if self.m.near() { self.m.quad("Trim", f(p[0], i), f(p[1], i), f(p[1], o), f(p[0], o)) }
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
    /// Bay windows two bays wide with one to three plain bays between them, the same from both ends; three on a long street,
    /// where they would crowd.
    fn rhythm(&self, n: usize, t: &mut Dice) -> Vec<Kind> {
        let mut all: Vec<(usize, usize, usize)> = vec![]; // bay windows, gap, end
        for g in if n > 14 { [3, 2, 1] } else { [1, 2, 3] } {
            if n > 14 && !all.is_empty() { break }
            for k in 1..=(n + 1) / 3 {
                let f = n as i32 - 2 * k as i32 - (k as i32 - 1) * g;
                if f >= 0 && f % 2 == 0 && f / 2 <= if n > 14 { 3 } else { 2 } && !(k == 1 && (g > 1 || f == 0)) { all.push((k, g as usize, f as usize / 2)) }
            }
        }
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
        let cell = |i: usize, k: Kind| Ft { a: l.us[i], b: l.us[i + 1], k, door: false };
        if self.sh == 3 && l.f0 > 0 && l.di != 2 {
            // (round a corner of narrow bays two deep openings would run into each other)
            let tight = |i: usize| l.di != 0 && ((i == 0 && l.e0 > 0) || (i + 1 == n && l.e1 > 0)) && l.us[i + 1] - l.us[i] < 3.2;
            return (0..n).map(|i| cell(i, if tight(i) || (l.run[i].0 + l.run[i].1) % 3 == 2 { Kind::Pair } else { Kind::Loggia })).collect();
        }
        if !self.front(l) {
            let (esc, iron) = (if l.di == 2 && n > 2 { n / 2 } else { 99 }, t.n(3));
            return (0..n).map(|i| {
                let c = if l.di % 2 == 0 { l.run[i].0 } else { l.run[i].1 } as usize;
                cell(i, if i == esc { Kind::Escape } else if l.di >= 2 { [Kind::One, Kind::Small, Kind::One, Kind::None, Kind::Pair][(c + iron) % 5] } else { Kind::One })
            }).collect();
        }
        let mut out = if self.sh == 1 { B::row(len) } else {
            let v = self.rhythm(n, &mut t);
            let (mut out, mut i, mut flat) = (vec![], 0, 0);
            let plain = |i: usize| i < n && v[i] != Kind::Bay;
            while i < n {
                if v[i] == Kind::Bay { let e = if i + 1 < n && v[i + 1] == Kind::Bay { i + 2 } else { i + 1 }; out.push(Ft { b: l.us[e], ..cell(i, Kind::Bay) }); i = e; continue }
                let middle = i > 0 && plain(i - 1) && plain(i + 1); // the middle one of three
                out.push(cell(i, if l.di == 1 && n < 15 && flat % 3 == 1 { Kind::Iron } else if middle && n > 14 { Kind::Pair } else { Kind::One }));
                flat += 1;
                i += 1;
            }
            out
        };
        // the house doors: under every tall arch, else one near the middle, more along a very long street
        for f in out.iter_mut() { f.door = f.k == Kind::Arch && (l.di == 0 || n > 4) }
        for q in 0..if self.sh == 1 { 0 } else if l.di == 0 { rnd(len / 45.0).max(1) } else { (n > 4) as usize } {
            let u = len * if l.di == 0 { (q as f64 + 0.5) / rnd(len / 45.0).max(1) as f64 } else { 0.62 };
            let far = |f: &Ft| ((f.a + f.b) / 2.0 - u).abs();
            if let Some(f) = out.iter_mut().filter(|f| f.k != Kind::Bay).min_by(|a, b| far(a).total_cmp(&far(b))) { f.door = true; f.k = Kind::One }
        }
        out
    }
    /// S1: a front as its parts, the same from both ends: tall arches, a bay window to each side of every one, plain bays
    /// between. All the arches together take a quarter of it at most.
    fn row(len: f64) -> Vec<Ft> {
        use Kind::{Arch, Bay, One};
        let wide = |k: &Kind| if *k == Bay { 5.0 } else { BAY };
        let ends: &[&[Kind]] = if len < 9.4 { &[&[One]] } else { &[&[Bay], &[One, Bay], &[One, One, Bay], &[Bay, One, Bay], &[One, Bay, One, Bay], &[One, Bay, One, One, Bay]] };
        let mids: [&[Kind]; 5] = [&[Bay], &[Bay, One, Bay], &[Bay, One, One, Bay], &[Bay, One, One, One, Bay], &[Bay, One, One, Bay, One, One, Bay]];
        let (mut best, mut out) = (f64::MAX, vec![Ft { a: 0.0, b: len, k: One, door: false }]); // (too short for an arch)
        for c in 1..=8usize { for e in ends { for m in &mids[..if c == 1 { 1 } else { 5 }] {
            let ww = (0.25 * len / c as f64).min(4.6);
            let mut v: Vec<Kind> = e.to_vec();
            for i in 0..c { v.push(Arch); if i + 1 < c { v.extend(m.iter()) } else { v.extend(e.iter().rev()) } }
            let rest: f64 = v.iter().filter(|k| **k != Arch).map(wide).sum();
            let s = (len - c as f64 * (ww + 2.0 * JAMB)) / rest;
            let cost = (s.ln() * 4.0).abs() + (c as f64 - len / 27.0).abs() * 0.7 + (4.6 - ww) * 0.5;
            if s < 0.3 || cost >= best { continue }
            best = cost;
            let mut a = 0.0;
            out = v.iter().map(|k| { let b = a + if *k == Arch { ww + 2.0 * JAMB } else { wide(k) * s }; let f = Ft { a, b, k: *k, door: false }; a = b; f }).collect();
        } } }
        out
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
                Kind::Arch => for (a, b) in B::twins(f) { v.push(Hole { a, b, s, t, k }) },
                Kind::Iron | Kind::Escape if q > 0 && k == Pane::Sash => v.push(Hole { a: c - ww / 2.0, b: c + ww / 2.0, s: z + 0.14, t, k: Pane::Leaf }),
                _ => v.push(Hole { a: c - ww / 2.0, b: c + ww / 2.0, s, t, k }),
            }
        }
        v
    }
    /// S1: the windows of a tall arch's axis, from the ground to the roof: a pair, a single one in a slim arch
    fn twins(f: &Ft) -> Vec<(f64, f64)> {
        let (c, ww) = ((f.a + f.b) / 2.0, f.b - f.a - 2.0 * JAMB);
        let e = cl(ww * 0.3, 0.8, 1.35) / 2.0;
        if ww < 2.6 { vec![(c - e, c + e)] } else { [-0.24, 0.24].map(|k| (c + k * ww - e, c + k * ww + e)).to_vec() }
    }
    fn wall(&mut self, l: &Line) {
        let (w, n) = (l.w, l.run.len());
        let front = self.front(l);
        let tops: Vec<Top> = l.run.iter().map(|c| self.top(c.0, c.1, l.f1)).collect();
        let over = self.tower.map_or(0.0, |t| t.3) + 0.03;
        let (x0, x1) = (if l.e0 == 2 { -over } else { 0.0 }, l.us[n] + if l.e1 == 2 { over } else { 0.0 });
        let fa = l.f0.max(1);
        let parts = self.parts(l);
        if front { self.fronts.push((l.di, w, parts.clone())) }
        let shops = if self.gr == 2 && front { if l.di == 0 { l.us[n] } else { B::side_shops(&parts) } } else { 0.0 };
        // the storey under the tiled slopes is no wall
        let slope = tops[0] == Top::Slope;
        let ft = if slope { l.f1 - 1 } else { l.f1 };
        let arch = tops.iter().any(|t| *t != Top::On) && ft - l.f0 >= 2 && self.n >= 4 && !slope;
        let dress = if !front && (l.f0 == 0 || l.di == 2) { 3 } else if self.big > 2 { 5 } else { 1 };
        for p in &parts {
            match p.k {
                Kind::Bay => self.stack(&w, l, p, ft, if ft >= 4 { ft - 1 } else { ft }, arch),
                Kind::Arch => self.recess(&w, p, ft, arch, dress),
                _ => if ft > fa {
                    let h = self.holes(p, fa, ft, arch, false);
                    self.panel(&w, "Wall", p.a, p.b, zf(fa), zf(ft), &h, dress);
                    self.irons(&w, p, fa, ft - arch as i32);
                }
            }
            if l.f0 == 0 && (p.door || (p.a + p.b) / 2.0 > shops) { self.base(&w, l, p, front) }
        }
        let zt = zf(ft);
        for (a, b) in [(x0, 0.0), (l.us[n], x1)] { if b - a > 0.02 { self.q(&w, self.brick(), a, b, 0.0, zf(fa), zt); if l.f0 == 0 && shops < 0.1 { self.q(&w, "Base", a, b, 0.0, 0.0, GH) } } }
        // the courses of stone: over the base, round the shaft, under the arches
        let band = |s: &mut Self, z0: f64, z1: f64, o: f64| { let (a, b) = B::ends(l.di, x0, x1, l.e0, l.e1, o, 0.0); s.bs(&w, "Trim", a, b, 0.0, o, z0, z1, "k", "ft") };
        if l.f0 == 0 && l.f1 > 1 { band(self, GH - 0.36, GH + 0.06, 0.14) }
        if arch && ft - 1 > fa { band(self, zf(ft - 1) + 0.12, zf(ft - 1) + 0.42, 0.13) }
        for (f, _) in self.tiers() { if f > fa && f < ft - 1 { band(self, zf(f) - 0.32, zf(f) + 0.05, 0.16) } }
        if l.f0 > 0 && self.m.mid() && l.di != 2 { band(self, zf(l.f0), zf(l.f0) + 0.3, 0.07) }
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
        if self.sh < 3 && front && self.n >= 4 && n >= 3 { self.gables(&w, &parts, l.us[n], zt) }
        self.quoins(l, zf(fa), zt);
    }
    /// Stepped gables break the parapet: one over every tall arch, else over a bay window every 32 m or so.
    fn gables(&mut self, w: &Wall, parts: &[Ft], len: f64, z: f64) {
        let mid = |f: &Ft| (f.a + f.b) / 2.0;
        let bays: Vec<Ft> = parts.iter().filter(|f| f.k == if self.sh == 1 { Kind::Arch } else { Kind::Bay }).copied().collect();
        let k = rnd(len / 32.0);
        let over: Vec<Ft> = if self.sh == 1 { bays } else if k > 1 { B::marks(bays.len(), k).into_iter().map(|i| bays[i]).collect() } else { bays.iter().min_by(|a, b| (mid(a) - len / 2.0).abs().total_cmp(&(mid(b) - len / 2.0).abs())).copied().into_iter().collect() };
        let up = if self.n < 7 { 2.7 } else { 3.3 };
        for f in over {
            let half = ((f.b - f.a) / 2.0 + 0.1).max(1.5);
            let g = Wall { a: w.p(mid(&f), 0.06), ..*w };
            self.gable(&g, half, z + 0.02, up);
            self.oriel(&g, 0.0, z + 1.1, cl(half * 0.5, 0.8, 1.6), up - 1.4);
        }
    }
    /// S1: the tall arches of an axis, one over the other: a recess between brick jambs with stones in them, windows and iron
    /// balconies on its back wall, a ring of stones round its head. The floors below and above are plain wall.
    fn recess(&mut self, w: &Wall, p: &Ft, ft: i32, arch: bool, dress: u8) {
        let (c, ww) = ((p.a + p.b) / 2.0, p.b - p.a - 2.0 * JAMB);
        let (a, b, dp) = (c - ww / 2.0, c + ww / 2.0, cl(ww * 0.5, 0.6, 2.3));
        let (tiers, near, far) = (self.tiers(), self.m.near(), self.m.l == 2);
        let (lo, hi) = (tiers[0].0, tiers[tiers.len() - 1].1);
        for (f0, f1, k) in [(1, lo, false), (hi, ft, arch)] { if f1 > f0 { let h = self.holes(p, f0, f1, k, false); self.panel(w, "Wall", p.a, p.b, zf(f0), zf(f1), &h, dress) } }
        let back = Wall { a: w.p(0.0, -dp), ..*w };
        let deep = dp > 1.5; // room for a balcony
        for (f0, f1) in tiers {
            let (z0, z1, t) = (zf(f0), zf(f1), zf(f1) - 0.42);
            let rise = (ww / 2.0).min(t - z0 - 0.7);
            let sp = t - rise;
            self.info.area -= ww * dp * (f1 - f0) as f64;
            // the wall round it, its sides and its head
            let brick = self.brick();
            self.q(w, brick, p.a, a, 0.0, z0, z1);
            self.q(w, brick, b, p.b, 0.0, z0, z1);
            let arc = if far { let q = t - rise * 0.2; vec![[a, q], [b, q]] } else { self.bow(a, b, t, rise, 0.0) };
            let (top, side) = (if far { arc[0][1] } else { t }, arc[0][1]);
            self.q(w, brick, a, b, 0.0, top, z1);
            if !far {
                let m = arc.len() / 2;
                let mut l = vec![[a, t]]; l.extend(&arc[..=m]);
                let mut r = vec![[b, t]]; r.extend(&arc[m..]);
                for f in [l, r] { let q: Vec<V3> = f.iter().map(|q| w.at(q[0], 0.0, q[1])).collect(); self.m.poly_uv(brick, &q, &f, [0.0; 2]) }
            }
            self.m.quad(brick, w.at(a, 0.0, z0), w.at(a, -dp, z0), w.at(a, -dp, side), w.at(a, 0.0, side));
            self.m.quad(brick, w.at(b, -dp, z0), w.at(b, 0.0, z0), w.at(b, 0.0, side), w.at(b, -dp, side));
            for q in arc.windows(2) { self.m.quad(brick, w.at(q[0][0], -dp, q[0][1]), w.at(q[1][0], -dp, q[1][1]), w.at(q[1][0], 0.0, q[1][1]), w.at(q[0][0], 0.0, q[0][1])) }
            self.lid(w, "Trim", a, b, -dp, 0.0, z0 + 0.05);
            // its back wall: a pair of windows to a floor, doors where they have a balcony, a great arched one in its head
            let (f2, z2) = (f1 - 1, zf(f1 - 1));
            let mut h = vec![];
            for f in f0..f2 { for (x0, x1) in B::twins(p) { let z = zf(f); h.push(if deep && !far { Hole { a: x0, b: x1, s: z + 0.14, t: z + 2.62, k: Pane::Leaf } } else { Hole { a: x0, b: x1, s: z + 0.82, t: z + 2.62, k: Pane::Sash } }) } }
            self.panel(&back, "Wall", a, b, z0, z2, &h, dress);
            let (e, tt) = (cl(ww * 0.29, 0.4, 1.4), top - cl(ww * 0.12, 0.3, 0.55));
            self.panel(&back, "Wall", a, b, z2, top, &[Hole { a: c - e, b: c + e, s: z2 + 0.14, t: tt, k: Pane::Arch }], dress);
            if deep { for f in f0 + 1..f1 {
                let z = zf(f);
                self.bs(&back, "Trim", a, b, 0.0, 0.95, z - 0.12, z + 0.04, "klr", "ft");
                self.rail(&back, a, b, 0.9, z + 0.04, 1.0);
            } }
            if ww > 2.6 { self.balusters(w, 0, a, b, 0, 0, z0 + 0.05) }
            // its jambs are toothed in brick, and stones stand round its head
            if far { self.q(w, "Trim", a - 0.42, b + 0.42, 0.05, top, z1 - 0.04); continue }
            let k = rnd((sp - z0) / (FL / 4.0)).max(1);
            let st = (sp - z0) / k as f64;
            for q in 0..k {
                let (e, i, z) = (if q % 2 == 0 { 0.52 } else { 0.3 }, if q % 2 == 0 { 0.3 } else { 0.52 }, z0 + st * q as f64);
                for (u0, u1, s) in [(a - e, a, -1.0), (b, b + e, 1.0)] {
                    self.q(w, "Wall", u0, u1, 0.05, z + 0.03, z + st - 0.03);
                    if near { let (u, o) = (if s < 0.0 { a + 0.02 } else { b - 0.02 }, if s < 0.0 { [0.05, -i] } else { [-i, 0.05] }); self.m.quad("Wall", w.at(u, o[0], z + 0.03), w.at(u, o[1], z + 0.03), w.at(u, o[1], z + st - 0.03), w.at(u, o[0], z + st - 0.03)) }
                }
            }
            let outer = self.bow(a, b, t, rise, 0.38);
            self.ring(w, &arc, &outer, 0.1, 0.0);
            if near { self.bx(w, "Trim", c - 0.24, c + 0.24, 0.0, 0.2, t - 0.12, z1 - 0.02, "k") }
        }
    }
    /// an iron rail along a balcony's edge, its bars `gap` times as far apart as usual
    #[allow(clippy::too_many_arguments)]
    fn rail(&mut self, w: &Wall, u0: f64, u1: f64, o: f64, z: f64, gap: f64) {
        if self.m.l == 1 { self.q(w, "Iron", u0, u1, o, z + 0.5, z + 0.95) }
        if !self.m.near() { return }
        for (h, t) in [(0.1, 0.05), (0.9, 0.06)] { self.bx(w, "Iron", u0, u1, o - 0.03, o + 0.03, z + h, z + h + t, "lrb") }
        let k = rnd((u1 - u0) / (gap * match self.big { 0 => 0.24, 1 => 0.34, 2 => 0.5, _ => 0.75 })).max(1);
        for q in 1..k { let u = u0 + (u1 - u0) * q as f64 / k as f64; self.bx(w, "Iron", u - 0.02, u + 0.02, o, o, z, z + 0.92, "btlr") }
    }
    /// Quoins of brick up the corners that a street sees: long and short, out of the wall by half a brick.
    fn quoins(&mut self, l: &Line, z0: f64, z1: f64) {
        if l.di % 2 == 1 || self.m.l == 2 { return }
        for (e, u, s) in [(l.e0, 0.0, 1.0), (l.e1, l.us[l.run.len()], -1.0)] {
            let z1 = z1 - 0.62;
            if e != 1 || (l.di == 2 && s < 0.0) || z1 < z0 + 0.5 { continue } // (none on the north west one)
            let k = rnd((z1 - z0) / (FL / 4.0)).max(1);
            let st = (z1 - z0) / k as f64;
            for q in 0..k {
                let (p, r) = if q % 2 == 0 { (0.56, 0.34) } else { (0.34, 0.56) };
                let (a, b) = if s > 0.0 { (u - 0.05, u + p) } else { (u - p, u + 0.05) };
                let z = z0 + st * q as f64;
                self.skin(&l.w, "Wall", a, b, -r, 0.05, z + 0.03, z + st - 0.03, if s > 0.0 { "fl" } else { "fr" });
            }
        }
    }
    /// Cornice and parapet, tiled slope or balustrade.
    #[allow(clippy::too_many_arguments)]
    fn edge(&mut self, w: &Wall, di: usize, u0: f64, u1: f64, e0: i32, e1: i32, z: f64, top: Top, floors: i32) {
        let near = self.m.near();
        let far = self.m.l == 2;
        let ends = |o: f64, i: f64| B::ends(di, u0, u1, e0, e1, o, i);
        match top {
            Top::On => { let (a, b) = ends(0.1, 0.0); if self.m.mid() { self.bs(w, "Trim", a, b, 0.0, 0.1, z - 0.12, z + 0.16, "k", "f") } else { self.q(w, "Trim", a, b, 0.07, z - 0.14, z + 0.2) } }
            Top::Slope => self.slope(w, u0, u1, e0, e1, z),
            Top::Terrace | Top::Para => {
                let rail = top == Top::Terrace;
                // (a terrace has a slim course only: brick, then its coping, one clean line for every step)
                let (o, lo) = if rail { (0.16, 0.24) } else if floors >= 2 { (0.45, 0.66) } else { (0.3, 0.5) };
                if rail {} else if near && (di < 2 || self.big == 0) { self.corbels(w, u0, u1, z - lo, z - 0.24, o * 0.62) } else { self.q(w, "Corb", u0, u1, 0.07, z - lo, z - 0.24) }
                let (a, b) = ends(o, 0.0);
                if far { self.m.quad("Trim", w.at(a, o, z - 0.24), w.at(b, o, z - 0.24), w.at(b, o, z + 0.02), w.at(a, o, z + 0.02)); self.lid(w, "Trim", a, b, 0.0, o, z + 0.02) }
                else { self.bs(w, "Trim", a, b, 0.0, o, z - 0.24, z + 0.02, "k", "ft") }
                if rail { return self.ledge(w, di, u0, u1, e0, e1, z) }
                let (a, b) = ends(0.0, 0.32);
                if near { self.bx(w, "Wall", a, b, -0.32, 0.0, z, z + PAR, "bt") } else { self.skin(w, "Wall", a, b, -0.32, 0.0, z, z + PAR, "fk"); if e0 == 0 { self.skin(w, "Wall", a, b, -0.32, 0.0, z, z + PAR, "l") } if e1 == 0 { self.skin(w, "Wall", a, b, -0.32, 0.0, z, z + PAR, "r") } }
                let (a, b) = ends(0.1, 0.4);
                self.bs(w, "Trim", a, b, -0.4, 0.1, z + PAR, z + PAR + 0.17, "", "fkt");
                // small piers break it, one every second bay or so
                if far { return }
                let k = rnd((u1 - u0) / 5.0).max(1);
                for q in 0..=k {
                    if (q == 0 && e0 != 1) || (q == k && e1 != 1) || (di % 2 == 1 && (q == 0 || q == k)) { continue }
                    let u = if q == 0 { u0 + 0.21 } else if q == k { u1 - 0.21 } else { u0 + (u1 - u0) * q as f64 / k as f64 };
                    let g = if q == 0 || q == k { 0.33 } else { 0.27 }; // (the coping ends inside it)
                    self.bs(w, "Wall", u - g, u + g, -0.45, 0.14, z + 0.02, z + PAR + 0.45, "bt", "fk");
                    self.bs(w, "Trim", u - g - 0.08, u + g + 0.08, -0.52, 0.22, z + PAR + 0.45, z + PAR + 0.62, "", "ft");
                    if q == 0 || q == k { let c = w.at(u, -0.15, z + PAR + 0.62); self.urn(c, 1.0) }
                }
            }
        }
    }
    /// the row of small brackets under a cornice
    #[allow(clippy::too_many_arguments)]
    fn corbels(&mut self, w: &Wall, u0: f64, u1: f64, z0: f64, z1: f64, o: f64) {
        let k = rnd((u1 - u0) / match self.big { 0 => 0.65, 1 => 0.95, _ => 1.4 }).max(1);
        for q in 0..k { let u = u0 + (u1 - u0) * (q as f64 + 0.5) / k as f64; self.bx(w, "Trim", u - 0.14, u + 0.14, 0.0, o, z0, z1, "kt") }
    }
    /// a stone balustrade on a wall's edge
    #[allow(clippy::too_many_arguments)]
    fn balusters(&mut self, w: &Wall, di: usize, u0: f64, u1: f64, e0: i32, e1: i32, z: f64) {
        let (o0, o1) = (-0.3, 0.02);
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
        for q in 0..k { let u = a + (b - a) * (q as f64 + 0.5) / k as f64; self.bx(w, "Trim", u - 0.09, u + 0.09, -0.21, -0.07, z + 0.2, z + 0.78, if self.big > 0 { "btlr" } else { "bt" }) }
    }
    /// The edge of a terrace: brick under a stone coping, with a field of balusters in the middle of every two bays.
    #[allow(clippy::too_many_arguments)]
    fn ledge(&mut self, w: &Wall, di: usize, u0: f64, u1: f64, e0: i32, e1: i32, z: f64) {
        let (o0, o1, near) = (-0.3, 0.02, self.m.near());
        let (a, b) = B::ends(di, u0, u1, e0, e1, o1, -o0);
        if self.m.l == 2 { // brick and balusters as one face in the colour of both
            self.skin(w, "Quoin", a, b, o0, o1, z, z + 0.96, "fk");
            for (u, e, s) in [(a, e0, "l"), (b, e1, "r")] { if e != -1 { self.skin(w, "Quoin", u, u, o0, o1, z, z + 0.96, s) } }
            return self.lid(w, "Trim", a, b, o0 - 0.04, o1 + 0.06, z + 0.96);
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
                let far = self.big > 0 || z > 14.0;
                let n = rnd((x1 - x0) / match self.big { 0 if !far => 0.42, 0 | 1 => 0.54, _ => 0.8 }).max(1);
                for i in 0..n { let v = x0 + (x1 - x0) * (i as f64 + 0.5) / n as f64; self.bx(w, "Trim", v - 0.1, v + 0.1, -0.23, -0.05, z + 0.2, z + 0.8, if far { "btlr" } else { "bt" }) }
            } else { self.lid(w, "Balus", x0, x1, o0, o1, z + 0.12) } // (the sun comes through: open, but for its foot and its rail)
            u = x1;
        } }
        self.bs(w, "Wall", u, b, o0, o1, z, z + 0.8, "bt", "fk");
        if !near { for (u, e, s) in [(a, e0, "l"), (b, e1, "r")] { if e != -1 { self.skin(w, "Wall", u, u, o0, o1, z, z + 0.8, s) } } }
        let (a, b) = B::ends(di, u0, u1, e0, e1, o1 + 0.06, -o0 + 0.06);
        self.bs(w, "Trim", a, b, o0 - 0.06, o1 + 0.06, z + 0.8, z + 0.96, "", "fktlr");
    }
    fn urn(&mut self, c: V3, s: f64) {
        if self.m.l == 1 && self.big == 0 { return self.blob([c[0], c[1], c[2] + 0.2 * s], 0.24 * s, 0.7 * s, "Trim") }
        if !self.m.near() { return }
        let r = |r: f64| ngon(c[0], c[1], r * s, 6, 0.0);
        for (a, b, z0, z1) in [(0.13, 0.08, 0.0, 0.14), (0.08, 0.26, 0.14, 0.42), (0.26, 0.2, 0.42, 0.58), (0.2, 0.05, 0.58, 0.82)] { self.m.loft("Trim", &r(a), &r(b), c[2] + z0 * s, c[2] + z1 * s) }
    }
    /// Iron balconies and fire escapes down a column of windows.
    fn irons(&mut self, w: &Wall, p: &Ft, f0: i32, f1: i32) {
        if p.k != Kind::Iron && p.k != Kind::Escape { return }
        let esc = p.k == Kind::Escape;
        let c = (p.a + p.b) / 2.0;
        let (g, o) = if esc { ((p.b - p.a) / 2.0 + 0.1, 1.05) } else { (cl((p.b - p.a) * 0.36, 0.7, 1.05), 0.75) };
        for f in f0..f1 {
            let z = zf(f) + 0.1;
            if self.m.l == 2 { self.skin(w, if esc { "IronF" } else { "BalF" }, c - g, c + g, 0.0, o, z - 0.05, z + 0.4, "f"); continue }
            self.bs(w, if esc { "Iron" } else { "Trim" }, c - g, c + g, 0.0, o, z - 0.12, z, "k", "ft");
            for (p, q) in [([c - g, 0.0], [c - g, o]), ([c - g, o], [c + g, o]), ([c + g, o], [c + g, 0.0])] { let (e, l) = Wall::to(w.p(p[0], p[1]), w.p(q[0], q[1])); self.rail(&e, 0.0, l, -0.04, z, if esc { 2.0 } else { 1.0 }) }
            if !esc { let mut t = Dice::at(w.at(c, 1.0, z)); if self.m.near() && t.f() < 0.3 { let (a, b) = (w.at(c - g + 0.15, o - 0.02, z + 0.62), w.at(c + g - 0.15, o - 0.02, z + 0.62)); let m = t.of(&["Green", "Green2"]); self.drift(a, b, 0.17, 0.42, m) } }
            else if f + 1 < f1 { // the ladder up to the next one, to and fro
                let s = if f % 2 == 0 { 1.0 } else { -1.0 };
                let (ua, ub) = (c - s * (g - 0.45), c + s * (g - 0.35));
                let (z0, z1) = (z, z + FL - 0.1);
                for o in [0.3, 0.78] {
                    let r = |u: f64, zz: f64| w.at(u, o, zz);
                    let v = [r(ua - 0.09 * s, z0), r(ua + 0.09 * s, z0), r(ub + 0.09 * s, z1), r(ub - 0.09 * s, z1)];
                    let mut k = v; k.reverse();
                    if self.m.near() || s > 0.0 { self.m.poly("Iron", &v) }
                    if self.m.near() || s < 0.0 { self.m.poly("Iron", &k) }
                }
                if self.m.near() && self.big < 2 { for q in 1..7 { let t = q as f64 / 7.0; let u = ua + (ub - ua) * t; self.bx(w, "Iron", u - 0.08, u + 0.08, 0.3, 0.78, z0 + (z1 - z0) * t, z0 + (z1 - z0) * t + 0.04, "lrbk") } }
            }
        }
    }
    /// A bay window through all floors, with its share of the wall round it.
    fn stack(&mut self, w: &Wall, l: &Line, p: &Ft, ft: i32, fb: i32, arch: bool) {
        let (len, c) = (p.b - p.a, (p.a + p.b) / 2.0);
        let bw = len - cl(len * 0.13, 0.25, 0.7);
        let (a, b) = (c - bw / 2.0, c + bw / 2.0);
        let fa = l.f0.max(1);
        for (x0, x1) in [(p.a, a), (b, p.b)] { self.panel(w, "Wall", x0, x1, zf(fa), zf(ft), &[], 1) }
        if ft > fb { // over it a pair of arched windows with a balcony on its roof
            let e = cl(bw * 0.27, 0.62, 1.05);
            let mut h = vec![];
            let z = zf(fb);
            for x in if bw > 2.8 { vec![c - e - 0.16, c + 0.16] } else { vec![c - e / 2.0] } { h.push(Hole { a: x, b: x + e, s: z + 0.5, t: z + 2.72, k: if arch { Pane::Arch } else { Pane::Sash } }) }
            self.panel(w, "Wall", a, b, z, zf(ft), &h, 1);
        }
        let ground = l.f0 == 0 && self.gr == 1;
        let z1 = zf(fb) - if ft > fb { 0.0 } else { 0.7 };
        if z1 < zf(fa) + 1.0 && !ground { return self.panel(w, "Wall", a, b, zf(fa), zf(ft), &[], 0) }
        if z1 < zf(ft) && ft == fb { self.q(w, self.brick(), a, b, 0.0, z1, zf(ft)) }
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
        self.bay_faces(&r, "Wall", zf(fa), z1, fa, fb);
        // a course of stone over the base, one sill all round at every floor, level with those of the wall, and a stone top
        let mut rings: Vec<(i32, V3)> = (fa..fb).map(|f| (f, [zf(f) + 0.64, 0.18, 0.08])).collect();
        if ground { rings.insert(0, (fa, [zf(fa) - 0.1, 0.24, 0.1])) }
        rings.push((fb, [z1 - 0.12, 0.3, 0.2]));
        for (f, [z, h, o]) in rings {
            if f < fb && self.m.l == 2 { continue }
            let q = ring(o);
            for k in 0..3 { self.m.quad("Trim", at(q[k], z), at(q[k + 1], z), at(q[k + 1], z + h), at(q[k], z + h)) }
            if f == fb || (self.m.near() && !self.high(z)) { self.m.poly("Trim", &q.map(|p| at(p, z + h))) }
            if f == fb && self.m.near() { let mut q = q.map(|p| at(p, z)); q.reverse(); self.m.poly("Trim", &q) }
        }
        let shop = self.gr == 2 && self.fronts.last().is_some_and(|f| c < B::side_shops(&f.2));
        if !ground && l.di != 0 && !shop { // corbelled out over the base
            let (lo, hi) = ([w.p(a + 0.25, 0.0), w.p(a + 0.4, 0.05), w.p(b - 0.4, 0.05), w.p(b - 0.25, 0.0)], ring(0.0));
            self.m.loft("Trim", &lo, &hi, GH - 0.95, GH);
        }
        // its roof: a low balustrade, or a small tiled hood
        let z = z1 + 0.18;
        if ft == fb {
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
        if !self.m.near() { return self.skin(w, "Balus", u0, u1, -0.18, 0.0, z, z + 0.8, self.m.pick("", "fkt", "fk")) }
        self.bx(w, "Trim", u0, u1, -0.22, 0.02, z + 0.68, z + 0.82, "");
        let k = rnd((u1 - u0) / if self.big == 0 { 0.32 } else { 0.45 }).max(1);
        for q in 0..k { let u = u0 + (u1 - u0) * (q as f64 + 0.5) / k as f64; self.bx(w, "Trim", u - 0.07, u + 0.07, -0.17, -0.03, z, z + 0.68, if self.big > 0 || z > 14.0 { "btlr" } else { "bt" }) }
        self.bx(w, "Trim", u0 - 0.1, u0 + 0.1, -0.24, 0.04, z, z + 0.92, "b"); self.bx(w, "Trim", u1 - 0.1, u1 + 0.1, -0.24, 0.04, z, z + 0.92, "b");
    }
    fn bay_faces(&mut self, r: &[V2; 4], mat: &str, z0: f64, z1: f64, f0: i32, f1: i32) {
        for k in 0..3 {
            let (w, l) = Wall::to(r[k], r[k + 1]);
            if self.m.l == 2 && k != 1 { self.q(&w, if mat == "Wall" { "BayS" } else { mat }, 0.0, l, 0.0, z0, z1); continue } // from afar its sides are one colour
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
            self.panel(&w, mat, 0.0, l, z0, z1, &h, 0);
            if self.m.near() { for f in f0.max(1)..f1 { let z = zf(f); if z + 0.7 < z1 && !self.high(z) { self.q(&w, "Head", 0.22, l - 0.22, 0.015, z + 0.10, z + 0.50) } } }
        }
    }
    /// The ground floor of a part of a wall.
    fn base(&mut self, w: &Wall, l: &Line, p: &Ft, front: bool) {
        let (len, c, gr) = (p.b - p.a, (p.a + p.b) / 2.0, self.gr);
        if p.k == Kind::Bay && gr == 1 {
            let bw = len - cl(len * 0.13, 0.25, 0.7);
            for (a, b) in [(p.a, c - bw / 2.0), (c + bw / 2.0, p.b)] { self.panel(w, "Base", a, b, 0.0, GH, &[], 0); if self.m.mid() { self.bs(w, "Trim", a, b, 0.0, 0.1, PV, 0.75, "k", "ft") } }
            return;
        }
        if p.door {
            // up a few steps from a front garden, level with the pavement otherwise
            let s = if gr == 1 { if l.di == 0 { 0.95 } else { 0.45 } } else { PV + 0.02 };
            let ww = cl(len * 0.6, 1.1, 1.6);
            let door = Hole { a: c - ww / 2.0, b: c + ww / 2.0, s, t: if gr == 1 { 3.72 } else { 3.3 }, k: Pane::Door };
            let mut h = vec![door];
            // under an arch there is room for a slim window to each side of it
            if len > 5.0 { for q in [-1.0, 1.0] { let x = c + q * (1.56 + len / 2.0) / 2.0; h.push(Hole { a: x - 0.36, b: x + 0.36, s: 1.75, t: 3.55, k: Pane::Sash }) } }
            self.panel(w, "Base", p.a, p.b, 0.0, GH, &h, if len > 5.0 { 2 } else { 0 });
            if self.m.l == 2 { self.q(w, "Door", door.a, door.b, 0.09, s, door.t - 0.7) }
            self.portal(w, &door, len);
            if s > 0.3 { self.stoop(w, c, ww + 0.5, s, if l.di == 0 { self.fy - 0.12 } else { 0.85 }) }
            let q = w.p(c, 0.0);
            self.ways.push((if l.di == 0 { 0 } else { 1 }, q));
            return;
        }
        if gr == 3 && front && l.di == 1 { // round arches along the side street
            let k = rnd(len / 2.7).max(1);
            let h: Vec<Hole> = (0..k).map(|i| { let (u, e) = (p.a + len * (i as f64 + 0.5) / k as f64, cl(len / k as f64 * 0.62, 0.9, 1.75) / 2.0); Hole { a: u - e, b: u + e, s: 0.95, t: 3.6, k: Pane::Arch } }).collect();
            return self.panel(w, "Base", p.a, p.b, 0.0, GH, &h, 1);
        }
        let h = if p.k == Kind::Bay || p.k == Kind::Arch { let k = rnd(len / 2.4).max(1); (0..k).flat_map(|i| self.holes(&Ft { a: p.a + len * i as f64 / k as f64, b: p.a + len * (i + 1) as f64 / k as f64, k: Kind::Pair, door: false }, 0, 1, false, true)).collect() } else { self.holes(p, 0, 1, false, true) };
        self.panel(w, "Base", p.a, p.b, 0.0, GH, &h, 2);
        if self.m.mid() { self.bs(w, "Trim", p.a, p.b, 0.0, 0.1, PV, 0.75, "k", "ft") }
        if gr == 1 && front && l.di == 1 { let (a, b) = (w.at(p.a + 0.3, 0.5, PV), w.at(p.b - 0.3, 0.5, PV)); self.drift(a, b, 0.36, 0.8, "Green") }
    }
    /// The stone frame of a house door: pilasters, a carved gable over the arch, a lamp to each side.
    fn portal(&mut self, w: &Wall, h: &Hole, len: f64) {
        let (c, g) = ((h.a + h.b) / 2.0, ((h.b - h.a) / 2.0 + 0.62).min(len / 2.0 - 0.04));
        let under = self.gr == 3 && w.o[1] < -0.5; // the porch is over it: a flat top, no gable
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
        self.bx(w, "Base", c - 0.17, c + 0.17, o, o + 0.08, za + 0.03, za + 0.36, "k");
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
    /// S2: the free roof beside the corner tower, the larger of what lies behind it and what lies to its left.
    fn free(&self) -> Option<Box4> {
        let (c, a, _, _) = self.tower?;
        let r = [self.xs[0], self.ys[0], self.xs[self.nx as usize], self.ys[self.ny as usize]];
        let (x, y) = (c[0] - a - 0.25, c[1] + a + 0.25);
        Some(if (r[3] - y) * (r[2] - r[0]) >= (x - r[0]) * (r[3] - r[1]) { [r[0], y, r[2], r[3]] } else { [r[0], r[1], x, r[3]] })
    }
    fn roofs(&mut self) {
        let mut hs = self.h.clone();
        hs.sort();
        hs.dedup();
        for f in hs { for (i0, i1, j0, j1) in self.rects(f) {
            let (r, z) = ([self.xs[i0 as usize], self.ys[j0 as usize], self.xs[i1 as usize], self.ys[j1 as usize]], zf(f));
            if self.sh == 3 && f == self.n && self.n > 2 { self.crown_top(r, z); continue }
            self.flat("Deck", r, z + 0.02);
            // which sides are open to the air
            let open = [(i0..i1).any(|i| self.hh(i, j0 - 1) < f), (j0..j1).any(|j| self.hh(i1, j) < f), (i0..i1).any(|i| self.hh(i, j1) < f), (j0..j1).any(|j| self.hh(i0 - 1, j) < f)];
            match self.free() { Some(q) => self.deck(q, z + 0.02, [q[1] <= r[1], q[2] >= r[2], true, true]), None => self.deck(r, z + 0.02, open) }
        } }
        self.stacks();
        self.info.trays.sort_by(|a, b| b.area().total_cmp(&a.area()));
    }
    /// A flat roof: handed over to the player's roof garden where it is wide enough, else a terrace of its own.
    fn deck(&mut self, r: Box4, z: f64, open: [bool; 4]) {
        if r[2] - r[0] < 9.8 || r[3] - r[1] < 9.8 { return if self.sh == 3 { self.terrace(r, z, open) } }
        let g = open.map(|o| if o { 0.45 } else { 0.1 });
        self.info.trays.push(Tray { x0: r[0] + g[3], y0: r[1] + g[0], x1: r[2] - g[1], y1: r[3] - g[2], z })
    }
    /// chimneys on the parapets off the streets
    fn stacks(&mut self) {
        let (x0, x1, y0, y1) = (self.xs[0], self.xs[self.nx as usize], self.ys[0], self.ys[self.ny as usize]);
        let (z, mut t) = (zf(self.n), Dice::at([x0, y1, 8.0]));
        if self.sh == 1 { for (u, k) in [(t.u(0.18, 0.3), true), (t.u(0.7, 0.82), x1 - x0 > 10.0)] { if k { self.chimney(x0 + (x1 - x0) * u, y1 - 0.1, z, 2.3, true) } } }
        if self.sh == 2 { self.chimney(x0 + 0.1, y0 + (y1 - y0) * t.u(0.5, 0.7), z, 2.3, false); self.chimney(x0 + (x1 - x0) * 0.72, y1 - 0.1, z, 2.3, true) }
    }
    /// A gable that climbs in steps from z, `up` high, its middle at u = 0.
    fn gable(&mut self, w: &Wall, half: f64, z: f64, up: f64) {
        if self.m.l == 2 { // from afar its steps are a slope
            let (h, z1) = (half * 0.32, z + up);
            let p = [[-half, z], [half, z], [half, z + up * 0.2], [h, z1], [-h, z1], [-half, z + up * 0.2]];
            let f: Vec<V3> = p.iter().map(|q| w.at(q[0], 0.0, q[1])).collect();
            let b: Vec<V3> = p.iter().rev().map(|q| w.at(q[0], -0.42, q[1])).collect();
            self.m.poly("Wall", &f); self.m.poly("Wall", &b);
            for k in 1..5 { let (a, b, d) = (p[k], p[k + 1], 0.16); self.m.quad("Trim", w.at(a[0], 0.1, a[1]), w.at(a[0], -0.5, a[1]), w.at(b[0], -0.5, b[1]), w.at(b[0], 0.1, b[1])); if k > 1 { self.m.quad("Trim", w.at(b[0], 0.1, b[1] - 2.0 * d), w.at(a[0], 0.1, a[1] - 2.0 * d), w.at(a[0], 0.1, a[1]), w.at(b[0], 0.1, b[1])) } }
            return;
        }
        let k = if half > 3.2 { 5 } else { 4 };
        let g = |q: usize| half * (1.0 - 0.86 * q as f64 / k as f64);
        for q in 0..k {
            let (a, za, zb) = (g(q), z + up * q as f64 / k as f64, z + up * (q + 1) as f64 / k as f64);
            self.bs(w, "Wall", -a, a, -0.42, 0.0, za, zb, "bt", "fklr");
            if q + 1 == k { self.bs(w, "Trim", -a - 0.07, a + 0.07, -0.5, 0.1, zb, zb + 0.15, "", "fklrt"); continue }
            for (p, r) in [(-a - 0.07, -g(q + 1)), (g(q + 1), a + 0.07)] { self.bs(w, "Trim", p, r, -0.5, 0.1, zb, zb + 0.15, "", "fklrt") }
        }
        let c = w.at(0.0, -0.2, z + up + 0.15);
        self.urn(c, 1.3);
    }
    /// An arched window set on a gable in a stone frame.
    fn oriel(&mut self, w: &Wall, c: f64, z: f64, ww: f64, h: f64) {
        if self.m.l == 2 { self.q(w, "Trim", c - ww / 2.0 - 0.2, c + ww / 2.0 + 0.2, 0.04, z - 0.15, z + h); self.gl(w, "Glass", c - ww / 2.0, c + ww / 2.0, 0.09, z, z + h - 0.2); return }
        let (a, b, t, e) = (c - ww / 2.0, c + ww / 2.0, z + h, 0.24);
        let (p, q) = (self.arc(a, b, t, 0.0), self.arc(a, b, t, e));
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
        self.bs(w, "Trim", a, b, back, o, z - 0.15, z + h, "kbt", self.m.pick("", "flr", "f"));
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
        self.m.quad("Trim", a, b, d, c);
        if self.m.mid() { self.m.quad("Trim", c, d, k, g) }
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
        if self.m.mid() { let [a, b] = f(hi - 0.16, zt - 0.05); let [c, d] = f(hi - 0.16, zt + 0.32); self.m.quad("Trim", b, a, c, d) }
        let n = rnd((u1 - u0) / BAY).max(1);
        // (clear of the corners, where the slopes lean toward each other)
        let (g, n) = (if u1 - u0 > 5.0 { 0.9 } else { 0.0 }, if n > 3 { n - 1 } else { n });
        for q in 0..n { let u = u0 + g + (u1 - u0 - 2.0 * g) * (q as f64 + 0.5) / n as f64; self.dormer(w, u, z + 0.5, 0.02, h / (lo - hi), 1.35) }
    }
    /// S3: the deck in the ring of slopes, with the brick house of the water tank in the middle of its back.
    fn crown_top(&mut self, r: Box4, z: f64) {
        let (r, z) = ([r[0] + LEAN, r[1] + LEAN, r[2] - LEAN, r[3] - LEAN], z + 0.06);
        self.flat("Deck", r, z);
        let (l, d) = (r[2] - r[0], r[3] - r[1]);
        let s = cl(l.min(d) * 0.46, 2.4, if l > 45.0 { 5.4 } else { 4.4 }).min(l.min(d) - 0.6).max(1.4);
        let (x, y) = ((r[0] + r[2] - s) / 2.0, r[3] - 0.3 - s);
        self.tank(x, y, s, z);
        // what is free: to both sides of it, else before it
        let g = 0.2;
        if x - r[0] >= 9.9 && d >= 9.4 { for (x0, x1) in [(r[0] + g, x - 0.5), (x + s + 0.5, r[2] - g)] { self.info.trays.push(Tray { x0, y0: r[1] + g, x1, y1: r[3] - g, z }) } }
        else if l >= 9.4 && y - r[1] >= 9.6 { self.info.trays.push(Tray { x0: r[0] + g, y0: r[1] + g, x1: r[2] - g, y1: y - 0.4, z }) }
    }
    /// The water tank's house: brick, tall blind arches, a tiled hat.
    fn tank(&mut self, x: f64, y: f64, s: f64, z: f64) {
        let h = cl(s * 1.2, 3.0, 5.6);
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
                self.panel(&w, "Wall", 0.0, l, GH, zr + 0.25, &h, 0);
                if self.m.near() && win { for f in 1..n { let z = zf(f); self.q(&w, "Head", v0 - 0.06, v1 + 0.06, 0.02, z + 2.7, z + 3.0) } }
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
            self.panel(&w, "Wall", 0.0, l, zr + 0.25, zt, &[Hole { a: u0, b: u1, s: zr + 1.3, t: zt - 0.5, k: Pane::Arch }], 0);
        }
        let near = self.m.near();
        for f in 1..=n + 1 {
            let (z, h, o) = if f == n + 1 { (zt - 0.05, 0.35, 0.34) } else if f == n || f == 1 { (zf(f) - 0.3, 0.42, 0.22) } else { (zf(f) + 0.62, 0.18, 0.08) };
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
        let (a, b) = if along { (0.75, 0.52) } else { (0.52, 0.75) };
        self.m.bx("Wall", x - a, y - b, z, x + a, y + b, z + h, "bt");
        self.m.bx("Trim", x - a - 0.1, y - b - 0.1, z + h, x + a + 0.1, y + b + 0.1, z + h + 0.18, "");
        if !self.m.near() { return }
        for q in [-0.42, 0.0, 0.42] { let (u, v) = if along { (x + q, y) } else { (x, y + q) }; self.m.prism("Pot", &ngon(u, v, 0.14, 6, 0.0), z + h + 0.18, z + h + 0.75, Some("Iron"), None) }
    }
    /// A setback people use: paving, a low hedge in a box here and there along its open edges, now and then a table.
    fn terrace(&mut self, r: Box4, z: f64, open: [bool; 4]) {
        self.flat("Terr", r, z + 0.03);
        let (mut t, p) = (Dice::at([r[0], r[1], z]), rect(r[0], r[1], r[2], r[3]));
        if self.m.l == 2 || (r[2] - r[0]).min(r[3] - r[1]) < 1.6 { return }
        for e in 0..4 {
            if !open[e] { continue }
            let (w, l) = Wall::to(p[e], p[(e + 1) % 4]);
            let k = rnd((l - 1.6) / 6.5);
            for q in 0..k {
                let (c, h) = (l * (q as f64 + 0.5) / k as f64, t.u(0.4, 0.6));
                self.bx(&w, "Wood", c - 1.1, c + 1.1, -1.05, -0.5, z, z + 0.42, "b");
                let (a, b, m) = (w.at(c - 1.0, -0.78, z + 0.4), w.at(c + 1.0, -0.78, z + 0.4), t.of(&["Green", "Green2"]));
                self.drift(a, b, 0.25, h, m);
                if q % 3 == 1 && self.m.near() { let v = w.at(l * q as f64 / k as f64, -1.5, z + 0.03); self.table(v) }
            }
        }
    }
    /// a round stone table with two chairs
    fn table(&mut self, [x, y, z]: V3) {
        self.m.prism("Trim", &ngon(x, y, 0.4, 8, 0.0), z + 0.66, z + 0.73, Some("Trim"), None);
        self.m.bx("Iron", x - 0.06, y - 0.06, z, x + 0.06, y + 0.06, z + 0.66, "bt");
        for s in [-1.0, 1.0] { let q = x + s * 0.75; self.m.bx("Iron", q - 0.2, y - 0.2, z + 0.36, q + 0.2, y + 0.2, z + 0.42, ""); self.m.bx("Iron", q + s * 0.17 - 0.03, y - 0.2, z, q + s * 0.17 + 0.03, y + 0.2, z + 0.85, "b") }
    }

    // ---------------------------------------------------------------- the street
    fn street(&mut self) {
        let (w, d) = (self.w / 2.0, self.d / 2.0);
        self.m.prism("Pave", &rect(-w, -d, w, d), 0.0, PV, Some("Pave"), None);
        match self.gr { 1 => self.front_garden(), 2 => self.shops(), _ => self.porch() }
    }
    /// an iron rail on a low stone wall, a hedge behind it
    fn fence(&mut self, w: &Wall, a: f64, b: f64) {
        if b - a < 0.3 { return }
        self.bs(w, "Trim", a, b, -0.14, 0.14, 0.0, 0.5, "b", "fkt");
        if self.m.l > 0 { if self.m.l == 1 { self.q(w, "Iron", a, b, 0.0, 1.2, 1.32); self.q(w, "Iron", b, a, 0.0, 1.2, 1.32) } return }
        for z in [0.62, 1.2] { self.bx(w, "Iron", a, b, -0.03, 0.03, z, z + 0.05, "") }
        let n = rnd((b - a) / if self.big < 2 { 0.22 } else { 0.4 }).max(1);
        for q in 0..=n { let u = a + 0.02 + (b - a - 0.04) * q as f64 / n as f64; self.bx(w, "Iron", u - 0.014, u + 0.014, 0.0, 0.0, 0.5, 1.36, "btlr") }
    }
    /// GROUND 1: a rail along the pavement, hedges behind it, a gap for the steps to every door.
    fn front_garden(&mut self) {
        let (w, d) = (self.w / 2.0, self.d / 2.0);
        let y0 = self.ys[0];
        let wl = Wall::new([-w, -d + 0.35], [1.0, 0.0]);
        let mut doors: Vec<f64> = self.ways.iter().filter(|q| q.0 == 0).map(|q| q.1[0]).collect();
        doors.sort_by(f64::total_cmp);
        let mut a = -w + 0.15;
        for c in doors.into_iter().chain([w + 1.3]) {
            let b = c - 1.45;
            if b - a >= 0.5 {
                self.fence(&wl, a + w, b + w);
                let (ya, yb) = (-d + 0.55, y0 - 0.02);
                self.flat("Lawn", [a, ya, b, yb], PV + 0.09);
                let mut t = Dice::at([a, ya, 4.0]);
                self.drift([a + 0.1, ya + 0.32, PV + 0.05], [b - 0.1, ya + 0.32, PV + 0.05], 0.3, 0.85, "Green");
                let n = rnd((b - a) / 2.4).max(1);
                if yb - ya > 1.2 { for q in 0..n { let (x, r) = (a + (b - a) * (q as f64 + t.u(0.3, 0.7)) / n as f64, t.u(0.32, 0.5)); let m = t.of(&["Green2", "Green"]); if self.m.mid() { self.blob([x, ya + 0.95, PV + 0.05], r, r * 1.5, m) } } }
            }
            a = c + 1.45;
        }
    }
    /// how far the shops run along the side street: whole parts of the wall, about two fifths of it
    fn side_shops(parts: &[Ft]) -> f64 {
        let l = parts.last().map_or(0.0, |p| p.b);
        let mut e = 0.0;
        for p in parts { if p.door || p.b > 17.0 || (p.b > l * 0.62 && e > 0.0) { break } e = p.b; if e > l * 0.36 { break } }
        e
    }
    /// GROUND 2: shop fronts of stone and iron along the street, the house doors between them.
    fn shops(&mut self) {
        for (di, w, parts) in self.fronts.clone() {
            let len = parts.last().map_or(0.0, |p| p.b);
            if di == 1 { let e = B::side_shops(&parts); if e > 2.0 { self.shop_row(&w, -self.tower.map_or(0.0, |t| t.3), e, self.tower.is_some(), true) } continue }
            let mut a = 0.0;
            for p in parts.iter().filter(|p| p.door) { if p.a - a > 1.2 { self.shop_row(&w, a, p.a, true, true) } a = p.b }
            let e = len + self.tower.map_or(if self.east { OUT } else { 0.0 }, |t| t.3);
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
            // the board, and under it the ceiling of the window
            self.bs(w, "Door", x0, x1, if near { 0.0 } else { o - 0.3 }, o - 0.02, 3.12, 3.92, "kt", "f");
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
                let g = 0.012; // (its sides lie on the piers', a little before them)
                for (u, s) in [(d0 + g, "r"), (d1 - g, "l")] { self.skin(w, "Door", u, u, i0, o - 0.02, PV, 3.12, s) }
                self.leaves(w, d0, d1, PV + 0.03, 2.55, i0);
                self.gl(w, "Shop", d0, d1, i0, 2.62, 3.12);
                self.bs(w, "Door", g0, g1, 0.1, o - 0.08, PV, 0.62, "kb", "ft");
                if near { // a lit window with goods in it
                    self.q(w, "Room", g0, g1, 0.12, 0.62, 3.12);
                    for (u, s) in [(g0 + g, "r"), (g1 - g, "l")] { self.skin(w, "Room", u, u, 0.12, o - 0.1, 0.62, 3.12, s); self.skin(w, "Door", u, u, o - 0.1, o - 0.02, 0.62, 3.12, s) }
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
        // as many arches as put one of them before every house door
        let doors: Vec<f64> = self.ways.iter().filter(|q| q.0 == 0).map(|q| q.1[0] - xa).collect();
        let off = |n: usize| { let p = l / n as f64; doors.iter().map(|d| ((d / p).fract() - 0.5).abs() * p).fold(0.0, f64::max) + if !(2.3..=3.9).contains(&p) { 9.0 } else { 0.12 * (p - 2.9).abs() } };
        let m = rnd(l / 2.9).max(2);
        let n = (m.saturating_sub(6).max(1)..=m + 6).fold(m, |b, n| if off(n) < off(b) - 1e-6 { n } else { b });
        self.arcade(&s, l, n, zt);
        for (w, tower) in [(Wall::new([xb, yf + 0.5], [0.0, 1.0]), self.tower.is_some()), (Wall::new([xa, y0], [0.0, -1.0]), false)] { let l = dep - 0.5 - if tower { 0.5 } else { 0.0 }; if l > 0.1 { self.arcade(&w, l, 1, zt) } }
        // the deck and its edge
        self.flat("Terr", [xa, yf, xb, y0], GH + 0.03);
        if self.m.near() { self.m.quad("Trim", [xa, y0, zt + 0.01], [xb, y0, zt + 0.01], [xb, yf, zt + 0.01], [xa, yf, zt + 0.01]) }
        for (di, w, l) in [(0, s, l), (1, Wall::new([xb, yf], [0.0, 1.0]), dep), (3, Wall::new([xa, y0], [0.0, -1.0]), dep)] {
            let (e0, e1) = match di { 0 => (1, 1), 1 => (1, 0), _ => (0, 1) };
            let (a, b) = B::ends(di, 0.0, l, e0, e1, 0.16, 0.0);
            self.bs(&w, "Trim", a, b, 0.0, 0.16, zt, GH + 0.05, "k", "ft");
            self.balusters(&w, di, 0.0, l, e0, e1, GH + 0.03);
        }
        // lanterns, seats and planters under it, a low hedge here and there on its roof
        let p = l / n as f64;
        for i in 0..n {
            let mut t = Dice::at([xa + p * i as f64, yf, 6.0]);
            let c = xa + p * (i as f64 + 0.5);
            if self.m.near() { self.m.bx("Iron", c - 0.015, yf + dep * 0.5 - 0.015, zt - 0.55, c + 0.015, yf + dep * 0.5 + 0.015, zt, "bt"); self.lamp(&[c, yf + dep * 0.5, zt - 0.9]) }
            let taken = self.ways.iter().any(|q| (q.1[0] - c).abs() < 1.6) || self.tower.is_some_and(|t| c + 0.8 > t.0[0] - t.1); // a door, the tower's foot
            if !taken && dep > 1.9 && self.m.near() {
                let y = y0 - 0.55;
                if i % 2 == 0 { self.m.bx("Wood", c - 0.75, y - 0.22, PV + 0.4, c + 0.75, y + 0.2, PV + 0.46, ""); self.m.bx("Wood", c - 0.75, y + 0.2, PV + 0.5, c + 0.75, y + 0.25, PV + 0.9, ""); for q in [-0.6, 0.6] { self.m.bx("Iron", c + q - 0.04, y - 0.2, PV, c + q + 0.04, y + 0.2, PV + 0.4, "bt") } }
                else { self.m.bx("Trim", c - 0.6, y - 0.2, PV, c + 0.6, y + 0.25, PV + 0.5, "b"); self.drift([c - 0.5, y, PV + 0.45], [c + 0.5, y, PV + 0.45], 0.2, 0.6, "Green2") }
            }
            let m = t.of(&["Green", "Green2"]);
            if i % 2 == 1 { let y = yf + 0.62; self.m.bx("Wood", c - p * 0.32, y - 0.2, GH + 0.03, c + p * 0.32, y + 0.2, GH + 0.45, "b"); self.drift([c - p * 0.3, y, GH + 0.42], [c + p * 0.3, y, GH + 0.42], 0.24, 0.45, m) }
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
            let r = self.arc(a, b, top, 0.0);
            let (sp, m) = (r[0][1], r.len() / 2);
            for (x0, x1) in [(u, a)] { self.q(w, "Base", x0, x1, 0.0, 0.0, zt); self.q(w, "Base", x1, x0, -g, 0.0, zt) }
            self.q(w, "Base", a, b, 0.0, top, zt); self.q(w, "Base", b, a, -g, top, zt);
            let mut x = vec![[a, top]]; x.extend(&r[..=m]);
            let mut y = vec![[b, top]]; y.extend(&r[m..]);
            for v in [x, y] { for (o, turn) in [(0.0, false), (-g, true)] { let mut q: Vec<V3> = v.iter().map(|k| f(*k, o)).collect(); let mut uv = v.clone(); if turn { q.reverse(); uv.reverse() } self.m.poly_uv("Base", &q, &uv, [0.0; 2]) } }
            self.m.quad("Base", w.at(a, 0.0, 0.0), w.at(a, -g, 0.0), w.at(a, -g, sp), w.at(a, 0.0, sp));
            self.m.quad("Base", w.at(b, -g, 0.0), w.at(b, 0.0, 0.0), w.at(b, 0.0, sp), w.at(b, -g, sp));
            for q in r.windows(2) { self.m.quad("Trim", f(q[0], -g), f(q[1], -g), f(q[1], 0.0), f(q[0], 0.0)) }
            let q = self.arc(a, b, top, 0.22);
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
        let n = if near { rnd(l / if self.big < 2 { 0.8 } else { 1.8 }).max(2) } else { 1 };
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

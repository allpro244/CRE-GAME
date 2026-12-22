//! SUN SCREENS, after Peabody Terrace, Cambridge (Sert, Jackson and Gourley, 1964): pale concrete dressed with white
//! balconies, upright sun screens and small painted panels. Everything stands on one grid of bays (about 3.7 m). Above the
//! ground floor the storeys go in groups, mostly of two: a dense group is a white cage of balconies, an open one shows the
//! wall with its painted panels in shadow; steps, notches and gardens fall on the lines between groups only.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

/// ground floor and upper floors, floor to floor
const GH: f64 = 4.4;
const FL: f64 = 3.1;
/// from the lot line to the wall: on the streets (south, east), and at the back
const IN: [f64; 4] = [0.9, 0.9, 0.55, 0.55];
/// how far balconies stand out: on the streets a little over the pavement, at the back within the lot
const OUT: [f64; 4] = [1.3, 1.3, 0.5, 0.5];
/// half a pier, the depth of the openings, the slab edge under and over a floor line
const PW: f64 = 0.2;
const REC: f64 = 0.5;
const LO: f64 = 0.2;
const HI: f64 = 0.16;
/// the slab edge stands out by
const LIP: f64 = 0.1;
/// parapet: how far in, how high
const PIN: f64 = 0.28;
const PUP: f64 = 0.55;
const PAVE: f64 = 0.08;
const DIRS: [([i32; 2], [i32; 2]); 4] = [([1, 0], [0, -1]), ([0, 1], [1, 0]), ([-1, 0], [0, 1]), ([0, -1], [-1, 0])];

/// what one bay of one group is
#[derive(Clone, Copy, PartialEq, Debug)]
enum K { /// balconies
    B, /// window and painted panel, set back
    P, /// a tall sun screen
    S, /// calm concrete with one window
    C, /// the lift and stair shaft
    T }
/// A wall's own measures: u along it, o out of it.
#[derive(Clone, Copy)]
struct Wall { a: V2, d: V2, o: V2 }
impl Wall { fn at(&self, u: f64, o: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * o, self.a[1] + self.d[1] * u + self.o[1] * o, z] } }
/// Bays in one line, all of them outside walls of the same floors: which way it looks, its line of the grid, first and last
/// bay, and its two ends: 1 an outer corner, -1 against another wall.
#[derive(Clone, Copy, Debug)]
struct Run { di: usize, line: i32, k0: i32, k1: i32, e0: i32, e1: i32 }
type R4 = (i32, i32, i32, i32);

/// the far paint of windows: darker on the south, in full sun, as real glass set back in the wall stays dark there
fn sunny(di: usize) -> &'static str { if di == 0 { "FarGs" } else { "FarG" } }
fn rnd_i(x: f64) -> i32 { round_even(x) as i32 }
fn bays(l: f64) -> i32 { rnd_i(l / 3.7).max(2) }
/// Group lines between two floors: twos, the first a three when the number is odd; a low building has them one by one.
fn groups(a: i32, b: i32, ones: bool) -> Vec<i32> {
    let n = b - a;
    if n <= 0 { return vec![] }
    if ones || n < 2 { return (a..b).collect() }
    let mut v = vec![a];
    let mut f = a + if n % 2 == 1 { 3 } else { 2 };
    while f < b { v.push(f); f += 2 }
    v
}

struct S<'a> {
    m: &'a mut Mesh, i: Info, seed: u64, w: f64, d: f64, sh: u8, gr: u8, n: i32,
    x0: f64, y0: f64, x1: f64, y1: f64, nx: i32, ny: i32, px: f64, py: f64,
    /// a very large building: its small parts are fewer and simpler
    big: bool,
    /// one so large that from afar only its balconies, windows, screens and colours are drawn
    vast: bool,
    /// storeys and those of the shaft over them; which cells are built at each
    nf: i32, solid: Vec<bool>, lines: Vec<i32>, shaft: (i32, i32),
    /// storeys the ground order takes in (two where the hall is two high)
    g0: i32,
    /// where a slab stands on legs: its cells, and the open storeys below it
    slab: Option<R4>, voids: Vec<(R4, i32, i32)>,
    /// cells of the open court
    court: Option<R4>,
    /// the part of the slab over its garden, whose roof wears the pergola
    crown: Option<R4>,
    /// the front door's bays: which wall, first bay, how many; and where paths cross the planting before it
    lobby: Option<(Run, i32, i32)>, path: Vec<V2>, legs: Vec<V2>,
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut s = S::plan(m, lot);
    for n in ["Green", "Leaf", "Bloom"] { s.m.soft.push(n.into()) }
    s.find_lobby();
    s.walls();
    s.under();
    s.roofs();
    s.yards();
    s.i.area = s.area();
    s.i.pave = PAVE;
    s.i
}

impl<'a> S<'a> {
    // ---------------------------------------------------------------- the massing
    fn plan(m: &'a mut Mesh, lot: Lot) -> S<'a> {
        let (w, d, n) = (lot.w, lot.d, lot.floors.max(2) as i32);
        let (x0, y0, x1, y1) = (-w / 2.0 + IN[3], -d / 2.0 + IN[0], w / 2.0 - IN[1], d / 2.0 - IN[2]);
        let (nx, ny) = (bays(x1 - x0), bays(y1 - y0));
        let seed = (w * 100.0).round() as u64 * 1_000_003 + (d * 100.0).round() as u64 * 7919 + n as u64;
        // the stair shaft stands clear of the roofs, two storeys on all but the lowest
        let nf = n + if n >= 7 { 2 } else { 1 };
        let mut s = S {
            m, i: Info::default(), seed, w, d, sh: lot.shape, gr: lot.ground, n, x0, y0, x1, y1, nx, ny, px: (x1 - x0) / nx as f64, py: (y1 - y0) / ny as f64, big: (nx + ny) * n > 340, vast: (nx + ny) * n > 700,
            nf, solid: vec![false; (nx * ny * nf) as usize], lines: vec![], shaft: (0, ny - 1), g0: 1, slab: None, voids: vec![], court: None, crown: None, lobby: None, path: vec![], legs: vec![],
        };
        match s.sh { 1 => s.climb(), 2 => s.pinwheel(), _ => s.stilts() }
        let c = s.shaft;
        s.fill((c.0, c.0 + 1, c.1, c.1 + 1), n, nf);
        s.lines.push(n);
        s
    }
    fn is(&self, i: i32, j: i32, f: i32) -> bool { i >= 0 && j >= 0 && i < self.nx && j < self.ny && f >= 0 && f < self.nf && self.solid[((f * self.ny + j) * self.nx + i) as usize] }
    fn set(&mut self, r: R4, f0: i32, f1: i32, to: bool) {
        for f in f0.max(0)..f1.min(self.nf) { for j in r.2.max(0)..r.3.min(self.ny) { for i in r.0.max(0)..r.1.min(self.nx) { self.solid[((f * self.ny + j) * self.nx + i) as usize] = to } } }
    }
    fn fill(&mut self, r: R4, f0: i32, f1: i32) { self.set(r, f0, f1, true) }
    fn xx(&self, i: i32) -> f64 { self.x0 + i as f64 * self.px }
    fn yy(&self, j: i32) -> f64 { self.y0 + j as f64 * self.py }
    fn z(&self, f: i32) -> f64 { if f <= 0 { 0.0 } else { GH + (f - 1) as f64 * FL } }
    /// The lot's own chance, the same at every level of detail: 0 up to 1 for any three numbers.
    fn r(&self, a: i32, b: i32, c: i32) -> f64 {
        let mut h = self.seed ^ (a as i64 as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ (b as i64 as u64).wrapping_mul(0xc2b2_ae3d_27d4_eb4f).rotate_left(21) ^ (c as i64 as u64).wrapping_mul(0x1656_67b1_9e37_79f9).rotate_left(42);
        for k in [0xbf58_476d_1ce4_e5b9u64, 0x94d0_49bb_1331_11eb] { h ^= h >> 30; h = h.wrapping_mul(k) }
        h ^= h >> 31;
        (h >> 11) as f64 / (1u64 << 53) as f64
    }
    fn area(&self) -> f64 { self.solid[..(self.nx * self.ny * self.n) as usize].iter().filter(|b| **b).count() as f64 * self.px * self.py }
    /// A low wing climbs from the south and from the east to a slim tower at the north west corner.
    fn climb(&mut self) {
        let (nx, ny, n) = (self.nx, self.ny, self.n);
        self.lines = groups(1, n, n <= 7);
        let side = |k: i32, other: i32| if k <= 2 && other >= 3 { k } else if k <= 3 { 2.min(k - 1) } else { rnd_i(k as f64 * 0.46).max(2) };
        let (a, b) = if nx == 2 && ny == 2 { (2, 1) } else { (side(nx, ny), side(ny, nx)) };
        // heights a step may have, low wing first
        let mut st: Vec<i32> = vec![];
        let low = if n <= 5 { 2 } else { 3 };
        for l in self.lines.clone() { if l >= low && l < n && st.last().map_or(true, |p| l - p >= if n <= 5 { 1 } else { 2 }) { st.push(l) } }
        if st.is_empty() { st.push(1.max(n - 1)) }
        let step = |room: i32, most: usize| -> Vec<i32> { // the height of each row, from the tower outward
            let k = (room.max(1) as usize).min(most).min(st.len());
            (0..room).map(|q| st[k - 1 - (q as usize * k / room.max(1) as usize).min(k - 1)]).collect()
        };
        let (south, east) = (step(ny - b, 4), step(nx - a, if nx - a > 4 { 3 } else { 2 }));
        self.fill((0, nx, 0, ny), 0, st[0]);
        for (q, h) in south.iter().enumerate() { let j = b0(ny, b, q as i32); self.fill((0, a, j, j + 1), 0, *h) }
        for (q, h) in east.iter().enumerate() { let i = a + q as i32; self.fill((i, i + 1, ny - b, ny), 0, *h) }
        self.fill((0, a, ny - b, ny), 0, n);
        if self.gr == 3 { // the corner between the two arms is the court
            let c = if a < nx && b < ny { (a, nx, 0, ny - b) } else if b < ny { (0, nx, 0, ((ny - b) / 2).max(1)) } else { (nx - ((nx - a) / 2).max(1), nx, 0, ny) };
            self.set(c, 0, n, false);
            self.court = Some(c);
        }
        fn b0(ny: i32, b: i32, q: i32) -> i32 { ny - b - 1 - q }
    }
    /// Four wings turn round the shaft, each of another height, with open corners between them.
    fn pinwheel(&mut self) {
        let (nx, ny, n) = (self.nx, self.ny, self.n);
        self.lines = groups(1, n, n <= 7);
        let l = self.lines.clone();
        let near = |t: f64, over: i32| l.iter().copied().filter(|f| *f > over && *f >= 2 && *f < n).min_by(|a, b| (*a as f64 - t).abs().partial_cmp(&(*b as f64 - t).abs()).unwrap());
        let e = near(0.42 * n as f64, 0).unwrap_or(n);
        let s = near(0.62 * n as f64, e).unwrap_or(e);
        let w = near(0.84 * n as f64, s).unwrap_or(s);
        let (xm, yw, ye) = (nx / 2, ny / 2, if ny >= 5 { ny / 2 } else { (ny / 2).max(1) });
        let open = if ny < 3 { 0 } else { ((ny as f64 / 6.0).round() as i32).max(1) };
        let mut front = if ny < 4 { 0 } else { open };
        if self.gr == 3 { front = (rnd_i(ny as f64 * 0.36)).max(1).min(ye - 1).max(if ny < 3 { 0 } else { 1 }) }
        self.fill((0, xm, 0, yw), 0, s);
        self.fill((0, xm, yw, ny - if ny < 4 { 0 } else { open }), 0, w);
        self.fill((xm, nx, ye, ny), 0, n);
        self.fill((xm, nx, front, ye), 0, e);
        if nx >= 4 && ny >= 5 { // the notches between a wing's flank and the next one's end
            let (q, g) = ((nx / 4).max(1), (ny / 9).max(1));
            self.set((0, q, yw - g, yw), 0, n, false);
            self.set((nx - q, nx, ye, ye + g), 0, n, false);
        }
        self.shaft = (xm, ye);
        if self.gr == 3 { self.court = Some(if front > 0 { (xm, nx, 0, front) } else { (nx - 1, nx, 0, 1) }); let c = self.court.unwrap(); self.set(c, 0, n, false) }
    }
    /// A slab on legs over a hall, cut through by a garden at two thirds of its height.
    fn stilts(&mut self) {
        let (nx, ny, n, gr) = (self.nx, self.ny, self.n, self.gr);
        let open = if n >= 6 { 2 } else { 1 }; // storeys under the slab
        let base = if gr == 2 { 2 } else { open };
        let slim = |k: i32| if k <= 5 { k } else { rnd_i(k as f64 * 0.62).max(4) };
        let (sx, sy) = if nx <= ny { (slim(nx), if ny >= 5 { ny - 1 } else { ny }) } else { (nx, if ny >= 5 { slim(ny).min(ny - 1) } else { ny }) };
        let slab = (0, sx, ny - sy, ny);
        self.fill(slab, base, n);
        // the garden in the air: the block over it stands back a bay, so it lies open to the sun in front
        let cut = if n >= 10 { 2 } else if n >= 6 { 1 } else { 0 };
        let c0 = (rnd_i(n as f64 * 0.64)).max(base + 1).min(n - cut - 1);
        let mut l = vec![];
        if gr == 2 { l.push(1) }
        if cut > 0 && c0 > base {
            let r = if ny - slab.2 >= 3 { (0, sx, slab.2, ny - rnd_i(sy as f64 * 0.36).max(1)) } else { (rnd_i(sx as f64 * 0.36).max(1), sx, slab.2, ny) };
            self.set(r, c0, c0 + cut, false);
            let mut up = slab;
            if sy >= 4 && ny - slab.2 >= 3 { up.2 += 1; self.set((0, sx, slab.2, up.2), c0, n, false) } else if sx >= 4 { up.1 -= 1; self.set((up.1, sx, slab.2, ny), c0, n, false) }
            self.crown = Some(up);
            self.voids.push(((r.0, r.1.min(up.1), r.2.max(up.2), r.3), c0, c0 + cut));
            l.extend(groups(base, c0, n <= 7)); l.push(c0); l.extend(groups(c0 + cut, n, n <= 7));
        } else { l.extend(groups(base, n, n <= 7)); self.crown = Some(slab) }
        self.lines = l;
        self.slab = Some(slab);
        self.g0 = if gr == 2 { 1 } else { base };
        // the hall stands back from the legs on the streets
        let (ix, iy) = ((sx >= 3) as i32, (sy >= 3) as i32);
        let hall = match gr { 3 => (0, (sx - ix).max(1), ny - rnd_i(sy as f64 * 0.42).max(1), ny), _ => (0, sx - ix, slab.2 + iy, ny) };
        if gr == 2 { self.fill((0, nx, 0, ny), 0, 1); self.fill((0, (sx - ix).max(1), ny - rnd_i(sy as f64 * 0.5).max(1), ny), 1, 2); self.voids.push((slab, 1, 2)) }
        else {
            self.fill(hall, 0, base);
            self.voids.push((slab, 0, base));
            if gr == 1 && nx - sx >= 2 { self.fill((sx, nx, slab.2 + iy, ny), 0, base) } // on a broad lot the hall runs on beside the slab, with a garden on it
            if gr == 1 && sx == nx && slab.2 >= 3 { self.fill((0, nx, 1, slab.2 + iy), 0, base) }
            if gr == 3 { self.court = Some((0, nx, 0, hall.2)) }
        }
    }
    // ---------------------------------------------------------------- drawing on a wall
    fn wall(&self, di: usize, line: i32) -> (Wall, f64) {
        let (d, o) = DIRS[di];
        let a = match di { 0 => [self.x0, self.yy(line)], 1 => [self.xx(line + 1), self.y0], 2 => [self.x1, self.yy(line + 1)], _ => [self.xx(line), self.y1] };
        (Wall { a, d: [d[0] as f64, d[1] as f64], o: [o[0] as f64, o[1] as f64] }, if di % 2 == 0 { self.px } else { self.py })
    }
    fn cell(&self, di: usize, line: i32, k: i32) -> (i32, i32) { match di { 0 => (k, line), 1 => (line, k), 2 => (self.nx - 1 - k, line), _ => (line, self.ny - 1 - k) } }
    fn out(&self, di: usize, line: i32, k: i32) -> (i32, i32) { let (c, o) = (self.cell(di, line, k), DIRS[di].1); (c.0 + o[0], c.1 + o[1]) }
    fn face(&self, di: usize, line: i32, k: i32, f: i32) -> bool { let (c, o) = (self.cell(di, line, k), self.out(di, line, k)); self.is(c.0, c.1, f) && !self.is(o.0, o.1, f) }
    fn runs(&self, f: i32) -> Vec<Run> {
        let mut v = vec![];
        for di in 0..4 {
            let (nl, nk) = if di % 2 == 0 { (self.ny, self.nx) } else { (self.nx, self.ny) };
            for line in 0..nl {
                let mut k = 0;
                while k < nk {
                    if !self.face(di, line, k, f) { k += 1; continue }
                    let k0 = k;
                    while k < nk && self.face(di, line, k, f) { k += 1 }
                    let end = |k: i32| { let o = self.out(di, line, k); if self.is(o.0, o.1, f) { -1 } else { 1 } };
                    v.push(Run { di, line, k0, k1: k, e0: end(k0 - 1), e1: end(k) });
                }
            }
        }
        v
    }
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, w.at((u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [w.d[0], w.d[1], 0.0], [-w.o[0], -w.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    /// a flat piece of the wall, o out of it
    #[allow(clippy::too_many_arguments)]
    fn q(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        if u1 - u0 < 1e-3 || z1 - z0 < 1e-3 { return }
        self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [0.0; 2])
    }
    /// glass; its measures keep the floor line and the bars the game draws on glass out of ours
    #[allow(clippy::too_many_arguments)]
    fn gl(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        if u1 - u0 < 1e-3 || z1 - z0 < 1e-3 { return }
        let (k, h) = (1.5 * ((u1 - u0) / 1.2).round().max(1.0), self.z(self.n) + 4.0);
        self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[0.0, 0.8], [k, 0.8], [k, 3.5], [0.0, 3.5]], [k, h])
    }
    /// a level piece in front of the wall, seen from above
    #[allow(clippy::too_many_arguments)]
    fn lid(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z: f64) { self.m.quad_uv(mat, w.at(u0, o1, z), w.at(u1, o1, z), w.at(u1, o0, z), w.at(u0, o0, z), [[u0, o1], [u1, o1], [u1, o0], [u0, o0]], [0.0; 2]) }
    /// named faces of a box whatever its size: front, left, right, top, down
    #[allow(clippy::too_many_arguments)]
    fn skin(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, faces: &str) {
        for f in faces.chars() { match f {
            'f' => self.q(w, mat, u0, u1, o1, z0, z1),
            'l' => self.m.quad(mat, w.at(u0, o0, z0), w.at(u0, o1, z0), w.at(u0, o1, z1), w.at(u0, o0, z1)),
            'r' => self.m.quad(mat, w.at(u1, o1, z0), w.at(u1, o0, z0), w.at(u1, o0, z1), w.at(u1, o1, z1)),
            't' => self.lid(w, mat, u0, u1, o0, o1, z1),
            _ => self.m.quad(mat, w.at(u0, o0, z0), w.at(u1, o0, z0), w.at(u1, o1, z0), w.at(u0, o1, z0)),
        } }
    }
    /// the four inner sides of an opening
    #[allow(clippy::too_many_arguments)]
    fn jamb(&mut self, w: &Wall, mat: &str, a: f64, b: f64, dp: f64, z0: f64, z1: f64) {
        let head = self.m.l == 0 || !self.big;
        let mut q = |p: [V3; 4]| self.m.quad(mat, p[0], p[1], p[2], p[3]);
        q([w.at(a, 0.0, z0), w.at(a, -dp, z0), w.at(a, -dp, z1), w.at(a, 0.0, z1)]);
        q([w.at(b, -dp, z0), w.at(b, 0.0, z0), w.at(b, 0.0, z1), w.at(b, -dp, z1)]);
        q([w.at(a, 0.0, z0), w.at(b, 0.0, z0), w.at(b, -dp, z0), w.at(a, -dp, z0)]);
        if head { q([w.at(a, -dp, z1), w.at(b, -dp, z1), w.at(b, 0.0, z1), w.at(a, 0.0, z1)]) }
    }
    // ---------------------------------------------------------------- the walls above the ground floor
    fn kinds(&self, r: &Run, g: usize, f0: i32) -> Vec<K> {
        let n = (r.k1 - r.k0) as usize;
        let last = self.lines.len() as i32 - 2; // (the shaft's own storey is the last line)
        let dense = (g > 0 || self.gr != 2) && (last - g as i32).rem_euclid(2) == 0 && !(self.slab.is_some() && f0 == 1);
        let mut v = vec![K::P; n];
        if r.di < 2 {
            // the corner bay on the east side stays concrete: the white cheeks of the south balconies stand against it
            let c = (r.di == 1 && r.e0 > 0) as usize;
            // on a long wall the parts are two bays wide: fewer and larger fields
            let unit = if n >= 6 + c { 2 } else { 1 };
            let m = (n.saturating_sub(c) / unit).max(1);
            let s = (g as f64 * 1.62 + self.r(r.di as i32, r.line, 7) * m as f64) as usize % m;
            for q in 0..n {
                if q < c { v[q] = K::C; continue }
                let q0 = ((q - c) / unit).min(m - 1);
                v[q] = if dense { if m >= 3 && q0 % 5 == s % 5 { K::S } else { K::B } } else if m >= 2 && q0 % 4 == s % 4 { K::S } else if m >= 3 && q0 % 4 == (s + 1 + (m > 3) as usize) % m.min(4) && (g > 0 || self.gr != 2) { K::B } else { K::P };
            }
        } else {
            let t = (self.r(r.di as i32, 3, 1) * 3.0) as i32;
            for (q, k) in v.iter_mut().enumerate() {
                *k = match (r.k0 + q as i32 + t) % 3 { 0 => K::C, 1 => if dense { K::B } else { K::P }, _ => if dense { K::P } else { K::S } }
            }
        }
        for (q, k) in v.iter_mut().enumerate() {
            let at = r.k0 + q as i32;
            if ((q == 0 && r.e0 < 0) || (q + 1 == n && r.e1 < 0)) && *k != K::C { *k = K::P }
            // two balconies never meet at a corner: their white cheeks would cross
            if r.di >= 2 && q == 0 && r.e0 > 0 && *k == K::B { *k = K::P }
            if r.di == 3 && q + 1 == n && r.e1 > 0 { *k = K::C }
            if self.cell(r.di, r.line, at) == self.shaft && (f0 >= self.n || r.di >= 2 || self.sh == 2) { *k = K::T }
        }
        v
    }
    fn walls(&mut self) {
        for g in 0..self.lines.len() {
            let f0 = self.lines[g];
            let f1 = self.lines.get(g + 1).copied().unwrap_or(self.nf);
            for r in self.runs(f0) { let k = self.kinds(&r, g, f0); self.run(&r, &k, f0, f1) }
        }
        for r in self.runs(0) { self.ground(&r) }
    }
    /// One line of bays, one group high.
    fn run(&mut self, r: &Run, ks: &[K], f0: i32, f1: i32) {
        let (w, p) = self.wall(r.di, r.line);
        let l = self.m.l;
        let u = |k: i32| k as f64 * p;
        let (ua, ub) = (u(r.k0), u(r.k1));
        // slab edges and parapets meet round a corner: south and north ones run through
        let ends = |by: f64| if r.di % 2 == 0 { (ua - if r.e0 > 0 { by } else { 0.0 }, ub + if r.e1 > 0 { by } else { 0.0 }) } else { (ua, ub) };
        for f in f0..f1 {
            let (z0, z1) = (self.z(f), self.z(f + 1));
            let (a, b) = ends(LIP);
            if l < 2 { self.skin(&w, "Wall", a, b, 0.0, LIP, z0 - LO, z0 + HI, match (r.di % 2 == 0, l == 1 && self.big) { (true, false) => "flrtd", (true, true) => "flrt", (false, false) => "ftd", _ => "ft" }) }
            if l == 2 { continue }
            let (zb, zt) = (z0 + HI, z1 - LO);
            // the wall between the openings
            let mut cur = ua;
            for (q, k) in ks.iter().enumerate() {
                let at = r.k0 + q as i32;
                let (u0, u1) = (u(at), u(at + 1));
                let (a, b, s, t, dp) = self.opening(*k, r, at, u0, u1, f, f0, zb, zt);
                self.q(&w, "Wall", cur, a, 0.0, zb, zt);
                self.q(&w, "Wall", a, b, 0.0, zb, s); self.q(&w, "Wall", a, b, 0.0, t, zt);
                self.jamb(&w, "Wall", a, b, dp, s, t);
                self.back(&w, *k, r, at, a, b, s, t, dp, f, f0);
                cur = b;
            }
            self.q(&w, "Wall", cur, ub, 0.0, zb, zt);
        }
        if l == 2 { self.far_wall(&w, p, r, ks, f0, f1) }
        // what stands in front: balconies in spans, screens bay by bay
        for f in f0..f1 {
            let has: Vec<bool> = (0..ks.len()).map(|q| self.balcony(r, ks, q, f, f0, f1)).collect();
            let above: Vec<bool> = (0..ks.len()).map(|q| f + 1 < f1 && self.balcony(r, ks, q, f + 1, f0, f1)).collect();
            let mut q = 0;
            while q < has.len() {
                if !has[q] { q += 1; continue }
                let s = q;
                while q < has.len() && has[q] && above[q] == above[s] { q += 1 }
                let end = |k: usize, e: i32| if e > 0 { 1 } else if k < has.len() && has[k] { 0 } else { -1 };
                let (el, er) = (if s == 0 { end(usize::MAX, r.e0) } else { end(s - 1, 0) }, if q == has.len() { end(usize::MAX, r.e1) } else { end(q, 0) });
                self.cage(&w, r, p, r.k0 + s as i32, r.k0 + q as i32, el, er, f, above[s], f0);
            }
        }
        for (q, k) in ks.iter().enumerate() { if *k == K::S { let at = r.k0 + q as i32; self.screen(&w, r.di, u(at) + 0.12, u(at + 1) - 0.12, self.z(f0) + HI, self.z(f1) - LO, f0, f1) } }
        // the parapet, wherever the wall ends in a roof
        let mut k = r.k0;
        while k < r.k1 {
            let c = self.cell(r.di, r.line, k);
            if self.is(c.0, c.1, f1) { k += 1; continue }
            let s = k;
            while k < r.k1 && { let c = self.cell(r.di, r.line, k); !self.is(c.0, c.1, f1) } { k += 1 }
            self.parapet(&w, r, u(s), u(k), s == r.k0, k == r.k1, self.z(f1));
        }
    }
    /// The edge of a roof: the wall runs up as a low parapet; a thin rail stands on it.
    fn parapet(&mut self, w: &Wall, r: &Run, ua: f64, ub: f64, first: bool, last: bool, z: f64) {
        let (e0, e1) = (if first { r.e0 } else { 0 }, if last { r.e1 } else { 0 });
        let g = |e: i32| if r.di % 2 == 0 { match e { 1 => LIP, -1 => PIN, _ => 0.0 } } else { match e { 1 => -PIN, -1 => 0.0, _ => 0.0 } };
        let (a, b) = (ua - g(e0), ub + g(e1));
        self.skin(w, "Wall", a, b, 0.0, LIP, z - LO, z + PUP, "f");
        if self.m.l < 2 { self.skin(w, "Wall", a, b, 0.0, LIP, z - LO, z + PUP, "d") }
        self.skin(w, "Wall", a, b, -PIN, LIP, z - LO, z + PUP, "lr");
        self.skin(w, "Rail", a, b, -PIN, LIP, z - LO, z + PUP + 0.001, "t");
        let (b0, d) = (Wall { a: [w.at(b, 0.0, 0.0)[0], w.at(b, 0.0, 0.0)[1]], d: [-w.d[0], -w.d[1]], o: [-w.o[0], -w.o[1]] }, b - a);
        self.q(&b0, "Wall", 0.0, d, PIN, z, z + PUP);
        let k = (d / 1.85).round().max(1.0) as i32;
        self.m.close_up(|m| {
            let mut s = |u0: f64, u1: f64, z0: f64, z1: f64| m.obox("Rail", w.at((u0 + u1) / 2.0, -0.1, z0), [w.d[0], w.d[1], 0.0], [-w.o[0], -w.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, 0.05, z1 - z0, "b");
            s(a, b, z + 1.02, z + 1.07);
            for q in 0..=k { let u = a + 0.05 + (d - 0.1) * q as f64 / k as f64; s(u - 0.025, u + 0.025, z + PUP, z + 1.02) }
        });
    }
    /// does this bay have a balcony on this floor?
    fn balcony(&self, r: &Run, ks: &[K], q: usize, f: i32, f0: i32, f1: i32) -> bool {
        if ks[q] != K::B { return false }
        let (o, at) = (self.out(r.di, r.line, r.k0 + q as i32), r.k0 + q as i32);
        if self.is(o.0, o.1, f - 1) { return false } // a terrace lies before it
        !(f > f0 && f == f1 - 1 && ks.len() >= 4 && self.r(at * 4 + r.di as i32, f, 31) < 0.22)
    }
    /// Where a bay's opening lies: left, right, sill, head, depth.
    #[allow(clippy::too_many_arguments)]
    fn opening(&self, k: K, r: &Run, at: i32, u0: f64, u1: f64, f: i32, f0: i32, zb: f64, zt: f64) -> (f64, f64, f64, f64, f64) {
        let p = u1 - u0;
        match k {
            K::C => { let (c, h) = (u0 + p * if self.r(at, r.di as i32, 40) < 0.5 { 0.36 } else { 0.64 }, (p * 0.17).min(0.62)); (c - h, c + h, zb + 0.62, zt - 0.16, 0.3) }
            K::T => { let _ = f0; (u0 + p * 0.24, u1 - p * 0.24, if f >= self.n { zb + 0.5 } else { zb }, zt, 0.3) }
            // at an outer corner the pier is as wide as the openings are deep, or two of them would meet in it
            _ => (u0 + if at == r.k0 && r.e0 > 0 { REC + 0.06 } else { PW }, u1 - if at == r.k1 - 1 && r.e1 > 0 { REC + 0.06 } else { PW }, zb, zt, REC),
        }
    }
    /// the painted panel of a bay: its colour, its side, its width
    fn panel(&self, r: &Run, at: i32, f0: i32) -> (&'static str, bool) {
        let c = self.r(at * 8 + r.di as i32, r.line, f0 * 3 + 50);
        (if c < 0.34 { "PanA" } else if c < 0.56 { "PanB" } else { "Infill" }, self.r(at * 8 + r.di as i32, r.line, f0 * 3 + 51) < 0.5)
    }
    /// What fills an opening.
    #[allow(clippy::too_many_arguments)]
    fn back(&mut self, w: &Wall, k: K, r: &Run, at: i32, a: f64, b: f64, z0: f64, z1: f64, dp: f64, _f: i32, f0: i32) {
        let near = self.m.near();
        match k {
            K::T => {
                self.q(w, "Shaft", a, b, -dp, z0, z1);
                if near && !self.big { let n = ((b - a) / 0.3).round() as i32; for q in 1..n { let u = a + (b - a) * q as f64 / n as f64; self.bx(w, "Shaft", u - 0.035, u + 0.035, -dp, -dp + 0.1, z0, z1, "kbt") } }
            }
            K::C => {
                self.gl(w, "Glass", a, b, -dp, z0, z1);
                if self.m.l == 1 { self.q(w, "Rail", a, b, 0.08 - dp, z0 + 0.55, z0 + 0.79) }
                if self.m.l == 1 && !self.big { self.skin(w, "Rail", a - 0.08, b + 0.08, 0.0, 0.1, z0 - 0.12, z0, "ft") }
                if near {
                    if !self.big { for u in [a + 0.05, b - 0.05] { self.bx(w, "Rail", u - 0.05, u + 0.05, -dp, -dp + 0.09, z0, z1, "kbt") } }
                    self.bx(w, "Rail", a, b, -dp, -dp + 0.08, z0 + 0.6, z0 + 0.69, "klr");
                    self.bx(w, "Rail", a - 0.08, b + 0.08, -0.02, 0.1, z0 - 0.12, z0, "k");
                }
            }
            _ => {
                let (mat, left) = self.panel(r, at, f0);
                let pw = ((b - a) * 0.3).min(1.0);
                let (pa, pb, ga, gb) = if left { (a, a + pw, a + pw, b) } else { (b - pw, b, a, b - pw) };
                self.q(w, mat, pa, pb, -dp + 0.1, z0, z1);
                let e = if left { pb } else { pa };
                self.skin(w, mat, pa, pb, -dp, -dp + 0.1, z0, z1, if left { "r" } else { "l" });
                let _ = e;
                self.gl(w, "Glass", ga, gb, -dp, z0, z1);
                // from the middle distance one broad bar has the tone of the thin ones
                if self.m.l == 1 { let u = (ga + gb) / 2.0; self.q(w, "Rail", u - 0.12, u + 0.12, 0.08 - dp, z0, z1) }
                if near {
                    let n = if self.big { 2 } else { ((gb - ga) / 1.0).round().max(2.0) as i32 };
                    for q in 0..=n { if (q == 0 && !left) || (q == n && left) || (q > 0 && q < n) { let u = (ga + (gb - ga) * q as f64 / n as f64).max(ga + 0.05).min(gb - 0.05); self.bx(w, "Rail", u - 0.05, u + 0.05, -dp, -dp + 0.1, z0, z1, if self.big { "kbtlr" } else { "kbt" }) } }
                    if !self.big { self.bx(w, "Rail", ga, gb, -dp, -dp + 0.09, z1 - 0.62, z1 - 0.53, "klr") }
                    if mat == "Infill" && !self.big { for q in 1..4 { let u = pa + (pb - pa) * q as f64 / 4.0; self.bx(w, mat, u - 0.03, u + 0.03, -dp + 0.1, -dp + 0.16, z0, z1, "kbt") } }
                }
            }
        }
    }
    /// A row of balconies on one floor: deck, white front, posts, and over the last floor of a group an open beam.
    #[allow(clippy::too_many_arguments)]
    fn cage(&mut self, w: &Wall, r: &Run, p: f64, k0: i32, k1: i32, el: i32, er: i32, f: i32, above: bool, f0: i32) {
        let (pr, l) = (OUT[r.di], self.m.l);
        let (z0, z1) = (self.z(f), self.z(f + 1));
        let g = |e: i32| if e < 0 { 0.1 } else { 0.0 };
        let (a, b) = (k0 as f64 * p + g(el), k1 as f64 * p - g(er));
        let (h0, h1, t) = (z0 + 0.02, z0 + 1.05, 0.08);
        if l == 2 { self.skin(w, "FarRail", a, b, 0.0, pr, z0 - LO, h1 - 0.05, match (el != 0, er != 0) { (true, true) => "flr", (true, false) => "fl", (false, true) => "fr", _ => "f" }); self.lid(w, "FarDeck", a, b, 0.0, pr, h1 - 0.05);
            // the full cheek at a corner of the building, and the open beam over the last floor
            for (u, e) in [(a, el), (b, er)] { if e > 0 { self.skin(w, "FarRail", u, u, 0.0, pr, h1 - 0.05, z1 - LO, "lr") } }
            if !above && !self.vast { self.skin(w, "FarRail", a, b, pr - 0.17, pr, z1 - LO, z1 + HI - 0.1, if self.big { "t" } else { "ft" }); if !self.big { let e = Wall { a: [w.at(b, 0.0, 0.0)[0], w.at(b, 0.0, 0.0)[1]], d: [-w.d[0], -w.d[1]], o: [-w.o[0], -w.o[1]] }; self.q(&e, "FarRail", 0.0, b - a, -pr, z1 - LO, z1 + HI - 0.1) } }
            return
        }
        self.skin(w, "Wall", a, b, 0.0, pr, z0 - LO, z0 + 0.03, if l == 0 { "flrd" } else { "flr" });
        self.lid(w, "Deck", a, b, 0.0, pr, z0 + 0.03);
        let back = Wall { a: [w.at(b, 0.0, 0.0)[0], w.at(b, 0.0, 0.0)[1]], d: [-w.d[0], -w.d[1]], o: [-w.o[0], -w.o[1]] };
        let picket = |s: &Self, k: i32| l == 0 && !s.big && s.r(k * 4 + r.di as i32, f0, 77) < 0.4;
        let mut k = k0;
        while k < k1 { // solid fronts in one length, and near by some bays of upright pickets
            let mut e = k + 1;
            while e < k1 && !picket(self, k) && !picket(self, e) { e += 1 }
            let (u0, u1) = (if k == k0 { a } else { k as f64 * p }, if e == k1 { b } else { e as f64 * p });
            let pickets = picket(self, k);
            k = e;
            if pickets {
                self.skin(w, "Rail", u0, u1, pr - t, pr + 0.02, h1 - 0.12, h1, "ftd"); self.q(&back, "Rail", b - u1, b - u0, t - pr, h1 - 0.12, h1);
                let n = ((u1 - u0) / 0.27).round() as i32;
                for q in 0..n { let u = u0 + (u1 - u0) * (q as f64 + 0.5) / n as f64; self.skin(w, "Rail", u - 0.07, u + 0.07, pr - 0.05, pr, h0, h1 - 0.12, "f"); self.q(&back, "Rail", b - u - 0.07, b - u + 0.07, -pr, h0, h1 - 0.12) }
            } else { self.skin(w, "Rail", u0, u1, pr - t, pr + 0.02, h0 + 0.1, h1, "ftd"); self.q(&back, "Rail", b - u1, b - u0, t - pr, h0 + 0.1, h1) }
        }
        // cheeks: at a corner of the building full height, elsewhere as high as the front
        for (u, e, s) in [(a, el, 'l'), (b, er, 'r')] {
            if e == 0 { continue }
            let (u0, u1) = if s == 'l' { (u, u + t) } else { (u - t, u) };
            let top = if e > 0 { z1 - LO } else { h1 };
            self.skin(w, "Rail", u0, u1, 0.0, pr - if e > 0 { 0.0 } else { t }, h0, top, if e > 0 { "flr" } else { "lrt" });
        }
        let s = if l == 0 { 0.07 } else { 0.11 };
        for k in k0..=k1 {
            if (k == k0 && el >= 0) || (k == k1 && er >= 0) { continue }
            let u = (k as f64 * p).max(a + s).min(b - s);
            self.skin(w, "Rail", u - s, u + s, pr - 2.0 * s, pr, if l == 0 { h0 } else { h1 }, z1 - LO, "flr");
            if l == 0 { self.q(&back, "Rail", b - u - s, b - u + s, 2.0 * s - pr, h1, z1 - LO) }
            // now and then a wall between two homes
            if k > k0 && k < k1 && self.r(k, f0, 70 + r.di as i32) < 0.5 { self.skin(w, "Rail", u - 0.05, u + 0.05, 0.0, pr - 2.0 * s, h0, z1 - LO, "lr") }
        }
        if !above {
            let (za, zb) = (z1 - LO - if l == 0 { 0.02 } else { 0.0 }, z1 + HI - 0.1);
            self.skin(w, "Rail", a, b, pr - 0.16, pr + 0.01, za, zb, if l == 0 { "flrtd" } else { "flrt" });
            if l == 0 { self.q(&back, "Rail", 0.0, b - a, 0.16 - pr, za, zb) }
            let n = if l == 0 && !self.big { 2 } else { 1 };
            if l == 1 && self.big { return }
            for q in 0..=(k1 - k0) * n { let u = (k0 as f64 * p + q as f64 * p / n as f64).max(a + 0.06).min(b - 0.06); self.skin(w, "Rail", u - 0.06, u + 0.06, LIP, pr - 0.16, za + 0.02, zb - 0.02, if l == 0 { "lrtd" } else { "t" }) }
        }
        if r.di > 1 || (l == 1 && self.big) { return }
        for k in k0..k1 { // what people put there: a sun screen for half a bay, or plants along the front
            let c = self.r(k * 4 + r.di as i32, f, 81 + r.line);
            let (u0, u1) = (k as f64 * p + 0.14, (k + 1) as f64 * p - 0.14);
            if c < 0.24 {
                let left = self.r(k, f, 82) < 0.5;
                let (a, b) = if left { (u0, u0 + p * 0.44) } else { (u1 - p * 0.44, u1) };
                self.slats(w, a, b, pr - 0.2, pr - 0.04, h1 - 0.1, z1 - LO);
            } else if c < 0.5 {
                let (a, b) = (u0 + 0.2 + 0.4 * self.r(k, f, 83), u1 - 0.2 - 0.9 * self.r(k, f, 84));
                let mat = if self.r(k, f, 85) < 0.2 { "Bloom" } else { "Leaf" };
                if l == 0 { self.drift(w.at(a, pr - 0.28, h1 - 0.14), w.at(b, pr - 0.28, h1 - 0.14), 0.2, 0.42, mat) } else { self.skin(w, mat, a, b, pr - 0.46, pr - 0.09, h1, h1 + 0.24, "ft") }
            }
        }
    }
    /// upright slats, evenly set; seen from further off fewer and broader ones of the same share
    #[allow(clippy::too_many_arguments)]
    fn slats(&mut self, w: &Wall, a: f64, b: f64, o0: f64, o1: f64, z0: f64, z1: f64) {
        let l = self.m.l;
        let n = ((b - a) / if l == 0 { if self.big { 0.5 } else { 0.34 } } else if self.big { 1.25 } else { 0.68 }).round().max(2.0) as i32;
        let t = (b - a) / n as f64 * 0.24;
        for q in 0..n { let u = a + (b - a) * (q as f64 + 0.5) / n as f64; self.skin(w, "Screen", u - t, u + t, o0, o1, z0, z1, if l == 0 && !self.big { "flrt" } else { "flr" }) }
        if l == 0 { let back = Wall { a: [w.at(b, 0.0, 0.0)[0], w.at(b, 0.0, 0.0)[1]], d: [-w.d[0], -w.d[1]], o: [-w.o[0], -w.o[1]] }; self.q(&back, "Screen", 0.0, b - a, -o0 - 0.05, z0 + 0.1, z0 + 0.2); }
    }
    /// A sun screen as tall as the group, in a frame of its own.
    #[allow(clippy::too_many_arguments)]
    fn screen(&mut self, w: &Wall, di: usize, a: f64, b: f64, z0: f64, z1: f64, f0: i32, f1: i32) {
        let (o0, o1) = if di < 2 { (0.18, 0.62) } else { (0.12, 0.42) };
        if self.m.l == 2 { self.skin(w, "FarScreen", a, b, 0.0, o1, z0, z1, "flrt"); return }
        let near = self.m.near();
        for (z, h) in [(z0 - 0.06, 0.2), (z1 - 0.16, 0.2)] { self.skin(w, "Screen", a, b, 0.0, o1 + 0.03, z, z + h, if near { "flrtd" } else { "flrt" }) }
        self.slats(w, a + 0.02, b - 0.02, o0, o1, z0 + 0.14, z1 - 0.16);
        if near { for f in f0 + 1..f1 { let z = self.z(f); self.skin(w, "Screen", a, b, LIP, o0 + 0.04, z - 0.08, z + 0.08, "ftd") } }
    }
    /// The same wall from afar: a plain face, one dark strip to a floor where windows are, and the painted panels.
    fn far_wall(&mut self, w: &Wall, p: f64, r: &Run, ks: &[K], f0: i32, f1: i32) {
        let (z0, z1) = (self.z(f0) - LO, self.z(f1) - LO);
        self.q(w, "Wall", r.k0 as f64 * p, r.k1 as f64 * p, 0.0, z0, z1);
        let small = (self.nx + self.ny) * self.n < 220;
        let mut q = 0;
        while q < ks.len() {
            let s = q;
            let kind = |k: K| match k { K::C => 0, K::T => 1, K::S => 3, _ => 2 };
            while q < ks.len() && kind(ks[q]) == kind(ks[s]) { q += 1 }
            let (u0, u1) = ((r.k0 + s as i32) as f64 * p, (r.k0 + q as i32) as f64 * p);
            match ks[s] {
                K::T => self.q(w, "FarT", u0 + p * 0.31, u1 - p * 0.31, 0.04, z0 + 0.5, z1 - 0.1),
                K::S => {}
                K::C => for k in 0..(q - s) {
                    let c = u0 + (k as f64 + if self.r(r.k0 + (s + k) as i32, r.di as i32, 40) < 0.5 { 0.36 } else { 0.64 }) * p;
                    let h = (p * 0.17).min(0.62);
                    if small { for f in f0..f1 { self.q(w, sunny(r.di), c - h, c + h, 0.04, self.z(f) + 1.02, self.z(f + 1) - 0.36) } }
                    else { self.q(w, "FarC", c - h, c + h, 0.04, z0 + 0.8, z1 - 0.3) }
                },
                _ => {
                    for f in f0..f1 { self.q(w, sunny(r.di), u0 + PW, u1 - PW, 0.04, self.z(f) + 0.6, self.z(f + 1) - 0.25) }
                    for k in s + 1..q { let u = (r.k0 + k as i32) as f64 * p; self.q(w, "Wall", u - PW, u + PW, 0.06, z0 + 0.36, z1) }
                    for k in s..q { let at = r.k0 + k as i32; let (mat, left) = self.panel(r, at, f0); if self.vast && mat == "Infill" { continue } let a = at as f64 * p + if left { PW } else { p - PW - 1.0 }; self.q(w, match mat { "PanA" => "FarPA", "PanB" => "FarPB", _ => "FarP" }, a, a + 1.0, 0.06, z0 + 0.7, z1) }
                }
            }
        }
    }
    // ---------------------------------------------------------------- the ground floor
    /// The front door: in the longest south wall nearest the street, or at the back of the court; over shops round the corner.
    fn find_lobby(&mut self) {
        let runs = self.runs(0);
        let score = |r: &Run| {
            let l = (r.k1 - r.k0).min(4) as f64;
            let court = self.court.is_some_and(|c| { let o = self.out(r.di, r.line, r.k0); o.0 >= c.0 && o.0 < c.1 && o.1 >= c.2 && o.1 < c.3 });
            match (self.gr, r.di) { (3, 0) if court => 20.0 + l, (3, 1) if court => 10.0 + l, (2, 1) if l >= 2.0 => 10.0 + l - 0.2 * (self.nx - r.line) as f64, (_, 0) => 4.0 + l - 0.1 * r.line as f64, _ => -1.0 }
        };
        let Some(r) = runs.iter().copied().max_by(|a, b| score(a).partial_cmp(&score(b)).unwrap()) else { return };
        if score(&r) < 0.0 { return }
        let n = r.k1 - r.k0;
        let (k, m) = if self.gr == 2 { (r.k1 - 1, 1) } else if self.gr == 3 && n < 5 { (r.k0, 1) } else if n >= 4 { (r.k0 + n / 2 - 1, 2) } else { (r.k0 + n / 2, 1) };
        self.lobby = Some((r, k, m));
        let (w, p) = self.wall(r.di, r.line);
        let c = w.at((k as f64 + m as f64 / 2.0) * p, 0.0, 0.0);
        self.path.push([c[0], c[1]]);
        self.i.doors.push([c[0], c[1]]);
    }
    fn ground(&mut self, r: &Run) {
        let (w, p) = self.wall(r.di, r.line);
        let zt = self.z(self.g0) - LO;
        let (l, street) = (self.m.l, r.di < 2);
        let (ua, ub) = (r.k0 as f64 * p, r.k1 as f64 * p);
        let lobby = self.lobby.filter(|q| q.0.di == r.di && q.0.line == r.line && q.0.k0 == r.k0).map(|q| (q.1, q.2));
        let is_lobby = |k: i32| lobby.is_some_and(|q| k >= q.0 && k < q.0 + q.1);
        let mut cur = ua;
        let mut k = r.k0;
        // a pier at an outer corner is as wide as the openings round the corner are deep
        let (c0, c1) = (|k: i32, by: f64| if k == r.k0 && r.e0 > 0 { 0.44 } else { by }, |k: i32, by: f64| if k == r.k1 && r.e1 > 0 { 0.44 } else { by });
        while k < r.k1 {
            let u0 = k as f64 * p;
            if is_lobby(k) {
                let m = lobby.unwrap().1;
                let u1 = u0 + m as f64 * p;
                let (a, b) = (u0 + c0(k, 0.15), u1 - c1(k + m, 0.15));
                self.q(&w, "Wall", cur, a, 0.0, 0.0, zt);
                self.entrance(&w, a, b, zt, r.di);
                cur = b; k += m; continue;
            }
            if street && self.gr == 2 {
                let m = if k + 1 < r.k1 && !is_lobby(k + 1) && (r.k1 - k) != 3 { 2 } else { 1 };
                let u1 = u0 + m as f64 * p;
                let (a, b) = (u0 + c0(k, PW), u1 - c1(k + m, PW));
                self.q(&w, "Wall", cur, a, 0.0, 0.0, zt);
                self.shop(&w, a, b, zt, k * 4 + r.di as i32, r.line);
                cur = b; k += m; continue;
            }
            let u1 = u0 + p;
            let t = (k + (self.r(r.di as i32, 5, 5) * 3.0) as i32) % 3;
            let (a, b, z0, z1, mat) = if street { (u0 + c0(k, PW), u1 - c1(k + 1, PW), 0.62, zt, "Glass") } else if t == 0 { let c = u0 + p / 2.0; (c - 0.62, c + 0.62, PAVE, 2.4, "Shaft") } else { (u0 + 0.5, u1 - 0.5, 1.5, if zt > 6.0 { zt - 0.7 } else { (zt - 0.35).min(3.6) }, "Glass") };
            let dp = if mat == "Shaft" { 0.22 } else { 0.35 };
            self.q(&w, "Wall", cur, a, 0.0, 0.0, zt);
            if l == 2 {
                self.q(&w, "Wall", a, b, 0.0, 0.0, zt);
                if mat == "Shaft" { self.q(&w, mat, a, b, 0.04, z0, z1) } else if street { self.q(&w, sunny(r.di), a + 0.1, b - 0.1, 0.04, z0 + 0.45, z1 - 0.4); self.q(&w, "Green", a + 0.1, b - 0.1, 0.06, PAVE + 0.4, z0 + 0.45) } else { self.q(&w, sunny(r.di), a + 0.1, b - 0.1, 0.04, z0 + 0.25, z1 - 0.15) }
                cur = b; k += 1; continue;
            }
            self.q(&w, "Wall", a, b, 0.0, 0.0, z0); self.q(&w, "Wall", a, b, 0.0, z1, zt);
            self.jamb(&w, "Wall", a, b, dp, z0, z1);
            if mat == "Shaft" {
                self.q(&w, mat, a, b, -dp, z0, z1);
                if l == 1 { self.bx(&w, "Wall", a - 0.15, b + 0.15, 0.0, 0.55, z1 + 0.1, z1 + 0.22, "kd") }
                if l == 0 {
                    self.bx(&w, "Rail", (a + b) / 2.0 - 0.02, (a + b) / 2.0 + 0.02, -dp, -dp + 0.03, z0, z1, "kb"); self.bx(&w, "Metal", (a + b) / 2.0 + 0.08, (a + b) / 2.0 + 0.12, -dp, -dp + 0.1, 0.95, 1.35, "k");
                    self.bx(&w, "Wall", a - 0.15, b + 0.15, 0.0, 0.55, z1 + 0.1, z1 + 0.22, "k"); self.bx(&w, "Glow", b + 0.3, b + 0.44, 0.0, 0.14, 1.95, 2.25, "k");
                }
            } else {
                // one bay in a few has a painted panel here too, so the ground floor belongs to the storeys above
                let (pm, left) = self.panel(r, k, 0);
                let pw = if street { (b - a) * 0.24 } else { 0.0 };
                let (pa, pb, ga, gb) = if left { (a, a + pw, a + pw, b) } else { (b - pw, b, a, b - pw) };
                if pw > 0.0 { self.q(&w, pm, pa, pb, -dp + 0.08, z0, z1); self.skin(&w, pm, pa, pb, -dp, -dp + 0.08, z0, z1, if left { "r" } else { "l" }) }
                self.gl(&w, mat, ga, gb, -dp, z0, z1);
                if l == 1 { self.q(&w, "Rail", (ga + gb) / 2.0 - 0.07, (ga + gb) / 2.0 + 0.07, 0.06 - dp, z0, z1); self.skin(&w, "Rail", a - 0.05, b + 0.05, 0.0, 0.09, z0 - 0.1, z0, "ft") }
                if l == 0 { self.bars(&w, ga, gb, -dp, z0, z1, if z1 - z0 > 4.0 { 4.3 } else { 3.05 }); self.bx(&w, "Rail", a - 0.05, b + 0.05, -0.02, 0.09, z0 - 0.1, z0, "k") }
            }
            if street { // plants between the fins
                let h = 0.5;
                self.skin(&w, "Wall", a + 0.1, b - 0.1, 0.0, 0.62, 0.0, PAVE + h, "flr"); self.lid(&w, "Soil", a + 0.1, b - 0.1, 0.0, 0.62, PAVE + h - 0.04);
                let mat = if self.r(k, r.di as i32, 90) < 0.3 { "Leaf" } else { "Green" };
                if l == 0 { self.drift(w.at(a + 0.15, 0.32, PAVE + h - 0.06), w.at(b - 0.15, 0.32, PAVE + h - 0.06), 0.3, 0.5, mat) } else { self.skin(&w, mat, a + 0.15, b - 0.15, 0.05, 0.56, PAVE + h, PAVE + h + 0.35, "flrt") }
            }
            cur = b; k += 1;
        }
        self.q(&w, "Wall", cur, ub, 0.0, 0.0, zt);
        if street && self.gr != 2 && l < 2 { for k in r.k0..=r.k1 {
            if lobby.is_some_and(|q| k > q.0 && k < q.0 + q.1) { continue }
            if (k == r.k0 && r.e0 < 0) || (k == r.k1 && r.e1 < 0) { continue }
            let u = (k as f64 * p).max(ua + 0.2).min(ub - 0.2);
            self.fin(&w, u, 0.0, zt);
        } }
        if street && self.gr == 2 { self.crate_roof(&w, r, p) }
        let mut k = r.k0;
        while k < r.k1 { // the edge of a garden on the ground floor's roof
            let c = self.cell(r.di, r.line, k);
            if self.is(c.0, c.1, self.g0) { k += 1; continue }
            let s = k;
            while k < r.k1 && { let c = self.cell(r.di, r.line, k); !self.is(c.0, c.1, self.g0) } { k += 1 }
            self.parapet(&w, r, s as f64 * p, k as f64 * p, s == r.k0, k == r.k1, self.z(self.g0));
        }
    }
    /// a concrete fin, deeper at the top than at the foot
    fn fin(&mut self, w: &Wall, u: f64, back: f64, zt: f64) {
        let (h, o0, o1) = (0.14, 0.42, 0.8);
        let (z0, z1) = (0.0, zt - 0.25);
        self.m.quad("Wall", w.at(u - h, o0, z0), w.at(u + h, o0, z0), w.at(u + h, o1, z1), w.at(u - h, o1, z1));
        self.m.quad("Wall", w.at(u - h, -back, z0), w.at(u - h, o0, z0), w.at(u - h, o1, z1), w.at(u - h, -back, z1));
        self.m.quad("Wall", w.at(u + h, o0, z0), w.at(u + h, -back, z0), w.at(u + h, -back, z1), w.at(u + h, o1, z1));
        self.lid(w, "Wall", u - h, u + h, -back, o1, z1);
    }
    /// pale bars of a window: uprights a metre apart, one level bar at zb
    #[allow(clippy::too_many_arguments)]
    fn bars(&mut self, w: &Wall, a: f64, b: f64, o: f64, z0: f64, z1: f64, zb: f64) {
        let n = ((b - a) / 1.15).round().max(1.0) as i32;
        for q in 0..=n { let u = (a + (b - a) * q as f64 / n as f64).max(a + 0.04).min(b - 0.04); self.bx(w, "Rail", u - 0.04, u + 0.04, o, o + 0.1, z0, z1, "kbt") }
        if zb > z0 + 0.3 && zb < z1 - 0.3 { self.bx(w, "Rail", a, b, o, o + 0.09, zb - 0.05, zb + 0.05, "klr") }
    }
    /// a pair of doors in a painted frame
    fn doors(&mut self, w: &Wall, c: f64, h: f64, o: f64, z0: f64, zt: f64, mat: &str) {
        for s in [-1.0, 1.0] {
            let (a, b) = if s < 0.0 { (c - h, c - 0.02) } else { (c + 0.02, c + h) };
            for (p, q) in [(a, a + 0.12), (b - 0.12, b)] { self.bx(w, mat, p, q, o, o + 0.12, z0, zt, "kb") }
            for (p, q) in [(z0, z0 + 0.28), (zt - 0.14, zt)] { self.bx(w, mat, a + 0.12, b - 0.12, o, o + 0.11, p, q, "klr") }
            let e = c + s * 0.18;
            self.m.close_up(|m| m.obox("Rail", w.at(e, o + 0.16, z0 + 0.8), [w.d[0], w.d[1], 0.0], [-w.o[0], -w.o[1], 0.0], [0.0, 0.0, 1.0], 0.04, 0.05, 0.7, ""));
        }
    }
    /// The lobby: glass far back between deep fins, a timber ceiling with lamps, a white canopy that carries the name.
    fn entrance(&mut self, w: &Wall, a: f64, b: f64, zt: f64, _di: usize) {
        let (dp, l, c) = (1.7, self.m.l, (a + b) / 2.0);
        let zc = 3.25; // under the canopy
        if l == 2 { self.gl(w, "Glass", a, b, 0.0, 0.0, zt) } else {
            let mut q = |mat: &str, p: [V3; 4]| self.m.quad(mat, p[0], p[1], p[2], p[3]);
            q("Wall", [w.at(a, 0.0, 0.0), w.at(a, -dp, 0.0), w.at(a, -dp, zt), w.at(a, 0.0, zt)]);
            q("Wall", [w.at(b, -dp, 0.0), w.at(b, 0.0, 0.0), w.at(b, 0.0, zt), w.at(b, -dp, zt)]);
            q("Wood", [w.at(a, -dp, zt), w.at(b, -dp, zt), w.at(b, 0.0, zt), w.at(a, 0.0, zt)]);
            // a landing a hand above the pavement: a broad apron slopes up to it, or two steps and a ramp to one side
            let (zl, wide) = (PAVE + 0.2, b - a > 5.0);
            let u1 = if wide { c + 1.25 } else { b };
            self.lid(w, "Tile", a, u1, -dp, if wide { -0.35 } else { 0.0 }, zl);
            if wide {
                self.skin(w, "Wall", a, u1, -0.4, -0.35, 0.0, zl, "f"); self.skin(w, "Pave2", a, u1, -0.4, 0.0, 0.0, zl - 0.1, "ft");
                self.m.quad("Pave2", w.at(u1, 0.0, zl), w.at(b, 0.0, PAVE + 0.02), w.at(b, -dp, PAVE + 0.02), w.at(u1, -dp, zl));
                self.skin(w, "Wall", u1 - 0.12, b - 1.1, -0.14, 0.0, 0.0, zl + 0.35, "flrt");
                let back = Wall { a: [w.at(b, 0.0, 0.0)[0], w.at(b, 0.0, 0.0)[1]], d: [-w.d[0], -w.d[1]], o: [-w.o[0], -w.o[1]] };
                self.q(&back, "Wall", 1.1, b - u1 + 0.12, 0.14, 0.0, zl + 0.35);
            } else { let q = 0.85; self.m.quad("Pave2", w.at(a, q, PAVE + 0.01), w.at(b, q, PAVE + 0.01), w.at(b, 0.0, zl), w.at(a, 0.0, zl)); self.skin(w, "Wall", a, b, 0.0, 0.01, 0.0, zl, "") }
            self.gl(w, "Glass", a, b, -dp, PAVE, zt);
            if l == 0 {
                self.bars(w, a, b, -dp, PAVE, zt, 2.55);
                self.doors(w, c, 0.95, -dp + 0.02, zl, 2.55, "PanA");
                for u in [a + 0.4, b - 0.4] { self.bx(w, "Glow", u - 0.09, u + 0.09, -dp + 0.02, -dp + 0.2, 1.8, 2.3, "k") }
                let n = ((b - a) / 1.8).round().max(1.0) as i32;
                for q in 0..n { let u = a + (b - a) * (q as f64 + 0.5) / n as f64; self.bx(w, "Glow", u - 0.3, u + 0.3, -1.1, -0.75, zt - 0.06, zt - 0.01, "t") }
            } else { self.q(w, "PanA", c - 0.8, c + 0.8, -dp + 0.1, PAVE, 2.4) }
            if self.gr != 2 { for u in [a - 0.01, b + 0.01] { self.fin(w, u, 0.0, zt) } }
        }
        let bw = (b - a - 0.5).min(3.4);
        if self.gr == 2 { self.board(w, c, 3.72, bw, 0.44, self.crate_out() + 0.045) } else { // the canopy
            let (x0, x1, o1) = (a - 0.12, b + 0.12, 1.55);
            self.skin(w, "Rail", x0, x1, 0.0, o1, zc, zc + 0.5, if l < 2 { "flrtd" } else { "flrt" });
            self.lid(w, "Leaf", x0 + 0.15, x1 - 0.15, 0.05, o1 - 0.15, zc + 0.53);
            self.board(w, c, zc + 0.25, bw, 0.38, o1 + 0.045);
            if l == 0 { for u in [x0 + 0.5, x1 - 0.5] { self.bx(w, "Glow", u - 0.12, u + 0.12, 0.6, 0.84, zc - 0.05, zc, "t") } }
        }
        if l == 0 { // rails beside the steps
            let y = PAVE + 0.02;
            for q in [-1.0, 1.0] { let u = c + q * 1.12; if u - 0.05 > a && u + 0.05 < b { self.bx(w, "Metal", u - 0.03, u + 0.03, -0.75, 0.35, y + 0.95, y + 1.0, ""); for o in [-0.7, 0.3] { self.bx(w, "Metal", u - 0.025, u + 0.025, o - 0.025, o + 0.025, y, y + 0.95, "bt") } } }
        }
    }
    /// a blank board for a name, flat, o out of the wall
    fn board(&mut self, w: &Wall, u: f64, z: f64, bw: f64, bh: f64, o: f64) {
        if bw < 1.6 || bh < 0.35 { return }
        if self.m.l == 0 { self.skin(w, "Screen", u - bw / 2.0 - 0.06, u + bw / 2.0 + 0.06, o - 0.04, o - 0.012, z - bh / 2.0 - 0.055, z + bh / 2.0 + 0.055, "flrtd") }
        if self.m.l < 2 { self.q(w, "Sign", u - bw / 2.0, u + bw / 2.0, o, z - bh / 2.0, z + bh / 2.0) }
        let p = w.at(u, o, z);
        self.i.boards.push(Board { x: p[0], y: p[1], z, face: w.o[1].atan2(w.o[0]), w: bw, h: bh });
    }
    /// One shop: a low painted sill, large panes, its own door.
    fn shop(&mut self, w: &Wall, a: f64, b: f64, zt: f64, key: i32, line: i32) {
        let (l, dp, ze) = (self.m.l, 0.38, 3.35);
        let mat = ["PanA", "Screen", "PanB", "Shaft"][(self.r(key, line, 60) * 4.0) as usize % 4];
        let left = self.r(key, line, 61) < 0.5;
        let (d0, d1) = if b - a < 3.0 { ((a + b) / 2.0 - 0.5, (a + b) / 2.0 + 0.5) } else if left { (a + 0.35, a + 1.4) } else { (b - 1.4, b - 0.35) };
        let c = w.at((d0 + d1) / 2.0, 0.0, 0.0);
        self.i.doors.push([c[0], c[1]]);
        self.board(w, (a + b) / 2.0, 3.72, (b - a - 0.9).min(4.2), 0.44, if self.crate_out() > 0.0 { self.crate_out() + 0.045 } else { 0.05 });
        self.q(w, "Wall", a, b, 0.0, ze, zt);
        if l == 2 { self.q(w, "Wall", a, b, 0.0, 0.0, ze); self.gl(w, "Shop", a, b, 0.04, 0.45, ze); return }
        self.jamb(w, "Wall", a, b, dp, PAVE, ze);
        self.gl(w, "Shop", a, b, -dp, PAVE, ze);
        for (p, q) in [(a, d0), (d1, b)] {
            if q - p < 0.12 { continue }
            self.skin(w, mat, p, q, -dp, -0.1, PAVE, 0.55, "ftlr");
            if l == 0 { self.bars(w, p, q, -dp, 0.55, ze, 2.62) }
        }
        if l == 0 {
            for (p, q) in [(d0, d0 + 0.12), (d1 - 0.12, d1)] { self.bx(w, mat, p, q, -dp, -dp + 0.14, PAVE, 2.5, "kb") }
            for (p, q) in [(PAVE, 0.4), (2.38, 2.5)] { self.bx(w, mat, d0 + 0.12, d1 - 0.12, -dp, -dp + 0.13, p, q, "klr") }
            self.bx(w, "Rail", d0, d1, -dp, -dp + 0.1, ze - 0.06, ze, "k");
            let e = if left { d1 - 0.2 } else { d0 + 0.2 };
            self.bx(w, "Rail", e - 0.02, e + 0.02, -dp + 0.15, -dp + 0.2, 0.9, 1.5, "");
            for u in [a + (b - a) * 0.25, a + (b - a) * 0.75] { self.bx(w, "Glow", u - 0.12, u + 0.12, 0.02, 0.2, 2.95, 3.15, "k") }
            // something on the pavement: a stand of goods, or a table with two chairs
            let u = if left { b - 1.1 } else { a + 1.1 };
            if b - a > 4.0 { if self.r(key, line, 62) < 0.5 {
                self.bx(w, "Wood", u - 0.75, u + 0.75, 0.05, 0.62, PAVE, 0.62, "bk");
                for (q, g) in ["Leaf", "PanB", "PanA", "Bloom"].iter().enumerate() { let x = u - 0.7 + 0.35 * q as f64; self.bx(w, g, x + 0.02, x + 0.33, 0.1, 0.58, 0.62, 0.78 + 0.05 * (q % 2) as f64, "b") }
            } else {
                let y = PAVE;
                self.bx(w, "Rail", u - 0.32, u + 0.32, 0.12, 0.7, y + 0.7, y + 0.75, ""); self.bx(w, "Metal", u - 0.04, u + 0.04, 0.37, 0.45, y, y + 0.7, "bt");
                for s in [-1.0, 1.0] { let x = u + s * 0.68; self.bx(w, mat, x - 0.2, x + 0.2, 0.2, 0.6, y + 0.4, y + 0.46, ""); self.bx(w, mat, x + s * 0.17 - 0.03, x + s * 0.17 + 0.03, 0.2, 0.6, y + 0.46, y + 0.86, ""); self.bx(w, "Metal", x - 0.03, x + 0.03, 0.37, 0.43, y, y + 0.4, "bt") }
            } }
        } else { self.q(w, mat, d0 + 0.1, d1 - 0.1, -dp + 0.08, PAVE, 2.4) }
    }
    fn crate_out(&self) -> f64 { 1.75 }
    /// The egg crate over the shops: two long beams with blades between them, open to the sky.
    fn crate_roof(&mut self, w: &Wall, r: &Run, p: f64) {
        let (l, o1, z0, z1) = (self.m.l, self.crate_out(), 3.45, 4.0);
        // the south one goes round an outer corner; at an inner corner it stops before the other's front
        let (a, b) = (r.k0 as f64 * p + if r.di == 0 && r.e0 < 0 { o1 + 0.05 } else { 0.0 }, r.k1 as f64 * p + if r.di == 0 && r.e1 > 0 { o1 } else { 0.0 });
        if b - a < 0.5 { return }
        let back = Wall { a: [w.at(b, 0.0, 0.0)[0], w.at(b, 0.0, 0.0)[1]], d: [-w.d[0], -w.d[1]], o: [-w.o[0], -w.o[1]] };
        if l == 2 { self.skin(w, "Rail", a, b, 0.0, o1, z0, z1, "flr"); self.lid(w, "FarCrate", a, b, 0.0, o1, z1); return }
        let t = 0.16;
        self.skin(w, "Rail", a, b, o1 - t, o1, z0, z1, "flrtd"); self.q(&back, "Rail", 0.0, b - a, t - o1, z0, z1);
        for o in [0.03, (o1 - t) / 2.0] { self.skin(w, "Rail", a, b, o, o + 0.1, z0 + 0.06, z1 - 0.06, "flrtd"); if l == 0 { self.q(&back, "Rail", 0.0, b - a, -o, z0 + 0.06, z1 - 0.06) } }
        let n = ((b - a) / 0.92).round().max(2.0) as i32;
        let h = 0.07;
        for q in 0..=n { let u = (a + (b - a) * q as f64 / n as f64).max(a + h).min(b - h); self.skin(w, "Rail", u - h, u + h, 0.13, o1 - t, z0 + 0.03, z1 - 0.03, if l == 0 { "lrtd" } else { "lrt" }) }
    }
    // ---------------------------------------------------------------- under the slab
    /// Ceilings over everything open below, and the legs that carry them.
    fn under(&mut self) {
        for f in 1..self.n {
            let mut used = vec![false; (self.nx * self.ny) as usize];
            for j in 0..self.ny { for i in 0..self.nx {
                let free = |u: &[bool], i: i32, j: i32| self.is(i, j, f) && !self.is(i, j, f - 1) && !u[(j * self.nx + i) as usize];
                if !free(&used, i, j) { continue }
                let (mut i1, mut j1) = (i, j + 1);
                while i1 < self.nx && free(&used, i1, j) { i1 += 1 }
                while j1 < self.ny && (i..i1).all(|q| free(&used, q, j1)) { j1 += 1 }
                for q in j..j1 { for p in i..i1 { used[(q * self.nx + p) as usize] = true } }
                let (a, b, c, d, z) = (self.xx(i), self.yy(j), self.xx(i1), self.yy(j1), self.z(f) - LO);
                self.m.quad("Rail", [a, d, z], [c, d, z], [c, b, z], [a, b, z]);
                if self.m.near() && f <= 2 { for q in i..i1 { for s in j..j1 { let (x, y) = (self.xx(q) + self.px / 2.0, self.yy(s) + self.py / 2.0); self.m.bx("Glow", x - 0.2, y - 0.2, z - 0.06, x + 0.2, y + 0.2, z - 0.01, "t") } } }
            } }
        }
        for (r, f0, f1) in self.voids.clone() {
            let (z0, z1) = (self.z(f0), self.z(f1) - LO);
            let mut at: Vec<(i32, i32)> = vec![];
            let even = |a: i32, b: i32| -> Vec<i32> { let k = ((b - a) as f64 / 2.0).round().max(1.0) as i32; (0..=k).map(|q| a + rnd_i((b - a) as f64 * q as f64 / k as f64)).collect() };
            for i in even(r.0, r.1) { at.push((i, r.2)); at.push((i, r.3)) }
            for j in even(r.2, r.3) { at.push((r.0, j)); at.push((r.1, j)) }
            at.sort(); at.dedup();
            for (i, j) in at {
                if [(i, j), (i - 1, j), (i, j - 1), (i - 1, j - 1)].iter().any(|c| self.is(c.0, c.1, f0)) { continue }
                let (sx, sy) = ((i == r.0) as i32 - (i == r.1) as i32, (j == r.2) as i32 - (j == r.3) as i32);
                if f0 == 0 { self.legs.push([self.xx(i) + 0.4 * sx as f64, self.yy(j) + 0.4 * sy as f64]) }
                self.leg(self.xx(i), self.yy(j), sx as f64, sy as f64, z0, z1);
            }
        }
    }
    /// A leg: slim at the foot, spreading along the edge it carries (both ways at a corner). sx, sy: which way the slab lies.
    fn leg(&mut self, x: f64, y: f64, sx: f64, sy: f64, z0: f64, z1: f64) {
        let h = z1 - z0;
        let (g, t) = ((0.17 * h).min(1.25), 0.36);
        // from the outer edge inward, or to both sides
        let span = |c: f64, s: f64, half: f64, thick: f64| if s == 0.0 { [c - half, c + half] } else if s > 0.0 { [c + 0.04, c + 0.04 + thick] } else { [c - 0.04 - thick, c - 0.04] };
        let corner = sx != 0.0 && sy != 0.0;
        let ring = |k: f64| -> Vec<V2> { // k 0 at the foot, 1 under the slab
            let half = t + (g - t) * k;
            let th = if corner { 0.72 + (g * 1.15 - 0.72) * k } else { 0.72 + 0.35 * k };
            let (a, b) = (span(x, sx, half, th), span(y, sy, half, th));
            rect(a[0], b[0], a[1], b[1])
        };
        let zs: &[(f64, f64)] = self.m.pick(&[(0.0, 0.25), (0.42, 0.0), (0.72, 0.38), (1.0, 1.0)], &[(0.0, 0.1), (0.45, 0.0), (1.0, 1.0)], &[(0.0, 0.3), (1.0, 0.8)]);
        for w in zs.windows(2) { self.m.loft("Wall", &ring(w[0].1), &ring(w[1].1), z0 + h * w[0].0, z0 + h * w[1].0) }
    }
    // ---------------------------------------------------------------- roofs
    fn roofs(&mut self) {
        for f in 1..=self.nf { for r in self.tops(f) {
            if f == self.nf { self.shaft_top(r) } else { self.garden(r, f) }
        } }
        self.i.trays.sort_by(|a, b| (b.z, b.area()).partial_cmp(&(a.z, a.area())).unwrap());
    }
    fn shaft_top(&mut self, r: R4) {
        let (a, b, c, d, z) = (self.xx(r.0), self.yy(r.2), self.xx(r.1), self.yy(r.3), self.z(self.nf));
        self.flat("Roof", a, b, c, d, z + 0.05);
        // the stair's light: a wedge of glass that faces the sun
        let (p, q, s, t, z0, z1, z2) = (a + 0.7, b + 0.75, c - 0.7, d - 0.7, z + 0.05, z + 0.4, z + 1.45);
        self.m.quad("Rail", [p, q, z0], [s, q, z0], [s, q, z1], [p, q, z1]);
        self.m.quad("Rail", [s, t, z0], [p, t, z0], [p, t, z2], [s, t, z2]);
        self.m.quad("Rail", [s, q, z0], [s, t, z0], [s, t, z2], [s, q, z1]);
        self.m.quad("Rail", [p, t, z0], [p, q, z0], [p, q, z1], [p, t, z2]);
        let g = 0.14;
        self.m.quad("Rail", [p, q, z1], [s, q, z1], [s, t, z2], [p, t, z2]);
        let up = |x: f64, y: f64| [x, y, z1 + (z2 - z1) * (y - q) / (t - q) + 0.04];
        self.m.quad_uv("Glass", up(p + g, q + g), up(s - g, q + g), up(s - g, t - g), up(p + g, t - g), [[0.1, 0.8], [2.9, 0.8], [2.9, 3.4], [0.1, 3.4]], [3.0, z2 + 4.0]);
    }
    /// what lies beside a roof: 1 open air, 0 the same roof goes on, -1 a wall that rises
    fn beside(&self, r: R4, f: i32) -> [i32; 4] {
        let look = |i: i32, j: i32| if self.is(i, j, f) { -1 } else if self.is(i, j, f - 1) { 0 } else { 1 };
        [(r.0..r.1).map(|i| look(i, r.2 - 1)).max().unwrap(), (r.2..r.3).map(|j| look(r.1, j)).max().unwrap(), (r.0..r.1).map(|i| look(i, r.3)).max().unwrap(), (r.2..r.3).map(|j| look(r.0 - 1, j)).max().unwrap()]
    }
    /// A roof people use: planters behind the parapet, grass or boards, a pergola, trees. A large one stays free for the
    /// rooftop the player picks.
    fn garden(&mut self, r: R4, f: i32) {
        let z = self.z(f) + 0.05;
        let (x0, y0, x1, y1) = (self.xx(r.0), self.yy(r.2), self.xx(r.1), self.yy(r.3));
        let side = self.beside(r, f);
        self.flat("Floor", x0, y0, x1, y1, z);
        // how much air there is over it
        let air = (f..self.nf).find(|q| self.is(r.0, r.2, *q)).map_or(99.0, |q| self.z(q) - LO - z);
        let e = side.map(|s| if s > 0 { PIN } else { 0.0 });
        let (mut a, mut b, mut c, mut d) = (x0 + e[3], y0 + e[0], x1 - e[1], y1 - e[2]);
        let top = f == self.n && self.sh == 3;
        if top { // the crown: a pergola all round the roof
            let g = 1.5f64.min((c - a).min(d - b) * 0.3);
            for (s, q) in side.iter().enumerate() { if *q > 0 { match s { 0 => { self.pergola(a, b, c, b + g, z, 2.9, true); b += g + 0.15 } 2 => { self.pergola(a, d - g, c, d, z, 2.9, true); d -= g + 0.15 } _ => {} } } }
            for (s, q) in side.iter().enumerate() { if *q > 0 { match s { 1 => { self.pergola(c - g, b, c, d, z, 2.9, true); c -= g + 0.15 } 3 => { self.pergola(a, b, a + g, d, z, 2.9, true); a += g + 0.15 } _ => {} } } }
        }
        if air > 50.0 && (c - a).min(d - b) >= 9.0 { self.i.trays.push(Tray { x0: a, y0: b, x1: c, y1: d, z }); return }
        if (c - a).min(d - b) < 0.9 { return }
        let key = self.lines.iter().position(|l| *l == f).unwrap_or(0) as i32 * 97 + r.0 * 13 + r.2 * 12;
        if !top { // planters along the open edges
            let t = 0.75f64.min((c - a).min(d - b) * 0.3);
            // one street side always, the other edges now and then: some terraces are green all round, some mostly boards
            let (lead, more) = (self.r(key, 6, 23) < 0.6, 0.25 + 0.35 * self.r(key, 7, 23));
            let want = |s: usize| match s { 0 if side[1] <= 0 || lead => true, 1 if side[0] <= 0 || !lead => true, _ => self.r(key, s as i32, 24) < more };
            let on = [side[0] > 0 && want(0), side[1] > 0 && want(1), side[2] > 0 && d - b > 4.0 && want(2), side[3] > 0 && c - a > 4.0 && want(3)];
            // only where the edge is really open: beside a wall or more of the same roof the bed stops
            for sd in [0usize, 1, 2, 3] {
                if !on[sd] { continue }
                let (k0, k1) = if sd % 2 == 0 { (r.0, r.1) } else { (r.2, r.3) };
                let open = |k: i32| { let (i, j) = match sd { 0 => (k, r.2 - 1), 1 => (r.1, k), 2 => (k, r.3), _ => (r.0 - 1, k) }; !self.is(i, j, f - 1) };
                let mut spans = vec![];
                let mut k = k0;
                while k < k1 { if !open(k) { k += 1; continue } let q = k; while k < k1 && open(k) { k += 1 } spans.push((q, k)) }
                for (q, k) in spans {
                    // east and west beds stop at those along the south and north edge
                    let at = |k: i32| if sd % 2 == 0 { self.xx(k).max(a).min(c) } else { self.yy(k).max(b + if on[0] { t } else { 0.0 }).min(d - if on[2] { t } else { 0.0 }) };
                    let (p, q) = (at(q), at(k));
                    let e = match sd { 0 => [p, b, q, b + t], 1 => [c - t, p, c, q], 2 => [p, d - t, q, d], _ => [a, p, a + t, q] };
                    self.bed(e[0], e[1], e[2], e[3], z, 0.5, key + sd as i32 + 5 * k);
                }
            }
            if on[0] { b += t } if on[1] { c -= t } if on[2] { d -= t } if on[3] { a += t }
        }
        self.room(a + 0.15, b + 0.15, c - 0.15, d - 0.15, z, air, key, top);
    }
    /// the free middle of a garden, cut into places of a fitting size
    #[allow(clippy::too_many_arguments)]
    fn room(&mut self, a: f64, b: f64, c: f64, d: f64, z: f64, air: f64, key: i32, crown: bool) {
        let (w, h) = (c - a, d - b);
        let (short, long) = (w.min(h), w.max(h));
        if short < 1.2 { return }
        let n = (long / (short * 1.25).max(4.2).min(8.0)).round().max(1.0) as i32;
        let first = (self.r(1, 1, 11) * 3.0) as i32 + key;
        for q in 0..n {
            let (t0, t1) = (q as f64 / n as f64, (q + 1) as f64 / n as f64);
            let g = 0.25;
            let e = if w >= h { [a + w * t0 + if q > 0 { g } else { 0.0 }, b, a + w * t1 - if q < n - 1 { g } else { 0.0 }, d] } else { [a, b + h * t0 + if q > 0 { g } else { 0.0 }, c, b + h * t1 - if q < n - 1 { g } else { 0.0 }] };
            let (cx, cy, s) = ((e[0] + e[2]) / 2.0, (e[1] + e[3]) / 2.0, (e[2] - e[0]).min(e[3] - e[1]));
            match (first + q) % 3 {
                0 => { // boards under a pergola
                    self.flat("Tile", e[0], e[1], e[2], e[3], z + 0.03);
                    if air > 50.0 && !crown { self.pergola(e[0] + 0.2, e[1] + 0.2, e[2] - 0.2, e[3] - 0.2, z, 2.6, false) } else { self.seat(cx, cy, z, s) }
                }
                1 => { // grass and trees
                    self.flat("Lawn", e[0], e[1], e[2], e[3], z + 0.06);
                    let k = (((e[2] - e[0]) * (e[3] - e[1]) / 14.0).round() as i32).clamp(1, 4);
                    for t in 0..k { let u = |s: i32| 0.22 + 0.56 * self.r(key + q * 5, t, s); let (x, y) = (e[0] + (e[2] - e[0]) * if k == 1 { 0.5 } else { (t as f64 + u(12)) / k as f64 }, e[1] + (e[3] - e[1]) * u(13)); let g = ((s * 0.3).min(1.15) * (0.8 + 0.4 * self.r(key + q, t, 14))).min((air - 0.3) / 3.6).max(0.45);
                        // the crown stays over its own roof
                        let keep = |v: f64, lo: f64, hi: f64| { let m = (1.35 * g).min((hi - lo) / 2.0); v.max(lo + m).min(hi - m) };
                        self.tree(keep(x, e[0], e[2]), keep(y, e[1], e[3]), z, g) }
                }
                _ => { // a table under a sunshade, or a bench, with pots
                    self.flat("Tile", e[0], e[1], e[2], e[3], z + 0.03);
                    self.seat(cx, cy, z, s);
                    for (t, (px, py)) in [(e[0] + 0.45, e[1] + 0.45), (e[2] - 0.45, e[3] - 0.45)].into_iter().enumerate() { self.pot(px, py, z, key + t as i32) }
                }
            }
        }
    }
    fn seat(&mut self, x: f64, y: f64, z: f64, s: f64) {
        if s < 2.0 { return }
        let cloth = if self.r((x * 50.0) as i32, (y * 50.0) as i32, 25) < 0.6 { "Sign" } else { "PanB" };
        if self.m.mid() {
            self.m.bx("Rail", x - 0.5, y - 0.5, z + 0.7, x + 0.5, y + 0.5, z + 0.76, ""); self.m.bx("Metal", x - 0.04, y - 0.04, z, x + 0.04, y + 0.04, z + 2.3, "bt");
            for (u, v) in [(-0.85, 0.0), (0.85, 0.0), (0.0, -0.85), (0.0, 0.85)] { self.m.bx("Wood", x + u - 0.22, y + v - 0.22, z, x + u + 0.22, y + v + 0.22, z + 0.45, "b") }
        }
        let n = self.m.pick(8, 6, 4);
        let (rg, hub) = (ngon(x, y, (s * 0.33).min(1.2), n, 0.5), [x, y, z + 2.62]);
        for i in 0..n { let (p, q) = (rg[i], rg[(i + 1) % n]); self.m.poly(cloth, &[at(p, z + 2.2), at(q, z + 2.2), hub]) }
        if self.m.near() { let p: Vec<V3> = rg.iter().rev().map(|p| at(*p, z + 2.2)).collect(); self.m.poly(cloth, &p) }
    }
    fn pot(&mut self, x: f64, y: f64, z: f64, key: i32) {
        if self.m.l == 2 { return }
        if self.m.l == 1 { self.m.bx(if key % 3 == 0 { "Bloom" } else { "Leaf" }, x - 0.28, y - 0.28, z + 0.4, x + 0.28, y + 0.28, z + 0.95, "b") }
        self.m.bx("PanA", x - 0.24, y - 0.24, z, x + 0.24, y + 0.24, z + 0.45, "b");
        if self.m.l == 0 { self.blob(x, y, z + 0.42, 0.34, 0.6, if key % 3 == 0 { "Bloom" } else { "Leaf" }, 0.0); }
    }
    /// a planter with a concrete kerb; the planting stands loosely over it
    #[allow(clippy::too_many_arguments)]
    fn bed(&mut self, a: f64, b: f64, c: f64, d: f64, z: f64, h: f64, key: i32) {
        if c - a < 0.3 || d - b < 0.3 { return }
        let (along, r) = (c - a > d - b, (c - a).min(d - b) / 2.0);
        let mat = if self.r(key, 2, 21) < 0.45 { "Leaf" } else { "Green" };
        let up = 0.45 + 0.3 * self.r(key, 2, 22);
        if self.m.l == 2 { self.m.bx(mat, a, b, z, c, d, z + h + 0.4, "b"); if r < 0.27 { self.flat(mat, a, b, c, d, z + h) } return }
        self.m.bx("Wall", a, b, z, c, d, z + h, "bt");
        self.flat("Soil", a, b, c, d, z + h);
        if self.m.l == 1 { self.m.bx(mat, a + 0.14, b + 0.14, z + h, c - 0.14, d - 0.14, z + h + up * 0.6, "b"); return }
        let (p, q) = if along { ([a + 0.1, (b + d) / 2.0, z + h - 0.05], [c - 0.1, (b + d) / 2.0, z + h - 0.05]) } else { ([(a + c) / 2.0, b + 0.1, z + h - 0.05], [(a + c) / 2.0, d - 0.1, z + h - 0.05]) };
        self.drift(p, q, r * 0.95, up, mat);
    }
    /// White posts and beams with slats across; `open` stands on the roof's edge and is slim.
    #[allow(clippy::too_many_arguments)]
    fn pergola(&mut self, a: f64, b: f64, c: f64, d: f64, z: f64, h: f64, edge: bool) {
        let (w, k) = (c - a, d - b);
        if w < 0.8 || k < 0.8 { return }
        let l = self.m.l;
        if l == 2 { self.flat("FarPerg", a, b, c, d, z + h); if edge { for (x0, y0, x1, y1) in [(a, b, c, b), (c, b, c, d), (c, d, a, d), (a, d, a, b)] { self.m.quad("Rail", [x0, y0, z + h - 0.35], [x1, y1, z + h - 0.35], [x1, y1, z + h], [x0, y0, z + h]) } } return }
        let along = w >= k;
        let (long, t) = (w.max(k), if edge { 0.11 } else { 0.08 });
        let n = (long / 3.7).round().max(1.0) as i32;
        let skip = if l == 0 { "" } else { "b" };
        for q in 0..=n { for s in [0, 1] {
            let u = t + (long - 2.0 * t) * q as f64 / n as f64;
            let (x, y) = if along { (a + u, if s == 0 { b + t } else { d - t }) } else { (if s == 0 { a + t } else { c - t }, b + u) };
            if l == 0 || edge { let t = if l == 0 { t } else { 0.12 }; self.m.bx("Rail", x - t, y - t, z, x + t, y + t, z + h - 0.2, "bt") }
        } }
        for s in [0, 1] { if along { let y = if s == 0 { b } else { d - 2.0 * t }; self.m.bx("Rail", a, y, z + h - 0.24, c, y + 2.0 * t, z + h, skip) } else { let x = if s == 0 { a } else { c - 2.0 * t }; self.m.bx("Rail", x, b, z + h - 0.24, x + 2.0 * t, d, z + h, skip) } }
        let m = (long / if edge { 0.92 } else { 0.75 }).round().max(2.0) as i32;
        let e = if edge { 0.13 } else if l == 0 { 0.09 } else { 0.103 };
        for q in 0..=m {
            let u = e + (long - 2.0 * e) * q as f64 / m as f64;
            let (z0, z1) = (z + h, z + h + 0.17);
            if along { self.m.bx("Screen", a + u - e, b - 0.12, z0, a + u + e, d + 0.12, z1, skip) } else { self.m.bx("Screen", a - 0.12, b + u - e, z0, c + 0.12, b + u + e, z1, skip) }
        }
    }
    /// a round mass of leaves
    #[allow(clippy::too_many_arguments)]
    fn blob(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64, mat: &str, turn: f64) {
        let n = self.m.pick(7, 5, 4);
        let sect: &[(f64, f64)] = self.m.pick(&[(0.35, 0.0), (0.95, 0.3), (0.85, 0.66), (0.3, 0.97)], &[(0.4, 0.0), (1.0, 0.45), (0.35, 0.97)], &[(0.5, 0.0), (1.0, 0.45), (0.4, 1.0)]);
        let ring = |s: (f64, f64)| -> Vec<V3> { ngon(x, y, r * s.0, n, turn).into_iter().map(|p| at(p, z + h * s.1)).collect() };
        for w in sect.windows(2) { let (p, q) = (ring(w[0]), ring(w[1])); for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, p[i], p[j], q[j], q[i]) } }
        let t = ring(sect[sect.len() - 1]);
        self.m.poly(mat, &t);
        if self.m.near() { let b: Vec<V3> = ring(sect[0]).into_iter().rev().collect(); self.m.poly(mat, &b) }
    }
    /// a small tree, about 3.6 m times s high
    fn tree(&mut self, x: f64, y: f64, z: f64, s: f64) {
        let k = |c: i32| self.r((x * 50.0) as i32, (y * 50.0) as i32, c);
        let (t, u, v) = (k(1), k(2), k(3));
        let mat = if v < 0.55 { "Leaf" } else { "Green" };
        if self.m.mid() { self.m.bx("Wood", x - 0.08 * s, y - 0.08 * s, z, x + 0.08 * s, y + 0.08 * s, z + 1.7 * s, "bt") }
        if self.m.l == 2 { if s > 0.6 { self.blob(x, y, z + 1.0 * s, 1.4 * s, 2.5 * s, mat, t) } return }
        self.blob(x, y, z + 1.15 * s, 1.2 * s, 2.0 * s, mat, t);
        let a = u * 2.0 * PI;
        self.blob(x + a.cos() * 0.55 * s, y + a.sin() * 0.55 * s, z + 1.75 * s, 0.85 * s, 1.75 * s, if v < 0.3 { "Green" } else { mat }, u);
        if self.m.near() { self.blob(x - a.cos() * 0.7 * s, y - a.sin() * 0.6 * s, z + 1.2 * s, 0.72 * s, 1.2 * s, mat, v) }
    }
    // ---------------------------------------------------------------- the ground round the building
    fn yards(&mut self) {
        let (w, d) = (self.w / 2.0, self.d / 2.0);
        self.flat("Pave", -w, -d, w, d, PAVE);
        if self.m.near() { for q in edges(&rect(-w, -d, w, d)) { let (a, b) = (q.a, [q.a[0] + q.d[0] * q.l, q.a[1] + q.d[1] * q.l]); self.m.quad("Pave", at(a, 0.0), at(b, 0.0), at(b, PAVE), at(a, PAVE)) } }
        // the open cells, as rectangles
        let mut used = vec![false; (self.nx * self.ny) as usize];
        for j in 0..self.ny { for i in 0..self.nx {
            let over = |i: i32, j: i32| self.is(i, j, self.g0);
            let free = |u: &[bool], i: i32, j: i32| !self.is(i, j, 0) && !u[(j * self.nx + i) as usize];
            if !free(&used, i, j) { continue }
            let o = over(i, j);
            let (mut i1, mut j1) = (i, j + 1);
            while i1 < self.nx && free(&used, i1, j) && over(i1, j) == o { i1 += 1 }
            while j1 < self.ny && (i..i1).all(|q| free(&used, q, j1) && over(q, j1) == o) { j1 += 1 }
            for q in j..j1 { for p in i..i1 { used[(q * self.nx + p) as usize] = true } }
            if !self.court.is_some_and(|c| i >= c.0 && i < c.1 && j >= c.2 && j < c.3) { self.planted((i, i1, j, j1), if o { self.z(self.g0) - LO } else { 99.0 }) }
        } }
        if let Some(c) = self.court { self.paved(c) }
    }
    /// the outline of open cells, out to the lot line where they lie at the edge
    fn plot(&self, r: R4) -> [f64; 4] {
        [if r.0 == 0 { -self.w / 2.0 + 0.15 } else { self.xx(r.0) }, if r.2 == 0 { -self.d / 2.0 + 0.15 } else { self.yy(r.2) }, if r.1 == self.nx { self.w / 2.0 - 0.15 } else { self.xx(r.1) }, if r.3 == self.ny { self.d / 2.0 - 0.15 } else { self.yy(r.3) }]
    }
    /// Planting before a wall or under the slab: beds with low kerbs, a clear way of 1.5 m along every wall, a path to the door.
    fn planted(&mut self, r: R4, air: f64) {
        let e = self.plot(r);
        let wall = |i: i32, j: i32| self.is(i, j, 0);
        let g = [(r.0..r.1).any(|i| wall(i, r.2 - 1)), (r.2..r.3).any(|j| wall(r.1, j)), (r.0..r.1).any(|i| wall(i, r.3)), (r.2..r.3).any(|j| wall(r.0 - 1, j))].map(|w| if w { 1.45 } else { 0.35 });
        let (a, b, c, d) = (e[0] + g[3], e[1] + g[0], e[2] - g[1], e[3] - g[2]);
        if c - a < 0.8 || d - b < 0.8 { return }
        let key = r.0 * 31 + r.2 * 7 + 500;
        // the path to the door parts it
        let mut cut = vec![(a, c)];
        for p in self.path.clone() { if p[1] >= d { cut = cut.into_iter().flat_map(|(a, c)| [(a, c.min(p[0] - 1.3)), (a.max(p[0] + 1.3), c)]).filter(|q| q.1 - q.0 > 0.7).collect() } }
        for (q, (a, c)) in cut.into_iter().enumerate() {
            let k = (((d - b) / 5.0).round() as i32).max(1);
            for t in 0..k {
                let (b, d) = (b + (d - b) * t as f64 / k as f64 + if t > 0 { 0.5 } else { 0.0 }, b + (d - b) * (t + 1) as f64 / k as f64 - if t < k - 1 { 0.5 } else { 0.0 });
                let key = key + q as i32 * 3 + t * 11;
                if (c - a).min(d - b) < 1.7 { self.bed(a, b, c, d, PAVE, 0.32, key); if air > 5.0 && c - a > 1.0 { let n = ((c - a) / 4.0).floor() as i32; for s in 0..n { self.tree(a + (c - a) * (s as f64 + 0.5) / n as f64, (b + d) / 2.0, PAVE, 0.95) } } continue }
                if self.m.l < 2 { self.m.bx("Wall", a, b, 0.0, c, d, PAVE + 0.28, "bt") }
                self.flat("Lawn", a, b, c, d, PAVE + 0.27);
                let z = PAVE + 0.25;
                if self.m.near() { self.drift([a + 0.2, b + 0.45, z], [c - 0.2, b + 0.45, z], 0.4, 0.7, "Green"); self.drift([a + 0.4, d - 0.45, z], [c - 0.2, d - 0.45, z], 0.35, 0.5, if key % 2 == 0 { "Bloom" } else { "Leaf" }) }
                else { self.m.bx("Green", a + 0.1, b + 0.1, z, c - 0.1, b + 0.85, z + 0.6, "b"); self.m.bx(if key % 2 == 0 { "Bloom" } else { "Leaf" }, a + 0.3, d - 0.8, z, c - 0.1, d - 0.1, z + 0.4, "b") }
                let n = ((c - a) / 3.6).round().max(1.0) as i32;
                for s in 0..n { self.tree(a + (c - a) * (s as f64 + 0.35 + 0.3 * self.r(key, s, 3)) / n as f64, b + (d - b) * (0.35 + 0.3 * self.r(key, s, 4)), z, (0.85 + 0.35 * self.r(key, s, 5)).min((air - 0.4) / 3.7)) }
            }
        }
    }
    /// The court: paving in the building's own bays, trees in round beds, benches, a small round pavilion.
    fn paved(&mut self, r: R4) {
        let e = self.plot(r);
        let (w, d) = (e[2] - e[0], e[3] - e[1]);
        if self.m.l < 2 {
            for i in r.0..=r.1 { let x = self.xx(i); if x - 0.2 > e[0] && x + 0.2 < e[2] { self.flat("Pave2", x - 0.2, e[1], x + 0.2, e[3], PAVE + 0.015) } }
            for j in r.2..=r.3 { let y = self.yy(j); if y - 0.2 > e[1] && y + 0.2 < e[3] { self.flat("Pave2", e[0], y - 0.2, e[2], y + 0.2, PAVE + 0.025) } }
        }
        let covered = |s: &S, x: f64, y: f64, q: f64| { let c = |x: f64, y: f64| s.is(((x - s.x0) / s.px).floor() as i32, ((y - s.y0) / s.py).floor() as i32, s.g0); c(x - q, y - q) || c(x + q, y + q) || c(x - q, y + q) || c(x + q, y - q) };
        // the ways to the door stay clear
        let door = self.path.first().copied().unwrap_or([0.0, 0.0]);
        let mut taken: Vec<(f64, f64, f64)> = self.legs.iter().map(|p| (p[0], p[1], 0.35)).collect();
        let free = |t: &[(f64, f64, f64)], x: f64, y: f64, q: f64| x - q > e[0] + 0.3 && x + q < e[2] - 0.3 && y - q > e[1] + 0.3 && y + q < e[3] - 0.6 && t.iter().all(|o| (o.0 - x).hypot(o.1 - y) > o.2 + q + 0.5) && ((x - door[0]).abs() > q + if w.min(d) < 5.6 { 0.72 } else { 1.0 } || y > door[1]);
        let q = (w.min(d) * 0.22).min(2.5);
        if q > 1.15 && w.min(d) > 5.4 {
            let mut best: Option<(f64, f64, f64)> = None;
            for i in 0..24 { for j in 0..24 {
                let (x, y) = (e[0] + w * (i as f64 + 1.0) / 25.0, e[1] + d * (j as f64 + 1.0) / 25.0);
                if !free(&taken, x, y, q + 0.4) || (self.g0 == 1 && covered(self, x, y, q + 0.6)) { continue }
                let s = (x - (e[0] + w * 0.66)).hypot(y - (e[1] + d * 0.42)) + if covered(self, x, y, q + 0.6) { 3.0 } else { 0.0 };
                if best.map_or(true, |b| s < b.2) { best = Some((x, y, s)) }
            } }
            if let Some((x, y, _)) = best { self.pavilion(x, y, q); taken.push((x, y, q + 0.6)) }
        }
        let n = (w * d / 17.0).round().clamp(2.0, 22.0) as usize;
        let mut put = 0;
        for t in 0..110 {
            if put >= n { break }
            let tight = w.min(d) < 5.6;
            let (s, bed) = if tight { (0.72, 0.68) } else { (0.85 + 0.4 * self.r(t, 3, 203), 0.95) };
            let (x, y) = if !tight { (e[0] + w * self.r(t, 1, 201), e[1] + d * self.r(t, 2, 202)) } else { // a narrow court has them in a row along the street
                let k = (w.max(d) / 4.4).round().max(1.0); let u = (t as f64 + 0.5) / k; if u > 1.0 { break }
                if w < d { (e[2] - bed - 0.32, e[1] + 0.4 + (d - 0.8) * u) } else { (e[0] + 0.4 + (w - 0.8) * u, e[1] + bed + 0.32) }
            };
            let cov = covered(self, x, y, 1.3 * s);
            if !free(&taken, x, y, bed) || (cov && self.z(self.g0) < 6.0) || self.near_wall(x, y, 1.5 * s) { continue }
            taken.push((x, y, bed + 0.2 + if tight { 0.8 } else { 0.0 })); put += 1;
            let k = self.m.pick(10, 6, 4);
            if self.m.l < 2 { self.m.prism("Wall", &ngon(x, y, bed, k, 0.0), 0.0, PAVE + 0.42, None, None); let p: Vec<V3> = ngon(x, y, bed, k, 0.0).iter().map(|p| at(*p, PAVE + 0.4)).collect(); self.m.poly("Green", &p) }
            self.tree(x, y, PAVE + 0.3, s);
            if self.m.near() && t % 2 == 0 { // a bench beside it, if there is room
                let (x, y) = (x, y - 1.35);
                if y > e[1] + 0.5 { self.m.bx("Wood", x - 0.85, y - 0.22, PAVE + 0.36, x + 0.85, y + 0.22, PAVE + 0.45, ""); for s in [-0.6, 0.6] { self.m.bx("Wall", x + s - 0.12, y - 0.2, PAVE, x + s + 0.12, y + 0.2, PAVE + 0.36, "bt") } }
            }
        }
    }
    /// is a built cell nearer than q?
    fn near_wall(&self, x: f64, y: f64, q: f64) -> bool { [(q, 0.0), (-q, 0.0), (0.0, q), (0.0, -q)].iter().any(|o| self.is(((x + o.0 - self.x0) / self.px).floor() as i32, ((y + o.1 - self.y0) / self.py).floor() as i32, 0)) }
    /// a round kiosk of glass under a broad white disc with a garden on it
    fn pavilion(&mut self, x: f64, y: f64, r: f64) {
        let (n, z1) = (self.m.pick(16, 10, 8), 2.75);
        let p = ngon(x, y, r, n, 0.0);
        let h = self.z(self.n) + 4.0;
        for i in 0..n { let (a, b) = (p[i], p[(i + 1) % n]); self.m.quad_uv("Shop", at(a, PAVE), at(b, PAVE), at(b, z1), at(a, z1), [[0.1, 0.8], [1.4, 0.8], [1.4, 3.5], [0.1, 3.5]], [1.5, h]) }
        if self.m.near() { for q in &p { self.m.obox("Screen", at([x + (q[0] - x) * 1.02, y + (q[1] - y) * 1.02], PAVE), norm([-(q[1] - y), q[0] - x, 0.0]), norm([x - q[0], y - q[1], 0.0]), [0.0, 0.0, 1.0], 0.11, 0.14, z1 - PAVE, "bt") } }
        let (o, i) = (ngon(x, y, r + 0.6, n, 0.0), ngon(x, y, r + 0.35, n, 0.0));
        self.m.prism("Rail", &o, z1, z1 + 0.32, None, if self.m.l < 2 { Some("Rail") } else { None });
        self.m.loft("Rail", &o, &i, z1 + 0.32, z1 + 0.32);
        let t: Vec<V3> = i.iter().map(|p| at(*p, z1 + 0.3)).collect();
        self.m.poly("Leaf", &t);
        if self.m.near() { self.blob(x, y, z1 + 0.3, r * 0.35, 0.5, "Green", 0.3); self.m.prism("PanA", &ngon(x, y, r + 0.04, n, 0.0), PAVE, 0.5, None, None) }
        // its door looks south: a small timber porch with a glass door
        if self.m.l < 2 {
            let w = Wall { a: [x, y - r], d: [1.0, 0.0], o: [0.0, -1.0] };
            self.skin(&w, "Screen", -0.62, 0.62, -0.35, 0.22, PAVE, 2.4, "flrt");
            self.gl(&w, "Shop", -0.48, 0.48, 0.25, PAVE + 0.1, 2.26);
            if self.m.near() { self.bx(&w, "Rail", 0.3, 0.36, 0.25, 0.32, 0.9, 1.5, ""); for u in [-0.5, 0.44] { self.bx(&w, "Screen", u, u + 0.06, 0.22, 0.29, PAVE, 2.3, "kb") } }
        }
        self.i.doors.push([x, y - r]);
    }
    /// the roofs at a floor line, as whole bay rectangles
    fn tops(&self, f: i32) -> Vec<R4> {
        let mut used = vec![false; (self.nx * self.ny) as usize];
        let at = |i: i32, j: i32| (j * self.nx + i) as usize;
        let mut v = vec![];
        for j in 0..self.ny { for i in 0..self.nx {
            let over = |i: i32, j: i32| (f + 1..self.nf).any(|q| self.is(i, j, q));
            let o = over(i, j);
            let free = |u: &[bool], i: i32, j: i32| self.is(i, j, f - 1) && !self.is(i, j, f) && !u[at(i, j)] && over(i, j) == o;
            if !free(&used, i, j) { continue }
            let mut i1 = i;
            while i1 < self.nx && free(&used, i1, j) { i1 += 1 }
            let mut j1 = j + 1;
            while j1 < self.ny && (i..i1).all(|q| free(&used, q, j1)) { j1 += 1 }
            for q in j..j1 { for p in i..i1 { used[at(p, q)] = true } }
            v.push((i, i1, j, j1));
        } }
        v
    }
    fn flat(&mut self, mat: &str, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        if x1 - x0 < 1e-3 || y1 - y0 < 1e-3 { return }
        self.m.quad_uv(mat, [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], [0.0; 2])
    }
    /// A loose row of planting from a to b, r thick and h high.
    fn drift(&mut self, a: V3, b: V3, r: f64, h: f64, mat: &str) {
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        if l < 0.2 { return }
        let n = (l / if self.big { 1.6 } else { 0.8 }).round().max(2.0) as i32;
        let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        let key = |q: i32, s: i32| self.r((a[0] * 50.0) as i32 + q * 977, (a[1] * 50.0) as i32, (a[2] * 50.0) as i32 * 7 + s);
        let rings: Vec<[V3; 5]> = (0..=n).map(|q| {
            let c = lerp(a, b, q as f64 / n as f64);
            let k = if q == 0 || q == n { 0.45 } else { 0.8 + 0.4 * key(q, 1) };
            let (r, h) = (r * k, h * if q == 0 || q == n { 0.5 } else { 0.7 + 0.5 * key(q, 2) });
            [[-1.0, 0.0], [-0.85, 0.6], [0.0, 1.0], [0.85, 0.6], [1.0, 0.0]].map(|s: [f64; 2]| [c[0] + d[1] * s[0] * r, c[1] - d[0] * s[0] * r, c[2] + s[1] * h])
        }).collect();
        for w in rings.windows(2) { for i in 0..4 { self.m.quad(mat, w[0][i], w[0][i + 1], w[1][i + 1], w[1][i]) } }
        let (p, q) = (rings[0], rings[n as usize]);
        self.m.poly(mat, &[p[4], p[3], p[2], p[1], p[0]]); self.m.poly(mat, &q);
    }
}

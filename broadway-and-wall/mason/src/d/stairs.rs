//! GRANITE STAIRS, after One Eleven Congress, Austin (1987). The whole building is a stair: a field of half bay cells,
//! each with its own height, so every step, notch and slot falls on a pier line and every riser is one whole group of
//! windows. Where a step is narrower than the one behind it the wall turns in by half a bay and leaves a dark glass slot
//! that runs from the base to the terrace. The coping of every step runs on round the taller parts as a belt, so all sides
//! tell where the steps are. Shapes: 1 stairs from south and north to a ridge, 2 a stair from the south east corner to a
//! broad top, 3 a block with a gable over its middle. Street: 1 portico, 2 shops, 3 winter garden at the corner.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Board, Info, Lot, Tray};
use std::collections::HashMap;
use std::f64::consts::PI;

const FL: f64 = 3.55;
const EDGE: f64 = 0.66; // pier line to lot line: plinths and belts stay on the lot
const INS: f64 = 0.35; // how deep the glass sits behind the pier line
const PW: f64 = 0.76; // pier
const BACK: f64 = 0.16; // how far the piers of the ground floors stand behind the corner ones
const ZP: f64 = 0.12; // top of the paving
const X3: V3 = [1.0, 0.0, 0.0];
const Y3: V3 = [0.0, 1.0, 0.0];
const Z3: V3 = [0.0, 0.0, 1.0];
const T: f64 = 1.618033988749895;
const ICO: [V3; 12] = [[-1., T, 0.], [1., T, 0.], [-1., -T, 0.], [1., -T, 0.], [0., -1., T], [0., 1., T], [0., -1., -T], [0., 1., -T], [T, 0., -1.], [T, 0., 1.], [-T, 0., -1.], [-T, 0., 1.]];
const ICF: [[usize; 3]; 20] = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];

fn rnd(x: f64) -> i32 { round_even(x) as i32 }
/// n bays over k steps, the widest at the bottom
fn split(n: i32, k: i32) -> Vec<i32> { (0..k).map(|q| n / k + (q >= k - n % k) as i32).collect() }
/// bays per shopfront: broad fronts of two bays, one single bay in the middle or at the ends
fn shares(k: i32) -> Vec<i32> {
    if k < 3 { return vec![k] }
    let q = (k - 1) / 2;
    let two = |n: i32| vec![2; n as usize];
    if k % 2 == 1 {
        if q % 2 == 0 { [two(q / 2), vec![1], two(q / 2)].concat() } else { [vec![1], two((q - 1) / 2), vec![1], two((q - 1) / 2), vec![1]].concat() }
    } else { [vec![1], two((k - 2) / 2), vec![1]].concat() }
}

/// A wall in its own measures: u along it, e out of it, z up.
#[derive(Clone, Copy)]
struct Fr { p: V2, d: V2, o: V2 }
impl Fr { fn at(&self, u: f64, e: f64, z: f64) -> V3 { [self.p[0] + self.d[0] * u + self.o[0] * e, self.p[1] + self.d[1] * u + self.o[1] * e, z] } }
#[derive(Clone, Copy, PartialEq, Debug)]
enum Turn { No, Out, In, Flat }
/// A flat stretch of wall: from grid line a to b (counting by sg), along x or not, on line l; side 0 south, 1 east, 2 north, 3 west.
#[derive(Clone, Copy)]
struct Run { a: i32, b: i32, sg: i32, f: Fr, x: bool, l: i32, side: usize }
impl Run {
    fn pt(&self, k: i32) -> (i32, i32) { if self.x { (k, self.l) } else { (self.l, k) } }
    /// the solid cell of the wall between k and k+sg
    fn cell(&self, k: i32) -> (i32, i32) {
        let (q, l) = (k.min(k + self.sg), self.l);
        match self.side { 0 => (q, l), 1 => (l - 1, q), 2 => (q, l - 1), _ => (l, q) }
    }
    /// the open cell in front of it
    fn open(&self, k: i32) -> (i32, i32) {
        let (q, l) = (k.min(k + self.sg), self.l);
        match self.side { 0 => (q, l - 1), 1 => (l, q), 2 => (q, l), _ => (l - 1, q) }
    }
    /// the pier lines it crosses: its two ends and every whole bay between
    fn stops(&self) -> Vec<i32> {
        let mut s = vec![self.a];
        let mut k = self.a + self.sg;
        while k != self.b { if k % 2 == 0 { s.push(k) } k += self.sg }
        s.push(self.b);
        s
    }
}

struct S<'a> {
    m: &'a mut Mesh, r: Rand, info: Info, ways: Vec<(u8, V2)>,
    w: f64, d: f64, n: i32, sh: u8, gr: u8,
    rr: i32, b: i32, ht: f64, zb: f64,
    nx: i32, ny: i32, gx: Vec<f64>, gy: Vec<f64>, px: f64, py: f64,
    gw: i32, gd: i32, h: Vec<i32>, levels: Vec<i32>,
    /// floors where a step's coping runs on round the whole building as a belt
    belts: Vec<i32>,
    top: Option<[i32; 4]>, cp: HashMap<(i32, i32), f64>,
    // the gabled block: cells left of the gable, where its tall part starts, the floors of the low part in front
    c0: i32, j0: i32, hb: i32,
    /// on a wide, shallow lot its rooftop lies on the west shoulder instead of in front: the cells up to its last one (else 0)
    beside: i32,
    /// the floor its rooftop lies on
    hr: i32,
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut s = S::plan(m, lot);
    for n in ["Leaf", "Leaf2"] { s.m.soft.push(n.into()) }
    s.walls();
    s.parapets();
    s.piers();
    s.terraces();
    if s.sh == 3 && !lot.step() { s.gables() }
    s.ground();
    if s.gr == 3 { s.garden() }
    s.info.trays.retain(|t| t.x1 - t.x0 > 3.0 && t.y1 - t.y0 > 3.0);
    s.info.pave = ZP;
    s.info.foot = crate::Foot { floors: s.b as u32, z: s.zb, each: FL };
    s.ways.sort_by_key(|w| w.0);
    s.info.doors = s.ways.iter().map(|w| w.1).collect();
    s.info
}

impl<'a> S<'a> {
    // ---------------------------------------------------------------- the massing: floors per cell
    fn plan(m: &'a mut Mesh, lot: Lot) -> S<'a> {
        let (w, d, n, sh, gr) = (lot.w, lot.d, lot.floors as i32, lot.shape, lot.ground);
        // floors: the base b, then g whole groups of rr floors
        let (rr, b) = if n <= 5 { (1, 2.min(n - 1)) } else if n <= 8 { (2, 2 + n % 2) } else { (3, 3 + n % 3) };
        let g = (n - b) / rr;
        // the grid: bays of about 3.3 m, each two cells wide
        let bays = |l: f64| rnd((l - 2.0 * EDGE) / 3.3).max(3);
        let (bx, by) = (bays(w), bays(d));
        let (nx, ny) = (2 * bx, 2 * by);
        let gx: Vec<f64> = (0..=nx).map(|i| -w / 2.0 + EDGE + (w - 2.0 * EDGE) * i as f64 / nx as f64).collect();
        let gy: Vec<f64> = (0..=ny).map(|j| -d / 2.0 + EDGE + (d - 2.0 * EDGE) * j as f64 / ny as f64).collect();
        let (px, py) = (gx[1] - gx[0], gy[1] - gy[0]);
        let (gw, gd) = if gr == 3 { (if bx >= 9 { 6 } else { 4 }, if by >= 12 { 8 } else if by >= 6 { 6 } else if by > 3 { 4 } else { 2 }) } else { (0, 0) };
        let mut s = S {
            m, r: Rand::new(7), info: Info::default(), ways: vec![], w, d, n, sh, gr, rr, b, ht: n as f64 * FL, zb: b as f64 * FL,
            nx, ny, gx, gy, px, py, gw, gd, h: vec![0; (nx * ny) as usize], levels: vec![], belts: vec![], top: None, cp: HashMap::new(), c0: 0, j0: 0, hb: 0, beside: 0, hr: 0,
        };
        let cell: Box<dyn Fn(i32, i32) -> i32> = match sh {
            _ if lot.step() => { s.top = Some([0, 0, nx, ny]); Box::new(move |_, _| n) } // (a step of a player's own building: one sheer block)
            1 => {
                let mut r = rnd(by as f64 * 0.38).max(3);
                r += (by - r) % 2;
                r = if by > 4 { r.min(by - 2) } else { by };
                let tall = g >= 10; // a tall one climbs in more steps, and further
                let mut ns = if g >= 18 { 5 } else if tall { 4 } else { 3 }.min((by - r) / 2).min(g);
                let (mut lev, mut edge) = (vec![n], vec![(ny - 2 * r) / 2]);
                if ns > 0 {
                    // whole groups each step goes down: even, and together most of the shaft, so that the stair is the building
                    let q = rnd(g as f64 * if ns == 1 { 0.45 } else if ns == 2 { 0.55 } else { 0.68 } / ns as f64).max(1);
                    for t in split((by - r) / 2, ns) { lev.push(lev[lev.len() - 1] - q * rr); edge.push(edge[edge.len() - 1] - 2 * t) }
                }
                if by == 4 && g > 1 { ns = 1; lev = vec![n, n - rnd(g as f64 * 0.35).max(1) * rr]; edge = vec![1, 0] } // a shallow lot: one step of half a bay
                s.top = Some([0, edge[0], nx, ny - edge[0]]);
                Box::new(move |i, j| {
                    let (a, e) = (j.min(ny - 1 - j), i.min(nx - 1 - i));
                    for k in 0..=ns as usize { if a >= edge[k] { return if e >= k as i32 { b.max(lev[k]) } else { b } } }
                    b
                })
            }
            2 => {
                // (the top takes most of the lot: a narrow one would read as a tower beside a low building)
                let tx = rnd(bx as f64 * 0.62).max(if bx > 3 { 3 } else { 2 });
                let ty = rnd(by as f64 * 0.62).max(if by > 3 { 3 } else { 2 });
                let (ex, ey) = (bx - tx, by - ty);
                let ns = 4.min(ex.max(ey)).min(g);
                let (tx_, ty_) = (split(ex, ns), split(ey, ns));
                let mut dr = vec![1; ns as usize];
                if g >= 6 { dr[0] = 2 }
                let mut k = 1;
                while (dr.iter().sum::<i32>() as f64) < 0.5 * g as f64 - 0.5 && g > 8 { let i = k % ns as usize; dr[i] += 1; k += 1 }
                let mut lev = vec![n];
                for q in &dr { lev.push(lev[lev.len() - 1] - q * rr) }
                lev.push(b);
                // 0 inside the tower, else (ring number, is it the ring's last cell)
                let ring = |a: i32, t: &[i32]| {
                    if a < 0 { return (0, false) }
                    let mut s = 0;
                    for (k, t) in t.iter().enumerate() { if a < s + 2 * t { return (k as i32 + 1, a == s + 2 * t - 1) } s += 2 * t }
                    (t.len() as i32, true)
                };
                s.top = Some([0, ny - 2 * ty, 2 * tx, ny]);
                Box::new(move |i, j| {
                    let ((kx, lx), (ky, ly)) = (ring(i - 2 * tx, &tx_), ring(ny - 2 * ty - 1 - j, &ty_));
                    let mut k = kx.max(ky);
                    if k == 0 { return n }
                    if (kx == k && ny - 1 - j < k) || (ky == k && i < k) { return b }
                    if kx == ky && lx && ly { k += 1 }
                    b.max(lev[k as usize])
                })
            }
            _ => {
                let hb = b + rr * (g >= 4) as i32 + rr * (g >= 11) as i32; // the low block
                let mut c = rnd(bx as f64 * 0.42).max(3);
                c += (bx - c) % 2;
                c = 2 * if bx > 3 { c.min(bx - 2) } else { 2 }; // cells across the gabled middle
                let c0 = (nx - c) / 2;
                let td = 2 * (by - 2).min(rnd(by as f64 * 0.72)).max(if by > 4 || (by == 4 && n > 15) { 3 } else { 2 }); // (a low one on a shallow lot keeps room for a rooftop)
                let j0 = ny - td;
                let sa = (c0 - 2).max(2.min(c0 - 1)); // the shoulders go out to the ends of the lot, all but a last step
                let (s1, s2) = (rnd(g as f64 * 0.28).max(1), rnd(g as f64 * 0.57).max(2));
                let (ha, hbb) = (hb.max(n - s1 * rr), hb.max(n - s2 * rr));
                (s.c0, s.j0, s.hb) = (c0, j0, hb);
                s.hr = hb;
                if (j0 - 1) as f64 * py < 3.95 && (c0 - 2) as f64 * px > 4.2 { (s.beside, s.hr) = (c0 - 1, ha) }
                s.gd = s.gd.min(j0); // the garden stays clear of the tower
                Box::new(move |i, j| {
                    let (e, a) = (i.min(nx - 1 - i), (j - j0).min(ny - 1 - j));
                    if a >= 0 && e >= c0 { return n }
                    if a >= 1 && e >= c0 - sa { return ha }
                    if a >= 2 && e >= c0 - sa - 1 { return hbb }
                    if e == 0 && j.min(ny - 1 - j) == 0 { return b }
                    hb
                })
            }
        };
        for i in 0..nx { for j in 0..ny { s.h[(i * ny + j) as usize] = if i >= nx - gw && j < s.gd { 0 } else { cell(i, j) } } }
        let mut l: Vec<i32> = s.h.iter().map(|q| b.max(*q)).chain([b]).collect();
        l.sort();
        l.dedup();
        s.belts = l.iter().copied().filter(|f| *f > b && *f < n).collect();
        if n > 40 { s.belts.push(b + 2 * rr) } // a tall one gets a taller foot
        s.levels = l;
        s.info.area = s.h.iter().sum::<i32>() as f64 * px * py;
        if gr == 1 { s.info.area -= b as f64 * nx as f64 * 2.0 * px * py * 0.9 } // the open portico
        s
    }
    fn hh(&self, i: i32, j: i32) -> i32 { if i >= 0 && i < self.nx && j >= 0 && j < self.ny { self.h[(i * self.ny + j) as usize] } else { 0 } }
    fn x(&self, i: i32) -> f64 { self.gx[i as usize] }
    fn y(&self, j: i32) -> f64 { self.gy[j as usize] }
    /// a side of the low block, or of the west shoulder, that the rooftop touches (that has hedges of its own)
    fn by_roof(&self, r: &Run) -> bool {
        if self.beside > 0 { return r.cell(r.a).0 < self.c0 }
        !r.x && r.a.min(r.b) < self.j0 - 1 && (r.side == 3 || self.gw == 0 || r.l == self.nx - self.gw)
    }
    fn in_tray(&self, c: (i32, i32)) -> bool { self.top.is_some_and(|t| c.0 >= t[0] && c.0 < t[2] && c.1 >= t[1] && c.1 < t[3]) }

    // ---------------------------------------------------------------- pieces
    /// box along a wall from u0 to u1, from i inside the pier line to e outside it
    #[allow(clippy::too_many_arguments)]
    fn s(&mut self, mat: &str, f: Fr, u0: f64, u1: f64, i: f64, e: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, f.at((u0 + u1) / 2.0, (e - i) / 2.0, z0), [f.d[0], f.d[1], 0.0], [-f.o[0], -f.o[1], 0.0], Z3, u1 - u0, e + i, z1 - z0, skip)
    }
    #[allow(clippy::too_many_arguments)]
    fn post(&mut self, mat: &str, x: f64, y: f64, z0: f64, z1: f64, w: f64, skip: &str) { self.m.obox(mat, [x, y, z0], X3, Y3, Z3, w, w, z1 - z0, skip) }
    fn ball(&mut self, mat: &str, c: V3, r: f64, rz: f64) {
        let a = self.r.random() * 6.0;
        let p = |q: V3| [c[0] + r * (q[0] * a.cos() - q[1] * a.sin()), c[1] + r * (q[0] * a.sin() + q[1] * a.cos()), c[2] + rz * q[2]];
        if self.m.near() { for f in ICF { self.m.poly(mat, &f.map(|k| p(norm(ICO[k])))) } return }
        for k in 0..4 { // eight sides are enough from afar
            let q = |k: usize| [[1.12, 0.0, 0.0], [0.0, 1.12, 0.0], [-1.12, 0.0, 0.0], [0.0, -1.12, 0.0]][k % 4];
            self.m.poly(mat, &[p(q(k)), p(q(k + 1)), p([0.0, 0.0, 1.05])]);
            if self.m.mid() && r > 0.7 { self.m.poly(mat, &[p(q(k + 1)), p(q(k)), p([0.0, 0.0, -1.05])]) }
        }
    }
    /// a trunk and a crown of four clumps
    fn tree(&mut self, x: f64, y: f64, z: f64, ht: f64, r: f64) {
        self.m.obox("Bark", [x, y, z], X3, Y3, Z3, 0.22, 0.22, ht - r * 0.5, "bt");
        let a = self.r.random() * 6.0;
        if self.m.l == 2 { self.ball("Leaf", [x, y, z + ht - r * 0.25], r * 1.12, r * 1.2) } // one crown as wide as the four
        else { self.ball("Leaf", [x, y, z + ht + r * 0.25], r * 0.8, r * 0.8) }
        for k in 0..3 {
            let t = a + k as f64 * 2.0 * PI / 3.0;
            let e = r * self.r.uniform(0.58, 0.74);
            if self.m.l == 2 { continue }
            self.ball(if k == 0 { "Leaf2" } else { "Leaf" }, [x + t.cos() * r * 0.55, y + t.sin() * r * 0.55, z + ht - r * (0.1 + 0.16 * k as f64)], e, e * 0.9);
        }
    }
    /// which cells are solid round a grid point above floor f: how the wall turns there
    fn turn(&self, p: (i32, i32), f: i32) -> Turn {
        let (i, j) = p;
        let s = [self.hh(i - 1, j - 1) > f, self.hh(i, j - 1) > f, self.hh(i, j) > f, self.hh(i - 1, j) > f];
        match s.iter().filter(|q| **q).count() { 0 | 4 => Turn::No, 1 => Turn::Out, 3 => Turn::In, _ => if s[0] == s[2] { Turn::Out } else { Turn::Flat } }
    }
    /// flat stretches of wall between cells for which `f` holds (heights of the inner and the outer cell)
    fn runs(&self, f: impl Fn(i32, i32) -> bool) -> Vec<Run> {
        let mut out = vec![];
        for side in [0, 2, 1, 3] {
            let x = side % 2 == 0;
            let (n, m) = if x { (self.nx, self.ny) } else { (self.ny, self.nx) };
            for l in 0..=m {
                let hit = |k: i32| {
                    let (a, b) = match side { 0 => ((k, l), (k, l - 1)), 2 => ((k, l - 1), (k, l)), 1 => ((l - 1, k), (l, k)), _ => ((l, k), (l - 1, k)) };
                    f(self.hh(a.0, a.1), self.hh(b.0, b.1))
                };
                let mut k = 0;
                while k < n {
                    if !hit(k) { k += 1; continue }
                    let a = k;
                    while k < n && hit(k) { k += 1 }
                    let (a, b, sg) = if side < 2 { (a, k, 1) } else { (k, a, -1) };
                    let p = if x { [self.x(a), self.y(l)] } else { [self.x(l), self.y(a)] };
                    let d = [[1.0, 0.0], [0.0, 1.0], [-1.0, 0.0], [0.0, -1.0]][side];
                    out.push(Run { a, b, sg, f: Fr { p, d, o: [d[1], -d[0]] }, x, l, side });
                }
            }
        }
        out
    }
    fn pitch(&self, r: &Run) -> f64 { if r.x { self.px } else { self.py } }

    // ---------------------------------------------------------------- walls, one band of floors at a time
    fn walls(&mut self) {
        let lv = self.levels.clone();
        for w in lv.windows(2) {
            let (f0, f1) = (w[0], w[1]);
            for r in self.runs(|a, b| a > f0 && b <= f0) { self.wall(&r, f0, f1) }
        }
    }
    fn wall(&mut self, r: &Run, f0: i32, f1: i32) {
        let (p, fr, n) = (self.pitch(r), r.f, (r.b - r.a).abs());
        let l = n as f64 * p;
        let (ta, tb) = (self.turn(r.pt(r.a), f0), self.turn(r.pt(r.b), f0));
        let (z0, z1) = (f0 as f64 * FL, f1 as f64 * FL);
        let (ea, eb) = (if ta == Turn::Out { 0.0 } else { INS }, if tb == Turn::Out { 0.0 } else { INS });
        let (q0, q1) = (fr.at(-ea, 0.0, 0.0), fr.at(l + eb, 0.0, 0.0));
        let slot = n == 1 && (ta == Turn::In || tb == Turn::In);
        let far = self.m.l == 2;
        let (b, rr) = (self.b, self.rr);
        let st = r.stops();
        // half a bay left over at a corner is solid granite: a broad corner pier, never a slit of a window
        if !slot { for w in st.windows(2) {
            if (w[1] - w[0]).abs() == 1 && n > 1 { let u = (w[0] - r.a).abs() as f64 * p; self.s("Stone", fr, u, u + p, INS - 0.02, 0.2, z0, z1, "lrkbt") }
        } }
        if far && !slot { // one flat face in the average colour of glass and sills, with the piers and the courses of the groups as flat strips
            let (a0, a1) = (fr.at(-ea, 0.12, 0.0), fr.at(l + eb, 0.12, 0.0));
            let zt = if f1 == self.n { (f1 - rr) as f64 * FL + 0.4 } else { z1 };
            for (mat, z0, z1) in [("Grid", z0, zt), ("GridTop", zt, z1)] {
                if z1 - z0 > 0.1 { self.m.quad_uv(mat, [a0[0], a0[1], z0], [a1[0], a1[1], z0], [a1[0], a1[1], z1], [a0[0], a0[1], z1], [[0.0, z0], [l, z0], [l, z1], [0.0, z1]], [0.0; 2]) }
            }
            for k in &st[1..st.len() - 1] { let u = (k - r.a).abs() as f64 * p; self.s("Stone", fr, u - PW / 2.0, u + PW / 2.0, 0.0, 0.30, z0, z1, "lrkbt") }
            for f in f0..f1 { if (f - b).rem_euclid(rr) == 0 { let z = f as f64 * FL; self.s("Stone", fr, 0.0, l, 0.0, 0.24, z - 0.56, z + 0.46, if self.n > 40 { "lrkbt" } else { "lrkb" }) } }
            return;
        }
        let u = if r.sg > 0 { r.a as f64 * p } else { (100 - r.a) as f64 * p } - ea;
        self.m.glass("Glass", [q0[0], q0[1]], [q1[0], q1[1]], z0, z1, self.ht * 1.05, INS, u, Some(l.max(12.0)));
        if far { return }
        let group = |f: i32| (f - b).rem_euclid(rr) == 0;
        if slot { // the dark slot: only thin metal at the floors, stone at the groups
            for f in f0..f1 {
                let z = f as f64 * FL;
                if group(f) { self.s("Stone", fr, -ea, l + eb, INS - 0.02, 0.06, z - 0.55, z + 0.3, self.m.pick("lrk", "lrkb", "lrkb")) }
                else if self.m.near() { self.s("Metal", fr, -ea, l + eb, INS - 0.02, -0.2, z - 0.4, z + 0.15, "lrk") }
            }
            return;
        }
        // a slim jamb where the wall dies into the step behind it
        if ta == Turn::In { self.s("Stone", fr, -INS, 0.5, INS - 0.02, 0.12, z0, z1, "bt") }
        if tb == Turn::In { self.s("Stone", fr, l - 0.5, l + INS, INS - 0.02, 0.12, z0, z1, "bt") }
        // the courses run behind the piers from end to end. Where the wall goes on below a floor whose steps end there, their
        // parapet and coping run on round it as a belt; where it stands on their terrace they do not
        let over: Vec<bool> = (0..n).map(|q| { let c = r.open(r.a + q * r.sg); self.hh(c.0, c.1) < f0 }).collect();
        let (v0, v1) = (if ta == Turn::Out { PW / 2.0 } else { -INS }, l - if tb == Turn::Out { PW / 2.0 } else { -INS });
        for f in f0..f1 {
            let z = f as f64 * FL;
            // (nobody sees the underside of a sill high up)
            let k = if self.m.near() && z < 40.0 { "" } else { "b" };
            let mut q = 0;
            while q < n {
                let first = q;
                let belt = self.belts.contains(&f) && (f > f0 || over[q as usize]);
                while q < n && (f > f0 || over[q as usize] == over[first as usize]) { q += 1 }
                let (u0, u1) = (if first > 0 { first as f64 * p } else { v0 }, if q < n { q as f64 * p } else { v1 });
                if belt {
                    let (dz, e) = if r.x { (0.0, 0.52) } else { (-0.012, 0.505) };
                    self.s("Stone", fr, u0, u1, INS - 0.02, 0.30, z - 0.62, z + 0.85, "kt");
                    let c0 = if first > 0 { u0 - 0.02 } else if ta == Turn::Out { -e } else { 0.3 };
                    let c1 = if q < n { u1 + 0.02 } else if tb == Turn::Out { l + e } else { l - 0.3 };
                    self.s("Trim", fr, c0, c1, INS - 0.02, e, z + 0.80 + dz, z + 1.12 + dz, &format!("k{k}"));
                } else if group(f) {
                    self.s("Stone", fr, u0, u1, INS - 0.02, 0.24, z - 0.56, z + 0.16, "lrkt");
                    self.s("Trim", fr, u0, u1, INS - 0.02, 0.30, z + 0.16, z + 0.46, &format!("lrk{k}"));
                } else if f1 == self.n && f > self.n - rr { self.s("Metal", fr, u0, u1, INS - 0.02, -0.14, z - 0.34, z + 0.3, &format!("lrk{k}")) }
                else {
                    self.s("Stone", fr, u0, u1, INS - 0.02, 0.10, z - 0.42, z + 0.36, &format!("lrk{k}")); // one plain member: a square grid, not stripes
                }
            }
        }
        for w in st.windows(2) {
            if (w[1] - w[0]).abs() == 2 { let um = ((w[0] - r.a).abs() + 1) as f64 * p; self.s("Metal", fr, um - 0.08, um + 0.08, INS - 0.02, -0.2, z0, z1, "bkt") }
        }
    }

    // ---------------------------------------------------------------- the crown
    /// Height of the parapet above the tray over the wall of a cell. It goes on climbing in the same steps: two sided
    /// stair, one or two broad steps at both ends of the ridge; corner stair, up both ways round the tray to the back corner.
    fn crown(&self, c: (i32, i32), side: usize) -> f64 {
        let rs = if self.n > 12 { 1.5 } else if self.n > 8 { 1.1 } else if self.n > 5 { 0.8 } else { 0.5 };
        let [ia, ja, ib, jb] = self.top.unwrap_or_default();
        let (i, j) = c;
        if self.sh == 1 && side % 2 == 1 { return 0.86 + rs * 2.min((j - ja) / 2).min((jb - 1 - j) / 2) as f64 }
        if self.sh == 2 {
            let (m, n) = ((ib - ia) / 2, (jb - ja) / 2);
            let (e, f) = ((ib - 1 - i).div_euclid(2), (j - ja).div_euclid(2)); // bays from the front corner
            return 0.86 + rs * (4 * [e, f, n + e, m + f][side] / (m + n)) as f64; // three broad steps from corner to corner
        }
        0.86
    }
    /// the high parts are open frames of granite
    fn crown_wall(&mut self, r: &Run, z: f64, dz: f64) {
        let (p, fr) = (self.pitch(r), r.f);
        let ks: Vec<i32> = (0..(r.b - r.a).abs()).map(|q| r.a + q * r.sg).collect();
        let hc: Vec<f64> = ks.iter().map(|k| self.crown(r.cell(*k), r.side)).collect();
        self.s("Trim", fr, 0.0, ks.len() as f64 * p, 0.2, 0.44 + dz, z - 0.62, z - 0.22, "k");
        let simple = self.m.l == 2;
        let mut q = 0;
        while q < ks.len() {
            let (c, k, first) = (hc[q], &ks[q], q);
            q += 1;
            while q < ks.len() && hc[q] == c && (c < 2.9 || simple) { q += 1 }
            let (u0, u1) = (first as f64 * p, q as f64 * p);
            for g in first..q { for g in [ks[g], ks[g] + r.sg] { let e = self.cp.entry(r.pt(g)).or_insert(0.0); *e = e.max(c) } }
            let (first, q) = (first, q - 1);
            let (lo, hi) = (if first > 0 { hc[first - 1] } else { 9e9 }, if q + 1 < ks.len() { hc[q + 1] } else { 9e9 });
            let sk = format!("{}{}", if lo >= c { "l" } else { "" }, if hi >= c { "r" } else { "" });
            let t = z + c + dz;
            if c < 2.9 || simple { self.s("Stone", fr, u0, u1, 0.32, 0.30, z - 1.0, t, &format!("t{sk}")) }
            else {
                let m = 0.42f64.min(p * 0.26);
                let first = k % 2 == if r.sg > 0 { 0 } else { 1 };
                let a0 = u0 + if first { m } else { 0.0 };
                let a1 = u1 - if !first { m } else { 0.0 };
                self.s("Stone", fr, u0, u1, 0.32, 0.30, z - 1.0, z + 1.0, &sk);
                if a0 > u0 { self.s("Stone", fr, u0, a0, 0.32, 0.30, z + 1.0, t - 0.6, "bt") }
                if a1 < u1 { self.s("Stone", fr, a1, u1, 0.32, 0.30, z + 1.0, t - 0.6, "bt") }
                self.s("Stone", fr, u0, u1, 0.32, 0.30, t - 0.6, t, &format!("t{sk}"));
            }
            self.s("Trim", fr, u0 - if lo < c { 0.12 } else { 0.0 }, u1 + if hi < c { 0.12 } else { 0.0 }, 0.40, 0.52 + dz, t - 0.02, t + 0.30, self.m.pick("", "b", "b"));
        }
    }
    // ---------------------------------------------------------------- parapets and copings, hedges behind them
    fn parapets(&mut self) {
        let (n, sh) = (self.n, self.sh);
        for hh in self.levels.clone() {
            for r in self.runs(|a, b| a == hh && b < hh) {
                let (p, fr, k) = (self.pitch(&r), r.f, (r.b - r.a).abs());
                let l = k as f64 * p;
                let (ta, tb) = (self.turn(r.pt(r.a), hh - 1), self.turn(r.pt(r.b), hh - 1));
                let (z, dz) = (hh as f64 * FL, if r.x { 0.0 } else { -0.012 });
                let (ea, eb) = (if ta == Turn::Out { 0.0 } else { INS }, if tb == Turn::Out { 0.0 } else { INS });
                let tray = self.in_tray(r.cell(r.a)) || (sh == 3 && hh == self.hr && self.by_roof(&r));
                if tray && sh != 3 { self.crown_wall(&r, z, dz); continue }
                if sh == 3 && hh == n {
                    self.s("Trim", fr, -ea, l + eb, 0.2, 0.44 + dz, z - 0.62, z - 0.22, "k");
                    if r.x { continue } // the gables stand here
                }
                let lid = self.m.pick("", "b", "blrk");
                self.s("Stone", fr, -ea, l + eb, 0.32, 0.30, z - if sh != 3 || hh < n { 0.62 } else { 1.0 }, z + 0.86 + dz, "t");
                self.s("Trim", fr, if ta == Turn::Out { -0.52 - dz } else { -ea }, l + if tb == Turn::Out { 0.52 + dz } else { eb }, 0.40, 0.52 + dz, z + 0.84 + dz, z + 1.16 + dz, lid);
                if tray || (sh == 3 && hh == n) || k == 1 { continue }
                self.beds(&r, hh, ta, tb);
            }
        }
    }
    /// A long planter behind a parapet, with a clipped hedge and round bushes in it. South and north ones run to the corner.
    fn beds(&mut self, r: &Run, hh: i32, ta: Turn, tb: Turn) {
        let (p, fr, z) = (self.pitch(r), r.f, hh as f64 * FL);
        let l = (r.b - r.a).abs() as f64 * p;
        let q = if r.x { self.py } else { self.px };
        let inward = (-fr.o[0] as i32, -fr.o[1] as i32);
        // how wide the ledge is: half a bay leaves room for a narrow bed only
        let one = (0..(r.b - r.a).abs()).any(|k| { let c = r.cell(r.a + k * r.sg); self.hh(c.0 + inward.0, c.1 + inward.1) != hh });
        let i1 = if one { q - 0.62 } else { 1.5 };
        let end = |t: Turn| if t == Turn::Out { if r.x { 0.47 } else { i1 + 0.12 } } else { 0.62 };
        let (u0, u1) = (end(ta), l - end(tb));
        if u1 - u0 < 1.2 || i1 < 0.8 { return }
        if self.m.mid() { self.s("Trim", fr, u0, u1, i1, -0.46, z + 0.02, z + 0.5, "b") }
        self.s("Green", fr, u0 + 0.12, u1 - 0.12, i1 - 0.12, -0.5, z + self.m.pick(0.5, 0.5, 0.02), z + 1.2, "b");
        let n = rnd((u1 - u0) / 1.25).max(1);
        for w in 0..n {
            let (on, e) = (self.r.random() < 0.5, self.r.uniform(0.42, 0.66));
            if !on || self.m.l == 2 { continue }
            let c = fr.at(u0 + (u1 - u0) * (w as f64 + 0.5) / n as f64, -(0.46 + i1) / 2.0, z + 1.3);
            self.ball("Leaf", c, e.min((i1 - 0.3) * 0.6), e * 0.9);
        }
    }
    // ---------------------------------------------------------------- piers: from the terrace or the base up to the underside of the coping
    fn piers(&mut self) {
        let (n, b) = (self.n, self.b);
        for i in 0..=self.nx {
            for j in 0..=self.ny {
                let c4 = [self.hh(i - 1, j - 1), self.hh(i, j - 1), self.hh(i, j), self.hh(i - 1, j)];
                let mut s = None;
                for f0 in &self.levels[..self.levels.len() - 1] {
                    let f0 = *f0;
                    let t = self.turn((i, j), f0);
                    let on = c4[2] > f0;
                    if t == Turn::Out || (t == Turn::Flat && ((on == (c4[3] > f0) && i % 2 == 0) || (on == (c4[1] > f0) && j % 2 == 0))) { s = Some(f0); break }
                }
                let hi = *c4.iter().max().unwrap();
                if self.m.l == 2 && s.is_some_and(|f| self.turn((i, j), f) == Turn::Flat) && self.turn((i, j), hi - 1) != Turn::Out { continue } // from afar the piers along a wall are flat strips on it
                let s = match s { Some(s) => s, None if hi == b && self.turn((i, j), 0) == Turn::Out => b, _ => continue };
                let z0 = s as f64 * FL - if s == b { 0.3 } else { 0.0 };
                let z1 = hi as f64 * FL + 0.85 + if hi == n { (self.cp.get(&(i, j)).unwrap_or(&0.86) - 0.86).max(0.0) } else { 0.0 };
                let (x, y) = (self.x(i), self.y(j));
                // no face where the building stands behind it to the top
                let mut hide = String::from("bt");
                for (k, a, b) in [("l", 0, 3), ("f", 0, 1), ("r", 1, 2), ("k", 2, 3)] { if c4[a].min(c4[b]) == hi { hide += k } }
                if self.sh == 3 && hi == n && self.c0 < i && i < self.nx - self.c0 { self.post("Stone", x, y, z0, self.ht - 1.0, PW, &hide); continue } // under the gables the gable's own piers take over
                if self.m.l == 2 { // shaft and cap in one
                    self.post("Stone", x, y, z0, z1, PW, &hide);
                    continue;
                }
                self.post("Stone", x, y, z0, z1, PW, "bt");
            }
        }
    }
    // ---------------------------------------------------------------- terrace floors
    fn terraces(&mut self) {
        let (nx, ny) = (self.nx, self.ny);
        // rows of cells of one height, then rows alike
        let e = |k: i32, q: i32| if k > q { INS + 0.05 } else { 0.0 };
        let mut open: Vec<([i32; 3], [f64; 4])> = vec![];
        for j in 0..=ny {
            let mut row = vec![];
            let mut i = 0;
            while i < nx && j < ny {
                let q = self.hh(i, j);
                let side = |i: i32| (self.hh(i, j - 1) > q, self.hh(i, j + 1) > q);
                let (i0, s) = (i, side(i));
                while i < nx && self.hh(i, j) == q && side(i) == s { i += 1 }
                if q > 0 { row.push(([i0, i, q], [self.x(i0) - e(self.hh(i0 - 1, j), q), self.y(j) - e(self.hh(i0, j - 1), q), self.x(i) + e(self.hh(i, j), q), self.y(j + 1) + e(self.hh(i0, j + 1), q)])) }
            }
            for (k, r) in std::mem::take(&mut open) {
                if let Some(n) = row.iter_mut().find(|n| n.0 == k && n.1[0] == r[0] && n.1[2] == r[2]) { n.1[1] = r[1]; continue }
                let z = k[2] as f64 * FL + 0.02;
                self.m.quad("Pave", [r[0], r[1], z], [r[2], r[1], z], [r[2], r[3], z], [r[0], r[3], z]);
            }
            open = row;
        }
        // wide steps: a tree at every other bay along their edges
        for i in (1..nx - 1).step_by(2) { for j in (1..ny - 1).step_by(2) {
            let q = self.hh(i, j);
            if q < self.b || q == self.n || (self.sh == 3 && i < nx - self.gw && j < self.j0) || i <= self.beside || (-1..=1).any(|a| (-1..=1).any(|b| self.hh(i + a, j + b) != q)) { continue }
            let (x, y, z) = (self.x(i) + self.px * 0.5, self.y(j) + self.py * 0.5, q as f64 * FL);
            let same = |a: i32, b: i32| (0..2).all(|c| (0..2).all(|d| self.hh(i + 2 * a + c, j + 2 * b + d) == q));
            if same(1, 0) && same(-1, 0) && same(0, 1) && same(0, -1) { // the middle of a wide deck: lawns with paths between them
                // long lawns: they join along the deck, with a path across at every fourth bay
                let run = |a: i32, b: i32| (1..40).take_while(|k| same(a * k, b * k)).count();
                let (kx, ky) = (run(1, 0) + run(-1, 0), run(0, 1) + run(0, -1));
                let along = kx >= ky;
                if kx.min(ky) > 6 { continue } // where two decks meet, an open square
                let (ex, ey) = if along { (if i / 2 % 4 == 0 { 0.6 } else { 0.0 }, 0.45) } else { (0.45, if j / 2 % 4 == 0 { 0.6 } else { 0.0 }) };
                self.m.bx("Green", x - self.px + ex, y - self.py + ey, z + 0.02, x + self.px, y + self.py - if along { ey } else { 0.0 }, z + 0.24, "b");
                continue;
            }
            // on a deck with lawns every other tree stands back
            let wide = [(1, 0), (-1, 0), (0, 1), (0, -1)].iter().any(|d| (1..3).all(|k| same(d.0 * k, d.1 * k)) && same(-d.0, -d.1) == false) && [(1, 1), (-1, 1), (1, -1), (-1, -1)].iter().any(|d| same(d.0, d.1) && same(2 * d.0, 2 * d.1));
            if wide && (i / 2 + j / 2) % 2 == 1 { continue }
            if self.m.near() { self.m.bx("Trim", x - 0.8, y - 0.8, z + 0.02, x + 0.8, y + 0.8, z + 0.5, "b") }
            if self.m.mid() { self.m.bx("Green", x - 0.68, y - 0.68, z + self.m.pick(0.5, 0.02, 0.02), x + 0.68, y + 0.68, z + 0.8, "b") }
            let (a, c) = (self.r.uniform(2.3, 3.0), self.r.uniform(1.15, 1.5));
            self.tree(x, y, z + 0.6, a, c);
        } }
        if let Some([i0, j0, i1, j1]) = self.top {
            // where the winter garden cuts its corner off, the larger rectangle and what is left beside it
            let (ic, jc) = (self.nx - self.gw, self.gd);
            let (px, py) = (self.px, self.py);
            let area = move |r: &[i32; 4]| (r[2] - r[0]) as f64 * px * (r[3] - r[1]) as f64 * py;
            let parts = if ic < i1 && jc > j0 {
                let (a, b) = ([[i0, j0, ic, j1], [ic, jc, i1, j1]], [[i0, jc, i1, j1], [i0, j0, ic, jc]]);
                if area(&a[0]) >= area(&b[0]) { a.to_vec() } else { b.to_vec() }
            } else { vec![[i0, j0, i1, j1]] };
            for [i0, j0, i1, j1] in parts {
                self.info.trays.push(Tray { x0: self.x(i0) + 0.5, y0: self.y(j0) + 0.5, x1: self.x(i1) - 0.5, y1: self.y(j1) - 0.5, z: self.n as f64 * FL + 0.03 });
            }
        }
    }
    // ---------------------------------------------------------------- the gable over the middle: crow steps of half a bay, a metal roof between
    fn gables(&mut self) {
        let (i0, i1, h, px) = (self.c0, self.nx - self.c0, self.ht, self.px);
        let (xa, xb) = (self.x(i0), self.x(i1));
        let m = i1 - i0;
        let half = m as f64 / 2.0;
        let (ya, yb) = (self.y(self.j0), self.y(self.ny));
        let rise = (px * 1.05).min(9.0 / half);
        let zt = |q: i32| h + 1.05 + rise * (q.min(m - 1 - q) + 1) as f64; // top of the crow step over cell q
        for (y, sg) in [(ya, 1.0), (yb, -1.0)] {
            let f = Fr { p: [if sg > 0.0 { xa } else { xb }, y], d: [sg, 0.0], o: [0.0, -sg] };
            for q in 0..m {
                let z = zt(q);
                let (u0, u1, ctr) = (q as f64 * px, (q + 1) as f64 * px, q.min(m - 1 - q));
                let lo = 2 * q < m;
                self.s("Stone", f, u0, u1, 0.5, 0.30, h - 1.0, z, "bt");
                self.s("Trim", f, u0 - if lo { 0.12 } else { 0.0 }, u1 + if lo { 0.0 } else { 0.12 }, 0.6, 0.52, z, z + 0.28, "");
                if ctr >= 1 && self.m.mid() { // a window that climbs with the steps
                    let mut v0 = u0 + if q != m / 2 || m % 2 == 1 { 0.3 } else { 0.08 };
                    let mut v1 = u1 - if q != m / 2 - 1 || m % 2 == 1 { 0.3 } else { 0.08 };
                    if ctr < (m - 1) / 2 { if q < m / 2 { v1 = u1 } else { v0 = u0 } }
                    self.s("Metal", f, v0 - 0.1, v1 + 0.1, -0.3, 0.36, h + 1.5, z - 0.75, "bk");
                    let (a, b) = (f.at(v0, 0.375, 0.0), f.at(v1, 0.375, 0.0));
                    self.m.glass("Glass", [a[0], a[1]], [b[0], b[1]], h + 1.62, z - 0.87, h * 1.2, 0.0, 0.0, None);
                }
            }
            for q in (2..m).step_by(2) { // the piers run up the gable to the step above them
                let u = q as f64 * px;
                self.s("Stone", f, u - PW / 2.0, u + PW / 2.0, -0.2, 0.46, h - 1.0, zt(q - 1).min(zt(q)), "bkt");
            }
        }
        let xm = (xa + xb) / 2.0;
        let za = h + 0.98;
        let zr = za + rise * half;
        let (xa, xb, y0, y1) = (xa + 0.28, xb - 0.28, ya + 0.5, yb - 0.5);
        let m = &mut *self.m;
        m.quad("Roof", [xb, y0, za], [xb, y1, za], [xm, y1, zr], [xm, y0, zr]);
        m.quad("Roof", [xa, y1, za], [xa, y0, za], [xm, y0, zr], [xm, y1, zr]);
        for t in [[xb, y1, xb, y0], [xa, y0, xa, y1]] { m.quad("Roof", [t[0], t[1], za - 0.07], [t[2], t[3], za - 0.07], [xm, t[3], zr - 0.07], [xm, t[1], zr - 0.07]) }
        let k = rnd((y1 - y0) / 1.1).max(4);
        let ln = (xm - xa).hypot(zr - za);
        for q in 0..=k {
            let y = y0 + 0.06 + (y1 - y0 - 0.12) * q as f64 / k as f64;
            for (sg, x) in [(1.0, xa), (-1.0, xb)] {
                let u = norm([sg * (xm - xa), 0.0, zr - za]);
                let up = if sg > 0.0 { [-u[2] * sg, 0.0, u[0].abs()] } else { [u[2], 0.0, u[0].abs()] };
                m.obox("Roof", [x, y, za], cross(up, u), up, u, 0.12, 0.26, ln, "bt");
            }
        }
        m.bx("Trim", xm - 0.22, y0 + 0.03, zr - 0.1, xm + 0.22, y1 - 0.03, zr + 0.3, "b");
        let t = Tray { x0: self.x(0) + 0.5, y0: self.y(1) + 0.3, x1: self.x(self.nx - self.gw) - 0.5, y1: self.y(self.j0) - 0.6, z: self.hr as f64 * FL + 0.03 };
        self.info.trays = vec![if self.beside == 0 { t } else { Tray { x0: self.x(2) + 0.5, y0: self.y(self.j0 + 1) + 0.5, x1: self.x(self.c0) - 0.6, y1: self.y(self.ny - 1) - 0.5, ..t } }];
    }

    // ---------------------------------------------------------------- street pieces
    fn lamp(&mut self, f: Fr, u: f64, e: f64, z: f64) {
        if !self.m.near() { return }
        self.s("Metal", f, u - 0.06, u + 0.06, -e, e + 0.3, z + 0.62, z + 0.74, "");
        self.s("Metal", f, u - 0.2, u + 0.2, -e - 0.02, e + 0.42, z + 0.5, z + 0.62, "");
        self.s("Glow", f, u - 0.15, u + 0.15, -e - 0.07, e + 0.37, z - 0.05, z + 0.5, "t");
        self.s("Metal", f, u - 0.2, u + 0.2, -e - 0.02, e + 0.42, z - 0.12, z - 0.05, "");
    }
    /// a pair of glazed doors at depth i inside the pier line, standing on z
    #[allow(clippy::too_many_arguments)]
    fn doors(&mut self, f: Fr, u: f64, i: f64, z: f64, w: f64, ht: f64, canopy: bool, surround: bool, rank: u8) {
        let e = -i;
        let c = f.at(u, e + 0.1, 0.0);
        self.ways.push((rank, [c[0], c[1]]));
        if self.m.l == 2 { return }
        if surround {
            for s in [-1.0, 1.0] { let c = u + s * (w / 2.0 + 0.28); self.s("Trim", f, c - 0.2, c + 0.2, i + 0.02, e + 0.42, z, z + ht + 0.5, "bk") }
            self.s("Trim", f, u - w / 2.0 - 0.55, u + w / 2.0 + 0.55, i + 0.02, e + 0.5, z + ht + 0.5, z + ht + 0.95, "k");
        }
        self.s("Metal", f, u - w / 2.0 - 0.08, u + w / 2.0 + 0.08, i + 0.02, e + 0.12, z + ht, z + ht + 0.5, "lrk");
        if !self.m.near() { self.s("Metal", f, u - w / 2.0, u + w / 2.0, i, e + 0.10, z + 0.02, z + ht, "bk") }
        else { for s in [-1.0, 1.0] {
            let (a, b) = if s < 0.0 { (u - w / 2.0, u - 0.03) } else { (u + 0.03, u + w / 2.0) };
            self.s("Metal", f, a, b, i, e + 0.10, z + 0.02, z + ht, "bk");
            let (g0, g1) = (f.at(a + 0.14, e + 0.115, 0.0), f.at(b - 0.14, e + 0.115, 0.0));
            self.m.glass("Lobby", [g0[0], g0[1]], [g1[0], g1[1]], z + 0.32, z + ht - 0.15, self.zb, 0.0, 0.0, None);
            let k = u + s * 0.22;
            self.s("Trim", f, k - 0.035, k + 0.035, i - 0.16, e + 0.23, z + 0.9, z + 1.9, "");
        } }
        if canopy {
            self.s("Metal", f, u - w / 2.0 - 0.7, u + w / 2.0 + 0.7, i, e + 1.48, z + ht + 1.0, z + ht + 1.2, "");
            self.s("Glow", f, u - w / 2.0 - 0.4, u + w / 2.0 + 0.4, i - 0.2, e + 1.28, z + ht + 0.93, z + ht + 0.99, if self.m.near() { "t" } else { "tlrfk" });
        }
    }
    /// i0 the near side, i1 the far side, both measured inwards
    #[allow(clippy::too_many_arguments)]
    fn planter(&mut self, f: Fr, u0: f64, u1: f64, i0: f64, i1: f64, z: f64, ht: f64) {
        self.s("Trim", f, u0, u1, i1, -i0, z, z + ht, "b");
        self.s("Green", f, u0 + 0.12, u1 - 0.12, i1 - 0.12, -i0 - 0.12, z + ht, z + ht + 0.35, "b");
        if self.m.l == 2 { return }
        let k = (((u1 - u0) / 0.9) as i32).max(1);
        for q in 0..k {
            let c = f.at(u0 + (u1 - u0) * (q as f64 + 0.5) / k as f64, -(i0 + i1) / 2.0, z + ht + 0.5);
            let r = 0.42f64.min((i1 - i0) * 0.5);
            self.ball("Leaf", c, r, r);
        }
    }
    /// base bay: glass behind metal, a metal spandrel at each floor
    #[allow(clippy::too_many_arguments)]
    fn base_window(&mut self, f: Fr, u0: f64, u1: f64, z0: f64, zt: f64, um: f64, sill: bool) {
        if self.m.l == 2 { return }
        if sill { self.s("Plinth", f, u0, u1, 0.45, 0.2, z0, z0 + 0.62, "lrk"); self.s("Trim", f, u0, u1, 0.45, 0.28, z0 + 0.62, z0 + 0.76, "lrk") }
        for q in 1..self.b { let z = q as f64 * FL; if z > z0 + 1.0 && z < zt - 1.0 { self.s("Metal", f, u0, u1, 0.43, -0.12, z - 0.35, z + 0.35, "lrk") } }
        self.s("Metal", f, um - 0.09, um + 0.09, 0.43, -0.18, z0, zt, "bkt");
    }

    // ---------------------------------------------------------------- the ground
    fn ground(&mut self) {
        self.m.bx("Pave", -self.w / 2.0, -self.d / 2.0, 0.0, self.w / 2.0, self.d / 2.0, ZP, "b");
        for r in self.runs(|a, b| a > 0 && b == 0) { self.base(&r) }
    }
    fn base(&mut self, r: &Run) {
        let (p, f, zb, side) = (self.pitch(r), r.f, self.zb, r.side);
        let port = self.gr == 1;
        let n = (r.b - r.a).abs();
        let l = n as f64 * p;
        let (ta, tb) = (self.turn(r.pt(r.a), 0), self.turn(r.pt(r.b), 0));
        let (oa, ob) = (ta == Turn::Out, tb == Turn::Out);
        let (ea, eb) = (if oa { 0.0 } else { INS }, if ob { 0.0 } else { INS });
        let k = n / 2;
        let zt = zb - 1.35f64.min(zb * 0.2); // underside of the beam over the ground floors
        let inner = (side == 0 && r.l != 0) || (side == 1 && r.l != self.nx); // the two walls that look into the winter garden
        let (xo, cx, dz) = if r.x { (0.62, 0.34, 0.0) } else { (0.605, 0.33, -0.012) };
        self.s("Trim", f, if oa { -xo } else { 0.35 }, l + if ob { xo } else { -0.35 }, 0.3, xo, zb - 0.42 + dz, zb + 0.12 + dz, "");
        self.s("Stone", f, if oa { -cx } else { -ea }, l + if ob { cx } else { eb }, 0.46, cx, zt, zb - 0.40, "kt");
        let (mut open0, mut open1) = (0.0, l);
        if port && side == 1 { open0 = 2.0 * p }
        if port && side == 3 { open1 = l - 2.0 * p }
        if port && side == 0 { self.portico(f, p, l, k, zt) }
        // piers of the base, columns where the portico is
        let st = r.stops();
        let mut skip = vec![];
        if self.gr == 2 && side < 2 && zt > 3.0 { // no pier in the middle of a broad shopfront
            let mut q = 0;
            for w in shares(k) { for t in 1..w { skip.push(r.a + r.sg * 2 * (q + t)) } q += w }
        }
        for m in &st {
            let t = self.turn(r.pt(*m), 0);
            if t == Turn::In || skip.contains(m) || (side % 2 == 1 && (*m == r.a || *m == r.b)) { continue } // corners are drawn by the south and north fronts
            let (i, j) = r.pt(*m);
            let (x, y) = (self.x(i), self.y(j));
            if self.m.l == 2 { self.post("Stone", x, y, ZP, zt + 0.02, 1.1, "b"); continue }
            if port && y < self.gy[0] + 0.1 {
                self.post("Plinth", x, y, ZP, 1.05, 1.3, "b");
                if self.m.near() { self.post("Trim", x, y, 1.05, 1.3, 1.18, "b") }
                self.post("Stone", x, y, self.m.pick(1.3, 1.05, 1.05), zt - self.m.pick(0.55, 0.3, 0.3), 1.06, "bt");
                if self.m.near() { self.post("Trim", x, y, zt - 0.55, zt - 0.3, 1.22, "") }
                self.post("Trim", x, y, zt - 0.3, zt, 1.32, "");
            } else {
                let hide = if *m == r.a || *m == r.b { "b" } else { ["bk", "bl", "bf", "br"][side] }; // no back behind the glass
                // between the corners they stand back a little, so that the windows show from the side
                let e = if *m == r.a || *m == r.b { 0.0 } else { BACK };
                let (x, y) = (x - f.o[0] * e, y - f.o[1] * e);
                self.post("Plinth", x, y, ZP, 0.95, 1.24, hide);
                self.post("Stone", x, y, 0.95, zt + 0.02, 1.06, hide);
            }
        }
        if side == 0 && port { return }
        let (g0, g1) = (f.at(open0 - ea * 1.35, 0.0, 0.0), f.at(open1 + eb * 1.35, 0.0, 0.0));
        self.m.glass(if !port || side == 1 { "Lobby" } else { "Glass" }, [g0[0], g0[1]], [g1[0], g1[1]], ZP, zt + 0.05, zb, 0.42, 0.0, None);
        if side % 2 == 1 && port { // the portico's open side: a stone cheek under the beam
            let east = side == 1;
            self.s("Stone", f, if east { 0.0 } else { l - 2.0 * p }, if east { 2.0 * p } else { l }, 0.95, -0.45, zt, zb - 0.4, "lrtf");
            let (u0, u1) = if east { (p * 0.62, 2.0 * p - 0.55) } else { (l - 2.0 * p + 0.55, l - p * 0.62) };
            self.planter(f, u0, u1, -0.35, 0.45, ZP, 0.9);
        }
        if self.gr == 2 && side < 2 && zt > 3.0 { self.shops(r, p, k, zt); return }
        // plain bays, with a door in the middle of the south and east fronts
        for (q, w) in st.windows(2).enumerate() {
            let (m0, m1) = (w[0], w[1]);
            let (s0, s1) = ((m0 - r.a).abs() as f64 * p, (m1 - r.a).abs() as f64 * p);
            let u0 = s0 + if m0 != r.a || oa { 0.53 } else { -INS };
            let u1 = s1 - if m1 != r.b || ob { 0.53 } else { -INS };
            let uc = (s0 + s1) / 2.0;
            if u0 < open0 - 0.1 || u1 > open1 + 0.1 { continue }
            if side == 2 && q == 1 { // the loading bay
                self.s("Metal", f, u0, u1, 0.43, -0.1, ZP, 3.5, "lrk");
                if zt > 5.0 { self.s("Stone", f, u0, u1, 0.46, 0.2, 3.5, 4.1, "lrk") }
                for z in [0.8, 1.5, 2.2, 2.9] { self.s("Trim", f, u0 + 0.1, u1 - 0.1, 0.1, -0.06, z, z + 0.08, "lrk") }
                if zt > 5.0 { self.base_window(f, u0, u1, 4.1, zt, uc, false) }
            } else if side < 2 && !inner && q as i32 == k / 2 {
                self.doors(f, uc, 0.42, ZP, 2.2f64.min(2.0 * p - 1.2), 2.7, true, false, side as u8 * 2);
                self.base_window(f, u0, u1, ZP + 3.1, zt, uc, false);
                self.lamp(f, s0, 0.53 - BACK, 2.9);
                self.lamp(f, s1, 0.53 - BACK, 2.9);
            } else { self.base_window(f, u0, u1, ZP, zt, uc, true) }
        }
    }
    fn portico(&mut self, f: Fr, p: f64, l: f64, k: i32, zt: f64) {
        let (zf, py) = (0.48, self.py);
        for q in 0..3 { let q = q as f64; self.s("Pave", f, 0.0, l, 2.0 * py + 0.2, -0.05 - 0.34 * q, ZP, ZP + 0.12 * (q + 1.0), "bk") }
        self.s("Trim", f, 0.3, l - 0.3, 2.0 * py - 0.3, -0.42, zt - 0.02, zt + 0.1, "tlrfk");
        self.s("Stone", f, -0.3, l + 0.3, 0.95, -0.45, zt, self.zb - 0.4, "lrtf"); // back of the front beam
        let q0 = Fr { p: [f.p[0], f.p[1] + 2.0 * py], ..f };
        self.m.glass("Lobby", q0.p, [self.gx[self.nx as usize], q0.p[1]], zf, zt + 0.1, self.zb, 0.0, 0.0, None);
        let mid: Vec<i32> = if k % 2 == 1 { vec![k / 2] } else { vec![k / 2 - 1, k / 2] };
        let last = mid[mid.len() - 1];
        let mut dk = mid.clone();
        if k >= 6 { dk.push((mid[0] - 2).max(1)); dk.push((last + 2).min(k - 2)) }
        for m in 0..k {
            let (u0, uc) = ((2 * m) as f64 * p, (2 * m + 1) as f64 * p);
            let door = dk.contains(&m);
            for u in if door { vec![u0, uc - p * 0.5, uc + p * 0.5] } else { vec![u0, uc] } { self.s("Metal", q0, u - 0.1, u + 0.1, 0.05, 0.14, zf, zt + 0.1, "bkt") }
            if door { self.doors(q0, uc, 0.0, zf, if p > 1.5 { 2.3 } else { 1.9 }, 2.7, mid.contains(&m), true, if m == mid[0] { 0 } else { 1 }) }
            else {
                self.s("Plinth", q0, u0, u0 + 2.0 * p, 0.05, 0.18, zf, zf + 0.5, "lrk");
                self.planter(q0, u0 + 0.55, u0 + 2.0 * p - 0.55, -1.05, -0.25, zf, 0.55);
            }
            if door && self.m.near() {
                let c = f.at(uc, -1.5, 0.0);
                self.post("Metal", c[0], c[1], zt - 1.5, zt, 0.05, "bt");
                self.post("Glow", c[0], c[1], zt - 2.4, zt - 1.6, 0.42, "t");
                self.post("Metal", c[0], c[1], zt - 1.6, zt - 1.45, 0.56, "");
                self.post("Metal", c[0], c[1], zt - 2.5, zt - 2.4, 0.56, "");
            }
        }
        if zt > 6.0 { self.s("Metal", q0, 0.0, l, 0.05, 0.12, zf + 3.9, zf + 4.2, "lrk") }
        if zt > 9.0 { let z = 2.0 * FL + 0.6; self.s("Metal", q0, 0.0, l, 0.05, 0.12, z, z + 0.3, "lrk") }
        self.s("Stone", q0, 0.0, l, 0.05, 0.2, zt - 0.5, zt + 0.1, "lrkt");
    }
    fn shops(&mut self, r: &Run, p: f64, k: i32, zt: f64) {
        let f = r.f;
        let zs = if zt > 6.5 { 4.75f64.min(zt) } else { zt };
        let ln = shares(k);
        let mut u = 0.0;
        for (c, w) in ln.iter().enumerate() {
            let wide = 2.0 * p * *w as f64;
            let (u0, u1) = (u + 0.53, u + wide - 0.53);
            if zs < zt {
                self.s("Stone", f, u0, u1, 0.46, 0.34, zs, zs + 0.75, "lrk");
                self.s("Trim", f, u0, u1, 0.46, 0.42, zs + 0.75, zs + 0.9, "lrk");
                for q in 1..*w { let q = u + 2.0 * p * q as f64; self.s("Stone", f, q - 0.45, q + 0.45, 0.46, 0.31, zs + 0.9, zt + 0.02, "bkt") }
                for q in 0..*w { let q = u + 2.0 * p * q as f64 + p; self.s("Metal", f, q - 0.09, q + 0.09, 0.43, -0.18, zs + 0.9, zt, "bkt") }
                let z = round_even((zs + 0.9) / FL + 0.75) * FL;
                if zs + 2.0 < z && z < zt - 1.0 { self.s("Metal", f, u0, u1, 0.43, -0.12, z - 0.3, z + 0.3, "lrk") }
            }
            let lobby = c == if ln.len() % 2 == 1 && ln[ln.len() / 2] == 1 { ln.len() / 2 } else { 0 };
            if lobby && r.side == 0 { self.portal(f, u, u + wide, zs); u += wide; continue }
            let (mid, zg) = ((u0 + u1) / 2.0, (zs - 0.95).min(3.6));
            let z1 = if zs - zg < 1.7 { zs } else { zg + 1.1 }; // a tall front keeps a normal sign and gets glass over it
            self.s("Sign", f, u0 + 0.1, u1 - 0.1, 0.3, 0.12, zg + 0.12, z1 - 0.12, self.m.pick("", "k", "kbtlr"));
            let at = f.at(mid, 0.12, (zg + z1) / 2.0);
            self.info.boards.push(Board { x: at[0], y: at[1], z: at[2], face: f.o[1].atan2(f.o[0]), w: u1 - u0 - 0.2, h: z1 - zg - 0.24 });
            if self.m.mid() { self.s("Metal", f, u0, u1, 0.43, -0.02, zg - 0.08, z1, "lrk") }
            if z1 < zs {
                for q in 1..2 * w { let v = u0 + (u1 - u0) * q as f64 / (2 * w) as f64; self.s("Metal", f, v - 0.08, v + 0.08, 0.43, -0.15, z1, zs, "bkt") }
                self.s("Metal", f, u0, u1, 0.43, -0.12, zs - 0.22, zs + 0.02, "lrkt");
            }
            self.awning(f, u0 + 0.05, u1 - 0.05, zg);
            let dw = if p > 1.45 { 2.0 } else { 1.7 };
            self.doors(f, mid, 0.42, ZP, dw, 2.55, false, false, 2 + r.side as u8);
            if self.m.mid() { for (s0, s1) in [(u0, mid - dw / 2.0 - 0.1), (mid + dw / 2.0 + 0.1, u1)] {
                if s1 - s0 <= 0.25 { continue }
                self.s("Plinth", f, s0, s1, 0.42, 0.02, ZP, 0.6, "k");
                self.s("Metal", f, s0 - 0.02, s1 + 0.02, 0.42, 0.05, 0.6, 0.72, "");
                let n = rnd((s1 - s0) / 1.3).max(1);
                for q in 1..n { let v = s0 + (s1 - s0) * q as f64 / n as f64; self.s("Metal", f, v - 0.05, v + 0.05, 0.42, -0.25, 0.72, zg, "bkt") }
            } }
            u += wide;
            if c + 1 < ln.len() { self.lamp(f, u, 0.53 - BACK, 2.9) }
        }
    }
    /// The way in to the floors above, between the shops: a pale stone frame as tall as the shopfronts, doors under a canopy.
    fn portal(&mut self, f: Fr, u0: f64, u1: f64, zs: f64) {
        let (a, b, um) = (u0 + 0.53, u1 - 0.53, (u0 + u1) / 2.0);
        for (x, y) in [(a, a + 0.32), (b - 0.32, b)] { self.s("Trim", f, x, y, 0.44, 0.5, ZP, zs - 0.3, "bkt") }
        self.s("Trim", f, a, b, 0.44, 0.5, zs - 0.75, zs + 0.02, "k");
        let w = (b - a - 0.9).min(2.0);
        self.doors(f, um, 0.42, ZP, w, 2.5, true, false, 0);
        self.s("Metal", f, um - 0.06, um + 0.06, 0.43, -0.2, 3.2, zs - 0.75, "bkt");
        for u in [u0, u1] { self.lamp(f, u, if u < 0.1 { 0.53 } else { 0.53 - BACK }, 2.9) }
    }
    /// a sloping cloth with a valance and closed ends
    fn awning(&mut self, f: Fr, u0: f64, u1: f64, zg: f64) {
        let (e0, e1, za, zb) = (0.14, 1.02, zg + 0.1, zg - 0.62);
        let q = |u: f64, e: f64, z: f64| f.at(u, e, z);
        let m = &mut *self.m;
        m.quad("Awning", q(u0, e1, zb), q(u1, e1, zb), q(u1, e0, za), q(u0, e0, za));
        if !m.near() { self.s("Awning", f, u0, u1, -e1 + 0.05, e1, zb - 0.28, zb, "tbk"); return }
        m.quad("Awning", q(u1, e1, zb - 0.03), q(u0, e1, zb - 0.03), q(u0, e0, za - 0.06), q(u1, e0, za - 0.06));
        let zv = zb - 0.28;
        for (u, v) in [(u1, u1 - 0.02), (u0 + 0.02, u0)] {
            m.quad("Awning", q(u, e1, zv), q(u, e0, zv), q(u, e0, za), q(u, e1, zb));
            m.quad("Awning", q(v, e1, zb), q(v, e0, za), q(v, e0, zv), q(v, e1, zv));
        }
        self.s("Awning", f, u0, u1, -e1 + 0.05, e1, zv, zb, "t");
    }

    // ---------------------------------------------------------------- the winter garden: three glass houses that climb toward the building like the steps
    fn garden(&mut self) {
        let (gd, py) = (self.gd, self.py);
        let (x0, x1, ya0, yb1) = (self.x(self.nx - self.gw), self.x(self.nx), self.y(0), self.y(gd));
        let (xm, nt) = ((x0 + x1) / 2.0, gd / 2);
        let ztop = self.zb - 1.35f64.min(self.zb * 0.2) - 0.1;
        let hw = (x1 - x0) / 2.0;
        let rs = (hw * 0.8).min(ztop * 0.32);
        let e1 = ztop - rs;
        let e0 = (e1 * 0.55).max(2.9);
        let eave = |q: i32| e0 + (e1 - e0) * q as f64 / (nt - 1).max(1) as f64;
        let gy: Vec<f64> = (0..=gd).map(|j| self.y(j)).collect();
        for q in 0..nt {
            let (ya, yb, ze) = (gy[2 * q as usize], gy[2 * q as usize + 2], eave(q));
            let zr = ze + rs;
            let l = hw.hypot(rs);
            for (s, x) in [(-1.0, x0), (1.0, x1)] { // two slopes of glass with metal ribs
                let (a, b, r0, r1) = ([x, ya, ze], [x, yb, ze], [xm, ya, zr], [xm, yb, zr]);
                let g = if s > 0.0 { [a, b, r1, r0] } else { [b, a, r0, r1] };
                let y = yb - ya;
                self.m.quad_uv("Glass", g[0], g[1], g[2], g[3], [[0.0, 0.0], [y, 0.0], [y, l], [0.0, l]], [y, l * 3.0]);
                let u = g.map(|t| [t[0], t[1], t[2] - 0.06]);
                self.m.quad("Trim", u[3], u[2], u[1], u[0]);
                let (u, up) = (norm([xm - x, 0.0, rs]), norm([s * rs, 0.0, hw]));
                if self.m.l == 2 { // the ribs gathered into two flat bands, as light from afar as all of them
                    for c in [ya + y * 0.25, ya + y * 0.75] {
                        let (a, b) = if s > 0.0 { (c - 0.4, c + 0.4) } else { (c + 0.4, c - 0.4) };
                        self.m.quad("Frame", [x, a, ze + 0.15], [x, b, ze + 0.15], [xm, b, zr + 0.15], [xm, a, zr + 0.15]);
                    }
                }
                for w in 0..=3 {
                    let yy = ya + 0.15 + (y - 0.3) * w as f64 / 3.0;
                    self.m.obox("Frame", [x, yy, ze], cross(up, u), up, u, if w > 0 && w < 3 { 0.10 } else { 0.22 }, 0.24, l, "");
                }
                self.m.bx("Frame", x - 0.14, ya, ze - 0.28, x + 0.14, yb, ze + 0.04, "");
            }
            self.m.bx("Frame", xm - 0.16, ya - 0.12, zr - 0.1, xm + 0.16, yb, zr + 0.24, "");
            if q > 0 { // the glass gable that shows above the lower house
                let (zl, y) = (eave(q - 1), ya - 0.02);
                for g in [[[x0, y, zl], [xm, y, zl + rs], [xm, y, zr], [x0, y, ze]], [[xm, y, zl + rs], [x1, y, zl], [x1, y, ze], [xm, y, zr]]] {
                    self.m.poly_uv("Glass", &g, &g.map(|t| [t[0], t[2]]), [9.0, 30.0]);
                }
            }
        }
        // south front and east side: metal posts on a granite kerb, granite piers at the two corners
        let y0 = ya0;
        self.post("Plinth", x1, y0, ZP, 0.95, 1.2, "b");
        self.post("Stone", x1, y0, 0.95, e0 + 0.35, 1.0, "bt");
        self.post("Trim", x1, y0, e0 + 0.35, e0 + 0.65, 1.16, "");
        for q in 1..nt {
            let (y, ze) = (gy[2 * q as usize], eave(q));
            self.post("Plinth", x1, y, ZP, 0.95, 0.8, "b");
            self.post("Stone", x1, y, 0.95, ze + 0.3, 0.6, "bt");
            self.post("Trim", x1, y, ze + 0.3, ze + 0.52, 0.74, "");
        }
        for q in 0..nt {
            let (ya, ym, yb, ze) = (gy[2 * q as usize], gy[2 * q as usize + 1], gy[2 * q as usize + 2], eave(q));
            self.m.bx("Frame", x1 - 0.09, ym - 0.09, ZP, x1 + 0.09, ym + 0.09, ze - 0.2, "b");
            self.m.bx("Plinth", x1 - 0.2, ya + 0.3, ZP, x1 + 0.2, yb - 0.3, 0.62, "b");
            self.m.bx("Frame", x1 - 0.08, ya, 2.6, x1 + 0.08, yb, 2.78, "");
        }
        self.m.bx("Plinth", x0 + 0.45, y0 - 0.2, ZP, xm - 1.3, y0 + 0.2, 0.62, "b");
        self.m.bx("Plinth", xm + 1.3, y0 - 0.2, ZP, x1 - 0.5, y0 + 0.2, 0.62, "b");
        self.m.bx("Frame", x0 + 0.4, y0 - 0.1, e0 - 0.3, x1, y0 + 0.1, e0, "");
        self.m.bx("Frame", x0 + 0.4, y0 - 0.09, 2.6, x1, y0 + 0.09, 2.8, "");
        for t in [-0.66f64, -0.33, 0.0, 0.33, 0.66] {
            let x = xm + hw * t;
            self.m.bx("Frame", x - 0.08, y0 - 0.08, if t.abs() > 0.2 { ZP } else { 2.6 }, x + 0.08, y0 + 0.08, e0 + rs * (1.0 - t.abs()) - 0.05, "");
        }
        for x in [xm - 1.25, xm + 1.25] { self.m.bx("Trim", x - 0.14, y0 - 0.25, ZP, x + 0.14, y0 + 0.25, 2.95, "b") }
        self.m.bx("Trim", xm - 1.55, y0 - 0.3, 2.95, xm + 1.55, y0 + 0.3, 3.3, "");
        self.m.bx("Frame", x0 + 0.42, y0 - 0.1, e0, x0 + 0.6, y0 + 0.1, e0 + 0.1, "b");
        self.ways.push((1, [xm, y0]));
        // planting and seats
        for (x, y0, y1) in [(x1 - 1.0, y0 + 1.0, yb1 - 1.0), (x0 + 1.35, y0 + 1.6, yb1 - 1.4)] {
            if y1 - y0 < 0.9 { continue }
            self.m.bx("Trim", x - 0.5, y0, ZP, x + 0.5, y1, 0.62, "b");
            self.m.bx("Green", x - 0.4, y0 + 0.1, 0.62, x + 0.4, y1 - 0.1, 0.9, "b");
            let k = rnd((y1 - y0) / 2.6).max(if gd > 2 { 2 } else { 1 });
            for q in 0..k {
                let y = y0 + (y1 - y0) * (q as f64 + 0.5) / k as f64;
                let ze = eave((nt - 1).min(((y - ya0) / (2.0 * py)) as i32));
                self.tree(x, y, 0.6, ze - 1.6, 1.0);
                self.ball("Leaf", [x + 0.1, y + 1.0, 1.05], 0.4, 0.4);
            }
        }
        if gd < 4 || !self.m.near() { return }
        let cy = (ya0 + yb1) / 2.0;
        self.m.bx("Bark", xm - 0.3, cy - 1.4, 0.5, xm + 0.3, cy + 1.4, 0.62, "");
        self.m.bx("Frame", xm - 0.2, cy - 1.2, ZP, xm + 0.2, cy - 1.0, 0.5, "b");
        self.m.bx("Frame", xm - 0.2, cy + 1.0, ZP, xm + 0.2, cy + 1.2, 0.5, "b");
    }
}

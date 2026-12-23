//! COPPER BLOCK, after the skin of the American Copper Buildings (New York, 2017): a solid metal block in a city of glass. The broad
//! sides wear a skin of copper sheets whose windows, two and two, move a quarter bay aside from course to course and so
//! drift up the wall in long diagonals; the narrow ends are glass with pale floor edges, as if the block had been sliced
//! from a longer one. SHAPE is what the slice shows: 1 a straight block with its windows in upright rows, 2 a top that folds
//! in on both sides like a steep mansard, 3 one great sloping roof. STREET 1 lobby under the lifted metal, 2 shops, 3 passage.
//! GRAIN: a course is one floor under 24 floors and two above (three on the very largest walls), so the weave stays readable.
//! LONG FRONTS: upright blades part the metal in three or five, strips of metal part the glass.
//! TWO COATS: `Wall` below the roof lines; `Top` for parapets, ledges, sloping roofs and a folded top, which one finish has
//! in the same metal and the others in green copper or slate.
//! ONE GRID: a wall is cut into modules of some 1.5 m (a window leaf, or a sheet of metal as wide) and courses of one to
//! three floors; every window, slope and opening starts and ends on a module line.
//! HOW THE TOP FOLDS: it is drawn upright and then moved by a distance that grows evenly with the height and toward the middle
//! (`fold_in`): level things stay level, flat faces flat, as long as none runs through the fold.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
const REC: f64 = 0.5; // glass behind the metal
const PAR: f64 = 1.15; // parapet
const EDGE: f64 = 0.85; // the metal skin as the glass ends show it
const PZ: f64 = 0.15; // paving

type R4 = [f64; 4];
fn ro(x: f64) -> i64 { round_even(x) as i64 }
fn inset(r: R4, k: f64) -> R4 { [r[0] + k, r[1] + k, r[2] - k, r[3] - k] }
fn ord(r: R4) -> R4 { [r[0].min(r[2]), r[1].min(r[3]), r[0].max(r[2]), r[1].max(r[3])] }
fn wide(r: R4) -> f64 { r[2] - r[0] }
fn deep(r: R4) -> f64 { r[3] - r[1] }
/// the four walls of a rectangle: south, east, north, west
fn sides(r: R4) -> [Edge; 4] {
    let w = |a: V2, d: V2, l: f64| Edge { a, d, o: [d[1], -d[0]], l };
    [w([r[0], r[1]], [1.0, 0.0], wide(r)), w([r[2], r[1]], [0.0, 1.0], deep(r)), w([r[2], r[3]], [-1.0, 0.0], wide(r)), w([r[0], r[3]], [0.0, -1.0], deep(r))]
}
/// the same wall seen from behind
fn flip(s: &Edge) -> Edge { Edge { a: [s.a[0] + s.d[0] * s.l, s.a[1] + s.d[1] * s.l], d: [-s.d[0], -s.d[1]], o: [-s.o[0], -s.o[1]], l: s.l } }
/// a point of wall s: u along it, o in front of it, z up
fn on(s: &Edge, u: f64, o: f64, z: f64) -> V3 { [s.a[0] + s.d[0] * u + s.o[0] * o, s.a[1] + s.d[1] * u + s.o[1] * o, z] }
/// the rectangle between two points of a wall
fn patch(s: &Edge, u0: f64, u1: f64, o0: f64, o1: f64) -> R4 { let (a, b) = (on(s, u0, o0, 0.0), on(s, u1, o1, 0.0)); ord([a[0], a[1], b[0], b[1]]) }
/// what of a face lies above the line a to b (at u0 and u1), or below it
fn clip(p: &[V2], u: V2, z: V2, above: bool) -> Vec<V2> {
    let f = |q: &V2| { let h = z[0] + (z[1] - z[0]) * (q[0] - u[0]) / (u[1] - u[0]); if above { q[1] - h } else { h - q[1] } };
    let mut out = vec![];
    for i in 0..p.len() {
        let (a, b) = (p[i], p[(i + 1) % p.len()]);
        let (fa, fb) = (f(&a), f(&b));
        if fa >= -1e-9 { out.push(a) }
        if (fa > 1e-9 && fb < -1e-9) || (fa < -1e-9 && fb > 1e-9) { out.push(lerp2(a, b, fa / (fa - fb))) }
    }
    out.dedup_by(|a, b| (a[0] - b[0]).abs() + (a[1] - b[1]).abs() < 1e-6);
    out
}

/// Chance by place: every window and sheet throws its own dice, so all levels of detail agree whatever they leave out.
struct Dice(u64);
impl Dice {
    fn at(x: f64, y: f64, z: f64) -> Dice { let q = |v: f64| (v * 100.0).round() as i64 as u64; Dice(q(x).wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ q(y).wrapping_mul(0xc2b2_ae3d_27d4_eb4f) ^ q(z).wrapping_mul(0x1656_67b1_9e37_79f9)) }
    fn random(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let v = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((v ^ (v >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
}

/// One wall of a body: its module lines, and at each of them where the wall starts and ends.
#[derive(Clone)]
struct Side { e: Edge, us: Vec<f64>, lo: Vec<f64>, hi: Vec<f64> }
impl Side {
    fn flat(&self) -> bool { self.lo.iter().all(|z| (z - self.lo[0]).abs() < 1e-6) }
    fn line(v: &[f64], us: &[f64], u: f64) -> f64 {
        let i = us.windows(2).position(|w| u <= w[1]).unwrap_or(us.len() - 2);
        v[i] + (v[i + 1] - v[i]) * ((u - us[i]) / (us[i + 1] - us[i])).clamp(0.0, 1.0)
    }
    fn lo_at(&self, u: f64) -> f64 { Side::line(&self.lo, &self.us, u) }
}
/// One upright piece of the building: its plan, from where to where, which sides are metal (0 south and north, 1 east
/// and west), which way its windows drift.
#[derive(Clone)]
struct Body { r: R4, z0: f64, z1: f64, cu: usize, drift: i64, rec: f64, sides: Vec<Side> }

struct B<'a> {
    m: &'a mut Mesh, n: i64, shape: u8, ground: u8, h: f64,
    fh: i64, hb: f64, hc: f64, // floors and height of the open foot; how high the metal lifts
    q: f64, cf: f64, // a module's width, a course's number of floors
    lot: R4, seed: f64, area: f64, info: Info,
    top: bool, // drawing in the coat of the tops
}

impl B<'_> {
    // ------------------------------------------------------------------------------------------------------ tools
    #[allow(clippy::too_many_arguments)]
    fn bar(&mut self, s: &Edge, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        if u1 - u0 < 0.02 || z1 - z0 < 0.02 { return }
        self.m.obox(mat, on(s, (u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [s.d[0], s.d[1], 0.0], [-s.o[0], -s.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    #[allow(clippy::too_many_arguments)]
    fn sq(&mut self, s: &Edge, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) { if u1 - u0 > 0.01 && z1 - z0 > 0.01 { self.up(s, mat, &[[u0, z0], [u1, z0], [u1, z1], [u0, z1]], o) } }
    /// a flat face on wall s, corners (along, up)
    fn up(&mut self, s: &Edge, mat: &str, p: &[V2], o: f64) {
        if p.len() < 3 { return }
        let top = p.iter().fold(0.0f64, |a, q| a.max(q[1]));
        let v: Vec<V3> = p.iter().map(|q| on(s, q[0], o, q[1])).collect();
        self.m.poly_uv(mat, &v, p, if mat == "Glass" { [s.l, top] } else { [0.0; 2] })
    }
    fn flat(&mut self, mat: &str, r: R4, z: f64) { let q = rect(r[0], r[1], r[2], r[3]); let p: Vec<V3> = q.iter().map(|p| at(*p, z)).collect(); self.m.poly_uv(mat, &p, &q, [0.0; 2]) }
    fn under(&mut self, mat: &str, r: R4, z: f64) { let mut q = rect(r[0], r[1], r[2], r[3]); q.reverse(); let p: Vec<V3> = q.iter().map(|p| at(*p, z)).collect(); self.m.poly_uv(mat, &p, &q, [0.0; 2]) }
    /// draw everything drawn since `from` in toward the line c of x (0) or y (1): evenly, by the part k of its distance for each metre above z
    fn fold_in(&mut self, from: usize, ax: usize, c: f64, k: f64, z: f64) { for p in &mut self.m.pts[from..] { p[ax] += (c - p[ax]) * k * (p[2] - z).max(0.0) } }

    /// the metal of the walls or of the tops: plain, darker, lighter, the lining of an opening, a joint
    fn coat(&self, i: usize) -> &'static str { [["Wall", "WallB", "WallC", "Reveal", "Joint"], ["Top", "TopB", "TopC", "TopB", "TopB"]][self.top as usize][i] }

    // --------------------------------------------------------------------------------------------------- planting
    #[allow(clippy::too_many_arguments)]
    fn blob(&mut self, dice: &mut Dice, mat: &str, x: f64, y: f64, z: f64, r: f64, h: f64, n: usize, pr: &[V2]) {
        let mut rings: Vec<Vec<V3>> = vec![];
        for (k, q) in pr.iter().enumerate() {
            rings.push((0..n).map(|i| {
                let t = 2.0 * PI * i as f64 / n as f64 + k as f64 * 0.45;
                [x + t.cos() * r * q[0] * (0.84 + 0.3 * dice.random()), y + t.sin() * r * q[0] * (0.84 + 0.3 * dice.random()), z + q[1] * h]
            }).collect());
        }
        for w in rings.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, w[0][i], w[0][j], w[1][j], w[1][i]) } }
        self.m.poly(mat, &rings[rings.len() - 1]);
    }
    /// a trough with a row of low shrubs
    fn bed(&mut self, r: R4, z: f64, h: f64, tall: f64) {
        let r = ord(r);
        let (lx, ly) = (wide(r), deep(r));
        if lx.min(ly) < 0.35 { return }
        let along = |t: f64, off: f64| if lx >= ly { [r[0] + lx * t, r[1] + ly * (0.5 + off)] } else { [r[0] + lx * (0.5 + off), r[1] + ly * t] };
        let l = lx.max(ly);
        if self.m.l == 2 { if lx.min(ly) > 0.7 { self.m.bx("Hedge~", r[0], r[1], z, r[2], r[3], z + h + tall * 0.7, "b") } }
        else {
            self.m.bx("Trough", r[0], r[1], z, r[2], r[3], z + h, "b");
            let i = inset(r, 0.1);
            if !self.m.near() { self.m.bx("Hedge~", i[0], i[1], z + h, i[2], i[3], z + h + tall * 0.7, "b") } else {
                self.flat("Soil", i, z + h + 0.03);
                let s = lx.min(ly).min(1.7);
                let rows = ro(lx.min(ly) / 1.5).max(1);
                let k = ro(l / (s * 0.72)).max(1);
                for q in 0..rows { for j in 0..k {
                    let p = along((j as f64 + 0.5) / k as f64, (q as f64 + 0.5) / rows as f64 - 0.5);
                    let mut d = Dice::at(p[0], p[1], z);
                    let mat = if d.random() < 0.6 { "Green" } else { "Leaf" };
                    let (a, b) = (s * (0.42 + 0.1 * d.random()), tall * (0.65 + 0.55 * d.random()));
                    if z > 45.0 { self.blob(&mut d, mat, p[0], p[1], z + h, a, b, 5, &[[0.95, 0.0], [0.62, 0.9]]) } else { self.blob(&mut d, mat, p[0], p[1], z + h, a, b, 6, &[[0.9, 0.0], [1.0, 0.5], [0.45, 0.97]]) }
                } }
            }
        }
    }
    fn bench(&mut self, x: f64, y: f64, z: f64, l: f64, along_x: bool) {
        if !self.m.near() || l < 1.0 { return }
        let (a, b) = if along_x { (l / 2.0, 0.26) } else { (0.26, l / 2.0) };
        self.m.bx("Wood", x - a, y - b, z + 0.38, x + a, y + b, z + 0.5, "");
        for t in [-0.7, 0.7] {
            let (cx, cy) = if along_x { (x + a * t, y) } else { (x, y + b * t) };
            self.m.bx("Dark", cx - 0.16, cy - 0.16, z, cx + 0.16, cy + 0.16, z + 0.38, "bt");
        }
    }
    fn lamp(&mut self, x: f64, y: f64, z: f64) {
        if !self.m.near() { return }
        self.m.bx("Dark", x - 0.07, y - 0.07, z, x + 0.07, y + 0.07, z + 3.3, "b");
        self.m.bx("Lamp", x - 0.17, y - 0.17, z + 3.3, x + 0.17, y + 0.17, z + 3.75, "b");
        self.m.bx("Dark", x - 0.21, y - 0.21, z + 3.75, x + 0.21, y + 0.21, z + 3.83, "");
    }

    // ------------------------------------------------------------------------------------------------------ walls
    /// module lines of a wall l long: a metal edge at both ends, equal modules between
    fn lines(&self, l: f64, metal: bool) -> Vec<f64> {
        let (e, q) = if metal { (0.95 + 0.25 * ((l - 12.0) / 30.0).clamp(0.0, 1.0), self.q) } else { (EDGE, self.q * 1.25) };
        let k = ro((l - 2.0 * e) / q).max(3);
        let q = (l - 2.0 * e) / k as f64;
        std::iter::once(0.0).chain((0..=k).map(|i| e + q * i as f64)).chain([l]).collect()
    }
    /// how high above the foot the metal hangs at u on side k: it lifts at the south east corner (street 1), or parts
    /// in the middle over the passage (street 3)
    fn lift(&self, b: &Body, k: usize, u: f64, l: f64) -> f64 {
        let t = match self.ground {
            1 => { let a = cl(l * 0.4, 4.0, 8.5); match k { 0 => (u - (l - a)) / (a * 0.72), 1 => ((a - u) / (a * 0.72)).max(0.0), _ => 0.0 } }
            3 if k % 2 == b.cu => { let p = self.way(l) / 2.0; 1.0 - ((u - l / 2.0).abs() - p * 0.8) / (p * 1.1) }
            _ => 0.0,
        };
        self.hb + (self.hc - self.hb) * t.clamp(0.0, 1.0)
    }
    /// the width of the passage in a wall l long
    fn way(&self, l: f64) -> f64 { cl(l * 0.34, 4.4, 11.0) }
    #[allow(clippy::too_many_arguments)]
    fn body(&self, r: R4, z0: f64, z1: f64, cu: usize, drift: i64, foot: bool, rec: f64, top: impl Fn(usize, V2) -> f64) -> Body {
        let mut b = Body { r, z0, z1, cu, drift, rec, sides: vec![] };
        for (k, e) in sides(r).into_iter().enumerate() {
            let us = self.lines(e.l, k % 2 == cu);
            let lo = us.iter().map(|u| if foot { self.lift(&b, k, *u, e.l) } else { z0 }).collect();
            let hi = us.iter().map(|u| { let p = on(&e, *u, 0.0, 0.0); top(k, [p[0], p[1]]) }).collect();
            b.sides.push(Side { e, us, lo, hi });
        }
        b
    }
    /// metal on wall w over cells i to j, from z0 to z1, cut by the lines the wall starts and ends on
    #[allow(clippy::too_many_arguments)]
    fn metal(&mut self, w: &Side, mat: &str, i: usize, j: usize, o: f64, z0: f64, z1: f64) {
        if i >= j || z1 - z0 < 0.01 { return }
        let whole = |c: usize| w.lo[c].max(w.lo[c + 1]) <= z0 + 1e-6 && w.hi[c].min(w.hi[c + 1]) >= z1 - 1e-6;
        let mut c = i;
        while c < j {
            if whole(c) {
                let mut e = c + 1;
                while e < j && whole(e) { e += 1 }
                self.sq(&w.e, mat, w.us[c], w.us[e], o, z0, z1);
                c = e;
                continue;
            }
            let (u, v) = (w.us[c], w.us[c + 1]);
            let p = clip(&[[u, z0], [v, z0], [v, z1], [u, z1]], [u, v], [w.lo[c], w.lo[c + 1]], true);
            let p = clip(&p, [u, v], [w.hi[c], w.hi[c + 1]], false);
            self.up(&w.e, mat, &p, o);
            c += 1;
        }
    }
    /// the courses of windows between two heights: from, to, floors
    fn courses(&self, z0: f64, z1: f64) -> Vec<(f64, f64, i64)> {
        let n = ro((z1 - z0) / FL);
        let k = (n / self.cf as i64).max((n > 0) as i64);
        let mut f = 0;
        (0..k).map(|i| { let q = n / k + (i < n % k) as i64; let a = z0 + f as f64 * FL; f += q; (a, a + q as f64 * FL, q) }).collect()
    }
    /// The module lines of a very long metal wall that carry an upright blade.
    fn blades(&self, w: &Side) -> Vec<usize> {
        let t: &[f64] = if w.e.l < 62.0 { &[] } else if w.e.l < 112.0 { &[0.28] } else { &[0.17, 0.38] };
        let n = w.us.len() - 1;
        t.iter().map(|t| ro(t * n as f64) as usize).flat_map(|i| [i, n - i]).collect()
    }
    /// The copper skin: sheets with windows two and two, each course a module further than the one below.
    fn skin(&mut self, b: &Body, k: usize) {
        let w = b.sides[k].clone();
        let (s, n, l) = (w.e, w.us.len() - 1, self.m.l);
        let top = w.hi.iter().fold(0.0f64, |a, z| a.max(*z));
        let z1 = b.z1.min(top);
        let cs = self.courses(b.z0, z1);
        let blades = self.blades(&w);
        // on a tall shaft the drift turns half way up
        let turn = if self.n >= 40 && b.z0 == self.hb && self.shape > 1 { cs.len() as i64 / 2 } else { i64::MAX };
        let (sill, head) = if b.rec < REC { (0.5, 0.4) } else { (0.6, 0.42) };
        let phase = (self.seed * 4.0) as i64 + k as i64 * 3;
        let set = if self.cf > 2.5 && n > 19 { 3 } else { 2 }; // a very broad, tall wall has them three and three
        let drift = if k % 2 == 0 { b.drift } else { -b.drift }; // so that both walls a player sees climb the same way
        if l == 2 { self.metal(&w, self.coat(0), 0, n, 0.0, b.z0, z1) }
        let mut below = b.z0;
        for (c, &(a, e, q)) in cs.iter().enumerate() {
            let (za, zb) = (a + sill, e - head);
            if l < 2 { self.metal(&w, self.coat(0), 0, n, 0.0, below, za) }
            below = zb;
            let step = if (c as i64) < turn { c as i64 } else { 2 * turn - c as i64 };
            let open = |j: usize| j > 0 && j + 1 < n && (j as i64 - 1 + drift * step + phase).rem_euclid(2 * set) < set
                && w.lo[j].max(w.lo[j + 1]) + 0.5 <= za && !blades.contains(&j) && !blades.contains(&(j + 1));
            if l == 0 { // the joints between the sheets
                let z0 = if c == 0 { b.z0 } else { a - head };
                for j in 1..n {
                    let free = w.lo[j - 1].max(w.lo[j]).max(w.lo[j + 1]) < z0 - 0.01;
                    let top = if open(j - 1) || open(j) { za } else { zb };
                    if free || (c == 0 && w.flat()) { let u = w.us[j]; self.fine_line(&s, u - 0.025, u + 0.025, z0, top) }
                }
                if c > 0 && w.lo.iter().all(|z| *z < a - 0.01) { self.fine_line(&s, 0.0, s.l, a - 0.025, a + 0.025) }
            }
            let mut j = 0;
            while j < n {
                let o = open(j);
                let mut e = j + 1;
                while e < n && open(e) == o { e += 1 }
                if o { self.window(&s, &w.us[j..=e], za, zb, a, q, k, b.rec) } else if l < 2 {
                    let t = Dice::at(j as f64, c as f64, k as f64 + 0.3).random();
                    self.metal(&w, self.coat(if l == 1 || t > 0.6 { 0 } else if t < 0.3 { 1 } else { 2 }), j, e, 0.0, za, zb)
                }
                j = e;
            }
        }
        if l < 2 { self.metal(&w, self.coat(0), 0, n, 0.0, below, z1) }
        self.metal(&w, "Top", 0, n, 0.0, z1, top); // (apart: the wall may fold here)
        for i in blades { let u = w.us[i]; self.bar(&s, self.coat(1), u - 0.35, u + 0.35, 0.0, 0.8, w.lo[i], top - if top > z1 + 0.1 { 0.4 } else { 0.0 }, "k") }
    }
    fn fine_line(&mut self, s: &Edge, u0: f64, u1: f64, z0: f64, z1: f64) {
        let p = [on(s, u0, 0.02, z0), on(s, u1, 0.02, z0), on(s, u1, 0.02, z1), on(s, u0, 0.02, z1)];
        let joint = self.coat(4);
        self.m.close_up(|m| m.quad(joint, p[0], p[1], p[2], p[3]))
    }
    #[allow(clippy::too_many_arguments)]
    fn window(&mut self, s: &Edge, us: &[f64], za: f64, zb: f64, a: f64, q: i64, k: usize, rec: f64) {
        let (u0, u1) = (us[0], us[us.len() - 1]);
        let left = k % 2 == 0; // the jamb the player looks at leans back and catches the light
        let (g0, g1) = if left { (u0 + 0.4, u1) } else { (u0, u1 - 0.4) };
        // from afar a flat pane as large as what shows of the glass
        if self.m.l == 2 {
            let e = rec * 0.6;
            let (a, b) = if left { (u0 + e, u1) } else { (u0, u1 - e) };
            return self.sq(s, "Win~", a, b, 0.06, za + e, zb);
        }
        self.sq(s, "Glass", g0, g1, -rec, za, zb);
        let lining = self.coat(3);
        let p = |u: f64, o: f64, z: f64| on(s, u, o, z);
        self.m.quad(lining, p(u0, 0.0, za), p(u1, 0.0, za), p(g1, -rec, za), p(g0, -rec, za));
        self.m.quad(lining, p(u0, 0.0, za), p(g0, -rec, za), p(g0, -rec, zb), p(u0, 0.0, zb));
        self.m.quad(lining, p(g1, -rec, za), p(u1, 0.0, za), p(u1, 0.0, zb), p(g1, -rec, zb));
        if self.m.near() {
            self.m.quad(lining, p(g0, -rec, zb), p(g1, -rec, zb), p(u1, 0.0, zb), p(u0, 0.0, zb));
            let mut d = Dice::at(u0, za, s.a[0] + s.a[1]);
            if d.random() < 0.3 { let t = (zb - za) / q as f64 * (0.3 + 0.6 * d.random()); let (a, b) = if d.random() < 0.5 { (g0, (u0 + u1) / 2.0) } else { (g0, g1) }; self.sq(s, "Blind", a + 0.04, b - 0.04, -rec + 0.03, zb - t, zb - 0.02) }
            for u in &us[1..us.len() - 1] { let u = u + if left { 0.2 } else { -0.2 }; self.bar(s, "Dark", u - 0.07, u + 0.07, -rec, -rec + 0.16, za, zb, "bkt") }
        }
        for f in 1..q { let z = a + f as f64 * FL; if self.m.near() { self.bar(s, "Dark", g0, g1, -rec, -rec + 0.2, z - 0.42, z + 0.42, "klr") } else { self.sq(s, "Dark", g0, g1, -rec + 0.12, z - 0.42, z + 0.42) } }
    }
    /// A glass end: glass from edge to edge, pale floor edges, and round it the metal skin seen in section.
    fn end(&mut self, b: &Body, k: usize) {
        let w = b.sides[k].clone();
        let (s, n, l) = (w.e, w.us.len() - 1, self.m.l);
        let g = if self.m.l == 2 { 0.0 } else { 0.42 };
        let front = if self.m.l == 2 { 0.05 } else { 0.0 };
        // the hem along a top that slopes or rises over the roof, and the wall under it
        let hem = |z: f64| if z > b.z1 + 0.1 { PAR } else if z < b.z1 - 0.02 { 0.9 } else { 0.0 };
        let under = Side { hi: w.hi.iter().map(|z| z - hem(*z)).collect(), ..w.clone() };
        // the skin's cut edge at both ends, and a hem where the wall starts or ends on a slope
        for (i, u) in [(0, w.us[1]), (n - 1, w.us[n - 1])] {
            self.metal(&under, self.coat(0), i, i + 1, 0.0, b.z0, b.z1);
            if l < 2 { let (z0, z1) = (Side::line(&w.lo, &w.us, u), Side::line(&w.hi, &w.us, u)); let e = if i == 0 { Edge { a: { let p = on(&s, u, 0.0, 0.0); [p[0], p[1]] }, d: [-s.o[0], -s.o[1]], o: s.d, l: g } } else { let p = on(&s, u, -g, 0.0); Edge { a: [p[0], p[1]], d: s.o, o: [-s.d[0], -s.d[1]], l: g } }; self.sq(&e, self.coat(3), 0.0, g, 0.0, z0, z1) }
        }
        let (mut z0, mut z1) = (f64::MAX, 0.0f64);
        for i in 0..n {
            let (u, v) = (w.us[i], w.us[i + 1]);
            let (a, c, e, f) = (w.lo[i], w.lo[i + 1], w.hi[i], w.hi[i + 1]);
            if hem(e) + hem(f) > 0.0 { self.up(&s, "Top", &[[u, e - hem(e)], [v, f - hem(f)], [v, f], [u, e]], front) }
            if i == 0 || i == n - 1 { continue }
            if !w.flat() {
                self.up(&s, self.coat(0), &[[u, a], [v, c], [v, c + 0.9], [u, a + 0.9]], front);
                if l < 2 { self.m.quad(self.coat(3), on(&s, u, 0.0, a + 0.9), on(&s, v, 0.0, c + 0.9), on(&s, v, -g, c + 0.9), on(&s, u, -g, a + 0.9)) }
            }
            z0 = z0.min(a.min(c)); z1 = z1.max(e.max(f));
        }
        // glass, floor by floor cut where the wall slopes
        let inner = Side { us: w.us[1..n].to_vec(), lo: w.lo[1..n].to_vec(), hi: w.hi[1..n].iter().map(|z| if self.m.l < 2 && (z - b.z1).abs() > 0.02 { z - 0.4 } else { *z }).collect(), e: s }; // (its top lies behind the hem)
        self.metal(&inner, if l == 2 { "End~" } else { "Glass" }, 0, n - 2, -g, z0, z1);
        let floors = ro((b.z1 - b.z0) / FL);
        for f in !w.flat() as i64..=floors { // (a wall that lifts has its hem there)
            let z = b.z0 + f as f64 * FL;
            let (a, c) = (if f == 0 { z } else { z - 0.27 }, if f == floors { z } else { z + 0.27 });
            // where the floor lies inside the wall, cell by cell
            let mut run: Option<V2> = None;
            for i in 1..n {
                let mut t = [0.0, 1.0];
                if i < n - 1 {
                    for (p, q) in [(a - w.lo[i] + 0.001, a - w.lo[i + 1] + 0.001), (w.hi[i] - c - 0.35 * (f < floors) as i32 as f64 + 0.001, w.hi[i + 1] - c - 0.35 * (f < floors) as i32 as f64 + 0.001)] {
                        if p < 0.0 && q < 0.0 { t = [1.0, 0.0] } else if p < 0.0 { t[0] = f64::max(t[0], p / (p - q)) } else if q < 0.0 { t[1] = f64::min(t[1], p / (p - q)) }
                    }
                } else { t = [1.0, 0.0] }
                let x = |t: f64| w.us[i] + (w.us[(i + 1).min(n)] - w.us[i]) * t;
                if t[1] > t[0] + 0.02 {
                    if let Some(r) = &mut run { if (r[1] - x(t[0])).abs() < 1e-6 { r[1] = x(t[1]); continue } }
                    if let Some(r) = run { self.floor_edge(&s, r, g, a, c, f) }
                    run = Some([x(t[0]), x(t[1])]);
                } else if let Some(r) = run { self.floor_edge(&s, r, g, a, c, f); run = None }
            }
        }
        // strips of metal part a broad end, as if the block were cut through its party walls
        for i in self.strips(&w) {
            let (u, (o0, o1)) = (w.us[i], if l == 2 { (0.0, 0.08) } else { (-g, -0.02) });
            self.bar(&s, self.coat(0), u - 0.42, u + 0.42, o0, o1, w.lo[i] + if w.flat() { 0.0 } else { 0.45 }, w.hi[i] - hem(w.hi[i]) / 2.0, "kbt")
        }
        if l == 0 { // blinds drawn here and there behind the glass
            for f in 0..floors { for i in 1..n - 1 {
                let z = b.z0 + f as f64 * FL;
                let mut d = Dice::at(i as f64, f as f64, k as f64 + b.r[0]);
                if d.random() > 0.22 || w.lo[i].max(w.lo[i + 1]) > z + 0.01 || w.hi[i].min(w.hi[i + 1]) < z + FL { continue }
                let t = 0.35 + 0.65 * d.random();
                self.sq(&s, "Blind", w.us[i] + 0.06, w.us[i + 1] - 0.06, -g + 0.03, z + 0.27 + (FL - 0.54) * (1.0 - t), z + FL - 0.27);
            } }
        }
        if l == 0 { for i in 2..n - 1 { let u = w.us[i]; self.bar(&s, "Dark", u - 0.05, u + 0.05, -g, -g + 0.13, w.lo[i], if (w.hi[i] - b.z1).abs() > 0.02 { w.hi[i] - 0.4 } else { w.hi[i] }, "bkt") } }
    }
    /// The module lines of a glass end that carry a strip of metal, some 11 m apart. They are counted from the middle of
    /// the lot, so that those of two tiers stand over each other.
    fn strips(&self, w: &Side) -> Vec<usize> {
        let (s, l, q) = (w.e, self.lot, w.us[2] - w.us[1]);
        let long = if s.d[0].abs() > 0.5 { wide(l) } else { deep(l) };
        let mid = ((l[0] + l[2]) / 2.0 - s.a[0]) * s.d[0] + ((l[1] + l[3]) / 2.0 - s.a[1]) * s.d[1];
        let k = ro(long / 11.0);
        (1..k).map(|i| 1 + ro((mid + long * (i as f64 / k as f64 - 0.5) - EDGE) / q)).filter(|i| *i > 2 && *i < w.us.len() as i64 - 3).map(|i| i as usize).collect()
    }
    /// a floor seen from the end; on a tall tower only one in two or three is broad
    #[allow(clippy::too_many_arguments)]
    fn floor_edge(&mut self, s: &Edge, r: V2, g: f64, a: f64, c: f64, f: i64) {
        let broad = f % self.cf as i64 == 0;
        if self.m.l == 2 { if broad { self.sq(s, "Edge", r[0], r[1], 0.06, a, c + 0.42) } return }
        if broad { let c = if self.m.l == 1 && f > 0 { c - 0.05 } else { c }; self.bar(s, "Edge", r[0], r[1], -g, if f == 0 { 0.0 } else { -0.06 }, a, c, if self.m.near() { "klr" } else { "bklr" }) } else { self.bar(s, "Dark", r[0], r[1], -g, -g + 0.12, a, c, "klr") }
    }
    fn walls(&mut self, b: &Body) { for k in 0..4 { if k % 2 == b.cu { self.skin(b, k) } else { self.end(b, k) } } }
    /// where the walls of a body run on above its roof: their top and their inner side
    fn rims(&mut self, b: &Body) {
        let t = 0.42;
        for w in &b.sides {
            let (mut c, n) = (0, w.us.len() - 1);
            while c < n {
                // as far as the edge runs straight
                let slope = |i: usize| (w.hi[i + 1] - w.hi[i]) / (w.us[i + 1] - w.us[i]);
                let (i, a) = (c, w.hi[c]);
                while c + 1 < n && (slope(c + 1) - slope(i)).abs() < 1e-6 { c += 1 }
                c += 1;
                let e = w.hi[c];
                let (u, v) = (w.us[i], w.us[c]);
                if a.min(e) < b.z1 + 0.05 { continue }
                let (p, q) = (u.clamp(t, w.e.l - t), v.clamp(t, w.e.l - t));
                self.m.quad("TopB", on(&w.e, u, 0.0, a), on(&w.e, v, 0.0, e), on(&w.e, q, -t, e), on(&w.e, p, -t, a));
                self.m.quad("TopB", on(&w.e, q, -t, b.z1), on(&w.e, p, -t, b.z1), on(&w.e, p, -t, a), on(&w.e, q, -t, e));
            }
        }
    }
    /// a metal parapet on some sides of a roof
    fn parapet(&mut self, r: R4, z: f64, h: f64, which: [bool; 4]) {
        for (k, s) in sides(r).iter().enumerate() { if which[k] {
            let e = if k % 2 == 1 { [if which[0] { 0.36 } else { 0.0 }, if which[2] { 0.36 } else { 0.0 }] } else { [0.0; 2] };
            let e = if k == 3 { [e[1], e[0]] } else { e };
            self.bar(s, "TopB", e[0], s.l - e[1], -0.36, 0.0, z, z + h, "b")
        } }
    }
}
/// A sloping roof behind wall e: up from z0 at the wall to z1, `run` behind it.
#[derive(Clone, Copy)]
struct Slope { e: Edge, run: f64, z0: f64, z1: f64 }
impl Slope {
    fn z(&self, t: f64) -> f64 { self.z0 + (self.z1 - self.z0) * t / self.run }
    /// a point u along the wall, t behind it, h over the slope
    fn at(&self, u: f64, t: f64, h: f64) -> V3 { on(&self.e, u, -t, self.z(t) + h) }
}

impl B<'_> {
    // ---------------------------------------------------------------------------------------------------- the tops
    /// metal sheets on a slope, and near by the standing seams between them
    fn sheets(&mut self, p: &Slope) {
        let (l, r) = (p.e.l, p.run);
        self.m.quad("Top", p.at(0.0, 0.0, 0.0), p.at(l, 0.0, 0.0), p.at(l, r, 0.0), p.at(0.0, r, 0.0));
        if !self.m.near() { return }
        let n = ro(l / 1.75).max(2);
        for i in 1..n {
            let u = l * i as f64 / n as f64;
            let (a, b) = (u - 0.05, u + 0.05);
            self.m.quad("TopC", p.at(a, 0.0, 0.09), p.at(b, 0.0, 0.09), p.at(b, r, 0.09), p.at(a, r, 0.09));
            self.m.quad("TopB", p.at(b, 0.0, 0.0), p.at(b, r, 0.0), p.at(b, r, 0.09), p.at(b, 0.0, 0.09));
            self.m.quad("TopB", p.at(a, r, 0.0), p.at(a, 0.0, 0.0), p.at(a, 0.0, 0.09), p.at(a, r, 0.09));
        }
    }
    /// even rows of skylights on a slope: a pane in a low metal kerb
    fn skylights(&mut self, p: &Slope) {
        let rows = ro(p.run / 8.0).clamp(1, 4);
        let n = ro(p.e.l / 5.2).max(1);
        let (w, h) = (1.1, cl(p.run / rows as f64 * 0.2, 0.7, 1.7)); // half a pane
        for j in 0..rows { for i in 0..n {
            let (u, t) = (p.e.l * (i as f64 + 0.5) / n as f64, p.run * (j as f64 + 0.5) / rows as f64);
            let ring = |e: f64, z: f64| [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]].map(|q: V2| p.at(u + q[0] * (w + e), t + q[1] * (h + e), z));
            if self.m.l == 2 { let a = ring(0.0, 0.15); self.m.quad("Pane", a[0], a[1], a[2], a[3]); continue }
            let (a, b, c, d) = (ring(0.16, 0.0), ring(0.16, 0.32), ring(0.0, 0.32), ring(0.0, 0.24));
            for i in 0..4 { let j = (i + 1) % 4; self.m.quad("TopB", a[i], a[j], b[j], b[i]); if self.m.near() { self.m.quad("TopC", b[i], b[j], c[j], c[i]) } }
            let d = if self.m.near() { d } else { b };
            self.m.quad("Pane", d[0], d[1], d[2], d[3]);
            if self.m.near() { for q in [-0.33, 0.33] { let x = u + w * q; self.m.quad("Dark", p.at(x - 0.03, t - h, 0.27), p.at(x + 0.03, t - h, 0.27), p.at(x + 0.03, t + h, 0.27), p.at(x - 0.03, t + h, 0.27)) } }
        } }
    }
    /// a ledge of metal round the block, its top at z, o broad and h high; `back`: along the north too
    fn ledge(&mut self, r: R4, z: f64, o: f64, h: f64, back: bool) {
        for (k, s) in sides(r).iter().enumerate() { if k != 2 || back { let (e, skip) = if k % 2 == 0 { (o, "k") } else { (0.0, if back { "klr" } else { "k" }) }; self.bar(s, "TopC", -e, s.l + e, 0.0, o, z - h, z, skip) } }
    }
    /// two chairs and a table
    fn lounge(&mut self, x: f64, y: f64, z: f64) {
        if !self.m.near() { return }
        self.m.bx("Edge", x - 0.35, y - 0.35, z, x + 0.35, y + 0.35, z + 0.45, "b");
        for q in [-0.95, 0.95] { self.m.bx("Trough", x + q - 0.32, y - 0.35, z, x + q + 0.32, y + 0.35, z + 0.4, "b"); self.m.bx("Trough", x + q * 1.35 - 0.06, y - 0.35, z + 0.4, x + q * 1.35 + 0.06, y + 0.35, z + 0.85, "b") }
    }
    /// A low hedge along the sunny edge of a narrow deck, and somewhere to sit.
    fn terrace(&mut self, r: R4, z: f64) {
        let (lx, ly) = (wide(r), deep(r));
        if ly < 1.0 { return }
        self.flat("Wood", r, z + 0.05);
        let t = (ly * 0.34).min(0.9);
        self.bed([r[0] + 0.12, r[1] + 0.12, r[2] - 0.12, r[1] + 0.12 + t], z + 0.05, 0.45, 0.55);
        let k = (lx / 9.0) as usize;
        if ly - t > 1.6 { for j in 0..k { self.lounge(r[0] + lx * (j as f64 + 0.5) / k as f64, r[3] - 0.7, z + 0.05) } }
    }
    /// the free roof goes to the game
    fn free(&mut self, r: R4, z: f64) { if wide(r).min(deep(r)) > 2.9 { self.info.trays.push(Tray { x0: r[0], y0: r[1], x1: r[2], y1: r[3], z }) } }

    // ------------------------------------------------------------------------------------------------- the shapes
    /// a floor line some part t of the way up, a whole number of courses above the foot
    fn floor(&self, t: f64) -> f64 { (self.fh as f64 + ((self.n as f64 * t - self.fh as f64) / self.cf).round().max(1.0) * self.cf).min((self.n - 1).max(self.fh) as f64) * FL }
    /// how high the metal lifts, under a wall that goes up to z
    fn lifts(&mut self, z: f64) { self.hc = self.hb + cl(self.h * 0.09, 2.2, 7.0).min((z - self.hb) * 0.5) }
    /// which way a slice of the block looks: its metal sides face along y (1), or along x (0) on a lot much deeper than wide
    fn way_of(&self) -> usize { (deep(self.lot) <= wide(self.lot) * 1.6) as usize }

    /// Shape 1: one straight block under a flat roof, its windows in upright rows.
    fn block(&mut self) -> Body {
        let (r, h) = (self.lot, self.h);
        self.lifts(h);
        let b = self.body(r, self.hb, h, 1 - self.way_of(), 0, true, REC, |_, _| h + PAR);
        self.walls(&b);
        self.foot(&b);
        self.flat("Roof", r, h);
        self.rims(&b);
        self.ledge(r, h + PAR, 0.22, 0.4, true);
        self.free(inset(r, 0.5), h);
        self.area += (h - self.hb) / FL * wide(r) * deep(r);
        b
    }
    /// Shape 2: a straight block; its top folds in on both metal sides, like a steep mansard, up to a flat roof.
    fn mansard(&mut self) -> Body {
        let (r, h, ax) = (self.lot, self.h, self.way_of());
        let t = r[ax + 2] - r[ax];
        let zf = self.floor(0.72f64.max(1.0 - 13.0 / self.n as f64)); // (on a tower it stays a roof)
        self.lifts(zf);
        let s = cl((h - zf) * 0.26, 1.2, t * 0.2);
        let low = self.body(r, self.hb, zf, 1 - ax, -1, true, REC, |_, _| zf);
        self.walls(&low);
        self.foot(&low);
        self.ledge(r, zf + 0.2, 0.55, 0.28, true);
        self.ledge(r, zf - 0.08, 0.3, 0.24, true);
        let from = self.m.pts.len();
        let high = self.body(r, zf, h, 1 - ax, 1, false, REC, |_, _| h + PAR);
        self.top = true;
        self.walls(&high);
        self.top = false;
        self.flat("Roof", r, h);
        self.rims(&high);
        self.ledge(r, h + PAR, 0.22, 0.4, true);
        self.fold_in(from, ax, (r[ax] + r[ax + 2]) / 2.0, 2.0 * s / t / (h - zf), zf);
        let mut q = inset(r, 0.5);
        q[ax] += s; q[ax + 2] -= s;
        self.free(q, h);
        self.area += ((zf - self.hb) + (h - zf) * (1.0 - s / t)) / FL * wide(r) * deep(r);
        low
    }
    /// Shape 3: a straight block under one great slope of metal that comes down toward the player from a level strip along
    /// the far side.
    fn shed(&mut self) -> Body {
        let (r, h, ax) = (self.lot, self.h, self.way_of());
        let (t, eave) = (r[ax + 2] - r[ax], sides(r)[1 - ax]);
        // the slope ends on a line of the glass ends, and starts on a floor
        let us = self.lines(t, false);
        let run = *us.iter().filter(|u| t - **u > 4.2).min_by(|a, b| (*a - t * 0.6).abs().total_cmp(&(*b - t * 0.6).abs())).unwrap_or(&us[1]);
        let rise = ro(cl(h * 0.27, FL, run * 0.85) / FL).clamp(1, (self.n - self.fh - 1).max(1)) as f64 * FL;
        self.lifts(h - rise);
        let top = Slope { e: eave, run, z0: h - rise, z1: h + PAR };
        let b = self.body(r, self.hb, h, 1 - ax, -1, true, REC, |_, p| { let t = (eave.a[0] - p[0]) * eave.o[0] + (eave.a[1] - p[1]) * eave.o[1]; if t > run - 1e-6 { h + PAR } else { top.z(t) } });
        self.walls(&b);
        self.foot(&b);
        self.sheets(&top);
        self.skylights(&top);
        self.bar(&eave, "TopC", 0.0, eave.l, 0.0, 0.3, top.z0 - 0.45, top.z0, "k"); // the gutter
        let strip = patch(&eave, 0.0, eave.l, -run, -t);
        self.flat("Roof", strip, h);
        self.rims(&b);
        self.bar(&eave, "TopB", 0.42, eave.l - 0.42, -run - 0.42, -run, h, h + PAR, "bf");
        self.free(patch(&eave, 0.5, eave.l - 0.5, -run - 0.5, -t + 0.5), h);
        self.area += (h - self.hb - rise * run / t / 2.0) / FL * wide(r) * deep(r);
        b
    }

    // ------------------------------------------------------------------------------------------------- the ground
    /// A doorway of metal and wood in wall s at u, its face o in front of the wall; `main` has a canopy with a name board.
    fn door(&mut self, s: &Edge, u: f64, o: f64, main: bool) {
        let (w, h) = if main { (1.7, 3.1) } else { (1.1, 2.75) };
        let p = on(s, u, o + 0.2, 0.0);
        self.info.doors.push([p[0], p[1]]);
        if self.m.l < 2 {
            for q in [-1.0, 1.0] { let c = u + q * (w + 0.12); self.bar(s, "Wood", c - 0.17, c + 0.17, o - 0.05, o + 0.42, PZ, PZ + h, "bk") }
            self.bar(s, "Wood", u - w - 0.29, u + w + 0.29, o - 0.05, o + 0.42, PZ + h, PZ + h + 0.3, "k");
            self.sq(s, "Lit", u - w, u + w, o + 0.08, PZ, PZ + h);
        }
        if self.m.near() {
            let n = if main { 4 } else { 2 };
            for i in 0..=n { let c = u - w + 2.0 * w * i as f64 / n as f64; self.bar(s, "Dark", c - 0.055, c + 0.055, o + 0.08, o + 0.17, PZ, PZ + 2.45, "bk") }
            self.bar(s, "Dark", u - w, u + w, o + 0.08, o + 0.17, PZ + 2.4, PZ + 2.52, "k");
            self.bar(s, "Dark", u - w, u + w, o + 0.08, o + 0.15, PZ, PZ + 0.22, "bk");
            for i in (1..n).step_by(2) { let c = u - w + 2.0 * w * i as f64 / n as f64; for t in [-0.17, 0.17] { self.bar(s, "Edge", c + t - 0.025, c + t + 0.025, o + 0.17, o + 0.25, PZ + 0.85, PZ + 1.55, "") } }
        }
        if main {
            let (z, e) = (PZ + h + 0.3, w + 0.75);
            self.bar(s, "WallB", u - e, u + e, o - 0.05, o + 2.0, z, z + 0.22, "k");
            if self.m.near() { self.bar(s, "Lamp", u - 0.9, u + 0.9, o + 0.9, o + 1.1, z - 0.04, z, "t") }
            self.board(s, u, o + 1.95, z + 0.22, 2.0 * w, 0.7);
        }
    }
    fn board(&mut self, s: &Edge, u: f64, o: f64, z: f64, w: f64, h: f64) {
        if self.m.near() { self.bar(s, "Accent", u - w / 2.0, u + w / 2.0, o - 0.14, o, z, z + h, "") } else { self.sq(s, "Accent", u - w / 2.0, u + w / 2.0, o, z, z + h) }
        let p = on(s, u, o, z + h / 2.0);
        self.info.boards.push(Board { x: p[0], y: p[1], z: p[2], face: s.o[1].atan2(s.o[0]), w, h });
    }
    /// how far the hall's glass stands behind the metal
    fn back(&self, b: &Body) -> f64 { cl(wide(b.r).min(deep(b.r)) * 0.085, 0.9, 2.3) }
    /// the piers under the metal of a wall l long: how many, and how far apart; the corner at its end is the next wall's
    fn piers(&self, l: f64) -> (i64, f64) { let n = ro((l - 0.8) / 7.0).max(1); (n, (l - 0.8) / n as f64) }
    /// where the door of wall k stands: between two piers, near the corner the player sees
    fn door_at(&self, l: f64, rec: f64, k: usize) -> f64 {
        let (n, q) = self.piers(l);
        let u = if k == 0 { (l * 0.66).max(l - rec - 6.0) } else { l * 0.3 };
        0.4 + q * (((u - 0.4) / q).floor().clamp(0.0, (n - 1) as f64) + 0.5)
    }
    /// The hall under the metal: glass from the paving to the hanging edge, wherever that is; the passage through it.
    fn foot(&mut self, b: &Body) {
        if self.ground == 2 { return }
        let rec = self.back(b);
        let far = self.m.l == 2;
        for (k, w) in b.sides.iter().enumerate() {
            let (s, l) = (w.e, w.e.l);
            let c = |u: f64| u.clamp(rec, l - rec);
            let gap = if self.ground == 3 && k % 2 == b.cu { let p = self.way(l) / 2.0; Some([l / 2.0 - p, l / 2.0 + p]) } else { None };
            // metal piers carry the edge of the block
            let (n, q) = self.piers(l);
            let door = match gap { Some(g) => (g[1] + l - rec) / 2.0, None => self.door_at(l, rec, k) };
            for i in 0..n {
                let u = 0.4 + q * i as f64;
                if self.m.l < 2 && gap.is_none_or(|g| u < g[0] - 0.4 || u > g[1] + 0.4 && (u - door).abs() > 2.2) { self.bar(&s, "WallB", u - 0.36, u + 0.36, -0.8, -0.08, PZ, w.lo_at(u) + 0.1, "bt") }
            }
            let mut us = w.us.clone();
            if let Some(g) = gap { us.extend(g); us.sort_by(f64::total_cmp); us.dedup_by(|a, b| (*a - *b).abs() < 1e-6) }
            let inside = |u: f64| gap.is_some_and(|g| u > g[0] - 0.01 && u < g[1] + 0.01);
            for i in 0..us.len() - 1 {
                let (u, v) = (us[i], us[i + 1]);
                let (a, e) = (w.lo_at(u), w.lo_at(v));
                let foot = if inside((u + v) / 2.0) { self.hb } else { PZ };
                // a few solid bays on the two quiet sides
                let solid = k >= 2 && i % 4 == 1 && foot == PZ;
                let mat = if solid { "Wood" } else if far { "Hall~" } else { "Glass" };
                if c(v) - c(u) > 0.01 { // (cut where the building starts to lean)
                    if foot < self.hb { self.sq(&s, mat, c(u), c(v), -rec, foot, self.hb) }
                    if a.max(e) > self.hb + 1e-3 { self.up(&s, mat, &[[c(u), self.hb], [c(v), self.hb], [c(v), e], [c(u), a]], -rec) }
                }
                self.m.quad("Soffit", on(&s, u, 0.0, a), on(&s, c(u), -rec, a), on(&s, c(v), -rec, e), on(&s, v, 0.0, e));
                let q = c(u);
                if u > rec - 0.01 && u < l - rec + 0.01 && self.m.near() { let low = !inside(u) || gap.is_some_and(|g| (u - g[0]).abs() < 0.01 || (u - g[1]).abs() < 0.01); if low { self.bar(&s, "Dark", q - 0.08, q + 0.08, -rec, -rec + 0.2, PZ, self.hb, "bkt") } self.bar(&s, "Dark", q - 0.08, q + 0.08, -rec, -rec + 0.2, self.hb, a, "bkt") }
            }
            // the first floor behind the glass, and a plinth
            let runs = match gap { Some(g) => vec![[rec, g[0]], [g[1], l - rec]], None => vec![[rec, l - rec]] };
            for r in runs {
                self.bar(&s, "Edge", r[0], r[1], -rec, -rec + 0.12, PZ + 3.45, PZ + 3.85, "klr");
                if self.m.near() { self.bar(&s, "Dark", r[0], r[1], -rec, -rec + 0.26, PZ, PZ + 0.3, "bklr") }
                if self.fh > 2 { for f in 2..self.fh { let z = f as f64 * FL; self.bar(&s, "Edge", r[0], r[1], -rec, -rec + 0.12, z - 0.2, z + 0.2, "klr") } }
            }
            if k < 2 {
                let room = match gap { Some(g) => l - rec - g[1], None => l - 2.0 * rec };
                self.door(&s, door, -rec, k == 0 && room > 5.4);
            }
            if gap.is_some() && k < 2 { let g = gap.unwrap(); self.passage(b, k, g, rec) }
        }
    }
    /// The porch through the building: wooden walls and soffit, low hedges, benches, lamps.
    fn passage(&mut self, b: &Body, k: usize, g: V2, rec: f64) {
        let s = b.sides[k].e;
        let d = if k == 0 { deep(b.r) } else { wide(b.r) };
        let (z, w) = (self.hb, g[1] - g[0]);
        self.under("Soffit", patch(&s, g[0] - 0.25, g[1] + 0.25, -rec, rec - d), z);
        let e = [Edge { a: { let p = on(&s, g[0], -rec, 0.0); [p[0], p[1]] }, d: [-s.o[0], -s.o[1]], o: s.d, l: d - 2.0 * rec }, Edge { a: { let p = on(&s, g[1], rec - d, 0.0); [p[0], p[1]] }, d: s.o, o: [-s.d[0], -s.d[1]], l: d - 2.0 * rec }];
        for e in &e {
            if self.m.l == 2 { self.sq(e, "Wood", 0.0, e.l, 0.0, PZ, z); continue }
            let n = (ro(e.l / 2.6) | 1).max(3);
            let q = e.l / n as f64;
            for i in 0..n {
                let (a, c) = (q * i as f64, q * (i + 1) as f64);
                if i % 2 == 0 { self.bar(e, "Wood", a, c, -0.2, 0.0, PZ, z, "bkt") } else { self.sq(e, "Glass", a, c, -0.2, PZ, z); self.bar(e, "Dark", a, c, -0.2, -0.05, PZ + 2.9, PZ + 3.1, "klr") }
            }
        }
        if self.m.l == 2 { return }
        // light in the soffit, beds on one side or both, benches between
        let (l0, l1) = (rec + 0.6, d - rec - 0.6);
        for t in [0.3, 0.7] { let q = patch(&s, g[0] + w * t - 0.12, g[0] + w * t + 0.12, -l0, -l1); self.under("Lamp", q, z - 0.03) }
        let bw = (w * 0.24).clamp(1.0, 2.0);
        let n = ro((l1 - l0) / 7.5).max(1);
        let q = (l1 - l0) / n as f64;
        for i in 0..n {
            let a = l0 + q * i as f64;
            let near_left = w > 6.5 || i % 2 == 0;
            if near_left { self.bed(patch(&s, g[0] + 0.25, g[0] + 0.25 + bw, -a - 0.4, -a - q + 1.2), PZ, 0.45, 0.6) }
            if w > 6.5 || i % 2 == 1 { self.bed(patch(&s, g[1] - 0.25 - bw, g[1] - 0.25, -a - 0.4, -a - q + 1.2), PZ, 0.45, 0.6) }
            let p = on(&s, g[0] + 0.55 + bw + 0.1, -a - q / 2.0, 0.0);
            if near_left { self.bench(p[0], p[1], PZ, 2.0, s.d[1].abs() > 0.5) }
        }
    }
    /// The strip before a foot that stands back from the street: low hedges, a way in, lamps.
    fn plaza(&mut self, b: &Body, plot: R4) {
        let t = b.r[1] - plot[1];
        if t < 1.2 { return }
        let (s, l) = (sides(plot)[0], wide(plot));
        let (u, p) = if self.ground == 3 { (l / 2.0, self.way(l) / 2.0 + 0.2) } else { (self.door_at(l, self.back(b), 0), 2.8) };
        for r in [[0.6, u - p], [u + p, l - 0.6]] {
            let n = ((r[1] - r[0]) / 11.0).ceil();
            let q = (r[1] - r[0]) / n;
            if r[1] - r[0] > 1.3 { for i in 0..n as i64 { let a = r[0] + q * i as f64; self.bed(patch(&s, a, a + q - if (i as f64) < n - 1.0 { 1.4 } else { 0.0 }, -0.5, -0.5 - (t * 0.5).min(1.1)), PZ, 0.45, 0.6) } }
        }
        for u in [u - p + 0.35, u + p - 0.35] { let q = on(&s, u, -0.55, 0.0); self.lamp(q[0], q[1], PZ) }
    }
    /// Shops in deep metal frames up to the lot line; what of their roof the tower leaves is a garden.
    fn podium(&mut self, b: &Body, p: R4) {
        let (hs, far) = (self.hb, self.m.l == 2);
        const DEEP: f64 = 0.95;
        for (k, s) in sides(p).into_iter().enumerate() {
            let n = ro(s.l / 5.4).max(2);
            let q = s.l / n as f64;
            let street = k < 2;
            // the metal: a pier at every line (the next wall has the last), a beam over all
            for i in 0..n { let u = q * i as f64; self.bar(&s, "Wall", if i == 0 { 0.0 } else { u - 0.32 }, if i == 0 { DEEP } else { u + 0.32 }, -DEEP, 0.0, PZ, hs - 0.95, "bt") }
            self.bar(&s, "Wall", 0.0, s.l, -DEEP, 0.0, hs - 0.95, hs, "klr");
            if far { self.sq(&s, if street { "Shop~" } else { "Skin~" }, DEEP, s.l - DEEP, -0.55, PZ, hs - 0.9); }
            for i in 0..n {
                let (a, c) = (q * i as f64 + if i == 0 { DEEP } else { 0.32 }, q * (i + 1) as f64 - if i == n - 1 { DEEP } else { 0.32 });
                let m = (a + c) / 2.0;
                let mut dice = Dice::at(m, k as f64, p[0]);
                let (t, side) = (dice.random(), dice.random() < 0.5);
                let main = k == 0 && i == n / 2;
                if !far {
                    self.sq(&s, "Glass", a, c, -DEEP, PZ, hs - 0.95);
                    self.bar(&s, "WallB", a, c, -DEEP, -0.4, 3.62, 4.62, "klr"); // the beam the board hangs on
                    for f in 2..self.fh { let z = f as f64 * FL; self.bar(&s, "Edge", a, c, -DEEP, -0.5, z - 0.22, z + 0.22, "klr") }
                    if self.m.near() { let v = ro((c - a) / 1.5).max(2); for j in 1..v { let u = a + (c - a) * j as f64 / v as f64; self.bar(&s, "Dark", u - 0.05, u + 0.05, -DEEP, -DEEP + 0.14, 4.62, hs - 0.95, "bkt") } }
                }
                if main { self.door(&s, m, -DEEP + 0.05, true); continue }
                if !street {
                    // the quiet sides: slatted metal over a base
                    if !far { self.bar(&s, "Dark", a, c, -DEEP, -DEEP + 0.25, PZ, PZ + 0.5, "bklr"); if t < 0.5 { self.bar(&s, "WallB", a, c, -DEEP, -0.5, PZ, 3.62, "bktlr"); if self.m.near() { for j in 0..5 { let z = 0.75 + j as f64 * 0.55; self.bar(&s, "Dark", a, c, -0.5, -0.44, z, z + 0.14, "klr") } } } }
                    continue;
                }
                if c - a > 2.4 { self.board(&s, m, -0.22, 3.76, (c - a) - 0.5, 0.72) }
                if far { continue }
                self.bar(&s, "Dark", a, c, -DEEP, -DEEP + 0.2, PZ, PZ + 0.5, "bklr");
                let u = if side { a + 0.95 } else { c - 0.95 };
                self.shop_door(&s, u, -DEEP);
                if self.m.near() { let r = if side { [a + 1.9, c] } else { [a, c - 1.9] }; let v = ro((r[1] - r[0]) / 1.5).max(1); for j in 1..v { let u = r[0] + (r[1] - r[0]) * j as f64 / v as f64; self.bar(&s, "Dark", u - 0.04, u + 0.04, -DEEP, -DEEP + 0.12, PZ + 0.5, 3.62, "bkt") } }
                if t < 0.62 { // an awning
                    let (o0, o1, z0, z1) = (-0.4, 1.05, 3.6, 2.95);
                    let mat = if t < 0.36 { "Awn" } else { "Awn2" };
                    let v = |u: f64, o: f64, z: f64| on(&s, u, o, z);
                    let (a, c) = (a + 0.05, c - 0.05);
                    self.m.quad(mat, v(a, o1, z1), v(c, o1, z1), v(c, o0, z0), v(a, o0, z0));
                    self.m.quad(mat, v(a, o0, z0 - 0.05), v(c, o0, z0 - 0.05), v(c, o1, z1 - 0.05), v(a, o1, z1 - 0.05));
                    self.sq(&s, mat, a, c, o1, z1 - 0.25, z1);
                    self.sq(&flip(&s), mat, s.l - c, s.l - a, -o1 + 0.02, z1 - 0.25, z1);
                    for (u, r) in [(a, false), (c, true)] { let t = [v(u, o0, z0), v(u, o0, z0 - 0.35), v(u, o1, z1 - 0.25), v(u, o1, z1)]; let t: Vec<V3> = if r { t.into_iter().rev().collect() } else { t.to_vec() }; self.m.poly(mat, &t); let t: Vec<V3> = t.into_iter().rev().collect(); self.m.poly(mat, &t) }
                }
            }
        }
        // what a tower that stands back leaves of their roof
        let r = [p[0], p[1], p[2], b.r[1]];
        if deep(r) > 0.5 {
            self.flat("Roof", r, hs);
            self.parapet(r, hs, 0.55, [true, true, false, true]);
            self.terrace([r[0] + 0.4, r[1] + 0.4, r[2] - 0.4, r[3]], hs);
        }
    }
    fn shop_door(&mut self, s: &Edge, u: f64, o: f64) {
        let p = on(s, u, o + 0.1, 0.0);
        self.info.doors.push([p[0], p[1]]);
        if self.m.l > 0 { return }
        self.sq(s, "Lit", u - 0.55, u + 0.55, o + 0.24, PZ, PZ + 2.45);
        for q in [-0.62, 0.62] { self.bar(s, "Dark", u + q - 0.09, u + q + 0.09, o, o + 0.34, PZ, PZ + 2.45, "bk") }
        self.bar(s, "Dark", u - 0.71, u + 0.71, o, o + 0.34, PZ + 2.45, PZ + 2.65, "k");
        self.bar(s, "Dark", u - 0.53, u + 0.53, o + 0.24, o + 0.29, PZ, PZ + 0.25, "bk");
        self.bar(s, "Edge", u + 0.32, u + 0.38, o + 0.24, o + 0.33, PZ + 0.85, PZ + 1.5, "");
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d, n) = (lot.w, lot.d, lot.floors as i64);
    m.soft = vec!["Green".into(), "Leaf".into()];
    let fh = if n < 4 { 1 } else if n < 36 { 2 } else if n < 60 { 3 } else { 4 };
    let fh = fh + (lot.ground == 2 && n >= 20) as i64; // the shops' frames are taller, or a tower stands on nothing
    let least = w.min(d);
    let mut b = B {
        m, n, shape: lot.shape, ground: lot.ground, h: n as f64 * FL, fh, hb: fh as f64 * FL, hc: 0.0,
        q: 1.62 + cl((least - 22.0) * 0.026, -0.17, 0.95), cf: if n < 24 { 1.0 } else if n < 50 || (w + d) * (n as f64) < 14000.0 { 2.0 } else { 3.0 },
        lot: [-w / 2.0 + 0.35, -d / 2.0 + 0.35, w / 2.0 - 0.35, d / 2.0 - 0.35], seed: Dice::at(w, d, n as f64).random(), area: 0.0, info: Info::default(), top: false,
    };
    b.m.bx("Pave", -w / 2.0 + 0.02, -d / 2.0 + 0.02, 0.0, w / 2.0 - 0.02, d / 2.0 - 0.02, PZ, "b");
    let foot = match b.shape { 1 => b.block(), 2 => b.mansard(), _ => b.shed() };
    let plot = b.lot;
    if b.ground == 2 { b.podium(&foot, plot) } else { b.plaza(&foot, plot) }
    b.info.area = b.area + if lot.ground == 2 { wide(plot) * deep(plot) } else { (wide(foot.r) - 3.0) * (deep(foot.r) - 3.0) } * fh as f64;
    b.info.pave = PZ;
    b.info.foot = crate::Foot { floors: b.fh as u32, z: b.hb, each: FL };
    b.info
}

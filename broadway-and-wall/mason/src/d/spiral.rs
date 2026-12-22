//! GARDEN SPIRAL, after The Spiral, 66 Hudson Boulevard (New York, BIG, 2023): a calm glass tower that a ribbon of planted
//! terraces climbs. SHAPE 1 the ribbon winds round it, 2 a green valley down the south east corner, 3 two bodies gripped
//! into each other with tall open gardens between. GROUND 1 tall lobby, 2 shops, 3 garden steps.
//! ONE GRID: the body is made of cells, one bay by one bay by one floor, solid or open. A shape only says which cells are
//! solid; walls, floor edges, fins, corner posts, terraces and undersides follow from that, so no step can cut a bay.
//! TWO WALLS: upright (deep fins, quiet floors) on shape 1 and the high body of 3, layered (broad floor edges round dark
//! corners) on shape 2 and the low body of 3; in the valley of 2 the floor edges are ledges with hedges.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// the glass stands this far inside the lot line; everything in front of it (fins, posts, piers) is less deep
const IN: f64 = 0.50;
const FIN: f64 = 0.40; // a tall fin's depth, on an upright wall
const EDGE: f64 = 0.36; // a broad floor edge's, on a layered one
const RIM: f64 = 0.45; // a terrace's coping, in front of both
const LEDGE: f64 = 0.95; // a planted ledge's, on the walls of the valley
const RAIL: f64 = 0.80; // its height over the terrace
const CROWN: f64 = 1.25; // the same round the top

/// Chance by place: every tree and bed throws its own dice, so all levels of detail agree whatever they leave out.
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
type R4 = [f64; 4];
fn ro(x: f64) -> i64 { round_even(x) as i64 }
fn inset(r: R4, k: f64) -> R4 { [r[0] + k, r[1] + k, r[2] - k, r[3] - k] }
fn ring(r: R4) -> Vec<V2> { rect(r[0], r[1], r[2], r[3]) }
fn sorted(a: V2, b: V2) -> R4 { [a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1])] }
/// the four walls of a rectangle: south, east, north, west
fn sides(r: R4) -> [Edge; 4] {
    let w = |a: V2, d: V2, l: f64| Edge { a, d, o: [d[1], -d[0]], l };
    [w([r[0], r[1]], [1.0, 0.0], r[2] - r[0]), w([r[2], r[1]], [0.0, 1.0], r[3] - r[1]), w([r[2], r[3]], [-1.0, 0.0], r[2] - r[0]), w([r[0], r[3]], [0.0, -1.0], r[3] - r[1])]
}
/// a point of wall s: u along it, o in front of it, z up
fn on(s: &Edge, u: f64, o: f64, z: f64) -> V3 { [s.a[0] + s.d[0] * u + s.o[0] * o, s.a[1] + s.d[1] * u + s.o[1] * o, z] }
const STEP: [(i64, i64); 4] = [(0, -1), (1, 0), (0, 1), (-1, 0)];

struct S<'a> {
    m: &'a mut Mesh, w: f64, d: f64, n: i64, shape: u8, ground: u8,
    nx: i64, ny: i64, r: R4, bx: f64, by: f64, // bays; the outline of the glass; a bay's width each way
    fb: i64, hz: i64, pz: f64, // floors of the base, of the open hall in its foot; the paving
    st: i64, // floors a step of the garden climbs
    cells: Vec<bool>, tall: Vec<bool>, tech: Vec<i64>, // solid cells; those whose wall is upright (fins) and not layered (floor edges); the louvred floors
    big: bool, info: Info,
}

impl S<'_> {
    // ------------------------------------------------------------------------------------------------------ the grid
    fn x(&self, i: i64) -> f64 { self.r[0] + self.bx * i as f64 }
    fn y(&self, j: i64) -> f64 { self.r[1] + self.by * j as f64 }
    fn is(&self, i: i64, j: i64, f: i64) -> bool { i >= 0 && j >= 0 && f >= 0 && i < self.nx && j < self.ny && f < self.n && self.cells[((f * self.ny + j) * self.nx + i) as usize] }
    fn put(&mut self, i: [i64; 2], j: [i64; 2], f: [i64; 2], v: bool) {
        for f in f[0].max(0)..f[1].min(self.n) { for j in j[0].max(0)..j[1].min(self.ny) { for i in i[0].max(0)..i[1].min(self.nx) { let k = ((f * self.ny + j) * self.nx + i) as usize; self.cells[k] = v } } }
    }
    fn up(&self, i: i64, j: i64, f: i64) -> bool { self.tall[((f.clamp(0, self.n - 1) * self.ny + j.clamp(0, self.ny - 1)) * self.nx + i.clamp(0, self.nx - 1)) as usize] }
    /// The wall on grid plane p of side k (0 south, 1 east, 2 north, 3 west), its bays from left to right.
    fn plane(&self, k: usize, p: i64) -> (Edge, i64, f64) {
        let (x, y) = (self.x(p), self.y(p));
        let (a, l) = match k { 0 => ([self.r[0], y], self.r[2] - self.r[0]), 1 => ([x, self.r[1]], self.r[3] - self.r[1]), 2 => ([self.r[2], y], self.r[2] - self.r[0]), _ => ([x, self.r[3]], self.r[3] - self.r[1]) };
        let d = [[1.0, 0.0], [0.0, 1.0], [-1.0, 0.0], [0.0, -1.0]][k];
        (Edge { a, d, o: [d[1], -d[0]], l }, if k % 2 == 0 { self.nx } else { self.ny }, if k % 2 == 0 { self.bx } else { self.by })
    }
    /// the cell behind bay u of that wall
    fn cell(&self, k: usize, p: i64, u: i64) -> (i64, i64) { match k { 0 => (u, p), 1 => (p - 1, u), 2 => (self.nx - 1 - u, p - 1), _ => (p, self.ny - 1 - u) } }
    fn planes(&self, k: usize) -> i64 { if k % 2 == 0 { self.ny } else { self.nx } }
    /// Bays of a wall that have `f(i, j)`, gathered into runs.
    fn runs(&self, k: usize, p: i64, f: impl Fn(&Self, i64, i64) -> bool) -> Vec<(i64, i64)> {
        let n = if k % 2 == 0 { self.nx } else { self.ny };
        let (mut out, mut a) = (vec![], -1);
        for u in 0..=n {
            let v = u < n && { let (i, j) = self.cell(k, p, u); i >= 0 && j >= 0 && i < self.nx && j < self.ny && f(self, i, j) };
            if v && a < 0 { a = u }
            if !v && a >= 0 { out.push((a, u)); a = -1 }
        }
        out
    }
    // ------------------------------------------------------------------------------------------------------ tools
    #[allow(clippy::too_many_arguments)]
    fn bar(&mut self, s: &Edge, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        if u1 - u0 < 0.02 || z1 - z0 < 0.02 { return }
        self.m.obox(mat, on(s, (u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [s.d[0], s.d[1], 0.0], [-s.o[0], -s.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    #[allow(clippy::too_many_arguments)]
    fn sq(&mut self, s: &Edge, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) { if u1 - u0 > 0.02 && z1 - z0 > 0.02 { self.m.quad(mat, on(s, u0, o, z0), on(s, u1, o, z0), on(s, u1, o, z1), on(s, u0, o, z1)) } }
    #[allow(clippy::too_many_arguments)]
    fn glass(&mut self, s: &Edge, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        self.m.quad_uv(mat, on(s, u0, o, z0), on(s, u1, o, z0), on(s, u1, o, z1), on(s, u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [s.l, z1])
    }
    fn flat(&mut self, mat: &str, r: R4, z: f64) { if r[2] - r[0] < 0.02 || r[3] - r[1] < 0.02 { return } let q = ring(r); let p: Vec<V3> = q.iter().map(|p| at(*p, z)).collect(); self.m.poly_uv(mat, &p, &q, [0.0; 2]) }
    fn under(&mut self, mat: &str, r: R4, z: f64) { let mut q = ring(r); q.reverse(); let p: Vec<V3> = q.iter().map(|p| at(*p, z)).collect(); self.m.poly_uv(mat, &p, &q, [0.0; 2]) }
    /// a low slab; from far away only its top
    fn plate(&mut self, mat: &str, r: R4, z0: f64, z1: f64) { if self.m.l == 2 { self.flat(mat, r, z1) } else { self.boxy(mat, r, z0, z1, "b") } }
    fn boxy(&mut self, mat: &str, r: R4, z0: f64, z1: f64, skip: &str) { if r[2] - r[0] > 0.02 && r[3] - r[1] > 0.02 { self.m.bx(mat, r[0], r[1], z0, r[2], r[3], z1, skip) } }
    /// a rounded lump of leaves: rings of (radius, height)
    #[allow(clippy::too_many_arguments)]
    fn blob(&mut self, dice: &mut Dice, mat: &str, x: f64, y: f64, z: f64, r: f64, h: f64, n: usize, pr: &[V2]) {
        let rings: Vec<Vec<V3>> = pr.iter().enumerate().map(|(k, q)| (0..n).map(|i| {
            let t = 2.0 * PI * i as f64 / n as f64 + k as f64 * 0.45;
            [x + t.cos() * r * q[0] * (0.84 + 0.3 * dice.random()), y + t.sin() * r * q[0] * (0.84 + 0.3 * dice.random()), z + q[1] * h]
        }).collect()).collect();
        for w in rings.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, w[0][i], w[0][j], w[1][j], w[1][i]) } }
        self.m.poly(mat, &rings[rings.len() - 1]);
    }
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64) {
        let mut d = Dice::at(x, y, z);
        let mat = if d.random() < 0.6 { "Green" } else { "Leaf" };
        if z > 60.0 { self.blob(&mut d, mat, x, y, z, r, h, 5, &[[0.95, 0.0], [0.95, 0.5], [0.4, 0.95]]) } else { self.blob(&mut d, mat, x, y, z, r, h, 6, &[[0.9, 0.0], [1.0, 0.5], [0.45, 0.97]]) }
    }
    fn tree(&mut self, x: f64, y: f64, z: f64, h: f64, r: f64) {
        const TOP: [V2; 5] = [[0.35, -1.0], [0.92, -0.5], [1.0, 0.1], [0.62, 0.72], [0.15, 1.0]];
        let mut d = Dice::at(x, y, z);
        let (h, r) = (h * (0.88 + 0.3 * d.random()), r * (0.86 + 0.24 * d.random()));
        let a = d.random() * 6.28;
        let (c, q) = (a.cos(), a.sin());
        let mat = if d.random() < 0.42 { "Leaf" } else { "Green" };
        if self.m.l == 2 && self.big && d.random() < if self.n > 45 { 0.8 } else { 0.6 } { return }
        if self.m.l < 2 { self.m.bx("Trunk", x - 0.11, y - 0.11, z, x + 0.11, y + 0.11, z + h * 0.62, "bt") }
        if !self.m.near() {
            let (n, pr): (usize, &[V2]) = self.m.pick((5, &[]), (5, &[[0.5, -1.0], [1.05, -0.1], [0.45, 0.9]]), (4, &[[0.85, -0.9], [0.8, 0.7]]));
            return self.blob(&mut d, mat, x, y, z + h - r * 1.05, r * 1.02, r * 1.05, n, pr);
        }
        self.blob(&mut d, mat, x + c * r * 0.25, y + q * r * 0.25, z + h - r * 0.8, r * 0.88, r * 0.82, 7, &TOP);
        self.blob(&mut d, mat, x - c * r * 0.5, y - q * r * 0.5, z + h - r * 1.45, r * 0.68, r * 0.6, 7, &TOP);
    }
    /// Shrubs on a strip of earth; further off one hedge.
    fn shrubs(&mut self, r: R4, z: f64, tall: f64) {
        let (lx, ly) = (r[2] - r[0], r[3] - r[1]);
        if lx < 0.2 || ly < 0.2 { return }
        if !self.m.near() { return self.m.bx("Hedge~", r[0], r[1], z, r[2], r[3], z + tall * 0.75, "b") }
        self.flat("Soil", r, z);
        let mut d = Dice::at(r[0], r[1], z);
        let rows = ro(lx.min(ly) / 1.3).max(1);
        let k = ro(lx.max(ly) / 1.15).max(1);
        let s = cl(lx.min(ly) / rows as f64 * 0.62, 0.3, 0.8);
        for q in 0..rows { for i in 0..k {
            let (t, v) = ((i as f64 + 0.5) / k as f64, (q as f64 + 0.5) / rows as f64);
            let p = if lx >= ly { [r[0] + lx * t, r[1] + ly * v] } else { [r[0] + lx * v, r[1] + ly * t] };
            self.bush(p[0], p[1], z, s * (0.85 + 0.3 * d.random()), tall * (0.6 + 0.6 * d.random()));
        } }
    }
    /// a trough of shrubs
    fn planter(&mut self, r: R4, z: f64, h: f64, tall: f64) {
        if self.m.l == 2 { return self.flat("Hedge~", r, z + h + tall * 0.55) }
        self.boxy("Box", r, z, z + h, if self.m.near() { "bt" } else { "b" });
        if self.m.near() { let i = inset(r, 0.11); for s in sides(r) { self.m.quad("Box", on(&s, 0.0, 0.0, z + h), on(&s, s.l, 0.0, z + h), on(&s, s.l - 0.11, -0.11, z + h), on(&s, 0.11, -0.11, z + h)) } self.shrubs(i, z + h - 0.01, tall) }
        else { self.shrubs(inset(r, 0.08), z + h - 0.05, tall) }
    }
    fn bench(&mut self, x: f64, y: f64, z: f64, l: f64, along_x: bool) {
        if !self.m.near() || l < 0.9 { return }
        let (a, b) = if along_x { (l / 2.0, 0.25) } else { (0.25, l / 2.0) };
        self.m.bx("Wood", x - a, y - b, z + 0.38, x + a, y + b, z + 0.50, "");
        for t in [-0.7, 0.7] { let (cx, cy) = if along_x { (x + a * t, y) } else { (x, y + b * t) }; self.m.bx("Box", cx - 0.18, cy - 0.18, z, cx + 0.18, cy + 0.18, z + 0.38, "bt") }
    }
}

// ------------------------------------------------------------------------------------------------------ the three shapes
impl S<'_> {
    /// A floor on the wall's own strong lines, about `up` floors over the base.
    fn snap(&self, up: f64) -> i64 { self.fb + ro(up / self.st as f64) * self.st }
    /// The ribbon takes one side of what is left of the plan after the other, a bay deep: south, east, north, west and so
    /// on. Every step is a few bays wide and lies `st` floors over the last.
    fn spiral(&mut self) {
        let (mut i, mut j) = ([0, self.nx], [0, self.ny]);
        let rise = self.n - self.fb;
        // once round a low tower, half as far again round a tall one; what a slim tower has no room for is left out
        let mut round: Vec<usize> = if self.n < 23 { vec![0, 1, 2, 3] } else { vec![0, 1, 2, 3, 0, 1] };
        // it winds to the right or to the left, as the lot has it; with garden steps always up from their landing
        let right = self.ground == 3 || Dice::at(self.d, self.w, self.n as f64).random() < 0.6;
        if !right { for k in round.iter_mut() { *k = [1, 0, 3, 2][*k] } }
        let fits = |r: &[usize], me: &S| {
            let x = me.nx - r.iter().filter(|k| *k % 2 == 1).count() as i64;
            let y = me.ny - r.iter().filter(|k| *k % 2 == 0).count() as i64;
            (x >= 2 && x as f64 * me.bx > 5.9, y >= 2 && y as f64 * me.by > 5.9)
        };
        loop {
            let (a, b) = fits(&round, self);
            if (a && b) || round.len() < 2 { break }
            let p = if !a { round.iter().position(|k| *k == 3).or(round.iter().rposition(|k| *k == 1)) } else { round.iter().position(|k| *k == 2).or(round.iter().rposition(|k| *k == 0)) };
            match p { Some(p) => { round.remove(p); } None => break }
        }
        // on a very broad tower it is two bays deep, or it would be a thread
        let z = if self.nx.min(self.ny) >= 11 { 2 } else { 1 };
        let mut walk: Vec<(usize, Vec<[i64; 4]>)> = vec![]; // each place of a side: its cells, from and to
        for k in round {
            let c: Vec<[i64; 4]> = match k {
                0 => { j[0] += z; (i[0]..i[1]).map(|a| [a, j[0] - z, a + 1, j[0]]).collect() }
                1 => { i[1] -= z; (j[0]..j[1]).map(|b| [i[1], b, i[1] + z, b + 1]).collect() }
                2 => { j[1] -= z; (i[0]..i[1]).rev().map(|a| [a, j[1], a + 1, j[1] + z]).collect() }
                _ => { i[0] += z; (j[0]..j[1]).rev().map(|b| [i[0] - z, b, i[0], b + 1]).collect() }
            };
            walk.push((k, if right { c } else { c.into_iter().rev().collect() }));
        }
        // the sides the streets see climb the most
        let want: Vec<f64> = walk.iter().map(|(k, c)| c.len() as f64 * if *k < 2 { 1.0 } else { 0.42 }).collect();
        let all: f64 = want.iter().sum();
        let steps = (rise as f64 / self.st as f64).round().max(walk.len() as f64);
        let mut share: Vec<i64> = want.iter().zip(&walk).map(|(w, (_, c))| ro(w / all * steps).clamp(1, (c.len() as i64 + 1) / 2)).collect();
        for q in 0..share.len() { if walk[q].0 < 2 && walk[q].1.len() < 4 { share[q] = share[q].min(2) } }
        let total: i64 = share.iter().sum();
        let mut dice = Dice::at(self.w, self.d, self.n as f64);
        let mut k = 0;
        for ((_, c), s) in walk.iter().zip(&share) {
            let mut cut: Vec<i64> = (0..=*s).map(|q| ro(c.len() as f64 * q as f64 / *s as f64)).collect();
            // a long side has one wider step, never at the same place
            if c.len() as i64 >= 3 * s && *s > 1 { let q = 1 + (dice.random() * (*s - 1) as f64) as usize; cut[q] += if dice.random() < 0.5 { 1 } else { -1 } }
            for q in 0..*s as usize {
                let top = self.snap(rise as f64 * k as f64 / total as f64);
                for &[a, b, a1, b1] in &c[cut[q] as usize..cut[q + 1] as usize] { self.put([a, a1], [b, b1], [top, self.n], false) }
                k += 1;
            }
        }
    }
    /// A green valley: from floor to floor a larger piece of the south east corner is missing. The two far sides stand.
    fn cascade(&mut self) {
        let t = |n: i64, b: f64| if n < 5 { if n as f64 * b > 9.0 && n > 3 { 2 } else { 1 } } else { ro(7.6 / b).max(2) + (n >= 11) as i64 };
        let (a1, b1) = ((self.nx - t(self.nx, self.bx)).max(1), (self.ny - t(self.ny, self.by)).max(1));
        let (a0, b0) = ((a1 / 4).max(1), (b1 / 4).max(1));
        let (da, db) = (a1 - a0, b1 - b0);
        let rise = self.n - self.fb;
        // few broad steps that go round both sides of the corner; on a slim lot some of them on one side only
        let most = (rise / self.st / 2).clamp(2, 7);
        let k = (da.min(db).max(da.max(db).min(3)) + 1).clamp(2, most);
        let mut dice = Dice::at(self.w, self.d, self.n as f64);
        let lean = dice.random() * 0.5 - 0.25; // the valley opens to the south first, or to the east
        for q in 0..k {
            let s = q as f64 / (k - 1) as f64;
            let (a, b) = (ro(a0 as f64 + da as f64 * s.powf(1.0 + lean)), ro(b0 as f64 + db as f64 * s.powf(1.0 - lean)));
            self.put([self.nx - a, self.nx], [0, b], [self.snap(rise as f64 * q as f64 / k as f64), self.n], false);
        }
    }
    /// Two bodies gripped into each other. (u, v): u from the far left to the right, v from the street back; on a wide
    /// shallow lot the low body stands to the east instead of the south.
    fn interlock(&mut self) {
        let turn = self.ny < 5 && self.nx > self.ny;
        let (nu, nv) = if turn { (self.ny, self.nx) } else { (self.nx, self.ny) };
        let (n, fb, st) = (self.n, self.fb, self.st);
        let mut dice = Dice::at(self.w, self.d, n as f64);
        let low = self.snap((n - fb) as f64 * (0.45 + 0.1 * dice.random())).max(fb + 2);
        // the high body is all upright fins, the low one all layers: so one sees which is which where they grip
        let m = ro(nv as f64 * 0.46).clamp(1, nv - 2); // the low body's rows
        let arm = ro(nu as f64 * (0.34 + 0.12 * dice.random())).max(1); // what of the high body reaches forward over the low one
        let back = ro(nu as f64 * 0.24).max(1); // what of the low one reaches back along the high one
        for f in 0..n { for j in 0..self.ny { for i in 0..self.nx {
            let (u, v) = if turn { (nu - 1 - j, nv - 1 - i) } else { (i, j) };
            self.tall[((f * self.ny + j) * self.nx + i) as usize] = if v < m { f >= low } else { u < nu - back };
        } } }
        let mut cut = |u: [i64; 2], v: [i64; 2], f: [i64; 2], on: bool| if turn { self.put([nv - v[1], nv - v[0]], [nu - u[1], nu - u[0]], f, on) } else { self.put(u, v, f, on) };
        let sg = if n < 20 { 3 } else if n < 56 { 4 } else { 5 };
        let head = (n - (n - fb) / 7).min(n - 1);
        cut([0, nu], [0, m], [low, n], false);
        if head - low - sg >= 2 { cut([0, arm], [(m >= 3) as i64, m], [low + sg, head], true) }
        let heel = low + ro((n - low) as f64 * 0.42 / st as f64) * st;
        cut([nu - back, nu], [m, nv], [heel, n], false);
        // the open garden in the joint, on the low body's side
        let q = fb + ro((low - fb) as f64 * 0.46 / st as f64) * st;
        if low - q > sg + 1 && nu > 3 {
            let deep = 1 + (nv > 5) as i64 + (nv > 9) as i64;
            cut([nu - (back + 1).min(nu - 2), nu], [(m - 1).max(0), m - 1 + deep], [q, q + sg], false);
            // and one round the far corner on a tall one, a group lower
            if low - fb > 14 && m > 1 { let q = fb + ro((q - fb) as f64 * 0.5 / st as f64) * st; cut([0, arm.max(2)], [0, 1 + (m > 4) as i64], [q, q + sg], false) }
        }
        // and the low body's own corner steps down once
        if m > 2 && low - fb > 7 { cut([nu - arm.max(2), nu], [0, 1], [low - st, n], false) }
    }
}

// ------------------------------------------------------------------------------------------------------------ the walls
impl S<'_> {
    fn open(&self, k: usize, i: i64, j: i64, f: i64) -> bool { !self.is(i + STEP[k].0, j + STEP[k].1, f) }
    /// a terrace or a roof lies on top of floor f - 1 here
    fn deck(&self, i: i64, j: i64, f: i64) -> bool { self.is(i, j, f - 1) && !self.is(i, j, f) }
    fn body(&mut self) {
        for k in 0..4 { for p in 0..=self.planes(k) {
            for up in [true, false] {
            let mut going: Vec<(i64, i64, i64)> = vec![]; // walls that run on: bays, first floor
            for f in self.hz..=self.n {
                let now = if f < self.n { self.runs(k, p, |s, i, j| s.is(i, j, f) && s.up(i, j, f) == up && s.open(k, i, j, f)) } else { vec![] };
                for g in going.clone() { if !now.contains(&(g.0, g.1)) || f == self.fb { self.wall(k, p, g.0, g.1, g.2, f, up); going.retain(|q| *q != g) } }
                for (a, b) in now { if !going.iter().any(|g| (g.0, g.1) == (a, b)) { going.push((a, b, f)) } }
            }
            }
            for f in self.fb..=self.n { for (a, b) in self.runs(k, p, |s, i, j| s.deck(i, j, f) && s.open(k, i, j, f - 1)) { self.rim(k, p, a, b, f) } }
        } }
        self.posts();
    }
    /// One wall, bays a to b, floors f0 to f1. An upright one is ruled by fins that run from terrace to terrace, a layered
    /// one by pale floor edges that go round its corners; in the valley these are ledges with a hedge.
    #[allow(clippy::too_many_arguments)]
    fn wall(&mut self, k: usize, p: i64, a: i64, b: i64, f0: i64, f1: i64, up: bool) {
        let (s, _, w) = self.plane(k, p);
        let (u0, u1, z0, z1) = (a as f64 * w, b as f64 * w, f0 as f64 * FL, f1 as f64 * FL);
        let base = f0 < self.fb;
        let valley = self.shape == 2 && b - a > 1 && k < 2 && p != if k == 0 { 0 } else { self.nx };
        // how far a floor edge runs on past the wall's ends, to close an outer corner
        let past = |me: &S, u: i64, f: i64| { let (i, j) = me.cell(k, p, u); !me.is(i, j, f) && !me.is(i + STEP[k].0, j + STEP[k].1, f) };
        let ends = |me: &S, f: i64| {
            let e = |yes: bool| if yes && k % 2 == 0 { EDGE } else { 0.0 };
            (e(past(me, a - 1, f)), e(past(me, b, f)))
        };
        if self.m.l == 2 {
            let close = |yes: bool| if yes { 0.10 } else { 0.0 }; // the flat walls meet at the corners without the posts
            let (c0, c1) = (close(past(self, a - 1, f0)), close(past(self, b, f0)));
            self.sq(&s, if base { "Base~" } else { match (up, k == 0) { (true, true) => "Front~", (true, _) => "Side~", (_, true) => "FrontL~", _ => "SideL~" } }, u0 - c0, u1 + c1, 0.10, z0, z1);
            if base { return }
            let mut t = f0;
            while t < f1 { let mut e = t; while e < f1 && self.tech.contains(&e) { e += 1 } if e > t { self.sq(&s, "Tech~", u0, u1, 0.14, t as f64 * FL, e as f64 * FL) } t = e + 1 }
            for f in f0..f1 { if (f - self.fb) % self.st == 0 && !up {
                let z = f as f64 * FL;
                if valley && f > f0 { self.ledge(&s, k, u0, u1, z, f, w); continue }
                let (e0, e1) = ends(self, f);
                // on the largest ones only its face, so much higher as its top would show
                let thin = self.n > 45 || self.big;
                self.bar(&s, "Edge", u0 - e0, u1 + e1, 0.0, EDGE, z - 0.42, z + if thin { 0.56 } else { 0.30 }, if thin { "bklrt" } else { "bk" })
            } }
            return
        }
        self.glass(&s, "Glass", u0, u1, 0.0, z0, z1);
        let low = z1 < 40.0 && self.m.near(); // from the street the undersides show
        let skip = if low { "klr" } else { "bklr" };
        for f in f0..f1 {
            let z = f as f64 * FL;
            if base { // windows two floors high between stone piers
                if (f - f0) % 2 == 0 { self.bar(&s, "Stone", u0, u1, 0.0, 0.20, z - if f == f0 { 0.0 } else { 0.50 }, z + 0.35, skip) } else { self.bar(&s, "Metal", u0, u1, 0.0, 0.10, z - 0.42, z + 0.22, skip) }
                continue
            }
            if self.tech.contains(&f) { continue }
            let (i, j) = self.cell(k, p, a);
            let hung = f == f0 && !self.is(i, j, f - 1); // over an open garden
            let after = self.tech.contains(&(f - 1));
            let main = hung || after || f == self.fb || !up && (f - self.fb) % self.st == 0;
            if main && !up && valley && !after && f > f0 { self.ledge(&s, k, u0, u1, z, f, w); continue }
            let dn = if f == f0 && !hung { 0.0 } else if main { 0.42 } else { 0.26 };
            let (e0, e1) = if main && !up { ends(self, f) } else { (0.0, 0.0) };
            self.bar(&s, if main { "Edge" } else if up { "Sill" } else { "Band" }, u0 - e0, u1 + e1, 0.0, if main { EDGE } else { 0.12 }, z - dn, z + if main { 0.30 } else { 0.16 }, if e0 + e1 > 0.0 { if low { "k" } else { "bk" } } else { skip });
        }
        if base { return }
        // the louvred floors: tall dark panels between the fins, a pale edge over and under them
        let mut t = f0;
        while t < f1 {
            if !self.tech.contains(&t) { t += 1; continue }
            let mut e = t;
            while e < f1 && self.tech.contains(&e) { e += 1 }
            let (za, zb) = (t as f64 * FL, e as f64 * FL);
            self.bar(&s, "Edge", u0, u1, 0.0, EDGE, za - 0.40, za + 0.14, skip);
            for q in a..b { for c in [0.25, 0.75] {
                let (c, h) = (w * (q as f64 + c), w * 0.17);
                self.bar(&s, "Metal", c - h, c + h, 0.0, 0.16, za + 0.14, zb - 0.32, "bkt");
            } }
            t = e;
        }
    }
    /// A ledge on the walls of the valley, with a hedge that hangs over it.
    #[allow(clippy::too_many_arguments)]
    fn ledge(&mut self, s: &Edge, k: usize, u0: f64, u1: f64, z: f64, f: i64, w: f64) {
        // the two walls meet in the inner corner: the south one keeps it
        let u1 = if k == 1 { u1 - LEDGE } else { u1 };
        if u1 - u0 < 1.0 { return }
        self.bar(s, "Edge", u0, u1, 0.0, LEDGE, z - 0.42, z + 0.34, "k");
        let (a, b) = (on(s, u0 + 0.12, 0.10, 0.0), on(s, u1 - 0.12, LEDGE - 0.14, 0.0));
        let r = sorted([a[0], a[1]], [b[0], b[1]]);
        if self.m.l == 2 { return self.flat("Hedge~", r, z + 0.62) }
        if !self.m.near() { // a hedge in lengths of unequal height
            let n = ro((u1 - u0) / 3.2).max(1);
            for i in 0..n {
                let h = 0.40 + 0.55 * Dice::at(u0, i as f64, f as f64 + k as f64 * 0.3).random();
                let (a, b) = (on(s, u0 + 0.12 + (u1 - u0) * i as f64 / n as f64, 0.10, 0.0), on(s, u0 - 0.20 + (u1 - u0) * (i + 1) as f64 / n as f64, LEDGE - 0.14, 0.0));
                self.boxy("Hedge~", sorted([a[0], a[1]], [b[0], b[1]]), z + 0.3, z + h + 0.12, "b")
            }
            return
        }
        self.boxy("Hedge~", r, z + 0.3, z + 0.62, "b"); // a low hedge joins the shrubs, so that they are no row of beads
        let step = if self.big { 2.4 } else { 1.5 };
        let n = ro((u1 - u0) / step).max(1);
        for i in 0..n {
            let mut d = Dice::at(u0 + w, i as f64, f as f64 * 7.0 + k as f64);
            if d.random() < 0.12 { continue }
            let p = on(s, u0 + (u1 - u0) * (i as f64 + 0.3 + 0.4 * d.random()) / n as f64, 0.52, z + 0.34);
            self.bush(p[0], p[1], p[2], 0.55 + 0.25 * d.random(), 0.55 + 0.5 * d.random());
        }
    }
    /// The pale coping round a terrace or a roof.
    fn rim(&mut self, k: usize, p: i64, a: i64, b: i64, f: i64) {
        let (s, _, w) = self.plane(k, p);
        let z = f as f64 * FL;
        let top = f == self.n;
        let h = if top { CROWN } else { RAIL };
        let past = |u: i64, me: &S| { let (i, j) = me.cell(k, p, u); !me.is(i, j, f - 1) && !me.is(i + STEP[k].0, j + STEP[k].1, f - 1) };
        let e = |yes: bool| if yes && k % 2 == 0 { RIM } else { 0.0 };
        let (e0, e1) = (e(past(a - 1, self)), e(past(b, self)));
        let mat = if f == self.fb { "Stone" } else { "Edge" };
        self.bar(&s, mat, a as f64 * w - e0, b as f64 * w + e1, -0.18, RIM, z - if top { 0.90 } else { 0.62 }, z + h, if self.m.near() { "" } else { "b" });
        if top || !self.m.near() { return }
        // a slim rail on it
        let (u0, u1) = (a as f64 * w, b as f64 * w);
        self.bar(&s, "Metal", u0 + 0.1, u1 - 0.1, 0.08, 0.14, z + h + 0.30, z + h + 0.36, "");
        for i in 0..=2 * (b - a) { let u = cl(u0 + w * i as f64 / 2.0, u0 + 0.12, u1 - 0.12); self.bar(&s, "Metal", u - 0.025, u + 0.025, 0.09, 0.13, z + h, z + h + 0.30, "bt") }
    }
    /// What stands on the corners of the cells: a fin where a wall runs on, a post where it turns, a pier in the base.
    fn posts(&mut self) {
        for i in 0..=self.nx { for j in 0..=self.ny {
            let mask = |s: &S, f: i64| if f < s.hz || f >= s.n { [false; 4] } else { [s.is(i - 1, j - 1, f), s.is(i, j - 1, f), s.is(i, j, f), s.is(i - 1, j, f)] };
            let mut f0 = self.hz;
            while f0 < self.n {
                let q = mask(self, f0);
                let mut f1 = f0 + 1;
                let grain = |s: &S, f: i64| [s.up(i - 1, j - 1, f), s.up(i, j - 1, f), s.up(i, j, f), s.up(i - 1, j, f)];
                let g = grain(self, f0);
                while f1 < self.n && f1 != self.fb && mask(self, f1) == q && grain(self, f1) == g { f1 += 1 }
                self.post(self.x(i), self.y(j), q, mask(self, f1), f0, f1, mask(self, f0 - 1), g);
                f0 = f1;
            }
        } }
    }
    #[allow(clippy::too_many_arguments)]
    fn post(&mut self, x: f64, y: f64, q: [bool; 4], over: [bool; 4], f0: i64, f1: i64, below: [bool; 4], up: [bool; 4]) {
        let n = q.iter().filter(|v| **v).count();
        if n == 0 || n > 2 { return }
        let base = f0 < self.fb;
        let ends = (0..4).any(|c| q[c] && !over[c]); // a terrace or the roof lies on it
        let hung = f0 > self.fb && (0..4).any(|c| q[c] && !below[c]);
        let z0 = f0 as f64 * FL - if hung { 0.34 } else { 0.0 };
        let z1 = f1 as f64 * FL;
        const AT: [V2; 4] = [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]];
        let mat = if base { "Stone" } else { "Fin" };
        if n == 1 || q[0] == q[2] {
            let z1 = z1 + if !ends { 0.0 } else if f1 == self.n { CROWN + 0.05 } else { RAIL + 0.05 };
            for c in 0..4 { if q[c] {
                let o = AT[c];
                // a tall pale corner on the upright wall; on the layered one it keeps back, and the edges go round
                let (e, g) = if base { (0.42, 0.36) } else if up[c] { (0.42, FIN) } else { (0.30, 0.12) };
                let mat = if base || up[c] { mat } else { "Metal" };
                let z1 = if base || up[c] { z1 } else { z1.min(f1 as f64 * FL) };
                self.boxy(mat, sorted([x - o[0] * e, y - o[1] * e], [x + o[0] * g, y + o[1] * g]), z0, z1, if ends { "b" } else { "bt" });
            } }
            return
        }
        // two neighbours: the wall looks away from them
        let o = if q[0] && q[1] { [0.0, 1.0] } else if q[2] && q[3] { [0.0, -1.0] } else if q[1] && q[2] { [-1.0, 0.0] } else { [1.0, 0.0] };
        let z1 = if ends { z1 - 0.45 } else { z1 };
        let mine: Vec<bool> = (0..4).filter(|c| q[*c]).map(|c| up[c]).collect();
        let (g, h) = if base { (0.34, 0.45) } else if mine[0] != mine[1] { (FIN, 0.30) } else if mine[0] { (FIN, 0.17) } else { (0.14, 0.09) };
        let mat = if base || mine[0] || mine[1] { mat } else { "Metal" };
        if self.m.l == 2 && mat == "Metal" { return }
        let d = [-o[1], o[0]];
        let s = Edge { a: [x, y], d, o, l: 1.0 };
        if self.m.l == 2 && base { return self.sq(&s, mat, -h, h, g, z0, z1) }
        self.bar(&s, mat, -h, h, 0.0, g, z0, z1, "bkt");
    }
    /// Cells of one level gathered into rectangles: [first bay across, first back, last + 1, last + 1].
    fn patches(&self, f: impl Fn(i64, i64) -> bool) -> Vec<[i64; 4]> {
        let mut left: Vec<(i64, i64)> = (0..self.ny).flat_map(|j| (0..self.nx).map(move |i| (i, j))).filter(|c| f(c.0, c.1)).collect();
        let mut out = vec![];
        while let Some(&(i0, j0)) = left.first() {
            let has = |i: i64, j: i64| left.contains(&(i, j));
            let grow = |wide: bool| {
                let (mut i1, mut j1) = (i0 + 1, j0 + 1);
                for turn in 0..2 { if (turn == 0) == wide { while (j0..j1).all(|j| has(i1, j)) { i1 += 1 } } else { while (i0..i1).all(|i| has(i, j1)) { j1 += 1 } } }
                [i0, j0, i1, j1]
            };
            let (a, b) = (grow(true), grow(false));
            let size = |q: [i64; 4]| (q[2] - q[0]) * (q[3] - q[1]);
            let q = if size(a) >= size(b) { a } else { b };
            left.retain(|c| !(c.0 >= q[0] && c.0 < q[2] && c.1 >= q[1] && c.1 < q[3]));
            out.push(q);
        }
        out
    }
    fn area_of(&self, q: [i64; 4]) -> R4 { [self.x(q[0]), self.y(q[1]), self.x(q[2]), self.y(q[3])] }
    // ------------------------------------------------------------------------------------------------------ the gardens
    fn gardens(&mut self) {
        for f in self.fb..self.n {
            let z = f as f64 * FL + 0.05;
            for q in self.patches(|i, j| self.deck(i, j, f)) {
                let r = self.area_of(q);
                self.flat("Pave", r, z);
                self.garden(q, f, z);
            }
            // undersides, over an open garden
            for q in self.patches(|i, j| f > self.fb && self.is(i, j, f) && !self.is(i, j, f - 1)) {
                let r = self.area_of(q);
                self.under("Soffit", r, f as f64 * FL - 0.30);
                let mut g = f - 1;
                while g > 0 && !self.is(q[0], q[1], g - 1) { g -= 1 }
                let (za, zb) = (g as f64 * FL, f as f64 * FL - 0.30);
                if self.m.near() { for i in q[0]..q[2] { for j in q[1]..q[3] { let (x, y) = (self.x(i) + self.bx / 2.0, self.y(j) + self.by / 2.0); self.under("Lamp", [x - 0.9, y - 0.1, x + 0.9, y + 0.1], zb - 0.02) } } }
                for i in q[0]..=q[2] { for j in q[1]..=q[3] {
                    if [(i - 1, j - 1), (i, j - 1), (i, j), (i - 1, j)].iter().any(|c| self.is(c.0, c.1, g)) { continue }
                    let e = |v: i64, a: i64, b: i64| if v == a { 0.35 } else if v == b { -0.35 } else { 0.0 };
                    let (x, y) = (self.x(i) + e(i, q[0], q[2]), self.y(j) + e(j, q[1], q[3]));
                    self.boxy("Fin", [x - 0.3, y - 0.3, x + 0.3, y + 0.3], za, zb, "bt");
                } }
            }
        }
    }
    /// The planting of one terrace: a trough behind the coping, trees in it, a deck with a bench on the wall side.
    fn garden(&mut self, q: [i64; 4], f: i64, z: f64) {
        let r = self.area_of(q);
        let cover = { let mut g = f; while g < self.n && !self.is(q[0], q[1], g) { g += 1 } if g < self.n { (g - f) as f64 * FL } else { 99.0 } };
        let tw = cl(self.bx.min(self.by) * 0.33, 0.95, 1.35);
        let mut free = r;
        // the sides open to the air, bay by bay
        let mut kept: Vec<R4> = vec![];
        for k in 0..4 {
            let line: Vec<(i64, i64)> = match k { 0 => (q[0]..q[2]).map(|i| (i, q[1])).collect(), 1 => (q[1]..q[3]).map(|j| (q[2] - 1, j)).collect(), 2 => (q[0]..q[2]).map(|i| (i, q[3] - 1)).collect(), _ => (q[1]..q[3]).map(|j| (q[0], j)).collect() };
            let w = if k % 2 == 0 { self.bx } else { self.by };
            let mut a = 0;
            while a < line.len() {
                if !self.open(k, line[a].0, line[a].1, f - 1) { a += 1; continue }
                let mut b = a;
                while b < line.len() && self.open(k, line[b].0, line[b].1, f - 1) { b += 1 }
                let lo = (if k % 2 == 0 { r[0] } else { r[1] }) + w * a as f64;
                let hi = lo + w * (b - a) as f64;
                let e = 0.20;
                let mut t = match k { 0 => [lo, r[1] + e, hi, r[1] + e + tw], 1 => [r[2] - e - tw, lo, r[2] - e, hi], 2 => [lo, r[3] - e - tw, hi, r[3] - e], _ => [r[0] + e, lo, r[0] + e + tw, hi] };
                // room for the coping of the sides next to it, and no trough across another
                if k % 2 == 0 { for (side, c) in [(3usize, line[a]), (1, line[b - 1])] { if self.open(side, c.0, c.1, f - 1) { if side == 3 { t[0] += e } else { t[2] -= e } } } }
                else { for o in &kept { if o[0] < t[2] && t[0] < o[2] { if (o[1] - t[1]).abs() < 0.5 || (o[1] < t[1] + 1.0 && o[3] > t[1]) { t[1] = t[1].max(o[3]) } if o[3] > t[3] - 1.0 && o[1] < t[3] { t[3] = t[3].min(o[1]) } } } }
                self.planter(t, z, 0.50, 1.05);
                kept.push(t);
                match k { 0 => free[1] = r[1] + e + tw, 1 => free[2] = r[2] - e - tw, 2 => free[3] = r[3] - e - tw, _ => free[0] = r[0] + e + tw }
                // trees stand in the trough, one to a bay or a little less
                let l = hi - lo;
                let c = ro(l / 5.6).max(1);
                let (h, tr) = (4.0f64.min(cover - 1.6), cl(self.bx.min(self.by) * 0.35, 1.0, 1.4));
                for i in 0..c {
                    let mut dice = Dice::at(lo, f as f64, (k as i64 * 97 + i) as f64);
                    let v = lo + l * (i as f64 + 0.32 + 0.36 * dice.random()) / c as f64;
                    let (x, y) = if k % 2 == 0 { (cl(v, t[0] + 0.6, t[2] - 0.6), (t[1] + t[3]) / 2.0) } else { ((t[0] + t[2]) / 2.0, cl(v, t[1] + 0.6, t[3] - 0.6)) };
                    if c > 1 && dice.random() < 0.2 { continue }
                    self.tree(x, y, z + 0.4, h, tr);
                }
                a = b;
            }
        }
        // a door out of the house, in the first wall behind the terrace
        if self.m.near() { 'door: for k in [2usize, 3, 0, 1] { for j in q[1]..q[3] { for i in q[0]..q[2] {
            if !self.is(i + STEP[k].0, j + STEP[k].1, f) { continue }
            let at = (i + STEP[k].0, j + STEP[k].1);
            let s = sides([self.x(at.0), self.y(at.1), self.x(at.0 + 1), self.y(at.1 + 1)])[(k + 2) % 4];
            self.door(&s, s.l / 2.0, 0.02, z + 0.1, false);
            break 'door
        } } } }
        let i = inset(free, 0.35);
        let (lx, ly) = (i[2] - i[0], i[3] - i[1]);
        if lx.min(ly) < 0.8 { return }
        if q[2] - q[0] >= 2 && q[3] - q[1] >= 2 { return self.lawns(i, z) }
        // the way along the ribbon: a timber deck with a seat
        self.plate("Wood", i, z, z + 0.10);
        if lx.max(ly) < 2.5 { return }
        if lx >= ly { self.bench((i[0] + i[2]) / 2.0, i[3] - 0.35, z + 0.1, 2.4f64.min(lx - 0.6), true) } else { self.bench(i[0] + 0.35, (i[1] + i[3]) / 2.0, z + 0.1, 2.4f64.min(ly - 0.6), false) }
    }
    /// A broad garden: long lawns with trees and timber decks by turns along its longer side.
    fn lawns(&mut self, q: R4, z: f64) { self.lawn(q, z, false) }
    fn lawn(&mut self, q: R4, z: f64, back: bool) {
        let (la, lb) = (q[2] - q[0], q[3] - q[1]);
        let long = la >= lb;
        if la.min(lb) > 15.0 { // a very broad one is two gardens with a way between them, decks across from lawns
            let (x, y) = ((q[0] + q[2]) / 2.0, (q[1] + q[3]) / 2.0);
            let (a, b) = if long { ([q[0], q[1], q[2], y - 0.9], [q[0], y + 0.9, q[2], q[3]]) } else { ([q[0], q[1], x - 0.9, q[3]], [x + 0.9, q[1], q[2], q[3]]) };
            self.lawn(a, z, back);
            return self.lawn(b, z, !back)
        }
        let (len, dep) = if long { (la, lb) } else { (lb, la) };
        if dep < 1.2 || len < 2.0 { return }
        let k = ro(len / cl(dep * 1.3, 9.0, 16.0)).max(1);
        let p = len / k as f64;
        let part = |u: f64, v: f64, a: f64, b: f64| { let (u, v) = if back { (len - v, len - u) } else { (u, v) }; if long { [q[0] + u, q[1] + a, q[0] + v, q[1] + b] } else { [q[0] + a, q[1] + u, q[0] + b, q[1] + v] } };
        for i in 0..k {
            let b0 = p * i as f64;
            let lawn = part(b0, b0 + if p > 4.0 { p * 0.58 } else { p }, 0.0, dep);
            if self.m.l < 2 { self.boxy("Edge", [lawn[0] - 0.14, lawn[1] - 0.14, lawn[2] + 0.14, lawn[3] + 0.14], z, z + 0.16, "b") }
            self.plate("Lawn", lawn, z, z + 0.26);
            let (cx, cy) = ((lawn[0] + lawn[2]) / 2.0, (lawn[1] + lawn[3]) / 2.0);
            let (tu, tv) = (p * 0.17, (dep * 0.5 - 1.5).max(0.0) * 0.6);
            for (u, v) in if p > 5.0 && dep > 4.0 { &[(-1.0, -1.0), (1.0, 1.0)][..] } else { &[(-0.6, 0.0)][..] } { let (u, v) = if long { (u * tu, v * tv) } else { (v * tv, u * tu) }; self.tree(cx + u, cy + v, z + 0.2, 4.4, 1.5) }
            if p > 4.0 {
                let deck = part(b0 + p * 0.58 + 0.6, b0 + p - if i < k - 1 { 0.6 } else { 0.0 }, 0.0, dep);
                self.plate("Wood", deck, z, z + 0.14);
                let (cx, cy) = ((deck[0] + deck[2]) / 2.0, (deck[1] + deck[3]) / 2.0);
                if long { for x in [deck[0] + 0.45, deck[2] - 0.45] { self.bench(x, cy, z + 0.14, (dep - 0.6).min(2.4), false) } }
                else { for y in [deck[1] + 0.45, deck[3] - 0.45] { self.bench(cx, y, z + 0.14, (dep - 0.6).min(2.4), true) } }
            }
        }
    }
    // ------------------------------------------------------------------------------------------------------ the top
    fn top(&mut self) {
        let z = self.n as f64 * FL + 0.05;
        let mut p = self.patches(|i, j| self.is(i, j, self.n - 1));
        for q in &p { let r = self.area_of(*q); self.flat("Roof", r, z) }
        p.sort_by_key(|q| -(q[2] - q[0]) * (q[3] - q[1]));
        let main = if self.shape == 2 { [0, p.iter().map(|q| q[1]).max().unwrap_or(0).max(p.iter().find(|q| q[2] - q[0] > 1).map_or(0, |q| q[1])), self.nx, self.ny] } else { p[0] };
        // on a valley the crown lies along the back, its garden runs on down the west side
        for q in &p { if self.shape == 2 && q[1] < main[1] { let mut r = inset(self.area_of([q[0], q[1], q[2], main[1].min(q[3])]), 0.45); r[3] += 0.45; self.strip(r, z) } }
        self.crown(self.area_of(main), z);
        if self.shape == 3 { self.lantern(main) }
    }
    /// The fins of the high body run on past its roof and carry one pale beam: an open frame round the garden.
    fn lantern(&mut self, q: [i64; 4]) {
        let (z, h) = (self.n as f64 * FL, if self.n > 45 { 5.6 } else { 4.4 });
        let r = self.area_of(q);
        for (k, s) in sides(r).iter().enumerate() {
            let e = if k % 2 == 0 { RIM } else { 0.0 };
            self.bar(s, "Edge", -e, s.l + e, -0.18, RIM, z + h, z + h + 0.7, "");
            let n = if k % 2 == 0 { q[2] - q[0] } else { q[3] - q[1] };
            for i in 0..=n {
                if (i == 0 || i == n) && k % 2 == 1 { continue }
                let c = if i == 0 || i == n { 0.40 } else { 0.17 };
                let u = cl(s.l * i as f64 / n as f64, c - FIN, s.l - c + FIN);
                self.bar(s, "Fin", u - c, u + c, if c > 0.3 { -0.40 } else { -0.10 }, FIN, z + CROWN, z + h, "bt");
            }
        }
    }
    /// The long narrow roofs: a hedge on the outside, a deck, trees.
    fn strip(&mut self, r: R4, z: f64) {
        let (lx, ly) = (r[2] - r[0], r[3] - r[1]);
        if lx.min(ly) < 1.2 { return }
        self.flat("Pave", r, z + 0.02);
        let t = cl(lx.min(ly) * 0.3, 0.9, 1.5);
        let along_x = lx >= ly;
        let bed = if along_x { [r[0], r[3] - t, r[2], r[3]] } else { [r[0], r[1], r[0] + t, r[3]] };
        self.planter(bed, z + 0.02, 0.5, 1.1);
        let n = ro(lx.max(ly) / 5.0).max(1);
        for i in 0..n { let v = (i as f64 + 0.5) / n as f64; let (x, y) = if along_x { (r[0] + lx * v, r[3] - t / 2.0) } else { (r[0] + t / 2.0, r[1] + ly * v) }; self.tree(x, y, z + 0.4, 4.2, 1.45) }
        let rest = if along_x { [r[0] + 0.3, r[1] + 0.3, r[2] - 0.3, r[3] - t - 0.5] } else { [r[0] + t + 0.5, r[1] + 0.3, r[2] - 0.3, r[3] - 0.3] };
        if (rest[2] - rest[0]).min(rest[3] - rest[1]) > 1.2 { self.lawns(rest, z + 0.02) }
    }
    /// The end of the ribbon: at the back a screen of fins with the cooling towers in it, before it a glazed pavilion with
    /// a green roof, then the garden (or the game's own rooftop, where there is room for one).
    fn crown(&mut self, r: R4, z: f64) {
        let q = inset(r, 0.45);
        let (w, d) = (q[2] - q[0], q[3] - q[1]);
        let long = w > d * 1.25; // the crown stands at the west end of a wide roof, else along the back
        let (len, dep) = if long { (w, d) } else { (d, w) };
        let part = |a: f64, b: f64, c: f64, e: f64| if long { [q[0] + a, q[1] + c, q[0] + b, q[1] + e] } else { [q[0] + c, q[3] - b, q[0] + e, q[3] - a] };
        let plant = cl(len * 0.24, 2.4, 7.0);
        let hall = cl(len * 0.20, 2.2, 5.5);
        let sc = part(0.0, plant, 0.0, dep);
        let h = if self.n > 45 { 6.4 } else { 5.2 };
        self.boxy("Metal", inset(sc, 0.32), z, z + h - 0.9, "bt");
        self.flat("Louvre", inset(sc, 0.32), z + h - 2.2);
        for s in sides(inset(sc, 0.32)) { let t = Edge { a: [s.a[0] + s.d[0] * s.l, s.a[1] + s.d[1] * s.l], d: [-s.d[0], -s.d[1]], o: [-s.o[0], -s.o[1]], l: s.l }; self.sq(&t, "Metal", 0.0, s.l, 0.0, z + h - 2.2, z + h - 0.9) }
        for (k, s) in sides(sc).iter().enumerate() {
            let c = if k % 2 == 1 { 0.42 } else { 0.0 };
            self.bar(s, "Edge", c, s.l - c, -0.42, 0.0, z + h - 0.9, z + h, "");
            let n = ro(s.l / if self.big { 1.5 } else { 1.15 }).max(2);
            for i in 0..=n { let u = cl(s.l * i as f64 / n as f64, 0.16, s.l - 0.16); self.bar(s, "Fin", u - 0.16, u + 0.16, -0.36, -0.02, z, z + h - 0.9, "bt") }
        }
        // cooling towers
        let i = inset(sc, 0.8);
        let (lx, ly) = (i[2] - i[0], i[3] - i[1]);
        let rr = cl(lx.min(ly) * 0.40, 0.6, 1.9);
        let n = ro(lx.max(ly) / (rr * 2.9)).clamp(1, 5);
        for c in 0..n {
            let v = (c as f64 + 0.5) / n as f64;
            let (x, y) = if lx >= ly { (i[0] + lx * v, (i[1] + i[3]) / 2.0) } else { ((i[0] + i[2]) / 2.0, i[1] + ly * v) };
            let zt = z + h - 0.75;
            let k = self.m.pick(14, 10, 8);
            self.m.prism("Metal", &ngon(x, y, rr, k, 0.5), z + h - 2.2, zt, Some("Fin"), None);
            self.m.prism("Metal", &ngon(x, y, rr * 0.86, k, 0.5), zt, zt + 0.02, Some("Louvre"), None);
            if self.m.near() { for a in 0..3 { let t = PI * a as f64 / 3.0; self.m.obox("Metal", [x, y, zt + 0.03], [t.cos(), t.sin(), 0.0], [-t.sin(), t.cos(), 0.0], [0.0, 0.0, 1.0], rr * 1.5, 0.22, 0.05, "b") } }
        }
        // the pavilion
        let pv = part(plant + 0.05, plant + hall, dep * 0.10, dep * 0.90);
        let ph = 3.7;
        self.boxy("Pane", inset(pv, 0.5), z, z + ph, "bt");
        for s in sides(inset(pv, 0.5)) {
            let n = ro(s.l / 1.7).max(1);
            for i in 0..=n { let u = cl(s.l * i as f64 / n as f64, 0.08, s.l - 0.08); self.bar(&s, "Fin", u - 0.08, u + 0.08, 0.0, 0.14, z, z + ph, "bkt") }
            self.bar(&s, "Fin", 0.0, s.l, 0.0, 0.10, z, z + 0.3, "bk");
        }
        self.boxy("Edge", pv, z + ph, z + ph + 0.45, "");
        self.boxy("Lawn", inset(pv, 0.45), z + ph + 0.45, z + ph + 0.62, "b");
        // the garden
        let g = part(plant + hall + 0.4, len, 0.0, dep);
        let free = part(plant + hall + 0.5, len - 0.1, 0.1, dep - 0.1);
        if (free[2] - free[0]).min(free[3] - free[1]) >= 9.0 { self.info.trays.push(Tray { x0: free[0], y0: free[1], x1: free[2], y1: free[3], z: z + 0.01 }); return }
        self.flat("Pave", g, z + 0.02);
        let t = cl((g[2] - g[0]).min(g[3] - g[1]) * 0.2, 0.8, 1.4);
        self.planter([g[0], g[1], g[2], g[1] + t], z + 0.02, 0.6, 1.3);
        self.planter([g[2] - t, g[1] + t, g[2], g[3]], z + 0.02, 0.6, 1.3);
        let n = ro((g[2] - g[0]) / 4.5).max(1);
        for i in 0..n { self.tree(g[0] + (g[2] - g[0]) * (i as f64 + 0.5) / n as f64, g[1] + t / 2.0, z + 0.5, 4.0, 1.4) }
        self.lawns([g[0] + 0.4, g[1] + t + 0.5, g[2] - t - 0.5, g[3] - 0.2], z + 0.02);
    }
}

// ----------------------------------------------------------------------------------------------------------- the ground
impl S<'_> {
    fn base(&mut self) {
        let (x, y) = (self.w / 2.0, self.d / 2.0);
        self.boxy("Pave", [-x, -y, x, y], 0.0, self.pz, "b");
        self.info.pave = self.pz;
        let (zh, r) = (self.hz as f64 * FL, self.r);
        self.under("Soffit", r, zh - 0.7);
        for (k, s) in sides(r).iter().enumerate() {
            let e = if k % 2 == 0 { 0.38 } else { 0.0 };
            self.bar(s, "Stone", -e, s.l + e, -0.5, 0.38, zh - 0.95, zh + 0.36, "k");
            let n = if k % 2 == 0 { self.nx } else { self.ny };
            for i in 0..=n { // columns, a corner one shared by its two sides
                if (i == 0 || i == n) && k % 2 == 1 { continue }
                let u = cl(s.l * i as f64 / n as f64, 0.10, s.l - 0.10);
                self.bar(s, "Stone", u - 0.42, u + 0.42, -0.52, 0.32, self.pz, zh - 0.95, if self.m.l == 2 && i > 0 && i < n { "btk" } else { "bt" });
                if self.m.near() { self.bar(s, "Box", u - 0.50, u + 0.50, -0.58, 0.40, self.pz, self.pz + 0.35, "b") }
            }
        }
        match self.ground { 1 => self.lobby(), 2 => self.shops(), _ => self.steps() }
    }
    /// the bay of the south front that has the way in: the middle one, or the first past `from`
    fn way(&self) -> i64 { (self.nx - 1) / 2 }
    /// A pair of glass doors in a pale frame that stands out from a pane at o.
    fn door(&mut self, s: &Edge, c: f64, o: f64, z: f64, main: bool) {
        if self.m.l == 2 { return }
        let (w, h) = if main { (1.25, 2.9) } else { (0.95, 2.6) };
        self.glass(s, "Shop", c - w, c + w, o + 0.16, z + 0.04, z + h);
        let frame = if main { "Edge" } else { "Metal" };
        for t in [-w - 0.14, w] { self.bar(s, frame, c + t, c + t + 0.14, o - 0.05, o + 0.36, z, z + h, "bt") }
        self.bar(s, frame, c - w - 0.14, c + w + 0.14, o - 0.05, o + 0.36, z + h, z + h + 0.16, "");
        if !self.m.near() { return }
        self.bar(s, "Metal", c - 0.05, c + 0.05, o + 0.14, o + 0.24, z, z + h, "bkt");
        for t in [-0.16, 0.16] { self.bar(s, "Edge", c + t - 0.03, c + t + 0.03, o + 0.22, o + 0.32, z + 0.7, z + 1.9, "") }
        self.bar(s, "Metal", c - w, c + w, o + 0.4, o + 1.3, z, z + 0.02, "bk"); // the mat
    }
    fn enter(&mut self, s: &Edge, u: f64, o: f64, first: bool) { let p = on(s, u, o, 0.0); if first { self.info.doors.insert(0, [p[0], p[1]]) } else { self.info.doors.push([p[0], p[1]]) } }
    /// A tall clear hall behind the columns: pale mullions, a lit room of timber ribs round the lifts. `gap`: the front
    /// has a way in at these places (side, middle of the door).
    fn hall(&mut self, h: R4, doors: &[(usize, f64)], blank: &[usize]) {
        let (z, zt) = (self.pz, self.hz as f64 * FL - 0.70);
        if self.m.l == 2 { for (k, s) in sides(h).iter().enumerate() { if !blank.contains(&k) { self.sq(s, "Hall~", 0.0, s.l, 0.0, z, zt) } } return }
        let k = (h[2] - h[0]).min(h[3] - h[1]);
        let c = inset(h, cl(k * 0.26, 1.2, 3.4));
        self.flat("Stone", h, z + 0.015);
        for s in sides(c) {
            self.sq(&s, "Lobby", 0.0, s.l, 0.0, z, zt);
            if !self.m.near() { continue }
            let n = ro(s.l / 0.9).max(3);
            for i in 0..=n { let u = cl(s.l * i as f64 / n as f64, 0.1, s.l - 0.1); self.bar(&s, "Wood", u - 0.1, u + 0.1, 0.0, 0.16, z, zt, "bkt") }
            self.bar(&s, "Stone", 0.0, s.l, 0.0, 0.22, z + 2.7, z + 2.95, "k");
            for t in [0.3, 0.7] { let u = s.l * t; self.bar(&s, "Metal", u - 0.55, u + 0.55, 0.0, 0.20, z, z + 2.4, "bk") } // lift doors
        }
        for (k, s) in sides(h).iter().enumerate() {
            let w = if k % 2 == 0 { self.bx } else { self.by };
            let mut us: Vec<f64> = vec![0.07, s.l - 0.07];
            let off = if k % 2 == 0 { h[0] - self.r[0] } else { h[1] - self.r[1] };
            let mut u = w / 2.0;
            while u < off + s.l { if u - off > 0.6 && u - off < s.l - 0.6 { us.push(u - off) } u += w / 2.0 }
            let way = |u: f64| doors.iter().any(|d| d.0 == k && (u - d.1).abs() < 1.38);
            for u in us { if way(u) { self.bar(s, "Fin", u - 0.07, u + 0.07, -0.12, 0.12, z + 3.06, zt, "") } else { self.bar(s, "Fin", u - 0.07, u + 0.07, -0.12, 0.12, z, zt, "bt") } }
            for d in doors { if d.0 == k { self.door(s, d.1, 0.0, z, true) } }
            let mut a = 0.0;
            for d in doors.iter().filter(|d| d.0 == k).map(|d| (d.1 - 1.39, d.1 + 1.39)).chain([(s.l, s.l)]) { self.bar(s, "Stone", a, d.0, -0.10, 0.10, z, z + 0.25, ""); a = d.1 }
            self.bar(s, "Fin", 0.0, s.l, -0.10, 0.10, z + 3.06, z + 3.22, "");
            if self.m.near() { self.under("Lamp", { let (a, b) = (on(s, 0.6, -0.5, 0.0), on(s, s.l - 0.6, -0.7, 0.0)); sorted([a[0], a[1]], [b[0], b[1]]) }, zt - 0.01) }
        }
        // a counter and a seat in the hall, south of the lifts
        let y = (h[1] + c[1]) / 2.0;
        if self.m.near() && c[1] - h[1] > 1.6 { for (x, l, m) in [(c[0] + (c[2] - c[0]) * 0.22, 1.1, "Box"), (c[2] - (c[2] - c[0]) * 0.2, 0.9, "Accent")] { self.boxy(m, [x - l, y - 0.05, x + l, y + 0.55], z, z + if m == "Box" { 1.05 } else { 0.45 }, "b") } }
    }
    /// A thin pale plate over the way in, from the hall out past the columns.
    fn canopy(&mut self, s: &Edge, u0: f64, u1: f64, o0: f64, o1: f64, z: f64) {
        self.bar(s, "Edge", u0, u1, o0, o1, z, z + 0.26, "k");
        if o1 - o0 > 1.0 && u1 - u0 > 1.5 { let (a, b) = (on(s, u0 + 0.22, o0 + 0.1, 0.0), on(s, u1 - 0.22, o1 - 0.22, 0.0)); self.flat("Canopy", sorted([a[0], a[1]], [b[0], b[1]]), z + 0.275) }
        if self.m.near() {
            self.bar(s, "Lamp", u0 + 0.25, u1 - 0.25, o0 + 0.3, o1 - 0.3, z - 0.03, z - 0.005, "t");
            self.sq(s, "Lamp", u0 + 0.1, u1 - 0.1, o1 + 0.012, z + 0.06, z + 0.13);
        }
    }
    fn lamps(&mut self, pts: &[V2]) {
        if !self.m.near() { return }
        let z = self.pz;
        for &[x, y] in pts { self.m.bx("Metal", x - 0.09, y - 0.09, z, x + 0.09, y + 0.09, z + 0.95, "bt"); self.m.bx("Lamp", x - 0.12, y - 0.12, z + 0.95, x + 0.12, y + 0.12, z + 1.15, "b") }
    }
    /// a tree in the paving, in a low round of shrubs one can sit on
    fn street_tree(&mut self, x: f64, y: f64, h: f64, r: f64) {
        let e = 0.85;
        self.planter([x - e, y - e, x + e, y + e], self.pz, 0.45, 0.45);
        self.tree(x, y, self.pz + 0.3, h, r);
    }
    fn lobby(&mut self) {
        let (r, z) = (self.r, self.pz);
        let g = cl((r[2] - r[0]).min(r[3] - r[1]) * 0.09, 1.1, 2.4);
        let h = inset(r, g);
        let c = self.x(self.way()) + self.bx / 2.0;
        let e = self.y(self.ny / 3) + self.by / 2.0; // the side door
        self.hall(h, &[(0, c - h[0]), (1, e - h[1])], &[]);
        let s = sides(r);
        self.enter(&s[0], c - r[0], -g + 0.4, true);
        self.enter(&s[1], e - r[1], -g + 0.4, false);
        let (y0, half) = (-self.d / 2.0, self.bx / 2.0 - 0.46);
        let out = (r[1] - y0 - 0.5).min(3.4);
        self.canopy(&s[0], c - r[0] - half, c - r[0] + half, -g + 0.02, 0.30, z + 3.35);
        self.canopy(&s[0], c - r[0] - self.bx / 2.0 - 0.9, c - r[0] + self.bx / 2.0 + 0.9, 0.33, out, z + 3.35);
        self.canopy(&s[1], e - r[1] - self.by / 2.0 + 0.46, e - r[1] + self.by / 2.0 - 0.46, -g + 0.02, 1.2, z + 3.35);
        // trees in the paving in front of the columns, a way left open to the door
        let ty = y0 + cl((r[1] - y0) * 0.42, 1.15, 2.2);
        let clear = self.bx / 2.0 + 2.1;
        for (a, b) in [(-self.w / 2.0 + 1.0, c - clear), (c + clear, self.w / 2.0 - 1.0)] {
            if b - a < 1.7 { continue }
            let n = ro((b - a) / 5.4).max(1);
            for i in 0..n {
                let x = a + (b - a) * (i as f64 + 0.5) / n as f64;
                self.street_tree(x, ty, 5.6, 1.5);
                if i + 1 < n { self.bench(x + (b - a) / n as f64 / 2.0, ty, z, 2.0, true) }
            }
        }
        self.lamps(&[[c - clear + 0.7, y0 + 0.8], [c + clear - 0.7, y0 + 0.8]]);
        if self.m.near() { for i in 0..=self.nx { let x = self.x(i); self.flat("Box", [x - 0.08, y0 + 0.3, x + 0.08, r[1] - 0.6], z + 0.012) } }
    }
    /// Shop fronts between the columns, two bays to a shop, under one deep pale canopy that carries the boards.
    fn shops(&mut self) {
        let (r, z, zt) = (self.r, self.pz, self.hz as f64 * FL - 0.70);
        let g = 0.58; // the shop windows stand right behind the columns, so that they show from along the street too
        let zc = 3.55;
        let way = self.way();
        for (k, s) in sides(r).iter().enumerate() {
            let (n, w) = if k % 2 == 0 { (self.nx, self.bx) } else { (self.ny, self.by) };
            let street = k < 2;
            let mut dice = Dice::at(self.w, k as f64, self.d);
            for i in 0..n {
                let (u0, u1) = (w * i as f64 + if i == 0 { g } else { 0.42 }, w * (i + 1) as f64 - if i == n - 1 { g } else { 0.42 });
                let c = w * (i as f64 + 0.5);
                if self.m.l == 2 { self.sq(s, "Hall~", w * i as f64, w * (i + 1) as f64, -g, z, zt); continue }
                let lobby = k == 0 && i == way;
                if lobby {
                    // a lit hall set back, in a stone frame
                    self.sq(s, "Lobby", u0, u1, -g, z, zt);
                    for q in 0..5 { let u = u0 + (u1 - u0) * (q as f64 + 0.5) / 5.0; if self.m.near() { self.bar(s, "Wood", u - 0.08, u + 0.08, -g, -g + 0.12, z + 3.1, zt, "bkt") } }
                    self.door(s, c, -g, z, true);
                    self.enter(s, c, -g + 0.4, true);
                    continue
                }
                self.glass(s, "Shop", u0, u1, -g, z + 0.45, zt);
                self.bar(s, if street { "Stone" } else { "Box" }, u0, u1, -g - 0.05, -g + 0.16, z, z + 0.45, "bk");
                self.bar(s, "Fin", u0, u1, -g, -g + 0.14, z + 2.95, z + 3.1, "k");
                for t in [1.0, 2.0] { let u = u0 + (u1 - u0) * t / 3.0; if self.m.near() { self.bar(s, "Fin", u - 0.05, u + 0.05, -g, -g + 0.12, z + 0.45, zt, "bkt") } }
                if !street { if i == n / 2 { self.door(s, c, -g, z, false) } continue }
                // which end of its shop has the door
                let odd = if k == 0 && i > way { i - way - 1 } else { i } % 2;
                if odd == 0 { let u = u0 + 1.25; self.door(s, u.min(c), -g + 0.02, z, false); self.enter(s, u.min(c), -g + 0.4, false) }
                if self.m.near() {
                    // things in the window, lit from above
                    self.sq(s, "Lamp", u0 + 0.1, u1 - 0.1, -g + 0.05, z + 2.72, z + 2.9);
                    let from = if odd == 0 { u0 + 2.45 } else { u0 + 0.3 };
                    let mut u = from;
                    while u + 0.5 < u1 - 0.2 { let h = 0.35 + 0.75 * dice.random(); let l = 0.3 + 0.35 * dice.random(); let m = ["Accent", "Sign", "Wood", "Lobby"][(dice.random() * 4.0) as usize]; self.sq(s, m, u, u + l, -g + 0.03, z + 0.5, z + 0.5 + h); u += l + 0.35 }
                }
            }
            if !street { continue }
            // the canopy: deep over the street in front, less at the side
            let out = if k == 0 { 1.45 } else { 1.05 };
            let (a, b) = if k == 0 { (0.0, s.l + 1.05) } else { (0.0, s.l) };
            self.bar(s, "Edge", a, b, 0.33, out, zc, zc + 0.95, "bk");
            self.bar(s, "Soffit", a, b, 0.33, out, zc - 0.02, zc, "tkflr");
            { let (p, q) = (on(s, a + 0.2, 0.36, 0.0), on(s, b - 0.2, out - 0.2, 0.0)); self.flat("Canopy", sorted([p[0], p[1]], [q[0], q[1]]), zc + 0.965) }
            for i in 0..n { let (u0, u1) = (w * i as f64 + 0.42, w * (i + 1) as f64 - 0.42); self.bar(s, "Edge", u0, u1, -g + 0.02, 0.33, zc + 0.2, zc + 0.5, "klr"); if self.m.near() { let u = w * (i as f64 + 0.5); self.bar(s, "Lamp", u - 1.0, u + 1.0, 0.55, 0.8, zc - 0.06, zc - 0.025, "t") } }
            // blank boards on its face, one to a shop, in two quiet colours by turns
            let mut i = 0;
            while i < n {
                if k == 0 && i == way { let c = w * (i as f64 + 0.5); self.sq(s, "Lamp", c - 1.2, c + 1.2, out + 0.012, zc + 0.10, zc + 0.20); i += 1; continue }
                let j = if i + 1 < n && !(k == 0 && i + 1 == way) { i + 2 } else { i + 1 };
                let (u0, u1) = (w * i as f64 + 0.5, w * j as f64 - 0.5);
                self.bar(s, if dice.random() < 0.55 { "Accent" } else { "Metal" }, u0, u1, out, out + 0.07, zc + 0.14, zc + 0.81, "k");
                let c = on(s, (u0 + u1) / 2.0, out + 0.07, zc + 0.475);
                self.info.boards.push(Board { x: c[0], y: c[1], z: c[2], face: s.o[1].atan2(s.o[0]), w: u1 - u0, h: 0.67 });
                i = j;
            }
        }
        let i = inset(r, g);
        self.boxy("Metal", inset(i, 0.3), z, zt, "bt");
        for s in sides(i) { self.sq(&s, "Metal", 0.0, s.l, -0.06, z, zt) }
    }
    /// The ribbon comes down to the street: broad planted steps along the front, a stair behind them up to a garden on the
    /// second floor, right under the first terrace. The valley's garden lies at the other end, so there they climb east.
    fn steps(&mut self) {
        let (r, z) = (self.r, self.pz);
        let g = cl((r[2] - r[0]).min(r[3] - r[1]) * 0.09, 1.1, 2.4);
        let h = inset(r, g);
        let east = self.shape == 2;
        // along the front from the high end: 0 there, w at the low one
        let edge = self.w / 2.0 - 0.3;
        let px = move |t: f64| if east { edge - t } else { t - edge };
        let (y0, y1) = (-self.d / 2.0 + 0.3, r[1] - 0.42);
        let dep = y1 - y0;
        let bay = if east { self.nx - 1 } else { 0 };
        let doorbay = bay + if east { -(self.nx - 1 - (self.nx > 5) as i64) } else { self.nx - 1 - (self.nx > 5) as i64 };
        let c = self.x(doorbay) + self.bx / 2.0;
        let e = self.y(self.ny / 3) + self.by / 2.0;
        self.hall(h, &[(0, c - h[0]), (1, e - h[1])], &[]);
        let s = sides(r);
        self.enter(&s[0], c - r[0], -g + 0.4, true);
        self.enter(&s[1], e - r[1], -g + 0.4, false);
        self.canopy(&s[0], c - r[0] - self.bx / 2.0 + 0.46, c - r[0] + self.bx / 2.0 - 0.46, -g + 0.02, 0.30, z + 3.35);
        self.canopy(&s[0], c - r[0] - self.bx / 2.0 - 0.4, c - r[0] + self.bx / 2.0 + 0.4, 0.33, (dep * 0.55).min(2.6), z + 3.35);
        self.canopy(&s[1], e - r[1] - self.by / 2.0 + 0.46, e - r[1] + self.by / 2.0 - 0.46, -g + 0.02, 1.2, z + 3.35);
        let land = self.bx + 0.2; // the garden at the top, one bay long
        let run = (px(0.0) - c).abs() - self.bx / 2.0 - 0.9 - land;
        if run < 2.0 { return }
        let up = if run * 0.56 > 2.0 * FL { 2.0 * FL } else { (run * 0.56).max(1.6) };
        let top = z + up;
        let lane = cl(dep * 0.36, 1.25, 2.3); // the stair, next to the columns
        let ym = y1 - lane;
        let span = move |a: f64, b: f64, y0: f64, y1: f64| sorted([px(a), y0], [px(b), y1]);
        // the stair
        let n = if self.m.near() { ro(up / 0.17).max(4) } else { self.m.pick(0, 8, 4) };
        for i in 0..n {
            let (a, b) = (land + run * i as f64 / n as f64, land + run * (i + 1) as f64 / n as f64);
            self.boxy("Pave", span(a, b, ym + 0.02, y1), z, top - up * (i + 1) as f64 / (n + 1) as f64, "b");
        }
        // two ranks of planted boxes before it, the front one half as high
        let yf = y0 + (ym - y0) * 0.46;
        let k = ro(run / 2.9).max(2);
        for i in 0..k {
            let (a, b) = (land + run * i as f64 / k as f64, land + run * (i + 1) as f64 / k as f64);
            let zb = (top - up * i as f64 / k as f64 - up / k as f64 * 0.55).max(z + 0.75);
            self.bed(span(a, b, yf, ym), z, zb, 1.0);
            let zf = z + ((zb - z) * 0.5).max(0.45);
            if i % 3 == 1 { // a seat in the front rank
                self.boxy("Box", span(a, b, y0, yf), z, z + 0.42, "b");
                self.boxy("Wood", inset(span(a, b, y0, yf), 0.12), z + 0.42, z + 0.52, "b");
                if self.m.l < 2 { self.sq(&sides(span(a, b, yf, ym))[0], "Box", 0.0, 0.05, 0.01, z, z) }
            } else { self.bed(span(a, b, y0, yf), z, zf, 0.8) }
            let q = span(a, b, yf, ym);
            if i % 2 == 0 { self.tree((q[0] + q[2]) / 2.0, (q[1] + q[3]) / 2.0, zb, 3.9, cl((ym - yf) * 0.7, 1.0, 1.4)) }
        }
        // the garden at the top, with a small cafe under it that opens to the street
        let l = span(0.0, land, y0 + 0.0, y1);
        self.boxy("Stone", l, z, top - 0.02, "bt");
        self.flat("Pave", l, top);
        let s = sides(l);
        for (k, s) in s.iter().enumerate() {
            if k == 2 || (k == 1) == !east && k % 2 == 1 { continue }
            let q = if k % 2 == 1 { 0.0 } else { 0.10 };
            self.bar(s, "Stone", -q, s.l + q, -0.18, 0.10, top - 0.42, top + 0.85, "");
        }
        if up > 3.0 {
            let (s, m) = (s[0], land / 2.0);
            let hh = (up - 1.3).min(4.6);
            self.glass(&s, "Shop", 0.55, land - 0.55, 0.03, z + 0.05, z + hh);
            for u in [0.45, land - 0.55] { self.bar(&s, "Edge", u, u + 0.12, 0.0, 0.16, z, z + hh, "bk") }
            self.bar(&s, "Edge", 0.45, land - 0.43, 0.0, 0.16, z + hh, z + hh + 0.14, "k");
            self.door(&s, m, 0.02, z, false);
            self.enter(&s, m, 0.3, false);
            self.bar(&s, "Accent", 0.55, land - 0.55, 0.0, 1.05, z + hh + 0.18, z + hh + 0.30, "k");
        } else { self.bar(&s[0], "Hedge~", 0.45, land - 0.45, 0.0, 0.16, z + 0.1, top - 0.6, "k") } // too low for a room: ivy
        if up > 3.0 { // it looks round the corner as well
            let (s, hh) = (s[if east { 1 } else { 3 }], (up - 1.3).min(4.6));
            let (a, b) = (0.55, s.l - 0.7);
            self.glass(&s, "Shop", a, b, 0.03, z + 0.45, z + hh);
            for u in [a - 0.1, (a + b) / 2.0 - 0.06, b] { self.bar(&s, "Edge", u, u + 0.12, 0.0, 0.16, z + 0.45, z + hh, "bk") }
            self.bar(&s, "Edge", a - 0.1, b + 0.12, 0.0, 0.16, z + hh, z + hh + 0.14, "k");
            self.bar(&s, "Edge", a - 0.1, b + 0.12, 0.0, 0.20, z + 0.33, z + 0.45, "k");
        }
        let edge = if east { [l[2] - 0.2 - 1.0, l[1] + 0.25, l[2] - 0.2, l[3] - 1.4] } else { [l[0] + 0.2, l[1] + 0.25, l[0] + 1.2, l[3] - 1.4] };
        self.planter(edge, top, 0.5, 1.1);
        let front = if east { [l[0] + 0.3, l[1] + 0.25, edge[0], l[1] + 1.15] } else { [edge[2], l[1] + 0.25, l[2] - 0.3, l[1] + 1.15] };
        self.planter(front, top, 0.5, 1.0);
        self.tree((edge[0] + edge[2]) / 2.0, l[1] + 0.9, top + 0.4, 4.2, 1.35);
        self.lamps(&[[px(land + run + 0.5), y0 + 0.4]]);
        // the rest of the front: one more tree at the far corner
        let far = px(self.w - 0.6 - 1.1);
        if (far - c).abs() > self.bx / 2.0 + 0.9 { self.street_tree(far, y0 + 1.1, 5.0, 1.4) }
    }
    /// a big box of stone full of shrubs, one step of the garden
    fn bed(&mut self, r: R4, z0: f64, z1: f64, tall: f64) {
        self.boxy("Stone", r, z0, z1, "bt");
        // a coping with a shadow under it, so that every step of the garden shows from the street
        if self.m.near() { let s = sides(r); self.bar(&s[0], "Edge", 0.0, s[0].l, 0.0, 0.07, z1 - 0.16, z1 + 0.01, "k"); for k in [1, 3] { self.bar(&s[k], "Edge", 0.0, s[k].l, 0.0, 0.07, z1 - 0.16, z1 + 0.01, "k") } }
        for s in sides(r) { self.m.quad("Edge", on(&s, 0.0, 0.0, z1), on(&s, s.l, 0.0, z1), on(&s, s.l - 0.2, -0.2, z1), on(&s, 0.2, -0.2, z1)) }
        if self.m.l == 2 { self.flat("Hedge~", inset(r, 0.2), z1 + 0.3) } else { let i = inset(r, 0.2); if self.m.near() { self.flat("Soil", i, z1 - 0.03) } self.shrubs([i[0] + 0.25, i[1], i[2] - 0.25, i[3]], z1 - 0.02, tall) }
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d, n) = (lot.w, lot.d, (lot.floors as i64).max(6));
    m.soft = vec!["Green".into(), "Leaf".into()];
    let fs = match lot.ground { 2 => 0.0, 1 => cl(d * 0.13, 2.4, 6.5), _ => cl(d * 0.17, 3.4, 7.5) };
    let r = [-w / 2.0 + IN, -d / 2.0 + IN + fs, w / 2.0 - IN, d / 2.0 - IN];
    let aim = 3.9 + cl((w.min(d) - 24.0) * 0.02, 0.0, 0.6);
    let (nx, ny) = (ro((r[2] - r[0]) / aim).max(3), ro((r[3] - r[1]) / aim).max(3));
    let fb = if n < 20 { 3 } else if n < 36 { 4 } else if n < 60 { 5 } else { 7 };
    let mut s = S {
        m, w, d, n, shape: lot.shape, ground: lot.ground, nx, ny, r, bx: (r[2] - r[0]) / nx as f64, by: (r[3] - r[1]) / ny as f64,
        fb, hz: if n < 36 { 2 } else { 3 }, pz: 0.15, st: if n < 45 { 2 } else { 3 }, cells: vec![true; (nx * ny * n) as usize], tall: vec![lot.shape == 1; (nx * ny * n) as usize], tech: vec![], big: w * d > 1500.0, info: Info::default(),
    };
    match lot.shape { 1 => s.spiral(), 2 => s.cascade(), _ => s.interlock() }
    // the louvred floors, one group of the wall high: in the middle, on a very tall tower at two thirds as well
    if n >= 20 { let t = s.snap((n - fb) as f64 * if n > 55 { 0.36 } else { 0.46 }); s.tech.extend(t..t + s.st); }
    if n > 55 { let t = s.snap((n - fb) as f64 * 0.74); s.tech.extend(t..t + s.st); }
    s.body();
    s.gardens();
    s.top();
    s.base();
    let cell = s.bx * s.by;
    s.info.area = s.cells.iter().filter(|c| **c).count() as f64 * cell;
    s.info
}

//! GLASS CROWN, after Frost Bank Tower (Austin, 2003) and One Bryant Park (New York, 2009): slim pale fins rise unbroken
//! from a stone base to the sky, folded planes of pale glass run up the corners and past the roof.
//! SHAPE 1 folded crown (a star plan that draws in by whole bays, end faces first; its faces and folds run on past the roof
//! into a flower of glass petals round a lantern), 2 sails (tall cards side by side, each front ends in one sloping sail),
//! 3 cluster (square shafts of many heights under folded crystals of glass, gardens on the low ones).
//! GROUND 1 glass hall (the corner of the stone base is the tower's own glass, down to the pavement), 2 shops, 3 corner court.
//! All of them stand under the same deck, so every shape goes with every one.
//! ONE GRID: the tower's bays run through base, shaft and top; slabs, shafts and cut corners are whole bays, steps whole floors.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
const REC: f64 = 0.55; // the glass lies this far behind the face of the fins
const PAR: f64 = 1.15; // parapet, with its coping
const COP: f64 = 0.34;
const SLOT: f64 = 1.3; // between two slabs or shafts

/// Chance by place: every tree throws its own dice, so all levels of detail agree whatever they leave out.
struct Dice(u64);
impl Dice {
    fn at(x: f64, y: f64, z: f64) -> Dice { let q = |v: f64| (v * 100.0).round() as i64 as u64; Dice(q(x).wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ q(y).wrapping_mul(0xc2b2_ae3d_27d4_eb4f) ^ q(z).wrapping_mul(0x1656_67b1_9e37_79f9)) }
    fn random(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let v = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((v ^ (v >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn below(&mut self, n: i64) -> i64 { ((self.random() * n as f64) as i64).min(n - 1).max(0) }
}
type R4 = [f64; 4];
fn ro(x: f64) -> i64 { round_even(x) as i64 }
fn inset(r: R4, k: f64) -> R4 { [r[0] + k, r[1] + k, r[2] - k, r[3] - k] }
fn ring(r: R4) -> Vec<V2> { rect(r[0], r[1], r[2], r[3]) }
/// a point of wall s: u along it, o in front of it, z up
fn on(s: &Edge, u: f64, o: f64, z: f64) -> V3 { [s.a[0] + s.d[0] * u + s.o[0] * o, s.a[1] + s.d[1] * u + s.o[1] * o, z] }
fn on2(s: &Edge, u: f64, o: f64) -> V2 { [s.a[0] + s.d[0] * u + s.o[0] * o, s.a[1] + s.d[1] * u + s.o[1] * o] }
fn edge(a: V2, b: V2) -> Edge { let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-6); let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; Edge { a, d, o: [d[1], -d[0]], l } }
/// a ring drawn in by k all round, its corners mitred
fn shrink(p: &[V2], k: f64) -> Vec<V2> {
    let n = p.len();
    (0..n).map(|i| {
        let (e, f) = (edge(p[(i + n - 1) % n], p[i]), edge(p[i], p[(i + 1) % n]));
        let c = 1.0 + e.o[0] * f.o[0] + e.o[1] * f.o[1];
        [p[i][0] - (e.o[0] + f.o[0]) * k / c, p[i][1] - (e.o[1] + f.o[1]) * k / c]
    }).collect()
}
/// the same for a line that may be open
fn offset(p: &[V2], k: f64, closed: bool) -> Vec<V2> {
    let n = p.len();
    if closed { return shrink(p, k) }
    let mut o = shrink(p, k);
    for (i, e) in [(0, edge(p[0], p[1])), (n - 1, edge(p[n - 2], p[n - 1]))] { o[i] = [p[i][0] - e.o[0] * k, p[i][1] - e.o[1] * k] }
    o
}
fn between(a: &[V2], b: &[V2], t: f64) -> Vec<V2> { a.iter().zip(b).map(|(a, b)| lerp2(*a, *b, t)).collect() }

/// One upright volume on the grid: its outline, the bays of each side, the height of the parapet at each corner.
#[derive(Clone, Default)]
struct Block {
    ring: Vec<V2>, bays: Vec<usize>, z0: f64, roof: f64, top: Vec<f64>, peak: f64, fold: bool, pocket: Vec<Option<(usize, f64, f64)>>,
    // a star's four faces: where each starts (one that runs on from the tier below starts with it), which bays the tier above
    // takes over, and the open lines of its parapet (none: all round)
    low: [f64; 4], gap: [Option<(usize, usize)>; 4], kerb: Vec<Vec<V2>>,
}
impl Block {
    fn rect(r: R4, nx: i64, ny: i64, z0: f64, roof: f64) -> Block { let (x, y) = (nx.max(1) as usize, ny.max(1) as usize); Block { ring: ring(r), bays: vec![x, y, x, y], z0, roof, top: vec![roof + PAR; 4], pocket: vec![None; 4], ..Block::default() } }
    /// how high the plane of its top lies over a point: a slant is one plane over all four corners
    fn high(&self, p: V2) -> f64 {
        let (t, r) = (&self.top, self.r());
        if self.fold { return t[0] }
        t[0] + (t[1] - t[0]) * (p[0] - r[0]) / (r[2] - r[0]) + (t[3] - t[0]) * (p[1] - r[1]) / (r[3] - r[1])
    }
    fn r(&self) -> R4 { [self.ring[0][0], self.ring[0][1], self.ring[2][0], self.ring[2][1]] }
}

struct B<'a> {
    m: &'a mut Mesh, w: f64, d: f64, n: i64, ground: u8,
    fb: i64, bz: f64, pz: f64,          // floors and height of the base, the paving
    b: R4, t: R4,                       // the base, and the tower's grid on it
    nx: i64, ny: i64, bx: f64, by: f64, // its bays
    fw: f64, gr: i64,                   // a fin's width; how many floors the windows are grouped by
    bl: Vec<Block>, dice: Dice, area: f64, info: Info,
}

impl B<'_> {
    fn x(&self, i: i64) -> f64 { self.t[0] + self.bx * i as f64 }
    fn y(&self, j: i64) -> f64 { self.t[1] + self.by * j as f64 }
    // ------------------------------------------------------------------------------------------------------ tools
    /// the boxes that `f` draws stay at every level, thin as they are: they are the outline
    fn keep(&mut self, f: impl FnOnce(&mut Self)) { let l = std::mem::replace(&mut self.m.l, 0); f(self); self.m.l = l }
    #[allow(clippy::too_many_arguments)]
    fn bar(&mut self, s: &Edge, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        if u1 - u0 < 0.02 || z1 - z0 < 0.02 { return }
        self.m.obox(mat, on(s, (u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [s.d[0], s.d[1], 0.0], [-s.o[0], -s.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    #[allow(clippy::too_many_arguments)]
    fn sq(&mut self, s: &Edge, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) { self.m.quad_uv(mat, on(s, u0, o, z0), on(s, u1, o, z0), on(s, u1, o, z1), on(s, u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [s.l, z1]) }
    fn flat(&mut self, mat: &str, p: &[V2], z: f64) { let q: Vec<V3> = p.iter().map(|p| at(*p, z)).collect(); self.m.poly_uv(mat, &q, p, [0.0; 2]) }
    fn under(&mut self, mat: &str, p: &[V2], z: f64) { let r: Vec<V2> = p.iter().rev().copied().collect(); self.flat(mat, &r, z) }
    /// a bar from p to q, w broad and h deep, its back towards -out
    #[allow(clippy::too_many_arguments)]
    fn beam(&mut self, mat: &str, p: V3, q: V3, out: V3, w: f64, h: f64, skip: &str) {
        let v = sub(q, p);
        let t = norm(v);
        let o = norm(sub(out, mul(t, dot(out, t))));
        self.m.obox(mat, p, cross(t, o), mul(o, -1.0), t, w, h, dot(v, v).sqrt(), skip)
    }
    /// A metal edge of the crown: it stays at every level, for it draws the folds. Further off without its ends and its back.
    fn rim(&mut self, p: V3, q: V3, out: V3, w: f64, h: f64) { let skip = self.m.pick("", "bt", "btk"); self.keep(|s| s.beam("Edge", p, q, out, w, h, skip)) }
    /// the level top between two rings
    fn lid(&mut self, mat: &str, a: &[V2], b: &[V2], z: f64) { for i in 0..a.len() { let j = (i + 1) % a.len(); self.m.quad(mat, at(a[i], z), at(a[j], z), at(b[j], z), at(b[i], z)) } }
    /// a band between two rings with a height at every corner: its outer face, its top and its inner face
    fn band(&mut self, mat: &str, a: &[V2], b: &[V2], z0: &[f64], z1: &[f64], inner: bool) { self.strip(mat, a, b, z0, z1, inner, true) }
    /// the same along a line that may be open, its ends closed
    #[allow(clippy::too_many_arguments)]
    fn strip(&mut self, mat: &str, a: &[V2], b: &[V2], z0: &[f64], z1: &[f64], inner: bool, closed: bool) {
        let n = a.len();
        if !closed { for (i, p, q) in [(0, b[0], a[0]), (n - 1, a[n - 1], b[n - 1])] { self.m.quad(mat, at(p, z0[i]), at(q, z0[i]), at(q, z1[i]), at(p, z1[i])) } }
        for i in 0..if closed { n } else { n - 1 } {
            let j = (i + 1) % a.len();
            self.m.quad(mat, at(a[i], z0[i]), at(a[j], z0[j]), at(a[j], z1[j]), at(a[i], z1[i]));
            self.m.quad(mat, at(a[i], z1[i]), at(a[j], z1[j]), at(b[j], z1[j]), at(b[i], z1[i]));
            if self.m.near() { let (p, q) = (lerp2(a[i], b[i], 0.4), lerp2(a[j], b[j], 0.4)); self.m.quad(mat, at(p, z0[i]), at(q, z0[j]), at(a[j], z0[j]), at(a[i], z0[i])) }
            if inner { self.m.quad(mat, at(b[j], z0[j]), at(b[i], z0[i]), at(b[i], z1[i]), at(b[j], z1[j])) }
        }
    }
    fn blob(&mut self, dice: &mut Dice, mat: &str, c: V3, r: f64, h: f64, n: usize, pr: &[V2]) {
        let mut rings: Vec<Vec<V3>> = vec![];
        for (k, q) in pr.iter().enumerate() {
            rings.push((0..n).map(|i| {
                let t = 2.0 * PI * i as f64 / n as f64 + k as f64 * 0.45;
                [c[0] + t.cos() * r * q[0] * (0.84 + 0.3 * dice.random()), c[1] + t.sin() * r * q[0] * (0.84 + 0.3 * dice.random()), c[2] + q[1] * h]
            }).collect());
        }
        for w in rings.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, w[0][i], w[0][j], w[1][j], w[1][i]) } }
        self.m.poly(mat, &rings[rings.len() - 1]);
    }
    fn tree(&mut self, x: f64, y: f64, z: f64, h: f64, r: f64) {
        const CROWN: [V2; 5] = [[0.35, -1.0], [0.92, -0.5], [1.0, 0.1], [0.62, 0.72], [0.15, 1.0]];
        let mut d = Dice::at(x, y, z);
        let h = h * (0.9 + 0.25 * d.random());
        let a = d.random() * 6.28;
        let (c, q) = (a.cos() * r, a.sin() * r);
        let mat = if d.random() < 0.4 { "Leaf" } else { "Green" };
        if self.m.mid() { self.m.bx("Wood", x - 0.11, y - 0.11, z, x + 0.11, y + 0.11, z + h * 0.62, "bt") }
        if !self.m.near() {
            let pr: &[V2] = self.m.pick(&[], &[[0.5, -1.0], [1.05, -0.1], [0.45, 0.9]], &[[0.8, -0.9], [0.8, 0.7]]);
            return self.blob(&mut d, mat, [x, y, z + h - r * 1.05], r * 1.02, r * 1.05, self.m.pick(5, 5, 4), pr);
        }
        self.blob(&mut d, mat, [x + c * 0.25, y + q * 0.25, z + h - r * 0.8], r * 0.88, r * 0.82, 7, &CROWN);
        self.blob(&mut d, mat, [x - c * 0.5, y - q * 0.5, z + h - r * 1.45], r * 0.68, r * 0.6, 7, &CROWN);
    }
    /// a trough of stone with a hedge of shrubs
    fn trough(&mut self, r: R4, z: f64, h: f64, tall: f64) {
        let (lx, ly) = (r[2] - r[0], r[3] - r[1]);
        if lx.min(ly) < 0.3 { return }
        if self.m.mid() { self.m.bx("Stone", r[0], r[1], z, r[2], r[3], z + h, "b") }
        let q = inset(r, 0.12);
        let skip = if self.m.mid() || lx.max(ly) < 6.0 * lx.min(ly) { "b" } else if lx > ly { "blr" } else { "bfk" }; // a long hedge from afar goes without its ends
        let foot = if self.m.mid() { h * 0.8 } else { 0.0 };
        self.keep(|b| b.m.bx("Green", q[0], q[1], z + foot, q[2], q[3], z + h + tall * 0.55, skip));
        if !self.m.near() { return }
        let mut d = Dice::at(r[0], r[1], z);
        let k = ro(lx.max(ly) / 1.3).max(1);
        for i in 0..k {
            let t = (i as f64 + 0.5) / k as f64;
            let p = [r[0] + lx * if lx >= ly { t } else { 0.5 }, r[1] + ly * if ly > lx { t } else { 0.5 }];
            let s = (lx.min(ly) * 0.5).min(0.75) * (0.85 + 0.3 * d.random());
            let (m, tall) = (if d.random() < 0.6 { "Green" } else { "Leaf" }, tall * (0.65 + 0.6 * d.random()));
            self.blob(&mut d, m, [p[0], p[1], z + h * 0.9], s, tall, 6, &[[0.9, 0.0], [1.0, 0.5], [0.45, 0.97]]);
        }
    }
    /// a long bed between two rings: a hedge, and near by the shrubs in it
    fn bed(&mut self, a: &[V2], b: &[V2], z: f64, h: f64) {
        let k = vec![z; a.len()];
        if self.m.l == 2 { return self.lid("Green", a, b, z + h * 0.95) } // its sides stand behind the parapet
        self.band("Green", a, b, &k, &k.iter().map(|z| z + h * if self.m.near() { 0.72 } else { 0.95 }).collect::<Vec<_>>(), true);
        if !self.m.near() { return }
        let c = between(a, b, 0.5);
        for i in 0..c.len() {
            let j = (i + 1) % c.len();
            let e = edge(c[i], c[j]);
            let wide = (a[i][0] - b[i][0]).hypot(a[i][1] - b[i][1]).min((a[j][0] - b[j][0]).hypot(a[j][1] - b[j][1])).min(1.5);
            let n = ro(e.l / if z > 60.0 { 2.6 } else { 1.7 }).max(1);
            for t in 0..n {
                let p = on2(&e, e.l * (t as f64 + 0.5) / n as f64, 0.0);
                let mut d = Dice::at(p[0], p[1], z);
                let (m, r, tall) = (if d.random() < 0.55 { "Leaf" } else { "Green" }, wide * (0.42 + 0.14 * d.random()), h * (0.45 + 0.4 * d.random()));
                self.blob(&mut d, m, [p[0], p[1], z + h * 0.55], r, tall, 5, &[[0.95, 0.0], [0.9, 0.55], [0.4, 0.97]]);
            }
        }
    }
    fn bench(&mut self, x: f64, y: f64, z: f64, l: f64, along_x: bool) {
        if !self.m.near() || l < 1.0 { return }
        let (a, b) = if along_x { (l / 2.0, 0.27) } else { (0.27, l / 2.0) };
        self.m.bx("Wood", x - a, y - b, z + 0.38, x + a, y + b, z + 0.5, "");
        for t in [-0.7, 0.7] { let (cx, cy) = if along_x { (x + a * t, y) } else { (x, y + b * t) }; self.m.bx("Stone", cx - 0.18, cy - 0.18, z, cx + 0.18, cy + 0.18, z + 0.38, "bt") }
    }
    /// A finished roof garden: hedges at the back, and along its longer side lawns with trees, timber decks and water by turns.
    fn garden(&mut self, q: R4, z: f64) {
        let (w, d) = (q[2] - q[0], q[3] - q[1]);
        if w.min(d) < 0.7 { return }
        if w.min(d) < 2.7 || w.min(d) < 4.0 && w.max(d) > 2.5 * w.min(d) { // too narrow to walk in: one bed with a row of trees
            self.trough(inset(q, 0.15), z, 0.5, 1.0);
            let k = ro(w.max(d) / 4.2).max(1);
            for i in 0..k { let t = (i as f64 + 0.5) / k as f64; self.tree(q[0] + w * if w > d { t } else { 0.5 }, q[1] + d * if w > d { 0.5 } else { t }, z + 0.4, 4.4, (w.min(d) * 0.55).min(1.3)) }
            return
        }
        let bw = (w.min(d) * 0.16).clamp(0.6, 1.3);
        self.trough([q[0] + 0.2, q[3] - 0.2 - bw, q[2] - 0.2, q[3] - 0.2], z, 0.45, 1.3);
        self.trough([q[0] + 0.2, q[1] + 0.2, q[0] + 0.2 + bw, q[3] - 0.25 - bw], z, 0.45, 1.3);
        let a = [q[0] + bw + 1.0, q[1] + 0.7, q[2] - 0.7, q[3] - bw - 1.0];
        let (la, lb) = (a[2] - a[0], a[3] - a[1]);
        let long = la >= lb;
        let (len, dep) = if long { (la, lb) } else { (lb, la) };
        if dep < 1.8 || len < 2.4 { // room for one tree in a tub
            let (x, y) = ((a[0] + a[2]) / 2.0, (a[1] + a[3]) / 2.0);
            self.trough([x - 0.6, y - 0.6, x + 0.6, y + 0.6], z, 0.5, 0.5);
            return self.tree(x, y, z + 0.4, 3.6, 1.1)
        }
        let k = ro(len / 7.5).max(1);
        let p = len / k as f64;
        let part = |u: f64, v: f64| if long { [a[0] + u, a[1], a[0] + v, a[3]] } else { [a[0], a[1] + u, a[2], a[1] + v] };
        let mut dice = Dice::at(q[0], q[1], z);
        let turn = dice.random() < 0.5;
        for i in 0..k {
            let u = p * i as f64;
            let split = if p > 3.6 { 0.58 } else { 1.0 };
            let (l0, l1, d0, d1) = if turn { (u, u + p * split, u + p * split + 0.4, u + p) } else { (u + p * (1.0 - split), u + p, u, u + p * (1.0 - split) - 0.4) };
            let l = part(l0, if turn && i + 1 < k && split == 1.0 { l1 - 0.4 } else { l1 });
            if self.m.mid() { self.m.bx("Stone", l[0], l[1], z, l[2], l[3], z + 0.2, "b") }
            self.flat("Leaf", &ring(inset(l, 0.14)), z + 0.23);
            let (cx, cy) = ((l[0] + l[2]) / 2.0, (l[1] + l[3]) / 2.0);
            let (tx, ty) = ((l[2] - l[0]) * 0.24, (l[3] - l[1]) * 0.24);
            let r = cl(l[2] - l[0], 0.0, l[3] - l[1]).min(4.4) * 0.3;
            if dep > 3.2 { for (u, v) in [(-1.0, 1.0), (1.0, -1.0)] { self.tree(cx + u * tx, cy + v * ty, z + 0.2, 3.9, r) } } else { self.tree(cx, cy, z + 0.2, 3.6, r) }
            if split < 1.0 {
                let e = part(d0, d1);
                if dice.random() < 0.7 || dep < 3.0 {
                    if self.m.mid() { self.m.bx("Wood", e[0], e[1], z, e[2], e[3], z + 0.14, "b") } else { self.flat("Wood", &ring(e), z + 0.14) }
                    self.bench((e[0] + e[2]) / 2.0, (e[1] + e[3]) / 2.0, z + 0.14, (dep - 0.8).min(2.6), !long);
                } else { self.m.bx("Stone", e[0], e[1], z, e[2], e[3], z + 0.38, "b"); self.flat("Water", &ring(inset(e, 0.3)), z + 0.41) }
            }
        }
    }
    /// a flat roof: the game's own rooftop where there is room for one, else a garden of ours
    fn top(&mut self, q: R4, z: f64) { if (q[2] - q[0]).min(q[3] - q[1]) >= 9.0 { self.info.trays.push(Tray { x0: q[0], y0: q[1], x1: q[2], y1: q[3], z: z + 0.04 }) } else { self.garden(q, z + 0.03) } }
    // ---------------------------------------------------------------------------------------------------- the wall
    /// Glass between fins on one side of a block. `g`: where the glass meets the next side's; `from`: the height each bay
    /// starts to show at (what is lower stands behind a neighbour); `pocket`: a bay with a sky garden, from and to.
    #[allow(clippy::too_many_arguments)]
    fn wall(&mut self, s: &Edge, g: [V2; 2], from: &[f64], z0: f64, [ta, tb]: V2, [ga, gb]: V2, pocket: Option<(usize, f64, f64)>) {
        let n = from.len();
        let p = s.l / n as f64;
        let zt = |u: f64| ga + (gb - ga) * u / s.l; // the glass ends lower than the fins before it where the top falls inwards
        let zf = |u: f64| zt(u).min(ta + (tb - ta) * u / s.l) - 0.05 - (tb - ta).abs() / s.l * 0.3;
        let e = |k: usize, u: f64| if k == 0 { g[0] } else if k == n { g[1] } else { on2(s, u, -REC) };
        let same = |i: usize, j: usize| (from[j] - from[i]).abs() < 0.1 && pocket.is_none_or(|q| q.0 != i && q.0 != j);
        let mut i = 0;
        while i < n {
            let mut j = i + 1;
            while j < n && same(i, j) { j += 1 }
            let (u, v, z) = (p * i as f64, p * j as f64, from[i]);
            let (a, b) = (e(i, u), e(j, v));
            if z > z0 + 0.1 { self.m.quad("Dark", at(a, z0), at(b, z0), at(b, z.min(zt(v))), at(a, z.min(zt(u)))) }
            if z < zt(u).max(zt(v)) - 0.1 {
                if let Some((_, za, zb)) = pocket.filter(|q| q.0 == i) {
                    self.panes(s, (a, b), (u, v), z, za, za);
                    self.panes(s, (a, b), (u, v), zb, zt(u), zt(v));
                    self.sky_garden(s, u, v, za, zb);
                } else { self.panes(s, (a, b), (u, v), z, zt(u), zt(v)) }
            }
            i = j;
        }
        let mid = |j: usize| self.m.mid() && from[j] < zt(p * j as f64) - 1.0;
        for j in (0..n).filter(|j| mid(*j)).collect::<Vec<_>>() {
            let u = p * (j as f64 + 0.5);
            let q = pocket.filter(|q| q.0 == j);
            let mut b = |a: f64, b: f64| if self.m.near() { self.bar(s, "Fin", u - 0.07, u + 0.07, -REC, -REC + 0.22, a, b, "bkt") } else if b > a + 1.0 { self.sq(s, "Fin", u - 0.1, u + 0.1, -REC + 0.2, a, b) };
            if let Some((_, za, zb)) = q { b(from[j], za); b(zb, zf(u) - 0.1) } else { b(from[j], zf(u) - 0.1) }
        }
        for j in 1..n { let z = from[j - 1].min(from[j]); self.fin(s, p * j as f64, z.max(z0), zf(p * j as f64)) }
    }
    /// one sheet of glass from a to b (u to v along the wall) with its floors: a pale band between two groups of floors, a dim one at the others
    fn panes(&mut self, s: &Edge, (a, b): (V2, V2), (u, v): (f64, f64), z: f64, za: f64, zb: f64) {
        let (n, fl) = (self.n, self.m.mid());
        let top = za.max(zb);
        self.m.quad_uv(if fl { "Glass" } else { "Bay~" }, at(a, z), at(b, z), at(b, zb), at(a, za), [[u, z], [v, z], [v, zb], [u, za]], [s.l, top]);
        for f in if fl { ((z + 0.3) / FL).ceil() as i64..=(top / FL) as i64 } else { 0..=-1 } {
            let big = (n - f).rem_euclid(self.gr) == 0;
            let (h, k) = (f as f64 * FL, if big { 0.62 } else { 0.3 });
            // under a slant a floor ends where it meets it
            let (mut c, mut e) = (0.0, 1.0);
            let (qa, qb) = (za - h - k, zb - h - k);
            if qa <= 0.0 && qb <= 0.0 { continue }
            if qa < 0.0 { c = qa / (qa - qb) } else if qb < 0.0 { e = qa / (qa - qb) }
            let q = |t: f64, h: f64| [a[0] + (b[0] - a[0]) * t + s.o[0] * 0.07, a[1] + (b[1] - a[1]) * t + s.o[1] * 0.07, h];
            self.m.quad(if big { "Span" } else { "Floor" }, q(c, h - k), q(e, h - k), q(e, h + k), q(c, h + k));
        }
        if (za - zb).abs() < 0.01 && za - z > 2.0 * FL { // the last storey is closed with pale panes, a band under the crown
            let q = |p: V2, h: f64| [p[0] + s.o[0] * 0.12, p[1] + s.o[1] * 0.12, h];
            let h = top - PAR - FL + 0.5;
            self.m.quad("Blade", q(a, h), q(b, h), q(b, top), q(a, top));
        }
    }
    /// a planted loggia one bay wide and one group of floors high
    fn sky_garden(&mut self, s: &Edge, u: f64, v: f64, z0: f64, z1: f64) {
        let k = -REC - 2.1;
        let (a, b) = (u, v);
        if self.m.mid() { self.sq(s, "Glass", a, b, k, z0, z1) } else { self.sq(s, "Dark", a, b, k, z0, z1) }
        for (p, q) in [((a, -REC), (a, k)), ((b, k), (b, -REC))] { self.m.quad("Span", on(s, p.0, p.1, z0), on(s, q.0, q.1, z0), on(s, q.0, q.1, z1), on(s, p.0, p.1, z1)) }
        self.m.quad("Pave", on(s, a, -REC, z0), on(s, b, -REC, z0), on(s, b, k, z0), on(s, a, k, z0));
        self.m.quad("Dark", on(s, a, k, z1), on(s, b, k, z1), on(s, b, -REC, z1), on(s, a, -REC, z1));
        let e = self.fw / 2.0 + 0.05;
        self.bar(s, "Fin", a + e, b - e, -REC - 0.1, -0.12, z0 - 0.5, z0 + 0.55, "");
        let (p, q) = (on(s, a + e + 0.1, -REC - 0.12, 0.0), on(s, b - e - 0.1, -REC - 1.0, 0.0));
        self.trough([p[0].min(q[0]), p[1].min(q[1]), p[0].max(q[0]), p[1].max(q[1])], z0, 0.5, 1.5);
    }
    fn fin(&mut self, s: &Edge, u: f64, z: f64, zt: f64) {
        let h = self.fw / 2.0;
        if zt > z + 0.3 { self.keep(|b| b.bar(s, "Fin", u - h, u + h, -REC, 0.0, z, zt, "bkt")) }
    }
    /// how high another block hides this wall at u
    fn cover(&self, me: usize, s: &Edge, u: f64) -> f64 {
        let p = on2(s, u, SLOT * 1.2);
        self.bl.iter().enumerate().filter(|(i, c)| *i != me && !c.fold && { let r = c.r(); r[0] < p[0] && p[0] < r[2] && r[1] < p[1] && p[1] < r[3] }).fold(0.0, |z, (_, c)| c.roof.max(z))
    }
    /// a sky garden in a middle bay of side `i`, on a group of floors `up` groups under the roof
    fn sky(&mut self, me: usize, i: usize, up: i64) {
        let b = &self.bl[me];
        let (n, l) = (b.bays[i], b.ring[(i + 1) % b.ring.len()]);
        let g = self.gr as f64 * FL;
        let z = (self.n as f64 - ((self.n as f64 * FL - b.roof) / g).round() * self.gr as f64) * FL - g * up as f64;
        let deep = { let r = b.r(); if b.fold { 9.0 } else if i % 2 == 0 { r[3] - r[1] } else { r[2] - r[0] } };
        if n < 3 || self.gr < 2 || z < b.z0 + g || deep < 6.5 { return }
        let j = 1 + self.dice.below(n as i64 - 2) as usize;
        let s = edge(self.bl[me].ring[i], l);
        if !self.bl[me].fold && self.cover(me, &s, s.l * (j as f64 + 0.5) / n as f64) > z - 1.0 { return }
        self.bl[me].pocket[i] = Some((j, z - g, z));
    }
    /// All the walls of a block, its corner posts and its coping.
    fn block(&mut self, me: usize) {
        let b = self.bl[me].clone();
        let n = b.ring.len();
        let (gl, es) = (shrink(&b.ring, REC), (0..n).map(|i| edge(b.ring[i], b.ring[(i + 1) % n])).collect::<Vec<_>>());
        for i in 0..n {
            let j = (i + 1) % n;
            let s = es[i];
            if b.fold && i % 3 != 0 { self.blade_wall(&s, i % 3 == 1, b.z0, b.top[i]); continue }
            let k = b.bays[i];
            if b.fold { // a face of the star, or the ends of it that the tier above leaves
                let (z0, zt, c, w) = (b.low[i / 3], b.top[i], self.fw * 1.25, s.l / k as f64);
                let (p, q) = b.gap[i / 3].unwrap_or((k, k));
                for (u, v) in [(0, p), (q, k)] {
                    if u == v { continue }
                    let e = edge(on2(&s, w * u as f64, 0.0), on2(&s, w * v as f64, 0.0));
                    let g = [if u == 0 { gl[i] } else { on2(&e, 0.0, -REC) }, if v == k { gl[j] } else { on2(&e, e.l, -REC) }];
                    self.wall(&e, g, &vec![z0; v - u], z0, [zt; 2], [zt - 0.12; 2], b.pocket[i].filter(|_| v - u == k));
                    self.keep(|q| for (on, u) in [(u == 0, 0.0), (v == k, e.l - c)] { if on { q.bar(&e, "Fin", u, u + c, -REC, 0.1, z0, zt - 0.1, "bkt") } });
                }
                continue
            }
            let from: Vec<f64> = (0..k).map(|q| self.cover(me, &s, s.l * (q as f64 + 0.5) / k as f64).max(b.z0)).collect();
            self.wall(&s, [gl[i], gl[j]], &from, b.z0, [b.top[i], b.top[j]], [b.high(gl[i]) - 0.12, b.high(gl[j]) - 0.12], b.pocket[i]);
        }
        if !b.fold { for i in 0..n { // corner posts
            let (e, f, v, z, c) = (es[(i + n - 1) % n], es[i], b.ring[i], |p: V2| b.high(p) - 0.1, (self.fw * 1.15).max(REC + 0.04));
            let p = [on2(&e, e.l - c, -REC), on2(&e, e.l - c, 0.0), v, on2(&f, c, 0.0), on2(&f, c, -REC)];
            for q in p.windows(2) { self.m.quad("Fin", at(q[0], b.z0), at(q[1], b.z0), at(q[1], z(q[1])), at(q[0], z(q[0]))) }
        } }
        if b.fold { return if b.kerb.is_empty() { self.coping(&b.ring, true, b.roof) } else { for p in &b.kerb { self.coping(p, false, b.roof) } } }
        let flat = b.top.iter().all(|z| (z - b.top[0]).abs() < 0.01);
        // under a slant the metal reaches down over the uneven heads of the fins
let steep = (0..4).map(|i| (b.top[(i + 1) % 4] - b.top[i]).abs() / es[i].l).fold(0.0, f64::max);
        let drop = COP + if flat { 0.0 } else { 0.12 + 0.95 * steep };
        let (o, q) = (shrink(&b.ring, -0.12), shrink(&b.ring, REC + 0.07));
        for i in 0..n {
            let j = (i + 1) % n;
            let (a, c, d, e) = (at(o[i], b.high(o[i])), at(o[j], b.high(o[j])), at(q[j], b.high(q[j])), at(q[i], b.high(q[i])));
            let low = |p: V3| [p[0], p[1], p[2] - drop];
            self.m.quad("Edge", low(a), low(c), c, a);
            self.m.quad("Edge", a, c, d, e);
            if self.m.near() { let k = |p: V3, q: V3| lerp(p, q, 0.35); self.m.quad("Edge", low(k(a, e)), low(k(c, d)), low(c), low(a)) }
            if !flat { self.m.quad("Edge", low(d), low(e), e, d) }
        }
        if flat { let q = shrink(&b.ring, REC + 0.05); for i in 0..n { let e = edge(q[(i + 1) % n], q[i]); self.sq(&e, "Inner", 0.0, e.l, 0.0, b.roof, b.top[0]) } }
    }
    /// A parapet along a line, closed or open: its cap, its outer edge and its inner face.
    fn coping(&mut self, p: &[V2], closed: bool, z: f64) {
        let (o, q, zt) = (offset(p, -0.12, closed), offset(p, REC + 0.05, closed), z + PAR);
        for i in 0..if closed { p.len() } else { p.len() - 1 } {
            let j = (i + 1) % p.len();
            self.m.quad("Edge", at(o[i], zt - COP), at(o[j], zt - COP), at(o[j], zt), at(o[i], zt));
            self.m.quad("Edge", at(o[i], zt), at(o[j], zt), at(q[j], zt), at(q[i], zt));
            if self.m.near() { let k = |i: usize| lerp2(o[i], q[i], 0.35); self.m.quad("Edge", at(k(i), zt - COP), at(k(j), zt - COP), at(o[j], zt - COP), at(o[i], zt - COP)) }
            self.m.quad("Inner", at(q[j], z), at(q[i], z), at(q[i], zt), at(q[j], zt));
        }
    }
    /// One half of a folded corner, from the deck to the roof: dark glass behind broad bands of pale glass, one to a floor. The
    /// faces run upward, the folds between them lie level: that is what tells the two apart from afar.
    fn blade_wall(&mut self, s: &Edge, first: bool, z0: f64, z1: f64) {
        if self.m.l == 2 { // two sided: seen along its face it is one pixel wide, and nothing behind it may show through
            self.sq(s, "Fold~", 0.0, s.l, 0.0, z0, z1);
            let q = edge(on2(s, s.l, 0.0), s.a);
            return self.sq(&q, "Fold~", 0.0, s.l, 0.0, z0, z1)
        }
        self.sq(s, "Glass", 0.0, s.l, 0.0, z0, z1);
        // the bands stand out, but not past the face beside them
        let (u, v) = if first { (0.12, s.l) } else { (0.0, s.l - 0.12) };
        let mut h = z0;
        while h < z1 - 0.2 {
            let t = if h + FL > z1 { z1 - 0.1 } else { h + 1.35 };
            let skip = self.m.pick("k", "bklr", ""); self.bar(s, "Blade", u, v, 0.0, 0.16, h, t, skip);
            h += FL;
        }
    }
    // -------------------------------------------------------------------------------------------------- the shapes
    /// The star plan over the bays r of the grid: faces between bay lines, corners k bays wide cut and folded inwards; drawn in by s.
    fn star(&self, r: [i64; 4], k: i64, s: f64) -> Vec<V2> {
        let t = [self.x(r[0]) + s, self.y(r[1]) + s, self.x(r[2]) - s, self.y(r[3]) - s];
        let (xa, xb, ya, yb) = (self.x(r[0] + k), self.x(r[2] - k), self.y(r[1] + k), self.y(r[3] - k));
        let mut o = vec![];
        for (a, b, c) in [([xa, t[1]], [xb, t[1]], [t[2], ya]), ([t[2], ya], [t[2], yb], [xb, t[3]]), ([xb, t[3]], [xa, t[3]], [t[0], yb]), ([t[0], yb], [t[0], ya], [xa, t[1]])] {
            let e = edge(b, c);
            o.extend([a, b, on2(&e, e.l / 2.0, -0.18 * e.l)]);
        }
        o
    }
    /// a step at this share of the shaft: on the nearest line between two groups of floors, now and then one further
    fn step(&mut self, t: f64) -> i64 {
        let (l, g) = ((self.n - self.fb) as f64, self.gr);
        let k = ro(l * (1.0 - t) / g as f64 + (self.dice.random() - 0.5) * 0.6).max(1);
        (self.n - g * k).max(self.fb + g)
    }
    /// FOLDED CROWN. The body draws in by whole bays, first at its two ends, then at its two long sides (or the ends again), so
    /// every step is a terrace one bay deep and the other two faces run on unbroken; the top is a flower of folded glass.
    fn crown(&mut self) {
        let (f, fb) = (self.n, self.fb);
        let l = f - fb;
        let k = ro(self.nx.min(self.ny) as f64 * 0.13).max(1);
        let along = |r: &[i64; 4], y: bool| if y { r[3] - r[1] } else { r[2] - r[0] };
        let long = self.ny >= self.nx;
        let mut rects = vec![[0, 0, self.nx, self.ny]];
        for (i, y) in [long, !long].into_iter().enumerate() {
            if l < [6, 13][i] { break }
            let r = rects[i.min(rects.len() - 1)];
            let fits = |y: bool| along(&r, y) - 4 * k >= 2;
            let y = if fits(y) { y } else if fits(!y) && along(&r, !y) > along(&r, y) + 2 * k { !y } else { continue };
            rects.push(if y { [r[0], r[1] + k, r[2], r[3] - k] } else { [r[0] + k, r[1], r[2] - k, r[3]] });
        }
        // a lot too small for that draws in a little all round
        let shy = if rects.len() == 1 && l >= 6 { rects.push(rects[0]); cl(self.w.min(self.d) * 0.055, 0.8, 1.3) } else { 0.0 };
        let at_floor = match rects.len() { 1 => vec![fb], 2 => vec![fb, self.step(0.52)], _ => { let a = self.step(0.36); vec![fb, a, self.step(0.70).max(a + self.gr)] } };
        let rings: Vec<Vec<V2>> = rects.iter().enumerate().map(|(i, r)| self.star(*r, k, if i > 0 { shy } else { 0.0 })).collect();
        let first = self.bl.len();
        for (i, r) in rects.iter().enumerate() {
            let (fa, fe) = (at_floor[i], at_floor.get(i + 1).copied().unwrap_or(f));
            let (z0, roof) = (fa as f64 * FL, fe as f64 * FL);
            let bays = (0..12).map(|e| match e { 0 | 6 => (r[2] - r[0] - 2 * k) as usize, 3 | 9 => (r[3] - r[1] - 2 * k) as usize, _ => 1 }).collect();
            let mut b = Block { ring: rings[i].clone(), bays, z0, roof, top: vec![roof + PAR; 12], fold: true, pocket: vec![None; 12], low: [z0; 4], ..Block::default() };
            // the faces that run on from one tier to the next: the upper one draws them, all the way down
            if shy == 0.0 {
                let runs = |a: &[i64; 4], b: &[i64; 4], s: usize| match s { 0 => a[1] == b[1], 1 => a[2] == b[2], 2 => a[3] == b[3], _ => a[0] == b[0] };
                for s in 0..4 {
                    if i > 0 && runs(&rects[i - 1], r, s) { b.low[s] = self.bl[first + i - 1].low[s] }
                    if let Some(u) = rects.get(i + 1).filter(|u| runs(r, u, s)) { let n = b.bays[s * 3]; b.gap[s] = Some((k as usize, n - k as usize)); debug_assert!(along(u, s % 2 == 1) < along(r, s % 2 == 1)) }
                }
                if let Some(u) = rings.get(i + 1) {
                    let (p, o) = (&rings[i], |q: usize| q % 12);
                    for s in 0..4 { if b.gap[s].is_none() {
                        let v = 3 * s + 12;
                        b.kerb.push(vec![u[o(v - 2)], p[o(v - 2)], p[o(v - 1)], p[o(v)], p[o(v + 1)], p[o(v + 2)], p[o(v + 3)], u[o(v + 3)]]);
                    } }
                }
            }
            self.bl.push(b);
            let me = first + i;
            if fe - fa >= 3 * self.gr { let up = 1 + self.dice.below(((fe - fa) / self.gr - 2).min(3)); let s = if self.bl[me].gap[1].is_none() { 1 } else { 0 }; if self.bl[me].gap[s].is_none() { self.sky(me, s * 3, up) } }
            self.block(me);
            self.area += (fe - fa) as f64 * area(&rings[i]);
        }
        let (o, z) = (&rings[0], self.bz + 0.02);
        for i in [2usize, 5, 8, 11] { // a tree in each corner of the deck that the folds leave free
            let t = [if i == 2 || i == 5 { self.t[2] } else { self.t[0] }, if i < 5 || i == 11 { self.t[1] } else { self.t[3] }];
            let p = lerp2(t, o[i], 0.3);
            self.trough([p[0] - 0.8, p[1] - 0.8, p[0] + 0.8, p[1] + 0.8], z, 0.5, 0.7);
            self.tree(p[0], p[1], z + 0.4, 5.0, 1.35);
        }
        for i in 0..rings.len() - 1 { // planted terraces
            let z = at_floor[i + 1] as f64 * FL;
            let (a, b) = (&rings[i], &rings[i + 1]);
            if shy > 0.0 {
                let a = shrink(a, REC);
                self.lid("Pave", &a, &shrink(b, REC + 0.1), z + 0.02);
                self.bed(&between(&a, b, 0.3), &between(&a, b, 0.72), z, 1.1);
                continue
            }
            for s in 0..4 {
                if self.bl[first + i].gap[s].is_some() { continue }
                let o = |q: usize| q % 12;
                let v = 3 * s + 12;
                let line = offset(&[b[o(v - 2)], a[o(v - 2)], a[o(v - 1)], a[o(v)], a[o(v + 1)], a[o(v + 2)], a[o(v + 3)], b[o(v + 3)]], REC + 0.02, false);
                let back = [line[0], b[o(v - 1)], b[o(v)], b[o(v + 1)], b[o(v + 2)], line[7]];
                for q in 0..5 { self.m.quad("Pave", at(line[q + 1], z + 0.02), at(line[q + 2], z + 0.02), at(back[q + 1], z + 0.02), at(back[q], z + 0.02)) }
                let (p, q, e) = (a[3 * s], a[3 * s + 1], edge(a[3 * s], a[3 * s + 1]));
                let far = -((b[3 * s][0] - p[0]) * e.o[0] + (b[3 * s][1] - p[1]) * e.o[1]);
                let (u, v) = (on2(&edge(p, q), 0.3, -REC - 0.15), on2(&edge(p, q), e.l - 0.3, 0.35 - far));
                self.garden([u[0].min(v[0]), u[1].min(v[1]), u[0].max(v[0]), u[1].max(v[1])], z + 0.03);
                for (v, w) in [((3 * s + 11) % 12, 3 * s), (3 * s + 2, 3 * s + 1)] { // a tree on the corner terrace before each fold
                    let (p, k) = (lerp2(lerp2(a[v], b[v], 0.5), lerp2(a[w], b[w], 0.5), 0.25), cl(far * 0.16, 0.5, 1.1));
                    self.trough([p[0] - k, p[1] - k, p[0] + k, p[1] + k], z, 0.5, 0.7);
                    self.tree(p[0], p[1], z + 0.4, 4.2, k * 1.5);
                }
            }
        }
        let r = rings[rings.len() - 1].clone();
        self.star_top(&r, f as f64 * FL);
    }
    /// One folded shard: a plane from a and one from b meet in a ridge that leans from m to p. At its sides it is as high as
    /// four tenths of the ridge, so two shards make a deep valley and never a gap.
    fn shard(&mut self, a: V3, m: V3, b: V3, p: V3) { self.petal(a, m, m, b, p, 0.4) }
    /// One petal: the face from m to n runs up into the point p, the folds beside it from a and b follow it `side` of the way.
    fn petal(&mut self, a: V3, m: V3, n: V3, b: V3, p: V3, side: f64) {
        let (a1, b1) = (add(a, mul(sub(p, m), side)), add(b, mul(sub(p, n), side)));
        let flat = dot(sub(m, n), sub(m, n)) < 0.01;
        self.m.poly("Blade", &[a, m, p, a1]);
        if !flat { self.m.poly("Blade", &[m, n, p]) }
        self.m.poly("Blade", &[n, b, b1, p]);
        self.m.poly("Inner", &[b, a, a1]);
        self.m.poly("Inner", &[b, a1, b1]);
        self.m.poly("Inner", &[b1, a1, p]);
        let out = sub(lerp(m, n, 0.5), lerp(a, b, 0.5));
        let w = cl((p[2] - m[2]) * 0.035, 0.4, 0.62);
        self.rim(m, p, add(out, sub(m, n)), w, w);
        if !flat { self.rim(n, p, add(out, sub(n, m)), w, w) }
        for (q, q1) in [(a, a1), (b, b1)] { let skip = self.m.pick("", "bt", "bt"); self.keep(|s| s.beam("Edge", q1, p, out, w * 0.9, w * 0.9, skip)); if self.m.near() { self.beam("Edge", q, q1, out, 0.26, 0.3, "") } }
        // glazing bars, level, a floor apart
        if !self.m.near() { return }
        let k = ((p[2] - m[2]) / 3.0) as i64;
        for i in 1..=k {
            let t = i as f64 / (k + 1) as f64;
            for (a, a1, m) in [(a, a1, m), (b, b1, n)] {
                let u = if t < side { lerp(a, a1, t / side) } else { lerp(a1, p, (t - side) / (1.0 - side)) };
                let o = cross(sub(m, a), sub(p, a));
                let o = if dot(o, out) < 0.0 { mul(o, -1.0) } else { o };
                self.beam("Edge", u, lerp(m, p, t), o, 0.12, 0.12, "b");
            }
            if !flat { self.beam("Edge", lerp(m, p, t), lerp(n, p, t), cross(sub(n, m), sub(p, m)), 0.12, 0.12, "b") }
        }
    }
    /// The flower: every face of the tower runs on past the roof into the point of an outer petal, its folds with it; inside
    /// stand taller petals on the corners, turned half way round, and in their heart a lit lantern.
    fn star_top(&mut self, r: &[V2], z: f64) {
        let c = [(r[0][0] + r[1][0]) / 2.0, (r[3][1] + r[4][1]) / 2.0];
        let (hx, hy) = ((r[3][0] - r[9][0]) / 2.0, (r[6][1] - r[0][1]) / 2.0);
        let h = self.n as f64 * FL;
        let h = cl((0.17 - 0.04 * cl((h - 100.0) / 180.0, 0.0, 1.0)) * h, 7.0, 2.4 * hx.min(hy));
        let h1 = h * 0.62;
        self.flat("Pave", &shrink(r, 0.3), z + 0.02);
        let (q, z0) = (shrink(r, -0.04), z + PAR);
        let count = |l: f64| ro(l / (1.35 * h1)).max(1);
        let long = edge(r[0], r[1]).l.max(edge(r[3], r[4]).l);
        let kerb = if count(long) > 1 { 2.2 } else { 0.8 };
        let i = shrink(r, kerb);
        self.lid("Edge", &q, &i, z0 + 0.04);
        for k in 0..12 { let e = edge(i[(k + 1) % 12], i[k]); self.sq(&e, "Inner", 0.0, e.l, 0.0, z, z0 + 0.04) }
        for side in 0..4 {
            let (v, e) = ((side * 3 + 11) % 12, edge(q[side * 3], q[side * 3 + 1]));
            let k = count(e.l);
            let w = e.l / k as f64;
            let deep = (w * 0.16).min(kerb - 0.4);
            let on = |u: f64, o: f64| on(&e, u, o, z0);
            for i in 0..k {
                let (u0, u1) = (w * i as f64, w * (i + 1) as f64);
                let (a, m) = if i == 0 { (at(q[v], z0), on(0.0, 0.0)) } else { (on(u0, -deep), on(u0 + w * 0.17, 0.0)) };
                let (b, n) = if i + 1 == k { (at(q[side * 3 + 2], z0), on(e.l, 0.0)) } else { (on(u1, -deep), on(u1 - w * 0.17, 0.0)) };
                let p = add(on((u0 + u1) / 2.0, -0.24 * h1), [0.0, 0.0, h1]);
                self.petal(a, m, n, b, p, 0.34);
            }
        }
        // the inner petals; a long tower has a flower for each piece of it that is about square
        let (big, long) = (0.88 * h, hx.max(hy) / hx.min(hy));
        let half = |own: f64, other: f64, most: f64| most.min(big * if own > other * 1.2 { 1.5 } else { 1.0 });
        // their ridges rise out of the folds of the corners, never outside them
        let (vx, vy) = (r[2][0] - c[0] - 0.12, c[1] - r[2][1] - 0.12);
        let (ix, iy, cells) = (half(hx, hy, vx), half(hy, hx, vy), ro(long / 1.5).max(1));
        let foot = if ix > vx - 0.1 || iy > vy - 0.1 { z0 } else { z };
        let (jx, jy) = if hy > hx { (ix, iy / cells as f64) } else { (ix / cells as f64, iy) };
        for i in 0..cells {
            let t = 2.0 * i as f64 - (cells - 1) as f64;
            let c = if hy > hx { [c[0], c[1] + jy * t] } else { [c[0] + jx * t, c[1]] };
            let g = if cells > 1 { 0.25 } else { 0.0 };
            self.flower(c, if hy > hx { [jx, jy - g] } else { [jx - g, jy] }, z, foot, z + h);
        }
        // round it, where there is room, gardens
        let q = [c[0] - hx + kerb + 1.0, c[1] - hy + kerb + 1.0, c[0] + hx - kerb - 1.0, c[1] + hy - kerb - 1.0];
        let (ex, ey) = (jx * if hx >= hy { cells as f64 } else { 1.0 }, jy * if hy > hx { cells as f64 } else { 1.0 });
        let (y0, y1) = if c[1] - ey - 1.0 - q[1] > 2.4 { (c[1] - ey - 0.6, c[1] + ey + 0.6) } else { (q[1], q[3]) };
        let (fx, fy) = (r[1][0] - c[0] - 0.3, r[4][1] - c[1] - 0.3); // the cut corners are not garden
        let (y0, y1) = (y0.max(c[1] - fy), y1.min(c[1] + fy));
        for g in [[c[0] - fx, q[1], c[0] + fx, c[1] - ey - 1.0], [c[0] - fx, c[1] + ey + 1.0, c[0] + fx, q[3]], [q[0], y0, c[0] - ex - 1.0, y1], [c[0] + ex + 1.0, y0, q[2], y1]] { if (g[2] - g[0]).min(g[3] - g[1]) > 2.4 { self.garden(g, z + 0.03) } }
    }
    /// four petals on the corners of a plan [ix, iy] about c, and the lantern between them
    fn flower(&mut self, c: V2, [ix, iy]: V2, z: f64, foot: f64, tip: f64) {
        let h = tip - z;
        let p = |x: f64, y: f64, z: f64| [c[0] + x, c[1] + y, z];
        let lean = 0.46 * ix.min(iy);
        let feet = [p(0.0, -iy * 0.74, z), p(ix * 0.74, 0.0, z), p(0.0, iy * 0.74, z), p(-ix * 0.74, 0.0, z)];
        for (i, (u, v)) in [(1.0, -1.0), (1.0, 1.0), (-1.0, 1.0), (-1.0, -1.0)].into_iter().enumerate() {
            self.shard(feet[i], p(u * ix, v * iy, foot), feet[(i + 1) % 4], p(u * (ix - lean), v * (iy - lean), tip));
        }
        // the lantern
        let k = 0.42;
        let (ex, ey) = (ix * k, iy * k);
        let l = [[c[0], c[1] - ey], [c[0] + ex, c[1]], [c[0], c[1] + ey], [c[0] - ex, c[1]]];
        let zl = z + h * 0.34;
        self.m.prism("Lamp", &l, z, zl, None, None);
        let top = [c[0], c[1], z + h * 0.62];
        for v in 0..4 { self.m.poly("Blade", &[at(l[v], zl), at(l[(v + 1) % 4], zl), top]) }
    }
    /// A plate of pale glass with a metal edge: `p` its corners seen from in front.
    fn sheet(&mut self, p: &[V3], th: f64) {
        let n = p.len();
        let o = mul(norm(cross(sub(p[1], p[0]), sub(p[n - 1], p[0]))), -th);
        self.m.poly("Blade", p);
        let q: Vec<V3> = p.iter().rev().map(|p| add(*p, o)).collect();
        self.m.poly("Inner", &q);
        for i in 0..n { let (a, b) = (p[i], p[(i + 1) % n]); self.m.quad("Edge", b, a, add(a, o), add(b, o)) }
    }
    /// SAILS. Two or three tall cards, each a bay or two further along than the one in front and higher; the front plane of
    /// each folds back at the roof and ends in one slope of pale glass, high at the far end and low where the players look in.
    fn sails(&mut self) {
        let (f, fb) = (self.n, self.fb);
        let l = f - fb;
        let deep = self.d >= self.w; // the cards stand one behind the other from the street (or side by side)
        let (na, nb) = if deep { (self.nx, self.ny) } else { (self.ny, self.nx) }; // bays along a card, bays across them
        let cards = if nb >= 8 && l >= 13 || nb >= 12 { 3 } else { 2 };
        let shift = if na >= 9 { 2 } else { 1 };
        let part = if na <= 3 { 0 } else { shift * (cards - 1) };
        let len = na - part;
        let hs = if cards == 3 { vec![0.60, 0.82, 1.0] } else { vec![0.72, 1.0] };
        let cut = |i: i64| ro(nb as f64 * i as f64 / cards as f64);
        for i in 0..cards {
            let (c0, c1, e0) = (cut(i), cut(i + 1), if part > 0 { shift * i } else { 0 });
            let (g0, g1) = (if i > 0 { SLOT / 2.0 } else { 0.0 }, if i < cards - 1 { SLOT / 2.0 } else { 0.0 });
            let roof = if i == cards - 1 { f } else { self.step(hs[i as usize]) } as f64 * FL;
            let b = if deep { Block::rect([self.x(e0), self.y(c0) + g0, self.x(e0 + len), self.y(c1) - g1], len, c1 - c0, self.bz, roof) }
                else { Block::rect([self.x(self.nx - c1) + g1, self.y(part - e0), self.x(self.nx - c0) - g0, self.y(part - e0 + len)], c1 - c0, len, self.bz, roof) };
            self.bl.push(b);
        }
        let mut tops: Vec<(R4, f64)> = vec![];
        for i in 0..self.bl.len() {
            let up = 2 + self.dice.below(3);
            self.sky(i, (i + 1) % 2, up);
            self.block(i);
            let b = self.bl[i].clone();
            let r = b.r();
            self.area += (b.roof - b.z0) / FL * (r[2] - r[0]) * (r[3] - r[1]);
            self.flat("Pave", &ring(inset(r, 0.3)), b.roof + 0.02);
            let s = edge(b.ring[!deep as usize], b.ring[1 + !deep as usize]);
            let top = cl(0.125 * f as f64 * FL, 5.0, 0.75 * s.l);
            let h = top * (0.72 + 0.28 * b.roof / (f as f64 * FL));
            self.sail(&s, b.roof, h, deep, len);
            let mut q = inset(r, 0.6);
            let back = i + 1 == self.bl.len() && (if deep { r[3] - r[1] } else { r[2] - r[0] }) > 7.5;
            if deep { q[1] += h * 0.16 + 0.2 } else { q[2] -= h * 0.16 + 0.2 }
            if back { // the last card ends in two sails with the garden between them
                let k = 3 - !deep as usize * 0;
                let s = if deep { edge(b.ring[2], b.ring[3]) } else { edge(b.ring[k], b.ring[0]) };
                self.sail(&s, b.roof, h * 0.7, deep, len);
                if deep { q[3] -= h * 0.12 + 0.2 } else { q[0] += h * 0.12 + 0.2 }
            }
            tops.insert(0, (q, b.roof));
        }
        for (q, z) in tops { self.top(q, z) }
        if part > 0 { for i in 0..self.bl.len() { // the corners of the deck that the cards leave free
            let r = self.bl[i].r();
            let t = self.t;
            let z = self.bz + 0.03;
            let m = if shift > 1 { 1.6 } else { 1.0 };
            let f = if deep { [[t[0], r[1] + 1.0, r[0] - m, r[3]], [r[2] + m, r[1], t[2], r[3] - 1.0]] } else { [[r[0], t[1], r[2] - 1.0, r[1] - m], [r[0] + 1.0, r[3] + m, r[2], t[3]]] };
            for q in f { self.garden(q, z) }
        } }
    }
    fn sail(&mut self, s: &Edge, z: f64, h: f64, high_first: bool, n: i64) {
        let z0 = z + PAR;
        let (e, lean) = (0.75, 0.16);
        let (ha, hb) = if high_first { (h, h * 0.22) } else { (h * 0.22, h) };
        let t = |u: f64| ha + (hb - ha) * u / s.l;
        let (u0, u1) = (-e, s.l + e);
        let p = |u: f64, h: f64, o: f64| on(s, u, o - h * lean, z0 + h);
        self.sheet(&[p(u0, 0.0, 0.0), p(u1, 0.0, 0.0), p(u1, t(u1), 0.0), p(u0, t(u0), 0.0)], 0.3);
        let out = [s.o[0], s.o[1], lean];
        let mut y = 2.4;
        while y < ha.max(hb) - 0.6 { // glazing bars, as long as the sail is at that height
            let q = u0 + (y - t(u0)) / (t(u1) - t(u0)) * (u1 - u0);
            let (a, b) = if ha > hb { (u0, q.min(u1)) } else { (q.max(u0), u1) };
            for o in [0.0, -0.36] { self.beam("Edge", p(a, y, o), p(b, y, o), out, 0.1, 0.1, ""); }
            y += 2.4
        }
        // the plane of the front runs on past the sides of the card, all the way down
        for (a, b) in [(u0, 0.0), (s.l, u1)] { self.keep(|q| q.bar(s, "Blade", a, b, -0.34, -0.02, q.bz, z0, "b")) }
        self.keep(|b| {
            b.beam("Edge", p(u0, t(u0), 0.1), p(u1, t(u1), 0.1), out, 0.5, 0.5, "");
            for u in [u0, u1] { b.beam("Edge", p(u, 0.0, 0.1), p(u, t(u), 0.1), out, 0.42, 0.5, "") }
            for j in 1..n { let u = s.l * j as f64 / n as f64; b.beam("Fin", p(u, 0.0, 0.22), p(u, t(u) - 0.1, 0.22), out, b.fw, 0.3, "") }
        });
    }
    /// CLUSTER. Square shafts on the grid, lowest at the corner the players see, rising away from it; all but the low ones are
    /// cut on a slant and closed with one plane of pale glass.
    fn cluster(&mut self) {
        let f = self.n;
        let deep = self.d >= self.w;
        let (long, short) = (self.w.max(self.d), self.w.min(self.d));
        let ks = if short >= 34.0 && self.nx.min(self.ny) >= 8 && long < short * 1.25 { 3 } else { 2 };
        let kl = if long / short > 2.3 { 4 } else { 3 };
        let (kx, ky) = if deep { (ks, kl.min(self.ny / 2).max(2)) } else { (kl.min(self.nx / 2).max(2), ks) };
        let cut = |n: i64, k: i64, i: i64| ro(n as f64 * i as f64 / k as f64 + 0.01);
        // how high: by the way from the near corner, with a little chance
        let mut order: Vec<(f64, i64, i64)> = vec![];
        for i in 0..kx { for j in 0..ky { order.push(((kx - 1 - i) as f64 / (kx - 1).max(1) as f64 * 0.8 + j as f64 / (ky - 1).max(1) as f64 + 0.25 * self.dice.random(), i, j)) } }
        order.sort_by(|a, b| a.0.total_cmp(&b.0));
        let k = order.len();
        for (rank, &(_, i, j)) in order.iter().enumerate() {
            let t = rank as f64 / (k - 1) as f64;
            let fl = if rank == k - 1 { f } else { self.step(0.38 + 0.6 * t.powf(0.85)) };
            let g = |a: bool| if a { SLOT / 2.0 } else { 0.0 };
            let (i0, i1, j0, j1) = (cut(self.nx, kx, i), cut(self.nx, kx, i + 1), cut(self.ny, ky, j), cut(self.ny, ky, j + 1));
            let r = [self.x(i0) + g(i > 0), self.y(j0) + g(j > 0), self.x(i1) - g(i < kx - 1), self.y(j1) - g(j < ky - 1)];
            // every other shaft stands back a little on the outside of the bundle
            let k0 = if (i + j) % 2 == 1 { cl(short * 0.045, 0.6, 1.7) } else { 0.0 };
            let o = |a: bool| if a { k0 } else { 0.0 };
            let r = [r[0] + o(i == 0), r[1] + o(j == 0), r[2] - o(i == kx - 1), r[3] - o(j == ky - 1)];
            let mut b = Block::rect(r, i1 - i0, j1 - j0, self.bz, fl as f64 * FL);
            if rank * 3 >= k { // cut on a slant, low at the corner the players see
                let rise = cl(0.115 * f as f64 * FL, 4.0, 1.3 * (r[2] - r[0]).min(r[3] - r[1]));
                let (a, c) = match self.dice.below(3) { 0 => (0.04, 0.48), 1 => (0.48, 0.04), _ => (0.25, 0.25) };
                let z = b.roof + 0.6;
                b.top = vec![z + a * rise, z, z + c * rise, z + (a + c) * rise];
                b.peak = z + rise;
            }
            self.bl.push(b);
        }
        for i in 0..self.bl.len() {
            let up = 2 + self.dice.below(3);
            self.sky(i, (i + 1) % 2, up);
            self.block(i);
            let b = self.bl[i].clone();
            let r = b.r();
            self.area += (b.roof - b.z0) / FL * (r[2] - r[0]) * (r[3] - r[1]);
if b.top.iter().all(|z| *z == b.top[0]) { self.flat("Pave", &ring(inset(r, 0.3)), b.roof + 0.02); self.top(inset(r, 0.6), b.roof); continue }
            // a crystal: four folded planes that meet in a point off the middle, so it has light and shade from every side
            let q = shrink(&b.ring, REC - 0.05);
            let c: Vec<V3> = (0..4).map(|k| at(q[k], b.high(q[k]) - 0.14)).collect();
            let p = [q[0][0] + (q[1][0] - q[0][0]) * 0.38, q[0][1] + (q[2][1] - q[0][1]) * 0.62, b.peak];
            let mid = mul(add(c[0], c[2]), 0.5);
            for i in 0..4 {
                let (a, e) = (c[i], c[(i + 1) % 4]);
                self.m.poly("Slope", &[a, e, p]);
                let o = cross(sub(e, a), sub(p, a));
                self.keep(|s| s.beam("Edge", a, p, sub(a, mid), 0.44, 0.4, "bt"));
                // a rib on each bay line, up to the fold it meets, and thin level bars
                let foot = dot(sub(p, a), norm(sub(e, a))) / dot(sub(e, a), sub(e, a)).sqrt();
                let n = b.bays[i];
                self.keep(|s| for k in 1..n {
                    let t = k as f64 / n as f64;
                    let top = if t < foot { lerp(a, p, t / foot) } else { lerp(e, p, (1.0 - t) / (1.0 - foot)) };
                    s.beam("Edge", lerp(a, e, t), top, o, 0.3, 0.16, "bt")
                });
                for t in [0.3, 0.6] { self.beam("Edge", lerp(a, p, t), lerp(e, p, t), o, 0.1, 0.09, "bt") }
            }
        }
    }
    // -------------------------------------------------------------------------------------------------- the ground
    /// the building's own grid of openings along a side of the base: the middle of each pier, or `every` second one
    fn base(&mut self) {
        let (x, y, pz, bz) = (self.w / 2.0, self.d / 2.0, self.pz, self.bz);
        self.m.bx("Pave", -x, -y, 0.0, x, y, pz, "b");
        let b = self.b;
        let (court, hall) = (self.ground == 3, self.ground == 1);
        // the court takes whole bays out of the corner the players see: two at least, some 40 percent of each side
        let c = |n: i64, p: f64| ro(n as f64 * if court { 0.42 } else { 0.36 }).clamp(1, n - 1).min(ro(11.0 / p)).max(1);
        let (cx, cy) = (c(self.nx, self.bx), c(self.ny, self.by));
        let (xk, yk) = (self.x(self.nx - cx) + 0.5, self.y(cy) - 0.5);
        let xs: Vec<f64> = (1..self.nx).map(|i| self.x(i)).collect();
        let ys: Vec<f64> = (1..self.ny).map(|j| self.y(j)).collect();
        let corner = self.t[0] - b[0] + 0.55; // a corner pier: from the edge of the base to the tower's own corner
        // (from, to, the pier lines, the breadth of the first and last pier, side 0 south 1 east 2 north 3 west, on the court)
        let mut f: Vec<(V2, V2, Vec<f64>, V2, usize, bool)> = vec![];
        let east = |a: f64, v: &[f64]| v.iter().map(|q| q - a).collect::<Vec<_>>();
        let west = |a: f64, v: &[f64]| v.iter().rev().map(|q| a - q).collect::<Vec<_>>();
        if hall {
            let xa: Vec<f64> = xs.iter().copied().filter(|q| *q < xk - 1.0).collect();
            let yb: Vec<f64> = ys.iter().copied().filter(|q| *q > yk + 1.0).collect();
            f.push(([b[0], b[1]], [xk, b[1]], east(b[0], &xa), [corner, 1.0], 0, false));
            f.push(([b[2], yk], [b[2], b[3]], east(yk, &yb), [1.0, corner], 1, false));
        } else if court {
            let (xa, xb): (Vec<f64>, Vec<f64>) = xs.iter().partition(|q| **q < xk - 1.0);
            let (ya, yb): (Vec<f64>, Vec<f64>) = ys.iter().partition(|q| **q < yk + 1.0);
            let (xb, ya) = (xb.into_iter().filter(|q| *q > xk + 1.0).collect::<Vec<_>>(), ya.into_iter().filter(|q| *q < yk - 1.0).collect::<Vec<_>>());
            f.push(([b[0], b[1]], [xk, b[1]], east(b[0], &xa), [corner, 1.0], 0, false));
            f.push(([xk, b[1]], [xk, yk], east(b[1], &ya), [1.0, 0.7], 1, true));
            f.push(([xk, yk], [b[2], yk], east(xk, &xb), [0.7, 1.0], 0, true));
            f.push(([b[2], yk], [b[2], b[3]], east(yk, &yb), [1.0, corner], 1, false));
        } else {
            f.push(([b[0], b[1]], [b[2], b[1]], east(b[0], &xs), [corner; 2], 0, false));
            f.push(([b[2], b[1]], [b[2], b[3]], east(b[1], &ys), [corner; 2], 1, false));
        }
        f.push(([b[2], b[3]], [b[0], b[3]], west(b[2], &xs), [corner; 2], 2, false));
        f.push(([b[0], b[3]], [b[0], b[1]], west(b[3], &ys), [corner; 2], 3, false));
        for (a, e, lines, c, k, inner) in &f { self.base_front(&edge(*a, *e), lines, *c, *k, *inner) }
        // the deck: a stone parapet with a hedge behind it
        let r = ring(b);
        if hall {
            let p = [[b[2], yk], r[2], r[3], r[0], [xk, b[1]]];
            self.strip("Stone", &offset(&p, -0.12, false), &offset(&p, 0.42, false), &[bz - 0.5; 5], &[bz + 0.95; 5], true, false);
            self.glass_hall([xk, b[1], b[2], yk]);
        } else { self.band("Stone", &shrink(&r, -0.12), &shrink(&r, 0.42), &[bz - 0.5; 4], &[bz + 0.95; 4], true) }
        self.flat("Pave", &shrink(&r, 0.3), bz + 0.02);
        let g = self.t[0] - b[0];
        if g > 1.05 { self.bed(&shrink(&r, 0.45), &shrink(&r, 0.45 + (g - 0.55).min(1.0)), bz, 1.3) }
        if court { self.court([xk, b[1], b[2], yk]) }
    }
    /// One side of the base: stone piers under the fins of the tower, a deep opening between each two, a stone head over all.
    fn base_front(&mut self, s: &Edge, lines: &[f64], ends: V2, k: usize, inner: bool) {
        let (pz, bz) = (self.pz, self.bz);
        let (deep, half) = (1.0, 0.45 + cl((self.n as f64 - 30.0) * 0.004, 0.0, 0.16));
        let zt = bz - if self.fb > 3 { 1.5 } else { 1.2 };
        let shops = self.ground == 2 && k < 2;
        // shops are two bays wide, or three on narrow ones
        let every = if shops && lines.len() > 1 { 2 } else { 1 };
        let mut piers: Vec<V2> = vec![[0.0, ends[0]]];
        let skip = (lines.len() + 1) % every; // an odd bay goes to the last shop
        for (i, u) in lines.iter().enumerate() { if (i + 1) % every == 0 && !(skip == 1 && i + 1 == lines.len()) { piers.push([u - half, u + half]) } }
        piers.push([s.l - ends[1], s.l]);
        piers.dedup_by(|b, a| b[0] < a[1] + 0.8 && b[1] < s.l - 0.01);
        let n = piers.len() - 1;
        if self.m.l == 2 {
            self.sq(s, "Stone", 0.0, s.l, 0.0, pz, bz);
            // (of a narrow opening the deep stone beside it hides a good part)
            for q in piers.windows(2) { let k = 0.1 + cl(2.6 - (q[1][0] - q[0][1]), 0.0, 1.0) * 0.5; self.sq(s, "Open~", q[0][1] + k, q[1][0], 0.03, pz, zt) }
        } else {
            for (i, q) in piers.iter().enumerate() {
                self.bar(s, "Stone", q[0], q[1], -deep, 0.0, pz, zt, if i == 0 { "btkl" } else if i == n { "btkr" } else { "btk" });
                if !self.m.near() { continue }
                let (a, b) = (if i == 0 { 0.0 } else { q[0] - 0.09 }, if i == n { s.l } else { q[1] + 0.09 });
                self.bar(s, "Stone", a, b, 0.0, 0.1, pz, pz + 0.7, "bk");
            }
            self.bar(s, "Stone", 0.0, s.l, -deep, 0.0, zt, bz - 0.5, "tklr");
        }
        let mid = n / 2;
        for (i, q) in piers.windows(2).enumerate() {
            let (u0, u1) = (q[0][1], q[1][0]);
            let way = match (self.ground, k, inner) { (2, 0, _) => i == mid, (3, _, true) => i == mid || n < 3, (1, 0, _) => n > 4 && i == mid, _ => false };
            if way { self.entrance(s, u0, u1, zt, k, self.ground == 2) } else if shops && k < 2 { self.shop(s, u0, u1, zt, k, i) } else { self.hall(s, u0, u1, zt, k) }
        }
        if k < 2 && self.m.near() { for q in &piers[1..n.max(1)] { let u = (q[0] + q[1]) / 2.0; self.bar(s, "Metal", u - 0.13, u + 0.13, 0.0, 0.22, pz + 2.5, pz + 3.5, "k"); self.bar(s, "Lamp", u - 0.09, u + 0.09, 0.2, 0.26, pz + 2.62, pz + 3.38, "") } }
    }
    /// THE GLASS HALL. The corner of the stone base is left out, and the tower's own glass and fins come down to the pavement there:
    /// a lit hall with doors to both streets, a canopy round the corner, and over it a rail of the pale glass of the crown.
    fn glass_hall(&mut self, r: R4) {
        let (z, bz, g) = (self.pz, self.bz, -0.55);
        let c = [r[2], r[1]];
        let (s, e) = (edge([r[0], r[1]], c), edge(c, [r[2], r[3]]));
        let i = [r[2] + g, r[1] - g]; // where the two sheets of glass meet
        let lines = [(1..self.nx).map(|i| self.x(i) - r[0]).filter(|u| *u > 1.0).collect::<Vec<_>>(), (1..self.ny).map(|j| self.y(j) - r[1]).filter(|u| *u < e.l - 1.0).collect()];
        for (k, s) in [s, e].iter().enumerate() {
            let (p, q) = if k == 0 { (on2(s, 0.0, g), i) } else { (i, on2(s, s.l, g)) };
            let t = edge(p, q);
            let out = -g; // of the face of the base, seen from the glass
            self.sq(&t, "Lobby", 0.0, t.l, 0.0, z, z + 4.1);
            self.sq(&t, if self.m.mid() { "Glass" } else { "Bay~" }, 0.0, t.l, 0.0, z + 4.1, bz);
            // the stone ends in a clean return
            let (u, d) = if k == 0 { (0.0, 1.0) } else { (s.l, -1.0) };
            let (a, b) = if d > 0.0 { (on(s, u, 0.0, z), on(s, u, g, z)) } else { (on(s, u, g, z), on(s, u, 0.0, z)) };
            self.m.quad("Stone", a, b, [b[0], b[1], bz + 0.2], [a[0], a[1], bz + 0.2]);
            for f in 2..self.fb { let h = f as f64 * FL; if self.m.mid() { self.sq(&t, "Span", 0.0, t.l, 0.08, h - 0.4, h + 0.4) } }
            // fins on the lines of the tower, a bar between each two
            let off = if k == 0 { 0.0 } else { -g }; // (the glass on the east starts that much further on)
            let w = self.fw * 0.5;
            let mut l = vec![0.0];
            l.extend(&lines[k]);
            l.push(s.l);
            for u in &lines[k] { self.keep(|b| b.bar(&t, "Fin", u - off - w, u - off + w, 0.0, out, z, bz - 0.95, "bkt")) }
            // the doors stand next to the corner, one to each street
            let (a, b) = if k == 0 { (l[l.len() - 2] + w, s.l - 0.8) } else { (0.8, l[1] - w) };
            let c = (a + b) / 2.0;
            if self.m.near() {
                for q in l.windows(2) { let u = (q[0] + q[1]) / 2.0; if u - q[0] > 0.8 { self.bar(&t, "Metal", u - off - 0.05, u - off + 0.05, 0.0, 0.14, if (u - c).abs() < 1.2 { z + 4.1 } else { z }, bz, "bkt") } }
                self.door(s, c, g);
            }
            let d = on(s, c, 0.0, 0.0);
            if k == 0 { self.info.doors.insert(0, [d[0], d[1]]) } else { self.info.doors.push([d[0], d[1]]) }
        }
        let k = 0.8; // the corner post
        self.keep(|b| b.m.bx("Fin", r[2] - k, r[1], z, r[2], r[1] + k, bz - 0.95, "bt"));
        let p = [[r[0], r[1]], c, [r[2], r[3]]];
        self.strip("Blade", &offset(&p, -0.08, false), &offset(&p, 0.5, false), &[bz - 1.0; 3], &[bz + 0.75; 3], true, false);
        self.strip("Edge", &offset(&p, -0.2, false), &offset(&p, 0.6, false), &[bz + 0.75; 3], &[bz + 1.1; 3], true, false);
        // the canopy, one plate round the corner
        let (o, zc) = (1.45, z + 4.1);
        self.keep(|b| {
            b.m.bx("Metal", r[0] + 0.1, r[1] - o, zc, r[2] + o, r[1] + 0.3, zc + 0.42, "");
            b.m.bx("Metal", r[2] - 0.3, r[1] + 0.3, zc, r[2] + o, r[3] - 0.1, zc + 0.42, "f");
        });
        if self.m.near() {
            self.m.bx("Lamp", r[0] + 0.5, r[1] - o + 0.35, zc - 0.04, r[2] + o - 0.35, r[1] - 0.3, zc + 0.02, "t");
            self.m.bx("Lamp", r[2] + 0.3, r[1], zc - 0.04, r[2] + o - 0.35, r[3] - 0.5, zc + 0.02, "t");
        }
    }
    /// a tall window of the hall behind a trough of green
    fn hall(&mut self, s: &Edge, u0: f64, u1: f64, zt: f64, k: usize) {
        if self.m.l == 2 { return }
        let (z, g) = (self.pz, -1.0);
        if self.m.near() { self.bar(s, "Stone", u0, u1, g, g + 0.2, z, z + 0.6, "bklr") } else if k < 2 { self.sq(s, "Green", u0, u1, -0.4, z, z + 0.8) }
        self.upper(s, u0, u1, z + 0.6, zt);
        if self.m.near() { self.bar(s, "Metal", u0, u1, g, g + 0.3, z + 4.1, z + 4.45, "klr") } else if k < 2 { self.sq(s, "Metal", u0, u1, g + 0.3, z + 4.1, z + 4.45) }
        if k < 2 && self.m.near() && u1 - u0 > 1.0 { let (a, b) = (on(s, u0 + 0.12, -0.72, 0.0), on(s, u1 - 0.12, -0.12, 0.0)); self.trough([a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1])], z, 0.45, 0.8) }
    }
    /// glass with slim bars, and a band where a floor goes across
    fn upper(&mut self, s: &Edge, u0: f64, u1: f64, z0: f64, zt: f64) {
        let g = -1.0;
        self.sq(s, "Glass", u0, u1, g, z0, zt);
        let n = ro((u1 - u0) / 1.7).max(1);
        if self.m.near() { for t in 1..n { let u = u0 + (u1 - u0) * t as f64 / n as f64; self.bar(s, "Metal", u - 0.06, u + 0.06, g, g + 0.18, z0, zt, "bkt") } }
        for f in 2..self.fb { let h = f as f64 * FL; if h > z0 + 1.0 && h < zt - 1.0 { if self.m.near() { self.bar(s, "Metal", u0, u1, g, g + 0.12, h - 0.3, h + 0.3, "klr") } else { self.sq(s, "Metal", u0, u1, g + 0.1, h - 0.3, h + 0.3) } } }
    }
    /// a pair of glass doors in a metal frame, before a pane that lies at g
    fn door(&mut self, s: &Edge, c: f64, g: f64) {
        let z = self.pz;
        self.sq(s, "Glass", c - 0.95, c + 0.95, g + 0.2, z + 0.06, z + 2.7);
        for (a, b) in [(-1.07, -0.95), (0.95, 1.07)] { self.bar(s, "Metal", c + a, c + b, g, g + 0.3, z, z + 2.82, "bk") }
        self.bar(s, "Metal", c - 1.07, c + 1.07, g, g + 0.3, z + 2.7, z + 2.85, "k");
        self.bar(s, "Metal", c - 0.05, c + 0.05, g + 0.18, g + 0.28, z, z + 2.7, "bkt");
        self.bar(s, "Stone", c - 1.15, c + 1.15, g + 0.1, g + 0.9, z, z + 0.05, "bk");
        for t in [-0.2, 0.2] { self.bar(s, "Edge", c + t - 0.03, c + t + 0.03, g + 0.24, g + 0.36, z + 0.8, z + 1.8, "") }
    }
    /// The way in: a lit hall seen through the opening, doors, and over them a name in metal or, between shops, a canopy.
    fn entrance(&mut self, s: &Edge, u0: f64, u1: f64, zt: f64, k: usize, canopy: bool) {
        let (z, g, c) = (self.pz, -1.0, (u0 + u1) / 2.0);
        let d = on(s, c, -0.5, 0.0);
        if k < 2 { let d = [d[0], d[1]]; if canopy || k == 0 { self.info.doors.insert(0, d) } else { self.info.doors.push(d) } }
        if self.m.l == 2 {
            self.sq(s, "Lobby", u0 + 0.1, u1 - 0.1, 0.06, z, z + 3.4);
            if canopy { self.keep(|b| b.bar(s, "Metal", u0 + 0.05, u1 - 0.05, 0.06, 1.4, z + 3.4, z + 3.75, "k")) }
            return
        }
        self.sq(s, "Lobby", u0, u1, g, z, z + 4.1);
        self.upper(s, u0, u1, z + 4.4, zt);
        self.bar(s, "Metal", u0, u1, g, g + 0.3, z + 4.1, z + 4.45, "klr");
        let n = ro((u1 - u0) / 1.3).max(2);
        if self.m.near() {
            for t in 0..=n { let u = u0 + (u1 - u0) * t as f64 / n as f64; if (u - c).abs() > 1.1 { self.bar(s, "Metal", u - 0.05, u + 0.05, g, g + 0.16, z, z + 4.1, "bkt") } }
            self.door(s, c, g);
        }
        if canopy { self.bar(s, "Metal", u0 + 0.05, u1 - 0.05, g, 1.4, z + 3.4, z + 3.75, "k"); if self.m.near() { self.bar(s, "Lamp", u0 + 0.4, u1 - 0.4, 0.2, 1.1, z + 3.36, z + 3.41, "t") } }
    }
    /// A shop between two piers: stall riser, panes, a recessed door, a sloping awning with the name board over it.
    fn shop(&mut self, s: &Edge, u0: f64, u1: f64, zt: f64, k: usize, i: usize) {
        let (z, g, w) = (self.pz, -0.85, u1 - u0);
        let mut dice = Dice::at(u0 + self.w, u1 + self.d, k as f64);
        let left = dice.random() < 0.5;
        let c = u0 + if left { 1.35 } else { w - 1.35 };
        let c = if w < 3.4 { (u0 + u1) / 2.0 } else { c };
        let d = on(s, c, g + 0.4, 0.0);
        self.info.doors.push([d[0], d[1]]);
        let (a, b, zb) = (u0 + 0.15, u1 - 0.15, z + 3.65);
        if b - a > 1.6 { let q = on(s, (a + b) / 2.0, 0.06, zb + 0.45); self.info.boards.push(Board { x: q[0], y: q[1], z: q[2], face: s.o[1].atan2(s.o[0]), w: b - a, h: 0.8 }) }
        let awn = if (i + k + self.n as usize) % 3 == 0 { "AwnB" } else { "AwnA" };
        let (za, zf, out) = (z + 3.55, z + 2.95, 1.25);
        if self.m.l < 2 {
            self.sq(s, "Glass", u0, u1, g, z + 0.5, zb);
            self.bar(s, "Metal", u0, u1, g - 0.05, g + 0.14, z, z + 0.5, "bklr");
            let n = ro(w / 1.6).max(2);
            if self.m.near() {
                for t in 1..n { let u = u0 + w * t as f64 / n as f64; if (u - c).abs() > 1.15 { self.bar(s, "Metal", u - 0.05, u + 0.05, g, g + 0.14, z + 0.5, zb, "bkt") } }
                self.sq(s, "Lobby", c - 0.95, c + 0.95, g + 0.15, z, z + 2.7);
                self.door(s, c, g);
            }
            self.bar(s, "Metal", u0, u1, -1.0, -0.08, zb, zb + 0.95, "klr");
            self.upper(s, u0, u1, zb + 0.95, zt);
        }
        let skip = self.m.pick("bk", "bk", "bklr"); self.keep(|q| q.bar(s, "Board", a, b, -0.09, 0.05, zb + 0.05, zb + 0.87, skip));
        // cloth on a frame: its upper side, its lower side and its cheeks
        let (p, q) = (on(s, a, 0.04, za), on(s, b, 0.04, za));
        let (e, f) = (on(s, a, out, zf), on(s, b, out, zf));
        self.m.quad(awn, e, f, q, p);
        if self.m.l == 2 { return }
        let dn = [0.0, 0.0, -0.05];
        self.m.quad(awn, add(p, dn), add(q, dn), add(f, dn), add(e, dn));
        let low = [0.0, 0.0, -0.28];
        self.m.quad(awn, add(e, low), add(f, low), f, e);
        self.m.quad(awn, add(f, low), add(e, low), e, f);
        for (a, b) in [(e, p), (p, e), (q, f), (f, q)] { let c = [a[0].min(1e9), a[1], zf]; let _ = c; self.m.poly(awn, &[a, b, if a[2] > b[2] { [a[0], a[1], zf] } else { [b[0], b[1], zf] }]) }
    }
    /// The court under the corner of the tower: a stone soffit with lights, one tall pier at the corner, trees and a pool.
    fn court(&mut self, r: R4) {
        let (z, zt) = (self.pz, self.bz - if self.fb > 3 { 1.5 } else { 1.2 });
        let (w, d) = (r[2] - r[0], r[3] - r[1]);
        // the heads of the two open sides
        self.m.bx("Stone", r[0], r[1], zt, r[2], r[1] + 1.0, self.bz - 0.5, "tl");
        self.m.bx("Stone", r[2] - 1.0, r[1] + 1.0, zt, r[2], r[3], self.bz - 0.5, "tkf");
        self.under("Soffit", &ring([r[0], r[1] + 1.0, r[2] - 1.0, r[3]]), zt + 0.35);
        let c = cl(0.95 + self.n as f64 * 0.012, 1.0, 1.7);
        let mut p = vec![[r[2] - c / 2.0, r[1] + c / 2.0]];
        if w > 14.0 { p.push([(r[0] + r[2]) / 2.0, r[1] + c / 2.0]) }
        if d > 14.0 { p.push([r[2] - c / 2.0, (r[1] + r[3]) / 2.0]) }
        for q in p { self.keep(|b| b.m.bx("Stone", q[0] - c / 2.0, q[1] - c / 2.0, z, q[0] + c / 2.0, q[1] + c / 2.0, zt, "bt")); if self.m.mid() { self.m.bx("Metal", q[0] - c / 2.0 - 0.08, q[1] - c / 2.0 - 0.08, z, q[0] + c / 2.0 + 0.08, q[1] + c / 2.0 + 0.08, z + 0.35, "b") } }
        if self.m.near() { let (nx, ny) = (ro(w / 3.0).max(1), ro(d / 3.0).max(1)); for i in 0..nx { for j in 0..ny { let (x, y) = (r[0] + (w - 1.0) * (i as f64 + 0.5) / nx as f64, r[1] + 1.0 + (d - 1.0) * (j as f64 + 0.5) / ny as f64); self.under("Lamp", &ring([x - 0.3, y - 0.3, x + 0.3, y + 0.3]), zt + 0.33) } } }
        // water along the street, a bed with trees at the open corner, seats between
        let g = [r[0] + 1.2, r[1] + 0.5, r[2] - c - 0.4, r[1] + 0.5 + (d * 0.24).min(2.4)];
        if g[3] - g[1] < 1.5 || g[2] - g[0] < 1.8 { // too small for water: trees in a bed along the street, one at least
            let (x0, x1) = (r[0] + 0.9, r[2] - c - 0.6);
            let (x0, x1) = if x1 - x0 < 1.2 { ((x0 + x1) / 2.0 - 0.6, (x0 + x1) / 2.0 + 0.6) } else { (x0, x1) };
            self.trough([x0, g[1], x1, g[1] + 1.2], z, 0.45, 0.7);
            let k = ro((x1 - x0) / 3.4).max(1);
            let h = cl(zt - z - 1.6, 3.5, 6.5);
            for i in 0..k { self.tree(x0 + (x1 - x0) * (i as f64 + 0.5) / k as f64, g[1] + 0.6, z + 0.4, h, (h * 0.2).min(1.2)) }
        } else {
            self.m.bx("Stone", g[0], g[1], z, g[2], g[3], z + 0.4, "b");
            self.flat("Water", &ring(inset(g, 0.32)), z + 0.43);
        }
        let t = [r[2] - 0.5 - (w * 0.24).min(2.4), r[1] + c + 0.6, r[2] - 0.4, r[3] - 1.9];
        if t[3] - t[1] > 1.2 {
            self.trough(t, z, 0.45, 0.8);
            let k = ro((t[3] - t[1]) / 3.6).max(1);
            let h = cl(zt - z - 1.6, 3.5, 7.5);
            for i in 0..k { self.tree((t[0] + t[2]) / 2.0, t[1] + (t[3] - t[1]) * (i as f64 + 0.5) / k as f64, z + 0.4, h, (h * 0.24).min(1.5)) }
            self.bench(t[0] - 0.6, (t[1] + t[3]) / 2.0, z, (t[3] - t[1] - 0.6).min(3.2), false);
        }
    }
}
fn area(p: &[V2]) -> f64 { (0..p.len()).map(|i| { let (a, b) = (p[i], p[(i + 1) % p.len()]); a[0] * b[1] - b[0] * a[1] }).sum::<f64>() / 2.0 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d, n) = (lot.w, lot.d, lot.floors as i64);
    m.soft = vec!["Green".into(), "Leaf".into()];
    let fb = if n < 8 { 2 } else if n < 20 { 3 } else if n < 36 { 4 } else if n < 60 { 5 } else { 7 }.min(n - 2).max(1);
    let s = w.min(d);
    let b = [-w / 2.0 + 0.45, -d / 2.0 + 0.45, w / 2.0 - 0.45, d / 2.0 - 0.45];
    let t = inset(b, cl(s * 0.052, 0.8, 1.9));
    let aim = 3.1 + cl((s - 18.0) * 0.022, 0.0, 0.7) + cl((n as f64 - 32.0) * 0.014, 0.0, 0.6);
    let (tw, td) = (t[2] - t[0], t[3] - t[1]);
    let least = if lot.shape == 3 { 4 } else { 3 }; // (a shaft of the cluster is two bays wide at least)
    let (nx, ny) = (ro(tw / aim).max(least), ro(td / aim).max(least));
    let mut b = B {
        m, w, d, n, ground: lot.ground, fb, bz: fb as f64 * FL, pz: 0.15, b, t, nx, ny, bx: tw / nx as f64, by: td / ny as f64,
        gr: if n < 18 { 2 } else if n < 44 { 3 } else if n < 64 { 4 } else { 5 }, fw: 0.46 + cl((s - 20.0) * 0.006, 0.0, 0.14), bl: vec![], dice: Dice::at(w, d, n as f64), area: 0.0, info: Info::default(),
    };
    match lot.shape { 1 => b.crown(), 2 => b.sails(), _ => b.cluster() }
    b.base();
    b.info.area = b.area + fb as f64 * (b.b[2] - b.b[0]) * (b.b[3] - b.b[1]);
    b.info.pave = b.pz;
    b.info
}

//! BRONZE FRAME, after the Seagram Building (New York, Mies van der Rohe, 1958) and 270 Park Avenue (Foster, 2025):
//! bronze fronts in tall bays (south and north) held between stone end walls (east and west) that stand a little proud
//! and rise past the roof as open portals. Every step falls on a bay line, on a garden floor between two groups of
//! floors, or on the rail in the middle of a group.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
const REC: f64 = 0.78; // the glass lies this far behind the bronze
const PW: f64 = 0.82; // a pier's width
const TW: f64 = 1.12; // the stone walls' thickness
const PRO: f64 = 0.30; // stone in front of bronze on the end walls
const BM: f64 = 0.62; // a beam's height
const PAR: f64 = 1.05; // parapet
const COP: f64 = 0.42; // and its coping
const RISE: f64 = 3.3; // the stone portals above the roof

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
/// drawn in by k on every side, but never by more than 30 percent of its width or depth
fn core(r: R4, kx: f64, ky: f64) -> R4 { let (x, y) = (kx.min((r[2] - r[0]) * 0.3), ky.min((r[3] - r[1]) * 0.3)); [r[0] + x, r[1] + y, r[2] - x, r[3] - y] }
fn ring(r: R4) -> Vec<V2> { rect(r[0], r[1], r[2], r[3]) }
/// the four walls of a rectangle: south, east, north, west
fn sides(r: R4) -> [Edge; 4] {
    let w = |a: V2, d: V2, l: f64| { let d = [d[0] * l.signum(), d[1] * l.signum()]; Edge { a, d, o: [d[1], -d[0]], l: l.abs() } };
    [w([r[0], r[1]], [1.0, 0.0], r[2] - r[0]), w([r[2], r[1]], [0.0, 1.0], r[3] - r[1]), w([r[2], r[3]], [-1.0, 0.0], r[2] - r[0]), w([r[0], r[3]], [0.0, -1.0], r[3] - r[1])]
}
/// the same wall seen from behind
fn flip(s: &Edge) -> Edge { Edge { a: [s.a[0] + s.d[0] * s.l, s.a[1] + s.d[1] * s.l], d: [-s.d[0], -s.d[1]], o: [-s.o[0], -s.o[1]], l: s.l } }
/// a point of wall s: u along it, o in front of it, z up
fn on(s: &Edge, u: f64, o: f64, z: f64) -> V3 { [s.a[0] + s.d[0] * u + s.o[0] * o, s.a[1] + s.d[1] * u + s.o[1] * o, z] }

/// One upright volume: r to the outside of the stone walls (x) and the face of the bronze (y).
#[derive(Clone, Default)]
struct Block {
    id: usize, r: R4, nx: i64, ny: i64, mg: f64, z0: f64, z1: f64, stone: bool,
    levels: Vec<V2>, gaps: Vec<V2>, rails: Vec<f64>,
    rim: bool, // the end walls close with a stone rim instead of an open portal
}
impl Block {
    fn sd(&self) -> [Edge; 4] { sides(self.r) }
    /// the bays of side k: first and last line along the wall, their number, how far the bronze lies behind the edge
    fn field(&self, k: usize) -> (f64, f64, usize, f64) {
        let l = self.sd()[k].l;
        if self.stone { return (0.0, l, if k % 2 == 0 { self.nx } else { self.ny } as usize, 0.0) }
        if k % 2 == 0 { (TW, l - TW, self.nx as usize, 0.0) } else { (self.mg, l - self.mg, self.ny as usize, PRO) }
    }
}

struct B<'a> {
    m: &'a mut Mesh, w: f64, d: f64, n: i64, shape: u8, ground: u8,
    fb: i64, bz: f64, pz: f64, sof: f64, // floors and height of the open foot, the paving, the underside of its beam
    x: V2, y: V2, // the building's own ground: left, right, front, back
    bay: f64, aim: f64, // a bay's width and a group's number of floors: larger on a big or tall building, so that it does not turn to wallpaper
    bl: Vec<Block>, br: Vec<Block>, sp: Option<Block>, // blocks that hide one another; all bronze ones; the stone spine
    area: f64, info: Info,
}

impl B<'_> {
    // ------------------------------------------------------------------------------------------------------ tools
    #[allow(clippy::too_many_arguments)]
    fn bar(&mut self, s: &Edge, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        if u1 - u0 < 0.02 || z1 - z0 < 0.02 { return }
        self.m.obox(mat, on(s, (u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [s.d[0], s.d[1], 0.0], [-s.o[0], -s.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    #[allow(clippy::too_many_arguments)]
    fn sq(&mut self, s: &Edge, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) { self.m.quad(mat, on(s, u0, o, z0), on(s, u1, o, z0), on(s, u1, o, z1), on(s, u0, o, z1)) }
    fn glass(&mut self, s: &Edge, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        self.m.quad_uv("Glass", on(s, u0, o, z0), on(s, u1, o, z0), on(s, u1, o, z1), on(s, u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [s.l, z1])
    }
    fn flat(&mut self, mat: &str, r: R4, z: f64) { let q = ring(r); let p: Vec<V3> = q.iter().map(|p| at(*p, z)).collect(); self.m.poly_uv(mat, &p, &q, [0.0; 2]) }
    fn under(&mut self, mat: &str, r: R4, z: f64) { let mut q = ring(r); q.reverse(); let p: Vec<V3> = q.iter().map(|p| at(*p, z)).collect(); self.m.poly_uv(mat, &p, &q, [0.0; 2]) }
    /// a rounded lump of leaves: rings of (radius, height)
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
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64) {
        if !self.m.near() { return } // a bed is one hedge further off
        let mut d = Dice::at(x, y, z);
        let mat = if d.random() < 0.62 { "Green" } else { "Leaf" };
        // high up nobody comes close enough to count the leaves
        if z > 45.0 { self.blob(&mut d, mat, x, y, z, r, h, 5, &[[0.95, 0.0], [0.62, 0.9]]) } else { self.blob(&mut d, mat, x, y, z, r, h, 6, &[[0.9, 0.0], [1.0, 0.5], [0.45, 0.97]]) }
    }
    /// a bed further off: one low hedge
    fn hedge(&mut self, r: R4, z: f64, h: f64) { self.m.bx(if self.m.l == 1 { "Bed~" } else { "Hedge~" }, r[0], r[1], z, r[2], r[3], z + h, "b") }
    fn tree(&mut self, x: f64, y: f64, z: f64, h: f64, r: f64) {
        const CROWN: [V2; 5] = [[0.35, -1.0], [0.92, -0.5], [1.0, 0.1], [0.62, 0.72], [0.15, 1.0]];
        let mut d = Dice::at(x, y, z);
        let h = h + d.random();
        let a = d.random() * 6.28;
        let (c, q) = (a.cos(), a.sin());
        let mat = if d.random() < 0.4 { "Leaf" } else { "Green" };
        if self.m.l > 0 {
            if self.m.l == 1 { self.m.bx("Wood", x - 0.11, y - 0.11, z, x + 0.11, y + 0.11, z + h * 0.62, "bt") }
            let (n, pr): (usize, &[V2]) = self.m.pick((5, &[[0.5, -1.0], [1.05, -0.1], [0.45, 0.9]]), (5, &[[0.5, -1.0], [1.05, -0.1], [0.45, 0.9]]), (4, &[[0.8, -0.9], [0.8, 0.7]]));
            return self.blob(&mut d, mat, x, y, z + h - r * 1.05, r * 1.02, r * 1.05, n, pr);
        }
        self.m.bx("Wood", x - 0.11, y - 0.11, z, x + 0.11, y + 0.11, z + h * 0.62, "bt");
        self.blob(&mut d, mat, x + c * r * 0.25, y + q * r * 0.25, z + h - r * 0.8, r * 0.88, r * 0.82, 7, &CROWN);
        self.blob(&mut d, mat, x - c * r * 0.5, y - q * r * 0.5, z + h - r * 1.45, r * 0.68, r * 0.6, 7, &CROWN);
    }
    /// a stone trough of earth with a row of shrubs
    fn planter(&mut self, a: V2, b: V2, z: f64, h: f64, step: f64, tall: f64) {
        let r = [a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1])];
        let (lx, ly) = (r[2] - r[0], r[3] - r[1]);
        if self.m.l == 2 { return if lx.min(ly) > 0.95 { self.hedge(r, z, h + tall * 0.72) } }
        self.m.bx("Stone", r[0], r[1], z, r[2], r[3], z + h, "bt");
        if !self.m.near() { return self.hedge(inset(r, 0.12), z + h * 0.8, h * 0.2 + tall * 0.72) }
        self.flat("Stone", r, z + h);
        self.flat(if lx.min(ly) > 1.6 { "Leaf" } else { "Soil" }, inset(r, 0.1), z + h + 0.03); // a broad bed has ground cover between its shrubs
        let mut d = Dice::at(r[0], r[1], z);
        let k = ro(lx.max(ly) / step).max(1);
        let s = (lx.min(ly) * 0.62).min(0.8);
        for i in 0..k {
            let t = (i as f64 + 0.5) / k as f64;
            let p = [r[0] + lx * if lx >= ly { t } else { 0.5 }, r[1] + ly * if ly > lx { t } else { 0.5 }];
            self.bush(p[0], p[1], z + h, s * (0.85 + 0.3 * d.random()), tall * (0.6 + 0.6 * d.random()));
        }
    }
    fn bench(&mut self, x: f64, y: f64, z: f64, l: f64, along_x: bool) {
        if !self.m.near() || l < 1.0 { return }
        let (a, b) = if along_x { (l / 2.0, 0.25) } else { (0.25, l / 2.0) };
        self.m.bx("Wood", x - a, y - b, z + 0.40, x + a, y + b, z + 0.52, "");
        for t in [-0.7, 0.7] {
            let (cx, cy) = if along_x { (x + a * t, y) } else { (x, y + b * t) };
            self.m.bx("Stone", cx - 0.18, cy - 0.18, z, cx + 0.18, cy + 0.18, z + 0.40, "bt");
        }
    }
    // ----------------------------------------------------------------------------------------------------- blocks
    /// how high a neighbour hides this wall at u
    fn cover(&self, b: &Block, s: &Edge, u: f64) -> f64 {
        let p = on(s, u, 0.6, 0.0);
        self.bl.iter().filter(|c| c.id != b.id && c.r[0] < p[0] && p[0] < c.r[2] && c.r[1] < p[1] && p[1] < c.r[3] && c.z0 < b.z1 - 0.1).fold(0.0, |z, c| c.z1.max(z))
    }
    fn covers(&self, b: &Block, k: usize) -> Vec<f64> {
        let (s, (ua, ub, n, _)) = (b.sd()[k], b.field(k));
        (0..n).map(|j| self.cover(b, &s, ua + (ub - ua) / n as f64 * (j as f64 + 0.5))).collect()
    }
    /// the crown of a block: does group g end in one, and where it starts. One dark floor of close fins, two on a tall building.
    fn crown(&self, b: &Block, g: usize) -> (bool, f64) {
        let [za, zb] = b.levels[g];
        if g + 1 < b.levels.len() || zb - za < 2.5 * FL { return (false, zb) }
        (true, zb - if self.n >= 34 && !b.rim && zb - za > 5.5 * FL { 2.0 } else { 1.0 } * FL)
    }
    /// The same wall from far off: one flat face a group in the average colour of its frame, fins and glass, the garden
    /// floors as deep slots, the coping.
    fn far_side(&mut self, b: &Block, k: usize) {
        let s = b.sd()[k];
        let (ua, ub, n, q) = b.field(k);
        let (p, f, cv) = ((ub - ua) / n as f64, -q, self.covers(b, k));
        let l = |j: usize| ua + p * j as f64;
        let lap = |i: usize, j: usize| (l(i) - if i > 0 { 0.7 } else { 0.0 }, l(j) + if j < n { 0.7 } else { 0.0 }); // beside a neighbour the face runs on behind it, or a slit shows
        let big = self.w * self.d > 1500.0; // broader panes there, so more of the dark shows
        for (g, &[za, zb]) in b.levels.iter().enumerate() {
            let last = g == b.levels.len() - 1;
            let (crown, zc) = self.crown(b, g);
            for (i, j, z) in runs(&cv, za, zb).1 {
                let (u, v) = (l(i), l(j));
                let (cu, cv) = lap(i, j);
                self.sq(&s, if k == 0 { "Front~" } else { "Flank~" }, cu, cv, f - 0.12, z, if last && !crown { zb + PAR } else { zc });
                for a in i..j { // the dark of each bay, as much of it as shows between its deep piers
                    let e = |a: usize| if big { 0.2 } else if a == 0 || a == n { 0.55 } else { PW / 2.0 + 0.4 };
                    self.sq(&s, ["Far~", "Side~", "Back~", "Back~"][k], l(a) + e(a), l(a + 1) - e(a + 1), f - 0.07, z + BM, if crown { zc } else if last { zb + PAR } else { zb - BM })
                }
                for &zr in &b.rails { if z + 1.5 < zr && zr < zc - 1.5 { self.sq(&s, "Rail~", u, v, f - 0.04, zr - 0.3, zr + 0.55) } }
                if crown { self.sq(&s, "Crown~", cu, cv, f - 0.12, zc, zb + PAR) }
                if last {
                    if !(b.rim && k % 2 == 1) { self.bar(&s, "Bronze", u, v, f - 0.84, f + 0.28, zb + PAR, zb + PAR + COP, "b") }
                    self.sq(&flip(&s), "Louvre", s.l - v, s.l - u, 0.80 - f, zb, zb + PAR);
                }
            }
        }
        // the piers themselves, in one from the foot to the parapet
        let e = if big { 0.26 } else { 0.36 };
        for a in 1..n {
            let z = cv[a - 1].min(cv[a]).max(b.levels.first().map_or(b.z1, |g| g[0]));
            if z < b.z1 - 0.1 { self.sq(&s, "Pier~", l(a) - e, l(a) + e, f - 0.02, z, b.z1 + PAR) }
        }
        for &[za, zb] in &b.gaps {
            for (i, j, z) in runs(&cv, za, zb).1 {
                let (u, v) = lap(i, j);
                self.sq(&s, "Gap~", u, v, f - 0.6, z, zb);
                let q = [on(&s, u, f - 0.12, z), on(&s, v, f - 0.12, z), on(&s, v, f - 0.6, z), on(&s, u, f - 0.6, z)];
                self.m.quad("Hedge~", q[0], q[1], q[2], q[3]);
            }
        }
    }
    fn bronze_side(&mut self, b: &Block, k: usize) {
        if self.m.l == 2 { return self.far_side(b, k) }
        let s = b.sd()[k];
        let (ua, ub, n, q) = b.field(k);
        let p = (ub - ua) / n as f64;
        let l: Vec<f64> = (0..=n).map(|j| ua + p * j as f64).collect();
        let (f, g) = (-q, -q - REC);
        let rim = b.rim && k % 2 == 1;
        let lip = if q > 0.0 { 0.27 } else { 0.32 }; // how far coping and foot beam stand out, just past the ribs
        let cv = self.covers(b, k);
        let nf = (ro(p / if self.w * self.d > 1500.0 { 1.8 } else { 1.36 }) - 1).max(1) as usize; // broader panes on a very big building
        let railed = |z: f64| b.rails.iter().any(|r| (z - r).abs() < 0.3);
        for (gi, &[za, zb]) in b.levels.iter().enumerate() {
            let last = gi == b.levels.len() - 1;
            let (zs, run) = runs(&cv, za, zb);
            let (crown, zc) = self.crown(b, gi);
            for &(i, j, z) in &run {
                let (u, v) = (l[i], l[j]);
                let near = self.m.near();
                if near { self.glass(&s, u, v, g, z, zb) } else { self.sq(&s, if k == 0 { "Bay~" } else { "Dusk~" }, u, v, g + 0.02, z, zb) } // glass and floors in one colour
                for fl in if near { ro(z / FL) + 1..ro(zc / FL) } else { 0..0 } { // a dark bronze band at every floor, deep behind the fins
                    let h = fl as f64 * FL;
                    if railed(h) { continue }
                    self.bar(&s, "Louvre", u, v, g, g + 0.09, h - 0.26, h + 0.26, "bklr")
                }
                self.bar(&s, "Bronze", u, v, g - 0.05, f + 0.04, z, z + BM, if gi > 0 { "bk" } else { "k" });
                if !last { self.bar(&s, "Bronze", u, v, g - 0.05, f + 0.04, zb - BM, zb, "k") }
                for &zr in &b.rails { if z + 1.5 < zr && zr < zc - 1.5 { self.bar(&s, "Bronze", u, v, g, f - 0.26, zr - 0.24, zr + 0.24, if near { "k" } else { "bklr" }) } }
                if last {
                    // against a taller neighbour the parapet runs on over the last pier
                    let (u, v) = (u - if i > 0 { 0.46 } else { 0.0 }, v + if j < n { 0.46 } else { 0.0 });
                    if !rim { self.bar(&s, "Bronze", u, v, f - 0.84, f + lip, zb + PAR, zb + PAR + COP, "") } // coping
                    self.bar(&s, "Louvre", u, v, f - 0.80, f - 0.40, zb - 0.2, zb + PAR, "bt");
                }
                if crown {
                    if self.m.near() { self.sq(&s, "Louvre", u, v, g + 0.12, zc, zb) } else { self.sq(&s, "Louvre", u, v, f - 0.42, zc, zb + PAR) }
                    self.bar(&s, "Bronze", u, v, g, f - 0.16, zc - 0.28, zc + 0.16, "k");
                }
                for a in i..j {
                    for t in 1..=nf {
                        let (u, z1) = (l[a] + p * t as f64 / (nf + 1) as f64, if crown { zc } else if last { zb + PAR } else { zb - BM });
                        if near { self.bar(&s, "Bronze", u - 0.08, u + 0.08, g, g + 0.22, z + BM, z1, "bkt") } else { self.sq(&s, "Bronze", u - 0.11, u + 0.11, g + 0.2, z + BM, z1) }
                    }
                    if crown {
                        let k = (nf + 1) * 2;
                        for t in 1..k { let u = l[a] + p * t as f64 / k as f64; if near { self.bar(&s, "Bronze", u - 0.11, u + 0.11, f - 0.42, f - 0.14, zc + 0.16, zb + PAR, "bkt") } else { self.sq(&s, "Bronze", u - 0.14, u + 0.14, f - 0.14, zc + 0.16, zb + PAR) } }
                    }
                }
            }
            let head = if rim { zb + PAR - 0.25 } else { zb + PAR };
            let top = if last { head } else { zb - BM };
            for j in 0..=n {
                let z0 = [j.wrapping_sub(1), j].iter().filter_map(|&i| zs.get(i)).copied().filter(|z| *z < zb - 0.1).fold(f64::INFINITY, f64::min);
                if z0.is_infinite() { continue }
                let z = z0 + BM;
                let (u0, u1) = if j == 0 { (l[0], l[0] + 0.30) } else if j == n { (l[n] - 0.30, l[n]) } else { (l[j] - PW / 2.0, l[j] + PW / 2.0) };
                self.bar(&s, "Bronze", u0, u1, g, f, z, top, "bkt");
                if 0 < j && j < n { self.rib(&s, l[j], f, if gi == 0 || z0 > za + 0.1 { z0 + 0.02 } else { z0 }, if last { head } else { zb }) }
            }
        }
        for &[za, zb] in &b.gaps { // garden floors
            let (zs, run) = runs(&cv, za, zb);
            for &(i, j, z) in &run {
                if z > za + 0.1 { continue }
                if !self.m.near() { // one long bed from further off
                    let (c, e) = (on(&s, l[i] + 0.12, f - 0.14, 0.0), on(&s, l[j] - 0.12, f - 1.02, 0.0));
                    self.planter([c[0], c[1]], [e[0], e[1]], za, 0.62, 1.25, 1.25);
                    continue
                }
                for a in i..j {
                    let (u0, u1) = (l[a] + if a > 0 { PW / 2.0 } else { 0.0 } + 0.12, l[a + 1] - if a + 1 < n { PW / 2.0 } else { 0.0 } - 0.12);
                    let (c, e) = (on(&s, u0, f - 0.14, 0.0), on(&s, u1, f - 1.02, 0.0));
                    self.planter([c[0], c[1]], [e[0], e[1]], za, 0.62, 1.25, 1.25);
                }
            }
            for j in 1..n { if zs[j - 1].min(zs[j]) < za + 0.1 { self.bar(&s, "Bronze", l[j] - PW * 0.42, l[j] + PW * 0.42, f - 0.74, f - 0.05, za, zb, if self.m.near() { "bt" } else { "btk" }) } }
        }
    }
    /// a rolled steel section standing on the face of a pier, the mark of the Seagram Building
    fn rib(&mut self, s: &Edge, u: f64, f: f64, z0: f64, z1: f64) {
        if !self.m.near() || (z0 > 60.0 && self.w * self.d > 1500.0) { return self.bar(s, "Bronze", u - 0.22, u + 0.22, f, f + 0.24, z0, z1, "btk") }
        self.bar(s, "Bronze", u - 0.10, u + 0.10, f, f + 0.15, z0, z1, "btkf");
        self.bar(s, "Bronze", u - 0.23, u + 0.23, f + 0.15, f + 0.25, z0, z1, "k");
    }
    fn gap_core(&mut self, b: &Block) {
        if self.m.l == 2 { return }
        for &[za, zb] in &b.gaps {
            let r = [b.r[0] + PRO + 0.05, b.r[1] + 0.05, b.r[2] - PRO - 0.05, b.r[3] - 0.05];
            self.flat("Pave", r, za + 0.03);
            self.under("Roof", r, zb - 0.02);
            for s in sides(core(b.r, PRO + 2.1, 2.1)) {
                self.glass(&s, 0.0, s.l, 0.0, za, zb);
                let m = ro(s.l / if za > 110.0 { 2.9 } else { 1.95 }).max(2); // wider panes where nobody comes close
                for t in 0..=m { let u = s.l * t as f64 / m as f64; self.bar(&s, "Bronze", u - 0.07, u + 0.07, 0.0, 0.14, za, zb, "bkt") }
            }
            for k in [0, 2] {
                let (s, (ua, ub, n, _), cv) = (b.sd()[k], b.field(k), self.covers(b, k));
                let p = (ub - ua) / n as f64;
                let c: Vec<usize> = (0..n).filter(|j| cv[*j] > za + 0.1).collect();
                if let (Some(&a), Some(&e)) = (c.first(), c.last()) {
                    self.bar(&s, "Stone", ua + p * a as f64 - if a == 0 { TW - 0.12 } else { 0.0 }, ua + p * (e + 1) as f64 + if e == n - 1 { TW - 0.12 } else { 0.0 }, -2.2, 0.0, za, zb, "bt")
                }
            }
        }
    }
    /// end walls: two broad piers and an open portal above the roof
    fn stone_ends(&mut self, b: &Block, zfoot: f64) {
        let portal = !b.rim;
        let zt = b.z1 + if portal { RISE } else { PAR + COP + 0.1 };
        // joints where a group of floors starts and ends, and evenly between, two or three floors apart
        let mut lines: Vec<f64> = vec![];
        for g in &b.levels { let k = ro((g[1] - g[0]) / (if self.n > 60 { 3.2 } else { 2.0 } * FL)).max(1); lines.extend((0..=k).map(|i| g[0] + (g[1] - g[0]) * i as f64 / k as f64)) }
        lines.retain(|z| zfoot + 0.5 < *z && *z < zt - 1.0 && self.m.near());
        for k in [1, 3] {
            let s = b.sd()[k];
            for (c, (u0, u1)) in [(-PRO, b.mg), (s.l - b.mg, s.l + PRO)].into_iter().enumerate() {
                // in lengths of some 60 m: a sliver as tall as a skyscraper sorts badly
                let parts = ((zt - zfoot) / 60.0).ceil().max(1.0) as usize;
                let h = (zt - zfoot) / parts as f64;
                for i in 0..parts { self.bar(&s, "Stone", u0, u1, -TW, 0.0, zfoot + h * i as f64, zfoot + h * (i + 1) as f64, match (i > 0 || zfoot < 1.0, i + 1 < parts) { (true, true) => "bt", (true, false) => "b", (false, true) => "t", _ => "" }) }
                let front = (k == 1) == (c == 0);
                let t = b.sd()[if front { 0 } else { 2 }];
                let f = if (k == 3) == front { (0.0, TW) } else { (t.l - TW, t.l) };
                for z in &lines { self.sq(&s, "Joint", u0, u1, 0.015, z - 0.045, z + 0.045); self.sq(&t, "Joint", f.0, f.1, PRO + 0.015, z - 0.045, z + 0.045) }
            }
            let h = 0.95;
            if portal {
                self.bar(&s, "Stone", b.mg, s.l - b.mg, -TW + 0.1, -0.06, zt - h, zt - 0.06, "lr");
                let (ua, ub, n, _) = b.field(k);
                if self.m.mid() { for j in 1..n { let u = ua + (ub - ua) * j as f64 / n as f64; self.bar(&s, "Bronze", u - PW * 0.36, u + PW * 0.36, -TW + 0.3, -0.34, b.z1 + PAR + COP, zt - h, "bt") } }
            } else { self.bar(&s, "Stone", b.mg, s.l - b.mg, -TW + 0.06, -0.02, b.z1 + PAR - 0.25, zt - 0.05, "lr") }
        }
    }
    fn roof(&mut self, b: &Block, tray: bool) -> R4 {
        let r = b.r;
        let z = b.z1 + 0.05;
        self.flat("Roof", [r[0] + PRO + 0.3, r[1] + 0.45, r[2] - PRO - 0.3, r[3] - 0.45], z);
        for c in self.bl.clone() {
            if c.id == b.id || c.z1 < b.z1 { continue }
            let (x0, x1) = (r[0].max(c.r[0]) + PRO + 0.3, r[2].min(c.r[2]) - PRO - 0.3);
            if (c.r[1] - r[3]).abs() < 0.1 { self.flat("Roof", [x0, r[3] - 0.45, x1, r[3]], z) }
            if (c.r[3] - r[1]).abs() < 0.1 { self.flat("Roof", [x0, r[1], x1, r[1] + 0.45], z) }
        }
        let q = [r[0] + TW + 0.12, r[1] + 0.90, r[2] - TW - 0.12, r[3] - 0.90];
        // a strip too narrow for a rooftop of the player's gets the design's own planting
        if tray && (q[2] - q[0]).min(q[3] - q[1]) < 2.9 { self.garden(q, z); return q }
        if tray { self.info.trays.push(Tray { x0: q[0], y0: q[1], x1: q[2], y1: q[3], z: b.z1 + 0.06 }) }
        q
    }
    /// A finished roof garden on a lower slab: a bed along the parapets, then lawns with trees and timber decks with
    /// benches by turns along its longer side.
    fn garden(&mut self, q: R4, z: f64) {
        let [x0, y0, x1, y1] = q;
        let (w, d, e) = (x1 - x0, y1 - y0, 0.25);
        self.flat("Pave", q, z + 0.03);
        let bw = (w.min(d) * if w.min(d) < 2.9 { 0.32 } else { 0.2 }).min(1.3);
        if self.m.l == 2 && bw <= 0.95 { self.hedge([x0 + e, y0 + e, x1 - e, y0 + e + bw], z, 1.2) } // a narrow bed, too thin for `planter` from afar
        self.planter([x0 + e, y0 + e], [x1 - e, y0 + e + bw], z + 0.03, 0.45, 1.25, 1.1);
        self.planter([x0 + e, y0 + e + bw + 0.05], [x0 + e + bw, y1 - e], z + 0.03, 0.45, 1.25, 1.1);
        let a = [x0 + e + bw + 0.95, y0 + e + bw + 0.95, x1 - 0.8, y1 - 1.0];
        let (la, lb) = (a[2] - a[0], a[3] - a[1]);
        let long = la >= lb;
        let (len, dep) = if long { (la, lb) } else { (lb, la) };
        if dep > 1.1 && len > 2.0 {
            let k = ro(len / 8.5).max(1);
            let p = len / k as f64;
            for i in 0..k {
                let b0 = p * i as f64;
                let part = |u: f64, v: f64| if long { [a[0] + u, a[1], a[0] + v, a[3]] } else { [a[0], a[1] + u, a[2], a[1] + v] };
                let lawn = part(b0, b0 + if p > 4.0 { p * 0.56 } else { p });
                self.m.bx("Stone", lawn[0] - 0.12, lawn[1] - 0.12, z + 0.03, lawn[2] + 0.12, lawn[3] + 0.12, z + 0.16, "b");
                if self.m.l == 2 { self.flat("Leaf", lawn, z + 0.24) } else { self.m.bx("Leaf", lawn[0], lawn[1], z + 0.03, lawn[2], lawn[3], z + 0.24, "b") }
                let (cx, cy) = ((lawn[0] + lawn[2]) / 2.0, (lawn[1] + lawn[3]) / 2.0);
                let t = ((if long { lawn[2] - lawn[0] } else { lawn[3] - lawn[1] }) * 0.27, ((dep - 1.6) * 0.3).max(0.0));
                for (u, v) in if p > 4.0 { &[(-1.0, -1.0), (1.0, 1.0)][..] } else { &[(0.0, 0.0)][..] } { let (u, v) = if long { (u * t.0, v * t.1) } else { (v * t.1, u * t.0) }; self.tree(cx + u, cy + v, z + 0.2, 3.7, 1.3) }
                if p > 4.0 {
                    let deck = part(b0 + p * 0.56 + 0.5, b0 + p - if i < k - 1 { 0.5 } else { 0.0 });
                    self.m.bx("Wood", deck[0], deck[1], z + 0.03, deck[2], deck[3], z + 0.15, "b");
                    let (cx, cy) = ((deck[0] + deck[2]) / 2.0, (deck[1] + deck[3]) / 2.0);
                    if long { for x in [deck[0] + 0.45, deck[2] - 0.45] { self.bench(x, cy, z + 0.15, (dep - 0.6).min(2.4), false) } }
                    else { for y in [deck[1] + 0.45, deck[3] - 0.45] { self.bench(cx, y, z + 0.15, (dep - 0.6).min(2.4), true) } }
                    if dep > 6.0 { self.planter([cx - 0.7, cy - 0.7], [cx + 0.7, cy + 0.7], z + 0.15, 0.5, 1.4, 1.2) }
                }
            }
        }
        let k = ((w / 6.0) as i64).max(2);
        for i in 0..k {
            let t = Dice::at(x0, y0, i as f64).random();
            self.tree(x0 + 1.2 + (w - 2.4) * (i as f64 + 0.3 + 0.4 * t) / k as f64, y0 + e + bw / 2.0, z + 0.4, 3.4, 1.15)
        }
    }
    // ------------------------------------------------------------------------------------------------ stone spine
    fn stone_side(&mut self, b: &Block, k: usize) {
        let s = b.sd()[k];
        let n = b.field(k).2;
        let p = s.l / n as f64;
        // (a narrow slot is a shallow one, or its stone sides are all that shows and the slots of two walls meet in the corner)
        let sw = 0.44 * p;
        let g = -(sw * 0.36).min(0.75);
        let zc = self.covers(b, k).into_iter().fold(0.0, f64::max);
        let lv: Vec<V2> = b.levels.iter().copied().filter(|q| q[1] > zc + 0.5).collect();
        if lv.is_empty() { return }
        let z0 = if zc > 1.0 { zc } else { 0.0 };
        let zt = b.z1 + PAR + COP;
        let slot = |j: usize| (p * (j as f64 + 0.5) - sw / 2.0, p * (j as f64 + 0.5) + sw / 2.0);
        let near = self.m.near();
        if self.m.l == 2 { // the same with a dark strip for every slot
            self.sq(&s, "Stone", 0.0, s.l, 0.0, z0, zt);
            for g in &lv { for j in 0..n { let q = slot(j); let e = (q.1 - q.0) * 0.18; self.sq(&s, "Slot~", q.0 + e, q.1 - e, 0.03, g[0].max(zc) + 0.55, g[1] - 0.55) } }
            return
        }
        for j in 0..=n { self.sq(&s, "Stone", if j > 0 { slot(j - 1).1 } else { 0.0 }, if j < n { slot(j).0 } else { s.l }, 0.0, z0, zt) }
        for j in 0..n {
            let (u0, u1) = slot(j);
            let mut zz = z0;
            for &[za, zb] in &lv {
                let (a0, a1) = (za.max(zc) + 0.55, zb - 0.55);
                self.sq(&s, "Stone", u0, u1, 0.0, zz, a0);
                zz = a1;
                if near { self.glass(&s, u0, u1, g, a0, a1) } else { self.sq(&s, if k == 0 { "Bay~" } else { "Dusk~" }, u0, u1, g + 0.02, a0, a1) }
                for f in if near { (a0 / FL) as i64 + 1..(a1 / FL) as i64 + 1 } else { 0..0 } {
                    let h = f as f64 * FL;
                    if a0 + 0.6 < h && h < a1 - 0.6 && !b.rails.iter().any(|r| (h - r).abs() < 0.3) { self.bar(&s, "Louvre", u0, u1, g, g + 0.09, h - 0.26, h + 0.26, "bklr") }
                }
                for q in [[(u0, 0.0, a0), (u0, g, a0), (u0, g, a1), (u0, 0.0, a1)], [(u1, g, a0), (u1, 0.0, a0), (u1, 0.0, a1), (u1, g, a1)], [(u0, 0.0, a0), (u1, 0.0, a0), (u1, g, a0), (u0, g, a0)], [(u0, g, a1), (u1, g, a1), (u1, 0.0, a1), (u0, 0.0, a1)]] {
                    let q = q.map(|c| on(&s, c.0, c.1, c.2));
                    self.m.quad("Stone", q[0], q[1], q[2], q[3]);
                }
                for t in [1.0 / 3.0, 2.0 / 3.0] { let u = u0 + sw * t; if near { self.bar(&s, "Bronze", u - 0.09, u + 0.09, g, g + 0.24, a0, a1, "bkt") } else { self.sq(&s, "Bronze", u - 0.12, u + 0.12, g + 0.22, a0, a1) } }
                for &zr in &b.rails { if a0 + 1.0 < zr && zr < a1 - 1.0 { self.bar(&s, "Bronze", u0, u1, g, g + 0.35, zr - 0.24, zr + 0.24, "klr") } }
            }
            self.sq(&s, "Stone", u0, u1, 0.0, zz, zt);
        }
        if self.m.near() { for &z in lv.iter().flatten() { if z > z0 + 0.5 && z < b.z1 - 0.5 { self.sq(&s, "Joint", 0.0, s.l, 0.015, z - 0.05, z + 0.05) } } }
    }
    fn spine_top(&mut self, b: &Block) {
        let (z, r, t) = (b.z1, b.r, 0.5);
        let zt = z + PAR + COP;
        self.flat("Roof", inset(r, t), z + 0.05);
        for s in sides(r) {
            self.m.quad("Stone", on(&s, 0.0, 0.0, zt), on(&s, s.l, 0.0, zt), on(&s, s.l - t, -t, zt), on(&s, t, -t, zt));
            self.m.quad("Stone", on(&s, s.l - t, -t, z), on(&s, t, -t, z), on(&s, t, -t, zt), on(&s, s.l - t, -t, zt));
        }
        // a bronze blade canopy over the lift and fan rooms
        let small = (r[2] - r[0]).min(r[3] - r[1]) < 6.5;
        let q = inset(r, if small { 0.75 } else { 1.9 });
        let h = zt + 1.5;
        let (w, d) = (q[2] - q[0], q[3] - q[1]);
        let c = inset(q, if small { 0.4 } else { 0.55 });
        self.m.bx("Louvre", c[0], c[1], z + 0.05, c[2], c[3], h - 0.55, "bt");
        if self.m.l == 2 { return self.m.bx("Blades~", q[0], q[1], h - 0.5, q[2], q[3], h, "b") }
        for s in sides(c) {
            let m = ro(s.l / 0.8).max(3);
            for i in 0..=m { let u = s.l * i as f64 / m as f64; self.bar(&s, "Bronze", u - 0.1, u + 0.1, 0.0, 0.22, z + 0.05, h - 0.5, "bkt") }
        }
        for (k, s) in sides(q).iter().enumerate() { let e = 0.3 * (k % 2) as f64; self.bar(s, "Bronze", e, s.l - e, -0.3, 0.0, h - 0.5, h, "") }
        self.flat("Louvre", c, h - 0.5);
        let lng = w >= d;
        let m = ro(if lng { w } else { d } / 0.95).max(4);
        for i in 1..m {
            let t = i as f64 / m as f64;
            if lng { let x = q[0] + w * t; self.m.bx("Bronze", x - 0.14, q[1] + 0.3, h - 0.42, x + 0.14, q[3] - 0.3, h - 0.04, "b") }
            else { let y = q[1] + d * t; self.m.bx("Bronze", q[0] + 0.3, y - 0.14, h - 0.42, q[2] - 0.3, y + 0.14, h - 0.04, "b") }
        }
        if small { return }
        for s in sides(inset(r, 0.62)) {
            let (a, e) = (on(&s, 0.3, 0.0, 0.0), on(&s, s.l - 1.2, -0.95, 0.0));
            self.planter([a[0], a[1]], [e[0], e[1]], z + 0.05, 0.45, 1.3, 1.0)
        }
    }
    // -------------------------------------------------------------------------------------------------- the ground
    /// a bronze beam round the foot of the tower and a pale soffit
    fn base_beam(&mut self, b: &Block) {
        let z1 = b.levels.first().map_or(self.bz, |g| g[0]);
        for (k, s) in b.sd().iter().enumerate() {
            let ((ua, ub, n, q), cv) = (b.field(k), self.covers(b, k));
            let p = (ub - ua) / n as f64;
for (i, j, _) in runs(&cv, 0.0, self.bz).1 { self.bar(s, "Bronze", ua + p * i as f64, ua + p * j as f64, -q - REC - 0.1, -q + if q > 0.0 { 0.27 } else { 0.32 }, self.sof, z1, "lr") }
        }
        let r = b.r;
        self.under("Roof", [r[0] + 0.5, r[1] + 0.2, r[2] - 0.5, r[3] - 0.2], self.sof + 0.12);
    }
    fn columns(&mut self, b: &Block, z: f64) {
        let deep = if self.ground == 2 { 1.42 } else { 0.95 }; // among shops they reach back to the glass
        for (k, s) in b.sd().iter().enumerate() {
            let ((ua, ub, n, q), cv) = (b.field(k), self.covers(b, k));
            let p = (ub - ua) / n as f64;
            for j in 1..n {
                if cv[j - 1].min(cv[j]) > self.bz { continue }
                let (u, w) = (ua + p * j as f64, PW / 2.0);
                if self.m.l == 2 { self.bar(s, "Bronze", u - w, u + w, -q - deep, -q - 0.02, z, self.sof, "btk"); continue }
                self.bar(s, "Bronze", u - w, u + w, -q - deep, -q - 0.02, z + 0.42, self.sof, "bt");
                self.bar(s, "Stone", u - w - 0.12, u + w + 0.12, -q - deep - 0.12, -q + 0.10, z, z + 0.42, "b");
                self.bar(s, "Bronze", u - 0.10, u + 0.10, -q - 0.02, -q + 0.12, z + 0.42, self.sof, "btk");
                if self.ground == 2 && self.m.near() { self.bar(s, "Lamp", u - 0.12, u + 0.12, -q + 0.12, -q + 0.26, 2.45, 2.95, "k") }
            }
        }
    }
    /// A tall clear lobby: lit travertine behind bronze mullions, dark glass doors under a canopy. `clear`: on the south
    /// side the doors keep to the right of this line across the lot (a pavilion stands in front of the rest).
    fn lobby(&mut self, r: R4, z: f64, zt: f64, doors: &[usize], clear: f64) {
        for (k, s) in sides(r).iter().enumerate() {
            let m = ro(s.l / 2.0).max(2);
            let q = s.l / m as f64;
            let x = |i: i64| q * i as f64;
            self.sq(s, "Lobby", 0.0, s.l, 0.0, z, zt);
            let far = !self.m.near();
            if !far { for i in 0..=m { self.bar(s, "Bronze", x(i) - 0.08, x(i) + 0.08, 0.0, 0.24, z, zt, "bkt") } }
            self.bar(s, "Stone", 0.0, s.l, 0.0, 0.12, z, z + 0.22, "bk");
            self.bar(s, "Bronze", 0.0, s.l, 0.0, 0.17, z + 3.05, z + 3.25, "klr");
            if !doors.contains(&k) || (k == 0 && r[2] - clear < 1.0) { continue }
            let (mut a, mut e) = (m / 2 - 1, m / 2 + 1);
            if k == 0 && self.br[0].nx % 2 == 0 && m > 4 { // an even number of bays has a column on the axis: the door stands in the bay to its left
                let ((ua, ub, n, _), x0) = (self.br[0].field(0), self.br[0].r[0]);
                let c = x0 + ua + (ub - ua) * ((n - 1) / 2) as f64 / n as f64 + (ub - ua) * 0.5 / n as f64;
                a = (1..m - 2).min_by(|i, j| (r[0] + x(i + 1) - c).abs().total_cmp(&(r[0] + x(j + 1) - c).abs())).unwrap_or(a);
                e = a + 2;
            }
            if k == 0 && clear > r[0] { let i = (0..m).find(|i| r[0] + x(*i) > clear - 0.3).unwrap_or(m - 1); a = i.max((i + m) / 2 - 1); e = (a + 2).min(m) }
            if self.m.mid() { for i in a..e {
                self.glass(s, x(i) + 0.08, x(i + 1) - 0.08, 0.05, z + 0.02, z + 3.05);
                let u = x(i) + q / 2.0;
                self.bar(s, "Bronze", u - 0.05, u + 0.05, 0.05, 0.15, z, z + 3.05, "bkt");
                for t in [-0.22, 0.22] { self.bar(s, "Stone", u + t - 0.03, u + t + 0.03, 0.08, 0.2, z + 0.7, z + 1.9, "") }
            } }
            let c = on(s, (x(a) + x(e)) / 2.0, 0.0, 0.0);
            if k < 2 { self.info.doors.push([c[0], c[1]]) }
            self.bar(s, "Bronze", (x(a) - 0.35).max(0.0), (x(e) + 0.35).min(s.l), 0.0, 1.9, z + 3.25, z + 3.5, "k");
            if self.m.near() { self.sq(s, "Lamp", x(a), x(e), 1.915, z + 3.31, z + 3.43) }
        }
    }
    fn lamps(&mut self, pts: &[V2], z: f64) {
        if !self.m.near() { return }
        for &[x, y] in pts {
            self.m.bx("Stone", x - 0.2, y - 0.2, z, x + 0.2, y + 0.2, z + 0.16, "b");
            self.m.bx("Bronze", x - 0.1, y - 0.1, z + 0.16, x + 0.1, y + 0.1, z + 0.95, "bt");
            self.m.bx("Lamp", x - 0.13, y - 0.13, z + 0.95, x + 0.13, y + 0.13, z + 1.2, "");
        }
    }
    fn soffit_lights(&mut self, b: &Block) {
        if !self.m.near() { return }
        for k in [0, 2] {
            let (s, (ua, ub, n, _), cv) = (b.sd()[k], b.field(k), self.covers(b, k));
            let p = (ub - ua) / n as f64;
            for j in 0..n {
                if cv[j] > self.bz { continue }
                let u = ua + p * (j as f64 + 0.5);
                let (a, e) = (on(&s, u - 0.8, -1.7, 0.0), on(&s, u + 0.8, -2.0, 0.0));
                self.under("Lamp", [a[0].min(e[0]), a[1].min(e[1]), a[0].max(e[0]), a[1].max(e[1])], self.sof + 0.10);
            }
        }
    }
    fn lot(&mut self) {
        let (x, y) = (self.w / 2.0, self.d / 2.0);
        if self.ground == 2 { return self.m.bx("Pave", -x, -y, 0.0, x, y, self.pz, "b") }
        self.m.bx("Pave", -x, -y, 0.0, x, y, self.pz / 2.0, "b");
        self.m.bx("Pave", -x, -y + 0.45, self.pz / 2.0, x, y, self.pz, "b");
    }
    fn feet(&self) -> Vec<Block> { if self.shape == 3 { self.br[..1].to_vec() } else { self.br.clone() } }
    /// the lobbies under the tower, one a block, and the halls that join them
    fn lobby_rects(&self, ins: f64) -> Vec<R4> {
        let mut r: Vec<R4> = self.feet().iter().map(|b| core(b.r, ins, ins)).collect();
        let halls: Vec<R4> = r.windows(2).filter(|_| self.shape == 2).map(|w| [w[0][0].max(w[1][0]) + 0.35, w[0][3] - 0.6, w[0][2].min(w[1][2]) - 0.35, w[1][1] + 0.6]).filter(|q| q[2] - q[0] > 1.5).collect();
        if let Some(s) = &self.sp { let y = r[0][3] - 0.6; r.push([s.r[0] + 0.6, y, s.r[2] - 0.6, s.r[1] + 0.5]) }
        r.extend(halls);
        r
    }
    /// A two storey shopfront between two bronze columns: stall riser, pane, recessed door, a flat canopy out over the
    /// pavement with the name board standing on it, showroom window above. f = the face of the bronze.
    #[allow(clippy::too_many_arguments)]
    fn shop_bay(&mut self, k: usize, s: &Edge, u0: f64, u1: f64, f: f64, z: f64, i: usize, door: bool, ends: (bool, bool)) {
        let (g, w, zc, so) = (f - 1.35, u1 - u0, 3.55, self.sof + 0.1);
        let far = self.m.l == 2;
        if far { self.sq(s, "Shop~", u0, u1, f - 0.6, z, so) } else {
            self.glass(s, u0, u1, g, z + 0.5, so);
            self.bar(s, "Stone", u0, u1, g - 0.1, g + 0.18, z, z + 0.5, "bklr");
        }
        for u in [u0, u1 - 0.16] { self.bar(s, "Bronze", u, u + 0.16, g, g + 0.3, z, so, "bkt") }
        if door {
            let c = u0 + w * if i % 2 == 1 { 0.32 } else { 0.68 };
            if self.m.near() { self.door(s, c, g, z) }
            if k < 2 { let c = on(s, c, g + 0.4, 0.0); self.info.doors.push([c[0], c[1]]) }
        }
        for t in [1.0, 2.0] { let u = u0 + w * t / 3.0; self.bar(s, "Bronze", u - 0.05, u + 0.05, g, g + 0.12, z + 0.5, so, "bkt") }
        // the canopy: a thin bronze plate with a lit underside
        // it reaches out over the street in front; at the sides and back it stays inside the lot, where a neighbour may stand
        let (out, sb) = if k == 0 { (f + 1.15, f + 0.42) } else { (f + 0.42, f + 0.26) };
        self.bar(s, "Bronze", u0 - if ends.0 { 0.12 } else { 0.0 }, u1 + if ends.1 { 0.12 } else { 0.0 }, f + 0.02, out, zc - 0.22, zc, if far { "kblr" } else { "k" });
        self.bar(s, "Bronze", u0, u1, g, f + 0.02, zc - 0.22, zc, if far { "kflrtb" } else { "kflr" });
        self.bar(s, "Lamp", u0 + 0.3, u1 - 0.3, f - 0.10, f + 0.08, zc - 0.28, zc - 0.215, "t");
        let (a, b) = (u0 + 0.22, u1 - 0.22);
        self.bar(s, "Accent", a, b, sb, sb + 0.14, zc + 0.05, zc + 0.95, if far { "bklrt" } else { "" });
        for u in [a + 0.3, b - 0.3] { self.bar(s, "Bronze", u - 0.05, u + 0.05, f + 0.02, sb, zc, zc + 0.5, "bkf") }
        if b - a > 1.6 { let c = on(s, (a + b) / 2.0, sb + 0.14, zc + 0.5); self.info.boards.push(Board { x: c[0], y: c[1], z: c[2], face: s.o[1].atan2(s.o[0]), w: b - a, h: 0.9 }) }
        self.bar(s, "Bronze", u0, u1, g, g + 0.2, zc + 1.12, zc + 1.34, "klr");
    }
    /// a pair of glass doors in a bronze frame, in front of a pane that lies at g
    fn door(&mut self, s: &Edge, c: f64, g: f64, z: f64) {
        self.glass(s, c - 0.95, c + 0.95, g + 0.22, z + 0.06, z + 2.75);
        self.bar(s, "Bronze", c - 1.07, c - 0.95, g, g + 0.32, z, z + 2.87, "bk");
        self.bar(s, "Bronze", c + 0.95, c + 1.07, g, g + 0.32, z, z + 2.87, "bk");
        self.bar(s, "Bronze", c - 1.07, c + 1.07, g, g + 0.32, z + 2.75, z + 2.9, "k");
        self.bar(s, "Bronze", c - 0.05, c + 0.05, g + 0.2, g + 0.3, z, z + 2.75, "bkt");
        self.bar(s, "Stone", c - 1.2, c + 1.2, g + 0.15, g + 0.95, z, z + 0.07, "bk");
        for t in [-0.2, 0.2] { self.bar(s, "Lamp", c + t - 0.03, c + t + 0.03, g + 0.24, g + 0.36, z + 0.8, z + 1.7, "") }
    }
    /// the way up to the offices: a lit hall behind a stone portal, between the shops
    fn office_door(&mut self, s: &Edge, u0: f64, u1: f64, f: f64, z: f64) {
        let (g, c, so) = (f - 1.35, (u0 + u1) / 2.0, self.sof + 0.1);
        self.sq(s, "Lobby", u0, u1, g, z, so);
        let d = on(s, c, g + 0.4, 0.0);
        self.info.doors.insert(0, [d[0], d[1]]);
        for u in [u0, u1 - 0.42] { self.bar(s, "Stone", u, u + 0.42, g, f + 0.12, z, 4.75, "bk") }
        self.bar(s, "Stone", u0, u1, g, f + 0.12, 4.75, 5.5, "k");
        for t in [-1.0, 1.0] { let u = c + t * 1.07; self.bar(s, "Bronze", u - 0.06, u + 0.06, g, g + 0.32, z, 4.75, "bkt") }
        if self.m.near() { self.door(s, c, g + 0.02, z) }
        self.bar(s, "Bronze", u0 + 0.42, u1 - 0.42, g, f + 1.3, 3.55, 3.8, "k");
        self.sq(s, "Lamp", u0 + 0.6, u1 - 0.6, f + 1.315, 3.61, 3.73);
    }
    fn shops(&mut self, b: &Block) {
        for (k, s) in b.sd().iter().enumerate() {
            let ((ua, ub, n, q), cv) = (b.field(k), self.covers(b, k));
            let p = (ub - ua) / n as f64;
            for j in 0..n {
                if cv[j] > self.bz { continue }
                let (u0, u1) = (ua + p * j as f64 + if j > 0 { PW / 2.0 } else { 0.0 }, ua + p * (j + 1) as f64 - if j < n - 1 { PW / 2.0 } else { 0.0 });
                if k == 0 && b.id == 0 && j == n / 2 { self.office_door(s, u0, u1, -q, self.pz) } else { self.shop_bay(k, s, u0, u1, -q, self.pz, j, k < 3 && j % 2 == (k == 0 && n / 2 % 2 == 0) as usize, (j > 0, j < n - 1)) }
            }
        }
    }
    /// stone foot of the spine: plinth, tall slots down to the ground, a door with a canopy on the north side
    fn spine_foot(&mut self, b: &Block) {
        let (pz, sof) = (self.pz, self.sof);
        for k in [1, 2, 3] {
            let (s, n) = (b.sd()[k], b.field(k).2);
            let p = s.l / n as f64;
            let e = if k == 2 { 0.08 } else { -0.02 };
            self.bar(&s, "Joint", -e, s.l + e, -0.1, 0.08, pz, pz + 0.55, "bk");
            for j in 0..n {
                let (u, w) = (p * (j as f64 + 0.5), 0.22 * p);
                let dr = (k == 2 && j == n / 2) || (k == 1 && j == n - 1);
                let z0 = pz + if dr { 0.04 } else { 1.0 };
                if self.m.l == 2 { self.sq(&s, "Shop~", u - w, u + w, 0.03, z0, sof - 1.0); continue }
                self.bar(&s, "Bronze", u - w - 0.14, u + w + 0.14, 0.0, 0.16, z0, sof - 1.0, "bk");
                self.glass(&s, u - w, u + w, 0.18, z0, sof - 1.14);
                self.bar(&s, "Bronze", u - 0.06, u + 0.06, 0.18, 0.28, z0, sof - 1.14, "bkt");
                self.bar(&s, "Bronze", u - w, u + w, 0.18, 0.27, pz + 2.9, pz + 3.05, "klr");
                if dr { self.bar(&s, "Bronze", u - w - 0.6, u + w + 0.6, 0.1, if k == 2 { cl(self.d / 2.0 - b.r[3], 0.34, 1.5) } else { 0.55 }, pz + 3.05, pz + 3.25, "k") }
            }
        }
    }
    fn foot(&mut self, lobby: Option<(&[usize], f64)>) {
        self.lot();
        let gb = self.feet();
        for b in &gb {
            self.base_beam(b);
            self.columns(b, self.pz);
            if lobby.is_some() { self.soffit_lights(b) } else { self.shops(b) }
        }
        if let Some((first, clear)) = lobby {
            for (i, r) in self.lobby_rects(2.9).into_iter().enumerate() { self.lobby(r, self.pz, self.sof + 0.15, if i == 0 { first } else if i < gb.len() { &[1, 2] } else { &[] }, clear) }
        }
    }
    /// bronze strips in the paving, on the lines of the columns, from the kerb to the tower
    fn paving(&mut self, x0: f64, x1: f64) {
        if !self.m.near() { return }
        let b = &self.br[0];
        let (s, (ua, ub, n, _)) = (b.sd()[0], b.field(0));
        for j in 0..=n {
            let x = s.a[0] + ua + (ub - ua) * j as f64 / n as f64;
            if x > x0 && x < x1 { self.flat("Joint", [x - 0.09, -self.d / 2.0 + 0.6, x + 0.09, self.y[0] + 0.2], self.pz + 0.02) }
        }
    }
    /// a shallow pool with a stone rim to sit on
    fn pool(&mut self, p: R4) {
        let z = self.pz;
        self.m.bx("Stone", p[0], p[1], z, p[2], p[3], z + 0.42, "bt");
        if self.m.l == 2 { self.flat("Stone", p, z + 0.25); return self.flat("Water", inset(p, 0.38), z + 0.42) }
        for s in sides(p) {
            self.m.quad("Stone", on(&s, 0.0, 0.0, z + 0.42), on(&s, s.l, 0.0, z + 0.42), on(&s, s.l - 0.38, -0.38, z + 0.42), on(&s, 0.38, -0.38, z + 0.42));
            self.m.quad("Stone", on(&s, s.l - 0.38, -0.38, z + 0.2), on(&s, 0.38, -0.38, z + 0.2), on(&s, 0.38, -0.38, z + 0.42), on(&s, s.l - 0.38, -0.38, z + 0.42));
        }
        self.flat("Water", inset(p, 0.38), z + 0.30);
    }
    /// a bed with a row of trees and a bench behind it
    fn grove(&mut self, x0: f64, x1: f64, y: f64) {
        let pz = self.pz;
        let n = ro((x1 - x0) / 3.4).max(1);
        self.planter([x0, y], [x1, y + 1.3], pz, 0.42, 1.1, 0.8);
        for i in 0..n { self.tree(x0 + (x1 - x0) * (i as f64 + 0.5) / n as f64, y + 0.65, pz + 0.3, 5.4, 1.6) }
        self.bench((x0 + x1) / 2.0, y + 2.2, pz, (x1 - x0 - 1.0).min(3.4), true);
    }
    /// The plaza: a way in on the axis of the lobby door. A narrow lot has trees on the left and a pool on the right, a
    /// wide one two equal pools and trees at both ends, as the Seagram Building does.
    fn plaza(&mut self) {
        self.foot(Some((&[0, 1, 3], f64::MIN)));
        let (x, y0, y1, pz) = (self.w / 2.0, -self.d / 2.0 + 1.55, self.y[0] - 0.75, self.pz);
        let c = self.info.doors.first().map_or(0.0, |d| d[0]);
        let g = 1.7;
        let (l, r) = (c - g, c + g); // the walk
        self.paving(l + 0.2, r - 0.2);
        if self.w >= 25.0 {
            let t = ((x - 1.1 - r) * 0.34).max(3.0);
            let left = l + x - 2.0 - t; // the door of a shifted slab lies to the left: no room for the first pool
            if left > 4.0 { self.pool([l - left, y0, l, y1]) }
            self.pool([r, y0, x - 1.1 - t - 0.9, y1]);
            self.grove(-x + 1.1, if left > 4.0 { -x + 1.1 + t } else { l - 0.4 }, y0);
            self.grove(x - 1.1 - t, x - 1.1, y0);
        } else {
            self.pool([r, y0, x - 1.1, y1]);
            self.grove(-x + 1.1, l - 0.4, y0);
        }
        self.lamps(&[[l, y0 - 0.5], [r, y0 - 0.5], [l, y1 + 0.35], [r, y1 + 0.35]], pz);
        self.courts();
    }
    /// planted courts beside the spine, and in the notches of the shifted slabs
    fn courts(&mut self) {
        if let Some(s) = self.sp.as_ref().map(|s| s.r) {
            for (x0, x1) in [(s[2] + 1.2, self.x[1] - 0.7), (self.x[0] + 0.7, s[0] - 1.2)] { self.court([x0, s[1] + 2.6, x1, self.y[1] - 1.2]) }
        }
        if self.shape == 2 {
            let (front, x) = (self.br[0].r[1], self.x);
            let e = if self.ground == 2 { 2.2 } else { 1.3 }; // the shops need their pavement
            for b in self.br.clone() {
                let r = b.r;
                let y0 = r[1] + if r[1] == front { 1.4 } else { 1.8 };
                if x[1] - r[2] > 1.0 { self.court([r[2] + e, y0, x[1] - 0.6, r[3] - 1.8]) }
                if r[0] - x[0] > 1.0 { self.court([x[0] + 0.6, y0, r[0] - e, r[3] - 1.8]) }
            }
        }
    }
    /// one of them: a planted bed with trees, or with room enough a lawn between two hedges
    fn court(&mut self, q: R4) {
        let (w, d, z) = (q[2] - q[0], q[3] - q[1], self.pz);
        if w < 0.9 || d < 1.8 { return }
        let n = ro(d / 5.0).max(1);
        if w < 3.4 {
            self.planter([q[0], q[1]], [q[2], q[3]], z, 0.42, 1.25, 1.0);
            for i in 0..n { self.tree((q[0] + q[2]) / 2.0, q[1] + d * (i as f64 + 0.5) / n as f64, z + 0.4, 6.0, (w * 0.75).min(1.8)) }
            return
        }
        self.planter([q[0], q[1]], [q[0] + 1.05, q[3]], z, 0.42, 1.25, 1.0);
        self.planter([q[2] - 1.05, q[1]], [q[2], q[3]], z, 0.42, 1.25, 1.0);
        let i = [q[0] + 1.05, q[1] + 0.1, q[2] - 1.05, q[3] - 0.1];
        self.m.bx("Stone", i[0], i[1], z, i[2], i[3], z + 0.2, "blr");
        self.flat("Leaf", [i[0], i[1] + 0.15, i[2], i[3] - 0.15], z + 0.26);
        let k = ro((i[2] - i[0]) / 5.5).max(1);
        for a in 0..k { for b in 0..n { self.tree(i[0] + (i[2] - i[0]) * (a as f64 + 0.5) / k as f64, i[1] + (i[3] - i[1]) * (b as f64 + 0.5) / n as f64, z + 0.2, 6.2, 1.8) } }
    }
    fn arcade(&mut self) {
        self.foot(None);
        self.courts();
    }
    /// The pavilion: a low hall of stone and glass with a planted roof, pushed out from under the tower to the street;
    /// beside it the entrance court, with a glass canopy in front of the tower's doors.
    fn pavilion(&mut self) {
        let (xx, h, z, yf) = (self.w / 2.0, 4.35, self.pz, self.y[0]);
        let p = [-xx + 0.5, -self.d / 2.0 + 1.0, xx * 0.20, yf + 3.2];
        let o = 0.75;
        self.foot(Some((&[0, 1, 3], p[2] + o)));
        self.paving(p[2] + o, xx - 0.6);
        for (k, s) in sides(p).iter().enumerate() {
            if k == 2 { continue }
            let m = ro(s.l / 2.3).max(2);
            let q = s.l / m as f64;
            let x = |i: i64| q * i as f64;
            let far = self.m.l == 2;
            if far { self.sq(s, "Hall~", 0.0, s.l, -0.1, z, z + h) } else { self.glass(s, 0.0, s.l, -0.35, z + 0.3, z + h) }
            if !far { self.bar(s, "Stone", 0.52, s.l - 0.52, -0.5, -0.2, z, z + 0.35, "bk") }
            for i in if far { 0..0 } else { 0..m } {
                let solid = match k { 0 => i == 0 || i == m - 1, 1 => i == m - 1, _ => i % 2 == 0 };
                if solid { self.bar(s, "Stone", x(i), x(i + 1) - if k == 3 && i == m - 1 { 0.5 } else { 0.0 }, -0.5, 0.0, z, z + h, "bt") }
            }
            for i in 1..m { self.bar(s, "Bronze", x(i) - 0.09, x(i) + 0.09, -0.35, -0.08, z, z + h, "bkt") }
            self.bar(s, "Bronze", 0.0, s.l, -0.36, -0.14, z + 2.95, z + 3.1, "klr");
            if k < 2 {
                let u = x(if k == 0 { m / 2 } else { 0 }) + q / 2.0;
                let u = if k == 1 { u.max(1.62) } else { u }; // clear of the stone at the corner
                if !far { self.glass(s, u - 0.95, u + 0.95, -0.10, z + 0.05, z + 2.8) }
                self.bar(s, "Bronze", u - 1.07, u + 1.07, -0.3, 0.0, z + 2.8, z + 2.95, "k");
                for t in [-1.01, 0.0, 1.01] { self.bar(s, "Bronze", u + t - 0.06, u + t + 0.06, -0.3, 0.0, z, z + 2.8, "bkt") }
                for t in [-0.2, 0.2] { self.bar(s, "Lamp", u + t - 0.03, u + t + 0.03, -0.08, 0.03, z + 0.8, z + 1.7, "") }
                let c = on(s, u, 0.0, 0.0);
                self.info.doors.push([c[0], c[1]]);
                if k == 0 { // the name board over the door
                    let w = if m > 2 { 1.35 } else { 1.0 };
                    self.bar(s, "Accent", u - w, u + w, -0.2, 0.10, z + 3.2, z + 3.95, "k");
                    let c = on(s, u, 0.10, z + 3.575);
                    self.info.boards.push(Board { x: c[0], y: c[1], z: c[2], face: -PI / 2.0, w: 2.0 * w, h: 0.75 });
                }
            }
        }
        // roof plate: a thin stone tray with a bronze edge, planted
        let e = [p[0] - 0.3, p[1] - 0.9, p[2] + o, p[3]];
        let zr = z + h;
        self.m.bx("Stone", e[0], e[1], zr, e[2], e[3], zr + 0.55, "t");
        for (k, s) in sides(e).iter().enumerate() {
            if k != 2 { self.bar(s, "Bronze", 0.0, s.l, 0.0, 0.08, zr + 0.12, zr + 0.40, "k") }
            self.m.quad("Stone", on(s, 0.0, 0.0, zr + 0.55), on(s, s.l, 0.0, zr + 0.55), on(s, s.l - 0.35, -0.35, zr + 0.55), on(s, 0.35, -0.35, zr + 0.55));
            self.m.quad("Stone", on(s, s.l - 0.35, -0.35, zr + 0.40), on(s, 0.35, -0.35, zr + 0.40), on(s, 0.35, -0.35, zr + 0.55), on(s, s.l - 0.35, -0.35, zr + 0.55));
        }
        let yb = yf - 0.4;
        self.flat("Soil", [e[0] + 0.35, e[1] + 0.35, e[2] - 0.35, yb], zr + 0.42);
        self.flat("Roof", [e[0] + 0.35, yb, e[2] - 0.35, e[3] - 0.35], zr + 0.42);
        let q = inset(e, 0.45);
        let a = [q[0] + 1.35, q[1] + 1.35, q[2] - 1.35, yb - 0.5];
        if !self.m.near() { for r in [[q[0], q[1], q[2], q[1] + 1.1], [q[0], q[1] + 1.1, q[0] + 1.1, yb - 0.2], [q[2] - 1.1, q[1] + 1.1, q[2], yb - 0.2]] { self.hedge(r, zr + 0.35, 0.62) } }
        let mut dice = Dice::at(q[0], q[1], zr);
        let mut size = move |r: f64| (r * (0.9 + 0.2 * dice.random()), 0.5 + 0.45 * dice.random());
        let nx = (((q[2] - q[0]) / 1.15) as i64).max(3);
        for i in 0..nx {
            let (r, h) = size(0.62);
            self.bush(q[0] + (q[2] - q[0]) * (i as f64 + 0.5) / nx as f64, q[1] + 0.55, zr + 0.35, r, h)
        }
        for x in [q[0] + 0.55, q[2] - 0.55] {
            for j in 0..(((yb - q[1] - 1.2) / 1.15) as i64).max(1) {
                let (r, h) = size(0.58);
                self.bush(x, q[1] + 1.75 + j as f64 * 1.15, zr + 0.35, r, h)
            }
        }
        if a[2] - a[0] > 2.0 && a[3] - a[1] > 1.0 { // a lawn with a long roof light over the pavilion hall
            self.flat("Leaf", a, zr + 0.50);
            self.m.bx("Leaf", a[0], a[1], zr + 0.42, a[2], a[3], zr + 0.499, "bt");
            let (w, cy) = (((a[3] - a[1]) * 0.32).min(1.1), (a[1] + a[3]) / 2.0);
            let (l0, l1) = (a[0] + (a[2] - a[0]) * 0.40, a[2] - 0.45);
            self.m.bx("Stone", l0 - 0.2, cy - w - 0.2, zr + 0.45, l1 + 0.2, cy + w + 0.2, zr + 0.78, "b");
            self.m.bx("Bronze", l0, cy - w, zr + 0.78, l1, cy + w, zr + 1.0, "bt");
            self.flat("Glass", [l0, cy - w, l1, cy + w], zr + 0.94);
            let k = if self.m.near() { ro((l1 - l0) / 1.1).max(2) } else { -1 };
            for i in 0..=k { let x = l0 + (l1 - l0) * i as f64 / k as f64; self.m.bx("Bronze", x - 0.07, cy - w, zr + 0.9, x + 0.07, cy + w, zr + 1.04, "b") }
            for y in [cy - w, cy + w] { self.m.bx("Bronze", l0 - 0.07, y - 0.07, zr + 0.9, l1 + 0.07, y + 0.07, zr + 1.06, "b") }
            self.tree(a[0] + (a[2] - a[0]) * 0.17, cy, zr + 0.45, 3.8, 1.35);
        }
        // the court: a glass canopy on two bronze legs, a bed with trees along the street, a way in beside the pavilion
        let (c0, c1, y0, y1) = (e[2] + 0.12, (xx - 0.55).min(e[2] + 11.0), yf - 3.35, yf + 0.85);
        self.canopy([c0, y0, c1, y1], z + 3.45);
        let (x1, y) = (xx - 0.55, -self.d / 2.0 + 1.2);
        let walk = (x1 - c0 - 1.4).min(2.6);
        if x1 - c0 - walk > 4.0 && y0 - y > 3.2 { self.grove(c0 + walk, x1, y) }
        else {
            self.planter([c0 + walk, y], [x1, y + 1.4], z, 0.45, 1.1, 0.8);
            self.tree(x1 - 0.7, y + 0.7, z + 0.4, 4.6, 1.35);
        }
        self.lamps(&[[c0 + 0.3, y + 0.1], [c0 + walk - 0.45, y + 0.1]], z);
        self.courts();
    }
    /// glass between bronze beams, on two legs at the front
    fn canopy(&mut self, r: R4, z: f64) {
        if self.m.l == 2 { return self.m.bx("Canopy~", r[0], r[1], z, r[2], r[3], z + 0.42, "") }
        for (k, s) in sides(r).iter().enumerate() { let e = 0.28 * (k % 2) as f64; self.bar(s, "Bronze", e, s.l - e, -0.28, 0.0, z, z + 0.42, "") }
        let i = inset(r, 0.28);
        self.flat("Glass", i, z + 0.24);
        self.under("Louvre", i, z + 0.18);
        let n = ro((r[2] - r[0]) / 1.2).max(2);
        for j in 1..n { let x = r[0] + (r[2] - r[0]) * j as f64 / n as f64; self.m.bx("Bronze", x - 0.09, i[1], z + 0.02, x + 0.09, i[3], z + 0.36, "") }
        self.under("Lamp", [i[0] + 0.3, i[1] + 0.5, i[2] - 0.3, i[1] + 0.7], z + 0.01);
        for x in [r[0] + 0.55, r[2] - 0.55] {
            self.m.bx("Bronze", x - 0.17, r[1] + 0.25, self.pz + 0.3, x + 0.17, r[1] + 0.59, z, "bt");
            self.m.bx("Stone", x - 0.32, r[1] + 0.1, self.pz, x + 0.32, r[1] + 0.74, self.pz + 0.3, "b");
        }
    }
    // -------------------------------------------------------------------------------------------------- the shapes
    fn raise(&mut self, b: &Block, foot: f64) {
        for k in 0..4 { self.bronze_side(b, k) }
        if foot > 0.0 { // a raised block has a bronze beam round its foot, like the tower's own
            for (k, s) in b.sd().iter().enumerate() { let (ua, ub, _, q) = b.field(k); self.bar(s, "Bronze", ua, ub, -q - REC - 0.1, -q + if q > 0.0 { 0.27 } else { 0.32 }, foot, foot + 0.95, "lr") }
        }
        self.gap_core(b);
        self.stone_ends(b, foot);
        let (w, d) = (b.r[2] - b.r[0] - PRO * 2.0, b.r[3] - b.r[1]);
        self.area += b.levels.iter().map(|g| g[1] - g[0]).sum::<f64>() / FL * w * d + b.gaps.len() as f64 * (w - 3.6) * (d - 4.2);
    }
    /// a bronze slab to the street and a narrower, slightly taller stone spine behind it
    fn slab_and_spine(&mut self) {
        let ([x0, x1], [y0, y1], n) = (self.x, self.y, self.n);
        let (ww, dd) = (x1 - x0, y1 - y0);
        let ns = n - ro(n as f64 * 0.1).clamp(1, 5);
        let nb = ro((ww - 2.0 * TW) / self.bay).max(3);
        let p = (ww - 2.0 * TW) / nb as f64;
        // the spine stands in the middle; a front of three bays gives it the two western ones
        let (left, right) = if nb == 3 { (0, 1) } else { let k = ro(nb as f64 * 0.2).max(1); (k, k) };
        let dep = dd * if self.ground == 2 { 0.60 } else { 0.58 };
        let (ys, mg) = (y0 + dep, cl(dep * 0.1, 1.3, 2.6));
        let g = groups(self.fb, ns, 1, self.aim, 1);
        let r = rails(&g);
        let mut b = Block { id: 0, r: [x0, y0, x1, ys], nx: nb, ny: ends(dep, mg), mg, z1: ns as f64 * FL, ..Default::default() };
        dress(&mut b, &g, &r, ns);
        let s = Block {
            id: 1, r: [x0 + TW + left as f64 * p, ys, x1 - TW - right as f64 * p, y1], nx: nb - left - right, ny: ro((y1 - ys) / p).max(1), z1: n as f64 * FL, stone: true,
            levels: g.iter().chain(&[(ns, n)]).map(|q| [q.0 as f64 * FL, q.1 as f64 * FL]).collect(), rails: r.iter().map(|r| *r as f64 * FL).collect(), ..Default::default()
        };
        self.bl = vec![b.clone(), s.clone()];
        self.raise(&b, 0.0);
        self.roof(&b, true);
        for k in 0..4 { self.stone_side(&s, k) }
        self.spine_top(&s);
        self.area += (s.r[2] - s.r[0]) * (s.r[3] - s.r[1]) * n as f64;
        self.br = vec![b];
        self.sp = Some(s);
    }
    /// three upright slabs of different heights side by side, the middle one shifted by a bay
    fn shifted_slabs(&mut self) {
        let ([x0, x1], [y0, y1], n) = (self.x, self.y, self.n);
        let (ww, dd) = (x1 - x0, y1 - y0);
        let all = ro((ww - 3.0 * TW) / (self.bay - 0.15)).max(3);
        let shift = ro(all as f64 / 7.0).max(1); // the middle slab steps aside by whole bays
        let nb = all - shift;
        let p = (ww - 3.0 * TW) / all as f64;
        let g = groups(self.fb, n, 1, self.aim, 1);
        let r = rails(&g);
        let mut lines: Vec<i64> = r.iter().copied().chain(g[..g.len() - 1].iter().map(|q| q.1)).collect();
        if n < 9 { lines = (self.fb + 2..n).collect() }
        lines.sort();
        lines.dedup();
        lines.retain(|l| *l > self.fb && *l < n);
        let near = |v: &[i64], t: f64| v.iter().copied().min_by(|a, b| (*a as f64 - t).abs().total_cmp(&(*b as f64 - t).abs())).unwrap_or(n);
        // three slabs; a shallow lot has room for two
        let plan = if dd < 14.5 { vec![(0.46, near(&lines, 0.7 * n as f64)), (0.54, n)] } else {
            let mut f1 = near(&lines, 0.58 * n as f64);
            if lines.len() > 1 && lines.last() == Some(&f1) { f1 = lines[lines.len() - 2] }
            let hi: Vec<i64> = lines.iter().copied().filter(|l| *l > f1).collect();
            vec![(0.30, f1), (0.32, if hi.is_empty() { f1 } else { near(&hi, 0.83 * n as f64) }), (0.38, n)]
        };
        let mut y = y0;
        for (i, (q, f)) in plan.into_iter().enumerate() {
            let dep = dd * q;
            let mg = cl(dep * 0.15, 1.2, 2.6);
            let x = x0 + if i == 1 { TW + p * shift as f64 } else { 0.0 };
            let mut b = Block { id: i, r: [x, y, x + 2.0 * TW + nb as f64 * p, y + dep], nx: nb, ny: ends(dep, mg), mg, z1: f as f64 * FL, ..Default::default() };
            dress(&mut b, &g, &r, f);
            self.br.push(b);
            y += dep;
        }
        self.bl = self.br.clone();
        let br = self.br.clone();
        for b in &br { self.raise(b, 0.0) }
        let low = br.len() - 1;
        self.roof(&br[low], true);
        for b in &br[..low] { let q = self.roof(b, false); self.garden(q, b.z1 + 0.05) }
    }
    /// blocks of whole groups with open garden floors between them, the upper ones stepped back
    fn raised_blocks(&mut self) {
        let ([x0, x1], [y0, y1], n) = (self.x, self.y, self.n);
        let (ww, dd) = (x1 - x0, y1 - y0);
        let gf = if n >= 11 { 2 } else { 1 };
        let nb = ro((ww - 2.0 * TW) / self.bay).max(3);
        let g = groups(self.fb, n, gf, self.aim + 1.0, if n - self.fb >= 5 { 2 } else { 1 });
        let r = rails(&g);
        let mg = cl(dd * 0.07, 1.3, 2.6);
        let ny = ro((dd - 2.0 * mg) / 4.9).max(2);
        let pe = (dd - 2.0 * mg) / ny as f64;
        let most = (ny - 2).max(0); // whole bays that may step back, the lowest blocks first
        for (i, &(a, c)) in g.iter().enumerate() {
            let back = (i as i64).min(most);
            let z = [a as f64 * FL, c as f64 * FL];
            self.br.push(Block { id: i, r: [x0, y0 + pe * back as f64, x1, y1], nx: nb, ny: ny - back, mg, z0: z[0], z1: z[1], levels: vec![z], rails: r.iter().filter(|r| a < **r && **r < c).map(|r| *r as f64 * FL).collect(), rim: i < g.len() - 1, ..Default::default() });
        }
        let br = self.br.clone();
        for (i, b) in br.iter().enumerate() {
            let top = i == br.len() - 1;
            self.raise(b, if i == 0 { 0.0 } else { b.z0 });
            let q = self.roof(b, top);
            if top { continue }
            let (z, u) = (b.z1 + 0.05, &br[i + 1]);
            let zu = u.z0;
            self.flat("Pave", q, z + 0.03);
            self.under("Roof", [u.r[0] + 0.4, u.r[1] + 0.1, u.r[2] - 0.4, u.r[3] - 0.1], zu + 0.05);
            let c = core(u.r, 3.6, 3.2);
            self.area += (c[2] - c[0]) * (c[3] - c[1]) * gf as f64;
            for (k, s) in sides(c).iter().enumerate() { // the stone lift hall that carries the block
                if self.m.l == 2 { self.sq(s, "Lift~", 0.0, s.l, -0.1, z, zu); continue }
                let m = (ro(s.l / 2.4) | 1).max(3);
                let w = s.l / m as f64;
                for j in 0..m {
                    let (a, e) = (w * j as f64, w * (j + 1) as f64);
                    if j % 2 == 1 { self.glass(s, a, e, -0.25, z, zu) }
                    else { self.bar(s, "Stone", a + if j == 0 && k % 2 == 1 { 0.6 } else { 0.0 }, e - if j == m - 1 && k % 2 == 1 { 0.6 } else { 0.0 }, -0.6, 0.0, z, zu, "bt") }
                }
            }
            for (k, s) in u.sd().iter().enumerate() { // bronze columns under every pier line
                let (ua, ub, m, e) = u.field(k);
                for j in 0..=m {
                    if (j == 0 || j == m || self.m.l == 2) && k % 2 == 1 { continue }
                    let x = cl(ua + (ub - ua) / m as f64 * j as f64, TW * 0.5, s.l - TW * 0.5);
                    self.bar(s, "Bronze", x - 0.36, x + 0.36, -e - 1.1, -e - 0.38, z, zu, if self.m.l == 2 { "btklr" } else { "bt" })
                }
            }
            for (k, s) in b.sd().iter().enumerate() { // beds along the edge, trees where the sky is open
                let deep = k == 0 && br[i + 1].r[1] > b.r[1] + 1.0;
                let pr = if k % 2 == 1 { PRO } else { 0.0 };
                let (e0, e1) = if deep { (0.85, 0.85 + 1.5) } else { (0.85 + pr, 1.75 + pr) };
                let (l0, l1) = if k % 2 == 0 { (TW + 0.3, s.l - TW - 0.3) } else { (2.6, s.l - 2.6) };
                let m = if self.m.l == 2 && !deep { 1 } else { ro((l1 - l0) / 6.5).max(1) };
                let w = (l1 - l0) / m as f64;
                for j in 0..m {
                    let a = on(s, l0 + w * j as f64 + if j > 0 { 0.4 } else { 0.0 }, -e0, 0.0);
                    let e = on(s, l0 + w * (j + 1) as f64 - if j < m - 1 { 0.4 } else { 0.0 }, -e1, 0.0);
                    self.planter([a[0], a[1]], [e[0], e[1]], z + 0.03, 0.5, 1.25, 1.2);
                    if deep {
                        for t in [0.27, 0.75] { let a = on(s, l0 + w * (j as f64 + t), -1.6, 0.0); self.tree(a[0], a[1], z + 0.4, 4.6, 1.45) }
                        let a = on(s, l0 + w * (j as f64 + 0.5), -3.05, 0.0);
                        self.bench(a[0], a[1], z + 0.03, 2.2, true);
                    }
                }
            }
        }
    }
}
/// Where the bays of a wall start between za and zb, over the roofs of their neighbours (cv), and the bays that start at
/// the same height gathered: first, last + 1, height.
fn runs(cv: &[f64], za: f64, zb: f64) -> (Vec<f64>, Vec<(usize, usize, f64)>) {
    let zs: Vec<f64> = cv.iter().map(|c| c.max(za)).collect();
    let (mut out, mut j) = (vec![], 0);
    while j < zs.len() {
        let mut i = j;
        while i + 1 < zs.len() && (zs[i + 1] - zs[j]).abs() < 0.01 { i += 1 }
        if zs[j] < zb - 0.1 { out.push((j, i + 1, zs[j])) }
        j = i + 1;
    }
    (zs, out)
}
/// how many bays an end wall of depth d has
fn ends(d: f64, mg: f64) -> i64 { ro((d - 2.0 * mg) / 5.2).max(1) }
/// floors f0 to f1 in groups of about `aim` with gf open garden floors between
fn groups(f0: i64, f1: i64, gf: i64, aim: f64, kmin: i64) -> Vec<(i64, i64)> {
    let n = f1 - f0;
    let mut k = ro((n + gf) as f64 / aim).max(kmin);
    while k > 1 && (n - gf * (k - 1)) as f64 / (k as f64) < if kmin > 1 { 2.0 } else { 3.0 } { k -= 1 }
    let t = n - gf * (k - 1);
    let (mut out, mut f) = (vec![], f0);
    for i in 0..k { let q = t.div_euclid(k) + (i < t.rem_euclid(k)) as i64; out.push((f, f + q)); f += q + gf }
    out
}
/// the rails inside the groups
fn rails(g: &[(i64, i64)]) -> Vec<i64> {
    let m = if g.len() == 1 && g[0].1 - g[0].0 >= 9 { 3 } else { 2 };
    g.iter().filter(|q| q.1 - q.0 >= 5).flat_map(|q| (1..m).map(move |t| q.0 + ((q.1 - q.0) * t).div_euclid(m))).collect()
}
/// hand a block its share of the groups up to its own top floor
fn dress(b: &mut Block, g: &[(i64, i64)], r: &[i64], top: i64) {
    let q: Vec<V2> = g.iter().filter(|q| q.0 < top).map(|q| [q.0 as f64 * FL, q.1.min(top) as f64 * FL]).filter(|q| q[1] > b.z0 + 0.1).collect();
    b.gaps = q.windows(2).map(|w| [w[0][1], w[1][0]]).collect();
    b.rails = r.iter().filter(|r| **r < top).map(|r| *r as f64 * FL).collect();
    b.levels = q;
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d, n) = (lot.w, lot.d, lot.floors as i64);
    m.soft = vec!["Green".into(), "Leaf".into()];
    let fb = if n >= 4 { 2 } else { 1 };
    let bz = fb as f64 * FL;
    let fs = match lot.ground { 2 => 0.0, 1 => cl(d * 0.165, 4.6, 10.0), _ => cl(d * 0.19, 5.4, 11.0) };
    let mut b = B {
        m, w, d, n, shape: lot.shape, ground: lot.ground, fb, bz, pz: if lot.ground == 2 { 0.15 } else { 0.30 }, sof: bz - 0.95,
        bay: 5.2 + cl((w.min(d) - 24.0) * 0.03, 0.0, 0.8), aim: 9.5 + cl((n as f64 - 40.0) * 0.08, 0.0, 3.5),
        x: [-w / 2.0 + 0.12, w / 2.0 - 0.12], y: [-d / 2.0 + 0.34 + fs, d / 2.0 - 0.34], bl: vec![], br: vec![], sp: None, area: 0.0, info: Info::default(),
    };
    match lot.shape { 1 => b.slab_and_spine(), 2 => b.shifted_slabs(), _ => b.raised_blocks() }
    match lot.ground { 1 => b.plaza(), 2 => b.arcade(), _ => b.pavilion() }
    if let Some(s) = b.sp.clone() { b.spine_foot(&s) }
    let e = if lot.ground == 2 { 2.6 } else { 5.8 };
    b.info.area = b.area + fb as f64 * b.feet().iter().map(|b| (b.r[2] - b.r[0] - e) * (b.r[3] - b.r[1] - e)).sum::<f64>();
    b.info.pave = b.pz;
    b.info
}

//! STONE FRAMES, after One South First (Brooklyn, 2019), as one solid block: deep stone frames one bay wide and three
//! floors tall, splayed back on all four sides to dark windows, and every pier comes down on a leg of its own. Shape 1 is
//! the plain block under a bracketed cornice, 2 steps back at the top, 3 has its street corner cut off for the way in, with
//! a clock over it, and tall frames between a low row at the foot and one at the head.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// how far the glass sits back, and what the splay takes of an opening: at each side, at the sill, at the head
const REC: f64 = 0.8;
const SPL: [f64; 3] = [0.27, 0.38, 0.16];
/// width of a pier, of a corner pier, of a strong pier between the parts of a long front; from pier to pier
const PW: f64 = 0.92;
const CW: f64 = 1.45;
const SW: f64 = 2.0;
const BAY: f64 = 4.8;
/// a strong pier stands this far out
const PO: f64 = 0.32;
/// a belt stands this far proud; half its height
const PR: f64 = 0.12;
const HB: f64 = 0.46;
/// the first belt line, the underside of the beam on the legs; depth of a leg; how far back the shops are
const BZ: f64 = 2.0 * FL;
const SOF: f64 = BZ - 1.05;
const LD: f64 = 1.25;
const SHOP: f64 = 1.35;
/// the walls stand this far inside the lot line; the solid foot of a tier that stands on a roof
const IN: f64 = 0.15;
const UB: f64 = 1.2;

/// Chance, seeded by where a piece stands: a piece that one level of detail leaves out never moves another.
struct Dice(u64);
fn mix(v: u64) -> u64 {
    let v = v.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let v = (v ^ (v >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    v ^ (v >> 31)
}
impl Dice {
    fn at(p: V3) -> Dice { Dice(p.iter().fold(7, |a, c| mix(a ^ (c * 16.0).round() as i64 as u64))) }
    fn random(&mut self) -> f64 { self.0 = mix(self.0); (self.0 >> 11) as f64 / (1u64 << 53) as f64 }
    fn below(&mut self, n: usize) -> usize { ((self.random() * n as f64) as usize).min(n - 1) }
}

fn ri(x: f64) -> usize { round_even(x).max(1.0) as usize }
fn or<T>(c: bool, a: T, b: T) -> T { if c { a } else { b } }

/// One wall seen from outside: u along it, o out of it, z up. `m`: how much longer a line gets at each end for every metre
/// it stands out, so that all that runs round a corner meets there.
#[derive(Clone, Copy)]
struct Side { a: V2, d: V2, o: V2, l: f64, m: V2 }
impl Side {
    fn p(&self, u: f64, o: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * o, self.a[1] + self.d[1] * u + self.o[1] * o, z] }
    fn xy(&self, u: f64, o: f64) -> V2 { let p = self.p(u, o, 0.0); [p[0], p[1]] }
    /// from where to where a line runs that stands out by o
    fn ends(&self, o: f64) -> V2 { [-o * self.m[0], self.l + o * self.m[1]] }
    /// it looks onto one of the two streets
    fn street(&self) -> bool { self.o[0] > 0.5 || self.o[1] < -0.5 }
}
fn sides(r: &[V2]) -> Vec<Side> {
    let e = edges(r);
    let n = e.len();
    // (tan of half the turn at a corner)
    let turn = |a: &Edge, b: &Edge| (a.d[0] * b.d[1] - a.d[1] * b.d[0]) / (1.0 + a.d[0] * b.d[0] + a.d[1] * b.d[1]);
    (0..n).map(|i| Side { a: e[i].a, d: e[i].d, o: e[i].o, l: e[i].l, m: [turn(&e[(i + n - 1) % n], &e[i]), turn(&e[i], &e[(i + 1) % n])] }).collect()
}
fn inset(r: &[V2], k: f64) -> Vec<V2> { sides(r).iter().map(|s| s.xy(s.ends(-k)[0], -k)).collect() }
fn area(r: &[V2]) -> f64 { (0..r.len()).map(|i| { let (a, b) = (r[i], r[(i + 1) % r.len()]); (a[0] * b[1] - b[0] * a[1]) / 2.0 }).sum() }

/// A wall with its openings, and the parts of a long front that rise higher, from where to where.
struct Wall { s: Side, open: Vec<V2>, part: Vec<V2> }
fn strong(q: V2) -> bool { q[1] - q[0] > SW - 0.1 }
/// Equal openings, an odd number of them from five up, so that one stands in the middle. A long front is made of parts:
/// three bays at each end and, on a very long one, in the middle, with a strong pier on either side.
fn walls(r: &[V2]) -> Vec<Wall> {
    sides(r).into_iter().map(|s| {
        let c = s.m.map(|m| or(m > 0.9, CW, 0.75 * CW).min(s.l * 0.2));
        let t = (s.l - c[0] - c[1] + PW) / BAY;
        let n = or(t < 4.6, t.round().max(1.0), 2.0 * ((t - 1.0) / 2.0).round() + 1.0) as usize;
        let parts = match n { 0..=12 => vec![n], 13..=18 => vec![3, n - 6, 3], _ => vec![3, (n - 9) / 2, 3, (n - 9) / 2, 3] };
        let w = (s.l - c[0] - c[1] - (n - parts.len()) as f64 * PW - (parts.len() - 1) as f64 * SW) / n as f64;
        let (mut u, mut open, mut part) = (c[0], vec![], vec![]);
        for (i, k) in parts.iter().enumerate() {
            let from = u;
            for _ in 0..*k { open.push([u, u + w]); u += w + PW }
            if parts.len() > 1 && i % 2 == 0 { part.push([or(i == 0, 0.0, from - SW), or(i + 1 == parts.len(), s.l, u - PW + SW)]) }
            u += SW - PW;
        }
        Wall { s, open, part }
    }).collect()
}
impl Wall {
    /// what stands between the openings, corner to corner
    fn piers(&self) -> Vec<V2> {
        let mut e = vec![0.0];
        e.extend(self.open.iter().flatten());
        e.push(self.s.l);
        e.chunks(2).map(|q| [q[0], q[1]]).collect()
    }
}

/// `plain`: high up on a big building, where the finest parts of a wall are left out
struct B<'a> { m: &'a mut Mesh, r: Dice, street: u8, pz: f64, tall: f64, plain: bool, area: f64, trays: Vec<Tray>, shopn: usize, mains: Vec<V2>, doors: Vec<V2>, boards: Vec<Board> }

impl B<'_> {
    // ---------------------------------------------------------------- small tools
    fn quad(&mut self, s: &Side, mat: &str, q: [V3; 4]) { let p = q.map(|c| s.p(c[0], c[1], c[2])); self.m.quad(mat, p[0], p[1], p[2], p[3]) }
    /// a flat piece of a wall at depth o
    #[allow(clippy::too_many_arguments)]
    fn face(&mut self, s: &Side, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) { self.quad(s, mat, [[u0, o, z0], [u1, o, z0], [u1, o, z1], [u0, o, z1]]) }
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, s: &Side, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, s.p((u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [s.d[0], s.d[1], 0.0], [-s.o[0], -s.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    /// A profile [out, up] drawn along a wall: up the outside, over the top, down the inside; from u0 to u1, or mitred at a corner.
    fn run(&mut self, mat: &str, s: &Side, u: [Option<f64>; 2], prof: &[V2]) {
        for w in prof.windows(2) {
            let ([o, z], [q, y]) = (w[0], w[1]);
            let (a, b) = (s.ends(o), s.ends(q));
            let f = |i: usize, e: V2| u[i].unwrap_or(e[i]);
            self.quad(s, mat, [[f(0, a), o, z], [f(1, a), o, z], [f(1, b), q, y], [f(0, b), q, y]]);
        }
    }
    fn mould(&mut self, mat: &str, r: &[V2], prof: &[V2]) { for s in sides(r) { self.run(mat, &s, [None; 2], prof) } }
    fn flat(&mut self, mat: &str, r: &[V2], z: f64, up: bool) {
        let mut q = r.to_vec();
        if !up { q.reverse() }
        let p: Vec<V3> = q.iter().map(|p| at(*p, z)).collect();
        self.m.poly_uv(mat, &p, &q, [0.0; 2]);
    }
    /// a clipped hedge in a stone tub
    fn tub(&mut self, s: &Side, u0: f64, u1: f64, o0: f64, o1: f64, z: f64) {
        self.bx(s, "Stone", u0, u1, o0, o1, z, z + 0.5, "b");
        self.bx(s, "Green", u0 + 0.1, u1 - 0.1, o0 + 0.1, o1 - 0.1, z + 0.45, z + 1.05, "b");
    }
    // ---------------------------------------------------------------- the wall
    /// One row of frames: openings from a0 to a1, the floor lines between.
    fn row(&mut self, ws: &[Wall], z: V2, a0: f64, a1: f64, lines: &[f64]) {
        for w in ws {
            let s = &w.s;
            // (far off the wall is flat: right behind the piers one face in the colour of glass and floor bands together)
            let (mat, rec) = self.m.pick(("Glass", REC), ("Glass", REC), ("Bay", 0.0));
            let g = s.ends(-rec);
            self.m.glass(mat, s.xy(g[0], 0.0), s.xy(g[1], 0.0), z[0], z[1], z[1], rec, 0.0, Some(s.l));
            for (i, q) in w.piers().into_iter().enumerate() { if strong(q) { self.pylon(s, q, z[0], z[1]) } else { self.pier(s, q, a0, a1, lines, i == 0 || i == w.open.len()) } }
            for q in &w.open { self.frame(s, *q, z[0], a0, a1, lines) }
        }
    }
    /// A strong pier: it stands out before the belts, from the street to the cornice.
    fn pylon(&mut self, s: &Side, [q0, q1]: V2, z0: f64, z1: f64) {
        let (a, b, (mat, line)) = (q0 + 0.1, q1 - 0.1, or(z1 > BZ, ("Frame", "Joint"), ("Base", "Ledge")));
        self.face(s, mat, q0, q1, 0.0, z0, z1);
        self.bx(s, mat, a, b, 0.0, PO, z0, z1, "btk");
        if self.m.near() { for u in [a + 0.4, b - 0.4] { self.face(s, line, u - 0.06, u + 0.06, PO + 0.01, z0, z1) } }
    }
    /// The front of a pier: two slim halves with a shadow groove between, as frames that stand side by side. A corner is whole.
    fn pier(&mut self, s: &Side, [q0, q1]: V2, a0: f64, a1: f64, lines: &[f64], corner: bool) {
        let (g, d, c) = (0.08, -0.14, (q0 + q1) / 2.0);
        if self.plain && self.m.near() && !corner { self.face(s, "Joint", c - g, c + g, 0.02, a0, a1) }
        if self.m.l > 0 || self.plain {
            // (far off it stands before the flat wall, and at a corner meets the next one there)
            let o = self.m.pick(0.0, 0.0, 0.06);
            let e = s.ends(o);
            return self.face(s, "Frame", or(q0 < 0.01, e[0], q0), or(q1 > s.l - 0.01, e[1], q1), o, a0, a1);
        }
        let half = or(corner, vec![[q0, q1]], vec![[q0, c - g], [c + g, q1]]);
        let mut z = vec![a0];
        z.extend(lines);
        z.push(a1);
        self.r = Dice::at(s.p(q0, 0.0, a0));
        for w in z.windows(2) {
            let mat = ["Frame", "Frame", "FrameB", "FrameC"][self.r.below(4)];
            for h in &half { self.face(s, mat, h[0], h[1], 0.0, w[0], w[1] - 0.05) }
            self.face(s, "Joint", q0, q1, -0.01, w[1] - 0.05, w[1]);
        }
        if corner { return }
        self.face(s, "Joint", c - g, c + g, d, a0, a1);
        self.quad(s, "Frame", [[c - g, 0.0, a0], [c - g, d, a0], [c - g, d, a1], [c - g, 0.0, a1]]);
        self.quad(s, "Frame", [[c + g, d, a0], [c + g, 0.0, a0], [c + g, 0.0, a1], [c + g, d, a1]]);
    }
    /// One opening: its splayed sides, sill and head, and the window in it, a panel under each light at every floor.
    #[allow(clippy::too_many_arguments)]
    fn frame(&mut self, s: &Side, [a, b]: V2, z0: f64, a0: f64, a1: f64, lines: &[f64]) {
        let (e, i, j, k) = (SPL[0], a0 + SPL[1], a1 - SPL[2], -REC);
        if self.m.mid() {
            self.quad(s, "Frame", [[a, 0.0, a0], [a + e, k, i], [a + e, k, j], [a, 0.0, a1]]);
            self.quad(s, "Frame", [[b - e, k, i], [b, 0.0, a0], [b, 0.0, a1], [b - e, k, j]]);
            self.quad(s, "Ledge", [[a, 0.0, a0], [b, 0.0, a0], [b - e, k, i], [a + e, k, i]]);
            self.quad(s, "Frame", [[a + e, k, j], [b - e, k, j], [b, 0.0, a1], [a, 0.0, a1]]);
        }
        if !self.m.near() { return }
        let (a, g) = (a + e, b - a - 2.0 * e);
        let n = or(g < 2.4, 2, or(g < 4.4, 3, 4));
        let at = |i: usize| a + g * i as f64 / n as f64;
        self.bx(s, "Metal", a - 0.04, a + g + 0.04, k, k + 0.16, i - 0.06, i + 0.1, "bklr");
        for u in 1..n { self.bx(s, "Metal", at(u) - 0.055, at(u) + 0.055, k, k + 0.16, i, j, or(self.plain, "btklr", "btk")) }
        if self.plain { return for z in lines { self.face(s, "Spandrel", a + 0.13, a + g - 0.13, k + 0.1, z - 0.24, z + 0.46) } }
        for z in lines { for u in 0..n { self.face(s, "Spandrel", at(u) + 0.13, at(u + 1) - 0.13, k + 0.1, z - 0.24, z + 0.46) } }
        for z in std::iter::once(&z0).chain(lines) { self.face(s, "Metal", a, a + g, k + 0.09, z + 2.3, z + 2.36) }
    }
    /// The stone between two rows: two halves with a shadow gap, so that each row is a frame of its own; or a small cornice.
    fn belt(&mut self, r: &[V2], z: f64, cornice: bool) {
        if cornice {
            self.mould("Belt", r, &[[0.0, z - HB], [PR, z - HB], [PR, z + 0.02], [0.46, z + 0.14], [0.46, z + 0.38]]);
            return self.mould("Ledge", r, &[[0.46, z + 0.38], [0.0, z + HB]]);
        }
        if self.m.l > 0 { return self.mould("Belt", r, &[[0.0, z - HB], [PR, z - HB], [PR, z + HB], [0.0, z + HB]]) }
        self.mould("Belt", r, &[[0.0, z - HB], [PR, z - HB], [PR, z - 0.07], [-0.14, z - 0.07]]);
        self.mould("Joint", r, &[[-0.14, z - 0.07], [-0.14, z + 0.07]]);
        self.mould("Belt", r, &[[-0.14, z + 0.07], [PR, z + 0.07], [PR, z + HB]]);
        self.mould("Ledge", r, &[[PR, z + HB], [0.0, z + HB]]);
    }
    /// The floors inside the frames: dark metal bands that run through behind the piers.
    fn floors(&mut self, r: &[V2], lines: &[f64]) {
        if !self.m.mid() { return }
        let r = inset(r, REC);
        for z in lines { self.mould(self.m.pick("Metal", "Spandrel", ""), &r, &[[0.0, z - 0.36], [0.07, z - 0.36], [0.07, z + 0.58], [0.0, z + 0.58]]) }
    }
    // ---------------------------------------------------------------- the body
    /// The tiers from the base up, each a ring and the floors in each of its rows.
    fn body(&mut self, tiers: &[(Vec<V2>, Vec<usize>)]) {
        // (`k` frames so far: above the first two hundred or so they are drawn plainer)
        let (mut z, mut k) = (BZ, 0);
        self.area += area(&tiers[0].0) * 2.0;
        for (t, (r, rows)) in tiers.iter().enumerate() {
            let ws = walls(r);
            // (a single floor on a roof has a lower foot, so that its windows keep their height, and a lighter cornice)
            let foot = or(rows[0] == 1, 0.75, UB);
            if rows[0] == 1 { self.tall *= 0.6 }
            if t > 0 { self.mould("Belt", r, &[[PR, z], [PR, z + foot], [0.0, z + foot]]) }
            // (a tall wall and the one with the cut corner have a foot, a shaft and a head)
            let parted = r.len() > 4 || rows.len() > 4;
            for (i, &n) in rows.iter().enumerate() {
                let z1 = z + n as f64 * FL;
                let lines: Vec<f64> = (1..n).map(|f| z + f as f64 * FL).collect();
                (self.plain, k) = (k > 220, k + ws.iter().map(|w| w.open.len()).sum::<usize>());
                self.row(&ws, [z, z1], z + or(i == 0 && t > 0, foot, HB), z1 - HB, &lines);
                self.floors(r, &lines);
                self.area += area(r) * n as f64;
                if i + 1 < rows.len() { self.belt(r, z1, parted && (i == 0 || i + 2 == rows.len())) }
                z = z1;
            }
            match tiers.get(t + 1) { Some(up) => self.step(&ws, r, &up.0, z), None => self.crown(&ws, r, z) }
        }
    }
    /// The cornice and parapet of a tier, and the paved ledge round the one that stands on it, with a few clipped hedges.
    fn step(&mut self, ws: &[Wall], r: &[V2], up: &[V2], z: f64) {
        self.mould("Belt", r, &[[0.0, z - HB], [PR, z - HB], [PR, z + 0.1], [0.42, z + 0.38], [0.42, z + 0.72], [0.1, z + 0.78], [0.1, z + 1.05]]);
        self.mould("Ledge", r, &[[0.1, z + 1.05], [-0.42, z + 1.05]]);
        self.mould("Belt", r, &[[-0.42, z + 1.05], [-0.42, z]]);
        let lo = inset(r, 0.42);
        for i in 0..lo.len() { let j = (i + 1) % lo.len(); self.m.quad("Stone", at(lo[i], z + 0.05), at(lo[j], z + 0.05), at(up[j], z + 0.05), at(up[i], z + 0.05)) }
        if (up[0][0] - r[0][0]).min(up[0][1] - r[0][1]) < 2.4 { return }
        for w in ws { for q in w.open.iter().step_by(2) { let c = (q[0] + q[1]) / 2.0; self.tub(&w.s, c - 1.3, c + 1.3, -1.35, -0.62, z + 0.05) } }
    }
    /// The cornice on its brackets, a pair to each pier; a long front has its ends and its middle raised. The flat roof.
    fn crown(&mut self, ws: &[Wall], r: &[V2], z: f64) {
        let k = self.tall;
        let p = |o: f64, y: f64| [o * k, z + y * k];
        self.mould("Belt", r, &[[0.0, z - HB], [PR, z - HB], [PR, z + 0.55 * k], p(0.3, 0.72), p(0.3, 0.8), p(0.9, 0.98), p(0.9, 1.42)]);
        self.mould("Ledge", r, &[p(0.9, 1.42), [-0.55, z + 1.5 * k]]);
        self.mould("Belt", r, &[[-0.55, z + 1.5 * k], [-0.55, z]]);
        let long = ws.iter().any(|w| !w.part.is_empty());
        for w in ws {
            let s = &w.s;
            for q in w.piers() { for u in [q[0] + 0.23, q[1] - 0.23] { self.bracket(s, u, z) } }
            for [a, b] in or(long && w.part.is_empty(), vec![[0.0, s.l]], w.part.clone()) {
                let (e, y0, y1, i, o) = ([or(a > 0.01, Some(a), None), or(b < s.l - 0.01, Some(b), None)], z + 1.4 * k, z + 3.1 * k, -0.55, 0.4 * k);
                self.run("Belt", s, e, &[[o, y0], [o, y1 - 0.45], [o + 0.18, y1 - 0.35], [o + 0.18, y1]]);
                self.run("Ledge", s, e, &[[o + 0.18, y1], [i, y1]]);
                self.run("Belt", s, e, &[[i, y1], [i, y0]]);
                // (its open ends)
                let end = |u: f64| [s.p(u, i, y0), s.p(u, o, y0), s.p(u, o, y1 - 0.45), s.p(u, o + 0.18, y1 - 0.35), s.p(u, o + 0.18, y1), s.p(u, i, y1)];
                if let Some(u) = e[0] { self.m.poly("Belt", &end(u)) }
                if let Some(u) = e[1] { let mut q = end(u); q.reverse(); self.m.poly("Belt", &q) }
            }
        }
        self.flat("Roof", &inset(r, 0.5), z + 0.05, true);
        // the free roof is a rectangle: where a corner is cut off it stops short of the cut
        let q = inset(r, 0.65);
        let c = q.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |a, p| [a[0].min(p[0]), a[1].min(p[1]), a[2].max(p[0]), a[3].max(p[1])]);
        let (x, y) = or(q.len() > 4, (c[2] - q[1][0], q[2][1] - c[1]), (0.0, 0.0));
        let c = or(x * (c[3] - c[1]) < y * (c[2] - c[0]), [c[0], c[1], c[2] - x, c[3]], [c[0], c[1] + y, c[2], c[3]]);
        self.trays.push(Tray { x0: c[0], y0: c[1], x1: c[2], y1: c[3], z: z + 0.05 });
    }
    fn bracket(&mut self, s: &Side, u: f64, z: f64) {
        let (k, h) = (self.tall, 0.15 * self.tall.max(1.0));
        if !self.m.mid() { return }
        let p = [[PR, z + 0.02 * k], [0.7 * k, z + 0.62 * k], [0.7 * k, z + 0.95 * k], [PR, z + 0.95 * k]];
        self.run("Belt", s, [Some(u - h), Some(u + h)], &p[..3]);
        for e in [-h, h] {
            let mut q = p.map(|c| s.p(u + e, c[0], c[1]));
            if e > 0.0 { q.reverse() }
            self.m.poly("Belt", &q);
        }
    }
    /// Over the cut corner: a stone tablet on the cornice with a clock.
    fn clock(&mut self, s: &Side, z: f64) {
        let (k, c) = (self.tall, s.l / 2.0);
        let (w, o) = ((s.l / 2.0 - 0.7).min(2.1 * k), 0.5 * k);
        let (r, y) = ((0.82 * k).min(0.53 * w), z + 2.8 * k);
        self.bx(s, "Belt", c - w, c + w, -0.55, o, z + 1.4 * k, z + 2.0 * k, "b");
        self.bx(s, "Belt", c - 0.62 * w, c + 0.62 * w, -0.55, o, z + 2.0 * k, z + 3.7 * k, "b");
        self.bx(s, "Ledge", c - 0.7 * w, c + 0.7 * w, -0.65, o + 0.12, z + 3.7 * k, z + 3.92 * k, "");
        if !self.m.mid() { return }
        let n = self.m.pick(20, 10, 0);
        let round = |r: f64, o: f64| (0..n).map(|i| { let t = 2.0 * PI * i as f64 / n as f64; s.p(c + r * t.cos(), o, y + r * t.sin()) }).collect::<Vec<_>>();
        self.m.poly("Metal", &round(r, o + 0.04));
        self.m.poly("Lamp", &round(r * 0.86, o + 0.07));
        self.face(s, "Metal", c - 0.05, c + 0.05, o + 0.1, y, y + 0.72 * r);
        self.face(s, "Metal", c - 0.05, c + 0.5 * r, o + 0.1, y - 0.05, y + 0.05);
    }
    // ---------------------------------------------------------------- the street level
    fn lamp(&mut self, s: &Side, u: f64, o: f64, z: f64) {
        self.bx(s, "Metal", u - 0.09, u + 0.09, o, o + 0.1, z - 0.1, z + 0.75, "k");
        self.bx(s, "Lamp", u - 0.14, u + 0.14, o + 0.1, o + 0.32, z, z + 0.6, "");
    }
    /// A leg from a to b that spreads under the beam, on a dark stone foot.
    fn leg(&mut self, s: &Side, a: f64, b: f64, on: V2, deep: f64) {
        let pz = self.pz;
        // (a quarter of an ellipse, from upright to level)
        let curve = |n: usize| std::iter::once([pz, 0.0]).chain((0..=n).map(|i| { let t = PI / 2.0 * i as f64 / n as f64; [3.6 + (SOF - 3.6) * t.sin(), 1.0 - t.cos()] })).collect::<Vec<_>>();
        let prof = self.m.pick(curve(6), curve(2), vec![[pz, 0.0], [4.6, 0.0], [SOF, 1.0]]);
        for w in prof.windows(2) {
            let ([z, e], [y, f]) = (w[0], w[1]);
            let (a0, b0, a1, b1) = (a - e * on[0], b + e * on[1], a - f * on[0], b + f * on[1]);
            self.quad(s, "Base", [[a0, 0.0, z], [b0, 0.0, z], [b1, 0.0, y], [a1, 0.0, y]]);
            if on[0] > 0.0 { self.quad(s, "Base", [[a0, -deep, z], [a0, 0.0, z], [a1, 0.0, y], [a1, -deep, y]]) }
            if on[1] > 0.0 { self.quad(s, "Base", [[b0, 0.0, z], [b0, -deep, z], [b1, -deep, y], [b1, 0.0, y]]) }
            // (seen from a covered walk)
            if self.street == 3 { self.quad(s, "Base", [[b0, -deep, z], [a0, -deep, z], [a1, -deep, y], [b1, -deep, y]]) }
        }
        let (f, z) = (0.08, pz + 0.6);
        if self.m.mid() {
            let (l, r) = (or(on[0] > 0.0, Some(a - f), None), or(on[1] > 0.0, Some(b + f), None));
            self.run("Pave", s, [l, r], &[[f, pz], [f, z], [0.0, z]]);
            if let Some(l) = l { self.quad(s, "Pave", [[l, -deep, pz], [l, f, pz], [l, f, z], [l, -deep, z]]) }
            if let Some(r) = r { self.quad(s, "Pave", [[r, f, pz], [r, -deep, pz], [r, -deep, z], [r, f, z]]) }
        }
    }
    /// Bars before the glass between a and b at depth o: n lights, rails at the heights `tr`, a low sill. They stop where
    /// the glass turns its corner, which deep in a covered walk comes before the opening ends.
    #[allow(clippy::too_many_arguments)]
    fn bars(&mut self, s: &Side, a: f64, b: f64, o: f64, z0: f64, z1: f64, n: usize, tr: &[f64]) {
        let e = s.ends(o);
        for i in 1..n { let u = a + (b - a) * i as f64 / n as f64; if e[0] < u && u < e[1] { self.bx(s, "Metal", u - 0.06, u + 0.06, o, o + 0.16, z0, z1, "btk") } }
        let (a, b) = (a.max(e[0]), b.min(e[1]));
        for z in tr { self.bx(s, "Metal", a, b, o, o + 0.13, z - 0.07, z + 0.07, "klr") }
        self.bx(s, "Metal", a, b, o, o + 0.2, z0, z0 + 0.35, "bklr");
    }
    #[allow(clippy::too_many_arguments)]
    fn doors(&mut self, s: &Side, uc: f64, o: f64, w: f64, h: f64, leaf: usize) {
        let z = self.pz;
        self.face(s, "Lobby", uc - w / 2.0, uc + w / 2.0, o + 0.05, z, z + h);
        for u in [uc - w / 2.0, uc + w / 2.0] { self.bx(s, "Metal", u - 0.08, u + 0.08, o, o + 0.3, z, z + h, "btk") }
        self.bx(s, "Metal", uc - w / 2.0 - 0.08, uc + w / 2.0 + 0.08, o, o + 0.3, z + h, z + h + 0.16, "k");
        let q = w / leaf as f64;
        for i in 0..or(self.m.near(), leaf, 0) {
            let c = uc - w / 2.0 + q * (i as f64 + 0.5);
            for u in [c - q / 2.0 + 0.09, c + q / 2.0 - 0.09] { self.bx(s, "Metal", u - 0.055, u + 0.055, o + 0.05, o + 0.15, z, z + h, "btk") }
            self.bx(s, "Metal", c - q / 2.0, c + q / 2.0, o + 0.05, o + 0.15, z, z + 0.25, "bk");
            let hu = c + (q / 2.0 - 0.24) * or(i % 2 == 0, 1.0, -1.0);
            self.bx(s, "Lamp", hu - 0.03, hu + 0.03, o + 0.17, o + 0.23, z + 0.8, z + 1.9, "");
        }
    }
    /// The way in: bronze doors under a marquee that hangs on two rods.
    fn entrance(&mut self, s: &Side, [a, b]: V2, o: f64) {
        let (c, z, e, out) = ((a + b) / 2.0, self.pz + 3.0, (b - a) / 2.0 + 0.2, 1.45);
        self.bars(s, a, b, o, self.pz, SOF, 3, &[z + 0.5]);
        self.doors(s, c, o + 0.1, 2.5f64.min(b - a - 0.5), 2.5, 2);
        self.mains.push(s.xy(c, o + 0.15));
        let i = o.max(-LD);
        self.bx(s, "Spandrel", c - e, c + e, i, out, z, z + 0.42, "t");
        self.bx(s, "Metal", c - e - 0.06, c + e + 0.06, i, out + 0.06, z + 0.42, z + 0.52, "");
        self.bx(s, "Metal", c - e - 0.04, c + e + 0.04, i, out + 0.04, z - 0.06, z + 0.04, "");
        for i in 0..or(self.m.near(), 5, 0) { let u = c + e * (i as f64 - 2.0) * 0.4; self.bx(s, "Lamp", u - 0.12, u + 0.12, out - 0.7, out - 0.46, z - 0.1, z - 0.06, "tk") }
        for u in [c - e + 0.25, c + e - 0.25] { self.bx(s, "Metal", u - 0.035, u + 0.035, 0.2, 0.27, z + 0.5, SOF + 0.4, "bt") }
        if self.pz > 0.2 { self.bx(s, "Stone", c - e, c + e, -0.05, 0.5, 0.0, self.pz / 2.0, "bk") }
    }
    /// A lit window display between a and b: shelves, a clothes rail, or cafe tables under lamps.
    #[allow(clippy::too_many_arguments)]
    fn goods(&mut self, s: &Side, a: f64, b: f64, o: f64, z: f64, kind: usize) {
        if !self.m.near() { return }
        let w = b - a;
        self.r = Dice::at(s.p(a, o, z));
        match kind {
            0 => for h in [0.62, 1.28] {
                self.bx(s, "Wood", a + 0.1, b - 0.1, o, o + 0.3, z + h, z + h + 0.06, "k");
                let mut u = a + 0.25;
                while u < b - 0.4 {
                    let (q, t) = (0.16 + 0.2 * self.r.random(), 0.2 + 0.28 * self.r.random());
                    let mat = ["Accent", "Belt", "Wood", "Metal"][self.r.below(4)];
                    self.bx(s, mat, u, u + q, o + 0.04, o + 0.24, z + h + 0.06, z + h + 0.06 + t, "bk");
                    u += q + 0.1 + 0.25 * self.r.random();
                }
            },
            1 => {
                self.bx(s, "Metal", a + 0.2, b - 0.2, o + 0.12, o + 0.17, z + 1.75, z + 1.8, "");
                let mut u = a + 0.35;
                while u < b - 0.5 {
                    let q = 0.22 + 0.1 * self.r.random();
                    let mat = ["Accent", "Belt", "Metal", "Wood"][self.r.below(4)];
                    let low = 0.75 - 0.25 * self.r.random();
                    self.bx(s, mat, u, u + q, o + 0.05, o + 0.24, z + low, z + 1.74, "k");
                    u += q + 0.09 + or(self.r.random() < 0.25, 0.5, 0.0);
                }
            }
            _ => {
                let n = ri(w / 1.7);
                for i in 0..n {
                    let u = a + w * (i as f64 + 0.5) / n as f64;
                    self.bx(s, "Wood", u - 0.55, u + 0.55, o + 0.02, o + 0.32, z + 0.66, z + 0.73, "k");
                    self.bx(s, "Metal", u - 0.05, u + 0.05, o + 0.12, o + 0.2, z, z + 0.66, "btk");
                    self.bx(s, "Metal", u - 0.02, u + 0.02, o + 0.14, o + 0.18, z + 1.6, z + 2.2, "bt");
                    self.bx(s, "Accent", u - 0.17, u + 0.17, o + 0.04, o + 0.3, z + 1.42, z + 1.62, "");
                }
            }
        }
    }
    /// One shop between two legs: a door to one side, next to its neighbour's, a wide lit window on a sill, a sign board, an awning.
    fn shop(&mut self, s: &Side, [a, b]: V2, left: bool) {
        let (c, o, z, dw) = (self.shopn, -SHOP, self.pz, 1.3);
        self.shopn += 1;
        self.bars(s, a, b, o, z, SOF, 3, &[5.0]);
        let dc = or(left, a + 0.25 + dw / 2.0, b - 0.25 - dw / 2.0);
        self.doors(s, dc, o + 0.2, dw, 2.35, 1);
        self.doors.push(s.xy(dc, o + 0.25));
        self.bx(s, "Metal", dc - dw / 2.0 - 0.08, dc + dw / 2.0 + 0.08, o + 0.1, o + 0.4, z + 2.51, z + 2.8, "k");
        let (u0, u1) = or(left, (dc + dw / 2.0 + 0.12, b - 0.1), (a + 0.1, dc - dw / 2.0 - 0.12));
        let (zs, zt, f) = (z + 0.5, z + 2.72, o + 0.72);
        self.bx(s, "Metal", u0, u1, o, f + 0.06, z, zs, "bk");
        self.face(s, "Display", u0, u1, o + 0.21, zs, zt);
        if self.m.mid() { self.bx(s, "Metal", u0, u1, o, f, zt, zt + 0.1, "k") }
        self.bx(s, "Lamp", u0 + 0.2, u1 - 0.2, o + 0.3, o + 0.42, zt - 0.05, zt, "t");
        let k = ri((u1 - u0) / 1.9);
        for i in 0..or(self.m.mid(), k + 1, 0) {
            let (u, inner) = (u0 + (u1 - u0) * i as f64 / k as f64, 0 < i && i < k);
            let e = or(inner, 0.05, 0.09);
            self.bx(s, "Metal", u0.max(u - e), u1.min(u + e), or(inner, f - 0.1, o), f, zs, zt, "bt");
        }
        self.goods(s, u0 + 0.1, u1 - 0.1, o + 0.24, zs, c % 3);
        let (y0, y1) = (z + 2.84, z + 3.62);
        self.bx(s, or(c % 2 == 0, "Accent", "Metal"), a + 0.04, b - 0.04, o, f + 0.04, y0, y1, "k");
        self.bx(s, "Metal", a, b, o, f + 0.14, y1, y1 + 0.12, "k");
        let p = s.xy((a + b) / 2.0, f + 0.04);
        self.boards.push(Board { x: p[0], y: p[1], z: (y0 + y1) / 2.0, face: s.o[1].atan2(s.o[0]), w: b - a - 0.16, h: y1 - y0 });
        self.awning(s, a + 0.08, b - 0.08, f + 0.05, y0 - 0.02, z + 2.28);
    }
    fn awning(&mut self, s: &Side, u0: f64, u1: f64, i: f64, zt: f64, zb: f64) {
        let (m, o) = ("Accent", 1.15);
        self.quad(s, m, [[u0, o, zb], [u1, o, zb], [u1, i, zt], [u0, i, zt]]);
        if self.m.mid() { self.quad(s, m, [[u0, i, zt - 0.05], [u1, i, zt - 0.05], [u1, o - 0.04, zb - 0.05], [u0, o - 0.04, zb - 0.05]]) }
        self.bx(s, m, u0, u1, o - 0.04, o, zb - 0.26, zb, "t");
        for (u, right) in [(u0, false), (u1, true)] {
            let mut t = [s.p(u, i, zt), s.p(u, i, zb), s.p(u, o, zb)];
            if right { t.reverse() }
            self.m.poly(m, &t);
            t.reverse();
            if self.m.near() { self.m.poly(m, &t) }
        }
    }
    /// One bay of the covered walk: a lamp under the ceiling, a bench before the glass.
    fn walk(&mut self, s: &Side, c: f64, deep: f64, bench: bool) {
        let (o, z) = (0.12 - (deep + LD) / 2.0, self.pz);
        self.bx(s, "Metal", c - 0.28, c + 0.28, o - 0.28, o + 0.28, SOF - 0.12, SOF, "t");
        self.bx(s, "Lamp", c - 0.22, c + 0.22, o - 0.22, o + 0.22, SOF - 0.34, SOF - 0.12, "t");
        if !bench || !self.m.near() { return }
        self.bx(s, "Wood", c - 1.1, c + 1.1, 0.3 - deep, 0.75 - deep, z + 0.4, z + 0.48, "");
        for u in [c - 0.85, c + 0.85] { self.bx(s, "Metal", u - 0.05, u + 0.05, 0.35 - deep, 0.7 - deep, z, z + 0.4, "bt") }
    }
    /// The street floors: the beam and its legs, and behind them a lobby, shops or a covered walk. `way`: the wall and the
    /// bay of each way in.
    fn ground(&mut self, r: &[V2], lot: Lot, way: &[(usize, usize)]) {
        let (g, pz, ws) = (self.street, self.pz, walls(r));
        self.mould("Belt", r, &[[0.0, SOF], [PR, SOF], [PR, BZ - 0.12], [0.4, BZ + 0.04], [0.4, BZ + 0.28]]);
        self.mould("Ledge", r, &[[0.4, BZ + 0.28], [0.0, BZ + HB]]);
        self.flat("Belt", r, SOF, false);
        self.m.bx("Stone", -lot.w / 2.0, -lot.d / 2.0, 0.0, lot.w / 2.0, lot.d / 2.0, pz, "b");
        // the covered walk is as deep as the lot allows
        let depth = or(g == 3, cl(0.2 * lot.w.min(lot.d), 1.9, 3.2), SHOP);
        for (k, w) in ws.iter().enumerate() {
            let (s, p) = (&w.s, w.piers());
            let (on, last, e) = (0.24 * (w.open[0][1] - w.open[0][0]), p.len() - 1, s.ends(-depth));
            self.m.glass("Lobby", s.xy(e[0], 0.0), s.xy(e[1], 0.0), pz, SOF, SOF, depth, 0.0, None);
            for (i, q) in p.iter().enumerate() {
                self.leg(s, q[0], q[1], [or(i > 0, on, 0.0), or(i < last, on, 0.0)], or(i == 0 || i == last, CW, LD));
                if strong(*q) { self.pylon(s, *q, pz, BZ) }
                if s.street() && 0 < i && i < last { self.lamp(s, (q[0] + q[1]) / 2.0, or(strong(*q), PO, 0.0), pz + 2.75) }
            }
            for (i, &[a, b]) in w.open.iter().enumerate() {
                if way.contains(&(k, i)) { self.entrance(s, [a, b], -depth) }
                else if g == 2 && s.street() { self.shop(s, [a, b], i % 2 == 1) }
                else {
                    self.bars(s, a, b, -depth, pz, SOF, 3, &[pz + 3.4]);
                    if g == 1 && s.street() { self.tub(s, a + 0.35, b - 0.35, -0.95, -0.2, pz) }
                    if g == 3 && s.street() { self.walk(s, (a + b) / 2.0, depth, i % 2 == 1) }
                }
            }
        }
    }
}

/// Floors of each row over n floors: `h` each, with what is left over in a lower row at the foot or one floor more on top.
/// Never a row of one: it reads as a blank band.
fn even(n: usize, h: usize) -> Vec<usize> {
    match (n / h, n % h) { (0, _) => vec![n], (1, 1) => vec![2, h - 1], (k, 0) => vec![h; k], (k, 1) => [vec![h; k - 1], vec![h + 1]].concat(), (k, r) => [vec![r], vec![h; k]].concat() }
}
/// One tall order between two low rows; a tall building has several of them.
fn order(n: usize) -> Vec<usize> {
    if n < 6 { return vec![n] }
    if n < 8 { return vec![2, n - 2] }
    let k = ri((n - 4) as f64 / 5.5);
    let each = |i: usize| (n - 4) * (i + 1) / k - (n - 4) * i / k;
    [vec![2], (0..k).map(each).collect(), vec![2]].concat()
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (hw, hd, n) = (lot.w / 2.0 - IN, lot.d / 2.0 - IN, (lot.floors as usize).saturating_sub(2).max(1));
    m.soft.push("Green".into());
    let mut b = B { m, r: Dice(7), street: lot.ground, pz: or(lot.ground == 1, 0.30, 0.15), tall: cl(0.75 + 0.018 * lot.floors as f64, 0.9, 1.5), plain: false, area: 0.0, trays: vec![], shopn: 0, mains: vec![], doors: vec![], boards: vec![] };
    // (frames of three floors, on a tall building of four and five, so that the belts stay few)
    let (all, h) = (rect(-hw, -hd, hw, hd), match n { 0..=26 => 3, 27..=42 => 4, _ => 5 });
    let tiers = match lot.shape {
        2 if n > 2 => {
            // one step back all round, a second one from ten floors up where the top does not get too thin
            let [x, y] = [hw, hd].map(|h| cl(0.23 * h, 1.3, 4.7));
            let ring = |i: f64| rect(i * x - hw, i * y - hd, hw - i * x, hd - i * y);
            let two = n > 7 && (hw - 2.0 * x).min(hd - 2.0 * y) > 3.6;
            let top = ri(or(two, 0.2, 0.32) * (n + 2) as f64).min(n - 2);
            let mut t = vec![(all, even(n - top * or(two, 2, 1), h)), (ring(1.0), even(top, h))];
            if two { t.push((ring(2.0), even(top, h))) }
            t
        }
        3 => { let c = 4.1f64.min(0.3 * lot.w.min(lot.d)); vec![(vec![[-hw, -hd], [hw - c, -hd], [hw, c - hd], [hw, hd], [-hw, hd]], order(n))] }
        _ => vec![(all, even(n, h))],
    };
    // the way in: in the middle of both street fronts, or in the cut corner
    let ws = walls(&tiers[0].0);
    let way = or(ws.len() > 4, vec![(1, ws[1].open.len() / 2)], vec![(0, ws[0].open.len() / 2), (1, ws[1].open.len() / 2)]);
    b.ground(&tiers[0].0, lot, &way);
    b.body(&tiers);
    // (on a long front the parapet stands higher at the corner)
    if ws.len() > 4 { b.clock(&ws[1].s, (n + 2) as f64 * FL + or(ws.iter().any(|w| !w.part.is_empty()), 1.7 * b.tall, 0.0)) }
    Info { area: b.area, trays: b.trays, pave: b.pz, doors: [b.mains, b.doors].concat(), boards: b.boards, foot: crate::Foot { floors: 2, z: 2.0 * FL, each: FL }, ..Info::default() }
}

//! GATHERED BRONZE COLUMNS, after 270 Park Avenue, New York (Foster + Partners, 2025). Thin upright slabs side by side:
//! each pair stops higher than the one outside it, and the middle one is tallest and ends in an open bronze crown. The
//! broad fronts carry bronze fins, the ends a tall diamond truss, and the whole tower stands on fans of bronze columns
//! that gather to a few points on the pavement. One shape, one street level.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Info, Lot};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// how far the piers stand out of the slab they belong to
const OV: f64 = 0.45;
/// the glass lies this far behind the slab's edge
const GI: f64 = 0.50;
/// the fins run on past every terrace as an open comb
const CAP: f64 = 1.7;
/// the pale line at each top: height above the floor, thickness
const CL: f64 = 0.05;
const CT: f64 = 0.55;
const SIDES: [f64; 2] = [-1.0, 1.0];

/// A wall's own frame: s runs along it (left to right seen from outside), out is away from the tower.
#[derive(Clone, Copy)]
struct Face(V2);
impl Face {
    fn p(self, s: f64, out: f64, z: f64) -> V3 { let o = self.0; [-o[1] * s + o[0] * out, o[0] * s + o[1] * out, z] }
    fn d(self) -> V3 { [-self.0[1], self.0[0], 0.0] }
    fn i(self) -> V3 { [-self.0[0], -self.0[1], 0.0] }
}
/// one upright on the broad front: a pale pier (true) or a bronze fin
type Post = (f64, bool);

struct T<'a> {
    m: &'a mut Mesh, r: Rand, bn: V2, en: V2,
    /// chance of its own for the lawns, so that nothing else moves with them
    lawn: Rand,
    /// short side, long side, and the measures that follow from them
    s: f64, l: f64, pw: f64, fw: f64, fd: f64, bz: f64, top: f64, h: f64,
    /// half thickness from slab 0 (outer) to 3 (middle); half length: full, after the first shoulder, after the second
    v: [f64; 4], u: [f64; 3],
    /// 1 where u to v turns as x to y does, else -1
    turn: f64,
    /// the top of each slab; the shoulders at the two ends
    vh: [f64; 4], eh: [f64; 3],
}

fn snap(x: f64) -> f64 { round_even(x / FL) * FL }
fn sort2(a: f64, b: f64) -> (f64, f64) { if b < a { (b, a) } else { (a, b) } }
/// even bays between two lines, about `aim` wide: the lines between them, ends included
fn bays(x0: f64, x1: f64, aim: f64) -> Vec<f64> {
    let n = round_even((x1 - x0) / aim).max(1.0) as usize;
    (0..=n).map(|q| x0 + (x1 - x0) * q as f64 / n as f64).collect()
}
/// the same without the two ends
fn inner(x0: f64, x1: f64, aim: f64) -> Vec<f64> { let b = bays(x0, x1, aim); b[1..b.len() - 1].to_vec() }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d, h) = (lot.w, lot.d, lot.floors as f64 * FL);
    // the slabs are stacked along the short side and run along the long one
    let (s, l, lx) = (w.min(d), w.max(d), w >= d);
    let a = 0.128 * s;
    let c = cl(0.085 * l, 2.6, 5.0);
    let mut t = T {
        m, r: Rand::new(7), lawn: Rand::new(11), s, l, h, top: h * 1.075, turn: if lx { -1.0 } else { 1.0 },
        bn: if lx { [0.0, -1.0] } else { [1.0, 0.0] }, en: if lx { [1.0, 0.0] } else { [0.0, -1.0] },
        pw: cl(s * 0.025, 0.60, 1.1), fw: cl(s * 0.0150, 0.36, 0.56), fd: cl(s * 0.030, 0.74, 0.92),
        bz: cl(snap(0.095 * h), 3.0 * FL, 6.0 * FL),
        v: [s / 2.0 - OV, s / 2.0 - a, s / 2.0 - 2.0 * a, s / 2.0 - 3.0 * a],
        u: [l / 2.0 - OV, l / 2.0 - c, l / 2.0 - 2.0 * c],
        vh: [snap(0.53 * h), snap(0.74 * h), snap(0.89 * h), snap(0.97 * h)],
        eh: [snap(0.63 * h), snap(0.815 * h), 1e9],
    };
    let posts = t.posts();
    for o in [t.bn, [-t.bn[0], -t.bn[1]]] { t.broad(Face(o), &posts) }
    for o in [t.en, [-t.en[0], -t.en[1]]] { t.end(Face(o)) }
    if !t.m.mid() { t.corners() }
    t.terraces();
    t.crown(&posts);
    let hi = t.foot();
    // the floors, as the drawing cuts them: a set back hall, then what stands at each height
    let area = (0..lot.floors).map(|q| {
        let z = q as f64 * FL;
        if z < t.bz - 0.1 { return 4.0 * (t.u[0] - hi) * (t.v[0] - hi) }
        match ((0..4).find(|j| t.vh[*j] > z + 0.1), (0..3).find(|j| t.eh[*j] > z + 0.1)) { (Some(k), Some(i)) => 4.0 * t.v[k] * t.u[i], _ => 0.0 }
    }).sum();
    Info { area, ..Default::default() }
}

impl T<'_> {
    // ------------------------------------------------------------------ pieces
    fn quad(&mut self, f: Face, mat: &str, s0: f64, s1: f64, out: f64, z0: f64, z1: f64) {
        self.m.quad_uv(mat, f.p(s0, out, z0), f.p(s1, out, z0), f.p(s1, out, z1), f.p(s0, out, z1), [[0.0, z0], [s1 - s0, z0], [s1 - s0, z1], [0.0, z1]], [s1 - s0, self.h]);
    }
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, f: Face, mat: &str, s0: f64, s1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, f.p((s0 + s1) / 2.0, (o0 + o1) / 2.0, z0), f.d(), f.i(), [0.0, 0.0, 1.0], s1 - s0, o1 - o0, z1 - z0, skip)
    }
    /// a bronze blade with a bevelled nose, so that one side always catches light; from the height `free` up it stands
    /// clear of the wall and shows its back
    #[allow(clippy::too_many_arguments)]
    fn fin(&mut self, f: Face, s: f64, w: f64, o0: f64, o1: f64, z0: f64, z1: f64, cap: bool, free: f64) {
        let near = [[-w / 2.0, o0], [-w / 2.0, o1 - w * 0.45], [-w * 0.2, o1], [w * 0.2, o1], [w / 2.0, o1 - w * 0.45], [w / 2.0, o0]];
        let mid = [near[0], near[2], near[3], near[5]];
        // too thin or too far for a front of its own: two faces to an edge, which still show a light and a dark side
        let edge = [[-w * 0.5, o0], [0.0, o1], [w * 0.5, o0]];
        let p: &[V2] = if self.m.near() { &near } else if w > 0.3 { &mid } else { &edge };
        let (n, back) = (p.len(), free < z1);
        for i in 0..if back { n } else { n - 1 } {
            let (q, r, z) = (p[i], p[(i + 1) % n], if i + 1 == n { z0.max(free) } else { z0 });
            self.m.quad("Bronze", f.p(s + q[0], q[1], z), f.p(s + r[0], r[1], z), f.p(s + r[0], r[1], z1), f.p(s + q[0], q[1], z1));
        }
        if cap && (self.m.mid() || back) { let c: Vec<V3> = p.iter().map(|q| f.p(s + q[0], q[1], z1)).collect(); self.m.poly("Bronze", &c) }
    }
    /// Far away the two piers that meet at each corner of each step are one square post (near and middle draw them on
    /// their own fronts).
    fn corners(&mut self) {
        let (u, v, vh, eh, pw) = (self.u, self.v, self.vh, self.eh, self.pw);
        for (x, y, z0, z1) in [(u[0], v[0], self.bz, vh[0]), (u[0], v[1], self.bz, eh[0]), (u[1], v[1], vh[0], vh[1]), (u[1], v[2], eh[0], eh[1]), (u[2], v[2], vh[1], vh[2]), (u[2], v[3], eh[1], self.top - CAP)] {
            for a in SIDES { for b in SIDES {
                // (the notch between the two is one slope, and the inner side leans out to where the end's pier shows beside the other)
                let mut p: Vec<V2> = [(x - pw - 0.3, y - pw), (x + OV - 0.08, y - pw), (x + OV - 0.08, y - 0.03), (x, y + OV - 0.05), (x - pw, y + OV - 0.05)].iter().map(|q| { let w = self.at(a * q.0, b * q.1, 0.0); [w[0], w[1]] }).collect();
                if a * b * self.turn < 0.0 { p.reverse() }
                self.m.prism("Pale", &p, z0, z1 + CAP + 0.25, Some("Pale"), None);
            } }
        }
    }
    /// the pale line along the top of a wall, `t` thick at height z; `free`: the crown's, open to both sides
    #[allow(clippy::too_many_arguments)]
    fn line(&mut self, f: Face, x0: f64, x1: f64, o0: f64, o1: f64, z: f64, t: f64, free: bool) {
        let (a, b) = (z + CL - t / 2.0, z + CL + t / 2.0);
        // far away one slope stands for its front and its top
        if self.m.l == 2 && !free {
            // (it starts in front of the fins, which end under it)
            self.m.quad("Edge", f.p(x0, o1 + 0.4, a + 0.2), f.p(x1, o1 + 0.4, a + 0.2), f.p(x1, o1 - 0.25, b + 0.2), f.p(x0, o1 - 0.25, b + 0.2));
        }
        else { self.bx(f, "Pale", x0, x1, o0, o1, a, b, self.m.pick("", if free { "blr" } else { "kblr" }, "blr")) }
    }
    /// the same on a slab's edge, with a bronze rail over it
    fn cap(&mut self, f: Face, x0: f64, x1: f64, out: f64, z: f64) {
        self.line(f, x0, x1, out - GI - 0.12, out + 0.03, z, CT, false);
        self.bx(f, "Bronze", x0, x1, out - GI + 0.02, out - GI + 0.12, z + 1.12, z + 1.22, "");
    }
    /// a bar of the truss from (s0, z0) to (s1, z1) in the plane of the wall
    #[allow(clippy::too_many_arguments)]
    fn bar(&mut self, f: Face, s0: f64, z0: f64, s1: f64, z1: f64, w: f64, o0: f64, o1: f64, free: bool) {
        let (a, b) = (f.p(s0, (o0 + o1) / 2.0, z0), f.p(s1, (o0 + o1) / 2.0, z1));
        let q = sub(b, a);
        let t = norm(q);
        let skip = self.m.pick(if free { "b" } else { "kb" }, if free { "bt" } else { "kbt" }, "");
        if self.m.l == 2 {
            // Far away one face, wider than the bar's front and leaning back a little to where the sun is: from no side does
            // it turn into a line, or the diamonds would read as a zigzag.
            let up = mul(cross(f.i(), t), if s1 > s0 { w * -0.675 } else { w * 0.675 });
            let oh = (o0 + o1) / 2.0;
            let mut p = [sub(f.p(s0, o1, z0), up), sub(f.p(s1, o1, z1), up), add(f.p(s1, oh, z1), up), add(f.p(s0, oh, z0), up)];
            if s1 < s0 { p.reverse() }
            self.m.poly("Bronze", &p);
            if free && z0.max(z1) > self.vh[3] { p.reverse(); self.m.poly("Bronze", &p) }
            return;
        }
        self.m.obox("Bronze", a, cross(f.i(), t), f.i(), t, w, o1 - o0, dot(q, q).sqrt(), skip)
    }
    fn beam(&mut self, mat: &str, a: V3, b: V3, w: f64, h: f64, skip: &str) {
        let q = sub(b, a);
        let t = norm(q);
        let x = if t[2].abs() < 0.98 { norm(cross(t, [0.0, 0.0, 1.0])) } else { [1.0, 0.0, 0.0] };
        self.m.obox(mat, a, x, cross(t, x), t, w, h, dot(q, q).sqrt(), skip)
    }
    /// a place in the plan: u along the long side, v along the short one
    fn at(&self, u: f64, v: f64, z: f64) -> V3 { [u * self.en[0] + v * self.bn[0], u * self.en[1] + v * self.bn[1], z] }
    #[allow(clippy::too_many_arguments)]
    fn tbox(&mut self, mat: &str, u0: f64, v0: f64, z0: f64, u1: f64, v1: f64, z1: f64, skip: &str) {
        let (a, b) = (self.at(u0, v0, z0), self.at(u1, v1, z1));
        self.m.bx(mat, a[0].min(b[0]), a[1].min(b[1]), z0, a[0].max(b[0]), a[1].max(b[1]), z1, skip)
    }
    fn flat(&mut self, mat: &str, u0: f64, v0: f64, u1: f64, v1: f64, z: f64) {
        let (a, b) = (self.at(u0, v0, z), self.at(u1, v1, z));
        let ((x0, x1), (y0, y1)) = (sort2(a[0], b[0]), sort2(a[1], b[1]));
        self.m.poly(mat, &[[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]])
    }
    /// how far the ends have stepped in at s: 0 not at all, 2 fully
    fn ui(&self, s: f64) -> usize { if s.abs() > self.u[1] + 0.01 { 0 } else if s.abs() > self.u[2] + 0.01 { 1 } else { 2 } }

    // ------------------------------------------------------------------ the broad fronts
    /// The shoulder lines are piers all the way down; the fields between them get even bays.
    fn posts(&self) -> Vec<Post> {
        let (aim, p, u) = (if self.s < 40.0 { 3.0 } else { 3.6 }, self.pw / 2.0, self.u);
        let mut all: Vec<Post> = inner(-u[2] + p, u[2] - p, aim).iter().map(|x| (*x, false)).collect();
        for (a, b) in [(u[2], u[1]), (u[1], u[0])] { for x in inner(a - p, b - p, aim) { for s in SIDES { all.push((s * x, false)) } } }
        for q in u { for s in SIDES { all.push((s * (q - p), true)) } }
        all.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
        all
    }
    fn broad(&mut self, f: Face, posts: &[Post]) {
        let (u, pw, fw, fd) = (self.u, self.pw, self.fw, self.fd);
        for k in 0..4 {
            let (zb, out, last) = (if k == 0 { self.bz } else { self.vh[k - 1] }, self.v[k], k == 3);
            let hc = |t: &Self, i: usize| t.eh[i].min(t.vh[k]);
            // glass, one sheet for each stretch between shoulder lines
            for i in 0..2 {
                let zt = hc(self, i);
                if zt > zb + 0.1 {
                    self.quad(f, "Glass", u[i + 1], u[i], out - GI, zb, zt);
                    self.quad(f, "Glass", -u[i], -u[i + 1], out - GI, zb, zt);
                }
            }
            self.quad(f, "Glass", -u[2], u[2], out - GI, zb, self.vh[k]);
            for (x, pier) in posts {
                let i = self.ui(*x);
                let zt = hc(self, i);
                if zt <= zb + 0.1 { continue }
                let z1 = if last && i == 2 { self.top } else { zt + CAP };
                let zf = if last || self.m.mid() { z1 - 0.02 } else { zt - 0.15 };
                if *pier {
                    // (at a corner: see `corners` for the far level)
                    let alone = k == 0 && i > 0 || k == 1 && i == 2;
                    if alone || self.m.mid() { self.bx(f, "Pale", x - pw / 2.0, x + pw / 2.0, out - GI - 0.05, out + OV - 0.05, zb, z1 + 0.25, if last || self.m.near() { "b" } else { "kb" }) }
                }
                else { let e = self.free(last, zt); self.fin(f, *x, fw, out - GI - if last { 0.1 } else { 0.05 }, out - GI + fd, zb, zf, true, e) }
            }
            // thin fins between the main ones; near each top they thicken into a comb
            for w in posts.windows(2) {
                let x = (w[0].0 + w[1].0) / 2.0;
                let i = self.ui(x);
                let zt = hc(self, i);
                if zt <= zb + 0.1 { continue }
                let z1 = if last && i == 2 { self.top } else { zt + CAP };
                let zc = zb.max(zt - if last { 3.0 } else { 2.0 } * FL);
                if !self.m.mid() {
                    // far away the fin stays thin to the top, unless the comb is a good part of a short slab; on the
                    // middle slab, whose crown is open, the comb has a back and no short piece of thin fin below it
                    let (z1, comb) = (if last { z1 - 0.45 } else { zt - 0.15 }, last || zt - zc > 0.3 * (zt - zb));
                    let zc = if last && zc - zb < 2.5 * FL { zb } else if comb { zc } else { z1 };
                    if zc > zb { self.fin(f, x, 0.26, out - GI - 0.05, out - GI + 0.32, zb, zc, false, f64::INFINITY) }
                    if comb { self.fin(f, x, (fw * 0.7).min(0.3), out - GI - 0.05, out - GI + fd * 0.8, zc, z1, last, if last { 0.0 } else { f64::INFINITY }) }
                    continue;
                }
                self.fin(f, x, 0.16, out - GI - 0.05, out - GI + 0.26, zb, zc, false, f64::INFINITY);
                let e = self.free(last, zt);
                self.fin(f, x, fw * 0.7, out - GI - 0.05, out - GI + fd * 0.8, zc, z1 - 0.45, true, e);
            }
            if last {
                for (z, t) in [(self.top - CAP, 0.8), (self.vh[3], CT)] { self.line(f, -u[2], u[2], out - GI - 0.12, out + 0.03, z, t, true) }
            } else {
                let iu = self.reach(k);
                self.cap(f, -u[iu], u[iu], out, self.vh[k]);
                // the shoulder's line turns the corner
                for i in 0..2 {
                    if zb + 0.1 < self.eh[i] && self.eh[i] < self.vh[k] {
                        for s in SIDES { let (a, b) = sort2(s * (u[i + 1] + 0.02), s * u[i]); self.cap(f, a, b, out, self.eh[i]) }
                    }
                }
            }
        }
    }
    /// from what height a blade that runs on past the terrace at z shows its back (the crown's all the way down)
    fn free(&self, crown: bool, z: f64) -> f64 { if crown { 0.0 } else if self.m.near() { z + 0.3 } else { f64::INFINITY } }
    /// how far out the slab k still runs at its top
    fn reach(&self, k: usize) -> usize { (0..3).find(|i| self.eh[*i] > self.vh[k]).unwrap_or(2) }

    // ------------------------------------------------------------------ the ends
    /// Tall diamonds on the slabs that go on, plain finned strips on the pair that stops.
    fn end(&mut self, f: Face) {
        let (u, v, pw, fw) = (self.u, self.v, self.pw, self.fw);
        let bw = cl(self.s * 0.030, 0.72, 1.3);
        for i in 0..3 {
            let (out, zb, g) = (u[i], if i == 0 { self.bz } else { self.eh[i - 1] }, v[i + 1]);
            let zt = self.eh[i].min(self.vh[3]);
            let z1 = if i == 2 { self.top } else { zt + CAP };
            for s in SIDES {
                let ((x0, x1), top) = (sort2(s * v[i + 1], s * v[i]), self.vh[i]);
                // its last centimetres lie past the next front: from far away a crack, so there it ends sooner (and lies flush)
                let (cut, deep) = self.m.pick((0.0, 0.35), (0.1, 0.35), (GI, 0.0));
                self.quad(f, "Glass", if s < 0.0 { x0 + cut } else { x0 }, if s < 0.0 { x1 } else { x1 - cut }, out - GI - deep, zb, top);
                let e = s * (v[i] - pw / 2.0);
                if self.m.mid() { self.bx(f, "Pale", e - pw / 2.0 + 0.03, e + pw / 2.0 - 0.03, out - GI - 0.4, out + OV - 0.08, zb, top + CAP + 0.2, "b") }
                let (a, b) = sort2(s * (v[i + 1] + 0.02), s * (v[i] - GI - 0.12));
                self.line(f, a, b, out - GI - 0.4, out - 0.05, top, CT, false);
                let e = self.free(false, top);
                for x in inner(v[i + 1] + 0.1, v[i] - pw, 1.5) { self.fin(f, s * x, fw * 0.7, out - GI - 0.4, out + 0.1, zb, if self.m.mid() { top + CAP - 0.05 } else { top - 0.15 }, true, e) }
            }
            // the truss
            self.quad(f, "Glass", -g, g, out - GI, zb, zt);
            for s in SIDES {
                let e = s * (g - pw / 2.0);
                if self.m.mid() { self.bx(f, "Pale", e - pw / 2.0, e + pw / 2.0, out - GI - if i < 2 { 0.4 } else { 0.05 }, out + OV - 0.05, zb, z1 + 0.25, "b") }
                // the crown's are not as deep: below it their side runs on to the glass beside them
                if self.m.mid() && i == 2 {
                    let (o0, o1, z) = if s > 0.0 { (out - GI, out - GI - 0.4, self.vh[2]) } else { (out - GI - 0.4, out - GI, self.vh[2]) };
                    self.m.quad("Pale", f.p(s * g, o0, zb), f.p(s * g, o1, zb), f.p(s * g, o1, z), f.p(s * g, o0, z));
                }
            }
            // the joints between the slabs behind it
            for q in i + 2..4 { for s in SIDES {
                let x = s * v[q];
                if self.m.mid() { self.fin(f, x, fw * 0.8, out - GI - 0.05, out - GI + 0.30, zb, zt, false, f64::INFINITY) } else { self.quad(f, "Bronze", x - 0.22, x + 0.22, out - GI + 0.3, zb, zt) }
            } }
            let gw = g - pw;
            let hh = if i == 2 { self.top - CAP } else { zt } - 0.25 - zb;
            let n = round_even(hh / (gw * 2.0 * if i < 2 { 2.2 } else { 2.7 })).max(1.0) as usize;
            let step = hh / n as f64;
            for q in 0..n {
                let zq = zb + step * q as f64;
                for s in SIDES {
                    let o1 = out + 0.12 + s * 0.012;
                    self.bar(f, 0.0, zq, s * gw, zq + step / 2.0, bw, out - GI, o1, i == 2);
                    self.bar(f, s * gw, zq + step / 2.0, 0.0, zq + step, bw, out - GI, o1, i == 2);
                }
                for z in [zq + step / 2.0, zq] {
                    if z == zb { continue }
                    if self.m.mid() { self.bx(f, "Bronze", -gw, gw, out - GI, out - 0.12, z - 0.18, z + 0.18, self.m.pick(if i == 2 { "" } else { "k" }, if i == 2 { "blr" } else { "kblr" }, "")) }
                    else { self.m.quad("Bronze", f.p(-gw, out - 0.12, z - 0.2), f.p(gw, out - 0.12, z - 0.2), f.p(gw, out - GI, z + 0.2), f.p(-gw, out - GI, z + 0.2)) }
                }
                if !self.m.near() { continue }
                // a cast node at the two sides
                let z = zq + step / 2.0;
                self.m.poly("Bronze", &[f.p(gw - bw * 1.3, out + 0.16, z), f.p(gw, out + 0.16, z - bw * 1.8), f.p(gw, out + 0.16, z + bw * 1.8)]);
                self.m.poly("Bronze", &[f.p(-gw + bw * 1.3, out + 0.16, z), f.p(-gw, out + 0.16, z + bw * 1.8), f.p(-gw, out + 0.16, z - bw * 1.8)]);
            }
            let e = g - GI - 0.12;
            self.line(f, -e, e, out - GI - 0.12, out + 0.03, zt, CT, i == 2);
            if i == 2 { self.line(f, -e, e, out - GI - 0.12, out + 0.03, self.top - CAP, 0.8, true) }
            else { self.bx(f, "Bronze", -g + pw, g - pw, out - GI + 0.02, out - GI + 0.12, zt + 1.12, zt + 1.22, "") }
            if !self.m.mid() { continue }
            let e = self.free(i == 2, zt - 0.5);
            for x in inner(-g + pw, g - pw, 1.5) { self.fin(f, x, fw * 0.7, out - GI - 0.05, out + 0.2, if i == 2 { self.top - CAP } else { zt } - 0.2, z1 - 0.3, true, e) }
        }
    }

    // ------------------------------------------------------------------ the terraces
    /// a round bush: near, two rings and a tip; middle, a tip over four sides; far, nothing (the bed is a hedge then)
    fn bush(&mut self, u: f64, v: f64, z: f64, r: f64, h: f64, mat: &str) {
        let c = self.at(u, v, 0.0);
        let t = self.r.random() * 6.0;
        let mut ring = |k: f64, zz: f64| -> Vec<V3> { (0..6).map(|i| {
            let q = t + i as f64 * 2.0 * PI / 6.0;
            let x = c[0] + r * k * q.cos() * (0.85 + 0.3 * self.r.random());
            [x, c[1] + r * k * q.sin() * (0.85 + 0.3 * self.r.random()), zz]
        }).collect() };
        let (a, b) = (ring(0.75, z), ring(1.0, z + h * 0.5));
        if self.m.l == 2 { return }
        if self.m.l == 1 {
            let b: Vec<V3> = ngon(c[0], c[1], r * 1.1, 4, t).iter().map(|p| at(*p, z + h * 0.25)).collect();
            for i in 0..4 { self.m.poly(mat, &[b[i], b[(i + 1) % 4], [c[0], c[1], z + h]]) }
            return;
        }
        for i in 0..6 {
            let j = (i + 1) % 6;
            self.m.quad(mat, a[i], a[j], b[j], b[i]);
            self.m.poly(mat, &[b[i], b[j], [c[0], c[1], z + h]]);
        }
    }
    fn tree(&mut self, u: f64, v: f64, z: f64, r: f64) {
        let c = self.at(u, v, 0.0);
        self.m.bx("Bronze", c[0] - 0.09, c[1] - 0.09, z, c[0] + 0.09, c[1] + 0.09, z + 1.6, "bt");
        self.bush(u, v, z + 1.2, r, r * 2.0, "Green");
        self.bush(u + r * 0.5, v - r * 0.3, z + 1.0, r * 0.7, r * 1.2, "Leaf");
    }
    /// Pale paving and planted beds along the open edge, broken where the big piers land. `along_u`: the long way is u;
    /// `outer` is the sign of the open side.
    #[allow(clippy::too_many_arguments)]
    fn terrace(&mut self, u0: f64, v0: f64, u1: f64, v1: f64, z: f64, along_u: bool, outer: f64) {
        // (on a shoulder it runs on under the wall behind it: beside the truss that wall stands 0.35 m further in)
        let (p0, p1) = if along_u { (u0, u1) } else if outer > 0.0 { (u0 - 0.45, u1) } else { (u0, u1 + 0.45) };
        // (far away the pale line at the edge is one slope and hides no joint: there it meets the glass and runs out to the line)
        let (o, up) = self.m.pick((0.0, 0.04), (0.0, 0.04), (0.22, 0.0));
        self.flat("Paving", p0 - o, v0 - o, p1 + o, v1 + o, z + up);
        let ((lo, hi), (a0, a1)) = if along_u { ((u0, u1), (v0, v1)) } else { ((v0, v1), (u0, u1)) };
        let d = a1 - a0;
        let bw = (d * 0.36).min(1.5);
        let e = if outer > 0.0 { (a1 - 0.75 - bw, a1 - 0.75) } else { (a0 + 0.75, a0 + 0.75 + bw) };
        let n = round_even((hi - lo) / 9.0).max(1.0);
        for q in 0..n as usize {
            let (s0, s1) = (lo + (hi - lo) * q as f64 / n + 1.05, lo + (hi - lo) * (q + 1) as f64 / n - 1.05);
            if s1 - s0 < 1.2 { continue }
            // the planter; far away its leaves alone, as one flat piece
            let (a, b) = if along_u { ((s0, e.0), (s1, e.1)) } else { ((e.0, s0), (e.1, s1)) };
            if self.m.mid() { self.tbox("Pale", a.0, a.1, z + 0.04, b.0, b.1, z + 0.55, self.m.pick("b", if along_u == (self.bn[0] == 0.0) { "blr" } else { "bfk" }, "")) }
            else { let (e, h) = if d > 4.0 { (0.4, 1.3) } else { (0.1, 0.9) }; self.flat("Hedge", a.0 - e, a.1 - e, b.0 + e, b.1 + e, z + h) }
            let w = (e.0 + e.1) / 2.0;
            let mut x = s0 + 0.6;
            while x < s1 - 0.3 {
                let r = self.r.uniform(0.55, 0.8) * (bw / 1.1).sqrt();
                let y = w + self.r.uniform(-0.1, 0.1);
                let (pu, pv) = if along_u { (x, y) } else { (y, x) };
                if d > 4.0 && self.r.random() < 0.3 { let q = self.r.uniform(1.0, 1.4); self.tree(pu, pv, z + 0.5, q) }
                else {
                    let h = self.r.uniform(0.7, 1.3);
                    let mat = if self.r.random() < 0.6 { "Green" } else { "Leaf" };
                    self.bush(pu, pv, z + 0.5, r, h, mat)
                }
                x += r * 1.5;
            }
            if along_u && self.s > 52.0 { self.lawn(s0, s1, a0, a1, outer, d - bw - 1.95, z) }
        }
    }
    /// The slabs of a tower this deep step back by 7 to 11 m: behind the bed a lawn, between a path and the walk along
    /// the wall, with a tree or two. It runs from s0 to s1, and from 1.7 m to `far` off the wall.
    #[allow(clippy::too_many_arguments)]
    fn lawn(&mut self, s0: f64, s1: f64, a0: f64, a1: f64, outer: f64, far: f64, z: f64) {
        let off = |x: f64| if outer > 0.0 { a0 + x } else { a1 - x };
        let (p, q) = sort2(off(1.7), off(far));
        if self.m.near() { self.tbox("Pale", s0, p, z + 0.04, s1, q, z + 0.2, "b") }
        self.flat("Green", s0 + 0.15, p + 0.15, s1 - 0.15, q - 0.15, z + 0.22);
        std::mem::swap(&mut self.r, &mut self.lawn);
        let n = if q - p > 4.0 { 2 } else { 1 };
        for i in 0..n {
            let (t, y, r) = (self.r.uniform(0.15, 0.85), 1.7 + (far - 1.7) * self.r.uniform(0.35, 0.65), self.r.uniform(1.2, 1.7));
            // (no wider than leaves the fins of the wall clear)
            self.tree(s0 + (s1 - s0) * (i as f64 + t) / n as f64, off(y), z + 0.2, r.min((y - 1.0) / 1.15))
        }
        std::mem::swap(&mut self.r, &mut self.lawn);
    }
    fn terraces(&mut self) {
        let (u, v) = (self.u, self.v);
        for k in 0..3 {
            let e = u[self.reach(k)] - GI;
            for s in SIDES { let (v0, v1) = sort2(s * (v[k + 1] - GI), s * (v[k] - GI)); self.terrace(-e, v0, e, v1, self.vh[k], true, s) }
        }
        for i in 0..2 {
            for s in SIDES { let (u0, u1) = sort2(s * (u[i + 1] - GI), s * (u[i] - GI)); self.terrace(u0, -v[i + 1] + GI, u1, v[i + 1] - GI, self.eh[i], false, s) }
        }
    }

    // ------------------------------------------------------------------ the crown
    /// The fins of the middle slab run on past the roof and fold over it as open frames; a long pitched glass roof, the
    /// winter garden, stands under them.
    fn crown(&mut self, posts: &[Post]) {
        let (zr, g, u2, v3) = (self.vh[3], self.v[3] - GI, self.u[2], self.v[3]);
        self.flat("Paving", -u2 + 0.3, -v3 + 0.3, u2 - 0.3, v3 - 0.3, zr + 0.04);
        let zf = self.top - CAP - 0.1;
        for (x, _) in posts {
            if self.ui(*x) == 2 && x.abs() < u2 - self.pw { let (a, b) = (self.at(*x, -g - 0.1, zf), self.at(*x, g + 0.1, zf)); self.beam("Bronze", a, b, self.fw, 0.7, self.m.pick("bt", "bt", "btk")) } // (far without its underside)
        }
        let zg = zr + (self.top - zr) * 0.42;
        let ue = u2 - 3.0;
        if ue > 3.0 {
            let w = g - 1.1;
            let q = [(-ue, -w), (ue, -w), (ue, w), (-ue, w)].map(|(a, b)| self.at(a, b, zr + 1.6));
            let (r0, r1) = (self.at(-ue, 0.0, zg), self.at(ue, 0.0, zg));
            self.tbox("Pale", -ue, -w, zr + 0.04, ue, w, zr + 1.6, "bt");
            for mut t in [[q[0], q[1], r1, r0], [q[2], q[3], r0, r1]] {
                if cross(sub(t[1], t[0]), sub(t[2], t[0]))[2] <= 0.0 { t.reverse() }
                self.m.quad("Glass", t[0], t[1], t[2], t[3]);
            }
            for mut t in [[q[1], q[2], r1], [q[3], q[0], r0]] {
                if dot(cross(sub(t[1], t[0]), sub(t[2], t[0])), sub(t[2], [0.0, 0.0, zg])) <= 0.0 { t.reverse() }
                self.m.poly("Pale", &t);
            }
            for x in bays(-ue, ue, 2.0) {
                for s in SIDES { let (a, b) = (self.at(x, s * w, zr + 1.68), self.at(x, 0.0, zg + 0.08)); self.beam("Pale", a, b, 0.14, 0.14, "bt") }
            }
            let (a, b) = (self.at(-ue, 0.0, zg + 0.1), self.at(ue, 0.0, zg + 0.1));
            self.beam("Pale", a, b, 0.3, 0.3, "bt");
        }
    }

    // ------------------------------------------------------------------ the foot
    /// An open glass hall behind fans of bronze columns that gather to a few points. Gives how far the hall is set back.
    fn foot(&mut self) -> f64 {
        let (l, s, bz) = (self.l, self.s, self.bz);
        let faces = [(Face(self.bn), l, s), (Face([-self.bn[0], -self.bn[1]]), l, s), (Face(self.en), s, l), (Face([-self.en[0], -self.en[1]]), s, l)];
        self.flat("Paving", -l / 2.0, -s / 2.0, l / 2.0, s / 2.0, 0.15);
        for (f, w, d) in faces { self.quad(f, "Pale", -w / 2.0, w / 2.0, d / 2.0, 0.0, 0.15) }
        let hi = cl(s * 0.13, 2.8, 5.5);
        // the ceiling over it all
        let (a, b) = (self.at(-self.u[0], -self.v[0], 0.0), self.at(self.u[0], self.v[0], 0.0));
        let ((x0, x1), (y0, y1), z) = (sort2(a[0], b[0]), sort2(a[1], b[1]), bz - 0.6);
        self.m.poly("Pale", &[[x0, y1, z], [x1, y1, z], [x1, y0, z], [x0, y0, z]]);
        let aw = cl(s * 0.026, 0.62, 1.05);
        for (f, w, _) in faces {
            let (l, o) = if w == l { (self.u[0], self.v[0]) } else { (self.v[0], self.u[0]) };
            self.bx(f, "Pale", -l - OV + 0.05, l + OV - 0.05, o - GI - 0.3, o + OV, bz - 0.75, bz + 0.3, self.m.pick("", "k", "klr")); // transfer beam
            let n = 2.0 * round_even(2.0 * l / 28.0).max(1.0);
            let (sp, base) = (2.0 * l / n, o - 1.0);
            // how far an outer arm leans, and how much further it has to run until its square end is all inside the beam
            let (dx, dz) = (sp * 0.4925, bz - 1.7);
            let (si, co) = (dx / dx.hypot(dz), dz / dx.hypot(dz));
            for q in 0..n as usize {
                let x = -l + sp * (q as f64 + 0.5);
                let q0 = q == 0 || q + 1 == n as usize; // the fans at the ends are seen from behind too, past the corner
                for t in 0..5 {
                    let y = x + sp * (t as f64 / 4.0 - 0.5) * 0.985;
                    let (a, b, w) = (f.p(x, base, 1.0), f.p(cl(y, -l + aw * 0.4, l - aw * 0.4), o - 0.15, bz - 0.7), if t % 4 == 0 { aw } else { aw * 0.72 });
                    let b = add(b, mul(sub(b, a), (w / 2.0 * si + 0.03) / co / dx.hypot(dz)));
                    if self.m.mid() { self.beam("Bronze", a, b, w, aw * 0.8, "bt"); continue }
                    let q = mul(f.d(), w);
                    self.m.quad("Bronze", sub(a, q), add(a, q), add(b, q), sub(b, q));
                    if q0 { self.m.quad("Bronze", sub(b, q), add(b, q), add(a, q), sub(a, q)) }
                }
                self.m.obox("Bronze", f.p(x, base, 0.15), f.d(), f.i(), [0.0, 0.0, 1.0], aw * 2.1, aw * 1.6, 1.25, self.m.pick("b", "kb", "kbtlr"));
                self.m.obox("Pale", f.p(x, base, 0.15), f.d(), f.i(), [0.0, 0.0, 1.0], aw * 3.2, aw * 2.4, 0.45, self.m.pick("b", "kb", "bktlrf"));
            }
            // the hall's glass, its mullions and one transom
            let (l2, o2) = (l - hi, o - hi);
            self.quad(f, "Lobby", -l2, l2, o2, 0.15, bz - 0.6);
            for x in bays(-l2, l2, 2.9) { self.bx(f, "Bronze", x - 0.1, x + 0.1, o2 - 0.05, o2 + 0.4, 0.15, bz - 0.6, self.m.pick("kbt", "kbtlr", "")) }
            self.bx(f, "Bronze", -l2, l2, o2 - 0.02, o2 + 0.25, bz * 0.5 - 0.18, bz * 0.5 + 0.18, "k");
            // the entrance: a tall pale portal that reaches out to the street, under the peak where two fans meet, and as
            // wide as leaves their inner arms clear of its roof
            let (ph, oe, pt) = ((bz * 0.44).min(8.2), o + 0.1, 0.75);
            let clear = sp / 2.0 - dx * (ph - 0.2) / dz - aw / 2.0 / co - 0.12;
            let pw = (sp * 0.52).min(8.5).min(2.0 * clear - pt);
            for s in SIDES { self.bx(f, "Pale", s * pw / 2.0 - pt / 2.0, s * pw / 2.0 + pt / 2.0, o2, oe, 0.15, ph, self.m.pick("kb", "kbt", "kbt")) }
            self.bx(f, "Pale", -pw / 2.0 - pt / 2.0, pw / 2.0 + pt / 2.0, o2, oe + 0.35, ph, ph + 0.8, self.m.pick("k", "k", "kblr"));
            self.quad(f, "Lobby", -pw / 2.0, pw / 2.0, o2 + 1.2, 0.15, ph);
            for x in inner(-pw / 2.0, pw / 2.0, 1.7) { self.bx(f, "Bronze", x - 0.09, x + 0.09, o2 + 1.15, o2 + 1.45, 0.15, ph, self.m.pick("kbt", "kbtlr", "")) }
            self.bx(f, "Bronze", -pw / 2.0, pw / 2.0, o2 + 1.15, o2 + 1.9, 3.3, 3.6, "k");
        }
        hi
    }
}

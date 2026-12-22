//! CONCRETE PETALS, after Marina City, Chicago (Bertrand Goldberg, 1968). Stacked half round balconies over an open spiral
//! of parked cars, a dark gap between the two, a stepped rosette and an opening flower on top. An arcade fills the lot at
//! the street; a long lot carries two towers, one a little lower.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Info, Lot};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// one turn of the spiral of cars climbs this much
const TURN: f64 = 3.05;
/// the parapet of the arcade
const PH: f64 = 0.95;
const CARS: [&str; 9] = ["CarPale", "CarPale", "CarPale", "CarGlass", "CarGlass", "CarBlue", "CarBlue", "CarRed", "CarGold"];
/// a building of more petals than this draws each with fewer faces, and its cars and ramp too
const MANY: i64 = 620;
/// the least half width of one of two towers
const LEAST: f64 = 7.8;
/// the materials of round concrete: what of one name meets is shaded round, so neighbours take turns
const SHELL: [&str; 2] = ["Shell0", "Shell1"];
const UP: V3 = [0.0, 0.0, 1.0];

fn count(x: f64) -> i64 { round_even(x) as i64 }
fn len(a: V2, b: V2) -> f64 { (b[0] - a[0]).hypot(b[1] - a[1]) }
fn dir(a: V2, b: V2) -> (f64, V2, V2) { let l = len(a, b); let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; (l, d, [d[1], -d[0]]) }
fn flat3(d: V2) -> V3 { [d[0], d[1], 0.0] }
fn row(p: &[V2], z: f64) -> Vec<V3> { p.iter().map(|p| at(*p, z)).collect() }
/// a closed ring ends where it starts
fn round(p: &[V2]) -> Vec<V2> { let mut p = p.to_vec(); p.push(p[0]); p }
fn shoe(p: &[V2]) -> f64 { let n = p.len(); (0..n).map(|i| p[i][0] * p[(i + 1) % n][1] - p[(i + 1) % n][0] * p[i][1]).sum::<f64>().abs() / 2.0 }

/// superellipse with equal steps along its length
struct Oval { c: V2, p: Vec<V2>, s: Vec<f64> }
const STEPS: usize = 1440;
impl Oval {
    fn new(c: V2, a: f64, b: f64, ex: f64) -> Oval {
        let e = |x: f64| x.abs().powf(2.0 / ex).copysign(x);
        let p: Vec<V2> = (0..=STEPS).map(|i| { let t = 2.0 * PI * i as f64 / STEPS as f64 - PI / 2.0; [a * e(t.cos()), b * e(t.sin())] }).collect();
        let mut s = vec![0.0];
        for w in p.windows(2) { s.push(s[s.len() - 1] + len(w[0], w[1])) }
        Oval { c, p, s }
    }
    fn len(&self) -> f64 { self.s[STEPS] }
    /// the point a share f of the way round from the middle of the south front, pushed in by s; and the way out there
    fn at(&self, f: f64, s: f64) -> (V2, V2) {
        let x = f.rem_euclid(1.0) * self.len();
        let i = self.s.partition_point(|q| *q <= x).saturating_sub(1).min(STEPS - 1);
        let t = (x - self.s[i]) / (self.s[i + 1] - self.s[i]).max(1e-9);
        let (p, q) = (self.p[i], self.p[i + 1]);
        let (a, b) = (if i > 5 { self.p[i - 6] } else { self.p[STEPS + 1 + i - 7] }, self.p[(i + 7) % STEPS]);
        let n = dir(a, b).2;
        ([self.c[0] + p[0] + (q[0] - p[0]) * t - n[0] * s, self.c[1] + p[1] + (q[1] - p[1]) * t - n[1] * s], n)
    }
    fn ring(&self, n: usize, s: f64, off: f64) -> Vec<V2> { (0..n).map(|i| self.at((i as f64 + off) / n as f64, s).0).collect() }
}
/// half round outline over the line a to b: the outline, the middle of the line, along, out, length
fn petal(a: V2, b: V2, n: usize, dep: f64) -> (Vec<V2>, V2, V2, V2, f64) {
    let (l, d, o) = dir(a, b);
    let m = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
    let p = (0..=n).map(|i| { let f = PI - PI * i as f64 / n as f64; [0, 1].map(|k| m[k] + d[k] * f.cos() * l / 2.0 + o[k] * f.sin() * dep) }).collect();
    (p, m, d, o, l)
}
fn shrink(p: &[V2], m: V2, k: f64) -> Vec<V2> { p.iter().map(|p| [m[0] + (p[0] - m[0]) * k, m[1] + (p[1] - m[1]) * k]).collect() }

struct Petals<'a> { m: &'a mut Mesh, r: Rand, h: f64, area: f64 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    for s in ["Leaf", "Shell0", "Shell1"] { m.soft.push(s.into()) }
    let (w, d) = (lot.w, lot.d);
    let least = w.min(d);
    let h = lot.floors as f64 * FL;
    let mut s = Petals { m, r: Rand::new(7), h, area: w * d * 2.0 };
    let bz = if least < 44.0 { 2.05 * FL } else { 2.4 * FL };
    s.podium(w, d, bz);
    // (a wide lot carries two towers only where each keeps room for its rosette)
    if !(least > 44.0 || w / d > 1.5 && w / 4.0 - 1.7 >= LEAST) {
        let (a, b) = (w / 2.0 - 0.55, d / 2.0 - 0.55);
        let n = 2 * count(Oval::new([0.0; 2], a, b, 2.6).len() / 2.0 / 4.9);
        s.tower([0.0; 2], a, b, bz, h - 1.1 * FL, true, n as usize, 6);
    } else {
        let (b, oy, ox) = if least > 44.0 { (d * 0.355, d / 2.0 - d * 0.355 - 0.6, w / 4.0 + 0.55) } else { (d / 2.0 - 0.7, 0.0, w / 4.0 + 1.1) };
        let a = w / 2.0 - ox - 0.6;
        let n = 2 * count(Oval::new([0.0; 2], a, b, 2.6).len() / 2.0 / 5.3);
        s.tower([-ox, -oy], a, b, bz, h - 1.1 * FL, false, n as usize, 5);
        s.tower([ox, oy], a, b, bz, h * 0.9 - 1.1 * FL, false, n as usize, 5);
        if least > 44.0 { // the free corner beside each tower is a garden
            let y = (d / 2.0 + b - oy) / 2.0 + 0.2;
            for k in [1.0, -1.0] { s.garden([ox * k, -y * k], a * 0.66, (d / 2.0 - b + oy) * 0.27, bz) }
        }
    }
    Info { area: s.area, ..Info::default() }
}

impl Petals<'_> {
    /// Wall between two rows of points; a below b and running counter-clockwise seen from outside.
    fn strip(&mut self, mat: &str, a: &[V3], b: &[V3]) { for i in 1..a.len() { self.m.quad(mat, a[i - 1], a[i], b[i], b[i - 1]) } }
    fn rows(&mut self, mat: &str, r: &[Vec<V3>]) { for w in r.windows(2) { self.strip(mat, &w[0], &w[1]) } }
    fn flat(&mut self, mat: &str, p: &[V2], z: f64) { let q = row(p, z); self.m.poly(mat, &q) }
    fn under(&mut self, mat: &str, p: &[V2], z: f64) { let mut q = row(p, z); q.reverse(); self.m.poly(mat, &q) }
    /// flat ring between an outer and an inner row of points
    fn annulus(&mut self, mat: &str, a: &[V2], b: &[V2], z: f64) { self.strip(mat, &row(&round(a), z), &row(&round(b), z)) }
    fn band(&mut self, mat: &str, p: &[V2], z0: f64, z1: f64) { let p = round(p); self.strip(mat, &row(&p, z0), &row(&p, z1)) }
    /// a box that stands at p and looks out along o
    #[allow(clippy::too_many_arguments)]
    fn post(&mut self, mat: &str, p: V2, o: V2, z: f64, w: f64, d: f64, h: f64, skip: &str) { self.m.obox(mat, at(p, z), [-o[1], o[0], 0.0], [-o[0], -o[1], 0.0], UP, w, d, h, skip) }
    /// round shrub
    fn blob(&mut self, mat: &str, x: f64, y: f64, z: f64, r: f64, h: f64) {
        if self.m.l == 2 { return }
        let n = self.m.pick(6, 5, 0);
        let a: Vec<Vec<V3>> = self.m.pick(&[(0.55, 0.0), (1.0, 0.42), (0.62, 0.85)][..], &[(0.95, 0.0), (0.7, 0.85)], &[]).iter().enumerate().map(|(j, (k, t))| (0..=n).map(|i| { let f = 2.0 * PI * i as f64 / n as f64 + j as f64 * 0.5; [x + r * k * f.cos(), y + r * k * f.sin(), z + h * t] }).collect()).collect();
        self.rows(mat, &a);
        self.m.poly(mat, &a[a.len() - 1][..n]);
    }
    /// a raised bed of shrubs on the roof of the arcade
    fn garden(&mut self, c: V2, a: f64, b: f64, z: f64) {
        let n = self.m.pick(28, 16, 10);
        let p = Oval::new(c, a, b, 2.4).ring(n, 0.0, 0.0);
        let up = if self.m.l == 2 { 1.1 } else { 0.6 }; // (from afar the bed stands for its shrubs)
        self.band("Concrete", &p, z, z + up);
        self.flat("Plant", &p, z + up);
        for i in 0..11 {
            let (f, s) = (i as f64 * 2.4, (0.1 + i as f64 * 0.062).sqrt());
            let r = 1.0 + 0.5 * (i as f64 * 1.7).sin().abs();
            self.blob(if i % 3 == 0 { "Plant" } else { "Leaf" }, c[0] + (a - 1.4) * s * f.cos(), c[1] + (b - 1.4) * s * f.sin(), z + 0.55, r, r * 1.6);
        }
    }
    /// nose to the edge. p = nose, o = outward
    #[allow(clippy::too_many_arguments)]
    fn car(&mut self, p: V2, o: V2, z: f64, zp: f64, many: bool, out: f64, room: bool) {
        let paint = *self.r.choice(&CARS);
        if !room || z + 1.345 > zp + 0.1 { return } // (none under the end of the ramp, where its roof would come through the terrace)
        if self.m.l == 2 { // what shows of it over the parapet
            let (p, t, z) = ([p[0] + o[0] * out, p[1] + o[1] * out], [-o[1] * 0.92, o[0] * 0.92], z + 0.45);
            let (a, b) = ([p[0] - t[0], p[1] - t[1]], [p[0] + t[0], p[1] + t[1]]);
            let up = if many { 0.95 } else { 1.7 }; // (its long bonnet and roof as well, where the near level has them)
            return self.m.quad(paint, at(a, z), at(b, z), at(b, z + up), at(a, z + up));
        }
        let c = [p[0] - o[0] * 2.1, p[1] - o[1] * 2.1];
        let q = [c[0] - o[0] * 0.35, c[1] - o[1] * 0.35];
        if self.m.l == 1 { self.post(paint, c, o, z + 0.28, 1.8, 4.2, 0.55, "bklr"); if many { return } self.post("CarGlass", q, o, z + 0.83, 1.5, 2.2, 0.45, "bklrt"); return }
        self.post(paint, c, o, z + 0.28, 1.8, 4.2, 0.55, if many { "bklr" } else { "bk" });
        self.post("CarGlass", q, o, z + 0.83, 1.5, 2.2, 0.5, "bkt");
        self.post(paint, q, o, z + 1.335, 1.5, 2.2, 0.01, "bklrf");
    }

    /// z0 = roof the ramp starts from, zr = roof terrace
    #[allow(clippy::too_many_arguments)]
    fn tower(&mut self, mid: V2, a: f64, b: f64, z0: f64, zr: f64, rich: bool, npet: usize, seg: usize) {
        let o = Oval::new(mid, a, b, if (a - b).abs() < 2.0 { 2.35 } else { 2.6 });
        let np = npet as f64;
        let dep = 2.3f64.min(0.44 * o.len() / np);
        let ins = dep + 0.12;
        let joints = |s: f64| o.ring(npet, ins + s, 0.5);
        // heights: spiral of cars to about a third, one tall dark floor, then whole floors of petals
        let lev = 4.max(count((zr * 0.335 - z0) / TURN));
        let zp = z0 + lev as f64 * TURN;
        let ns = count((zr - zp - 1.75 * FL) / FL);
        let zs = zr - ns as f64 * FL;
        let many = npet as i64 * ns * if rich { 1 } else { 2 } > MANY;
        // how deep a petal reaches under its floor
        let under = if !rich { 0.38 } else if many { 0.22 } else { 0.5 };
        // --- spiral: one long ribbon
        let turn = if rich { 36 } else { 32 };
        let ci = (a.min(b) * 0.56).min(7.0);
        let far = self.m.l == 2;
        let slim = a.min(b) < 10.3; // (from afar what stands off a slim tower is much of what one sees of it, and shows its missing back: closer in)
        // (further off the ribbon has fewer corners and one upright face; from afar it and the cars are one drum in their mean colour)
        if far { // (two towers have plainer petals and fewer cars, which come out a little lighter)
            // the parapet, and what is seen behind it as a drum far enough back to stand in its shade
            let k = if o.len() < 100.0 { 12 } else if o.len() < 125.0 { 16 } else { 20 };
            let edge = |s: f64, up: f64| -> Vec<V3> { (0..=lev * k).map(|i| { let f = i as f64 / k as f64; at(o.at(f, s).0, (z0 + TURN * f + up).min(zp - 0.1)) }).collect() };
            self.strip("Concrete", &edge(0.3, -0.32), &edge(0.25, 0.64));
            self.band("Ramp", &o.ring(k as usize, if slim { 0.65 } else { 1.3 }, 0.0), z0, zp);
        } else {
            let line = self.m.pick(vec![(0.55, -0.42), (0.25, -0.12), (0.25, 0.62), (0.7, 0.04), (ci, 0.04)], vec![(0.3, -0.42), (0.25, 0.62), (0.7, 0.04), (ci, 0.04)], vec![]);
            let fine = if self.m.l == 1 { if many { 18 } else { 20 } } else if many { 24 } else { turn };
            let mut r: Vec<Vec<V3>> = vec![vec![]; line.len()];
            for i in 0..=lev * fine {
                let f = i as f64 / fine as f64;
                let z = (z0 + TURN * f + 0.02).min(zp - 0.1);
                for (r, (s, up)) in r.iter_mut().zip(&line) { r.push(at(o.at(f, *s).0, z + up)) }
            }
            let k = r.len() - 3;
            self.rows(SHELL[0], &r[..=k]);
            self.strip("Rim", &r[k], &r[k + 1]);
            self.strip("Deck", &r[k + 1], &r[k + 2]);
            if self.m.near() { // (nobody is low enough to see it further off)
                let low: Vec<V3> = r[k + 2].iter().map(|p| [p[0], p[1], p[2] - 0.46]).collect();
                self.strip("Soffit", &low, &r[0]);
            }
            self.band("Shade", &o.ring(20, ci - 0.05, 0.0), z0, zp);
        }
        // cars, most where players can see them
        let sp = 12.max(count((o.len() - 2.0 * PI * 1.2) / 2.75));
        let j0 = joints(0.0);
        for l in 0..lev {
            for i in 0..sp {
                // (two side by side between a pair of columns, one where a bend brings the columns together)
                let k = (2 * i + 1) as usize * npet / sp as usize;
                let (bay, side) = ((k + 1) / 2, if k % 2 == 0 { 0.92 } else { -0.92 });
                let tight = len(j0[(bay + npet - 1) % npet], j0[bay % npet]) < 3.7;
                let side = if tight { 0.0 } else { side };
                let f = bay as f64 / np + side / o.len();
                let (p, n) = o.at(bay as f64 / np, 1.05);
                let p = [p[0] - n[1] * side, p[1] + n[0] * side];
                let vis = n[0] - n[1];
                if self.r.random() > (if vis > 0.1 { 0.78 } else if vis > -0.7 { 0.4 } else { 0.2 }) * (if rich { 1.0 } else { 0.8 }) { continue }
                self.car(p, n, z0 + TURN * (l as f64 + f) + 0.08, zp, many, if slim { 0.5 } else { 0.0 }, !(tight && k % 2 == 1));
            }
        }
        // --- last ramp slab and its terrace in the gap
        let (nr, ng) = self.m.pick((40, 24), (20, 20), (16, 16));
        let e = o.ring(nr, 0.1, 0.0);
        self.band("Concrete", &e, zp - 0.5, zp + 0.75);
        let gi = o.ring(ng, if a.min(b) > 10.0 { 5.2 } else { 4.4 }, 0.0);
        if far {
            let (i0, i1) = (o.ring(nr, 0.5, 0.0), o.ring(nr, 1.35, 0.0));
            self.annulus("Concrete", &e, &i0, zp + 0.75);
            self.annulus("Plant", &i0, &i1, zp + 0.75);
            self.annulus("Paving", &i1, &gi, zp + 0.75);
        } else {
            let i1 = o.ring(nr, 0.5, 0.0);
            self.annulus("Concrete", &e, &i1, zp + 0.75);
            self.annulus("Plant", &i1, &o.ring(nr, 1.35, 0.0), zp + 0.7);
            self.annulus("Paving", &o.ring(ng, 1.3, 0.0), &gi, zp + 0.12);
            let (x, y) = (row(&round(&e), zp - 0.5), row(&round(&o.ring(nr, 1.6, 0.0)), zp - 0.5));
            self.strip("Soffit", &y, &x);
        }
        self.band("Dark", &gi, zp, zs);
        // --- columns: straight through the cars, then each opens into two arms that carry the petals
        let out: Vec<V2> = (0..npet).map(|i| o.at((i as f64 + 0.5) / np, 0.0).1).collect();
        for i in 0..npet {
            let (p, n) = (j0[i], out[i]);
            let c = [p[0] - n[0] * 0.1, p[1] - n[1] * 0.1];
            if !far { self.post("Column", c, n, z0, 0.62, 0.9, zp - z0, "btk") }
            self.post("Concrete", c, n, zp, 0.8, 1.0, zs - zp, self.m.pick("b", "b", "btk"));
            // an arch from this column to the next, its crown let into the underside of the lowest petal
            let e = (i + 1) % npet;
            let (p2, n2) = (j0[e], out[e]);
            let h = zs - zp;
            if far { // the arms and the little they leave open below the petals are flat faces
                let q = o.at((i as f64 + 1.0) / np, ins - dep * 0.35).0;
                self.m.poly("Concrete", &[at(p, zp + h * 0.45), at(q, zs), at(p, zs)]);
                self.m.poly("Concrete", &[at(p2, zp + h * 0.45), at(p2, zs), at(q, zs)]);
                continue;
            }
            let q = o.at((i as f64 + 1.0) / np, ins - dep * 0.35 + 0.45).0;
            let (foot, top) = (zp + h * 0.34, zs - under - 0.2);
            let k1 = self.m.pick(4, 2, 1);
            let (path, outs): (Vec<V3>, Vec<V3>) = (0..=2 * k1).map(|k| {
                let p = if k <= k1 { p } else { p2 };
                let u = k.min(2 * k1 - k) as f64 / k1 as f64 * PI / 2.0;
                (at(lerp2(p, q, 1.0 - u.cos()), foot + (top - foot) * u.sin()), flat3(lerp2(n, n2, k as f64 / (2 * k1) as f64)))
            }).unzip();
            self.m.sweep("Concrete", &path, &[[-0.32, -0.35], [0.32, -0.35], [0.32, 0.4], [-0.32, 0.4]], &outs, false, None);
        }
        // --- petals. tiers near the top step in, so from above the tower ends as a rosette
        let st = if a.min(b) < 9.0 { 1.1 } else { 1.75f64.min(a.min(b) * 0.145) };
        let (t1, t2) = if ns < 26 { (2, 2) } else { (3, 3) };
        let (k1, k2) = (ns - t1 - t2, ns - t2);
        for (ti, (f0, f1)) in [(0, k1), (k1, k2), (k2, ns)].into_iter().enumerate() {
            let s = ti as f64 * st;
            let (g, jj) = (joints(s + 0.38), joints(s));
            let (bot, top) = (zs + f0 as f64 * FL, zs + f1 as f64 * FL);
            if far { // a petal is a sloping floor behind two faces that come to a point below, deep enough to be as much concrete as the round one
                // (how wide a fin, how deep a petal, how far its point and its two ends lie below its rim: matched to the near level)
                let (post, deep, low, end) = if many { (0.7, 0.95, 1.6, 0.65) } else if rich { (if slim { 0.4 } else { 0.6 }, 1.0, 1.6, 0.5) } else { (if slim { 0.4 } else { 0.6 }, 1.05, 1.7, 0.45) };
                let dep = dep * (1.0 - 0.13 * ti as f64) * deep;
                for i in 0..npet {
                    let (a, b) = (jj[i], jj[(i + 1) % npet]);
                    let p = petal(a, b, 2, dep).0;
                    self.m.glass("Glass", g[i], g[(i + 1) % npet], bot, top, self.h, 0.0, 0.0, None);
                    self.post("Concrete", lerp2(a, g[i], if slim { 0.6 } else { 0.0 }), out[i], bot - 0.2, post, 0.6, top - bot + 1.35, if slim { "bk" } else { "bklr" });
                    if !slim { // (its back shows past the edge of the tower)
                        let (o, h) = (out[i], top - bot + 1.35);
                        self.post("Concrete", [a[0] + o[0] * 0.6, a[1] + o[1] * 0.6], [-o[0], -o[1]], bot - 0.2, post, 0.6, h, "bklrt");
                    }
                    for f in f0..f1 {
                        let y = zs + f as f64 * FL + 0.72;
                        let (p0, p1, p2, low) = (at(p[0], y - end), at(p[1], y), at(p[2], y - end), at(p[1], y - low));
                        self.m.poly("Concrete", &[p0, low, p1]);
                        self.m.poly("Concrete", &[low, p2, p1]);
                        self.m.poly(if many { "Soffit" } else { "Stack" }, &[p0, p1, p2]);
                    }
                    self.strip("Concrete", &row(&p, top - 0.2), &row(&p, top + 0.9)); // the ring round the terrace above
                    let m = at(lerp2(a, b, 0.5), top + 0.1);
                    for k in p.windows(2) { self.m.poly("Paving", &[at(k[0], top + 0.9), at(k[1], top + 0.9), m]) }
                }
                continue;
            }
            for i in 0..npet { self.m.glass("Glass", g[i], g[(i + 1) % npet], bot, top, self.h, 0.0, 0.0, None) }
            // valley fins run the whole tier and end above the next terrace
            for i in 0..npet { let (p, n) = (jj[i], out[i]); self.post("Concrete", [p[0] - n[0] * 0.35, p[1] - n[1] * 0.35], n, bot - 0.2, 0.36, 1.2, top - bot + 1.35, "b") }
        }
        // a petal's corners, and whether it is bevelled below
        let (rich, seg) = if self.m.near() { (rich && !many, if many { 4 } else { seg }) } else { (rich && !many, 3) };
        // the rings of joints of the three tiers, at the petals' feet and behind them
        let j: [Vec<V2>; 3] = std::array::from_fn(|t| joints(t as f64 * st));
        let ju: [Vec<V2>; 3] = std::array::from_fn(|t| joints(t as f64 * st + 0.42));
        for k in 0..=ns {
            let ti = if k < k1 { 0 } else if k < k2 { 1 } else { 2 };
            let z = zs + k as f64 * FL;
            let f = match k { 0 => 0.42, 1 => 0.72, 2 => 0.92, _ => 1.0 };
            let lush = if [0, 1, k1 - 1, k2 - 1, ns - 1].contains(&k) { 0.34 } else { 0.05 };
            // (where a tier stands on the terrace of the one below, its floor lies a little higher than the paving)
            let floor = if k == k1 || k == k2 { 0.12 } else { 0.04 };
            let ring = |s: &mut Self, t: usize, roof: bool| s.ring(&j[t], &ju[t], z, dep * (1.0 - 0.13 * t as f64) * f, seg, rich, under, roof, lush, if roof { 0.04 } else { floor });
            ring(self, ti, false);
            if k == k1 || k == k2 { // the lower tier's own last ring becomes a planted terrace
                ring(self, ti - 1, true);
                self.annulus("Paving", &joints((ti - 1) as f64 * st + 0.3), &joints(ti as f64 * st + 0.6), z + 0.05);
            }
        }
        self.crown(&o, mid, a, b, ins, st, zr, npet);
        self.area += shoe(&o.ring(40, 0.25, 0.0)) * (zp - z0) / FL;
    }

    /// one floor's petals
    #[allow(clippy::too_many_arguments)]
    fn ring(&mut self, j: &[V2], ju: &[V2], z: f64, dep: f64, seg: usize, rich: bool, under: f64, roof: bool, lush: f64, up: f64) {
        let n = j.len();
        for i in 0..n {
            let (q0, q1) = (j[i], j[(i + 1) % n]);
            let w = 0.04 / len(q0, q1);
            let (a, b) = (lerp2(q0, q1, w), lerp2(q1, q0, w));
            let back = [ju[(i + 1) % n], ju[i]];
            let hh = if roof { 1.0 } else { 0.72 };
            let green = !roof && self.r.random() < lush;
            let floor = if roof { "Paving" } else { "Deck" };
            self.area += len(a, b) * dep * 0.785;
            if self.m.l == 2 { continue }
            let (p, m, ..) = petal(a, b, seg, dep);
            let (lo, inn) = (shrink(&p, m, 0.86), shrink(&p, m, 0.84));
            if rich { self.rows(SHELL[0], &[row(&lo, z - 0.5), row(&p, z - 0.12), row(&p, z + hh)]) } else { self.rows(SHELL[0], &[row(&p, z - under), row(&p, z + hh)]) }
            self.strip(if green { "Plant" } else { "Rim" }, &row(&p, z + hh), &row(&inn, z + if green { 0.62 } else { up }));
            self.flat(floor, &[&inn[..], &back].concat(), z + up);
            if self.m.near() { self.under("Soffit", &[if rich { &lo[..] } else { &p[..] }, &back].concat(), z - under) }
        }
        self.area += shoe(j);
    }

    /// The roof terrace, and on it a glazed drum in fins, one more ring of petals and an open crown of shells.
    #[allow(clippy::too_many_arguments)]
    fn crown(&mut self, o: &Oval, mid: V2, a: f64, b: f64, ins: f64, st: f64, zr: f64, npet: usize) {
        let z = zr + 0.06;
        let s2 = 2.0 * st + 0.3;
        let far = self.m.l == 2;
        self.flat("Paving", &o.ring(self.m.pick(npet * 2, npet * 2, npet), ins + s2, 0.0), z);
        let (hx, hy) = (a - ins - s2, b - ins - s2);
        let kx = (hx * 0.6).min(5.2);
        let ky = if b > a * 1.15 { (hy * 0.66).min(kx * 1.5) } else { kx.min(hy * 0.66) }; // (never past the edge of a wide, shallow tower)
        let c = Oval::new(mid, kx, ky, 2.2);
        let nc = 8.max(2 * count(c.len() / 2.0 / 2.9)) as usize;
        let hc = (2.7 * FL).min(0.075 * self.h + 1.5);
        // planting ring in four parts
        let g1 = Oval::new(mid, (hx + kx) / 2.0 + 0.5, (hy + ky) / 2.0 + 0.5, 2.4);
        let w = 1.5f64.min((hx - kx) * 0.38);
        for q in 0..4 {
            let f = |i: f64| (q as f64 + 0.13 + 0.74 * i / 8.0) / 4.0;
            let k = self.m.pick(8, 4, 2);
            let r: Vec<V2> = (0..=k).map(|i| g1.at(f(i as f64 * 8.0 / k as f64), 0.0).0).collect();
            let r2: Vec<V2> = (0..=k).rev().map(|i| g1.at(f(i as f64 * 8.0 / k as f64), w).0).collect();
            let up = if far { 1.1 } else { 0.6 }; // (from afar the bed stands for its shrubs)
            self.band("Concrete", &[&r[..], &r2].concat(), z, z + up);
            let mut b = row(&r2, z + up);
            b.reverse();
            self.strip("Plant", &row(&r, z + up), &b);
            for i in [1.0, 3.2, 5.0, 7.0] {
                let p = g1.at(f(i), w / 2.0).0;
                let k = self.r.uniform(0.85, 1.2);
                self.blob(if i > 4.0 { "Leaf" } else { "Plant" }, p[0], p[1], z + 0.55, w * 0.62 * k, 1.5);
            }
        }
        let (z1, zt, n) = (zr + hc * 0.46, zr + hc, nc as f64);
        let g = c.ring(nc, 0.15, 0.5);
        for i in 0..nc {
            let (p, o) = c.at((i as f64 + 0.5) / n, 0.0);
            self.post("Concrete", p, o, z, 0.42, 0.8, z1 - z, if far { "btk" } else { "bk" });
            self.m.glass("Glass", g[i], g[(i + 1) % nc], z, z1, self.h, 0.0, 0.0, None);
        }
        let jc = c.ring(nc, 0.0, 0.5);
        for i in 0..nc {
            let (p, q) = (jc[i], jc[(i + 1) % nc]);
            let (p, m, ..) = petal(p, q, self.m.pick(6, 3, 3), len(p, q) * 0.42);
            if far {
                self.strip("Concrete", &row(&p, z1 - 0.4), &row(&p, z1 + 0.8));
                self.flat("Paving", &p, z1 + 0.8);
                continue;
            }
            let n6 = shrink(&p, m, 0.8);
            if self.m.near() { self.rows(SHELL[i % 2], &[row(&n6, z1 - 0.55), row(&p, z1 - 0.1), row(&p, z1 + 0.8)]) } else { self.rows(SHELL[i % 2], &[row(&n6, z1 - 0.55), row(&p, z1 + 0.8)]) }
            self.strip("Rim", &row(&p, z1 + 0.8), &row(&n6, z1 + 0.05));
            self.under("Soffit", &n6, z1 - 0.55);
            self.flat("Paving", &n6, z1 + 0.05);
        }
        self.flat("Paving", &jc, z1 + 0.05);
        let c1 = Oval::new(mid, kx - 0.75, ky - 0.75, 2.2);
        // (the inside of a shell shows above the floor in the flower: from row `low` of its rows)
        let (us, vs, low) = self.m.pick((5, 5, 2), (3, 3, 1), (3, 2, 0));
        let (op, zb) = (0.95f64.min(kx.min(ky) * 0.2), z1 + 0.05);
        for i in 0..nc {
            let (mut rr, mut ri): (Vec<Vec<V3>>, Vec<Vec<V3>>) = (vec![], vec![]);
            for v in 0..vs {
                let u = v as f64 / (vs - 1) as f64;
                let s = -op * u * u;
                let (p, q) = (c1.at((i as f64 + 0.5) / n, s).0, c1.at((i as f64 + 1.5) / n, s).0);
                let (p, _, _, o, _) = petal(p, q, us, len(p, q) * (0.2 + 0.22 * u));
                let r: Vec<V3> = p.iter().enumerate().map(|(e, x)| at(*x, zb + (zt - zb) * u + 0.5 * (PI * e as f64 / us as f64).sin() * u * u)).collect();
                ri.push(r.iter().rev().map(|x| [x[0] - o[0] * 0.3, x[1] - o[1] * 0.3, x[2]]).collect());
                rr.push(r);
            }
            self.rows(SHELL[i % 2], &rr);
            let lip: Vec<V3> = ri[vs - 1].iter().rev().copied().collect();
            self.strip("Rim", &rr[vs - 1], &lip);
            self.rows("Rim", if far { &ri[..] } else { &ri[low..] });
        }
        let zi = zb + (zt - zb) * 0.55;
        let fl: Vec<V2> = (0..nc * 2).map(|i| c1.at(i as f64 / (2.0 * n), if i % 2 == 0 { -0.35 } else { 0.12 - op * 0.3 }).0).collect(); // (where two shells meet it ends behind them)
        self.flat("Paving", &fl, zi);
        for (e0, h0, mt) in [(0.62, 0.75, "Column"), (0.36, 1.35, "Concrete")] { // round plant house in two low steps
            let i = Oval::new(mid, (kx - 0.75) * e0, (ky - 0.75) * e0, 2.1).ring(self.m.pick(16, 10, 6), 0.0, 0.0);
            self.band(mt, &i, zi, zi + h0);
            self.flat("Rim", &i, zi + h0);
        }
    }

    /// The arcade round the foot of the lot, its doors in the middle of each side.
    fn podium(&mut self, w: f64, d: f64, bz: f64) {
        let (x, y) = (w / 2.0, d / 2.0);
        let r = if w.min(d) < 28.0 { 3.4 } else { 4.6 };
        let narrow = w.min(d) < 21.7;
        // corner arcs SE, NE, NW, SW
        let cor: Vec<Vec<V2>> = [(1.0, -1.0, -PI / 2.0), (1.0, 1.0, 0.0), (-1.0, 1.0, PI / 2.0), (-1.0, -1.0, PI)].iter().map(|(sx, sy, a0)| (0..3).map(|i| { let f = a0 + PI / 2.0 * i as f64 / 2.0; [sx * (x - r) + r * f.cos(), sy * (y - r) + r * f.sin()] }).collect()).collect();
        let mut bays: Vec<(V2, V2, Option<usize>)> = vec![];
        for s in 0..4 {
            let (a, b) = (cor[(s + 3) % 4][2], cor[s][0]);
            let l = len(a, b);
            let mut nb = 3.max(count(l / 4.1));
            nb += 1 - nb.rem_euclid(2);
            let wide = if l < 44.0 { vec![nb / 2] } else { vec![nb / 4, nb - 1 - nb / 4] };
            let ww = 1.45;
            let p = l / (nb as f64 + (ww - 1.0) * wide.len() as f64);
            let mut x = 0.0;
            for i in 0..nb {
                let big = wide.contains(&i);
                let w = p * if big { ww } else { 1.0 };
                bays.push((lerp2(a, b, x / l), lerp2(a, b, (x + w) / l), big.then_some(s)));
                x += w;
            }
            for i in 0..2 { bays.push((cor[s][i], cor[s][i + 1], None)) }
        }
        let zt = bz + PH;
        for (a, b, door) in &bays {
            let (l, d, o) = dir(*a, *b);
            let dp = 1.0;
            let p = |u: f64, z: f64, s: f64| -> V3 { [a[0] + d[0] * u - o[0] * s, a[1] + d[1] * u - o[1] * s, z] };
            let pw = 0.42;
            let rx = l / 2.0 - pw;
            let ry = rx.min(2.4);
            let zs = if door.is_some() { bz - 0.45 } else { bz - 1.0 } - ry;
            let q = self.m.pick(8, 4, 2);
            let arc: Vec<V2> = (0..=q).map(|i| { let f = PI * i as f64 / q as f64; [l / 2.0 - rx * f.cos(), zs + ry * f.sin()] }).collect();
            let c = "Concrete";
            if self.m.l == 2 { // two piers, what is over the arch, and the glass all the way behind them
                let zs = zs + ry * 0.55;
                self.m.quad(c, p(0.0, 0.0, 0.0), p(pw * 1.4, 0.0, 0.0), p(pw * 1.4, zs, 0.0), p(0.0, zs, 0.0));
                self.m.quad(c, p(l - pw * 1.4, 0.0, 0.0), p(l, 0.0, 0.0), p(l, zs, 0.0), p(l - pw * 1.4, zs, 0.0));
                self.m.quad(c, p(0.0, zs, 0.0), p(l, zs, 0.0), p(l, zt, 0.0), p(0.0, zt, 0.0));
                self.m.glass("Lobby", *a, *b, 0.0, zs + 0.5, self.h, if narrow { 0.4 } else { dp }, 0.0, None);
                continue;
            }
            self.m.quad(c, p(0.0, 0.0, 0.0), p(pw, 0.0, 0.0), p(pw, zs, 0.0), p(0.0, zs, 0.0));
            self.m.quad(c, p(l - pw, 0.0, 0.0), p(l, 0.0, 0.0), p(l, zs, 0.0), p(l - pw, zs, 0.0));
            self.m.quad(c, p(0.0, zs, 0.0), p(pw, zs, 0.0), p(pw, zt, 0.0), p(0.0, zt, 0.0));
            self.m.quad(c, p(l - pw, zs, 0.0), p(l, zs, 0.0), p(l, zt, 0.0), p(l - pw, zt, 0.0));
            for k in arc.windows(2) { self.m.quad(c, p(k[0][0], k[0][1], 0.0), p(k[1][0], k[1][1], 0.0), p(k[1][0], zt, 0.0), p(k[0][0], zt, 0.0)) }
            let full: Vec<V2> = [&[[pw, 0.0]], &arc[..], &[[l - pw, 0.0]]].concat();
            let line = |r: &[V2], s: f64| -> Vec<V3> { r.iter().map(|q| p(q[0], q[1], s)).collect() };
            self.strip("Rim", &line(&full, dp), &line(&full, 0.0));
            let mut g = vec![p(pw, 0.0, dp), p(l - pw, 0.0, dp)];
            g.extend(arc.iter().rev().map(|q| p(q[0], q[1], dp)));
            let uv: Vec<V2> = g.iter().map(|q| [(q[0] - a[0]).hypot(q[1] - a[1]), q[2]]).collect();
            self.m.poly_uv("Lobby", &g, &uv, [l, self.h]);
            let Some(side) = *door else { continue };
            let (ax, ay) = (flat3(d), [-o[0], -o[1], 0.0]);
            if side < 2 { // the way in: a deep shell hood, bronze doors
                for u in [l / 2.0 - 1.6, l / 2.0, l / 2.0 + 1.6] { self.m.obox("Bronze", p(u, 0.0, dp - 0.1), ax, ay, UP, 0.14, 0.2, zs + ry * 0.72, "kb") }
                self.m.obox("Bronze", p(l / 2.0, 2.7, dp - 0.12), ax, ay, UP, 2.0 * rx - 0.1, 0.24, 0.3, "k");
                let th = 0.55;
                let nh = self.m.pick(12, 6, 4);
                let hood = |rx: f64, ry: f64| -> Vec<V2> {
                    let mut r: Vec<V2> = (0..=nh).map(|i| { let f = PI * i as f64 / nh as f64; [l / 2.0 - rx * f.cos(), zs + ry * f.sin()] }).collect();
                    r.insert(0, [r[0][0], 0.0]);
                    r.push([r[r.len() - 1][0], 0.0]);
                    r
                };
                let (o1, i1) = (hood(rx + th, ry + th + 0.35), hood(rx + 0.02, ry - 0.02));
                let fr = -0.55;
                let (of, inf) = (line(&o1, fr), line(&i1, fr));
                for q in 0..o1.len() - 1 { self.m.quad("Rim", of[q], inf[q], inf[q + 1], of[q + 1]) }
                let back = |mut v: Vec<V3>| { v.reverse(); v };
                self.strip("Rim", &back(line(&o1, 0.6)), &back(of));
                self.strip("Rim", &line(&i1, 0.02), &inf);
            } else {
                self.m.obox("Dark", p(l / 2.0, 0.0, dp - 0.05), ax, ay, UP, 2.0 * rx - 0.1, 0.08, 3.2, "kb");
            }
        }
        let ring: Vec<V2> = bays.iter().map(|b| b.0).collect();
        let n = ring.len();
        let inn: Vec<V2> = (0..n).map(|i| { let o = dir(ring[(i + n - 1) % n], ring[(i + 1) % n]).2; [ring[i][0] - o[0] * 0.45, ring[i][1] - o[1] * 0.45] }).collect();
        if self.m.l == 2 { return self.flat("Paving", &ring, zt) }
        self.annulus("Rim", &ring, &inn, zt);
        let mut back = round(&inn);
        back.reverse();
        self.strip("Shade", &row(&back, bz), &row(&back, zt));
        self.flat("Paving", &inn, bz);
    }
}

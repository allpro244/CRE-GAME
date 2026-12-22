//! FEATHERED TERRACOTTA, after 111 West 57th Street, New York (SHoP, 2021). A thin blade: its long sides are rows of
//! terracotta pilasters whose width and depth swell and thin in a slow wave, with glass, a bronze fin and quiet bronze
//! floor panels between them. Bay by bay the south end steps back, quickly low down and slowly high up, so that the
//! outline is a feather; every step is a glass riser under a terracotta coping. One shape, one street level.
//!
//! Other than the study it is drawn from: the long sides' floor panels run on behind the pilasters as one strip a floor (a
//! fifth of the triangles, the same picture); pilasters have a back where they stand free; the panes end where they meet, at street level in a bronze post;
//! the roofs reach under the next riser; copings are closed below and nothing stands where two bays share a roof; the
//! glass rails show from both sides; the canopy hangs 1.7 m over the pavement, not 2.3.
use crate::mesh::*;
use crate::{Info, Lot};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// the tall hall at street level
const BASE: f64 = 4.0 * FL;
/// how far the glass lies behind the building line: long sides, ends, street level
const IN_SIDE: f64 = 0.08;
const IN_END: f64 = 0.10;
const IN_BASE: f64 = 0.35;
/// roofs lie this much above the floor they belong to
const UP: f64 = 0.02;
/// width of the bronze strip that stands for fin and floor panels from afar
const FAR_FIN: f64 = 0.30;
/// width of a mullion from afar on the south and the north end: as much bronze as it shows with its side and its share of
/// the floor bands (the north has none)
const FAR_BAR: [f64; 2] = [0.50, 0.24];
const X: V3 = [1.0, 0.0, 0.0];
const Y: V3 = [0.0, 1.0, 0.0];
const Z: V3 = [0.0, 0.0, 1.0];

struct T<'a> {
    m: &'a mut Mesh, w: f64, d: f64, h: f64,
    /// bays along the long side and their width; bays that rise to the very top come after the `ns` steps
    nb: usize, p: f64, ns: usize,
    /// bays across the front and their width
    nm: usize, q: f64,
    /// the height of the roof over each bay, from the south
    roof: Vec<f64>,
}

/// The long slow wave that runs across the terracotta.
fn wave(i: usize, z: f64) -> f64 { 0.5 + 0.5 * (2.0 * PI * (z / (8.5 * FL) + i as f64 * 0.085)).sin() }
fn floors(z: f64) -> i64 { round_even(z / FL) as i64 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d, n) = (lot.w, lot.d, lot.floors as f64);
    let h = n * FL;
    let nb = round_even(d / 1.55).max(8.0) as usize;
    let ns = nb - round_even(nb as f64 * 0.24).max(4.0) as usize;
    // quick low steps, long high ones, like a feather
    let step = |k: usize| round_even((0.36 * h + (h - 0.36 * h) * (k as f64 / ns as f64).powf(0.80)) / FL) * FL;
    let roof: Vec<f64> = (0..nb).map(|k| if k + 1 < ns { step(k + 1) } else { h }).collect();
    let nm = round_even(w / 1.6).max(4.0) as usize;
    let p = d / nb as f64;
    let area = roof.iter().sum::<f64>() / FL * p * w;
    let mut t = T { m, w, d, h, nb, p, ns, nm, q: w / nm as f64, roof };
    for i in 0..=nb { for side in [1.0, -1.0] { t.pilaster(side, i) } }
    t.sides();
    t.south();
    t.north();
    t.crown();
    t.base();
    Info { area, ..Info::default() }
}

impl T<'_> {
    fn y(&self, k: usize) -> f64 { -self.d / 2.0 + k as f64 * self.p }
    fn x(&self, j: usize) -> f64 { -self.w / 2.0 + j as f64 * self.q }

    /// Where the glass of the long sides is parted by bay line k: where an end stands, just at its glass, so that the panes
    /// meet and none runs on past the other.
    fn pane(&self, k: usize) -> f64 {
        if k == self.nb { self.d / 2.0 - IN_END } else { self.y(k) + if k == 0 || self.roof[k] > self.roof[k - 1] { IN_END } else { 0.0 } }
    }

    /// One terracotta pilaster on a long side: a rounded shaft up to just past the higher neighbour's roof.
    fn pilaster(&mut self, side: f64, i: usize) {
        let nb = self.nb;
        let hi = if i == 0 { self.roof[0] } else if i == nb { self.roof[nb - 1] } else { self.roof[i - 1].max(self.roof[i]) };
        // the lower neighbour's roof: from there up the back shows
        let lo = if i == 0 || i == nb { 0.0 } else { self.roof[i - 1].min(self.roof[i]) };
        let z1 = hi + if i < nb { 2.6 } else { 3.2 } + 0.9 * ((i * 7) % 3) as f64;
        let (x, y) = (side * self.w / 2.0, self.y(i));
        let n = ((z1 / (FL * 1.55)) as usize).max(2);
        let last = z1 - z1 / n as f64; // the tip thins from here
        let zs: Vec<f64> = match self.m.l {
            0 => (0..=n).map(|k| z1 * k as f64 / n as f64).collect(),
            // only where the wave is widest and thinnest / a plain bar
            1 => {
                let first = 0.25 - i as f64 * 0.085;
                let turns = (0..).map(|k| (first + 0.5 * (k as f64 - 2.0 * first.abs().ceil())) * 8.5 * FL);
                let mut v = vec![0.0];
                v.extend(turns.skip_while(|z| *z < 4.0).take_while(|z| *z < last - 4.0));
                v.extend([last, z1]);
                v
            }
            _ => vec![0.0, z1],
        };
        let (tip, far) = (z1 - 1.6, self.m.l == 2);
        // half its width, how far it stands out
        let size = |z: f64| {
            let v = if far { 0.5 } else { wave(i, z) };
            let k = if z > tip && !far { 0.62 } else { 1.0 }; // slim tip
            ((0.19 + 0.09 * v) * k, (0.30 + 0.22 * v) * k)
        };
        // away from the near level the same area with three faces
        let sect: &[V2] = if self.m.near() { &[[-1.0, 0.0], [-0.86, 0.55], [-0.34, 1.0], [0.34, 1.0], [0.86, 0.55], [1.0, 0.0]] } else { &[[-1.0, 0.0], [-0.45, 1.0], [0.45, 1.0], [1.0, 0.0]] };
        let ring = |z: f64| -> Vec<V3> { let (a, d) = size(z); sect.iter().map(|c| [x + side * d * c[1], y + a * c[0], z]).collect() };
        let quad = |m: &mut Mesh, f: [V3; 4]| if side > 0.0 { m.quad("Terra", f[0], f[1], f[2], f[3]) } else { m.quad("Terra", f[1], f[0], f[3], f[2]) };
        let mut was = ring(zs[0]);
        for z in zs.windows(2) {
            let r = ring(z[1]);
            for q in 0..sect.len() - 1 { quad(self.m, [was[q], was[q + 1], r[q + 1], r[q]]) }
            if z[1] > lo {
                let (t, e) = (((lo - z[0]) / (z[1] - z[0])).max(0.0), sect.len() - 1);
                quad(self.m, [lerp(was[e], r[e], t), lerp(was[0], r[0], t), r[0], r[e]]);
            }
            was = r;
        }
        if side < 0.0 { was.reverse() }
        self.m.poly("Terra", &was);
    }

    /// The long sides between the pilasters, and the roofs of the steps.
    fn sides(&mut self) {
        let (w, d, h) = (self.w, self.d, self.h);
        for k in 0..self.nb {
            let (zt, ya, yb) = (self.roof[k], self.y(k), self.y(k + 1));
            let y = (ya + yb) / 2.0;
            for side in [1.0, -1.0] {
                let x = side * w / 2.0;
                let (ga, gb) = (self.pane(k), self.pane(k + 1));
                let (a, b, u) = if side > 0.0 { ([x, ga], [x, gb], ga + d / 2.0) } else { ([x, gb], [x, ga], d / 2.0 - gb) };
                self.m.glass("Glass", a, b, BASE, zt, h, IN_SIDE, u, Some(d));
                let (ax, ay) = ([0.0, side, 0.0], [-side, 0.0, 0.0]);
                if self.m.mid() { self.m.obox("Bronze", [x + side * 0.04, y, BASE], ax, ay, Z, 0.13, 0.34, zt - BASE, "bk") }
                else { self.m.obox("Bronze", [x - side * 0.4, y, BASE], ax, ay, Z, FAR_FIN, 1.0, zt - BASE, "bklrt") } // as much bronze as fin and panels show together
            }
            // (under the next riser's glass, which stands a little back, and a finger above the bronze that ends here)
            if k < self.ns { let (z, yb) = (zt + UP, yb + if self.roof[(k + 1).min(self.nb - 1)] > zt { IN_END + 0.02 } else { 0.0 }); self.m.quad("Roof", [-w / 2.0, ya, z], [w / 2.0, ya, z], [w / 2.0, yb, z], [-w / 2.0, yb, z]) }
        }
        // quiet bronze floor panels, set back: one a floor and side, that runs on behind the pilasters
        if !self.m.mid() { return }
        let skip = self.m.pick("k", "kblr", "");
        let mut k = 0;
        for f in 5..=floors(h) {
            while floors(self.roof[k]) < f { k += 1 }
            let (ya, yb) = (self.y(k) + 0.21, d / 2.0 - 0.21);
            for side in [1.0, -1.0] { self.m.obox("Bronze", [side * (w / 2.0 - 0.03), (ya + yb) / 2.0, f as f64 * FL - 0.62], [0.0, side, 0.0], [-side, 0.0, 0.0], Z, yb - ya, 0.08, 0.62, skip) }
        }
    }

    /// The south front: glass risers that step back, bronze mullions and floor bands, a coping and a glass rail on each.
    fn south(&mut self) {
        let (w, h) = (self.w, self.h);
        let hw = w / 2.0;
        for k in 0..self.ns {
            let (za, zb, y) = (if k == 0 { BASE } else { self.roof[k - 1] }, self.roof[k], self.y(k));
            // (a deep, low tower has more bays than floors to step: two of them share a roof, and nothing stands on it)
            if zb < za + 0.1 { continue }
            self.m.glass("Glass", [-hw + IN_SIDE, y], [hw - IN_SIDE, y], za, zb, h, IN_END, 0.0, None);
            self.bars(y, za, zb - za, true);
            for f in floors(za) + 1..=floors(zb) { self.m.obox("Bronze", [0.0, y, f as f64 * FL - 0.45], X, Y, Z, w - 0.5, 0.24, 0.45, self.m.pick("k", "klr", "")) }
            self.m.obox("Terra", [0.0, y - 0.03, zb - 0.5], X, Y, Z, w - 0.3, 0.56, 0.85, "");
            if k > 0 && k % 2 == 0 && self.m.mid() { let (r, y) = (hw - 0.4, y + 0.12); for r in [r, -r] { self.m.quad("Rail", [-r, y, zb], [r, y, zb], [r, y, zb + 1.05], [-r, y, zb + 1.05]) } }
        }
    }

    fn north(&mut self) {
        let (hw, y, h) = (self.w / 2.0, self.d / 2.0, self.h);
        self.m.glass("Glass", [hw - IN_SIDE, y], [-hw + IN_SIDE, y], BASE, h, h, IN_END, 0.0, None);
        self.bars(y, BASE, h - BASE + 3.0, false);
    }

    /// Bronze mullions on the south (`front`) or north end; from afar flat and wider.
    fn bars(&mut self, y: f64, z: f64, high: f64, front: bool) {
        if self.m.mid() {
            for j in 1..self.nm { let x = self.x(j); self.m.obox("Bronze", [x, y + if front { -0.02 } else { 0.02 }, z], X, Y, Z, 0.16, 0.46, high, if front { "bk" } else { "b" }) }
        } else {
            // (on a very tall tower, whose foot is far away, so fine a comb shimmers: every second one, twice as wide)
            let by = if self.h > 300.0 { 2 } else { 1 };
            for j in (1..self.nm).step_by(by) { let x = self.x(j); self.m.obox("Bronze", [x, y, z], X, Y, Z, FAR_BAR[!front as usize] * by as f64, 0.56, high, if front { "bklrt" } else { "b" }) }
        }
    }

    /// The last blade is an open bronze and terracotta screen above the top roof.
    fn crown(&mut self) {
        let (hw, y0, y1, z) = (self.w / 2.0, self.y(self.ns), self.d / 2.0, self.h);
        self.m.quad("Roof", [-hw, y0, z + UP], [hw, y0, z + UP], [hw, y1, z + UP], [-hw, y1, z + UP]);
        // (2.55, not 2.6: a finger under the tip of the pilaster beside it)
        let (by, wide, deep) = self.m.pick((1, 0.16, 0.4), (1, 0.16, 0.4), (2, 0.32, 0.56));
        for j in (0..=self.nm).step_by(by) { let x = self.x(j); self.m.obox("Bronze", [x, y0 + 0.05, z], X, Y, Z, wide, deep, 2.55 + 1.2 * (PI * j as f64 / self.nm as f64).sin(), "b") }
        self.m.bx("Dark", -hw + 1.6, y0 + 1.6, z, hw - 1.6, y1 - 1.4, z + 2.4, "b");
    }

    /// The hall at street level: tall bronze and glass, the pilasters carried straight to the ground.
    fn base(&mut self) {
        let (hw, hd, h) = (self.w / 2.0, self.d / 2.0, self.h);
        for e in edges(&rect(-hw, -hd, hw, hd)) {
            let b = [e.a[0] + e.d[0] * e.l, e.a[1] + e.d[1] * e.l];
            let c = [(e.a[0] + b[0]) / 2.0, (e.a[1] + b[1]) / 2.0];
            let (ax, ay) = ([e.d[0], e.d[1], 0.0], [-e.o[0], -e.o[1], 0.0]);
            let s = [e.d[0] * IN_BASE, e.d[1] * IN_BASE];
            self.m.glass("Lobby", [e.a[0] + s[0], e.a[1] + s[1]], [b[0] - s[0], b[1] - s[1]], 0.0, BASE, h, IN_BASE, 0.0, None);
            self.m.obox("Terra", at(c, BASE - 0.9), ax, ay, Z, e.l + 0.5, 0.9, 1.1, "");
            self.m.obox("Bronze", at(c, BASE * 0.52), ax, ay, Z, e.l, 0.3, 0.35, "");
            let deep = self.m.pick(0.5, 0.5, 0.56);
            if e.d[0].abs() > 0.5 { for j in 0..=self.nm { self.m.obox("Bronze", [e.a[0] + e.d[0] * e.l * j as f64 / self.nm as f64, e.a[1], 0.0], ax, ay, Z, 0.3, deep, BASE - 0.9, "bt") } }
        }
        // a post in each corner, where the panes of two sides meet
        for (sx, sy) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] { self.m.obox("Bronze", [sx * (hw - 0.29), sy * (hd - 0.29), 0.0], X, Y, Z, 0.56, 0.56, BASE - 0.5, "bt") }
        // (the canopy reaches 1.7 m over the pavement, no further)
        self.m.obox("Bronze", [0.0, -hd - 0.8, 3.6], X, Y, Z, self.w * 0.62, 1.8, 0.28, "");
    }
}

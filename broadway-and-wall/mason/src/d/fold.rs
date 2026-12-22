//! FOLDED ROOF SHOPS, after Norms on La Cienega, Los Angeles (Armet and Davis, 1957). Two thin folded roofs slide past
//! each other along one heavy stone wall; a slim pylon stands in the court the slide leaves open. `A` is the low side
//! (west, set back behind the court), `B` the street side (east, its roof far over the pavement).
//! Shapes: 1 folded plate, 2 butterfly of pleated wings, 3 umbrellas. Street: 1 shops, 2 diner, 3 market porch.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Board, Info, Lot};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// paving, lintel bottom and top, roof thickness, width of the stone wall, plinth top, door head
const P0: f64 = 0.12;
const ZL: f64 = 3.12;
const ZT: f64 = 3.5;
const T: f64 = 0.24;
const TW: f64 = 0.70;
const PL: f64 = P0 + 0.5;
const HD: f64 = P0 + 2.4;
const GAP: f64 = 0.26;
const DM: f64 = 0.86;
const DC: f64 = 1.36;
const STEP: f64 = 0.9;
const NONE: usize = usize::MAX;

/// One glass box and the roof over it: roof from ry0 to ry1, ground floor from gy0 to gy1, upper floors from gu.
#[derive(Clone, Copy, Default)]
struct G { b: bool, ry0: f64, ry1: f64, gy0: f64, gy1: f64, gu: f64, x0: f64, x1: f64 }
/// Every line the building sits on.
#[derive(Clone, Copy, Default)]
struct K {
    w: f64, d: f64, nf: usize, sh: u8, gr: u8, x0: f64, x1: f64, y0: f64, y1: f64, h1: f64,
    n: usize, p: f64, na: usize, xs: f64, sx: f64, a: G, b: G, zw: f64, rtop: f64, cw: f64,
    // 1 folds
    za: f64, zb: f64, rise: f64, rake: f64, fore: f64,
    // 2 wings
    da: f64, db: f64, st: f64, yv: f64, yg: f64, ha: f64, ra: f64, rb: f64, gx: f64, xg: f64, hb: f64, ze: f64, re: f64, xe: f64, mp: usize, pp: f64,
    // 3 umbrellas
    nx: usize, ny: usize, na3: usize, well: (usize, usize), c: f64, cy: f64, r0: f64, r1: f64,
}
fn py(x: f64) -> f64 { round_even(x) }
/// 0 on a bay line, 1 half way
fn tri(t: f64) -> f64 { 1.0 - (t.rem_euclid(1.0) - 0.5).abs() * 2.0 }
impl K {
    fn new(lot: Lot) -> K {
        let (w, d, nf, sh, gr) = (lot.w, lot.d, lot.floors.max(1) as usize, lot.shape, lot.ground);
        let mut k = K { w, d, nf, sh, gr, x0: -w / 2.0, x1: w / 2.0, y0: -d / 2.0, y1: d / 2.0, h1: nf as f64 * FL, rake: 0.95, rise: 1.22, ..K::default() };
        k.n = py(w / 3.9).max(3.0) as usize;
        k.p = w / k.n as f64;
        k.na = if sh != 2 { py(k.n as f64 / 3.0).max(1.0) as usize } else { ((k.n as f64 * 0.5) as usize).max(1) };
        k.xs = k.x0 + k.na as f64 * k.p;
        k.cw = k.p;
        // the shops reach the pavement; a diner keeps a terrace before its roof and a market a row of tents, if the lot is deep enough
        k.fore = if gr != 1 && d >= 20.0 { 3.7 } else { 0.75 };
        if sh == 3 {
            k.nx = py(w / 5.7).max(2.0) as usize;
            k.c = w / k.nx as f64;
            k.na3 = py(k.nx as f64 / 3.0).max(1.0) as usize;
            k.xs = k.x0 + k.na3 as f64 * k.c;
            k.ny = py((d - 0.25 - k.fore) / k.c).max(3.0) as usize;
            k.r0 = k.y0 + k.fore;
            k.r1 = k.y1 - 0.25;
            k.cy = (k.r1 - k.r0) / k.ny as f64;
            k.cw = k.c;
            // one umbrella makes room for the plant; a narrow roof has none to spare: there it stands low in a dish at the back
            k.well = ((k.nx - 1).min(k.na3 + ((k.nx - k.na3) as i64 / 2 - 1 + (k.nx > 5) as i64).max(0) as usize), k.ny - 2);
            if k.nx - k.na3 < 2 { k.well = (NONE, 0) }
        }
        let court = if d >= 16.0 { 3.8f64.max((d * 0.155).min(6.6)) + (k.fore - 0.75) * 0.6 } else { 2.4f64.max(d * 0.2) };
        let (a, b) = (&mut k.a, &mut k.b);
        b.b = true;
        if sh == 3 {
            (a.ry0, a.ry1, b.ry0, b.ry1) = (k.r0 + k.cy, k.r1, k.r0, k.r1);
            k.sx = 0.36 * k.c;
            (a.gy0, a.gy1) = (a.ry0 + 0.36 * k.cy, k.r1 - 0.36 * k.cy);
            b.gy0 = match gr { 1 => k.r0 + 0.5 * k.cy + 0.75, 2 => k.r0 + 0.5 * k.cy + 1.0, _ => k.r0 + k.cy + 0.35 };
            b.gy1 = k.r1 - 0.36 * k.cy;
            b.gu = if gr != 2 { k.r0 + 0.5 * k.cy + 0.75 } else { b.gy0 };
        } else {
            (a.ry0, a.ry1, b.ry0, b.ry1) = (k.y0 + court, k.y1 - 0.25, k.y0 + k.fore, k.y1 - 1.7);
            k.sx = if w > 16.0 { k.p / 2.0 } else { k.p / 4.0 };
            (a.gy0, a.gy1) = (a.ry0 + if d >= 16.0 { 1.7 } else { 1.1 }, a.ry1 - 0.95);
            b.gu = b.ry0 + if gr != 2 { 2.7 } else { 3.5 };
            b.gy0 = b.ry0 + match gr { 1 => 2.7, 2 => 3.5, _ => 4.6f64.max(6.6f64.min(d * 0.19)) };
            b.gy1 = b.ry1 - 0.95;
            b.gy0 = b.gy0.min(b.gy1 - 4.0).max(b.ry0 + 2.7).min(b.gy0); // a shallow lot keeps a room behind its market
            if sh == 2 {
                // pleat lines rule the long side: glass, fins and folds share them
                k.mp = py((b.ry1 - b.ry0) / 3.9).max(if d >= 16.0 { 2.0 } else { 3.0 }) as usize;
                k.pp = (b.ry1 - b.ry0) / k.mp as f64;
                b.gu = b.ry0 + k.pp;
                b.gy0 = b.gu;
                b.gy1 = b.ry1 - k.pp / 4.0;
                if gr == 3 && d >= 20.0 { b.gy0 = b.ry0 + 1.5 * k.pp }
            }
        }
        a.gu = a.gy0;
        (a.x0, a.x1, b.x0, b.x1) = (k.x0 + k.sx, k.xs - TW / 2.0, k.xs + TW / 2.0, k.x1 - k.sx);
        k.za = k.h1 + 0.32;
        match sh {
            1 => { k.zb = k.h1 + 0.55; k.za = k.zb + 1.35; k.zw = k.za + k.rise - 0.40 }
            2 => {
                (k.za, k.da, k.db, k.st) = (k.h1 + 0.30, 0.72, 1.05, 1.35);
                k.yv = k.a.ry0 + (k.a.ry1 - k.a.ry0) * 0.56;
                k.yg = k.yv - 1.0;
                k.ha = 1.1f64.min(0.35 * (k.yg - k.a.ry0));
                k.ra = 1.9f64.min(0.24 * (k.yg - k.a.ry0));
                k.rb = 0.6f64.min(0.12 * (k.a.ry1 - k.yv));
                k.gx = k.xs + TW / 2.0;
                k.xg = k.gx + 1.0;
                k.hb = 1.2f64.min(0.3 * (k.x1 - k.xg));
                k.ze = k.h1 + 1.25;
                k.re = 2.6f64.min(0.30 * (k.x1 - k.xg));
                k.xe = k.x1 - 0.02;
                k.zw = (k.za + k.ra + k.da).max(k.ba2(k.a.ry1) + k.da) + T + 0.40;
            }
            _ => k.zw = k.za - 0.12 + 2.0 * STEP + DC + T + 0.30, // the wall stands over both fields of umbrellas
        }
        k.rtop = T + if sh != 2 { k.u(false, k.x0 + 0.01, k.a.ry0 + 0.01).max(k.u(true, k.x1 - 0.01, k.b.ry0 + 0.01)) } else { k.ze + k.re + k.db };
        k
    }
    fn fx(&self, x: f64) -> f64 { (x - self.x0) / self.p }
    fn fold(&self, x: f64, z: f64) -> f64 { z + self.rise * (self.fx(x).rem_euclid(1.0) - 0.5).abs() * 2.0 }
    /// the low wing, the raised wing behind it, the big street wing: without their pleats
    fn ba(&self, y: f64) -> f64 { self.za + self.ra * (self.yg - y.min(self.yg)) / (self.yg - self.a.ry0) }
    fn ba2(&self, y: f64) -> f64 { self.za + self.st + self.rb * (y - self.yv) / (self.a.ry1 - self.yv) }
    fn bb(&self, x: f64) -> f64 { self.ze + self.re * (x.max(self.xg) - self.xg) / (self.x1 - self.xg) }
    /// umbrellas stand at three heights
    fn lev(&self, i: usize, j: usize) -> i32 { if i < self.na3 { 2 } else if (j as f64) < py(self.ny as f64 * 0.45).max(2.0) { 0 } else { 1 } }
    /// x0, y0, x1, y1 and the height of one umbrella
    fn cell(&self, i: usize, j: usize) -> [f64; 5] {
        let mut x0 = self.x0 + i as f64 * self.c + if i > 0 { GAP / 2.0 } else { 0.02 };
        let mut x1 = self.x0 + (i + 1) as f64 * self.c - if i < self.nx - 1 { GAP / 2.0 } else { 0.02 };
        if i == self.na3 - 1 { x1 = self.xs - TW / 2.0 }
        if i == self.na3 { x0 = self.xs + TW / 2.0 + 0.30 }
        [x0, self.r0 + j as f64 * self.cy + GAP / 2.0, x1, self.r0 + (j + 1) as f64 * self.cy - GAP / 2.0, self.za - 0.12 + STEP * self.lev(i, j) as f64]
    }
    fn cu(&self, i: usize, j: usize, x: f64, y: f64) -> f64 {
        let [x0, y0, x1, y1, z] = self.cell(i, j);
        if (i, j) == self.well { return z + 0.26 } // (the flat floor of the plant)
        let u = 1f64.min(((2.0 * x - x0 - x1) / (x1 - x0)).abs());
        let w = 1f64.min(((2.0 * y - y0 - y1) / (y1 - y0)).abs());
        z + u.max(w) * DM + u.min(w) * (DC - DM)
    }
    fn row(&self, y: f64) -> usize { (((y - self.r0) / self.cy).max(0.0) as usize).min(self.ny - 1) }
    /// the underside of the roof over a point, of B or of A
    fn u(&self, b: bool, x: f64, y: f64) -> f64 {
        match (self.sh, b) {
            (1, false) => self.fold(x.min(self.xs - 1e-6), self.za),
            (1, true) => self.fold(x.max(self.xs), self.zb),
            (2, false) => if y < self.yv + 0.3 { self.ba(y) + self.da * tri(self.fx(x)).min(((self.yg - y) / self.ha).max(0.0)) } else { self.ba2(y) + self.da * tri(self.fx(x)) },
            (2, true) => self.bb(x) + self.db * tri((y - self.b.ry0) / self.pp).min(((x - self.xg) / self.hb).max(0.0)),
            _ => {
                let i = ((x - self.x0) / self.c).max(0.0) as usize;
                if b { self.cu(i.min(self.nx - 1).max(self.na3), self.row(y), x, y) } else { self.cu(i.min(self.na3 - 1), self.row(y).max(1), x, y) }
            }
        }
    }
    /// lines of the front and back glass, and where the roof over it bends
    fn fmarks(&self, g: &G, y: f64) -> (Vec<f64>, Vec<f64>) {
        let (step, count) = if self.sh == 3 { (self.c / 4.0, self.nx * 4 + 1) } else { (self.p / 2.0, 2 * self.n + 1) };
        let mut x = vec![g.x0];
        x.extend((0..count).map(|i| self.x0 + i as f64 * step).filter(|x| g.x0 + 0.5 < *x && *x < g.x1 - 0.5));
        x.push(g.x1);
        let mut br = vec![];
        if self.sh == 3 {
            for i in 0..self.nx {
                let [x0, y0, x1, y1, _] = self.cell(i, self.row(y));
                let h = (x1 - x0) / 2.0;
                let w = (2.0 * y - y0 - y1).abs() / (y1 - y0) * h;
                br.extend([x0, x0 + h - w, x0 + h, x0 + h + w, x1]);
            }
        }
        (x, br)
    }
    /// one shop is as wide as one fold or one umbrella and stands between two legs
    fn spans(&self, g: &G, back: bool) -> Vec<(f64, f64)> {
        let mut x = vec![g.x0];
        x.extend((0..py(self.w / self.cw) as usize).map(|i| self.x0 + (i as f64 + 0.5) * self.cw).filter(|x| g.x0 + 0.35 < *x && *x < g.x1 - 0.35));
        x.push(g.x1);
        if !g.b || back {
            while x.len() > 2 && x[1] - x[0] < 1.9 { x.remove(1); }
            while x.len() > 2 && x[x.len() - 1] - x[x.len() - 2] < 1.9 { x.remove(x.len() - 2); }
        }
        x.windows(2).map(|w| (w[0], w[1])).collect()
    }
}
fn frame(a: V2, b: V2) -> Edge { let l = (b[0] - a[0]).hypot(b[1] - a[1]); let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; Edge { a, d, o: [d[1], -d[0]], l } }
/// s metres along a wall, e metres out of it
fn on(f: &Edge, s: f64, e: f64, z: f64) -> V3 { [f.a[0] + f.d[0] * s + f.o[0] * e, f.a[1] + f.d[1] * s + f.o[1] * e, z] }
fn even(l: f64, step: f64) -> Vec<f64> { let k = py(l / step).max(1.0) as usize; (0..=k).map(|i| l * i as f64 / k as f64).collect() }
fn sorted(mut v: Vec<f64>) -> Vec<f64> { v.sort_by(|a, b| a.total_cmp(b)); v.dedup(); v }
fn two(a: f64, b: f64) -> (f64, f64) { if a <= b { (a, b) } else { (b, a) } }

struct F<'a> { m: &'a mut Mesh, r: Rand, k: K, boards: Vec<(u8, Board)>, doors: Vec<(u8, V2)> }

// ------------------------------------------------------------------------------------------------ small parts
impl F<'_> {
    fn bx(&mut self, m: &str, x0: f64, y0: f64, z0: f64, x1: f64, y1: f64, z1: f64, skip: &str) { self.m.bx(m, x0, y0, z0, x1, y1, z1, skip) }
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64) {
        let t = self.r.random();
        if !self.m.near() { return }
        let n = 5;
        let ring: Vec<Vec<V3>> = [(0.85, 0.0), (1.0, 0.45), (0.5, 0.95)].iter().enumerate().map(|(k, (f, q))| (0..n).map(|i| { let a = 2.0 * PI * (i as f64 / n as f64 + t) + k as f64 * 0.5; [x + a.cos() * r * f, y + a.sin() * r * f, z + h * q] }).collect()).collect();
        for w in ring.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad("Green", w[0][i], w[0][j], w[1][j], w[1][i]) } }
        self.m.poly("Green", &ring[2]);
    }
    fn planter(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, h: f64, dense: f64, tall: f64) {
        if self.m.l == 2 || (x1 - x0).min(y1 - y0) < 0.4 { return }
        let (w, z) = (0.12, P0 + h);
        self.bx("Stone", x0, y0, P0, x1, y1, z, "bt");
        let (o, i) = (rect(x0, y0, x1, y1), rect(x0 + w, y0 + w, x1 - w, y1 - w));
        for q in 0..4 { let j = (q + 1) % 4; self.m.quad("Stone", at(o[q], z), at(o[j], z), at(i[j], z), at(i[q], z)) }
        let bed: Vec<V3> = i.iter().map(|p| at(*p, z - 0.05)).collect();
        self.m.poly("Green", &bed);
        if self.m.l == 1 { self.bx("Green", x0 + w, y0 + w, z - 0.05, x1 - w, y1 - w, z + tall * 0.36, "b") }
        let (ll, l, ax) = ((x1 - x0).max(y1 - y0), (x1 - x0).min(y1 - y0), x1 - x0 >= y1 - y0);
        let k = (((ll - 0.3) / dense) as i64).max(1);
        for i in 0..k {
            let s = (i as f64 + 0.5) / k as f64;
            let r = (l * 0.44).min(dense * 0.62);
            let (x, y) = if ax { (x0 + (x1 - x0) * s, (y0 + y1) / 2.0) } else { ((x0 + x1) / 2.0, y0 + (y1 - y0) * s) };
            let (a, b) = (self.r.random(), self.r.random());
            self.bush(x, y, z - 0.06, r * (0.85 + 0.2 * a), tall * (0.75 + 0.5 * b));
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn disc(&mut self, m: &str, x: f64, y: f64, z0: f64, z1: f64, r: f64, k: usize, r1: f64, cap: bool) {
        if 2.0 * r.max(r1) < THIN[self.m.l as usize] { return }
        let k = self.m.pick(k, k.min(6), 4);
        let (a, b) = (ngon(x, y, r, k, 0.0), ngon(x, y, r1, k, 0.0));
        self.m.loft(m, &a, &b, z0, z1);
        if cap { let p: Vec<V3> = b.iter().map(|q| at(*q, z1)).collect(); self.m.poly(m, &p) }
    }
    /// slim square member from a to b, tapering
    fn bar(&mut self, m: &str, a: V3, b: V3, w: f64, side: V3, k0: f64, k1: f64) {
        if w * k0.max(k1) < [0.0, 0.2, 0.25][self.m.l as usize] { return }
        let t = norm(sub(b, a));
        let s = norm(sub(side, mul(t, dot(side, t))));
        let r = cross(t, s);
        let q = [(a, k0), (b, k1)].map(|(p, k)| [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)].map(|(i, j)| add(p, add(mul(s, i * w * k / 2.0), mul(r, j * w * k / 2.0)))));
        for i in 0..4 { let j = (i + 1) % 4; self.m.quad(m, q[0][i], q[0][j], q[1][j], q[1][i]) }
    }
    fn lid(&mut self, m: &str, p: &[V3]) { let uv: Vec<V2> = p.iter().map(|q| [q[0], q[1]]).collect(); self.m.poly_uv(m, p, &uv, [0.0; 2]) }
    /// One thin flat plate: q = its underside, counter-clockwise; `sides` = which edges show.
    fn thin(&mut self, q: &[V3], top: &str, sides: &[usize]) {
        let hi: Vec<V3> = q.iter().map(|p| add(*p, [0.0, 0.0, T])).collect();
        let lo: Vec<V3> = q.iter().rev().copied().collect();
        self.lid(top, &hi);
        if self.m.near() { self.lid("Soffit", &lo) } // (from where the lower levels are seen nobody looks under a roof)
        for &i in sides { let j = (i + 1) % q.len(); self.m.quad("Trim", q[i], q[j], hi[j], hi[i]) }
    }
    /// One flat fold with painted strips along its edges: `bands` = their width on each side.
    fn plate(&mut self, q: [V3; 4], top: &str, bands: [f64; 4], sides: &[usize]) {
        let hi = q.map(|p| add(p, [0.0, 0.0, T]));
        if self.m.near() { self.lid("Soffit", &[q[3], q[2], q[1], q[0]]) }
        let ln = |a: V3, b: V3| { let e = sub(b, a); dot(e, e).sqrt() };
        let f = |k: usize, l: f64| 0.3f64.min(bands[k] / l.max(0.01));
        let (la, lb) = (ln(hi[0], hi[1]), ln(hi[0], hi[3]));
        let (s, r) = ([0.0, f(3, la), 1.0 - f(1, la), 1.0], [0.0, f(0, lb), 1.0 - f(2, lb), 1.0]);
        let g = |s: f64, r: f64| lerp(lerp(hi[0], hi[1], s), lerp(hi[3], hi[2], s), r);
        for i in 0..3 { for j in 0..3 {
            if s[i + 1] - s[i] < 1e-4 || r[j + 1] - r[j] < 1e-4 { continue }
            self.lid(if i == 1 && j == 1 { top } else { "Edge" }, &[g(s[i], r[j]), g(s[i + 1], r[j]), g(s[i + 1], r[j + 1]), g(s[i], r[j + 1])]);
        } }
        for &i in sides { let j = (i + 1) % 4; self.m.quad("Trim", q[i], q[j], hi[j], hi[i]) }
    }
    /// A long narrow roof light with a pale kerb lying on the shaded side of a fold.
    fn slot(&mut self, o: V3, ax: V3, nm: V3, l: f64) {
        let w = 0.6;
        let (ax, nm) = (norm(ax), norm(nm));
        let ay = cross(nm, ax);
        if self.m.l == 2 { return self.m.obox("Slot", sub(o, mul(nm, 0.05)), ax, ay, nm, l + 0.3, w + 0.3, 0.23, "blrfk") }
        self.m.obox("Trim", sub(o, mul(nm, 0.05)), ax, ay, nm, l + 0.3, w + 0.3, 0.23, "b");
        let g = add(o, mul(nm, 0.22));
        let (x, y) = (mul(ax, l / 2.0), mul(ay, w / 2.0));
        self.m.quad("Shop", sub(sub(g, x), y), sub(add(g, x), y), add(add(g, x), y), add(sub(g, x), y));
        let k = py(l / 1.1).max(1.0) as usize;
        for i in 1..k { self.m.obox("Trim", add(g, mul(ax, -l / 2.0 + l * i as f64 / k as f64)), ax, ay, nm, 0.09, w, 0.05, "bfk") }
    }
    fn unit(&mut self, x: f64, y: f64, z: f64, w: f64, d: f64, h: f64) {
        self.bx("Trim", x - w / 2.0, y - d / 2.0, z, x + w / 2.0, y + d / 2.0, z + h, "b");
        let r = w.min(d) * 0.36;
        if self.m.mid() { self.disc("Frame", x, y, z + h, z + h + 0.07, r, 8, r, true) }
    }
    /// The one plant well: louvred screens round a pale tray.
    #[allow(clippy::too_many_arguments)]
    fn well(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, zb: f64, zf: f64, zt: f64, omit: usize) {
        self.m.quad("Trim", [x0, y0, zf], [x1, y0, zf], [x1, y1, zf], [x0, y1, zf]);
        let r = rect(x0, y0, x1, y1);
        for (q, e) in edges(&r).iter().enumerate() {
            if q == omit { continue }
            if !self.m.near() { for (a, b) in [(0.0, e.l), (e.l, 0.0)] { // the louvres as one sheet, both sides of it
                self.m.quad("Louvre", on(e, a, 0.0, zb), on(e, b, 0.0, zb), on(e, b, 0.0, zt), on(e, a, 0.0, zt));
            } continue }
            let mut zz = zt - 0.30;
            while zz > zb { self.m.obox("Trim", on(e, e.l / 2.0, 0.0, zz), [e.d[0], e.d[1], 0.0], [-e.o[0], -e.o[1], 0.0], [0.0, 0.0, 1.0], e.l - 0.1, 0.10, 0.24, ""); zz -= 0.36 }
        }
        for p in &r { self.bx("Trim", p[0] - 0.11, p[1] - 0.11, zb, p[0] + 0.11, p[1] + 0.11, zt + 0.06, "b") }
        let k = (((y1 - y0) / 2.1) as i64).max(1);
        for i in 0..k {
            let y = y0 + (y1 - y0) * (i as f64 + 0.5) / k as f64;
            let (xm, w) = ((x0 + x1) / 2.0, 0.95f64.min((x1 - x0) / 2.0 - 0.45));
            self.bx("Trim", xm - w, y - 0.75, zf, xm + w, y + 0.75, zt - 0.35, "b");
            if self.m.mid() { for s in [-0.5, 0.5] { self.disc("Frame", xm + s * w, y, zt - 0.35, zt - 0.28, 0.34, 8, 0.34, true) } }
        }
    }
}

// ------------------------------------------------------------------------------------------------ walls
const C4: [&str; 4] = ["Accent", "Board", "Green", "Wood"];
impl F<'_> {
    #[allow(clippy::too_many_arguments)]
    fn wq(&mut self, m: &str, f: &Edge, s0: f64, s1: f64, za: f64, zb: f64, ya: f64, yb: f64, off: f64, uvt: V2) {
        self.m.quad_uv(m, on(f, s0, off, za), on(f, s1, off, zb), on(f, s1, off, yb), on(f, s0, off, ya), [[s0, za], [s1, zb], [s1, yb], [s0, ya]], uvt)
    }
    /// a flat upright sheet on a wall
    fn sheet(&mut self, m: &str, f: &Edge, s0: f64, s1: f64, z0: f64, z1: f64, off: f64) { self.wq(m, f, s0, s1, z0, z0, z1, z1, off, [0.0; 2]) }
    /// a box on a wall, from o0 to o1 out of it
    #[allow(clippy::too_many_arguments)]
    fn wb(&mut self, m: &str, f: &Edge, s0: f64, s1: f64, z0: f64, z1: f64, o0: f64, o1: f64, skip: &str) {
        self.m.obox(m, on(f, (s0 + s1) / 2.0, (o0 + o1) / 2.0, z0), [f.d[0], f.d[1], 0.0], [-f.o[0], -f.o[1], 0.0], [0.0, 0.0, 1.0], s1 - s0, o1 - o0, z1 - z0, skip)
    }
    fn pq(&mut self, m: &str, f: &Edge, p: [(f64, f64, f64); 4]) { self.m.poly(m, &p.map(|(s, e, z)| on(f, s, e, z))) }
    /// a lit window: pale back wall and ceiling, a shelf, a few big things on show
    #[allow(clippy::too_many_arguments)]
    fn niche(&mut self, f: &Edge, s0: f64, s1: f64, z0: f64, z1: f64, dp: f64, goods: bool) {
        if !self.m.near() { return self.sheet("Show", f, s0, s1, z0, z1, 0.0) }
        let (s0, s1) = (s0 + 0.04, s1 - 0.04);
        self.pq("Lit", f, [(s0, -dp, z0), (s1, -dp, z0), (s1, -dp, z1), (s0, -dp, z1)]);
        self.pq("Lit", f, [(s0, 0.0, z0), (s0, -dp, z0), (s0, -dp, z1), (s0, 0.0, z1)]);
        self.pq("Lit", f, [(s1, -dp, z0), (s1, 0.0, z0), (s1, 0.0, z1), (s1, -dp, z1)]);
        self.pq("Wood", f, [(s0, 0.0, z0), (s1, 0.0, z0), (s1, -dp, z0), (s0, -dp, z0)]);
        self.pq("Lit", f, [(s0, -dp, z1), (s1, -dp, z1), (s1, 0.0, z1), (s0, 0.0, z1)]);
        if !goods { return }
        let w = s1 - s0;
        let k = ((w / 0.62) as i64).max(1) as usize;
        let q = self.r.below(4);
        let zs = z0 + (z1 - z0) * 0.60;
        for i in 0..k {
            let (m, b) = (s0 + w * (i as f64 + 0.5) / k as f64, w / k as f64 * 0.34);
            let h = [0.42, 0.86, 0.60][(i + q) % 3] * (z1 - z0) * 0.62;
            self.wb(C4[(i + q) % 4], f, m - b, m + b, z0, z0 + h, -dp + 0.1, -dp + 0.42, "bk");
        }
        if w > 1.3 {
            self.wb("Wood", f, s0 + 0.06, s1 - 0.06, zs, zs + 0.06, -dp, -dp + 0.3, "k");
            for i in (0..k).step_by(2) {
                let (m, b) = (s0 + w * (i as f64 + 0.5) / k as f64, w / k as f64 * 0.30);
                self.wb(C4[(i + q + 2) % 4], f, m - b, m + b, zs + 0.06, zs + 0.40, -dp + 0.04, -dp + 0.26, "bk");
            }
        }
    }
    /// one level sign box over a shop, a lit strip under it; its face stays blank for the tenant's name
    fn sign(&mut self, m: &str, f: &Edge, s0: f64, s1: f64) {
        if s1 - s0 >= 1.65 {
            let [x, y, z] = on(f, (s0 + s1) / 2.0, 0.46, 3.05);
            let rank = if f.o[1] < -0.5 { (f.a[0] < self.k.xs) as u8 } else if f.o[0] > 0.5 { 2 } else { 3 };
            self.boards.push((rank, Board { x, y, z, face: f.o[1].atan2(f.o[0]), w: s1 - s0 - 0.04, h: 0.46 }));
        }
        self.wb(m, f, s0, s1, 2.80, 3.30, 0.10, 0.46, "");
        self.wb("Lit", f, s0 + 0.04, s1 - 0.04, 2.73, 2.80, 0.12, 0.42, "t");
    }
    /// a small folded roof over a side door
    fn canopy(&mut self, f: &Edge, m: f64, w: f64, dep: f64) {
        let k = self.m.pick(4, 4, 1);
        let zz = |i: usize, e: f64| 2.74 + if i % 2 == 1 { 0.30 } else { 0.0 } + 0.10 * e / dep;
        for i in 0..k {
            let (s0, s1) = (m - w / 2.0 + w * i as f64 / k as f64, m - w / 2.0 + w * (i + 1) as f64 / k as f64);
            let q = [on(f, s0, dep, zz(i, dep)), on(f, s1, dep, zz(i + 1, dep)), on(f, s1, 0.05, zz(i + 1, 0.0)), on(f, s0, 0.05, zz(i, 0.0))];
            let h = q.map(|a| add(a, [0.0, 0.0, 0.15]));
            self.m.poly("Accent", &h);
            if self.m.near() { self.m.quad("Lit", q[3], q[2], q[1], q[0]) }
            self.m.quad("Accent", q[0], q[1], h[1], h[0]);
            if i == 0 { self.m.quad("Accent", q[3], q[0], h[0], h[3]) }
            if i == k - 1 { self.m.quad("Accent", q[1], q[2], h[2], h[1]) }
        }
    }
    fn glassbay(&mut self, f: &Edge, s0: f64, s1: f64) {
        self.wb("Stone", f, s0, s1, P0, PL, -0.12, 0.12, "kb");
        self.sheet("Shop", f, s0, s1, PL, ZL, 0.0);
        if s1 - s0 > 0.3 { self.sheet("Lit", f, s0 + 0.06, s1 - 0.06, 2.36, 2.62, 0.025) }
    }
    /// mullions between s0 and s1, some 1.5 m apart
    fn mulls(&mut self, f: &Edge, s0: f64, s1: f64, top: f64, e: f64) {
        if s1 - s0 <= 2.3 { return }
        let q = py((s1 - s0) / 1.5) as usize;
        for t in 1..q { let s = s0 + (s1 - s0) * t as f64 / q as f64; self.wb("Frame", f, s - 0.04, s + 0.04, PL, top, -0.03, e, "kbt") }
    }
    /// Ground floor from the paving to the lintel. segs = (from, to, kind): s stone, w lit window, g glass, d door,
    /// r door set back, c counter hatch.
    fn low(&mut self, a: V2, b: V2, segs: &[(f64, f64, char)]) {
        let f = &frame(a, b);
        for &(s0, s1, c) in segs {
            if (c != 'd' && c != 'r') || !(f.o[0] > 0.5 || f.o[1] < -0.5) { continue }
            let [x, y, _] = on(f, (s0 + s1) / 2.0, 0.17, 0.0);
            self.doors.push((if f.o[0] > 0.5 { 2 } else { (a[0] < self.k.xs) as u8 }, [x, y]));
        }
        if self.m.l == 2 { // the whole street front in its average colour, and the pale edge over it
            let top = if self.k.nf == 1 { ZT } else { FL + 0.04 };
            self.sheet(if f.o[1] > 0.5 { "Back" } else { "Front" }, f, 0.0, f.l, P0, top, 0.0);
            return self.sheet("Trim", f, -0.1, f.l + 0.1, ZL, top, 0.1);
        }
        let mut post: Vec<i64> = vec![];
        for (i, &(s0, s1, k)) in segs.iter().enumerate() {
            post.extend([(s0 * 1000.0).round() as i64, (s1 * 1000.0).round() as i64]);
            match k {
                's' if !self.m.near() => self.wb("Rubble", f, s0, s1, P0, ZL, -0.1, 0.1, "kb"),
                's' => {
                    let hs = (ZL - P0) / 4.0;
                    for q in 0..4 {
                        let z = P0 + q as f64 * hs;
                        self.wb(if (q + i) % 3 != 0 { "Stone" } else { "Stone2" }, f, s0 + 0.05, s1 - 0.05, z + 0.03, z + hs - 0.03, -0.12, 0.05 + 0.05 * ((q + i) % 2) as f64, "k");
                    }
                    self.sheet("Stone2", f, s0, s1, P0, ZL, -0.03);
                }
                'd' | 'r' => {
                    let (m, w) = ((s0 + s1) / 2.0, 1f64.min((s1 - s0) / 2.0 - 0.24));
                    let rec = if k == 'r' { 0.55 } else { 0.03 };
                    let (j0, j1) = (m - w - 0.2, m + w + 0.2);
                    for (q0, q1) in [(s0, j0), (j1, s1)] { if q1 - q0 > 0.05 { self.glassbay(f, q0, q1) } }
                    for (q0, q1) in [(j0, m - w), (m + w, j1)] { self.wb("Accent", f, q0, q1, P0, HD, -rec, 0.17, "kb") }
                    self.wb("Accent", f, j0, j1, HD, HD + 0.2, -rec, 0.17, "k");
                    self.sheet("Shop", f, j0, j1, HD + 0.2, ZL, 0.0);
                    self.sheet("Shop", f, m - w, m + w, P0, HD, -rec);
                    let r = -rec + 0.07;
                    for (q0, q1, z0, z1) in [(m - w, m + w, P0, P0 + 0.34), (m - w, m + w, HD - 0.14, HD), (m - w, m - w + 0.13, P0 + 0.34, HD - 0.14), (m + w - 0.13, m + w, P0 + 0.34, HD - 0.14), (m - 0.10, m + 0.10, P0 + 0.34, HD - 0.14)] { self.wb("Accent", f, q0, q1, z0, z1, -rec, r, "kb") }
                    for u in [-0.20, 0.20] { self.wb("Trim", f, m + u - 0.035, m + u + 0.035, 1.0, 1.75, r, r + 0.09, "k") }
                    self.wb("Paving2", f, m - w, m + w, P0, P0 + 0.03, -rec + 0.05, 1.0, "kb");
                }
                'w' => {
                    self.wb("Stone", f, s0, s1, P0, PL, -0.12, 0.12, "kb");
                    self.niche(f, s0, s1, PL, 2.62, 0.6, true);
                    self.sheet("Shop", f, s0, s1, 2.62, ZL, 0.0);
                    self.mulls(f, s0, s1, 2.62, 0.07);
                }
                'c' => {
                    self.niche(f, s0, s1, P0 + 1.05, 2.62, 0.8, false);
                    self.sheet("Stone", f, s0, s1, P0, P0 + 1.05, 0.0);
                    self.sheet("Shop", f, s0, s1, 2.62, ZL, 0.0);
                    for z in [1.62, 2.08] {
                        self.wb("Wood", f, s0 + 0.08, s1 - 0.08, z, z + 0.06, -0.8, -0.5, "k");
                        let q = (((s1 - s0) / 0.8) as i64).max(1) as usize;
                        for t in 0..q { let m = s0 + (s1 - s0) * (t as f64 + 0.5) / q as f64; self.wb(["Board", "Green", "Accent"][(t + (z > 2.0) as usize) % 3], f, m - 0.2, m + 0.2, z + 0.06, z + 0.32, -0.76, -0.55, "bk") }
                    }
                }
                _ => { self.glassbay(f, s0, s1); self.mulls(f, s0, s1, ZL, 0.10) }
            }
        }
        post.sort();
        post.dedup();
        for s in post { let s = s as f64 / 1000.0; self.wb("Frame", f, s - 0.05, s + 0.05, P0, ZL, -0.05, 0.15, "kbt") }
        self.wb("Trim", f, -0.05, f.l + 0.05, ZL, if self.k.nf == 1 { ZT } else { FL + 0.04 }, -0.12, 0.24, "k");
    }
    /// pale louvres across one window, stopping under the roof
    fn slats(&mut self, a: V2, b: V2, s0: f64, s1: f64, z0: f64, zt: f64) {
        let f = &frame(a, b);
        if !self.m.near() { let z1 = zt.min(z0 + 2.4); if z1 > z0 + 0.3 { self.sheet("Slats", f, s0 + 0.10, s1 - 0.10, z0 + 0.1, z1, 0.08) } return }
        let mut z = z0 + 0.12;
        while z + 0.18 < zt && z < z0 + 2.3 { self.wb("Soffit", f, s0 + 0.10, s1 - 0.10, z, z + 0.18, 0.03, 0.13, "k"); z += 0.36 }
    }
    /// glass from z0 up to the underside of the roof; `brk`: where the roof bends
    #[allow(clippy::too_many_arguments)]
    fn up(&mut self, a: V2, b: V2, marks: &[f64], u: &dyn Fn(f64, f64) -> f64, brk: &[f64], zlow: Option<f64>, shop: bool) {
        let f = &frame(a, b);
        let l = f.l;
        let z0 = zlow.unwrap_or(if self.k.nf == 1 { ZT } else { FL });
        let mat = if shop || self.k.nf == 1 { "Shop" } else { "Glass" };
        let zt = |s: f64| u(f.a[0] + f.d[0] * s - f.o[0] * 0.02, f.a[1] + f.d[1] * s - f.o[1] * 0.02);
        let r4 = |s: f64| (s * 10000.0).round() / 10000.0;
        let mut cuts = sorted(marks.iter().map(|s| r4(*s)).chain(brk.iter().filter(|s| 0.0 < **s && **s < l).map(|s| r4(*s))).collect());
        if !self.m.near() { // only where the roof over it really bends
            let (mut i, off) = (1, self.m.pick(0.0, 0.03, 0.10));
            while i + 1 < cuts.len() {
                let (a, c, b) = (cuts[i - 1], cuts[i], cuts[i + 1]);
                let (za, zb) = (zt(a + 0.004), zt(b - 0.004));
                let line = za + (zb - za) * (c - a) / (b - a);
                if (zt(c - 0.004) - line).abs() < off && (zt(c + 0.004) - line).abs() < off { cuts.remove(i); } else { i += 1 }
            }
        }
        for w in cuts.windows(2) {
            let (s0, s1) = (w[0], w[1]);
            if s1 - s0 < 0.02 { continue }
            let (h0, h1) = (zt(s0 + 0.004), zt(s1 - 0.004));
            let (g0, g1, mut q0, mut q1) = (h0 - z0, h1 - z0, s0, s1);
            if g0 <= 0.02 && g1 <= 0.02 { continue }
            if g0 < 0.0 { q0 = s0 + (s1 - s0) * -g0 / (g1 - g0) }
            if g1 < 0.0 { q1 = s0 + (s1 - s0) * g0 / (g0 - g1) }
            let h = |s: f64| h0 + (h1 - h0) * (s - s0) / (s1 - s0);
            self.wq(mat, f, q0, q1, z0, z0, h(q0) + 0.03, h(q1) + 0.03, 0.0, [l, self.k.h1]);
        }
        for &s in marks {
            let h = zt((s - 0.05).max(0.004)).min(zt((s + 0.05).min(l - 0.004)));
            if h - z0 > 0.15 { self.wb("Frame", f, s - 0.05, s + 0.05, z0, h + 0.02, -0.03, 0.13, "kbt") }
        }
    }
    /// rough coursed stone standing proud of a darker joint
    fn rubble(&mut self, a: V2, b: V2, z0: f64, z1: f64, h: f64) {
        let f = &frame(a, b);
        if !self.m.near() { return self.sheet("Rubble", f, -0.1, f.l + 0.1, z0, z1, 0.1) }
        self.sheet("Stone2", f, 0.0, f.l, z0, z1, 0.0);
        let k = py((z1 - z0) / h).max(1.0) as usize;
        let h = (z1 - z0) / k as f64;
        for q in 0..k {
            let (mut s, mut first) = (0.0, true);
            while s < f.l - 0.01 {
                let mut w = if first { if q % 2 == 1 { 0.55 } else { 1.15 } } else { 0.95 + 0.8 * self.r.random() };
                first = false;
                if f.l - s - w < 0.6 { w = f.l - s }
                let m = if self.r.random() < 0.8 { "Stone" } else { "Stone2" };
                let e = 0.05 + 0.12 * self.r.random();
                self.wb(m, f, s + 0.03, s + w - 0.03, z0 + q as f64 * h + 0.03, z0 + (q + 1) as f64 * h - 0.03, -0.02, e, "k");
                s += w;
            }
        }
    }
    /// pierced block screen, its holes leaning like the folds
    fn lattice(&mut self, a: V2, b: V2, z0: f64, z1: f64) {
        let f = &frame(a, b);
        if !self.m.near() { return self.wb("Lattice", f, -0.1, f.l + 0.1, P0, z1 + 0.18, -0.15, 0.15, "b") }
        let s = 0.8;
        let (kk, jj) = (py(f.l / s).max(1.0) as i64, py((z1 - z0) / s).max(1.0) as i64);
        let (sx, sz) = (f.l / kk as f64, (z1 - z0) / jj as f64);
        let at = |i: i64, j: i64, e: f64| on(f, i as f64 * sx, e, z0 + j as f64 * sz);
        let o = [f.o[0], f.o[1], 0.0];
        for q in 1 - jj..kk {
            let (i0, j0) = if q >= 0 { (q, 0) } else { (0, -q) };
            let r = (kk - i0).min(jj - j0);
            self.bar("Stone", at(i0, j0, 0.03), at(i0 + r, j0 + r, 0.03), 0.17, o, 1.0, 1.0);
            self.bar("Stone", at(kk - i0, j0, -0.03), at(kk - i0 - r, j0 + r, -0.03), 0.17, o, 1.0, 1.0);
        }
        self.wb("Stone", f, -0.1, f.l + 0.1, z1 - 0.04, z1 + 0.18, -0.17, 0.17, "");
        self.wb("Stone", f, -0.1, f.l + 0.1, P0, z0 + 0.04, -0.17, 0.17, "b");
        for i in (0..=kk).step_by(py(3.9 / s).max(1.0) as usize) { let x = (i as f64 * sx).max(0.1).min(f.l - 0.1); self.wb("Stone", f, x - 0.13, x + 0.13, z0, z1, -0.15, 0.15, "bt") }
    }
}

// ------------------------------------------------------------------------------------------------ the glass boxes
/// What stands in each bay of a long side, counted from the street: doors in the second and fifth, stone in the middle and
/// at the back corner.
fn kinds(k: usize) -> Vec<char> {
    let mut v = vec!['g'; k];
    if k >= 3 { v[k - 1] = 's' }
    for i in (1..k.saturating_sub(1)).step_by(3) { v[i] = 'r' }
    if k >= 6 {
        let far = |i: &usize| (*i as f64 - k as f64 / 2.0).abs();
        if let Some(i) = (2..k - 2).filter(|&i| v[i] == 'g' && v[i - 1] != 's').min_by(|a, b| far(a).total_cmp(&far(b))) { v[i] = 's' }
    }
    if k == 2 { v[0] = 'r' }
    v
}
struct Shop { g: G, q0: f64, q1: f64, k: char }
impl F<'_> {
    /// A long side that is a shopfront too: doors, lit windows and sign boxes, stone in two bays, a paper thin fin on every
    /// bay line.
    fn side(&mut self, g: &G) {
        let k = self.k;
        let s = if g.b { 1.0 } else { -1.0 };
        let (x, l) = (if g.b { g.x1 } else { g.x0 }, g.gy1 - g.gy0);
        let (ys, fin, mut brk): (Vec<f64>, Vec<f64>, Vec<f64>);
        if k.sh == 3 {
            ys = (0..k.ny * 4 + 1).map(|j| k.r0 + j as f64 * k.cy / 4.0).filter(|y| g.gy0 + 0.5 < *y && *y < g.gy1 - 0.5).collect();
            fin = (0..k.ny).map(|j| k.r0 + (j as f64 + 0.5) * k.cy).filter(|y| g.gy0 + 0.2 < *y && *y < g.gy1 + 0.01).collect();
            brk = vec![];
            for j in 0..k.ny {
                let (y0, y1) = (k.r0 + j as f64 * k.cy + GAP / 2.0, k.r0 + (j + 1) as f64 * k.cy - GAP / 2.0);
                let h = (y1 - y0) / 2.0;
                let [x0, _, x1, _, _] = k.cell(if g.b { k.nx - 1 } else { 0 }, j);
                let w = (2.0 * x - x0 - x1).abs() / (x1 - x0) * h;
                brk.extend([y0, y0 + h - w, y0 + h, y0 + h + w, y1]);
            }
        } else if k.sh == 2 && g.b {
            let mut v = vec![g.gy0];
            v.extend((0..=k.mp).map(|q| g.ry0 + q as f64 * k.pp).filter(|y| g.gy0 + 0.1 < *y && *y < g.gy1 - 0.4));
            v.push(g.gy1);
            fin = v;
            ys = (0..=2 * k.mp).map(|q| g.ry0 + q as f64 * k.pp / 2.0).filter(|y| g.gy0 + 0.5 < *y && *y < g.gy1 - 0.4).collect();
            brk = vec![];
        } else {
            let q = py(l / 3.9).max(2.0) as usize;
            fin = (0..=q).map(|i| if i == q { g.gy1 } else { g.gy0 + l * i as f64 / q as f64 }).collect();
            ys = (1..2 * q).map(|i| g.gy0 + l * i as f64 / (2 * q) as f64).collect();
            brk = if k.sh == 2 { vec![k.yg - k.ha * 1f64.min(tri(k.fx(x))), k.yg, k.yv + 0.3] } else { vec![] };
        }
        let run = |yy0: f64| -> (V2, V2, Vec<f64>, Vec<f64>) {
            let mut y = vec![yy0];
            y.extend(ys.iter().copied().filter(|y| *y > yy0 + 0.5));
            y.push(g.gy1);
            if g.b { ([x, yy0], [x, g.gy1], y.iter().map(|y| y - yy0).collect(), brk.iter().map(|y| y - yy0).collect()) }
            else { ([x, g.gy1], [x, yy0], y.iter().rev().map(|y| g.gy1 - y).collect(), brk.iter().map(|y| g.gy1 - y).collect()) }
        };
        let along = |y: f64, from: f64| if g.b { y - from } else { g.gy1 - y };
        let (a, b, _, _) = run(g.gy0);
        let fr = frame(a, b);
        let mut by = vec![g.gy0];
        by.extend(&fin);
        by.push(g.gy1);
        let by: Vec<(f64, f64)> = sorted(by).windows(2).map(|w| (w[0], w[1])).collect();
        let mut kind = kinds(by.iter().filter(|b| b.1 - b.0 >= 2.7).count()).into_iter();
        let (mut segs, mut dry) = (vec![], vec![]);
        for &(y0, y1) in &by {
            let kd = if y1 - y0 >= 2.7 { kind.next().unwrap_or('g') } else { 'g' };
            let m = (y0 + y1) / 2.0;
            let t = |y: f64| along(y, g.gy0);
            if kd == 'r' {
                segs.push((y0, y1, 'r'));
                dry.push((m - 1.5, m + 1.5));
                self.canopy(&fr, t(m), 3f64.min(y1 - y0 - 0.5), 0.95f64.min(k.sx - 0.05));
            } else {
                let q = py((y1 - y0) / 1.9).max(1.0) as usize;
                for i in 0..q { segs.push((y0 + (y1 - y0) * i as f64 / q as f64, y0 + (y1 - y0) * (i + 1) as f64 / q as f64, if kd == 's' { 's' } else if i % 2 == 0 { 'g' } else { 'w' })) }
                if kd != 's' && y1 - y0 > 1.4 { let e = two(t(y0 + 0.22), t(y1 - 0.22)); self.sign("Accent", &fr, e.0, e.1) }
            }
        }
        let mut segs: Vec<(f64, f64, char)> = segs.into_iter().map(|(y0, y1, c)| { let e = two(along(y0, g.gy0), along(y1, g.gy0)); (e.0, e.1, c) }).collect();
        segs.sort_by(|a, b| a.0.total_cmp(&b.0));
        self.low(a, b, &segs);
        let u0 = if k.nf > 1 { g.gu } else { g.gy0 };
        let (a, b, mk, br) = run(u0);
        self.up(a, b, &mk, &|x, y| k.u(g.b, x, y), &br, None, false);
        if k.sh == 2 || k.nf > 1 { // louvres over every second bay
            let z0 = if k.nf == 1 { ZT } else { k.h1 - FL + 0.9 };
            for &(b0, b1) in by.iter().step_by(2) {
                let mut cut = vec![b0];
                cut.extend(ys.iter().copied().filter(|y| b0 + 0.3 < *y && *y < b1 - 0.3));
                cut.push(b1);
                for w in cut.windows(2) { let e = two(along(w[0], u0), along(w[1], u0)); self.slats(a, b, e.0, e.1, z0, k.u(g.b, x, w[0] + 0.01).min(k.u(g.b, x, w[1] - 0.01))) }
            }
        }
        let xe = if g.b { k.x1 - 0.32 } else { k.x0 + 0.32 };
        for &y in &fin { // fin: foot on a small plinth, widening up to the roof edge
            let (zt, ze) = (k.u(g.b, x + s * 0.05, y), k.u(g.b, xe, y));
            let (y, t) = (cl(y, g.gy0 + 0.09, g.gy1 - 0.09).min(g.gy1 - 0.09), 0.09);
            let mut q = [[x, P0 + 0.3], [x + s * 0.36, P0 + 0.3], [xe, ze + 0.03], [x, zt + 0.03]];
            let (e0, e1) = (q[1], q[2]);
            if !g.b { q.reverse() }
            self.m.poly("Trim", &q.map(|p| [p[0], y - t, p[1]]));
            q.reverse();
            self.m.poly("Trim", &q.map(|p| [p[0], y + t, p[1]]));
            let (ya, yb) = if g.b { (y - t, y + t) } else { (y + t, y - t) };
            self.m.quad("Trim", [e0[0], ya, e0[1]], [e0[0], yb, e0[1]], [e1[0], yb, e1[1]], [e1[0], ya, e1[1]]);
            let (xa, xb) = two(x + s * 0.02, x + s * 0.50);
            self.bx("Stone", xa, y - 0.2, P0, xb, y + 0.2, P0 + 0.3, "b");
        }
        let (xa, xb) = two(x + s * 0.72f64.min(k.sx - 0.46), x + s * 1.22f64.min(k.sx - 0.03));
        let mut ff = fin.clone();
        ff.sort_by(|a, b| a.total_cmp(b));
        for w in ff.windows(2) {
            let (y0, y1) = (w[0], w[1]);
            if !dry.iter().any(|q| q.0 < y1 - 0.45 && q.1 > y0 + 0.45) { self.planter(xa, y0 + 0.45, xb, y1 - 0.45, 0.38, 0.86, 0.5) }
        }
        for q in 1..k.nf { let z = q as f64 * FL; let (xa, xb) = two(x, x + s * 0.62); self.bx("Trim", xa, g.gu, z - 0.22, xb, g.gy1, z + 0.04, "") }
    }
    /// Front and back of one glass box. Returns its shops, the spans kept free for doors, and the diner's counter window.
    fn fronts(&mut self, g: &G, shops: &mut Vec<Shop>, doors: &mut Vec<(bool, f64, f64)>, hatch: &mut Option<(f64, f64)>) {
        let k = self.k;
        let s = k.spans(g, false);
        let mut full: Vec<usize> = (0..s.len()).filter(|&i| s[i].1 - s[i].0 >= 2.6).collect();
        if full.is_empty() { let mut b = 0; for i in 1..s.len() { if s[i].1 - s[i].0 > s[b].1 - s[b].0 { b = i } } full.push(b) }
        let mut counter: Vec<usize> = vec![];
        let want: Vec<usize> = if !g.b || k.gr == 3 { vec![full[full.len() / 2]] }
            else if k.gr == 1 { full.iter().step_by(2).copied().collect() }
            else if full.len() < 2 { counter = (0..s.len()).filter(|&i| s[i].1 - s[i].0 > 1.0).collect(); vec![] }
            else { counter = (0..full[1]).collect(); vec![full[1]] };
        if let (Some(a), Some(b)) = (counter.first(), counter.last()) { *hatch = Some((s[*a].0, s[*b].1)) }
        let mut segs = vec![];
        for (i, &(q0, q1)) in s.iter().enumerate() {
            let c = if want.contains(&i) { 'd' } else if counter.contains(&i) { 'c' } else if q1 - q0 > 1.0 { 'w' } else { 'g' };
            segs.push((q0 - g.x0, q1 - g.x0, c));
            shops.push(Shop { g: *g, q0, q1, k: c });
            if c == 'd' { let m = (q0 + q1) / 2.0; doors.push((g.b, m - 1.3, m + 1.3)) }
        }
        self.low([g.x0, g.gy0], [g.x1, g.gy0], &segs);
        let yy = if k.nf > 1 { g.gu } else { g.gy0 };
        let (x, br) = k.fmarks(g, yy);
        let mk: Vec<f64> = x.iter().map(|x| x - g.x0).collect();
        let br: Vec<f64> = br.iter().map(|x| x - g.x0).collect();
        let (a, b) = ([g.x0, yy], [g.x1, yy]);
        self.up(a, b, &mk, &|x, y| k.u(g.b, x, y), &br, None, false);
        if k.sh == 2 && g.b {
            for i in (0..x.len() - 1).step_by(4) { for t in i + 1..(i + 3).min(x.len() - 1) {
                self.slats(a, b, x[t] - g.x0, x[t + 1] - g.x0, if k.nf == 1 { ZT } else { k.h1 - FL + 0.9 }, k.u(true, x[t], yy).min(k.u(true, x[t + 1], yy)));
            } }
        }
        let mut s = k.spans(g, true);
        s.reverse();
        let (x, br) = k.fmarks(g, g.gy1);
        let mk: Vec<f64> = x.iter().rev().map(|x| g.x1 - x).collect();
        let br: Vec<f64> = br.iter().map(|x| g.x1 - x).collect();
        let (a, b) = ([g.x1, g.gy1], [g.x0, g.gy1]);
        let fr = frame(a, b);
        let (mut segs, dr) = (vec![], s.len() / 2);
        for (i, &(q0, q1)) in s.iter().enumerate() {
            let (s0, s1) = (g.x1 - q1, g.x1 - q0);
            if i == dr { segs.push((s0, s1, 'd')); self.canopy(&fr, (s0 + s1) / 2.0, 3f64.min(s1 - s0), 0.8) }
            else if (i + dr) % 2 == 1 && s1 - s0 > 1.0 {
                let m = (s0 + s1) / 2.0;
                let w = if s1 - s0 > 2.0 { 'w' } else { 'g' };
                segs.extend(if i > 0 { [(s0, m, w), (m, s1, 'g')] } else { [(s0, m, 'g'), (m, s1, w)] }); // (no window box in the corner, where the long side has one)
                self.sign("Accent", &fr, s0 + 0.15, s1 - 0.15);
            } else { segs.push((s0, s1, 's')) }
        }
        self.low(a, b, &segs);
        self.up(a, b, &mk, &|x, y| k.u(g.b, x, y), &br, None, false);
        // thin floor edges and the street balcony
        let (ea, eb) = if g.b { (0.0, 0.62) } else { (0.62, 0.0) };
        for q in 1..k.nf {
            let (z, yb) = (q as f64 * FL, g.gu - 1.15);
            self.bx("Trim", g.x0 - ea, yb, z - 0.22, g.x1 + eb, g.gu.max(g.gy0 + 0.2), z + 0.04, "");
            self.bx("Trim", g.x0 - ea, g.gy1, z - 0.22, g.x1 + eb, g.gy1 + self.m.pick(0.5, 0.5, 0.56), z + 0.04, "");
            let mut x = k.fmarks(g, g.gu).0;
            let (xa, xb) = (g.x0 + if g.b { 0.0 } else { -0.5 }, g.x1 + if g.b { 0.5 } else { 0.0 });
            let e = x.len() - 1;
            (x[0], x[e]) = (xa, xb);
            for (i, w) in x.windows(2).enumerate() {
                self.bx(["Accent", "Roof", "Board", "Roof"][i % 4], w[0] + 0.07, yb + 0.08, z + 0.14, w[1] - 0.07, yb + 0.14, z + 0.86, "");
                self.bx("Trim", w[0] - 0.03, yb + 0.07, z + 0.04, w[0] + 0.03, yb + 0.15, z + 1.0, "b");
            }
            self.bx("Trim", xb - 0.03, yb + 0.07, z + 0.04, xb + 0.03, yb + 0.15, z + 1.0, "b");
            self.bx("Wood", xa - 0.05, yb + 0.05, z + 1.0, xb + 0.05, yb + 0.17, z + 1.07, "");
            let xe = if g.b { xb } else { xa };
            self.bx("Board", xe - 0.03, yb + 0.2, z + 0.14, xe + 0.03, g.gu, z + 0.86, "");
            self.bx("Wood", xe - 0.06, yb + 0.1, z + 1.0, xe + 0.06, g.gu, z + 1.07, "");
        }
    }
    /// Paving to the lot line, zigzag like the roof edge.
    fn ground(&mut self) {
        let k = self.k;
        self.bx("Paving", k.x0, k.y0, 0.0, k.x1, k.y1, P0, "b");
        let hp = if k.sh != 3 { k.p / 2.0 } else { k.c / 4.0 };
        for &(y, h, t) in &[(k.y0 + 0.15, 0.95, 0.5), (k.y0 + 1.25, 0.95, 0.22)][..self.m.pick(2, 2, 1)] {
            for i in 0..py(k.w / hp) as usize {
                let (xa, xb, z) = (k.x0 + i as f64 * hp, k.x0 + (i + 1) as f64 * hp, P0 + 0.02);
                let (ya, yb) = if i % 2 == 0 { (y, y + h) } else { (y + h, y) };
                self.m.quad("Paving2", [xa, ya, z], [xb, yb, z], [xb, yb + t, z], [xa, ya + t, z]);
            }
        }
    }
    /// The heavy wall, from the front lot line to the back one.
    fn spine(&mut self) {
        let k = self.k;
        let (a, b) = (&k.a, &k.b);
        let (w0, w1, x0, x1) = (k.y0 + 0.35, k.y1 - 0.35, k.xs - TW / 2.0, k.xs + TW / 2.0);
        let hs = if k.nf > 1 { 0.78 } else if k.sh == 1 { 0.62 } else { 0.72 };
        self.rubble([x0, a.gy0 + 0.1], [x0, w0], P0, k.zw, hs);
        self.rubble([x0, w0], [x1, w0], P0, k.zw, hs);
        self.rubble([x1, w0], [x1, b.gy0 + 0.1], P0, k.zw, hs);
        self.rubble([x1, w1], [x0, w1], P0, k.zw, hs);
        self.rubble([x1, b.gy1 - 0.1], [x1, w1], P0, k.zw, hs);
        if a.gy1 < w1 - 0.2 { self.rubble([x0, w1], [x0, a.gy1 - 0.1], P0, k.zw, hs) }
        if k.sh == 1 { self.rubble([x1, b.gy0], [x1, b.gy1], k.zb + k.rise - 0.35, k.zw, 0.62) }
        else if k.sh == 3 {
            self.rubble([x1, b.gy0], [x1, b.gy1], k.h1 + 0.5, k.zw, 0.8);
            self.rubble([x0, a.gy1], [x0, a.gy0], k.za + 2.0 * STEP + DM - 0.15, k.zw, 0.8);
        } else { // the wall runs up through the roofs; all three wings stop against it
            self.rubble([x1, b.gy0], [x1, b.gy1], k.ze, k.zw, 0.8);
            self.rubble([x0, a.gy1], [x0, a.gy0], k.za, k.zw, 0.8);
        }
        self.bx("Stone", x0 - 0.16, w0 - 0.16, k.zw, x1 + 0.16, w1 + 0.16, k.zw + 0.13, "");
        if k.sh == 1 { // glass between the wall top and the roof over it: the roof floats
            self.up([k.xs, a.gy0], [k.xs, a.gy1], &even(a.gy1 - a.gy0, 2.0), &|x, y| k.u(false, x, y), &[], Some(k.zw + 0.1), true);
        }
    }
}

// ------------------------------------------------------------------------------------------------ the roof
impl F<'_> {
    fn roof_folds(&mut self) {
        let k = self.k;
        let (p, rise, rake, b) = (k.p, k.rise, k.rake, k.b);
        let kw = (k.na + ((k.n - k.na) / 2).max(1)).min(k.n - 1);
        let ql = py((b.gy1 - b.gy0) / 3.9).max(2.0);
        let bl = (b.gy1 - b.gy0) / ql;
        let kb = if ql > 2.0 { (ql - 2.0).max(1.0) } else { ql - 1.0 };
        let wy0 = b.gy0 + kb * bl + 0.1;
        let wy1 = wy0 + 3.6f64.min(bl) - 0.2;
        for (g, i0, i1, zv) in [(k.a, 0, k.na, k.za), (k.b, k.na, k.n, k.zb)] {
            for i in i0..i1 {
                let (mut xa, xm, mut xb) = (k.x0 + i as f64 * p, k.x0 + (i as f64 + 0.5) * p, k.x0 + (i + 1) as f64 * p);
                let (yy0, yy1) = (g.ry0, g.ry1);
                let top = if (i + k.n - k.na) % 2 == k.n % 2 { "Roof" } else { "Roof2" };
                if i == 0 { xa += 0.02 }
                if i == k.n - 1 { xb -= 0.02 }
                let w = 0.42;
                let b1 = [w, 0.0, w, if i == 0 { w } else { 0.0 }];
                let b2 = [w, if i == k.n - 1 { w } else { 0.0 }, w, 0.0];
                self.plate([[xa, yy0, zv + rise], [xm, yy0 + rake, zv], [xm, yy1 - rake, zv], [xa, yy1, zv + rise]], top, b1, if i == i0 { &[0, 2, 3] } else { &[0, 2] });
                self.plate([[xm, yy0 + rake, zv], [xb, yy0, zv + rise], [xb, yy1, zv + rise], [xm, yy1 - rake, zv]], top, b2, if i == i1 - 1 { &[0, 2, 1] } else { &[0, 2] });
                // painted gutter in the valley, cap on the ridge
                let (zt, gw) = (zv + T, 0.24);
                let zz = zt + gw * rise / (p / 2.0) + 0.02;
                let (ya, yb) = (yy0 + rake - 0.2, yy1 - rake + 0.2);
                self.m.quad("Valley", [xm - gw, ya, zz], [xm + gw, ya, zz], [xm + gw, yb, zz], [xm - gw, yb, zz]);
                if self.m.near() { self.m.poly("Valley", &[[xm, ya, zt - 0.02], [xm + gw, ya, zz], [xm - gw, ya, zz]]);
                self.m.poly("Valley", &[[xm, yb, zt - 0.02], [xm - gw, yb, zz], [xm + gw, yb, zz]]) }
                if i > i0 && self.m.mid() { self.bx("Trim", xa - 0.11, yy0 + 0.02, zt + rise - 0.06, xa + 0.11, yy1 - 0.02, zt + rise + 0.07, "b") }
                else if i > i0 { let z = zt + rise + 0.03; self.m.quad("Trim", [xa - 0.11, yy0, z], [xa + 0.11, yy0, z], [xa + 0.11, yy1, z], [xa - 0.11, yy1, z]) }
                if (i as i64 - kw as i64).rem_euclid(2) == 1 || i1 - i0 == 1 { // roof lights on the shaded side of every second fold, on the side bay lines
                    let xd = xa + (xm - xa) * 0.46;
                    let q = py((g.gy1 - g.gy0) / 3.9).max(1.0) as usize;
                    let lb = (g.gy1 - g.gy0) / q as f64;
                    for j in (0..q).step_by(2) {
                        let y = g.gy0 + (j as f64 + 0.5) * lb;
                        if !(i == kw && wy0 - 2.0 < y && y < wy1 + 2.0) { self.slot([xd, y, zv + rise * (xm - xd) / (p / 2.0) + T], [0.0, 1.0, 0.0], [rise, 0.0, p / 2.0], 3f64.min(lb * 0.78)) }
                    }
                }
                if i == kw { // the plant lies in one valley: the folds are its walls, two louvred gates close it, level with the ridges
                    let h = 0.48;
                    let (e, zd) = (p / 2.0 * h / rise, zt + h);
                    self.m.quad("Trim", [xm - e, wy0, zd], [xm + e, wy0, zd], [xm + e, wy1, zd], [xm - e, wy1, zd]);
                    let ly = (wy1 - wy0) / 2.0;
                    for q in 0..2 { self.unit(xm, wy0 + ly * (q as f64 + 0.5), zd, 1.25f64.min(2.0 * e - 0.1), ly - 0.75f64.min(ly * 0.35), 0.62) }
                    for y in [wy0, wy1] {
                        if self.m.mid() { self.bx("Trim", xm - p / 2.0 + 0.1, y - 0.13, zt + rise - 0.10, xm + p / 2.0 - 0.1, y + 0.13, zt + rise + 0.10, "") } // its rail
                        if !self.m.near() { // as one sheet, both sides of it
                            let (hw, z0) = (p / 2.0, zt + 0.1);
                            let (a, b, c) = ([xm, y, z0], [xm + hw, y, z0 + rise], [xm - hw, y, z0 + rise]);
                            self.m.poly("Louvre", &[a, b, c]);
                            self.m.poly("Louvre", &[a, c, b]);
                            continue
                        }
                        let mut zz = 0.20;
                        while zz + 0.2 < rise - 0.10 { let hw = p / 2.0 * zz / rise; self.bx("Trim", xm - hw, y - 0.05, zt + zz, xm + hw, y + 0.05, zt + zz + 0.19, ""); zz += 0.27 }
                    }
                }
            }
        }
        // the higher roof reaches over the stone wall
        let (a, xs, z) = (k.a, k.xs, k.za + rise);
        self.thin(&[[xs, a.ry0, z], [xs + 0.62, a.ry0, z], [xs + 0.62, a.ry1, z], [xs, a.ry1, z]], "Roof", &[0, 1, 2]);
    }
    /// A sunk metal trough where the pleats end: along the spine (`east`) or across the low wing.
    #[allow(clippy::too_many_arguments)]
    fn gutter(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, zu: f64, east: bool) {
        let (zt, zh) = (zu + T - 0.13, zu + T);
        self.m.quad("Valley", [x0, y0, zt], [x1, y0, zt], [x1, y1, zt], [x0, y1, zt]);
        if self.m.near() { self.m.quad("Soffit", [x0, y1, zu], [x1, y1, zu], [x1, y0, zu], [x0, y0, zu]) }
        if east {
            self.m.quad("Valley", [x1, y1, zt], [x1, y0, zt], [x1, y0, zh], [x1, y1, zh]);
            self.m.quad("Trim", [x0, y0, zu], [x1, y0, zu], [x1, y0, zh], [x0, y0, zh]);
            self.m.quad("Trim", [x1, y1, zu], [x0, y1, zu], [x0, y1, zh], [x1, y1, zh]);
            self.m.quad("Valley", [x1, y0, zt], [x0, y0, zt], [x0, y0, zh], [x1, y0, zh]);
            self.m.quad("Valley", [x0, y1, zt], [x1, y1, zt], [x1, y1, zh], [x0, y1, zh]);
        } else {
            self.m.quad("Valley", [x1, y0, zt], [x0, y0, zt], [x0, y0, zh], [x1, y0, zh]);
            self.m.quad("Trim", [x0, y1, zu], [x0, y0, zu], [x0, y0, zh], [x0, y1, zh]);
            self.m.quad("Valley", [x0, y0, zt], [x0, y1, zt], [x0, y1, zh], [x0, y0, zh]);
        }
    }
    fn roof_wings(&mut self) {
        let k = self.k;
        let (a, b, bd) = (k.a, k.b, 0.42);
        let x0 = k.xs - TW / 2.0;
        // the big wing: pleats from the high street eave down to a gutter along the spine
        let kp = if k.mp >= 4 { k.mp - 2 } else { k.mp - 1 };
        for q in 0..2 * k.mp {
            let (y0, y1, rises) = (b.ry0 + q as f64 * k.pp / 2.0, b.ry0 + (q + 1) as f64 * k.pp / 2.0, q % 2 == 0);
            let top = if (q / 2) % 2 == 1 { "Roof2" } else { "Roof" };
            let (h0, h1) = if rises { (0.0, k.db) } else { (k.db, 0.0) };
            let (xh, zh, zz) = (k.xg + k.hb, k.bb(k.xg + k.hb), k.bb(k.xe));
            let (first, last) = (q == 0, q == 2 * k.mp - 1);
            self.plate([[xh, y0, zh + h0], [k.xe, y0, zz + h0], [k.xe, y1, zz + h1], [xh, y1, zh + h1]], top, [if first { bd } else { 0.0 }, bd, if last { bd } else { 0.0 }, 0.0], if first { &[1, 0] } else if last { &[1, 2] } else { &[1] });
            let (a0, a1, b0, b1) = ([k.xg, y0, k.ze], [k.xg, y1, k.ze], [xh, y0, zh + h0], [xh, y1, zh + h1]);
            if rises { self.thin(&[a0, b0, b1], top, if first { &[0] } else { &[] }); self.thin(&[a0, b1, a1], top, &[]) }
            else { self.thin(&[a0, b0, a1], top, &[]); self.thin(&[b0, b1, a1], top, if last { &[1] } else { &[] }) }
            if q % 4 == 3 && q / 2 != kp {
                let l = k.xe - k.xg - k.hb;
                let n = ((l / 7.5) as i64).max(1);
                let (sl, sy) = (k.re / (k.x1 - k.xg), -k.db / (k.pp / 2.0));
                for t in 0..n { let x = xh + l * (t as f64 + 0.5) / n as f64 - 0.1; self.slot([x, (y0 + y1) / 2.0, k.bb(x) + k.db / 2.0 + T], [1.0, 0.0, sl], [-sl, -sy, 1.0], 3.2f64.min(l * 0.6)) }
            }
        }
        self.gutter(k.gx - 0.03, b.ry0, k.xg, b.ry1, k.ze, true);
        self.gutter(k.x0 + 0.02, k.yg, x0 + 0.03, k.yv + 0.34, k.za, false);
        // the small wing falls from the court to its own gutter; the back wing is lifted over a strip of glass
        for i in 0..2 * k.na {
            let (xa, xb) = ((k.x0 + i as f64 * k.p / 2.0).max(k.x0 + 0.02), (k.x0 + (i + 1) as f64 * k.p / 2.0).min(x0 + 0.03));
            let top = if (i / 2) % 2 == 1 { "Roof2" } else { "Roof" };
            let f = |x: f64| { let t = k.fx(x); let r = t.rem_euclid(1.0); if 1e-6 < r && r < 1.0 - 1e-6 { k.da * tri(t) } else { 0.0 } };
            let (h0, h1, y0, ye) = (f(xa), f(xb), a.ry0, k.yg - k.ha);
            let (zf, ze) = (k.ba(y0), k.ba(ye));
            let west = if i == 0 { bd } else { 0.0 };
            self.plate([[xa, y0, zf + h0], [xb, y0, zf + h1], [xb, ye, ze + h1], [xa, ye, ze + h0]], top, [bd, 0.0, 0.0, west], if i == 0 { &[0, 3] } else { &[0] });
            let (a0, a1, b0, b1) = ([xa, ye, ze + h0], [xb, ye, ze + h1], [xa, k.yg, k.za], [xb, k.yg, k.za]);
            if i % 2 == 0 { self.thin(&[a0, a1, b0], top, if i == 0 { &[2] } else { &[] }); self.thin(&[a1, b1, b0], top, &[]) }
            else { self.thin(&[a0, a1, b1], top, &[]); self.thin(&[a0, b1, b0], top, &[]) }
            let (z0, z1) = (k.ba2(k.yv), k.ba2(a.ry1));
            self.plate([[xa, k.yv, z0 + h0], [xb, k.yv, z0 + h1], [xb, a.ry1, z1 + h1], [xa, a.ry1, z1 + h0]], top, [bd, 0.0, bd, west], if i == 0 { &[0, 2, 3] } else { &[0, 2] });
            if i % 4 == 1 && (i < 2 * k.na - 1 || k.na == 1) {
                let (xm, s) = ((xa + xb) / 2.0, -(h0 - h1) / (xb - xa));
                let (ym, sl, ll) = ((y0 + ye) / 2.0, -k.ra / (k.yg - a.ry0), 3f64.min((ye - y0) * 0.55));
                if ll > 1.2 { self.slot([xm, ym, k.ba(ym) + (h0 + h1) / 2.0 + T], [0.0, 1.0, sl], [-s, -sl, 1.0], ll) }
                let (ym, sl, ll) = ((k.yv + a.ry1) / 2.0 + 0.2, k.rb / (a.ry1 - k.yv), 3f64.min((a.ry1 - k.yv) * 0.5));
                if ll > 1.2 { self.slot([xm, ym, k.ba2(ym) + (h0 + h1) / 2.0 + T], [0.0, 1.0, sl], [-s, -sl, 1.0], ll) }
            }
        }
        let mut x = vec![0.0];
        x.extend((0..2 * k.na + 1).map(|i| k.x0 + i as f64 * k.p / 2.0).filter(|x| a.x0 + 0.4 < *x && *x < x0 - 0.3).map(|x| x - a.x0));
        x.push(x0 - a.x0);
        self.up([a.x0, k.yv + 0.3], [x0, k.yv + 0.3], &x, &|x, y| k.u(false, x, y), &[], Some(k.za + T - 0.15), true);
        // the plant: two units in the valley against the spine, between two pleat lines
        let y0 = b.ry0 + kp as f64 * k.pp + 0.12;
        let (xa, xb) = (k.gx + 0.20, k.gx + 2.55f64.min((k.x1 - k.gx) * 0.45));
        let zd = k.bb(xb) + T + 0.10;
        self.well(xa, y0, xb, y0 + (k.pp - 0.24).min(3.7), k.ze + T - 0.1, zd, zd + 1.0, 3);
    }
    /// a thin sheet that closes a joint of the roof, pale from below too
    fn strip(&mut self, m: &str, q: [V3; 4]) {
        self.m.quad(m, q[0], q[1], q[2], q[3]);
        if self.m.near() { let l = q.map(|p| sub(p, [0.0, 0.0, 0.05])); self.m.quad("Soffit", l[3], l[2], l[1], l[0]) }
    }
    fn roof_umbrellas(&mut self) {
        let k = self.k;
        let (a, b, nx, ny, na3) = (k.a, k.b, k.nx, k.ny, k.na3);
        for i in 0..nx { for j in 0..ny {
            if i < na3 && j == 0 { continue }
            let c4 = k.cell(i, j);
            let [mut x0, mut y0, mut x1, mut y1, z] = c4;
            if self.m.l == 2 { // far off the joints close: each umbrella reaches its neighbours
                if i == na3 { x0 = k.xs + TW / 2.0 - 0.02 } else if i > 0 { x0 -= GAP / 2.0 }
                if i + 1 < nx && i + 1 != na3 { x1 += GAP / 2.0 }
                y0 -= GAP / 2.0;
                if j + 1 < ny { y1 += GAP / 2.0 + if k.lev(i, j + 1) > k.lev(i, j) { 0.32 } else { 0.0 } } // on under a raised rim
            }
            let (xm, ym) = ((x0 + x1) / 2.0, (y0 + y1) / 2.0);
            if (i, j) == k.well { self.well(x0 + 0.1, y0 + 0.1, x1 - 0.1, y1 - 0.1, z - 0.2, z + 0.35, z + DC + T + 0.35, 9);
                let (e, zt) = (GAP / 2.0 + 0.02, z + 0.33); // its floor runs on under the rims of its neighbours
                self.strip("Trim", [[x0 - e, y0 - e, zt], [x1 + e, y0 - e, zt], [x1 + e, y1 + e, zt], [x0 - e, y1 + e, zt]]);
                continue
            }
            let rg = [[x0, y0], [xm, y0], [x1, y0], [x1, ym], [x1, y1], [xm, y1], [x0, y1], [x0, ym]];
            let top = match ((i + j) % 2 == 1, self.m.l == 2) { (true, false) => "Roof2", (false, false) => "Roof", (true, _) => "Dish2", _ => "Dish" }; // (far off with their pale rims in the colour)
            let outer = [j == if i < na3 { 1 } else { 0 }, i == nx - 1, j == ny - 1, i == 0];
            let p3 = |q: V2| at(q, k.cu(i, j, q[0], q[1]));
            for s in 0..8 {
                let q = [p3([xm, ym]), p3(rg[s]), p3(rg[(s + 1) % 8])];
                if !outer[s / 2] { self.thin(&q, top, if self.m.mid() { &[1] } else { &[] }); continue }
                let f = 1.0 - 0.42 / if s / 2 % 2 == 0 { (y1 - y0) / 2.0 } else { (x1 - x0) / 2.0 };
                let up = |v: V3| add(v, [0.0, 0.0, T]);
                let (a1, b1) = (lerp(q[0], q[1], f), lerp(q[0], q[2], f));
                self.m.poly(top, &[up(q[0]), up(a1), up(b1)]);
                self.m.quad("Edge", up(a1), up(q[1]), up(q[2]), up(b1));
                if self.m.near() { self.m.poly("Soffit", &[q[2], q[1], q[0]]) }
                self.m.quad("Trim", q[1], q[2], up(q[2]), up(q[1]));
            }
            if k.well.0 == NONE && (i, j) == (0, ny - 1) {
                let (u, v) = (1.35f64.min((x1 - x0) * 0.27), 1.35f64.min((y1 - y0) * 0.27));
                self.well(xm - u, ym - v, xm + u, ym + v, z + T + 0.02, z + T + 0.5, z + T + DC + 0.1, 9);
            } else if self.m.mid() {
                self.disc("Trim", xm, ym, z + T - 0.03, z + T + 0.18, 0.42, 8, 0.36, true);
                self.disc("Shop", xm, ym, z + T + 0.18, z + T + 0.19, 0.27, 8, 0.27, true);
            }
            // glass under a raised rim
            let (gx0, gx1, gy0, gy1) = if i < na3 { (a.x0, a.x1, a.gy0, a.gy1) } else { (b.x0, b.x1, b.gy0, b.gy1) };
            for (di, dj, s, t) in [(0i64, -1i64, [x0 + 0.3, y0 + 0.3], [x1 - 0.3, y0 + 0.3]), (1, 0, [x1 - 0.3, y0 + 0.3], [x1 - 0.3, y1 - 0.3]), (0, 1, [x1 - 0.3, y1 - 0.3], [x0 + 0.3, y1 - 0.3]), (-1, 0, [x0 + 0.3, y1 - 0.3], [x0 + 0.3, y0 + 0.3])] {
                let (qi, qj) = (i as i64 + di, j as i64 + dj);
                if qi < 0 || qj < 0 || qi >= nx as i64 || qj >= ny as i64 { continue }
                let (qi, qj) = (qi as usize, qj as usize);
                if k.lev(qi, qj) >= k.lev(i, j) || (i == na3 - 1 && qi == na3) { continue }
                let (mut s, mut t) = (s, t);
                if dj == -1 { // on under the joints to the next umbrella, to the stone wall at the end
                    s[0] = if i == na3 { b.x0 } else { x0 - GAP / 2.0 };
                    if i + 1 < nx { t[0] = x1 + GAP / 2.0 }
                }
                let clip = |t: V2| [t[0].max(gx0).min(gx1), t[1].max(gy0).min(gy1)];
                let (s, t) = (clip(s), clip(t));
                let l = (t[0] - s[0]).hypot(t[1] - s[1]);
                if l > 0.5 { self.up(s, t, &[0.0, l / 2.0, l], &|x, y| k.cu(i, j, x, y), &[], Some(k.cell(qi, qj)[4] + DM + 0.1), true) }
            }
        } }
        if self.m.l == 2 { return }
        // every joint is closed by a pale strip just under the rims
        for (i0, i1, j0) in [(0, na3, 1), (na3, nx, 0)] {
            for i in i0 + 1..i1 { for j in j0..ny {
                let (xl, xr) = (k.cell(i - 1, j)[2], k.cell(i, j)[0]);
                let [_, y0, _, y1, z] = k.cell(i, j);
                let z = z + T - 0.10;
                let q = [(y0, z + DC), ((y0 + y1) / 2.0, z + DM), (y1, z + DC)];
                for w in q.windows(2) {
                    let ((ya, za), (yb, zb)) = (w[0], w[1]);
                    self.strip("Seam", [[xl, ya, za], [xr, ya, za], [xr, yb, zb], [xl, yb, zb]]);
                }
            } }
            for j in j0 + 1..ny {
                for i in i0..i1 {
                    let (ya, mut yb) = (k.cell(i, j - 1)[3], k.cell(i, j)[1]);
                    let [x0, _, x1, _, _] = k.cell(i, j);
                    let zl = k.cell(i, j - 1)[4].min(k.cell(i, j)[4]) + T - 0.10;
                    if k.lev(i, j) > k.lev(i, j - 1) { yb += 0.32 }
                    let xm = (x0 + x1) / 2.0;
                    self.strip("Seam", [[x0, ya, zl + DC], [xm, ya, zl + DM], [xm, yb, zl + DM], [x0, yb, zl + DC]]);
                    self.strip("Seam", [[xm, ya, zl + DM], [x1, ya, zl + DC], [x1, yb, zl + DC], [xm, yb, zl + DM]]);
                    if i + 1 < i1 { let x2 = k.cell(i + 1, j)[0]; self.strip("Seam", [[x1, ya, zl + DC], [x2, ya, zl + DC], [x2, yb, zl + DC], [x1, yb, zl + DC]]) }
                }
            }
        }
        for j in 0..ny { // flashing in the wall colour from the spine to the lower roof, front to back
            let [xr, y0, _, y1, z] = k.cell(na3, j);
            let (xl, z, ym) = (k.xs + TW / 2.0 - 0.02, z + T - 0.05, (y0 + y1) / 2.0);
            self.strip("Stone", [[xl, y0, z + DC], [xr, y0, z + DC], [xr, ym, z + DM], [xl, ym, z + DM]]);
            self.strip("Stone", [[xl, ym, z + DM], [xr, ym, z + DM], [xr, y1, z + DC], [xl, y1, z + DC]]);
            if j + 1 < ny { let y2 = y1 + GAP + if k.lev(na3, j + 1) > k.lev(na3, j) { 0.3 } else { 0.0 }; self.strip("Stone", [[xl, y1, z + DC], [xr, y1, z + DC], [xr, y2, z + DC], [xl, y2, z + DC]]) }
        }
    }
    /// The legs that hold the street roof: a V under every fold, a mushroom under every umbrella. Returns where they stand.
    fn columns(&mut self) -> Vec<V2> {
        let k = self.k;
        let v: Vec<V2> = if k.sh == 3 { (k.na3..k.nx).map(|i| [k.x0 + (i as f64 + 0.5) * k.c, k.r0 + 0.5 * k.cy]).collect() }
            else { (k.na..k.n).map(|i| [k.x0 + (i as f64 + 0.5) * k.p, k.b.ry0 + k.rake + 0.45]).collect() };
        for &[x, y] in &v {
            if k.sh == 3 {
                let zt = k.u(true, x, y);
                if self.m.l == 2 { self.m.loft("Trim", &ngon(x, y, 0.27, 4, 0.0), &ngon(x, y, 0.40, 4, 0.0), P0, zt); continue }
                self.disc("Stone", x, y, P0, P0 + 0.22, 0.44, 8, 0.44, true);
                for (r0, r1, z0, z1) in [(0.27, 0.17, P0 + 0.22, zt - 1.1), (0.17, 0.30, zt - 1.1, zt - 0.45)] { self.m.loft("Trim", &ngon(x, y, r0, 8, 0.5), &ngon(x, y, r1, 8, 0.5), z0, z1) }
                let (c0, c1) = (ngon(x, y, 0.30, 8, 0.5), ngon(x, y, 0.95, 8, 0.5)); // its head lies close under the dished roof
                for i in 0..8 { let j = (i + 1) % 8; let up = |q: V2| at(q, k.u(true, q[0], q[1]) + 0.06); self.m.quad("Trim", at(c0[i], zt - 0.45), at(c0[j], zt - 0.45), up(c1[j]), up(c1[i])) }
            } else {
                self.bx("Stone", x - 0.34, y - 0.24, P0, x + 0.34, y + 0.24, P0 + 0.26, "b");
                for e in [-1.0, 1.0] { let xt = x + e * 0.30 * k.p; self.bar("Trim", [x + e * 0.14, y, P0 + 0.24], [xt, y, k.u(true, xt, y) + 0.06], 0.27, [0.0, 1.0, 0.0], 0.62, 1.0) }
            }
        }
        v
    }
}

// ------------------------------------------------------------------------------------------------ the pylon
impl F<'_> {
    /// a flat shape seen from the street, q counter-clockwise in (x, z), d = half its thickness
    fn ext(&mut self, m: &str, q: &[V2], d: f64, py: f64) {
        let f: Vec<V3> = q.iter().map(|p| [p[0], py - d, p[1]]).collect();
        let b: Vec<V3> = q.iter().rev().map(|p| [p[0], py + d, p[1]]).collect();
        self.m.poly(m, &f);
        self.m.poly(m, &b);
        for i in 0..q.len() { let (a, b) = (q[i], q[(i + 1) % q.len()]); self.m.quad(m, [a[0], py - d, a[1]], [a[0], py + d, a[1]], [b[0], py + d, b[1]], [b[0], py - d, b[1]]) }
    }
    fn bulbs(&mut self, a: V2, b: V2, d: f64, step: f64, py_: f64) {
        let k = py((b[0] - a[0]).hypot(b[1] - a[1]) / step).max(2.0) as usize;
        self.m.close_up(|m| for i in 0..k { let [x, z] = lerp2(a, b, (i as f64 + 0.5) / k as f64); m.bx("Lit", x - 0.075, py_ - d - 0.09, z - 0.075, x + 0.075, py_ + d + 0.09, z + 0.075, "") });
    }
    #[allow(clippy::too_many_arguments)]
    fn lean(&mut self, m: &str, x0: f64, x1: f64, z0: f64, z1: f64, d: f64, py_: f64) { let s = 0.44 * (z1 - z0); self.ext(m, &[[x0, z0], [x1, z0], [x1 + s, z1], [x0 + s, z1]], d, py_) }
    /// The pylon, with one head for each street level: a row of shops, an arrow, a market crate. Returns where it stands.
    fn pylon(&mut self) -> f64 {
        let k = self.k;
        let (px, yy) = (k.xs - TW / 2.0 - 1.75f64.min((k.xs - k.x0) / 2.0 - 0.1), k.y0 + 1.35);
        let g = cl(k.w.min(k.d) / 18.0, 0.62, 1.0); // a small shop has a small sign
        let (hp, tl) = (k.rtop + 4.3 * g, 1.75f64.min(px - k.x0 - 0.05));
        self.planter(px - 1.15, yy - 0.62, px + 1.15, yy + 0.62, 0.55, 0.6, 0.5);
        for e in [-1.0, 1.0] { self.bx("Trim", px + e * 0.52 - 0.11, yy - 0.30, P0 + 0.3, px + e * 0.52 + 0.11, yy + 0.30, hp - if e < 0.0 { 0.0 } else { 0.75 }, "b") }
        let z = hp - 0.45;
        match k.gr {
            1 => { // a row of shops: four leaning panels, up and down like the folds, over one long pale board
                let (h, w) = (1.75 * g, (2.0 * tl - 0.2) / 4.0);
                for i in 0..4 {
                    let (x, z0) = (px - tl - 0.22 * h + 0.1 + w * i as f64, z - h - if i % 2 == 0 { 0.42 * g } else { 0.0 });
                    self.lean(["Accent", "Board"][i % 2], x + 0.03, x + w - 0.03, z0, z0 + h, if i % 2 == 0 { 0.42 } else { 0.36 }, yy);
                }
                let z1 = z - h - 0.42 * g - 0.14;
                self.lean("Trim", px - tl * 0.9 - 0.15, px + tl * 0.9 - 0.15, z1 - 0.80 * g, z1, 0.36, yy);
                self.bulbs([px - tl * 0.9, z1 - 0.12], [px + tl * 0.9 - 0.1, z1 - 0.12], 0.36, 0.36, yy);
            }
            2 => { // a diner arrow that points at the door, over one leaning board
                let (xh, xe, h) = (px + tl * 0.10, px + tl, 1.12 * g);
                let zm = z - h;
                self.ext("Accent", &[[px - tl, zm - h * 0.5], [xh, zm - h * 0.5], [xh, zm + h * 0.5], [px - tl, zm + h * 0.5]], 0.36, yy);
                self.ext("Accent", &[[xh, zm - h], [xe, zm], [xh, zm + h]], 0.36, yy);
                self.bulbs([xh + 0.14, zm - h * 0.74], [xe - 0.26, zm - 0.02], 0.36, 0.32, yy);
                self.bulbs([xh + 0.14, zm + h * 0.74], [xe - 0.26, zm + 0.02], 0.36, 0.32, yy);
                let z1 = zm - h - 0.12;
                self.lean("Board", px - tl * 0.85 - 0.2, px + tl * 0.85 - 0.2, z1 - 0.95 * g, z1, 0.36, yy);
            }
            _ => { // a market crate full of fruit over one plain board
                let (e, h) = (tl * 0.92, 1.12 * g);
                let (r, z0) = (e * 0.36, z - h - e * 0.36);
                self.ext("Soffit", &[[px - e + 0.1, z0 + 0.05], [px + e - 0.1, z0 + 0.05], [px + e - 0.1, z0 + h - 0.1], [px - e + 0.1, z0 + h - 0.1]], 0.26, yy);
                for i in 0..3 { let (q, t) = (z0 + 0.02 + i as f64 * h * 0.34, 0.05 * i as f64); self.ext("Wood", &[[px - e - t, q], [px + e + t, q], [px + e + t + 0.04, q + h * 0.25], [px - e - t - 0.04, q + h * 0.25]], 0.40, yy) }
                for (i, m) in ["Board", "Green", "Board"].into_iter().enumerate() {
                    let (x, zc) = (px + (i as f64 - 1.0) * e * 0.62, z0 + h - 0.05 + if i == 1 { r * 0.35 } else { 0.06 });
                    self.ext(m, &ngon(x, zc, r, 8, 0.5), if i != 1 { 0.34 } else { 0.32 }, yy);
                }
                let z1 = z0 - 0.12;
                self.ext("Accent", &[[px - tl * 0.95, z1 - 1.05 * g], [px + tl * 0.95, z1 - 1.05 * g], [px + tl * 0.95, z1], [px - tl * 0.95, z1]], 0.36, yy);
                self.bulbs([px - tl * 0.9, z1 - 0.95 * g], [px + tl * 0.9, z1 - 0.95 * g], 0.36, 0.36, yy);
            }
        }
        px
    }
}

// ------------------------------------------------------------------------------------------------ the three street levels
impl F<'_> {
    fn lamp(&mut self, x: f64, y: f64, zt: f64, z: f64) {
        if !self.m.near() { return }
        self.bx("Frame", x - 0.02, y - 0.02, z, x + 0.02, y + 0.02, zt, "bt");
        self.disc("Accent", x, y, z - 0.02, z + 0.32, 0.34, 8, 0.08, true);
        let p: Vec<V3> = ngon(x, y, 0.33, 8, 0.0).iter().rev().map(|q| at(*q, z)).collect();
        self.m.poly("Board", &p);
    }
    /// a lamp under the street roof (or under the floor above)
    fn hang(&mut self, x: f64, y: f64, z: f64) {
        let k = &self.k;
        let zt = if k.nf == 1 || y < k.b.gu - 1.15 { k.u(true, x, y) + 0.05 } else { FL - 0.2 };
        if zt - z < 4.2 { self.lamp(x, y, zt, z) } // (no cords two storeys long)
    }
    fn bench(&mut self, x: f64, y: f64, l: f64) {
        self.bx("Wood", x - l / 2.0, y - 0.23, P0 + 0.36, x + l / 2.0, y + 0.23, P0 + 0.46, "");
        for e in [-1.0, 1.0] { let c = x + e * (l / 2.0 - 0.25); self.bx("Stone", c - 0.09, y - 0.18, P0, c + 0.09, y + 0.18, P0 + 0.36, "b") }
    }
    fn crate_(&mut self, x: f64, y: f64, z: f64, m: &str) {
        let (w, d, h, e) = (0.62, 0.5, 0.2, 0.28);
        let f = |u: f64, v: f64, k: f64| [x + u, y + v, z + k + (v + d / 2.0) * e];
        let a = rect(-w / 2.0, -d / 2.0, w / 2.0, d / 2.0);
        for q in 0..4 { let (p, r) = (a[q], a[(q + 1) % 4]); self.m.quad("Wood", f(p[0], p[1], 0.0), f(r[0], r[1], 0.0), f(r[0], r[1], h), f(p[0], p[1], h)) }
        for i in 0..3 { for j in 0..2 {
            let (cx, cy, r) = ((i as f64 - 1.0) * 0.2, (j as f64 - 0.5) * 0.23, 0.12);
            let k = [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)].map(|(u, v)| f(cx + u * r, cy + v * r, h - 0.03));
            for q in 0..4 { self.m.poly(m, &[k[q], k[(q + 1) % 4], f(cx, cy, h + 0.13)]) }
        } }
    }
    fn stall(&mut self, x: f64, y: f64, w: f64, ms: [&str; 3]) {
        if self.m.l == 2 {
            self.bx("Wood", x - w / 2.0, y - 0.55, P0, x + w / 2.0, y + 0.55, P0 + 0.7, "bkt");
            let (xa, xb, ya, yb, z, zt) = (x - w / 2.0, x + w / 2.0, y - 0.55, y + 0.55, P0 + 0.7, P0 + 1.2);
            self.m.quad("Wood", [xb, yb, P0], [xa, yb, P0], [xa, yb, zt], [xb, yb, zt]);
            self.m.poly("Wood", &[[xb, ya, z], [xb, yb, z], [xb, yb, zt]]);
            self.m.poly("Wood", &[[xa, yb, z], [xa, ya, z], [xa, yb, zt]]);
            return self.m.quad(ms[0], [x - w / 2.0, y - 0.55, P0 + 0.7], [x + w / 2.0, y - 0.55, P0 + 0.7], [x + w / 2.0, y + 0.55, P0 + 1.2], [x - w / 2.0, y + 0.55, P0 + 1.2]);
        }
        self.bx("Wood", x - w / 2.0, y - 0.55, P0 + 0.1, x + w / 2.0, y + 0.55, P0 + 0.62, "b");
        self.bx("Stone", x - w / 2.0 + 0.1, y - 0.48, P0, x + w / 2.0 - 0.1, y + 0.48, P0 + 0.1, "b");
        self.bx("Wood", x - w / 2.0, y, P0 + 0.62, x + w / 2.0, y + 0.55, P0 + 0.92, "b");
        if !self.m.near() { // the fruit as one block
            self.bx(ms[0], x - w / 2.0 + 0.1, y - 0.5, P0 + 0.62, x + w / 2.0 - 0.1, y, P0 + 0.86, "bk");
            return self.bx(ms[1], x - w / 2.0 + 0.1, y, P0 + 0.62, x + w / 2.0 - 0.1, y + 0.5, P0 + 1.2, "b");
        }
        let k = ((w - 0.1) / 0.68).max(0.0) as usize;
        for i in 0..k { let cx = x + (i as f64 - (k as f64 - 1.0) / 2.0) * 0.68; self.crate_(cx, y - 0.27, P0 + 0.62, ms[i % 3]); self.crate_(cx, y + 0.27, P0 + 0.92, ms[(i + 1) % 3]) }
    }
    /// a stall under a small folded canvas
    fn tent(&mut self, x: f64, y: f64, w: f64) {
        let (r, q) = (w / 2.0 + 0.2, 4);
        self.stall(x, y, w, ["Board", "Green", "Wood"]);
        for ex in [-1.0, 1.0] { for ey in [-1.0, 1.0] { let (u, v) = (x + ex * (r - 0.08), y + ey * 0.95); self.bx("Trim", u - 0.05, v - 0.05, P0, u + 0.05, v + 0.05, 2.42, "b") } }
        for i in 0..q {
            let (xa, xb) = (x - r + 2.0 * r * i as f64 / q as f64, x - r + 2.0 * r * (i + 1) as f64 / q as f64);
            let (xm, m) = ((xa + xb) / 2.0, ["Accent", "Trim"][i % 2]);
            for (a1, b1, z0, z1) in [(xa, xm, 2.42, 2.80), (xm, xb, 2.80, 2.42)] {
                self.m.quad(m, [a1, y - 1.1, z0], [b1, y - 1.1, z1], [b1, y + 1.1, z1], [a1, y + 1.1, z0]);
                if self.m.near() { self.m.quad(m, [a1, y + 1.1, z0 - 0.01], [b1, y + 1.1, z1 - 0.01], [b1, y - 1.1, z1 - 0.01], [a1, y - 1.1, z0 - 0.01]) }
            }
        }
    }
    /// what stands before the roof on a deep lot: parasols of the diner, tents of the market, in line with the columns
    fn terrace(&mut self, cols: &[V2]) {
        let k = self.k;
        if k.fore < 2.0 { return }
        for c in cols {
            if k.gr == 3 { self.tent(c[0], k.y0 + 1.75, 3.6f64.min(k.cw - 1.0)); continue }
            let y = k.y0 + 1.85;
            for x in if k.cw > 5.0 { vec![c[0] - k.cw / 4.0, c[0] + k.cw / 4.0] } else { vec![c[0]] } {
                self.parasol(x, y);
                self.table(x, y);
                for (e, f) in [(-1.0, 1.0), (1.0, -1.0)] { self.stool(x + e * 0.75, y + f * 0.35, 0.42, "Board") }
            }
        }
    }
    fn stool(&mut self, x: f64, y: f64, h: f64, m: &str) {
        if !self.m.near() { return }
        self.disc("Trim", x, y, P0, P0 + 0.05, 0.2, 6, 0.2, true);
        self.disc("Trim", x, y, P0 + 0.05, P0 + h, 0.045, 5, 0.045, false);
        self.disc(m, x, y, P0 + h, P0 + h + 0.12, 0.21, 8, 0.19, true);
    }
    fn table(&mut self, x: f64, y: f64) {
        if self.m.l == 2 { return }
        self.bx("Trim", x - 0.4, y - 0.4, P0 + 0.70, x + 0.4, y + 0.4, P0 + 0.77, "");
        self.disc("Trim", x, y, P0, P0 + 0.70, 0.24, 6, 0.06, false);
    }
    fn parasol(&mut self, x: f64, y: f64) {
        self.disc("Wood", x, y, P0, 3.0, 0.05, 5, 0.05, false);
        self.disc("Stone", x, y, P0, P0 + 0.14, 0.32, 8, 0.32, true);
        let q = ngon(x, y, 1.35, 8, 0.5);
        for i in 0..8 {
            let (a, b, m) = (q[i], q[(i + 1) % 8], ["Accent", "Trim"][i % 2]);
            self.m.poly(m, &[at(a, 2.45), at(b, 2.45), [x, y, 3.05]]);
            if self.m.l == 2 { continue }
            self.m.quad(m, at(a, 2.27), at(b, 2.27), at(b, 2.45), at(a, 2.45));
            if !self.m.near() { continue }
            self.m.poly(m, &[at(b, 2.44), at(a, 2.44), [x, y, 3.04]]);
            self.m.quad(m, at(b, 2.27), at(a, 2.27), at(a, 2.44), at(b, 2.44));
        }
    }
    /// two facing seats with high thin backs and a table, set against the glass
    fn booth(&mut self, x: f64, y1: f64) {
        if self.m.l == 2 { return }
        let y0 = y1 - 1.30;
        if self.m.l == 1 { for e in [-1.0, 1.0] { let (a, b) = two(x + e * 1.16, x + e * 0.56); self.bx("Board", a, y0, P0, b, y1, P0 + 0.46, "b"); let c = x + e * 1.05; self.bx("Accent", c - 0.11, y0, P0 + 0.4, c + 0.11, y1, P0 + 1.1, "b") } return }
        for e in [-1.0, 1.0] {
            let mut q = [(1.16, 0.0), (1.04, 0.0), (1.04, 1.02), (1.07, 1.10), (1.13, 1.10), (1.16, 1.02)].map(|(u, z)| [x + e * u, P0 + z]);
            if e > 0.0 { q.reverse() }
            let front = q.map(|p| [p[0], y0, p[1]]);
            let mut back = q.map(|p| [p[0], y1, p[1]]);
            back.reverse();
            self.m.poly("Accent", &front);
            self.m.poly("Accent", &back);
            for i in 0..6 { let (a, b) = (q[i], q[(i + 1) % 6]); self.m.quad("Accent", [a[0], y0, a[1]], [a[0], y1, a[1]], [b[0], y1, b[1]], [b[0], y0, b[1]]) }
            self.bx("Trim", x + e * 1.10 - 0.035, y0 - 0.02, P0 + 1.09, x + e * 1.10 + 0.035, y1 + 0.02, P0 + 1.15, "b");
            let (a, b) = two(x + e * 1.04, x + e * 0.56);
            self.bx("Board", a, y0 + 0.04, P0 + 0.10, b, y1 - 0.04, P0 + 0.46, "b");
            self.bx("Trim", a + 0.04, y0 + 0.08, P0, b - 0.04, y1 - 0.08, P0 + 0.10, "b");
        }
        self.bx("Trim", x - 0.36, y0 + 0.08, P0 + 0.72, x + 0.36, y1 - 0.05, P0 + 0.79, "");
        self.disc("Trim", x, (y0 + y1) / 2.0, P0, P0 + 0.72, 0.24, 6, 0.07, false);
    }
    fn tree(&mut self, x: f64, y: f64) {
        let h = 4.2;
        self.bx("Stone", x - 0.75, y - 0.75, P0, x + 0.75, y + 0.75, P0 + 0.42, "b");
        self.m.quad("Green", [x - 0.62, y - 0.62, P0 + 0.45], [x + 0.62, y - 0.62, P0 + 0.45], [x + 0.62, y + 0.62, P0 + 0.45], [x - 0.62, y + 0.62, P0 + 0.45]);
        let k = self.m.pick(7, 5, 4);
        for (dx, dy, hh, rr) in [(-0.35, 0.1, h * 0.82, 0.95), (0.4, -0.2, h, 1.1), (0.05, 0.45, h * 0.7, 0.8)] {
            self.bar("Wood", [x + dx * 0.2, y + dy * 0.2, P0 + 0.4], [x + dx, y + dy, hh - 0.5], 0.13, [0.0, 1.0, 0.0], 1.0, 0.7);
            let r: Vec<Vec<V3>> = [(0.45, -0.62), (1.0, -0.1), (0.72, 0.45)].iter().enumerate().map(|(q, (f, g))| ngon(x + dx, y + dy, rr * f, k, q as f64 * 0.5).iter().map(|p| at(*p, hh + rr * g)).collect()).collect();
            for w in r.windows(2) { for i in 0..k { let j = (i + 1) % k; self.m.quad("Green", w[0][i], w[0][j], w[1][j], w[1][i]) } }
            self.m.poly("Green", &r[2]);
            let low: Vec<V3> = r[0].iter().rev().copied().collect();
            self.m.poly("Green", &low);
        }
    }
    fn street(&mut self, shops: &[Shop], doors: &[(bool, f64, f64)], hatch: Option<(f64, f64)>, cols: &[V2]) {
        let k = self.k;
        let (a, b, yf) = (k.a, k.b, k.b.gy0);
        let mids: Vec<(f64, char)> = shops.iter().filter(|s| s.g.b && s.q1 - s.q0 >= 2.6).map(|s| ((s.q0 + s.q1) / 2.0, s.k)).collect();
        let free = |x: f64, w: f64| !doors.iter().any(|d| d.0 && x - w / 2.0 < d.2 && x + w / 2.0 > d.1);
        for (i, s) in shops.iter().enumerate() { // one sign box over every shop, all level
            if s.k == 'c' || s.q1 - s.q0 < 1.2 || (k.gr == 2 && s.g.b && s.k != 'd') { continue }
            let f = frame([s.g.x0, s.g.gy0], [s.g.x1, s.g.gy0]);
            self.sign(if k.gr != 2 && i % 2 == 1 { "Board" } else { "Accent" }, &f, s.q0 - s.g.x0 + 0.22, s.q1 - s.g.x0 - 0.22);
        }
        match k.gr {
            1 => {
                for (i, &(xm, _)) in mids.iter().enumerate() {
                    if !free(xm, 1.9) || cols.is_empty() { continue }
                    let y = cols[0][1] - 0.05;
                    if i % 2 == 1 { self.bench(xm, y, 1.9) } else { self.planter(xm - 0.95, y - 0.3, xm + 0.95, y + 0.3, 0.42, 0.6, 0.5) }
                }
                for c in cols { self.hang(c[0], yf - 1.0, 2.38) }
            }
            2 => {
                if let Some((h0, h1)) = hatch {
                    let (h0, h1) = (h0 + 0.10, h1 - 0.12);
                    self.bx("Accent", h0, yf - 0.46, P0 + 0.22, h1, yf - 0.14, P0 + 1.0, "");
                    self.bx("Trim", h0 + 0.04, yf - 0.40, P0, h1 - 0.04, yf - 0.16, P0 + 0.22, "b");
                    self.bx("Trim", h0 - 0.05, yf - 0.76, P0 + 1.0, h1 + 0.05, yf - 0.02, P0 + 1.12, "");
                    let n = ((h1 - h0) as i64).max(1);
                    for i in 0..n { self.stool(h0 + (h1 - h0) * (i as f64 + 0.5) / n as f64, yf - 1.12, 0.66, "Accent") }
                    let n = if self.m.l == 2 { 2 } else { (2.0 * py((h1 - h0) / 1.2)).max(4.0) as usize }; // striped awning over the counter window
                    let (a0, a1) = (h0 - 0.10, h1 + 0.10);
                    for i in 0..n {
                        let (xa, xb, m) = (a0 + (a1 - a0) * i as f64 / n as f64, a0 + (a1 - a0) * (i + 1) as f64 / n as f64, ["Accent", "Trim"][i % 2]);
                        let (yo, yi, yl) = (yf - 1.15, yf - 0.14, yf - 1.14);
                        self.m.quad(m, [xa, yo, 2.58], [xb, yo, 2.58], [xb, yi, 3.10], [xa, yi, 3.10]);
                        self.m.quad(m, [xa, yo, 2.34], [xb, yo, 2.34], [xb, yo, 2.58], [xa, yo, 2.58]);
                        if !self.m.near() { continue }
                        self.m.quad("Lit", [xb, yl, 2.56], [xa, yl, 2.56], [xa, yi, 3.08], [xb, yi, 3.08]);
                        self.m.quad("Lit", [xb, yl, 2.34], [xa, yl, 2.34], [xa, yl, 2.58], [xb, yl, 2.58]);
                    }
                }
                for &(xm, c) in &mids { if c != 'c' && free(xm, 2.4) { self.booth(xm, yf - 0.18); self.hang(xm, yf - 0.85, 2.35) } }
                for s in shops { if !s.g.b && s.k != 'd' && s.q1 - s.q0 > 2.7 { self.booth((s.q0 + s.q1) / 2.0, a.gy0 - 0.18) } }
                for &(xm, c) in &mids { if c == 'c' && !cols.is_empty() { let y = cols[0][1]; self.planter(xm - 0.9, y - 0.3, xm + 0.9, y + 0.25, 0.42, 0.6, 0.5) } }
            }
            _ => {
                let fr = ["Board", "Green", "Wood"];
                let (y1, yy) = (yf - 1.1, b.ry0 + (yf - b.ry0) * if k.sh < 3 { 0.42 } else { 0.40 });
                let mut s: Vec<(f64, char)> = if mids.is_empty() { vec![((b.x0 + b.x1) / 2.0, 'w')] } else { mids.clone() };
                if let Some(q) = shops.iter().find(|s| s.g.b) { if q.q1 - q.q0 > 1.5 && q.q1 - q.q0 < 2.6 { s.insert(0, ((q.q0 + q.q1) / 2.0 - 0.05, 'h')) } }
                for (i, &(xm, c)) in s.iter().enumerate() {
                    let w = if c != 'h' { 2.75f64.min(k.cw - 1.1) } else { 1.35 };
                    let f = [fr[i % 3], fr[(i + 1) % 3], fr[(i + 2) % 3]];
                    if free(xm, w) { self.stall(xm, y1, w, f) }
                    if yf - yy > 2.6 || k.sh == 3 || !free(xm, w) { self.stall(xm, yy, w, [f[2], f[1], f[0]]) }
                    for &y in &[yy - 0.3, y1 - 0.4][..if k.w > 30.0 { 1 } else { 2 }] {
                        if w > 2.0 { self.hang(xm - 0.7, y, 2.38); self.hang(xm + 0.7, y, 2.38) } else { self.hang(xm, y, 2.38) }
                    }
                }
            }
        }
    }
    /// The court beside the wall, and its trees.
    fn court(&mut self, px: f64) {
        let k = self.k;
        let a = k.a;
        match k.gr {
            2 => {
                let w = a.x1 - k.x0;
                let n = (((w - 0.4) / 3.4) as i64).max(1);
                for i in 0..n {
                    let (x, y) = (k.x0 + 0.4 + (w - 0.6) * (i as f64 + 0.5) / n as f64, (k.y0 + 1.9).max(a.gy0 - 3.1));
                    self.parasol(x, y);
                    self.table(x, y);
                    for (e, f) in [(-1.0, 1.0), (1.0, -1.0)] { self.stool(x + e * 0.75, y + f * 0.35, 0.42, "Board") }
                }
            }
            3 => {
                let w = 3f64.min(a.x1 - k.x0 - 0.8);
                let (mut x, r) = (px.min(a.x1 - 0.3 - w / 2.0), w / 2.0 + 0.3);
                loop { // one beside the wall, more to the west in a wide court
                    self.tent(x, a.gy0 - 2.2, w);
                    x -= 5.2;
                    if x - r < k.x0 { break }
                }
            }
            _ => {
                self.bench(px.min(a.x1 - 1.4), a.gy0 - 1.9, 1.9);
                if k.w > 30.0 {
                    let n = py((a.x1 - a.x0) / k.cw).max(1.0) as usize;
                    for i in (1..n).step_by(2) { let xm = a.x0 + (a.x1 - a.x0) * (i as f64 + 0.5) / n as f64; if xm + 1.6 < px - 1.3 { self.planter(xm - 1.5, k.y0 + 3.0, xm + 1.5, k.y0 + 3.9, 0.42, 0.72, 0.7) } }
                }
            }
        }
        if k.xs - k.x0 > 6.0 {
            let n = py((k.xs - k.x0) / 8.5).max(1.0) as usize;
            let l = px - 1.6 - k.x0 - 2.9;
            for i in 0..n {
                let (x, y) = (k.x0 + 1.75 + if n > 1 { l * (i as f64 / (n - 1) as f64) } else { 0.0 }, k.y0 + if k.sh < 3 { 2.75 } else { 3.4 });
                self.tree(x, y);
                if i + 1 < n && k.gr == 1 { self.bench(x + l / (n - 1) as f64 / 2.0, y, 1.9) }
            }
        }
    }
    /// The yard behind B, behind a pierced screen.
    fn yard(&mut self) {
        let k = self.k;
        let (yb, x) = (k.y1 - 0.45, k.xs + TW / 2.0);
        if k.sh != 3 { self.lattice([k.x1 - 0.3, yb], [x + 1.5, yb], 0.55, 2.55); self.planter(x + 1.6, k.b.gy1 + 1.5, k.x1 - 1.2, k.b.gy1 + 2.05, 0.38, 0.75, 0.5) }
        else { self.lattice([k.x1 - 0.3, yb], [k.x1 - 0.3 - (k.c * 2.0).min(k.x1 - k.xs - 2.0), yb], 0.55, 2.55) }
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    m.soft.push("Green".into());
    let k = K::new(lot);
    let mut f = F { m, r: Rand::new(7), k, boards: vec![], doors: vec![] };
    f.ground();
    f.side(&k.b);
    f.side(&k.a);
    let (mut shops, mut doors, mut hatch) = (vec![], vec![], None);
    f.fronts(&k.a, &mut shops, &mut doors, &mut hatch);
    f.fronts(&k.b, &mut shops, &mut doors, &mut hatch);
    let (a, b) = (&k.a, &k.b);
    if k.nf > 1 && b.gy0 > b.gu + 1.0 { // posts under the floor above the open market
        for i in 1..99 {
            let x = k.xs + i as f64 * k.cw;
            if x > b.x1 + 0.1 { break }
            f.disc("Trim", x.min(b.x1 - 0.15), b.gu + 0.35, P0, FL - 0.22, 0.13, 8, 0.13, false);
        }
    }
    f.spine();
    match k.sh { 1 => f.roof_folds(), 2 => f.roof_wings(), _ => f.roof_umbrellas() }
    let cols = f.columns();
    let px = f.pylon();
    f.yard();
    f.street(&shops, &doors, hatch, &cols);
    f.court(px);
    f.terrace(&cols);
    let area = (a.x1 - a.x0) * (a.gy1 - a.gy0) + (b.x1 - b.x0) * (b.gy1 - b.gy0) + (k.nf - 1) as f64 * ((a.x1 - a.x0) * (a.gy1 - a.gu) + (b.x1 - b.x0) * (b.gy1 - b.gu));
    // the front doors of the street side first, then the court's, then the long side's
    f.doors.sort_by_key(|d| d.0);
    f.boards.sort_by_key(|b| b.0);
    Info { area, trays: vec![], pave: P0, doors: f.doors.iter().map(|d| d.1).collect(), boards: f.boards.iter().map(|b| b.1).collect(), eaves: 0.0 }
}

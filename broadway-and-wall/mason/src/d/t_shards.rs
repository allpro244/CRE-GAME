//! TAPERING SHARDS, after One Vanderbilt, New York (KPF): four leaning volumes of different heights round a core, pale
//! ceramic floor bands, screened slanted tops, an open lantern and a mast, on a glass hall whose soffit lifts to the corner.
use crate::mesh::*;
use crate::{Info, Lot};

const FL: f64 = 3.55;
/// the hall under the volumes
const POD: f64 = 4.0 * FL;
/// half width of the dark slot between volumes
const G: f64 = 0.55;
/// a wall that looks into a slot all the way up (see `volume`)
const DEEP: f64 = 1e9;

fn count(x: f64) -> usize { round_even(x) as usize }

struct S<'a> { m: &'a mut Mesh, w: f64, d: f64, h: f64, mx: f64, my: f64 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d) = (lot.w, lot.d);
    let mut s = S { m, w, d, h: lot.floors as f64 * FL, mx: w * 0.02, my: -d * 0.05 };
    s.tower()
}

/// One leaning volume: its plan at the foot (`b`, at `z0`) and at its own highest point (`t`), and the height of each corner.
struct Vol { b: Vec<V2>, t: Vec<V2>, tops: [f64; 4], z0: f64, zt: f64 }
impl Vol {
    fn new(b: Vec<V2>, t: Vec<V2>, tops: [f64; 4], z0: f64) -> Vol { let zt = tops.iter().fold(f64::MIN, |a, b| a.max(*b)); Vol { b, t, tops, z0, zt } }
    /// corner i at height z
    fn at(&self, i: usize, z: f64) -> V3 { at(lerp2(self.b[i], self.t[i], (z - self.z0) / (self.zt - self.z0)), z) }
    /// the point a share t along wall i at height z
    fn on(&self, i: usize, t: f64, z: f64) -> V3 { lerp(self.at(i, z), self.at((i + 1) % 4, z), t) }
}

impl S<'_> {
    /// `seen`: walls to dress; `from`: up to this height a wall looks into a slot a metre wide, or stands inside a neighbour: the
    /// middle and far levels leave it bare there (DEEP: all of it but the teeth over its roof)
    fn volume(&mut self, v: &Vol, seen: [bool; 4], from: [f64; 4]) {
        for i in 0..4 {
            let j = (i + 1) % 4;
            let (ti, tj) = (v.tops[i], v.tops[j]);
            let (a0, b0, a1, b1) = (v.at(i, v.z0), v.at(j, v.z0), v.at(i, ti), v.at(j, tj));
            let l = (b0[0] - a0[0]).hypot(b0[1] - a0[1]);
            self.m.quad_uv("Glass", a0, b0, b1, a1, [[0.0, v.z0], [l, v.z0], [l, tj], [0.0, ti]], [l, self.h * 1.02]);
            if !seen[i] { continue }
            let d = norm(sub(b0, a0));
            let o = [d[1], -d[0], 0.0];
            let crown = ti.min(tj) - 2.35 * FL;
            let from = if self.m.near() { v.z0 } else { from[i].max(v.z0) };
            let mut f = round_even(v.z0 / FL) + 1.0;
            while f * FL < crown {
                let z = f * FL;
                f += 1.0;
                if z < from { continue }
                let (a, b, h, e, k) = (v.at(i, z), v.at(j, z), 0.86, 0.30, 0.10);
                // a folded ceramic band: the lower edge kicks out, so the face looks up at the sky and stays pale from above
                let p = |q: V3, e: f64, dz: f64| add(add(q, mul(o, e)), [0.0, 0.0, dz]);
                let (a2, b2) = (p(a, e, -h * 0.55), p(b, e * 0.45, -h * 0.55));
                self.m.quad("Ceramic", a2, b2, p(b, 0.03, 0.0), p(a, 0.03, 0.0));
                if self.m.near() { self.m.quad("Ceramic", p(a, k, -h), p(b, k, -h), b2, a2) }
            }
            // fine metal fins, full height, on every second bay line
            let top = |t: f64| ti + (tj - ti) * t;
            let foot = |t: f64, z: f64| if from >= DEEP { top(t) } else { z.max(from) };
            let fins = count(l / 3.0).max(2) as f64;
            for q in 0..=fins as usize {
                let (t, n) = (q as f64 / fins, fins as usize);
                let end = q == 0 || q == n;
                let (r, e) = (mul(d, if end { 0.34 } else { 0.13 } / 2.0), mul(o, if end { 0.36 } else { 0.42 }));
                // (two end fins fill most of a slot's mouth: they stay full height)
                // (set 3 cm into the wall, so that its back is not in one plane with the back of a crown blade)
                let p = [if end { v.z0 } else { foot(t, v.z0) }, top(t), top(t) + 1.4].map(|z| sub(v.on(i, t, z), mul(o, 0.03)));
                self.blade("Metal", p, r, add(e, mul(o, 0.03)));
            }
            // crown screen: closely set pale blades over the top floors, following the slant
            if self.m.mid() {
                let n = count(l / 1.05).max(4);
                // (the script's first and last blade stand inside the corner fins with their sides in one plane: left out)
                for q in 1..n {
                    let t = q as f64 / n as f64;
                    // (a blade whose side would lie in one plane with the side of a fin is a little narrower)
                    let gap = (t - (t * fins).round() / fins).abs() * (b1[0] - a1[0]).hypot(b1[1] - a1[1]);
                    let half = if (gap - 0.105).abs() < 0.02 { 0.13 } else { 0.17 };
                    self.blade("Ceramic", [v.on(i, t, foot(t, crown)), v.on(i, t, top(t)), v.on(i, t, top(t) + 1.15)], mul(d, half), mul(o, 0.26));
                }
            } else {
                // from far off the blades and the glass between them are one tone
                let p = |t: f64, z: f64| add(v.on(i, t, z), mul(o, 0.2));
                let (a, b, a2, b2) = (p(0.0, foot(0.0, crown)), p(1.0, foot(1.0, crown)), p(0.0, ti + 0.6), p(1.0, tj + 0.6));
                self.m.quad("Screen", a, b, b2, a2);
                self.m.quad("Screen", p(1.0, tj), p(0.0, ti), a2, b2);
            }
            // coping on the slant
            let c = |q: V3, e: f64, dz: f64| add(add(q, mul(o, e)), [0.0, 0.0, dz]);
            self.m.quad("Ceramic", c(a1, 0.4, 0.0), c(b1, 0.4, 0.0), c(b1, -0.5, 0.12), c(a1, -0.5, 0.12));
        }
        // sloping glass roof
        let top: Vec<V3> = (0..4).map(|i| v.at(i, v.tops[i])).collect();
        let uv: Vec<V2> = top.iter().map(|p| [p[0], p[1]]).collect();
        self.m.poly_uv("RoofGlass", &top, &uv, [0.0; 2]);
    }
    /// An upright blade on a wall: `p` its foot, the roof's edge and its top; r half its width along the wall, e outward. (The
    /// script draws its front and one or two sides; here it is closed, so that no roof edge shows a row of hollow teeth.)
    fn blade(&mut self, mat: &str, [p, m, q]: [V3; 3], r: V3, e: V3) {
        let (pe, qe) = (add(p, e), add(q, e));
        self.m.quad(mat, sub(pe, r), add(pe, r), add(qe, r), sub(qe, r));
        self.m.quad(mat, add(pe, r), add(p, r), add(q, r), add(qe, r));
        self.m.quad(mat, sub(p, r), sub(pe, r), sub(qe, r), sub(q, r));
        if !self.m.near() { return }
        self.m.quad(mat, sub(qe, r), add(qe, r), add(q, r), sub(q, r));
        self.m.quad(mat, sub(p, r), add(p, r), add(pe, r), sub(pe, r)); // its foot, seen from the street
        self.m.quad(mat, add(m, r), sub(m, r), sub(q, r), add(q, r));
    }
    fn bar(&mut self, p: V3, q: V3, w: f64) {
        let u = norm(sub(q, p));
        let k = norm(cross(u, if u[2].abs() < 0.9 { [0.31, 0.17, 1.0] } else { [1.0, 0.0, 0.0] }));
        let e = sub(q, p);
        let l = self.m.l;
        self.m.l = l.min(1); // (thin, but it is the outline: it stays at every level)
        self.m.obox("Ceramic", p, k, norm(cross(u, k)), u, w, w, dot(e, e).sqrt(), if l == 0 { "" } else { "bt" });
        self.m.l = l;
    }
    /// glass between two plans, with the measures the game's wall shader reads (the script's loft gives none)
    fn walls(&mut self, mat: &str, a: &[V2], b: &[V2], za: f64, zb: f64) {
        for i in 0..4 {
            let j = (i + 1) % 4;
            let l = (a[j][0] - a[i][0]).hypot(a[j][1] - a[i][1]);
            self.m.quad_uv(mat, at(a[i], za), at(a[j], za), at(b[j], zb), at(b[i], zb), [[0.0, za], [l, za], [l, zb], [0.0, zb]], [l, self.h * 1.2]);
        }
    }
    /// a plan round the core
    fn ring(&self, kx: f64, ky: f64, cy: f64) -> Vec<V2> { rect(self.mx - self.w * kx, self.my - self.d * ky + cy, self.mx + self.w * kx, self.my + self.d * ky + cy) }

    fn tower(&mut self) -> Info {
        let (w, d, h, mx, my) = (self.w, self.d, self.h, self.mx, self.my);
        let (x, y) = (w / 2.0, d / 2.0);
        let rise = 3.4 * FL;
        let low = |k: f64| k * h - rise;
        let mut vol = 0.0; // m3
        // south east (nearest the player) is the lowest, north west the highest; every top slants up toward the core
        for (east, south, k, seen, from) in [
            (true, true, 0.66, [true; 4], [0.0, 0.0, DEEP, DEEP]),
            (false, true, 0.80, [true; 4], [0.0, low(0.66), DEEP, 0.0]),
            (true, false, 0.90, [true, true, true, false], [low(0.66), 0.0, 0.0, DEEP]),
            (false, false, 1.0, [true; 4], [low(0.80), low(0.90), 0.0, 0.0]),
        ] {
            let (x0, x1) = if east { (mx + G, x) } else { (-x, mx - G) };
            let (y0, y1) = if south { (-y, my - G) } else { (my + G, y) };
            let b = rect(x0, y0, x1, y1);
            // how much of the plate is left at the top
            let t: Vec<V2> = b.iter().map(|p| [p[0] * if p[0].abs() > x - 0.01 { 0.70 } else { 0.9 }, p[1] * if p[1].abs() > y - 0.01 { 0.72 } else { 0.9 }]).collect();
            let z = k * h;
            let tops = [0, 1, 2, 3].map(|i| { let p: V2 = b[i]; z - rise + rise * (((p[0] - mx).abs() < G + 0.01) as u8 + ((p[1] - my).abs() < G + 0.01) as u8) as f64 / 2.0 });
            let plan = |r: &[V2]| ((r[1][0] - r[0][0]) * (r[2][1] - r[1][1])).abs();
            vol += (plan(&b) + plan(&t)) / 2.0 * (z - rise * 0.5 - POD);
            self.volume(&Vol::new(b, t, tops, POD), seen, from);
        }
        // dark core seen only in the slots; above the low tops the core becomes a fifth banded, tapering volume
        // (in a tower under 45 floors the lowest roof slants down past 0.60 h: the volume starts lower there, not on a bare dark foot)
        let (zs, zt, cy) = ((0.60 * h).min(0.66 * h - rise * 0.78), 0.985 * h, d * 0.02);
        let r1 = self.ring(0.25, 0.235, 0.0);
        self.walls("SlotGlass", &self.ring(0.27, 0.25, 0.0), &r1, POD, zs);
        self.m.poly("Dark", &r1.iter().map(|p| at(*p, zs)).collect::<Vec<_>>()); // (the volume on it stands a little further back)
        // (its north west corner stands inside the tall volume: in a low tower it is let down, or its fins come through that roof)
        let tops = [zt - 2.6 * FL, zt - 1.3 * FL, zt, zt - 1.3 * FL - (2.4 - 0.015 * h).max(0.0)];
        self.volume(&Vol::new(self.ring(0.25, 0.235, cy), self.ring(0.165, 0.165, cy), tops, zs), [true; 4], [low(0.66), low(0.66), low(0.90), low(0.80)]);
        vol += w * 0.42 * d * 0.40 * (zt - zs) * 0.35;
        self.lantern();
        self.hall();
        Info { area: (vol + w * d * POD) / FL, ..Default::default() }
    }
    /// open lantern: corner ribs, hoops and a small glass heart, then the mast
    fn lantern(&mut self) {
        let (d, h, mx, cy) = (self.d, self.h, self.mx, self.my + self.d * 0.02);
        let (z0, z1) = (0.955 * h, 1.075 * h);
        let c0 = self.ring(0.12, 0.115, d * 0.02);
        let part = |k: f64| -> Vec<V2> { c0.iter().map(|p| [mx + (p[0] - mx) * k, cy + (p[1] - cy) * k]).collect() };
        let c1 = part(0.22);
        for (p, q) in c0.iter().zip(&c1) { self.bar(at(*p, z0), at(*q, z1), 0.42) }
        // the script starts it at a share of the height, up to two floors over the slanted roof of a tower under 75 floors: legs
        // and glass go down to the roof here
        let roof = |k: f64, i: usize| {
            let far = |e: f64, over: bool| 0.5 + 0.5 * k * e / 0.165 * if over { 1.0 } else { -1.0 };
            0.985 * h - 2.6 * FL + 1.3 * FL * (far(0.12, i == 1 || i == 2) + far(0.115, i > 1)) - 0.4
        };
        for (i, p) in c0.iter().enumerate() { let z = roof(1.0, i); if z < z0 { self.bar(at(*p, z), at(*p, z0), 0.42) } }
        let heart = part(0.8);
        if roof(0.8, 0) < z0 { self.walls("Glass", &heart, &heart, roof(0.8, 0), z0) }
        for t in [0.18, 0.36, 0.54, 0.72, 0.9] {
            let r: Vec<V3> = c0.iter().zip(&c1).map(|(p, q)| lerp(at(*p, z0), at(*q, z1), t)).collect();
            for i in 0..4 { self.bar(r[i], r[(i + 1) % 4], 0.24) }
        }
        let (lid, zl) = (part(0.3), z0 + (z1 - z0) * 0.72);
        self.walls("Glass", &heart, &lid, z0, zl);
        self.m.poly("RoofGlass", &lid.iter().map(|p| at(*p, zl)).collect::<Vec<_>>());
        // the plate the mast stands on (it floats between the ribs' ends in the script)
        self.m.bx("Metal", c1[0][0] - 0.2, c1[0][1] - 0.2, z1 - 0.35, c1[2][0] + 0.2, c1[2][1] + 0.2, z1 + 0.03, "");
        if self.m.mid() {
            for k in 0..4 {
                let (a, s) = (0.60 - 0.13 * k as f64, h * 0.026);
                self.m.bx("Metal", mx - a / 2.0, cy - a / 2.0, z1 + k as f64 * s, mx + a / 2.0, cy + a / 2.0, z1 + (k + 1) as f64 * s, "");
            }
        } else {
            let a = |a: f64| rect(mx - a, cy - a, mx + a, cy + a);
            self.m.loft("Metal", &a(0.3), &a(0.1), z1, z1 + h * 0.104);
        }
    }
    /// podium: a glass hall whose ceramic soffit lifts toward the street corner the player sees
    fn hall(&mut self) {
        let (x, y) = (self.w / 2.0, self.d / 2.0);
        // the floor of the slots
        self.m.poly("Dark", &rect(1.2 - x, 1.2 - y, x - 1.2, y - 1.2).iter().map(|p| at(*p, POD + 0.5)).collect::<Vec<_>>());
        let zc = [1.9 * FL, 3.3 * FL, 2.5 * FL, 1.6 * FL]; // soffit height at SW, SE, NE, NW
        for (i, e) in edges(&rect(-x, -y, x, y)).into_iter().enumerate() {
            let j = (i + 1) % 4;
            let (a, b) = (e.a, [e.a[0] + e.d[0] * e.l, e.a[1] + e.d[1] * e.l]);
            let p = |q: V2, out: f64, z: f64| [q[0] + e.o[0] * out, q[1] + e.o[1] * out, z];
            // (the script runs the panes through each other at the corners; they meet there here)
            let inn = |q: V2, k: f64| [q[0] + e.d[0] * k, q[1] + e.d[1] * k];
            self.m.glass("Lobby", inn(a, 0.9), inn(b, -0.9), 0.0, POD, self.h, 0.9, 0.0, None);
            self.m.quad("Ceramic", p(a, 0.35, zc[i]), p(b, 0.35, zc[j]), p(b, 0.1, POD + 0.5), p(a, 0.1, POD + 0.5));
            self.m.quad("Ceramic", p(a, -1.0, zc[i]), p(b, -1.0, zc[j]), p(b, 0.35, zc[j]), p(a, 0.35, zc[i]));
            self.m.quad("Dark", p(inn(a, -0.1), 0.1, POD + 0.5), p(inn(b, 0.1), 0.1, POD + 0.5), p(b, -1.2, POD + 0.5), p(a, -1.2, POD + 0.5));
            // the mitre at the end of this front, which the script leaves open at the corner the player sees
            let c = |along: f64, out: f64, z: f64| p(inn(b, along), out, z);
            self.m.quad("Ceramic", c(0.0, 0.35, zc[j]), c(0.35, 0.35, zc[j]), c(0.1, 0.1, POD + 0.5), c(0.0, 0.1, POD + 0.5));
            self.m.quad("Ceramic", c(0.35, 0.35, zc[j]), c(0.35, 0.0, zc[j]), c(0.1, 0.0, POD + 0.5), c(0.1, 0.1, POD + 0.5));
            self.m.quad("Ceramic", c(0.0, 0.0, zc[j]), c(0.35, 0.0, zc[j]), c(0.35, 0.35, zc[j]), c(0.0, 0.35, zc[j]));
            let n = count(e.l / 2.6).max(2);
            for q in 1..n {
                let u = e.l * q as f64 / n as f64;
                self.m.obox("Metal", [a[0] + e.d[0] * u - e.o[0] * 0.8, a[1] + e.d[1] * u - e.o[1] * 0.8, 0.0], [e.d[0], e.d[1], 0.0], [-e.o[0], -e.o[1], 0.0], [0.0, 0.0, 1.0], 0.16, 0.3, zc[i] + (zc[j] - zc[i]) * q as f64 / n as f64, "kbt");
            }
        }
    }
}

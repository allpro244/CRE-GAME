//! NIGHT SPLIT, after Citigroup Center, New York, 1977: one shaft of metal and glass over a tall open street level, its top
//! cut off by a single clean slope toward the street, with the lines of the wall running on up it to the ridge. One shape,
//! one street level.
//! `Lot::under`: a wing of it, the same street level and the same wall, flat on top (for the other leg of an L).
use crate::curtain::*;
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot, Tray};

const GH: f64 = 6.2;
const FL: f64 = 3.7;
/// the floors of the street level, a wing's as well
const LOW: i32 = 3;
/// a pane; every fourth line between two is a strong one
const PANE: f64 = 1.5;
const EACH: usize = 4;
/// the wall over the last floor: up to the edge of the slope, and round the flat roof of a wing
const CUT: f64 = 0.7;
const BAND: f64 = 1.7;
const WALL: Skin = Skin { glass: "Glass", span: "Panel", metal: "Metal", post: "Metal", low: 0.72, high: 3.02, bar: [0.06, 0.20], strong: EACH, fin: [0.17, 0.40], ledge: "", at: 0.0, line: [0.1, 0.1], rail: 0.0, opens: 0, mix: &[], far: "PanelF" };

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.45, lot.d / 2.0 - 0.45, lot.floors as i32);
    let q = [-hw, -hd, hw, hd];
    let ring = block(q, 0.0);
    let fs = walls(&ring);
    let base = LOW.min(n);
    street(&mut k, q, &fs, base);
    k.area(&ring, n);
    let (z0, z) = (k.z(base), k.z(n));
    // (from afar the bands are a little higher: what the edges round the glass cover)
    let g = if k.m.l == 2 { Skin { low: WALL.low + 0.08, high: WALL.high - 0.08, ..WALL } } else { WALL };
    skin(&mut k, &fs, &g, [base, n], [z0, z]);
    let top = z + if lot.under { BAND } else { CUT };
    flanges(&mut k, &fs, [z0, top]);
    // (for somebody in the street, who looks up behind what is between two floors)
    if k.m.near() { for f in &fs { for r in k.rows(base, n, WALL.low, WALL.high) { k.strip(&f.s, "Panel", None, -0.08, 0.0, r[1], false) } } }
    lines(&mut k, &fs, [z0, top]);
    if lot.under {
        // a flat roof behind the last band
        k.roof(&ring, z, BAND, "Panel", "Metal", "Roof", false);
        for f in &fs { bars(&mut k, f, &WALL, [z, z + BAND], true, true) }
        k.info.eaves = z;
        return k.info;
    }
    // machines half way up a very tall one; over the last floor the wall goes on to where it is cut
    if n >= 58 { let y = k.z(base + (n - base) * 11 / 20); for f in &fs { louvres(&mut k, &f.s, "Louvre", "Slot", [y + 0.2, y + FL + 0.6]) } }
    for f in &fs { k.quad(&f.s, "Panel", f.s.span(0.0), [z, z + CUT], 0.0); bars(&mut k, f, &WALL, [z, z + CUT], true, false) }

    // the top is drawn with its slope to the south, and turned to the east on a lot that is deeper than wide
    let turn = hd > hw;
    let (l, d) = if turn { (2.0 * hd, 2.0 * hw) } else { (2.0 * hw, 2.0 * hd) };
    let (nl, nd) = if turn { (fs[1].n, fs[0].n) } else { (fs[0].n, fs[1].n) };
    let eave = z + CUT;
    let flat = cl(d * 0.25, 4.4, 13.0);
    let run = d - flat;
    let t = Top { l, d, run, h: (run * 1.08).min(eave * 0.172), z: eave, nl, nd };
    let mut own = Mesh::new(k.m.l);
    let trays = { let mut c = Kit::new(&mut own, lot, GH, FL); t.draw(&mut c); c.info.trays };
    k.m.join(&own, 0.0, 0.0, 0.0, if turn { std::f64::consts::FRAC_PI_2 } else { 0.0 });
    k.info.trays = trays.into_iter().map(|t| if turn { Tray { x0: -t.y1, y0: t.x0, x1: -t.y0, y1: t.x1, z: t.z } } else { t }).collect();
    k.info.eaves = z;
    k.info
}
/// The four walls, with a whole number of strong bays each.
fn walls(ring: &[V2]) -> Vec<Front> {
    let mut first = 0;
    sides(ring).iter().map(|s| { let n = EACH * (s.l / (EACH as f64 * PANE)).round().max(1.0) as usize; first += n; Front { s: *s, n, first: first - n } }).collect()
}
/// The front plate of every upright: with it they are beams, and the wall has a fine shadow behind each.
fn flanges(k: &mut Kit, fs: &[Front], z: V2) {
    if !k.m.near() { return }
    for f in fs.iter().filter(|f| f.s.street()) { for i in 1..f.n { let ([h, o], u) = (if i % EACH == 0 { WALL.fin } else { WALL.bar }, f.u(i)); k.bx(&f.s, "Metal", [u - h - 0.045, u + h + 0.045], [o, o + 0.03], z, "kbt") } }
}
/// From afar the thin uprights are not drawn, and every strong one is as wide as it and three of them cover.
const WIDE: f64 = 0.36;
fn lines(k: &mut Kit, fs: &[Front], z: V2) {
    if k.m.l < 2 { return }
    for f in fs { for i in (EACH..f.n).step_by(EACH) { k.quad(&f.s, "MetalF", [f.u(i) - WIDE, f.u(i) + WIDE], z, FLAT + 0.01) } }
}

/// The street level, three floors high: a glass hall that stands back from the two streets behind square columns, one under
/// every strong line of the wall, but never one before the entrance.
fn street(k: &mut Kit, q: [f64; 4], fs: &[Front], base: i32) {
    let (top, thick) = (k.z(base), 0.58);
    let low = top - 0.8;
    k.foot(base);
    let ring = block(q, 0.0);
    let deep = ((q[2] - q[0]).min(q[3] - q[1]) * 0.15).clamp(1.3, 3.0);
    let inner = [q[0], q[1] + deep, q[2] - deep, q[3]];
    k.m.poly("Soffit", &ring.iter().rev().map(|p| at(*p, low + 0.12)).collect::<Vec<_>>());
    k.m.poly("Foot", &ring.iter().map(|p| at(*p, 0.03)).collect::<Vec<_>>());
    // the hall: tall panes in step with the wall over them
    for s in &sides(&block(inner, 0.0)) {
        let (n, high) = ((s.l / 3.0).round().max(1.0) as usize, if s.street() { low + 0.12 } else { top });
        let w = s.l / n as f64;
        let post = |i: usize| if i == 0 || i == n { 0.40 } else { 0.11 };
        let cols: Vec<V2> = (0..n).map(|i| [w * i as f64 + post(i), w * (i + 1) as f64 - post(i + 1)]).collect();
        let win = Win { panes: Panes::Tee(2), deep: k.m.pick(0.22, 0.22, 0.12), frame: "Metal", bar: 0.07, glass: "Lobby", ..WIN };
        k.grid(s, &Grid { mat: "Metal", u: s.span(0.0), z: [0.0, high], cols: &cols, rows: &[[0.12, 4.6], [4.9, top - 1.0]], win: &win, ..GRID });
        // (the hall begins further back than the wall: its middle is not the wall's)
        if s.main() { entrance(k, s, -s.a[0], deep, fs[0].pane() * EACH as f64, fs[0].n / EACH) }
    }
    // the beam, and what closes the two ends of the recess
    for f in fs.iter().filter(|f| f.s.street()) {
        let s = &f.s;
        k.quad(s, "Metal", s.span(0.0), [low, top], 0.0);
        if k.m.mid() { let a = s.span(-0.35); k.m.quad("Metal", s.at(a[1], -0.35, low), s.at(a[0], -0.35, low), s.at(a[0], -0.35, top), s.at(a[1], -0.35, top)); k.strip(s, "Metal", None, -0.35, 0.0, low, false) }
    }
    for s in &sides(&ring) { k.strip(s, "Metal", None, -0.10, 0.0, top, true) }
    let t = 0.45;
    for [x0, y0, x1, y1] in [[q[0], q[1], q[0] + t, inner[1]], [inner[2], q[3] - t, q[2], q[3]]] { k.m.bx("Metal", x0, y0, 0.0, x1, y1, low + 0.12, "b") }
    let set = thick + 0.10;
    for f in fs.iter().filter(|f| f.s.street()) {
        let (s, n) = (&f.s, f.n / EACH);
        for i in 0..=n {
            // (the corner has one, the main front's; none where a wall closes the recess)
            if s.main() && (i == 0 || 2 * i == n) || !s.main() && (i == 0 || i == n) { continue }
            // (the two beside the entrance a little further apart)
            let more = if s.main() && n > 1 && n % 2 == 1 { if 2 * i + 1 == n { -MORE } else if 2 * i == n + 1 { MORE } else { 0.0 } } else { 0.0 };
            let p = s.p((s.l * i as f64 / n as f64 + more).clamp(set, s.l - set), -set);
            k.m.bx("Metal", p[0] - thick, p[1] - thick, 0.0, p[0] + thick, p[1] + thick, low + 0.12, "tb");
            if k.m.near() { let e = thick + 0.05; k.m.bx("Edge", p[0] - e, p[1] - e, 0.0, p[0] + e, p[1] + e, 0.35, "b") }
        }
    }
}
/// how much further out than its strong line each of the two columns beside the entrance stands
const MORE: f64 = 0.85;
/// The way in, in the middle of the main front between two columns: a wide frame of metal before the glass, four doors, and
/// a deep canopy that reaches out past the columns. `each`, `n`: how far the columns stand apart, how many gaps.
fn entrance(k: &mut Kit, s: &Side, c: f64, deep: f64, each: f64, n: usize) {
    let clear = if n % 2 == 0 { 2.0 * each } else if n > 1 { each + 2.0 * MORE } else { each } - 1.30;
    let half = (clear.min(5.8) / 2.0).min(c - 0.5).min(s.l - c - 0.5);
    let (head, door, t) = (4.05, 2.9, 0.42);
    let (a, b) = (c - half, c + half);
    for u in [[a, a + t], [b - t, b]] { k.bx(s, "Metal", u, [0.0, 0.50], [0.0, head], "kb") }
    let v = [a + t, b - t];
    k.quad(s, "Lobby", v, [0.0, head], 0.10);
    if k.m.mid() {
        let m = 4.0f64.min(((v[1] - v[0]) / 0.95).floor());
        let w = (v[1] - v[0]).min(m * 1.25) / 2.0;
        k.door(s, [c - w, c + w], 0.0, door, 0.26, "Metal", "Lobby", m as usize);
        k.bx(s, "Metal", v, [0.10, 0.30], [door, door + 0.16], "k");
        for i in 1..4 { let x = v[0] + (v[1] - v[0]) * i as f64 / 4.0; k.quad(s, "Metal", [x - 0.05, x + 0.05], [door, head], 0.16) }
    } else { let p = s.p(c, 0.0); k.info.doors.push(p) }
    // (it hangs from the beam: no rods)
    let (o, u) = (deep + 1.35, [a - 0.05, b + 0.05]);
    k.bx(s, "Edge", u, [0.0, o], [head, head + 0.50], "k");
    if k.m.near() { k.strip(s, "Glow", Some([u[0] + 0.3, u[1] - 0.3]), 0.6, o - 0.3, head - 0.006, false) }
}

/// What stands over the eave, its slope to the south: how long and deep it is, how far the slope runs and rises.
struct Top { l: f64, d: f64, run: f64, h: f64, z: f64, nl: usize, nd: usize }
impl Top {
    fn draw(&self, k: &mut Kit) {
        let (x, y) = (self.l / 2.0, self.d / 2.0);
        let ss = sides(&rect(-x, -y, x, y));
        self.side(k, &ss[1]);
        self.side(k, &ss[3]);
        self.back(k, &ss[2]);
        self.slope(k, -x, x);
        self.flat(k, -x, x, self.z + self.h);
    }
    /// the bands of a wall of floors from the eave up: glass and what is between, as heights
    fn bands(&self) -> Vec<(V2, bool)> {
        let mut v = vec![];
        let mut y = self.z;
        let end = self.z + self.h;
        while y < end - 0.05 { for (h, glass) in [(WALL.low + 0.35, false), (WALL.high - WALL.low, true), (FL - WALL.high - 0.35, false)] { let t = (y + h).min(end); if t > y + 0.02 { v.push(([y, t], glass)) } y += h } }
        v
    }
    /// glass a little higher and lower than what is seen of it
    fn past(&self, z: V2) -> V2 { [z[0] - 0.16, (z[1] + 0.12).min(self.z + self.h - 0.05)] }
    /// how far from the eave the slope is so high
    fn at(&self, z: f64) -> f64 { self.run * ((z - self.z) / self.h).clamp(0.0, 1.0) }
    fn high(&self, y: f64) -> f64 { self.z + self.h * (y / self.run).clamp(0.0, 1.0) }
    /// A wall under the slope, in the building's own skin.
    fn side(&self, k: &mut Kit, s: &Side) {
        // (u of the wall that lies `y` behind the eave)
        let east = s.o[0] > 0.0;
        let u = |y: f64| if east { y } else { s.l - y };
        let face = |k: &mut Kit, mat: &str, z: V2, w: f64| {
            let (a, b) = (self.at(z[0]), self.at(z[1]));
            let p = [[u(a), z[0]], [u(self.d), z[0]], [u(self.d), z[1]], [u(b), z[1]]];
            let q: Vec<V3> = p.iter().map(|p| s.at(p[0], w, p[1])).collect();
            let cell = 1.6 * self.nd as f64 / self.d;
            let uv: Vec<V2> = p.iter().map(|p| [1.6 + p[0] * cell, 3.55 * 60.0 + 0.8 + (p[1] - z[0])]).collect();
            if east { k.m.poly_uv(mat, &q, &uv, [1.6 * 80.0, 3.55 * 70.0]) } else { k.m.poly_uv(mat, &[q[1], q[0], q[3], q[2]], &[uv[1], uv[0], uv[3], uv[2]], [1.6 * 80.0, 3.55 * 70.0]) }
        };
        let glass = if k.m.l == 2 { -0.02 } else { -0.06 };
        for (z, clear) in self.bands() { if clear { face(k, "Glass", self.past(z), glass) } else { face(k, k.m.pick("Panel", "Panel", "PanelF"), z, 0.0) } }
        for i in 0..=self.nd {
            let y = self.d * i as f64 / self.nd as f64;
            let top = self.high(y - if i % EACH == 0 { WALL.fin[0] } else { WALL.bar[0] }) - 0.05;
            if top - self.z < 0.4 { continue }
            self.post(k, s, u(y), i % EACH == 0, i == 0 || i == self.nd, [self.z, top]);
        }
    }
    fn post(&self, k: &mut Kit, s: &Side, u: f64, strong: bool, last: bool, z: V2) {
        let [h, o] = if strong { WALL.fin } else { WALL.bar };
        if k.m.l > 0 && !strong { return }
        let h = if k.m.l == 2 { WIDE } else { h };
        let v = if last { if u < s.l / 2.0 { [s.u0(o).min(0.0), 0.28] } else { [s.l - 0.28, s.u1(o)] } } else { [u - h, u + h] };
        if k.m.l == 2 { k.quad(s, if last { "Metal" } else { "MetalF" }, v, z, 0.04) } else { k.bx(s, "Metal", v, [-0.06, o], z, "kb") }
    }
    /// the wall behind the ridge, straight up
    fn back(&self, k: &mut Kit, s: &Side) {
        let n = (self.nl as f64 * s.l / self.l).round().max(1.0);
        for (z, clear) in self.bands() {
            if clear { let z = self.past(z); let w = if k.m.l == 2 { -0.02 } else { -0.06 }; k.m.quad_uv("Glass", s.at(0.0, w, z[0]), s.at(s.l, w, z[0]), s.at(s.l, w, z[1]), s.at(0.0, w, z[1]), [[1.6, 3.55 * 60.0 + 0.8], [1.6 + 1.6 * n, 3.55 * 60.0 + 0.8], [1.6 + 1.6 * n, 3.55 * 60.0 + 0.8 + z[1] - z[0]], [1.6, 3.55 * 60.0 + 0.8 + z[1] - z[0]]], [1.6 * 80.0, 3.55 * 70.0]) }
            else { let mat = k.m.pick("Panel", "Panel", "PanelF"); k.quad(s, mat, [0.0, s.l], z, 0.0) }
        }
        for (x, i) in self.lines(s.a[0].min(s.a[0] + s.d[0] * s.l), s.a[0].max(s.a[0] + s.d[0] * s.l)) { self.post(k, s, s.a[0] - x, i % EACH == 0, false, [self.z, self.z + self.h]) }
        for u in [0.0, s.l] { self.post(k, s, u, true, true, [self.z, self.z + self.h]) }
    }
    /// the lines of the front between a and b, and their numbers
    fn lines(&self, a: f64, b: f64) -> Vec<(f64, usize)> { (0..=self.nl).map(|i| (self.l * (i as f64 / self.nl as f64 - 0.5), i)).filter(|p| p.0 > a + 0.4 && p.0 < b - 0.4).collect() }
    /// The slope: the bands of the walls laid over it, and their lines run on up to the ridge.
    fn slope(&self, k: &mut Kit, a: f64, b: f64) {
        let long = self.run.hypot(self.h);
        let up = [0.0, self.run / long, self.h / long];
        let out = [0.0, -self.h / long, self.run / long];
        let p = |x: f64, t: f64, w: f64| add([x, -self.d / 2.0, self.z], add(mul(up, t), mul(out, w)));
        let t = |z: f64| long * (z - self.z) / self.h;
        k.m.quad("Slope", p(a, 0.0, 0.0), p(b, 0.0, 0.0), p(b, long, 0.0), p(a, long, 0.0));
        // (a joint in the metal at every floor)
        if k.m.near() { for (z, clear) in self.bands() { if clear { let y = t(z[0]); k.m.quad("Panel", p(a, y - 0.05, 0.012), p(b, y - 0.05, 0.012), p(b, y + 0.05, 0.012), p(a, y + 0.05, 0.012)) } } }
        for (x, i) in self.lines(a, b) {
            let strong = i % EACH == 0;
            if k.m.l > 0 && !strong { continue }
            let [h, o] = if strong { [0.15, 0.13] } else { [0.05, 0.10] };
            let h = if k.m.l == 2 { 0.30 } else { h };
            if k.m.l == 2 { k.m.quad("Metal", p(x - h, 0.0, 0.05), p(x + h, 0.0, 0.05), p(x + h, long, 0.05), p(x - h, long, 0.05)) }
            else { k.m.obox("Metal", p(x, 0.0, o / 2.0 - 0.03), [1.0, 0.0, 0.0], mul(out, -1.0), up, 2.0 * h, o + 0.06, long, "kb") }
        }
        // a frame along its edges
        for x in [a + 0.24, b - 0.24] { k.m.obox("Metal", p(x, -0.1, 0.02), [1.0, 0.0, 0.0], mul(out, -1.0), up, 0.52, 0.36, long + 0.1, "b") }
        k.m.bx("Metal", a, -self.d / 2.0 - 0.06, self.z - 0.22, b, -self.d / 2.0 + 0.40, self.z + 0.20, "");
    }
    /// The narrow flat roof behind the ridge, sunk behind its edge.
    fn flat(&self, k: &mut Kit, a: f64, b: f64, z: f64) {
        let (y0, y1) = (-self.d / 2.0 + self.run, self.d / 2.0);
        let deck = z - 1.25;
        k.m.poly("Roof", &[[a, y0 - 0.6, deck], [b, y0 - 0.6, deck], [b, y1, deck], [a, y1, deck]]);
        let t = 0.42;
        for (r, f) in [([a, y0, b, y0 + t], "k"), ([a, y1 - t, b, y1], "f"), ([a, y0 + t, a + t, y1 - t], "r"), ([b - t, y0 + t, b, y1 - t], "l")] {
            // (its inner face, and its top a little past the walls)
            let _ = f;
            k.m.bx("Metal", r[0], r[1], deck, r[2], r[3], z + 0.22, "b");
        }
        let i = t + 0.15;
        if b - a > 3.0 && y1 - y0 > 3.0 { k.info.trays.push(Tray { x0: a + i, y0: y0 + i, x1: b - i, y1: y1 - i, z: deck + 0.02 }) }
    }
}

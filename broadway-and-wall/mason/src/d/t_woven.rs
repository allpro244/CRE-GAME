//! WOVEN TOWER, after the calm office towers of Park Avenue and Madison Square (425 Park Avenue, 2022; One Madison, 2013): a
//! straight shaft of glass with softly rounded corners behind a woven grid. Upright ribs and level bands pass over and under
//! each other by turns, like a basket: at every crossing one of the two lies a hand's breadth in front. The ribs beside the
//! corners are never crossed: they run plumb from the base to the roof. It stands on a base of tall stone portals and steps in
//! once near the top; there the ribs run on, with no bands, past a tall top storey between solid corners to a flat roof.
//! The bands lie on every second floor from the base up, whatever the height, so that a wing of the same building meets them.
use crate::curtain::{self, Skin, SKIN};
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 5.8;
const FL: f64 = 3.7;
/// the floors of the stone base, and from one band to the next
const BASE: i32 = 4;
const EACH: i32 = 2;
/// from rib to rib; half the width of a rib, and half the height of a band
const BAY: f64 = 3.2;
const HALF: f64 = 0.42;
/// how far what lies in front stands out, and what lies behind
const OVER: f64 = 0.30;
const UNDER: f64 = 0.18;
const ROUND: f64 = 1.5;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.5, lot.d / 2.0 - 0.5, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let q = [-hw, -hd, hw, hd];
    let base = BASE.min(n);
    foot(&mut k, q, base, n == base, lot.under && n > base);
    if n == base { return k.info }
    if lot.under {
        // a wing: sheer from its base to a flat top
        let s = Stage::new(&k, grow(q, -0.12));
        s.wall(&mut k, [base, n]);
        s.close(&mut k, n, false);
        k.area(&s.ring, n - base);
        return k.info;
    }
    let low = Stage::new(&k, grow(q, -(slim * 0.04).clamp(0.7, 1.5)));
    // the tall storey under the roof and the stage under it, a fifth of the floors at most, and the shaft
    let open = if slim < 27.0 || n < 36 { 2 + n % 2 } else { 4 - n % 2 };
    let part = ((n as f64 * 0.20 - open as f64) / EACH as f64 + 1e-6).floor().max(1.0) as i32 * EACH;
    let (top, main) = (n - open, n - open - part);
    low.wall(&mut k, [base, main]);
    low.close(&mut k, main, true);
    k.area(&low.ring, main - base);
    let up = low.within(&k);
    up.wall(&mut k, [main, top]);
    k.area(&up.ring, n - main);
    up.crown(&mut k, [top, n]);
    k.info
}

/// A place on the outline: where, which way the wall looks there, how far it is on the way from one rib to the next (0: on one),
/// and whether that is one of the ribs beside a corner.
#[derive(Clone, Copy)]
struct Spot { p: V2, o: V2, i: usize, t: f64, end: bool }
/// One block of the tower: its outline, its bays on the fronts and the flanks, and every spot round it, each rib one of them.
struct Stage { q: [f64; 4], round: f64, ring: Vec<V2>, spots: Vec<Spot> }
impl Stage {
    fn new(k: &Kit, q: [f64; 4]) -> Stage {
        let side = [q[2] - q[0], q[3] - q[1]];
        let round = ROUND.min(side[0].min(side[1]) * 0.18);
        Stage::with(k, q, side.map(|l| ((l - 2.0 * round) / BAY).round().max(1.0) as usize), round)
    }
    /// The same a step further in on every side: never narrower than eight tenths of this one.
    fn within(&self, k: &Kit) -> Stage { Stage::new(k, grow(self.q, -((self.q[2] - self.q[0]).min(self.q[3] - self.q[1]) * 0.1).min(2.0))) }
    fn with(k: &Kit, q: [f64; 4], n: [usize; 2], round: f64) -> Stage {
        let bits = k.m.pick(if k.lean == 2 { 3 } else { 4 }, 3, 1);
        let [x0, y0, x1, y1] = q;
        let mut spots = vec![];
        let mut i = 0;
        // (the south wall first, each wall from its left end, then the corner after it)
        let c = [[x1 - round, y0 + round], [x1 - round, y1 - round], [x0 + round, y1 - round], [x0 + round, y0 + round]];
        let a = [[x0 + round, y0], [x1, y0 + round], [x1 - round, y1], [x0, y1 - round]];
        for e in 0..4 {
            let (d, o) = ([[1.0, 0.0], [0.0, 1.0], [-1.0, 0.0], [0.0, -1.0]][e], [[0.0, -1.0], [1.0, 0.0], [0.0, 1.0], [-1.0, 0.0]][e]);
            let l = if e % 2 == 0 { x1 - x0 } else { y1 - y0 } - 2.0 * round;
            let m = n[e % 2];
            for j in 0..=m { let u = l * j as f64 / m as f64; spots.push(Spot { p: [a[e][0] + d[0] * u, a[e][1] + d[1] * u], o, i, t: 0.0, end: j == 0 || j == m }); i += 1 }
            for b in 1..bits { let t = std::f64::consts::FRAC_PI_2 * (e as f64 - 1.0 + b as f64 / bits as f64); spots.push(Spot { p: [c[e][0] + t.cos() * round, c[e][1] + t.sin() * round], o: [t.cos(), t.sin()], i: i - 1, t: b as f64 / bits as f64, end: false }) }
        }
        Stage { q, round, ring: rounded(q, [round; 4], bits), spots }
    }
    fn skin(&self) -> Skin<'static> { Skin { glass: "Glass", span: "Span", metal: "Mull", low: 0.44, high: FL - 0.44, bar: [0.035, 0.09], ..SKIN } }
    /// how far a rib stands out where it meets band `b`, and how far the band does there: a band is where the rib is not
    fn rib(&self, s: &Spot, b: i32) -> f64 { if s.end || (s.i as i32 + b).rem_euclid(2) == 0 { OVER } else { UNDER } }
    fn band(&self, s: &Spot, b: i32) -> f64 { if s.t > 0.0 || self.rib(s, b) == OVER { UNDER } else { OVER } }

    /// Some floors of the shaft: glass, and the weave in front of it.
    fn wall(&self, k: &mut Kit, f: [i32; 2]) {
        let z = [k.z(f[0]), k.z(f[1])];
        let fs = curtain::fronts(&self.ring, BAY / 2.0, true);
        curtain::skin(k, &fs, &self.skin(), f, z);
        let bands: Vec<i32> = (f[0] + 1..f[1]).filter(|b| (b - BASE) % EACH == 0).collect();
        let ribs = || self.spots.iter().filter(|s| s.t == 0.0);
        if !k.m.near() {
            // from further off a rib is one straight post, and a band ends at the ribs that lie over it
            let deep = OVER - 0.03;
            for s in ribs() { let o = [s.o[0], s.o[1], 0.0]; let w = if s.end { OVER } else { deep }; k.m.obox(k.m.pick("", "RibM", "RibF"), add(at(s.p, z[0]), mul(o, (w - 0.08) / 2.0)), [-o[1], o[0], 0.0], mul(o, -1.0), [0.0, 0.0, 1.0], 2.0 * HALF, w + 0.08, z[1] - z[0], "btk") }
            if k.m.l == 2 { for b in &bands { let y = k.z(*b); for s in sides(&self.ring) { k.quad(&s, "BandF", s.span(UNDER), [y - HALF, y + HALF], UNDER) } } return }
            for b in &bands { for j in 0..self.spots.len() {
                let (a, c) = (self.spots[j], self.spots[(j + 1) % self.spots.len()]);
                let l = (c.p[0] - a.p[0]).hypot(c.p[1] - a.p[1]);
                let over = |s: &Spot| if s.t == 0.0 && self.rib(s, b / EACH) == OVER { HALF / l } else { 0.0 };
                let cut = |s: &Spot, t: f64| Spot { p: lerp2(a.p, c.p, t), ..*s };
                let w = if a.t > 0.0 || c.t > 0.0 || a.end && c.end { UNDER } else { OVER };
                self.level(k, &cut(&a, over(&a).min(0.5)), &cut(&c, 1.0 - over(&c).min(0.5)), "BandM", [w; 2], [k.z(*b) - HALF, k.z(*b) + HALF]);
            } }
            return;
        }
        seal(k, &self.ring, "Mull", FL - 0.44, f);
        let mid = (OVER + UNDER) / 2.0;
        for s in ribs() {
            if s.end { self.strip(k, s, "Rib", [OVER; 2], z); continue }
            let (mut y, mut o) = (z[0], mid);
            for b in &bands { let (y1, o1) = (k.z(*b), self.rib(s, b / EACH)); self.strip(k, s, "Rib", [o, o1], [y, y1]); (y, o) = (y1, o1) }
            self.strip(k, s, "Rib", [o, mid], [y, z[1]]);
        }
        let n = self.spots.len();
        for b in &bands { for j in 0..n {
            let (a, c) = (&self.spots[j], &self.spots[(j + 1) % n]);
            self.level(k, a, c, "Band", [self.band(a, b / EACH), self.band(c, b / EACH)], [k.z(*b) - HALF, k.z(*b) + HALF]);
        } }
    }
    /// A piece of a rib: its front, which may lean, and its two sides.
    fn strip(&self, k: &mut Kit, s: &Spot, mat: &str, w: V2, z: V2) {
        let d = [-s.o[1], s.o[0]];
        let q = |x: f64, w: f64, z: f64| [s.p[0] + d[0] * x + s.o[0] * w, s.p[1] + d[1] * x + s.o[1] * w, z];
        let h = HALF;
        k.m.quad(mat, q(-h, w[0], z[0]), q(h, w[0], z[0]), q(h, w[1], z[1]), q(-h, w[1], z[1]));
        k.m.quad(mat, q(h, w[0], z[0]), q(h, -0.08, z[0]), q(h, -0.08, z[1]), q(h, w[1], z[1]));
        k.m.quad(mat, q(-h, -0.08, z[0]), q(-h, w[0], z[0]), q(-h, w[1], z[1]), q(-h, -0.08, z[1]));
    }
    /// A piece of a band between two spots: its front, its top and its underside.
    fn level(&self, k: &mut Kit, a: &Spot, b: &Spot, mat: &str, w: V2, z: V2) {
        let p = |s: &Spot, w: f64, z: f64| [s.p[0] + s.o[0] * w, s.p[1] + s.o[1] * w, z];
        k.m.quad(mat, p(a, w[0], z[0]), p(b, w[1], z[0]), p(b, w[1], z[1]), p(a, w[0], z[1]));
        k.m.quad(mat, p(a, w[0], z[1]), p(b, w[1], z[1]), p(b, -0.08, z[1]), p(a, -0.08, z[1]));
        // (high up on a very large tower nobody sees under a band)
        if k.m.near() && (k.lean < 2 || z[0] < 50.0) { k.m.quad(mat, p(a, -0.08, z[0]), p(b, -0.08, z[0]), p(b, w[1], z[0]), p(a, w[0], z[0])) }
    }
    /// The band that closes a stage at floor `f`, in front of all its ribs, and the roof behind it. `under`: another stage stands on it.
    fn close(&self, k: &mut Kit, f: i32, under: bool) {
        let (z, h) = (k.z(f), if under { 1.0 } else { 1.3 });
        let w = k.m.pick(OVER + 0.06, OVER + 0.06, 0.12);
        k.roof(&self.ring, z, h, "Rib", "Rib", "Roof", under);
        for s in sides(&self.ring) { self.lip(k, &s, w, [z - HALF, z + h + 0.14]) }
    }
    /// a deep band: front, top, underside
    fn lip(&self, k: &mut Kit, s: &Side, w: f64, z: V2) {
        k.quad(s, "Rib", s.span(w), z, w);
        k.strip(s, "Rib", None, -0.1, w, z[1], true);
        if k.m.mid() { k.strip(s, "Rib", None, -0.1, w, z[0], false) }
    }
    /// The top: the ribs run on with no band between them, past a tall storey of glass a little behind them, up to a flat roof
    /// that ends flush with them. The rounded corners are solid.
    fn crown(&self, k: &mut Kit, f: [i32; 2]) {
        const IN: f64 = 0.60;
        let (z0, z1) = (k.z(f[0]), k.z(f[1]));
        let w = k.m.pick(OVER, OVER, UNDER + 0.02);
        let ss = sides(&self.ring);
        let (sill, soffit, lid) = (z0 + HALF, z1 - 0.40, z1 + 1.44);
        // the glass
        let g = Skin { low: 0.30, high: FL - 0.30, ..self.skin() };
        for a in &curtain::fronts(&rounded(grow(self.q, -IN), [(self.round - IN).max(0.3); 4], k.m.pick(2, 2, 1)), BAY / 2.0, true) { if a.s.l > 2.0 { curtain::wall(k, a, &g, f, [sill - 0.1, soffit + 0.1]) } }
        // the last band under it, and the flat roof
        for s in &ss {
            k.quad(s, "Rib", s.span(w), [z0 - HALF, sill], w);
            k.strip(s, "Rib", None, -IN - 0.1, w, sill, true);
            if k.m.mid() { k.strip(s, "Rib", None, -0.1, w, z0 - HALF, false); k.strip(s, "Soffit", None, -IN - 0.1, w, soffit, false) }
            self.lip(k, s, w, [soffit, lid]);
        }
        // the ribs, and the corners between them
        let mat = k.m.pick("Rib", "RibM", "RibF");
        for s in self.spots.iter().filter(|s| s.t == 0.0) {
            let (d, a) = ([-s.o[1], s.o[0], 0.0], -IN - 0.05);
            let c = [s.p[0] + s.o[0] * (a + w) / 2.0, s.p[1] + s.o[1] * (a + w) / 2.0, sill];
            k.m.obox(mat, c, d, [-s.o[0], -s.o[1], 0.0], [0.0, 0.0, 1.0], HALF * 2.0, w - a, soffit - sill, "btk");
        }
        let n = self.spots.len();
        for j in 0..n { let (a, c) = (&self.spots[j], &self.spots[(j + 1) % n]); if a.t > 0.0 || c.t > 0.0 || a.end && c.end { let p = |s: &Spot, z: f64| [s.p[0] + s.o[0] * w, s.p[1] + s.o[1] * w, z]; k.m.quad(mat, p(a, sill), p(c, sill), p(c, soffit), p(a, soffit)) } }
        k.roof(&self.ring, z1, lid - 0.14 - z1, "Rib", "Rib", "Roof", false);
    }
}
/// The undersides of the panels between two floors: the glass stands a little behind them, and from the street one would see past it.
fn seal(k: &mut Kit, ring: &[V2], mat: &str, high: f64, f: [i32; 2]) {
    if !k.m.near() { return }
    // (on a very large tower not where that is thinner than anyone sees)
    for s in sides(ring) { for y in (f[0]..f[1]).filter(|y| k.lean < 2 || *y < 35).collect::<Vec<_>>() { k.strip(&s, mat, None, -0.065, 0.0, k.z(y) + high, false) } }
}

/// The portals of a wall of the base: about two bays of the shaft each, an odd number on the main front.
fn portals(s: &Side) -> (Vec<V2>, f64) {
    let e = (s.l * 0.05).clamp(0.5, 1.1);
    let l = s.l - 2.0 * e;
    let mut n = (l / 6.2).round().max(1.0) as usize;
    if s.main() && n % 2 == 0 { n = if l / (n as f64 + 1.0) > 3.9 { n + 1 } else { n - 1 } }
    let (b, p) = (l / n as f64, 0.55);
    ((0..n).map(|i| [e + b * i as f64 + p, e + b * (i as f64 + 1.0) - p]).collect(), b)
}
/// The base: a frame of stone portals three floors high and more, shops and the hall in them, a row of windows over them. `end`: nothing stands on it;
/// `sheer`: what does stands on its very edge, so it has no parapet.
fn foot(k: &mut Kit, q: [f64; 4], base: i32, end: bool, sheer: bool) {
    k.foot(base);
    let ring = rounded(q, [0.9f64.min((q[2] - q[0]).min(q[3] - q[1]) * 0.12); 4], k.m.pick(if k.lean == 2 { 3 } else { 4 }, 3, 1));
    let ss = sides(&ring);
    let z = k.z(base);
    let top = z - 0.50;
    let y = GH - 0.55;
    let head = if base > 1 { top - 0.95 } else { y };
    let deep = 0.62;
    for s in &ss {
        let u = s.span(0.0);
        if s.l < 2.6 { k.quad(s, "Stone", u, [0.0, top], 0.0); continue }
        let (cols, _) = portals(s);
        let street = s.street();
        let mid = if s.main() { cols.len() / 2 } else { usize::MAX };
        let wide = cols[0][1] - cols[0][0];
        let win = Win { panes: Panes::Leaves((wide / 1.5).round().clamp(1.0, 6.0) as u8), frame: "Metal", bar: 0.09, sill: "Stone", ..WIN };
        let holes: Vec<Hole> = cols.iter().map(|c| hole(*c, if street { 0.0 } else { 1.0 }, head)).collect();
        let mut rows = vec![[if street { 0.35 } else { 1.0 }, y - 0.25]];
        for f in 1..base { rows.push([k.z(f) + 0.35, if f + 1 == base { head } else { k.z(f) + FL - 0.35 }]) }
        k.tall(s, &Tall { mat: "Stone", back: "Metal", u, z: [0.0, top], w: 0.0, deep, low: if street { y } else { 0.0 }, win: &win }, &holes, &rows);
        if !street { continue }
        if !k.m.mid() { if s.main() { k.info.doors.push(s.p(s.l / 2.0, 0.0)) } continue }
        for (i, h) in holes.iter().enumerate() {
            let g = hole(h.u, 0.0, y);
            if i == mid {
                k.cheeks(s, "Stone", h.u, [-deep, 0.0], [0.0, y]);
                let w = Win { panes: Panes::Leaves(win_leaves(wide)), glass: "Lobby", sill: "", deep, ..win };
                k.quad(s, "Metal", h.u, [y - 0.25, y], -deep + 0.02);
                k.win(s, &hole(h.u, 0.02, y - 0.25), 0.0, "Stone", &w);
                k.doorway(s, h.mid(), 1.5f64.min(wide / 2.0 - 0.2), -deep, 3.6, 0.35, "Metal");
                if k.m.near() { k.marquee(s, [h.u[0] + 0.1, h.u[1] - 0.1], -deep, y - 0.55, 1.9, 0.30, "Metal") }
            } else { k.shop(s, &g, 0.0, "Stone", &Shop { frame: "Metal", foot: "Foot", deep, pane: 1.5, ..SHOP }, Some(if i % 2 == 0 { 0.15 } else { 0.85 })) }
        }
    }
    // a joint of shadow over the portals, and a plain deep cornice
    let c = k.ledge(&ss, "Stone", top, 0.0, &[[0.30, 0.10], [0.42, 0.34]]);
    let h = c - z + if sheer { 0.0 } else { 0.75 };
    k.roof(&ring, z, h, "Stone", "Stone", "Roof", !end);
    // (the underside of its coping: from the street one would see past it)
    if k.m.near() { for s in &ss { k.strip(s, "Stone", None, 0.0, 0.06, z + h - 0.02, false) } }
    if k.m.near() { for s in ss.iter().filter(|s| s.l >= 2.6 && s.street()) { let (cols, _) = portals(s); let mut x = s.u0(0.05); for c in cols.iter().chain([&[s.u1(0.05); 2]]) { if c[0] - x > 0.1 { k.bx(s, "Foot", [x, c[0]], [0.0, 0.05], [0.0, 0.6], "kb") } x = c[1] } } }
    k.area(&ring, base);
}
fn win_leaves(wide: f64) -> u8 { (wide / 1.5).round().clamp(1.0, 6.0) as u8 }

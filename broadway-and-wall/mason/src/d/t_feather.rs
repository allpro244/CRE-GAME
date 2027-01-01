//! FEATHERED TOP, after Steinway Tower, 111 West 57th Street, New York (SHoP, 2021): a slender blade whose two flanks are
//! rows of terracotta pilasters with bronze between them, whose front and back are glass between bronze lines, and whose
//! front steps back near the top in two to four thin layers, some two metres each time, shorter and shorter. At every step the
//! pilasters of the front rise past the terrace and end in slanting tips. The last roof lies behind a low rail in front and
//! walls of terracotta that rise gently toward the back, where a few pilasters go on past them. It stands on a base of
//! limestone with slim round arches. The steps are in the top three tenths of the floors.
use crate::curtain::{self, Front, Skin, SKIN};
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot, Tray};
use std::f64::consts::PI;

const GH: f64 = 5.8;
const FL: f64 = 3.6;
const BASE: i32 = 5;
/// from pilaster to pilaster on a flank, which is also how far a layer of the front stands back; half its width; how far out it stands
const PITCH: f64 = 2.05;
const HALF: f64 = 0.30;
const OUT: f64 = 0.22;
/// the same on the front and the back, where they are slim and two panes of glass apart
const WIDE: f64 = 3.0;
const SLIM: f64 = 0.24;
const LESS: f64 = 0.22;
/// how far its last roof lies under the rail in front
const RIM: f64 = 1.5;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.5, lot.d / 2.0 - 0.5, lot.floors as i32);
    let q = [-hw, -hd, hw, hd];
    let base = BASE.min(n);
    foot(&mut k, q, base, n == base, lot.under && n > base);
    if n == base { return k.info }
    let s = Blade::new(grow(q, if lot.under { -OUT } else { -(lot.w.min(lot.d) * 0.03).clamp(0.55, 1.0) }));
    if lot.under {
        s.walls(&mut k, 0, [base, n], base, true);
        s.close(&mut k, n);
        k.area(&block(s.at(0), 0.0), n - base);
        return k.info;
    }
    // how many layers, and the floor each ends at: each a sixth shorter than the one under it, the last of two 8 floors at most
    let steps = (if n < 50 { 2 } else if n < 80 { 3 } else { 4 }).min((0.40 * s.n as f64) as i32).max(1);
    let share = |j: i32| 1.2f64.powi(steps - 1 - j);
    let all: f64 = (0..steps).map(share).sum();
    let part = (n as f64 * if steps < 3 { 0.25 } else { 0.29 }).min(if steps < 3 { 8.0 * all } else { f64::MAX }).round() as i32;
    let mut ends = vec![n - part];
    let mut sum = 0.0;
    for j in 0..steps { sum += share(j) / all * part as f64; ends.push(n - part + sum.round() as i32) }
    let mut f = base;
    for (j, e) in ends.iter().enumerate() {
        s.walls(&mut k, j, [f, *e], base, j + 1 == ends.len());
        if j + 1 < ends.len() { s.terrace(&mut k, j, *e) } else { s.crown(&mut k, j, *e) }
        k.area(&block(s.at(j), 0.0), e - f);
        f = *e;
    }
    k.info
}

/// The tower: its plan, the bays of its flanks, and of its front.
struct Blade { q: [f64; 4], n: usize, by: f64, m: usize }
impl Blade {
    fn new(q: [f64; 4]) -> Blade {
        let (w, d) = (q[2] - q[0], q[3] - q[1]);
        let n = (d / PITCH + 0.05).floor().max(2.0) as usize;
        Blade { q, n, by: d / n as f64, m: (w / WIDE).round().max(1.0) as usize }
    }
    /// its plan after `j` steps
    fn at(&self, j: usize) -> [f64; 4] { let [x0, y0, x1, y1] = self.q; [x0, y0 + self.by * j as f64, x1, y1] }
    fn flank(s: &Side) -> bool { s.o[0].abs() > 0.5 }
    /// where the pilasters of a wall stand
    fn lines(&self, s: &Side) -> Vec<f64> { let n = if Blade::flank(s) { (s.l / self.by).round() as usize } else { self.m }; (0..=n).map(|i| s.l * i as f64 / n as f64).collect() }
    /// a pilaster's span along its wall: at a corner it goes round it
    fn wide(s: &Side, u: f64) -> V2 {
        let h = if Blade::flank(s) { HALF } else { SLIM };
        // (0.61 m with what goes round: under 0.55 it would leave from far away, and the corner with it)
        if u < 0.01 { [s.u0(OUT), HALF * 1.3] } else if u > s.l - 0.01 { [s.l - HALF * 1.3, s.u1(OUT)] } else { [u - h, u + h] }
    }
    fn out(s: &Side, u: f64) -> f64 { if Blade::flank(s) || u < 0.01 || u > s.l - 0.01 { OUT } else { LESS } }
    /// The walls of some floors after `j` steps, over a base of `base` floors; `last`: no more steps.
    fn walls(&self, k: &mut Kit, j: usize, f: [i32; 2], base: i32, last: bool) {
        let z = [k.z(f[0]), k.z(f[1])];
        let whole = [k.z(base), z[1]];
        let (mut first, span) = (0, k.m.pick("Bronze", "BronzeM", "Bronze"));
        for s in sides(&block(self.at(j), 0.0)) {
            let flank = Blade::flank(&s);
            let lines = self.lines(&s);
            let n = if flank { lines.len() - 1 } else { 2 * self.m };
            let g = if flank { Skin { glass: "Glass", span, metal: span, low: 0.80, high: FL - 0.36, bar: [0.03, 0.05], far: "BronzeF", ..SKIN } }
                else { Skin { glass: "Glass", span, metal: span, low: 0.42, high: FL - 0.34, bar: [0.045, 0.16], far: "BronzeF", ..SKIN } };
            curtain::wall(k, &Front { s, n, first }, &g, f, z);
            // (the undersides of the panels between two floors: from the street one would see past the glass)
            if k.m.near() { for y in f[0]..f[1] { k.strip(&s, "Bronze", None, -0.065, 0.0, k.z(y) + g.high, false) } }
            first += n;
            if !k.m.near() {
                // from further off each is one piece from the base to where it ends (but the corner of the front is a new one at every step)
                let front = |u: f64| if flank { if s.o[0] > 0.0 { u } else { s.l - u } } else if s.o[1] < 0.0 { 0.0 } else { s.l };
                for u in &lines {
                    let v = front(*u);
                    if v < 0.01 { self.pilaster(k, &s, *u, z) } else if last || (flank && v < self.by * 1.5) { self.pilaster(k, &s, *u, whole) }
                }
                continue;
            }
            for u in &lines { self.pilaster(k, &s, *u, z); if flank { self.wave(k, &s, *u, f) } }
        }
    }
    /// A pilaster: a flat front between two slanting cheeks; from further off a plain one.
    fn pilaster(&self, k: &mut Kit, s: &Side, u: f64, z: V2) {
        let (r, o) = (Blade::wide(s, u), Blade::out(s, u));
        let end = u < 0.01 || u > s.l - 0.01;
        if k.m.l == 2 && !end && !Blade::flank(s) { k.pier(s, "TerraF", r, [-0.08, o], z, true); return }
        if !k.m.near() || end { k.bx(s, k.m.pick("Terra", "TerraM", "TerraF"), r, [-0.08, o], z, "kbt"); return }
        let h = (r[1] - r[0]) / 2.0;
        let p = [[-h, -0.08], [-h, o * 0.45], [-h * 0.55, o], [h * 0.55, o], [h, o * 0.45], [h, -0.08]];
        for w in p.windows(2) { let (a, b) = (w[0], w[1]); k.m.quad("Terra", s.at(u + a[0], a[1], z[0]), s.at(u + b[0], b[1], z[0]), s.at(u + b[0], b[1], z[1]), s.at(u + a[0], a[1], z[1])) }
    }
    /// The blocks on a pilaster of a flank, one a floor, that swell and thin in a long slow wave.
    fn wave(&self, k: &mut Kit, s: &Side, u: f64, f: [i32; 2]) {
        let i = (s.p(u, 0.0)[1] / self.by).round();
        let end = u < 0.01 || u > s.l - 0.01;
        let u = if u < 0.01 { (HALF - OUT) / 2.0 } else if end { s.l - (HALF - OUT) / 2.0 } else { u };
        // (on a very large tower one block for two floors)
        let two = 1 + (k.lean == 2) as i32;
        for y in (f[0]..f[1]).step_by(two as usize) {
            let v = 0.5 + 0.5 * (2.0 * PI * (y as f64 / 9.0 + i * 0.09)).sin();
            let (h, o) = (0.09 + 0.09 * v, 0.03 + 0.06 * v);
            let z = k.z(y);
            k.bx(s, "Terra", [u - h, u + h], [OUT, OUT + o], [z + 0.05, z + FL * two.min(f[1] - y) as f64 - 0.05], "kb");
        }
    }
    /// A pilaster that ends in the air: up to `z[1]`, its tip slanting back from there `tip` higher.
    fn fin(&self, k: &mut Kit, s: &Side, r: V2, w: V2, z: V2, tip: f64) {
        k.bx(s, "Terra", r, w, z, if k.m.mid() { "bt" } else { "b" });
        if !k.m.mid() { return }
        let p = |u: f64, w: f64, z: f64| s.at(u, w, z);
        let (a, b, y, t) = (w[0], w[1], z[1], z[1] + tip);
        k.m.quad("Terra", p(r[0], b, y), p(r[1], b, y), p(r[1], a, t), p(r[0], a, t));
        k.m.poly("Terra", &[p(r[1], b, y), p(r[1], a, y), p(r[1], a, t)]);
        k.m.poly("Terra", &[p(r[0], a, y), p(r[0], b, y), p(r[0], a, t)]);
        k.m.quad("Terra", p(r[1], a, y), p(r[0], a, y), p(r[0], a, t), p(r[1], a, t));
    }
    /// A low wall between two pilasters: bronze, with a rail of terracotta.
    fn low(&self, k: &mut Kit, s: &Side, u: V2, z: V2) {
        k.bx(s, "Bronze", u, [-0.22, 0.0], z, "bt");
        k.bx(s, "Terra", u, [-0.28, 0.08], [z[1] - 0.02, z[1] + 0.22], "");
        if !k.m.mid() { k.strip(s, "Terra", Some(u), -0.28, 0.08, z[1] + 0.22, true) }
    }
    /// Step `j` of the front ends at floor `f`: a shallow terrace, and the tips of its layer.
    fn terrace(&self, k: &mut Kit, j: usize, f: i32) {
        let z = k.z(f);
        let [x0, y0, x1, _] = self.at(j);
        k.m.poly("Roof", &[[x0, y0, z], [x1, y0, z], [x1, y0 + self.by, z], [x0, y0 + self.by, z]]);
        let ss = sides(&block(self.at(j), 0.0));
        self.low(k, &ss[0], [0.0, ss[0].l], [z, z + 0.85]);
        self.low(k, &ss[1], [0.0, self.by - HALF], [z, z + 0.85]);
        self.low(k, &ss[3], [ss[3].l - self.by + HALF, ss[3].l], [z, z + 0.85]);
        let s = ss[0];
        for u in self.lines(&s) {
            let end = u < 0.01 || u > s.l - 0.01;
            self.fin(k, &s, Blade::wide(&s, u), [-0.38, Blade::out(&s, u)], [z, z + if end { 1.9 } else { 1.5 }], if end { 1.0 } else { 0.7 });
        }
    }
    /// The top: a rail in front that ends like the layers under it, walls of terracotta on the flanks and the back that rise a
    /// little toward the back, the pilasters going on up to their coping, and three of the back's past it.
    fn crown(&self, k: &mut Kit, j: usize, f: i32) {
        let z = k.z(f);
        let q = self.at(j);
        let hi = ((q[2] - q[0]) * 0.14).clamp(3.4, 4.8);
        let ss = sides(&block(q, 0.0));
        k.m.poly("Roof", &block(q, 0.0).iter().map(|p| at(*p, z)).collect::<Vec<_>>());
        for s in &ss {
            let front = s.o[1] < -0.5;
            // how high the wall is at its left end, and at its right one
            let h = if front { [RIM; 2] } else if s.o[1] > 0.5 { [hi; 2] } else if s.o[0] > 0.0 { [RIM, hi] } else { [hi, RIM] };
            let up = |u: f64| z + h[0] + (h[1] - h[0]) * (u / s.l).clamp(0.0, 1.0);
            self.raked(k, s, if front { "Bronze" } else { "Terra" }, z, h);
            let lines = self.lines(s);
            let mat = k.m.pick("Terra", "TerraM", "TerraF");
            for (i, u) in lines.iter().enumerate() {
                let (r, o, end) = (Blade::wide(s, *u), Blade::out(s, *u), *u < 0.01 || *u > s.l - 0.01);
                if front { self.fin(k, s, r, [-0.38, o], [z, z + RIM + if end { 0.9 } else { 0.5 }], if end { 0.9 } else { 0.7 }); continue }
                // (past the coping: the corners of the back, and the two that divide it in three)
                let n = lines.len() - 1;
                if s.o[1] > 0.5 && (end || n > 2 && (i == n / 3 || i == n - n / 3)) {
                    let r = if end { [r[0] - 0.12 * (*u < 0.01) as u8 as f64, r[1] + 0.12 * (*u > 0.01) as u8 as f64] } else { [u - 1.5 * HALF, u + 1.5 * HALF] };
                    self.fin(k, s, r, [-0.44, o + 0.14], [z, up(*u) + 0.5], 0.7);
                } else { k.bx(s, mat, r, [-0.08, o], [z, up(r[0]).min(up(r[1])) - 0.05], "kbt") }
            }
        }
        let i = 0.60;
        k.info.trays.push(Tray { x0: q[0] + i, y0: q[1] + i, x1: q[2] - i, y1: q[3] - i, z: z + 0.02 });
    }
    /// A wall over the roof at `z` whose top slants from `h[0]` at its left end to `h[1]` at its right one, with a coping of terracotta.
    fn raked(&self, k: &mut Kit, s: &Side, mat: &str, z: f64, h: V2) {
        const T: f64 = 0.32;
        let far = k.m.l == 2;
        let mut face = |mat: &str, w: V2, lo: V2, hi: V2, out: bool| {
            let (a, b) = (s.span(w[0]), s.span(w[1]));
            let p = [s.at(a[0], w[0], z + lo[0]), s.at(a[1], w[0], z + lo[1]), s.at(b[1], w[1], z + hi[1]), s.at(b[0], w[1], z + hi[0])];
            if out { k.m.poly(mat, &p) } else { k.m.poly(mat, &[p[1], p[0], p[3], p[2]]) }
        };
        let (over, lip) = (if far { 0.16 } else { OUT + 0.08 }, [h[0] - 0.24, h[1] - 0.24]);
        face(mat, [0.0; 2], [0.0; 2], h, true);
        face("Terra", [-T; 2], [0.0; 2], h, false);
        face("Terra", [over; 2], lip, h, true);
        face("Terra", [over, -T], h, h, true);
        if !far { face("Terra", [over, 0.0], lip, lip, false) }
    }
    /// The plain top of a wing: a rail of terracotta over its pilasters.
    fn close(&self, k: &mut Kit, f: i32) {
        let z = k.z(f);
        let ring = block(self.at(0), 0.0);
        k.roof(&ring, z, 1.15, "Terra", "Terra", "Roof", false);
        for s in sides(&ring) {
            for u in self.lines(&s) { k.bx(&s, "Terra", Blade::wide(&s, u), [-0.08, Blade::out(&s, u)], [z, z + 0.62], "kbt") }
            let w = OUT + 0.10;
            k.quad(&s, "Terra", s.span(w), [z + 0.62, z + 1.30], w);
            k.strip(&s, "Terra", None, -0.3, w, z + 1.30, true);
            if k.m.mid() { k.strip(&s, "Terra", None, 0.0, w, z + 0.62, false) }
        }
    }
}

/// The bays of a wall of the base: an odd number on the main front, whose middle is the door.
fn bays(s: &Side) -> (usize, f64, f64) {
    let e = (s.l * 0.05).clamp(0.45, 1.0);
    let l = s.l - 2.0 * e;
    let mut n = (l / 3.9).round().max(1.0) as usize;
    if s.main() && n % 2 == 0 { n = if l / (n as f64 + 1.0) > 2.9 { n + 1 } else { n - 1 } }
    (n, l / n as f64, e)
}
/// The limestone base: slim round arches from the first floor up, shops and the hall under them. `end`: nothing stands on it; `sheer`: what does stands on its very edge, so it has no parapet.
fn foot(k: &mut Kit, q: [f64; 4], base: i32, end: bool, sheer: bool) {
    k.foot(base);
    let ring = block(q, 0.0);
    let ss = sides(&ring);
    let z = k.z(base);
    let top = z - 0.55;
    let low = GH - 0.75;
    let head = top - 0.70;
    let deep = 0.55;
    for s in &ss {
        let (n, b, e) = bays(s);
        let pier = (b * 0.30).clamp(0.8, 1.2);
        let cols: Vec<V2> = (0..n).map(|i| [e + b * i as f64 + pier / 2.0, e + b * (i as f64 + 1.0) - pier / 2.0]).collect();
        let r = (cols[0][1] - cols[0][0]) / 2.0;
        let mid = if s.main() { n / 2 } else { usize::MAX };
        let (u, street) = (s.span(0.0), s.street());
        let win = Win { panes: Panes::Leaves(if r > 1.7 { 3 } else { 2 }), frame: "Bronze", bar: 0.08, sill: "Stone", over: Over::Ring("Stone", 0.24), ..WIN };
        // (a base of one floor has no arches, a base of two low ones)
        let arch = if base > 2 { r } else if base == 2 { r * 0.35 } else { 0.0 };
        let tall = |i: usize| i == mid && base > 2;
        let rows: Vec<V2> = (1..base).map(|f| [k.z(f) + 0.45, if f + 1 == base { head } else { k.z(f) + FL - 0.35 }]).collect();
        let shops: Vec<Hole> = cols.iter().map(|c| hole(*c, if street { 0.0 } else { 1.1 }, low)).collect();
        let over = |c: &V2| Hole { u: *c, z: [GH + 0.45, head], arch };
        if !k.m.mid() {
            if base > 1 { k.tall(s, &Tall { mat: "Stone", back: "Bronze", u, z: [GH, top], w: 0.0, deep, low: 0.0, win: &win }, &cols.iter().map(over).collect::<Vec<_>>(), &rows) }
            k.windows(s, &Grid { mat: "Stone", u, z: [0.0, if base > 1 { GH } else { top }], cols: &cols, rows: &[[if street { 0.3 } else { 1.1 }, low]], win: &Win { glass: if street { "Shop" } else { "Glass" }, over: Over::None, ..win }, ..GRID });
            if s.main() { k.info.doors.push(s.p(s.l / 2.0, 0.0)) }
            continue;
        }
        let mut x = u[0];
        for (i, c) in cols.iter().enumerate() {
            let p = [x, if i + 1 == n { u[1] } else { (c[1] + cols[i + 1][0]) / 2.0 }];
            x = p[1];
            if tall(i) {
                // the entrance: one arch from the pavement to the top
                let rows = [vec![[0.0, GH - 0.5]], (1..base).map(|f| [k.z(f) - 0.2, k.z(f) + FL - 0.45]).collect()].concat();
                let h = Hole { u: *c, z: [0.0, head], arch: r };
                k.tall(s, &Tall { mat: "Stone", back: "Bronze", u: p, z: [0.0, top], w: 0.0, deep: 0.8, low: 0.0, win: &Win { glass: "Lobby", ..win } }, &[h], &rows);
                k.doorway(s, h.mid(), 1.3f64.min(r - 0.08), -0.8, 3.7, 0.30, "Bronze");
                continue;
            }
            if base > 1 { k.tall(s, &Tall { mat: "Stone", back: "Bronze", u: p, z: [GH, top], w: 0.0, deep, low: 0.0, win: &win }, &[over(c)], &rows) }
            k.panel(s, "Stone", p, [0.0, if base > 1 { GH } else { top }], 0.0, &shops[i..=i]);
            if i == mid { k.entrance(s, &shops[i], 0.0, "Stone", &Entry { wide: 2.2, frame: "Bronze", cover: Cover::Metal("Bronze"), ..ENTRY }) }
            else if street { k.shop(s, &shops[i], 0.0, "Stone", &Shop { frame: "Bronze", foot: "Foot", deep: 0.40, pane: 1.4, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) }
            else { k.win(s, &shops[i], 0.0, "Stone", &Win { over: Over::None, ..win }) }
        }
        // a course over the street, broken by the entrance
        let parts = if s.main() && base > 2 { let m = (n / 2) as f64; vec![s.part(0.0, e + b * m + pier * 0.3), s.part(e + b * (m + 1.0) - pier * 0.3, s.l)] } else { vec![*s] };
        if base > 1 { for p in parts { if p.l > 0.3 { k.ledge(&[p], "Stone", GH - 0.40, 0.0, &[[0.14, 0.08], [0.22, 0.20]]); } } }
        if k.m.near() { let mut x = s.u0(0.06); for (i, c) in cols.iter().chain([&[s.u1(0.06); 2]]).enumerate() { if (street || i == 0 || i == n) && c[0] - x > 0.1 { k.bx(s, "Foot", [x, c[0]], [0.0, 0.06], [0.0, 0.7], "kb") } x = c[1] } }
    }
    let y = k.ledge(&ss, "Stone", top, 0.0, &[[0.22, 0.12], [0.20, 0.32], [0.18, 0.46]]);
    let h = y - z + if sheer { 0.0 } else { 0.8 };
    k.roof(&ring, z, h, "Stone", "Stone", "Roof", !end);
    // (the underside of its coping: from the street one would see past it)
    if k.m.near() { for s in &ss { k.strip(s, "Stone", None, 0.0, 0.06, z + h - 0.02, false) } }
    k.area(&ring, base);
}

//! SLENDER BRICK TOWER, after Carnegie Hall Tower, West 57th Street, New York, 1990: a slim shaft of coloured brick, crossed at every
//! third floor by a belt of light stone or by a pair of deep red and dark green glazed courses, wide windows in dark green metal,
//! and at the top tall piers under an open cornice of slanting metal rods. A broad building has its windows by twos between wider
//! piers. Shapes: one straight slab; one that steps in by a bay at three quarters of its height; cut corners.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.0;
const FL: f64 = 3.4;
/// how far the piers stand out of the wall between them
const OUT: f64 = 0.20;
const PIER: f64 = 0.92;
const PITCH: f64 = 3.35;
/// how far the windows stand behind the wall
const DEEP: f64 = 0.34;
const SILL: f64 = 0.72;
const HEAD: f64 = 2.82;
/// a belt of light stone at every so many floors, and the pair of glazed courses half way between two
const BELT: i32 = 6;

/// How the walls of this building are divided: windows by twos on a broad one, and the brick at the ends of a front and of a side.
struct Look { pair: bool, end: V2 }
impl Look {
    fn of(q: [f64; 4], pair: bool) -> Look { Look { pair, end: [q[2] - q[0], q[3] - q[1]].map(|l| if pair { cl(l * 0.05, 1.3, 2.0) } else { cl(l * 0.075, 0.95, 1.65) }) } }
    fn end(&self, s: &Side) -> f64 { self.end[(s.o[0].abs() > 0.5) as usize] }
    /// from one bay to the next, and the pier between two
    fn pitch(&self) -> V2 { if self.pair { [6.7, 1.45] } else { [PITCH, PIER] } }
    fn bay(&self, l: f64, end: f64) -> f64 { let [p, w] = self.pitch(); let inner = l - 2.0 * end + w; inner / if self.pair { (inner / p).round().max(1.0) } else { round_even(inner / p).max(1.0) } }
    /// The bays of a wall between its piers.
    fn bays(&self, s: &Side) -> Vec<V2> {
        if s.cut() {
            let end = 0.62;
            if s.l - 2.0 * end < 1.0 { return vec![] }
            let n = ((s.l + PIER - 2.0 * end) / PITCH).round().max(1.0);
            let b = (s.l - 2.0 * end + PIER) / n;
            return (0..n as usize).map(|i| { let a = end + b * i as f64; [a, a + b - PIER] }).collect();
        }
        let end = self.end(s);
        if s.l - 2.0 * end < 1.0 { return vec![] }
        let (b, w) = (self.bay(s.l, end), self.pitch()[1]);
        let n = ((s.l - 2.0 * end + w) / b).round() as usize;
        (0..n).map(|i| { let a = end + b * i as f64; [a, a + b - w] }).collect()
    }
    /// The windows of a wall.
    fn cols(&self, s: &Side) -> Vec<V2> { let b = self.bays(s); if self.pair && !s.cut() { split(&b, 2, 0.60) } else { b } }
}
/// The piers between the bays, and the broad ones at the corners.
fn piers(s: &Side, c: &[V2], out: f64) -> Vec<V2> {
    let mut v = vec![];
    let mut x = s.u0(out);
    for c in c { v.push([x, c[0]]); x = c[1] }
    v.push([x, s.u1(out)]);
    v
}
/// A rectangle with all four corners cut, `c` along each side.
fn oct(r: [f64; 4], c: f64) -> Vec<V2> { let [x0, y0, x1, y1] = r; vec![[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]] }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (n, slim) = (lot.floors as i32, lot.w.min(lot.d));
    // the walls stand a little inside the lot, the great cornice hangs over it
    let back = 0.30 + OUT + cl((slim - 12.0) * 0.05, 0.0, 0.80);
    let q = [back - lot.w / 2.0, back - lot.d / 2.0, lot.w / 2.0 - back, lot.d / 2.0 - back];
    let out = cl(slim * 0.115, 1.05, 2.7).min(back + 1.54);
    let base = if n >= 22 { 3 } else if n >= 7 { 2 } else { 1 };
    k.foot(base);
    let cut = if lot.shape == 3 { cl(slim * 0.15, 1.25, 3.4) } else { 0.0 };
    let plan = |r: [f64; 4]| if cut > 0.0 { oct(r, cut) } else { block(r, 0.0) };
    let crown = if lot.under { 0 } else if n - base >= 26 { 4 } else if n - base >= 20 { 3 } else if n - base >= 12 { 2 } else if n - base >= 3 { 1 } else { 0 };
    // shape 2: a whole bay in, a little where there is no room for one, on a floor where a course would be
    let size = [q[2] - q[0], q[3] - q[1]];
    let one = Look::of(q, false);
    let set = [0, 1].map(|i| { let b = one.bay(size[i], one.end[i]); if size[i] - 2.0 * b > (size[i] * 0.58).max(8.6) { b } else { 0.0 } });
    let step = if lot.shape == 2 && set[0] + set[1] > 0.0 && n >= 24 && !lot.under { let (h, most) = (BELT / 2, n - crown - 3); let f = base + h * ((n as f64 * 0.75 - base as f64) / h as f64).round() as i32; if f > most { f - h } else { f } } else { 0 };
    let set = set.map(|v| if v > 0.0 { v } else { 0.95 });
    let look = if step > 0 { one } else { Look::of(q, slim > 28.0) };
    let ring = plan(q);
    let ss = sides(&ring);
    foot(&mut k, &ss, &look, lot.ground, base);
    let mut z = k.ledge(&ss, "Stone", k.z(base) - 0.42, 0.0, &[[0.20, OUT + 0.08], [0.16, OUT + 0.24], [0.16, OUT + 0.14]]);
    let mut f0 = base;
    let mut up = ring;
    if step > 0 {
        z = shaft(&mut k, &ss, &look, z, f0..step, base);
        terrace(&mut k, &up, &ss, z);
        k.area(&up, step);
        f0 = step;
        up = plan([q[0] + set[0], q[1] + set[1], q[2] - set[0], q[3] - set[1]]);
    }
    let ss = sides(&up);
    let y = shaft(&mut k, &ss, &look, z, f0..n - crown, f0);
    k.area(&up, n - step);
    if lot.under { k.roof(&up, k.z(n), 1.0, "Wall", "Stone", "Roof", true); return k.info }
    if crown > 0 { row(&mut k, &ss, &look, y, n - crown..n) }
    k.info.eaves = k.z(n);
    let end = k.z(n);
    top(&mut k, &up, &ss, end, out);
    k.info
}

// ------------------------------------------------------------------------------------------------------------ the walls
/// A flat band across a wall and over its piers.
fn band(k: &mut Kit, s: &Side, c: &[V2], mat: &str, z: V2, w: f64) {
    if !k.m.near() { k.quad(s, mat, s.span(OUT + w), z, OUT + w); return }
    for p in piers(s, c, OUT + w) { k.quad(s, mat, p, z, OUT + w) }
    for c in c { k.quad(s, mat, *c, z, w) }
}
/// Some floors of brick with their windows. Returns where the wall over them starts.
fn shaft(k: &mut Kit, ss: &[Side], look: &Look, z0: f64, f: Range<i32>, base: i32) -> f64 {
    if f.is_empty() { return z0 }
    let z = [z0, k.z(f.end)];
    let rows = k.rows(f.start, f.end, SILL, HEAD);
    // (none close under the stone of the last floors)
    let at = |i: i32| if i > base && i > f.start && i < f.end - 1 { (i - base) % BELT } else { -1 };
    for s in ss {
        let (c, b) = (look.cols(s), look.bays(s));
        let win = Win { panes: Panes::Chicago, frame: "Frame", deep: DEEP, bar: k.m.pick(0.0, 0.09, 0.0), ..WIN };
        if k.m.near() { punched(k, s, z, &c, &rows) } else { k.windows(s, &Grid { u: s.span(0.0), z, cols: &c, rows: &rows, win: &win, ..GRID }) }
        let p = piers(s, &b, OUT);
        // (from afar the piers lie in the wall, whose own colour is the same)
        if k.m.l < 2 { for p in &p { k.bx(s, "Wall", *p, [0.0, OUT], z, "kbt") } } else { for p in &p { k.quad(s, "WallF", *p, z, OUT) } if p.len() > 1 { k.cheeks(s, "WallF", [p[0][1], p[p.len() - 1][0]], [0.0, OUT], z) } }
        // half way between two belts a red and a green course together, under the windows
        for i in f.clone().filter(|i| at(*i) == BELT / 2) {
            let y = k.z(i);
            if k.m.l == 2 { band(k, s, &b, "Duo", [y - 0.26, y + 0.62], 0.02); continue }
            band(k, s, &b, "Red", [y - 0.26, y + 0.20], 0.02);
            band(k, s, &b, "Green", [y + 0.20, y + 0.62], 0.02);
        }
    }
    // the belts of light stone
    for i in f.clone().filter(|i| at(*i) == 0) { k.steps(ss, "Stone", k.z(i) - 0.24, 0.0, &[[0.66, OUT + 0.08], [0.16, OUT + 0.20]]); }
    z[1]
}
/// The brick of a wall close up with its windows: a wide light between two narrow ones, deep in the wall. (The sides of the
/// windows and the uprights of their frames go up behind the brick between two floors in one piece.)
fn punched(k: &mut Kit, s: &Side, z: V2, c: &[V2], rows: &[V2]) {
    let (back, t) = (-DEEP - 0.05, 0.045);
    for p in piers(s, c, 0.0) { if p[0] < 0.01 || p[1] > s.l - 0.01 || p[1] - p[0] < 0.7 { k.quad(s, "Wall", p, z, 0.0) } }
    for c in c {
        let col = [z[0], rows[rows.len() - 1][1]];
        k.cheeks(s, "Wall", *c, [back, 0.0], col);
        let (a, b) = (c[0], c[1]);
        let n = cl(0.62 / (b - a), 0.2, 0.3) * (b - a);
        let bars = if s.street() { vec![a + t, a + n, b - n, b - t] } else { vec![a + t, (a + b) / 2.0, b - t] };
        if k.lean < 2 || s.street() { for u in bars { k.quad(s, "Frame", [u - t, u + t], col, -DEEP) } }
        let mut y = z[0];
        for r in rows {
            k.quad(s, "Wall", *c, [y, r[0]], 0.0);
            k.strip(s, "Wall", Some(*c), back, 0.0, r[0], true);
            k.strip(s, "Wall", Some(*c), back, 0.0, r[1], false);
            k.next();
            k.pane(s, "Glass", *c, *r, back, 0.05);
            if s.street() { k.quad(s, "Frame", *c, [r[0], r[0] + 0.10], -DEEP + 0.01); k.quad(s, "Frame", *c, [r[1] - 0.09, r[1]], -DEEP + 0.01) }
            y = r[1];
        }
        k.quad(s, "Wall", *c, [y, z[1]], 0.0);
    }
}
/// The last row: tall piers of brick with tall windows behind them.
fn row(k: &mut Kit, ss: &[Side], look: &Look, z0: f64, f: Range<i32>) {
    let y = k.ledge(ss, "Stone", z0 - 0.16, 0.0, &[[0.40, OUT + 0.10], [0.14, OUT + 0.20]]);
    let z = [y, k.z(f.end) + 0.1];
    for s in ss {
        let c = look.cols(s);
        let holes: Vec<Hole> = c.iter().map(|c| hole(*c, y + 0.30, z[1] - 0.70)).collect();
        let win = Win { panes: Panes::Leaves(2), frame: "Frame", bar: k.m.pick(0.10, 0.10, 0.0), sill: "", ..WIN };
        k.tall(s, &Tall { mat: "Wall", back: "Frame", u: s.span(0.0), z, w: 0.0, deep: 0.46, low: 0.0, win: &win }, &holes, &k.rows(f.start, f.end, 0.45, 3.0));
        let p = piers(s, &look.bays(s), OUT + 0.12);
        for p in &p { k.pier(s, "Wall", *p, [0.0, OUT + 0.12], z, false) }
        if k.m.l == 2 && p.len() > 1 { k.cheeks(s, "Wall", [p[0][1], p[p.len() - 1][0]], [0.0, OUT + 0.12], z) }
        if k.m.near() && s.street() { for p in &p { for (h, m) in [(0.9, "Red"), (0.55, "Green")] { k.quad(s, m, *p, [z[1] - h, z[1] - h + 0.22], OUT + 0.135) } } }
    }
}

// ------------------------------------------------------------------------------------------------------------ the open cornice
/// The end of the lower part of shape 2: a course of stone, a low wall of brick and a terrace behind it.
fn terrace(k: &mut Kit, ring: &[V2], ss: &[Side], roof: f64) {
    let wall = OUT + 0.02;
    let z = k.ledge(ss, "Stone", roof - 0.24, 0.0, &[[0.66, OUT + 0.10], [0.16, OUT + 0.24]]);
    let t = z + 0.55;
    for s in ss { k.quad(s, "Wall", s.span(wall), [z, t], wall) }
    let t = k.ledge(ss, "Stone", t, 0.0, &[[0.26, wall + 0.10]]);
    k.roof(ring, roof, t - roof - 0.13, "Wall", "Stone", "Roof", true);
}
/// The top on the floors that end at `roof`: a band of brick with its two courses, a low wall, and the open cornice: strong rods
/// that all slant up and out in one plane to `out`, `gap` apart, with thin rails across them. One sees the brick and the sky between.
fn top(k: &mut Kit, ring: &[V2], ss: &[Side], roof: f64, out: f64) {
    let wall = OUT + 0.12;
    let reach = out - wall;
    let y = roof + 0.10;
    let h = cl(reach * 0.50, 0.75, 1.10);
    for s in ss { k.quad(s, "Wall", s.span(wall), [y, y + h], wall); k.strip(s, "Wall", None, -0.5, wall, y, false) }
    for s in ss { let (w, m) = (wall + 0.015, y + h * 0.5); if k.m.mid() { k.quad(s, "Red", s.span(w), [m - 0.27, m], w); k.quad(s, "Green", s.span(w), [m, m + 0.25], w) } }
    let z = k.ledge(ss, "Stone", y + h, 0.0, &[[0.26, wall + 0.14]]);
    let slope = 0.52;
    let high = |w: f64| z + 0.30 + (w - wall) * slope;
    let t = high(out) - 0.10;
    for s in ss { k.quad(s, "Wall", s.span(wall), [z, t], wall); k.strip(s, "Stone", None, -0.05, wall, t, true) }
    // (the roof lies near the top, so nobody looks into a deep well)
    let deck = t - 1.05;
    k.roof(ring, deck, t - deck, "Wall", "Stone", "Roof", false);
    let gap = cl(reach * 0.60, 0.84, 1.45) * k.m.pick(1.0, 1.0, 3.2);
    let thick = cl(reach * 0.14, 0.16, 0.30) * k.m.pick(1.0, 1.0, 2.6);
    let thick = thick.max(k.m.pick(0.0, 0.21, 0.56));
    for s in ss {
        let u = s.span(out);
        let n = ((u[1] - u[0]) / gap).round().max(2.0) as usize;
        for i in 0..n {
            let x = u[0] + (u[1] - u[0]) * (i as f64 + 0.5) / n as f64;
            // (past the end of the wall they start from the line on which two walls' planes meet)
            let from = if x < 0.0 { -x / s.e[0].max(0.05) } else if x > s.l { (x - s.l) / s.e[1].max(0.05) } else { 0.0 }.max(wall);
            if out - from > thick * 1.5 { k.beam(s.at(x, from - 0.03, high(from)), s.at(x, out - 0.06, high(out - 0.06)), thick, "Cornice") }
        }
        // the rod on the corner, and the rails
        if s.e[1] > 0.0 { let c = |w: f64| s.at(s.u1(w), w, high(w)); k.beam(c(wall - 0.02), c(out - thick * 0.75), thick * 1.1, "Cornice") }
        let rails: &[f64] = k.m.pick(&[0.36, 0.68, 1.0], &[0.36, 0.68, 1.0], &[1.0]);
        for r in rails {
            let one = if *r > 0.99 { 0.20 } else { 0.14 };
            let t = k.m.pick(one, one, 0.34);
            let w = wall + reach * r - t / 2.0;
            rail(k, s, w + t / 2.0, [high(w) + thick * 0.3, high(w) + thick * 0.3 + t], t);
        }
    }
}
/// A long bar along a wall, `w` out, mitred at its ends.
fn rail(k: &mut Kit, s: &Side, w: f64, z: V2, t: f64) {
    let (a, b) = (s.span(w), s.span(w - t));
    let q = |i: usize, o: f64, z: f64| s.at(if o == w { a[i] } else { b[i] }, o, z);
    k.quad(s, "Cornice", a, z, w);
    k.m.quad("Cornice", q(1, w - t, z[0]), q(0, w - t, z[0]), q(0, w - t, z[1]), q(1, w - t, z[1]));
    k.m.quad("Cornice", q(0, w, z[1]), q(1, w, z[1]), q(1, w - t, z[1]), q(0, w - t, z[1]));
    k.m.quad("Cornice", q(0, w - t, z[0]), q(1, w - t, z[0]), q(1, w, z[0]), q(0, w, z[0]));
}

// ------------------------------------------------------------------------------------------------------------ the base
/// The base: piers of polished granite down to the street, and between them green metal and glass two floors tall.
/// 1: a lobby; 2: shops; 3: a hall under round arches.
fn foot(k: &mut Kit, ss: &[Side], look: &Look, ground: u8, base: i32) {
    let top = k.z(base) - 0.42;
    let two = base > 1;
    let head = if two { k.z(2) - 0.62 } else { GH - 0.75 };
    let widest = ss.iter().filter(|s| s.main()).fold(0.0f64, |a, s| a.max(s.l));
    let w = OUT + 0.10;
    for s in ss {
        let c = look.bays(s);
        let u = s.span(w);
        if c.is_empty() { k.quad(s, "Base", u, [0.0, top], w); if k.m.mid() { k.bx(s, "Foot", s.span(w + 0.06), [w, w + 0.06], [0.0, 0.8], "kb") } continue }
        if !s.street() {
            let (rows, c) = ([vec![[1.1, 3.5]], k.rows(1, base, SILL, HEAD)].concat(), look.cols(s));
            k.windows(s, &Grid { mat: "Base", u, z: [0.0, top], w, cols: &c, rows: &rows, win: &Win { panes: Panes::Leaves(2), frame: "Frame", deep: 0.36, bar: 0.09, ..WIN }, ..GRID });
            continue;
        }
        let mid = if s.main() && s.l > widest - 0.1 { c.len() / 2 } else { usize::MAX };
        let arch = if ground == 3 { (c[0][1] - c[0][0]) / 2.0 } else { 0.0 };
        let leaves = |h: &Hole, one: f64| (h.w() / one).round().max(1.0) as usize;
        let mut holes: Vec<Hole> = c.iter().map(|c| Hole { u: *c, z: [0.0, head], arch }).collect();
        if base > 2 { for c in &c { let z = k.z(2); holes.push(hole(*c, z + SILL, z + HEAD - 0.05)) } }
        k.panel(s, "Base", u, [0.0, top], w, &holes);
        let deep = 0.62;
        for (i, h) in holes.iter().enumerate() {
            if i >= c.len() {
                // (two windows in a wide bay, with a pier between them)
                let own = if h.w() > 4.0 { split(&[h.u], 2, 0.60) } else { vec![h.u] };
                if own.len() > 1 { k.quad(s, "Base", [own[0][1], own[1][0]], h.z, w) }
                for u in own { let h = &hole(u, h.z[0], h.z[1]); k.win(s, h, w, "Base", &Win { panes: Panes::Chicago, frame: "Frame", deep: 0.40, bar: 0.09, ..WIN }) }
                continue;
            }
            let back = w - deep;
            k.cheeks(s, "Base", h.u, [back - 0.05, w], [0.0, head - arch]);
            if arch > 0.0 { soffit(k, s, h, [back - 0.05, w]) } else { k.strip(s, "Base", Some(h.u), back - 0.05, w, head, false) }
            let shops = ground == 2 && i != mid;
            let low = GH - 0.62;
            if shops {
                k.shop(s, &hole(h.u, 0.0, if two { low } else { head }), w, "Base", &Shop { frame: "Frame", foot: "Foot", board: "Board", awning: "Awning", deep: 0.45, pane: 1.25, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 }));
                if two { k.bx(s, "Frame", h.u, [back, w - 0.16], [low, low + 0.62], "klr"); glass(k, s, h.u, [low + 0.62, head], back + 0.02, "Glass", leaves(h, 1.22)) }
            } else {
                glass(k, s, h.u, [0.0, head], back, "Lobby", leaves(h, 0.9));
                if two { k.quad(s, "Frame", h.u, [low, low + 0.50], back + 0.06) }
                if i == mid { k.doorway(s, h.mid(), 1.25f64.min(h.w() / 2.0 - 0.08), back + 0.02, 3.4, 0.30, "Frame"); if ground != 3 { k.marquee(s, [h.u[0] - 0.55, h.u[1] + 0.55], w, 3.75, 1.35, 0.30, "Frame") } if k.m.near() { k.lamps(s, &[h.u[0] - 0.42, h.u[1] + 0.42], w, 2.2) } }
            }
            if arch > 0.0 && k.m.mid() { voussoirs(k, s, h, w) }
        }
        // a dark foot, and two glazed courses across the piers
        if k.m.mid() { for p in piers(s, &c, w + 0.06) { k.bx(s, "Foot", p, [w, w + 0.06], [0.0, 0.85], "kb") } }
        if k.m.mid() && ground != 3 { for p in piers(s, &c, w + 0.012) { k.quad(s, "Green", p, [GH - 0.40, GH - 0.12], w + 0.012) } }
        if k.m.mid() && two { k.bx(s, "Stone", s.span(w + 0.07), [w, w + 0.07], [k.z(2) - 0.26, k.z(2) - 0.02], "k") }
    }
}
/// A tall sheet of glass in green metal, `n` lights wide.
fn glass(k: &mut Kit, s: &Side, u: V2, z: V2, w: f64, what: &str, n: usize) {
    k.next();
    k.pane(s, what, u, z, w, 0.05);
    if !k.m.mid() { return }
    let t = k.m.pick(0.045, 0.08, 0.1);
    for i in 0..=n { let x = u[0] + (u[1] - u[0]) * i as f64 / n as f64; k.quad(s, "Frame", [(x - t).max(u[0]), (x + t).min(u[1])], z, w + 0.05) }
    if k.m.near() { let mut y = z[0] + 2.95; while y < z[1] - 0.8 { k.quad(s, "Frame", u, [y - 0.05, y + 0.05], w + 0.06); y += 1.7 } }
}
fn curve(h: &Hole, n: usize, r: f64) -> Vec<V2> { let a = h.w() / 2.0; (0..=n).map(|i| { let t = std::f64::consts::PI * i as f64 / n as f64; [h.mid() - t.cos() * (a + r), h.z[1] - a + t.sin() * (a + r)] }).collect() }
fn soffit(k: &mut Kit, s: &Side, h: &Hole, w: V2) { for p in curve(h, k.m.pick(12, 6, 4), 0.0).windows(2) { k.m.quad("Base", s.at(p[1][0], w[1], p[1][1]), s.at(p[0][0], w[1], p[0][1]), s.at(p[0][0], w[0], p[0][1]), s.at(p[1][0], w[0], p[1][1])) } }
/// The stones of an arch, light ones and glazed green ones in turn.
fn voussoirs(k: &mut Kit, s: &Side, h: &Hole, w: f64) {
    let n = k.m.pick(12, 6, 4);
    let (i, o) = (curve(h, n, 0.0), curve(h, n, 0.34));
    for j in 0..n { k.m.quad(if j % 2 == 0 || !k.m.near() { "Stone" } else { "Green" }, s.at(i[j][0], w + 0.05, i[j][1]), s.at(i[j + 1][0], w + 0.05, i[j + 1][1]), s.at(o[j + 1][0], w + 0.05, o[j + 1][1]), s.at(o[j][0], w + 0.05, o[j][1])) }
}

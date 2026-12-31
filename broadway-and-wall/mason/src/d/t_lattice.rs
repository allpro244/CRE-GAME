//! LATTICE TOWER, after Hearst Tower, 300 West 57th Street, New York (Foster + Partners on Joseph Urban's base of 1928, 2006):
//! a steel lattice of triangles four floors high in front of glass. The shaft is plumb from its base to its roof, its four
//! corners cut off, and the rings of the lattice run round them. It stands a step back on a cast stone base with tall bays,
//! fluted piers and an arched entrance, and ends in a low top of clear glass with a steel edge, a step back once more.
//! The rings lie on every fourth floor from the base up, whatever the height, so that a wing of the same building has them on
//! the same floors; the triangles right under the roof take what is left over.
use crate::curtain::{self, Skin, SKIN};
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 6.6;
const FL: f64 = 3.7;
/// the floors of the stone base, and of a triangle
const BASE: i32 = 4;
const TRI: i32 = 4;
/// how far the steel stands in front of the glass, half the width of a member, and a sheet of glass across
const OUT: f64 = 0.30;
const HALF: f64 = 0.265;
const PANE: f64 = 1.5;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n, slim) = (lot.w / 2.0 - 0.55, lot.d / 2.0 - 0.55, lot.floors as i32, lot.w.min(lot.d));
    let q = [-hw, -hd, hw, hd];
    let base = BASE.min(n);
    foot(&mut k, q, base, n == base, lot.under && n > base);
    if n == base { return k.info }
    // (a wing stands sheer on its base and has square corners; the tower a step back)
    let (set, cut) = if lot.under { (0.0, 0.0) } else { ((slim * 0.05).clamp(1.0, 2.2), (slim * 0.055).clamp(1.1, 2.4)) };
    let high = if lot.under || n < base + 10 { 0 } else if n < 50 || slim < 22.0 { 2 } else { 3 };
    let t = Net::new(grow(q, -set), n - high, cut);
    t.glass(&mut k);
    t.steel(&mut k);
    t.edge(&mut k, high > 0);
    if high > 0 { t.crown(&mut k, [n - high, n]) }
    k.info
}

/// The lattice: the block it stands round, how much of its corners is cut off, and the floors its rings lie on.
struct Net { q: [f64; 4], cut: f64, ring: Vec<V2>, at: Vec<i32> }
/// a block with all four corners cut off
fn cut4(q: [f64; 4], c: f64) -> Vec<V2> { if c < 0.05 { block(q, 0.0) } else { rounded(q, [c; 4], 1) } }
impl Net {
    fn new(q: [f64; 4], top: i32, cut: f64) -> Net {
        // (what is over or missing goes to the one or two triangles under the roof)
        let t = top - BASE;
        let m = ((t + 1) / TRI).max(1);
        let mut at: Vec<i32> = (0..m).map(|i| BASE + TRI * i).collect();
        if t - TRI * m == 2 && m > 1 { at[m as usize - 1] += 1 }
        at.push(top);
        Net { q, cut, ring: cut4(q, cut), at }
    }
    fn top(&self) -> i32 { self.at[self.at.len() - 1] }
    /// The glass, a sheet a floor, and what is between two of them.
    fn glass(&self, k: &mut Kit) {
        let g = Skin { glass: "Glass", span: "Span", metal: "Mull", low: 0.72, high: FL - 0.42, bar: [0.03, 0.09], far: "SpanF", ..SKIN };
        let f = [BASE, self.top()];
        let fs = curtain::fronts(&self.ring, PANE, false);
        curtain::skin(k, &fs, &g, f, [k.z(f[0]), k.z(f[1])]);
        seal(k, &self.ring, "Mull", g.high, f);
        k.area(&self.ring, f[1] - f[0]);
    }
    /// A steel member from `p` to `q` on a wall that looks `o`.
    fn bar(&self, k: &mut Kit, p: V3, q: V3, o: V3) {
        let d = sub(q, p);
        let az = norm(d);
        let ax = norm(cross(mul(o, -1.0), az));
        if k.m.l == 2 {
            let (a, b, x) = (add(p, mul(o, 0.06)), add(q, mul(o, 0.06)), mul(ax, HALF));
            k.m.quad("Frame", sub(a, x), add(a, x), add(b, x), sub(b, x));
            return;
        }
        k.m.obox("Frame", add(p, mul(o, (OUT - 0.08) / 2.0)), ax, mul(o, -1.0), az, 2.0 * HALF, OUT + 0.08, dot(d, d).sqrt(), "tbk");
    }
    /// a level member round the building
    fn hoop(&self, k: &mut Kit, z: V2) {
        for s in sides(&self.ring) { if k.m.l == 2 { k.quad(&s, "Frame", s.span(0.05), z, 0.05) } else { k.bx(&s, "Frame", s.span(OUT - 0.04), [-0.08, OUT - 0.04], z, "klr") } }
    }
    fn steel(&self, k: &mut Kit) {
        let last = self.at.len() - 1;
        for i in 1..last { let z = k.z(self.at[i]); self.hoop(k, [z - HALF * 0.86, z + HALF * 0.86]) }
        let ss = sides(&self.ring);
        for s in ss.iter().filter(|s| s.o[0].abs().max(s.o[1].abs()) > 0.99) {
            // (some 9.6 m wide on a small tower, 12 on a large one; a member at a corner stays on its own wall)
            let e = HALF * 0.9;
            let l = s.l - 2.0 * e;
            let n = (l / (9.6 + ((s.l - 26.0) / 14.0).clamp(0.0, 1.0) * 2.4)).round().max(if self.cut > 0.0 { 2.0 } else { 1.0 }) as usize;
            let st = l / n as f64;
            for i in 0..last {
                if self.at[i + 1] - self.at[i] < 3 { continue }
                let (z0, z1) = (k.z(self.at[i]), k.z(self.at[i + 1]));
                for j in 0..n { for up in [0.0, 1.0] {
                    let (u, c) = (e + st * (j as f64 + up), e + st * (j as f64 + 0.5));
                    let (a, b) = if i % 2 == 0 { (u, c) } else { (c, u) };
                    self.bar(k, s.at(a, 0.0, z0), s.at(b, 0.0, z1), [s.o[0], s.o[1], 0.0]);
                } }
            }
        }
        // the posts on the corners of a wing
        if self.cut < 0.05 { let z = [k.z(BASE), k.z(self.top())]; for s in &ss { let w = k.m.pick(OUT, OUT, 0.05); k.bx(s, "Frame", [s.u0(w), HALF * 1.1], [-0.08, w], z, "kbt"); k.bx(s, "Frame", [s.l - HALF * 1.1, s.u1(w)], [-0.08, w], z, "kbt") } }
    }
    /// The end of the shaft: its last ring, a panel and a rail over it. `under`: the glass top stands on it.
    fn edge(&self, k: &mut Kit, under: bool) {
        let z = k.z(self.top());
        let h = if under { 1.30 } else { 1.75 };
        k.roof(&self.ring, z, h - 0.13, "Span", "Frame", "Roof", under);
        let w = k.m.pick(OUT, OUT, 0.06);
        for s in sides(&self.ring) {
            for y in [[z - HALF, z + HALF], [z + h - 0.42, z + h]] { k.bx(&s, "Frame", s.span(w), [-0.08, w], y, "klr") }
            if k.m.l == 2 { for y in [[z - HALF, z + HALF], [z + h - 0.42, z + h]] { k.quad(&s, "Frame", s.span(w), y, w) } k.strip(&s, "Frame", None, -0.1, w, z + h, true) }
        }
    }
    /// The top: two or three floors of clear glass between slim steel posts, a step back, closed by an edge of steel.
    fn crown(&self, k: &mut Kit, f: [i32; 2]) {
        let slim = (self.q[2] - self.q[0]).min(self.q[3] - self.q[1]);
        let ring = cut4(grow(self.q, -(slim * 0.115).clamp(1.7, 3.0)), self.cut * 0.8);
        let g = Skin { glass: "Glass", span: "Span", metal: "Frame", low: 0.30, high: FL - 0.30, bar: [0.05, 0.14], strong: 2, fin: [0.10, 0.24], far: "SpanF", ..SKIN };
        let fs = curtain::fronts(&ring, PANE, true);
        let (z, h) = ([k.z(f[0]), k.z(f[1])], 1.5);
        curtain::skin(k, &fs, &g, f, z);
        seal(k, &ring, "Mull", g.high, f);
        k.area(&ring, f[1] - f[0]);
        k.roof(&ring, z[1], h - 0.13, "Span", "Frame", "Roof", false);
        let w = k.m.pick(0.34, 0.34, 0.08);
        for s in sides(&ring) {
            k.quad(&s, "Frame", s.span(w), [z[1] - 0.10, z[1] + h], w);
            k.strip(&s, "Frame", None, -0.1, w, z[1] + h, true);
            if k.m.mid() { k.strip(&s, "Frame", None, -0.1, w, z[1] - 0.10, false) }
        }
    }
}
/// The undersides of the panels between two floors: the glass stands a little behind them, and from the street one would see past it.
fn seal(k: &mut Kit, ring: &[V2], mat: &str, high: f64, f: [i32; 2]) {
    if !k.m.near() { return }
    for s in sides(ring) { for y in f[0]..f[1] { k.strip(&s, mat, None, -0.065, 0.0, k.z(y) + high, false) } }
}

/// The bays of a wall of the base: from pier to pier, an odd number on the main front so that its middle is the door.
fn bays(s: &Side) -> (usize, f64, f64) {
    let e = (s.l * 0.06).clamp(0.55, 1.25);
    let l = s.l - 2.0 * e;
    let mut n = (l / 4.7).round().max(1.0) as usize;
    if s.main() && n % 2 == 0 { n = if l / (n as f64 + 1.0) > 3.5 { n + 1 } else { n - 1 } }
    (n, l / n as f64, e)
}
/// The cast stone base: tall bays between piers, shops and halls at the street, an arch over the entrance. `end`: nothing stands on it; `sheer`: what does stands on its very edge, so it has no parapet.
fn foot(k: &mut Kit, q: [f64; 4], base: i32, end: bool, sheer: bool) {
    k.foot(base);
    let ring = block(q, 0.0);
    let ss = sides(&ring);
    let z = k.z(base);
    let top = z - 0.62;
    let head = top - 0.75;
    let low = GH - 0.80;
    for s in &ss {
        let (n, b, e) = bays(s);
        let pier = (b * 0.24).clamp(0.7, 1.15);
        let cols: Vec<V2> = (0..n).map(|i| [e + b * i as f64 + pier / 2.0, e + b * (i as f64 + 1.0) - pier / 2.0]).collect();
        let mid = if s.main() { n / 2 } else { usize::MAX };
        let u = s.span(0.0);
        let win = Win { panes: Panes::Leaves(if cols[0][1] - cols[0][0] > 3.0 { 3 } else { 2 }), frame: "Bronze", bar: 0.09, sill: "Stone", ..WIN };
        // over the street: a tall opening through the floors in every bay
        let arch = |i: usize| i == mid && base > 2;
        let rows: Vec<V2> = (1..base).map(|f| [k.z(f) + 0.62, if f + 1 == base { head } else { k.z(f) + 2.95 }]).collect();
        let holes: Vec<Hole> = cols.iter().enumerate().filter(|(i, _)| !arch(*i)).map(|(_, c)| hole(*c, GH + 0.62, head)).collect();
        if !k.m.mid() {
            // (from afar a front of the base is one wall with its glass behind it)
            k.tall(s, &Tall { mat: "Stone", back: "Panel", u, z: [GH, top], w: 0.0, deep: 0.42, low: 0.0, win: &win }, &cols.iter().map(|c| hole(*c, GH + 0.62, head)).collect::<Vec<_>>(), &rows);
            k.windows(s, &Grid { mat: "Stone", u, z: [0.0, GH], cols: &cols, rows: &[[if s.street() { 0.3 } else { 1.1 }, low]], win: &Win { glass: if s.street() { "Shop" } else { "Glass" }, ..win }, ..GRID });
            if s.main() { k.info.doors.push(s.p(s.l / 2.0, 0.0)) }
            continue;
        }
        let mut x = u[0];
        for (i, c) in cols.iter().enumerate() {
            let r = [x, if i + 1 == n { u[1] } else { (c[1] + cols[i + 1][0]) / 2.0 }];
            x = r[1];
            if arch(i) { entrance(k, s, *c, r, top, base); continue }
            let h: Vec<Hole> = holes.iter().filter(|h| (h.u[0] - c[0]).abs() < 1e-6).copied().collect();
            k.tall(s, &Tall { mat: "Stone", back: "Panel", u: r, z: [GH, top], w: 0.0, deep: 0.42, low: 0.0, win: &win }, &h, &rows);
            // the street
            let door = i == mid;
            let g = hole(*c, if s.street() { 0.0 } else { 1.1 }, low);
            k.panel(s, "Stone", r, [0.0, GH], 0.0, &[g]);
            if door { k.entrance(s, &g, 0.0, "Stone", &Entry { wide: 2.4, frame: "Bronze", cover: Cover::Metal("Bronze"), ..ENTRY }) }
            else if s.street() { k.shop(s, &g, 0.0, "Stone", &Shop { frame: "Bronze", foot: "Foot", deep: 0.42, pane: 1.5, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) }
            else { k.win(s, &g, 0.0, "Stone", &win) }
        }
    }
    // a course over the street, the cornice, the parapet
    for s in &ss {
        let (n, b, e) = bays(s);
        let y = GH - 0.42;
        let gap = if s.main() && base > 2 && k.m.mid() { Some([e + b * (n / 2) as f64, e + b * (n / 2 + 1) as f64]) } else { None };
        let parts = match gap { Some(g) => vec![s.part(0.0, g[0]), s.part(g[1], s.l)], None => vec![*s] };
        for p in parts { if p.l > 0.2 { k.ledge(&[p], "Stone", y, 0.0, &[[0.16, 0.10], [0.24, 0.22]]); } }
        if k.m.mid() { piers(k, s, z, base) }
    }
    let y = k.ledge(&ss, "Stone", top, 0.0, &[[0.22, 0.12], [0.22, 0.30], [0.18, 0.44]]);
    let h = y - z + if sheer { 0.0 } else { 0.95 };
    k.roof(&ring, z, h, "Stone", "Stone", "Roof", !end);
    // (the underside of its coping: from the street one would see past it)
    if k.m.near() { for s in &ss { k.strip(s, "Stone", None, 0.0, 0.06, z + h - 0.02, false) } }
    if !k.m.mid() { for s in &ss { piers(k, s, z, base) } }
    k.area(&ring, base);
}
/// Fluted piers at the corners of the base and beside its entrance, that rise over the parapet.
fn piers(k: &mut Kit, s: &Side, z: f64, base: i32) {
    let (n, b, e) = bays(s);
    let pier = (b * 0.24).clamp(0.7, 1.15);
    let (o, up) = (0.34, z + 1.9);
    let mut at: Vec<V2> = vec![[s.u0(o), e], [s.l - e, s.u1(o)]];
    if s.main() && base > 2 && n > 1 { let m = (n / 2) as f64; for c in [e + b * m, e + b * (m + 1.0)] { at.push([c - pier * 0.46, c + pier * 0.46]) } }
    for u in at {
        k.bx(s, "Stone", u, [-0.42, o], [0.0, up], "bk");
        if !k.m.mid() { continue }
        k.bx(s, "Stone", [u[0] - 0.07, u[1] + 0.07], [-0.46, o + 0.07], [up - 0.5, up - 0.22], "k");
        if k.m.near() {
            // its flutes
            let m = ((u[1] - u[0]) / 0.34).round().max(2.0) as usize;
            let w = (u[1] - u[0]) / m as f64;
            for j in 0..m { let c = u[0] + (j as f64 + 0.5) * w; k.bx(s, "Stone", [c - w * 0.28, c + w * 0.28], [o, o + 0.07], [1.2, up - 0.7], "k") }
            k.bx(s, "Foot", [u[0] - 0.05, u[1] + 0.05], [o, o + 0.11], [0.0, 0.9], "kb");
        }
    }
}
/// The arch over the entrance, three floors high: glass, a hall behind it, a doorway of bronze.
fn entrance(k: &mut Kit, s: &Side, c: V2, u: V2, top: f64, base: i32) {
    let r = (c[1] - c[0]) / 2.0;
    let h = Hole { u: c, z: [0.0, top - 0.85], arch: r };
    let deep = 0.85;
    let win = Win { panes: Panes::Leaves(3), frame: "Bronze", bar: 0.10, over: Over::Ring("Stone", 0.42), glass: "Lobby", ..WIN };
    let rows = [vec![[0.0, GH - 0.5]], (1..base).map(|f| [k.z(f) - 0.2, k.z(f) + 3.2]).collect()].concat();
    k.tall(s, &Tall { mat: "Stone", back: "Bronze", u, z: [0.0, top], w: 0.0, deep, low: 0.0, win: &win }, &[h], &rows);
    k.doorway(s, h.mid(), 1.5f64.min(r - 0.1), -deep, 3.9, 0.30, "Bronze");
}

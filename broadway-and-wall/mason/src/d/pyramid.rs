//! COPPER PYRAMID TOWER, after One Worldwide Plaza, Eighth Avenue, New York, 1989: a brick tower with folded corners on a base
//! of granite arches, square windows in pairs with stone at the sills, tall arches under the cornice, and a steep copper roof
//! that ends in a lantern. Shapes: folded corners; cut corners; two steps under the roof.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.8;
const FL: f64 = 3.7;
const SILL: f64 = 0.86;
const HEAD: f64 = 2.88;
/// two square windows and the brick beside them
const PITCH: f64 = 4.5;

/// One tier: its walls, and how they fold at the corners.
struct Tier { q: [f64; 4], out: f64, fold: f64, cut: bool }
impl Tier {
    fn ring(&self, k: &Kit) -> (Vec<V2>, Vec<Bit>) {
        if self.cut { let r = oct(self.q, self.fold); let n = r.len(); return (r, vec![Bit::Bay; n]) }
        let f = self.fold;
        bayed(grow(self.q, -self.out), k.m.pick(self.out, self.out, self.out), |s| vec![[f, s.l - f]])
    }
}
/// A rectangle with all four corners cut, `c` along each side.
fn oct(r: [f64; 4], c: f64) -> Vec<V2> { let [x0, y0, x1, y1] = r; vec![[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]] }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.55, lot.d / 2.0 - 0.55, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let base = if n >= 14 { 3 } else { 2 };
    k.foot(base);
    let q = [-hw, -hd, hw, hd];
    let set = (slim * 0.075).clamp(0.9, 2.4);
    let steps = if lot.shape == 3 && slim > 12.0 { if n >= 16 { 2 } else { 1 } } else { 0 };
    let fold = cl(slim * 0.13, 1.5, 4.2).min(slim * 0.19);
    let out = if slim < 11.0 { 0.45 } else { cl(slim * 0.035, 0.55, 1.1) };
    // the tall arches under the roof
    let crown = if n >= 20 { 3 } else { 2 };
    let part = ((n - base - crown) as f64 * 0.16).round().max(1.0) as i32;
    let mut f0 = 0;
    for i in 0..=steps {
        let last = i == steps;
        let f1 = if last { n } else { n - crown - part * (steps - i) + if i + 1 == steps { 0 } else { 0 } };
        let t = Tier { q: grow(q, -set * i as f64), out, fold: if lot.shape == 2 { fold * 1.05 } else { fold }, cut: lot.shape == 2 };
        let (ring, kind) = t.ring(&k);
        let ss = sides(&ring);
        let mut z = k.z(f0);
        let mut f = f0;
        if i == 0 { foot(&mut k, &ss, &kind, lot.ground, base); z = k.ledge(&ss, "Stone", k.z(base) - 0.40, 0.0, &[[0.20, 0.16], [0.20, 0.30], [0.16, 0.40]]); f = base }
        let end = if last { n - crown } else { f1 };
        for (s, b) in ss.iter().zip(&kind) { wall(&mut k, s, *b, z, f..end) }
        if last {
            let y = k.ledge(&ss, "Stone", k.z(end) - 0.20, 0.0, &[[0.22, 0.14], [0.20, 0.28]]);
            for (s, b) in ss.iter().zip(&kind) { arcade(&mut k, s, *b, y, end..n) }
            let z = k.z(n);
            let top = cornice(&mut k, &ss, z);
            k.area(&ring, f1 - f0);
            roof(&mut k, &t, &ring, z, top);
        } else {
            let r = k.z(f1);
            let y = k.ledge(&ss, "Stone", r - 0.20, 0.0, &[[0.20, 0.14], [0.20, 0.26]]);
            k.roof(&ring, r, y - r + 0.75, "Wall", "Stone", "Roof", true);
            k.area(&ring, f1 - f0);
        }
        f0 = f1;
    }
    k.info.eaves = k.z(n);
    k.info
}
fn pairs(s: &Side, end: f64) -> Vec<V2> {
    let n = round_even((s.l - 2.0 * end) / PITCH).max(1.0) as usize;
    let b = (s.l - 2.0 * end) / n as f64;
    let half = (b / 2.0 - 0.42).min(1.92);
    (0..n).map(|i| { let c = end + (i as f64 + 0.5) * b; [c - half, c + half] }).collect()
}
/// The windows of a wall: square ones by twos, one in each fold of a corner.
fn squares(s: &Side) -> Vec<V2> {
    if s.l < 1.2 { return vec![] }
    if s.l < 3.2 { let w = (s.l * 0.52).min(1.6) / 2.0; return vec![[s.l / 2.0 - w, s.l / 2.0 + w]] }
    pairs(s, 0.30).iter().flat_map(|c| if c[1] - c[0] > 2.6 { split(&[*c], 2, 0.42) } else { vec![[(c[0] + c[1]) / 2.0 - 0.85, (c[0] + c[1]) / 2.0 + 0.85]] }).collect()
}
/// Which windows are in the middle of a broad front: there metal joins them from floor to floor.
fn wall(k: &mut Kit, s: &Side, b: Bit, z0: f64, f: Range<i32>) {
    let (u, z) = (s.span(0.0), [z0, k.z(f.end)]);
    let cols = squares(s);
    if b == Bit::Turn || cols.is_empty() { k.quad(s, "Wall", u, z, 0.0); return }
    let win = Win { panes: Panes::One, frame: "Frame", deep: 0.24, bar: k.m.pick(0.08, 0.08, 0.0), ..WIN };
    let rows = k.rows(f.start, f.end, SILL, HEAD);
    let g = Grid { z, rows: &rows, win: &win, ..GRID };
    // the middle bays under the arches: panels of metal between the windows, brick piers beside them
    let mid = strips(s);
    let mut x = u[0];
    for m in mid.iter().chain([&[u[1], u[1]]]) {
        let c: Vec<V2> = cols.iter().copied().filter(|c| c[0] > x && c[1] < m[0] + 0.01).collect();
        k.windows(s, &Grid { u: [x, m[0]], cols: &c, ..g });
        if m[1] > m[0] {
            let c: Vec<V2> = cols.iter().copied().filter(|c| c[0] >= m[0] && c[1] <= m[1]).collect();
            k.windows(s, &Grid { u: *m, cols: &c, apron: "Panel", win: &Win { sill: "", ..win }, ..g });
        }
        x = m[1];
    }
    // a line of stone under the windows of every floor, left out over the metal (from afar it is in the colour of the brick)
    if k.m.l == 2 || k.m.l == 1 && k.lean > 0 { return }
    for r in &rows { let mut x = u[0]; for m in mid.iter().chain([&[u[1], u[1]]]) { if m[0] - x > 0.05 { k.quad(s, "Stone", [x, m[0]], [r[0] - 0.24, r[0]], 0.03) } x = m[1] } }
}
/// The bays of a broad front that rise into the tall arches: every other one, both halves alike.
fn strips(s: &Side) -> Vec<V2> {
    if s.l < 6.0 { return vec![] }
    let p = pairs(s, 0.30);
    let n = p.len();
    p.iter().enumerate().filter(|(i, _)| n < 3 || (i.min(&(n - 1 - i)) % 2 == 1)).map(|(_, c)| [c[0] - 0.16, c[1] + 0.16]).collect()
}
/// The floors under the cornice, in stone: a tall arch to every pair of windows.
fn arcade(k: &mut Kit, s: &Side, b: Bit, z0: f64, f: Range<i32>) {
    let z = [z0, k.z(f.end)];
    if b == Bit::Turn || s.l < 1.2 { k.quad(s, "Trim", s.span(0.0), z, 0.0); return }
    let cols: Vec<V2> = if s.l < 3.2 { squares(s) } else { pairs(s, 0.30).iter().map(|c| { let (m, h) = ((c[0] + c[1]) / 2.0, ((c[1] - c[0]) / 2.0).min(1.55)); [m - h, m + h] }).collect() };
    let head = z[1] - 0.95;
    let holes: Vec<Hole> = cols.iter().map(|c| Hole { u: *c, z: [z0 + 0.45, head], arch: (c[1] - c[0]) / 2.0 }).collect();
    let win = Win { panes: Panes::Leaves(if cols[0][1] - cols[0][0] > 2.0 { 3 } else { 1 }), frame: "Frame", bar: 0.08, sill: "Stone", over: Over::Ring("Stone", 0.28), ..WIN };
    // (in a narrow fold no deeper than the stone beside it is wide, or it would come out round the corner)
    let deep = 0.50f64.min(cols[0][0] - 0.06).max(0.1);
    k.tall(s, &Tall { mat: "Trim", back: "Panel", u: s.span(0.0), z, w: 0.0, deep, low: 0.0, win: &win }, &holes, &k.rows(f.start, f.end, 0.45, 3.0));
}
fn cornice(k: &mut Kit, ss: &[Side], z: f64) -> f64 {
    let y = k.ledge(ss, "Stone", z - 0.42, 0.0, &[[0.22, 0.12], [0.18, 0.24]]);
    if k.m.mid() { for s in ss.iter().filter(|s| s.l > 1.6) {
        let (a, b) = (s.u0(0.2) + 0.2, s.u1(0.2) - 0.2);
        let n = ((b - a) / k.m.pick(0.95, 1.9, 1.0)).round().max(1.0) as usize;
        let at: Vec<f64> = (0..n).map(|i| a + (i as f64 + 0.5) * (b - a) / n as f64).collect();
        k.row(s, "Stone", &at, 0.2, y, [0.32, 0.34, 0.42]);
    } }
    k.ledge(ss, "Stone", y + 0.34, 0.0, &[[0.16, 0.74], [0.24, 0.90], [0.14, 0.96]])
}
/// The copper roof: a low drum behind the parapet, the steep slopes with their seams, a lantern of glass, a mast.
fn roof(k: &mut Kit, t: &Tier, ring: &[V2], z: f64, top: f64) {
    k.roof(ring, z, top - z + 0.55, "Stone", "Stone", "Roof", true);
    let i = t.out + 0.95;
    let q = grow(t.q, -i);
    let half = (q[2] - q[0]).min(q[3] - q[1]) / 2.0;
    if half < 0.8 { return }
    let c = t.fold * 0.75;
    let (drum, y0) = (if t.cut { oct(q, c.min(half * 0.8)) } else { block(q, 0.0) }, z);
    let y = top + 1.5;
    let ss = sides(&drum);
    // the drum, with round windows
    for s in &ss { k.quad(s, "Trim", s.span(0.0), [y0, y], 0.0) }
    let e = k.ledge(&ss, "Copper", y - 0.05, 0.0, &[[0.16, 0.22], [0.16, 0.38]]);
    let lamp = cl(half * 0.20, 0.45, 1.9);
    let run = half - lamp;
    // (steep, but on a low tower no more than a sixth of what stands under it)
    let high = (run * 1.42).min(z * 0.17);
    if t.cut {
        let c = c.min(half * 0.8);
        let (a, b) = (oct(grow(q, 0.36), c + 0.21), oct(grow(q, -run), (c * lamp / half).max(0.02)));
        k.m.loft("Copper", &a, &b, e, e + high);
        if k.m.near() { for (s, j) in sides(&a).iter().zip(0..) { let u = sides(&b)[j]; let n = (s.l / 1.0).round().max(1.0) as usize; for x in 1..n { let v = x as f64 / n as f64; k.beam(s.at(s.l * v, 0.02, e), u.at(u.l * v, 0.02, e + high), 0.08, "Copper") } } }
    } else {
        k.hip(q, e, 0.36, run, high, "Copper", "Copper", 1.0);
        // the ribs on the corners
        if k.m.near() { let (a, b) = (block(grow(q, 0.36), 0.0), block(grow(q, -run), 0.0)); for j in 0..4 { k.beam(at(a[j], e), at(b[j], e + high), 0.22, "Copper") } }
    }
    // small dormers with louvers low on the slopes
    let slope = high / (run + 0.36);
    if k.m.mid() { for s in sides(&if t.cut { oct(grow(q, 0.36), c.min(half * 0.8) + 0.21) } else { block(grow(q, 0.36), 0.0) }).iter().filter(|s| s.l > 5.0) {
        let n = round_even((s.l - 3.0) / 5.2).max(1.0) as usize;
        for j in 0..n { let u = 1.5 + (j as f64 + 0.5) * (s.l - 3.0) / n as f64; if half > 3.0 { k.dormer(s, u, e, slope, 0.55, 0.62, 1.15, "Copper", "Copper") } }
    } }
    // the lantern
    let b = grow(q, -run);
    // (on a long roof it stands in the middle of the ridge)
    let long = 2.4 * lamp;
    let c = [(b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0];
    let l = [b[0].max(c[0] - long), b[1].max(c[1] - long), b[2].min(c[0] + long), b[3].min(c[1] + long)];
    let y = e + high;
    let d = block(b, 0.0);
    k.m.poly("Copper", &d.iter().map(|p| at(*p, y)).collect::<Vec<_>>());
    let h = lamp * 1.9;
    let l = grow(l, -0.08);
    k.m.bx("Lamp", l[0], l[1], y, l[2], l[3], y + h, "tb");
    if k.m.mid() { for s in sides(&block(l, 0.0)) { let n = ((s.l / 0.9).round().max(1.0)) as usize; for j in 0..=n { let u = s.l * j as f64 / n as f64; k.bx(&s, "Copper", [u - 0.07, u + 0.07], [-0.05, 0.07], [y, y + h], "kbt") } } }
    let o = grow(l, 0.22);
    k.m.bx("Copper", o[0], o[1], y + h, o[2], o[3], y + h + 0.24, "");
    let w = (o[2] - o[0]).min(o[3] - o[1]) / 2.0;
    k.m.loft("Copper", &block(o, 0.0), &block(grow(o, -(w - 0.03)), 0.0), y + h + 0.24, y + h + 0.24 + w * 1.5);
    if k.m.mid() { let tip = y + h + 0.24 + w * 1.5; k.m.loft("Copper", &ngon(c[0], c[1], 0.12, 5, 0.0), &ngon(c[0], c[1], 0.03, 5, 0.0), tip - 0.2, tip + lamp * 1.7) }
}
/// The granite base: arches two floors tall. 1: glass and a lobby behind them; 2: shops; 3: an open walk behind.
fn foot(k: &mut Kit, ss: &[Side], kind: &[Bit], ground: u8, base: i32) {
    let two = k.z(2) - 0.35;
    let top = k.z(base) - 0.40;
    let widest = ss.iter().filter(|s| s.main()).fold(0.0f64, |a, s| a.max(s.l));
    for (s, b) in ss.iter().zip(kind) {
        // (the walk is behind the middle of a front: at a corner its two ends would cut through each other)
        let most = ss.iter().filter(|o| o.main() == s.main() && o.street()).fold(0.0f64, |a, o| a.max(o.l));
        let deep = if ground == 3 && s.street() && s.l > most - 0.1 { 1.9 } else { 0.70 };
        let u = s.span(0.0);
        if *b == Bit::Turn || s.l < 3.2 {
            k.quad(s, "Granite", u, [0.0, two], 0.0);
        } else {
            let cols: Vec<V2> = pairs(s, 0.30).iter().map(|c| { let (m, h) = ((c[0] + c[1]) / 2.0, (c[1] - c[0]) / 2.0); let h = h.min(1.72); [m - h, m + h] }).collect();
            let r = (cols[0][1] - cols[0][0]) / 2.0;
            // (the door is in the middle of the front, not in the folds at its ends)
            let mid = if s.main() && s.l > widest - 0.1 { cols.len() / 2 } else { usize::MAX };
            let head = two - 0.60;
            let street = s.street();
            let y = GH - 0.75;
            let holes: Vec<Hole> = cols.iter().map(|c| Hole { u: *c, z: [if street { 0.0 } else { 0.9 }, head], arch: r }).collect();
            let win = Win { panes: Panes::Leaves(3), frame: "Bronze", bar: 0.10, sill: if street { "" } else { "Stone" }, over: Over::Ring("Stone", 0.36), ..WIN };
            let shops = street && ground == 2;
            let rows = [vec![[if street { 0.40 } else { 0.9 }, y - 0.2]], vec![[GH + 0.35, head]]].concat();
            k.tall(s, &Tall { mat: "Granite", back: "Bronze", u, z: [0.0, two], w: 0.0, deep, low: if shops { y } else { 0.0 }, win: &win }, &holes, &rows);
            // (the insides of the piers, which one sees through the arches of the other street)
            if deep > 1.0 { let mut x = u[0]; for h in holes.iter().map(|h| h.u).chain([[u[1]; 2]]) { if h[0] - x > 0.1 { k.cheeks(s, "Granite", [x + 0.02, h[0] - 0.02], [-deep, 0.0], [0.0, head]) } x = h[1] } }
            if shops && !k.m.mid() { for h in &holes { k.quad(s, "Shop", h.u, [0.0, y - 0.4], -0.35) } }
            for (i, h) in holes.iter().enumerate() {
                if i == mid && shops { k.cheeks(s, "Granite", h.u, [-deep, 0.0], [0.0, y]); k.quad(s, "Bronze", h.u, [0.0, y], -deep) }
                if i == mid { k.doorway(s, h.mid(), 1.45f64.min(r - 0.05), -deep, 3.9, 0.30, "Bronze"); if k.m.near() { k.lamps(s, &[h.u[0] - 0.42, h.u[1] + 0.42], 0.0, 2.4) } }
                else if shops { k.shop(s, &hole(h.u, 0.0, y), 0.0, "Granite", &Shop { frame: "Bronze", foot: "Foot", awning: "Awning", deep, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) }
            }
            // a dark plinth, and stone where the arches spring
            if k.m.mid() { let mut x = u[0]; for h in holes.iter().map(|h| h.u).chain([[u[1], 0.0]]) { let e = |v: f64, o: f64| if v <= u[0] + 1e-6 { s.u0(o) } else if v >= u[1] - 1e-6 { s.u1(o) } else { v }; k.bx(s, "Foot", [e(x, 0.07), e(h[0], 0.07)], [0.0, 0.07], [0.0, 0.8], "kb"); if h[1] > 0.0 || x < u[1] { k.bx(s, "Stone", [e(x, 0.08), e(h[0], 0.08)], [0.0, 0.08], [head - r - 0.15, head - r + 0.13], "k") } x = h[1] } }
        }
    }
    if base > 2 {
        let z = k.ledge(ss, "Stone", two - 0.05, 0.0, &[[0.20, 0.12], [0.14, 0.22]]);
        for (s, b) in ss.iter().zip(kind) {
            let cols = squares(s);
            if *b == Bit::Turn || cols.is_empty() { k.quad(s, "Granite", s.span(0.0), [z, top], 0.0); continue }
            k.windows(s, &Grid { mat: "Granite", u: s.span(0.0), z: [z, top], cols: &cols, rows: &k.rows(2, base, SILL, HEAD), win: &Win { panes: Panes::One, frame: "Bronze", deep: 0.26, trim: "Stone", trim_w: 0.18, ..WIN }, ..GRID });
        }
    }
}

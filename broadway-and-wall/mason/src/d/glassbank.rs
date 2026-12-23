//! GLASS BANK, after the bank of 1954 on Fifth Avenue: a clear glass box in thin polished metal, panes as high as a floor, white floor
//! edges and columns one sees through them, polished stone at its end and on its backs. Shapes: a set-back glass top behind a hedge;
//! the plain box under a thin floating roof; a stone corner with a clock over a metal grille.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::f64::consts::TAU;

const GH: f64 = 5.4;
const FL: f64 = 4.2;
const PANE: f64 = 2.8;
/// a floor's white edge: how far it reaches under the level of the floor and over it
const EDGE: V2 = [0.36, 0.08];
const SHEET: Win = Win { panes: Panes::One, deep: 0.07, frame: "Metal", bar: 0.05, ..WIN };
const DOOR: Entry = Entry { wide: 2.6, head: 1.2, frame: "Metal", ..ENTRY };

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(1);
    let (hw, hd, n) = (lot.w / 2.0 - 0.6, lot.d / 2.0 - 0.6, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let up = if lot.shape == 1 && n >= 2 { 1 + (n >= 8) as i32 } else { 0 };
    let main = n - up;
    let ring = rect(-hw, -hd, hw, hd);
    let ss = sides(&ring);
    let (roof, first) = (k.z(main), GH - EDGE[0]);
    // the two fronts between their stone ends, and the stone corner of the third shape
    let corner = if lot.shape == 3 { (slim * 0.24).clamp(2.2, 4.8) } else { 0.0 };
    let end = [(lot.w * 0.13).clamp(1.2, 4.4), (lot.d * 0.07).clamp(0.8, 2.4)];
    let fronts = [Front::new(ss[0].part(end[0], ss[0].l - corner)), Front::new(ss[1].part(corner, ss[1].l - end[1]))];
    for s in &ss {
        if !s.street() { back(&mut k, s, 0, main, roof); continue }
        k.bx(s, "Stone", if s.main() { [-0.14, end[0]] } else { [s.l - end[1], s.l + 0.14] }, [-1.0, 0.24], [0.0, roof + 0.62], "b");
    }
    for f in &fronts { glass(&mut k, f, 1, main) }
    if lot.ground == 3 && fronts[0].n > 1 { porch(&mut k, &fronts, (slim * 0.34).clamp(2.6, 6.6), corner, first) } else {
        for f in &fronts { if lot.ground == 2 { shops(&mut k, f, first) } else { hall(&mut k, f, [0, f.n], first, f.s.main().then_some(f.way)) } }
    }
    if corner > 0.0 { tower(&mut k, &ss, corner, roof + 1.9) }
    let edge = k.steps(&ss, "Slab", roof - EDGE[0], 0.0, &[[EDGE[0] + 0.10, 0.05]]);
    let edge = k.steps(&ss, "Metal", edge, 0.0, &[[0.34, 0.10]]);
    k.roof(&ring, roof, edge - roof, "Slab", "Metal", "Roof", up > 0 || lot.shape == 2);
    k.area(&ring, main);
    if lot.shape == 2 { float(&mut k, &ring, edge) }
    if up > 0 {
        let i = (slim * 0.17).clamp(1.5, 4.6);
        hedge(&mut k, &ss, end, roof);
        // the top stands whole panes further in, so that its lines go on over those below; a small one stands in alike on every side
        let whole = fronts.iter().all(|f| f.n > 4);
        let inset = |f: &Front, end: f64| [(end < 2.2) as usize, (i / f.u(1)).round().max(1.0) as usize].map(|n| (n, f.u(n)));
        let [w, e, n0, s0] = if whole { let ([w, e], [n, s]) = (inset(&fronts[0], end[0]), inset(&fronts[1], end[1])); [end[0] + w.1, e.1, end[1] + n.1, s.1] } else { [i; 4] };
        let r = rect(-hw + w, -hd + s0, hw - e, hd - n0);
        let rs = sides(&r);
        let tops = [0, 1].map(|j| if whole { let [a, b] = inset(&fronts[j], end[j]); fronts[j].over(rs[j], if j == 0 { [a.0, b.0] } else { [b.0, a.0] }) } else { Front::new(rs[j]) });
        let top = k.z(n) - EDGE[0];
        for f in &tops { glass(&mut k, f, main, n) }
        for s in &rs[2..] { back(&mut k, s, main, n, top) }
        plate(&mut k, &r, 0.80, top);
        k.area(&r, up);
    }
    k.info
}
/// A front of glass: its wall, how many panes it has, the pane of the entrance (the middle one, or left of the middle), and the panes that are
/// shafts of stone. These part a long front in three or five, alike on both sides of the entrance.
/// `strong`: long enough for a strong line now and then.
struct Front { s: Side, n: usize, way: usize, stone: Vec<usize>, strong: bool }
impl Front {
    fn new(s: Side) -> Front {
        let n = (s.l / PANE).round().max(1.0) as usize;
        let way = (n - 1) / 2;
        let far: &[f64] = if s.l < 56.0 { &[] } else if s.l < 120.0 { &[0.17] } else { &[0.1, 0.3] };
        let stone = far.iter().enumerate().flat_map(|(i, f)| { let d = 4 * (n as f64 * f / 4.0).round().max(1.0) as usize + 1 + i; [way - d, way + d] }).collect();
        Front { s, n, way, stone, strong: s.l > 30.0 }
    }
    /// The front `s` over this one that stands so many panes further in at its left and right end: its lines go on.
    fn over(&self, s: Side, i: [usize; 2]) -> Front {
        let n = self.n - i[0] - i[1];
        Front { s, n, way: self.way - i[0], stone: self.stone.iter().filter(|x| **x >= i[0] && **x < i[0] + n).map(|x| x - i[0]).collect(), strong: self.strong }
    }
    fn u(&self, i: usize) -> f64 { self.s.l * i as f64 / self.n as f64 }
    /// a pane between its two lines of metal; at a corner of the building the glass goes round it
    fn pane(&self, i: usize) -> V2 { [if i == 0 && self.s.e[0] > 0.0 { 0.0 } else { self.u(i) + 0.05 }, if i + 1 == self.n && self.s.e[1] > 0.0 { self.s.l } else { self.u(i + 1) - 0.05 }] }
    /// those of the panes r[0] to r[1] that are glass
    fn clear(&self, r: [usize; 2]) -> Vec<V2> { (r[0]..r[1]).filter(|i| !self.stone.contains(i)).map(|i| self.pane(i)).collect() }
    /// from where to where the panes r[0] to r[1] reach
    fn span(&self, r: [usize; 2]) -> V2 { [self.u(r[0]), self.u(r[1])] }
}
/// The glass of floors f0 to f1: a sheet to each pane, white floor edges, and what one sees behind the sheets.
fn glass(k: &mut Kit, f: &Front, f0: i32, f1: i32) {
    if f1 <= f0 { return }
    let z = [k.z(f0) - if f0 == 1 { EDGE[0] } else { 0.0 }, k.z(f1) - EDGE[0]];
    let (cols, rows, all) = (f.clear([0, f.n]), k.rows(f0, f1, EDGE[1], FL - EDGE[0]), [0, f.n]);
    k.grid(&f.s, &Grid { mat: "Slab", u: f.span(all), z, cols: &cols, rows: &rows, win: &SHEET, ..GRID });
    for r in &rows { inside(k, &f.s, &cols, *r) }
    lines(k, f, all, z, true);
}
/// Behind the sheets: a row of columns, and the edge of a lit ceiling.
fn inside(k: &mut Kit, s: &Side, cols: &[V2], z: V2) {
    if !k.m.mid() { return }
    for (i, c) in cols.iter().enumerate() {
        k.quad(s, "Light", [c[0].max(0.06) + 0.05, c[1].min(s.l - 0.06) - 0.05], [z[1] - 0.24, z[1] - 0.05], -0.10);
        if i % 2 == 1 { k.quad(s, "Column", [c[0] + 0.5, c[0] + 0.95], [z[0] + 0.05, z[1] - 0.24], -0.10) }
    }
}
/// The shafts among the panes r[0] to r[1], and the thin metal between two panes. On a long front every fourth line is strong, counted from the
/// entrance both ways, and so are the two beside a shaft. `top`: one sees them from above.
fn lines(k: &mut Kit, f: &Front, r: [usize; 2], z: V2, top: bool) {
    let (s, w) = (&f.s, f.way);
    for i in f.stone.iter().filter(|i| **i >= r[0] && **i < r[1]) { k.quad(s, "Stone", [f.u(*i), f.u(i + 1)], z, 0.04) }
    for i in r[0]..=r[1] {
        let u = f.u(i);
        if i == 0 && s.e[0] > 0.0 || i == f.n && s.e[1] > 0.0 {
            // (the post of a corner belongs to the front before it)
            if i > 0 || s.main() { k.bx(s, "Metal", if i == 0 { [-0.12, 0.13] } else { [s.l - 0.13, s.l + 0.12] }, [-0.13, 0.12], z, if top { "b" } else { "bt" }) }
            continue;
        }
        let far = if i <= w { w - i - f.stone.iter().filter(|x| **x >= i && **x < w).count() } else { i - w - 1 - f.stone.iter().filter(|x| **x < i && **x > w).count() };
        let (t, out) = if f.strong && (far % 4 == 0 || f.stone.iter().any(|x| *x == i || x + 1 == i)) { (0.26, 0.34) } else { (0.10, 0.20) };
        k.pier(s, "Metal", [(u - t / 2.0).max(0.0), (u + t / 2.0).min(s.l)], [0.0, out], z, top);
    }
}
/// A back: light brick with plain windows; the stone of the street goes round the corner by a metre.
fn back(k: &mut Kit, s: &Side, f0: i32, f1: i32, top: f64) {
    let z = [k.z(f0), top];
    let win = Win { panes: Panes::Leaves(2), frame: "Metal", deep: 0.22, ..WIN };
    k.grid(s, &Grid { mat: "Rear", u: s.span(0.0), z, cols: &spread(s.l, 1.2, 4.2, 2.2), rows: &k.rows(f0, f1, 1.0, 3.3), win: &win, ..GRID });
}
/// Shops two panes wide between stone piers, the entrance of the house in a pane of its own in the middle of the main front.
fn shops(k: &mut Kit, f: &Front, top: f64) {
    let (s, n) = (&f.s, f.n);
    let way = if s.main() && n > 1 { f.way } else { n };
    let (mut holes, mut i) = (vec![], 0);
    while i < n {
        if f.stone.contains(&i) { i += 1; continue }
        // (a shop gets a third pane where one would be left over)
        let left = f.stone.iter().chain(&[way, n]).filter(|x| **x > i).min().unwrap() - i;
        let m = if i == way { 1 } else if left == 3 { 3 } else { left.min(2) };
        holes.push((hole([f.u(i) + if i == 0 { 0.35 } else { 0.24 }, f.u(i + m) - if i + m == n { 0.35 } else { 0.24 }], 0.0, top - if i == way { DOOR.head } else { 0.4 }), i == way));
        i += m;
    }
    let only: Vec<Hole> = holes.iter().map(|h| h.0).collect();
    k.panel(s, "Stone", s.span(0.0), [0.0, top], 0.0, &only);
    let shop = Shop { frame: "Metal", foot: "Stone", deep: 0.25, pane: PANE, ..SHOP };
    for (i, (h, way)) in holes.iter().enumerate() { if *way { k.entrance(s, h, 0.0, "Stone", &DOOR) } else { k.shop(s, h, 0.0, "Stone", &shop, Some(if i % 2 == 0 { 0.85 } else { 0.15 })) } }
}
/// The banking hall behind the panes r[0] to r[1]: glass from the pavement to the ceiling. Pane `door` is the entrance, under a thin metal roof.
fn hall(k: &mut Kit, f: &Front, r: [usize; 2], top: f64, door: Option<usize>) {
    let (s, u, cols, z) = (&f.s, f.span(r), f.clear(r), [0.30, top - 0.05]);
    let way = door.filter(|_| k.m.mid() || cols.len() == 1).map(|i| f.pane(i));
    if let Some(c) = way {
        let mut holes: Vec<Hole> = cols.iter().map(|u| hole(*u, if u[0] == c[0] { 4.10 } else { z[0] }, z[1])).collect();
        holes.push(hole(c, 0.0, 3.9));
        k.panel_with(s, "Slab", "Metal", u, [0.0, top], 0.0, &holes);
        let own = holes.pop().unwrap();
        for h in &holes { k.win(s, h, 0.0, "Slab", &SHEET) }
        k.entrance(s, &own, 0.0, "Metal", &DOOR);
        k.marquee(s, [(own.mid() - 0.8 * PANE).max(0.05), (own.mid() + 0.8 * PANE).min(s.l - 0.05)], 0.0, 3.92, 1.35, 0.2, "Metal");
    } else {
        k.grid(s, &Grid { mat: "Slab", u, z: [0.0, top], cols: &cols, rows: &[z], win: &SHEET, ..GRID });
        if let Some(i) = door { k.info.doors.push(s.p((f.u(i) + f.u(i + 1)) / 2.0, 0.0)) }
    }
    let seen: Vec<V2> = cols.iter().filter(|c| way.is_none_or(|w| w[0] != c[0])).copied().collect();
    inside(k, s, &seen, z);
    // the foot, broken at the entrance
    for u in match way { Some(c) => vec![[u[0], c[0]], [c[1], u[1]]], None => vec![u] } { if k.m.near() && u[1] - u[0] > 0.1 { k.bx(s, "Stone", u, [0.0, 0.04], [0.0, 0.28], "kblr") } else { k.quad(s, "Stone", u, [0.0, 0.28], 0.03) } }
    lines(k, f, r, [0.0, top], false);
}
fn disc(k: &mut Kit, s: &Side, mat: &str, c: V2, r: f64, w: f64) {
    let n = k.m.pick(24, 10, 6);
    let p: Vec<V3> = (0..n).map(|i| { let t = TAU * i as f64 / n as f64; s.at(c[0] + r * t.cos(), w, c[1] + r * t.sin()) }).collect();
    k.m.poly(mat, &p)
}
/// a flat bar on a wall from `c` outwards, `turn` of a full circle to the right of upright
fn hand(k: &mut Kit, s: &Side, mat: &str, c: V2, turn: f64, r: V2, wide: f64, w: f64) {
    let (x, y) = (TAU * turn).sin_cos();
    let q = |r: f64, t: f64| s.at(c[0] + x * r + y * t, w, c[1] + y * r - x * t);
    k.m.quad(mat, q(r[0], -wide / 2.0), q(r[0], wide / 2.0), q(r[1], wide / 2.0), q(r[1], -wide / 2.0))
}
/// The open corner: both streets step back under the first floor, about `a` metres and always whole panes, behind a column or the stone corner.
fn porch(k: &mut Kit, fs: &[Front; 2], a: f64, corner: f64, top: f64) {
    let ([s, e], n) = (fs, [0, 1].map(|i| ((a - corner) / PANE).round().clamp(1.0, (fs[i].n - 1).max(1) as f64) as usize));
    hall(k, s, [0, s.n - n[0]], top, None);
    hall(k, e, [n[1], e.n], top, None);
    let (x, y) = (s.s.l - s.u(s.n - n[0]) + corner, e.u(n[1]) + corner);
    let p = |u: f64, w: f64| s.s.p(s.s.l + corner - u, -w);
    // (the door faces the opening)
    let side = Front::new(Side { a: p(x, 0.0), l: y, e: [0.0; 2], ..e.s });
    let end = Front::new(Side { a: p(x, y), l: x, e: [0.0; 2], ..s.s });
    hall(k, &side, [0, side.n], top, None);
    hall(k, &end, [0, end.n], top, Some(if corner > 0.0 { 0 } else { end.way }));
    let c = [p(x, 0.0), p(0.0, 0.0), p(0.0, y), p(x, y)];
    k.m.poly("Foot", &c.map(|p| at(p, 0.03)));
    k.m.poly("Slab", &[c[3], c[2], c[1], c[0]].map(|p| at(p, top)));
    if k.m.near() { for t in [0.36, 0.70] { let (o, i) = (p(x - 0.5, y * t), p(corner.max(0.5), y * t + 0.35)); k.m.poly("Light", &[[o[0], i[1]], [i[0], i[1]], [i[0], o[1]], [o[0], o[1]]].map(|p| at(p, top - 0.01))) } }
    if corner == 0.0 { let (c, n) = (p(0.42, 0.42), k.m.pick(16, 8, 4)); k.m.prism("Metal", &ngon(c[0], c[1], 0.30, n, 0.5), 0.0, top, None, None) }
}
/// The stone corner over both streets: on each face a clock, under it a tall metal grille, and on the pavement a show case as wide as that.
fn tower(k: &mut Kit, ss: &[Side], a: f64, top: f64) {
    let (s, e, out) = (&ss[0], &ss[1], 0.34);
    let (p, q) = (s.p(s.l - a, out), e.p(a, out));
    k.m.prism("Stone", &[p, [q[0], p[1]], q, [p[0], q[1]]], 0.0, top, Some("Stone"), None);
    let l = a + out;
    for f in [Side { a: p, l, e: [0.0; 2], ..*s }, Side { a: [q[0], p[1]], l, e: [0.0; 2], ..*e }] {
        let (r, c) = ((l * 0.27).clamp(0.55, 1.05), l / 2.0);
        let y = top - 0.60 - r;
        clock(k, &f, [c, y], r);
        let (g, z) = ((l * 0.25).clamp(0.5, 1.15), [if y - r > GH + 3.0 { GH - EDGE[0] + 0.3 } else { 0.9 }, y - r - 0.55]);
        grille(k, &f, [c - g, c + g], z);
        if z[0] > 4.0 { case(k, &f, [c - g, c + g], [0.95, 3.75]) }
        k.course(&[f], "Metal", top - 0.14, 0.14, 0.05);
    }
}
fn clock(k: &mut Kit, s: &Side, c: V2, r: f64) {
    if k.m.mid() { disc(k, s, "Metal", c, r + 0.10, 0.03) }
    disc(k, s, "Dial", c, r, 0.05);
    if !k.m.near() { return }
    for i in 0..12 { hand(k, s, "Hand", c, i as f64 / 12.0, [r * 0.80, r * 0.92], r * if i % 3 == 0 { 0.09 } else { 0.05 }, 0.055) }
    // (ten past ten, as in every shop window)
    hand(k, s, "Hand", c, 10.17 / 12.0, [-r * 0.12, r * 0.52], r * 0.10, 0.060);
    hand(k, s, "Hand", c, 10.0 / 60.0, [-r * 0.15, r * 0.78], r * 0.07, 0.065);
}
fn grille(k: &mut Kit, s: &Side, u: V2, z: V2) {
    if !k.m.near() { return k.quad(s, "GrilleFar", u, z, 0.03) }
    k.quad(s, "Slot", u, z, 0.02);
    let n = ((u[1] - u[0]) / 0.21).round() as usize;
    for i in 0..=n { let c = u[0] + (u[1] - u[0]) * i as f64 / n as f64; k.bx(s, "Grille", [c - 0.04, c + 0.04], [0.02, 0.16], z, "kb") }
    for y in [z[0], z[1] - 0.10] { k.bx(s, "Grille", [u[0] - 0.08, u[1] + 0.08], [0.02, 0.18], [y, y + 0.10], "k") }
}
fn case(k: &mut Kit, s: &Side, u: V2, z: V2) {
    let (a, b, t) = (u[0] - 0.09, u[1] + 0.09, 0.09);
    k.quad(s, "Grille", [a, b], [z[0] - t, z[1] + t], 0.03);
    k.pane(s, "Shop", u, z, 0.05, 0.0);
    if !k.m.near() { return }
    for u in [[a, a + t], [b - t, b]] { k.bx(s, "Grille", u, [0.02, 0.16], z, "kbt") }
    for y in [z[0] - t, z[1]] { k.bx(s, "Grille", [a, b], [0.02, 0.18], [y, y + t], "k") }
}
/// A thin roof that reaches `out` past the walls `r`, white below. Its edge is metal; the game's rooftop goes on it.
fn plate(k: &mut Kit, r: &[V2], out: f64, z: f64) {
    let r = rect(r[0][0] - out, r[0][1] - out, r[2][0] + out, r[2][1] + out);
    let p: Vec<V3> = r.iter().rev().map(|p| at(*p, z)).collect();
    k.m.poly("Slab", &p);
    for s in &sides(&r) { k.quad(s, "Metal", s.span(0.0), [z, z + 0.20], 0.0) }
    k.roof(&r, z + 0.20, 0.06, "Metal", "Metal", "Roof", false);
}
/// The roof of the plain box floats over a strip of dark glass.
fn float(k: &mut Kit, ring: &[V2], z: f64) {
    let i = 0.9;
    let r = rect(ring[0][0] + i, ring[0][1] + i, ring[2][0] - i, ring[2][1] - i);
    for s in &sides(&r) {
        k.quad(s, "Slot", s.span(0.0), [z - 0.44, z + 0.62], 0.0);
        if k.m.near() && s.street() { let n = (s.l / PANE).round().max(1.0) as usize; for j in 0..=n { let u = cl(s.l * j as f64 / n as f64, 0.06, s.l - 0.06); k.bx(s, "Metal", [u - 0.05, u + 0.05], [0.0, 0.08], [z - 0.40, z + 0.62], "kbt") } }
    }
    plate(k, ring, 0.35, z + 0.62);
}
/// A low hedge along the edge of the terrace, on the streets, in tubs as long as a pane.
fn hedge(k: &mut Kit, ss: &[Side], end: V2, z: f64) {
    for s in ss.iter().filter(|s| s.street()) {
        let u = if s.main() { [end[0] + 0.15, s.l - 0.45] } else { [1.25, s.l - end[1] - 0.15] };
        k.bx(s, "Tub", u, [-1.10, -0.45], [z, z + 0.50], "b");
        let n = if k.m.near() { ((u[1] - u[0]) / PANE).round().max(1.0) as usize } else { 1 };
        let one = (u[1] - u[0]) / n as f64;
        for i in 0..n { let a = u[0] + one * i as f64; k.bx(s, "Hedge", [a + 0.08, a + one - 0.08], [-1.03, -0.52], [z + 0.45, z + 1.08], "b") }
    }
}

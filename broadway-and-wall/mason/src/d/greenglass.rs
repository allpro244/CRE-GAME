//! GREEN GLASS OFFICE, after the glass tower of Fifth Avenue, 1959: one flat wall of large panes with a panel of sea-green glass at
//! every floor and thin aluminium lines in front, on a street level of pale marble, under a band of louvres. Shapes: the sheer
//! box; a set-back top; a marble end bay that rises the whole height on both streets.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 5.4;
const FL: f64 = 3.7;
const PANE: f64 = 1.95;
/// the clear glass of a floor: from, to
const LOW: f64 = 0.82;
const HIGH: f64 = 3.36;
/// how far the thin lines and the strong ones stand out
const LINE: f64 = 0.09;
const FIN: f64 = 0.26;
/// the dark joint between the marble and the glass
const JOINT: f64 = 0.34;
/// how far a marble bay reaches round its corner
const TURN: f64 = 3.0;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.45, lot.d / 2.0 - 0.45, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let up = if lot.shape == 2 && n >= 4 { (n * 3 / 10).clamp(1, 12) } else { 0 };
    let main = n - up;
    let ring = rect(-hw, -hd, hw, hd);
    let ss = sides(&ring);
    // the walls without their marble bays, which turn the corner into the backs
    let bay = if lot.shape == 3 { (slim * 0.22).clamp(2.2, 5.2) } else { 0.0 };
    let less = |s: &Side| if bay == 0.0 { *s } else if s.main() { s.part(bay, s.l) } else if s.street() { s.part(0.0, s.l - bay) } else if s.o[0] < -0.5 { s.part(0.0, s.l - TURN) } else { s.part(TURN, s.l) };
    let glass: Vec<Front> = ss.iter().map(|s| front(&less(s))).collect();
    let base = if n >= 9 { 2 } else { 1 };
    k.foot(base);
    street(&mut k, &glass, lot.ground, base, slim);
    let high = 1.7 + 1.6 * ((n - 6) as f64 / 20.0).clamp(0.0, 1.0);
    let roof = k.z(main);
    let top = tier(&mut k, &glass, [base, main], if up > 0 { 1.5 } else { high });
    k.roof(&ring, roof, top - roof, "Louvre", "Metal", "Roof", up > 0);
    k.area(&ring, main);
    if bay > 0.0 { for s in &ss { if s.street() { marble(&mut k, s, if s.main() { [-0.12, bay] } else { [s.l - bay, s.l + 0.12] }, top + 0.12, main) } } }
    if up > 0 {
        // the top stands one or two panes further in, so that its lines go on over those below
        let inset: Vec<(usize, f64)> = glass.iter().map(|f| if f.n < 6 { (0, 1.25) } else { let i = if slim < 20.0 { 1 } else { 2 }; (i, f.s.l * i as f64 / f.n as f64) }).collect();
        let (x, y) = (hw - inset[0].1, hd - inset[1].1);
        let r = rect(-x, -y, x, y);
        let fs: Vec<Front> = sides(&r).iter().zip(&glass).zip(&inset).map(|((s, f), i)| if i.0 == 0 { front(s) } else { over(f, s, i.0) }).collect();
        let roof = k.z(n);
        let top = tier(&mut k, &fs, [main, n], high.min(2.6));
        k.roof(&r, roof, top - roof, "Louvre", "Metal", "Roof", false);
        k.area(&r, up);
    }
    k.info
}
/// A front: its wall, how many panes it has (an even number: a bay of the street level is two), after which of them a strong line stands, and
/// which of these are the great ones that part a long front in three or five.
struct Front { s: Side, n: usize, at: Vec<usize>, great: Vec<usize> }
fn front(s: &Side) -> Front {
    // (a strong line after every other bay, alike from both ends)
    let n = (s.l / (2.0 * PANE)).round().max(1.0) as usize;
    let mid = if n % 4 == 1 { 1 } else { 3 };
    let (mut at, mut i) = (vec![0], 0);
    while i < n { i += if n % 2 == 1 && i == (n - mid) / 2 { mid } else { 2 }; at.push(2 * i) }
    let parts = if s.l < 56.0 || !s.street() { 1 } else if s.l < 120.0 { 3 } else { 5 };
    let near = |t: f64| *at.iter().min_by(|a, b| (**a as f64 - t).abs().total_cmp(&(**b as f64 - t).abs())).unwrap();
    let great = (1..parts).map(|i| near((2 * n * i) as f64 / parts as f64)).collect();
    Front { s: *s, n: 2 * n, at, great }
}
/// The front `s` over `f` that begins `i` panes further in at both ends: with the same lines.
fn over(f: &Front, s: &Side, i: usize) -> Front {
    let n = f.n - 2 * i;
    let on = |v: &Vec<usize>| v.iter().filter(|a| **a > i && **a < i + n).map(|a| a - i).collect::<Vec<_>>();
    Front { s: *s, n, at: [vec![0], on(&f.at), vec![n]].concat(), great: on(&f.great) }
}
impl Front {
    fn u(&self, i: usize) -> f64 { self.s.l * i as f64 / self.n as f64 }
    /// the bays of the street level, `gap` between two and `end` at the corners
    fn bays(&self, gap: f64, end: f64) -> Vec<V2> { let n = self.n / 2; (0..n).map(|i| [self.u(2 * i) + if i == 0 { end } else { gap / 2.0 }, self.u(2 * i + 2) - if i + 1 == n { end } else { gap / 2.0 }]).collect() }
}
/// The metal in front of the glass: thin lines, strong ones, and for a great one two with a shaft of metal between them.
fn lines(k: &mut Kit, f: &Front, all: bool, w: f64, z: V2) {
    let s = &f.s;
    for i in 0..=f.n {
        let (u, strong) = (f.u(i), f.at.contains(&i));
        if !strong && !all { continue }
        let mut bar = |u: f64, h: f64, out: f64| k.pier(s, "Metal", [(u - h).max(0.0), (u + h).min(s.l)], [w, out], z, false);
        if !strong { bar(u, 0.04, LINE) } else if !s.street() { bar(u, 0.05, LINE) } else if !f.great.contains(&i) { bar(u, 0.08, FIN) } else {
            for u in [u - 0.44, u + 0.44] { bar(u, 0.08, 0.42) }
            k.quad(s, "Louvre", [u - 0.40, u + 0.40], z, 0.15)
        }
    }
}
/// Some floors of glass and the louvres over them. Returns the top of the metal edge.
fn tier(k: &mut Kit, fs: &[Front], f: [i32; 2], high: f64) -> f64 {
    let (z0, z1) = (k.z(f[0]) + if f[0] < 3 { JOINT } else { 0.0 }, k.z(f[1]));
    // (a tall one has floors of machines behind louvres: half way up, or at a third and two thirds)
    let (n, belts) = (f[1] - f[0], if f[1] - f[0] > 40 { 2 } else { (f[1] - f[0] > 18) as i32 });
    for s in fs {
        wall(k, s, f, z0, z1);
        for i in 1..=belts { let z = k.z(f[0] + n * i / (belts + 1)); louvres(k, &s.s, z + LOW - 0.07, z + HIGH + 0.07) }
        louvres(k, &s.s, z1, z1 + high);
        lines(k, s, false, 0.0, [z1, z1 + high]);
    }
    let ss: Vec<Side> = fs.iter().map(|f| f.s).collect();
    k.steps(&ss, "Metal", z1 + high, 0.0, &[[0.26, FIN + 0.05]])
}
/// A flat wall of glass: clear panes and opaque ones in turn, thin metal in front.
fn wall(k: &mut Kit, f: &Front, [f0, f1]: [i32; 2], z0: f64, z1: f64) {
    let (s, n, rows) = (&f.s, f.n, k.rows(f0, f1, LOW, HIGH));
    if k.m.near() {
        let (back, top) = (-0.05, ROOM * (k.n + 5) as f64);
        for (i, r) in rows.iter().enumerate() {
            // (one sheet a floor, a little past its panes: the game gives each stretch of 1.6 of its measure a room of its own)
            let v = (f0 + i as i32) as f64 * ROOM;
            let (b, z) = (1.6 * (n + 1) as f64, [r[0] - 0.12, r[1] + 0.12]);
            k.m.quad_uv("Glass", s.at(0.0, back, z[0]), s.at(s.l, back, z[0]), s.at(s.l, back, z[1]), s.at(0.0, back, z[1]), [[1.6, v + 0.8], [b, v + 0.8], [b, v + 3.46], [1.6, v + 3.46]], [1.6 * (n + 2) as f64, top]);
        }
        for i in 0..=rows.len() {
            let z = [if i == 0 { z0 } else { rows[i - 1][1] }, if i == rows.len() { z1 } else { rows[i][0] }];
            for j in 0..n { let t = ["Green", "GreenA", "GreenB"][(j * 7 + i * 5 + (j * i) % 3) % 3]; k.quad(s, t, [f.u(j), f.u(j + 1)], z, 0.0) }
            for y in [z[0], z[1] - 0.07] { k.quad(s, "Metal", [0.0, s.l], [y, y + 0.07], 0.03) }
        }
    } else {
        let cols: Vec<V2> = (0..n).map(|i| [f.u(i) + 0.045, f.u(i + 1) - 0.045]).collect();
        k.grid(s, &Grid { mat: "Metal", u: s.span(0.0), z: [z0, z1], cols: &cols, rows: &rows, win: &Win { panes: Panes::One, deep: 0.05, frame: "Metal", bar: 0.03, ..WIN }, apron: "Green", ..GRID });
        for z in [[z0, rows[0][0]], [rows[rows.len() - 1][1], z1]] { k.quad(s, "Green", [0.05, s.l - 0.05], z, 0.01) }
    }
    lines(k, f, true, -0.05, [z0, z1]);
}
/// a floor of the game's glass
const ROOM: f64 = 3.55;
/// A band of louvres.
fn louvres(k: &mut Kit, s: &Side, z0: f64, z1: f64) {
    // (a little in front of the wall behind it, more so further off)
    let w = k.m.pick(0.02, 0.05, 0.10);
    k.quad(s, if k.m.near() { "Slot" } else { "Louvre" }, s.span(w), [z0, z1], w);
    if k.m.near() {
        let n = ((z1 - z0) / 0.42).round() as usize;
        for i in 0..n { let z = z0 + (z1 - z0) * (i as f64 + 0.18) / n as f64; k.bx(s, "Louvre", [0.0, s.l], [0.0, 0.13], [z, z + 0.24], "klrb") }
    }
}
/// A bay of marble from the pavement to over the roof, a slot of glass up its middle past `floors` floors.
fn marble(k: &mut Kit, s: &Side, u: V2, top: f64, floors: i32) {
    let (out, deep) = (0.42, 0.40);
    k.bx(s, "Marble", u, [-TURN, out], [0.0, top], "fb");
    let l = u[1] - u[0];
    let face = Side { a: s.p(u[0], out), l, e: [0.0; 2], ..*s };
    let half = (l * 0.13).clamp(0.36, 0.60);
    let ([a, b], z) = ([l / 2.0 - half, l / 2.0 + half], [0.45, k.z(floors) - 0.1]);
    k.panel(&face, "Marble", [0.0, l], [0.0, top], 0.0, &[hole([a, b], z[0], z[1])]);
    let q = |u: f64, w: f64, z: f64| face.at(u, w, z);
    k.m.quad("Marble", q(a, 0.0, z[0]), q(a, -deep, z[0]), q(a, -deep, z[1]), q(a, 0.0, z[1]));
    k.m.quad("Marble", q(b, -deep, z[0]), q(b, 0.0, z[0]), q(b, 0.0, z[1]), q(b, -deep, z[1]));
    k.m.quad("Marble", q(a, 0.0, z[0]), q(b, 0.0, z[0]), q(b, -deep, z[0]), q(a, -deep, z[0]));
    k.m.quad("Marble", q(a, -deep, z[1]), q(b, -deep, z[1]), q(b, 0.0, z[1]), q(a, 0.0, z[1]));
    wall(k, &front(&Side { a: face.p(a, -deep), l: b - a, ..face }), [0, floors], z[0], z[1]);
    k.course(&[face], "Metal", top - 0.16, 0.16, 0.06);
}
/// The street level in marble: a lobby behind tall glass, shops, or a hall set back behind columns. On a tall building it takes
/// two floors.
fn street(k: &mut Kit, fs: &[Front], ground: u8, base: i32, slim: f64) {
    let tall = Win { panes: Panes::Leaves(2), frame: "Metal", bar: 0.07, deep: 0.10, ..WIN };
    let door = Entry { wide: 3.0, head: 1.3, frame: "Metal", ..ENTRY };
    let (w, z) = (0.16, k.z(base));
    match ground {
        1 => for f in fs { lobby(k, f, base, w, &tall, &Entry { cover: Cover::Metal("Metal"), ..door }) },
        2 => for f in fs { if f.s.street() { shops(k, f, base, w, &Win { deep: 0.30, ..tall }, &door) } else { lobby(k, f, base, w, &tall, &door) } },
        _ => colonnade(k, fs, z, (slim * 0.14).clamp(1.2, 2.8), w, &tall, &door),
    }
    for Front { s, .. } in fs { k.strip(s, "Marble", None, -0.06, w, z, true); k.quad(s, "Slot", s.span(0.0), [z, z + JOINT], -0.03) }
}
/// Shops between marble piers under the strong lines, wide windows over them on a tall building; the entrance in the middle of the main front.
fn shops(k: &mut Kit, f: &Front, base: i32, w: f64, win: &Win, door: &Entry) {
    let (s, at, last) = (&f.s, &f.at, f.at.len() - 1);
    let cols: Vec<V2> = (0..last).map(|i| [f.u(at[i]) + if i == 0 { 0.7 } else { 0.4 }, f.u(at[i + 1]) - if i + 1 == last { 0.7 } else { 0.4 }]).collect();
    let (head, way) = (GH - 0.75, if s.main() { cols.len() / 2 } else { usize::MAX });
    let mut holes: Vec<(Hole, u8)> = vec![];
    for (i, c) in cols.iter().enumerate() {
        let (l, wide) = (c[1] - c[0], door.wide.min(c[1] - c[0]));
        if i != way { holes.push((hole(*c, 0.0, head), 1)); continue }
        // (a single one: the shop beside the door; else the door between two windows)
        let rest = if cols.len() == 1 { l - wide - 0.6 } else { (l - wide) / 2.0 - 0.6 };
        let c0 = if rest < 1.0 { (c[0] + c[1] - wide) / 2.0 } else if cols.len() == 1 { c[0] } else { c[0] + rest + 0.6 };
        holes.push((hole([c0, c0 + wide], 0.0, GH - door.head), 0));
        if rest >= 1.0 { if cols.len() == 1 { holes.push((hole([c[1] - rest, c[1]], 0.0, head), 1)) } else { for u in [[c[0], c[0] + rest], [c[1] - rest, c[1]]] { holes.push((hole(u, 0.5, head), 2)) } } }
    }
    let only: Vec<Hole> = holes.iter().map(|h| h.0).collect();
    k.panel(s, "Marble", s.span(w), [0.0, GH], w, &only);
    let shop = Shop { frame: "Metal", foot: "Foot", awning: "Awning", ..SHOP };
    for (i, (h, kind)) in holes.iter().enumerate() { match kind { 0 => k.entrance(s, h, w, "Marble", door), 1 => k.shop(s, h, w, "Marble", &shop, Some(if i % 2 == 0 { 0.8 } else { 0.2 })), _ => k.win(s, h, w, "Marble", win) } }
    if base == 2 { let z = k.z(2); k.grid(s, &Grid { mat: "Marble", u: s.span(w), z: [GH, z], w, cols: &cols, rows: &[[GH + 0.35, z - 0.7]], win: &Win { panes: Panes::Leaves(4), ..*win }, ..GRID }) }
}
/// A frame of marble before a wall of tall glass, a green panel where a floor crosses; the entrance in the middle of the main front.
fn lobby(k: &mut Kit, f: &Front, base: i32, w: f64, win: &Win, door: &Entry) {
    let (s, top, wi, cols) = (&f.s, k.z(base), w - 0.30, f.bays(0.72, 0.6));
    let rows = [[0.30, GH - 0.55], [GH + 0.45, top - 0.75]];
    let rows = &rows[..base as usize];
    let head = rows[rows.len() - 1][1];
    if !s.main() || k.m.l == 2 { k.grid(s, &Grid { mat: "Metal", u: s.span(wi), z: [0.0, top], w: wi, cols: &cols, rows, win, apron: "Green", ..GRID }) } else {
        let mut holes = vec![];
        for (i, c) in cols.iter().enumerate() { for (j, r) in rows.iter().enumerate() { let way = i == cols.len() / 2 && j == 0; holes.push((hole(*c, if way { 0.0 } else { r[0] }, r[1]), way)) } }
        let only: Vec<Hole> = holes.iter().map(|h| h.0).collect();
        k.panel_with(s, "Metal", "Green", s.span(wi), [0.0, top], wi, &only);
        for (h, way) in &holes { if *way { k.entrance(s, h, wi, "Metal", door) } else { k.win(s, h, wi, "Metal", win) } }
    }
    let mut from = s.u0(w);
    for i in 0..=cols.len() { let to = if i < cols.len() { cols[i][0] } else { s.u1(w) }; k.bx(s, "Marble", [from, to], [wi, w], [0.0, head], "kbt"); if i < cols.len() { from = cols[i][1] } }
    if k.m.l == 2 { k.quad(s, "Marble", s.span(w), [head, top], w) } else { k.bx(s, "Marble", s.span(w), [wi, w], [head, top], "kt") }
}
/// The two street fronts stand back behind a row of columns; the floors above run over them.
fn colonnade(k: &mut Kit, fs: &[Front], top: f64, r: f64, w: f64, win: &Win, door: &Entry) {
    let (under, base) = (top - 0.66, if top > GH + 1.0 { 2 } else { 1 });
    for f in fs {
        let s = &f.s;
        if !s.street() {
            // a back ends where the recess begins, in a thick wall that closes it (a marble bay does that by itself)
            let west = s.o[0] < -0.5;
            if s.e[west as usize] == 0.0 { lobby(k, f, base, w, win, door); continue }
            let u = if west { [s.l - r, s.l + w] } else { [-w, r] };
            lobby(k, &front(&if west { s.part(0.0, u[0]) } else { s.part(u[1], s.l) }), base, w, win, door);
            k.bx(s, "Marble", u, [-0.5, w], [0.0, under], if west { "lbt" } else { "rbt" });
            k.quad(s, "Marble", u, [under, top], w);
            continue;
        }
        let main = s.main();
        let inner = if main { Side { a: s.p(0.0, -r), l: s.l - r, e: [0.0, 1.0], ..*s } } else { Side { a: s.p(r, -r), l: s.l - r, e: [1.0, 0.0], ..*s } };
        lobby(k, &front(&inner), base, 0.0, win, door);
        // the beam over the columns, the ceiling behind it and the paving below
        k.quad(s, "Marble", s.span(w), [under, top], w);
        let (a, b) = (if main { [0.0, s.l - r] } else { [r, s.l] }, [if main { 0.0 } else { s.u0(w) }, if main { s.u1(w) } else { s.l }]);
        for (mat, z, up) in [("Ceiling", under, false), ("Foot", 0.03, true)] {
            let c = [s.at(a[0], -r, z), s.at(b[0], w, z), s.at(b[1], w, z), s.at(a[1], -r, z)];
            if up { k.m.poly(mat, &c) } else { k.m.poly(mat, &[c[3], c[2], c[1], c[0]]) }
        }
        // a column under each strong line (the one at the corner belongs to the main front; the closed end needs none)
        let last = f.at.len() - 1;
        for i in if main { 1..=last } else { 1..=last - 1 } {
            let c = if main && i == last { s.l + w - 0.36 } else { f.u(f.at[i]) };
            k.bx(s, "Column", [c - 0.36, c + 0.36], [w - 0.72, w], [0.0, under], "bt");
        }
    }
}

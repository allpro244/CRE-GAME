//! BROADWAY CORNER, after The Laureate, Broadway, New York, 2008: pale stone with belt courses and a deep cornice, stacks of
//! stone bay windows, iron balconies. Shapes: a round street corner; a top set back under a metal roof; bay windows all along
//! under a storey of metal.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 4.9;
const FL: f64 = 3.5;
const SILL: f64 = 0.48;
const HEAD: f64 = 2.94;
/// so much of a front goes to a window, and to a bay window
const PITCH: f64 = 3.3;
const WIDE: f64 = 4.9;
const END: f64 = 0.35;

/// One wall with its openings, and whether a bay window stands there; or a piece of the round corner.
struct Front { s: Side, b: Vec<(V2, bool)>, round: bool }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.5, lot.d / 2.0 - 0.5, lot.floors as i32);
    let r = if lot.shape == 1 { (lot.w.min(lot.d) * 0.26).clamp(2.4, 5.6) } else { 0.0 };
    // the pieces of the round corner: two make one curved window (from afar one does)
    let parts = if r < 3.3 { 4 } else { 6 };
    let turn = k.m.pick(parts, parts, parts / 2);
    let ring = rounded([-hw, -hd, hw, hd], [0.0, r, 0.0, 0.0], turn);
    let ss = sides(&ring);
    let fronts: Vec<Front> = ss.iter().enumerate().map(|(i, s)| if r > 0.0 && i > 0 && i <= turn {
        let e = 0.32;
        Front { s: *s, b: vec![([if turn < parts || i % 2 == 1 { e } else { 0.0 }, if turn < parts || i % 2 == 0 { s.l - e } else { s.l }], false)], round: true }
    } else { Front { s: *s, b: bays(s, lot.shape), round: false } }).collect();
    let corner: Vec<Side> = fronts.iter().filter(|f| f.round).map(|f| f.s).collect();

    let up = if lot.shape == 2 { if n >= 16 { 3 } else if n >= 7 { 2 } else { 1 } } else { 0 };
    let main = n - up;
    let base = if main >= 6 { 2 } else { 1 };
    k.foot(base);
    let attic = main - if main >= 10 { 2 } else { 1 };
    for f in &fronts { foot(&mut k, f, lot.ground, base) }
    if base > 1 { k.steps(&ss, "Trim", GH + 0.10, 0.16, &[[0.20, 0.10]]); }
    let mut z = k.steps(&ss, "Trim", k.z(base) - 0.10, 0.0, &[[0.18, 0.24], [0.22, 0.42], [0.10, 0.50]]);
    // belts of stone: under the last floors, and in a tall building every eight or so
    let cuts = ((attic - base) as f64 / 8.0).round().max(1.0) as i32;
    let belt: Vec<i32> = (0..=cuts).map(|i| base + (attic - base) * i / cuts).collect();
    for b in belt.windows(2) {
        let top = k.z(b[1]);
        for f in &fronts { wall(&mut k, f, [z, top], b[0]..b[1], false) }
        z = k.steps(&ss, "Trim", top - 0.12, 0.0, &[[0.22, 0.18], [0.16, 0.34]]);
    }
    let roof = k.z(main);
    let metal = lot.shape == 3;
    for f in &fronts { if metal { crown(&mut k, f, [z, roof], attic..main) } else { wall(&mut k, f, [z, roof], attic..main, true); order(&mut k, f, [z, roof - 0.45]) } }
    for f in fronts.iter().filter(|f| f.s.street() && !f.round) { hang(&mut k, f, base..attic) }
    if !corner.is_empty() { for f in base..=attic { if belt.contains(&f) || (f - base) % 3 == 0 && attic - f > 1 { let y = k.z(f) + if f == base { 0.42 } else { 0.32 }; bow(&mut k, &corner, y, 0.95) } } }
    let top = if metal { k.steps(&ss, "Metal", roof - 0.36, 0.0, &[[0.24, 0.30], [0.22, 1.05], [0.16, 1.16]]) } else { cornice(&mut k, &ss, roof) };
    let (w, c) = if metal { ("Metal", "Metal") } else { ("Wall", "Trim") };
    k.roof(&ring, roof, top - roof + if metal { 0.5 } else { 0.9 }, w, c, "Roof", up > 0);
    k.area(&ring, main);
    if up > 0 { mansard(&mut k, [hw, hd], main, n) }
    k.info
}
/// The openings of a wall. Shapes 1 and 2: a window, a bay window, some windows, a bay window, a window; shape 3: bay windows
/// and windows in turn. Of all such rows the one whose shares come nearest to PITCH and WIDE.
fn bays(s: &Side, shape: u8) -> Vec<(V2, bool)> {
    let l = s.l - 2.0 * END;
    if !s.street() { return spread(s.l, 0.9, 4.1, 1.9).into_iter().map(|c| (c, false)).collect() }
    let share = |r: &Vec<bool>| l / r.iter().map(|b| if *b { WIDE } else { PITCH }).sum::<f64>();
    let m = (l / 15.0).round().max(1.0) as usize;
    let row = |a: usize, g: usize, m: usize| -> Vec<bool> { let mut r = vec![false; a]; for i in 0..m { if i > 0 { r.extend(vec![false; g]) } r.push(true) } r.extend(vec![false; a]); r };
    let mut all: Vec<Vec<bool>> = if shape == 3 { (1..=30).map(|m| row(0, 1, m)).collect() } else if m == 1 { (0..4).map(|a| row(a, 0, 1)).collect() } else { (1..9).map(|g| row(1, g, m)).collect() };
    let off = |r: &Vec<bool>| share(r).ln().abs();
    all.sort_by(|a, b| off(a).partial_cmp(&off(b)).unwrap());
    let mut r = all.swap_remove(0);
    if !(0.78..1.32).contains(&share(&r)) { r = vec![false; (l / PITCH).round().max(1.0) as usize] }
    let f = share(&r);
    let mut u = END;
    r.into_iter().map(|on| {
        let p = f * if on { WIDE } else { PITCH };
        let half = if on { (p - 1.1).min(4.2) } else { (p * 0.66).clamp(0.9, 2.5) } / 2.0;
        u += p;
        ([u - p / 2.0 - half, u - p / 2.0 + half], on)
    }).collect()
}
/// where there is a bay window below, two windows
fn pairs(f: &Front) -> Vec<V2> { f.b.iter().flat_map(|(c, on)| if *on { split(&[*c], 2, 0.5) } else { vec![*c] }).collect() }
/// the wall; from afar in a colour that holds its pale sills and frames too
fn skin(k: &Kit) -> &'static str { if k.m.mid() { "Wall" } else { "WallF" } }
/// The stone wall with its windows; behind a bay window it is blank.
fn wall(k: &mut Kit, f: &Front, z: V2, floors: Range<i32>, all: bool) {
    let s = &f.s;
    let cols: Vec<V2> = if all { pairs(f) } else { f.b.iter().filter(|b| !b.1).map(|b| b.0).collect() };
    // (a flat frame round half a curved window would stand in the middle of it)
    let win = if !s.street() { Win { panes: Panes::Leaves(2), frame: "Metal", sill: "Trim", ..WIN } } else {
        let win = Win { frame: "Metal", deep: 0.26, bar: 0.08, sill: "Trim", ..WIN };
        if f.round { Win { panes: Panes::Tee(1), over: Over::Lintel("Trim", 0.18), ..win } } else { Win { panes: Panes::Tee(2), trim: "Trim", trim_w: 0.17, ..win } }
    };
    k.grid(s, &Grid { mat: skin(k), u: s.span(0.0), z, cols: &cols, rows: &k.rows(floors.start, floors.end, SILL, HEAD), win: &win, apron: if s.street() { "Panel" } else { "" }, ..GRID });
}
/// Flat columns between the windows of the last floors.
fn order(k: &mut Kit, f: &Front, z: V2) {
    if !f.s.street() || f.round { return }
    for p in f.b.windows(2) { let u = [p[0].0[1] + 0.24, p[1].0[0] - 0.24]; if u[1] - u[0] > 0.25 { k.pier(&f.s, "Trim", u, [0.0, 0.18], z, false) } }
}
/// The storey of metal and glass at the top of shape 3.
fn crown(k: &mut Kit, f: &Front, z: V2, floors: Range<i32>) {
    let s = &f.s;
    let cols = if s.street() { spread(s.l, 0.5, 2.75, 2.35) } else { spread(s.l, 0.9, 4.1, 2.1) };
    k.grid(s, &Grid { mat: "Metal", u: s.span(0.0), z, cols: &cols, rows: &k.rows(floors.start, floors.end, SILL, HEAD), win: &Win { panes: Panes::Tee(2), frame: "Metal", deep: 0.24, bar: 0.08, ..WIN }, apron: "Inlay", ..GRID });
}
/// What hangs on a front: its bay windows, and between them balconies over the base.
fn hang(k: &mut Kit, f: &Front, floors: Range<i32>) {
    let s = &f.s;
    let z = k.z(floors.start) + 0.42;
    for (c, on) in &f.b { if *on { bay(k, s, *c, floors.clone()) } }
    for r in f.b.split(|b| b.1) { if let (Some(a), Some(b)) = (r.first(), r.last()) { if floors.len() > 1 { k.balcony(s, [a.0[0] - 0.22, b.0[1] + 0.22], 0.0, z, 0.85, "Trim", "rail", "Iron") } } }
}
const JUT: f64 = 0.90;
/// A stack of bay windows in the wall's own stone or brick: in metal it stood out as a dark stripe from top to bottom (owner,
/// 2026-12-31). It stands on the base, and its roof is a balcony.
fn bay(k: &mut Kit, s: &Side, c: V2, floors: Range<i32>) {
    let (u, slant) = ([c[0] - 0.25, c[1] + 0.25], 0.60);
    let z = [k.z(floors.start) + 0.30, k.z(floors.end) + 0.12];
    let rows = k.rows(floors.start, floors.end, SILL, HEAD);
    let walls = jut(s, u, JUT, slant);
    for (i, b) in walls.iter().enumerate() {
        // (from afar its narrow sides are plain)
        if i != 1 && !k.m.mid() { k.quad(b, skin(k), b.span(0.0), z, 0.0); continue }
        // (from afar the glass has no sides to it: any deeper and one looks past it at the slim corner)
        let win = Win { panes: Panes::Tee(if i == 1 { 2 } else { 1 }), frame: "Metal", deep: if k.m.near() { 0.16 } else if k.m.mid() { 0.05 } else { 0.01 }, bar: 0.08, sill: "Trim", ..WIN };
        // (stone between and beside its windows, so that it is a part of the wall)
        let cols = if i != 1 { vec![[0.26, b.l - 0.26]] } else if b.l < 2.6 { vec![[0.34, b.l - 0.34]] } else { split(&[[0.34, b.l - 0.34]], 2, 0.42) };
        k.grid(b, &Grid { mat: skin(k), u: b.span(0.0), z, cols: &cols, rows: &rows, win: &win, apron: "Panel", ..GRID });
    }
    let p = |w: f64, z: f64| -> Vec<V3> { vec![s.at(u[0], 0.0, z), s.at(u[0] + slant, w, z), s.at(u[1] - slant, w, z), s.at(u[1], 0.0, z)] };
    let top = k.steps(&walls, "Trim", z[1], 0.0, &[[0.18, 0.10]]);
    k.m.poly("Trim", &p(JUT, top));
    k.m.poly("Wall", &p(JUT, z[0]).into_iter().rev().collect::<Vec<_>>());
    k.rail(&p(JUT + 0.02, top), 0.95, "Iron");
}
/// A balcony that follows the round corner.
fn bow(k: &mut Kit, round: &[Side], z: f64, out: f64) {
    let (low, r) = (z - 0.20, out - 0.06);
    let mut path = vec![round[0].at(0.0, 0.0, z), round[0].at(0.0, r, z)];
    for (i, s) in round.iter().enumerate() {
        let (first, last) = (i == 0, i + 1 == round.len());
        let (a, b) = (if first { 0.0 } else { s.u0(out) }, if last { s.l } else { s.u1(out) });
        k.quad(s, "Trim", [a, b], [low, z], out);
        k.m.poly("Trim", &[s.at(0.0, 0.0, z), s.at(a, out, z), s.at(b, out, z), s.at(s.l, 0.0, z)]);
        k.m.poly("Trim", &[s.at(s.l, 0.0, low), s.at(b, out, low), s.at(a, out, low), s.at(0.0, 0.0, low)]);
        if first { k.m.quad("Trim", s.at(0.0, 0.0, low), s.at(0.0, out, low), s.at(0.0, out, z), s.at(0.0, 0.0, z)) }
        if last { k.m.quad("Trim", s.at(s.l, out, low), s.at(s.l, 0.0, low), s.at(s.l, 0.0, z), s.at(s.l, out, z)) }
        path.push(s.at(if last { s.l } else { s.u1(r) }, r, z));
        if last { path.push(s.at(s.l, 0.0, z)) }
    }
    k.rail(&path, 1.02, "Iron");
}
fn cornice(k: &mut Kit, ss: &[Side], z: f64) -> f64 {
    let t = k.steps(ss, "Trim", z - 0.50, 0.0, &[[0.28, 0.12], [0.34, 0.24]]);
    if k.m.mid() { for s in ss.iter().filter(|s| s.street()) { let n = (s.l / 0.95).round().max(1.0) as usize; let at: Vec<f64> = (0..n).map(|i| (i as f64 + 0.5) * s.l / n as f64).collect(); k.row(s, "Trim", &at, 0.22, t, [0.28, 0.40, 0.60]) } }
    k.steps(ss, "Trim", t + 0.38, 0.0, &[[0.18, 0.86], [0.20, 1.02], [0.14, 1.14]])
}
/// Half a curved window in a wall that stands `w` out: it meets the other half where the two pieces of that wall meet.
fn half(s: &Side, c: V2, w: f64) -> V2 { [if c[0] < 0.01 { s.u0(w) } else { c[0] }, if c[1] > s.l - 0.01 { s.u1(w) } else { c[1] }] }
/// The base: shops or windows, and a row of windows over them.
fn foot(k: &mut Kit, f: &Front, ground: u8, floors: i32) {
    let (s, w, top) = (&f.s, 0.16, k.z(floors));
    let win = Win { panes: Panes::Tee(if f.round { 1 } else { 2 }), frame: "Metal", deep: 0.34, sill: "Trim", ..WIN };
    if !s.street() {
        let cols: Vec<V2> = f.b.iter().map(|b| b.0).collect();
        k.grid(s, &Grid { mat: "Base", u: s.span(w), z: [0.0, top], w, cols: &cols, rows: &(0..floors).map(|f| if f == 0 { [1.2, GH - 1.1] } else { [k.z(f) + SILL, k.z(f) + HEAD] }).collect::<Vec<_>>(), win: &Win { panes: Panes::Leaves(2), ..win }, ..GRID });
        return;
    }
    let head = GH - 0.66;
    if floors > 1 { k.grid(s, &Grid { mat: "Base", u: s.span(w), z: [GH, top], w, cols: &if f.round { vec![half(s, f.b[0].0, w)] } else { pairs(f) }, rows: &k.rows(1, floors, 0.62, HEAD - 0.1), win: &win, ..GRID }) }
    if f.round {
        // one sheet of glass goes round the corner behind the piers
        let c = half(s, f.b[0].0, w);
        let h = hole(c, if ground == 1 { 0.8 } else { 0.45 }, head);
        k.panel(s, "Base", s.span(w), [0.0, GH], w, &[h]);
        k.win(s, &h, w, "Base", &Win { panes: Panes::Tee(1), glass: if ground == 1 { "Glass" } else { "Shop" }, ..win });
        if ground > 1 { k.quad(s, "Metal", c, [0.0, 0.45], w + 0.02) }
        return;
    }
    // (a narrow front has its shop beside the entrance)
    let beside = s.main() && ground > 1 && f.b.len() == 1 && s.l > 5.6;
    let open: Vec<V2> = if beside { vec![[0.7, 2.6], [3.3, s.l - 0.7]] } else { f.b.iter().map(|(c, on)| { let g = if *on { 0.1 } else { 0.32 }; [c[0] - g, c[1] + g] }).collect() };
    let door = if !s.main() { 99 } else if beside { 0 } else { open.len() / 2 };
    let holes: Vec<Hole> = open.iter().enumerate().map(|(i, u)| Hole { u: *u, z: [if ground == 1 && i != door { 0.8 } else { 0.0 }, head], arch: if ground == 3 && i != door { 0.5 * (u[1] - u[0]) } else { 0.0 } }).collect();
    k.panel(s, "Base", s.span(w), [0.0, GH], w, &holes);
    let shop = Shop { frame: "Metal", foot: "Metal", awning: if ground == 2 { "Awning" } else { "" }, ..SHOP };
    let entry = Entry { wide: 2.6, head: 0.66, frame: "Metal", cover: Cover::Cloth("Canopy"), lamps: true, stone: "Trim", ..ENTRY };
    for (i, h) in holes.iter().enumerate() {
        // (every other shop has a door, and so has a wide one)
        let way = (h.w() > 3.2 || i % 2 == 0 || beside).then_some(if i % 4 < 2 { 0.2 } else { 0.8 });
        if i == door { k.entrance(s, h, w, "Base", &entry) } else if ground == 1 { k.win(s, h, w, "Base", &win) } else { k.shop(s, h, w, "Base", &shop, way) }
    }
}
/// The set-back top: a floor or two of stone, then the metal roof with its dormers.
fn mansard(k: &mut Kit, h: V2, f0: i32, f1: i32) {
    let i = (h[0].min(h[1]) * 0.17).clamp(0.9, 2.2);
    let r = block([-h[0] + i, -h[1] + i, h[0] - i, h[1] - i], 0.0);
    let ss = sides(&r);
    let (z0, eave, z1) = (k.z(f0), k.z(f1 - 1), k.z(f1));
    if f1 - f0 > 1 {
        for s in &ss {
            let cols = spread(s.l, 0.5, PITCH, 2.1);
            k.grid(s, &Grid { u: s.span(0.0), z: [z0, eave], cols: &cols, rows: &k.rows(f0, f1 - 1, 0.12, 2.80), win: &Win { panes: Panes::Tee(2), frame: "Metal", deep: 0.24, ..WIN }, apron: "Panel", ..GRID });
        }
    }
    let y = k.steps(&ss, "Trim", eave, 0.0, &[[0.14, 0.24], [0.14, 0.42]]);
    let lean = (h[0].min(h[1]) * 0.12).clamp(0.6, 1.3);
    let inner = block([-h[0] + i + lean, -h[1] + i + lean, h[0] - i - lean, h[1] - i - lean], 0.0);
    k.m.loft("Zinc", &r, &inner, y, z1);
    for s in &ss {
        let cols = spread(s.l, 0.9 + lean, PITCH, 1.7);
        for c in &cols { dormer(k, s, *c, [y, z1 - 0.35], lean * (z1 - 0.35 - y) / (z1 - y)) }
    }
    let ti = sides(&inner);
    let t = k.steps(&ti, "Metal", z1 - 0.10, 0.0, &[[0.16, 0.14], [0.10, 0.24]]);
    k.roof(&inner, z1, t - z1 + 0.4, "Zinc", "Metal", "Roof", false);
    k.area(&r, f1 - f0);
}
/// A window that stands out of the metal roof, under a small roof of its own.
fn dormer(k: &mut Kit, s: &Side, c: V2, z: V2, back: f64) {
    let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
    let (a, b) = (c[0] - 0.18, c[1] + 0.18);
    if !k.m.mid() { k.quad(s, "Metal", [a, b], z, 0.02); k.pane(s, "Glass", [c[0] + 0.12, c[1] - 0.12], [z[0] + 0.55, z[1] - 0.3], 0.05, 0.0); k.strip(s, "Metal", Some([a, b]), -back, 0.02, z[1], true); return }
    let win = Win { panes: Panes::Tee(2), frame: "Metal", deep: 0.14, ..WIN };
    k.grid(s, &Grid { mat: "Metal", u: [a, b], z, w: 0.02, cols: &[c], rows: &[[z[0] + 0.45, z[1] - 0.3]], win: &win, ..GRID });
    k.m.poly("Metal", &[q(a, -back, z[1]), q(a, 0.02, z[0]), q(a, 0.02, z[1])]);
    k.m.poly("Metal", &[q(b, 0.02, z[0]), q(b, -back, z[1]), q(b, 0.02, z[1])]);
    k.bx(s, "Metal", [a - 0.12, b + 0.12], [-back - 0.1, 0.18], [z[1], z[1] + 0.2], "b");
}

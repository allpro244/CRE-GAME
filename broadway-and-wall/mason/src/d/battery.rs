//! STONE AND BRICK APARTMENTS, after the blocks round Rector Place, Battery Park City, 1987: floors of pale cast stone with arches,
//! a shaft of orange-red brick with windows in pairs and stone courses every few floors, brick bay windows in the marked
//! bays, tall arches at the top. Shapes: gables over the marked bays; a set-back top under a copper roof; bay windows round
//! the street corner under a copper cap. The brick is one from corner to corner: stone only runs across, or is a sill or a lintel.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 4.8;
const FL: f64 = 3.3;
/// a window from its floor: its sill and its head
const SILL: f64 = 0.72;
const HEAD: f64 = 2.66;
/// a plain bay, how much wider a marked one is, and the solid wall at the ends of a front
const BAY: f64 = 4.2;
const WIDE: f64 = 1.16;
const END: f64 = 0.45;
/// how far things stand out: a marked bay, the stone of the base, the flat piers of the brick, the corner
const OUT: f64 = 0.45;
const LOW: f64 = 0.10;
const PIER: f64 = 0.16;
const TURN: f64 = 0.85;
const SASH: Win = Win { deep: 0.22, sill: "Stone", over: Over::Lintel("Stone", 0.24), ..WIN };
/// a window of several floors under an arch
const TALL: Win = Win { panes: Panes::Leaves(3), frame: "Metal", deep: 0.30, sill: "Stone", over: Over::Ring("Stone", 0.30), ..WIN };

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.5, lot.d / 2.0 - 0.5, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    // the floors: a stone base, the brick shaft, a crown; under the copper roof the last ones stand back
    let up = if lot.shape == 2 { (n / 5).clamp(1, 4) } else { 0 };
    let main = n - up;
    let base = if n >= 22 { 4 } else if n >= 8 { 3 } else { 2 };
    k.foot(base);
    let shaft = main - if up > 0 { 1 } else if main >= 24 { 3 } else { 2 };
    // the corner of bay windows has eight sides, `ap` from its middle, which is `a` in from both walls
    let ap = if lot.shape == 3 { (slim * 0.15).clamp(1.9, 3.3) } else { 0.0 };
    let a = (ap - TURN).max(0.0);
    let ring = block([-hw, -hd, hw, hd], a);
    let ss = sides(&ring);
    let hid = 0.4142 * ap + TURN;
    let mut all: Vec<Part> = vec![];
    for s in ss.iter().filter(|s| !s.cut()) {
        if !s.street() { all.push(back(s)); continue }
        if ap == 0.0 { all.extend(parts(s)); continue }
        let mut own = parts(&if s.main() { s.part(0.0, s.l - hid) } else { s.part(hid, s.l) });
        // (the stone under the corner is narrower than the corner itself: wall and courses go on up to it)
        let (t, u) = if s.main() { (own.last_mut(), [s.l - hid, s.l - hid + 0.7]) } else { (own.first_mut(), [hid - 0.7, hid]) };
        if let Some(t) = t { let t = &mut t.turns[0]; if !s.main() { t.a = t.p(-0.7, 0.0) } t.l += 0.7 }
        let top = k.z(base);
        k.quad(s, "Base", u, [0.0, top], LOW);
        all.extend(own);
    }
    if ap > 0.0 {
        // (the sides beside the ones on the streets run into the walls: they only carry the courses on)
        let c = sides(&eight([hw - a, -hd + a], ap - 0.35));
        for (s, turns) in [(c[5], vec![c[4], c[5]]), (c[6], vec![c[6]]), (c[7], vec![c[7], c[0]])] { all.push(Part { s, turns, bays: vec![Bay { c: s.l / 2.0, wide: s.l, bow: false }], mark: false, door: None, corner: true }) }
        if lot.ground > 1 { k.steps(&[c[4], c[5], c[6], c[7], c[0]], "Metal", 3.35, LOW, &[[0.22, 0.95]]); }
    }

    let (roof, belt, last) = (k.z(main), k.z(base), k.z(shaft));
    let mut z = 0.0;
    for p in &all { stone(&mut k, p, lot.ground, base); z = k.steps(&turns(&k, p), "Stone", belt - 0.30, 0.0, &[[0.22, 0.20], [0.24, 0.42], [0.14, 0.52]]) }
    // stone courses every few floors: at the heads of one floor and the sills of the next
    let q = ((shaft - base) as f64 / if n > 30 { 5.0 } else if n > 16 { 4.0 } else { 3.0 }).round().max(1.0) as i32;
    let lines: Vec<f64> = (1..q).map(|i| k.z(base + ((shaft - base) * i + q / 2) / q)).collect();
    let deep = (slim * 0.2).clamp(1.8, 3.2);
    if ap > 0.0 { corner(&mut k, [hw - a, -hd + a], ap, [base, shaft, main], &lines) }
    for p in all.iter().filter(|p| !p.corner) {
        brick(&mut k, p, z, base, shaft, Some(&lines));
        let round = turns(&k, p);
        belts(&mut k, &round, &lines);
        let z0 = k.steps(&round, "Stone", last - 0.25, 0.0, &[[0.18, 0.18], [0.22, 0.30], [0.12, 0.38]]);
        if lot.shape == 1 && p.mark { gable(&mut k, p, z0, shaft, main, deep); continue }
        if up == 0 && p.s.street() { arcade(&mut k, p, z0, shaft, main) } else { brick(&mut k, p, z0, shaft, main, None) }
        cornice(&mut k, p, roof - 0.50);
        // over a marked bay the parapet stands higher
        if p.mark { let l = p.s.l; k.bx(&p.s, "Wall", [0.0, l], [-OUT - 0.34, 0.0], [roof, roof + 1.75], "b"); k.bx(&p.s, "Stone", [-0.08, l + 0.08], [-OUT - 0.42, 0.08], [roof + 1.75, roof + 1.93], "") }
        else if p.s.street() { for u in lined(p, 0.0) { if u[0] != 0.0 && u[1] != p.s.l || u[1] - u[0] > 0.8 { k.bx(&p.s, "Stone", [u[0].max(-0.10), u[1].min(p.s.l + 0.10)], [-0.44, 0.10], [roof + 1.26, roof + 1.58], "b") } } }
    }
    k.roof(&ring, roof, 1.15, "Wall", "Stone", "Roof", up > 0);
    k.area(&ring, main);
    // the rooftop keeps clear of the gables, and of the corner: what is left beside it or behind it, whichever is more
    if let Some(t) = k.info.trays.last_mut() {
        if lot.shape == 1 && all.iter().any(|p| p.mark) { t.y0 += deep - 0.2; t.x1 -= deep - 0.2 }
        if ap > 0.0 {
            let (x, y) = (hw - a - ap - 0.4, -hd + a + ap + 0.4);
            if (x - t.x0) * (t.y1 - t.y0) > (t.x1 - t.x0) * (t.y1 - y) { t.x1 = t.x1.min(x) } else { t.y0 = t.y0.max(y) }
        }
    }
    if up > 0 { top(&mut k, [-hw, -hd, hw, hd], (slim * 0.1).clamp(1.3, 2.6), main, n) }
    k.info.trays.retain(|t| t.x1 - t.x0 > 2.0 && t.y1 - t.y0 > 2.0);
    if k.info.trays.is_empty() { k.info.eaves = k.z(n) }
    k.info
}

/// The stone courses round a wall: at the heads of one floor and the sills of the next.
fn belts(k: &mut Kit, ss: &[Side], lines: &[f64]) { for y in lines { k.course(ss, "Stone", y - FL + HEAD, 0.28, 0.20); k.course(ss, "Stone", y + SILL - 0.32, 0.32, 0.22); } }

// ------------------------------------------------------------------------------------------------------------ the front
#[derive(Clone, Copy)]
struct Bay { c: f64, wide: f64, /** it has a bay window */ bow: bool }
/// A stretch of a front on one plane: plain bays, or a marked one that stands out (`mark`): one bay, or three with a plain one in
/// the middle. `turns`: its front and what is beside it. `door`: the bay of the entrance. `corner`: a side of the round corner.
struct Part { s: Side, turns: Vec<Side>, bays: Vec<Bay>, mark: bool, door: Option<usize>, corner: bool }

/// The parts of a street front: plain bays at its ends, the marked middle, and on a long front more marked bays between; both
/// halves are alike.
fn parts(s: &Side) -> Vec<Part> {
    let l = s.l - 2.0 * END;
    // `e` plain bays at each end, `more` marked ones each side of the middle, `gap` plain ones apart; the middle: none, one or three
    let mut best = (f64::MAX, 1, 0, 0, 0);
    for e in 1..=3 { for more in 0..=8 { for gap in 2..=4 { for mid in [0, 1, 3] {
        if more == 0 && gap > 2 || mid == 0 && more > 0 { continue }
        let units = if mid == 0 { e as f64 } else { 2.0 * e as f64 + 2.0 * more as f64 * (gap as f64 + WIDE) + if mid == 3 { 1.0 + 2.0 * WIDE } else { WIDE } };
        let odd = match mid { 0 => 4.0, 1 => if l > 20.0 { 3.0 } else { 0.0 }, _ => if l < 17.5 { 3.0 } else { 0.0 } };
        let cost = (l / units / BAY).ln().abs() * 10.0 + odd + (e - 1) as f64 * 0.3 + more as f64 * 0.25 + (gap as f64 - 3.0).abs() * 0.2;
        if cost < best.0 { best = (cost, e, more, gap, mid) }
    } } } }
    let (_, e, more, gap, mid) = best;
    let mut run: Vec<(usize, bool)> = vec![(e, false)];
    if mid > 0 {
        for _ in 0..more { run.extend([(1, true), (gap, false)]) }
        run.push((mid, true));
        let rest: Vec<_> = run.iter().rev().skip(1).copied().collect();
        run.extend(rest);
    }
    let p = l / run.iter().map(|r| if r.1 { r.0 as f64 + if r.0 == 3 { 2.0 } else { 1.0 } * (WIDE - 1.0) } else { r.0 as f64 }).sum::<f64>();
    let (mut u, many) = (0.0, run.len());
    run.iter().enumerate().map(|(i, &(n, mark))| {
        let from = u;
        let mut c = if i == 0 { END } else { u };
        let bays: Vec<Bay> = (0..n).map(|j| { let bow = mark && j % 2 == 0; let wide = if bow { p * WIDE } else { p }; c += wide; Bay { c: c - wide / 2.0 - from, wide, bow } }).collect();
        u = if i + 1 == many { s.l } else { c };
        let door = (s.main() && i == many / 2).then_some(n / 2);
        let turns = if mark { jut(s, [from, u], OUT, 0.0) } else { vec![s.part(from, u)] };
        Part { s: turns[turns.len() / 2], turns, bays, mark, door, corner: false }
    }).collect()
}
/// The walls the courses of a part run round (from afar a marked bay has them on its front only).
fn turns(k: &Kit, p: &Part) -> Vec<Side> { if p.mark && k.m.l == 2 { vec![p.s] } else { p.turns.clone() } }
/// The plain walls beside the front of a part.
fn cheeks(k: &mut Kit, p: &Part, mat: &str, z: V2, w: f64) { for t in p.turns.iter().filter(|t| t.o != p.s.o) { k.quad(t, mat, t.span(w), z, w) } }
/// A back: plain bays from end to end.
fn back(s: &Side) -> Part {
    let bays = spread(s.l, 0.8, BAY, 2.0).iter().map(|c| Bay { c: (c[0] + c[1]) / 2.0, wide: BAY, bow: false }).collect();
    Part { s: *s, turns: vec![*s], bays, mark: false, door: None, corner: false }
}
/// The windows of a bay: a pair, one in a narrow bay and at the back.
fn pair(s: &Side, b: &Bay) -> Vec<V2> {
    if !s.street() { return vec![[b.c - 1.1, b.c + 1.1]] }
    let h = if b.wide < 3.0 { (b.wide * 0.29).clamp(0.45, 0.8) } else { (b.wide * 0.335).min(1.55) };
    split(&[[b.c - h, b.c + h]], if b.wide < 3.0 { 1 } else { 2 }, 0.22)
}
/// The flat piers between the bays and at the ends of a part, on a wall that stands `w` out. At the street corner those of both
/// fronts meet; at a back they end with the wall.
fn lined(p: &Part, w: f64) -> Vec<V2> {
    let (s, n) = (&p.s, p.bays.len());
    let ends = if s.main() { [s.u0(w), s.u1(w + PIER)] } else { [s.u0(w + PIER), s.u1(w)] };
    (0..=n).map(|i| {
        let x = if i < n { p.bays[i].c - p.bays[i].wide / 2.0 } else { p.bays[n - 1].c + p.bays[n - 1].wide / 2.0 };
        [if i == 0 { ends[0] } else { x - 0.42 }, if i == n { ends[1] } else { x + 0.42 }]
    }).collect()
}
fn arch(c: f64, r: f64, z0: f64, z1: f64) -> Hole { Hole { u: [c - r, c + r], z: [z0, z1], arch: r.min((z1 - z0) * 0.55) } }
/// The floors behind a window of several floors: metal hides them.
fn floors(k: &Kit, h: &Hole) -> Vec<f64> { (1..=k.n).map(|f| k.z(f)).filter(|y| *y > h.z[0] + 0.9 && y + 0.4 < h.z[1] - h.arch * 0.8).collect() }
fn tall(k: &mut Kit, s: &Side, h: &Hole, w: f64, wall: &str, win: &Win) {
    k.win(s, h, w, wall, win);
    let back = w - win.deep;
    for y in floors(k, h) { if k.m.near() { k.bx(s, "Metal", h.u, [back + 0.01, back + 0.14], [y - 0.42, y + 0.40], "klr") } else { k.quad(s, "Metal", h.u, [y - 0.42, y + 0.40], back + 0.12) } }
}
/// A wall with a row of such windows, all alike.
#[allow(clippy::too_many_arguments)]
fn row(k: &mut Kit, s: &Side, mat: &str, u: V2, z: V2, w: f64, holes: &[Hole], win: &Win) {
    if k.m.l < 2 { k.panel(s, mat, u, z, w, holes); for h in holes { tall(k, s, h, w, mat, win) } return }
    // from afar one sheet of glass behind piers, with the stones over it as one band
    let (h, cols): (Hole, Vec<V2>) = (holes[0], holes.iter().map(|h| h.u).collect());
    let head = h.z[1] - 0.2 * h.arch;
    let mut rows = vec![[h.z[0], head]];
    for y in floors(k, &h) { if let Some(r) = rows.last_mut() { r[1] = y - 0.42 } rows.push([y + 0.40, head]) }
    k.grid(s, &Grid { mat, u, z, w, cols: &cols, rows: &rows, win: &Win { sill: "", over: Over::None, ..*win }, apron: "Metal" });
    k.quad(s, "Stone", [cols[0][0], cols[cols.len() - 1][1]], [head, (head + 0.36).min(z[1])], w + 0.02);
}
/// Floors of windows in pairs. The two of a pair share their sill and, with `head`, their lintel.
fn pairs(k: &mut Kit, p: &Part, bays: &[Bay], head: bool, g: &Grid) {
    let (s, w) = (&p.s, g.w);
    let both: Vec<Vec<V2>> = bays.iter().map(|b| pair(s, b)).collect();
    // (from afar the wall draws the stones itself, as one band a floor; at the middle level `jamb` is the paint of the ledges)
    let own = Win { sill: "", over: Over::None, jamb: if k.m.l == 1 { "Stone" } else { "" }, ..*g.win };
    k.grid(s, &Grid { cols: &both.concat(), win: if k.m.l == 2 { g.win } else { &own }, ..*g });
    if k.m.l == 2 { return }
    for c in &both { for r in g.rows {
        let (u, thick) = ([c[0][0], c[c.len() - 1][1]], k.m.near() && k.lean < 2);
        let wide = [u[0] - 0.10, u[1] + 0.10];
        let stone = |k: &mut Kit, z: V2, out: f64| if thick { k.bx(s, "Stone", wide, [w, w + out], z, if z[0] > 9.0 { "kb" } else { "k" }) } else { k.quad(s, "Stone", wide, z, w + 0.02) };
        if !g.win.sill.is_empty() {
            stone(k, [r[0] - 0.16, r[0]], 0.08);
            if k.m.near() { k.strip(s, "Stone", Some(u), w - g.win.deep - 0.05, w, r[0] + 0.02, true) }
        }
        if head { stone(k, [r[1], r[1] + 0.24], 0.06) }
    } }
}

// ------------------------------------------------------------------------------------------------------------ base and shaft
/// The stone base of a part: the street level and the floors over it. 1: arched windows under tall square ones; 2: shops under
/// tall arches; 3: arches two floors tall from the pavement.
fn stone(k: &mut Kit, p: &Part, g: u8, b: i32) {
    let (s, w, top) = (&p.s, LOW, k.z(b));
    let span = s.span(w);
    let low = Win { over: Over::None, ..SASH };
    // the top of the openings on the pavement, and the floor over the tall ones
    let (line, f) = if g == 3 { (k.z(2), 2) } else { (GH, b.min(3)) };
    // (its courses end at the piers of a marked bay)
    let round = if p.mark { vec![Side { e: [0.0; 2], ..*s }] } else { p.turns.clone() };
    for z in if g == 3 { vec![line] } else { vec![line, k.z(f)] } { if z < top - 0.5 { k.course(&round, "Stone", z - 0.14, 0.28, LOW + 0.12); } }
    if !s.street() {
        let mut rows = k.rows(1, b, SILL, HEAD);
        rows.insert(0, [1.3, 3.3]);
        let cols: Vec<V2> = p.bays.iter().flat_map(|b| pair(s, b)).collect();
        k.grid(s, &Grid { mat: "Base", u: span, z: [0.0, top], w, cols: &cols, rows: &rows, win: &Win { panes: Panes::Leaves(2), ..low }, ..GRID });
        return;
    }
    cheeks(k, p, "Base", [0.0, top], w);
    let entry = Entry { wide: 2.8, frame: "Metal", stone: "Stone", cover: Cover::Metal("Metal"), lamps: true, ..ENTRY };
    let shop = Shop { frame: "Metal", awning: if g == 2 && !p.corner { "Awning" } else { "" }, deep: if g == 3 { 0.6 } else { 0.4 }, ..SHOP };
    let half = |b: &Bay, side: f64, most: f64| ((b.wide - (b.wide * side).clamp(0.5, 1.2)) / 2.0).min(most);
    let mut fill: Vec<Hole> = p.bays.iter().enumerate().map(|(i, b)| match g {
        3 => arch(b.c, half(b, 0.28, 1.75), 0.0, line - 0.72),
        _ if p.door == Some(i) => { let r = half(b, 0.26, 1.4); hole([b.c - r, b.c + r], 0.0, 3.7) }
        1 => arch(b.c, half(b, 0.30, 1.2), 1.0, GH - 0.60),
        _ => { let r = half(b, 0.26, 9.0); hole([b.c - r, b.c + r], 0.0, GH - 0.45) }
    }).collect();
    // (from afar an arch is a square hole of the same size)
    if k.m.l == 2 { for h in &mut fill { h.z[1] -= 0.2 * h.arch; h.arch = 0.0 } }
    k.panel(s, "Base", span, [0.0, line], w, &fill);
    for (i, h) in fill.iter().enumerate() {
        let door = p.door == Some(i);
        // the floor behind a tall arch
        let y = if g == 3 { GH - 0.62 } else { h.z[1] };
        let under = hole(h.u, 0.0, y);
        if door {
            k.entrance(s, &under, w, "Base", &if g == 3 { Entry { stone: "", cover: Cover::None, ..entry } } else { entry });
            if let Some(d) = k.info.doors.pop() { k.info.doors.insert(0, d) } // (the game takes the first for the main one)
        } else if g > 1 { k.shop(s, &under, w, "Base", &shop, Some(if p.corner { 0.5 } else if i % 2 == 0 { 0.8 } else { 0.2 })) }
        if g == 3 {
            if k.m.mid() { for (a, b, u) in [(w, w - 0.62, h.u[0]), (w - 0.62, w, h.u[1])] { k.m.quad("Base", s.at(u, a, y), s.at(u, b, y), s.at(u, b, y + 0.80), s.at(u, a, y + 0.80)) } }
            if k.m.mid() { k.bx(s, "Metal", h.u, [w - 0.6, w - 0.28], [y, y + 0.80], "klrt") } else { k.quad(s, "Metal", h.u, [y, y + 0.80], w - 0.28) }
            k.win(s, &Hole { z: [y + 0.80, h.z[1]], ..*h }, w, "Base", &Win { deep: 0.55, sill: "", ..TALL });
        } else if g == 1 && !door {
            k.win(s, h, w, "Base", &Win { panes: Panes::Tee(2), deep: 0.40, ..TALL });
            let u = [h.mid() - p.bays[i].wide / 2.0 + 0.42, h.mid() + p.bays[i].wide / 2.0 - 0.42];
            if k.m.near() { k.bx(s, "Foot", u, [w, w + 0.07], [0.0, 0.62], "kblr") } else if k.m.mid() { k.quad(s, "Foot", u, [0.0, 0.62], w + 0.03) }
        }
    }
    // two floors in one opening, and what is left over them in pairs
    if g < 3 {
        let end = k.z(f);
        let over: Vec<Hole> = p.bays.iter().map(|b| { let r = half(b, 0.31, if f == 3 { 1.5 } else { 1.2 }); if g == 2 { arch(b.c, r, GH + 0.62, end - 0.66) } else { hole([b.c - r, b.c + r], GH + 0.62, end - 0.74) } }).collect();
        row(k, s, "Base", span, [line, end], w, &over, &Win { deep: 0.40, over: if g == 2 { TALL.over } else { Over::Key("Stone", 0.30) }, ..TALL });
    }
    if f < b { pairs(k, p, &p.bays, false, &Grid { mat: "Base", u: span, z: [k.z(f), top], w, rows: &k.rows(f, b, SILL, HEAD), win: &low, ..GRID }) }
    // flat piers between the bays, on feet of granite
    if p.corner { return }
    for u in lined(p, w) {
        k.pier(s, "Base", u, [w, w + PIER], [0.0, top], false);
        if k.m.near() { k.bx(s, "Foot", [u[0] - 0.04, u[1] + 0.04], [w, w + PIER + 0.05], [0.0, 0.62], "kb") }
    }
}

/// The brick of some floors of a part: pairs of windows between flat piers, and with `lines`, its stone courses, the bay windows of
/// the marked bays.
fn brick(k: &mut Kit, p: &Part, z0: f64, f0: i32, f1: i32, lines: Option<&[f64]>) {
    let (s, end, bows) = (&p.s, k.z(f1), lines.is_some());
    cheeks(k, p, "Wall", [z0, end], 0.0);
    // between two bay windows: windows like the others, and halfway between two stone courses a French one with a balcony
    let inner = p.bays.len() == 3 && p.mark && bows;
    let mut ends: Vec<i32> = lines.unwrap_or(&[]).iter().map(|y| 1 + ((y - GH) / FL).round() as i32).collect();
    ends.insert(0, f0);
    ends.push(f1);
    let out: Vec<i32> = if inner { ends.windows(2).filter(|e| e[1] - e[0] > 1).map(|e| (e[0] + e[1]) / 2).collect() } else { vec![] };
    let mut rows = k.rows(f0, f1, SILL, HEAD);
    for f in &out { rows[(f - f0) as usize][0] = k.z(*f) + 0.16 }
    let bays: Vec<Bay> = p.bays.iter().filter(|b| !(b.bow && bows)).copied().collect();
    let win = if s.street() { SASH } else { Win { panes: Panes::Leaves(2), over: Over::None, ..SASH } };
    pairs(k, p, &bays, s.street(), &Grid { u: s.span(0.0), z: [z0, end], rows: &rows, win: &win, ..GRID });
    if k.m.near() && !p.mark && s.street() { for u in lined(p, 0.0) { k.bx(s, "Wall", u, [0.0, PIER], [z0, end], "kbt") } }
    let Some(lines) = lines else { return };
    if k.m.mid() { let b = p.bays[p.bays.len() / 2]; for f in out { let z = k.z(f) + 0.12; k.balcony(s, [b.c - b.wide * 0.42, b.c + b.wide * 0.42], 0.0, z, 0.72, "Stone", "rail", "Iron") } }
    let rows = k.rows(f0, f1, SILL, HEAD);
    for b in p.bays.iter().filter(|b| b.bow) { oriel(k, s, b.c, (b.wide * 0.37).min(1.85), [z0 + 0.12, end - 0.50], &rows, lines) }
}
/// A brick bay window from `z[0]` to `z[1]`, on a stone foot and under a small roof of its own.
fn oriel(k: &mut Kit, s: &Side, c: f64, half: f64, z: V2, rows: &[V2], lines: &[f64]) {
    let (out, slant, u) = (0.80, 0.48, [c - half, c + half]);
    let win = Win { deep: 0.12, bar: 0.06, sill: "Stone", ..WIN };
    let walls = jut(s, u, out, slant);
    for (i, b) in walls.iter().enumerate() {
        // (from afar its narrow sides are brick alone)
        if i != 1 && k.m.l == 2 { k.quad(b, "Wall", b.span(0.0), z, 0.0); continue }
        let e = (b.l * 0.17).clamp(0.12, 0.30);
        let cols = split(&[[e, b.l - e]], if i == 1 && b.l > 1.9 { 2 } else { 1 }, 0.34);
        k.grid(b, &Grid { u: b.span(0.0), z, cols: &cols, rows, win: &win, ..GRID });
    }
    belts(k, if k.m.l == 2 { &walls[1..2] } else { &walls }, lines);
    let line = |o: f64, sl: f64, h: f64| [s.at(u[0], 0.0, h), s.at(u[0] + sl, o, h), s.at(u[1] - sl, o, h), s.at(u[1], 0.0, h)];
    // its foot narrows down to the wall, its roof slopes up to it
    let (rim, foot, lid) = (line(out, slant, z[0]), line(0.12, slant + 0.3, z[0] - 0.75), line(out + 0.10, slant - 0.05, z[1]));
    if k.m.mid() { for i in 0..3 { k.m.quad("Stone", foot[i], foot[i + 1], rim[i + 1], rim[i]) } }
    let ridge = [s.at(u[0] + 0.5, 0.0, z[1] + 0.45), s.at(u[1] - 0.5, 0.0, z[1] + 0.45)];
    k.m.poly("Copper", &[lid[0], lid[1], ridge[0]]);
    k.m.quad("Copper", lid[1], lid[2], ridge[1], ridge[0]);
    k.m.poly("Copper", &[lid[2], lid[3], ridge[1]]);
}

// ------------------------------------------------------------------------------------------------------------ crowns
/// The cornice of a part, from `z` up, and the faces where it ends against a marked bay.
fn cornice(k: &mut Kit, p: &Part, z: f64) {
    let prof: [V2; 5] = [[0.28, 0.18], [0.16, 0.26], [0.30, 0.42], [0.22, 0.68], [0.14, 0.80]];
    k.steps(&turns(k, p), "Stone", z, 0.0, &prof);
    if p.mark { return }
    let mut q: Vec<V2> = vec![[0.0, z]];
    let mut y = z;
    for s in prof { q.push([s[1], y]); y += s[0]; q.push([s[1], y]) }
    q.push([0.0, y]);
    if p.s.e[0] == 0.0 { let v: Vec<V3> = q.iter().map(|c| p.s.at(0.0, c[0], c[1])).collect(); k.m.poly("Stone", &v) }
    if p.s.e[1] == 0.0 { let v: Vec<V3> = q.iter().rev().map(|c| p.s.at(p.s.l, c[0], c[1])).collect(); k.m.poly("Stone", &v) }
}
/// The crown floors of a part as a row of tall arches, one to a bay.
fn arcade(k: &mut Kit, p: &Part, z0: f64, f0: i32, f1: i32) {
    let (s, end) = (&p.s, k.z(f1));
    cheeks(k, p, "Wall", [z0, end], 0.0);
    let holes: Vec<Hole> = p.bays.iter().map(|b| arch(b.c, ((b.wide - 1.6) / 2.0).clamp(0.5, 1.3), k.z(f0) + SILL, end - 0.92)).collect();
    row(k, s, "Wall", s.span(0.0), [z0, end], 0.0, &holes, &TALL);
    imposts(k, s, &holes, [0.0, s.l], end - 0.92 - holes[0].arch);
}
/// Blocks of stone on the piers, where the arches start.
fn imposts(k: &mut Kit, s: &Side, holes: &[Hole], ends: V2, z: f64) {
    if !k.m.mid() { return }
    let mut u = ends[0];
    for h in holes { k.bx(s, "Stone", [u, h.u[0]], [0.0, 0.09], [z - 0.26, z], "k"); u = h.u[1] }
    k.bx(s, "Stone", [u, ends[1]], [0.0, 0.09], [z - 0.26, z], "k");
}
/// A marked bay in its crown floors f0 to f1, and its gable: a wall with arches that rise with it, stone along its slopes, and
/// behind it a copper roof `deep` metres back.
fn gable(k: &mut Kit, p: &Part, z0: f64, f0: i32, f1: i32, deep: f64) {
    let (s, l, mid, three) = (p.s, p.s.l, p.s.l / 2.0, p.bays.len() == 3);
    let (roof, rise, flat): (f64, f64, f64) = (k.z(f1), if three { 0.62 } else { 0.80 }, if three { 0.9 } else { 0.45 });
    let eave = roof + 1.0;
    let line = |u: f64| eave + (mid - (u - mid).abs()).min(mid - flat) * rise;
    let crest = line(mid);
    let lean = (1.0 + rise * rise).sqrt();
    let holes: Vec<Hole> = p.bays.iter().map(|b| {
        let r = if three && b.bow { ((b.wide - 2.3) / 2.0).clamp(0.5, 1.25) } else { ((b.wide - if three { 0.9 } else { 1.7 }) / 2.0).clamp(0.5, 1.8) };
        // (as high as its ring of stones stays clear of the slope)
        let spring = eave + (mid - (b.c - mid).abs()) * rise - (r + 0.62) * lean;
        Hole { u: [b.c - r, b.c + r], z: [k.z(f0) + SILL, if three && b.bow { (spring + r).min(roof + 0.55) } else { spring + r }], arch: r }
    }).collect();
    // the wall in upright slices: under the slope, round the arches
    let steps = k.m.pick(12, 6, 2);
    let mut cuts = vec![0.0, mid - flat, mid + flat, l];
    for h in &holes { let r = h.w() / 2.0; cuts.extend((0..=steps).map(|i| h.mid() + r * (std::f64::consts::PI * (i as f64 / steps as f64 - 0.5)).sin())) }
    cuts.sort_by(f64::total_cmp);
    cuts.dedup_by(|a, b| (*a - *b).abs() < 1e-6);
    let q = |u: f64, z: f64| s.at(u, 0.0, z);
    for c in cuts.windows(2) {
        let h = holes.iter().find(|h| h.u[0] < (c[0] + c[1]) / 2.0 && (c[0] + c[1]) / 2.0 < h.u[1]);
        let low = |u: f64| h.map_or(z0, |h| { let r = h.w() / 2.0; h.z[1] - r + (r * r - (u - h.mid()).powi(2)).max(0.0).sqrt() });
        k.m.quad("Wall", q(c[0], low(c[0])), q(c[1], low(c[1])), q(c[1], line(c[1])), q(c[0], line(c[0])));
    }
    for h in &holes { k.quad(&s, "Wall", h.u, [z0, h.z[0]], 0.0); tall(k, &s, h, 0.0, "Wall", &TALL) }
    if three { let y = holes[0].z[1] - holes[0].arch; imposts(k, &s, &holes, [0.0, l], y) }
    // its sides, its back and its roof
    cheeks(k, p, "Wall", [z0, eave], 0.0);
    let b = -deep - OUT;
    let v = |u: f64, w: f64, z: f64| s.at(u, w, z);
    k.m.quad("Wall", v(0.0, b, roof), v(0.0, -OUT, roof), v(0.0, -OUT, eave), v(0.0, b, eave));
    k.m.quad("Wall", v(l, -OUT, roof), v(l, b, roof), v(l, b, eave), v(l, -OUT, eave));
    k.m.poly("Wall", &[v(l, b, roof), v(0.0, b, roof), v(0.0, b, eave), v(mid - flat, b, crest), v(mid + flat, b, crest), v(l, b, eave)]);
    k.m.quad("Copper", v(0.0, 0.0, eave), v(mid - flat, 0.0, crest), v(mid - flat, b, crest), v(0.0, b, eave));
    k.m.quad("Copper", v(mid + flat, 0.0, crest), v(l, 0.0, eave), v(l, b, eave), v(mid + flat, b, crest));
    k.m.quad("Copper", v(mid - flat, 0.0, crest), v(mid + flat, 0.0, crest), v(mid + flat, b, crest), v(mid - flat, b, crest));
    if k.m.near() { for i in 1..5 { let w = b * i as f64 / 5.0 - 0.1; for (a, c) in [([0.0, eave], [mid - flat, crest]), ([mid + flat, crest], [l, eave])] { k.beam(v(a[0], w, a[1]), v(c[0], w, c[1]), 0.09, "Copper") } } }
    // stone along the slopes, on the shoulders and on the top
    for (a, c) in [([-0.10, eave - 0.10 * rise], [mid - flat, crest]), ([mid + flat, crest], [l + 0.10, eave - 0.10 * rise])] { edge(k, &s, "Stone", a, c, [-0.55, 0.16], 0.30) }
    if k.m.mid() { for u in [[-0.14, 0.56], [l - 0.56, l + 0.14]] { k.bx(&s, "Stone", u, [-0.62, 0.20], [eave - 0.50, eave + 0.46], "") } }
    k.bx(&s, "Stone", [mid - flat - 0.12, mid + flat + 0.12], [-0.62, 0.20], [crest - 0.20, crest + 0.55], if k.m.mid() { "" } else { "kb" });
}
/// A flat stone along a slope from a to b (along the wall, up), from w[0] to w[1] out, `t` thick.
fn edge(k: &mut Kit, s: &Side, mat: &str, a: V2, b: V2, w: V2, t: f64) {
    let c = (w[0] + w[1]) / 2.0;
    let (p, q) = (s.at(a[0], c, a[1]), s.at(b[0], c, b[1]));
    let d = sub(q, p);
    let (ax, ay) = (norm(d), [-s.o[0], -s.o[1], 0.0]);
    k.m.obox(mat, lerp(p, q, 0.5), ax, ay, cross(ax, ay), dot(d, d).sqrt(), w[1] - w[0], t, if k.m.mid() { "" } else { "kblr" })
}
/// The set-back top: floors `f0` to `f1` with arched windows, and over them a low copper roof with a flat deck in its middle.
fn top(k: &mut Kit, r: [f64; 4], set: f64, f0: i32, f1: i32) {
    let grow = |r: [f64; 4], d: f64| [r[0] - d, r[1] - d, r[2] + d, r[3] + d];
    let r = grow(r, -set);
    let ring = block(r, 0.0);
    let ss = sides(&ring);
    let (z0, z1) = (k.z(f0), k.z(f1));
    // the last two floors in tall arches, pairs of windows under them
    let split = (f1 - 2).max(f0);
    let y = k.z(split);
    let bays = |l: f64| spread(l, 0.6, 3.5, if f1 - split == 2 { 2.2 } else { 1.7 });
    for s in &ss {
        let cols = bays(s.l);
        if split > f0 { k.grid(s, &Grid { u: s.span(0.0), z: [z0, y], cols: &cols, rows: &k.rows(f0, split, SILL, HEAD), win: &Win { panes: Panes::Leaves(2), ..SASH }, ..GRID }) }
        let holes: Vec<Hole> = cols.iter().map(|c| arch((c[0] + c[1]) / 2.0, (c[1] - c[0]) / 2.0, y + 0.60, z1 - 0.72)).collect();
        row(k, s, "Wall", s.span(0.0), [y, z1], 0.0, &holes, &Win { panes: Panes::Leaves(2), ..TALL });
        imposts(k, s, &holes, [0.0, s.l], z1 - 0.72 - holes[0].arch);
    }
    if split > f0 { k.course(&ss, "Stone", y - 0.16, 0.30, 0.14); }
    k.area(&ring, f1 - f0);
    let e = k.steps(&ss, "Stone", z1 - 0.30, 0.0, &[[0.20, 0.10], [0.22, 0.34], [0.16, 0.62]]);
    // the roof: from its eaves up to the deck, or to a ridge where there is no room for one
    let half = (r[2] - r[0]).min(r[3] - r[1]) / 2.0;
    let deck = half > 4.4;
    let run = if deck { (half * 0.42).min(if f1 > 8 { 4.0 } else { 3.0 }) } else { half - 0.02 };
    let slope = 0.72;
    let (o, i, high) = (block(grow(r, 0.55), 0.0), block(grow(r, -run), 0.0), (run + 0.55) * slope);
    k.m.loft("Copper", &o, &i, e, e + high);
    for s in sides(&o) {
        if k.m.near() { seams(k, &s, run + 0.55, high, e) }
        // a dormer over every third arch or so, both halves alike
        let cols = bays(s.l - 1.1);
        let (n, m) = (cols.len(), (cols.len() as f64 / 3.0).round().max(1.0) as usize);
        let h = ((high - 0.75 * slope - 0.10) / 1.5).min(1.35);
        for j in 0..m {
            let i = |j: usize| ((j as f64 + 0.5) * n as f64 / m as f64 - 0.5).round();
            let at = if 2 * j + 1 == m { (n - 1) as f64 / 2.0 } else if 2 * j < m { i(j) } else { (n - 1) as f64 - i(m - 1 - j) };
            if h > 0.75 { dormer(k, &s, 1.15 + (at + 0.5) * (s.l - 2.3) / n as f64, e, slope, h) }
        }
    }
    if deck { k.roof(&i, e + high - 0.35, 0.35, "Copper", "Copper", "Roof", false) }
}
/// The standing seams of a slope that starts at a wall's line, `run` metres in and `high` up.
fn seams(k: &mut Kit, s: &Side, run: f64, high: f64, z: f64) {
    let n = (s.l / 1.1).round() as usize;
    let up = norm([-s.o[0] * run, -s.o[1] * run, high]);
    let ax = [s.d[0], s.d[1], 0.0];
    for i in 1..n {
        let u = s.l * i as f64 / n as f64;
        // (near a corner the slope is cut short by the next one)
        let len = (run * run + high * high).sqrt() * (u.min(s.l - u) / run).min(1.0);
        k.m.obox("Copper", s.at(u, 0.0, z), ax, cross(up, ax), up, 0.07, 0.12, len, "tbk")
    }
}
/// A dormer window on a slope that starts at a wall's line.
fn dormer(k: &mut Kit, s: &Side, c: f64, z: f64, slope: f64, h: f64) {
    let (r, from) = (h * 0.82, 0.75);
    let (z0, z1) = (z + from * slope, z + from * slope + h);
    let back = |y: f64| -(y - z) / slope;
    let v = |u: f64, w: f64, z: f64| s.at(u, w, z);
    let (a, b, tip) = (c - r, c + r, z1 + h * 0.5);
    k.m.poly("Metal", &[v(a, -from, z0), v(b, -from, z0), v(b, -from, z1), v(c, -from, tip), v(a, -from, z1)]);
    k.m.poly("Metal", &[v(a, back(z1), z1), v(a, -from, z0), v(a, -from, z1)]);
    k.m.poly("Metal", &[v(b, -from, z0), v(b, back(z1), z1), v(b, -from, z1)]);
    let (o, w, low) = (0.14, 0.16 - from, z1 - 0.14 * 0.5 / 0.82);
    k.m.quad("Copper", v(a - o, w, low), v(c, w, tip), v(c, back(tip), tip), v(a - o, back(low), low));
    k.m.quad("Copper", v(c, w, tip), v(b + o, w, low), v(b + o, back(low), low), v(c, back(tip), tip));
    if !k.m.mid() { return }
    k.pane(s, "Glass", [a + 0.28, b - 0.28], [z0 + 0.22, z1 + 0.08], 0.03 - from, 0.0);
    if k.m.near() { for u in [[a + 0.20, a + 0.28], [c - 0.03, c + 0.03], [b - 0.28, b - 0.20]] { k.quad(s, "Frame", u, [z0 + 0.16, z1 + 0.14], 0.06 - from) } for y in [z0 + 0.16, z1 + 0.08] { k.quad(s, "Frame", [a + 0.20, b - 0.20], [y, y + 0.06], 0.065 - from) } }
}
fn eight(c: V2, ap: f64) -> Vec<V2> { ngon(c[0], c[1], ap / (std::f64::consts::PI / 8.0).cos(), 8, 0.5) }
/// The street corner: brick with windows on three sides of eight, from the stone base to a floor over the roof, under a copper
/// cap. `f`: the floors where the brick, the crown and the roof begin.
fn corner(k: &mut Kit, c: V2, ap: f64, f: [i32; 3], lines: &[f64]) {
    let ss = sides(&eight(c, ap));
    let (z0, roof) = (k.z(f[0]) + 0.20, k.z(f[2]));
    let end = roof + FL + 0.4;
    let win = Win { deep: 0.14, bar: 0.06, sill: "Stone", ..WIN };
    let rows = k.rows(f[0], f[2], SILL, HEAD);
    for (i, s) in ss.iter().enumerate() {
        let cols = split(&[[0.24, s.l - 0.24]], if s.l > 2.2 { 2 } else { 1 }, 0.34);
        // (the first of the eight looks north east; the two beside the street ones run into the walls, the rest is behind them)
        if i >= 5 { k.grid(s, &Grid { u: s.span(0.0), z: [z0, roof], cols: &cols, rows: &rows, win: &win, ..GRID }) }
        else if i == 4 || i == 0 { k.quad(s, "Wall", s.span(0.0), [z0, roof], 0.0) }
        k.grid(s, &Grid { u: s.span(0.0), z: [roof, end], cols: &cols, rows: &[[roof + 0.95, end - 0.55]], win: &win, ..GRID });
    }
    // the stone courses of the walls go round it, and the line under their crown
    let front = [ss[5], ss[6], ss[7]];
    belts(k, &front, lines);
    k.steps(&front, "Stone", k.z(f[1]) - 0.25, 0.0, &[[0.18, 0.18], [0.22, 0.30], [0.12, 0.38]]);
    k.steps(&ss, "Stone", roof - 0.25, 0.0, &[[0.22, 0.10], [0.20, 0.30]]);
    let e = k.steps(&ss, "Copper", end - 0.20, 0.0, &[[0.20, 0.14], [0.18, 0.40]]);
    let (rim, tip) = (eight(c, ap + 0.40), [c[0], c[1], e + ap * 1.15]);
    for i in 0..8 { let (a, b) = (rim[i], rim[(i + 1) % 8]); k.m.poly("Copper", &[at(a, e), at(b, e), tip]) }
    k.m.bx("Copper", c[0] - 0.12, c[1] - 0.12, tip[2] - 0.4, c[0] + 0.12, c[1] + 0.12, tip[2] + 1.4, "b");
}

//! COLOURED TERRACOTTA LOFTS, after Two Park Avenue, New York, 1927 (Ely Jacques Kahn): a broad block of warm brick with close
//! upright piers and bronze shopfronts. Under the parapet of every step runs a band of glazed terracotta with one large stepped
//! figure to a bay, every bay alike, and under the roof a few more; the floors between are plain brick. Each brick has glazes of
//! its own. Shapes: one or two steps; a sheer block; cut corners under one step.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.6;
const FL: f64 = 3.75;
/// from pier to pier, a pier, how far it stands out; the slim piers between two windows
const PITCH: f64 = 5.7;
const PIER: f64 = 1.02;
const OUT: f64 = 0.36;
const SLIM: f64 = 0.46;
const MID: f64 = 0.20;
const SILL: f64 = 0.86;
const HEAD: f64 = 2.98;
const DEEP: f64 = 0.30;

/// A rectangle with all four corners cut, `c` along each side.
fn oct(r: [f64; 4], c: f64) -> Vec<V2> { let [x0, y0, x1, y1] = r; vec![[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]] }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.30 - OUT, lot.d / 2.0 - 0.30 - OUT, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let base = if n >= 16 { 3 } else if n >= 5 { 2 } else { 1 };
    k.foot(base);
    let cut = if lot.shape == 3 && slim > 11.0 { cl(slim * 0.125, 1.9, 5.2) } else { 0.0 };
    // the steps, each a few floors high, the last the lowest
    let set = cl(slim * 0.075, 1.4, 3.0);
    let room = ((slim - 8.0) / (2.0 * set)).floor().max(0.0) as usize;
    let steps: &[i32] = if lot.step() || lot.shape == 2 || n < 10 { &[] } else if lot.shape == 1 { if n >= 34 { &[6, 4] } else if n >= 20 { &[4, 3] } else { &[3] } } else if n >= 28 { &[5] } else if n >= 14 { &[4] } else { &[3] };
    let steps = &steps[..steps.len().min(room)];
    let main = n - steps.iter().sum::<i32>();
    let mut f0 = 0;
    for i in 0..=steps.len() {
        let f1 = if i == 0 { main } else { f0 + steps[i - 1] };
        let last = i == steps.len();
        let q = grow([-hw, -hd, hw, hd], -set * i as f64);
        let ring = if cut > 0.0 { oct(q, cut) } else { block(q, 0.0) };
        let ss = sides(&ring);
        let (mut z, mut f) = (k.z(f0), f0);
        if i == 0 { foot(&mut k, &ss, lot.ground, base); z = k.ledge(&ss, "Stone", k.z(base) - 0.40, 0.0, &[[0.20, OUT + 0.06], [0.20, OUT + 0.18], [0.10, OUT + 0.10]]); f = base }
        // so many floors under the roof have a coloured band at their foot: one under a step, more where the building ends
        let rich = if last && steps.is_empty() { match f1 - f { 18.. => 3, 10..=17 => 2, 2..=9 => 1, _ => 0 } } else if last && f1 - f >= 4 { 2 } else { (f1 - f - 1).clamp(0, 1) };
        for s in &ss { shaft(&mut k, s, z, f..f1 - rich, "Wall", if rich > 0 { "" } else { "end" }) }
        belt(&mut k, &ring, &ss, f1 - rich..f1, last, if last && !lot.under { cl(slim * 0.075, 1.5, 3.0) } else { 1.15 });
        k.area(&ring, f1 - f0);
        f0 = f1;
    }
    k.info
}
/// The bays of a wall: how many, how wide, and the solid brick at its ends.
fn bays(s: &Side) -> (usize, f64, f64) {
    let e = (PIER * 0.62).min(s.l * 0.14);
    let n = ((s.l - 2.0 * e) / PITCH).round().max(1.0) as usize;
    (n, (s.l - 2.0 * e) / n as f64, e)
}
fn half(s: &Side) -> f64 { (PIER / 2.0).min(s.l * 0.11) }
fn piers(s: &Side) -> Vec<V2> {
    let ((n, b, e), h) = (bays(s), half(s));
    (0..=n).map(|i| { let u = e + b * i as f64; if i == 0 { [s.u0(OUT), e + h] } else if i == n { [s.l - e - h, s.u1(OUT)] } else { [u - h, u + h] } }).collect()
}
fn openings(s: &Side) -> Vec<V2> { let ((n, b, e), h) = (bays(s), half(s)); (0..n).map(|i| { let u = e + b * i as f64; [u + h, u + b - h] }).collect() }
/// so many windows in a bay this wide
fn lights(w: f64) -> usize { ((w + SLIM) / 2.05).round().clamp(1.0, 5.0) as usize }
/// the middles of the slim piers of a wall
fn slims(s: &Side) -> Vec<f64> { openings(s).iter().flat_map(|c| { let n = lights(c[1] - c[0]); (1..n).map(move |i| c[0] + (c[1] - c[0]) * i as f64 / n as f64) }).collect() }

/// Some floors: one sheet of glass behind, the brick between the floors, and the piers the whole height. `end`: no belt over it.
fn shaft(k: &mut Kit, s: &Side, z0: f64, f: Range<i32>, mat: &str, end: &str) {
    if f.is_empty() { return }
    let z1 = k.z(f.end) - if end.is_empty() { FL - HEAD } else { 0.0 };
    let (far, near) = (k.m.l == 2, k.m.near());
    let back = if far { -0.09 } else { -DEEP };
    let o = openings(s);
    glass(k, s, [z0, z1 - 0.05], back);
    let all = s.span(0.0);
    let inlay = "Inlay";
    let mut y = z0;
    for i in f.clone() {
        let (a, c) = (k.z(i) + SILL, k.z(i) + HEAD);
        k.quad(s, inlay, all, [y, a], 0.0);
        if !far { k.strip(s, inlay, None, back, 0.0, a, true) }
        if near {
            k.strip(s, inlay, None, back, 0.0, c, false);
            for w in &o { k.quad(s, "Stone", *w, [a - 0.15, a], 0.05); k.strip(s, "Stone", Some(*w), 0.0, 0.05, a, true) }
            // a raised panel of brick under every bay's windows
            if k.lean < 2 && a - y > 1.2 && s.street() { let cs: Vec<V2> = o.iter().flat_map(|w| split(&[*w], lights(w[1] - w[0]), SLIM)).collect(); for c in cs { k.quad(s, mat, [c[0] + 0.22, c[1] - 0.22], [a - 1.12, a - 0.38], 0.03) } }
            sash(k, s, [a, c], back);
        }
        y = c;
    }
    if y < z1 - 0.01 { k.quad(s, inlay, all, [y, z1], 0.0) }
    posts(k, s, mat, [z0, z1], back);
}
/// The frames of a row of windows, along the whole wall behind the piers.
fn sash(k: &mut Kit, s: &Side, z: V2, back: f64) {
    let w = back + 0.08;
    for (p, h) in [(z[0], 0.09), ((z[0] + z[1]) / 2.0 - 0.03, 0.07), (z[1] - 0.08, 0.08)] { k.quad(s, "Frame", s.span(w), [p, p + h], w) }
}
/// The piers of a wall: broad ones between the bays, slim ones between two windows, with the uprights of the frames beside them.
fn posts(k: &mut Kit, s: &Side, mat: &str, z: V2, back: f64) {
    for u in piers(s) {
        k.pier(s, mat, u, [back, OUT], z, false);
        // (a slim rib up the middle of each, in the same brick)
        if k.m.near() && k.lean < 2 && s.street() && u[1] - u[0] > 0.8 { let c = (u[0].max(0.0) + u[1].min(s.l)) / 2.0; k.bx(s, mat, [c - 0.17, c + 0.17], [OUT, OUT + 0.09], z, "kbt") }
    }
    let h = SLIM / 2.0;
    for c in slims(s) { k.pier(s, mat, [c - h, c + h], [back, MID], z, false) }
    if k.m.near() { let w = back + 0.09; for c in slims(s) { k.quad(s, "Frame", [c - h - 0.07, c + h + 0.07], z, w) } for u in piers(s) { k.quad(s, "Frame", [(u[0] - 0.07).max(0.0), (u[1] + 0.07).min(s.l)], z, w) } }
    if k.m.l == 2 { let p = piers(s); if p.len() > 1 { k.cheeks(s, mat, [p[0][1], p[p.len() - 1][0]], [back, OUT], z) } }
}
/// The glass of a wall: one sheet, a room to each floor and each window.
fn glass(k: &mut Kit, s: &Side, z: V2, w: f64) {
    let o = openings(s);
    let each = (o[0][1] - o[0][0]) / lights(o[0][1] - o[0][0]) as f64;
    let (a, b) = (s.u0(w), s.u1(w));
    let first = o[0][0] + each / 2.0;
    if first - a > 0.02 { k.quad(s, "Frame", [a, first], z, w + 0.004) }
    k.glazing(s, "Glass", [first.min(b - 0.1), b], z, w, each);
    if first - a > 0.02 { let c = split(&[o[0]], lights(o[0][1] - o[0][0]), 0.0)[0]; k.glazing(s, "Glass", [c[0], first], z, w + 0.008, each) }
}
/// A figure in `n` steps, broad at the foot (`up`) or at the head, its narrow end still a good part of the broad one.
#[allow(clippy::too_many_arguments)]
fn ziggurat(k: &mut Kit, s: &Side, mat: &str, c: f64, wide: f64, n: usize, z: V2, w: f64, up: bool) {
    let one = (z[1] - z[0]) / n as f64;
    for i in 0..n { let h = wide / 2.0 * (1.0 - 0.58 * i as f64 / (n as f64 - 1.0).max(1.0)); let j = if up { i } else { n - 1 - i }; let y = z[0] + one * j as f64; k.quad(s, mat, [c - h, c + h], [y, y + one], w) }
}
/// A level band of glazed terracotta along the whole wall, `w` out, one large stepped figure to a bay. `turn`: its two glazes
/// change places and the figures stand on their heads.
fn band(k: &mut Kit, s: &Side, turn: bool, z: V2, w: f64) {
    let all = s.span(w);
    let h = z[1] - z[0];
    let far = k.m.l == 2;
    let (field, fig) = if turn { ("Figure", "Field") } else { ("Field", "Figure") };
    // (from afar only a high one still shows its figures)
    let plain = far && h < 2.2;
    k.quad(s, if plain { if turn { "FigureF" } else { "FieldF" } } else { field }, all, z, w);
    if plain { return }
    if !far { k.strip(s, field, None, 0.0, w, z[1], true) }
    if k.m.near() { k.strip(s, field, None, w - 0.30, w, z[0], false) }
    // a narrow course along its foot and its head
    let line = (h * 0.09).clamp(0.12, 0.20);
    if !far { for y in [z[0], z[1] - line] { k.quad(s, "Line", s.span(w + 0.015), [y, y + line], w + 0.015) } }
    let inner = [z[0] + line, z[1] - line];
    let high = inner[1] - inner[0];
    if high < 0.4 { return }
    let (n, b, e) = bays(s);
    for i in 0..n {
        let c = e + b * (i as f64 + 0.5);
        if far { ziggurat(k, s, fig, c, b * 0.86, 2, inner, w + 0.03, !turn); continue }
        ziggurat(k, s, fig, c, b * 0.86, 3, inner, w + 0.02, !turn);
        // a smaller one of the third glaze within it, two steps to its three
        let t = high * 0.60;
        ziggurat(k, s, "Spot", c, b * 0.40, 2, if turn { [inner[1] - t, inner[1]] } else { [inner[0], inner[0] + t] }, w + 0.04, !turn);
    }
}
/// The coloured floors under a roof, and the parapet over them.
fn belt(k: &mut Kit, ring: &[V2], ss: &[Side], f: Range<i32>, last: bool, high: f64) {
    let (far, near) = (k.m.l == 2, k.m.near());
    let back = if far { -0.09 } else { -DEEP };
    let roof = k.z(f.end);
    let w = OUT + 0.07;
    let low = k.z(f.start) - (FL - HEAD);
    let top = roof + high;
    for s in ss {
        if !f.is_empty() {
            glass(k, s, [low, roof - 0.3], back);
            posts(k, s, "Wall", [low, roof - 0.3], back);
            for (j, i) in f.clone().enumerate() {
                let (y, a, c) = (k.z(i) - (FL - HEAD), k.z(i) + SILL, k.z(i) + HEAD);
                band(k, s, (f.end - i) % 2 == 1, [y, a], w - 0.02 * j as f64);
                if !far { k.strip(s, "Wall", None, back, w - 0.32, a, true) }
                if near { sash(k, s, [a, c], back) }
            }
        }
        // the highest one, from the heads of the last windows to the coping
        let y = if f.is_empty() { roof - 0.35 } else { roof - (FL - HEAD) };
        band(k, s, false, [y, top - 0.10], w);
        k.quad(s, "Wall", s.span(0.0), [y - 0.02, roof], 0.0);
    }
    k.roof(ring, roof, top - roof, "Wall", "Cap", "Roof", !last);
    k.steps(ss, "Cap", top - 0.10, 0.0, &[[0.26, w + 0.07]]);
    if !last || far { return }
    // on the last roof a stepped head of stone stands over every pier
    let up = cl(high * 0.40, 0.7, 1.1);
    for s in ss {
        let (n, b, e) = bays(s);
        let own = |u: f64, h: f64| [if u - h < 0.2 { if s.o[1].abs() > 0.5 || s.e[0] < 0.5 { s.u0(0.12) } else { 0.36 } } else { u - h }, if u + h > s.l - 0.2 { if s.o[1].abs() > 0.5 || s.e[1] < 0.5 { s.u1(0.12) } else { s.l - 0.36 } } else { u + h }];
        for i in 0..=n {
            let c = if i == 0 { e * 0.5 } else if i == n { s.l - e * 0.5 } else { e + b * i as f64 };
            for (j, (h, y)) in [(1.0, top + up * 0.5), (0.52, top + up)].iter().enumerate() {
                let u = own(c, h * (b * 0.27).min(1.5));
                k.bx(s, "Cap", u, [-0.36 - 0.02 * j as f64, 0.30 + 0.02 * j as f64], [top + 0.10, *y], "b");
            }
        }
    }
}
/// The street floors: stone piers with bronze between them. 1: a lobby; 2: shops; 3: showrooms under a long bronze canopy.
fn foot(k: &mut Kit, ss: &[Side], ground: u8, base: i32) {
    let top = k.z(base) - 0.40;
    let head = GH - 0.55;
    let shop = Shop { frame: "Bronze", foot: "Foot", board: if ground == 3 { "" } else { "Board" }, awning: if ground == 2 { "Awning" } else { "" }, deep: 0.40, pane: 1.4, ..SHOP };
    let win = Win { panes: Panes::Leaves(3), frame: "Bronze", deep: 0.34, bar: 0.08, ..WIN };
    for s in ss {
        let c = openings(s);
        let (u, street) = (s.span(0.0), s.street() || s.cut() && s.o[0] - s.o[1] > 0.0);
        let mid = if s.main() { c.len() / 2 } else { usize::MAX };
        let kind = |i: usize| if !street { 0 } else if i == mid { 3 } else if ground == 1 { 1 } else { 2 };
        let small = |c: &V2| { let m = (c[0] + c[1]) / 2.0; let h = 1.1f64.min((c[1] - c[0]) / 2.0); [m - h, m + h] };
        let holes: Vec<Hole> = c.iter().enumerate().map(|(i, c)| match kind(i) { 0 => hole(small(c), 1.3, head - 0.5), 1 => hole(*c, 0.65, head), _ => hole(*c, 0.0, head) }).collect();
        k.panel(s, "Stone", u, [0.0, GH], 0.0, &holes);
        for (i, h) in holes.iter().enumerate() { match kind(i) {
            0 => k.win(s, h, 0.0, "Stone", &Win { glass: "Glass", ..win }),
            1 => k.win(s, h, 0.0, "Stone", &Win { glass: "Lobby", panes: Panes::Tee(3), ..win }),
            2 => k.shop(s, h, 0.0, "Stone", &shop, Some(if i % 2 == 0 { 0.2 } else { 0.8 })),
            _ => portal(k, s, h, ground),
        } }
        if base > 1 {
            let cols: Vec<V2> = if street { c.clone() } else { c.iter().map(small).collect() };
            k.windows(s, &Grid { mat: "Stone", u, z: [GH, top], cols: &cols, rows: &k.rows(1, base, 0.72, 3.0), win: &Win { panes: Panes::Leaves(if street { 3 } else { 2 }), ..win }, apron: if street { "Bronze" } else { "" }, ..GRID });
            // ribs of bronze on the panels between two floors
            if street && k.m.near() { for f in 2..base { let y = k.z(f); for c in &c { let n = ((c[1] - c[0]) / 0.42).round() as usize; for j in 0..n { let u = c[0] + (c[1] - c[0]) * (j as f64 + 0.5) / n as f64; k.quad(s, "Pale", [u - 0.06, u + 0.06], [y - 0.55, y + 0.55], 0.03) } } } }
        }
        if ground == 3 && street && !s.cut() { k.marquee(s, [0.4, s.l - 0.4], OUT, head - 0.75, 1.15, 0.26, "Bronze") }
        for p in piers(s) {
            k.pier(s, "Stone", p, [0.0, OUT], [0.0, top], false);
            if k.m.near() && street { let o = OUT + 0.06; let q = [if p[0] < 0.0 { s.u0(o) } else { p[0] - 0.05 }, if p[1] > s.l { s.u1(o) } else { p[1] + 0.05 }]; k.bx(s, "Foot", q, [0.0, o], [0.0, 0.80], "kb"); k.bx(s, "Stone", q, [0.0, o], [GH - 0.34, GH - 0.06], "k") }
        }
    }
}
/// The entrance: a tall frame of bronze between two piers.
fn portal(k: &mut Kit, s: &Side, h: &Hole, ground: u8) {
    let c = h.mid();
    let half = (h.w() / 2.0).min(1.9);
    let d = hole([c - half, c + half], 0.0, h.z[1] - 0.45);
    for u in [[h.u[0], d.u[0]], [d.u[1], h.u[1]]] { k.quad(s, "Bronze", u, h.z, -0.10) }
    k.quad(s, "Bronze", d.u, [d.z[1], h.z[1]], -0.10);
    if k.m.mid() { k.cheeks(s, "Stone", h.u, [-0.12, 0.0], h.z); k.strip(s, "Stone", Some(h.u), -0.12, 0.0, h.z[1], false) }
    k.entrance(s, &d, -0.10, "Bronze", &Entry { wide: 3.0, frame: "Bronze", cover: if ground == 3 { Cover::None } else { Cover::Metal("Bronze") }, lamps: false, ..ENTRY });
    if k.m.near() { for u in [h.u[0] + 0.10, h.u[1] - 0.10] { k.bx(s, "Pale", [u - 0.07, u + 0.07], [-0.10, 0.02], h.z, "kb") } }
}

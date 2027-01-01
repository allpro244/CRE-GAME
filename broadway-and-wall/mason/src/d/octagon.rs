//! EIGHT-SIDED SLAB, after the tower at 200 Park Avenue, New York, 1963: a broad slab whose long sides fold gently outward to
//! the middle, in a deep, crisp grid of cast stone with a window in every opening. Dark recessed floors with free-standing
//! columns cut it into calm parts, a band of louvers behind the same uprights ends it, and a low base of tall glass carries it. On a short lot it is a
//! stout tower of eight sides. Shapes: the long eight sides; a stronger fold; one where only the front folds.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 6.0;
const FL: f64 = 3.75;
/// from one upright of the grid to the next, about; how far they stand out of the glass's wall, and the panels between floors
const PITCH: f64 = 1.72;
const OUT: f64 = 0.52;
const PANEL: f64 = 0.26;
/// a window: its foot over the floor, its head under the next
const SILL: f64 = 0.78;
const LINTEL: f64 = 0.52;
/// the strong pier on every fold: how far it reaches along either wall, and how far it stands in front of the grid
const FOLD: f64 = 0.62;
const PROUD: f64 = 0.14;

const PAVE: f64 = 0.05;

/// The plan in half its sizes: long sides that fold outward to a flat middle, or a square with its corners cut.
fn plan(h: V2, shape: u8) -> Vec<V2> {
    let wide = h[0] >= h[1];
    let (l, s) = if wide { (h[0], h[1]) } else { (h[1], h[0]) };
    // (0: a stout tower, 1: a long slab; between them something of both)
    let t = smooth((l / s - 1.12) / 0.55);
    let (cut, end, flat) = if shape == 2 { (0.44, 0.46, 0.12) } else { (0.31, 0.59, 0.30) };
    let e = s * (1.0 - cut) + (s * end - s * (1.0 - cut)) * t;
    let c = (l - cut * s) + (l * flat - (l - cut * s)) * t;
    if wide {
        let mut p = vec![[-c, -s], [c, -s], [l, -e]];
        if shape == 3 { p.extend([[l, s], [-l, s]]) } else { p.extend([[l, e], [c, s], [-c, s], [-l, e]]) }
        p.push([-l, -e]);
        p
    } else {
        let mut p = if shape == 3 { vec![[-s, -l]] } else { vec![[-e, -l]] };
        p.extend([[e, -l], [s, -c], [s, c], [e, l]]);
        if shape == 3 { p.push([-s, l]) } else { p.extend([[-e, l], [-s, c], [-s, -c]]) }
        p
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (n, slim) = (lot.floors as i32, lot.w.min(lot.d));
    let (hw, hd) = (lot.w / 2.0 - 0.45, lot.d / 2.0 - 0.45);
    let base = if n >= 30 && slim > 20.0 { 3 } else if n >= 5 { 2 } else { 1 };
    k.foot(base);
    // the base has the same plan, and the walls over it stand in by what their grid stands out
    let foot_ring = if lot.under { block([-hw, -hd, hw, hd], 0.0) } else { plan([hw, hd], lot.shape) };
    let low = sides(&foot_ring);
    foot(&mut k, &low, lot.ground, base);
    let zb = k.z(base);
    let i = OUT + 0.10;
    let ring: Vec<V2> = low.iter().map(|s| s.p(s.u0(-i), -i)).collect();
    k.ledge(&low, "Cap", zb - 0.30, 0.0, &[[0.30, 0.12]]);
    for s in &low { k.strip(s, "Cap", None, -i - 0.4, 0.0, zb, true) }
    // (what the fold leaves free of the lot is paved, level with the street)
    if !lot.under && !lot.raised { let (x, y) = (lot.w / 2.0, lot.d / 2.0); k.m.poly_uv("Pave", &[[-x, -y, PAVE], [x, -y, PAVE], [x, y, PAVE], [-x, y, PAVE]], &[[-x, -y], [x, -y], [x, y], [-x, y]], [0.0; 2]); k.info.pave = PAVE }
    let ss = sides(&ring);
    k.area(&foot_ring, base);
    k.area(&ring, n - base);
    // the dark floors that cut a tall one into three calm parts (a low one has none: it would come apart)
    let waists: Vec<i32> = if lot.under || n - base < 28 { vec![] } else { let r = (n - base) as f64; vec![base + (r * 0.36).round() as i32, base + (r * 0.70).round() as i32] };
    let mut f = base;
    let mut z = zb;
    for w in &waists {
        let to = [k.z(*w), k.z(*w + 1)];
        grid(&mut k, &ss, [z, to[0]], f..*w);
        waist(&mut k, &ss, to);
        (f, z) = (*w + 1, to[1]);
    }
    let end = k.z(n);
    grid(&mut k, &ss, [z, end], f..n);
    if lot.under { k.roof(&ring, end, 1.0, "Wall", "Cap", "Roof", true); return k.info }
    k.info.eaves = end;
    folds(&mut k, &ss, [zb, end]);
    band(&mut k, &ring, &ss, end, slim);
    k.info
}

// ------------------------------------------------------------------------------------------------------------ the grid
/// The uprights of a wall: the middle of each. The first and the last are the edges of the piers on its folds.
fn marks(s: &Side) -> Vec<f64> { let e = FOLD.min(s.l * 0.2) - 0.17; let n = ((s.l - 2.0 * e) / PITCH).round().max(1.0); (0..=n as usize).map(|i| e + (s.l - 2.0 * e) * i as f64 / n).collect() }
/// The strong piers on the folds, from the base to the band, past the dark floors too: solid there, so that no light comes through.
fn folds(k: &mut Kit, ss: &[Side], z: V2) {
    for s in ss {
        let (w, f) = (OUT + PROUD, FOLD.min(s.l * 0.2));
        for u in [[s.u0(w), f], [s.l - f, s.u1(w)]] {
            k.quad(s, "Wall", u, z, w);
            let left = u[0] > s.l / 2.0;
            let (e, back) = (if left { u[0] } else { u[1] }, if k.m.l == 2 { OUT - 0.12 } else { OUT });
            let q = [s.at(e, back, z[0]), s.at(e, w, z[0]), s.at(e, w, z[1]), s.at(e, back, z[1])];
            if left { k.m.poly("Wall", &q) } else { k.m.poly("Wall", &[q[1], q[0], q[3], q[2]]) }
        }
    }
}
/// One part of the slab: windows in a deep grid of cast stone, with a plain edge at its foot and its head.
fn grid(k: &mut Kit, ss: &[Side], z: V2, f: Range<i32>) {
    if f.is_empty() || z[1] - z[0] < 0.5 { return }
    let rows: Vec<V2> = f.clone().map(|i| [k.z(i) + SILL, k.z(i + 1) - LINTEL]).collect();
    let (wide, slim) = (0.29, 0.17);
    for s in ss {
        let at = marks(s);
        let last = at.len() - 1;
        if !k.m.near() {
            let cols: Vec<V2> = at.windows(2).map(|a| [a[0] + 0.28, a[1] - 0.28]).collect();
            let w = k.m.pick(0.0, PANEL, OUT - 0.12);
            k.windows(s, &Grid { mat: k.m.pick("Wall", "Panel", "Wall"), u: s.span(w), z, w, cols: &cols, rows: &rows, win: &Win { panes: Panes::One, frame: "Frame", deep: k.m.pick(0.0, 0.34, 0.40), bar: 0.0, ..WIN }, apron: if k.m.l == 1 { "Panel" } else { "PanelF" }, ..GRID });
            if k.m.l == 1 { for (i, u) in at.iter().enumerate() { let u = [if i == 0 { s.u0(OUT) } else { u - slim - 0.07 }, if i == last { s.u1(OUT) } else { u + slim + 0.07 }]; k.bx(s, "Wall", u, [PANEL, OUT], z, "kbt") } }
            continue;
        }
        let glass = -0.08;
        // the panels between two floors, with a sloping sill that catches the light
        let mut y = z[0];
        for r in &rows {
            k.quad(s, "Panel", s.span(PANEL), [y, r[0] - 0.10], PANEL);
            slope(k, s, "Sill", [PANEL, r[0] - 0.10], [glass - 0.03, r[0]]);
            k.quad(s, "Frame", s.span(glass + 0.03), [r[0], r[0] + 0.09], glass + 0.03);
            if k.lean < 2 { k.quad(s, "Frame", s.span(glass + 0.03), [r[1] - 0.08, r[1]], glass + 0.03) }
            k.strip(s, "Panel", None, glass - 0.03, PANEL, r[1], false);
            y = r[1];
        }
        k.quad(s, "Panel", s.span(PANEL), [y, z[1]], PANEL);
        for a in at.windows(2) { for r in &rows { k.next(); k.pane(s, "Glass", [a[0] + 0.2, a[1] - 0.2], [r[0] - 0.05, r[1] + 0.05], glass, 0.0) } }
        // the uprights, broader at their foot than at their edge
        for (i, u) in at.iter().enumerate() {
            let v = |x: f64, w: f64, z: f64| s.at(u + x, w, z);
            let (a, b) = (if i == 0 { s.u0(OUT) - u } else { -slim }, if i == last { s.u1(OUT) - u } else { slim });
            k.m.quad("Wall", v(a, OUT, z[0]), v(b, OUT, z[0]), v(b, OUT, z[1]), v(a, OUT, z[1]));
            if i > 0 { k.m.quad("Wall", v(-wide, glass - 0.03, z[0]), v(a, OUT, z[0]), v(a, OUT, z[1]), v(-wide, glass - 0.03, z[1])) }
            if i < last { k.m.quad("Wall", v(b, OUT, z[0]), v(wide, glass - 0.03, z[0]), v(wide, glass - 0.03, z[1]), v(b, OUT, z[1])) }
        }
    }
    // a plain edge below and above
    for y in [z[0], z[1] - 0.46] { edge(k, ss, "Wall", [y, y + 0.46], OUT + 0.05) }
}
/// a strip that slopes along a wall from (out, up) to (out, up), mitred at its ends
fn slope(k: &mut Kit, s: &Side, mat: &str, a: V2, b: V2) {
    let (p, q) = (s.span(a[0]), s.span(b[0]));
    k.m.quad(mat, s.at(p[0], a[0], a[1]), s.at(p[1], a[0], a[1]), s.at(q[1], b[0], b[1]), s.at(q[0], b[0], b[1]));
}
/// A plain band round the building, closed above and below.
fn edge(k: &mut Kit, ss: &[Side], mat: &str, z: V2, w: f64) {
    for s in ss {
        k.quad(s, mat, s.span(w), z, w);
        k.strip(s, mat, None, -0.05, w, z[1], true);
        if k.m.l < 2 { k.strip(s, mat, None, -0.05, w, z[0], false) }
    }
}
/// A dark floor set back a little behind free-standing columns, between the solid piers on the folds.
fn waist(k: &mut Kit, ss: &[Side], z: V2) {
    let d = 0.32;
    let low = z[0] + 0.02;
    for s in ss {
        let f = FOLD.min(s.l * 0.2);
        let u = [f, s.l - f];
        // (in pieces as the windows are, so that a leg of an odd lot finds the wall going on here)
        if k.m.near() { let at = marks(s); let n = at.len() - 1; for i in 0..n { k.quad(s, "Louver", [if i == 0 { u[0] } else { at[i] }, if i + 1 == n { u[1] } else { at[i + 1] }], [low, z[1]], -d) } } else { k.quad(s, "Louver", u, [low, z[1]], -d) }
        k.strip(s, "Cap", Some(u), -d, OUT, low, true);
        k.strip(s, "Wall", Some(u), -d, OUT, z[1], false);
        k.cheeks(s, "Wall", u, [-d, OUT], [low, z[1]]);
        if k.m.near() { let n = 8; for i in 0..n { let y = low + (z[1] - low) * (i as f64 + 0.5) / n as f64; k.quad(s, "Slat", u, [y, y + 0.12], -d + 0.04) } }
        // a column under every third upright
        let (at, r) = (marks(s), 0.34);
        let n = ((at.len() - 1) as f64 / k.m.pick(3.0, 3.0, 5.0)).round().max(1.0) as usize;
        let w = OUT - r - 0.06;
        for i in 1..n { let x = u[0] + (u[1] - u[0]) * i as f64 / n as f64; k.bx(s, "Wall", [x - r, x + r], [w - r, w + r], [low, z[1]], if k.m.mid() { "bt" } else { "kbt" }) }
    }
}
/// The top: the uprights of the grid go on past the last windows in front of dark louvers, and a plain beam with a cap ends them. The
/// roof lies near its edge.
fn band(k: &mut Kit, ring: &[V2], ss: &[Side], z: f64, slim: f64) {
    let h = cl(slim * 0.13, 2.7, 4.8);
    let beam = cl(slim * 0.045, 0.9, 1.5);
    let (a, b) = (z + h, z + h + beam);
    let w = OUT + PROUD;
    for s in ss {
        let at = marks(s);
        let last = at.len() - 1;
        k.quad(s, if k.m.l == 2 { "LouverF" } else { "Louver" }, s.span(PANEL), [z, a], PANEL);
        k.strip(s, "Wall", None, PANEL - 0.05, OUT, z, true);
        if k.m.near() { let n = (h / 0.55).round() as usize; for i in 0..n { let y = z + h * (i as f64 + 0.4) / n as f64; k.quad(s, "Slat", s.span(PANEL + 0.03), [y, y + 0.14], PANEL + 0.03) } }
        if k.m.mid() { for u in &at[1..last] { k.bx(s, "Wall", [u - 0.17, u + 0.17], [PANEL, OUT], [z, a], "kbt") } }
        // the strong piers go on up to the beam
        let f = FOLD.min(s.l * 0.2);
        for u in [[s.u0(w), f], [s.l - f, s.u1(w)]] { k.quad(s, "Wall", u, [z, a], w) }
        k.cheeks(s, "Wall", [f, s.l - f], [PANEL, w], [z, a]);
        k.quad(s, "Wall", s.span(w), [a, b], w);
        k.strip(s, "Wall", None, PANEL, w, a, false);
    }
    let y = k.ledge(ss, "Cap", b - 0.02, 0.0, &[[0.30, w + 0.14]]);
    let deck = y - 1.05;
    for s in ss { k.strip(s, "Cap", None, 0.0, w, y, true) }
    k.roof(ring, deck, y - deck - 0.05, "Wall", "Cap", "Roof", false);
}

// ------------------------------------------------------------------------------------------------------------ the base
/// The low base: broad columns on the lot's edge, tall glass behind them, a plain band of stone over them. 1: a lobby its whole
/// height; 2: shops with a floor of windows over them; 3: an open walk behind the columns.
fn foot(k: &mut Kit, ss: &[Side], ground: u8, base: i32) {
    let top = k.z(base) - 0.30;
    let head = top - cl(top * 0.10, 0.60, 1.25);
    let slim = ss.iter().fold(f64::MAX, |a, s| a.min(ss.iter().map(|o| -(o.a[0] - s.a[0]) * s.o[0] - (o.a[1] - s.a[1]) * s.o[1]).fold(0.0, f64::max)));
    // how deep the walk can be: its inner wall has to have a length on every side
    let room = ss.iter().filter(|s| s.street()).map(|s| s.l * 0.7 / (s.e[0] + s.e[1]).max(0.05)).fold(f64::MAX, f64::min);
    let walk = ground == 3 && slim > 13.0 && room > 1.9;
    let deep = if walk { cl(slim * 0.13, 1.9, 3.6).min(room) } else { 0.95 };
    let half = 0.50;
    for (j, s) in ss.iter().enumerate() {
        let u = s.span(0.0);
        let front = s.o[1] < -0.999;
        let mut n = ((s.l - 2.0 * half) / 5.2).round().max(1.0) as usize;
        // (the door is in the middle of the front)
        if front && n % 2 == 0 { n = if (s.l / (n + 1) as f64) > 3.6 { n + 1 } else { n - 1 } }
        let b = (s.l - 2.0 * half) / n as f64;
        let cols: Vec<V2> = (0..n).map(|i| [half + b * i as f64 + if i == 0 { 0.0 } else { half }, half + b * (i + 1) as f64 - if i + 1 == n { 0.0 } else { half }]).collect();
        if !s.street() {
            let c: Vec<V2> = cols.iter().flat_map(|c| split(&[[c[0] + 0.3, c[1] - 0.3]], if c[1] - c[0] > 3.2 { 2 } else { 1 }, 0.5)).collect();
            let rows: Vec<V2> = [vec![[1.0, 4.6]], k.rows(1, base, SILL, 3.0)].concat();
            k.windows(s, &Grid { mat: "Base", u, z: [0.0, top], cols: &c, rows: &rows, win: &Win { panes: Panes::One, frame: "Bronze", deep: 0.34, bar: 0.09, ..WIN }, ..GRID });
            continue;
        }
        let holes: Vec<Hole> = cols.iter().map(|c| hole(*c, 0.0, head)).collect();
        k.panel(s, "Base", u, [0.0, top], 0.0, &holes);
        let mid = if front { n / 2 } else { usize::MAX };
        if walk { arcade(k, s, &cols, [ss[(j + ss.len() - 1) % ss.len()].street(), ss[(j + 1) % ss.len()].street()], deep, head) }
        for (i, h) in holes.iter().enumerate() {
            let back = -deep;
            if !walk { k.cheeks(s, "Base", h.u, [back - 0.05, 0.0], h.z); k.strip(s, "Base", Some(h.u), back - 0.05, 0.0, head, false) }
            let low = GH - 0.85;
            if ground == 2 && i != mid {
                let y = if base > 1 { low } else { head };
                k.shop(s, &hole(h.u, 0.0, y), 0.0, "Base", &Shop { frame: "Bronze", foot: "Foot", board: "Board", awning: "", deep: 0.55, pane: 1.5, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 }));
                if base > 1 {
                    // a flat bronze canopy over the shops, the glass of the floors behind it
                    k.bx(s, "Bronze", h.u, [back, 0.55], [low, low + 0.34], "k");
                    k.next();
                    k.pane(s, "Glass", h.u, [low + 0.34, head], -0.55, 0.05);
                    if k.m.mid() { screen(k, s, h.u, [low + 0.34, head], -0.49, 1.5) }
                }
            } else if !walk {
                k.pane(s, "Lobby", h.u, [0.0, head], back, 0.05);
                if k.m.mid() { screen(k, s, h.u, [0.0, head], back + 0.06, 1.5) }
            }
            if i == mid {
                k.doorway(s, h.mid(), 1.7f64.min(h.w() / 2.0 - 0.1), back + 0.08, 3.6, 0.35, "Bronze");
                // a flat canopy over the door, as wide as its bay
                k.marquee(s, [h.u[0] - half * 1.2, h.u[1] + half * 1.2], 0.0, 4.15, 1.5, 0.38, "Bronze");
            }
        }
        if k.m.mid() {
            let mut x = u[0];
            for c in cols.iter().chain([&[u[1], u[1]]]) { let e = |v: f64, o: f64| if v <= u[0] + 1e-6 { s.u0(o) } else if v >= u[1] - 1e-6 { s.u1(o) } else { v }; k.bx(s, "Foot", [e(x, 0.06), e(c[0], 0.06)], [0.0, 0.06], [0.0, 0.55], "kb"); x = c[1] }
        }
    }
}
/// An open walk behind the piers of a wall, `deep` to its glass and `head` high. `open`: at its left and right end it goes on
/// round the corner; else it ends at a wall.
fn arcade(k: &mut Kit, s: &Side, cols: &[V2], open: [bool; 2], deep: f64, head: f64) {
    let t = 0.95;
    let ends = |w: f64| [if open[0] { s.u0(w) } else { cols[0][0] }, if open[1] { s.u1(w) } else { cols[cols.len() - 1][1] }];
    let (g, f) = (ends(-deep), ends(-t));
    k.pane(s, "Lobby", g, [-0.05, head + 0.05], -deep, 0.0);
    k.m.quad("Base", s.at(f[0], -t, head), s.at(g[0], -deep, head), s.at(g[1], -deep, head), s.at(f[1], -t, head));
    for (i, (u, left)) in [(cols[0][0], true), (cols[cols.len() - 1][1], false)].into_iter().enumerate() { if !open[i] { let q = [s.at(u, 0.0, 0.0), s.at(u, -deep, 0.0), s.at(u, -deep, head), s.at(u, 0.0, head)]; if left { k.m.poly("Base", &q) } else { k.m.poly("Base", &[q[1], q[0], q[3], q[2]]) } } }
    for c in cols { k.cheeks(s, "Base", *c, [-t, 0.0], [0.0, head]); k.strip(s, "Base", Some(*c), -t, 0.0, head, false) }
    // the insides of the piers
    let mut x = f[0];
    for c in cols.iter().chain([&[f[1], f[1]]]) { if c[0] - x > 0.02 { k.m.quad("Base", s.at(c[0], -t, 0.0), s.at(x, -t, 0.0), s.at(x, -t, head), s.at(c[0], -t, head)) } x = c[1] }
    if k.m.mid() { screen(k, s, g, [0.0, head], -deep + 0.06, 1.8) }
}
/// Bronze bars in front of a sheet of glass, about `wide` apart, with a rail over the doors.
fn screen(k: &mut Kit, s: &Side, u: V2, z: V2, w: f64, wide: f64) {
    let n = ((u[1] - u[0]) / wide).round().max(1.0) as usize;
    let t = k.m.pick(0.05, 0.09, 0.1);
    for i in 0..=n { let x = u[0] + (u[1] - u[0]) * i as f64 / n as f64; k.quad(s, "Bronze", [x - t, x + t], z, w) }
    let mut y = z[0] + if z[0] < 0.1 { 3.2 } else { 2.4 };
    while y < z[1] - 1.0 { k.quad(s, "Bronze", u, [y - t * 1.5, y + t * 1.5], w + 0.01); y += k.m.pick(3.0, 6.0, 6.0) }
    k.quad(s, "Bronze", u, [z[1] - 0.16, z[1]], w + 0.01);
}

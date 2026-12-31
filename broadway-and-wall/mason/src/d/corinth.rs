//! ROUND BAY TOWER, after the Corinthian, East 38th Street, New York, 1988: a brick apartment tower whose whole front is a
//! row of round bays, with bands of windows that follow every curve and brick between the floors. Shapes: even bays to a
//! straight top; set-back floors in the same curves; a great round street corner.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.0;
const FL: f64 = 3.15;
const SILL: f64 = 0.88;
const HEAD: f64 = 2.70;
/// about so far from the middle of one round bay to the next, and the flat brick between two
const PITCH: f64 = 6.6;
const FLAT: f64 = 1.15;

/// What a wall of the outline is: the flat brick between two bays, one face of a bay, a back.
#[derive(Clone, Copy, PartialEq)]
enum Part { Flat, Face, Back }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.35, lot.d / 2.0 - 0.35, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let up = if lot.shape == 2 && n >= 7 && slim > 9.0 { if n >= 26 { 3 } else if n >= 14 { 2 } else { 1 } } else { 0 };
    let main = n - up;
    let base = if main >= 12 { 2 } else { 1 };
    k.foot(base);
    let deep = cl(slim * 0.085, 0.70, 1.45);
    let q = [-hw, -hd, hw, hd];
    let great = if lot.shape == 3 { cl(slim * 0.30, 2.2, 6.0) } else { 0.0 };
    let faces = if k.m.near() { if k.lean > 0 { 5 } else { 6 } } else { k.m.pick(6, 4 - (k.lean > 0) as usize, 3) };
    let (ring, kind) = waves(q, deep, great, faces);
    let ss = sides(&ring);
    let low = if great > 0.0 { rounded(q, [0.0, great, 0.0, 0.0], k.m.pick(8, 5, 3)) } else { block(q, 0.0) };
    let ls = sides(&low);
    foot(&mut k, &ls, q, great, lot.ground, base);
    let z = k.ledge(&ls, "Stone", k.z(base) - 0.34, 0.0, &[[0.22, 0.12], [0.20, 0.24]]);
    k.m.poly("Stone", &low.iter().map(|p| at(*p, z - 0.01)).collect::<Vec<_>>());
    floors(&mut k, &ss, &kind, z, base..main);
    top(&mut k, &ring, &ss, main, up == 0);
    k.area(&ring, main);
    if up > 0 {
        let i = (slim * 0.09).clamp(1.3, 2.4);
        let (ring, kind) = waves(grow(q, -i), deep * 0.9, 0.0, faces);
        let ss = sides(&ring);
        let z = k.z(main);
        floors(&mut k, &ss, &kind, z, main..n);
        top(&mut k, &ring, &ss, n, true);
        k.area(&ring, up);
    }
    // the rooftop stays clear of the hollows between the bays
    let i = if up > 0 { (slim * 0.09).clamp(1.3, 2.4) } else { 0.0 } + 0.5;
    let t = crate::Tray { x0: q[0] + i, y0: q[1] + i + deep, x1: q[2] - i - deep.max(great * 0.3), y1: q[3] - i, z: k.z(n) + 0.02 };
    if t.x1 - t.x0 > 2.0 && t.y1 - t.y0 > 2.0 { k.info.trays.push(t) } else { k.info.eaves = k.z(n) }
    k.info
}
/// The outline: round bays on both street fronts, straight walls behind. `great`: the radius of a round street corner.
fn waves(q: [f64; 4], deep: f64, great: f64, faces: usize) -> (Vec<V2>, Vec<Part>) {
    let (mut p, mut kind): (Vec<V2>, Vec<Part>) = (vec![], vec![]);
    // the flat brick runs `deep` behind the line the bays reach
    let b = [q[0], q[1] + deep, q[2] - deep, q[3]];
    // (the round corner takes this much of each wall)
    let take = if great > 0.0 { (great * great - (great - deep) * (great - deep)).sqrt() + great - deep } else { 0.0 };
    for s in sides(&block(b, 0.0)) {
        if !s.street() { p.push(s.a); kind.push(Part::Back); continue }
        let (from, to) = if s.main() { (0.0, s.l - take) } else { (take, s.l) };
        if s.main() || great <= 0.0 { p.push(s.a); kind.push(Part::Flat) }
        let e = FLAT * 0.5;
        let l = to - from - 2.0 * e;
        if l > 2.0 {
            let n = ((l + FLAT) / PITCH).round().max(1.0) as usize;
            let one = (l + FLAT) / n as f64;
            let half = (one - FLAT) / 2.0;
            let r = (half * half + deep * deep) / (2.0 * deep);
            let a = if half > deep { (half / r).min(1.0).asin() } else { std::f64::consts::PI - (half / r).min(1.0).asin() };
            for i in 0..n {
                let c = from + e + one * i as f64 + half;
                for j in 0..=faces { let t = -a + 2.0 * a * j as f64 / faces as f64; p.push(s.p(c + r * t.sin(), deep - r + r * t.cos())); kind.push(if j < faces { Part::Face } else { Part::Flat }) }
            }
        }
        if s.main() && great > 0.0 {
            // the round corner, from this wall to the next
            let c = [q[2] - great, q[1] + great];
            let (i, h) = (great - deep, (great * great - (great - deep) * (great - deep)).sqrt());
            let a = [(-i).atan2(-h), h.atan2(i)];
            let n = faces + 2;
            for j in 0..=n { let t = a[0] + (a[1] - a[0]) * j as f64 / n as f64; p.push([c[0] + great * t.cos(), c[1] + great * t.sin()]); kind.push(if j < n { Part::Face } else { Part::Flat }) }
        }
    }
    (p, kind)
}
/// The floors: a band of windows and a band of brick round every bay, plain brick between them.
fn floors(k: &mut Kit, ss: &[Side], kind: &[Part], z0: f64, f: Range<i32>) {
    let end = k.z(f.end);
    let rows = k.rows(f.start, f.end, SILL, HEAD);
    let back = Win { frame: "Frame", sill: "Stone", ..WIN };
    let set = k.m.pick(0.16, 0.06, 0.03);
    for (s, b) in ss.iter().zip(kind) {
        match b {
            Part::Back => { let cols = spread(s.l, 0.9, 3.3, 1.5); k.windows(s, &Grid { u: s.span(0.0), z: [z0, end], cols: &cols, rows: &rows, win: &back, ..GRID }) }
            Part::Flat => k.quad(s, "Wall", s.span(0.0), [z0, end], 0.0),
            Part::Face => {
                // (from afar one sheet of glass behind bands of brick)
                if k.m.l == 2 || k.m.l == 1 && k.lean > 0 {
                    if let (Some(a), Some(b)) = (rows.first(), rows.last()) { k.glazing(s, "Glass", [0.0, s.l], [a[0] - 0.02, b[1] + 0.02], 0.0, s.l) }
                    let mut y = z0;
                    for r in rows.iter().map(|r| r[0]).chain([end]) { k.quad(s, if k.m.l == 1 { "WallM" } else { "WallF" }, s.span(0.03), [y, r], 0.03); y = r + HEAD - SILL }
                    // (the pale line of the sills, which the light catches from above)
                    if k.m.l == 1 { for r in &rows { k.strip(s, "Stone", None, 0.0, 0.20, r[0], true) } }
                    continue;
                }
                let mut y = z0;
                for r in rows.iter().map(|r| r[0]).chain([end]) { k.quad(s, "Wall", s.span(0.0), [y, r], 0.0); y = r + HEAD - SILL }
                let e = s.span(-set);
                for r in &rows {
                    k.next();
                    k.pane(s, "Glass", [e[0] + if k.m.near() { 0.05 } else { 0.0 }, e[1] - 0.05], *r, -set, 0.0);
                    // slim posts where two faces meet, a stone sill
                    for u in if k.m.near() { vec![[e[0], e[0] + 0.05], [e[1] - 0.05, e[1]]] } else { vec![[e[1] - 0.10, e[1]]] } { k.quad(s, "Frame", u, *r, -set + 0.002) }
                    k.strip(s, "Stone", None, -set, if k.m.near() { 0.06 } else { 0.0 }, r[0], true);
                    k.strip(s, "Wall", None, -set, 0.0, r[1], false);
                    if k.m.near() {
                        k.quad(s, "Stone", s.span(0.06), [r[0] - 0.12, r[0]], 0.06);
                        k.quad(s, "Frame", [e[0] + 0.05, e[1] - 0.05], [r[0], r[0] + 0.07], -set + 0.012);
                        k.quad(s, "Frame", [e[0] + 0.05, e[1] - 0.05], [r[1] - 0.07, r[1]], -set + 0.012);
                    }
                }
            }
        }
    }
    // (the ends of the bands, where a bay meets the flat brick)
    if k.m.near() || k.m.l == 1 && k.lean == 0 { for (i, b) in kind.iter().enumerate() {
        let prev = kind[(i + kind.len() - 1) % kind.len()];
        if *b == Part::Face && prev != Part::Face { for r in &rows { k.cheek(&ss[i], "Wall", 0.0, set, *r, true) } }
        if *b == Part::Face && kind[(i + 1) % kind.len()] != Part::Face { for r in &rows { k.cheek(&ss[i], "Wall", ss[i].l, set, *r, false) } }
    } }
}
/// The top: a tall plain band of brick under a stone coping that follows the curves.
fn top(k: &mut Kit, ring: &[V2], ss: &[Side], f: i32, last: bool) {
    let z = k.z(f);
    let y = k.ledge(ss, "Stone", z - 0.06, 0.0, &[[0.20, 0.10]]);
    let high = if last { 1.35 } else { 0.85 };
    k.roof(ring, z, y + high - z, "Wall", "Stone", "Roof", true);
    if last { let far = k.m.l == 2; k.ledge(ss, "Stone", y + high - 0.38, 0.0, if far { &[[0.38, 0.07]] } else { &[[0.18, 0.12], [0.20, 0.22]] }); }
}
/// The street floors in stone. 1: a lobby under a round canopy; 2: shops; 3: round columns with shops behind them.
fn foot(k: &mut Kit, ss: &[Side], q: [f64; 4], great: f64, ground: u8, base: i32) {
    let top = k.z(base) - 0.34;
    let win = Win { panes: Panes::Leaves(2), frame: "Door", deep: 0.26, sill: "Stone", ..WIN };
    let door = Entry { wide: 2.9, head: 0.9, frame: "Door", lamps: true, ..ENTRY };
    let shop = Shop { frame: "Door", foot: "Foot", awning: if ground == 2 { "Awning" } else { "" }, pane: 1.5, ..SHOP };
    let g = Street { bay: if ground == 1 { 0.0 } else { 4.9 }, pier: 0.75, end: 0.75, head: 0.85, shop: &shop, entry: door, win: &win, win_wide: 2.1, back: 3.3, sill: 0.8, ..STREET };
    let back = if ground == 3 { cl((q[2] - q[0]).min(q[3] - q[1]) * 0.09, 0.7, 2.1) } else { 0.0 };
    let high = if ground == 3 { GH - 0.5 } else if base > 1 { GH } else { top };
    let line = if back > 0.0 { let r = grow(q, -back); sides(&if great > 0.0 { rounded(r, [0.0, (great - back).max(1.2), 0.0, 0.0], k.m.pick(8, 5, 3)) } else { block(r, 0.0) }) } else { ss.to_vec() };
    for s in &line {
        if s.l > 3.0 && !s.cut() { k.street(&[*s], &g, high, 0.0); continue }
        // the round corner: glass between stone posts
        let h = hole([0.05, s.l - 0.05], if ground == 1 { 0.8 } else { 0.35 }, high - 0.85);
        k.panel(s, "Base", s.span(0.0), [0.0, high], 0.0, &[h]);
        k.win(s, &h, 0.0, "Door", &Win { panes: Panes::Part(0.78), sill: "", deep: 0.14, glass: if ground == 1 { win.glass } else { "Shop" }, ..win });
    }
    if back > 0.0 {
        k.m.poly("Stone", &ss.iter().rev().map(|s| s.at(0.0, 0.0, high)).collect::<Vec<_>>());
        for s in ss { k.quad(s, "Base", s.span(0.0), [high, if base > 1 { GH } else { top }], 0.0) }
        let r = if back > 1.2 { 0.36 } else { 0.24 };
        for s in ss.iter().filter(|s| s.l > 3.0) { let n = (s.l / 4.9).round().max(1.0); for i in 0..=n as usize { k.post("Stone", s.p((s.l * i as f64 / n).clamp(r + 0.04, s.l - r - 0.04), -r - 0.04), r, [0.0, high]) } }
    } else if let Some(s) = ss.iter().find(|s| s.main()) {
        if ground == 1 && k.m.mid() {
            // the canopy: a half round of metal over the pavement
            let (c, r) = (s.l / 2.0, (s.l * 0.3).min(3.1));
            let out = 1.55;
            let n = k.m.pick(12, 6, 4);
            let e: Vec<V2> = (0..=n).map(|i| { let a = std::f64::consts::PI * (1.0 - i as f64 / n as f64); s.p(c + a.cos() * r, a.sin() * out + 0.02) }).collect();
            k.m.prism("Door", &e, 3.35, 3.75, Some("Door"), Some("Glow"));
        }
    }
    if base > 1 {
        let z = k.ledge(ss, "Stone", GH - 0.06, 0.0, &[[0.16, 0.10]]);
        for s in ss {
            let cols = if s.l > 3.0 { spread(s.l, 0.75, 3.3, 2.1) } else { vec![[0.14, s.l - 0.14]] };
            k.windows(s, &Grid { mat: "Base", u: s.span(0.0), z: [z, top], cols: &cols, rows: &k.rows(1, base, SILL, HEAD), win: &Win { panes: if s.l > 3.0 { win.panes } else { Panes::One }, ..win }, ..GRID });
        }
    }
}

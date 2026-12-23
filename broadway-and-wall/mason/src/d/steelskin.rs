//! STEEL PANELS, after the steel office tower of East 42nd Street, 1956: a skin of pressed steel sheets, in every bay a window and
//! under it a raised pyramid, slim ribs from the base to the crown, all on two floors of blue-black glass. Shapes: the slab, whose
//! middle steps forward on a long front; a set-back top; round corners of glass.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 5.2;
const FL: f64 = 3.7;
const PITCH: f64 = 2.15;
/// a window from its floor: its sill and its head
const SILL: f64 = 0.98;
const HEAD: f64 = 3.02;
/// how far the ribs stand out, and the middle of a long front
const RIB: f64 = 0.17;
const FORTH: f64 = 0.60;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.5, lot.d / 2.0 - 0.5, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let r = if lot.shape == 3 { (slim * 0.16).clamp(1.4, 3.6) } else { 0.0 };
    // the floors that stand back, in one tier or, on a tall building, two
    let tiers: Vec<i32> = if lot.shape != 2 || n < 4 { vec![] } else if n < 20 { vec![(n / 4).max(1)] } else { vec![n / 5, n / 8] };
    let set = (slim * 0.12).clamp(1.2, 3.4);
    let main = n - tiers.iter().sum::<i32>();
    let base = if n >= 7 || lot.ground == 3 { 2 } else { 1 };
    k.foot(base);
    let steps = k.m.pick(4, 3, 2);
    let ring = rounded([-hw, -hd, hw, hd], [r; 4], steps);
    let ss = sides(&ring);
    let z = street(&mut k, &ss, lot.ground, base);
    // the crown is higher on a tall slab
    let high = if tiers.is_empty() { 2.0 + 1.5 * ((n - 10) as f64 / 20.0).clamp(0.0, 1.0) } else { 2.0 };
    shaft(&mut k, &ring, 0.0, [base, main], z, high, !tiers.is_empty());
    k.area(&ring, main);
    let mut from = main;
    for (i, f) in tiers.iter().enumerate() {
        let s = set * (i + 1) as f64;
        let (r, z) = (rect(-hw + s, -hd + s, hw - s, hd - s), k.z(from));
        shaft(&mut k, &r, s, [from, from + f], z, high, i + 1 < tiers.len());
        k.area(&r, *f);
        from += f;
    }
    k.info
}
/// a piece of a round corner, and at which of its ends a flat wall begins
fn bent(s: &Side) -> bool { s.o[0].abs().min(s.o[1].abs()) > 0.05 }
fn edges_of(ss: &[Side], i: usize) -> [bool; 2] { [!bent(&ss[(i + ss.len() - 1) % ss.len()]), !bent(&ss[(i + 1) % ss.len()])] }
/// The windows of a front and the ribs between them.
fn bays(s: &Side) -> (Vec<V2>, Vec<f64>) {
    let end = (s.l * 0.07).clamp(0.3, 1.0);
    let c = spread(s.l, end, PITCH, 1.42);
    let (n, b) = (c.len(), (s.l - 2.0 * end) / c.len() as f64);
    (c, (0..=n).map(|i| end + b * i as f64).collect())
}
/// Some floors in their steel skin, the crown over them and their roof. `inset`: how far they stand back; what stands forward goes on upwards.
fn shaft(k: &mut Kit, ring: &[V2], inset: f64, [f0, f1]: [i32; 2], z0: f64, high: f64, under: bool) {
    let ss = sides(ring);
    let z1 = k.z(f1);
    let over = z1 + high;
    // (the backs of a very large building, and all of a huge one, get by without the depth of each window)
    let huge = ss.iter().map(|s| s.l).sum::<f64>() * z1 > 30_000.0;
    let flat = k.m.near() && k.lean == 2;
    let skin = |k: &mut Kit, s: &Side| skin(k, s, [f0, f1], z0, flat && (huge || !s.street()));
    for (i, s) in ss.iter().enumerate() {
        if bent(s) { corner(k, s, edges_of(&ss, i), f0, f1, z0); continue }
        let mut from = 0.0;
        for u in if s.street() { forward(s.l + 2.0 * inset) } else { vec![] } {
            let u = u.map(|u| u - inset);
            skin(k, &s.part(from, u[0]));
            let j = jut(s, u, FORTH, 0.0);
            for b in [&j[0], &j[2]] { k.quad(b, "Wall", b.span(0.0), [z0, z1], 0.0) }
            skin(k, &j[1]);
            crown(k, &j, z1, high);
            k.bx(s, "Band", [u[0] - 0.30, u[1] + 0.30], [-0.60, FORTH + 0.30], [over - 0.02, over + 0.62], "b");
            from = u[1];
        }
        skin(k, &s.part(from, s.l));
    }
    crown(k, &ss, z1, high);
    k.roof(ring, z1, over - z1, "Band", "Band", "Roof", under);
}
/// The parts of a long front that stand forward: its middle, and on a very long one a narrower part each side.
fn forward(l: f64) -> Vec<V2> {
    let at = |c: f64, share: f64| { let h = PITCH * (l * share / 2.0 / PITCH).round() + 0.6; [c * l - h, c * l + h] };
    if l < 34.0 { vec![] } else if l < 85.0 { vec![at(0.5, 0.30)] } else { vec![at(0.17, 0.11), at(0.5, 0.20), at(0.83, 0.11)] }
}
/// A street front parted where its forward parts begin and end.
fn parts(s: &Side) -> Vec<V2> {
    let (mut v, mut from) = (vec![], 0.0);
    for u in if s.street() { forward(s.l) } else { vec![] } { v.extend([[from, u[0]], u]); from = u[1] }
    v.push([from, s.l]);
    v
}
/// The crown: a dark gap that the ribs cross, and the band they carry, with a seam at every rib.
fn crown(k: &mut Kit, ss: &[Side], z1: f64, high: f64) {
    let (z0, mid, top) = (z1 - 0.36, z1 + high * 0.30, z1 + high);
    k.steps(ss, "Slot", z0, 0.0, &[[mid - z0, 0.02]]);
    k.steps(ss, "Band", mid, 0.0, &[[top - mid - 0.14, RIB + 0.10], [0.14, RIB + 0.20]]);
    for s in ss {
        if bent(s) || s.l < 1.0 { continue }
        for u in bays(s).1 {
            k.pier(s, "Rib", [u - 0.07, u + 0.07], [0.0, RIB], [z0, mid], false);
            if k.m.near() { k.quad(s, "Slot", [u - 0.025, u + 0.025], [mid, top - 0.14], RIB + 0.105) }
        }
    }
}
/// The steel skin of a wall: punched windows, a pressed panel under each, ribs between them. `flat`: windows as from afar.
fn skin(k: &mut Kit, s: &Side, [f0, f1]: [i32; 2], z0: f64, flat: bool) {
    let (cols, ribs) = bays(s);
    let rows = k.rows(f0, f1, SILL, HEAD);
    let z1 = k.z(f1);
    let win = Win { panes: Panes::One, deep: 0.20, frame: "Frame", bar: 0.08, ..WIN };
    let was = k.m.l;
    if flat { k.m.l = 1 }
    k.grid(s, &Grid { u: s.span(0.0), z: [z0, z1], cols: &cols, rows: &rows, win: &win, apron: "Panel", ..GRID });
    k.m.l = was;
    for u in &ribs { k.pier(s, "Rib", [u - 0.07, u + 0.07], [0.0, RIB], [z0, z1 - 0.36], false) }
    // (a tall one has a dark belt of louvres half way up)
    let belt = if f1 - f0 > 18 { (f1 - f0) as usize / 2 } else { usize::MAX };
    if belt < rows.len() { k.quad(s, "Slot", s.span(0.03), [rows[belt - 1][1] + 0.10, rows[belt][0] - 0.10], 0.03) }
    if !k.m.near() || !s.street() { return }
    for c in &cols { for (i, w) in rows.windows(2).enumerate() { if i + 1 != belt { stud(k, s, [c[0] - 0.10, c[1] + 0.10], [w[0][1] + 0.16, w[1][0] - 0.16], 0.0, 0.17, "Panel") } } }
}
/// A shallow pyramid pressed out of a sheet.
fn stud(k: &mut Kit, s: &Side, u: V2, z: V2, w: f64, out: f64, mat: &str) {
    let tip = s.at((u[0] + u[1]) / 2.0, w + out, (z[0] + z[1]) / 2.0);
    let c = [s.at(u[0], w, z[0]), s.at(u[1], w, z[0]), s.at(u[1], w, z[1]), s.at(u[0], w, z[1])];
    for i in 0..4 { k.m.poly(mat, &[c[i], c[(i + 1) % 4], tip]) }
}
/// A piece of a round corner: glass from one end to the other.
fn corner(k: &mut Kit, s: &Side, edge: [bool; 2], f0: i32, f1: i32, z0: f64) {
    let c = [if edge[0] { 0.14 } else { 0.0 }, if edge[1] { s.l - 0.14 } else { s.l }];
    let win = Win { panes: Panes::One, deep: 0.12, frame: "Frame", bar: k.m.pick(0.05, 0.05, 0.0), ..WIN };
    k.grid(s, &Grid { u: s.span(0.0), z: [z0, k.z(f1)], cols: &[c], rows: &k.rows(f0, f1, SILL, HEAD), win: &win, apron: "Panel", ..GRID });
}
/// An opening of the base: from where to where, over how many bays of the tower, and whether it is the entrance.
struct Gap { u: V2, n: usize, way: bool }
/// The openings of the base in step with the tower: each as wide as two or three of its windows, the entrance under the middle.
fn gaps(s: &Side, shops: bool) -> Vec<Gap> {
    let (all, mut v) = (parts(s), vec![]);
    for (j, p) in all.iter().enumerate() {
        let (c, door, mut i) = (bays(&s.part(p[0], p[1])).0, s.main() && j == all.len() / 2, 0);
        let g = share(c.len(), door, shops);
        for (q, n) in g.iter().enumerate() { v.push(Gap { u: [p[0] + c[i][0], p[0] + c[i + n - 1][1]], n: *n, way: door && q == g.len() / 2 }); i += n }
    }
    v
}
/// How `n` bays go into twos and threes, alike left and right. (Beside a door a shop never gets a single one.)
fn share(n: usize, door: bool, shops: bool) -> Vec<usize> {
    match (n, door && shops) {
        (0..=1, _) => vec![1],
        (2, true) => vec![1, 1], (2, _) => vec![2],
        (3, true) => vec![2, 1], (3, _) => vec![3],
        (4, _) => if door && !shops { vec![1, 2, 1] } else { vec![2, 2] },
        (5, true) => vec![2, 1, 2], (5, _) => if shops { vec![2, 3] } else { vec![1, 3, 1] },
        (_, both) => {
            let m = if n % 2 == 0 { 2 } else if n == 7 && both { 1 } else { 3 };
            let r = (n - m) / 2;
            let side = [vec![3; r % 2], vec![2; r / 2 - r % 2]].concat();
            [side.clone(), vec![m], side.into_iter().rev().collect()].concat()
        }
    }
}
/// The base: a floor or two of blue-black glass on a granite foot. Returns the top of the steel ledge that ends it.
fn street(k: &mut Kit, ss: &[Side], ground: u8, base: i32) -> f64 {
    let flat: Vec<Side> = ss.iter().filter(|s| !bent(s)).copied().collect();
    let z = k.z(base);
    let big = Win { panes: Panes::Leaves(2), frame: "Trim", bar: 0.09, deep: 0.30, ..WIN };
    let shop = Shop { frame: "Trim", foot: "Foot", ..SHOP };
    let door = Entry { wide: 3.2, frame: "Trim", ..ENTRY };
    let upper = [k.z(1) + 0.8, k.z(1) + 2.95];
    let mut way = flat[0].l / 2.0;
    for s in &flat {
        let shops = ground == 2 && s.street();
        let g = gaps(s, shops);
        if let Some(g) = g.iter().find(|g| g.way) { way = (g.u[0] + g.u[1]) / 2.0 }
        if ground == 3 { hall(k, s, &g, z, &big, &door); continue }
        row(k, s, &g, [0.0, GH], [0.55, GH - 0.9], &big, Some((&door, shops.then_some(&shop))));
        if base == 2 { row(k, s, &g, [GH + 0.12, z], upper, &big, None) }
    }
    if ground != 3 && base == 2 { k.course(ss, "Trim", GH - 0.12, 0.24, 0.16); }
    for (i, s) in ss.iter().enumerate() {
        if !bent(s) { continue }
        let e = edges_of(ss, i);
        let c = [if e[0] { 0.14 } else { 0.0 }, if e[1] { s.l - 0.14 } else { s.l }];
        let rows = if ground == 3 { tall(z) } else { [[0.55, GH - 0.9], upper] };
        k.grid(s, &Grid { mat: "Base", u: s.span(0.0), z: [0.0, z], cols: &[c], rows: &rows[..base as usize], win: &Win { panes: Panes::One, ..big }, apron: if ground == 3 { "Trim" } else { "" }, ..GRID });
    }
    if ground != 2 { foot(k, ss, way) }
    // the marquee: over the entrance, or all along the shops and round the corner
    if ground == 2 { canopy(k, ss, GH - 0.62, 0.30, 1.3) } else { let s = &flat[0]; let h = (s.l * 0.2).clamp(1.9, 3.8); k.marquee(s, [way - h, way + h], 0.0, 3.55, 1.5, 0.36, "Trim") }
    k.steps(ss, "Trim", z - 0.12, 0.0, &[[0.14, 0.30], [0.26, 0.74]])
}
/// One floor of the base: a window from `r[0]` to `r[1]` in every opening; `low`: the ground floor, with its entrance and maybe shops.
fn row(k: &mut Kit, s: &Side, g: &[Gap], z: V2, r: V2, win: &Win, low: Option<(&Entry, Option<&Shop>)>) {
    let (door, shop) = (low.map(|l| l.0), low.and_then(|l| l.1));
    if k.m.l == 2 && shop.is_none() {
        let cols: Vec<V2> = g.iter().map(|g| g.u).collect();
        return k.grid(s, &Grid { mat: "Base", u: s.span(0.0), z, cols: &cols, rows: &[r], win, ..GRID });
    }
    const WAY: usize = 0;
    const SHOPS: usize = 9;
    let mut h: Vec<(Hole, usize)> = vec![];
    for g in g {
        let (u, w) = (g.u, g.u[1] - g.u[0]);
        let Some(door) = door.filter(|_| g.way) else { h.push(if shop.is_some() { (hole(u, 0.0, r[1]), SHOPS) } else { (hole(u, r[0], r[1]), g.n) }); continue };
        // (what the doors leave of a wide opening is a window each side)
        let (c, e) = ((u[0] + u[1]) / 2.0, door.wide.min(if g.n == 1 { w + 0.4 } else { w }));
        let side = (w - e) / 2.0 - 0.35;
        if side > 0.7 { h.push((hole([u[0], u[0] + side], r[0], r[1]), 1)) }
        h.push((hole([c - e / 2.0, c + e / 2.0], 0.0, r[1]), WAY));
        if side > 0.7 { h.push((hole([u[1] - side, u[1]], r[0], r[1]), 1)) }
    }
    let only: Vec<Hole> = h.iter().map(|h| h.0).collect();
    k.panel(s, "Base", s.span(0.0), z, 0.0, &only);
    for (i, (h, what)) in h.iter().enumerate() {
        match (*what, door, shop) {
            (WAY, Some(door), _) => k.entrance(s, h, 0.0, "Base", door),
            (SHOPS, _, Some(shop)) => k.shop(s, h, 0.0, "Base", shop, Some(if h.w() < 2.6 { 0.5 } else if i % 2 == 0 { 0.8 } else { 0.2 })),
            (n, ..) => k.win(s, h, 0.0, "Base", &Win { panes: if n == 1 { Panes::One } else { Panes::Leaves(n as u8) }, ..*win }),
        }
    }
}
/// The granite foot, which the entrance breaks at `way`.
fn foot(k: &mut Kit, ss: &[Side], way: f64) {
    let (h, w) = (0.45, 0.08);
    for s in ss {
        let a = s.span(w);
        let run = if s.main() && !bent(s) { vec![[a[0], way - 1.62], [way + 1.62, a[1]]] } else { vec![a] };
        for u in run { k.quad(s, "Foot", u, [0.0, h], w); if k.m.near() { k.strip(s, "Foot", Some(u), 0.0, w, h, true) } }
    }
}
/// A flat steel canopy along both streets, lit from below.
fn canopy(k: &mut Kit, ss: &[Side], z: f64, h: f64, out: f64) {
    let (a, b) = (ss.iter().position(|s| s.main() && !bent(s)).unwrap_or(0), ss.iter().position(|s| s.o[0] > 0.99).unwrap_or(0));
    for i in a..=b {
        let s = &ss[i];
        let ends = |w: f64| [if i == a { 0.3 } else { s.u0(w) }, if i == b { s.l - 0.3 } else { s.u1(w) }];
        let lid = |k: &mut Kit, mat: &str, w: V2, z: f64, up: bool| { let (p, q) = (ends(w[0]), ends(w[1])); let c = [s.at(p[0], w[0], z), s.at(q[0], w[1], z), s.at(q[1], w[1], z), s.at(p[1], w[0], z)]; if up { k.m.poly(mat, &c) } else { k.m.poly(mat, &[c[3], c[2], c[1], c[0]]) } };
        lid(k, "Trim", [0.0, out], z + h, true);
        lid(k, "Trim", [0.0, out], z, false);
        if k.m.near() { lid(k, "Glow", [0.35, out - 0.35], z - 0.006, false) }
        k.quad(s, "Trim", ends(out), [z, z + h], out);
        if i == a { k.m.quad("Trim", s.at(0.3, 0.0, z), s.at(0.3, out, z), s.at(0.3, out, z + h), s.at(0.3, 0.0, z + h)) }
        if i == b { let u = s.l - 0.3; k.m.quad("Trim", s.at(u, out, z), s.at(u, 0.0, z), s.at(u, 0.0, z + h), s.at(u, out, z + h)) }
    }
}
/// the two parts of a window two floors high
fn tall(z: f64) -> [V2; 2] { [[0.55, 4.2], [4.4, z - 0.9]] }
/// A hall two floors high behind tall windows, with steel fins between them.
fn hall(k: &mut Kit, s: &Side, g: &[Gap], z: f64, win: &Win, door: &Entry) {
    if s.street() { for g in g.windows(2) { let u = (g[0].u[1] + g[1].u[0]) / 2.0; k.pier(s, "Trim", [u - 0.14, u + 0.14], [0.0, 0.42], [0.0, z], false) } }
    let [a, b] = tall(z);
    if k.m.l == 2 { let cols: Vec<V2> = g.iter().map(|g| g.u).collect(); return k.grid(s, &Grid { mat: "Base", u: s.span(0.0), z: [0.0, z], cols: &cols, rows: &[a, b], win, apron: "Trim", ..GRID }) }
    row(k, s, g, [0.0, 4.3], a, win, Some((door, None)));
    row(k, s, g, [4.3, z], b, win, None);
    for g in g { k.quad(s, "Trim", g.u, [a[1], b[0]], 0.02) }
}

//! BLUE TERRACOTTA TOWER, after the McGraw-Hill Building, 330 West 42nd Street, New York, 1931 (Raymond Hood): glazed terracotta in
//! level bands that grow paler toward the sky, long rows of windows between slim dark piers, a street level striped in two dark
//! glazes with metal fins, and a tall flat fin with level ribs across it for a crown. Shapes: steps that narrow into the fin; a
//! sheer tower under a square stepped top; round corners under a ribbed screen.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.6;
const FL: f64 = 3.7;
/// from pier to pier, half a pier, and how far it stands out
const PITCH: f64 = 6.1;
const PIER: f64 = 0.20;
const OUT: f64 = 0.13;
/// the glass of a floor: from, to, how far behind the wall
const SILL: f64 = 0.92;
const HEAD: f64 = 3.02;
const DEEP: f64 = 0.34;
/// the ribs of the crown: from one to the next, and how far they stand out
const STEP: f64 = 1.10;
const RIB: f64 = 0.46;
/// the glaze of the floors from the street up, deep to pale: up to which floor each goes
const TONES: [(&str, i32); 5] = [("Tile1", 5), ("Tile2", 11), ("Tile3", 18), ("Tile4", 27), ("Tile5", 999)];

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.30 - OUT, lot.d / 2.0 - 0.30 - OUT, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let base = if n >= 24 { 3 } else if n >= 6 { 2 } else { 1 };
    k.foot(base);
    // (a step of the player's own that stands on another goes on in the pale glaze)
    let up = if lot.raised { 14 } else { 0 };
    let curve = if lot.shape == 3 && slim > 9.0 { cl(slim * 0.13, 1.6, 4.6) } else { 0.0 };
    // the steps, each (floors, in from the ends, in from the broad sides): hardly any at the ends, so that the tower narrows into its fin
    let across = lot.w >= lot.d * 0.8;
    let (long, wide) = if across { (lot.w, lot.d) } else { (lot.d, lot.w) };
    let tall = k.z(n);
    let (a, b) = (cl(long * 0.038, 0.9, 2.2), cl(wide * 0.055, 0.8, 2.6));
    let part = |p: f64| ((n as f64 * p).round() as i32).max(2);
    let steps: Vec<(i32, f64, f64)> = if lot.step() || slim <= 11.0 || lot.under { vec![] } else if lot.shape == 1 {
        // (the last one is the neck under the fin)
        let neck = (2, a, cl(wide * 0.15, 1.6, 7.5));
        if n >= 42 { vec![(part(0.12), a, b), (part(0.075), a, b), neck] } else if n >= 24 { vec![(part(0.13), a, b), neck] } else if tall > slim * 2.0 && n >= 13 { vec![(part(0.14), a, b)] } else if n >= 9 { vec![(2, a, cl(wide * 0.12, 1.2, 5.5))] } else { vec![] }
    } else if lot.shape == 2 && n >= 9 && tall > slim * 1.3 { let i = cl(slim * 0.10, 1.2, 4.5); vec![(if n >= 20 && tall > slim * 2.0 { 2 } else { 1 }, i, i)] } else { vec![] };
    let most = steps.len();
    let main = n - steps.iter().map(|s| s.0).sum::<i32>();
    let (mut f0, mut q) = (0, [-hw, -hd, hw, hd]);
    for i in 0..=most {
        let f1 = if i == 0 { main } else { f0 + steps[i - 1].0 };
        let last = i == most;
        if i > 0 { let (_, l, w) = steps[i - 1]; let (x, y) = if across { (l, w) } else { (w, l) }; q = [q[0] + x, q[1] + y, q[2] - x, q[3] - y] }
        let ring = if curve > 0.0 { rounded(q, [curve; 4], k.m.pick(if n > 36 { 4 } else { 5 }, 3, 3)) } else { block(q, 0.0) };
        let ss = sides(&ring);
        let mut z = k.z(f0);
        if i == 0 { foot(&mut k, &ss, lot.ground, base); z = k.ledge(&ss, "Line", k.z(base) - 0.18, 0.0, &[[0.14, 0.16]]); }
        for s in &ss { skin(&mut k, s, z, f0.max(if i == 0 { base } else { 0 })..f1, up) }
        k.area(&ring, f1 - f0);
        let z = k.z(f1);
        if last { crown(&mut k, &ring, q, z, &lot, tone(f1 + up), across) } else { parapet(&mut k, &ring, z, 0.95, tone(f1 + up), true) }
        f0 = f1;
    }
    if k.info.trays.is_empty() { k.info.eaves = k.z(n) }
    k.info
}
fn tone(f: i32) -> &'static str { TONES.iter().find(|t| f < t.1).unwrap().0 }
/// a piece of a round corner
fn bend(s: &Side) -> bool { s.o[0].abs() > 0.02 && s.o[1].abs() > 0.02 }
/// The bays of a wall: how many, how wide, the plain wall at each end, and the sashes of each.
fn bays(s: &Side) -> (usize, f64, f64, usize) {
    if bend(s) { return (1, s.l, 0.0, 1) }
    let round = s.e[0] < 0.5;
    let e = if round { 0.10 } else { cl(s.l * 0.045, 0.55, 1.05) };
    let n = ((s.l - 2.0 * e) / PITCH).round().max(1.0) as usize;
    let b = (s.l - 2.0 * e) / n as f64;
    (n, b, e, (b / 1.5).round().max(1.0) as usize)
}
/// The same from afar, where the shade of sills and mullions is in the paint.
fn at_far(far: bool, i: i32) -> &'static str {
    let t = tone(i);
    if !far { return t }
    match t { "Tile1" => "Tile1F", "Tile2" => "Tile2F", "Tile3" => "Tile3F", "Tile4" => "Tile4F", _ => "Tile5F" }
}
/// Some floors: glass the whole length, the glazed bands before it, and the piers over both.
fn skin(k: &mut Kit, s: &Side, z0: f64, f: Range<i32>, up: i32) {
    if f.is_empty() { return }
    let (z1, far, near) = (k.z(f.end), k.m.l == 2, k.m.near());
    let (n, b, e, m) = bays(s);
    let back = if far { -0.07 } else { -DEEP };
    let one = b / m as f64;
    // (the sheet begins in the middle of a sash, so that the game's own thin lines fall behind the mullions)
    sheet(k, s, s.span(back), [z0, z1 - 0.2], back, one, e + one / 2.0);
    let all = s.span(0.0);
    let mut y = z0;
    for i in f.clone() {
        let (t, a, c) = (at_far(far, i + up), k.z(i) + SILL, k.z(i) + HEAD);
        k.quad(s, t, all, [y, a], 0.0);
        if !far { k.strip(s, t, None, back, 0.0, a, true) }
        if near {
            k.strip(s, t, None, back, 0.0, c, false);
            // the lip under the glass, and the joint between two courses of blocks
            if !bend(s) || k.lean == 0 { k.steps(&[*s], t, a - 0.17, 0.0, &[[0.17, 0.07]]); }
            if a - y > 1.2 && (!bend(s) || k.lean == 0) { k.quad(s, "Joint", all, [a - 0.86, a - 0.82], 0.004); if k.lean < 2 { k.quad(s, "Joint", all, [a - 1.42, a - 1.38], 0.004) } }
            // the frames: two rails and the one where the sashes meet; over it the thin bright line
            for (p, h) in [(a, 0.09), ((a + c) / 2.0 - 0.03, 0.07), (c - 0.09, 0.09)] { k.quad(s, "Frame", s.span(back + 0.07), [p, p + h], back + 0.07) }
            k.quad(s, "Line", s.span(back + 0.09), [c - 0.045, c], back + 0.09);
        }
        y = c;
    }
    k.quad(s, at_far(far, f.end - 1 + up), all, [y, z1], 0.0);
    // the solid corners, a glaze at a time
    if e > 0.0 { let mut i = f.start; while i < f.end {
        let t = at_far(far, i + up);
        let j = (i..f.end).find(|j| at_far(far, j + up) != t).unwrap_or(f.end);
        let z = [if i == f.start { z0 } else { k.z(i) }, k.z(j)];
        for u in [[all[0], e], [s.l - e, all[1]]] { k.quad(s, t, u, z, 0.006) }
        i = j;
    } }
    // the piers, and the slim mullions between the sashes
    let z = [z0, z1];
    if bend(s) || e < 0.2 {
        for u in if bend(s) { vec![0.0] } else { vec![0.0, s.l] } { if far { k.quad(s, "Frame", [u - 0.09, u + 0.09], z, back + 0.02) } else { k.bx(s, "Frame", [u - 0.07, u + 0.07], [back, -0.10], z, "bkt") } }
        if bend(s) { return }
    }
    for i in 0..=n {
        let u = e + b * i as f64;
        if e < 0.2 && (i == 0 || i == n) { continue }
        // (at a solid corner the pier closes the end of the glass)
        k.pier(s, "Pier", [u - PIER, u + PIER], [back, OUT], z, false);
    }
    if far { return }
    for i in 0..n { for j in 1..m { let u = e + b * i as f64 + one * j as f64; if near { k.bx(s, "Frame", [u - 0.055, u + 0.055], [back, back + 0.17], z, "bkt") } else { k.quad(s, "Frame", [u - 0.06, u + 0.06], z, back + 0.05) } } }
}
/// The glass of a wall as one sheet: a room to each floor and each sash, `mid` the middle of one of them.
fn sheet(k: &mut Kit, s: &Side, u: V2, z: V2, w: f64, pitch: f64, mid: f64) {
    // (`glazing` counts its rooms from where it starts, the middle of a sash: two sheets that meet there)
    let first = (mid + pitch * ((u[0] - mid) / pitch).ceil()).min(u[1]);
    if first - u[0] > 0.02 && u[1] - u[0] > pitch * 1.2 {
        // the bit before the first middle: the same sheet, told from a whole room farther on
        let (a, b) = (s.at(u[0], w, z[0]), s.at(first, w, z[0]));
        let room = 3.55;
        let f = |z: f64| if z < k.gh { z / k.gh } else { 1.0 + (z - k.gh) / k.fl } * room;
        let x = |v: f64| 0.8 + 1.6 * 40.0 + (v - first) * 1.6 / pitch;
        let top = room * (k.n + 5) as f64;
        k.m.quad_uv("Glass", a, b, s.at(first, w, z[1]), s.at(u[0], w, z[1]), [[x(u[0]), f(z[0])], [x(first), f(z[0])], [x(first), f(z[1])], [x(u[0]), f(z[1])]], [1.6 * 80.0, top]);
        k.glazing(s, "Glass", [first, u[1]], z, w, pitch);
    } else { k.glazing(s, "Glass", u, z, w, pitch) }
}
/// Level ribs of glazed blocks round a wall: `n` of them, `one` apart from `z0` up, the last one's head the top. They stand well
/// out of the dark wall behind them.
fn ribs(k: &mut Kit, ss: &[Side], z0: f64, n: usize, one: f64, out: f64) {
    if k.m.l == 2 { return }
    for i in 0..n {
        let z = z0 + one * i as f64 + one * 0.44;
        k.steps(ss, "Rib", z, 0.0, &[[one * 0.56, out]]);
    }
}
/// The edge of a step: the wall's own glaze, two ribs and a flat coping.
fn parapet(k: &mut Kit, ring: &[V2], z: f64, h: f64, t: &str, under: bool) {
    let ss = sides(ring);
    k.roof(ring, z, h, t, "Rib", "Roof", under);
    if h > 0.6 && k.m.mid() { ribs(k, &ss, z - 0.42, 2, (h + 0.36) / 2.0, 0.12) }
}
/// A block of the crown whose outermost face is `r`: a dark wall, `n` ribs before it, and a roof sunk behind the last of them.
fn mass(k: &mut Kit, r: [f64; 4], z0: f64, n: usize, one: f64) {
    let far = k.m.l == 2;
    let top = z0 + one * n as f64;
    let out = if far { 0.0 } else { RIB };
    let ring = block(grow(r, -out), 0.0);
    let ss = sides(&ring);
    let deep = 0.75;
    let rim = 0.30f64.min((r[2] - r[0]).min(r[3] - r[1]) * 0.12);
    for s in &ss {
        k.quad(s, if far { "CrownF" } else { "Dark" }, s.span(0.0), [z0, top], 0.0);
        // the rim, and its inner side down to the sunk roof
        k.strip(s, "Rib", None, -rim, 0.0, top, true);
        let i = s.span(-rim);
        k.m.quad("Dark", s.at(i[1], -rim, top - deep), s.at(i[0], -rim, top - deep), s.at(i[0], -rim, top), s.at(i[1], -rim, top));
    }
    ribs(k, &ss, z0, n, one, out);
    if far { for s in &ss { k.quad(s, "Rib", s.span(0.03), [top - one * 0.6, top], 0.03) } }
    // the solid corners the ribs die into
    if !far {
        let c = cl((r[2] - r[0]).min(r[3] - r[1]) * 0.17, 0.62, 1.25);
        let g = grow(r, 0.03);
        for (x, y) in [(g[0], g[1]), (g[2] - c, g[1]), (g[2] - c, g[3] - c), (g[0], g[3] - c)] { k.m.bx("Tile5", x, y, z0, x + c, y + c, top + 0.10, "b") }
    }
    let lid: Vec<V3> = block(grow(r, -out - rim), 0.0).iter().map(|p| at(*p, top - deep)).collect();
    k.m.poly("Lid", &lid);
}
/// The top. 1: a tall flat fin along the roof, stepped down at its two ends; 2: two square ribbed blocks; 3: a ribbed screen
/// two floors high round the roof.
fn crown(k: &mut Kit, ring: &[V2], q: [f64; 4], z: f64, lot: &Lot, t: &str, across: bool) {
    if lot.under { return parapet(k, ring, z, 1.05, t, false) }
    if lot.shape == 4 && !lot.raised && lot.floors < 9 { return parapet(k, ring, z, 0.95, t, false) }
    let slim = lot.w.min(lot.d);
    let (x, y) = ((q[2] - q[0]) / 2.0, (q[3] - q[1]) / 2.0);
    let (long, wide) = if across { (x, y) } else { (y, x) };
    // (a step of the player's own that stands on others is the top of a tower)
    let tall = if lot.raised { z.max(slim * 2.0) } else { z };
    let low = tall < slim * 2.0;
    // (shape 4 is the plain one of `Plain`: no steps; a leg beside a tower has the screen, the player's last step the fin)
    let flat = lot.shape == 3 || lot.shape == 4 && !lot.raised;
    if flat || x.min(y) < 3.0 || tall < slim * 1.15 {
        // the bright line, and over it the ribs with the roof free inside them
        let ss = sides(ring);
        let screen = flat && tall > slim * 1.15;
        let n = if !screen { 2 } else if low || slim < 14.0 { 4 } else { 7 };
        let h = STEP * n as f64;
        // (behind a high screen the roof lies on what the machines stand in, so that it is no deep well)
        let up = (h - 2.4).max(0.0);
        let wall = if k.m.l == 2 { "CrownF" } else { "Dark" };
        if up > 0.0 { for s in &ss { k.quad(s, wall, s.span(0.0), [z, z + up], 0.0) } }
        k.roof(ring, z + up, h - up - 0.13, wall, "Rib", "Roof", false);
        for s in &ss { k.quad(s, t, s.span(0.0), [z - 0.2, z + 0.02], 0.0) }
        if screen { k.ledge(&ss, "Line", z - 0.42, 0.0, &[[0.20, 0.22]]); }
        ribs(k, &ss, z, n, STEP, if curve_of(ring) { RIB * 0.8 } else { RIB });
        return;
    }
    parapet(k, ring, z, 0.95, t, true);
    let put = |k: &mut Kit, l: f64, w: f64, z0: f64, n: usize| {
        let (hx, hy) = if across { (l, w) } else { (w, l) };
        mass(k, [-hx, -hy, hx, hy], z0, n, STEP);
    };
    if lot.shape != 2 {
        // (half as high as the tower is broad; on a low one two floors at the most)
        let high = if low { 6.6 } else { cl(slim * 0.52, 5.4, 19.0).min(tall * 0.14).max(6.6) };
        let n = (high / STEP).round() as usize;
        let thick = cl((if across { lot.d } else { lot.w }) * 0.085, 0.95, 3.2).min(wide * 0.6);
        let less = (thick * 0.16).min(0.42);
        let ends: &[(f64, f64)] = if low || long < 11.0 { &[(0.93, 0.5), (0.75, 1.0)] } else { &[(0.96, 0.34), (0.85, 0.67), (0.71, 1.0)] };
        for (i, (l, h)) in ends.iter().enumerate() { put(k, long * l, thick - less * (ends.len() - 1 - i) as f64, z, ((n as f64 * h).round() as usize).max(2)) }
    } else {
        let s = x.min(y);
        let i = s * 0.24;
        if low { return put(k, long - i, wide - i, z, 5) }
        let n = (cl(slim * 0.24, 4.0, 10.0).min(tall * 0.08).max(4.0) / STEP).round() as usize;
        let m = ((n as f64 * 0.62).round() as usize).max(3);
        put(k, long - i, wide - i, z, n);
        put(k, long - i * 2.1, wide - i * 2.1, z + STEP * n as f64 - 0.75, m + 1);
    }
}
fn curve_of(ring: &[V2]) -> bool { ring.len() > 4 }
/// The street floors: walls in level stripes of two dark glazes with metal fins between them. 1: a lobby; 2: shops; 3:
/// showrooms two floors high.
fn foot(k: &mut Kit, ss: &[Side], ground: u8, base: i32) {
    let top = k.z(base) - 0.18;
    let two = ground == 3 && base > 1;
    let head = GH - 0.95;
    let w = 0.10;
    let win = Win { panes: Panes::Leaves(4), frame: "Metal", deep: 0.40, bar: 0.08, glass: "Lobby", ..WIN };
    for s in ss {
        if bend(s) { bow(k, s, top, ground); continue }
        let (n, b, e, _) = bays(s);
        let street = s.street();
        let half = 0.46;
        let open: Vec<V2> = (0..n).map(|i| [if i == 0 { e.max(0.5) + 0.2 } else { e + b * i as f64 + half }, if i + 1 == n { s.l - e.max(0.5) - 0.2 } else { e + b * (i + 1) as f64 - half }]).collect();
        let mid = if s.main() { n / 2 } else { usize::MAX };
        // the holes: the street's, then a row of windows to each floor over it
        let low = |i: usize| if !street { [1.3, head - 0.6] } else if i == mid || ground > 1 { [0.0, if two { GH + FL - 0.75 } else { head }] } else { [0.62, head] };
        let ups: Vec<V2> = (if two && street { 2 } else { 1 }..base).map(|f| [k.z(f) + 0.75, k.z(f) + 3.05]).collect();
        let holes: Vec<Hole> = open.iter().enumerate().flat_map(|(i, c)| { let l = low(i); let r = if street { *c } else { let m = (c[0] + c[1]) / 2.0; [m - 1.3f64.min(b * 0.35), m + 1.3f64.min(b * 0.35)] }; std::iter::once(hole(r, l[0], l[1])).chain(ups.iter().map(move |u| hole(r, u[0], u[1]))) }).collect();
        stripes(k, s, w, top, &holes);
        for (i, h) in holes.iter().enumerate() {
            let (bay, first) = (i / (1 + ups.len()), i % (1 + ups.len()) == 0);
            if !first || !street { k.win(s, h, w, "Glaze", &Win { panes: Panes::Leaves(((h.w() / 1.45).round() as u8).max(2)), ..win }); continue }
            if bay == mid { door(k, s, h, w); continue }
            match ground {
                1 => k.win(s, h, w, "Glaze", &win),
                2 => k.shop(s, h, w, "Glaze", &Shop { frame: "Metal", foot: "Glaze", board: "Board", awning: "", deep: 0.40, pane: 1.45, ..SHOP }, Some(if bay % 2 == 0 { 0.2 } else { 0.8 })),
                _ => {
                    k.shop(s, &hole(h.u, 0.0, GH - 0.5), w, "Glaze", &Shop { frame: "Metal", foot: "Glaze", board: "", deep: 0.40, pane: 1.45, ..SHOP }, Some(if bay % 2 == 0 { 0.2 } else { 0.8 }));
                    k.quad(s, "Glaze", h.u, [GH - 0.5, GH + 0.35], w - 0.25);
                    k.cheeks(s, "Glaze", h.u, [w - 0.45, w], [GH - 0.55, GH + 0.40]);
                    k.strip(s, "Glaze", Some(h.u), w - 0.25, w, GH - 0.5, true);
                    if k.m.mid() { k.strip(s, "Glaze", Some(h.u), w - 0.45, w - 0.25, GH + 0.35, true) }
                    k.win(s, &hole(h.u, GH + 0.35, h.z[1]), w, "Glaze", &Win { glass: "Shop", ..win });
                }
            }
        }
    }
}
/// The striped wall between the openings of the street floors.
fn stripes(k: &mut Kit, s: &Side, w: f64, top: f64, holes: &[Hole]) {
    if k.m.l == 2 { k.panel(s, "GlazeF", s.span(w), [0.0, top], w, holes); return }
    let n = (top / k.m.pick(0.62, 1.24, 1.0)).round() as usize;
    let one = top / n as f64;
    let mut cuts: Vec<f64> = (0..=n).map(|i| one * i as f64).collect();
    for h in holes { cuts.extend(h.z) }
    cuts.sort_by(f64::total_cmp);
    cuts.dedup_by(|a, b| (*a - *b).abs() < 1e-3);
    let all = s.span(w);
    for z in cuts.windows(2) {
        let c = (z[0] + z[1]) / 2.0;
        let i = (c / one) as usize;
        let mat = if k.m.l == 1 { "GlazeF" } else if i % 2 == 0 { "Glaze" } else { "Glaze2" };
        let mut x = all[0];
        let mut row: Vec<V2> = holes.iter().filter(|h| h.z[0] < c && h.z[1] > c).map(|h| h.u).collect();
        row.sort_by(|a, b| a[0].total_cmp(&b[0]));
        for h in row.iter().chain(&[[all[1], all[1]]]) { k.quad(s, mat, [x, h[0]], [z[0], z[1]], w); x = h[1] }
    }
    // the metal fins along the joints
    if !k.m.near() || !s.street() { return }
    for i in 1..n {
        let z = one * i as f64;
        let o = w + 0.07;
        let all = s.span(o);
        let mut row: Vec<V2> = holes.iter().filter(|h| h.z[0] < z + 0.04 && h.z[1] > z - 0.04).map(|h| h.u).collect();
        row.sort_by(|a, b| a[0].total_cmp(&b[0]));
        let mut x = all[0];
        for h in row.iter().chain(&[[all[1], all[1]]]) {
            k.quad(s, "Metal", [x, h[0]], [z - 0.03, z + 0.03], o);
            k.strip(s, "Metal", Some([x, h[0]]), w, o, z + 0.03, true);
            k.strip(s, "Metal", Some([x, h[0]]), w, o, z - 0.03, false);
            x = h[1];
        }
    }
}
/// The entrance: deep between striped jambs, under a flat canopy with ribs.
fn door(k: &mut Kit, s: &Side, h: &Hole, w: f64) {
    k.cheeks(s, "Glaze", h.u, [w - 0.08, w], h.z);
    k.strip(s, "Glaze", Some(h.u), w - 0.08, w, h.z[1], false);
    let c = h.mid();
    let half = (h.w() / 2.0).min(2.1);
    let d = hole([c - half, c + half], 0.0, h.z[1].min(GH - 0.95));
    if h.w() > d.w() + 0.02 { for u in [[h.u[0], d.u[0]], [d.u[1], h.u[1]]] { k.quad(s, "Glaze", u, h.z, w - 0.06) } }
    let tall = h.z[1] > GH + 1.0;
    let over = if tall { GH + 0.35 } else { h.z[1] };
    if over > d.z[1] + 0.02 { k.quad(s, "Glaze", d.u, [d.z[1], over], w - 0.06) }
    if tall { k.win(s, &hole(d.u, over, h.z[1]), w - 0.06, "Glaze", &Win { panes: Panes::Leaves(3), frame: "Metal", deep: 0.34, bar: 0.08, glass: "Shop", ..WIN }) }
    k.entrance(s, &d, w - 0.06, "Glaze2", &Entry { wide: 3.0, frame: "Bronze", cover: Cover::None, ..ENTRY });
    if !k.m.mid() { return }
    let (u, z) = ([d.u[0] - 0.55, d.u[1] + 0.55], (d.z[1] - 0.45).min(3.9));
    for (i, o) in [1.40, 1.48, 1.40].iter().enumerate() { k.bx(s, if i == 1 { "Line" } else { "Bronze" }, u, [w, w + o], [z + 0.13 * i as f64, z + 0.13 * (i + 1) as f64], if i == 0 { "kt" } else if i == 1 { "k" } else { "kb" }) }
    if k.m.near() { k.strip(s, "Glow", Some([u[0] + 0.3, u[1] - 0.3]), w + 0.2, w + 1.2, z - 0.006, false) }
}
/// A piece of the round corner at the street: one sheet of glass under the stripes.
fn bow(k: &mut Kit, s: &Side, top: f64, ground: u8) {
    let (w, far) = (0.10, k.m.l == 2);
    let (z0, z1) = (if ground == 1 { 0.62 } else { 0.5 }, GH - 0.95);
    let street = s.o[1] < 0.02 || s.o[0] > 0.9;
    if !street { return stripes(k, s, w, top, &[]) }
    let h = hole([0.0, s.l], z0, z1);
    stripes(k, s, w, top, &[h]);
    let back = w - 0.40;
    k.pane(s, if ground == 1 { "Lobby" } else { "Shop" }, [s.u0(back), s.u1(back)], [z0 - 0.1, z1 + 0.1], back, 0.0);
    k.strip(s, "Glaze", None, back, w, z0, true);
    k.strip(s, "Glaze", None, back, w, z1, false);
    for u in [0.0, s.l] { k.bx(s, "Glaze", [u - 0.06, u + 0.06], [back, w - 0.02], [z0, z1], if far { "bt" } else { "bkt" }) }
}

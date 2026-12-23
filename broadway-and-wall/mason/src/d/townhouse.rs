//! NEW TOWNHOUSES, after the row on State Street, Brooklyn, 2006: attached brick houses in three related tones, each with one
//! wide steel window and one narrow one to a floor, a stoop, a thin steel canopy, and a roof line that steps a little from
//! house to house. Shapes: flat brick fronts; a zinc top floor set back; steel bay windows two floors high.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot, Tray};

const GH: f64 = 4.3;
const FL: f64 = 3.3;
/// a window from the floor: its sill and its head
const SILL: f64 = 0.52;
const HEAD: f64 = 2.80;
/// how high the first floor lies behind a stoop
const UP: f64 = 0.96;

/// One house: its piece of the wall, its brick, how far its front stands out of the row, how much its parapet is higher than the
/// lowest, its wide window and its narrow one (over the door). `low`: the paint of its street level.
struct House { s: Side, brick: &'static str, low: &'static str, w: f64, up: f64, wide: V2, slim: V2, panes: Panes }
impl House {
    /// where its front begins and ends: at a street corner it goes on to the front round it, at a back it stops
    fn u(&self) -> V2 { let (s, w) = (&self.s, self.w); if s.main() { [0.0, s.u1(w)] } else { [s.u0(w), s.l] } }
}
/// The houses of a front. They are counted from the street corner, so that the corner house is one house on both its sides.
fn row(s: &Side, floors: i32) -> Vec<House> {
    let n = round_even(s.l / 6.4).max(1.0) as usize;
    let one = s.l / n as f64;
    let lead = strong(n);
    (0..n).map(|h| {
        let j = if s.main() { n - 1 - h } else { h };
        let (e, door) = (cl(one * 0.09, 0.40, 0.62), 1.15);
        let (wide, slim) = ([e, one - 2.0 * e - door], [one - e - door, one - e]);
        let first = j % 2 == 0;
        let brick = ["Brick", "Brown", "Brick", "Plum"][j % 4];
        House {
            s: s.part(one * h as f64, one * (h + 1) as f64),
            brick, low: if floors < 2 { brick } else { "Base" }, w: if first { 0.20 } else { 0.0 },
            up: [0.30, 0.0, 0.30, 0.12][j % 4] + if lead[h] { 0.45 } else { 0.0 },
            wide, slim, panes: if first { Panes::Tee(3) } else { Panes::Part(0.34) },
        }
    }).collect()
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(1);
    let (hw, hd, n) = (lot.w / 2.0, lot.d / 2.0, lot.floors as i32);
    let up = (lot.shape == 2 && n >= 2) as i32;
    let main = n - up;
    let i = if lot.ground == 1 { 1.15 } else { 0.35 };
    let b = [-hw + 0.2, -hd + i, hw - i, hd - 0.2];
    let ring = rect(b[0], b[1], b[2], b[3]);
    let roof = k.z(main);
    let win = Win { frame: "Metal", bar: 0.08, deep: 0.24, sill: "Sill", over: Over::Lintel("Sill", 0.24), ..WIN };
    for s in sides(&ring) {
        if !s.street() {
            let mut rows = k.rows(1, main, SILL + 0.2, HEAD);
            rows.insert(0, [1.1, 3.4]);
            k.grid(&s, &Grid { mat: "Rear", u: s.span(0.0), z: [0.0, roof], cols: &spread(s.l, 0.8, 3.2, 2.0), rows: &rows, win: &Win { panes: Panes::Leaves(2), over: Over::None, ..win }, ..GRID });
            parapet(&mut k, &s, "Rear", s.span(0.0), 0.0, roof, 0.62);
            continue;
        }
        for h in row(&s, main) {
            house(&mut k, &h, &lot, main, &win);
            parapet(&mut k, &h.s, h.brick, h.u(), h.w, roof, 0.62 + h.up);
        }
    }
    let p: Vec<V3> = ring.iter().map(|q| at(*q, roof)).collect();
    k.m.poly_uv("Roof", &p, &ring, [0.0; 2]);
    k.area(&ring, main);
    if up > 0 {
        let i = cl(lot.w.min(lot.d) * 0.11, 1.2, 2.0);
        attic(&mut k, [b[0] + i, b[1] + i, b[2] - i, b[3] - i], roof)
    } else { k.info.trays.push(Tray { x0: b[0] + 0.5, y0: b[1] + 0.5, x1: b[2] - 0.5, y1: b[3] - 0.5, z: roof + 0.02 }) }
    k.info
}
/// The brick over the roof, with a steel edge that stands out.
fn parapet(k: &mut Kit, s: &Side, brick: &str, u: V2, w: f64, z: f64, h: f64) {
    let (out, t) = (if brick == "Rear" { 0.06 } else { 0.42 }, z + h);
    k.bx(s, brick, u, [-0.30, w], [z, t], "b");
    k.bx(s, "Metal", s.span(w + out), [-0.36, w + out], [t, t + 0.26], "");
    if brick == "Rear" { return }
    let n = (s.l / 0.52).round().max(1.0) as usize;
    let at: Vec<f64> = (0..n).map(|i| (i as f64 + 0.5) * s.l / n as f64).collect();
    k.row(s, brick, &at, w, t - 0.72, [0.24, 0.72, 0.12]);
}
fn house(k: &mut Kit, h: &House, lot: &Lot, main: i32, win: &Win) {
    let (s, w, roof) = (&h.s, h.w, k.z(main));
    let mid = (h.wide[1] + h.slim[0]) / 2.0;
    let u = h.u();
    // a front that stands out of the row has its two sides
    if w > 0.0 {
        let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
        for (mat, z) in [(h.low, [0.0, GH]), (h.brick, [GH, roof])] {
            if u[0] == 0.0 { k.m.quad(mat, q(0.0, 0.0, z[0]), q(0.0, w, z[0]), q(0.0, w, z[1]), q(0.0, 0.0, z[1])) }
            if u[1] == s.l { k.m.quad(mat, q(s.l, w, z[0]), q(s.l, 0.0, z[0]), q(s.l, 0.0, z[1]), q(s.l, w, z[1])) }
        }
    }
    street(k, h, lot.ground);
    k.bx(s, "Sill", [if u[0] < 0.0 { u[0] - 0.10 } else { 0.0 }, if u[1] > s.l { u[1] + 0.10 } else { s.l }], [0.0, w + 0.10], [GH - 0.10, GH + 0.16], "kb");
    let bay = if lot.shape == 3 && main >= 2 { 1..main.min(3) } else { 0..0 };
    let rows = k.rows(1, main, SILL, HEAD);
    let open: Vec<V2> = (1..main).filter(|f| !bay.contains(f)).map(|f| rows[f as usize - 1]).collect();
    // (the houses that stand back have their windows in a frame of stone, the others under a lintel)
    let framed = Win { sill: "", over: Over::None, trim: "Sill", trim_w: 0.18, ..*win };
    let win = if w > 0.0 { win } else { &framed };
    let wide = Win { panes: h.panes, ..*win };
    k.grid(s, &Grid { mat: h.brick, u: [u[0], mid], z: [GH, roof], w, cols: &[h.wide], rows: &open, win: &wide, ..GRID });
    k.grid(s, &Grid { mat: h.brick, u: [mid, u[1]], z: [GH, roof], w, cols: &[h.slim], rows: &rows, win: &Win { panes: Panes::One, ..*win }, ..GRID });
    if w == 0.0 && k.m.mid() { for r in &rows { if bay.is_empty() || open.contains(r) { k.quad(s, "Sill", [h.wide[1] + 0.1, h.slim[0] - 0.1], [r[0] - 0.18, r[1] + 0.18], 0.028) } } }
    for r in &open { k.guard(s, [h.wide[0] + 0.05, h.wide[1] - 0.05], w - 0.16, r[0], "Metal") }
    if !bay.is_empty() { let z = [k.z(bay.start) + 0.05, k.z(bay.end) + 0.05]; steel_bay(k, h, z, &rows[..bay.len()]) }
}
/// A window of steel that stands out of the wall, one or two floors high.
fn steel_bay(k: &mut Kit, h: &House, z: V2, rows: &[V2]) {
    let s = h.s.out(h.w);
    let shift = -h.s.u0(h.w);
    let u = [h.wide[0] - 0.06 + shift, h.wide[1] + 0.06 + shift];
    let out = 0.72;
    for (i, b) in jut(&s, u, out, 0.0).iter().enumerate() {
        let win = Win { panes: if i == 1 { Panes::Leaves(3) } else { Panes::One }, frame: "Metal", bar: 0.07, deep: k.m.pick(0.10, 0.10, 0.04), ..WIN };
        let e = if i == 1 { 0.14 } else { 0.08 };
        k.grid(b, &Grid { mat: "Zinc", u: b.span(0.0), z, cols: &[[e, b.l - e]], rows, win: &win, ..GRID });
    }
    let p = [s.p(u[0], 0.0), s.p(u[0], out), s.p(u[1], out), s.p(u[1], 0.0)];
    let lid: Vec<V3> = p.iter().map(|q| at(*q, z[1])).collect();
    let foot: Vec<V3> = p.iter().rev().map(|q| at(*q, z[0])).collect();
    k.m.poly("Zinc", &lid);
    k.m.poly("Zinc", &foot);
}
/// The ground floor of a house: a stoop beside a planted front; a shop; a garage.
fn street(k: &mut Kit, h: &House, ground: u8) {
    let (s, w, u) = (&h.s, h.w, h.u());
    let c = (h.slim[0] + h.slim[1]) / 2.0;
    let (z0, z1) = if ground == 1 { (UP, UP + 2.62) } else { (0.0, 2.72) };
    let door = hole([h.slim[0], h.slim[1]], z0, z1);
    let front = match ground { 1 => hole(h.wide, UP + 0.45, UP + 2.62), 2 => hole([h.wide[0] - 0.1, h.wide[1] + 0.05], 0.0, 3.75), _ => hole(h.wide, 0.0, 2.55) };
    let mut holes = vec![front, door];
    if ground == 3 { holes.push(hole(h.wide, 2.95, 3.75)); }
    k.panel(s, h.low, u, [0.0, GH], w, &holes);
    // the door of the house: wood in a deep hole, glass over it, a lamp
    k.win(s, &door, w, h.low, &Win { panes: Panes::One, frame: "Metal", deep: 0.45, ..WIN });
    k.door(s, [door.u[0] + 0.08, door.u[1] - 0.08], z0, z0 + 2.15, w - 0.36, "Wood", "Shop", 1);
    if k.m.near() { k.lamps(s, &[h.slim[0] - 0.22], w, z0 + 1.7) }
    let steel = Win { panes: h.panes, frame: "Metal", bar: 0.08, deep: 0.24, sill: "Sill", ..WIN };
    match ground {
        1 => {
            k.win(s, &front, w, h.low, &steel);
            stoop(k, s, c, w);
            // a box of low green under the wide window
            k.bx(s, "Stone", [h.wide[0], h.wide[1] - 0.1], [w, 0.95], [0.0, 0.72], "kb");
            k.bx(s, "Hedge", [h.wide[0] + 0.1, h.wide[1] - 0.2], [w + 0.1, 0.85], [0.70, 1.12], "kb");
            k.bx(s, "Metal", [c - 0.98, c + 0.98], [w, w + 1.25], [z1 + 0.12, z1 + 0.26], "k");
        }
        2 => {
            k.shop(s, &front, w, h.low, &Shop { frame: "Metal", foot: "Metal", deep: 0.40, ..SHOP }, Some(0.82));
            k.bx(s, "Metal", [h.wide[0] - 0.2, h.slim[1] + 0.1], [w, w + 1.0], [3.80, 3.96], "k");
        }
        _ => {
            garage(k, s, &front, w, h.low);
            k.win(s, &holes[2], w, h.low, &Win { sill: "", ..steel });
            k.bx(s, "Metal", [h.wide[0] - 0.12, h.slim[1] + 0.12], [w, w + 0.85], [2.72, 2.90], "k");
        }
    }
}
fn garage(k: &mut Kit, s: &Side, h: &Hole, w: f64, wall: &str) {
    let back = w - 0.30;
    let q = |u: f64, o: f64, z: f64| s.at(u, o, z);
    let ([a, b], top) = (h.u, h.z[1]);
    if k.m.mid() {
        k.m.quad(wall, q(a, w, 0.0), q(a, back, 0.0), q(a, back, top), q(a, w, top));
        k.m.quad(wall, q(b, back, 0.0), q(b, w, 0.0), q(b, w, top), q(b, back, top));
        k.m.quad(wall, q(a, back, top), q(b, back, top), q(b, w, top), q(a, w, top));
    }
    k.quad(s, "Wood", [a, b], [0.0, top], back);
    if k.m.near() { for i in 1..5 { let z = top * i as f64 / 5.0; k.quad(s, "Metal", [a, b], [z - 0.02, z + 0.02], back + 0.01) } }
}
/// Steps up to a door between two steel rails.
fn stoop(k: &mut Kit, s: &Side, c: f64, w: f64) {
    let (u, land, out) = ([c - 0.72, c + 0.72], w + 0.75, w + 1.85);
    let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
    if k.m.near() {
        let n = 5;
        for i in 0..n { k.bx(s, "Stone", u, [w, land + (out - land) * (n - 1 - i) as f64 / (n - 1) as f64], [UP * i as f64 / n as f64, UP * (i + 1) as f64 / n as f64], "kb") }
    } else {
        k.m.quad("Stone", q(u[0], out + 0.2, 0.0), q(u[1], out + 0.2, 0.0), q(u[1], land, UP), q(u[0], land, UP));
        if k.m.l == 2 { return }
        k.strip(s, "Stone", Some(u), w, land, UP, true);
        k.m.poly("Stone", &[q(u[0], w, 0.0), q(u[0], out + 0.2, 0.0), q(u[0], land, UP), q(u[0], w, UP)]);
        k.m.poly("Stone", &[q(u[1], out + 0.2, 0.0), q(u[1], w, 0.0), q(u[1], w, UP), q(u[1], land, UP)]);
    }
    for x in [u[0] + 0.04, u[1] - 0.04] {
        let p = [q(x, w + 0.05, UP), q(x, land, UP), q(x, out + 0.05, 0.1)];
        if s.main() { k.rail(&[p[2], p[1], p[0]], 0.92, "Metal") } else { k.rail(&p, 0.92, "Metal") }
    }
}
/// The top floor in zinc, set back behind a terrace.
fn attic(k: &mut Kit, b: [f64; 4], z: f64) {
    let ring = rect(b[0], b[1], b[2], b[3]);
    let ss = sides(&ring);
    let top = z + FL;
    for s in &ss {
        let cols = spread(s.l, 0.5, 6.4, 3.9);
        k.grid(s, &Grid { mat: "Zinc", u: s.span(0.0), z: [z, top], cols: &cols, rows: &[[z + 0.12, z + 2.7]], win: &Win { panes: Panes::Leaves(4), frame: "Metal", deep: 0.18, ..WIN }, ..GRID });
        if k.m.near() { let n = (s.l / 0.6).round() as usize; for i in 1..n { let u = s.l * i as f64 / n as f64; if cols.iter().all(|c| u < c[0] - 0.05 || u > c[1] + 0.05) { k.bx(s, "Zinc", [u - 0.025, u + 0.025], [0.0, 0.05], [z, top], "kbt") } } }
    }
    k.steps(&ss, "Metal", top, 0.0, &[[0.22, 0.55]]);
    k.roof(&ring, top, 0.36, "Zinc", "Metal", "Roof", false);
    k.area(&ring, 1);
}

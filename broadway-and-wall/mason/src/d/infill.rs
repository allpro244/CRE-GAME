//! BRICK INFILL APARTMENTS, after the new blocks of Fourth Avenue, Brooklyn, 2010s: a plain brick grid, two floors to each
//! opening, tall black windows with metal panels between them. Shapes: one even block; a metal penthouse set back; a glazed corner.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 4.4;
const FL: f64 = 3.3;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(1);
    let (hw, hd, n) = (lot.w / 2.0 - 0.2, lot.d / 2.0 - 0.2, lot.floors as i32);
    let up = if lot.shape == 2 && n >= 4 { if n >= 9 { 2 } else { 1 } } else { 0 };
    let main = n - up;
    let ring = block([-hw, -hd, hw, hd], 0.0);
    let ss = sides(&ring);

    let shop = Shop { frame: "Metal", foot: "Metal", awning: if lot.ground == 3 { "Awning" } else { "" }, ..SHOP };
    let door = Entry { wide: 2.8, head: 0.8, frame: "Metal", cover: Cover::Metal("Metal"), ..ENTRY };
    let low = Win { panes: Panes::Part(0.66), frame: "Metal", deep: 0.28, ..WIN };
    let street = Street { wall: "Base", bay: if lot.ground == 1 { 0.0 } else { 5.4 }, pier: 0.7, end: 0.7, head: 0.5, shop: &shop, entry: door, win: &low, win_wide: 2.5, back: PITCH, sill: 0.7, ..STREET };
    k.street(&ss, &street, GH, 0.0);
    if lot.ground == 2 { for s in &ss { if s.street() { k.marquee(s, [0.4, s.l - 0.4], 0.0, GH - 0.30, 1.1, 0.22, "Metal") } } }
    let z = k.steps(&ss, "Sill", GH, 0.0, &[[0.30, 0.14], [0.12, 0.26]]);

    for s in &ss {
        let glazed = lot.shape == 3 && s.street() && s.l > 9.0;
        // the glazed corner: metal and glass over the last bay of both streets
        let end = if s.main() { [0.0, s.l - CORNER] } else { [CORNER, s.l] };
        let u = if glazed { end } else { [0.0, s.l] };
        let part = s.part(u[0], u[1]);
        let mut f = 1;
        while f < main {
            // two floors to an opening; three where one would be left over
            let g = if main - f == 3 { 3 } else { 2.min(main - f) };
            let (z0, z1) = (if f == 1 { z } else { k.z(f) }, k.z(f + g));
            let cols = spread(part.l, 0.75, PITCH, 2.55);
            let win = Win { panes: Panes::Part(if f % 4 == 1 { 0.34 } else { 0.66 }), frame: "Metal", deep: 0.42, ..WIN };
            let rows: Vec<V2> = (f..f + g).map(|i| [k.z(i) + if i == f { 0.42 } else { 0.10 }, k.z(i) + 2.86]).collect();
            k.grid(&part, &Grid { u: part.span(0.0), z: [z0, z1], cols: &cols, rows: &rows, win: &win, apron: "Metal", ..GRID });
            if s.street() {
                for c in &cols { k.guard(&part, [c[0] + 0.04, c[1] - 0.04], -0.12, rows[g as usize - 1][0], "Metal") }
                // a course of bricks on end under each pair
                k.quad(&part, "Sill", part.span(0.0), [z0 + 0.02, z0 + 0.24], 0.02);
            }
            f += g;
        }
        if glazed { corner(&mut k, s, if s.main() { [s.l - CORNER, s.l] } else { [0.0, CORNER] }, z, main) }
    }
    let roof = k.z(main);
    k.steps(&ss, "Wall", roof - 0.02, 0.0, &[[0.16, 0.08], [0.16, 0.16], [0.40, 0.24]]);
    let top = k.steps(&ss, "Sill", roof + 0.68, 0.0, &[[0.14, 0.30], [0.20, 0.42]]);
    k.roof(&ring, roof, top - roof + 0.02, "Wall", "Metal", "Roof", up > 0);
    k.area(&ring, main);
    if up > 0 {
        let i = (lot.w.min(lot.d) * 0.13).clamp(1.4, 2.6);
        let r = block([-hw + i, -hd + i, hw - i, hd - i], 0.0);
        let ss = sides(&r);
        let (z0, z1) = (roof, k.z(n));
        for s in &ss {
            let cols = spread(s.l, 0.7, 3.4, 2.5);
            k.grid(s, &Grid { mat: "Zinc", u: s.span(0.0), z: [z0, z1], cols: &cols, rows: &k.rows(main, n, 0.12, 2.75), win: &Win { panes: Panes::Leaves(2), frame: "Metal", deep: 0.18, ..WIN }, ..GRID });
            // standing seams
            if k.m.near() { let at: Vec<f64> = cols.windows(2).map(|c| (c[0][1] + c[1][0]) / 2.0).collect(); for u in at { k.bx(s, "Zinc", [u - 0.03, u + 0.03], [0.0, 0.06], [z0, z1], "kbt") } }
        }
        k.steps(&ss, "Metal", z1, 0.0, &[[0.20, 0.45]]);
        k.roof(&r, z1, 0.40, "Zinc", "Metal", "Roof", false);
        k.area(&r, up);
    }
    k.info
}
const PITCH: f64 = 3.75;
const CORNER: f64 = 4.2;
/// The corner bay in metal and glass, with a balcony on every floor.
fn corner(k: &mut Kit, s: &Side, u: V2, z: f64, n: i32) {
    let end = if s.main() { [u[0], s.u1(0.0)] } else { [s.u0(0.0), u[1]] };
    let c = if s.main() { [u[0] + 0.25, s.l - 0.12] } else { [0.12, u[1] - 0.25] };
    let win = Win { panes: Panes::Leaves(3), frame: "Metal", deep: 0.16, ..WIN };
    let rows = k.rows(1, n, 0.45, 3.0);
    let top = k.z(n);
    k.grid(s, &Grid { mat: "Metal", u: end, z: [z, top], w: 0.0, cols: &[c], rows: &rows, win: &win, ..GRID });
    if s.main() { for f in 2..n { let y = k.z(f); k.balcony(s, [u[0] + 0.3, s.l - 0.25], 0.0, y + 0.1, 1.2, "Metal", "glass", "Metal") } }
}

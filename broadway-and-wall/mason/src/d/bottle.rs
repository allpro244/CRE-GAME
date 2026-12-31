//! BOTTLE GLASS LOFTS, after the loft house on Bond Street, 2007: large windows in a frame of thick, rounded, bottle-green
//! glass, like a cast-iron front in another stuff. Shapes: the full block; a set-back top; a cut street corner.
use crate::curtain::*;
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const BAY: f64 = 2.75;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, 4.8, 3.7);
    let (slim, n) = (lot.w.min(lot.d), lot.floors as i32);
    let c = if lot.shape == 3 { cut((slim * 0.17).clamp(2.0, 4.0)) } else { Corner::default() };
    let ts = tiers(&lot, 0.45, c, if lot.shape == 2 { back(&lot) } else { 0.0 }, BAY);
    foot(&mut k, &ts[0].ring, c, &Foot { bay: BAY * 1.7, pier: 0.5, head: 0.6, ..FOOT }, lot.ground, 1, 0.10);
    let last = ts.len() - 1;
    for (i, t) in ts.iter().enumerate() {
        let fs = fronts(&t.ring, BAY, false);
        let f = [t.f[0].max(1), t.f[1]];
        for f1 in &fs { frame(&mut k, f1, f) }
        let (z, high) = (k.z(t.f[1]), if i == last { if n > 7 { 1.7 } else { 1.3 } } else { 1.15 });
        k.roof(&t.ring, z, high, "Panel", "Cap", "Roof", i < last);
        let ss: Vec<Side> = fs.iter().map(|f| f.s).collect();
        let far = k.m.l == 2;
        k.steps(&ss, "Bottle", z, 0.0, if far { &[[0.40, 0.08]] } else { &[[0.18, 0.20], [0.22, 0.32]] });
        k.area(&t.ring, t.f[1] - t.f[0]);
    }
    k.info
}
/// The frame of thick glass and the windows in it: two tall leaves with a low light under them, set well back.
fn frame(k: &mut Kit, f: &Front, [f0, f1]: [i32; 2]) {
    if f1 <= f0 { return }
    let (s, post, rail) = (f.s, 0.23, 0.36);
    let z = [k.z(f0), k.z(f1)];
    let end = |i: usize| if i == 0 || i == f.n { post + 0.12 } else { post };
    let cols: Vec<V2> = (0..f.n).map(|i| [f.u(i) + end(i), f.u(i + 1) - end(i + 1)]).collect();
    let rows = k.rows(f0, f1, 0.52, 3.38);
    let win = Win { panes: Panes::Leaves(2), deep: k.m.pick(0.30, 0.30, 0.10), frame: "Frame", bar: 0.065, jamb: "Cap", sill: "Cap", ..WIN };
    k.grid(&s, &Grid { mat: "Panel", u: s.span(0.0), z, w: 0.0, cols: &cols, rows: &rows, win: &win, ..GRID });
    // (from further off a window is a sheet alone: the last ones by a corner get a side, or one looks out behind the corner)
    if !k.m.near() { let (a, b, d) = (cols[0][0], cols[f.n - 1][1], -win.deep - 0.02); for (u, o) in [(a, [0.0, d]), (b, [d, 0.0])] { k.m.quad("Cap", s.at(u, o[0], z[0]), s.at(u, o[1], z[0]), s.at(u, o[1], z[1]), s.at(u, o[0], z[1])) } }
    // the thick glass: uprights the whole height, a rail at each floor, each with a rounder face before it
    for i in 0..=f.n {
        let (u, e) = (f.u(i), end(i));
        let u = if i == 0 { [s.u0(0.13), e - 0.05] } else if i == f.n { [s.l - e + 0.05, s.u1(0.13)] } else { [u - e + 0.05, u + e - 0.05] };
        upright(k, &s, u, z, 0.13);
    }
    for i in f0..f1 { let y = k.z(i); bar(k, &s, [y + 0.12 - if i == f0 { 0.12 } else { 0.0 }, y + 0.12 + rail - 0.02], 0.09) }
}
/// an upright of thick glass
fn upright(k: &mut Kit, s: &Side, u: V2, z: V2, out: f64) {
    if k.m.l == 2 { k.quad(s, "Bottle", [u[0].max(s.u0(FLAT)), u[1].min(s.u1(FLAT))], z, FLAT); return }
    k.bx(s, "Bottle", u, [0.0, out], z, "kbt");
    let e = (u[1] - u[0]) * 0.2;
    if k.m.near() { let v = [if u[0] < 0.0 { s.u0(out + 0.07) } else { u[0] + e }, if u[1] > s.l { s.u1(out + 0.07) } else { u[1] - e }]; k.bx(s, "BottleLit", v, [out, out + 0.07], z, "kbt") }
}
/// a rail of it at a floor
fn bar(k: &mut Kit, s: &Side, z: V2, out: f64) {
    if k.m.l == 2 { k.quad(s, "Bottle", s.span(FLAT - 0.01), z, FLAT - 0.01); return }
    k.steps(&[*s], "Bottle", z[0], 0.0, &[[z[1] - z[0], out]]);
}

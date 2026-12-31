//! TENEMENT, after the walk-ups of the Lower East Side, 1890s: five or six floors of brick with stone lintels, iron fire escapes
//! down the front, shops below and a pressed metal cornice. Shapes: one house after another behind one front; pediments in
//! the cornice; bay windows of pressed metal, painted like the brick.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 4.1;
const FL: f64 = 3.3;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(1);
    let (hw, hd, n) = (lot.w / 2.0 - 0.45, lot.d / 2.0 - 0.45, lot.floors as i32);
    let ring = block([-hw, -hd, hw, hd], 0.0);
    let ss = sides(&ring);
    let shop = Shop { frame: "Iron", foot: "Foot", board: "Board", awning: if lot.ground == 2 { "Awning" } else { "" }, deep: 0.45, ..SHOP };
    let round = lot.ground == 3;
    let door = Entry { wide: 1.6, head: 0.9, ..ENTRY };
    let back = Win { sill: "Stone", ..WIN };
    let street = Street { wall: if round { "Stone" } else { "Iron" }, bay: 4.2, pier: if round { 0.7 } else { 0.35 }, end: 0.35, head: 0.35, arch: if round { 0.25 } else { 0.0 }, shop: &shop, entry: door, win: &back, back: PITCH, win_wide: 1.2, ..STREET };
    k.street(&ss, &street, GH, 0.0);
    let z = k.steps(&ss, "Metal", GH, 0.0, &[[0.16, 0.16], [0.14, 0.34], [0.10, 0.42]]);
    let roof = k.z(n);
    for s in &ss {
        let rows = k.rows(1, n, 0.75, 2.62);
        if !s.street() {
            k.grid(s, &Grid { mat: "Rear", u: s.span(0.0), z: [z, roof], cols: &spread(s.l, 0.8, PITCH * 1.3, 1.1), rows: &rows, win: &back, ..GRID });
            continue;
        }
        // a front is so many houses of four or five windows
        let houses = round_even(s.l / 7.6).max(1.0) as usize;
        let one = s.l / houses as f64;
        for h in 0..houses {
            let part = s.part(one * h as f64, one * (h + 1) as f64);
            let end = 0.45;
            let cols = spread(part.l, end, 1.75, 1.08);
            let c = cols.len();
            let win = Win { sill: "Stone", trim: if lot.shape == 2 { "Stone" } else { "" }, trim_w: 0.16, over: if lot.shape == 2 { Over::Hood("Stone") } else { Over::Key("Stone", 0.30) }, deep: 0.18, ..WIN };
            // bay windows take two windows each; what is left stays in the wall
            let bays = lot.shape == 3 && part.l > 6.0;
            let bow = [cols[0][0] - 0.12, cols[1.min(c - 1)][1] + 0.12];
            let flat: Vec<V2> = if bays { cols.iter().copied().filter(|q| q[0] > bow[1]).collect() } else { cols.clone() };
            k.grid(&part, &Grid { u: part.span(0.0), z: [z, roof], cols: &flat, rows: &rows, win: &win, ..GRID });
            if bays { bay(&mut k, &part, bow, [z + 0.35, roof - 0.75], &rows, &win) }
            // a flat pier of the same brick between two houses
            if h > 0 { k.pier(&part, "Wall", [-0.16, 0.16], [0.0, 0.10], [z, roof], false) }
            if h % 2 == 0 || part.l > 6.5 {
                let i = if bays { flat.len().saturating_sub(2) } else { c / 2 - (c > 1) as usize };
                let q = if bays { &flat } else { &cols };
                if q.len() >= 2 { let u = [q[i][0] - 0.25, q[(i + 1).min(q.len() - 1)][1] + 0.25]; let zs: Vec<f64> = (1..n).map(|f| k.z(f) + 0.62).collect(); k.fire_escape(&part, u, 0.0, &zs, "Iron") }
            }
        }
    }
    // the cornice of pressed metal: brackets, and a pediment to every second house
    let t = k.steps(&ss, "Metal", roof - 0.45, 0.0, &[[0.25, 0.08], [0.55, 0.16]]);
    for s in &ss {
        if !s.street() { continue }
        let q = (s.l / 1.25).round() as usize;
        let at: Vec<f64> = (0..=q).map(|i| cl(i as f64 * s.l / q as f64, 0.12, s.l - 0.12)).collect();
        k.row(s, "Metal", &at, 0.14, t - 0.35, [0.22, 0.75, 0.50]);
    }
    let top = k.steps(&ss, "Metal", t + 0.40, 0.0, &[[0.16, 0.74], [0.20, 0.92], [0.12, 1.0]]);
    if lot.shape == 2 { for s in ss.iter().filter(|s| s.street()) { let houses = round_even(s.l / 7.6).max(1.0) as usize; let one = s.l / houses as f64; for h in (0..houses).step_by(2) { pediment(&mut k, s, one * (h as f64 + 0.5), one * 0.30, top) } } }
    k.roof(&ring, roof, top - roof + 0.35, "Rear", "Stone", "Roof", false);
    k.area(&ring, n);
    k.info
}
const PITCH: f64 = 2.3;
/// A bay window up the front: the paint of the wall, the cornice's only on its cap.
fn bay(k: &mut Kit, s: &Side, u: V2, z: V2, rows: &[V2], win: &Win) {
    let (out, slant) = (0.85, 0.55);
    for (i, b) in jut(s, u, out, slant).iter().enumerate() {
        let cols: Vec<V2> = if i == 1 { split(&[[0.16, b.l - 0.16]], 2, 0.22) } else { vec![[0.14, b.l - 0.14]] };
        k.grid(b, &Grid { mat: "Bay", u: b.span(0.0), z, cols: &cols, rows, win: &Win { over: Over::None, trim: "", sill: "", deep: 0.10, ..*win }, apron: "Panel", ..GRID });
    }
    let p = [s.p(u[0], 0.0), s.p(u[0] + slant, out), s.p(u[1] - slant, out), s.p(u[1], 0.0)];
    let lid: Vec<V3> = p.iter().map(|q| at(*q, z[1])).collect();
    k.m.poly("Metal", &lid);
    if k.m.mid() { for b in jut(s, u, out, slant) { k.quad(&b, "Metal", b.span(0.06), [z[1] - 0.22, z[1]], 0.06); k.strip(&b, "Metal", None, 0.0, 0.06, z[1], true); k.strip(&b, "Metal", None, 0.0, 0.06, z[1] - 0.22, false) } }
    let foot: Vec<V3> = p.iter().rev().map(|q| at(*q, z[0])).collect();
    k.m.poly("Bay", &foot);
}
fn pediment(k: &mut Kit, s: &Side, u: f64, half: f64, z: f64) {
    let h = half * 0.45;
    let (w, b) = (0.80, 0.0);
    let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
    k.m.poly("Metal", &[q(u - half, w, z), q(u + half, w, z), q(u, w, z + h)]);
    k.m.quad("Metal", q(u - half, b, z), q(u - half, w, z), q(u, w, z + h), q(u, b, z + h));
    k.m.quad("Metal", q(u + half, w, z), q(u + half, b, z), q(u, b, z + h), q(u, w, z + h));
    k.m.poly("Metal", &[q(u + half, b, z), q(u - half, b, z), q(u, b, z + h)]);
}

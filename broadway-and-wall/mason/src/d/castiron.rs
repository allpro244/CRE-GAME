//! CAST IRON STORE, after 72 to 76 Greene Street, "the King of Greene Street", New York, 1873: a painted iron front of round
//! columns with a wide window between each two, a small cornice at every floor and a great one on brackets; brick behind.
//! Shapes: a pediment over the middle; round-headed windows under a flat cornice; a slate mansard with dormers.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 4.9;
const FL: f64 = 4.0;
/// from one column to the next, the window between them, and the rusticated iron piers at the ends of a front
const PITCH: f64 = 2.45;
const WIDE: f64 = 1.78;
const END: f64 = 0.72;
const PROUD: f64 = 0.50;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(1);
    let (hw, hd, n) = (lot.w / 2.0 - 0.62, lot.d / 2.0 - 0.62, lot.floors as i32);
    let up = (lot.shape == 3 && n >= 3) as i32;
    let main = n - up;
    let r = [-hw, -hd, hw, hd];
    let ring = block(r, 0.0);
    let ss = sides(&ring);
    let roof = k.z(main);
    // the back: plain brick
    let low = [vec![[1.3, 3.5]], k.rows(1, main, 0.9, 2.9)].concat();
    for s in ss.iter().filter(|s| !s.street()) {
        let win = Win { sill: "Stone", over: Over::Lintel("Stone", 0.2), ..WIN };
        k.windows(s, &Grid { mat: "Rear", u: s.span(0.0), z: [0.0, roof], cols: &spread(s.l, 1.0, 3.3, 1.25), rows: &low, win: &win, ..GRID });
    }
    for s in ss.iter().filter(|s| s.street()) {
        let p = Side { e: [0.0; 2], ..s.part(END, s.l - END) };
        street(&mut k, s, &p, lot.ground);
        for f in 1..main { floor(&mut k, &p, f, main, lot.shape) }
        // the piers at both ends, the one at the street corner round it
        for (i, u) in [[0.0, END], [s.l - END, s.l + if s.main() { PROUD } else { 0.0 }]].into_iter().enumerate() { if i == 1 || s.main() || s.e[0] < 0.5 || !s.main() { pier(&mut k, s, u, roof) } }
    }
    let top = cornice(&mut k, &ss, roof, lot.shape == 3);
    k.area(&ring, main);
    if up > 0 {
        // the slate roof and its dormers, one over every other window
        k.roof(&ring, roof, top - roof + 0.10, "Front", "Front", "Roof", true);
        let (z, high) = (top - 0.05, FL - 0.75);
        let run = (lot.w.min(lot.d) * 0.12).clamp(0.9, 1.5);
        let r = grow(r, -0.42);
        let deck = k.hip(r, z, 0.0, run, high, "Slate", "", 1.0);
        for s in sides(&block(r, 0.0)) {
            let n = round_even((s.l - 1.6) / (2.0 * PITCH)).max(1.0) as usize;
            let b = (s.l - 1.2) / n as f64;
            for i in 0..n { k.dormer(&s, 0.6 + (i as f64 + 0.5) * b, z, high / run, 0.10, 0.80, 1.75, "Front", "Metal") }
        }
        let ring = block(deck, 0.0);
        k.ledge(&sides(&ring), "Front", z + high, 0.0, &[[0.16, 0.10], [0.18, 0.20]]);
        k.roof(&ring, z + high, 0.40, "Front", "Front", "Roof", false);
        if k.m.near() { let p: Vec<V3> = (0..=4).map(|i| { let q = ring[i % 4]; [q[0] * 0.995, q[1] * 0.995, z + high + 0.5] }).collect(); k.rail(&p, 0.55, "Iron") }
        k.area(&ring, up);
        return k.info;
    }
    k.roof(&ring, roof, top - roof + 0.55, "Front", "Front", "Roof", false);
    if lot.shape == 1 {
        for s in ss.iter().filter(|s| s.street() && s.l > 8.0) {
            let half = (s.l * 0.22).min(4.4);
            let c = s.l / 2.0;
            k.gable(s, "Front", "Front", top, &[[c - half, top + 0.35], [c, top + 0.35 + half * 0.36], [c + half, top + 0.35]], [-0.30, 0.42]);
            if k.m.near() { disc(&mut k, s, [c, top + 0.32 + half * 0.13], half * 0.13, 0.45, "Shade") }
            // urns at the ends of the front
            if k.m.mid() { for u in [END / 2.0, s.l - END / 2.0] { let p = s.p(u, 0.0); k.m.bx("Front", p[0] - 0.24, p[1] - 0.24, top + 0.5, p[0] + 0.24, p[1] + 0.24, top + 0.95, "b"); k.m.loft("Front", &ngon(p[0], p[1], 0.12, 6, 0.0), &ngon(p[0], p[1], 0.27, 6, 0.0), top + 0.95, top + 1.35); k.m.prism("Front", &ngon(p[0], p[1], 0.27, 6, 0.0), top + 1.35, top + 1.5, Some("Front"), None) } }
        }
    }
    k.info
}
fn disc(k: &mut Kit, s: &Side, c: V2, r: f64, w: f64, mat: &str) {
    let p: Vec<V3> = (0..12).map(|i| { let a = std::f64::consts::TAU * i as f64 / 12.0; s.at(c[0] + a.cos() * r, w, c[1] + a.sin() * r) }).collect();
    k.m.poly(mat, &p)
}
/// One of the solid piers: blocks of iron made to look like stone.
fn pier(k: &mut Kit, s: &Side, u: V2, top: f64) {
    k.bx(s, "Front", u, [0.0, PROUD], [0.0, top], "bkt");
    if !k.m.near() { return }
    let h = 0.62;
    for i in 0..(top / h) as i32 { let z = i as f64 * h; let past = s.main() && u[1] > s.l;
        k.bx(s, "Front", [u[0], u[1] + if past { 0.05 } else { 0.0 }], [PROUD, PROUD + 0.05], [z + 0.05, z + h - 0.03], if past { "" } else { "k" }) }
}
/// The columns of a front: one between each two windows, and half ones at its ends.
fn columns(k: &mut Kit, s: &Side, cols: &[V2], z: V2) {
    let mut at: Vec<f64> = vec![cols[0][0] - 0.24];
    at.extend(cols.windows(2).map(|c| (c[0][1] + c[1][0]) / 2.0));
    at.push(cols[cols.len() - 1][1] + 0.24);
    for u in at {
        if k.m.l == 2 { k.quad(s, "Lit", [u - 0.17, u + 0.17], z, 0.06); continue }
        k.post("Front", s.p(u, 0.24), 0.165, z);
    }
}
/// An upper floor: windows between columns on pedestals, under a cornice of its own.
fn floor(k: &mut Kit, s: &Side, f: i32, main: i32, shape: u8) {
    let (z0, z1) = (k.z(f), k.z(f + 1));
    let cols = spread(s.l, 0.0, PITCH, WIDE);
    let win = Win { panes: Panes::Sash(1, 1), frame: "Frame", deep: k.m.pick(0.24, 0.24, 0.05), bar: 0.075, over: Over::None, ..WIN };
    let head = z1 - 0.82;
    let g = Grid { mat: "Front", u: [0.0, s.l], z: [z0, z1], cols: &cols, rows: &[[z0 + 0.55, head]], win: &win, ..GRID };
    k.arches(s, &g, match shape { 2 => 0.5, 1 => 0.13, _ => 0.0 });
    // (a ring round the round heads)
    if shape == 2 && k.m.mid() { for c in &cols { let h = Hole { u: *c, z: [z0 + 0.55, head], arch: WIDE / 2.0 }; ring(k, s, &h) } }
    columns(k, s, &cols, [z0 + 0.55, z1 - 0.70]);
    // pedestals under the columns on one ledge
    if k.m.near() {
        k.bx(s, "Front", [0.0, s.l], [0.0, 0.10], [z0 + 0.43, z0 + 0.55], "kblr");
        for c in &cols { k.quad(s, "Shade", [c[0] + 0.14, c[1] - 0.14], [z0 + 0.12, z0 + 0.36], 0.012) }
    }
    if f + 1 < main { k.ledge(&[*s], "Front", z1 - 0.72, 0.0, &[[0.22, 0.30], [0.10, 0.38], [0.20, 0.34], [0.12, 0.44], [0.10, 0.56]]); }
    else { k.ledge(&[*s], "Front", z1 - 0.72, 0.0, &[[0.22, 0.30], [0.10, 0.38]]); }
}
fn ring(k: &mut Kit, s: &Side, h: &Hole) {
    let (c, r, y) = (h.mid(), h.w() / 2.0, h.z[1] - h.w() / 2.0);
    let n = k.m.pick(12, 6, 4);
    let q = |i: usize, r: f64| { let a = std::f64::consts::PI * (1.0 - i as f64 / n as f64); s.at(c + a.cos() * r, 0.05, y + a.sin() * r) };
    for i in 0..n { k.m.quad("Front", q(i, r), q(i + 1, r), q(i + 1, r + 0.16), q(i, r + 0.16)) }
}
/// The great cornice all round: a frieze with panels, brackets, and a broad crown.
fn cornice(k: &mut Kit, ss: &[Side], z: f64, low: bool) -> f64 {
    let t = k.ledge(ss, "Front", z - 0.40, 0.0, &[[0.14, 0.50], [0.56, 0.42]]);
    if k.m.mid() { for s in ss.iter().filter(|s| s.street()) {
        let n = ((s.l + 0.4) / k.m.pick(0.82, 1.64, 1.0)).round() as usize;
        let at: Vec<f64> = (0..n).map(|i| -0.1 + (i as f64 + 0.5) * (s.l + 0.4) / n as f64).collect();
        k.row(s, "Front", &at, 0.42, t - 0.46, [0.22, 0.62, 0.58]);
    } }
    if low { return k.ledge(ss, "Front", t + 0.12, 0.0, &[[0.14, 1.05], [0.16, 1.20]]) }
    k.ledge(ss, "Front", t + 0.12, 0.0, &[[0.16, 1.05], [0.18, 1.18], [0.14, 1.30]])
}
/// The street level: tall glass between the columns, shops, or shops under a long iron canopy.
fn street(k: &mut Kit, s: &Side, p: &Side, ground: u8) {
    let door = Entry { wide: 2.2, head: 1.05, frame: "Door", glass: "Lobby", lamps: false, ..ENTRY };
    let shop = Shop { frame: "Door", foot: "Shade", awning: if ground == 2 { "Awning" } else { "" }, deep: k.m.pick(0.40, 0.40, 0.08), pane: 1.5, ..SHOP };
    let win = Win { panes: Panes::Tee(2), frame: "Door", deep: k.m.pick(0.34, 0.34, 0.08), bar: 0.08, ..WIN };
    let cols = spread(p.l, 0.0, PITCH, WIDE);
    // (as many shops as pairs of windows over them)
    let n = (cols.len() as f64 / 2.0).round().max(1.0);
    let one = p.l / n;
    let g = Street { wall: "Front", bay: if ground == 1 { 0.0 } else { one }, pier: 0.62, end: if ground == 1 { 0.0 } else { 0.31 }, head: 0.95, shop: &shop, entry: door, win: &win, win_wide: WIDE, back: PITCH, sill: 0.62, ..STREET };
    // (`street` tells a front by the way it looks)
    k.street(&[*p], &g, GH, 0.0);
    let at: Vec<f64> = if ground == 1 { cols.windows(2).map(|c| (c[0][1] + c[1][0]) / 2.0).chain([cols[0][0] - 0.24, cols[cols.len() - 1][1] + 0.24]).collect() } else { (0..=n as usize).map(|i| (one * i as f64).clamp(0.2, p.l - 0.2)).collect() };
    if k.m.mid() { for u in at { k.post("Front", p.p(u, 0.26), 0.19, [0.0, GH - 0.72]) } }
    k.ledge(&[*p], "Front", GH - 0.72, 0.0, &[[0.30, 0.40], [0.22, 0.34], [0.10, 0.46], [0.12, 0.62]]);
    if ground == 3 { k.marquee(s, [0.3, s.l - 0.3], 0.0, GH - 1.42, 1.55, 0.26, "Door") }
}

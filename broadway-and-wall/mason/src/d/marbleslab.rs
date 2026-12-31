//! MARBLE-END SLAB, after the Secretariat of the United Nations, 1952: a wall of green glass with fine aluminium fins, held between
//! two ends of pale marble that go from the ground to over the roof, and a band of louvres across it where the machines are.
//! Shapes: the sheer slab; a set-back top; a marble frame that closes over the glass.
use crate::curtain::*;
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const PANE: f64 = 1.3;
/// how far the marble stands before the glass
const OUT: f64 = 0.34;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, 5.2, 3.65);
    let ts = tiers(&lot, 0.45, Corner::default(), if lot.shape == 2 { back(&lot) } else { 0.0 }, PANE);
    let base = if lot.floors >= 12 { 2 } else { 1 };
    foot(&mut k, &ts[0].ring, Corner::default(), &Foot { bay: 4.4, pier: 0.7, head: 0.9, column: "Stone", thick: 0.36, round: false, ..FOOT }, lot.ground, base, OUT);
    let last = ts.len() - 1;
    for (i, t) in ts.iter().enumerate() {
        let f = [t.f[0].max(base), t.f[1]];
        let high = if i < last { 1.15 } else { 1.5 + 1.9 * ((lot.floors as f64 - 6.0) / 24.0).clamp(0.0, 1.0) };
        part(&mut k, &t.ring, f, high, lot.shape == 3);
        k.roof(&t.ring, k.z(f[1]), high, "Louvre", "Metal", "Roof", i < last);
        k.area(&t.ring, t.f[1] - t.f[0]);
    }
    k.info
}
fn part(k: &mut Kit, ring: &[V2], [f0, f1]: [i32; 2], high: f64, close: bool) {
    let g = Skin { low: 0.80, high: 3.10, bar: [0.028, 0.15], ..SKIN };
    let z = [k.z(f0), k.z(f1)];
    let top = z[1] + high + 0.22;
    let n = f1 - f0;
    let many = if n < 16 { 0 } else if n < 36 { 1 } else { 2 };
    let mut first = 0;
    for s in sides(ring) {
        // the marble ends: the two sides, each parted by tall slots of glass
        if s.o[1].abs() < 0.5 {
            let bays = (s.l / 11.0).round().max(1.0) as usize;
            let each = s.l / bays as f64;
            let half = (each * 0.17).clamp(0.55, 1.7);
            let holes: Vec<Hole> = (0..bays).map(|i| { let c = each * (i as f64 + 0.5); hole([c - half, c + half], z[0] + 0.35, z[1] - 0.45) }).collect();
            k.panel(&s, "Stone", s.span(OUT), [z[0], top], OUT, &holes);
            let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
            for h in &holes {
                let (u, y) = (h.u, h.z);
                k.m.quad("Stone", q(u[0], OUT, y[0]), q(u[0], 0.0, y[0]), q(u[0], 0.0, y[1]), q(u[0], OUT, y[1]));
                k.m.quad("Stone", q(u[1], 0.0, y[0]), q(u[1], OUT, y[0]), q(u[1], OUT, y[1]), q(u[1], 0.0, y[1]));
                k.strip(&s, "Stone", Some(u), 0.0, OUT, y[0], true);
                k.strip(&s, "Stone", Some(u), 0.0, OUT, y[1], false);
                let panes = (h.w() / PANE).round().max(1.0) as usize;
                let f = Front { s: Side { a: s.p(u[0], 0.0), l: h.w(), e: [0.0; 2], ..s }, n: panes, first };
                first += panes;
                wall(k, &f, &Skin { bar: [0.028, 0.06], ..g }, [f0, f1], y);
            }
            cap(k, &s, s.span(OUT), top);
            continue;
        }
        // the glass between their edges
        let edge = (s.l * 0.055).clamp(0.55, 1.5);
        let p = Side { a: s.p(edge, 0.0), l: s.l - 2.0 * edge, e: [0.0; 2], ..s };
        let f = Front { s: p, n: (p.l / PANE).round().max(1.0) as usize, first };
        first += f.n;
        wall(k, &f, &g, [f0, f1], z);
        for b in 1..=many { let y = k.z(f0 + n * b / (many + 1)); louvres(k, &p, "Louvre", "Slot", [y + g.low - 0.1, y + g.high + 0.1]) }
        for u in [[s.u0(OUT), edge], [s.l - edge, s.u1(OUT)]] {
            k.quad(&s, "Stone", u, [z[0], top], OUT);
            let (x, right) = if u[0] < 0.0 { (edge, true) } else { (s.l - edge, false) };
            let (a, b) = if right { (OUT, -0.06) } else { (-0.06, OUT) };
            k.m.quad("Stone", s.at(x, a, z[0]), s.at(x, b, z[0]), s.at(x, b, top), s.at(x, a, top));
        }
        // over the glass: louvres to the roof's edge, or marble that closes the frame
        if close { let e = edge + 0.0; k.quad(&s, "Stone", [e, s.l - e], [z[1] - 0.45, top], OUT); k.strip(&s, "Stone", Some([e, s.l - e]), -0.06, OUT, z[1] - 0.45, false); cap(k, &s, s.span(OUT), top) }
        else {
            louvres(k, &p, "Louvre", "Slot", [z[1], z[1] + high]);
            bars(k, &f, &g, [z[1], z[1] + high], k.m.near(), true);
            for u in [[s.u0(OUT), edge], [s.l - edge, s.u1(OUT)]] { cap(k, &s, u, top) }
            // (the back of an edge that rises over the roof)
            if k.m.near() { for u in [[0.0, edge], [s.l - edge, s.l]] { k.m.quad("Stone", s.at(u[1], -0.36, z[1] + 0.1), s.at(u[0], -0.36, z[1] + 0.1), s.at(u[0], -0.36, top), s.at(u[1], -0.36, top)) } }
        }
    }
}
/// the top of the marble, which goes back over the parapet
fn cap(k: &mut Kit, s: &Side, u: V2, z: f64) {
    k.strip(s, "Stone", Some(u), -0.40, OUT, z, true);
    k.m.quad("Stone", s.at(u[1], -0.40, z - 0.4), s.at(u[0], -0.40, z - 0.4), s.at(u[0], -0.40, z), s.at(u[1], -0.40, z));
}

//! GREY GLASS OFFICE, after the small glass office on Park Avenue at 59th Street, 1960: very large sheets of grey glass between
//! broad bands of aluminium, one at every floor, lifted on slim columns. Shapes: the sheer block; a thin flat roof over a top
//! floor that stands back; a set-back top.
use crate::curtain::*;
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const PANE: f64 = 2.75;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, 5.0, 3.75);
    let n = lot.floors as i32;
    let c = Corner::default();
    let mut ts = tiers(&lot, 0.40, c, if lot.shape == 3 { back(&lot) } else { 0.0 }, PANE);
    // one floor all of glass under the thin roof
    let thin = lot.shape == 2 && n >= 3 && lot.w.min(lot.d) > 8.0;
    if thin {
        let (x, y) = (lot.w / 2.0 - 0.40, lot.d / 2.0 - 0.40);
        ts[0].f[1] = n - 1;
        ts.push(Tier { ring: outline(x - 1.1, y - 1.1, c), f: [n - 1, n] });
    }
    let g = Skin { low: 0.62, high: 3.22, bar: [0.045, 0.07], ledge: "Band", at: -0.44, line: [0.98, 0.15], ..SKIN };
    let base = if n >= 15 { 2 } else { 1 };
    foot(&mut k, &ts[0].ring, c, &Foot { stone: "Band", bay: PANE * 1.5, pier: 0.34, head: 0.75, column: "Metal", thick: 0.2, round: false, ..FOOT }, lot.ground, base, 0.12);
    raise(&mut k, &ts, &g, PANE, false, base, if thin { 0.55 } else { 1.7 }, false);
    if thin {
        let r = sides(&ts[1].ring);
        k.steps(&r, "Band", k.z(n), 0.0, &[[0.10, 0.75], [0.36, 1.05]]);
    }
    k.info
}

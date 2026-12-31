//! CLEAR GLASS TOWER, after the first tower rebuilt at the World Trade Center, 2006: floor upon floor of very clear, very flat
//! glass, a bright line of steel at each, over a street level wrapped in a screen of steel blades. Shapes: the sheer block; a
//! cut street corner; a set-back top.
use crate::curtain::*;
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const PANE: f64 = 1.55;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, 6.0, 3.95);
    let (slim, n) = (lot.w.min(lot.d), lot.floors as i32);
    let c = if lot.shape == 2 { cut((slim * 0.2).clamp(2.2, 5.5)) } else { Corner::default() };
    let ts = tiers(&lot, 0.40, c, if lot.shape == 3 { back(&lot) } else { 0.0 }, PANE);
    let g = Skin { low: 0.42, high: 3.52, bar: [0.018, 0.03], ledge: "Metal", at: -0.05, line: [0.16, 0.13], ..SKIN };
    foot(&mut k, &ts[0].ring, c, &Foot { stone: "Metal", bay: 4.6, pier: 0.30, head: 0.6, column: "Metal", thick: 0.32, ..FOOT }, lot.ground, 1, 0.0);
    // the floors of machines over the lobby, behind steel blades
    let over = if n >= 30 { 3 } else if n >= 16 { 2 } else if n >= 7 { 1 } else { 0 };
    if over > 0 {
        k.foot(1 + over);
        let (z, ss) = ([k.z(1), k.z(1 + over)], sides(&ts[0].ring));
        for s in &ss { screen(&mut k, s, z) }
        k.steps(&ss, "Metal", z[1], 0.0, &[[0.12, 0.2]]);
    }
    raise(&mut k, &ts, &g, PANE, false, 1 + over, 3.4, true);
    k.info
}
/// Upright blades of steel before a paler wall.
fn screen(k: &mut Kit, s: &Side, z: V2) {
    k.quad(s, "Screen", s.span(0.02), z, 0.02);
    if k.m.l == 2 || s.l < 0.6 { return }
    let n = (s.l / k.m.pick([0.36, 0.55, 0.9][k.lean as usize], 1.1, 9.0)).round().max(1.0) as usize;
    let each = s.l / n as f64;
    for i in 0..n { let u = each * (i as f64 + 0.5); let h = each * 0.24; if k.m.near() { k.bx(s, "Blade", [u - h, u + h], [0.02, 0.16], z, "kbt") } else { k.quad(s, "Blade", [u - h, u + h], z, 0.07) } }
    if k.m.near() { let rows = ((z[1] - z[0]) / 1.98).round() as usize; for i in 1..rows { let y = z[0] + (z[1] - z[0]) * i as f64 / rows as f64; k.quad(s, "Metal", s.span(0.17), [y - 0.04, y + 0.04], 0.17) } }
}

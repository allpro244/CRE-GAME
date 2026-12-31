//! PRE-WAR APARTMENT HOUSE, after the blocks of West End Avenue, 1925: brick over a limestone base, sash windows by ones and
//! threes, a deep cornice. Shapes: a cornice all round; terraces under the roof; a corner cut off, under a gable. (Every bay, corner and
//! quoin wears the brick of the wall: stone only runs across, or is a sill or a lintel.)
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 4.6;
const FL: f64 = 3.4;
/// a window from the floor: its sill and its head
const SILL: f64 = 0.80;
const HEAD: f64 = 2.72;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.35, lot.d / 2.0 - 0.35, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let cut = if lot.shape == 3 { (slim * 0.24).clamp(1.8, 3.6) } else { 0.0 };
    // the terraces: the last floors, each a little inside the one below
    let steps = if lot.shape == 2 && n >= 5 { ((n - 1) / 4).clamp(1, 3) } else { 0 };
    let set = (slim * 0.09).clamp(1.2, 2.2);
    let main = n - steps;
    let base = if n >= 7 { 2 } else { 1 };
    k.foot(base);
    let ring = block([-hw, -hd, hw, hd], cut);
    let ss = sides(&ring);

    let sash = Win { sill: "Stone", over: Over::Lintel("Stone", 0.18), ..WIN };
    let low = Win { sill: "Stone", ..WIN };
    let cloth = Entry { wide: 2.6, head: 0.9, stone: "Stone", cover: Cover::Cloth("Canopy"), lamps: true, ..ENTRY };
    let shop = Shop { awning: "Awning", ..SHOP };
    let street = match lot.ground {
        1 => Street { bay: 0.0, entry: cloth, win: &low, win_wide: 1.7, head: 0.75, end: 0.9, back: PITCH, ..STREET },
        2 => Street { shop: &shop, entry: Entry { stone: "", cover: Cover::None, ..cloth }, win_wide: 1.7, back: PITCH, ..STREET },
        _ => Street { bay: 4.3, pier: 1.0, arch: 0.5, head: 0.6, entry: cloth, win_wide: 1.7, back: PITCH, ..STREET },
    };
    k.street(&ss, &street, GH, 0.12);
    let mut z = k.course(&ss, "Stone", GH, 0.32, 0.34);
    if base == 2 {
        for s in &ss { front(&mut k, s, "Base", 0.12, z, 1..2, &low) }
        z = k.course(&ss, "Stone", k.z(2), 0.38, 0.40);
    }
    // the brick shaft, and over it an attic of a floor or two in richer dress
    let attic = if main - base >= 5 { 2 } else if main - base >= 3 { 1 } else { 0 };
    let (shaft, roof) = (main - attic, k.z(main));
    for s in &ss {
        front(&mut k, s, "Wall", 0.0, z, base..shaft, &sash);
        if s.street() && k.m.near() && shaft > base + 1 { for b in marked(s) { k.balcony(s, [b[0] - 0.2, b[1] + 0.2], 0.0, k.z(base + 1) + 0.10, 0.7, "Stone", "rail", "Iron") } }
        if s.street() && cut == 0.0 { k.quoins(s, "Wall", [z, roof], 0.62, 0.38, [true, true]) }
    }
    if attic > 0 {
        let z0 = k.course(&ss, "Stone", k.z(shaft), 0.34, 0.30);
        for s in &ss { front(&mut k, s, "Wall", 0.0, z0, shaft..main, &if s.street() { Win { over: Over::Hood("Stone"), ..sash } } else { sash }) }
    }
    let top = cornice(&mut k, &ss, roof);
    // over the cut corner the parapet stands up as a gable
    if let (Some(s), true) = (ss.iter().find(|s| s.cut()), steps == 0) { let mid = s.l / 2.0; k.bx(s, "Wall", [0.2, s.l - 0.2], [-0.5, 0.05], [top, top + 1.5], "b"); k.bx(s, "Wall", [mid - s.l * 0.26, mid + s.l * 0.26], [-0.5, 0.05], [top + 1.5, top + 2.1], "b"); k.bx(s, "Cap", [mid - s.l * 0.30, mid + s.l * 0.30], [-0.56, 0.12], [top + 2.1, top + 2.3], "") }
    k.roof(&ring, roof, top - roof + 0.75, "Wall", "Stone", "Roof", steps > 0);
    k.area(&ring, main);
    for i in 1..=steps {
        let r = block([-hw + set * i as f64, -hd + set * i as f64, hw - set * i as f64, hd - set * i as f64], 0.0);
        let ss = sides(&r);
        let (f, z1) = (main + i - 1, k.z(main + i));
        let z0 = k.z(f);
        for s in &ss { front(&mut k, s, "Wall", 0.0, z0, f..f + 1, &sash) }
        k.steps(&ss, if i == steps { "Cap" } else { "Stone" }, z1 - 0.3, 0.0, &[[0.18, 0.12], [0.14, 0.34]]);
        k.roof(&r, z1, 0.85, "Wall", "Stone", "Roof", i < steps);
        k.area(&r, 1);
    }
    k.info
}
const PITCH: f64 = 3.05;
/// The bays of a front, and which of them are marked: its ends and its middle.
fn bays(s: &Side) -> Vec<(V2, bool)> {
    let one = spread(s.l, if s.l > 9.0 { 0.75 } else { 0.4 }, PITCH, 1.36);
    let mark = strong(one.len());
    one.into_iter().zip(mark).map(|(c, b)| { let mid = (c[0] + c[1]) / 2.0; if b && s.street() { ([mid - 1.15, mid + 1.15], true) } else { (c, false) } }).collect()
}
fn marked(s: &Side) -> Vec<V2> { bays(s).into_iter().filter(|b| b.1).map(|b| b.0).collect() }
/// The windows of some floors of a front: single sashes; in its marked bays three under one lintel, on a
/// flat pier of the same brick.
fn front(k: &mut Kit, s: &Side, mat: &str, w: f64, z0: f64, floors: std::ops::Range<i32>, win: &Win) {
    let (rows, end) = (k.rows(floors.start, floors.end, SILL, HEAD), k.z(floors.end));
    if s.cut() {
        // the cut corner: the same sashes, side by side
        let (e, n) = ((s.l * 0.14).max(0.35), if s.l > 4.0 { 3 } else if s.l > 2.7 { 2 } else { 1 });
        k.grid(s, &Grid { mat, u: s.span(w), z: [z0, end], w, cols: &split(&[[e, s.l - e]], n, 0.42), rows: &rows, win, ..GRID });
        return;
    }
    let b = bays(s);
    let ones: Vec<V2> = b.iter().filter(|b| !b.1).map(|b| b.0).collect();
    let mut from = s.u0(w);
    // (from one marked bay to the next: the plain part between them, then the marked one)
    for i in 0..=b.len() {
        if i < b.len() && !b[i].1 { continue }
        let to = if i < b.len() { b[i].0[0] - 0.22 } else { s.u1(w) };
        let cols: Vec<V2> = ones.iter().copied().filter(|c| c[0] > from && c[1] < to).collect();
        k.grid(s, &Grid { mat, u: [from, to], z: [z0, end], w, cols: &cols, rows: &rows, win, ..GRID });
        if i == b.len() { break }
        let c = b[i].0;
        from = c[1] + 0.22;
        k.grid(s, &Grid { mat, u: [c[0] - 0.22, from], z: [z0, end], w: w + 0.04, cols: &[c], rows: &rows, win: &Win { panes: Panes::Leaves(3), ..*win }, ..GRID });
    }
}
fn cornice(k: &mut Kit, ss: &[Side], z: f64) -> f64 {
    let t = k.steps(ss, "Cap", z - 0.55, 0.0, &[[0.30, 0.10], [0.35, 0.22]]);
    if k.m.mid() { for s in ss { if s.street() { let n = (s.l / 0.95).round() as usize; let at: Vec<f64> = (0..n).map(|i| (i as f64 + 0.5) * s.l / n as f64).collect(); k.row(s, "Cap", &at, 0.2, t, [0.24, 0.42, 0.62]) } } }
    k.steps(ss, "Cap", t + 0.40, 0.0, &[[0.18, 0.86], [0.20, 1.02], [0.14, 1.12]])
}

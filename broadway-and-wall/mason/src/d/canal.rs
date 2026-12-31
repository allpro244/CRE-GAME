//! FADING BRICK LOFTS, after 277 Canal Street, New York, 2026: one block of brick whose piers fade floor by floor from red to
//! cream, a wide window of three lights to a bay between bronze panels, two rows of round arches at the top and a full
//! cornice. Shapes: the even block; a cut street corner; the last floors set back in arches of their own.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.2;
const FL: f64 = 3.5;
/// from pier to pier, a pier, the pier at a corner, and how far the windows stand behind them
const PITCH: f64 = 5.05;
const PIER: f64 = 0.96;
const END: f64 = 1.30;
const DEEP: f64 = 0.46;
/// how far the edge of a pier stands behind its face, and how wide that edge is
const NIB: [f64; 2] = [0.17, 0.12];
/// how far the brick floors over the shops and the stone of the street level stand out
const LOW: f64 = 0.12;
const FOOT: f64 = 0.26;
/// the brick, from the street to the top, in even steps
const TONES: [&str; 16] = ["Wall0", "Wall1", "Wall2", "Wall3", "Wall4", "Wall5", "Wall6", "Wall7", "Wall8", "Wall9", "Wall10", "Wall11", "Wall12", "Wall13", "Wall14", "Wall15"];

/// The fade: how far it is at two heights. A player's steps share one: the lowest goes half way, the ones between keep that,
/// the last goes on from there.
#[derive(Clone, Copy)]
struct Fade { z: V2, t: V2 }
impl Fade {
    fn new(k: &Kit, lot: &Lot, from: i32, to: i32) -> Fade {
        let (t, less) = match (lot.raised, lot.under) { (false, true) => ([0.0, 0.5], CROWN), (true, true) => ([0.5, 0.5], 0), (true, false) => ([0.5, 1.0], 0), _ => ([0.0, 1.0], 0) };
        let a = k.z(from);
        Fade { z: [a, k.z(to - less).max(a + 1.0)], t }
    }
    fn share(&self, z: f64) -> f64 { self.t[0] + (self.t[1] - self.t[0]) * ((z - self.z[0]) / (self.z[1] - self.z[0])).clamp(0.0, 1.0) }
    fn at(&self, z: f64) -> &'static str { TONES[(self.share(z) * 15.0).round() as usize] }
    /// what a wall wears between two heights, in steps of `by` tones, each too small to see
    fn runs(&self, z: V2, by: usize) -> Vec<(&'static str, V2)> {
        let last = 15 / by;
        let tone = |z: f64| (self.share(z) * last as f64).round() as usize;
        let (a, b) = (tone(z[0]), tone(z[1]));
        let mut v = vec![];
        let mut y = z[0];
        for i in a..=b {
            let t = ((i as f64 + 0.5) / last as f64 - self.t[0]) / (self.t[1] - self.t[0]).max(1e-6);
            let end = if i == b { z[1] } else { self.z[0] + t * (self.z[1] - self.z[0]) };
            if end - y > 0.01 { v.push((TONES[i * by], [y, end])); y = end }
        }
        v
    }
}
/// the most floors the top takes: two rows of arches
pub const CROWN: i32 = 4;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.45, lot.d / 2.0 - 0.45, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let up = if lot.shape == 3 && n >= 7 && slim > 10.5 { if n >= 13 { 2 } else { 1 } } else { 0 };
    let main = n - up;
    let base = if main >= 9 { 3 } else if main >= 6 { 2 } else { 1 };
    let attic = if up > 0 { 0 } else if main >= 24 { 3 } else if main >= 10 { 2 } else { 0 };
    k.foot(base);
    let r = [-hw, -hd, hw, hd];
    let ring = block(r, if lot.shape == 2 && slim > 9.0 { (slim * 0.15).clamp(2.6, 4.2) } else { 0.0 });
    let ss = sides(&ring);
    let fade = Fade::new(&k, &lot, base, main - attic);
    street(&mut k, &ss, lot.ground, base, &fade);
    let mut z = k.z(base) + 0.10;
    let top = main - attic;
    for (f, last) in [(base..top, attic == 0), (top..main, true)] {
        if f.is_empty() { continue }
        let end = k.z(f.end) - if last { 0.34 } else { 0.30 };
        for s in &ss { rank(&mut k, s, z, end, f.clone(), &fade) }
        // the band between the two rows of arches
        if !last { z = k.ledge(&ss, "Stone", end, 0.0, &[[0.16, 0.10], [0.16, 0.24], [0.14, 0.40], [0.10, 0.46]]) }
    }
    let roof = k.z(main);
    let y = cornice(&mut k, &ss, roof - 0.34, 1.0);
    k.roof(&ring, roof, y - roof + 0.22, "Stone", "Stone", "Roof", up > 0);
    k.area(&ring, main);
    if up > 0 {
        let ring = block(grow(r, -(slim * 0.11).clamp(1.7, 2.8)), 0.0);
        let ss = sides(&ring);
        let (z0, z1) = (roof, k.z(n));
        for s in &ss { k.quad(s, "Stone", s.span(0.0), [z0, z0 + 0.62], 0.0); rank(&mut k, s, z0 + 0.62, z1 - 0.34, main..n, &fade) }
        let y = cornice(&mut k, &ss, z1 - 0.34, 0.62);
        k.roof(&ring, z1, y - z1 + 0.22, "Stone", "Stone", "Roof", false);
        k.area(&ring, up);
    }
    k.info
}
/// The openings of a front, one to a bay.
fn bays(s: &Side) -> Vec<V2> {
    let e = END.min(s.l * 0.16);
    let n = round_even((s.l - 2.0 * e + PIER) / PITCH).max(1.0);
    let b = (s.l - 2.0 * e + PIER) / n;
    (0..n as usize).map(|i| { let u = e + b * i as f64; [u, u + b - PIER] }).collect()
}
/// what is between them
fn piers(s: &Side, cols: &[V2]) -> Vec<V2> {
    let n = cols.len();
    (0..=n).map(|i| [if i == 0 { 0.0 } else { cols[i - 1][1] }, if i == n { s.l } else { cols[i][0] }]).collect()
}
/// Some floors between brick piers, from `z0` to `z1`, that end in a row of round arches.
fn rank(k: &mut Kit, s: &Side, z0: f64, z1: f64, f: Range<i32>, fade: &Fade) {
    let (cols, far, near, street) = (bays(s), k.m.l == 2, k.m.near(), s.street());
    let wide = cols[0][1] - cols[0][0];
    let half = wide / 2.0;
    let crown = z1 - 0.30;
    let spring = crown - half;
    // the windows, and bronze between them
    let mut rows = k.rows(f.start, f.end, 0.70, 3.02);
    rows[0][0] = rows[0][0].max(z0 + 0.45);
    if let Some(r) = rows.last_mut() { r[1] = crown - if far { half * 0.36 } else { 0.0 } }
    let n = if wide < 2.5 { 2 } else { 3 };
    let win = if far { Win { panes: Panes::Leaves(n), frame: "Panel", deep: 0.12, bar: 0.17, ..WIN } } else { Win { panes: Panes::Sash(1, 1), frame: "Frame", deep: 0.13, bar: 0.075, ..WIN } };
    k.windows(s, &Grid { mat: "Panel", u: s.span(-DEEP), z: [z0, z1], w: -DEEP, cols: &cols, rows: &rows, win: &win, ..GRID });
    k.strip(s, "Stone", None, -DEEP, 0.0, z0, true);
    if !far {
        for c in &cols {
            // two uprights of bronze make three lights of it
            for i in 1..n { let u = c[0] + wide * i as f64 / n as f64; if near { k.bx(s, "Panel", [u - 0.14, u + 0.14], [-DEEP - 0.13, -DEEP + 0.04], [z0, crown], "kbt") } else { k.quad(s, "Panel", [u - 0.14, u + 0.14], [z0, crown], -DEEP + 0.03) } }
            // a ledge under each window, and a line across the panel
            if near && street { for r in rows.iter().skip(1) {
                k.bx(s, "Panel", [c[0], c[1]], [-DEEP, -DEEP + 0.09], [r[0] - 0.12, r[0]], "klrb");
                k.quad(s, "Bead", [c[0], c[1]], [r[0] - 0.60, r[0] - 0.54], -DEEP + 0.045);
            } }
        }
    }
    // the piers, a little paler with every metre
    let runs = fade.runs([z0, spring], k.m.pick(1, 1, 3));
    let ps = piers(s, &cols);
    for (mat, z) in &runs { for (i, p) in ps.iter().enumerate() {
        let (a, b) = (i > 0, i + 1 < ps.len());
        if !near || !street { k.quad(s, mat, *p, *z, 0.0); continue }
        let q = [p[0] + if a { NIB[1] } else { 0.0 }, p[1] - if b { NIB[1] } else { 0.0 }];
        k.quad(s, mat, q, *z, 0.0);
        shut(k, s, mat, q, [-NIB[0], 0.0], *z, [a, b]);
        if a { k.quad(s, mat, [p[0], q[0]], *z, -NIB[0]) }
        if b { k.quad(s, mat, [q[1], p[1]], *z, -NIB[0]) }
        shut(k, s, mat, *p, [-DEEP, -NIB[0]], *z, [a, b]);
    } }
    // (their sides, where nobody stands close, in fewer steps)
    if !far && !(near && street) { for (mat, z) in fade.runs([z0, spring], 3) { for (i, p) in ps.iter().enumerate() { shut(k, s, mat, *p, [-DEEP, 0.0], z, [i > 0, i + 1 < ps.len()]) } } }
    // (from afar the piers are flat: the two at the ends keep a side, or one sees past them)
    if let (true, Some(run)) = (far, runs.get(runs.len() / 2)) { k.cheeks(s, run.0, [ps[0][1], ps[ps.len() - 1][0]], [-DEEP, 0.0], [z0, spring]) }
    // the arches, and the stone they spring from
    let mat = runs.last().map_or(TONES[15], |r| r.0);
    for (i, p) in ps.iter().enumerate() {
        k.quad(s, mat, *p, [spring, crown], 0.0);
        if k.m.mid() { let u = [if i > 0 { p[0] - 0.05 } else { s.u0(0.06) }, if i + 1 < ps.len() { p[1] + 0.05 } else { s.u1(0.06) }]; k.bx(s, "Stone", u, [-if near { DEEP } else { 0.0 }, 0.06], [spring - 0.24, spring], if near { "k" } else { "kblr" }) }
    }
    k.quad(s, mat, s.span(0.0), [crown, z1], 0.0);
    let steps = k.m.pick(14, 8, 4);
    for c in &cols {
        let mid = (c[0] + c[1]) / 2.0;
        let arc = |r: f64| -> Vec<V2> { (0..=steps).map(|i| { let a = std::f64::consts::PI * (1.0 - i as f64 / steps as f64); [mid + a.cos() * r, spring + a.sin() * r] }).collect() };
        let a = arc(half);
        for (u, p) in [(c[0], &a[..=steps / 2]), (c[1], &a[steps / 2..])] {
            let mut q = vec![s.at(u, 0.0, crown)];
            q.extend(p.iter().filter(|p| crown - p[1] > 1e-6 || (p[0] - u).abs() > 1e-6).map(|p| s.at(p[0], 0.0, p[1])));
            k.m.poly(mat, &q);
        }
        if far { continue }
        let band = |k: &mut Kit, mat: &str, i: &[V2], o: &[V2], w: f64| for j in 0..steps { k.m.quad(mat, s.at(i[j][0], w, i[j][1]), s.at(i[j + 1][0], w, i[j + 1][1]), s.at(o[j + 1][0], w, o[j + 1][1]), s.at(o[j][0], w, o[j][1])) };
        for p in a.windows(2) { k.m.quad(mat, s.at(p[1][0], 0.0, p[1][1]), s.at(p[0][0], 0.0, p[0][1]), s.at(p[0][0], -DEEP, p[0][1]), s.at(p[1][0], -DEEP, p[1][1])) }
        if near {
            band(k, "Stone", &a, &arc(half + 0.20), 0.05);
            // the bronze that follows the arch
            band(k, "Panel", &arc(half - 0.14), &a, -DEEP + 0.05);
        }
    }
}
/// The sides of a pier between two depths, where it has them.
fn shut(k: &mut Kit, s: &Side, mat: &str, u: V2, w: V2, z: V2, on: [bool; 2]) {
    if on[0] { k.m.quad(mat, s.at(u[0], w[0], z[0]), s.at(u[0], w[1], z[0]), s.at(u[0], w[1], z[1]), s.at(u[0], w[0], z[1])) }
    if on[1] { k.m.quad(mat, s.at(u[1], w[1], z[0]), s.at(u[1], w[0], z[0]), s.at(u[1], w[0], z[1]), s.at(u[1], w[1], z[1])) }
}
/// The cornice: a hollow under a broad crown.
fn cornice(k: &mut Kit, ss: &[Side], z: f64, by: f64) -> f64 {
    let p: Vec<V2> = [[0.20, 0.10], [0.14, 0.18], [0.24, 0.30], [0.22, 0.52], [0.20, 0.82], [0.24, 1.12], [0.12, 1.22]].iter().map(|p| [p[0] * (0.4 + 0.6 * by), p[1] * by]).collect();
    let y = k.ledge(ss, "Stone", z, 0.0, &p);
    if k.m.near() { for s in ss.iter().filter(|s| s.street()) {
        let l = s.l;
        let n = (l / 0.62).round() as usize;
        let at: Vec<f64> = (0..n).map(|i| (i as f64 + 0.5) * l / n as f64).collect();
        k.row(s, "Stone", &at, 0.10 * by, z + 0.34 * (0.4 + 0.6 * by), [0.26, 0.24 * by, 0.34 * by]);
    } }
    y
}
/// the stone beside the arch of the portal
const JAMB: f64 = 0.62;
fn portals(s: &Side, ground: u8, base: i32, bays: usize) -> bool { ground == 1 && s.main() && !s.cut() && base >= 3 && bays >= 3 }
/// The street level in stone, and the brick floors over it.
fn street(k: &mut Kit, ss: &[Side], ground: u8, base: i32, fade: &Fade) {
    let brick = fade.at(0.0);
    let top = k.z(base) - 0.42;
    let y = GH - 0.40;
    for s in ss {
        let cols = bays(s);
        let gate = s.main() && !s.cut();
        let mid = if gate { cols.len() / 2 } else { usize::MAX };
        // a tall portal of stone round the door of the house
        let tall = portals(s, ground, base, cols.len());
        if s.street() { front(k, s, &cols, ground, mid, y, tall) } else {
            let c: Vec<V2> = cols.iter().map(|c| [c[0] + 0.5, c[1] - 0.5]).collect();
            k.windows(s, &Grid { mat: "Base", u: s.span(FOOT), z: [0.0, y], w: FOOT, cols: &c, rows: &[[1.3, 3.6]], win: &Win { panes: Panes::Leaves(3), frame: "Frame", deep: 0.25, sill: "Stone", ..WIN }, ..GRID });
        }
        if base > 1 {
            let c: Vec<V2> = cols.iter().map(|c| [c[0] + 0.16, c[1] - 0.16]).collect();
            let rows = k.rows(1, base, 0.86, 2.86);
            let win = Win { panes: Panes::Tee(if c[0][1] - c[0][0] < 2.6 { 2 } else { 4 }), frame: "Frame", deep: 0.36, bar: 0.08, sill: "Stone", ..WIN };
            let z = [y, top];
            let parts = if tall { vec![([s.u0(LOW), c[mid][0] - 0.3], c[..mid].to_vec()), ([c[mid][1] + 0.3, s.u1(LOW)], c[mid + 1..].to_vec())] } else { vec![(s.span(LOW), c)] };
            for (u, c) in &parts { k.windows(s, &Grid { mat: brick, u: *u, z, w: LOW, cols: c, rows: &rows, win: &win, ..GRID }) }
            // the piers stand out of it, between two stones
            if k.m.mid() && s.street() { for (i, p) in piers(s, &cols).iter().enumerate() {
                if tall && (i == mid || i == mid + 1) { continue }
                let e = |o: f64| [if p[0] < 0.01 { s.u0(LOW + o) } else { p[0] - o + 0.08 }, if p[1] > s.l - 0.01 { s.u1(LOW + o) } else { p[1] + o - 0.08 }];
                k.bx(s, brick, e(0.10), [LOW, LOW + 0.10], z, "kbt");
                if k.m.near() { k.bx(s, "Stone", e(0.16), [LOW, LOW + 0.16], [top - 0.30, top], "kt") }
            } }
        } else { k.quad(s, brick, s.span(LOW), [y, top.max(y)], LOW) }
        if tall { portal(k, s, cols[mid], k.z(base) - 0.10) }
    }
    if base > 1 {
        // (it ends on both sides of a portal)
        let parts: Vec<Side> = ss.iter().flat_map(|s| { let c = bays(s); if portals(s, ground, base, c.len()) { let c = c[c.len() / 2]; vec![s.part(0.0, c[0] - JAMB), s.part(c[1] + JAMB, s.l)] } else { vec![*s] } }).collect();
        k.ledge(&parts, "Stone", y, 0.0, &[[0.14, FOOT + 0.08], [0.18, FOOT + 0.20], [0.10, FOOT + 0.28]]);
    }
    k.ledge(ss, "Stone", top, 0.0, &[[0.18, LOW + 0.10], [0.20, LOW + 0.24], [0.14, LOW + 0.32]]);
}
/// The stone piers of one front with what is between them. 1: the windows of a lobby; 2: shops; 3: shops under round arches.
fn front(k: &mut Kit, s: &Side, cols: &[V2], ground: u8, mid: usize, top: f64, tall: bool) {
    let w = FOOT;
    let wide = cols[0][1] - cols[0][0];
    let y = top - 0.34;
    let arch = if ground == 3 { (wide / 2.0).min(1.9) } else { 0.0 };
    let holes: Vec<Hole> = cols.iter().enumerate().filter(|(i, _)| !(tall && *i == mid)).map(|(i, c)| Hole { u: *c, z: [if ground == 1 && i != mid { 0.55 } else { 0.0 }, y], arch }).collect();
    let deep = 0.55;
    if arch > 0.0 {
        // the shops stand behind an arcade: what they show over their boards is glass that fills the arch
        let win = Win { panes: Panes::Leaves(3), frame: "Metal", bar: 0.09, over: Over::Ring("Stone", 0.26), glass: "Shop", ..WIN };
        let low = 3.1f64.min(y - 0.9);
        k.tall(s, &Tall { mat: "Base", back: "Metal", u: s.span(w), z: [0.0, top], w, deep, low, win: &win }, &holes, &[[low, y]]);
        for (i, h) in holes.iter().enumerate() {
            k.cheeks(s, "Base", h.u, [w - deep, w], [0.0, y - arch]);
            if i == mid { gate(k, s, h, w, low, deep); continue }
            k.shop(s, &hole(h.u, 0.0, low), w - 0.12, "Base", &Shop { frame: "Metal", foot: "Foot", deep: deep - 0.12, pane: 1.25, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 }));
        }
    } else {
        if tall { let c = cols[mid]; let (a, b) = holes.split_at(mid); k.panel(s, "Base", [s.u0(w), c[0] - 0.3], [0.0, top], w, a); k.panel(s, "Base", [c[1] + 0.3, s.u1(w)], [0.0, top], w, b) } else { k.panel(s, "Base", s.span(w), [0.0, top], w, &holes) }
        for (i, h) in cols.iter().enumerate().filter(|(i, _)| !(tall && *i == mid)).map(|(i, _)| i).zip(&holes) {
            if i == mid { k.entrance(s, h, w, "Base", &Entry { frame: "Metal", cover: Cover::Metal("Metal"), ..ENTRY }) }
            else if ground == 1 { k.win(s, h, w, "Base", &Win { panes: Panes::Tee(3), frame: "Metal", deep: 0.40, bar: 0.09, sill: "Stone", glass: "Lobby", ..WIN }) }
            else { k.shop(s, h, w, "Base", &Shop { frame: "Metal", foot: "Foot", awning: "Awning", deep: 0.40, pane: 1.3, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) }
        }
    }
    // the piers: a foot of granite, a stone at their heads, a lamp on each
    if !k.m.mid() { return }
    for (i, p) in piers(s, cols).iter().enumerate() {
        let e = |o: f64, more: f64| [if p[0] < 0.01 { s.u0(o) } else { p[0] - more }, if p[1] > s.l - 0.01 { s.u1(o) } else { p[1] + more }];
        k.bx(s, "Foot", e(w + 0.07, 0.0), [w, w + 0.07], [0.0, 0.70], "kb");
        if ground != 3 && k.m.near() { k.bx(s, "Stone", e(w + 0.06, 0.0), [w, w + 0.06], [y - 0.22, y], "k") }
        if ground == 1 && k.m.near() && i > 0 && i < cols.len() && !(tall && (i == mid || i == mid + 1)) { let c = (p[0] + p[1]) / 2.0; k.lamps(s, &[c], w, 2.5) }
    }
}
/// The doors of the house in a frame of metal and glass that fills a bay.
fn gate(k: &mut Kit, s: &Side, h: &Hole, w: f64, z: f64, deep: f64) {
    let back = w - deep;
    k.quad(s, "Metal", h.u, [0.0, z], back - 0.02);
    let half = 1.15f64.min(h.w() / 2.0 - 0.1);
    for u in [[h.u[0] + 0.10, h.mid() - half - 0.12], [h.mid() + half + 0.12, h.u[1] - 0.10]] { if u[1] - u[0] > 0.3 { k.pane(s, "Lobby", u, [0.30, z - 0.12], back + 0.01, 0.0) } }
    k.door(s, [h.mid() - half, h.mid() + half], 0.0, (z - 0.1).min(2.8), back + 0.12, "Metal", "Lobby", 2);
}
/// The portal: one arch three floors tall in a frame of stone, glass over its doors.
fn portal(k: &mut Kit, s: &Side, c: V2, top: f64) {
    let (w, by, deep) = (FOOT + 0.30, JAMB, 0.80);
    let u = [c[0] - by, c[1] + by];
    let half = (c[1] - c[0]) / 2.0;
    let h = Hole { u: c, z: [0.0, top - 0.62], arch: half };
    let y = 3.9;
    let win = Win { panes: Panes::Leaves(3), frame: "Metal", bar: 0.10, over: Over::Ring("Stone", 0.34), glass: "Lobby", ..WIN };
    let rows = vec![[y + 0.35, GH + 2.2], [GH + 2.5, h.z[1]]];
    k.tall(s, &Tall { mat: "Base", back: "Metal", u, z: [0.0, top], w, deep, low: y, win: &win }, &[h], &rows);
    k.cheeks(s, "Base", c, [w - deep, w], [0.0, y]);
    gate(k, s, &h, w, y, deep);
    // its sides and its head
    shut(k, s, "Base", u, [0.0, w], [0.0, top], [true, true]);
    let part = Side { e: [1.0, 1.0], ..s.part(u[0], u[1]) };
    k.bx(&part, "Stone", [-0.10, part.l + 0.10], [0.0, w + 0.14], [top, top + 0.16], "k");
    k.bx(&part, "Stone", [-0.20, part.l + 0.20], [0.0, w + 0.26], [top + 0.16, top + 0.32], "k");
    if k.m.mid() { k.marquee(s, [c[0] + 0.2, c[1] - 0.2], w - 0.1, y - 0.42, 1.35, 0.34, "Metal") }
    if k.m.near() { k.lamps(s, &[c[0] - 0.31, c[1] + 0.31], w, 2.5) }
}

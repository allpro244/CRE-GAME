//! From a design's faces to what Godot draws. Painted faces of any number of buildings share one surface (colour,
//! roughness and metalness ride on the corners), glass goes to a surface a wall family. Positions leave here in
//! Godot's axes: x east, y up, z south.
use crate::mats::{self, Mat};
use crate::mesh::{lerp, lerp2, Mesh, V2, V3};
use std::collections::HashMap;

#[derive(Default)]
pub struct Surface {
    pub v: Vec<[f32; 3]>,
    pub n: Vec<[f32; 3]>,
    /// painted: screen colour and its row of mats::kinds(); glass: its tint and 32 (the wall shader's flags: looks onto a street)
    pub c: Vec<[u8; 4]>,
    pub uv: Vec<[f32; 2]>,
    pub uv2: Vec<[f32; 2]>,
    pub i: Vec<i32>,
}
#[derive(Default)]
pub struct Out { pub solid: Surface, pub fine: Surface, pub glass: Vec<(String, Surface)>, pub missing: Vec<String> }

/// What of a face lies below the height `z`, or above it.
pub fn cut(pts: &[V3], uvs: &[V2], z: f64, above: bool, p: &mut Vec<V3>, u: &mut Vec<V2>) {
    p.clear();
    u.clear();
    let stays = |q: V3| if above { q[2] >= z } else { q[2] <= z };
    for i in 0..pts.len() {
        let j = (i + 1) % pts.len();
        let (a, b) = (pts[i], pts[j]);
        if stays(a) { p.push(a); u.push(uvs[i]) }
        if stays(a) != stays(b) { let t = (z - a[2]) / (b[2] - a[2]); p.push(lerp(a, b, t)); u.push(lerp2(uvs[i], uvs[j], t)) }
    }
}
/// The plates of a building, for its frame while it goes up: [first floor, floor after the last, x0, y0, x1, y1] from the
/// ground up, floors of `fh` metres. Read off the walls themselves: how far they reach at half a storey.
pub fn plates(m: &Mesh, floors: u32, fh: f64) -> Vec<(u32, u32, [f64; 4])> {
    let mut out: Vec<(u32, u32, [f64; 4])> = vec![];
    let hard: Vec<bool> = m.mats.iter().map(|n| !m.soft.contains(n)).collect();
    for f in 0..floors {
        let z = (f as f64 + 0.5) * fh;
        let mut r = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
        for p in m.polys.iter().filter(|p| hard[p.mat as usize]) {
            let q = &m.pts[p.first as usize..(p.first + p.n) as usize];
            let mut hit = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
            for i in 0..q.len() {
                let (a, b) = (q[i], q[(i + 1) % q.len()]);
                if (a[2] <= z) == (b[2] <= z) { continue }
                let c = lerp(a, b, (z - a[2]) / (b[2] - a[2]));
                hit = [hit[0].min(c[0]), hit[1].min(c[1]), hit[2].max(c[0]), hit[3].max(c[1])];
            }
            if (hit[2] - hit[0]).max(hit[3] - hit[1]) > 0.35 { r = [r[0].min(hit[0]), r[1].min(hit[1]), r[2].max(hit[2]), r[3].max(hit[3])] }
        }
        if r[2] - r[0] < 2.0 || r[3] - r[1] < 2.0 { continue }
        match out.last_mut() {
            Some(l) if l.1 == f && (0..4).all(|k| (l.2[k] - r[k]).abs() < 0.5) => l.1 = f + 1,
            _ => out.push((f, f + 1, r)),
        }
    }
    out
}
/// Where a building stands: its centre in the town's metres (east, north), its turn (radians, counter-clockwise), and
/// its own batch of paint: what its colours are multiplied by (1 = as designed). `quad`, when given, takes the place of
/// centre and turn: the design's width and depth and the four corners its plan is bent to (fit.rs Seat::quad).
/// `upto`: only what is below this height (metres over its own foot) is drawn: a building going up.
#[derive(Clone, Copy, Debug)]
pub struct Place { pub x: f64, pub y: f64, pub z: f64, pub rot: f64, pub tone: [f64; 3], pub quad: Option<(f64, f64, [[f64; 2]; 4])>, pub upto: f64 }
impl Default for Place { fn default() -> Place { Place { x: 0.0, y: 0.0, z: 0.0, rot: 0.0, tone: [1.0; 3], quad: None, upto: f64::INFINITY } } }
impl Place {
    /// A point of the design (metres, its own middle) in the town (east, north, up).
    pub fn stand(&self, p: V3) -> V3 {
        match self.quad {
            Some((w, d, q)) => {
                let (s, t) = (p[0] / w + 0.5, p[1] / d + 0.5);
                let k = [(1.0 - s) * (1.0 - t), s * (1.0 - t), s * t, (1.0 - s) * t];
                [(0..4).map(|i| k[i] * q[i][0]).sum(), (0..4).map(|i| k[i] * q[i][1]).sum(), self.z + p[2]]
            }
            None => { let (c, s) = (self.rot.cos(), self.rot.sin()); [self.x + p[0] * c - p[1] * s, self.y + p[0] * s + p[1] * c, self.z + p[2]] }
        }
    }
}

pub fn normal(p: &[V3]) -> V3 {
    // Newell: right for any flat outline, also one with a notch
    let mut n = [0.0; 3];
    for i in 0..p.len() {
        let (a, b) = (p[i], p[(i + 1) % p.len()]);
        n[0] += (a[1] - b[1]) * (a[2] + b[2]);
        n[1] += (a[2] - b[2]) * (a[0] + b[0]);
        n[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    let l = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
    if l < 1e-12 { [0.0; 3] } else { [n[0] / l, n[1] / l, n[2] / l] }
}
/// Corner numbers of the triangles that fill a flat outline: a fan if it is convex, else ears cut off one by one.
pub fn triangles(p: &[V3], n: V3, out: &mut Vec<[usize; 3]>) {
    let k = p.len();
    if k == 3 { out.push([0, 1, 2]); return }
    // drop the axis the face looks along most
    let (a, b) = if n[0].abs() >= n[1].abs() && n[0].abs() >= n[2].abs() { (1, 2) } else if n[1].abs() >= n[2].abs() { (2, 0) } else { (0, 1) };
    let s = if n[0].abs() >= n[1].abs() && n[0].abs() >= n[2].abs() { n[0] } else if n[1].abs() >= n[2].abs() { n[1] } else { n[2] }.signum();
    let turn = |i: usize, j: usize, l: usize| ((p[j][a] - p[i][a]) * (p[l][b] - p[i][b]) - (p[j][b] - p[i][b]) * (p[l][a] - p[i][a])) * s;
    if (0..k).all(|i| turn(i, (i + 1) % k, (i + 2) % k) >= -1e-9) {
        for i in 1..k - 1 { out.push([0, i, i + 1]) }
        return;
    }
    let mut left: Vec<usize> = (0..k).collect();
    while left.len() > 3 {
        let m = left.len();
        let ear = (0..m).find(|&q| {
            let (i, j, l) = (left[(q + m - 1) % m], left[q], left[(q + 1) % m]);
            turn(i, j, l) > 1e-12 && !left.iter().any(|&t| t != i && t != j && t != l && turn(i, j, t) > 1e-12 && turn(j, l, t) > 1e-12 && turn(l, i, t) > 1e-12)
        }).unwrap_or(0);
        out.push([left[(ear + m - 1) % m], left[ear], left[(ear + 1) % m]]);
        left.remove(ear);
    }
    out.push([left[0], left[1], left[2]]);
}

impl Out {
    /// Adds one building, in one finish, where it stands.
    pub fn put(&mut self, m: &Mesh, key: &str, finish: usize, at: Place) {
        let pos = |p: V3| [p[0] as f32, p[2] as f32, -p[1] as f32];
        let shade = |v: u8, k: usize| (v as f64 * at.tone[k] + 0.5).clamp(0.0, 255.0) as u8;
        let look: Vec<Option<&Mat>> = m.mats.iter().map(|n| mats::find(key, finish, n)).collect();
        for (i, l) in look.iter().enumerate() { if l.is_none() { let n = format!("{key} {finish} {}", m.mats[i]); if !self.missing.contains(&n) { self.missing.push(n) } } }
        let soft: Vec<bool> = m.mats.iter().map(|n| m.soft.iter().any(|q| q == n)).collect();
        // planting: corners that meet share one, shaded round
        let mut weld: HashMap<(u8, bool, [i32; 3]), usize> = HashMap::new();
        let mut round: Vec<(bool, usize, V3)> = vec![];
        let mut tri = vec![];
        let mut town: Vec<V3> = vec![];
        let mut id: Vec<i32> = vec![];
        let (mut cut_pts, mut cut_uv): (Vec<V3>, Vec<V2>) = (vec![], vec![]);
        for p in &m.polys {
            let range = p.first as usize..(p.first + p.n) as usize;
            let (mut pts, mut uvs) = (&m.pts[range.clone()], &m.uv[range]);
            if pts.iter().any(|q| q[2] > at.upto) {
                cut(pts, uvs, at.upto, false, &mut cut_pts, &mut cut_uv);
                if cut_pts.len() < 3 { continue }
                (pts, uvs) = (&cut_pts, &cut_uv);
            }
            let n = normal(pts);
            if n == [0.0; 3] { continue }
            tri.clear();
            triangles(pts, n, &mut tri);
            town.clear();
            town.extend(pts.iter().map(|q| at.stand(*q)));
            let n = normal(&town);
            match look[p.mat as usize] {
                Some(Mat::Wall(fam, tint)) => {
                    let k = match self.glass.iter().position(|g| g.0 == *fam) { Some(k) => k, None => { self.glass.push((fam.clone(), Surface::default())); self.glass.len() - 1 } };
                    let g = &mut self.glass[k].1;
                    let first = g.v.len() as i32;
                    for (j, q) in town.iter().enumerate() {
                        let u = uvs[j];
                        g.v.push(pos(*q)); g.n.push(pos(n)); g.c.push([tint[0], tint[1], tint[2], 32]);
                        g.uv.push([u[0] as f32, u[1] as f32]); g.uv2.push(p.uv2);
                    }
                    // Godot's front faces wind clockwise
                    for t in &tri { g.i.extend([first + t[0] as i32, first + t[2] as i32, first + t[1] as i32]) }
                }
                other => {
                    let (col, a) = match other { Some(Mat::Paint(c, k)) => ([shade(c[0], 0), shade(c[1], 1), shade(c[2], 2)], *k), _ => ([255, 0, 255], 0) };
                    let o = if p.fine { &mut self.fine } else { &mut self.solid };
                    id.clear();
                    for q in town.iter() {
                        if soft[p.mat as usize] {
                            let g = [(q[0] * 500.0).round() as i32, (q[1] * 500.0).round() as i32, (q[2] * 500.0).round() as i32];
                            let e = *weld.entry((p.mat, p.fine, g)).or_insert_with(|| { o.v.push(pos(*q)); o.n.push([0.0; 3]); o.c.push([col[0], col[1], col[2], a]); round.push((p.fine, o.v.len() - 1, [0.0; 3])); round.len() - 1 });
                            for (x, y) in round[e].2.iter_mut().zip(n) { *x += y }
                            id.push(round[e].1 as i32);
                        } else {
                            o.v.push(pos(*q)); o.n.push(pos(n)); o.c.push([col[0], col[1], col[2], a]);
                            id.push(o.v.len() as i32 - 1);
                        }
                    }
                    for t in &tri { o.i.extend([id[t[0]], id[t[2]], id[t[1]]]) }
                }
            }
        }
        for (fine, i, n) in round {
            let l = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
            let o = if fine { &mut self.fine } else { &mut self.solid };
            o.n[i] = pos(if l < 1e-9 { [0.0, 0.0, 1.0] } else { [n[0] / l, n[1] / l, n[2] / l] });
        }
    }
    pub fn triangles(&self) -> usize { (self.solid.i.len() + self.fine.i.len() + self.glass.iter().map(|g| g.1.i.len()).sum::<usize>()) / 3 }
}
#[cfg(test)]
mod tests {
    #[test]
    fn a_building_going_up_stops_at_its_top() {
        let mut m = Mesh::new(0);
        m.bx("Wall", -5.0, -4.0, 0.0, 5.0, 4.0, 7.1, "b");
        m.bx("Wall", -3.0, -2.0, 7.1, 3.0, 2.0, 14.2, "b");
        let mut o = Out::default();
        o.put(&m, "x", 1, Place { upto: 10.0, ..Default::default() });
        let top = o.solid.v.iter().map(|v| v[1]).fold(0.0, f32::max);
        assert!((top - 10.0).abs() < 1e-3, "{top}");
        let p = plates(&m, 4, 3.55);
        assert_eq!(p, vec![(0, 2, [-5.0, -4.0, 5.0, 4.0]), (2, 4, [-3.0, -2.0, 3.0, 2.0])]);
    }
    use super::*;
    #[test]
    fn a_notched_outline_is_filled_once() {
        // an L: 3 by 3 with a 2 by 2 bite, area 5
        let p = [[0.0, 0.0, 0.0], [3.0, 0.0, 0.0], [3.0, 1.0, 0.0], [1.0, 1.0, 0.0], [1.0, 3.0, 0.0], [0.0, 3.0, 0.0]];
        let n = normal(&p);
        assert_eq!(n, [0.0, 0.0, 1.0]);
        let mut t = vec![];
        triangles(&p, n, &mut t);
        let area: f64 = t.iter().map(|q| { let (a, b, c) = (p[q[0]], p[q[1]], p[q[2]]); ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2.0 }).sum();
        assert_eq!((t.len(), area), (4, 5.0));
    }
}

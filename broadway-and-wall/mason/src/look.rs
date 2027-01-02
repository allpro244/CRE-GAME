//! A small picture maker for the design tool: sun, shadow, sky light, one building on a plain street.
use mason::out::{Out, Surface};

pub struct Cam { pub dist: f64, pub yaw: f64, pub pitch: f64, pub zoom: f64, pub size: usize, pub screen: f64, pub eye: Option<Eye> }
/// Somebody standing (or flying) at `at` who looks at `to`, both in the design's own metres (east, north, up).
#[derive(Clone, Copy)]
pub struct Eye { pub at: [f64; 3], pub to: [f64; 3], pub lens: f64, pub w: usize, pub h: usize }
type F3 = [f32; 3];
fn dot(a: F3, b: F3) -> f32 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
fn cross(a: F3, b: F3) -> F3 { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }
fn unit(a: F3) -> F3 { let l = dot(a, a).sqrt().max(1e-9); [a[0] / l, a[1] / l, a[2] / l] }
fn lin(c: u8) -> f32 { let c = c as f32 / 255.0; if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) } }

/// every triangle: corners, and for each pixel it covers, `each(x, y, depth, weights)`
fn raster(w: usize, h: usize, p: [F3; 3], mut each: impl FnMut(usize, usize, f32, F3)) {
    let ar = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]);
    if ar.abs() < 1e-9 { return }
    let lo = |k: usize| p[0][k].min(p[1][k]).min(p[2][k]);
    let hi = |k: usize| p[0][k].max(p[1][k]).max(p[2][k]);
    let (x0, x1) = (lo(0).floor().max(0.0) as usize, (hi(0).ceil().max(0.0) as usize).min(w));
    let (y0, y1) = (lo(1).floor().max(0.0) as usize, (hi(1).ceil().max(0.0) as usize).min(h));
    for y in y0..y1 { for x in x0..x1 {
        let (u, v) = (x as f32 + 0.5, y as f32 + 0.5);
        let a = ((p[1][0] - u) * (p[2][1] - v) - (p[1][1] - v) * (p[2][0] - u)) / ar;
        let b = ((p[2][0] - u) * (p[0][1] - v) - (p[2][1] - v) * (p[0][0] - u)) / ar;
        let c = 1.0 - a - b;
        if a >= 0.0 && b >= 0.0 && c >= 0.0 { each(x, y, a * p[0][2] + b * p[1][2] + c * p[2][2], [a, b, c]) }
    } }
}
/// The frame a building fills on the player's screen: its middle, and the corners of the picture in pixels.
#[derive(Clone, Copy)]
pub struct Frame { mid: F3, a: [f32; 2], w: usize, h: usize, lo: F3, hi: F3 }
pub fn view(o: &Out, c: &Cam) -> (usize, usize, Vec<u8>) {
    let (w0, h0, im, _, _) = paint(o, c, None);
    let up = if c.eye.is_some() { 1 } else { (c.size as f32 / w0.max(h0) as f32).max(1.0).floor() as usize }; // small pictures are enlarged, not redrawn: the player's own pixels
    let (ow, oh) = (w0 * up, h0 * up);
    let mut out = vec![0u8; ow * oh * 3];
    for y in 0..h0 { for x in 0..w0 { for k in 0..3 { for dy in 0..up { for dx in 0..up { out[((y * up + dy) * ow + x * up + dx) * 3 + k] = (im[y * w0 + x][k] * 255.0 + 0.5) as u8 } } } } }
    (ow, oh, out)
}
/// How far two levels of one building are apart as the player sees them from the same place: the share of the outline that
/// moved (0 to 1), the change of the whole building's colour (steps of 255, worst channel), and the mean difference of
/// what is left after a blur of `soft` pixels (steps of 255).
pub fn differ(near: &Out, far: &Out, c: &Cam, soft: usize) -> [f32; 3] {
    let (w, h, a, ca, f) = paint(near, c, None);
    let (_, _, b, cb, _) = paint(far, c, Some(f));
    let (mut both, mut any, mut n) = (0.0, 0.0, 0.0f32);
    let (mut ma, mut mb) = ([0f32; 3], [0f32; 3]);
    for i in 0..w * h { both += ca[i].min(cb[i]); any += ca[i].max(cb[i]); if any > 0.0 { n += 0.0 } for k in 0..3 { ma[k] += a[i][k] * ca[i]; mb[k] += b[i][k] * cb[i] } }
    let (sa, sb) = (ca.iter().sum::<f32>().max(1.0), cb.iter().sum::<f32>().max(1.0));
    let shift = (0..3).map(|k| (ma[k] / sa - mb[k] / sb).abs() * 255.0).fold(0.0, f32::max);
    // blurred difference, over the building only
    let mut d: Vec<F3> = (0..w * h).map(|i| [0, 1, 2].map(|k| a[i][k] - b[i][k])).collect();
    for turn in 0..2 {
        let q = d.clone();
        for y in 0..h { for x in 0..w {
            let (mut s, mut c) = ([0f32; 3], 0.0);
            let r = soft as i32;
            for t in -r..=r { let (u, v) = if turn == 0 { (x as i32 + t, y as i32) } else { (x as i32, y as i32 + t) }; if u < 0 || v < 0 || u >= w as i32 || v >= h as i32 { continue } let e = q[v as usize * w + u as usize]; for k in 0..3 { s[k] += e[k] } c += 1.0 }
            d[y * w + x] = s.map(|t| t / c);
        } }
    }
    let mut sum = 0.0;
    for i in 0..w * h { let k = ca[i].max(cb[i]); if k > 0.0 { sum += k * (d[i][0].abs() + d[i][1].abs() + d[i][2].abs()) / 3.0; n += k } }
    [1.0 - both / any.max(1.0), shift, sum / n.max(1.0) * 255.0]
}
/// What materials that only the far building has should look like. Each of `without` is `far` with one of them black: what the
/// two differ by is its share of a pixel, and there it should be as light as what the near building shows. For each the light
/// it has and the light it should have, summed for red, green and blue.
pub fn tones(near: &Out, far: &Out, without: &[Out], c: &Cam) -> Vec<[F3; 2]> {
    let light = |v: F3| v.map(|v| if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) });
    let (_, _, a, _, f) = paint(near, c, None);
    let b = paint(far, c, Some(f)).2;
    without.iter().map(|w| {
        let (mut has, mut wants) = ([0f32; 3], [0f32; 3]);
        for (i, q) in paint(w, c, Some(f)).2.iter().enumerate().filter(|(i, q)| **q != b[*i]) {
            let (p, q, near) = (light(b[i]), light(*q), light(a[i]));
            let share = (0..3).map(|k| 1.0 - q[k] / p[k].max(1e-4)).fold(0.0, f32::max);
            for k in 0..3 { has[k] += share * p[k]; wants[k] += share * near[k] }
        }
        [has, wants]
    }).collect()
}
/// The share of a building's pixels where the player would look through a missing face at the inside of another (0 to 1).
/// The game does not draw the backs of faces, so this is where a hole would show.
/// With the box round what one sees there (metres of the design: x east, y north, z up).
pub fn holes(o: &Out, c: &Cam) -> (f32, [[f32; 3]; 2]) {
    let mut all: Vec<&Surface> = vec![&o.solid, &o.fine];
    all.extend(o.glass.iter().map(|g| &g.1));
    let (ya, pi) = ((c.yaw as f32).to_radians(), (c.pitch as f32).to_radians());
    let back = [ya.sin() * pi.cos(), pi.sin(), ya.cos() * pi.cos()];
    let (r, u) = { let r = unit(cross([0.0, 1.0, 0.0], back)); (r, cross(back, r)) };
    let k = 1.0 / (2.0 * c.dist * (36f64.to_radians()).tan() / c.screen) as f32;
    let proj = |v: F3| [dot(v, r) * k, -dot(v, u) * k, -dot(v, back)];
    let (mut a, mut b) = ([f32::MAX; 2], [f32::MIN; 2]);
    for s in &all { for v in &s.v { let p = proj(*v); for j in 0..2 { a[j] = a[j].min(p[j]); b[j] = b[j].max(p[j]) } } }
    if a[0] > b[0] { return (1.0, [[0.0; 3]; 2]) }
    // (a very large building is looked at a little coarser, which is much quicker: the share stays what it is)
    let less = (1.2e6 / ((b[0] - a[0]) * (b[1] - a[1])).max(1.0)).sqrt().min(1.0);
    let proj = |v: F3| [dot(v, r) * k * less, -dot(v, u) * k * less, -dot(v, back)];
    for j in 0..2 { a[j] *= less; b[j] *= less }
    let (w, h) = ((b[0] - a[0]) as usize + 3, (b[1] - a[1]) as usize + 3);
    let (mut zb, mut kind, mut seen) = (vec![f32::MAX; w * h], vec![0u8; w * h], vec![[0f32; 3]; w * h]);
    for s in &all { for t in s.i.chunks(3) {
        let p = [0, 1, 2].map(|j| { let q = proj(s.v[t[j] as usize]); [q[0] - a[0] + 1.0, q[1] - a[1] + 1.0, q[2]] });
        let behind = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]) < 0.0;
        // (a sheet's two sides lie together: the front one wins)
        raster(w, h, p, |x, y, z, q| { let i = y * w + x; let z = if behind { z + 0.02 } else { z }; if z < zb[i] { zb[i] = z; kind[i] = 1 + behind as u8; if behind { let v = [0, 1, 2].map(|k| (0..3).map(|j| q[j] * s.v[t[j] as usize][k]).sum::<f32>()); seen[i] = [v[0], -v[2], v[1]] } } });
    } }
    let n = kind.iter().filter(|k| **k > 0).count().max(1);
    let mut lim = [[f32::MAX; 3], [f32::MIN; 3]];
    for (_, v) in kind.iter().zip(&seen).filter(|k| *k.0 == 2) { for k in 0..3 { lim[0][k] = lim[0][k].min(v[k]); lim[1][k] = lim[1][k].max(v[k]) } }
    (kind.iter().filter(|k| **k == 2).count() as f32 / n as f32, lim)
}
/// A front with a strip of another colour up it: its finish, its side (0 to 3 round from the street), how much of the front
/// breaks the rhythm (0 to 1), where the strip is in metres along the side, and how far its paint is from that of the rest
/// (steps of CIE Lab: 10 is plain to see).
#[derive(Debug)]
pub struct Strip { pub finish: usize, pub side: usize, pub share: f64, pub from: f64, pub to: f64, pub off: f64 }
/// The fronts of a building with a strip of another colour: a stack of bays, a corner or a stair tower that does not wear the
/// wall. Looks straight at each side, without light or shadow, at the storeys between base and top, and takes the mean paint
/// of every stretch of `WIDE` metres. An even row of piers and panels comes back after a bay, whatever its colours; what does
/// not, for any width of a bay from 2.4 to 9 m, is a strip. The last metres at either end may be a plain corner pier.
pub fn strips(m: &mason::mesh::Mesh, key: &str, tall: f64) -> Vec<Strip> {
    const PX: f64 = 0.2;
    const WIDE: f64 = 1.8;
    const END: usize = 10;
    const PLAIN: f64 = 12.0;
    let lab = |c: [u8; 3]| {
        let [r, g, b] = c.map(|v| lin(v) as f64);
        let f = |t: f64| if t > 0.008856 { t.cbrt() } else { 7.787 * t + 16.0 / 116.0 };
        let (x, y, z) = (f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), f(0.2126 * r + 0.7152 * g + 0.0722 * b), f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089));
        [116.0 * y - 16.0, 500.0 * (x - y), 200.0 * (y - z)]
    };
    let apart = |a: &[f64; 3], b: &[f64; 3]| (0..3).map(|k| (a[k] - b[k]).powi(2)).sum::<f64>().sqrt();
    let (z0, z1) = (tall * 0.34, tall * 0.68);
    let mut out = vec![];
    for side in 0..4 {
        // (the side turned to the street: u along it, deep away from it)
        let turn = |p: [f64; 3]| match side { 0 => [p[0], p[1]], 1 => [p[1], -p[0]], 2 => [-p[0], -p[1]], _ => [-p[1], p[0]] };
        let (lo, hi) = m.pts.iter().filter(|p| p[2] > z0 && p[2] < z1).fold((f64::MAX, f64::MIN), |a, p| { let u = turn(*p)[0]; (a.0.min(u), a.1.max(u)) });
        if hi - lo < 14.0 { continue }
        let (w, h) = (((hi - lo) / PX).ceil() as usize, ((z1 - z0) / PX).ceil() as usize);
        let (mut deep, mut mat) = (vec![f32::MAX; w * h], vec![255u8; w * h]);
        for p in &m.polys {
            let pts: Vec<F3> = m.pts[p.first as usize..(p.first + p.n) as usize].iter().map(|q| { let t = turn(*q); [((t[0] - lo) / PX) as f32, ((q[2] - z0) / PX) as f32, t[1] as f32] }).collect();
            for k in 1..pts.len() - 1 { raster(w, h, [pts[0], pts[k], pts[k + 1]], |x, y, z, _| { let i = y * w + x; if z < deep[i] { deep[i] = z; mat[i] = p.mat } }) }
        }
        for finish in 1..=mason::mats::of(key).unwrap().len() {
            let paint: Vec<Option<[f64; 3]>> = m.mats.iter().map(|n| match mason::mats::find(key, finish, n) { Some(mason::mats::Mat::Paint(c, _)) => Some(lab(*c)), _ => None }).collect();
            let mut col = vec![[0f64; 4]; w];
            for y in 0..h { for x in 0..w { if let Some(c) = paint.get(mat[y * w + x] as usize).copied().flatten() { for k in 0..3 { col[x][k] += c[k] } col[x][3] += 1.0 } } }
            let r = (WIDE / PX / 2.0) as usize;
            let mean: Vec<[f64; 3]> = (0..w).filter_map(|x| {
                let s = col[x.saturating_sub(r)..(x + r + 1).min(w)].iter().fold([0f64; 4], |a, c| [0, 1, 2, 3].map(|k| a[k] + c[k]));
                (s[3] > 0.0).then(|| [s[0] / s[3], s[1] / s[3], s[2] / s[3]])
            }).collect();
            if mean.len() < w * 3 / 4 { continue }
            let mean = &mean[END..mean.len() - END];
            let mut mid = [0, 1, 2].map(|k| { let mut v: Vec<f64> = mean.iter().map(|c| c[k]).collect(); v.sort_by(f64::total_cmp); v[v.len() / 2] });
            // (the paint most of the front wears, not a mix of two)
            mid = *mean.iter().min_by(|a, b| apart(a, &mid).total_cmp(&apart(b, &mid))).unwrap();
            let Some((share, _)) = (12..=45.min(mean.len() / 2)).map(|p| { let n = mean.len() - p; ((0..n).filter(|x| apart(&mean[*x], &mean[*x + p]) > PLAIN).count() as f64 / n as f64, p) }).min_by(|a, b| a.0.total_cmp(&b.0)) else { continue };
            let far = (0..mean.len()).max_by(|a, b| apart(&mean[*a], &mid).total_cmp(&apart(&mean[*b], &mid))).unwrap();
            let off = apart(&mean[far], &mid);
            let like = |x: &usize| apart(&mean[*x], &mid) > off / 2.0;
            let from = (0..=far).rev().take_while(like).last().unwrap_or(far);
            let to = (far..mean.len()).take_while(like).last().unwrap_or(far);
            if share > 0.0 { out.push(Strip { finish, side, share, from: (from + END) as f64 * PX, to: (to + END + 1) as f64 * PX, off }) }
        }
    }
    out
}
/// The part of a triangle in front of somebody's eyes, as triangles of its corners' weights: all of it for the player's camera.
fn ahead(v: [F3; 3], eye: Option<(F3, F3)>) -> Vec<[F3; 3]> {
    let whole = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
    let Some((e, back)) = eye else { return vec![whole] };
    let z = v.map(|p| -dot([p[0] - e[0], p[1] - e[1], p[2] - e[2]], back) - 0.12);
    let mut out: Vec<F3> = vec![];
    for i in 0..3 {
        let j = (i + 1) % 3;
        if z[i] > 0.0 { out.push(whole[i]) }
        if (z[i] > 0.0) != (z[j] > 0.0) { let t = z[i] / (z[i] - z[j]); out.push([0, 1, 2].map(|k| whole[i][k] * (1.0 - t) + whole[j][k] * t)) }
    }
    (1..out.len().max(1) - (out.len() > 0) as usize).map(|k| [out[0], out[k], out[k + 1]]).collect()
}
/// what each coating lets through (mats.rs COATS; facades.gd GLAZING)
const TINT: [F3; 12] = [[0.98, 1.0, 0.97], [0.96, 0.99, 1.0], [0.57, 0.81, 1.0], [1.0, 0.69, 0.47], [0.77, 0.85, 0.89], [0.62, 0.97, 0.84], [1.0, 0.86, 0.65], [0.92, 0.90, 0.87], [0.38, 0.86, 0.70], [1.0, 0.95, 0.87], [0.35, 0.36, 0.38], [0.76, 1.0, 0.95]];
/// The picture itself: width, height, screen colours 0 to 1, how much of each pixel the building covers, and its frame.
fn paint(o: &Out, c: &Cam, same: Option<Frame>) -> (usize, usize, Vec<F3>, Vec<f32>, Frame) {
    let mut all: Vec<(&Surface, bool)> = vec![(&o.solid, false), (&o.fine, false)];
    all.extend(o.glass.iter().map(|g| (&g.1, true)));
    let (mut lo, mut hi) = ([f32::MAX; 3], [f32::MIN; 3]);
    for (s, _) in &all { for v in &s.v { for k in 0..3 { lo[k] = lo[k].min(v[k]); hi[k] = hi[k].max(v[k]) } } }
    let mut mid = [(lo[0] + hi[0]) / 2.0, hi[1] * 0.5, (lo[2] + hi[2]) / 2.0];
    if let Some(f) = same { mid = f.mid; lo = f.lo; hi = f.hi }
    // the player's camera: south east of the town, looking north west and down
    let (ya, pi) = ((c.yaw as f32).to_radians(), (c.pitch as f32).to_radians());
    let mut back = [ya.sin() * pi.cos(), pi.sin(), ya.cos() * pi.cos()];
    let own_eye = c.eye.map(|e| { let f = |p: [f64; 3]| [p[0] as f32, p[2] as f32, -p[1] as f32]; (f(e.at), f(e.to), e.w as f32 / 2.0 / (e.lens as f32 / 2.0).to_radians().tan()) });
    if let Some((e, t, _)) = own_eye { back = unit([e[0] - t[0], e[1] - t[1], e[2] - t[2]]) }
    let (r, u) = { let r = unit(cross([0.0, 1.0, 0.0], back)); (r, cross(back, r)) };
    // metres a pixel at the middle of the building, as on a screen `screen` pixels wide with a 72 degree lens
    let mpp = (2.0 * c.dist * (36f64.to_radians()).tan() / c.screen / c.zoom) as f32;
    let ground = Surface { v: vec![[lo[0] - 60.0, -0.02, lo[2] - 60.0], [hi[0] + 60.0, -0.02, lo[2] - 60.0], [hi[0] + 60.0, -0.02, hi[2] + 60.0], [lo[0] - 60.0, -0.02, hi[2] + 60.0]], n: vec![[0.0, 1.0, 0.0]; 4], c: vec![[98, 98, 100, 224]; 4], i: vec![0, 1, 2, 0, 2, 3], ..Default::default() };
    all.push((&ground, false));
    let proj = |v: F3| -> F3 { if let Some((e, _, k)) = own_eye { let q = [v[0] - e[0], v[1] - e[1], v[2] - e[2]]; let z = -dot(q, back); return [dot(q, r) * k / z, -dot(q, u) * k / z, z] }
        let q = [v[0] - mid[0], v[1] - mid[1], v[2] - mid[2]]; let z = dot(q, back); let k = c.dist as f32 / (c.dist as f32 - z).max(1.0) / mpp; [dot(q, r) * k, -dot(q, u) * k, -z] };
    let (mut a, mut b) = ([f32::MAX; 2], [f32::MIN; 2]);
    for (s, _) in &all[..all.len() - 1] { for v in &s.v { let p = proj(*v); for k in 0..2 { a[k] = a[k].min(p[k]); b[k] = b[k].max(p[k]) } } }
    let pad = 0.06 * (b[0] - a[0]).max(b[1] - a[1]) + 4.0;
    let (mut w0, mut h0) = ((b[0] - a[0] + 2.0 * pad) as usize, (b[1] - a[1] + 2.0 * pad) as usize);
    let mut a = [a[0] - pad, a[1] - pad];
    if let Some(f) = same { a = f.a; w0 = f.w; h0 = f.h }
    if let Some(e) = c.eye { w0 = e.w; h0 = e.h; a = [-(e.w as f32) / 2.0, -(e.h as f32) / 2.0] }
    let ss = 3usize; // corners smoothed three by three
    let (w, h) = (w0 * ss, h0 * ss);
    // shadow map
    let sun = unit([-0.38, 0.72, 0.58]);
    let (sr, su) = { let r = unit(cross([0.0, 1.0, 0.0], sun)); (r, cross(sun, r)) };
    let (mut sa, mut sb) = ([f32::MAX; 2], [f32::MIN; 2]);
    for (s, _) in &all[..all.len() - 1] { for v in &s.v { let p = [dot(*v, sr), dot(*v, su)]; for k in 0..2 { sa[k] = sa[k].min(p[k]); sb[k] = sb[k].max(p[k]) } } }
    // (as fine as four texels a pixel; more shows nothing, and this map is most of the work)
    let wide = (sb[0] - sa[0]).max(sb[1] - sa[1]);
    let m = if c.eye.is_some() { 2200 } else { ((wide / mpp * 4.0) as usize).clamp(256, 2200) };
    let sk = (m as f32 - 8.0) / wide;
    let sp = |v: F3| [(dot(v, sr) - sa[0]) * sk + 4.0, (dot(v, su) - sa[1]) * sk + 4.0, -dot(v, sun)];
    let mut sm = vec![f32::MAX; m * m];
    for (s, _) in &all[..all.len() - 1] { for t in s.i.chunks(3) { raster(m, m, [sp(s.v[t[0] as usize]), sp(s.v[t[1] as usize]), sp(s.v[t[2] as usize])], |x, y, z, _| { let q = &mut sm[y * m + x]; if z < *q { *q = z } }) } }
    let mut zb = vec![f32::MAX; w * h];
    let mut im = vec![[0.62f32, 0.70, 0.80]; w * h];
    let mut own = vec![0u8; w * h];
    let street = all.len() - 1;
    let sc = ss as f32;
    let to_eye = if own_eye.is_some() { 0.0 } else { c.dist as f32 };
    for (which, (s, glass)) in all.iter().enumerate() { for t in s.i.chunks(3) {
        let i = [t[0] as usize, t[1] as usize, t[2] as usize];
        for part in ahead(i.map(|k| s.v[k]), own_eye.map(|e| (e.0, back))) {
        let p: Vec<F3> = part.iter().map(|b| { let q = proj([0, 1, 2].map(|j| b[0] * s.v[i[0]][j] + b[1] * s.v[i[1]][j] + b[2] * s.v[i[2]][j])); [(q[0] - a[0]) * sc, (q[1] - a[1]) * sc, q[2]] }).collect();
        // back faces are not drawn, as in the game: a hole shows as a hole
        if (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]) < 0.0 { continue }
        let col = s.c[i[0]];
        raster(w, h, [p[0], p[1], p[2]], |x, y, _, k| {
            // (through a lens, what lies further off fills less of the picture: `z` is counted from the eye or, for the player's camera, from the middle)
            let q = [0, 1, 2].map(|j| k[j] / (to_eye + p[j][2]));
            let n = q[0] + q[1] + q[2];
            let (k, z) = (q.map(|v| v / n), 1.0 / n);
            if z >= zb[y * w + x] { return }
            let k = [0, 1, 2].map(|j| k[0] * part[0][j] + k[1] * part[1][j] + k[2] * part[2][j]);
            zb[y * w + x] = z;
            own[y * w + x] = (which != street) as u8;
            let mix = |f: &dyn Fn(usize) -> f32| k[0] * f(i[0]) + k[1] * f(i[1]) + k[2] * f(i[2]);
            let n = unit([mix(&|j| s.n[j][0]), mix(&|j| s.n[j][1]), mix(&|j| s.n[j][2])]);
            let v = [mix(&|j| s.v[j][0]), mix(&|j| s.v[j][1]), mix(&|j| s.v[j][2])];
            let q = sp([v[0] + n[0] * 0.12, v[1] + n[1] * 0.12, v[2] + n[2] * 0.12]);
            let (mut lit, mut cnt) = (0.0, 0.0);
            for dy in -1i32..=1 { for dx in -1i32..=1 { let (mx, my) = (q[0] as i32 + dx, q[1] as i32 + dy); cnt += 1.0; if mx < 0 || my < 0 || mx >= m as i32 || my >= m as i32 || sm[my as usize * m + mx as usize] > q[2] - 0.06 { lit += 1.0 } } }
            let l = dot(n, sun).max(0.0) * lit / cnt;
            let mut base = [lin(col[0]), lin(col[1]), lin(col[2])];
            if *glass {
                let (gu, gv) = (mix(&|j| s.uv[j][0]), mix(&|j| s.uv[j][1]));
                // (as walls.gdshader K_CURTAIN: a mullion every 1.6 m or so, a spandrel at each floor)
                let len = s.uv2[i[0]][0];
                let pane = len / (len / 1.6).round().max(1.0);
                let (fu, fv) = ((gu / pane).rem_euclid(1.0) * pane, (gv / 3.55).rem_euclid(1.0));
                let bar = fu.min(pane - fu) < 0.05 || fv < 0.22;
                base = if bar { [0.10, 0.11, 0.12] } else { [0.035, 0.05, 0.065] };
                // (glass by name: its coating, what is behind it and its metal, as mats.rs packs them; no two panes quite alike)
                if col[3] & mason::mats::NAMED == mason::mats::NAMED {
                    let (tint, behind, hi, lo) = (TINT[(col[0] & 15) as usize % 12], col[0] >> 4, col[1] as u32, col[2] as u32);
                    let metal = [(hi & 0xf8) as u8, ((hi & 7) << 5 | (lo & 0xe0) >> 3) as u8, ((lo & 31) << 3) as u8].map(lin);
                    let own = 0.75 + 0.5 * (((gu / 1.6).floor() * 7.31 + (gv / 3.55).floor() * 3.17).sin() * 43.7).rem_euclid(1.0);
                    let bar = behind < 3 && fu.min(pane - fu) < 0.035;
                    base = [0, 1, 2].map(|j| if bar { metal[j] } else if behind == 2 { metal[j] * 0.75 + 0.05 * tint[j] } else { tint[j] * 0.13 * own + 0.02 });
                }
            }
            let sky = 0.42 + 0.28 * n[1];
            for (j, t) in [(0usize, 1.0f32), (1, 0.96), (2, 0.90)] { im[y * w + x][j] = base[j] * (l * 1.9 * t + sky * [0.80, 0.93, 1.15][j]) }
        });
        }
    } }
    let (mut out, mut cover) = (vec![[0f32; 3]; w0 * h0], vec![0f32; w0 * h0]);
    for y in 0..h0 { for x in 0..w0 {
        let mut s = [0f32; 3];
        let mut n = 0u32;
        for dy in 0..ss { for dx in 0..ss { let j = (y * ss + dy) * w + x * ss + dx; for k in 0..3 { s[k] += im[j][k].min(1.4) } n += own[j] as u32 } }
        cover[y * w0 + x] = n as f32 / (ss * ss) as f32;
        out[y * w0 + x] = s.map(|t| { let v = (t / (ss * ss) as f32).clamp(0.0, 1.0); if v <= 0.0031308 { v * 12.92 } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 } });
    } }
    (w0, h0, out, cover, Frame { mid, a, w: w0, h: h0, lo, hi })
}
/// A PNG with no compression: the tool has no libraries.
pub fn png(w: usize, h: usize, rgb: &[u8]) -> Vec<u8> {
    let table: Vec<u32> = (0..256u32).map(|n| (0..8).fold(n, |c, _| if c & 1 == 1 { 0xedb88320 ^ (c >> 1) } else { c >> 1 })).collect();
    let chunk = |out: &mut Vec<u8>, kind: &[u8; 4], d: &[u8]| {
        out.extend((d.len() as u32).to_be_bytes());
        let at = out.len();
        out.extend(kind); out.extend(d);
        let c = out[at..].iter().fold(!0u32, |c, b| table[((c ^ *b as u32) & 255) as usize] ^ (c >> 8)) ^ !0;
        out.extend(c.to_be_bytes());
    };
    let mut raw = Vec::with_capacity((w * 3 + 1) * h);
    for y in 0..h { raw.push(0); raw.extend(&rgb[y * w * 3..(y + 1) * w * 3]) }
    let mut z = vec![0x78, 1];
    let n = raw.chunks(65535).count();
    for (i, c) in raw.chunks(65535).enumerate() { z.push((i + 1 == n) as u8); z.extend((c.len() as u16).to_le_bytes()); z.extend((!(c.len() as u16)).to_le_bytes()); z.extend(c) }
    let (mut a, mut b) = (1u32, 0u32);
    for x in &raw { a = (a + *x as u32) % 65521; b = (b + a) % 65521 }
    z.extend(((b << 16) | a).to_be_bytes());
    let mut out = vec![137, 80, 78, 71, 13, 10, 26, 10];
    let mut head = vec![];
    head.extend((w as u32).to_be_bytes()); head.extend((h as u32).to_be_bytes()); head.extend([8, 2, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &head); chunk(&mut out, b"IDAT", &z); chunk(&mut out, b"IEND", &[]);
    out
}

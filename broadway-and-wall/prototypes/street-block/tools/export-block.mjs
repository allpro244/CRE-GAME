// Export one city block from the game's own generator, in local metres, for the
// street-level prototype: the block's lots and buildings in full, and the
// neighbouring blocks (outline + building massing) as context.
// Frame: the block's street grid is turned square, x = along the block,
// y = across it (north-ish), metres, origin at the block's centre.
// Usage: node export-block.mjs [seed] [block] [radius] > block.json
import { makeCity } from "../../../src/citygen/index.mjs";
const seed = Number(process.argv[2] ?? 12345), block = process.argv[3] ?? "100019";
const radius = Number(process.argv[4] ?? 170);
const c = makeCity("somewhere", seed);
const feats = c.parcelFeatures.features;
const mine = feats.filter(f => String(f.properties.bbl).startsWith(block));
if (!mine.length) throw new Error("no such block");
let lo = 0, la = 0, n = 0;
for (const f of mine) for (const [x, y] of f.geometry.coordinates[0]) { lo += x; la += y; n++; }
lo /= n; la /= n;
const kx = 111320 * Math.cos(la * Math.PI / 180), ky = 110540;
const toM = ([x, y]) => [(x - lo) * kx, (y - la) * ky];
// grid angle: the longest edge of the block's first lot
const r0 = mine[0].geometry.coordinates[0].map(toM);
let best = 0, ang = 0;
for (let i = 0; i + 1 < r0.length; i++) {
  const dx = r0[i + 1][0] - r0[i][0], dy = r0[i + 1][1] - r0[i][1], L = Math.hypot(dx, dy);
  if (L > best) { best = L; ang = Math.atan2(dy, dx); }
}
// fold to (-45°, 45°] so the block stays roughly where it was
while (ang > Math.PI / 4) ang -= Math.PI / 2;
while (ang <= -Math.PI / 4) ang += Math.PI / 2;
const ca = Math.cos(-ang), sa = Math.sin(-ang);
const P = ll => { const [x, y] = toM(ll); return [+(x * ca - y * sa).toFixed(2), +(x * sa + y * ca).toFixed(2)]; };
const ring = r => { const p = r.map(P); const a = p[0], b = p[p.length - 1]; if (a[0] === b[0] && a[1] === b[1]) p.pop(); return p; };
const bbox = pts => { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(v => +v.toFixed(2)); };
const blockKey = bbl => String(bbl).slice(0, 6);
// neighbouring blocks: every block with a lot inside the radius
const byBlock = new Map();
for (const f of feats) {
  const k = blockKey(f.properties.bbl), r = ring(f.geometry.coordinates[0]);
  (byBlock.get(k) ?? byBlock.set(k, []).get(k)).push({ f, r });
}
const near = [...byBlock].filter(([k, lots]) => k !== block && lots.some(l => l.r.some(([x, y]) => Math.hypot(x, y) < radius)));
const nearSet = new Set(near.map(([k]) => k));
const bld = b => ({ bbl: b.b, cls: b.c, year: b.y, floors: b.f, base: b.z0, height: b.z1, ring: ring(b.r) });
const out = {
  source: { city: "somewhere", seed, block, name: c.name, gridAngleDeg: +(ang * 180 / Math.PI).toFixed(2) },
  block: {
    outline: bbox(mine.flatMap(f => ring(f.geometry.coordinates[0]))),
    parcels: mine.map(f => ({ bbl: String(f.properties.bbl), address: f.properties.address, cls: f.properties.class, ring: ring(f.geometry.coordinates[0]) })),
    buildings: c.buildings3d.filter(b => blockKey(b.b) === block).map(bld),
  },
  context: near.map(([k, lots]) => ({
    block: k,
    outline: bbox(lots.flatMap(l => l.r)),
    buildings: c.buildings3d.filter(b => blockKey(b.b) === k).map(bld),
  })),
};
console.log(JSON.stringify(out));

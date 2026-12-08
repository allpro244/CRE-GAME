// THE NEWEST PAGES (owner, 2026-12-08: "newer types of facades and styles,
// for modern buildings"). What the 2005-2025 tower and mid-rise actually wore
// that the glass and contemporary shelves left out: the condo tower's slab
// edges and glass balconies (and the wave of them), the building-integrated
// solar wall, ETFE cushions, the concrete exoskeleton lattice, the braced
// tube, the perforated metal scrim and dichroic glass. Each is a texture over
// the same two-bay, two-floor tile the rest of the book uses; nothing here is
// priced.
import type { BookEntry } from "./types";
import { TILE, P, type FamilySpec, type Painter, type PaintCtx } from "../facades";

type RGB = [number, number, number];
type Win = FamilySpec["win"];
const T = TILE, TAU = Math.PI * 2;
const MK_TRIM = "rgb(0,255,0)", MK_ACC = "rgb(0,0,255)";
const cl = (x: number) => Math.max(0, Math.min(255, x)) | 0;
const rgb = (c: RGB, v = 1) => `rgb(${cl(c[0] * v)},${cl(c[1] * v)},${cl(c[2] * v)})`;
const rgba = (c: RGB, a: number, v = 1) => `rgba(${cl(c[0] * v)},${cl(c[1] * v)},${cl(c[2] * v)},${a})`;
/** Paint a shape in colour and, where it is a paintable part, in the mask. */
function fillBoth(g: CanvasRenderingContext2D, pc: PaintCtx | undefined, col: string, mk: string | null, x: number, y: number, w: number, h: number) {
  g.fillStyle = col; g.fillRect(x, y, w, h);
  if (pc && mk) { pc.m.fillStyle = mk; pc.m.fillRect(x, y, w, h); }
}
const proud = (pc: PaintCtx | undefined, x: number, y: number, w: number, h: number) => { if (pc) { pc.hg.fillStyle = "#ffffff"; pc.hg.fillRect(x, y, w, h); } };
/** A plain dark field: the rooms and slabs behind glass. */
const flat = (c: RGB): Painter => (g, w, h) => { g.fillStyle = rgb(c); g.fillRect(0, 0, w, h); };
/** A soft shadow cast down the canvas from y, d texels deep. */
const castDown = (g: CanvasRenderingContext2D, x: number, y: number, w: number, d: number, a = 0.4) => {
  const sg = g.createLinearGradient(0, y, 0, y + d);
  sg.addColorStop(0, `rgba(0,0,0,${a})`); sg.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = sg; g.fillRect(x, y, w, d);
};

// ---------------------------------------------------------------------------
// CONDO BALCONIES
// ---------------------------------------------------------------------------
const W_BAL: Win = { x0: 0.02, x1: 0.98, y0: 0.06, y1: 0.99 };
/**
 * Window-wall glass behind a projecting slab at every floor, its edge painted,
 * a glass balustrade standing on it, and its shadow on the glass below.
 * `mode`: every bay; every other bay staggered floor to floor; or the wave,
 * the slab edge swinging in and out across the face (the 2009 Chicago tower).
 */
const balOver = (slab: RGB, rail: RGB, railA: number, mode: "all" | "stagger" | "wave"): Painter => (g, w, h, _r, pc) => {
  const sh = 9, rh = T * 0.27;
  for (let by = 0; by < 2; by++) {
    const fy = by * T + T;          // the floor line: the bottom of this storey on the canvas
    if (mode === "wave") {
      // the slab's edge as a curve: deeper slabs drawn taller, and one curve per floor, offset
      const amp = 7, ph = by * 1.9;
      const yAt = (x: number) => fy - sh - amp * (0.5 + 0.5 * Math.sin((x / w) * TAU + ph));
      // the rail: frosted, following the edge
      g.beginPath(); g.moveTo(0, yAt(0) - rh);
      for (let x = 0; x <= w; x += 4) g.lineTo(x, yAt(x) - rh);
      for (let x = w; x >= 0; x -= 4) g.lineTo(x, yAt(x));
      g.closePath(); g.fillStyle = rgba(rail, railA); g.fill();
      // the slab
      g.beginPath(); g.moveTo(0, yAt(0));
      for (let x = 0; x <= w; x += 4) g.lineTo(x, yAt(x));
      g.lineTo(w, fy); g.lineTo(0, fy); g.closePath();
      g.fillStyle = rgb(slab); g.fill();
      if (pc) { pc.m.fillStyle = MK_TRIM; pc.m.fill(); pc.hg.fillStyle = "#ffffff"; pc.hg.fill(); }
      g.fillStyle = rgba([255, 255, 255], 0.35);
      for (let x = 0; x < w; x += 4) g.fillRect(x, yAt(x), 4, 1.5);
      castDown(g, 0, fy % h, w, 26, 0.36);
      continue;
    }
    for (let bx = 0; bx < 2; bx++) {
      if (mode === "stagger" && (bx + by) % 2) {
        // no balcony on this bay: only the slab edge, flush, and a thinner line
        fillBoth(g, pc, rgb(slab, 0.92), MK_TRIM, bx * T, fy - 5, T, 5);
        continue;
      }
      const x0 = bx * T;
      // the glass balustrade: a sheet with a top rail and posts
      g.fillStyle = rgba(rail, railA); g.fillRect(x0, fy - sh - rh, T, rh);
      fillBoth(g, pc, rgb(slab, 1.05), MK_TRIM, x0, fy - sh - rh, T, 2.5);
      g.fillStyle = rgba([40, 44, 48], 0.55);
      for (let px = x0 + 3; px < x0 + T; px += T / 3) g.fillRect(px, fy - sh - rh, 2, rh);
      // the slab edge, lit on its top
      fillBoth(g, pc, rgb(slab), MK_TRIM, x0, fy - sh, T, sh);
      g.fillStyle = rgba([255, 255, 255], 0.35); g.fillRect(x0, fy - sh, T, 1.5);
      proud(pc, x0, fy - sh, T, sh);
      // its shadow on the storey below (the top of the next canvas floor, wrapping)
      castDown(g, x0, fy % h, T, 24, 0.38);
    }
  }
};

// ---------------------------------------------------------------------------
// SOLAR WALL
// ---------------------------------------------------------------------------
const W_PV: Win = { x0: 0.0, x1: 1.0, y0: 0.5, y1: 0.95 };
/** Building-integrated photovoltaic spandrels: cells in a grid, silver bus ribbons, the module frames. */
const pvWall = (cell: RGB, line: RGB, frame: RGB): Painter => (g, w, h, rnd, pc) => {
  g.fillStyle = rgb(frame); g.fillRect(0, 0, w, h);
  const cs = 10;
  for (let y = 1; y < h; y += cs + 1) for (let x = 1; x < w; x += cs + 1) {
    const v = 0.9 + rnd() * 0.16;
    g.fillStyle = rgb(cell, v); g.fillRect(x, y, cs, cs);
    // the bus ribbons: two fine silver lines down each cell
    g.fillStyle = rgba(line, 0.55); g.fillRect(x + 3, y, 0.8, cs); g.fillRect(x + 7, y, 0.8, cs);
  }
  // the module frames, every half bay
  for (let x = 0; x < w; x += T / 2) fillBoth(g, pc, rgb(frame, 1.2), MK_ACC, x, 0, 2, h);
  for (let by = 0; by < 2; by++) fillBoth(g, pc, rgb(frame, 1.2), MK_ACC, 0, by * T + T - 2, w, 2);
};

// ---------------------------------------------------------------------------
// ETFE CUSHIONS
// ---------------------------------------------------------------------------
const W_ETFE: Win = { x0: 0.18, x1: 0.82, y0: 0.24, y1: 0.8 };
/** Inflated foil cushions in an aluminium grid: a soft highlight on each, the windows only faint behind. */
const etfeOver = (foil: RGB, a: number, frame: RGB, dots: boolean, diamond: boolean): Painter => (g, w, h, _r, pc) => {
  const n = 2, cw = w / (2 * n), chh = h / (2 * n);
  for (let j = 0; j < 2 * n; j++) for (let i = 0; i < 2 * n; i++) {
    const x = i * cw, y = j * chh, cx = x + cw / 2, cy = y + chh / 2;
    g.beginPath();
    if (diamond) { g.moveTo(cx, y + 1); g.lineTo(x + cw - 1, cy); g.lineTo(cx, y + chh - 1); g.lineTo(x + 1, cy); g.closePath(); }
    else { g.ellipse(cx, cy, cw / 2 - 2, chh / 2 - 2, 0, 0, TAU); }
    const rg = g.createRadialGradient(cx - cw * 0.15, cy - chh * 0.2, 1, cx, cy, Math.max(cw, chh) * 0.6);
    rg.addColorStop(0, rgba(foil, Math.min(1, a + 0.3), 1.15)); rg.addColorStop(0.6, rgba(foil, a)); rg.addColorStop(1, rgba(foil, a + 0.1, 0.8));
    g.fillStyle = rg; g.fill();
    if (dots) {
      // a printed dot pattern on the outer foil, shading the room behind
      g.save(); g.clip(); g.fillStyle = rgba(foil, 0.5, 1.1);
      for (let yy = y + 2; yy < y + chh; yy += 4) for (let xx = x + 2 + ((yy / 4) % 2) * 2; xx < x + cw; xx += 4) { g.beginPath(); g.arc(xx, yy, 1.1, 0, TAU); g.fill(); }
      g.restore();
    }
  }
  // the clamping frames between cushions
  g.strokeStyle = rgb(frame); g.lineWidth = 2.5;
  for (let i = 0; i <= 2 * n; i++) {
    if (diamond) continue;
    g.beginPath(); g.moveTo(i * cw, 0); g.lineTo(i * cw, h); g.stroke();
    g.beginPath(); g.moveTo(0, i * chh); g.lineTo(w, i * chh); g.stroke();
  }
  if (pc) { pc.m.strokeStyle = MK_ACC; pc.m.lineWidth = 2.5; for (let i = 0; i <= 2 * n && !diamond; i++) { pc.m.beginPath(); pc.m.moveTo(i * cw, 0); pc.m.lineTo(i * cw, h); pc.m.stroke(); } }
};

// ---------------------------------------------------------------------------
// CONCRETE EXOSKELETON
// ---------------------------------------------------------------------------
const W_LAT: Win = { x0: 0.0, x1: 1.0, y0: 0.0, y1: 1.0 };
/**
 * A structural lattice of white concrete standing in front of the glass: a
 * honeycomb, or a diamond grid. The cells are glazed behind; the lattice
 * throws a shadow to one side, and is the paintable trim.
 */
const latOver = (col: RGB, bar: number, kind: "hex" | "diamond"): Painter => (g, w, h, _r, pc) => {
  const path = (ctx: CanvasRenderingContext2D) => {
    ctx.beginPath();
    if (kind === "diamond") {
      // two diagonals per bay and floor: a diamond at each window
      for (let k = -2; k <= 4; k++) {
        ctx.moveTo(k * T, 0); ctx.lineTo(k * T + h, h);
        ctx.moveTo(k * T, 0); ctx.lineTo(k * T - h, h);
      }
    } else {
      // a honeycomb, flat-topped, four cells across the tile and two up each floor
      const r = w / 6, dx = r * 1.5, dy = r * Math.sqrt(3);
      for (let i = -1; i < w / dx + 1; i++) for (let j = -1; j < h / dy + 1; j++) {
        const cx = i * dx, cy = j * dy + (i % 2 ? dy / 2 : 0);
        for (let a = 0; a < 6; a++) {
          const a0 = (a / 6) * TAU, a1 = ((a + 1) / 6) * TAU;
          ctx.moveTo(cx + r * Math.cos(a0), cy + r * Math.sin(a0));
          ctx.lineTo(cx + r * Math.cos(a1), cy + r * Math.sin(a1));
        }
      }
    }
  };
  // the shadow first, a few texels off, then the lattice itself
  g.save(); g.translate(bar * 0.6, bar * 0.6); path(g); g.strokeStyle = "rgba(0,0,0,0.35)"; g.lineWidth = bar; g.stroke(); g.restore();
  path(g); g.strokeStyle = rgb(col); g.lineWidth = bar; g.lineCap = "round"; g.stroke();
  g.save(); g.translate(-bar * 0.2, -bar * 0.2); path(g); g.strokeStyle = rgba([255, 255, 255], 0.18); g.lineWidth = bar * 0.25; g.stroke(); g.restore();
  if (pc) {
    path(pc.m); pc.m.strokeStyle = MK_TRIM; pc.m.lineWidth = bar; pc.m.stroke();
    path(pc.hg); pc.hg.strokeStyle = "#ffffff"; pc.hg.lineWidth = bar; pc.hg.stroke();
  }
};

// ---------------------------------------------------------------------------
// BRACED TUBE
// ---------------------------------------------------------------------------
const W_BR: Win = { x0: 0.04, x1: 0.96, y0: 0.2, y1: 0.98 };
/** The braced tube: one great X across two bays and two floors, and the tie beam where it lands. */
const braceOver = (steel: RGB, bw: number): Painter => (g, w, h, _r, pc) => {
  const seg = (x0: number, y0: number, x1: number, y1: number) => {
    for (const [ctx, col, lw] of [[g, "rgba(0,0,0,0.32)", bw + 4], [g, rgb(steel), bw], [g, rgba([255, 255, 255], 0.2), bw * 0.25]] as [CanvasRenderingContext2D, string, number][]) {
      ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }
    if (pc) for (const [ctx, col] of [[pc.m, MK_ACC], [pc.hg, "#ffffff"]] as [CanvasRenderingContext2D, string][]) {
      ctx.strokeStyle = col; ctx.lineWidth = bw; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }
  };
  seg(0, 0, w, h); seg(w, 0, 0, h);
  // the X's ends ride past the tile so the next one meets it cleanly
  seg(-w, -h, 0, 0); seg(w, h, 2 * w, 2 * h);
  fillBoth(g, pc, rgb(steel), MK_ACC, 0, h - bw, w, bw); fillBoth(g, pc, rgb(steel), MK_ACC, 0, 0, w, bw * 0.6);
  // the columns at the corners of the tube
  fillBoth(g, pc, rgb(steel, 0.9), MK_ACC, 0, 0, bw * 0.8, h); fillBoth(g, pc, rgb(steel, 0.9), MK_ACC, w - bw * 0.8, 0, bw * 0.8, h);
};

// ---------------------------------------------------------------------------
// PERFORATED SCRIM
// ---------------------------------------------------------------------------
const W_PERF: Win = { x0: 0.08, x1: 0.92, y0: 0.12, y1: 0.92 };
/**
 * A perforated metal screen hung in front of the glass. The holes grow and
 * shrink in a slow wave across the face (the image the fabricator punched),
 * and one panel in four is hinged open, showing the window clear.
 */
const perfOver = (metal: RGB, hole: RGB, pitch: number, open: boolean): Painter => (g, w, h, _r, pc) => {
  const sheet = (x: number, y: number, ww: number, hh: number) => {
    g.fillStyle = rgb(metal); g.fillRect(x, y, ww, hh);
    if (pc) { pc.m.fillStyle = MK_ACC; pc.m.fillRect(x, y, ww, hh); pc.hg.fillStyle = "#ffffff"; pc.hg.fillRect(x, y, ww, hh); }
    for (let yy = y + pitch / 2; yy < y + hh; yy += pitch) for (let xx = x + pitch / 2 + ((yy / pitch) % 2) * (pitch / 2); xx < x + ww; xx += pitch) {
      const t = 0.5 + 0.5 * Math.sin((xx / w) * TAU + (yy / h) * TAU * 0.5);
      const r = pitch * (0.12 + 0.3 * t);
      g.fillStyle = rgb(hole, 0.8 + 0.3 * t); g.beginPath(); g.arc(xx, yy, r, 0, TAU); g.fill();
    }
    g.fillStyle = rgba([255, 255, 255], 0.25); g.fillRect(x, y, ww, 1.5);
    g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(x + ww - 1.5, y, 1.5, hh);
  };
  for (let by = 0; by < 2; by++) for (let bx = 0; bx < 2; bx++) {
    const x = bx * T, y = by * T;
    if (open && bx === 1 && by === 0) {
      // the open panel, folded back flat against its neighbour's edge
      sheet(x + T * 0.84, y, T * 0.16, T);
      castDown(g, x, y + T - 4, T * 0.84, 4, 0.2);
      continue;
    }
    sheet(x + 1, y + 1, T - 2, T - 2);
  }
};

// ---------------------------------------------------------------------------
// DICHROIC GLASS
// ---------------------------------------------------------------------------
const W_DI: Win = { x0: 0.03, x1: 0.97, y0: 0.14, y1: 0.99 };
/**
 * Dichroic glass: a coating that transmits one colour and reflects its
 * complement, so each pane shifts hue with the angle. Drawn as a slanting
 * band of two colours across every lite, never the same on two panes.
 */
const diOver = (a: RGB, b: RGB, c: RGB, strength: number, fins: RGB | null): Painter => (g, _w, h, _r, pc) => {
  for (let by = 0; by < 2; by++) for (let bx = 0; bx < 2; bx++) {
    const x = bx * T, y = by * T, k = (bx * 3 + by * 5) % 4;
    const gr = g.createLinearGradient(x + (k - 2) * 20, y, x + T + (2 - k) * 14, y + T);
    gr.addColorStop(0, rgba(a, strength)); gr.addColorStop(0.45 + k * 0.05, rgba(b, strength)); gr.addColorStop(1, rgba(c, strength));
    g.globalCompositeOperation = "overlay"; g.fillStyle = gr; g.fillRect(x, y, T, T);
    g.globalCompositeOperation = "source-over";
    g.fillStyle = rgba(b, strength * 0.35); g.fillRect(x, y, T, T);
  }
  if (fins) for (let bx = 0; bx <= 2; bx++) {
    const x = bx * T;
    const sg = g.createLinearGradient(x, 0, x + 24, 0); sg.addColorStop(0, "rgba(0,0,0,0.3)"); sg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = sg; g.fillRect(x, 0, 24, h);
    // the fin is the dichroic glass itself, edge-on: a bright stripe of colour
    const fg = g.createLinearGradient(0, 0, 0, h); fg.addColorStop(0, rgb(a, 1.1)); fg.addColorStop(0.5, rgb(b, 1.1)); fg.addColorStop(1, rgb(c, 1.1));
    g.fillStyle = fg; g.fillRect(x - 3, 0, 6, h);
    if (pc) { pc.hg.fillStyle = "#ffffff"; pc.hg.fillRect(x - 3, 0, 6, h); }
  }
};


// ---------------------------------------------------------------------------
// THE SECOND BATCH (owner, 2026-12-08: "how many more quality styles can you add")
// ---------------------------------------------------------------------------

/** Pleated metal: vertical folds in the cladding, each fold one lit face and one shaded. */
const pleatWall = (c: RGB, pleat: number, light = 1.18, dark = 0.7): Painter => (g, w, h, rnd, pc) => {
  for (let x = 0; x < w; x += pleat) {
    fillBoth(g, pc, rgb(c, light), MK_ACC, x, 0, pleat / 2, h);
    fillBoth(g, pc, rgb(c, dark), MK_ACC, x + pleat / 2, 0, pleat / 2, h);
    g.fillStyle = rgba([255, 255, 255], 0.35); g.fillRect(x, 0, 1, h);
    if (pc) { const gr = pc.hg.createLinearGradient(x, 0, x + pleat, 0); gr.addColorStop(0, "#ffffff"); gr.addColorStop(0.5, "#9a9a9a"); gr.addColorStop(1, "#ffffff"); pc.hg.fillStyle = gr; pc.hg.fillRect(x, 0, pleat, h); }
  }
  for (let i = 0; i < 200; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.03})`; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
  // the panel joints at each floor
  for (let by = 0; by < 2; by++) { g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(0, by * T + T - 1.5, w, 1.5); }
};

/** Undulating fins: one blade at every quarter bay, its depth (so its shadow and lit edge) swelling and shrinking across the face. */
const waveFinOver = (col: RGB, n: number, phase: number): Painter => (g, w, h, _r, pc) => {
  const step = w / n;
  for (let i = 0; i <= n; i++) {
    const x = i * step, d = 0.5 + 0.5 * Math.sin((i / n) * TAU + phase);
    const sw = 6 + 26 * d;
    const sg = g.createLinearGradient(x, 0, x + sw, 0); sg.addColorStop(0, `rgba(0,0,0,${0.18 + 0.25 * d})`); sg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = sg; g.fillRect(x, 0, sw, h);
    const fw = 3 + 4 * d;
    fillBoth(g, pc, rgb(col, 0.9 + 0.2 * d), MK_ACC, x - fw / 2, 0, fw, h);
    g.fillStyle = rgba([255, 255, 255], 0.4); g.fillRect(x - fw / 2, 0, 1.2, h);
    proud(pc, x - fw / 2, 0, fw, h);
  }
};

/**
 * A mashrabiya: the lattice screen of the Gulf and the Maghreb, laser-cut in
 * metal or GRC on the 2010s tower — eight-pointed stars in a square grid,
 * the glass behind showing through the cut-outs.
 */
const mashOver = (col: RGB, cell: number, a: number): Painter => (g, w, h, _r, pc) => {
  const star = (ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) => {
    ctx.moveTo(cx + r, cy);
    for (let k = 1; k < 16; k++) { const rr = k % 2 ? r * 0.62 : r; const an = (k / 16) * TAU; ctx.lineTo(cx + rr * Math.cos(an), cy + rr * Math.sin(an)); }
    ctx.closePath();
  };
  const screen = (ctx: CanvasRenderingContext2D, col: string) => {
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, h);
    for (let y = cell / 2; y < h; y += cell) for (let x = cell / 2; x < w; x += cell) {
      star(ctx, x, y, cell * 0.42);
      // the small square between four stars
      ctx.moveTo(x + cell / 2, y + cell / 2 - cell * 0.1); ctx.lineTo(x + cell / 2 + cell * 0.1, y + cell / 2); ctx.lineTo(x + cell / 2, y + cell / 2 + cell * 0.1); ctx.lineTo(x + cell / 2 - cell * 0.1, y + cell / 2); ctx.closePath();
    }
    ctx.fillStyle = col; ctx.fill("evenodd"); ctx.restore();
  };
  g.save(); g.translate(2, 2); screen(g, "rgba(0,0,0,0.3)"); g.restore();
  screen(g, rgba(col, a));
  if (pc) { screen(pc.m, MK_ACC); screen(pc.hg, "#ffffff"); }
};

/**
 * The angled bay: every window pushed out as a shallow prism, one glazed face
 * turned to the view, so the face reads as a field of light and dark
 * triangles — the 2010s residential block's way to win a corner view.
 */
const W_ANG: Win = { x0: 0.18, x1: 0.82, y0: 0.18, y1: 0.86 };
const angOver = (frame: RGB, flip: boolean): Painter => (g, _w, _h, _r, pc) => {
  for (let by = 0; by < 2; by++) for (let bx = 0; bx < 2; bx++) {
    const x0 = bx * T + W_ANG.x0 * T, x1 = bx * T + W_ANG.x1 * T, y0 = by * T + (1 - W_ANG.y1) * T, y1 = by * T + (1 - W_ANG.y0) * T;
    const left = flip ? (bx + by) % 2 === 1 : (bx + by) % 2 === 0;
    const mid = left ? x0 + (x1 - x0) * 0.35 : x0 + (x1 - x0) * 0.65;
    // the face turned from the light: darker; the cheek of the bay in shadow on the wall
    g.fillStyle = "rgba(0,0,0,0.28)"; g.fillRect(left ? mid : x0, y0, left ? x1 - mid : mid - x0, y1 - y0);
    g.fillStyle = "rgba(255,255,255,0.08)"; g.fillRect(left ? x0 : mid, y0, left ? mid - x0 : x1 - mid, y1 - y0);
    // the frame of the prism: head, sill and the fold
    fillBoth(g, pc, rgb(frame), MK_TRIM, x0 - 3, y0 - 5, x1 - x0 + 6, 5);
    fillBoth(g, pc, rgb(frame, 0.85), MK_TRIM, x0 - 3, y1, x1 - x0 + 6, 6);
    fillBoth(g, pc, rgb(frame), MK_TRIM, mid - 1.5, y0, 3, y1 - y0);
    proud(pc, x0 - 3, y0 - 5, x1 - x0 + 6, 5); proud(pc, x0 - 3, y1, x1 - x0 + 6, 6);
    const sg = g.createLinearGradient(0, y1 + 6, 0, y1 + 22); sg.addColorStop(0, "rgba(0,0,0,0.3)"); sg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = sg; g.fillRect(x0 - 3, y1 + 6, x1 - x0 + 6, 16);
  }
};

/** Rammed earth (or the striated concrete that copies it): horizontal strata of the mix's earths, each lift a different depth and shade. */
const earthWall = (cols: RGB[]): Painter => (g, w, h, rnd) => {
  let y = 0, i = 0;
  while (y < h) {
    const d = 4 + Math.floor(rnd() * 9);
    const c = cols[(i * 7 + Math.floor(rnd() * cols.length)) % cols.length];
    g.fillStyle = rgb(c, 0.94 + rnd() * 0.1); g.fillRect(0, y, w, d);
    // a wavering contact between lifts
    g.fillStyle = rgba(c, 0.6, 0.85);
    for (let x = 0; x < w; x += 3) g.fillRect(x, y + d - 1 + Math.sin(x * 0.07 + i) * 0.8, 3, 1.2);
    y += d; i++;
  }
  for (let k = 0; k < 500; k++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.08})`; g.fillRect(rnd() * w, rnd() * h, 1.5, 1.5); }
  // the form-tie holes every half bay at each lift of the formwork
  g.fillStyle = "rgba(0,0,0,0.25)";
  for (let by = 0; by < 2; by++) for (let x = T / 4; x < w; x += T / 2) { g.beginPath(); g.arc(x, by * T + T * 0.08, 1.6, 0, TAU); g.fill(); }
};

/** Timber battens over glass: slim boards on edge in front of the window wall, horizontal or vertical, the glass behind glimpsed between. */
const battenOver = (wood: RGB, gap: number, vertical: boolean, clearEye: boolean): Painter => (g, w, _h, rnd, pc) => {
  const bw = gap * 0.55;
  for (let by = 0; by < 2; by++) {
    const y0 = by * T, eye0 = y0 + T * 0.34, eye1 = y0 + T * 0.72;
    if (vertical) {
      for (let x = 0; x < w; x += gap) {
        const v = 0.86 + rnd() * 0.22;
        const segs: [number, number][] = clearEye ? [[y0, eye0], [eye1, y0 + T]] : [[y0, y0 + T]];
        for (const [a, b] of segs) {
          g.fillStyle = "rgba(0,0,0,0.28)"; g.fillRect(x + bw, a, 2.5, b - a);
          fillBoth(g, pc, rgb(wood, v), MK_ACC, x, a, bw, b - a);
          g.fillStyle = rgba(wood, 0.5, 1.25); g.fillRect(x, a, 1, b - a);
          proud(pc, x, a, bw, b - a);
        }
      }
    } else {
      for (let y = y0; y < y0 + T; y += gap) {
        if (clearEye && y > eye0 && y < eye1) continue;
        const v = 0.86 + rnd() * 0.22;
        g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(0, y + bw, w, 2.5);
        fillBoth(g, pc, rgb(wood, v), MK_ACC, 0, y, w, bw);
        g.fillStyle = rgba(wood, 0.5, 1.25); g.fillRect(0, y, w, 1);
        proud(pc, 0, y, w, bw);
      }
    }
    // the slab edge the battens hang from
    fillBoth(g, pc, rgb([60, 62, 64]), null, 0, y0 + T - 4, w, 4);
  }
};

/** Large-format porcelain or stone slabs: big panels with fine open joints, a faint vein. */
const slabWall = (c: RGB, vein: RGB | null): Painter => (g, w, h, rnd) => {
  g.fillStyle = rgb(c); g.fillRect(0, 0, w, h);
  if (vein) for (let k = 0; k < 14; k++) {
    g.strokeStyle = rgba(vein, 0.18 + rnd() * 0.2); g.lineWidth = 0.6 + rnd();
    g.beginPath(); let x = rnd() * w, y = rnd() * h; g.moveTo(x, y);
    for (let s2 = 0; s2 < 8; s2++) { x += (rnd() - 0.3) * 24; y += (rnd() - 0.5) * 18; g.lineTo(x, y); }
    g.stroke();
  }
  for (let k = 0; k < 300; k++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.025})`; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
  g.fillStyle = "rgba(0,0,0,0.32)";
  for (let y = 0; y < h; y += T / 2) g.fillRect(0, y, w, 1.2);
  for (let x = 0; x < w; x += T * 0.66) g.fillRect(x, 0, 1.2, h);
};

export const BOOK_MODERN: BookEntry[] = [
  // CONDO BALCONIES, 2003-today: the residential glass tower — window-wall
  // glass behind a projecting slab at every floor, a glass rail on each, the
  // building read as stacked white lines. Toronto, Miami, Vancouver, Brooklyn.
  {
    key: "balconyglass", like: "glass",
    spec: { bayW: 3.0, floorH: 3.1, masonry: false, glass: true, win: W_BAL, wall: flat([30, 38, 44]), over: balOver([236, 236, 232], [200, 220, 226], 0.32, "all"),
      glassCol: "#6f8fa2", frameCol: "#3a4248", wallRough: 0.4, glassRough: 0.05, glassMetal: 0.75, mullions: [3, 1], reveal: 2.4 },
    variants: [
      { over: balOver([150, 154, 156], [236, 240, 240], 0.55, "all"), glassCol: "#58748a" },
      { over: balOver([240, 240, 236], [180, 206, 214], 0.3, "stagger"), glassCol: "#7aa0b4", mullions: [2, 1] },
      { over: balOver([246, 244, 238], [214, 228, 232], 0.38, "wave"), glassCol: "#5f8ea0", wall: flat([24, 34, 40]) },
    ],
    tints: [[1, 1, 1], [0.96, 0.98, 1.02], [1.02, 1.0, 0.97]],
    palette: P(0.1, ["#26323a", "#2e3236"], 0.35, ["#f1ede4", "#c4c8cc", "#3a3c3e", "#222324"], 0.3, ["#c4c8cc", "#3a3c3e"]),
    style: "contemporary",
    picker: { group: "glass", name: "Condo balconies", era: "2003-today", maxFloors: 99, variants: ["White slabs, clear rails", "Grey slabs, frosted rails", "Staggered balconies", "The wave"] },
    city: [{ share: 0.14, from: 2003, minH: 30, cls: ["multifamily"] }, { parent: "blueglass", share: 0.08, from: 2003, minH: 30, cls: ["multifamily"] }],
  },
  // THE SOLAR WALL, 2012-today: building-integrated photovoltaics — the
  // spandrel IS the power plant, a grid of cells between strips of vision
  // glass; in black monocrystalline, or in the coloured modules that came after.
  {
    key: "solarpv", like: "ribbon",
    spec: { bayW: 1.6, floorH: 3.8, masonry: false, glass: false, win: W_PV, wall: pvWall([34, 52, 96], [196, 204, 214], [150, 156, 162]),
      glassCol: "#5a7686", frameCol: "#9aa2a8", wallRough: 0.25, glassRough: 0.05, glassMetal: 0.6, mullions: [2, 1], reveal: 1.4 },
    variants: [
      { wall: pvWall([22, 24, 28], [120, 124, 130], [30, 32, 36]), frameCol: "#2a2c2e" },
      { wall: pvWall([150, 82, 60], [214, 170, 140], [120, 74, 56]), frameCol: "#5a4030" },
      { wall: pvWall([52, 92, 70], [200, 190, 120], [60, 70, 62]), frameCol: "#3e463e" },
    ],
    tints: [[1, 1, 1], [0.94, 0.96, 1.02]],
    palette: null,
    style: "contemporary",
    picker: { group: "new", name: "Solar wall", era: "2012-today", maxFloors: 60, variants: ["Blue cells", "Black, monocrystalline", "Terracotta modules", "Green modules"] },
    city: [{ parent: "ribbon", share: 0.06, from: 2012, cls: ["office"] }, { parent: "metalpanel", share: 0.05, from: 2012, maxH: 110 }],
  },
  // ETFE CUSHIONS, 2005-today: inflated pillows of fluoropolymer foil in an
  // aluminium grid — the swimming centre, the stadium, the atrium, the
  // biotech lab: a light, glowing skin, printed with dots to shade the rooms.
  {
    key: "etfe", like: "metalpanel",
    spec: { bayW: 3.4, floorH: 4.2, masonry: false, glass: false, win: W_ETFE, wall: flat([70, 82, 92]), over: etfeOver([226, 234, 238], 0.62, [196, 200, 204], false, false),
      glassCol: "#506472", frameCol: "#8a9298", wallRough: 0.35, glassRough: 0.08, glassMetal: 0.3, mullions: [2, 1], reveal: 2.6 },
    variants: [
      { over: etfeOver([160, 200, 228], 0.6, [214, 218, 222], false, false) },
      { over: etfeOver([236, 236, 232], 0.55, [170, 176, 180], true, false) },
      { over: etfeOver([232, 200, 140], 0.55, [120, 110, 96], false, true), wall: flat([62, 56, 48]) },
    ],
    tints: [[1, 1, 1], [0.97, 0.99, 1.02]],
    palette: null,
    flatRoof: true,
    style: "futurist",
    picker: { group: "new", name: "ETFE cushions", era: "2005-today", maxFloors: 12, variants: ["White pillows", "Blue pillows", "Dot-printed", "Amber diamonds"] },
    city: [{ parent: "metalpanel", share: 0.03, from: 2008, maxH: 45, cls: ["retail", "office"] }],
  },
  // THE CONCRETE EXOSKELETON, 2008-today: the structure moved outside the
  // glass as a lattice — the honeycomb tower, the diamond-grid office — so the
  // frame that carries the building is the pattern you see from the street.
  {
    key: "exolattice", like: "fins",
    spec: { bayW: 1.8, floorH: 4.0, masonry: false, glass: true, win: W_LAT, wall: flat([28, 34, 40]), over: latOver([234, 232, 226], 11, "hex"),
      glassCol: "#4e6a7c", frameCol: "#2e3438", wallRough: 0.4, glassRough: 0.05, glassMetal: 0.7, reveal: 3.0 },
    variants: [
      { over: latOver([62, 64, 66], 11, "hex"), glassCol: "#6a8698" },
      { over: latOver([226, 214, 190], 13, "diamond"), glassCol: "#58768a" },
      { over: latOver([238, 238, 234], 9, "diamond"), glassCol: "#3e5666", wall: flat([20, 24, 28]) },
    ],
    tints: [[1, 1, 1], [0.98, 0.97, 0.95]],
    palette: P(0, [], 0.3, ["#f1ede4", "#c4c8cc", "#3a3c3e", "#d8c8a8"], 0, []),
    style: "futurist",
    picker: { group: "new", name: "Concrete exoskeleton", era: "2008-today", maxFloors: 70, variants: ["White honeycomb", "Charcoal honeycomb", "Sand diamond grid", "White diamond grid"] },
    city: [{ parent: "fins", share: 0.08, from: 2008, minH: 30 }],
  },
  // THE BRACED TUBE, 1969-today: the tower's wind bracing brought to the
  // face as great Xs across several floors — the dark Chicago tube, and the
  // painted-steel and white-steel towers that took it up again.
  {
    key: "bracedtube", like: "blackglass",
    spec: { bayW: 1.6, floorH: 3.8, masonry: false, glass: true, win: W_BR, wall: flat([22, 24, 26]), over: braceOver([40, 40, 42], 14),
      glassCol: "#3e464e", frameCol: "#2a2a2c", wallRough: 0.35, glassRough: 0.05, glassMetal: 0.85, mullions: [2, 1], reveal: 2.4 },
    variants: [
      { over: braceOver([232, 232, 228], 12), glassCol: "#7c98aa", wall: flat([42, 54, 62]), frameCol: "#c8ccd0" },
      { over: braceOver([168, 44, 36], 12), glassCol: "#5e7888", wall: flat([34, 40, 46]) },
      { over: braceOver([176, 182, 188], 10), glassCol: "#9fb4c2", wall: flat([60, 70, 78]), frameCol: "#aab2b8" },
    ],
    tints: [[1, 1, 1], [0.96, 0.98, 1.02]],
    palette: P(0, [], 0, [], 0.35, ["#222324", "#f1ede4", "#8e3b2e", "#8c9298"]),
    style: "modernist",
    picker: { group: "glass", name: "Braced tube", era: "1969-today", maxFloors: 99, variants: ["Black steel", "White steel", "Red steel", "Silver steel"] },
    city: [{ parent: "blackglass", share: 0.1, from: 1969, minH: 90, cls: ["office", "multifamily"] }, { parent: "glass", share: 0.03, from: 1990, minH: 90, cls: ["office"] }],
  },
  // THE PERFORATED SCRIM, 2008-today: a screen of punched aluminium or brass
  // a foot in front of the glass, its holes graded into a picture, the odd
  // panel hinged open — the parking deck turned office, the boutique hotel.
  {
    key: "perfscreen", like: "metalpanel",
    spec: { bayW: 2.6, floorH: 3.6, masonry: false, glass: false, win: W_PERF, wall: flat([40, 46, 52]), over: perfOver([196, 198, 196], [40, 52, 60], 7, true),
      glassCol: "#506878", frameCol: "#3a3e42", wallRough: 0.5, glassRough: 0.05, glassMetal: 0.5, mullions: [2, 1], reveal: 2.2 },
    variants: [
      { over: perfOver([196, 160, 88], [44, 40, 34], 7, true) },
      { over: perfOver([46, 48, 50], [70, 86, 96], 6, false) },
      { over: perfOver([176, 104, 62], [36, 34, 32], 8, true) },
    ],
    tints: [[1, 1, 1], [0.97, 0.96, 0.94]],
    palette: null,
    style: "contemporary",
    picker: { group: "new", name: "Perforated screen", era: "2008-today", maxFloors: 30, variants: ["Aluminium", "Gold anodised", "Black", "Copper"] },
    city: [{ parent: "metalpanel", share: 0.06, from: 2008, maxH: 110, cls: ["office", "retail", "multifamily"] }],
  },
  // DICHROIC GLASS, 2012-today: a thin-film coat that passes one colour and
  // reflects its complement, so the face shifts from magenta to cyan to gold
  // as you walk past — the art-museum annex, the tech headquarters.
  {
    key: "dichroic", like: "glass",
    spec: { bayW: 1.6, floorH: 4.0, masonry: false, glass: true, win: W_DI, wall: flat([40, 46, 56]), over: diOver([214, 80, 170], [70, 190, 220], [236, 200, 90], 0.5, null),
      glassCol: "#7a92a8", frameCol: "#c8ccd0", wallRough: 0.3, glassRough: 0.03, glassMetal: 0.9, mullions: [1, 1], reveal: 1.2 },
    variants: [
      { over: diOver([236, 190, 70], [150, 90, 200], [90, 200, 220], 0.5, null) },
      { over: diOver([60, 200, 150], [60, 110, 220], [140, 220, 120], 0.48, null) },
      { over: diOver([214, 80, 170], [70, 190, 220], [236, 200, 90], 0.42, [200, 200, 200]), glassCol: "#6a8296" },
    ],
    tints: [[1, 1, 1]],
    palette: null,
    style: "futurist",
    picker: { group: "glass", name: "Dichroic glass", era: "2012-today", maxFloors: 99, variants: ["Magenta to cyan", "Gold to violet", "Green to blue", "Dichroic fins"] },
    city: [{ parent: "glass", share: 0.03, from: 2012, minH: 30, cls: ["office"] }],
  },
  // PLEATED METAL, 2008-today: cladding folded into vertical pleats, so the
  // face is a column of lit and shaded stripes that turns as you walk past.
  {
    key: "pleatedmetal", like: "metalpanel",
    spec: { bayW: 2.4, floorH: 3.5, masonry: false, glass: false, win: { x0: 0.24, x1: 0.76, y0: 0.2, y1: 0.84 }, wall: pleatWall([176, 180, 184], 16),
      glassCol: "#46606e", frameCol: "#3a3e42", wallRough: 0.45, glassRough: 0.05, glassMetal: 0.5, mullions: [1, 1], reveal: 3.0 },
    variants: [
      { wall: pleatWall([54, 56, 60], 16), frameCol: "#1e2022" },
      { wall: pleatWall([196, 168, 112], 12), frameCol: "#5a4a30" },
      { wall: pleatWall([232, 232, 228], 22, 1.06, 0.78), frameCol: "#8a9298", win: { x0: 0.1, x1: 0.9, y0: 0.3, y1: 0.82 }, mullions: [2, 1] },
    ],
    tints: [[1, 1, 1], [0.97, 0.98, 1.0]],
    palette: null,
    style: "contemporary",
    picker: { group: "new", name: "Pleated metal", era: "2008-today", maxFloors: 30, variants: ["Aluminium", "Black zinc", "Champagne", "White, wide pleats"] },
    city: [{ parent: "metalpanel", share: 0.06, from: 2008, maxH: 110 }],
  },
  // UNDULATING FINS, 2010-today: a blade on every quarter bay whose depth
  // rises and falls across the face, so the tower wears a slow wave.
  {
    key: "wavefins", like: "fins",
    spec: { bayW: 1.6, floorH: 4.0, masonry: false, glass: true, win: { x0: 0.02, x1: 0.98, y0: 0.1, y1: 0.99 }, wall: flat([40, 48, 54]), over: waveFinOver([214, 216, 214], 8, 0),
      glassCol: "#5e7c8c", frameCol: "#9aa2a8", wallRough: 0.35, glassRough: 0.05, glassMetal: 0.8, reveal: 2.0 },
    variants: [
      { over: waveFinOver([40, 42, 44], 8, 1.2), glassCol: "#6e8c9c" },
      { over: waveFinOver([186, 138, 88], 10, 2.1), glassCol: "#58707e" },
      { over: waveFinOver([238, 238, 234], 12, 3.6), glassCol: "#7c9cae" },
    ],
    tints: [[1, 1, 1], [0.96, 0.98, 1.02]],
    palette: P(0, [], 0, [], 0.45, ["#c4c8cc", "#3a3c3e", "#b08a5a", "#f1ede4"]),
    style: "futurist",
    picker: { group: "glass", name: "Undulating fins", era: "2010-today", maxFloors: 99, variants: ["Silver", "Black", "Bronze", "White"] },
    city: [{ parent: "fins", share: 0.08, from: 2010, minH: 30 }],
  },
  // THE MASHRABIYA SCREEN, 2010-today: the lattice of the Gulf and the
  // Maghreb laser-cut in aluminium or GRC and hung before a glass tower.
  {
    key: "mashrabiya", like: "fins",
    spec: { bayW: 1.8, floorH: 4.0, masonry: false, glass: true, win: { x0: 0.02, x1: 0.98, y0: 0.06, y1: 0.99 }, wall: flat([36, 42, 48]), over: mashOver([214, 196, 160], 44, 0.95),
      glassCol: "#58707e", frameCol: "#5a5046", wallRough: 0.45, glassRough: 0.05, glassMetal: 0.7, reveal: 2.8 },
    variants: [
      { over: mashOver([236, 234, 228], 44, 0.95) },
      { over: mashOver([46, 46, 48], 36, 0.95), glassCol: "#6a8494" },
      { over: mashOver([190, 150, 70], 64, 0.92), glassCol: "#4e6470" },
    ],
    tints: [[1, 1, 1], [1.02, 1.0, 0.96]],
    palette: null,
    style: "contemporary",
    picker: { group: "new", name: "Mashrabiya screen", era: "2010-today", maxFloors: 60, variants: ["Sand", "White", "Black", "Gold, large star"] },
    city: [{ parent: "fins", share: 0.04, from: 2010, minH: 20 }],
  },
  // ANGLED BAY WINDOWS, 2012-today: every window a shallow glazed prism
  // turned to the view — the face a field of light and dark triangles.
  {
    key: "angledbay", like: "precast",
    spec: { bayW: 2.6, floorH: 3.3, masonry: false, glass: false, win: W_ANG, wall: slabWall([214, 210, 202], null), over: angOver([236, 236, 232], false),
      glassCol: "#4e6676", frameCol: "#2e3236", wallRough: 0.7, glassRough: 0.05, glassMetal: 0.5, reveal: 3.4 },
    variants: [
      { wall: slabWall([62, 64, 66], null), over: angOver([30, 32, 34], true), glassCol: "#6a8494" },
      { wall: pleatWall([150, 90, 64], 6, 1.05, 0.9), over: angOver([46, 40, 36], false) },
      { wall: slabWall([232, 228, 220], [170, 166, 160]), over: angOver([186, 160, 120], true) },
    ],
    tints: [[1, 1, 1], [0.97, 0.96, 0.94]],
    palette: P(0.15, ["#e8e4dc", "#3a3c3e", "#9a9c98"], 0.35, ["#f1ede4", "#222324", "#b08a5a"], 0, []),
    style: "contemporary",
    picker: { group: "new", name: "Angled bay windows", era: "2012-today", maxFloors: 40, variants: ["White, light frames", "Charcoal", "Red brick, black frames", "Marble, bronze frames"] },
    city: [{ parent: "precast", share: 0.08, from: 2012, maxH: 140, cls: ["multifamily"] }],
  },
  // RAMMED EARTH, 2010-today: walls of compacted earth in lifts, or the
  // striated concrete that copies them — the winery, the visitor centre,
  // the low desert house; each lift its own earth.
  {
    key: "rammedearth", like: "stucco",
    spec: { bayW: 3.4, floorH: 3.6, masonry: true, glass: false, win: { x0: 0.3, x1: 0.7, y0: 0.18, y1: 0.86 }, wall: earthWall([[176, 128, 92], [196, 150, 108], [150, 104, 76], [210, 172, 130]]),
      glassCol: "#3e4e58", frameCol: "#2a2622", wallRough: 0.95, glassRough: 0.05, glassMetal: 0.4, mullions: [1, 1], reveal: 3.6 },
    variants: [
      { wall: earthWall([[200, 180, 150], [216, 200, 172], [178, 158, 130], [226, 214, 190]]) },
      { wall: earthWall([[150, 82, 60], [176, 104, 72], [128, 70, 52], [196, 130, 92]]) },
      { wall: earthWall([[150, 150, 144], [170, 168, 160], [128, 128, 124], [188, 186, 176]]), frameCol: "#1e1e1e", win: { x0: 0.12, x1: 0.88, y0: 0.2, y1: 0.86 }, mullions: [2, 1] },
    ],
    tints: [[1, 1, 1], [0.96, 0.94, 0.92]],
    palette: null,
    flatRoof: true,
    style: "contemporary",
    picker: { group: "new", name: "Rammed earth", era: "2010-today", maxFloors: 4, variants: ["Ochre", "Pale sand", "Red earth", "Striated concrete"] },
    city: [{ parent: "stucco", share: 0.05, from: 2010, maxH: 15 }],
  },
  // TIMBER BATTENS OVER GLASS, 2010-today: slim boards on edge a hand's
  // breadth before the window wall, the eye-level band left clear on some.
  {
    key: "battens", like: "timber",
    spec: { bayW: 2.8, floorH: 3.4, masonry: false, glass: true, win: { x0: 0.02, x1: 0.98, y0: 0.06, y1: 0.97 }, wall: flat([40, 40, 38]), over: battenOver([182, 132, 86], 9, true, true),
      glassCol: "#4e6676", frameCol: "#2a2622", wallRough: 0.85, glassRough: 0.05, glassMetal: 0.5, reveal: 2.8 },
    variants: [
      { over: battenOver([202, 164, 116], 8, false, true) },
      { over: battenOver([120, 84, 56], 10, true, false) },
      { over: battenOver([160, 156, 146], 9, false, false), glassCol: "#5a7282" },
    ],
    tints: [[1, 1, 1], [0.95, 0.92, 0.88], [1.04, 1.0, 0.94]],
    palette: null,
    style: "contemporary",
    picker: { group: "new", name: "Timber battens", era: "2010-today", maxFloors: 18, variants: ["Cedar, vertical", "Light oak, horizontal", "Dark, full screen", "Silvered, horizontal"] },
    city: [{ parent: "timber", share: 0.15, from: 2012, maxH: 65 }, { parent: "metalpanel", share: 0.03, from: 2012, maxH: 65, cls: ["multifamily", "office"] }],
  },
  // LARGE-FORMAT SLABS AND SLOT WINDOWS, 2010-today: porcelain or stone in
  // panels a metre and more, open-jointed, the windows tall slots that do not
  // line up floor to floor — the luxury mid-rise and the gallery.
  {
    key: "slotporcelain", like: "newstone",
    spec: { bayW: 2.2, floorH: 3.4, masonry: true, glass: false, win: { x0: 0.38, x1: 0.62, y0: 0.08, y1: 0.94 }, wall: slabWall([226, 222, 214], [170, 164, 154]), winJitter: 0.22,
      glassCol: "#3a4e5c", frameCol: "#1e2022", wallRough: 0.45, glassRough: 0.05, glassMetal: 0.5, reveal: 3.8 },
    variants: [
      { wall: slabWall([60, 60, 62], [110, 110, 112]), frameCol: "#101010" },
      { wall: slabWall([206, 190, 166], null), frameCol: "#5a4630" },
      { wall: slabWall([236, 234, 230], [196, 196, 196]), win: { x0: 0.3, x1: 0.7, y0: 0.08, y1: 0.94 }, mullions: [2, 1] },
    ],
    tints: [[1, 1, 1], [0.98, 0.97, 0.95]],
    palette: null,
    style: "contemporary",
    picker: { group: "new", name: "Porcelain, slot windows", era: "2010-today", maxFloors: 30, variants: ["Marble white", "Basalt", "Travertine", "White, paired slots"] },
    city: [{ parent: "newstone", share: 0.08, from: 2010, maxH: 110 }],
  },
];

/**
 * THE SITE. What opens from "Site" and from the Land value tile: the old Land
 * desk drawer (land value, assembly, zoning variance, ground lease, the
 * neighbourhood) on the page.
 *
 * The stage is the block as the city drew it: this deed and every lot within
 * two property lines of it, each coloured by who owns it, by what its land is
 * worth a foot, or by how much is built on it. Point at a lot for its numbers;
 * click it to read it in the card, and, where it is a vacant lot of yours that
 * touches this one, to fold it into the site. The site after the merger is
 * drawn on the plan as you pick.
 *
 * ASSEMBLY, FOUND (owner, 2026-12-07: "make the assembling land more
 * intuitive, right now it's hard to find"). The Assemble lever is always here
 * and says how it works — own the lot next door, have it empty, join — and
 * lists the lots that touch this one even before you own any; the Build bench
 * says what joining them would add (AssembleHint); a lot for sale that touches
 * one of yours says so on its buying file.
 *
 * The card beside it: the land value, the lots sold nearby, then the levers —
 * Assemble, Zoning (a variance, asked for on a FAR ruler marked with the
 * densest lot nearby, built or zoned), Ground lease, Neighbourhood. Facts and the position
 * stay in the full land desk, one click away.
 *
 * Every figure is the engine's own: landRead, varianceQuote / varianceUse /
 * varianceFindings, groundLeaseQuote, leasedFeeValue, mergeCost,
 * assemblyPayoff, blockReport, ownerOf / holderOf.
 */
import { createContext, useContext, useMemo, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent } from "react";
import { useStore } from "@/state/store";
import type { GameState, GroundReview } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import type { ParcelTable, ParcelRecord, Adjacency } from "@/data/types";
import { resolveRec, landRead, landPsfNow, plateEfficiency, bareLandRec, leasedFeeValue } from "@/iface/gen/value";
import { groundLeaseExpenseBreakdown, groundLeaseQuote, mergeCost, siteDeeds, assemblyPayoff } from "@/iface/gen/actions";
import { GROUND_REVIEW_LABEL, GROUND_TERM_MIN } from "@/shared/actions";
import { varianceQuote, varianceUse, varianceFindings, landmarkHardship, approvalChance } from "@/iface/gen/zoning";
import { ownerOf } from "@/iface/gen/rivals";
import { maxBuildable } from "@/iface/gen/dev";
import { holderOf } from "@/iface/gen/owners";
import { LandComps } from "./LandComps";
import { isCivicLand } from "@/iface/gen/demand";
import { blockReport } from "@/iface/gen/demand";
import { usd, sf } from "@/ui/format";
import { shortNow } from "@/ui/kit/scheme";
import { devUseLabel, useLabel } from "@/ui/panels/shared";
import { useAssembleCandidates } from "@/ui/panels/PropertyDesks";
import type { FileRead, LeverKey } from "./read";
import { Effect, Lever, Acts, Choice, type Fx } from "./Bench";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";

// ---------------------------------------------------------------- shared state

export type SiteLens = "owner" | "land" | "far";
/** The lot read in the card, the lots picked to fold in, and the plan's colouring: shared by the stage and the card. */
export const SiteCtx = createContext<{
  pick: string | null; setPick: (b: string | null) => void;
  joins: string[]; setJoins: (j: string[]) => void;
  lens: SiteLens; setLens: (l: SiteLens) => void;
} | null>(null);
export function useSiteSel() {
  const [pick, setPick] = useState<string | null>(null);
  const [joins, setJoins] = useState<string[]>([]);
  const [lens, setLens] = useState<SiteLens>("owner");
  return useMemo(() => ({ pick, setPick, joins, setJoins, lens, setLens }), [nativeReadsVersion(), pick, joins, lens]);
}


// ---------------------------------------------------------------- geometry

type LL = [number, number];
type FC = { features: { geometry: { type: string; coordinates: unknown }; properties?: Record<string, unknown> | null }[] };
const RINGS = new WeakMap<object, Map<string, LL[][]>>();
/** Every deed's rings, indexed once per city drawing. */
function ringIndex(fc: FC): Map<string, LL[][]> {
  let ix = RINGS.get(fc);
  if (ix) return ix;
  ix = new Map();
  for (const f of fc.features) {
    const b = f.properties?.bbl;
    if (b === undefined || b === null) continue;
    const g = f.geometry;
    const rings = g.type === "Polygon" ? [(g.coordinates as LL[][])[0]] : g.type === "MultiPolygon" ? (g.coordinates as LL[][][]).map((p) => p[0]) : [];
    const k = String(b);
    const cur = ix.get(k);
    if (cur) cur.push(...rings); else ix.set(k, [...rings]);
  }
  RINGS.set(fc, ix);
  return ix;
}

const CENTRES = new WeakMap<object, [string, LL][]>();
/** Each deed's middle (the mean of its largest ring), once per city drawing. */
function centroids(fc: FC, ix: Map<string, LL[][]>): [string, LL][] {
  let c = CENTRES.get(fc);
  if (c) return c;
  c = [];
  for (const [b, rings] of ix) {
    const r = rings.reduce((a, x) => (x.length > a.length ? x : a), rings[0]);
    if (!r?.length) continue;
    c.push([b, [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length]]);
  }
  CENTRES.set(fc, c);
  return c;
}

/** This site's deeds and the lots within two property lines of it, at most `cap`. */
function nearLots(adj: Adjacency, deeds: string[], cap: number): string[] {
  const seen = new Set(deeds);
  let ring = deeds;
  const out: string[] = [];
  for (let d = 0; d < 2 && out.length < cap; d++) {
    const next: string[] = [];
    for (const b of ring) for (const n of adj[b] ?? []) {
      if (seen.has(n)) continue;
      seen.add(n); next.push(n); out.push(n);
      if (out.length >= cap) break;
    }
    ring = next;
  }
  return out;
}

type Who = { kind: "you" | "firm" | "holder" | "city" | "none"; name: string };

/**
 * The site with the lots `add` joined to it: its land, and the most floor space its zoning would allow, the lots' own
 * limits weighed by their land as the merger weighs them. The largest building that then fits is the engine's to say
 * once the lots are joined (maxBuildable reads a lot of the game as it is, never one that might be).
 */
function siteWith(rec: ParcelRecord, add: ParcelRecord[]): { lotArea: number; zoned: number } {
  const all = [rec, ...add];
  return {
    lotArea: all.reduce((a, r) => a + r.lotArea, 0),
    zoned: Math.max(all.reduce((a, r) => a + r.lotArea * r.farMaxComm, 0), all.reduce((a, r) => a + r.lotArea * r.farMaxRes, 0)),
  };
}
/** The most floor space a lot's zoning allows, before its size limits the building. */
const zonedSf = (rec: ParcelRecord) => rec.lotArea * Math.max(rec.farMaxComm, rec.farMaxRes);
/** Is the lot too small for the building its zoning allows? */
const tooSmall = (rec: ParcelRecord, most: number) => most > 0 && most < zonedSf(rec) * 0.98;

/** The lots that share a property line with this site and are not in it: who owns each, and whether it is empty. */
export function useNextDoorLots(game: GameState, parcels: ParcelTable, bbl: string) {
  const adjacency = useStore((s) => s.adjacency);
  return useMemo(() => {
    if (!adjacency) return [];
    const deeds = siteDeeds(game, bbl);
    const seen = new Set(deeds);
    const out: { bbl: string; rec: ParcelRecord; who: Who; vacant: boolean }[] = [];
    for (const d of deeds) for (const n of adjacency[d] ?? []) {
      const root = game.merged?.[n] ?? n;
      if (seen.has(root) || seen.has(n)) continue;
      seen.add(root);
      const r = resolveRec(parcels, game, root);
      if (!r) continue;
      out.push({ bbl: root, rec: r, who: whoOwns(game, parcels, root), vacant: r.class === "land" || !(r.bldgArea > 0) });
    }
    return out;
  }, [nativeReadsVersion(), adjacency, game, parcels, bbl]);
}

/**
 * BUILD BIGGER, ON THE BUILD BENCH. What joining the lots next door adds, or
 * what stands in the way, and one button to the Assemble lever.
 */
export function AssembleHint({ bbl, game, parcels, onOpen }: { bbl: string; game: GameState; parcels: ParcelTable; onOpen: () => void }) {
  useNativeReads();
  const ctx = useContext(SiteCtx);
  const adjacency = useStore((s) => s.adjacency);
  const { eligible, blocked } = useAssembleCandidates(game, parcels, adjacency, bbl);
  const near = useNextDoorLots(game, parcels, bbl);
  const rec = resolveRec(parcels, game, bbl);
  if (!rec || game.groundLeases?.[bbl] || (!near.length && !eligible.length && !blocked.length)) return null;
  const most = maxBuildable(rec).gsf;
  let text: ReactNode, btn: string;
  if (eligible.length) {
    const after = siteWith(rec, eligible.flatMap((x) => x.rec ?? []));
    text = <><b>Build bigger.</b> {eligible.length === 1 ? "A lot" : `${eligible.length} lots`} of yours next door can join this site: <b>{sf(rec.lotArea)} → {sf(after.lotArea)}</b> of land. This lot alone takes <b>{sf(most)}</b> at most; the zoning allows <b>{sf(Math.round(after.zoned))}</b> on the joined site.</>;
    btn = eligible.length === 1 ? "Join it…" : "Join them…";
  } else if (blocked.length) {
    text = <><b>Build bigger.</b> Your lot next door at {blocked[0].rec?.address ?? blocked[0].bbl} cannot join yet: {whyNot(blocked[0].why)}.</>;
    btn = "See the site";
  } else {
    const vac = near.filter((x) => x.vacant).length;
    text = <><b>Build bigger.</b> {near.length} {near.length === 1 ? "lot touches" : "lots touch"} this one{vac ? ` (${vac} empty)` : ""}. Buy one, and once it is empty it can join this site.</>;
    btn = "See the lots next door";
  }
  return (
    <div className="pf-asm-hint">
      <span>{text}</span>
      <button type="button" className="btn btn-sm" onClick={() => { if (eligible.length && ctx) ctx.setJoins(eligible.map((x) => x.bbl)); onOpen(); }}>{btn}</button>
    </div>
  );
}
/** Why a lot of yours cannot join yet, and what to do about it. */
const whyNot = (why: string | null | undefined) => (why?.endsWith(" standing") ? `a building stands on it (${why.slice(0, -9).toLowerCase()}). Demolish it first` : why ?? "");
function whoOwns(game: GameState, parcels: ParcelTable, b: string): Who {
  const root = game.merged?.[b] ?? b;
  if (game.holdings[root]) return { kind: "you", name: "You" };
  const r = ownerOf(game, root);
  if (r) return { kind: "firm", name: r.name };
  if (isCivicLand(game, root)) return { kind: "city", name: "The city" };
  const h = holderOf(game, parcels, root);
  return h ? { kind: "holder", name: h.name } : { kind: "none", name: "Owner unknown" };
}

const OWNER_COLOR: Record<Who["kind"], string> = { you: "#c99a3a", firm: "#2b6c99", holder: "#c8c3b6", city: "#5f9a6a", none: "#c8c3b6" };
const OWNER_LEGEND: { k: Who["kind"]; label: string }[] = [
  { k: "you", label: "yours" }, { k: "firm", label: "a firm's" }, { k: "holder", label: "a private owner's" }, { k: "city", label: "the city's" },
];
// one hue, light to dark (magnitude)
const RAMP = ["#e3efec", "#b5d6cf", "#7fb0a6", "#3f8a80", "#1f5f58"];

type Lot = {
  bbl: string; rec: ParcelRecord; paths: string[]; cx: number; cy: number;
  who: Who; psf: number; far: number; vacant: boolean; mine: boolean; site: boolean;
};

function useBlock(game: GameState, parcels: ParcelTable, bbl: string) {
  const city = useStore((s) => s.city);
  const adjacency = useStore((s) => s.adjacency);
  // the plan is redrawn when the deeds on it change hands or change shape, not every month
  const deeds = siteDeeds(game, bbl);
  const owners = game.holdings;
  return useMemo(() => {
    const fc = city?.parcelFeatures as FC | undefined;
    if (!fc || !adjacency) return null;
    const ix = ringIndex(fc);
    if (!deeds.some((d) => ix.has(d))) return null;
    // a flat local frame in metres around the site
    const r0 = ix.get(deeds.find((d) => ix.has(d))!)![0];
    const lon0 = r0[0][0], lat0 = r0[0][1];
    const kx = Math.cos((lat0 * Math.PI) / 180) * 111_320, ky = 110_540;
    const xy = (p: LL): [number, number] => [(p[0] - lon0) * kx, -(p[1] - lat0) * ky];
    // THE BLOCK AROUND IT: every deed that touches (adjacency), and every lot whose middle is
    // within a short walk of the site's on the city's own drawing, nearest first
    const own = deeds.flatMap((d) => ix.get(d) ?? []).flat().map(xy);
    const sx = own.reduce((a, p) => a + p[0], 0) / own.length, sy = own.reduce((a, p) => a + p[1], 0) / own.length;
    const reach = Math.max(70, 2.2 * Math.max(...own.map((p) => Math.hypot(p[0] - sx, p[1] - sy))));
    const touch = new Set(nearLots(adjacency, deeds, 30));
    const dist: [string, number][] = [];
    for (const [b, c] of centroids(fc, ix)) {
      if (deeds.includes(b)) continue;
      const [x, y] = xy(c);
      const d = Math.hypot(x - sx, y - sy);
      if (d <= reach || touch.has(b)) dist.push([b, touch.has(b) ? 0 : d]);
    }
    dist.sort((a, b) => a[1] - b[1]);
    const all = [...deeds.filter((b) => ix.has(b)), ...dist.slice(0, 60).map((x) => x[0]).filter((b) => !!parcels[b])];
    const pts: [number, number][][] = [];
    const per = all.map((b) => {
      const rings = ix.get(b)!.map((r) => r.map(xy));
      pts.push(...rings);
      return { b, rings };
    });
    const flat = pts.flat();
    const minX = Math.min(...flat.map((p) => p[0])), maxX = Math.max(...flat.map((p) => p[0]));
    const minY = Math.min(...flat.map((p) => p[1])), maxY = Math.max(...flat.map((p) => p[1]));
    const W = 640, H = 440, PAD = 14;
    const s = Math.min((W - 2 * PAD) / Math.max(1, maxX - minX), (H - 2 * PAD) / Math.max(1, maxY - minY));
    const ox = (W - s * (maxX - minX)) / 2, oy = (H - s * (maxY - minY)) / 2;
    const P = (p: [number, number]) => [ox + (p[0] - minX) * s, oy + (p[1] - minY) * s] as const;
    const siteSet = new Set(deeds);
    const lots: Lot[] = per.map(({ b, rings }) => {
      const rec = resolveRec(parcels, game, b) ?? parcels[b];
      const paths = rings.map((r) => r.map((p, i) => { const [x, y] = P(p); return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`; }).join(" ") + " Z");
      let cx = 0, cy = 0, n = 0;
      for (const p of rings[0]) { const [x, y] = P(p); cx += x; cy += y; n++; }
      const own = parcels[b] ?? rec;
      const vacant = !rec || rec.class === "land" || !(rec.bldgArea > 0);
      return {
        bbl: b, rec, paths, cx: cx / Math.max(1, n), cy: cy / Math.max(1, n),
        who: whoOwns(game, parcels, b),
        psf: rec ? landPsfNow(rec, game.econ) : 0,
        far: own && own.lotArea > 0 && !vacant ? (rec?.bldgArea ?? 0) / Math.max(1, rec?.lotArea ?? own.lotArea) : 0,
        vacant, mine: !!game.holdings[game.merged?.[b] ?? b], site: siteSet.has(b),
      };
    }).filter((l) => !!l.rec);
    return { lots, W, H, mPerPx: 1 / s };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeReadsVersion(), city, adjacency, deeds.join(","), owners, parcels, game.merged, game.econ, game.rivals]);
}

function step(v: number, lo: number, hi: number): number {
  if (!(hi > lo)) return 2;
  return Math.max(0, Math.min(RAMP.length - 1, Math.floor(((v - lo) / (hi - lo)) * RAMP.length)));
}

// ---------------------------------------------------------------- the stage

export function SiteStage({ bbl, game, parcels, mine = true }: { bbl: string; game: GameState; parcels: ParcelTable; mine?: boolean }) {
  useNativeReads();
  const ctx = useContext(SiteCtx)!;
  const block = useBlock(game, parcels, bbl);
  const [hot, setHot] = useState<string | null>(null);
  const svg = useRef<SVGSVGElement | null>(null);
  const cands = useAssembleCandidates(game, parcels, useStore((s) => s.adjacency), bbl);
  // a lot you do not own has nothing to fold in yet
  const eligible = mine ? cands.eligible : [];
  const canJoin = new Set(eligible.map((x) => x.bbl));
  if (!block) return <div className="pf-site"><div className="pf-dim pf-quiet">The city drawing for this block is not loaded.</div></div>;
  const { lots, W, H, mPerPx } = block;
  const psfs = lots.map((l) => l.psf).filter((v) => v > 0);
  const fars = lots.map((l) => l.far).filter((v) => v > 0);
  const pLo = Math.min(...psfs), pHi = Math.max(...psfs), fLo = 0, fHi = Math.max(1, ...fars);
  const fill = (l: Lot) => ctx.lens === "owner" ? OWNER_COLOR[l.who.kind]
    : ctx.lens === "land" ? (l.psf > 0 ? RAMP[step(l.psf, pLo, pHi)] : "var(--pf-lot)")
    : l.far > 0 ? RAMP[step(l.far, fLo, fHi)] : "var(--pf-empty)";
  const show = hot ?? ctx.pick;
  const sel = show ? lots.find((l) => l.bbl === show) : null;
  const joined = new Set(ctx.joins.flatMap((j) => siteDeeds(game, j)));
  // a scale bar: a round number of metres about a fifth of the plan
  const want = (W / 5) * mPerPx;
  const mag = Math.pow(10, Math.floor(Math.log10(want)));
  const metres = [1, 2, 5].map((k) => k * mag).filter((m) => m <= want).pop() ?? mag;
  const onPick = (l: Lot) => {
    if (l.site) { ctx.setPick(null); return; }
    ctx.setPick(ctx.pick === l.bbl ? null : l.bbl);
  };
  const onMove = (e: RPointerEvent<SVGSVGElement>) => {
    const t = (e.target as Element).closest?.("[data-lot]");
    setHot(t ? t.getAttribute("data-lot") : null);
  };
  const legend = ctx.lens === "owner"
    ? OWNER_LEGEND.filter((o) => lots.some((l) => l.who.kind === o.k || (o.k === "holder" && l.who.kind === "none"))).map((o) => ({ c: OWNER_COLOR[o.k], label: o.label }))
    : ctx.lens === "land"
      ? [{ c: RAMP[0], label: `$${Math.round(pLo).toLocaleString()}/sf` }, { c: RAMP[4], label: `$${Math.round(pHi).toLocaleString()}/sf` }]
      : [{ c: "var(--pf-empty)", label: "vacant" }, { c: RAMP[0], label: "low FAR" }, { c: RAMP[4], label: `${fHi.toFixed(1)} FAR` }];
  return (
    <div className="pf-site">
      <svg ref={svg} className="pf-site-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The block plan"
        onPointerMove={onMove} onPointerLeave={() => setHot(null)}>
        <rect x={0} y={0} width={W} height={H} className="pf-site-street" />
        {lots.filter((l) => !l.site).map((l) => (
          <g key={l.bbl} data-lot={l.bbl} className={"pf-site-lot" + (ctx.pick === l.bbl ? " on" : "") + (joined.has(l.bbl) ? " join" : "") + (canJoin.has(game.merged?.[l.bbl] ?? l.bbl) ? " can" : "")}
            onClick={(e) => { e.stopPropagation(); onPick(l); }}>
            {l.paths.map((d, i) => <path key={i} d={d} style={{ fill: fill(l) }} />)}
          </g>
        ))}
        {lots.filter((l) => l.site).map((l) => (
          <g key={l.bbl} data-lot={l.bbl} className="pf-site-lot pf-site-me" onClick={(e) => { e.stopPropagation(); onPick(l); }}>
            {l.paths.map((d, i) => <path key={i} d={d} style={{ fill: fill(l) }} />)}
          </g>
        ))}
        {/* the lots picked to fold in, outlined with the site */}
        {lots.filter((l) => joined.has(l.bbl)).map((l) => l.paths.map((d, i) => <path key={l.bbl + i} d={d} className="pf-site-joinline" />))}
        {lots.filter((l) => l.site).map((l) => (
          <text key={"t" + l.bbl} x={l.cx} y={l.cy} className="pf-site-tag" textAnchor="middle" dominantBaseline="middle">this site</text>
        ))}
        {lots.filter((l) => canJoin.has(l.bbl) && !joined.has(l.bbl)).map((l) => (
          <text key={"p" + l.bbl} x={l.cx} y={l.cy} className="pf-site-plus" textAnchor="middle" dominantBaseline="middle">+</text>
        ))}
        <g transform={`translate(${W - 14 - metres / mPerPx},${H - 14})`} className="pf-site-scale">
          <path d={`M0,-4 V0 H${(metres / mPerPx).toFixed(1)} V-4`} />
          <text x={(metres / mPerPx) / 2} y={-7} textAnchor="middle">{metres} m</text>
        </g>
      </svg>
      <div className="pf-site-read">
        {sel ? (
          <>
            <b>{sel.site ? "This site" : sel.rec.address}</b> · {sel.vacant ? "vacant" : useLabel(sel.rec)} · {sf(sel.rec.lotArea)} lot
            {" "}· <b>{sel.who.name}</b> · land <b>${Math.round(sel.psf).toLocaleString()}</b>/sf{sel.far > 0 ? <> · <b>{sel.far.toFixed(1)}</b> FAR built</> : null}
          </>
        ) : <>Point at a lot. Click one to read it.{eligible.length ? " A + marks a vacant lot of yours that can join this site." : ""}</>}
      </div>
      <div className="pf-legend">
        {legend.map((l) => <span key={l.label}><i style={{ background: l.c }} />{l.label}</span>)}
        <span><i className="pf-lg-site" />this site</span>
        {ctx.joins.length > 0 && <span><i className="pf-lg-join" />joining</span>}
      </div>
    </div>
  );
}

export function SiteLensCtl() {
  const ctx = useContext(SiteCtx);
  if (!ctx) return null;
  const L: { k: SiteLens; label: string; hint: string }[] = [
    { k: "owner", label: "Owner", hint: "Who owns each lot" },
    { k: "land", label: "Land $/sf", hint: "What a square foot of each lot's land is worth today" },
    { k: "far", label: "Built FAR", hint: "How much floor space stands on each lot, as a multiple of its land" },
  ];
  return (
    <div className="pf-seg-ctl" role="tablist" aria-label="Colour the block by">
      {L.map((l) => (
        <button key={l.k} type="button" role="tab" aria-selected={ctx.lens === l.k} title={l.hint}
          className={"pf-seg-btn" + (ctx.lens === l.k ? " on" : "")} onClick={(e) => { e.stopPropagation(); ctx.setLens(l.k); }}>{l.label}</button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- the card

export function SiteBench({ f, game, parcels, lever, setLever, onDesk }: {
  f: FileRead; game: GameState; parcels: ParcelTable; lever: LeverKey | null; setLever: (k: LeverKey | null) => void; onDesk: () => void;
}) {
  useNativeReads();
  const ctx = useContext(SiteCtx)!;
  const { bbl, h } = f;
  const rec = resolveRec(parcels, game, bbl) ?? f.rec;
  const st = useStore.getState();
  const isChild = game.merged?.[bbl];
  const tog = (k: LeverKey) => setLever(lever === k ? null : k);

  if (isChild) {
    const parent = resolveRec(parcels, game, isChild);
    return (
      <div className="pf-bench">
        <div className="pf-lever-text">Joined to <b>{parent?.address ?? isChild}</b>. Its land and its value now belong to that site.</div>
        <Acts><button type="button" className="btn btn-sm" onClick={() => { st.select(isChild); st.focus(isChild, true); }}>Open the site</button></Acts>
      </div>
    );
  }

  const read = landRead(rec, game.econ);
  const lot = Math.max(1, rec.lotArea);
  const gl = game.groundLeases?.[bbl];
  const vacant = rec.class === "land" && rec.bldgArea === 0;
  return (
    <div className="pf-bench">
      {ctx.pick && <NextDoor b={ctx.pick} game={game} parcels={parcels} siteBbl={bbl} />}
      <div className="pf-bv pf-bv-ok pf-site-v">
        <div className="pf-bv-top">
          <div><span>Land value</span><b>{usd(Math.round(read.psf * lot))}</b></div>
          <div><span>Per sf of land</span><b>${Math.round(read.psf).toLocaleString()}</b></div>
          <div><span>Lot</span><b>{sf(rec.lotArea)}</b></div>
        </div>
        <div className="pf-fx-note">What the land would sell for today. Your net worth carries the figure in the Value tile.</div>
      </div>
      <LandComps game={game} parcels={parcels} bbl={bbl} />

      {gl ? <LeasedFee f={f} game={game} parcels={parcels} />
        : (
          <>
            <AssembleLever f={f} game={game} parcels={parcels} open={lever === "assemble"} onToggle={() => tog("assemble")} />
            <ZoningLever f={f} game={game} parcels={parcels} open={lever === "variance"} onToggle={() => tog("variance")} />
            {vacant && <GroundLever f={f} game={game} parcels={parcels} open={lever === "ground"} onToggle={() => tog("ground")} />}
          </>
        )}
      <HoodLever game={game} parcels={parcels} rec={rec} bbl={bbl} open={lever === "hood"} onToggle={() => tog("hood")} />
      {h && (
        <Acts><button type="button" className="btn btn-sm" onClick={onDesk}>Facts, position and tax</button></Acts>
      )}
    </div>
  );
}

/** The lot picked on the plan. */
function NextDoor({ b, game, parcels, siteBbl }: { b: string; game: GameState; parcels: ParcelTable; siteBbl: string }) {
  useNativeReads();
  const ctx = useContext(SiteCtx)!;
  const adjacency = useStore((s) => s.adjacency);
  const { eligible, blocked } = useAssembleCandidates(game, parcels, adjacency, siteBbl);
  const root = game.merged?.[b] ?? b;
  const r = resolveRec(parcels, game, root) ?? parcels[b];
  if (!r) return null;
  const who = whoOwns(game, parcels, b);
  const vac = r.class === "land" || !(r.bldgArea > 0);
  const can = eligible.find((x) => x.bbl === root);
  const no = blocked.find((x) => x.bbl === root);
  const on = ctx.joins.includes(root);
  const st = useStore.getState();
  return (
    <div className="pf-site-pick">
      <div className="pf-site-pick-h"><b>{r.address}</b><button type="button" className="pf-link" onClick={() => ctx.setPick(null)} aria-label="Close">×</button></div>
      <div className="pf-site-pick-l">{vac ? "Vacant" : useLabel(r)} · {sf(r.lotArea)} lot{!vac ? ` · ${sf(r.bldgArea)} built` : ""} · {who.name}</div>
      <div className="pf-site-pick-l">Land ${Math.round(landPsfNow(r, game.econ)).toLocaleString()}/sf · {usd(Math.round(landPsfNow(r, game.econ) * r.lotArea))} · zoned {r.zoneDist}, FAR {Math.max(r.farMaxComm, r.farMaxRes).toFixed(1)}</div>
      {no && <div className="pf-site-pick-l pf-dim">Cannot join yet: {whyNot(no.why)}.</div>}
      <Acts>
        {can && <button type="button" className={"btn btn-sm" + (on ? " on" : "")} onClick={() => ctx.setJoins(on ? ctx.joins.filter((x) => x !== root) : [...ctx.joins, root])}>{on ? "Leave it out" : "Join it to this site"}</button>}
        <button type="button" className="btn btn-sm" onClick={() => { st.select(root); st.focus(root, true); }}>{vac ? "Open lot" : "Open building"}</button>
      </Acts>
    </div>
  );
}

function AssembleLever({ f, game, parcels, open, onToggle }: { f: FileRead; game: GameState; parcels: ParcelTable; open: boolean; onToggle: () => void }) {
  useNativeReads();
  const ctx = useContext(SiteCtx)!;
  const adjacency = useStore((s) => s.adjacency);
  const { bbl, h } = f;
  const { eligible, blocked } = useAssembleCandidates(game, parcels, adjacency, bbl);
  const near = useNextDoorLots(game, parcels, bbl);
  const rec = resolveRec(parcels, game, bbl);
  if (!rec || !h) return null;
  const children = siteDeeds(game, bbl).slice(1);
  const mineNear = new Set([...eligible, ...blocked].map((x) => x.bbl));
  const others = near.filter((x) => !mineNear.has(x.bbl));
  const vacant = rec.class === "land" && rec.bldgArea === 0;
  const selfBlocked = !vacant ? "A building stands on this lot. Demolish it first"
    : game.groundLeases?.[bbl] ? "This land is leased out. End the lease first"
    : h.sale ? "This lot is listed for sale. Take it off the market first" : null;
  const picked = ctx.joins.filter((n) => eligible.some((x) => x.bbl === n));
  const most = maxBuildable(rec);
  const pickedDeeds = picked.reduce((a, n) => a + siteDeeds(game, n).length, 0);
  const cost = mergeCost(game, siteDeeds(game, bbl).length + pickedDeeds);
  const payoff = picked.length ? assemblyPayoff(game, [bbl, ...picked]) : { due: 0, balance: 0, penalty: 0, deeds: [] as string[] };
  const after = siteWith(rec, eligible.flatMap((x) => (picked.includes(x.bbl) && x.rec ? [x.rec] : [])));
  const rows: Fx[] = picked.length ? [
    { k: "Land", a: sf(rec.lotArea), b: sf(after.lotArea) },
    { k: "Zoning allows", a: sf(Math.round(zonedSf(rec))), b: sf(Math.round(after.zoned)), tone: "good", title: "The most floor space, before the size of the lot limits the building" },
    { k: "Largest building on this lot alone", a: "", b: sf(most.gsf), title: `${most.floors} floors on ${Math.round(most.coverage * 100)}% of the lot` },
  ] : [];
  if (picked.length) {
    const pe0 = plateEfficiency(rec.lotArea * 0.62), pe1 = plateEfficiency(after.lotArea * 0.62);
    if (pe1 / pe0 > 1.005) rows.push({ k: "Space you can let per floor", a: "", b: `+${((pe1 / pe0 - 1) * 100).toFixed(1)}%`, tone: "good", title: "Bigger floors lose less space to lifts, stairs and corridors" });
    rows.push({ k: "Survey and legal fees", a: "", b: usd(cost) });
    if (payoff.due > 0) rows.push({ k: "Loans paid off", a: "", b: `${usd(payoff.due)}${payoff.penalty > 0 ? `, incl. a ${usd(payoff.penalty)} prepayment penalty` : ""}` });
  }
  return (
    <Lever label="Assemble" open={open} onToggle={onToggle}
      value={picked.length ? `${picked.length} picked` : eligible.length ? `${eligible.length} can join` : children.length ? `${children.length + 1} lots joined` : near.length ? "buy next door" : "none next door"}
      sub={children.length ? `one site of ${sf(rec.lotArea)}` : "join the lots next door into one bigger site"}>
      <ol className="pf-asm-steps">
        <li className={eligible.length || blocked.length ? "done" : ""}><span><b>Own the lot next door.</b> It must share a property line with this one.</span></li>
        <li className={eligible.length ? "done" : ""}><span><b>Empty it.</b> Demolish what stands. The lot cannot be for sale, leased out or under construction.</span></li>
        <li className={picked.length ? "on" : ""}><span><b>Join them.</b> You get one bigger lot to build on. You pay survey and legal fees, and pay off any loan on a lot.</span></li>
      </ol>
      {children.length > 0 && <div className="pf-lever-text">Already one site: {children.length + 1} lots, {sf(rec.lotArea)} of land. The largest building it can take is {sf(most.gsf)}, {most.floors} floors.</div>}
      {selfBlocked && (eligible.length > 0 || blocked.length > 0) && <div className="pf-lever-text pf-dim">{selfBlocked}. Every lot must be vacant to join.</div>}
      <div className="pf-site-list">
        {eligible.map((x) => {
          const on = picked.includes(x.bbl);
          return (
            <button key={x.bbl} type="button" className={"pf-site-row" + (on ? " on" : "")} disabled={!!selfBlocked} aria-pressed={on}
              onMouseEnter={() => ctx.setPick(x.bbl)}
              onClick={() => ctx.setJoins(on ? picked.filter((n) => n !== x.bbl) : [...picked, x.bbl])}>
              <i aria-hidden>{on ? "✓" : "+"}</i><b>{x.rec?.address ?? x.bbl}</b>
              <span>{sf(x.area)}{x.deeds > 1 ? ` · ${x.deeds} lots` : ""}{x.loan > 0 ? ` · ${usd(x.loan)} loan` : ""}</span>
            </button>
          );
        })}
        {blocked.map((x) => (
          <div key={x.bbl} className="pf-site-row off"><i aria-hidden>·</i><b>{x.rec?.address ?? x.bbl}</b><span>yours · {x.why?.endsWith(" standing") ? "a building stands on it" : x.why}</span></div>
        ))}
      </div>
      {others.length > 0 && <>
        <div className="pf-sub-h">Next door, not yours{eligible.length + blocked.length === 0 ? ": buy one to start" : ""}</div>
        <div className="pf-site-list">
          {others.map((x) => (
            <button key={x.bbl} type="button" className="pf-site-row ext" onMouseEnter={() => ctx.setPick(x.bbl)} onClick={() => ctx.setPick(x.bbl)}
              title="Read about it above. Open it to buy it.">
              <i aria-hidden>›</i><b>{x.rec.address}</b>
              <span>{x.vacant ? "empty" : useLabel(x.rec)} · {sf(x.rec.lotArea)} · {x.who.name}</span>
            </button>
          ))}
        </div>
      </>}
      {(eligible.length > 0 || picked.length > 0) && <Effect rows={rows} note={picked.length ? undefined : "Pick lots here or on the plan."} />}
      {picked.length > 0 && !selfBlocked && (
        <Acts>
          <PayBtn main cost={cost + payoff.due} onClick={() => { useStore.getState().assemble([bbl, ...picked], { payoff: payoff.due > 0 }); ctx.setJoins([]); ctx.setPick(null); }}>Join them</PayBtn>
          {eligible.length > 1 && picked.length < eligible.length && <button type="button" className="btn btn-sm" onClick={() => ctx.setJoins(eligible.map((x) => x.bbl))}>All {eligible.length}</button>}
          <button type="button" className="btn btn-sm" onClick={() => ctx.setJoins([])}>Clear</button>
        </Acts>
      )}
      {picked.length === 0 && eligible.length > 1 && !selfBlocked && (
        <Acts><button type="button" className="btn btn-sm" onClick={() => ctx.setJoins(eligible.map((x) => x.bbl))}>Pick all {eligible.length}</button></Acts>
      )}
    </Lever>
  );
}

/** What the zoning board is likely to say, and why, to follow "Your lawyer expects". */
const boardRead = (f: NonNullable<ReturnType<typeof varianceFindings>>) => f.granted ? `approval, up to ${f.grantTo.toFixed(1)} FAR`
  : `a refusal: ${f.why === "need" ? "the site earns as much today" : f.why === "neighbourhood" ? "it is denser than the area around it" : f.why === "prior" ? "an earlier permission is not built yet" : "the best building here needs no more"}`;
const WHY: Record<string, string> = { need: "the lot does not need it", neighbourhood: "too big for the area", prior: "an earlier permission is not built yet" };

/** A button that pays today. When your cash and your line of credit cannot cover it, it is off and says what is missing. */
function PayBtn({ cost, main, onClick, children }: { cost: number; main?: boolean; onClick: () => void; children: ReactNode }) {
  const game = useStore((s) => s.game)!, parcels = useStore((s) => s.parcels)!;
  const short = shortNow(game, parcels, cost);
  return (
    <button type="button" className={"btn btn-sm" + (main ? " btn-buy" : "")} disabled={short > 0} title={short > 0 ? `It costs ${usd(cost)} today.` : undefined} onClick={onClick}>
      {short > 0 ? `Short ${usd(short)}` : <>{children} · {usd(cost)}</>}
    </button>
  );
}

function ZoningLever({ f, game, parcels, open, onToggle }: { f: FileRead; game: GameState; parcels: ParcelTable; open: boolean; onToggle: () => void }) {
  useNativeReads();
  const { bbl } = f;
  const rec = resolveRec(parcels, game, bbl) ?? f.rec;
  const currentFar = Math.max(rec.farMaxComm, rec.farMaxRes, 2);
  const [target, setTarget] = useState(() => +(currentFar * 1.5).toFixed(1));
  const landmarked = game.landmarks?.[bbl] !== undefined;
  const vq = landmarked || !open ? null : varianceQuote(game, parcels, bbl, target);
  const most = open ? maxBuildable(rec).gsf : 0;
  const vu = vq ? varianceUse(game, parcels, bbl, vq.targetFar) : null;
  const app = game.varianceApps?.[bbl] ?? (game.varianceApp?.bbl === bbl ? game.varianceApp : null);
  const appRead = app && open ? varianceFindings(game, parcels, bbl, app.targetFar ?? currentFar + app.grant) : null;
  const appOdds = app && open ? approvalChance(game, parcels, bbl, app.targetFar ?? currentFar + app.grant, app.decideM - game.month) : null;
  const odds = vq ? approvalChance(game, parcels, bbl, vq.targetFar) : null;
  const log = game.varianceLog?.[bbl];
  const recent = log && game.month - log.m <= 120 ? log : null;
  const far = Math.max(rec.farMaxComm, rec.farMaxRes);
  const value = app ? `asked ${(app.targetFar ?? currentFar + app.grant).toFixed(1)}` : `FAR ${far.toFixed(1)}`;
  const cal = game.landmarkCalendar?.[bbl];
  const hq = (cal || landmarked) && open ? landmarkHardship(game, parcels, bbl) : null;
  const sub = landmarked ? "a landmark: it can never be enlarged or demolished"
    : cal ? `may become a landmark · vote in ${monthLabel(cal.voteM)}`
    : app ? `the zoning board decides in ${monthLabel(app.decideM)}`
    : recent ? `${recent.granted ? "granted" : "refused"} ${monthLabel(recent.m)}` : `${rec.zoneDist} · ask the zoning board to allow more`;
  return (
    <Lever label="Zoning" value={value} sub={sub} open={open} onToggle={onToggle} tone={cal || (recent && !recent.granted) ? "warn" : undefined}>
      {/* CALENDARED, NOT YET DESIGNATED (zoning.ts tickLandmarks): nothing
          comes down until the vote, and the owner may contest on hardship —
          the law's own test, read on the day the commission sits. */}
      {cal && !cal.designated && (
        <>
          <div className="pf-lever-text">The city may make this building a landmark. It votes in {monthLabel(cal.voteM)}, and nothing can be demolished before then. A landmark can never be demolished or enlarged, but it lets for about 7% over the market.</div>
          {hq && (
            <Effect rows={[
              { k: "Earns a year", a: "", b: usd(hq.noi), tone: hq.hardship ? "good" : "bad" },
              { k: "A fair return", a: "", b: `${usd(hq.needed)} · 6% of the ${usd(hq.assessed)} tax value` },
              { k: cal.contest ? "Lawyers paid" : "Lawyers", a: "", b: usd(cal.contest?.cost ?? hq.counsel) },
            ]} note={<>You win only if the building earns less than a fair return on the day of the vote. Today you <b className={hq.hardship ? "pf-good" : "pf-bad"}>{hq.hardship ? "would win" : "would lose"}</b>.</>} />
          )}
          {game.holdings[bbl] && !cal.contest && hq && (
            <Acts>
              <PayBtn main={hq.hardship} cost={hq.counsel} onClick={() => useStore.getState().contestLandmark(bbl)}>Fight it</PayBtn>
            </Acts>
          )}
          {cal.contest && <div className="pf-fx-note">You are fighting it. The lawyers are paid whether you win or lose.</div>}
        </>
      )}
      {landmarked && <div className="pf-lever-text">This building is a landmark. It can never be demolished or enlarged, and it lets for about 7% over the market.{cal?.designated ? ` The city decides on your request in ${monthLabel(cal.voteM)}.` : ""}</div>}
      {landmarked && !cal && hq && game.holdings[bbl] && (
        <>
          <Effect rows={[
            { k: "Earns a year", a: "", b: usd(hq.noi), tone: hq.hardship ? "good" : "bad" },
            { k: "A fair return", a: "", b: `${usd(hq.needed)} · 6% of the ${usd(hq.assessed)} tax value` },
            { k: "Lawyers", a: "", b: usd(hq.counsel) },
          ]} note={<>The city lifts landmark status only if the building earns less than a fair return on the day it decides. Today it <b className={hq.hardship ? "pf-good" : "pf-bad"}>{hq.hardship ? "would grant it" : "would refuse it"}</b>.</>} />
          <Acts>
            <PayBtn main={hq.hardship} cost={hq.counsel} onClick={() => useStore.getState().contestLandmark(bbl)}>Ask the city to lift it</PayBtn>
          </Acts>
        </>
      )}
      {recent && (
        <Effect rows={[{ k: recent.granted ? "Granted" : "Refused", a: "", b: `${recent.granted ? `+${recent.far.toFixed(1)}` : (recent.asked ?? recent.far).toFixed(1)} FAR · ${monthLabel(recent.m)}`, tone: recent.granted ? "good" : "bad" },
          ...(!recent.granted && recent.why ? [{ k: "Why", a: "", b: WHY[recent.why] ?? "today's limit is enough" }] : []),
          { k: "Fees paid", a: "", b: usd(recent.cost) }]} />
      )}
      {app && (
        <Effect rows={[{ k: "Asked for", a: far.toFixed(1), b: `${(app.targetFar ?? currentFar + app.grant).toFixed(1)} FAR` }, { k: "Decision", a: "", b: monthLabel(app.decideM) }]}
          note={appRead ? `Your lawyer expects ${boardRead(appRead)}.${appOdds ? ` Chance of approval: ${appOdds.pct}%.` : ""}` : undefined} />
      )}
      {!app && vq && (
        <>
          <FarRuler vq={vq} built={rec.lotArea > 0 ? rec.bldgArea / rec.lotArea : 0} target={target} setTarget={setTarget} />
          <Effect rows={[
            { k: "FAR", a: vq.currentFar.toFixed(1), b: vq.targetFar.toFixed(1) },
            { k: "Largest building", a: sf(most), b: tooSmall(rec, most) ? sf(most) : `up to ${sf(Math.round(rec.lotArea * vq.targetFar))}`, tone: tooSmall(rec, most) ? "bad" as const : undefined },
            ...(vu ? [{ k: "A builder would pay for the land", a: `$${vu.residualNowPsf.toFixed(0)}`, b: `$${vu.residualAtPsf.toFixed(0)}/sf`, tone: vu.adds ? "good" as const : undefined }] : []),
            { k: "Fees and wait", a: "", b: `${usd(vq.cost)}, ${vq.months} months` },
            ...(odds ? [{ k: "Chance of approval", a: "", b: `${odds.pct}%`, tone: odds.pct >= 50 ? "good" as const : "bad" as const }] : []),
          ]} note={vq.findings ? <>Your lawyer expects <b className={vq.findings.granted ? "pf-good" : "pf-bad"}>{boardRead(vq.findings)}</b>.</> : undefined} />
          {vq.findings && (
            <div className="pf-site-tests">
              <span className={vq.findings.need ? "ok" : "no"}>The lot needs it</span>
              <span className={vq.findings.character ? "ok" : "no"}>Fits the area</span>
              <span className={!vq.findings.priorUnused ? "ok" : "no"}>No earlier permission unused</span>
            </div>
          )}
          {tooSmall(rec, most) && <div className="pf-fx-note">This lot is too small to use even today's limit: the largest building it can take is {sf(most)}. More FAR would not make it bigger. A bigger lot would.</div>}
          {vu && !vu.adds && <div className="pf-fx-note">It adds nothing today: a builder pays no more here at {vq.targetFar.toFixed(1)} FAR than at {vq.currentFar.toFixed(1)}{!vu.dirt ? `, or than the $${vu.standingPsf.toFixed(0)}/sf of land the building here is worth` : ""}.</div>}
          <Acts>
            <PayBtn main={vu?.adds} cost={vq.cost} onClick={() => useStore.getState().applyVariance(bbl, vq.targetFar)}>
              {vu && !vu.adds ? "File anyway" : "File"} for {vq.targetFar.toFixed(1)} FAR
            </PayBtn>
          </Acts>
          <div className="pf-fx-note">The fees are not refunded. The board grants only as much as the best building on this lot needs.</div>
        </>
      )}
    </Lever>
  );
}

/** The zoning on one ruler: what is built, what is allowed, the area's densest lot (built or zoned), and the ask, dragged. */
function FarRuler({ vq, built, target, setTarget }: {
  vq: NonNullable<ReturnType<typeof varianceQuote>>; built: number; target: number; setTarget: (n: number) => void;
}) {
  const ref = useRef<SVGSVGElement | null>(null);
  const [drag, setDrag] = useState(false);
  const W = 320, X0 = 10, X1 = 310;
  const top = Math.max(vq.maxFar, vq.findings?.areaFar ?? 0, built) * 1.04;
  const x = (v: number) => X0 + (v / top) * (X1 - X0);
  const t = Math.max(vq.minFar, Math.min(vq.maxFar, target));
  const at = (cx: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const v = ((cx - r.left) / r.width * W - X0) / (X1 - X0) * top;
    setTarget(+Math.max(vq.minFar, Math.min(vq.maxFar, v)).toFixed(1));
  };
  const marks: { v: number; label: string; c: string }[] = [
    { v: vq.currentFar, label: "allowed", c: "pf-fr-now" },
    ...(vq.findings && vq.findings.areaFar > 0 ? [{ v: vq.findings.areaFar, label: vq.findings.areaBuiltFar >= vq.findings.areaZonedFar ? "biggest nearby" : "allowed nearby", c: "pf-fr-block" }] : []),
    ...(built > 0 ? [{ v: built, label: "built", c: "pf-fr-built" }] : []),
  ];
  return (
    <svg ref={ref} className={"pf-fr" + (drag ? " dragging" : "")} viewBox={`0 0 ${W} ${48 + 12 * marks.length}`} role="slider" tabIndex={0}
      aria-label="FAR to ask for" aria-valuemin={vq.minFar} aria-valuemax={vq.maxFar} aria-valuenow={t}
      onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowUp") setTarget(+Math.min(vq.maxFar, t + 0.1).toFixed(1)); if (e.key === "ArrowLeft" || e.key === "ArrowDown") setTarget(+Math.max(vq.minFar, t - 0.1).toFixed(1)); }}
      onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); setDrag(true); at(e.clientX); }}
      onPointerMove={(e) => { if (drag) at(e.clientX); }}
      onPointerUp={() => setDrag(false)}>
      <rect x={X0} y={22} width={X1 - X0} height={8} rx={4} className="pf-fr-track" />
      <rect x={x(vq.minFar)} y={22} width={Math.max(0, x(vq.maxFar) - x(vq.minFar))} height={8} rx={4} className="pf-fr-range" />
      <rect x={X0} y={22} width={Math.max(0, x(vq.currentFar) - X0)} height={8} rx={4} className="pf-fr-have" />
      <rect x={x(vq.currentFar)} y={22} width={Math.max(0, x(t) - x(vq.currentFar))} height={8} className="pf-fr-ask" />
      {marks.map((m, i) => <g key={m.label} className={m.c}><line x1={x(m.v)} x2={x(m.v)} y1={18} y2={36 + 12 * i} /></g>)}
      {marks.map((m, i) => (
        <g key={m.label} className={m.c}>
          <text style={{ paintOrder: "stroke", stroke: "var(--pf-card)", strokeWidth: 3 }} x={x(m.v)} y={46 + 12 * i} textAnchor={x(m.v) < 40 ? "start" : x(m.v) > W - 40 ? "end" : "middle"}>{m.label} {m.v.toFixed(1)}</text>
        </g>
      ))}
      <g transform={`translate(${x(t)},26)`} className="pf-fr-h">
        <rect x={-22} y={-24} width={44} height={16} rx={4} />
        <text y={-12.5} textAnchor="middle">{t.toFixed(1)}</text>
        <circle r={7} />
      </g>
    </svg>
  );
}

function GroundLever({ f, game, parcels, open, onToggle }: { f: FileRead; game: GameState; parcels: ParcelTable; open: boolean; onToggle: () => void }) {
  useNativeReads();
  const { bbl, h } = f;
  const [years, setYears] = useState(GROUND_TERM_MIN + 30);
  const [review, setReview] = useState<GroundReview>("fixed");
  const st = useStore.getState();
  const offer = h.groundOffer;
  const blockedBy = h.loan ? "Pay off the mortgage first." : game.facility?.bbls?.includes(bbl) ? "Release it from the portfolio facility first." : null;
  const oq = offer && open ? groundLeaseQuote(game, parcels, bbl, offer.years, offer.review ?? "fixed") : null;
  const q = !offer && !blockedBy && open ? groundLeaseQuote(game, parcels, bbl, years, review) : null;
  return (
    <Lever label="Ground lease" open={open} onToggle={onToggle}
      value={offer ? "on offer" : blockedBy ? "blocked" : "lease the land"}
      sub={offer ? `${offer.years} years · ${GROUND_REVIEW_LABEL[offer.review ?? "fixed"].toLowerCase()} · since ${monthLabel(offer.sinceM)}` : "a tenant builds on your land and pays you rent"}>
      {blockedBy && <div className="pf-lever-text pf-dim">{blockedBy}</div>}
      {offer && oq && (
        <>
          <Effect rows={[
            { k: "Ground rent", a: "", b: `${usd(oq.rentYr)} a year` },
            { k: "Term · reviews", a: "", b: `${offer.years} years · ${oq.reviewNote}` },
            { k: "Your costs", a: "", b: "none: the tenant pays them all" },
            { k: "Cash to you", a: "", b: `${usd(oq.cashFlow.netRentYr)} a year`, tone: "good" },
          ]} note="Few tenants want one, and fewer still if the rent resets to market. One can sign any month, on the terms of that month." />
          <Acts><button type="button" className="btn btn-sm" onClick={() => st.pullGroundOffer(bbl)}>Withdraw the offer</button></Acts>
        </>
      )}
      {q && (
        <>
          <div className="pf-choices">
            {(["fixed", "cpi", "fmv"] as GroundReview[]).map((r) => (
              <Choice key={r} on={review === r} now={false} label={GROUND_REVIEW_LABEL[r]}
                blurb={r === "fixed" ? "The rent rises by a set step. Highest rent, quickest to let." : r === "cpi" ? "The rent rises with inflation." : "The rent resets to the land's market value, up to a limit. Lowest rent, slowest to let."}
                onPick={() => setReview(r)} />
            ))}
          </div>
          <div className="pf-ask-top"><span>Term</span><b>{years} years · ends {monthLabel(game.month + years * 12)}</b></div>
          <div className="pf-range-wrap"><input type="range" className="pf-range" min={GROUND_TERM_MIN} max={99} step={1} value={years} aria-label="Term" onChange={(e) => setYears(+e.target.value)} /></div>
          <Effect rows={[
            { k: "Ground rent", a: "", b: `${usd(q.cashFlow.grossRentYr)} a year · ${q.capPct}% of the land value` },
            { k: "Reviews", a: "", b: q.reviewNote },
            { k: "Your costs", a: "", b: "none: the tenant pays tax, insurance and building" },
            { k: "Cash to you", a: "", b: `${usd(q.cashFlow.netRentYr)} a year`, tone: "good" },
            { k: "At the end", a: "", b: q.padOnly ? "the land comes back; you must buy the building" : "the land and the building come back to you" },
          ]} note={q.termNote} />
          <Acts><button type="button" className="btn btn-sm btn-buy" onClick={() => st.groundLease(bbl, years, review)}>Offer a {years}-year lease</button></Acts>
          <div className="pf-fx-note">You keep paying the land's costs until a tenant signs.</div>
        </>
      )}
    </Lever>
  );
}

/** A building's use in a sentence. */
const useWord = (u: string | undefined) => (u ? devUseLabel(u).toLowerCase() : "a building");

/** A leased fee: the land under someone else's building. */
function LeasedFee({ f, game, parcels }: { f: FileRead; game: GameState; parcels: ParcelTable }) {
  useNativeReads();
  const gl = game.groundLeases![f.bbl];
  const rev: GroundReview = gl.review ?? "fixed";
  const bare = bareLandRec(parcels, game, f.bbl);
  const fee = bare ? leasedFeeValue(gl, bare, game.econ, game.month, gl.sf ?? game.built?.[f.bbl]?.bldgArea ?? 0) : 0;
  const cf = groundLeaseExpenseBreakdown(gl.rentYr);
  const job = (game.cityJobs ?? []).find((j) => j.bbl === f.bbl && j.groundLease);
  const next = rev === "fixed" ? `+${gl.stepPct}%` : rev === "cpi" ? "with inflation, 2% to 4%" : `to market, up to ${(gl.fmvCapPct ?? 3.5).toFixed(1)}% a year`;
  const total = Math.max(1, gl.endM - (gl.startM ?? game.month));
  const left = Math.max(0, gl.endM - game.month);
  return (
    <div className="pf-site-fee">
      <div className="pf-ask-top"><span>Land leased to {gl.tenant}</span><b>{(left / 12).toFixed(0)} years left</b></div>
      <div className="pf-meter" title={`Comes back to you in ${monthLabel(gl.endM)}`}><div className="pf-meter-fill" style={{ width: `${(100 * (1 - left / total)).toFixed(1)}%` }} /></div>
      <Effect rows={[
        { k: "Ground rent", a: "", b: `${usd(cf.grossRentYr)} a year` },
        { k: "Your costs", a: "", b: "none: the tenant pays them all" },
        { k: "Cash to you", a: "", b: `${usd(cf.netRentYr)} a year`, tone: "good" },
        { k: "Next rent change", a: "", b: `${monthLabel(gl.lastStepM + gl.stepEveryM)} · ${next}` },
        { k: "Your land is worth", a: "", b: usd(fee), title: "With this lease on it: the rent still to come, and the land and building back at the end" },
        { k: "Comes back to you", a: "", b: monthLabel(gl.endM) },
        ...(job && !gl.builtM ? [{ k: "The tenant is building", a: "", b: `${job.floors} floors, ${useWord(job.use)} · opens ${monthLabel(job.deliverM)}` }] : []),
        ...(gl.builtM !== undefined ? [{ k: "On it", a: "", b: `${gl.floors ? `${gl.floors} floors, ` : ""}${useWord(gl.use)} · opened ${monthLabel(gl.builtM)}` }] : []),
      ]} note="The land and the building come back to you when the lease ends, or if the tenant stops paying. If you sell, the buyer takes your place." />
    </div>
  );
}

function HoodLever({ game, parcels, rec, bbl, open, onToggle }: { game: GameState; parcels: ParcelTable; rec: ParcelRecord; bbl: string; open: boolean; onToggle: () => void }) {
  useNativeReads();
  const r = rec.block ? blockReport(game, parcels, rec.block) : null;
  if (!r) return null;
  const n = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v));
  const pts = (v: number) => { const x = Math.round(Math.abs(v)); return `${v > 0 ? "up" : "down"} ${x} point${x === 1 ? "" : "s"}`; };
  void bbl;
  return (
    <Lever label="Neighbourhood" open={open} onToggle={onToggle}
      value={`${n(r.jobs)} jobs`} sub={`${n(r.residents)} residents · 5-minute walk`}>
      <Effect rows={[
        { k: "Jobs · residents", a: "", b: `${n(r.jobs)} · ${n(r.residents)}` },
        { k: "Shops", a: "", b: sf(r.amenitySf) },
        { k: "Demand score since 2000", a: "", b: Math.abs(r.drift) >= 0.5 ? pts(r.drift) : "no change", tone: r.drift > 0.5 ? "good" : r.drift < -0.5 ? "bad" : undefined },
        { k: "Hiring here", a: "", b: Math.abs(r.hiring) < 0.5 ? "in line with the city" : `${r.hiring > 0 ? "ahead of" : "behind"} the city, demand ${pts(r.hiring)}`, tone: r.hiring > 0.5 ? "good" : r.hiring < -0.5 ? "bad" : undefined },
        ...(r.line ? [{ k: "Transit", a: "", b: `${r.line.name} ${r.line.kind ?? "station"} · ${r.line.monthsOut > 0 ? `opens in about ${Math.max(1, Math.round(r.line.monthsOut / 12)) === 1 ? "a year" : `${Math.round(r.line.monthsOut / 12)} years`}` : "open"} · demand up ${r.line.pts}` }] : []),
      ]} />
      <div className="pf-site-mix" aria-label="Who works here">
        {r.trades.map((t, i) => <i key={t.label} style={{ width: `${t.share * 100}%`, background: RAMP[4 - Math.min(4, i)] }} title={`${Math.round(t.share * 100)}% ${t.label.toLowerCase()}`} />)}
      </div>
      <div className="pf-fx-note">{r.trades.map((t) => `${Math.round(t.share * 100)}% ${t.label.toLowerCase()}`).join(" · ")}</div>
    </Lever>
  );
}

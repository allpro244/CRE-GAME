/**
 * THE SITE. What opens from "Site" and from the Land value tile: the old Land
 * desk drawer (land value, assembly, landmark, ground lease, the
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
 * and lists the lots that touch this one even before you own any; the Build bench
 * says what joining them would add (AssembleHint); a lot for sale that touches
 * one of yours says so on its buying file.
 *
 * The card beside it: the land value, the lots sold nearby, then the levers:
 * Assemble, Landmark (where the commission has named the building), Ground lease,
 * Neighbourhood. Facts and the position stay in the full land desk, one click away.
 *
 * Every figure is the engine's own: landRead, landmarkHardship, groundLeaseQuote, leasedFeeValue, mergeCost,
 * assemblyPayoff, blockReport, ownerOf / holderOf.
 */
import { OffMarket, signedSale } from "@/ui/panels/file/OffMarket";
import { chargeWords, fileDueOn } from "@/ui/loanCharges";
import { createContext, useContext, useMemo, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent } from "react";
import { useStore } from "@/state/store";
import type { GameState, GroundReview } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import type { ParcelTable, ParcelRecord, Adjacency } from "@/data/types";
import { cityAppraisal, resolveRec, plateEfficiency, bareLandRec, leasedFeeValue } from "@/iface/gen/value";
import { groundLeaseExpenseBreakdown, groundLeaseQuote, mergeCost, siteDeeds, assemblyPayoff } from "@/iface/gen/actions";
import { GROUND_REVIEW_LABEL, GROUND_TERM_MIN } from "@/shared/actions";
import { landmarkHardship } from "@/iface/gen/zoning";
import { ownerOf } from "@/iface/gen/rivals";
import { holderOf } from "@/iface/gen/owners";
import { LandComps } from "./LandComps";
import { isCivicLand } from "@/iface/gen/demand";
import { blockReport } from "@/iface/gen/demand";
import { usd, sf } from "@/ui/format";
import { shortNow } from "@/ui/kit/scheme";
import { clearBill, clearingOf } from "@/ui/rebuild";
import { useClosingCheck } from "@/ui/closingCheck";
import { whyNoRaze } from "./read";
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

export type LL = [number, number];
export type FC = { features: { geometry: { type: string; coordinates: unknown }; properties?: Record<string, unknown> | null }[] };
const RINGS = new WeakMap<object, Map<string, LL[][]>>();
/** Every deed's rings, indexed once per city drawing. */
export function ringIndex(fc: FC): Map<string, LL[][]> {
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
export function centroids(fc: FC, ix: Map<string, LL[][]>): [string, LL][] {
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

/** The site with the lots `add` joined to it: its land. What would pay best on it is the engine's to say once they are joined. */
const siteWith = (rec: ParcelRecord, add: ParcelRecord[]) => ({ lotArea: [rec, ...add].reduce((a, r) => a + r.lotArea, 0) });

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
  let text: string, btn = "View site";
  // (a lot with a building on it is never picked for you: joining it takes the building down)
  const empty = eligible.filter((x) => !x.clear);
  if (empty.length) {
    const after = siteWith(rec, empty.flatMap((x) => x.rec ?? []));
    text = `${empty.length} adjoining lot${empty.length === 1 ? "" : "s"} can be assembled: ${sf(rec.lotArea)} to ${sf(after.lotArea)}.`;
    btn = "Assemble";
  } else if (eligible.length) {
    text = `${eligible[0].rec?.address ?? eligible[0].bbl} adjoins and is yours. Clear it for ${usd(eligible[0].clear)} to assemble.`;
  } else if (blocked.length) {
    text = `Cannot assemble ${blocked[0].rec?.address ?? blocked[0].bbl}: ${whyNot(blocked[0].why)}.`;
  } else {
    const vac = near.filter((x) => x.vacant).length;
    text = `${near.length} adjoining lot${near.length === 1 ? "" : "s"}, not owned${vac ? `, ${vac} vacant` : ""}.`;
  }
  return (
    <div className="pf-asm-hint">
      <span>{text}</span>
      <button type="button" className="btn btn-sm" onClick={() => { if (empty.length && ctx) ctx.setJoins(empty.map((x) => x.bbl)); onOpen(); }}>{btn}</button>
    </div>
  );
}
/** Why a lot of yours cannot join yet, and what to do about it. */
const whyNot = (why: string | null | undefined) => (why?.endsWith(" standing") ? `${why.toLowerCase()}, demolish first` : why ?? "");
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
  { k: "you", label: "Yours" }, { k: "firm", label: "Firm" }, { k: "holder", label: "Private owner" }, { k: "city", label: "City" },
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
        psf: rec ? cityAppraisal(game, rec.bbl).land : 0,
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
  if (!block) return <div className="pf-site"><div className="pf-dim pf-quiet">Block plan not loaded.</div></div>;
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
  // a scale bar: a round number of feet about a fifth of the plan
  const want = (W / 5) * mPerPx * 3.28084;
  const mag = Math.pow(10, Math.floor(Math.log10(want)));
  const feet = [1, 2, 5].map((k) => k * mag).filter((m) => m <= want).pop() ?? mag;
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
      : [{ c: "var(--pf-empty)", label: "Vacant" }, { c: RAMP[0], label: "Low" }, { c: RAMP[4], label: `${fHi.toFixed(1)} FAR` }];
  return (
    <div className="pf-site">
      <svg ref={svg} className="pf-site-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Block plan"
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
          <text key={"t" + l.bbl} x={l.cx} y={l.cy} className="pf-site-tag" textAnchor="middle" dominantBaseline="middle">This site</text>
        ))}
        {lots.filter((l) => canJoin.has(l.bbl) && !joined.has(l.bbl)).map((l) => (
          <text key={"p" + l.bbl} x={l.cx} y={l.cy} className="pf-site-plus" textAnchor="middle" dominantBaseline="middle">+</text>
        ))}
        <g transform={`translate(${W - 14 - feet * 0.3048 / mPerPx},${H - 14})`} className="pf-site-scale">
          <path d={`M0,-4 V0 H${(feet * 0.3048 / mPerPx).toFixed(1)} V-4`} />
          <text x={(feet * 0.3048 / mPerPx) / 2} y={-7} textAnchor="middle">{feet} ft</text>
        </g>
      </svg>
      <div className="pf-site-read">
        {sel ? (
          <>
            <b>{sel.site ? "This site" : sel.rec.address}</b>, {sel.vacant ? "vacant" : useLabel(sel.rec)}, {sf(sel.rec.lotArea)} lot, {sel.who.name}, land ${Math.round(sel.psf).toLocaleString()}/sf{sel.far > 0 ? `, FAR ${sel.far.toFixed(1)}` : ""}
          </>
        ) : eligible.length ? "+ Can be assembled" : null}
      </div>
      <div className="pf-legend">
        {legend.map((l) => <span key={l.label}><i style={{ background: l.c }} />{l.label}</span>)}
        <span><i className="pf-lg-site" />This site</span>
        {ctx.joins.length > 0 && <span><i className="pf-lg-join" />Assembling</span>}
      </div>
    </div>
  );
}

export function SiteLensCtl() {
  const ctx = useContext(SiteCtx);
  if (!ctx) return null;
  const L: { k: SiteLens; label: string }[] = [
    { k: "owner", label: "Owner" },
    { k: "land", label: "Land $/sf" },
    { k: "far", label: "FAR" },
  ];
  return (
    <div className="pf-seg-ctl" role="tablist" aria-label="Color by">
      {L.map((l) => (
        <button key={l.k} type="button" role="tab" aria-selected={ctx.lens === l.k}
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
        <div className="pf-lever-text">Assembled into <b>{parent?.address ?? isChild}</b>, which carries its value.</div>
        <Acts><button type="button" className="btn btn-sm" onClick={() => { st.select(isChild); st.focus(isChild, true); }}>Open site</button></Acts>
      </div>
    );
  }

  const land = cityAppraisal(game, bbl);
  const lot = Math.max(1, rec.lotArea);
  const gl = game.groundLeases?.[bbl];
  const vacant = rec.class === "land" && rec.bldgArea === 0;
  return (
    <div className="pf-bench">
      {ctx.pick && <NextDoor b={ctx.pick} game={game} parcels={parcels} siteBbl={bbl} />}
      <table className="tb"><tbody>
        <tr><td>Land appraisal, {monthLabel(land.landM)}</td><td className="n"><b>{usd(Math.round(land.land * lot))}</b></td></tr>
        <tr><td>Land appraisal/sf</td><td className="n">${Math.round(land.land).toLocaleString()}</td></tr>
        <tr><td>Lot</td><td className="n">{sf(rec.lotArea)}</td></tr>
      </tbody></table>
      <LandComps game={game} parcels={parcels} bbl={bbl} />

      {gl ? <LeasedFee f={f} game={game} parcels={parcels} />
        : (
          <>
            <AssembleLever f={f} game={game} parcels={parcels} open={lever === "assemble"} onToggle={() => tog("assemble")} />
            <LandmarkLever f={f} game={game} parcels={parcels} open={lever === "landmark"} onToggle={() => tog("landmark")} />
            {vacant && <GroundLever f={f} game={game} parcels={parcels} open={lever === "ground"} onToggle={() => tog("ground")} />}
          </>
        )}
      <HoodLever game={game} parcels={parcels} rec={rec} open={lever === "hood"} onToggle={() => tog("hood")} />
      {h && (
        <Acts><button type="button" className="btn btn-sm" onClick={onDesk}>Facts and tax</button></Acts>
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
  const at = cityAppraisal(game, r.bbl), psf = at.land;
  return (
    <div className="pf-site-pick">
      <div className="pf-site-pick-h"><b>{r.address}</b><button type="button" className="pf-link" onClick={() => ctx.setPick(null)} aria-label="Close">×</button></div>
      <div className="pf-site-pick-l">{vac ? "Vacant" : useLabel(r)}, {sf(r.lotArea)} lot{!vac ? `, ${Math.round(r.bldgArea).toLocaleString()} GSF` : ""}. {who.name}</div>
      <div className="pf-site-pick-l">Land appraised {monthLabel(at.landM)}, {usd(Math.round(psf * r.lotArea))}, ${Math.round(psf).toLocaleString()}/sf</div>
      {no && <div className="pf-site-pick-l pf-dim">Cannot assemble: {whyNot(no.why)}.</div>}
      <Acts>
        {can && <button type="button" className={"btn btn-sm" + (on ? " on" : "")} onClick={() => ctx.setJoins(on ? ctx.joins.filter((x) => x !== root) : [...ctx.joins, root])}>{on ? "Remove" : "Add to site"}</button>}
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
  const [sure, setSure] = useState(false);
  const near = useNextDoorLots(game, parcels, bbl);
  const rec = resolveRec(parcels, game, bbl);
  if (!rec || !h) return null;
  const children = siteDeeds(game, bbl).slice(1);
  const mineNear = new Set([...eligible, ...blocked].map((x) => x.bbl));
  const others = near.filter((x) => !mineNear.has(x.bbl));
  const vacant = rec.class === "land" && rec.bldgArea === 0;
  const selfBlocked = game.groundLeases?.[bbl] ? "This lot is ground leased"
    : (vacant ? signedSale(game, bbl) : whyNoRaze(game, bbl, h))?.replace(/\.$/, "") ?? null;
  const picked = ctx.joins.filter((n) => eligible.some((x) => x.bbl === n));
  const empty = eligible.filter((x) => !x.clear);
  // every building this press takes down, this one first
  const down = picked.length && !selfBlocked ? [...(vacant ? [] : [{ name: rec.address, cost: clearBill(game, parcels, h, rec).total }]),
    ...eligible.filter((x) => x.clear && picked.includes(x.bbl)).map((x) => ({ name: x.rec?.address ?? x.bbl, cost: x.clear }))] : [];
  const pickedDeeds = picked.reduce((a, n) => a + siteDeeds(game, n).length, 0);
  const cost = mergeCost(game, siteDeeds(game, bbl).length + pickedDeeds);
  const bare = [...(vacant ? [bbl] : []), ...picked.filter((n) => !eligible.find((x) => x.bbl === n)?.clear)];
  const payoff = picked.length ? assemblyPayoff(game, bare) : { due: 0, balance: 0, penalty: 0, deeds: [] as string[] };
  const after = siteWith(rec, eligible.flatMap((x) => (picked.includes(x.bbl) && x.rec ? [x.rec] : [])));
  const rows: Fx[] = picked.length ? [
    { k: "Land", a: sf(rec.lotArea), b: sf(after.lotArea) },
  ] : [];
  if (picked.length) {
    const pe0 = plateEfficiency(rec.lotArea * 0.62), pe1 = plateEfficiency(after.lotArea * 0.62);
    if (pe1 / pe0 > 1.005) rows.push({ k: "Rentable area per floor", a: "", b: `+${((pe1 / pe0 - 1) * 100).toFixed(1)}%`, tone: "good" });
    for (const x of down) rows.push({ k: `Clear and demolish ${x.name}`, a: "", b: usd(x.cost), tone: "bad" });
    rows.push({ k: "Survey and legal", a: "", b: usd(cost) });
    if (payoff.due > 0) rows.push({ k: "Loan payoff", a: "", b: `${usd(payoff.due)}${payoff.penalty > 0 ? `, incl. ${usd(payoff.penalty)} ${chargeWords(payoff.penalty, payoff.deeds.reduce((n, d) => n + (game.holdings[d] ? fileDueOn(game.holdings[d]) : 0), 0))}` : ""}` });
  }
  const opts = { payoff: true, clear: down.length > 0 };
  const sum = cost + payoff.due + down.reduce((n, x) => n + x.cost, 0);
  // the whole press, run on a copy: what it takes, and what would still stop it
  const { err: no, spent } = useClosingCheck(game, parcels, "assembleLots", picked.length && !selfBlocked && shortNow(game, parcels, sum) <= 0 ? [[bbl, ...picked], opts] : null);
  const join = () => { setSure(false); useStore.getState().assemble([bbl, ...picked], opts); ctx.setJoins([]); ctx.setPick(null); };
  return (
    <Lever label="Assemble" open={open} onToggle={onToggle}
      value={picked.length ? `${picked.length} selected` : eligible.length ? `${eligible.length} eligible` : children.length ? `${children.length + 1} lots assembled` : near.length ? `${near.length} adjoining` : "None adjoining"}>
      {eligible.length === 0 && <div className="pf-lever-text">Only adjoining lots you own can be assembled.</div>}
      {children.length > 0 && <div className="pf-lever-text">Assembled: {children.length + 1} lots.</div>}
      {selfBlocked && (eligible.length > 0 || blocked.length > 0) && <div className="pf-lever-text pf-warn">{selfBlocked}.</div>}
      <div className="pf-site-list">
        {eligible.map((x) => {
          const on = picked.includes(x.bbl);
          return (
            <button key={x.bbl} type="button" className={"pf-site-row" + (on ? " on" : "")} disabled={!!selfBlocked} aria-pressed={on}
              onMouseEnter={() => ctx.setPick(x.bbl)}
              onClick={() => ctx.setJoins(on ? picked.filter((n) => n !== x.bbl) : [...picked, x.bbl])}>
              <i aria-hidden>{on ? "−" : "+"}</i><b>{x.rec?.address ?? x.bbl}</b>
              <span>{sf(x.area)}{x.deeds > 1 ? `, ${x.deeds} lots` : ""}{x.clear > 0 && x.rec ? `, ${useLabel(x.rec)}, ${usd(x.clear)} to clear` : x.loan > 0 ? `, ${usd(x.loan)} loan` : ""}</span>
            </button>
          );
        })}
        {blocked.map((x) => (
          <div key={x.bbl} className="pf-site-row off"><i /><b>{x.rec?.address ?? x.bbl}</b><span>{whyNot(x.why)}</span></div>
        ))}
      </div>
      {others.length > 0 && <>
        <div className="pf-sub-h">Adjoining, not owned</div>
        <div className="pf-site-list">
          {others.map((x) => (
            <button key={x.bbl} type="button" className="pf-site-row ext" onMouseEnter={() => ctx.setPick(x.bbl)} onClick={() => ctx.setPick(x.bbl)}>
              <i /><b>{x.rec.address}</b>
              <span>{x.vacant ? "Vacant" : useLabel(x.rec)}, {sf(x.rec.lotArea)}, {x.who.name}</span>
            </button>
          ))}
        </div>
      </>}
      <Effect rows={rows} />
      {picked.length > 0 && !selfBlocked && <OffMarket bbls={[bbl, ...picked]} />}
      {picked.length > 0 && !selfBlocked && no && <div className="pf-lever-text pf-bad">{no}</div>}
      {picked.length > 0 && !selfBlocked && (sure && down.length > 0 ? (
        <div className="pf-confirm">
          <div className="pf-confirm-h">Clear and assemble</div>
          <div className="pf-lever-text">{down.map((x) => x.name).join(", ")} come{down.length === 1 ? "s" : ""} down this month. Every lease there ends. Cannot be undone.</div>
          <Acts>
            <PayBtn main cost={spent ?? sum} off={!!no} onClick={join}>Clear and assemble</PayBtn>
            <button type="button" className="btn btn-sm" onClick={() => setSure(false)}>Cancel</button>
          </Acts>
        </div>
      ) : (
        <Acts>
          <PayBtn main cost={spent ?? sum} off={!!no} onClick={() => (down.length ? setSure(true) : join())}>{down.length ? "Clear and assemble" : "Assemble"}</PayBtn>
          {empty.length > 1 && !empty.every((x) => picked.includes(x.bbl)) && <button type="button" className="btn btn-sm" onClick={() => ctx.setJoins(empty.map((x) => x.bbl))}>Select all {empty.length} empty lots</button>}
          <button type="button" className="btn btn-sm" onClick={() => ctx.setJoins([])}>Clear selection</button>
        </Acts>
      ))}
      {picked.length === 0 && empty.length > 1 && !selfBlocked && (
        <Acts><button type="button" className="btn btn-sm" onClick={() => ctx.setJoins(empty.map((x) => x.bbl))}>Select all {empty.length} empty lots</button></Acts>
      )}
    </Lever>
  );
}

/** A button that pays today. When your cash and your line of credit cannot cover it, it is off and says what is missing. */
function PayBtn({ cost, main, off, onClick, children }: { cost: number; main?: boolean; off?: boolean; onClick: () => void; children: ReactNode }) {
  const game = useStore((s) => s.game)!, parcels = useStore((s) => s.parcels)!;
  const short = shortNow(game, parcels, cost);
  return (
    <button type="button" className={"btn btn-sm" + (main ? " btn-buy" : "")} disabled={short > 0 || off} onClick={onClick}>
      {children} {usd(cost)}{short > 0 ? `, ${usd(short)} short` : ""}
    </button>
  );
}

function LandmarkLever({ f, game, parcels, open, onToggle }: { f: FileRead; game: GameState; parcels: ParcelTable; open: boolean; onToggle: () => void }) {
  useNativeReads();
  const { bbl } = f;
  const landmarked = game.landmarks?.[bbl] !== undefined;
  const cal = game.landmarkCalendar?.[bbl];
  const hq = (cal || landmarked) && open ? landmarkHardship(game, parcels, bbl) : null;
  if (!landmarked && !cal) return null;
  const test: Fx[] = hq ? [
    { k: "NOI", a: "", b: usd(hq.noi) },
    { k: "Hardship threshold", a: "", b: `${usd(hq.needed)}, 6% of ${usd(hq.assessed)} assessed value` },
    { k: cal?.contest ? "Legal fees paid" : "Legal fees, non-refundable", a: "", b: usd(cal?.contest?.cost ?? hq.counsel) },
    { k: "Hardship claim today", a: "", b: hq.hardship ? "Would win" : "Would lose", tone: hq.hardship ? "good" : "bad" },
  ] : [];
  return (
    <Lever label="Landmark" value={landmarked ? "Designated" : `Vote ${monthLabel(cal!.voteM)}`} open={open} onToggle={onToggle} tone={cal ? "warn" : undefined}>
      {/* CALENDARED, NOT YET DESIGNATED (zoning.ts tickLandmarks): nothing
          comes down until the vote, and the owner may contest on hardship:
          the law's own test, read on the day the commission sits. */}
      {cal && !cal.designated && (
        <>
          <div className="pf-lever-text">No demolition before the vote. If designated: no demolition or enlargement, permanently. Rents about 7% above market.</div>
          {hq && <Effect rows={test} note="Granted only if NOI is below the threshold at the vote." />}
          {game.holdings[bbl] && !cal.contest && hq && (
            <Acts>
              <PayBtn main={hq.hardship} cost={hq.counsel} onClick={() => useStore.getState().contestLandmark(bbl)}>Contest</PayBtn>
            </Acts>
          )}
          {cal.contest && <div className="pf-fx-note">Contested.</div>}
        </>
      )}
      {landmarked && <div className="pf-lever-text">No demolition or enlargement, permanently. Rents about 7% above market.{cal?.designated ? ` Hardship ruling ${monthLabel(cal.voteM)}.` : ""}</div>}
      {landmarked && !cal && hq && game.holdings[bbl] && (
        <>
          <Effect rows={test} note="Lifted only if NOI is below the threshold at the ruling." />
          <Acts>
            <PayBtn main={hq.hardship} cost={hq.counsel} onClick={() => useStore.getState().contestLandmark(bbl)}>File hardship</PayBtn>
          </Acts>
        </>
      )}
    </Lever>
  );
}

function GroundLever({ f, game, parcels, open, onToggle }: { f: FileRead; game: GameState; parcels: ParcelTable; open: boolean; onToggle: () => void }) {
  useNativeReads();
  const { bbl, h } = f;
  const [years, setYears] = useState(GROUND_TERM_MIN + 30);
  const [review, setReview] = useState<GroundReview>("fixed");
  const st = useStore.getState();
  const offer = h.groundOffer;
  const blockedBy = game.btsProspects?.[bbl] ? `${game.btsProspects[bbl].name} has signed for a build-to-suit here.` : null;
  // no lender allows a ground lease on mortgaged land: the loan is repaid in the same press, tenant or no tenant
  const owed = open && !offer ? clearingOf(game, parcels, h) : null, repay = owed?.payoff ?? 0;
  const oq = offer && open ? groundLeaseQuote(game, parcels, bbl, offer.years, offer.review ?? "fixed") : null;
  const q = !offer && !blockedBy && open ? groundLeaseQuote(game, parcels, bbl, years, review) : null;
  return (
    <Lever label="Ground lease" open={open} onToggle={onToggle}
      value={offer ? `Offered, ${offer.years} yr` : blockedBy ? "Blocked" : undefined}>
      {blockedBy && <div className="pf-lever-text pf-warn">{blockedBy}</div>}
      {offer && oq && (
        <>
          <Effect rows={[
            { k: "Ground rent, NNN", a: "", b: `${usd(oq.cashFlow.netRentYr)}/yr` },
            { k: "Rent adjustments", a: "", b: oq.reviewNote },
            { k: "Offered since", a: "", b: monthLabel(offer.sinceM) },
          ]} note="Few takers, fewest at market reset. A tenant can sign any month, at that month's rent." />
          <Acts><button type="button" className="btn btn-sm" onClick={() => st.pullGroundOffer(bbl)}>Withdraw offer</button></Acts>
        </>
      )}
      {q && (
        <>
          <div className="pf-choices">
            {(["fixed", "cpi", "fmv"] as GroundReview[]).map((r) => (
              <Choice key={r} on={review === r} now={false} label={GROUND_REVIEW_LABEL[r]}
                blurb={r === "fixed" ? "Highest rent, fastest to lease." : r === "cpi" ? "Tracks inflation." : "Capped. Lowest rent, slowest to lease."}
                onPick={() => setReview(r)} />
            ))}
          </div>
          <div className="pf-ask-top"><span>Term</span><b>{years} yr, to {monthLabel(game.month + years * 12)}</b></div>
          <div className="pf-range-wrap"><input type="range" className="pf-range" min={GROUND_TERM_MIN} max={99} step={1} value={years} aria-label="Term" onChange={(e) => setYears(+e.target.value)} /></div>
          <Effect rows={[
            { k: "Ground rent, NNN", a: "", b: `${usd(q.cashFlow.netRentYr)}/yr, ${q.capPct}% of land value` },
            { k: "Rent adjustments", a: "", b: q.reviewNote },
            { k: "At expiration", a: "", b: q.padOnly ? "Land reverts, building not included" : "Land and building revert to you" },
          ]} note={q.termNote} />
          <OffMarket bbls={[bbl]} />
          {repay > 0 && <div className="pf-lever-text pf-warn">{usd(repay)} {owed!.release > 0 ? "releases it from the facility" : "repays its loan"} today{owed!.penalty > 0 ? `, incl. ${usd(owed!.penalty)} ${owed!.release > 0 ? "over its share" : chargeWords(owed!.penalty, fileDueOn(h))}` : ""}, even if no tenant signs.</div>}
          {h.btsOffer && <div className="pf-lever-text pf-warn">Ends the build-to-suit listing.</div>}
          <Acts>{repay > 0 ? <PayBtn main cost={repay} onClick={() => st.groundLease(bbl, years, review)}>Repay and offer ground lease,</PayBtn>
            : <button type="button" className="btn btn-sm btn-buy" onClick={() => st.groundLease(bbl, years, review)}>Offer ground lease</button>}</Acts>
          <div className="pf-fx-note">You carry the land until a tenant signs.</div>
        </>
      )}
    </Lever>
  );
}

/** A building's use in a sentence. */
const useWord = (u: string | undefined) => (u ? devUseLabel(u).toLowerCase() : "building");

/** A leased fee: the land under someone else's building. */
function LeasedFee({ f, game, parcels }: { f: FileRead; game: GameState; parcels: ParcelTable }) {
  useNativeReads();
  const gl = game.groundLeases![f.bbl];
  const rev: GroundReview = gl.review ?? "fixed";
  const bare = bareLandRec(parcels, game, f.bbl);
  const fee = bare ? leasedFeeValue(gl, bare, game.econ, game.month, gl.sf ?? game.built?.[f.bbl]?.bldgArea ?? 0) : 0;
  const cf = groundLeaseExpenseBreakdown(gl.rentYr);
  const job = (game.cityJobs ?? []).find((j) => j.bbl === f.bbl && j.groundLease);
  const next = rev === "fixed" ? `+${gl.stepPct}%` : rev === "cpi" ? "CPI, 2% to 4%" : `to market, max ${(gl.fmvCapPct ?? 3.5).toFixed(1)}%/yr`;
  const total = Math.max(1, gl.endM - (gl.startM ?? game.month));
  const left = Math.max(0, gl.endM - game.month);
  return (
    <div className="pf-site-fee">
      <div className="pf-ask-top"><span>Ground lease, {gl.tenant}</span><b>{(left / 12).toFixed(0)} yr left</b></div>
      <div className="pf-meter"><div className="pf-meter-fill" style={{ width: `${(100 * (1 - left / total)).toFixed(1)}%` }} /></div>
      <Effect rows={[
        { k: "Ground rent, NNN", a: "", b: `${usd(cf.netRentYr)}/yr` },
        { k: "Next adjustment", a: "", b: `${monthLabel(gl.lastStepM + gl.stepEveryM)}, ${next}` },
        { k: "Leased fee value", a: "", b: usd(fee) },
        { k: "Expires", a: "", b: monthLabel(gl.endM) },
        ...(job && !gl.builtM ? [{ k: "Under construction", a: "", b: `${job.floors} floors, ${useWord(job.use)}, delivers ${monthLabel(job.deliverM)}` }] : []),
        ...(gl.builtM !== undefined ? [{ k: "Building", a: "", b: `${gl.floors ? `${gl.floors} floors, ` : ""}${useWord(gl.use)}, opened ${monthLabel(gl.builtM)}` }] : []),
      ]} note="Land and building revert to you at expiration or tenant default. A sale transfers the lease." />
    </div>
  );
}

function HoodLever({ game, parcels, rec, open, onToggle }: { game: GameState; parcels: ParcelTable; rec: ParcelRecord; open: boolean; onToggle: () => void }) {
  useNativeReads();
  const r = rec.block ? blockReport(game, parcels, rec.block) : null;
  if (!r) return null;
  const n = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v));
  const pts = (v: number) => `${v > 0 ? "+" : "−"}${Math.round(Math.abs(v))} pts`;
  const tone = (v: number) => (v > 0.5 ? "good" as const : v < -0.5 ? "bad" as const : undefined);
  return (
    <Lever label="Neighborhood" open={open} onToggle={onToggle} value={`${n(r.jobs)} jobs in 5 min walk`}>
      <Effect rows={[
        { k: "Residents", a: "", b: n(r.residents) },
        { k: "Retail", a: "", b: sf(r.amenitySf) },
        { k: "Demand since 2000", a: "", b: Math.abs(r.drift) >= 0.5 ? pts(r.drift) : "Flat", tone: tone(r.drift) },
        { k: "Hiring vs city", a: "", b: Math.abs(r.hiring) < 0.5 ? "In line" : `Demand ${pts(r.hiring)}`, tone: tone(r.hiring) },
        ...(r.line ? [{ k: "Transit", a: "", b: `${r.line.name} ${r.line.kind ?? "station"}, ${r.line.monthsOut > 0 ? `opens in about ${Math.max(1, Math.round(r.line.monthsOut / 12))} yr` : "open"}, demand +${r.line.pts} pts` }] : []),
      ]} />
      <div className="pf-site-mix" aria-hidden>
        {r.trades.map((t, i) => <i key={t.label} style={{ width: `${t.share * 100}%`, background: RAMP[4 - Math.min(4, i)] }} />)}
      </div>
      <div className="pf-fx-note">Employment: {r.trades.map((t) => `${Math.round(t.share * 100)}% ${t.label.toLowerCase()}`).join(", ")}</div>
    </Lever>
  );
}

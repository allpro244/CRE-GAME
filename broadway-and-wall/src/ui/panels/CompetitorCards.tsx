import { derive } from "@/ui/derive";
import { useNativeReads } from "@/state/nativeReads";
import { useStore } from "@/state/store";
import type { GameState, Rival } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { headliners } from "@/iface/gen/storyline";
import type { Arc } from "@/shared/types/engine/storyline";
import { ARC_LABEL, ROLE_LABEL } from "@/shared/storyline";
import { LineChart } from "@/ui/Chart";
import { mindOf, planWord } from "@/iface/gen/firmMind";
import { movesOf, streetMoves } from "@/iface/gen/firmLog";
import { usd } from "@/ui/format";
import { resolveRec } from "@/iface/gen/value";
import { positionOf } from "@/iface/gen/rivals";
import { beliefRows, cardLines, latestPlan } from "@/iface/gen/firmCard";
import type { Deadline } from "@/shared/types/engine/firmCard";
import { SECTOR_LABEL } from "@/shared/market";
import { plain } from "@/ui/panels/markets/Today";

// THE CAST — COMPETITORS_PLAN.md §6–§7. Who matters right now, what each is in
// the middle of, and what is about to happen to it. Everything here reads the
// engine's own state through engine/storyline.ts and the firm's mind
// (engine/firmMind.ts, engine/firmCard.ts); none of it can move the economy.

const ARC_TONE: Partial<Record<Arc, string>> = {
  overreaching: "chip-reno", strained: "chip-sweep", crisis: "chip-distress",
  foreclosed: "chip-distress", fireSale: "chip-distress", rescued: "chip-listed",
};

/** The engine writes a firm's card in the trade's shorthand; these are the same facts in plain words. */
const SAID: [RegExp, string][] = [
  [/any class/, "any type of building"],
  [/targets ([\d.]+)% unlevered/, "wants $1% a year before debt"],
  [/targets ([\d.]+)% levered IRR/, "wants $1% a year after debt"],
  [/targets ([\d.]+)% its cost of space/, "buys space for its own use, at $1% a year"],
  [/(\d+)% LTV, (\d+)% at most/, "borrows $1% of value, $2% at most"],
  [/no planned exit/, "no planned sale"],
  [/([\d.]+)-year holds/, "sells after $1 years"],
  [/, (\d{4}) vintage/, ", raised in $1"],
  [/A closed-end vehicle ending (\d+)/, "A fund that ends in $1"],
  [/builds to hold/, "builds to keep"],
  [/land to bank for the builders/, "land to sell to builders later"],
  [/no edge on its record yet/, "nothing special so far"],
  [/hold for income/g, "keep for the rent"],
  [/lease up and hold/g, "fill and keep"],
  [/lease up and sell/g, "fill and sell"],
  [/\breposition\b/g, "fix up and raise rents"],
  [/\boccupy\b/g, "use it itself"],
  [/bank land/g, "buy land and wait"],
  [/buy debt and distress/g, "buy bad loans and forced sales"],
  [/ us real estate/, " US real estate"],
  [/The most levered book in a boom/, "The most debt of any firm in a boom"],
  [/A distress buyer with cash, and distress on the tape/, "Has cash to spend, and there are forced sales to buy"],
  [/Owns or is building next to your book/, "Owns or is building next to you"],
  [/Its planned hold ends on (\d+ buildings?) by/, "Plans to sell $1 by"],
  [/(\d+) balloon(s?) due within a year, book at (\d+)% LTV/, "$1 loan$2 due within a year, owes $3% of value"],
  [/Tops out at/, "Finishes building at"],
  [/of LP commitments still to call/, "of its investors' money still to draw"],
  [/^(\d+): (\S+%) on its equity against the street's (\S+%)/, "$1: $2 on its own money, $3 for the typical firm"],
  [/ with (\d+ buildings?) on the book/, " while it owned $1"],
  [/went out to raise on the record/, "went out to raise money for a firm of their own"],
  [/\bmultifamily\b/g, "apartments"],
  [/One of the biggest books in town/, "One of the biggest firms in town"],
  [/^assembled (\d+ lots)/, "Joined $1"],
  [/nothing on the book, no scheme under way, and not enough in the account/, "no buildings left, nothing being built, and not enough cash"],
  [/^Repositioning /, "Started fixing up "],
  [/^Finished repositioning /, "Finished fixing up "],
  // a firm's plan for one building (firmplans.rs label)
  [/hold and sell in/, "keep and sell in"],
  [/ of work\), hold\b/, " of work), then keep"],
  [/let the empty space in (\d+) months and hold/, "fill the empty space in $1 months and keep"],
  [/\bin 1 months\b/, "in 1 month"],
  [/bank the land for a builder/, "keep the land to sell to a builder"],
  [/(sell in \d+) at ([\d.]+%)/, "$1 at a $2 cap rate"],
  [/ · ([\d.]+)% unlevered$/, " · wants $1% a year before debt"],
  [/ · ([\d.]+)% levered$/, " · wants $1% a year after debt"],
  [/ · ([\d.]+)% cost of space$/, " · for its own use, at $1% a year"],
];
const said = (t: string) => SAID.reduce((x, [from, to]) => x.replace(from, to), plain(t));
/** The outlook line: its rent and price view against the published survey, then how it treats a trend. */
function saidOutlook(t: string): string {
  const m = /^reads rent growth ([+−])([\d.]+) points a year against the survey and exit caps ([+−])([\d.]+) points · (.*)$/.exec(t);
  if (!m) return said(t);
  const flat = (v: string) => Number(v) < 0.05;
  const rents = flat(m[2]) ? "expects rents to grow as the published survey says" : `expects rents to grow ${m[2]} points a year ${m[1] === "+" ? "faster" : "slower"} than the published survey`;
  const prices = flat(m[4]) ? "" : `, and prices to be ${m[3] === "+" ? "weaker" : "stronger"} (cap rates ${m[4]} points ${m[3] === "+" ? "higher" : "lower"})`;
  const trend = m[5].startsWith("follows") ? "thinks what is happening now will go on" : m[5].startsWith("leans") ? "thinks what is happening now will turn" : "gives little weight to the latest trend";
  return `${rents}${prices} · ${trend}`;
}

/** A firm's mandate in three numbers, for the strip: its leverage, its hold and what it runs (engine/firmMind.ts). */
function mindGlance(game: GameState, id: string): { k: string; v: string }[] {
  // the state's own firm: the headliners' `r` is a copy, and the engine answers only for a firm of this state
  const r = game.rivals.find((x) => x.id === id);
  if (!r) return [];
  const m = mindOf(game, r);
  return [
    { k: "Borrows", v: `aims for ${Math.round(m.ltvTarget * 100)}% of value, ${Math.round(m.ltvMax * 100)}% at most` },
    { k: "Sells", v: m.holdYears === null ? "no planned sale" : `after ${m.holdYears} years` },
    { k: "Plans", v: m.box.plans.slice(0, 2).map((p) => said(planWord(p))).join(", ") + (m.box.plans.length > 2 ? " and more" : "") },
  ];
}

export function HeadlinerStrip({ onOpen }: { onOpen: (id: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const cast = derive(game, "street.headliners", () => headliners(game, parcels), [parcels]);
  if (!cast.length) return null;
  return (
    <div className="page-section">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 8, marginTop: 6 }}>
        {cast.map((h) => (
          <div key={h.r.id} className="deal" style={{ cursor: "pointer", margin: 0 }} onClick={() => onOpen(h.r.id)}
            title="Open this firm's page">
            <div style={{ display: "flex", justifyContent: "space-between", gap: 6, alignItems: "baseline" }}>
              <strong>{h.r.name}</strong>
              <span className={"chip " + (ARC_TONE[h.arc] ?? "chip-zone")}>{ARC_LABEL[h.arc]}</span>
            </div>
            <div className="dim" style={{ fontSize: 12 }}>
              {h.label}{h.role ? <> · <b>{ROLE_LABEL[h.role]}</b></> : null}
            </div>
            {h.why && <div className="hint" style={{ margin: "4px 0" }}>{said(h.why)}</div>}
            <div className="grid" style={{ margin: "4px 0" }}>
              {mindGlance(game, h.r.id).map((x) => (
                <div key={x.k} style={{ display: "contents" }}>
                  <div className="k">{x.k}</div><div className="v mono">{x.v}</div>
                </div>
              ))}
            </div>
            {h.coming.length > 0 && (
              <ul style={{ margin: "4px 0 0 16px", padding: 0, fontSize: 12 }}>
                {h.coming.map((c) => <li key={c}>{said(c)}</li>)}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * THE RACE — your net worth against the headliners', a point a year. The
 * firms' points are stamped each January from their own marks (eqHist); yours
 * are the year marks the league table already keeps.
 */
export function RaceChart() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const cast = derive(game, "street.headliners5", () => headliners(game, parcels, 5), [parcels]);
  const marks = (game.yearMarks ?? []).filter((m) => m.y >= 0);
  const years = Math.max(marks.length, ...cast.map((h) => h.r.eqHist?.length ?? 0));
  if (years < 2) return null;
  const last = marks.length ? marks[marks.length - 1].y + 1 : Math.floor(game.month / 12);
  const first = Math.max(1, last - 29);
  const xs = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const at = (hist: [number, number][] | undefined, y: number) => hist?.find((p) => p[0] === y)?.[1] ?? NaN;
  const palette = ["#6d8fa8", "#a8402e", "#2f5d4a", "#7a5f9e", "#b08d3f"];
  const series = [
    { label: "You", color: "#8a6d1f", pts: xs.map((y) => marks.find((m) => m.y + 1 === y)?.nw ?? NaN) },
    ...cast.map((h, i) => ({ label: h.r.name, color: palette[i % palette.length], pts: xs.map((y) => at(h.r.eqHist, y)) })),
  ];
  return (
    <div className="page-section">
      <div className="page-section-head">Net worth, year by year: you and the firms to watch</div>
      <LineChart
        height={150}
        series={series}
        yFmt={(v) => usd(v)}
        xLabels={[String(START_YEAR + first - 1), String(START_YEAR + last - 1)]}
        xAt={(i) => String(START_YEAR + xs[i] - 1)}
      />
    </div>
  );
}

// ---------------------------------------------------------------- the firm page

const CLASS_COLOR: Record<string, string> = {
  office: "#3b6fb6", multifamily: "#8a4fb0", retail: "#d9822b", industrial: "#6b7280", land: "#7a9a3a",
};
const MOVE_ICON: Record<string, string> = { buy: "＋", sell: "−", build: "▲", open: "■", plan: "◆", event: "•", year: "≡" };

/** Every parcel's centroid and the town's bounds, computed once per parcel table. */
const townCache = new WeakMap<object, { pts: [number, number][]; w: number; e: number; s: number; n: number }>();
function townShape(parcels: Record<string, { centroid?: [number, number] }>) {
  const hit = townCache.get(parcels);
  if (hit) return hit;
  const pts: [number, number][] = [];
  let w = Infinity, e = -Infinity, s = Infinity, n = -Infinity, i = 0;
  for (const rec of Object.values(parcels)) {
    const c = rec?.centroid;
    if (!c) continue;
    if (c[0] < w) w = c[0]; if (c[0] > e) e = c[0]; if (c[1] < s) s = c[1]; if (c[1] > n) n = c[1];
    if (i++ % 3 === 0) pts.push(c);   // a third of the town is enough to draw its shape
  }
  const out = { pts, w, e, s, n };
  townCache.set(parcels, out);
  return out;
}

/**
 * WHERE THEY OWN. The whole town in faint grey, the firm's buildings coloured
 * by what they are, its cranes ringed, and your own buildings in gold so you
 * can see where you are up against them. Click to see it on the big map.
 */
export function FirmMiniMap({ r, width = 300, height = 210 }: { r: Rival; width?: number; height?: number }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  const showFirmOnMap = useStore((s) => s.showFirmOnMap);
  if (!parcels) return null;
  const t = townShape(parcels as never);
  const sx = (lng: number) => ((lng - t.w) / Math.max(1e-9, t.e - t.w)) * (width - 12) + 6;
  const sy = (lat: number) => (1 - (lat - t.s) / Math.max(1e-9, t.n - t.s)) * (height - 12) + 6;
  const cranes = (game.cityJobs ?? []).filter((j) => j.firmId === r.id && !j.orphaned);
  const pt = (bbl: string) => (parcels as Record<string, { centroid?: [number, number] }>)[bbl]?.centroid;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img"
      aria-label={`Map of ${r.name}'s buildings`} style={{ background: "rgba(43,37,26,0.04)", borderRadius: 6, cursor: "pointer", display: "block" }}
      onClick={() => showFirmOnMap(r.id)}>
      <title>{`${r.name}: ${r.bbls.length} buildings. Click to see them on the map.`}</title>
      {t.pts.map((c, i) => <circle key={i} cx={sx(c[0])} cy={sy(c[1])} r={0.8} fill="#b9b2a3" opacity={0.45} />)}
      {Object.keys(game.holdings).map((b) => { const c = pt(b); return c ? <circle key={"y" + b} cx={sx(c[0])} cy={sy(c[1])} r={2.6} fill="#c9a227" stroke="#fff" strokeWidth={0.6} /> : null; })}
      {cranes.map((j) => { const c = pt(j.bbl); return c ? <circle key={"c" + j.bbl} cx={sx(c[0])} cy={sy(c[1])} r={5} fill="none" stroke="#c0392b" strokeWidth={1.4} /> : null; })}
      {r.bbls.map((b) => {
        const c = pt(b);
        const rec = (parcels as Record<string, { class?: string; bldgArea?: number }>)[b];
        if (!c) return null;
        const cls = rec && rec.bldgArea ? rec.class ?? "land" : "land";
        return <circle key={b} cx={sx(c[0])} cy={sy(c[1])} r={3.2} fill={CLASS_COLOR[cls] ?? "#555"} stroke="#fff" strokeWidth={0.6} />;
      })}
    </svg>
  );
}

/** What it has done lately, newest first. */
export function FirmMoves({ r, n = 10 }: { r: Rival; n?: number }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  const focus = useStore((s) => s.focus);
  const moves = movesOf(game, r.id, n);
  if (!moves.length) return <div className="dim" style={{ fontSize: 12 }}>Nothing yet.</div>;
  return (
    <div style={{ fontSize: 12, lineHeight: "18px" }}>
      {moves.map((x, i) => (
        <div key={i} style={{ display: "flex", gap: 6, cursor: x.bbl ? "pointer" : undefined }}
          onClick={() => x.bbl && parcels?.[x.bbl] && focus(x.bbl, true)}
          title={x.bbl ? "Show this building" : undefined}>
          <span className="dim mono" style={{ minWidth: 62 }}>{monthLabel(x.m)}</span>
          <span style={{ minWidth: 12, color: x.kind === "buy" ? "#2f9e44" : x.kind === "sell" ? "#c0392b" : x.kind === "build" || x.kind === "open" ? "#3b6fb6" : "#8a6d1f" }}>{MOVE_ICON[x.kind]}</span>
          <span style={{ flex: 1 }}>{said(x.text)}</span>
          {x.px ? <span className="mono dim">{usd(x.px)}</span> : null}
        </div>
      ))}
    </div>
  );
}

/** A firm in one glance: its map, its record, then what it is (its mind) and what it did. */
export function FirmPage({ r }: { r: Rival }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const showFirmOnMap = useStore((s) => s.showFirmOnMap);
  const since = (r.bornM ?? 0) > 0 ? `Since ${START_YEAR + Math.floor(r.bornM / 12)}` : `Since before ${START_YEAR}`;
  const counts: Record<string, number> = {};
  const parcels = useStore((s) => s.parcels);
  for (const b of r.bbls) {
    const rec = parcels?.[b];
    const k = rec && rec.bldgArea ? rec.class : "land";
    counts[k] = (counts[k] ?? 0) + 1;
  }
  const tie = game.street?.[r.id];
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div>
          <FirmMiniMap r={r} />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 11, marginTop: 4 }}>
            {Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
              <span key={k}><span style={{ color: CLASS_COLOR[k] }}>●</span> {v} {k === "land" ? "vacant land" : (SECTOR_LABEL[k as keyof typeof SECTOR_LABEL] ?? k).toLowerCase()}</span>
            ))}
            <span><span style={{ color: "#c9a227" }}>●</span> yours</span>
          </div>
          <button type="button" className="btn" style={{ marginTop: 6 }} onClick={() => showFirmOnMap(r.id)}>Show {r.name} on the map</button>
        </div>
        <div style={{ flex: 1, minWidth: 260 }}>
          <div className="dim" style={{ fontSize: 12, marginBottom: 4 }}>
            {since}{r.home && parcels ? ` · based in ${districtName(parcels, r.home)}` : ""}
            {tie ? ` · with you: ${plural(tie.deals, "deal")}${tie.beats ? `, outbid you ${plural(tie.beats, "time")}` : ""}${tie.insults ? `, insulted by ${plural(tie.insults, "low offer")}` : ""}` : ""}
          </div>
          <FirmMindCard r={r} />
          <div className="dim" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.4, margin: "6px 0 3px" }}>Lately</div>
          <FirmMoves r={r} />
        </div>
      </div>
    </div>
  );
}

function districtName(parcels: Record<string, { district?: string; districtName?: string }>, key: string): string {
  for (const rec of Object.values(parcels)) if (rec?.district === key) return rec.districtName ?? key;
  return key;
}

/** What every firm did lately, newest first. */
export function StreetTicker({ onOpen }: { onOpen: (id: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  // ONE TRADE, ONE LINE. A firm-to-firm sale is logged twice (rivals.ts: the
  // buyer's "Bought X from Y" and the seller's "Sold X to Z", same month, deed
  // and price); the pair prints once, as the purchase.
  const raw = streetMoves(game, game.month - 6, 24);
  const used = new Set<number>();
  const lines: { m: number; kind: string; firmId: string; text: string; title?: string; px?: number }[] = [];
  const nameOf = (id: string) => game.rivals.find((x) => x.id === id)?.name ?? "A firm";
  raw.forEach((x, i) => {
    if (used.has(i)) return;
    if ((x.kind === "buy" || x.kind === "sell") && x.bbl) {
      const j = raw.findIndex((y, k) => k !== i && !used.has(k) && y.bbl === x.bbl && y.m === x.m && y.px === x.px
        && y.kind === (x.kind === "buy" ? "sell" : "buy"));
      if (j >= 0) {
        used.add(j);
        const buy = x.kind === "buy" ? x : raw[j], sell = x.kind === "buy" ? raw[j] : x;
        const addr = (parcels && resolveRec(parcels, game, x.bbl)?.address) ?? x.bbl;
        lines.push({ m: x.m, kind: "buy", firmId: buy.firmId, text: `${nameOf(buy.firmId)} bought ${addr} from ${nameOf(sell.firmId)}`, title: said(buy.text), px: x.px });
        return;
      }
    }
    lines.push({ m: x.m, kind: x.kind, firmId: x.firmId, text: `${nameOf(x.firmId)}: ${said(x.text)}`, px: x.px });
  });
  const moves = lines.slice(0, 8);
  if (!moves.length) return null;
  return (
    <div style={{ margin: "4px 0 12px", padding: "8px 10px", background: "rgba(43,37,26,0.04)", borderRadius: 6 }}>
      <div className="dim" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 4 }}>What firms did lately</div>
      {moves.map((x, i) => (
        <div key={i} style={{ display: "flex", gap: 6, fontSize: 12, lineHeight: "18px", cursor: "pointer" }} title={x.title} onClick={() => onOpen(x.firmId)}>
          <span className="dim mono" style={{ minWidth: 62 }}>{monthLabel(x.m)}</span>
          <span style={{ minWidth: 12, color: x.kind === "buy" ? "#2f9e44" : x.kind === "sell" ? "#c0392b" : x.kind === "build" || x.kind === "open" ? "#3b6fb6" : "#8a6d1f" }}>{MOVE_ICON[x.kind]}</span>
          <span style={{ flex: 1 }}>{x.text}</span>
          {x.px ? <span className="mono dim">{usd(x.px)}</span> : null}
        </div>
      ))}
    </div>
  );
}

const pct1 = (x: number) => `${(x * 100).toFixed(1)}%`;
const pct0 = (x: number) => `${Math.round(x * 100)}%`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** One of the firm's dates in plain words, with the months it has to spare (engine/rivals.ts positionOf). A loan due that a new one would cover is in the debt line, not here. */
function deadlineText(d: Deadline, parcels: Record<string, { address?: string }> | null | undefined): string {
  const when = monthLabel(d.hardM);
  const what = d.kind === "invest_end" ? `Its fund must stop buying in ${when}`
    : d.kind === "fund_end" ? `Its fund must have sold its ${plural(d.n ?? 0, "building")} by ${when}, with every extension`
    : d.kind === "called_home" ? `Its investors want their money back in ${when}, with ${plural(d.n ?? 0, "building")} to sell`
    : d.kind === "heirs" ? `Its heirs want its ${plural(d.n ?? 0, "building")} sold by ${when}`
    : d.kind === "leverage" ? `It owes more than its own rules allow, and is tested in ${when}`
    : `A loan due on ${parcels?.[d.bbl ?? ""]?.address ?? "a building"} in ${when}${d.gap ? `, ${usd(d.gap)} more than a new loan would raise` : ""}`;
  return `${what}: ${d.slack > 0 ? `it can wait ${plural(d.slack, "month")} before it acts` : d.slack === 0 ? "it must act now" : `it is ${plural(-d.slack, "month")} late`}`;
}

/**
 * WHAT THE FIRM IS (COMPETITORS_DATA_MODEL.md; engine/firmCard.ts): its
 * mandate, its box, its money and clocks, how it reads the market, what it
 * means to do with its latest buy, who runs it and its career — in real
 * units, off the same mind that decides what it does. Its walk-away on any
 * deal is never shown.
 */
export function FirmMindCard({ r }: { r: Rival }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  const lines = cardLines(game, r);
  const latest = latestPlan(game, parcels, r);
  const pos = positionOf(game, parcels, r);
  const beliefs = beliefRows(game, r).filter((b) => (pos.book[b.k] ?? 0) > 0 || b.comps > 0);
  const head = { fontSize: 11, textTransform: "uppercase" as const, letterSpacing: 0.4, margin: "6px 0 3px" };
  return (
    <div style={{ fontSize: 12, lineHeight: "18px", marginBottom: 6 }}>
      <div style={{ fontWeight: 600 }}>{said(lines.mandate)}</div>
      {lines.fund && <div className="dim">{said(lines.fund)}</div>}
      <div className="dim">Buys: {said(lines.box)}</div>
      <div className="dim">What it does with a building: {said(lines.plans)}</div>
      <div className="dim">Good at: {said(lines.edge)}</div>
      {r.failedM === undefined && <div className="dim">Outlook: {saidOutlook(lines.outlook)}</div>}
      {latest && <div className="dim">Its plan for its latest purchase, {latest.address}: {said(latest.plan)}</div>}
      {/* a firm that failed or was bought has no money, team or plans of its own any more */}
      {r.failedM === undefined && <>
      <div className="dim" style={head}>Where it stands</div>
      <div>
        Cash {usd(pos.cash)} · line of credit left {usd(pos.line)}
        {pos.uncalled > 0 ? ` · ${usd(pos.uncalled)} its investors have promised and not yet paid in` : ""}
        {pos.committed > 0 ? ` · ${usd(pos.committed)} promised to deals it has signed` : ""}
      </div>
      <div>
        Debt {usd(pos.debt)}
        {pos.maturing.n > 0 ? ` · ${pos.maturing.n} loan${pos.maturing.n === 1 ? "" : "s"} (${usd(pos.maturing.balance)}) due within two years, the first ${monthLabel(pos.maturing.firstM!)}` : " · nothing due within two years"}
        {pos.clock ? ` · ${pos.clock.investLeftM > 0 ? `${plural(pos.clock.investLeftM, "month")} left to buy, ` : "its fund may no longer buy, "}${plural(Math.max(0, pos.clock.lifeLeftM), "month")} until the fund ends` : ""}
        {Number.isFinite(pos.teamRoom) ? ` · its team can take ${pos.teamRoom} more deal${pos.teamRoom === 1 ? "" : "s"} now` : ""}
      </div>
      <div>
        {Number.isFinite(pos.lev) ? `Owes ${pct0(pos.lev)} of what it owns` : "Owns no buildings"} (aims for {pct0(pos.ltvTarget)}, {pct0(pos.ltvMax)} at most) · keeps back {usd(pos.reserve)} for the year's bills ({usd(pos.uses12)} due against {usd(pos.noi12)} of income) · could put {usd(pos.deployable)} into a deal now
      </div>
      {Number.isFinite(pos.teamRoom) && (
        <div>
          Its team: {pos.staff.acq} buying ({+pos.staff.N.toFixed(1)} purchases a year, {plural(pos.staff.slots, "deal")} at once, {plural(pos.staff.L, "building")} looked at a month), hired {monthLabel(pos.staff.sizedM)} · {plural(pos.team.am, "asset manager")}
          {pos.team.acq !== pos.staff.acq && <span className="dim"> · it now wants {pos.team.acq} buying, and hires in January or when it raises a fund</span>}
        </div>
      )}
      {pos.deadlines.filter((d) => d.kind !== "maturity" || (d.gap ?? 0) > 0).slice(0, 3).map((d, i) => <div key={i} className="dim">{deadlineText(d, parcels)}</div>)}
      {beliefs.length > 0 && (
        <>
          <div className="dim" style={head}>What it expects (the published survey in brackets)</div>
          {beliefs.map((b) => (
            <div key={b.k}>
              {SECTOR_LABEL[b.k as keyof typeof SECTOR_LABEL]}: rent growth after inflation {pct1(b.g)} a year ({pct1(b.gStreet)}) · vacancy {pct1(b.vac)} ({pct1(b.vacStreet)}) · cap rate {b.cap.toFixed(2)}% ({b.capStreet.toFixed(2)}%){b.comps ? ` · ${plural(b.comps, "recent lease")} its broker told it of` : ""}
            </div>
          ))}
        </>
      )}
      </>}
      <div className="dim" style={head}>{r.failedM === undefined ? "Who runs it" : "Who ran it"}</div>
      {lines.people.map((p, i) => <div key={i}>{said(p)}</div>)}
      {(r.career?.length ?? 0) > 0 && (
        <>
          <div className="dim" style={head}>Its history</div>
          {[...(r.career ?? [])].reverse().map((c, i) => (
            <div key={i} style={{ display: "flex", gap: 6 }}>
              <span className="dim mono" style={{ minWidth: 62 }}>{monthLabel(c.m)}</span>
              <span style={{ flex: 1 }}>{said(c.text)}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

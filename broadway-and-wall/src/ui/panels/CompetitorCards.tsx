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

// THE CAST — COMPETITORS_PLAN.md §6–§7. Who matters right now, what each is in
// the middle of, and what is about to happen to it. Everything here reads the
// engine's own state through engine/storyline.ts and the firm's mind
// (engine/firmMind.ts, engine/firmCard.ts); none of it can move the economy.

const ARC_TONE: Partial<Record<Arc, string>> = {
  overreaching: "chip-reno", strained: "chip-sweep", crisis: "chip-distress",
  foreclosed: "chip-distress", fireSale: "chip-distress", rescued: "chip-listed",
};

/** A firm's mandate in three numbers, for the strip: its leverage, its hold and what it runs (engine/firmMind.ts). */
function mindGlance(game: GameState, r: Rival): { k: string; v: string }[] {
  const m = mindOf(game, r);
  return [
    { k: "Leverage", v: `${Math.round(m.ltvTarget * 100)}%, ${Math.round(m.ltvMax * 100)}% at most` },
    { k: "Hold", v: m.holdYears === null ? "no planned exit" : `${m.holdYears} years` },
    { k: "Runs", v: m.box.plans.slice(0, 2).map(planWord).join(", ") + (m.box.plans.length > 2 ? ", …" : "") },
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
      <div className="page-section-head">The ones to watch</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 8, marginTop: 6 }}>
        {cast.map((h) => (
          <div key={h.r.id} className="deal" style={{ cursor: "pointer", margin: 0 }} onClick={() => onOpen(h.r.id)}
            title="Open the firm's book">
            <div style={{ display: "flex", justifyContent: "space-between", gap: 6, alignItems: "baseline" }}>
              <strong>{h.r.name}</strong>
              <span className={"chip " + (ARC_TONE[h.arc] ?? "chip-zone")}>{ARC_LABEL[h.arc]}</span>
            </div>
            <div className="dim" style={{ fontSize: 12 }}>
              {h.label}{h.role ? <> · <b>{ROLE_LABEL[h.role]}</b></> : null}
            </div>
            {h.why && <div className="hint" style={{ margin: "4px 0" }}>{h.why}</div>}
            <div className="grid" style={{ margin: "4px 0" }}>
              {mindGlance(game, h.r).map((x) => (
                <div key={x.k} style={{ display: "contents" }}>
                  <div className="k">{x.k}</div><div className="v mono">{x.v}</div>
                </div>
              ))}
            </div>
            {h.coming.length > 0 && (
              <ul style={{ margin: "4px 0 0 16px", padding: 0, fontSize: 12 }}>
                {h.coming.map((c) => <li key={c}>{c}</li>)}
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
      <div className="page-section-head">The race · net equity, year by year</div>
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
  if (!moves.length) return <div className="dim" style={{ fontSize: 12 }} title="Nothing on the record since you arrived">None</div>;
  return (
    <div style={{ fontSize: 12, lineHeight: "18px" }}>
      {moves.map((x, i) => (
        <div key={i} style={{ display: "flex", gap: 6, cursor: x.bbl ? "pointer" : undefined }}
          onClick={() => x.bbl && parcels?.[x.bbl] && focus(x.bbl, true)}
          title={x.bbl ? "Show this building" : undefined}>
          <span className="dim mono" style={{ minWidth: 62 }}>{monthLabel(x.m)}</span>
          <span style={{ minWidth: 12, color: x.kind === "buy" ? "#2f9e44" : x.kind === "sell" ? "#c0392b" : x.kind === "build" || x.kind === "open" ? "#3b6fb6" : "#8a6d1f" }}>{MOVE_ICON[x.kind]}</span>
          <span style={{ flex: 1 }}>{x.text}</span>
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
  const born = START_YEAR + Math.floor(Math.max(0, r.bornM ?? 0) / 12);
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
              <span key={k}><span style={{ color: CLASS_COLOR[k] }}>●</span> {v} {k === "multifamily" ? "apartments" : k}</span>
            ))}
            <span><span style={{ color: "#c9a227" }}>●</span> yours</span>
          </div>
          <button type="button" className="btn" style={{ marginTop: 6 }} onClick={() => showFirmOnMap(r.id)}>Show {r.name} on the map</button>
        </div>
        <div style={{ flex: 1, minWidth: 260 }}>
          <div className="dim" style={{ fontSize: 12, marginBottom: 4 }}>
            Since {born}{r.home && parcels ? ` · home turf ${districtName(parcels, r.home)}` : ""}
            {tie ? ` · with you: ${tie.deals} deal${tie.deals === 1 ? "" : "s"}${tie.beats ? `, beat you ${tie.beats}×` : ""}${tie.insults ? `, insulted ${tie.insults}×` : ""}` : ""}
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

/** What the whole street did lately — a ticker at the top of the page. */
export function StreetTicker({ onOpen }: { onOpen: (id: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  // ONE TRADE, ONE LINE. A firm-to-firm sale is logged twice (rivals.ts: the
  // buyer's "Bought X from Y" and the seller's "Sold X to Z", same month, deed
  // and price); the pair prints once as seller → buyer.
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
        lines.push({ m: x.m, kind: "buy", firmId: buy.firmId, text: `${nameOf(sell.firmId)} → ${nameOf(buy.firmId)} · ${addr}`, title: buy.text, px: x.px });
        return;
      }
    }
    lines.push({ m: x.m, kind: x.kind, firmId: x.firmId, text: `${nameOf(x.firmId)} — ${x.text.charAt(0).toLowerCase() + x.text.slice(1)}`, px: x.px });
  });
  const moves = lines.slice(0, 8);
  if (!moves.length) return null;
  return (
    <div style={{ margin: "4px 0 12px", padding: "8px 10px", background: "rgba(43,37,26,0.04)", borderRadius: 6 }}>
      <div className="dim" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 4 }}>On the street lately</div>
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

const KLABEL: Record<string, string> = { office: "Office", retail: "Retail", multifamily: "Multifamily", industrial: "Industrial", land: "Land" };
const pct1 = (x: number) => `${(x * 100).toFixed(1)}%`;
const pct0 = (x: number) => Number.isFinite(x) ? `${Math.round(x * 100)}%` : "no book under it";
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** One of the firm's dates in plain words, with the months it has to spare (engine/rivals.ts positionOf). A balloon a refinance would cover is in the debt line, not here. */
function deadlineText(d: Deadline, parcels: Record<string, { address?: string }> | null | undefined): string {
  const when = monthLabel(d.hardM);
  const what = d.kind === "invest_end" ? `its investment period ends ${when}`
    : d.kind === "fund_end" ? `its fund must have sold its ${plural(d.n ?? 0, "deed")} by ${when}, extensions and all`
    : d.kind === "called_home" ? `its investors call it home ${when}, with ${plural(d.n ?? 0, "deed")} to sell`
    : d.kind === "heirs" ? `its heirs mean to have sold its ${plural(d.n ?? 0, "deed")} by ${when}`
    : d.kind === "leverage" ? `over its leverage ceiling at the quarter's test, ${when}`
    : `a balloon on ${parcels?.[d.bbl ?? ""]?.address ?? "a deed"} ${when}${d.gap ? `, ${usd(d.gap)} more than a refinance would raise` : ""}`;
  return `${what} — ${d.slack > 0 ? `${plural(d.slack, "month")} to spare` : d.slack === 0 ? "the work is due now" : `${plural(-d.slack, "month")} late to start`}`;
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
      <div style={{ fontWeight: 600 }}>{lines.mandate}</div>
      {lines.fund && <div className="dim">{lines.fund}</div>}
      <div className="dim">Owns: {lines.box}</div>
      <div className="dim">Plans it runs: {lines.plans} · Edge: {lines.edge}</div>
      <div className="dim">Outlook: {lines.outlook}</div>
      {latest && <div className="dim">Its latest buy, {latest.address}: {latest.plan}</div>}
      <div className="dim" style={head}>Where it stands</div>
      <div>
        Cash {usd(pos.cash)} · line room {usd(pos.line)} · uncalled {usd(pos.uncalled)}
        {pos.committed > 0 ? ` · ${usd(pos.committed)} promised to deals under contract` : ""}
      </div>
      <div>
        Debt {usd(pos.debt)}
        {pos.maturing.n > 0 ? ` · ${pos.maturing.n} loan${pos.maturing.n === 1 ? "" : "s"} (${usd(pos.maturing.balance)}) due within two years, the first ${monthLabel(pos.maturing.firstM!)}` : " · nothing due within two years"}
        {pos.clock ? ` · ${pos.clock.investLeftM > 0 ? `${pos.clock.investLeftM} months left to invest, ` : "investment period over, "}${Math.max(0, pos.clock.lifeLeftM)} months to the fund's end` : ""}
        {Number.isFinite(pos.teamRoom) ? ` · its team can take ${pos.teamRoom} more deal${pos.teamRoom === 1 ? "" : "s"} now` : ""}
      </div>
      <div>
        Leverage {pct0(pos.lev)} (targets {pct0(pos.ltvTarget)}, {pct0(pos.ltvMax)} at most) · keeps back {usd(pos.reserve)} for the year's bills ({usd(pos.uses12)} due against {usd(pos.noi12)} of income) · could put {usd(pos.deployable)} into a deal now
      </div>
      {Number.isFinite(pos.teamRoom) && (
        <div>
          Its team: {pos.staff.acq} in acquisitions ({+pos.staff.N.toFixed(1)} closings a year, {pos.staff.slots} deals at once, {pos.staff.L} opportunities looked at a month), staffed {monthLabel(pos.staff.sizedM)} · {plural(pos.team.am, "asset manager")}
          {pos.team.acq !== pos.staff.acq && <span className="dim"> · its plan now calls for {pos.team.acq} in acquisitions; it staffs in January or at a fund close</span>}
        </div>
      )}
      {pos.deadlines.filter((d) => d.kind !== "maturity" || (d.gap ?? 0) > 0).slice(0, 3).map((d, i) => <div key={i} className="dim">{deadlineText(d, parcels)}</div>)}
      {beliefs.length > 0 && (
        <>
          <div className="dim" style={head}>What it believes (the published survey in brackets)</div>
          {beliefs.map((b) => (
            <div key={b.k}>
              {KLABEL[b.k]}: real rent growth {pct1(b.g)} ({pct1(b.gStreet)}) · vacancy {pct1(b.vac)} ({pct1(b.vacStreet)}) · cap {b.cap.toFixed(2)}% ({b.capStreet.toFixed(2)}%){b.comps ? ` · ${b.comps} lease comps from its broker this quarter` : ""}
            </div>
          ))}
        </>
      )}
      <div className="dim" style={head}>Who runs it</div>
      {lines.people.map((p, i) => <div key={i}>{p}</div>)}
      {(r.career?.length ?? 0) > 0 && (
        <>
          <div className="dim" style={head}>Career</div>
          {[...(r.career ?? [])].reverse().map((c, i) => (
            <div key={i} style={{ display: "flex", gap: 6 }}>
              <span className="dim mono" style={{ minWidth: 62 }}>{monthLabel(c.m)}</span>
              <span style={{ flex: 1 }}>{c.text}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

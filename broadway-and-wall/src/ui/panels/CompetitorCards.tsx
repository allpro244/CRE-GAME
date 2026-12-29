import { useState, type ReactNode } from "react";
import { derive } from "@/ui/derive";
import { useNativeReads } from "@/state/nativeReads";
import { useStore } from "@/state/store";
import type { GameState, Rival } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { headliners, labelOf } from "@/iface/gen/storyline";
import { resolveRec } from "@/iface/gen/value";
import { dealsOnRecord, mostly, rankAt, withYou, type StoryRow } from "@/shared/firmStory";
import { rankNow } from "@/ui/panels/streetRank";
import { placeName } from "@/ui/placeName";
import Fold from "@/ui/Fold";
import type { Arc } from "@/shared/types/engine/storyline";
import { ARC_LABEL } from "@/shared/storyline";
import { LineChart } from "@/ui/Chart";
import { mindOf, planWord } from "@/iface/gen/firmMind";
import { movesOf, streetMoves } from "@/iface/gen/firmLog";
import { sf, usd } from "@/ui/format";
import { positionOf } from "@/iface/gen/rivals";
import { beliefRows, cardLines, latestPlan } from "@/iface/gen/firmCard";
import type { Deadline } from "@/shared/types/engine/firmCard";
import { standsAs } from "@/ui/panels/shared";
import { SECTOR_LABEL } from "@/shared/market";
import { Gloss } from "@/ui/Glossary";
import { plain } from "@/ui/panels/markets/Today";

// THE CAST — COMPETITORS_PLAN.md §6–§7. Who matters right now, what each is in
// the middle of, and what is about to happen to it. Everything here reads the
// engine's own state through engine/storyline.ts and the firm's mind
// (engine/firmMind.ts, engine/firmCard.ts); none of it can move the economy.

const ARC_TONE: Partial<Record<Arc, string>> = {
  overreaching: "warn", strained: "warn", crisis: "neg", foreclosed: "neg", fireSale: "neg",
};
const cap1 = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** The firms that matter now: what each may do and what is about to happen to it. */
export function HeadlinerStrip({ onOpen }: { onOpen: (id: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const cast = derive(game, "street.headliners", () => headliners(game, parcels), [parcels], true);
  if (!cast.length) return null;
  return (
    <div className="tb-scroll">
      <table className="tb">
        <thead>
          <tr><th>Firm</th><th>Status</th><th>Type</th><th className="n"><Gloss term="LTV">LTV</Gloss> target</th><th className="n">Max</th><th className="n">Hold</th><th>Strategy</th><th>Notes</th></tr>
        </thead>
        <tbody>
          {cast.map((h) => {
            // the state's own firm: the headliners' `r` is a copy, and the engine answers only for a firm of this state
            const own = game.rivals.find((x) => x.id === h.r.id);
            const m = own ? mindOf(game, own) : null;
            return (
              <tr key={h.r.id}>
                <td><button type="button" className="tb-link" onClick={() => onOpen(h.r.id)}>{h.r.name}</button></td>
                <td className={ARC_TONE[h.arc]}>{ARC_LABEL[h.arc]}</td>
                <td>{h.label}</td>
                <td className="n">{m ? pct0(m.ltvTarget) : ""}</td>
                <td className="n">{m ? pct0(m.ltvMax) : ""}</td>
                <td className="n">{!m ? "" : m.holdYears === null ? "Open" : `${m.holdYears} yr`}</td>
                <td>{m ? cap1(m.box.plans.map((p) => plain(planWord(p))).join(", ")) : ""}</td>
                <td>{[h.why, ...h.coming].filter(Boolean).map((c) => <div key={c}>{plain(c!)}</div>)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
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
  const cast = derive(game, "street.headliners5", () => headliners(game, parcels, 5, false), [parcels], true);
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
      <div className="page-section-head">Net worth</div>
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

/** By the name the tables print (shared.tsx standsAs). */
const CLASS_COLOR: Record<string, string> = {
  Office: "#3b6fb6", Apartments: "#8a4fb0", Retail: "#d9822b", Industrial: "#6b7280", Land: "#7a9a3a", "Mixed-Use": "#2f8f8a",
};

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
      aria-label={`Map of ${r.name}'s buildings`} style={{ background: "rgba(43,37,26,0.04)", borderRadius: "var(--radius)", cursor: "pointer", display: "block" }}
      onClick={() => showFirmOnMap(r.id)}>
      {t.pts.map((c, i) => <circle key={i} cx={sx(c[0])} cy={sy(c[1])} r={0.8} fill="#b9b2a3" opacity={0.45} />)}
      {Object.keys(game.holdings).map((b) => { const c = pt(b); return c ? <circle key={"y" + b} cx={sx(c[0])} cy={sy(c[1])} r={2.6} fill="#c9a227" stroke="#fff" strokeWidth={0.6} /> : null; })}
      {cranes.map((j) => { const c = pt(j.bbl); return c ? <circle key={"c" + j.bbl} cx={sx(c[0])} cy={sy(c[1])} r={5} fill="none" stroke="#c0392b" strokeWidth={1.4} /> : null; })}
      {r.bbls.map((b) => {
        const c = pt(b);
        if (!c) return null;
        return <circle key={b} cx={sx(c[0])} cy={sy(c[1])} r={3.2} fill={CLASS_COLOR[standsAs(game, parcels, b)] ?? "#555"} stroke="#fff" strokeWidth={0.6} />;
      })}
    </svg>
  );
}

/** Renovation work and loan paydowns: most of what a firm logs, and none of it news to you. */
const ROUTINE = /^(Repositioning|Finished repositioning|Paid |Did not start)/;
/**
 * A line of the firms' log, its building named as every table names it (shared.tsx standsAs): the engine wrote the lot's class on file,
 * so a block of apartments over a shop was "(retail)" here alone. A building replaced since is left without.
 */
function moveText(game: GameState, parcels: ParcelTable | null, x: { m: number; text: string; bbl?: string }): string {
  return plain(x.text).replace(/ \((office|apartments|retail|industrial|mixed)\)/, () => {
    if (!x.bbl || !parcels || (game.propertyLog?.[x.bbl] ?? []).some((e) => e.m > x.m && /^(delivered|build-start|demolished|converted)$/.test(e.kind))) return "";
    const now = standsAs(game, parcels, x.bbl);
    return now === "Land" ? "" : ` (${now.toLowerCase()})`;
  });
}
/** What it has done lately, newest first. */
export function FirmMoves({ r, n = 10 }: { r: Rival; n?: number }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  const rows: StoryRow[] = [], logged = new Set<string>();
  const tests = new Map<number, { row: StoryRow; n: number }>();
  for (const x of movesOf(game, r.id, 200)) {
    if (x.kind === "year" || ROUTINE.test(x.text)) continue;
    const row: StoryRow = { m: x.m, text: moveText(game, parcels, x), bbl: x.bbl, px: x.px };
    // ONE MONTH'S LOAN TESTS, ONE LINE: a big firm fails one for every loan, and they pushed its deals off the list
    if (x.text.startsWith("Failed a loan test")) {
      const had = tests.get(x.m);
      if (had) { had.n++; had.row.text = `Failed ${had.n} loan tests. Spare rent now pays down the loans`; had.row.bbl = undefined; continue; }
      tests.set(x.m, { row, n: 1 });
    }
    if (x.kind === "buy" || x.kind === "sell" || x.kind === "open") logged.add(`${x.m}:${x.bbl}`);
    rows.push(row);
  }
  // a firm that is gone has often dropped out of the log: its last deals are still on the deeds
  if (r.failedM !== undefined && parcels && rows.length < n) {
    rows.push(...dealsOnRecord(game, r.name, (b) => placeName(resolveRec(parcels, game, b)?.address, b)).filter((x) => !logged.has(`${x.m}:${x.bbl}`)));
    rows.sort((a, b) => b.m - a.m);
  }
  return <StoryTable title="Recent activity" rows={rows.slice(0, n)} />;
}
function StoryTable({ title, rows }: { title: string; rows: StoryRow[] }) {
  const parcels = useStore((s) => s.parcels);
  const focus = useStore((s) => s.focus);
  return (
    <table className="tb tb-text">
      <thead><tr><th>{title}</th><th /><th className="n">Price</th></tr></thead>
      <tbody>
        {!rows.length && <tr><td colSpan={3}>None</td></tr>}
        {rows.map((x, i) => (
          <tr key={i}>
            <td style={{ whiteSpace: "nowrap" }}>{monthLabel(x.m)}</td>
            <td>{x.bbl && parcels?.[x.bbl] ? <button type="button" className="tb-link" onClick={() => focus(x.bbl!, true)}>{x.text}</button> : x.text}</td>
            <td className="n">{x.px ? usd(x.px) : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Who the firm is and what it is after now, off its deeds, its money and its jobs. */
function FirmNow({ r }: { r: Rival }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  if (!parcels) return null;
  const live = r.failedM === undefined;
  const built = r.bbls.filter((b) => standsAs(game, parcels, b) !== "Land"), use = mostly(built.map((b) => standsAs(game, parcels, b)));
  const at = mostly(r.bbls.map((b) => parcels[b]?.district).filter(Boolean) as string[]);
  const y = Math.floor(game.month / 12), now = live ? rankNow(game, parcels, r.id) : null, was = rankAt(game, r.id, y - 5);
  const lots = r.bbls.length - built.length;
  const owns = [built.length ? `${plural(built.length, "building")}${use && use.share >= 0.5 ? `, ${use.share === 1 ? "all" : pct0(use.share)} ${use.it.toLowerCase()}` : ""}` : "", lots ? plural(lots, "lot") : "",
    at && r.bbls.length > 1 ? `${at.share === 1 ? "all" : pct0(at.share)} in ${districtName(parcels, at.it)}` : ""].filter(Boolean).join(", ");
  const lead = mindOf(game, r).people[0];
  // WHO FOUNDED IT is on record for a builder. For any other firm it is the lead of its first team, known only while nobody in it
  // has been replaced (somebody hired later carries the month they joined) and the firm was not sold whole: a founding partner
  // who moved up looks just like a founder who never left, so then the page says who runs it and names no founder.
  const team = mindOf(game, r).people, came = lead?.joinedM ?? r.soldToM;
  const founder = r.founder || (r.soldToM === undefined && team.every((p) => p.joinedM === undefined) ? lead?.name ?? "" : "");
  // the month they took over is on record only where the whole team changed (genM): a partner who moved up joined long before
  const since = came !== undefined && came === r.genM ? `, since ${monthLabel(came)}` : "";
  const from = [(r.bornM ?? 0) > 0 ? monthLabel(r.bornM) : `Before ${START_YEAR}`, founder, r.spawnedFrom ? `team from ${r.spawnedFrom.firmName}` : ""].filter(Boolean).join(", ");
  const after: string[] = [];
  if (live) {
    const jobs = (game.cityJobs ?? []).filter((j) => j.firmId === r.id && !j.orphaned).length, sites = (game.cityPlans ?? []).filter((p) => p.firmId === r.id).length;
    const sale = game.listings.filter((l) => l.sellerId === r.id), pos = positionOf(game, parcels, r);
    const buys = movesOf(game, r.id, 200).filter((x) => x.kind === "buy" && x.m > game.month - 12 && x.bbl && parcels[x.bbl]);
    const what = mostly(buys.map((x) => standsAs(game, parcels, x.bbl!)));
    if ((r.stressMs ?? 0) > 0) after.push(`In default, ${r.stressMs} mo`);
    if (r.runOffM !== undefined || (r.homeBy !== undefined && r.homeBy <= game.month)) after.push("Selling everything");
    if (r.fundRaise) after.push(`Raising ${usd(r.fundRaise.target)}, since ${monthLabel(r.fundRaise.m)}${(r.stressMs ?? 0) > 0 ? ". Investors will not commit while it is in default" : ""}`);
    if (jobs || sites) after.push([jobs ? `${plural(jobs, "building")} under construction` : "", sites ? `${plural(sites, "site")} planned` : ""].filter(Boolean).join(", "));
    if (sale.length) after.push(`${sale.length} for sale, ${usd(sale.reduce((a, l) => a + l.ask, 0))} asking`);
    if (buys.length) after.push(`Bought ${buys.length} in 12 mo${what && what.share > 0.5 && buys.length > 1 ? `, mostly ${what.it.toLowerCase()}` : ""}`);
    // (room.rs buys_no_more: a fund past its buying years has money, and buys nothing with it)
    if (overToBuy(r, pos)) after.push("Buying period over");
    else if (pos.deployable > 0) after.push(`${usd(pos.deployable)} to invest`);
  }
  return (
    <table className="tb tb-text">
      <tbody>
        <tr><td>Type</td><td>{labelOf(game, r)}</td></tr>
        {live && now && <tr><td>Rank by net worth</td><td>{now.rank} of {now.of}{was && was.rank !== now.rank ? `, was ${was.rank} of ${was.of} in ${monthLabel((y - 5) * 12)}` : ""}</td></tr>}
        {live && owns && <tr><td>Owns</td><td>{owns}</td></tr>}
        <tr><td>Founded</td><td>{from}</td></tr>
        {lead && lead.name !== founder && <tr><td>{live ? "Run by" : "Last run by"}</td><td>{lead.name}{since}</td></tr>}
        {live && <tr><td>Now</td><td>{after.length ? after.map((x) => <div key={x}>{x}</div>) : "None"}</td></tr>}
      </tbody>
    </table>
  );
}

const swatch = (c: string) => <span style={{ display: "inline-block", width: 8, height: 8, marginRight: 4, background: c }} />;

/** A firm in one glance: who it is, what it is after, what has passed between you, and what it did; its accounts are folded under. */
export function FirmPage({ r }: { r: Rival }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const showFirmOnMap = useStore((s) => s.showFirmOnMap);
  const counts: Record<string, number> = {};
  const parcels = useStore((s) => s.parcels);
  for (const b of r.bbls) {
    const k = parcels ? standsAs(game, parcels, b) : "Land";
    counts[k] = (counts[k] ?? 0) + 1;
  }
  const [all, setAll] = useState(false);
  const past = parcels ? withYou(game, r, (b) => placeName(resolveRec(parcels, game, b)?.address, b)) : [];
  return (
    <>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start", marginBottom: 12 }}>
        <div style={{ width: 300 }}>
          <FirmMiniMap r={r} />
          <table className="tb">
            <tbody>
              {Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                <tr key={k}><td>{swatch(CLASS_COLOR[k] ?? "#555")}{k}</td><td className="n">{v}</td></tr>
              ))}
              <tr><td>{swatch("#c9a227")}Yours</td><td className="n">{Object.keys(game.holdings).length}</td></tr>
            </tbody>
          </table>
          <button type="button" className="btn" style={{ marginTop: 8 }} onClick={() => showFirmOnMap(r.id)}>Show on map</button>
        </div>
        <div className="tb-group" style={{ flex: 1, minWidth: 260 }}>
          <FirmNow r={r} />
          <StoryTable title="With you" rows={all ? past : past.slice(0, 6)} />
          {past.length > 6 && <button type="button" className="btn btn-sm" style={{ alignSelf: "flex-start", justifySelf: "start" }} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${past.length}`}</button>}
          <FirmMoves r={r} n={8} />
        </div>
      </div>
      <Fold id="firm:mandate" title="Mandate and finances">
        <div className="tb-group"><FirmMindCard r={r} /></div>
      </Fold>
    </>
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
  const lines: { m: number; firmId: string; text: string; px?: number }[] = [];
  const nameOf = (id: string) => game.rivals.find((x) => x.id === id)?.name ?? "A firm";
  raw.forEach((x, i) => {
    if (used.has(i)) return;
    if ((x.kind === "buy" || x.kind === "sell") && x.bbl) {
      const j = raw.findIndex((y, k) => k !== i && !used.has(k) && y.bbl === x.bbl && y.m === x.m && y.px === x.px
        && y.kind === (x.kind === "buy" ? "sell" : "buy"));
      if (j >= 0) {
        used.add(j);
        const buy = x.kind === "buy" ? x : raw[j];
        lines.push({ m: x.m, firmId: buy.firmId, text: moveText(game, parcels, buy), px: x.px });
        return;
      }
    }
    lines.push({ m: x.m, firmId: x.firmId, text: moveText(game, parcels, x), px: x.px });
  });
  const moves = lines.slice(0, 8);
  if (!moves.length) return null;
  return (
    <table className="tb" style={{ margin: "12px 0" }}>
      <thead><tr><th>Recent activity</th><th>Firm</th><th /><th className="n">Price</th></tr></thead>
      <tbody>
        {moves.map((x, i) => (
          <tr key={i}>
            <td style={{ whiteSpace: "nowrap" }}>{monthLabel(x.m)}</td>
            <td><button type="button" className="tb-link" onClick={() => onOpen(x.firmId)}>{nameOf(x.firmId)}</button></td>
            <td>{x.text}</td>
            <td className="n">{x.px ? usd(x.px) : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const pct1 = (x: number) => `${x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(1)}%`;
const pct0 = (x: number) => `${Math.round(x * 100)}%`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** A fund past its buying years: it has money, and buys nothing with it (room.rs buys_no_more). */
const overToBuy = (r: Rival, pos: ReturnType<typeof positionOf>): boolean => !!pos.clock && (r.fundEndM !== undefined || pos.clock.investLeftM <= 0);

/** Which fund a date is of: a firm can run two at once. */
const fundName = (m: number | undefined): string => (m === undefined ? "Fund" : m > 0 ? `Fund of ${START_YEAR + Math.floor(m / 12)}` : `Fund from before ${START_YEAR}`);

/** One of the firm's dates (engine/rivals.ts positionOf). A loan due that a new one would cover is in the debt lines, not here. */
export function deadlineText(d: Deadline, parcels: Record<string, { address?: string }> | null | undefined): string {
  const toSell = `${plural(d.n ?? 0, "building")} to sell`;
  return d.kind === "invest_end" ? "Investment period ends"
    : d.kind === "fund_end" ? `${fundName(d.fundM)} ends, all extensions used, ${toSell}`
    : d.kind === "called_home" ? `Investors redeem, ${toSell}`
    : d.kind === "heirs" ? `Heirs' sale, ${toSell}`
    : d.kind === "leverage" ? "Over its max LTV, tested"
    : `Loan due, ${parcels?.[d.bbl ?? ""]?.address ?? "one building"}${d.gap ? `, ${usd(d.gap)} short of a refinance` : ""}`;
}
const slackText = (n: number) => (n > 0 ? `${n} mo` : n === 0 ? "Now" : `${-n} mo late`);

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
  const people = mindOf(game, r).people;
  const latest = latestPlan(game, parcels, r);
  const pos = positionOf(game, parcels, r);
  const beliefs = beliefRows(game, r).filter((b) => (pos.book[b.k] ?? 0) > 0 || b.comps > 0);
  const live = r.failedM === undefined;
  const most = live ? Object.entries(r.run ?? {}).sort((a, b) => b[1][0] - a[1][0])[0] : undefined;
  const dates = live ? pos.deadlines.filter((d) => d.kind !== "maturity" || (d.gap ?? 0) > 0).slice(0, 3) : [];
  const row = (k: ReactNode, v: ReactNode, tone?: string) => <tr><td>{k}</td><td className={"n" + (tone ? ` ${tone}` : "")}>{v}</td></tr>;
  const say = (k: string, v: string | null | undefined) => v ? <tr><td>{k}</td><td>{cap1(plain(v).replace(/ · /g, ", "))}</td></tr> : null;
  return (
    <>
      <table className="tb tb-text">
        <thead><tr><th colSpan={2}>Mandate</th></tr></thead>
        <tbody>
          {say("Strategy", lines.mandate)}
          {say("Fund", lines.fund?.replace(/(\d+)% invested/, (was, n) => (Number(n) > 100 ? "fully invested" : was)))}
          {say("Buys", lines.box)}
          {say("Business plans", lines.plans)}
          {say("Advantage", lines.edge)}
          {live && say("Outlook", lines.outlook)}
          {latest && say("Latest purchase", `${latest.address}: ${latest.plan}`)}
          {r.home && parcels && say("Home district", districtName(parcels, r.home))}
          {most && parcels && say("Largest district", `${districtName(parcels, most[0])}, ${sf(Math.round(most[1][0]))}`)}
        </tbody>
      </table>
      {/* a firm that failed or was bought has no money, team or plans of its own any more */}
      {live && (
        <table className="tb">
          <thead><tr><th colSpan={2}>Financial position</th></tr></thead>
          <tbody>
            {row("Can invest now", <b>{overToBuy(r, pos) ? "None, buying period over" : usd(pos.deployable)}</b>)}
            {row("Cash", usd(pos.cash), pos.cash < 0 ? "neg" : undefined)}
            {row("Available credit", usd(pos.line))}
            {pos.uncalled > 0 && row("Uncalled capital", usd(pos.uncalled))}
            {pos.committed > 0 && row("Committed to signed deals", usd(pos.committed))}
            {row("Reserve", usd(pos.reserve))}
            {row("Bills due, 12 mo", usd(pos.uses12))}
            {row(<><Gloss term="NOI">NOI</Gloss>, 12 mo</>, usd(pos.noi12))}
            {row("Debt", usd(pos.debt))}
            {pos.maturing.n > 0 && row(`Matures within 24 mo, first ${monthLabel(pos.maturing.firstM!)}`, `${usd(pos.maturing.balance)}, ${plural(pos.maturing.n, "loan")}`)}
            {row(<Gloss term="LTV">LTV</Gloss>, `${Number.isFinite(pos.lev) ? `${pct0(pos.lev)}, ` : ""}target ${pct0(pos.ltvTarget)}, max ${pct0(pos.ltvMax)}`, pos.lev > pos.ltvMax ? "neg" : undefined)}
            {pos.clock && row("Investment period left", pos.clock.investLeftM > 0 ? `${pos.clock.investLeftM} mo` : "Ended")}
            {pos.clock && row("Fund term left", `${Math.max(0, pos.clock.lifeLeftM)} mo`)}
          </tbody>
        </table>
      )}
      {/* a builder has no acquisitions desk: its room is its development team's, and the engine keeps no staff for it (month/team.rs) */}
      {live && !r.builderProf && Number.isFinite(pos.teamRoom) && (
        <table className="tb">
          <thead><tr><th colSpan={2}>Team</th></tr></thead>
          <tbody>
            {row("New deals it can take now", pos.teamRoom)}
            {row("Acquisitions staff", `${pos.staff.acq}, since ${monthLabel(pos.staff.sizedM)}`)}
            {pos.team.acq !== pos.staff.acq && row("Acquisitions staff wanted", `${pos.team.acq}, from January or its next fund`)}
            {row("Purchases a year", +pos.staff.N.toFixed(1))}
            {row("Deals at once", pos.staff.slots)}
            {row("Buildings reviewed a month", pos.staff.L)}
            {row("Asset managers", pos.team.am)}
          </tbody>
        </table>
      )}
      {dates.length > 0 && (
        <table className="tb">
          <thead><tr><th>Deadline</th><th className="n">Date</th><th className="n">Time to act</th></tr></thead>
          <tbody>
            {dates.map((d, i) => <tr key={i}><td>{deadlineText(d, parcels)}</td><td className="n">{monthLabel(d.hardM)}</td><td className={"n" + (d.slack <= 0 ? " neg" : "")}>{slackText(d.slack)}</td></tr>)}
          </tbody>
        </table>
      )}
      {live && beliefs.length > 0 && (
        <div className="tb-scroll"><table className="tb">
          <thead>
            <tr><th>Its forecast vs survey</th><th className="n">Real rent growth, a year</th><th className="n">Survey</th><th className="n">Vacancy</th><th className="n">Survey</th><th className="n"><Gloss term="cap rate">Cap rate</Gloss></th><th className="n">Survey</th><th className="n">Lease comps</th></tr>
          </thead>
          <tbody>
            {beliefs.map((b) => (
              <tr key={b.k}>
                <td>{SECTOR_LABEL[b.k as keyof typeof SECTOR_LABEL]}</td>
                <td className="n">{pct1(b.g)}</td><td className="n">{pct1(b.gStreet)}</td>
                <td className="n">{pct1(b.vac)}</td><td className="n">{pct1(b.vacStreet)}</td>
                <td className="n">{b.cap.toFixed(2)}%</td><td className="n">{b.capStreet.toFixed(2)}%</td>
                <td className="n">{b.comps || ""}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {people.length > 0 && (
        <table className="tb">
          <thead><tr><th>{live ? "Management" : "Former management"}</th></tr></thead>
          <tbody>{people.map((p, i) => <tr key={i}><td>{p.name}, {p.joinedM !== undefined && p.role === "Founder" ? "managing partner" : p.role.toLowerCase()}: {plain(p.from)}</td></tr>)}</tbody>
        </table>
      )}
      {(r.career?.length ?? 0) > 0 && (
        <table className="tb">
          <thead><tr><th colSpan={2}>History</th></tr></thead>
          <tbody>
            {[...(r.career ?? [])].reverse().map((c, i) => (
              <tr key={i}><td style={{ whiteSpace: "nowrap" }}>{monthLabel(c.m)}</td><td>{plain(c.text)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

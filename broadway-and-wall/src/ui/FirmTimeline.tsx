// THE RECORD — the firm's whole campaign on one strip: every deed on and off
// the book, every delivery, every mark the lending desks hold against the
// name, with the city's own weather — swans and bank seizures — dimmed in
// the margins. The year in review sits on top; under it, the net-worth curve
// with the near-deaths readable on it.
//
// Everything here is read off state the engine already keeps. No quantity is
// re-derived: exits carry their own gain and basis, the ledger's monthly
// buckets carry the cash, nwHistory carries the curve. The one thing the
// record cannot show is what the engine never wrote down — refinancings have
// no permanent event, and the per-deed log keeps only its last two dozen
// entries — and where that truncation can bite, the page says so instead of
// papering over it.
import { useId, useMemo, useState } from "react";
import { nativeReadsVersion } from "@/iface/runtime";
import { useStore } from "@/state/store";
import type { GameState } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { MILESTONES } from "@/shared/sim";
import { firmName, firmShort } from "@/iface/gen/firm";
import { resolveRec } from "@/iface/gen/value";
import { PROPERTY_HISTORY_CAP } from "@/shared/history";
import { usd, sf as fmtSf, pctSigned } from "@/ui/format";
import DeltaChip from "@/ui/vitals/DeltaChip";
import Spark from "@/ui/vitals/Spark";
import { BuilderRecordSection } from "@/ui/panels/file/SaidDid";
import "./timeline.css";
import { useNativeReads } from "@/state/nativeReads";

// The engine trims the exit record to its last two hundred entries at every
// push site; the strip needs the same number to say when the early years
// have scrolled off.
const EXITS_CAP = 200;

const MILESTONE_LABEL: Record<string, string> = Object.fromEntries(
  MILESTONES.map((m) => [m.id, m.label]),
);
// Stamped outside the MILESTONES table (sim.ts marks the hundredth year on
// its own), so it needs its own words here.
MILESTONE_LABEL.century = "A century in town";

/** What a building is used for, as the event log names it. */
const useWord = (use?: string) => (use === "multifamily" ? "apartments" : use ?? "mixed use");
/** The street's nickname after "knows you as": the engine writes "who has…" and "whose…" with no noun in front. */
const asFirm = (t: string) => t.replace(/^who /, "a firm that ").replace(/^whose /, "a firm whose ");
/** A signed area with a true minus sign. */
const signedSf = (v: number) => `${v < 0 ? "−" : ""}${fmtSf(Math.abs(v))}`;

type Tone = "plain" | "gold" | "danger" | "dim";
type Cat =
  | "founding" | "bought" | "sold" | "build" | "delivered" | "planning"
  | "sponsor" | "milestone" | "epithet" | "swan" | "seizure" | "over";

interface Row {
  key: string;
  m: number;
  glyph: string;
  text: string;
  amount?: string;
  amountNeg?: boolean;
  bbl?: string;
  tone: Tone;
  /** City weather rather than firm history — collapsible in old years. */
  context?: boolean;
  title?: string;
  /** Square feet delivered, so the year in review can sum without re-walking. */
  sf?: number;
  cat: Cat;
}

/**
 * Every month-stamped fact in the save that carries the firm's name, merged
 * into one list. Pure read — resolveRec and the formatters are the only
 * helpers touched, and none of them steps a stream or writes state.
 */
function buildRows(game: GameState, parcels: ParcelTable): Row[] {
  const short = firmShort(game);
  const rows: Row[] = [];
  const seen = new Set<string>();
  const push = (r: Row) => {
    if (!seen.has(r.key)) { seen.add(r.key); rows.push(r); }
  };
  const addr = (bbl: string) => resolveRec(parcels, game, bbl)?.address ?? bbl;

  push({
    key: "founded", m: game.firm?.foundedM ?? 0, glyph: "❦",
    text: `${firmName(game)} opens its doors.`,
    tone: "gold", cat: "founding",
  });

  // Exits are the canonical record of deeds leaving the book — forced ones
  // included, which is why the sponsor's "forced" marks dedupe against them.
  const exits = game.exits ?? [];
  const forcedExitAt = new Set<string>();
  exits.forEach((e, i) => {
    if (e.forced) forcedExitAt.add(`${e.soldM}:${e.address}`);
    const mult = e.basis > 0 ? ` · ${(e.price / e.basis).toFixed(2)}× its cost` : "";
    const made = e.price - e.basis; // e.gain is the taxable gain, after depreciation
    push({
      key: `exit:${e.bbl}:${e.soldM}:${i}`,
      m: e.soldM,
      glyph: e.forced ? "✕" : "○",
      text: e.forced ? `Lost to a lender: ${e.address}` : `Sold ${e.address}`,
      amount: `${made >= 0 ? "+" : ""}${usd(made)}${mult}`,
      amountNeg: made < 0,
      bbl: e.bbl,
      tone: e.forced ? "danger" : "plain",
      title: (e.forced
        ? "You did not choose to sell it: a lender took it, a receiver sold it, or you handed it back."
        : `Bought ${monthLabel(e.boughtM)} · cost ${usd(e.basis)}, sold for ${usd(e.price)}`)
        // The equity story, when the deed carried a complete cash ledger.
        + (e.equityIn
          ? ` · you put in ${usd(e.equityIn)} of your own and got ${usd(e.equityOut ?? 0)} back, `
            + `${((e.equityOut ?? 0) / e.equityIn).toFixed(2)}×`
            + (e.irr != null ? `, or ${pctSigned(e.irr)} a year after loan payments and before tax (IRR)` : "")
          : ""),
      cat: "sold",
    });
  });

  // The permanent per-deed log, filtered to entries where the firm was a
  // party. Purchases come from here first because the log holds the price
  // paid; the live-holdings pass below is the fallback for deeds whose log
  // has rolled past the purchase.
  const exitSpans = new Map<string, { a: number; b: number }[]>();
  for (const e of exits) {
    const l = exitSpans.get(e.bbl) ?? [];
    l.push({ a: e.boughtM, b: e.soldM });
    exitSpans.set(e.bbl, l);
  }
  // Planning events carry no party — a variance ruling is a fact about the
  // site — so ownership at the time is the test for whose record it is.
  const ownedThen = (bbl: string, m: number) => {
    const h = game.holdings[bbl];
    if (h && m >= h.boughtM) return true;
    return (exitSpans.get(bbl) ?? []).some((x) => m >= x.a && m <= x.b);
  };
  for (const [bbl, log] of Object.entries(game.propertyLog ?? {})) {
    for (const e of log) {
      if (e.kind === "trade" && e.party === short) {
        push({
          key: `bought:${bbl}:${e.m}`, m: e.m, glyph: "●",
          text: `Bought ${addr(bbl)}`,
          amount: e.amount ? usd(e.amount) : undefined,
          title: e.outcome ? `Closed ${e.outcome}` : undefined,
          bbl, tone: "plain", cat: "bought",
        });
      } else if (e.kind === "build-start" && e.party === short) {
        push({
          key: `build:${bbl}:${e.m}`, m: e.m, glyph: "△",
          text: `Started building at ${addr(bbl)}: ${e.floors ? `${e.floors} floor${e.floors === 1 ? "" : "s"}, ` : ""}${e.sf ? `${fmtSf(e.sf)} of ` : ""}${useWord(e.use)}`,
          bbl, tone: "plain", cat: "build",
        });
      } else if (e.kind === "delivered" && e.party === short) {
        push({
          key: `delivered:${bbl}:${e.m}`, m: e.m, glyph: "▲",
          text: `Finished ${addr(bbl)}: ${e.sf ? `${fmtSf(e.sf)} of ` : ""}${useWord(e.use)}`,
          bbl, tone: "plain", cat: "delivered", sf: e.sf,
        });
      } else if (e.kind === "planning" && ownedThen(bbl, e.m)) {
        push({
          key: `planning:${bbl}:${e.m}:${e.outcome ?? ""}`, m: e.m, glyph: "§",
          text: `${addr(bbl)}: ${(e.outcome ?? "the city changed how much may be built").replace(/\s+—\s+/g, ": ")}`,
          bbl, tone: "plain", cat: "planning",
        });
      }
    }
  }

  // Live holdings: the fallback spine. costBasis is price plus closing costs
  // net of any 1031 rolled in, and the hover says so, so it is not read as
  // the price. Deduped by the same key the log rows claim first.
  for (const h of Object.values(game.holdings)) {
    push({
      key: `bought:${h.bbl}:${h.boughtM}`, m: h.boughtM, glyph: "●",
      text: `Bought ${addr(h.bbl)}`,
      amount: usd(h.costBasis),
      title: "Your cost: the price plus closing costs, less any gain you rolled in from an earlier sale (a 1031 exchange).",
      bbl: h.bbl, tone: "plain", cat: "bought",
    });
    if (h.deliveredM !== undefined) {
      const rec = resolveRec(parcels, game, h.bbl);
      push({
        key: `delivered:${h.bbl}:${h.deliveredM}`, m: h.deliveredM, glyph: "▲",
        text: `Finished ${addr(h.bbl)}${rec && rec.bldgArea > 0 ? `: ${fmtSf(rec.bldgArea)}` : ""}`,
        bbl: h.bbl, tone: "plain", cat: "delivered",
        sf: rec && rec.bldgArea > 0 ? rec.bldgArea : undefined,
      });
    }
  }

  // What the lending desks hold against the name. A "forced" mark lands in
  // the same month as its forced exit, so it dedupes against that row.
  (game.sponsor?.events ?? []).forEach((e, i) => {
    if (e.kind === "forced" && forcedExitAt.has(`${e.m}:${e.address}`)) return;
    const text =
      e.kind === "deficiency" ? `Paid the lender what a sale left owing: ${e.address}`
      : e.kind === "seized" ? `Taken by a lender: ${e.address}`
      : e.kind === "dpo" ? `Settled a loan for less than you owed: ${e.address}`
      : `Sold under pressure: ${e.address}`;
    push({
      key: `sponsor:${i}:${e.m}:${e.kind}`, m: e.m, glyph: "✕", text,
      amount: e.amount > 0 ? `${usd(-e.amount)} ${e.kind === "deficiency" ? "paid" : "lender's loss"}` : undefined,
      amountNeg: e.amount > 0,
      tone: "danger", cat: "sponsor",
      title: "This stays on your record: lenders charge you more for ten years because of it.",
    });
  });

  for (const [id, m] of Object.entries(game.milestones ?? {})) {
    const label = MILESTONE_LABEL[id];
    if (!label) continue;
    push({ key: `milestone:${id}`, m, glyph: "◆", text: `Milestone: ${label.replace(/\.$/, "")}.`, tone: "gold", cat: "milestone" });
  }

  for (const ep of game.firm?.epithets ?? []) {
    push({
      key: `epithet:${ep.id}`, m: ep.sinceM, glyph: "“",
      text: `The street knows you as ${asFirm(ep.text)}.`,
      tone: "gold", cat: "epithet",
    });
  }

  // The city's weather — level events and bank seizures. Dimmed: these are
  // the context the firm rows happened in, not the firm's own record. The
  // seizure list is trimmed by the engine to the funding market's memory
  // (about three years), so only recent panics appear here.
  (game.swanLog ?? []).forEach((sw, i) => {
    push({
      key: `swan:${i}:${sw.m}`, m: sw.m,
      glyph: sw.dir < 0 ? "◉" : "◎",
      text: sw.title,
      tone: "dim", context: true, cat: "swan",
      title: `A ${sw.dir < 0 ? "bad" : "good"} shock. It takes ${sw.glideM} months to arrive in full.`,
    });
  });
  (game.seizures ?? []).forEach((m, i) => {
    push({
      key: `seizure:${i}:${m}`, m,
      text: "A lender in town failed. A receiver takes over its loans.",
      glyph: "†", tone: "dim", context: true, cat: "seizure",
    });
  });

  if (game.gameOver) {
    push({
      key: "over", m: game.month, glyph: "∎",
      text: game.gameOver.cause,
      tone: "danger", cat: "over",
      title: "The game ends here.",
    });
  }

  return rows;
}

// Same rounding ladder as Chart.tsx's private ticks(). Not imported because
// the house LineChart has no notion of event markers or a century of year
// gridlines, and this page needs both — so it draws its own axes.
function niceTicks(lo: number, hi: number, want = 4): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / want;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((c) => c >= raw) ?? mag * 10;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v);
  return out;
}

/**
 * The full-campaign net-worth line: nwHistory is one mark per month since
 * founding, so the dips ARE the near-deaths, and the zero line is drawn
 * solid because it is the line the whole game is played against. Swans,
 * bank seizures and the end of the run sit on the curve as shaped marks —
 * filled against hollow, circle against square — with the story on hover.
 */
function NetWorthLine({ game }: { game: GameState }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const nw = game.nwHistory ?? [];
  if (nw.length < 2) {
    return <div className="dim">The chart starts after a few months.</div>;
  }
  const W = 760, H = 200, PL = 58, PR = 14, PT = 12, PB = 22;
  // Zero-based on purpose: insolvency is net worth through the floor, and a
  // scale that crops the floor out hides the only reading that matters.
  let lo = 0, hi = -Infinity;
  for (const v of nw) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (!(hi > lo)) hi = lo + 1;
  const padY = (hi - lo) * 0.06;
  hi += padY;
  if (lo < 0) lo -= padY;
  const n = nw.length;
  const px = (i: number) => PL + ((W - PL - PR) * i) / (n - 1);
  const py = (v: number) => PT + (H - PT - PB) * (1 - (v - lo) / (hi - lo));
  const yTicks = niceTicks(lo, hi, 4);
  // Year gridlines, thinned so a two-century campaign does not draw two
  // hundred of them: every stride-th January gets a rule and a label.
  const years = Math.ceil(n / 12);
  const strideYears = years <= 8 ? 1 : years <= 16 ? 2 : years <= 40 ? 5 : years <= 80 ? 10 : 20;
  const xTicks: number[] = [];
  for (let m = 0; m < n; m += 12 * strideYears) xTicks.push(m);
  const atM = (m: number) => {
    const i = Math.max(0, Math.min(m, n - 1));
    return { x: px(i), y: py(nw[i] ?? 0) };
  };
  const swans = game.swanLog ?? [];
  const seizures = game.seizures ?? [];

  return (
    <div className="tl-chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: "100%", display: "block", overflow: "visible" }}
        role="img"
        aria-label={`Net worth by month, ${monthLabel(0)} to ${monthLabel(n - 1)}`}
      >
        <defs>
          <linearGradient id={`${uid}-nw`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2f7a72" stopOpacity={0.26} />
            <stop offset="70%" stopColor="#2f7a72" stopOpacity={0.05} />
            <stop offset="100%" stopColor="#2f7a72" stopOpacity={0} />
          </linearGradient>
        </defs>
        {xTicks.map((m) => (
          <g key={`x${m}`}>
            <line
              x1={px(m)} x2={px(m)} y1={PT} y2={H - PB}
              stroke="#b9b099" strokeWidth={0.7} strokeDasharray="2 4" opacity={0.7}
              vectorEffect="non-scaling-stroke"
            />
            <text x={px(m)} y={H - 6} textAnchor="middle" fontSize={10} fill="#8b8370" style={{ fontFamily: "var(--mono)" }}>
              {START_YEAR + Math.floor(m / 12)}
            </text>
          </g>
        ))}
        {yTicks.map((v) => (
          <g key={`y${v}`}>
            <line
              x1={PL} x2={W - PR} y1={py(v)} y2={py(v)}
              stroke={v === 0 ? "#9b9384" : "#b9b099"}
              strokeWidth={v === 0 ? 1.2 : 0.7}
              strokeDasharray={v === 0 ? undefined : "2 4"}
              opacity={v === 0 ? 1 : 0.75}
              vectorEffect="non-scaling-stroke"
            />
            <text x={PL - 7} y={py(v) + 3.5} textAnchor="end" fontSize={10} fill="#8b8370" style={{ fontFamily: "var(--mono)" }}>
              {usd(v)}
            </text>
          </g>
        ))}
        <line x1={PL} x2={PL} y1={PT} y2={H - PB} stroke="#b1a891" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        <polygon
          points={`${px(0)},${py(Math.max(0, lo))} ` + nw.map((v, i) => `${px(i)},${py(v)}`).join(" ") + ` ${px(n - 1)},${py(Math.max(0, lo))}`}
          fill={`url(#${uid}-nw)`}
          stroke="none"
        />
        <polyline
          points={nw.map((v, i) => `${px(i)},${py(v)}`).join(" ")}
          fill="none" stroke="#2f7a72" strokeWidth={1.8}
          vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round"
        />
        {swans.map((sw, i) => {
          const p = atM(sw.m);
          return (
            <circle
              key={`sw${i}`} cx={p.x} cy={p.y} r={3.6}
              fill={sw.dir < 0 ? "#2b251a" : "#f6f1e2"} stroke="#2b251a" strokeWidth={1.1}
            >
              <title>{`${monthLabel(sw.m)}: ${sw.title}`}</title>
            </circle>
          );
        })}
        {seizures.map((m, i) => {
          const p = atM(m);
          return (
            <rect
              key={`sz${i}`} x={p.x - 3.2} y={p.y - 3.2} width={6.4} height={6.4}
              fill="#f6f1e2" stroke="#a8402e" strokeWidth={1.2}
            >
              <title>{`${monthLabel(m)}: a lender failed, and the others lend less for a while.`}</title>
            </rect>
          );
        })}
        {game.gameOver && (
          <text x={px(n - 1)} y={py(nw[n - 1] ?? 0) - 6} textAnchor="middle" fontSize={13} fill="#a8402e">
            ✕<title>{`${monthLabel(game.month)}: ${game.gameOver.cause}`}</title>
          </text>
        )}
      </svg>
      <div className="tl-chart-key">
        ● bad shock · ○ good shock · □ lender failed{game.gameOver ? " · ✕ the end" : ""}. Point at a mark to read it.
      </div>
    </div>
  );
}

function TimelineRow({ r }: { r: Row }) {
  const inner = (
    <>
      <span className="tl-glyph" aria-hidden="true">{r.glyph}</span>
      <span className="tl-when mono">{monthLabel(r.m)}</span>
      <span className="tl-text">
        {r.text}
        {r.bbl ? <span className="tl-fly" aria-hidden="true"> ✈</span> : null}
      </span>
      {r.amount ? <span className={"tl-amt mono" + (r.amountNeg ? " neg" : "")}>{r.amount}</span> : <span />}
    </>
  );
  const cls = "tl-row" + (r.tone !== "plain" ? ` tl-${r.tone}` : "") + ` tl-cat-${r.cat}`;
  if (r.bbl) {
    const bbl = r.bbl;
    return (
      <button type="button" className={cls} title={r.title} onClick={() => useStore.getState().focus(bbl, true)}>
        {inner}
      </button>
    );
  }
  return <div className={cls} title={r.title}>{inner}</div>;
}

// How many year-groups render before the "show earlier" expander, and how
// many each press adds. The point is never to mount a two-century strip in
// one go — the DOM is the budget, not the record.
const YEARS_FIRST = 12;
const YEARS_PER_MORE = 24;
// Past this campaign age, city-context rows in years older than the recent
// window collapse to a one-line count per year.
const COLLAPSE_AFTER_YEARS = 40;
const CONTEXT_KEEP_YEARS = 15;

export default function FirmTimeline() {
  useNativeReads();
  // Mounted only while the page is open (GamePanels gates on page === "firm"),
  // so a full game subscription here costs nothing while the strip is closed.
  const game = useStore((s) => s.game);
  const parcels = useStore((s) => s.parcels);
  const [shownYears, setShownYears] = useState(YEARS_FIRST);

  const rows = useMemo(
    () => (game && parcels ? buildRows(game, parcels) : []),
    [nativeReadsVersion(), game, parcels],
  );

  const groups = useMemo(() => {
    const byYear = new Map<number, Row[]>();
    for (const r of rows) {
      const y = Math.floor(r.m / 12);
      const l = byYear.get(y);
      if (l) l.push(r);
      else byYear.set(y, [r]);
    }
    return [...byYear.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([y, rs]) => ({ y, rows: rs.sort((a, b) => b.m - a.m) }));
  }, [nativeReadsVersion(), rows]);

  const review = useMemo(() => {
    if (!game) return null;
    const m = game.month;
    const start = m - 11;
    const nw = game.nwHistory ?? [];
    const nwNow = nw.length ? nw[nw.length - 1] : 0;
    const dNW = nw.length > 1 ? nwNow - nw[Math.max(0, nw.length - 1 - 12)] : 0;
    let cashIn = 0, cashOut = 0, haveBooks = false;
    for (const b of game.booksMonthly ?? []) {
      if (b.m < start || b.m > m) continue;
      haveBooks = true;
      // principal is signed (types.ts logPrincipal): draws in, prepayments out
      cashIn += b.noi + b.sold + b.interest + Math.max(0, b.borrowed ?? 0);
      cashOut += b.debtSvc + b.leasing + b.capex + b.dev + b.taxes + b.bought + b.ga + Math.max(0, -(b.borrowed ?? 0));
    }
    const exits = game.exits ?? [];
    const soldExits = exits.filter((e) => e.soldM >= start && e.soldM <= m);
    const forcedN = soldExits.filter((e) => e.forced).length;
    const boughtN =
      Object.values(game.holdings).filter((h) => h.boughtM >= start && h.boughtM <= m).length
      + exits.filter((e) => e.boughtM >= start && e.boughtM <= m).length;
    let sfDelivered = 0;
    let bigDelivery: Row | null = null;
    for (const r of rows) {
      if (r.cat !== "delivered" || r.m < start || r.m > m || !r.sf) continue;
      sfDelivered += r.sf;
      if (!bigDelivery || r.sf > (bigDelivery.sf ?? 0)) bigDelivery = r;
    }
    // The largest single mark of the year: the exit with the biggest realized
    // move in either direction, and failing that the biggest delivery.
    let bigExit: (typeof soldExits)[number] | null = null;
    const made = (e: { price: number; basis: number }) => e.price - e.basis;
    for (const e of soldExits) if (!bigExit || Math.abs(made(e)) > Math.abs(made(bigExit))) bigExit = e;
    const biggest = bigExit
      ? `the ${bigExit.forced ? "loss" : "sale"} of ${bigExit.address}, ${made(bigExit) >= 0 ? "a gain" : "a loss"} of ${usd(Math.abs(made(bigExit)))}`
      : bigDelivery
        ? `finishing ${fmtSf(bigDelivery.sf ?? 0)} at ${resolveRec(parcels ?? {}, game, bigDelivery.bbl ?? "")?.address ?? "a site of your own"}`
        : null;
    return {
      m, dNW, nwNow, cashIn, cashOut, haveBooks,
      boughtN, soldN: soldExits.length, forcedN, sfDelivered, biggest,
      spark: nw.slice(Math.max(0, nw.length - 13)),
    };
  }, [nativeReadsVersion(), game, parcels, rows]);

  if (!game || !parcels || !review) return null;

  const exits = game.exits ?? [];
  const young =
    exits.length === 0
    && Object.keys(game.holdings).length === 0
    && !rows.some((r) =>
      r.cat === "bought" || r.cat === "sold" || r.cat === "build"
      || r.cat === "delivered" || r.cat === "planning" || r.cat === "sponsor");

  if (young) {
    return (
      <div className="tl-empty">
        <div className="tl-founding">
          <span className="tl-glyph-inline" aria-hidden="true">❦</span>
          {firmName(game)}, founded {monthLabel(game.firm?.foundedM ?? 0)}.
        </div>
        <div className="dim">Your first purchase starts the record.</div>
        <button className="btn"
          onClick={() => useStore.getState().setPage("market")}>
          Open Market →
        </button>
        {/* The street's year is the town's, not the firm's: a shop with no
            deed yet still watches who broke ground and who folded. */}
        {game.month >= 12 && <StreetYear game={game} />}
      </div>
    );
  }

  const campaignYears = Math.floor(game.month / 12) + 1;
  const visible = groups.slice(0, shownYears);
  const hiddenYears = groups.length - visible.length;
  // The caps that can silently eat early history: the exit record keeps its
  // last two hundred, each deed's log its last two dozen entries.
  const truncated =
    exits.length >= EXITS_CAP
    || Object.values(game.propertyLog ?? {}).some((l) => l.length >= PROPERTY_HISTORY_CAP);

  const grewWord = review.dNW >= 0 ? "more" : "less";
  const yearOne = game.month < 12;
  const windowWord = yearOne ? `Since you began` : `Twelve months to ${monthLabel(review.m)}`;
  // Same window in every sentence: a first-year firm's delta runs from
  // founding, and saying "a year ago" against a five-month-old number is
  // the two-answers fault in prose.
  const againstWord = yearOne ? "than when you began" : "than it was a year ago";

  return (
    <div>
      <div className="page-section" style={{ marginTop: 6 }}>
        <div className="page-section-head"
          title={`${windowWord}: ${review.boughtN} bought and ${review.soldN} sold`
            + `${review.forcedN > 0 ? `, ${review.forcedN} of them taken by lenders` : ""}. `
            + (review.sfDelivered > 0 ? `You finished ${fmtSf(review.sfDelivered)} of new space. ` : "")
            + (review.biggest ? `The biggest event was ${review.biggest}. ` : "")
            + `The firm is worth ${usd(Math.abs(review.dNW))} ${grewWord} ${againstWord}.`}>
          The year in review · {yearOne ? "since you began" : `12 months to ${monthLabel(review.m)}`}
        </div>
        <div className="tl-stats">
          <div className="tl-stat">
            <div className="tl-stat-label">Net worth</div>
            <div className="tl-stat-value">
              {usd(review.nwNow)}
              <DeltaChip value={review.dNW} fmt={usd} title={yearOne ? "Change since you began" : "Change in twelve months"} />
              <Spark values={review.spark} title={yearOne ? "Net worth since you began" : "Net worth, last twelve months"} />
            </div>
          </div>
          <div className="tl-stat">
            <div className="tl-stat-label">Cash in</div>
            <div
              className="tl-stat-value"
              title="Net operating income, sales, interest you earned and money drawn on loans."
            >
              {review.haveBooks ? usd(review.cashIn) : "—"}
            </div>
          </div>
          <div className="tl-stat">
            <div className="tl-stat-label">Cash out</div>
            <div
              className="tl-stat-value"
              title="Loan payments, loans repaid early, leasing, repairs, building work, taxes, purchases and office costs."
            >
              {review.haveBooks ? usd(review.cashOut) : "—"}
            </div>
          </div>
          <div className="tl-stat">
            <div className="tl-stat-label">Bought / sold</div>
            <div className="tl-stat-value">
              {review.boughtN} / {review.soldN}
              {review.forcedN > 0 ? <span className="neg"> ({review.forcedN} taken by lenders)</span> : null}
            </div>
          </div>
          <div className="tl-stat">
            <div className="tl-stat-label">New space you finished</div>
            <div className="tl-stat-value">{review.sfDelivered > 0 ? fmtSf(review.sfDelivered) : "—"}</div>
          </div>
        </div>
      </div>

      <StreetYear game={game} />

      <div className="page-section">
        <div className="page-section-head">Net worth since you began</div>
        <NetWorthLine game={game} />
      </div>

      {parcels && <BuilderRecordSection game={game} parcels={parcels} />}

      <div className="page-section">
        <div className="page-section-head" title="Click a row marked ✈ to see the building on the map. Grey rows are news about the city, not about your firm.">
          History · newest first
        </div>
        {visible.map(({ y, rows: rs }, gi) => {
          const collapseCtx = campaignYears > COLLAPSE_AFTER_YEARS && gi >= CONTEXT_KEEP_YEARS;
          const main = collapseCtx ? rs.filter((r) => !r.context) : rs;
          const swansN = collapseCtx ? rs.filter((r) => r.cat === "swan").length : 0;
          const banksN = collapseCtx ? rs.filter((r) => r.cat === "seizure").length : 0;
          const ctxBits = [
            swansN > 0 ? `${swansN} shock${swansN === 1 ? "" : "s"}` : null,
            banksN > 0 ? `${banksN} lender${banksN === 1 ? "" : "s"} failed` : null,
          ].filter((b): b is string => b !== null);
          return (
            <div key={y} className="tl-yeargroup">
              <div className="tl-year">{START_YEAR + y}</div>
              <div className="tl-rows">
                {main.map((r) => <TimelineRow key={r.key} r={r} />)}
                {ctxBits.length > 0 && (
                  <div className="tl-row tl-dim">
                    <span className="tl-glyph" aria-hidden="true">·</span>
                    <span className="tl-when mono" />
                    <span className="tl-text">Around town that year: {ctxBits.join(", ")}.</span>
                    <span />
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {hiddenYears > 0 && (
          <button className="btn tl-more" onClick={() => setShownYears((v) => v + YEARS_PER_MORE)}>
            Show earlier years ({hiddenYears} more)
          </button>
        )}
        {truncated && (
          <div className="dim" title={`The record keeps your last ${EXITS_CAP} sales and the last ${PROPERTY_HISTORY_CAP} events at each building.`}>
            The earliest years may leave some events out.
          </div>
        )}
      </div>
    </div>
  );
}


// THE STREET THIS YEAR (2026-10-14). The review above is the firm's own year;
// this is the city's, read off state the engine already keeps — the monthly
// market history, the developers' register, the competitors, the banks and
// the swans — so a year played at speed still reads as a year: what rents
// did, what was built and taken up, and who went under.
const CLASSES = ["office", "multifamily", "industrial", "retail"] as const;
const CLASS_WORD: Record<(typeof CLASSES)[number], string> = { office: "Office", multifamily: "Apartments", industrial: "Industrial", retail: "Retail" };
function StreetYear({ game }: { game: GameState }) {
  const m = game.month;
  const start = m - 11;
  const hist = game.econ.history ?? [];
  const then = hist.filter((h) => h.q < start).pop() ?? hist[0]; // the month before the year began: twelve months back
  const now = hist[hist.length - 1];
  const win = hist.filter((h) => h.q >= start);
  if (!then || !now || !win.length) return null;
  const sum = (k: "abs" | "comp", c: (typeof CLASSES)[number]) => win.reduce((a, h) => a + (h[k]?.[c] ?? 0), 0);
  const inWin = (x?: number) => x !== undefined && x >= start && x <= m;
  const folded = (game.builders ?? []).filter((b) => b.endReason === "folded" && inWin(b.failedM));
  const founded = (game.builders ?? []).filter((b) => inWin(b.bornM) && b.bornM > 0);
  const failedFirms = (game.rivals ?? []).filter((r) => inWin(r.failedM) && r.endReason === "failed");
  const absorbed = (game.rivals ?? []).filter((r) => inWin(r.failedM) && r.endReason === "absorbed");
  const banks = (game.bankFails ?? []).filter((b) => inWin((b as { m?: number; month?: number }).m ?? (b as { month?: number }).month));
  const swans = (game.econ.blackSwans ?? []).filter((w) => inWin(w.m));
  const events: string[] = [];
  for (const w of swans) events.push(w.title ? `${w.title[0].toUpperCase()}${w.title.slice(1)}` : `A ${w.kind}`);
  for (const b of banks) events.push(`${(b as { lender: string }).lender} failed`);
  for (const r of failedFirms) events.push(`${r.name} failed`);
  for (const r of absorbed) events.push(`${r.name} was bought by a competitor`);
  for (const b of folded) events.push(`${b.name} closed down after ${b.delivered} building${b.delivered === 1 ? "" : "s"}`);
  if (founded.length) events.push(`${founded.length} new developer${founded.length === 1 ? "" : "s"} set up shop`);
  return (
    <div className="page-section">
      <div className="page-section-head" title="The last twelve months across the whole town.">The market this year</div>
      <table className="tbl">
        <thead>
          <tr><th>Market</th><th className="num" title="How much the rent leases really sign at has changed, after free months and fit-out">Market rent, change</th><th className="num" title="Space with no tenant now, and how much that has changed. City, Markets also counts the space tenants are subletting, so its figure can be higher.">Empty space</th><th className="num" title="Space in buildings that opened">New space</th><th className="num" title="Space tenants took less space they gave up. Below zero, they gave up more than they took.">Net absorption</th></tr>
        </thead>
        <tbody>
          {CLASSES.map((c) => {
            const r0 = then.effRent?.[c] ?? then.rent?.[c], r1 = now.effRent?.[c] ?? now.rent?.[c];
            const v0 = then.vac?.[c], v1 = now.vac?.[c];
            const comp = sum("comp", c), abs = sum("abs", c);
            return (
              <tr key={c}>
                <td>{CLASS_WORD[c]}</td>
                <td className="num">{r0 && r1 ? pctSigned(r1 / r0 - 1) : "—"}</td>
                <td className={"num" + (v0 !== undefined && v1 !== undefined && v1 > v0 + 0.005 ? " neg" : "")}>
                  {v1 !== undefined ? `${(v1 * 100).toFixed(1)}%` : "—"}
                  {v0 !== undefined && v1 !== undefined ? <span className="dim"> ({v1 >= v0 ? "+" : "−"}{Math.abs((v1 - v0) * 100).toFixed(1)} pts)</span> : null}
                </td>
                <td className="num">{comp > 0 ? fmtSf(comp) : "—"}</td>
                <td className={"num" + (abs < 0 ? " neg" : "")}>{abs !== 0 ? signedSf(abs) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="tl-lede" style={{ marginTop: 6 }}>
        {events.length ? events.join(" · ") : <span className="dim">No firm, developer or lender failed, and no new developer started.</span>}
      </div>
    </div>
  );
}

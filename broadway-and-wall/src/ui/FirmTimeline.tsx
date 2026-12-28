// THE RECORD — the firm's whole campaign on one strip: every deed on and off
// the book, every delivery, every mark the lending desks hold against the
// name, with the city's own weather — swans and bank seizures — dimmed in
// the margins. The career (ui/why/Career.tsx) sits on top.
//
// Everything here is read off state the engine already keeps. No quantity is
// re-derived: exits carry their own gain and basis, the ledger's monthly
// buckets carry the cash. The one thing the
// record cannot show is what the engine never wrote down — refinancings have
// no permanent event, and the per-deed log keeps only its last two dozen
// entries — and where that truncation can bite, the page says so instead of
// papering over it.
import { costPaid } from "@/shared/value";
import { fundName } from "@/ui/kit/Owner";
import { useMemo, useState } from "react";
import { nativeReadsVersion } from "@/iface/runtime";
import { useStore } from "@/state/store";
import { POOL } from "@/state/moneyAhead";
import type { GameState } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { MILESTONES } from "@/shared/sim";
import { firmName, firmShort } from "@/iface/gen/firm";
import { resolveRec } from "@/iface/gen/value";
import { PROPERTY_HISTORY_CAP } from "@/shared/history";
import { usd, sf as fmtSf, pctSigned } from "@/ui/format";
import Career from "@/ui/why/Career";
import Goals, { goalDetail, goalLabel } from "@/ui/why/Goals";
import { decidedGoals } from "@/shared/goals";
import FirmStanding from "@/ui/FirmStanding";
import Fold from "@/ui/Fold";
import { BuilderRecordSection } from "@/ui/panels/file/SaidDid";
import { Gloss } from "@/ui/Glossary";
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
MILESTONE_LABEL.century = "100 years in the city";

/** A tenant with this share of all the space you owned is one the firm feels: the share at which accounting rules have a
 *  company tell of one customer (ASC 280-10-50-42, 10% of revenue). Display only. */
const BIG_TENANT = 0.1;

/** What a building is used for, as the event log names it. */
const useWord = (use?: string) => (use === "multifamily" ? "apartments" : use ?? "mixed use");
/** A signed area with a true minus sign. */
const signedSf = (v: number) => `${v < 0 ? "−" : ""}${fmtSf(Math.abs(v))}`;

type Tone = "plain" | "gold" | "danger" | "dim";
type Cat =
  | "founding" | "bought" | "sold" | "build" | "delivered" | "planning"
  | "sponsor" | "tenant" | "loan" | "milestone" | "goal" | "swan" | "seizure" | "over";

interface Row {
  key: string;
  m: number;
  text: string;
  amount?: string;
  amountNeg?: boolean;
  bbl?: string;
  tone: Tone;
  /** City weather rather than firm history — collapsible in old years. */
  context?: boolean;
  detail?: string;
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

  // A BUILDING THAT CAME WITH A FIRM has no sale of its own on file: its cost is a share of what all its buildings cost, the firm's debt in it, so the parts
  // come to more than the firm's own price wherever it owed more than it had in cash
  const firms = game.takePrivate?.done ?? [];
  const withFirm = (bbl: string, m: number): string | undefined => {
    const d = firms.find((x) => x.m === m && (x.bbls ? x.bbls.includes(bbl) : m > 0));
    return d && `Came with ${d.name}. Its share of the ${usd(d.realEstatePrice)} for the firm's buildings, plus closing costs.`;
  };

  push({
    key: "founded", m: game.firm?.foundedM ?? 0,
    text: `${firmName(game)} founded`,
    tone: "gold", cat: "founding",
  });

  // Exits are the canonical record of deeds leaving the book — forced ones
  // included, which is why the sponsor's "forced" marks dedupe against them.
  const exits = game.exits ?? [];
  const forcedExitAt = new Set<string>();
  exits.forEach((e, i) => {
    if (e.forced) forcedExitAt.add(`${e.soldM}:${e.address}`);
    const mult = e.basis > 0 ? `, ${(e.price / e.basis).toFixed(2)}x cost` : "";
    const made = e.price - e.basis; // e.gain is the taxable gain, after depreciation
    push({
      key: `exit:${e.bbl}:${e.soldM}:${i}`,
      m: e.soldM,
      text: e.forced ? `Lost to lender: ${e.address}` : `Sold ${e.address}`,
      amount: `${made >= 0 ? "+" : ""}${usd(made)}${mult}`,
      amountNeg: made < 0,
      bbl: e.bbl,
      tone: e.forced ? "danger" : "plain",
      detail: `Bought ${monthLabel(e.boughtM)}, cost ${usd(e.basis)} incl. closing costs. ${e.forced ? "Lost at" : "Sold for"} ${usd(e.price)}.`
        // The equity story, when the deed carried a complete cash ledger.
        + (e.equityIn
          ? ` Equity ${usd(e.equityIn)} in, ${usd(e.equityOut ?? 0)} out, ${((e.equityOut ?? 0) / e.equityIn).toFixed(2)}x`
            + (e.irr != null ? `, ${pctSigned(e.irr)} IRR before tax.` : ".")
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
  const deeds = [...new Set([...Object.keys(game.holdings), ...exitSpans.keys()])].map((bbl) => ({ bbl, sf: resolveRec(parcels, game, bbl)?.bldgArea ?? 0 }));
  const spaceThen = (m: number) => deeds.reduce((a, d) => a + (ownedThen(d.bbl, m) ? d.sf : 0), 0);
  for (const [bbl, log] of Object.entries(game.propertyLog ?? {})) {
    for (const e of log) {
      if (e.kind === "trade" && e.party === short) {
        push({
          key: `bought:${bbl}:${e.m}`, m: e.m,
          text: `Bought ${addr(bbl)}`,
          amount: e.amount ? usd(e.amount) : undefined,
          detail: e.outcome === "off-market" ? "Off market" : e.outcome ? `Sale process: ${e.outcome}` : undefined,
          bbl, tone: "plain", cat: "bought",
        });
      } else if (e.kind === "build-start" && e.party === short) {
        push({
          key: `build:${bbl}:${e.m}`, m: e.m,
          text: `Broke ground at ${addr(bbl)}: ${e.floors ? `${e.floors} floor${e.floors === 1 ? "" : "s"}, ` : ""}${e.sf ? `${fmtSf(e.sf)} of ` : ""}${useWord(e.use)}`,
          bbl, tone: "plain", cat: "build",
        });
      } else if (e.kind === "delivered" && e.party === short) {
        push({
          key: `delivered:${bbl}:${e.m}`, m: e.m,
          text: `Completed ${addr(bbl)}: ${e.sf ? `${fmtSf(e.sf)} of ` : ""}${useWord(e.use)}`,
          bbl, tone: "plain", cat: "delivered", sf: e.sf,
        });
      } else if (e.kind === "tenant-out" && ownedThen(bbl, e.m)) {
        const rent = (e.amount ?? 0) * (e.sf ?? 0);
        if (e.sf && e.sf >= BIG_TENANT * spaceThen(e.m)) push({
          key: `out:${bbl}:${e.m}:${e.party ?? ""}`, m: e.m,
          text: `Tenant lost at ${addr(bbl)}: ${e.party ?? "Tenant"}, ${fmtSf(e.sf)}`,
          amount: rent > 0 ? `${usd(-rent)} a year` : undefined, amountNeg: true,
          detail: e.outcome ? `${e.outcome[0].toUpperCase()}${e.outcome.slice(1).replace(/ · /g, ", ")}.` : undefined,
          bbl, tone: "plain", cat: "tenant",
        });
      } else if (e.kind === "planning" && ownedThen(bbl, e.m)) {
        push({
          key: `planning:${bbl}:${e.m}:${e.outcome ?? ""}`, m: e.m,
          text: `${addr(bbl)}: ${(e.outcome ?? "zoning changed").replace(/\s+—\s+/g, ": ")}`,
          bbl, tone: "plain", cat: "planning",
        });
      }
    }
  }

  // Live holdings: the fallback spine. what was paid, with closing costs, and
  // the row says so, so it is not read as the price. Deduped by the same key the log rows claim first.
  for (const h of Object.values(game.holdings)) {
    push({
      key: `bought:${h.bbl}:${h.boughtM}`, m: h.boughtM,
      text: `Bought ${addr(h.bbl)}`,
      amount: usd(costPaid(h)),
      detail: withFirm(h.bbl, h.boughtM) ?? "Cost, incl. closing costs.",
      bbl: h.bbl, tone: "plain", cat: "bought",
    });
    if (h.deliveredM !== undefined) {
      const rec = resolveRec(parcels, game, h.bbl);
      push({
        key: `delivered:${h.bbl}:${h.deliveredM}`, m: h.deliveredM,
        text: `Completed ${addr(h.bbl)}${rec && rec.bldgArea > 0 ? `: ${fmtSf(rec.bldgArea)}` : ""}`,
        bbl: h.bbl, tone: "plain", cat: "delivered",
        sf: rec && rec.bldgArea > 0 ? rec.bldgArea : undefined,
      });
    }
  }

  // A whole firm bought is one deal of its own, with no line in any building's log; nor had the fund's raising one.
  for (const d of firms) push({
    key: `firm:${d.firmId}:${d.m}`, m: d.m, text: `Bought ${d.name}, ${d.deeds} building${d.deeds === 1 ? "" : "s"}`,
    amount: usd(d.equityPrice), detail: `Paid to its owners. Plus loans repaid ${usd(d.debtRetired)}, less its cash ${usd(d.cashAcquired)}: ${usd(d.realEstatePrice)} for its buildings.`, tone: "plain", cat: "bought",
  });
  if (game.fund) push({ key: `fund:${game.fund.raisedM}`, m: game.fund.raisedM, text: `${fundName(game)} closed`, amount: usd(game.fund.size), tone: "plain", cat: "milestone" });

  // What the lending desks hold against the name. A "forced" mark lands in
  // the same month as its forced exit, so it dedupes against that row.
  (game.sponsor?.events ?? []).forEach((e, i) => {
    if (e.kind === "forced" && forcedExitAt.has(`${e.m}:${e.address}`)) return;
    const text =
      e.kind === "deficiency" ? `Paid deficiency to lender: ${e.address}`
      : e.kind === "seized" ? `Foreclosed: ${e.address}`
      : e.kind === "dpo" ? `Discounted payoff: ${e.address}`
      : `Forced sale: ${e.address}`;
    push({
      key: `sponsor:${i}:${e.m}:${e.kind}`, m: e.m, text,
      amount: e.amount > 0 ? `${usd(-e.amount)} ${e.kind === "deficiency" ? "paid" : "lender's loss"}` : undefined,
      amountNeg: e.amount > 0,
      tone: "danger", cat: "sponsor",
      detail: "Raises your loan pricing for 10 yr.",
    });
  });

  // WHAT YOUR LOANS DID, a line a building a year for each kind, as the engine keeps them
  for (const x of game.loanLog ?? []) {
    const pool = x.bbl === POOL;
    push({
      key: `loan:${x.k}:${x.bbl}:${x.m}`, m: x.m, bbl: pool ? undefined : x.bbl, cat: "loan", tone: x.k === "missed" ? "danger" : "plain",
      text: `${x.k === "paid" ? "Paid down loan to pass its test" : x.k === "swept" ? "Failed loan test, lender holds the cash" : "Missed loan payment"}: ${pool ? "portfolio facility" : addr(x.bbl)}${x.n > 1 ? `, ${x.n} times` : ""}`,
      amount: x.amt ? usd(-x.amt) : undefined, amountNeg: !!x.amt,
    });
  }

  for (const [id, m] of Object.entries(game.milestones ?? {})) {
    const label = MILESTONE_LABEL[id];
    if (!label) continue;
    push({ key: `milestone:${id}`, m, text: `Milestone: ${label.replace(/\.$/, "")}`, tone: "gold", cat: "milestone" });
  }

  for (const g of decidedGoals(game)) {
    const met = g.doneM !== undefined, m = (met ? g.doneM : g.failedM)!;
    push({
      key: `goal:${g.id}:${g.setM}:${m}`, m, text: `Goal ${met ? "met" : "missed"}: ${goalLabel(g)}`, amount: g.result,
      detail: `${goalDetail(g)}. Picked ${monthLabel(g.setM)}, due ${monthLabel(g.deadlineM)}.`, tone: met ? "gold" : "plain", cat: "goal",
    });
  }

  // The city's weather — level events and bank seizures. Dimmed: these are
  // the context the firm rows happened in, not the firm's own record. The
  // seizure list is trimmed by the engine to the funding market's memory
  // (about three years), so only recent panics appear here.
  (game.swanLog ?? []).forEach((sw, i) => {
    push({
      key: `swan:${i}:${sw.m}`, m: sw.m,
      text: sw.title,
      tone: "dim", context: true, cat: "swan",
      detail: `${sw.dir < 0 ? "Negative" : "Positive"} shock, full effect in ${sw.glideM} mo.`,
    });
  });
  (game.seizures ?? []).forEach((m, i) => {
    push({
      key: `seizure:${i}:${m}`, m,
      text: "Lender failed, loans in receivership",
      tone: "dim", context: true, cat: "seizure",
    });
  });

  if (game.gameOver) {
    push({
      key: "over", m: game.month,
      text: game.gameOver.cause,
      tone: "danger", cat: "over",
    });
  }

  return rows;
}

function TimelineRow({ r }: { r: Row }) {
  return (
    <tr className={r.tone !== "plain" ? `tl-${r.tone}` : undefined}>
      <td className="tl-when">{monthLabel(r.m)}</td>
      <td>
        {r.bbl ? <button type="button" className="tb-link" onClick={() => useStore.getState().focus(r.bbl!, true)}>{r.text}</button> : r.text}
        {r.detail ? <div className="tl-detail">{r.detail}</div> : null}
      </td>
      <td className={"n" + (r.amountNeg ? " neg" : "")}>{r.amount}</td>
    </tr>
  );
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

  if (!game || !parcels) return null;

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
        <div>{firmName(game)}, founded {monthLabel(game.firm?.foundedM ?? 0)}. No deals yet.</div>
        <button className="btn"
          onClick={() => useStore.getState().setPage("market")}>
          Open Market
        </button>
        <Goals />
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

  return (
    <div>
      <Goals />
      <Career />

      <BuilderRecordSection game={game} parcels={parcels} />
      <FirmStanding />
      <Fold id="firm:market" title="Market, last 12 months"><StreetYear game={game} bare /></Fold>

      <div className="page-section">
        <div className="page-section-head">History</div>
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
              <table className="tb">
                <thead><tr><th colSpan={3}>{START_YEAR + y}</th></tr></thead>
                <tbody>
                  {main.map((r) => <TimelineRow key={r.key} r={r} />)}
                  {ctxBits.length > 0 && <tr className="tl-dim"><td className="tl-when">City</td><td colSpan={2}>{ctxBits.join(", ")}</td></tr>}
                </tbody>
              </table>
            </div>
          );
        })}
        {hiddenYears > 0 && (
          <button className="btn tl-more" onClick={() => setShownYears((v) => v + YEARS_PER_MORE)}>
            Show {Math.min(hiddenYears, YEARS_PER_MORE)} earlier years
          </button>
        )}
        {truncated && (
          <div className="tb-more">Only the last {EXITS_CAP} sales and {PROPERTY_HISTORY_CAP} events per building are kept.</div>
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
function StreetYear({ game, bare }: { game: GameState; bare?: boolean }) {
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
  for (const r of absorbed) events.push(`${r.name} acquired by a competitor`);
  for (const b of folded) events.push(`${b.name} closed after ${b.delivered} building${b.delivered === 1 ? "" : "s"}`);
  if (founded.length) events.push(`${founded.length} new developer${founded.length === 1 ? "" : "s"}`);
  return (
    <div className="page-section">
      {!bare && <div className="page-section-head">Market, last 12 months</div>}
      <table className="tb">
        <thead>
          <tr><th>Market</th><th className="n"><Gloss term="effective rent">Effective rent</Gloss> change</th><th className="n">Direct vacancy</th><th className="n">Change</th><th className="n">Deliveries</th><th className="n">Net absorption</th></tr>
        </thead>
        <tbody>
          {CLASSES.map((c) => {
            const r0 = then.effRent?.[c] ?? then.rent?.[c], r1 = now.effRent?.[c] ?? now.rent?.[c];
            const v0 = then.vac?.[c], v1 = now.vac?.[c];
            const comp = sum("comp", c), abs = sum("abs", c);
            return (
              <tr key={c}>
                <td>{CLASS_WORD[c]}</td>
                <td className="n">{r0 && r1 ? pctSigned(r1 / r0 - 1) : ""}</td>
                <td className="n">{v1 !== undefined ? `${(v1 * 100).toFixed(1)}%` : ""}</td>
                <td className={"n" + (v0 !== undefined && v1 !== undefined && v1 > v0 + 0.005 ? " neg" : "")}>{v0 !== undefined && v1 !== undefined ? `${v1 >= v0 ? "+" : "−"}${Math.abs((v1 - v0) * 100).toFixed(1)} pts` : ""}</td>
                <td className="n">{comp > 0 ? fmtSf(comp) : "None"}</td>
                <td className={"n" + (abs < 0 ? " neg" : "")}>{abs !== 0 ? signedSf(abs) : "0 sf"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {events.length > 0 && (
        <table className="tb" style={{ marginTop: 12 }}>
          <thead><tr><th>City events</th></tr></thead>
          <tbody>{events.map((t, i) => <tr key={i}><td>{t}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

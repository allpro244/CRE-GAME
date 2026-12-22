import { Fragment, useMemo, useState } from "react";
import { FirmPage } from "@/ui/panels/CompetitorCards";
import type { ReactNode } from "react";
import { useStore } from "@/state/store";
import { holdersUnderPressure } from "@/iface/gen/holderLife";
const WHY = { estate: "the owner has died", buyout: "must buy out a partner", maturity: "a loan due this year", dissolved: "partners splitting up", retired: "its owner retiring", divorce: "a divorce" } as const;
import { resolveRec } from "@/iface/gen/value";
import { allOwners } from "@/iface/gen/ownership";
import type { OwnerView } from "@/shared/engineTypes";
import { usd, sf } from "@/ui/format";
import { useLabel, Row } from "@/ui/panels/shared";
import { capitalLabel } from "@/iface/gen/firmMind";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";

/**
 * THE REGISTER OF DEEDS — everybody who owns anything in this town, on one
 * page, with their accounts open.
 *
 * There were two of these and they were different in kind. `The street` listed
 * the operating firms: balance sheets, leverage, dry powder, what they own.
 * `Landlords` listed the private holders: a name, a note, and where you stood
 * with them. Between them they owned the city, and the difference between the
 * two pages was not a difference between the two kinds of owner — it was a
 * difference in what had been implemented. Click a tower held by Kestrel
 * Capital and you got a balance sheet; click the identical tower next door and
 * you got a sentence about a family.
 *
 * That is not how anybody in this business sees a market. The two brothers who
 * own eleven buildings and no office are not less legible than a fund; they are
 * more, because the whole street knows what they paid and who wrote the paper.
 * So there is one register now, sorted by the size of the book, and the
 * question it answers is the one that was previously unanswerable without
 * reading two tables and doing the arithmetic yourself: WHO ACTUALLY OWNS THIS
 * CITY. Most of the time the answer is a name that has never bid on anything.
 *
 * The firm/holder distinction did not disappear — it became a column, which is
 * what it always was. An operator works the tape and can fail; a holder owns.
 * Both of them now hand you the same two statements.
 */
/** `only` and `q`, when given, come from City → Players' own filter strip
 *  and search box, and the register's buttons stand down. */
export function Owners({ only: onlyIn, q = "" }: { only?: "all" | "firms" | "private"; q?: string } = {}) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const focus = useStore((s) => s.focus);
  const [open, setOpen] = useState<string | null>(null);
  const [onlyOwn, setOnly] = useState<"all" | "firms" | "private">("all");
  const only = onlyIn ?? onlyOwn;
  const needle = q.trim().toLowerCase();

  const rows = useMemo(() => {
    return allOwners(game, parcels).map((o) => {
      let area = 0;
      for (const b of o.book) area += resolveRec(parcels, game, b)?.bldgArea ?? 0;
      return { o, sf: area };
    });
  }, [nativeReadsVersion(), game, parcels]);

  const shown = rows.filter((r) => (only === "all" || (only === "firms" ? r.o.operator : !r.o.operator))
    && (!needle || r.o.name.toLowerCase().includes(needle)));
  const totAssets = rows.reduce((a, r) => a + r.o.sheet.assets, 0);
  const top10 = rows.slice(0, 10).reduce((a, r) => a + r.o.sheet.assets, 0);
  const firms = rows.filter((r) => r.o.operator).length;
  const likely = useMemo(() => holdersUnderPressure(game, parcels), [nativeReadsVersion(), game, parcels]);

  return (
    <div>
      <div className="grid" style={{ marginBottom: 8 }}
        title={`${firms} firms bid against you. The other ${rows.length - firms} are private owners, who mostly do not. Click a name to see what it owns, owes and earns.`}>
        <Row k="Owners" v={`${rows.length} · ${firms} firms · ${rows.length - firms} private`} />
        <Row k="Property held" v={usd(totAssets)} />
        <Row k="Held by the 10 largest" v={`${totAssets > 0 ? ((top10 / totAssets) * 100).toFixed(0) : 0}%`} />
      </div>
      {/* WHO IS UNDER PRESSURE (holderLife.ts holdersUnderPressure): an
          estate in probate, a buyout owed, a balloon within the year, a
          partnership dissolved — what the public record dates. Said before
          it happens. */}
      {likely.length > 0 && (
        <div className="hint" style={{ borderLeft: "3px solid var(--accent, #8a6d1f)", paddingLeft: 8 }}
          title="Owners with a dated reason to sell in the public record">
          <b>May have to sell:</b>{" "}
          {likely.slice(0, 5).map((x, i) => (
            <span key={x.h.id}>{i ? " · " : ""}{x.h.name} ({x.n} building{x.n === 1 ? "" : "s"}; {x.why.map((w) => WHY[w]).join(", ")})</span>
          ))}
          {likely.length > 5 ? ` · and ${likely.length - 5} more` : ""}
        </div>
      )}
      {!onlyIn && <div className="row-btns" style={{ marginBottom: 8 }}>
        {([["all", "Everyone"], ["firms", "Firms"], ["private", "Private owners"]] as const).map(([k, label]) => (
          <button key={k} className={"btn" + (only === k ? " btn-on" : "")} onClick={() => setOnly(k)}>{label}</button>
        ))}
      </div>}
      <table className="tbl">
        <thead>
          <tr>
            <th>Owner</th>
            <th className="num" title="How many buildings and lots it owns, and their floor area">Portfolio</th>
            <th className="num" title="What it owns at appraised value, with cash. The yield is a year's income (NOI) divided by that">Assets</th>
            <th className="num">Debt</th>
            <th className="num" title="Assets less debt, and the cash left each year after loan payments">Net worth</th>
            <th title="How it feels about dealing with you. A very low offer on one building sours it on all of them">Mood</th>
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 && (
            <tr><td colSpan={6} className="dim">No match</td></tr>
          )}
          {shown.map(({ o, sf: area }) => {
            const isOpen = open === o.id;
            const dead = o.failedM !== undefined;
            return (
              <Fragment key={o.id}>
                <tr className={dead ? "dim" : ""} style={{ cursor: "pointer" }} title={o.note}
                  onClick={() => setOpen(isOpen ? null : o.id)}>
                  <td>
                    {isOpen ? "▾ " : "▸ "}{o.name}
                    <div className="dim" style={{ fontSize: 11 }}>
                      {dead
                        ? "failed"
                        : o.operator
                          ? o.capital ? capitalLabel(o.capital) : "firm"
                          : `${o.kind}, private owner`}
                    </div>
                  </td>
                  <td className="num">
                    {o.book.length}
                    <div className="dim" style={{ fontSize: 11 }}>{area > 0 ? sf(area) : "—"}</div>
                  </td>
                  <td className="num">
                    {usd(o.sheet.assets)}
                    <div className="dim" style={{ fontSize: 11 }}>
                      {o.sheet.assets > 0 ? `${((o.income.noi / o.sheet.assets) * 100).toFixed(1)}% yield` : "—"}
                    </div>
                  </td>
                  <td className={"num" + (o.sheet.debt > 0 ? " dim" : "")}>{o.sheet.debt > 0 ? usd(o.sheet.debt) : "none"}</td>
                  <td className={"num" + (o.sheet.equity < 0 ? " neg" : "")}>
                    {usd(o.sheet.equity)}
                    <div className={"dim" + (o.income.net < 0 ? " neg" : "")} style={{ fontSize: 11 }}>
                      cash flow {usd(o.income.net)} / yr
                    </div>
                  </td>
                  <td className={o.cold ? "neg" : o.rel.deals > 0 ? "" : "dim"}>{o.standing}</td>
                </tr>
                {isOpen && (
                  <tr>
                    <td colSpan={6} style={{ background: "rgba(43,37,26,0.035)" }}>
                      <OwnerStatement o={o} onFocus={(b) => focus(b, true)}
                        extra={(() => { const r = game.rivals?.find((x) => x.id === o.id); return r ? <FirmPage r={r} /> : undefined; })()} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * ONE OWNER'S ACCOUNTS, in the shape the player's own Books page uses.
 *
 * Shared by the register and by the street table's drawer on purpose: a
 * competitor whose statement is laid out differently from yours is a
 * competitor you cannot read at a glance, and three expressions of "what is
 * this firm worth" is how a table comes to disagree with the row it expands
 * into — the fault the street table already had to fix once.
 */
export function OwnerStatement({ o, onFocus, extra, extraLate }: {
  o: OwnerView;
  onFocus?: (bbl: string) => void;
  /** Rows only one caller has, above the accounts — a firm's principal and its pace. */
  extra?: ReactNode;
  /** ...and below them: what a firm has in the ground, and what it has taken out. */
  extraLate?: ReactNode;
}) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const i = o.income;
  /** How far along a building job is, as City's list of jobs counts it. */
  const donePct = (j: { startM: number; deliverM: number }) =>
    Math.round(Math.min(100, Math.max(0, ((game.month - j.startM) / Math.max(1, j.deliverM - j.startM)) * 100)));
  if (o.publicOwner) {
    return <div className="hint">{o.note}</div>;
  }
  // a firm that is gone, with nothing left to it: a page of zeros says less than the line on how it ended
  const gone = o.failedM !== undefined && o.book.length === 0 && !(o.sheet.debt > 0);
  return (
    <>
      {o.note && <div className="hint" style={{ marginBottom: 6 }}>{o.note}</div>}
      {extra}
      {gone ? null : <>
      <div className="page-section" style={{ marginTop: 4 }}>Balance sheet</div>
      <div className="grid" style={{ margin: "6px 0" }}>
        <Row k="Gross assets" v={usd(o.sheet.assets)}
          title="What it owns, at the same appraised values you see on each building" />
        <Row k="Debt" v={o.sheet.debt > 0 ? usd(o.sheet.debt) : "none"} warn={o.sheet.ltv > 0.8} />
        <Row k="Cash" v={usd(o.sheet.cash)}
          title={o.operator
            ? "A firm with a lot of cash can outbid you"
            : "A few months of income, kept for bills. Private owners mostly do not bid"} />
        <Row k="Net worth" v={usd(o.sheet.equity)} strong bad={o.sheet.equity < 0} />
        <Row k="Loan-to-value (LTV)" v={o.sheet.assets > 0 ? `${(o.sheet.ltv * 100).toFixed(0)}%` : o.sheet.debt > 0 ? "no assets" : "—"}
          title="Debt as a share of what it owns"
          warn={o.sheet.ltv > 0.8} />
      </div>
      {/* THE PART NOBODY COULD SEE BEFORE. What a book earns is what decides
          whether its owner is a seller — and for nine buildings in ten in this
          city there was no answer to it anywhere in the game. */}
      <div className="page-section">Income in a year, at today's rents and costs</div>
      <div className="grid" style={{ margin: "6px 0" }}>
        <Row k="Net operating income" v={usd(i.noi)}
          title="Rent collected, less running costs, management and property tax" />
        <Row k="Leasing" v={"−⁠" + usd(i.leasing)} title="Brokers' fees and fit-out when tenants change" />
        <Row k="Major repairs" v={"−⁠" + usd(i.capex)} title="Roofs, boilers and lifts: money set aside so the buildings do not wear out" />
        <Row k="Firm overhead" v={"−⁠" + usd(i.ga)}
          title={o.operator ? "Office staff, accounting and legal" : "Bookkeeping, filings and lawyers"} />
        <Row k="Interest" v={"−⁠" + usd(i.interest)} />
        <Row k="Loan repaid" v={"−⁠" + usd(i.amort)} title="Amortization: the part of each loan payment that pays the loan down" />
        <Row k="Cash flow after loan payments" v={usd(i.net)} strong bad={i.net < 0} />
        <Row k="Yield on assets" v={o.sheet.assets > 0 ? `${((i.noi / o.sheet.assets) * 100).toFixed(2)}%` : "—"} title="Net operating income divided by what it owns" />
      </div>
      </>}
      {extraLate}
      <div className="page-section" style={{ marginTop: 4 }}>What they own · {o.book.length}</div>
      {o.book.length === 0 && <div className="hint">Nothing at the moment.</div>}
      {/* EVERY DEED, not the first sixty — you cannot see what somebody is
          quietly assembling from a list that stops early. Sorted by value,
          because that is how a book is read. */}
      <div className="mini-list">
        {o.book.map((b) => {
          const rec = resolveRec(parcels, game, b);
          const job = game.cityJobs?.find((x) => x.bbl === b);
          return rec ? { b, rec, job } : null;
        }).filter(Boolean).sort((a, b2) => (b2!.rec.bldgArea ?? 0) - (a!.rec.bldgArea ?? 0)).map((row) => (
          <button key={row!.b} className="neighbor" title="Show on map"
            onClick={(ev) => { ev.stopPropagation(); onFocus?.(row!.b); }}>
            <span className="neighbor-addr">{row!.rec.address}</span>
            <span className="neighbor-meta">
              {row!.rec.class === "land" || !(row!.rec.bldgArea > 0)
                ? row!.job ? `under construction, ${donePct(row!.job)}%` : "vacant land"
                : `${useLabel(row!.rec)} · ${sf(row!.rec.bldgArea)}`}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

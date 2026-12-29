import { Fragment, useMemo, useState } from "react";
import { FirmPage } from "@/ui/panels/CompetitorCards";
import type { ReactNode } from "react";
import { useStore } from "@/state/store";
import { jobBuilt } from "@/shared/cityJobs";
import { holdersUnderPressure } from "@/iface/gen/holderLife";
/** Why an owner may sell, off the public record. */
export const WHY_SELL = { estate: "Estate", buyout: "Partner buyout", maturity: "Loan matures within 12 mo", dissolved: "Partnership dissolved", retired: "Owner retiring", divorce: "Divorce" } as const;
import { resolveRec } from "@/iface/gen/value";
import { allOwners } from "@/iface/gen/ownership";
import type { OwnerView } from "@/shared/engineTypes";
import { capFirst, usd, sf } from "@/ui/format";
import { useLabel } from "@/ui/panels/shared";
import { Gloss } from "@/ui/Glossary";
import { ColumnsMenu, useColumns, type Choice } from "@/ui/kit/Columns";
import { KeyFigures } from "@/ui/kit/KeyFigures";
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
const COLS: Choice[] = [
  { id: "type", label: "Type" }, { id: "n", label: "Properties" }, { id: "area", label: "Area", off: true }, { id: "assets", label: "Assets" },
  { id: "yield", label: "NOI yield", off: true }, { id: "debt", label: "Debt" }, { id: "eq", label: "Net worth", off: true },
  { id: "net", label: "Cash flow" }, { id: "rel", label: "Relationship" },
];
/** `only` and `q`, when given, come from City → Players' own filter strip
 *  and search box, and the register's buttons stand down. */
export function Owners({ only: onlyIn, q = "" }: { only?: "all" | "firms" | "private"; q?: string } = {}) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const focus = useStore((s) => s.focus);
  const setPage = useStore((s) => s.setPage);
  const [open, setOpen] = useState<string | null>(null);
  const [allLikely, setAllLikely] = useState(false);
  const [onlyOwn, setOnly] = useState<"all" | "firms" | "private">("all");
  const only = onlyIn ?? onlyOwn;
  const cols = useColumns("owners", COLS);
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
      <KeyFigures items={[
        { label: "Private owners", value: (rows.length - firms).toLocaleString() },
        { label: "Firms", value: firms.toLocaleString() },
        { label: "Property held", value: usd(totAssets) },
        { label: "Held by 10 largest", value: `${totAssets > 0 ? ((top10 / totAssets) * 100).toFixed(0) : 0}%` },
      ]} />
      {/* WHO IS UNDER PRESSURE (holderLife.ts holdersUnderPressure): an
          estate in probate, a buyout owed, a balloon within the year, a
          partnership dissolved — what the public record dates. Said before
          it happens. */}
      {likely.length > 0 && (
        <>
        <table className="tb" style={{ marginBottom: likely.length > 5 ? 0 : 12 }}>
          <thead><tr><th>Likely sellers</th><th>Reason</th><th>Buildings</th></tr></thead>
          <tbody>
            {(allLikely ? likely : likely.slice(0, 5)).map((x) => {
              // (the loan that falls due first leads)
              const due = (b: string) => game.streetLoans?.[b]?.maturityM ?? Infinity;
              const book = [...(rows.find((r) => r.o.id === x.h.id)?.o.book ?? [])].sort((a, b) => (due(a) === due(b) ? 0 : due(a) - due(b)));
              return (
                <tr key={x.h.id}><td>{capFirst(x.h.name)}</td><td>{x.why.map((w) => WHY_SELL[w]).join(", ")}</td>
                  <td>{book.slice(0, 3).map((b, i) => <Fragment key={b}>{i > 0 && ", "}<button type="button" className="tb-link" onClick={() => { focus(b); setPage("property"); }}>{parcels[b]?.address ?? b}</button></Fragment>)}{x.n > Math.min(3, book.length) ? ` and ${x.n - Math.min(3, book.length)} more` : ""}</td></tr>
              );
            })}
          </tbody>
        </table>
        {likely.length > 5 && <button type="button" className="tb-link tb-more" style={{ marginBottom: 12 }} onClick={() => setAllLikely(!allLikely)}>{allLikely ? "Show fewer" : `Show all ${likely.length}`}</button>}
        </>
      )}
      {!onlyIn && <div className="row-btns" style={{ marginBottom: 8 }}>
        {([["all", "All owners"], ["firms", "Firms"], ["private", "Private owners"]] as const).map(([k, label]) => (
          <button key={k} className={"btn" + (only === k ? " btn-on" : "")} onClick={() => setOnly(k)}>{label}</button>
        ))}
      </div>}
      <div className="controls-row"><span className="controls-end"><ColumnsMenu of={cols} /></span></div>
      <div className="tb-scroll"><table className="tb">
        <thead>
          <tr>
            <th>Owner</th>{cols.has("type") && <th>Type</th>}{cols.has("n") && <th className="n">Properties</th>}{cols.has("area") && <th className="n">Area</th>}
            {cols.has("assets") && <th className="n">Assets</th>}{cols.has("yield") && <th className="n">NOI yield</th>}{cols.has("debt") && <th className="n">Debt</th>}
            {cols.has("eq") && <th className="n">Net worth</th>}{cols.has("net") && <th className="n">Cash flow, a year</th>}{cols.has("rel") && <th>Relationship</th>}
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 && <tr><td colSpan={cols.n + 1}>No match</td></tr>}
          {shown.map(({ o, sf: area }) => {
            const isOpen = open === o.id;
            return (
              <Fragment key={o.id}>
                <tr className={isOpen ? "on" : undefined}>
                  <td><button type="button" className="tb-link" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : o.id)}>{capFirst(o.name)}</button></td>
                  {cols.has("type") && <td>{o.failedM !== undefined ? "Failed" : o.operator ? (o.capital ? capitalLabel(o.capital) : "Firm") : `Private, ${o.kind}`}</td>}
                  {cols.has("n") && <td className="n">{o.book.length}</td>}
                  {cols.has("area") && <td className="n">{area > 0 ? sf(area) : ""}</td>}
                  {cols.has("assets") && <td className="n">{usd(o.sheet.assets)}</td>}
                  {cols.has("yield") && <td className="n">{o.sheet.assets > 0 ? `${((o.income.noi / o.sheet.assets) * 100).toFixed(1)}%` : ""}</td>}
                  {cols.has("debt") && <td className="n">{o.sheet.debt > 0 ? usd(o.sheet.debt) : "None"}</td>}
                  {cols.has("eq") && <td className={"n" + (o.sheet.equity < 0 ? " neg" : "")}>{usd(o.sheet.equity)}</td>}
                  {cols.has("net") && <td className={"n" + (o.income.net < 0 ? " neg" : "")}>{usd(o.income.net)}</td>}
                  {cols.has("rel") && <td className={o.cold ? "neg" : /^No prior/.test(o.standing) ? "dim" : undefined}>{o.standing}</td>}
                </tr>
                {isOpen && (
                  <tr>
                    <td colSpan={cols.n + 1} style={{ padding: "12px 0" }}>
                      <OwnerStatement o={o} onFocus={(b) => focus(b, true)}
                        extra={(() => { const r = game.rivals?.find((x) => x.id === o.id); return r ? <FirmPage r={r} /> : undefined; })()} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table></div>
      {/* offmarket.rs offend: the offence is the holder's, so every deed of theirs refuses */}
      <div className="hint">A very low offer on one property can end talks with that owner on all of them.</div>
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
  if (o.publicOwner) {
    return <div>{o.note}</div>;
  }
  // a firm that is gone, with nothing left to it: a page of zeros says less than the line on how it ended
  const gone = o.failedM !== undefined && o.book.length === 0 && !(o.sheet.debt > 0);
  const owned = o.book.map((b) => {
    const rec = resolveRec(parcels, game, b);
    return rec ? { b, rec, job: game.cityJobs?.find((x) => x.bbl === b) } : null;
  }).filter((x) => x !== null).sort((a, b) => (b.rec.bldgArea ?? 0) - (a.rec.bldgArea ?? 0));
  return (
    <div className="tb-group">
      {o.note && <div>{o.note}</div>}
      {extra}
      {gone ? null : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16, alignItems: "start" }}>
          <table className="tb">
            <thead><tr><th colSpan={2}>Balance sheet</th></tr></thead>
            <tbody>
              <tr><td>Gross assets</td><td className="n">{usd(o.sheet.assets)}</td></tr>
              <tr><td>Cash</td><td className="n">{usd(o.sheet.cash)}</td></tr>
              <tr><td>Debt</td><td className="n">{o.sheet.debt > 0 ? usd(o.sheet.debt) : "None"}</td></tr>
              <tr className="on"><td>Net worth</td><td className={"n" + (o.sheet.equity < 0 ? " neg" : "")}>{usd(o.sheet.equity)}</td></tr>
              {(o.sheet.assets > 0 || o.sheet.debt > 0) && <tr><td><Gloss term="LTV">LTV</Gloss></td><td className={"n" + (o.sheet.ltv > 0.8 ? " warn" : "")}>{o.sheet.assets > 0 ? `${(o.sheet.ltv * 100).toFixed(0)}%` : "No assets"}</td></tr>}
              {o.sheet.assets > 0 && <tr><td>NOI yield</td><td className="n">{((i.noi / o.sheet.assets) * 100).toFixed(2)}%</td></tr>}
            </tbody>
          </table>
          {/* What a book earns decides whether its owner is a seller. */}
          <table className="tb">
            <thead><tr><th>Annual cash flow, run rate</th><th /></tr></thead>
            <tbody>
              <tr><td><Gloss term="NOI">NOI</Gloss></td><td className="n">{usd(i.noi)}</td></tr>
              <tr><td><Gloss term="TI">TI</Gloss> and <Gloss term="LC">LC</Gloss></td><td className="n">{usd(-i.leasing)}</td></tr>
              <tr><td>Capex</td><td className="n">{usd(-i.capex)}</td></tr>
              <tr><td><Gloss term="G&A">G&amp;A</Gloss></td><td className="n">{usd(-i.ga)}</td></tr>
              <tr><td>Interest</td><td className="n">{usd(-i.interest)}</td></tr>
              <tr><td>Principal</td><td className="n">{usd(-i.amort)}</td></tr>
              <tr className="on"><td>Cash flow after debt service</td><td className={"n" + (i.net < 0 ? " neg" : "")}>{usd(i.net)}</td></tr>
            </tbody>
          </table>
        </div>
      )}
      {extraLate}
      {/* EVERY DEED, not the first sixty: you cannot see what somebody is
          quietly assembling from a list that stops early. */}
      <table className="tb">
        <thead><tr><th>Properties, {o.book.length}</th><th>Type</th><th className="n">Area</th></tr></thead>
        <tbody>
          {owned.map(({ b, rec, job }) => {
            const bare = rec.class === "land" || !(rec.bldgArea > 0);
            return (
              <tr key={b}>
                <td><button type="button" className="tb-link" onClick={(ev) => { ev.stopPropagation(); onFocus?.(b); }}>{rec.address}</button></td>
                <td>{bare ? (job ? `Under construction, ${Math.round(jobBuilt(job, game.month) * 100)}%` : "Land") : useLabel(rec)}</td>
                <td className="n">{bare ? "" : sf(rec.bldgArea)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

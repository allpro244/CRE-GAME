import { useState, Fragment } from "react";
import { districtLabelOf } from "@/iface/gen/mix";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { resolveRec } from "@/iface/gen/value";
import { lenderHealth, capitalRatio, lenderBlurb, targetCapital, cashSplit, depositApy, insuredLimit, stayingPower } from "@/iface/gen/lenders";
import { bankRatePct } from "@/iface/gen/pricing";
import { shortIndexOf } from "@/iface/gen/market";
import { relDiscount, lenderRelOf, productSpread, onIncome } from "@/iface/gen/debt";
import { sweepApy } from "@/iface/gen/types";
import { MMF_EXPENSE_PCT } from "@/shared/types";
import { INCOME_TAX_RATE } from "@/shared/tax";
import { statedLtv, underwritingStandards, standardsWord } from "@/iface/gen/debt";
import { PRODUCTS } from "@/shared/debt";
import { cityLoanBook } from "@/iface/gen/loanbook";
import { LineChart } from "@/ui/Chart";
import { usd } from "@/ui/format";
import { bankStatement, CapSpark } from "@/ui/panels/NotesPage";
import { lineLender } from "@/iface/gen/credit";
import { BankLink, classWord, statusWord } from "@/ui/panels/BankProfile";
import { plainTerms } from "@/ui/panels/RefiDesk";
import { appetiteAdvance } from "@/iface/gen/pricing";
import { useNativeReads } from "@/state/nativeReads";

export function TheBanks() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const focus = useStore((s) => s.focus);
  const lenders = game.lenders ?? [];
  const [open, setOpen] = useState<string | null>(null);
  if (!lenders.length) return null;
  // today's loans, as Debt and Lenders count them; a lender's own total is struck at month end
  const owed = new Map<string, number>();
  for (const x of cityLoanBook(game, parcels)) if (x.borrower === "player") owed.set(x.holder, (owed.get(x.holder) ?? 0) + x.balance);
  const yoursTotal = lenders.reduce((a, l) => a + (owed.get(l.name) ?? 0), 0);
  // THE SHEET TODAY, desk by desk: the mid-cycle rate moved by standards and
  // your file, then the window's and the desk's own cut. This is the number
  // the owner said never moved. It moves here, and it says why.
  const standards = underwritingStandards(game);
  const sheetOf = (name: string) => {
    const p = PRODUCTS.find((x) => x.lender === name && !x.mezz && onIncome(x));
    if (!p) return null;
    const sheet = statedLtv(game, p);
    return { p, sheet, today: sheet.ltv };
  };
  return (
    <>
      <div className="page-section">Lenders</div>
      <div className="hint">
        <b><a className="lnk" onClick={() => useStore.getState().setPage("banks")}>Every lender in full →</a></b>
      </div>
      <div className="hint">
        <b title={`${standards.toFixed(2)} on a scale from −1, the strictest, to +1, the easiest.`}>Lending today: {standardsWord(standards)}.</b>
        {" "}Banks lend more in good times and on apartments, less in a slump and on worn buildings. Click a row for its loan book.
      </div>
      {/* EVERY DESK ON ONE AXIS. The sparkline inside a statement answers
          "how is this desk"; opened one at a time it cannot answer "WHICH
          desk", which is the question refinancing actually asks. Each line is
          capital ratio over the desk's OWN target — the kinds run wildly
          different books (a conduit holds 4%, an insurer 18%), so the raw
          ratios share no scale but the multiples do. 1.0× is managed to plan;
          the examiners' patience runs out around 0.22× of target. */}
      {(() => {
        const withHist = lenders.filter((l) => (l.capHist?.length ?? 0) > 1);
        if (withHist.length < 2) return null;
        const C = ["#3d6f9e", "#a8562e", "#4a7d5a", "#7a6a45", "#8a5620", "#2f6f7a", "#7d4a86", "#c08a1e", "#5b5b66"];
        // capHist is sampled in lockstep, but a desk refounded by a receiver
        // starts its history short — right-align on the shortest so every
        // point in a vertical slice is the same quarter.
        const m = Math.min(...withHist.map((l) => l.capHist!.length));
        return (
          <>
            <LineChart height={140} toggle
              series={withHist.map((l, i) => ({
                label: l.name, color: C[i % C.length],
                pts: l.capHist!.slice(-m).map((v) => v / targetCapital(l.name)),
              }))}
              bands={[{ at: 1, color: "#8b8370" }, { at: 0.22 }]}
              yFmt={(v) => `${v.toFixed(1)}×`}
              xLabels={[`${Math.round(m / 4)} years ago`, "now"]}
              xAt={(i) => { const q = m - 1 - i; return q === 0 ? "now" : `${q} quarter${q === 1 ? "" : "s"} ago`; }}
            />
            <div className="hint">Each lender's own money against what it aims to hold: 1× is on target. Under the red line, 0.22×, a lender is closed. Click a name to hide its line.</div>
          </>
        );
      })()}
      <table className="tbl lender-table">
        <thead>
          <tr>
            <th>Lender</th><th>Its money comes from</th><th className="num" title="At the last month end. The lender's own page adds up today's loans.">Loans</th>
            <th className="num" title="The lender's own money. Losses come out of it first.">Capital</th>
            <th className="num" title="Capital over loans">Capital ratio</th><th className="num">Income this year</th><th className="num" title="Loans whose borrowers had stopped paying at the last monthly count">Late loans</th>
            <th className="num" title="Loans given up as lost this year">Written off</th>
            <th className="num" title="How keen it is to lend: 1.00 is normal, under 0.12 it stops lending.">Keen to lend</th><th className="num" title="The most it lends on a sound office building">Lends, of value</th><th className="num">Your debt</th><th>Health</th>
          </tr>
        </thead>
        <tbody>
          {lenders.map((l) => {
            const h = lenderHealth(l, game.econ);
            const cr = capitalRatio(l);
            const conc = l.book > 0 ? l.yours / l.book : 0;
            return (
              <Fragment key={l.id}>
                <tr onClick={() => setOpen(open === l.id ? null : l.id)} style={{ cursor: "pointer" }}>
                  <td>{open === l.id ? "▾ " : "▸ "}<BankLink name={l.name} /></td>
                  <td className="dim">
                    {l.kind === "bank" ? (l.dep?.rate !== undefined ? `deposits, ${usd(l.dep.total)} at ${l.dep.rate.toFixed(2)}%` : "deposits") : l.kind === "life" ? "insurance premiums"
                      : l.kind === "conduit" ? "bonds sold to investors" : "its investors"}
                  </td>
                  <td className="num">{usd(l.book)}</td>
                  <td className={"num" + (l.capital <= 0 ? " neg" : "")}>{usd(l.capital)}</td>
                  <td className={"num" + (cr / targetCapital(l.name) < 0.7 ? " neg" : "")}>{(cr * 100).toFixed(1)}%</td>
                  {/* WHAT THE DESK IS ACTUALLY EARNING, which the engine has
                      always computed and only ever showed inside the expanded
                      statement. It is the number that decides everything else
                      in this row: capital is last year's income, appetite is
                      this year's, and a desk earning nothing is a desk about to
                      stop quoting. Interest less funding cost less losses,
                      year to date — so it resets each January and a desk read
                      in February is showing you one month. */}
                  <td className={"num" + (l.netIncomeYr < 0 ? " neg" : "")}
                      title="Interest earned, less what its money costs and loans written off, since January">
                    {l.failedM !== undefined ? "—" : usd(l.netIncomeYr)}
                  </td>
                  <td className={"num" + (l.delinquent > 0.045 ? " neg" : "")}>{(l.delinquent * 100).toFixed(2)}%</td>
                  <td className="num">{l.chargeOffsYr > 0 ? usd(l.chargeOffsYr) : "—"}</td>
                  <td className={"num" + (l.appetite < 0.5 ? " neg" : "")}>
                    {l.failedM !== undefined ? "—" : l.appetite.toFixed(2)}
                  </td>
                  {(() => {
                    const sh = sheetOf(l.name);
                    const shut = l.failedM !== undefined || l.appetite < 0.12;
                    return (
                      <td className={"num" + (shut ? " neg" : "")}
                        title={sh ? `${sh.sheet.why.join(", ")}. The building's income may allow less.` : undefined}>
                        {shut ? "Not lending" : sh ? `${(sh.today * 100).toFixed(0)}%` : "—"}
                      </td>
                    );
                  })()}
                  <td className="num">{owed.get(l.name) ? usd(owed.get(l.name)!) : "—"}</td>
                  <td className={h.bad ? "neg" : "dim"}>{h.word}</td>
                </tr>
                {open === l.id && (
                  <tr>
                    <td colSpan={12} className="dim" style={{ paddingBottom: 12 }}>
                      <div style={{ marginBottom: 6 }}>{lenderBlurb(l.name)}</div>
                      <div>
                        Income this year {usd(l.netIncomeYr)} · lost on loans so far {usd(l.chargeOffsTotal)}
                        {l.yours > 0 && <> · your loans are {(conc * 100).toFixed(2)}% of all it lends</>}
                        {conc > 0.06 && <span className="neg">, a large share for one borrower</span>}
                      </div>
                      {/* WHAT THE BOOK IS MADE OF. The named loans are counted
                          (engine/loanbook.ts) — yours, the street's, the cranes —
                          and their delinquency is whether those borrowers are
                          actually paying. The rest is the town's anonymous
                          owners, whose losses are modelled as a population. */}
                      {l.namedBook !== undefined && (
                        <div style={{ marginTop: 6 }}>
                          Loans and credit lines to known owners {usd(l.namedBook)}, {usd(l.yours)} of it yours
                          {" "}· to everyone else {usd(Math.max(0, l.book - l.namedBook))}
                          {(l.namedDefault ?? 0) > 0
                            ? <span className="neg"> · {usd(l.namedDefault ?? 0)} in default</span>
                            : " · known owners are all paying"}
                          {lineLender(game)?.id === l.id && (game.loc?.balance ?? 0) > 0 && <> · your line: {usd(game.loc.balance)} drawn</>}
                        </div>
                      )}
                      <div style={{ marginTop: 6 }}>
                        {l.failedM !== undefined
                          ? "This lender has failed. Loans it made are still owed, and it makes no new ones."
                          : l.appetite < 0.12
                            ? "Not lending today"
                            : l.appetite < 0.6
                              ? `Lending less: about ${(100 * appetiteAdvance(l.appetite)).toFixed(0)}% of its usual loan size`
                              : "Lending on its usual terms"}
                      </div>
                      {(() => {
                        const book = bankStatement(game, parcels, l.name);
                        const cityTotal = book.reduce((a, r) => a + r.balance, 0);
                        const target = targetCapital(l.name);
                        const nim = (l.bookYield ?? 0) - Math.max(0, l.fundCost ?? 0);
                        const byClass: Record<string, number> = {};
                        const byDistrict: Record<string, number> = {};
                        for (const r of book) {
                          byClass[r.klass] = (byClass[r.klass] ?? 0) + r.balance;
                          byDistrict[r.district] = (byDistrict[r.district] ?? 0) + r.balance;
                        }
                        const classCap = l.kind === "bank" ? 0.45 : l.kind === "life" ? 0.55 : l.kind === "conduit" ? 0.65 : 1;
                        const shares = Object.entries(byClass).sort((a, b) => b[1] - a[1]);
                        const districts = Object.entries(byDistrict).sort((a, b) => b[1] - a[1]).slice(0, 3);
                        const full = cityTotal > 40_000_000 ? shares.filter(([, v]) => classCap < 1 && v / cityTotal > classCap) : [];
                        const stranded = book.filter((r) => r.yours && h.bad && r.matM - game.month <= 60);
                        return (
                          <div style={{ marginTop: 10, paddingLeft: 12, borderLeft: "2px solid rgba(120,100,70,0.28)" }}>
                            {l.bookYield !== undefined && l.fundCost !== undefined && l.failedM === undefined && (
                              <div style={{ marginBottom: 6 }}>
                                Earns <b className="mono">{l.bookYield.toFixed(2)}%</b> on its loans · pays{" "}
                                <b className="mono">{Math.max(0, l.fundCost).toFixed(2)}%</b> for its money · keeps{" "}
                                <b className={"mono" + (nim < 1.5 ? " neg" : "")}>{nim.toFixed(2)} points</b>{" "}
                                {nim < 1.5
                                  ? <span className="neg">· too little to cover losses</span>
                                  : nim < 2.5
                                    ? "· thin"
                                    : "· healthy"}
                                {(l.divYr ?? 0) > 0 && <span className="dim"> · {usd(l.divYr!)} paid to its owners this year</span>}
                              </div>
                            )}
                            {(l.capHist?.length ?? 0) > 1 && (
                              <div style={{ marginBottom: 6 }}>
                                <CapSpark hist={l.capHist} target={target} />
                                <span className="dim" style={{ marginLeft: 8 }}>
                                  capital ratio by quarter · dashed line: its {(target * 100).toFixed(1)}% target
                                </span>
                              </div>
                            )}
                            {cityTotal > 0 && (
                              <div style={{ marginBottom: 6 }}>
                                <span className="dim">Mortgages in town: </span>
                                {shares.map(([k, v]) => `${classWord(k)} ${(100 * v / cityTotal).toFixed(0)}%`).join(" · ")}
                                {districts.length > 1 && <span className="dim"> · by district {districts.map(([k, v]) => `${districtLabelOf(parcels, k)} ${(100 * v / cityTotal).toFixed(0)}%`).join(", ")}</span>}
                                {full.length > 0 && (
                                  <span className="neg"> · at its {(classCap * 100).toFixed(0)}% limit on {full.map(([k]) => classWord(k)).join(" and ")}, so it lends less there</span>
                                )}
                              </div>
                            )}
                            {book.length > 0 && (
                              <>
                                <div style={{ margin: "8px 0 4px", letterSpacing: "0.04em", textTransform: "uppercase", fontSize: "0.82em" }}>
                                  {book.length} mortgages in town · {usd(cityTotal)}
                                </div>
                                <table className="tbl">
                                  <thead>
                                    <tr>
                                      <th>Property</th><th>Borrower</th><th className="num">Balance</th><th className="num">Rate</th>
                                      <th className="num">Matures</th><th className="num">LTV then → now</th><th>Status</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {book.map((r) => {
                                      const yrs = (r.matM - game.month) / 12;
                                      return (
                                        <tr key={r.bbl} onClick={(e) => { e.stopPropagation(); focus(r.bbl, true); }}
                                          style={{ cursor: "pointer", ...(r.yours ? { background: "rgba(120,100,70,0.10)" } : {}) }}>
                                          <td>{resolveRec(parcels, game, r.bbl)?.address ?? r.bbl}{r.dev && <span className="dim"> · under construction</span>}</td>
                                          <td className={r.yours ? "" : "dim"}>{r.borrower}</td>
                                          <td className="num">{usd(r.balance)}</td>
                                          <td className="num">{r.rate > 0 ? r.rate.toFixed(2) + "%" : "—"}</td>
                                          <td className={"num" + (yrs <= 2 && !r.dev && r.yours ? " neg" : "")}>{monthLabel(r.matM)}</td>
                                          <td className="num">
                                            {r.origLtv !== null ? `${(100 * r.origLtv).toFixed(0)}%` : "—"}
                                            {" → "}
                                            {r.curLtv !== null
                                              ? <span className={r.curLtv > 1 ? "neg" : undefined}>{(100 * r.curLtv).toFixed(0)}%</span>
                                              : "—"}
                                          </td>
                                          <td className={r.bad ? "neg" : "dim"}>
                                            {r.dev ? "Under construction"
                                              : r.status === "current" && yrs <= 2 ? `${Math.max(0, yrs).toFixed(1)} years left`
                                                : statusWord(r.status)}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </>
                            )}
                            {l.book > cityTotal && (
                              <div className="dim" style={{ marginTop: 4 }}>
                                Plus {usd(l.book - cityTotal)} in credit lines and other loans
                              </div>
                            )}
                            {stranded.length > 0 && (
                              <div className="alarm" style={{ marginTop: 6 }}>
                                {stranded.length === 1 ? "1 of your loans comes" : `${stranded.length} of your loans come`} due here within 5 years, and this lender is {h.word}. You may need another one.
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {yoursTotal > 0 && (
        <div className="hint">
          Your debt: {usd(yoursTotal)}
        </div>
      )}
    </>
  );
}

/**
 * WHERE YOUR CASH IS. Operating cash in insured accounts, everything else in
 * Treasury bills — a bank failure cannot touch either (see cashSplit in
 * lenders.ts). There is nothing to choose: the old bank picker, operating
 * balance and sweep switch are gone at the owner's request. What a failing
 * desk can still do to you is stop lending on the loans it wrote, and that is
 * what the capital chart below is for.
 */
export function YourCash() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const cs = cashSplit(game);
  const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
  const bills = sweepApy(game.econ);
  return (
    <div className="deal" style={{ marginBottom: 12 }}>
      <div className="deal-head">Cash</div>
      <div className="grid">
        {game.cash < 0 ? <Row2 k="Cash" v={`${usd(game.cash)} · overdrawn`} bad /> : <>
          <Row2 k="In all" v={`${usd(game.cash)} · safe if a bank fails`} />
          {/* One hint per screen (ui-revamp/CLEANUP_PLAN.md): the explanation is on hover. */}
          {game.cash > 0 && <>
            <Row2 k="In the bank" v={`${usd(cs.atBank)} at ${cs.bank?.name ?? "your bank"} · earns ${pct(depositApy(game.econ, cs.bank))} · insured up to ${usd(insuredLimit(game))}`} />
            <Row2 k="In Treasury bills" v={
              <span title={`Cash above the insured amount is moved into Treasury bills, short loans to the government, by itself. The rate is after the money fund's ${MMF_EXPENSE_PCT}% fee. You pay income tax on the interest.`}>
                {`${usd(cs.inBills)} · earns ${pct(bills)}, or ${pct(bills * (1 - INCOME_TAX_RATE))} after tax`}
              </span>
            } />
          </>}
        </>}
      </div>
      {game.cash >= 0 && <div className="hint">If a lender fails, your loans stay as they are, but it pays out nothing more on a building site.</div>}
    </div>
  );
}
function Row2({ k, v, bad }: { k: string; v: React.ReactNode; bad?: boolean }) {
  return (<><div className="k">{k}</div><div className={"v mono v-long" + (bad ? " v-bad" : "")}>{v}</div></>);
}

/**
 * WHO TO GO WITH, AT A GLANCE (2026-10-13). The table below is the whole
 * statement; this is the four things a borrower actually chooses on, in
 * words: what it costs today, how far they will go, whether they will still
 * be there in a crunch, and how they treat you. Every word moves — price with
 * the credit window and the desk's appetite, reach with standards, staying
 * power with its capital and its bad loans, standing with your history.
 */
export function LenderCards() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const lenders = (game.lenders ?? []);
  if (!lenders.length) return null;
  const rows = lenders.map((l) => {
    const p = PRODUCTS.find((x) => x.lender === l.name && !x.mezz && onIncome(x))
      ?? PRODUCTS.find((x) => x.lender === l.name && !x.mezz);
    const sp = stayingPower(game, l);
    const open = sp.word !== "closed";
    const rate = p ? bankRatePct(p.floating ? shortIndexOf(game.econ) : game.econ.indexRate, productSpread(game, p), { rel: relDiscount(game, p) }) : null;
    const reach = p ? statedLtv(game, p).ltv : null;
    return { l, p, sp, open, rate, reach };
  });
  const quoting = rows.filter((r) => r.open && r.rate !== null).map((r) => r.rate!).sort((a, b) => a - b);
  const priceWord = (r: number | null) => {
    if (r === null || quoting.length < 2) return "—";
    const rank = quoting.indexOf(r) / (quoting.length - 1);
    return rank <= 0.34 ? "cheap" : rank >= 0.67 ? "costly" : "average";
  };
  const standingWord = (rel: number) => rel >= 80 ? "strong" : rel >= 55 ? "good" : rel >= 30 ? "known" : "new";
  const kindWord: Record<string, string> = { bank: "Bank", life: "Insurer", conduit: "Bond conduit", fund: "Private lender" };
  const spColor: Record<string, string> = { solid: "#4a7d5a", stretched: "#a8862e", "at risk": "#a8402e", closed: "#6b6b6b" };
  return (
    <>
      <div className="page-section">Lender comparison</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 8, margin: "6px 0 12px" }}>
        {rows.map(({ l, p, sp, open, rate, reach }) => (
          <div key={l.id} style={{ border: "1px solid var(--line, #333)", borderRadius: 6, padding: "8px 10px", opacity: open ? 1 : 0.6 }}
            title={lenderBlurb(l.name)}>
            <div style={{ fontWeight: 600 }}>{l.name}</div>
            <div className="hint" style={{ margin: "2px 0 6px" }}>{kindWord[l.kind] ?? l.kind}{p ? ` · ${plainTerms(p.label).split(" · ").slice(1).join(" · ")}` : ""}</div>
            <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 10, rowGap: 2, fontSize: 12 }}>
              <span className="hint">Price</span>
              <span>{open && rate !== null ? `${priceWord(rate)} · ${rate.toFixed(2)}%` : "Not lending"}</span>
              <span className="hint">Lends up to</span>
              <span>{open && reach !== null ? `${Math.round(reach * 100)}% of value` : "—"}</span>
              <span className="hint">Health</span>
              <span title={sp.why} style={{ color: spColor[sp.word], fontWeight: 600 }}>{sp.word}</span>
              <span className="hint">Relationship</span>
              <span>{standingWord(lenderRelOf(game, l.name))}{l.yours > 0 ? ` · you owe ${usd(l.yours)}` : ""}</span>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

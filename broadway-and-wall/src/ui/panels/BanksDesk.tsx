import { useState, Fragment } from "react";
import { districtLabelOf } from "@/iface/gen/mix";
import { useStore } from "@/state/store";
import { lenderHealth, capitalRatio, targetCapital, cashSplit, depositApy, insuredLimit } from "@/iface/gen/lenders";
import { onIncome, statedLtv } from "@/iface/gen/debt";
import { sweepApy } from "@/iface/gen/types";
import { INCOME_TAX_RATE } from "@/shared/tax";
import { PRODUCTS } from "@/shared/debt";
import { LineChart } from "@/ui/Chart";
import { Gloss } from "@/ui/Glossary";
import { usd } from "@/ui/format";
import { bankStatement } from "@/ui/panels/NotesPage";
import { lineLender } from "@/iface/gen/credit";
import { BankLink, Facts, LoanBook, classWord, type Fact } from "@/ui/panels/BankProfile";
import { appetiteAdvance } from "@/iface/gen/pricing";
import { useNativeReads } from "@/state/nativeReads";

export function TheBanks() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const lenders = game.lenders ?? [];
  const [open, setOpen] = useState<string | null>(null);
  if (!lenders.length) return null;
  // The most each lends on a sound office building today, before its own cut.
  const reach = (name: string) => {
    const p = PRODUCTS.find((x) => x.lender === name && !x.mezz && onIncome(x));
    return p ? statedLtv(game, p).ltv : null;
  };
  return (
    <>
      <div className="page-section">Lenders</div>
      <div className="cap-note"><button type="button" className="linkish" onClick={() => useStore.getState().setPage("banks")}>Lender terms</button></div>
      {/* EVERY DESK ON ONE AXIS. A lender's own page answers "how is this desk";
          this answers "WHICH desk", which is the question refinancing actually
          asks. Each line is capital ratio over the desk's OWN target — the
          kinds run wildly different books (a conduit holds 4%, an insurer
          18%), so the raw ratios share no scale but the multiples do. 1.0x is
          managed to plan; the examiners' patience runs out around 0.22x. */}
      {(() => {
        const withHist = lenders.filter((l) => (l.capHist?.length ?? 0) > 1);
        if (withHist.length < 2) return null;
        const C = ["#3d6f9e", "#a8562e", "#4a7d5a", "#7a6a45", "#8a5620", "#2f6f7a"];
        // capHist is sampled in lockstep, but a desk refounded by a receiver
        // starts its history short — right-align on the shortest so every
        // point in a vertical slice is the same quarter.
        const m = Math.min(...withHist.map((l) => l.capHist!.length));
        return (
          <>
            <div className="tb-h">Capital ratio, multiple of target</div>
            <LineChart height={140}
              series={withHist.map((l, i) => ({
                label: l.name, color: C[i % C.length],
                pts: l.capHist!.slice(-m).map((v) => v / targetCapital(l.name)),
              }))}
              bands={[{ at: 1, label: "Target", color: "#8b8370" }, { at: 0.22, label: "Closed by regulators" }]}
              yFmt={(v) => `${v.toFixed(1)}x`}
              xLabels={[`${Math.round(m / 4)} yr ago`, "Now"]}
              xAt={(i) => { const q = m - 1 - i; return q === 0 ? "Now" : `${q} quarter${q === 1 ? "" : "s"} ago`; }}
            />
          </>
        );
      })()}
      <div className="tb-scroll">
      <table className="tb tb-pick">
        <thead>
          <tr>
            <th>Lender</th><th className="n">Loans</th><th className="n">Capital ratio</th><th className="n">Net income this year</th>
            <th className="n">Delinquent</th><th className="n">Charge-offs this year</th><th className="n">Appetite, of 1.00</th><th className="n">Max <Gloss term="LTV" /></th><th className="n">You owe</th><th>Health</th>
          </tr>
        </thead>
        <tbody>
          {lenders.map((l) => {
            const h = lenderHealth(l, game.econ);
            const failed = l.failedM !== undefined, shut = failed || l.appetite < 0.12;
            const most = reach(l.name);
            return (
              <Fragment key={l.id}>
                <tr className={open === l.id ? "cap-on" : undefined} aria-expanded={open === l.id} onClick={() => setOpen(open === l.id ? null : l.id)}>
                  <td><BankLink name={l.name} /></td>
                  <td className="n">{usd(l.book)}</td>
                  <td className={"n" + (h.bad ? " neg" : "")}>{(capitalRatio(l) * 100).toFixed(1)}%</td>
                  {/* Interest less funding cost less losses, year to date, so it
                      resets each January. */}
                  <td className={"n" + (l.netIncomeYr < 0 ? " neg" : "")}>{failed ? "" : usd(l.netIncomeYr)}</td>
                  <td className={"n" + (l.delinquent > 0.045 ? " neg" : "")}>{(l.delinquent * 100).toFixed(2)}%</td>
                  <td className="n">{l.chargeOffsYr > 0 ? usd(l.chargeOffsYr) : ""}</td>
                  <td className={"n" + (l.appetite < 0.5 ? " neg" : "")}>{failed ? "" : l.appetite.toFixed(2)}</td>
                  <td className={"n" + (shut ? " neg" : "")}>{shut ? "Not lending" : most !== null ? `${(most * 100).toFixed(0)}%` : ""}</td>
                  <td className="n">{l.yours > 0 ? usd(l.yours) : ""}</td>
                  <td className={h.bad ? "neg" : ""}>{h.word.charAt(0).toUpperCase() + h.word.slice(1)}</td>
                </tr>
                {open === l.id && <tr className="cap-static"><td colSpan={10} style={{ padding: "8px 0 16px 16px" }}><Statement name={l.name} /></td></tr>}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      </div>
    </>
  );
}

/** One lender's row opened: its funding and book in figures, then its loans. */
function Statement({ name }: { name: string }) {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const l = game.lenders!.find((x) => x.name === name)!;
  const h = lenderHealth(l, game.econ);
  const failed = l.failedM !== undefined;
  const conc = l.book > 0 ? l.yours / l.book : 0;
  const book = bankStatement(game, parcels, name);
  const cityTotal = book.reduce((a, r) => a + r.balance, 0);
  const nim = (l.bookYield ?? 0) - Math.max(0, l.fundCost ?? 0);
  const sum = (key: "klass" | "district") => {
    const by: Record<string, number> = {};
    for (const r of book) by[r[key]] = (by[r[key]] ?? 0) + r.balance;
    return Object.entries(by).sort((a, b) => b[1] - a[1]);
  };
  const classCap = l.kind === "bank" ? 0.45 : l.kind === "life" ? 0.55 : l.kind === "conduit" ? 0.65 : 1;
  const shares = sum("klass"), districts = sum("district").slice(0, 3);
  const share = (v: number) => `${(100 * v / cityTotal).toFixed(0)}%`;
  const full = (v: number) => cityTotal > 40_000_000 && classCap < 1 && v / cityTotal > classCap;
  const stranded = book.filter((r) => r.yours && h.bad && r.matM - game.month <= 60).length;
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  return (
    <>
      {failed && <div className="cap-note neg">Failed. Existing loans are still owed. No new loans.</div>}
      {stranded > 0 && <div className="cap-note neg">{stranded} of your loans here mature within 5 years. You may need another lender.</div>}
      <div className="cap-cols">
        <Facts head="Lender" rows={[
          ["Capital", usd(l.capital), l.capital <= 0 ? "neg" : ""],
          !failed && l.appetite >= 0.12 && l.appetite < 0.6 && ["Advance, of normal", `${(100 * appetiteAdvance(l.appetite)).toFixed(0)}%`, "warn"],
          l.dep?.rate !== undefined && ["Deposits", `${usd(l.dep.total)} at ${l.dep.rate.toFixed(2)}%`],
          !failed && l.bookYield !== undefined && l.fundCost !== undefined && ["Loan yield, cost of funds", `${l.bookYield.toFixed(2)}%, ${Math.max(0, l.fundCost).toFixed(2)}%`],
          !failed && l.bookYield !== undefined && l.fundCost !== undefined && ["Net interest margin", `${nim.toFixed(2)}%`, nim < 1.5 ? "neg" : ""],
          (l.divYr ?? 0) > 0 && ["Dividends this year", usd(l.divYr!)],
          ["Charge-offs, all time", usd(l.chargeOffsTotal)],
        ]} />
        <Facts head="Loans and lines" rows={[
          l.yours > 0 && ["Yours", `${usd(l.yours)}, ${(conc * 100).toFixed(2)}%`, conc > 0.06 ? "warn" : ""],
          lineLender(game)?.id === l.id && (game.loc?.balance ?? 0) > 0 && ["Your line, drawn", usd(game.loc.balance)],
          l.namedBook !== undefined && ["Known owners, yours included", usd(l.namedBook)],
          l.namedBook !== undefined && ["Everyone else", usd(Math.max(0, l.book - l.namedBook))],
          (l.namedDefault ?? 0) > 0 && ["In default", usd(l.namedDefault ?? 0), "neg"],
          cityTotal > 0 && ["Listed below", usd(cityTotal)],
        ]} />
        {cityTotal > 0 && <Facts head="By property type" rows={shares.map(([k, v]) => [cap(classWord(k)), `${share(v)}${full(v) ? `, limit ${(classCap * 100).toFixed(0)}%, lending less` : ""}`, full(v) ? "neg" : ""] as Fact)} />}
        {districts.length > 1 && <Facts head="By district" rows={districts.map(([k, v]) => [districtLabelOf(parcels, k), share(v)] as Fact)} />}
      </div>
      {book.length > 0 && <LoanBook rows={book} />}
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
  const some = game.cash > 0;
  return (
    <Facts head="Cash" rows={[
      some && [cs.bank?.name ?? "Bank", `${usd(cs.atBank)} at ${pct(depositApy(game.econ, cs.bank))}`],
      some && ["Insured up to", usd(insuredLimit(game))],
      some && ["Treasury bills", `${usd(cs.inBills)} at ${pct(bills)}`],
      some && ["Treasury bills, after tax", pct(bills * (1 - INCOME_TAX_RATE))],
    ]} foot={[game.cash < 0 ? "Overdrawn" : "Total", usd(game.cash), game.cash < 0 ? "neg" : ""]} />
  );
}

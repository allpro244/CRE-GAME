import { useStore } from "@/state/store";
import { lenderHealth, capitalRatio, targetCapital, cashSplit, depositApy, insuredLimit } from "@/iface/gen/lenders";
import { sweepApy } from "@/iface/gen/types";
import { INCOME_TAX_RATE } from "@/shared/tax";
import { lenderQuote, owedTo } from "@/ui/lenderQuote";
import { LineChart } from "@/ui/Chart";
import { Gloss } from "@/ui/Glossary";
import { usd } from "@/ui/format";
import { BankLink, Facts, openBank } from "@/ui/panels/BankProfile";
import { useNativeReads } from "@/state/nativeReads";

export function TheBanks() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const lenders = game.lenders ?? [];
  const owed = owedTo(game, parcels);
  if (!lenders.length) return null;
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
            const most = lenderQuote(game, l)?.ltv ?? null;
            return (
                <tr key={l.id} onClick={() => openBank(l.name)}>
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
                  <td className="n">{owed.get(l.name) ? usd(owed.get(l.name)!) : ""}</td>
                  <td className={h.bad ? "neg" : ""}>{h.word.charAt(0).toUpperCase() + h.word.slice(1)}</td>
                </tr>
            );
          })}
        </tbody>
      </table>
      </div>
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

/**
 * MARKETS › MONEY (ui-revamp/MARKETS_PLAN.md, M6): what capital costs and
 * where the next refinancing crunch is.
 *
 * EVERY FIGURE, AND WHERE IT COMES FROM:
 *   Rates chart      history.indexRate, history.rateRegime (long-run rate),
 *                    history.cap by class
 *   Figures          econ.indexRate; the town's loan book (loanbook.ts
 *                    cityLoanBook: balance, watch, default); distressed sales
 *                    from the sales tape (comps.ts salesTape, `d`)
 *   Lending table    each lender's income product (debt.ts PRODUCTS: termM,
 *                    amortYears, floating; statedLtv), its quoted rate
 *                    (pricing.ts bankRatePct with productSpread and the
 *                    relationship discount), lenders.ts stayingPower,
 *                    debt.ts lenderFile (what you have borrowed there)
 *   Maturity wall    every term loan in the town's book by the year its balloon
 *                    falls due (BookLoan.maturityM), by borrower: you, firms,
 *                    private owners
 */
import { useStore } from "@/state/store";
import type { BuiltClass, GameState } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { SECTOR_LABEL } from "@/shared/market";
import { stayingPower } from "@/iface/gen/lenders";
import { lenderFile } from "@/iface/gen/debt";
import { cityLoanBook } from "@/iface/gen/loanbook";
import { LineChart } from "@/ui/Chart";
import { usd } from "@/ui/format";
import { WhyButton } from "@/ui/WhyChain";
import { rateWhy } from "@/ui/whyLinks";
import { lenderQuote, owedTo } from "@/ui/lenderQuote";
import { derive } from "@/ui/derive";
import { BankLink } from "@/ui/panels/BankProfile";
import { Gloss } from "@/ui/Glossary";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import type { CSSProperties } from "react";
import Fold from "@/ui/Fold";
import { TheBanks } from "@/ui/panels/BanksDesk";
import { Bars, ChartBox } from "./MarketBars";
import "./today.css";
import { useNativeReads } from "@/state/nativeReads";

const CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];
const money = (v: number) => (Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`);
const bps = (d: number) => `${d >= 0 ? "+" : "−"}${Math.abs(d * 100).toFixed(0)} bps`;
const WALL_Y = 10;
const KIND_WORD: Record<string, string> = { bank: "Bank", life: "Insurer", conduit: "CMBS", fund: "Debt fund", agency: "Agency" };
/** A save made before the agency lender had a kind of its own has it as an insurer until a month has run. */
const kindOf = (l: { name: string; kind: string }) => (l.name === "Keystone Agency Finance" ? "agency" : l.kind);
type Who = "you" | "firms" | "private";
const WHO_LABEL: Record<Who, string> = { you: "Yours", firms: "Competitors", private: "Private owners" };

/** The town's book: totals, and the term loans by the year they fall due and by borrower. */
function bookRead(game: GameState, parcels: ParcelTable) {
  return derive(game, "mn-book", () => {
    const ls = cityLoanBook(game, parcels);
    const y0 = Math.floor(game.month / 12);
    const wall = Array.from({ length: WALL_Y }, (_, i) => ({ yr: y0 + i, you: 0, firms: 0, private: 0 }));
    let bal = 0, watch = 0, dflt = 0, termBal = 0, matured = 0;
    for (const l of ls) {
      bal += l.balance;
      if (l.status === "watch") watch += l.balance;
      if (l.status === "default") dflt += l.balance;
      if (l.maturityM === undefined) continue;
      termBal += l.balance;
      const who: Who = l.borrower === "player" ? "you" : l.borrower.startsWith("h:") ? "private" : "firms";
      const i = Math.floor(l.maturityM / 12) - y0;
      if (i < 0) { matured += l.balance; wall[0][who] += l.balance; } else if (i < WALL_Y) wall[i][who] += l.balance;
    }
    return { n: ls.length, bal, watch, dflt, termBal, matured, wall };
  }, [parcels]);
}

export function MarketsMoney({ all, openCapital }: { all?: boolean; openCapital: () => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const e = game.econ;
  const hist = e.history ?? [];
  const tail = all ? hist : hist.slice(-240);
  const ago = hist.length > 12 ? hist[hist.length - 13] : undefined;
  const book = bookRead(game, parcels);
  const dist = (game.salesTape ?? []).filter((c) => c.d && c.k !== "land" && c.m > game.month - 12);
  const distVol = dist.reduce((a, c) => a + c.price, 0);

  const owed = owedTo(game, parcels);
  const rows = (game.lenders ?? []).map((l) => {
    const sp = stayingPower(game, l);
    const open = sp.word !== "closed" && l.failedM === undefined;
    const quote = lenderQuote(game, l);
    return { l, quote, sp, open, rate: quote?.rate ?? null, allIn: quote?.allIn ?? null, ltv: quote?.ltv ?? null, file: lenderFile(game, l.name) };
  }).sort((a, b) => (a.allIn ?? 99) - (b.allIn ?? 99));
  const spClass: Record<string, string> = { stretched: "warn", "at risk": "neg" };

  const credit = tail.filter((p) => p.creditIdx !== undefined), cost = tail.filter((p) => p.costIdx !== undefined);
  const cost0 = hist.find((p) => p.costIdx !== undefined)?.costIdx || 1;
  const share = (v: number) => `${(book.bal > 0 ? v / book.bal * 100 : 0).toFixed(1)}%`;
  const wallMax = Math.max(1, ...book.wall.map((w) => w.you + w.firms + w.private));
  const W = 368, H = 120, bw = W / WALL_Y;

  return (
    <div className="mn">
      <KeyFigures items={[
        { label: "Base rate", value: `${e.indexRate.toFixed(2)}%`, note: <>{[ago && `${bps(e.indexRate - ago.indexRate)} in 1 yr`, e.rateRegime !== undefined && `long run ${e.rateRegime.toFixed(2)}%`].filter(Boolean).join(", ")} <WhyButton id={rateWhy(game)} /></> },
        { label: "City loans", value: money(book.bal), note: `${book.n.toLocaleString()} loans` },
        { label: "In default", value: share(book.dflt), note: `${share(book.watch)} at risk, still paying`, tone: book.bal > 0 && book.dflt / book.bal > 0.03 && "bad" },
        { label: "Forced sales, 12 mo", value: dist.length ? dist.length.toLocaleString() : "None", note: dist.length > 0 && money(distVol) },
      ]} />

      <div className="mc-grid" style={{ "--mc": "var(--accent)" } as CSSProperties}>
        {tail.length >= 3 && <ChartBox title="Cap rates and base rate">
          <LineChart height={112} series={[
            { label: "base rate", color: "var(--accent)", pts: tail.map((p) => p.indexRate) },
            ...(tail.some((p) => p.rateRegime !== undefined) ? [{ label: "long-run rate", color: "var(--text-3)", dashed: true, pts: tail.map((p) => p.rateRegime ?? p.indexRate) }] : []),
            ...CLASSES.map((k) => ({ label: `${SECTOR_LABEL[k]} cap`, color: `var(--cls-${k})`, pts: tail.map((p) => p.cap?.[k] ?? e.capRate[k]) })),
          ]} toggle yFmt={(v) => `${+v.toFixed(2)}%`} xLabels={[monthLabel(tail[0].q), monthLabel(tail[tail.length - 1].q)]} xAt={(i) => monthLabel(tail[i]?.q ?? 0)} />
        </ChartBox>}
        <ChartBox title={<>Loan maturities by year, $M</>}>
      <svg className="mn-wall" width="100%" viewBox={`0 0 ${W} ${H + 16}`} preserveAspectRatio="xMinYMin meet" role="img" aria-label="Loan maturities by year">
        {book.wall.map((w, i) => {
          let y = H;
          const segs = (["you", "firms", "private"] as Who[]).map((k) => {
            const h = (w[k] / wallMax) * (H - 13);
            y -= h;
            return <rect key={k} x={i * bw + 3} y={y} width={bw - 6} height={h} className={`mn-w-${k}`}>
              <title>{`${START_YEAR + w.yr}: ${WHO_LABEL[k]} ${money(w[k])}`}</title>
            </rect>;
          });
          return (
            <g key={w.yr}>
              {segs}
              <text className="mt-ax-t" x={i * bw + bw / 2} y={H + 12} textAnchor="middle">{`’${String(START_YEAR + w.yr).slice(-2)}`}</text>
              <text className="mt-ax-t" x={i * bw + bw / 2} y={Math.max(9, y - 3)} textAnchor="middle">{((w.you + w.firms + w.private) / 1e6).toFixed(0)}</text>
            </g>
          );
        })}
      </svg>
      <div className="mt-key">
        {(["you", "firms", "private"] as Who[]).map((k) => (
          <span key={k} className="mn-leg"><span className={`mn-sw mn-w-${k}`} />{WHO_LABEL[k]}</span>
        ))}
        <span className="mn-leg">Total {money(book.termBal)}</span>
        {book.matured > 0 && <span className="mn-leg">{START_YEAR + book.wall[0].yr} includes {money(book.matured)} past due</span>}
        <button type="button" className="tb-link" onClick={openCapital}>Your debt</button>
      </div>
        </ChartBox>
        {credit.length >= 3 && <ChartBox title="Credit availability, 100% = normal">
          <LineChart height={112} bands={[{ at: 70, label: "tight" }]} series={[{ label: "credit", color: "var(--accent)", pts: credit.map((p) => (p.creditIdx ?? 0) * 100) }]}
            yFmt={(v) => `${v.toFixed(0)}%`} xLabels={[monthLabel(credit[0].q), monthLabel(credit[credit.length - 1].q)]} xAt={(i) => monthLabel(credit[i]?.q ?? 0)} />
        </ChartBox>}
        <ChartBox title="Loan rate">
          <Bars many wide="lender" rows={rows.filter((x) => x.rate !== null).sort((a, b) => a.rate! - b.rate!).map((x) => ({ label: <BankLink name={x.l.name} />, text: `${x.rate!.toFixed(2)}%`, tip: x.quote?.words, parts: [{ label: x.l.name, v: x.rate!, text: `${x.rate!.toFixed(2)}%`, fill: "solid" as const, tip: x.quote?.words }] }))} />
        </ChartBox>
        <ChartBox title={<>Max <Gloss term="LTV">LTV</Gloss></>}>
          <Bars many wide="lender" rows={rows.filter((x) => x.ltv !== null).map((x) => ({ label: <BankLink name={x.l.name} />, text: `${Math.round(x.ltv! * 100)}%`, parts: [{ label: x.l.name, v: x.ltv!, text: `${Math.round(x.ltv! * 100)}%`, fill: "solid" as const, tip: x.quote?.words }] }))} />
        </ChartBox>
        {cost.length >= 3 && <ChartBox title="Construction cost and OpEx, start = 100">
          <LineChart height={112} series={[{ label: "cost", color: "var(--accent)", pts: cost.map((p) => (p.costIdx ?? 0) / cost0 * 100) }]}
            yFmt={(v) => String(+v.toFixed(1))} xLabels={[monthLabel(cost[0].q), monthLabel(cost[cost.length - 1].q)]} xAt={(i) => monthLabel(cost[i]?.q ?? 0)} />
        </ChartBox>}
      </div>

      <Fold id="markets:money-all" title="All figures">
      <div className="tb-scroll"><table className="tb">
        <thead>
          <tr><th>Lender</th><th>Type</th><th>Terms</th><th className="n">Max <Gloss term="LTV">LTV</Gloss></th><th className="n">Rate</th><th className="n"><Gloss term="all-in rate">All-in</Gloss></th><th>Lender health</th><th className="n">Your 5-yr share</th><th className="n">You owe</th></tr>
        </thead>
        <tbody>
          {rows.map(({ l, quote, sp, open, rate, allIn, ltv, file }) => (
            <tr key={l.id} className={open ? "" : "mn-closed"}>
              <td><BankLink name={l.name} /></td>
              <td>{KIND_WORD[kindOf(l)] ?? l.kind}</td>
              <td>{quote?.words ?? ""}</td>
              <td className="n">{ltv !== null ? `${Math.round(ltv * 100)}%` : ""}</td>
              <td className="n">{rate !== null ? `${rate.toFixed(2)}%` : "Not lending"}</td>
              <td className="n">{allIn !== null ? `${allIn.toFixed(2)}%` : ""}</td>
              <td className={spClass[sp.word]}>{sp.word.charAt(0).toUpperCase() + sp.word.slice(1)}</td>
              <td className="n">{file && file.share >= 0.005 ? `${Math.round(file.share * 100)}%` : ""}</td>
              <td className="n">{owed.get(l.name) ? usd(owed.get(l.name)!) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <div className="mt-key">For a stabilized building, or a lot where marked land, at your own rate. Remaining balance is due at maturity.</div>
        <TheBanks />
      </Fold>
    </div>
  );
}

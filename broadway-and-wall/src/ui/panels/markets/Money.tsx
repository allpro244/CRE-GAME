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
 *                    debt.ts lenderRelOf
 *   Maturity wall    every term loan in the town's book by the year its balloon
 *                    falls due (BookLoan.maturityM), by borrower: you, firms,
 *                    private owners
 */
import { useStore } from "@/state/store";
import type { BuiltClass, GameState } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { shortIndexOf } from "@/iface/gen/market";
import { SECTOR_LABEL } from "@/shared/market";
import { stayingPower } from "@/iface/gen/lenders";
import { bankRatePct } from "@/iface/gen/pricing";
import { statedLtv, onIncome, productSpread, relDiscount, lenderRelOf } from "@/iface/gen/debt";
import { PRODUCTS } from "@/shared/debt";
import { cityLoanBook } from "@/iface/gen/loanbook";
import { LineChart } from "@/ui/Chart";
import { derive } from "@/ui/derive";
import { loanWords } from "@/ui/panels/purchaseTerms";
import { BankLink } from "@/ui/panels/BankProfile";
import { Gloss } from "@/ui/Glossary";
import "./today.css";
import { useNativeReads } from "@/state/nativeReads";

const CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];
const money = (v: number) => (Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`);
const bps = (d: number) => `${d >= 0 ? "+" : "−"}${Math.abs(d * 100).toFixed(0)} bps`;
const WALL_Y = 10;
const KIND_WORD: Record<string, string> = { bank: "Bank", life: "Insurer", conduit: "CMBS", fund: "Debt fund", agency: "Agency" };
/** The engine files the agency lender with the insurers (its LENDER_KIND, which its rules read); on the page it goes by its trade. */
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

  const rows = (game.lenders ?? []).map((l) => {
    const p = PRODUCTS.find((x) => x.lender === l.name && !x.mezz && onIncome(x)) ?? PRODUCTS.find((x) => x.lender === l.name && !x.mezz);
    const sp = stayingPower(game, l);
    const open = sp.word !== "closed" && l.failedM === undefined;
    const rate = p && open ? bankRatePct(p.floating ? shortIndexOf(e) : e.indexRate, productSpread(game, p), { rel: relDiscount(game, p) }) : null;
    const ltv = p && open ? statedLtv(game, p).ltv : null;
    return { l, p, sp, open, rate, ltv, rel: lenderRelOf(game, l.name) };
  }).sort((a, b) => (a.rate ?? 99) - (b.rate ?? 99));
  const relWord = (r: number) => (r >= 80 ? "Strong" : r >= 55 ? "Good" : r >= 30 ? "Known" : "New");
  const spClass: Record<string, string> = { stretched: "warn", "at risk": "neg" };

  const share = (v: number) => `${(book.bal > 0 ? v / book.bal * 100 : 0).toFixed(1)}%`;
  const wallMax = Math.max(1, ...book.wall.map((w) => w.you + w.firms + w.private));
  const W = 560, H = 120, bw = W / WALL_Y;

  return (
    <div className="mn">
      <table className="tb">
        <thead><tr><th>Rates and debt</th><th /><th className="n">Change, 1 yr</th></tr></thead>
        <tbody>
          <tr><td><Gloss term="base rate">Base rate</Gloss></td><td className="n">{e.indexRate.toFixed(2)}%</td><td className="n">{ago ? bps(e.indexRate - ago.indexRate) : ""}</td></tr>
          {e.rateRegime !== undefined && <tr><td>Long run base rate</td><td className="n">{e.rateRegime.toFixed(2)}%</td><td /></tr>}
          <tr><td>Loans outstanding in the city, {book.n.toLocaleString()}</td><td className="n">{money(book.bal)}</td><td /></tr>
          <tr><td>In breach, still paying</td><td className="n">{share(book.watch)}</td><td /></tr>
          <tr><td>In default</td><td className={"n" + (book.bal > 0 && book.dflt / book.bal > 0.03 ? " neg" : "")}>{share(book.dflt)}</td><td /></tr>
          <tr><td>Forced sales, 12 mo</td><td className="n">{dist.length ? `${dist.length.toLocaleString()}, ${money(distVol)}` : "None"}</td><td /></tr>
        </tbody>
      </table>

      {tail.length > 8 && (
        <div className="mn-chart">
          <div className="tb-h">Cap rates and base rate</div>
          <LineChart height={150} series={[
            { label: "base rate", color: "#8a4b2a", pts: tail.map((p) => p.indexRate) },
            ...(tail.some((p) => p.rateRegime !== undefined) ? [{ label: "long-run rate", color: "#8b8370", dashed: true, pts: tail.map((p) => p.rateRegime ?? p.indexRate) }] : []),
            ...CLASSES.map((k) => ({ label: `${SECTOR_LABEL[k]} cap`, color: `var(--cls-${k})`, pts: tail.map((p) => p.cap?.[k] ?? e.capRate[k]) })),
          ]} toggle yFmt={(v) => `${v.toFixed(1)}%`} xLabels={[monthLabel(tail[0].q), monthLabel(tail[tail.length - 1].q)]} xAt={(i) => monthLabel(tail[i]?.q ?? 0)} />
        </div>
      )}

      <div className="tb-scroll"><table className="tb" style={{ marginTop: 16 }}>
        <thead>
          <tr><th>Lender</th><th>Type</th><th>Terms</th><th className="n">Max <Gloss term="LTV">LTV</Gloss></th><th className="n">Rate</th><th>Lender health</th><th>Relationship</th><th className="n">You owe</th></tr>
        </thead>
        <tbody>
          {rows.map(({ l, p, sp, open, rate, ltv, rel }) => (
            <tr key={l.id} className={open ? "" : "mn-closed"}>
              <td><BankLink name={l.name} /></td>
              <td>{KIND_WORD[kindOf(l)] ?? l.kind}</td>
              <td>{p ? `${loanWords(p)}${onIncome(p) ? "" : ", land"}${p.classes ? ", apartments only" : ""}` : ""}</td>
              <td className="n">{ltv !== null ? `${Math.round(ltv * 100)}%` : ""}</td>
              <td className="n">{rate !== null ? `${rate.toFixed(2)}%` : "Not lending"}</td>
              <td className={spClass[sp.word]}>{sp.word.charAt(0).toUpperCase() + sp.word.slice(1)}</td>
              <td>{relWord(rel)}</td>
              <td className="n">{l.yours > 0 ? money(l.yours) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <div className="mt-key">For a stabilized building, or a lot where marked land, with your relationship discount. Remaining balance is due at maturity.</div>

      <div className="tb-h mn-h">Loan maturities by year, {money(book.termBal)} total</div>
      <svg className="mn-wall" width="100%" viewBox={`0 0 ${W} ${H + 16}`} preserveAspectRatio="xMinYMin meet" role="img" aria-label="Loan maturities by year">
        {book.wall.map((w, i) => {
          let y = H;
          const segs = (["you", "firms", "private"] as Who[]).map((k) => {
            const h = (w[k] / wallMax) * (H - 13);
            y -= h;
            return <rect key={k} x={i * bw + 4} y={y} width={bw - 8} height={h} className={`mn-w-${k}`}>
              <title>{`${START_YEAR + w.yr}: ${WHO_LABEL[k]} ${money(w[k])}`}</title>
            </rect>;
          });
          return (
            <g key={w.yr}>
              {segs}
              <text className="mt-ax-t" x={i * bw + bw / 2} y={H + 12} textAnchor="middle">{START_YEAR + w.yr}</text>
              <text className="mt-ax-t" x={i * bw + bw / 2} y={Math.max(9, y - 3)} textAnchor="middle">{money(w.you + w.firms + w.private)}</text>
            </g>
          );
        })}
      </svg>
      <div className="mt-key">
        {(["you", "firms", "private"] as Who[]).map((k) => (
          <span key={k} className="mn-leg"><span className={`mn-sw mn-w-${k}`} />{WHO_LABEL[k]}</span>
        ))}
        {book.matured > 0 && <span className="mn-leg">{START_YEAR + book.wall[0].yr} includes {money(book.matured)} past due</span>}
        <button type="button" className="tb-link" onClick={openCapital}>Your debt</button>
      </div>
    </div>
  );
}

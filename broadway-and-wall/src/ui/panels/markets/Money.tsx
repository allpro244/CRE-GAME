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
import { stayingPower, lenderBlurb } from "@/iface/gen/lenders";
import { bankRatePct } from "@/iface/gen/pricing";
import { statedLtv, onIncome, productSpread, relDiscount, lenderRelOf } from "@/iface/gen/debt";
import { PRODUCTS } from "@/shared/debt";
import { cityLoanBook } from "@/iface/gen/loanbook";
import { LineChart } from "@/ui/Chart";
import { derive } from "@/ui/derive";
import { BankLink } from "@/ui/panels/BankProfile";
import "./today.css";
import { useNativeReads } from "@/state/nativeReads";

const CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];
const money = (v: number) => (Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`);
const bp = (d: number) => `${d >= 0 ? "+" : "−"}${Math.abs(Math.round(d * 100))} bp`;
const WALL_Y = 10;
const KIND_WORD: Record<string, string> = { bank: "Bank", life: "Life co.", conduit: "CMBS conduit", fund: "Debt fund" };
type Who = "you" | "firms" | "private";
const WHO_LABEL: Record<Who, string> = { you: "Yours", firms: "Firms", private: "Private owners" };

/** The town's book: totals, and the term loans by balloon year and borrower. */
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
  const relWord = (r: number) => (r >= 80 ? "strong" : r >= 55 ? "good" : r >= 30 ? "known" : "new");
  const spClass: Record<string, string> = { solid: "mt-good", stretched: "mn-watch", "at risk": "neg", closed: "dim" };

  const wallMax = Math.max(1, ...book.wall.map((w) => w.you + w.firms + w.private));
  const W = 560, H = 120, bw = W / WALL_Y;

  return (
    <div className="mn">
      <div className="mq-figs mn-figs">
        <Fig k="Base rate" v={`${e.indexRate.toFixed(2)}%`} sub={ago ? `${bp(e.indexRate - ago.indexRate)} Y/Y` : undefined} />
        {e.rateRegime !== undefined && <Fig k="Long-run rate" v={`${e.rateRegime.toFixed(2)}%`} />}
        <Fig k="Town loan book" v={money(book.bal)} sub={`${book.n.toLocaleString()} loans`} title="Every named loan in town: mortgages, mezzanine, construction loans and credit lines." />
        <Fig k="Watch list" v={`${(book.bal > 0 ? book.watch / book.bal * 100 : 0).toFixed(1)}%`} sub="of balance" title="Performing loans on the watch list: covenant breach, cash sweep." />
        <Fig k="Delinquent" v={`${(book.bal > 0 ? book.dflt / book.bal * 100 : 0).toFixed(1)}%`} sub="of balance" bad={book.bal > 0 && book.dflt / book.bal > 0.03}
          title="Non-performing, or matured without refinancing." />
        <Fig k="Distressed sales, last 12 mo" v={dist.length.toLocaleString()} sub={dist.length ? money(distVol) : undefined} title="Sales by a receiver or lender, or forced by default." />
      </div>

      {tail.length > 8 && (
        <div className="mn-chart">
          <div className="mt-k">Cap rates vs. base rate</div>
          <LineChart height={150} series={[
            { label: "base rate", color: "#8a4b2a", pts: tail.map((p) => p.indexRate) },
            ...(tail.some((p) => p.rateRegime !== undefined) ? [{ label: "long-run rate", color: "#8b8370", dashed: true, pts: tail.map((p) => p.rateRegime ?? p.indexRate) }] : []),
            ...CLASSES.map((k) => ({ label: `${SECTOR_LABEL[k]} cap`, color: `var(--cls-${k})`, pts: tail.map((p) => p.cap?.[k] ?? e.capRate[k]) })),
          ]} toggle yFmt={(v) => `${v.toFixed(1)}%`} xLabels={[monthLabel(tail[0].q), monthLabel(tail[tail.length - 1].q)]} xAt={(i) => monthLabel(tail[i]?.q ?? 0)} />
        </div>
      )}

      <div className="mt-k mn-h">Lending</div>
      <table className="mt-table mn-table">
        <thead>
          <tr>
            <th>Lender</th><th>Type</th><th>Term</th><th className="num">Max LTV</th><th className="num">Rate</th><th>Stability</th><th>Relationship</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ l, p, sp, open, rate, ltv, rel }) => (
            <tr key={l.id} className={open ? "" : "mn-closed"} title={lenderBlurb(l.name)}>
              <th scope="row" className="mt-cls"><BankLink name={l.name} /></th>
              <td className="dim">{KIND_WORD[l.kind] ?? l.kind}</td>
              <td className="dim">{p ? `${Math.round(p.termM / 12)} yr${p.floating ? " floating" : " fixed"}${p.amortYears > 0 ? ` · ${p.amortYears}-yr am.` : " · IO"}` : "—"}</td>
              <td className="num">{ltv !== null ? `${Math.round(ltv * 100)}%` : "—"}</td>
              <td className="num">{rate !== null ? `${rate.toFixed(2)}%` : "not quoting"}</td>
              <td className={spClass[sp.word] ?? ""} title={sp.why}>{sp.word}</td>
              <td className="dim">{relWord(rel)}{l.yours > 0 ? ` · ${money(l.yours)} owed` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-key">Stabilized permanent loan, today's quote before relationship pricing; sorted by rate.</div>

      <div className="mt-k mn-h" title="Term loans by the year the balloon falls due. Matured loans still outstanding are in the first bar.">
        Maturities · {money(book.termBal)} of term debt
      </div>
      <svg className="mn-wall" width="100%" viewBox={`0 0 ${W} ${H + 16}`} preserveAspectRatio="xMinYMin meet" role="img" aria-label="Term loan maturities by year">
        {book.wall.map((w, i) => {
          let y = H;
          const segs = (["you", "firms", "private"] as Who[]).map((k) => {
            const h = (w[k] / wallMax) * (H - 8);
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
        {book.matured > 0 && <span> · {money(book.matured)} past maturity, in {START_YEAR + book.wall[0].yr}</span>}
        <span> · <a className="lnk" onClick={openCapital}>Your debt →</a></span>
      </div>
    </div>
  );
}

function Fig({ k, v, sub, title, bad }: { k: string; v: string; sub?: string; title?: string; bad?: boolean }) {
  return (
    <div className="mq-fig" title={title}>
      <span className="mt-k">{k}</span>
      <span className={"mq-v" + (bad ? " mn-watch" : "")}>{v}</span>
      {sub !== undefined && <span className="mq-sub">{sub}</span>}
    </div>
  );
}

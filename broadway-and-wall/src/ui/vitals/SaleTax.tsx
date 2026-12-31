/**
 * THE TAX ON WHAT YOU SOLD, ON THE BAR (owner, 2026-12-31: "whenever you sell a building and will have to pay tax or 1031 ... show
 * up what that looks like and the timeline of it"). A tile while a sale's tax is still open: what is owed and when. Its card
 * draws each sale's timeline: sold, today, the last month to buy, and the month the tax is taken. Every figure is the
 * engine's own (exchangeTaxAtRisk, saleExchangeLadder).
 */
import { useEffect, useRef, useState } from "react";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { exchangeTaxAtRisk, saleClosesIntoExchange, saleExchangeLadder, saleProceedsToSeller } from "@/iface/gen/actions";
import { useNativeReads } from "@/state/nativeReads";
import { useStore } from "@/state/store";
import { Facts } from "@/ui/Facts";
import { Gloss } from "@/ui/Glossary";
import { usd } from "@/ui/format";
import "./saletax.css";

/** Months to buy a replacement (tables.rs EXCHANGE_WINDOW_M). */
const WINDOW_M = 6;

interface Bill {
  what: string;
  /** what is owed if nothing more is bought, and the month it is taken */
  tax: number; taxM: number;
  /** signed and not closed: the closing month is still ahead */
  signed: boolean;
  soldM: number;
  /** a 1031 is open, or opens at the closing */
  swap?: { byM: number; left: number; bought: number; /** the first of it that saves nothing */ dead: number };
}

function billsOf(g: GameState, parcels: ParcelTable): Bill[] {
  const out: Bill[] = [];
  for (const ex of g.exchanges ?? []) {
    const bought = ex.replaced ?? 0;
    out.push({ what: ex.what || "Sale", tax: exchangeTaxAtRisk(ex), taxM: ex.deadlineM + 1, signed: false, soldM: ex.deadlineM - WINDOW_M,
      swap: { byM: ex.deadlineM, left: Math.max(0, ex.minPrice - bought), bought, dead: Math.max(0, ex.minPrice - Math.max(0, ex.rolledGain) - bought) } });
  }
  for (const h of Object.values(g.holdings)) {
    const o = h.sale?.offer;
    if (!o?.contract || o.pkg) continue;
    const tax = saleProceedsToSeller(g, parcels, h, o.price).tax;
    if (!(tax >= 1)) continue;
    const L = saleClosesIntoExchange(g, h, tax) ? saleExchangeLadder(g, parcels, h, o.price) : null, byM = o.expiresM + WINDOW_M;
    out.push({ what: parcels[h.bbl]?.address ?? h.bbl, tax, taxM: L ? byM + 1 : o.expiresM, signed: true, soldM: o.expiresM,
      swap: L ? { byM, left: L.minPrice, bought: 0, dead: Math.max(0, L.minPrice - L.gain) } : undefined });
  }
  return out.filter((b) => b.tax >= 1).sort((a, b) => a.taxM - b.taxM);
}

const inM = (m: number) => (m <= 0 ? "this month" : `in ${m} mo`);

/** Its dates in order, each under its own dot. Today joins the date it falls on, or stands between two. */
function Timeline({ b, now }: { b: Bill; now: number }) {
  const stops: { m: number; k: string; tone: string }[] = [
    { m: b.soldM, k: b.signed ? "Closes" : "Sold", tone: "" },
    ...(b.swap ? [{ m: b.swap.byM, k: "Last month to buy", tone: "warn" }] : []),
    { m: b.taxM, k: "Tax due", tone: "neg" },
  ];
  const on = stops.find((x) => x.m === now);
  if (on) on.k += ", today"; else stops.push({ m: now, k: "Today", tone: "now" });
  stops.sort((x, y) => x.m - y.m);
  return (
    <ol className="stx-stops">
      {stops.map(({ m, k, tone }) => <li key={k} className={tone + (m < now ? " past" : "")}><b>{monthLabel(m)}</b><span>{k}</span></li>)}
    </ol>
  );
}

export default function SaleTax() {
  const reads = useNativeReads();
  const game = useStore((s) => s.game), parcels = useStore((s) => s.parcels), page = useStore((s) => s.page);
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(12);
  const ref = useRef<HTMLDivElement>(null);
  void reads;
  useEffect(() => { setOpen(false); }, [page]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopImmediatePropagation(); setOpen(false); } };
    window.addEventListener("mousedown", down);
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("mousedown", down); window.removeEventListener("keydown", key, true); };
  }, [open]);
  if (!game || !parcels || game.spectator || game.gameOver) return null;
  const bills = billsOf(game, parcels);
  if (!bills.length) return null;
  const next = bills[0], all = bills.reduce((a, b) => a + b.tax, 0), now = game.month;
  return (
    <div className="open-items" ref={ref}>
      <button type="button" className="tstat tstat-keep tstat-btn" style={{ "--tw": "104px" } as React.CSSProperties} aria-expanded={open} aria-haspopup="dialog"
        title={`Tax on your sales. ${usd(next.tax)} due ${monthLabel(next.taxM)}.`}
        onClick={(e) => { setLeft(Math.max(12, Math.min(e.currentTarget.getBoundingClientRect().left, window.innerWidth - 460 - 12))); setOpen(!open); }}>
        <span className="tstat-label">Sale tax</span>
        <span className={"tstat-value mono" + (next.taxM - now <= 2 ? " neg" : "")}>{usd(next.tax)} {inM(next.taxM - now)}</span>
      </button>
      {open && (
        <div className="nw-pop open-items-pop stx" role="dialog" aria-label="Tax on your sales" style={{ left }}>
          <div className="stx-h"><b>Tax on your sales</b>{bills.length > 1 && <span>{usd(all)} in all</span>}</div>
          {bills.map((b, i) => (
            <section key={i}>
              <div className="stx-h"><b>{b.what}</b><span>{b.swap ? <Gloss term="1031 exchange">1031 exchange</Gloss> : "No 1031 on this sale"}</span></div>
              <Timeline b={b} now={now} />
              <Facts rows={b.swap ? [
                [`Buy by ${monthLabel(b.swap.byM)} to owe nothing`, <b key="l">{usd(b.swap.left)}</b>],
                b.swap.bought > 0 && ["Bought so far", usd(b.swap.bought)],
                b.swap.dead > 0 && ["Tax only falls once you buy more than", usd(b.swap.dead)],
                [`Tax in ${monthLabel(b.taxM)} if you buy nothing${b.swap.bought > 0 ? " more" : ""}`, <b key="t">{usd(b.tax)}</b>, "neg"],
              ] : [[`Tax at closing, ${monthLabel(b.taxM)}`, <b key="t">{usd(b.tax)}</b>, "neg"]]} />
            </section>
          ))}
          {bills.some((b) => b.swap) && <>
            <div className="stx-say">Any purchase in time counts at its full price, loan included. The tax you put off comes back when you sell what you bought.</div>
            <button type="button" className="btn btn-sm btn-buy" onClick={() => { setOpen(false); useStore.getState().setPage("market"); }}>Find a building to buy</button>
          </>}
        </div>
      )}
    </div>
  );
}

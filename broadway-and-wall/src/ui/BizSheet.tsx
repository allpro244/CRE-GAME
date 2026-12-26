// A BUSINESS'S PAGE, WITH ITS BOOKS (ONE_ECONOMY_PLAN step 9a). Opened from
// any tenant name (BizLink): the income statement by buyer, the balance
// sheet, twelve months of sales, and the "Why?" behind its latest move.
// Numbers first. The books are economy.ts's own (firmBooks), read, never
// written. Lines are last month's, shown a year at that rate.
import { useEffect } from "react";
import { useStore } from "@/state/store";
import { firmBooks, firmLinks } from "@/iface/gen/economy";
import { monthLabel } from "@/shared/types";
import { CREDIT_LABEL } from "@/shared/types";
import { INDUSTRY_INDEX } from "@/shared/industries";
import { usd, sf, pctSigned } from "@/ui/format";
import { Facts } from "@/ui/Facts";
import { WhyButton } from "@/ui/WhyChain";
import { bizPlaces, bizRevHist, bizWhy, supplyChain } from "@/ui/econView";
import "./biz.css";
import { useNativeReads } from "@/state/nativeReads";

/** A tiny line, no axes: the shape of the last twelve months. */
export function Spark({ pts, w = 120, h = 28 }: { pts: number[]; w?: number; h?: number }) {
  if (pts.length < 2) return null;
  const lo = Math.min(...pts), hi = Math.max(...pts), span = hi - lo || Math.abs(hi) || 1;
  const xy = pts.map((v, i) => `${(i / (pts.length - 1)) * (w - 4) + 2},${h - 2 - ((v - lo) / span) * (h - 4)}`);
  const up = pts[pts.length - 1] >= pts[0];
  return (
    <svg className="biz-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <polyline points={xy.join(" ")} fill="none" stroke={up ? "var(--pos)" : "var(--neg)"} strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

/** Open Markets → Industries on one industry's supply chain. */
export function goIndustry(id: string | null) {
  useStore.getState().openIndustry(id);
}

/** A tenant's name that opens its business page, when it has books; plain text otherwise. */
export function BizLink({ t }: { t: { name: string; fid?: number } }) {
  if (t.fid === undefined) return <>{t.name}</>;
  return (
    <button type="button" className="biz-link"
      onClick={(e) => { e.stopPropagation(); useStore.getState().openBiz(t.fid!); }}>
      {t.name}
    </button>
  );
}

const yr = (v: number) => usd(v * 12);
/** A figure as a share of sales, in whole percent. */
const minus = (t: string) => t.replace("-", "−");
const share = (v: number, of: number) => minus(`${(v / (of || 1) * 100).toFixed(0)}%`);

export function BizSheet() {
  useNativeReads();
  const fid = useStore((s) => s.bizFocus);
  // over a letter its links to other pages are plain text: they would open behind the letter
  const over = useStore((s) => s.bizOver);
  const game = useStore((s) => s.game);
  const parcels = useStore((s) => s.parcels);
  const close = () => useStore.getState().openBiz(null);
  useEffect(() => {
    if (fid === null) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [fid]);
  if (fid === null || !game) return null;
  const place = bizPlaces(game).get(fid);
  const b = firmBooks(game, fid);
  const name = place?.t.name ?? "Business";
  const hist = bizRevHist(game, fid);
  const w = place ? bizWhy(game, place.t.name) : null;
  const nextAddr = place?.next ? parcels?.[place.next.bbl]?.address ?? place.next.bbl : null;
  const addr = place?.bbl ? parcels?.[place.bbl]?.address ?? place.bbl : null;
  const profit = b ? b.ebitda - b.interest - b.incomeTax : 0;
  const sc = b ? supplyChain(game, INDUSTRY_INDEX[b.industry as keyof typeof INDUSTRY_INDEX]) : null;
  const topBuyers = sc ? sc.sells.filter((f) => f.ind).slice(0, 3) : [];
  const buyerRows: [string, number][] = b ? [
    ["Households", b.revenueBy.households],
    ["Businesses", b.revenueBy.firms],
    ["City and state", b.revenueBy.government],
    ["Construction", b.revenueBy.construction],
    ["Exports", b.revenueBy.exports],
  ] : [];
  const chg = hist.length >= 2 && hist[0] > 0 ? hist[hist.length - 1] / hist[0] - 1 : null;
  const links = firmLinks(game, fid);
  return (
    <div className={"biz-backdrop" + (over ? " biz-over" : "")} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="biz-sheet" role="dialog" aria-label={`${name} books`}>
        <div className="biz-head">
          <div>
            <div className="biz-kicker">{place?.own ? "Your tenant" : place?.looking ? "Looking for space" : "Business"}</div>
            <div className="biz-title">{name}</div>
            {b && (
              <div className="biz-sub">
                {over ? b.label : <button type="button" className="biz-link" onClick={() => goIndustry(b.industry)}>{b.label}</button>}
                {", "}{Math.round(b.heads).toLocaleString()} {Math.round(b.heads) === 1 ? "job" : "jobs"}{place && `, credit ${CREDIT_LABEL[place.t.credit]}`}
              </div>
            )}
            {place && (
              <div className="biz-sub">
                {addr && place.bbl && !over
                  ? <button type="button" className="biz-link" onClick={() => { close(); useStore.getState().focus(place.bbl!, true); }}>{addr}</button>
                  : addr ?? "No space"}
                {!place.looking && place.bbl && `, ${sf(place.t.sf)}, $${place.t.rentPsf.toFixed(2)}/sf, expires ${monthLabel(place.t.endM)}`}
                {place.next && `. Signed for ${nextAddr}, opens ${monthLabel(place.next.m)}`}
              </div>
            )}
          </div>
          <button className="panel-close" aria-label="Close" onClick={close}>×</button>
        </div>

        {!b && <div className="hint">Financials available next month.</div>}
        {b && (
          <>
            {hist.length >= 2 && (
              <div className="biz-trend"><Spark pts={hist} /><span className="biz-lab">Sales, {hist.length} mo{chg === null ? "" : ` ${pctSigned(chg)}`}</span></div>
            )}

            {w && (
              <div className="biz-why">
                {monthLabel(w.m)}: {w.t.replace(/ · heads \d+ → (\d+)$/, ", $1 left")}<WhyButton id={w.id} />
              </div>
            )}

            <div className="biz-cols">
              <table className="tb">
                <thead><tr><th>Income statement, annualized</th><th className="n">Amount</th><th className="n">Of sales</th></tr></thead>
                <tbody>
                  <tr><td><b>Sales</b></td><td className="n"><b>{yr(b.revenue)}</b></td><td className="n">100%</td></tr>
                  {buyerRows.filter(([, v]) => v > 0.5).map(([k, v]) => (
                    <tr key={k}><td className="i">{k}</td><td className="n">{yr(v)}</td><td className="n">{share(v, b.revenue)}</td></tr>
                  ))}
                  {([["Wages", b.wages], ["Materials and services", b.inputs], ["Rent", b.rent], ["Production tax", b.prodTax]] as [string, number][]).map(([k, v]) => (
                    <tr key={k}><td>{k}</td><td className="n">{yr(-v)}</td><td className="n">{share(v, b.revenue)}</td></tr>
                  ))}
                  <tr><td><b>EBITDA</b></td><td className={"n" + (b.ebitda < 0 ? " neg" : "")}><b>{yr(b.ebitda)}</b></td><td className="n">{minus((b.margin * 100).toFixed(1))}%</td></tr>
                  {([["Interest", b.interest], ["Income tax", b.incomeTax]] as [string, number][]).map(([k, v]) => (
                    <tr key={k}><td>{k}</td><td className="n">{yr(-v)}</td><td className="n">{share(v, b.revenue)}</td></tr>
                  ))}
                  <tr><td><b>Net income</b></td><td className={"n" + (profit < 0 ? " neg" : "")}><b>{yr(profit)}</b></td><td className="n">{share(profit, b.revenue)}</td></tr>
                  {b.payout > 0 && <tr><td className="i">Distributions</td><td className="n">{yr(b.payout)}</td><td /></tr>}
                </tbody>
              </table>
              <div className="tb-group">
                <Facts head={["Balance sheet"]} rows={[
                  ["Cash", usd(b.cash)],
                  ["Debt", usd(b.debt)],
                  [<b key="n">Net worth</b>, <b key="v">{usd(b.equity)}</b>, b.equity < 0 ? "neg" : ""],
                  ["Cash, in months of costs", (b.cash / Math.max(1, b.wages + b.inputs + b.rent)).toFixed(1)],
                  ["Debt / EBITDA", b.ebitda > 0 ? `${(b.debt / (b.ebitda * 12)).toFixed(1)}x` : ""],
                ]} />
                {links.customers.length > 0 && (
                  <table className="tb">
                    <thead><tr><th>Top customers</th><th className="n">Per year</th><th className="n">Of sales</th></tr></thead>
                    <tbody>
                      {links.customers.slice(0, 5).map((c) => (
                        <tr key={c.fid}><td><BizLink t={{ name: c.name, fid: c.fid }} /></td><td className="n">{yr(c.flow)}</td><td className="n">{(c.share * 100).toFixed(0)}%</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {links.suppliers.length > 0 && (
                  <table className="tb">
                    <thead><tr><th>Top suppliers</th><th className="n">Per year</th><th>Industry</th></tr></thead>
                    <tbody>
                      {links.suppliers.slice(0, 5).map((c) => (
                        <tr key={c.fid}><td><BizLink t={{ name: c.name, fid: c.fid }} /></td><td className="n">{yr(c.flow)}</td><td>{c.industry}</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {topBuyers.length > 0 && (
                  <div className="hint">
                    Industry&rsquo;s main buyers:{" "}
                    {topBuyers.map((f, i) => (
                      <span key={f.key}>{i > 0 && ", "}
                        {over ? f.label : <button type="button" className="biz-link" onClick={() => goIndustry(f.ind!)}>{f.label}</button>}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

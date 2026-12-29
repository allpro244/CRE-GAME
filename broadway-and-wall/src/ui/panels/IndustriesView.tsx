// THE INDUSTRIES AND WHO BUYS FROM WHOM (ONE_ECONOMY_PLAN step 9a).
//
// Markets → Industries: every industry in the town's firm books (economy.ts),
// grouped into about twenty tenant types (industries.ts `type`; open a type to
// see its industries) — jobs, sales a year, the share sold out of town, margin,
// the last twelve months, its firms and yours. Pick one and its supply chain
// opens below: what it buys and from whom, what it sells and to whom, in
// dollars from the IO table on last month's output, with your tenants in it.
// Numbers first. Reads only.
import { WhyButton } from "@/ui/WhyChain";
import { industryWhy } from "@/ui/whyLinks";
import { whyLatest } from "@/iface/gen/why";
import { useEffect, useRef, useState } from "react";
import { useStore } from "@/state/store";
import { economyByIndustry } from "@/iface/gen/economy";
import { INDUSTRIES, INDUSTRY_IDS, INDUSTRY_INDEX, TENANT_TYPES, NAT_TREND, type IndustryId } from "@/shared/industries";
import type { Holding } from "@/shared/engineTypes";
import { useSort } from "@/ui/kit/sort";
import { ColumnsMenu, useColumns, type Choice } from "@/ui/kit/Columns";
import { usd, sf, pctSigned } from "@/ui/format";
import { BizLink, Spark, goIndustry } from "@/ui/BizSheet";
import {
  bizPlaces, industryFirms, industryTrend, rentExposure, shortInd, supplyChain, yourTenantsByIndustry, type Flow,
} from "@/ui/econView";
import "@/ui/biz.css";
import { useNativeReads } from "@/state/nativeReads";

const k = (v: number) => (v >= 1e4 ? `${Math.round(v / 1000)}k` : Math.round(v).toLocaleString());

/** What the table always has is its industry, jobs, sales and yours in it; these can be put away. */
const COLS: Choice[] = [{ id: "ex", label: "Exported", off: true }, { id: "margin", label: "Margin", off: true }, { id: "firms", label: "Firms", off: true }];

/** The last pick brought into view, so coming back to the page stays where it was. */
let lastPick = 0;

export function Industries() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const focus = useStore((s) => s.industryFocus) as IndustryId | null;
  const picks = useStore((s) => s.industryPicks);
  const open = goIndustry;
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const { by, th } = useSort("jobs");
  const cols = useColumns("industries", COLS);
  // the industry opens below a table two screens tall: bring it into view when one is picked
  const chain = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus && picks !== lastPick) chain.current?.scrollIntoView({ block: "start" });
    lastPick = picks;
  }, [focus, picks]);
  const rows = economyByIndustry(game);
  if (!rows) {
    return <div>Industry data starts next month.</div>;
  }
  const yours = yourTenantsByIndustry(game);
  // heads are the jobs firms want; econ.jobs is the ones with someone in them (econ.rs jobVac)
  const jobs = rows.reduce((a, r) => a + r.heads, 0);
  const out = rows.reduce((a, r) => a + r.output, 0);
  const ex = rows.reduce((a, r) => a + r.exports, 0);
  const firms = rows.reduce((a, r) => a + r.firms, 0);
  return (
    <div>
      <TownTrades rows={rows} />
      <div className="controls-row"><span className="controls-end"><ColumnsMenu of={cols} /></span></div>
      <div className="tb-scroll"><table className="tb">
        <thead>
          <tr>
            {th("name", "Industry", true)}{th("jobs", "Jobs")}{th("sales", "Sales, a year")}{cols.has("ex") && th("ex", "Exported")}
            {cols.has("margin") && th("margin", "Margin")}{th("chg", "Sales, 12 mo", true)}{cols.has("firms") && th("firms", "Firms")}{th("yours", "Your tenants")}{th("sf", "Leased")}
          </tr>
        </thead>
        <tbody>
          {by(TENANT_TYPES.flatMap((g) => {
            const mine = rows.filter((r) => INDUSTRIES[r.id].type === g && (r.heads > 0 || r.output > 0));
            if (!mine.length) return [];
            const tOut = mine.reduce((a, r) => a + r.output, 0), tEx = mine.reduce((a, r) => a + r.exports, 0);
            const tYours = mine.reduce((a, r) => { const y = yours.get(r.id); return y ? { firms: a.firms + y.firms, sf: a.sf + y.sf } : a; }, { firms: 0, sf: 0 });
            const isOpen = !!shown[g] || mine.some((r) => r.id === focus);
            // the type's own margin (sales-weighted) and its sales over the year: every row reads in full
            const okM = mine.filter((r) => Number.isFinite(r.margin));
            const tOutM = okM.reduce((a, r) => a + r.output, 0);
            const tMargin = tOutM > 0 ? okM.reduce((a, r) => a + r.margin * r.output, 0) / tOutM : NaN;
            const trs = mine.map((r) => industryTrend(game, INDUSTRY_INDEX[r.id]).x);
            const tX = (trs[0] ?? []).map((_, m) => trs.reduce((a, x) => a + (x[m] ?? 0), 0));
            const tChg = tX.length >= 2 && tX[0] > 0 ? tX[tX.length - 1] / tX[0] - 1 : null;
            const n = (f: (r: (typeof mine)[number]) => number) => mine.reduce((a, r) => a + f(r), 0);
            const on: Record<string, number | string | null> = {
              name: g, jobs: n((r) => r.heads), sales: tOut, ex: tEx / (tOut || 1), margin: Number.isFinite(tMargin) ? tMargin : null, chg: tChg,
              firms: n((r) => r.firms), yours: tYours.firms || null, sf: tYours.sf || null,
            };
            return [{ on, trs: [
            <tr key={`g-${g}`} className="ind-row" onClick={() => { if (isOpen && mine.some((r) => r.id === focus)) open(null); setShown({ ...shown, [g]: !isOpen }); }}>
              <td><button type="button" className="tb-link" aria-expanded={isOpen}>{g}{mine.length > 1 ? `, ${mine.length}` : ""}</button></td>
              <td className="n">{k(mine.reduce((a, r) => a + r.heads, 0))}</td>
              <td className="n">{usd(tOut * 12)}</td>
              {cols.has("ex") && <td className="n">{(tEx / (tOut || 1) * 100).toFixed(0)}%</td>}
              {cols.has("margin") && <td className={"n" + (tMargin < 0 ? " neg" : "")}>{Number.isFinite(tMargin) ? (tMargin * 100).toFixed(1) + "%" : ""}</td>}
              <td>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <Spark pts={tX} w={64} h={16} />
                  <span className={"mono" + (tChg !== null && tChg < 0 ? " neg" : "")} style={{ fontSize: "var(--fs-small)" }}>{tChg === null ? "" : pctSigned(tChg)}</span>
                </span>
              </td>
              {cols.has("firms") && <td className="n">{mine.reduce((a, r) => a + r.firms, 0).toLocaleString("en-US")}</td>}
              <td className="n">{tYours.firms || ""}</td>
              <td className="n">{tYours.firms ? sf(tYours.sf) : ""}</td>
            </tr>,
            ...(!isOpen ? [] : mine.sort((a, b) => b.heads - a.heads).map((r) => {
              const tr = industryTrend(game, INDUSTRY_INDEX[r.id]);
              const chg = tr.x.length >= 2 && tr.x[0] > 0 ? tr.x[tr.x.length - 1] / tr.x[0] - 1 : null;
              const y = yours.get(r.id);
              return (
                <tr key={r.id} className={"ind-row" + (focus === r.id ? " on" : "")} onClick={() => open(focus === r.id ? null : r.id)}>
                  <td className="i"><button type="button" className="tb-link">{r.label}</button></td>
                  <td className="n">{k(r.heads)}</td>
                  <td className="n">{usd(r.output * 12)}</td>
                  {cols.has("ex") && <td className="n">{(r.exportShare * 100).toFixed(0)}%</td>}
                  {cols.has("margin") && <td className={"n" + (r.margin < 0 ? " neg" : "")}>{Number.isFinite(r.margin) ? (r.margin * 100).toFixed(1) + "%" : ""}</td>}
                  <td>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <Spark pts={tr.x} w={64} h={16} />
                      <span className={"mono" + (chg !== null && chg < 0 ? " neg" : "")} style={{ fontSize: "var(--fs-small)" }}>{chg === null ? "" : pctSigned(chg)}</span>
                    </span>
                  </td>
                  {cols.has("firms") && <td className="n">{r.firms.toLocaleString("en-US")}</td>}
                  <td className="n">{y?.firms ?? ""}</td>
                  <td className="n">{y ? sf(y.sf) : ""}</td>
                </tr>
              );
            })),
            ] }];
          }), (x, col) => x.on[col]).flatMap((x) => x.trs)}
        </tbody>
        <tfoot>
          <tr><td>Total{game.econ.jobs !== undefined ? `, ${k(game.econ.jobs)} jobs filled` : ""}</td><td className="n">{k(jobs)}</td><td className="n">{usd(out * 12)}</td>{cols.has("ex") && <td className="n">{(ex / (out || 1) * 100).toFixed(0)}%</td>}{cols.has("margin") && <td />}<td />{cols.has("firms") && <td className="n">{firms.toLocaleString()}</td>}<td /><td /></tr>
        </tfoot>
      </table></div>
      <div ref={chain} style={{ scrollMarginTop: 70 }}>{focus && INDUSTRY_IDS.includes(focus) && <SupplyChain id={focus} />}</div>
    </div>
  );
}

function FlowList({ flows, total, head, max = 8 }: { flows: Flow[]; total: number; head: string; max?: number }) {
  useNativeReads();
  const open = goIndustry;
  const local = flows.some((f) => f.local !== undefined);
  const rest = flows.slice(max).reduce((a, f) => a + f.v, 0);
  return (
    <table className="tb">
      <thead><tr><th>{head}</th>{local && <th className="n">Local</th>}<th className="n">Share</th><th className="n">A year</th></tr></thead>
      <tbody>
        {flows.slice(0, max).map((f) => (
          <tr key={f.key}>
            <td>{f.ind ? <button type="button" className="tb-link" onClick={() => open(f.ind!)}>{f.label}</button> : f.label}</td>
            {local && <td className="n">{f.local !== undefined && f.v > 0 ? `${(f.local / f.v * 100).toFixed(0)}%` : ""}</td>}
            <td className="n">{(f.v / (total || 1) * 100).toFixed(0)}%</td>
            <td className="n">{usd(f.v * 12)}</td>
          </tr>
        ))}
        {rest > 0 && <tr><td>{flows.length - max} more</td>{local && <td />}<td className="n">{(rest / (total || 1) * 100).toFixed(0)}%</td><td className="n">{usd(rest * 12)}</td></tr>}
      </tbody>
      <tfoot><tr><td>Total</td>{local && <td />}<td /><td className="n">{usd(total * 12)}</td></tr></tfoot>
    </table>
  );
}

function SupplyChain({ id }: { id: IndustryId }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const i = INDUSTRY_INDEX[id];
  const sc = supplyChain(game, i);
  if (!sc) return null;
  const y = yourTenantsByIndustry(game).get(id);
  const { named, offMap } = industryFirms(game, i);
  const places = bizPlaces(game);
  const buyTot = sc.buys.reduce((a, f) => a + f.v, 0);
  const sellTot = sc.sells.reduce((a, f) => a + f.v, 0);
  const yourFirms = named.filter((f) => places.get(f.fid)?.own);
  const shown = [...yourFirms, ...named.filter((f) => !places.get(f.fid)?.own)].slice(0, 10);
  return (
    <div className="page-section" style={{ marginTop: 16 }}>
      <div className="page-section-head">{INDUSTRIES[id].label}</div>
      {y && <div>Your tenants: {y.firms}, {sf(y.sf)}, {usd(y.rentYr)} rent a year</div>}
      <div className="ind-chain">
        <FlowList flows={sc.buys} total={buyTot} head="Buys from" />
        <FlowList flows={sc.sells} total={sellTot} head="Sells to" />
      </div>
      <table className="tb" style={{ marginTop: 16 }}>
        <thead><tr><th>Firm{shown.length < named.length ? `, top ${shown.length} of ${named.length}` : ""}</th><th className="n">Sales, a year</th><th className="n">Jobs</th><th className="n">Leased</th></tr></thead>
        <tbody>
          {shown.map((f) => {
            const p = places.get(f.fid);
            return (
              <tr key={f.fid}>
                <td>{p ? <BizLink t={p.t} /> : `Firm ${f.fid}`}{p?.own && ", your tenant"}</td>
                <td className="n">{usd(f.rev * 12)}</td>
                <td className="n">{Math.round(f.heads).toLocaleString()}</td>
                <td className="n">{p?.looking ? "Seeking space" : p?.next && !p.bbl ? "Signed, not in yet" : p ? sf(p.t.sf) : ""}</td>
              </tr>
            );
          })}
          {offMap > 0 && <tr><td colSpan={4}>{offMap} more outside the map</td></tr>}
          {!shown.length && !offMap && <tr><td colSpan={4}>None</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/**
 * ONE LINE ON A PLAYER'S BUILDING: its rent by tenant industry, and whose
 * spending that rent rests on (§6e forward look) — "38% of rent rests on
 * households · 12% on Machinery".
 */
export function RentExposure({ holding }: { holding: Holding }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const ex = rentExposure(game, holding);
  if (!ex || !ex.byInd.length) return null;
  const open = goIndustry;
  const ind = ex.byInd.slice(0, 3);
  const buyers = ex.byBuyer.slice(0, 3);
  return (
    <div className="rent-exposure">
      <table className="tb">
        <thead><tr><th>Rent by tenant industry</th><th className="n">Share</th></tr></thead>
        <tbody>
          {ind.map((f) => (
            <tr key={f.key}>
              <td><button type="button" className="tb-link" onClick={() => open(f.key)}>{shortInd(f.key as IndustryId)}</button> <WhyButton id={industryWhy(game, f.key)} /></td>
              <td className="n">{(f.v * 100).toFixed(0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="tb">
        <thead><tr><th>Who those tenants sell to</th><th className="n">Share</th></tr></thead>
        <tbody>
          {buyers.map((f) => (
            <tr key={f.key}>
              <td>{f.ind ? <button type="button" className="tb-link" onClick={() => open(f.key)}>{shortInd(f.ind)}</button> : f.label.charAt(0).toUpperCase() + f.label.slice(1)} <WhyButton id={f.ind ? industryWhy(game, f.ind) : whyLatest(game, "town", 3)} /></td>
              <td className="n">{(f.v * 100).toFixed(0)}%</td>
            </tr>
          ))}
          {ex.covered < ex.rentYr * 0.995 && <tr><td>Rent with sales data</td><td className="n">{((ex.covered / (ex.rentYr || 1)) * 100).toFixed(0)}%</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/** Which buildings an industry's people work in. */
const FILLS: Record<string, string> = {
  office: "Offices", retail: "Retail", "industrial-mfg": "Factories", "industrial-warehouse": "Warehouses", special: "Special purpose",
};

/**
 * WHAT THIS TOWN DOES (owner, 2026-11-12: "a page that explains the town's
 * trades and industries"). The industries the town is known for — its share of
 * each against the nation's (econ.townLQ, the location quotient the city was
 * founded with) — what each employs here, the national trend it rides, and the
 * buildings its people fill. That last column is the link to the rents: a town
 * long on a shrinking industry is a town whose factories, offices or shops
 * that industry fills will empty with it.
 */
function TownTrades({ rows }: { rows: NonNullable<ReturnType<typeof economyByIndustry>> }) {
  const game = useStore((s) => s.game)!;
  const lq = game.econ.townLQ;
  if (!lq) return null;
  const heads = new Map(rows.map((r) => [r.id, r.heads]));
  const top = INDUSTRY_IDS.map((id, i) => ({ id, lq: lq[i] ?? 1, jobs: heads.get(id) ?? 0 }))
    .filter((r) => r.lq >= 1.5 && r.jobs > 0)
    .sort((a, b) => b.lq - a.lq)
    .slice(0, 8);
  if (!top.length) return null;
  return (
    <table className="tb" style={{ marginBottom: 16 }}>
      <thead>
        <tr><th>Specialty industries</th><th className="n">Job share vs US</th><th className="n">Jobs</th><th className="n">US job growth, a year, 1990 to 2019</th><th>Space</th></tr>
      </thead>
      <tbody>
        {top.map((r) => {
          const tr = NAT_TREND[r.id] ?? 0;
          return (
            <tr key={r.id}>
              <td>{INDUSTRIES[r.id].label}</td>
              <td className="n">{r.lq.toFixed(1)}x</td>
              <td className="n">{k(r.jobs)}</td>
              <td className={"n" + (tr < 0 ? " neg" : "")}>{pctSigned(tr, 1)}</td>
              <td>{FILLS[INDUSTRIES[r.id].space] ?? INDUSTRIES[r.id].space}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

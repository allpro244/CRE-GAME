/**
 * WHAT IS IN A PACKAGE: the cards a single building's page has under its Sell desk, added up over every building in it
 * (owner, 2027-01-01: selling a portfolio should give the same details as selling one building). Leases by the year they end,
 * the year's income, the debt, and each building's own score and place, one row each.
 */
import { useMemo } from "react";
import { useStore } from "@/state/store";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";
import { START_YEAR, monthLabel } from "@/shared/types";
import type { GameState, Holding } from "@/shared/engineTypes";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { buildingScore, isLeasedFee, lotStatementYr, ownedHoldingNoiYr, remainingAbatement, rentableSf, resolveRec, scoreCard, scoreParts, siteAtWork } from "@/iface/gen/value";
import { demandNow } from "@/iface/gen/demand";
import { loanLender } from "@/iface/gen/debt";
import { walt } from "@/iface/gen/leasing";
import { deedDebtService, rollRead } from "@/ui/deedMarks";
import { propertyIncome } from "@/ui/panels/propertyIncome";
import { useLabel } from "@/ui/panels/shared";
import { cover, sf, usd } from "@/ui/format";
import { Gloss } from "@/ui/Glossary";
import { Kv, type KvRow } from "@/ui/panels/file/Debt";
import { IncomeFall, type IncomeYear } from "@/ui/panels/file/IncomeFall";

/** One building of the package: its record and your holding of it. */
export interface Deed { bbl: string; rec: ParcelRecord; h: Holding }
export const deedsOf = (game: GameState, parcels: ParcelTable, bbls: string[]): Deed[] =>
  bbls.flatMap((bbl) => { const rec = resolveRec(parcels, game, bbl), h = game.holdings[bbl]; return rec && h ? [{ bbl, rec, h }] : []; });
export const stands = (d: Deed) => d.rec.class !== "land" && d.rec.bldgArea > 0 && !isLeasedFee(d.h);

/** Space leased over space that can be, in the buildings that stand. Null for land alone. */
export function packageLeased(game: GameState, deeds: Deed[]): { leased: number; all: number } | null {
  const up = deeds.filter(stands), all = up.reduce((n, d) => n + rentableSf(d.rec), 0);
  return all > 0 ? { leased: up.reduce((n, d) => n + rollRead(game, d.rec, d.h).leasedSf, 0), all } : null;
}

const pc0 = (x: number) => `${Math.round(x * 100)}%`;
const YEARS = 8;

/** Every building's statement added up. Null until the engine has given them all. */
function incomeOf(game: GameState, parcels: ParcelTable, deeds: Deed[]): { os: IncomeYear; feet: number; free: number } | null {
  const os = { baseRent: 0, recoveredOpex: 0, recoveredTax: 0, egi: 0, opex: 0, tax: 0, mgmt: 0, reserve: 0, groundRent: 0, noi: 0 };
  let park = 0, ground = 0, lots = 0, feet = 0, free = 0;
  for (const d of deeds) {
    if (isLeasedFee(d.h)) { const noi = ownedHoldingNoiYr(game, parcels, d.h); ground += Math.max(0, noi); lots += Math.max(0, -noi); os.noi += noi; continue; }
    if (!stands(d)) { const l = lotStatementYr(d.rec, game.econ, siteAtWork(game, d.bbl)); park += l.park; lots += l.carry; os.noi += l.noi; continue; }
    const one = propertyIncome(game, d.rec, d.h)?.os;
    if (!one) return null;
    for (const k of Object.keys(os) as (keyof typeof os)[]) os[k] += one[k] ?? 0;
    feet += rentableSf(d.rec); free += remainingAbatement(d.h, game.month);
  }
  os.egi += park + ground;
  return { os: { ...os, other: [["Parking on lots", park], ["Ground rent received", ground]], lots }, feet, free };
}

export function PackageBook({ bbls }: { bbls: string[] }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const deeds = deedsOf(game, parcels, bbls);
  const ver = nativeReadsVersion(), key = bbls.join();
  const income = useMemo(() => incomeOf(game, parcels, deeds), [ver, game, parcels, key]);   // eslint-disable-line react-hooks/exhaustive-deps
  const owed = deeds.map((d) => ({ d, ...deedDebtService(game, parcels, d.bbl) }));
  const dsYr = owed.reduce((n, o) => n + o.dsMo * 12, 0);
  return (
    <div className="pf pkg-book">
      <div className="pf-ledgers">
        <ExpiryCard game={game} deeds={deeds} />
        <div className="pf-card">
          <div className="pf-h">Income<span className="pf-h-note">In-place rents</span></div>
          {income ? <IncomeFall os={income.os} dsYr={dsYr} feet={income.feet} abatement={income.free} /> : <div className="pf-dim" role="status">Loading</div>}
        </div>
        <DebtCard game={game} owed={owed} noi={income?.os.noi ?? null} dsYr={dsYr} />
      </div>
      <BuildingsCard game={game} deeds={deeds} />
    </div>
  );
}

/** When the leases end: a bar a year, as a share of the package's contract rent. A lease past its end counts in this year. */
function ExpiryCard({ game, deeds }: { game: GameState; deeds: Deed[] }) {
  const leases = deeds.flatMap((d) => d.h.tenants), y0 = Math.floor(game.month / 12);
  const total = leases.reduce((n, t) => n + t.rentPsf * t.sf, 0), flats = deeds.some((d) => d.rec.class === "multifamily" || (d.rec.mix?.multifamily ?? 0) > 0);
  const bins = Array.from({ length: YEARS + 1 }, () => ({ rent: 0, n: 0, sf: 0 }));
  for (const t of leases) {
    const b = bins[Math.min(YEARS, Math.max(0, Math.floor(t.endM / 12) - y0))];
    b.rent += t.rentPsf * t.sf; b.n++; b.sf += t.sf;
  }
  const top = Math.max(1, ...bins.map((b) => b.rent)), name = (i: number) => (i < YEARS ? String(START_YEAR + y0 + i) : "Later");
  // (each building's WALT, by the area leased in it: the same figure as one walk of every lease)
  const area = leases.reduce((n, t) => n + t.sf, 0), years = deeds.reduce((n, d) => n + walt(d.h, game.month) * d.h.tenants.reduce((a, t) => a + t.sf, 0), 0) / Math.max(1, area);
  return (
    <div className="pf-card">
      <div className="pf-h">Lease expirations<span className="pf-h-note">Share of rent</span></div>
      {total > 0 ? (
        <>
          <div className="pkg-years">
            {bins.map((b, i) => (
              <div key={i} title={b.n ? `${name(i)}: ${b.n} lease${b.n === 1 ? "" : "s"}, ${sf(b.sf)}, ${usd(b.rent)} a year` : `${name(i)}: none`}>
                <b>{b.n ? pc0(b.rent / total) : ""}</b>
                <i><u style={{ height: `${((b.rent / top) * 100).toFixed(1)}%` }} /></i>
                <span>{i < YEARS ? `’${name(i).slice(2)}` : name(i)}</span>
              </div>
            ))}
          </div>
          <Kv rows={[["Leases", String(leases.length)], [<Gloss key="walt" term="WALT" />, `${years.toFixed(1)} yr`]]} />
        </>
      ) : <div className="pf-dim">{flats ? "Apartments only, leased month to month." : "No leases."}</div>}
      {total > 0 && flats && <div className="pf-fx-note">Excludes apartments, leased month to month.</div>}
    </div>
  );
}

function DebtCard({ game, owed, noi, dsYr }: { game: GameState; owed: { d: Deed; debt: number }[]; noi: number | null; dsYr: number }) {
  const debt = owed.reduce((n, o) => n + o.debt, 0);
  const rows = owed.flatMap(({ d, debt: all }) => {
    const l = d.h.loan, m = d.h.mezz, pool = all - (l?.balance ?? 0) - (m?.balance ?? 0), out: { k: string; v: number; rate: number; due: number; to: string }[] = [];
    if (l && l.balance > 0) out.push({ k: d.rec.address, v: l.balance, rate: l.ratePct, due: l.maturityM, to: loanLender(l) });
    if (m && m.balance > 0) out.push({ k: `${d.rec.address}, mezzanine`, v: m.balance, rate: m.ratePct, due: m.maturityM, to: "Mezzanine lender" });
    if (pool >= 1 && game.facility) out.push({ k: `${d.rec.address}, portfolio loan`, v: pool, rate: game.facility.ratePct, due: game.facility.maturityM, to: game.facility.lender });
    return out;
  }).sort((a, b) => b.v - a.v);
  const head: KvRow[] = debt >= 1 ? [
    ["Balance", usd(debt)],
    ["Average rate", `${(rows.reduce((n, r) => n + r.v * r.rate, 0) / Math.max(1, rows.reduce((n, r) => n + r.v, 0))).toFixed(2)}%`],
    ["Payments", `${usd(dsYr)}/yr`],
    ...(noi !== null && dsYr > 0 ? [["NOI over payments", cover(noi / dsYr, "x"), noi < dsYr ? "pf-bad" : ""] as KvRow] : []),
  ] : [];
  return (
    <div className="pf-card">
      <div className="pf-h">Debt<span className="pf-h-note">{debt >= 1 ? "Repaid at closing" : ""}</span></div>
      {debt < 1 ? <div className="pf-free">No debt</div> : (
        <>
          <Kv rows={head} />
          <table className="tb pkg-loans">
            <thead><tr><th>Loan</th><th className="n">Balance</th><th className="n">Rate</th><th className="n">Due</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.k}><td title={r.to}>{r.k}</td><td className="n">{usd(r.v)}</td><td className="n">{r.rate.toFixed(2)}%</td><td className={"n" + (r.due - game.month <= 12 ? " warn" : "")}>{monthLabel(r.due)}</td></tr>)}</tbody>
          </table>
        </>
      )}
    </div>
  );
}

/** Each building's own score, condition and place: what a buyer of all of them is getting, building by building. */
function BuildingsCard({ game, deeds }: { game: GameState; deeds: Deed[] }) {
  return (
    <div className="pf-card">
      <div className="pf-h">Buildings and locations<span className="pf-h-note">Out of 100</span></div>
      <div className="tb-scroll">
        <table className="tb">
          <thead><tr><th>Property</th><th>Type</th><th className="n">Built</th><th className="n">Leased</th><th className="n">Score</th><th className="n">Condition</th><th className="n">Location</th><th className="n">Demand</th></tr></thead>
          <tbody>
            {deeds.map((d) => {
              const up = stands(d), at = scoreParts(d.rec, game.econ, undefined, d.h.condIdx), all = packageLeased(game, [d]);
              const score = up ? (at.building ?? buildingScore(d.rec, { condIdx: d.h.condIdx }, game))?.score : undefined;
              const cond = up ? scoreCard(d.rec, game.econ, undefined, d.h.condIdx).building?.condition : undefined;
              const n = (v: number | undefined) => (v === undefined ? "" : String(Math.round(v)));
              return (
                <tr key={d.bbl}>
                  <td><button type="button" className="tb-link" onClick={() => useStore.getState().focus(d.bbl, true)}>{d.rec.address}</button></td>
                  <td>{useLabel(d.rec)}</td>
                  <td className="n">{up && d.rec.yearBuilt ? d.rec.yearBuilt : ""}</td>
                  <td className="n">{all ? pc0(all.leased / all.all) : ""}</td>
                  <td className="n">{n(score)}</td><td className="n">{n(cond)}</td><td className="n">{n(at.location)}</td><td className="n">{n(demandNow(game, d.rec))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

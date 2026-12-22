import { AskNudge } from "./AskNudge";
import { marketRentFor } from "@/iface/gen/leasing";
import { dominantUse } from "@/iface/gen/mix";
import type { BuiltClass } from "@/shared/engineTypes";
import { askPctOfStance } from "@/iface/gen/value";
import { useState } from "react";
import { derive } from "@/ui/derive";
import { useStore } from "@/state/store";
import type { GameState, Holding, LOI, Tenant } from "@/shared/engineTypes";
import type { ParcelRecord } from "@/data/types";
import { autoLeaseOnClose, planSpec } from "@/iface/gen/types";
import { monthLabel } from "@/shared/types";
import { CREDIT_LABEL, serviceSpec } from "@/shared/types";
import { flatsMarkPsf, flatsRollPsf, isLeasedFee, marketRentPsfYr, resolveRec, useRentableSf, recoveryOf } from "@/iface/gen/value";
import { isCommercial, walt, notReadySf, vacantSf, loiNeedsPrincipal, portfolioOccupancy, autoLeaseRule, autoLeaseYear } from "@/iface/gen/leasing";
import { FreeCapStepper, TiCapStepper, SfLimitStepper } from "./AutoCapStepper";
import { portfolioIndustries } from "@/iface/gen/comps";
import { INDUSTRY_LABEL } from "@/shared/market";
import { EXCLUSIVE_FEE, TENANT_REP_FEE } from "@/shared/leasing";
import { letterRead, signingWords } from "@/ui/panels/LoiNegotiate";
import { usd, sf } from "@/ui/format";
import { HousePolicy } from "@/ui/panels/HousePolicyDesk";
import { LoiGrid } from "@/ui/panels/DealsPage";
import { useLabel, occRead, occLabel, occTitle, Big, ViewSwitch, useDeskView } from "@/ui/panels/shared";
import { Rollover } from "@/ui/rollups/Rollover";
import { WhyButton } from "@/ui/WhyChain";
import { whyGet } from "@/iface/gen/why";
import { OpsChoices } from "@/ui/panels/OpsChoices";
import { BizLink } from "@/ui/BizSheet";
import { DataTable, rollTone, type Col } from "@/ui/kit/DataTable";
import { LeasingExpiring, RENT_TIP, VS_TIP } from "@/ui/kit/LeasingNext";
import "@/ui/cleanup-leasing.css";
import { useNativeReads } from "@/state/nativeReads";

/**
 * LEASING: THE BOOK FIRST (ui-revamp/CLEANUP_PLAN.md §3). The page opens on
 * every lease on every building, sortable by expiry, rent against market and
 * credit; then what rolls, what is empty, the letters, and the house policy
 * last. Explanations live on the hover of the control they explain.
 */
type View = "roll" | "expiring" | "vacant" | "letters" | "policy";
const VIEWS: readonly View[] = ["roll", "expiring", "vacant", "letters", "policy"];

interface BookRow {
  h: Holding; rec: ParcelRecord; commercial: boolean; leased: number; notReady: number;
  occ: number; or: ReturnType<typeof occRead>; rentRoll: number; rolling: number; mkt: number;
  /** The let flats alone: their feet and the rent they pay a year. */
  flatSf: number; flatRent: number;
  /** Empty space to let: shops, offices and industrial, and with the empty flats counted too. */
  toLet: number; empty: number;
}

interface LeaseRow {
  key: string; bbl: string; addr: string; t: Tenant; idx: number; mkt: number; loi?: LOI;
}

// the ask is against the street's ask (what landlords post), not the market rent (where leases sign): +0 is "the market ask"
const stanceWord = (v: number) => { const p = askPctOfStance(v); return p > 0 ? `${p}% over the market ask` : p < 0 ? `${-p}% under the market ask` : "the market ask"; };
const pct0 = (x: number) => `${Math.round(x * 100)}%`;
const BROKER_COST = `New leases cost ${pct0(EXCLUSIVE_FEE)} of rent, not ${pct0(TENANT_REP_FEE)}. No fee until one signs.`;
const useMarket = (game: GameState, rec: ParcelRecord, h: Holding, t: Tenant) => marketRentFor(game.econ, rec, h, (t.use ?? dominantUse(rec)) as BuiltClass, "effective");
const NO_BUILDINGS = "You own no buildings yet. Buy one on Market.";

export function LeasingPage() {
  useNativeReads();
  const parcels = useStore((s) => s.parcels)!;
  const game = useStore((s) => s.game)!;
  const select = useStore((s) => s.select);
  const setPage = useStore((s) => s.setPage);
  const go = (bbl: string) => { setPage("none"); select(bbl); };
  const q = game.month;
  const [view, setView] = useDeskView<View>("leasing", "roll", VIEWS);

  // Coupon-only fees: the lessee lets the tower. They must not dilute occ /
  // rent-roll totals or offer a "hire broker" button on an empty shell.
  const leasedFees = Object.values(game.holdings).flatMap((h) => {
    if (!isLeasedFee(h)) return [];
    const gl = game.groundLeases?.[h.bbl];
    if (!gl) return [];
    const rec = resolveRec(parcels, game, h.bbl);
    return [{ h, gl, rec }];
  });

  // Once per state (ui/derive): kept across visits in the same month.
  const leaseRows = derive(game, "leasing.rows", () => Object.values(game.holdings).flatMap((h): BookRow[] => {
    // A lot folded into an assemblage is part of the site's deed now — its
    // building was demolished; listing it showed buildings that no longer exist.
    if (isLeasedFee(h) || game.merged?.[h.bbl]) return [];
    const rec = resolveRec(parcels, game, h.bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea) return [];
    const commercial = isCommercial(rec);
    // Both halves of a stacked building count: the shops under lease and the
    // flats above that are occupied, in the feet that can be let and at the rent
    // they pay, the same reads Portfolio, Concentration and the building's file
    // take (gross feet at market rent put $400K a year on this page alone).
    const resSf = useRentableSf(rec, "multifamily");
    const flatSf = (h.occ ?? 0) * resSf;
    const flatRent = flatSf > 0 ? flatSf * flatsRollPsf(rec, game.econ, h) : 0;
    const leased = h.tenants.reduce((a, t) => a + t.sf, 0) + Math.round(flatSf);
    const notReady = notReadySf(h, q);
    // The leasing read, not the appraisal read — see occRead.
    const or = occRead(rec, h);
    const occ = or.lettableOcc;
    const rentRoll = h.tenants.reduce((a, t) => a + t.rentPsf * t.sf, 0) + flatRent;
    const rolling = commercial ? h.tenants.filter((t) => t.endM - q <= 12).reduce((a, t) => a + t.sf, 0) : 0;
    // what the let space would get today, each lease at its own use's market and the flats at theirs; an empty building at its blend
    const mkt = leased > 0
      ? (h.tenants.reduce((a, t) => a + t.sf * useMarket(game, rec, h, t), 0) + (flatSf > 0 ? flatSf * flatsMarkPsf(rec, game.econ, h) : 0)) / leased
      : marketRentPsfYr(rec, game.econ, h.condition, h.condIdx);
    const vac = vacantSf(rec, h);
    const empty = vac + (h.occ === undefined ? 0 : Math.max(0, Math.round((1 - h.occ) * resSf)));
    // a remnant below the smallest suite is not space to let (playtest B2: "100%" over "Vacant 1")
    return [{ h, rec, commercial, leased, notReady, occ, or, rentRoll, rolling, mkt, flatSf, flatRent, toLet: Math.max(0, vac - or.remainderSf), empty }];
  }), [parcels]);
  // biggest building first (owner, Oct 2026); a copy, so the cached order is never disturbed
  const rows = [...leaseRows].sort((a, b) => (b.rec.bldgArea ?? 0) - (a.rec.bldgArea ?? 0));

  const desk = game.lois.filter((l) => loiNeedsPrincipal(game, l));
  const ind = derive(game, "leasing.industries", () => portfolioIndustries(game));

  // Portfolio occupancy over LETTABLE feet, from the SAME function the top
  // bar reads: one function, one answer.
  const totRemainder = rows.reduce((a, r) => a + r.or.remainderSf, 0);
  const po = portfolioOccupancy(game, parcels);
  const totSf = po?.lettableSf ?? 0;
  const totLeased = po?.leasedSf ?? 0;
  const totRoll = rows.reduce((a, r) => a + r.rentRoll, 0);
  const totRolling = rows.reduce((a, r) => a + r.rolling, 0);

  // EVERY LEASE ON EVERY BUILDING, with the letter that tenant has sent, if any.
  const leases: LeaseRow[] = rows.flatMap((r) => r.h.tenants.map((t, idx) => ({
    // each lease against its own use's market, effective (marketRentFor; playtest M7), not the building's blend
    key: `${r.h.bbl}:${idx}`, bbl: r.h.bbl, addr: r.rec.address || r.h.bbl, t, idx, mkt: useMarket(game, r.rec, r.h, t),
    loi: desk.find((l) => l.bbl === r.h.bbl && l.tenantIdx === idx),
  })));
  const rolling12 = leases.filter((l) => l.t.endM - q <= 12).length;
  // the same lettable basis as the occupancy above, flats counted
  const vacantN = rows.filter((r) => r.empty - r.or.remainderSf > 0.5).length;
  // the industries in a downturn, added up from the rows that say so
  // Every share is of all the rent, flats included, as Portfolio and Concentration give it.
  const share = (rent: number) => (totRoll > 0 ? rent / totRoll : 0);
  const shrinking = ind.rows.filter((r) => r.phase === "bust").reduce((a, r) => a + share(r.income), 0);
  const flatRent = rows.reduce((a, r) => a + r.flatRent, 0), flatSf = rows.reduce((a, r) => a + r.flatSf, 0);

  return (
    <div className="lz">
      <div className="stat-strip">
        <Big
          label="Occupancy"
          value={totSf ? ((100 * Math.min(totLeased, totSf)) / totSf).toFixed(1) + "%" : "—"}
          warn={totSf > 0 && totLeased / totSf < 0.8}
          title={totRemainder
            ? `The share of the space you can let that has a tenant. ${sf(totRemainder)} is in pieces too small for any tenant but a neighbor who needs more room, so it is not counted. Counting it, the figure is ${totSf + totRemainder > 0 ? ((100 * Math.min(totLeased, totSf)) / (totSf + totRemainder)).toFixed(1) : "0"}%.`
            : "The share of the space you can let that has a tenant."}
          why={totRemainder > 0 ? <span className="dim lz-small">· {sf(totRemainder)} too small</span> : undefined}
        />
        <Big label="Leased" value={`${Math.round(totLeased).toLocaleString()} of ${sf(totSf)}`} />
        <Big label="Rent roll / yr" value={usd(totRoll)} title="What the leases and flats in place pay in a year" />
        <Big label="Ending in 12 mo" value={sf(totRolling)} warn={totRolling > totLeased * 0.25} title="Space whose lease ends in the next twelve months" />
        <Big label="Letters" value={String(desk.length)} title="Waiting for your answer. They are on Deals too." />
      </div>
      <ViewSwitch<View>
        label="Leasing"
        on={view}
        set={setView}
        views={[
          { id: "roll", label: "Rent roll", n: leases.length, title: "Every lease on every building" },
          { id: "expiring", label: "Expiring", n: rolling12, title: "Leases ending in the next three years. The count is the next twelve months." },
          { id: "vacant", label: "Vacant", n: vacantN, title: "Each building's empty space, and its rent against the market. The count is buildings with space to let." },
          { id: "letters", label: "Letters", n: desk.length, title: "Tenants' offers waiting for your answer" },
          { id: "policy", label: "Policy", title: "How your buildings are run: asking rents, service, upkeep and who answers letters" },
        ]}
      />
      {view === "roll" && (
        <>
          <RentRoll leases={leases} game={game} q={q} go={go}
            answer={(l) => { if (l.stage !== "countered" && !l.countered) useStore.getState().setLoiFocus(l.id); setView("letters"); }}
            empty={!rows.length ? NO_BUILDINGS : totLeased > 0 ? `No leases to list. ${sf(totLeased)} is let as apartments.` : "No tenants yet"} />
          <LeasedFees fees={leasedFees} go={go} />
          {ind.rows.length > 0 && (
            <div className="page-section">
              <div className="page-section-head"
                title={ind.top && share(ind.top.income) > 0.45
                  ? `${(share(ind.top.income) * 100).toFixed(0)}% of your rent comes from ${INDUSTRY_LABEL[ind.top.sector].toLowerCase()}. Buyers and lenders pay less for income that leans on one industry.`
                  : "Your rent is spread over several industries. Buyers and lenders pay less for income that leans on one."}>
                Exposure by industry{shrinking > 0 ? ` · ${(shrinking * 100).toFixed(0)}% contracting` : ""}
              </div>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Industry</th><th className="num">Share</th><th className="num">Income / yr</th>
                    <th className="num">Space</th><th className="num">Tenants</th><th title="Whether the industry is growing or shrinking now. Tenants in a contracting one are more likely to leave or fail.">Now</th>
                  </tr>
                </thead>
                <tbody>
                  {ind.rows.map((r) => (
                    <tr key={r.sector} className={r.stress > 0.4 ? "dim" : ""}>
                      <td>{INDUSTRY_LABEL[r.sector]}</td>
                      <td className={"num" + (share(r.income) > 0.45 ? " neg" : "")}>{(share(r.income) * 100).toFixed(0)}%</td>
                      <td className="num">{usd(r.income)}</td>
                      <td className="num">{sf(r.sf)}</td>
                      <td className="num">{r.tenants}</td>
                      <td className={r.phase === "bust" ? "neg" : "dim"}>
                        {r.phase === "boom" ? "expanding" : r.phase === "bust" ? "contracting" : "steady"}
                      </td>
                    </tr>
                  ))}
                  {flatRent > 0 && (
                    <tr title="Households, not one industry">
                      <td>Flats</td>
                      <td className="num">{(share(flatRent) * 100).toFixed(0)}%</td>
                      <td className="num">{usd(flatRent)}</td>
                      <td className="num">{sf(flatSf)}</td>
                      <td className="num">—</td>
                      <td className="dim">—</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {view === "expiring" && (
        <>
          <LeasingExpiring />
          {/* Which YEAR the leases roll. */}
          <Rollover />
        </>
      )}
      {view === "vacant" && <Buildings rows={rows} go={go} />}
      {view === "letters" && <Letters desk={desk} go={go} />}
      {view === "policy" && <Policy rows={rows} go={go} />}
    </div>
  );
}

function RentRoll({ leases, game, q, go, answer, empty }: {
  leases: LeaseRow[]; game: NonNullable<ReturnType<typeof useStore.getState>["game"]>; q: number;
  go: (bbl: string) => void; answer: (l: LOI) => void; empty: string;
}) {
  useNativeReads();
  const parcels = useStore((s) => s.parcels)!;
  const vs = (r: LeaseRow) => (r.mkt > 0 ? r.t.rentPsf / r.mkt - 1 : null);
  const cols: Col<LeaseRow>[] = [
    {
      id: "tenant", label: "Tenant", get: (r) => r.t.name,
      cell: (r) => <span title={`${INDUSTRY_LABEL[r.t.sector]}${r.t.quality !== undefined ? ` · quality ${r.t.quality} of 100` : ""}`}><BizLink t={r.t} /></span>,
    },
    { id: "addr", label: "Building", get: (r) => r.addr },
    { id: "sector", label: "Industry", get: (r) => INDUSTRY_LABEL[r.t.sector], hidden: true },
    { id: "credit", label: "Credit", title: "How likely the tenant is to keep paying: A is the safest, C the weakest.", get: (r) => r.t.credit, cell: (r) => CREDIT_LABEL[r.t.credit] ?? "—", tone: (r) => (r.t.credit === 0 ? "neg" : undefined) },
    { id: "sf", label: "sf", get: (r) => r.t.sf, fmt: "n" },
    { id: "rent", label: "$/sf", title: RENT_TIP, get: (r) => r.t.rentPsf, fmt: "psf" },
    { id: "vs", label: "vs mkt", title: VS_TIP, get: vs, fmt: "pct", tone: (r) => rollTone(vs(r)) },
    {
      id: "recov", label: "Running costs", get: (r) => recoveryOf(r.t), hidden: true,
      cell: (r) => { const rv = recoveryOf(r.t); return rv === "nnn" ? <span title="The tenant pays the running costs and taxes too">Triple net</span>
        : rv === "base" ? <span title={`You pay running costs up to $${(r.t.baseStopPsf ?? 0).toFixed(2)}/sf a year. The tenant pays anything above.`}>Base-year stop</span>
          : <span title="You pay all the running costs">Full gross</span>; },
    },
    { id: "end", label: "Expires", get: (r) => r.t.endM, cell: (r) => <span className="mono">{monthLabel(r.t.endM)}</span>, tone: (r) => (r.t.endM - q <= 12 ? "neg" : undefined) },
    { id: "left", label: "Months left", get: (r) => r.t.endM - q, fmt: "n" },
  ];
  return (
    <DataTable id="leasing-book" cols={cols} rows={leases} rowKey={(r) => r.key}
      initialSort={{ col: "end", dir: 1 }} empty={empty} maxHeight={560}
      onRow={(r) => go(r.bbl)}
      actions={(r) => {
        const loi = r.loi;
        if (!loi) return null;
        // The letter opens with its terms and cost: signing from here cut a rent by a quarter in one click.
        const what = loi.kind === "expansion" ? "to take more space" : loi.kind === "renewal" ? "to renew" : "";
        return (
          <button type="button" className="btn btn-mini"
            title={`${loi.name} offers $${loi.rentPsf.toFixed(2)}/sf ${what} for ${+(loi.termM / 12).toFixed(1)} years (now $${r.t.rentPsf.toFixed(2)}), ${signingWords(loi, letterRead(game, parcels, loi).bill)}. Answer by ${monthLabel(loi.expiresM - 1)}.`}
            onClick={() => answer(loi)}>Answer letter</button>
        );
      }} />
  );
}

function LeasedFees({ fees, go }: { fees: { h: Holding; gl: { tenant: string; rentYr: number; endM: number }; rec: ParcelRecord | null | undefined }[]; go: (bbl: string) => void }) {
  useNativeReads();
  if (!fees.length) return null;
  return (
    <div className="page-section">
      <div className="page-section-head" title="Land you own under somebody else's building. They pay you ground rent and run the building.">Ground leases</div>
      <table className="tbl">
        <thead>
          <tr><th>Property</th><th>Leaseholder</th><th className="num">Ground rent / yr</th><th className="num" title="When the lease ends and the building becomes yours">Ends</th></tr>
        </thead>
        <tbody>
          {fees.map(({ h, gl, rec }) => (
            <tr key={h.bbl} onClick={() => go(h.bbl)}>
              <td>{rec?.address ?? h.bbl}</td>
              <td className="dim">{gl.tenant}</td>
              <td className="num">{usd(gl.rentYr)}</td>
              <td className="num">{monthLabel(gl.endM)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Each building: occupancy, empty space, rent in place against market. */
function Buildings({ rows, go }: { rows: BookRow[]; go: (bbl: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const { broker } = useStore.getState();
  const q = game.month;
  const avg = (r: BookRow) => (r.leased > 0 ? r.rentRoll / r.leased : 0);
  const gap = (r: BookRow) => (avg(r) > 0 && r.mkt > 0 ? avg(r) / r.mkt - 1 : null);
  const cols: Col<BookRow>[] = [
    { id: "addr", label: "Property", get: (r) => r.rec.address },
    { id: "type", label: "Type", get: (r) => useLabel(r.rec) },
    { id: "bsf", label: "Bldg sf", get: (r) => r.rec.bldgArea, fmt: "n", hidden: true },
    {
      id: "occ", label: "Occupancy", get: (r) => r.occ, num: true, tone: (r) => (r.occ < 0.75 ? "neg" : undefined),
      cell: (r) => {
        // WHY A FLAT EMPTIED: the households that left this month (households.ts)
        const id = game.households?.flatWhy?.[r.h.bbl];
        const ev = whyGet(game, id);
        const n = ev && ev.m === game.month ? ev.n?.households ?? 0 : 0;
        return (
          <span className="lz-occ" title={occTitle(r.or)}>
            {r.or.fullyLet ? `fully leased · ${sf(r.or.remainderSf)} too small` : occLabel(r.or)}
            {n > 0 && <span className="dim"> · {n} moved out <WhyButton id={id} /></span>}
          </span>
        );
      },
    },
    { id: "vac", label: "Vacant sf", get: (r) => r.empty, fmt: "n" },
    { id: "avg", label: "Avg rent", title: "What tenants and flats here pay now, a year for each square foot", get: (r) => avg(r) || null, fmt: "psf" },
    { id: "mkt", label: "Market rent", title: "What the same space would get today, a year for each square foot", get: (r) => r.mkt || null, fmt: "psf" },
    { id: "gap", label: "vs mkt", title: "The average rent here against what the space would get today. Red: rents are likely to fall as leases end. Green: they can rise.", get: gap, fmt: "pct", tone: (r) => rollTone(gap(r)) },
    { id: "roll", label: "Rent / yr", get: (r) => r.rentRoll, fmt: "usd" },
    { id: "walt", label: "WALT", title: "Average years left on the leases. Bigger spaces count more.", get: (r) => (r.commercial && r.h.tenants.length ? walt(r.h, q) : null), num: true,
      cell: (r) => (r.commercial && r.h.tenants.length ? `${walt(r.h, q).toFixed(1)} yrs` : "—") },
    { id: "rolling", label: "Ending in 12 mo", get: (r) => r.rolling || null, fmt: "n", hidden: true, tone: (r) => (r.rolling > r.leased * 0.3 ? "neg" : undefined) },
    {
      id: "status", label: "Status",
      get: (r) => [
        r.h.broker ? "broker" : "",
        r.h.autoLease ? "auto-lease" : "",
        r.notReady ? "fitting out" : "",
        r.h.deliveredM !== undefined && q - r.h.deliveredM <= 30 ? "newly opened" : "",
      ].filter(Boolean).join(" · ") || null,
    },
  ];
  return (
    <DataTable id="leasing-bldgs" cols={cols} rows={rows} rowKey={(r) => r.h.bbl}
      initialSort={{ col: "vac", dir: -1 }} empty={NO_BUILDINGS} onRow={(r) => go(r.h.bbl)}
      actions={(r) => (r.h.broker
        ? <button type="button" className="btn btn-mini" title={`Your leasing broker finds tenants here for ${pct0(EXCLUSIVE_FEE)} of the rent on each new lease. Without one it is ${pct0(TENANT_REP_FEE)}, and fewer tenants hear of the space.`}
            onClick={() => broker(r.h.bbl, false)}>Drop broker</button>
        : r.commercial && r.toLet > 0.5
          ? <button type="button" className="btn btn-mini" title={`A leasing broker shows your empty space to every tenant's broker. ${BROKER_COST} You still answer the letters.`}
              onClick={() => broker(r.h.bbl, true)}>Hire broker</button>
        : null)} />
  );
}

/** The letters themselves: the same cards, same predicate, same order as Deals. */
function Letters({ desk, go }: { desk: LOI[]; go: (bbl: string) => void }) {
  return !desk.length ? <div className="dim lz-none">No letters waiting. Tenants write when you have empty space or a lease is ending.</div> : <LoiGrid lois={desk} go={go} />;
}

/** A switch row: label (explained on hover), then the choice. */
function Opt({ label, title, children }: { label: string; title?: string; children: React.ReactNode }) {
  return (
    <div className="ops-choice">
      <span className={"ops-choice-k" + (title ? " has-gloss" : "")} title={title}>{label}</span>
      {children}
    </div>
  );
}

/** The letters auto-lease answers the moment it is switched on: all but the large ones it always leaves to you (autolease.rs is_major_lease). */
function lettersAnswered(game: GameState, rows: BookRow[]): number {
  return rows.filter((r) => r.commercial && !r.h.autoLease).reduce((n, r) => {
    const space = (["office", "retail", "industrial"] as const).reduce((a, u) => a + useRentableSf(r.rec, u), 0);
    const max = r.h.autoCaps?.maxSf ?? game.autoCaps?.maxSf ?? Infinity;
    return n + game.lois.filter((l) => l.bbl === r.h.bbl && !l.referred && l.sf < max && !(l.sf >= 10_000 && l.sf >= 0.25 * space)).length;
  }, 0);
}
const answeredNow = (n: number) => `Turning it on answers ${n} waiting letter${n === 1 ? "" : "s"} now`;

function Policy({ rows, go }: { rows: BookRow[]; go: (bbl: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const book = rows.filter((r) => r.commercial);
  const on = book.filter((r) => r.h.autoLease).length;
  const allOn = book.length > 0 && on === book.length;
  const caps = game.autoCaps ?? {};
  const setCaps = useStore.getState().autoCaps;
  const yr = autoLeaseYear(game);
  const settled = yr.signed + yr.passed + yr.walked + yr.referred;
  const now = allOn ? 0 : lettersAnswered(game, book);
  const newOn = autoLeaseOnClose(game);
  return (
    <>
      <HousePolicy />
      {/* THE TEAM, IN ONE BLOCK: how much the team may give away, the book
          switched on, and the scorecard. Rent posture stays per building. */}
      {book.length > 0 && (
        <div className="page-section">
          <div className="page-section-head"
            title="Your team answers tenants' letters for you. It signs at the building's asking rent, or a little under when the space has sat empty, and counters once. Leases of 10,000 sf or more that fill a quarter of a building still come to you.">
            Auto-lease · {on} of {book.length} building{book.length === 1 ? "" : "s"}
          </div>
          <Opt label="All buildings" title={allOn
            ? "Every building answers its own letters. Click to answer them yourself."
            : "Every building answers its own letters, at its asking rent and within the limits below. Letters already waiting are answered at once, and signing them costs money."}>
            <button type="button" className={"btn btn-sm" + (allOn ? " btn-on" : "")} aria-pressed={allOn}
              onClick={() => {
                // the whole book on (or off) is the instruction for the next deed too
                useStore.getState().autoLease(book.map((r) => r.h.bbl), !allOn);
                useStore.getState().autoLeaseNew(!allOn);
              }}>{allOn ? "On" : "Off"}</button>
            {now > 0 && <span className="ops-choice-read">{answeredNow(now)}</span>}
          </Opt>
          <Opt label="Free rent" title="The most free rent your team may give, in months for each year of the lease. A building's own limit comes first.">
            <FreeCapStepper caps={caps} set={setCaps} />
          </Opt>
          <Opt label="Fit-out" title="The most fit-out your team may pay, in months of the tenant's rent for each year of the lease. A building's own limit comes first.">
            <TiCapStepper caps={caps} set={setCaps} />
          </Opt>
          <Opt label="Rent floor" title={caps.mkt
            ? "Your team never signs under market rent. It counters a lower letter once, at market rent. Click to turn off."
            : "Your team may sign under market rent when the deal is still worth it after free rent and fit-out. Click so it never does."}>
            <button type="button" className={"btn btn-sm" + (caps.mkt ? " btn-on" : "")} aria-pressed={!!caps.mkt}
              onClick={() => setCaps({ ...caps, mkt: !caps.mkt })}>{caps.mkt ? "Market rent" : "Off"}</button>
          </Opt>
          <Opt label="Size limit" title={caps.maxSf
            ? `Letters for ${caps.maxSf.toLocaleString()} sf or more come to you. So do leases of 10,000 sf or more that fill a quarter of a building.`
            : "Your team answers letters of any size. Only leases of 10,000 sf or more that fill a quarter of a building come to you."}>
            <SfLimitStepper value={caps.maxSf} set={(maxSf) => setCaps({ ...caps, maxSf })} />
          </Opt>
          <Opt label="New buildings" title={newOn
            ? "Buildings you buy or build start on auto-lease. Click so they do not."
            : "Buildings you buy or build start with you answering the letters. Click to start them on auto-lease."}>
            <button type="button" className={"btn btn-sm" + (newOn ? " btn-on" : "")} aria-pressed={newOn}
              onClick={() => useStore.getState().autoLeaseNew(!newOn)}>{newOn ? "On" : "Off"}</button>
          </Opt>
          <Opt label="Last 12 mo" title={"What your team did with letters in the last twelve months. Passed: too low, turned down. Walked: the tenant did not take your counter."
            + (yr.signed ? ` After free rent and fit-out the leases signed came to ${pct0(yr.ne)} of the market's asking rent.` : "")}>
            <span className="ops-choice-read mono">
              {!settled ? "no letters yet" : [
                yr.signed ? `${yr.signed} signed at ${pct0(yr.deal)} of your ask` : "0 signed",
                yr.under ? `below 90% of ask: ${yr.under}` : "",
                `${yr.passed} passed`, `${yr.walked} walked`, `${yr.referred} sent to you`,
              ].filter(Boolean).join(" · ")}
            </span>
          </Opt>
        </div>
      )}
      {/* WHO SIGNS: the building's auto-lease, or you. A listing broker
          markets the space and does not sign. */}
      <div className="page-section">
        <MinLeaseAll />
      </div>
      <Overrides rows={rows} go={go} />
    </>
  );
}

/**
 * PER-BUILDING OVERRIDES, ONLY WHERE THEY EXIST. A building is listed when it
 * runs something other than the house policy (asking rents, service, capital
 * plan, or auto-lease). Any other building can be set apart
 * from the "Override…" menu.
 */
function Overrides({ rows, go }: { rows: BookRow[]; go: (bbl: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const [extra, setExtra] = useState<string[]>([]);
  const house = game.opsPolicy ?? { service: 0 as const, plan: 1 as const, stance: 0 as const };
  const newOn = autoLeaseOnClose(game);
  // a mixed building can ask its own rent for each use, whatever the building's one setting says
  const byUse = (r: BookRow) => Object.values(r.h.stanceBy ?? {}).some((v) => v !== (house.stance ?? 0));
  const differs = (r: BookRow) => (r.h.stance ?? 0) !== (house.stance ?? 0) || byUse(r)
    || (r.h.service ?? 0) !== house.service
    || (r.h.plan ?? 1) !== house.plan
    || (r.commercial && !!r.h.autoLease !== newOn);
  const shown = rows.filter((r) => differs(r) || extra.includes(r.h.bbl));
  const rest = rows.filter((r) => !shown.includes(r));
  const reset = (r: BookRow) => {
    const st = useStore.getState();
    st.stance(r.h.bbl, house.stance ?? 0);
    st.ops(r.h.bbl, { service: house.service, plan: house.plan });
    if (r.commercial && !!r.h.autoLease !== newOn) st.autoLease(r.h.bbl, newOn);
    setExtra((x) => x.filter((b) => b !== r.h.bbl));
  };
  return (
    <div className="page-section">
      <div className="page-section-head lz-head"
        title="Buildings run differently from the house policy. You can also set a building on its own page.">
        <span>Overrides · {shown.length}</span>
        {rest.length > 0 && (
          <select className="lz-pick" value="" aria-label="Set a building apart"
            onChange={(e) => e.target.value && setExtra((x) => [...x, e.target.value])}>
            <option value="">Set a building apart…</option>
            {rest.map((r) => <option key={r.h.bbl} value={r.h.bbl}>{r.rec.address || r.h.bbl}</option>)}
          </select>
        )}
      </div>
      {!shown.length && <div className="dim lz-none">{rows.length ? "Every building follows the house policy" : "None"}</div>}
      {shown.map((r) => {
        const own = r.h.autoLease ? r.h.autoCaps : undefined;
        return (
          <div key={r.h.bbl} className="lz-ovr">
            <div className="lz-ovr-head">
              <a onClick={() => go(r.h.bbl)}><b>{r.rec.address || r.h.bbl}</b></a>
              <span className="dim" title="What differs from the house policy">{[
                byUse(r) ? "rents set for each use" : (r.h.stance ?? 0) !== (house.stance ?? 0) ? `rents ${stanceWord(r.h.stance ?? 0).toLowerCase()}` : "",
                (r.h.service ?? 0) !== house.service ? `service ${serviceSpec(r.h.service).label.toLowerCase()}` : "",
                (r.h.plan ?? 1) !== house.plan ? `upkeep ${planSpec(r.h.plan).label.toLowerCase()}` : "",
                r.commercial && !!r.h.autoLease !== newOn ? `auto-lease ${r.h.autoLease ? "on" : "off"}` : "",
              ].filter(Boolean).join(" · ") || "same as the house policy"}{own?.free !== undefined ? ` · free rent up to ${own.free.toFixed(1)} months a year of lease` : ""}{own?.ti !== undefined ? ` · fit-out up to ${own.ti.toFixed(1)} months' rent a year of lease` : ""}</span>
              {differs(r) && (
                <button type="button" className="btn btn-mini" title={`Back to the house policy: asking rent, service, upkeep and auto-lease${r.commercial && !r.h.autoLease && newOn && lettersAnswered(game, [r]) ? `. ${answeredNow(lettersAnswered(game, [r]))}` : ""}`} onClick={() => reset(r)}>Use house policy</button>
              )}
            </div>
            <div className="ops-choice">
              <span className="ops-choice-k">Asking rents</span>
              <AskNudge small label={`Asking rents at ${r.rec.address}`} stance={r.h.stance ?? 0} set={(v) => useStore.getState().stance(r.h.bbl, v)} />
              <button type="button" className={"btn btn-sm" + (r.h.autoLease ? " btn-on" : "")} aria-pressed={!!r.h.autoLease}
                title={r.h.autoLease ? `${autoLeaseRule(game, r.h, r.rec)} Click to answer letters yourself.` : `Your team answers the letters here, at the asking rent and within your limits.${lettersAnswered(game, [r]) ? ` ${answeredNow(lettersAnswered(game, [r]))}.` : ""}`}
                onClick={() => useStore.getState().autoLease(r.h.bbl, !r.h.autoLease)}>Auto-lease</button>
              {lettersAnswered(game, [r]) > 0 && <span className="ops-choice-read">{answeredNow(lettersAnswered(game, [r]))}</span>}
            </div>
            <OpsChoices bbl={r.h.bbl} h={r.h} compact />
          </div>
        );
      })}
    </div>
  );
}

/**
 * ONE MINIMUM NEW LEASE FOR THE WHOLE BOOK. The per-building floor ("Smallest
 * deal you'll sign" on each property) set once for every building you own,
 * and kept as the house default so buildings you buy or deliver later open on
 * it. Each building can still be set apart on its own desk. 0 clears it.
 */
function MinLeaseAll() {
  const game = useStore((s) => s.game)!;
  const house = game.minLeaseDefault ?? 0;
  const [v, setV] = useState<string>(house ? String(house) : "");
  const n = Number(v === "" ? 0 : v);
  const valid = Number.isFinite(n) && n >= 0;
  const changed = valid && Math.round(n) !== house;
  return (
    <Opt label="Smallest lease" title="No letters from new tenants who want less space than this, in every building you own or buy. It does not stop renewals, tenants who want more room, a tenant for all the empty space, or flats.">
      <input type="number" step="500" min="0" value={v} placeholder="any" className="lz-num"
        aria-label="Smallest lease, sf"
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && changed) useStore.getState().minLeaseAll(n); }} />
      <span className="ops-choice-read">sf</span>
      <button type="button" className="btn btn-sm" disabled={!changed}
        title={changed ? undefined : house ? "This is the size already set" : "No minimum is set"}
        onClick={() => useStore.getState().minLeaseAll(n)}>
        {n > 0 ? "Set for all" : "Clear"}
      </button>
    </Opt>
  );
}

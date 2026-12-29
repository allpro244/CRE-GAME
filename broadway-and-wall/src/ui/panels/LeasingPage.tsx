import { OwnerMark } from "@/ui/kit/Owner";
import { AskNudge } from "./AskNudge";
import { marketRentFor } from "@/iface/gen/leasing";
import { dominantUse } from "@/iface/gen/mix";
import type { BuiltClass } from "@/shared/engineTypes";
import { ASK_MIN_PCT, askPctOfStance, askStanceOfPct, stanceOf } from "@/shared/value";
import { currentAskPsfYr } from "@/iface/gen/absorption";
import { uses as usesOf } from "@/iface/gen/mix";
import { withReadStatus } from "@/iface/runtime";
import { rollRead } from "@/ui/deedMarks";
import { useRef, useState } from "react";
import { derive } from "@/ui/derive";
import { useStore } from "@/state/store";
import type { GameState, Holding, LOI, Tenant } from "@/shared/engineTypes";
import type { ParcelRecord } from "@/data/types";
import { autoLeaseOnClose, planSpec } from "@/iface/gen/types";
import { monthLabel } from "@/shared/types";
import { CREDIT_LABEL, serviceSpec } from "@/shared/types";
import { isLeasedFee, marketRentPsfYr, resolveRec, useRentableSf, flatsAskPsf } from "@/iface/gen/value";
import { recoveryOf } from "@/shared/value";
import { avgUnitSf, isCommercial, walt, notReadySf, vacantSf, loiNeedsPrincipal, portfolioOccupancy, autoLeaseRule, autoLeaseYear } from "@/iface/gen/leasing";
import { FreeCapStepper, TiCapStepper, SfLimitStepper } from "./AutoCapStepper";
import { useSf } from "@/iface/gen/mix";
import { portfolioIndustries } from "@/iface/gen/comps";
import { INDUSTRY_LABEL } from "@/shared/market";
import { EXCLUSIVE_FEE, TENANT_REP_FEE } from "@/shared/leasing";
import { MAJOR_LEASES } from "@/ui/advisor";
import { letterRead, signingWords } from "@/ui/panels/LoiNegotiate";
import { usd, usdExact, usdShort, sf } from "@/ui/format";
import Fold from "@/ui/Fold";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import { renewalAhead } from "@/ui/renewalAhead";
import { HousePolicy } from "@/ui/panels/HousePolicyDesk";
import { LoiGrid } from "@/ui/panels/DealsPage";
import { useLabel, occRead, occLabel, occTitle, ViewSwitch, useDeskView } from "@/ui/panels/shared";
import { Rollover } from "@/ui/rollups/Rollover";
import { WhyButton } from "@/ui/WhyChain";
import { whyGet } from "@/iface/gen/why";
import { OpsChoices } from "@/ui/panels/OpsChoices";
import { BizLink } from "@/ui/BizSheet";
import { DataTable, rollTone, type Col } from "@/ui/kit/DataTable";
import { EXPIRING_M, LeasingExpiring } from "@/ui/kit/LeasingNext";
import "@/ui/cleanup-leasing.css";
import { useNativeReads } from "@/state/nativeReads";
import { tenantTrade } from "@/ui/econView";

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
  /** Empty space to let: shops, offices and industrial, and with the empty flats counted too. */
  toLet: number; empty: number;
  /** on the Vacant list, and in its count */
  vacant: boolean;
}

interface LeaseRow {
  key: string; bbl: string; addr: string; t: Tenant; idx: number; mkt: number; loi?: LOI;
}

// the ask is against the street's ask (what landlords post), not the market rent (where leases sign): +0 is "the market ask"
const stanceWord = (v: number) => { const p = askPctOfStance(v); return p > 0 ? `${p}% over market asking` : p < 0 ? `${-p}% under market asking` : "market asking"; };
const pct0 = (x: number) => `${Math.round(x * 100)}%`;
const BROKER_COST = `${pct0(EXCLUSIVE_FEE)} commission on new leases, not ${pct0(TENANT_REP_FEE)}. Paid at signing.`;
const NO_BUILDINGS = "No buildings owned";

export function LeasingPage() {
  useNativeReads();
  const parcels = useStore((s) => s.parcels)!;
  const game = useStore((s) => s.game)!;
  // the building's page, on its leases: Back comes back here
  const go = (bbl: string) => useStore.getState().openProperty(bbl, "leasing");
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
    // flats above that are occupied.
    const resSf = useRentableSf(rec, "multifamily");
    // the building's own page's rent and area: apartments at what they pay, over the space that can be let
    const roll = rollRead(game, rec, h);
    const leased = Math.round(roll.leasedSf);
    const notReady = notReadySf(h, q);
    // The leasing read, not the appraisal read — see occRead.
    const or = occRead(rec, h);
    const occ = or.lettableOcc;
    const rentRoll = roll.rentYr;
    const rolling = commercial ? h.tenants.filter((t) => t.endM - q <= 12).reduce((a, t) => a + t.sf, 0) : 0;
    const mkt = roll.mktPsf || marketRentPsfYr(rec, game.econ, h.condition, h.condIdx);
    const vac = vacantSf(rec, h);
    const flats = h.occ === undefined ? 0 : Math.max(0, Math.round((1 - h.occ) * resSf));
    const empty = vac + flats;
    // a remnant below the smallest suite is not space to let (playtest B2: "100%" over "Vacant 1")
    return [{ h, rec, commercial, leased, notReady, occ, or, rentRoll, rolling, mkt, toLet: Math.max(0, vac - or.remainderSf), empty,
      // a unit or a suite to let: under 100 sf is rounding (as strandedSf counts it), and 2 sf of a flat is not a vacancy
      vacant: vac - or.remainderSf >= 100 || (flats > 0 && flats >= avgUnitSf(rec) / 2) }];
  }), [parcels]);
  // biggest building first (owner, Oct 2026); a copy, so the cached order is never disturbed
  const rows = [...leaseRows].sort((a, b) => (b.rec.bldgArea ?? 0) - (a.rec.bldgArea ?? 0));

  const desk = game.lois.filter((l) => loiNeedsPrincipal(game, l));
  const firstDue = Math.min(...desk.filter((l) => l.awaitM === undefined).map((l) => l.expiresM - 1));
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
    key: `${r.h.bbl}:${idx}`, bbl: r.h.bbl, addr: r.rec.address || r.h.bbl, t, idx, mkt: marketRentFor(game.econ, r.rec, r.h, (t.use ?? dominantUse(r.rec)) as BuiltClass, "effective"),
    loi: desk.find((l) => l.bbl === r.h.bbl && l.tenantIdx === idx),
  })));
  const expiring = leases.filter((l) => l.t.endM - q <= EXPIRING_M).length;
  // the same lettable basis as the occupancy above, flats counted
  const vacant = rows.filter((r) => r.vacant);
  // the industries in a downturn, added up from the rows that say so
  const shrinking = ind.rows.filter((r) => r.phase === "bust").reduce((a, r) => a + r.share, 0);

  return (
    <div className="lz">
      <KeyFigures items={[
        { label: "Occupancy", value: totSf ? ((100 * Math.min(totLeased, totSf)) / totSf).toFixed(1) + "%" : "None",
          note: `${Math.round(totLeased).toLocaleString()} of ${sf(totSf)}`,
          exact: totRemainder ? `Excludes ${sf(totRemainder)} too small to lease on its own.` : undefined },
        { label: "Rent/yr", value: usdShort(totRoll), exact: usdExact(totRoll) },
        { label: "Expiring, 12 mo", value: sf(totRolling), note: totLeased > 0 ? `${pct0(totRolling / totLeased)} of leased` : undefined, onClick: () => setView("expiring") },
        { label: "LOIs", value: String(desk.length), onClick: () => setView("letters"),
          note: Number.isFinite(firstDue) ? `Answer by ${monthLabel(firstDue)}` : undefined, tone: firstDue <= q && "warn" },
      ]} />
      <ViewSwitch<View>
        label="Leasing"
        on={view}
        set={setView}
        views={[
          { id: "roll", label: "Rent roll", n: leases.length },
          { id: "expiring", label: "Expiring", n: expiring },
          { id: "vacant", label: "Vacant", n: vacant.length },
          { id: "letters", label: "LOIs", n: desk.length },
          { id: "policy", label: "Policy" },
        ]}
      />
      {view === "roll" && (
        <>
          <RentRoll leases={leases} game={game} q={q} go={go}
            answer={(l) => { if (l.stage !== "countered" && !l.countered) useStore.getState().setLoiFocus(l.id); setView("letters"); }}
            empty={!rows.length ? NO_BUILDINGS : totLeased > 0 ? `No commercial leases. ${sf(totLeased)} leased as apartments.` : "No tenants"} />
          <LeasedFees fees={leasedFees} go={go} />
          {ind.rows.length > 0 && (
            <Fold id="leasing:sectors" title="Commercial rent by sector" summary={shrinking > 0 ? `${(shrinking * 100).toFixed(0)}% contracting` : undefined}>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Sector</th><th className="num">Share</th><th className="num">Rent/yr</th>
                    <th className="num">Space</th><th className="num">Tenants</th><th>Trend</th>
                  </tr>
                </thead>
                <tbody>
                  {ind.rows.map((r) => (
                    <tr key={r.sector} className={r.stress > 0.4 ? "dim" : ""}>
                      <td>{INDUSTRY_LABEL[r.sector]}</td>
                      <td className="num">{(r.share * 100).toFixed(0)}%</td>
                      <td className="num">{usd(r.income)}</td>
                      <td className="num">{sf(r.sf)}</td>
                      <td className="num">{r.tenants}</td>
                      <td className={r.phase === "bust" ? "neg" : "dim"}>
                        {r.phase === "boom" ? "expanding" : r.phase === "bust" ? "contracting" : "steady"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Fold>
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
      {view === "vacant" && <Buildings rows={vacant} none={rows.length ? "No vacant space" : NO_BUILDINGS} go={go} />}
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
      cell: (r) => <span title={`${tenantTrade(game, r.t)}${r.t.quality !== undefined ? `, quality ${r.t.quality}/100` : ""}`}><BizLink t={r.t} />{r.t.renewal && <span className="dim" title={`Renewed: ${renewalAhead(r.t)}`}>, renewed</span>}</span>,
    },
    { id: "addr", label: "Building", get: (r) => r.addr },
    { id: "sector", label: "Industry", get: (r) => tenantTrade(game, r.t), hidden: true },
    { id: "credit", label: "Credit", title: "Tenant credit: A strongest, C weakest.", get: (r) => r.t.credit, cell: (r) => CREDIT_LABEL[r.t.credit] ?? "" },
    { id: "sf", label: "sf", get: (r) => r.t.sf, fmt: "n" },
    { id: "rent", label: "$/sf", get: (r) => r.t.rentPsf, fmt: "psf" },
    { id: "vs", label: "vs market", get: vs, fmt: "pctd", tone: (r) => rollTone(vs(r)) },
    {
      id: "recov", label: "Expenses", get: (r) => recoveryOf(r.t), hidden: true,
      cell: (r) => { const rv = recoveryOf(r.t); return rv === "nnn" ? <span>NNN</span>
        : rv === "base" ? <span title={`Tenant pays OpEx above $${(r.t.baseStopPsf ?? 0).toFixed(2)}/sf.`}>Base-year stop</span>
          : <span>Full gross</span>; },
    },
    { id: "end", label: "Expires", get: (r) => r.t.endM, cell: (r) => <span className="mono">{monthLabel(r.t.endM)}</span>, tone: (r) => (r.t.endM - q <= 6 ? "warn" : undefined) },
    { id: "left", label: "Mo left", get: (r) => r.t.endM - q, fmt: "n", hidden: true },
  ];
  return (
    <DataTable id="leasing-book" cols={cols} rows={leases} rowKey={(r) => r.key}
      initialSort={{ col: "end", dir: 1 }} empty={empty} maxHeight={560}
      onRow={(r) => go(r.bbl)}
      actions={!leases.some((l) => l.loi) ? undefined : (r) => {
        const loi = r.loi;
        if (!loi) return null;
        // The letter opens with its terms and cost: signing from here cut a rent by a quarter in one click.
        const what = loi.kind === "expansion" ? "to take more space" : loi.kind === "renewal" ? "to renew" : "";
        return (
          <button type="button" className="btn btn-mini"
            title={`${loi.name} offers $${loi.rentPsf.toFixed(2)}/sf ${what} for ${+(loi.termM / 12).toFixed(1)} years (now $${r.t.rentPsf.toFixed(2)}), ${signingWords(loi, letterRead(game, parcels, loi).bill)}. Answer by ${monthLabel(loi.expiresM - 1)}.`}
            onClick={() => answer(loi)}>Open LOI</button>
        );
      }} />
  );
}

function LeasedFees({ fees, go }: { fees: { h: Holding; gl: { tenant: string; rentYr: number; endM: number }; rec: ParcelRecord | null | undefined }[]; go: (bbl: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game);
  if (!fees.length || !game) return null;
  return (
    <div className="page-section">
      <div className="page-section-head">Ground leases</div>
      <table className="tbl">
        <thead>
          <tr><th>Property</th><th>Leaseholder</th><th className="num">Ground rent/yr</th><th className="num">Reverts</th></tr>
        </thead>
        <tbody>
          {fees.map(({ h, gl, rec }) => (
            <tr key={h.bbl} onClick={() => go(h.bbl)}>
              <td><OwnerMark game={game} bbl={h.bbl} />{rec?.address ?? h.bbl}</td>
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

/** The use with the most empty space: the one whose asking rent the Vacant list shows and sets. */
function emptiest(r: BookRow): BuiltClass {
  const { rec, h } = r, own = dominantUse(rec) as BuiltClass;
  const empty = (u: BuiltClass) => (u === "multifamily" ? useRentableSf(rec, u) * (1 - (h.occ ?? 0))
    : useRentableSf(rec, u) - h.tenants.reduce((a, t) => a + ((t.use ?? own) === u ? t.sf : 0), 0));
  return (usesOf(rec) as BuiltClass[]).reduce((a, u) => (empty(u) > empty(a) + 1 ? u : a), own);
}
function askOf(game: GameState, r: BookRow, pct?: number): number {
  const u = emptiest(r), h = pct === undefined ? r.h : { ...r.h, stanceBy: { ...r.h.stanceBy, [u]: askStanceOfPct(pct) } };
  return u === "multifamily" ? flatsAskPsf(r.rec, game.econ, h) : currentAskPsfYr(r.rec, game.econ, h, u);
}

/** The asking rent on a row, moved 5% at a click; nothing changes until Set. */
function AskCell({ r }: { r: BookRow }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const u = emptiest(r), many = usesOf(r.rec).length > 1, other = u !== dominantUse(r.rec);   // named only where the Type column does not
  const saved = askPctOfStance(stanceOf(r.h, u));
  const [draft, setDraft] = useState<{ from: number; pct: number } | null>(null);
  const pct = draft && draft.from === saved ? draft.pct : saved;
  // a new rent is priced by the engine a moment later on the desktop: the last price stands until then
  const last = useRef(0);
  const { value, placeholder } = withReadStatus(() => askOf(game, r, pct));
  if (!placeholder) last.current = value;
  const step = (d: number) => setDraft({ from: saved, pct: Math.max(ASK_MIN_PCT, pct + d) });
  const where = r.rec.address || r.h.bbl;
  return (
    <span className="lz-ask" onClick={(e) => e.stopPropagation()}>
      <button type="button" className="btn btn-mini" aria-label={`Asking rent at ${where}, down 5%`} onClick={() => step(-5)}>−5%</button>
      <span className={pct !== saved ? "lz-ask-new" : ""}>${(placeholder ? last.current : value).toFixed(2)}{other && <span className="dim"> {USE_WORD[u]}</span>}</span>
      <button type="button" className="btn btn-mini" aria-label={`Asking rent at ${where}, up 5%`} onClick={() => step(5)}>+5%</button>
      <button type="button" className="btn btn-mini" style={{ visibility: pct === saved ? "hidden" : undefined }}
        onClick={() => useStore.getState().stance(r.h.bbl, askStanceOfPct(pct), many ? u : undefined)}>Set</button>
    </span>
  );
}
const USE_WORD: Record<BuiltClass, string> = { office: "office", retail: "retail", multifamily: "apartments", industrial: "industrial" };

/** Each building with space to let: occupancy, empty space, rent in place against market. */
function Buildings({ rows, none, go }: { rows: BookRow[]; none: string; go: (bbl: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const { broker } = useStore.getState();
  const q = game.month;
  const avg = (r: BookRow) => (r.leased > 0 ? r.rentRoll / r.leased : 0);
  const gap = (r: BookRow) => (avg(r) > 0 && r.mkt > 0 ? avg(r) / r.mkt - 1 : null);
  const cols: Col<BookRow>[] = [
    { id: "addr", label: "Property", get: (r) => r.rec.address },
    { id: "type", label: "Type", get: (r) => useLabel(r.rec), hidden: true },
    { id: "bsf", label: "GSF", get: (r) => r.rec.bldgArea, fmt: "n", hidden: true },
    {
      id: "occ", label: "Occupancy", get: (r) => r.occ, num: true, 
      cell: (r) => {
        // WHY A FLAT EMPTIED: the households that left this month (households.ts)
        const id = game.households?.flatWhy?.[r.h.bbl];
        const ev = whyGet(game, id);
        const n = ev && ev.m === game.month ? ev.n?.households ?? 0 : 0;
        return (
          <span title={occTitle(r.or)}>
            {occLabel(r.or)}
            {n > 0 && <span className="dim">, {n} moved out <WhyButton id={id} /></span>}
          </span>
        );
      },
    },
    { id: "vac", label: "Vacant sf", get: (r) => r.empty, fmt: "n" },
    { id: "ask", label: "Asking rent", title: "New leases. Asking rent on comparable space plus or minus your setting.", num: true, get: (r) => askOf(game, r) || null, cell: (r) => <AskCell r={r} /> },
    { id: "avg", label: "Avg rent", get: (r) => avg(r) || null, fmt: "psf", hidden: true },
    { id: "mkt", label: "Market rent, net", title: "What new leases sign at after free rent and TI. Asking rent is before them.", get: (r) => r.mkt || null, fmt: "psf" },
    { id: "gap", label: "vs market", get: gap, fmt: "pctd", hidden: true },
    // off by default: the page's tiles and Portfolio have both, and the list is about what is empty
    { id: "roll", label: "Rent/yr", get: (r) => r.rentRoll, fmt: "usd", hidden: true },
    { id: "walt", label: "WALT", get: (r) => (r.commercial && r.h.tenants.length ? walt(r.h, q) : null), num: true, hidden: true,
      cell: (r) => (r.commercial && r.h.tenants.length ? `${walt(r.h, q).toFixed(1)} yr` : "") },
    { id: "rolling", label: "Expiring, 12 mo", get: (r) => r.rolling || null, fmt: "n", hidden: true },
    {
      id: "status", label: "Status",
      get: (r) => [
        r.h.broker ? "broker" : "",
        r.h.autoLease ? "auto-lease" : "",
        r.notReady ? "TI work" : "",
        r.h.deliveredM !== undefined && q - r.h.deliveredM <= 30 ? "new" : "",
      ].filter(Boolean).join(", ") || null,
    },
  ];
  return (
    <DataTable id="leasing-bldgs" cols={cols} rows={rows} rowKey={(r) => r.h.bbl}
      initialSort={{ col: "vac", dir: -1 }} empty={none} maxHeight={560} onRow={(r) => go(r.h.bbl)}
      actions={(r) => (r.h.broker
        ? <button type="button" className="btn btn-mini" title={`New leases go back to ${pct0(TENANT_REP_FEE)} of rent. Fewer tours.`}
            onClick={() => broker(r.h.bbl, false)}>Drop broker</button>
        : r.commercial && r.toLet > 0.5
          ? <button type="button" className="btn btn-mini" title={BROKER_COST}
              onClick={() => broker(r.h.bbl, true)}>Hire broker</button>
        : null)} />
  );
}

/** The letters themselves: the same cards, same predicate, same order as Deals. */
function Letters({ desk, go }: { desk: LOI[]; go: (bbl: string) => void }) {
  return !desk.length ? <div className="dim lz-none">No open LOIs</div> : <LoiGrid lois={desk} go={go} />;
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
    const space = (["office", "retail", "industrial"] as const).reduce((a, u) => a + useSf(r.rec, u), 0);
    const max = r.h.autoCaps?.maxSf ?? game.autoCaps?.maxSf ?? Infinity;
    return n + game.lois.filter((l) => l.bbl === r.h.bbl && l.sf < max && !(l.sf >= 10_000 && l.sf >= 0.25 * space || l.kind === "renewal" && l.sf > space / 2)).length;
  }, 0);
}
const answeredNow = (n: number) => `${n} pending LOI${n === 1 ? "" : "s"} answered at once`;

function Policy({ rows, go }: { rows: BookRow[]; go: (bbl: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const book = rows.filter((r) => r.commercial);
  const on = book.filter((r) => r.h.autoLease).length;
  const allOn = book.length > 0 && on === book.length;
  const caps = game.autoCaps ?? {};
  const setCaps = useStore.getState().autoCaps;
  const yr = autoLeaseYear(game);
  const settled = yr.signed + yr.passed + yr.walked + yr.referred + yr.granted + yr.refused;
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
            title="Signs at the asking rent, or a little under after long vacancy, and counters once.">
            Auto-lease, {on} of {book.length} buildings
          </div>
          <Opt label="All buildings" title={allOn ? undefined : "Pending LOIs are answered at once, and signing costs cash."}>
            <button type="button" className={"btn btn-sm" + (allOn ? " btn-on" : "")} aria-pressed={allOn}
              onClick={() => {
                // the whole book on (or off) is the instruction for the next deed too
                useStore.getState().autoLease(book.map((r) => r.h.bbl), !allOn);
                useStore.getState().autoLeaseNew(!allOn);
              }}>{allOn ? "On" : "Off"}</button>
            {now > 0 && <span className="ops-choice-read">{answeredNow(now)}</span>}
          </Opt>
          <Opt label="Free rent" title="Maximum months free per lease year. A building's own limit applies first.">
            <FreeCapStepper caps={caps} set={setCaps} />
          </Opt>
          <Opt label="TI" title="Maximum TI, in months of rent per lease year. A building's own limit applies first.">
            <TiCapStepper caps={caps} set={setCaps} />
          </Opt>
          <Opt label="Rent floor">
            <button type="button" className={"btn btn-sm" + (caps.mkt ? " btn-on" : "")} aria-pressed={!!caps.mkt}
              onClick={() => setCaps({ ...caps, mkt: !caps.mkt })}>{caps.mkt ? "Market rent" : "Off"}</button>
          </Opt>
          <Opt label="Size limit">
            <SfLimitStepper value={caps.maxSf} set={(maxSf) => setCaps({ ...caps, maxSf })} />
            <span className="ops-choice-read">{MAJOR_LEASES} come to you</span>
          </Opt>
          <Opt label="New buildings">
            <button type="button" className={"btn btn-sm" + (newOn ? " btn-on" : "")} aria-pressed={newOn}
              onClick={() => useStore.getState().autoLeaseNew(!newOn)}>{newOn ? "On" : "Off"}</button>
          </Opt>
          <Opt label="Last 12 mo">
            <span className="ops-choice-read mono">
              {!settled ? "none" : [
                yr.signed ? `${yr.signed} signed at ${pct0(yr.deal)} of asking` : "0 signed",
                yr.under ? `${yr.under} below 90% of asking` : "",
                `${yr.passed} declined`, `${yr.walked} walked`, `${yr.referred} referred to you`,
                yr.granted + yr.refused ? `tenant requests: ${yr.granted} granted, ${yr.refused} declined` : "",
              ].filter(Boolean).join(", ")}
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
  const differs = (r: BookRow) => (r.h.stance ?? 0) !== (house.stance ?? 0)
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
      <div className="page-section-head lz-head">
        <span>Exceptions, {shown.length}</span>
        {rest.length > 0 && (
          <select className="lz-pick" value="" aria-label="Add exception"
            onChange={(e) => e.target.value && setExtra((x) => [...x, e.target.value])}>
            <option value="">Add exception</option>
            {rest.map((r) => <option key={r.h.bbl} value={r.h.bbl}>{r.rec.address || r.h.bbl}</option>)}
          </select>
        )}
      </div>
      {!shown.length && <div className="dim lz-none">{rows.length ? "None" : "None"}</div>}
      {shown.map((r) => {
        const own = r.h.autoLease ? r.h.autoCaps : undefined;
        return (
          <div key={r.h.bbl} className="lz-ovr">
            <div className="lz-ovr-head">
              <a onClick={() => go(r.h.bbl)}><OwnerMark game={game} bbl={r.h.bbl} /><b>{r.rec.address || r.h.bbl}</b></a>
              <span className="dim">{[
                (r.h.stance ?? 0) !== (house.stance ?? 0) ? `rents ${stanceWord(r.h.stance ?? 0).toLowerCase()}` : "",
                (r.h.service ?? 0) !== house.service ? `service ${serviceSpec(r.h.service).label.toLowerCase()}` : "",
                (r.h.plan ?? 1) !== house.plan ? `upkeep ${planSpec(r.h.plan).label.toLowerCase()}` : "",
                r.commercial && !!r.h.autoLease !== newOn ? `auto-lease ${r.h.autoLease ? "on" : "off"}` : "",
              ].filter(Boolean).join(", ") || "Standard"}{own?.free !== undefined ? `, free rent max ${own.free.toFixed(1)} mo per lease yr` : ""}{own?.ti !== undefined ? `, TI max ${own.ti.toFixed(1)} mo of rent per lease yr` : ""}</span>
              {differs(r) && (
                <button type="button" className="btn btn-mini" title={r.commercial && !r.h.autoLease && newOn && lettersAnswered(game, [r]) ? `. ${answeredNow(lettersAnswered(game, [r]))}` : undefined} onClick={() => reset(r)}>Use standard</button>
              )}
            </div>
            <div className="ops-choice">
              <span className="ops-choice-k">Asking rents</span>
              <AskNudge small label={`Asking rents at ${r.rec.address}`} stance={r.h.stance ?? 0} set={(v) => useStore.getState().stance(r.h.bbl, v)} />
              <button type="button" className={"btn btn-sm" + (r.h.autoLease ? " btn-on" : "")} aria-pressed={!!r.h.autoLease}
                title={r.h.autoLease ? autoLeaseRule(game, r.h, r.rec) : lettersAnswered(game, [r]) ? `${answeredNow(lettersAnswered(game, [r]))}.` : undefined}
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
    <Opt label="Minimum lease" title="New commercial leases only. Renewals, expansions, full-vacancy leases and apartments are exempt.">
      <input type="number" step="500" min="0" value={v} placeholder="any" className="lz-num"
        aria-label="Minimum lease, sf"
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && changed) useStore.getState().minLeaseAll(n); }} />
      <span className="ops-choice-read">sf</span>
      <button type="button" className="btn btn-sm" disabled={!changed}
        title={changed ? undefined : house ? "Already set" : "No minimum set"}
        onClick={() => useStore.getState().minLeaseAll(n)}>
        {n > 0 ? "Set for all" : "Clear"}
      </button>
    </Opt>
  );
}

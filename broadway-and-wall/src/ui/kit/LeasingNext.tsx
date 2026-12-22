/**
 * LEASING, ITS OWN PLACE (owner: "much easier to digest, negotiate, counter,
 * accept — a smooth leasing system").
 *
 * Offers: every letter on the desk as a card — who, where, the rent against
 * the market, the term and the concessions, what signing costs — with Sign,
 * Counter (the same dials as the pop-up, LoiCounterDraft) and Decline on the
 * card. Expiring: the roll across the book, soonest first. Vacancy: each
 * building's empty space with its auto-lease rule beside it.
 */
import { useMemo, useState } from "react";
import { dominantUse } from "@/iface/gen/mix";
import { nativeReadsVersion } from "@/iface/runtime";
import { useStore } from "@/state/store";
import type { BuiltClass, GameState, LOI } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { CREDIT_LABEL } from "@/shared/types";
import { initialCondition, marketRentPsfYr, resolveRec } from "@/iface/gen/value";
import { blendExtendQuote, exclusiveFeeRate, loiSigningCash, marketRentFor, occupancyRead, vacantSf } from "@/iface/gen/leasing";
import { LoiCounterDraft, loiMarketPsf } from "@/ui/panels/LoiNegotiate";
import { fundableNow } from "@/iface/gen/credit";
import { usd } from "@/ui/format";
import { DataTable, Stat, StatStrip, type Col, rollTone } from "./DataTable";
import { Figure, fmtFig } from "./Figure";
import { LeasingPlan } from "./FileTabs";
import { BizLink } from "@/ui/BizSheet";

const sel = (bbl: string) => useStore.getState().select(bbl);

function OfferCard({ game, parcels, loi }: { game: GameState; parcels: ParcelTable; loi: LOI }) {
  const [countering, setCountering] = useState(false);
  const [said, setSaid] = useState<{ text: string; ok: boolean } | null>(null);
  const rec = resolveRec(parcels, game, loi.bbl);
  const h = game.holdings[loi.bbl];
  const market = loiMarketPsf(game, parcels, loi);
  const fee = h ? exclusiveFeeRate(h, loi) : undefined;
  const cost = loiSigningCash(loi, fee);
  const short = Math.max(0, Math.ceil((cost - game.cash) / 1000) * 1000);
  const vs = market > 0 ? loi.rentPsf / market - 1 : 0;
  const verdict = vs > 0.02 ? "Above market" : vs < -0.05 ? "Below market" : "At market";
  const tone = vs > 0.02 ? "pos" : vs < -0.05 ? "neg" : "";
  const respond = async (a: "accept" | "decline") => {
    const r = await useStore.getState().respondLoi(loi.id, a, short > 0);
    if (r.msg) setSaid({ text: r.msg, ok: r.ok });
  };
  const years = loi.termM / 12;
  return (
    <div className="ls-card">
      <div className="ls-card-head">
        <div>
          <b>{loi.name}</b> <span className="nx-chip nx-chip-teal">{loi.kind}</span>
          <div className="nx-dim ls-sub">
            <a onClick={() => sel(loi.bbl)}>{rec?.address ?? loi.bbl}</a> · {loi.sector} · {CREDIT_LABEL[loi.credit] ?? loi.credit} credit
          </div>
        </div>
        <span className={"ls-verdict " + tone}>{verdict}</span>
      </div>
      <div className="ls-figs">
        <div><small>Space</small>{Math.round(loi.sf).toLocaleString()} sf</div>
        <div><small>Rent</small>${loi.rentPsf.toFixed(2)}<span className={"ls-vs " + tone}>{fmtFig(vs, "pct")}</span></div>
        <div><small>Market</small>${market.toFixed(2)}</div>
        <div><small>Term</small>{years.toFixed(years % 1 ? 1 : 0)} yr</div>
        <div><small>TI</small>${loi.tiPsf.toFixed(0)}/sf</div>
        <div><small>Free rent</small>{loi.freeM} mo</div>
        <div><small>Rent / yr</small>{usd(loi.rentPsf * loi.sf)}</div>
        <div><small>To sign</small>{usd(cost)}</div>
      </div>
      <div className="ls-bar" title="Rent vs market">
        <i style={{ width: `${Math.max(4, Math.min(100, (loi.rentPsf / Math.max(market, 0.01)) * 66))}%` }} className={tone} />
        <span style={{ left: "66%" }} />
      </div>
      {said ? (
        <div className={"ls-said " + (said.ok ? "pos" : "neg")}>{said.text}</div>
      ) : countering ? (
        <LoiCounterDraft loi={loi} market={market} feeRate={fee} fundShort={short > 0}
          onSend={async (c) => { const r = await useStore.getState().respondLoi(loi.id, "counter", short > 0, c); if (r.msg) setSaid({ text: r.msg, ok: r.ok }); setCountering(false); }}
          onBack={() => setCountering(false)} />
      ) : (
        <div className="ls-acts">
          <span className="nx-dim mono">answer by {monthLabel(loi.expiresM - 1)}{short > 0 ? ` · draws ${usd(short)} on the line` : ""}</span>
          <button type="button" className="btn" onClick={() => respond("decline")}>Decline</button>
          <button type="button" className="btn" onClick={() => setCountering(true)}>Counter</button>
          <button type="button" className="btn btn-buy" onClick={() => respond("accept")}>Sign</button>
        </div>
      )}
    </div>
  );
}

export function LeasingOffers() {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const lois = [...game.lois].filter((l) => !game.holdings[l.bbl]?.groundLeased).sort((a, b) => a.expiresM - b.expiresM);
  const sf = lois.reduce((a, l) => a + l.sf, 0);
  const rent = lois.reduce((a, l) => a + l.sf * l.rentPsf, 0);
  return (
    <div className="nx-place">
      <StatStrip>
        <Stat label="Letters"><Figure value={lois.length} fmt="n" /></Stat>
        <Stat label="Space asked"><Figure value={sf} fmt="n" text={`${Math.round(sf).toLocaleString()} sf`} /></Stat>
        <Stat label="Rent / yr"><Figure value={rent} fmt="usd" /></Stat>
      </StatStrip>
      {lois.length === 0 && <div className="nx-none">No letters yet</div>}
      <div className="ls-cards">
        {lois.map((l) => <OfferCard key={l.id} game={game} parcels={parcels} loi={l} />)}
      </div>
    </div>
  );
}

interface RollRow { key: string; bbl: string; addr: string; name: string; fid?: number; sf: number; rent: number; mkt: number; endM: number; idx: number }

export function LeasingExpiring() {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const ext = useMemo(() => new Map<string, ReturnType<typeof blendExtendQuote>>(), [nativeReadsVersion(), game, parcels]);
  const rows = useMemo(() => {
    const out: RollRow[] = [];
    for (const h of Object.values(game.holdings)) {
      const rec = resolveRec(parcels, game, h.bbl);
      if (!rec) continue;
      h.tenants.forEach((t, i) => {
        if (t.endM - game.month > 36) return;
        // the market rent for this tenant's own space, as on the Rent roll
        const mkt = marketRentFor(game.econ, rec, h, (t.use ?? dominantUse(rec)) as BuiltClass, "effective");
        const q = h.groundLeased ? null : blendExtendQuote(game, rec, h, i);
        out.push({ key: `${h.bbl}:${i}`, bbl: h.bbl, addr: rec.address || h.bbl, name: t.name, fid: t.fid, sf: t.sf, rent: t.rentPsf, mkt, endM: t.endM, idx: i });
        ext.set(`${h.bbl}:${i}`, q);
      });
    }
    return out;
  }, [nativeReadsVersion(), game, parcels]);
  // WHAT GOING TO THE TENANT EARLY WOULD COST, ON THE ROW (owner, 2026-11-13:
  // "when a tenant is 1.5 years out, reach out and ask if they want to
  // extend"). The button was there with no terms beside it and answered an
  // error for most tenants. Each row now carries the offer the tenant would
  // sign today (its rent, the years it adds, the commission) or why there is none.
  const have = fundableNow(game, parcels);
  const tooDear = (r: RollRow) => (ext.get(r.key)?.cost ?? 0) > have;
  const noExt = (r: RollRow) => r.endM - game.month <= 9
    ? "Too close to the end of the lease to extend early. The tenant will write to you about renewing."
    : "This tenant would not sign an early extension today";
  const cols: Col<RollRow>[] = [
    { id: "name", label: "Tenant", get: (r) => r.name, cell: (r) => <span className="nx-strong-cell"><BizLink t={r} /></span> },
    { id: "addr", label: "Building", get: (r) => r.addr },
    { id: "sf", label: "sf", get: (r) => r.sf, fmt: "n" },
    { id: "rent", label: "$/sf", get: (r) => r.rent, fmt: "psf" },
    { id: "vs", label: "vs mkt", get: (r) => (r.mkt > 0 ? r.rent / r.mkt - 1 : null), fmt: "pct", tone: (r) => rollTone(r.mkt > 0 ? r.rent / r.mkt - 1 : null) },
    { id: "end", label: "Expires", get: (r) => r.endM, cell: (r) => <span className="mono">{monthLabel(r.endM)}</span>, tone: (r) => (r.endM - game.month <= 12 ? "neg" : undefined) },
    { id: "left", label: "Months left", get: (r) => r.endM - game.month, fmt: "n" },
    { id: "ext", label: "Extend early", get: (r) => ext.get(r.key)?.addM ?? null,
      cell: (r) => {
        const q = ext.get(r.key);
        return q
          ? <span className="mono lz-ext" title={`${r.name} would sign today: $${q.newRent.toFixed(2)}/sf (now $${q.current.toFixed(2)}) and ${Math.round(q.addM / 12)} more years, to ${monthLabel(q.newEndM)}. The commission of ${fmtFig(q.cost, "usd")} is paid now.${
              q.giveUp <= 0 ? "" : q.newRent < q.current ? ` The lower rent costs you ${fmtFig(q.giveUp, "usd")} until the old lease would have ended.`
                : ` The rent is under market: over the added years that is ${fmtFig(q.giveUp, "usd")} less than market rent pays.`}`}>
              ${q.newRent.toFixed(2)}/sf · {Math.round(q.addM / 12)} more yrs · costs {fmtFig(q.cost, "usd")}
            </span>
          : <span className="nx-dim" title={noExt(r)}>—</span>;
      } },
  ];
  return (
    <div className="nx-place">
      <StatStrip>
        <Stat label="Ending in 3 yrs"><Figure value={rows.length} fmt="n" text={`${rows.length} lease${rows.length === 1 ? "" : "s"}`} /></Stat>
      </StatStrip>
      <DataTable id="leasing-roll" cols={cols} rows={rows} rowKey={(r) => r.key} initialSort={{ col: "end", dir: 1 }} empty="No lease ends in the next three years"
        onRow={(r) => sel(r.bbl)}
        actions={(r) => <button type="button" className="btn" disabled={!ext.get(r.key) || tooDear(r)}
          title={tooDear(r) ? `The commission is ${fmtFig(ext.get(r.key)!.cost, "usd")}. Your cash and line of credit come to ${fmtFig(Math.max(0, have), "usd")}.`
            : ext.get(r.key) ? `Signs today on the terms in this row, and costs ${fmtFig(ext.get(r.key)!.cost, "usd")} (blend and extend)` : noExt(r)}
          onClick={(e) => { e.stopPropagation(); useStore.getState().extendLease(r.bbl, r.idx); }}>Extend early</button>} />
    </div>
  );
}

export function LeasingVacancy() {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const bldgs = Object.values(game.holdings).flatMap((h) => {
    const rec = resolveRec(parcels, game, h.bbl);
    if (!rec || !rec.bldgArea || h.groundLeased || game.developments[h.bbl]) return [];
    return [{ h, rec, vac: vacantSf(rec, h), occ: occupancyRead(rec, h).lettableOcc, mkt: marketRentPsfYr(rec, game.econ, h.condition ?? initialCondition(rec)) }];
  }).sort((a, b) => b.rec.bldgArea - a.rec.bldgArea);   // biggest building first (owner)
  return (
    <div className="nx-place">
      {bldgs.length === 0 && <div className="nx-none">No leasable buildings</div>}
      {bldgs.map(({ h, rec, vac, occ, mkt }) => (
        <div className="ls-vac" key={h.bbl}>
          <div className="ls-vac-head">
            <a onClick={() => sel(h.bbl)}><b>{rec.address || h.bbl}</b></a>
            <span className="nx-dim">{rec.class}</span>
            <span><small>Occ</small> {fmtFig(occ, "pct")}</span>
            <span><small>Vacant</small> {Math.round(vac).toLocaleString()} sf</span>
            <span><small>Market</small> ${mkt.toFixed(2)}</span>
          </div>
          <LeasingPlan h={h} bbl={h.bbl} />
        </div>
      ))}
    </div>
  );
}

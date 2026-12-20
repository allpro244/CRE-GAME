/**
 * THE PROPERTY OVERVIEW, LAID OUT LIKE AN OFFERING MEMO (owner, 2026-12-01:
 * "what really matters about a property tends to be in small font or doesn't
 * exist"). A buyer, a lender or an owner opening a building wants the same
 * things in the same order: what it is worth and earns, how full it is, what
 * the tenants pay against the market, how long they are signed for and whether
 * the address is getting better; then the working behind each of those.
 *
 * Six large figures on top (`KeyFigures`, the page header on every tab), then
 * six compact sections (`PropertyMemo`, the Overview tab): the building,
 * location and demand, tenants, income and expenses, debt and equity, and the
 * valuation. Every number is read off the engine's own accessors — the same
 * `inPlace` roll the lender and the Market tape price, the same
 * `operatingStatement` the month's cash runs on — so this page can never
 * disagree with another one about the same building. A building nobody has
 * shown you a roll for is priced off the market model and every figure says
 * "estimate".
 */
import { useMemo, type ReactNode } from "react";
import { useStore } from "@/state/store";
import type { GameState, Holding, BuiltClass, Condition } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { CREDIT_LABEL, START_YEAR } from "@/shared/types";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { CLASS_LABEL } from "@/data/types";
import { initialCondition, initialCondIdx, resolveRec, marketAppraisal, marketValueBridge, inPlace, operatingStatement, noiLines, remainingAbatement, marketRentPsfYr, useRentPsfYr, flatsRollPsf, flatsMarkPsf, rentableSf, rentableRatio, plateOf, useRentableSf, scoreParts, buildingScore, assetValue, landValue, propertyTaxYr, recoveryOf } from "@/iface/gen/value";
import { DEV_MARGIN } from "@/shared/value";
import { maxBuildable, replacementCost } from "@/iface/gen/dev";
import { farMaxFor } from "@/iface/gen/proforma";
import { ownReadOf, streetReader } from "@/iface/gen/plans";
import { streetBestBid } from "@/iface/gen/propmarket";
import { dscr, ltv, ltvTested, loanLender } from "@/iface/gen/debt";
import { demandNow, blockReport } from "@/iface/gen/demand";
import { walt, unitStatus, avgUnitSf, unlettableRemainderSf } from "@/iface/gen/leasing";
import { returnsToDate } from "@/iface/gen/standing";
import { propertyTimeline } from "@/iface/gen/history";
import { syndicateView } from "@/iface/gen/syndicate";
import { submarkets, legVacancy, legRent, availability } from "@/iface/gen/space";
import { uses as usesOf, isMixedUse, mixName, dominantUse, districtLabel } from "@/iface/gen/mix";
import { USE_WORD } from "@/shared/mix";
import { stacksOf } from "@/iface/gen/plates";
import { usd, sf, pctSigned } from "@/ui/format";
import { bridgeTitle } from "@/ui/panels/ValueBridge";
import { WhyButton } from "@/ui/WhyChain";
import { capWhy, valueLead, rentWhy, rentLead, taxWhy } from "@/ui/whyLinks";
import { BizLink } from "@/ui/BizSheet";
import { Neighbourhood, occRead, occLabel, occTitle, useLabel, band } from "@/ui/panels/shared";
import "@/ui/cleanup-overview.css";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion, withReadStatus } from "@/iface/runtime";

const pc0 = (x: number) => `${Math.round(x * 100)}%`;
const pc1 = (x: number) => `${(x * 100).toFixed(1)}%`;
const psf = (x: number) => `$${x.toFixed(2)}`;
/** a price per foot: whole dollars, the way a value or a cost is quoted */
const psf0 = (x: number) => `$${Math.round(x).toLocaleString()}`;
/** a signed $/sf cell with a real minus */
const psfCell = (x: number) => (x < -0.005 ? "\u2212" : "") + Math.abs(x).toFixed(2);
const COND_WORD: Record<Condition, string> = { obsolete: "Obsolete", worn: "Worn", standard: "Standard", good: "Good" };

/** Everything the memo reads, computed once per render. Null for anything that is not a standing building you could let. */
export interface MemoRead {
  rec: ParcelRecord; bbl: string; h: Holding | undefined;
  cond: Condition; condIdx: number | undefined;
  value: number; appraisalPending: boolean; ask: number | null; price: number;
  listing: GameState["listings"][number] | undefined;
  /** the roll: yours, the seller's disclosure, or null (the market model) */
  roll: Holding | null; disclosed: boolean; estimate: boolean;
  noi: number; occ: number;
  rentable: number;
  /** area-weighted in-place rent across let feet (commercial leases + occupied flats), and the market on the same feet */
  inPlaceRent: number | null; marketOnLet: number | null; marketRent: number;
  waltYrs: number | null; flatsOnly: boolean;
  demand: number;
}

export function readMemo(game: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string): MemoRead {
  const h = game.holdings[bbl];
  const listing = h ? undefined : game.listings.find((l) => l.bbl === bbl);
  const { value: { cond, value }, pending: appraisalPending } = withReadStatus(() => {
    const cond = h?.condition ?? initialCondition(rec);
    return { cond, value: marketAppraisal(game, rec, bbl, cond, parcels) };
  });
  const ask = listing?.ask ?? null;
  const price = ask ?? value;
  const ip = inPlace(rec, game, bbl, value);
  const roll = ip.h;
  // the roll's own condition index (yours, or the one the deed conveys); none for the market model, which reads the class's default
  const condIdx = roll?.condIdx;
  const rentable = rentableSf(rec);
  const marketRent = marketRentPsfYr(rec, game.econ, roll?.condition ?? cond, roll?.condIdx);
  const legs = usesOf(rec);
  const mktFor = (u: BuiltClass) => legs.length <= 1 ? marketRent : useRentPsfYr(rec, game.econ, roll?.condition ?? cond, u, roll?.condIdx);
  let inPlaceRent: number | null = null, marketOnLet: number | null = null, waltYrs: number | null = null;
  if (roll) {
    let let_ = 0, rent = 0, mkt = 0;
    for (const t of roll.tenants) {
      let_ += t.sf; rent += t.sf * t.rentPsf; mkt += t.sf * mktFor((t.use ?? dominantUse(rec)) as BuiltClass);
    }
    // THE FLATS COUNT TOO (Market's rollRead): an apartment building has no
    // lease-by-lease roll, only the flats' occupancy and the rent they pay;
    // their mark is where that roll re-lets (flatsMarkPsf), not the blend.
    const resLet = useRentableSf(rec, "multifamily") * (roll.occ ?? 0);
    if (resLet > 0) {
      let_ += resLet; rent += resLet * flatsRollPsf(rec, game.econ, roll); mkt += resLet * flatsMarkPsf(rec, game.econ, roll);
    }
    if (let_ > 0) { inPlaceRent = rent / let_; marketOnLet = mkt / let_; }
    if (roll.tenants.length > 0) waltYrs = walt(roll, game.month);
  }
  const occ = roll ? occRead(rec, roll).lettableOcc : ip.occ;
  return {
    rec, bbl, h, cond: roll?.condition ?? cond, condIdx, value, appraisalPending, ask, price, listing,
    roll, disclosed: !!roll, estimate: !roll,
    noi: ip.noi, occ, rentable,
    inPlaceRent, marketOnLet, marketRent, waltYrs,
    flatsOnly: useRentableSf(rec, "multifamily") > 0,
    demand: demandNow(game, rec),
  };
}

/** A large figure with its one-line context underneath. The Big tile, plus the sub-line. */
function KeyFig({ label, value, sub, title, bad, warn, est, why }: {
  label: string; value: string; sub?: ReactNode; title?: string; bad?: boolean; warn?: boolean; est?: boolean; why?: ReactNode;
}) {
  return (
    <div className="big-stat key-fig" title={title}>
      <div className="big-label">{label}{est && <span className="key-est"> · estimate</span>}{why && <> {why}</>}</div>
      <div className={"key-value mono" + (bad ? " v-bad" : warn ? " v-warn" : "")}>{value}</div>
      {sub && <div className="key-sub">{sub}</div>}
    </div>
  );
}

/** THE SIX FIGURES. The page header on every tab of a standing building. */
export function KeyFigures({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const rec = parcels ? resolveRec(parcels, game, bbl) : null;
  if (!rec) return null;
  const m = readMemo(game, parcels, rec, bbl);
  return <KeyFigureStrip game={game} parcels={parcels} m={m} />;
}

export function KeyFigureStrip({ game, parcels, m }: { game: GameState; parcels: ParcelTable; m: MemoRead }) {
  useNativeReads();
  const { rec, bbl } = m;
  const use = dominantUse(rec);
  const cap = m.price > 0 ? m.noi / m.price : 0;
  const capBasis = m.ask !== null ? "ask" : "value";
  const r = m.roll ? occRead(rec, m.roll) : null;
  const mtm = m.inPlaceRent !== null && m.marketOnLet ? m.inPlaceRent / m.marketOnLet - 1 : null;
  const br = parcels ? blockReport(game, parcels, rec.block) : null;
  const drift = br?.drift ?? 0;
  const sp = scoreParts(rec, game.econ, undefined, m.condIdx);
  const occFull = r?.fullyLet;
  // THREE READS OF VALUE, NOT ONE (owner, 2026-12-04). The appraiser's (lenders,
  // the assessor and book marks use it; it trails the sales), your own
  // underwriting (plans.ts ownReadOf: the roll, the market's leasing pace, the
  // street's growth view and your cap read — the survey pooled with the comps
  // your shop has closed, as a firm of your kind reads it), and the street's
  // best bid (the firms' own numbers, propmarket.ts bidRound, at the ask or the
  // appraisal).
  const reads = useMemo(() => {
    const you = streetReader("you", game.firm?.short);
    const read = ownReadOf(game, you, rec, bbl, m.price, m.cond, m.condIdx);
    let best = 0;
    try {
      best = streetBestBid(game, parcels, rec, { bbl, ask: m.price, cond: m.cond, condIdx: m.condIdx });
    } catch { best = 0; }
    return { read, best };
  }, [nativeReadsVersion(), game, parcels, rec, bbl, m.price, m.cond, m.condIdx]);
  return (
    <div className="stat-strip key-figs">
      <KeyFig label="Appraised value" value={usd(m.value)}
        sub={<>{reads.read > 0 ? <>your read {usd(reads.read)}</> : <>{psf0(m.value / Math.max(1, m.rentable))}/sf</>}{reads.best > 0 ? <> · best bid {usd(reads.best)}</> : null}{m.ask !== null ? <> · ask {usd(m.ask)}</> : null}</>}
        title={`Appraised value (what lenders, the assessor and the books use; it trails the sales by about two quarters): ${usd(m.value)}, ${psf0(m.value / Math.max(1, m.rentable))} per rentable sf, range ${band(bbl, m.value)}.`
          + (reads.read > 0 ? `\nYour own read: ${usd(reads.read)} — the income on the roll, let at the market's pace, at your cap read (the survey pooled with the comps your shop has closed).` : "")
          + (reads.best > 0 ? `\nThe street's best bid: ${usd(reads.best)} — the best firm's own number today.` : "\nThe street's best bid: no firm has a number for it today.")
          + `\n${bridgeTitle(marketValueBridge(game, rec, bbl, m.cond, parcels))}`}
        why={<WhyButton id={capWhy(game, use)} lead={valueLead(game, use, m.value, m.noi)} />} />
      <KeyFig label="NOI / yr" value={usd(m.noi)} bad={m.noi < 0} est={m.estimate}
        sub={<>{pc1(cap)} cap on {capBasis}</>}
        title={(m.estimate ? "Market estimate: no rent roll disclosed. " : "In-place, contract rent, after property tax. ")
          + `NOI ÷ ${capBasis} ${usd(m.price)} = ${pc1(cap)} going-in cap rate.`} />
      <KeyFig label="Occupancy" est={m.estimate}
        value={r ? (occFull ? "100%" : pc0(r.lettableOcc)) : pc0(m.occ)}
        warn={m.occ < 0.75}
        sub={r ? (occFull ? `fully let · ${sf(r.remainderSf)} unlettable` : `${sf(m.rentable * r.occ)} let of ${sf(m.rentable)}`) : "market estimate"}
        title={r ? occTitle(r) : "No roll disclosed: the market's read on a building like this one."} />
      <KeyFig label="Rent vs market" est={m.inPlaceRent === null}
        value={m.inPlaceRent !== null ? `${psf(m.inPlaceRent)}` : `${psf(m.marketRent)}`}
        bad={mtm !== null && mtm < -0.1}
        sub={m.inPlaceRent !== null && m.marketOnLet
          ? <>market {psf(m.marketOnLet)} · {Math.abs(mtm!) < 0.005 ? "at market" : `${mtm! > 0 ? "over" : "under"} by ${pctSigned(Math.abs(mtm!), 0).replace("+", "")}`}</>
          : "market rent, effective · no roll disclosed"}
        title={m.inPlaceRent !== null
          ? `Average in-place rent ${psf(m.inPlaceRent)}/sf/yr on let feet (leases and occupied flats) against ${psf(m.marketOnLet ?? 0)} the market pays for the same feet: ${pctSigned(mtm ?? 0)} mark-to-market.`
            + (mtm !== null && mtm < 0 ? " Below market: income rises as leases roll." : mtm !== null && mtm > 0 ? " Above market: income at risk as leases roll." : "")
          : `Market rent here, effective (after free rent and fit-out): ${psf(m.marketRent)}/sf/yr. In-place rents appear once a roll is disclosed.`} />
      <KeyFig label="WALT"
        value={m.waltYrs !== null ? `${m.waltYrs.toFixed(1)} yrs` : m.flatsOnly && m.roll ? "annual" : "—"}
        warn={m.waltYrs !== null && m.waltYrs < 3}
        sub={m.waltYrs !== null
          ? `${m.roll!.tenants.length} lease${m.roll!.tenants.length === 1 ? "" : "s"} · ${pc0(rollShare(m.roll!, game.month, 24))} roll in 2 yrs`
          : m.flatsOnly && m.roll ? "flats let on annual leases" : m.roll ? "no commercial leases" : "no roll disclosed"}
        title="Weighted average lease term remaining, by leased sf (commercial leases; flats re-let yearly)." />
      <KeyFig label="Demand" value={`${Math.round(m.demand)}`}
        sub={<>{Math.abs(drift) >= 0.5 ? <span className={drift > 0 ? "pos" : "neg"}>{drift > 0 ? "▲ +" : "▼ −"}{Math.abs(drift).toFixed(0)} since {START_YEAR}</span> : `steady since ${START_YEAR}`} · score {sp.score}</>}
        title={`Live demand at this address, 0–100: the block's jobs, residents and storefront, plus what has changed around it since ${START_YEAR}.`
          + (br?.line ? ` Transit: ${br.line.name}.` : "")
          + `\nTenant score ${sp.score}/100 = location ${sp.location} and building ${sp.building?.score ?? "—"}.`} />
    </div>
  );
}

/** Share of leased commercial sf whose leases end within `months`. */
function rollShare(h: Holding, month: number, months: number): number {
  const tot = h.tenants.reduce((a, t) => a + t.sf, 0);
  if (!tot) return 0;
  return h.tenants.filter((t) => t.endM - month <= months).reduce((a, t) => a + t.sf, 0) / tot;
}

/** A compact two-column key/value table. */
function KV({ rows }: { rows: ([ReactNode, ReactNode, { bad?: boolean; strong?: boolean; title?: string }?] | null | false | undefined | 0 | "")[] }) {
  return (
    <table className="tbl tbl-static memo-kv">
      <tbody>
        {rows.filter(Boolean).map((r, i) => {
          const [k, v, o] = r as [ReactNode, ReactNode, { bad?: boolean; strong?: boolean; title?: string }?];
          return (
            <tr key={i} title={o?.title}>
              <td className="memo-k">{k}</td>
              <td className={"num" + (o?.bad ? " v-bad" : "") + (o?.strong ? " v-strong" : "")}>{v}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Section({ n, title, note, wide, children }: { n: number; title: string; note?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <section className={"memo-sec" + (wide ? " memo-wide" : "")}>
      <div className="memo-head"><span className="memo-n">{n}</span>{title}{note && <span className="memo-note">{note}</span>}</div>
      {children}
    </section>
  );
}

/** THE SIX SECTIONS — the Overview tab of a standing building. */
export function PropertyMemo({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const rec = parcels ? resolveRec(parcels, game, bbl) : null;
  // The district's stock, class by class, for the submarket rows. One walk of the
  // district's parcels (space.ts submarkets, the Markets page's own reader).
  const district = rec?.district;
  const sub = useMemo(() => {
    if (!parcels || !district) return null;
    const bbls = Object.keys(parcels).filter((b) => parcels[b]?.district === district);
    return submarkets(game, parcels, bbls)[0] ?? null;
    // the district's legs move with the month, not with every store write
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeReadsVersion(), parcels, district, game.month]);
  if (!rec) return null;
  const m = readMemo(game, parcels, rec, bbl);
  return (
    <div className="memo">
      <div className="memo-grid">
        <BuildingSection game={game} m={m} />
        <LocationSection game={game} m={m} sub={sub} />
        <TenantSection game={game} m={m} />
        <IncomeSection game={game} m={m} />
        {m.h && <DebtSection game={game} parcels={parcels} m={m} />}
        <ValuationSection game={game} m={m} />
        <Neighbourhood bbl={rec.bbl} block={rec.block} />
      </div>
    </div>
  );
}

function BuildingSection({ game, m }: { game: GameState; m: MemoRead }) {
  useNativeReads();
  const { rec, h } = m;
  const sp = scoreParts(rec, game.econ, undefined, m.condIdx);
  // The building's own score (value.ts buildingScore) even before the market's
  // tier context is struck on the first month: bones, condition and newness
  // are facts about the building, not about the market.
  const b = sp.building ?? buildingScore(rec, { condIdx: m.condIdx }, { month: game.month, stockVintage: game.econ.tierCtx?.vintage });
  const far = rec.bldgArea / Math.max(1, rec.lotArea);
  const farMax = farMaxFor(rec);
  const mb = maxBuildable(rec);
  const env = rec.lotArea * farMax;
  const rem = h ? unlettableRemainderSf(rec, h) : 0;
  const stacks = stacksOf(rec);
  const flatFloors = useRentableSf(rec, "multifamily") > 0 ? Math.max(0, rec.floors - stacks.reduce((a, p) => a + p.floors, 0)) : 0;
  const age = START_YEAR + Math.floor(game.month / 12) - rec.yearBuilt;
  const renovating = h?.renovatingUntilM !== undefined && game.month < (h.renovatingUntilM ?? 0);
  return (
    <Section n={1} title="The building">
      <KV rows={[
        ["Use", isMixedUse(rec) ? `${useLabel(rec)} · ${mixName(rec)}` : useLabel(rec)],
        ["Rentable area", rem > 0 ? `${sf(m.rentable)} · ${sf(rem)} unlettable` : `${sf(m.rentable)} · ${pc0(rentableRatio(plateOf(rec), rec.floors))} of gross`,
          { strong: true, title: isMixedUse(rec) ? usesOf(rec).map((u) => `${sf(Math.round(useRentableSf(rec, u)))} ${USE_WORD[u]}`).join(" · ") : "BOMA rentable (net of core). Basis for rent, NOI and cap rate." }],
        ["Gross area", sf(rec.bldgArea), { title: "GFA incl. core; basis for zoning and cost." }],
        ["Floors", stacks.length
          ? `${rec.floors} · ${stacks.map((p) => `${p.floors} × ${sf(Math.round(p.plateSf))} ${USE_WORD[p.use]}`).join(" · ")}`
            + (flatFloors > 0 ? ` · ${flatFloors} of flats` : "")
          : String(rec.floors)],
        ["Built", `${rec.yearBuilt} · ${age} yrs old`],
        ["Lot", `${sf(rec.lotArea)} · ${rec.zoneDist}`],
        ["FAR used / max", `${far.toFixed(1)} / ${farMax.toFixed(1)}`, {
          title: `Built / zoning envelope. Buildable at max: ${mb.gsf < env * 0.98 ? `${sf(mb.gsf)} · ${mb.floors} floors · lot-limited (envelope ${sf(env)})` : `${sf(mb.gsf)} · up to ${mb.floors} floors`}`,
        }],
        ["Grade · score", b ? `Class ${b.grade} · ${sp.score}/100` : `${sp.score}/100`, {
          strong: true,
          title: `Score ${sp.score}/100, what a tenant shops on: location ${sp.location}/100 (${Math.round(sp.locWeight * 100)}%)`
            + (b ? `, building ${b.score}/100 (${Math.round((1 - sp.locWeight) * 100)}%)` : ""),
        }],
        b && ["Building score", `${b.score}/100 · quality ${b.structure}/40 · condition ${b.condition}/35 · newness ${b.competitiveness}/25`],
        ["Condition", COND_WORD[m.cond] + (renovating ? ` · renovating to ${monthLabel(h!.renovatingUntilM!)}` : ""), { bad: m.cond === "obsolete" || m.cond === "worn" }],
        game.landmarks?.[m.bbl] !== undefined && ["Landmark", "designated · façade protected"],
      ]} />
    </Section>
  );
}

function LocationSection({ game, m, sub }: { game: GameState; m: MemoRead; sub: ReturnType<typeof submarkets>[number] | null }) {
  useNativeReads();
  const { rec } = m;
  const sp = scoreParts(rec, game.econ, undefined, m.condIdx);
  const prem = rec.locPremium ?? 1;
  const tags: string[] = [];
  if (rec.corner) tags.push("corner");
  if ((rec.shoreM ?? 9999) < 300) tags.push("waterfront");
  if ((rec.corridorM ?? 9999) < 90) tags.push("high street");
  const legs = usesOf(rec);
  return (
    <Section n={2} title="Location & demand" note={districtLabel(rec)}>
      <KV rows={[
        ["Demand", `${Math.round(m.demand)} / 100`, { strong: true, title: "Live demand at this address: the block's jobs, residents and storefront." }],
        ["Location score", `${sp.location} / 100`, { title: `${Math.round(sp.locWeight * 100)}% of the tenant score for this use.` }],
        (tags.length > 0 || prem > 1.001) && ["Site", `${tags.join(" · ") || "—"}${prem > 1.001 ? ` · +${((prem - 1) * 100).toFixed(0)}% on land` : ""}`],
      ]} />
      <table className="tbl tbl-static memo-tbl">
        <thead><tr><th>Market</th><th className="num">Rent here</th><th className="num">District rent</th><th className="num">District vac.</th><th className="num">City avail.</th></tr></thead>
        <tbody>
          {legs.map((u) => {
            const here = useRentPsfYr(rec, game.econ, m.cond, u, m.condIdx);
            const leg = sub?.legs[u];
            const dv = leg && leg.sf > 0 ? legVacancy(leg) : null;
            const cv = availability(game.econ, u);
            return (
              <tr key={u}>
                <td>{CLASS_LABEL[u] ?? u} <WhyButton id={rentWhy(game, u)} lead={rentLead(game, u, here)} /></td>
                <td className="num">{psf(here)}</td>
                <td className="num">{leg && leg.sf > 0 ? psf(legRent(leg)) : "—"}</td>
                <td className={"num" + (dv !== null && dv > cv + 0.03 ? " v-bad" : "")}>{dv !== null ? pc1(dv) : "—"}</td>
                <td className="num" title="Citywide direct vacancy plus sublet space, for this class.">{pc1(cv)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Section>
  );
}

function TenantSection({ game, m }: { game: GameState; m: MemoRead }) {
  useNativeReads();
  const { rec, roll } = m;
  if (!roll) {
    return (
      <Section n={3} title="Tenants" note="not disclosed">
        <KV rows={[
          ["Occupancy", `${pc0(m.occ)} (market estimate)`],
          ["Rentable area", sf(m.rentable)],
          ["Market rent, effective", `${psf(m.marketRent)} /sf/yr`],
        ]} />
        <div className="hint">The owner has not shown a rent roll. Open a conversation or wait for a listing to see the leases.</div>
      </Section>
    );
  }
  const month = game.month;
  const us = unitStatus(rec, roll, month);
  const r = occRead(rec, roll);
  const abate = remainingAbatement(roll, month);
  const leased = roll.tenants.reduce((a, t) => a + t.sf, 0);
  const top = roll.tenants.slice().sort((a, b) => b.sf - a.sf).slice(0, 5);
  const cy = START_YEAR + Math.floor(month / 12);
  const years = [0, 1, 2, 3, 4].map((i) => cy + i);
  const byYear = years.map((y) => roll.tenants.filter((t) => START_YEAR + Math.floor(t.endM / 12) === y).reduce((a, t) => a + t.sf, 0));
  const later = leased - byYear.reduce((a, x) => a + x, 0);
  const flats = us.byUse.find((u) => u.use === "multifamily");
  const legs = usesOf(rec);
  const mktFor = (u: BuiltClass) => legs.length <= 1 ? m.marketRent : useRentPsfYr(rec, game.econ, m.cond, u, m.condIdx);
  const unitSf = avgUnitSf(rec);
  const flatRoll = flats ? flatsRollPsf(rec, game.econ, roll) : 0;
  const flatMark = flats ? flatsMarkPsf(rec, game.econ, roll) : 0;
  return (
    <Section n={3} title="Tenants" note={m.h ? undefined : "as disclosed"} wide>
      <div className="memo-split">
        <KV rows={[
          roll.tenants.length > 0 && ["Commercial leases", `${roll.tenants.length} · ${sf(leased)}`],
          ["Spaces let", `${us.leased} of ${us.total}`, { bad: us.leased < us.total * 0.6 }],
          ...us.byUse.filter((u) => u.use !== "multifamily").map((u) => {
            // OFFICES AND SHOPS LET BY THE FOOT: feet let of feet rentable, and who holds them
            const ts = roll.tenants.filter((t) => (t.use ?? dominantUse(rec)) === u.use);
            const let_ = ts.reduce((a, t) => a + t.sf, 0);
            const all = Math.round(useRentableSf(rec, u.use));
            const w = USE_WORD[u.use];
            return [`${w[0].toUpperCase()}${w.slice(1)} let`, `${sf(Math.round(let_))} of ${sf(all)} · ${ts.length} tenant${ts.length === 1 ? "" : "s"}`, { bad: let_ < all * 0.6 }] as [string, string, { bad: boolean }];
          }),
          ["Occupancy", occLabel(r), { title: occTitle(r), strong: true }],
          m.waltYrs !== null && ["WALT", `${m.waltYrs.toFixed(1)} yrs`, { bad: m.waltYrs < 3 }],
          abate > 0 && ["Free rent owed", usd(-abate), { bad: true, title: "Concessions granted and not yet burned off; a buyer credits this off the price." }],
          flats && ["Apartments", `${flats.leased} of ${flats.total} let · ${sf(unitSf)} each`, { bad: flats.leased < flats.total * 0.6 }],
          flats && ["Rent per flat", `${usd(flatRoll * unitSf / 12)}/mo · market ${usd(flatMark * unitSf / 12)}`, {
            title: `Roll ${psf(flatRoll)}/sf/yr against the mark ${psf(flatMark)}/sf/yr the flats re-let at.`,
          }],
        ]} />
        {leased > 0 && (
          <table className="tbl tbl-static memo-tbl memo-expiry">
            <thead><tr><th>Expiring</th>{years.map((y) => <th key={y} className="num">{y}</th>)}<th className="num">Later</th></tr></thead>
            <tbody>
              <tr>
                <td>% leased sf</td>
                {byYear.map((x, i) => <td key={i} className={"num" + (x / leased > 0.25 ? " v-bad" : "")}>{x > 0 ? pc0(x / leased) : "—"}</td>)}
                <td className="num">{later > 0 ? pc0(later / leased) : "—"}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
      {top.length > 0 && (
        <table className="tbl tbl-static memo-tbl memo-tenants">
          <thead><tr><th>Top tenants</th><th className="num">sf</th><th className="num">Rent $/sf</th><th className="num">vs mkt</th><th className="num">Ends</th><th className="num">Credit</th></tr></thead>
          <tbody>
            {top.map((t, i) => {
              const mk = mktFor((t.use ?? dominantUse(rec)) as BuiltClass);
              const d = mk > 0 ? t.rentPsf / mk - 1 : 0;
              const rc = recoveryOf(t);
              return (
                <tr key={t.name + i}>
                  <td><BizLink t={t} />{t.freeUntilM !== undefined && month < t.freeUntilM && <span className="dim"> · free to {monthLabel(t.freeUntilM)}</span>}</td>
                  <td className="num">{Math.round(t.sf).toLocaleString()}</td>
                  <td className="num" title={rc === "gross" ? "Gross lease" : `${rc.toUpperCase()} lease`}>{t.rentPsf.toFixed(2)} {rc === "gross" ? "G" : rc.toUpperCase()}</td>
                  <td className={"num" + (d < -0.1 ? " v-bad" : "")}>{pctSigned(d, 0)}</td>
                  <td className={"num" + (t.endM - month <= 12 ? " v-bad" : "")}>{monthLabel(t.endM)}</td>
                  <td className="num">{CREDIT_LABEL[t.credit]}</td>
                </tr>
              );
            })}
            {roll.tenants.length > 5 && (
              <tr><td colSpan={6} className="dim">and {roll.tenants.length - 5} more{m.h ? " · Rent roll tab" : ""}</td></tr>
            )}
          </tbody>
        </table>
      )}
    </Section>
  );
}

function IncomeSection({ game, m }: { game: GameState; m: MemoRead }) {
  useNativeReads();
  const { rec, roll } = m;
  const rsf = Math.max(1, m.rentable);
  type L = { k: ReactNode; v: number; strong?: boolean; rule?: boolean; title?: string };
  let lines: L[];
  let ratio: number, leakage: number | null = null;
  if (roll) {
    // THE CONTRACT YEAR: every lease at its contract rent (value.ts
    // contractNoiYr), so the statement lands on the NOI in the header. A gut
    // renovation still reads as one — nothing is earned while the crews are in.
    const inGut = roll.renovatingUntilM !== undefined && game.month < roll.renovatingUntilM;
    const os = operatingStatement(rec, game.econ, roll, inGut ? game.month : Number.POSITIVE_INFINITY);
    const cash = operatingStatement(rec, game.econ, roll, game.month);
    // TODAY'S STATEMENT (owner, 2026-12-01): the rent the leases pay, not a potential
    lines = [
      { k: "Rent", v: os.baseRent, title: os.vacantSf > 0 ? `The leases in place. ${sf(os.vacantSf)} stands vacant.` : "The leases in place." },
      ...(os.recoveredOpex + os.recoveredTax > 0 ? [{ k: "Expense recoveries", v: os.recoveredOpex + os.recoveredTax, title: "Opex and tax billed back to tenants under their leases." }] : []),
      { k: "Effective gross income", v: os.egi, strong: true, rule: true },
      { k: "Operating expenses", v: -os.opex },
      { k: <>Property tax <WhyButton id={taxWhy(game)} lead={`Property tax ${usd(os.tax)} a year`} /></>, v: -os.tax },
      { k: "Management fee", v: -os.mgmt },
      ...(os.reserve > 0 ? [{ k: "Replacement reserve", v: -os.reserve }] : []),
      ...(os.groundRent > 0 ? [{ k: "Ground rent", v: -os.groundRent }] : []),
      { k: "NOI", v: os.noi, strong: true, rule: true },
    ];
    if (cash.freeRent > 0) lines.push({ k: "Free rent this year", v: -cash.freeRent, title: `Cash NOI while abatements run: ${usd(cash.noi)}/yr.` });
    ratio = os.egi > 0 ? (os.opex + os.tax + os.mgmt + os.reserve) / os.egi : 0;
    leakage = os.leakage;
  } else {
    // NO ROLL: the market model's own lines (noiLines, what noiYr returns),
    // and the tax is what inPlace took off — so they sum to the header's NOI.
    const nl = noiLines(rec, game.econ, m.cond, false, m.condIdx);
    const tax = nl.noi - m.noi;
    lines = [
      { k: "Rent", v: nl.gpr - nl.vacancy },
      ...(nl.recovered > 0 ? [{ k: "Expense recoveries", v: nl.recovered }] : []),
      { k: "Effective gross income", v: nl.egi, strong: true, rule: true },
      { k: "Operating expenses", v: -nl.opex },
      { k: "Property tax", v: -tax },
      { k: "Management fee", v: -nl.mgmt },
      { k: "NOI", v: m.noi, strong: true, rule: true },
    ];
    ratio = nl.egi > 0 ? (nl.opex + tax + nl.mgmt) / nl.egi : 0;
  }
  return (
    <Section n={4} title="Income & expenses" note={m.estimate ? "market estimate" : m.h ? "contract basis" : "disclosed roll"}>
      <table className="tbl tbl-static tbl-stmt memo-tbl memo-stmt">
        <thead><tr><th>Per year</th><th className="num">$ / yr</th><th className="num">$ / sf</th></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className={l.rule ? "is-rule" : undefined} title={l.title}>
              <td className={l.strong ? "v-strong" : undefined}>{l.k}</td>
              <td className={"num" + (l.strong ? " v-strong" : "") + (l.v < 0 && l.strong ? " v-bad" : "")}>{usd(l.v)}</td>
              <td className="num dim">{psfCell(l.v / rsf)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <KV rows={[
        ["Expense ratio", pc0(ratio), { title: "Opex, tax, management and reserves as a share of effective gross income." }],
        leakage !== null && ["Leakage", pc0(leakage), { bad: leakage > 0.45, title: "Opex and tax not recovered from tenants." }],
        m.h && !m.h.groundLeased && ["Your tax share", usd(propertyTaxYr(rec, m.h, game.econ)) + " / yr", { title: "The landlord's share of the bill after net-lease recoveries." }],
      ]} />
    </Section>
  );
}

function DebtSection({ game, parcels, m }: { game: GameState; parcels: ParcelTable; m: MemoRead }) {
  useNativeReads();
  const { rec, h } = m;
  if (!h) return null;
  const loan = h.loan;
  const debt = (loan?.balance ?? 0) + (h.mezz?.balance ?? 0);
  const ds = ((loan?.monthlyPmt ?? 0) + (h.mezz?.monthlyPmt ?? 0)) * 12;
  const d = loan ? dscr(rec, game, h) : null;
  const l = loan ? ltv(rec, game, h, parcels) : null;
  const ret = returnsToDate(game, parcels).find((x) => x.bbl === m.bbl);
  const syn = syndicateView(game, parcels, m.bbl);
  const jvShare = h.jv?.share ?? 0;
  const equity = (m.value - debt) * (1 - jvShare);
  return (
    <Section n={5} title="Debt & equity" note={`owned since ${monthLabel(h.boughtM)}`}>
      <KV rows={[
        loan ? ["Lender", loanLender(loan)] : ["Debt", "unlevered"],
        loan && ["Balance", `${usd(loan.balance)} · ${loan.ratePct.toFixed(2)}% ${(loan.floating ?? loan.product === "float") ? "floating" : "fixed"}`, { strong: true }],
        loan && ["Matures", monthLabel(loan.maturityM) + (game.month < loan.ioUntilM ? ` · IO to ${monthLabel(loan.ioUntilM)}` : ""), { bad: loan.maturityM - game.month <= 12 }],
        h.mezz && h.mezz.balance > 0 && ["Mezzanine", `${usd(h.mezz.balance)} @ ${h.mezz.ratePct.toFixed(2)}% · due ${monthLabel(h.mezz.maturityM)}`, { bad: true }],
        ds > 0 && ["Debt service", `${usd(ds)} / yr`],
        d !== null && loan && ["DSCR", `${d.toFixed(2)}× · min ${loan.minDSCR.toFixed(2)}×`, { bad: d < loan.minDSCR, title: "The last 12 months' NOI ÷ a year of debt service, tested at each quarter end." }],
        l !== null && loan && ["LTV", ltvTested(loan) ? `${pc0(l)} · max ${pc0(loan.maxLTV)}` : `${pc0(l)} · no LTV test`, { bad: ltvTested(loan) && l > loan.maxLTV }],
        ["Cash flow", `${usd(m.noi - ds)} / yr`, { bad: m.noi - ds < 0, strong: true, title: "In-place NOI less a year of debt service." }],
        syn
          ? ["Sponsor equity", usd(syn.yours), { title: `Total ${usd(syn.equity)} · LPs ${usd(syn.theirs)}` }]
          : [h.jv ? `Equity · yours ${Math.round((1 - jvShare) * 100)}%` : "Equity", usd(equity), { strong: true }],
        ["Cost basis", usd(h.costBasis)],
        (h.deprTaken ?? 0) > 0 && ["Depreciation taken", usd(-(h.deprTaken ?? 0))],
        ret && ["Return to date", `${ret.multiple.toFixed(2)}×${ret.irr !== null ? ` · IRR ${pctSigned(ret.irr)}` : ""}`, {
          bad: ret.multiple < 1, title: `Pre-tax over ${ret.years.toFixed(1)} yrs: (distributions ${usd(ret.cashBack)} + marked equity ${usd(ret.equityNow)}) ÷ equity in ${usd(ret.equityIn)}.`,
        }],
      ]} />
    </Section>
  );
}

function ValuationSection({ game, m }: { game: GameState; m: MemoRead }) {
  useNativeReads();
  const { rec, h, bbl } = m;
  const costNew = replacementCost(rec as never, game.econ) + landValue(rec, game.econ);
  const atMarket = assetValue(rec, game.econ, m.cond, m.condIdx ?? initialCondIdx(rec, game.month, m.cond));
  const vcn = costNew > 0 ? atMarket / costNew : null;
  const lastSale = propertyTimeline(game, bbl).find((e) => e.kind === "trade" && (e.amount ?? 0) > 0);
  const cap = m.value > 0 ? m.noi / m.value : 0;
  return (
    <Section n={6} title="Valuation">
      <KV rows={[
        ["Appraised value", usd(m.value), { strong: true, title: `Opinion range ${band(bbl, m.value)}` }],
        ["Value / sf", `${psf0(m.value / Math.max(1, m.rentable))} rentable · ${psf0(m.value / Math.max(1, rec.bldgArea))} gross`],
        ["Cap rate on value", pc1(cap), { title: "In-place NOI ÷ appraisal." }],
        m.ask !== null && ["Asking price", `${usd(m.ask)} · ${pc1(m.noi / m.ask)} cap · ${Math.abs(m.ask / m.value - 1) < 0.005 ? "at value" : `${pctSigned(m.ask / m.value - 1, 0)} vs value`}`, { strong: true }],
        m.listing && ["Listed", monthLabel(m.listing.listedM)],
        ["Replacement cost", `${usd(costNew)} · ${psf0(costNew / Math.max(1, rec.bldgArea))}/sf gross`, { title: "Land plus the cost to build this building new today." }],
        vcn !== null && ["Value / cost new", `${vcn.toFixed(2)}×`, {
          bad: vcn > 1 + DEV_MARGIN,
          title: `Market value at market rents ${usd(atMarket)} ÷ (land + cost to build new ${usd(costNew)}). Above ${(1 + DEV_MARGIN).toFixed(2)}× a builder clears the margin and new supply follows.`,
        }],
        lastSale
          ? ["Last sale", `${usd(lastSale.amount!)} · ${monthLabel(lastSale.m)}${lastSale.outcome ? ` · ${lastSale.outcome}` : ""}`]
          : ["Last sale", "none on record"],
        h && ["Tax assessment", usd(h.assessed ?? h.costBasis), { title: "The value on the tax roll, which the bill is struck on." }],
      ]} />
    </Section>
  );
}

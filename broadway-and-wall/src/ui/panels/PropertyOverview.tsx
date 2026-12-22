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
import { initialCondIdx, resolveRec, marketAppraisal, marketValueBridge, inPlace, noiLines, remainingAbatement, marketRentPsfYr, useRentPsfYr, flatsRollPsf, flatsMarkPsf, rentableSf, rentableRatio, plateOf, useRentableSf, scoreParts, buildingScore, assetValue, landValue, propertyTaxYr, recoveryOf } from "@/iface/gen/value";
import { DEV_MARGIN } from "@/shared/value";
import { maxBuildable, replacementCost } from "@/iface/gen/dev";
import { farMaxFor } from "@/iface/gen/proforma";
import { ownReadOf, streetReader } from "@/iface/gen/plans";
import { streetBestBid } from "@/iface/gen/propmarket";
import { dscr, ltv, ltvTested, loanLender } from "@/iface/gen/debt";
import { demandNow, blockReport } from "@/iface/gen/demand";
import { gradeOf } from "@/iface/gen/rivals";
import { walt, unitStatus, avgUnitSf, unlettableRemainderSf } from "@/iface/gen/leasing";
import { returnsToDate } from "@/iface/gen/standing";
import { propertyTimeline } from "@/iface/gen/history";
import { syndicateView } from "@/iface/gen/syndicate";
import { submarkets, legVacancy, legRent, availability } from "@/iface/gen/space";
import { uses as usesOf, isMixedUse, mixName, dominantUse, districtLabel } from "@/iface/gen/mix";
import { USE_WORD } from "@/shared/mix";
import { stacksOf } from "@/iface/gen/plates";
import { usd, sf, pctSigned } from "@/ui/format";
import { bridgeTitle, leaseRentVsMarket } from "@/ui/panels/ValueBridge";
import { WhyButton } from "@/ui/WhyChain";
import { capWhy, valueLead, rentWhy, rentLead, taxWhy } from "@/ui/whyLinks";
import { BizLink } from "@/ui/BizSheet";
import { Neighbourhood, occRead, occLabel, occTitle, useLabel, band } from "@/ui/panels/shared";
import "@/ui/cleanup-overview.css";
import { propertyIncome } from "@/ui/panels/propertyIncome";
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
    // today's condition, not the one its age suggests (rivals.rs grade_of): what sellers and lenders price off
    const cond = h?.condition ?? gradeOf(game, rec);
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
  const capBasis = m.ask !== null ? "the ask" : "value";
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
        sub={<>{reads.read > 0 ? <>you would say {usd(reads.read)}</> : <>{psf0(m.value / Math.max(1, m.rentable))}/sf</>}{reads.best > 0 ? <> · best bid {usd(reads.best)}</> : null}{m.ask !== null ? <> · ask {usd(m.ask)}</> : null}</>}
        title={`Appraised value: ${usd(m.value)}, $${Math.round(m.value / Math.max(1, m.rentable)).toLocaleString()} for each sf that can be let. An appraiser could say ${band(bbl, m.value)}. Lenders and the tax office go by it, and it follows real sales about six months late.`
          + (reads.read > 0 ? `\nYour own figure: ${usd(reads.read)}, from its rents, how fast the market lets space, and the prices you have seen paid.` : "")
          + (reads.best > 0 ? `\nBest bid: ${usd(reads.best)}, the most any competitor would pay today.` : "\nNo competitor would bid for it today.")
          + `\n${bridgeTitle(marketValueBridge(game, rec, bbl, m.cond, parcels), m.roll ? leaseRentVsMarket(game.econ, rec, m.roll) : null)}`}
        why={<WhyButton id={capWhy(game, use)} lead={valueLead(game, use, m.value, m.noi)} />} />
      <KeyFig label="NOI / yr" value={usd(m.noi)} bad={m.noi < 0} est={m.estimate}
        sub={<>{pc1(cap)} cap rate on {capBasis}</>}
        title={(m.estimate ? "An estimate: the owner has not shown the leases. " : "What today's leases pay, less running costs and property tax. ")
          + `NOI over ${capBasis} of ${usd(m.price)} is the going-in cap rate, ${pc1(cap)}.`} />
      <KeyFig label="Occupancy" est={m.estimate}
        value={r ? (occFull ? "100%" : pc0(r.lettableOcc)) : pc0(m.occ)}
        warn={m.occ < 0.75}
        sub={r ? (occFull ? `fully let · ${sf(r.remainderSf)} too small to let` : `${sf(m.rentable * r.occ)} let of ${sf(m.rentable)}`) : "market estimate"}
        title={r ? occTitle(r) : "The owner has not shown the leases: this is what buildings like it usually have."} />
      <KeyFig label="Rent vs market" est={m.inPlaceRent === null}
        value={m.inPlaceRent !== null ? `${psf(m.inPlaceRent)}` : `${psf(m.marketRent)}`}
        bad={mtm !== null && mtm < -0.1}
        sub={m.inPlaceRent !== null && m.marketOnLet
          ? <>market rent {psf(m.marketOnLet)} · {Math.abs(mtm!) < 0.005 ? "at market" : `${mtm! > 0 ? "over" : "under"} by ${pctSigned(Math.abs(mtm!), 0).replace("+", "")}`}</>
          : "market rent · the leases are not shown"}
        title={m.inPlaceRent !== null
          ? `Tenants pay ${psf(m.inPlaceRent)}/sf a year on average, flats included. The same space would sign at ${psf(m.marketOnLet ?? 0)} today, after free rent and fit-out.`
            + (mtm !== null && mtm < 0 ? " Income rises as leases end." : mtm !== null && mtm > 0 ? " Income could fall as leases end." : "")
          : `What space here signs at after free rent and fit-out: ${psf(m.marketRent)}/sf a year. What the tenants pay shows once the owner shares the leases.`} />
      <KeyFig label="WALT"
        value={m.waltYrs !== null ? `${m.waltYrs.toFixed(1)} yrs` : m.flatsOnly && m.roll ? "yearly" : "—"}
        warn={m.waltYrs !== null && m.waltYrs < 3}
        sub={m.waltYrs !== null
          ? `${m.roll!.tenants.length} lease${m.roll!.tenants.length === 1 ? "" : "s"} · ${pc0(rollShare(m.roll!, game.month, 24))} ends within 2 years`
          : m.flatsOnly && m.roll ? "flats are let a year at a time" : m.roll ? "no leases to businesses" : "the leases are not shown"}
        title="How long the leases have left on average, counting bigger spaces more. Flats are let a year at a time and left out." />
      <KeyFig label="Demand" value={`${Math.round(m.demand)}`}
        sub={<>{Math.abs(drift) >= 0.5 ? <span className={drift > 0 ? "pos" : "neg"}>{drift > 0 ? "up" : "down"} {Math.abs(drift).toFixed(0)} since {START_YEAR}</span> : `steady since ${START_YEAR}`} · score {sp.score}</>}
        title={`Demand at this address today, out of 100: the jobs, residents and shops around it, and what has changed since ${START_YEAR}.`
          + (br?.line ? ` Transit: ${br.line.name}.` : "")
          + `\nScore ${sp.score} of 100, what tenants compare buildings by: location ${sp.location}, building ${sp.building?.score ?? "—"}.`} />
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

/** Numbered by the page (cleanup-overview.css counts them), so a section that is not shown leaves no gap. */
function Section({ title, note, wide, children }: { title: string; note?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <section className={"memo-sec" + (wide ? " memo-wide" : "")}>
      <div className="memo-head"><span className="memo-n" />{title}{note && <span className="memo-note">{note}</span>}</div>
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
  const b = sp.building ?? buildingScore(rec, { condIdx: m.condIdx }, game);
  const far = rec.bldgArea / Math.max(1, rec.lotArea);
  const farMax = farMaxFor(rec);
  const mb = maxBuildable(rec);
  const rem = h ? unlettableRemainderSf(rec, h) : 0;
  const stacks = stacksOf(rec);
  const flatFloors = useRentableSf(rec, "multifamily") > 0 ? Math.max(0, rec.floors - stacks.reduce((a, p) => a + p.floors, 0)) : 0;
  const age = START_YEAR + Math.floor(game.month / 12) - rec.yearBuilt;
  const renovating = h?.renovatingUntilM !== undefined && game.month < (h.renovatingUntilM ?? 0);
  return (
    <Section title="The building">
      <KV rows={[
        ["Use", isMixedUse(rec) ? `${useLabel(rec)} · ${mixName(rec)}` : useLabel(rec)],
        ["Space to let", rem > 0 ? `${sf(m.rentable)} · ${sf(rem)} too small to let` : `${sf(m.rentable)} · ${pc0(rentableRatio(plateOf(rec), rec.floors))} of the building`,
          { strong: true, title: isMixedUse(rec) ? usesOf(rec).map((u) => `${sf(Math.round(useRentableSf(rec, u)))} ${USE_WORD[u]}`).join(" · ") : "The floors less lifts, stairs and shafts. Rents are quoted on it." }],
        ["Floor area", sf(rec.bldgArea), { title: "All of it, lifts and stairs included. Zoning and building costs go by it." }],
        ["Floors", stacks.length
          ? `${rec.floors} · ${stacks.map((p) => `${p.floors} × ${sf(Math.round(p.plateSf))} ${USE_WORD[p.use]}`).join(" · ")}`
            + (flatFloors > 0 ? ` · ${flatFloors} of flats` : "")
          : String(rec.floors)],
        ["Built", `${rec.yearBuilt} · ${age} year${age === 1 ? "" : "s"} old`],
        ["Lot", `${sf(rec.lotArea)} · ${rec.zoneDist}`],
        ["FAR used / allowed", `${far.toFixed(1)} / ${farMax.toFixed(1)}`, {
          title: `Floor area against the size of the lot: what stands, and what zoning allows. At most ${sf(mb.gsf)} on ${mb.floors} floor${mb.floors === 1 ? "" : "s"} could be built on this lot.`,
        }],
        ["Grade · score", b ? `Class ${b.grade} · ${sp.score}/100` : `${sp.score}/100`, {
          strong: true,
          title: `Score ${sp.score}/100, what tenants compare buildings by: location ${sp.location}/100 (${Math.round(sp.locWeight * 100)}%)`
            + (b ? `, building ${b.score}/100 (${Math.round((1 - sp.locWeight) * 100)}%)` : ""),
        }],
        b && ["Building score", `${b.score}/100 · structure ${b.structure}/40 · condition ${b.condition}/35 · newness ${b.competitiveness}/25`],
        ["Condition", COND_WORD[m.cond] + (renovating ? ` · renovating to ${monthLabel(h!.renovatingUntilM!)}` : ""), { bad: m.cond === "obsolete" || m.cond === "worn" }],
        game.landmarks?.[m.bbl] !== undefined && ["Landmark", "it can never be demolished or enlarged"],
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
  if ((rec.corridorM ?? 9999) < 90) tags.push("shopping street");
  const legs = usesOf(rec);
  return (
    <Section title="Location & demand" note={districtLabel(rec)}>
      <KV rows={[
        ["Demand", `${Math.round(m.demand)} / 100`, { strong: true, title: "Demand at this address today: the jobs, residents and shops around it." }],
        ["Location score", `${sp.location} / 100`, { title: `${Math.round(sp.locWeight * 100)}% of the score tenants compare buildings by.` }],
        (tags.length > 0 || prem > 1.001) && ["Site", `${tags.join(" · ") || "—"}${prem > 1.001 ? ` · land worth ${((prem - 1) * 100).toFixed(0)}% more` : ""}`],
      ]} />
      <table className="tbl tbl-static memo-tbl">
        <thead><tr><th>Market</th><th className="num">Rent here</th><th className="num">District rent</th><th className="num">District empty</th><th className="num">City empty</th></tr></thead>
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
                <td className="num" title="Empty space plus space offered to sublet, across the city.">{pc1(cv)}</td>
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
      <Section title="Tenants" note="not shown">
        <KV rows={[
          ["Occupancy", `${pc0(m.occ)} (market estimate)`],
          ["Space to let", sf(m.rentable)],
          ["Market rent", `${psf(m.marketRent)}/sf a year`],
        ]} />
        <div className="hint">The owner has not shown the leases. Start talks, or wait until it is for sale, to see them.</div>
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
    <Section title="Tenants" note={m.h ? undefined : "as the owner shows them"} wide>
      <div className="memo-split">
        <KV rows={[
          roll.tenants.length > 0 && ["Business leases", `${roll.tenants.length} · ${sf(leased)}`],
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
          m.waltYrs !== null && ["Average lease left (WALT)", `${m.waltYrs.toFixed(1)} yrs`, { bad: m.waltYrs < 3 }],
          abate > 0 && ["Free rent owed", usd(-abate), { bad: true, title: "Free months promised and not used up yet. A buyer takes this off the price." }],
          flats && ["Apartments", `${flats.leased} of ${flats.total} let · ${sf(unitSf)} each`, { bad: flats.leased < flats.total * 0.6 }],
          flats && ["Rent per flat", `${usd(flatRoll * unitSf / 12)}/mo · new lettings ${usd(flatMark * unitSf / 12)}`, {
            title: `${psf(flatRoll)}/sf a year paid now, ${psf(flatMark)}/sf when a flat lets again.`,
          }],
        ]} />
        {leased > 0 && (
          <table className="tbl tbl-static memo-tbl memo-expiry">
            <thead><tr><th>Leases ending</th>{years.map((y) => <th key={y} className="num">{y}</th>)}<th className="num">Later</th></tr></thead>
            <tbody>
              <tr>
                <td>Share of let space</td>
                {byYear.map((x, i) => <td key={i} className={"num" + (x / leased > 0.25 ? " v-bad" : "")}>{x > 0 ? pc0(x / leased) : "—"}</td>)}
                <td className="num">{later > 0 ? pc0(later / leased) : "—"}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
      {top.length > 0 && (
        <table className="tbl tbl-static memo-tbl memo-tenants">
          <thead><tr><th>Top tenants</th><th className="num">sf</th><th className="num">Rent $/sf</th><th className="num" title="Against the market rent for the same space">vs market</th><th className="num">Ends</th><th className="num">Credit</th></tr></thead>
          <tbody>
            {top.map((t, i) => {
              const mk = mktFor((t.use ?? dominantUse(rec)) as BuiltClass);
              const d = mk > 0 ? t.rentPsf / mk - 1 : 0;
              const rc = recoveryOf(t);
              return (
                <tr key={t.name + i}>
                  <td><BizLink t={t} />{t.freeUntilM !== undefined && month < t.freeUntilM && <span className="dim"> · free to {monthLabel(t.freeUntilM)}</span>}</td>
                  <td className="num">{Math.round(t.sf).toLocaleString()}</td>
                  <td className="num" title={rc === "gross" ? "A gross lease: the landlord pays the running costs" : rc === "nnn" ? "A net lease (NNN): the tenant pays running costs and tax on top" : "A base-year lease: the tenant pays what the costs rise by"}>{t.rentPsf.toFixed(2)}</td>
                  <td className={"num" + (d < -0.1 ? " v-bad" : "")}>{pctSigned(d, 0)}</td>
                  <td className={"num" + (t.endM - month <= 12 ? " v-bad" : "")}>{monthLabel(t.endM)}</td>
                  <td className="num">{CREDIT_LABEL[t.credit]}</td>
                </tr>
              );
            })}
            {roll.tenants.length > 5 && (
              <tr><td colSpan={6} className="dim">and {roll.tenants.length - 5} more</td></tr>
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
    const income = propertyIncome(game, rec, roll);
    if (!income) return (
      <Section title="Income & expenses">
        <div className="dim" role="status">No income figures yet.</div>
      </Section>
    );
    const { os, cash, inGut } = income;
    // TODAY'S STATEMENT (owner, 2026-12-01): the rent the leases pay, not a potential
    lines = [
      { k: "Rent", v: os.baseRent, title: os.vacantSf > 0 ? `Today's leases. ${sf(os.vacantSf)} stands empty.` : "Today's leases." },
      ...(os.recoveredOpex + os.recoveredTax > 0 ? [{ k: "Tenants pay back", v: os.recoveredOpex + os.recoveredTax, title: "Running costs and property tax the leases make tenants pay (recoveries)." }] : []),
      { k: "All income", v: os.egi, strong: true, rule: true },
      { k: inGut ? "Costs while closed" : "Operating costs", v: -os.opex },
      { k: <>Property tax <WhyButton id={taxWhy(game)} lead={`Property tax ${usd(os.tax)} a year`} /></>, v: -os.tax },
      { k: "Management fee", v: -os.mgmt },
      ...(os.reserve > 0 ? [{ k: "Replacement reserve", v: -os.reserve }] : []),
      ...(os.groundRent > 0 ? [{ k: "Ground rent", v: -os.groundRent }] : []),
      { k: "NOI", v: os.noi, strong: true, rule: true },
    ];
    if (cash.freeRent > 0) lines.push({ k: "Free rent this year", v: -cash.freeRent, title: `NOI in cash while it runs: ${usd(cash.noi)} a year.` });
    ratio = os.egi > 0 ? (os.opex + os.tax + os.mgmt + os.reserve) / os.egi : 0;
    leakage = os.leakage;
  } else {
    // NO ROLL: the market model's own lines (noiLines, what noiYr returns),
    // and the tax is what inPlace took off — so they sum to the header's NOI.
    const nl = noiLines(rec, game.econ, m.cond, false, m.condIdx);
    const tax = nl.noi - m.noi;
    lines = [
      { k: "Rent", v: nl.gpr - nl.vacancy },
      ...(nl.recovered > 0 ? [{ k: "Tenants pay back", v: nl.recovered }] : []),
      { k: "All income", v: nl.egi, strong: true, rule: true },
      { k: "Operating costs", v: -nl.opex },
      { k: "Property tax", v: -tax },
      { k: "Management fee", v: -nl.mgmt },
      { k: "NOI", v: m.noi, strong: true, rule: true },
    ];
    ratio = nl.egi > 0 ? (nl.opex + tax + nl.mgmt) / nl.egi : 0;
  }
  return (
    <Section title="Income & expenses" note={m.estimate ? "an estimate" : "on today's leases"}>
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
        ["Costs take", `${pc0(ratio)} of income`, { title: "Operating costs, tax, management and the reserve, as a share of all income." }],
        leakage !== null && ["The owner pays", `${pc0(leakage)} of running costs and tax`, { bad: leakage > 0.45, title: "The part the leases do not make tenants pay back." }],
        m.h && !m.h.groundLeased && ["Your tax share", usd(propertyTaxYr(rec, m.h, game.econ)) + " a year", { title: "What is left of the bill after tenants pay back their part." }],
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
    <Section title="Debt & equity" note={`owned since ${monthLabel(h.boughtM)}`}>
      <KV rows={[
        loan ? ["Lender", loanLender(loan)] : ["Debt", "none"],
        loan && ["Balance", `${usd(loan.balance)} · ${loan.ratePct.toFixed(2)}% ${(loan.floating ?? loan.product === "float") ? "floating" : "fixed"}`, { strong: true }],
        loan && ["Loan due", monthLabel(loan.maturityM) + (game.month < loan.ioUntilM ? ` · interest-only to ${monthLabel(loan.ioUntilM)}` : ""), { bad: loan.maturityM - game.month <= 12 }],
        h.mezz && h.mezz.balance > 0 && ["Mezzanine", `${usd(h.mezz.balance)} at ${h.mezz.ratePct.toFixed(2)}% · due ${monthLabel(h.mezz.maturityM)}`, { bad: true }],
        ds > 0 && ["Loan payments", `${usd(ds)} a year`],
        d !== null && loan && ["Coverage (DSCR)", `${d.toFixed(2)}× · needs ${loan.minDSCR.toFixed(2)}×`, { bad: d < loan.minDSCR, title: "The last 12 months' NOI over a year of loan payments, tested at each quarter end." }],
        l !== null && loan && ["LTV", ltvTested(loan) ? `${pc0(l)} · at most ${pc0(loan.maxLTV)}` : `${pc0(l)} · not tested`, { bad: ltvTested(loan) && l > loan.maxLTV }],
        ["Cash flow", `${usd(m.noi - ds)} a year`, { bad: m.noi - ds < 0, strong: true, title: "NOI less a year of loan payments." }],
        syn
          ? ["Your equity", usd(syn.yours), { title: `${usd(syn.equity)} in all, of which your investors' ${usd(syn.theirs)}` }]
          : [h.jv ? `Equity · yours ${Math.round((1 - jvShare) * 100)}%` : "Equity", usd(equity), { strong: true }],
        ["Cost", usd(h.costBasis)],
        (h.deprTaken ?? 0) > 0 && ["Depreciation taken", usd(-(h.deprTaken ?? 0))],
        ret && ["Return so far", `${ret.multiple.toFixed(2)}×${ret.irr !== null ? ` · ${pctSigned(ret.irr)} a year` : ""}`, {
          bad: ret.multiple < 1, title: `Before tax, over ${ret.years.toFixed(1)} years: ${usd(ret.cashBack)} paid out to you plus ${usd(ret.equityNow)} of equity today, against ${usd(ret.equityIn)} put in.`,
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
    <Section title="Valuation">
      <KV rows={[
        ["Appraised value", usd(m.value), { strong: true, title: `An appraiser could say ${band(bbl, m.value)}` }],
        ["Value / sf", `${psf0(m.value / Math.max(1, rec.bldgArea))} of floor area · ${psf0(m.value / Math.max(1, m.rentable))} of space to let`],
        ["Cap rate on value", pc1(cap), { title: "A year's NOI over the appraised value." }],
<<<<<<< HEAD
        m.ask !== null && ["Asking price", `${usd(m.ask)} · ${pc1(m.noi / m.ask)} a year on today's NOI · ${Math.abs(m.ask / m.value - 1) < 0.005 ? "at its value" : `${Math.abs((m.ask / m.value - 1) * 100).toFixed(0)}% ${m.ask > m.value ? "over" : "under"} its value`}`, { strong: true }],
        m.listing && ["For sale since", monthLabel(m.listing.listedM)],
        ["Cost to build it new", `${usd(costNew)} · ${psf0(costNew / Math.max(1, rec.bldgArea))}/sf`, { title: "The land plus building this building new today." }],
        vcn !== null && ["Worth at market rents", `${usd(atMarket)} · ${vcn.toFixed(2)}× the cost of a new one`, {
=======
        m.ask !== null && ["Asking price", `${usd(m.ask)} · ${pc1(m.noi / m.ask)} going-in cap · ${Math.abs(m.ask / m.value - 1) < 0.005 ? "at its value" : `${Math.abs((m.ask / m.value - 1) * 100).toFixed(0)}% ${m.ask > m.value ? "over" : "under"} its value`}`, { strong: true }],
        m.listing && ["For sale since", monthLabel(m.listing.listedM)],
        ["Cost to build it new", `${usd(costNew)} · ${psf0(costNew / Math.max(1, rec.bldgArea))}/sf`, { title: "The land plus building this building new today." }],
        vcn !== null && ["Value against cost new", `${vcn.toFixed(2)}×`, {
>>>>>>> origin/main
          bad: vcn > 1 + DEV_MARGIN,
          title: `Let at market rents it is worth ${usd(atMarket)}; land and a new building cost ${usd(costNew)}. Above ${(1 + DEV_MARGIN).toFixed(2)}× new ones are worth building, and competitors build them.`,
        }],
        lastSale
          ? ["Last sale", `${usd(lastSale.amount!)} · ${monthLabel(lastSale.m)}${lastSale.outcome ? ` · ${lastSale.outcome}` : ""}`]
          : ["Last sale", "none on record"],
        h && ["Assessed value", usd(h.assessed ?? h.costBasis), { title: "What the city says it is worth. The property tax is a share of this." }],
      ]} />
    </Section>
  );
}

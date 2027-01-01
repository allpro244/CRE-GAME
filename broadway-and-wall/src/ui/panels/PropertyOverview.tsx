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
import { HISTORIC_STOPS } from "@/ui/kit/Historic";
import { ioWords } from "@/ui/loanCharges";
import { useMemo, type ReactNode } from "react";
import { useStore } from "@/state/store";
import type { GameState, Holding, BuiltClass, Condition } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { CREDIT_LABEL, START_YEAR } from "@/shared/types";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { CLASS_LABEL } from "@/data/types";
import { initialCondIdx, resolveRec, cityAppraisal, marketValueBridge, inPlace, noiLines, remainingAbatement, marketRentPsfYr, useRentPsfYr, flatsRollPsf, flatsMarkPsf, rentableSf, rentableRatio, plateOf, useRentableSf, scoreParts, buildingScore, assetValue, landValue, propertyTaxYr } from "@/iface/gen/value";
import { recoveryOf } from "@/shared/value";
import { DEV_MARGIN, costPaid } from "@/shared/value";
import { maxBuildable, replacementCost } from "@/iface/gen/dev";
import { ownReadOf, streetReader } from "@/iface/gen/plans";
import { streetBestBid } from "@/iface/gen/propmarket";
import { ltv, ltvTested, loanLender } from "@/iface/gen/debt";
import { dscrNow, dscrNowLabel, lenderTest, uncovered } from "@/ui/dscrNow";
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
import type { ApprMove } from "@/shared/types/engine/types";
import { cover, pct, usd, sf, pctSigned, usdSigned } from "@/ui/format";
import { renewalAhead } from "@/ui/renewalAhead";
import { ValueBridgeFold, bridgeLine, leaseRentVsMarket } from "@/ui/panels/ValueBridge";
import { WhyButton } from "@/ui/WhyChain";
import { Gloss } from "@/ui/Glossary";
import { capWhy, valueLead, rentWhy, rentLead, taxWhy } from "@/ui/whyLinks";
import { BizLink } from "@/ui/BizSheet";
import { demandShift, Neighbourhood, occRead, occLabel, useLabel, apMid, appraisedLabel } from "@/ui/panels/shared";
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

export function readMemo(game: GameState, _parcels: ParcelTable, rec: ParcelRecord, bbl: string): MemoRead {
  const h = game.holdings[bbl];
  const listing = h ? undefined : game.listings.find((l) => l.bbl === bbl);
  const { value: { cond, value }, pending: appraisalPending } = withReadStatus(() => {
    // today's condition, not the one its age suggests (rivals.rs grade_of): what sellers and lenders price off
    const cond = h?.condition ?? gradeOf(game, rec);
    return { cond, value: cityAppraisal(game, bbl).v };
  });
  const ask = listing?.ask ?? null;
  const price = ask ?? value;
  // at the price on the table, as the offer page has it: a sale resets the tax bill to the price
  const ip = inPlace(rec, game, bbl, price);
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
    // their market is what others sign flats at here (the Apartments card's market rent), not this building's own ask.
    const resLet = useRentableSf(rec, "multifamily") * (roll.occ ?? 0);
    if (resLet > 0) {
      let_ += resLet; rent += resLet * flatsRollPsf(rec, game.econ, roll); mkt += resLet * useRentPsfYr(rec, game.econ, roll.condition, "multifamily", roll.condIdx);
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
function KeyFig({ label, value, sub, bad, warn, est, why }: {
  label: ReactNode; value: string; sub?: ReactNode; bad?: boolean; warn?: boolean; est?: boolean; why?: ReactNode;
}) {
  return (
    <div className="big-stat key-fig">
      <div className="big-label">{label}{est && <span className="key-est">, estimated</span>}{why && <> {why}</>}</div>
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
  const capBasis = m.ask !== null ? "ask" : "appraisal";
  const r = m.roll ? occRead(rec, m.roll) : null;
  const mtm = m.inPlaceRent !== null && m.marketOnLet ? m.inPlaceRent / m.marketOnLet - 1 : null;
  const br = parcels ? blockReport(game, parcels, rec.block, bbl) : null;
  const drift = br ? demandShift(br) : 0;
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
      <KeyFig label={appraisedLabel(game, bbl)} value={usd(apMid(bbl, m.value))}
        sub={<>{reads.read > 0 ? `Your value ${usd(reads.read)}` : `${psf0(m.value / Math.max(1, m.rentable))}/RSF`}, best bid {reads.best > 0 ? usd(reads.best) : "none"}{m.ask !== null && `, ask ${usd(m.ask)}`}</>}
        why={<WhyButton id={capWhy(game, use)} lead={valueLead(game, use, m.value, m.noi)} />} />
      <KeyFig label="NOI" value={usd(m.noi)} bad={m.noi < 0} est={m.estimate}
        sub={`${pc1(cap)} cap on ${capBasis}`} />
      <KeyFig label="Occupancy" est={m.estimate}
        value={r ? (occFull ? "100%" : pc0(r.lettableOcc)) : pc0(m.occ)}
        warn={m.occ < 0.75}
        sub={r ? (occFull ? `${sf(r.remainderSf)} unleasable remnant` : `${sf(m.rentable * r.occ)} of ${sf(m.rentable)}`) : "Market average"} />
      <KeyFig label={m.inPlaceRent !== null ? "In-place rent/sf" : "Market rent/sf"}
        value={psf(m.inPlaceRent ?? m.marketRent)}
        bad={mtm !== null && mtm < -0.1}
        sub={m.inPlaceRent !== null && m.marketOnLet
          ? `Market ${psf(m.marketOnLet)}${Math.abs(mtm!) < 0.005 ? "" : `, ${pctSigned(Math.abs(mtm!), 0).replace("+", "")} ${mtm! > 0 ? "above" : "below"}`}`
          : m.roll ? undefined : "Rent roll not disclosed"} />
      <KeyFig label={<Gloss term="WALT" />}
        value={m.waltYrs !== null ? `${m.waltYrs.toFixed(1)} yr` : m.flatsOnly && m.roll ? "Annual" : "None"}
        warn={m.waltYrs !== null && m.waltYrs < 3}
        sub={m.waltYrs !== null
          ? `${m.roll!.tenants.length} lease${m.roll!.tenants.length === 1 ? "" : "s"}, ${pc0(rollShare(m.roll!, game.month, 24))} expiring in 24 mo`
          : m.flatsOnly && m.roll ? "Apartment leases" : m.roll ? "No commercial leases" : "Rent roll not disclosed"} />
      <KeyFig label="Demand" value={`${Math.round(m.demand)}`}
        sub={<>{Math.abs(drift) >= 0.5 ? <span className={drift > 0 ? "pos" : "neg"}>{drift > 0 ? "+" : "−"}{Math.abs(drift).toFixed(0)} since {START_YEAR}</span> : `Unchanged since ${START_YEAR}`}, quality score {sp.score}</>} />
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
function KV({ rows }: { rows: ([ReactNode, ReactNode, { bad?: boolean; strong?: boolean }?] | null | false | undefined | 0 | "")[] }) {
  return (
    <table className="tbl tbl-static memo-kv">
      <tbody>
        {rows.filter(Boolean).map((r, i) => {
          const [k, v, o] = r as [ReactNode, ReactNode, { bad?: boolean; strong?: boolean }?];
          return (
            <tr key={i}>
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
        <ValuationSection game={game} parcels={parcels} m={m} />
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
  const mb = maxBuildable(rec);
  const rem = h ? unlettableRemainderSf(rec, h) : 0;
  const stacks = stacksOf(rec);
  const flatFloors = useRentableSf(rec, "multifamily") > 0 ? Math.max(0, rec.floors - stacks.reduce((a, p) => a + p.floors, 0)) : 0;
  const age = START_YEAR + Math.floor(game.month / 12) - rec.yearBuilt;
  const renovating = h?.renovatingUntilM !== undefined && game.month < (h.renovatingUntilM ?? 0);
  return (
    <Section title="Building">
      <KV rows={[
        ["Use", isMixedUse(rec) ? `${useLabel(rec)}, ${mixName(rec)}` : useLabel(rec)],
        [<Gloss key="rsf" term="RSF" />, rem > 0 ? `${sf(m.rentable)}, ${sf(rem)} unleasable remnant` : `${sf(m.rentable)}, ${pc0(rec.net ?? rentableRatio(plateOf(rec), rec.floors))} of GSF`, { strong: true }],
        [<Gloss key="gsf" term="GSF" />, sf(rec.bldgArea)],
        ["Floors", stacks.length
          ? `${rec.floors}: ${stacks.map((p) => `${p.floors} at ${sf(Math.round(p.plateSf))} ${USE_WORD[p.use]}`).join(", ")}`
            + (flatFloors > 0 ? `, ${flatFloors} apartments` : "")
          : String(rec.floors)],
        ["Built", `${rec.yearBuilt}, ${age} yr`],
        ["Lot", sf(rec.lotArea)],
        [<Gloss key="far" term="FAR" />, far.toFixed(1)],
        mb.gsf > 0 && ["Best size", `${Math.round(mb.gsf).toLocaleString()} GSF, ${mb.floors} floor${mb.floors === 1 ? "" : "s"}`],
        ["Class", b ? `${b.grade}, quality score ${sp.score}/100` : `Quality score ${sp.score}/100`, { strong: true }],
        b && ["Building score", `${b.score}/100, ${Math.round((1 - sp.locWeight) * 100)}% weight: structure ${b.structure}/40, condition ${b.condition}/35, newness ${b.competitiveness}/25`],
        ["Condition", COND_WORD[m.cond] + (renovating ? `, renovating to ${monthLabel(h!.renovatingUntilM!)}` : ""), { bad: m.cond === "obsolete" || m.cond === "worn" }],
        game.landmarks?.[m.bbl] !== undefined && ["Historic landmark", HISTORIC_STOPS, { bad: true }],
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
  if ((rec.corridorM ?? 9999) < 90) tags.push("retail corridor");
  const legs = usesOf(rec);
  return (
    <Section title="Location" note={districtLabel(rec)}>
      <KV rows={[
        ["Demand", `${Math.round(m.demand)}/100`, { strong: true }],
        ["Location score", `${sp.location}/100, ${Math.round(sp.locWeight * 100)}% weight`],
        (tags.length > 0 || prem > 1.001) && ["Site", [...tags, ...(prem > 1.001 ? [`${((prem - 1) * 100).toFixed(0)}% land premium`] : [])].join(", ")],
      ]} />
      <table className="tbl tbl-static memo-tbl">
        <thead><tr><th>Use</th><th className="num">Market rent/sf</th><th className="num">District rent/sf</th><th className="num">District vacancy</th><th className="num">City availability</th></tr></thead>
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
                <td className="num">{leg && leg.sf > 0 ? psf(legRent(leg)) : ""}</td>
                <td className={"num" + (dv !== null && dv > cv + 0.03 ? " v-bad" : "")}>{dv !== null ? pc1(dv) : ""}</td>
                <td className="num">{pc1(cv)}</td>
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
      <Section title="Tenants" note="Not disclosed">
        <KV rows={[
          ["Occupancy", `${pc0(m.occ)}, market average`],
          [<Gloss key="rsf" term="RSF" />, sf(m.rentable)],
          ["Market rent", `${psf(m.marketRent)}/sf`],
        ]} />
        <div className="hint">Rent roll disclosed in negotiations or once listed.</div>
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
    <Section title="Tenants" note={m.h ? undefined : "Per seller"} wide>
      <div className="memo-split">
        <KV rows={[
          ["Spaces leased", `${us.leased} of ${us.total}`, { bad: us.leased < us.total * 0.6 }],
          ...us.byUse.filter((u) => u.use !== "multifamily").map((u) => {
            // commercial space by the foot: leased of rentable, and how many tenants
            const ts = roll.tenants.filter((t) => (t.use ?? dominantUse(rec)) === u.use);
            const let_ = ts.reduce((a, t) => a + t.sf, 0);
            const all = Math.round(useRentableSf(rec, u.use));
            const w = USE_WORD[u.use];
            return [`${w[0].toUpperCase()}${w.slice(1)} leased`, `${Math.round(let_).toLocaleString()} of ${sf(all)}, ${ts.length} tenant${ts.length === 1 ? "" : "s"}`, { bad: let_ < all * 0.6 }] as [string, string, { bad: boolean }];
          }),
          ["Occupancy", occLabel(r).replace(" · ", ", "), { strong: true }],
          m.waltYrs !== null && [<Gloss key="walt" term="WALT" />, `${m.waltYrs.toFixed(1)} yr`, { bad: m.waltYrs < 3 }],
          abate > 0 && ["Free rent outstanding", usd(-abate), { bad: true }],
          flats && ["Apartments", `${flats.leased} of ${flats.total} leased, ${sf(unitSf)} each`, { bad: flats.leased < flats.total * 0.6 }],
          flats && ["In-place apartment rent", `${usd(flatRoll * unitSf / 12)}/mo, ${psf(flatRoll)}/sf`],
          flats && ["New apartment leases", `${usd(flatMark * unitSf / 12)}/mo, ${psf(flatMark)}/sf`],
        ]} />
        {leased > 0 && (
          <table className="tbl tbl-static memo-tbl memo-expiry">
            <thead><tr><th>Lease expirations</th>{years.map((y) => <th key={y} className="num">{y}</th>)}<th className="num">Later</th></tr></thead>
            <tbody>
              <tr>
                <td>Share of leased sf</td>
                {byYear.map((x, i) => <td key={i} className={"num" + (x / leased > 0.25 ? " v-bad" : "")}>{x > 0 ? pc0(x / leased) : ""}</td>)}
                <td className="num">{later > 0 ? pc0(later / leased) : ""}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
      {top.length > 0 && (
        <table className="tbl tbl-static memo-tbl memo-tenants">
          <thead><tr><th>Top tenants</th><th className="num">sf</th><th className="num">Rent/sf</th><th className="num">vs market</th><th>Type</th><th className="num">Expires</th><th className="num">Credit</th></tr></thead>
          <tbody>
            {top.map((t, i) => {
              const mk = mktFor((t.use ?? dominantUse(rec)) as BuiltClass);
              const d = mk > 0 ? t.rentPsf / mk - 1 : 0;
              const rc = recoveryOf(t);
              return (
                <tr key={t.name + i}>
                  <td><BizLink t={t} />{t.freeUntilM !== undefined && month < t.freeUntilM && <span className="dim">, free rent to {monthLabel(t.freeUntilM)}</span>}{t.renewal && <span className="dim">, renewed: {renewalAhead(t)}</span>}</td>
                  <td className="num">{Math.round(t.sf).toLocaleString()}</td>
                  <td className="num">${t.rentPsf.toFixed(2)}</td>
                  <td className={"num" + (d < -0.1 ? " v-bad" : "")}>{pctSigned(d, 0)}</td>
                  <td>{rc === "gross" ? <Gloss term="gross lease">Gross</Gloss> : rc === "nnn" ? <Gloss term="NNN" /> : <Gloss term="base-year stop">Base year</Gloss>}</td>
                  <td className={"num" + (t.endM - month <= 12 ? " v-bad" : "")}>{monthLabel(t.endM)}</td>
                  <td className="num">{CREDIT_LABEL[t.credit]}</td>
                </tr>
              );
            })}
            {roll.tenants.length > 5 && (
              <tr><td colSpan={7} className="dim">{roll.tenants.length - 5} more</td></tr>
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
  type L = { k: ReactNode; v: number; strong?: boolean; rule?: boolean };
  let lines: L[];
  let ratio: number, leakage: number | null = null;
  if (roll) {
    const income = propertyIncome(game, rec, roll);
    if (!income) return (
      <Section title="Income">
        <div className="dim" role="status">No income data.</div>
      </Section>
    );
    const { os, cash, inGut } = income;
    // TODAY'S STATEMENT (owner, 2026-12-01): the rent the leases pay, not a potential
    lines = [
      { k: "Base rent", v: os.baseRent },
      ...(os.recoveredOpex + os.recoveredTax > 0 ? [{ k: "Recoveries", v: os.recoveredOpex + os.recoveredTax }] : []),
      { k: <Gloss term="EGI" />, v: os.egi, strong: true, rule: true },
      { k: inGut ? "OpEx while closed" : <Gloss term="OpEx" />, v: -os.opex },
      { k: <>Real estate taxes <WhyButton id={taxWhy(game)} lead={`Real estate taxes ${usd(os.tax)}/yr`} /></>, v: -os.tax },
      { k: "Management fee", v: -os.mgmt },
      ...(os.reserve > 0 ? [{ k: "Replacement reserve", v: -os.reserve }] : []),
      ...(os.groundRent > 0 ? [{ k: "Ground rent", v: -os.groundRent }] : []),
      { k: "NOI", v: os.noi, strong: true, rule: true },
    ];
    if (cash.freeRent > 0) lines.push({ k: "Free rent, per year until it ends", v: -cash.freeRent }, { k: "Cash NOI", v: cash.noi });
    ratio = os.egi > 0 ? (os.opex + os.tax + os.mgmt + os.reserve) / os.egi : 0;
    leakage = os.leakage;
  } else {
    // NO ROLL: the market model's own lines (noiLines, what noiYr returns),
    // and the tax is what inPlace took off — so they sum to the header's NOI.
    const nl = noiLines(rec, game.econ, m.cond, false, m.condIdx);
    const tax = nl.noi - m.noi;
    lines = [
      { k: "Base rent", v: nl.gpr - nl.vacancy },
      ...(nl.recovered > 0 ? [{ k: "Recoveries", v: nl.recovered }] : []),
      { k: <Gloss term="EGI" />, v: nl.egi, strong: true, rule: true },
      { k: <Gloss term="OpEx" />, v: -nl.opex },
      { k: "Real estate taxes", v: -tax },
      { k: "Management fee", v: -nl.mgmt },
      { k: "NOI", v: m.noi, strong: true, rule: true },
    ];
    ratio = nl.egi > 0 ? (nl.opex + tax + nl.mgmt) / nl.egi : 0;
  }
  return (
    <Section title="Income" note={m.estimate ? "Estimated" : "In place"}>
      <table className="tbl tbl-static tbl-stmt memo-tbl memo-stmt">
        <thead><tr><th>Annual</th><th className="num">Amount</th><th className="num">$/RSF</th></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className={l.rule ? "is-rule" : undefined}>
              <td className={l.strong ? "v-strong" : undefined}>{l.k}</td>
              <td className={"num" + (l.strong ? " v-strong" : "") + (l.v < 0 && l.strong ? " v-bad" : "")}>{usd(l.v)}</td>
              <td className="num dim">{psfCell(l.v / rsf)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <KV rows={[
        ["Expense ratio", `${pc0(ratio)} of EGI`],
        leakage !== null && ["Unrecovered", `${pc0(leakage)} of OpEx and taxes`, { bad: leakage > 0.45 }],
        m.h && !m.h.groundLeased && ["Taxes after recoveries", `${usd(propertyTaxYr(rec, m.h, game.econ))}/yr`],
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
  const d = dscrNow(rec, game, h), test = lenderTest(rec, game, h);
  const l = loan ? ltv(rec, game, h, parcels) : null;
  const ret = returnsToDate(game, parcels).find((x) => x.bbl === m.bbl);
  const syn = syndicateView(game, parcels, m.bbl);
  const jvShare = h.jv?.share ?? 0;
  const equity = (m.value - debt) * (1 - jvShare);
  return (
    <Section title="Debt and equity" note={`Acquired ${monthLabel(h.boughtM)}`}>
      <KV rows={[
        loan ? ["Lender", loanLender(loan)] : ["Debt", "None"],
        loan && ["Balance", `${usd(loan.balance)} at ${loan.ratePct.toFixed(2)}% ${(loan.floating ?? loan.product === "float") ? "floating" : "fixed"}`, { strong: true }],
        loan && ["Matures", monthLabel(loan.maturityM) + (ioWords(loan, game.month) && `, ${ioWords(loan, game.month)}`), { bad: loan.maturityM - game.month <= 12 }],
        h.mezz && h.mezz.balance > 0 && ["Mezzanine", `${usd(h.mezz.balance)} at ${h.mezz.ratePct.toFixed(2)}%, matures ${monthLabel(h.mezz.maturityM)}`, { bad: true }],
        ds > 0 && ["Debt service", `${usd(ds)}/yr`],
        d !== null && [<><Gloss key="dscr" term="DSCR" />{dscrNowLabel(h).slice(4)}</>, cover(d, "x"), { bad: uncovered(d) }],
        d !== null && [test?.label ?? "Lender's test", test ? `${test.words}, ${test.when}` : "No DSCR covenant", { bad: !!test?.failing }],
        l !== null && loan && [<Gloss key="ltv" term="LTV" />, ltvTested(loan) ? `${pc0(l)}, max ${pc0(loan.maxLTV)}` : `${pc0(l)}, not tested`, { bad: ltvTested(loan) && l > loan.maxLTV }],
        ["Cash flow after debt", `${usd(m.noi - ds)}/yr`, { bad: m.noi - ds < 0, strong: true }],
        syn
          ? ["Your equity", `${usd(syn.yours)} of ${usd(syn.equity)}`]
          : [h.jv ? `Your ${Math.round((1 - jvShare) * 100)}% equity` : "Equity", usd(equity), { strong: true }],
        (h.swapGain ?? 0) > 0 && ["Paid, incl. closing costs", usd(costPaid(h))],
        ["Cost basis", usd(h.costBasis)],
        (h.deprTaken ?? 0) > 0 && ["Depreciation taken", usd(-(h.deprTaken ?? 0))],
        ret && [<Gloss key="em" term="equity multiple">Equity multiple</Gloss>, `${ret.multiple.toFixed(2)}x over ${ret.years.toFixed(1)} yr`, { bad: ret.multiple < 1 }],
        ret && ret.irr !== null && [<Gloss key="irr" term="IRR" />, pctSigned(ret.irr)],
        ret && ["Equity invested", usd(ret.equityIn)],
        ret && ["Cash returned", usd(ret.cashBack)],
      ]} />
    </Section>
  );
}

/** The January your building was last appraised in, or null: none yet, or struck again since. */
// (a partner coming in keeps the price paid as the year's value: no January has struck one yet, credit.rs hold_mark)
export const appraisedJan = (h: Holding): number | null => (h.yrApprM === undefined && h.yrApprY !== undefined && h.yrApprY * 12 > h.boughtM ? h.yrApprY * 12 : null);
/** What moved it, the largest first. */
export const appraisalParts = (w: ApprMove): [string, number][] => ([
  ...(w.rent === undefined ? [["Market", w.market]] : [["Rents", w.rent], ["Cap rates", w.cap ?? 0], ["Recent sales", w.sales ?? 0]]),
  ["Leases", w.income], ["Condition", w.condition], ["First appraisal against price paid", w.paid],
] as [string, number][]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));

/**
 * YOUR OWN BUILDING'S APPRAISAL, step by step, as a listing's page shows it: what January changed and why, the market's
 * cap rate and rent on the two dates, and the steps to its value at today's market.
 */
export function OwnAppraisal({ game, parcels, rec, h, bare }: { game: GameState; parcels: ParcelTable; rec: ParcelRecord; h: Holding; /** inside a row that names it already */ bare?: boolean }) {
  useNativeReads();
  const br = marketValueBridge(game, rec, h.bbl, h.condition, parcels);
  if (!br) return null;
  const jan = appraisedJan(h), w = jan === null ? null : h.yrWhy;
  const hist = game.econ.history ?? [], at = (m: number) => hist.find((x) => x.q === m);
  const now = jan === null ? undefined : at(jan), was = jan === null ? undefined : at(Math.max(jan - 12, h.boughtM));
  const use = dominantUse(rec) as BuiltClass, cls = useLabel(rec).toLowerCase();
  const caps = now?.cap?.[use] !== undefined && was?.cap?.[use] !== undefined ? `city ${cls} ${pct(now.cap[use])}, was ${pct(was.cap[use])}` : "";
  const rents = now?.rent?.[use] !== undefined && was?.rent?.[use] !== undefined ? `city ${cls} ${pctSigned(now.rent[use] / was.rent[use] - 1)}` : "";
  // (what is too small for a row, and what the market did that has no name, is Other: the rows add up to the change)
  const parts = !w ? [] : appraisalParts(w).filter(([, x]) => Math.abs(x) >= 1000), rest = w ? (h.yrApprV ?? 0) - w.from - parts.reduce((n, [, x]) => n + x, 0) : 0;
  const note: Record<string, string> = { Rents: rents, "Cap rates": caps, Market: [rents && `rents ${rents}`, caps && `cap rates ${caps}`].filter(Boolean).join(", ") };
  const row = (k: string, x: number): [string, string, { bad: boolean }] => [note[k] ? `${k}, ${note[k]}` : k, usdSigned(x), { bad: x < 0 }];
  const told = (
    <>
      <KV rows={[
        jan !== null && [bare ? "Appraised at" : `${monthLabel(jan)} appraisal`, `${usd(h.yrApprV ?? 0)}${w ? `, was ${usd(w.from)}` : ""}`, { strong: true }],
        ...parts.map(([k, x]) => row(k, x)),
        Math.abs(rest) >= 1000 && row("Other", rest),
      ]} />
      <table className="tbl tbl-static memo-tbl">
        <thead><tr><th>At today's market</th><th className="num">Amount</th></tr></thead>
        <tbody>
          {br.steps.map((st, i) => <tr key={st.key}><td>{bridgeLine(st.key, br, leaseRentVsMarket(game.econ, rec, h), isMixedUse(rec))}</td><td className="num">{i === 0 ? usd(st.v) : usdSigned(st.v)}</td></tr>)}
          <tr className="is-rule"><td className="v-strong">Value today</td><td className="num v-strong">{usd(br.total)}</td></tr>
        </tbody>
      </table>
    </>
  );
  return bare ? told : <Section title="Appraisal" wide>{told}</Section>;
}

function ValuationSection({ game, parcels, m }: { game: GameState; parcels: ParcelTable; m: MemoRead }) {
  useNativeReads();
  const { rec, h, bbl } = m;
  const costNew = replacementCost(rec as never, game.econ) + landValue(rec, game.econ);
  const atMarket = assetValue(rec, game.econ, m.cond, m.condIdx ?? initialCondIdx(rec, game.month, m.cond));
  const vcn = costNew > 0 ? atMarket / costNew : null;
  const lastSale = propertyTimeline(game, bbl).find((e) => e.kind === "trade" && (e.amount ?? 0) > 0);
  // the one appraisal every page quotes: the middle of its range
  const value = apMid(bbl, m.value);
  const cap = value > 0 ? m.noi / value : 0;
  return (
    <Section title="Valuation">
      <KV rows={[
        [appraisedLabel(game, bbl), usd(value), { strong: true }],
        ["Appraised value/sf", `${psf0(value / Math.max(1, rec.bldgArea))} GSF, ${psf0(value / Math.max(1, m.rentable))} RSF`],
        m.ask === null && [<Gloss key="cap" term="cap rate">Cap rate</Gloss>, pc1(cap)],
        m.ask !== null && ["Asking price", `${usd(m.ask)}, ${pc1(m.noi / m.ask)} going-in cap, ${Math.abs(m.ask / value - 1) < 0.005 ? "at appraisal" : `${Math.abs((m.ask / value - 1) * 100).toFixed(0)}% ${m.ask > value ? "above" : "below"} appraisal`}`, { strong: true }],
        m.listing && ["Listed", monthLabel(m.listing.listedM)],
        ["Replacement cost with land", `${usd(costNew)}, ${psf0(costNew / Math.max(1, rec.bldgArea))}/GSF`],
        ["Value at market rents", usd(atMarket)],
        vcn !== null && ["Value/replacement cost", `${vcn.toFixed(2)}x, new supply above ${(1 + DEV_MARGIN).toFixed(2)}x`, { bad: vcn > 1 + DEV_MARGIN }],
        lastSale
          ? ["Last sale", `${usd(lastSale.amount!)}, ${monthLabel(lastSale.m)}${lastSale.outcome ? `, ${lastSale.outcome}` : ""}`]
          : ["Last sale", "None on record"],
        h && ["Assessed value", usd(h.assessed ?? h.costBasis)],
      ]} />
      <ValueBridgeFold mixed={isMixedUse(rec)} br={marketValueBridge(game, rec, bbl, m.cond, parcels)} rentVs={m.roll ? leaseRentVsMarket(game.econ, rec, m.roll) : null} />
    </Section>
  );
}

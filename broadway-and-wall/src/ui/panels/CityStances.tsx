import { useStore } from "@/state/store";
import { districtLabelOf } from "@/iface/gen/mix";
import { portfolioIndustries } from "@/iface/gen/comps";
import { INDUSTRY_LABEL, SECTORS } from "@/shared/market";
import { resolveRec } from "@/iface/gen/value";
import { monthLabel } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { varianceFindings, findingsLine } from "@/iface/gen/zoning";
import { Row } from "@/ui/panels/shared";
import { useNativeReads } from "@/state/nativeReads";

/**
 * TWO STANCES OF CITY → MARKETS that used to be Research tabs.
 *
 * Employers (the old Trades) is a demand driver — the industries that fill the
 * space markets — and Districts (rezoning) is the geography of the envelope.
 * Both are read against the rent and vacancy on the Markets page, so they are
 * stances beside the four classes, land and the banks rather than a separate
 * room.
 */

/** Counsel's read of a pending hearing: the board's findings on today's record (zoning.ts varianceFindings — the board decides on findings, not odds). */
export const counselRead = (game: GameState, parcels: ParcelTable, a: { bbl: string; grant: number; targetFar?: number }) => {
  const rec = resolveRec(parcels, game, a.bbl);
  const f = rec ? varianceFindings(game, parcels, a.bbl, a.targetFar ?? Math.max(rec.farMaxComm, rec.farMaxRes, 2) + a.grant) : null;
  return f ? findingsLine(f) : "the lot is gone";
};

/** Every variance application the firm has in front of the board. */
export function pendingHearings(game: GameState) {
  const apps = Object.values(game.varianceApps ?? {});
  // The legacy singular field survives on a save loaded mid-session; the
  // migration folds it in on the next tick, so read both here.
  if (game.varianceApp && !apps.some((a) => a.bbl === game.varianceApp!.bbl)) apps.push(game.varianceApp);
  return apps.sort((a, b) => a.decideM - b.decideM);
}

/** WHICH WAY THE BOARD IS LEANING. The walk is scarcity-driven — a city short
 *  of room gets its envelopes let out, a glutted one gets them pulled in — and
 *  the recent record is the only forward read a landowner gets. zoneLog keeps
 *  one entry per district (its last move), so this counts districts moved, not
 *  motions heard. */
export function boardClimate(game: GameState) {
  const moved = Object.values(game.zoneLog ?? {}).filter((v) => game.month - v.m <= 60);
  const up = moved.filter((v) => v.dir === 1).length;
  const down = moved.length - up;
  const text = moved.length === 0
    ? "none in five years"
    : `in five years ${up} district${up === 1 ? "" : "s"} may build more, ${down} less`;
  return { up, down, text };
}

export function Districts() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const apps = pendingHearings(game);
  const climate = boardClimate(game);
  const dists = [...new Set(Object.values(parcels).map((p) => p.district).filter(Boolean))].sort();
  return (
    <div>
      <div className="page-section" title="The city can change how much may be built in a whole district, and land there gains or loses value at once. You cannot decide it, but you can own land before it happens.">Districts</div>
      {/* YOUR OWN PAPER IN FRONT OF THE BOARD. The parcel card shows one
          application on one lot; a firm with three filings pending had no page
          that listed them, and a hearing date you cannot see is a hearing you
          find out about from the news. */}
      {apps.length > 0 && (
        <>
          <div className="page-section-head" style={{ marginTop: 8 }}>Your hearings · {apps.length}</div>
          <div className="mini-list" style={{ marginBottom: 10 }}>
            {apps.map((a) => (
              <button
                key={a.bbl}
                className="neighbor"
                title={`Filed ${monthLabel(a.filedM)}. Click to see the lot on the map.`}
                onClick={() => useStore.getState().focus(a.bbl, true)}
              >
                <span className="neighbor-addr">{resolveRec(parcels, game, a.bbl)?.address ?? a.bbl}</span>
                <span className="neighbor-meta mono">
                  you asked for {a.grant.toFixed(1)} more FAR · decided {monthLabel(a.decideM)} · your lawyer's view: {counselRead(game, parcels, a).replace(" — ", ": ")}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="grid" style={{ marginBottom: 8 }}>
        <Row k="Zoning changes" v={climate.text} strong={climate.up > climate.down} bad={climate.down > climate.up} />
      </div>
      <table className="tbl">
        <thead>
          <tr><th>District</th><th className="num" title="How big a building the rules allow now, against the start of the game. 120% means a fifth bigger.">Allowed size, against 2000</th><th>Last change</th><th>What changed</th></tr>
        </thead>
        <tbody>
          {dists.map((d) => {
            const adj = game.zoneAdj?.[d] ?? 1;
            const log = game.zoneLog?.[d];
            return (
              <tr key={d}>
                <td>{districtLabelOf(parcels, d)}</td>
                <td className={"num" + (adj < 1 ? " neg" : "")}>{(adj * 100).toFixed(0)}%</td>
                <td className="dim">{log ? monthLabel(log.m) : "never"}</td>
                <td className={log?.dir === -1 ? "neg" : "dim"}>
                  {log ? (log.dir === 1 ? "may build more" : "may build less") : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** One industry's cycle and what it means for a landlord. */
function tradeRead(ph: string, mySh: number) {
  return ph === "bust" && mySh > 0.25 ? "Cutting jobs, and much of your rent comes from it: expect vacancies"
    : ph === "bust" ? "Cutting jobs: expect vacancies"
    : ph === "boom" ? "Hiring: they need more space and will pay to stay"
    : "Steady";
}

/** econ.industryMom is four times the month's job growth over the industry's own five-year pace, smoothed
 *  (engine-rs month/market.rs, MOM_UNITS), so three of it is a year's growth over that pace. */
const jobsAYear = (mom: number) => { const v = Number((mom * 300).toFixed(1)); return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}% a year`; };

export function tradeRows(game: GameState) {
  const mine = portfolioIndustries(game);
  const byMe = new Map(mine.rows.map((r) => [r.sector, r.share]));
  return SECTORS.map((k) => ({
    k,
    label: INDUSTRY_LABEL[k],
    mom: game.econ.industryMom?.[k] ?? 0,
    phase: game.econ.industryPhase?.[k] ?? "steady",
    mine: byMe.get(k) ?? 0,
  }));
}

/** THE TRADES. A separate cycle from the four asset classes and the reason two
 *  identical office buildings are different assets: one let to insurers, one
 *  let to startups. */
export function Employers() {
  const game = useStore((s) => s.game)!;
  return (
    <div>
      <div className="page-section" title="Each industry has its own good and bad years, whatever the property market does. A building let to an industry that is cutting jobs empties sooner than the one next door.">Industries and their jobs</div>
      <table className="tbl">
        <thead>
          <tr><th>Industry</th><th className="num" title="How fast it is adding or cutting jobs, against its own pace over the last five years.">Jobs, against its usual pace</th><th className="num" title="How much of the rent you collect comes from tenants in this industry.">Share of your rent</th><th>What it means</th></tr>
        </thead>
        <tbody>
          {tradeRows(game).map((t) => (
            <tr key={t.k}>
              <td>{t.label}</td>
              <td className={"num" + (t.mom < -0.004 ? " neg" : "")}>{jobsAYear(t.mom)}</td>
              <td className={"num" + (t.mine > 0.4 ? " neg" : "")}>{t.mine > 0 ? `${(t.mine * 100).toFixed(0)}%` : "—"}</td>
              <td className={t.phase === "bust" ? "neg" : "dim"}>{tradeRead(t.phase, t.mine)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

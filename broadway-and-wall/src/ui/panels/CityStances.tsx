import { useStore } from "@/state/store";
import { portfolioIndustries } from "@/iface/gen/comps";
import { INDUSTRY_LABEL, SECTORS } from "@/shared/market";
import type { GameState } from "@/shared/engineTypes";

/** Employers: the industries that fill the space markets, read against the rent and vacancy on the Markets page. */

const PHASE: Record<string, string> = { bust: "Cutting", boom: "Hiring" };

/** econ.industryMom is four times the month's job growth over the industry's own five-year pace, smoothed
 *  (engine-rs month/market.rs, MOM_UNITS), so three of it is a year's growth over that pace. */
const jobsAYear = (mom: number) => { const v = Number((mom * 300).toFixed(1)); return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}%`; };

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
    <table className="tb">
      <thead>
        <tr><th>Industry</th><th>Status</th><th className="n">Job growth vs 5 yr pace, a year</th><th className="n">Share of your rent</th></tr>
      </thead>
      <tbody>
        {tradeRows(game).map((t) => (
          <tr key={t.k}>
            <td>{t.label}</td>
            <td className={t.phase === "bust" ? "neg" : ""}>{PHASE[t.phase] ?? "Steady"}</td>
            <td className={"n" + (t.mom < -0.004 ? " neg" : "")}>{jobsAYear(t.mom)}</td>
            <td className={"n" + (t.mine > 0.4 ? " warn" : "")}>{t.mine > 0 ? `${(t.mine * 100).toFixed(0)}%` : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

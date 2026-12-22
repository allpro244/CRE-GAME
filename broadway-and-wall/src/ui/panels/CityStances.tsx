import { useStore } from "@/state/store";
import { portfolioIndustries } from "@/iface/gen/comps";
import { INDUSTRY_LABEL, SECTORS } from "@/shared/market";
import type { GameState } from "@/shared/engineTypes";

/** Employers: the industries that fill the space markets, read against the rent and vacancy on the Markets page. */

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
      <table className="tbl">
        <thead>
          <tr><th>Industry</th><th className="num" title="How fast it is adding or cutting jobs, against its own pace over the last five years.">Jobs, against its usual pace</th><th className="num" title="How much of the rent you collect comes from tenants in this industry.">Share of your rent</th><th title="Each industry is judged against how much it usually swings, so the same figure can be steady for one and a cut for another.">What it means</th></tr>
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

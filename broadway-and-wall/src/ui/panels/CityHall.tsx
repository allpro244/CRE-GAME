import type { ReactNode } from "react";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { revTotal, opSpend, cityDebt } from "@/iface/gen/citygov";
import type { BudgetLines } from "@/shared/types/engine/citygov";
import { PLATFORM_LABEL, PLATFORM_PARTY } from "@/shared/citygov";
import { TAX_RATE } from "@/shared/value";
import { ASSESS_RATIO, REVAL_YEARS } from "@/shared/value";
import { plain } from "@/ui/panels/markets/Today";
import { useNativeReads } from "@/state/nativeReads";

const M = (v: number) => `${v < 0 ? "−" : ""}$${(Math.abs(v) / 1e6).toFixed(1)}M`;
const P = (v: number, d = 2) => `${(v * 100).toFixed(d)}%`;

/**
 * CITY HALL — the government that levies the tax line on every building
 * (citygov.ts). Numbers first: the budget by line, the debt and what the
 * market charges the city for it, the policies in force, and who is mayor.
 */
export function CityHallBox({ open = false, record = true }: { open?: boolean; record?: boolean }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const g = game.econ.gov;
  if (!g) return null;
  // The last full fiscal year where there is one; otherwise this month, annualised.
  const fy: BudgetLines = g.lastFy ?? g.mo;
  const k = g.lastFy ? 1 : 12;
  const rev = revTotal(fy) * k, op = opSpend(fy) * k;
  const serial = (fy.principal - fy.notesRepaid) * k;
  const bal = rev - op - serial;
  const debt = cityDebt(g), notes = cityDebt(g, "note"), state = cityDebt(g, "state");
  const pol = g.policy;
  const yr = (m: number) => START_YEAR + Math.floor(m / 12);
  // the city's year runs July to June (citygov.rs fiscal_year), so the first one closed holds only the game's first months
  const fyLabel = g.lastFy ? (g.lastFy.yr > START_YEAR ? `year to Jun ${g.lastFy.yr}` : `first months, to Jun ${g.lastFy.yr}`) : "this month, annualized";
  const r = (k: ReactNode, v: ReactNode, o: { on?: boolean; i?: boolean; tone?: string } = {}) => (
    <tr className={o.on ? "on" : undefined}><td className={o.i ? "i" : undefined}>{k}</td><td className={"n" + (o.tone ? ` ${o.tone}` : "")}>{v}</td></tr>
  );
  return (
    <details className="page-section" style={{ marginTop: 16 }} open={open}>
      <summary style={{ cursor: "pointer" }}>
        City Hall. Mayor {g.mayor.name}, {PLATFORM_LABEL[g.mayor.platform]}{g.control ? ". Under state control" : ""}
      </summary>
      <div className="tb-group" style={{ marginTop: 8 }}>
        <table className="tb">
          <thead><tr><th colSpan={2}>Policy</th></tr></thead>
          <tbody>
            {r("Real estate tax, of assessed market value", P(pol.propRate), { on: true })}
            {r("Rate at game start", P(TAX_RATE), { i: true })}
            {r("Mill rate", `${(pol.propRate / ASSESS_RATIO * 1000).toFixed(2)} on ${P(ASSESS_RATIO, 0)} of value`, { i: true })}
            {r(`Revaluation, every ${REVAL_YEARS} yr`, g.reval ? `Last ${yr(g.reval.m)}` : "None yet", { i: true })}
            {r("Transfer tax, paid by seller", P(pol.transferRate, 1))}
            {r("Payroll tax", P(pol.wageRate))}
            {r("Sales tax, local", P(pol.salesRate, 1))}
            {r("Tax abatement, new buildings", pol.abate ? `${Math.round(pol.abate.pct * 100)}% for ${pol.abate.years} yr` : "None")}
            {r("Rent stabilization, apartments", pol.rentCap ? `Built by ${pol.rentCap.sinceYr}: renewals up to about 70% of inflation` : "None")}
            {r("City services", `${(pol.service * 100).toFixed(0)}% of normal`, { tone: pol.service < 0.95 ? "warn" : undefined })}
          </tbody>
        </table>
        <table className="tb">
          <thead><tr><th colSpan={2}>Mayor</th></tr></thead>
          <tbody>
            {r("Party", PLATFORM_PARTY[g.mayor.platform])}
            {r("Term", g.mayor.terms)}
            {r("Vote share", `${(g.mayor.share * 100).toFixed(0)}%`)}
            {r("Next election", monthLabel(g.mayor.nextElectionM))}
            {g.control && r("State control", `Since ${yr(g.control.sinceM)}, ${g.control.balancedYrs} of 3 balanced years`, { tone: "neg" })}
          </tbody>
        </table>
        <table className="tb">
          <thead><tr><th colSpan={2}>Budget, {fyLabel}</th></tr></thead>
          <tbody>
            {r("Revenue", M(rev), { on: true })}
            {r("Real estate tax", M(fy.rev.property * k), { i: true })}
            {r("Payroll tax", M(fy.rev.payroll * k), { i: true })}
            {r("Sales tax", M(fy.rev.sales * k), { i: true })}
            {r("Transfer tax", M(fy.rev.transfer * k), { i: true })}
            {r("Fees", M(fy.rev.fees * k), { i: true })}
            {r("State aid", M(fy.rev.aid * k), { i: true })}
            {r("Interest income", M(fy.rev.interest * k), { i: true })}
            {r("Spending", M(op + serial), { on: true })}
            {r("Services", M(fy.spend.services * k), { i: true })}
            {r("Schools", M(fy.spend.schools * k), { i: true })}
            {r("Pensions", M(fy.spend.pensions * k), { i: true })}
            {r("Interest", M(fy.spend.interest * k), { i: true })}
            {r("Principal", M(serial), { i: true })}
            {r(bal >= 0 ? "Surplus" : "Deficit", `${M(Math.abs(bal))}, ${P(Math.abs(bal) / Math.max(1, rev), 1)} of revenue`, { on: true, tone: bal < 0 ? "neg" : undefined })}
            {r("Capital spending, bond funded", M(fy.spend.capital * k))}
          </tbody>
        </table>
        <table className="tb">
          <thead><tr><th colSpan={2}>Debt</th></tr></thead>
          <tbody>
            {r("Cash", M(g.cash), { tone: g.cash < 0 ? "neg" : undefined })}
            {r("Debt outstanding", `${M(debt)}, ${(debt / Math.max(1, g.rev12)).toFixed(2)}x revenue`, { on: true })}
            {notes > 0 && r("Notes due within 12 mo", M(notes), { i: true, tone: "neg" })}
            {state > 0 && r("State guaranteed", M(state), { i: true })}
            {r("Bond spread, market shuts near 300 bps", `${(g.spread * 100).toFixed(0)} bps`, { tone: g.spread > 1.5 ? "neg" : undefined })}
            {r("Bond market access", g.control ? "State agency only" : g.open ? "Open" : "Shut", { tone: g.open ? undefined : "neg" })}
            {r("Pensions funded", `${P(g.pension.assets / Math.max(1, g.pension.liab), 0)}, ${M(g.pension.assets)} of ${M(g.pension.liab)}`, { tone: g.pension.assets < 0.6 * g.pension.liab ? "warn" : undefined })}
            {r("Fiscal crises", g.crises.length ? g.crises.map((c) => yr(c.m)).join(", ") : "None", { tone: g.crises.length > 0 ? "neg" : undefined })}
          </tbody>
        </table>
        {record && g.log.length > 0 && <LogTable rows={g.log.slice(-6).reverse()} />}
      </div>
    </details>
  );
}

function LogTable({ rows }: { rows: { m: number; text: string }[] }) {
  return (
    <table className="tb">
      <thead><tr><th colSpan={2}>City Hall record</th></tr></thead>
      <tbody>
        {!rows.length && <tr><td colSpan={2}>None</td></tr>}
        {rows.map((x, i) => <tr key={i}><td style={{ whiteSpace: "nowrap", width: 80 }}>{monthLabel(x.m)}</td><td>{plain(x.text)}</td></tr>)}
      </tbody>
    </table>
  );
}

/** City Hall's record, newest first — Markets → Record carries it on its own. */
export function CityHallRecord() {
  useNativeReads();
  const g = useStore((s) => s.game?.econ.gov);
  if (!g) return null;
  // the engine resets the rate at a revaluation without a line in its log (citygov.rs), so two budgets in a row disagree: say it here
  const log = [...g.log];
  if (g.reval && g.reval.m > 0) log.push({ m: g.reval.m, kind: "policy", text: "Every building revalued. Real estate tax rate reset to raise about the same total." });
  log.sort((a, b) => a.m - b.m);
  return <LogTable rows={log.slice(-12).reverse()} />;
}

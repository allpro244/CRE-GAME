import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { revTotal, opSpend, cityDebt } from "@/iface/gen/citygov";
import type { BudgetLines } from "@/shared/types/engine/citygov";
import { PLATFORM_LABEL, PLATFORM_PARTY } from "@/shared/citygov";
import { TAX_RATE } from "@/shared/value";
import { ASSESS_RATIO, REVAL_YEARS } from "@/shared/value";
import { Row } from "@/ui/panels/shared";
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
  const fyLabel = g.lastFy ? (g.lastFy.yr > START_YEAR ? `year to June ${g.lastFy.yr}` : `first months, to June ${g.lastFy.yr}`) : "this month, as a yearly figure";
  return (
    <details className="page-section" style={{ marginTop: 14 }} open={open}>
      <summary style={{ cursor: "pointer" }}>
        City Hall · Mayor {g.mayor.name} ({PLATFORM_LABEL[g.mayor.platform]}) · property tax {P(pol.propRate)} · {bal >= 0 ? "surplus" : "deficit"} {M(Math.abs(bal))}{g.control ? " · run by a state board" : ""}
      </summary>
      <div className="grid">
        <Row k="Mayor" v={`${g.mayor.name} · ${PLATFORM_PARTY[g.mayor.platform]}`} strong title={`Elected with ${(g.mayor.share * 100).toFixed(0)}% of the vote. Term ${g.mayor.terms}.`} />
        <Row k="Platform" v={PLATFORM_LABEL[g.mayor.platform]} />
        <Row k="Next election" v={monthLabel(g.mayor.nextElectionM)} />
        {g.control && <Row k="State control" v={`since ${yr(g.control.sinceM)} · ${g.control.balancedYrs} of the 3 balanced years it needs`} bad title="A state board runs the city's money until the budget has balanced for three years." />}
      </div>
      <div className="page-section" style={{ marginTop: 10 }}>Budget · {fyLabel}</div>
      <div className="grid">
        <Row k="Revenue" v={M(rev)} strong />
        <Row k="  Property tax" v={M(fy.rev.property * k)} />
        <Row k="  Payroll tax" v={M(fy.rev.payroll * k)} />
        <Row k="  Sales tax" v={M(fy.rev.sales * k)} />
        <Row k="  Transfer tax" v={M(fy.rev.transfer * k)} title="Paid when a building is sold" />
        <Row k="  Fees" v={M(fy.rev.fees * k)} />
        <Row k="  State aid" v={M(fy.rev.aid * k)} />
        <Row k="  Interest it earns" v={M(fy.rev.interest * k)} />
        <Row k="Spending" v={M(op + serial)} strong />
        <Row k="  Services" v={M(fy.spend.services * k)} title="Police, fire, sanitation, roads, parks" />
        <Row k="  Schools" v={M(fy.spend.schools * k)} />
        <Row k="  Pensions" v={M(fy.spend.pensions * k)} />
        <Row k="  Debt interest" v={M(fy.spend.interest * k)} />
        <Row k="  Debt principal" v={M(serial)} />
        <Row k={bal >= 0 ? "Surplus" : "Deficit"} v={`${M(Math.abs(bal))} (${P(Math.abs(bal) / Math.max(1, rev), 1)} of revenue)`} bad={bal < 0} strong />
        <Row k="Capital spending" v={M(fy.spend.capital * k)} title="Streets, stations and parks, paid for with borrowed money" />
      </div>
      <div className="page-section" style={{ marginTop: 10 }}>Debt</div>
      <div className="grid">
        <Row k="Cash" v={M(g.cash)} bad={g.cash < 0} title={g.cash < 0 ? "Below zero: the city has bills it has not paid" : undefined} />
        <Row k="What it owes" v={M(debt)} strong />
        {notes > 0 && <Row k="  Short loans" v={M(notes)} bad title="Borrowed to pay the bills, and due within the year" />}
        {state > 0 && <Row k="  Guaranteed by the state" v={M(state)} />}
        <Row k="Debt, against a year's revenue" v={`${(debt / Math.max(1, g.rev12)).toFixed(2)}×`} />
        <Row k="Extra interest it pays" v={`${g.spread.toFixed(2)} pts`} bad={g.spread > 1.5} title="Over what a sound city pays on its bonds. Near 3 points nobody lends to it any more." />
        <Row k="Can it borrow" v={g.control ? "only through a state agency" : g.open ? "yes" : "no, investors have stopped buying its bonds"} bad={!g.open} />
        <Row k="Pensions already paid for" v={P(g.pension.assets / Math.max(1, g.pension.liab), 0)} warn={g.pension.assets < 0.6 * g.pension.liab}
          title={`It has promised its workers ${M(g.pension.liab)} and set aside ${M(g.pension.assets)}`} />
        <Row k="Money crises" v={g.crises.length ? g.crises.map((c) => yr(c.m)).join(", ") : "none"} bad={g.crises.length > 0} />
      </div>
      <div className="page-section" style={{ marginTop: 10 }}>Policy</div>
      <div className="grid">
        <Row k="Property tax" v={`${P(pol.propRate)} a year`} strong title={`Of the value the city puts on a building (${(pol.propRate / ASSESS_RATIO * 1000).toFixed(2)} mills on ${P(ASSESS_RATIO, 0)} of it). It was ${P(TAX_RATE)} when the game began. Every ${REVAL_YEARS} years the city values every building again${g.reval ? `, last in ${yr(g.reval.m)}` : ""}, and resets the rate so that the town pays about the same in all.`} />
        <Row k="Payroll tax" v={P(pol.wageRate)} />
        <Row k="Sales tax, local" v={P(pol.salesRate, 1)} />
        <Row k="Transfer tax" v={P(pol.transferRate, 1)} title="Of the price, paid by the seller when a building is sold" />
        <Row k="Tax break on new buildings" v={pol.abate ? `${Math.round(pol.abate.pct * 100)}% off for ${pol.abate.years} years` : "none"} />
        <Row k="Rent rules" v={pol.rentCap ? `limits in buildings from ${pol.rentCap.sinceYr} or before` : "none"} title={pol.rentCap ? "When an apartment lease renews there, the rent may rise by about 70% of inflation at most" : undefined} />
        <Row k="Service level" v={`${(pol.service * 100).toFixed(0)}% of normal`} warn={pol.service < 0.95} />
      </div>
      {record && g.log.length > 0 && (
        <>
          <div className="page-section" style={{ marginTop: 10 }}>Record</div>
          <div className="hint" style={{ lineHeight: 1.5 }}>
            {g.log.slice(-6).reverse().map((x, i) => <div key={i}>{monthLabel(x.m)} · {plain(x.text)}</div>)}
          </div>
        </>
      )}
    </details>
  );
}

/** City Hall's record, newest first — Markets → Record carries it on its own. */
export function CityHallRecord() {
  useNativeReads();
  const g = useStore((s) => s.game?.econ.gov);
  if (!g) return null;
  // the engine resets the rate at a revaluation without a line in its log (citygov.rs), so two budgets in a row disagree: say it here
  const log = [...g.log];
  if (g.reval && g.reval.m > 0) log.push({ m: g.reval.m, kind: "policy", text: "The city put a new value on every building, and reset the property tax rate so the town pays about the same in all." });
  log.sort((a, b) => a.m - b.m);
  return (
    <>
      <div className="page-section">What City Hall has done</div>
      {log.length === 0 ? <div className="dim">Nothing yet.</div> : (
        <div className="grid">
          {log.slice(-12).reverse().map((x, i) => (
            <div key={i} style={{ display: "contents" }}>
              <div className="k mono">{monthLabel(x.m)}</div><div className="v" style={{ textAlign: "left" }}>{plain(x.text)}</div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

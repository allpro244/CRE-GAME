/**
 * A YEAR'S INCOME AS A FALL OF BARS: what comes in, what each expense takes, and what is left. One building's Income card and a
 * package's (PackageBook.tsx) draw the same one.
 */
import { usd } from "@/ui/format";

const pc0 = (x: number) => `${Math.round(x * 100)}%`;

/** The engine's operating statement (value.rs operating_statement), or several of them added up. */
export interface IncomeYear {
  baseRent: number; recoveredOpex: number; recoveredTax: number; egi: number;
  opex: number; tax: number; mgmt: number; reserve?: number; groundRent?: number; noi: number;
  /** In `egi` and not rent from tenants: a lot's parking, rent for land let on a ground lease. */
  other?: [string, number][];
  /** What empty lots cost to keep. */
  lots?: number;
}

export function IncomeFall({ os, dsYr, feet, abatement, theirs, closed }: {
  os: IncomeYear; dsYr: number;
  /** rentable feet the per foot figures are over */
  feet: number;
  /** free rent still owed */
  abatement: number;
  /** not yours: what is left after a loan is beside the loans */
  theirs?: boolean;
  /** under renovation, with nobody in it */
  closed?: boolean;
}) {
  const back = os.recoveredOpex + os.recoveredTax;
  const scale = Math.max(1, os.egi);
  type L = { k: string; v: number; from: number; to: number; cls: string; strong?: boolean };
  const lines: L[] = [];
  let run = 0;
  const into = (k: string, v: number) => { lines.push({ k, v, from: run, to: run + v, cls: "in" }); run += v; };
  into("Rent", os.baseRent);
  if (back > 0) into("Recoveries", back);
  for (const [k, v] of os.other ?? []) if (v > 0) into(k, v);
  run = os.egi;
  const out = (k: string, v: number) => { if (v > 0) { lines.push({ k, v: -v, from: run - v, to: run, cls: "out" }); run -= v; } };
  out(closed ? "OpEx, closed" : "OpEx", os.opex);
  out("Real estate taxes", os.tax);
  out("Management", os.mgmt);
  out("Reserves", os.reserve ?? 0);
  out("Ground rent", os.groundRent ?? 0);
  out("Empty lots", os.lots ?? 0);
  lines.push({ k: "NOI", v: os.noi, from: 0, to: os.noi, cls: "net", strong: true });
  if (dsYr > 0) lines.push({ k: "Debt service", v: -dsYr, from: os.noi - dsYr, to: os.noi, cls: "out" });
  const cf = os.noi - dsYr;
  if (!theirs) lines.push({ k: "Cash flow", v: cf, from: 0, to: cf, cls: cf < 0 ? "neg" : "net", strong: true });
  const x = (v: number) => Math.max(0, Math.min(100, (v / scale) * 100));
  const ft = Math.max(1, feet);
  const perFt = (v: number) => feet <= 0 ? "" : `${v / ft <= -0.005 ? "−" : ""}$${Math.abs(v / ft).toFixed(2)}`;
  const costs = os.opex + os.tax + os.mgmt + (os.reserve ?? 0) + (os.lots ?? 0);
  // what the tenants do not bill back: the same share the statement calls leakage, in dollars
  const unrecovered = Math.max(0, os.opex + os.tax - back), leakage = os.opex + os.tax > 0 ? unrecovered / (os.opex + os.tax) : 0;
  type N = { k: string; note: string; v: number; warn?: boolean };
  const notes: N[] = [
    { k: "Total expenses", note: os.egi > 0 ? `${pc0(costs / os.egi)} of revenue` : "no revenue", v: -costs },
    { k: "Unrecovered", note: `${pc0(leakage)} of OpEx and taxes`, v: unrecovered >= 1.5 ? -unrecovered : 0, warn: leakage > 0.45 },
  ];
  if (abatement > 0) notes.push({ k: "Free rent owed", note: "total, credited to a buyer", v: -abatement });
  return (
    <>
      <div className="pf-fall">
        <div className="pf-fall-row pf-fall-head">
          <span /><span /><span className="pf-fall-v">Per year</span><span className="pf-fall-v">$/RSF</span>
        </div>
        {lines.map((l) => {
          const a = x(Math.min(l.from, l.to)), b = x(Math.max(l.from, l.to));
          return (
            <div key={l.k} className={"pf-fall-row" + (l.strong ? " pf-fall-strong" : "")}>
              <span className="pf-fall-k">{l.k}</span>
              <span className="pf-fall-track"><i className={`pf-fall-bar pf-fall-${l.cls}`} style={{ left: `${a.toFixed(1)}%`, width: `${Math.max(0.8, b - a).toFixed(1)}%` }} /></span>
              <span className={"pf-fall-v" + (l.v < 0 && l.strong ? " pf-warn" : "")}>{usd(l.v)}</span>
              <span className={"pf-fall-v pf-fall-psf" + (l.v < 0 && l.strong ? " pf-warn" : "")}>{perFt(l.v)}</span>
            </div>
          );
        })}
      </div>
      {/* the same columns as the statement above: what it is, the dollars, and per rentable foot */}
      <div className="pf-fall pf-fall-notes">
        {notes.map((r) => (
          <div key={r.k} className="pf-fall-row">
            <span className="pf-fall-k">{r.k}</span>
            <span className={"pf-fall-note" + (r.warn ? " pf-warn" : "")}>{r.note}</span>
            <span className={"pf-fall-v" + (r.warn ? " pf-warn" : "")}>{usd(r.v)}</span>
            <span className={"pf-fall-v pf-fall-psf" + (r.warn ? " pf-warn" : "")}>{perFt(r.v)}</span>
          </div>
        ))}
      </div>
    </>
  );
}

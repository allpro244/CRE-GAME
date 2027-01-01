export const usd = (n: number): string => {
  if (!Number.isFinite(n)) return "None";
  const a = Math.abs(n);
  if (a < 0.5) return "$0";   // never a minus on nothing
  // WORD JOINER between minus and dollar so a 62px table cell cannot split
  // "−$121K" into a bare dash over the number — the same lie as an empty
  // column. `"−" + usd(abs)` at the call site is the other half of that fault.
  const sign = n < 0 ? "−\u2060$" : "$";
  if (a >= 1_000_000_000) return sign + (a / 1_000_000_000).toFixed(2) + "B";
  if (a >= 1_000_000) return sign + (a / 1_000_000).toFixed(2) + "M";
  if (a >= 10_000) return sign + Math.round(a / 1000) + "K";
  return sign + Math.round(a).toLocaleString();
};

/** A figure in a table or at the top of a page: $9.8K where `usd` says $9,800 (ui-revamp/DECLUTTER.md rule 6). The exact one is its hover. */
export const usdShort = (n: number): string => (Math.abs(n) >= 999.5 && Math.abs(n) < 9_950 ? `${n < 0 ? "−\u2060" : ""}$${(Math.abs(n) / 1000).toFixed(1)}K` : usd(n));
/** Every dollar, "$1,176,400": the prices two sides are bargaining over, where "$1.18M" and "$1.18M" can be $6,000 apart. */
export const usdExact = (n: number): string =>
  !Number.isFinite(n) ? "None" : `${n < 0 ? "−\u2060" : ""}$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

/**
 * A COVERAGE RATIO, WHERE IT MEANS SOMETHING (playtest B3): "146.86×" and
 * "−24.21×" were printed as if they were readings. Under zero the building
 * lost money over the year; above 10× the debt is a rounding error on the
 * income. The exact figure goes in the hover (coverTitle).
 */
export const cover = (x: number | null | undefined, unit = "x"): string =>
  x === null || x === undefined || !Number.isFinite(x) ? "None" : x < 0 ? `below 0${unit}` : x > 10 ? `>10${unit}` : `${x.toFixed(2)}${unit}`;
export const coverTitle = (x: number | null | undefined): string | undefined =>
  x !== null && x !== undefined && Number.isFinite(x) && (x < 0 || x > 10) ? `Exactly ${x.toFixed(2)}x` : undefined;

/** 1st, 2nd, 3rd, 4th. Kept on the page: the start menu draws before the engine is there to ask. */
export const nth = (n: number): string =>
  `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"}`;

export const sf = (n: number) => Number.isFinite(n) ? Math.round(n).toLocaleString() + " sf" : "None";
export const pct = (n: number) => Number.isFinite(n) ? n.toFixed(2) + "%" : "None";

/** Remaining term on a lease, in the unit a person can read at a glance.
 *  Under two years that is months — "0.7 yrs left" next to "exp Sep 2000"
 *  was misread as 8.7, and WALT on the row above is already in years. */
export function termLeft(endM: number, now: number): string {
  const mo = endM - now;
  if (mo <= 0) return "holding over";
  if (mo < 24) return `${mo} mo left`;
  return `${(mo / 12).toFixed(1)} yr left`;
}

/** A CHANGE in dollars, signed both ways. Delegates to usd() so a delta can
 *  never disagree with the level it was computed from — same breakpoints,
 *  same rounding, same word joiner holding the sign to the figure. The plus
 *  gets the joiner too: "+" orphaned on its own line reads as a footnote
 *  mark, not a gain. Zero prints signless — no movement is not a small win. */
export const usdSigned = (n: number): string => {
  if (!Number.isFinite(n)) return "None";
  return n > 0 ? "+\u2060" + usd(n) : usd(n);
};

/** A MOVE in a rate, in percentage points. A cap rate going 5.0% to 5.6%
 *  moved 0.6 pp; calling that 12% is how a spread widening gets mistaken for
 *  rent growth. One decimal, and the sign rides the ROUNDED figure so a hair
 *  under zero cannot print as "−0.0 pp". Real minus, same as usd(). */
export const pp = (n: number): string => {
  if (!Number.isFinite(n)) return "None";
  const r = Math.round(n * 10) / 10;
  const sign = r > 0 ? "+" : r < 0 ? "−" : "";
  return sign + Math.abs(r).toFixed(1) + " pp";
};

/** A duration in months, in the unit a person plans in. Under two years it
 *  stays in months — the same threshold termLeft() uses, for the same
 *  misreading — and past that it goes to whole years and months, dropping a
 *  zero remainder ("3 yr", never "3 yr 0 mo"). */
export function monthsWord(n: number): string {
  if (!Number.isFinite(n)) return "None";
  const mo = Math.round(Math.abs(n));
  const sign = n < 0 && mo > 0 ? "−" : "";
  if (mo < 24) return `${sign}${mo} mo`;
  const yr = Math.floor(mo / 12);
  const rem = mo % 12;
  return rem === 0 ? `${sign}${yr} yr` : `${sign}${yr} yr ${rem} mo`;
}

/** A signed percentage from a fraction (0.042 → "+4.2%", −0.114 → "−11.4%"),
 *  with a real minus like usd(); the sign rides the rounded figure. */
export const pctSigned = (frac: number, digits = 1): string => {
  if (!Number.isFinite(frac)) return "None";
  const r = Number((frac * 100).toFixed(digits));
  const sign = r > 0 ? "+" : r < 0 ? "\u2212" : "";
  return sign + Math.abs(r).toFixed(digits) + "%";
};

/** A name that ends a sentence: "Beaumont Ledger Co." has its stop already. */
export const endStop = (name: string): string => (name.endsWith(".") ? name : `${name}.`);

/** "the Jessamine Estate" as a cell or a line begins with it. */
export const lowerFirst = (x: string): string => (x ? x[0].toLowerCase() + x.slice(1) : x);
export function capFirst<T extends string | null | undefined>(x: T): T { return (x ? x[0].toUpperCase() + x.slice(1) : x) as T; }

/** What a job leaves once it is paid for, against the building left as it is. */
export const afterCost = (left: number): string => `${left < 0 ? "Loss" : "Gain"} after cost ${usd(Math.abs(left))}`;
/** The same for parts priced one by one: the figure for one, or how much of the bill is for parts that lose. */
export const partsPay = (rows: { cost: number; left: number; together: boolean }[]): string => {
  if (rows.length === 1) return rows[0].left < 0 && rows[0].together ? "a gain with other parts" : afterCost(rows[0].left).replace(/^./, (c) => c.toLowerCase());
  return loseWords(rows.reduce((a, r) => a + (r.left < 0 && !r.together ? r.cost : 0), 0), rows.reduce((a, r) => a + r.cost, 0));
};
export const loseWords = (lose: number, cost: number): string => (lose <= 0 ? "all at a gain" : lose >= cost ? "all at a loss" : `${usd(lose)} of it at a loss`);

/** "1 floor", "12 floors". */
export const floorsOf = (n: number | undefined) => (n === undefined ? "floors not known" : `${n} ${n === 1 ? "floor" : "floors"}`);

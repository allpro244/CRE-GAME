// WHAT A LONG GAME MUST NEVER SHOW (test/long-game.mjs reads this file).
//
// Four kinds of question, each asked of the state as it stands and never of a running total the harness keeps:
//   dangling()   something points at a building, firm, bank or tenant that no longer exists
//   stuck()      a job, sale, lease, loan or file whose own date has passed and which nobody closes
//   numbers()    a missing, infinite or impossible value, by the path it sits at
//   sizes()      how many rows and bytes each part of the save holds, so growth can be named
// month-audit.mjs (titles, debts, bank income) and state-checks.mjs (the player's book) are run beside them.

const isNum = (v) => typeof v === "number";

/** Every deed's owner by lot: the player, or a firm that has not closed. */
export function dangling(g, P) {
  const out = [];
  const bad = (code, where, detail = "") => out.push({ code, where: String(where), detail });
  const lot = (b) => !!P[b] || !!g.built?.[b];
  const firms = new Map((g.rivals ?? []).map((r) => [r.id, r]));
  const banks = new Map((g.lenders ?? []).map((l) => [l.name, l]));
  const tape = new Set([...(g.listings ?? []).map((l) => l.bbl), ...(g.portfolios ?? []).flatMap((p) => p.bbls)]);
  const live = (id) => { const r = firms.get(id); return !!r && r.failedM == null; };

  for (const l of g.listings ?? []) {
    if (!lot(l.bbl)) bad("listing: no such lot", l.bbl);
    if (g.merged?.[l.bbl]) bad("listing: lot folded into a site", l.bbl, `site ${g.merged[l.bbl]}`);
    if (g.holdings[l.bbl]) bad("listing: the player's own deed on the street's tape", l.bbl);
    if (l.sellerId && /^r\d/.test(l.sellerId) && !firms.has(l.sellerId)) bad("listing: no such firm selling", l.bbl, l.sellerId);
    if (l.sellerId && firms.has(l.sellerId) && !l.receiverFor && !firms.get(l.sellerId).bbls.includes(l.bbl))
      bad("listing: the firm selling does not own it", l.bbl, l.sellerId);
  }
  for (const [b, l] of Object.entries(g.cityLoans ?? {})) {
    if (!lot(b)) bad("mortgage: no such lot", b);
    if (!live(l.obligorId)) bad("mortgage: borrower closed or missing", b, l.obligorId);
    const bank = banks.get(l.lender);
    if (bank && bank.failedM != null && bank.reopenM == null) bad("mortgage: held by a failed bank", b, `${l.lender} failed M${bank.failedM}`);
  }
  for (const [b] of Object.entries(g.streetLoans ?? {})) {
    if (!lot(b)) bad("owner's mortgage: no such lot", b);
    if (g.merged?.[b]) bad("owner's mortgage: lot folded into a site", b);
  }
  for (const j of g.cityJobs ?? []) {
    if (!lot(j.bbl)) bad("project: no such lot", j.bbl);
    if (j.firmId && !firms.has(j.firmId)) bad("project: no such sponsor", j.bbl, j.firmId);
    if (j.firmId && firms.has(j.firmId) && !live(j.firmId) && !j.orphaned) bad("project: sponsor closed, job not handed on", j.bbl, j.firmId);
    if (j.builderId && !(g.builders ?? []).some((x) => x.id === j.builderId)) bad("project: no such builder", j.bbl, j.builderId);
  }
  for (const r of g.rivals ?? []) {
    // a closed firm's buildings are its receiver's to sell, and stay in its name until they do. A receiver with a big book
    // puts up a few a month (deadfirm.rs), and one whose listing runs out this month goes back up next month: a fault is a
    // book with nothing at all for sale
    if (r.failedM != null && g.month > r.failedM + 1 && r.bbls.length && !r.bbls.some((b) => tape.has(b) || g.withdrawn?.[b]?.m === g.month)) bad("closed firm's buildings not for sale", r.id, `${r.bbls.length} left, closed M${r.failedM}`);
    for (const b of r.bbls) if (!lot(b)) bad("firm's deed: no such lot", b, r.id);
  }
  for (const [name, set] of [["talks", g.talks], ["workouts", g.workouts]])
    for (const b of Object.keys(set ?? {})) if (!lot(b)) bad(`${name}: no such lot`, b);
  for (const b of Object.keys(g.workouts ?? {})) if (!g.holdings[b] && b !== "facility") bad("workout: not the player's deed", b);
  for (const l of g.lois ?? []) if (!g.holdings[l.bbl]) bad("letter: not the player's building", l.bbl, `letter ${l.id}`);
  for (const b of g.facility?.bbls ?? []) if (!g.holdings[b]) bad("portfolio loan: collateral gone", b);
  for (const b of Object.keys(g.developments ?? {})) if (!g.holdings[b]) bad("player's job: deed gone", b);
  // the player's tenants are firms of the town's economy: a lease whose firm has closed pays from nowhere
  const ids = g.economy?.f?.id, n = g.economy?.L?.slot?.n ?? 0;
  if (ids) {
    const alive = new Set();
    for (let i = 0; i < n; i++) alive.add(ids[i]);
    // a seller's tenant that shut in the month of the sale moves out the month after, whoever owns the building by then
    for (const [b, h] of Object.entries(g.holdings)) for (const t of h.tenants) if (h.boughtM !== g.month && t.fid != null && !alive.has(t.fid)) bad("lease: tenant firm no longer exists", b, `${t.name} (${t.fid})`);
  }
  return out;
}

/** Past its own date, by how much before it counts: the longest honest delay each has in the engine, or none. */
export function stuck(g) {
  const out = [], M = g.month;
  const bad = (code, where, detail = "") => out.push({ code, where: String(where), detail });
  for (const j of g.cityJobs ?? []) {
    if (!j.orphaned && j.deliverM < M - 1) bad("project past its delivery month", j.bbl, `due M${j.deliverM}`);
    if (M - j.startM > 180) bad("project open for more than 15 years", j.bbl, `started M${j.startM}${j.orphaned ? ", no sponsor" : ""}`);
  }
  for (const [b, d] of Object.entries(g.developments ?? {})) if (d.deliverM < M - 1) bad("player's job past its delivery month", b, `due M${d.deliverM}`);
  for (const l of g.listings ?? []) {
    if (l.expiresM < M - 1) bad("listing past its expiry", l.bbl, `expired M${l.expiresM}`);
    if (M - l.listedM > 120) bad("listing open for more than 10 years", l.bbl, `listed M${l.listedM}`);
  }
  for (const [b, l] of Object.entries(g.cityLoans ?? {})) if (l.maturityM < M - 36) bad("firm's loan 3 years past maturity", b, `due M${l.maturityM}, ${l.status}`);
  for (const [b, l] of Object.entries(g.streetLoans ?? {})) if (l.maturityM < M - 36) bad("owner's loan 3 years past maturity", b, `due M${l.maturityM}, ${l.status}`);
  for (const [b, h] of Object.entries(g.holdings)) {
    if (h.loan && h.loan.maturityM < M - 36) bad("player's loan 3 years past maturity", b, `due M${h.loan.maturityM}`);
    for (const t of h.tenants) if (t.endM < M - 1) bad("player's lease past its end", b, `${t.name} ended M${t.endM}`);
  }
  for (const r of g.rivals ?? []) if (r.failedM != null && r.bbls.length && M - r.failedM > 120) bad("receiver still selling after 10 years", r.id, `closed M${r.failedM}, ${r.bbls.length} left`);
  for (const [b, w] of Object.entries(g.workouts ?? {})) if (M - w.startM > 60) bad("workout open for more than 5 years", b, `${w.stage} since M${w.startM}`);
  for (const n of Object.values(g.negs ?? {})) {
    if (n.state === "open" && Number.isFinite(n.T) && n.T < M - 12) bad("negotiation a year past its deadline", n.id, `T M${n.T}`);
    if (M - n.openedM > 60) bad("negotiation kept for more than 5 years", n.id, `${n.state} since M${n.openedM}`);
  }
  for (const f of g.bankFcls ?? []) if (f.saleM != null && f.saleM < M - 12) bad("bank foreclosure past its sale", f.bbl, `sale M${f.saleM}`);
  for (const [b, a] of Object.entries(g.varianceApps ?? {})) if (a.decideM < M - 1) bad("variance past its hearing", b, `M${a.decideM}`);
  if (g.fund && !g.fund.settled && g.fund.lifeEndM < M - 60) bad("player's fund 5 years past its life", "fund", `M${g.fund.lifeEndM}`);
  return out;
}

// a dictionary's own ids, so a path names the field and not the building
const ID = /^(\d+|[a-z]{1,3}\d+|\d{4,}.*|.*\d{6,}.*)$/;
/**
 * Every number in the state, by path with ids folded: which paths ever hold null (JSON writes NaN and the infinities as
 * null), a marked non-finite, or a value below zero, with the first place each was seen.
 */
export function numbers(g) {
  const nulls = new Map(), odd = new Map(), neg = new Map();
  const put = (m, path, where, v) => { const e = m.get(path); if (e) { e.n++; if (v < e.min) e.min = v; } else m.set(path, { n: 1, where, min: v }); };
  // a register's columns are longer than its rows in use, and NaN is how a household says a taste, a savings buffer or
  // an owned home has not been drawn yet (households.rs, the row's reset): neither is a fault
  const used = { "households.a": g.households?.n, "economy.f": g.economy?.L?.slot?.n }, UNDRAWN = new Set(["taste", "tasteB", "bufM", "own"].map((k) => "households.a." + k));
  UNDRAWN.add("negs.*.T");   // an owner you called may take for ever to answer: that clock has no end (acquire.ts)
  const walk = (v, path, where) => {
    if (UNDRAWN.has(path)) return;
    if (v === null) return put(nulls, path, where, 0);
    if (isNum(v)) {
      if (!Number.isFinite(v)) put(odd, path, where, 0);
      else if (v < 0) put(neg, path, where, v);
      return;
    }
    if (typeof v !== "object") return;
    if (ArrayBuffer.isView(v)) {
      const n = used[path.slice(0, path.lastIndexOf("."))] ?? v.length;
      for (let i = 0; i < n; i++) if (!Number.isFinite(v[i])) { put(odd, path, `${where}[${i}]`, 0); break; }
      return;
    }
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) walk(v[i], path + "[]", `${where}[${i}]`); return; }
    for (const k of Object.keys(v)) walk(v[k], path + "." + (ID.test(k) ? "*" : k), where + "." + k);
  };
  for (const k of Object.keys(g)) walk(g[k], k, k);
  return { nulls, odd, neg };
}

const len = (v) => ArrayBuffer.isView(v) ? v.length : Array.isArray(v) ? v.length : v && typeof v === "object" ? Object.keys(v).length : null;
/** Rows and bytes of every part of the save, one level into the objects that are records and not dictionaries. */
export function sizes(g, replacer) {
  const out = {};
  const add = (name, v) => { const n = len(v); if (n !== null) out[name] = [n, JSON.stringify(v, replacer)?.length ?? 0]; };
  for (const [k, v] of Object.entries(g)) {
    add(k, v);
    if (v && typeof v === "object" && !Array.isArray(v) && ["econ", "economy", "why", "households", "fund"].includes(k)) for (const [j, w] of Object.entries(v)) add(`${k}.${j}`, w);
  }
  return out;
}

/** The town's standing numbers, one row a year: what a market stuck at a limit, or a street where nobody ever fails, looks like. */
export function vitals(g) {
  const live = g.rivals.filter((r) => r.failedM == null), banks = g.lenders ?? [];
  const e = g.econ, row = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => isNum(v)).map(([k, v]) => [k, +v.toPrecision(5)]));
  return {
    firms: live.length, firmsEver: g.rivals.length, firmsGone: g.rivals.length - live.length,
    firmsFailed: g.rivals.filter((r) => r.failedM != null && (r.endReason ?? "failed") === "failed").length,
    firmsBroke: live.filter((r) => r.cash < 0).length,
    banks: banks.filter((l) => l.failedM == null).length, banksShut: banks.filter((l) => l.failedM != null).length,
    firmLoans: Object.keys(g.cityLoans ?? {}).length, ownerLoans: Object.keys(g.streetLoans ?? {}).length,
    jobs: (g.cityJobs ?? []).length, orphans: (g.cityJobs ?? []).filter((j) => j.orphaned).length,
    listings: g.listings.length, negs: Object.keys(g.negs ?? {}).length, comps: g.comps?.length ?? 0,
    businesses: g.economy?.L?.slot?.n ?? 0, households: g.households?.n ?? 0,
    deeds: Object.keys(g.holdings).length, tenants: Object.values(g.holdings).reduce((a, h) => a + h.tenants.length, 0),
    playerJobs: Object.keys(g.developments ?? {}).length, letters: g.lois.length,
    news: g.news.length, history: Object.values(g.propertyLog ?? {}).reduce((a, x) => a + x.length, 0),
    cpi: +e.cpi?.toPrecision(5), rate: e.indexRate, phase: e.phase, vac: row(e.cityVac), rent: row(e.rentIdx),
  };
}

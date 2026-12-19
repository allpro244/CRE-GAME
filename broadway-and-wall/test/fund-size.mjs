// THE FUND-SIZE LAW (competitor rebuild step 9, PR 9.02; design step9-final
// §2): the pieces, on hand-built records, in well under a second.
//
//   pro rata     two firms closing the same month on one pool share it in
//                proportion to what each wants, whatever their array order;
//                a pool that covers both fills both; one firm alone fills
//                pool by pool in order, as a single close always has
//   n clamp      b_n = 3.899 − 0.708n, n clamped to [1, 5]: b_5 = 0.359 > 0
//                and the sixth fund on reads the fifth's slope
//   record       a capital call is not a gain: 100 at the January row, 100
//                called a year later, 242 three years on is ~8% a year to
//                the partners (the race chart would read 34%)
//   street       the median counts the dead at what their partners got
//
//   node test/fund-size.mjs
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
import {creditEngine} from "./credit-engine.mjs";
const E=await creditEngine();
import {loadCity} from "./city.mjs";
// Supply a real typed rival as a template for the hand-built records.
E.newGame(12007,loadCity(0,E.normalizeParcels).parcels);

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log("FAIL " + msg); } else console.log("ok   " + msg); };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// pro rata: two firms, one pool
{
  const order = ["local", "family"];
  const a = E.proRataFill([300, 100], [["local"], ["local"]], { local: 200 }, order);
  ok(a[0].local === 150 && a[1].local === 50, `pro rata 300:100 on a 200 pool -> ${a[0].local}/${a[1].local} (want 150/50)`);
  const b = E.proRataFill([100, 300], [["local"], ["local"]], { local: 200 }, order);
  ok(b[0].local === 50 && b[1].local === 150, "array order does not matter");
  const c = E.proRataFill([30, 70], [["local"], ["local"]], { local: 200 }, order);
  ok(c[0].local === 30 && c[1].local === 70, "a pool that covers both fills both");
  const d = E.proRataFill([250], [["local", "family"]], { local: 200, family: 100 }, order);
  ok(d[0].local === 200 && d[0].family === 50, "one claim fills pool by pool in order");
  const e = E.proRataFill([300, 100], [["local", "family"], ["local"]], { local: 200, family: 1000 }, order);
  ok(e[0].local === 150 && e[0].family === 150 && e[1].local === 50, "what one pool leaves unmet the next pool fills");
}

// n clamp
ok(near(E.chungSlope(1), 3.191, 1e-9), `b_1 = ${E.chungSlope(1).toFixed(3)} (3.191)`);
ok(near(E.chungSlope(5), 0.359, 1e-9), `b_5 = ${E.chungSlope(5).toFixed(3)} (0.359)`);
ok(E.chungSlope(9) === E.chungSlope(5) && E.chungSlope(6) > 0, "n clamped at 5: b_9 = b_5 > 0");
ok(E.chungSlope(0) === E.chungSlope(1) && E.chungSlope(undefined) === E.chungSlope(1), "n clamped at 1");

// the record's money-weighted return
const firm = (id, rec) => ({ id, name: id, record: rec });
const s = { month: 37, rivals: [] };
const called = firm("a", { openM: 0, nav: 242, cm: 36, fIn: 0, fOut: 0, idx: 1.4, cf: [12, -100], yr: [0, 100, 1], yn: [0], np: 1, cn: 1 });
const r = E.recordReturn(called, 0);
ok(r !== undefined && near(r, 0.0795, 0.003), `a call is not a gain: ${(100 * (r ?? NaN)).toFixed(2)}% a year (~7.95%)`);
ok(E.recordReturn(called, 1) === undefined, "no January row at or after the window start: no return");
const young = firm("y", { openM: 20, nav: 100, cm: 36, fIn: 0, fOut: 0, idx: 1, cf: [], yr: [24, 100, 1], yn: [0], np: 0, cn: 0 });
ok(E.recordReturn(young, 0) === undefined, "under 24 months of record: no return");
const pending = firm("p", { openM: 0, nav: 242, cm: 36, fIn: 0, fOut: 50, idx: 1.4, cf: [12, -100, 37, 50], yr: [0, 100, 1], yn: [0], np: 2, cn: 1 });
ok(near(E.recordReturn(pending, 0), r, 1e-12), "a flow after the last close waits for the next one");
const failed = firm("f", { openM: 0, nav: 0, cm: 30, fIn: 0, fOut: 0, idx: 0, cf: [6, -50], yr: [0, 100, 1], yn: [0], np: 1, cn: 1, end: { m: 30, v: 0, why: "failed" } });
ok(E.recordReturn(failed, 0) === -1, "a failure at nothing returns -100%");
const flat = firm("g", { openM: 0, nav: 100, cm: 36, fIn: 0, fOut: 0, idx: 1, cf: [], yr: [0, 100, 1], yn: [0], np: 0, cn: 0 });
s.rivals = [called, flat, failed, young];
const st = E.streetReturn(s, 0);
ok(st !== undefined && near(st, 0, 1e-9), `the street median counts the dead (-100%, 0%, 7.95% -> ${((st ?? NaN) * 100).toFixed(2)}%)`);
s.rivals = [called, flat];
ok(near(E.streetReturn(s, 0), r, 1e-12), "without the dead firm the median is the upper one");

// THE OPEN-END FUNDS' RANK FLOW LAW (step 9.16, Downs et al. 2016 Table 4 (i)).
ok(near(E.downsFlow(0), 0, 1e-12) && near(E.downsFlow(0.5), 0.018 * 0.3, 1e-12) && near(E.downsFlow(1), 0.018 * 0.6 + 0.043 * 0.2, 1e-12), "the piecewise rank flow: 0 at the bottom, 0.0054 at the median, 0.0194 at the top (monthly)");
{
  const fund = (id, idx) => firm(id, { openM: 0, nav: 100, cm: 36, fIn: 0, fOut: 0, idx, cf: [], yr: [0, 100, 1, 12, 100, 1, 24, 100, 1], yn: [0, 0, 0], np: 0, cn: 0 });
  const a = fund("a", 1.10), b = fund("b", 1.05), c = fund("c", 0.98), d = firm("d", { openM: 30, nav: 100, cm: 36, fIn: 0, fOut: 0, idx: 1, cf: [], yr: [], yn: [], np: 0, cn: 0 });
  ok(near(E.trailingReturn(a), 0.10, 1e-9), `trailing return off the record's index: ${(100 * E.trailingReturn(a)).toFixed(1)}%`);
  const f = E.coreFlowFactors([{ r: a, built: 100 }, { r: b, built: 100 }, { r: c, built: 100 }, { r: d, built: 100 }]);
  const tot = [a, b, c, d].reduce((t, x) => t + 100 * f.get(x), 0);
  ok(near(tot, 400, 1e-9), `the funds' combined share is kept (${tot.toFixed(3)})`);
  ok(f.get(a) > f.get(b) && f.get(b) > f.get(c), `ranked by return: ${[a, b, c].map((x) => f.get(x).toFixed(3)).join(" > ")}`);
  const bbar = (E.downsFlow(1) + E.downsFlow(0.5) + E.downsFlow(0)) / 3;
  ok(near(f.get(a) / f.get(d), 1 + 12 * (E.downsFlow(1) - bbar), 1e-9), `the top fund over an unranked one: 1 + 12(β − β̄) = ${(f.get(a) / f.get(d)).toFixed(3)}`);
  const one = E.coreFlowFactors([{ r: a, built: 50 }, { r: d, built: 70 }]);
  ok(one.get(a) === 1 && one.get(d) === 1, "fewer than two ranked: pro rata to built");
}

console.log(fails ? `\n${fails} FAILED` : "\nfund-size law: all checks pass");
process.exit(fails ? 1 : 0);

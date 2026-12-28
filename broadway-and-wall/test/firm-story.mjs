// WHO A COMPETITOR IS AND WHAT IT HAS DONE TO YOU (src/shared/firmStory.ts), read off a state and nothing else.
//
//   node test/firm-story.mjs          # ~1 s
import assert from "node:assert/strict";
import { build } from "esbuild";
const code = (await build({ entryPoints: ["src/shared/firmStory.ts"], bundle: true, write: false, format: "esm", platform: "node", alias: { "@": "./src" } })).outputFiles[0].text;
const S = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const addr = (b) => ({ "1000010001": "1 Oak St", "1000010002": "3 Oak St", "1000020001": "9 Elm St" })[b] ?? b;
const thorne = { id: "r1", name: "Thorne Capital", bbls: ["1000010002"], eqHist: [[1, 5e6], [2, 9e6]] }, vane = { id: "r2", name: "Vane", bbls: [], eqHist: [[1, 8e6], [2, 7e6]] };
const g = {
  month: 24, firm: { short: "Acme" }, rivals: [thorne, vane], yearMarks: [{ y: 0, nw: 6e6 }, { y: 1, nw: 6.5e6 }],
  holdings: { 1000010001: { bbl: "1000010001", boughtM: 10 } }, exits: [{ bbl: "1000020001", boughtM: 2, soldM: 15 }],
  beaten: [{ bbl: "1000020001", firmId: "r1", firm: "Thorne Capital", m: 5, yours: 1e6, theirs: 1.1e6 }, { bbl: "x", firmId: "r2", firm: "Vane", m: 6, yours: 1, theirs: 2 }],
  propertyLog: {
    1000020001: [{ m: 15, kind: "trade", party: "Thorne Capital", otherParty: "Acme", amount: 2e6 }],
    1000010001: [{ m: 10, kind: "trade", party: "Acme", otherParty: "Thorne Capital", amount: 9e5 }],
    1000010002: [{ m: 4, kind: "build-start", party: "Thorne Capital", use: "office", floors: 2 }, { m: 20, kind: "build-start", party: "Thorne Capital", use: "multifamily", floors: 1 }],
  },
  cityJobs: [{ bbl: "1000010002", firmId: "r1", startM: 24, floors: 12, use: "office" }, { bbl: "1000020001", firmId: "r2", startM: 24, floors: 3, use: "retail" }], street: { r2: { deals: 1 } },
};
const rows = S.withYou(g, thorne, addr);
assert.deepEqual(rows.map((r) => [r.m, r.text, r.px]), [
  [20, "Broke ground at 3 Oak St, same block as 1 Oak St: 1 floor of apartments", undefined],
  [15, "Bought 9 Elm St from you", 2e6], [10, "Sold you 1 Oak St", 9e5], [5, "Outbid you on 9 Elm St", 1.1e6],
], "newest first; a job from before you were on the block is not about you");
assert.deepEqual(S.withYou(g, vane, addr).map((r) => r.text), ["Outbid you on x"], "another firm's deals are its own");
assert.deepEqual(S.rankAt(g, "r1", 1), { rank: 3, of: 3 }); assert.deepEqual(S.rankAt(g, "r1", 2), { rank: 1, of: 3 });
assert.equal(S.rankAt(g, "r1", 9), null, "no rank for a year not on record");

const news = S.rivalNews(23, g, addr);
assert.deepEqual(news.map((n) => n.text), ["Thorne Capital broke ground on the block of 1 Oak St", "Thorne Capital is now the largest firm"], "a job on a block you left is not news");
assert.equal(news[0].sub, "3 Oak St, 12 floors of offices"); assert.equal(news[1].sub, "Vane was");
assert.deepEqual(S.rivalNews(24, g, addr), [], "said once");
const gone = { ...g, cityJobs: [], rivals: [thorne, { ...vane, failedM: 24, bbls: ["a", "b"] }] };
assert.ok(S.rivalNews(23, gone, addr).some((n) => n.text === "Vane closed" && n.sub === "2 buildings to sell"), "a firm you dealt with is missed");

// what was said stays on its page, the last thing first (playtest finding NO-MEMORY)
const said = { ...g, beaten: [], propertyLog: {}, firmTalks: [
  { m: 3, firmId: "r1", bbl: "1000010002", k: "ask", theirs: 2020000 }, { m: 3, firmId: "r1", bbl: "1000010002", k: "counter", yours: 1777600, theirs: 1898000 },
  { m: 4, firmId: "r2", bbl: "1000020001", k: "no" }, { m: 9, firmId: "r1", k: "shut", yours: 5000000, theirs: 9000000, untilM: 33 }, { m: 13, firmId: "r1", bbl: "1000010002", k: "took", theirs: 1898000 }],
  firmHeldLoans: [{ bbl: "1000010001", firmId: "r1", paid: 7e5, bal: 9e5, m: 12 }] };
assert.deepEqual(S.withYou(said, thorne, addr).map((x) => x.text), ["You took its $1,898,000 for 3 Oak St", "Bought your defaulted loan on 1 Oak St",
  "Refused your $5,000,000 for the firm, asking $9,000,000. No talks until Oct 2002", "Answered your $1,777,600 for 3 Oak St with $1,898,000", "Asked $2,020,000 for 3 Oak St"]);
assert.deepEqual(S.withYou(said, vane, addr).map((x) => x.text), ["Not selling 9 Elm St"]);

// how a firm ended: only one way is a failure (playtest finding FAILED)
const by = { rivals: [thorne] }, end = (x) => S.endWord(by, { ...vane, failedM: 20, ...x });
assert.equal(S.endWord(by, vane), null, "still trading");
assert.deepEqual([end({ endReason: "failed" }), end({ endReason: "woundUp" }), end({ endReason: "retired" }), end({}), end({ endReason: "takenPrivate", takenPrivateM: 20 }),
  end({ endReason: "absorbed", takenOverBy: "r1" }), end({ endReason: "absorbed", takenOverBy: "r1", record: { end: { why: "takeover" } } })],
["Failed", "Closed", "Retired", "Closed", "Acquired by you", "Merged into Thorne Capital", "Bought by Thorne Capital"]);
const paid = S.rivalNews(23, { ...gone, rivals: [thorne, { ...vane, failedM: 24, endReason: "retired", distributed: 12.4e6 }] }, addr).find((n) => n.key === "rival-gone:r2");
assert.deepEqual([paid.text, paid.sub], ["Vane retired", "Paid investors $12.40M"]);
assert.deepEqual(S.dealsOnRecord(g, "Thorne Capital", addr).map((x) => x.text), ["Bought 9 Elm St from Acme", "Sold 1 Oak St to Acme"], "a gone firm's last deals, off the deeds");

// a firm you have dealt with falls behind on its loans: told once for each spell, and never of a stranger
const late = (n, id = "r2") => ({ ...g, cityJobs: [], rivals: [{ ...thorne, stressMs: id === "r1" ? n : 0 }, { ...vane, stressMs: id === "r2" ? n : 0, bbls: ["a"] }] });
const behind = (x, was) => S.rivalNews(23, x, addr, new Set(was)).filter((n) => n.key.startsWith("rival-behind"));
assert.deepEqual(behind(late(1), []).map((n) => [n.key, n.text, n.sub]), [["rival-behind:r2:24", "Vane is in default", "Owns 1 building"]]);
assert.equal(behind(late(2), ["r2"]).length, 0, "said last month"); assert.equal(behind(late(2), []).length, 1, "a firm that sold its last building still owing begins two months deep");
assert.deepEqual([...S.lateFirms(late(1))], ["r2"]);
assert.equal(behind(late(1, "r1"), []).length, 0, "not a firm you have dealt with");

// THE FIRM'S YEARS (src/shared/years.ts): January to January, that January's appraisals with it
const Y = await import("data:text/javascript;base64," + Buffer.from((await build({ entryPoints: ["src/shared/years.ts"], bundle: true, write: false, format: "esm", platform: "node", alias: { "@": "./src" } })).outputFiles[0].text).toString("base64"));
const nwHistory = Array(25).fill(6e6); nwHistory[12] = 7.5e6; nwHistory[23] = 8.5e6; nwHistory[24] = 6.5e6;
const run = { month: 24, nwHistory, nwMonths: [{ from: 0 }], rivals: [thorne, vane], yearMarks: [{ y: -1, m: 0, nw: 6e6, rank: 2, of: 3, medianRival: 5e6 }, { y: 0, m: 11, nw: 6e6, rank: 2, of: 3, medianRival: 5e6 }, { y: 1, m: 23, nw: 8.5e6, rank: 1, of: 3, medianRival: 8e6 }] };
assert.deepEqual(Y.firmYear(run, 1), { y: 1, from: 12, to: 24, nw0: 7.5e6, nw1: 6.5e6, rank0: 2, rank1: 3, of: 3, median: -0.125 }, "what January took off is in the year");
assert.equal(Y.firmYear({ ...run, month: 23 }, 1), null, "not told before January");
assert.equal(Y.firmYear(run, 1, { equity: 6.4e6, rank: 3, of: 3 }).nw1, 6.4e6, "closed this month: today's figures");
assert.deepEqual(Y.firmYear({ ...run, nwMonths: [{ from: 13 }] }, 1), { y: 1, from: 11, to: 23, nw0: 6e6, nw1: 8.5e6, rank0: 2, rank1: 1, of: 3, median: -0.125 }, "its months no longer kept: December to December throughout");
assert.deepEqual([Y.yearsAtRank(run, 0), Y.yearsAtRank(run, 1)], [1, 0]);
console.log("firm-story: ok");
